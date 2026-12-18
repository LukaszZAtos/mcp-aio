# Goose

Goose reads remote extensions from `extensions` in
`~/.config/goose/config.yaml` (Windows `%APPDATA%\Block\goose\config\config.yaml`).
There is no `goose mcp add` command.

## OAuth (recommended, no token)

```yaml
extensions:
  mcp-aio:
    type: streamable_http
    uri: "https://mcp.zielu.uk/mcp?profile=gateway"
    enabled: true
    timeout: 300
```

`node agent-env-mcp-server/dist/index.js setup --host goose --apply` merges this
YAML block, keeps other extensions and comments, and writes atomically with a
0600 backup. Goose opens the one browser OAuth consent screen for remote
extensions (client, redirect URI, scope `mcp:call`, operator passcode and
Approve/Deny); the 401 challenge asks only for `mcp:call`, never `admin`.
The fallback token is an environment reference only; never paste a token.

Source: <https://goose-docs.ai/docs/guides/config-files>

## Host support (2026-12-18)

- Versions: min 1.62.0, verified 1.62.0; 1.63.0 (2026-12-10) changes no MCP
  discovery.
- Extensions: Apps partial (Goose Desktop only; the CLI declares no `ui`
  extension); Client Credentials no; EMA no; Skills no (issue #12068); Tasks
  no; Events no.
- Default protocol era: auto. `server/discover` on 2026-07-28 first, then
  `initialize` on 2025-11-25 when the server rejects it.
- Known limit: on a 2026-07-28 connection Goose never opens
  `subscriptions/listen`; only the 2025-11-25 fallback re-lists tools after
  `notifications/tools/list_changed`. Start a new session after a change.
- Sources: [Goose MCP support](https://mcpclients.dev/clients/goose/),
  [1.62.0](https://github.com/aaif-goose/goose/releases/tag/v1.62.0),
  [1.63.0](https://github.com/aaif-goose/goose/releases/tag/v1.63.0),
  [issue #12068](https://github.com/aaif-goose/goose/issues/12068).

Run `doctor --host goose --json` for the same row and advice.
