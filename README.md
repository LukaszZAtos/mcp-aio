<p align="center">
  <a href="https://mcp-aio.freebuff.site/">
    <img src="docs/assets/readme-banner.svg" alt="MCP-AIO: the most complete working environment an MCP agent can have" width="100%">
  </a>
</p>

<p align="center">
  <a href="https://github.com/LukaszZAtos/mcp-aio/blob/main/LICENSE"><img alt="License: MIT" src="https://img.shields.io/badge/license-MIT-ff9f2e?style=for-the-badge&labelColor=0b1416"></a>
  <img alt="Version 0.1.76" src="https://img.shields.io/badge/version-0.1.76-ff9f2e?style=for-the-badge&labelColor=0b1416">
  <img alt="400 tools in 53 groups" src="https://img.shields.io/badge/400%20tools%20%C2%B7%2053%20groups-ff9f2e?style=for-the-badge&labelColor=0b1416">
  <img alt="6 languages" src="https://img.shields.io/badge/6%20languages-ff9f2e?style=for-the-badge&labelColor=0b1416">
</p>

<p align="center">
  <a href="https://mcp-aio.freebuff.site/"><b>Website</b></a> ·
  <a href="https://your-server.example/"><b>Console</b></a> ·
  <a href="https://your-server.example/mcp?profile=gateway"><b>MCP endpoint</b></a> ·
  <a href="console/docs/hosts/README.md"><b>Host setup</b></a> ·
  <a href="console/README.md"><b>Documentation</b></a>
</p>

# MCP-AIO

**MCP-AIO is an all-in-one Model Context Protocol server and operator console for AI agents.** One endpoint gives an agent persistent memory, skills, files, a sandbox, a browser, goals, multi-agent orchestration, RAG, Docker and Cloudflare hosting, web access and AI inference. One console lets a person watch, control and improve it: 400 tools in 53 groups, 7 profiles, eight themes and six languages (English, German, Spanish, French, Ukrainian, Polish).

Built for 20 agent hosts: Claude Code, Cursor, VS Code, Codex, Devin Desktop (formerly Windsurf), Gemini CLI, Hermes Agent, Kiro, OpenClaw, OpenCode, Google Antigravity, Grok Build, Postman, Microsoft 365 Copilot and more (see the host matrix). Start remote, or run the same server locally over `stdio`. The standalone server package in `agent-env-mcp-server/` exposes 88 tools in 22 groups; All 88 tools with arguments, returns and errors are documented in its README.

## Why MCP-AIO

- **One server, the whole toolset.** Memory, skills, files, shell and sandbox, browser, tests, git, web, RAG, orchestration, hosting, inference and an audit trail behind a single MCP connection.
- **Cheap by default.** The `gateway` profile exposes 4 meta-tools plus `submit_feedback` instead of the full catalogue: the same accuracy on the 48-query discovery evaluation at about 53x fewer tokens, and about 20x fewer tokens on full multi-step tasks. Measured `tools/list`: **2,570 tokens** for gateway against **209,682 tokens** for `full`.
- **Safe to give an agent.** Scoped tokens, OAuth 2.1 (DCR and CIMD, optional client credentials), optional DPoP and enterprise ID-JAG, policy gate with approvals, a boundary for untrusted content, SSRF protection and rate limits.
- **Improves with use.** Usage learning ranks and pins tools that work, records failed calls by kind, suggests the next likely tool, and reports where tokens are wasted.
- **Ready to inspect.** A console with live traces, task queues, approvals, costs, tool catalogue, event deliveries, feedback review and measured quality proof across frozen evaluation sets. Hosts that support MCP Apps can also render five interactive views over the existing read-only `mcp_apps` tools: server status, diff, budget envelopes, per-token cost and budget with a forecast (day/week/month, `limitTokens`, `limitUsd`, `warningPct`), and pending OOB approvals with Approve and Reject actions (admin only, no secrets); see [console/docs/mcp-apps.md](console/docs/mcp-apps.md).

## Quick start

### 1. Connect an agent to the hosted server

```text
Endpoint: https://your-server.example/mcp?profile=gateway
Auth:     OAuth 2.1 (DCR or CIMD) or Authorization: Bearer <token>
```

