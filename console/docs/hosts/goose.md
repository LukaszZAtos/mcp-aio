# Goose

Goose reads remote extensions from `extensions` in
`~/.config/goose/config.yaml` (Windows `%APPDATA%\Block\goose\config\config.yaml`).
There is no `goose mcp add` command.

## OAuth (recommended, no token)

```yaml
extensions:
  mcp-aio:
    type: streamable_http
    uri: "https://your-server.example/mcp?profile=gateway"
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

## One-command config

```sh
node agent-env-mcp-server/dist/index.js config goose --oauth
node agent-env-mcp-server/dist/index.js config goose --oauth --token-env AENV_TOKEN
```

The first form prints the `extensions` YAML block with `type: streamable_http`, the remote URL and OAuth. The second lists `AENV_TOKEN` in `envs`, an environment reference only. Without `--oauth`, `config goose` prints the local `stdio` extension with the `node` command line instead.

## Host support (2026-12-21)

- Skills availability (read 2026-12-21): project skill folders yes; Skills over MCP no; `.agents/skills/` project and `~/.agents/skills/`; reads `.goose/skills/` and `.claude/skills/` for compatibility; v1.64.0 has no Skills over MCP (source: Goose skills docs read 2026-12-21; Goose v1.64.0 2026-12-17).
- Versions: min 1.62.0, verified 1.64.0 (2026-12-17). 1.63.0 (2026-12-10)
  changes no MCP discovery. v1.64.0 retries the legacy stdio handshake after
  disconnect (#13956), preserves `CallToolResult._meta` for MCP App tool results
  over ACP (#14150) and sanitizes Unicode tags in MCP tool definitions at
  discovery (#14059). v1.64.0 still does not open `subscriptions/listen` on
  2026-07-28.
- Extensions: Apps partial (Goose Desktop only); Client Credentials no; EMA
  no; Skills no; Tasks no; Events no.
- Default protocol era: auto (2026-07-28 first, fallback 2025-11-25).
- Known bug: on a 2026-07-28 connection Goose does not re-list tools after a
  change notice; start a new session.
- Sources: [Goose config](https://goose-docs.ai/docs/guides/config-files),
  [1.63.0](https://github.com/aaif-goose/goose/releases/tag/v1.63.0),
  [1.64.0](https://github.com/aaif-goose/goose/releases/tag/v1.64.0) (read 2026-12-21),
  [issue #12068](https://github.com/aaif-goose/goose/issues/12068),
  [mcpclients.dev](https://mcpclients.dev/clients/goose/).

Run `doctor --host goose --json` for the same row and advice.
