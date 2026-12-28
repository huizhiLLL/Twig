import { build } from "esbuild";
import { createHash } from "node:crypto";
import {
  mkdir,
  cp,
  readdir,
  access,
  readFile,
  writeFile,
} from "node:fs/promises";
import { parse, serialize, defaultTreeAdapter } from "parse5";
import { join } from "node:path";
import { build as viteBuild } from "vite";
import { execFileSync } from "node:child_process";
import { root, prepare } from "./prepare-upstream.mjs";
const { sourceDir } = await prepare();
async function find(dir, name) {
  for (const item of await readdir(dir, { withFileTypes: true })) {
    const p = join(dir, item.name);
    if (item.name === name) return p;
    if (item.isDirectory()) {
      const got = await find(p, name);
      if (got) return got;
    }
  }
}
const entry = await find(sourceDir, "httpServer.ts");
if (!entry) throw Error("UPSTREAM_LAYOUT_CHANGED");
await mkdir(join(root, "dist/upstream/dist-cli"), { recursive: true });
execFileSync(
  process.execPath,
  [
    join(root, "node_modules/vue-tsc/bin/vue-tsc.js"),
    "--noEmit",
    "-p",
    join(root, "web/tsconfig.json"),
  ],
  { stdio: "inherit" },
);
await viteBuild({
  configFile: join(root, "web/vite.config.mjs"),
  logLevel: "warn",
});
const index = join(root, "dist/upstream/dist/index.html");
if (
  !(await access(index).then(
    () => true,
    () => false,
  ))
)
  throw Error("SOURCE_WEB_BUILD_MISSING");
// Compose the web entry with an owned recovery script. Neither the compiled
// upstream bundles nor official Desktop files are patched.
const document = parse(await readFile(index, "utf8"));
const html = document.childNodes.find((node) => node.tagName === "html");
const head = html?.childNodes.find((node) => node.tagName === "head");
if (!head) throw Error("UPSTREAM_HTML_HEAD_MISSING");
const recovery = defaultTreeAdapter.createElement(
  "script",
  "http://www.w3.org/1999/xhtml",
  [
    { name: "src", value: "/phone-recovery.js" },
    { name: "defer", value: "" },
  ],
);
if (head.childNodes.length)
  defaultTreeAdapter.insertBefore(head, recovery, head.childNodes[0]);
else defaultTreeAdapter.appendChild(head, recovery);
for (const feature of ["codex-phone-activity", "codex-phone-interactions"])
  defaultTreeAdapter.appendChild(
    head,
    defaultTreeAdapter.createElement("meta", "http://www.w3.org/1999/xhtml", [
      { name: "name", value: feature },
      { name: "content", value: "1" },
    ]),
  );
defaultTreeAdapter.appendChild(
  head,
  defaultTreeAdapter.createElement("link", "http://www.w3.org/1999/xhtml", [
    { name: "rel", value: "stylesheet" },
    { name: "id", value: "codex-phone-mobile" },
    { name: "href", value: "/phone-mobile.css" },
  ]),
);
await writeFile(
  join(root, "dist/upstream/dist/phone-mobile.css"),
  (
    await Promise.all(
      ["activity", "inbox"].map((name) =>
        readFile(join(root, "src", name + ".css"), "utf8"),
      ),
    )
  ).join("\n"),
);
await build({
  stdin: {
    contents:
      'import "./activity.js"; import "./inbox.js"; import "./live.js"; import "./browser-recovery.mjs";',
    resolveDir: join(root, "src"),
  },
  outfile: join(root, "dist/upstream/dist/phone-recovery.js"),
  bundle: true,
  platform: "browser",
  target: "es2020",
  format: "iife",
});
// Give our two non-Vite assets content identities, including in local builds.
for (const node of head.childNodes) {
  const attr = node.attrs?.find((a) =>
    ["/phone-recovery.js", "/phone-mobile.css"].includes(a.value),
  );
  if (!attr) continue;
  const data = await readFile(join(root, "dist/upstream/dist", attr.value));
  attr.value +=
    "?v=" + createHash("sha256").update(data).digest("hex").slice(0, 16);
}
await writeFile(
  join(root, "dist/upstream/dist/index.html"),
  serialize(document),
);
await build({
  entryPoints: [join(root, "src/service-worker.mjs")],
  outfile: join(root, "dist/upstream/dist/sw.js"),
  bundle: true,
  platform: "browser",
  target: "es2020",
  format: "iife",
});
await build({
  entryPoints: [entry],
  outfile: join(root, "dist/upstream/dist-cli/server.mjs"),
  bundle: true,
  platform: "node",
  target: "node24",
  format: "esm",
  packages: "external",
  nodePaths: [join(root, "node_modules")],
  sourcemap: false,
});
await build({
  entryPoints: [join(root, "src/cli.mjs")],
  outfile: join(root, "dist/cli.mjs"),
  bundle: true,
  platform: "node",
  target: "node24",
  format: "esm",
  packages: "external",
});
await cp(join(root, "LICENSE"), join(root, "dist/LICENSE"));
await cp(
  join(root, "licenses/THIRD_PARTY_NOTICES.md"),
  join(root, "dist/THIRD_PARTY_NOTICES.md"),
);
console.log("Built pinned upstream library, static UI and codex-phone CLI.");
