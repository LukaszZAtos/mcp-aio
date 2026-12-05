# Dashboard, tokens, traces and handovers

The server is the agent's environment; the dashboard is yours. One process, one page, the same files the MCP tools write.

```sh
# from the package directory, or ./node_modules/.bin/agent-env-mcp from an install
node dist/index.js --ui
node dist/index.js --ui --port 5000 --host 127.0.0.1
```

## First start, from nothing

1. Run the command above **from the package folder** (or set `AGENT_ENV_HOME` first). It creates `AGENT_ENV_HOME` — default `./.agent-env` in the current directory — with empty `memory/`, `skills/`, `traces/`, `handovers/`, `sandbox/` and a new token store.
2. It prints the URL and, because no admin token exists yet, exactly one secret:

```
agent-env console 0.2.0
  url        http://127.0.0.1:4319
  roots      memory=/home/you/agent-data/memory
             traces=/home/you/agent-data/traces
             handovers=/home/you/agent-data/handovers
  admin      created now, shown once below
  token      aenv_1a2b3c4d_5e6f...
             paste it into the page. It is stored hashed, so copy it now.
  agents     agent-env-mcp --token-create "my-agent"
  stop       Ctrl+C
```

3. Open the URL and paste the `token` value into the Connect form. The page keeps it in `sessionStorage` for that tab and sends it as `Authorization: Bearer …` on every request.
4. You land on Overview with every count at zero. That is the expected state: start an MCP session or POST to `/api/traces`, and the numbers fill in. `http://127.0.0.1:4319/#token=…` fills the form in for you.
5. Behind a dev preview, port-forward or reverse proxy, start with `--host 0.0.0.0` so the proxy can reach the port and open the proxy's origin. The page calls `/api/*` relatively, so it works there unchanged, but `sessionStorage` is per origin: paste the token again on the proxy hostname (and again on `localhost` or a different `--port`). A reload keeps it; a new origin does not. If the preview forwards only one reserved port, pass it with `--port` — the default is 4319.
6. An embedded preview panel that fetches `/` itself and forwards neither the path, the query string nor `#token=…` always lands on Connect: paste the token there once (the local convention is `.agent-env/ui-token`, the file you pass as `AGENT_ENV_UI_TOKEN`) and that tab keeps the session through reloads. A plain tab at `http://<origin>/#token=…` signs in without pasting. There is no URL carrier the panel itself preserves, so the panel cannot arrive pre-authenticated.

Only the SHA-256 hash reaches `$AGENT_ENV_HOME/tokens.json`. A later start does not print the token again — that is what "shown once" means:

- Missed it? Mint a new admin token: `node dist/index.js --token-create "dashboard" --role admin`.
- Want to forget every token? Delete `$AGENT_ENV_HOME/tokens.json` and restart; a fresh admin token is printed once.
- In containers and CI, skip all of this with `AGENT_ENV_UI_TOKEN`: no token is written to disk and that value is the admin token.

The console reads the files directly, so it shows the state of a session that is still running. It is a separate process from the stdio server: start it whenever you want, stop it with Ctrl+C.

## What is on each tab

