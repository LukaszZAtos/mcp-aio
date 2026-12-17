# Windsurf

## OAuth (recommended, no token)

```json
{
  "mcpServers": {
    "mcp-aio": {
      "serverUrl": "https://mcp.zielu.uk/mcp?profile=gateway"
    }
  }
}
```

Windsurf's config path is vendor-dependent; pass it explicitly with
`--config <path>` or `WINDSURF_CONFIG` to `setup`, which never guesses it. The
header below is only the fallback when OAuth cannot be used.


Windsurf Cascade reads `mcp_config.json`. On current Windsurf docs the file is
`~/.codeium/mcp_config.json`; newer builds (Devin Desktop) use
`~/.config/devin/mcp_config.json` (Windows: `%APPDATA%\devin\mcp_config.json`).
Use **Cascade > MCP > Open MCP config file** so you edit the file your build
reads. A remote HTTP server uses `serverUrl` (or `url`) and `headers`.

## Config (`mcp_config.json`)

```json
{
  "mcpServers": {
    "mcp-aio": {
      "serverUrl": "https://mcp.zielu.uk/mcp?profile=gateway",
      "headers": {
        "Authorization": "Bearer ${env:AENV_TOKEN}"
      }
    }
  }
}
```

## Steps

1. Create an `aenv_` token with the `mcp:call` scope (the console mints it).
2. Set `AENV_TOKEN` in your shell profile:
   `export AENV_TOKEN='aenv_...'`, then restart Windsurf.
3. Open **Settings > Tools > Windsurf Settings > Add Server** (or **View Raw
   Config** / **Open MCP config file**) and add the entry above under
   `mcpServers`.
4. Save the file and press the **refresh** button in the MCP panel.
5. Open the `mcp-aio` server; it should expose three tools.

Keep `${env:AENV_TOKEN}` in the header. If the variable is unset, Windsurf
substitutes an empty string and the server answers 401.

Source: <https://docs.windsurf.com/plugins/cascade/mcp>
