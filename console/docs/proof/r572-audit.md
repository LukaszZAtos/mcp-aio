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

- Local: `npx tsc --noEmit` (0), root `typecheck` (0), full `npm test` plan
  **152/152** commands PASS, `i18n:gate` (OK), `i18n-build --check` (8899 keys),
  `security:scan` (high=0, surfacePin=match, manifest=match), `check:facts`,
  `verify:docs`, `verify:generated` (22/22 fresh), `context-cost-check --check`
  (116 USD figures), root build, `check:screenshots` (PASS), `build:server`,
  budgets: `call-health` 139,270 B <= 139,799 B; `reflections` 144,823 B <=
  150,363 B.
- `r571-osiris-browser.mjs` passed in en/pl/de/es/fr/uk; `workflow-lint.mjs`
  and `checkout-timeout-sim.mjs` passed; server metafile: `server.mjs` 3,924 B,
  eager **20,256 B** (< 2.2 MB).

## Commits

- `02f4d13d` feat(R572): server-core observability/task helper split with typed
  `R569Deps` (`observability-helpers.ts`, `task-stall-helpers.ts`), R557
  response-based waits, six-language and preload checks in `check-site-build`,
  dedicated `console-integration` CI job and workflow-lint guard, tests,
  proof, CHANGELOG, docs, site copy in six languages and build id refresh.

## CI and deploy

- Final code commit `02f4d13dc16dd1d001bb7275ec8e20b05acf93b1`.
- CI run `52589099129`: **success**, **34/34 jobs green**, including the new
  `Console audit integration` job, `Workflow lint`, `Real Chromium`, `Console
  container image` and `Console widths (1/4)`.
- Server startup and memory gate `52589099306`: first attempt failed
  `TOOL_GROUP_LATENCY threshold=environmentP95Ms actualMs=201.39 limitMs=140`
  (all other checks passed: raw compile 97.26 ms, cached 50.92 ms, cold start
  354.63 ms, memory within limits, 7/8 latency thresholds). Gate integrity
  blocks reruns, so a fresh gate attempt runs on the proof commit.
- Site version `52589099143`, Lighthouse `52589099013`, Distribution
  `52589099972`, Site images `52589099050`: success.
- Freebuff Sites production deploy:
  - Site `3f6b2c1a-9d4e-4b7a-8c21-5e0d9a7b4c63`, production environment
    `cac1aa4b-a1eb-4990-b353-196df700a4a1`, manifest `deploy.json`, `replaceChat`
    `cd509e79-23b1-47eb-bbe6-60baf55afb75` as requested.
  - Request `r572-production-20261229-01`, operation
    `696aac96-55de-4c4f-80da-c0d0d9244244`, state **succeeded**, created
    `2026-12-29T19:01:28.134Z`, completed `2026-12-29T19:01:31.503Z`.
- Live verification against https://mcp-aio.freebuff.site:
  - `scripts/check-site-build.mjs`: **PASS**, live build id
    `a92f372175856834` equals main source build id, live entry asset
    `/assets/index-7E5m_TsD.js`.
  - All six language pages `?lang=en|pl|de|es|fr|uk` answer HTTP 200 with the
    same build id and matching `<html lang>` (`pl` checked `<html lang="pl">`).
  - Font preload link `<link rel="preload" href="/fonts/jost-latin.woff2"
    as="font" type="font/woff2" crossorigin />`; file HTTP 200,
    `content-type: font/woff2`, 26,576 B.
  - `jetbrains-mono-latin-ext.woff2` (11,624 B), `jost-latin-ext.woff2`
    (17,104 B), `source-serif-4-latin-ext.woff2` (100,872 B): HTTP 200,
    `content-type: font/woff2`; inline CSS has 3 `*-latin-ext.woff2`
    references, 6 `unicode-range` and 3 `@font-face` rules with `U+100-2BA`.
