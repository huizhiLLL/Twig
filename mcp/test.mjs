import test from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import { once } from "node:events";
import { createHash, randomBytes } from "node:crypto";
import { createApp } from "./server.mjs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { EventEmitter } from "node:events";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { configure } from "./configure.mjs";
import { saveJSON, readJSON } from "../src/state.mjs";
import { serve } from "../src/service.mjs";
import { connectGateway, makeServer } from "./bridge.mjs";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { createControl, listen as bind } from "../src/gateway.mjs";
import { OperationJournal } from "../src/operations.mjs";
import { createMcpAccess } from "../src/mcp-access.mjs";
import { requestControl } from "../src/control-auth.mjs";

async function fixture(context) {
  const root = "D:/demo";
  const thread = {
    id: "one",
    cwd: "d:\\Demo",
    status: { type: "idle" },
    name: "Test",
    turns: [
      {
        id: "first",
        status: "completed",
        items: [
          { type: "userMessage", content: [{ type: "text", text: "hello" }] },
          {
            type: "commandExecution",
            command: "npm test",
            aggregatedOutput: "password=secret",
            exitCode: 0,
          },
          { type: "fileChange", changes: [{ path: "index.js", diff: "+test" }] },
          { type: "agentMessage", text: "world" },
        ],
      },
    ],
  };
  const other = { ...thread, id: "two", cwd: root + "-private" };
  const calls = [];
  const pending = [];
  const driver = {
    epoch: "test",
    health: async () => ({ ok: true }),
    async rpc(method, params) {
      calls.push({ method, params });
      switch (method) {
        case "thread/list":
          return params.cursor ? { data: [thread] } : { data: [other], nextCursor: "page2" };
        case "thread/read":
          return { thread: params.threadId === "one" ? thread : other };
        case "model/list":
          return {
            data: [{ model: "demo", supportedReasoningEfforts: [{ reasoningEffort: "high" }] }],
          };
        case "codex-web/local/server-requests/pending":
          return pending;
        case "thread/start":
          return { thread: { id: "new", cwd: params.cwd } };
        case "turn/start": {
          const turn = { id: "run", status: "inProgress", items: [] };
          thread.turns.push(turn);
          return { turn };
        }
        case "turn/interrupt":
          thread.turns.at(-1).status = "interrupted";
          return;
        default:
          throw Error("unexpected method");
      }
    },
  };
  const journal = new OperationJournal({ operations: [] });
  const run = createMcpAccess({ root, driver, journal });
  const config = { deviceId: "pc", adminSecret: "admin" };
  const keys = { readKey: "test-read", writeKey: "test-write" };
  const gateway = createControl({
    config,
    upstream: { attachWebSocket() {} },
    mcp: { ...keys, run },
    actions: async () => ({}),
  });
  const port = await bind(gateway, 0);
  context.after(() => gateway.close());
  const rpc = connectGateway({ ...keys, deviceId: config.deviceId, port });
  return { rpc, calls, thread, pending, driver, port };
}

const project = "codex-phone";
const target = { project, threadId: "one" };
const submit = { ...target, message: "test", requestId: "request-123" };

