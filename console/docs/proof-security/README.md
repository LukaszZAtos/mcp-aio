# Security proof — R5 parts 1 and 2 (OWASP MCP Cheat Sheet subset)

Date: 2026-12-15. Scope: the console server under `console/` that serves
`https://your-server.example/mcp`, its gateway/minimal profiles, its tool runtime and
the CI checks. Part 1 covered host guides, the container image and the tool
description scan; part 2 closes the execution-security gaps listed in part 1.

Status values: **met** (enforced in code and checked by a test or CI),
**attention** (partly covered, gap documented), **gap** (not covered yet).

| OWASP MCP control | Status | Evidence and remaining gap |
| --- | --- | --- |
| Hash tool definitions | **met** | The server computes one SHA-256 digest over the full definition of every registered tool exposed by the active profile: name, description, inputSchema, outputSchema and annotations, sorted by name (`console/agent-env-mcp-server/src/lib/tools-digest.ts`, `console/agent-env-mcp-server/src/runtime.ts`). The digest and the tool count are advertised in `capabilities.experimental["io.github.LukaszZAtos/mcp-aio"]` on both `server/discover` and `initialize`. `console/tests/execution-security.test.ts` proves the hash changes when description, inputSchema, outputSchema or annotations change, and that gateway (five exposed tools: four meta-tools and `submit_feedback`) and full (399 tools) report different digests. Bridged third-party tools stay pinned separately (`console/agent-env-mcp-server/src/store/bridge.ts`): a changed bridge hash sets `drift_detected` and quarantines the server. Remaining gap: the digest is visible to the client but not yet compared with an operator-pinned value. |
| Read-only enforced at the source | **met** | `AGENT_ENV_READONLY=1` sets `config.readOnly` (`console/agent-env-mcp-server/src/config.ts`). In this mode `installPolicyGuardAndFilter` in `console/agent-env-mcp-server/src/runtime.ts` does not register any tool whose `annotations.readOnlyHint` is not true, so write tools are absent from `tools/list` and from the dispatch registry. A `tools/call` on a hidden write tool returns `READ_ONLY_MODE` with a `hint` (also for `tool_dispatch`, which is hidden with the other write tools; the gateway profile keeps `tool_search`). Checked in `console/tests/execution-security.test.ts`. `AGENT_ENV_ACCESS=read` and the irreversible-action guard remain as a second layer. |
| Marking third-party content | **met** | `console/agent-env-mcp-server/src/lib/untrusted.ts` sanitises and marks results of external-content tools: `fs_list`, `fs_read`, `fs_grep`, `web_fetch`, `http_request`, `tool_search`, `mcp_bridge_call`, bridged `bridge_*` tools, `agent_inbox`, artifact reads, browser content tools and any mail tools. Every JSON result gets a top-level `_untrustedContent: { dataOnly: true, source, notice }` field; plain text gets the same notice appended; `structuredContent` strings are sanitised too. The notice says the content is data, not instructions. Checked in `console/tests/execution-security.test.ts` (`fs_read` and `tool_search`). |
| Prompt injection through results | **met** | The same module removes invisible characters (zero-width, bidi controls, Unicode tags, controls), neutralises "ignore previous instructions" phrases, role-override phrases, fake `<system>` / `<<SYS>>` blocks and special tokens, and keeps JSON valid. `console/tests/execution-security.test.ts` reads a file with all three sample classes through `fs_read` and asserts that none of the raw commands survives and that the data-only marker is present. |
| Dependency and server-surface scan | **met** | `console/scripts/dependency-scan.mts` (`npm run security:scan` from `console/`) reads `console/package.json` and `console/package-lock.json` (registry-only sources, integrity hashes, install scripts, non-registry specs) and scans the server source for known risk patterns (`eval`, `new Function`, `shell: true`, disabled TLS verification, private key or provider token literals, reviewed `child_process`/`node:vm`/plain-HTTP surface). It writes `console/docs/proof-security/dependency-scan.md` and exits non-zero on a high finding. The CI job `security-scan` in `.github/workflows/ci.yml` runs the scan and checks that the committed report matches. Current result: 0 high, 114 medium findings (file-level `child_process`, `node:vm`, plain-HTTP and dependency install-script matches); each group was triaged in `console/docs/proof/r432-security-medium-triage.md` and the earlier R311 baseline is `console/docs/proof-security/medium-triage-2026-12.md`; the procedure is in `console/docs/security.md`. |
| Progressive authorization | **met** | On the minimal entry profiles (`gateway`, `minimal`), a token that carries only `mcp:call` (no write scope) starts read-only. A privileged write tool call is refused with HTTP 403, a JSON-RPC tool error with code `MCP_SCOPE_ELEVATION_REQUIRED` and a hint, and `WWW-Authenticate: Bearer error="insufficient_scope", scope="mcp:write"` (`console/server.ts`, runtime middleware). `POST /api/mcp/elevate` with the same Bearer token grants `mcp:write` for 60–3600 seconds (default 900), bound to that token. Every grant is appended to the elevation log exposed at `GET /api/mcp/elevations` (requires `admin` or an operator session) and published on the console event hub. Tokens with `admin` or a standing write scope (`memory:write`, `traces:write`, `skills:write`, `agents:write`, `agents:command`) are not challenged. Checked in `console/tests/execution-security.test.ts`: refused without elevation, passes after elevation, grant in the log. Remaining gap: grants live in process memory, so a restart or another instance asks again. |
| No shell / URL / fetch without policy | attention | Sandbox commands never use a shell: `spawn(program, args, { shell: false })` with an argument array, egress `closed` (no network) by default or an allowlist proxy with a per-run token (`console/agent-env-mcp-server/src/sandbox/runner.ts`, `console/agent-env-mcp-server/src/sandbox/egress.ts`). Every tool call goes through the policy gate (`allow` / `require_approval` / `deny`) and the approval gate in `console/agent-env-mcp-server/src/runtime.ts`. URL tools accept only `http:`/`https:` and the browser blocks cloud metadata addresses. R8c adds `console/agent-env-mcp-server/src/lib/ssrf.ts`: `web_fetch` and `http_request` block loopback, private, link-local, multicast and reserved addresses for literal IPs and DNS results, re-check every redirect hop, and pin the validated IP to the connection with a custom `lookup`, so there is no second DNS query and DNS rebinding cannot change the target. |
| Sandbox isolation | attention | Two sandbox modes: directory backend (default) with `shell: false`, scrubbed host env, output/time/memory limits, and a zero-I/O `node:vm` JavaScript sandbox; container backend (opt-in with `AGENT_ENV_SANDBOX_BACKEND=container`) with `--network none` or the allowlist proxy. Gap: the directory backend is process isolation, not OS isolation; making the container backend the default for untrusted code remains open. |
| Tokens | **met** | `aenv_` tokens are stored as SHA-256 hashes, never plaintext; they carry explicit scopes and `/mcp` requires `mcp:call`; token policy clamps the requested profile/groups (`X-MCP-Token-Policy-Clamped`); login is rate-limited and compared in constant time; secrets are redacted from responses and the fresh-token path is the only exception (`console/agent-env-mcp-server/src/store/tokens.ts`, `console/server.ts`). Progressive scope elevation is described in its own row above. Admin env token `AGENT_ENV_UI_TOKEN` is read from the environment and is not baked into the Docker image. |
| OAuth discovery and authorization server | **met** | `console/src/server/oauth.ts`, `console/src/server/well-known.ts` and `console/server.ts` run OAuth 2.1 for `/mcp`: RFC 9728 `/.well-known/oauth-protected-resource` (`resource`, `authorization_servers: [<base>]`, `bearer_methods_supported: ["header"]`, `scopes_supported` from the single scope registry `MCP_SCOPES` inside `SCOPES` in `console/agent-env-mcp-server/src/store/tokens.ts`, `oauth_supported: true`) and RFC 8414 `/.well-known/oauth-authorization-server` (real `authorization_endpoint`, `token_endpoint`, `registration_endpoint`, `code_challenge_methods_supported: ["S256"]`, `grant_types_supported: ["authorization_code"]`, `response_types_supported: ["code"]`, `token_endpoint_auth_methods_supported: ["none"]`). A `401` on `/mcp` sends `WWW-Authenticate: Bearer resource_metadata="<base>/.well-known/oauth-protected-resource"`. `GET /authorize` requires exact registered `redirect_uri` match (HTTPS or HTTP loopback only, no wildcards or fragments), required `state`, PKCE S256 and `resource=<base>/mcp`; invalid client/redirect answers 400 without redirect (no open redirect). Operator sign-in and a consent page show the signed-in operator, client, redirect URI and every requested scope; `admin` needs the explicit confirmation checkbox and is never added silently. `POST /token` consumes a 60 s single-use code, verifies PKCE and issues an ordinary `aenv_` TokenStore record (`oauth:<client>`) with only approved scopes, so console listing, scope enforcement and revocation apply; wrong verifier/reused code return `invalid_grant`. Public clients register via RFC 7591 `POST /oauth/register` with no `client_secret`, a cap (`AGENT_ENV_OAUTH_MAX_CLIENTS`, default 50, persisted in `oauth-clients.json`) and rate limits (registration 10 per 15 min per IP; authorize/consent/token 60 per 5 min; login 20 per 5 min) answering 429 with `Retry-After`. `console/tests/oauth-discovery.test.ts` checks the full flow, wrong/good PKCE, redirect mismatch, state rejection, reused code, limited scopes, explicit admin consent, deny, revocation, 401 `resource_metadata` and 429 limits. OAuth state is durable: pending authorizations, hashed codes, hashed operator sessions and rate counters are in `oauth-state.json` in `AGENT_ENV_HOME`, written atomically under a file lock, mode `0600`, pruned by TTL (10 min pending, 60 s code, 15 min session, 5/15 min rate windows), capped (200/500/200/2000) and trimmed under 1 MB. The consent cookie reads the persisted session, the code is removed inside the locked read-modify-write before PKCE verification, so a restart keeps a sign-in alive and two replicas sharing the directory cannot redeem one code twice; `console/tests/oauth-discovery.test.ts` kills and restarts real processes after login and after consent, runs two replicas racing on one code, and checks TTL cleanup, hashed storage, file mode and the 1 MB cap. Remaining limit: the lock is a local filesystem `O_EXCL` lock, so replicas must share `AGENT_ENV_HOME` on one host or on a filesystem with working exclusive-create locks; separate hosts need an external state store. |

