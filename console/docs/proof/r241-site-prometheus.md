# R241 site: Prometheus /metrics (R230) and OpenTelemetry (R223) observability block

Date: 2026-12-19. Base: `main` at a252fc9c (rebased from 6b8dce59 after
upstream R225 context optimizer landed during the round). Version stays
0.1.72: 388 tools in 52 groups after the upstream R225 tool, 88 suites,
7 profiles, 20 hosts, 6 languages. R241 adds no tool, version, threshold,
ranking, limit, publish, tag or force-push change.

## What was added

- `src/observability-data.ts` — one data module for the R241 block, copied
  from the repository and checked by the test:
  - Endpoint GET /metrics, Prometheus text exposition format 0.0.4,
    Content-Type `text/plain; version=0.0.4; charset=utf-8`,
    Cache-Control `no-store`, admin guard requireScope('admin'), Bearer admin
    token / operator session / AGENT_ENV_UI_TOKEN access, 401 without
    credentials and 403 for a valid non-admin token, runbook section 58.
  - Six metric families: `mcp_server_calls_total` (counter, labels profile,
    tool_group, tool_name, status), `mcp_server_errors_total` (counter,
    labels profile, tool_group, tool_name), 
    `mcp_server_operation_duration_seconds` (histogram, labels profile,
    tool_group, tool_name, status), `mcp_tokens_used_total` (counter, labels
    profile, tool_group, tool_name), `mcp_cost_usd_total` (counter, labels
    profile, tool_group, tool_name), `mcp_budget_state` (gauge, labels
    budget_state, budget_period, profile, token_label). Seven labels in total.
  - OTel mapping: calls from the `mcp.server.operation.duration` count by
    status, errors from the status error series, duration from
    `mcp.server.operation.duration` with OTEL_DURATION_BUCKETS plus +Inf,
    `_sum` and `_count`, tokens from `mcp.tokens.used`, cost from
    `mcp.cost.usd`, budget from `mcp.budget.state`.
  - Safety and limits: short token label `tok_<8 hex>`, tool names cut to
    120 characters, in-process series capped at 5000, and no tool arguments,
    prompts, result content, secrets or raw token ids in names or labels.
    The scrape example is copied from runbook section 58; the local example
    uses scheme http and targets 127.0.0.1:3000 (port from PORT).
  - OTel R223 facts: AGENT_ENV_OTEL=1, span attributes `mcp.profile`,
    `token.label`, `gen_ai.usage.input_tokens`,
    `gen_ai.usage.output_tokens`, `mcp.cost.usd_estimated`; metrics
    `mcp.tokens.used`, `mcp.cost.usd`, `mcp.budget.state`; the first metric
    stays the `mcp.server.operation.duration` histogram.
- `src/components/charts/MetricFamiliesChart.tsx` — new page-style bar chart
  for metric-family counts by Prometheus type (4 counters, 1 histogram,
  1 gauge), derived from the R230 definitions, not a live scrape. It uses
  role="img", `data-metrics-chart`, `data-metric-type`, `data-metric-count`,
  page palette tokens and `useDraw`, so bars sit still under
  `prefers-reduced-motion`.
- `src/sections/Improvement.tsx` — added one full-width `data-observability`
  card inside `#improvement` below the existing R226 Continuous Improvement
  and R223 cost-alert cards. It shows the derived chart, six metric-family
  rows with labels and OTel source, admin access, endpoint, format and
  Cache-Control details, the scrollable runbook scrape example
  (tabIndex=0, region role and aria-label), the seven label pills, histogram
  and series limits, OTel note and source links.
- Full translations added as an `observability` block inside the existing
  `improvement` copy in `src/i18n/copy/lazy-en.ts`, `lazy-pl.ts`,
  `lazy-de.ts`, `lazy-es.ts`, `lazy-fr.ts` and `lazy-uk.ts`. Technical names
  stay unchanged; no Polish fragments or Polish-only diacritics outside PL.
- R238 R225 note: because upstream R225 landed on `main` before this push,
  the existing hookTitle and hookNote in all six copies now says the R225
  context optimizer is on `main` (`context_optimizer` pack, feedback and
  history; automatic prompt history; measured schema costs) instead of in
  progress. The R225 guide still records that R225 was not on `main` at the
  R238 base.
- `console/tests/site-observability-data.test.ts` — new data test checking
  every fact against `console/server.ts`,
  `console/agent-env-mcp-server/src/lib/prometheus-metrics.ts`,
  `console/agent-env-mcp-server/src/lib/otel.ts`,
  `console/docs/operator-runbook.md`, `console/docs/proof/r230-r31-prometheus.md`,
  `console/docs/proof/r223-operator-alerts.md` and
  `console/tests/token-budget.test.ts`; checks derived type counts, labels,
  redaction wording, histogram buckets, limits, scrape example, OTel names
  against the R223 alert data, section/chart wiring, reduced-motion `useDraw`
  and all six language copies.