test("private provisioning and gateway service startup expose only project capabilities", async (context) => {
  const directory = await mkdtemp(join(tmpdir(), "mcp-scope-"));
  const state = join(directory, "gateway");
  const adapter = join(directory, "adapter");
  const config = {
    application: "codex-phone",
    deviceId: "fixture",
    deviceName: "fixture",
    adminSecret: "fixture-admin",
    agentSecret: "fixture-agent",
    ports: { gateway: 0, control: 1, desktop: 0 },
    relay: { provider: "provided", endpoint: "" },
  };
  context.after(() => rm(directory, { recursive: true, force: true }));
  await saveJSON(join(state, "config.json"), config);
  await configure(state, adapter, "D:/demo", true);
  config.ports.control = 0;
  const driver = Object.assign(new EventEmitter(), {
    state: "ready",
    connect: async () => {},
    close: async () => {},
    health: async () => ({ ok: true }),
    rpc: async (method) =>
      method === "thread/start" ? { thread: { id: "created", cwd: "D:/demo" } } : { data: [] },
  });
  const relay = { start: async () => {}, stop: async () => {}, health: async () => ({ ok: true }) };
  const service = await serve(config, state, {
    driver,
    relay,
    ensureDesktop: async () => ({ ok: true, reused: true }),
  });
  try {
    await configure(state, adapter, "D:/demo", true);
    const connection = await readJSON(join(adapter, "gateway.json"));
    assert.equal(connection.adminSecret, undefined);
    const rpc = connectGateway(connection);
    assert.equal((await rpc("get_system_status", {}, true)).writable, true);
    assert.equal(
      (await rpc("create_thread", { project, requestId: "fixture-create" }, true)).threadId,
      "created",
    );
    const probe = http.createServer();
    const port = await bind(probe, 0);
    await new Promise((resolve) => probe.close(resolve));
    const child = spawn(
      process.execPath,
      [fileURLToPath(new URL("./server.mjs", import.meta.url))],
      {
        windowsHide: true,
        stdio: ["ignore", "pipe", "ignore"],
        env: {
          ...process.env,
          MCP_ORIGIN: "https://mcp.example.org",
          MCP_PORT: String(port),
          CODEX_PHONE_MCP_STATE: adapter,
          MCP_ALLOW_WRITE: "1",
          MCP_ACCESS_LOG: "",
        },
      },
    );
    const closed = once(child, "close");
    try {
      await once(child.stdout, "data", { signal: AbortSignal.timeout(10000) });
      const probeRequest = async (path) => {
        const request = http.get({
          host: "127.0.0.1",
          port,
          path,
          headers: { host: "mcp.example.org" },
        });
        const [response] = await once(request, "response");
        let body = "";
        for await (const chunk of response) body += chunk;
        return { status: response.statusCode, body: JSON.parse(body) };
      };
      assert.equal((await probeRequest("/mcp")).status, 401);
      assert.ok(
        (
          await probeRequest("/.well-known/oauth-authorization-server")
        ).body.scopes_supported.includes("threads.write"),
      );
    } finally {
      child.kill();
      await closed;
    }
    await configure(state, adapter, "D:/demo", true, true);
    const expanded = await readJSON(join(adapter, "gateway.json"));
    assert.equal(expanded.allProjects, true);
    assert.ok(expanded.readKey !== connection.readKey && expanded.writeKey !== connection.writeKey);
    await assert.rejects(connectGateway(expanded)("list_projects", {}));
  } finally {
    await service.cleanup();
  }
});

test("lost response is uncertain and cannot be sent again with another ID", async (context) => {
  const { driver, rpc } = await fixture(context);
  const original = driver.rpc;
  let dispatched = 0;
  driver.rpc = async (method, params) => {
    if (method !== "turn/start") return original(method, params);
    dispatched++;
    throw Error("transport disconnected");
  };
  await assert.rejects(rpc("send_message", submit, true));
  assert.equal(
    (await rpc("get_operation", { project, requestId: submit.requestId })).status,
    "uncertain",
  );
  await assert.rejects(rpc("send_message", { ...submit, requestId: "request-456" }, true));
  assert.equal(dispatched, 1);
});

test("signed gateway separates read, dispatch and administrative authority", async (context) => {
  const { rpc, port, calls } = await fixture(context);
  const reader = { ports: { control: port }, deviceId: "pc", adminSecret: "test-read" };
  await assert.rejects(requestControl(reader, "stop", {}));
  await assert.rejects(requestControl(reader, "mcp-write", { name: "send_message", args: submit }));
  await assert.rejects(
    requestControl(reader, "mcp-read", { name: "send_message", args: submit }),
    /read_only/,
  );
  await assert.rejects(
    rpc("send_message", { ...submit, threadId: "two" }, true),
    /outside_project/,
  );
  await assert.rejects(rpc("create_thread", { project: "other", requestId: "request-abc" }, true));
  await assert.rejects(rpc("turn/start", submit, true));
  assert.ok(!calls.some((call) => call.method.endsWith("/start")));
});

