# Tool behaviour audit and per-tool alerts (R519)

The console exposes one read model for how each tool behaves, built from the
trace events it already stores (`TraceStore`). It adds no store, no new metric
pipeline and no new notification channel.

## Endpoint

`GET /api/observability/tools`

- **Auth:** requires a token with the `traces:read` scope (or `admin`). No
  token -> 401 `AUTH_TOKEN_MISSING`; wrong scope -> 403 `AUTH_SCOPE_REQUIRED`.
- **Ownership:** same view as `/api/traces`. An operator (`admin` role) sees all
  calls including legacy rows with no token; a token sees only events whose
  `tokenId` matches its own token.
- **Data source:** `stores.traces.read({ limit: 5000, access })` as of the
  request. No in-memory cache or new file.
- **Window:** default last 60 minutes compared with the previous 60 minutes.
  `windowMinutes` accepts 1–1440.

### Query parameters

| Parameter | Default | Meaning |
| --- | --- | --- |
| `windowMinutes` | `60` | Recent window length; the previous window has the same length. |
| `afterMinutes` | `60` | R522 effect comparison window after the first detection, 1–1440; echoed in `effectWindow`. |
| `name` | none | Case-insensitive tool name substring filter. |
| `group` | none | Exact tool group from `TOOL_GROUPS`. Tools outside the group table use `other`. |
| `sort` | `calls` | `tool`, `calls`, `errors`, `errorRate`, `p50Ms`, `p95Ms`, `p99Ms`, `avgPayloadBytes`, `maxPayloadBytes`, `lastCallAt`. |
| `order` | `desc` (`asc` for `tool`) | `asc` or `desc`. |
| `limit` | `25` | Page size, 1–100. |
| `offset` | `0` | Row offset for paging. |

### Row fields

Each row in `tools` has:

- `tool`, `group`
- `calls`, `errors`, `errorRate` (0–1, three decimals)
- `p50Ms`, `p95Ms`, `p99Ms` from `durationMs`
- `avgPayloadBytes`, `maxPayloadBytes` from `outputBytes`, then `outputChars`,
  then `resultTokens * 4` as fallback
- `lastCallAt` (ISO timestamp; R525 sorts by epoch, not by text across time-zone offsets)
- `trend`: `previousCalls`, `callsDeltaPct`, `errorRateDeltaPts`, `p95DeltaPct`,
  `avgPayloadDeltaPct` (nullable when the previous window has no calls)
- `alerts`: per-tool findings from `analyzeTraceAnomalies`
- `effect` (R522): before/after comparison around the first detected error or call with `status` (`IMPROVED`, `UNCHANGED`, `WORSE`, `INSUFFICIENT_DATA`), `baselineAt`/`firstDetectedAt`, `windowMinutes`, `afterMinutes`, `before` and `after` stats (`calls`, `errors`, `errorRate`, `p95Ms`, `latencySamples`). No data after the baseline is always `INSUFFICIENT_DATA`.

The response also carries `format: "mcp-aio-tool-observability-v1"`,
`generatedAt`, `window`, `effectWindow` (`windowMinutes`, `afterMinutes`),
`filters`, `facets.groups`, `sort`, `paging`
(`limit`, `offset`, `total`, `returned`, `hasMore`, `nextOffset`), `summary`
and a top-level `alerts` array. Each alert is the existing `TraceAnomalyFinding`
shape (`id`, `kind`, `severity`, `subjectType: "tool"`, `subject`, `score`,
`summary`, `metrics`, `remediation`). Only tool-level findings are returned;
token-level findings stay on `/api/operator/anomalies`.

### Alert thresholds

The alert list comes from the existing `trace-anomaly` engine run with the same
window length for recent and baseline events:

- **Error-rate surge:** at least 5 errors and error rate >= 40% in the window
  (high at >= 75% or >= 15 errors).
- **P95 latency regression:** recent P95 >= 2.5x baseline P95 with at least 5
  samples on each side and recent P95 >= 500 ms (high at >= 5x).

The research note with sources and why these values fit a low-volume local
console is in
[research/round-r519-mcp-gateway-observability.md](research/round-r519-mcp-gateway-observability.md).

R525 review fixes in this read model: error-rate status compares exact counts
(cross-multiplication) instead of the 3-decimal `errorRate`, so small changes
on large samples are not hidden; `lastCallAt` sorting uses epoch time; and the
P95 regression threshold exported by `trace-anomaly` (recent P95 >= 2.5x
baseline, at least 5 samples on both sides, recent P95 >= 500 ms) is shared
with the task effect-watch.

`GET /api/traces` events can also carry `meta.language` (and
`meta.languageSource` / `meta.languageRequested`) when `MCP_USER_LANGUAGE=on`;
see [user-language.md](user-language.md). With the flag off these fields are
absent and the response is unchanged.

The `loops` block is added by R547: it is the owner-scoped Osiris loop read
model (`mcp-aio-osiris-loop-read-model-v1`, `readOnly: true`) built from
accepted `osiris.mcp-aio.loop-feedback/v1` envelopes stored beside the feedback
reports. See [osiris-loop-feedback.md](osiris-loop-feedback.md) for the
envelope, the ack and the Call health `[data-osiris-loops]` panel.

The `feedback` block is added by R520/R521: it carries the owner-scoped feedback
sources and quality from `POST /api/observability/feedback`; see
[tool-recommendations.md](tool-recommendations.md) for its format and for
`GET /api/observability/recommendations`, R522 effects and tasks, R523
`taskTrends` in `/api/observability/tools` and `/api/observability/recommendations`
(post-evidence `1x`/`2x`/`4x` trend and automatic `REGRESSED` reopen), R524
`regressionSummary` (open regressions, from verified, oldest, worst) and the
`open_regressions` recommendation, R525 composite filters, worst-regression
ordering and P95/pattern reopen, and
`GET /api/observability/export`.

## Console panel

The **Call health** view (`console/src/views/CallHealthView.tsx`) shows the tool
behaviour audit above the call counters:

- anomaly alerts list with severity, tool and summary;
- name filter, group filter, sort selector and Apply;
- compact table with calls, errors, error %, p50/p95/p99 ms, average/max payload
  bytes, last call and trend (calls / error rate / payload);
- alert badge on each tool row with an alert;
- previous/next paging.

It uses the existing Retro terminal palette classes and has no new dependency.

## Verification

- `console/tests/trace-anomaly.test.ts` checks the pure read model: default
  sort, percentiles, payload fallbacks, trend, paging, name/group filters and a
  per-tool error alert.
- `console/tests/console-views.test.ts` boots the real console server and
  checks `GET /api/observability/tools`: operator sees all tools, token A sees
  only its own failing `fs_read`, token B sees only its `memory_list` and no
  alert, paging and filters work, 401 without a token, 403 without `traces:read`,
  and the alert for a tool with errors above the threshold.

