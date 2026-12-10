# agent-env

**An MCP server that gives a coding agent a place to work — and a console for the human watching it.**

`agent-env` gives an agent durable **memory**, reusable **skills**, **file tools** over a project, a **shell sandbox**, **background processes** that outlive the call that started them, a **headless browser**, an **encrypted secret store**, a **shared task plan**, a **trace log**, **handovers** between sessions, **Docker hosting** for the apps it builds, **Cloudflare Pages** for the static sites it publishes and **Cloudflare DNS** to put them on a custom hostname, and **AI inference** through OpenAI, Anthropic, Gemini, a local Ollama or an OpenAI-compatible gateway. A local **dashboard** shows the same data to you: live traces, analysis, the plan, hosted apps, Cloudflare Pages projects and their zones, and scoped tokens for other agents.

One process speaks MCP to the agent over stdio. A second, optional process serves the dashboard on loopback. Everything the server owns is a plain file on disk, so you can read it, diff it, back it up or delete it with normal tools.

- **88 tools in 22 groups**, all documented in the [tool reference](agent-env-mcp-server/docs/tools.md). AI inference spans OpenAI, Anthropic, Gemini, Ollama and OpenAI-compatible gateways: `ai_chat` with `stream: true`, plus `ai_embeddings` where the family supports vectors. Five assist calls — `ai_summarize`, `diff_review`, `commit_message`, `explain_error`, `changelog_draft` — work with no key at all, use a model when you name one, and the console's **Assist** tab runs all five from the browser.
- **Processes that outlive the call.** `proc_start` runs a dev server or a watch build with argv and no shell, `proc_logs` returns stdout and stderr from an offset so a second call appends instead of repeating, and `proc_stop` sends SIGTERM then SIGKILL. The registry is capped, and every process is stopped when the server shuts down.
- **Shared, not per-session.** Two agents pointed at the same data folder read and write the same memory, skills, plan and handovers, with attribution and locked appends.
- **Measured context.** Every tool result records its size and estimated token cost; `usage_report` turns that into cheaper next calls.
- **Secrets stay inside.** API keys are encrypted with AES-256-GCM at rest, and one filtered exit (`src/lib/outbound.ts`) replaces stored values with `«redacted:name»` in every result, resource, prompt, trace and API response.
- **Hosting with a real URL.** `app_deploy` builds a Dockerfile, runs an image or brings up a compose project, publishes a port and reports the URL it answers on, with logs and start/stop/remove. `pages_deploy` puts a built static site on Cloudflare Pages at `https://<project>.pages.dev` with the Direct Upload API — no wrangler, no Git repository — and `pages_rollback` restores an earlier deployment when a publish goes wrong, and `pages_domain_add` puts the project on your own hostname; `dns_zones` and `dns_record_create` create the CNAME that hostname needs when its DNS is on Cloudflare.
- **Verified, not just compiled.** 555 end-to-end checks over stdio and HTTP, plus a separate real-Docker check for every hosting promise.

## Requirements

- **Node.js 20 or newer** and npm — enough for the server and the dashboard.
- A POSIX shell (`bash`), or `powershell.exe` on Windows.
- An MCP host: Claude Code, Claude Desktop, Cursor, VS Code with Copilot agent mode, or your own client.
- Optional: Docker with a running daemon for `app_*`; a Chromium-family browser for `browser_*`.

## Quickstart

### The dashboard, from a source checkout

The console needs no MCP host, no Docker and no browser:

```sh
cd agent-env-mcp-server
npm ci
npm run build

mkdir -p .agent-env
node -e "process.stdout.write(require('crypto').randomBytes(32).toString('hex')+'\n')" > .agent-env/ui-token
chmod 600 .agent-env/ui-token

AGENT_ENV_UI_TOKEN="$(cat .agent-env/ui-token)" node dist/index.js --ui
```

Open <http://127.0.0.1:4319> and paste the token into the **Connect** gate. The token lives in the environment, never on disk; the file only keeps it between restarts. `.agent-env/` is ignored by git. `--host 0.0.0.0` and `--port` are there for a preview, port-forward or reverse proxy.

### Install the package and register it with your host

```sh
cd agent-env-mcp-server
npm install
npm pack                                    # -> agent-env-mcp-server-0.2.0.tgz

mkdir -p "$HOME/agent-env" && cd "$HOME/agent-env"
npm init -y
npm install /path/to/agent-env-mcp-server-0.2.0.tgz

./node_modules/.bin/agent-env-mcp --check              # browser, Docker and toolchains: ready or missing
./node_modules/.bin/agent-env-mcp --print-host-config all
```

