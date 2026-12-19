# OpenCode

OpenCode 2.5.1 (2026-12-09) starts with `server/discover` on 2026-07-28 and
falls back to `initialize` on 2025-11-25 (protocol `auto` since 2.4.0). The
config is JSONC (`opencode.jsonc` or `opencode.json`); the V2 key is
`mcp.servers`. `setup --host opencode` prints the snippet and does not rewrite
JSONC files.

## Config (`opencode.jsonc`, V2 `mcp.servers`)

```json
{
  "mcp": {
    "servers": {
      "mcp-aio": {
        "type": "remote",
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
        "type": "remote",
        "url": "https://mcp.zielu.uk/mcp?profile=gateway",
        "headers": {
          "Authorization": "Bearer ${env:AENV_TOKEN}"
        }
      }
    }
  }
}
```

## Steps

1. Add the `mcp.servers` entry to your OpenCode config (merge manually or use
   `--config` with a JSON file).
2. Auth uses OAuth with CIMD (`https://opencode.ai/oauth/opencode/client.json`);
   the Bearer header is a fallback.
3. Events are supported since 2.4.0. Skills over MCP is partial (`skills/list`
   behind the `mcp_skills` flag through 2.4.6; the 2.5.x default was not
   verified). MCP Apps is not rendered by the CLI.
4. Run `doctor --host opencode --json` for the same row and advice.

## One-command config

```sh
node agent-env-mcp-server/dist/index.js config opencode --oauth
node agent-env-mcp-server/dist/index.js config opencode --oauth --token-env AENV_TOKEN
```

The first form prints the `mcp.servers` JSON snippet with `type: "remote"`, the remote URL and OAuth. The second adds `Authorization: Bearer ${env:AENV_TOKEN}`, an environment reference only. Without `--oauth`, `config opencode` prints the local `mcpServers` snippet with the `node` command line instead (merge it into `mcp.servers` as above).

## Host support (2026-12-18)

- Versions: min 2.4.0, verified 2.5.1 (2026-12-09).
- Extensions: Apps no; Client Credentials no; EMA no; Skills partial; Tasks
  no; Events yes.
- Default protocol era: auto.
- Sources: [OpenCode changelog](https://opencode.ai/changelog),
  [MCP servers](https://opencode.ai/v2/docs/mcp-servers),
  [config](https://opencode.ai/docs/config),
  [mcpclients.dev](https://mcpclients.dev/clients/opencode/).
