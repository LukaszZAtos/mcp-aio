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

- Local: `npx tsc --noEmit` (0), root `typecheck` (0), full `npm test` plan
  **149/149** commands PASS, `i18n:gate` (OK), `i18n-build.mts --check` (8893
  keys), `security:scan` (high=0, surfacePin=match, manifest=match),
  `check:facts`, `verify:docs`, `verify:generated` (22/22 fresh),
  `context-cost-check --live --write-hashes`, root `build`, `build:server`,
  `check:screenshots` (PASS), `call-health-browser.mjs` in six languages.
- Budgets: `call-health` 139,276 B <= 139,799 B; `reflections` 144,829 B <=
  150,363 B.
- Browser E2E local command passed: latency-limits API observations=10,
  limits=8, and panel rows in en/pl/de/es/fr/uk.
- Server build metafile: `server.mjs` 3,924 B + 16,332 B static imports =
  20,256 B eager; runtime core is dynamic.

## Commits

- `2676813f` feat(R570): typed route modules, CI checkout bounds, Call Health
  latency E2E, osiris regression CSV/zero-base filter, server-core split,
  regenerated schema/token/context artifacts, proof, CHANGELOG, docs and site
  copy in six languages.
- `8dc9d932` chore(R570): recaptured the six localized console overview
  screenshots after the Call Health data attributes changed the UI source.
- `e1c95de6` chore(R570): refreshed site build id
  `57844fb70dbbc0e9` after the screenshot commit.
- `4a70b067` fix(R570): copied `server-core.ts` into `console/Dockerfile`.
  The first CI run on `e1c95de6` (`52551050420`) failed only in the two Docker
  jobs (`Console container image`, `Host install matrix`) because the image
  build did not copy `server-core.ts`; adding the COPY line fixed both.

## CI and deploy

- Final code commit `4a70b067b1b6723c9ed57ba4dcfcaa4afe2904db`.
- CI run `52552457227`: **success**, 32/32 jobs green (includes `Real Chromium`
  20 min timeout + checkout retry, `Console container image` 30 min timeout +
  checkout retry, both Docker builds and `Operator console suites`).
- Server startup and memory gate run `52552457377`: success.
- Site version run `52552457389`: success; Lighthouse `52552457281`: success;
  Distribution `52552457264`: success.
- Freebuff Sites production deploy:
  - Site `3f6b2c1a-9d4e-4b7a-8c21-5e0d9a7b4c63`, production environment
    `cac1aa4b-a1eb-4990-b353-196df700a4a1`, manifest `deploy.json` (workspace
    root `dist/retro_terminal/index.js` + `dist/client` copied from
    `mcp-aio/dist` after `npm run build`).
  - First attempt (`r570-production-20261229-01`) refused with
    `site_deployed_from_another_chat` (chat `cd509e79-23b1-47eb-bbe6-60baf55afb75`,
    "Polskie znaki na stronie MCP: czcionki"). As explicitly requested, retried
    with `replaceChat` set to that id.
  - Deploy request `r570-production-20261229-02`, operation
    `db5b6137-af49-413b-b901-258f7691d90b`, state **succeeded**, created
    `2026-12-29T15:20:54.720Z`, completed `2026-12-29T15:20:57.990Z`.
- Live verification against https://mcp-aio.freebuff.site:
  - `scripts/check-site-build.mjs`: PASS; live build id
    `57844fb70dbbc0e9` equals source build id on `main` (`4a70b067`), live
    entry asset `/assets/index-CgSjMPSu.js` (HTTP 200).
  - `/fonts/jetbrains-mono-latin-ext.woff2`, `/fonts/jost-latin-ext.woff2`,
    `/fonts/source-serif-4-latin-ext.woff2`: HTTP 200,
    `content-type: font/woff2`, immutable cache.
  - Inline CSS in the live HTML has 3 `@font-face` entries referencing the
    three `*-latin-ext.woff2` files, 6 `unicode-range` declarations and
    `latin-ext` rules (`U+100-2BA,...`).
