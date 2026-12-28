# R555 proof: budget forecast/A-B CSV/trend alert, gate expiry/restore, audit hash chain/manifest/old-key expiry, header method trend/alert/suggestion

Date: 28 December 2026. Base: `main` after R554 (`508a8136`). Version unchanged (0.1.75).

## Scope

1. Budgets: exhaustion forecast from sampled history (last-period burn rate, ETA, ok/warning/critical and readable insufficient-data status), A/B comparison CSV export, once-per-window trend alert with structured log line. No new dependencies.
2. Description gate: optional approval expiry that returns expired entries to pending without a manual click, audits expiry, plus one-click restore of a previous approval with audit and unblocking.
3. Config audit: SHA-256 hash chain on entries with break/order tamper detection, signed package manifest of JSONL/CSV/XLSX verified by CLI, and automatic old-key expiry audit written once (no log flood).
4. Headers: per-method and per-tool compatibility metrics with time trend, alert threshold persisted and audited, and a manual log-only suggestion that appears only with real mismatches above threshold and never changes mode.

## Regression tests (R555)

- `tests/r555-budget-forecast-compare-alert.test.ts`: forecast unit (`critical` 120 calls/h, warning, ok, `insufficient-data` for 1 sample/0 samples/zero-span, latest period only), store `trendAlert` fires once per window and carries scope (`key`, `group:memory`), server comparison CSV A/B sums, RFC 4180/formula protection, `compare=1` alias and 400 `invalid-budget-comparison-period`; Chromium shows forecast status and downloads A/B CSV.
- `tests/r555-gate-expiry-restore.test.ts`: invalid/past `expiresAt` rejected 400, no-expiry approval remains approved, timed approval expires into pending `changed`, blocks the tool, writes one `trusted_description/expire` audit row (not repeated); restore returns previous hash/source `restore`, removes pending, unblocks the tool and writes `restore` audit; Chromium shows expiry input and Restore button and restores from panel.
- `tests/r555-audit-chain-manifest-expiry.test.ts`: valid hash chain, tampered entry -> `invalid-hash`, reordered/missing entry -> `broken-link`; signed manifest verifies with CLI `--manifest --dir` (`VALID ... files=3 chain=valid`), wrong key, file hash mismatch and missing file fail with clear INVALID errors; expired old-key transition writes one `key/expire_old_keys` audit row with before/after, marker persists in keyring, repeated reads/exports/restart do not repeat it.
- `tests/r555-headers-method-trend-alert.test.ts`: no mismatches => no alert/suggestion; threshold validation (`invalid-header-alert-threshold`) and audit; below-threshold mismatch => no suggestion; above-threshold => alert active, suggestion `switchToLogOnly: true` with reason/affectedMethods, `byMethod`/`byTool`/`trend` counts correct, mode stays `error`; log-only mode has `switchToLogOnly: false`; raising threshold removes suggestion; Chromium verifies method row, alert, suggestion, trend, threshold form and save.

## Results

- `NODE_OPTIONS=--max-old-space-size=6144 npx tsc --noEmit --pretty false` and root `npm run typecheck`: PASS (exit 0).
- Four R555 tests run individually and inside the full suite: PASS. Chromium headless shell was available locally; all four real browser checks passed (forecast + A/B download, gate expiry input + restore, header method/trend/threshold panel). CI console suites without Chromium use explicit source fallback paths.
- Full `npm test`: PASS, 120 commands in 619s (exit 0), including the four R555 test files and `tests/test-plan.test.ts`.
- Gates: `npx tsx scripts/i18n-build.mts --check` PASS; `npm run i18n:gate` PASS; `npm run security:scan` PASS (high=0, poisoningBlocking=0); `node agent-env-mcp-server/scripts/verify-docs.mjs` PASS; `npm run check:facts` PASS (0.1.75, 397 tools in 53 groups, 88 test suites); `npm run verify:generated` PASS 22/22 fresh after build-id refresh; `node scripts/chunk-report.mjs --check-budget` PASS 53/53 routes and site budgets.
- Budgets explicitly checked: `call-health` 138832 B <= 139799 B PASS; `reflections` 144806 B <= 150363 B PASS.
- Hero/build/screenshots: `capture-hero.mjs` PASS (6 localized captures, commit 19929e2d665c); `node scripts/build-id.mjs --write` produced `0d8c8b21e5cee921`; root `npm run build` PASS; `npm run check:screenshots` PASS (shots from 19929e2d665c).
- Commits: `19929e2d` feat R555; `45eb3d3c` chore(site) hero/build-id; `85bfb901` docs R555 evidence; follow-up docs correction for the startup gate note. Version remains 0.1.75; no publish, tag or force push.

## Blockers

- The `Server startup and memory gate` workflow failed on the earlier R553/R554 commits and was not changed in R555. Diagnosis from the R554 run log (`run 52244113821`, Node v22.24.0, linux x64, 4 cpus): `TIMING_METRIC gate=startup-memory-gate metric=coldStartMs samples=31 min=799.35 median=824.77 p95=838.33 max=863.86 value=824.77 limit=675 ok=FAIL`, while memory checks passed (`rssAfterStartMb=131.59 limit=218 ok=PASS`, `rssAfter100CallsMb=172.92 limit=270 ok=PASS`, `rssAfterFirstToolCallMb=151.27`). It fails only when the cold-start median exceeds the fixed 675 ms threshold. On the R555 run `52253807413` this workflow passed (conclusion success), so no R555 blocker remains.
