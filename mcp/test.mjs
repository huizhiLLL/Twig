import test from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import { once } from "node:events";
import { createHash, randomBytes } from "node:crypto";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createApp, parseProjects } from "./server.mjs";
import { PhoneAuth } from "../src/auth.mjs";
import { pair } from "./bridge.mjs";

async function listen(t, handler) {
  const server = http.createServer(handler).listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => server.close());
  return server.address().port;
}

test("project allowlist fails closed", () => {
  for (const bad of ["{}", "null", "[]", '{"a":"."}', '{"<":"D:/demo"}'])
    assert.throws(() => parseProjects(bad));
});

test("Windows project cwd matching is case-insensitive and read-only", async () => {
  const { makeServer } = await import("./bridge.mjs");
  const calls = [];
  const rpc = async (method) => (calls.push(method), method === "thread/list")
    ? { data: [{ id: "t1", cwd: "d:\\Demo\\Project\\", archived: false, ephemeral: false, preview: "hi" }] }
    : { thread: { id: "t1", cwd: "D:/demo/project", turns: [{ items: [{ type: "userMessage", content: [{ type: "image" }] }] }] } };
  const server = makeServer(rpc, { demo: "D:\\Demo\\Project" });
  const { Client } = await import("@modelcontextprotocol/sdk/client/index.js");
  const { InMemoryTransport } = await import("@modelcontextprotocol/sdk/inMemory.js");
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: "test", version: "1" });
  await Promise.all([server.connect(serverTransport), client.connect(clientTransport)]);
  const listed = await client.callTool({ name: "list_threads", arguments: { project: "demo" } });
  assert.deepEqual(JSON.parse(listed.content[0].text).threads.map(t => t.id), ["t1"]);
  const read = await client.callTool({ name: "read_thread", arguments: { project: "demo", threadId: "t1" } });
  assert.deepEqual(JSON.parse(read.content[0].text).messages, [{ role: "user", text: "" }]);
  server.close();
});