Point any MCP host at that URL and sign in. The server sends the first-connection instructions in `initialize`, and the `next_step` hints in errors tell the agent what to do when a token, profile or scope is missing. A token needs the `mcp:call` scope and can be created in the console or with `POST /api/tokens`. Never commit tokens; keep them in `AENV_TOKEN`.

Agents that open this repository also load the packaged Agent Skill `.agents/skills/mcp-aio/SKILL.md` (Claude Code mirror: `.claude/skills/mcp-aio/SKILL.md`). The server publishes the same skill as `skill://mcp-aio/mcp-aio/SKILL.md` through Skills over MCP, so an installed server needs no manual copy. See [console/docs/agent-skill.md](console/docs/agent-skill.md).

Ready-to-copy configurations for all 20 hosts (Claude Code, Cursor, VS Code, Codex, Devin Desktop, Gemini CLI, GitHub Copilot CLI, Goose, MCP Inspector, Claude Desktop, Zed, Continue, Hermes Agent, Kiro, OpenClaw, OpenCode, Google Antigravity, Grok Build, Postman and Microsoft 365 Copilot) are in [console/docs/hosts/README.md](console/docs/hosts/README.md) and the [host matrix](console/docs/host-matrix.md). `setup` has a write plan for 18 of the 20 hosts (12 direct merge, 6 host CLI); Postman and Microsoft 365 Copilot have no local config file and state the manual portal/app step. Measurements and sources are in [console/docs/proof/r403-host-write-plans.md](console/docs/proof/r403-host-write-plans.md).

### 2. Or run the console locally

Requirements: Node.js `>= 22.13`, npm `>= 10`. Git, Docker and Chromium are optional for their tools.

```bash
git clone https://github.com/LukaszZAtos/mcp-aio.git
cd mcp-aio/console
npm ci
cp .env.example .env   # every value can stay empty for local use
npm run dev
```

The console listens on `http://localhost:3000`:

| Path | What it is |
| --- | --- |
| `/` | Operator console |
| `/mcp` | Streamable HTTP MCP endpoint |
| `/api/health` | Health check |

On the first visit, an onboarding form creates the local operator passcode. Set `AGENT_ENV_UI_TOKEN` to a long random value to log in with that token instead.

### 3. Or run the server in Docker

```bash
docker run -d --name agent-env -p 4319:4319 \
  -e AGENT_ENV_UI_TOKEN=change-me \
  -v agent-env-data:/data \
  ghcr.io/lukaszzatos/mcp-aio:latest
```

The full console image and compose file live in [console/docker-compose.yml](console/docker-compose.yml). For a local `stdio` client, use the package in [agent-env-mcp-server](agent-env-mcp-server/README.md) or the GitHub Action in [.github/actions/agent-env](.github/actions/agent-env/action.yml).

## Automatic updates

The console and `/mcp` server check `main` in `LukaszZAtos/mcp-aio` every 12 hours. This is **on by default**: no variable is needed after the install command. Each check compares the GitHub commit with the running one. When a new commit exists, MCP-AIO downloads its source over HTTPS, verifies the signed release manifest when one is published, builds it in a separate version directory, starts it on a temporary port and requires `GET /api/health` to return `{"ok":true}`. Only then does it switch the `current` symlink. After the switch it watches the new build for a short window (health check plus one real `task_list` tool call). If that fails, it restores the previous build, restarts it and marks the failed commit so it is not retried in a loop. A successful watch restarts onto the new build. A failed check, a bad signature, a half-downloaded archive or a failed health check refuses the update and keeps the old build active. The reason is logged in one line and stored in `state.json`, written to a temporary file and renamed. A watchdog checks the serving build every 2 minutes with the same health and `task_list` test; it restarts the build up to 2 times with backoff, then rolls back to the previous good build and records `watchdog_restart` or `watchdog_rollback` with the reason. It uses the updater lock and skips while an update is switching builds. Set `AGENT_ENV_AUTO_UPDATE=0` to opt out. `mcp-aio update --status` prints the current version, previous version, last attempt result and why, and `--status --json` prints the same state as JSON (last watchdog event, retry counts, failed shas, next check times); `mcp-aio update --rollback` switches back to the last good build; `mcp-aio update --watch` runs the watchdog in the foreground. Status is in **Settings → Automatic updates** and at `GET /api/system/auto-update` for an admin token. Details: [console/docs/auto-update.md](console/docs/auto-update.md).

