# SEP-2243 Mcp-Method and Mcp-Name header logging and cross-check (R550, R551)

The modern Streamable HTTP transport sends `Mcp-Method` and `Mcp-Name` headers
alongside the JSON-RPC request body. R550 captures both headers at the `/mcp`
boundary without removing or changing the body fields:

- `server.ts` stores them on `McpRequestState` (`mcpMethodHeader`,
  `mcpNameHeader`).
- `runWithMcpRequestState` puts them into `requestStorage.headers`
  (`request-storage.ts`), available to the runtime and libraries.
- `currentMcpHeaderFields()` adds `mcpMethodHeader` and `mcpNameHeader` to:
  - every tool call trace `meta` (including session-budget, token-budget,
    rate-limit, loop-guard and agent-limit refusal traces);
  - `tools/list` trace `meta`;
  - every structured log line (`structured-log.ts`), beside the existing
    `method`/`tool` body fields, for example
    `"mcpMethodHeader":"tools/call","mcpNameHeader":"memory_list"`.

Metering limits keep the JSON-RPC body tool name as before and carry both
headers in the same rate-limit/token-budget trace and log record, so an
operator can compare the header values with the body method and tool name.
The `/api/traces` endpoint returns the fields in `event.meta`.

## R551 cross-check against the JSON-RPC body

Before metering or dispatch, `/mcp` compares a present `Mcp-Method` header
with `body.method` and a present `Mcp-Name` header with `params.name` (or
`params.uri` for `resources/read`):

- a mismatch answers HTTP 400 with JSON-RPC `-32020`,
  `data.code: HEADER_MISMATCH`, `data.mismatch.method` and
  `data.mismatch.name` carrying both header and body values, plus a readable
  message naming both values;
- the same two values are written to a warning log line
  `mcp header/body mismatch: Mcp-Method header=... body=... Mcp-Name header=...
  body=...`;
- matching headers proceed normally: metering, rate-limit and token-budget
  traces keep the JSON-RPC body tool name and the same header values in
  `meta.mcpMethodHeader` / `meta.mcpNameHeader`, so both sides agree;
- clients that send no headers (legacy 2025 clients) skip the check and keep
  working, including `initialize` and `tools/list`.

## R552 configurable mismatch mode

Default mode stays the R551 error: HTTP 400 with `-32020`, `HEADER_MISMATCH`
and both values. Set `MCP_HEADER_MISMATCH_MODE=log-only` (alias
`AGENT_ENV_MCP_HEADER_MISMATCH_MODE`; values `log-only`, `log` or `observe`) to
allow the request instead:

- the warning log still carries both original header and body values and adds
  `(log-only: allowed)`, for example
  `mcp header/body mismatch (log-only: allowed): Mcp-Method header=tools/list
  body=tools/call Mcp-Name header=wrong_tool_name body=memory_list`;
- after logging, the request headers used by downstream SDK validation and
  metering are set to the JSON-RPC body values, so the body tool runs and the
  trace/log metering agrees with the body;
- matching headers and headerless legacy clients behave exactly as before.

## R553 console settings panel and persisted mode

- `RuntimeSettingsStore` persists the operator choice in
  `$AGENT_ENV_HOME/runtime-settings.json` (atomic write, default `error`).
  Resolution order at request time: explicit env override
  (`MCP_HEADER_MISMATCH_MODE` / `AGENT_ENV_MCP_HEADER_MISMATCH_MODE`) wins over
  the stored setting, which wins over the config default `error`.
- `GET /api/mcp/headers/config` (admin) returns `{ mode, effectiveMode,
  envOverride, allowedModes, updatedAt, updatedBy }`.
  `PUT /api/mcp/headers/config` (admin + operator) accepts only
  `{ mode: "error" | "log-only" }`; any other value answers HTTP 400 with
  `{ error: "invalid-header-mismatch-mode", message: "mode must be \"error\" or
  \"log-only\"." }`. Every successful change writes a config-audit row
  `category: flag`, `target: mcp-headers.mode`, with `before.mode` and
  `after.mode`.
