# Data-driven tool recommendations, feedback reports, effects, tasks and export (R520–R525)

R520 turns the R519 tool behaviour read model into a feedback loop. Every
recommendation is computed from stored data, names its reason, shows the
numbers and gives one concrete step. No new feature is guessed: the endpoint
uses the same trace rows as `GET /api/observability/tools`.

## Recommendations

`GET /api/observability/recommendations`

- **Auth and ownership:** same as `/api/observability/tools`: `traces:read`
  scope, 401 without a token, 403 without the scope, operator sees all, a plain
  token sees only its own trace events and feedback.
- **Window:** `windowMinutes` 1–1440 (default 60), compared with the previous
  window of the same length where a rule needs a baseline. `afterMinutes`
  1–1440 (default 60) sets the R522 effect comparison window after the first
  detection.
- **Filters:** `name` (tool or group substring, case-insensitive), `group`,
  `kind`, paging `limit` 1–100 (default 25) and `offset`.
- **Response:** `format: "mcp-aio-tool-recommendations-v1"`, `window`,
  `effectWindow` (`windowMinutes`, `afterMinutes`), `filters`, `paging`,
  `summary` (`total`, `high`, `medium`, `low`, `byKind`, `byEffect`),
  `recommendations`, `feedback` (sources, quality and R521/R522 insights of
  the caller's feedback), `taskTrends` (R523 rows with the post-evidence
  trend of the caller's tasks) and `regressionSummary` (R524 aggregate of open
  regressions; `/api/observability/tools` also carries `taskTrends` and
  `regressionSummary`). Each recommendation has `id`, `kind`, `severity`,
  `subjectType` (`tool` or `group`), `subject`, `group`, `reason`, `numbers`,
  `action` and `effect` (R522).

### What each recommendation counts

| Kind | Condition | Numbers | Step |
| --- | --- | --- | --- |
| `high_error_rate` | Existing `trace-anomaly` `error_rate_surge` alert for the tool: >= 5 errors and >= 40% error rate in the window. Severity follows the alert (high at >= 75% or >= 15 errors). | `calls`, `errors`, `errorRate`, `windowMinutes` | Replay the failing inputs with `tool_describe` and check the last schema or credential change. |
| `p95_regression` | Existing `trace-anomaly` `latency_regression` alert: recent P95 >= 2.5x baseline P95, >= 500 ms recent P95, >= 5 samples on both sides. Severity follows the alert (high at >= 5x). | `recentP95Ms`, `baselineP95Ms`, `ratio`, `recentSamples`, `baselineSamples`, `windowMinutes` | Compare the slowest calls with the previous window and check the dependency or payload size. |
| `large_schema_low_usage` | `inputSchema` JSON size >= 2048 bytes and <= 2 calls in the window. The committed `tools/list` snapshot has a median of ~493 bytes and a small tail at or above 2048 bytes (maximum 4616 bytes). Severity medium at >= 4096 bytes, else low. | `schemaBytes`, `schemaKiB`, `calls`, `windowMinutes` | Move callers to the `gateway` or `coding` profile so the schema is loaded on demand. |
| `never_used` | A tool in the committed snapshot has zero calls in every retained trace event visible to the caller (all timestamps, not only the window). | `callsAllTime` (0), `toolEvents`, `schemaBytes`, `windowMinutes` | Hide it from the active profile with `excludedTools` until a task needs it. |
| `validation_error_group` | >= 3 validation failures in the window across the tools of one group. A validation failure is an error event whose error text or `meta.failureKind` matches invalid arguments, validation, missing/required/unknown field, wrong type or JSON-RPC `-32602`. Severity medium at >= 5, else low. | `validationErrors`, `totalErrors`, `calls`, `toolsAffected`, `topTool`, `windowMinutes` | Add one valid argument example for the group and check the field names callers send. |
| `feedback_error_pattern` (R521) | The same validation error text (after redaction and whitespace normalisation) for one tool occurs >= 3 times in external feedback reports inside the window. Severity medium at >= 3, high at >= 10. | `count`, `errors`, `sources`, `sourceNames`, `message`, `windowMinutes` | Add one valid argument example for the tool and check the field names callers send; the message comes from the listed feedback sources. |
| `open_regressions` (R524) | Any task of the caller in `open` state with `regressed: true` and a stored regression measurement. Severity high when the regression window is `WORSE`, else medium. | `open`, `verified`, `calls`, `errors`, `errorRate`, `windowLabel`, `windowStatus`, `taskId`, `measurementId` | Open the regression measurement link, compare the window with the baseline, fix the new error, and resolve the task with fresh evidence. |

Existing thresholds are unchanged: error surge 40% / 5 errors, P95 regression
2.5x / 500 ms / 5 samples, call-rate spike rules, 675 ms and 5% gates, page
budgets and suite count. The schema-size, low-usage and validation-count
values are new local rules documented here and covered by tests.

## R522 effect measurement

Every recommendation, every tool row in `GET /api/observability/tools`, and
feedback insights carry an `effect` block. The comparison starts at the first
detection (`baselineAt` / `firstDetectedAt`): the earliest error sample for
the tool, group, feedback pattern or feedback message (fallback: earliest call
when no error exists). For a tool or group the samples are trace events; for a
feedback pattern they are calls in the caller's feedback reports, with only
error calls that match the pattern counted as errors. `p95Ms` comes from
`durationMs` (0 when no duration samples exist) and `latencySamples` reports
the sample count.

- `windowMinutes` (default 60, 1–1440): the **before** window ending at the
  baseline, `[baseline - windowMinutes, baseline]` (baseline included).
- `afterMinutes` (default 60, 1–1440): the **after** window starting just after
  the baseline, `(baseline, baseline + afterMinutes]`.
- Both `before` and `after` contain `calls`, `errors`, `errorRate`, `p95Ms`
  and `latencySamples`; the block also echoes `baselineAt`, `firstDetectedAt`,
  `windowMinutes`, `afterMinutes` and the four window boundaries.
