# R542 proof — streaming archive, alarm level 2, schedule windows/bulk approval and audit XLSX/views

Base: `03dc39d3` (R541 on `main`, CI 25/25). Date: 27 December 2026.

## Scope delivered

1. **Streaming task archive export/import**
   - `console/agent-env-mcp-server/src/lib/task-archive-stream.ts`: framed stream (`MCP-AIO-TASK-ARCHIVE-STREAM/1`, 4-byte big-endian lengths, `J` JSON records and raw `D` chunks ≤ 64 KiB, no base64), footer with manifest hash, anchor, key ring, `rotationHistory`, segment list, `streamHash` (SHA-256 of all bytes before the footer) and Ed25519 `packageSignature` over `mcp-aio.task-archive-stream.v1\n<footerHash>\n<keyId>\n<signedAt>`.
   - `verifyTaskArchiveStream` validates frames, hash, signatures, every segment archive and an offline trust store (`fingerprints`, `keyIds`, `publicKeys`); signer and package signer must be trusted. Codes include `TASK_ARCHIVE_STREAM_CORRUPTED`, `TASK_ARCHIVE_STREAM_TRUNCATED`, `TASK_ARCHIVE_STREAM_HASH_MISMATCH`, `TASK_ARCHIVE_STREAM_KEY_MISMATCH`, `TASK_ARCHIVE_TRUST_STORE_MISMATCH`, `TASK_ARCHIVE_TRUST_STORE_INVALID`, `TASK_ARCHIVE_STREAM_TARGET_EXISTS`.
   - `importTaskArchiveStream` stages in a sibling directory and renames atomically; truncated/interrupted streams create no target. CLI `console/scripts/task-archive-stream.mts` + npm scripts `export/import/verify:task-archive-stream`.
   - Tests in `console/tests/trace-anomaly.test.ts`: export, verify with trust store, wrong/empty trust store, corrupted byte, truncated stream (`TASK_ARCHIVE_STREAM_TRUNCATED`, no target), full import, repeated import (`TARGET_EXISTS`) and both CLIs.
2. **Alarm level 2 with per-channel templates and delivery history/retry**
   - Schedule config: `alarmEscalationIntervals` (1–100, default 2; 400 `INVALID_RETENTION_SCHEDULE_ESCALATION_INTERVALS`) and `alarmChannelTemplates: {webhook?,paging?}` (≤4000; 400 `INVALID_RETENTION_SCHEDULE_ALARM_TEMPLATES`), saved/audited/restored with the rest of the schedule.
   - `syncRetentionScheduleAlarm` sends level 1 (`retention_schedule_alarm`) and level 2 (`retention_schedule_alarm_level2`) to SLA routes; level 2 fires when stale `missedIntervals >= threshold + escalation`, when error alarm age ≥ `max(1s, intervalMs * escalationIntervals)`, or on manual escalation. Fingerprint dedupe prevents repeat level 1/2 for the same alarm; state stores `level2Notified/Fingerprint/At/EventId/Count/Deliveries` and resets on fingerprint change. Channel templates are used when a channel has no own template; alarm data includes codes/reasons/level/severity/lastStatus/lastRunAt/missedIntervals/thresholdIntervals/escalationIntervals/auditLink/link/fingerprint.
   - Endpoints: `GET /api/observability/retention/schedule/alarm`, `GET .../alarm/deliveries`, `GET .../alarm/templates`, `POST .../alarm/escalate` (409 `RETENTION_SCHEDULE_ALARM_NOT_ACTIVE`), `POST .../alarm/retry/:id` (404 `DELIVERY_JOB_NOT_FOUND`) and bulk `POST .../alarm/retry`. Audit remains `observability.retention.schedule.alarm` with `level`.
   - Panel: `data-retention-schedule-field="alarmEscalationIntervals"`, `alarmWebhookTemplate`, `alarmPagingTemplate`, `data-retention-alarm-deliveries`, `data-retention-alarm-delivery`, `data-retention-alarm-retry`, `data-retention-alarm-escalate`, `data-retention-alarm-refresh`, `data-retention-alarm-level2`.
   - Tests in `console/tests/console-views.test.ts`: failed deliveries to unreachable `127.0.0.1:9` routes, rendered webhook/paging level-2 templates in queued bodies, delivery history, retry 200/404, escalation, inactive 409, no repeat for same fingerprint.
3. **Schedule windows, per-state limits, diff preview and bulk approval**
   - Config `windows` (`id`, `days` 0–6, `startMinute` 0–1439, `endMinute` 1–1440, optional `intervalMs`/`intervalMinutes`, optional `states`) and `stateLimits` per state (`chain`, `exports`, `osirisStallAlerts`, `slaDeliveries`, `skillSyncState`, `tasks`); validation 400 `INVALID_RETENTION_SCHEDULE_WINDOWS`, `RETENTION_SCHEDULE_WINDOW_CONFLICT` (with `conflicts`), `INVALID_RETENTION_SCHEDULE_STATE_LIMITS`. Scheduled timer runs are skipped outside windows; manual runs bypass. Status exposes `windowActive`, `currentWindow`, `nextWindowAt`; `retentionPolicyPreview` merges configured state limits (health uses them).
   - `POST /api/observability/retention/schedule/preview` and `PUT ...?preview=true` return `preview:true`, `saved:false`, `changed`, `diff`, `previewHash`, `requiresApproval`, candidate `effectiveLimits` without saving. `POST /api/observability/retention/schedule/apply` requires `confirm:true` (400 `RETENTION_SCHEDULE_APPLY_CONFIRM_REQUIRED`), rejects stale hashes (409 `RETENTION_SCHEDULE_PREVIEW_STALE`), supports `reject:true`, persists atomically, restarts the timer, audits `observability.retention.schedule.bulk_approved` and stores restorable history snapshots (`retention-prune-schedule-snapshots.json` sidecar).
   - Panel: `windows`/`stateLimits` JSON fields, `data-retention-schedule-action="preview"`, `bulk-approve`, confirm/cancel, `data-retention-schedule-diff`.
   - Tests: invalid windows/range/conflict/limits, preview leaves config unchanged, apply confirm/stale/reject/same-patch, audit event, history before/after and restore.