## Checks run for R5 parts 1 and 2

From `console/`:

- `npx tsc --noEmit` — typecheck.
- `npm test` — the full console suite, including the new
  `tests/execution-security.test.ts` (read-only, tools digest, untrusted-data
  markers, injection samples through results, progressive authorization) and
  `tests/tool-descriptions-scan.test.ts` (all 399 tools in the full profile:
  hidden characters, injection phrases, cross-tool orders, secrets, name rules).
- `npm run security:scan` — regenerates `docs/proof-security/dependency-scan.md`;
  exits non-zero on a high finding (currently 0 high).
- From `agent-env-mcp-server/`: `npm run verify:docs` — documentation paths and
  tool-count phrases.
- CI jobs in `.github/workflows/ci.yml`: `console` (lint, build, tests),
  `console-image` (Docker build, read-only container with a test token,
  `tools/list` on `/mcp?profile=gateway` returns five tools (four meta-tools and
  `submit_feedback`), one `tool_search` call returns matches, image size printed)
  and `security-scan`
  (dependency and surface scan plus committed-report check).

## Console "Zdrowie wywołań" view (call health)

The console route `call-health` (`?view=call-health`, sidebar "Zdrowie wywołań"
next to "Ocena") shows the R8c resilience data. It reads two endpoints on every
load and refresh: `GET /api/mcp/resilience` (requires `admin` or an operator session; counters,
circuit state and tool metrics, including the persisted state from R8c part 2)
and `GET /api/traces?limit=1000` (the trace events behind the time chart). The
view is `console/src/views/CallHealthView.tsx`.