- **Status rules:** if `before.calls === 0` or `after.calls === 0`, the status
  is `INSUFFICIENT_DATA`; without after data it is never `IMPROVED`. If both
  sides have calls, a lower after error rate is `IMPROVED`, a higher rate is
  `WORSE`, and an equal rate is `UNCHANGED`. The after window is empty for a
  tool with no calls (for example `never_used`), so its effect is
  `INSUFFICIENT_DATA`.
- Effect is read-only; it never changes an existing recommendation rule,
  threshold or alert. The read model adds `effectWindow` and per-tool
  `effect`; the feedback block adds `effectWindow`, `effect` on
  `topErrorTools` and `topErrorMessages`, and the `errorPatterns` list (one row
  per tool + redacted error message, with `count`, `sources`, `lastSeenAt` and
  `effect`).

## R522 recommendation tasks and evidence

Accepting a recommendation creates an owner-scoped task in
`observability-tasks.json` under `AGENT_ENV_HOME` (atomic write, file lock,
max 500 tasks). All task routes use the same `traces:read` scope and
`ownerAccessFor` ownership as recommendations: an operator sees every task,
a token sees and resolves only its own tasks.

- `POST /api/observability/recommendations/:id/accept` — finds the
  recommendation for the caller (using optional `windowMinutes` and
  `afterMinutes`), copies `kind`, `severity`, `subjectType`, `subject`, `group`,
  `reason`, `numbers` and `action` into a task with owner
  (`ownerTokenId`, `null` for an operator), status `accepted`, timestamps and
  `ageMinutes`. Active (`open`/`accepted`) tasks are idempotent per owner and
  recommendation. Returns 201 with `{ ok, task, recommendation }`; unknown
  recommendation returns 404 `RECOMMENDATION_NOT_FOUND`.
- `POST /api/observability/recommendations/:id/resolve` — accepts implementation
  evidence as flat fields or under `evidence`: `commit` (<= 200 chars), `sha`
  (<= 200 chars) and `description` (<= 2000 chars, redacted and control
  characters removed). At least one non-empty field is required; otherwise the
  response is 400 `EVIDENCE_REQUIRED` (bad types or over-length fields get 400
  `EVIDENCE_INVALID`) and the task stays `accepted`. On success the task becomes
  `resolved` with `resolvedAt` and the stored `evidence` (`recordedAt` included).
  Unknown or another owner's task returns 404 `TASK_NOT_FOUND`; a dismissed task
  returns 409 `TASK_NOT_ACTIVE`. Resolving an already resolved task is
  idempotent and returns the task.
- `POST /api/observability/recommendations/:id/dismiss` — marks the caller's
  task `dismissed` (or creates a dismissed task when none exists); a resolved
  task returns 409 `TASK_ALREADY_RESOLVED`.
- `GET /api/observability/tasks` — lists the caller's tasks with `status`
  (`open`, `accepted`, `resolved`, `verified`, `dismissed`), `recommendationId`, kind,
  subject, reason, numbers, action, `ageMinutes`, timestamps, `evidence`,
  `windowMinutes`, `afterMinutes`, `history`, `regressions`, `regressed`,
  `regressionCount`, `regressedAt`, `regressedReason`, `reopenReason`,
  `reopenMeasurementId`, `regressedFrom`, `lastRegression`, `verified`,
  `verifiedAt`, `verifyMeasurementId`, `lastVerification` (R524) and `trend`;
  filters `status`, `regressed=1`/`0` (R523) and `verified=1`/`0` (R524),
  paging `limit` 1–100 (default 25) and `offset`; summary counts by status
  (including `verified`) plus `regressed` and `verifiedTasks`. Invalid
  `status`, `regressed` or `verified` returns 400 `TASK_FILTER_INVALID`.
  Resolve accepts an optional `recordedAt`
  (or `at`, ISO timestamp or epoch milliseconds, flat or under `evidence`) as
  the evidence date used for the R523 trend; history records the actor, action,
  timestamp and status transition for accept, resolve, dismiss and regression.

## R523 post-evidence trend and automatic reopen

A task in `resolved` state with an evidence date `E` is measured in three
consecutive windows after `E`, each based on the task's `afterMinutes`:

- `1x`: `(E, E + 1 * afterMinutes]`
- `2x`: `(E + 1 * afterMinutes, E + 3 * afterMinutes]`
- `4x`: `(E + 3 * afterMinutes, E + 7 * afterMinutes]`

The baseline is `[E - windowMinutes, E]`. Each window carries `calls`,
`errors`, `errorRate`, `p95Ms`, `baselineErrorRate`, `status`
(`IMPROVED`/`UNCHANGED`/`WORSE`/`INSUFFICIENT_DATA`), `measurementId`,
`startAt`/`endAt`, plus R523 `patternErrors` and `recurrence`. The task
`trend` also has `verdict` (the status of the last window with calls, or
`INSUFFICIENT_DATA` when the baseline has no calls or no window has calls),
`verdictSentence` (one sentence stating whether the resolved task is
`IMPROVED`, `UNCHANGED`, `WORSE` or `INSUFFICIENT_DATA` with before/after
error rates), `latestMeasurementId`, `evaluatedAt`, `patternRecurrence`,
`regressionDetected` and `regressionWindow`.

- Samples follow the task kind: trace calls for tool/group tasks, feedback
  report calls for `feedback_error_pattern` (errors only when the normalised
  redacted message matches the task pattern), and trace validation errors for
  `validation_error_group`.
