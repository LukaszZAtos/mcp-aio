# agent-env documentation

`agent-env` is one MCP server that gives an AI agent a place to work: durable **memory**, reusable **skills**, **file tools** over a project, a **command sandbox**, a **headless browser**, a **trace log of every session**, **handovers** between sessions, **Docker hosting** for the apps it builds, **Cloudflare Pages** for the static sites it publishes and **Cloudflare DNS** to put them on a custom hostname, and **AI inference** through OpenAI, Anthropic, Gemini, Ollama or an OpenAI-compatible gateway. A local **dashboard** shows the same data to the human, and mints scoped tokens for other agents.

Everything is plain files on disk, so a human can read, back up, diff or delete any of it with normal tools.

Start here:

| Document | Read it for |
| --- | --- |
| [Getting started](getting-started.md) | Install, build, register with a host, first session in five minutes |
| [First session](first-session.md) | The one path from nothing to a working session — register, `briefing`, `memory_set`, read it back, `handover_save` — and the two failures worth telling apart |
| [Configuration](configuration.md) | Every environment variable, the on-disk layout, multiple projects |
| [Dashboard](dashboard.md) | The console, tokens and scopes, traces, handovers, the HTTP API |
| [Memory](memory.md) | Ranking, snippets, the export/import archive and the search benchmark |
| [Sharing knowledge](sharing.md) | One knowledge store for several agents: attribution, concurrent writes, shared folders, git |
| [Imported skills and tools](sources.md) | Pull skills from GitHub, git, JSON catalogs and skills.sh, and find MCP tool servers with a registration snippet |
| [Hosting apps](apps.md) | Docker hosting: build, run, compose, ports, logs, cleanup |
| [Cloudflare Pages](pages.md) | Publish a built static site to Cloudflare Pages, read a project's deployments, roll a bad publish back and attach a custom domain: credentials, the upload flow, limits, what is tested |
| [Cloudflare DNS](dns.md) | The zones a token can see, reading records, creating the CNAME a Pages custom domain needs, deleting one, the console tab, errors and limits |
| [Verifying hosting](hosting.md) | The real-Docker check for `app_deploy`: how to run it, what each result proves |
| [Browsing pages](browser.md) | The headless browser: install, `browser_open`, screenshots, limits |
| [AI inference](ai.md) | OpenAI, Anthropic, Gemini, Ollama and OpenAI-compatible gateways: chat, `stream: true`, `ai_embeddings`, keys, errors, limits |
| [AI assistance](assist.md) | `ai_summarize`, `diff_review`, `commit_message`, `explain_error` and `changelog_draft`: what the local modes do with no key, the same five through a model, and the console's Assist tab |
| [Git](git.md) | The read-only git tools: status, diff, log, branches, and what they refuse |
| [Long-running processes](processes.md) | Start a background process, read its logs by offset, stop it, and the limits |
| [Coordination](coordination.md) | Leases on tasks (`task_claim`, renew, release, takeover) and messages between agent labels (`agent_inbox`) |
| [Tool reference](tools.md) | All 88 tools: arguments, returns, errors, annotations |
| [Context budget](context-budget.md) | Estimated token cost of tool output, `usage_report`, and how to reduce it |
| [Resources and prompts](resources-and-prompts.md) | `agentenv://` resources and the `briefing` prompt |
| [Security](security.md) | What is contained, what is not, and how to run it safely |
| [Integrations](integrations.md) | Claude Code, Claude Desktop, Cursor, VS Code, custom clients |
| [Architecture](architecture.md) | Module map, storage formats, design decisions |
| [Troubleshooting](troubleshooting.md) | Symptom → cause → fix |
| [Releasing](releasing.md) | The `v*` tag that publishes to npm: OIDC trusted publishing, the first release through `NPM_TOKEN`, and every setting the npm side needs |
| [Roadmap](roadmap.md) | What ships next, milestone by milestone, and what proves each one |

For the short version, see the [README](../README.md).

## At a glance

```
agent-env-mcp-server/
  dist/index.js          built server (stdio) and dashboard (HTTP)
  docs/                  this documentation
  src/                   TypeScript source
  scripts/smoke.mjs      end-to-end test over stdio, HTTP, a stand-in Docker CLI and a stand-in Cloudflare API
  scripts/verify-hosting.mjs  the same hosting path against a real Docker daemon
  mcp.example.json       copy-paste host registration
```

Quick commands:

```sh
npm install
npm run build          # tsc -> dist/
npm test               # build + end-to-end smoke test
npm run verify:docs    # links, anchors and the tool counts the docs state
npm run verify:registry # server.json against package.json, offline: mcpName, name, both versions, registryType
npm run verify:install # pack, install in an empty folder, walk the documented first session
npm run verify:hosting # real Docker: build, URL, logs, stop/start, compose (exit 2 = no daemon)
npm run setup          # test, then print host registration snippets
node dist/index.js --check         # browser, Docker and toolchains: ready or missing
npm start              # run the MCP server on stdio
node dist/index.js --ui            # the dashboard on http://127.0.0.1:4319
node dist/index.js --token-create "my-agent"
node dist/index.js --help
```
