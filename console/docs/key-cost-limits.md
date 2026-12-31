# Per-key cost limits with hard cutoff (R550)

Per-token period budgets (`TokenBudgetStore`, `tokens.json -> budget`) now cover
three dimensions on each key:

- **calls** (`limitCalls`, new in R550);
- **tokens** (`limitTokens`);
- **cost in USD** (`limitUsd`, using the configured or shipped model rates).

Any one limit is enough. `warningPct` defaults to **80**. New budgets default
to `mode: "enforce"`: at 100% the key is cut off hard. `mode: "log-only"`
observes without blocking (new in R551), and `mode: "report"` stays available
for legacy observation-only budgets.

## Warning and hard cutoff

`buildTokenBudgetSnapshot` computes `usedCallsPct`, `remainingCalls`,
`limitCalls`, `usedPct = max(tokens%, USD%, calls%)` and `state`:

- `ok` below the warning threshold;
- `warning` at or above `warningPct` (80%);
- `stop` at 100%; `exceededBy` is `tokens`, `usd` or `calls`.

The preflight in `runtime.ts` refuses the call before it runs when the key is
in `enforce` mode and any limit is reached:

- HTTP status 429 with `Retry-After` on `/mcp`;
- tool error code `TOKEN_BUDGET_EXCEEDED` with a clear message naming used and
  limit values for calls, tokens and USD, and saying the tool was not run
  because of the hard cutoff at 100%;
- `_meta.tokenBudget` on the refusal and on normal calls (`state`, `calls`,
  `limitCalls`, `remainingCalls`, `usedCallsPct`, `exceededBy`, `blocked`);
- a structured log line `tools/call token budget: ... exceededBy=... calls=...`
  with the SEP-2243 headers when present;
- a trace error event with the `tokenBudget` meta and `budgetStop: true`.

## State in the console and observability

- Costs view (`console/src/views/CostsView.tsx`) shows a calls box and a calls
  progress bar next to tokens and USD, with the warning/stop state.
- `GET /api/observability/tools` returns `keyCostLimits` (admin callers get the
  full configured rows and a `summary` with `ok`, `warning`, `stopped`,
  `hardCutoff`; non-admin callers get `restricted: true` and empty items).
  Each row carries `state`, `warning`, `hardCutoff`, `budget` and `snapshot`.

## R551 budget editor and scoped limits

- `console/src/components/TokenBudgetEditor.tsx` is a lazy component in the
  Costs view. It edits one key at a time through the existing
  `PUT /api/token-budgets/:tokenId` and `DELETE /api/tokens/:id/budget` routes:
  calls, tokens, USD, period, warning threshold, `enforce`/`log-only` mode and
  per-group or per-model limit rows.
- `groupLimits` maps a tool group name to `{ limitCalls?, limitTokens?,
  limitUsd?, warningPct?, mode? }`; a group row needs at least one limit.
- `modelLimits` maps a model id (from `arguments.model`, `modelId`,
  `targetModel`, `modelName` or `providerModel`, including `options`/`config`/
  `params` nesting) to an override. Blank model fields inherit the tool group
  budget when that group has a limit, otherwise the key budget.
- Server validation returns a readable 400 error, for example
  `Token budget group "memory" must set limitTokens, limitUsd or limitCalls.`
  Every change still goes through `recordConfigAudit` with before/after values.
- Scoped counters are stored beside the key counter as `${tokenId}::group:<name>`
  or `${tokenId}::model:<name>`; `clear` removes the key and its scoped
  counters. Refusals name the scope, for example `Token day budget for group
  "memory" exceeded...`, and carry `scopeType`/`scopeName` in `_meta.tokenBudget`,
  the trace and the structured log line.

## API

- `PUT /api/token-budgets/:tokenId` (or `PUT /api/tokens/:id/budget`) accepts
  `{ period, limitCalls?, limitTokens?, limitUsd?, warningPct?, mode?,
  groupLimits?, modelLimits? }`.
- `DELETE /api/tokens/:id/budget` clears the budget and counters.
- `GET /api/token-budgets` returns the rows and default mode/warning.

Every create, update and delete is written to the configuration audit trail.
## R552 per-tool limits and live scoped preview

- `toolLimits` maps a tool name to an override `{ enabled?, limitCalls?,
  limitTokens?, limitUsd?, warningPct?, mode? }`. A tool with no own limit
  inherits the group budget (when present) or the key budget; `enabled: false`
  turns that tool entry off without deleting its values, and each tool row has
  an individual toggle in the editor.