## R526 observability loop

- **Complete 4x window before automatic verification**: `verificationEligible`
  (and therefore automatic `verified`) now requires `nowMs >= window.endAt`
  for the `4x` window (`verifiedWindowComplete` in the trend). A resolved task
  with evidence stays `resolved` until the full post-evidence window ends.
- **OTel events for tasks, effects and regressions**: when tasks change
  (accept, resolve, verify, queue action, automatic regression) the server
  emits one OTLP log record to `AGENT_ENV_OTEL_LOGS_URL` (or the OTel logs URL
  derived from `AGENT_ENV_OTEL_EXPORTER_OTLP_ENDPOINT`) with
  `observability.task|effect|regression` names, task id, status, trigger and
  window numbers. Existing trace export is unchanged.
- **Regression trigger taxonomy and surface correlation**: regressions record
  `trigger` (`error_rate`, `pattern_recurrence`, `p95_latency`) and `triggers`,
  per-window trigger counts, CSV trigger columns and `triggerCounts` in task
  summaries. Accepting a task snapshots the tool surface (`acceptedSurfacePin`);
  a regression created from a `verified` task stores the surface pin and
  `surfaceChangedSinceAccept`, and the report/read model expose the pin,
  digest and change flag.
- **Event and webhook routing**: `observability.regression.opened` is a typed
  event with `taskId`/`trigger` filters, delivered through the existing poll,
  stream, webhook signing/retry and replay path. Recipe in `events.md`.
- **One investigation bundle**: `GET /api/observability/tasks/:id/report?format=json|md`
  returns task, all measurements and windows, history, proof links and SHA-256
  export hashes. JSON/Markdown share the same data; Call health links to it.
- **Queue controls and SLA**: open regressions accept `assignee`,
  `acknowledged` and `snoozedUntil` through `POST /api/observability/tasks/:id/queue`
  (and the task store), with `ok` / `at_risk` / `breached` / `snoozed` SLA
  aging against a 60-minute target from the last regression. The task list
  returns `queue` and per-task `sla`; exports include queue fields.


## R527 SLA watch and recommendation effectiveness

- **Team and on-call ownership**: `POST /api/observability/tasks/:id/queue`
  accepts `team` and `onCall` (each up to 80 chars, redacted) next to
  `assignee`, `acknowledge` and `snoozeMinutes`. Values survive a new
  regression cycle; acknowledgement, snooze and breach state reset. The queue
  summary adds `teamAssigned`, `onCallAssigned` and `escalated`.
- **Automatic SLA watch**: the server runs the SLA check on startup and every
  `AGENT_ENV_SLA_WATCH_INTERVAL_MS` (default 60 s). An open regressed task past
  its 60-minute target records one `sla_breached` history entry and one
  `observability.sla.breached` event; an expired snooze records one `reminded`
  history entry per snooze. `POST /api/observability/sla/evaluate` triggers the
  same check on demand and returns `{ breached, reminded, changes }`.
- **Recommendation effectiveness over time**:
  `GET /api/observability/recommendations/effectiveness?days=30` returns daily
  UTC buckets computed from real observation tasks (recommendations, open,
  resolved, verified, regressed, dismissed, effective, `resolutionRatePct`,
  `verificationRatePct`, `regressionRatePct`, `effectiveRatePct`) plus totals
  and mean resolution/verification minutes. `GET /api/observability/export?tasks=1`
  includes the same `recommendationEffectiveness` JSON. `console/src/components/RecommendationEffectiveness.tsx`
  renders it in the Call health task queue area through the lazy
  `console/src/components/CallHealthQueueActions.tsx` chunk, so the call-health
  route budget stays unchanged.
- **Tests**: `console/tests/trace-anomaly.test.ts` (store assignment, reminders,
  breach dedupe, event filter/description, timeline), `console/tests/console-views.test.ts`
  (queue API, SLA evaluate route, effectiveness endpoint, source sync status),
  `console/tests/events-extension.test.ts` and `console/tests/host-smoke.test.ts`
  (16 event types).


## R528 audit fixes, SLA routing, digest and skill diff

- **Audit fix — sync errors and state**: `console/agent-env-mcp-server/src/sources/sync.ts`
  redacts every sync error with the shared redactor, strips control characters,
  caps error/label text at 240/120 chars and caps saved run/source/diff lists.
  State reads reject files over 2 MB before parsing, parse caps history at 20
  runs, 100 sources per run, 50 skill labels per list and 200 backoff entries;
  writes use a random temp file and mode 0600. Source search errors in
  `console/agent-env-mcp-server/src/sources/catalog.ts` are redacted and capped.
- **Audit fix — authorization**: `POST /api/observability/sla/evaluate` now
  requires the admin operator role in addition to `traces:read`; an agent token
  receives 403 `AUTH_SCOPE_REQUIRED` because the watch mutates all owners' tasks.
- **Audit fix — Call health owner labels**: `console/src/views/CallHealthView.tsx`
  keeps the raw task object (`raw: item`) and
  `console/src/components/CallHealthQueueActions.tsx` reads `assignee`, `team`,
  `onCall`, `escalationLevel`, `escalationTarget` and `secondLevelTarget` from
  it, so queue rows show the real owner and escalation state instead of `—`.
- **Audit fix — effectiveness input**: `days` must be digits only (clamped
  1–365) and `format` must be `json`, `csv` or `md`; other values return 400
  `INVALID_EFFECTIVENESS_DAYS` / `INVALID_EFFECTIVENESS_FORMAT`.
- **SLA routing and second level**: `console/agent-env-mcp-server/src/lib/sla-routing.ts`
  parses `AGENT_ENV_SLA_ROUTES` (JSON map of team/on-call/default to
  `{level1, level2}` or a level-1 shorthand; at most 50 routes, 80-char
  redacted labels). Resolution tries team, then on-call, then `default`, then
  fallback (`onCall`/`team`/`assignee`/`oncall`, second level `sla-lead`).
  First breach records level 1 and targets; when the task is still open and
  breached `AGENT_ENV_SLA_SECOND_LEVEL_MINUTES` (default 30, 1–1440) after the
  breach, one `escalated_level2` history entry is written and
  `observability.sla.escalated` fires. Reopening resets escalation.
- **Daily digest**: at/after `AGENT_ENV_SLA_DIGEST_HOUR_UTC` (default 8, 0–23)
  once per UTC day, the watch groups open regressed tasks by team/on-call and
  route, writes `$AGENT_ENV_HOME/sla-digest-state.json` (locked, mode 0600) and
  emits `observability.sla.digest` when at least one regression is open. Digest
  arrays in events are capped at 10 groups; the API response carries the full
  bounded digest (at most 50 groups).
