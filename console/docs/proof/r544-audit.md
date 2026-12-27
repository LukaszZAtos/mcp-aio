# R544 proof — envelope archive encryption, alarm ack/maintenance/L3 routes, dual schedule approval and audit annotations/anomalies/share links

Base: `8d106130` (R543 on `main`, CI 25/25). Date: 27 December 2026.

## Scope delivered

1. **Archive envelope encryption, automated rotation and import progress**
   - `console/agent-env-mcp-server/src/lib/task-archive-stream.ts`: trust-store recipients (`recipients`/`recipientKeys`/`envelopeRecipients`, normalised to `recipients` and `encryptionKeys`), AES-256-GCM envelope with a random 32-byte data key wrapped per recipient (`envelope:{cipher,keyId:'envelope',recipients:[{id,algorithm,encryptedKey,keyFingerprint}]}`, AAD `mcp-aio.task-archive-stream.v1:envelope:v1`), `wrapTaskArchiveEnvelopeDataKey`, `unwrapTaskArchiveEnvelopeDataKey`, `resolveTaskArchiveEnvelopeKey`; verify/import/export support the envelope and unauthorized recipients fail with `TASK_ARCHIVE_ENVELOPE_RECIPIENT_UNAUTHORIZED` (`envelope_recipient_unauthorized`), missing recipients with `TASK_ARCHIVE_ENVELOPE_RECIPIENTS_MISSING`.
   - Automatic rotation: `autoRotateTaskArchiveTrustStoreKey(input,{nowMs,force,newKeyId,newKey})` rotates only when `rotationPolicy.autoRotate !== false` and the schedule is due (`maxAgeDays`/`rotateAfterDays`/`nextRotationAt`), appends `rotationHistory`, returns audit `{event:'observability.task-archive.trust-store.auto_rotated',trigger,...}`; CLI `--auto-rotate-trust-store <file> --out <file>` and `--envelope`; server `POST /api/observability/retention/tasks-archive/trust-store/auto-rotate` persists the store and records the audit event; `GET .../trust-store` reports the store.
   - Import progress: `TaskArchiveStreamImportResult.progress {offset,bytesRead,streamBytes,percent,segmentsCompleted,segmentsTotal}` updated in checkpoints and final result; `GET /api/observability/retention/tasks-archive/import-progress` reads `.stream-import-resume-*/checkpoint.json`; panel renders offset, segments and percent with a refresh hook.
   - Tests in `console/tests/trace-anomaly.test.ts`: each recipient decrypts with its own key, mallory fails with `TASK_ARCHIVE_ENVELOPE_RECIPIENT_UNAUTHORIZED`, scheduled/forced/disabled auto-rotation and `rotationHistory`, interrupted import partial progress, trust-store rotation during an interrupted import then successful resume, CLI envelope import as recipient B.

2. **Alarm acknowledgement, maintenance windows and L3 extra routes**
   - `POST /api/observability/retention/schedule/alarm/ack` stores `acknowledged/ackFingerprint/ackedAt/ackedBy/ackedByTokenId/ackNote/ackedEventId` in alarm state, records `observability.retention.schedule.alarm.acked`, blocks repeat ack with 409 `RETENTION_SCHEDULE_ALARM_ALREADY_ACKNOWLEDGED`, rejects inactive alarms with 409 `RETENTION_SCHEDULE_ALARM_NOT_ACTIVE`, validates note (`INVALID_RETENTION_SCHEDULE_ACK_NOTE`), and stops automatic L2/L3 while manual escalation remains accepted.
   - `alarmMaintenanceWindows` (validated days/minutes/timezone/reason) suppress every channel on every route with entries `kind:'maintenance'`; `alarmLevel3ExtraRoutes` are skipped for L1/L2 and delivered only at L3.
   - Tests in `console/tests/console-views.test.ts`: level-2 skips `platform` while default receives it, manual level 3 delivers to both; maintenance window marks all suppressed channels `maintenance` and queues zero alarm deliveries; ack after level 3 audited, repeat 409, automatic L2/L3 stop, manual escalation answers 200; panel hooks.

3. **Two-person schedule approval and holiday exception windows**
   - `scheduleDualApproval` (aliases `dualApproval`/`requireDualApproval`/`dualApprovalRequired`): `POST /schedule/apply` returns 202 pending with `requestId` stored in `retention-schedule-pending-approvals.json` and audit `dual_approval_requested`; `GET /schedule/approvals/pending`, `POST /schedule/apply/:requestId/approve|reject` require a second operator (403 `RETENTION_SCHEDULE_DUAL_APPROVAL_SAME_OPERATOR`), validate the patch and preview hash, and audit `dual_approved`/`dual_rejected` and `bulk_approved`; `approverToken` supports single-request approval.
   - `exceptionWindows` (`mode:'open'|'closed'`, `label`, optional timezone) take priority over standard windows (`retentionExceptionWindowAt`, `retentionCurrentWindow`, `retentionScheduleWindowAllows`).
   - Tests: validation codes for exception/maintenance/L3 routes/dual approval; closed holiday overrides open standard window, open holiday opens; multi-timezone exception windows preserved and active; 202 request, same-operator approve/reject 403, operator B approve/reject with audit, already-decided 409, inline `approverToken` for B and same-operator 403.

