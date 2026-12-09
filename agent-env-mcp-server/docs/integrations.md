# Integrations

One server, several hosts. Once the package is published it needs no path at all: every host below can start it with `npx`. **0.2.0 is packed and tested, not on npm yet**, so the `npx` lines answer `E404` today — each block carries the checkout command that works now.

## npx, the shortest route (after the npm release)

```sh
# today, from this repository
cd agent-env-mcp-server
npm ci && npm run build
node dist/index.js --version                       # agent-env 0.2.0
node dist/index.js --print-host-config all

# after the npm release is published
npx agent-env-mcp-server --version                 # agent-env 0.2.0
npx agent-env-mcp-server --print-host-config all
```

The package declares a single executable, `agent-env-mcp`, so `npx agent-env-mcp-server` runs it once published. In a host's config the command is `npx` and the package is its argument:

```json
{
  "mcpServers": {
    "agent-env": {
      "command": "npx",
      "args": ["-y", "agent-env-mcp-server"],
      "env": {
        "AGENT_ENV_HOME": "/absolute/path/agent-data",
        "AGENT_ENV_WORKSPACE_DIR": "/absolute/path/your-project"
      }
    }
  }
}
```

- `-y` skips the one-time install prompt, which a host cannot answer.
- VS Code uses the same block under `servers`; Cursor puts it in `.cursor/mcp.json`; Claude Code takes `claude mcp add agent-env -- npx -y agent-env-mcp-server` once the release exists, or `claude mcp add agent-env -- node "$PWD/dist/index.js"` from a checkout today.
- This route needs the release on npm (`npm view agent-env-mcp-server version`, `E404` until then). The section below is the working route today.
- `--print-host-config` prints a `node` snippet with an absolute path to `dist/index.js` instead. Under `npx` that path lives in the npx cache, so a host you keep is better off with the `npx` block above; the printed form is for the checkout and tarball routes below.

## From a source checkout or a tarball

Every host needs the absolute path to `dist/index.js` and, usually, the two roots.

Print the exact snippet for yours:

```sh
node dist/index.js --print-host-config claude-code     # or claude-desktop, cursor, vscode, json, all
```

Prerequisite for the paths below: `npm install && npm run build` in `agent-env-mcp-server/`, or a tarball install (see the end of this page).

## Claude Code

```sh
claude mcp add agent-env -- node /absolute/path/agent-env-mcp-server/dist/index.js
```

With roots and settings:

```sh
claude mcp add agent-env \
  --env AGENT_ENV_HOME="/home/you/agent-data" \
  --env AGENT_ENV_WORKSPACE_DIR="/home/you/project" \
  -- node /absolute/path/agent-env-mcp-server/dist/index.js
```

Or commit `.mcp.json` in the project root (this repository ships one):

```json
{
  "mcpServers": {
    "agent-env": {
      "command": "node",
      "args": ["agent-env-mcp-server/dist/index.js"],
      "env": { "AGENT_ENV_HOME": ".agent-env", "AGENT_ENV_WORKSPACE_DIR": "." }
    }
  }
}
```

Relative paths in `.mcp.json` are resolved against the project directory. Check with `claude mcp list`.

## Claude Desktop

Settings → Developer → Edit Config, then merge into `claude_desktop_config.json`:

```json
{
  "mcpServers": {
    "agent-env": {
      "command": "node",
      "args": ["/absolute/path/agent-env-mcp-server/dist/index.js"],
      "env": {
        "AGENT_ENV_HOME": "/absolute/path/agent-data",
        "AGENT_ENV_WORKSPACE_DIR": "/absolute/path/your-project"
      }
    }
  }
}
```

Restart the app. The server appears under the tools/connectors menu.

- macOS: `~/Library/Application Support/Claude/claude_desktop_config.json`
- Windows: `%APPDATA%\Claude\claude_desktop_config.json`
- Linux: `~/.config/Claude/claude_desktop_config.json`

## Cursor

`.cursor/mcp.json` in the project, or `~/.cursor/mcp.json` for every project:

```json
{
  "mcpServers": {
    "agent-env": {
      "command": "node",
      "args": ["/absolute/path/agent-env-mcp-server/dist/index.js"],
      "env": { "AGENT_ENV_HOME": "/absolute/path/agent-data", "AGENT_ENV_WORKSPACE_DIR": "/absolute/path/your-project" }
    }
  }
}
```

Reload the window; the server shows up under Settings → MCP with its 88 tools.

## VS Code (Copilot agent mode)