`--print-host-config` writes ready-to-paste registration for Claude Code, Claude Desktop, Cursor, VS Code and generic JSON, with `AGENT_ENV_HOME` and `AGENT_ENV_WORKSPACE_DIR` resolved to absolute paths. The installed copy runs from its own `node_modules` and never reaches back into this repository.

To run the build from this checkout instead, this repository ships a [`.mcp.json`](.mcp.json) that points at `agent-env-mcp-server/dist/index.js`.

## What is inside

| Group | Tools | What it is for |
| --- | --- | --- |
| Memory | `memory_set`, `memory_get`, `memory_search`, `memory_list`, `memory_delete`, `memory_export`, `memory_import` | Durable notes with tags, search, append mode and per-write attribution; survives restarts. An export is one `.tar.gz` with a manifest. |
| Skills | `skill_create`, `skill_list`, `skill_read`, `skill_delete` | Named procedures stored as `SKILL.md` plus optional template files. |
| Sources | `source_list`, `source_add`, `source_remove`, `skill_browse`, `skill_import`, `skill_sync`, `tool_search` | Browse a GitHub repo, git remote, JSON index or skills.sh; import a skill with provenance, re-sync it later, find MCP servers with a host-registration snippet. |
| Files | `fs_list`, `fs_read`, `fs_write`, `fs_edit`, `fs_grep`, `fs_delete` | Workspace-scoped file work: line numbers, targeted replace, regex search that skips binaries and `node_modules`. |
| Git | `git_status`, `git_diff`, `git_log`, `git_branch` | Read-only view of the repository the workspace lives in: branch, ahead/behind, staged and unstaged paths, a capped diff, history and branches. |
| Sandbox | `sandbox_exec`, `sandbox_info`, `sandbox_reset` | Run a shell line with a timeout, a minimal environment and output caps. |
| Processes | `proc_start`, `proc_list`, `proc_logs`, `proc_stop` | Background programs with argv and no shell, logs read from an offset, and SIGTERM then SIGKILL; the registry stops with the server. |
| Traces | `trace_record`, `trace_query`, `trace_analyze`, `usage_report` | Every call is traced automatically with its size and estimated tokens; analysis and cheaper next calls. |
| Handovers | `handover_save`, `handover_list`, `handover_read` | The note one session leaves for the next: done, next, blockers, artifacts. |
| Tokens | `token_create`, `token_list`, `token_revoke` | Scoped dashboard tokens; stored hashed and shown once. |
| Apps | `app_deploy`, `app_list`, `app_logs`, `app_control`, `app_remove` | Docker hosting: build, run, compose, publish a port, logs, start/stop/remove. |
| Pages | `pages_deploy`, `pages_list`, `pages_deployments`, `pages_rollback`, `pages_domains`, `pages_domain_add`, `pages_domain_remove`, `pages_remove` | Cloudflare Pages: publish a built static site, list projects, read a project's deployments, roll a bad publish back, serve it on your own hostname, delete a project. |
| DNS | `dns_zones`, `dns_records`, `dns_record_create`, `dns_record_update`, `dns_record_delete` | Cloudflare DNS on the same token: zones, a zone's records, the CNAME a Pages domain needs, updating or deleting a record with `confirm: true`. |
| Browser | `browser_open`, `browser_screenshot` | Headless Chromium-family page: rendered text, title, links, HTTP status, or a PNG. |
| Web | `web_fetch` | Any page as text without a browser — the cheap default for docs and APIs. |
| HTTP | `http_request` | Any method with `{{secret:name}}` resolved in headers or body inside the process. |
| AI inference | `ai_providers`, `ai_models`, `ai_chat`, `ai_embeddings` | One call shape across OpenAI, Anthropic, Gemini, Ollama and OpenAI-compatible gateways, with `stream: true` and embeddings where the family offers them. |
| AI assistance | `ai_summarize`, `diff_review`, `commit_message`, `explain_error`, `changelog_draft` | Each runs locally with no key and no network, and uses a named provider and model when you give one. |
| Tasks | `task_add`, `task_update`, `task_list`, `task_remove`, `task_claim`, `task_release` | One plan shared by every agent: todo, doing, done, dropped, with leases so two agents do not take the same task. |
| Secrets | `secret_set`, `secret_list`, `secret_remove` | Encrypted API keys, listed by name and length only. |
| Coordination | `agent_inbox` | Short messages between agent labels; each label reads only its own mail, and the file survives restarts. |
| Environment | `env_overview`, `env_check` | "Where am I, what do I have, what are the limits" and "what can this machine actually run". |

