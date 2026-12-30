import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const componentSource = await readFile(
  new URL("../web/src/components/content/PreviewOverlay.vue", import.meta.url),
  "utf8",
);
const appSource = await readFile(
  new URL("../web/src/App.vue", import.meta.url),
  "utf8",
);

test("mobile preview overlay uses a dedicated cross-origin sandbox without parent credentials or top navigation", () => {
  assert.match(componentSource, /const previewUrl = "https:\/\/dev\.huizhi\.ink\/"/);
  assert.match(componentSource, /sandbox="allow-scripts allow-same-origin allow-forms allow-modals allow-pointer-lock allow-downloads"/);
  assert.doesNotMatch(componentSource, /allow-top-navigation|allow-popups-to-escape-sandbox/);
  assert.match(componentSource, /referrerpolicy="no-referrer"/);
  assert.match(componentSource, /aria-label="返回对话"/);
  assert.match(componentSource, /reloadFrame/);
  assert.match(componentSource, /copyLink/);
  assert.match(componentSource, /openExternal/);
  assert.match(componentSource, /noopener,noreferrer/);
});

test("preview entry stays available in the mobile action sheet", () => {
  assert.match(appSource, /data-cp-preview-trigger/);
  assert.match(appSource, /openPreviewFromSheet/);
  assert.doesNotMatch(appSource, /cp-mobile-floating-preview/);
  assert.match(appSource, /v-if="isMobile"[\s\S]*:open="isPreviewOverlayOpen"/);
});
