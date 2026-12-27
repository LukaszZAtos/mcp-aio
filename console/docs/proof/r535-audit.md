# R535 recommendation cursors, multi-file verifier and retention status — proof

Round R535 on top of R534 (`0000fdb6`). No npm publish, tag, force push,
version bump or threshold/budget change.

## 1. Findings, fixes and regression tests

| # | Finding | Fix | Regression test |
| --- | --- | --- | --- |
| 1 | Recommendation streams had page/pageSize but no stable continuation token; new events between requests could shift ranks, duplicate or skip rows, pageSize was capped at 100 and CSV/NDJSON had no cursor. | Added opaque base64url cursor `{ v: 1, asOf, key }` with stable rank key `[impact, severityOrder, calls, kindOrder, subject, id]`. `paging.nextCursor` (and `X-Next-Cursor`) is returned; `after` continues strictly after the last row and freezes `nowMs` to `cursor.asOf`. List, JSON, CSV and NDJSON accept `after`; invalid tokens return 400 `INVALID_RECOMMENDATION_CURSOR`, `after` + `page` returns 400 `INVALID_RECOMMENDATION_PAGING`. Export `pageSize` accepts 1–1000 and pages above 100 are assembled from multiple 100-row builder chunks. | `trace-anomaly.test.ts` R535: cursor parse/version/asOf, event inflow paging equals frozen snapshot with no duplicates/skips, 130-tool cursor stream across the 100-row builder limit, direct tie-order comparator assertions; `console-views.test.ts` R535: malformed cursor 400 in list/JSON/CSV/NDJSON, `after` + `page` 400, event append between pages, pageSize=150 >100 multi-page full total with no duplicates, CSV/NDJSON cursor parity. |
| 2 | Offline verifier handled one export per invocation; multi-file summary and machine-readable output were missing. | Added `verifySlaExportBatchFiles(exportPaths, chainPath)` in `sla-export-verifier.ts` and rewrote `scripts/verify-sla-export.mts` to accept any number of export paths, `--chain` and `--json`. Text output has per-file blocks and `SUMMARY: <passed>/<total> verified, failed=, usageErrors=`; JSON returns `{ ok, total, passed, failed, usageErrors, chainFile, chainFormat, chain, chainError, results }`. Exit 0 all verified / 1 verification failure / 2 usage, unreadable export or invalid chain. | `trace-anomaly.test.ts` R535: batch helper all-ok, mixed tampered failure, missing export usage error, missing chain error; CLI process smoke for exit 0 (text + JSON), exit 1 tampered JSON, exit 2 no args and missing file. |
| 3 | Retention limits existed in code but operators had no single status view: sizes, `trimmedStart`, file counts, orphan count and oldest/newest entry timestamps were not exposed; `GET /api/observability/osiris` had no policy preview. | New operator endpoint `GET /api/observability/retention` and embedded `retention` object in `GET /api/observability/sla/queue/metrics/exports` cover chain, exports dir, osiris alerts, SLA deliveries, skill sync state and tasks with `sizeBytes`, counts, `trimmedStart`/`trimmedAt`, `firstIndex`, `oldestAt`/`newestAt`, `orphanFiles`. `GET /api/observability/osiris` adds `retentionPolicy` version 1 preview. Operator panel `RecommendationEffectiveness` renders `[data-retention-status]` with `[data-retention-row]` per state; i18n keys in base + de/es/fr/uk parts. | `trace-anomaly` / `console-views.test.ts` R535: routes/field types, operator 200 vs reader 403, exports `retention` parity, osiris policy values, panel source markers; `i18n:gate` + `i18n-build --check` (8,323 keys, 0 gaps). |
| 4 | `observability-tasks.json` was capped only at 500 on write, never by age; old tasks accumulated and clone/load paths could keep them in memory; task trim metadata was not persisted. | Exported `TASK_MAX_AGE_DAYS = 180`, `TASK_MAX_AGE_MS`, `pruneObservabilityTasks` (keeps complete task objects, newest 500, reports `dropped`/`trimmed`/`oldestAt`/`newestAt`). Store prunes on load/persist, exposes `prune(nowMs)`, watch evaluation prunes before the SLA pass, and trimming persists optional `trimmedStart`/`trimmedAt` without bumping `version: 1`. | `trace-anomaly.test.ts` R535: aged task dropped, fresh task whole fields preserved, metadata persisted and stable on repeated prune, 505 tasks capped to 500 newest; `console-views.test.ts` R534 watcher fixture updated to recent timestamps with retention checks. |
| 5 | Group recommendation export was already added in R534 (`group=` carried into CSV/JSON/NDJSON, clickable group summary). Verified only, no duplicate feature. | Kept existing behavior; R535 tests cover cursor paging and NDJSON export on seeded recommendation sets. | `console-views.test.ts` R534 group export assertions plus R535 NDJSON/CSV cursor parity. |
| 6 | R534 review: (a) cursor key comparator inverted severity/kind tie order (low before high, kind reversed); (b) `pruneSlaExportFiles` could loop forever when unlink failed and always returned empty `droppedIds`; (c) task `prune()` returned without persisting when `load()` had already trimmed in memory; (d) retention status `exports` had no orphan count. | (a) fixed comparator to match R533 order (impact desc, severity high→medium→low, calls desc, kind ascending, subject/id ascending); (b) unlink-safe returns success, failed paths tracked, loop guarded and real dropped ids returned; (c) prune persists when in-memory state is trimmed or metadata exists; (d) `orphanFiles` added and covered by retention status. Chain writes remain serialized under the `sla-metrics-audit-chain` lock with atomic file then atomic chain write. | Direct comparator assertions in `trace-anomaly.test.ts` R535; CLI/batch tests exercise prune; task prune/load regression in R535 trace block and watcher test in `console-views.test.ts`; `route-authz-audit` still passes (380 mutating routes, 306 gated, 74 exemptions). |

