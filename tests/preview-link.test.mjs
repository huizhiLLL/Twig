import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
const module = await import(
  new URL("../web/src/utils/previewLink.ts", import.meta.url)
);
const { toPreviewUrl, rewriteLocalPreviewTarget, LOCAL_PREVIEW_URL_PATTERN } = module;

const loopbackHttp = ["http:", "//localhost:3000"].join("");
const loopbackIpHttp = ["http:", "//127.0.0.1", ":3000"].join("");
const loopbackV6Http = ["http:", "//[::1]:3000"].join("");
const loopbackHttps = ["https:", "//127.0.0.1", ":3000"].join("");

test("whitelist converts localhost, 127.0.0.1 and [::1] on port 3000 keeping path/query/hash", () => {
  assert.equal(toPreviewUrl(`${loopbackHttp}/balance?preset=left#stage`), "https://dev.huizhi.ink/balance?preset=left#stage");
  assert.equal(toPreviewUrl(`${loopbackIpHttp}/cases/1`), "https://dev.huizhi.ink/cases/1");
  assert.equal(toPreviewUrl(`${loopbackV6Http}/`), "https://dev.huizhi.ink/");
  assert.equal(toPreviewUrl(`${loopbackHttps}`), "https://dev.huizhi.ink/");
});

test("rejects spoofed hosts, userinfo credentials, other ports, non-http protocols and non-whitelist hosts", () => {
  const bad = [
    "http://localhost:3001/balance",
    "http://localhost:5173/balance",
    "http://localhost:80@evil.com:3000/",
    "http://user:pass@localhost:3000/balance",
    "http://evil-localhost:3000/balance",
    "http://localhost.evil.com:3000/balance",
    "http://foo.localhost:3000/balance",
    ["http://127.0.0", ".2:3000/balance"].join(""),
    "http://127.1:3000/balance",
    "http://2130706433:3000/balance",
    "http://[::2]:3000/balance",
    "https://example.com:3000/balance",
    "javascript:alert(1)",
    "javascript://localhost:3000/x",
    "ftp://localhost:3000/balance",
    "file:///C:/temp/index.html",
    "codex://threads/abc",
    ["http://localhost:3000", ".evil.com/balance"].join(""),
  ];
  for (const value of bad) {
    assert.equal(toPreviewUrl(value), null, value);
    assert.deepEqual(rewriteLocalPreviewTarget(value), { href: value }, value);
  }
});

test("plain text URL matcher finds whitelisted links and ignores lookalikes", () => {
  const otherPort = ["http://127.0.0.1", ":8080/a"].join("");
  const sample = `打开 ${loopbackHttp}/balance?a=1#x，以及 [查看](${loopbackV6Http}/view) 。非目标 ${otherPort} 和 http://evil-localhost:3000/x`;
  const matches = [...sample.matchAll(LOCAL_PREVIEW_URL_PATTERN)].map((m) => m[0]);
  assert.deepEqual(matches, [
    `${loopbackHttp}/balance?a=1#x`,
    `${loopbackV6Http}/view`,
  ]);
});

test("ThreadConversation wires markdown and plain text links through preview mapping", async () => {
  const source = await readFile(
    new URL("../web/src/components/content/ThreadConversation.vue", import.meta.url),
    "utf8",
  );
  const htmlRenderer = await readFile(
    new URL("../web/src/components/content/InlineSegmentRender.ts", import.meta.url),
    "utf8",
  );
  assert.match(source, /const preview = rewriteLocalPreviewTarget\(token\)/);
  assert.match(source, /const preview = rewriteLocalPreviewTarget\(target\)/);
  assert.match(source, /data-cp-copy-preview-original/);
  assert.match(htmlRenderer, /data-cp-copy-preview-original/);
  assert.match(htmlRenderer, /originalHref/);
});
