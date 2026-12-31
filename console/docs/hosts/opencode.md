# OpenCode

OpenCode 2.6.4 (2026-12-18) starts with `server/discover` on 2026-07-28 and
falls back to `initialize` on 2025-11-25 (protocol `auto` since 2.4.0). The
config is JSON or JSONC: global `~/.config/opencode/opencode.json(c)`, or
project `opencode.json(c)` / `.opencode/opencode.json(c)`. The V2 key is
`mcp.servers`. OpenCode documents `opencode mcp add` for adding servers:
`opencode mcp add mcp-aio --url <url>` writes the project config, and adding
`--global` writes the global config. `setup --host opencode --scope user` plans
`opencode mcp add mcp-aio --global --url <url>`; it does not rewrite JSONC
files itself, so use the CLI or merge the snippet manually.

## Config (`opencode.jsonc`, V2 `mcp.servers`)

```json
{
  "mcp": {
    "servers": {
      "mcp-aio": {
        "type": "remote",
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
        "type": "remote",
        "url": "https://your-server.example/mcp?profile=gateway",
        "headers": {
          "Authorization": "Bearer ${env:AENV_TOKEN}"
        }
      }
    }
  }
}
```

## Steps

1. Run `setup --host opencode --scope user --apply` to run the documented
   `opencode mcp add` command when `opencode` is installed, or add the
   `mcp.servers` entry to your OpenCode config (merge manually; setup does not
   rewrite JSONC). `--scope project` plans the command without `--global`.
2. Auth uses OAuth with CIMD (`https://opencode.ai/oauth/opencode/client.json`);
   the Bearer header is a fallback.
3. Events are supported since 2.4.0. Skills over MCP is yes since 2.6.0
   (2026-12-17): connected MCP servers expose their skills as
   `<server>:<skill>` without a flag. MCP Apps is not rendered by the CLI and
   the experimental desktop MCP Apps plugin was not ported to Rune in 2.6.0.
4. Run `doctor --host opencode --json` for the same row and advice.

## One-command config

```sh
node agent-env-mcp-server/dist/index.js config opencode --oauth
node agent-env-mcp-server/dist/index.js config opencode --oauth --token-env AENV_TOKEN
```

The first form prints the `mcp.servers` JSON snippet with `type: "remote"`, the remote URL and OAuth. The second adds `Authorization: Bearer ${env:AENV_TOKEN}`, an environment reference only. Without `--oauth`, `config opencode` prints the local `mcpServers` snippet with the `node` command line instead (merge it into `mcp.servers` as above).

## Host support (2026-12-21)

- Skills availability (read 2026-12-21): project skill folders yes; Skills over MCP yes; `.opencode/skills/`, `.agents/skills/`, `.claude/skills/`; 2.6.0+ exposes server skills as `<server>:<skill>` by default, reads nothing until use and checks size and digest (source: OpenCode 2.6.0 2026-12-17; OpenCode skills docs and changelog read 2026-12-21).
- Versions: min 2.4.0, verified 2.6.4 (2026-12-18). 2.6.4 accepts Microsoft
  Entra multi-tenant `{tenantid}` issuer templates during MCP OAuth discovery
  and keeps recent workspace MCP connections for a 10 s grace window.
- Extensions: Apps no; Client Credentials no; EMA no; Skills yes (connected MCP
  server skills since 2.6.0, 2026-12-17); Tasks no; Events yes.
- Default protocol era: auto.
- Config: `~/.config/opencode/opencode.json(c)` (global) or project
  `opencode.json(c)` / `.opencode/opencode.json(c)`, V2 key `mcp.servers`;
  setup host CLI plan (`opencode mcp add`, `--global` for user scope).
- Sources: [OpenCode changelog](https://opencode.ai/changelog) (read 2026-12-21),
  [MCP servers](https://opencode.ai/docs/mcp-servers),
  [CLI commands](https://opencode.ai/docs/cli/commands),
  [config](https://opencode.ai/docs/config) (read 2026-12-20),
  [mcpclients.dev](https://mcpclients.dev/clients/opencode/).