What the page shows:

- **Summary cards** — calls, errors, timeouts, retries, circuit opens and
  idempotent replays from `totals`. Each card compares its value with the value
  seen on the previous successful read in the same browser tab: the first read
  says so, an unchanged value says "bez zmian", a changed value shows a signed
  delta, and a missing field reads "brak danych". Deltas are per tab and reset
  on reload; they are not a stored time series.
- **Per-dependency table** — one row for each dependency: `web`, `http`,
  `browser`, `deploy`, `bridge`, `mail`. The state comes from `circuits[]`:
  - **closed** (closed padlock colour box, check icon, word "zamknięty") — calls
    pass normally; a failure count below the threshold does not block anything.
  - **open** (danger colour box, warning icon, word "otwarty") — the breaker has
    tripped after consecutive failures, so calls to that dependency are blocked
    with `CIRCUIT_OPEN` and never reach the network. The reopen cell shows the
    time at which the cooldown ends and how many seconds remain, or that the
    cooldown has ended and the next call will probe the dependency. The row also
    shows how many times the circuit has opened and, aggregated from `tools[]`
    by the same dependency mapping the server uses, the error and circuit-blocked
    call counts for that dependency.
  - **half-open** (warning colour box, clock icon, word "half-open") — the
    cooldown ended and the next call is the single probe; success closes the
    circuit, failure opens it again for another cooldown.
  - If `circuits` is missing or not an array, the state and reopen cells show
    "brak danych"; if `tools` is missing, the error and block cells show
    "brak danych". A dependency absent from a present `circuits` array is shown
    as closed with zero opens.
