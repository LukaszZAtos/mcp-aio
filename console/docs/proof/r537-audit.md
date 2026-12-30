# R537 archive rotation/restore, prune audit UI, signed recursive verifier, cursor v3 and browser E2E - proof

Round R537 on top of R536 (`45adcf69`). No npm publish, tag, force push,
version bump or threshold/budget change.

## 1. Findings, fixes and regression tests

| # | Finding | Fix | Regression test |
| --- | --- | --- | --- |
| 1 | `observability-tasks-archive/*.jsonl` grew without limit; dropped tasks could not be read or restored with filters, and rotations had no audit trail. | New `task-archive.ts` stores `YYYY-MM-DD.jsonl` segments then `YYYY-MM-DD.partN.jsonl`; `AGENT_ENV_TASK_ARCHIVE_MAX_BYTES` (default 20 MiB) and `AGENT_ENV_TASK_ARCHIVE_MAX_FILES` (default 90) bound the archive. Rotation removes the oldest files until limits are met but never the newest; each rotation emits `observability.retention.archive.rotated` with reason, limits and removed files. `ObservabilityTaskStore.prune` returns `archiveRotations`; retention policy/health expose archive limits and `overLimit`. Added `GET /api/observability/retention/tasks-archive` (from/to/owner/limit<=500/offset) and `POST .../restore` (dryRun default true, refreshUpdatedAt default false, 500 matched), plus `npm run restore:tasks-archive -- --dir ... --from ... --to ... --owner ... [--restore <file>] [--dry-run] [--refresh-updated-at] [--json]`. | `trace-anomaly.test.ts` R537: maxFiles rotation keeps the newest two files and reports removed files/callback, byte split/removal, filtered owner/time reads, restore dry/real/duplicate/invalid, CLI restore exit 0 and bad range exit 2. `console-views.test.ts` R537: archive list/restore filters and 400 codes, operator authz. |
| 2 | Prune history had no UI list; operators had to inspect `events.jsonl`; orphan report was only visible in the prune JSON. | Added `GET /api/observability/retention/audit` (from/to/actor/dryRun/page/limit<=100, newest first, pagination) and `GET /api/observability/retention/orphans?format=csv|json` with download headers. `RecommendationEffectiveness` renders audit rows with timestamp, actor, dryRun, counts and changed states, actor/dryRun/from/to filters, apply/reset and prev/next paging, plus CSV/JSON orphan download links and archive limits. | `console-views.test.ts` R537: audit filters by dryRun/actor/time, newest-first paging, 400 range/dryRun/paging/authz; orphan CSV header/content, JSON count, 400 format; UI data-attribute markers. `tests/retention-prune-browser.mjs` E2E verifies dry-run -> confirm -> real prune, archive check, orphan downloads and audit filtering. |
| 3 | Directory verifier was flat-only, followed symlinks outside the root and wrote an unsigned report. | `verifySlaExportDirectory` now accepts `{ recursive, includeNonstandard }`; default scans only root `slaexp_<16hex>.json`, options scan nested/renamed exports. Symlinks are checked with `realpath` containment; links resolving outside the root are skipped with reason `symlink_outside_directory`, directory symlinks are not traversed. Results include `exportFileSha256`. Reports are signed with Ed25519 (`integrity: { algorithm: 'sha256', reportHash, signature: { algorithm: 'Ed25519', keyId, publicKeyFingerprint, publicKeyPem, signature, signedAt } }`), using `--key <pem>` or `SLA_EXPORT_REPORT_SIGNING_KEY`; without a key an ephemeral key is embedded for offline verification. CLI adds `--recursive`, `--include-nonstandard`, `--key`; the report itself is excluded from scanning. | `trace-anomaly.test.ts` R537: signed default report and CLI JSON verify, tampered report hash mismatch, `exportFileSha256`, recursive/include-nonstandard counts 2/3/2/4, outside symlink skipped, CLI options and caller key identity. |
| 4 | Recommendation cursor `filtersHash` did not bind `limit`/`offset`, so page-size changes mixed paging contexts silently. | Cursor format bumped to v3 `{ v: 3, asOf, filtersHash, limit, offset, key }`; `filtersHash` includes `limit`/`offset`. Page-size change on a v3 cursor returns 400 `INVALID_RECOMMENDATION_CURSOR_CONTEXT` unless `allowPageSizeChange=1|true` is explicit; the new cursor records the new page size. Legacy v2 tokens (legacy hash without paging) are still accepted and the next cursor is v3; v1/v99 and invalid paging remain 400. `page` + `after` still returns `INVALID_RECOMMENDATION_PAGING`. | `trace-anomaly.test.ts` R537: v3 paging reject/allow, legacy v2 parse/accept/upgrade/filter mismatch, invalid paging. `console-views.test.ts` R537: strict page-size change 400, `allowPageSizeChange=true|1` 200 with new limit/hash, bad flag 400, legacy v2 upgrade and wrong-hash reject, list route strict change 400. |
| 5 | No browser E2E covered the operator dry-run -> confirmation -> real prune flow. | Added `console/tests/retention-prune-browser.mjs`: seeds old task and orphan, clears the temp home at the end, drives dry-run/confirm/real prune in the real UI, checks archive file, orphan CSV/JSON downloads and audit history/filter. Added as a CI widths-job step next to `call-health-browser.mjs`. | E2E script (run by CI; local run depends on Chromium availability). |

