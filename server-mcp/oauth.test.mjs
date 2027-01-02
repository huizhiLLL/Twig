import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { randomBytes, createHash } from "node:crypto";
import { request } from "node:http";
import { appFor } from "./server.mjs";
import { newLogin, origin, callback } from "./oauth.mjs";

test("ChatGPT registration, login, PKCE, read-only MCP and rotating refresh", async (t) => {
  const dir = mkdtempSync(join(tmpdir(), "twig-oauth-"));
  const read = randomBytes(32).toString("hex"),
    write = randomBytes(32).toString("hex");
  let server,
    active = false;
  const adminKey = randomBytes(32).toString("base64url");
  const adminToken = randomBytes(32).toString("base64url");
  async function adminCall({ action, key, token, ticket }) {
    if (action === "consent" && key === adminKey && !active)
      return { ticket: "once" };
    if (action === "exchange" && ticket === "once" && !active) {
      active = true;
      return { token: adminToken, remaining: 60 };
    }
    if (token !== adminToken || !active) throw Error("denied");
    return { ok: true };
  }
  async function launch() {
    const app = appFor({
      read,
      write,
      oauthDir: dir,
      adminCall,
      p: {
        services: [],
        containers: [],
        manageServices: [],
        manageContainers: [],
        releases: [],
      },
    });
    await new Promise((resolve) => {
      server = app.listen(0, "127.0.0.1", resolve);
    });
  }
  await launch();
  t.after(() => {
    server.close();
    rmSync(dir, { recursive: true, force: true });
  });
  function send(path, data, headers = {}) {
    const form = data instanceof URLSearchParams;
    return new Promise((resolve, reject) => {
      const req = request(
        {
          hostname: "127.0.0.1",
          port: server.address().port,
          path,
          method: data ? "POST" : "GET",
          headers: {
            Host: new URL(origin).host,
            Origin: origin,
            Accept: "application/json, text/event-stream",
            "Content-Type": form
              ? "application/x-www-form-urlencoded"
              : "application/json",
            ...headers,
          },
        },
        (res) => {
          let text = "";
          res.on("data", (x) => (text += x));
          res.on("end", () =>
            resolve({
              status: res.statusCode,
              headers: res.headers,
              text,
              json: () => JSON.parse(text),
            }),
          );
        },
      );
      req.on("error", reject);
      req.end(form ? data.toString() : JSON.stringify(data));
    });
  }
  const registration = {
    redirect_uris: [callback],
    token_endpoint_auth_method: "none",
    grant_types: ["authorization_code", "refresh_token"],
  };
  for (const bad of [
    callback + "/",
    callback + "?next=evil",
    "https://evil.example/",
  ]) {
    assert.equal(
      (await send("/register", { ...registration, redirect_uris: [bad] }))
        .status,
      400,
    );
  }
  const registered = await send("/register", registration);
  assert.equal(registered.status, 201);
  const client_id = registered.json().client_id;
  const verifier = randomBytes(32).toString("base64url");
  const params = {
    client_id,
    redirect_uri: callback,
    state: "test",
    response_type: "code",
    resource: origin + "/mcp",
    scope: "server.read offline_access",
    code_challenge_method: "S256",
    code_challenge: createHash("sha256").update(verifier).digest("base64url"),
  };
  const authorize = (extra) =>
    send("/authorize?" + new URLSearchParams({ ...params, ...extra }));
  const badScope = await authorize({ scope: "server.write" });
  assert.equal(
    new URL(badScope.headers.location).searchParams.get("iss"),
    origin,
  );
  assert.equal(
    (await authorize({ code_challenge_method: "plain" })).status,
    302,
  );
  assert.equal((await authorize({ redirect_uri: callback + "/" })).status, 400);
  const page = await authorize({});
  assert.equal(page.status, 200);
  const nonce = page.text.match(/name="nonce" value="([^"]+)"/)[1];
  const key = newLogin(dir);
  const consent = (secret, headers) =>
    send(
      "/consent",
      new URLSearchParams({ nonce, key: secret, approve: "yes" }),
      headers,
    );
  assert.equal((await consent("wrong")).status, 403);
  assert.equal(
    (await consent(key, { Origin: "https://chatgpt.com" })).status,
    403,
  );
  const result = await consent(key);
  assert.equal(result.status, 303);
  assert.equal((await consent(key)).status, 403);
  const redirect = new URL(result.headers.location);
  assert.equal(redirect.origin + redirect.pathname, callback);
  assert.equal(redirect.searchParams.get("iss"), origin);
  const exchange = (extra) =>
    send(
      "/token",
      new URLSearchParams({
        client_id,
        code: redirect.searchParams.get("code"),
        code_verifier: verifier,
        redirect_uri: callback,
        grant_type: "authorization_code",
        ...extra,
      }),
    );
  assert.equal((await exchange({ code_verifier: "x".repeat(43) })).status, 400);
  assert.equal(
    (await exchange({ resource: "https://evil.example" })).status,
    400,
  );
  const tokens = await exchange({});
  assert.equal(tokens.status, 200);
  assert.equal((await exchange({})).status, 400);
  const rpc = (token, method = "tools/list", params = {}) =>
    send(
      "/mcp",
      { jsonrpc: "2.0", id: 1, method, params },
      { Authorization: "Bearer " + token },
    );
  assert.equal((await rpc(write)).status, 401);
  assert.equal((await rpc(read)).status, 200);
  const first = tokens.json();
  assert.equal(first.scope, "server.read");
  const list = (await rpc(first.access_token)).json().result.tools;
  assert.equal(list.length, 3);
  assert.ok(list.every((t) => t.annotations.readOnlyHint));
  assert.ok(
    (
      await rpc(first.access_token, "tools/call", {
        name: "request_change",
        arguments: {},
      })
    ).json().result.isError,
  );
  const refresh = () =>
    send(
      "/token",
      new URLSearchParams({
        grant_type: "refresh_token",
        client_id,
        refresh_token: first.refresh_token,
      }),
    );
  const adminPage = await authorize({ scope: "server.admin server.read" });
  const second = adminPage.text.match(/name="nonce" value="([^"]+)"/)[1];
  const agree = (key, admin) =>
    send(
      "/consent",
      new URLSearchParams({ nonce: second, approve: "admin", admin, key }),
    );
  assert.equal((await agree(adminKey, "")).status, 403);
  assert.equal((await agree(key, "confirm")).status, 403);
  assert.equal((await agree(read, "confirm")).status, 403);
  const consented = await agree(adminKey, "confirm");
  assert.equal(consented.status, 303);
  assert.equal((await agree(adminKey, "confirm")).status, 403);
  const adminCode = new URL(consented.headers.location).searchParams.get(
    "code",
  );
  const session = (await exchange({ code: adminCode })).json();
  assert.equal(session.scope, "server.read server.admin");
  assert.ok(!session.refresh_token);
  assert.equal((await exchange({ code: adminCode })).status, 400);
  const tools = async (token) =>
    (await rpc(token)).json().result.tools.map((t) => t.name);
  assert.deepEqual(await tools(session.access_token), [
    "run_command",
    "job_status",
    "list_jobs",
    "cancel_job",
  ]);
  for (const old of [
    "run_service",
    "run_container",
    "run_file",
    "run_edit",
    "run_restore",
    "run_release",
    "run_logs",
    "run_diagnostic",
    "host_resources",
    "workload_status",
    "service_logs",
  ]) {
    const denied = (
      await rpc(session.access_token, "tools/call", {
        name: old,
        arguments: {},
      })
    ).json();
    assert.ok(denied.error || denied.result?.isError);
    assert.equal(denied.result?.structuredContent, undefined);
  }
  for (const token of [read, first.access_token]) {
    assert.deepEqual(await tools(token), [
      "host_resources",
      "workload_status",
      "service_logs",
    ]);
    for (const name of ["run_command", "run_service", "run_file"]) {
      const denied = (
        await rpc(token, "tools/call", { name, arguments: {} })
      ).json();
      assert.ok(denied.error || denied.result?.isError);
    }
    assert.ok(
      (
        await rpc(token, "tools/call", { name: "run_command", arguments: {} })
      ).json().result.isError,
    );
  }
  assert.equal(
    (
      await send(
        "/token",
        new URLSearchParams({
          client_id,
          grant_type: "refresh_token",
          refresh_token: first.refresh_token,
          scope: "server.admin",
        }),
      )
    ).status,
    400,
  );
  active = false;
  assert.equal((await rpc(session.access_token)).status, 401);
  active = true;
  await new Promise((resolve) => server.close(resolve));
  await launch();
  assert.equal((await rpc(first.access_token)).status, 401);
  assert.equal((await rpc(session.access_token)).status, 401);
  const rotated = await refresh();
  assert.equal(rotated.status, 200);
  assert.equal((await refresh()).status, 400);
  assert.equal((await rpc(rotated.json().access_token)).status, 200);
});
