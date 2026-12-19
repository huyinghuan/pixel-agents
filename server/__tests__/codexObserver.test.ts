import { resolve } from 'node:path';

import { describe, expect, it } from 'vitest';

import { toPersistedAgent } from '../src/agentPersistence.js';
import { AgentStateStore } from '../src/agentStateStore.js';
import { codexEvent } from '../src/providers/hook/codex/events.js';
import { CodexObserver } from '../src/providers/hook/codex/observer.js';

const cwd = resolve('example-project');

describe('Codex observer', () => {
  it('accepts only known events and strips prompt, tool inputs, and transcript location', () => {
    expect(
      codexEvent({
        hook_event_name: 'UserPromptSubmit',
        session_id: 'x',
        cwd,
        prompt: 'secret',
        tool_input: { password: 'secret' },
        transcript_path: 'private',
      }),
    ).toEqual({ hook_event_name: 'UserPromptSubmit', session_id: 'x', cwd });
    expect(codexEvent({ hook_event_name: 'unknown', session_id: 'x', cwd })).toBeUndefined();
    expect(
      codexEvent({ hook_event_name: 'SessionStart', session_id: 'x', cwd: 'relative' }),
    ).toBeUndefined();
  });

  it('updates one character through concurrent tools, permission, and exit without persistence', () => {
    const store = new AgentStateStore();
    const wire: Record<string, unknown>[] = [];
    store.on('broadcast', (event) => wire.push(event));
    const observer = new CodexObserver(
      store,
      (dir) => (dir === cwd ? { directoryName: 'example-project' } : undefined),
      (id) => store.delete(id),
    );
    const send = (name: string, delta: Record<string, unknown> = {}) =>
      observer.handle({ hook_event_name: name, session_id: 'a', cwd, ...delta });
    send('SessionStart', { cwd: resolve('other') });
    expect(store.size).toBe(0);
    send('SessionStart');
    send('UserPromptSubmit');
    send('PreToolUse', { tool_name: 'Bash', tool_use_id: 't1' });
    send('PreToolUse', { tool_name: 'apply_patch', tool_use_id: 't2' });
    send('PermissionRequest');
    const agent = store.get(1)!;
    expect(agent.turnStatus).toBe('waiting for input');
    expect(toPersistedAgent(agent)).toBeNull();
    send('PostToolUse', { tool_use_id: 't1' });
    expect([...agent.activeToolIds]).toEqual(['t2']);
    expect(agent.turnStatus).toBe('active');
    send('Interrupt');
    expect(agent.turnStatus).toBe('done');
    expect(agent.activeToolIds.size).toBe(0);
    expect(wire.some((msg) => msg['type'] === 'agentToolDone' && msg['toolId'] === 't1')).toBe(
      true,
    );
    send('SessionEnd');
    expect(store.size).toBe(0);
    observer.dispose();
  });

  it('can reconnect a live session on a new turn without replaying past records', () => {
    const store = new AgentStateStore();
    const observer = new CodexObserver(
      store,
      () => ({ directoryName: 'example-project' }),
      (id) => store.delete(id),
    );
    observer.handle({ hook_event_name: 'Stop', session_id: 'a', cwd });
    expect(store.size).toBe(0);
    observer.handle({ hook_event_name: 'UserPromptSubmit', session_id: 'a', cwd });
    expect(store.get(1)?.turnStatus).toBe('active');
    observer.dispose();
  });

  it('keeps an active session alive when a single tool runs in an untracked temp workdir', () => {
    const store = new AgentStateStore();
    const observer = new CodexObserver(
      store,
      (dir) => (dir === cwd ? { directoryName: 'example-project' } : undefined),
      (id) => store.delete(id),
    );
    observer.handle({ hook_event_name: 'UserPromptSubmit', session_id: 'a', cwd });
    expect(store.size).toBe(1);
    observer.handle({
      hook_event_name: 'PreToolUse',
      session_id: 'a',
      cwd: resolve('untracked-temp'),
      tool_name: 'Bash',
      tool_use_id: 't1',
    });
    expect(store.size).toBe(1);
    expect(store.get(1)?.turnStatus).toBe('active');
    expect([...store.get(1)!.activeToolIds]).toEqual(['t1']);
    observer.handle({
      hook_event_name: 'PostToolUse',
      session_id: 'a',
      cwd: resolve('untracked-temp'),
      tool_use_id: 't1',
    });
    expect(store.size).toBe(1);
    expect(store.get(1)!.activeToolIds.size).toBe(0);
    // Moving the session itself on a new UserPromptSubmit outside tracked roots still removes it.
    observer.handle({
      hook_event_name: 'UserPromptSubmit',
      session_id: 'a',
      cwd: resolve('untracked-temp'),
    });
    expect(store.size).toBe(0);
    observer.dispose();
  });

  it('reports event.model and falls back to configured model without leaking unknown fields', () => {
    expect(
      codexEvent({
        hook_event_name: 'UserPromptSubmit',
        session_id: 'm1',
        cwd,
        model: 'gpt-6.3-astra',
      }),
    ).toEqual({
      hook_event_name: 'UserPromptSubmit',
      session_id: 'm1',
      cwd,
      model: 'gpt-6.3-astra',
    });

    const store = new AgentStateStore();
    const models: unknown[] = [];
    store.on('broadcast', (m) => {
      if (m['type'] === 'agentModel') models.push(m);
    });
    const observer = new CodexObserver(
      store,
      () => ({ directoryName: 'example-project' }),
      (id) => store.delete(id),
      () => 'gpt-fallback',
    );
    observer.handle({ hook_event_name: 'UserPromptSubmit', session_id: 's1', cwd });
    expect(store.get(1)?.model).toBe('gpt-fallback');
    observer.handle({
      hook_event_name: 'PreToolUse',
      session_id: 's1',
      cwd,
      tool_name: 'Bash',
      tool_use_id: 't1',
      model: 'gpt-6.3-astra',
    });
    expect(store.get(1)?.model).toBe('gpt-6.3-astra');
    expect(models).toEqual([
      { type: 'agentModel', id: 1, model: 'gpt-fallback' },
      { type: 'agentModel', id: 1, model: 'gpt-6.3-astra' },
    ]);
    observer.dispose();
  });
});
