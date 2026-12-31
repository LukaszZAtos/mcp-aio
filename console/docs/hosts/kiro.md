# Kiro

Kiro (AWS; IDE and CLI, the successor to Amazon Q Developer CLI) reads MCP servers
from a JSON `mcpServers` block in `~/.kiro/settings/mcp.json` (user) and
`.kiro/settings/mcp.json` (workspace; the workspace entry wins on the same
name). A remote server is `{ "url": "...", "headers": { ... } }`; `headers` is
optional. Kiro handles the browser OAuth flow itself on the first connection,
so the recommended OAuth entry carries only the URL. The fallback Bearer header
only references `${AENV_TOKEN}`.

Official Kiro docs (checked 2026-12-18):

- [MCP configuration](https://kiro.dev/docs/mcp/configuration/)
- [Kiro configuration](https://kiro.dev/docs/configuration/)
- [Kiro CLI MCP](https://kiro.dev/docs/cli/mcp)
- [CLI commands](https://kiro.dev/docs/reference/cli-commands/)

## Config (`~/.kiro/settings/mcp.json`)

OAuth is the default; Kiro detects the 401, runs discovery and opens the
browser consent page. The entry carries only the URL:

```json
{
  "mcpServers": {
    "mcp-aio": {
      "url": "https://your-server.example/mcp?profile=gateway"
    }
  }
}
```

Fallback token variant (only on explicit request):

```json
{
  "mcpServers": {
    "mcp-aio": {
      "url": "https://your-server.example/mcp?profile=gateway",
      "headers": {
        "Authorization": "Bearer ${AENV_TOKEN}"
      }
    }
  }
}
```

Kiro expands `${VAR}` from the environment only for variables approved in
**Kiro settings → Mcp Approved Env Vars**. Export `AENV_TOKEN` in the shell that
starts Kiro (or in the Kiro environment) and approve it there; never write a
token value into `mcp.json`. Workspace config uses the same JSON at
`.kiro/settings/mcp.json` and takes precedence over the user file for the same
server name.

`node agent-env-mcp-server/dist/index.js config kiro --oauth` prints the OAuth
entry. `--token-env AENV_TOKEN` prints the header variant, only referencing
`${AENV_TOKEN}`. `npx agent-env-mcp-server config kiro --oauth` works after the
npm release.

### Installer and doctor

`kiro` is a `setup` host (aliases `kiro-cli`, `kiro-ide`) and is detected from
the `kiro-cli` command in `PATH` or from `~/.kiro/settings/mcp.json`,
`.kiro/settings/mcp.json` (or the settings directory). The default plan uses
OAuth and merges the `mcpServers` JSON in place without touching other servers
or top-level keys; `--apply` makes a 0600 backup and writes the file with mode
0600. An existing `agent-env` entry is renamed to `mcp-aio`. `--scope user`
targets `~/.kiro/settings/mcp.json`; `--scope project` (default) targets
`.kiro/settings/mcp.json`; `--config <path>` overrides the path.

```sh
node agent-env-mcp-server/dist/index.js setup --host kiro --dry-run --json
node agent-env-mcp-server/dist/index.js setup --host kiro --apply --json
node agent-env-mcp-server/dist/index.js setup --host kiro --scope user --token-env AENV_TOKEN --apply --json
node agent-env-mcp-server/dist/index.js doctor --host kiro --json
```

`setup` prints the `kiro-cli mcp add` alternative only in `notes`; it never runs
the interactive command itself. `setup` rejects `--token`,
`--oauth-client-secret`, `--header` and similar secret arguments without
echoing the value. The token variant writes only `${AENV_TOKEN}` (or the
`--token-env` variable name), never a literal token.

For headless machines, Kiro CLI 3.10.1+ supports the OAuth client credentials
grant in a local V3 session. Add the server with the public client id and
issuer, then enter the client secret in `/mcp`; Kiro stores the secret itself
and never writes it to `mcp.json`:

```sh
kiro-cli mcp add --name mcp-aio --url https://your-server.example/mcp?profile=gateway \
  --oauth-mode client-credentials --oauth-client-id <id> --oauth-issuer <issuer>
```

Enable `AGENT_ENV_OAUTH_CLIENT_CREDENTIALS_ENABLED=1` on the server and add the
client to `oauth-clients.json` (`client_id`, `client_secret_hash` or `jwks`,
scopes `["mcp:call"]`). While the grant is on, the server metadata lists
`token_endpoint_auth_signing_alg_values_supported: ["ES256", "RS256"]`, and
`server/discover` plus the Server Card advertise
`io.modelcontextprotocol/oauth-client-credentials: {}`, so Kiro CLI 3.10.1+
can detect the extension; all three disappear when the grant is off. MCP
Inspector 2.19.0/2.20.0 does not support the `client_credentials` grant (see
[inspector.md](inspector.md)); Kiro CLI 3.10.1+ remains the Client Credentials
host. `setup --host kiro --auth client-credentials --oauth-client-id
<id>` accepts the option and explains the CLI step in `notes`; the secret stays
in Kiro's credential store, never in `mcp.json`.

## Add from the CLI

```bash
kiro-cli mcp add --name mcp-aio --url https://your-server.example/mcp?profile=gateway --scope global
kiro-cli mcp list
kiro-cli mcp remove --name mcp-aio
```

Use `--scope workspace` to write `.kiro/settings/mcp.json` instead of the user
file. `--oauth-client-id <id>` writes `oauth.clientId` when the server owner
issued a client id instead of DCR or CIMD. Inside Kiro CLI, `/mcp` shows the
server status and prompts for auth; `/mcp auth` forces re-authentication and
`/mcp logout` removes stored credentials. The IDE command palette has **Kiro:
Open user MCP config (JSON)** and **Kiro: Open workspace MCP config (JSON)**.

## Hot reload and limits

Kiro watches `mcp.json` and hot-reloads it when saved: only changed servers
restart, and an order-independent diff keeps unchanged servers running. No
restart is needed after `setup --apply`, but approve `AENV_TOKEN` in **Mcp
Approved Env Vars** the first time Kiro opens the edited file with the token
header. Kiro Web and Kiro Mobile sessions do not use the `oauth` settings in
`mcp.json`; connect remote servers there with headers or a Power. Kiro also
supports `disabled`, `autoApprove` and `disabledTools` on an entry; the
`gateway` profile in the URL keeps the tool list small (meta-tools plus
`submit_feedback`). Widen with `?profile=coding` or `?profile=full` only when
needed.

Known issue: Kiro CLI v3 3.10.3 ignores `notifications/tools/list_changed`
([Kiro issue #12852](https://github.com/kirodotdev/Kiro/issues/12852),
2026-12-15). After a catalog or bridge change, reconnect MCP (for example
`/mcp`) or restart the Kiro CLI session; hot reload of `mcp.json` still works.
The server still broadcasts the notification.

## Steps

1. OAuth path (default): add the JSON entry with `url` to
   `~/.kiro/settings/mcp.json` or `.kiro/settings/mcp.json`, or run
   `setup --host kiro --apply`, or run `kiro-cli mcp add --name mcp-aio --url
   https://your-server.example/mcp?profile=gateway --scope global`.
2. Fallback token path: create an `aenv_` token with the `mcp:call` scope in
   the console (Agents / Tokens, or `POST /api/tokens`), add the `headers`
   block above, export `AENV_TOKEN`, and approve it in Kiro's **Mcp Approved Env
   Vars**.
3. Save the file (Kiro hot-reloads) or run `/mcp` in Kiro CLI to confirm the
   server is connected.
4. Call `tool_search`; widen the profile to `coding` or `full` only when a task
   needs more tools.

## Host support (2026-12-18)

- Skills availability (read 2026-12-21): project skill folders yes; Skills over MCP yes; Workspace `.kiro/skills/` (and `.agents/skills/` in CLI 3.7.1+); MCP skills as `mcp/<server>::<skill>` since CLI 3.7.0 with load approval (source: Kiro Agent Skills docs read 2026-12-21; Kiro CLI 3.10.3).
- Versions: min Kiro CLI 3.10.1 / Kiro IDE 1.7.2, verified Kiro CLI 3.10.3.
- Extensions: Apps partial (Kiro Crew only); Client Credentials yes (CLI
  3.10.1+, IDE 1.7.2); EMA yes; Skills yes (CLI 3.7.0+); Tasks yes (CLI 3.6.0+);
  Events no.
- Default protocol era: auto (2026-07-28 with a legacy fallback).
- Known bug: CLI 3.10.3 ignores live tool-list notifications (#12852).
- Sources: [Kiro MCP config](https://kiro.dev/docs/mcp/configuration/),
  [CLI changelog](https://kiro.dev/changelog/cli),
  [PR #3642](https://github.com/modelcontextprotocol/modelcontextprotocol/pull/3642).

Run `doctor --host kiro --json` for the same row and advice.
