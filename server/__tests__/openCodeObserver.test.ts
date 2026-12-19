import { existsSync } from 'node:fs';
import { basename, join } from 'node:path';
import type { DatabaseSync } from 'node:sqlite';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { resendAgentActivity } from '../src/agentActivityResend.js';
import { agentCreatedMessage, existingAgentWorktrees } from '../src/agentMessages.js';
import { toPersistedAgent } from '../src/agentPersistence.js';
import { AgentRuntime } from '../src/agentRuntime.js';
import { AgentStateStore } from '../src/agentStateStore.js';
import { claudeProvider } from '../src/providers/hook/claude/claude.js';
import { observedLocation } from '../src/providers/observedSessions.js';
import { OpenCodeObserver, parseOpenCodeModel } from '../src/providers/opencode/observer.js';
import {
  gitIn,
  linkTo,
  makeRepo,
  removeTempRepos,
  tempDir,
  writeFile,
} from './fixtures/gitRepos.js';

afterEach(() => {
  vi.restoreAllMocks();
  removeTempRepos();
});

describe('observing Codex and OpenCode worktrees', () => {
  it('follows Git registration outside the workspace, even for nested repos and paths', () => {
    const main = makeRepo();
    const workspace = tempDir();
    const repo = join(workspace, 'api');
    gitIn(workspace, 'clone', '--quiet', main, repo);
    const worktree = join(tempDir(), 'parallel', 'api');
    gitIn(repo, 'worktree', 'add', '--quiet', '-b', 'codex/parallel', worktree);
    writeFile(worktree, 'src/foo', 'x');
    const tracked = [{ path: linkTo(workspace) }];
    const location = observedLocation(join(worktree, 'src'), tracked, false);
    expect(location).toEqual({
      directoryName: 'api',
      worktree: { branch: 'codex/parallel', path: worktree, name: 'api' },
    });
    expect(
      observedLocation(worktree, [{ name: 'Backend', path: repo }], false)?.directoryName,
    ).toBe('Backend');
    expect(observedLocation(repo, tracked, false)?.worktree).toBeUndefined();
    expect(observedLocation(worktree, [], true)).toEqual(location);
    expect(observedLocation(worktree, [{ path: main }], false)).toBeUndefined();
    expect(observedLocation(workspace + '-other', tracked, false)).toBeUndefined();
    const forged = tempDir();
    writeFile(forged, '.git', 'gitdir: ' + gitIn(worktree, 'rev-parse', '--absolute-git-dir'));
    expect(observedLocation(forged, tracked, false)).toBeUndefined();

    // Multi-repo worktree container directory (e.g. ~/.codex/worktrees/parallel holding
    // linked worktrees of repos inside a tracked workspace) is attributed to the workspace.
    const container = join(tempDir(), 'parallel');
    const nestedWt = join(container, 'api');
    gitIn(repo, 'worktree', 'add', '--quiet', '-b', 'codex/multi-repo', nestedWt);
    expect(observedLocation(container, tracked, false)).toEqual({
      directoryName: basename(workspace),
      worktree: { branch: 'codex/multi-repo', path: container, name: 'parallel' },
    });
    expect(observedLocation(container, [{ path: main }], false)).toBeUndefined();
  });

  it('updates the same character as a Codex session moves between its linked checkouts', () => {
    const repo = makeRepo();
    const store = new AgentStateStore();
    const runtime = new AgentRuntime(store, claudeProvider, () => [{ path: repo }]);
    try {
      const move = (cwd: string) =>
        runtime.handleHookEvent('codex', {
          hook_event_name: 'UserPromptSubmit',
          session_id: 'moving',
          cwd,
        });
      move(repo);
      const agent = store.get(1)!;
      const changed: unknown[] = [];
      store.on('broadcast', (m) => {
        if (m.type === 'agentWorktreeChanged') changed.push(m);
      });
      for (const branch of ['first', 'second']) {
        const cwd = join(tempDir(), 'api');
        gitIn(repo, 'worktree', 'add', '--quiet', '-b', branch, cwd);
        move(cwd);
        expect(agent.worktree?.branch).toBe(branch);
        expect(store.get(1)).toBe(agent);
      }
      move(repo);
      expect(agent.worktree).toBeUndefined();
      expect(changed).toHaveLength(3);
      expect(store.size).toBe(1);
      move(tempDir());
      expect(store.size).toBe(0);
    } finally {
      runtime.dispose();
    }
  });

  it('routes parallel Codex hooks separately and replays both branch labels without absolute paths', () => {
    const repo = makeRepo();
    const runtimeStore = new AgentStateStore();
    const runtime = new AgentRuntime(runtimeStore, claudeProvider, () => [{ path: repo }]);
    try {
      for (const branch of ['feature-a', 'feature-b']) {
        const cwd = join(tempDir(), 'api');
        gitIn(repo, 'worktree', 'add', '--quiet', '-b', branch, cwd);
        runtime.handleHookEvent('codex', {
          hook_event_name: 'PreToolUse',
          session_id: branch,
          cwd,
        });
      }
      expect(runtimeStore.size).toBe(2);
      expect(existingAgentWorktrees(runtimeStore)).toEqual({
        1: { name: 'api', branch: 'feature-a' },
        2: { name: 'api', branch: 'feature-b' },
      });
      const first = runtimeStore.get(1)!;
      expect(agentCreatedMessage(1, first).worktree).toEqual({ name: 'api', branch: 'feature-a' });
      expect(toPersistedAgent(first)).toBeNull();
    } finally {
      runtime.dispose();
    }
  });
});

