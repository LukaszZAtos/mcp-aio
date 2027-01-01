# R540 audit proof — archive key rotation, offline packages, schedule editing, trigger audit and alarm

Date: 27 December 2026. Branch base: `fdfe4c9bb00344b7b17756267fd4ca98cb0e0227` (`main` after R539, CI 25/25). No npm publish, tags, force push or version bump.

## Scope delivered

| Area | Implementation | Evidence |
| --- | --- | --- |
| Key rotation without losing the old key | `rotateTaskArchiveSigningKey` in `agent-env-mcp-server/src/lib/task-archive.ts`; key ring in `task-archive-signing.key` (`keys[]`), anchor `keys[]` with `validFrom`/`validUntil`/`retiredAt`; old key stays trusted for signatures made while valid; retired-key notice `TASK_ARCHIVE_MANIFEST_OLD_KEY` (`keyStatus: "retired"`), old-key signature after `validUntil` rejected with `TASK_ARCHIVE_MANIFEST_KEY_EXPIRED`; multi-key options `expectedPublicKeyPems`/`expectedKeyIds`; API `POST /api/observability/retention/tasks-archive/rotate-key`; CLI `scripts/rotate-task-archive-key.mts`; event `observability.retention.archive.key.rotated`. | `tests/trace-anomaly.test.ts` R540 block (rotation, anchor validity, retired warning, new-key append); `tests/console-views.test.ts` R540 rotation endpoint + archive read after rotation. |
| Portable archive package build/verify/import | `agent-env-mcp-server/src/lib/task-archive-package.ts`; one CLI `scripts/task-archive-package.mts` (`--dir/--out` build, `--verify` offline, `--import ... --out` import; aliases `--check`/`--extract`, JSON or `.gz` packages, `--json`); checks manifest hash, Ed25519 signature against package/anchor key ring, anchor replacement, segment SHA-256/counters/gzip, missing/unlisted/corrupted segments; pins `--expect-key-fingerprint`, `--expect-public-key`, `--expect-manifest-hash`; import writes segments, manifest and anchor for offline `restore:tasks-archive`. | `tests/trace-anomaly.test.ts` R540 block: temp package verify, tampered segment → `TASK_ARCHIVE_SEGMENT_CORRUPTED`, missing segment → `TASK_ARCHIVE_SEGMENT_MISSING`, missing anchor → `TASK_ARCHIVE_MANIFEST_ANCHOR_MISSING`, wrong fingerprint → `TASK_ARCHIVE_MANIFEST_KEY_MISMATCH`, CLI verify exit 0/1, CLI import and imported archive read. |
| Schedule panel read/edit + audit + run now | `GET /api/observability/retention/schedule`; `PUT|PATCH|POST /api/observability/retention/schedule` and `/config`; persisted `retention-prune-schedule-config.json`; validation 400 codes; timer reschedule; event `observability.retention.schedule.updated` with `changed` and before/after; `GET` history; `POST /api/observability/retention/schedule/run` requires `{confirm:true}`; panel fields/actions `data-retention-schedule-field="intervalMinutes|orphanMaxAgeHours|dryRun|enabled"`, `data-retention-schedule-action="save|run-now|run-now-confirm|run-now-cancel"`. | `tests/console-views.test.ts` R540 block (GET/403, invalid interval/orphan/dryRun, PUT + history event, run without confirm 400, confirmed run 200 manual/operator, audit event); `tests/retention-prune-browser.mjs` new save + run-now confirmation + assert; `i18n:gate` and `i18n-build --check` 8405 keys / 0 gaps. |
| Audit trigger filter and per-actor CSV | `trigger=operator|schedule|all` bound into `filtersHash` (`retention-audit-cursor.ts`), 400 `INVALID_RETENTION_AUDIT_TRIGGER`; `summary=actor` (aliases `groupBy`, `aggregate`; CSV) returns `retention-audit-actors-<date>.csv` with `actor,runs,changed,errors,dryRuns,applyRuns,changedStates,errorStates,droppedEntries,droppedFiles,droppedAlerts,droppedDeliveries,droppedRuns,droppedTasks,archivedTasks,archiveRotations,archiveRotatedFiles,orphanFiles,lastRunAt,lastEventId`, 400 `INVALID_RETENTION_AUDIT_SUMMARY`; panel trigger select and actor-summary export button. | `tests/console-views.test.ts` R540 block (invalid trigger/summary, operator vs schedule filter, CSV header and actor row); `tests/retention-prune-browser.mjs` trigger apply + actor-summary download; `docs/tool-observability.md`. |
| Schedule alarm in panel and status | `buildRetentionScheduleAlarm` → `schedule.alarm` + top-level `alarm`: `active`, `severity`, `reasons` (`last_run_error`, `missed_two_intervals`), `codes` (`RETENTION_SCHEDULE_ALARM_ERROR|STALE`), `missedIntervals`, `thresholdMs`, `lastRunAt`, `lastStatus`, `lastAuditEventId`, `auditLink` (`/api/observability/retention/audit?eventId=<id>`); `health.warnings` adds `schedule:alarm:<reasons>` and health status raises; panel `data-retention-schedule-alarm`, `data-retention-schedule-alarm-box`, `data-retention-schedule-audit-link`. | `tests/console-views.test.ts` R540 block (stale state: `missed_two_intervals`, auditLink contains last event id, health warning; error state: `last_run_error`, severity critical, health critical); UI source hook assertions. |

