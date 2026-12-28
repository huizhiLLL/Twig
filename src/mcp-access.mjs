import { win32, join } from "node:path";
import { homedir } from "node:os";
import { lstat, mkdir, realpath } from "node:fs/promises";
import { createHash } from "node:crypto";
import { pendingMethod, questionMethod } from "./inbox.mjs";
import { PhoneError } from "./state.mjs";

export const writes = new Set(["create_thread", "create_chat", "send_message", "interrupt_turn"]);
const fail = (code) => {
  throw new PhoneError(code);
};
const validId = (value) => typeof value === "string" && /^[\w.:-]{1,128}$/.test(value);
const clean = (value) =>
  typeof value !== "string"
    ? ""
    : value
        .replace(
          /-----BEGIN [^-]*PRIVATE KEY-----[\s\S]*?(?:-----END [^-]*PRIVATE KEY-----|$)/gi,
          "[redacted]",
        )
        .replace(
          /(?:bearer\s+|(?:password|secret|credential|token|api[_-]?key|cookie|authorization)["']?\s*[:=]\s*["']?)[^\r\n]+/gi,
          "[redacted]",
        )
        .replace(/[A-Za-z0-9_+\/-]{32,}={0,2}/g, "[redacted]");
const short = (value) => clean(value).slice(0, 160);
const localPath = (value) => {
  if (typeof value !== "string") return "";
  const path = value.replace(/^\\\\\?\\(?=[a-z]:[\\/])/i, "");
  if (!/^[a-z]:[\\/]/i.test(path) || /[\x00-\x1f:*?"<>|]/.test(path.slice(2))) return "";
  const normalized = win32.normalize(path).replace(/\\$/, "");
  return normalized.length > 2 ? normalized : "";
};
const pathKey = (value) => localPath(value).toLowerCase();
const digest = (value) => createHash("sha256").update(value).digest("hex").slice(0, 20);

async function desktopRoots(driver) {
  const roots = new Map();
  const seen = new Set();
  let cursor;
  do {
    const page = await driver.rpc("project/list", {
      limit: 100,
      sortKey: "position",
      ...(cursor && { cursor }),
    });
    if (!Array.isArray(page?.data)) fail("projects_unavailable");
    for (const project of page.data) {
      if (!Array.isArray(project?.roots)) continue;
      for (const entry of project.roots) {
        const root = localPath(entry?.path);
        if (!root || /\\Documents\\Codex\\\d{4}-\d{2}-\d{2}\\[^\\]+$/i.test(root)) continue;
        const id = "project-" + digest(pathKey(root));
        if (!roots.has(id))
          roots.set(id, {
            id,
            name: short(project.name) || short(win32.basename(root)),
            folder: short(win32.basename(root)),
            root,
          });
      }
    }
    cursor = page.nextCursor;
    if (cursor && (typeof cursor !== "string" || seen.has(cursor))) fail("stale_cursor");
    seen.add(cursor);
  } while (cursor);
  const labels = new Set();
  const duplicates = new Set();
  for (const entry of roots.values()) {
    const label = entry.folder.toLowerCase();
    if (labels.has(label)) duplicates.add(label);
    labels.add(label);
  }
  for (const entry of roots.values()) {
    if (duplicates.has(entry.folder.toLowerCase()))
      entry.folder = short(win32.join(win32.basename(win32.dirname(entry.root)), entry.folder));
  }
  return roots;
}

async function createChatDirectory(base, requestId) {
  const now = new Date();
  const date = [
    now.getFullYear(),
    String(now.getMonth() + 1).padStart(2, "0"),
    String(now.getDate()).padStart(2, "0"),
  ].join("-");
  const folder = join(base, date);
  for (const directory of [base, folder]) {
    await mkdir(directory, { recursive: true });
    const info = await lstat(directory);
    if (!info.isDirectory() || info.isSymbolicLink()) fail("invalid_chat_directory");
  }
  const cwd = join(folder, "chat-" + digest(requestId));
  await mkdir(cwd);
  return cwd;
}
const summary = (thread) => ({
  id: thread.id,
  title: short(thread.name || thread.title || thread.preview),
  updatedAt: thread.updatedAt,
  status: short(thread.status?.type ?? thread.status) || "unknown",
});

function entries(turn, mode) {
  const rows = [];
  for (const item of turn.items || []) {
    if (mode !== "changes") {
      if (item.type === "agentMessage") rows.push({ role: "assistant", text: clean(item.text) });
      if (item.type === "userMessage")
        rows.push({
          role: "user",
          text: clean(
            (item.content || [])
              .filter((part) => part.type === "text")
              .map((part) => part.text)
              .join("\n"),
          ),
        });
    }
    if (mode === "messages") continue;
    if (mode === "details" && item.type === "commandExecution")
      rows.push({
        role: "command",
        command: short(item.command),
        status: short(item.status),
        exitCode: item.exitCode,
        text: clean(item.aggregatedOutput),
      });
    if (item.type === "fileChange")
      for (const change of item.changes || [])
        rows.push({
          role: "change",
          path: short(change.path),
          status: short(item.status),
          text: clean(change.diff),
        });
  }
  return rows;
}

function page(turns, mode, before, limit) {
  const rows = [];
  let found = !before;
  for (let index = turns.length - 1; index >= 0; index--) {
    const turn = turns[index];
    const items = entries(turn, mode);
    for (let row = items.length - 1; row >= 0; row--) {
      const item = items[row];
      const parts = Math.max(1, Math.ceil(item.text.length / 1600));
      for (let part = parts - 1; part >= 0; part--) {
        const cursor = [turn.id, row, part].join(":");
        if (!found) {
          if (cursor === before) found = true;
          continue;
        }
        if (rows.length === limit) return { before: rows.at(-1).cursor, messages: rows.reverse() };
        rows.push({
          ...item,
          turnId: turn.id,
          cursor,
          part,
          parts,
          text: item.text.slice(part * 1600, (part + 1) * 1600),
        });
      }
    }
  }
  if (!found) fail("stale_cursor");
  return { messages: rows.reverse() };
}

export function createMcpAccess({
  root,
  driver,
  journal,
  ready = () => true,
  allProjects = false,
  chatBase = join(homedir(), "Documents", "Codex"),
}) {
  const busy = new Set();
  const emptyThreads = new Map();
  const isChat = (cwd) => {
    const base = pathKey(chatBase);
    const path = pathKey(cwd);
    return (
      !!base &&
      path.startsWith(base + "\\") &&
      /^\d{4}-\d{2}-\d{2}\\[^\\]+$/.test(path.slice(base.length + 1))
    );
  };
  return async (name, args, writable = false) => {
    if (!ready()) fail("service_stopping");
    if (name === "get_system_status")
      return { gateway: true, desktop: !!(await driver.health()).ok, writable, allProjects };
    if (writes.has(name) && !writable) fail("read_only");
    if (name === "list_projects" && args.project !== undefined) fail("outside_project");
    const chat = name === "create_chat" || name === "list_chats" || args.project === "chats";
    if (
      chat &&
      (!allProjects || name === "create_thread" || (args.project && args.project !== "chats"))
    )
      fail("outside_project");
    const projects =
      allProjects && !chat
        ? await desktopRoots(driver)
        : new Map([
            [
              "codex-phone",
              { id: "codex-phone", name: "codex-phone", folder: "codex-phone", root },
            ],
          ]);
    if (name === "list_projects")
      return {
        projects: Array.from(projects.keys()),
        entries: Array.from(projects.values(), ({ id, name, folder }) => ({ id, name, folder })),
      };
    const selected = chat ? chatBase : projects.get(args.project)?.root;
    if (!selected) fail("outside_project");
    const checkRoot = async () => {
      if (allProjects && !chat && (await desktopRoots(driver)).get(args.project)?.root !== selected)
        fail("outside_project");
    };
    return scopedAccess({
      root: selected,
      driver,
      journal,
      ready,
      chat,
      isChat,
      busy,
      emptyThreads,
      checkRoot,
    })(name, args, writable);
  };
}

function scopedAccess({
  root,
  driver,
  journal,
  ready,
  chat,
  isChat,
  busy,
  emptyThreads,
  checkRoot,
}) {
  if (!/^[a-z]:[\\/].+/i.test(root) || pathKey(root).length <= 2) fail("invalid_project");
  const inside = (thread) =>
    validId(thread?.id) &&
    typeof thread.cwd === "string" &&
    (chat ? isChat(thread.cwd) : pathKey(thread.cwd) === pathKey(root)) &&
    !thread.archived &&
    !thread.ephemeral;
  async function read(threadId, includeTurns = true) {
    if (!validId(threadId)) fail("invalid_thread");
    const { thread } = await driver.rpc("thread/read", { threadId, includeTurns });
    if (!inside(thread) || thread.id !== threadId) fail("outside_project");
    return thread;
  }
  async function list({ cursor, query, limit }) {
    const threads = [];
    if (cursor != null && (typeof cursor !== "string" || cursor.length > 4096))
      fail("invalid_cursor");
    for (let count = 0; count < 5; count++) {
      const data = await driver.rpc("thread/list", {
        limit: limit - threads.length,
        ...(!chat && { cwd: root }),
        archived: false,
        sortKey: "updated_at",
        modelProviders: [],
        ...(cursor && { cursor }),
      });
      for (const thread of data.data.filter(inside)) {
        const entry = summary(thread);
        if (!query || entry.title.toLowerCase().includes(query.toLowerCase())) threads.push(entry);
      }
      cursor = data.nextCursor;
      if (!cursor || threads.length >= limit) break;
    }
    return { threads, truncated: !!cursor, nextCursor: cursor || undefined };
  }
  async function pending(threadId) {
    const response = await driver.rpc(pendingMethod, null);
    const requests = [];
    const checked = new Map();
    for (const row of Array.isArray(response) ? response : response.data) {
      const id = row.conversationId;
      if (!validId(id) || (threadId && id !== threadId)) continue;
      if (!checked.has(id))
        checked.set(
          id,
          await read(id, false).then(
            () => true,
            () => false,
          ),
        );
      if (!checked.get(id)) continue;
      const question = row.method === questionMethod;
      requests.push({
        threadId: id,
        turnId: row.params?.turnId,
        kind: question ? "question" : "approval",
        summary: question
          ? short(row.params?.questions?.[0]?.question)
          : short(row.params?.reason || row.method),
      });
      if (requests.length === 40) break;
    }
    return requests;
  }
  const prefix = (chat ? "mcp.chat." : "mcp.") + digest(pathKey(root)).slice(0, 16) + ".";

  async function dispatchTarget(threadId) {
    try {
      return await read(threadId, false);
    } catch (error) {
      if (
        emptyThreads.get(threadId)?.prefix !== prefix ||
        !/not materialized|no rollout|not persisted/i.test(error.message)
      )
        throw error;
      return { id: threadId, cwd: emptyThreads.get(threadId).cwd, status: "idle" };
    }
  }
  async function write(name, args) {
    const { threadId, turnId, requestId, message } = args;
    if (typeof requestId !== "string" || !/^[\w-]{8,80}$/.test(requestId))
      fail("invalid_request_id");
    const creating = name === "create_thread" || name === "create_chat";
    if (
      message !== undefined &&
      name !== "interrupt_turn" &&
      (typeof message !== "string" || !message.trim() || message.length > 4000)
    )
      fail("invalid_message");
    const lock = creating ? prefix + "create" : threadId;
    if (busy.has(lock)) fail("operation_still_pending");
    busy.add(lock);
    try {
      const epoch = driver.epoch;
      let method, params, createdCwd;
      if (creating) {
        method = "thread/start";
        params = {
          cwd: chat ? "chats" : root,
          approvalPolicy: "on-request",
          sandbox: "workspace-write",
        };
      } else {
        const thread =
          name === "interrupt_turn" ? await read(threadId) : await dispatchTarget(threadId);
        const last = thread.turns?.at(-1);
        if (name === "interrupt_turn") {
          if (!validId(turnId) || last?.id !== turnId || last.status !== "inProgress")
            fail("stale_turn");
          method = "turn/interrupt";
          params = { threadId, turnId };
        } else {
          if (typeof message !== "string" || !message.trim() || message.length > 4000)
            fail("invalid_message");
          if (
            last?.status === "inProgress" ||
            !["idle", "notLoaded"].includes(summary(thread).status) ||
            (await pending(threadId)).length
          )
            fail("thread_busy");
          const cwd = chat ? localPath(thread.cwd) : root;
          if (chat && pathKey(await realpath(cwd)) !== pathKey(cwd)) fail("invalid_chat_directory");
          method = "turn/start";
          params = {
            threadId,
            cwd,
            input: [{ type: "text", text: message }],
            approvalPolicy: "on-request",
            sandboxPolicy: {
              type: "workspaceWrite",
              writableRoots: [cwd],
              networkAccess: false,
              readOnlyAccess: {
                type: "restricted",
                includePlatformDefaults: true,
                readableRoots: [cwd],
              },
              excludeTmpdirEnvVar: true,
              excludeSlashTmp: true,
            },
          };
        }
      }
      const result = await journal.run(
        method,
        params,
        async () => {
          if (!ready() || driver.epoch !== epoch) fail("request_stale");
          await checkRoot();
          if (creating && chat) {
            const cwd = await createChatDirectory(root, prefix + requestId);
            if (!isChat(cwd) || pathKey(await realpath(cwd)) !== pathKey(cwd))
              fail("invalid_chat_directory");
            createdCwd = cwd;
            return driver.rpc(method, { ...params, cwd }, { expectedEpoch: epoch });
          }
          if (!creating) {
            const latest =
              name === "interrupt_turn" ? await read(threadId) : await dispatchTarget(threadId);
            if (name === "send_message" && pathKey(latest.cwd) !== pathKey(params.cwd))
              fail("outside_project");
            const current = latest.turns?.at(-1);
            if (
              name === "interrupt_turn" &&
              (current?.id !== turnId || current.status !== "inProgress")
            )
              fail("stale_turn");
            if (
              name === "send_message" &&
              (!["idle", "notLoaded"].includes(summary(latest).status) ||
                current?.status === "inProgress")
            )
              fail("thread_busy");
          }
          if (name === "send_message") emptyThreads.delete(threadId);
          return driver.rpc(method, params, { expectedEpoch: epoch });
        },
        { requestId: prefix + requestId },
      );
      if (creating) {
        if (!inside(result?.thread) || (chat && pathKey(result.thread.cwd) !== pathKey(createdCwd)))
          fail("operation_outcome_unknown");
        const createdId = result.thread.id;
        emptyThreads.set(createdId, { prefix, cwd: result.thread.cwd });
        if (message !== undefined) {
          try {
            const first = await write("send_message", {
              threadId: createdId,
              message,
              requestId: "first-" + digest(requestId),
            });
            return { ...first, requestId };
          } catch {
            return { requestId, threadId: createdId, status: "check_first_message" };
          }
        }
      }
      if (name === "send_message" && !validId(result?.turn?.id)) fail("operation_outcome_unknown");
      return {
        requestId,
        threadId: creating ? result.thread.id : threadId,
        turnId: name === "interrupt_turn" ? turnId : result?.turn?.id,
        status: "accepted",
      };
    } finally {
      busy.delete(lock);
    }
  }
  return async function run(name, args, writable = false) {
    if (!ready()) fail("service_stopping");
    if (writes.has(name)) {
      if (!writable) fail("read_only");
      return write(name, args);
    }
    const limit = args.limit ?? (name === "read_thread" ? 8 : 20);
    if (!Number.isInteger(limit) || limit < 1 || limit > 40) fail("invalid_limit");
    if (name === "list_threads" || name === "list_chats") return list({ ...args, limit });
    if (name === "get_project") {
      const recent = await list({ limit: 10 });
      return {
        project: args.project,
        recent: recent.threads,
        more: recent.truncated,
        pending: (await pending()).length,
      };
    }
    if (name === "list_pending_requests") return { requests: await pending(args.threadId) };
    if (name === "list_models") {
      const result = await driver.rpc("model/list", {});
      return {
        models: result.data
          .filter((model) => !model.hidden)
          .slice(0, 100)
          .map((model) => ({
            id: short(model.id || model.model),
            name: short(model.displayName),
            efforts: (model.supportedReasoningEfforts || []).map((option) =>
              short(option.reasoningEffort),
            ),
          })),
      };
    }
    if (name === "get_operation") {
      const creation = journal.data.operations.find(
        (entry) => entry.id === prefix + args.requestId,
      );
      const first =
        creation?.method === "thread/start" &&
        journal.data.operations.find(
          (entry) =>
            entry.id === prefix + "first-" + digest(args.requestId) &&
            entry.threadId === creation.threadId,
        );
      const op = first || creation;
      if (!op) fail("operation_not_found");
      if (op.threadId) await dispatchTarget(op.threadId);
      return {
        status: op.state === "completed" ? "accepted" : op.state,
        threadId: op.threadId || undefined,
        turnId: op.turnId,
      };
    }
    if (
      ![
        "get_thread",
        "read_thread",
        "get_turn_details",
        "get_thread_changes",
        "get_task_status",
      ].includes(name)
    )
      fail("unsupported_tool");
    const thread = await read(args.threadId);
    const turns = thread.turns || [];
    const turn = args.turnId ? turns.find((entry) => entry.id === args.turnId) : turns.at(-1);
    if (args.turnId && !turn) fail("turn_not_found");
    const detail = {
      ...summary(thread),
      model: short(thread.model),
      turnId: turn?.id,
      turnStatus: short(turn?.status) || "unknown",
      error: short(turn?.error?.message),
    };
    if (name === "get_thread") return detail;
    if (name === "get_task_status") {
      if (!turn) fail("turn_not_found");
      const waiting =
        turn.status === "inProgress"
          ? (await pending(thread.id)).find(
              (row) => row.turnId === turn.id || (!row.turnId && turn === turns.at(-1)),
            )
          : null;
      return { ...detail, turnStatus: waiting ? "waiting_" + waiting.kind : detail.turnStatus };
    }
    const mode =
      name === "read_thread" ? "messages" : name === "get_thread_changes" ? "changes" : "details";
    return { ...detail, ...page(args.turnId ? [turn] : turns, mode, args.before, limit) };
  };
}
