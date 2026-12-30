# R574 proof: server-core below 5,000 lines, mock-live proof-and-live test, preload/cache site checks and persistent latency history

Date: 2026-12-30. Base commit: `1f3d76a3` (R573 proof final). Version unchanged: `0.1.75` (no release, publish or tag). Build id refreshed to `2fa638ca4e76dd3d`.

## R574-001: server-core below 5,000 lines

`console/server-core.ts` drops from 6,864 to **4,998 lines**. Five new factory
modules take typed `R569Deps` (no loose `any`, no imports back to
`server-core.ts`/`server.ts`, no route imports):

- `console/src/server/task-observability-helpers.ts` (685 lines):
  `createTaskObservabilityHelpers(deps)` with deps `stores`,
  `ownerAccessFor`; task schema/catalog, age and surface pin, task trend /
  regression / summary / verified / queue rows, observability row collection,
  recommendation filter/export/page helpers, effects and SLA digest helpers,
  task OTel emission and recommendation export limit/cursor message.
- `console/src/server/header-compatibility-helpers.ts` (610 lines):
  `createHeaderCompatibilityHelpers(deps)` with deps `stores`,
  `externalMcpSessions`; header compatibility metrics, breakdown aggregation,
  row helpers by tool/method/client, env mode/log-only window helpers and
  `resolveHeaderMismatchRuntime`.
- `console/src/server/retention-audit-helpers.ts` (403 lines):
  `createRetentionAuditHelpers(deps)` with deps `stores`,
  `parseRetentionTimeValue`; XLSX export builder (`deflateRawSync`,
  `createHash`, CRC32, sheet/chart XML), view payload/read/write, changes by
  actor, trend/period sheets, annotation/share-link read/write, share
  HMAC tokens and anomaly detection.
- `console/src/server/token-budget-helpers.ts` (127 lines):
  `createTokenBudgetHelpers(deps)` with dep `stores`;
  `buildTokenBudgetRows` and `tokenBudgetsPayload` using the existing
  budget-history forecast and token-period-budget imports.
- `console/src/server/config-audit-helpers.ts` (166 lines):
  `createConfigAuditHelpers(deps)` with deps `stores`,
  `notifyAlertResourceUpdated`; `collectProductReportWithAlerts`,
  `recordConfigAudit`, `reconcileGateExpiry`, `reconcileOldKeyExpiry`.

Factory calls are placed before their first route registration to avoid
temporal dead-zone use of hoisted declarations. `tests/r571-module-boundaries.test.ts`
now covers all 13 helper/middleware modules, typed `R569Deps` fields, the
< 5,000-line limit, 43 dynamic route imports, no `@ts-nocheck` and no loose
`any`. `tests/self-improvement.test.ts` server helper set includes the five
new files. Server build: `server.mjs` 3,924 B, eager graph **20,256 B**
(< 2.2 MB).

## R574-002: mock-live site-version proof-and-live test

`console/scripts/check-proof-freshness.mjs` now also requires the newest proof
to record results, not just the code hash:

- a line with `CI` and a success word (`success`, `succeeded`, `successful`,
  `passed`, `passing`, `green`) — otherwise fails with
  `has no successful CI result line`;
- a line with `deploy`/`deployment` and a success word — otherwise fails with
  `has no successful deploy result line`.

New `console/tests/r574-site-version-mock-live.test.ts` runs the same two steps
as the site-version `proof-and-live` job: first `check-proof-freshness.mjs`
against a temp git repo, then `scripts/check-site-build.mjs --expected
testbuild` against a local HTTP mock site. It proves PASS and rejects a
mismatched build id (`does not match main build`), a 404 language page (HTTP
404) and a wrong `<html lang>` on the fr page. `tests/r573-proof-freshness.test.ts`
now proves missing CI result and missing deploy result both fail before the
complete R2 proof passes.

## R574-003: preload/modulepreload and cache header site checks

`scripts/check-site-build.mjs` on all six language pages (`en`, `pl`, `de`,
`es`, `fr`, `uk`):

