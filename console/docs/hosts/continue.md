# Continue

Continue reads MCP servers from `~/.continue/config.json` under `mcpServers`.
OAuth is the default remote entry; a Bearer header is an explicit fallback
that references an environment variable.

## Config file

Path: `~/.continue/config.json` (pass `--config <path>` for another file or a
different Continue profile).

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
node agent-env-mcp-server/dist/index.js config continue --oauth
node agent-env-mcp-server/dist/index.js config continue --oauth --token-env AENV_TOKEN
node agent-env-mcp-server/dist/index.js setup --host continue --dry-run --json
node agent-env-mcp-server/dist/index.js setup --host continue --apply --json
node agent-env-mcp-server/dist/index.js doctor --host continue --json
```

`config continue` without `--oauth` prints a local `stdio` snippet. `setup`
detects Continue from `~/.continue/config.json` or the `~/.continue` directory
(or an explicit `--config <path>`), merges `mcpServers` while keeping other
servers and top-level keys, makes a 0600 backup and writes mode 0600. It
writes no token value and rejects `--token`, `--oauth-client-secret`,
`--header` and similar secret arguments. `doctor --host continue` reports the
entry, URL and auth kind without printing header values.

## Host support (2026-12-18)

- Skills availability (read 2026-12-21): project skill folders undocumented; Skills over MCP no; Repository read-only since 2026-12-14; no dated source for project skill folders or Skills over MCP (source: Continue 2.0.0; mcpclients.dev 2026-12-14; host-matrix read 2026-12-21).
- Versions: min 2.0.0, verified 2.0.0 (final release; repository read-only and
  no longer maintained since 2026-12-14).
- Extensions: Apps partial (the IDE renders MCP App UI from
  `_meta.ui.resourceUri` but never declares the `ui` extension); Client
  Credentials no (DCR only); EMA no; Skills no; Tasks no; Events no.
- Default protocol era: legacy (2025-11-25).
- Config: `.continue/mcpServers/*.yaml` (JSON also accepted).
- Known limits: tools are listed only on connect (no `list_changed` handler);
  unmaintained.
- Sources: [Continue MCP docs](https://docs.continue.dev/customize/deep-dives/mcp),
  [MCPService.ts](https://github.com/continuedev/continue/blob/5522c6f44ca0ac3528b37244818fbfa39b5af470/extensions/cli/src/services/MCPService.ts),
  [mcpclients.dev](https://mcpclients.dev/clients/continue/).

Run `doctor --host continue --json` for the same row and advice.
