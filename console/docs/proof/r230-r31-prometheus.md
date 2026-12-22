# R230 / R31 (G4) — Prometheus `/metrics` and alert/forecast checks (T21, T23)

Date: 2026-12-18. Branch: `main`. Version: 0.1.72 (no bump; 388 tools / 52
groups / 88 suites / 7 profiles / 20 hosts / 6 languages unchanged).

## Scope

- **T20** (forecast in status, warning and `_meta`) and the OTel token/cost
  telemetry were delivered by R223 (`23e86170`); nothing was duplicated.
- **T22** (email/Slack forwarder) waits on decision D8 and was not built.
- **T21**: Prometheus text endpoint `GET /metrics` in `console/server.ts`.
- **T23**: runbook subsection with a scrape example and metric mapping,
  tests for the budget alerts once per threshold per period, `/metrics`
  redaction, Prometheus format and access control.

## What was added

1. **In-process Prometheus series** in
   `console/agent-env-mcp-server/src/lib/prometheus-metrics.ts`:
   - `recordPrometheusToolCall` is called from
     `console/agent-env-mcp-server/src/lib/tracing.ts` for every finished tool
     call (ok, error and per-token budget refusal). It receives only the tool
     name, profile, status, duration, tokens and estimated USD — the same
     numbers the OTel span uses.
   - `renderPrometheusMetrics` renders the text format 0.0.4: HELP and TYPE
     for every family, one sample per line, escaped label values, cumulative
     histogram buckets from the OTel `OTEL_DURATION_BUCKETS` list plus `+Inf`,
     `_sum` and `_count`. Series are capped at 5000 and tool names at 120
     chars; control characters, quotes and backslashes are escaped so a label
     value can never break a line.
   - Tool group comes from the existing `TOOL_GROUPS` catalog; unknown names
     map to `other`. No file, database, timer or schema is added.
2. **Endpoint** in `console/server.ts` (`app.get('/metrics', requireScope('admin'), ...)`):
   - `Content-Type: text/plain; version=0.0.4; charset=utf-8`,
     `Cache-Control: no-store`.
   - The budget gauge `mcp_budget_state` is computed at scrape time from the
     existing per-token budgets (`TokenStore.listWithBudgets` +
     `TokenBudgetStore.inspect` snapshots) with the short label
     `shortTokenLabel(tokenId)` (`tok_<8 hex>`), the token's configured
     profile or `default`, period, state and used percent.
   - Access is **admin-protected**, the same `requireScope('admin')` guard as
     `GET /api/operator-alerts` and the other operator routes: Bearer admin
     token (`aenv_...` with `admin` scope), operator session or
     `AGENT_ENV_UI_TOKEN`. No credentials -> `401`; valid non-admin token ->
     `403`. Loopback-only was rejected because the console is commonly
     behind a TLS reverse proxy or in a container where every client appears
     on loopback; Prometheus can send the admin Bearer token directly.
3. **Metric names and OTel mapping** (documented in runbook section 58):

   | Prometheus | Type | Labels | OTel / source |
   | --- | --- | --- | --- |
   | `mcp_server_calls_total` | counter | `profile`, `tool_group`, `tool_name`, `status` | count of `mcp.server.operation.duration` by status |
   | `mcp_server_errors_total` | counter | `profile`, `tool_group`, `tool_name` | `status="error"` series |
   | `mcp_server_operation_duration_seconds` | histogram | `profile`, `tool_group`, `tool_name`, `status` | `mcp.server.operation.duration` (s) |
   | `mcp_tokens_used_total` | counter | `profile`, `tool_group`, `tool_name` | `mcp.tokens.used` |
   | `mcp_cost_usd_total` | counter | `profile`, `tool_group`, `tool_name` | `mcp.cost.usd` |
   | `mcp_budget_state` | gauge | `budget_state`, `budget_period`, `profile`, `token_label` | `mcp.budget.state` (value = used percent) |

4. **Docs**: `console/docs/operator-runbook.md` section 58 adds the
   "Prometheus `/metrics` (R230 / R31 T21)" subsection in English: access rule
   and justification, `prometheus.yml` scrape example, metric mapping table,
   label rules, redaction guarantee and tests. `console/CHANGELOG.md` has an
   entry under 0.1.72.

## Tests

`console/tests/token-budget.test.ts` (`runOperatorAlertTests`, sections 6 and 7):

- **Access**: `GET /metrics` without `Authorization` -> `401`; with a valid
  non-admin agent token -> `403`; with an admin Bearer token -> `200`; with
  an operator session -> `200`.
- **Format**: `Content-Type` equals
  `text/plain; version=0.0.4; charset=utf-8`; output ends with a newline;
  every non-comment line matches the Prometheus 0.0.4 sample grammar and every
  label matches `name="escaped value"`; every family has HELP and TYPE with
  the right type; the histogram has every `OTEL_DURATION_BUCKETS` boundary
  plus `+Inf`, and `+Inf` equals `_count`, which equals the call counter.
- **Real call data**: a real `memory_set` call through `/mcp` produces
  `mcp_server_calls_total{profile="full",tool_group="memory",tool_name="memory_set",status="ok"}`,
  matching histogram count/sum, positive `mcp_tokens_used_total` and
  `mcp_cost_usd_total`, and `mcp_budget_state{budget_state="stop",budget_period="day",token_label="tok_..."}`
  for the budgeted token from R223.
- **Redaction**: the argument value `SECRET_ARG_VALUE_R230` and the argument
  key `r230/metrics-key` are absent from the scrape; raw agent token and raw
  token ids are absent; an error sample with `"`, `{`, `}` and a newline in
  the tool name is escaped and stays on one valid line.
- **Alert markers once per threshold per period (T23)**: `chargeWithAlerts`
  fires `warning` once, does not repeat it in the same window, fires
  `exceeded` once, does not repeat it, and the next day window starts with
  clean markers and fires `warning` again. The existing R223 section already
  proves one signed webhook delivery per threshold per period and no duplicate
  on a denied call; this test confirms the store-level marker reset.

## Gates

All gates ran on 2026-12-18 on this change:

- `npm run lint` in `console/`: exit 0.
- `npm run build` in `console/`: exit 0.
- `npm run i18n:gate` in `console/`: exit 0 (no UI or i18n files changed).
- Full `npm test` in `console/`: exit 0, every test file listed in the script
  passed (run in three parallel groups because the full run is longer than
  5 minutes; the three `test:interop` files are separate).
- `npm test` in `agent-env-mcp-server/`: exit 0 (557 passed, 0 failed).
- `npm run security:scan` in `console/`: high=0.
- `npm run check:facts` in `console/`: 0.1.72, 388 tools in 52 groups, 88
  suites, 7 profiles (20 hosts, 6 languages unchanged).
- `npm run verify:docs` in `agent-env-mcp-server/` (repo root): exit 0.

## Notes

- No new MCP tools, no ranking or scoring changes, no rules keyed by tool ID
  or name, no gate threshold changes, no 429/`Retry-After` changes, no
  email/Slack forwarder, no `npm publish`, tags or force push.
- Files added:
  `console/agent-env-mcp-server/src/lib/prometheus-metrics.ts`,
  `console/docs/proof/r230-r31-prometheus.md`.
