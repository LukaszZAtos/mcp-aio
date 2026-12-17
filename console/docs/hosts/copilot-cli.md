# GitHub Copilot CLI

Copilot CLI reads `mcpServers` from `.github/mcp.json` in the project (or the
workspace `.mcp.json`) and `~/.copilot/mcp-config.json` (or
`$COPILOT_HOME/mcp-config.json`) for the user. The entry needs a `tools` list.

## OAuth (recommended, no token)

```sh
copilot mcp add --transport http mcp-aio "https://mcp.zielu.uk/mcp?profile=gateway"
```

Approve the one browser consent screen on first use (client, redirect URI,
scope `mcp:call`, operator passcode and Approve/Deny), or run
`/mcp auth mcp-aio`. The 401 challenge asks only for `mcp:call`, never `admin`.
A merged file entry is:

```json
{
  "mcpServers": {
    "mcp-aio": {
      "type": "http",
      "url": "https://mcp.zielu.uk/mcp?profile=gateway",
      "tools": ["*"]
    }
  }
}
```

`node agent-env-mcp-server/dist/index.js setup --host copilot-cli --apply` uses
the documented `copilot mcp add --transport http` command when `copilot` is in
`PATH`. The token fallback uses a header reference (`${env:AENV_TOKEN}`), never
a literal token.

Source: <https://docs.github.com/en/copilot/how-tos/copilot-cli/customize-copilot/add-mcp-servers>
