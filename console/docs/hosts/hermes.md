# Hermes Agent

Hermes Agent reads MCP servers from the `mcp_servers` block in
`~/.hermes/config.yaml`. The entry below connects to the remote Streamable HTTP
endpoint with the recommended `gateway` profile and a scoped bearer token.

## Config (`~/.hermes/config.yaml`)

```yaml
mcp_servers:
  agent-env:
    url: "https://mcp.zielu.uk/mcp?profile=gateway"
    headers:
      Authorization: "Bearer ${AENV_TOKEN}"
```

`npx agent-env-mcp-server config hermes` prints this block (with a comment
about widening the profile to `coding` or `full`).

## Steps

1. Create an `aenv_` token with the `mcp:call` scope (the console mints it).
2. Export the token in the shell that starts Hermes:
   `export AENV_TOKEN='aenv_...'` (add it to your shell profile, not to the repo).
3. Save the YAML above as `~/.hermes/config.yaml` (merge it into an existing
   `mcp_servers` block if you already have one).
4. Start Hermes and confirm that `agent-env` is connected and exposes four
   meta-tools; call `tool_search` first.

Keep the token out of the file. For the full first-connection recipe see
[self-setup.md](../self-setup.md).
