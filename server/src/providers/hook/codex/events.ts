import * as path from 'node:path';

const events = [
  'SessionStart',
  'UserPromptSubmit',
  'PreToolUse',
  'PermissionRequest',
  'PostToolUse',
  'Stop',
  'Interrupt',
  'SessionEnd',
] as const;

type EventName = (typeof events)[number];
export interface CodexEvent {
  hook_event_name: EventName;
  session_id: string;
  cwd: string;
  tool_name?: string;
  tool_use_id?: string;
  model?: string;
}

function boundedText(value: unknown, max: number): string | undefined {
  return typeof value === 'string' &&
    value.length > 0 &&
    value.length <= max &&
    !/[\x00-\x1f\x7f]/.test(value)
    ? value
    : undefined;
}

/** Keep only lifecycle metadata. Never forward prompt, inputs, outputs or transcript paths. */
export function codexEvent(value: unknown): CodexEvent | undefined {
  if (typeof value !== 'object' || value === null) return;
  const raw = value as Record<string, unknown>;
  const name = raw['hook_event_name'] as EventName;
  const sid = boundedText(raw['session_id'], 128);
  const cwd = boundedText(raw['cwd'], 4096);
  if (!events.includes(name) || !sid || !cwd || !path.isAbsolute(cwd)) return;
  const event: CodexEvent = {
    hook_event_name: name,
    session_id: sid,
    cwd,
    tool_name: boundedText(raw['tool_name'], 128),
    tool_use_id: boundedText(raw['tool_use_id'], 128),
  };
  const model = boundedText(raw['model'], 128);
  if (model) event.model = model;
  return event;
}
