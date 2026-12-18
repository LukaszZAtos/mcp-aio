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
      "url": "https://mcp.zielu.uk/mcp?profile=gateway"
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
      "url": "https://mcp.zielu.uk/mcp?profile=gateway",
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

## Host support (2026-12-18)

- Versions: min 18.35363.2, verified 18.35363.2 (19.39161.1 is the latest
  release, 2026-12-17, not probed).
- Extensions: Apps yes; Client Credentials no (no machine-to-machine grant for
  connectors); EMA (ID-JAG) yes; Skills partial (Desktop connectors do not
  deliver Skills over MCP; the Desktop Code tab with Claude Code 2.1.331+
  does); Tasks yes; Events no.
- Default protocol era: auto. Remote connectors try `server/discover` on
  2026-07-28 and fall back to 2025-11-25; local stdio servers start on
  2025-11-25.
- Known limits: the app keeps a stale cached tool list after
  `notifications/tools/list_changed`
  ([claude-ai-mcp#45](https://github.com/anthropics/claude-ai-mcp/issues/45));
  reconnect or restart after a catalog or bridge change.
- Sources: [Claude app MCP support](https://mcpclients.dev/clients/claude-app/),
  [connector authentication](https://claude.com/docs/connectors/building/authentication),
  [Enterprise Managed Auth](https://claude.com/docs/connectors/building/enterprise-managed-auth),
  [Desktop changelog](https://claude.com/docs/cowork/changelog),
  [Skills over MCP](https://claude.com/changelog/mcp-servers-now-deliver-skills).

Run `doctor --host claude-desktop --json` for the same row and advice.

