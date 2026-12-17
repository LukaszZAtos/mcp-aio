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