- **Skill catalog diff**: `console/agent-env-mcp-server/src/sources/catalog.ts`
  fingerprints skills (name, description, URL, path, instructions) and returns
  added/removed/changed lists; first sync is a baseline and emits nothing.
  Subsequent automatic runs emit `skills.sync.diff` (arrays capped at 10 in the
  event), manual `skill_sync` returns `diff`, and `GET /api/sources` exposes
  `lastRun.diff` and per-source diff for the Sources panel
  (`console/src/views/WorkspaceTasksView.tsx`).
- **Events**: `console/agent-env-mcp-server/src/store/events.ts` and
  `console/agent-env-mcp-server/src/lib/events-extension.ts` add
  `skills.sync.diff`, `observability.sla.escalated` and
  `observability.sla.digest` with schemas, filters and descriptions; event type
  count is 19.
- **Conscious limits**: real external source calls need `MCP_AIO_TOKEN` (or a
  configured token); without it they answer 401 and the tests use mocked fetch.
  The daily digest state is local to one `$AGENT_ENV_HOME`, so multiple
  instances on separate homes can each emit one digest per day. Route labels
  are strings, not delivery channels; webhook/poll delivery is still the job of
  the Events subscriber. The sync state file is trusted local data; an
  oversized or invalid file is ignored rather than migrated.


## R529 SLA delivery, audit fixes and effectiveness decline alert

- **Audit fix — authorization**: `POST /api/feedback/:id/review` now runs
  `requireOperatorRole` after `requireScope('traces:write')`; the mutating
  fleet-overview routes (`probe`, `heartbeat-poll`, `heartbeat-config`,
  `simulate-fault`, `alerts/:alertId/action`, `jsonrpc-telemetry/capture`,
  `export-report`) require `traces:read` plus the operator role. An agent
  token receives 403.
- **Audit fix — numeric validation**: `GET /api/git/insights` and
  `GET /api/git/release-notes` require `commits` to match digits only and be
  1–1000, else 400 `INVALID_COMMITS`.
- **Audit fix — SSRF redirects**: provider chat, structured and model-discovery
  fetches use `redirect: 'error'` after host validation. `SlaDeliveryService`
  posts through `fetchGuarded` (`maxRedirects: 0`, DNS pin, bounded bytes,
  http/https without credentials, template redaction/cap at 500 chars).
- **Audit check — body limits**: every console route uses the global JSON body
  limit; no route installs a larger parser.
- **Audit fix — MCP surface**: `console/docs/mcp-surface.md` maps
  `TOOL_GROUPS` and the audited console routes; its test fails on drift.
- **SLA channels**: `AGENT_ENV_SLA_ROUTES` entries accept
  `{level1, level2, channels:[{type:'webhook'|'paging',url,template}],
  quietHours:{startUtc,endUtc}}`; at most 5 channels, valid UTC hours 0–23.
  Deliveries dedupe the same route/event/task/target for 24 h, keep up to 200
  records in `$AGENT_ENV_HOME/sla-deliveries.json` (mode 0600), suppress
  `webhook` in quiet hours while `paging` bypasses, and record `delivered`,
  `http_error`, `suppressed_quiet_hours`, `duplicate`, `blocked`,
  `network_error` or `too_large`. Templates render only `event`, `route`,
  `taskId`, `subject`, `trigger`, `team`, `onCall`, `target`,
  `ageMinutes`, `date` and `link`; unknown placeholders become empty.
- **Digest history and MD export**: sent digests are stored in
  `$AGENT_ENV_HOME/sla-digest-history.json` (up to 60 entries, only when open
  regressions exist). Operator-only endpoints:
  `GET /api/observability/sla/deliveries?limit&outcome`,
  `GET /api/observability/sla/digests?limit`,
  `GET /api/observability/sla/digests/latest?format=json|md` and
  `GET /api/observability/sla/digests/:date?format=json|md`; invalid values
  return 400 `INVALID_*`, unknown date 404 `DIGEST_NOT_FOUND`.
- **Effectiveness decline alert**: the SLA watch also evaluates the 30-day
  effectiveness timeline and, when the sustained-decline alert is active,
  emits `observability.effectiveness.decline` at most once per UTC day and
  saves up to 50 alerts in `$AGENT_ENV_HOME/effectiveness-alerts.json`
  (mode 0600). `GET /api/observability/effectiveness/alerts?limit` is
  operator-only; the event uses existing webhook signing, retries, delivery
  log and replay. Event type count is 21.
- **R530 SLA queue and backpressure**: the watch calls `enqueue` instead of a
  one-shot HTTP attempt. Active jobs are capped at 200 (`queue_full` record on
  overflow), dead letters at 50, attempts at 5 with exponential backoff
  (1m, 2m, 4m, 8m, 16m; max 1h) for `network_error`, HTTP 429 and 5xx;
  SSRF blocks, response-too-large and other 4xx are permanent dead letters.
  Each watch processes at most 10 due jobs; an overlapping watch answers 409
  `SLA_WATCH_BUSY`. Operator endpoints: `GET /api/observability/sla/queue?limit`
  (redacted views, no URLs/bodies) and `POST /api/observability/sla/queue/:id/retry`
  (resets attempts and attempts now; 404 `DELIVERY_JOB_NOT_FOUND`, 409
  `DELIVERY_QUEUE_FULL`). Call health lazy component shows queue counts, limits,
  dead letters and a Retry button; all queue UI strings exist in six languages.
- **Conscious limits**: retry processing happens on the watch interval (plus
  the bounded process inside digest) or manual retry, not in a separate daemon;
  accepted dedupe keys survive 24 h only. History, queue and alert files are
  local to one `$AGENT_ENV_HOME`. Quiet hours apply to webhook channels, never
  paging.

## R530 limits, authz audit and paging

- **Long-job limits and backpressure**: `SlaDeliveryService` enforces the 200
  job / 50 dead-letter caps, bounded batch processing (10), exponential backoff
  and attempt cap; the server's `slaWatchRunning` guard rejects a second watch
  with 409 `SLA_WATCH_BUSY`. State remains mode 0600 and redacted.
- **Tool description consistency**: `tool-descriptions-scan.test.ts` now
  checks every live tool description against runtime annotations: side-effect
  wording (`read-only`, `destructive write`, `write; changes state`, `write or
  external call`) and retry-safety label must match `readOnlyHint`,
  `destructiveHint`, `idempotentHint` and `openWorldHint`. All 398 tools pass;
  no drift was found.
