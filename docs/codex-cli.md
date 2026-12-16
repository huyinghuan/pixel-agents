# Watch Codex and OpenCode sessions in Pixel Agents

The standalone office and VS Code panel can show Codex sessions that emit
local hooks. With a desktop client connected over SSH, run Pixel Agents and
configure the hook on the remote host that runs Codex. The desktop client
works when its remote agent fires those hooks. A web chat alone supplies no
events. The office's launch button still starts Claude Code.

Pixel Agents only observes these sessions. It cannot type into them, recover
past conversations or report their usage gauges.

## Build the fork

Use the Node version in `.nvmrc` and, in the repository, run:

```sh
npm ci
npm run package
node dist/cli.js
```

For the VS Code panel, run the extension development host (F5) from this
repository after the build, then open the Pixel Agents panel. Either keep the
terminal in a tracked workspace or enable **Settings → Watch All Sessions**.

## Watch OpenCode tasks

On the machine running OpenCode, use Node.js 22.13+ and the standalone
build. For example, to watch a workspace with several repositories, run
the following from this fork after building it.

```sh
node dist/cli.js --port 3100 --no-terminal --watch-root /path/to/workspace --watch-opencode
```

- Keep using `opencode run` and `opencode run --session <id>` as usual,
  including when Codex runs them. No wrapper or OpenCode plugin is required.
  OpenCode and Codex get separate cards. Parallel runs get separate
  characters even when they share a repository and branch.
- By default, the office tracks the start folder and configured Directories.
  `--watch-root` adds a folder for Codex and OpenCode without making it a
  launch directory. Repeat the flag for other workspaces. Tracked folders
  include subdirectories and Git worktrees linked to a repository under them.
  For example, tracking `/work` includes a checkout in
  `~/.codex/worktrees/task/api` linked to `/work/api`. Hover a character to
  see the repository and branch. **Watch All Sessions** also includes
  unrelated projects.
- `--watch-opencode` opts into reading the local OpenCode v2 SQLite schema
  (tested with 2.5.1). The server opens
  `$XDG_DATA_HOME/opencode/opencode.db` or
  `~/.local/share/opencode/opencode.db` read-only. It queries session
  activity and current tool metadata once a second. It does not retrieve
  prompts, tool arguments, outputs, titles or reasoning text. Short tools
  can finish between polls. There is no separate OpenCode approval signal.
- The office picks up work already running at startup. It ignores historical
  idle sessions and busy records with no updates for 15 minutes. Completed
  sessions stay for 30 seconds. Resuming during that time reuses the card.
  Dismissing a card leaves the process running. To stop observing OpenCode,
  restart Pixel Agents without `--watch-opencode`.

For a remote browser, forward the loopback port over SSH (for example,
`ssh -N -L 3100:127.0.0.1:3100 user@host`) and open
`http://127.0.0.1:3100/` on the client. A server bound to a LAN address
also shows directory names, branches and activity to anyone who can reach
its read-only page. Keep the URL containing the token private.

## Register the hook in Codex

Use a recent Codex CLI with lifecycle hooks. Open the user's Codex
`hooks.json` (normally `~/.codex/hooks.json`, or inside `CODEX_HOME` if
overridden). The following is a complete example for a new hooks file.
For an existing file append these entries to its corresponding arrays; do not
replace existing hooks. Replace the example path with the absolute path to
your built `dist/hooks/codex-hook.js`. On Windows, a path such as
`C:/src/pixel-agents/dist/hooks/codex-hook.js` works in the quoted command.
If Node is not on the shell's PATH, use the absolute path to Node.

```json
{
  "hooks": {
    "SessionStart": [
      {
        "hooks": [
          {
            "type": "command",
            "command": "node \"/absolute/path/to/pixel-agents/dist/hooks/codex-hook.js\"",
            "timeout": 2
          }
        ]
      }
    ],
    "UserPromptSubmit": [
      {
        "hooks": [
          {
            "type": "command",
            "command": "node \"/absolute/path/to/pixel-agents/dist/hooks/codex-hook.js\"",
            "timeout": 2
          }
        ]
      }
    ],
    "PreToolUse": [
      {
        "hooks": [
          {
            "type": "command",
            "command": "node \"/absolute/path/to/pixel-agents/dist/hooks/codex-hook.js\"",
            "timeout": 2
          }
        ]
      }
    ],
    "PermissionRequest": [
      {
        "hooks": [
          {
            "type": "command",
            "command": "node \"/absolute/path/to/pixel-agents/dist/hooks/codex-hook.js\"",
            "timeout": 2
          }
        ]
      }
    ],
    "PostToolUse": [
      {
        "hooks": [
          {
            "type": "command",
            "command": "node \"/absolute/path/to/pixel-agents/dist/hooks/codex-hook.js\"",
            "timeout": 2
          }
        ]
      }
    ],
    "Stop": [
      {
        "hooks": [
          {
            "type": "command",
            "command": "node \"/absolute/path/to/pixel-agents/dist/hooks/codex-hook.js\"",
            "timeout": 2
          }
        ]
      }
    ],
    "Interrupt": [
      {
        "hooks": [
          {
            "type": "command",
            "command": "node \"/absolute/path/to/pixel-agents/dist/hooks/codex-hook.js\"",
            "timeout": 2
          }
        ]
      }
    ],
    "SessionEnd": [
      {
        "hooks": [
          {
            "type": "command",
            "command": "node \"/absolute/path/to/pixel-agents/dist/hooks/codex-hook.js\"",
            "timeout": 2
          }
        ]
      }
    ]
  }
}
```

In a new Codex CLI session on the host, use `/hooks` to review and trust only this hook.
Submit a prompt in a tracked directory; check that the character becomes active
and then returns to idle. Tool activity and approval waits are based on the
corresponding Codex events. Normal exit removes the character. Abrupt process
exit might not deliver a SessionEnd event; dismiss the character in the office.

The hook sends only session ID, working directory, event name, and optional
tool name and ID to authenticated Pixel Agents servers on localhost. It does
not forward prompts, tool arguments, results, or transcript contents. It
never approves, denies, or changes a Codex action. Remove the added hook
entries to stop tracking.

[OpenAI Codex hooks documentation](https://developers.openai.com/codex/hooks/)
