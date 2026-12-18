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
      "url": "https://mcp.zielu.uk/mcp?profile=gateway"
    }
  }
}
```

Fallback token variant (only if OAuth cannot be used):

```json
{
  "context_servers": {
    "mcp-aio": {
      "url": "https://mcp.zielu.uk/mcp?profile=gateway",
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

## Host support (2026-12-18)

- Versions: min 1.31.0, verified 1.31.0.
- Extensions: Apps no; Client Credentials unknown (Zed OAuth uses CIMD with a
  DCR fallback; no source for the `client_credentials` grant); EMA no (no
  ID-JAG); Skills no; Tasks no; Events no.
- Default protocol era: legacy. Zed sends `initialize` on 2025-11-25
  (2025-06-18 also accepted) and has no `server/discover`.
- Sources: [Zed MCP support](https://mcpclients.dev/clients/zed/),
  [Zed MCP docs](https://zed.dev/docs/ai/mcp),
  [v1.31.0 context_server](https://github.com/zed-industries/zed/tree/v1.31.0/crates/context_server).

Run `doctor --host zed --json` for the same row and advice.
