# OpenClaw

OpenClaw 2026.12.15 embeds `@modelcontextprotocol/client` 2.4.0 in legacy mode
(`initialize` on 2025-11-25); only the native Codex harness bridge tries
2026-07-28. MCP servers live in the `mcp.servers` namespace of the host config;
the exact config file path is not documented in the sources checked on
2026-12-18, so `setup --host openclaw` prints the snippet and does not guess a
path. Pass `--config <path>` to a JSON file if you want a file merge.

## Config (`mcp.servers` snippet)

```json
{
  "mcp": {
    "servers": {
      "mcp-aio": {
        "url": "https://mcp.zielu.uk/mcp?profile=gateway"
      }
    }
  }
}
```

Fallback Bearer header (only on explicit request, never a literal token):

```json
{
  "mcp": {
    "servers": {
      "mcp-aio": {
        "url": "https://mcp.zielu.uk/mcp?profile=gateway",
        "headers": {
          "Authorization": "Bearer ${AENV_TOKEN}"
        }
      }
    }
  }
}
```

## Steps

1. Merge the snippet into the OpenClaw config or use the OpenClaw CLI MCP
   commands from the docs.
2. Enable MCP Apps in the Control UI with `mcp.apps.enabled` if you want the
   rendered views; text and `structuredContent` work without it.
3. Keep the `gateway` profile. The embedded runtime is legacy 2025-11-25, so
   Tasks, Skills over MCP and Events poll/stream on 2026-07-28 are not
   available. Events use the opt-in `mcp-events` plugin with the OpenAI
   webhook profile only.
4. Run `node agent-env-mcp-server/dist/index.js setup --host openclaw` for the
   support notes and `doctor --host openclaw` for the matrix row.

## One-command config

```sh
node agent-env-mcp-server/dist/index.js config openclaw --oauth
node agent-env-mcp-server/dist/index.js config openclaw --oauth --token-env AENV_TOKEN
```

The first form prints the `mcp.servers` JSON snippet with the remote URL and OAuth. The second adds `Authorization: Bearer ${AENV_TOKEN}`, an environment reference only. Without `--oauth`, `config openclaw` prints the local `mcpServers` snippet with the `node` command line instead (merge it into `mcp.servers` as above).

## Host support (2026-12-18)

- Versions: min 2026.12.5, verified 2026.12.15 (2026-12-18).
- Extensions: Apps yes (Control UI, `mcp.apps.enabled`); Client Credentials
  no; EMA no; Skills no; Tasks no; Events partial (webhook only).
- Default protocol era: legacy (embedded runtime 2025-11-25; native Codex
  bridge auto).
- Sources: [OpenClaw CLI MCP](https://docs.openclaw.ai/cli/mcp),
  [MCP Apps](https://docs.openclaw.ai/cli/mcp/apps),
  [MCP Events](https://docs.openclaw.ai/automation/mcp-events),
  [v2026.12.15](https://github.com/openclaw/openclaw/releases/tag/v2026.12.15),
  [mcpclients.dev](https://mcpclients.dev/clients/openclaw/).