const sqlite = process.getBuiltinModule?.('node:sqlite');
describe.skipIf(!sqlite)('OpenCode 2.x local SQLite observation', () => {
  let db: DatabaseSync;
  let file: string;
  let cwd: string;
  let observer: OpenCodeObserver;
  let store: AgentStateStore;
  const now = Date.now();
  function busy(session: string, dir = cwd): void {
    db.prepare('INSERT INTO session_v2 VALUES (?, ?, ?, NULL, NULL, ?)').run(
      session,
      dir,
      now,
      now,
    );
  }

  beforeEach(() => {
    file = join(tempDir(), 'opencode.db');
    cwd = tempDir();
    db = new sqlite!.DatabaseSync(file);
    db.exec(`
      PRAGMA journal_mode = WAL;
      CREATE TABLE session_v2(id TEXT PRIMARY KEY, directory TEXT, time_busy INTEGER,
        time_idle INTEGER, time_archived INTEGER, time_updated INTEGER);
      CREATE TABLE session_message(id TEXT, session_id TEXT, seq INTEGER, type TEXT);
      CREATE TABLE session_part(message_id TEXT, session_id TEXT, ordinal INTEGER, type TEXT, data TEXT);
    `);
    store = new AgentStateStore();
    observer = new OpenCodeObserver(
      store,
      (dir) => observedLocation(dir, [{ path: cwd }], false),
      (id) => store.delete(id),
      file,
    );
  });

  afterEach(() => {
    observer.dispose();
    db.close();
  });

  it('shows only active sessions and current tools, handles parallel runs and --session, and expires completed cards', () => {
    busy('one');
    busy('two');
    busy('outside', tempDir());
    busy('idle');
    busy('stale');
    busy('archived');
    db.exec(`
      UPDATE session_v2 SET time_idle = time_busy + 1 WHERE id = 'idle';
      UPDATE session_v2 SET time_archived = time_busy WHERE id = 'archived';
      UPDATE session_v2 SET time_updated = 0 WHERE id = 'stale';
      INSERT INTO session_message VALUES ('m', 'one', 1, 'assistant'), ('n', 'one', 2, 'assistant');
      INSERT INTO session_part VALUES
        ('m','one',0,'tool','{"name":"shell","state":{"status":"running"}}'),
        ('n','one',0,'reasoning','{"text":"secret"}'),
        ('n','one',1,'tool','{"name":"read","state":{"status":"running","input":"secret"}}'),
        ('n','one',2,'tool','{"name":"edit","state":{"status":"streaming"}}'),
        ('n','one',3,'tool','{"name":"write","state":{"status":"completed","content":"secret"}}');
    `);
    const wire: Record<string, unknown>[] = [];
    store.on('broadcast', (m) => wire.push(m));
    observer.poll(now);
    expect(store.size).toBe(2);
    const agent = [...store.values()].find((a) => a.sessionId === 'opencode:one')!;
    expect(agent.nickname).toBe('OpenCode');
    expect(agent.turnStatus).toBe('active');
    expect([...agent.activeToolNames.values()]).toEqual(['Read', 'Edit']);
    expect(toPersistedAgent(agent)).toBeNull();
    const count = wire.length;
    observer.poll(now + 1000);
    expect(wire.length).toBe(count);
    resendAgentActivity((m) => wire.push(m), store);
    expect(wire.at(-1)).toMatchObject({ type: 'agentStatus', status: 'active' });
    expect(JSON.stringify(wire)).not.toContain('secret');
    db.exec("UPDATE session_part SET data='{}' WHERE ordinal = 1");
    observer.poll(now + 2000);
    expect([...agent.activeToolNames.values()]).toEqual(['Edit']);
    expect(wire.at(-1)?.type).toBe('agentToolDone');
    db.exec('UPDATE session_v2 SET time_idle = time_busy + 1');
    observer.poll(now + 3000);
    expect(agent.turnStatus).toBe('done');
    expect(agent.activeToolIds.size).toBe(0);
    db.exec("UPDATE session_v2 SET time_busy = time_idle + 1 WHERE id = 'one'");
    observer.poll(now + 4000);
    expect(store.get(agent.id)).toBe(agent);
    expect(agent.turnStatus).toBe('active');
    observer.poll(now + 34000);
    expect(store.size).toBe(1);
    db.exec("UPDATE session_v2 SET time_idle = time_busy + 1 WHERE id = 'one'");
    observer.poll(now + 35000);
    observer.poll(now + 66000);
    expect(store.size).toBe(0);
  });

  it('keeps a dismissed task hidden until a new turn', () => {
    busy('one');
    observer.poll(now);
    store.delete(1);
    observer.poll(now + 1000);
    expect(store.size).toBe(0);
    db.exec('UPDATE session_v2 SET time_busy = time_busy + 10');
    observer.poll(now + 2000);
    expect(store.get(2)?.turnStatus).toBe('active');
  });

  it('survives an unavailable or incompatible database without creating it or reporting false success', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const missing = join(tempDir(), 'missing.db');
    const absent = new OpenCodeObserver(
      store,
      () => undefined,
      () => {},
      missing,
    );
    absent.poll(now);
    absent.poll(now + 1000);
    expect(warn).toHaveBeenCalledTimes(1);
    expect(existsSync(missing)).toBe(false);
    busy('one');
    observer.poll(now);
    db.exec('ALTER TABLE session_v2 RENAME TO unsupported');
    observer.poll(now + 1000);
    expect(store.get(1)?.turnStatus).toBe('active');
    db.exec('ALTER TABLE unsupported RENAME TO session_v2');
    observer.poll(now + 2000);
    expect(store.size).toBe(1);
  });

  it('extracts and broadcasts the session model when the model column exists', () => {
    expect(
      parseOpenCodeModel(JSON.stringify({ id: 'deepseek-v4.1-flash', providerID: 'opencode-go' })),
    ).toBe('deepseek-v4.1-flash');
    expect(parseOpenCodeModel('gpt-5')).toBe('gpt-5');
    expect(parseOpenCodeModel('{bad')).toBeUndefined();

    db.exec('ALTER TABLE session_v2 ADD COLUMN model TEXT');
    db.prepare('INSERT INTO session_v2 VALUES (?, ?, ?, NULL, NULL, ?, ?)').run(
      'with-model',
      cwd,
      now,
      now,
      JSON.stringify({ id: 'deepseek-v4.1-flash', providerID: 'opencode-go' }),
    );
    const models: unknown[] = [];
    store.on('broadcast', (m) => {
      if (m['type'] === 'agentModel') models.push(m);
    });
    observer.poll(now);
    expect(store.get(1)?.model).toBe('deepseek-v4.1-flash');
    expect(models).toEqual([{ type: 'agentModel', id: 1, model: 'deepseek-v4.1-flash' }]);
  });
});
