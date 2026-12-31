# VS Code

## OAuth (recommended, no token)

```sh
code --add-mcp '{"name":"mcp-aio","type":"http","url":"https://your-server.example/mcp?profile=gateway"}'
```

VS Code opens the one OAuth consent screen on first use (client, redirect URI,
scope `mcp:call`, operator passcode and Approve/Deny); the 401 challenge asks
only for `mcp:call`, never `admin`. For a workspace file use
`node agent-env-mcp-server/dist/index.js setup --host vscode --apply`; the token
headers below are only the fallback when OAuth cannot be used.


VS Code's MCP config depends on the harness in use. The editor-managed
`mcp.json` (`.vscode/mcp.json` or the user profile file) uses `servers` and
`inputs`. The Copilot harness reads a workspace-root `.mcp.json` with
`mcpServers` and environment variables. Both use `"type": "http"` for
Streamable HTTP. The Local harness files (`.vscode/mcp.json`) are deprecated
and will be removed in February 2027, so prefer the workspace `.mcp.json` on a
current build.

## Option A: workspace `.mcp.json` (Copilot harness)

```json
{
  "mcpServers": {
    "mcp-aio": {
      "type": "http",
      "url": "https://your-server.example/mcp?profile=gateway",
      "headers": {
        "Authorization": "Bearer ${AENV_TOKEN}"
      }
    }
  }
}
```

## Option B: `.vscode/mcp.json` (editor-managed / Local harness)

```json
{
  "inputs": [
    {
      "type": "promptString",
      "id": "aenv-token",
      "description": "MCP-AIO token (aenv_...)",
      "password": true
    }
  ],
  "servers": {
    "mcp-aio": {
      "type": "http",
      "url": "https://your-server.example/mcp?profile=gateway",
      "headers": {
        "Authorization": "Bearer ${input:aenv-token}"
      }
    }
  }
}
```

## Steps

1. Create an `aenv_` token with the `mcp:call` scope (the console mints it).
2. For Option A, export `AENV_TOKEN='aenv_...'` in the environment that starts
   VS Code. For Option B, skip this: VS Code asks for the token on first start
   and stores it securely.
3. Save the config as `.mcp.json` (Option A) or `.vscode/mcp.json` (Option B).
4. Trust the workspace if VS Code asks, then start/reload the MCP server from
   the MCP view or **MCP: List Servers**.
5. Check the tool list: the gateway profile has five tools.

Source: <https://code.visualstudio.com/docs/copilot/chat/mcp-servers> and
<https://code.visualstudio.com/docs/agents/reference/mcp-configuration>

## One-command config

```sh
node agent-env-mcp-server/dist/index.js config vscode --oauth
node agent-env-mcp-server/dist/index.js config vscode --oauth --token-env AENV_TOKEN
```

The first form prints a `.vscode/mcp.json` `servers` entry with `type: "http"` and the remote URL with OAuth. The second adds a `promptString` input and a `${input:aenv-token}` header reference instead of a token value. Without `--oauth`, `config vscode` prints the local `node` command line and `servers` snippet instead.

## VS Code 1.147 skills default and config migration (read 2026-12-22)

[VS Code 1.147](https://code.visualstudio.com/updates/v1_147) (2026-11-18)
enables Skills over MCP (SEP-2640) by default: the first connection to a server
that provides skills asks for consent, and the opt-out is
`chat.agentHost.mcpSkills.enabled`. The same release reminds that the Local
harness is deprecated and will be removed in February 2027.

- Use the workspace `.mcp.json` (or `~/.copilot/mcp-config.json`) with
  `mcpServers` on current builds; `.vscode/mcp.json` with `servers` is the
  legacy Local-harness shape and will stop loading.
- Check an existing file with `env_check` and `clientConfigPaths`; it reports
  stale `servers`, duplicate names, `${input:...}` variables, `envFile` and
  likely plaintext secrets without echoing values (R469 / T194).
- The 1.151.1 row below keeps the 2026-12-21 docs wording that MCP skills are
  experimental and off by default; verify `chat.agentHost.mcpSkills.enabled` in
  the installed build before assuming either default.

## Host support (2026-12-21)

- Skills availability (read 2026-12-21): project skill folders yes; Skills over MCP partial; local project and user skill folders; MCP skills experimental and off by default (chat.agentHost.mcpSkills.enabled, Copilot harness only) (source: VS Code Agent Skills docs read 2026-12-21; 1.151.1 2026-12-19).
- Versions: min 1.147.0, verified 1.151.1 (2026-12-19 patch). The 1.151.0
  release notes (2026-12-15) add Agent Host features and an off-by-default
  programmatic tool calling preview; they list no MCP protocol change.
- Extensions: Apps yes; Client Credentials no; EMA yes; Skills partial; Tasks
  yes; Events no. Skills from MCP servers is experimental and off by default
  (`chat.agentHost.mcpSkills.enabled`, Copilot harness only); local Agent
  Skills load from project and user skill folders (Agent Skills docs read
  2026-12-21).
- Default protocol era: legacy (2025-11-25); our server answers that era and
  2026-07-28.
- Sources: [VS Code MCP support](https://mcpclients.dev/clients/vs-code/),
  [VS Code 1.151](https://code.visualstudio.com/updates/v1_151) (read 2026-12-21).

Run `doctor --host vscode --json` for the same row and advice.
