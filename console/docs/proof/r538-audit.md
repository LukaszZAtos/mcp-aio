# R538 audit cursor/export, gzip archive manifest, batch report CLI, orphan plan and multilingual E2E - proof

Round R538 on top of R537 (`a3ddb8c9`). No npm publish, tag, force push,
version bump or threshold/budget change.

## 1. Findings, fixes and regression tests

| # | Finding | Fix | Regression test |
| --- | --- | --- | --- |
| 1 | Prune audit history only had page/limit paging; changing the event stream shifted pages, and there was no CSV/JSON export from the API or panel. | Added filter-bound cursor tokens `{ v: 1, filtersHash, anchor: { ts, seq, id } }` (`retention-audit-cursor.ts`). `filtersHash` binds `from`/`to`/`actor`/`dryRun`; a token reused with other filters returns 400 `INVALID_RETENTION_AUDIT_CURSOR_CONTEXT` and a readable message. Malformed tokens return 400 `INVALID_RETENTION_AUDIT_CURSOR`; `before`+`after` or cursor+`page` return `INVALID_RETENTION_AUDIT_PAGING`. `pagination` adds `mode`, `direction`, `nextCursor`, `prevCursor` while keeping `page`/`pages`/`hasMore`/`hasPrevious`. `format=csv|json` exports all filtered events with `Content-Disposition` and 400 `INVALID_RETENTION_AUDIT_FORMAT`. Panel prev/next use cursors and add `data-retention-audit-export="csv|json"` buttons with authenticated blob downloads. | `console-views.test.ts` R538: before/after navigation returns the older/newer event, changed-filter context 400, malformed cursor 400, cursor+page/both cursors 400, CSV header/rows and filter count, JSON format/attachment/count, XML format 400, UI export markers. `trace-anomaly.test.ts` checks pure cursor package through API tests. |
| 2 | Task archive stored plain `*.jsonl` segments without a manifest, so a missing, truncated or tampered segment was not detectable on restore. | `task-archive.ts` writes gzip segments (`YYYY-MM-DD.jsonl.gz`, `.partN.jsonl.gz`) and rebuilds `archive-manifest.json` (`version: 1`, `algorithm: "gzip"`, totals, per-segment entries/bytes/rawBytes/sha256). `verifyTaskArchive` detects `missing_segment`, `corrupted_segment` (hash, gzip or counters), `unlisted_segment` and `manifest_invalid`. `readTaskArchiveEntries` and restore verify first and throw `TaskArchiveIntegrityError` (code `TASK_ARCHIVE_INTEGRITY_ERROR`, `issues`); archive API routes return 409 with issues and CLI exits 2 printing every issue. Legacy plain `.jsonl` archives without a manifest remain readable. | `trace-anomaly.test.ts` R538: manifest written on plain append, rotation keeps two segments and manifest verifies, restore reads survivors, missing segment, flipped-byte corrupt segment, unlisted extra segment, restore CLI exit 2 for corrupt/missing and exit 0 with `manifestPresent`/`integrity` for valid archive. `console-views.test.ts` R538: prune archive is `.jsonl.gz` and decodes to the dropped task. |
| 3 | Directory verifier CLI handled one directory, wrote only one report and could not verify signed reports. | `verify-sla-export.mts` accepts repeated `--dir`, verifies each directory, writes per-directory signed reports, and with `--report <batch.json>` writes a signed aggregate `mode: "batch"` report (`directories[]`, `reportFiles[]`, totals, `artifactErrors`). `--verify-report <file>` (repeatable, alone or with `--dir`) checks report hash and Ed25519 signature using `verifySignedSlaVerificationReport`. Human output adds numbered directories, `BATCH SUMMARY`, `REPORT SUMMARY` and readable `verify-report ... ERROR` lines. Exit codes: 0 verified, 1 verification failure/tampered report, 2 usage/read/invalid JSON/report write error. | `trace-anomaly.test.ts` R538: two-directory batch JSON signs and printed JSON verifies, each directory report signed, `--verify-report` multiple reports passes, tampered report exits 1 with `report_hash_mismatch`, invalid JSON/missing report exit 2 with readable errors, multi report summary 1/2, combined dirs+report verification, bad `--report` extension exits 2. |
| 4 | Orphan max-age was a hard-coded 24 h constant; dry-run prune did not list files and bytes to delete; deletion used a bare `unlink` on a constructed path without containment checks. | Added config `slaExportOrphanMaxAgeMs` from `AGENT_ENV_SLA_EXPORT_ORPHAN_MAX_AGE_HOURS` (clamped 1–8760, default 24) with optional `AGENT_ENV_SLA_EXPORT_ORPHAN_MAX_AGE_MS`; status, policy preview and prune use it. Status adds `orphanMaxAgeHours`/`orphanPlan`; dry-run prune exports `filesToDelete`/`plannedFiles` (`id`, `file`, `sizeBytes`, `mtimeAt`, `ageMs`), `plannedBytes`/`bytesToDelete` and `orphanPlan`. Orphan scan uses `lstat` and skips symlinks; deletion checks export ID format, `realpath` containment inside the exports directory and regular-file type (`safeExportUnlink`) and reports `blockedFiles`. | `console-views.test.ts` R538: default 24 h threshold, status plan lists old orphan with size and byte sum, symlink outside exports is not listed, dry-run returns identical planned files/bytes and keeps files, real prune removes the old orphan and leaves the outside target untouched. Config parsing checked for hours and ms env values. |
| 5 | Retention browser E2E only covered English and plain archive expectations. | `tests/retention-prune-browser.mjs` now checks the gzip archive and manifest, downloads audit CSV/JSON from the panel buttons, and switches language through `[data-language-switch]` / `[data-lang-option]` across en/pl/de/es/fr/uk, asserting key texts (dry-run button, audit title, audit export buttons, orphan CSV/JSON links) in every language. Stable hooks added in `App.tsx` and `SettingsModal.tsx`. | E2E script (run by CI widths job); `node --check` passes locally. Chromium in this sandbox still lacks system libraries (`libglib-2.0.so.0`), so the browser flow could not be executed locally. |

