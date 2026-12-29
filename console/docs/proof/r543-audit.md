# R543 proof — encrypted resumable stream, alarm quiet/level 3, zoned schedule and audit trends/share

Base: `bc598a3d` (R542 on `main`, CI 25/25). Date: 27 December 2026.

## Scope delivered

1. **Resumable encrypted task archive stream**
   - `console/agent-env-mcp-server/src/lib/task-archive-stream.ts`: AES-256-GCM data chunks (`encrypted`, `cipher`, `encryptionKeyId`, AAD `mcp-aio.task-archive-stream.v1:data:v1`, 12-byte IV + 16-byte tag), trust-store keys (`encryptionKey`, `encryptionKeys`, `previousEncryptionKeys`, `rotationPolicy` with `maxAgeDays/rotateAfterDays/graceDays/requireRotation/rotatedAt/nextRotationAt`), `rotateTaskArchiveTrustStoreKey`, `checkTaskArchiveTrustStoreRotation`, decrypting export/verify/import, and `importTaskArchiveStreamResumable` with a sibling checkpoint (offset, resumable SHA-256 state, committed segments) that resumes from the last committed offset without rereading earlier bytes and validates stage anchor/segment list.
   - CLI `console/scripts/task-archive-stream.mts`: `--encrypt`, `--encryption-key-id`, `--resume`, `--checkpoint`, `--simulate-interrupt-bytes`, `--rotate-trust-store`.
   - Tests in `console/tests/trace-anomaly.test.ts`: interrupted import/resume, wrong key rejection, resume after trust-store key rotation and old-key grace expiry.
2. **Alarm quiet windows, level 3 and conditional templates**
   - Schedule config: `alarmQuietWindows` (per channel, days/minutes, optional timezone), `alarmTemplateRules` (severity/route/min-max level conditions), `alarmLevel3Intervals` (automatic level 3 off until configured), `alarmEscalationWindows` (automatic level 3 only inside active windows; manual always allowed). Event `retention_schedule_alarm_level3`; `/alarm/escalate` accepts `{level:3}`; deliveries/templates include level 3.
   - Tests in `console-views.test.ts`: suppressed channels inside quiet window (audited), delivery outside window, conditional template selection, level 3 inside escalation window and no automatic level 3 outside.
3. **Zoned schedule windows, state-limit merge and approval history**
   - Window timezone validation (400 `INVALID_RETENTION_SCHEDULE_TIMEZONE`), IANA zone evaluation via `Intl` with DST handling, `stateLimitsMerge: true|'merge'|'patch'|'delta'` with `null` removal and `/schedule/state-limits/merge`, operator `comment` in PUT/apply/sidecar (400 `INVALID_RETENTION_SCHEDULE_COMMENT`), `GET /schedule/approvals`.
   - Tests: timezone validation, DST crossing, delta merge, comment validation and approval history.
4. **Audit trend XLSX, multi-period comparison and shared read-only views**
   - XLSX `Trends` sheet with `xl/charts/chart1.xml` and drawing; audit `periods` (JSON or `from..to|label`; 400 `INVALID_RETENTION_AUDIT_PERIODS`) returning per-row `periods`, `periodList`, `multiPeriod`; views with `shared/sharedWith/ownerTokenId`, `POST /views/:id/share`, read-only 409 `RETENTION_AUDIT_VIEW_READ_ONLY`, audit event `observability.retention.audit.view.shared`.
   - Tests: multi-period JSON/XLSX, normal XLSX chart parts, share/unshare audit, operator B sees read-only shared view and gets 409 on PUT/DELETE; panel hooks checked.

## Bugs found and fixed during R543

- Event-store sanitizer caps data at 20 keys; after adding snapshot fields, restore events lost `sourceEventId`/`restoredFromEventId` and alarm audit events lost `suppressedCount`/suppressed channels. Fixed by ordering identity/audit keys before snapshot spreads; history prefers the sidecar approval comment over the 200-char event truncation.
- Automatic level-3 escalation with a plain default fired on legacy stale alarms and broke R542 level-2 expectations; automatic level 3 is now disabled until `alarmLevel3Intervals` is configured, while manual level 3 and configured auto level 3 work.
- `/schedule/apply` did not validate control characters in a top-level `comment`; now returns 400 `INVALID_RETENTION_SCHEDULE_COMMENT`.
- Audit view access treated env-admin (null token id) as owner of every view and hid shared views from other operators; ownership now falls back to `actor:<label>`, list filters by visibility, and shared views are read-only for non-owners.
- Resumable import state initially opened the stage without append and did not persist committed segment list; fixed so resume appends from the checkpoint and reconstructs committed segments.
- Key-chain verification tie-broke equal `validFrom` timestamps by key id, so a freshly rotated active key could sort before the retired key (`active_key_not_last`); active keys now sort last.

## Verification evidence

- `npx tsc --noEmit` — PASS.
- `npx tsx tests/trace-anomaly.test.ts` — PASS (R543 encrypted/resumable stream, wrong key, rotation/grace tests included).
- `npx tsx tests/console-views.test.ts` — PASS (R543 alarm quiet/level 3, timezone/DST, merge, approvals, audit multi-period/XLSX, shared views and panel hooks included).
- `npx tsx tests/route-authz-audit.test.ts` — PASS (2 route files, 396 mutating routes: 322 operator-gated, 74 explicit exemptions with contracts).
- `npx tsx scripts/i18n-build.mts --write` / `--check` — 8466 keys, 0 gaps.
- `npm run i18n:gate` — PASS (126 UI files + server files, 109 allowlisted texts, 4 allowlisted paths).
- `npm run security:scan` — high=0, medium=123, files=505, sourceLines=266318, packages=391, surfacePin=match.
- `npm run verify:docs` (agent-env-mcp-server) — PASS (29 files, 171 links, 88 documented tools).
- `npm run check:facts` — PASS (0.1.75, 398 tools, 53 groups, 20 hosts, 88 suites, 7 profiles).
- Console build — PASS; chunk budget `call-health` 138093 B ≤ 139799 B.
- Site build — PASS; within budget, `build-id` `fe761f0b910d43b4`, `check-screenshots` PASS.
- `node --check tests/retention-prune-browser.mjs` — PASS (full Chromium run in CI).
- Hero captures refreshed in six languages by the R543 hero workflow (commit `6810ccc1`, shots from `71424c2b`; `check-screenshots` PASS after refresh).
- CI first push on `08261ae2` failed `Site images`/`Site version` only because the old R542 hero shots predated the R543 console UI change; after the hero capture commit and workflow removal, CI runs on the final `main` commit (recorded in the final round report).
