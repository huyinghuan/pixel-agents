import * as os from 'node:os';
import * as path from 'node:path';

import { updateAgentModel } from '../../agentMessages.js';
import type { AgentStateStore } from '../../agentStateStore.js';
import type { AgentState } from '../../types.js';
import {
  addObservedAgent,
  finishObservedTool,
  finishObservedTurn,
  type LocateSession,
  type ObservedLocation,
  startObservedTool,
  updateObservedCheckout,
} from '../observedSessions.js';

const POLL_MS = 1_000;
const DONE_MS = 30_000;
const STALE_MS = 15 * 60_000;

// The UI uses the host's reading-tool names to pick the reading animation.
// Unknown plugins get a generic label, never an arbitrary string from the DB.
const toolNames = new Map([
  ['read', 'Read'],
  ['glob', 'Glob'],
  ['grep', 'Grep'],
  ['webfetch', 'WebFetch'],
  ['websearch', 'WebSearch'],
  ['write', 'Write'],
  ['edit', 'Edit'],
  ['shell', 'Shell'],
  ['execute', 'Execute'],
  ['apply_patch', 'Apply patch'],
]);

interface Snapshot {
  session: string;
  cwd: string;
  location: ObservedLocation;
  busySince: number;
  tools: Map<string, string>;
  model?: string;
}

/** Extract the model id from OpenCode's JSON `session_v2.model` column (or a plain string). */
export function parseOpenCodeModel(raw: unknown): string | undefined {
  if (typeof raw !== 'string') return undefined;
  const trimmed = raw.trim();
  if (!trimmed) return undefined;
  if (trimmed.startsWith('{')) {
    try {
      const parsed = JSON.parse(trimmed) as { id?: unknown };
      return typeof parsed.id === 'string' && parsed.id.trim() ? parsed.id.trim() : undefined;
    } catch {
      return undefined;
    }
  }
  return trimmed;
}

export function openCodeDatabase(): string {
  const data = process.env.XDG_DATA_HOME || path.join(os.homedir(), '.local', 'share');
  return path.join(data, 'opencode', 'opencode.db');
}

/**
 * OpenCode 2.x marks a new turn with time_busy and ends it with time_idle.
 * A resumed session keeps its previous time_idle. Read only active sessions
 * and project only tool metadata from their current message. No prompts,
 * arguments, results or titles cross the SQLite boundary.
 */
export function readOpenCode(file: string, locate: LocateSession, now: number): Snapshot[] {
  // Lazy so the rest of the CLI and the VS Code extension still run on Node 20.
  const sqlite = process.getBuiltinModule?.('node:sqlite');
  if (!sqlite) throw new Error('OpenCode observation requires Node.js 22.13+');
  const db = new sqlite.DatabaseSync(file, { readOnly: true });
  try {
    db.exec('PRAGMA trusted_schema = OFF; BEGIN');
    const cols = db.prepare('PRAGMA table_info(session_v2)').all() as Array<{ name?: unknown }>;
    const hasModelColumn = cols.some((col) => col.name === 'model');
    const sessions = db
      .prepare(
        hasModelColumn
          ? `
      SELECT id, directory, time_busy, model FROM session_v2
      WHERE time_archived IS NULL AND time_busy > coalesce(time_idle, 0)
        AND time_updated >= ?
    `
          : `
      SELECT id, directory, time_busy, NULL AS model FROM session_v2
      WHERE time_archived IS NULL AND time_busy > coalesce(time_idle, 0)
        AND time_updated >= ?
    `,
      )
      .all(now - STALE_MS);
    const tools = db.prepare(`
      SELECT m.seq, p.ordinal, json_extract(p.data, '$.name') AS name
      FROM session_message m JOIN session_part p
        ON p.session_id = m.session_id AND p.message_id = m.id
      WHERE m.session_id = ? AND m.seq = (
        SELECT max(seq) FROM session_message WHERE session_id = ?
      ) AND m.type = 'assistant' AND p.type = 'tool' AND json_valid(p.data)
        AND json_extract(p.data, '$.state.status') IN ('streaming', 'pending', 'running')
      ORDER BY p.ordinal
    `);
    const found: Snapshot[] = [];
    const locations = new Map<string, ObservedLocation | undefined>();
    for (const { id, directory, time_busy, model } of sessions) {
      if (
        typeof id !== 'string' ||
        !id ||
        typeof time_busy !== 'number' ||
        typeof directory !== 'string' ||
        !path.isAbsolute(directory)
      )
        continue;
      if (!locations.has(directory)) locations.set(directory, locate(directory));
      const location = locations.get(directory);
      if (!location) continue;
      const active = new Map<string, string>();
      for (const { seq, ordinal, name } of tools.all(id, id)) {
        if (typeof seq !== 'number' || typeof ordinal !== 'number') continue;
        active.set(`opencode-${seq}-${ordinal}`, toolNames.get(String(name)) ?? 'Tool');
      }
      found.push({
        session: id,
        cwd: directory,
        location,
        busySince: time_busy,
        tools: active,
        model: parseOpenCodeModel(model),
      });
    }
    return found;
  } finally {
    db.close();
  }
}