| Tab | Shows | Actions |
| --- | --- | --- |
| Overview | sessions, calls, failures, p50/p95, the open tasks, the stored secrets, memory, skills, handovers, API tokens, estimated context tokens, roots, limits, the toolchain (browser, Docker and every runtime), tool groups | — |
| Traces | the newest events with time, session, tool, kind, status, duration and a detail column; filters by status and tool; refreshes every 5 s | — |
| Analysis | plain-language findings, totals, per-tool calls/errors/latencies/tokens with a share bar, token-heavy calls, daily timeline, slowest calls, grouped failures, sessions without a handover | — |
| Assist | the five assistance tools with what each does locally and with a model, whether a provider is configured, and a file picker over the workspace | run any of the five — paste a log or text, or point at a file / the repository: the result shows its `local`/`model` badge, provider, tokens, truncation, findings, causes, explanation, next step or Markdown, and the raw JSON. The local modes need `memory:read`; naming a provider needs `admin` because it spends quota |
| Handovers | one entry per session, most recently updated first | read the full handover, delete |
| Tasks | the shared plan with a status pill per task, its agent, the time it moved, and a **lease** column: who holds the task, how much of the lease is left and when it expires, marked `expired` once it lapses; open, in progress, done and dropped are counted above it | add a task, move one to another status, claim one (a 30-minute lease like `task_claim`, refused with the holder and the time left when somebody else holds it), take over an expired one, release your own, remove one (`admin`) |
| Secrets | stored names with description, length, author and age, the file, its mode and whether the key comes from `AGENT_ENV_SECRET_KEY` or a generated file. No value is ever rendered | store a secret (the input is a password field and never comes back), delete one (`admin`) |
| Tokens | every issued token with scopes, uses, last use, expiry and state | create agent or admin tokens, copy a new secret once, revoke |
| Apps | the Docker engine (ready, or the error and the fix) and every hosted app with status, URL, image, ports | read logs, start/stop, remove |
| Pages | every Cloudflare Pages project on the account: stable URL, latest deployment and stage, the workspace folder a deploy from this home came from, and each project's deployment history and custom domains | publish a built folder, read a project's deployment history, roll production back to an earlier deployment, attach or detach a custom domain, delete a project — every removal behind a confirmation, and no token or account id is ever rendered |
| DNS | the Cloudflare zones this token can read, and the records of the selected zone with type, name, content, TTL and proxy state | add a record (the seven content types, with TTL and the proxied flag), edit one in a form prefilled from the record, and delete one behind a confirmation; no token or account id is ever rendered |
| Memory | all notes with tags, size, preview, author and the agents that contributed | read, delete |
| Skills | the library with descriptions, file counts, the agents that wrote and revised each skill, and which ones were imported | read instructions, delete |
| Sources | the source registry: kind, target, cached entry count, age of the listing and the last error, plus a catalog panel | browse a source and import a skill with its files and provenance (`admin` needed to import); a failed import keeps its reason in the panel, and a conflict offers **replace it** |

## Tokens

A token looks like `aenv_<id>_<32 hex chars>`. Scopes:

| Scope | Allows |
| --- | --- |
| `traces:read` | read traces, analysis and the overview |
| `traces:write` | POST trace events |
| `handovers:read` | list and read handovers |
| `handovers:write` | create or update handovers |
| `memory:read` | read memory notes, skills, the task plan and secret metadata (names, descriptions, lengths — never values) |
| `apps:read` | list hosted apps, read their logs, and list the Cloudflare Pages projects and their deployments |
| `apps:write` | start, stop, restart and remove a hosted app, and publish, roll back, attach or detach a domain, or delete a Pages project |
| `dns:read` | list Cloudflare zones and read a zone's DNS records |
| `dns:write` | create and delete DNS records in a zone |
| `admin` | everything, including creating and revoking tokens, deleting notes, skills and handovers, importing skills, moving tasks and storing or deleting secrets |

Create one from the console, or headless:

```sh
node dist/index.js --token-create "triage-bot"                              # default scopes
node dist/index.js --token-create "nightly-report" --scopes traces:read \  # read-only
  --expires-days 30
node dist/index.js --token-create "ops" --role admin                        # full access
node dist/index.js --token-list
node dist/index.js --token-revoke aenv_1a2b3c4d
```

`token_create` (the MCP tool) only mints **agent** tokens, so a session cannot give itself admin rights. Admin tokens come from the CLI or the console. Every verification bumps `uses` and `lastUsedAt`, which is what the Tokens tab shows.

For containers and CI, `AGENT_ENV_UI_TOKEN` sets one fixed admin token without writing it to disk:

```sh
AGENT_ENV_UI_TOKEN="$(cat /run/secrets/agent-env-ui)" node dist/index.js --ui --host 0.0.0.0
```

For a local checkout the same mechanism uses a file in the data folder, mode `0600` and ignored by git:

```sh
mkdir -p .agent-env
node -e "process.stdout.write(require('crypto').randomBytes(32).toString('hex')+'\n')" > .agent-env/ui-token
chmod 600 .agent-env/ui-token
AGENT_ENV_UI_TOKEN="$(cat .agent-env/ui-token)" node dist/index.js --ui
```

The server does not read `.agent-env/ui-token`; the shell passes its contents in the variable. With it set, the banner says `admin  AGENT_ENV_UI_TOKEN`, `--print-config` shows `"uiToken": "[set]"`, and no admin token is written to `tokens.json` for that run. Set it, use it, and keep it out of the repository. Binding anywhere other than loopback puts a token-gated console on the network — do that only behind your own proxy or on a trusted network.

## Traces

Every MCP tool call is traced automatically — install of the recorder happens once at boot, before any tool is registered:

```json
{"id":"tr_mx6inla31539b7","ts":"2026-12-02T19:25:58.011Z","sessionId":"s_mx6inl_9a1b2c","agent":"laptop","kind":"tool","tool":"fs_edit","status":"ok","durationMs":12,"args":"{\"path\":\"src/app.ts\",\"find\":\"…\"}"}
```

