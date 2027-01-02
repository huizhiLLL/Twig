import { readFileSync, renameSync, writeFileSync, lstatSync, openSync, fsyncSync, closeSync, fstatSync } from "node:fs";
import { randomUUID } from "node:crypto";
import { execFileSync } from "node:child_process";

export const root = "/etc/twig-server-mcp";
export function policy(dir = root) {
  const p = JSON.parse(readFileSync(dir + "/policy.json"));
  for (const key of ["services", "containers", "manageServices", "manageContainers", "releases"]) {
    if (!Array.isArray(p[key]) || p[key].length > 32 ||
        p[key].some(id => typeof id !== "string" || !/^[a-zA-Z0-9][a-zA-Z0-9_.-]{0,62}$/.test(id))) throw Error("policy");
  }
  if (!p.manageServices.every(x => p.services.includes(x)) ||
      !p.manageContainers.every(x => p.containers.includes(x)) ||
      new Set(p.services).size !== p.services.length ||
      new Set(p.containers).size !== p.containers.length ||
      new Set(p.manageServices).size !== p.manageServices.length ||
      new Set(p.manageContainers).size !== p.manageContainers.length ||
      !p.releases.every(x => /^[a-f0-9]{40}$/.test(x))) throw Error("scope");
  if (typeof p.settings !== "boolean") throw Error("policy");
  return p;
}

export function run(file, args, timeout = 4000) {
  return execFileSync("/usr/bin/" + file, args, {
    encoding: "utf8", stdio: ["ignore", "pipe", "ignore"], timeout,
    maxBuffer: 262144, env: { PATH: "/usr/bin:/bin", LANG: "C" }
  }).trim();
}

// Directory ownership/ACL allows rw for the service; root-only directories must be separate.
export function atomic(file, value, mode = 0o640) {
  const tmp = file + "." + randomUUID();
  const fd = openSync(tmp, "wx", mode);
  try { writeFileSync(fd, (typeof value === "string" ? value : JSON.stringify(value)) + "\n"); fsyncSync(fd); } finally { closeSync(fd); }
  renameSync(tmp, file);
}

export function safeRead(path, max) {
  const stat = lstatSync(path);
  if (!stat.isFile() || stat.nlink !== 1 || stat.size > max) throw Error("file");
  const fd = openSync(path, "r");
  try {
    const st = fstatSync(fd);
    if (!st.isFile() || st.nlink !== 1 || st.size > max) throw Error("file");
    return readFileSync(fd);
  } finally { closeSync(fd); }
}

// Only a fixed, non-secret application setting can cross the boundary.
export function settings(dir = root) {
  const data = JSON.parse(safeRead(dir + "/settings.json", 256));
  if (Object.keys(data).length !== 1 || !["info","warn","error"].includes(data.logLevel)) throw Error("settings");
  return data;
}
