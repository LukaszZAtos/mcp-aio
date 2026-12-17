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
