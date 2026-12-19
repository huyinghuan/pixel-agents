import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';

import { updateAgentModel } from '../../../agentMessages.js';
import type { AgentStateStore } from '../../../agentStateStore.js';
import {
  addObservedAgent,
  finishObservedTool,
  finishObservedTurn,
  type LocateSession,
  startObservedTool,
  updateObservedCheckout,
} from '../../observedSessions.js';
import { codexEvent } from './events.js';

/** Read the top-level `model = "..."` setting from Codex CLI config, if present. */
export function readCodexConfiguredModel(
  configPath = path.join(os.homedir(), '.codex', 'config.toml'),
): string | undefined {
  let content: string;
  try {
    content = fs.readFileSync(configPath, 'utf8');
  } catch {
    return undefined;
  }
  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (line.startsWith('[')) break; // Stop at the first TOML section header
    const match = /^model\s*=\s*"([^"]+)"/.exec(line);
    if (match?.[1]) return match[1].trim();
  }
  return undefined;
}

/** Hook-only, externally launched Codex sessions. No transcript reads or terminal control. */
export class CodexObserver {
  private readonly ids = new Map<string, number>();

  constructor(
    private readonly store: AgentStateStore,
    private readonly locate: LocateSession,
    private readonly remove: (id: number) => void,
    private readonly readConfiguredModel: () => string | undefined = readCodexConfiguredModel,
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
    const knownId = this.ids.get(event.session_id);
    if (event.hook_event_name === 'SessionEnd') {
      if (knownId !== undefined) this.remove(knownId);
      return;
    }
    let agent = knownId === undefined ? undefined : this.store.get(knownId);
    if (!agent) {
      // Do not resurrect an inactive session from an isolated post/stop event.
      if (['PostToolUse', 'Stop', 'Interrupt'].includes(event.hook_event_name)) return;
      const location = this.locate(event.cwd);
      if (!location) return;
      agent = addObservedAgent(this.store, 'codex', event.session_id, event.cwd, location);
      this.ids.set(event.session_id, agent.id);
      if (event.hook_event_name === 'SessionStart') {
        this.store.setAgentStatus(agent.id, { active: false, awaitingInput: false });
      }
    } else if (event.cwd !== agent.cwd || event.hook_event_name === 'UserPromptSubmit') {
      const location = this.locate(event.cwd);
      if (!location) {
        // Only drop an existing session when a new session/turn explicitly moved
        // outside tracked workspaces; a single tool call using a temp workdir
        // (e.g. /tmp or a helper folder) should not kill an active agent.
        if (
          event.hook_event_name === 'UserPromptSubmit' ||
          event.hook_event_name === 'SessionStart'
        ) {
          this.remove(agent.id);
          return;
        }
      } else {
        updateObservedCheckout(this.store, agent, event.cwd, location);
      }
    }
    const id = agent.id;
    agent.lastDataAt = Date.now();
    if (event.model) {
      updateAgentModel(this.store, id, agent, event.model);
    } else if (!agent.model) {
      updateAgentModel(this.store, id, agent, this.readConfiguredModel());
    }
    switch (event.hook_event_name) {
      case 'UserPromptSubmit':
        this.store.setAgentStatus(id, { active: true });
        break;
      case 'PreToolUse': {
        const toolId = event.tool_use_id ?? 'current';
        const toolName = event.tool_name ?? 'Tool';
        startObservedTool(this.store, agent, toolId, toolName, `Codex: ${toolName}`);
        this.store.setAgentStatus(id, { active: true });
        break;
      }
      case 'PostToolUse': {
        const toolId = event.tool_use_id ?? 'current';
        finishObservedTool(this.store, agent, toolId);
        if (agent.awaitingAnswer) this.store.setAgentStatus(id, { active: true });
        break;
      }
      case 'PermissionRequest':
        this.store.setAgentStatus(id, { active: false, awaitingInput: true });
        break;
      case 'Stop':
      case 'Interrupt':
        finishObservedTurn(this.store, agent);
        break;
    }
  }

  dispose(): void {
    this.store.off('agentRemoved', this.onRemoved);
    this.ids.clear();
  }
}
