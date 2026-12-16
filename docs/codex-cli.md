# Watch Codex and OpenCode sessions in Pixel Agents

[中文使用指南](codex-cli.zh-CN.md) · [Remote browser](#connect-from-another-computer) · [Codex hook configuration](#register-the-hook-in-codex) · [Troubleshooting](#troubleshooting)

Run Pixel Agents under the same account on the machine that runs your agents.
For a Windows desktop connected to a Mac over SSH, the Mac is the host. The
Windows browser displays the office. A remote Codex session appears when the
agent on the host sends hooks. A web chat alone supplies no events.

| Session                                         | Where you can see it               | How it appears                                                                                                           |
| ----------------------------------------------- | ---------------------------------- | ------------------------------------------------------------------------------------------------------------------------ |
| Codex CLI or a remote Codex session with hooks  | Standalone office or VS Code panel | Register the [Codex hook](#register-the-hook-in-codex) once. The next matching event brings the session into the office. |
| OpenCode v2, including tasks delegated by Codex | Standalone office                  | Start the office with `--watch-opencode`. The first scan includes work already running.                                  |

The office shows a separate character for each session. Continue to issue
commands and approve actions in the original client. The office's launch
button starts Claude Code. It cannot start, control or resume Codex or
OpenCode sessions, or show their past messages or usage gauges.

## Build the fork

Use the Node.js version in [`.nvmrc`](../.nvmrc), at least 22.13 for OpenCode.
Run these commands in this checkout on the host.

```sh
npm ci
npm run package
```

For the standalone office, choose a launch command below. For the VS Code
panel, press F5 in this checkout after building and open **Pixel Agents** in
the Extension Development Host. Configure the hook where the extension runs.

## Watch OpenCode tasks

Start the built CLI from the repository. Replace `/work` with the parent
folder of the projects you want to observe.

```sh
node dist/cli.js --port 3100 --no-terminal --watch-root /work --watch-opencode
```

Open [the office](http://127.0.0.1:3100/) on the host or use a
[remote browser](#connect-from-another-computer). For Codex alone, omit
`--watch-opencode`. For OpenCode alone, skip the Codex hook.

In a second terminal, run OpenCode in the target repository or worktree.
Codex can use the same commands when it delegates work. These commands
start a real task and list recent sessions for this project.

```sh
cd /work/api
opencode run "Read the README and summarize how to run the tests. Do not edit files."
opencode session list -n 5
```

To continue the task, replace `SESSION_ID` with the matching OpenCode ID
from that list. The card number in the office is a separate identifier.

```sh
opencode run --session SESSION_ID "List the test prerequisites. Do not edit files."
```

OpenCode needs no extra hook or wrapper. The observer opens
`$XDG_DATA_HOME/opencode/opencode.db` or `~/.local/share/opencode/opencode.db`
read-only. It uses the OpenCode v2 schema tested with 2.5.1. It queries
session activity and current tool metadata every second. Prompts, arguments,
outputs, titles and reasoning text stay out of the results. A short tool
call can finish between polls. There is no separate OpenCode approval signal.

## Connect from another computer

Choose one method. For **SSH forwarding**, keep the default loopback
binding from the launch command above. Run this on the client, replacing
`user@host` with your SSH destination. Leave the terminal open.

```powershell
ssh -N -L 13100:127.0.0.1:3100 user@host
```

Open [the forwarded office](http://127.0.0.1:13100/) on the client.
The SSH connection in a desktop app may not forward browser traffic.

For **direct access on a trusted LAN**, use this alternative launch command
on the host. Stop the previous office on that port first.

```sh
node dist/cli.js --host 0.0.0.0 --port 3100 --no-terminal --watch-root /work --watch-opencode
```

On the client, open `http://HOST_LAN_IP:3100/` using the host's actual
address. Anyone who can reach the port can see the office, including
project names, worktree branches and activity. Keep the URL containing
`?token=` private. Without a token the page is view-only. `--no-terminal`
disables the embedded terminal even for a privileged browser.

## Workspaces and worktrees

By default, the observers check the start folder in standalone, the workspace
folders in VS Code and configured Directories. They include subdirectories.
Each `--watch-root` adds another standalone observation root without adding a
launch directory. Repeat it for separate workspaces. **Settings → General →
Watch All Sessions** also brings in unrelated projects.

For example, tracking `/work` includes a worktree at
`~/.codex/worktrees/task/api` linked to `/work/api`. The observers verify the
Git registration in both directions. They leave the checkout and its branch
under your control. The branch label follows a session as it moves between
tracked worktrees. For a detached HEAD it shows the short commit ID.

## Read the office

Select a card on the right or hover a character. The label shows the activity,
project, agent name and worktree branch when available. Parallel runs have
separate cards even in the same directory. The office does not infer which
Codex session started which OpenCode task.

| What you see                      | What it means                                                                  |
| --------------------------------- | ------------------------------------------------------------------------------ |
| `Working`                         | The session is active with no tool label yet.                                  |
| `OpenCode: Edit` or `Codex: Bash` | A tool was observed.                                                           |
| `Waiting for input`               | Codex reported an approval wait. Respond in the original client.               |
| `Idle` or a checkmark             | The turn is at rest or has ended. This does not indicate whether tests passed. |

To keep labels visible during work, use **Settings → Agents → Labels** in a
privileged office. Turn on **Agent Is Working** and choose **Activity**,
**Directory**, **Name** and **Branch** under **Resting Parts**.

OpenCode tasks stay visible for 30 seconds after completion. Resuming
during that time reuses the card. Archived sessions, historical idle sessions
and busy records with no updates for 15 minutes are excluded. Dismissing
a card leaves the underlying process running. Restart the office without
`--watch-opencode` to stop observation.

## Register the hook in Codex

On the host, use a recent Codex CLI with lifecycle hooks. From the built
repository, print the two paths the hook command needs. Absolute paths are
especially useful when an SSH session has a different `PATH`.

```sh
node -p "process.execPath"
node -p "require('node:path').resolve('dist/hooks/codex-hook.js')"
```

Open the host account’s Codex `hooks.json` (normally `~/.codex/hooks.json`, or inside `CODEX_HOME` if
overridden). The following is a complete example for a new hooks file.
For an existing file, append the entries to the matching event arrays and
preserve all other hooks. Replace the example path with the absolute path to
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

In a new Codex CLI session on the host, use `/hooks` to inspect and trust
the Pixel Agents hook. Submit a prompt in a tracked directory. Check that the
character becomes active, then returns to idle. A normal session exit removes
it. An abrupt exit can omit `SessionEnd`, leaving a card you can dismiss.

The hook sends only session ID, working directory, event name and optional
tool name and ID to authenticated Pixel Agents servers on localhost. It
never forwards prompts, tool arguments, results or transcript contents.
It cannot approve, deny or change an action. Remove the entries you added
to stop tracking. See the [Codex hooks documentation](https://developers.openai.com/codex/hooks/).

## Troubleshooting

| Symptom                            | Check                                                                                                                                                                                         |
| ---------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| The remote page will not open      | On the host, open `http://127.0.0.1:3100/api/health` and check for `"status":"ok"`. Check the tunnel or the LAN binding and host firewall.                                                    |
| Codex is missing after restart     | Confirm the remote account's hook paths and trust in `/hooks`, then submit a new prompt in a watched folder. Previous turns are never replayed.                                               |
| OpenCode is missing                | Check `node --version`, `node dist/cli.js --help`, the `--watch-opencode` flag and the host account's database location. The server logs `OpenCode unavailable` on a failed read and retries. |
| Only the main checkout appears     | Run `git -C /work/api worktree list` on the host. Track the parent of the main repository or the worktree directly. A separate clone needs its own matching root.                             |
| There are characters but no labels | Select a card. Check **Hovered Parts** in **Settings → Agents → Labels** if fields are missing.                                                                                               |