- **Pagination and numbering**: `GET /api/observability/tasks` validates
  `limit`/`offset` as digits only (400 `TASK_PAGING_INVALID`); Call health
  sends `limit=10&offset`, shows a row-number column (`data-task-number`) and
  previous/next paging controls (`data-tasks-paging`). Real-browser E2E checks
  both in six languages.

## R532 osiris stall history, metrics export and audit data

- Call health shows `[data-osiris-stall-history]` rows from `stallHistory`
  returned by `GET /api/observability/osiris`, including alert kind, level and
  age. The loop model includes `stallThresholdMinutes`.
- SLA queue metrics export is available as Prometheus/JSON and as a signed
  audit-chain file; see `mcp-surface.md` for routes and `proof/r532-audit.md`
  for the console-data audit (demo sample: max p95 18 ms, 0 errors, 760 tokens,
  404 recommendations dominated by `never_used` and `large_schema_low_usage`).

## R533 recommendation panel and SLA export history

- Call health loads the recommendation list through the lazy
  `RecommendationPanel`: rank and impact columns, top group summaries
  (`[data-rec-groups]`), never_used counter and expand toggle
  (`[data-rec-never-used-count]`, `[data-rec-never-used-toggle]`), severity and
  dataOnly filters, and CSV/JSON export links using the same query filters.
- The SLA queue panel shows export history from
  `GET /api/observability/sla/queue/metrics/exports`: chain verification
  (`prevHash`/`entryHash`, `trimmedStart` when the 200-entry cap drops the
  prefix), per-file offline verification (`contentValid`, `signatureValid`,
  `chainEntryValid`), a create-export button and signed file download links
  (`[data-sla-chain-status]`, `[data-sla-export-row]`,
  `[data-sla-export-verified]`, `[data-sla-export-download]`).
- JSON `/api/observability/export` now includes `stallHistory` and
  `stallThresholdMinutes`; `osirisStalled` also returns `stallThresholdMinutes`
  mirroring `thresholdMinutes`.

## R534 retention, chain export and stall watcher limit

- Operator full chain export:
  `GET /api/observability/sla/queue/metrics/exports/chain?format=json|ndjson`
  returns the retained chain with `chain`, `chainState` (`trimmedStart`,
  `firstIndex`, `trimmedAt`) and `entries`; NDJSON streams a `meta` line first.
  Invalid formats return 400 `INVALID_SLA_CHAIN_FORMAT`; non-operators get 403.
- Offline verifier: `npm run verify:sla-export -- <export.json> --chain <chain>`
  in `console/` checks the Ed25519 signature, content digest and chain entry,
  walks `prevHash`/`entryHash` and matches the file to its chain entry. See
  [sla-export-verification.md](sla-export-verification.md).
- Retention: `sla-metrics-audit-chain.json` and `sla-metrics-exports/` keep 200
  entries / 90 days / 200 files / 20 MiB, pruning oldest entries and files
  together and persisting `trimmedStart`, `firstIndex`, `trimmedAt`; orphan
  files older than 24 h are removed. `osiris-stall-alerts.json` keeps 100
  alerts / 30 days, active task state and 500 keys, persists `trimmedStart` and
  exposes `stallHistoryTrimmed` in `/api/observability/osiris` and the JSON
  export. `sla-deliveries.json` keeps 200 records and 100 history entries for
  365 days; `skill-sync-state.json` keeps 20 runs / 30 days, 200 backoffs / 7
  days and a 2 MiB cap. Details and limits are in
  [sla-export-verification.md](sla-export-verification.md).
- Stall watcher: one watch pass processes up to 100 stalled tasks (was 20) and
  returns `watched`, `watchLimit`, `truncated`; the SLA queue stays bounded.
- R533 logic fixes: list/export reject unknown `kind`; export paging no longer
  stops at 5,000 rows in `collectRecommendationsForExport`/`findRecommendationById`;
  stale recommendation responses are ignored; chain file corruption or
  oversize is reported as an error rather than treated as an empty chain; the
  Call health group summary is now a filter.

## R535 retention status panel and policy preview

- `GET /api/observability/retention` (operator role) returns sizes, entry
  counts, `trimmedStart`/`trimmedAt`, file count, orphan count and oldest/newest
  entry timestamps for the SLA audit chain, `sla-metrics-exports/`,
  `osiris-stall-alerts.json`, `sla-deliveries.json`, `skill-sync-state.json`
  and `observability-tasks.json`. `GET /api/observability/sla/queue/metrics/exports`
  embeds the same object as `retention`.
- Call health `RecommendationEffectiveness` renders the retention block under
  the SLA export list as `[data-retention-status]` with
  `[data-retention-row="chain|exports|osiris|deliveries|skills|tasks"]`.
- `GET /api/observability/osiris` adds `retentionPolicy` (version 1) previewing
  every retention limit (see [sla-export-verification.md](sla-export-verification.md)).
- Task retention: `observability-tasks.json` keeps 500 tasks and drops entries
  older than 180 days, preserving whole task objects and persisting
  `trimmedStart`/`trimmedAt`; watch evaluation runs `store.prune(nowMs)` first.
- R535 review fixes: recommendation cursor rank ties now match the R533 order
  (severity high→low, kind order ascending); `pruneSlaExportFiles` cannot spin
  on an unlink error and reports dropped ids; task prune persists trim metadata
  after in-memory load trimming.


## R536 cursor context, retention prune, health and task archive

- Cursor context: recommendation cursors are v2 and carry `filtersHash`; see
  [tool-recommendations.md](tool-recommendations.md). The server returns 400
  `INVALID_RECOMMENDATION_CURSOR_CONTEXT` with a six-language `message` when
  `after` is reused with different filters or window; export next-cursor pages
  preserve the original `asOf`.
- Retention prune: `POST /api/observability/retention/prune` (operator role,
  `traces:read`) accepts `{ "dryRun": true|false }`; omitted defaults to
  `dryRun: true`. It plans or applies retention for the SLA chain/exports
  (orphan files older than 24 h, entry/file limits), osiris stall alerts/keys,
  SLA deliveries, skill sync state and tasks. Response contains `ok`, `dryRun`,
  `actor`, `actions` (per state: `applied`, `changed`, dropped counts; chain
  includes `trimmedStart`, `firstIndex`, `trimmedAt`; tasks include `dropped`,
  `archived`, `archiveFile`), `orphans`, `health`, `audit` and `retention`.
  Non-boolean `dryRun` returns 400 `INVALID_RETENTION_PRUNE_DRY_RUN`.
- Audit: every prune call, including dry-run, records
  `observability.retention.pruned` via `stores.events.record` with actor label
  and token id, timestamp, `dryRun`, changed states, dropped counts and error
  states. Response `audit.eventId` identifies the event when recording succeeded.
