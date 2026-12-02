# agent-env documentation

`agent-env` is one MCP server that gives an AI agent a place to work: durable **memory**, reusable **skills**, **file tools** over a project, and a **command sandbox**. Everything is plain files on disk, so a human can read, back up, diff or delete any of it with normal tools.

Start here:

| Document | Read it for |
| --- | --- |
| [Getting started](getting-started.md) | Install, build, register with a host, first session in five minutes |
| [Configuration](configuration.md) | Every environment variable, the on-disk layout, multiple projects |
| [Tool reference](tools.md) | All 19 tools: arguments, returns, errors, annotations |
| [Resources and prompts](resources-and-prompts.md) | `agentenv://` resources and the `briefing` prompt |
| [Security](security.md) | What is contained, what is not, and how to run it safely |
| [Integrations](integrations.md) | Claude Code, Claude Desktop, Cursor, VS Code, custom clients |
| [Architecture](architecture.md) | Module map, storage formats, design decisions |
| [Troubleshooting](troubleshooting.md) | Symptom → cause → fix |

For the short version, see the [README](../README.md).

## At a glance

```
agent-env-mcp-server/
  dist/index.js          built server (stdio)
  docs/                  this documentation
  src/                   TypeScript source
  scripts/smoke.mjs      end-to-end test over stdio
  mcp.example.json       copy-paste host registration
```

Quick commands:

```sh
npm install
npm run build          # tsc -> dist/
npm test               # build + end-to-end smoke test
npm run setup          # test, then print host registration snippets
npm start              # run the server on stdio
node dist/index.js --help
```
