# MCP Inspector

MCP Inspector has no persistent host registration. Use its CLI to verify that
the remote endpoint answers (OAuth support in the CLI is not documented; use no
token to test the initial 401/consent path, or `AENV_TOKEN` through the shell
only in the fallback).

```sh
npx @modelcontextprotocol/inspector --cli --transport http \
  --server-url "https://mcp.zielu.uk/mcp?profile=gateway" --method tools/list
```

`node agent-env-mcp-server/dist/index.js setup --host inspector --print --json`
prints this command as the candidate; it never writes a host config.

## OAuth Client Credentials (Inspector 2.19.0+)

For machine access, enable `AGENT_ENV_OAUTH_CLIENT_CREDENTIALS_ENABLED=1` on the
server and add the client to `oauth-clients.json` (`client_id`,
`client_secret_hash` or `jwks`, scopes `["mcp:call"]`). The server metadata then
lists `client_credentials`, `client_secret_basic`, `client_secret_post`,
`private_key_jwt` and `token_endpoint_auth_signing_alg_values_supported:
["ES256", "RS256"]`; `server/discover` and the Server Card also advertise
`io.modelcontextprotocol/oauth-client-credentials: {}`. With the grant off, all
of these entries are absent.

Inspector 2.19.0+ reads that metadata and supports the static client fields
(`clientId`, and `clientSecret` for a confidential client; in the CLI
`--client-id` and `--client-secret` override `client.json`). For
`private_key_jwt`, Inspector's `oauth.clientPrivateKey` is an enterprise-managed
authorization field: it signs the client assertion with ES256 or RS256 and does
not send a client secret. The client secret stays in the Inspector secret store
or a shell variable, never in a committed host file.

Source: <https://modelcontextprotocol.io/docs/2026-07-28/tools/inspector/cli> and
<https://modelcontextprotocol.io/extensions/auth/oauth-client-credentials>.