- Health and orphan report: `GET /api/observability/retention` adds `health`
  (`status: ok|warn|critical`, `warnings`, per-state metrics at 80% warn / 100%
  critical, orphan and chain-error warnings), `exports.orphans` rows
  (`id`, `sizeBytes`, `mtimeAt`, `ageMs`, `olderThanOrphanMaxAge`),
  `exports.orphanBytes`, `tasks.byOwner` (retained tasks per owner token) and
  `tasks.archive` (`dir`, `exists`, `files`, `sizeBytes`, `entries`,
  `oldestAt`, `newestAt`).
- Task archive: before dropped tasks leave `observability-tasks.json`, they are
  appended as JSONL to `observability-tasks-archive/<YYYY-MM-DD>.jsonl` (mode
  0600). The store no longer drops tasks on read; explicit `prune(nowMs,
  { dryRun })` and `persist()` archive dropped records first. A failed archive
  write leaves the state file intact so the next attempt retries the archive.
- Operator panel: `RecommendationEffectiveness` shows `[data-retention-health]`,
  `[data-retention-orphans]`, `[data-retention-by-owner]`, archive row,
  dry-run preview button `[data-retention-prune="dry-run"]`, confirm
  `[data-retention-prune="confirm"]` and cancel `[data-retention-prune="cancel"]`
  plus `[data-retention-prune-message]` and audit id `[data-retention-prune-audit]`.
- Limits: a dry-run mutates nothing but still records an audit event; real
  prune is not a global transaction across state files, so each state is
  serialized by its own lock/write and partial failures are reported per state
  with `ok: false`. Skill sync `pruneRetention` reports runs loaded from state;
  osiris standalone prune caps keys/tasks and cannot know currently watched
  active tasks (the watcher keeps active-aware pruning). Task archive files
  grow by day and are not capped by this round.


## R537 archive rotation, prune audit and orphan downloads

- Archive limits: `AGENT_ENV_TASK_ARCHIVE_MAX_BYTES` (default 20 MiB) and
  `AGENT_ENV_TASK_ARCHIVE_MAX_FILES` (default 90). Dropped tasks append to
  `observability-tasks-archive/<YYYY-MM-DD>.jsonl`, splitting into
  `<YYYY-MM-DD>.partN.jsonl` when a write would cross the byte limit. Rotation
  deletes the oldest files until both limits are met but always keeps the
  newest file. Each rotation emits `observability.retention.archive.rotated`
  with `reason` (`max_files`, `max_bytes` or combined), limits and removed
  files. Retention response/policy/health include archive `limits` and
  `overLimit`; prune actions include `archiveRotations`/`archiveRotatedFiles`.
- Archive read: `GET /api/observability/retention/tasks-archive` (operator,
  `traces:read`) accepts `from`, `to`, `owner`, `limit` 1-500 and `offset`;
  invalid values return 400 `INVALID_TASK_ARCHIVE_RANGE` or
  `INVALID_TASK_ARCHIVE_PAGING`. Entries are newest first with `task`,
  `archiveFile` and `archivedAt`.
- Archive restore: `POST /api/observability/retention/tasks-archive/restore`
  accepts `from`, `to`, `owner`, `dryRun` (default true), `refreshUpdatedAt`
  (default false); it processes up to 500 matching entries, skips existing ids,
  reports invalid entries and writes the active task store only for a real
  run. 400 codes: `INVALID_TASK_ARCHIVE_RANGE`, `INVALID_TASK_ARCHIVE_DRY_RUN`,
  `INVALID_TASK_ARCHIVE_REFRESH`. CLI:
  `npm run restore:tasks-archive -- --dir <archive-dir> --from <iso> --to <iso>
  --owner <token-id> [--restore <tasks.json>] [--dry-run]
  [--refresh-updated-at] [--json]`; bad ranges exit 2.
- Prune audit: `GET /api/observability/retention/audit` lists
  `observability.retention.pruned` newest first with `from`, `to`, `actor`,
  `dryRun` (`true|false|1|0`), `page` >= 1 and `limit` 1-100. Each row includes
  `ts`, `actor`, `dryRun`, `changedStates`, `counts` (dropped entries/files/
  alerts/deliveries/runs/tasks, archived tasks, archive rotations/files, orphan
  files) and `errorStates`. 400 codes: `INVALID_RETENTION_AUDIT_RANGE`,
  `INVALID_RETENTION_AUDIT_DRY_RUN`, `INVALID_RETENTION_AUDIT_PAGING`.
- Orphan downloads: `GET /api/observability/retention/orphans?format=csv|json`
  (default JSON) returns a download (`Content-Disposition`) with CSV header
  `file,sizeBytes,mtimeAt,ageHours,olderThanOrphanMaxAge` or JSON
  `{ ok, format, generatedAt, dir, count, orphanBytes, orphans }`; invalid
  format returns 400 `INVALID_RETENTION_ORPHAN_FORMAT`.
- Operator panel: `RecommendationEffectiveness` renders
  `[data-retention-archive-limits]`, `[data-retention-orphans-download="csv|json"]`,
  `[data-retention-audit]` with filter inputs `actor|dryRun|from|to`, actions
  `apply|reset`, rows `[data-retention-audit-row]` (with
  `data-retention-audit-dry-run`) and paging buttons `prev|next`.

## R538 audit cursor/export, gzip archive manifest and orphan plan

`GET /api/observability/retention/audit` keeps page/limit compatibility and
adds `before`/`after` cursor tokens `{ v: 1, filtersHash, anchor: { ts, seq, id } }`.
`filtersHash` binds `from`, `to`, `actor` and `dryRun`; reusing a token with
different filters returns 400 `INVALID_RETENTION_AUDIT_CURSOR_CONTEXT` with a
message telling the operator to reuse filters or start again. Invalid tokens
return `INVALID_RETENTION_AUDIT_CURSOR`; `before`+`after` or cursor+`page`
return `INVALID_RETENTION_AUDIT_PAGING`. Pagination returns `mode` (`page` or
`cursor`), `direction`, `page`, `pages`, `total`, `hasMore`, `hasPrevious`,
`nextCursor` and `prevCursor`. `format=csv|json` exports every filtered event
with `Content-Disposition`; invalid format returns `INVALID_RETENTION_AUDIT_FORMAT`.
The operator panel uses `prevCursor`/`nextCursor` and offers CSV/JSON export
buttons.

Task archives are gzip segments (`YYYY-MM-DD.jsonl.gz`,
`YYYY-MM-DD.partN.jsonl.gz`) with `archive-manifest.json` containing version,
totals and per-segment `{ file, date, part, compression, entries, bytes,
rawBytes, sha256, updatedAt }`. Archive read and restore verify hashes, counts
and gzip data before returning entries. Missing, corrupted, unlisted or
malformed manifest issues raise `TaskArchiveIntegrityError` (409
`TASK_ARCHIVE_INTEGRITY_ERROR` with `issues`; CLI exit 2 with readable issues).
Legacy plain `.jsonl` archives without a manifest stay readable.