- **Automatic reopen:** on every read of tasks, read model (`/tools`,
  `/recommendations`) and `tasks=1` export, each `resolved` task is evaluated
  lazily without a manual click. If any window is `WORSE` against the baseline
  **or** the original error pattern returns in a window with at least its
  original error count (`numbers.count`/`numbers.errors` for
  `feedback_error_pattern`, `numbers.validationErrors` for
  `validation_error_group`), the task returns to `open` with reason
  `REGRESSED`, `regressed: true`, incremented `regressionCount`,
  `reopenMeasurementId` and `lastRegression`. The regression stores a `link`
  to the new measurement
  (`/api/observability/tasks/:id/trend?measurement=<measurementId>`) and an
  entry in `regressions[]` and `history[]` (`actor: "system:effect-watch"`,
  `action: "regressed"`, `statusFrom: "resolved"`, `statusTo: "open"`,
  `reason: "REGRESSED"`, `measurementId`, `at`). One regression per resolved
  period is recorded; the reopened task is not re-evaluated until it is
  resolved again with new evidence.
- `GET /api/observability/tasks/:id/trend?measurement=<id>` returns the task,
  its `trend` and the requested window as `measurement` (defaults to the
  regression window or the latest window with calls); unknown task returns
  404 `TASK_NOT_FOUND`.
- `GET /api/observability/export?tasks=1` adds `regressions` (flattened task
  regression rows with `taskId`, `reason: "REGRESSED"`, `measurementId`,
  `link`, window stats and `patternRecurrence`), adds `trend` per task and
  `taskTrends`, and appends a `[regressions]` CSV section after `[tasks]`.

## R524 automatic verification and regression summary

A task in `resolved` state with evidence moves automatically to `verified` on
read when all three conditions hold on its R523 trend:

- the `4x` window status is `IMPROVED`;
- the `2x` window status is not `WORSE`;
- the baseline error count is greater than zero and the `4x` error count is at
  most half of it (`4x.errors * 2 <= baseline.errors`).

No regression may be detected at the same time (a `WORSE` window or pattern
recurrence reopens the task instead). The transition sets `status: "verified"`,
`verified: true`, `verifiedAt`, `verifyMeasurementId` and `lastVerification`
(`windowLabel: "4x"`, `calls`, `errors`, `baselineCalls`, `baselineErrors`,
`baselineErrorRate`, `errorRate`, `reductionPct`, `link`, `at`), and appends a
`history[]` entry with `actor: "system:effect-watch"`, `action: "verified"`,
`statusFrom: "resolved"`, `statusTo: "verified"`, timestamp, `measurementId`,
`detail`, `numbers` (window stats, baseline and reduction) and `link` to the
measurement (`/api/observability/tasks/:id/trend?measurement=...`).

A `verified` task is evaluated on every read like a `resolved` task: when any
post-evidence window becomes `WORSE` or the original error pattern returns,
`reopenResolved` sets status `open`, `verified: false`, `regressed: true`,
`regressedFrom: "verified"`, reason `REGRESSED`, a new `regressions[]` entry
with `fromStatus: "verified"` and a `history[]` entry whose `statusFrom` is
`verified` and `statusTo` is `open` (actor `system:effect-watch`). The task then
needs new evidence and can be verified again after a new resolve cycle.

- **`regressionSummary`** (R524) is included in `/api/observability/tools`,
  `/api/observability/recommendations`, `/api/observability/tasks` and the
  `tasks=1` export: `open` (open regressed tasks), `verified` / `fromVerified`
  (open regressions reopened from `verified`), `fromResolved`, `verifiedTasks`
  (tasks currently verified), `oldest` (earliest `regressedAt` open regression)
  and `worst` (highest error rate, then errors, pattern recurrence and calls),
  each with task/subject, window stats, `link`, `measurementId` and `fromStatus`.
- **`open_regressions` recommendation** (R524): one alert per open regressed
  task, with reason, numbers (`open`, `verified`, errors/calls/errorRate, window
  label/status, task/measurement ids) and one step pointing at the measurement
  link. It is filtered, paged, owner-scoped and accepted/dismissed like every
  other recommendation.
- **`tasks=1` export** (R524) adds JSON `verified` (flat rows for currently
  verified tasks with verification numbers and link), `verifiedCount` and
  `regressionSummary`; per-task `verified`; CSV task column `verified` plus
  `[regression_summary]` and `[verified]` sections. `regressions` CSV rows gain
  `from_status`.

## R525 composite filters, P95 reopen and review fixes

### Composite task filter and stable order

`GET /api/observability/tasks` combines all filters with AND: `status`,
`regressed=1`/`0` and `verified=1`/`0` work together. For example
`regressed=1&verified=1` returns only tasks that are both regressed and
currently verified, while `status=open&regressed=1&verified=0` returns open
regressions that are not verified. Invalid values still return 400
`TASK_FILTER_INVALID`.

When `regressed=1` or `status=open` is present, the filtered list is sorted
before paging with a stable total order (`sort: "worst_regression"` in the
response; otherwise `sort: "newest"`):

1. open regressed tasks whose regression window is `WORSE`, highest error
   count first, then higher error rate, then oldest `regressedAt`, then task id;
2. other open tasks, oldest `createdAt` first, then task id;
3. non-open tasks, newest `updatedAt` first, then task id.

`paging.limit` (1–100), `paging.offset`, `total`, `returned`, `hasMore` and
`nextOffset` are computed on that sorted list, so each page is stable across
reads even with equal counts.

### P95 latency and pattern recurrence reopen

A `resolved` or `verified` task now reopens to `open` with `REGRESSED` when:

- any post-evidence window is `WORSE` on error rate (R523);
- the original error pattern returns with at least its original count (R523);
- or the window has a P95 latency regression against the baseline. R525 reuses
  the existing R519 thresholds exported from `trace-anomaly`:
  `recentP95 >= 2.5x baselineP95`, at least 5 latency samples in the baseline
  and in the window, `recentP95 >= 500 ms`, and `baselineP95 > 0`.

The trend adds per-window `p95Regression`, plus `p95RegressionDetected` and
`p95RegressionWindow`. The regression entry adds `p95Ms`, `baselineP95Ms` and
`p95Regression`; history `numbers` carries the same fields. One latency sample
is not enough for P95 regression. `regressionSummary` rows and the
`open_regressions` recommendation include the P95 fields; when P95 is the
trigger and error status is not `WORSE`, the recommendation reason names P95
latency and its severity stays `medium`. Pattern recurrence already worked for
`verified` tasks; R525 adds explicit coverage.

