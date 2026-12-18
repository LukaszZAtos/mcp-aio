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
5. Open the `mcp-aio` server; it should expose five tools.

Keep `${env:AENV_TOKEN}` in the header. If the variable is unset, Windsurf
substitutes an empty string and the server answers 401.

Source: <https://docs.windsurf.com/plugins/cascade/mcp>

## Host support (2026-12-18)

- Versions: min 3.16.16, verified 3.16.16 (Desktop 3.16.16 / Devin CLI
  3000.16.16, shipped 2026-12-03).
- Extensions: Apps no (declared in 3000.11.234, removed in 3000.16.16); Client
  Credentials unknown (no source: docs show dynamic registration or a
  pre-registered `oauthClientId` only; no `client_credentials` grant); EMA no;
  Skills no; Tasks no; Events no.
- Default protocol era: auto. Windsurf 3000.16.16 opens with `server/discover`
  on 2026-07-28; Desktop 3.10.67 added 2026-07-28 support, and a legacy
  fallback is not documented.
- Known limit: the tool list refreshes only with the manual refresh button;
  `notifications/tools/list_changed` is not documented.
- Sources: [Windsurf MCP support](https://mcpclients.dev/clients/windsurf/),
  [Cascade MCP docs](https://docs.devin.ai/windsurf/plugins/cascade/mcp).

Run `doctor --host windsurf --json` for the same row and advice.
