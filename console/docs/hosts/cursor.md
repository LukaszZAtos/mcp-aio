# Cursor

## OAuth (recommended, no token)

```json
{
  "mcpServers": {
    "mcp-aio": {
      "url": "https://mcp.zielu.uk/mcp?profile=gateway"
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
      "url": "https://mcp.zielu.uk/mcp?profile=gateway",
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
5. Confirm that `mcp-aio` is connected and lists three tools.

Do not put the token value in the file; keep `${env:AENV_TOKEN}`.

Source: <https://cursor.com/docs/mcp> and
<https://cursor.com/help/customization/mcp>