### R519–R525 review fixes

- Error-rate status in `observability-effect.ts` compares exact counts by
  cross-multiplication instead of the rounded 3-decimal `errorRate`; a doubled
  error rate on large samples (1/10000 to 2/10000) is now `WORSE`.
- Post-evidence trend ignores samples dated after `nowMs`; future-dated clock
  skew no longer feeds a window before the evaluation time, and pattern counts
  are clipped to `nowMs`.
- Stored task timestamps are normalised to UTC ISO and sorted by epoch, not by
  text, so offsets such as `+02:00` are ordered correctly. R519 `lastCallAt`
  sorting and R521 feedback report sorting also use epoch time.
- R521 feedback pattern windows exclude the exact start boundary, matching
  trace windows; CSV fallback `[task_summary]` includes `verified`.
- Parallel writes stay serialized by the task store lock; tests cover parallel
  verify, reopen and accept. Shared trend computation in `listTasksWithTrends`
  avoids building each task trend twice on large lists.

## Feedback reports

`POST /api/observability/feedback`

Same `traces:read` scope and `ownerAccessFor` ownership as `/api/traces`.
Each report is stored under `observability-feedback.json` in
`AGENT_ENV_HOME` with the caller's owner id (`null` for an operator); the store
never merges reports from two owners into one view.

### Format

```json
{
  "source": "osiris",
  "generatedAt": "2026-12-26T11:59:00.000Z",
  "calls": [
    {
      "tool": "fs_read",
      "time": "2026-12-26T11:58:00.000Z",
      "result": "error",
      "error": "Invalid arguments: required field path is missing",
      "durationMs": 120,
      "tokens": 30
    },
    {
      "tool": "fs_read",
      "time": 1798296000000,
      "result": "ok",
      "durationMs": 80
    }
  ]
}
```

- `source` (required): 1–64 characters, letters, digits, `.`, `_`, `:`, `@`,
  `-`.
- `generatedAt` (optional): ISO timestamp.
- `calls` (required): 1–500 entries. `tool` (1–128 safe name characters),
  `time` (ISO timestamp or epoch milliseconds), `result` (`"ok"` or
  `"error"`). Optional: `error` string up to 500 characters (redacted and
  control characters removed), `durationMs` 0–3,600,000, `tokens`
  0–10,000,000.
- **Size limit:** the serialized report or the `Content-Length` header may be
  at most 262,144 bytes (256 KiB). Larger bodies get 413 `FEEDBACK_TOO_LARGE`; a
  report with more than 500 calls gets 400 `FEEDBACK_TOO_MANY_CALLS`; missing or
  invalid fields get 400 `FEEDBACK_INVALID`.
- **Response:** 201 with `ok`, `format: "mcp-aio-observability-feedback-v1"`,
  `accepted`, `report` (`id`, `source`, `receivedAt`, `calls` count) and the
  caller's updated `feedback` summary.
- **Store bounds:** at most 500 reports are kept; the oldest report is removed
  past that cap. File writes use the existing file lock and atomic write.

### Feedback sources and quality

`GET /api/observability/feedback` returns the owner-scoped summary, the
feedback aggregates (R521) and the saved report list; the same `feedback`
summary and aggregates are part of `GET /api/observability/tools` and
`GET /api/observability/recommendations`.

For each source: `reports`, `calls`, `okCalls`, `errorCalls`, `errorRate`,
`successRate`, `tools`, `toolNames`, `worstTools`, `avgDurationMs`,
`lastReceivedAt`, `lastCallAt` and `quality` (`worstTools` lists tools with
error calls, sorted by errors, error rate and name):

- `limited`: fewer than 5 calls (not enough evidence to grade the source);
- `good`: >= 5 calls and success rate >= 95%;
- `fair`: >= 5 calls and success rate >= 80%;
- `poor`: >= 5 calls and success rate < 80%.

External feedback is reported separately and is not mixed into TraceStore
call counts, P95 or alerts; it shows who sends data, how much and how reliable
it is.

### R521 saved report list and filters

`GET /api/observability/feedback` accepts `source`, `windowMinutes` (1–1440;
omitted means all retained reports), `result` (`ok` or `error`), `tool`
(case-insensitive substring), `limit` (1–100, default 25) and `offset`. It uses
the same `traces:read` scope and `ownerAccessFor` as POST, so an operator sees
all owners and a token only its own reports. With no reports it returns HTTP
200, `ok: true`, `reports: []` and `paging.total: 0` (not an error). An invalid
`result` returns 400 `FEEDBACK_FILTER_INVALID`.

Each row in `reports` has `id`, `source`, `receivedAt`, `calls` (all calls in
the report), `matchedCalls` (calls matching the filters), `okCalls`,
`errorCalls`, `tools` and `lastCallAt`; rows are sorted by `receivedAt`
descending. `filters` echoes the applied filters and `paging` has the usual
`limit`, `offset`, `total`, `returned`, `hasMore`, `nextOffset`. A `source`
filter also scopes `sources`, `totals` and the aggregate section to that source.

### R521 feedback aggregates in the R519 read model

The `feedback` block of `GET /api/observability/tools` (and the `/feedback`
response) adds `window` and three aggregates built from the caller's reports
inside the same window:

- `topErrorTools`: tools with error calls in feedback, with `errors`, `calls`,
  `errorRate`, `sources` and `lastErrorAt`, sorted by errors;
- `topErrorMessages`: the most frequent error messages after redaction,
  grouped case-insensitively and with collapsed whitespace, with `count`,
  `tools`, `sources` and `lastSeenAt`;
- `feedbackOnlyErrorTools`: tools with error calls in feedback that have **no**
  local trace error for the same owner and window (`localErrors: 0`), with
  `errors`, `calls`, `errorRate`, `sources` and `lastErrorAt`.

Reports are stored per owner, so aggregates never mix owners. Top lists return
at most 10 rows by default (`topLimit` is internal for pure tests).

