import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { pathToFileURL } from "node:url";
import { build } from "esbuild";

let moduleUrl;
test.before(async () => {
  const dir = await mkdtemp(join(tmpdir(), "composer-images-"));
  const outfile = join(dir, "attachments.mjs");
  await build({
    entryPoints: [
      new URL(
        "../web/src/composables/useComposerImageAttachments.ts",
        import.meta.url,
      ).pathname.replace(/^\/([A-Za-z]:)/, "$1"),
    ],
    outfile,
    bundle: true,
    format: "esm",
    platform: "browser",
  });
  moduleUrl = pathToFileURL(outfile).href;
  process.on("exit", () => {
    void rm(dir, { recursive: true, force: true });
  });
});

function deferred() {
  let resolve, reject;
  const promise = new Promise((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

function harness(overrides = {}) {
  const pending = [];
  const revoked = [];
  const state = {
    active: true,
    uploadCalls: [],
    ...overrides,
  };
  return {
    pending,
    revoked,
    state,
    async create() {
      const { useComposerImageAttachments } = await import(moduleUrl);
      let counter = 0;
      const manager = useComposerImageAttachments({
        upload: (file) => {
          state.uploadCalls.push(file.name);
          const job = deferred();
          pending.push({ file: file.name, ...job });
          return job.promise;
        },
        createPreviewUrl: (file) => {
          counter += 1;
          return `blob:preview-${counter}-${file.name}`;
        },
        revokePreviewUrl: (url) => revoked.push(url),
      });
      return manager;
    },
  };
}

test("creates placeholders and local thumbnails synchronously before uploads settle", async () => {
  const h = harness();
  const manager = await h.create();
  const isActive = () => h.state.active;
  const files = [
    new File(["a"], "first.png", { type: "image/png" }),
    new File(["b"], "second.jpg", { type: "image/jpeg" }),
    new File(["c"], "third.webp", { type: "image/webp" }),
  ];
  manager.addFiles(files, isActive);

  assert.equal(manager.images.value.length, 3);
  assert.deepEqual(
    manager.images.value.map((image) => image.name),
    ["first.png", "second.jpg", "third.webp"],
  );
  assert.deepEqual(
    manager.images.value.map((image) => image.previewUrl),
    [
      "blob:preview-1-first.png",
      "blob:preview-2-second.jpg",
      "blob:preview-3-third.webp",
    ],
  );
  assert.ok(
    manager.images.value.every((image) => image.status === "uploading"),
  );
  assert.equal(manager.hasUnreadyImages.value, true);
  assert.equal(manager.uploadingImageCount.value, 3);
  assert.equal(manager.readyImageUrls.value.length, 0);
  assert.deepEqual(h.state.uploadCalls, [
    "first.png",
    "second.jpg",
    "third.webp",
  ]);

  h.pending[1].resolve("C:/uploads/second.jpg");
  await h.pending[1].promise;
  await new Promise((resolve) => setTimeout(resolve, 0));
  assert.deepEqual(manager.readyImageUrls.value, [
    "/codex-local-image?path=C%3A%2Fuploads%2Fsecond.jpg",
  ]);
  assert.equal(manager.images.value[1].previewUrl, "blob:preview-2-second.jpg");
  assert.equal(manager.hasUnreadyImages.value, true);
});

test("blocks readiness on failures until retried or removed", async () => {
  const h = harness();
  const manager = await h.create();
  const isActive = () => h.state.active;
  manager.addFiles(
    [new File(["bad"], "broken.png", { type: "image/png" })],
    isActive,
  );

  h.pending[0].resolve(null);
  await h.pending[0].promise;
  await new Promise((resolve) => setTimeout(resolve, 0));
  assert.equal(manager.images.value[0].status, "error");
  assert.equal(manager.failedImageCount.value, 1);
  assert.equal(manager.hasUnreadyImages.value, true);
  assert.equal(manager.readyImageUrls.value.length, 0);

  manager.retry(manager.images.value[0].id, isActive);
  assert.equal(manager.images.value[0].status, "uploading");
  assert.equal(h.pending.length, 2);
  h.pending[1].resolve("C:/uploads/retried.png");
  await h.pending[1].promise;
  await new Promise((resolve) => setTimeout(resolve, 0));
  assert.equal(manager.images.value[0].status, "ready");
  assert.equal(manager.hasUnreadyImages.value, false);
  assert.deepEqual(manager.readyImageUrls.value, [
    "/codex-local-image?path=C%3A%2Fuploads%2Fretried.png",
  ]);
});

test("removing an uploading image revokes its preview and ignores late results", async () => {
  const h = harness();
  const manager = await h.create();
  const isActive = () => h.state.active;
  manager.addFiles(
    [
      new File(["1"], "keep.png", { type: "image/png" }),
      new File(["2"], "drop.png", { type: "image/png" }),
    ],
    isActive,
  );
  const droppedId = manager.images.value[1].id;
  const droppedPreview = manager.images.value[1].previewUrl;

  manager.remove(droppedId);
  assert.deepEqual(
    manager.images.value.map((image) => image.name),
    ["keep.png"],
  );
  assert.deepEqual(h.revoked, [droppedPreview]);

  h.pending[1].resolve("C:/uploads/drop.png");
  h.pending[0].resolve("C:/uploads/keep.png");
  await Promise.all(h.pending.map((job) => job.promise));
  await new Promise((resolve) => setTimeout(resolve, 0));

  assert.deepEqual(
    manager.images.value.map((image) => image.name),
    ["keep.png"],
  );
  assert.equal(manager.hasUnreadyImages.value, false);
  assert.deepEqual(manager.readyImageUrls.value, [
    "/codex-local-image?path=C%3A%2Fuploads%2Fkeep.png",
  ]);
});

test("session invalidation prevents stale uploads from mutating a new draft", async () => {
  const h = harness();
  const manager = await h.create();
  manager.addFiles(
    [new File(["old"], "old.png", { type: "image/png" })],
    () => false,
  );
  manager.clear();
  manager.replaceFromUrls(["/codex-local-image?path=existing.png"]);

  h.pending[0].resolve("C:/uploads/old.png");
  await h.pending[0].promise;
  await new Promise((resolve) => setTimeout(resolve, 0));

  assert.equal(manager.hasUnreadyImages.value, false);
  assert.deepEqual(manager.readyImageUrls.value, [
    "/codex-local-image?path=existing.png",
  ]);
  assert.ok(h.revoked.every((url) => url.startsWith("blob:")));
});