- Active scoped counters use `${tokenId}::group:<name>`, `${tokenId}::model:<name>`
  and `${tokenId}::tool:<name>`. A refused tool-scope call names
  `tool "<name>"` and carries `scopeType: "tool"` / `scopeName` in
  `_meta.tokenBudget`, trace meta and the structured log.
- `GET /api/token-budgets` returns `scopedSnapshots` beside each row: one
  `{ scopeType, scopeName, scopeKey, enabled, config, snapshot }` entry per
  active group, model or tool limit. The snapshot carries live calls, tokens,
  USD, used/limit values, percent and `state` (`ok`/`warning`/`stop`); disabled
  tool entries are omitted.
- The Costs view editor shows each scope row's live counters, percent and status
  next to the limit inputs, plus the tool enable checkbox. UI proof uses a real
  Chromium browser (`tests/r552-budget-preview.test.ts`) when Chromium and the
  built client are present; otherwise it falls back to `renderToStaticMarkup`
  plus the API test and prints the explicit fallback reason.

## R553 scope usage history, sparkline and scope alerts

- Scope counters (group, model, tool, and the base key counter) keep a bounded
  sample series (`samples: [{ at, calls, tokens, usd }]`, max 120 points) inside
  the existing `token-budget-state.json` counters. A sample is appended on
  charge when at least `AGENT_ENV_TOKEN_BUDGET_SAMPLE_INTERVAL_MS` (default
  60000 ms, min 1000 ms) passed since the last sample; a new period resets the
  series.
- No new route: `GET /api/token-budgets` adds `samples` to each row and to each
  active `scopedSnapshots` entry. `ScopeUsageSparkline.tsx` renders a small
  pure-SVG bar series beside the live counters in the Costs view editor with
  `data-usage-sparkline`, `data-sample-count` and metric/percent summary.
- Scope threshold alert: when a group, model or tool crosses `warningPct` or
  100% in enforce mode, the counter's per-window `alertedWarning` /
  `alertedExceeded` flags guarantee one alert per threshold per period. The
  structured log line is
  `tools/call token budget scope alert: threshold=warning scope=group:memory
  token=... pct=50 thresholdPct=50 limit=4 limitKind=calls exceededBy=warning
  state=warning` (same fields for exceeded/preflight claim), so below-threshold
  usage and repeated charges do not flood the log.

## R581 default policy for new keys (hard cutoff, owner disable/opt-out)

New keys receive a default budget policy unless they opt out. The built-in policy (used when no policy file exists) is a day window with `limitCalls: 1000`, `limitTokens: 1_000_000`, `limitUsd: 10`, `warningPct: 80`, `mode: "enforce"` (hard cutoff). It protects a newly minted key from a runaway loop or leaked key until an operator sets a tighter budget.

- **Operator policy:** `GET /api/token-budgets/defaults` returns `{ policy, source, enabled, builtin }` where `source` is `builtin`, `configured` or `disabled`. `PUT /api/token-budgets/defaults` accepts `{ policy: { period, limitCalls?, limitTokens?, limitUsd?, warningPct?, mode? } }` (also `defaultPolicy`, `budget` or a direct budget object); `{ enabled: false }` or `{ policy: null }` disables the policy for future keys. `DELETE /api/token-budgets/defaults` restores the built-in policy. Every change is written to the config audit trail (`limit` category, target `token-budgets.defaults`). Invalid policies (for example no limit) return HTTP 400 with the parser error.
- **Per-key opt-out:** `POST /api/tokens` with `budget: null` or `useDefaultBudget: false` creates an unbudgeted key. An explicit budget in the same request always wins over the default policy. The token create audit row includes the applied `budget` and the create response returns it beside `record`/`token`.
- **Existing keys unchanged:** the policy is a create-time template stored in `token-budget-policy.json` beside `tokens.json`. Changing or disabling it never rewrites existing token records; existing budgets and counters stay as they were. Existing unbudgeted keys before this feature stay unbudgeted.
- **Metering and console:** a key created with the policy has a normal `budget` record, so the existing preflight hard cutoff (`429`, `Retry-After`, `TOKEN_BUDGET_EXCEEDED`, `_meta.tokenBudget`, logs/traces) applies unchanged. `GET /api/token-budgets` and `GET /api/observability/tools` (`keyCostLimits`) include `defaultPolicy`, `defaultPolicySource` and `defaultPolicyEnabled`. The Costs budget editor shows a `Default key budget` panel (`data-default-budget-policy`) with period, calls, tokens, USD, warning and mode fields, Save and Disable controls; it stays visible even when there are no keys yet.