## Export

`GET /api/observability/export?format=json|csv&...`

- **Filters:** the same `windowMinutes`, `name`, `group`, `sort` and `order` as
  `/api/observability/tools`; `limit` 1–5000 (default 500) and `offset` apply
  to the exported rows. `format` defaults to `json`; any other value gets 400
  `INVALID_EXPORT_FORMAT`.
- **Auth:** `traces:read` and owner ownership, exactly like `/api/traces`.
- **JSON:** `ok`, `exportFormat: "json"`, the R519 report envelope
  (`format: "mcp-aio-tool-observability-v1"`, `generatedAt`, `window`,
  `effectWindow`, `filters`, `facets`, `sort`, `paging`, `summary`, `alerts`,
  `tools`) and `feedback`. Without `feedback=1`, `feedback` is the R520 source
  summary; with `feedback=1` it also includes `window`, `effectWindow`,
  `topErrorTools`, `topErrorMessages`, `errorPatterns` and
  `feedbackOnlyErrorTools` (R521/R522).
- **CSV:** `text/csv; charset=utf-8` with a header row and one row per tool:
  `tool, group, calls, errors, error_rate, p50_ms, p95_ms, p99_ms,
  avg_payload_bytes, max_payload_bytes, last_call_at, previous_calls,
  calls_delta_pct, error_rate_delta_pts, p95_delta_pct,
  avg_payload_delta_pct, alert_count, alert_kinds`. Values with a comma, quote
  or newline are quoted and quotes doubled. With `feedback=1` (R521) the CSV
  appends four sections after the tool rows: `[feedback_sources]`,
  `[feedback_top_error_tools]`, `[feedback_top_error_messages]` and
  `[feedback_only_error_tools]`; without `feedback=1` those sections are absent.
- **R521 query parameter:** `feedback=1` (or `feedback=true`) adds the feedback
  aggregates to JSON and CSV, and also carries the R522 `effects` object and
  `[effects]` CSV section.
- **R522 query parameter:** `tasks=1` (or `tasks=true`) adds the caller's tasks
  and `taskSummary` to JSON (`tasks`, `taskSummary`) plus R522 `effects`
  (`window`, `summary.byStatus`, `recommendations`, `patterns`, `tools`); CSV
  appends `[effects]`, `[task_summary]` and `[tasks]` sections. With both
  switches the export carries feedback, effects and tasks. Plain export stays
  unchanged.
- **R523:** `tasks=1` also returns `regressions`, per-task `trend` and
  `taskTrends` in JSON, and appends the `[regressions]` CSV section; lazy
  regression evaluation runs before the export snapshot.
- **R524:** `tasks=1` also returns `verified`, `verifiedCount`,
  `regressionSummary` and per-task `verified`, and appends `[regression_summary]`
  and `[verified]` CSV sections; verification of resolved tasks runs lazily
  before the export snapshot.

## Console panel

`console/src/views/CallHealthView.tsx` adds a **Data-driven recommendations**
section next to the R519 audit: kind filter (including
`feedback_error_pattern`, R521), summary, compact table with severity, kind,
subject, localized reason/action, an **Effect** column (R522: status badge,
errors/calls/P95 before → after, first detection) and paging, plus a
**Feedback sources** table with source, quality, reports, calls, success rate,
tools, the worst tools by error count (R521) and last report. Below it,
**Recommendation tasks** (R522) lists tasks with status, recommendation and
one step, implementation evidence, a small **Trend** column (R523: verdict
badge, `1x`/`2x`/`4x` mini statuses, one-sentence verdict, `regressed` badge
and link to the last regression measurement) and age. R524 adds an **Open
regressions** bar above the task table with the open count, count from verified,
oldest and worst subject, a link to the filtered task list
(`/api/observability/tasks?status=open&regressed=1`, also sets the table filter)
and a verified-tasks filter; verified tasks show the verification measurement
link and reduction. All strings are in
`console/scripts/i18n-base.json` (PL/EN; R522–R524 PL entries use `\uXXXX`
escapes) and the `i18n-{de,es,fr,uk}` partials; the palette uses the existing
Retro terminal classes and no new dependency. The view fetches
`GET /api/observability/tasks?limit=10` with the recommendations and refreshes
both on the existing timer.

## Tests

Existing suites only:

- `console/tests/trace-anomaly.test.ts`: recommendation kinds, numbers,
  filters, paging; feedback validation (invalid fields, 501 calls, >256 KiB),
  redaction, feedback summary quality; CSV header, escaping shape and row;
  R521 empty/filtered/paged report list, feedback insights, redacted grouped
  messages, feedback-only error tools, `feedback_error_pattern` and CSV
  feedback sections; R522 effect statuses (including `INSUFFICIENT_DATA`
  without after data), pattern/tool/recommendation effects, task store
  ownership and evidence validation, and `[effects]`/`[tasks]` CSV sections;
  R523 `1x`/`2x`/`4x` trend windows, verdict sentences, `WORSE` and pattern
  recurrence regressions (`UNCHANGED` verdict with recurrence), automatic
  `reopenResolved` history/regression entries and `[regressions]` CSV; R524
  verification criteria (`4x` IMPROVED, `2x` not WORSE, errors at least halved),
  blocked verification on `2x` WORSE or less-than-half reduction,
  `verifyResolved` history with actor/numbers/link, verified-to-open reopen on
  `WORSE`, and `[regression_summary]`/`[verified]` CSV sections.
