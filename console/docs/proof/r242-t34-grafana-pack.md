# R242 / T34 — Grafana dashboard and PromQL alert rules

Date: 2026-12-19. Version stays 0.1.72; 88 suites, 7 profiles, 20 hosts.
Starting base facts were 381 entries in 53 groups on `e9bf8534`; the final commit
is rebased onto R225 (`a252fc9c`), which added `context_optimizer`, so the
repository fact after rebase is 397 tools in 53 groups. R242 changes no tool,
version, suite, profile, host, limit, ranking, frozen set, threshold or UI.

## What was added

- `console/docs/observability/grafana-dashboard.json` — one Grafana dashboard
  (`uid: mcp-aio-operator`) with six panels:
  - calls by status (`mcp_server_calls_total`);
  - error rate (`mcp_server_errors_total` / `mcp_server_calls_total`);
  - duration p95 (`mcp_server_operation_duration_seconds_bucket`);
  - tokens used per second by profile (`mcp_tokens_used_total`);
  - estimated USD cost by profile (`mcp_cost_usd_total`);
  - per-token budget used percent (`mcp_budget_state`).
  Variables: `profile` and `tool_group` built with `label_values(...)`, default
  All (`.*`), and the data source variable `DS_PROMETHEUS` (permanent).
- `console/docs/observability/prometheus-alerts.yml` — three PromQL alert
  rules in the `mcp-aio-operator` group:
  - `McpAioToolErrorRateHigh` — error rate above 0.05 for 10 minutes, by
    `profile`;
  - `McpAioToolP95LatencyHigh` — p95 above 1 s for 10 minutes, by `profile`;
  - `McpAioTokenBudgetNearLimit` — used percent at least 80 in `warning` or
    `stop` state for 5 minutes, by `profile`, `budget_period`, `token_label`,
    `budget_state`.
  These are operator example thresholds in a docs rule file; no application
  gate threshold changed. Rules are plain PromQL and do not use Grafana
  variables.
- `console/docs/operator-runbook.md` — new subsection "Grafana dashboard and
  PromQL alert rules (R242 / T34)" under section 58: admin access note,
  `prometheus.yml` scrape + `rule_files` example, Grafana import steps, three
  rules, allowed labels and privacy rule.
- `console/tests/observability-dashboard.test.ts` — new standalone test, added
  to `console/package.json` `test` script after the continuous-improvement
  test. It parses the dashboard JSON (six panels, targets, `profile` and
  `tool_group` variables), parses the three rules, renders a real sample from
  `renderPrometheusMetrics` (two calls and one budget row), and checks:
  - every `mcp_*` metric name in panel targets, variable queries and rule
    expressions exists in that `/metrics` output (including HELP/TYPE base
    names for the histogram);
  - every label key in matchers, `by (...)` and `label_values(...)` exists in
    that output and is on the allowed list (`profile`, `tool_group`,
    `tool_name`, `status`, `budget_state`, `budget_period`, `token_label`,
    `le`);
  - no label key or matcher suggests arguments, prompts, results or content;
  - the sample has no secret value and no long raw token id (`token_label` is
    the short `tok_<8 hex>` form).
- `console/CHANGELOG.md` — entry under `## 0.1.72 - 2026-12-16`.

## Checks

- Focused test: `cd console && ./node_modules/.bin/tsx tests/observability-dashboard.test.ts`
  → exit 0, `observability dashboard and alert rules: ok (metrics, labels, 3 rules, 6 panels)`.
- `cd console && npm run lint` → exit 0 (`tsc --noEmit`).
- `cd agent-env-mcp-server && npm run verify:docs` → exit 0; 0 problems
  (all links, anchors, numeric claims and unpublished versions pass).
- `MCP_AIO_DIR=. node scripts/check-facts.mjs` → exit 0,
  `facts match: 0.1.72 with 397 tools in 53 groups, 88 test suites, 7 client
  profiles (local checkout)`.
- Full `cd console && npm test`: exit 0; `ALL 88 ALL-IN-ONE MCP PLATFORM TEST
  SUITES PASSED` and `TEST_EXIT=0` (after rebase onto `a252fc9c`, including the
  new `observability-dashboard.test.ts` tail of the script).

## CI after push

Commit `2401daef` on `main` (rebased onto `6e841d72`, after R225, R241
and R240). Check runs read about two minutes after push
(`/commits/2401daef/check-runs`): 6 check runs started, 4 success
(`Composite action`, `Container image`, `npm tarball`, `Page against the
repository`), 1 in progress (`Scores against the budget`) and 1 failure:

- `Server startup and memory gate` (155580851452):
  `FAIL startup-gate coldStartMs=689.52 (limit 675)` (exit code 1). This is
  the startup/memory benchmark, not the metrics dashboard or its test. R242
  changes only documentation, PromQL rules, a standalone test and the
  `console/package.json` test script tail; no server source, import, tool or
  endpoint changed. The threshold was not changed and the gate was not
  rerun to hide the result. The same gate also failed on `d7a4610c` and
  passed on later commits; it is reported as a separate, non-R242 failure
  (runner/base cold-start noise).
- The other CI jobs did not appear as check runs on `2401daef` when read.
  The local gates below are green on the rebased tree.
