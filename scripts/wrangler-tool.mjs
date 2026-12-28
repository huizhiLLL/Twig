import { mkdir, readFile, writeFile, rm } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { spawn } from "node:child_process";
import { withFileLock } from "../src/state.mjs";

const repoRoot = fileURLToPath(new URL("..", import.meta.url));

async function readJson(path) {
  try {
    return JSON.parse(await readFile(path, "utf8"));
  } catch {
    return null;
  }
}

async function defaultRun(command, args, options = {}) {
  await new Promise((resolve, reject) => {
    const child = spawn(command, args, {
      cwd: options.cwd,
      env: options.env || process.env,
      windowsHide: true,
      stdio: "ignore",
    });
    const timer = setTimeout(() => {
      child.kill();
      reject(new Error("wrangler_install_timeout"));
    }, options.timeout || 480000);
    child.once("error", (error) => {
      clearTimeout(timer);
      reject(error);
    });
    child.once("close", (code) => {
      clearTimeout(timer);
      code === 0
        ? resolve()
        : reject(new Error("wrangler_install_exit_" + code));
    });
  });
}

export async function ensureWrangler(dir, options = {}) {
  const tool = options.tool || defaultRun;
  const proxy =
    options.proxy || process.env.HTTPS_PROXY || process.env.HTTP_PROXY || "";
  const version = (
    await readJson(join(repoRoot, "package.json"))
  )?.devDependencies?.wrangler;
  if (!version) throw new Error("wrangler_version_missing");
  const toolsDir = join(dir, "tools");
  const cli = join(
    toolsDir,
    "node_modules",
    "wrangler",
    "wrangler-dist",
    "cli.js",
  );
  const installed = async () => {
    const marker = await readFile(
      join(toolsDir, ".wrangler-version"),
      "utf8",
    ).catch(() => "");
    if (marker.trim() !== version) return false;
    return !!(await readFile(cli, "utf8").catch(() => null));
  };
  if (await installed()) return cli;
  options.progress?.("tools");
  await withFileLock(
    join(toolsDir, "install.lock"),
    async () => {
      if (await installed()) return;
      const staging = join(toolsDir, "staging");
      await rm(staging, { recursive: true, force: true });
      await mkdir(staging, { recursive: true });
      await writeFile(
        join(staging, "package.json"),
        JSON.stringify({
          private: true,
          dependencies: { wrangler: version },
        }) + "\n",
      );
      const npmCLI = join(
        dirname(process.execPath),
        "node_modules",
        "npm",
        "bin",
        "npm-cli.js",
      );
      const hasLocalNpm = !!(await readFile(npmCLI).catch(() => null));
      const env = {
        ...process.env,
        WRANGLER_SEND_METRICS: "false",
        ...(proxy
          ? { npm_config_proxy: proxy, npm_config_https_proxy: proxy }
          : {}),
      };
      const command = hasLocalNpm ? process.execPath : "npm.cmd";
      const runInstall = (extra) =>
        tool(
          command,
          [
            ...(hasLocalNpm ? [npmCLI] : []),
            "install",
            "--omit=dev",
            "--no-audit",
            "--no-fund",
            "--ignore-scripts",
            "--prefer-offline",
            ...extra,
          ],
          { cwd: staging, env, timeout: 480000 },
        );
      try {
        await runInstall([]);
      } catch (firstError) {
        await runInstall(["--omit=optional"]).catch(() => {
          throw firstError;
        });
      }
      await mkdir(toolsDir, { recursive: true });
      await rm(join(toolsDir, "node_modules"), { recursive: true, force: true });
      const { rename } = await import("node:fs/promises");
      await rename(join(staging, "node_modules"), join(toolsDir, "node_modules"));
      await writeFile(join(toolsDir, ".wrangler-version"), version + "\n");
      await rm(staging, { recursive: true, force: true });
    },
    { timeoutMs: 540000 },
  );
  return cli;
}
