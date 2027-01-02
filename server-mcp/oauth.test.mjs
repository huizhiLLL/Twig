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
  let server;
  async function launch() {
    const app = appFor({
      read,
      write,
      oauthDir: dir,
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
  await new Promise((resolve) => server.close(resolve));
  await launch();
  assert.equal((await rpc(first.access_token)).status, 401);
  const rotated = await refresh();
  assert.equal(rotated.status, 200);
  assert.equal((await refresh()).status, 400);
  assert.equal((await rpc(rotated.json().access_token)).status, 200);
});
