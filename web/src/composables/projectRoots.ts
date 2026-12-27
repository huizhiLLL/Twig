import type { WorkspaceRootsState } from "../api/codexGateway";
import type { UiProjectGroup, UiThread } from "../types/codex";
import {
  getPathLeafName,
  isProjectlessChatPath,
  normalizePathForComparison,
  normalizePathForUi,
} from "../pathUtils.js";

export type NativeProjectEntry = {
  id?: unknown;
  name?: unknown;
  roots?: unknown;
};

export function parseNativeProjectRoots(payload: unknown): Array<{
  name: string;
  rootPaths: string[];
}> {
  if (!payload || typeof payload !== "object") return [];
  const rows = (payload as { data?: unknown }).data;
  if (!Array.isArray(rows)) return [];

  const projects: Array<{ name: string; rootPaths: string[] }> = [];
  for (const entry of rows as NativeProjectEntry[]) {
    if (!entry || typeof entry !== "object") continue;
    const rawRoots = Array.isArray(entry.roots) ? entry.roots : [];
    const rootPaths: string[] = [];
    const seen = new Set<string>();
    for (const item of rawRoots) {
      const rawPath =
        item && typeof item === "object"
          ? (item as { path?: unknown }).path
          : null;
      if (typeof rawPath !== "string") continue;
      const normalized = normalizePathForUi(rawPath).trim();
      const key = normalizePathForComparison(normalized);
      if (!normalized || seen.has(key)) continue;
      seen.add(key);
      rootPaths.push(normalized);
    }
    if (rootPaths.length === 0) continue;
    projects.push({
      name: typeof entry.name === "string" ? entry.name.trim() : "",
      rootPaths,
    });
  }
  return projects;
}

export function mergeNativeProjectsIntoRootsState(
  base: WorkspaceRootsState,
  nativeProjects: Array<{ name: string; rootPaths: string[] }>,
): WorkspaceRootsState {
  if (nativeProjects.length === 0) return base;

  const order = [...base.order];
  const orderKeys = new Set(order.map((p) => normalizePathForComparison(p.trim())));
  const labels = { ...base.labels };
  const nativeRootOrder: string[] = [];

  for (const project of nativeProjects) {
    for (const rootPath of project.rootPaths) {
      const key = normalizePathForComparison(rootPath);
      if (!orderKeys.has(key)) {
        orderKeys.add(key);
        order.push(rootPath);
      }
      if (!nativeRootOrder.some((p) => normalizePathForComparison(p) === key)) {
        nativeRootOrder.push(rootPath);
      }
      const existingLabelKey = Object.keys(labels).find(
        (k) => normalizePathForComparison(k.trim()) === key,
      );
      if (
        project.name &&
        !(existingLabelKey && labels[existingLabelKey]?.trim())
      ) {
        labels[rootPath] = project.name;
      }
    }
  }

  const savedOrder = new Set(order.map((p) => normalizePathForComparison(p)));
  const projectOrder: string[] = [];
  for (const item of [...base.projectOrder, ...nativeRootOrder]) {
    if (!savedOrder.has(normalizePathForComparison(item))) continue;
    if (projectOrder.some((p) => normalizePathForComparison(p) === normalizePathForComparison(item))) continue;
    projectOrder.push(item);
  }

  return {
    ...base,
    order,
    labels,
    projectOrder,
  };
}

function isProjectlessThreads(threads: UiThread[]): boolean {
  return threads.some(
    (thread) =>
      !thread.cwd.trim() || isProjectlessChatPath(thread.cwd.trim()),
  );
}

function worktreeLeafKey(cwdRaw: string): string {
  const normalized = normalizePathForComparison(cwdRaw).replace(/\\/g, "/");
  return normalized.includes("/.codex/worktrees/") ||
    normalized.includes("/.git/worktrees/")
    ? "worktree"
    : "";
}