- `HeaderMismatchSettingsPanel.tsx` is a lazy panel in the Approvals and
  policies view showing the stored mode, effective mode, environment override
  notice, last change and error/saved feedback. It uses the two existing
  header config routes above.

## R601 fail-closed missing headers, cache keys and -32020 panel count

R601 extends the R551/R552 cross-check on modern 2026-07-28 requests:

- **Bad or missing header fails closed**: a present mismatch still answers HTTP
  400 with JSON-RPC `-32020`, `data.code: HEADER_MISMATCH`, both values in the
  readable message and `data.mismatch`; a missing required `Mcp-Method` (all
  modern requests with a body method) or `Mcp-Name` on the SEP-2243 standard
  header table (`tools/call`, `prompts/get`, `resources/read`, `tasks/get`,
  `tasks/update`, `tasks/cancel`, `events/poll`, `events/stream`,
  `events/subscribe`, `events/unsubscribe`) answers the same HTTP 400 /
  `-32020` / `HEADER_MISMATCH` with the missing header in the message,
  `data.missing: { method, name }` and `protocolVersion: "2026-07-28"`.
  `Mcp-Name` is not required for off-table methods such as `tools/list` or
  extension methods such as `skills/get`; a present but wrong `Mcp-Name` is
  still rejected. The warning log
  line adds `(missing required Mcp-Method)` or `(missing required Mcp-Name)`
  and keeps both header and body values. Legacy 2025 clients that omit both
  headers keep working through body-fallback.
- **Log-only mode**: a missing modern header is logged and synthesized from
  the body before downstream SDK validation, and counted as `logOnlyAllowed`,
  so the call still runs. Default error mode counts the rejected request in
  `rejected` and in method/name mismatch counters on the compatibility metrics.
- **Cache keys**: the runtime gateway cache key now carries the resolved
  language/requested `acceptLanguage` preference and both `Mcp-Method` and
  `Mcp-Name` header values (including the original header attribution in
  log-only mode), so a shared cache entry is never reused across languages or
  different `Mcp-Name` identities.
- **Overview and panel**: `GET /api/metering/headers/overview` returns the
  real `-32020` rejection count in `policy.rejected` and
  `summary.mismatch.rejected`; `HeaderMeteringPanel` shows `-32020 ·
  Rejected: N` beside the R590 mismatch/missing badges
  (`data-header-metering-rejected32020`) and in the policy line
  (`data-policy-rejected`), with the existing six-language `r590.metering.rejected`
  label (9,193 keys unchanged).

Tests: `tests/mcp-headers.test.ts` (R550),
`tests/r551-header-crosscheck.test.ts` (mismatch errors and logs with both
values, matching metering, headerless legacy client),
`tests/r552-header-log-only.test.ts` (default error, log-only passes with
warning carrying both values), `tests/r553-headers-panel.test.ts` (default
400, validation error, persisted log-only runtime switch, audit rows and real
Chromium panel switch when available) and
`tests/r601-sep-2792-mismatch-cache.test.ts` (bad/missing headers fail closed,
real overview/panel `-32020` count and shared-cache language/header isolation).
Proof: `console/docs/proof/r550-audit.md`, `console/docs/proof/r551-audit.md`,
`console/docs/proof/r552-audit.md`, `console/docs/proof/r553-audit.md` and
`console/docs/proof/R601-sep-2792-mismatch-cache.md`.

## R554 compatibility metrics and log-only window expiry

`GET /api/mcp/headers/metrics` (traces:read + admin) returns counters from MCP request handling: `requests`, `withHeaders`, `headerless`, `mismatches`, `methodMismatches`, `nameMismatches`, `logOnlyAllowed`, `rejected`, `mismatchRatePct`, `headerlessRatePct`, and up to 50 `clients` rows (client name from `params._meta["io.modelcontextprotocol/clientInfo"].name`, user agent or caller; fields requests/withHeaders/headerless/mismatches/logOnlyAllowed/rejected/lastSeenAt/lastMismatchAt). The console header panel shows the summary and client table (`data-header-metrics`).