Resources: `agentenv://manual`, `agentenv://memory/{key}`, `agentenv://skills/{name}`. Prompt: `briefing` — opens a session with roots, the plan, secret names (never values), the newest handovers, relevant memories and skills, the workspace top level and the working rules.

## The dashboard

`node dist/index.js --ui` serves the console at `http://127.0.0.1:4319`. With no data yet it creates `AGENT_ENV_HOME` (default `./.agent-env`) and prints one admin token, once. It reads the same files the MCP server writes, so it works while a session is running:

- **Overview** — sessions, calls, failures, notes, skills, handovers, tokens, and where everything lives.
- **Traces** — what ran, when, in which session, how long, and whether it failed; live every 5 s.
- **Analysis** — error rate, p50/p95, the slowest tool, failure hotspots, a daily timeline, sessions with no handover.
- **Handovers, Tasks, Memory, Skills, Sources** — the state itself, with the actions the token's scope allows.
- **Apps** — Docker engine state and every hosted app: status, URL, image, ports, logs, start/stop/remove.
- **Pages** — every Cloudflare Pages project, its deployment history, custom domains and the folder it came from; publish, roll back, attach a hostname, delete.
- **Secrets and Tokens** — names and metadata only; values and token secrets are never shown again.

The same data is a JSON API with scoped bearer tokens (`traces:read`, `apps:write`, `memory:read`, `admin`, …).

```sh
curl -s -H "Authorization: Bearer $TOKEN" http://127.0.0.1:4319/api/analysis
```

## The operator console

`console/` is the second, larger console: the MCP-AIO operator app. It runs its own Express server with an SSE stream and a React client of 40 views (Dojo runs, batch DAGs, timeline debugger, agent collaboration, team skill matrix, graph memory, heatmaps, and the rest), and it drives the agent-env stores through the same files under `AGENT_ENV_HOME`. It is a separate app: the site in the repository root and the `agent-env-mcp-server/` package do not import it, and it has its own `package.json` and lockfile.

```sh
cd console
npm install
npm run build                 # vite build into console/dist
PORT=3000 npm start           # console/dist plus the JSON and SSE API
npm test                      # the console's end-to-end suite
```

Open `http://127.0.0.1:3000`. On the first visit the console asks for an operator passcode and stores only its scrypt hash in `$AGENT_ENV_HOME/operator-auth.json`; later visits accept that passcode or any admin token from `$AGENT_ENV_HOME/tokens.json`. Set `AGENT_ENV_UI_TOKEN` to fix one admin token instead of the first-run claim. Press `C` to cycle the phosphor colour.

`console/README.md` documents the platform itself: the architecture, the view list, the tool catalogue and the environment variables.

## Documentation

The full documentation lives in [`agent-env-mcp-server/docs/`](agent-env-mcp-server/docs/README.md), and the short version is the [package README](agent-env-mcp-server/README.md).

