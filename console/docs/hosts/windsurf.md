# Devin Desktop (formerly Windsurf)

## OAuth (recommended, no token)

```json
{
  "mcpServers": {
    "mcp-aio": {
      "serverUrl": "https://your-server.example/mcp?profile=gateway"
    }
  }
}
```

Windsurf Cascade (Devin Desktop) reads the Cortex-managed `mcp_config.json` at
`~/.config/devin/mcp_config.json` (`$XDG_CONFIG_HOME/devin/mcp_config.json`
when set; Windows: `%APPDATA%\devin\mcp_config.json`). Project and local
overrides are `.devin/mcp_config.json` and `.devin/mcp_config.local.json`; the
legacy `~/.codeium/windsurf/mcp_config.json` is a separate editor-discovery
import source. Use **Cascade > MCP > Open MCP config file** to confirm the file
your build reads. A remote HTTP server uses `serverUrl` (or `url`) and
`headers`. `setup --host windsurf --scope user --apply` merges the user file,
`--scope project` merges `.devin/mcp_config.json`, and `--config <path>` or
`DEVEN_CONFIG` (legacy `WINDSURF_CONFIG`) overrides the path. The header below
is only the fallback when OAuth cannot be used.

Sources (read 2026-12-20): [Windsurf Cascade MCP docs](https://docs.devin.ai/windsurf/plugins/cascade/mcp)
and [Devin CLI MCP configuration](https://docs.devin.ai/cli/extensibility/mcp/configuration).

## Config (`mcp_config.json`)

```json
{
  "mcpServers": {
    "mcp-aio": {
      "serverUrl": "https://your-server.example/mcp?profile=gateway",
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

Source: <https://docs.devin.ai/windsurf/plugins/cascade/mcp> (read 2026-12-20)

## One-command config

```sh
node agent-env-mcp-server/dist/index.js config windsurf --oauth
node agent-env-mcp-server/dist/index.js config windsurf --oauth --token-env AENV_TOKEN
```

The first form prints the `mcpServers` entry with `serverUrl` set to `https://your-server.example/mcp?profile=gateway` and OAuth. The second adds `Authorization: Bearer ${env:AENV_TOKEN}`. Without `--oauth`, `config windsurf` prints the local `node` command line and `mcpServers` snippet instead; pass the path explicitly when it differs.

## Host support (2026-12-19)

- Skills availability (read 2026-12-21): project skill folders undocumented; Skills over MCP no; No dated source for local project skill folders or Skills over MCP; host-matrix marks Skills not supported (source: Devin Desktop 3.17.16 2026-12-17; host-matrix read 2026-12-21).
- Versions: min 3.16.16, verified 3.17.16 (2026-12-09; local MCP sign-in and
  registry enforcement).
- Name: Windsurf is now Devin Desktop (2026-06-02). Host id `windsurf` is kept
  for existing configs; aliases `devin` and `devin-desktop` are accepted.
- Extensions: Apps no (declared in 3000.11.234, removed in 3000.16.16);
  Client Credentials no (no source for the `client_credentials` grant; docs
  show DCR or a pre-registered `oauthClientId`); EMA no; Skills no; Tasks no;
  Events no.
- Default protocol era: auto (3000.16.16 opens with `server/discover` on
  2026-07-28; a legacy fallback is not documented).
- Config: `~/.config/devin/mcp_config.json` (`$XDG_CONFIG_HOME/devin/mcp_config.json`;
  Windows `%APPDATA%\devin\mcp_config.json`), `.devin/mcp_config.json` or
  `.devin/mcp_config.local.json`, key `mcpServers`; the legacy
  `~/.codeium/windsurf/mcp_config.json` is an editor discovery import source.
  Setup write plan: direct merge (user or project file); `--config <path>` or
  `DEVEN_CONFIG` (`WINDSURF_CONFIG` is still accepted) overrides the path.
- Known limit: the tool list refreshes only with the manual refresh button.
- Devin identity headers (connection note, 2026-12-17): the Devin cloud agent
  (separate from Devin Desktop 3.17.16) lets organization and enterprise
  admins opt in to **Send Devin identity headers** on HTTP and SSE MCP server
  installations. It sends `X-Devin-Session-Id`, `X-Devin-Bot-Id` and
  `X-Devin-Automation-Id` on outgoing MCP requests for gateway logging and
  attribution and is off by default. These headers are client-supplied
  metadata for logging, not authentication; keep OAuth or a Bearer token. No
  setup or config change is needed for our server.
- Checked: 2026-12-19 (per-row `checkedAt`).
- Sources: [Devin Desktop changelog](https://docs.devin.ai/desktop/changelog),
  [Devin release notes](https://docs.devin.ai/release-notes/overview),
  [config file](https://docs.devin.ai/cli/reference/configuration/config-file),
  [Devin CLI MCP config](https://docs.devin.ai/cli/extensibility/mcp/configuration),
  [Cascade MCP docs](https://docs.devin.ai/windsurf/plugins/cascade/mcp),
  [mcpclients.dev](https://mcpclients.dev/clients/windsurf/).

Run `doctor --host windsurf --json` for the same row and advice.