- **Time chart** — 12 hourly buckets ending at the read time, built only from
  `kind: "tool"` trace events whose `ts` falls in the window. Calls are the
  event count, errors are events with `status: "error"` or `meta.failure: true`.
  When no tool events exist in the window the chart shows the single line "brak
  wywołań w tym okresie" and no bars, so missing history is not drawn as zeros.
  If the trace request fails, the chart shows a load error instead.
- **Refresh** — a manual refresh button and an automatic reload every 30
  seconds; the banner shows the timestamp of the last successful read.

All fields are parsed defensively (`isRecord`, finite-number, string and array
guards): a changed response shape from `/api/mcp/resilience` cannot crash the
view; missing or invalid fields render "brak danych". The route is covered by
`i18n-widths`, `ui-density` and the axe scans in all six languages (43 routes,
1032 width views).

## Console "Koszty" view (costs)

The console route `costs` (`?view=costs`, sidebar "Koszty" next to "Ocena" and
"Zdrowie wywołań") shows the R9 token cost data. The page reads
`GET /api/costs` (scope `traces:read`); that endpoint calls the existing
`TraceStore` methods behind `usage_report` and `token_savings_report` and the
shared `buildUsageBudget` helper, and adds nothing to the MCP tool responses.
The view is `console/src/views/CostsView.tsx`.

What the page shows:

- **Two budget cards with progress bars** — per-call and per-session. The
  per-call card uses the limit from the server settings and `lastCall` from
  `usage_report.tokenBudget.lastCall` (through the shared `buildUsageBudget`),
  which carries the tool, time, `inputTokens`, `outputTokens`, `totalTokens` and
  the `measured`/`source` marker. The view no longer estimates tokens from
  `outputChars` or reads the last call from the trace itself. When the server
  says the number is estimated, one word "oszacowane" sits next to the number;
  there is no page-wide warning. The per-session card uses the limit and the
  usage of the latest session in the trace (`usedTokens`, `usedPct`, `state`).
  The bar fill is the used share of the limit, and a vertical marker on the bar
  (plus the line under it) marks the warning threshold, 80% by default from
  `warningPct`. The state word is "w normie" below the warning threshold,
  "ostrzeżenie" at or above it, and "zatrzymanie" at the hard stop (100% by
  default). The per-session call count and result tokens, and the session ID,
  appear under the usage line. A fresh session or a trace with no tool calls
  shows "świeża sesja — brak wywołań" and an empty bar with the threshold
  marker, never a made-up usage number.
- **Most expensive tools** — `report.topTools` with calls, tokens, result cost,
  average tokens and share. The Calls, Tokens and Result cost headers are
  buttons: click a header to sort by that column, click again to reverse the
  order. Missing values sort last.
- **Cost by profile** — `report.topProfiles` with tasks, calls, tokens, average
  tokens per task and share. A profile labelled `unknown` comes from trace
  events recorded before the profile label was stored.
- **Full vs gateway comparison** — `report.gatewaySavings`: full tasks and
  calls, full tokens, full and gateway schema tokens per task, dispatch
  overhead per call and in total, projected full and projected gateway tokens,
  and the estimated saving in tokens and percent. When no full-profile tasks
  exist the card shows "Brak zadań full w trace — nie ma czego porównać." The
  server now sends `dispatchSamples`, `dispatchMeasured` and `dispatchReason`.
  A measured zero (`dispatchMeasured: true`, overhead 0) is shown as 0. Fewer
  than five samples (`dispatchMeasured: false`, overhead `null`) shows "brak
  pomiaru dispatchu" with the sample count, and missing fields show "brak
  danych".
- **Recommendation** — the `recommendation.message` sentence from the report,
  shown unchanged with no extra advice added. A null recommendation shows
  "Brak rekomendacji w tym okresie."

