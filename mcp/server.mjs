import { randomBytes, createHash } from "node:crypto";
import { join } from "node:path";
import { writeFile } from "node:fs/promises";
import { appendFileSync } from "node:fs";
import https from "node:https";
import { HttpsProxyAgent } from "https-proxy-agent";
import { homedir } from "node:os";
import express from "express";
import {
  mcpAuthRouter,
  createOAuthMetadata,
} from "@modelcontextprotocol/sdk/server/auth/router.js";
import { requireBearerAuth } from "@modelcontextprotocol/sdk/server/auth/middleware/bearerAuth.js";
import {
  InvalidGrantError,
  InvalidClientMetadataError,
  InvalidTokenError,
  InvalidTargetError,
  InvalidScopeError,
} from "@modelcontextprotocol/sdk/server/auth/errors.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { makeServer, connectGateway } from "./bridge.mjs";

import { saveJSON, readJSON } from "../src/state.mjs";
import { equal } from "../src/auth.mjs";
import { importJWK, jwtVerify } from "jose";

const secret = () => randomBytes(32).toString("base64url");
const scope = "threads.read";
const writeScope = "threads.write";
const callbackPattern =
  /^https:\/\/chatgpt\.com\/(connector_platform_oauth_redirect|connector\/oauth\/[a-zA-Z0-9_-]+)$/;

