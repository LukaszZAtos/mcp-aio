# R238 site: Continuous Improvement (R226) and cost alerts with forecast (R223)

Date: 2026-12-19. Base: `main` at `2a0601be` (after R230/R31 Prometheus
metrics and R232 MCP Apps views landed during this round). Version stays
0.1.72: 384 tools in 52 groups, 88 suites, 7 profiles, 20 hosts, 6 languages.
No tool, threshold, ranking, limit, publish, tag or force-push change.

## What was added

- `src/improvement-data.ts` — one data module for the section, copied from the
  repository and checked by the test:
  - R226: tool group `optimization_journal`, three tools
    (`continuous_improvement_cycle`, `continuous_improvement_experiment`,
    `continuous_improvement_report`), admin endpoints
    `GET /api/continuous-improvement/report`,
    `GET /api/continuous-improvement/experiments`,
    `POST /api/continuous-improvement/cycle`, store
    `$AGENT_ENV_HOME/improvement/experiments.json`, decisions and runbook
    section 59.
  - R226 frozen set `console/scripts/agent-ux-r221-blind-queries.json` with
    SHA-256 `8574583a5c73380673f9db3ae9f5d12367da23ce4844c4c2c005eb5833d3be33`.
  - R226 demo KPI rows from `console/docs/proof/r226-continuous-improvement.md`
    and `console/scripts/continuous-improvement-demo.mts`: experiment
    `ci_mxtjt84e4c4d99`, before 1000, after 760, deltaPct -24, adopted; rows
    tokens_pack 1000 -> 760 (-24%), cost 0.4 -> 0.32 (-20%), task_success
    0.7 -> 0.72 (+2.8571%), relevance_accuracy 0.8 -> 0.82 (+2.5%).
  - R223: events `budget.warning`, `budget.exceeded`, `slo.warning`,
    `slo.critical`, resource `agentenv://alerts`, admin endpoint
    `GET /api/operator-alerts`, runbook section 58, forecast fields
    (`basis`, `windowStart`, `windowEnd`, `elapsedMs`, `remainingMs`,
    `burnRateTokensPerDay`, `burnRateUsdPerDay`, `projectedTokens`,
    `projectedUsd`, `daysToLimit`, `projectedExceeded`, `note`), separate
    R220 `linear_window` row forecast, OTel span/metric names.
  - R223 chart rows equal the two sample token budgets already shipped in
    `src/mcp-apps-data.ts` (`SAMPLE_TOKEN_BUDGET.tokenBudgets.items`):
    research-agent day 41000/50000 used 82%, projected 58571 tokens / 117.1%,
    elapsed 70%, warning 80%, willExceed true; ci-agent week 60000/200000 used
    30%, projected 109091 tokens / 54.5%, elapsed 55%, warning 75%,
    willExceed false.
- `src/components/charts/ImprovementDeltaChart.tsx` — signed KPI change bars
  (`role="img"`, text labels repeat every value, `data-improvement-chart`,
  `data-improvement-kpi`), page palette tokens and `useDraw` so bars sit still
  under `prefers-reduced-motion`.
- `src/components/charts/AlertForecastChart.tsx` — used and projected percent
  of the token limit with a warning marker per row
  (`data-alert-forecast-chart`, `data-forecast-sample`), palette tokens and
  `useDraw`.
- `src/sections/Improvement.tsx` — new `#improvement` section between
  `#learning` and `#inside` (split layout: Continuous Improvement card on the
  left, cost alerts card on the right). It shows the seven-step cycle, the
  demo KPI chart and before/after table, tools/store/API/decisions, the R225
  context hook status, the forecast chart, four event types, resource,
  endpoint, forecast fields, OTel names, the deferred console UI note and
  source links.
- Full translations in `src/i18n/copy/lazy-en.ts`, `lazy-pl.ts`, `lazy-de.ts`,
  `lazy-es.ts`, `lazy-fr.ts`, `lazy-uk.ts`; `LazyCopy` type updated. No
  navigation or JSON-LD changes. The optional footer links were removed
  because they pushed the main JS bundle 0.1 kB over budget; the section is
  still reachable by anchor and scrollspy.
- `src/pages/Home.tsx`, `src/sections/layouts.ts`, `src/sections/Nav.tsx` —
  lazy section registration, layout entry and scrollspy id. `Home.tsx` now
  maps the minimal `SECTION_ORDER` list instead of the full metadata table so
  the initial bundle stays under the 100 kB main JS budget (99.4 kB gzip
  after the change; metadata remains in `layouts.ts`).
