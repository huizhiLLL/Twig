import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  mkdir,
  rm,
  readdir,
  readFile,
  writeFile,
  copyFile,
  stat,
  cp,
} from "node:fs/promises";
import { join, resolve, dirname, relative, sep, posix } from "node:path";
import { root, lock, downloadVerified } from "./prepare-upstream.mjs";

if (process.platform !== "win32" || process.arch !== "x64")
  throw Error("WINDOWS_X64_REQUIRED");
const pkg = JSON.parse(await readFile(join(root, "package.json"), "utf8"));
const run = (command, args, cwd = root) =>
  execFileSync(command, args, { cwd, windowsHide: true, stdio: "inherit" });
const build = join(root, "build"),
  payload = join(build, "setup-files");
const release = join(root, "release"),
  output = join(release, "RemoteVibe-v" + pkg.version + "-Setup.exe");
await rm(payload, { recursive: true, force: true });
await mkdir(payload, { recursive: true });
await mkdir(release, { recursive: true });

const copy = async (from, name) => {
  const target = resolve(payload, name);
  if (!target.startsWith(payload + sep)) throw Error("UNSAFE_PACKAGE_PATH");
  await mkdir(dirname(target), { recursive: true });
  await copyFile(from, target);
};
async function files(base, folder = "", withDeps = false) {
  const list = [];
  for (const entry of await readdir(join(base, folder), { withFileTypes: true })) {
    if (entry.name.endsWith(".map") || (!withDeps && entry.name === "node_modules"))
      continue;
    const name = posix.join(folder, entry.name);
    if (entry.isDirectory()) list.push(...(await files(base, name, withDeps)));
    else if (entry.isFile()) list.push(name);
    else throw Error("UNEXPECTED_PACKAGE_LINK: " + name);
  }
  return list;
}

const scripts = [
  "install-pointer",
  "install-transaction",
  "launcher",
  "panel-adapter",
  "prepare-upstream",
  "setup-runtime",
  "uninstall-cleanup",
  "watch-service",
  "wrangler-tool",
  "manage",
];
for (const name of [
  ...(await files(root, "src")),
  ...(await files(root, "licenses")),
  ...scripts.map((s) => "scripts/" + s + ".mjs"),
  "scripts/launch.vbs",
  "windows/Shortcut.cs",
  "LICENSE",
  "package.json",
  "package-lock.json",
  "upstream.lock.json",
  "build/RemoteVibe.exe",
  "dist/cli.mjs",
  "dist/upstream/dist-cli/server.mjs",
  ...(await files(root, "dist/upstream/dist")),
])
  await copy(join(root, name), name);

const tunnel = await downloadVerified(
  lock.cloudflared["windows-x64"],
  join(root, ".cache", "cloudflared.exe"),
);
await mkdir(join(payload, "runtime"), { recursive: true });
await copyFile(tunnel, join(payload, "runtime/cloudflared.exe"));

const lockData = JSON.parse(await readFile(join(root, "package-lock.json"), "utf8"));
const packages = lockData.packages;
const runtimeRoots = [
  "commander",
  "express",
  "https-proxy-agent",
  "qrcode-generator",
  "ws",
];
const included = new Set();
async function add(parent, name, optional = false) {
  let prefix = parent;
  for (;;) {
    const key = posix.join(prefix, "node_modules", name);
    if (included.has(key)) return;
    if (packages[key] && (await stat(join(root, key)).catch(() => null))?.isDirectory()) {
      included.add(key);
      const skip = `${sep}node_modules${sep}`;
      await cp(join(root, key), join(payload, key), {
        recursive: true,
      });
      const {
        dependencies = {},
        optionalDependencies = {},
        peerDependencies = {},
        peerDependenciesMeta = {},
      } = packages[key];
      for (const child of Object.keys({
        ...dependencies,
        ...optionalDependencies,
        ...peerDependencies,
      })) {
        await add(
          key,
          child,
          !!optionalDependencies[child] ||
            !!peerDependenciesMeta[child]?.optional,
        );
      }
      return;
    }
    if (!prefix) break;
    prefix = prefix.split("/node_modules/").slice(0, -1).join("/node_modules/");
  }
  if (!optional) throw Error("MISSING_DEPENDENCY: " + parent + " → " + name);
}
for (const name of runtimeRoots) await add("", name);

const inventory = {};
for (const name of await files(payload, "", true)) {
  if (
    /(?:^|\/)(?:\.env|\.npmrc|\.dev\.vars|\.wrangler|\.git)(?:$|\/)|\.(?:log|p12|jks|pass|apk|pem)$/i.test(
      name,
    )
  )
    throw Error("UNEXPECTED_RUNTIME_FILE: " + name);
  inventory[name] = createHash("sha256")
    .update(await readFile(join(payload, name)))
    .digest("hex");
}
await writeFile(
  join(payload, "runtime-files.json"),
  JSON.stringify(inventory) + "\n",
);
const zip = join(build, "setup-payload.zip");
run("tar", ["-a", "-cf", zip, "-C", payload, "."]);
const compiler = join(
  process.env.SystemRoot,
  "Microsoft.NET/Framework64/v4.0.30319/csc.exe",
);
run(compiler, [
  "/nologo",
  "/optimize+",
  "/utf8output",
  "/codepage:65001",
  "/warnaserror+",
  "/platform:x64",
  "/target:winexe",
  "/r:System.Drawing.dll",
  "/r:System.Windows.Forms.dll",
  "/r:System.Web.Extensions.dll",
  "/r:System.IO.Compression.dll",
  "/r:System.IO.Compression.FileSystem.dll",
  "/win32icon:build\\Vibe.ico",
  "/win32manifest:windows\\Setup.manifest",
  "/resource:build\\setup-payload.zip,payload.zip",
  "/out:" + output,
  "windows\\Setup.cs",
  "build\\Version.cs",
]);
console.log("Checking installer self-test with system Node…");
const result = execFileSync(output, ["--self-test"], {
  windowsHide: true,
  encoding: "utf8",
  timeout: 600000,
  stdio: ["ignore", "pipe", "inherit"],
});
console.log(
  result.trim(),
  included.size,
  "packages,",
  (await stat(output)).size,
  "bytes.",
);
console.log("Installer:", relative(root, output));
