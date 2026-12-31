import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { compileTemplate, parse } from "vue/compiler-sfc";
import {
  anchoredScrollTop,
  bottomScrollTop,
  distanceFromBottom,
} from "../web/src/utils/conversationScroll.ts";

test("bottomScrollTop clamps to the maximum scroll offset without scrolling the window", () => {
  assert.equal(
    bottomScrollTop({ scrollHeight: 2000, scrollTop: 300, clientHeight: 600 }),
    1400,
  );
  assert.equal(
    bottomScrollTop({ scrollHeight: 500, scrollTop: 0, clientHeight: 600 }),
    0,
  );
  assert.equal(
    distanceFromBottom({ scrollHeight: 2000, scrollTop: 1200, clientHeight: 600 }),
    200,
  );
});

test("anchoredScrollTop compensates only the exact height delta above the anchor", () => {
  // Anchor was 40px below the container top, and new process messages pushed it to 340px.
  // Scroll must advance by 300px so the anchor stays visually stationary.
  assert.equal(
    anchoredScrollTop({
      currentScrollTop: 800,
      anchorOffsetBefore: 40,
      anchorOffsetAfter: 340,
    }),
    1100,
  );
  // Collapsing content above moves the anchor up by 180px: pull scroll up by 180px.
  assert.equal(
    anchoredScrollTop({
      currentScrollTop: 800,
      anchorOffsetBefore: 120,
      anchorOffsetAfter: -60,
    }),
    620,
  );
});

test("conversation list disables browser native scroll anchoring and avoids scrollIntoView lock loops", () => {
  const source = readFileSync(
    new URL("../web/src/components/content/ThreadConversation.vue", import.meta.url),
    "utf8",
  );
  assert.doesNotMatch(source, /scrollIntoView\(/);
  assert.doesNotMatch(source, /scheduleBottomLock|bottomLockFrame/);
  const globalCss = readFileSync(
    new URL("../web/src/style.css", import.meta.url),
    "utf8",
  );
  assert.match(globalCss, /overflow-anchor:\s*none\s*!important/);
});

test("mobile thread loading and failure stay inside the conversation with an actionable retry", () => {
  const conversation = readFileSync(
    new URL("../web/src/components/content/ThreadConversation.vue", import.meta.url),
    "utf8",
  );
  assert.match(conversation, /v-if="loadError && !isLoading"/);
  assert.match(conversation, /@click="emit\('retry'\)"/);
  assert.match(conversation, /:disabled="isLoading"/);
  assert.match(conversation, /\.cp-conversation-state\s*\{[^}]*flex:\s*1/s);
  assert.doesNotMatch(
    conversation,
    /\.cp-conversation-state\s*\{[^}]*position:\s*absolute/s,
  );
  assert.match(conversation, /\.cp-state-retry:active:not\(:disabled\)/);

  const app = readFileSync(new URL("../web/src/App.vue", import.meta.url), "utf8");
  const { code, errors } = compileTemplate({
    source: parse(app).descriptor.template.content,
    filename: "App.vue",
    id: "twig",
  });
  assert.deepEqual(errors, []);
  assert.doesNotMatch(code, /createElement(?:VNode|Block)[(]"template"/);
  assert.match(app, /:load-error="selectedThreadLoadError"/);
  assert.match(app, /@retry="retrySelectedThreadMessages"/);
  assert.match(app, /label: t\("Loading conversation"\)/);
  assert.match(app, /label: t\("Load failed"\)/);
});