test("mock phone pairing → OAuth PKCE → stateless MCP → scoped desktop RPC", async t => {
  const thread = { id: "one", cwd: "D:/demo", name: "Test", turns: [{ items: [
    { type: "userMessage", content: [{ type: "text", text: "hello" }] },
    { type: "commandExecution", text: "private command" },
    { type: "agentMessage", text: "world" },
  ] }] };
  const other = { ...thread, id: "two", cwd: "D:/demo-private", name: "hidden" };
  const calls = [];
  const auth = new PhoneAuth({ deviceId: "pc" }, { phones: [], sessions: [], pairing: null });
  const { code } = await auth.pairCode();
  const gateway = await listen(t, async (req, res) => {
    let body = "";
    for await (const chunk of req) body += chunk;
    const send = x => res.end(JSON.stringify(x));
    if (req.url === "/phone-api/info") return send({ deviceId: "pc" });
    if (req.url === "/phone-api/pair") {
      const { token, ...data } = await auth.pair(JSON.parse(body));
      res.setHeader("Set-Cookie", "bridge_phone_session=" + token + "; HttpOnly; Secure");
      return send(data);
    }
    if (!auth.authorized(req)) {
      res.statusCode = 401;
      return send({ error: "phone_not_authorized" });
    }
    assert.equal(req.url, "/codex-api/rpc");
    const { method, params, deviceId } = JSON.parse(body);
    assert.equal(deviceId, "pc");
    calls.push(method);
    if (method === "thread/list") return send({ result: { data: [thread, other] } });
    assert.equal(method, "thread/read");
    return send({ result: { thread: params.threadId === "one" ? thread : other } });
  });
  const rpc = await pair(gateway, code);
  await assert.rejects(rpc("turn/start", {}));
  const origin = "https://mcp.example.org", resource = origin + "/mcp";
  const port = await listen(t, createApp({ origin, consentKey: "test-consent",
    projects: parseProjects('{"demo":"D:/demo"}'), rpc }));
  let token;
  async function request(path, data, form = false, headers = {}) {
    const req = http.request({ host: "127.0.0.1", port, path, method: data ? "POST" : "GET",
      headers: { host: "mcp.example.org", accept: "application/json, text/event-stream",
        "content-type": form ? "application/x-www-form-urlencoded" : "application/json",
        ...(token && { authorization: "Bearer " + token }), ...headers } });
    req.end(data && (form ? new URLSearchParams(data).toString() : JSON.stringify(data)));
    const [res] = await once(req, "response");
    let body = "";
    for await (const c of res) body += c;
    return { status: res.statusCode, headers: res.headers, body, json: () => JSON.parse(body) };
  }
  assert.equal((await request("/mcp", {})).status, 401);
  assert.ok((await request("/mcp", {})).headers["www-authenticate"].includes("resource_metadata="));
  assert.equal((await request("/mcp", {}, false, { origin: "https://evil.example" })).status, 403);
  assert.equal((await request("/.well-known/oauth-protected-resource/mcp")).json().resource, resource);
  assert.equal((await request("/.well-known/oauth-protected-resource")).json().resource, resource);
  const meta = (await request("/.well-known/oauth-authorization-server")).json();
  assert.ok(meta.scopes_supported.includes("openid"));
  assert.ok(meta.scopes_supported.includes("offline_access"));
  const redirect_uri = "https://chatgpt.com/connector/oauth/demo";
  const register = url => request("/register", { redirect_uris: [url], token_endpoint_auth_method: "none" });
  assert.equal((await register("https://evil.example")).status, 400);
  const { client_id } = (await register(redirect_uri)).json();
  assert.ok(client_id);
  const code_verifier = randomBytes(32).toString("base64url");
  const code_challenge = createHash("sha256").update(code_verifier).digest("base64url");
  const q = { client_id, redirect_uri, code_challenge, resource, state: "abc",
    code_challenge_method: "S256", response_type: "code", scope: "threads.read" };
  const login = await request("/authorize?" + new URLSearchParams(q));
  assert.ok(login.headers["content-security-policy"].includes("form-action 'self'"));
  const nonce = /name="nonce" value="([^"]+)"/.exec(login.body)?.[1];
  assert.ok(nonce, login.body);
  const consent = key => request("/consent", { nonce, key }, true, { origin });
  assert.equal((await consent("wrong")).status, 403);
  assert.equal((await request("/consent", { nonce, key: "test-consent" }, true, { origin: "https://evil.example" })).status, 403);
  const completion = await consent("test-consent");
  assert.equal(completion.status, 200);
  assert.equal(completion.headers["referrer-policy"], "no-referrer");
  assert.equal(completion.headers["cache-control"], "no-store");
  const link = /<a href="([^"]+)"/.exec(completion.body)[1];
  assert.ok(completion.body.includes(`http-equiv="refresh" content="0;url=${link}"`));
  const redirect = new URL(link.replaceAll("&amp;", "&"));
  assert.equal(redirect.origin + redirect.pathname, redirect_uri);
  assert.equal(redirect.searchParams.get("state"), "abc");
  assert.equal((await consent("test-consent")).status, 403);
  const grant = { client_id, redirect_uri, code_verifier, resource,
    grant_type: "authorization_code", code: redirect.searchParams.get("code") };
  assert.equal((await request("/token", { ...grant, code_verifier: "a".repeat(43) }, true)).status, 400);
  const tokens = (await request("/token", grant, true)).json();
  assert.ok(tokens.access_token, JSON.stringify(tokens));
  assert.equal((await request("/token", grant, true)).status, 400);
  token = tokens.access_token;
  const call = async (method, params = {}) => (await request("/mcp", {
    jsonrpc: "2.0", id: 1, method, params })).json();
  const init = await call("initialize", { protocolVersion: "2025-06-18",
    clientInfo: { name: "test", version: "1" }, capabilities: {} });
  assert.ok(init.result.capabilities.tools);
  const tools = (await call("tools/list")).result.tools;
  assert.deepEqual(tools.map(t => t.name).sort(), ["list_projects", "list_threads", "read_thread"]);
  assert.ok(tools.every(t => t.annotations.readOnlyHint));
  const use = async (name, args) => (await call("tools/call", { name, arguments: args })).result;
  const read = async (name, args) => JSON.parse((await use(name, args)).content[0].text);
  assert.deepEqual(await read("list_projects", {}), { projects: ["demo"] });
  assert.deepEqual((await read("list_threads", { project: "demo" })).threads.map(t => t.id), ["one"]);
  const result = await read("read_thread", { project: "demo", threadId: "one" });
  assert.deepEqual(result.messages.map(m => m.text), ["hello", "world"]);
  assert.equal((await use("read_thread", { project: "demo", threadId: "two" })).isError, true);
  assert.deepEqual(calls, ["thread/list", "thread/read", "thread/read", "thread/read"]);
  await auth.revoke(auth.list()[0].phoneId);
  assert.equal((await use("list_threads", { project: "demo" })).isError, true);
  const refresh = { grant_type: "refresh_token", client_id, resource, refresh_token: tokens.refresh_token };
  const refreshed = (await request("/token", refresh, true)).json();
  assert.ok(refreshed.access_token);
  assert.equal((await request("/mcp", { jsonrpc: "2.0", id: 2, method: "tools/list", params: {} }, false, { authorization: "Bearer " + tokens.access_token })).status, 200);
  assert.equal((await request("/token", refresh, true)).status, 400);
  assert.equal((await request("/mcp", {}, false, { authorization: "Bearer invalid" })).status, 401);
  assert.equal((await request("/mcp", { jsonrpc: "2.0", id: 3, method: "tools/list", params: {} }, false, { authorization: "Bearer " + tokens.access_token })).status, 200);
});