- `console/tests/console-views.test.ts`: real console server; recommendations
  for operator and owner isolation for tokens A/B; POST feedback 401/403/400/
  413/201; feedback source isolation in `/api/observability/feedback` and in
  the read model; export JSON/CSV filters, 401/403/400 and owner scope; R521
  empty list, report filters, owner isolation, feedback insights in `/tools`,
  `feedback_error_pattern` isolation and `feedback=1` JSON/CSV export; R522
  effect fields on recommendations/tools/feedback patterns, `never_used`
  effect `INSUFFICIENT_DATA`, task accept/resolve/dismiss/list with owner
  isolation, refusal to resolve without evidence, unknown task/recommendation
  errors and `tasks=1` JSON/CSV export; R523 resolve with `recordedAt`, trend
  `WORSE` auto reopen to `open`/`REGRESSED` with history and measurement link,
  `/tasks/:id/trend`, `status` + `regressed=1` filters, `taskTrends` in the
  read model and `regressions`/`[regressions]` in the `tasks=1` export; R524
  automatic `verified` with history/numbers/link, `verified=1` filter and
  summary, verified-to-open reopen on `WORSE`, `regressionSummary` in read
  model/tasks/export, `open_regressions` recommendation accept, and
  `verified`/`[verified]`/`[regression_summary]` export checks.

## R526 verification gate, queue, report and routing

- A resolved task becomes `verified` only after the complete 4x window end
  (`verifiedWindowComplete`); tests advance time past the end.
- Regressions carry triggers (`error_rate`, `pattern_recurrence`,
  `p95_latency`), per-trigger counts and tool surface pin correlation.
- `POST /api/observability/tasks/:id/queue` sets `assignee`, `acknowledged`
  and `snoozedUntil`; open regressions expose SLA aging (60 minutes) in the
  task list and Call health.
- `GET /api/observability/tasks/:id/report?format=json|md` exports one
  investigation bundle (task, measurements/windows, history, proof links,
  export hashes).
- `observability.regression.opened` routes to events and webhooks; existing
  signing, retry, delivery log and replay apply.
- Coverage stays in `console/tests/trace-anomaly.test.ts`,
  `console/tests/console-views.test.ts` and `console/tests/events-extension.test.ts`.


## R527 ownership escalation and effectiveness view

- Open regressed tasks accept `team` and `onCall` labels through the queue API
  and store; assignment is preserved across a new regression cycle.
- SLA breach transitions are written once per cycle as task history and an
  `observability.sla.breached` event. Expired snoozes write one automatic
  `reminded` history entry per snooze.
- `GET /api/observability/recommendations/effectiveness?days=30` aggregates real
  stored tasks into daily buckets and totals (effective = verified without a
  later regression) with mean resolution and verification times. The Call
  health task area shows the last 14 days in a lazy component.


## R528 effectiveness by kind, cohorts, exports and alert

- `console/agent-env-mcp-server/src/lib/task-trend.ts` adds `byKind` groups,
  Monday-start UTC weekly `cohorts` (up to 60 newest cohorts), and `alert` to
  `GET /api/observability/recommendations/effectiveness`.
- **Alert rule** (deterministic, documented): the window must be at least 14
  days; the last 7 days and the previous 7 days must each have at least 5
  recommendations; the effective rate (verified without a later regression)
  must drop by at least 15 percentage points; and at least 3 consecutive days in
  the recent window must have at least one recommendation and an effective
  rate below the previous window's rate. Fields: `active`, `reason`
  (`sustained_decline`), rates, `dropPct`, `consecutiveDecliningDays`,
  thresholds and `detail`.
- Export formats: `?format=json` (default), `?format=csv` (stable header, rows
  for totals, alert, day, kind and cohort) and `?format=md` (tables for totals,
  alert, kind, cohorts and daily). Invalid `days` or `format` return 400.
- `console/src/components/RecommendationEffectiveness.tsx` renders the alert,
  per-kind chips and CSV/MD links once from `console/src/views/CallHealthView.tsx`
  as a lazy chunk instead of once per queue row.
- Tests: `console/tests/trace-anomaly.test.ts` checks `byKind`, weekly cohort,
  the sustained-decline alert, the 14-day and sample-count guards, and CSV/MD
  rendering; `console/tests/console-views.test.ts` checks the HTTP formats,
  validation and UI markers.


## R529 osiris-lite feedback loop

- `console/agent-env-mcp-server/src/lib/osiris-feedback.ts` builds
  `mcp-aio-osiris-feedback-v1` from `osiris_*` trace events and feedback
  reports in the requested window (default 1440 minutes, 1–43200): summary
  (`calls`, `errors`, `errorRate`, `tokens`, `costUsd`, `tools`), per-tool rows
  (`calls`, `errors`, `errorRate`, `tokens`, `costUsd`, `p95DurationMs`,
  `lastCallAt`) and MCP development recommendations.
- Cost uses explicit `costUsd` on feedback calls when present, otherwise
  tokens × `AGENT_ENV_OSIRIS_COST_PER_MILLION_TOKENS_USD` (default 0.6,
  bounded 0–100). Feedback reports accept optional `costUsd` 0–1000; larger
  or negative values fail validation.
- Two recommendation kinds feed MCP development:
  `osiris_error_pattern` (at least 3 errors, or at least 3 calls with a 30%
  error rate) and `osiris_cost_hotspot` (at least $0.01, 50k tokens, or 20k
  average tokens with at least 2 calls). Both carry an action aimed at
  MCP-AIO and are included in `GET /api/observability/recommendations`.
- `GET /api/observability/osiris?windowMinutes=1440` requires `traces:read` and
  is owner-scoped: an operator sees all rows, an agent token only its own.
  `console/src/components/RecommendationEffectiveness.tsx` renders the panel
  (`data-osiris`, `data-osiris-tool`, `data-osiris-rec`) in six languages.
- Tests: `console/tests/trace-anomaly.test.ts` checks usage/errors/tokens/cost,
  both kinds, `costUsd` validation and MCP wording;
  `console/tests/console-views.test.ts` checks HTTP auth, owner scoping,
  validation and that real seeded `osiris_*` rows produce the recommendations.

## R530 automatic osiris task loop

- `POST /api/observability/sla/evaluate` and the background SLA watch call
  `syncOsirisTasks`: current `osiris_error_pattern` and `osiris_cost_hotspot`
  recommendations automatically call `observabilityTasks.accept` as operator
  tasks (`ownerTokenId=null`, `group=osiris`, `subjectType=tool`). A task
  already existing for the same `recommendationId` is never recreated, even
  after resolve, verify or dismiss; the normal evidence resolve and verification
  loop then applies.
