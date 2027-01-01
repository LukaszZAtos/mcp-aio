# Configuration

Everything is an environment variable. Nothing else is read: no config file and no defaults file in the repository. The console is the one exception: `--host` and `--port` override `AGENT_ENV_UI_HOST` and `AGENT_ENV_UI_PORT` for that run.

## Variables

| Variable | Default | Range | Meaning |
| --- | --- | --- | --- |
| `AGENT_ENV_HOME` | `./.agent-env` | path | Root for everything the server owns. The three directories below default to children of it. |
| `AGENT_ENV_MEMORY_DIR` | `$AGENT_ENV_HOME/memory` | path | Where memory notes live (one JSON file per key). |
| `AGENT_ENV_SKILLS_DIR` | `$AGENT_ENV_HOME/skills` | path | Where skills live (one folder per skill). |
| `AGENT_ENV_SANDBOX_DIR` | `$AGENT_ENV_HOME/sandbox` | path | Scratch space and the default `cwd` for `sandbox_exec`. |
| `AGENT_ENV_TRACES_DIR` | `$AGENT_ENV_HOME/traces` | path | Trace log directory (`events.jsonl`). |
| `AGENT_ENV_HANDOVERS_DIR` | `$AGENT_ENV_HOME/handovers` | path | One JSON handover per session. |
| `AGENT_ENV_TASKS_FILE` | `$AGENT_ENV_HOME/tasks.json` | path | The shared task plan read and written by `task_*`, the console and the briefing; leases live on the tasks. |
| `AGENT_ENV_INBOX_FILE` | `$AGENT_ENV_HOME/inbox.json` | path | Messages between agent labels for `agent_inbox`; each label reads only its own. |
| `AGENT_ENV_SECRETS_FILE` | `$AGENT_ENV_HOME/secrets.json` | path | Encrypted secrets (AES-256-GCM), mode `0600`. The key file sits beside it as `<file>.key`, never inside it. Values must be at least 8 characters — the minimum the redaction filter is trusted to catch; see [Security](security.md#secrets-and-authenticated-requests). |
| `AGENT_ENV_SECRET_KEY` | unset | string | Key material for the secret store, for containers and CI. Unset means a key generated once at `<secrets file>.key` (mode `0600`). Losing it makes stored secrets unrecoverable; `--print-config` shows `[set]`. |
| `AGENT_ENV_TOKENS_FILE` | `$AGENT_ENV_HOME/tokens.json` | path | Token metadata; only SHA-256 hashes are stored. |
| `AGENT_ENV_TRACE_RETENTION` | `5000` | 100–100000 | How many trace events are kept; older ones are dropped on the next read. |
| `AGENT_ENV_STORAGE_BACKEND` | `auto` | `auto` / `sqlite` / `json` | Derived SQLite WAL/FTS5 index for memory and traces. `json` forces the JSON/JSONL path; `sqlite` requests the index but still falls back where `node:sqlite`/FTS5 is unavailable (e.g. Node 20). JSON stays the source of truth. |
| `AGENT_ENV_AGENT_LABEL` | `local` | string | Name written into every trace event and onto every memory and skill write (`author`, `authors`), e.g. `planner`, `laptop` or `ci`. Give each agent its own label. |
| `AGENT_ENV_WORKSPACE_DIR` | current directory | path | The project the `fs_*` tools work on. |
| `AGENT_ENV_SHELL` | `bash`, `powershell.exe` on Windows | executable | Shell used by `sandbox_exec`. |
| `AGENT_ENV_COMMAND_TIMEOUT_MS` | `30000` | 1000–300000 | Default timeout for a command. A tool call may ask for less, never more than 300000. |
| `AGENT_ENV_MAX_OUTPUT_CHARS` | `20000` | 2000–200000 | Cap on text returned by a single tool result. Longer output keeps its head and tail and says how much was cut. |
| `AGENT_ENV_MAX_PROCESSES` | `8` | 1–64 | How many `proc_start` processes may stay alive at once. A start past the limit fails and names the running ids. |
| `AGENT_ENV_PROCESS_LOG_CHARS` | `200000` | 10000–5000000 | Characters of stdout and stderr kept per background process. Older output is dropped and `proc_logs` reports it as `dropped`. |
| `AGENT_ENV_ALLOW_UNSAFE_COMMANDS` | unset | `1`/`true`/`yes`/`on` | Lifts the destructive-command guard. Leave it unset. |
| `AGENT_ENV_UI_HOST` | `127.0.0.1` | address | Dashboard bind address. Loopback unless you mean to expose it. |
| `AGENT_ENV_UI_PORT` | `4319` | 0–65535 | Dashboard port. `0` picks a free one and prints it. |
| `AGENT_ENV_UI_TOKEN` | unset | string | One fixed dashboard admin token, for containers and CI. Not written to disk; `--print-config` shows `[set]`. |
| `AGENT_ENV_DEPLOY_URL` | `https://your-server.example` | URL | Public base URL used by the `agentenv://setup` recipe. `APP_URL` takes precedence when set; trailing slashes are removed. |
| `AGENT_ENV_DOCKER` | `docker` | command line | Docker CLI used by `app_*`. May include arguments: `"sudo docker"`, `"podman"`, or a full path. |
| `AGENT_ENV_APPS_FILE` | `$AGENT_ENV_HOME/apps.json` | path | Registry of hosted apps: image, ports, URL, env variable names. |
| `AGENT_ENV_APPS_DIR` | `$AGENT_ENV_HOME/apps` | path | Env files handed to Docker, one per app, mode `0600`. |
| `AGENT_ENV_DOCKER_TIMEOUT_MS` | `120000` | 5000–900000 | Timeout for `build`, `pull`, `compose up`; other Docker calls are shorter. |
| `AGENT_ENV_PUBLIC_HOST` | `localhost` | hostname | Host written into the URL of an app published with `bind: "0.0.0.0"`. |
| `AGENT_ENV_PAGES_FILE` | `$AGENT_ENV_HOME/pages.json` | path | Registry of Cloudflare Pages projects deployed from here: project, folder, URL, deployment id. |
| `AGENT_ENV_CLOUDFLARE_API` | `https://api.cloudflare.com/client/v4` | URL | Cloudflare API base used by `pages_*` and `dns_*`; point it at a proxy if your network needs one. |
| `AGENT_ENV_CLOUDFLARE_TOKEN` | unset | string | API token with **Cloudflare Pages: Edit**, plus **Zone: Read** and **DNS: Edit** to read, create, change and delete records with `dns_*`. Unset means the encrypted secret `cloudflare-api-token`. Never written to disk. |
| `AGENT_ENV_CLOUDFLARE_ACCOUNT_ID` | unset | string | Cloudflare account id (the hex string in the dashboard URL). Unset means the encrypted secret `cloudflare-account-id`. Also scopes `dns_zones` to this account's zones. |
| `AGENT_ENV_PAGES_TIMEOUT_MS` | `120000` | 5000–600000 | Timeout for one Cloudflare request, including an asset upload and a DNS call. |
| `AGENT_ENV_PAGES_MAX_FILES` | `2000` | 1–20000 | How many files one `pages_deploy` reads; Cloudflare accepts 20000. |
| `AGENT_ENV_BROWSER` | auto-detect | command line | Browser CLI for `browser_open` and `browser_screenshot`. Empty means the first of `chromium`, `chromium-browser`, `google-chrome`, `chrome`, Edge and Brave that answers. Arguments are allowed: `"/usr/bin/chromium --no-sandbox"`. A browser installed without root needs libraries; see [Running without root](browser.md#running-without-root). |
| `AGENT_ENV_BROWSER_DIR` | `$AGENT_ENV_HOME/browser` | path | Where a screenshot goes when the tool call does not name a `path`. |
| `AGENT_ENV_BROWSER_TIMEOUT_MS` | `30000` | 5000–120000 | How long one render or screenshot may take. |
| `AGENT_ENV_REQUIRED_TOOLS` | `node` | comma list | Tools that must be available for `env_check` and `--check` to report `ok`. `browser` means the browser tools. Example: `node,npm,git,browser,docker`. |
| `AGENT_ENV_TOOL_GROUPS` | unset (every group) | comma list of groups | Which `TOOL_GROUPS` this process registers. A hidden tool is not in `tools/list` and cannot be called; an unknown name stops the process and lists the real ones. `all` or unset exposes everything. See [Context budget](context-budget.md#the-manifest-is-part-of-the-budget). |
| `AGENT_ENV_SOURCES_FILE` | `$AGENT_ENV_HOME/sources.json` | path | Source registry: kind, target, path, ref, last sync and last error. |
| `AGENT_ENV_SOURCES_CACHE_DIR` | `$AGENT_ENV_HOME/sources` | path | Cached listings (one JSON per source) and shallow git clones. |
| `AGENT_ENV_GITHUB_API` | `https://api.github.com` | URL | GitHub API base; point it at GitHub Enterprise or a mirror. |
| `AGENT_ENV_GITHUB_RAW` | `https://raw.githubusercontent.com` | URL | GitHub raw base, used for `SKILL.md` and the skill's files. |
| `AGENT_ENV_GITHUB_TOKEN` | unset | string | Sent to the GitHub API only. Raises the limit from 60 to 5000 requests an hour and reaches private repositories. |
| `AGENT_ENV_SKILLS_SH_API` | `https://skills.sh/api` | URL | skills.sh search base used by the `skills-sh` source kind. |
| `AGENT_ENV_MCP_REGISTRY` | `https://registry.modelcontextprotocol.io` | URL | MCP registry base used by `tool_search`. |
| `AGENT_ENV_FETCH_TIMEOUT_MS` | `30000` | 2000–120000 | Timeout for one outbound catalog or `web_fetch` request; a git clone gets three times this. |
| `AGENT_ENV_WEB_MAX_BYTES` | `2000000` | 10000–20000000 | How much of one `web_fetch` page is read from the socket before the body is cut and `truncated` is set. |
| `AGENT_ENV_AI_PROVIDER` | *(empty)* | `openai`, `anthropic`, `google`, `ollama`, `openai-compatible` | Default provider for `ai_chat`; empty means each call names one. |
| `AGENT_ENV_AI_TIMEOUT_MS` | `120000` | 5000–600000 | One inference request; a generation may take a minute. |
| `AGENT_ENV_AI_MAX_TOKENS` | `2048` | 1–100000 | Reply ceiling when `ai_chat` omits `max_tokens`. |
| `AGENT_ENV_OPENAI_BASE_URL` | `https://api.openai.com/v1` | http(s) URL | Root for the `openai` provider. |
| `AGENT_ENV_ANTHROPIC_BASE_URL` | `https://api.anthropic.com/v1` | http(s) URL | Root for the `anthropic` provider. |
| `AGENT_ENV_GOOGLE_BASE_URL` | `https://generativelanguage.googleapis.com/v1beta` | http(s) URL | Root for the `google` provider. |
| `AGENT_ENV_OLLAMA_BASE_URL` | `http://127.0.0.1:11434` | http(s) URL | Root for a local or remote Ollama. |
| `AGENT_ENV_ANTHROPIC_VERSION` | `2023-06-01` | string | `anthropic-version` header. |
| `AGENT_ENV_OPENAI_API_KEY` | *(empty)* | string | OpenAI key; also read from `OPENAI_API_KEY` or secret `openai-api-key`. |
| `AGENT_ENV_ANTHROPIC_API_KEY` | *(empty)* | string | Anthropic key; also `ANTHROPIC_API_KEY` or secret `anthropic-api-key`. |
| `AGENT_ENV_GOOGLE_API_KEY` | *(empty)* | string | Gemini key; also `GEMINI_API_KEY`, `GOOGLE_API_KEY` or secret `google-api-key`. |
| `AGENT_ENV_OPENAI_COMPATIBLE_API_KEY` | *(empty)* | string | Optional gateway key; also secret `openai-compatible-api-key`. |
| `AGENT_ENV_AI_EMBEDDINGS_MODEL` | *(empty)* | string | Global embeddings model fallback for `ai_embeddings`. |
| `AGENT_ENV_OPENAI_EMBEDDINGS_MODEL` | *(empty)* | string | Embeddings model for the `openai` provider. |
| `AGENT_ENV_GOOGLE_EMBEDDINGS_MODEL` | *(empty)* | string | Embeddings model for the `google` provider. |
| `AGENT_ENV_OLLAMA_EMBEDDINGS_MODEL` | *(empty)* | string | Embeddings model for `ollama` (for example `nomic-embed-text`). |
| `AGENT_ENV_OPENAI_COMPATIBLE_EMBEDDINGS_MODEL` | *(empty)* | string | Embeddings model for an OpenAI-compatible gateway. |
| `AGENT_ENV_SOURCE_MAX_SKILLS` | `200` | 1–2000 | How many skills one source may list. |
| `AGENT_ENV_SOURCE_MAX_FILES` | `20` | 0–200 | How many extra files one imported skill may bring (200 KB each, 2 MB per skill). |
| `AGENT_ENV_SKILL_SYNC` | `1` | boolean | Automatic skill catalog sync (startup run plus interval timer). `0`/`false`/`no`/`off` disables it; MCP registry stays manual. |
| `AGENT_ENV_SKILL_SYNC_INTERVAL_MS` | `21600000` | positive integer | Delay between automatic skill sync runs (default 6 hours). |
| `AGENT_ENV_SKILL_SYNC_MAX_SOURCES` | `12` | positive integer | Maximum skill sources attempted in one automatic run; the rest are counted as skipped. |
| `AGENT_ENV_SKILL_SYNC_BACKOFF_MS` | `900000` | positive integer | Base backoff after a failed source; doubles per consecutive failure up to the interval. |
| `AGENT_ENV_SLA_WATCH_INTERVAL_MS` | `60000` | positive integer | How often the server checks open regressions for SLA breaches and expired snooze reminders. |

For AI inference, the same keys also power `ai_chat` with `stream: true` and `ai_embeddings`: chat uses the base URLs above, streaming uses the provider's native stream (SSE or NDJSON), and embeddings read the model from the variables above and use `AGENT_ENV_OPENAI_BASE_URL`, `AGENT_ENV_GOOGLE_BASE_URL` or `AGENT_ENV_OLLAMA_BASE_URL`. Anthropic has no embeddings endpoint, so `ai_embeddings` refuses it rather than substituting a model. See [AI inference](ai.md).

The dashboard's fixed token comes from `AGENT_ENV_UI_TOKEN` (not written to the token store) or from the one-time print of `--ui`. A local convention is to keep the value in `.agent-env/ui-token`, mode `0600`, and pass it per run: `AGENT_ENV_UI_TOKEN="$(cat .agent-env/ui-token)" node dist/index.js --ui`. The server does not read that file itself.

The browser subprocess inherits `LD_LIBRARY_PATH`, `FONTCONFIG_PATH`, `FONTCONFIG_FILE`, `XDG_DATA_DIRS`, `XDG_CONFIG_HOME` and `XDG_CACHE_HOME` from the host, which is what makes a no-root Chromium work: unpack its libraries, export `LD_LIBRARY_PATH`, and the server passes it on.

Relative paths are resolved against the server's working directory, which is the host's project directory. `--print-config` prints every value after resolution; the block below is shortened to the roots and limits people check first, and the real output carries the task, inbox, secret-store, Cloudflare, AI and catalog keys as well:

```sh
AGENT_ENV_HOME=~/agent-env node dist/index.js --print-config
```

```json
{
  "name": "agent-env",
  "version": "0.2.0",
  "home": "/home/you/agent-env",
  "memoryDir": "/home/you/agent-env/memory",
  "skillsDir": "/home/you/agent-env/skills",
  "sandboxDir": "/home/you/agent-env/sandbox",
  "tracesDir": "/home/you/agent-env/traces",
  "handoversDir": "/home/you/agent-env/handovers",
  "tokensFile": "/home/you/agent-env/tokens.json",
  "traceRetention": 5000,
  "agentLabel": "local",
  "uiHost": "127.0.0.1",
  "uiPort": 4319,
  "uiToken": "",
  "workspaceDir": "/home/you/project",
  "shell": "bash",
  "commandTimeoutMs": 30000,
  "maxTimeoutMs": 300000,
  "maxOutputChars": 20000,
  "allowUnsafeCommands": false
}
```

## Layout on disk

```
$AGENT_ENV_HOME/
  memory/
    project-stack.json           # {"key","value","tags","createdAt","updatedAt"}
    user-preferences.json
  skills/
    release-checklist/
      SKILL.md                   # YAML frontmatter + instructions
      templates/release-notes.md # optional extra files (skill_create "files")
  sandbox/
    .tmp/                        # TMPDIR for commands
    build/                       # whatever the agent put here
  traces/
    events.jsonl                 # one JSON event per line, append-only
  handovers/
    s_mx6inl_9a1b2c.json         # {id, sessionId, agent, title, summary, done, next, blockers, artifacts}
  browser/
    screenshots/                # PNGs from browser_screenshot without an explicit path
  apps.json                     # hosted apps: image, ports, URL, environment variable names
  apps/preview.env              # environment for one app, mode 0600
  tokens.json                    # {version, tokens: [{id, label, role, scopes, prefix, hash, …}]}
  sources.json                   # {version, sources: [{id, kind, target, path, ref, lastSyncAt, lastError}]}
  sources/anthropics-skills.json # cached listing of one source, refreshed after 60 minutes
  sources/git/acme-gitlab/repo/  # shallow clone of a git source, updated on each refresh
```

`$AGENT_ENV_WORKSPACE_DIR` is your code, untouched otherwise. The sandbox never writes into the workspace unless a command asks it to with an explicit path.

### Memory file format

```json
{
  "key": "project/stack",
  "value": "Bun + Vite + Hono; tests with vitest.",
  "tags": ["project"],
  "createdAt": "2026-01-01T10:00:00.000Z",
  "updatedAt": "2026-01-02T09:30:00.000Z"
}
```

The file name is the key, slugged (lowercase, `[a-z0-9._-]`, everything else `-`). A key that would collide with a different key on disk gets a short hash suffix, so `Project/Stack` and `project-stack` can coexist.

### Skill folder format

```markdown
---
name: release-checklist
description: How to cut and verify a release of this project.
updated: 2026-01-01T00:00:00.000Z
---

# Release checklist

1. Run `npm run typecheck` and `npm test`.
2. Bump the version, write the changelog entry.
3. Tag and push; confirm CI is green.
```

Extra files passed to `skill_create` are written next to `SKILL.md` and listed by `skill_read`.

An imported skill carries two more fields, written by `skill_import` / `skill_sync` and returned by `skill_list` and `skill_read`:

```markdown
source: github:anthropics/skills/skills/pdf@main
source_url: https://github.com/anthropics/skills/tree/main/skills/pdf
```

`source` is the provenance: re-importing the same value replaces the skill, anything else needs `overwrite: true`. See [Imported skills and tools](sources.md).

### Trace event format

```json
{
  "id": "tr_mx6inla31539b7",
  "ts": "2026-12-02T19:25:58.011Z",
  "sessionId": "s_mx6inl_9a1b2c",
  "agent": "local",
  "kind": "tool",
  "tool": "fs_edit",
  "status": "ok",
  "durationMs": 12,
  "args": "{\"path\":\"src/app.ts\",…}"
}
```

`kind` is `session-start`, `session-end`, `tool` or `custom`. Anything whose argument key looks like a secret (`token`, `secret`, `password`, `authorization`, …) is stored as `[redacted]`; tool output is never stored. A truncated last line (the process was killed mid-write) is skipped on read.

### Token store format

```json
{
  "version": 1,
  "tokens": [
    {
      "id": "1a2b3c4d",
      "label": "triage-bot",
      "role": "agent",
      "scopes": ["traces:read", "handovers:write"],
      "prefix": "aenv_1a2b3c4d",
      "hash": "9f2c…",
      "createdAt": "2026-12-02T19:20:00.000Z",
      "expiresAt": null,
      "lastUsedAt": "2026-12-02T20:02:11.000Z",
      "uses": 14,
      "revokedAt": null
    }
  ]
}
```

The secret itself is never written. Deleting the file revokes every token at once.

## Memory limits (bounded caches and buffers)

The server keeps a few in-memory caches and registries; all are bounded and every limit can be changed with an `AGENT_ENV_*` variable. The trace file stays on disk with `AGENT_ENV_TRACE_RETENTION` (default 4000 events); `TraceStore` caches parsed events only up to `AGENT_ENV_TRACE_CACHE_MAX_EVENTS` (5000), `AGENT_ENV_TRACE_CACHE_MAX_BYTES` (8000000) and `AGENT_ENV_TRACE_CACHE_TTL_MS` (30000), and invalidates the cache when the file changes. ContextGuard keeps `AGENT_ENV_CONTEXT_GUARD_MAX_SESSIONS` (150) sessions, `AGENT_ENV_CONTEXT_GUARD_SESSION_TTL_MS` (86400000) idle expiry, `AGENT_ENV_CONTEXT_GUARD_MAX_FAILURES` (100) failure streaks per session, `AGENT_ENV_CONTEXT_GUARD_CACHE_MAX_ENTRIES` (50) and `AGENT_ENV_CONTEXT_GUARD_CACHE_MAX_BYTES` (1000000) per session, `AGENT_ENV_CONTEXT_GUARD_CACHE_MAX_TOTAL_BYTES` (8000000) in total for the read cache (LRU eviction), and `AGENT_ENV_CONTEXT_GUARD_RECENT_EVENTS` (60) recent events. The console bounds its maps with `AGENT_ENV_EXTERNAL_MCP_SESSIONS_MAX` (200), `AGENT_ENV_MEMORY_SESSIONS_MAX` (200), `AGENT_ENV_SSE_TICKETS_MAX` (200), `AGENT_ENV_AUTH_FAILURE_KEYS_MAX` (1000), `AGENT_ENV_SCOPE_ELEVATIONS_MAX` (200) and `AGENT_ENV_ELEVATION_LOG_MAX` (100). Production (`npm start`, the Docker image) also starts Node with `--max-old-space-size=192 --max-semi-space-size=4`; without the cap, RSS grows about +50% from 100 to 1000 mixed calls, with it about +10-11% and RSS after 100 calls stays under 450 MB. The cap costs about 5% sequential time (6.2-6.4 s to 6.6 s for 1000 mixed calls in paired runs); raise the limit if latency matters more than memory. The load test and the before/after table live in `console/docs/proof-agent-ux/startup.md`.

### Per-owner limits (R608)

Beside the global caps (200 external sessions, 200 elevations, 500 gateway cache entries) three in-memory tables have a per-owner limit. For sessions the owner is the token id or `tok_` plus the bearer hash; for elevations it is the agent id when the token belongs to an agent, then the token id, then `tok_` plus the bearer hash; for the gateway cache it is the existing caller identity. The soft default removes the owner's oldest row and never touches another owner; the hard flag refuses the request instead (HTTP 429, JSON-RPC code `SESSION_LIMIT` or `ELEVATION_OWNER_LIMIT`).

| Variable | Default | Range | Meaning |
| --- | --- | --- | --- |
| `AGENT_ENV_OWNER_SESSION_LIMIT` | `10` | 1-200 | Live named sessions (and legacy `mcp_*` sessions) per owner. Synthetic `http_*` rows are not counted. |
| `AGENT_ENV_OWNER_SESSION_TTL_MS` | `1800000` (30 min) | 60000-86400000 | Idle lifetime of a named external session row, measured from its last request. `http_*` rows always expire after 5 min. |
| `AGENT_ENV_OWNER_ELEVATION_LIMIT` | `5` | 1-200 | Live write-scope elevation grants per owner across the owner's bearer tokens. |
| `AGENT_ENV_OWNER_CACHE_LIMIT` | `100` | 1-10000 | Gateway cache entries per caller; the caller's own least-recently-used entry is evicted. The global 500 cap stays. |
| `AGENT_ENV_OWNER_LIMITS_HARD` | unset (soft) | `1`/`true`/`yes`/`on` | Turns the per-owner session and elevation limits into a hard refusal (429) instead of evicting the owner's oldest row. |

The gateway cache policy file (`gateway-cache-policy.json`) also stores `maxEntriesPerCaller`; `PUT /api/operator/gateway-cache` accepts it and the environment value is used as the default when the file has none. `GET /api/mcp/sessions` and `GET /api/mcp/elevations` report the active limits.

### Lazy tool schemas

The production bundle builds its tool catalogue once at build time: `console/scripts/generate-tool-catalog.mts` runs the real registrations and captures the exact `tools/list` definitions for both protocol eras (title, description, annotations, icons, `_meta`, input and output JSON Schemas) together with the tools digest. At startup the server parses this catalogue and registers lightweight list entries; it does not build any of the 376 tool Zod schemas or handlers. The first `tools/call` of a tool evaluates that tool's registration, builds its Zod schema and handler once, and keeps them in a per-profile cache. Concurrent first calls share the same build, an unknown tool fails without building anything, and `tools/list` returns the same console catalogue (376 entries, identical descriptions and schemas) as the full registration path (all seven profile hashes match `console/docs/proof-agent-ux/tools-snapshot.json`). Dynamic macro tools, bridge tools and a changed healed-docstring set fall back to the full registration path. In the local benchmark this cut RSS after start from 264.8 MB to 227.8 MB and cold start from 1143 ms to 1099 ms; the full 1000-call / 200-session check still passes (growth 11.5%, after GC +6.1%). The build also adds `console/scripts/generate-tool-catalog.mts`; `AGENT_ENV_LAZY_DIAGNOSTICS=1` logs `[lazy-tools] build <name>` lines on stderr for tests and troubleshooting.

### Startup memory and cold start (R14)

In the remaining 227.8 MB RSS after startup, about 130 MB is the empty Node v24.22.1 process and about 28 MB is the HTTP, MCP SDK and Express/Zod runtime floor (bare HTTP/MCP server with 0-1 tool: 153-163 MB, median 158 MB). The server modules, stores and routes add about 27 MB before `initialize` (mostly the ASCII bundle source 3.0 MB plus Zod chunk 0.5 MB, V8 code/bytecode and ~60 stores), and the legacy `initialize` session adds about 4 MB. The tool catalogue, locale tables and optional clients add 0 MB at startup: the catalogue is a 76 KB base64 gzip blob plus an 8 KB metadata index in the bundle and is decoded and registered only on the first `tools/list` or `tools/call`; the six locale catalogues are gzip files in `dist-server/locales/` loaded per language; `@google/genai` and `@modelcontextprotocol/client` live in lazy chunks; `createDemoGitService` runs on the first `/api/git/*` request. The cuts that make this work are pure-ASCII bundle source (V8 keeps the source string one byte wide instead of two, about 12 MB), gzip locales (about 22 MB), packed/deferred catalogue metadata, lazy chunks, small UTF-8/MIME shims replacing the duplicate `iconv-lite` tables and `mime-db`, and `--max-semi-space-size=4` (about 8 MB). The R14 benchmark measures 188.9 MB RSS after start (cold-run samples 178.4-193.3 MB; diagnostic listening 185.0 MB) and 586.8 ms cold start; of those 586.8 ms, 348.6 ms is Node boot plus ESM import/evaluation, 191.8 ms is app/store/route setup and 58.7 ms is the first `initialize` (separate 3-run diagnostic medians; before R14: 1098.8 ms total, with 612.8 ms imports, 318.7 ms setup and 100.9 ms initialize). The first `tools/list` takes about 90 ms because it decodes and registers the deferred catalogue and loads the lazy `gpt-tokenizer` r50k_base encoding; the first `tools/call` adds about 11 MB (RSS 199.8 MB). The 1000-call / 200-session load test still passes: start 192.4 MB, after 100 calls 218.3 MB, after 1000 calls 243.7 MB (+11.6%), after forced GC 223.0 MB (+15.9% over start). The full breakdown table, measurements and all seven unchanged `tools/list` hashes are in `console/docs/proof-agent-ux/startup.md`; `AGENT_ENV_STARTUP_DIAGNOSTICS=1` prints the phase timestamps and memory marks on stderr.

## Common setups

### One memory, many projects

Keep `AGENT_ENV_HOME` at a fixed path and change only the workspace:

```json
{
  "mcpServers": {
    "agent-env": {
      "command": "node",
      "args": ["/opt/agent-env-mcp-server/dist/index.js"],
      "env": {
        "AGENT_ENV_HOME": "/home/you/agent-data",
        "AGENT_ENV_WORKSPACE_DIR": "/home/you/project-a"
      }
    }
  }
}
```

Register the server once per project, all pointing at the same `AGENT_ENV_HOME`. Notes then carry over between projects; use tags (`["project-a"]`) to keep them apart.

### Per-project isolation

Point `AGENT_ENV_HOME` inside the project (`.agent-env`), and add `.agent-env` to `.gitignore`. Each checkout gets its own memory, skills and sandbox.

### Read-only exploration

Point `AGENT_ENV_WORKSPACE_DIR` at a directory you do not mind changing and leave the workspace out of the host config: `fs_*` still works, but its root is the sandbox. Or give the workspace a read-only filesystem mount — the tools surface `EACCES` as a clear error.

### Slow or large builds

```json
"env": { "AGENT_ENV_COMMAND_TIMEOUT_MS": "180000", "AGENT_ENV_MAX_OUTPUT_CHARS": "60000" }
```

The per-call `timeout_ms` argument still wins when it is smaller. For anything longer than five minutes, start it in the background inside the sandbox and poll.

## Multiple instances

There is no daemon: each session is an independent process reading and writing the same folders, and every agent with the same `AGENT_ENV_HOME` sees the same memory, skills and handovers.

Writes to one memory key, one skill or one handover take turns through a lock in a `.locks` folder beside the data, so two agents appending to the same key or handover at the same instant both keep their lines. A full overwrite is still last-writer-wins, and each record lists every contributor (`author`, `authors`). A lock left by a killed process is ignored after 15 s; a writer waits up to 10 s. See [Sharing knowledge](sharing.md).

To share knowledge between machines, point `AGENT_ENV_MEMORY_DIR`, `AGENT_ENV_SKILLS_DIR` and `AGENT_ENV_HANDOVERS_DIR` at a shared or synced folder and keep `AGENT_ENV_HOME` (tokens, traces) local.

## Local usage learning (console, R54)

The console server counts tool calls and `tool_search` outcomes in `$AGENT_ENV_HOME/usage-learning.json` and never sends them outside the machine. `AGENT_ENV_USAGE_LEARNING=0` turns counting, ranking and the report off; `AGENT_ENV_USAGE_RANKING=0` keeps counting and the report but disables the ranking bonus and pins. `AGENT_ENV_USAGE_LEARNING_FILE` changes the state file (default `$AGENT_ENV_HOME/usage-learning.json`), `AGENT_ENV_USAGE_LEARNING_TTL_MS` the TTL (default 30 days), `AGENT_ENV_USAGE_LEARNING_MAX_BYTES` the byte cap (default 262144), `AGENT_ENV_USAGE_RANKING_WEIGHT` the small weight (default 4), `AGENT_ENV_USAGE_RANKING_DECAY_MS` the half-life (default 7 days) and `AGENT_ENV_USAGE_PIN_LIMIT` the gateway pinned tools (default 5). The read-only `usage_learning_report` tool and `GET /api/usage-learning` return the report; see [console/docs/usage-learning.md](../../console/docs/usage-learning.md).


## SLA routing and digest (console, R528)

- `AGENT_ENV_SLA_ROUTES` — JSON object mapping a team name, on-call label or
  `default` to `{ "level1": "target", "level2": "target" }` (a string value is
  shorthand for level 1 with `sla-lead` as level 2). Resolution order: task
  team, then on-call, then `default`, then fallback (`onCall`/`team`/`assignee`/
  `oncall`, level 2 `sla-lead`). At most 50 routes; labels are redacted and
  capped at 80 chars. Example:
  `{"platform":{"level1":"platform-oncall","level2":"platform-lead"},"default":{"level1":"oncall","level2":"sla-lead"}}`.
- `AGENT_ENV_SLA_SECOND_LEVEL_MINUTES` — minutes after the first SLA breach
  before the one-time second-level escalation, default `30`, bounded `1–1440`.
- `AGENT_ENV_SLA_DIGEST_HOUR_UTC` — UTC hour (0–23, default `8`) at/after which
  the daily SLA digest is built once per UTC day. State is stored in
  `$AGENT_ENV_HOME/sla-digest-state.json` under `$AGENT_ENV_HOME/.locks` with
  mode 0600; the digest event fires only when at least one regression is open.
