# Google Antigravity

Google Antigravity App 2.39.0 (2026-12-08) and CLI 1.6.1 (2026-12-18) send
`server/discover` on 2026-07-28 with a legacy fallback. Config is
`mcp_config.json`, shared at `~/.gemini/config/mcp_config.json` across the
App, IDE and CLI. MCP Apps renders in the App (2.34.0+); the CLI runs the same
tools as plain text.

## Config (`~/.gemini/config/mcp_config.json`)

```json
{
  "mcpServers": {
    "mcp-aio": {
      "serverUrl": "https://your-server.example/mcp?profile=gateway"
    }
  }
}
```

Fallback Bearer header (only on explicit request, never a literal token):

```json
{
  "mcpServers": {
    "mcp-aio": {
      "serverUrl": "https://your-server.example/mcp?profile=gateway",
      "headers": {
        "Authorization": "Bearer ${AENV_TOKEN}"
      }
    }
  }
}
```

## Steps

1. Run `node agent-env-mcp-server/dist/index.js setup --host antigravity
   --dry-run --json` to see the plan, then `--apply` to merge the entry into
   `~/.gemini/config/mcp_config.json`. `--config <path>` or `ANTIGRAVITY_CONFIG`
   overrides the path.
2. Auth uses OAuth with CIMD
   (`https://antigravity.google/oauth/client-metadata.json`) or a manual
   `oauth.clientId`/`oauth.clientSecret`; the Bearer header is a fallback.
3. Keep the `gateway` profile. MCP Apps, Tasks, Events, Skills over MCP and the
   Client Credentials extension are not available in the CLI.

## One-command config

```sh
node agent-env-mcp-server/dist/index.js config antigravity --oauth
node agent-env-mcp-server/dist/index.js config antigravity --oauth --token-env AENV_TOKEN
```

The first form prints the `mcp_config.json` `mcpServers` entry with `serverUrl` set to `https://your-server.example/mcp?profile=gateway` and OAuth. The second adds `Authorization: Bearer ${AENV_TOKEN}`, an environment reference only. Without `--oauth`, `config antigravity` prints the local `node` command line and `mcpServers` snippet instead.

## Host support (2026-12-21)

- Skills availability (read 2026-12-21): project skill folders undocumented; Skills over MCP no; No dated source for project skill folders or Skills over MCP; host-matrix marks Skills not supported (source: Antigravity App 2.39.0 / CLI 1.6.1 2026-12-18; host-matrix read 2026-12-21).
- Versions: min App 2.34.0 / CLI 1.5.26, verified App 2.39.0 / CLI 1.6.1.
  CLI 1.6.1 (2026-12-18) adds Agent Plugins 1.1, validates local plugin and
  MCP OAuth URLs before opening a browser, and adds HTTP/2 keepalive and
  bounded Streamable HTTP session teardown; no capability change.
- Extensions: Apps partial (App yes, CLI no); Client Credentials no; EMA no;
  Skills no; Tasks no; Events no.
- Default protocol era: auto.
- Sources: [Antigravity MCP docs](https://antigravity.google/docs/mcp),
  [CLI 1.5.29](https://github.com/google-antigravity/antigravity-cli/releases/tag/1.5.29),
  [CLI 1.6.1](https://github.com/google-antigravity/antigravity-cli/releases/tag/1.6.1) (read 2026-12-21),
  [mcpclients.dev](https://mcpclients.dev/clients/antigravity/).