test("paginated messages, command results, scoped requests and patch data", async (context) => {
  const { rpc, thread, pending } = await fixture(context);
  pending.push(
    { conversationId: "two", method: "approval" },
    {
      conversationId: "one",
      method: "item/tool/requestUserInput",
      params: { questions: [{ question: "Which?" }] },
    },
  );
  assert.equal((await rpc("get_project", { project })).pending, 1);
  assert.equal((await rpc("list_pending_requests", { project })).requests[0].kind, "question");
  assert.deepEqual((await rpc("list_models", { project })).models[0].efforts, ["high"]);
  assert.equal((await rpc("get_thread_changes", target)).messages[0].text, "+test");
  const records = await rpc("get_turn_details", { ...target, turnId: "first" });
  assert.equal(records.messages[1].exitCode, 0);
  assert.equal(records.messages[1].text, "[redacted]");
  thread.turns[0].items.at(-1).text = "好".repeat(1601);
  const latest = await rpc("read_thread", { ...target, limit: 1 });
  const earlier = await rpc("read_thread", { ...target, before: latest.before });
  assert.equal(earlier.messages.at(-1).text.length, 1600);
  assert.equal(latest.messages[0].text, "好");
  await assert.rejects(rpc("read_thread", { ...target, before: "bad" }), /stale_cursor/);
});

