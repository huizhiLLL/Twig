import express from "express";
import { randomBytes, createHash, timingSafeEqual } from "node:crypto";
import { existsSync, readFileSync, unlinkSync } from "node:fs";
import {
  createOAuthMetadata,
  mcpAuthRouter,
} from "@modelcontextprotocol/sdk/server/auth/router.js";
import {
  InvalidClientMetadataError,
  InvalidGrantError,
  InvalidScopeError,
  InvalidTargetError,
} from "@modelcontextprotocol/sdk/server/auth/errors.js";
import { atomic } from "./policy.mjs";

export const origin = "https://twig-server.huizhi.ink";
export const callback = "https://chatgpt.com/connector_platform_oauth_redirect";
const resource = new URL("/mcp", origin);
const scope = "server.read";
const readScopes = [scope, "offline_access"];
const adminScope = "server.admin";
const scopes = [...readScopes, adminScope];
const dir = "/var/lib/twig-server-mcp/oauth";
const secret = () => randomBytes(32).toString("base64url");
const digest = (value) => createHash("sha256").update(value).digest("hex");

export function newLogin(directory = dir) {
  const key = secret();
  atomic(
    directory + "/login",
    { hash: digest(key), expires: Date.now() + 600000, attempts: 5 },
    0o600,
  );
  return key;
}

function consumeLogin(path, key) {
  if (!existsSync(path)) return false;
  const entry = JSON.parse(readFileSync(path));
  const ok =
    entry.expires > Date.now() &&
    typeof key === "string" &&
    timingSafeEqual(Buffer.from(entry.hash), Buffer.from(digest(key)));
  if (ok || entry.expires <= Date.now() || --entry.attempts <= 0)
    unlinkSync(path);
  else atomic(path, entry, 0o600);
  return ok;
}

