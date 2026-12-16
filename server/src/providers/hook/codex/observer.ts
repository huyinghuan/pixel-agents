import * as path from 'node:path';

import { createAgentState } from '../../../agentState.js';
import type { AgentStateStore } from '../../../agentStateStore.js';
import { assignPaletteIfNeeded } from '../../../paletteAssigner.js';
import { codexEvent } from './events.js';

/** Hook-only, externally launched Codex sessions. No transcript reads or terminal control. */
export class CodexObserver {
  private readonly ids = new Map<string, number>();

  constructor(
    private readonly store: AgentStateStore,
    private readonly tracks: (cwd: string) => boolean,
    private readonly remove: (id: number) => void,
  ) {
    store.on('agentRemoved', this.onRemoved);
  }

  private readonly onRemoved = (id: number): void => {
    for (const [session, agentId] of this.ids) {
      if (agentId === id) this.ids.delete(session);
    }
  };

  handle(raw: unknown): void {
    const event = codexEvent(raw);
    if (!event) return;
    let id = this.ids.get(event.session_id);
    if (event.hook_event_name === 'SessionEnd') {
      if (id !== undefined) this.remove(id);
      return;
    }
    if (id === undefined) {
      if (!this.tracks(event.cwd)) return;
      // Do not resurrect an inactive session from an isolated post/stop event.
      if (['PostToolUse', 'Stop', 'Interrupt'].includes(event.hook_event_name)) return;
      id = this.store.nextAgentId.current++;
      const agent = createAgentState({
        id,
        jsonlFile: '',
        sessionId: `codex:${event.session_id}`,
        projectDir: event.cwd,
        cwd: event.cwd,
        directoryName: path.basename(event.cwd),
        nickname: 'Codex',
        isExternal: true,
        hooksOnly: true,
        hookDelivered: true,
        lastDataAt: Date.now(),
      });
      this.ids.set(event.session_id, id);
      assignPaletteIfNeeded(agent, this.store);
      this.store.set(id, agent);
      this.store.setAgentStatus(id, { active: false, awaitingInput: false });
    }
    const agent = this.store.get(id);
    if (!agent) return;
    agent.lastDataAt = Date.now();
    switch (event.hook_event_name) {
      case 'UserPromptSubmit':
        this.store.setAgentStatus(id, { active: true });
        break;
      case 'PreToolUse': {
        const toolId = event.tool_use_id ?? 'current';
        const toolName = event.tool_name ?? 'Tool';
        const status = `Codex: ${toolName}`;
        agent.activeToolIds.add(toolId);
        agent.activeToolStatuses.set(toolId, status);
        agent.activeToolNames.set(toolId, toolName);
        this.store.broadcast({ type: 'agentToolStart', id, toolId, status, toolName });
        this.store.setAgentStatus(id, { active: true });
        break;
      }
      case 'PostToolUse': {
        const toolId = event.tool_use_id ?? 'current';
        if (agent.activeToolIds.delete(toolId)) {
          agent.activeToolStatuses.delete(toolId);
          agent.activeToolNames.delete(toolId);
          this.store.broadcast({ type: 'agentToolDone', id, toolId });
        }
        if (agent.awaitingAnswer) this.store.setAgentStatus(id, { active: true });
        break;
      }
      case 'PermissionRequest':
        this.store.setAgentStatus(id, { active: false, awaitingInput: true });
        break;
      case 'Stop':
      case 'Interrupt':
        agent.activeToolIds.clear();
        agent.activeToolStatuses.clear();
        agent.activeToolNames.clear();
        this.store.broadcast({ type: 'agentToolsClear', id });
        this.store.setAgentStatus(id, { active: false, awaitingInput: false });
        break;
    }
  }

  dispose(): void {
    this.store.off('agentRemoved', this.onRemoved);
    this.ids.clear();
  }
}