for (const mode of ["read", "unchecked", "write"])
  test("OAuth PKCE and scoped MCP tools: " + mode, async (t) => {
    const { rpc, calls } = await fixture(t);
    const origin = "https://mcp.example.org",
      resource = origin + "/mcp";
    const app = createApp({
      origin,
      rpc,
      allowWrite: mode !== "read",
      consentKey: "test-consent",
      binding: "new-project",
      saved: {
        binding: "old-project",
        activeClientId: "old-client",
        validUntil: Date.now() + 60000,
        refreshToken: "old-token",
        clients: { "old-client": { client_id: "old-client" } },
      },
    });
    const server = http.createServer(app).listen(0, "127.0.0.1");
    await once(server, "listening");
    t.after(() => server.close());
    const port = server.address().port;
    let token;
    async function request(path, data, form = false, headers = {}) {
      const req = http.request({
        host: "127.0.0.1",
        port,
        path,
        method: data ? "POST" : "GET",
        headers: {
          host: "mcp.example.org",
          accept: "application/json, text/event-stream",
          "content-type": form ? "application/x-www-form-urlencoded" : "application/json",
          ...(token && { authorization: "Bearer " + token }),
          ...headers,
        },
      });
      req.end(data && (form ? new URLSearchParams(data).toString() : JSON.stringify(data)));
      const [res] = await once(req, "response");
      let body = "";
      for await (const c of res) body += c;
      return { status: res.statusCode, headers: res.headers, body, json: () => JSON.parse(body) };
    }
    assert.equal(
      (
        await request(
          "/token",
          { client_id: "old-client", grant_type: "refresh_token", refresh_token: "old-token" },
          true,
        )
      ).status,
      400,
    );
    assert.equal((await request("/mcp", {})).status, 401);
    assert.ok(
      (await request("/mcp", {})).headers["www-authenticate"].includes("resource_metadata="),
    );
    assert.equal(
      (await request("/mcp", {}, false, { origin: "https://evil.example" })).status,
      403,
    );
    assert.equal(
      (await request("/.well-known/oauth-protected-resource/mcp")).json().resource,
      resource,
    );
    assert.equal(
      (await request("/.well-known/oauth-protected-resource")).json().resource,
      resource,
    );
    const meta = (await request("/.well-known/oauth-authorization-server")).json();
    assert.ok(meta.scopes_supported.includes("openid"));
    assert.ok(meta.scopes_supported.includes("offline_access"));
    const redirect_uri = "https://chatgpt.com/connector/oauth/demo";
    const register = (url) =>
      request("/register", { redirect_uris: [url], token_endpoint_auth_method: "none" });
    assert.equal((await register("https://evil.example")).status, 400);
    const { client_id } = (await register(redirect_uri)).json();
    assert.ok(client_id);
    const code_verifier = randomBytes(32).toString("base64url");
    const code_challenge = createHash("sha256").update(code_verifier).digest("base64url");
    const q = {
      client_id,
      redirect_uri,
      code_challenge,
      resource,
      state: "abc",
      code_challenge_method: "S256",
      response_type: "code",
      scope: mode === "write" ? "threads.read threads.write" : "threads.read",
    };
    const login = await request("/authorize?" + new URLSearchParams(q));
    assert.ok(login.headers["content-security-policy"].includes("form-action 'self'"));
    const nonce = /name="nonce" value="([^"]+)"/.exec(login.body)?.[1];
    assert.equal(login.body.includes('name="collaborate"'), mode !== "read");
    assert.ok(nonce, login.body);
    const consent = (key) =>
      request("/consent", { nonce, key, collaborate: mode === "write" ? "yes" : "no" }, true, {
        origin,
      });
    assert.equal((await consent("wrong")).status, 403);
    assert.equal(
      (
        await request("/consent", { nonce, key: "test-consent" }, true, {
          origin: "https://evil.example",
        })
      ).status,
      403,
    );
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
    const grant = {
      client_id,
      redirect_uri,
      code_verifier,
      resource,
      grant_type: "authorization_code",
      code: redirect.searchParams.get("code"),
    };
    assert.equal(
      (await request("/token", { ...grant, code_verifier: "a".repeat(43) }, true)).status,
      400,
    );
    const tokens = (await request("/token", grant, true)).json();
    assert.ok(tokens.access_token);
    assert.equal((await request("/token", grant, true)).status, 400);
    token = tokens.access_token;
    const call = async (method, params = {}) =>
      (
        await request("/mcp", {
          jsonrpc: "2.0",
          id: 1,
          method,
          params,
        })
      ).json();
    const init = await call("initialize", {
      protocolVersion: "2025-06-18",
      clientInfo: { name: "test", version: "1" },
      capabilities: {},
    });
    assert.ok(init.result.capabilities.tools);
    const tools = (await call("tools/list")).result.tools;
    assert.equal(tools.length, mode === "write" ? 16 : 13);
    assert.equal(
      tools.filter((tool) => !tool.annotations.readOnlyHint).length,
      mode === "write" ? 3 : 0,
    );
    const use = async (name, args) => (await call("tools/call", { name, arguments: args })).result;
    const read = async (name, args) => (await use(name, args)).structuredContent;
    assert.deepEqual((await read("list_projects", {})).projects, [project]);
    assert.equal((await read("get_system_status", {})).desktop, true);
    assert.deepEqual(
      (await read("list_threads", { project, query: "test" })).threads.map((row) => row.id),
      ["one"],
    );
    assert.deepEqual(
      (await read("read_thread", target)).messages.map((row) => row.text),
      ["hello", "world"],
    );
    assert.ok((await use("read_thread", { ...target, threadId: "two" })).isError);
    const refresh = {
      grant_type: "refresh_token",
      client_id,
      resource,
      refresh_token: tokens.refresh_token,
    };
    if (mode !== "write") {
      assert.ok((await use("send_message", submit))?.isError);
      assert.equal(
        (await request("/token", { ...refresh, scope: "threads.write" }, true)).status,
        400,
      );
    } else {
      const created = await read("create_thread", { project, requestId: "create-123" });
      assert.equal(created.threadId, "new");
      const sent = await read("send_message", submit);
      assert.equal(sent.turnId, "run");
      assert.equal(
        (await read("get_operation", { project, requestId: submit.requestId })).turnId,
        "run",
      );
      const task = { ...target, turnId: "run" };
      assert.equal((await read("get_task_status", task)).turnStatus, "inProgress");
      assert.ok(
        (await use("interrupt_turn", { ...target, turnId: "first", requestId: "stop-old" }))
          .isError,
      );
      assert.equal(
        (await read("interrupt_turn", { ...task, requestId: "stop-123" })).status,
        "accepted",
      );
      assert.equal((await read("wait_for_task", task)).turnStatus, "interrupted");
      assert.ok((await use("send_message", submit)).isError);
      const starts = calls.filter((call) => call.method === "turn/start");
      assert.equal(starts.length, 1);
      assert.equal(starts[0].params.input[0].text, "test");
      assert.equal(starts[0].params.cwd, undefined);
    }
    const refreshed = (await request("/token", refresh, true)).json();
    assert.ok(refreshed.access_token);
    assert.equal(refreshed.scope.includes("threads.write"), mode === "write");
    assert.equal((await request("/token", refresh, true)).status, 400);
  });

