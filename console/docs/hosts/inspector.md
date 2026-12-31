# MCP Inspector

MCP Inspector has a writable server catalog at `~/.mcp-inspector/mcp.json`
(or `MCP_CATALOG_PATH` when set), and `--config <path>` is a read-only session
file. The catalog uses the familiar `mcpServers` object; a remote server entry
is `{ "type": "streamable-http", "url": "..." }` (the `http` type alias is
written back as `streamable-http`). `setup --host inspector --scope user --apply`
merges this catalog, so it is a direct-merge write plan. The documented CLI
command below still verifies a remote endpoint without saving it:

```sh
npx @modelcontextprotocol/inspector --cli --transport http \
  --server-url "https://your-server.example/mcp?profile=gateway" --method tools/list
```

Use `--protocol-era auto` to probe `server/discover` or `--protocol-era modern`
to pin 2026-07-28; without it the CLI and catalog default to `legacy`. OAuth
support in the CLI is not documented; use no token to test the initial
401/consent path, or `AENV_TOKEN` through the shell only in the fallback.

Source (read 2026-12-20): [Inspector configuration and flags](https://modelcontextprotocol.io/docs/2026-07-28/tools/inspector/configuration).

## Security advisory (read 2026-12-21)

[GHSA-pm8r-w6jq-59hg](https://github.com/modelcontextprotocol/inspector/security/advisories/GHSA-pm8r-w6jq-59hg)
(Low, published 2026-12-18) affects `@modelcontextprotocol/inspector` <= 2.19.0:
a view that starts navigating away while the synchronous `ui/download-file`
confirmation is open can execute the pending file download or HTTP(S) link
opening for the departing view. It is fixed in 2.20.0 (published 2026-12-18)
by binding the confirmation to the requesting view (#3334, #3335).
**Inspector 2.20.0 or newer is the minimum safe version.** This advisory note
does not change the host row, host id, setup defaults or the 2.19.0 minimum
recorded in the matrix.

## Protocol era: default `legacy`

Inspector 2.19.0/2.20.0 connects in the `legacy` protocol era by default: it
sends a plain `initialize` and does not probe `server/discover` or advertise
extensions. To test the modern 2026-07-28 era, `server/discover` and the
extensions (Apps, Skills, Tasks, Events), set `protocolEra` in the catalog or
pass `--protocol-era`:

- `legacy` (default): plain `initialize`, no probing at all.
- `auto`: probe `server/discover` first and fall back to `initialize` on any
  non-modern answer.
- `modern`: pin exactly `2026-07-28` with no fallback, so a non-modern server
  fails loudly.

```sh
npx @modelcontextprotocol/inspector --cli --transport http \
  --protocol-era modern \
  --server-url "https://your-server.example/mcp?profile=gateway" --method tools/list
```

Use `--protocol-era auto` to let Inspector pick the era for the target. In the
web client the same choice is **Server Settings → Options → Protocol Era**
(`protocolEra` in `mcp.json`); the TUI and CLI read the same field and their
`--protocol-era <legacy|auto|modern>` flag overrides it for one run. Events is
defined only for the 2026-07-28 protocol, so `events/*` commands fail with
`events_unsupported` on a legacy connection; Tasks need the negotiated Tasks
extension.

## OAuth and DPoP (Inspector 2.19.0+)

Inspector 2.19.0+ supports DPoP (RFC 9449, `--dpop` or `oauth.dpop: true`;
`X` in the TUI toggles **Use DPoP**) and Enterprise-Managed Authorization
(EMA, also called XAA / ID-JAG) with `private_key_jwt` as
`oauth.clientPrivateKey` for an enterprise-managed client. In the web client
those fields are under Client Settings / Server Settings; in a catalog or
config file they live in the server's `oauth` object (for example
`clientId`, `clientSecret`, `dpop`, `scopes`). In the CLI `--client-id` and
`--client-secret` set the static client fields for one run, `--dpop` turns on
DPoP, and for `private_key_jwt` the `oauth.clientPrivateKey` field signs the
client assertion with ES256 or RS256 and sends no client secret. The client
secret stays in the Inspector secret store or a shell variable, never in a
committed host file.

**Inspector does not support the `client_credentials` grant (2.19.0/2.20.0).**
The MCP client matrix (PR #3655, checked 2026-12-18) leaves the Inspector
Client Credentials cell blank ("Client Credentials is still blank; it isn't
supported yet"). Inspector supports EMA/`private_key_jwt`, `clientId`/`clientSecret`
for browser OAuth and DPoP, not machine `grant_type=client_credentials`. For
machine access use a host that supports the grant (Kiro CLI 3.10.1+, GitHub
Copilot CLI 1.0.124+) or the operator Bearer token fallback. Our server side
still supports the grant when `AGENT_ENV_OAUTH_CLIENT_CREDENTIALS_ENABLED=1` is
set and the client is in `oauth-clients.json` (`client_id`,
`client_secret_hash` or `jwks`, scopes `["mcp:call"]`): metadata then lists
`client_credentials`, `client_secret_basic`, `client_secret_post`,
`private_key_jwt` and `token_endpoint_auth_signing_alg_values_supported:
["ES256", "RS256"]`; `server/discover` and the Server Card also advertise
`io.modelcontextprotocol/oauth-client-credentials: {}`. Without the grant, all
of these entries are absent.

Per the client matrix (checked 2026-12-18), Inspector 2.19.0/2.20.0 has MCP
Apps as a full host, Enterprise Auth, Skills (list/get/digest/frontmatter),
Tasks (including the SEP-2663 `Mcp-Name` header) and Events (poll, push and
webhook delivery); Client Credentials is not supported. These extensions are
only visible after connecting in the `modern` or `auto` era (see above).

Sources (access date 2026-12-18): [client-matrix](https://modelcontextprotocol.io/extensions/client-matrix)
and [PR #3655](https://github.com/modelcontextprotocol/modelcontextprotocol/pull/3655),
[Inspector 2.19.0](https://github.com/modelcontextprotocol/inspector/releases/tag/2.19.0),
[Inspector 2.20.0](https://github.com/modelcontextprotocol/inspector/releases/tag/2.20.0),
[Inspector authorization](https://modelcontextprotocol.io/docs/2026-07-28/tools/inspector/authorization),
[Protocol eras](https://modelcontextprotocol.io/docs/2026-07-28/tools/inspector/protocol-eras)
and [Inspector CLI](https://modelcontextprotocol.io/docs/2026-07-28/tools/inspector/cli).

## One-command config

```sh
node agent-env-mcp-server/dist/index.js config inspector --oauth
```

`config inspector` prints the Inspector CLI command above for `https://your-server.example/mcp?profile=gateway`. Setup writes the documented catalog instead: `setup --host inspector --scope user --apply` merges `~/.mcp-inspector/mcp.json` (or `MCP_CATALOG_PATH`) with a `streamable-http` entry. Pass `--profile <id>` to change the profile; listen on `--scope user`, because Inspector documents no project-level catalog path.

## Host support (2026-12-21)

- Skills availability (read 2026-12-21): project skill folders undocumented; Skills over MCP yes; Modern or auto era only; `skills/list`, `skills/get`, digest and frontmatter checks; no local project skill folder source (source: Inspector 2.20.0 2026-12-18; Inspector docs read 2026-12-21).
- Versions: min 2.19.0, verified 2.20.0 (published 2026-12-18; no newer
  release was listed on 2026-12-21).
- Extensions: Apps yes; Client Credentials no (PR #3655); EMA yes; Skills
  yes; Tasks yes; Events yes.
- Default protocol era: legacy (`initialize`, no probing). Pass
  `--protocol-era auto` or `--protocol-era modern` to probe `server/discover`.
- Config: `~/.mcp-inspector/mcp.json` or `MCP_CATALOG_PATH`, `mcpServers`
  (`streamable-http`); setup direct merge for user scope. `--config <path>` is
  read-only in Inspector.
- Sources: [Inspector 2.20.0](https://github.com/modelcontextprotocol/inspector/releases/tag/2.20.0) (read 2026-12-21),
  [protocol eras](https://modelcontextprotocol.io/docs/2026-07-28/tools/inspector/protocol-eras),
  [configuration and flags](https://modelcontextprotocol.io/docs/2026-07-28/tools/inspector/configuration) (read 2026-12-20),
  [PR #3655](https://github.com/modelcontextprotocol/modelcontextprotocol/pull/3655).

Run `doctor --host inspector --json` for the same row and advice.