interface Tracked {
  id: number;
  busySince: number;
  doneAt?: number;
}

/** One character per session, including parallel runs in the same checkout. */
export class OpenCodeObserver {
  private readonly tracked = new Map<string, Tracked>();
  private timer?: ReturnType<typeof setInterval>;
  private failedAt?: number;

  constructor(
    private readonly store: AgentStateStore,
    private readonly locate: LocateSession,
    private readonly remove: (id: number) => void,
    private readonly file = openCodeDatabase(),
  ) {}

  start(): void {
    if (this.timer) return;
    this.poll();
    this.timer = setInterval(() => this.poll(), POLL_MS);
    this.timer.unref();
  }

  poll(now = Date.now()): void {
    let sessions: Snapshot[];
    try {
      sessions = readOpenCode(this.file, this.locate, now);
      this.failedAt = undefined;
    } catch {
      // Busy, missing or incompatible DB: don't interrupt real work or
      // manufacture a turn completion. Retry, logging once per outage.
      if (this.failedAt === undefined) {
        console.warn(
          '[Pixel Agents] OpenCode unavailable. Check Node 22.13+ and the OpenCode v2 database. Retrying.',
        );
        this.failedAt = now;
      }
      if (now - this.failedAt >= DONE_MS) {
        for (const { id } of this.tracked.values()) this.remove(id);
        this.tracked.clear();
      }
      return;
    }

    const live = new Set<string>();
    for (const snapshot of sessions) {
      const { session, busySince, cwd, location, tools, model } = snapshot;
      live.add(session);
      const prior = this.tracked.get(session);
      let agent = prior && this.store.get(prior.id);
      // Closing a card dismisses the current run, not future --session turns.
      if (prior && !agent && prior.busySince === busySince) continue;
      if (!agent) {
        agent = addObservedAgent(this.store, 'opencode', session, cwd, location);
      } else {
        updateObservedCheckout(this.store, agent, cwd, location);
        if (prior?.busySince !== busySince && agent.turnActive)
          finishObservedTurn(this.store, agent);
      }
      this.tracked.set(session, { id: agent.id, busySince });
      agent.lastDataAt = now;
      if (model) updateAgentModel(this.store, agent.id, agent, model);
      if (!agent.turnActive) this.store.setAgentStatus(agent.id, { active: true });
      this.syncTools(agent, tools);
    }
    for (const [session, state] of this.tracked) {
      if (live.has(session)) continue;
      const agent = this.store.get(state.id);
      if (!agent || (state.doneAt !== undefined && now - state.doneAt >= DONE_MS)) {
        this.tracked.delete(session);
        if (agent) this.remove(state.id);
      } else if (state.doneAt === undefined) {
        state.doneAt = now;
        finishObservedTurn(this.store, agent);
      }
    }
  }

  private syncTools(agent: AgentState, tools: Map<string, string>): void {
    const hadTools = agent.activeToolIds.size > 0;
    for (const [id, name] of agent.activeToolNames) {
      if (tools.get(id) !== name) finishObservedTool(this.store, agent, id);
    }
    // The office keeps a completed tool's label until the tool list clears.
    if (hadTools && !tools.size) this.store.broadcast({ type: 'agentToolsClear', id: agent.id });
    for (const [id, name] of tools) {
      if (agent.activeToolNames.has(id)) continue;
      startObservedTool(this.store, agent, id, name, `OpenCode: ${name}`);
    }
  }

  dispose(): void {
    clearInterval(this.timer);
    this.timer = undefined;
    this.tracked.clear();
  }
}