test(
  "all desktop projects and separate Chats route create, recover and resume only their own conversations",
  { skip: process.platform !== "win32" },
  async (context) => {
    const directory = await mkdtemp(join(tmpdir(), "mcp-chats-"));
    context.after(() => rm(directory, { recursive: true, force: true }));
    const chatBase = join(directory, "Documents", "Codex");
    const roots = [
      { path: "D:/demo" },
      { path: "d:/DEMO/" },
      { path: "D:/other/demo" },
      { path: "D:/" },
      { path: "relative" },
    ];
    const threads = new Map();
    const sent = [];
    const driver = {
      epoch: "desktop",
      async rpc(method, params) {
        if (method === "project/list")
          return params.cursor
            ? { data: [{ name: "Empty", roots: [{ path: "D:/empty" }] }] }
            : { data: [{ name: "Demo", roots }], nextCursor: "next" };
        if (method === "thread/start") {
          const thread = {
            id: "thread-" + threads.size,
            cwd: params.cwd,
            status: "idle",
            turns: [],
          };
          threads.set(thread.id, thread);
          return { thread };
        }
        if (method === "thread/list") return { data: [...threads.values()] };
        if (method === "thread/read") return { thread: threads.get(params.threadId) };
        if (method === "codex-web/local/server-requests/pending") return [];
        if (method === "turn/start") {
          sent.push(params);
          const turn = { id: "turn-" + sent.length, status: "completed", items: [] };
          threads.get(params.threadId).turns.push(turn);
          return { turn };
        }
        throw Error("Unexpected Desktop method");
      },
    };
    const journal = new OperationJournal({ operations: [] });
    const run = createMcpAccess({ driver, journal, chatBase, allProjects: true });
    const server = makeServer(run, true, true);
    const client = new Client({ name: "fixture", version: "1" });
    const [left, right] = InMemoryTransport.createLinkedPair();
    await Promise.all([server.connect(right), client.connect(left)]);
    context.after(async () => {
      await client.close();
      await server.close();
    });
    const call = async (name, args) =>
      (await client.callTool({ name, arguments: args })).structuredContent;
    const { entries } = await call("list_projects", {});
    assert.deepEqual(
      entries.map((entry) => entry.name),
      ["Demo", "Demo", "Empty"],
    );
    assert.equal(new Set(entries.map((entry) => entry.id)).size, 3);
    assert.notEqual(entries[0].folder, entries[1].folder);
    const project = entries[0].id;
    const requestId = "new-example";
    const message = "say hello";
    const first = await call("create_thread", { project, requestId, message });
    assert.equal(first.turnId, "turn-1");
    const chat = await call("create_chat", { requestId, message });
    assert.equal(chat.turnId, "turn-2");
    assert.equal(threads.get(first.threadId).cwd, "D:\\demo");
    assert.ok(threads.get(chat.threadId).cwd.startsWith(chatBase + "\\"));
    assert.equal(sent[1].input[0].text, message);
    assert.deepEqual(
      (await call("list_chats", {})).threads.map((row) => row.id),
      [chat.threadId],
    );
    assert.deepEqual(
      (await call("list_threads", { project })).threads.map((row) => row.id),
      [first.threadId],
    );
    assert.equal(
      (await call("get_operation", { project: "chats", requestId })).turnId,
      chat.turnId,
    );
    assert.equal((await call("get_operation", { project, requestId })).turnId, first.turnId);
    assert.equal(
      (
        await call("send_message", {
          project: "chats",
          threadId: chat.threadId,
          requestId: "continue-1",
          message,
        })
      ).turnId,
      "turn-3",
    );
    assert.equal(sent[2].input[0].text, message);
    await assert.rejects(
      run("read_thread", { project, threadId: chat.threadId }),
      /outside_project/,
    );
    await assert.rejects(
      run("read_thread", { project: "chats", threadId: first.threadId }),
      /outside_project/,
    );
    await assert.rejects(run("create_chat", { requestId, message }, true), {
      code: "operation_already_completed",
    });
    await assert.rejects(run("create_chat", { requestId, message }), /read_only/);
    await assert.rejects(
      run("create_thread", { project: "D:/external", requestId, message }, true),
      /outside_project/,
    );
    roots.splice(0, 2);
    await assert.rejects(
      run("create_thread", { project, requestId: "another-1", message }, true),
      /outside_project/,
    );
    assert.equal(threads.size, 2);
    const blank = await call("create_chat", { requestId: "empty-chat" });
    assert.equal(blank.status, "accepted");
    assert.equal(blank.turnId, undefined);
    assert.equal(sent.length, 3);
    assert.equal((await call("list_chats", {})).threads.length, 2);
  },
);