Server discovery: `/server-card`, `/.well-known/ai-catalog.json`, `/.well-known/agent-feedback`, `/.well-known/oauth-protected-resource` and the token-free setup recipe `GET /.well-known/mcp-setup.json` (the same JSON is the `agentenv://setup` MCP resource in both the console and the standalone package). An optional Ed25519-signed manifest (`AGENT_ENV_SERVER_MANIFEST_SIGNING=1`, off by default) adds `toolsDigest`, `signature` and `keyId` to `/server-card` and `/.well-known/mcp-server` and documents a client-side strict mode; see [console/docs/server-card.md](console/docs/server-card.md). The MCP Registry entry in `agent-env-mcp-server/server.json` declares the public `streamable-http` remote `https://your-server.example/mcp?profile=gateway`, so the registry's AI Catalog can show this Server Card once the entry is published; see [agent-env-mcp-server/docs/releasing.md](agent-env-mcp-server/docs/releasing.md#remote-endpoint-and-the-registry-ai-catalog-r142).

## Tool profiles

Every connection picks a profile. Start with `gateway` and widen only when a task needs it.

| Profile | Best for | Size | Schema tokens (`tools/list`) |
| --- | --- | --- | --- |
| `gateway` | General work through `tool_search` and `tool_dispatch` (includes `submit_feedback`) | 5 entries | 2,554 |
| `minimal` | The smallest useful core set | 22 entries | 12,802 |
| `coding` | Files, tests and sandboxes | 40 entries | 21,820 |
| `orchestrator` | Multi-agent work | 62 entries | 39,226 |
| `research` | Search, RAG and sources | 181 entries | 92,563 |
| `ops` | Operations and hosting | 232 entries | 120,312 |
| `full` | Everything in the registry | 400 entries | 209,666 |

Choose the profile with `?profile=<id>` on the URL or `X-MCP-Profile: <id>`. A token locked to a profile or group list cannot be widened. See [console/docs/tool-discovery.md](console/docs/tool-discovery.md) and [console/docs/tool-search-quality.md](console/docs/tool-search-quality.md).

**Every tool the host lists is paid for before the first question.** Use `gateway` for hosts with a small context budget or routed discovery, `minimal` or `coding` for daily coding work, `orchestrator` for multi-step work, `research` and `ops` for their jobs, and `full` only when a host really needs everything. `gateway` needs `tool_search` called first, so it costs one extra round trip per unfamiliar tool. Estimated token costs from real `tools/list` (measured 2026-12-22): [console/docs/profile-token-cost.md](console/docs/profile-token-cost.md); reproduce with `cd console && npx tsx scripts/profile-token-cost.mts --profile gateway` (all profiles: `--write`).

## What is inside

| Capability | What the agent gets |
| --- | --- |
| **Memory and knowledge** | Persistent memory, a knowledge graph, semantic search and a resume resource after a restart. |
| **Skills and playbooks** | Versioned skills, six repository playbooks, promotion gates and Skills over MCP (`skills/list`, `skills/get`) with SHA-256 manifests. |
| **Files, shell and sandbox** | Workspace tools, git operations, isolated sandbox runs, process management, SQLite and document conversion. |
| **Browser and verification** | Real Chromium automation over CDP, screenshots, HTTP checks and test tooling. |
| **Orchestration** | Goals, an orchestrator, multi-agent collaboration, batch DAG runs, schedules, handovers and a global resource governor. |
| **Hosting and AI** | Docker apps, Cloudflare Pages and DNS, and AI routing across providers. |
| **Discovery and feedback** | `tool_search` with usage learning, the Server Card, AI Catalog, `/.well-known/agent-feedback` and the `submit_feedback` tool. |
| **Events** | `events/list`, `events/poll`, Server-Sent Events push and signed, retried webhooks with replay. |
| **Security and governance** | Scoped tokens, OAuth 2.1 with DCR and CIMD, TTL and refresh rotation, RFC 7009 revocation, optional DPoP and ID-JAG, policy approvals, untrusted-content marking, SSRF guards and per-token rate limits. |

More detail for each area is in [console/docs](console/docs), with the full operator guide in [console/docs/operator-runbook.md](console/docs/operator-runbook.md).

## Architecture