- `kind`: `session-start`, `session-end`, `tool`, `custom`.
- `status`: `ok` or `error` (a tool that returned `isError`).
- `args` is a redacted, truncated summary; anything whose key looks like a secret (`token`, `secret`, `password`, `authorization`, …) is replaced with `[redacted]`. Tool output is never stored.
- The log is `$AGENT_ENV_HOME/traces/events.jsonl`, append-only, one event per line, capped at `AGENT_ENV_TRACE_RETENTION` events (5000 by default, oldest dropped).

Agents add their own steps with `trace_record` — a deploy, an HTTP request, a decision — so the timeline covers work that did not go through a tool.

The Analysis tab (and `trace_analyze`) computes over the window:

- totals: events, calls, failures, error rate, average, p50, p95, max, estimated tokens and tokens spent on failures
- per tool: calls, errors, error rate, p50/p95/max, estimated tokens and average tokens per call, last use
- per session: agent, start, end, calls, errors, lifetime, estimated tokens, whether it is active (no `session-end` and activity in the last five minutes)
- slowest calls, the token-heaviest calls, repeated identical calls with the saving a single call would have given, grouped failure messages, a per-day timeline
- handover coverage and the session ids with no handover
- `insights`: sentences such as "`fs_grep` is the slowest by p95: 812 ms over 12 calls", "`fs_read` accounts for 62% of them: 24100 tokens over 6 calls" or "2 of 3 sessions have no handover yet"

## Handovers

A handover is the note one session leaves for the next one:

```json
{
  "id": "s_mx6inl_9a1b2c",
  "sessionId": "s_mx6inl_9a1b2c",
  "agent": "laptop",
  "title": "Dashboard and tokens",
  "summary": "Built the console, wired tracing at boot, added the smoke checks.",
  "done": ["dashboard page", "token scopes", "153-check suite"],
  "next": ["run it against a fresh clone"],
  "blockers": [],
  "artifacts": ["docs/dashboard.md"],
  "createdAt": "2026-12-02T19:20:00.000Z",
  "updatedAt": "2026-12-02T19:31:00.000Z"
}
```

`handover_save` writes it (one per session by default, `mode: "append"` merges), `handover_list` and `handover_read` read it back, `briefing` opens with the three newest, and the Analysis tab lists the sessions that never wrote one. The MCP tool description tells the agent to write one before it stops; that is the cheapest way to keep a long task alive across context windows.

## HTTP API

Everything the page does is a JSON call, so the same operations work from a script. Send `Authorization: Bearer <token>`; bodies are JSON.

