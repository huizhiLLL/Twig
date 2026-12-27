import test from "node:test";
import assert from "node:assert/strict";
import { build } from "esbuild";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

const dir = await mkdtemp(join(tmpdir(), "codex-phone-project-roots-test-"));
const outfile = join(dir, "projectRoots.mjs");
await build({
  entryPoints: [
    new URL("../web/src/composables/projectRoots.ts", import.meta.url)
      .pathname,
  ].map((p) => decodeURIComponent(p.replace(/^\/([A-Za-z]:)/, "$1"))),
  bundle: true,
  platform: "node",
  format: "esm",
  outfile,
});
const {
  parseNativeProjectRoots,
  mergeNativeProjectsIntoRootsState,
  mergeGroupsWithProjectRoots,
} = await import(pathToFileURL(outfile).href);

test.after(() => rm(dir, { recursive: true, force: true }));

const thread = (id, cwd) => ({
  id,
  cwd,
  projectName: cwd.split("\\").pop(),
  title: id,
  createdAtIso: "2026-12-28T00:00:00.000Z",
  updatedAtIso: "2026-12-28T00:00:00.000Z",
  preview: "",
  unread: false,
  inProgress: false,
});

const rootsState = (overrides = {}) => ({
  order: [],
  labels: {},
  active: [],
  projectOrder: [],
  remoteProjects: [],
  ...overrides,
});

test("parseNativeProjectRoots normalizes roots and skips entries without a folder", () => {
  const parsed = parseNativeProjectRoots({
    data: [
      {
        id: "p1",
        name: "AstrBot",
        roots: [
          { path: "\\\\?\\C:\\Users\\me\\AstrBot" },
          { path: "c:\\users\\me\\astrbot" },
        ],
      },
      { id: "p2", name: "Empty", roots: [] },
      { id: "p3", name: "No roots" },
    ],
  });
  assert.deepEqual(parsed, [
    { name: "AstrBot", rootPaths: ["C:\\Users\\me\\AstrBot"] },
  ]);
  assert.deepEqual(parseNativeProjectRoots(null), []);
  assert.deepEqual(parseNativeProjectRoots({ data: "bad" }), []);
});

test("native project list adds projects with no threads without hiding existing thread groups", () => {
  const nativeProjects = parseNativeProjectRoots({
    data: [
      { name: "codex-phone", roots: [{ path: "C:\\dev\\codex-phone" }] },
      { name: "AstrBot", roots: [{ path: "C:\\dev\\AstrBot" }] },
      { name: "Klasma", roots: [{ path: "C:\\dev\\Klasma" }] },
    ],
  });
  const mergedRoots = mergeNativeProjectsIntoRootsState(
    rootsState({
      labels: { "C:\\dev\\Klasma": "自定义 Klasma" },
    }),
    nativeProjects,
  );
  const groups = mergeGroupsWithProjectRoots(
    [
      { projectName: "codex-phone", threads: [thread("t1", "C:\\dev\\codex-phone")] },
      { projectName: "other-chat", threads: [thread("t2", "C:\\other\\other-chat")] },
      {
        projectName: "isolated",
        threads: [thread("t3", "C:\\Users\\me\\Documents\\Codex\\2026-12-28\\isolated")],
      },
    ],
    mergedRoots,
  );

  const names = groups.map((g) => g.projectName);
  assert.ok(names.includes("AstrBot"));
  assert.ok(names.includes("Klasma"));
  assert.ok(names.includes("other-chat"), "existing thread groups stay visible");
  assert.ok(names.some((n) => n.includes("isolated")));
  assert.equal(groups.find((g) => g.projectName === "AstrBot").threads.length, 0);
  assert.ok(
    names.indexOf("AstrBot") < names.indexOf("Klasma"),
    "native position order is preserved",
  );
  assert.equal(mergedRoots.labels["C:\\dev\\AstrBot"], "AstrBot");
});

test("threads inside a root folder are matched case-insensitively without creating an empty duplicate", () => {
  const roots = mergeNativeProjectsIntoRootsState(
    rootsState(),
    [{ name: "AstrBot", rootPaths: ["C:\\Dev\\AstrBot"] }],
  );
  const groups = mergeGroupsWithProjectRoots(
    [{ projectName: "astrbot", threads: [thread("t1", "c:\\dev\\astrbot")] }],
    roots,
  );
  assert.equal(groups.length, 1);
  assert.equal(groups[0].threads.length, 1);
});

test("duplicate folder leaf names use full paths for placeholders", () => {
  const roots = mergeNativeProjectsIntoRootsState(
    rootsState(),
    [
      { name: "api", rootPaths: ["C:\\work\\a\\api"] },
      { name: "api", rootPaths: ["C:\\work\\b\\api"] },
    ],
  );
  const groups = mergeGroupsWithProjectRoots([], roots);
  assert.deepEqual(groups.map((g) => g.projectName), [
    "C:\\work\\a\\api",
    "C:\\work\\b\\api",
  ]);
});
