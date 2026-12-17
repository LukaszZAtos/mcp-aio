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

Source: <https://modelcontextprotocol.io/docs/2026-07-28/tools/inspector/cli>
