# Zed

Zed reads MCP context servers from `settings.json` under `context_servers`.
OAuth is the default remote entry; a Bearer header is an explicit fallback
that references an environment variable.

## Config file

| Platform | Path |
| --- | --- |
| Linux/macOS | `~/.config/zed/settings.json` (or `$XDG_CONFIG_HOME/zed/settings.json`) |
| Windows | `%APPDATA%\Zed\settings.json` |

Remote OAuth entry (default):

```json
{
  "context_servers": {
    "mcp-aio": {
      "url": "https://your-server.example/mcp?profile=gateway"
    }
  }
}
```

Fallback token variant (only if OAuth cannot be used):

```json
{
  "context_servers": {
    "mcp-aio": {
      "url": "https://your-server.example/mcp?profile=gateway",
      "headers": {
        "Authorization": "Bearer ${AENV_TOKEN}"
      }
    }
  }
}
```

Local `stdio` (no `--oauth`) uses `context_servers.<name>.command` with
`path`, `args` and `env`.

## Generator, setup and doctor

```sh
node agent-env-mcp-server/dist/index.js config zed --oauth
node agent-env-mcp-server/dist/index.js config zed --oauth --token-env AENV_TOKEN
node agent-env-mcp-server/dist/index.js setup --host zed --dry-run --json
node agent-env-mcp-server/dist/index.js setup --host zed --apply --json
node agent-env-mcp-server/dist/index.js doctor --host zed --json
```

`setup` detects Zed from `settings.json` or the `zed` config directory (or an
explicit `--config <path>`), merges `context_servers` while keeping other
servers, top-level keys and comments in the JSON object, makes a 0600 backup
and writes mode 0600. It writes no token value and rejects `--token`,
`--oauth-client-secret`, `--header` and similar secret arguments.
`doctor --host zed` reports the entry, URL and auth kind without printing
header values.

## Host support (2026-12-21)

- Skills availability (read 2026-12-21): project skill folders undocumented; Skills over MCP no; No dated source for project skill folders or Skills over MCP; no skills extension in host-matrix (source: Zed 1.33.0 2026-12-16; host-matrix read 2026-12-21).
- Versions: min 1.31.0, verified 1.33.0 (2026-12-16, MCP timeout notification
  fix). 1.34.0-pre is a prerelease and not verified.
- Extensions: Apps no; Client Credentials no (OAuth uses CIMD with a DCR
  fallback; no `client_credentials` source); EMA no; Skills no; Tasks no;
  Events no.
- Default protocol era: legacy (2025-11-25; measured at v1.31.0).
- Sources: [Zed MCP docs](https://zed.dev/docs/ai/mcp),
  [v1.33.0](https://github.com/zed-industries/zed/releases/tag/v1.33.0) (read 2026-12-21),
  [mcpclients.dev](https://mcpclients.dev/clients/zed/).

Run `doctor --host zed --json` for the same row and advice.
