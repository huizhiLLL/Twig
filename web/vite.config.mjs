import { defineConfig } from "vite";
import vue from "@vitejs/plugin-vue";
import tailwindcss from "@tailwindcss/vite";
import { fileURLToPath } from "node:url";
import { resolve, dirname, join } from "node:path";
import { readFile } from "node:fs/promises";
import { createHmac, randomBytes, createHash } from "node:crypto";

const webRoot = resolve(dirname(fileURLToPath(import.meta.url)));
const devGateway = process.env.CODEX_PHONE_DEV_GATEWAY || "";
const devOrigin =
  process.env.CODEX_PHONE_DEV_ORIGIN || "https://codex.huizhi.ink";
const localAppData = process.env.LOCALAPPDATA || "";

async function mintDevSessionCookie(stateDir, origin, name) {
  const cfg = JSON.parse(await readFile(join(stateDir, "config.json"), "utf8"));
  const port = cfg.ports.control;
  const now = String(Date.now());
  const nonce = randomBytes(24).toString("hex");
  const digest = createHash("sha256").update("{}").digest("hex");
  const mac = (v) =>
    createHmac("sha256", cfg.adminSecret).update(v).digest("hex");
  const sig = mac(
    ["request", "2", "POST", "/pair", now, nonce, digest].join("\n"),
  );
  const res = await fetch(`http://127.0.0.1:${port}/pair`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "x-codex-control-protocol": "2",
      "x-codex-control-time": now,
      "x-codex-control-nonce": nonce,
      "x-codex-control-signature": sig,
    },
    body: "{}",
  });
  if (!res.ok) throw new Error("control_pair_failed");
  const pairData = await res.json();
  const pairRes = await fetch(
    `http://127.0.0.1:${cfg.ports.gateway}/phone-api/pair`,
    {
      method: "POST",
      headers: { "content-type": "application/json", Origin: origin },
      body: JSON.stringify({
        deviceId: pairData.deviceId,
        code: pairData.code,
        name,
      }),
    },
  );
  if (!pairRes.ok) throw new Error("gateway_pair_failed");
  const rawCookie = pairRes.headers.get("set-cookie") || "";
  return rawCookie.replace(/;\s*Secure/gi, "");
}

const proxy = devGateway
  ? Object.fromEntries(
      [
        "/codex-api",
        "/phone-api",
        "/codex-local-image",
        "/codex-local-file",
        "/codex-local-browse",
      ].map((prefix) => [
        prefix,
        {
          target: devGateway,
          ws: true,
          changeOrigin: true,
          headers: { Origin: devOrigin },
        },
      ]),
    )
  : undefined;

export default defineConfig({
  root: webRoot,
  base: "./",
  plugins: [
    vue(),
    tailwindcss(),
    {
      name: "codex-phone-dev-session",
      configureServer(server) {
        server.middlewares.use("/__dev-pair", async (_req, res) => {
          try {
            const stateDir =
              process.env.CODEX_PHONE_DEV_STATE ||
              join(localAppData, "codex-phone-private");
            const reqUrl = new URL(_req.url || "/", "http://localhost");
            const label = reqUrl.searchParams.get("label") || "Dev Preview";
            const cookie = await mintDevSessionCookie(
              stateDir,
              devOrigin,
              label,
            );
            res.statusCode = 302;
            res.setHeader("Set-Cookie", cookie);
            res.setHeader("Location", "/#/");
            res.end();
          } catch (err) {
            res.statusCode = 500;
            res.setHeader("Content-Type", "text/plain; charset=utf-8");
            res.end("Dev session pairing failed: " + err.message);
          }
        });
      },
    },
  ],
  server: proxy
    ? {
        host: true,
        proxy,
      }
    : undefined,
  define: {
    "import.meta.env.VITE_WORKTREE_NAME": JSON.stringify(
      "codex-remote-bridge-publish",
    ),
    "import.meta.env.VITE_APP_VERSION": JSON.stringify("0.1.101"),
    "import.meta.env.VITE_ROLLBACK_DEBUG_FALLBACK": JSON.stringify(""),
  },
  build: {
    outDir: resolve(webRoot, "../dist/upstream/dist"),
    emptyOutDir: true,
    sourcemap: false,
  },
});