Errors fixed while testing and reviewing:

- `ObservabilityTaskStore.archivePathFor` still returned `.jsonl`; changed to
  `.jsonl.gz` so dry-run report paths match the gzip file actually written.
- Restore CLI JSON omitted `manifestPresent`/`integrity`; both added (and the
  human line shows `manifest=ok|legacy`) so callers can assert archive
  integrity after reading gzip and manifest.
- Batch verifier JSON output rebuilt the aggregate object with a fresh
  `generatedAt` after signing, so the printed report failed its own hash check;
  stdout now reuses the exact signed aggregate object written to `--report`.
- With gzip compression a tiny rotated segment can sit below `maxBytes`; the
  R537 byte-limit fixture now uses `maxBytes: 1` so the rotation path stays
  covered instead of silently passing the old expectation by accident.
- The R538 orphan plan test needed the R537 fixture mtime to be older than the
  24 h threshold (`utimes` 48 h ago); fixed in the test setup.
- CI `self-improvement.test.ts` caught the new `retention.orphanThreshold` key
  as unused; the panel now shows the configured threshold
  (`data-retention-orphan-threshold`) from retention status, and the catalog
  unused-key check passes.

## 2. Limits

- Cursor validation checks token shape/version/hash/anchor and the exact
  normalized filter hash; it does not persist server-side sessions, so a token
  remains usable while the same filters are valid.
- Export `format=csv|json` returns all matching events (bounded by the event
  store retention); CSV fields are quoted when they contain commas, quotes or
  newlines.
- Gzip segments use the manifest sha256 as the integrity root. A legacy archive
  without a manifest is readable and gzip corruption is still detected, but
  plain legacy JSONL has no hash baseline; encryption/signing of the manifest
  itself is out of scope for this round.
- Orphan deletion is intentionally limited to `slaexp_<16hex>.json` regular
  files inside the configured exports directory; symlinks are skipped and
  reported as blocked, not followed or removed.
- Browser E2E remains CI-only in this sandbox because Chromium system
  libraries are unavailable locally.

## 3. Verification

- Console `trace-anomaly.test.ts` PASS; `console-views.test.ts` PASS;
  `route-authz-audit.test.ts` PASS (382 mutating routes: 308 gated, 74
  exemptions with 74 contracts); `mcp-surface-docs.test.ts` PASS;
  `tool-descriptions-scan.test.ts` PASS (400 tools, 0 findings).
- Console/root `tsc --noEmit` PASS; `i18n:gate` PASS; `i18n-build.mts --check`
  PASS (8,366 keys, 0 gaps); `security:scan` PASS; `check:facts` PASS
  (0.1.75, 400 tools, 53 groups); `verify:docs` PASS after this proof was added.
- Console `npm run build` PASS and chunk budget 53/53 PASS (call-health
  138,083 B <= 139,799 B; default overview 130,686 B <= 333,587 B).
- Root `npm run build` PASS; `build-id --write/--check` PASS (pre-hero
  `aeeaf0f9e85d593b`, later `c10673a073a7b735` after the threshold UI fix);
  `check-screenshots --check` PASS before the UI commits.
- `node --check tests/retention-prune-browser.mjs` PASS. Local Chromium is
  still missing shared libraries (`libglib-2.0.so.0` etc.), so the browser E2E
  was not executed locally; the CI widths job installs Chromium with
  `--with-deps` and runs the step.
- Hero refresh and `ci.yml` result are reported in the final round report
  after push.
