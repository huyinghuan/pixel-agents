import * as fs from 'node:fs';
import * as path from 'node:path';

import { agentWorktreeChangedMessage } from '../agentMessages.js';
import { createAgentState } from '../agentState.js';
import type { AgentStateStore } from '../agentStateStore.js';
import { directoryNameFor } from '../hostDirectory.js';
import { assignPaletteIfNeeded } from '../paletteAssigner.js';
import { realPath, realPathKey, toPathKey } from '../pathKey.js';
import type { AgentState } from '../types.js';
import { branchAt, isRepo, mainCheckoutOf } from '../worktreeGit.js';

export type ObservedLocation = Pick<AgentState, 'directoryName' | 'worktree'>;
export type LocateSession = (cwd: string) => ObservedLocation | undefined;

function contains(root: string, folder: string): boolean {
  const rel = path.relative(root, folder);
  return rel !== '..' && !rel.startsWith(`..${path.sep}`) && !path.isAbsolute(rel);
}

const MAX_WORKSPACE_WORKTREE_CHILDREN = 32;

/**
 * When Codex operates in a multi-repo worktree container directory (e.g.
 * `~/.codex/worktrees/feature/` holding linked worktrees of several repos from
 * a tracked workspace), the container itself has no `.git`, so upward search
 * misses it. Inspect direct child directories for a verified linked worktree
 * whose main checkout lies under a tracked root.
 */
function childWorktreeLocation(
  folder: string,
  roots: readonly { path: string; name?: string }[],
  watchAll: boolean,
): ObservedLocation | undefined {
  let entries: fs.Dirent[];
  try {
    entries = fs.readdirSync(folder, { withFileTypes: true });
  } catch {
    return;
  }
  let checked = 0;
  for (const entry of entries) {
    if (!entry.isDirectory() || entry.name.startsWith('.')) continue;
    if (++checked > MAX_WORKSPACE_WORKTREE_CHILDREN) break;
    const child = path.join(folder, entry.name);
    if (!isRepo(child)) continue;
    const childMain = mainCheckoutOf(child);
    if (!childMain) continue;
    if (!watchAll && !roots.some((d) => contains(d.path, childMain))) continue;
    const workspace = path.dirname(childMain);
    const named =
      roots.find((d) => d.path === toPathKey(workspace)) ??
      roots.find((d) => contains(d.path, childMain));
    return {
      directoryName: named?.name ?? directoryNameFor(workspace),
      worktree: {
        name: path.basename(folder),
        branch: branchAt(child) ?? path.basename(folder),
        path: folder,
      },
    };
  }
  return;
}

/**
 * Codex can run in a workspace containing several repos, with its helpers
 * in linked checkouts elsewhere. Use the nearest checkout for the label,
 * and accept either side of a verified Git link for directory matching.
 * This is display metadata only: never register or manage the worktree.
 */
export function observedLocation(
  cwd: string,
  directories: readonly { path: string; name?: string }[],
  watchAll: boolean,
): ObservedLocation | undefined {
  const folder = realPath(cwd);
  let root = folder;
  while (!isRepo(root)) {
    const parent = path.dirname(root);
    if (parent === root) {
      root = folder;
      break;
    }
    root = parent;
  }
  const main = mainCheckoutOf(root);
  const project = main ?? root;
  const roots = directories.map((d) => ({ path: realPathKey(d.path), name: d.name }));
  if (
    !watchAll &&
    !roots.some((d) => contains(d.path, folder) || (main && contains(d.path, main)))
  ) {
    return childWorktreeLocation(folder, roots, watchAll);
  }
  if (!main && !isRepo(root)) {
    const nested = childWorktreeLocation(folder, roots, watchAll);
    if (nested) return nested;
  }
  const named =
    roots.find((d) => d.path === toPathKey(folder)) ??
    roots.find((d) => d.path === toPathKey(project));
  return {
    directoryName: named?.name ?? directoryNameFor(project),
    worktree: main
      ? { name: path.basename(root), branch: branchAt(root) ?? path.basename(root), path: root }
      : undefined,
  };
}

/** No transcript, terminal or saved seat owner. IDs are scoped to the provider. */
export function addObservedAgent(
  store: AgentStateStore,
  providerId: 'codex' | 'opencode',
  sessionId: string,
  cwd: string,
  location: ObservedLocation,
): AgentState {
  const id = store.nextAgentId.current++;
  const agent = createAgentState({
    id,
    providerId,
    sessionId: `${providerId}:${sessionId}`,
    nickname: providerId === 'codex' ? 'Codex' : 'OpenCode',
    jsonlFile: '',
    projectDir: cwd,
    cwd,
    ...location,
    isExternal: true,
    hooksOnly: true,
    hookDelivered: providerId === 'codex',
    lastDataAt: Date.now(),
  });
  assignPaletteIfNeeded(agent, store);
  store.set(id, agent);
  return agent;
}

/**
 * A resumed session may move between checkouts. Keep its card and seat.
 * Only the display marker changes, never the Git registration.
 */
export function updateObservedCheckout(
  store: AgentStateStore,
  agent: AgentState,
  cwd: string,
  location: ObservedLocation,
): void {
  agent.cwd = cwd;
  agent.projectDir = cwd;
  const next = location.worktree;
  if (agent.worktree?.path === next?.path && agent.worktree?.branch === next?.branch) return;
  agent.worktree = next;
  store.broadcast({ ...agentWorktreeChangedMessage(agent.id, agent) });
}

export function startObservedTool(
  store: AgentStateStore,
  agent: AgentState,
  toolId: string,
  toolName: string,
  status: string,
): void {
  agent.activeToolIds.add(toolId);
  agent.activeToolStatuses.set(toolId, status);
  agent.activeToolNames.set(toolId, toolName);
  store.broadcast({ type: 'agentToolStart', id: agent.id, toolId, status, toolName });
}

export function finishObservedTool(
  store: AgentStateStore,
  agent: AgentState,
  toolId: string,
): void {
  if (!agent.activeToolIds.delete(toolId)) return;
  agent.activeToolStatuses.delete(toolId);
  agent.activeToolNames.delete(toolId);
  store.broadcast({ type: 'agentToolDone', id: agent.id, toolId });
}

export function finishObservedTurn(store: AgentStateStore, agent: AgentState): void {
  agent.activeToolIds.clear();
  agent.activeToolStatuses.clear();
  agent.activeToolNames.clear();
  store.broadcast({ type: 'agentToolsClear', id: agent.id });
  store.setAgentStatus(agent.id, { active: false, awaitingInput: false });
}
