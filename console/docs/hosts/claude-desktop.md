# Claude Desktop

Claude Desktop reads MCP servers from `claude_desktop_config.json` under the
`mcpServers` key. OAuth is the default remote entry: only the URL is written,
the host opens the browser consent flow and keeps its session. A Bearer header
is an explicit fallback that references an environment variable, never a
literal token.

## Config file

| Platform | Path |
| --- | --- |
| Linux | `~/.config/Claude/claude_desktop_config.json` (or `$XDG_CONFIG_HOME/Claude/claude_desktop_config.json`) |
| macOS | `~/Library/Application Support/Claude/claude_desktop_config.json` |
| Windows | `%APPDATA%\Claude\claude_desktop_config.json` |

Remote OAuth entry (default):

```json
{
  "mcpServers": {
    "mcp-aio": {
      "type": "http",
      "url": "https://your-server.example/mcp?profile=gateway"
    }
  }
}
```

Fallback token variant (only if OAuth cannot be used):

```json
{
  "mcpServers": {
    "mcp-aio": {
      "type": "http",
      "url": "https://your-server.example/mcp?profile=gateway",
      "headers": {
        "Authorization": "Bearer ${AENV_TOKEN}"
      }
    }
  }
}
```

Put the token in the environment, never in the JSON file.

## Generator, setup and doctor

```sh
node agent-env-mcp-server/dist/index.js config claude-desktop --oauth
node agent-env-mcp-server/dist/index.js config claude-desktop --oauth --token-env AENV_TOKEN
node agent-env-mcp-server/dist/index.js setup --host claude-desktop --dry-run --json
node agent-env-mcp-server/dist/index.js setup --host claude-desktop --apply --json
node agent-env-mcp-server/dist/index.js doctor --host claude-desktop --json
```

`config claude-desktop` without `--oauth` prints a local `stdio` snippet.
`setup` detects Claude Desktop from `claude_desktop_config.json` or the
`Claude` config directory (or an explicit `--config <path>`), merges the JSON
entry while keeping other servers and top-level keys, writes a 0600 backup
and a 0600 file, and never writes a token value. An existing `agent-env`
entry is renamed to `mcp-aio`. `doctor --host claude-desktop` reports the entry
path, stored URL and auth kind without printing header values. `setup` rejects `--token`, `--oauth-client-secret`, `--header` and similar secret arguments.

## Host support (2026-12-21)

- Skills availability (read 2026-12-21): project skill folders undocumented; Skills over MCP partial; Desktop connectors do not deliver Skills over MCP; skills work in Claude Code 2.1.331+ and Claude web/mobile; no local project folder source for the Desktop app (source: Claude changelog 2026-12-18; Claude Desktop docs read 2026-12-21).
- Versions: min 18.35363.2, verified 18.35363.2. Latest release 19.39161.4
  (2026-12-18, bundles Claude Code 2.1.353) was not probed, so 19.39161.4 is
  marked unverified and the verified build stays 18.35363.2.
- Extensions: Apps yes; Client Credentials no; EMA yes (ID-JAG); Skills
  partial (Claude Code 2.1.331+ and web/mobile, not Desktop connectors); Tasks
  yes; Events no.
- Default protocol era: auto (remote connectors try 2026-07-28 first; local
  stdio starts on 2025-11-25).
- Known limits: stale tool list after `list_changed` (#45); connectors do not
  deliver Skills over MCP.
- Sources: [Claude MCP support](https://mcpclients.dev/clients/claude-app/),
  [connector authentication](https://claude.com/docs/connectors/building/authentication),
  [Skills over MCP](https://claude.com/changelog/mcp-servers-now-deliver-skills),
  [Desktop changelog](https://claude.com/docs/cowork/changelog) (read 2026-12-21),
  [issue #45](https://github.com/anthropics/claude-ai-mcp/issues/45).

Run `doctor --host claude-desktop --json` for the same row and advice.
