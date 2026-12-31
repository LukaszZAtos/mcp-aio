# GitHub Copilot CLI

Copilot CLI reads `mcpServers` from `.github/mcp.json` in the project (or the
workspace `.mcp.json`), and since 1.0.129 also from `.copilot/mcp-config.json`
in trusted workspaces. The user file is `~/.copilot/mcp-config.json` (or
`$COPILOT_HOME/mcp-config.json`). The entry needs a `tools` list.

## OAuth (recommended, no token)

```sh
copilot mcp add --transport http mcp-aio "https://your-server.example/mcp?profile=gateway"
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
      "url": "https://your-server.example/mcp?profile=gateway",
      "tools": ["*"]
    }
  }
}
```

`node agent-env-mcp-server/dist/index.js setup --host copilot-cli --apply` uses
the documented `copilot mcp add --transport http` command when `copilot` is in
`PATH`. The token fallback uses a header reference (`${env:AENV_TOKEN}`), never
a literal token.

## Headless OAuth (`client_credentials`, CI and machines)

Copilot CLI can skip the browser, callback, PKCE and DCR with an OAuth machine
client. Fields `oauthGrantType`, `oauthPublicClient` and `oauthClientId` need
Copilot CLI 1.0.124 or newer; `1.0.125` or newer also keeps the connection when
the token refreshes. The default setup stays browser OAuth; pass
`--auth client-credentials` (or `--headless`) to write the machine entry:

```sh
node agent-env-mcp-server/dist/index.js setup \
  --host copilot-cli \
  --auth client-credentials \
  --oauth-client-id ci-copilot \
  --oauth-scopes "mcp:call" \
  --dry-run --json
node agent-env-mcp-server/dist/index.js setup \
  --host copilot-cli \
  --auth client-credentials \
  --oauth-client-id ci-copilot \
  --oauth-scopes "mcp:call" \
  --apply --json
```

`--oauth-scopes` is a space-separated list and defaults to `mcp:call`;
`--oauth-client-id` is the public client id and is not a secret. The merged
entry is:

```json
{
  "mcpServers": {
    "mcp-aio": {
      "type": "http",
      "url": "https://your-server.example/mcp?profile=gateway",
      "tools": ["*"],
      "oauthGrantType": "client_credentials",
      "oauthPublicClient": false,
      "oauthScopes": ["mcp:call"],
      "oauthClientId": "ci-copilot"
    }
  }
}
```

Enable the grant on the server with
`AGENT_ENV_OAUTH_CLIENT_CREDENTIALS_ENABLED=1` and add the machine client to
`$AGENT_ENV_HOME/oauth-clients.json`:

```json
{
  "clients": [
    {
      "client_id": "ci-copilot",
      "client_name": "Copilot CLI CI",
      "token_endpoint_auth_method": "client_secret_post",
      "client_secret_hash": "<sha256-hex-of-the-client-secret>",
      "scopes": ["mcp:call"],
      "enabled": true
    }
  ]
}
```

Use `private_key_jwt` with `jwks` instead of `client_secret_hash` when the
client authenticates with a key. The host keeps the client secret in the
Copilot CLI keychain; the server keeps only `client_secret_hash`. The secret
must never be written to the host config, a command argument or a log. `setup`
rejects `--oauth-client-secret`, `--token`, `--header` and similar secret
arguments with a clear error and points to the keychain. `--apply` makes a
0600 backup and leaves other servers untouched. `config copilot-cli --oauth
--auth client-credentials --oauth-client-id <id> --oauth-scopes "mcp:call"`
prints the same entry; `--headless` is an alias for `--auth client-credentials`.

## Other hosts in a headless setup

`setup` does not write a secret for other hosts. With `--auth
client-credentials` it only adds a note with the host's login step:

- Codex: `codex mcp login --oauth-client-registration auto|cimd|dcr` (choose
  `auto`, `cimd` or `dcr`).
- Claude Code: set `authServerMetadataUrl` to
  `https://your-server.example/.well-known/oauth-authorization-server`.
- Gemini CLI: run `/mcp auth mcp-aio` inside Gemini CLI.

In each case the secret stays in the host keychain or credential store, never
in a file written by `setup`.

Source: <https://docs.github.com/en/copilot/how-tos/copilot-cli/customize-copilot/add-mcp-servers>
Source: <https://docs.github.com/en/copilot/reference/copilot-cli-reference/cli-command-reference>

## Copilot CLI 1.0.125 timeouts and secret scoping (read 2026-12-22)

[Copilot CLI 1.0.125](https://github.com/github/copilot-cli/releases/tag/v1.0.125)
(2026-12-11) changes MCP waiting and credentials:

- **Timeouts:** MCP tool calls no longer hang indefinitely while a server
  starts, restarts or re-authorizes; stalled waits time out and cancellation
  takes effect promptly. Stalled Microsoft Entra MCP sign-in renewals time out
  after 45 seconds instead of blocking later sign-in attempts for the same
  server. Remote MCP servers stay connected when a subscription OAuth access
  token expires and can be refreshed.
- **Secret scoping:** MCP servers from repository plugins or project agents
  cannot read your stored MCP secrets; user-configured servers keep access.
  Keep `mcp-aio` user-configured if it needs a stored credential, or use OAuth
  or a header reference from the environment (`${env:AENV_TOKEN}`).
- `1.0.125+` also fixes Gemini sessions failing with HTTP 400 when MCP tools use
  complex parameter schemas. Versions, minimums and the 1.0.129 notes in the
  Host support section below are unchanged.

## Host support (2026-12-21)

- Skills availability (read 2026-12-21): project skill folders yes; Skills over MCP partial; 1.0.129+ loads `.copilot/skills/` in trusted workspaces; Skills over MCP needs `--experimental` and per-skill consent (source: Copilot CLI 1.0.129 2026-12-18, read 2026-12-21).
- Versions: min 1.0.124, verified 1.0.129 (2026-12-18). 1.0.129 loads project
  skills from `.copilot/skills/` and MCP servers from `.copilot/mcp-config.json`
  in trusted workspaces, supports custom OAuth callback paths via
  `auth.redirectPath` for remote MCP servers, makes tool search recognize
  loaded MCP tools and report servers still starting, and recovers from an
  interrupted managed MCP policy refresh. 1.0.130-0/-1 are prereleases and not
  verified.
- Extensions: Apps no; Client Credentials yes (fields need 1.0.124+, refresh
  1.0.125+); EMA no; Skills partial (`--experimental`); Tasks partial
  (`--experimental`); Events no.
- Default protocol era: modern (`server/discover` on 2026-07-28, no downgrade
  accepted).
- Sources: [Copilot CLI MCP support](https://mcpclients.dev/clients/copilot-cli/),
  [v1.0.128](https://github.com/github/copilot-cli/releases/tag/v1.0.128),
  [v1.0.129](https://github.com/github/copilot-cli/releases/tag/v1.0.129) (read 2026-12-21),
  [MCP config](https://docs.github.com/en/copilot/how-tos/copilot-cli/customize-copilot/add-mcp-servers).

Run `doctor --host copilot-cli --json` for the same row and advice.