Limits: cursor `asOf` freezes the snapshot time but late-arriving events with
timestamps older than `asOf` can still affect a later page; callers should keep
filter/window parameters constant while following a cursor. Export pageSize is
capped at 1000 rows per response; full streams continue via `nextCursor`.
Retention status reads state files directly and is diagnostic, not an atomic
audit transaction; a concurrent export append can briefly change counts between
fields. Task retention drops tasks older than 180 days regardless of status, so
resolved history older than 180 days is not available from tasks/trend APIs.
`pruneSlaExportFiles` removes orphan export files older than 24 h and reports
newer orphans in `exports.orphanFiles`; unremovable files are skipped after one
attempt instead of spinning. Browser E2E needs Chromium and runs in CI; no local
Chromium here. CLI verification requires readable export JSON files; exit 2
takes precedence when any file/chain is unreadable.

## 2. Verification

- `trace-anomaly.test.ts`, `console-views.test.ts`,
  `route-authz-audit.test.ts`, `mcp-surface-docs.test.ts`,
  `tool-descriptions-scan.test.ts` PASS.
- Console `tsc --noEmit`, root `tsc --noEmit`, console build and chunk budget
  PASS (53/53 budgets, `call-health` 138,073 B ≤ 139,799 B).
- `i18n:gate`, `i18n-build.mts --check` (8,323 keys, 0 gaps), `security:scan`,
  `check:facts`, `verify:docs` (29 files), root build,
  `build-id --write/--check` (`b49ad48a62b2970e`) PASS; `check-screenshots`
  PASS on the fresh site copy build (6 localized screenshots).
- CLI smoke: multi-file signed fixtures verify exit 0 with JSON and text
  summary; tampered export exit 1; missing args/file exit 2.
- `check-screenshots` and `ci.yml` are verified after the hero refresh and
  helper workflow push (see final report).

## 3. R536 proposals

1. Bind filter/window parameters into the recommendation cursor and reject
   mismatched `after` requests (400 `INVALID_RECOMMENDATION_CURSOR_CONTEXT`), so
   a cursor cannot be reused with different filters.
2. Add per-state retention cleanup actions in the operator UI/API (prune now,
   download orphan report) with audit events, plus a single aggregate
   `retention.health` flag for approaching limits.
3. Stream a multi-file verification report into a downloadable artifact and
   verify exports directly from `sla-metrics-exports/` directory plus chain in
   one command with a tamper summary.
4. Add task archive-before-prune (export old resolved tasks to JSONL) so
   180-day deletion keeps auditable history, and expose per-owner task counts
   in retention status.