Tests: `tests/r581-default-budget-policy.test.ts` covers built-in/custom policy, below-limit calls, hard cutoff on the third call, per-key opt-out, global disable, existing keys unchanged, metering API/meta and the console panel. Proof: `console/docs/proof/R581-audit.md`.

Tests: `tests/key-cost-limits.test.ts`, `tests/token-budget.test.ts`,
`tests/r551-budget-editor.test.ts` (validation, log-only, group enforcement,
model inheritance, config audit), `tests/r552-budget-preview.test.ts`
(per-tool limits, disabled tool limit, live scoped snapshots, browser UI proof
or explicit renderToStaticMarkup fallback) and
`tests/r553-budget-history-alerts.test.ts` (sample series, sparkline markup,
one alert at 50% and no alert below/after). Proof:
`console/docs/proof/r550-audit.md`, `console/docs/proof/r551-audit.md`,
`console/docs/proof/r552-audit.md` and `console/docs/proof/r553-audit.md`.

## R554 budget history CSV and two-period comparison

`GET /api/token-budgets?format=csv&scopeType=key|group|model|tool&scopeName=<name>&from=<iso|ms>&to=<iso|ms>` exports sampled history rows (`token_id, token_label, scope_type, scope_name, period_start, at, calls, tokens, usd, delta_calls, delta_tokens, delta_usd`). Cells use RFC 4180 quoting; values starting with `=`, `+`, `-`, `@`, tab or CR get a leading apostrophe (formula protection). An empty range returns the header line only. Invalid `scopeType` returns 400 `invalid-budget-history-scope`; invalid `from`/`to` returns 400 `invalid-budget-history-time-filter`. The Costs budget editor renders `ScopeUsageComparison` (`data-budget-comparison`) with period A and period B inputs and two SVG series (`data-comparison-series="A"`/`"B"`) plus sums of delta calls, tokens and USD.

## R555 exhaustion forecast, A/B comparison CSV and trend alert

`GET /api/token-budgets` rows and scoped snapshots include `historyForecast`: linear rate from samples of the latest period, `status` `ok` / `warning` / `critical` / `insufficient-data`, `ratePerHour`, `etaAt`, `etaMs`, limiting `limitKind` and `limit`, projected values and `projectedPct`. Fewer than two samples (or no time span) returns `sufficientData: false` with a readable `reason` (`no-samples`, `need-two-samples`, `zero-span`) and message. `computeBudgetHistoryForecast` lives in `agent-env-mcp-server/src/lib/budget-forecast.ts` and has no new dependencies.

`GET /api/token-budgets?format=csv&mode=comparison` (alias `compare=1`) takes `aFrom`, `aTo`, `bFrom`, `bTo` plus optional `scopeType`/`scopeName` and returns columns `token_id, token_label, scope_type, scope_name, period, from, to, calls, tokens, usd, delta_calls, delta_tokens, delta_usd` with period `A` and `B` rows summed from sample deltas, RFC 4180 quoting and formula protection. Missing, invalid or reversed bounds return 400 `invalid-budget-comparison-period`. The Costs comparison panel has an `Export A/B CSV` button.

When charging a budget call, a warning/critical forecast sets a per-window marker and writes one structured log line `token budget trend alert: scope=<...> status=<...> limitKind=<...> projectedPct=<...> etaAt=<...> windowEnd=<...> ratePerHourCalls=<...>` per window; the charge result includes `trendAlert` once. The Costs budget editor shows the forecast status (`ok` / `warning` / `critical` / insufficient samples), projected percent, rate and ETA.

## R556 per-scope forecast threshold, forecast alerts and forecast CSV

Budgets and group/model/tool overrides accept `forecastThresholdPct` (0–100, default 80). Invalid values return 400 `invalid-budget-forecast-threshold`; models and tools inherit the threshold when they do not set it. The threshold feeds `historyForecast.warningPct`, so `warning`/`critical` status reflects the configured threshold. Each scope counter (`key`, `group`, `model`, `tool`) has its own once-per-window trend alert marker; crossing the threshold writes one `token budget trend alert: scope=<...>` log line per scope per window. The Costs budget editor has a threshold input (`data-budget-forecast-threshold`, and `data-scope-forecast-threshold` per scope) and a single `ScopeForecastTrend` view (`data-scope-forecast-trend`) showing group, model and tool scopes together with status and projected percent against the threshold.

`GET /api/token-budgets?format=csv&mode=forecast` (optional `scopeType`/`scopeName` filters) exports forecast and alert state with columns `token_id, token_label, scope_type, scope_name, forecast_threshold_pct, forecast_status, sufficient_data, limit_kind, limit, current_calls, current_tokens, current_usd, projected_calls, projected_tokens, projected_usd, projected_pct, eta_at, window_end, rate_calls_per_hour, rate_tokens_per_hour, rate_usd_per_hour, trend_alert`. It uses RFC 4180 quoting and formula protection; `trend_alert` is `yes` when a sufficient forecast is `warning` or `critical`. Invalid `scopeType` returns 400 `invalid-budget-history-scope`.