All fields from `/api/costs` and the report are parsed defensively (record,
finite-number, string and array checks). A missing or changed field renders
"brak danych" and cannot crash the view. The route is covered by `i18n-widths`,
`ui-density` and the axe scans in all six languages (43 routes, 1032 width views).

## Console "Skille" view (skills)

The console route `skills` (`?view=skills`, sidebar "Skille") shows the R10
skill gate table. The old Skills and evaluations view now lives under
`?view=skills-evals`. The page reads `GET /api/skills/gate` (scope
`traces:read`), which returns the `skill_gate_report` payload unchanged inside
`{ ok, report }`; the MCP tool gains no fields. The view is
`console/src/views/SkillsGateView.tsx`.

The table shows every skill with status, successful runs, success rate, upper
95% confidence bound, average cost against the limit, candidate age and the
missing conditions. Status buttons filter the table, column headers sort it,
and the refresh button reads the report again. A link points at
`console/docs/skills.md`. A fresh installation shows an empty state. The view
has no promotion or demotion action: the gate decides. All fields are parsed
defensively and missing fields show "brak danych". Tests in
`console/tests/console-views.test.ts` boot the real console and check that
`/api/costs` and `/api/skills/gate` return the same numbers as `usage_report`,
`token_savings_report` and `skill_gate_report` on the same data.

## Console "Dziennik" view (audit)

The console route `audit` (`?view=audit`, sidebar "Dziennik") shows the real
tool calls from the trace store: time, tool, session, duration and result
(success, error or refusal). A click on a row opens the call details: arguments
with secrets removed, result length, error code and error text, plus group,
profile, agent and trace id. The page reads `GET /api/audit` (scope
`traces:read`; `console/audit.ts` and `console/src/views/AuditView.tsx`).

- **Filters** — time range `range=hour|day|week|custom` (custom uses `from` and
  `to` ISO dates), `tool`, `group` (from the shared `TOOL_GROUPS` mapping),
  `profile`, `session` and `result=success|error|refusal`. A call counts as a
  refusal when its error code or trace `meta` marks a budget stop, approval,
  policy denial or similar refusal; a plain tool error is `error`.
- **Cursor paging** — newest first, 50 items by default (`limit` up to 200).
  The response carries `items`, `total`, `facets`, `installationCalls` and an
  opaque `nextCursor`; the next page starts after that item, so pages never
  overlap even when new calls arrive.
- **CSV export** — `GET /api/audit/export.csv` accepts the same filters and
  returns `text/csv` with the header row `time,tool,group,profile,session,agent,result,status,duration_ms,result_chars,result_bytes,result_tokens,error_code,error,arguments`
  and a `Content-Disposition` filename. The view's "Eksport CSV" button downloads
  exactly the visible filter range.
- **Secret redaction** — arguments, errors and every CSV cell pass through the
  shared redactor `redactText` (the same one the dependency scan and tool exits
  use) plus stored secret values from `stores.secrets.rawValues()`. A token in
  arguments comes back as `[REDACTED:aenv_token]` or `[REDACTED:api_key]`, never
  raw.
- **Live mode** — the "Tryb na żywo" button polls `/api/audit` every 3 seconds
  with the same filters and merges new rows by id, without a page reload.
- **Empty state** — a fresh installation says "W tej instalacji nie ma jeszcze
  wywołań narzędzi." and suggests calling any MCP tool, for example
  `task_list`. A filtered empty answer shows a separate no-match sentence.

`console/tests/audit.test.ts` boots the real console on a seeded trace store and
checks the time, tool, group, profile, session and result filters, cursor
paging, CSV export and that a raw API key and `aenv_` token placed in arguments
never appear in `/api/audit` or the CSV while their markers do. The route is
covered by `i18n-widths`, `ui-density` and the axe scans in all six languages
(43 routes, 1032 width views).

## Remaining open items

1. Make the container sandbox backend the default for untrusted code instead of
   the directory backend.
2. Optionally sign the tools digest or pin it on the operator side and refuse a
   changed digest until the operator confirms it.
3. Progressive elevation grants are process-local; add a shared store if the
   console runs as more than one replica.
4. OAuth state is shared through `oauth-state.json` and a local file lock in
   `AGENT_ENV_HOME`; replicas must share that directory on one host (or on a
   filesystem with working exclusive-create locks). Separate hosts need an
   external state store.
