# R570 proof: typed route modules, CI checkout resilience, Call Health latency E2E, osiris regression CSV/zero-base filter and eager graph below 2.2 MB

Date: 2026-12-29. Base commit: `ed2dbb7c` (R569). Version unchanged: `0.1.75`.

## R570-001: `@ts-nocheck` removed from route modules

All 43 `console/src/server/routes/r569-routes-*.ts` files no longer start with
`// @ts-nocheck`. Each module now declares an explicit `R569Deps` interface
listing every dependency it destructures plus `app?: Express`; `stores` is typed
as `UnifiedStores` and `z` as `typeof import('zod').z`. Shared response/request
types (`AuthenticatedCaller`, `McpExchangeState`, `LegacyMcpSession`,
`LegacyInFlightEntry`, `ExternalMcpSessionSummary`, `ScopeElevation`) are
exported from `server.ts`/`server-core.ts` and imported as types by the modules.
Implicit-`any` parameters, catch variables and nullable clients that were hidden
by the file-level pragma are typed locally (203 parameters, 32 request casts,
31 catch variables). `npx tsc --noEmit` passes with no `@ts-nocheck` or
`[key: string]: any` dependency bag left in the route modules.

## R570-002: CI checkout resilience

`.github/workflows/ci.yml` changes two jobs that previously hung for hours in
`actions/checkout` on the GitHub runner:

- `Real Chromium` gets `timeout-minutes: 20`; its checkout step has a 4 minute
  step timeout and `continue-on-error: true`, followed by a "Retry checkout with
  backoff" step that does up to 4 attempts of a shallow `git fetch --depth=1
  origin $GITHUB_SHA` with 120 s per-attempt cap and 10/20/30/40 s sleeps.
- `Console container image` gets `timeout-minutes: 30` and the same bounded
  checkout plus backoff retry.

Cost: when GitHub's checkout service is healthy nothing changes (one checkout
step). When it hangs, a job now waits at most 4 minutes for the first attempt,
then up to ~8 minutes for retries, and the job itself is capped at 20/30
minutes instead of the 6 hour default. The retry is a fresh shallow fetch, so
it costs a few extra network calls only when the first attempt failed.

## R570-003: Call Health latency-limits E2E

`console/tests/call-health-browser.mjs` (CI `Console widths` job) now:

- calls `GET /api/observability/tool-group-latency-limits` and checks status
  200, `schemaVersion: 1`, at least 10 observations, 8 limits and 8 trend
  entries, and a valid direction;
- in each of the six languages waits for `[data-latency-limits-panel]`, checks
  the observations count matches the API, the localized heading is non-empty,
  8 `[data-latency-limit-row]` rows render, and the `evaluationP95Ms` row's
  `data-first-limit`, `data-last-limit` and `data-direction` match the API;
- performs a browser `fetch` of the endpoint and checks it returns the same
  last limit as the rendered panel.

`CallHealthView.tsx` adds `data-latency-limits-panel`, `data-latency-observations`
and per-row `data-latency-limit-row`, `data-first-limit`, `data-last-limit`,
`data-direction` attributes. The E2E passed locally against Chromium.

## R570-004: osiris_report regressions CSV and zero-base filter

`osiris_report` adds `format: 'regressions-csv'` returning RFC 4180 CSV with
header `metric,previousRound,currentRound,before,after,delta,deltaPct,zeroBase,growthFromZeroPct,direction`,
and the JSON output adds `regressionsCsv`. Every regression now carries
`zeroBase` and `growthFromZeroPct` (`delta * 100` when the previous value is 0,
otherwise null). New optional input `minZeroRegressionPct` filters zero-base
regressions by that growth percentage (`minRegressionPct` still applies to
non-zero bases). `tests/osiris-report.test.ts` covers zero-base rows, both
filters and CSV output; no network and no secrets.

## R570-005: remaining server helpers/middleware moved to server-core.ts

`console/server.ts` is now a 151-line entry/re-export module; the app factory,
middleware and helpers live in `console/server-core.ts` and the static
`createMcpAioApp` body is split across `src/server/routes/r569-routes-*.ts`.
`server.ts` keeps the `startServer()` bootstrap, imports the core dynamically
and re-exports the public API and types so tests and the launcher are unchanged.
`tests/server-source.ts` combines `server.ts`, `server-core.ts` and the route
modules for source-inspection tests.

Current build (metafile): `server.mjs` 3,924 B with 16,332 B static imports =
**20,256 bytes** static eager (from 2,479,936 in R569; target < 2,200,000). The
runtime chunk loaded by `createMcpAioApp` is a dynamic import.

## Gates and tests

- Local: `npx tsc --noEmit`, root `typecheck`, full `npm test` plan (149
  commands), `i18n:gate`, `i18n-build --check`, `security:scan`, `check:facts`,
  `verify:docs`, `verify:generated`, `context-cost-check`, root build,
  `build:server`, `check:screenshots`, `call-health-browser.mjs`.
- Budgets: `call-health` <= 139,799 B; `reflections` <= 150,363 B.

## CI and deploy

- CI run: `R570_CI_RUN`. Startup/memory gate: `R570_GATE_RUN`.
- Site deploy: Freebuff Sites `replaceChat` for https://mcp-aio.freebuff.site; live check: `R570_DEPLOY_CHECK`.