## R557 forecast chart, operator alerts and forecast history CSV

`ScopeForecastTrend` renders, per scope with history, an SVG forecast chart (`data-forecast-chart`) with the history series (`data-forecast-series-history`), the projected series (`data-forecast-series-projection`), a dashed limit line (`data-forecast-limit-line`) and a dashed threshold line at `limit x forecastThresholdPct / 100` (`data-forecast-threshold-line`). When the charge result carries a once-per-window trend alert, `applyBudgetChargeAlerts` records one `budget.forecast_trend` event in the event store with the scope, status, projected percentage, threshold, limit kind, rate and window; `/api/operator-alerts` exposes it beside other operator events and filters by event name.

`GET /api/token-budgets?format=csv&mode=forecast-history` (optional `scopeType`/`scopeName` filters) exports one row per sampled history point with columns `token_id, token_label, scope_type, scope_name, period_start, at, calls, tokens, usd, delta_calls, delta_tokens, delta_usd, forecast_threshold_pct, forecast_status, sufficient_data, limit_kind, limit, projected_calls, projected_tokens, projected_usd, projected_pct, eta_at, window_end, rate_calls_per_hour, rate_tokens_per_hour, rate_usd_per_hour, trend_alert`. Every row recomputes the forecast at that sample time; RFC 4180 quoting and formula protection apply (leading apostrophe for formula-like cells). Invalid `scopeType` returns 400 `invalid-budget-history-scope`.


## R558 forecast history UI filter and CSV time bounds

`GET /api/token-budgets?format=csv&mode=forecast-history` now accepts `from`/`to` (aliases `since`/`until`, ISO timestamp or epoch milliseconds) together with `scopeType`/`scopeName`. Forecast values for each sample are still computed from the full history up to that sample, and only rows whose `at` falls inside the range are emitted. Invalid bounds or `from` after `to` return 400 `invalid-budget-history-time-filter`; an empty range returns the header line only.

The Costs budget editor adds a forecast history filter (`data-forecast-history-filter`) with budget scope (`data-forecast-history-scope`: all/key/group/model/tool), scope name (`data-forecast-history-scope-name`), `From`/`To` datetime inputs (`data-forecast-history-from`, `data-forecast-history-to`) and an `Export forecast history CSV` button (`data-forecast-history-export`). The filter applies to the `ScopeForecastTrend` charts (including the key scope entry) and the export passes the same scope and time parameters to `mode=forecast-history`; an empty result shows `data-forecast-history-empty`.


## R559 forecast history time presets

`GET /api/token-budgets?format=csv&mode=forecast-history` accepts `preset=1h|24h|7d`. When present, a missing `from` defaults to now minus the preset duration and a missing `to` defaults to now; explicit `from`/`to` override the preset bounds. Unknown presets return 400 `invalid-budget-history-time-preset`; the existing time validation (`invalid-budget-history-time-filter`), RFC 4180 quoting and formula protection are unchanged.

The Costs forecast history filter adds `data-forecast-history-presets` buttons for `1h`, `24h`, `7d` and `All time` (`data-forecast-history-preset`). A preset fills the From/To inputs with the matching local range, filters the `ScopeForecastTrend` history points, and the CSV export sends those same bounds, so the UI view and `mode=forecast-history` stay consistent.


## R560 forecast 30d preset and persisted filter

`GET /api/token-budgets?format=csv&mode=forecast-history` accepts `preset=30d` beside `1h`/`24h`/`7d` (missing `from` = now - 30 days, missing `to` = now; explicit bounds override; invalid preset 400 `invalid-budget-history-time-preset`).

The Costs forecast history filter adds a `30d` preset button beside `1h`/`24h`/`7d`/`All time` and persists the chosen filter in `localStorage` under `mcp-aio.forecastHistoryFilter.v1` (`scopeType`, `scopeName`, `from`, `to`, `preset`). On the next visit the scope and preset are restored; active relative presets recompute their From/To bounds from the current time, while custom/all ranges keep their stored inputs. CSV export uses the restored bounds, so the view and `mode=forecast-history` stay consistent.


## R561 forecast filter reset

