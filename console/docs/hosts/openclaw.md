# OpenClaw

OpenClaw 2026.12.17 embeds `@modelcontextprotocol/client` 2.4.0 in legacy mode
(`initialize` on 2025-11-25); only the native Codex harness bridge tries
2026-07-28. MCP servers live in `mcp.servers` in the JSON5 config at
`~/.openclaw/openclaw.json` (or `OPENCLAW_CONFIG_PATH`; `openclaw config file`
prints the active path). OpenClaw documents `openclaw mcp add` for saved server
definitions. `setup --host openclaw --scope user` plans that CLI command:
`openclaw mcp add mcp-aio --url <url> --transport streamable-http --auth oauth`,
followed by `openclaw mcp login mcp-aio` when OAuth is needed. The snippet below
is the equivalent manual merge; `setup` does not rewrite JSON5 comments or
trailing commas itself.

## Config (`mcp.servers` snippet)

```json
{
  "mcp": {
    "servers": {
      "mcp-aio": {
        "url": "https://your-server.example/mcp?profile=gateway"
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
        "url": "https://your-server.example/mcp?profile=gateway",
        "headers": {
          "Authorization": "Bearer ${AENV_TOKEN}"
        }
      }
    }
  }
}
```

## Steps

1. Run `setup --host openclaw --scope user --apply` to run the documented
   OpenClaw CLI command when `openclaw` is installed, or merge the snippet into
   `~/.openclaw/openclaw.json` (`OPENCLAW_CONFIG_PATH`). The CLI writes
   `mcp.servers` and can run `openclaw mcp login mcp-aio` for OAuth.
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

## Host support (2026-12-21)

- Skills availability (read 2026-12-21): project skill folders undocumented; Skills over MCP no; No dated source for project skill folders or Skills over MCP; host-matrix marks Skills not supported (source: OpenClaw 2026.12.17 2026-12-21; host-matrix read 2026-12-21).
- Versions: min 2026.12.5, verified 2026.12.17 (published 2026-12-21; its
  changelog lists no MCP entries). 2026.12.16 (2026-12-19) lets you review
  complete MCP App messages and file paths before approval, stops a replacement
  page from using an MCP App connection after navigation, and fixes paused or
  removed MCP automation webhooks after a Gateway restart.
- Extensions: Apps yes (Control UI, `mcp.apps.enabled`); Client Credentials
  no; EMA no; Skills no; Tasks no; Events partial (webhook only).
- Default protocol era: legacy (embedded runtime 2025-11-25; native Codex
  bridge auto).
- Config: `~/.openclaw/openclaw.json` (or `OPENCLAW_CONFIG_PATH`; JSON5),
  `mcp.servers.<name>` with `transport: "streamable-http"`; setup host CLI plan
  (`openclaw mcp add`).
- Sources: [OpenClaw CLI MCP](https://docs.openclaw.ai/cli/mcp),
  [saved MCP servers](https://docs.openclaw.ai/cli/mcp/registry),
  [connect MCP servers](https://docs.openclaw.ai/tools/mcp),
  [config basics](https://docs.openclaw.ai/help/faq/config-basics) (read 2026-12-20),
  [MCP Apps](https://docs.openclaw.ai/cli/mcp/apps),
  [MCP Events](https://docs.openclaw.ai/automation/mcp-events),
  [v2026.12.15](https://github.com/openclaw/openclaw/releases/tag/v2026.12.15),
  [v2026.12.16](https://github.com/openclaw/openclaw/releases/tag/v2026.12.16) (read 2026-12-21),
  [v2026.12.17](https://github.com/openclaw/openclaw/releases/tag/v2026.12.17) (read 2026-12-21),
  [mcpclients.dev](https://mcpclients.dev/clients/openclaw/).
