# R572 proof: observability/task helper modules, R557 response waits, six-language site check and dedicated integration CI job

Date: 2026-12-29. Base commit: `e6d62087` (R571). Version unchanged: `0.1.75`.

## R572-001: server-core observability and task helpers split

`console/server-core.ts` drops from 9,546 to **9,059 lines**. Two factory modules
moved out with typed `R569Deps` interfaces (no loose `any`):

- `console/src/server/observability-helpers.ts` (215 lines):
  `createObservabilityHelpers(deps: R569Deps)` returns `readSlaDigestHistory`,
  `saveSlaDigestHistory`, `readEffectivenessAlertHistory`,
  `maybeEmitEffectivenessAlert`, `maybeEmitSlaDigest`. `R569Deps` declares typed
  `stores: UnifiedStores`, `slaDelivery: SlaDeliveryService`,
  `maxHistoryFileBytes: number` and `listTasksWithTrends` signature.
- `console/src/server/task-stall-helpers.ts` (352 lines):
  `createTaskStallHelpers(deps: R569Deps)` returns `readOsirisStallHistory`,
  `readOsirisStallHistoryMeta`, `maybeEmitOsirisStalled`; exports stall
  constants and typed `stores`, `slaDelivery`, `maxHistoryFileBytes`,
  `osirisStallAlertFile`.

`console/tests/r571-module-boundaries.test.ts` now checks all five helper
modules (R571 three plus these two), typed `R569Deps` fields, no imports back
to `server-core.ts`/`server.ts`, no route imports, no `@ts-nocheck`, no loose
`any`, `server-core.ts` below 9,200 lines and the 43 dynamic route imports.
Server metafile build: `server.mjs` 3,924 B, eager **20,256 B** (< 2.2 MB).

## R572-002: R557 browser test waits on responses

`console/tests/r557-headers-new-client-threshold-histogram-range-methods-csv.test.ts`
no longer polls `metricsRequests` or config 60 times with 100 ms sleeps. Range
selects use `page.waitForResponse` for `/api/mcp/headers/metrics?trendMinutes=15|240`,
assert HTTP 2xx and wait for `[data-histogram-bar]`; threshold save waits for the
`PUT /api/mcp/headers/config` response and asserts the response body plus the
stored config. Test passes in Chromium.

## R572-003: check-site-build language pages and font preloads

`scripts/check-site-build.mjs` adds `checkLanguagePages`:

- fetches `?lang=en|pl|de|es|fr|uk` on the live site (or `SITE_URL`);
- requires HTTP 200 and the same live build id on every page;
- requires `<html lang="...">` to match the requested language;
- requires a font preload link (`rel="preload" as="font"
  type="font/woff2" crossorigin`) with a `/fonts/*.woff2` href;
- fetches the preloaded font and requires HTTP 200, `content-type: font/woff2`
  and a non-empty body.

New local mock tests in `tests/r571-site-check.test.ts` cover PASS with all six
pages and preload font, wrong content-type rejection, missing latin-ext CSS
rule rejection and missing preload rejection. Live R571 page passes the new
checks (en/pl/de/es/fr/uk same build, preload `/fonts/jost-latin.woff2` 26,576 B
`font/woff2` with the old build).

## R572-004: dedicated Console audit integration CI job

`.github/workflows/ci.yml` removes the Audit osiris browser step from the
`widths` shard 1 and adds job `console-integration` (**Console audit
integration**, 20 min timeout): installs npm dependencies, builds the client,
installs Chromium with the pinned Playwright version, runs
`npx tsx tests/r571-site-check.test.ts` and `node tests/r571-osiris-browser.mjs`.
`console/scripts/workflow-lint.mjs` checks the new job, its timeout and both
commands, and checks that `widths` no longer runs either test.

## Gates and tests

- Local: `npx tsc --noEmit`, root `typecheck`, full `npm test` plan (152/152
  commands), `i18n:gate`, `i18n-build --check`, `security:scan`, `check:facts`,
  `verify:docs`, `verify:generated`, `context-cost-check`, root build,
  `check:screenshots`, `build:server`, budgets `call-health` <= 139,799 B and
  `reflections` <= 150,363 B, `r571-osiris-browser.mjs`, `r571-site-check.test.ts`,
  workflow lint and checkout timeout simulation.
- Results: `R572_GATES`.

## Commits

- `R572_COMMITS`.

## CI and deploy

- Final code commit: `R572_COMMIT`.
- CI run: `R572_CI_RUN`; startup/memory gate: `R572_GATE_RUN`.
- Freebuff Sites production deploy: `R572_DEPLOY`; live check: `R572_LIVE`.
