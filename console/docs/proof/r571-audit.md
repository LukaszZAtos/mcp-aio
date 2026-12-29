# R571 proof: server-core split and typed helpers, osiris-lite Audit CSV E2E, workflow lint and checkout timeout simulation, live font/CSS check

Date: 2026-12-29. Base commit: `6f853303` (R570). Version unchanged: `0.1.75`.

## R571-001: server-core split, import boundaries and no loose any

`console/server-core.ts` drops from 10,307 to **9,546 lines**. Three coherent
modules moved out of it:

- `console/src/server/request-middleware.ts` (571 lines): request guard,
  bounded body parser, gzip static assets, content type helper and startup
  diagnostics; exports `SUPPORTED_REQUEST_ENCODINGS`,
  `REQUEST_BODY_JSON_LIMIT_BYTES`, `REQUEST_BODY_FORM_LIMIT_BYTES`,
  `createRequestGuard`, `createRequestBodyParser`, `gzipAssets`,
  `contentTypeFor`, `startupDiag`.
- `console/src/server/health-helpers.ts` (145 lines): MCP client creation,
  feedback read-view marking, profile-token-cost artifact reader, changed-since
  ref validation, code-health files set and unavailable code-health actions.
- `console/src/server/http-lifecycle.ts` (107 lines): HTTP server request
  limits, listen with upstream reprobe, bind host and static client serving.

`server-core.ts` re-exports the public helpers for `server.ts`, imports the
modules statically and keeps the 43 route modules as dynamic imports. The last
loose `any` in `server-core.ts` is gone: the retention prune callback now uses
`RetentionPruneRunInput` and the wrapper is typed with `Parameters`-style
tuple. `npx tsc --noEmit` passes; the only remaining `any` matches in
`server-core.ts` are inside comments.

New `console/tests/r571-module-boundaries.test.ts` checks module existence and
minimum size, expected exports, no imports back to `server-core.ts`/`server.ts`,
no route-module imports, no `@ts-nocheck`, no loose `any` lines and the 43
dynamic route registrations. Server build with `BUILD_METAFILE=1`: `server.mjs`
3,924 B + static imports = **20,256 B** eager (< 2.2 MB), core loaded by dynamic
import.

## R571-002: Audit osiris-lite regression CSV E2E and minZeroRegressionPct validation

- `agent-env-mcp-server/src/tools/audit.ts` extracts the exported
  `runOsirisReport(args)` builder used by both the MCP tool and the console
  route (tool schema and output unchanged; `tests/osiris-report.test.ts`
  passes).
- New route `GET /api/audit/osiris-regressions.csv` (scope `traces:read`,
  module `r569-routes-19271.ts`) reads only `<AGENT_ENV_HOME>/osiris-lite`,
  validates `minZeroRegressionPct` (0..100000, numeric) with HTTP 400 on invalid
  input, and returns RFC 4180 regressions CSV with
  `Content-Disposition: attachment; filename="osiris-regressions.csv"`.
- `console/src/views/AuditView.tsx` gains an osiris-lite panel with a
  `minZeroRegressionPct` input; invalid values (-5, 100001, abc) show a
  localized error, mark `aria-invalid=true` and disable the download button.
  The download uses the in-memory bearer token and saves the CSV file.
- New browser E2E `console/tests/r571-osiris-browser.mjs` passes in en/pl/de/es/fr/uk:
  server validation 400 for invalid values, filter at 250 excludes zero-base
  `read5` (growth 200), download filename, CSV header
  `metric,previousRound,currentRound,before,after,delta,deltaPct,zeroBase,growthFromZeroPct,direction`
  and zero-base row `read5,30,31,0,2,2,,true,200,higher-is-worse` at 150; wired
  into CI `Console widths` shard 1.

## R571-003: Workflow lint job and checkout timeout simulation

`.github/workflows/ci.yml` adds job `workflow-lint` (**Workflow lint**):

- `node console/scripts/workflow-lint.mjs` checks the `Real Chromium` and
  `Console container image` jobs for 1..30 minute job timeouts, bounded checkout
  step (`id: checkout`, `actions/checkout@v7`, `timeout-minutes: 4`,
  `continue-on-error: true`), retry step (`if: steps.checkout.outcome ==
  'failure'`, `timeout-minutes: 8`, bash) with 4 attempts, `timeout 120 git
  fetch --depth=1 origin "$GITHUB_SHA"`, forced `FETCH_HEAD` checkout, linear
  `sleep $((attempt * 10))` backoff and final exit 1; also checks no
  `actions/checkout` older than v7.