export function mountOAuth(app, directory = dir, adminCall) {
  const grantFile = directory + "/grant";
  let grant = existsSync(grantFile)
    ? JSON.parse(readFileSync(grantFile))
    : null;
  const clients = new Set(),
    pending = new Map();
  let code, access, admin;
  const clientInfo = (id) => ({
    client_id: id,
    client_name: "ChatGPT",
    redirect_uris: [callback],
    response_types: ["code"],
    grant_types: ["authorization_code", "refresh_token"],
    token_endpoint_auth_method: "none",
    scope,
  });
  function issue(id) {
    const refresh = secret();
    const next = {
      id,
      hash: digest(refresh),
      expires: Date.now() + 30 * 86400000,
      origin,
    };
    atomic(grantFile, next, 0o600);
    grant = next;
    access = { token: secret(), expires: Date.now() + 3600000 };
    return {
      token_type: "Bearer",
      access_token: access.token,
      expires_in: 3600,
      refresh_token: refresh,
      scope,
    };
  }
  function checkTarget(target) {
    if (target && target.href !== resource.href) throw new InvalidTargetError();
  }
  const provider = {
    clientsStore: {
      async getClient(id) {
        if (clients.has(id) || (grant?.id === id && grant.origin === origin))
          return clientInfo(id);
      },
      async registerClient(client) {
        if (
          client.redirect_uris.length !== 1 ||
          client.redirect_uris[0] !== callback ||
          client.grant_types?.some(
            (t) => !["authorization_code", "refresh_token"].includes(t),
          ) ||
          client.response_types?.some((t) => t !== "code")
        )
          throw new InvalidClientMetadataError(
            "Expected ChatGPT callback and code flow",
          );
        if (clients.size >= 128) clients.delete(clients.values().next().value);
        clients.add(client.client_id);
        return clientInfo(client.client_id);
      },
    },
    async authorize(client, params, res) {
      checkTarget(params.resource);
      if (params.scopes?.some((s) => !scopes.includes(s)))
        throw new InvalidScopeError();
      if (
        params.redirectUri !== callback ||
        !/^[\w-]{43}$/.test(params.codeChallenge) ||
        !params.state ||
        params.state.length > 2048
      )
        return res.sendStatus(400);
      for (const [k, p] of pending)
        if (p.expires <= Date.now()) pending.delete(k);
      if (pending.size >= 128) return res.sendStatus(429);
      const nonce = secret();
      pending.set(nonce, {
        id: client.client_id,
        state: params.state,
        challenge: params.codeChallenge,
        expires: Date.now() + 300000,
      });
      res.type("html")
        .send(`<!doctype html><html lang="zh-CN"><meta charset="utf-8">
      <meta name="viewport" content="width=device-width,initial-scale=1"><title>Twig Server 登录</title>
      <h1>授权 ChatGPT 访问服务器</h1>
      <p>普通口令只允许读取主机资源、白名单状态和日志事件摘要。</p>
      <p>仅在你本人发起连接时输入服务器生成的一次性登录口令。不要输入 SSH 密码或 API 密钥。</p>
      <form method="post" action="/consent"><input type="hidden" name="nonce" value="${nonce}">
      <label>一次性登录口令 <input type="password" name="key" required autocomplete="one-time-code"></label>
      <button name="approve" value="yes">登录并允许只读访问</button>
      <hr><p>危险：临时管理员可直接以 root 运行任意命令、修改文件和控制服务，结果直接返回 ChatGPT。无需逐条确认，可能泄露数据或造成永久更改。授权最长 15 分钟，不续期。</p>
      <label><input type="checkbox" name="admin" value="confirm">我确认授予本会话直接执行 root 命令的权限</label>
      <button name="approve" value="admin">授权临时管理员</button></form></html>`);
    },
    async challengeForAuthorizationCode(client, value) {
      if (
        !code ||
        code.id !== client.client_id ||
        code.value !== value ||
        code.expires <= Date.now()
      )
        throw new InvalidGrantError();
      return code.challenge;
    },
    async exchangeAuthorizationCode(
      client,
      value,
      _verifier,
      redirect,
      target,
    ) {
      checkTarget(target);
      if (
        !code ||
        code.id !== client.client_id ||
        code.value !== value ||
        code.expires <= Date.now() ||
        redirect !== callback
      )
        throw new InvalidGrantError();
      const session = code.session;
      code = null;
      if (session) {
        try {
          const result = await adminCall({
            action: "exchange",
            client: client.client_id,
            ticket: session.ticket,
          });
          admin = { token: result.token, client: client.client_id };
          return {
            token_type: "Bearer",
            access_token: result.token,
            expires_in: result.remaining,
            scope: scope + " " + adminScope,
          };
        } catch {
          throw new InvalidGrantError();
        }
      }
      return issue(client.client_id);
    },
    async exchangeRefreshToken(client, value, requested, target) {
      checkTarget(target);
      if (requested?.some((s) => !readScopes.includes(s)))
        throw new InvalidScopeError();
      if (
        !grant ||
        grant.origin !== origin ||
        grant.id !== client.client_id ||
        grant.hash !== digest(value) ||
        grant.expires <= Date.now()
      )
        throw new InvalidGrantError();
      return issue(client.client_id);
    },
  };
  const options = {
    provider,
    issuerUrl: new URL(origin),
    resourceServerUrl: resource,
    scopesSupported: scopes,
  };
  const router = express.Router();
  router.use((_req, res, next) => {
    res.set("Cache-Control", "no-store");
    res.set("Referrer-Policy", "strict-origin");
    res.set(
      "Content-Security-Policy",
      "default-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'self' https://chatgpt.com",
    );
    next();
  });
  router.get(
    [
      "/.well-known/oauth-protected-resource",
      "/.well-known/oauth-protected-resource/mcp",
    ],
    (_, res) =>
      res.json({
        resource: resource.href,
        authorization_servers: [origin],
        scopes_supported: scopes,
      }),
  );
  router.get(
    [
      "/.well-known/oauth-authorization-server",
      "/.well-known/oauth-authorization-server/mcp",
    ],
    (_, res) =>
      res.json({
        ...createOAuthMetadata(options),
        issuer: origin,
        authorization_response_iss_parameter_supported: true,
        token_endpoint_auth_methods_supported: ["none"],
      }),
  );
  // RFC 9207 requires the same issuer on error redirects as on success.
  router.use("/authorize", (_req, res, next) => {
    const redirect = res.redirect.bind(res);
    res.redirect = (status, url) => {
      const target = new URL(url);
      if (target.origin + target.pathname !== callback)
        return res.sendStatus(400);
      target.searchParams.set("iss", origin);
      return redirect(status, target.href);
    };
    next();
  });
  router.post(
    "/consent",
    express.urlencoded({ extended: false, limit: "2kb", inflate: false }),
    async (req, res) => {
      const p = pending.get(req.body?.nonce);
      if (
        req.headers.origin !== origin ||
        !p ||
        p.expires <= Date.now() ||
        !["yes", "admin"].includes(req.body.approve)
      )
        return res.sendStatus(403);
      let session;
      if (req.body.approve === "admin") {
        if (req.body.admin !== "confirm" || typeof req.body.key !== "string")
          return res.sendStatus(403);
        try {
          session = await adminCall({
            action: "consent",
            client: p.id,
            key: req.body.key,
          });
        } catch {
          return res.sendStatus(403);
        }
      } else if (!consumeLogin(directory + "/login", req.body.key))
        return res.sendStatus(403);
      pending.delete(req.body.nonce);
      code = { ...p, session, value: secret(), expires: Date.now() + 90000 };
      const target = new URL(callback);
      target.search = new URLSearchParams({
        code: code.value,
        state: p.state,
        iss: origin,
      });
      res.redirect(303, target.href);
    },
  );
  router.use(mcpAuthRouter(options));
  app.use((req, res, next) =>
    req.headers.host === resource.host ? router(req, res, next) : next(),
  );
  return async (value) => {
    if (admin && admin.token === value) {
      try {
        await adminCall({ action: "check", ...admin });
        return admin;
      } catch {
        return null;
      }
    }
    if (access && access.expires > Date.now() && access.token === value)
      return { read: true };
    return null;
  };
}

if (import.meta.main) {
  if (!process.stdout.isTTY || process.getuid() === 0)
    throw Error("Use an interactive terminal as the service user");
  console.log(newLogin());
}