The Costs forecast history filter adds a `Reset forecast filter` button (`data-forecast-history-reset`). It sets the scope to all, clears scope name and From/To bounds, returns the preset to `custom`, and removes `mcp-aio.forecastHistoryFilter.v1` from `localStorage`. Default/empty filter state is not persisted, so a reload after reset stays clean; selecting any scope, bound or preset stores the filter again as in R560.


## R562 saved forecast filter presets

The Costs forecast filter adds named saved presets in `localStorage` key `mcp-aio.forecastHistoryPresets.v1` (array of `{ id, name, filter }`, last 20 kept). Type a name (`data-forecast-preset-name`), press `Save preset` (`data-forecast-preset-save`) to store the current scope type, scope name, From/To and preset; saved chips (`data-forecast-preset-item`) show apply (`data-forecast-preset-apply="<name>"`) and delete (`data-forecast-preset-delete="<name>"`). Applying a relative preset (`1h`/`24h`/`7d`/`30d`) recomputes its bounds from the current time; `custom`/`all` keep stored bounds. Deleting the last preset removes the storage key; resetting the current filter does not delete saved presets.


## R563 rename and reorder saved forecast presets

Each saved preset chip has an inline rename input (`data-forecast-preset-rename-input="<name>"`) with a Rename button (`data-forecast-preset-rename="<name>"`) and move up/down buttons (`data-forecast-preset-up`/`data-forecast-preset-down="<name>"`, disabled at the ends). Rename trims to 1–60 characters and rejects a duplicate name (case-insensitive); reorder swaps the item with its neighbor. Both changes persist the same `mcp-aio.forecastHistoryPresets.v1` array order.


## R564 saved forecast preset import/export

The preset block adds `Export presets` (`data-forecast-preset-export`) and `Import presets` (`data-forecast-preset-import` with hidden file input `data-forecast-preset-import-input`). Export downloads `mcp-aio-forecast-presets.json` with `{ schemaVersion: 1, kind: 'mcp-aio.forecastHistoryPresets', exportedAt, presets: [{ id, name, filter: { scopeType, scopeName, from, to, preset } }] }`; only these whitelisted fields are written, so no secrets are exported. Import accepts JSON only, requires `schemaVersion === 1` (other versions show `Unsupported preset schema version: <value>` and leave saved presets unchanged), validates names (unique, 1–60 characters), filter scope/preset values and caps at 20 presets; unknown fields such as `secret`/`token` are ignored and never stored. Imported presets replace the saved preset list in `mcp-aio.forecastHistoryPresets.v1`.

## R565 preset export modes

Saved forecast presets in Costs can be exported two ways with `schemaVersion: 1`:

- **Full backup** (`kind: mcp-aio.forecastHistoryPresets`, file `mcp-aio-forecast-presets.json`, `presets` array with `id`, `name` and `filter`) keeps local preset IDs for restore.
- **Filters only** (`kind: mcp-aio.forecastFilterPresets`, file `mcp-aio-forecast-preset-filters.json`, `filters` array with `name` and `filter` only) carries no IDs or local state; import assigns fresh local IDs.

Import requires `schemaVersion: 1` and one of the two known kinds, validates every name (unique, 1-60 characters) and filter enum, whitelists only the preset fields (unknown and secret-like fields such as `token` or `secret` are dropped), caps the saved list at 20 and leaves existing presets unchanged on any error.

## R591 per-key hard cost limit

Every `tools/call` checks the key budget in the current policy period before execution. A key without a budget passes unchanged, and other keys are never affected. In `enforce` mode a key over its calls, tokens or USD limit gets HTTP 429 with `Retry-After`, code `TOKEN_BUDGET_EXCEEDED`, `_meta.tokenBudget`, and a readable message naming the limiting dimension, its values and the renewal timestamp (`Limit renews at <ISO>`); existing phrases `was not run` and `hard cutoff at 100%` remain. Charge deduplication uses one `callId` per request in the bounded counter, so a failed or partially measured call charges at most once. Renewal follows the UTC policy period start (day/week/month), not key creation; the new period starts at zero and unblocks the key. Budget changes and every rejection are recorded in `config-audit` (`category: limit`; rejection `action: rejected`) with actor, date, tool, limiting dimension, renewal time and resulting policy/snapshot. Costs and Access show the shared retro-terminal `KeyBudgetUsagePanel` with per-key bars, remaining amount, renewal date, warning threshold and recent rejections; non-admin requests to `/api/token-budgets` and rejected audit rows return 403 and the Access panel is hidden without an error. Tests: `console/tests/r591-key-cost-limit.test.ts`; 32 keys in six languages (`r591.budget.*`, 9,082 keys, 0 gaps); Polish plural forms with NBSP. Proof: `console/docs/proof/R591-key-cost-limit.md`.