- `node console/tests/checkout-timeout-sim.mjs` extracts the real retry shell
  block from `ci.yml` and runs it against a local bare git repo with a git shim
  that hangs on the first fetch (shortened to 0.4 s timeout) and a sleep shim
  that records backoff values. It proves recovery after one timeout (2 attempts,
  backoff 10 s) and failure after 4 timeouts (10/20/30/40 s, exit 1) for both
  jobs. Both commands are in the plan (152 commands) and pass locally.

## R571-004: check-site-build verifies font content-type and latin-ext CSS

`scripts/check-site-build.mjs` now fetches the live HTML plus inline/linked CSS
and verifies:

- all three `*-latin-ext.woff2` files (`jetbrains-mono-latin-ext.woff2`,
  `jost-latin-ext.woff2`, `source-serif-4-latin-ext.woff2`) are referenced in
  `@font-face` CSS rules with `unicode-range` covering `U+100-2BA`;
- each font answers HTTP 200 with `content-type: font/woff2` and a non-empty
  body.

A broken content type or missing CSS rule fails the check even with
`--allow-stale` (stale build drift is separate from broken assets). New
`console/tests/r571-site-check.test.ts` runs a local mock HTTP server and proves
PASS, wrong content-type rejection and missing-CSS rejection without network.

## Gates and tests

- Local: `npx tsc --noEmit` (0), root `typecheck` (0), full `npm test` plan
  **152/152** commands PASS (one timing-sensitive R557 header test passed on
  rerun under load), `i18n:gate` (OK), `i18n-build.mts --check` (8899 keys),
  `security:scan` (high=0, surfacePin=match, manifest=match), `check:facts`,
  `verify:docs`, `verify:generated` (22/22 fresh), `context-cost-check --check`
  (116 USD figures), root build, `check:screenshots` (PASS), budgets:
  `call-health` 139,270 B <= 139,799 B; `reflections` 144,823 B <= 150,363 B.
- Browser E2E `r571-osiris-browser.mjs` passed in en/pl/de/es/fr/uk with
  downloads, header, zero-base row and validation.
- Server build metafile: `server.mjs` 3,924 B, inputs 2, eager **20,256 B**
  (< 2,200,000 B target).

## Commits

- `c88e587b` feat(R571): server-core split into three helper/middleware modules
  and typed retention prune callback, exported `runOsirisReport` with Audit
  CSV route, Audit view panel and six-language browser E2E, Workflow lint job
  with checkout timeout simulation, check-site-build font/CSS checks, tests,
  proof, CHANGELOG, docs and site copy in six languages, build id refresh.
- `e421e3d7` chore(R571): recaptured the six localized console overview
  screenshots after the Audit view changed.
- `5d4ea7c2` chore(R571): refreshed site build id `dfee4ec8af4eb08e`.

## CI and deploy

- Final code commit `5d4ea7c22592693b8d7797dd5700c9bbbfdcbd10`.
- CI run `52569504679`: **success**, **33/33 jobs green**, including the new
  `Workflow lint` job, `Real Chromium`, `Console container image` and
  `Console widths (1/4)` with the new Audit CSV browser step.
- Server startup and memory gate run `52569504766`: success.
- Site version run `52569504746`, Lighthouse `52569504674`, Distribution
  `52569504725`, Site images `52569504675`: success.
- Freebuff Sites production deploy:
  - Site `3f6b2c1a-9d4e-4b7a-8c21-5e0d9a7b4c63`, production environment
    `cac1aa4b-a1eb-4990-b353-196df700a4a1`, manifest `deploy.json` (root
    `dist` copied from `mcp-aio/dist` after `npm run build`).
  - Request `r571-production-20261229-01` with `replaceChat`
    `cd509e79-23b1-47eb-bbe6-60baf55afb75` as explicitly requested; operation
    `701215b6-6d5c-45e7-bce3-f0ba1bb211b0`, state **succeeded**, created
    `2026-12-29T17:01:11.461Z`, completed `2026-12-29T17:01:16.544Z`.
- Live verification against https://mcp-aio.freebuff.site:
  - `scripts/check-site-build.mjs`: **PASS**, live build id
    `dfee4ec8af4eb08e` equals main source build id, live entry asset
    `/assets/index-C-fP7nhG.js`.
  - `/fonts/jetbrains-mono-latin-ext.woff2` (11,624 B),
    `/fonts/jost-latin-ext.woff2` (17,104 B) and
    `/fonts/source-serif-4-latin-ext.woff2` (100,872 B): HTTP 200,
    `content-type: font/woff2`.
  - Live inline CSS has 3 `*-latin-ext.woff2` references, 6 `unicode-range`
    declarations and 3 `@font-face` rules with `U+100-2BA`; `check-site-build`
    reports 3 verified rules.