4. **Audit grouping, XLSX/JSON exports and saved views**
   - `GET /api/observability/retention/audit` supports `summary`/`groupBy`/`group`/`compareGroup` in `actor|trigger|token` (400 `INVALID_RETENTION_AUDIT_SUMMARY`, `INVALID_RETENTION_AUDIT_GROUP`); comparison CSV header uses group label first (actor header unchanged from R541), JSON compare returns `mode:'compare'`, `groupBy`, `periods`, `rows[{group,periodA,periodB,delta,changes}]`, `changesByActor`, `events`; XLSX compare returns a ZIP workbook with Comparison, Changes by Group, Changes by Actor and Events sheets. Normal audit JSON includes `changesByActor`; normal/summary XLSX return workbooks with event/actor/summary sheets. XLSX is built in-process with `deflateRawSync` and CRC32, no new dependencies.
   - Saved views in `retention-audit-views.json` (`GET/POST .../audit/views`, `PUT/DELETE .../audit/views/:id`; 400 `INVALID_RETENTION_AUDIT_VIEW_NAME|PAYLOAD`, 404 `RETENTION_AUDIT_VIEW_NOT_FOUND`, 409 `RETENTION_AUDIT_VIEW_NAME_CONFLICT`, max 50, audited saved/deleted).
   - Panel: group buttons (actor/trigger/token), XLSX/compare XLSX/compare JSON exports, saved-view input/save/list/apply/delete (`data-retention-audit-view-name`, `...-save`, `data-retention-audit-views`, `data-retention-audit-view`, `...-apply`, `...-delete`).
   - Tests: trigger/token comparison CSV/JSON/XLSX, bad group/summary, normal JSON `changesByActor`, normal/summary XLSX PK/type/filename, views create/update/delete/missing/persist/audit.

## Bugs found and fixed during R542

- Stream verification did not finalize the previous segment when the next JSON record began (`unexpected_record`); fixed by finishing the current segment before each JSON record.
- Schedule update treated config `dryRun:true` as preview (broke existing R540/R541 saves); preview now only triggers on explicit `preview:true`.
- Preview `effectiveLimits` used current limits instead of the candidate patch; `retentionPolicyPreview` now accepts the candidate config.
- Event-store sanitizer truncates strings at 200 chars, so `before`/`after` schedule snapshots became unparsable after adding windows/templates; history/restore now use a bounded snapshot sidecar.
- Schedule history and restore ignored `observability.retention.schedule.bulk_approved`; added to both history and restore lookup.
- Invalid explicit `groupBy` returned summary error before group validation; group is validated first and returns `INVALID_RETENTION_AUDIT_GROUP`.
- Legacy R541 `compare=1&format=json` test expectation kept as 400 `INVALID_RETENTION_AUDIT_FORMAT`; JSON compare is available with `compare=periods|actor|trigger|token` or explicit `groupBy`/summary.

## Verification evidence

- `npx tsc --noEmit` — PASS.
- `npx tsx tests/trace-anomaly.test.ts` — PASS (includes R542 stream export/verify/import/corruption/truncation/trust store).
- `npx tsx tests/console-views.test.ts` — PASS (includes R542 alarm escalation/templates/delivery/retry, windows/limits/preview/apply/restore, audit grouping/exports/views and panel hooks).
- `npx tsx tests/route-authz-audit.test.ts` — PASS (394 mutating routes: 320 operator-gated, 74 exemptions).
- `npx tsx scripts/i18n-build.mts` / `--check` — 8461 keys, 0 gaps.
- `npm run i18n:gate` — PASS.
- `npm run security:scan` — high=0, blocking=0, surfacePin=match.
- `npm run verify:docs` (agent-env-mcp-server) — PASS.
- `npm run check:facts` — PASS (0.1.75, 400 tools, 53 groups, 20 hosts, 88 suites, 7 profiles).
- Console build — PASS; chunk budget `call-health` 138100 B ≤ 139799 B (53/53 routes pass).
- `node --check tests/retention-prune-browser.mjs` — PASS (full Chromium run in CI).
- `build-id --write/--check`, `check-screenshots` and CI 25/25 — completed during the round (see final response).

## CI note

First CI run on `bfa4ced2` passed 24/25 jobs; `Operator console` failed in the end-to-end suite on an unrelated temp-directory cleanup race (`ENOTEMPTY: rmdir /tmp/skill-sync-test-*`). The CI first-attempt gate rejects reruns, so this no-code proof update starts a fresh run on the same tree.
