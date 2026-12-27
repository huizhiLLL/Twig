import test from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { mkdtemp, writeFile, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import WebSocket, { WebSocketServer } from "ws";
import { PhoneAuth } from "../src/auth.mjs";
import { createGateway, listen } from "../src/gateway.mjs";
const config = {
  deviceId: "test-pc",
  deviceName: "PC",
  relay: { endpoint: "https://example.test" },
};
function auth(now = Date.now) {
  return new PhoneAuth(
    config,
    { phones: [], sessions: [], pairing: null },
    { now },
  );
}
test("pairing expires, is one-use, has attempt limit and rejects wrong identity", async () => {
  let time = 0;
  const a = auth(() => time);
  let p = await a.pairCode();
  await assert.rejects(
    a.pair({ deviceId: "other", code: p.code }),
    /wrong_computer/,
  );
  time = 600001;
  await assert.rejects(
    a.pair({ deviceId: "test-pc", code: p.code }),
    /pairing_expired/,
  );
  p = await a.pairCode();
  for (let i = 0; i < 20; i++)
    await assert.rejects(
      a.pair({ deviceId: "test-pc", code: "wrong" }),
      /invalid_pairing_code/,
    );
  await assert.rejects(
    a.pair({ deviceId: "test-pc", code: p.code }),
    /pairing_locked/,
  );
  p = await a.pairCode();
  const linked = await a.pair({ deviceId: "test-pc", code: p.code });
  await assert.rejects(
    a.pair({ deviceId: "test-pc", code: p.code }),
    /pairing_expired/,
  );
  assert(!JSON.stringify(a.data).includes(linked.credential));
  await a.revoke(linked.phoneId);
  await assert.rejects(a.session(linked), /phone_not_authorized/);
});
function wsOpen(url, headers) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(url, { headers });
    ws.once("open", () => resolve(ws));
    ws.once("unexpected-response", (_r, res) => {
      res.resume();
      reject(Error(String(res.statusCode)));
    });
    ws.once("error", reject);
  });
}
test("Host rewriting cannot bypass HTTP or WS; revocation closes existing WS", async (t) => {
  const a = auth();
  const wss = new WebSocketServer({ noServer: true });
  const upstream = {
    app: (_req, res) => res.end("native-ui"),
    attachWebSocket: (s) =>
      s.on("upgrade", (r, socket, h) =>
        wss.handleUpgrade(r, socket, h, (ws) => wss.emit("connection", ws)),
      ),
  };
  const g = createGateway({
    config,
    auth: a,
    upstream,
    health: async () => ({ ok: true }),
  });
  const port = await listen(g.server, 0);
  t.after(() => {
    g.close();
    wss.close();
  });
  const base = `http://127.0.0.1:${port}`;
  assert.equal(
    (await fetch(base + "/", { headers: { Host: "localhost" } })).status,
    401,
  );
  assert.equal((await fetch(base + "/codex-api/agent/ws")).status, 401);
  await assert.rejects(
    wsOpen(base.replace("http", "ws") + "/codex-api/ws", { Host: "localhost" }),
    /401/,
  );
  const p = await a.pairCode();
  const response = await fetch(base + "/phone-api/pair", {
    method: "POST",
    body: JSON.stringify({ deviceId: "test-pc", code: p.code }),
  });
  assert.equal(response.status, 200);
  const data = await response.json();
  const cookie = response.headers.get("set-cookie").split(";")[0];
  assert.equal((await fetch(base + "/", { headers: { cookie } })).status, 200);
  assert.equal(
    (
      await fetch(base + "/codex-api/free-mode", {
        method: "POST",
        headers: { cookie },
      })
    ).status,
    403,
  );
  assert.equal(
    (
      await fetch(base + "/codex-api/rpc", {
        method: "POST",
        headers: { cookie, Origin: "https://evil.test" },
      })
    ).status,
    403,
  );
  const ws = await wsOpen(base.replace("http", "ws") + "/codex-api/ws", {
    cookie,
  });
  const closed = new Promise((r) => ws.once("close", r));
  await a.revoke(data.phoneId);
  await closed;
  assert.equal(
    (await fetch(base + "/", { headers: { cookie, Host: "localhost" } }))
      .status,
    401,
  );
  await assert.rejects(
    wsOpen(base.replace("http", "ws") + "/codex-api/ws", { cookie }),
    /401/,
  );
});
test("provider-models serves custom provider /models without exposing credentials", async (t) => {
  let authHeader = "";
  const modelsServer = createServer((req, res) => {
    authHeader = String(req.headers.authorization || "");
    res.writeHead(200, { "content-type": "application/json" });
    res.end(JSON.stringify({ data: [{ id: "m/a" }, { id: "m/b" }] }));
  });
  await new Promise((r) => modelsServer.listen(0, "127.0.0.1", r));
  t.after(() => modelsServer.close());
  const modelPort = modelsServer.address().port;
  const codexHome = await mkdtemp(join(tmpdir(), "codex-phone-models-"));
  t.after(() => rm(codexHome, { recursive: true, force: true }));
  await writeFile(
    join(codexHome, "config.toml"),
    [
      'model_provider = "custom-local"',
      'model = "m/current"',
      "",
      "[model_providers.custom-local]",
      `base_url = "http://127.0.0.1:${modelPort}/v1"`,
      'experimental_bearer_token = "secret-token-xyz"',
      'http_headers = { "x-custom" = "yes" }',
    ].join("\n"),
  );
  const a = auth();
  const g = createGateway({
    config: { ...config, codexHome },
    auth: a,
    upstream: {
      app: (_req, res) => res.end("native-ui"),
      attachWebSocket: () => {},
    },
    health: async () => ({ ok: true }),
  });
  const port = await listen(g.server, 0);
  t.after(() => g.close());
  const base = `http://127.0.0.1:${port}`;
  assert.equal((await fetch(base + "/codex-api/provider-models")).status, 401);
  const p = await a.pairCode();
  const pairRes = await fetch(base + "/phone-api/pair", {
    method: "POST",
    body: JSON.stringify({ deviceId: "test-pc", code: p.code }),
  });
  const cookie = pairRes.headers.get("set-cookie").split(";")[0];
  const res = await fetch(base + "/codex-api/provider-models", {
    headers: { cookie },
  });
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.deepEqual(body.data, ["m/a", "m/b", "m/current"]);
  assert.equal(body.exclusive, true);
  assert.equal(body.providerId, "custom-local");
  assert.equal(authHeader, "Bearer secret-token-xyz");
  assert(!JSON.stringify(body).includes("secret-token-xyz"));
});