| Document | Read it for |
| --- | --- |
| [Getting started](agent-env-mcp-server/docs/getting-started.md) | Install, register, first session, first handover |
| [Configuration](agent-env-mcp-server/docs/configuration.md) | Every environment variable, the on-disk layout, multiple projects |
| [AI inference](agent-env-mcp-server/docs/ai.md) | OpenAI, Anthropic, Gemini, Ollama and OpenAI-compatible gateways: chat, `stream: true`, and `ai_embeddings` (Anthropic has no embeddings API) |
| [Coordination](agent-env-mcp-server/docs/coordination.md) | Leases on tasks (`task_claim`, renew, release, takeover) and messages between agent labels (`agent_inbox`) |
| [AI assistance](agent-env-mcp-server/docs/assist.md) | Local summaries, diff review and commit messages, and the same three through a model |
| [Tool reference](agent-env-mcp-server/docs/tools.md) | All 88 tools: arguments, returns, errors, annotations |
| [Cloudflare DNS](agent-env-mcp-server/docs/dns.md) | Zones, records, the CNAME a Pages domain needs, the console tab, limits |
| [Dashboard](agent-env-mcp-server/docs/dashboard.md) | The console, tokens and scopes, traces, the HTTP API |
| [Hosting apps](agent-env-mcp-server/docs/apps.md) | Docker hosting: build, run, compose, ports, logs, cleanup |
| [Cloudflare Pages](agent-env-mcp-server/docs/pages.md) | Publish a static site, read its deployments, roll a bad publish back and serve it on a custom domain: credentials, the Direct Upload flow, limits, what the tests prove |
| [Verifying hosting](agent-env-mcp-server/docs/hosting.md) | The real-Docker check and what each result proves |
| [Sharing knowledge](agent-env-mcp-server/docs/sharing.md) | One store for several agents: attribution, concurrent writes, git |
| [Imported skills and tools](agent-env-mcp-server/docs/sources.md) | Source registry, imports, provenance, MCP tool search |
| [Browsing pages](agent-env-mcp-server/docs/browser.md) | The headless browser: install, `browser_open`, screenshots, limits |
| [Context budget](agent-env-mcp-server/docs/context-budget.md) | What a result costs in tokens and how to spend less |
| [Security](agent-env-mcp-server/docs/security.md) | What is contained, what is not |
| [Integrations](agent-env-mcp-server/docs/integrations.md) | Claude Code, Claude Desktop, Cursor, VS Code, custom clients |
| [Architecture](agent-env-mcp-server/docs/architecture.md) | Modules, storage formats, trade-offs |
| [Troubleshooting](agent-env-mcp-server/docs/troubleshooting.md) | Symptom → cause → fix |
| [Releasing](agent-env-mcp-server/docs/releasing.md) | The `v*` tag that publishes to npm: OIDC trusted publishing, the first release through `NPM_TOKEN`, and every setting the npm side needs |

## Repository layout

```
agent-env-mcp-server/    the product: TypeScript source, docs, tests, the packed package
  src/                   MCP server, stores, tools, Docker hosting, dashboard
  docs/                  every document linked above
  scripts/smoke.mjs      end-to-end suite over stdio and HTTP
  scripts/verify-hosting.mjs  the same hosting path against a real Docker daemon
src/, public/, index.html    the agent-env-mcp-server site, Vite + React, kept in this repository
deploy.json              deployment manifest for that site
console/                 the MCP-AIO operator console: Express server, React views, its own suite
  agent-env-mcp-server/  the copy of the server sources the console bundles
```

The MCP server is self-contained under `agent-env-mcp-server/` and does not depend on the site build. The console under `console/` is self-contained too: it has its own `package.json`, lockfile and build, so a failure in one app never blocks the other.

## Verification

From `agent-env-mcp-server/`:

```sh
npm test               # build + 555 end-to-end checks over stdio, HTTP and stand-ins for Docker and Cloudflare
npm run verify:hosting # real Docker: build, URL, health, logs, stop/start, compose, cleanup
npm run setup          # test, then print host registration snippets
```

`npm test` starts the built server, exercises every tool group, the resources and the prompt, then starts the dashboard on a free port and checks its page, auth and API — against a temporary home, so it never touches real data. `AGENT_ENV_MCP_BIN=<path to installed dist/index.js> npm run smoke` runs the same suite against an installed copy.

`npm run verify:hosting` is the half the stand-in cannot prove: a real build, a real published port, a real HTTP answer, real logs. It exits `0` when every documented promise held, `1` when one failed (the line names the doc anchor), and `2` when no Docker daemon is reachable — the honest skip, not a failure. `--docs-only` re-reads the documentation without Docker; `--keep` leaves the temporary folder for inspection.

## Security

- **Path containment.** Every path is relative and resolved inside its root; absolute paths and `..` escapes are refused, and listings never follow symlinks.
- **Atomic writes.** Notes, handovers, tokens and files are written to a temp sibling and renamed.
- **One filter, every way out.** Secret values are replaced with `«redacted:name»` in tool results, resources, prompts, listings, traces, logs and API responses; binary payloads are passed through because they are not text.
- **Dashboard tokens.** SHA-256 at rest, shown once, compared in constant time, scoped per endpoint; the console binds to loopback by default.
- **The sandbox is a directory, not a container.** A command that walks the filesystem can, within your user's permissions — run the server as a user with only the access an agent should have.
- **Docker hosting is Docker.** `app_deploy` runs the Docker CLI, so it can do what the socket allows. Every argument is validated before it reaches Docker, and there is no shell in the path.

Details and limits: [Security](agent-env-mcp-server/docs/security.md).

## License

[MIT](agent-env-mcp-server/LICENSE)