Errors fixed while testing: the verifier stdout JSON previously added
`reportFile` after signing, so the printed report failed its own hash check;
`reportFile` is now signed with the report. Export validation order was
restored so `page` + `after` reports `INVALID_RECOMMENDATION_PAGING` before
v3 page-size context checks. The browser E2E exposed that orphan download
anchors used a bare URL without the in-memory bearer token (401); the panel
now downloads CSV/JSON through an authenticated fetch + blob and the E2E
clicks both links and validates the downloaded files. The E2E seeds the old
task after the server startup SLA watch pass, otherwise that watch prunes it
before the UI dry-run can show it.

## 2. Limits

- Archive retention keeps the newest files/bytes; a single task line larger
  than `maxBytes` is still kept as the newest file. Rotation events are
  emitted synchronously through the store callback and recorded by the runtime
  event store; rotations triggered without a configured event sink only return
  `archiveRotations` from prune.
- Restore processes at most 500 archive entries per API request; entries with
  existing ids are skipped, invalid records reported; dry-run defaults to true.
- Audit history scans up to 20 event pages (100 each) per request and filters
  actor/dryRun/time in memory; pagination is page/limit, not a stable cursor.
- Directory verification skips symlinked directories and outside-root links;
  in-root file symlinks are verified by target content. Signing keys supplied
  through the environment must encode newlines as `\n`; ephemeral keys change
  identity per run.
- Cursor snapshot still freezes `asOf` and paging context; late events older
  than `asOf` can affect a snapshot. `allowPageSizeChange` is an explicit
  opt-in and does not relax filter/window binding.

## 3. Verification

- Console `trace-anomaly.test.ts` PASS; `console-views.test.ts` PASS;
  `route-authz-audit.test.ts` PASS (382 mutating routes: 308 gated, 74
  exemptions with 74 contracts); `mcp-surface-docs.test.ts` PASS;
  `tool-descriptions-scan.test.ts` PASS (399 tools, 0 findings).
- Console/root `tsc --noEmit` PASS; console `npm run build` PASS and chunk
  budget 53/53 PASS (call-health 138,044 B <= 139,799 B; default overview
  130,656 B <= 333,587 B).
- `i18n:gate` PASS; `i18n-build.mts --check` PASS (8,362 keys, 0 gaps);
  `security:scan` PASS (high=0, surface pin/manifest match); `check:facts` PASS
  (0.1.75, 399 tools, 53 groups); `verify:docs` PASS; root `npm run build` PASS
  (including check-budget); `build-id --write/--check` PASS (pre-hero
  `32c215e3e678998f`); `check-screenshots --check` PASS before hero refresh.
- `node --check tests/retention-prune-browser.mjs` PASS. Local Chromium was
  downloaded, but the sandbox lacks the shared libraries (`libglib-2.0.so.0`
  and other Playwright deps), so the browser E2E was not executed locally; the
  CI widths job installs Chromium with `--with-deps` and runs the step.
- Hero refresh and `ci.yml` result are reported in the final round report after
  push.
