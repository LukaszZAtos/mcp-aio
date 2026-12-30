# R536 cursor context binding, retention prune actions, directory verifier and task archive - proof

Round R536 on top of R535 (`bbdcad26`). No npm publish, tag, force push,
version bump or threshold/budget change.

## 1. Findings, fixes and regression tests

| # | Finding | Fix | Regression test |
| --- | --- | --- | --- |
| 1 | A recommendation cursor could be replayed with different filters or window; the response silently mixed snapshots. | Cursor format bumped to `{ v: 2, asOf, filtersHash, key }`; `recommendationFilterContext` normalizes and SHA-256 hashes `windowMinutes`, `afterMinutes`, name, group, kind, severity, dataOnly and expand. Server validates context before building and returns 400 `INVALID_RECOMMENDATION_CURSOR_CONTEXT` with a localized `message` in pl/en/de/es/fr/uk; v1/unknown versions remain 400 `INVALID_RECOMMENDATION_CURSOR`. `RecommendationPanel` maps the code to `learn.cursorContextError`. | `trace-anomaly.test.ts` R536: v2/asOf/filtersHash, all filter and window contexts throw `INVALID_RECOMMENDATION_CURSOR_CONTEXT`, v1/v99/missing-hash tokens rejected; `console-views.test.ts` R536: list and JSON/CSV/NDJSON context 400s, exact localized messages for 6 languages, same-context 200, v1 token 400, pageSize 1001/huge 400. |
| 2 | Retention had only a status view; operators could not preview/apply cleanup, there was no aggregate health, orphan list, actor audit or UI confirmation. | Added `POST /api/observability/retention/prune` (`dryRun` default true, real `{ "dryRun": false }`) with per-state actions for chain/exports (dry-run aware `pruneSlaExportFiles`), osiris alerts/keys, SLA deliveries (`pruneRetention`), skill sync (`pruneRetention`) and tasks. Each call records `observability.retention.pruned` with actor, timestamp, dryRun, changed states and counts. `GET /api/observability/retention` adds `health` (ok/warn/critical, warnings, per-state metrics), `exports.orphans` rows + `orphanBytes`, task `byOwner` and archive status. Panel adds dry-run preview, confirm/cancel, health, orphan list, byOwner, archive and audit id. | `console-views.test.ts` R536: 403 reader / 401 anon, 400 bad dryRun, default dry-run no file changes, audit events in `events/events.jsonl`, orphan report, real prune removes old orphan/osiris/skill-sync state, task drops/archive, health and archive in retention, idempotent second real run, UI source markers. |
| 3 | Offline verifier needed one path per export; no directory pass and no JSON report artifact. | Added `verifySlaExportDirectory(dir, chain)` and CLI `--dir <dir> --chain <file> [--json] [--report <file>]`; scans sorted `slaexp_<16hex>.json`, verifies all + chain, writes default `<dir>/sla-export-verification-report.json` (JSON + text summary). Exit 0 verified / 1 verification failure / 2 usage, missing/empty/unreadable directory, unreadable chain or report write error. | `trace-anomaly.test.ts` R536: directory helper ok/empty/missing, CLI exit 0 text + JSON report artifact + `--report`, tampered export exit 1, missing/empty dir exit 2, broken chain exit 1; existing R535 file-list CLI tests still pass. |
| 4 | Task prune silently dropped old tasks in `load()` and `persist()`; resolved history older than 180 days was lost. | Dropped tasks are appended as JSONL to `observability-tasks-archive/<YYYY-MM-DD>.jsonl` (0600) before state shrink in `prune(nowMs, { dryRun })` and `persist()`. `load()` no longer drops tasks. `pruneObservabilityTasks` returns `droppedTasks`; store prune returns `archived` and `archiveFile`; retention shows `tasks.archive` and `tasks.byOwner` (retained). | `trace-anomaly.test.ts` R536: dry-run reports drop/archive path without creating files, real prune archives resolved task with owner/status/recommendation, state shrinks and keeps fresh task, persist path archives a seeded old task; `console-views.test.ts` R536: byOwner before/after, archive entries in GET retention, JSONL archive content. |
| 5 | R535 review: follow-up page recomputed `nextCursor` with current time instead of the cursor `asOf`; skill sync load pruned in memory before explicit prune; task load dropped without archive; osiris standalone cutoff drifted from watcher UTC day; `pruneSlaExportFiles` could not plan a dry run. | Server computes `snapshotMs` from parsed `after` cursor and uses it for every `nextCursor`; `SkillSyncService.loadState` keeps raw state and `saveState` still prunes; tasks archive on persist; osiris prune uses UTC day cutoff; `pruneSlaExportFiles` accepts `{ apply: false }` and returns `droppedBytes`/`droppedIds` without deleting in dry-run. | `console-views.test.ts` R536: second cursor page preserves `asOf` and `filtersHash` across >100-page stream and mid-stream event inflow; skill sync dry-run reports old run and real prune saves only fresh; `trace-anomaly.test.ts` R536 task archive + existing R535 tests. |

Errors fixed while testing: server localization for the cursor-context message
required the Polish source constant to match the `error-sources.json` entry
exactly; `byOwner` intentionally counts retained tasks only (expired tasks are
archived by prune, not counted); malformed test assertion for health status was
corrected to check `ok|warn|critical`.

## 2. Limits

- `dryRun` defaults to true and records an audit event even though it mutates
  nothing; real prune is serialized per state file, not one global transaction,
  and reports per-state errors (`ok: false`). Skill sync dry-run reads through
  the service state; osiris standalone prune uses conservative caps and cannot
  identify currently watched active tasks (the watcher keeps active-aware
  pruning). Task archive JSONL files are not automatically capped or rotated.
- Directory verification is non-recursive and trusts readable files/symlinks;
  JSON report artifact is written by default into the exports directory. Report
  write failure exits 2. Cursor context hashes normalized filters and effect
  window but not `limit`/`offset`/`page`; late events with timestamps older than
  `asOf` can still affect a frozen snapshot. `pageSize` remains capped at 1000.
- Retention status reads state files directly and can briefly differ from a
  concurrent write; it is diagnostic, not an audit transaction. `health` uses
  fixed 80% warn / 100% critical thresholds and reports an old orphan file or
  chain error as warning/critical.

## 3. Verification

- Console `trace-anomaly.test.ts`, `console-views.test.ts` PASS;
  `route-authz-audit.test.ts` PASS (381 mutating routes: 307 gated, 74
  exemptions with 74 contracts); `mcp-surface-docs.test.ts` PASS;
  `tool-descriptions-scan.test.ts` PASS (399 tools, 0 findings).
- Console/root `tsc --noEmit` PASS; console `npm run build` PASS and chunk
  budget 53/53 PASS (default overview 130,648 B <= 333,587 B).
- `i18n:gate` PASS; `i18n-build.mts --check` PASS (8,341 keys, 0 gaps);
  `security:scan` PASS (high=0, surface pin/manifest match); `check:facts` PASS
  (0.1.75, 399 tools, 53 groups); `verify:docs` PASS; root `npm run build` PASS
  (including check-budget); `build-id --write/--check` PASS (pre-hero
  `acb2f99970792078`); `check-screenshots --check` PASS before hero refresh.
- CLI directory smoke covered by `trace-anomaly.test.ts` R536 (exit 0/1/2,
  report artifact, `--json`, `--report`). Hero refresh and `ci.yml` result are
  reported in the final round report after push.