## Bugs found and fixed during R540

1. Schedule change history returned `[]`: `stores.events.list` without `since` starts after the latest sequence (cursor default). Fix: pin `since: '1970-01-01T00:00:00.000Z'` in `readRetentionScheduleHistory`; test asserts history contains changed `intervalMs`.
2. Anchor validity history overwritten: synthetic anchor top-level key used `anchor.updatedAt` and replaced retired key `validFrom`/`validUntil` from anchor/key history, so an old manifest failed as signed before the key became valid. Fix: prefer explicit anchor history/key ring records for validity and use signature `signedAt` only for legacy anchor synthesis.
3. Key validity false positive: manifests signed with explicit/historical timestamps before key `createdAt` were rejected as `signed_before_key_validity`. Fix: enforce only `signedAt <= validUntil` for retired keys; before-validity skew is accepted.
4. R540 test/UI issue: actor label in the panel is the caller label (not literal `operator`); test now uses the audit actor label from the run response. CSV row counts verified against that actor.
5. Package CLI import/build argument handling and duplicate package/archive error codes were checked manually; `--verify`, `--import`, `.gz` and JSON exit codes verified (0/1/2).

## Local gate results

| Gate | Result |
| --- | --- |
| `npx tsc --noEmit` (console) | pass (0 errors) |
| `npx tsx tests/trace-anomaly.test.ts` | PASS (existing suites + R540 key rotation/package tests) |
| `npx tsx tests/console-views.test.ts` | PASS (`console views tests passed`, including R540 API/alarm/rotation tests) |
| `npm run i18n:gate` | OK (126 UI files + server files, 109 allowlisted texts, 4 allowlisted paths) |
| `npx tsx scripts/i18n-build.mts --check` | 8405 keys (2176 hand-written, 6229 extracted), de/es/uk/fr 8405/8405, 0 gaps |
| `npm run security:scan` | exit 0 (no blocking/high findings; allowlisted poisoning exemptions only) |
| `npm run check:facts` | facts match: 0.1.75 with 400 tools in 53 groups, 20 hosts, 88 test suites, 7 client profiles |
| `npm run verify:docs` (root `agent-env-mcp-server`) | pass (links/anchors/numbers match registry; unpublished versions unchanged) |
| `npm run build` (console) | pass (client + server; server.mjs 2947.8 KiB, stdio.mjs 6593.0 KiB) |
| `node scripts/chunk-report.mjs --check-budget` | 53/53 pass; `call-health` JS gzip **138,086 B ≤ 139,799 B**; overview 130,686 B |
| `node --check tests/retention-prune-browser.mjs` | syntax OK; extended R540 save/run-now/trigger/actor-CSV E2E runs in CI `Real Chromium` |
| `npm run build` + `build-id --write/--check` (root) | see final hero/build-id note below |
| `node scripts/check-screenshots.mjs --check` | see final hero note below |
| GitHub CI | run after final push; expected 25/25 (recorded in final answer) |

## Notes

- No version bump (`0.1.75` unchanged), no npm publish, no tags, no force push.
- Hero workflow temporary commit + `[skip ci]` removal follows the R539 procedure; build-id and six localized hero captures refresh through the hero workflow, then final CI dispatch.
- Local Chromium is unavailable in this sandbox; the retention browser E2E change is syntax-checked here and executed by CI (`Real Chromium` job with `--with-deps`).