export function createApp({
  origin,
  rpc,
  consentKey,
  stateFile,
  saved = {},
  allowWrite = false,
  allProjects = false,
  binding,
}) {
  if (binding && saved.binding !== binding) saved = {};
  const supportedScopes = [scope, "openid", "profile", "email", "offline_access"];
  if (allowWrite) supportedScopes.push(writeScope);
  const issuerUrl = new URL(origin);
  if (issuerUrl.protocol !== "https:" || issuerUrl.origin !== origin || issuerUrl.pathname !== "/")
    throw Error("Expected HTTPS origin without trailing slash");
  const resource = new URL("/mcp", issuerUrl);
  const app = express();
  app.disable("x-powered-by");
  app.set("trust proxy", 1);
  const logPath = process.env.MCP_ACCESS_LOG;
  app.use((req, res, next) => {
    res.set("Cache-Control", "no-store");
    res.set("Referrer-Policy", req.path === "/authorize" ? "strict-origin" : "no-referrer");
    const isFormPage =
      req.path === "/consent" || (req.path === "/authorize" && req.method === "GET");
    res.set(
      "Content-Security-Policy",
      isFormPage
        ? "default-src 'none'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'"
        : "default-src 'none'; frame-ancestors 'none'; base-uri 'none'",
    );
    if (req.headers.host !== issuerUrl.host) return res.sendStatus(403);
    next();
  });
  app.use((req, res, next) => {
    res.on("finish", () => {
      if (logPath) {
        const line =
          JSON.stringify({
            t: new Date().toISOString(),
            method: req.method,
            path: ["/authorize", "/consent", "/token", "/register", "/mcp"].includes(req.path)
              ? req.path
              : "other",
            status: res.statusCode,
          }) + "\n";
        try {
          appendFileSync(logPath, line);
        } catch {}
      }
    });
    next();
  });
  // Normalize accidental double-slash well-known requests (e.g. issuer with trailing slash).
  app.use((req, _res, next) => {
    if (req.url.startsWith("//")) req.url = req.url.replace(/^\/+/, "/");
    next();
  });
  const clients = new Map(
    Object.entries(saved.clients || {}).filter(([, client]) => !client.cimdClientId),
  );
  const cimdCache = new Map();
  let jwksCache = { keys: null, expires: 0 };
  const fetchJsonUrl = (url) =>
    new Promise((resolve) => {
      const proxy = process.env.MCP_HTTPS_PROXY || process.env.HTTPS_PROXY;
      const r = https.get(
        url,
        {
          timeout: 15000,
          ...(proxy && { agent: new HttpsProxyAgent(proxy) }),
          headers: { accept: "application/json", "user-agent": "codex-phone-mcp/0.1" },
        },
        (res) => {
          if (res.statusCode !== 200 || res.headers.location) {
            res.resume();
            return resolve(null);
          }
          let body = "";
          res.on("error", () => resolve(null));
          res.on("data", (chunk) => {
            body += chunk;
            if (body.length > 262144) {
              resolve(null);
              res.destroy();
            }
          });
          res.on("end", () => {
            try {
              resolve(JSON.parse(body));
            } catch {
              resolve(null);
            }
          });
        },
      );
      r.on("timeout", () => r.destroy());
      r.on("error", () => resolve(null));
    });
  const pending = new Map();
  const accesses = new Map();
  const usedCodes = new Set();
  let activeClientId = saved.activeClientId || null;
  let validUntil = saved.validUntil || 0;
  let currentRefresh = saved.refreshToken || null;
  let canWrite = false;
  let currentConsentKey = consentKey || null;
  let grantCode = null;
  let persistChain = Promise.resolve();

  const persist = () => {
    if (!stateFile) return Promise.resolve();
    const snapshot = {
      binding,
      clients: Object.fromEntries(clients),
      activeClientId,
      validUntil,
      refreshToken: currentRefresh,
    };
    const operation = persistChain.then(() => saveJSON(stateFile, snapshot));
    persistChain = operation.catch(() => {});
    return operation;
  };

  function issue(clientId, scopes = [scope], actualClientId = clientId) {
    const expiresAt = Math.floor(Math.min(validUntil, Date.now() + 3600000) / 1000);
    for (const [key, entry] of accesses)
      if (entry.expiresAt * 1000 <= Date.now()) accesses.delete(key);
    if (accesses.size >= 64) accesses.delete(accesses.keys().next().value);
    const token = secret();
    accesses.set(token, { token, clientId, actualClientId, resource, scopes, expiresAt });
    return {
      token_type: "Bearer",
      scope: scopes.join(" "),
      access_token: token,
      refresh_token: currentRefresh,
      expires_in: expiresAt - Math.floor(Date.now() / 1000),
    };
  }

  const provider = {
    clientsStore: {
      async getClient(id) {
        if (clients.has(id) && !id.startsWith("https:")) return clients.get(id);
        if (!/^https:\/\/chatgpt\.com\/oauth\/([a-zA-Z0-9_-]+\/)?client\.json$/.test(id))
          return undefined;
        try {
          const cached = cimdCache.get(id);
          const doc = cached && cached.expires > Date.now() ? cached.doc : await fetchJsonUrl(id);
          if (
            !doc ||
            doc.client_id !== id ||
            !Array.isArray(doc.redirect_uris) ||
            !doc.redirect_uris.length ||
            doc.redirect_uris.some((u) => !callbackPattern.test(u))
          )
            return undefined;
          cimdCache.set(id, { doc, expires: Date.now() + 300000 });
          const client = {
            client_id: id,
            client_name: "ChatGPT",
            redirect_uris: doc.redirect_uris,
            token_endpoint_auth_method: "none",
            grant_types: ["authorization_code", "refresh_token"],
            response_types: ["code"],
            scope,
          };
          if (cimdCache.size > 64) cimdCache.delete(cimdCache.keys().next().value);
          return client;
        } catch {
          return undefined;
        }
      },
      async registerClient(client) {
        if (
          !Array.isArray(client.redirect_uris) ||
          client.redirect_uris.length < 1 ||
          client.redirect_uris.length > 4 ||
          client.redirect_uris.some((u) => !callbackPattern.test(u))
        )
          throw new InvalidClientMetadataError("Expected ChatGPT callback");
        if (clients.size >= 64) {
          const oldest = [...clients.keys()].find((id) => id !== activeClientId);
          if (!oldest) throw new InvalidClientMetadataError("Client limit reached");
          clients.delete(oldest);
        }
        const publicClient = {
          ...client,
          token_endpoint_auth_method: "none",
          client_secret: undefined,
          client_secret_expires_at: undefined,
        };
        clients.set(publicClient.client_id, publicClient);
        await persist();
        return publicClient;
      },
    },
    async authorize(client, params, res) {
      if (params.resource && params.resource.href !== resource.href) throw new InvalidTargetError();
      const requested = (params.scopes || []).filter((s) => s !== "offline_access");
      if (requested.some((s) => !supportedScopes.includes(s)))
        throw new InvalidScopeError("Unsupported scope");
      for (const [id, p] of pending) if (p.expires < Date.now()) pending.delete(id);
      if (pending.size >= 64 || !currentConsentKey) return res.sendStatus(403);
      const nonce = secret();
      const scopes = [...new Set([scope, ...requested])];
      pending.set(nonce, {
        redirectUri: params.redirectUri,
        codeChallenge: params.codeChallenge,
        state: params.state,
        scopes,
        clientId: client.client_id,
        expires: Date.now() + 300000,
        failures: 0,
      });
      const choice = allowWrite
        ? '<p><label><input type="checkbox" name="collaborate" value="yes" checked>允许协作：新建会话、发送任务和中断指定任务。Codex 可执行命令并修改项目文件。</label></p>'
        : "";
      res.type("html")
        .send(`<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Codex Phone MCP</title>
        <body style="font-family:system-ui,sans-serif;max-width:36rem;margin:4rem auto;padding:0 1rem;line-height:1.6">
        <h2>允许 ChatGPT 读取${allProjects ? "所有本机 Codex 项目及无项目聊天" : " codex-phone 项目"}的会话和执行记录？</h2>
        ${allProjects ? "<p>范围包括今后在 Codex 中添加的本机项目。无项目聊天单独存放。</p>" : ""}
        <p>仅在你本人刚刚发起连接时继续。请输入本机保存的一次性授权密钥（不要填写手机配对码）。</p>
        <form method="post" action="/consent"><input type="hidden" name="nonce" value="${nonce}">
        <p><input type="password" name="key" autocomplete="off" required style="font-size:1rem;padding:.5rem;width:100%;box-sizing:border-box"></p>
        ${choice}<button type="submit">确认授权</button></form></body>`);
    },
    async challengeForAuthorizationCode(client, code) {
      const actualClientId = client.client_id;
      if (
        !grantCode ||
        grantCode.clientId !== actualClientId ||
        !equal(grantCode.code, code) ||
        grantCode.expires < Date.now() ||
        usedCodes.has(code)
      )
        throw new InvalidGrantError();
      return grantCode.codeChallenge;
    },
    async exchangeAuthorizationCode(client, code, _verifier, redirect, target) {
      await this.challengeForAuthorizationCode(client, code);
      if (
        !grantCode ||
        grantCode.code !== code ||
        grantCode.redirectUri !== redirect ||
        (target && target.href !== resource.href)
      ) {
        usedCodes.add(code);
        throw new InvalidGrantError();
      }
      const { scopes } = grantCode;
      usedCodes.add(code);
      if (usedCodes.size > 256) usedCodes.delete(usedCodes.values().next().value);
      grantCode = null;
      currentConsentKey = null;
      accesses.clear();
      canWrite = scopes.includes(writeScope);
      activeClientId = client.client_id;
      validUntil = Date.now() + 86400000;
      currentRefresh = secret();
      await persist();
      return issue(client.client_id, scopes, client.client_id);
    },
    async exchangeRefreshToken(client, token, scopes, target) {
      const actualClientId = client.client_id;
      if (
        !currentRefresh ||
        !equal(token, currentRefresh) ||
        activeClientId !== actualClientId ||
        validUntil <= Date.now() ||
        (target && target.href !== resource.href) ||
        scopes?.some(
          (value) => !supportedScopes.includes(value) || (value === writeScope && !canWrite),
        )
      )
        throw new InvalidGrantError();
      if (scopes?.length && !scopes.includes(writeScope)) {
        canWrite = false;
        accesses.clear();
      }
      currentRefresh = secret();
      await persist();
      return issue(client.client_id, canWrite ? [scope, writeScope] : [scope], actualClientId);
    },
    async verifyAccessToken(token) {
      const found = accesses.get(token);
      const actualClientId = found ? found.actualClientId : null;
      if (!found || found.expiresAt * 1000 <= Date.now() || activeClientId !== actualClientId) {
        if (found) accesses.delete(token);
        throw new InvalidTokenError();
      }
      return found;
    },
  };
  const assertions = new Map();
  app.post(
    "/token",
    express.urlencoded({ extended: false, limit: "32kb" }),
    async (req, res, next) => {
      try {
        if (
          req.body.client_assertion_type ===
            "urn:ietf:params:oauth:client-assertion-type:jwt-bearer" &&
          typeof req.body.client_assertion === "string" &&
          typeof req.body.client_id === "string" &&
          req.body.client_id.startsWith("https://chatgpt.com/oauth/")
        ) {
          if (jwksCache.expires < Date.now()) {
            const doc = await fetchJsonUrl("https://chatgpt.com/oauth/jwks.json");
            if (!Array.isArray(doc?.keys)) throw new Error("JWKS unavailable");
            const keys = new Map();
            for (const jwk of doc.keys) {
              if (jwk.kid) keys.set(jwk.kid, await importJWK(jwk, jwk.alg || "RS256"));
            }
            jwksCache = { keys, expires: Date.now() + 3600000 };
          }
          const [headerB64] = req.body.client_assertion.split(".");
          const header = JSON.parse(Buffer.from(headerB64, "base64url").toString("utf8"));
          const key = jwksCache.keys.get(header.kid);
          if (!key) throw new Error("Unknown kid");
          const { payload } = await jwtVerify(req.body.client_assertion, key, {
            issuer: req.body.client_id,
            subject: req.body.client_id,
            audience: [origin, origin + "/token"],
            algorithms: ["RS256"],
            requiredClaims: ["exp", "jti"],
          });
          if (
            payload.exp * 1000 < Date.now() - 60000 ||
            payload.exp * 1000 > Date.now() + 10 * 60000
          )
            throw new Error("Assertion expired");
          const client = await provider.clientsStore.getClient(req.body.client_id);
          if (!client) throw new Error("Unknown client");
          for (const [key, expires] of assertions)
            if (expires <= Date.now()) assertions.delete(key);
          if (!payload.jti || assertions.has(payload.jti)) throw Error("Repeated assertion");
          assertions.set(payload.jti, payload.exp * 1000);
          delete req.body.client_assertion;
          delete req.body.client_assertion_type;
        } else if (req.body.client_assertion || req.body.client_assertion_type)
          throw Error("Invalid assertion");
      } catch {
        return res.status(401).json({ error: "invalid_client" });
      }
      next();
    },
  );

  app.get("/consent", (_req, res) => res.status(405).sendStatus(405));
  app.post("/consent", express.urlencoded({ extended: false, limit: "2kb" }), async (req, res) => {
    const p = pending.get(req.body?.nonce);
    if (!p || p.expires <= Date.now()) return res.sendStatus(403);
    const originHeader = req.headers.origin;
    if (
      (originHeader !== origin &&
        !(originHeader === "null" && req.headers["sec-fetch-site"] === "same-origin")) ||
      !currentConsentKey ||
      !equal(String(req.body.key || "").trim(), currentConsentKey)
    ) {
      p.failures++;
      if (p.failures >= 5) pending.delete(req.body.nonce);
      return res.sendStatus(403);
    }
    if (req.body.collaborate !== "yes") p.scopes = p.scopes.filter((value) => value !== writeScope);
    else if (allowWrite && !p.scopes.includes(writeScope)) p.scopes.push(writeScope);
    pending.clear();
    grantCode = { ...p, code: secret(), expires: Date.now() + 90000 };
    const url = new URL(p.redirectUri);
    url.searchParams.set("code", grantCode.code);
    if (p.state) url.searchParams.set("state", p.state);
    const callback = url.href
      .replaceAll("&", "&amp;")
      .replaceAll('"', "&quot;")
      .replaceAll("<", "&lt;");
    res.type("html").send(`<!doctype html><html lang="zh-CN"><head>
      <meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
      <meta http-equiv="refresh" content="0;url=${callback}">
      <title>返回 ChatGPT</title></head><body>
      <p>密钥已验证，正在返回 ChatGPT 完成连接。</p>
      <p>如果页面停在这里，请在 90 秒内点击 <a href="${callback}" rel="noreferrer">返回 ChatGPT</a>。</p>
      </body></html>`);
  });
  app.get("/.well-known/oauth-protected-resource", (_req, res) =>
    res.json({
      resource: resource.href,
      authorization_servers: [origin],
      scopes_supported: supportedScopes,
    }),
  );
  const oauthMetadata = {
    ...createOAuthMetadata({
      issuerUrl,
      baseUrl: issuerUrl,
      scopesSupported: supportedScopes,
      provider,
    }),
    issuer: origin,
    authorization_response_iss_parameter_supported: false,
    client_id_metadata_document_supported: true,
    token_endpoint_auth_methods_supported: ["none", "private_key_jwt"],
  };
  app.get(
    ["/.well-known/oauth-authorization-server/mcp", "/.well-known/openid-configuration"],
    (_req, res) => res.json(oauthMetadata),
  );
  app.get("/.well-known/oauth-authorization-server", (_req, res) => res.json(oauthMetadata));
  app.get("/.well-known/oauth-protected-resource/mcp", (_req, res) =>
    res.json({
      resource: resource.href,
      authorization_servers: [origin],
      scopes_supported: supportedScopes,
    }),
  );
  app.use(
    mcpAuthRouter({
      provider,
      issuerUrl,
      resourceServerUrl: resource,
      scopesSupported: supportedScopes,
    }),
  );
  app.use(
    "/mcp",
    (req, res, next) => {
      if (req.headers.origin && ![origin, "https://chatgpt.com"].includes(req.headers.origin))
        return res.sendStatus(403);
      next();
    },
    requireBearerAuth({
      verifier: provider,
      requiredScopes: [scope],
      expectedResource: resource,
      resourceMetadataUrl: origin + "/.well-known/oauth-protected-resource/mcp",
    }),
  );
  app.post("/mcp", express.json({ limit: "64kb" }), async (req, res) => {
    const authorized = await provider.verifyAccessToken(req.auth.token);
    const server = makeServer(
      rpc,
      allowWrite && authorized.scopes.includes(writeScope),
      allProjects,
    );
    const transport = new StreamableHTTPServerTransport({
      sessionIdGenerator: undefined,
      enableJsonResponse: true,
    });
    res.on("close", () => {
      void server.close();
    });
    await server.connect(transport);
    await transport.handleRequest(req, res, req.body);
  });
  app.all("/mcp", (_, res) => res.set("Allow", "POST").sendStatus(405));
  app.use((_err, _req, res, _next) => {
    if (!res.headersSent) res.sendStatus(400);
    else res.end();
  });
  return app;
}