| Method | Path | Scope | Purpose |
| --- | --- | --- | --- |
| GET | `/api/health` | none | liveness, version |
| GET | `/api/me` | any token | label, role, scopes |
| GET | `/api/overview` | `traces:read` | counts, roots, limits, tool groups |
| GET | `/api/capabilities` | any token | browser, Docker engine and every probed toolchain, with hints for missing ones (cached 20 s) |
| GET | `/api/traces?limit=&tool=&status=&session_id=` | `traces:read` | recent events |
| POST | `/api/traces` | `traces:write` | record a step |
| GET | `/api/analysis?limit=&session_id=` | `traces:read` | the analysis above |
| GET | `/api/assist` | `memory:read` | the five assist tools, their fields and the provider state (`ready_providers`, `model_mode`) |
| GET | `/api/assist/files` | `memory:read` | workspace files for the picker, four levels deep, at most 400 |
| POST | `/api/assist/{tool}` | `memory:read`, or `admin` when `provider` is set | run one assist tool with the arguments of the MCP tool; the response is its result plus `tool` |
| GET | `/api/handovers`, `/api/handovers/{id}` | `handovers:read` | list, read |
| POST | `/api/handovers` | `handovers:write` | create or update |
| DELETE | `/api/handovers/{id}` | `admin` | delete |
| GET | `/api/tokens` | `admin` | list, never the secret |
| POST | `/api/tokens` | `admin` | create, returns the secret once |
| DELETE | `/api/tokens/{id}` | `admin` | revoke |
| GET | `/api/memory`, `/api/memory/{key}` | `memory:read` | list, read |
| DELETE | `/api/memory/{key}` | `admin` | delete |
| GET | `/api/skills`, `/api/skills/{slug}` | `memory:read` | list, read |
| GET | `/api/sources` | `memory:read` | source registry with cached listing age and last error |
| GET | `/api/tasks?status=&query=&limit=` | `memory:read` | the shared plan with counts per status and the file it lives in |
| POST | `/api/tasks` | `admin` | add a task; body `{title, note?, status?}` |
| POST | `/api/tasks/{id}` | `admin` | change a task's status; body `{status}` |
| DELETE | `/api/tasks/{id}` | `admin` | remove a task |
| GET | `/api/secrets` | `memory:read` | names, descriptions, lengths and ages — never a value |
| POST | `/api/secrets` | `admin` | store a secret; body `{name, value, description?, overwrite?}`; the response has no value |
| DELETE | `/api/secrets/{name}` | `admin` | delete a secret |
| POST | `/api/sources/{id}/browse` | `memory:read` | read a source's catalog (and cache it); body `{query, refresh}` |
| POST | `/api/sources/{id}/import` | `admin` | import one skill with its files and provenance; body `{name, path, overwrite}` |
| DELETE | `/api/skills/{slug}` | `admin` | delete |
| GET | `/api/apps` | `apps:read` | engine state and hosted apps with live status |
| GET | `/api/apps/{name}/logs?tail=` | `apps:read` | container output |
| POST | `/api/apps/{name}/start\|stop\|restart` | `apps:write` | change state |
| DELETE | `/api/apps/{name}?volumes=true` | `apps:write` | remove the app |
| GET | `/api/pages` | `apps:read` | Cloudflare Pages projects with their latest deployment and the folder this home deployed |
| POST | `/api/pages/deploy` | `apps:write` | publish a built folder; body `{directory, project?, branch?, commit_message?}` |
| GET | `/api/pages/{project}/deployments` | `apps:read` | the project's newest 10 deployments, newest first |
| POST | `/api/pages/{project}/rollback` | `apps:write` | restore an earlier deployment; body `{deployment_id?, confirm: true}` |
| GET | `/api/pages/{project}/domains` | `apps:read` | the project's custom domains with state and validation records |
| POST | `/api/pages/{project}/domains` | `apps:write` | attach a hostname; body `{domain}` |
| DELETE | `/api/pages/{project}/domains/{domain}?confirm=true` | `apps:write` | detach a hostname from the project |
| DELETE | `/api/pages/{project}` | `apps:write` | delete a Pages project and its record |
| GET | `/api/dns/zones` | `dns:read` | the zones on the account, with state and nameservers |
| GET | `/api/dns/zones/{zone}/records?name=&type=&limit=` | `dns:read` | a zone's records, `limit` at most 500 |
| POST | `/api/dns/zones/{zone}/records` | `dns:write` | create a record; body `{type, name, content, ttl?, proxied?, priority?, comment?}` |
| PATCH | `/api/dns/zones/{zone}/records/{id}` | `dns:write` | change a record; any of those fields plus `confirm: true` |
| DELETE | `/api/dns/zones/{zone}/records/{id}?confirm=true` | `dns:write` | delete a record |

```sh
TOKEN=aenv_1a2b3c4d_5e6f...   # from --token-create
BASE=http://127.0.0.1:4319

curl -s -H "Authorization: Bearer $TOKEN" $BASE/api/analysis | head -40

curl -s -X POST $BASE/api/traces \
  -H "Authorization: Bearer $TOKEN" -H 'content-type: application/json' \
  -d '{"sessionId":"ci-1042","name":"npm test","status":"ok","durationMs":4213,"note":"github actions"}'

curl -s -X POST $BASE/api/handovers \
  -H "Authorization: Bearer $TOKEN" -H 'content-type: application/json' \
  -d '{"sessionId":"ci-1042","title":"Nightly build","summary":"Green.","done":["tests"],"next":["tag"]}'
```

Responses are `application/json` with `cache-control: no-store`. Errors are `{"error": "…"}` with 400 (bad input), 401 (missing or invalid token), 403 (scope missing), 404 (no such record) or 413 (body over 1 MB).

## How it is contained

- Bound to `127.0.0.1` unless you change `AGENT_ENV_UI_HOST`; there is no unauthenticated endpoint except `/api/health` and the page itself (which is a static document).
- Every API call needs a token; agent tokens only reach what their scopes allow, and destructive actions (delete, revoke, mint) need `admin`.
- The secret is stored hashed, shown once, never returned by a list endpoint, and matched in constant time.
- Requests are same-origin by design: the page talks to `/api/*` on the origin that served it, so there is no CORS surface.
- The page sets a Content-Security-Policy that allows only its own inline script and style; no CDN, no external font, no analytics.

What it does not do: it is not a multi-user service, has no password reset, no rate limiting and no audit log beyond `lastUsedAt`/`uses` per token. Treat it as a local console for one operator.
