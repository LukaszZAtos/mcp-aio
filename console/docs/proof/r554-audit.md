# R554 proof: budget history CSV and A/B comparison, bulk unapprove and gate history, verify CLI and key rotation panel, header metrics and log-only expiry

Date: 28 December 2026. Base: `main` after R553 (`1b7ce14d`). Version unchanged (0.1.75).

## Scope

1. Budgets: scoped history samples kept across periods with per-sample deltas; CSV export with scope/time filters, RFC 4180, formula protection and header-only empty export; two-period A/B comparison chart in the Costs budget editor without new dependencies.
2. Description gate: bulk unapprove of checked approved entries with one confirmation and unapproved/skipped counts; approval and unapproval history with time, actor, subject kind and filters.
3. Config audit: `verify:config-audit` CLI for JSONL/CSV/XLSX with direct key or keyring and readable exit codes; signing key rotation from the console panel with transition window and audit of every change (no secrets).
4. Headers: client compatibility metrics in the console from request counters; validated log-only window (`AGENT_ENV_MCP_HEADER_MISMATCH_LOG_ONLY_UNTIL` alias) with automatic return to `error` and one audited expiry row.

## Regression tests (R554)

- `tests/r554-budget-history-csv.test.ts`: store history across day rollover, delta sums in `summarizeBudgetRange`, CSV scope filter (`group` with formula name), inclusive time filter, RFC 4180 quoting, formula protection for `=budget-label` and `=grp,"q"`, header-only empty export, 400 invalid scope/time; Chromium UI renders comparison panel, two series A/B, period B sum and period A input.
- `tests/r554-gate-bulk-history.test.ts`: batch with `memory_get` + missing `r554_missing_tool` gives `unapprovedCount: 1`, `skippedCount: 1`, pending `changed` entry and `unapprove_batch` audit row with counts; history API has `approve` and `unapprove_batch`; Chromium checks `data-approved-checkbox="tool:memory_get"`, modal confirm, `Unapproved: 1, skipped: 0` feedback, both history actions and action filter.
- `tests/r554-audit-cli-rotation.test.ts`: store keyring rotation `k1` → `k2` with transition and `kgen`/`k3`; new export signs with active key; old key verify returns `acceptedOldKey: true`; generated secret never in audit; CLI verifies JSONL and XLSX with keyring (exit 0 `VALID`), bad signature and unknown keyId (exit 1 `INVALID` with `invalid-signature` / `unknown-key-id`), missing file (exit 2); Chromium rotates `k-ui` from the signing panel and audit records `key/rotate` without secrets.
- `tests/r554-headers-metrics-expiry.test.ts`: invalid/past `logOnlyUntil` and `logOnlyUntil` with `error` rejected 400; metrics count matching/mismatch/headerless requests and per-client rows; future window allows mismatch, metrics count `logOnlyAllowed`, after expiry mode returns to `error`, one `flag/auto_expire` audit row with before/after persisted once, later mismatch returns 400; Chromium shows mismatch count, client row, window input and saves a future window then returns to error.

## Results

Pending final run.

## Blockers

None.