- `buildOsirisTaskLoop(tasks, {nowMs})` returns `mcp-aio-osiris-task-loop-v1`
  with `totals` (`total`, `open`, `accepted`, `resolved`, `verified`,
  `dismissed`, `effective`, `regressed`, `evidenceBacked`, `effectiveRatePct`,
  `resolutionRatePct`), `byKind` and up to 50 redacted task rows with evidence,
  verification measurement and report link. `GET /api/observability/osiris`
  includes it as `loop` (owner-scoped); Call health shows the summary as
  `[data-osiris-loop]`.
- Tests: `trace-anomaly.test.ts` checks loop totals/rates/regression exclusion;
  `console-views.test.ts` checks automatic creation, idempotence, resolve with
  evidence and loop visibility for operator vs agent tokens.

## R531 osiris stalled task alert

- An accepted or resolved `osiris_*` task without verification older than
  `AGENT_ENV_OSIRIS_STALL_MS` (default 24 h, clamp 1 s–30 d) is marked
  `stalled`. `buildOsirisTaskLoop` adds `totals.stalled`, `ageMinutes` and
  `stalled` to each row; `GET /api/observability/osiris` exposes it in `loop`.
- The SLA watch emits `observability.osiris.task.stalled` once per task,
  status and UTC day, keeps bounded history in `osiris-stall-alerts.json`
  and returns `osirisStalled` (`detected`, `emitted`, `thresholdMinutes`,
  `taskIds`) from `POST /api/observability/sla/evaluate`. Call health shows
  the count and stalled rows in the osiris loop panel.
- Tests: `trace-anomaly.test.ts` R531 (stalled totals/row/age, event filter and
  description); `console-views.test.ts` R531 (stalled event emitted with
  `AGENT_ENV_OSIRIS_STALL_MS=1000`, dedupe on a second watch, loop metric).

## R532 osiris stall escalation and SLA metrics export

- Stalled `osiris_*` tasks now resolve their SLA route by team, on-call,
  assignee or default and enqueue `osiris_stalled` through webhook/paging
  channels. Webhook quiet hours still suppress webhook jobs; paging bypasses
  them. A new UTC day sends one `osiris_stalled_reminder`; after
  `AGENT_ENV_OSIRIS_STALL_LEVEL2_MS` (default 60 min, clamp 1 s–30 d) one
  `osiris_stalled_level2` goes to the second-level target. History in
  `osiris-stall-alerts.json` is returned as `stallHistory` by
  `GET /api/observability/osiris` and rendered in Call health.
- `GET /api/observability/sla/queue/metrics?format=prometheus|json` returns
  Prometheus 0.0.4 or JSON queue metrics; `POST
  /api/observability/sla/queue/metrics/export` writes a signed Ed25519 file
  under `sla-metrics-exports/` and appends a hash-linked entry to
  `sla-metrics-audit-chain.json`.
- Tests: `trace-anomaly.test.ts` R532 and `console-views.test.ts` R532 cover
  quiet hours, daily reminder dedupe, level-2 timing, routings, signed export
  verification and chain linking; browser E2E checks stall history in six
  languages.

## R533 recommendation ranking, folding, filters and export

- Every recommendation now has `impact` (0–100, by kind and severity) and a
  contiguous 1-based `rank` after filters, sorted by impact desc, severity
  (high > medium > low), call count desc, then kind/subject/id. `summary.groups`
  aggregates visible recommendations by group with rank, total, severity
  counts, max impact, calls and per-kind counts.
- `never_used` is folded out of the default list into
  `summary.neverUsed = { count, groups }`; pass `expand=never_used` (or
  `kind=never_used`) to list the folded rows and receive sorted `tools`.
  `summary.byKind` still counts folded rows; paging and ranks apply to the
  visible list.
- Filters: `dataOnly=1` excludes `never_used` and zero-call
  `large_schema_low_usage` rows, keeping recommendations backed by real calls;
  `severity=high|medium|low` filters severity. Invalid values return 400
  (`INVALID_RECOMMENDATION_*`).
- `GET /api/observability/recommendations/export?format=csv|json` exports the
  full filtered list with the same ranking (CSV columns: rank, id, kind,
  severity, impact, subject_type, subject, group, calls, effect_status, reason,
  action). Call health uses the lazy `RecommendationPanel`, shows rank/impact,
  group summaries, the never_used counter/toggle, severity/dataOnly controls
  and CSV/JSON links; the `call-health` chunk stays within budget.
- Bug review R530–R532: SLA queue `processQueue` now persists prune-only
  changes (dead-letter expiry) even with no due jobs, and stale osiris stall
  state for tasks that are no longer stalled is pruned so a later regression
  starts a fresh alert/level-2 episode. Tests: `trace-anomaly.test.ts` and
  `console-views.test.ts` R533 blocks, plus `call-health-browser.mjs`.

## R534 streaming recommendation export and Call health group filter

- `GET /api/observability/recommendations/export` now supports
  `format=json|csv|ndjson` (default JSON). CSV and NDJSON stream page by page
  and have no fixed row cap; JSON returns the full list or a bounded slice.
- Paging: `page` (1-based strict digits) and `pageSize` (1–100, strict digits;
  `pageSize` alone implies `page=1`; R535 raises the limit to 1000 and adds
  cursor paging below). Invalid values return 400
  `INVALID_RECOMMENDATION_PAGE` or `INVALID_RECOMMENDATION_PAGE_SIZE`. The
  export keeps the same ranking (impact, severity, calls), filters and
  `dataOnly`/`severity`/`group` behavior. `never_used` stays folded unless
  `expand=never_used` (or `kind=never_used`) is requested.