- checks every `<link rel="preload">` and `<link rel="modulepreload">` asset:
  HTTP 200, non-empty body, and content type matching `as`/extension
  (JavaScript for scripts/modulepreloads, `text/css`, `font/woff2`,
  `image/*`). A responsive hero preload without `href` is checked through all
  `imagesrcset` candidates; font preload still requires `as="font"`,
  `type="font/woff2"` and `crossorigin`;
- requires every hashed `/assets/*` response to have `cache-control` with
  `immutable` and `max-age >= 31536000`;
- requires HTML pages (`/` and all language pages) to have no long cache:
  `cache-control` must be present, not contain `immutable`, and have
  `max-age=0` or `no-cache`/`no-store` (production's `max-age=0, s-maxage=60`
  passes);
- deduplicates preload/modulepreload fetches and logs
  `preload assets: N preload/modulepreload asset link(s)` and
  `cache headers: ...`.

`console/tests/r571-site-check.test.ts` fixture now serves hashed preload CSS,
image, hero `imagesrcset` AVIF and JS assets with cache headers, plus six language pages with HTML
cache headers; new modes prove bad HTML cache (`public, max-age=3600`), bad
hashed-asset cache (missing immutable/long max-age) and bad preload content
type (CSS served as JS) fail.

## R574-004: persistent latency spike/retry history

New `console/scripts/tool-group-latency-history.json` is a trimmed repo
history file (`maxEntries: 50`) seeded from the three R573 gate runs
(`environmentP95Ms` 61.82 / 67.17 / 52.93, spikes/retries 6/6, 15/15, 7/7
counted from `TOOL_GROUP_LATENCY_RETRY` lines). New
`console/scripts/tool-group-latency-history.mts` provides
`parseLatencyHistory`, `appendLatencyHistory`, `latencyHistoryReport` and the
50-entry/10-report constants.

`console/scripts/tool-group-latency.mts` counts detected spikes and retries for
group probes, appends the current run summary (`run`, `generatedAt`,
`environmentP95Ms`, `verdict`, `failedChecks`, `spikes`, `retries`), trims the
history to 50 entries, writes the repo file (or `--history-file` override),
prints `TOOL_GROUP_LATENCY_HISTORY` summary plus the last 10
`TOOL_GROUP_LATENCY_HISTORY_RUN` lines with spike/retry counts, and includes
the last-10 report in the JSON artifact. No latency limit constant is raised
or hand-edited; limits remain data-derived from the 10-run window. New
`tests/r574-latency-history.test.ts` covers trimming, 10-run report totals,
seeded R573 rows and script wiring. Test plan is **156 commands**.

## Gates and tests

- Local: `npx tsc --noEmit` (console, 0), root `typecheck` (0), full test plan
  **156/156** commands PASS, `i18n:gate` (OK), `i18n-build --check` (8899 keys,
  0 gaps), `security:scan` (high=0, surfacePin=match, manifest=match),
  `check:facts` (0.1.75, 398 tools in 53 groups), `verify:docs` (0 after proof),
  `verify:generated` (22/22 fresh after build-id write), `context-cost-check
  --check` (116 USD figures), root build, `check:screenshots` (PASS),
  `build:server`, console build and `chunk-report --check-budget` 53/53 PASS.
- Budgets: `call-health` 139,270 B <= 139,799 B; `reflections` 144,823 B <=
  150,363 B. Eager graph: `server.mjs` 3,924 B + static imports = **20,256 B**
  (< 2.2 MB).
- Local results: console tsc 0; root typecheck 0; full test plan 156/156;
  `i18n:gate` OK; `i18n-build --check` 8899 keys, 0 gaps; `security:scan`
  high=0, surfacePin=match, manifest=match; `check:facts` 0.1.75/398 tools;
  `verify:docs` PASS; `verify:generated` 22/22 fresh; `context-cost-check
  --check` 116 USD figures; root build PASS; `check:screenshots` PASS;
  console build + `chunk-report --check-budget` 53/53 PASS; `build:server`
  PASS; `workflow-lint.mjs` PASS.

## Commits

- `R574_COMMITS`.

## CI and deploy

- Final code commit: `R574_COMMIT`.
- CI run: `R574_CI_RUN`; startup/memory gate: `R574_GATE_RUN`.
- Freebuff Sites production deploy: `R574_DEPLOY`; live check 6 languages: `R574_LIVE`.