`PUT /api/mcp/headers/config` accepts `{ mode?, logOnlyUntil? }`. `logOnlyUntil` must be a valid future ISO timestamp and requires `log-only` mode; bad or past values return 400 `invalid-log-only-until`, and the error message states the rule. The env alias `AGENT_ENV_MCP_HEADER_MISMATCH_LOG_ONLY_UNTIL` (or `MCP_HEADER_MISMATCH_LOG_ONLY_UNTIL`) overrides the stored deadline; an invalid env timestamp returns 400 `invalid-log-only-until` from the config route and fails safe to error for MCP calls. After the window expires, `GET /api/mcp/headers/config` and MCP handling return the effective mode to `error`, persist the stored mode as `error`, write one config audit row category `flag`, action `auto_expire`, actor `system:header-mismatch-window`, target `mcp-headers.mode` with before `{ mode: 'log-only', logOnlyUntil }` and after `{ mode: 'error', logOnlyUntil: null }`, and reject mismatches again with HTTP 400 `HEADER_MISMATCH`. The expiry audit is not repeated.

## R555 per-method metrics, trend, alert threshold and log-only suggestion

`GET /api/mcp/headers/metrics` adds `alertThresholdPct`, `alert` (`{ active, thresholdPct, mismatchRatePct, mismatches, requests, reason }`), `suggestion`, `byMethod`, `byTool` and `trend` (per-minute buckets `{ bucketStart, requests, mismatches }`, capped in memory). `byMethod` groups by JSON-RPC body method (for example `tools/list`, `tools/call`); `byTool` groups by body `params.name`/`params.uri` when present. Each row has requests, withHeaders, headerless, mismatches, methodMismatches, nameMismatches, logOnlyAllowed, rejected, mismatchRatePct, lastSeenAt and lastMismatchAt.

`PUT /api/mcp/headers/config` accepts `alertThresholdPct` (number 0–100, default 5) alone or with mode/logOnlyUntil. Invalid values return 400 `invalid-header-alert-threshold`; a valid change writes config audit `flag/update` target `mcp-headers.alert-threshold` with before/after threshold. The alert is active only when there is at least one real mismatch and `mismatches / requests * 100 >= alertThresholdPct`. `suggestion` is `null` when there are no real mismatches or the rate is below the threshold; otherwise it contains `{ switchToLogOnly, recommendedMode: 'log-only', reason, thresholdPct, mismatchRatePct, mismatches, requests, affectedMethods }`. A suggestion never changes the mode automatically; in `log-only` mode `switchToLogOnly` is false. The console header panel shows the threshold form (`data-header-alert-threshold`), alert state, suggestion, per-method table and trend buckets.

## R556 new-client mismatch alerts, histogram and compliance CSV

When a client reports its first header/body mismatch, the server records one `clientAlerts` entry (`{ at, client, method, tool, message }`), adds the client to `alertedClients`, and writes one warning log line `mcp header mismatch: new client alert client=<name> ...`. Repeated mismatches from the same client do not add another alert or log line. The JSON metrics response includes `clientAlerts` and `alertedClients`.

The console header panel renders the per-minute trend buckets as an SVG histogram (`data-header-trend-histogram`) with one bar per bucket carrying `data-histogram-bar`, `data-requests` and `data-mismatches`; the bar count and values match the API `trend` array (last 12 buckets).

