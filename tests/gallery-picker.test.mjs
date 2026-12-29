import assert from "node:assert/strict";
import test from "node:test";
import { readFile } from "node:fs/promises";
import { runInNewContext } from "node:vm";
import { transform } from "esbuild";
import * as vue from "vue";
import { compileScript, parse } from "vue/compiler-sfc";
import { useComposerImageAttachments } from "../web/src/composables/useComposerImageAttachments.ts";

const source = await readFile(
  new URL("../web/src/components/content/ThreadComposer.vue", import.meta.url),
  "utf8",
);
const script = compileScript(parse(source).descriptor, { id: "gallery" });
const { code } = await transform(script.content, {
  loader: "ts",
  format: "cjs",
});

function composer() {
  const uploads = [];
  const submissions = [];
  const module = { exports: {} };
  const mocks = {
    ...vue,
    onMounted() {},
    onBeforeUnmount() {},
    useMobile: () => ({ isMobile: vue.ref(true) }),
    useUiLanguage: () => ({ t: (text) => text }),
    useDictation: () => ({ cancel() {} }),
    useComposerImageAttachments,
    uploadFile(file) {
      const job = Promise.withResolvers();
      uploads.push({ file, ...job });
      return job.promise;
    },
  };
  runInNewContext(code, {
    module,
    require: () => mocks,
    setTimeout,
    clearTimeout,
    File,
  });
  const state = module.exports.default.setup(
    { activeThreadId: "test", selectedCollaborationMode: "default" },
    { expose() {}, emit: (_, payload) => submissions.push(payload) },
  );
  state.draft.value = "draft";
  state.photoLibraryInputRef.value = { click() {}, files: [] };
  const target = state.photoLibraryInputRef.value;
  state.triggerImagePicker();
  return { state, uploads, submissions, target };
}

test("gallery blocks submission before WebView delivers files, then preserves slot order", async () => {
  const { state, uploads, submissions, target } = composer();
  assert.equal(state.gallerySlots.value.length, 1);
  assert.equal(state.canSubmit.value, false);
  state.onInputKeydown({ key: "Enter", preventDefault() {} });
  state.onSubmit("queue");
  assert.equal(submissions.length, 0);
  state.onGalleryCount({ target, detail: 3 });
  assert.equal(state.gallerySlots.value.length, 3);
  assert.equal(uploads.length, 0);
  state.removeGallerySlot(1);
  state.draft.value = "edited";
  target.files = ["one", "two", "three"].map((name) => new File([name], name));
  state.onPhotoLibraryChange({ target });
  assert.deepEqual(
    uploads.map((job) => job.file.name),
    ["one", "three"],
  );
  uploads[1].resolve("three");
  await vue.nextTick();
  assert.equal(state.canSubmit.value, false);
  uploads[0].resolve("one");
  await vue.nextTick();
  state.onSubmit();
  assert.equal(submissions[0].text, "edited");
  assert.deepEqual(submissions[0].imageUrls, [
    "/codex-local-image?path=one",
    "/codex-local-image?path=three",
  ]);
});

test("gallery cancellation, unreadable selection and late files after removal", () => {
  const { state, target, uploads } = composer();
  state.onGalleryCancel({ target });
  assert.equal(state.canSubmit.value, true);
  state.triggerImagePicker();
  state.onGalleryCount({ target, detail: -1 });
  assert.equal(state.galleryError.value, true);
  state.triggerImagePicker();
  state.removeGallerySlot(0);
  target.files = [new File(["late"], "late.jpg")];
  state.onPhotoLibraryChange({ target });
  assert.equal(uploads.length, 0);
  assert.equal(state.canSubmit.value, true);
});
