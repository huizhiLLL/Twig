import test from "node:test";
import assert from "node:assert/strict";
import {
  selectDesktop,
  officialPath,
  freePort,
  desktopLaunchSpec,
} from "../src/windows.mjs";
import { runTool } from "../src/relay.mjs";
const old =
    "C:\\Program Files\\WindowsApps\\OpenAI.Codex_26.1.0_x64__2p2nqsd0c76g0\\app\\ChatGPT.exe",
  newer = old.replace("26.1.0", "26.2.0");
test("old running official instance remains valid after Store update", () => {
  const plan = selectDesktop({
    running: [
      { path: old, pid: 1 },
      { path: "C:\\fake\\ChatGPT.exe", pid: 2 },
    ],
    installed: [newer],
  });
  assert.equal(plan.running.length, 1);
  assert.equal(plan.running[0].path, old);
  assert.equal(plan.launchPath, newer);
  assert(!officialPath("C:\\fake\\ChatGPT.exe"));
});
test("occupied ports are rejected, never killed", async () => {
  const net = await import("node:net");
  const s = net.createServer();
  await new Promise((r) => s.listen(0, "127.0.0.1", r));
  await assert.rejects(freePort(s.address().port), { code: "EADDRINUSE" });
  await new Promise((r) => s.close(r));
});
test("child failures retain real exit code; empty output is valid", async () => {
  assert.equal(await runTool(process.execPath, ["-e", ""]), "");
  await assert.rejects(
    runTool(process.execPath, ["-e", "process.exit(7)"]),
    /CHILD_EXIT_7/,
  );
});
test("Store Desktop launches inside package container to preserve login state", () => {
  const spec = desktopLaunchSpec(old, 23456);
  assert.equal(spec.containerLaunch, true);
  assert.equal(spec.command, "powershell.exe");
  const script = spec.args.at(-1);
  assert.match(script, /Invoke-CommandInDesktopPackage/);
  assert.match(script, /-PackageFamilyName 'OpenAI\.Codex_2p2nqsd0c76g0'/);
  assert.match(script, /-AppId 'App'/);
  assert(script.includes(old.replaceAll("'", "''")));
  assert(script.includes("--remote-debugging-port=23456"));
  assert(script.includes("--remote-debugging-address=127.0.0.1"));
  assert.equal(spec.options.windowsHide, true);
  assert.equal(spec.options.detached, undefined);
});
test("non-Store executable keeps direct detached launch", () => {
  const spec = desktopLaunchSpec("C:\\custom\\ChatGPT.exe", 23457);
  assert.equal(spec.command, "C:\\custom\\ChatGPT.exe");
  assert.deepEqual(spec.args, [
    "--remote-debugging-port=23457",
    "--remote-debugging-address=127.0.0.1",
  ]);
  assert.equal(spec.options.detached, true);
});
