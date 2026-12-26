import { defineConfig } from "vite";
import vue from "@vitejs/plugin-vue";
import tailwindcss from "@tailwindcss/vite";
import { fileURLToPath } from "node:url";
import { resolve, dirname } from "node:path";

const webRoot = resolve(dirname(fileURLToPath(import.meta.url)));
const devGateway = process.env.CODEX_PHONE_DEV_GATEWAY || "";
const proxy = devGateway
  ? {
      "/codex-api": {
        target: devGateway,
        ws: true,
        changeOrigin: true,
        headers: { Origin: devGateway },
      },
      "/phone-api": {
        target: devGateway,
        ws: true,
        changeOrigin: true,
        headers: { Origin: devGateway },
      },
    }
  : undefined;

export default defineConfig({
  root: webRoot,
  base: "./",
  plugins: [vue(), tailwindcss()],
  server: proxy ? { proxy } : undefined,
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