4. **Audit annotations, per-actor anomalies and signed read-only share links**
   - Annotations CRUD (`GET/POST /audit/annotations`, `PUT/DELETE /audit/annotations/:id`) stored in `retention-audit-annotations.json` (max 500, 1000-char notes, control-character validation) with audit `observability.retention.audit.annotation.created|updated|deleted`.
   - `GET /audit/anomalies` groups `observability.retention.pruned` events per actor into hourly buckets over a 24h window (configurable `windowHours`, `minCount`, `actor`), reports baseline mean/std, latest count, z-score, direction and flags a spike anomaly.
   - `POST /audit/views/:id/share-link` sets the view shared, creates an HMAC-SHA256 signed token with `exp` (60 s–7 days or future `expiresAt`), stores link metadata, audits `observability.retention.audit.view.link_created`; public `GET /audit/shared/:token` verifies signature and returns the view read-only (`readonly:true`, `view.readOnly:true`, `view.canEdit:false`); tampered tokens 403 `INVALID_RETENTION_AUDIT_SHARE_TOKEN`, expired 410 `RETENTION_AUDIT_SHARE_LINK_EXPIRED`, revoked 410 `RETENTION_AUDIT_SHARE_LINK_REVOKED`, revoke via `DELETE /audit/share-links/:token`.
   - Tests: annotation create/list/update/delete and three audit events; operator B burst of 3 prune runs produces an anomaly with `latestCount>=3`, `direction:'spike'`, `zScore>=2`; share link with `shareToken`/URL, public read-only fetch without auth, tamper 403, short expiry 410, revoke 410, non-owner 403, invalid TTL 400 and audit event.

## Bugs found and fixed during R544

- Re-normalising an envelope trust store that already contained both `encryptionKeys` and `recipients` rejected duplicate recipient ids with `trust_store_recipients_invalid`, and `recipients` wrongly included the general encryption key. Normalisation now tracks explicit recipient ids (`recipientIds`), tolerates idempotent re-normalisation and returns only recipient keys for envelope wrapping.
- `sendRedactedJson` replaced the `token` field of the share-link response with `[REDACTED]`, so clients could not revoke by token. The response now also exposes `shareToken` (and the working `url`) while `token` stays redacted.
- The R539–R541 archive test clock was hard-coded to 12:00 UTC on the test date and broke key-chain verification (`overlap`/`gap`) once the wall clock passed it; it now starts from `Date.now() + 1h`, keeping key creation before rotations.
- `EventListPage` uses `cursor`/`hasMore` rather than `nextCursor`; the anomaly scan now follows those fields correctly, and `expiresInMinutes` precedence and view payload typing were corrected to pass `tsc`.

## Verification evidence

- `npx tsc --noEmit` — PASS.
- `npx tsx tests/trace-anomaly.test.ts` — PASS (R544 envelope multi-recipient, unauthorized recipient, auto rotation/audit, interrupted progress, rotation during import/resume and CLI envelope import included).
- `npx tsx tests/console-views.test.ts` — PASS (R544 alarm ack/maintenance/L3 routes, dual approval, exceptions/multi-timezone, annotations, anomalies, share links, auto-rotation and import-progress endpoints, panel hooks included).
- `npx tsx tests/route-authz-audit.test.ts` — PASS (2 route files, 405 mutating routes: 331 operator-gated, 74 explicit exemptions with contracts).
- `npx tsx scripts/i18n-build.mts --write` / `--check` — 8475 keys, 0 gaps.
- `npm run i18n:gate` — PASS (126 UI files + server files, 109 allowlisted texts, 4 allowlisted paths).
- `npm run security:scan` — high=0, medium=123, files=505, sourceLines=267260, packages=391, surfacePin=match.
- `npm run verify:docs` (agent-env-mcp-server) — PASS.
- `npm run check:facts` — PASS (0.1.75, 397 tools, 53 groups, 20 hosts, 88 suites, 7 profiles).
- Console build — PASS; chunk budget `call-health` 138099 B ≤ 139799 B.
- `node --check tests/retention-prune-browser.mjs` — PASS (full Chromium run in CI).
- Site build — PASS (`npm run build`, within budget). Hero captures refreshed in six languages by the R544 hero workflow (run `52114523519`, commit `89694597`); `check-screenshots --check` PASS (shots from `baa68bb8`, last console UI change `f4c2282d`); `build-id` `040e599485370b68` matches `src/build-id.ts`.
- CI first-attempt note: the console UI changed in R544, so the R543 hero captures were older than the last UI change; hero captures were refreshed before the final CI run on `main`.
