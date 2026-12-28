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

Pending final run.

## Blockers

Pending CI and diagnosis of the pre-existing Server startup and memory gate workflow.