export function defaultMcpStateDir() {
  return join(homedir(), "AppData", "Local", "codex-phone-mcp");
}

if (import.meta.main) {
  const origin = process.env.MCP_ORIGIN;
  const port = Number(process.env.MCP_PORT || 8789);
  const stateDir = process.env.CODEX_PHONE_MCP_STATE || defaultMcpStateDir();
  const connection = await readJSON(join(stateDir, "gateway.json"));
  if (
    !Number.isInteger(connection.port) ||
    connection.port < 1 ||
    connection.port > 65535 ||
    !connection.deviceId ||
    !connection.readKey
  )
    throw Error("Invalid gateway configuration");
  const allowWrite = process.env.MCP_ALLOW_WRITE === "1" && !!connection.writeKey;
  if (!allowWrite) delete connection.writeKey;
  const rpc = connectGateway(connection);
  const allProjects = connection.allProjects === true;
  const status = await rpc("get_system_status", {});
  if (status.allProjects !== allProjects) throw Error("Gateway policy mismatch");
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw Error("Invalid MCP port");
  const binding = createHash("sha256")
    .update(JSON.stringify([origin, connection.deviceId, connection.readKey, allProjects]))
    .digest("hex");
  const stateFile = join(stateDir, "oauth-state.json");
  const consentFile = join(stateDir, "consent-key.txt");
  const saved = await readJSON(stateFile, {});
  const consentKey = secret();
  const app = createApp({
    origin,
    stateFile,
    saved,
    consentKey,
    rpc,
    allowWrite,
    allProjects,
    binding,
  });
  const listener = await new Promise((resolve, reject) => {
    const server = app.listen(port, "127.0.0.1", () => resolve(server)).once("error", reject);
  });
  await writeFile(consentFile, consentKey + "\n", { mode: 0o600 });
  const shutdown = () => listener.close();
  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);
  console.log("ChatGPT MCP URL:", origin + "/mcp", "Local port:", port);
  console.log("One-time consent key is saved at:", consentFile);
}