Orphan retention threshold is configurable with
`AGENT_ENV_SLA_EXPORT_ORPHAN_MAX_AGE_HOURS` (1–8760, default 24) or
`AGENT_ENV_SLA_EXPORT_ORPHAN_MAX_AGE_MS`. `GET /api/observability/retention`
returns `orphanMaxAgeHours` and an `orphanPlan`; dry-run prune returns
`filesToDelete`/`plannedFiles` with file names, sizes, ages and
`plannedBytes`/`bytesToDelete`. Scan ignores symlinks and delete checks regular
file type plus `realpath` containment in the exports directory.

## R539 signed archive manifest, scheduled prune, NDJSON audit and filters

`archive-manifest.json` keeps `version: 1` and adds an Ed25519 `signature`
(`algorithm: "Ed25519"`, `keyId`, `publicKeyFingerprint`, embedded
`publicKeyPem`, `signature`, `signedAt`) over
`mcp-aio.task-archive-manifest.v1\n<manifestHash>`, where `manifestHash` is the
SHA-256 of the canonical manifest without `signature`. The signing key is
stored outside the archive directory in `task-archive-signing.key` next to the
archive (mode 0600); the trusted anchor is
`task-archive-manifest-anchor.json` in the same parent directory (other
archive basenames use `<archive-basename>.manifest-anchor.json`), so replacing
the manifest together with all segments is detected. Restore, archive read and
prune verify signature, trusted key and anchor and raise
`TaskArchiveIntegrityError` with `codes[]`:

- `TASK_ARCHIVE_MANIFEST_UNSIGNED` (`manifest_unsigned`)
- `TASK_ARCHIVE_MANIFEST_SIGNATURE_INVALID` (`manifest_signature_invalid`)
- `TASK_ARCHIVE_MANIFEST_KEY_MISMATCH` (`manifest_key_mismatch`)
- `TASK_ARCHIVE_MANIFEST_KEY_MISSING` (`manifest_key_missing`)
- `TASK_ARCHIVE_MANIFEST_REPLACED` (`manifest_replaced`, anchor mismatch/missing)
- `TASK_ARCHIVE_MANIFEST_ANCHOR_INVALID` (`manifest_anchor_invalid`)
- `TASK_ARCHIVE_MANIFEST_INVALID` (`manifest_invalid`)
- `TASK_ARCHIVE_SEGMENT_MISSING` / `CORRUPTED` / `UNLISTED`

Copies moved outside the key/anchor directory need `expectedPublicKeyPem`,
`expectedKeyId` or `allowEmbeddedKey: true` (`TaskArchiveTrustOptions` in the
library and `ObservabilityTaskStore` options). Prune records `archiveIntegrity`
on success, `errorCode`/`errorCodes`/`issues` on failure, and a separate
`observability.retention.archive.integrity` audit event; the main
`observability.retention.pruned` event adds `trigger`, `archiveSigned`,
`archiveManifestHash`, `archiveKeyId` and `archiveErrorCodes`.

Automatic prune schedule: `AGENT_ENV_RETENTION_PRUNE_SCHEDULE_ENABLED` (default
true), `AGENT_ENV_RETENTION_PRUNE_INTERVAL_MS` (default 6 h, 100 ms–7 d),
`AGENT_ENV_RETENTION_PRUNE_DRY_RUN` (default true) and
`AGENT_ENV_RETENTION_PRUNE_ORPHAN_MAX_AGE_HOURS|_MS` (falls back to the SLA
orphan threshold, default 24 h). Each run calls the shared prune path with
`trigger: "schedule"`, actor `scheduler`, dry-run by default, records an audit
event and persists `retention-prune-schedule.json`. `GET
/api/observability/retention` exposes `schedule`; the operator panel renders
`[data-retention-schedule]`, `[data-retention-schedule-summary]`,
`[data-retention-schedule-last-run]`, `[data-retention-schedule-next-run]`
and `[data-retention-schedule-error]` (run count, last status/time, next run,
last error).

Audit export/filters: `GET /api/observability/retention/audit` accepts
`format=ndjson` (one JSON event per line), `eventId`, total `minCount`/`maxCount`
and named ranges (`minDroppedEntries`/`maxDroppedEntries`,
`minDroppedFiles`/`maxDroppedFiles`, `minDroppedAlerts`/`maxDroppedAlerts`,
`minDroppedDeliveries`/`maxDroppedDeliveries`, `minDroppedRuns`/`maxDroppedRuns`,
`minDroppedTasks`/`maxDroppedTasks`, `minArchivedTasks`/`maxArchivedTasks`,
`minArchiveRotations`/`maxArchiveRotations`,
`minArchiveRotatedFiles`/`maxArchiveRotatedFiles`,
`minOrphanFiles`/`maxOrphanFiles`). Invalid values return
`INVALID_RETENTION_AUDIT_EVENT_ID`, `INVALID_RETENTION_AUDIT_COUNT_RANGE` or
`INVALID_RETENTION_AUDIT_FORMAT`. `filtersHash` binds `eventId` and count
ranges. Panel hooks: `[data-retention-audit-filter="eventId|minCount|maxCount"]`
and `[data-retention-audit-export="ndjson"]`. Cursor `after` returns the last
`limit` eligible newer events so multi-page `prev` navigation walks back one
page at a time.

## R540 archive key rotation, offline packages, schedule editing and alarm