export function mergeGroupsWithProjectRoots(
  groups: UiProjectGroup[],
  rootsState: WorkspaceRootsState | null,
): UiProjectGroup[] {
  const rootsOrder = rootsState?.order ?? [];
  const projectOrder = rootsState?.projectOrder ?? [];
  const labels = rootsState?.labels ?? {};
  if (rootsOrder.length === 0) return groups;

  const allRootPaths: string[] = [];
  const allSeen = new Set<string>();
  for (const root of rootsOrder) {
    const normalized = normalizePathForUi(root).trim();
    const key = normalizePathForComparison(normalized);
    if (!normalized || allSeen.has(key)) continue;
    allSeen.add(key);
    allRootPaths.push(normalized);
  }

  const leafCounts = new Map<string, number>();
  const countLeaf = (p: string) => {
    const leaf = getPathLeafName(p).toLowerCase();
    leafCounts.set(leaf, (leafCounts.get(leaf) ?? 0) + 1);
  };
  for (const root of allRootPaths) countLeaf(root);
  for (const group of groups)
    for (const thread of group.threads) {
      const cwd = thread.cwd?.trim();
      if (cwd) countLeaf(cwd);
    }
  for (const [key, value] of leafCounts) leafCounts.set(key, value);
  const duplicateLeaf = (p: string) =>
    (leafCounts.get(getPathLeafName(p).toLowerCase()) ?? 0) > 1;

  const merged: UiProjectGroup[] = groups.map((group) => ({
    projectName: group.projectName,
    threads: [...group.threads],
  }));

  const findGroupByRoot = (rootPath: string): UiProjectGroup | undefined => {
    const rootKey = normalizePathForComparison(rootPath);
    const leaf = getPathLeafName(rootPath).toLowerCase();
    return (
      merged.find((group) =>
        group.threads.some(
          (t) =>
            t.cwd.trim() &&
            normalizePathForComparison(t.cwd) === rootKey,
        ),
      ) ||
      merged.find((group) =>
        group.threads.some((t) => {
          const cwd = t.cwd.trim();
          return (
            cwd &&
            getPathLeafName(cwd).toLowerCase() === leaf &&
            !duplicateLeaf(cwd) &&
            !worktreeLeafKey(cwd)
          );
        }),
      )
    );
  };

  for (const rootPath of allRootPaths) {
    if (findGroupByRoot(rootPath)) continue;
    const leaf = getPathLeafName(rootPath);
    const name = duplicateLeaf(rootPath) ? rootPath : leaf;
    if (merged.some((group) => group.projectName === name)) continue;
    merged.push({ projectName: name, threads: [] });
  }

  const rankOf = (group: UiProjectGroup): number => {
    if (isProjectlessThreads(group.threads)) return Number.MAX_SAFE_INTEGER;
    for (let i = 0; i < projectOrder.length; i += 1) {
      const candidate = projectOrder[i];
      if (candidate === group.projectName) return i;
      const candidateRoot = allRootPaths.find(
        (r) => normalizePathForComparison(r) === normalizePathForComparison(candidate),
      );
      if (candidateRoot && findGroupByRoot(candidateRoot) === group) return i;
      const label = labels[candidate]?.trim();
      if (
        label &&
        (group.projectName === label ||
          group.projectName.startsWith(label + " "))
      )
        return i;
    }
    for (let i = 0; i < allRootPaths.length; i += 1) {
      if (findGroupByRoot(allRootPaths[i]) === group) return i;
    }
    return allRootPaths.length;
  };

  const rootIndexInMerged = (group: UiProjectGroup): number => {
    for (let i = 0; i < allRootPaths.length; i += 1) {
      if (findGroupByRoot(allRootPaths[i]) === group) return i;
    }
    return allRootPaths.length;
  };

  return merged
    .map((group, index) => ({ group, index, rank: rankOf(group) }))
    .sort((a, b) => {
      if (a.rank !== b.rank) return a.rank - b.rank;
      if (a.rank === allRootPaths.length) {
        const aRoot = rootIndexInMerged(a.group);
        const bRoot = rootIndexInMerged(b.group);
        if (aRoot !== bRoot) return aRoot - bRoot;
      }
      return a.index - b.index;
    })
    .map((entry) => entry.group);
}
