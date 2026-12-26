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
