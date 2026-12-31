# agent-env MCP server

> **Start with the gateway profile.** `config <host>` now generates `--profile gateway` (4 meta-tools) with a `_comment` that shows how to widen to `--profile coding` or `--profile full`. Start cheap; widen only when the task needs the larger tool set. See `docs/tool-discovery.md` in the console for the measured cost of full tasks.
>
> Every tool the host lists is paid for before the first question. Connect `gateway` for hosts with a small context budget or routed discovery, `minimal` or `coding` for daily coding work, `orchestrator` for multi-step work, `research` and `ops` for their jobs, and `full` only when a host really needs everything. `gateway` needs `tool_search` called first, so it costs one extra round trip per unfamiliar tool. Measured `tools/list` costs (2026-12-21), full table and reproduction command with `--profile` are in `console/docs/profile-token-cost.md` in the repository.

An MCP server that gives an AI agent a complete working environment — **memory**, **skills**, **file tools**, a **command sandbox**, **background processes** that outlive the call that started them, a **headless browser** with **browser-free page reading**, an **encrypted secret store** with authenticated HTTP calls, **AI inference** across OpenAI, Anthropic, Gemini, a local Ollama and OpenAI-compatible gateways, a **shared task plan**, a **session trace log**, **handovers**, **Docker hosting** for the apps it builds, **Cloudflare Pages** for the static sites it publishes and rolls back, and **Cloudflare DNS** for the CNAME that puts a site on a custom hostname, changed in place when the target moves — plus a local **dashboard** for the human on the other side: live traces, analysis, handovers, hosted apps and scoped tokens for other agents. Every tool result is measured for estimated token cost, and `usage_report` turns that record into cheaper next calls.

Skills and MCP tool servers can also be imported on demand — from GitHub repositories, any git remote, a JSON catalog, the skills.sh search catalog and the official MCP registry — so a procedure or a capability that already exists somewhere is one call away instead of a new integration.

One process for the agent (stdio), one for you (HTTP on loopback). Everything is stored as plain files you can inspect.

Built on the MCP TypeScript SDK v2 (`@modelcontextprotocol/server`) and the 2026-07-28 spec, over stdio.

## Quickstart

**Not on npm yet.** `agent-env-mcp-server` 0.2.0 is packed and tested, but the registry has no such release, so every `npx agent-env-mcp-server …` line answers `E404` today. The block below runs the same server from this repository and marks which half works now; after the release is published the `npx` lines work as written, nothing is installed globally, and `npx` fetches the package into its cache and runs the command you asked for.

```sh
npm install --global agent-env-mcp-server   # after the npm release is published
agent-env-mcp --version                     # agent-env 0.2.0
agent-env-mcp --check                       # what this machine can actually run
```

`agent-env-mcp --ui` starts the dashboard on http://127.0.0.1:4319.

