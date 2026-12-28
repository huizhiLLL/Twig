import { mkdir, realpath } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  assertPrivateStateDirectory,
  pathIsWithin,
  protectDirectory,
  readJSON,
  saveJSON,
  secret,
  withFileLock,
} from "../src/state.mjs";

export async function configure(gatewayDir, adapterDir, root, writable, allProjects = false) {
  if (!gatewayDir || !adapterDir) throw Error("Specify both private directories");
  const state = await assertPrivateStateDirectory(gatewayDir);
  const adapter = await assertPrivateStateDirectory(adapterDir);
  if (pathIsWithin(state, adapter) || pathIsWithin(adapter, state))
    throw Error("Separate private directories required");
  const config = await readJSON(join(state, "config.json"));
  if (config?.application !== "codex-phone" || !config.deviceId || !config.ports.control)
    throw Error("Check gateway setup");
  await mkdir(adapter, { recursive: true, mode: 0o700 });
  await protectDirectory(adapter);
  const policyFile = join(state, "mcp-access.json");
  return withFileLock(policyFile + ".lock", async () => {
    const existing = await readJSON(policyFile, null);
    if (existing && (existing.deviceId !== config.deviceId || existing.root !== root))
      throw Error("Gateway or project changed");
    const sameScope = !!existing?.allProjects === allProjects;
    const policy = {
      deviceId: config.deviceId,
      root,
      allProjects,
      readKey: (sameScope && existing?.readKey) || secret(),
    };
    if (writable) policy.writeKey = (sameScope && existing?.writeKey) || secret();
    await saveJSON(policyFile, policy);
    await saveJSON(join(adapter, "gateway.json"), {
      deviceId: policy.deviceId,
      allProjects,
      port: config.ports.control,
      readKey: policy.readKey,
      writeKey: policy.writeKey,
    });
  });
}

if (import.meta.main) {
  const root = await realpath(fileURLToPath(new URL("..", import.meta.url)));
  const mode = process.argv[2];
  if (!["--read-only", "--collaborate"].includes(mode))
    throw Error("Select --read-only or --collaborate");
  await configure(
    process.env.CODEX_PHONE_STATE,
    process.env.CODEX_PHONE_MCP_STATE,
    root,
    mode === "--collaborate",
    process.argv.includes("--all-projects"),
  );
  console.log("Configured codex-phone. Reload the gateway to apply policy changes.");
}
