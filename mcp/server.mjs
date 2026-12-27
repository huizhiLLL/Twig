import { randomBytes } from "node:crypto";
import { win32 } from "node:path";
import { createInterface } from "node:readline/promises";
import express from "express";
import { mcpAuthRouter } from "@modelcontextprotocol/sdk/server/auth/router.js";
import { requireBearerAuth } from "@modelcontextprotocol/sdk/server/auth/middleware/bearerAuth.js";
import { InvalidGrantError, InvalidClientMetadataError, InvalidTokenError, InvalidTargetError } from "@modelcontextprotocol/sdk/server/auth/errors.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { makeServer, pair } from "./bridge.mjs";

const secret = () => randomBytes(32).toString("base64url");
const scope = "threads.read";

// Single-user pilot. No state survives process exit, including client registrations.
export function createApp({ origin, projects, rpc, consentKey }) {
  const issuerUrl = new URL(origin);
  if (issuerUrl.protocol !== "https:" || issuerUrl.origin !== origin || !consentKey)
    throw Error("Expected HTTPS origin without trailing slash and a consent key");
  const resource = new URL("/mcp", issuerUrl);
  const app = express();
  app.disable("x-powered-by");
  app.use((req, res, next) => {
    res.set("Cache-Control", "no-store");
    res.set("Referrer-Policy", "no-referrer");
    res.set("Content-Security-Policy", "default-src 'none'; frame-ancestors 'none'; base-uri 'none'");
    if (req.headers.host !== issuerUrl.host) return res.sendStatus(403);
    next();
  });
  const clients = new Map(), pending = new Map();
  let grant, access, refresh, validUntil;
  const provider = {
    clientsStore: {
      async getClient(id) { return clients.get(id); },
      async registerClient(client) {
        if (clients.size >= 64 || client.redirect_uris.length !== 1 ||
          !/^https:\/\/chatgpt\.com\/(connector_platform_oauth_redirect|connector\/oauth\/[a-zA-Z0-9_-]+)$/.test(client.redirect_uris[0]))
          throw new InvalidClientMetadataError("Expected ChatGPT callback");
        clients.set(client.client_id, client);
        return client;
      },
    },
    async authorize(client, params, res) {
      if (params.resource?.href !== resource.href) throw new InvalidTargetError();
      for (const [id, p] of pending) if (p.expires < Date.now()) pending.delete(id);
      if (pending.size >= 64 || !consentKey) return res.sendStatus(403);
      const nonce = secret();
      pending.set(nonce, { ...params, clientId: client.client_id, expires: Date.now() + 300000 });
      res.type("html").send(`<!doctype html><meta charset=utf-8><title>Codex Phone</title>
        <h2>允许 ChatGPT 读取 ${Object.keys(projects).join(", ")} 的会话？</h2>
        <p>只在自己发起连接时输入本机 MCP 终端显示的一次性授权密钥。不要填写手机配对码。</p>
        <form method="post" action="/consent"><input type="hidden" name="nonce" value="${nonce}">
        <input type="password" name="key" autocomplete="off" required><button>授权只读访问</button></form>`);
    },
    async challengeForAuthorizationCode(client, code) {
      if (!grant || grant.clientId !== client.client_id || grant.code !== code ||
          grant.expires < Date.now()) throw new InvalidGrantError();
      return grant.codeChallenge;
    },
    async exchangeAuthorizationCode(client, code, _verifier, redirect, target) {
      await this.challengeForAuthorizationCode(client, code);
      if (!grant || grant.redirectUri !== redirect || target?.href !== resource.href)
        throw new InvalidGrantError();
      grant = null;
      validUntil = Date.now() + 86400000;
      return issue(client.client_id);
    },
    async exchangeRefreshToken(client, token, scopes, target) {
      if (!refresh || refresh.clientId !== client.client_id || refresh.token !== token ||
          validUntil <= Date.now() || target?.href !== resource.href ||
          scopes?.some(s => s !== scope && s !== "offline_access")) throw new InvalidGrantError();
      return issue(client.client_id);
    },
    async verifyAccessToken(token) {
      if (!access || access.token !== token || access.expiresAt * 1000 <= Date.now())
        throw new InvalidTokenError();
      return access;
    },
  };
  function issue(clientId) {
    const expiresAt = Math.floor(Math.min(validUntil, Date.now() + 3600000) / 1000);
    access = { token: secret(), clientId, resource, scopes: [scope], expiresAt };
    refresh = { token: secret(), clientId };
    return { token_type: "Bearer", scope, access_token: access.token,
      refresh_token: refresh.token, expires_in: expiresAt - Math.floor(Date.now() / 1000) };
  }
  app.post("/consent", express.urlencoded({ extended: false, limit: "2kb" }), (req, res) => {
    const p = pending.get(req.body?.nonce);
    if (!p || p.expires <= Date.now() || req.headers.origin !== origin ||
        !consentKey || req.body.key !== consentKey) return res.sendStatus(403);
    pending.clear();
    consentKey = null;
    grant = { ...p, code: secret(), expires: Date.now() + 90000 };
    const url = new URL(p.redirectUri);
    url.searchParams.set("code", grant.code);
    if (p.state) url.searchParams.set("state", p.state);
    res.redirect(303, url.href);
  });
  app.use(mcpAuthRouter({ provider, issuerUrl, resourceServerUrl: resource, scopesSupported: [scope] }));
  app.use("/mcp", (req, res, next) => {
    if (req.headers.origin && ![origin, "https://chatgpt.com"].includes(req.headers.origin))
      return res.sendStatus(403);
    next();
  }, requireBearerAuth({ verifier: provider, requiredScopes: [scope],
    expectedResource: resource, resourceMetadataUrl: origin + "/.well-known/oauth-protected-resource/mcp" }));
  app.post("/mcp", express.json({ limit: "64kb" }), async (req, res) => {
    const server = makeServer(rpc, projects);
    const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
    res.on("close", () => { void server.close(); });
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

export function parseProjects(json) {
  const projects = JSON.parse(json);
  if (!projects || Array.isArray(projects) || typeof projects !== "object" ||
      !Object.keys(projects).length) throw Error("Set MCP_PROJECTS");
  for (const [key, path] of Object.entries(projects)) {
    if (!/^[a-zA-Z0-9][\w.-]{0,63}$/.test(key) || typeof path !== "string" ||
        !/^[a-zA-Z]:[\\/]/.test(path)) throw Error("Invalid project alias or Windows path");
    projects[key] = win32.normalize(path).replace(/\\$/, "");
  }
  return projects;
}

if (import.meta.main) {
  const origin = process.env.MCP_ORIGIN;
  const projects = parseProjects(process.env.MCP_PROJECTS);
  const port = Number(process.env.MCP_PORT || 8789);
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw Error("Invalid MCP port");
  const consentKey = secret();
  let gateway;
  const app = createApp({ origin, projects, consentKey, rpc: (...args) => gateway(...args) });
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  const code = await rl.question("Local gateway pairing code (visible): ").finally(() => rl.close());
  gateway = await pair(Number(process.env.GATEWAY_PORT), code.trim());
  app.listen(port, "127.0.0.1", () => {
    console.log("ChatGPT MCP URL:", origin + "/mcp", "Local port:", port);
    console.log("One-time consent key (private, enter only on your own consent page):", consentKey);
  });
}
