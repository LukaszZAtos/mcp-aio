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

```yaml
mcp_servers:
  mcp-aio:
    url: "https://mcp.zielu.uk/mcp?profile=gateway"
```

Fallback token variant (only if OAuth cannot be used):

```yaml
mcp_servers:
  mcp-aio:
    url: "https://mcp.zielu.uk/mcp?profile=gateway"
    headers:
      Authorization: "Bearer ${AENV_TOKEN}"
```

`node agent-env-mcp-server/dist/index.js config hermes --oauth` prints this
OAuth block (local stdio is the default without `--oauth`); `setup --host
hermes` is not a setup host because Hermes is not in the nine-host installer
list. `npx agent-env-mcp-server config hermes --oauth` works after the npm
release.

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
hermes mcp add mcp-aio --url https://mcp.zielu.uk/mcp?profile=gateway
hermes mcp test mcp-aio
hermes mcp list
hermes mcp configure mcp-aio
```

`hermes mcp add` asks about authentication. With `--auth header`, Hermes asks
for the bearer token and writes it to `~/.hermes/.env` as
`MCP_<NAME>_API_KEY`. For an OAuth 2.1 server use `--auth oauth` and then
`hermes mcp login <name>`. Other management commands:

```bash
hermes mcp configure mcp-aio
hermes mcp remove mcp-aio
```

## Steps

1. OAuth path: add the YAML entry above with only `url`, or run `hermes mcp add mcp-aio --url ...` and choose `--auth oauth` / `hermes mcp login mcp-aio`.
2. Fallback token path: create an `aenv_` token with the `mcp:call` scope in the console (Agents / Tokens, or `POST /api/tokens`), add the `headers` block above, and put `AENV_TOKEN` in `~/.hermes/.env`.
3. Run `hermes mcp test mcp-aio`, then `hermes mcp list`.
4. Start Hermes and call `tool_search`; widen the profile to `coding` or `full`
   only when a task needs more tools. Use `tools.include` or `tools.exclude` if
   you want fewer tools.