- `console/tests/site-improvement-data.test.ts` — checks tools in
  `console/agent-env-mcp-server/src/tools/env.ts` and their implementation,
  admin endpoints in `console/server.ts`, store wiring in
  `console/agent-env-mcp-server/src/runtime.ts`, docs/runbook facts and
  section numbers, frozen-set SHA-256 against the committed file bytes, R226
  demo rows against the proof and demo script, R223 event/resource/endpoint/
  forecast/OTel names against docs and source, chart rows against
  `src/mcp-apps-data.ts`, chart `useDraw`/palette usage, six-language shape
  and no Polish fallback outside PL, and no Prometheus claim. Added to the
  `console/package.json` test chain.
- `console/docs/continuous-improvement.md` — public `#improvement` link and a
  note that R225 is not on `main`.
- `src/mcp-apps-data.ts` — removed the duplicate `"ok"` key in
  `SAMPLE_TEST_INSPECTOR` introduced by R232 so `tsc --noEmit` passes; the
  later `"ok": false` value already won at runtime, so behavior is unchanged.

## Honest data labels

- **R226 demo:** no experiment ledger is committed in the repository. The
  chart and table are the R226 demo output from example before/after inputs;
  the tool computes every delta, KPI row and trend. The page labels the chart
  "Demo · example inputs, not a live measurement" in each language and says
  the frozen set is the real R221 file.
- **R223 sample:** no live production alert telemetry is committed. The chart
  uses the two sample token budgets already in `src/mcp-apps-data.ts` and is
  labelled as sample data from the repository, not live telemetry.
- **R225:** the context hook (category `context`, secondary metrics
  `tokens_pack`, `relevance_accuracy`, `task_success`, `cost`, context
  outcome lines) is ready and tested, but the R225 context optimizer is not
  on `main` at this base. All six copies say so and claim no result for it.
- **R230/R31 Prometheus:** the metrics endpoint landed upstream while this
  round ran; this section does not mention it, describe it as ready, or include
  it in the R223 block.
- **Console UI:** the operator alerts/forecast console UI note matches
  runbook section 58; the read path shown is `GET /api/operator-alerts` and
  `agentenv://alerts`.

## Checks

Local checks on 2026-12-19 after rebasing onto `main` at `2a0601be`:

- `console`: `npm run i18n:gate` exit 0; `npm run lint` (`tsc --noEmit`) exit
  0; `tests/site-improvement-data.test.ts`, `site-learning-data`,
  `site-accuracy-data`, `site-start-data`, `site-calculator-data`,
  `site-gallery-data` and `site-structured-data` all exit 0.
- root: `npm run check:facts` exit 0 (0.1.72, 384 tools in 52 groups, 88
  suites, 7 profiles); `npm run typecheck` exit 0; `npm run build` exit 0 and
  within budget. Main JS 99.4 kB gzip of 100 kB; lazy Improvement chunk 4.1
  kB gzip; entry asset index-BShOD5Pn.js.
- root `agent-env-mcp-server`: `npm run verify:docs` exit 0 after this proof
  was added (29 files, all links, anchors, claims and versions pass).
- Browser checks against the local preview in six languages (en, pl, de, es,
  fr, uk) at 1024, 1440 and 390 px: axe violations 0, horizontal overflow 0,
  HTTP 200, section loaded with 4 KPI rows and 2 forecast rows, both charts
  present, page errors 0, 381 present, 378 absent, no Polish-only diacritics
  outside PL.

## Live deployment

Deployed the same build with Freebuff Sites production on 2026-12-19: site
`3f6b2c1a-9d4e-4b7a-8c21-5e0d9a7b4c63`, production environment
`cac1aa4b-a1eb-4990-b353-196df700a4a1`, manifest `deploy.json`, request
`r238-deploy-20261219-01`, deploy operation
`2a1d3904-d653-443b-b88e-d55c4306b8b4`, state succeeded. The retry used the
recorded `replaceChat` `204f8f8c-62e7-4ace-bce2-5e64da5e0e28` as explicitly
requested for this deployment. Environment inspect: `published: true`,
`deployed_at` 2026-12-19T00:31:34.309Z, URL https://mcp-aio.freebuff.site.

Live checks:

- HTTP 200 for `/` and `?lang=en|pl|de|es|fr|uk`; `/api/health` HTTP 200 with
  ok true.
- Entry asset served in all six languages: assets/index-BShOD5Pn.js; lazy
  Improvement chunk: assets/Improvement-BR3pT1IS.js; no old entry asset.
- Browser live checks in all six languages at 1024, 1440 and 390 px: axe
  violations 0, horizontal overflow 0, HTTP 200, page errors 0, both charts
  rendered (4 KPI rows, 2 forecast rows), localized headings and texts,
  demo values 1000 -> 760 and sample values 82%, 117.1%, 30%, 54.5% present,
  384 tools present, 378 absent, no Polish-only diacritics outside PL.