```mermaid
flowchart LR
  Host["Agent host<br/>Claude Code · Cursor · Codex · Hermes · Kiro"] -->|"OAuth 2.1 or Bearer<br/>Streamable HTTP /mcp"| Core["MCP-AIO server<br/>400 tools · 53 groups"]
  Console["Operator console<br/>6 languages · 8 themes"] --> Core
  Core --> Store["Workspace store<br/>memory · skills · traces · artifacts"]
  Core --> Exec["Sandbox · browser · Docker"]
  Core --> Cloud["Web · RAG · inference · hosting"]
```

- **One shared store.** State lives in `AGENT_ENV_HOME` (default `.agent-env`) with atomic writes and file locks, so a local `stdio` server and the HTTP server can use the same workspace.
- **Two transports.** Streamable HTTP `/mcp` for remote hosts and console, `stdio` for local clients.
- **No simulated integrations.** Browser, Docker and AI tools report real host availability and real errors.
- **Discovery built in.** `/server-card`, `/.well-known/ai-catalog.json`, `/.well-known/agent-feedback`, `/.well-known/oauth-protected-resource`, `GET /.well-known/mcp-setup.json` (also readable as the `agentenv://setup` resource over stdio) and setup instructions in `initialize`.

## Repository layout

| Path | What it contains |
| --- | --- |
| `src/`, `public/`, `scripts/` | Product website at [mcp-aio.freebuff.site](https://mcp-aio.freebuff.site/), built with React, Vite and Cloudflare Workers. |
| `console/` | Operator console: Express server, React UI, APIs and tests. |
| `console/agent-env-mcp-server/` | MCP server bundled with the console, with the full tool registry. |
| `agent-env-mcp-server/` | Standalone npm package `agent-env-mcp-server` (version 0.2.0) and CLI. |
| [`integrations/skill-catalog/`](integrations/skill-catalog/README.md) | Optional Python stdio adapter for skill discovery, verified downloads and offline review. |
| `console/docs/` | Host guides, protocol docs, runbook, proofs and research notes. |
| `docs/` | Design, distribution, performance and project documents. |

## Development and verification

Website (repository root):

```bash
bun install
bun run dev               # http://localhost:5326
bun run security:audit    # bun audit --json for the root bun.lock
bun run typecheck
bun run check:facts       # page numbers against the server registry
bun run build
```

The root site installs from `bun.lock`, where `npm audit` does not work. `bun run security:audit` (`scripts/root-audit.mjs`) runs `bun audit --json` and exits non-zero on any advisory; the `Root site` CI job runs it after the frozen lockfile install.

The site's lazy `Tools` section is generated at build time from `TOOL_GROUPS` in the server registry and the `tools/list` snapshot, so all 400 tools in 53 groups stay in sync; `node scripts/check-release-sync.mjs` fails on a stale file or count mismatch.

The site's lazy `Hosts` section is generated at build time from the installer `SETUP_HOSTS` list and console `HOST_CONFIGS` specs, so all 20 hosts and their exact config blocks stay in sync; `node scripts/check-release-sync.mjs` fails on a stale file or count mismatch.

Console (`cd console`):

```bash
npm run lint
npm test              # 88 test suites
npm run i18n:gate
npm run security:scan
npm run build
npm start
```

The console also has specialist checks such as `npm run verify:docs`, `npm run verify:sandbox-container` and `npm run bench:server`. Every push to `main` runs the CI workflows in [.github/workflows](.github/workflows), including transport conformance, the informational official MCP conformance audit (pinned `@modelcontextprotocol/conformance@0.2.0` against the local fixture adapter, R611), host smoke tests, site budgets and Lighthouse.

Pull requests also run one bounded live upstream check against the public DeepWiki MCP server. It tries once with a 5 s probe timeout, a hard 20 s step timeout and a cached successful probe, skips with a clear reason on a network miss or timeout, and fails only on a contract break (wrong tool shape or wrong error shape). A manual `ci.yml` dispatch can force the same step with `force_live_upstream=true` and optionally set `live_upstream_url` for a network-miss check. The nightly `live-upstream.yml` job keeps its full DeepWiki probe.

## Documentation

| Document | What it covers |
| --- | --- |
| [90-day roadmap (Polski)](docs/roadmap-mcp-aio-pl.md) | Priorities, acceptance tests and release criteria for end-to-end workflows. |
| [MCP 2027-03-30 readiness plan](docs/architecture/SPEC-2027-03-30-READINESS.md) | What MCP-AIO has, conditional SEP responses, order by release milestone and definition of ready. |
| [console/README.md](console/README.md) | Console, tools, API and architecture reference. |
| [console/docs/agent-skill.md](console/docs/agent-skill.md) | Agent skill: how agents load it on launch and how the server publishes it. |
| [console/docs/self-setup.md](console/docs/self-setup.md) | Zero-config setup: `initialize` instructions, Server Card, `next_step` errors. |
| [console/docs/hosts/README.md](console/docs/hosts/README.md) | Connection details and configuration for each agent host. |
| [console/docs/operator-runbook.md](console/docs/operator-runbook.md) | Operator guide: OAuth, security, limits, runbooks and SLOs. |
| [console/docs/skills-over-mcp.md](console/docs/skills-over-mcp.md) | Skills over MCP and manifests. |
| [console/docs/events.md](console/docs/events.md) | Poll, stream and webhook events. |
| [console/docs/feedback.md](console/docs/feedback.md) | Agent Feedback Protocol and review. |
| [console/docs/large-results.md](console/docs/large-results.md) | Complete results, artifacts and resource links. |
| [console/docs/paid-tools.md](console/docs/paid-tools.md) | Optional paid-tool preflight and consents. |
| [console/docs/untrusted-content.md](console/docs/untrusted-content.md) | Boundary for external and unreviewed content. |
| [console/CHANGELOG.md](console/CHANGELOG.md) | Release history under the current version. |
| [docs/design.md](docs/design.md) | Website design system. |
| [docs/distribution.md](docs/distribution.md) | Packaging, images and distribution. |

## Security

- OAuth 2.1 with Dynamic Client Registration and Client ID Metadata Documents, explicit access-token TTL, rotating refresh tokens, family revocation on replay, and RFC 7009 revocation.
- Optional Enterprise-Managed Authorization (ID-JAG, RFC 8693) and DPoP key binding (RFC 9449), both off by default.
- Opt-in OAuth Client Credentials (RFC 6749 §4.4, off by default behind `AGENT_ENV_OAUTH_CLIENT_CREDENTIALS_ENABLED=1`) for machine clients in `oauth-clients.json`: secret (`client_secret_basic`/`client_secret_post`) or `private_key_jwt` auth (RFC 7523 ES256/RS256, single-use `jti`), narrow scopes (`mcp:call` by default, `admin` only when explicit), `resource` bound to `<base>/mcp`, ordinary revocable `TokenStore` tokens without refresh tokens, and audit as `oauth_client_credentials` with a 16-char client id hash and no secrets. With the grant on, metadata lists `token_endpoint_auth_signing_alg_values_supported: ["ES256", "RS256"]` and `server/discover` plus the Server Card advertise `io.modelcontextprotocol/oauth-client-credentials: {}` (R185); both are absent when the grant is off. Kiro CLI 3.10.1+ and GitHub Copilot CLI 1.0.124+ can use this flow; MCP Inspector 2.19.0/2.20.0 does not support the `client_credentials` grant (DPoP and EMA/`private_key_jwt` only, see `console/docs/hosts/inspector.md`). See [console/docs/operator-runbook.md](console/docs/operator-runbook.md) section 38.
- Scoped bearer tokens with hashed storage, per-token and per-tool rate limits, and structured authorization denials with safe remediation.
- Untrusted external content is sanitised, marked and hashed before it reaches a model.
- The repository `.gitattributes` scan reads tracked paths from `git ls-files` instead of walking directories (named cap `MAX_TRACKED_ATTRIBUTE_PATHS = 1,000,000`, reported as `capHit`). Secret scans resolve tracked Git LFS pointer files through local `git cat-file` first and then the local `.git/lfs/objects` store (`aa/bb/<oid>` and the legacy flat `<oid>` layout), always with `GIT_NO_LAZY_FETCH=1`, no network and the same byte limit; a missing local object is reported as skipped with a reason, not clean.
- No private keys or tokens in the repository, logs or error messages.

To report a security issue, open a private GitHub security advisory with the details.

## License

MIT. See [LICENSE](LICENSE).