test("upload-file requires pairing, saves a bounded image locally and rejects invalid uploads", async (t) => {
  const a = auth();
  const g = createGateway({
    config,
    auth: a,
    upstream: {
      app: (_req, res) => res.writeHead(404).end(),
      attachWebSocket() {},
    },
  });
  const port = await listen(g.server, 0);
  t.after(() => g.close());
  const base = "http://127.0.0.1:" + port;
  const png = Buffer.concat([
    Buffer.from("89504e470d0a1a0a", "hex"),
    Buffer.from("fake-png-payload"),
  ]);
  const buildForm = (bytes, name = "shot.png", type = "image/png") => {
    const form = new FormData();
    form.append("file", new Blob([bytes], { type }), name);
    return form;
  };
  assert.equal(
    (
      await fetch(base + "/codex-api/upload-file", {
        method: "POST",
        body: buildForm(png),
      })
    ).status,
    401,
  );
  const p = await a.pairCode();
  const linked = await a.pair({ deviceId: "test-pc", code: p.code });
  const cookie = "bridge_phone_session=" + linked.token;
  const headers = { cookie };
  const ok = await fetch(base + "/codex-api/upload-file", {
    method: "POST",
    headers,
    body: buildForm(png),
  });
  assert.equal(ok.status, 200);
  const { path } = await ok.json();
  assert.deepEqual(await readFile(path), png);
  const badType = await fetch(base + "/codex-api/upload-file", {
    method: "POST",
    headers,
    body: buildForm(
      Buffer.from("not an image at all"),
      "notes.txt",
      "text/plain",
    ),
  });
  assert.equal(badType.status, 415);
  const big = Buffer.concat([
    Buffer.from("89504e470d0a1a0a", "hex"),
    Buffer.alloc(21 * 1024 * 1024, 1),
  ]);
  const tooBig = await fetch(base + "/codex-api/upload-file", {
    method: "POST",
    headers,
    body: buildForm(big, "big.png"),
  });
  assert.equal(tooBig.status, 413);
});