`.vscode/mcp.json` in the project — note the key is `servers`, not `mcpServers`:

```json
{
  "servers": {
    "agent-env": {
      "command": "node",
      "args": ["/absolute/path/agent-env-mcp-server/dist/index.js"],
      "env": { "AGENT_ENV_HOME": "/absolute/path/agent-data", "AGENT_ENV_WORKSPACE_DIR": "/absolute/path/your-project" }
    }
  }
}
```

## Your own client

```ts
import { Client } from '@modelcontextprotocol/client'
import { StdioClientTransport } from '@modelcontextprotocol/client/stdio'

const client = new Client({ name: 'my-host', version: '1.0.0' })
await client.connect(
  new StdioClientTransport({
    command: 'node',
    args: ['/absolute/path/agent-env-mcp-server/dist/index.js'],
    env: { ...process.env, AGENT_ENV_WORKSPACE_DIR: '/home/you/project' },
  }),
)

const { tools } = await client.listTools()        // 88 tools, with JSON Schema for each
const result = await client.callTool({ name: 'env_overview', arguments: {} })
await client.close()
```

`StdioClientTransport` owns the child process: it starts it on `connect()` and kills it on `close()`. Do not start `dist/index.js` yourself in the same client.

## Registering a tool server you found

`tool_search` returns a `mcpServers` block for a server someone else already built. It is the same shape as the block above, so it goes in the same place — add it next to `agent-env` and restart the host:

```json
{
  "mcpServers": {
    "agent-env": { "command": "node", "args": ["/absolute/path/agent-env-mcp-server/dist/index.js"] },
    "com-pulsemcp-remote-filesystem": {
      "command": "npx",
      "args": ["-y", "remote-filesystem-mcp-server"],
      "env": { "GCS_BUCKET": "my-bucket" }
    }
  }
}
```

- Fill the variables `requiredEnv` names from your own secret store; do not commit them.
- A hosted server is a URL instead: `{ "type": "http", "url": "https://…/mcp" }`.
- Nothing is registered automatically: this server hands you the snippet, your host owns its config file.
- Both servers can run side by side; the new one's tools appear in the same list as `agent-env`'s.

To make a catalog permanent for every session, keep it as a source (`source_add {kind: "mcp"}`) and search it again later with `tool_search`.

## The dashboard next to any host

The dashboard is a second process over the same data directory, so it does not matter which host you registered:

```sh
AGENT_ENV_HOME=/home/you/agent-data node /absolute/path/agent-env-mcp-server/dist/index.js --ui
# http://127.0.0.1:4319  (--port 5000, --host 0.0.0.0)
```

It prints an admin token the first time and stores only its hash. From the Tokens tab (or `--token-create`) mint scoped tokens for scripts and other agents, then call the JSON API:

```sh
curl -s -H "Authorization: Bearer $TOKEN" http://127.0.0.1:4319/api/overview
curl -s -X POST http://127.0.0.1:4319/api/traces \
  -H "Authorization: Bearer $TOKEN" -H 'content-type: application/json' \
  -d '{"sessionId":"ci-1042","name":"npm test","status":"ok","durationMs":4213}'
```

The full route list and scope table: [Dashboard](dashboard.md). The dashboard never needs to be running for the MCP tools to work.

## Running from a packed tarball

```sh
cd agent-env-mcp-server
npm pack                                  # agent-env-mcp-server-0.2.0.tgz

# global install: puts agent-env-mcp on PATH
npm install -g ./agent-env-mcp-server-0.2.0.tgz
agent-env-mcp --version
```

Then use `"command": "agent-env-mcp"` with no `args` in any config above.

A local install works too, without touching the global prefix:

```sh
mkdir -p "$HOME/agent-env" && cd "$HOME/agent-env"
npm init -y
npm install /path/to/agent-env-mcp-server-0.2.0.tgz
./node_modules/.bin/agent-env-mcp --version
```

For a local install, point the host at the installed entry point:
`"command": "node", "args": ["/opt/agent-env/node_modules/agent-env-mcp-server/dist/index.js"]`
(that is what `--print-host-config` prints when run from that folder).

## Removing it

Host-specific: `claude mcp remove agent-env`, delete the JSON block, or delete the project's `.cursor/`/`.vscode/` MCP file. Stop the dashboard (Ctrl+C) if it is running. The data stays in `AGENT_ENV_HOME`; delete that directory to remove memory, skills, traces, handovers, tokens and the sandbox. Removing the server never touches your project.
