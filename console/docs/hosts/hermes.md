# Hermes Agent

Hermes Agent (Nous Research) reads MCP servers from the `mcp_servers` block in
`~/.hermes/config.yaml`. A remote HTTP entry uses `url` and optional `headers`;
the default transport is Streamable HTTP. Set `transport: sse` only for legacy
SSE servers. OAuth is the recommended default: the entry carries only the URL
and Hermes opens the consent flow on first use; the Bearer header below is the
explicit fallback and only references `${AENV_TOKEN}`.

Official Hermes Agent docs (checked 2026-12-17):

- [MCP servers and tools](https://hermes-agent.nousresearch.com/docs/user-guide/features/mcp)
- [MCP config reference](https://hermes-agent.nousresearch.com/docs/reference/mcp-config-reference)
- [CLI commands](https://hermes-agent.nousresearch.com/docs/reference/cli-commands)
- [Configuration and `~/.hermes/.env`](https://hermes-agent.nousresearch.com/docs/user-guide/configuration)
- [Environment variables and profiles](https://hermes-agent.nousresearch.com/docs/reference/environment-variables)

## Config (`~/.hermes/config.yaml`)

OAuth is the default; the entry carries only the URL and `auth: oauth`. Hermes
detects 401, runs discovery, PKCE and token exchange, and stores its tokens in
`~/.hermes/mcp-tokens/`.

```yaml
mcp_servers:
  mcp-aio:
    url: "https://your-server.example/mcp?profile=gateway"
    auth: oauth
```

Fallback token variant (only on explicit request):

```yaml
mcp_servers:
  mcp-aio:
    url: "https://your-server.example/mcp?profile=gateway"
    headers:
      Authorization: "Bearer ${AENV_TOKEN}"
```

`node agent-env-mcp-server/dist/index.js config hermes --oauth` prints the
OAuth block with `auth: oauth`. `--auth token` (or the older explicit
`--token-env AENV_TOKEN`) prints the header variant, only referencing
`${AENV_TOKEN}`. `npx agent-env-mcp-server config hermes --oauth` works after
the npm release.

### Installer and doctor

`hermes` is a `setup` host (alias `hermes-agent`) and is detected from the
`hermes` command in `PATH` or from `~/.hermes/config.yaml` (or the `~/.hermes`
directory). The default plan uses OAuth and merges the `mcp_servers` YAML in
place without touching other servers, top-level keys or comments; `--apply`
makes a 0600 backup and writes the file with mode 0600. An existing `agent-env`
entry is renamed to `mcp-aio`. The merge is conservative: inline `mcp_servers`
values, inline entries or tab indentation return a clear error instead of
overwriting the file; pass `--config <path>` for a non-default profile file
(`~/.hermes/profiles/...`).

```sh
node agent-env-mcp-server/dist/index.js setup --host hermes --dry-run --json
node agent-env-mcp-server/dist/index.js setup --host hermes --apply --json
node agent-env-mcp-server/dist/index.js setup --host hermes --auth token --apply --json
node agent-env-mcp-server/dist/index.js doctor --host hermes --json
```

`setup` prints `hermes mcp add mcp-aio --url ... --auth oauth` and
`hermes mcp login mcp-aio` only in `notes` as an interactive alternative; it
never runs `hermes mcp add` itself. `setup` rejects `--token`,
`--oauth-client-secret`, `--header` and similar secret arguments without
echoing the value. The token variant writes only `${AENV_TOKEN}` (or the
`--token-env` variable name), never a literal token.

### OAuth over SSH and elicitation

When Hermes runs over SSH, OAuth still works: Hermes prints the authorization
URL and asks for the redirect URL; paste it back to finish the flow. Hermes
rejects URL-mode elicitation (it does not open or approve those URLs in the
browser); MCP-AIO returns the fallback text/URL for out-of-band steps, but
Hermes will not perform URL-mode approval automatically.

For the fallback variant, keep the token out of `config.yaml`. Put it in `~/.hermes/.env` for the active
profile (or `~/.hermes/profiles/<name>/.env`):

```dotenv
AENV_TOKEN=aenv_...
```

Hermes expands `${VAR}` and `${env:VAR}` from the active profile's `.env`, so
the YAML keeps only `${AENV_TOKEN}` (the equivalent `${env:AENV_TOKEN}` form
also works).

Recommended server keys: `enabled`, `timeout`, `connect_timeout`, and
`tools.include` / `tools.exclude` to limit the tools Hermes sees. The
`gateway` profile in the URL keeps the tool list small (meta-tools plus
`submit_feedback`).

## Add from the CLI

```bash
hermes mcp add mcp-aio --url https://your-server.example/mcp?profile=gateway
hermes mcp test mcp-aio
hermes mcp list
hermes mcp configure mcp-aio
```

`hermes mcp add` is interactive (it asks about authentication and tools), so
`setup --apply` does not run it; it merges the YAML directly. With `--auth header`
(on the CLI, or `auth: token` in the installer), Hermes asks for the bearer token
and writes it to `~/.hermes/.env` as `MCP_<NAME>_API_KEY`. For an OAuth 2.1
server use `--auth oauth` and then
`hermes mcp login <name>`. Other management commands:

```bash
hermes mcp configure mcp-aio
hermes mcp remove mcp-aio
```

## Steps

1. OAuth path (default): add the YAML entry above with `url` and `auth: oauth`, or run `setup --host hermes --apply`, or run `hermes mcp add mcp-aio --url ... --auth oauth` then `hermes mcp login mcp-aio`.
2. Fallback token path: create an `aenv_` token with the `mcp:call` scope in the console (Agents / Tokens, or `POST /api/tokens`), add the `headers` block above, and put `AENV_TOKEN` in `~/.hermes/.env`.
3. Run `hermes mcp test mcp-aio`, then `hermes mcp list`.
4. Start Hermes and call `tool_search`; widen the profile to `coding` or `full`
   only when a task needs more tools. Use `tools.include` or `tools.exclude` if
   you want fewer tools.

## Host support (2026-12-21)

- Skills availability (read 2026-12-21): project skill folders undocumented; Skills over MCP no; No dated source for project skill folders or Skills over MCP; host-matrix marks Skills not supported (source: Hermes Agent 1.0.0; host-matrix read 2026-12-21).
- Versions: min 1.0.0, verified 1.0.0. Latest release v1.0.8 (release
  2026-12-19, published 2026-12-20) was not probed and its release page lists
  no MCP entries, so v1.0.8 is marked unverified and the verified MCP build
  stays 1.0.0 (v1.0.7 was not probed either).
- Extensions: Apps no (open PR #172057); Client Credentials no; EMA no;
  Skills no; Tasks no; Events partial (webhook, opt-in).
- Default protocol era: auto (code tries 2026-07-28 first; the config
  reference still describes the legacy handshake first).
- Known limits: URL-mode elicitation is declined (form mode works); Events is
  the draft ChatGPT webhook contract only.
- Sources: [Hermes MCP docs](https://hermes-agent.nousresearch.com/docs/user-guide/features/mcp),
  [MCP config reference](https://hermes-agent.nousresearch.com/docs/reference/mcp-config-reference),
  [v1.0.7](https://github.com/NousResearch/hermes-agent/releases/tag/v1.0.7),
  [v1.0.8](https://github.com/NousResearch/hermes-agent/releases/tag/v1.0.8) (read 2026-12-21),
  [PR #172057](https://github.com/NousResearch/hermes-agent/pull/172057).

Run `doctor --host hermes --json` for the same row and advice.
