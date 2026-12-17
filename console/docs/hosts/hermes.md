# Hermes Agent

Hermes Agent (Nous Research) reads MCP servers from the `mcp_servers` block in
`~/.hermes/config.yaml`. A remote HTTP entry uses `url` and optional `headers`;
the default transport is Streamable HTTP. Set `transport: sse` only for legacy
SSE servers.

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
    headers:
      Authorization: "Bearer ${AENV_TOKEN}"
```

Keep the token out of `config.yaml`. Put it in `~/.hermes/.env` for the active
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

1. Create an `aenv_` token with the `mcp:call` scope in the console
   (Agents / Tokens, or `POST /api/tokens`).
2. Add the YAML entry to `~/.hermes/config.yaml` and put `AENV_TOKEN` in
   `~/.hermes/.env`, or run `hermes mcp add` and choose header auth so Hermes
   stores the token in `.env`.
3. Run `hermes mcp test mcp-aio`, then `hermes mcp list`.
4. Start Hermes and call `tool_search`; widen the profile to `coding` or `full`
   only when a task needs more tools. Use `tools.include` or `tools.exclude` if
   you want fewer tools.
