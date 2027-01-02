import express from "express";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { z } from "zod";
import { timingSafeEqual } from "node:crypto";
import { readFileSync, statfsSync } from "node:fs";
import {
  availableParallelism,
  loadavg,
  uptime,
  totalmem,
  freemem,
} from "node:os";
import { root, policy, settings } from "./policy.mjs";
import { mountOAuth, origin } from "./oauth.mjs";
import { adminTools, broker } from "./queue.mjs";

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
  p,
  snapshot,
  getSettings = settings,
  expectedHost = "127.0.0.1:8796",
  oauthDir,
  adminCall = broker,
}) {
  if (!/^[a-f0-9]{64}$/.test(read)) throw Error("credentials");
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
  const authorized = mountOAuth(app, oauthDir, adminCall);
  app.use("/mcp", async (req, res, next) => {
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
    const grant = res.locals.external && (await authorized(value));
    if (grant?.client) res.locals.admin = grant;
    const challenge = res.locals.external
      ? 'Bearer resource_metadata="' +
        origin +
        '/.well-known/oauth-protected-resource/mcp", scope="server.read"'
      : 'Bearer realm="twig-server"';
    if (!matches(read) && !grant)
      return res.set("WWW-Authenticate", challenge).sendStatus(401);
    next();
  });
  app.post(
    "/mcp",
    express.json({ limit: "16kb", inflate: false }),
    async (req, res) => {
      const server = new McpServer({ name: "twig-server", version: "1.0.0" });
      if (res.locals.admin) adminTools(tool, res.locals.admin, adminCall);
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
      if (!res.locals.admin) {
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
      }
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
    p: policy(),
    snapshot: () =>
      JSON.parse(readFileSync("/var/lib/twig-server-mcp/snapshot/status.json")),
  }).listen(8796, "127.0.0.1");
}
