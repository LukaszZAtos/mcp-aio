# R556 proof: per-scope budget forecast thresholds/alerts/CSV, gate expiry edit/bulk restore/filter, audit anchor/offline CLI/key history, header new-client alerts/histogram/compliance CSV

Date: 28 December 2026. Base: `main` after R555 (`4397319d`). Version unchanged (0.1.75).

## Scope

1. Budgets: per-scope (group/model/tool) forecasts in one trend view with configurable `forecastThresholdPct` (0–100, default 80, 400 `invalid-budget-forecast-threshold`), per-scope once-per-window trend alerts, forecast+alerts CSV (`mode=forecast`, RFC 4180, formula protection).
2. Gate: approval expiry editing without unapproval (`PATCH`, audit `trusted_description/extend`), bulk restore many with per-item results and partial failures, `expiringSoon` filter with configurable days.
3. Audit: signed hash-chain anchor saved to file and verifiable (API + CLI), offline CLI chain verification directly from JSONL, rotation history with automatic removal of expired old keys while history remains.
4. Headers: first mismatch per new client triggers one alert and one log line (deduplicated per client), trend histogram in the panel, compliance CSV export (`mode=compliance`).

## Regression tests (R556)

- `tests/r556-budget-scope-forecast-alert-csv.test.ts`: threshold validation/default/inheritance (400 `invalid-budget-forecast-threshold`), per-scope alerts once per window at configured thresholds (group triggers, model 50% stays quiet, tool triggers, repeats quiet), forecast unit differences at thresholds, static and Chromium three-scope trend view, API forecast thresholds for key/group/model/tool, forecast CSV scope filter and formula protection (`'=grp,"forecast"`, `'=forecast-label`) with `trend_alert=yes`, 400 invalid scope.
- `tests/r556-gate-expiry-edit-bulk-filter.test.ts`: PATCH extend/shorten/clear keeps hash/source/approved state and creates no pending, audits `extend` with before/after and direction; invalid/past and unknown rejected; `expiringSoon` default 7 days, custom 30 days, alias and 400 `invalid-expiry-window-days`; bulk restore 2 restored + 1 failed with per-item details and `restore`/`restore_batch` audits; Chromium checks expiry edit, expiring filter and checkbox bulk restore.
- `tests/r556-audit-anchor-chain-cli-history.test.ts`: keyring rotation history; expired old keys removed from active keyring while history stays and expiry marker prevents repeats; server prunes on first read and exposes history; signed anchor saved; API anchor verify valid; CLI `--chain` valid/invalid-hash/broken-link; CLI `--anchor` valid, wrong key `invalid-signature`, tampered `anchor-chain-invalid`, recomputed valid chain caught by `anchor-head-mismatch`; API anchor verify catches recomputed substitution and broken chain.
- `tests/r556-headers-new-client-histogram-csv.test.ts`: first mismatch per client yields one `clientAlerts` entry and one stderr structured log line, repeated mismatches stay deduplicated; second client alerts separately; per-method/tool/trend sums match requests; compliance CSV header/summary/method/tool/client rows, formula protection for `=formula-bad`, 400 `invalid-header-metrics-mode`; Chromium histogram bars match API trend buckets and CSV export downloads valid file.

## Results

- `NODE_OPTIONS=--max-old-space-size=6144 npx tsc --noEmit --pretty false` and root `npm run typecheck`: PASS (exit 0).
- Four R556 test files run individually and inside the full suite: PASS. Chromium headless shell was available locally; all four real browser checks passed (three-scope forecast trend view, expiry edit + expiring filter + checkbox bulk restore, histogram + compliance CSV download; the audit test is API/CLI only). CI console suites without Chromium use explicit source fallback paths.
- Full `npm test`: PASS, 124 commands in 747s (exit 0), including the four R556 test files and `tests/test-plan.test.ts`; earlier R555 keyring test assertion was updated for the new expired-key removal behavior.
- Gates: `npx tsx scripts/i18n-build.mts --check` PASS; `npm run i18n:gate` PASS; `npm run security:scan` PASS (high=0, poisoningBlocking=0); `node agent-env-mcp-server/scripts/verify-docs.mjs` PASS; `npm run check:facts` PASS (0.1.75, 399 tools in 53 groups, 88 test suites); `npm run verify:generated` PASS 22/22 fresh after build-id refresh; `node scripts/chunk-report.mjs --check-budget` PASS 53/53 routes and site budgets.
- Budgets: `call-health` 138850 B <= 139799 B PASS; `reflections` 144819 B <= 150363 B PASS.
- Hero/build/screenshots: `capture-hero.mjs` PASS (6 localized captures, commit 3544e36492e1); `node scripts/build-id.mjs --write` produced `e7b9650790d40efa`; root `npm run build` PASS; `npm run check:screenshots` PASS (shots from 3544e36492e1).
- Commits: `3544e364` feat R556; `88ba6ec5` chore(site) hero/build-id; `426a17ea` docs R556 evidence; `459ea93f` fix guard in R556 forecast test; follow-up docs commit adds the startup gate diagnosis. Version remains 0.1.75; no publish, tag or force push.
- CI on `main` for `459ea93f`: run `52265207074` — 32/32 jobs success (includes real Chromium and console suites; CI suites without Chromium used the fallback paths). A later docs-only commit run `52266681032` reached 31/32 success and its Documentation claims job stayed in `actions/checkout@v7` (runner checkout flake); a fresh docs commit re-runs CI without a rerun attempt.

## Blockers

- The `Server startup and memory gate` workflow remains intermittent on main (passed on R555, failed on earlier R553/R554 runs). On R556 run `52265206985` (job `161628435497`, Node v22.24.0, linux x64, 4 cpus) it failed only on cold start: `TIMING_METRIC gate=startup-memory-gate metric=coldStartMs samples=31 min=745.75 median=774.22 p95=818.12 max=834.08 value=774.22 limit=675 ok=FAIL`, while memory checks pass (`rssAfterStartMb=132.23 limit=218 ok=PASS`, `rssAfter100CallsMb=174.39 limit=270 ok=PASS`, `rssAfterFirstToolCallMb=151.78`). Not changed in R556; the main CI workflow passed 32/32.