- Counts: `X-Total-Count` and `X-Returned-Count` headers are set for every
  format, `X-Recommendation-Ranking` is `impact,severity,calls`, and `X-Page` /
  `X-Page-Size` are set for slices. NDJSON starts with a `{ kind: "meta" }` line
  containing `total`, `returned`, `page`, `pageSize`, `filters`, `ranking` and
  `generatedAt`, followed by one recommendation per line. JSON includes
  `export: { format, page, pageSize, total, returned, ranking }`.
- Validation: unknown `kind` values return 400 `INVALID_RECOMMENDATION_KIND`
  for both list and export. JSON `/api/observability/export` passes
  `expand=never_used` through only when requested.
- Call health group filter: each `summary.groups` row in the lazy
  `RecommendationPanel` is a button (`[data-rec-group]`); clicking it filters
  the list by `group` (clicking the active group or
  `[data-rec-group-clear]` clears it). The filter is carried to list and export
  links. A request sequence guard ignores stale responses after fast filter
  changes or unmount. The panel adds an NDJSON export link
  (`[data-rec-export="ndjson"]`).

## R535 cursor streaming, large pages and task retention

- Cursor: recommendation list and export responses return
  `paging.nextCursor` (also `X-Next-Cursor` on export responses). Pass
  `after=<cursor>` to continue strictly after the last returned row. The
  cursor is an opaque base64url JSON token (R536: `{ v: 2, asOf, filtersHash, key }`); `key` is the
  stable rank key `[impact, severityOrder, calls, kindOrder, subject, id]`.
  `asOf` freezes the snapshot time, so events recorded after the first page
  cannot shift ranks, duplicate rows or skip rows. `filters.after` and
  `paging.after` echo the cursor. Malformed tokens return 400
  `INVALID_RECOMMENDATION_CURSOR`; combining `after` with `page` returns 400
  `INVALID_RECOMMENDATION_PAGING`.
- Large pages: export `pageSize` accepts 1–1000. Pages above 100 are assembled
  from several 100-row builder chunks inside one response, and `after` +
  `pageSize` is accepted by JSON, CSV and NDJSON export. `pageSize=1001` still
  returns 400 `INVALID_RECOMMENDATION_PAGE_SIZE`.
- Cursor in CSV/NDJSON: both formats accept `after` and `pageSize`; CSV keeps
  the header on each page and sets `X-Next-Cursor`, NDJSON `meta` carries
  `after`, `nextCursor` and `returned`. Following `nextCursor` yields every
  remaining row exactly once.
- Ordering fix: severity ties rank high → medium → low and kind ties follow
  `KIND_ORDER` (was inverted in the first R535 cursor key comparator); covered
  by a direct `compareRecommendations` test.
- Group export: the Call health `group=` link already carries the selected
  group to CSV/JSON/NDJSON export from R534; R535 tests the cursor/group
  combination and NDJSON group links.
- Task retention: `observability-tasks.json` keeps at most 500 tasks and drops
  tasks older than 180 days (by `updatedAt`, falling back to `createdAt`).
  `pruneObservabilityTasks` keeps whole task objects, the store prunes on load
  and persist, and the new public `prune(nowMs)` persists
  `trimmedStart`/`trimmedAt` without bumping `version: 1`.


## R536 cursor context binding

- Cursor version 2: `{ v: 2, asOf, filtersHash, key }`. `filtersHash` is the
  SHA-256 of the normalized `windowMinutes`, `afterMinutes`, `name`, `group`,
  `kind`, `severity`, `dataOnly` and `expand` values. `recommendationFilterContext`
  in `tool-learning.ts` owns this normalization so the server and builder hash
  the same context.
- Mismatched context: passing `after` with any changed filter/window value
  (list, JSON/CSV/NDJSON export) returns 400
  `INVALID_RECOMMENDATION_CURSOR_CONTEXT`. The response carries a localized
  `message` in pl/en/de/es/fr/uk, and `RecommendationPanel` maps the error code
  to the same `learn.cursorContextError` key.
- Version errors: v1 and unknown `v` tokens return 400
  `INVALID_RECOMMENDATION_CURSOR`; a v2 token without a valid 64-hex
  `filtersHash` is also `INVALID_RECOMMENDATION_CURSOR`.
- Snapshot stability: every follow-up page keeps the first cursor's `asOf` in
  its `nextCursor`, including pages assembled above the 100-row builder limit.
  Changing filters or `windowMinutes` mid-stream is rejected instead of silently
  mixing snapshots.
- Limits: `pageSize` remains 1-1000 (400 `INVALID_RECOMMENDATION_PAGE_SIZE`);
  cursor context does not include `limit`/`offset`/`page`, so callers may change
  page size while following the same filtered cursor.


## R537 cursor v3 and page-size compatibility

- Cursor token: v3 `{ v: 3, asOf, filtersHash, limit, offset, key }`.
  `filtersHash` hashes normalized filters and effect window plus `limit` and
  `offset`. A follow-up request must keep the same filter, window and paging
  context.
- Page-size changes: changing `pageSize`/`limit`/`offset` on a v3 cursor returns
  400 `INVALID_RECOMMENDATION_CURSOR_CONTEXT` unless the caller passes
  `allowPageSizeChange=1` or `allowPageSizeChange=true`. The accepted request
  returns a new v3 cursor with the new `limit`/`offset` in its hash. Invalid
  values return 400 `INVALID_RECOMMENDATION_ALLOW_PAGE_SIZE_CHANGE`.
- v2 client compatibility: `{ v: 2, asOf, filtersHash, key }` tokens created
  before R537 (hash without `limit`/`offset`) are still accepted for matching
  filters/window; the next cursor is v3. A v2 token carrying a v3 hash is
  rejected as `INVALID_RECOMMENDATION_CURSOR_CONTEXT`. v1, unknown versions and
  v3 tokens with invalid paging are rejected.
- Ordering: `page` together with `after` returns 400
  `INVALID_RECOMMENDATION_PAGING` before cursor-context validation. `pageSize`
  remains 1-1000; the v3 cursor stores the effective limit (default 100 for
  exports, 25 for the list).