- Key rotation: `POST /api/observability/retention/tasks-archive/rotate-key` or `npm run rotate:task-archive-key -- [--dir <dir>] [--json]` generates a new Ed25519 key. The old key stays in `task-archive-signing.key` (`keys[]`) and in the anchor `keys[]` with `validFrom`/`validUntil`/`retiredAt`; verification trusts the whole key history. A manifest signed by a retired key still valid at `signedAt` passes with `keyStatus: "retired"` and warning `TASK_ARCHIVE_MANIFEST_OLD_KEY`; signatures made after `validUntil` fail with `TASK_ARCHIVE_MANIFEST_KEY_EXPIRED`. Every rotation records `observability.retention.archive.key.rotated`.
- Offline archive package: `npm run package:task-archive -- --dir <archiveDir> --out <package.json>` builds a JSON (or `.gz`) package with manifest, signature, anchor, key history and base64 segments. `--verify <package.json>` checks manifest hash, signature/key/anchor, segment SHA-256/counters/gzip and missing/unlisted segments without the server; add `--expect-key-fingerprint`, `--expect-public-key` or `--expect-manifest-hash` to pin trust. `--import <package.json> --out <archiveDir>` verifies and extracts segments, manifest and anchor so `restore:tasks-archive` works on the imported directory. JSON reports return `ok`, `manifestHash`, `keyStatus`, `warnings`, `segments` and `issues`; exit codes 0 ok, 1 verification/error, 2 usage/I/O.
- Schedule API: `GET /api/observability/retention/schedule` returns `config`, `schedule`, `alarm` and `history` (`observability.retention.schedule.updated` events). `PUT`/`PATCH`/`POST /api/observability/retention/schedule` (and `/config`) saves `intervalMs`/`intervalMinutes` (100 ms–7 d), `orphanMaxAgeMs`/`orphanMaxAgeHours` (60 s–365 d), `dryRun` and `enabled` to `retention-prune-schedule-config.json`, reschedules the timer and audits every change (`changed`, before/after snapshot). Invalid values return 400 `INVALID_RETENTION_SCHEDULE_INTERVAL`, `INVALID_RETENTION_SCHEDULE_ORPHAN_MAX_AGE`, `INVALID_RETENTION_SCHEDULE_DRY_RUN`, `INVALID_RETENTION_SCHEDULE_ENABLED` or `INVALID_RETENTION_SCHEDULE_PAYLOAD`.
- Manual run and confirmation: `POST /api/observability/retention/schedule/run` requires `{"confirm": true}` (otherwise 400 `RETENTION_SCHEDULE_RUN_CONFIRM_REQUIRED`), uses the schedule dry-run/orphan settings, records actor/operator trigger with `manual: true` and updates schedule state. The panel exposes `data-retention-schedule-config`, fields `intervalMinutes`, `orphanMaxAgeHours`, `dryRun`, `enabled`, save and run-now/confirm/cancel actions.
- Audit trigger and per-actor CSV: `GET /api/observability/retention/audit?trigger=operator|schedule|all` filters prune audit events and binds `trigger` into cursor `filtersHash`; invalid values return 400 `INVALID_RETENTION_AUDIT_TRIGGER`. `summary=actor` (alias `groupBy`/`aggregate`, defaults/requires `format=csv`) returns `retention-audit-actors-<date>.csv` with per-actor `runs,changed,errors,dryRuns,applyRuns,changedStates,errorStates` and dropped/archived counters plus `lastRunAt,lastEventId`; invalid values return 400 `INVALID_RETENTION_AUDIT_SUMMARY`. Panel adds trigger filter and `data-retention-audit-export="actor-summary"`.
- Alarm: when the schedule is enabled and `lastStatus=error` or no run happened for two intervals, `GET /api/observability/retention` and `GET /api/observability/retention/schedule` expose `alarm` with `active`, `severity`, `reasons` (`last_run_error`, `missed_two_intervals`), `codes`, `missedIntervals`, `thresholdMs`, `lastAuditEventId` and `auditLink` (`/api/observability/retention/audit?eventId=<id>`). The same alarm appears in `health.warnings` (`schedule:alarm:...`) and raises health status, and the panel renders `data-retention-schedule-alarm` with `data-retention-schedule-audit-link`.

## R541 archive re-sign, schedule history restore, package signature and alarm notifications

- Re-sign after rotation: `resignTaskArchiveManifest` writes `archive-manifest.previous.json`, signs the rebuilt manifest with the active key and verifies the result before returning; `rotateAndResignTaskArchive`/`rotateTaskArchiveSigningKey(..., { resign: true })`, `POST /api/observability/retention/tasks-archive/rotate-key` and `npm run rotate:task-archive-key` keep the archive verifiable through the rotation (old manifest is retired, new manifest active). `POST /api/observability/retention/tasks-archive/resign` and `GET /api/observability/retention/tasks-archive/resign` expose the task and its state; `GET /api/observability/retention` adds `tasks.archive.signing` and `tasks.archive.resign` (`status`, `manifestHashBefore/After`, `backupFile`, `lastEventId`), and the audit event is `observability.retention.archive.resigned`.
- Schedule history and restore: `GET /api/observability/retention/schedule` and `GET /api/observability/retention/schedule/history` return history entries with `before`/`after` objects and `restorable`; `POST /api/observability/retention/schedule/restore` (`/schedule/history/restore`) requires `eventId` and `confirm: true`, restores the `before` snapshot, restarts the timer if needed, and writes `observability.retention.schedule.updated` (`restoredFromEventId`) plus `observability.retention.schedule.restored` (`sourceEventId`). Panel renders the history and a confirm/cancel restore action.
- Package signature and offline key chain: built packages include `packageSignature` (Ed25519 over the canonical content hash + keyId + signedAt). Offline verification fails on missing/invalid signature (`TASK_ARCHIVE_PACKAGE_SIGNATURE_MISSING|INVALID`), expired signer key (`TASK_ARCHIVE_PACKAGE_KEY_EXPIRED`) or broken key chain (`TASK_ARCHIVE_KEY_CHAIN_INVALID`: overlap, gap, multiple/no active keys, identity mismatch, missing signer). `validateTaskArchiveKeyChain` is exported for offline callers.
- Alarm thresholds and notifications: `alarmAfterIntervals` (1–100, default 2) controls the stale threshold; `alarm.thresholdIntervals`, `thresholdMs`, `missedIntervals` and reasons (`missed_intervals`, plus `missed_two_intervals` at 2) are returned in status and panel. Active alarms are sent to SLA routes with webhook/paging channels (`retention_schedule_alarm`), deduplicated by an alarm fingerprint stored in `retention-prune-alarm-state.json` so the same alarm is not repeated; status reports `notified`, `notifiedAt`, `notificationCount`, `lastNotificationEventId`, `deliveryRoutes`. Forced failure for tests: `{ confirm: true, simulateError: true }` on `/schedule/run` or `AGENT_ENV_RETENTION_SCHEDULE_FORCE_ERROR=1`.
- Audit `actorTokenId` and period comparison: `GET /api/observability/retention/audit?actorTokenId=...` filters events and binds the token id into the cursor hash when present. `compare=periods&from=...&to=...&compareFrom=...&compareTo=...` returns `retention-audit-compare-<date>.csv` with side-by-side period A/B runs, changes, errors, dry/apply runs, dropped entries and deltas (B minus A) per actor.


## R544 envelope archive encryption, alarm ack/maintenance and audit annotations/share links