- `console/tests/site-improvement-data.test.ts` — removed the old negative
  Prometheus assertions because R241 now intentionally documents Prometheus
  as ready, added `data-observability` and `PROMETHEUS_FACTS.metrics`
  markers, and kept the six-language shape check covering the new copy.
  Appended the new test to the `console/package.json` test chain.

## Honest data labels

- **Metric-family chart:** counts 4 counters, 1 histogram and 1 gauge come
  from the R230 source and runbook; the chart says in every language that
  this is not a live scrape value. No live scrape samples are committed or
  invented.
- **Scrape example:** copied verbatim from runbook section 58. The
  credentials_file path is a documented example path, not a secret; no token
  value is shown or stored on the page.
- **OTel block:** names and mapping match R223 and R230; the page connects
  OTel and Prometheus and keeps the duration histogram first. No live
  production telemetry is claimed.
- **R232 and R238:** the R232 MCP Apps section (8 iframes and 8 UI resource
  URIs) and the R238 `#improvement` cards remain intact; the R238 R225 note
  was updated to say R225 is on `main` after the rebase.

## Checks

Local checks on 2026-12-19 before commit:

- console: `npx tsx scripts/i18n-hardcoded-gate.mts` exit 0; `npx tsc
  --noEmit` exit 0; `site-observability-data`, `site-improvement-data`,
  `site-learning-data`, `site-accuracy-data`, `site-start-data`,
  `site-calculator-data`, `site-gallery-data` and `site-structured-data`
  tests all exit 0.
- root: `npm run check:facts` exit 0 (0.1.72, 388 tools in 52 groups, 88
  suites, 7 profiles); `npm run typecheck` exit 0; `npm run build` exit 0 and
  within budget. Main JS 99.4 kB gzip of 100 kB; EN page 111.7 kB gzip of
  120 kB; locale pages DE 125.7, ES 125.4, FR 125.8, UK 128.1, PL 126.1 kB
  gzip of 155 kB; lazy Improvement chunk 5.7 kB gzip; entry asset
  index-B2kKFcR3.js; Improvement asset Improvement-DMzlCJsQ.js.
- root `agent-env-mcp-server`: `npm run verify:docs` exit 0 after this proof
  was added.
- Local browser checks on the initial build before the R225 rebase, in all
  six languages (en, pl, de, es, fr, uk) at 1024, 1440 and 390 px: axe
  violations 0, horizontal overflow 0, page errors 0;
  localized observability heading and badge present; 6 metric-family rows;
  chart data types counter 4, histogram 1, gauge 1; 8 R232 MCP Apps iframes
  and 8 URIs (`ui://mcp-aio/approvals-tasks`, `budget`, `diff`,
  `memory-explorer`, `oob-approvals`, `server-status`, `test-inspector`,
  `token-budget`); R238 cards present with R226, R223 and R230 text. Reduced
  motion in EN: bars already at full scale after 80 ms (matrix(1, 0, 0, 1,
  0, 0)). No Polish fallback or Polish-only diacritics outside PL.

## Live deployment

First deployed the pre-rebase build with Freebuff Sites production on
2026-12-19: site `3f6b2c1a-9d4e-4b7a-8c21-5e0d9a7b4c63`, production
environment `cac1aa4b-a1eb-4990-b353-196df700a4a1`, manifest `deploy.json`,
request `r241-deploy-20261219-01`, operation
`20f38d89-9aea-4488-bfaf-6c999f080bdb`, published true. After upstream R225
landed on `main`, the branch was rebased onto a252fc9c and the final build was
deployed with request `r241-deploy-20261219-02`, operation
`26f755d4-5e9c-4f8d-8090-b7f173155962`, state succeeded, using the recorded
replaceChat `204f8f8c-62e7-4ace-bce2-5e64da5e0e28` as requested for this
deployment. Environment inspect: published true, deployed_at
2026-12-19T01:03:11.087Z, URL https://mcp-aio.freebuff.site.

Live checks on the final deployment:

- HTTP 200 for `/` and `?lang=en|pl|de|es|fr|uk`; `/api/health` HTTP 200
  with ok true; live HTML in all six languages serves entry asset
  index-B2kKFcR3.js; Improvement-DMzlCJsQ.js HTTP 200 text/javascript.
- Browser live checks in all six languages at 1024, 1440 and 390 px: axe
  violations 0, horizontal overflow 0, page errors 0; localized R241 title
  in each language, badge, 6 metric-family rows, chart types counter 4,
  histogram 1, gauge 1, one scrollable pre region; R238 `#improvement` has
  three articles (R226 cycle, R223 alerts, R241 observability), R226, R223,
  R230, R225 and `context_optimizer` text, and the localized R225 hook title
  says the optimizer is on `main`; R232 has 8 iframes and the same 8 UI
  resource URIs; 388 tools present, 381 absent; no Polish fallback or
  Polish-only diacritics outside PL.
