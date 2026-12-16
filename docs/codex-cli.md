# Watch Codex CLI sessions in Pixel Agents

This fork can display interactive **Codex CLI** sessions as characters in both
the standalone office and the VS Code panel. It watches new hook events; it
does not read past chats or control Codex terminals. Run Codex yourself in a
terminal on the same machine as the Pixel Agents host (in Remote SSH this
usually means the remote machine). The office's launch button still starts
Claude Code. ChatGPT web chats, the Codex desktop app, the Codex IDE extension,
conversation history, and usage gauges are not part of this integration.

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

In a new Codex CLI session, use `/hooks` to review and trust only this hook.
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