`GET /api/mcp/headers/metrics?format=csv&mode=compliance` (alias `mode=compliance` without `format`) exports compatibility metrics as CSV (RFC 4180, formula protection) with columns `scope,key,requests,with_headers,headerless,mismatches,method_mismatches,name_mismatches,log_only_allowed,rejected,mismatch_rate_pct,alert_threshold_pct,alert_active,suggestion,last_seen_at,last_mismatch_at` and rows `summary/all`, `method/*`, `tool/*`, `client/*`. Any other `mode` with `format=csv` returns 400 `invalid-header-metrics-mode`. The panel has an `Export compliance CSV` button (`data-header-export-csv`).


## R557 new-client threshold, histogram range and per-method CSV

`newClientDiscrepancyThreshold` (integer `1..1000`, default `3`) is stored in runtime settings, exposed by `GET /api/mcp/headers/config` and metrics, and accepted by `PUT /api/mcp/headers/config` (`400 invalid-new-client-discrepancy-threshold`); changes write config audit category `flag`, action `update`, target `mcp-headers.new-client-discrepancy-threshold`. A new client alert is recorded once per client only when its mismatch count reaches the threshold; alert entries include `mismatches` and `threshold`, and the configured value is included in the metrics snapshot and structured log line.

`GET /api/mcp/headers/metrics?trendMinutes=<1..1440>` selects the histogram range (default 60); the snapshot returns `trendRangeMinutes` and `trend` buckets within the selected window; invalid values return 400 `invalid-header-trend-minutes`. The panel has a range select (`data-header-histogram-range`, options 15/60/240 minutes) that refetches metrics with the selected `trendMinutes`.

`GET /api/mcp/headers/metrics?format=csv&mode=methods` (alias `mode=methods`) exports per-method rows with columns `method,requests,with_headers,headerless,mismatches,method_mismatches,name_mismatches,log_only_allowed,rejected,mismatch_rate_pct,last_seen_at,last_mismatch_at`, RFC 4180 quoting, formula protection, content type `text/csv` and filename `mcp-header-methods-YYYY-MM-DD.csv`. The panel adds `New-client mismatch threshold` input/save and an `Export methods CSV` button (`data-header-export-methods-csv`).


## R558 per-method CSV time filter

`GET /api/mcp/headers/metrics?format=csv&mode=methods` accepts `from`/`to` (aliases `since`/`until`, ISO timestamp or epoch milliseconds). Per-minute method buckets aggregate the methods inside the range (a minute bucket is included when any part of that minute overlaps the range), returning the same columns with RFC 4180 quoting and formula protection. Invalid bounds or `from` after `to` return 400 `invalid-header-metrics-time-filter`; a range without requests returns the header line only. The header panel adds `Methods from`/`Methods to` datetime inputs (`data-header-methods-from`, `data-header-methods-to`) that set the `from`/`to` parameters on the methods CSV download.


## R560 per-method trend sparkline and CSV trend column

Header compatibility metrics now build per-method per-minute buckets into a `trend` array on every `byMethod` row (`{ bucketStart, requests, mismatches }`, limited to the selected `trendMinutes` range). The methods CSV (`format=csv&mode=methods`) appends a `trend` column with the JSON array of those buckets, RFC 4180 quoted and formula-protected like other cells; time-filtered methods CSV builds the trend from the buckets inside the selected range. The header panel adds a `Trend` column in the method table with a small SVG sparkline per method (`data-method-trend="<method>"`, bars `data-method-trend-bucket`, `data-requests`, `data-mismatches`, danger fill when the bucket has mismatches).


## R561 trend rows CSV and per-method alert thresholds

`GET /api/mcp/headers/metrics?format=csv&mode=methods` accepts `trendFormat=column` (default, JSON `trend` column) or `trendFormat=rows`. The `rows` variant replaces the JSON `trend` column with `bucket_start`, `trend_requests` and `trend_mismatches`; every method/bucket is its own row with the method statistics repeated on each row (methods without buckets get one row with an empty `bucket_start` and zero counts). Cells use the same RFC 4180 quoting and formula protection (`'` prefix for leading `= + - @ tab CR`); invalid `trendFormat` returns 400 `invalid-header-trend-format`. Time filters (`from`/`to`) build rows from the buckets inside the selected range.

