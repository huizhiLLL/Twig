import express from "express";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { z } from "zod";
import { timingSafeEqual } from "node:crypto";
import { readFileSync, existsSync, statfsSync } from "node:fs";
import {
  availableParallelism,
  loadavg,
  uptime,
  totalmem,
  freemem,
} from "node:os";
import { root, policy, settings } from "./policy.mjs";
import { sign } from "./approval.mjs";
import { mountOAuth, origin } from "./oauth.mjs";

function host() {
  const disk = statfsSync("/");
  return {
    cpuCount: availableParallelism(),
    load: loadavg(),
    uptimeSeconds: uptime(),
    memoryBytes: totalmem(),
    freeBytes: freemem(),
    diskBytes: disk.blocks * disk.bsize,
    diskAvailableBytes: disk.bavail * disk.bsize,
  };
}

export function appFor({
  read,
  write,
  p,
  snapshot,
  getSettings = settings,
  expectedHost = "127.0.0.1:8796",
  oauthDir,
}) {
  if (
    !/^[a-f0-9]{64}$/.test(read) ||
    (write !== undefined && (!/^[a-f0-9]{64}$/.test(write) || read === write))
  )
    throw Error("credentials");
  const app = express();
  app.disable("x-powered-by");
  app.set("trust proxy", "loopback");
  const publicHost = new URL(origin).host;
  app.use((req, res, next) => {
    const external = req.headers.host === publicHost;
    if (!external && req.headers.host !== expectedHost)
      return res.sendStatus(403);
    const allowed = external
      ? [origin, "https://chatgpt.com"]
      : ["http://" + expectedHost];
    if (
      req.headers.origin !== undefined &&
      !allowed.includes(req.headers.origin)
    )
      return res.sendStatus(403);
    res.locals.external = external;
    next();
  });
  const authorized = mountOAuth(app, oauthDir);
  app.use("/mcp", (req, res, next) => {
    res.set("Cache-Control", "no-store");
    const value = /^Bearer ([\w-]{43}|[0-9a-f]{64})$/.exec(
      req.headers.authorization || "",
    )?.[1];
    const matches = (key) =>
      !!(
        value?.length === 64 &&
        key &&
        timingSafeEqual(Buffer.from(value), Buffer.from(key))
      );
    res.locals.write = !res.locals.external && matches(write);
    const challenge = res.locals.external
      ? 'Bearer resource_metadata="' +
        origin +
        '/.well-known/oauth-protected-resource/mcp", scope="server.read"'
      : 'Bearer realm="twig-server"';
    if (
      !matches(read) &&
      !res.locals.write &&
      !(res.locals.external && authorized(value))
    )
      return res.set("WWW-Authenticate", challenge).sendStatus(401);
    next();
  });
  app.post(
    "/mcp",
    express.json({ limit: "16kb", inflate: false }),
    async (req, res) => {
      const server = new McpServer({ name: "twig-server", version: "1.0.0" });
      function tool(name, description, inputSchema, call, mutating = false) {
        server.registerTool(
          name,
          {
            description,
            inputSchema,
            annotations: {
              readOnlyHint: !mutating,
              destructiveHint: mutating,
              openWorldHint: false,
            },
          },
          async (args) => {
            try {
              const data = await call(args);
              return {
                content: [{ type: "text", text: JSON.stringify(data) }],
                structuredContent: data,
              };
            } catch {
              return {
                isError: true,
                content: [{ type: "text", text: "Denied or unavailable" }],
              };
            }
          },
        );
      }
      function current() {
        const s = snapshot();
        if (!Number.isSafeInteger(s.at) || Math.abs(Date.now() - s.at) > 90000)
          throw Error("stale");
        return s;
      }
      tool(
        "host_resources",
        "Host load, uptime, memory and root filesystem capacity",
        z.strictObject({}),
        host,
      );
      tool(
        "workload_status",
        "Allowlisted services and containers with snapshot time",
        z.strictObject({}),
        () => {
          const s = current();
          const select = (ids, values) =>
            Object.fromEntries(
              ids.map((id) => [
                id,
                Object.hasOwn(values, id) ? values[id] : "unknown",
              ]),
            );
          return {
            at: s.at,
            services: select(p.services, s.services),
            containers: select(p.containers, s.containers),
          };
        },
      );
      tool(
        "service_logs",
        "Recent service journal metadata only. Free text is discarded.",
        z.strictObject({
          service: z.string().max(63),
          limit: z.number().int().min(1).max(20).default(5),
        }),
        ({ service, limit }) => {
          if (!p.services.includes(service)) throw Error("scope");
          const s = current();
          return { at: s.at, events: s.logs[service].slice(-limit) };
        },
      );
      if (p.settings === true)
        tool(
          "read_settings",
          "Read the managed log level",
          z.strictObject({}),
          () => getSettings(),
        );
      if (res.locals.write)
        tool(
          "request_change",
          "Prepare one change for local administrator approval. Never execute or approve it yourself. Allowed targets: " +
            JSON.stringify({
              service: p.manageServices,
              container: p.manageContainers,
              release: p.releases,
              settings: p.settings ? ["logLevel"] : [],
            }),
          z.strictObject({
            kind: z.enum(["service", "container", "release", "settings"]),
            target: z.string().max(63),
            action: z.enum([
              "start",
              "stop",
              "restart",
              "deploy",
              "rollback",
              "info",
              "warn",
              "error",
            ]),
          }),
          (args) => {
            const result = sign(p, args, write);
            console.info(
              JSON.stringify({
                id: result.id,
                op: result.op,
                status: result.status,
              }),
            );
            return result;
          },
          true,
        );
      const transport = new StreamableHTTPServerTransport({
        sessionIdGenerator: undefined,
        enableJsonResponse: true,
      });
      res.on("close", () => void server.close());
      await server.connect(transport);
      await transport.handleRequest(req, res, req.body);
    },
  );
  app.all("/mcp", (_, res) => res.set("Allow", "POST").sendStatus(405));
  app.use((_err, _req, res, _next) =>
    res.headersSent ? res.end() : res.sendStatus(400),
  );
  return app;
}

if (import.meta.main) {
  const key = (name) => readFileSync(root + "/" + name + ".key", "utf8").trim();
  appFor({
    read: key("read"),
    write: existsSync(root + "/write.key") ? key("write") : undefined,
    p: policy(),
    snapshot: () =>
      JSON.parse(readFileSync("/var/lib/twig-server-mcp/snapshot/status.json")),
  }).listen(8796, "127.0.0.1");
}