- **Archive envelope and rotation**: a trust store with `recipients`/`recipientKeys`/`envelopeRecipients` exports an envelope-encrypted stream (`envelope:{cipher:'AES-256-GCM',keyId:'envelope',recipients:[...]}`); each recipient unwraps the data key with its own key, an unauthorized recipient returns `TASK_ARCHIVE_ENVELOPE_RECIPIENT_UNAUTHORIZED`, and missing recipients return `TASK_ARCHIVE_ENVELOPE_RECIPIENTS_MISSING`. `autoRotateTaskArchiveTrustStoreKey` rotates on schedule, appends `rotationHistory` and returns an audit descriptor; `POST /api/observability/retention/tasks-archive/trust-store/auto-rotate` saves the trust store and records `observability.task-archive.trust-store.auto_rotated`. `GET /api/observability/retention/tasks-archive/import-progress` reports checkpoint offset, segments and percent and the panel renders them.
- **Alarm ack, maintenance and L3 routes**: `POST /api/observability/retention/schedule/alarm/ack` acknowledges the active alarm with an optional note, writes `observability.retention.schedule.alarm.acked` and returns 409 `RETENTION_SCHEDULE_ALARM_ALREADY_ACKNOWLEDGED` on a repeat for the same fingerprint; ack suppresses automatic L2/L3. `alarmMaintenanceWindows` suppress every channel with `kind:'maintenance'`; `alarmLevel3ExtraRoutes` are delivered only at level 3.
- **Dual approval and holiday windows**: `scheduleDualApproval` (or per-request `dualApproval`/`requireSecondApprover`) turns apply into a pending request (202, audit `dual_approval_requested`), approved or rejected by another operator at `/schedule/apply/:requestId/approve|reject` (403 `RETENTION_SCHEDULE_DUAL_APPROVAL_SAME_OPERATOR`, audit `dual_approved`/`dual_rejected`); `approverToken` allows one-step approval. `exceptionWindows` with `mode:'open'|'closed'` override standard windows and support multiple timezones.
- **Audit annotations, anomalies and share links**: annotations CRUD lives at `/api/observability/retention/audit/annotations` with `audit.annotation.created|updated|deleted`; `/audit/anomalies` reports per-actor hourly spike anomalies with baseline/z-score; `/audit/views/:id/share-link` issues an HMAC-signed read-only URL with expiry and audit `audit.view.link_created`, served at `/audit/shared/:token` (410 on expiry/revocation, 403 on tampered tokens) and revocable at `/audit/share-links/:token`.

## R542 streaming archive, alarm level 2, schedule windows and audit exports

- **Archive stream**: `exportTaskArchiveStream(archiveDir, outPath, opts)`, `verifyTaskArchiveStream(streamPath, opts)` and `importTaskArchiveStream(streamPath, targetDir, opts)` use `MCP-AIO-TASK-ARCHIVE-STREAM/1` framed records without base64 in memory. The footer carries the manifest hash, anchor, key ring, rotation history, segment sizes and hashes, total `streamHash`, and `packageSignature` (Ed25519, domain `mcp-aio.task-archive-stream.v1`). Pass a trust store JSON as `--trust-store` or `trustStorePath`; signer and package signer must be in `fingerprints`/`keyIds`/`publicKeys`. CLI: `npm run export:task-archive-stream -- --dir <archive> --out <file>`, `verify:task-archive-stream -- --verify <file> --trust-store <json>` and `import:task-archive-stream -- --import <file> --out <dir>`. Verification rejects corrupted bytes, truncated records, hash/key mismatches and untrusted keys; import uses a sibling staging directory and rename, so a failed stream leaves no target directory.
- **Alarm level 2**: `alarmEscalationIntervals` (default 2) and `alarmChannelTemplates.webhook|paging` live in `retention-prune-schedule-config.json`. Escalation uses `retention_schedule_alarm_level2` when missed intervals reach threshold + escalation, when an error alarm ages past escalation time, or via `POST /api/observability/retention/schedule/alarm/escalate`. Delivery history and queued/dead-letter alarm jobs are at `GET .../schedule/alarm/deliveries`; retries use `POST .../alarm/retry/:id` or the bulk form. `GET .../schedule/alarm` returns alarm state and config; `GET .../schedule/alarm/templates` shows effective templates.
- **Schedule windows and bulk approval**: `windows` define active UTC days/minutes (optional per-window interval and retention states); `stateLimits` override per-state policy limits. Overlapping windows on a shared day return `RETENTION_SCHEDULE_WINDOW_CONFLICT` with details. Preview with the preview endpoint or `preview:true`, then apply with `{ changes, previewHash, confirm:true }` and approve or reject; applied changes are audited as `observability.retention.schedule.bulk_approved` and history keeps restorable before/after snapshots in `retention-prune-schedule-snapshots.json`.
- **Audit groups, exports and views**: comparison accepts `groupBy=trigger|token|actor` (and `compare=trigger|token`) and exports CSV, JSON (`mode:compare`) or XLSX workbooks with a Comparison sheet, Changes by Group, Changes by Actor and Events. Normal audit exports XLSX with Audit Events, Changes by Actor and Changes, and JSON includes `changesByActor`. Saved filter views are stored per home in `retention-audit-views.json` (max 50) and managed under `/api/observability/retention/audit/views`.

## R543 resumable encrypted archive stream, alarm quiet windows and zoned schedule audits

- **Encrypted resumable stream**: data chunks are AES-256-GCM encrypted with a trust-store key id and AAD `mcp-aio.task-archive-stream.v1:data:v1`; the header records `encrypted`, `cipher`, `encryptionKeyId` and the rotation policy. `rotateTaskArchiveTrustStoreKey` retires the active key into `previousEncryptionKeys` for the grace window, and `checkTaskArchiveTrustStoreRotation` reports whether rotation is due. `importTaskArchiveStreamResumable` keeps a sibling checkpoint (offset, resumable SHA-256 state, committed segments) and resumes from the last committed offset without rereading earlier bytes; wrong keys and bytes after rotation are rejected.
- **Alarm quiet windows and level 3**: `alarmQuietWindows` suppress matching channel deliveries inside their day/minute window (with optional timezone) and record suppressed channels on the alarm audit event; `alarmTemplateRules` pick a template by severity, route key and level before channel/default templates; automatic `retention_schedule_alarm_level3` requires `alarmLevel3Intervals` and an active `alarmEscalationWindows` entry when windows are configured, while manual level-3 escalation is always available.
- **Zoned schedule windows and approvals**: windows accept an IANA timezone and are evaluated against local time, including DST transitions; state-limit patches accept `merge|patch|delta` and remove fields with `null`; approval history is exposed at `/api/observability/retention/schedule/approvals` with the operator comment kept in the sidecar.
- **Audit trends and shared views**: XLSX workbooks include a `Trends` sheet with a line chart, audit supports multiple `periods` at once, and views can be shared read-only with other operators while edit/delete returns 409 `RETENTION_AUDIT_VIEW_READ_ONLY`; share/unshare writes `observability.retention.audit.view.shared`.