Per-method alert thresholds: `PUT /api/mcp/headers/config` accepts `methodAlertThresholds`, an object mapping MCP method names to percentages `0..100` or `null` (removes the override), persisted in runtime settings and audited at target `mcp-headers.method-alert-threshold`. `GET /api/mcp/headers/config` returns `methodAlertThresholds`; metrics JSON returns it too, each `byMethod` row carries its effective `alertThresholdPct`, and `alert.methodAlerts` lists methods whose own mismatch rate reached their threshold (with `override`), even when the global rate is below the global threshold. `alert.active` and the log-only suggestion include these method alerts; removing the override falls back to the global threshold. The header panel adds a per-method threshold block (`data-header-method-thresholds`, inputs `data-header-method-threshold="<method>"`, save buttons `data-header-method-threshold-save="<method>"`).


## R562 compliance trend rows, threshold clear and max mismatch counter

`GET /api/mcp/headers/metrics?format=csv&trendFormat=rows` (compliance export, with or without `mode=compliance`) appends `bucket_start`, `trend_requests` and `trend_mismatches` to the compliance header and adds `scope=trend` rows for every method time bucket (method in `key`, bucket requests/mismatches also in `requests`/`mismatches`, rate computed). `from`/`to` filter the trend buckets by minute range; rows without buckets keep empty bucket columns. The default compliance CSV is unchanged.

The header panel adds a `Clear` button for each per-method rate threshold (`data-header-method-threshold-clear="<method>"`) and an optional max mismatch count limit per method (`data-header-method-max-mismatches`, save/clear buttons). `PUT /api/mcp/headers/config` accepts `methodMaxMismatchThresholds` mapping method names to integers `1..10000` or `null` (removes), persisted in runtime settings, audited at `mcp-headers.method-max-mismatch-threshold`, and returned by `GET` and metrics JSON (`methodMaxMismatchThresholds`, `byMethod[].alertMaxMismatches`, `alert.methodAlerts[].maxMismatches`). A method with a count override alerts when its mismatches reach the limit, even below the global rate threshold; invalid values return 400 `invalid-method-max-mismatch-threshold`.


## R563 compliance trend rows for tools and clients

With `trendFormat=rows`, compliance CSV now emits `scope=trend_tool` rows (each bucket per `key` = tool name) and `scope=trend_client` rows (each bucket per `key` = client name) next to the existing `scope=trend` method rows. Metrics JSON adds `byTool[].trend` and `clients[].trend` buckets; per-minute tool/client bucket maps are bounded like method buckets (20,000 keys, oldest 5,000 dropped). `from`/`to` filter all three trend scopes by minute range.


## R564 tool and client compliance time totals

With `trendFormat=rows`, the compliance CSV also emits `scope=trend_tool_total` and `scope=trend_client_total` rows: for each tool/client that has time buckets in the selected range (`from`/`to` or `trendMinutes`), `key` is the tool/client, `requests`/`trend_requests` are the sum of bucket requests, `mismatches`/`trend_mismatches` are the sum of bucket mismatches, `mismatch_rate_pct` is computed from those totals and `bucket_start` is empty. Bucket rows (`trend_tool`/`trend_client`/`trend`) remain alongside the totals; a future time range returns no trend or total rows.

## R565 method compliance time totals

With `trendFormat=rows`, the compliance CSV also emits `scope=trend_method_total` rows for every method that has time buckets in the selected range. `key` is the method (`tools/call`, `tools/list`, ...), `requests`/`trend_requests` are the sum of the method's bucket requests, `mismatches`/`trend_mismatches` are the sum of bucket mismatches, `mismatch_rate_pct` is computed from those totals and `bucket_start` is empty. Method bucket rows (`scope=trend`) and tool/client totals remain unchanged; `from`/`to` apply to method totals like the other trend scopes.
