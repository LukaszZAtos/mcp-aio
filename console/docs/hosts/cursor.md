# Cursor

## OAuth (recommended, no token)

```json
{
  "mcpServers": {
    "mcp-aio": {
      "url": "https://your-server.example/mcp?profile=gateway"
    }
  }
}
```

Save this as `.cursor/mcp.json` and approve the one browser consent screen on
first use (client, redirect URI, scope `mcp:call`, operator passcode and
Approve/Deny). The 401 challenge asks only for `mcp:call`, never `admin`.
`node agent-env-mcp-server/dist/index.js setup --host cursor --apply`
merges this entry without touching other servers. The header below is only the
fallback when OAuth cannot be used.


Cursor reads MCP servers from `.cursor/mcp.json` in a project or
`~/.cursor/mcp.json` for all projects. A remote server uses `url` and
`headers`; there is no `type` field. Cursor interpolates `${env:NAME}` in
`url` and `headers`.

## Config (`.cursor/mcp.json`)

```json
{
  "mcpServers": {
    "mcp-aio": {
      "url": "https://your-server.example/mcp?profile=gateway",
      "headers": {
        "Authorization": "Bearer ${env:AENV_TOKEN}"
      }
    }
  }
}
```

## Steps

1. Create an `aenv_` token with the `mcp:call` scope (the console mints it).
2. Set `AENV_TOKEN` in your shell profile so the Cursor process inherits it:
   `export AENV_TOKEN='aenv_...'`. Restart Cursor after you change the profile.
3. Save the JSON above as `.cursor/mcp.json` in the project, or as
   `~/.cursor/mcp.json` for every project.
4. Open **Customize > MCPs** and turn the `mcp-aio` server on. If the config
   was already open, reload the window.
5. Confirm that `mcp-aio` is connected and lists five tools.

Do not put the token value in the file; keep `${env:AENV_TOKEN}`.

Source: <https://cursor.com/docs/mcp> and
<https://cursor.com/help/customization/mcp>

## One-command config

```sh
node agent-env-mcp-server/dist/index.js config cursor --oauth
node agent-env-mcp-server/dist/index.js config cursor --oauth --token-env AENV_TOKEN
```

The first form prints the `.cursor/mcp.json` remote entry for `https://your-server.example/mcp?profile=gateway` with OAuth; it has `url` and no `type` field. The second adds the header `Authorization: Bearer ${env:AENV_TOKEN}`. Without `--oauth`, `config cursor` prints the local `node` command line and `mcpServers` snippet instead.

## Host support (2026-12-18)

- Skills availability (read 2026-12-21): project skill folders yes; Skills over MCP no; `.agents/skills/`, `.cursor/skills/`; reads `.claude/skills/` for compatibility; no Skills over MCP (source: Cursor skills docs read 2026-12-21; mcpclients.dev 2026-12-14).
- Versions: min 3.33.23, verified 3.33.23.
- Extensions: Apps yes; Client Credentials no; EMA no; Skills no; Tasks no;
  Events no.
- Default protocol era: auto on HTTP (2025-11-25 then 2026-07-28 through
  `server/discover`); stdio stays on 2025-11-25.
- Sources: [Cursor MCP docs](https://cursor.com/docs/mcp),
  [mcpclients.dev](https://mcpclients.dev/clients/cursor/).

Run `doctor --host cursor --json` for the same row and advice.
