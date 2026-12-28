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

Pending final run.

## Blockers

None known yet.
