# Data-driven tool recommendations, feedback reports and export (R520)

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
  window of the same length where a rule needs a baseline.
- **Filters:** `name` (tool or group substring, case-insensitive), `group`,
  `kind`, paging `limit` 1–100 (default 25) and `offset`.
- **Response:** `format: "mcp-aio-tool-recommendations-v1"`, `window`,
  `filters`, `paging`, `summary` (`total`, `high`, `medium`, `low`, `byKind`),
  `recommendations`, and `feedback` (sources and quality of the caller's
  feedback). Each recommendation has `id`, `kind`, `severity`, `subjectType`
  (`tool` or `group`), `subject`, `group`, `reason`, `numbers`, `action`.

### What each recommendation counts

| Kind | Condition | Numbers | Step |
| --- | --- | --- | --- |
| `high_error_rate` | Existing `trace-anomaly` `error_rate_surge` alert for the tool: >= 5 errors and >= 40% error rate in the window. Severity follows the alert (high at >= 75% or >= 15 errors). | `calls`, `errors`, `errorRate`, `windowMinutes` | Replay the failing inputs with `tool_describe` and check the last schema or credential change. |
| `p95_regression` | Existing `trace-anomaly` `latency_regression` alert: recent P95 >= 2.5x baseline P95, >= 500 ms recent P95, >= 5 samples on both sides. Severity follows the alert (high at >= 5x). | `recentP95Ms`, `baselineP95Ms`, `ratio`, `recentSamples`, `baselineSamples`, `windowMinutes` | Compare the slowest calls with the previous window and check the dependency or payload size. |
| `large_schema_low_usage` | `inputSchema` JSON size >= 2048 bytes and <= 2 calls in the window. The committed `tools/list` snapshot has a median of ~493 bytes and a small tail at or above 2048 bytes (maximum 4616 bytes). Severity medium at >= 4096 bytes, else low. | `schemaBytes`, `schemaKiB`, `calls`, `windowMinutes` | Move callers to the `gateway` or `coding` profile so the schema is loaded on demand. |
| `never_used` | A tool in the committed snapshot has zero calls in every retained trace event visible to the caller (all timestamps, not only the window). | `callsAllTime` (0), `toolEvents`, `schemaBytes`, `windowMinutes` | Hide it from the active profile with `excludedTools` until a task needs it. |
| `validation_error_group` | >= 3 validation failures in the window across the tools of one group. A validation failure is an error event whose error text or `meta.failureKind` matches invalid arguments, validation, missing/required/unknown field, wrong type or JSON-RPC `-32602`. Severity medium at >= 5, else low. | `validationErrors`, `totalErrors`, `calls`, `toolsAffected`, `topTool`, `windowMinutes` | Add one valid argument example for the group and check the field names callers send. |
| `feedback_error_pattern` (R521) | The same validation error text (after redaction and whitespace normalisation) for one tool occurs >= 3 times in external feedback reports inside the window. Severity medium at >= 3, high at >= 10. | `count`, `errors`, `sources`, `sourceNames`, `message`, `windowMinutes` | Add one valid argument example for the tool and check the field names callers send; the message comes from the listed feedback sources. |

Existing thresholds are unchanged: error surge 40% / 5 errors, P95 regression
2.5x / 500 ms / 5 samples, call-rate spike rules, 675 ms and 5% gates, page
budgets and suite count. The schema-size, low-usage and validation-count
values are new local rules documented here and covered by tests.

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
  `filters`, `facets`, `sort`, `paging`, `summary`, `alerts`, `tools`) and
  `feedback`. Without `feedback=1`, `feedback` is the R520 source summary;
  with `feedback=1` it also includes `window`, `topErrorTools`,
  `topErrorMessages` and `feedbackOnlyErrorTools` (R521).
- **CSV:** `text/csv; charset=utf-8` with a header row and one row per tool:
  `tool, group, calls, errors, error_rate, p50_ms, p95_ms, p99_ms,
  avg_payload_bytes, max_payload_bytes, last_call_at, previous_calls,
  calls_delta_pct, error_rate_delta_pts, p95_delta_pct,
  avg_payload_delta_pct, alert_count, alert_kinds`. Values with a comma, quote
  or newline are quoted and quotes doubled. With `feedback=1` (R521) the CSV
  appends four sections after the tool rows: `[feedback_sources]`,
  `[feedback_top_error_tools]`, `[feedback_top_error_messages]` and
  `[feedback_only_error_tools]`; without `feedback=1` the CSV is unchanged.
- **R521 query parameter:** `feedback=1` (or `feedback=true`) adds the feedback
  aggregates to JSON and CSV.

## Console panel

`console/src/views/CallHealthView.tsx` adds a **Data-driven recommendations**
section next to the R519 audit: kind filter (including
`feedback_error_pattern`, R521), summary, compact table with severity, kind,
subject, localized reason/action and paging, plus a **Feedback sources** table
with source, quality, reports, calls, success rate, tools, the worst tools by
error count (R521) and last report. All strings are in
`console/scripts/i18n-base.json` (PL/EN) and
the `i18n-{de,es,fr,uk}` partials; the palette uses the existing Retro
terminal classes and no new dependency.

## Tests

Existing suites only:

- `console/tests/trace-anomaly.test.ts`: recommendation kinds, numbers,
  filters, paging; feedback validation (invalid fields, 501 calls, >256 KiB),
  redaction, feedback summary quality; CSV header, escaping shape and row;
  R521 empty/filtered/paged report list, feedback insights, redacted grouped
  messages, feedback-only error tools, `feedback_error_pattern` and CSV
  feedback sections.
- `console/tests/console-views.test.ts`: real console server; recommendations
  for operator and owner isolation for tokens A/B; POST feedback 401/403/400/
  413/201; feedback source isolation in `/api/observability/feedback` and in
  the read model; export JSON/CSV filters, 401/403/400 and owner scope; R521
  empty list, report filters, owner isolation, feedback insights in `/tools`,
  `feedback_error_pattern` isolation and `feedback=1` JSON/CSV export.
