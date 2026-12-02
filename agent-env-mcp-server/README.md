# agent-env MCP server

An MCP server that gives an AI agent a complete working environment: **memory**, **skills**, **file tools** and a **command sandbox**. One process, nineteen tools, three resources, one prompt, everything stored as plain files you can inspect.

Built on the MCP TypeScript SDK v2 (`@modelcontextprotocol/server`) and the 2026-07-28 spec, over stdio.

## What is inside

| Group | Tools | What it is for |
| --- | --- | --- |
| Memory | `memory_set`, `memory_get`, `memory_search`, `memory_list`, `memory_delete` | Durable notes with tags, search and append mode. Survives restarts. |
| Skills | `skill_create`, `skill_list`, `skill_read`, `skill_delete` | Named procedures stored as `SKILL.md` plus optional template files. |
| Files | `fs_list`, `fs_read`, `fs_write`, `fs_edit`, `fs_grep`, `fs_delete` | Workspace-scoped file work: line numbers, targeted replace, regex search that skips binaries and `node_modules`. |
| Sandbox | `sandbox_exec`, `sandbox_info`, `sandbox_reset` | Run a shell line with a timeout, a minimal environment and output caps. |
| Environment | `env_overview` | One call for "where am I, what do I have, what are the limits". |

Resources: `agentenv://manual` (how to work here), `agentenv://memory/{key}`, `agentenv://skills/{name}` — so a host can attach notes and skills without a tool call.

Prompt: `briefing` — opens a session with roots, relevant memories, skills, workspace top level and the working rules.

## Documentation

| Document | Read it for |
| --- | --- |
| [Getting started](docs/getting-started.md) | Install, register, first session in ten minutes |
| [Configuration](docs/configuration.md) | Every environment variable, on-disk layout, multiple projects |
| [Tool reference](docs/tools.md) | All 19 tools: arguments, returns, errors |
| [Resources and prompts](docs/resources-and-prompts.md) | `agentenv://` resources, the `briefing` prompt |
| [Security](docs/security.md) | What is contained, what is not |
| [Integrations](docs/integrations.md) | Claude Code, Claude Desktop, Cursor, VS Code, custom clients |
| [Architecture](docs/architecture.md) | Modules, storage formats, trade-offs |
| [Troubleshooting](docs/troubleshooting.md) | Symptom → cause → fix |

## Install as a package

Build the tarball once, then install it anywhere. The installed copy runs from its own `node_modules` — the MCP SDK and Zod arrive as dependencies — and never reaches back into this repository.

```sh
cd agent-env-mcp-server
npm install
npm pack                                   # -> agent-env-mcp-server-0.1.0.tgz

mkdir -p /opt/agent-env
cd /opt/agent-env
npm init -y
npm install /path/to/agent-env-mcp-server-0.1.0.tgz

./node_modules/.bin/agent-env-mcp --version
./node_modules/.bin/agent-env-mcp --help
./node_modules/.bin/agent-env-mcp --print-config
./node_modules/.bin/agent-env-mcp --print-host-config all
```

Those are the commands verified against the packed tarball installed in an empty directory outside the repository: `--version`, `--help`, `--print-config`, `--print-host-config all`, a full stdio session (`memory_set`/`memory_get`/`memory_search`, the `agentenv://manual` resource, the `briefing` prompt) and the 33-check end-to-end suite.

## From a source checkout (contributors)

```sh
cd agent-env-mcp-server
npm install
npm run build         # tsc -> dist/
npm test              # build + 33 end-to-end checks over stdio
npm run setup         # build, test, then print host registration snippets
node dist/index.js --help
```

`npm test` starts the built server over stdio and exercises every tool group, the resources and the prompt against a temporary home directory, so it never touches real data. `AGENT_ENV_MCP_BIN=<path to installed dist/index.js> npm run smoke` runs the same suite against an installed copy.

## Register it with a host

Print the exact snippet for your host (from the installed folder, or `node dist/index.js …` in a source checkout):

```sh
./node_modules/.bin/agent-env-mcp --print-host-config claude-code   # or claude-desktop, cursor, vscode, json, all
```

Claude Code:

```sh
claude mcp add agent-env -- node /absolute/path/agent-env-mcp-server/dist/index.js
```

Or commit this as `.mcp.json` (this repository ships one at its root, and `mcp.example.json` at absolute paths):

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

## Configuration

| Variable | Default | Meaning |
| --- | --- | --- |
| `AGENT_ENV_HOME` | `./.agent-env` | Root for everything the server owns |
| `AGENT_ENV_MEMORY_DIR` | `$AGENT_ENV_HOME/memory` | Memory notes |
| `AGENT_ENV_SKILLS_DIR` | `$AGENT_ENV_HOME/skills` | Skills |
| `AGENT_ENV_SANDBOX_DIR` | `$AGENT_ENV_HOME/sandbox` | Command sandbox, default `cwd` for `sandbox_exec` |
| `AGENT_ENV_WORKSPACE_DIR` | current directory | Project the `fs_*` tools work on |
| `AGENT_ENV_SHELL` | `bash` (`powershell.exe` on Windows) | Shell for `sandbox_exec` |
| `AGENT_ENV_COMMAND_TIMEOUT_MS` | `30000` | Default command timeout, max 5 minutes |
| `AGENT_ENV_MAX_OUTPUT_CHARS` | `20000` | Output cap per tool result |
| `AGENT_ENV_ALLOW_UNSAFE_COMMANDS` | unset | `1` lifts the destructive-command guard |

`node dist/index.js --print-config` prints the resolved values.

## Layout on disk

```
$AGENT_ENV_HOME/
  memory/project-stack.json      # one JSON file per note
  skills/release-checklist/
    SKILL.md                     # frontmatter + instructions
    templates/notes.md           # optional extra files
  sandbox/                       # scratch space, HOME for commands
```

## How it is built

```
src/
  index.ts        entry point, stdio transport, --help/--print-config
  config.ts       every root and limit, from environment variables
  manual.ts       the manual resource and initialize instructions
  resources.ts    agentenv:// resources (manual, memory, skills)
  prompts.ts      the briefing prompt
  store/          memory and skill persistence
  tools/          memory, skills, workspace, sandbox, env
  lib/            path guard, atomic writes, exec, output caps, command guard
```

## Try it in one message

After registering, ask the agent:

> Run env_overview, then save to memory that this project is Bun + Vite and turns what we do into a skill.

You get `env_overview` → `memory_set` → `skill_create`; the notes land in `$AGENT_ENV_HOME/memory/project-stack.json` and `$AGENT_ENV_HOME/skills/.../SKILL.md`.

## Safety

- **Path containment.** Every path argument is relative and resolved inside its root; absolute paths and `../` escapes are refused with an explicit error. Listing and search never follow symlinks.
- **Atomic writes.** Notes and files are written to a temp sibling and renamed, so a crash cannot leave a half-written record.
- **No environment leakage.** Commands get `PATH`, `HOME` (inside the sandbox), `TMPDIR`, `TERM`, `LANG`, `AGENT_ENV_*` and whatever you pass in `env`. Host tokens are not forwarded.
- **Timeouts.** The whole process group is killed when `timeout_ms` runs out.
- **Command guard.** Commands that would format devices, delete `/`, escalate privileges or power the machine off are refused unless `AGENT_ENV_ALLOW_UNSAFE_COMMANDS=1`.
- **The sandbox is a directory, not a container.** A command that deliberately walks the filesystem still can, within your user's permissions. Run the server as a user with only the access you want an agent to have.
