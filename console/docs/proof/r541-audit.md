# R541 proof — archive re-sign, schedule history restore, package signature, alarm notifications, audit comparison

Base: `1d764aec` (R540 on `main`, CI 25/25). Date: 27 December 2026.

## Scope delivered

1. **Automatic archive re-sign after key rotation**
   - `resignTaskArchiveManifest` re-signs the current manifest with the active key, keeps the previous manifest in `archive-manifest.previous.json`, verifies the archive before and after, and returns `resigned/status/skipped/previousKeyId/activeKeyId/manifestHashBefore/manifestHashAfter/backupFile`.
   - `rotateTaskArchiveSigningKey(dir, { resign: true })` and `rotateAndResignTaskArchive(dir)` combine rotation and re-sign. `POST /api/observability/retention/tasks-archive/rotate-key` and `npm run rotate:task-archive-key` re-sign automatically, so the manifest never stays on the retired key.
   - New task endpoint `POST /api/observability/retention/tasks-archive/resign` (`force` optional) and status `GET /api/observability/retention/tasks-archive/resign`; `GET /api/observability/retention` exposes `tasks.archive.signing` and `tasks.archive.resign` (`status`, hashes, backup, `lastEventId`, audit link); audit event `observability.retention.archive.resigned`; panel shows `data-retention-archive-resign` status and re-sign button.
2. **Schedule configuration history and restore**
   - History reads `observability.retention.schedule.updated` and `observability.retention.schedule.restored` with parsed `before`/`after` snapshots, `restorable`, and `restoredFromEventId`; `GET /api/observability/retention/schedule/history`.
   - `POST /api/observability/retention/schedule/restore` (alias `/schedule/history/restore`) requires `{ eventId, confirm: true }` (400/404 codes), restores the `before` snapshot, reschedules, and writes both `schedule.updated` (`restoredFromEventId`) and `schedule.restored` (`sourceEventId`). Panel shows before/after history and confirmed one-click restore.
3. **Package second-level signature and offline key chain**
   - Package carries `packageSignature` (Ed25519 over `mcp-aio.task-archive-package.v1\n<contentHash>\n<keyId>\n<signedAt>`); verification returns `packageSigned`, `packageSignatureValid`, `packageSignature`, `keyChain`.
   - Codes: `TASK_ARCHIVE_PACKAGE_SIGNATURE_MISSING`, `TASK_ARCHIVE_PACKAGE_SIGNATURE_INVALID`, `TASK_ARCHIVE_PACKAGE_KEY_EXPIRED`, `TASK_ARCHIVE_KEY_CHAIN_INVALID` (overlap, gap, multiple/no active keys, identity mismatch, missing signer, invalid record). Exported `validateTaskArchiveKeyChain`; CLI verify prints signature and key chain.
   - Tests: package content swap, whole-package replacement (with expected fingerprint/hash), unsigned package, and a signature made after the signer key validity ended.
4. **Alarm thresholds per interval and SLA channel notifications**
   - Config `alarmAfterIntervals` (aliases accepted; 1–100, default 2; 400 `INVALID_RETENTION_SCHEDULE_ALARM_INTERVALS`), exposed as `alarm.thresholdIntervals/thresholdMs`; stale reasons `missed_intervals` (+ `missed_two_intervals` at default 2).
   - Active alarms are delivered to every SLA route with webhook/paging channels via `SlaDeliveryService.deliver` (`retention_schedule_alarm`), recorded as `observability.retention.schedule.alarm`; state in `retention-prune-alarm-state.json` deduplicates by alarm fingerprint (codes + reasons + lastStatus + threshold) so the same alarm is not repeated on polls or repeated failing runs; status exposes notification fields.
   - Forced failure: `POST /api/observability/retention/schedule/run` `{ confirm: true, simulateError: true }` (aliases `forceError`, `simulateFailure`, `fail`) or `AGENT_ENV_RETENTION_SCHEDULE_FORCE_ERROR=1` / `AGENT_ENV_RETENTION_PRUNE_FORCE_ERROR=1`; records failed run, audit and critical alarm.
5. **Audit `actorTokenId` filter and comparison CSV**
   - `GET /api/observability/retention/audit?actorTokenId=...` validates (max 200, no control chars; 400 `INVALID_RETENTION_AUDIT_ACTOR_TOKEN_ID`), filters events and binds the token id into cursor hash only when present (old cursors unchanged).
   - `compare=periods` with `from/to` and `compareFrom/compareTo` returns `retention-audit-compare-<date>.csv` with `periodA_*`, `periodB_*` and `delta_*` (B minus A) per actor, including `actorTokenIds`, runs, changed, errors, dry/apply runs, dropped entries and last run/event ids. 400 `INVALID_RETENTION_AUDIT_COMPARE|COMPARE_RANGE|FORMAT`. Panel adds filters and `data-retention-audit-export="actor-compare"`.

## Bugs found and fixed during R541

- Package key chain `valid` treated expired signer keys as still valid; now any chain issue makes `valid: false` and verification fails with `TASK_ARCHIVE_PACKAGE_KEY_EXPIRED`.
- Alarm fingerprint included `lastRunAt`/`lastAuditEventId`, so repeated failing runs would have re-notified the same persistent error; fingerprint now uses alarm identity (codes/reasons/lastStatus/threshold).
- Package signature originally signed only the content hash; `keyId`/`signedAt` are now authenticated in the signed payload so changing them invalidates the signature and cannot bypass key expiry.
- Restored history entries created by R540 lack `alarmAfterIntervals`; restore keeps the current threshold for old snapshots.

## Verification evidence

- `npx tsc --noEmit` — PASS.
- `npx tsx tests/trace-anomaly.test.ts` — PASS (includes R541 re-sign/backup/already-active/rotate-and-resign and package signature/key chain swap, replacement, unsigned and expired-key checks).
- `npx tsx tests/console-views.test.ts` — PASS (includes R541 threshold config, history before/after, restore confirm+audit, stale alarm notification once per fingerprint, forced schedule error with critical alarm and audit, actorTokenId validation/filter, comparison range/format validation and CSV deltas, archive resign status/rotation, panel hooks).
- `npx tsx tests/route-authz-audit.test.ts` — PASS (386 mutating routes, 312 operator-gated, 74 exemptions).
- `npm run i18n:gate` — PASS.
- `npx tsx scripts/i18n-build.mts` — 8425 keys, 0 gaps; `--check` PASS.
- `npm run security:scan` — high=0, blocking=0, surfacePin=match.
- `npm run verify:docs` (agent-env-mcp-server) — PASS.
- `npm run check:facts` — PASS (0.1.75, 400 tools, 20 hosts, 88 suites, 7 profiles).
- Console build — PASS; chunk budget `call-health` 138098 B ≤ 139799 B (53/53 routes pass).
- `node --check tests/retention-prune-browser.mjs` — PASS (full Chromium run in CI).
- `node scripts/build-id.mjs --check` and `node scripts/check-screenshots.mjs --check` — verified after hero refresh (see final CI run).
- CI `ci.yml` — 25/25 checks pending final dispatch (recorded in final response).