**Not on npm yet.** `agent-env-mcp-server` 0.2.0 is built, packed and tested,
but the registry has no release, so `npm view agent-env-mcp-server version`
answers `E404` today. Until then the same three commands work from a checkout:
`cd agent-env-mcp-server && npm ci && npm run build`, then
`node dist/index.js --version`, `--check` and `--ui`. A global install from the
packed archive is proven in CI, and the owner's publish path is in
[releasing](https://github.com/LukaszZAtos/mcp-aio/blob/main/agent-env-mcp-server/docs/releasing.md).

No-config setup recipe: `GET https://your-server.example/.well-known/mcp-setup.json`
needs no token and returns the endpoint, OAuth 2.1 metadata, default profile
`gateway`, scope `mcp:call`, resources and next steps. The standalone server
also serves the same JSON without network access as the MCP resource
`agentenv://setup` (listed in `resources/list`, base URL from `APP_URL` or
`AGENT_ENV_DEPLOY_URL`, version from this package), and the remote Server Card
points to the recipe in `_meta["io.github.LukaszZAtos/setup"]`.

Remote OAuth entry (recommended; no token needed, the host opens the browser
consent page on first use):

```json
{
  "mcpServers": {
    "mcp-aio": {
      "type": "http",
      "url": "https://your-server.example/mcp?profile=gateway"
    }
  }
}
```

Local stdio entry (alternative, requires the npm release or the offline
tarball install below):

```json
{
  "mcpServers": {
    "mcp-aio": {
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

`-y` skips the one-time install prompt, which a host cannot answer. This route needs the release on npm — `npm view agent-env-mcp-server version` names it, and answers `E404` until then. Until that day, register the checkout instead: `node dist/index.js --print-host-config all`, run from `agent-env-mcp-server/`, prints a `node` snippet with an absolute path to `dist/index.js` — the same registration `npx` prints once the package is published. [Install as a package](https://github.com/LukaszZAtos/mcp-aio/blob/main/agent-env-mcp-server/README.md#install-as-a-package) is the offline route.

Next: [First session](https://github.com/LukaszZAtos/mcp-aio/blob/main/agent-env-mcp-server/docs/first-session.md). One host, one path from an empty machine to a session that remembers — register the server, open the `briefing`, save a note, read it back, leave a handover — and what to check when the server did not register instead of a tool refusing.

## Quickstart from a source checkout

Node.js 20 or newer and npm are the only prerequisites for the console. From this folder:

```sh
npm ci                     # installs exactly what package-lock.json records
npm run build              # tsc -> dist/

mkdir -p .agent-env
node -e "process.stdout.write(require('crypto').randomBytes(32).toString('hex')+'\n')" \
  > .agent-env/ui-token    # fixed dashboard admin token, never committed
chmod 600 .agent-env/ui-token

AGENT_ENV_UI_TOKEN="$(cat .agent-env/ui-token)" node dist/index.js --ui
```

Open `http://127.0.0.1:4319`. The page starts on the **Connect** gate: paste the token you wrote to `.agent-env/ui-token` (`.agent-env/` is ignored by git). You then land on Overview, which calls `/api/me`, `/api/overview` and `/api/capabilities` on that origin.

`AGENT_ENV_UI_TOKEN` is read from the environment, not from the file — the file is only where you keep it. Without the variable, a first start with no admin token in `./.agent-env/tokens.json` prints one token once; copy it then, because only its hash is stored. `--host` and `--port` override `AGENT_ENV_UI_HOST` and `AGENT_ENV_UI_PORT` for that run; `--host 0.0.0.0` is what a dev preview, port-forward or reverse proxy needs.

A session token lives in the tab's `sessionStorage`, which is per origin: `localhost:4319`, `127.0.0.1:4319` and a proxy hostname each need the token pasted once. Behind a proxy, open the proxy's origin; the page's API calls are relative, so they follow it. More: [Getting started](https://github.com/LukaszZAtos/mcp-aio/blob/main/agent-env-mcp-server/docs/getting-started.md#3-quickstart-from-this-checkout) and [Dashboard](https://github.com/LukaszZAtos/mcp-aio/blob/main/agent-env-mcp-server/docs/dashboard.md#first-start-from-nothing).

## What is inside

| Group | Tools | What it is for |
| --- | --- | --- |
| Memory | `memory_set`, `memory_get`, `memory_search`, `memory_list`, `memory_delete`, `memory_export`, `memory_import` | Durable notes with tags, append mode and per-write attribution, shared by every agent using this environment. Search ranks an exact key above a tag and a tag above the body, returns a 200-character snippet and needs every word to match; an export is one real `.tar.gz` with a manifest. |
| Skills | `skill_create`, `skill_list`, `skill_read`, `skill_delete` | Named procedures stored as `SKILL.md` plus optional template files. One shared library, with the agents that wrote and revised each skill. |
| Sources | `source_list`, `source_add`, `source_remove`, `skill_browse`, `skill_import`, `skill_sync`, `tool_search` | Remote catalogs: browse a GitHub repo, git remote, JSON index or skills.sh, pull a skill with its files and provenance, re-sync it later, and find MCP tool servers with a ready host-registration snippet. |
| Files | `fs_list`, `fs_read`, `fs_write`, `fs_edit`, `fs_grep`, `fs_delete` | Workspace-scoped file work: line numbers, targeted replace, regex search that skips binaries and `node_modules`. |
| Git | `git_status`, `git_diff`, `git_log`, `git_branch` | Read the repository the workspace lives in: branch, ahead/behind, staged and unstaged paths, a capped diff, history and branches. Read-only on purpose, so committing stays a command the user can see. |
| Processes | `proc_start`, `proc_list`, `proc_logs`, `proc_stop` | Start a dev server, a watch build or a database in the background with argv and no shell, read its stdout and stderr from an offset, and stop it with SIGTERM then SIGKILL. The registry lives in the server process and stops with it. |
| Sandbox | `sandbox_exec`, `sandbox_info`, `sandbox_reset` | Run a shell line with a timeout, a minimal environment and output caps. |
| Traces | `trace_record`, `trace_query`, `trace_analyze`, `usage_report` | Every tool call is traced automatically, with the size and estimated tokens of its output; these record extra steps, read or analyse the log, and turn measured usage into cheaper next calls. |
| Handovers | `handover_save`, `handover_list`, `handover_read` | The note one session leaves for the next: done, next, blockers, artifacts. |
| Tokens | `token_create`, `token_list`, `token_revoke` | Scoped tokens for the dashboard API; secrets are stored hashed and shown once. |
| Apps | `app_deploy`, `app_list`, `app_logs`, `app_control`, `app_remove` | Host a web app or anything else in Docker: build a Dockerfile, run an image or a compose file, publish a port and get a URL. |
| Pages | `pages_deploy`, `pages_list`, `pages_deployments`, `pages_rollback`, `pages_domains`, `pages_domain_add`, `pages_domain_remove`, `pages_remove` | Publish a built static site to Cloudflare Pages with its Direct Upload API: `https://<project>.pages.dev`, project list, deployment history, rollback of a bad publish, custom domains, delete. No wrangler, no Git repository. |
| DNS | `dns_zones`, `dns_records`, `dns_record_create`, `dns_record_update`, `dns_record_delete` | Cloudflare DNS on the same token: the zones the account holds, a zone's records, the CNAME a Pages custom domain needs, changing an existing record with `confirm: true`, and deleting one. |
| Browser | `browser_open`, `browser_screenshot` | Load a URL in a headless Chromium-family browser: rendered text, title, links and HTTP status, or a PNG. Works without root — unpack the libraries, see [Browsing pages](https://github.com/LukaszZAtos/mcp-aio/blob/main/agent-env-mcp-server/docs/browser.md#running-without-root). |
| Web | `web_fetch` | Read any page as text without a browser: title, text, absolute links, HTTP status. The cheap default for docs and APIs; `browser_open` is for pages that need JavaScript. |
| Tasks | `task_add`, `task_update`, `task_list`, `task_remove`, `task_claim`, `task_release` | One plan shared by every agent: todo, doing, done, dropped. It survives the context window and shows up on the console's Tasks tab. `task_claim` leases a task for a while so two agents do not work on the same one; a live lease refuses the other agent, an expired one is taken over, and claiming again renews. |
| Inbox | `agent_inbox` | Short messages between agent labels: send, list (unread/read/all), mark read. Each label reads only its own mail; the file survives restarts. |
| Secrets | `secret_set`, `secret_list`, `secret_remove` | API keys encrypted with AES-256-GCM at rest, listed by name and length only. Values are at least 8 characters, the shortest the redaction filter is trusted to catch. Every string the server returns — tool result, resource, prompt, listing metadata, trace, log line, API response — has a stored value replaced with `«redacted:name»`; binary payloads such as screenshots are not text and are passed through unchanged. |
| HTTP | `http_request` | One request of any method with `{{secret:name}}` resolved in headers or body inside this process; the answer comes back with the value replaced by `«redacted:name»`. |
| AI inference | `ai_providers`, `ai_models`, `ai_chat`, `ai_embeddings` | Ask OpenAI, Anthropic, Google Gemini, a local Ollama or any OpenAI-compatible gateway with one call shape, optionally streaming the reply as progress with `stream: true`; embed texts with `ai_embeddings` where the family offers it (Anthropic does not, and says so). Keys come from the environment or the encrypted store; every reply carries its token usage. |
| AI assistance | `ai_summarize`, `diff_review`, `commit_message`, `explain_error`, `changelog_draft` | Condense a text, review a diff, write a commit message, explain a failure and draft release notes. Each runs locally with no key and no network — sentences are selected, added lines are checked for leftovers, the stack trace is parsed and its frames resolved on disk, commit subjects are grouped — and each sends the same input to a named provider and model when you want it written instead. The console's **Assist** tab runs all five. |
| Environment | `env_overview`, `env_check` | "Where am I, what do I have, what are the limits" and "what can this machine actually run". |

Knowledge is shared, not per-session: two agents pointed at the same `AGENT_ENV_HOME` read and write the same memory, skills and handovers, each record says which agent wrote it, and concurrent appends are locked so no line is lost. Details: [Sharing knowledge](https://github.com/LukaszZAtos/mcp-aio/blob/main/agent-env-mcp-server/docs/sharing.md).

88 tools. Resources: `agentenv://manual` (how to work here), `agentenv://setup` (the same connection recipe as `GET /.well-known/mcp-setup.json`), `agentenv://memory/{key}`, `agentenv://skills/{name}`. Prompt: `briefing` — opens a session with roots, the plan, the secret names (never values), the newest handovers, relevant memories, skills, the workspace top level and the working rules.

## The dashboard

```sh
cd agent-env-mcp-server                 # the folder that owns the data (.agent-env)
node dist/index.js --ui                 # http://127.0.0.1:4319; --port and --host to change it
```

With no data yet, the first start creates `AGENT_ENV_HOME` (default `./.agent-env` in the current directory) and prints an admin token **once**:

```
agent-env console 0.2.0
  url        http://127.0.0.1:4319
  roots      memory=/path/to/.agent-env/memory
             traces=/path/to/.agent-env/traces
             handovers=/path/to/.agent-env/handovers
  admin      created now, shown once below
  token      aenv_1a2b3c4d_5e6f...
             paste it into the page. It is stored hashed, so copy it now.
  agents     agent-env-mcp --token-create "my-agent"
  stop       Ctrl+C
```

Copy the `token` line into the page's Connect form; it stays in that tab's `sessionStorage`. Only its SHA-256 is stored, so a later start does not print it again — if you missed it, mint another admin token with `node dist/index.js --token-create "dashboard" --role admin` (or delete `$AGENT_ENV_HOME/tokens.json` to reset every token). For a token that survives restarts without the one-time print, use the [quickstart](https://github.com/LukaszZAtos/mcp-aio/blob/main/agent-env-mcp-server/README.md#quickstart-from-a-source-checkout); `sessionStorage` is per origin, so a proxy hostname needs the token pasted again there.

| Tab | What it answers |
| --- | --- |
| Overview | how many sessions, calls, failures, notes, skills, handovers and tokens exist, and where everything lives |
| Traces | what ran, when, in which session, how long, and whether it failed — live, every 5 s |
| Analysis | error rate, p50/p95, the slowest tool, the failure hotspots, a daily timeline, and which sessions never wrote a handover |
| Handovers | what the last session promised to do next |
| Tasks | the shared plan: open, in progress, done, dropped, with one click to move a task and a form to add or remove one (`admin`) |
| Secrets | stored names, descriptions, lengths and ages, with a form to add one and a delete button | store and delete (`admin`), values always masked |
| Tokens | who holds a token, what it may do, when it was last used — and a form to mint or revoke |
| Apps | Docker engine state and every hosted app: status, URL, image, ports, logs, start/stop/remove |
| Pages | every Cloudflare Pages project on the account, its latest deployment and the folder a deploy from this home came from; publish a built folder, read a project's deployment history, roll production back to an earlier deployment, attach or detach a custom domain, or delete a project, with the API token never shown |
| Memory / Skills | the library, with delete |
| Sources | the skill and tool catalogs, with a panel that browses a source and imports a skill without an agent |

The same data is a JSON API, so a script or another agent can use it:

```sh
curl -s -H "Authorization: Bearer $TOKEN" http://127.0.0.1:4319/api/analysis

curl -s -X POST http://127.0.0.1:4319/api/traces \
  -H "Authorization: Bearer $TOKEN" -H 'content-type: application/json' \
  -d '{"sessionId":"ci-1042","name":"npm test","status":"ok","durationMs":4213}'
```

Scopes: `traces:read`, `traces:write`, `handovers:read`, `handovers:write`, `memory:read` (memory, skills, tasks, secret names), `apps:read`, `apps:write`, `dns:read`, `dns:write`, `admin`. Full detail: [Dashboard](https://github.com/LukaszZAtos/mcp-aio/blob/main/agent-env-mcp-server/docs/dashboard.md).

## Documentation

| Document | Read it for |
| --- | --- |
| [Getting started](https://github.com/LukaszZAtos/mcp-aio/blob/main/agent-env-mcp-server/docs/getting-started.md) | Install, register, first session, first handover |
| [First session](https://github.com/LukaszZAtos/mcp-aio/blob/main/agent-env-mcp-server/docs/first-session.md) | The one path from an empty machine to a working session: register with Claude Code, `briefing`, `memory_set`, read it back, `handover_save` — and how to tell a server that never started from a tool that refused |
| [Configuration](https://github.com/LukaszZAtos/mcp-aio/blob/main/agent-env-mcp-server/docs/configuration.md) | Every environment variable, on-disk layout, multiple projects |
| [Dashboard](https://github.com/LukaszZAtos/mcp-aio/blob/main/agent-env-mcp-server/docs/dashboard.md) | The console, tokens and scopes, traces, handovers, the HTTP API |
| [Memory](https://github.com/LukaszZAtos/mcp-aio/blob/main/agent-env-mcp-server/docs/memory.md) | Ranking, snippets, the export/import archive and the search benchmark |
| [Sharing knowledge](https://github.com/LukaszZAtos/mcp-aio/blob/main/agent-env-mcp-server/docs/sharing.md) | One store for several agents: attribution, concurrent writes, shared folders, git |
| [Imported skills and tools](https://github.com/LukaszZAtos/mcp-aio/blob/main/agent-env-mcp-server/docs/sources.md) | Source registry: browse, import, re-sync, provenance, MCP tool search, air-gapped catalogs |
| [Hosting apps](https://github.com/LukaszZAtos/mcp-aio/blob/main/agent-env-mcp-server/docs/apps.md) | Docker hosting: build, run, compose, ports, logs, cleanup |
| [Cloudflare Pages](https://github.com/LukaszZAtos/mcp-aio/blob/main/agent-env-mcp-server/docs/pages.md) | Publishing a static site, reading its deployments, rolling a bad publish back and attaching a custom domain: credentials, the Direct Upload flow, limits, what the tests prove |
| [Cloudflare DNS](https://github.com/LukaszZAtos/mcp-aio/blob/main/agent-env-mcp-server/docs/dns.md) | Zones, records, creating the CNAME a Pages custom domain needs, deleting one: credentials, the console tab, limits, what the tests prove |
| [Verifying hosting](https://github.com/LukaszZAtos/mcp-aio/blob/main/agent-env-mcp-server/docs/hosting.md) | The real-Docker check for `app_deploy`: how to run it, what each result proves |
| [Browsing pages](https://github.com/LukaszZAtos/mcp-aio/blob/main/agent-env-mcp-server/docs/browser.md) | The headless browser: install, browser_open, screenshots, limits |
| [AI inference](https://github.com/LukaszZAtos/mcp-aio/blob/main/agent-env-mcp-server/docs/ai.md) | Chat, streaming and embeddings per provider, keys, errors, limits, what is tested |
| [Git](https://github.com/LukaszZAtos/mcp-aio/blob/main/agent-env-mcp-server/docs/git.md) | The read-only git tools: status, diff, log, branches, and what they refuse |
| [Long-running processes](https://github.com/LukaszZAtos/mcp-aio/blob/main/agent-env-mcp-server/docs/processes.md) | Start a background process, read its logs by offset, stop it, and the limits |
| [Coordination](https://github.com/LukaszZAtos/mcp-aio/blob/main/agent-env-mcp-server/docs/coordination.md) | Leases on tasks and mail between agents: the model, the limits, what expires |
| [AI assistance](https://github.com/LukaszZAtos/mcp-aio/blob/main/agent-env-mcp-server/docs/assist.md) | Local summaries, diff review and commit messages, and the same three through a model |
| [Tool reference](https://github.com/LukaszZAtos/mcp-aio/blob/main/agent-env-mcp-server/docs/tools.md) | All 88 tools: arguments, returns, errors |
| [Context budget](https://github.com/LukaszZAtos/mcp-aio/blob/main/agent-env-mcp-server/docs/context-budget.md) | What a tool result costs in tokens, `usage_report`, and how to spend less |
| [Resources and prompts](https://github.com/LukaszZAtos/mcp-aio/blob/main/agent-env-mcp-server/docs/resources-and-prompts.md) | `agentenv://` resources, the `briefing` prompt |
| [Security](https://github.com/LukaszZAtos/mcp-aio/blob/main/agent-env-mcp-server/docs/security.md) | What is contained, what is not |
| [Integrations](https://github.com/LukaszZAtos/mcp-aio/blob/main/agent-env-mcp-server/docs/integrations.md) | Claude Code, Claude Desktop, Cursor, VS Code, custom clients |
| [Architecture](https://github.com/LukaszZAtos/mcp-aio/blob/main/agent-env-mcp-server/docs/architecture.md) | Modules, storage formats, trade-offs |
| [Roadmap](https://github.com/LukaszZAtos/mcp-aio/blob/main/agent-env-mcp-server/docs/roadmap.md) | What ships next, milestone by milestone, and what proves each one |
| [Troubleshooting](https://github.com/LukaszZAtos/mcp-aio/blob/main/agent-env-mcp-server/docs/troubleshooting.md) | Symptom → cause → fix |
| [Releasing](https://github.com/LukaszZAtos/mcp-aio/blob/main/agent-env-mcp-server/docs/releasing.md) | The `v*` tag that publishes to npm: OIDC trusted publishing, the first release through `NPM_TOKEN`, the registry remote and AI Catalog entry, and every setting the npm side needs |

## Install as a package

The offline route behind the published `npx` quickstart: build the tarball once, then install it anywhere — this works today, with no registry release. The installed copy runs from its own `node_modules` — the MCP SDK and Zod arrive as dependencies — and never reaches back into this repository.

```sh
cd agent-env-mcp-server
npm install
npm pack                                   # -> agent-env-mcp-server-0.2.0.tgz

mkdir -p "$HOME/agent-env"
cd "$HOME/agent-env"
npm init -y
npm install /path/to/agent-env-mcp-server-0.2.0.tgz

./node_modules/.bin/agent-env-mcp --version
./node_modules/.bin/agent-env-mcp --help
./node_modules/.bin/agent-env-mcp --check
./node_modules/.bin/agent-env-mcp --print-config
./node_modules/.bin/agent-env-mcp --print-host-config all
./node_modules/.bin/agent-env-mcp --token-create "my-agent"
./node_modules/.bin/agent-env-mcp --ui
```

Those commands, the full stdio session (tools, resources, prompt) and the dashboard API are checked by the end-to-end suite that ships in the tarball.

## From a source checkout (contributors)

```sh
cd agent-env-mcp-server
npm install
npm run build         # tsc -> dist/
npm test              # build + 557 end-to-end checks over stdio and HTTP
npm run verify:docs   # every doc link, anchor and tool count, checked against src/tools/env.ts
npm run verify:install # pack, install into an empty folder, then walk the documented first session
npm run verify:hosting # real Docker daemon: deploy, URL, logs, stop/start, compose (exit 2 = no daemon)
npm run setup         # build, test, then print host registration snippets
node dist/index.js --help
```

`npm test` starts the built server over stdio and exercises every tool group, the resources and the prompt, then starts the dashboard on a free port and checks its page, its auth and its API — all against a temporary home directory, so it never touches real data. `AGENT_ENV_MCP_BIN=<path to installed dist/index.js> npm run smoke` runs the same suite against an installed copy.

## Register it with a host

The installer detects the host, prefers the remote OAuth URL and writes only
with `--apply` (dry-run is the default):

```sh
node dist/index.js setup --print --json                 # no host: candidates
node dist/index.js setup --host claude-code --apply     # documented CLI command
node dist/index.js setup --host cursor --apply --json   # JSON merge, no token
node dist/index.js doctor --host claude-code            # entry present + endpoint
```

Supported hosts: `claude-code`, `codex`, `cursor`, `vscode`, `windsurf`,
`gemini-cli`, `copilot-cli`, `goose`, `inspector`, `claude-desktop`, `zed`,
`continue`, `hermes`, `kiro`. A token value is never
accepted or written (`--token` is rejected; `--token-env <VAR>` writes only an
environment reference). `npx agent-env-mcp-server ...` works only after the npm
release is published; until then run `node dist/index.js ...` from this folder
or `node console/bin/entrypoint.mjs ...` from the console checkout.

Print the exact snippet for your host (from the installed folder, or
`node dist/index.js ...` in a source checkout):

```sh
./node_modules/.bin/agent-env-mcp --print-host-config claude-code   # or codex, cursor, vscode, windsurf, gemini-cli, copilot-cli, goose, inspector, claude-desktop, zed, continue, hermes, kiro, json, all
node dist/index.js config cursor --oauth                # remote URL + OAuth
```

Claude Code (OAuth first; run `/mcp` or `claude mcp login mcp-aio` to approve):

```sh
claude mcp add --transport http mcp-aio "https://your-server.example/mcp?profile=gateway" --scope project
```

Local stdio alternative:

```sh
claude mcp add mcp-aio -- node /absolute/path/agent-env-mcp-server/dist/index.js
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
| `AGENT_ENV_TRACES_DIR` | `$AGENT_ENV_HOME/traces` | Append-only trace log |
| `AGENT_ENV_HANDOVERS_DIR` | `$AGENT_ENV_HOME/handovers` | One handover per session |
| `AGENT_ENV_TOKENS_FILE` | `$AGENT_ENV_HOME/tokens.json` | Token metadata (hashes only) |
| `AGENT_ENV_TRACE_RETENTION` | `5000` | Trace events kept in the log |
| `AGENT_ENV_STORAGE_BACKEND` | `auto` | Derived SQLite index (`auto`/`sqlite`/`json`; JSON fallback on Node 20) |
| `AGENT_ENV_WORKSPACE_DIR` | current directory | Project the `fs_*` tools work on |
| `AGENT_ENV_AGENT_LABEL` | `local` | Label written into every trace |
| `AGENT_ENV_SHELL` | `bash` (`powershell.exe` on Windows) | Shell for `sandbox_exec` |
| `AGENT_ENV_COMMAND_TIMEOUT_MS` | `30000` | Default command timeout, max 5 minutes |
| `AGENT_ENV_MAX_OUTPUT_CHARS` | `20000` | Output cap per tool result |
| `AGENT_ENV_MAX_PROCESSES` | `8` | Background processes kept alive at once |
| `AGENT_ENV_PROCESS_LOG_CHARS` | `200000` | Characters of stdout+stderr kept per process |
| `AGENT_ENV_ALLOW_UNSAFE_COMMANDS` | unset | `1` lifts the destructive-command guard |
| `AGENT_ENV_UI_HOST` | `127.0.0.1` | Dashboard bind address |
| `AGENT_ENV_UI_PORT` | `4319` | Dashboard port (`0` picks a free one) |
| `AGENT_ENV_UI_TOKEN` | unset | Fixed dashboard admin token, for CI |
| `AGENT_ENV_DOCKER` | `docker` | Docker CLI for `app_*`; a command line is allowed (`"sudo docker"`, `podman`) |
| `AGENT_ENV_APPS_FILE` | `$AGENT_ENV_HOME/apps.json` | Registry of hosted apps |
| `AGENT_ENV_APPS_DIR` | `$AGENT_ENV_HOME/apps` | Per-app env files, mode `0600` |
| `AGENT_ENV_DOCKER_TIMEOUT_MS` | `120000` | Build and pull timeout, max 15 minutes |
| `AGENT_ENV_PUBLIC_HOST` | `localhost` | Hostname used in the URL of an app published on `0.0.0.0` |
| `AGENT_ENV_BROWSER` | auto-detect | Browser CLI for `browser_*`; a command line is allowed |
| `AGENT_ENV_BROWSER_DIR` | `$AGENT_ENV_HOME/browser` | Default folder for screenshots |
| `AGENT_ENV_BROWSER_TIMEOUT_MS` | `30000` | Page render and screenshot timeout, max 120000 |
| `AGENT_ENV_SOURCES_FILE` | `$AGENT_ENV_HOME/sources.json` | Source registry (skills and tool catalogs) |
| `AGENT_ENV_SOURCES_CACHE_DIR` | `$AGENT_ENV_HOME/sources` | Cached remote listings and shallow git clones |
| `AGENT_ENV_GITHUB_API` | `https://api.github.com` | GitHub API base (Enterprise, mirror) |
| `AGENT_ENV_GITHUB_RAW` | `https://raw.githubusercontent.com` | GitHub raw base |
| `AGENT_ENV_GITHUB_TOKEN` | unset | Raises the GitHub limit from 60 to 5000 requests an hour, and reaches private repositories |
| `AGENT_ENV_SKILLS_SH_API` | `https://skills.sh/api` | skills.sh search base |
| `AGENT_ENV_MCP_REGISTRY` | `https://registry.modelcontextprotocol.io` | MCP registry base |
| `AGENT_ENV_FETCH_TIMEOUT_MS` | `30000` | Timeout for one catalog request, 2000-120000 |
| `AGENT_ENV_SOURCE_MAX_SKILLS` | `200` | Skills listed per source |
| `AGENT_ENV_SOURCE_MAX_FILES` | `20` | Extra files imported per skill |
| `AGENT_ENV_REQUIRED_TOOLS` | `node` | Comma list that must exist for `env_check` and `--check` to report ok |
| `AGENT_ENV_TOOL_GROUPS` | unset (every group) | Comma list of groups to expose; a hidden tool costs no context and cannot be called. See [Context budget](https://github.com/LukaszZAtos/mcp-aio/blob/main/agent-env-mcp-server/docs/context-budget.md#the-manifest-is-part-of-the-budget) |

That table is the short list most people set. Every variable, with its default and range — the task plan and inbox files, the secret store and its key, Cloudflare Pages and DNS credentials, the AI providers, base URLs, keys and embeddings models, the web-fetch cap and the catalog limits — is in [Configuration](https://github.com/LukaszZAtos/mcp-aio/blob/main/agent-env-mcp-server/docs/configuration.md#variables). `node dist/index.js --print-config` prints the resolved values (the UI token and the secret-store key are shown as `[set]`, never in clear).

## Layout on disk

```
$AGENT_ENV_HOME/
  memory/project-stack.json      # one JSON file per note
  skills/release-checklist/
    SKILL.md                     # frontmatter + instructions
    templates/notes.md           # optional extra files
  sandbox/                       # scratch space, HOME for commands
  traces/events.jsonl            # one JSON event per line
  handovers/s_mx6inl_9a1b2c.json # one handover per session
  tokens.json                    # labels, scopes, SHA-256 hashes
  sources.json                   # source registry: kind, target, path, ref, last sync
  sources/anthropics-skills.json # cached listing of one source
  sources/git/acme-gitlab/repo/  # shallow clone of a git source
  apps.json                      # hosted apps: image, ports, URL, env names
  apps/preview.env               # environment for one app, mode 0600
```

## How it is built

```
src/
  index.ts        entry point, CLI (stdio server, dashboard, tokens), signals
  config.ts       every root and limit, from environment variables
  manual.ts       the manual resource and initialize instructions
  resources.ts    agentenv:// resources (manual, setup, memory, skills)
  prompts.ts      the briefing prompt
  hostconfig.ts   --print-host-config snippets per host
  apps/manager.ts Docker hosting: build, run, compose, ports, logs, cleanup
  sources/        github, git, url/index, skills.sh and MCP registry adapters, cache policy
  store/          memory, skills, sources, traces, handovers, tokens, apps
  tools/          memory, skills, sources, workspace, sandbox, traces, handovers, tokens, apps, env
  ui/             page.ts (one self-contained document), server.ts (JSON API + auth)
  lib/            path guard, atomic writes, exec, docker CLI, output caps, command guard, tracing, setup recipe
```

## Try it in one message

After registering, ask the agent:

> Run env_overview, then save to memory that this project is Bun + Vite, and finish with a handover.

You get `env_overview` → `memory_set` → `handover_save`; the notes land in `$AGENT_ENV_HOME/memory/project-stack.json` and the handover in `$AGENT_ENV_HOME/handovers/`. Start `--ui` and both are on screen, next to the traces of every call that produced them.

## Safety

- **Path containment.** Every path argument is relative and resolved inside its root; absolute paths and `../` escapes are refused with an explicit error. Listing and search never follow symlinks.
- **Atomic writes.** Notes, handovers, tokens and files are written to a temp sibling and renamed, so a crash cannot leave a half-written record.
- **No environment leakage.** Commands get `PATH`, `HOME` (inside the sandbox), `TMPDIR`, `TERM`, `LANG`, `AGENT_ENV_*` and whatever you pass in `env`. Host tokens are not forwarded.
- **One filter, every way out.** Stored secret values are replaced with `«redacted:name»` in tool results, `resources/read` contents, prompt text, the titles and descriptions of both listings, the trace log, every log line and every dashboard API response; MCP has a single filtered door (`src/lib/outbound.ts`), so a new channel cannot bypass it. The registry is refreshed from the store before each of those, including after another process wrote it. Argument summaries also replace anything whose key looks like a token, secret or password; tool output is never stored. The store refuses values shorter than 8 characters so no stored value can be one the filter misses — that floor is a heuristic, and binary payloads (screenshots, blobs) are not text and pass through.
- **Dashboard tokens.** Secrets are stored as SHA-256 hashes, shown once, compared in constant time, and scoped per endpoint; the console binds to loopback by default.
- **Timeouts and guards.** The whole process group is killed when `timeout_ms` runs out, and host-destroying commands are refused unless `AGENT_ENV_ALLOW_UNSAFE_COMMANDS=1`.
- **The sandbox is a directory, not a container.** A command that deliberately walks the filesystem still can, within your user's permissions. Run the server as a user with only the access you want an agent to have.
- **The browser opens the pages it is asked to.** Only `http://` and `https://`, one page per call, in an empty temporary profile that never sees your own cookies or passwords. Page bodies are not traced. A page can still say anything, so treat what it returns as data.
- **Docker hosting is Docker.** `app_deploy` runs the Docker CLI, so it can do what the Docker socket allows: publish ports, mount workspace folders, run privileged images. Every call is either a documented argument or a validation failure; there is no shell in the path, and app names, image tags, env keys and ports are checked before they reach Docker. See [Hosting apps](https://github.com/LukaszZAtos/mcp-aio/blob/main/agent-env-mcp-server/docs/apps.md#what-it-does-not-do) for the limits.
