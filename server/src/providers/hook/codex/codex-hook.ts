import { HOOK_API_PREFIX } from '../../../constants.js';
import { liveServers, postToServer } from '../claude/hooks/serverRegistry.js';
import { codexEvent } from './events.js';

async function main(): Promise<void> {
  let input = '';
  process.stdin.setEncoding('utf8');
  for await (const chunk of process.stdin) {
    input += chunk;
    if (input.length > 1024 * 1024) return;
  }
  const event = codexEvent(JSON.parse(input));
  if (!event) return;
  const debug = () => {};
  const servers = liveServers(debug, 'codex');
  if (!servers) return;
  const body = JSON.stringify(event);
  await Promise.all(
    servers.map((server) =>
      postToServer(server, {
        path: `${HOOK_API_PREFIX}/codex`,
        body,
        label: 'codex',
        debug,
        timeoutMs: 500,
      }),
    ),
  );
}

// Observation only: never return a hook decision or block Codex on delivery errors.
void main()
  .catch(() => {})
  .finally(() => process.exit(0));
