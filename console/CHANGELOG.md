# Changelog — mcp-aio-console

Notable changes to the operator console in `console/`. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/).

## Unreleased

### Add predictive token and cost burn-rate forecaster (27 December 2026)

- Add `console/agent-env-mcp-server/src/lib/cost-forecast.ts` combining recent trace token velocity with configured period budgets to project window-end exhaustion, hours-to-limit, `exceeded`/`critical`/`warning`/`healthy` risk tiers, top cost-driver tools, and concrete rightsizing recommendations (pure ASCII English, zero external dependencies).
- Mount `GET /api/operator/cost-forecast` (`traces:read` + admin) in `console/server.ts` and add `console/tests/cost-forecast.test.ts`.

### Add policy simulation and shadow-mode impact replay engine (27 December 2026)

- Add `console/agent-env-mcp-server/src/lib/policy-simulator.ts` replaying historical tool-call traces against candidate allow/deny globs, read-only restrictions, sliding-window rate limits, loop-guard settings, and output-size caps without blocking live traffic or exposing raw argument secrets.
- Mount `POST /api/operator/policy-simulate` (`traces:read` + admin) in `console/server.ts` and add `console/tests/policy-simulator.test.ts`.

### Fix five gateway-cache and runtime invalidation/isolation bugs (27 December 2026)

- `gateway-cache.ts`: treat `code_mode_exec` as a wildcard mutation purging all cached domains, export `resolveMutationTargetTool()` for `tool_dispatch` target extraction, and add a 2-second TTL on the in-memory `policyCache` so cross-process policy updates take effect cleanly.
- `runtime.ts`: resolve `tool_dispatch` mutation targets (avoiding spurious invalidations on read-only dispatches), include sorted `clientRoots`, `maxInlineOutputChars`, and `largeResultsMode` in the cache isolation key, and record `tokenLoopGuard` success on cache hits so error streaks reset properly.
- Extended regression coverage in `console/tests/gateway-cache.test.ts`.

### Enforce team-memory roles on live MCP memory reads (27 December 2026)

- The HTTP memory routes were role-filtered in the previous fix, but MCP `memory_get`, `memory_search` and `memory_list` still read the shared `MemoryStore` directly. `buildMcpServerInstance` now accepts `teamMemoryRole`; the console sets it from the caller scopes (`admin` → admin, `memory:write` → contributor, otherwise viewer), the shared `TeamMemoryGovernanceStore` is created once in `createUnifiedStores` and passed to `registerMemoryTools`, and reads are filtered by `filterVisibleMemoryRecords`/`resolveRuleForKey` (hidden keys return a readable-role error; search/list hide them). Regression in `console/tests/multi-workspace.test.ts` builds a viewer and admin MCP server over the same stores and asserts viewer cannot get/list/search `security/` notes while admin can. Zero `tools/list` drift (397 tools in 53 groups at 0.1.75). Proof: `console/docs/proof/mcp-memory-role-reads.md`.

### R545 Skills over MCP limits/auto-download and SEP-3415 webhook hardening (27 December 2026)

- Skills over MCP (`console/agent-env-mcp-server/src/lib/skills-extension.ts`, `store/skills.ts`): align with SEP-2640 — declare `io.modelcontextprotocol/skills` with `resources` in `server/discover` (`directoryRead: true`), serve `skills/list`/`skills/get` with complete atomic manifests (`sha256:` digest and byte size computed from the served bytes, never split across pages), files through `resources/read` with `SKILL_DIGEST_MISMATCH` on a changed file, and raise the per-skill limits to 512 resources and 16 MiB (the skill store walk limit rises from 200 to 2048 so large manifests are not truncated). Skills over the limits are omitted entirely.
- R527 auto-download hook (`sources/sync.ts`, `sources/import.ts`, `server.ts`): automatic skill sync downloads new or changed catalog entries into the skill store with an `Auto-downloaded by skill sync from <source>` version reason; Skills over MCP publishes those auto-downloaded skills, updates source-managed skills, and never overwrites a local edit (which then requires gate promotion). Baseline auto-download is limited to non-built-in user sources so first boot does not download every entry of the large built-in directories; built-in sources still auto-download their newly added or changed entries. A finished sync run is published in status only after its state file is written, so `lastRun` never appears without the persisted state or the scheduled next run. Existing catalog-only behavior and diff events stay unchanged.
- Events webhooks (`store/webhooks.ts`): SEP-3415 client-supplied `whsec_` HMAC secret, TTL refresh on repeat subscribe and selector unsubscribe already present; retry queue now uses exactly 5 s, 30 s, 2 min and 5 min (`WEBHOOK_RETRY_DELAYS_MS`, 5 attempts, signature regenerated per attempt), HTTPS-only targets, private/special-use address refusal, and development-only `trustedOrigins` (`AGENT_ENV_EVENTS_WEBHOOK_TRUSTED_ORIGINS`); in production `trustedOrigins` and the local HTTP/private test switches are ignored.
- Tests: `skills-extension.test.ts` adds a skill over 512 files, a skill over 16 MiB, an atomic 52-file manifest with a changed-file `SKILL_DIGEST_MISMATCH`; `external-catalog.test.ts` adds R527 auto-download plus Skills over MCP publication and local-edit protection; `events-extension.test.ts` adds the exact retry schedule, dev-only trustedOrigins/production gate checks, bad webhook signature and malformed client secret checks, alongside the existing expired TTL, retry-after-error and rejected private address tests.

### R544 envelope archive encryption, alarm ack/maintenance/L3 routes, dual schedule approval and audit annotations/anomalies/share links (27 December 2026)

- Archive envelope encryption and rotation: trust-store recipients (`recipients`/`recipientKeys`/`envelopeRecipients`) produce an AES-256-GCM data key wrapped for each recipient (`envelope` header, AAD `mcp-aio.task-archive-stream.v1:envelope:v1`), every recipient unwraps with its own key, and unauthorized recipients fail with `TASK_ARCHIVE_ENVELOPE_RECIPIENT_UNAUTHORIZED` (`envelope_recipient_unauthorized`); missing recipients fail with `TASK_ARCHIVE_ENVELOPE_RECIPIENTS_MISSING`. `autoRotateTaskArchiveTrustStoreKey` rotates the trust-store key only when the schedule is due, keeps `rotationHistory`, emits `observability.task-archive.trust-store.auto_rotated` with trigger, and `POST /api/observability/retention/tasks-archive/trust-store/auto-rotate` persists and audits it. `TaskArchiveStreamImportResult.progress` (offset, bytesRead, streamBytes, percent, segmentsCompleted, segmentsTotal) is exposed by `GET /api/observability/retention/tasks-archive/import-progress` and the panel. CLI adds `--envelope` and `--auto-rotate-trust-store <file> --out <file>`.
- Alarm ack, maintenance windows and L3 extra routes: `POST /api/observability/retention/schedule/alarm/ack` records operator ack with note, audit `observability.retention.schedule.alarm.acked` and blocks duplicate ack for the same fingerprint with 409 `RETENTION_SCHEDULE_ALARM_ALREADY_ACKNOWLEDGED`; inactive alarms return 409 `RETENTION_SCHEDULE_ALARM_NOT_ACTIVE`; ack stops automatic L2/L3 while manual escalation stays available. `alarmMaintenanceWindows` mutes all channels on every route with suppressed entries marked `kind:'maintenance'`; `alarmLevel3ExtraRoutes` routes are skipped for L1/L2 and receive only L3. Panel adds ack state, maintenance/extra-route fields and ack hook.
- Two-person schedule approval and holiday exception windows: `scheduleDualApproval` (aliases `dualApproval`/`requireDualApproval`/`dualApprovalRequired`) makes `POST /schedule/apply` create a pending request (202) with audit `dual_approval_requested`; `GET /schedule/approvals/pending`, `POST /schedule/apply/:requestId/approve|reject` require a different operator (403 `RETENTION_SCHEDULE_DUAL_APPROVAL_SAME_OPERATOR`), validate the patch and preview hash, and audit `dual_approved`/`dual_rejected`; `approverToken` supports single-request dual approval. `exceptionWindows` (with `mode:'open'|'closed'`, `label`, timezone) override standard windows, including holidays and multi-timezone configurations.
- Audit annotations, anomalies and signed share links: annotations CRUD at `/api/observability/retention/audit/annotations` (GET/POST/PUT/DELETE) with audit events `audit.annotation.created|updated|deleted`; `GET .../audit/anomalies` detects per-actor hourly spikes with z-score/baseline and optional `actor`/`windowHours`/`minCount`; `POST .../audit/views/:id/share-link` creates an HMAC-signed read-only link with TTL (60 s–7 days) and audit `audit.view.link_created`, public `GET .../audit/shared/:token` returns the read-only view, expired links return 410 `RETENTION_AUDIT_SHARE_LINK_EXPIRED`, tampered tokens 403 `INVALID_RETENTION_AUDIT_SHARE_TOKEN`, and `DELETE .../audit/share-links/:token` revokes (410 `RETENTION_AUDIT_SHARE_LINK_REVOKED`).
- Bug fixes found in R544: re-normalizing an envelope trust store that already carried both `encryptionKeys` and `recipients` rejected duplicate recipient ids (`trust_store_recipients_invalid`), and `recipients` wrongly included the general encryption key; normalization now keeps explicit recipient ids and tolerates idempotent re-normalization. Share-link responses were redacted at the `token` field by `sendRedactedJson`, breaking revoke by token; the response also exposes `shareToken` while `url` stays usable. The R539–R541 archive test clock was hard-coded to 12:00 UTC and broke key-chain validation (overlap/gap) once the wall clock passed it; it is now based on current time plus a buffer.
- Tests: `trace-anomaly.test.ts` R544 multi-recipient envelope unwrap/export/verify/import, unauthorized recipient, auto-rotation schedule/audit/rotationHistory, interrupted import progress and trust-store rotation during import; `console-views.test.ts` R544 validation, exception priority and multi-timezone windows, L2 skip and L3 extra route, maintenance suppression, ack after L3 with audit/duplicate/auto-stop, dual approval request/same-operator 403/approve/reject/inline token, annotations CRUD audit, per-actor anomalies, signed share-link read-only/expiry/tamper/revoke, auto-rotation endpoint and import-progress endpoint, plus panel hooks.

### R543 resumable encrypted archive stream, alarm quiet/level 3, zoned schedule merge/approvals and audit trends/share (27 December 2026)

- Resumable encrypted task archive stream: `task-archive-stream.ts` adds AES-256-GCM data chunk encryption (12-byte IV, 16-byte tag, AAD `mcp-aio.task-archive-stream.v1:data:v1`), trust-store keys (`encryptionKeyId`, `encryptionKey`/`encryptionKeys`/`previousEncryptionKeys`, `rotationPolicy {maxAgeDays,rotateAfterDays,graceDays,requireRotation,rotatedAt,nextRotationAt}`), `rotateTaskArchiveTrustStoreKey` and `checkTaskArchiveTrustStoreRotation`; verification decrypts and rejects wrong keys, and `importTaskArchiveStreamResumable` resumes from a checkpoint offset/hash/segment state without rereading committed bytes, with simulator/CLI flags `--encrypt`, `--encryption-key-id`, `--resume`, `--checkpoint`, `--simulate-interrupt-bytes`, `--rotate-trust-store`. Tests cover interrupted import, wrong key, resume after key rotation and old-key grace expiry.
- Alarm quiet windows and level 3: schedule config adds `alarmQuietWindows` (per-channel day/minute windows with optional timezone), `alarmTemplateRules` (severity/route/level conditions matched before channel or default template), `alarmLevel3Intervals` (1–100 when enabled; automatic level 3 is off until configured), `alarmEscalationWindows` (automatic level 3 only inside active windows; manual escalation remains possible). `retention_schedule_alarm_level3` is delivered and audited with suppressed channels, and manual `POST /api/observability/retention/schedule/alarm/escalate {level:3}` works. Tests cover suppression inside a quiet window, delivery outside it, level 3 inside the escalation window and blocked automatic level 3 outside it.
- Zoned schedule windows, state-limit merge and approvals: windows accept IANA `timezone` (400 `INVALID_RETENTION_SCHEDULE_TIMEZONE`) evaluated with DST-aware local-time conversion; `stateLimitsMerge: true|'merge'|'patch'|'delta'` merges limits per state and `null` removes a field, with `POST /api/observability/retention/schedule/state-limits/merge`; PUT/apply/approval sidecars store an operator `comment` (max 500, 400 `INVALID_RETENTION_SCHEDULE_COMMENT` including top-level apply comment), and `GET /api/observability/retention/schedule/approvals` lists approval history with comments and diffs. Tests cover timezone validation, DST crossing, delta merge, comment validation and approval history.
- Audit trends, multi-period and shared read-only views: XLSX exports include a `Trends` sheet with an embedded line chart part, audit accepts `periods` (JSON array or `from..to|label`; 400 `INVALID_RETENTION_AUDIT_PERIODS`) and returns per-row `periods` plus `periodList`/`multiPeriod`; audit views can be shared with `shared/sharedWith/ownerTokenId`, `POST .../audit/views/:id/share` toggles sharing with audit event `observability.retention.audit.view.shared`, other operators see shared views with `readOnly:true` and cannot edit/delete (409 `RETENTION_AUDIT_VIEW_READ_ONLY`). Panel adds periods, share, read-only and share-audit hooks.
- Bug fixes found in R543: event-store sanitizer key cap (20) dropped `sourceEventId`/`restoredFromEventId` from schedule restore and `suppressedCount`/suppressed channels from alarm audit after snapshot fields grew, fixed by ordering audit keys first; history now prefers the full sidecar approval comment over the 200-char event truncation; automatic level 3 default would fire on legacy stale alarms (breaking R542 level-2 expectations), so automatic level 3 stays disabled until `alarmLevel3Intervals` is configured; apply did not validate control characters in a top-level `comment`; audit view ownership treated env-admin (null token id) as owner of every view and hid shared views from listing, fixed with `actor:<label>` identity fallback and visibility filtering; share response now reports computed ownership/canShare fields on list.
- Tests: `trace-anomaly.test.ts` R543 resumable/encrypted stream, wrong key, trust-store rotation and grace expiry; `console-views.test.ts` R543 quiet window, escalation window, conditional templates, level 3, timezone/DST, state-limit merge, approval comments, multi-period JSON/XLSX chart, shared read-only views and panel hooks.

### R542 streaming archive, alarm level 2, schedule windows/bulk approval and audit XLSX/views (27 December 2026)

- Streaming task archive: `console/agent-env-mcp-server/src/lib/task-archive-stream.ts` exports and imports the full archive as framed chunks (`MCP-AIO-TASK-ARCHIVE-STREAM/1` magic, 4-byte big-endian lengths, JSON records and raw `D` chunks ≤ 64 KiB, no base64 in memory), includes manifest, anchor, key ring, `rotationHistory`, segment list, `streamHash` and Ed25519 `packageSignature` over `mcp-aio.task-archive-stream.v1\n<footerHash>\n<keyId>\n<signedAt>`. Offline `verifyTaskArchiveStream` validates structure, hash, signatures, every segment archive and a JSON trust store (signer and package signer must be trusted) with codes `TASK_ARCHIVE_STREAM_CORRUPTED|TRUNCATED|HASH_MISMATCH|KEY_MISMATCH|NO_MANIFEST`, `TASK_ARCHIVE_TRUST_STORE_MISMATCH|INVALID`. Import stages into a sibling directory and atomically renames; a truncated stream returns `TASK_ARCHIVE_STREAM_TRUNCATED` and creates no target. CLI `scripts/task-archive-stream.mts` and npm scripts `export/import/verify:task-archive-stream`; tests cover full export/import, wrong/empty trust store, corrupted byte, truncated stream and repeated import (`TASK_ARCHIVE_STREAM_TARGET_EXISTS`).
- Alarm escalation level 2 and per-channel templates: schedule config adds `alarmEscalationIntervals` (1–100, default 2; 400 `INVALID_RETENTION_SCHEDULE_ESCALATION_INTERVALS`) and `alarmChannelTemplates: {webhook?,paging?}` (strings ≤ 4000; 400 `INVALID_RETENTION_SCHEDULE_ALARM_TEMPLATES`) used when a channel has no own template. `retention_schedule_alarm_level2` is delivered when a stale alarm reaches `missedIntervals >= threshold + escalation`, an error alarm ages past `max(1s, intervalMs * escalationIntervals)`, or manual escalation; level-1/level-2 events are audited once per fingerprint with `level` and route failures, and state (`level2Notified/Fingerprint/At/EventId/Count/Deliveries`) resets on fingerprint change. Endpoints: `GET .../schedule/alarm`, `.../alarm/deliveries`, `.../alarm/templates`, `POST .../alarm/escalate` (409 `RETENTION_SCHEDULE_ALARM_NOT_ACTIVE`), `POST .../alarm/retry/:id` (404 `DELIVERY_JOB_NOT_FOUND`) and bulk `POST .../alarm/retry`. Panel shows `data-retention-alarm-deliveries` with retry, refresh, escalation and level-2 delivery status.
- Schedule windows, per-state limits, diff preview and bulk approval: config adds `windows` (`id`, `days` 0–6, `startMinute` 0–1439, `endMinute` 1–1440, optional interval/states) and `stateLimits` per retention state (`chain`, `exports`, `osirisStallAlerts`, `slaDeliveries`, `skillSyncState`, `tasks`). Validation returns 400 `INVALID_RETENTION_SCHEDULE_WINDOWS`, `RETENTION_SCHEDULE_WINDOW_CONFLICT` (with `conflicts`), `INVALID_RETENTION_SCHEDULE_STATE_LIMITS`; scheduled runs are skipped outside windows (manual bypass), status exposes `windowActive`, `currentWindow`, `nextWindowAt`, and `retentionPolicyPreview` merges state limits. `POST .../schedule/preview` (and `PUT ...?preview:true`) returns preview/diff/previewHash/candidate effectiveLimits without saving. `POST .../schedule/apply` requires `confirm:true` (400 `RETENTION_SCHEDULE_APPLY_CONFIRM_REQUIRED`), rejects stale hashes (409 `RETENTION_SCHEDULE_PREVIEW_STALE`), supports `reject:true`, persists atomically, restarts the timer, audits `observability.retention.schedule.bulk_approved` and keeps restorable snapshots in `retention-prune-schedule-snapshots.json`. Panel adds windows/limits JSON fields, preview diff and confirmed bulk approval.
- Audit grouping, XLSX/JSON exports and saved views: audit adds group options `actor|trigger|token` (400 `INVALID_RETENTION_AUDIT_SUMMARY|GROUP`); comparison exports CSV per group (actor header unchanged), JSON (`mode:compare`, `groupBy`, `periods`, `rows` with `periodA/periodB/delta/changes`, `changesByActor`, `events`) and XLSX (Comparison, Changes by Group, Changes by Actor, Events). Normal audit adds `changesByActor` and XLSX (Audit Events, Changes by Actor, Changes); XLSX is a minimal in-process ZIP workbook with no new dependencies. Saved views persist in `retention-audit-views.json` via `GET/POST .../audit/views` and `PUT/DELETE .../audit/views/:id` (400 `INVALID_RETENTION_AUDIT_VIEW_NAME|PAYLOAD`, 404 `RETENTION_AUDIT_VIEW_NOT_FOUND`, 409 duplicate name, max 50, audited saved/deleted). Panel adds group buttons, exports and saved-view save/apply/delete.
- Bug fixes found in R542: schedule update treated config `dryRun:true` as preview (preview now requires explicit `preview:true`); preview `effectiveLimits` used current limits instead of the candidate patch; event-store 200-character truncation broke schedule history `before`/`after` snapshots after adding windows/templates, fixed by bounded snapshot sidecar; history/restore omitted `observability.retention.schedule.bulk_approved`; invalid explicit `groupBy` returned summary error instead of group error.
- Tests: `trace-anomaly.test.ts` R542 stream export/verify/import/corruption/truncation/trust store; `console-views.test.ts` R542 covers alarm escalation/templates/delivery history/retry/escalate and inactive 409, window/state-limit validation/conflicts, preview/apply/reject/stale/confirm, status policy limits, trigger/token comparison CSV/JSON/XLSX, normal/summary JSON+XLSX, saved views CRUD and panel hooks; `retention-prune-browser.mjs` adds escalation/templates, preview+bulk approval, alarm deliveries, compare XLSX/JSON, normal XLSX and saved view steps (syntax checked, full run in CI Chromium).

### R541 archive re-sign, schedule history restore, package signature, alarm notifications and audit comparison (27 December 2026)

- Automatic archive re-sign after rotation: `resignTaskArchiveManifest(archiveDir, { nowMs?, force? })` re-signs the current manifest with the active key, writes the previous manifest to `archive-manifest.previous.json` (atomic, never listed as a segment), returns `resigned/status/skipped/previousKeyId/activeKeyId/manifestHashBefore/manifestHashAfter/backupFile`, and leaves no manifest in an unverifiable state (the old manifest verifies as retired until the new one is written). `rotateTaskArchiveSigningKey(dir, { resign: true })` and `rotateAndResignTaskArchive(dir)` combine rotation with re-sign; `POST /api/observability/retention/tasks-archive/rotate-key` and `npm run rotate:task-archive-key` re-sign automatically. `POST /api/observability/retention/tasks-archive/resign` runs the re-sign task on demand (`force` optional), `GET .../tasks-archive/resign` returns the state, and `GET /api/observability/retention` exposes `tasks.archive.signing` (active key, ring) and `tasks.archive.resign` (status, hashes, backup, lastEventId); `observability.retention.archive.resigned` records the audit entry with key/hash/backup. Panel shows the status and a `re-sign` button (`data-retention-archive-resign`, `data-retention-archive-resign-action="resign"`).
- Schedule configuration history and restore: `readRetentionScheduleHistory` reads both `observability.retention.schedule.updated` and `observability.retention.schedule.restored` with parsed `before`/`after` snapshots and `restorable`; `GET /api/observability/retention/schedule/history` returns the history. `POST /api/observability/retention/schedule/restore` (alias `/schedule/history/restore`) requires `{ eventId, confirm: true }` (400 `INVALID_RETENTION_SCHEDULE_EVENT_ID`, `RETENTION_SCHEDULE_RESTORE_CONFIRM_REQUIRED`; 404 `RETENTION_SCHEDULE_EVENT_NOT_FOUND`; 400 `RETENTION_SCHEDULE_HISTORY_UNAVAILABLE` when the snapshot is invalid), restores the `before` snapshot (including `alarmAfterIntervals`), reschedules the timer, and audits both `observability.retention.schedule.updated` with `restoredFromEventId` and `observability.retention.schedule.restored` with `sourceEventId`. Panel shows before/after rows and a confirmed one-click restore (`data-retention-schedule-history`, `...history-restore`, `restore-confirm`/`restore-cancel`).
- Package second-level signature and offline key chain: archive packages now carry `packageSignature` (Ed25519 over `mcp-aio.task-archive-package.v1\n<contentHash>\n<keyId>\n<signedAt>`, where contentHash covers the canonical package envelope without `packageSignature`). Offline `verifyTaskArchivePackage` reports `packageSigned`, `packageSignatureValid`, `packageSignature{keyId,signedAt,contentHash,reason}` and `keyChain{valid,activeKeyId,keyCount,keys,issues}`; missing signature fails with `TASK_ARCHIVE_PACKAGE_SIGNATURE_MISSING`, changed/replaced content with `TASK_ARCHIVE_PACKAGE_SIGNATURE_INVALID`, expired signer key with `TASK_ARCHIVE_PACKAGE_KEY_EXPIRED`, and invalid/overlapping/gapped/multiple-active chains with `TASK_ARCHIVE_KEY_CHAIN_INVALID` (exported `validateTaskArchiveKeyChain`). CLI verify prints the package signature and key chain. Tests cover content swaps, whole-package replacement with expected fingerprint/hash, missing signature and a signature made after key validity ended.
- Per-interval alarm thresholds and SLA notifications: schedule config adds `alarmAfterIntervals` (aliases `alertAfterIntervals`, `missedIntervalsThreshold`, `alarmIntervals`, `staleAfterIntervals`; integer 1–100, default 2; 400 `INVALID_RETENTION_SCHEDULE_ALARM_INTERVALS`), exposed in config and as `alarm.thresholdIntervals`/`alarm.thresholdMs`; stale alarm reasons include `missed_intervals` (plus `missed_two_intervals` at the default threshold 2). Active alarms are delivered to every SLA route with channels (webhook/paging) through `SlaDeliveryService.deliver` using event `retention_schedule_alarm`, recorded as `observability.retention.schedule.alarm` with fingerprint/routes/deliveries. Notification state in `retention-prune-alarm-state.json` suppresses repeated notifications for the same alarm fingerprint (codes + reasons + lastStatus + threshold) across polls and repeated failing runs, and resets on recovery; status exposes `notified`, `notifiedAt`, `firstNotifiedAt`, `notificationCount`, `lastNotificationEventId`, `deliveryRoutes`, `lastDeliveries`. Forced failure hook: `POST /api/observability/retention/schedule/run` with `{ confirm: true, simulateError: true }` (aliases `forceError`, `simulateFailure`, `fail`) or env `AGENT_ENV_RETENTION_SCHEDULE_FORCE_ERROR=1` / `AGENT_ENV_RETENTION_PRUNE_FORCE_ERROR=1` records a failed run (`RETENTION_SCHEDULE_FORCED_ERROR`) with audit and alarm; 400 `INVALID_RETENTION_SCHEDULE_SIMULATE_ERROR` for invalid flags. Panel adds the threshold field and notification status.
- Audit `actorTokenId` filter and period comparison CSV: `GET /api/observability/retention/audit` accepts `actorTokenId` (alias `actorToken`, max 200 chars, no control characters; 400 `INVALID_RETENTION_AUDIT_ACTOR_TOKEN_ID`) and binds it into cursor `filtersHash` only when set (existing cursors keep the same hash). `compare=periods` (aliases `1/true/actor/...`) with `compareFrom`/`compareTo` (aliases `from2/to2/period2From/period2To`) exports `retention-audit-compare-<date>.csv` with `actor,actorTokenIds,periodA_from,periodA_to,periodB_from,periodB_to,periodA_runs,periodA_changed,periodA_errors,periodA_dryRuns,periodA_applyRuns,periodA_droppedEntries,periodB_*,delta_runs,delta_changed,delta_errors,delta_dryRuns,delta_applyRuns,delta_droppedEntries,periodA_lastRunAt,periodA_lastEventId,periodB_lastRunAt,periodB_lastEventId` (deltas are B minus A). Invalid flag returns 400 `INVALID_RETENTION_AUDIT_COMPARE`, missing/bad ranges 400 `INVALID_RETENTION_AUDIT_COMPARE_RANGE`, non-CSV format 400 `INVALID_RETENTION_AUDIT_FORMAT`. Panel adds `actorTokenId`, `compareFrom`, `compareTo` filters and `data-retention-audit-export="actor-compare"`.
- Bug fixes found in R541: package key chain `valid` now treats expired signer keys as invalid (not only malformed chains); alarm fingerprint no longer includes `lastRunAt`/`lastAuditEventId` so repeated failing runs keep one notification for the same alarm; package signature payload authenticates `signedAt`/`keyId` so changing them invalidates the signature instead of bypassing expiry; restored schedule history tolerates R540 snapshots without `alarmAfterIntervals`.
- Tests: `trace-anomaly.test.ts` R541 covers re-sign/backup/already-active/rotate-and-resign and package signature/key chain swap, replacement, unsigned and expired-key checks; `console-views.test.ts` R541 covers threshold validation/config/history before/after/restore confirm+audit, stale alarm notification once per fingerprint, forced schedule error with critical alarm and audit, actorTokenId validation/filter, comparison range/format validation and CSV deltas, archive resign status/rotation and panel hooks; `retention-prune-browser.mjs` adds threshold save, history restore confirm and comparison CSV download.

### R540 archive key rotation, offline archive packages, schedule editing, trigger audit and alarm (27 December 2026)

- Signing key rotation: `rotateTaskArchiveSigningKey(archiveDir)` (and `POST /api/observability/retention/tasks-archive/rotate-key`, `npm run rotate:task-archive-key -- [--dir <dir>] [--json]`) creates a new Ed25519 key and keeps the old key in `task-archive-signing.key` (`keys[]`) and in the anchor key history (`keys[]` with `validFrom`, `validUntil`, `retiredAt`); top-level key fields always point to the active signing key. Verification trusts all keys from the key ring/anchor history (plus `expectedPublicKeyPems`/`expectedKeyIds` lists), accepts manifests signed by a retired key that was valid at `signedAt` with `keyStatus: "retired"` and a clear `TASK_ARCHIVE_MANIFEST_OLD_KEY` warning in `warnings`/`keyNotice`, and rejects old-key signatures made after `validUntil` with `TASK_ARCHIVE_MANIFEST_KEY_EXPIRED`. Rotation records `observability.retention.archive.key.rotated`. Anchor files without `keys` remain valid and are upgraded on the next append/rotation.
- Portable archive package and offline verification: `agent-env-mcp-server/src/lib/task-archive-package.ts` and one CLI `scripts/task-archive-package.mts` (`npm run package:task-archive -- ...`) build (`--dir <archiveDir> --out <package.json>`, `.gz` supported), verify offline (`--verify <package.json>`) and import (`--import <package.json> --out <archiveDir>`). The package carries the manifest, signature, anchor, key history and base64 segments; offline verification checks manifest hash, Ed25519 signature against the package/anchor key ring, anchor replacement, segment SHA-256/counters/gzip, missing/unlisted/corrupted segments, and optional `--expect-key-fingerprint`, `--expect-public-key`, `--expect-manifest-hash`. Import writes segments, manifest and the anchor into the target so `restore:tasks-archive` and archive reads work without server access.
- Schedule configuration API and panel: `GET /api/observability/retention/schedule` returns effective config, status, alarm and change history; `PUT|PATCH|POST /api/observability/retention/schedule` (and `/config`) edits `intervalMs`/`intervalMinutes` (100 ms–7 d), `orphanMaxAgeMs`/`orphanMaxAgeHours` (60 s–365 d), `dryRun`, `enabled` with 400 codes `INVALID_RETENTION_SCHEDULE_INTERVAL|ORPHAN_MAX_AGE|DRY_RUN|ENABLED|PAYLOAD`. Config persists in `retention-prune-schedule-config.json`, reschedules the timer immediately, and writes `observability.retention.schedule.updated` (`changed`, before/after snapshot) for every change. `POST /api/observability/retention/schedule/run` requires `{ confirm: true }` (400 `RETENTION_SCHEDULE_RUN_CONFIRM_REQUIRED`), runs the shared prune path with actor/operator trigger and `manual: true`, and updates schedule state. Panel adds `data-retention-schedule-config`, fields `intervalMinutes|orphanMaxAgeHours|dryRun|enabled`, save and confirmed run-now buttons.
- Audit trigger filter and per-actor CSV summary: `GET /api/observability/retention/audit` accepts `trigger=operator|schedule|all` (400 `INVALID_RETENTION_AUDIT_TRIGGER`) bound into `filtersHash`, and `summary=actor` (aliases `groupBy`, `aggregate`; requires/defaults CSV; 400 `INVALID_RETENTION_AUDIT_SUMMARY`) returning `retention-audit-actors-<date>.csv` with header `actor,runs,changed,errors,dryRuns,applyRuns,changedStates,errorStates,droppedEntries,...,lastRunAt,lastEventId`. Panel adds trigger filter and `data-retention-audit-export="actor-summary"`.
- Schedule alarm: `GET /api/observability/retention` exposes `schedule.alarm` and top-level `alarm` with `active`, `severity` (`warn`/`critical`), `reasons` (`last_run_error`, `missed_two_intervals`), `codes` (`RETENTION_SCHEDULE_ALARM_ERROR|STALE`), `missedIntervals`, `thresholdMs`, `lastRunAt`, `lastStatus`, `lastAuditEventId`, `auditLink` (`/api/observability/retention/audit?eventId=<id>`). Alarm adds `schedule:alarm:<reasons>` to `health.warnings` and raises `health.status` (`critical` on error, `warn` when otherwise ok). Panel renders `data-retention-schedule-alarm` and the last-audit link.
- Bug fixes found in R540: schedule change history was empty because `events.list` without `since` starts after the latest sequence (now pinned to the epoch); synthetic anchor top-level key no longer overwrites the retired key `validFrom`/`validUntil` from anchor/key history; key validity no longer rejects manifests signed before `validFrom` due to clock/timestamp skew, only signatures after `validUntil`.
- Tests: `trace-anomaly.test.ts` R540 covers rotation key ring/anchor validity, retired-key verification warning and old-key expiry, append with new key, package build/offline verify, tamper/missing/anchor/fingerprint failures, CLI verify/import and imported archive read; `console-views.test.ts` R540 covers schedule GET/validation/PUT/history, manual run confirmation, trigger filter and validation, per-actor CSV summary, stale/error alarm with audit link and health warning, key rotation endpoint and panel hooks.

### R539 signed archive manifest, verify-report key checks, prune schedule, NDJSON audit and multi-page E2E (27 December 2026)

- Signed task archive manifest: `archive-manifest.json` keeps `version: 1` and adds an Ed25519 `signature` (`algorithm`, `keyId`, `publicKeyFingerprint`, `publicKeyPem`, `signature`, `signedAt`) over `mcp-aio.task-archive-manifest.v1\n<manifestHash>`. The signing key lives in `task-archive-signing.key` next to the archive directory (not inside it); `task-archive-manifest-anchor.json` (or `<archive-basename>.manifest-anchor.json` for other archive names) stores the trusted manifest hash/key outside the archive. Restore, archive read and prune verify signature, trusted key and anchor. Replacing the manifest together with its segments fails with clear codes: `TASK_ARCHIVE_MANIFEST_UNSIGNED`, `TASK_ARCHIVE_MANIFEST_SIGNATURE_INVALID`, `TASK_ARCHIVE_MANIFEST_KEY_MISMATCH`, `TASK_ARCHIVE_MANIFEST_KEY_MISSING`, `TASK_ARCHIVE_MANIFEST_REPLACED` (anchor mismatch/missing), `TASK_ARCHIVE_MANIFEST_ANCHOR_INVALID`, `TASK_ARCHIVE_MANIFEST_INVALID`, plus segment codes `TASK_ARCHIVE_SEGMENT_MISSING|CORRUPTED|UNLISTED`. 409 responses include `codes` and `issues`; prune records `errorCode`/`errorCodes`/`issues`, `archiveIntegrity` on success and an `observability.retention.archive.integrity` audit event on failure. Copies outside the key directory can be verified with `expectedPublicKeyPem`, `expectedKeyId` or `allowEmbeddedKey: true`.
- Verifier CLI key and error summary: `--verify-report` accepts `--expect-public-key <pem>` (aliases `--expected-public-key`, `--public-key`) and `--expect-key-fingerprint <fp>` (aliases `--expected-key-fingerprint`, `--fingerprint`; `ed25519:<24hex>`, `sha256:<hex>`, full hex or `key_<12hex>`). Mismatches exit 1 with reason `expected_key_mismatch`, rows expose `expectedKeyValid`/`publicKeyFingerprint`. `--error-summary-csv <csv>` and `--error-summary-json <json>` (aliases `--errors-csv|json`, `--error-report-csv|json`) write batch/directory/file/verify-report errors: CSV header `scope,id,status,code,reason,file,message,errors`; JSON `{ version: 1, generatedAt, mode, ok, totalErrors, failed, usageErrors, errors }`; write failure exits 2.
- Scheduled retention prune: `AGENT_ENV_RETENTION_PRUNE_SCHEDULE_ENABLED` (default true), `AGENT_ENV_RETENTION_PRUNE_INTERVAL_MS` (default 6 h, 100 ms–7 d), `AGENT_ENV_RETENTION_PRUNE_DRY_RUN` (default true) and `AGENT_ENV_RETENTION_PRUNE_ORPHAN_MAX_AGE_HOURS|_MS` (falls back to `AGENT_ENV_SLA_EXPORT_ORPHAN_MAX_AGE_*`, default 24 h). Every run uses the shared prune path with `trigger: "schedule"`, actor `scheduler`, records `observability.retention.pruned` (plus integrity event on failure) and persists `retention-prune-schedule.json` (runs, lastRunAt, lastStatus, lastEventId, lastSummary, nextRunAt). `GET /api/observability/retention` and the operator panel expose `schedule` with `data-retention-schedule*` hooks.
- Audit NDJSON and filters: `GET /api/observability/retention/audit` accepts `format=ndjson` (`application/x-ndjson`, one event per line), `eventId`, total count range `minCount`/`maxCount` and named ranges (`minDroppedTasks`/`maxDroppedTasks`, `minDroppedEntries`, `minDroppedFiles`, `minDroppedAlerts`, `minDroppedDeliveries`, `minDroppedRuns`, `minArchivedTasks`, `minArchiveRotations`, `minArchiveRotatedFiles`, `minOrphanFiles`). Validation returns 400 `INVALID_RETENTION_AUDIT_EVENT_ID`, `INVALID_RETENTION_AUDIT_COUNT_RANGE` or `INVALID_RETENTION_AUDIT_FORMAT`; `filtersHash` binds `eventId` and all count ranges. Events add `trigger` and `archive` (`signed`, `manifestHash`, `keyId`, `errorCodes`). Panel adds `eventId|minCount|maxCount` filters and NDJSON export.
- Cursor bug fix: `after` now returns the last `limit` eligible newer events (`eligible.slice(-limit)`) so `prev` from page 3 returns page 2 and from page 2 returns page 1 instead of jumping to page 1.
- E2E: `console/tests/retention-prune-browser.mjs` seeds at least 12 audit events, verifies three pages in both directions (`next` then `prev`) with identical/disjoint page ids, NDJSON download, `eventId` filter, and panel schedule status.
- Tests: `trace-anomaly.test.ts` R539 covers Ed25519 signature/anchor/key/fingerprint, moved-copy options, unsigned/tampered/replaced manifest codes, prune refusal, `--verify-report` key/fingerprint and CSV/JSON error summaries; `console-views.test.ts` R539 covers NDJSON, eventId/count validation and ranges, cursor context binding, 3-page prev/next consistency, schedule status and tampered-manifest prune audit/409 codes.

### R538 audit cursor/export, gzip archive manifest, batch report CLI, orphan plan and multilingual E2E (27 December 2026)

- Prune audit cursor and export: `GET /api/observability/retention/audit` accepts stable `before`/`after` cursor tokens `{ v: 1, filtersHash, anchor: { ts, seq, id } }`; the hash binds `from`/`to`/`actor`/`dryRun`, and changed filters return 400 `INVALID_RETENTION_AUDIT_CURSOR_CONTEXT` with a clear message. Malformed tokens return 400 `INVALID_RETENTION_AUDIT_CURSOR`; cursor plus `page` or both cursors return `INVALID_RETENTION_AUDIT_PAGING`. `pagination` adds `mode`, `direction`, `nextCursor`, `prevCursor` alongside existing page fields. `format=csv|json` exports all matching events with download headers (`INVALID_RETENTION_AUDIT_FORMAT`); the panel uses cursor prev/next and adds CSV/JSON export buttons.
- Task archive manifest and gzip: archive segments are written as `YYYY-MM-DD.jsonl.gz` (and `.partN.jsonl.gz`) and `archive-manifest.json` stores version, totals, and per-segment entries/bytes/rawBytes/sha256. Restore and archive APIs verify the manifest and gzip content: missing (`missing_segment`), corrupted (`corrupted_segment`), unlisted (`unlisted_segment`) and malformed (`manifest_invalid`) issues return 409 `TASK_ARCHIVE_INTEGRITY_ERROR` with `issues`; CLI exits 2 and prints each issue. Legacy plain `.jsonl` archives without a manifest remain readable.
- SLA verifier CLI batch and reports: `npm run verify:sla-export` accepts repeated `--dir` for a batch, writes per-directory signed reports and an optional signed aggregate `--report` (`mode: "batch"`), and `--verify-report <file>` checks one or more signed reports. Human output adds numbered directories, `BATCH SUMMARY`, `REPORT SUMMARY`, and readable `verify-report ... ERROR` lines. Exit codes stay 0 verified / 1 verification failure / 2 usage or read error.
- Orphan retention: `AGENT_ENV_SLA_EXPORT_ORPHAN_MAX_AGE_HOURS` (1–8760, default 24; optional `AGENT_ENV_SLA_EXPORT_ORPHAN_MAX_AGE_MS`) sets the orphan threshold in status, policy and prune. Dry-run prune returns `filesToDelete`/`plannedFiles`, `plannedBytes`/`bytesToDelete` and `orphanPlan` with file names, sizes and total bytes. Orphan scanning skips symlinks, and deletion checks `realpath` containment and regular-file type so files outside the exports directory are never removed.
- E2E: `console/tests/retention-prune-browser.mjs` downloads audit CSV/JSON from the panel, checks the gzip archive and manifest, and switches through en/pl/de/es/fr/uk verifying key retention texts in every language.
- Tests: `trace-anomaly.test.ts` R538 adds gzip/manifest integrity, missing/corrupt/unlisted segments, restore CLI failures, batch `--dir`, signed aggregate report and `--verify-report`; `console-views.test.ts` R538 adds audit cursor before/after/context/export, orphan threshold/plan/containment and UI hooks.

### R537 archive rotation/restore, prune audit UI, signed recursive verifier, cursor v3 and browser E2E (27 December 2026)

- Task archive rotation and restore: `observability-tasks-archive/*.jsonl` is bounded by `AGENT_ENV_TASK_ARCHIVE_MAX_BYTES` (default 20 MiB) and `AGENT_ENV_TASK_ARCHIVE_MAX_FILES` (default 90). Segments use `YYYY-MM-DD.jsonl` then `YYYY-MM-DD.partN.jsonl`; rotation keeps the newest files/bytes and records `observability.retention.archive.rotated` with reason, limits and removed files. Prune returns `archiveRotations`/`archiveRotatedFiles`; retention policy/health expose archive limits and `overLimit`. New operator endpoints `GET /api/observability/retention/tasks-archive` (from/to/owner/limit<=500/offset) and `POST .../restore` (dryRun default true, refreshUpdatedAt default false) plus CLI `npm run restore:tasks-archive -- --dir ... [--restore <tasks.json>] [--dry-run] [--refresh-updated-at] [--json]`.
- Prune audit UI and orphan report: `GET /api/observability/retention/audit` lists `observability.retention.pruned` newest first with from/to/actor/dryRun filters and page/limit<=100 pagination; `GET /api/observability/retention/orphans?format=csv|json` downloads the orphan report. Operator panel adds audit history rows (time, actor, dryRun, counts), filters/paging, orphan CSV/JSON download links and archive limit display.
- Directory verifier: `npm run verify:sla-export -- --dir <dir> --chain <chain> [--recursive] [--include-nonstandard] [--key <pem>] [--json] [--report <file>]`. Symlinks resolving outside the root are skipped (`symlink_outside_directory`) and directory symlinks are not traversed. Results include `exportFileSha256`. Reports carry an Ed25519 signature plus SHA-256 hash (`integrity`); without `--key`/`SLA_EXPORT_REPORT_SIGNING_KEY` an ephemeral key is embedded for offline verification.
- Recommendation cursor v3: token `{ v: 3, asOf, filtersHash, limit, offset, key }`; `filtersHash` binds `limit`/`offset`. Page-size changes on v3 return 400 `INVALID_RECOMMENDATION_CURSOR_CONTEXT` unless `allowPageSizeChange=1|true`; new cursors record the new page size. Legacy v2 tokens remain accepted and upgrade to v3 on the next page; `page` + `after` still returns `INVALID_RECOMMENDATION_PAGING`.
- E2E: new `console/tests/retention-prune-browser.mjs` drives dry-run -> confirmation -> real prune in the operator panel, checks the archive, orphan CSV/JSON downloads and audit history/filter, and cleans its temp home; added to the CI browser job.
- Tests: `trace-anomaly.test.ts` R537 adds archive rotation/byte limits/filtered reads/restore/CLI, signed recursive verifier/symlink containment/key identity and cursor v3/v2 compatibility; `console-views.test.ts` R537 adds strict/allowed page-size changes, legacy v2 upgrade and wrong hash, archive API, audit API filters/paging/400s, orphan download API and UI markers.

### R536 cursor context binding, retention prune actions, directory verifier and task archive (27 December 2026)

- Recommendation cursor context: cursor tokens are now version 2 `{ v: 2, asOf, filtersHash, key }`; `filtersHash` is a SHA-256 of the normalized filters and effect window (`windowMinutes`, `afterMinutes`, name, group, kind, severity, dataOnly, expand). Reusing `after` with changed filters/window returns 400 `INVALID_RECOMMENDATION_CURSOR_CONTEXT` (localized message in pl/en/de/es/fr/uk); old or unknown cursor versions return 400 `INVALID_RECOMMENDATION_CURSOR`. Call health panel maps the context code to the localized message.
- Retention prune: new operator endpoint `POST /api/observability/retention/prune` (`dryRun` default true, real run `{ "dryRun": false }`) computes actions for the SLA chain/exports, orphan export files, osiris stall state, SLA deliveries, skill sync state and tasks (with JSONL archive). Response includes `actions`, `orphans` report, `audit` (actor, timestamp, event id), latest `health` and `retention`. Every call records `observability.retention.pruned` with actor, dryRun, changed states and dropped counts. `GET /api/observability/retention` now adds aggregate `health` (`ok|warn|critical`, warnings, per-state metrics), per-state export orphan rows (`id`, `sizeBytes`, `mtimeAt`, `ageMs`, `olderThanOrphanMaxAge`), task `byOwner`, task archive status and `orphanBytes`. Operator panel adds dry-run preview, confirm/cancel buttons, health, orphan list, byOwner and archive status.
- Directory verification: `npm run verify:sla-export -- --dir <dir> --chain <chain> [--json] [--report <file>]` scans all `slaexp_<16hex>.json` files in sorted order, verifies them against the chain in one pass, writes a JSON report artifact (default `<dir>/sla-export-verification-report.json`) and prints a summary. Exit 0 verified / 1 verification failure / 2 usage, unreadable/missing/empty directory, unreadable chain or report write error. File-list mode is unchanged and also accepts `--report`.
- Task archive before prune: dropped tasks are appended as JSONL to `observability-tasks-archive/<YYYY-MM-DD>.jsonl` (mode 0600) before the state shrinks, both in explicit `prune(nowMs, { dryRun })` and on `persist()`. `load()` no longer silently drops tasks. `pruneObservabilityTasks` returns `droppedTasks`; the store prune returns `archived` and `archiveFile`. Retention status exposes `tasks.archive` and `tasks.byOwner` (retained tasks only).
- Review fixes in R535 modules: follow-up cursor pages now keep the original `asOf` snapshot in every `nextCursor` (server previously reset it to the current time when following `after`); skill sync load no longer silently prunes before explicit retention; task load no longer drops old tasks without archiving; osiris standalone prune uses the same UTC-day cutoff as the watcher; `pruneSlaExportFiles` supports dry-run planning without deleting files.
- Tests: `trace-anomaly.test.ts` R536 adds cursor context rejection (name/group/kind/severity/dataOnly/window/afterMinutes), v1/v99 tokens, directory verifier helper + CLI exit 0/1/2 and JSON report artifacts, task dry-run/real archive and persist archive regression; `console-views.test.ts` R536 adds 6-language context errors, >100-page cursor `asOf`/`filtersHash` stability, pageSize cap, prune authz/400/default dry-run/real/idempotence, audit events, orphan report, health, byOwner/archive, osiris/skill-sync prune actions and UI source markers.

### R535 recommendation cursors, multi-file verifier, retention status and task age (27 December 2026)

- Recommendation cursor streaming: list/export return `paging.nextCursor` (`X-Next-Cursor`); `after` continues strictly after the last row using a stable `{ v: 1, asOf, key }` sort key. `asOf` freezes the snapshot so new events do not duplicate or skip rows. Cursor is accepted by JSON, CSV and NDJSON export and by the list; invalid tokens answer 400 `INVALID_RECOMMENDATION_CURSOR` and `after` + `page` answers 400 `INVALID_RECOMMENDATION_PAGING`. Export `pageSize` now allows 1–1000 and pages above 100 are assembled from multiple 100-row chunks.
- Multi-file offline verifier: `npm run verify:sla-export -- <export1.json> <export2.json> ... --chain <chain.json|ndjson> [--json]` verifies all exports against one chain, prints per-file blocks and `SUMMARY: passed/total verified ...`, and exits 0 all ok / 1 verification failure / 2 usage, unreadable file or chain error. `--json` returns `{ ok, total, passed, failed, usageErrors, chainFile, chainFormat, chain, chainError, results }`.
- Retention status: new operator endpoint `GET /api/observability/retention` reports sizes, counts, `trimmedStart`, `trimmedAt`, oldest/newest timestamps and orphan files for the SLA audit chain, `sla-metrics-exports/`, `osiris-stall-alerts.json`, `sla-deliveries.json`, `skill-sync-state.json` and `observability-tasks.json`; `/api/observability/sla/queue/metrics/exports` embeds the same `retention` object and the operator panel renders `[data-retention-status]` rows. `GET /api/observability/osiris` adds a `retentionPolicy` preview of every limit.
- Task age retention: `observability-tasks.json` keeps at most 500 tasks and drops tasks older than 180 days while preserving complete task objects; trimming persists `trimmedStart`/`trimmedAt` without changing `version: 1`, and `evaluateSla` prunes before the watch pass.
- R534 review fixes and tests: corrected recommendation cursor tie ordering (severity high→medium→low, kind order ascending), hardened `pruneSlaExportFiles` against unlink-failure loops and returned real dropped ids, made task `prune()` persist metadata after in-memory load trimming; added cursor stability, >100-row paging, CLI exit-code, task retention and retention status regression tests in `trace-anomaly.test.ts` and `console-views.test.ts`.

### R534 streaming recommendation export, offline SLA verifier and retention (27 December 2026)

- Recommendation export without artificial caps: `GET /api/observability/recommendations/export` accepts `format=json|csv|ndjson`, strict `page`/`pageSize` (1–100) and streams CSV/NDJSON page by page with no 5,000-row cut. Every response sets `X-Total-Count`/`X-Returned-Count`; NDJSON starts with a `meta` line carrying total, returned, paging, filters and ranking. `never_used` stays folded unless requested, unknown `kind` values answer 400 `INVALID_RECOMMENDATION_KIND`, and the Call health `summary.groups` entries are clickable group filters with a clear button, export links carrying `group`, an NDJSON link and a request sequence guard against stale responses.
- Offline audit verifier and chain export: `npm run verify:sla-export -- <export.json> --chain <chain.json|chain.ndjson>` verifies the Ed25519 signature, content digest, `prevHash`/`entryHash` chain and file-to-entry match (exit 0/1/2, optional `--json`). New operator endpoint `GET /api/observability/sla/queue/metrics/exports/chain?format=json|ndjson` returns the full retained chain with persisted `chainState`. Usage is documented in `console/docs/sla-export-verification.md`.
- Retention with verifiability: `sla-metrics-audit-chain.json` and `sla-metrics-exports/` keep 200 entries / 90 days / 200 files / 20 MiB and prune oldest entries with their files, persisting `trimmedStart`, `firstIndex`, `trimmedAt` and deleting 24 h orphans; corrupt/oversized chains report an error instead of resetting. `osiris-stall-alerts.json` keeps 100 alerts / 30 days / 500 keys with persisted `trimmedStart`/`trimmedAt` and exposes `stallHistoryTrimmed`. `sla-deliveries.json` keeps 200 delivery records and 100 history entries for 365 days; `skill-sync-state.json` keeps 20 runs / 30 days, 200 backoffs / 7 days and a 2 MiB save cap. The stall watcher processes up to 100 tasks per pass (was 20) and returns `watched`/`watchLimit`/`truncated`.
- R533 bug review and tests: removed 50-page (5,000-row) caps in recommendation export and lookup loops, validated `kind` in list/export, reported chain file size/parse errors, guarded recommendation UI races, and added R534 regression tests in `trace-anomaly.test.ts`, `console-views.test.ts` and `call-health-browser.mjs`.

### R533 recommendation ranking, SLA export history and R530–R532 bug fixes (27 December 2026)

- Recommendation noise reduction: recommendations carry `impact` and a contiguous `rank` (impact, severity, calls), `summary.groups` ranks groups, `never_used` folds into `summary.neverUsed` and expands with `expand=never_used` (or `kind=never_used`), `dataOnly=1` drops never-used and zero-call schema rows, `severity=` filters severity, and `GET /api/observability/recommendations/export?format=csv|json` exports the full filtered ranking. Call health moves recommendations into the lazy `RecommendationPanel` with rank/impact, groups, never_used counter/toggle, filters and export links while keeping the `call-health` chunk budget (138,072 B ≤ 139,799 B).
- SLA export history and audit preview: chain entries now store the signature so `verifySlaMetricsChain` recomputes `entryHash` and checks sequential `prevHash` links (reporting `trimmedStart` for the 200-entry cap). New operator endpoints `GET /api/observability/sla/queue/metrics/exports` (history, chain status, disk verification) and `GET /api/observability/sla/queue/metrics/exports/:id/download` (signed file download) back the Call health panel; downloaded files verify offline with `verifySlaMetricsExport`.
- R532 gaps and bug fixes: JSON `/api/observability/export` includes `stallHistory` and `stallThresholdMinutes`; `osirisStalled` mirrors `stallThresholdMinutes`; `processQueue` persists prune-only dead-letter expiry without due jobs; stale osiris stall alert state for non-stalled tasks is pruned so later regressions start a fresh episode. Regression tests added in `trace-anomaly.test.ts`, `console-views.test.ts` and `call-health-browser.mjs`.

### R532 osiris stall escalation, signed SLA metrics export and flagged-route authz (27 December 2026)

- Osiris stall escalation: the SLA watch now routes stalled `osiris_*` tasks to the matching SLA route channels (`osiris_stalled`) with webhook quiet hours and paging bypass, sends one daily reminder per UTC day (`osiris_stalled_reminder`), escalates once to the second-level target after `AGENT_ENV_OSIRIS_STALL_LEVEL2_MS` (default 60 min, 1 s–30 d, `osiris_stalled_level2`), records bounded level history in `osiris-stall-alerts.json` and returns `reminders`, `escalated`, `queued`, `level2Minutes` in `osirisStalled`. `GET /api/observability/osiris` returns `stallHistory`, shown in Call health as `[data-osiris-stall-history]`. The loop model now exposes `stallThresholdMinutes`, closing the hard-coded R531 label.
- SLA metrics export: new operator endpoints `GET /api/observability/sla/queue/metrics?format=prometheus|json` and `POST /api/observability/sla/queue/metrics/export` render Prometheus 0.0.4 or JSON metrics, sign a canonical Ed25519 export file (`sla-metrics-exports/<id>.json`) and append a hash-linked entry (`prevHash`/`entryHash`) to `sla-metrics-audit-chain.json`; `verifySlaMetricsExport` checks content digest, signature and chain entry offline.
- Authz dynamic test: console integration server enables all `AGENT_ENV_EXTENDED_*` flags and probes every operator-gated mutating route in `src/server/consolidated-routes.ts` with an agent token, requiring 403; static scan now covers 380 mutating routes (306 gated, 74 exemptions).
- Next audit from console data: seeded demo telemetry showed low latency/cost (max p95 18 ms, 760 tokens, 0 errors) but 404 recommendations, mostly `never_used` and `large_schema_low_usage`; R533 candidate is recommendation ranking/grouping and noise reduction. Proof: `console/docs/proof/r532-audit.md`.

### R531 queue history, osiris stalled alerts and multi-file authz scan (27 December 2026)

- SLA queue history and metrics: `SlaDeliveryService` now persists bounded transition history (100 entries) and counters (`enqueued`, `attempts`, `retries`, `delivered`, `deadLettered`, `manualRetries`, `bulkRequeues`, `requeuedJobs`, `expired`, `queueFull`), plus `deadLetterAging` with oldest age, per-job `deadLetteredAt`/`ageMs`/`expiresAt`. Dead letters older than `deadLetterMaxAgeMs` (default 7 days) are automatically removed and counted once as `expired`. New operator endpoint `POST /api/observability/sla/queue/requeue` requires `confirm: true`, accepts optional validated `ids` (max 50) and `limit` (1–200), moves dead letters back to the queue up to the active cap and attempts up to one batch immediately; `GET /api/observability/sla/queue` returns metrics, aging and history. Call health shows metrics, aging, history, and a two-step bulk requeue (one confirm step with cancel) in six languages.
- Osiris stalled task alert: `buildOsirisTaskLoop(tasks, {nowMs, stallMs})` marks accepted/resolved tasks without verification past `AGENT_ENV_OSIRIS_STALL_MS` (default 24 h, clamp 1 s–30 d) as stalled, adds `totals.stalled`, `ageMinutes` and `stalled` per row. The SLA watch emits `observability.osiris.task.stalled` at most once per task, status and UTC day, stores bounded history in `osiris-stall-alerts.json` and returns `osirisStalled`; event schema, filter/description and the Call health panel (`[data-osiris-stalled]`) expose it.
- Authz scan extension: the route scan now walks every `.ts` file under the console (skipping tests/docs/scripts/locales) and includes `file` in results; it found and gated 18 mutating routes in `console/src/server/consolidated-routes.ts` (379 routes total, 305 operator-gated, 74 exemptions). New `route-authz-exemption-contract.ts` gives every exemption its own named test contract; the static audit fails on a missing/duplicate/orphan contract, and the dynamic console test probes all 74 exemptions with an agent token and asserts none returns 403.
- R530 gap closure and next audit: queue retry metrics and dead-letter aging are now observable; stalled accepted osiris tasks close the loop alert gap; long-job backpressure audit covered queue/expiry; tool descriptions still match runtime annotations (397 tools). Proof: `console/docs/proof/r531-audit.md`.

### R530 SLA delivery queue, automatic osiris tasks and authz scan (27 December 2026)

- SLA delivery queue: the SLA watch and digest now enqueue webhook/paging jobs instead of one-shot HTTP attempts. `SlaDeliveryService` caps the active queue at 200 (overflow records `queue_full`), keeps up to 50 dead letters, retries `network_error`, HTTP 429 and 5xx with exponential backoff (1m, 2m, 4m, 8m, 16m; max 5 attempts), dead-letters permanent failures immediately (SSRF block, response too large, other 4xx) and processes at most 10 due jobs per watch. New operator endpoints `GET /api/observability/sla/queue?limit` (redacted preview) and `POST /api/observability/sla/queue/:id/retry` (manual reset and immediate attempt; 404/409/400). Overlapping SLA watch runs answer 409 `SLA_WATCH_BUSY`. Call health shows queue counts, limits, dead letters and a Retry button in six languages.
- Automatic osiris loop: the SLA watch turns `osiris_*` recommendations into operator MCP tasks (`accept`, idempotent when any task exists for that recommendation), keeping the normal evidence resolve and verification flow. New `mcp-aio-osiris-task-loop-v1` metric in `GET /api/observability/osiris` reports totals, effective rate, resolution rate, by-kind counts and redacted task rows; Call health shows the loop summary.
- Authz audit: all 361 mutating console routes are now covered. 287 carry `requireOperatorRole` and 74 explicit exemptions are classified as `public_auth`, `self_service` or `read_only` in `route-authz-policy.ts`; every operator-gated route rejects an agent token with the admin scope in a dynamic test, and the new static scan test `route-authz-audit.test.ts` fails when a new mutating route has neither role nor exemption.
- New audit fixes: `GET /api/observability/tasks` rejects non-digit `limit`/`offset` with 400 `TASK_PAGING_INVALID`; Call health task table adds row numbering and previous/next paging in six languages; tool descriptions are verified against runtime annotations for side effects and retry safety; SLA queue caps and watch busy guard provide backpressure.
- R529 gap closure and proof: read-only POST helpers are now an explicit documented allowlist, SLA one-shot delivery is replaced by the queue, and `console/docs/proof/r530-audit.md` records findings, tests, limits and R529 closure. Docs, CHANGELOG and site point in `lazy-{en,pl,de,es,fr,uk}.ts` updated.
### R529 deep audit, SLA delivery, effectiveness alert and osiris loop (26 December 2026)

- Audit fixes with regression tests: every mutating fleet-overview route and `POST /api/feedback/:id/review` now requires the operator role; `GET /api/git/insights` and `/api/git/release-notes` accept `commits` as digits only 1–1000 (400 `INVALID_COMMITS`); all AI provider fetches use `redirect: "error"`; global body limit checked with no gap; new `console/docs/mcp-surface.md` and `mcp-surface-docs.test.ts` tie `TOOL_GROUPS` and audited console routes to the code.
- SLA delivery: `AGENT_ENV_SLA_ROUTES` entries accept `channels` (webhook/paging, up to 5, http/https without credentials, redacted templates) and `quietHours`; `SlaDeliveryService` sends via `fetchGuarded`, dedupes for 24 h, suppresses webhook in quiet hours while paging bypasses, keeps bounded history (`sla-deliveries.json`, mode 0600); sent digest history (`sla-digest-history.json`, 60 entries) and `GET /api/observability/sla/deliveries|digests|digests/latest|digests/:date?format=md` are operator-only with strict validation.
- Effectiveness alert: `observability.effectiveness.decline` event (20th event type, webhook-capable) emitted at most once per UTC day with bounded alert history (`effectiveness-alerts.json`, 50 entries) and `GET /api/observability/effectiveness/alerts`.
- osiris-lite loop: `osiris_*` trace/feedback calls feed a read model with usage, errors, tokens, cost (`costUsd` optional 0–1000 in feedback reports, `AGENT_ENV_OSIRIS_COST_PER_MILLION_TOKENS_USD` default 0.6), new `osiris_error_pattern` and `osiris_cost_hotspot` recommendations, `GET /api/observability/osiris` and a Call health panel in six languages.
- Browser E2E: new `console/tests/sources-diff-browser.mjs` checks the Sources sync diff in six languages in CI; `call-health-browser.mjs` keeps effectiveness export checks in six languages and asserts the osiris panel. Docs, proof `console/docs/proof/r529-audit.md`, changelog and site point updated.

### R528 audit fixes, catalog diff, SLA routing and Call health E2E (26 December 2026)

- Audit fixes with regression tests: sync errors and state no longer keep raw secret/URL text and are bounded (`MAX_STATE_BYTES=2MB`, capped runs/sources/diffs/backoffs, mode 0600); `POST /api/observability/sla/evaluate` is admin-only so an agent token cannot mutate all owners' tasks; `CallHealthView.tsx` keeps `assignee`/`team`/`onCall` and escalation fields (owner labels were `—`); effectiveness `days`/`format` are validated strictly (400 on junk); source search errors are redacted and capped. Conscious limits are listed in the proof.
- `skill_sync` catalog diff: added/removed/changed skills against the previous cache, baseline on first sync, `diff` in manual results and `GET /api/sources`, `skills.sync.diff` event (webhook-capable) and Sources panel view in six languages.
- SLA escalation routing: `AGENT_ENV_SLA_ROUTES` resolves team, then on-call, then default, then fallback; first breach routes level 1 and a one-time second-level escalation fires after `AGENT_ENV_SLA_SECOND_LEVEL_MINUTES` with `observability.sla.escalated`; a once-per-UTC-day `observability.sla.digest` groups open regressions by route at `AGENT_ENV_SLA_DIGEST_HOUR_UTC`. Event type count is 19.
- Recommendation effectiveness: `byKind` groups, Monday UTC `cohorts`, sustained-decline `alert` (last 7 days vs previous 7, >=5 recommendations each, >=15 pt drop, >=3 consecutive declining days), `format=json|csv|md` export and alert/per-kind UI.
- Real-browser E2E: `console/tests/call-health-browser.mjs` runs in the CI widths job and checks queue actions, SLA breach, owner labels, second-level target, effectiveness alert/kind/export links in `en,pl,de,es,fr,uk`. Site point added to `lazy-{en,pl,de,es,fr,uk}.ts`; docs and proof `console/docs/proof/r528-audit-and-routing.md` updated.

### R527 automatic skill sync, SLA escalation and effectiveness (26 December 2026)

- Automatic skill sync (`console/agent-env-mcp-server/src/sources/sync.ts`): starts one run with the server and repeats every `AGENT_ENV_SKILL_SYNC_INTERVAL_MS` (default 6 hours; `AGENT_ENV_SKILL_SYNC=0` disables it). Each run syncs configured skill sources (not the manual MCP registry), logs one line with fetched/skipped/errors/entries, persists up to 20 runs in `$AGENT_ENV_HOME/skill-sync-state.json`, and exposes status in `GET /api/sources` (`skillSync`) and the Sources panel. A process-wide lock rejects overlapping runs; `AGENT_ENV_SKILL_SYNC_MAX_SOURCES` caps sources per run; a failing source enters exponential backoff (`AGENT_ENV_SKILL_SYNC_BACKOFF_MS`, capped at the interval) and is skipped without a network call until it expires.
- SLA and ownership escalation (`console/agent-env-mcp-server/src/store/observability-tasks.ts`, `console/server.ts`): queue API accepts `team` and `onCall`; the server runs an SLA watch on startup and every `AGENT_ENV_SLA_WATCH_INTERVAL_MS`, records one `sla_breached` transition and one `observability.sla.breached` event per regression cycle, and records one automatic `reminded` entry after an expired snooze. `POST /api/observability/sla/evaluate` runs the watch on demand. Event schema/filter/description and webhook recipe added; event type count is 16.
- Recommendation effectiveness timeline: `GET /api/observability/recommendations/effectiveness?days=30` returns daily buckets and totals computed from real tasks, also included in JSON export with `tasks=1`; Call health shows it through the lazy queue component. New UI strings in six languages; queue actions add team/on-call buttons. Tests in existing suites (`external-catalog`, `trace-anomaly`, `console-views`, `events-extension`, `host-smoke`).
- Real-browser E2E job `site-browser` in `.github/workflows/ci.yml` runs `console/tests/site-hermes-charts-browser.mjs` in Chromium on the served root site: Hermes install section with localized screenshot and code blocks plus all three R526 charts in six languages. Site point added to `lazy-{en,pl,de,es,fr,uk}.ts`. Docs updated; proof: `console/docs/proof/r527-automatic-sync-sla.md`.

### R526 observability loop, queue and SLA (26 December 2026)

- R526 verification now requires the complete 4x window (`nowMs >= window.endAt`, exposed as `verifiedWindowComplete`). Task, effect and regression changes emit OTLP log events (`observability.task|effect|regression`) with task id, status, triggers and window numbers.
- Regressions record a trigger taxonomy (`error_rate`, `pattern_recurrence`, `p95_latency`), per-trigger counts, CSV trigger columns and tool surface pin correlation (`surfacePin`, `surfaceDigest`, `surfaceChangedSinceAccept`). `observability.regression.opened` is added to the event schema with `taskId`/`trigger` filters and routes through existing webhook signing, retries, deliveries and replay; recipe in `console/docs/events.md`.
- Add `GET /api/observability/tasks/:id/report?format=json|md` investigation bundle (task, measurements/windows, history, proof links, SHA-256 export hashes) and `POST /api/observability/tasks/:id/queue` for assignee, acknowledge and snooze on open regressions, with 60-minute SLA aging in the task list and Call health. New UI strings in six languages; queue actions live in lazy `CallHealthQueueActions.tsx` to keep the call-health chunk budget.
- Site: add a step-by-step Hermes Agent install section in six languages with the active language's own text and screenshot, plus three colorful real-data charts (tool groups, p50/p95 latency, recommendation effect) in the lazy Speed section. Proof: `console/docs/proof/r526-observability-loop.md`.

### R525 composite regression filters, P95 reopen and observability review (26 December 2026)

- R525 `GET /api/observability/tasks` combines `status`, `regressed=1`/`0` and `verified=1`/`0` with AND. With `regressed=1` or `status=open` the filtered list is sorted before paging (`sort: "worst_regression"`): open `WORSE` regressions by highest error count, then higher error rate, oldest regression and id; other open tasks oldest first; then non-open tasks newest first. `limit`/`offset` paging fields use that stable order.
- R525 reopen for `resolved` and `verified` tasks also triggers on P95 latency growth using the existing R519 thresholds (`recentP95 >= 2.5x baselineP95`, >=5 samples each side, recent P95 >= 500 ms, baseline P95 > 0) and on return of the original error pattern. Trend adds `p95Regression` per window, `p95RegressionDetected` and `p95RegressionWindow`; regression and history numbers add `p95Ms`, `baselineP95Ms` and `p95Regression`; `regressionSummary` rows and the `open_regressions` reason/numbers expose P95 when it is the trigger.
- Review fixes in the R519–R525 observability module: exact error-rate comparison by count cross-multiplication (rounded 3-decimal rates no longer hide small changes on large samples); post-evidence trend ignores samples dated after `nowMs`; stored task timestamps normalised to UTC and task, `lastCallAt` and feedback-report sorts use epoch time; feedback pattern window excludes the exact start boundary; CSV fallback `[task_summary]` includes `verified`; shared trend cache in `listTasksWithTrends`. Regression tests added in `console/tests/trace-anomaly.test.ts` and `console/tests/console-views.test.ts` for composite filters/paging/order, P95 and pattern reopen of verified tasks, one-sample P95, future-dated samples, time-zone sorting, parallel task writes and CSV fallback.
- R525 research in `console/docs/research/round525-best-in-class.md`: gap table against MCP gateways, agent observability and MCP governance, ranking, defensible advantages, R526 plan and sources. Proof: `console/docs/proof/r525-regressions-and-review.md`.

### Add live Lethal Trifecta and gateway security posture self-audit (26 December 2026)

- Add `console/agent-env-mcp-server/src/lib/security-posture.ts` scoring the hub across six dimensions (`lethal_trifecta`, `output_guardrail`, `loop_guard`, `skill_provenance`, `memory_governance`, `trace_anomalies`) with 0-100 score, A-F grade, and `low`/`medium`/`high` Lethal Trifecta risk classification (pure ASCII English, zero external dependencies).
- Mount `GET /api/operator/security-posture` (`traces:read` + admin) in `console/server.ts` and add `console/tests/security-posture.test.ts`.

### Add identity-isolated read-only gateway response cache (26 December 2026)

- Add `console/agent-env-mcp-server/src/lib/gateway-cache.ts` (`gateway-cache-policy.json`, opt-in disabled by default): canonical SHA-256 cache keys strictly partitioned by `callerIdentity`, `profile`, `scopes`, `toolName`, and canonicalized arguments; deep-clone mutation safety; volatile-tool bypass; oversize skip; LRU eviction; and cross-domain write-through mutation invalidation.
- Wire `stores.gatewayCache` into `runtime.ts` `tools/call` dispatch, register `gateway-cache-policy.json` in `DECLARED_STORES` (`api-contract.ts`), mount `GET/PUT /api/operator/gateway-cache` and `POST /api/operator/gateway-cache/purge` in `console/server.ts`, and add `console/tests/gateway-cache.test.ts`.

### Close MCP bridge output-guardrail bypass and harden sanitization (26 December 2026)

- Share `outputGuardrailStore` via `UnifiedStores` in `runtime.ts` and enforce it on both `mcp_bridge_call` (`registerBridgeTools` `guardCall`) and dynamically mounted `bridge_*` native tools (previously only the console REST route ran `outputGuardrailStore`).
- Fix three logic bugs in `output-guardrail.ts`: neutralize multilingual/poisoning-scanner `high` prompt-injection lines in `sanitize` mode (not only English regex matches); decouple `redactPii` from `redactText` so `redactSecrets: false` never masks secrets and tighten `PHONE_CANDIDATE_RE` boundaries so digit runs inside tokens/keys are never corrupted; tighten `CARD_CANDIDATE_RE` boundaries to prevent partial matches inside 20+ digit tracking IDs.
- Add opt-in `wrapUntrustedOutput` structural demarcation (`<untrusted_tool_output source="...">...</untrusted_tool_output>`) with closing-tag breakout escaping (applied once on multi-chunk outputs) and regression tests in `console/tests/output-guardrail.test.ts`.

### Scope team-memory governance snapshots and memory reads to the caller role (26 December 2026)

- `GET /api/memory/governance` returned every proposal (including `value` for `security/` and `restricted/` keys) to any `memory:read` caller, and `GET /api/memory` (list and search) bypassed the namespace rules entirely, so a viewer token could read restricted notes. Both routes now derive the effective role from token scopes (`admin` → admin, `memory:write` → contributor, otherwise viewer) and filter through `filterVisibleMemoryRecords` / the new `snapshot(status, role)` parameter; snapshot counts and proposal lists are recomputed over visible items. Regression in `console/tests/team-memory-policy.test.ts` checks viewer/contributor/admin proposal visibility and asserts the route wiring. Zero `tools/list` drift (397 tools in 53 groups at 0.1.75). Proof: `console/docs/proof/team-memory-role-filtered-reads.md`.

### Fit `env_overview` into one answer (26 December 2026)

- On a hub with 20 or more skills `env_overview` passed the 24,000-character inline budget, so the first call an agent is told to make returned about 2,400 tokens of artifact notice instead of the orientation. It now returns tool counts per group (`toolGroupCounts`) and skill descriptions cut to 120 characters.
- The `toolGroups` list of names is gone from this answer: `tools/list` names the tools a session can call, `tool_search` finds one by task and `skill_list` returns whole descriptions. The tool schema is unchanged.
- Regression in `console/tests/overview-recovery.test.ts` builds a hub with 60 long skill descriptions and 200 memory keys.

### Automatic verification, regression summary and verified export (26 December 2026)

- R524 automatic verification: a `resolved` task with evidence moves automatically to `verified` when its R523 trend has the `4x` window `IMPROVED`, the `2x` window not `WORSE`, and the `4x` error count at most half of the baseline error count (baseline errors > 0, no regression detected). The task stores `verified`, `verifiedAt`, `verifyMeasurementId` and `lastVerification`, and `history[]` adds an entry with actor `system:effect-watch`, action `verified`, timestamp, `measurementId`, `numbers` (window stats, baseline and reduction), and `link` to `/api/observability/tasks/:id/trend?measurement=...`. A `verified` task that later gets a `WORSE` window or pattern recurrence returns to `open` with reason `REGRESSED`, `regressedFrom: "verified"`, `verified: false`, and regression/history entries with `statusFrom: "verified"`.
- R524 `regressionSummary` in `/api/observability/tools`, `/api/observability/recommendations`, `/api/observability/tasks` and `tasks=1` export: `open`, `verified`/`fromVerified`, `fromResolved`, `verifiedTasks`, `oldest` and `worst` (with task/subject, window stats, error rate, link and measurement id). New recommendation `open_regressions` (one per open regressed task, severity high on `WORSE`, reason, numbers and one step pointing at the measurement link); recommendation filters, paging, ownership and accept/dismiss apply.
- R524 `GET /api/observability/tasks` accepts `verified=1`/`0` (invalid -> 400 `TASK_FILTER_INVALID`), adds `verified` to `summary`, allows `status=verified` and returns `regressionSummary`; resolve accepts optional `recordedAt` as before. `GET /api/observability/export?tasks=1` adds JSON `verified` rows, `verifiedCount`, `regressionSummary` and per-task `verified`, plus CSV task column `verified`, `[regression_summary]`, `[verified]` sections and `from_status` in `[regressions]`.
- R524 Call health adds an **Open regressions** bar with open count, count from verified, oldest/worst, a link to the filtered task list and task-table filters for open regressions/verified; verified tasks show the verification link. New strings in PL/EN plus DE/ES/FR/UK (`learn.tasks.status.verified`, `learn.trend.verified`, `learn.kind/reason/action.open_regressions`, `learn.regressions.*`; PL source as `\uXXXX`).
- Tests extended in `console/tests/trace-anomaly.test.ts` and `console/tests/console-views.test.ts`; docs updated; proof: `console/docs/proof/r524-verification-and-regressions.md`.

### Post-evidence trend, automatic regression reopen and regression export (26 December 2026)

- R523 post-evidence trend for `resolved` tasks with an evidence date `E`: three consecutive windows after `E` — `1x` `(E, E + afterMinutes]`, `2x` `(E + afterMinutes, E + 3*afterMinutes]`, `4x` `(E + 3*afterMinutes, E + 7*afterMinutes]` — compared with the baseline `[E - windowMinutes, E]`, each with calls, errors, errorRate, p95Ms, `patternErrors`, `recurrence`, `measurementId` and status. The task `trend` carries `verdict` (status of the last window with calls, never `IMPROVED` without comparable calls), `verdictSentence`, `latestMeasurementId`, `patternRecurrence`, `regressionDetected` and `regressionWindow`; `taskTrends` is added to `/api/observability/tools` and `/api/observability/recommendations`, and each task in `/api/observability/tasks` carries `trend`.
- R523 automatic reopen: on tasks/read-model/export reads, a `resolved` task is reopened to `open` without manual action when any post-evidence window is `WORSE` or the original error pattern returns with at least its original error count; the task gets `regressed: true`, `regressionCount`, `reopenReason: "REGRESSED"`, `reopenMeasurementId`, `lastRegression`, a `regressions[]` entry and a `history[]` entry (`actor: "system:effect-watch"`, `action: "regressed"`, from `resolved` to `open`, with timestamp and measurement id). The regression links to `GET /api/observability/tasks/:id/trend?measurement=<measurementId>`, which returns the task, trend and measurement window. Resolve accepts optional `recordedAt`/`at` as the evidence date; history records accept/resolve/dismiss/regress entries.
- R523 `GET /api/observability/tasks` accepts `status` and `regressed=1`/`0` filters (invalid values return 400 `TASK_FILTER_INVALID`) and reports `summary.regressed`; `GET /api/observability/export?tasks=1` adds `regressions` (JSON) and `[regressions]` (CSV), plus `trend` and `taskTrends`. Call health adds a small **Trend** column in the tasks table (verdict badge, `1x`/`2x`/`4x` mini statuses, one-sentence verdict, regression badge and measurement link) in PL/EN plus DE/ES/FR/UK (`learn.tasks.col.trend`, `learn.trend.*`, PL source as `\uXXXX`).
- Tests extended in `console/tests/trace-anomaly.test.ts` and `console/tests/console-views.test.ts`; docs updated; proof: `console/docs/proof/r523-trend-and-regressions.md`.

### Effect measurement, recommendation tasks and implementation evidence (26 December 2026)

- R522 effect measurement for every recommendation, tool row and feedback error pattern: `effect` carries `baselineAt`/`firstDetectedAt`, `windowMinutes`, `afterMinutes`, `before`/`after` window stats (`calls`, `errors`, `errorRate`, `p95Ms`, `latencySamples`) and status `IMPROVED`, `UNCHANGED`, `WORSE` or `INSUFFICIENT_DATA`. A missing `before` or `after` sample set is always `INSUFFICIENT_DATA` and never `IMPROVED`. The API accepts `afterMinutes` 1–1440 (default 60); recommendation responses add `effectWindow` and `summary.byEffect`, the read model adds `effectWindow` and per-tool `effect`, and feedback insights add `effect` to `topErrorTools`/`topErrorMessages` plus the `errorPatterns` list.
- R522 owner-scoped recommendation tasks (`observability-tasks.json`, max 500 tasks): `POST /api/observability/recommendations/:id/accept` creates an `accepted` task with owner, reason, numbers and one step; `POST .../resolve` requires non-empty evidence (`commit`, `sha` or `description`, flat or under `evidence`; 400 `EVIDENCE_REQUIRED` without it) and sets `resolved`; `POST .../dismiss` sets `dismissed`; `GET /api/observability/tasks` lists tasks with `status`, `evidence`, `ageMinutes` and paging. Same `traces:read` scope and `ownerAccessFor` as recommendations; a token only sees or resolves its own tasks, an operator sees all.
- R522 Call health adds an **Effect** column on each recommendation (status, errors/calls/P95 before → after, first detection) and a **Recommendation tasks** table (status, recommendation and step, evidence, age); new strings in PL/EN plus DE/ES/FR/UK (`learn.effect.*`, `learn.tasks.*`, PL source as `\uXXXX`).
- R522 `GET /api/observability/export?tasks=1` (or `tasks=true`) adds `tasks`, `taskSummary` and effect aggregates to JSON and appends `[effects]`, `[task_summary]` and `[tasks]` CSV sections; `feedback=1` also carries `effects`. Plain export stays unchanged.
- Tests extended in `console/tests/trace-anomaly.test.ts` and `console/tests/console-views.test.ts`; docs updated; proof: `console/docs/proof/r522-effect-and-tasks.md`.

### Feedback loop read model, report list and feedback error patterns (26 December 2026)

- R521 `GET /api/observability/feedback` now lists the caller's saved reports with `source`, `windowMinutes`, `result`, `tool`, `limit` and `offset` filters and paging, keeps the `sources`/`totals` summary (scoped by `source` when given) and returns an empty `reports` list with HTTP 200 before any data; same `traces:read` scope and `ownerAccessFor` as POST. Invalid `result` returns 400 `FEEDBACK_FILTER_INVALID`.
- R521 feedback insights in the R519 read model (`feedback` block of `GET /api/observability/tools`, `/api/observability/recommendations` and `/api/observability/feedback`): per-source quality and `worstTools`, `topErrorTools`, grouped redacted `topErrorMessages` and `feedbackOnlyErrorTools` (feedback errors without a local trace error for the same owner and window). No feedback data is mixed into trace counters or alerts.
- R521 new recommendation `feedback_error_pattern`: the same validation error text in one tool at least 3 times in feedback reports inside the window (medium at 3+, high at 10+), with reason, numbers and one step. Existing rules and thresholds are unchanged.
- R521 `GET /api/observability/export?feedback=1` adds the feedback aggregates to JSON (`feedback.topErrorTools`, `feedback.topErrorMessages`, `feedback.feedbackOnlyErrorTools`) and appends `[feedback_sources]`, `[feedback_top_error_tools]`, `[feedback_top_error_messages]` and `[feedback_only_error_tools]` sections to CSV; without `feedback=1` the export stays as in R520.
- R521 Call health feedback sources table adds the worst-tools column; all new strings are in PL/EN plus DE/ES/FR/UK (`learn.kind/reason/action.feedback_error_pattern`, `learn.feedback.worst`). Tests extended in `console/tests/trace-anomaly.test.ts` and `console/tests/console-views.test.ts`; docs updated; proof: `console/docs/proof/r521-feedback-loop.md`.

### Data-driven tool recommendations, feedback reports and export (26 December 2026)

- New `console/agent-env-mcp-server/src/lib/tool-learning.ts` and `GET /api/observability/recommendations`: recommendations per tool and group computed from the R519 read model and the committed schema snapshot — `high_error_rate` and `p95_regression` (existing trace-anomaly alerts), `large_schema_low_usage` (input schema >= 2048 bytes and <= 2 calls in the window), `never_used` (zero calls in retained traces) and `validation_error_group` (>= 3 validation errors in one group). Each carries reason, numbers and one concrete step; filters `name`, `group`, `kind`, paging and owner scope (R520).
- New owner-scoped `ObservabilityFeedbackStore` (`observability-feedback.json` under `AGENT_ENV_HOME`, max 500 reports) and `POST /api/observability/feedback`: validates source and calls, caps reports at 256 KiB and 500 calls, redacts error text, uses `traces:read` and `ownerAccessFor`; `GET /api/observability/feedback` and the `feedback` block in `/api/observability/tools` and `/api/observability/recommendations` show source quality (`good`/`fair`/`poor`/`limited`) without mixing owners.
- New `GET /api/observability/export` with JSON (full filtered read-model envelope) and CSV (per-tool columns) and the same filters, paging and owner scope; `format` defaults to JSON, invalid values return 400 `INVALID_EXPORT_FORMAT`.
- Call health panel adds the recommendations table, kind filter and feedback sources table in PL/EN plus DE/ES/FR/UK; tests extended in `console/tests/trace-anomaly.test.ts` and `console/tests/console-views.test.ts`. Docs: `console/docs/tool-recommendations.md`; proof: `console/docs/proof/r520-tool-learning.md`.

### Tool behaviour audit and per-tool anomaly alerts (26 December 2026)

- New read model `console/agent-env-mcp-server/src/lib/tool-observability.ts` and endpoint `GET /api/observability/tools`: per-tool calls, errors, error rate, p50/p95/p99 latency, average and max payload bytes, last call, window trend (previous window comparison), name/group filters, sorting and paging. Built from existing `TraceStore` events through the existing `trace-anomaly` engine; no new store, no new channel and no tool/description change (R519).
- Auth uses `traces:read` and the same ownership as `/api/traces`: 401 without a token, 403 without scope, operators (`admin`) see all calls, a plain token sees only its own. Per-tool `error_rate_surge` and `latency_regression` alerts are returned both on each row and as a top-level `alerts` list.
- Panel in `CallHealthView` (Retro terminal palette): alert list, name/group/sort filters, compact table with paging. Localized in all 6 console languages.
- Regressions added to existing suites: `console/tests/trace-anomaly.test.ts` (read model, paging, filters, payload fallback, trend, per-tool alert) and `console/tests/console-views.test.ts` (endpoint, ownership isolation, 401/403, alert). Research, thresholds and endpoint reference: `console/docs/tool-observability.md`, `console/docs/research/round-r519-mcp-gateway-observability.md`; proof: `console/docs/proof/r519-tool-observability.md`.

### Resource subscriptions are capped per session (26 December 2026)

- `resources/subscribe` in `console/agent-env-mcp-server/src/runtime.ts` kept a per-session set of subscribed URIs with no limit. A legacy session could keep subscribing to distinct memory, task or goal resource URIs and grow that set for as long as it stayed open.
- New `MAX_RESOURCE_SUBSCRIPTIONS_PER_SESSION = 64` in `src/lib/resource-subscriptions.ts`; the 65th distinct subscription is refused with JSON-RPC error `-32602` and a clear message. Re-subscribing an existing URI stays allowed and `resources/unsubscribe` frees a slot (R518).
- Regression in `console/tests/capability-gaps.test.ts` (R159 block): 64 subscriptions succeed, the 65th is refused, an existing URI can be re-subscribed, and unsubscribing lets a new URI in. Proof: `console/docs/proof/r518-resource-subscription-cap.md`.

### Open SSE streams are capped per caller and in total (26 December 2026)

- `GET /api/events` in `console/server.ts` accepted every valid one-time ticket with no limit on concurrent streams. A caller with `traces:read` could keep minting tickets and open connections without bound, holding sockets, subscribers and heartbeat timers.
- New `SseStreamLimiter` in `console/src/server/sse-tickets.ts`: at most 10 open streams per caller token and 200 in total. At a cap the request gets 429 `SSE_STREAM_LIMIT` with `reason`, `limit` and `Retry-After`; the ticket stays live and the client can retry after closing a stream. Closing a stream frees its slot and duplicate closes never underflow (R517).
- Regression in `console/tests/transport-conformance.test.ts` (R517 block): per-caller limit, total limit, slot reuse after close, duplicate close. Message localized in all 6 languages; proof: `console/docs/proof/r517-sse-stream-cap.md`.

### Localized cap refusals keep the hardcoded text gate green (26 December 2026)

- R514 and R515 added two English error strings in `console/server.ts` without catalog entries, so `npm run i18n:gate` failed on `main` (the “Operator console” job) and the client bundle and suite steps were skipped.
- Both refusals now pass through `localizeServerText` with the request language and keys `elevation-limit` and `sse-ticket-limit`, mapped in `console/src/server/error-sources.json` and present in all six locale catalogs (`pl`, `en`, `de`, `es`, `fr`, `uk`). Rebuilt catalogs with `scripts/i18n-build.mts`; proof: `console/docs/proof/r516-i18n-cap-errors.md`.

### SSE tickets are capped per caller and never evicted live (26 December 2026)

- `POST /api/events/ticket` in `console/server.ts` removed the oldest ticket when the global cap (`sseTicketsMax`, 200) was reached, even a live ticket another caller was about to exchange for a stream. A caller with `traces:read` could cancel other callers’ pending stream connections.
- New `reserveSseTicket` in `console/src/server/sse-tickets.ts`: expired tickets are reclaimed first, each caller token holds at most 10 live tickets, and a full pool or full caller quota is refused with 429 `SSE_TICKET_LIMIT`, `reason`, `limit`, `Retry-After` and `retryAfterSec`. No live ticket of another caller is removed (R515).
- Regression in `console/tests/transport-conformance.test.ts` (R515 block): per-caller limit, total limit, wait time, other callers’ tickets kept, slot freed by one-time exchange. Site hardening copy in all 6 languages; proof: `console/docs/proof/r515-sse-ticket-cap.md`.

### Scope elevations are never evicted by another caller (26 December 2026)

- `POST /api/mcp/elevate` in `console/server.ts` capped the live write-scope elevation table at `scopeElevationsMax` (200) but deleted the oldest grant to make room. A caller with a valid `mcp:call` token and many token rotations could revoke other callers’ active write-scope grants. Re-granting the same token also kept its old map position, so a refreshed grant could be the next one dropped.
- New `reserveScopeElevation` in `console/src/server/scope-elevations.ts`: expired grants are reclaimed first, re-granting the same caller refreshes its entry, and when every slot holds a live grant the request is refused with 429 `ELEVATION_LIMIT`, a `Retry-After` header and `retryAfterSec`. No live grant of another caller is evicted (R514).
- Regression in `console/tests/transport-conformance.test.ts` (R514 block): cap refusal keeps live grants, same-caller re-grant succeeds, expired slots are reclaimed. Site hardening copy in all 6 languages; proof: `console/docs/proof/r514-scope-elevation-cap.md`.

### Modern notification buses survive other callers (26 December 2026)

- `modernBusFor` in `console/server.ts` kept at most 200 buses in insertion order and evicted the oldest whenever a new caller token appeared, even when that bus had open `subscriptions/listen` streams. A caller rotating tokens could cut off another caller’s change notifications, and the evicted token would get a fresh bus on its next call, splitting its stream from its publishes.
- The pool now lives in `console/src/server/modern-bus-pool.ts` (`ModernBusPool`): lookups refresh LRU order, eviction removes the least recently used idle bus only, and a bus with open listeners is never removed. With every bus active the pool grows instead of dropping a listener, so active streams always keep receiving events (R513).
- Regression in `console/tests/transport-conformance.test.ts` (R513 block): LRU touch, idle-only eviction, active bus protection. Site hardening copy in all 6 languages; proof: `console/docs/proof/r513-modern-bus-pool.md`.

### Scan the whole tool output in the runtime output guardrail (26 December 2026)

- `inspectToolOutput` in `console/agent-env-mcp-server/src/lib/output-guardrail.ts` scanned only the first `maxScanChars` characters and appended the rest untouched. A secret, personal datum, exfiltration beacon or prompt injection placed after that window bypassed detection, sanitize mode and block mode.
- Output longer than `maxScanChars` is now scanned in chunks of that size and the findings are merged; sanitize mode joins the sanitized chunks and block mode blocks if any chunk matches the policy. `truncatedForScan` is reported as `false` because no tail is left unscanned (R512).
- Regression in `console/tests/output-guardrail.test.ts` (5b): a secret and a prompt injection after 1,200 clean characters are still sanitized and blocked. Site hardening copy names the full-output scan in all 6 languages; proof: `console/docs/proof/r512-output-guardrail-full-scan.md`.

### Cap stored SSE events per caller token across all its sessions (26 December 2026)

- `LegacyMcpLimits` adds `maxEventsPerCaller` (default 1000) and `maxEventBytesPerCaller` (default 2 MiB). `LegacyEventBuffer.view` records the caller token that owns a session, and `store` trims that caller's oldest events across its sessions before the global prune.
- One caller can no longer fill the shared replay buffer with many sessions and push out another caller's events. `GET /api/mcp/sessions` reports both new caps (R511).
- Regression in `console/tests/transport-conformance.test.ts` section 10: with `maxEventsPerCaller: 2`, caller A stores events in two sessions while caller B's replay point survives, and the buffer holds at most 3 events. Site hardening copy names the caller caps in all 6 languages; `console/docs/transport-conformance.md` row 14 updated; proof: `console/docs/proof/r511-event-buffer-caller-cap.md`.

### Cap stored SSE event bytes per session and trim own events before global eviction (26 December 2026)

- `LegacyEventBuffer` in `console/src/server/legacy-mcp.ts` now also caps stored event payload bytes per session (`maxEventBytesPerSession`, default 512 KiB). A single event over `min(maxEventBytes, maxEventBytesPerSession)` is still not stored, and its id is emitted as before.
- `store` trims the storing session's own oldest events before the global prune runs, so a new event cannot push another session's replay point out through the global count or byte caps. `GET /api/mcp/sessions` reports `legacyTransport.maxEventBytesPerSession` (R510).
- Regression in `console/tests/transport-conformance.test.ts` section 10: a 1200-byte per-session buffer keeps session B's replay point while session A stores ten large events, and an oversized event is not kept. Site hardening copy names the byte caps in all 6 languages; `console/docs/transport-conformance.md` row 14 updated; proof: `console/docs/proof/r510-event-buffer-session-bytes.md`.

### Return Retry-After on legacy session and in-flight 429 refusals (26 December 2026)

- `429 SESSION_LIMIT` and `429 IN_FLIGHT_LIMIT` responses from the legacy `/mcp` transport in `console/server.ts` now carry a positive `Retry-After` header in seconds, matching RFC 6585 and the existing auth-throttle and rate-limit 429s.
- `console/tests/transport-conformance.test.ts` section 10 asserts the header on the R506 session refusal and the R507 in-flight refusal (R509).

### Add trace anomaly and security-probe detection engine (26 December 2026)

- Add `console/agent-env-mcp-server/src/lib/trace-anomaly.ts` analyzing recent tool-call traces against a sliding baseline window for call-rate spikes, error-rate surges, repeated permission/policy/guardrail denial probes, and P95 latency regressions (pure ASCII English, zero external dependencies).
- Mount `GET /api/operator/anomalies` (`traces:read` + admin) in `console/server.ts` with optional `recentMinutes`, `baselineMinutes`, `limit`, `tokenId`, and `tool` query parameters.
- Add `console/tests/trace-anomaly.test.ts` covering healthy baselines, spikes, surges, underscore-delimited denial codes (`BRIDGE_POLICY_*`, `output_guardrail_blocked`), P95 regressions, and filter isolation.

### Add runtime output guardrail for indirect prompt injection, beacons and DLP (26 December 2026)

- Add `console/agent-env-mcp-server/src/lib/output-guardrail.ts` inspecting outbound tool and MCP bridge outputs for indirect prompt-injection overrides, hidden Unicode control channels, external Markdown/HTML image exfiltration beacons, credentials/secrets, and Luhn-validated PAN / mod-97-validated IBAN / personal contact PII with `'observe' | 'sanitize' | 'block'` modes and persisted `output-guardrails.json` policy.
- Wire runtime inspection into `POST /api/mcp-bridge/servers/:id/call` (returns `422 output_guardrail_blocked` when blocked, otherwise returns sanitized text and guardrail telemetry metadata), mount `GET/PUT /api/operator/output-guardrail` and `POST /api/operator/output-guardrail/inspect` in `console/server.ts`, register `output-guardrails.json` in `DECLARED_STORES` (`api-contract.ts`), and add `console/tests/output-guardrail.test.ts`.

### Harden Wave 13-19 fleet, memory governance, benchmark, provenance and repo-preview logic (26 December 2026)

- `fleet-coordinator.ts`: add `validateFleetPath()` rejecting `..` traversal and NUL bytes in `enqueueTask()`, collapse interior `/./` segments in `normalizeFleetPath()`, and call `sweepStale()` before `registerMachine()` and `heartbeat()` updates so returning offline nodes cannot revive expired ghost leases.
- `team-memory-policy.ts`: enforce case-insensitive self-approval blocking (`409 self_approval_forbidden`), validate `authorRole` / `reviewerRole`, and validate visibility enums, role lists, and unique prefixes in `setRules()`.
- `model-benchmark.ts`: reject `p95LatencyMs < medianLatencyMs`, switch leaderboard `medianLatencyMs` to task-count-weighted averaging, and normalize `qualityPerDollar` to `wilsonLowerBound95 / avgCostUsdPerTask` so duplicate runs do not halve the score.
- `skill-provenance.ts`: enforce strict ISO-8601 `signedAt`, strict 64-byte base64 Ed25519 signatures, and 64-hex SHA-256 digests in `pinSkill()`.
- `skill-repo-preview.ts`: add `maxTotalInstructionBytes` budget cap (default 1 MiB) for `includeInstructions: true` previews with `instructionsOmittedByBudget` and `instructionsTruncatedCount` metadata.
- Added regression assertions across `fleet-coordinator.test.ts`, `team-memory-policy.test.ts`, `model-benchmark.test.ts`, `skill-provenance.test.ts`, and `skill-repo-preview.test.ts`.
### Cap stored SSE events per session so one session cannot drop another session's replay buffer (26 December 2026)

- `LegacyEventBuffer` in `console/src/server/legacy-mcp.ts` pruned stored events only against the global caps (`maxEvents` 2000, `maxEventBytes` 4 MiB) and dropped the oldest event in the whole buffer. A busy legacy session could push out another session's events, so the other client's `Last-Event-ID` resume got `400`.
- `LegacyMcpLimits` adds `maxEventsPerSession` (default 50). After storing an event the buffer trims that session's oldest events to its own cap, so global eviction is a last resort. `GET /api/mcp/sessions` reports `legacyTransport.maxEventsPerSession` (R508).
- Regression in `console/tests/transport-conformance.test.ts` (section 10, R508): with `maxEvents: 8` and `maxEventsPerSession: 3`, session A sends 10 pings while session B keeps its replay point; B resumes with `200`, and the buffer holds at most 3 events per session. Site hardening copy names the per-session event cap in all 6 languages; `console/docs/transport-conformance.md` row 14 updated; proof: `console/docs/proof/r508-event-buffer-session-cap.md`.

### Cap in-flight legacy requests per caller without evicting other callers (26 December 2026)

- `trackLegacyInFlight` in `console/server.ts` evicted the oldest entry in the global in-flight table (cap 1000) when a new request arrived. One caller could fill the table and drop another caller's running request from the cancellation table. A 200-entry batch is under the 1 MiB body cap and the 100-message batch cap allows 100 tracked requests per POST.
- `console/src/server/legacy-mcp.ts` adds `maxInFlightPerCaller` (default 100) to `LegacyMcpLimits`. Before tracking a request's messages, the server counts the caller's in-flight entries and the table size; over `maxInFlightPerCaller` or `maxInFlight` the POST gets HTTP `429` with JSON-RPC `-32000` and `error.data = { code: "IN_FLIGHT_LIMIT", limitInFlightPerCaller | limitInFlight, retryable: true, recovery: "wait" }`. The eviction loop is gone: another caller's running request is never evicted or aborted. `GET /api/mcp/sessions` reports `legacyTransport.maxInFlightPerCaller` (R507).
- Regression in `console/tests/transport-conformance.test.ts` (section 10, R507): with `maxInFlight: 2` and `maxInFlightPerCaller: 2`, caller A and caller B each hold one slow `web_fetch`, caller A's third call gets `429 IN_FLIGHT_LIMIT` with `limitInFlight: 2`, and both running calls finish 200. Site hardening copy names the in-flight cap in all 6 languages; `console/docs/transport-conformance.md` row 13 updated; proof: `console/docs/proof/r507-in-flight-limit.md`.

### Limit legacy sessions per caller so one caller cannot evict the rest (26 December 2026)

- The legacy session table in `console/server.ts` was capped only globally (`maxSessions`, default 100) and evicted the oldest session on every new `initialize`. One caller could loop `initialize`, fill the table and push out live sessions that belong to other callers.
- `console/src/server/legacy-mcp.ts` adds `maxSessionsPerCaller` (default 20) to `LegacyMcpLimits`. A caller at its cap gets HTTP `429` with JSON-RPC `-32000` and `error.data = { code: "SESSION_LIMIT", limitSessionsPerCaller, retryable: true, recovery: "close_session" }`. When the global table is full, a new session evicts the caller's own oldest session; if the table holds only other callers' sessions, the request gets `429` `SESSION_LIMIT` with `recovery: "wait"` instead of evicting them. `GET /api/mcp/sessions` reports `legacyTransport.maxSessionsPerCaller` (R506).
- Regression in `console/tests/transport-conformance.test.ts` (section 10, R506): two callers with a cap of 2 and a table of 4 each open 2 sessions, the 3rd gets `429 SESSION_LIMIT`, and all 4 live sessions still answer `ping`. Site hardening copy names the quota in all 6 languages; `console/docs/transport-conformance.md` row 9 updated; proof: `console/docs/proof/r506-session-quota.md`.

### Normalize fleet lease paths and isolate reserved machine ids (26 December 2026)

- `fleet-coordinator.ts` normalized path leases with string cleanup only: `src/auth/./token.ts`, `src/ui/../auth/token.ts` and `src/other/../auth/token.ts` did not overlap `src/auth` (or `src/auth/token.ts`) and could be claimed in parallel, defeating path-lease isolation. Paths now go through `posix.normalize` (so dot segments alias the same file) and `enqueueTask` refuses any path that escapes the workspace root (`..`, `../...`). Machine lookups/writes use an own-property helper and `Object.defineProperty`, so reserved names such as `__proto__` are stored as ordinary machine ids instead of mutating `Object.prototype`; malformed machine records are skipped during stale sweeps. Regression in `console/tests/fleet-coordinator.test.ts` covers dotted aliases, escaping paths, and a `__proto__` machine register/heartbeat. Zero `tools/list` drift (397 tools in 53 groups at 0.1.75). Proof: `console/docs/proof/fleet-coordinator-path-and-key.md`.

### Treat edit replacement text literally instead of as a String.replace pattern (26 December 2026)

- `fs_edit` (`console/agent-env-mcp-server/src/tools/workspace.ts`) used `existing.replace(oldText, newText)`. With string arguments JavaScript expands `$&`, `$$`, ``$` ``, `$'` and `$n` in `newText`, so editing code that contains a literal `$&` or `$$` corrupted the file (for example `beta $&` became `beta <old text>`). `fuzzyPatchFile` in `console/agent-env-mcp-server/src/store/agent-efficiency-hub.ts` had the same `String.replace` call on its exact-match branch. Both now splice the replacement at the match offset (`slice` concatenation), so the new text is byte-literal; `replaceAll` already used `split`/`join` and stays unchanged. Regression tests in `console/tests/multi-workspace.test.ts` and `console/tests/efficiency-integrity.test.ts` write replacement text containing `$&`, `$$`, `$1` and ``$` `` and assert the exact file content. Zero `tools/list` drift (397 tools in 53 groups at 0.1.75). Proof: `console/docs/proof/edit-replacement-literal.md`.

### Answer a foreign or other-profile session like an expired one (26 December 2026)

- `POST /mcp` in `console/server.ts` answered `403` when a live `Mcp-Session-Id` belonged to another caller or was started with another profile. That confirmed the session id exists. Both cases now return HTTP `404` with JSON-RPC `-32001`, `error.data = { code: "SESSION_EXPIRED", retryable: true, recovery: "initialize" }`, the same body as an unknown or expired id, with no caller or profile detail (R505).
- Regression in `console/tests/transport-conformance.test.ts` (section 5, R505): a second caller token and a different profile both get `404 SESSION_EXPIRED` and the body does not mention the caller or the profile. Site hardening copy names the behaviour in all 6 languages; `console/docs/transport-conformance.md` row 9 updated; proof: `console/docs/proof/r505-session-oracle.md`.

### Add Operator Console panels for Skill Provenance (E2) and Team Memory Governance (E3) (26 December 2026)

- Add lazy-loaded `SkillProvenancePanel` (`console/src/components/SkillProvenancePanel.tsx`) mounted in `console/src/views/SkillsGateView.tsx` for managing trusted Ed25519 publisher keys (`GET /api/skills/provenance`, `POST /api/skills/provenance/keys`, `DELETE /api/skills/provenance/keys/:keyId`) and monitoring pinned skill digest drift.
- Add lazy-loaded `TeamMemoryGovernancePanel` (`console/src/components/TeamMemoryGovernancePanel.tsx`) mounted in `console/src/views/GraphMemoryView.tsx` showing namespace rules, role visibility preview (`GET /api/memory/governance/visible?role=...`), and pending proposal approve/reject controls (`POST /api/memory/governance/proposals/:id/review`).
- Added complete `wave19.prov.*` and `wave19.memgov.*` translations across all 6 console languages (`pl`, `en`, `de`, `es`, `fr`, `uk`).

### Add reproducible model benchmark leaderboard and monthly cost/quality report (26 December 2026)

- Add `console/agent-env-mcp-server/src/lib/model-benchmark.ts` (`all-in-one-plan.md` E5): persisted benchmark run store (`model-benchmarks.json`), Wilson 95% lower-bound ranking with cost-per-passed-task tie-breaking, monthly/suite filtering, digest provenance, and Markdown export.
- Mount `GET /api/benchmarks/models` (`?month=&suiteId=&minTasks=&format=markdown`) and `POST /api/benchmarks/models/runs` (`admin`) in `console/server.ts`.
- Register `model-benchmarks.json` in `DECLARED_STORES` (`api-contract.ts`) and add `console/tests/model-benchmark.test.ts`.

### Add multi-machine fleet coordinator with file leases and work stealing (26 December 2026)

- Add `console/agent-env-mcp-server/src/lib/fleet-coordinator.ts` (`all-in-one-plan.md` E1): machine heartbeats, offline timeout sweeping, parent/child-aware POSIX path-lease collision avoidance, capability filtering, priority claiming, and automatic work stealing (`fleet-coordinator.json`).
- Mount `/api/fleet/coordinator`, `/api/fleet/coordinator/machines`, `/api/fleet/coordinator/machines/:machineId/heartbeat`, `/api/fleet/coordinator/tasks`, `/api/fleet/coordinator/tasks/claim`, and `/api/fleet/coordinator/tasks/:taskId/complete` in `console/server.ts`.
- Register `fleet-coordinator.json` in `DECLARED_STORES` (`api-contract.ts`) and add `console/tests/fleet-coordinator.test.ts` (3 machines, 10 overlapping tasks, 0 collisions, offline work stealing).

### Refuse a JSON-RPC batch over 100 messages (26 December 2026)

- A JSON-RPC batch is one request line under the 1 MiB body cap, so thousands of tiny messages could fit in one body and still burn the worker. The MCP TypeScript SDK advisory GHSA-46jr-4wx8-v453 (fixed 1.32.0 / server 2.3.0, opt-in) caps a batch at 100 messages with a 400 answer. `console/agent-env-mcp-server/src/lib/request-limits.ts` now carries `maxBatchMessages` (default 100, override `AGENT_ENV_HTTP_MAX_BATCH_MESSAGES`, listed in `GET /api/health` under `limits.body.maxBatchMessages`).
- `POST /mcp` in `console/server.ts` checks the raw array length before `bodyMessageList` is built and returns HTTP 400 with `code: "BATCH_TOO_LARGE"`, `limitMessages` and `received`; a batch of 100 messages still passes. Regression in `console/tests/transport-conformance.test.ts` (section 18, R504). Site hardening copy names the batch cap in all 6 languages; `src/build-id.ts` refreshed to `271e4b2f7828bfce`. Proof: `console/docs/proof/r504-batch-limit.md`.

### Fix the R502 proof path and refresh the dependency scan report (26 December 2026)

- `console/docs/proof/r502-tool-argument-limit.md` cited `lib/request-limits.ts` without its path, so `verify:docs` failed in the Documentation claims job and inside `npm test` on Node 20/22/24. The pointer now reads `console/agent-env-mcp-server/src/lib/request-limits.ts`.
- `console/docs/proof-security/dependency-scan.md` was stale after R502 added a source file (474 → 475 files, 240630 → 240678 lines), so the Dependency and surface scan job failed its committed-report check. Regenerated with `npm run security:scan`; `surfacePin=match`, `surfaceManifest=match`, high=0. Proof: `console/docs/proof/r503-ci-green.md`.

### Bound the size of tool call arguments (26 December 2026)

- A December 2026 audit of 20,000 public MCP servers found 77% with at least one unbounded tool input. The HTTP `/mcp` door already capped a body at 1 MiB, but stdio, federated or bridged calls had no shared bound. New `console/agent-env-mcp-server/src/lib/tool-argument-limit.ts` measures the serialized arguments once in the tool handler wrapper (`console/agent-env-mcp-server/src/runtime.ts`) before the strict-key check, validation and any handler. Over the limit (`1 MiB` default, `AGENT_ENV_MAX_TOOL_ARG_BYTES` clamped to 4 KiB..16 MiB) the call returns `ARGUMENTS_TOO_LARGE` with the byte counts and a hint. Regression in `console/tests/capabilities.test.ts` (R502 block). Site hardening copy names the cap in all 6 languages; `src/build-id.ts` refreshed to `87cfc7cccbbbd4a0`. Proof: `console/docs/proof/r502-tool-argument-limit.md`.

### Fix the R500 site copy and proof path blocking CI (26 December 2026)

- The English security point added in R500 used a raw apostrophe inside a single-quoted string (`call's`), so `src/i18n/copy/lazy-en.ts` failed to parse and the Root site typecheck, the console typecheck and the Node 20/22/24 suites went red. The copy now uses the typographic apostrophe, matching the other languages; `src/build-id.ts` was refreshed to `7c46e9d3f5e647fc`.
- `console/docs/proof/r500-confirmation-arguments.md` cited `irreversible/mrtr.ts` without its path, so `verify:docs` failed in the Documentation claims and Node jobs. The path is now `console/agent-env-mcp-server/src/irreversible/mrtr.ts`.

### Show the call arguments in the confirmation form (25 December 2026)

- The multi-round-trip confirmation for an irreversible tool (`irreversible/mrtr.ts`) asked only `Approve "<tool>"?` and said nothing about what the call would do. OWASP MCP Security Cheat Sheet section 4 asks the confirmation UI to display the full tool call parameters. The elicitation message now carries `describeMrtrArgs()`: the call's arguments, sorted, at most 8 keys and 80 characters per value, total 400 characters, values under credential-like keys masked as `[redacted]`, and the whole preview passed through the shared secret redactor. Regression in `console/tests/execution-security.test.ts` (R114 block) asserts the MRTR form names the tool and shows `key=r114/deny-note`. Site security copy names the confirmation parameters in all 6 languages; `src/build-id.ts` refreshed to `6b5d6b2bf63dc7c3`. Proof: `console/docs/proof/r500-confirmation-arguments.md`.

### Pin the published title and icons, and pass them to the pin (25 December 2026)

- The R498 digest still missed two published fields, and the repository pin never received the fields the digest already covered. `collectRepoSurface()` (`console/scripts/lib/surface-corpus.mts`) passed only `name`, `description` and `inputSchema` to `scanSurface`, so `surface-pin.json` was hashed without `title`, `outputSchema`, `annotations` or `icons`; `doctor` compares the pin against the live `tools/list` payload, so its surface pin check always reported a mismatch. The wire collector also dropped `title` and `icons`. Now the whole wire definition is passed and hashed, `ToolDescriptionEntry`/`SurfaceToolInput`/`DoctorListedTool` carry `icons`, and `console/surface-pin.json` was regenerated (`c167b114095b…`, 397 tools, 7 skills). Regression in `console/tests/poisoning-scanner.test.ts` covers a renamed title, a swapped icon URL and `scanSurface` hashing every field. Site security copy names title and icons in all 6 languages; `src/build-id.ts` refreshed to `4d328831970f68cd`. Proof: `console/docs/proof/r499-pin-title-icons.md`.

### Pin the whole tool definition in the surface digest (25 December 2026)

- `computeToolDescriptionsDigest()` (`console/agent-env-mcp-server/src/lib/surface-pin.ts`) hashed only tool names, titles and descriptions, so a changed `inputSchema`, `outputSchema` or a flipped `destructiveHint`/`readOnlyHint` annotation did not change the pin. The digest now covers the full tool definition (OWASP MCP Security Cheat Sheet section 2), `surface:pin` and `dependency-scan` read wire schemas, and `doctor` keeps the schema and annotation fields from `tools/list`. `console/surface-pin.json` was regenerated (`00ace3747d96…`, 397 tools, 7 skills). Regression in `console/tests/poisoning-scanner.test.ts` covers a flipped annotation and a changed input schema. Site security copy names full-definition pinning in all 6 languages; `src/build-id.ts` refreshed to `e2c0c4d82fd327a8`. Proof: `console/docs/proof/r498-surface-pin-full-definition.md`.

### Refresh site build id after copy changes (25 December 2026)

- `src/build-id.ts` still held the identity from before the R495/R496 security copy updates in all 6 languages, so `console/tests/site-structured-data.test.ts` failed on the Operator console job: the page meta tag reported the old id while `computeSiteBuildId()` hashed the new sources. Regenerated with `node scripts/build-id.mjs --write` (now `e0a2b2e1a0634f1f`); `node scripts/build-id.mjs --check` passes.

### Refuse stale team memory proposals on review (25 December 2026)

- `TeamMemoryGovernanceStore.reviewProposal` (`console/agent-env-mcp-server/src/lib/team-memory-policy.ts`) applied an approved proposal with `overwrite` without checking the note it was written against. If the note changed while the proposal waited (a direct maintainer write or another approved change), approving the stale proposal silently overwrote the newer content. Approval now compares the current note hash with the `beforeSha256` recorded at proposal time and returns 409 `proposal_base_changed`, leaving the proposal pending so the author can re-queue it against the current value. Regression in `console/tests/team-memory-policy.test.ts` (section 4b) covers the conflict, the preserved value and the pending state. Site security section now names role-scoped team memory and review conflicts in all 6 languages. Proof: `console/docs/proof/r496-team-memory-stale-proposal.md`.

### Address loop guard entries by their redacted tokenRef (25 December 2026)

- Operator routes and `TokenLoopGuardPanel` sent the redacted `tokenRef` from `GET /api/operator/loop-guard` (`tok_<8 hex>`) back as `:tokenId`, and `TokenLoopGuard` hashed that ref again. Toggling, resetting, configuring or evaluating an entry from the console therefore wrote to a second, invisible bucket and left the live per-token guard state untouched. `resolveTokenLoopRef()` (`console/agent-env-mcp-server/src/lib/token-loop-guard.ts`) now accepts either a raw token id (hashed as before) or an already-redacted ref (used as-is), and every guard method resolves through it. Regression in `console/tests/token-loop-guard.test.ts` covers `getStatus`, `resetToken` and `setPolicy` by ref against the raw-id bucket. Site security section now names the per-token loop guard in all 6 languages. Proof: `console/docs/proof/r495-loop-guard-token-ref.md`.

### Fix false drift after installing signed skills with empty or multi-line descriptions (25 December 2026)

- `computeSkillBundleDigest` and `verifyAndInstallSignedSkill` (`console/agent-env-mcp-server/src/lib/skill-provenance.ts`) now normalize `name`, `description` and `sourceUrl` with `normalizeInlineField` (whitespace collapsed, trimmed), matching how `SkillStore.save` persists them. Previously a freshly installed signed skill with `description: null` or a multi-line description was immediately reported as `drifted` by `checkInstalledDrift` because the saved fallback/collapsed description hashed differently from the signed digest input. Regression cases added to `console/tests/skill-provenance.test.ts`. Proof: `console/docs/proof/r494-signed-skill-description-drift.md`.

### Add team memory access policies and change-review workflow (25 December 2026)

- Add `console/agent-env-mcp-server/src/lib/team-memory-policy.ts` (`all-in-one-plan.md` E3): namespace prefix rules (`public/`, `team/`, `security/`, `restricted/`, `*`), role-filtered visibility across `viewer`/`contributor`/`maintainer`/`admin`, queued change proposals (`team-memory-governance.json`), self-approval blocking, and reviewer-gated apply/reject lifecycle.
- Mount `/api/memory/governance`, `/api/memory/governance/rules`, `/api/memory/governance/visible`, `/api/memory/governance/proposals`, and `/api/memory/governance/proposals/:id/review` before `/api/memory` in `console/server.ts`.
- Register `team-memory-governance.json` in `DECLARED_STORES` (`api-contract.ts`) and add `console/tests/team-memory-policy.test.ts`.

### Add signed skill provenance manifests and digest pinning (25 December 2026)

- Add `console/agent-env-mcp-server/src/lib/skill-provenance.ts` (`all-in-one-plan.md` E2 & R29 T14): Ed25519 keypair/signing/verification via built-in `node:crypto`, CRLF-normalized bundle SHA-256 digests, trusted publisher keyring (`skill-provenance.json`, refuses private key uploads, supports revocation), digest pinning, and installed drift detection.
- Mount `/api/skills/provenance`, `/api/skills/provenance/keys`, `/api/skills/provenance/keys/:keyId`, `/api/skills/provenance/verify`, and `/api/skills/provenance/install` (422 on unsigned/tampered, `dryRun` default `true`) before `/api/skills/:slug` in `console/server.ts`.
- Register `skill-provenance.json` in `DECLARED_STORES` (`api-contract.ts`) and add `console/tests/skill-provenance.test.ts`.

### Stop an orphaned browser wait from masking the real width failure (25 December 2026)

- `Console widths` could fail with `page.waitForResponse: Target page, context or browser has been closed` instead of the defect that caused it: in `console/tests/view-recovery-browser.mjs` a `page.waitForResponse` raced against another step stayed pending when that step threw, and `browser.close()` rejected it as an uncaught exception (job `160088685820`, run `51783661099`). Waits that are raced against another step now go through `tracked()` and each block settles its leftovers with `await settleWaits()` in a `finally`; the Dojo comparison block also asserts that the delayed response was awaited instead of calling `.finished()` on `undefined`. No assertion was removed or relaxed. Proof: `console/docs/proof/view-recovery-wait-settlement.md`.

### Preserve `${MCP_AIO_TOKEN}` in `/api/operator/host-setup` and enable 1-click Git skill install (25 December 2026)

- Fix a live E2E bug where `sendRedactedJson` corrupted the literal `Bearer ${MCP_AIO_TOKEN}` placeholder in `GET /api/operator/host-setup` responses into `[REDACTED]}`; the route now runs a real-secret regex guard and returns the safe snippet verbatim via `res.status(200).json({ ok: true, setup })`.
- Add opt-in `includeInstructions` support across `evaluateRepoSkillCandidates()`, `previewCheckoutSkills()`, `previewRepoSkills()`, and `POST /api/skills/repo-preview/fetch` (default `false` so existing preview payloads stay compact), and wire `SkillRepoImportPanel.tsx` to request and auto-fill candidate instructions for 1-click `dryRun`/install/update.
- Extended `console/tests/host-setup-generator.test.ts` and `console/tests/skill-repo-preview.test.ts`.

### Safely decode malformed Markdown heading anchors (24 December 2026)

- `validateWorkspaceLinks` (`console/agent-env-mcp-server/src/lib/workspace-links.ts`) called bare `decodeURIComponent(anchorRaw)` on every Markdown link fragment. A link with the malformed fragment `#%E0%A4%A` made `GET /api/code/links` throw `URIError: URI malformed` instead of returning the broken-link report. Anchors now go through `safeDecodeAnchor`, which falls back to the raw fragment on invalid percent-encoding; malformed anchors are reported as `missing_anchor` like any other unmatched anchor. Regression in `console/tests/links-and-import-graph.test.ts` includes `#%E0%A4%A` and asserts a broken finding. Zero `tools/list` drift (397 tools in 53 groups at 0.1.75). Proof: `console/docs/proof/workspace-links-malformed-anchor.md`.

### Add Token Loop Guard & Host Zero-Config Setup Doctor panels to operator console (25 December 2026)

- Add lazy-loaded `TokenLoopGuardPanel` (`console/src/components/TokenLoopGuardPanel.tsx`) mounted in `console/src/views/AccessSecretsView.tsx` for inspecting tracked/tripped tokens (`GET /api/operator/loop-guard`), configuring per-token loop thresholds (`PUT /api/operator/loop-guard/:tokenId`), toggling enforcement, and resetting cooldowns (`POST /api/operator/loop-guard/:tokenId/reset`).
- Add lazy-loaded `HostSetupDoctorPanel` (`console/src/components/HostSetupDoctorPanel.tsx`) mounted in `console/src/views/AgentSetupAssistantView.tsx` generating zero-secret `${MCP_AIO_TOKEN}` snippets for all 20 hosts (`GET /api/operator/host-setup`) and validating pasted configs offline (`POST /api/operator/host-setup/verify`).
- Added complete `wave17.loop.*` and `wave17.host.*` translations across all 6 console languages (`pl`, `en`, `de`, `es`, `fr`, `uk`).

### Add Skill Repository Preview & Installer panel to operator console (25 December 2026)

- Add lazy-loaded `SkillRepoImportPanel` (`console/src/components/SkillRepoImportPanel.tsx`) mounted in `console/src/views/SkillsEvalsView.tsx` covering installed Git skill source inventory (`GET /api/skills/installed-sources`), vault-only auth checks (`POST /api/skills/private-repo/check` — secret dropdown from `/api/access`, zero raw token inputs), live repo preview (`POST /api/skills/repo-preview/fetch`), expandable diff hunks, suspicious-instruction warning display, and approval-gated `dryRun` / install / update (`POST /api/skills/repo-apply`).
- Added complete `wave17.repo.*` translations across all 6 console languages (`pl`, `en`, `de`, `es`, `fr`, `uk`) in `console/scripts/i18n-base.json` and `console/scripts/i18n-{de,es,fr,uk}/part-wave17.json`.

### Wire vault-only private repository auth into live Git skill preview (25 December 2026)

- Add `buildGitVaultAuthEnv()` in `console/agent-env-mcp-server/src/lib/private-repo-auth.ts` to inject origin-scoped `http.<origin>/.extraHeader` values exclusively via git `GIT_CONFIG_*` environment variables (never argv, `.git/config`, URLs, or logs), rejecting `http://`, embedded credentials, and control characters.
- Thread optional `secretName`, `authScheme`, and `SecretStore` through `resolveRemote()`, `RepoCheckout`, `withCheckout()`, `previewRepoSkills()` (`console/agent-env-mcp-server/src/sources/repo.ts`), and `POST /api/skills/repo-preview/fetch` (`console/server.ts`), refusing cross-origin redirects on authenticated access and scrubbing raw/URL-encoded/Base64 vault secrets from thrown errors.
- Extended `console/tests/private-repo-auth.test.ts` with `buildGitVaultAuthEnv()` security checks and a missing-vault-secret `previewRepoSkills()` test.

### Share one bridge policy store between console routes and live MCP calls (24 December 2026)

- `console/server.ts` created a local `new BridgePolicyStore(stores.config.home)` for `/api/mcp-bridge/...` routes while `runtime.ts` created a second instance inside `buildMcpServerInstance`. Policies persisted on disk, but per-server call-budget windows and circuit-breaker state live in memory, so API calls and live MCP bridge calls counted budgets separately, API health/reset operated on a different circuit, and a circuit opened by one path was invisible to the other. `BridgePolicyStore` is now constructed once in `createUnifiedStores`, exposed as `UnifiedStores.bridgePolicyStore`, and both console routes and runtime use that shared instance. Regression in `console/tests/bridge-policy.test.ts` asserts the console source no longer constructs its own store and runtime constructs exactly one. Zero `tools/list` drift (397 tools in 53 groups at 0.1.75). Proof: `console/docs/proof/bridge-policy-shared-store.md`.

### Keep webhook metadata/link-local addresses refused with allowPrivate (24 December 2026)

- `validateWebhookTarget` (`console/agent-env-mcp-server/src/store/webhooks.ts`) checked private/metadata hosts and addresses only inside `if (!privateAllowed)`. With `allowPrivate: true` (`AGENT_ENV_EVENTS_WEBHOOK_ALLOW_PRIVATE=1`, used for local receivers), metadata and link-local targets such as `https://169.254.169.254/latest/meta-data`, `https://[::ffff:a9fe:a9fe]/x` and `https://[::ffff:a9fe:0101]/x` were accepted. Metadata hostnames/addresses and link-local IPv4/IPv6 (including embedded IPv4 encodings) are now unconditionally refused; loopback receivers remain allowed when `allowPrivate` is set. Regression in `console/tests/execution-security.test.ts` (`testWebhookMetadataAlwaysBlocked`) asserts all four targets reject with metadata/link-local/private error under `allowPrivate: true` while `https://127.0.0.1:8080/hook` still resolves. Zero `tools/list` drift (397 tools in 53 groups at 0.1.75). Proof: `console/docs/proof/webhook-metadata-allow-private.md`.

### Confine workspace Markdown link targets through `resolveInsideReal` (24 December 2026)

- `validateWorkspaceLinks` in `console/agent-env-mcp-server/src/lib/workspace-links.ts` checked link targets only lexically (`existsSync` + `readFile` after a `resolve`). A Markdown link to a workspace symlink pointing outside the allowed root made `GET /api/code/links` read that outside file (and follow symlinked targets for heading-anchor checks); the repro with `leak.md -> /tmp/outside.md` reported `brokenCount: 0`. Link targets now go through `resolveInsideReal(rootAbs, targetAbs)`: escapes and symlinks report `escapes_workspace` without reading, and outside files are size-capped before any heading read. Regression in `console/tests/links-and-import-graph.test.ts` creates an outside Markdown file with a matching heading behind a workspace symlink and asserts `escapes_workspace` instead of `missing_anchor`. Zero `tools/list` drift (397 tools in 53 groups at 0.1.75). Proof: `console/docs/proof/workspace-links-symlink.md`.

### Decode mapped IPv6 metadata/link-local addresses in OAuth CIMD guard (24 December 2026)

- `isMetadataAddress` and `isLinkLocalAddress` in `console/src/server/oauth-cimd.ts` only checked dotted IPv4 tails and `::ffff:` with dots, so hex-mapped metadata/link-local forms (`::ffff:a9fe:a9fe`, `::ffff:a9fe:0101`) and IPv4-compatible forms were not recognized. With `allowPrivate: true` (explicit local/private mode) `fetchPublicJson` attempted to connect to those metadata/link-local addresses instead of refusing them (`timeout` instead of `host is blocked`). `embeddedIpv4Address` is now exported from `lib/ssrf.ts` (using the shared IPv6 group parser) and both helpers decode it; link-local IPv6 regex also accepts the compressed `fe8::` form. Regression in `console/tests/execution-security.test.ts` (`testCimdMetadataMappedIpv6`) asserts both mapped forms are refused with `host is blocked` even with `allowPrivate: true`. Zero `tools/list` drift (397 tools in 53 groups at 0.1.75). Proof: `console/docs/proof/cimd-mapped-metadata-guard.md`.

### Reject long repeated optional quantifiers and optional-quantified groups (24 December 2026)

- `unsafeRegexPatternReason` still accepted `a?a?a?...a?b` (28 optional atoms; `RegExp.test` on 28 a's timed out at 3 s, exit 124) and `(a?){20}b`, because `?` was treated as a safe finite quantifier and the nested-quantifier check only looked for `+`/`*` inside groups. The scanner now flags adjacent optional quantifiers over the same atom (`a?a?`, `{0,1}` equivalents), and the nested-quantifier regex includes `?`; `a?b?` and `.*a?` remain accepted. `fs_grep`, tool hooks and artifact grep use the same helper. Regression extends `console/tests/multi-workspace.test.ts` with both patterns. Zero `tools/list` drift (397 tools in 53 groups at 0.1.75). Proof: `console/docs/proof/regex-optional-run-guard.md`.

### Run host updater tests in GitHub Actions CI (24 December 2026)

- Add `node --test scripts/host/green-release.test.mjs` to the `Operator console` job in `.github/workflows/ci.yml` (Claude plan Etap 1 #3) so changes to the CI-gated live update supervisor are tested automatically on every push and PR.

### Resolve browser hostnames before navigation (24 December 2026)

- `assertSafeBrowserUrl` in `console/agent-env-mcp-server/src/browser/engine.ts` only inspected the literal hostname, so a public-looking name such as `localtest.me` (resolving to `::1`) passed, and `renderPage`, `captureScreenshot`, CDP `startSession`/`navigate`, browser tools and browser verification could launch Chromium at loopback, private, link-local or metadata addresses. Added async `assertSafeBrowserUrlResolved` which resolves the hostname (injectable `resolveHost` for tests), rejects any answer that is loopback/private/reserved (including IPv4-compatible `::7f00:1`), honours `allowLoopback` and the existing local-test hook. Switched browser rendering, screenshots, live sessions, navigation, macro/browser tool handlers and browser/HTTP verification entry points to the resolved guard. Regression in `console/tests/execution-security.test.ts` (`testBrowserUrlResolvedSsrf`) covers public, loopback, private and IPv4-compatible DNS answers. Zero `tools/list` drift (397 tools in 53 groups at 0.1.75). Proof: `console/docs/proof/browser-dns-resolved-ssrf.md`.

### Live git repository skill preview (`POST /api/skills/repo-preview/fetch`) and installed sources inventory (`GET /api/skills/installed-sources`) (24 December 2026)

- Add `previewCheckoutSkills()` and `previewRepoSkills()` in `console/agent-env-mcp-server/src/sources/repo.ts` (Claude plan Etap 3 #7 & #9): validates target URLs via `validateRepoUrlNoEmbeddedCredentials()` before cloning, reads `SKILL.md` candidates via shallow `RepoCheckout` (no script execution), diffs against installed skills using `repoSkillSlug`, and runs `scanSkillInstructions`. Expose `admin`-scoped `POST /api/skills/repo-preview/fetch` and `GET /api/skills/installed-sources` (`skills:read` | `memory:read`) ahead of `/api/skills/:slug`. Extended `console/tests/skill-repo-preview.test.ts` with a real local `git init` checkout test.

### Wire `TokenLoopGuard` into live MCP `tools/call` execution (24 December 2026)

- Expose `tokenLoopGuard` on `UnifiedStores` (`console/agent-env-mcp-server/src/runtime.ts`) and share that single instance with `/api/operator/loop-guard*` in `console/server.ts`. Add `hasConfiguredPolicy()` in `console/agent-env-mcp-server/src/lib/token-loop-guard.ts` so live MCP `tools/call` enforces hard identical-call and consecutive-error loop limits for every token configured in `token-loop-limits.json` (or globally when `AGENT_ENV_LOOP_GUARD_DEFAULT_ENFORCE=1`), returning `RATE_LIMITED` with `retryAfterSeconds` and recording call outcomes on both normal and thrown paths. Extended `console/tests/token-loop-guard.test.ts` with a live `InMemoryTransport` MCP test.

### Block IPv4-compatible and IPv4-translated IPv6 SSRF forms (24 December 2026)

- `isPrivateOrReservedIp` / `isLoopbackIp` in `console/agent-env-mcp-server/src/lib/ssrf.ts` now expand IPv6 to eight hextets and classify embedded IPv4 for all three encodings: IPv4-compatible `::/96` (Node canonicalizes `http://[::127.0.0.1]/` to `[::7f00:1]`), IPv4-mapped `::ffff:0:0/96` (`::ffff:7f00:1`) and IPv4-translated `::ffff:0:0:0/96` (`::ffff:0:7f00:1`). Before the fix `validateOutboundUrl('http://[::7f00:1]/')`, `http://[::ffff:0:7f00:1]/` and `http://[::127.0.0.1]/` were all allowed, and the same gap existed in the webhook and OAuth CIMD private-address helpers. `webhooks.ts#isPrivateAddress` and `oauth-cimd.ts#isPrivateCimdAddress` now delegate to the shared guard. Regression in `console/tests/execution-security.test.ts` (`testIpv6EmbeddedIpv4Ssrf`) asserts all five loopback/metadata encodings are refused while public `::8.8.8.8` stays allowed. Zero `tools/list` drift (397 tools in 53 groups at 0.1.75). Proof: `console/docs/proof/ipv6-compatible-embedded-ipv4-ssrf.md`.

### Agents of one instance share memory and learned instincts (24 December 2026)

- Memory notes were already shared: one `MemoryStore` per instance, every agent token reads and writes the same notes, and each note keeps `author` and `authors`.
- Learned project instincts are now shared across all agent tokens of the instance by default: `InstinctStore` takes `sharedAcrossAgents` from `AGENT_ENV_INSTINCTS_SHARED` (default on) and keeps one pool and one project opt-in for the operator's agents. Set `AGENT_ENV_INSTINCTS_SHARED=0` to isolate instincts per token again. Limits stay 20 per project and 100 per shared pool; promotion, redaction and hooks are unchanged.
- Tests `console/tests/instincts.test.ts` cover shared store mode and the console endpoint with two agent tokens, plus per-owner isolation in direct store mode.

### Strict argument checks cover unions and typed arrays; www lists the new guards (24 December 2026)

- `strict-arguments.ts` now checks unknown keys inside `anyOf`/`oneOf` object branches and `prefixItems` tuples, so a union value must fit at least one branch with no undeclared keys.
- `multi-workspace.test.ts` covers union acceptance, union rejection and tuple item rejection.
- The product website security list in all six languages now mentions refusal of undeclared fields, unsafe regex blocking and credential-free cross-origin redirects.

### Catch credential query names by suffix in private repo URLs (24 December 2026)

- The guard matched a fixed list of exact query names, so `github_token`, `x-access-token`, `sessionToken`, `dbPassword` and `myApiKey` passed and were echoed in `cleanUrl`. Keys are now also rejected when their normalized name ends in `token`, `secret`, `password`, `passwd`, `passphrase`, `apikey`, `credential`, `privatekey` or `accesskey`.
- `private-repo-auth.test.ts` covers these five extra names.

### Loop guard stops counting while disabled (24 December 2026)

- `TokenLoopGuard.recordCallResult` kept adding timestamps and errors even when the token policy was disabled, so re-enabling the guard could trip immediately on calls made while it was off. A disabled policy now records nothing, and `setPolicy` clears the token's in-memory counters when it disables the guard.
- Added a disable, record three errors, re-enable check to `console/tests/token-loop-guard.test.ts`.

### Reject undeclared tool arguments instead of dropping them (24 December 2026)

- Tool input schemas are advertised with `additionalProperties: false`, but Zod validation strips unknown keys by default, so a call with an extra field still succeeded and the field vanished. The runtime now checks normalized arguments against the generated strict JSON Schema before parsing and returns the usual invalid-arguments error with the offending key path.
- Added an `fs_read` call with an undeclared field to `console/tests/multi-workspace.test.ts`.

### Close class/escape bypass in the regex overlap guard (24 December 2026)

- `regexAtomsOverlap` treated only identical atoms, `.` and two bracket classes as overlapping, so adjacent quantified atoms such as `\w*[a-z]*\w*[a-z]*b`, `\d*[0-9]*\d*b` and `(a)*(?:a)*b` passed the repeated-atom guard and could still take super-linear time. Atoms are now compared by the characters they can match: literals, escapes and classes overlap only when they share a character, while quantified groups stay conservatively rejected when adjacent.
- `multi-workspace.test.ts` checks the new mixed-atom patterns are refused and keeps `\s*\w+`, `mcp-[0-9]+` and `foo.*bar.*baz` allowed.

### `loop-guard` reset response reports the persisted token policy (24 December 2026)

- `TokenLoopGuard.resetToken` returned `defaultTokenLoopPolicy()` in its status entry instead of the token policy read from `token-loop-limits.json`, so `POST /api/operator/loop-guard/:tokenId/reset` could answer with defaults (window 60s, max 8, cooldown 60s) immediately after the operator configured a custom policy. `resetToken` is now async, loads the persisted policy, and returns it in the reset status; the route awaits the reset. Regression in `console/tests/token-loop-guard.test.ts` sets `maxConsecutiveErrors: 3`, `maxIdenticalCallsInWindow: 10`, `cooldownMs: 4000`, resets the tripped token and asserts the returned policy carries those values. Zero `tools/list` drift (397 tools in 53 groups at 0.1.75). Proof: `console/docs/proof/token-loop-reset-policy.md`.

### Confine `audit_verify` file reads to the home and workspace roots (24 December 2026)

- `audit_verify` (`console/agent-env-mcp-server/src/tools/audit.ts`) passed any absolute `file` path directly to `stat`/`readFile`, bypassing the `resolveInsideReal` containment and symlink guard used everywhere else. An absolute file outside home/workspace (for example `/tmp/outside.json`) was read and its JSON `format` field reflected in the error payload (`AUDIT_BUNDLE_FORMAT_UNSUPPORTED`). Absolute paths are now resolved through `resolveInsideReal` against `config.home` and `config.workspaceDir` only; a path outside both roots returns `AUDIT_BUNDLE_NOT_FOUND` without reading it, while absolute bundle paths inside home (used by the audit tests) still work. Regression in `console/tests/execution-security.test.ts` (`testAuditVerifyPathGuard`) creates a canary JSON outside the roots and asserts it is refused without echo, while an inside-home file remains readable. Zero `tools/list` drift (397 tools in 53 groups at 0.1.75). Proof: `console/docs/proof/audit-verify-path-containment.md`.

### Fix: private repo URL guard catches common credential query names (24 December 2026)

- `validateRepoUrlNoEmbeddedCredentials` compared query keys by exact lowercase name, so `access-token`, `auth_token`, `signature` and AWS `X-Amz-Security-Token` passed and were echoed back in `cleanUrl`. Keys are now compared with separators and case removed against a wider list of token, key, password, credential and signature names.
- Added guard checks for those keys and a safe-query case to `console/tests/private-repo-auth.test.ts`.

### Block repeated adjacent quantified atoms in the synchronous ReDoS guard (24 December 2026)

- `unsafeRegexPatternReason` in `console/agent-env-mcp-server/src/lib/regex-safety.ts` now scans for adjacent overlapping quantified atoms, closing the gap left by the group-based checks: `a*a*a*a*a*a*b`, `.*.*.*.*.*X` and `a{1,1000}a{1,1000}a{1,1000}b` all returned `null` and hung a `RegExp.test` call (3 s timeout, exit 124). The scanner parses atoms and quantifiers (including `{m,n}` and lazy suffixes), rejects only overlapping risky runs so ordinary patterns such as `mcp-[0-9]+`, `foo.*bar.*baz` and `\s*\w+` still pass, and is used by `fs_grep`, tool hooks and artifact grep. Regression in `console/tests/multi-workspace.test.ts` asserts `fs_grep` refuses all three patterns with the ReDoS error. Zero `tools/list` drift (397 tools in 53 groups at 0.1.75). Proof: `console/docs/proof/regex-repeated-atom-guard.md`.

### Strip all non-representation headers on cross-origin redirects (24 December 2026)

- `fetchGuarded` (`console/agent-env-mcp-server/src/lib/ssrf.ts`) no longer uses a five-name credential denylist on cross-origin redirects. It now keeps only representation/negotiation headers (`accept`, `accept-encoding`, `accept-language`, `cache-control`, `content-type`, `if-*`, `pragma`, `range`, `user-agent`) and drops every other caller header, so API keys sent as `X-Api-Key`, `X-Auth-Token` or any custom header name cannot follow a redirect to a different origin. Same-origin redirects keep their headers as before. Regression in `console/tests/execution-security.test.ts` (`testGuardedCrossOriginRedirectHeaders`) sends `Authorization`, `X-Api-Key`, `X-Auth-Token`, `Accept`, `User-Agent` and `Content-Type`, redirects to another origin and asserts only the safe headers arrive on the second hop. Zero `tools/list` drift (397 tools in 53 groups at 0.1.75). Proof: `console/docs/proof/redirect-header-allowlist.md`.

### Fix: private repo token no longer follows cross-origin redirects (24 December 2026)

- `fetchGuarded` forwarded every request header, including `Authorization`, `PRIVATE-TOKEN` and cookies, to each redirect hop. A private repository URL that redirected to another host could receive the vault token. Credential headers are now removed when a redirect changes origin (host, port or scheme); same-origin redirects keep them.
- `fetchPrivateRepoSkillText` rejects a final URL that is not `https:`. Added a redirect test to `console/tests/private-repo-auth.test.ts`.

### Hard per-token loop-stopper and burst circuit guard (`/api/operator/loop-guard`) (24 December 2026)

- Add `console/agent-env-mcp-server/src/lib/token-loop-guard.ts` (Claude plan Etap 4 #10 / G2, pure ASCII English, zero deps, locked `token-loop-limits.json`): tracks hashed `(tool, args)` fingerprints keyed solely by `shortTokenLabel(tokenId)` (bounded 2048 tokens FIFO, zero raw tokens/args stored), trips hard cooldown on identical-call loops (`identical_call_loop`) and consecutive-error loops (`consecutive_error_loop`), and registers `token-loop-limits.json` in `api-contract.ts` (`DECLARED_STORES`). Expose admin-scoped `GET /api/operator/loop-guard`, `GET/PUT /api/operator/loop-guard/:tokenId`, `POST /api/operator/loop-guard/:tokenId/evaluate` and `POST /api/operator/loop-guard/:tokenId/reset`. Added `console/tests/token-loop-guard.test.ts`.

### Align repository skill preview and install slugs with explicit slug (24 December 2026)

- `repoSkillSlug` now normalizes both the explicit `slug` and the derived name slug with `slugify()`, and `SkillStore.save` accepts an optional validated normalized `slug` that `applyRepoSkillCandidate` passes through. A candidate with an explicit repository slug can no longer preview an update to one installed skill and then write a different slug derived from its display name: the previewed slug (`safe-skill`) is the one read, updated and returned as `savedSlug`, while `name` stays the display name. Invalid explicit slugs are rejected. Regression in `console/tests/skill-repo-preview.test.ts` covers an update candidate with `name: "other-name"` and `slug: "safe-skill"`, asserts `savedSlug === "safe-skill"`, the existing skill receives the new instructions and no `other-name` skill is created. Zero `tools/list` drift (397 tools in 53 groups at 0.1.75). Proof: `console/docs/proof/repo-skill-slug-consistency.md`.

### Vault-only private repository auth & credential guard (`/api/skills/private-repo/check`) (24 December 2026)

- Add `console/agent-env-mcp-server/src/lib/private-repo-auth.ts` (Claude plan Etap 3 #8, pure ASCII English, zero deps): rejects embedded URL credentials (`user:pass@`, `token=`, `access_token=`, `private_token=`, etc.) without echoing them, enforces `https://` and SSRF protection via `validateOutboundUrl`, resolves credentials strictly from `SecretStore` (Bearer, `PRIVATE-TOKEN`, or `Basic x-access-token` headers only), and scrubs raw/URL-encoded/Base64 secrets from upstream errors and responses. Expose `admin`-scoped `POST /api/skills/private-repo/check` ahead of `/api/skills/:slug` (optional `fetchPreview: true` runs `scanSkillInstructions`). Added `console/tests/private-repo-auth.test.ts`.

### Fix: repository skill preview used a different slug than install (24 December 2026)

- `POST /api/skills/repo-preview` looked up installed skills by the lowercased candidate name, but preview and apply create the slug with `slugify`. A candidate named `My Cool Skill` did not match the installed `my-cool-skill`, so it appeared as new and skipped the update approval gate. Preview, apply and the route now share `repoSkillSlug`. Added a regression check to `console/tests/skill-repo-preview.test.ts`.

### Repository skill preview, suspicious-instruction scanner & approval-gated updates (`/api/skills/repo-preview`, `/api/skills/repo-apply`) (24 December 2026)

- Add `console/agent-env-mcp-server/src/lib/skill-repo-preview.ts` (Claude plan Etap 3 #7 & #9, pure ASCII English, zero deps): scans candidate `SKILL.md` instructions combining hidden-Unicode detection (`neutralizeDiscoveryText`), `scanPoisoningText`, and deterministic safety rules (`remote_pipe_exec`, `destructive_fs_command`, `metadata_ssrf`, `credential_exfil`, `prompt_override`); evaluates `new`/`update_available`/`up_to_date` (CRLF-normalized SHA-256 + `previewSkillUpdateDiff`); gates replacements behind explicit `approveUpdate: true` (`409`) and high-severity warnings behind `acknowledgeWarnings: true` (`422`), defaulting to `dryRun: true`. Expose `POST /api/skills/repo-preview` (`skills:read` | `memory:read`) and `admin`-scoped `POST /api/skills/repo-apply` ahead of `/api/skills/:slug`. Added `console/tests/skill-repo-preview.test.ts`.

### Fewer dead ends in tool errors (23 December 2026)

- The session token budget starts again after 30 minutes without an accepted call. A client bound to one token kept one session forever and stayed locked out once it reached the limit.
- Error hints name the right next step for a missing skill, a missing skill file, a blocked address and a repository that is not public.
- `skill_import` with only a name returns the publishers to choose from as a normal answer with `installed: false`, not as an error.
- Agent runs that end in an error now say why in the trace.
- Retrying a run from the Health Guardian starts it. Before, it stayed queued forever. Runs left open by an earlier server process are closed at startup.

### Fix: bounded RAG consolidation pair scan (23 December 2026)

- `RagStore.findConsolidationPair` built a pair Map entry for every term co-occurrence. At the scale of the memory-recall gate a common term in thousands of chunks could exceed the JavaScript `Map` maximum size (`RangeError: Map maximum size exceeded`, `console/agent-env-mcp-server/src/store/rag.ts`). Terms in more than 64 chunks no longer contribute candidates, and candidate pairs are capped at 500,000. `console/tests/rag-index-integrity.test.ts` covers a 6,000-chunk common-term index.

### Fix: bridge trust policy enforced on MCP bridge calls (23 December 2026)

- `mcp_bridge_call` and dynamically mounted `bridge_*` tools called the bridge service directly, so the operator bridge trust policy (tool allowlist, denied tools, egress fields, call budget, circuit breaker, timeout) applied only to the console REST route. `runWithBridgePolicy` in `console/agent-env-mcp-server/src/lib/bridge-policy.ts` now evaluates the policy, passes only sanitized arguments, bounds the call by `timeoutMs` and records the outcome on both MCP paths. Proof: `console/docs/proof/r484-bridge-policy-mcp.md`; docs: `console/docs/bridge-policy.md`; test: `console/tests/bridge-policy.test.ts`.

### Shared synchronous regex safety guard for `fs_grep`, tool hooks and artifact grep (23 December 2026)

- Add `console/agent-env-mcp-server/src/lib/regex-safety.ts` (`unsafeRegexPatternReason`): rejects patterns over 200 chars, backreferences, repeated quantifiers, nested quantifiers such as `(a+)+` and overlapping alternatives under a quantifier such as `(a|aa)+`. Wire it into `fs_grep` regex mode (`tools/workspace.ts`), declarative tool hooks (`lib/tool-hooks.ts`, fail-open with an explicit `ruleErrors` entry), and the existing artifact grep check (`store/artifacts.ts`, replacing its narrower local helper). Synchronous regex evaluation on the event loop can no longer be made to hang on the classic catastrophic-backtracking shapes; the worker timeout in `/api/utils/run` remains the hard backstop for `regex_test`. Regression coverage in `console/tests/multi-workspace.test.ts` (`fs_grep` refuses `^(a+)+$` with a ReDoS error) and `console/tests/tool-hooks.test.ts` (unsafe rule fails open with `ruleErrors`). Zero `tools/list` drift (397 tools in 53 groups at 0.1.75). Proof: `console/docs/proof/sync-regex-redos-guard.md`.

### Fix after review: skill effectiveness respects owner isolation (23 December 2026)

- `console/server.ts`: `GET /api/skills/effectiveness` read the global trace store and outcome ledger, so any token with `skills:read` or `memory:read` saw aggregated skill usage from other owners. It now reads traces with `ownerAccessFor(req)` and, for non-operator callers, keeps only outcomes attached to sessions in those traces (the ledger has no owner column). Operators keep the full view, matching the admin analytics routes.
- `console/agent-env-mcp-server/src/lib/skill-effectiveness.ts`: added `filterOutcomesToOwnedSessions`; `console/tests/skill-effectiveness.test.ts` covers owned/foreign/ownerless outcomes and the operator path.

### Pin and SSRF-guard HTTP probe and HTTP contract verification (23 December 2026)

- Route production `probeHttp` (`console/agent-env-mcp-server/src/tools/browser.ts`) and `runHttpContractVerification` (`console/agent-env-mcp-server/src/tools/verification.ts`) through `fetchGuarded` instead of plain `fetch`: every redirect hop is validated, DNS is pinned to the validated address, and the response is bounded. Add an optional `discardBody` mode to `fetchGuarded`/`requestPinned` so the status-only probe does not buffer page bodies; the test-only `runWithSsrfLocalTest` hook is honored by `assertSafeBrowserUrl` so local integration tests keep reaching the loopback server while production has no toggle. Regression in `console/tests/browser-probe.test.ts` covers probes and contract checks over a local redirect through the guarded path. Zero `tools/list` drift (397 tools in 53 groups at 0.1.75). Proof: `console/docs/proof/guarded-http-probe-ssrf.md`.

### Host zero-config setup generator and offline config doctor (`GET /api/operator/host-setup`, `POST /api/operator/host-setup/verify`) (23 December 2026)

- Add `console/agent-env-mcp-server/src/lib/host-setup-generator.ts` (roadmap G1, pure ASCII English, zero deps) generating zero-secret MCP configuration snippets (CLI/TOML/JSON with `${MCP_AIO_TOKEN}` placeholders) across all 20 hosts in `HOST_MATRIX`, recommending `coding` for Cursor's 40-tool cap and `gateway` elsewhere. Add offline validator flagging `hardcoded_secret` (without echoing matched values), `invalid_json`, `insecure_http_remote`, `missing_mcp_path`, `unknown_profile`, `cursor_tool_limit_risk` and `stale_vscode_config_path`. Expose `GET /api/operator/host-setup` and `POST /api/operator/host-setup/verify` under `requireAnyScope(['skills:read', 'memory:read'])`. Added `console/tests/host-setup-generator.test.ts`.

### Canonical `evaluations/v1` benchmark API and strict gate scorer (`GET /api/evaluations/v1/tasks`, `POST /api/evaluations/v1/score`) (23 December 2026)

- Add `console/agent-env-mcp-server/src/lib/eval-v1-scorer.ts` (pure ASCII English, zero deps) mirroring `evaluations/v1/score.py`: loads all 66 canonical tasks from `evaluations/v1/tasks.tsv` via `consoleRoot()` (works under both `tsx` and bundled `dist-server/server.mjs`), enforces non-empty evidence on passing runs, rejects duplicate/unknown/negative rows, prevents cross-client compensation, and flags any incident as an automatic gate failure. Expose `GET /api/evaluations/v1/tasks` (`skills:read` | `memory:read`, hiding reviewer `verify` answers unless `includeVerify=true`) and `POST /api/evaluations/v1/score` (`traces:read`) ahead of `/api/evaluations/:runId/receipt`. Added `console/tests/eval-v1-scorer.test.ts`.

### Skill effectiveness aggregation, paired A/B comparator (`/api/skills/effectiveness`, `/api/skills/compare-versions`) and dynamic contract counts (23 December 2026)

- Add `console/agent-env-mcp-server/src/lib/skill-effectiveness.ts` (pure ASCII English, zero deps): aggregates real-task skill outcomes/traces (`computeSkillEffectiveness()` with `insufficient`/`low`/`medium`/`high` confidence tiers) and provides a stateless paired A/B comparator (`compareSkillVersions()`) that rejects duplicate `runId`s, unmatched task sets and unequal trial counts per task, returning deterministic `promote`/`hold`/`reject` recommendations. Expose `GET /api/skills/effectiveness` and `POST /api/skills/compare-versions` under `requireAnyScope(['skills:read', 'memory:read'])` ahead of `/api/skills/:slug`.
- Register `instincts.json` in `console/agent-env-mcp-server/src/lib/api-contract.ts` (`DECLARED_STORES`) and compute expected tool/group counts dynamically from `TOOL_GROUPS` in `console/tests/api-contract.test.ts` (compatible with the 397-tool / 53-group surface after R483). Added `console/tests/skill-effectiveness.test.ts`.

### Close browser URL guard SSRF bypass for mapped IPv6 and reserved IPv4 (23 December 2026)

- Fix `isPrivateOrRestrictedHost` in `console/agent-env-mcp-server/src/browser/engine.ts`: reuse `isLoopbackIp` and `isPrivateOrReservedIp` from `lib/ssrf.ts` for bracketed IPv6, zoned addresses and trailing-dot hostnames. Previously `http://[::ffff:127.0.0.1]/` and `http://[::ffff:7f00:1]/` were allowed despite loopback protection, `http://[::ffff:a9fe:a9fe]/` reached the IPv4-mapped cloud metadata address, and `198.18.0.1`, `192.0.2.1`, multicast and `localhost.` bypassed the browser guard. Add regression `testBrowserUrlSsrf` in `console/tests/execution-security.test.ts`; `allowLoopback` still permits `localhost` and `[::1]`. Zero `tools/list` drift (397 tools in 53 groups at 0.1.75). Proof: `console/docs/proof/browser-url-ssrf-bypass.md`.

### Fix after review: instinct updates keep their original source (23 December 2026)

- `console/agent-env-mcp-server/src/tools/instincts.ts` and `console/server.ts`: `instinct_save` and `POST /api/instincts` defaulted `source` to `manual`, so updating an existing `session` or `eval` instinct silently rewrote its provenance. Both schemas now leave a missing source unset and the store keeps the existing value; `console/tests/instincts.test.ts` checks that an update without a source stays `eval`.

### Fixes after Hermes review: required install arguments for SQLite and Filesystem presets (23 December 2026)

- `console/agent-env-mcp-server/src/lib/mcp-catalog.ts`: the `sqlite` and `filesystem` presets installed without their required arguments (database path, allowed directory), so the bridge entry could never start. Presets can now declare `requiredArguments`, `prepareOrInstallPreset()` refuses installation with HTTP 400 and `missingArguments` until they are provided, and `POST /api/mcp-catalog/:presetId/install` accepts `argValues` (for example `{"dbPath":"/data/app.sqlite"}` or `{"directory":"/srv/data"}`). Values are trimmed, length-checked and free of control characters; `console/tests/mcp-catalog.test.ts` covers the refusal, both installed argument lists and a bad value.

### Frozen API contract, store schema auditor & deprecation registry (`scripts/print-schema.mts`, `/api/operator/schema-contract`) (23 December 2026)

- Add `console/agent-env-mcp-server/src/lib/api-contract.ts` (`all-in-one-plan.md` D8, zero deps): emits a JSON Schema 2020-12 contract document (`$schema`, `$id`, `$defs`, canonical `surfaceDigest`, declared deprecation registry including retired `mcp_booster_blast_radius` -> `code_impact`, and 13 declared stores pinned to `STORE_SCHEMA_VERSION`), optional relative-path-only `inspectAgentHome()` audit (zero absolute host paths), and `diffApiContracts()` detecting `tool_removed_without_deprecation`, `required_param_added`, `store_schema_downgrade`, `tool_deprecated` and `tool_retired_after_deprecation`.
- Add standalone CLI `console/scripts/print-schema.mts` (`--full`, `--audit-home`) and admin-scoped `GET /api/operator/schema-contract` and `POST /api/operator/schema-contract/diff`. Zero `tools/list` drift (392 tools in 52 groups at 0.1.75). Added `console/tests/api-contract.test.ts`.

### Close inference provider base URL SSRF bypass for IPv6 and reserved IPv4 (23 December 2026)

- Fix the same bracketed-IPv6 bypass in `validateInferenceBaseUrl` (`console/agent-env-mcp-server/src/store/inference.ts`): normalize `URL.hostname` by stripping IPv6 brackets, zone IDs and trailing dots, and replace the incomplete local private-IP helper with the shared `isPrivateOrReservedIp` (exported `isLoopbackIp`) from `lib/ssrf.ts`. `https://[::1]:4100/v1`, `https://[::ffff:127.0.0.1]:4100/v1`, `https://[fe80::1]/v1`, `https://198.18.0.1/v1`, `https://192.0.2.1/v1` and multicast are now blocked; explicit `allowLoopback` still permits `localhost`, `127.0.0.1` and `[::1]`. Add regression `testInferenceBaseUrlSsrf` in `console/tests/execution-security.test.ts`. Zero `tools/list` drift (397 tools in 53 groups at 0.1.75). Proof: `console/docs/proof/inference-base-url-ssrf-bypass.md`.

### Fixes after Hermes review: bridge policy timeout and egress prototype safety (23 December 2026)

- `console/server.ts`: a bridge call now stops after the server's policy `timeoutMs` (answered with 504 and counted as a circuit-breaker failure), so the configured timeout bounds the real call instead of only appearing in the policy document.
- `console/agent-env-mcp-server/src/lib/bridge-policy.ts`: egress filtering writes fields with `Object.defineProperty`, so a JSON key named `__proto__` stays a normal field and cannot change the prototype of the filtered arguments; verified in `console/tests/bridge-policy.test.ts`.


### Per-bridge trust policy, egress field allowlist & circuit breaker (`/api/mcp-bridge/health`, `.../policy`) (23 December 2026)

- Add `console/agent-env-mcp-server/src/lib/bridge-policy.ts` (`all-in-one-plan.md` B6, zero deps, locked `bridge-policies.json`): per-bridge tool allowlist (`*` linear wildcard matcher, no arbitrary regex), `deniedTools` precedence, outgoing `allowedEgressFields` filter (`reject` or `strip` modes with dot-path support), sliding-window call budget (`429`), bounded `timeoutMs` config, and circuit breaker (`closed`/`open`/`half_open` fast-failing with `503` + `degraded: true` so dead bridges never stall runs). Wire into `POST /api/mcp-bridge/servers/:id/call` (passing only `sanitizedArgs` upstream) and expose admin-scoped `GET /api/mcp-bridge/health`, `GET/PUT /api/mcp-bridge/servers/:id/policy`, `POST /api/mcp-bridge/servers/:id/policy/evaluate` (dry-run) and `POST /api/mcp-bridge/servers/:id/circuit/reset`. Zero `tools/list` drift (392 tools in 52 groups at 0.1.75). Added `console/tests/bridge-policy.test.ts`.


### Least-privilege `skills:read` catalog routes and MCP server task recommender (`POST /api/mcp-catalog/recommend`) (23 December 2026)

- Add `requireAnyScope()` in `console/server.ts` and grant `skills:read` (alongside `memory:read`) on read-only skill/catalog discovery routes (`GET /api/skills/triggers`, `POST /api/skills/resolve`, `GET /api/skills/:slug/offline-bundle`, `POST /api/skills/offline-bundle/verify`, `GET /api/catalog/unified`, `POST /api/catalog/preview-diff`, `GET /api/mcp-catalog`, `GET /api/mcp-catalog/:presetId`), unblocking least-privilege catalog tokens that previously received HTTP 403.
- Add deterministic zero-LLM `recommendMcpPresetsForTask()` in `console/agent-env-mcp-server/src/lib/mcp-catalog.ts` and mount `POST /api/mcp-catalog/recommend` before `:presetId`: matches English/Polish task descriptions to curated MCP presets, marks availability honestly as `unknown` when no server inventory is provided (never exposing bridge inventory to non-admin callers), and reports `connected`/`disabled`/`missing` plus secret readiness without leaking secret values. Zero `tools/list` drift (392 tools in 52 groups at 0.1.75). Extended `console/tests/mcp-catalog.test.ts`.

### Fixes after Hermes review: Jira preset, verification plan memory, budget periods, skipped run steps (23 December 2026)

- `console/agent-env-mcp-server/src/lib/mcp-catalog.ts`: the `jira` preset pointed at `https://mcp.atlassian.com/v1/sse` while declaring `transport: 'streamable-http'`, so an installed Jira server would connect with the wrong protocol. It now declares `sse`; `console/tests/mcp-catalog.test.ts` checks every preset URL ending in `/sse` uses the `sse` transport.
- `integrations/skill-catalog/catalog.py`: `verification_plan` now keeps at most 100 plans and evicts the oldest, so repeated calls with new revisions cannot grow process memory without bound; verified by `test_ecc.py` (`test_plan_limit_evicts_oldest`).
- `console/agent-env-mcp-server/src/lib/period-value-report.ts`: the agent panel compared usage over the whole report window (for example 7 days) with a token budget limit that applies to one period (day, week or month), so a daily limit was reported as exceeded by several days of traffic. Budget utilization and `over_budget` now use the current budget period window; verified in `console/tests/period-value-and-agent-panel.test.ts`.
- `console/agent-env-mcp-server/src/lib/resumable-run.ts`: a run with a skipped required step was `incomplete` but its resume plan had no next step and `canResume: false`. The resume plan now offers the skipped required step for a retry; verified in `console/tests/resumable-run.test.ts`.

### Close MCP bridge URL SSRF bypass for IPv6, mapped IPv6 and reserved IPv4 (23 December 2026)

- Fix `validateBridgeUrl` in `console/agent-env-mcp-server/src/store/bridge.ts`: `URL.hostname` keeps IPv6 brackets (`[::1]`), so the local-host check never matched and `isIP('[::1]')` was false; `http://[::1]:4100/mcp`, `http://[::ffff:127.0.0.1]:4100/mcp` and `http://[::ffff:7f00:1]:4100/mcp` were accepted with loopback disabled. The duplicated private-IP list also missed IPv6 link-local and reserved IPv4 ranges (`198.18.0.1`, `192.0.2.1`, multicast). Strip brackets and zone IDs, normalize trailing dots and reuse `isPrivateOrReservedIp` from `lib/ssrf.ts` for literal hosts and DNS results. Add regression `testBridgeUrlSsrf` in `console/tests/execution-security.test.ts`; explicit `allowLoopback` still allows `localhost` and `[::1]`. Zero `tools/list` drift (392 tools in 52 groups at 0.1.75). Proof: `console/docs/proof/bridge-url-ssrf-bypass.md`.

### Period value/cost report (`/api/operator/value-report`) and unified agent panel (`/api/operator/agent-panel`) (23 December 2026)

- Add `console/agent-env-mcp-server/src/lib/period-value-report.ts` (zero deps): `buildPeriodValueReport()` computes the 5 core period metrics (`successRatePct`, `p50DurationMs`/`p95DurationMs`, verified `outcomes`, measured/estimated `tokens`, `estimatedCostUsd`/`costPerVerifiedOutcomeUsd`) plus `topTools`, `topFailures` and deterministic `recommendations`; `buildAgentPanelReport()` joins public token metadata (no prefixes/hashes/secrets) with period activity and budget utilization (`healthy`, `warning`, `over_budget`, `inactive`, `revoked`). Expose admin-scoped `GET /api/operator/value-report?days=7` and `GET /api/operator/agent-panel?days=7`. Zero `tools/list` drift (392 tools in 52 groups at 0.1.75). Added `console/tests/period-value-and-agent-panel.test.ts`.

### Checkpointable resumable run ledger (`/api/runs/resumable`) (23 December 2026)

- Add `console/agent-env-mcp-server/src/lib/resumable-run.ts` (`ResumableRunStore` backed by locked `resumable-runs.json`, zero deps) tracking multi-domain workflows (`repo`, `test`, `file`, `browser`, `service`) with explicit `not_run`/`running`/`passed`/`failed`/`skipped` separation (unexecuted required steps produce `incomplete`, never `completed`), idempotent `attemptKey` checkpoints preventing duplicate charges, hard `costBudgetMicroUsd` halting (`budget_exceeded`), and deterministic resume plans skipping already-passed steps. Expose `GET /api/runs/resumable`, `POST /api/runs/resumable`, `POST /api/runs/resumable/:runId/checkpoint` and `GET /api/runs/resumable/:runId/resume`. Zero `tools/list` drift (392 tools in 52 groups at 0.1.75). Added `console/tests/resumable-run.test.ts`.

### Curated MCP server preset catalog and secret-gated bridge installer (`/api/mcp-catalog`) (23 December 2026)

- Add `console/agent-env-mcp-server/src/lib/mcp-catalog.ts` (`MCP-SERVER-CATALOG-1`, zero deps): 18 data-only MCP server presets (GitHub, GitLab, Linear, Jira, Slack, Notion, PostgreSQL, SQLite, Redis, Supabase, Cloudflare, Sentry, Grafana, Context7, Brave Search, Exa Search, Playwright, Filesystem) using SecretStore placeholder names only. `prepareOrInstallPreset()` checks `SecretStore.availability()` and refuses installation (`400`) when any required secret is missing rather than creating an empty-token bridge entry, defaults to `dryRun: true` and `enabled: false`. Expose `GET /api/mcp-catalog`, `GET /api/mcp-catalog/:presetId` and `admin`-scoped `POST /api/mcp-catalog/:presetId/install`. Zero `tools/list` drift (392 tools in 52 groups at 0.1.75). Added `console/tests/mcp-catalog.test.ts`.


### Skill revision evaluation harness (ECC rollout point 3, R482)

- Add `integrations/skill-catalog/eval_harness.py` (CLI module, no MCP tool): runs a frozen task set from `integrations/skill-catalog/evals/tasks.json` against the `SKILL.md` text of a baseline and a candidate revision (Git revision via `git show` or fixture file), grades steps/arguments/order/answer with deterministic code graders, and reports `pass@k` and `passAll@k` using the existing `catalog.skill_reliability`, context cost per task (characters and estimated tokens), failure categories (`missing_tool`, `wrong_arguments`, `wrong_order`, `hallucination`, `wrong_answer`) and a side-by-side comparison. Model access is an injected client; the CLI refuses without `--mock` when no API key is set and makes live calls only with `MCP_AIO_EVAL_API_KEY` or `OPENAI_API_KEY`. Add good/broken negative-control fixtures (`evals/skills/`) and `test_eval_harness.py` proving the broken skill scores lower (pass@2 0.500 vs 1.000, failures categorized as hallucination). Updated `integrations/skill-catalog/README.md` rollout point 3 and usage, plus proof `console/docs/proof/r482-eval-harness.md`. Zero `tools/list` drift (392 tools in 52 groups at 0.1.75), no page, profile, threshold or gate change.

### Deterministic skill trigger manifest (`/api/skills/triggers`) and zero-LLM task resolver (`/api/skills/resolve`) (23 December 2026)

- Add `console/agent-env-mcp-server/src/lib/skill-triggers.ts` (`SKILL-TRIGGERS-1`, zero deps): parses `when:`/`triggers:` YAML frontmatter lists (inline or bullets, capped at 20 patterns), builds a deterministic SHA-256-hashed trigger manifest (`manifestSha256`) across hub and local workspace `SKILL.md` files, and resolves tasks deterministically via file/glob, exact-phrase and token matching — returning `matched: false`, `matches: []` and an explicit fallback hint when nothing matches. Expose `GET /api/skills/triggers` and `POST /api/skills/resolve` ahead of `/api/skills/:slug`. Zero `tools/list` drift (392 tools in 52 groups at 0.1.75). Added `console/tests/skill-triggers.test.ts`.

### Ed25519-signed evaluation receipts and offline verifier (`/api/evaluations/:runId/receipt`) (23 December 2026)

- Add `console/agent-env-mcp-server/src/lib/eval-receipt.ts` (`EVAL-RECEIPT-1`, zero deps) issuing canonical SHA-256 + Ed25519-signed evaluation receipts (reusing `SnapshotStore.signCanonicalPayload()`), verifying receipts offline without trust (`digestValid`, `signatureValid`, constant-time digest check, `digest_mismatch`/`signature_invalid`/`invalid_schema`), and persisting them in locked `eval-receipts.json`. Expose `POST /api/evaluations/:runId/receipt`, `GET /api/evaluations/:runId/receipt` and `POST /api/evaluations/receipt/verify`. Zero `tools/list` drift (392 tools in 52 groups at 0.1.75). Added `console/tests/eval-receipt.test.ts`.

### Reject empty trace JSON objects and add declarative tool-hooks middleware (`/api/hooks`) (23 December 2026)

- Tighten `TraceStore` JSONL parsing (`console/agent-env-mcp-server/src/store/traces.ts`) with `isValidTraceEvent()` so empty `{}` or partial JSON objects left by torn writes are skipped rather than counted as trace events (extending `console/tests/cron-and-trace-recovery.test.ts`). Add `console/agent-env-mcp-server/src/lib/tool-hooks.ts` (`HOOKS-AS-MIDDLEWARE-1`, zero deps, locked `hooks.json`): declarative `pre_tool_call`/`post_tool_call` rule evaluator with wildcard tool/group matching, fail-open invalid-regex handling (`ruleErrors`) and SHA-256 decision receipts (`receiptSha256`). Expose `GET /api/hooks`, `admin`-scoped `PUT /api/hooks` & `DELETE /api/hooks/:id`, and `POST /api/hooks/evaluate`. Zero `tools/list` drift (392 tools in 52 groups at 0.1.75). Added `console/tests/tool-hooks.test.ts`.

### Bounded worker timeout for `/api/utils/run` `regex_test` (ReDoS) (23 December 2026)

- Move `POST /api/utils/run` `regex_test` execution into a short-lived Node worker with a hard 250 ms timeout in `console/agent-env-mcp-server/src/lib/dev-toolkit.ts` (`runDevUtilityAsync`), so a pathological user pattern such as `^(a+)+$` on 32 KiB text cannot block the server event loop indefinitely. Input limits (300-byte pattern, 32 KiB text) and the existing synchronous utility contract remain; the route awaits the worker wrapper. Regression in `console/tests/rdap-and-data-utils.test.ts` proves the catastrophic pattern returns an error in under 2 s while a normal pattern still matches. Zero `tools/list` drift (392 tools in 52 groups at 0.1.75). Proof: `console/docs/proof/dev-toolkit-regex-timeout.md`.

### Secret-free settings export, post-update self-diagnostics and client compatibility report (23 December 2026)

- Add `console/agent-env-mcp-server/src/lib/operator-export.ts` (zero deps): `exportSanitizedSettings()` exports runtime flags, opaque project IDs, catalog sources, public token metadata (no hashes/prefixes/secrets/host paths) and auto-update status with defense-in-depth `scanSecretText()` self-audit (`secretFreeVerified`); `runPostUpdateSelfDiagnostics()` cleanly separates `passed`, `failed`, `not_run` and `skipped` so unexecuted checks always report `overall: 'incomplete'` rather than `'healthy'`; `buildClientCompatibilityReport()` exposes the machine-readable `HOST_MATRIX` compatibility report highlighting pilot clients `claude-code` and `codex`. Expose `admin`-scoped `GET /api/operator/settings-export`, `GET /api/operator/post-update-check` (optional `?includeHostCli=1`) and `GET /api/operator/client-compatibility`. Zero `tools/list` drift (392 tools in 52 groups at 0.1.75). Added `console/tests/operator-export-and-compat.test.ts`.

### Raw response byte limits before decompression for skill sources (R481 / GHSA-hv7x-73r7-c6pf)

- Add `console/agent-env-mcp-server/src/lib/guarded-response.ts` (`downloadBoundedText`): native downloads use `fetchGuarded`/`requestPinned` so the raw response stream is counted and destroyed over `maxBytes` **before** content decoding (gzip, deflate, br), and the decoded output is capped by the same limit. `console/agent-env-mcp-server/src/sources/import.ts` now downloads `SKILL.md` and the GitHub skill index through it, keeping `AGENT_ENV_SKILL_IMPORT_MAX_BYTES` (256 KiB) and the existing error messages; `console/agent-env-mcp-server/src/sources/catalog.ts` `fetchJson` now caps every catalog/manifest response at 5 MiB instead of calling unlimited `response.json()`. Tests appended to `console/tests/external-catalog.test.ts` cover a raw-huge/small-decoded gzip response (refused before decompression), a small gzip that expands too far (refused after decompression), and ordinary gzip and plain responses for import and catalog. Zero `tools/list` drift (392 tools in 52 groups at 0.1.75), no page or threshold change. Proof: `console/docs/proof/r481-raw-stream-limits.md`.

### Idempotent host CLI operation ledger (`/api/host/cli-ops`) and cron schedule preview (`/api/schedules/preview`) (23 December 2026)

- Add `console/agent-env-mcp-server/src/lib/host-cli-ops.ts` (`HostCliOpLedger` backed by locked `host-cli-ops.jsonl`) for dry-run host CLI update planning on the strict `claude`/`codex` allowlist: refuses catalog/skill self-approval (`403`), validates exact semver or `latest`, guarantees idempotent replay by `(hostId, tool, idempotencyKey)` after interrupted responses, and verifies live installed version proofs via `probeHostCli()`. Add `console/agent-env-mcp-server/src/lib/schedule-preview.ts` for zero-mutation UTC 5-field cron previews with bounded downtime simulation matching `catchUpMissedRuns`. Expose `GET /api/host/cli-ops`, `admin`-scoped `POST /api/host/cli-ops/plan`, `POST /api/host/cli-ops/:id/verify` and `POST /api/schedules/preview`. Zero `tools/list` drift (392 tools in 52 groups at 0.1.75). Added `console/tests/host-cli-ops-and-schedule-preview.test.ts`.

### SHA-256 sealed offline skill bundles (`/api/skills/:slug/offline-bundle`, verify, dry-run import) (23 December 2026)

- Add `console/agent-env-mcp-server/src/lib/skill-offline-bundle.ts` (zero deps) exporting canonical SHA-256-sealed offline skill bundles (up to 20 supporting text files / 512 KiB total, strict relative path validation, `license`/`requiredTools` metadata and `canonicalVersionKey`) and verifying integrity via constant-time `timingSafeEqual` plus `scanSecretText()` secret detection (blocking imports with potential secrets or tampered digests). Expose authenticated `GET /api/skills/:slug/offline-bundle`, `POST /api/skills/offline-bundle/verify` (with optional diff preview against existing hub skill) and `admin`-scoped `POST /api/skills/offline-bundle/import` (defaulting to `dryRun: true`, versioned save + rollback hint when `dryRun: false`). Zero `tools/list` drift (392 tools in 52 groups at 0.1.75). Added `console/tests/skill-offline-bundle.test.ts`.

### Unified catalog search (`/api/catalog/unified`), pre-update diff preview and read-only host CLI probe (`/api/host/cli-status`) (23 December 2026)

- Add `console/agent-env-mcp-server/src/lib/unified-catalog.ts` (zero deps) aggregating hub, cached registry and local workspace `SKILL.md` entries with canonical `<provider>:<repository>:<path>@<revision>` `versionKey`s, lightweight YAML frontmatter metadata (`license`, `language`, `publisher`, `requiredTools`), `missingLicense` detection, explicit `nameCollisions` reporting across publishers, and resilient `coverage: 'partial'` results when a provider fails, plus `previewSkillUpdateDiff()` line/metadata diff preview. Add `console/agent-env-mcp-server/src/lib/host-cli-probe.ts` with a strict read-only CLI allowlist (`shell: false`, optional SSRF-guarded npm update check) for `GET /api/host/cli-status`. Expose authenticated `GET /api/catalog/unified`, `POST /api/catalog/preview-diff` and `GET /api/host/cli-status`. Extend `skill_search()` in `integrations/skill-catalog/catalog.py` with optional `license`/`language`/`publisher` filters, `versionKey`, `nameCollisions` and `coverage` (preserving the exact tool set). Zero `tools/list` drift (392 tools in 52 groups at 0.1.75). Added `console/tests/unified-catalog-and-host-probe.test.ts` and updated `integrations/skill-catalog/test_catalog.py`.

### Allowlisted project binding diagnostics (`/api/workspace/projects`, `/api/workspace/binding`) and pre-write verification (23 December 2026)

- Add `console/src/server/project-binding.ts` binding diagnostic attempts to client, caller account, opaque canonical `projectId` (hashed from realpath; no host absolute paths exposed) and full 40-hex Git HEAD SHA with a single concrete `remediation` message and constant-time `bindingToken` verification. Expose authenticated `GET /api/workspace/projects`, `GET /api/workspace/binding` and `POST /api/workspace/binding/verify` (returning `409` on project/revision/binding mismatch and `403` on missing write scope) and optional `?projectId=` on `GET /api/workspace/diagnostics`. Add single concrete `remediation` guidance to `connection_check()` in `integrations/skill-catalog/diagnostics.py` (keeping all existing keys/statuses and the 12-tool surface untouched). Zero `tools/list` drift (392 tools in 52 groups at 0.1.75). Added `console/tests/project-binding.test.ts` and updated `integrations/skill-catalog/test_diagnostics.py`.

### Correct content types in the built server (23 December 2026)

- The server bundle did not recognize bare extensions such as `html` or `txt`. Console pages answered 404 to clients that accept only `text/html`, and plain error responses were sent as `application/octet-stream`. Both now match the unbundled server.

### Real HTTP 404 responses for `/mcp/*`, missing files and non-HTML SPA routes (23 December 2026)

- Return HTTP `404` (`Cache-Control: no-store`) for unknown `/mcp/*` subpaths, missing static assets under `/assets`, missing extension-bearing paths outside `/assets` and non-HTML requests reaching the SPA fallback via the exported `serveConsoleClient()` helper in `console/server.ts` (preserving `Vary: Accept` and extensionless HTML deep-link routing plus `previousAssets` fallback when auto-update is enabled). Updated `console/README.md` and added `console/tests/console-serving-404.test.ts`.

### Conventional Commits release notes (`/api/git/release-notes`) and SPDX license audit (`/api/code/licenses`) (23 December 2026)

- Add `GitService.releaseNotes({ since, maxCommits })` in `console/agent-env-mcp-server/src/git/service.ts` (read-only, R287/R367 safe Git flags, strict ref validation, auto-detects latest tag) classifying Conventional Commits into `Breaking Changes`, `Features`, `Bug Fixes`, `Performance`, `Security`, `Documentation` and `Other` and generating Keep-a-Changelog Markdown, exposed via authenticated `GET /api/git/release-notes`. Add `console/agent-env-mcp-server/src/lib/license-audit.ts` (zero subprocesses, zero deps) classifying project and SBOM dependency licenses into `permissive`, `weak_copyleft`, `strong_copyleft` and `unknown` buckets at authenticated `GET /api/code/licenses?path=.`. Zero `tools/list` drift (392 tools in 52 groups at 0.1.75). Added `console/tests/release-notes-and-licenses.test.ts`.

### Live FX (`fx:`), weather (`weather:`) and GitHub raw file (`gh-raw:`) connectors (23 December 2026)

- Add `console/agent-env-mcp-server/src/lib/reference-connectors.ts` (zero deps, SSRF-guarded `fetchGuarded`): `fx:<FROM>/<TO>` or `fx:<AMOUNT>/<FROM>/<TO>` (Frankfurter ECB FX rates), `weather:<city|lat,lon>` (Open-Meteo geocoding + 3-day forecast + WMO condition labels) and `gh-raw:<owner>/<repo>/<ref>/<path>` (keyless public GitHub raw file fetch with traversal blocking and 60,000-char cap). Dispatched through `research-feeds.ts` so both `web_fetch` (with `_untrustedContent`) and `GET /api/web/intel?target=...` support them with zero `tools/list` drift (392 tools in 52 groups at 0.1.75). Added `console/tests/reference-connectors.test.ts`.

### RDAP domain/IP registration (`rdap:`) and CSV/YAML/CIDR utilities in `/api/utils/run` (23 December 2026)

- Extend `console/agent-env-mcp-server/src/lib/net-inspect.ts` with `rdap:<domain|ip>` (SSRF-guarded `fetchGuarded` against `rdap.org`, refusing private/reserved IPs via `isPrivateOrReservedIp`, returning registrar, nameservers, events, DNSSEC status and IP range details) across both `web_fetch` (with `_untrustedContent`) and `GET /api/net/inspect`. Extend `console/agent-env-mcp-server/src/lib/dev-toolkit.ts` (`GET /api/utils/ops`, `POST /api/utils/run`) with 4 new deterministic operations (16 total): `csv_to_json`, `json_to_csv`, `yaml_to_json` and `ip_cidr` (IPv4 subnet calculator with `containsIp` check). Zero `tools/list` drift (392 tools in 52 groups at 0.1.75). Added `console/tests/rdap-and-data-utils.test.ts`.

### MCP Apps view bridge: tool visibility, hostCapabilities and navigation-bound downloads (R480)

- Enforce MCP Apps tool visibility in both directions. `console/agent-env-mcp-server/src/mcp-apps/readonly-guard.ts` adds `appVisibilityRefusal` (`APP_TOOL_NOT_VISIBLE`): an app-marked `tools/call` for a tool whose `_meta.ui.visibility` lacks `"app"` (explicit `["model"]`, `[]`, malformed or unlisted) is refused in `runtime.ts` before policy, approval, audit or the handler. Add `console/agent-env-mcp-server/src/mcp-apps/view-bridge.ts`, a host-side `McpAppsViewBridge`: `callTool` and JSON-RPC `tools/call` refuse model-only and unlisted tools with `VIEW_TOOL_NOT_VISIBLE` (JSON-RPC `-32602`, no argument echo); `requestHost` refuses `ui/download-file`, `ui/open-link` and `ui/set-view-state` with `HOST_CAPABILITY_MISSING` unless `hostCapabilities` advertised `downloadFile`, `openLinks` or `viewState`; `ui/download-file` approval is bound to the view generation, so `navigateView` aborts a pending prompt and expires earlier grants (`DOWNLOAD_CONSENT_EXPIRED`), and each grant is single-use. Tests in `console/tests/mcp-apps.test.ts` cover the model-only view call, missing host capability and download approval after navigation; 392 tools in 52 groups and version 0.1.75 stay unchanged. Proof: `console/docs/proof/r480-mcp-apps-bridge.md`.

### Markdown link validator (`/api/code/links`) and module import graph analyzer (`/api/code/deps-graph`) (23 December 2026)

- Add `console/agent-env-mcp-server/src/lib/workspace-links.ts` (read-only, zero subprocesses, zero network) validating relative Markdown links and `#heading` anchors across up to 300 `.md`/`.mdx` files while skipping fenced code blocks, line references (`#L10`) and external protocols, flagging `missing_file`, `missing_anchor` and `escapes_workspace`. Add `console/agent-env-mcp-server/src/lib/import-graph.ts` building local relative import graphs across up to 500 JS/TS/Python files to surface `topHubs`, `topFanOut`, candidate `orphanFiles` and canonical `cycles` via bounded DFS. Exposed via authenticated `GET /api/code/links?path=.` and `GET /api/code/deps-graph?path=.` with `resolveWorkspaceTarget` path-jail protection and zero `tools/list` drift (392 tools in 52 groups at 0.1.75). Added `console/tests/links-and-import-graph.test.ts`.

### Hacker News (`hn:`), Stack Overflow (`so:`) and Wayback Machine (`wayback:`) connectors (23 December 2026)

- Add `console/agent-env-mcp-server/src/lib/tech-connectors.ts` (zero deps, SSRF-guarded `fetchGuarded`, automatic bounded `gunzipSync` decompression for gzipped APIs like Stack Exchange): `hn:top|new|ask|show|search/<q>|item/<id>` (HN Algolia API including nested comments), `so:<query>` (Stack Overflow API v2.3 with HTML entity decoding) and `wayback:<url>` (Internet Archive closest snapshot lookup). Dispatched through `research-feeds.ts` so both `web_fetch` (with `_untrustedContent`) and `GET /api/web/intel?target=...` support them with zero `tools/list` drift (392 tools in 52 groups at 0.1.75). Added `console/tests/tech-connectors.test.ts`.

### Deterministic developer toolkit API (`/api/utils/ops`, `/api/utils/run`) (23 December 2026)

- Add `console/agent-env-mcp-server/src/lib/dev-toolkit.ts` (pure Node `node:crypto`, zero deps, zero subprocesses, zero `eval`) exposing 12 deterministic operations via authenticated `GET /api/utils/ops` and `POST /api/utils/run`: `hash` (SHA/MD5 + optional HMAC without echoing keys), `uuid`, `jwt_decode` (Base64URL header/payload decoding without echoing raw tokens/signatures), `cron_explain` (5-field UTC next-runs), `regex_test`, `base64_encode`/`base64_decode`, `url_encode`/`url_decode`, `json_query` (safe path traversal + `sort_keys`/`minify`), `text_diff` (bounded LCS unified diff) and `semver_compare`. Zero `tools/list` drift (392 tools in 52 groups at 0.1.75). Added `console/tests/dev-toolkit.test.ts`.
### Product site: add package audit, config validation, status, doctor and bundled playbooks (R479 follow-up 2)

- Extend the lazy six-language `#new-features` section with four cards backed by `scripts/new-features-data.mjs` → `src/new-features.generated.json`: `pkg:` registry lookup and `/api/code/dep-audit` (5 ecosystems, 1 MiB registry cap, 6 s timeout, audit limit 20 / max 25, 5 concurrent lookups, statuses `up_to_date`, `patch_behind`, `minor_behind`, `major_behind`, `unverified`); `/api/code/config-validate` (13 rules, 250 files, 512 KiB per file, depth 8, 200 findings, JSONC for tsconfig/jsconfig/.vscode, no subprocess) and JSONL/NDJSON/SVG conversion in `doc_to_markdown` (200 records, 12 table keys, 200 SVG text nodes); `status:` with 12 Statuspage aliases plus `/api/code/doctor` (12 aliases, 1 MiB cap, 6 s timeout, 25 components, 15 incidents, 0–100 score, A–F grades, penalties 40/20/15 and −10 for missing tests or CI, 15 recommendations, 10 top findings); and `skill_read` bundled playbooks (6 playbooks, `playbook-<id>`, `skill://mcp-aio/playbook-<id>/SKILL.md`, source `builtin`, saved skills still win, `file` returns an error for built-in skills). Adds 6 stat tiles (27 in total), six source links (27 in total) and updates the intro in all six languages; Polish stays ASCII with `\uXXXX`. No server code, tool, threshold, test, version or budget changed: 392 tools in 52 groups, 0.1.75. Proof: `console/docs/proof/r479-site-new-features.md`.

### Live cloud status checker (`status:`) and unified workspace doctor (`/api/code/doctor`) (23 December 2026)

- Add `console/agent-env-mcp-server/src/lib/status-check.ts` with SSRF-guarded (`fetchGuarded`) Atlassian Statuspage v2 lookups for 12 built-in aliases (`github`, `cloudflare`, `openai`, `anthropic`, `vercel`, `npm`, `discord`, `linear`, `supabase`, `datadog`, `netlify`, `sentry`) plus custom `https://` Statuspage URLs, dispatched via `research-feeds.ts` (`web_fetch` `status:` and `GET /api/web/intel?target=status:...`). Add `console/agent-env-mcp-server/src/lib/workspace-doctor.ts` aggregating project metrics, SBOM summary, env-key drift audit, config/CI validation, diagnostic toolchain detection and Compose discovery into a single 0–100 scored readiness report with actionable recommendations at authenticated `GET /api/code/doctor?path=.`. Zero `tools/list` drift (392 tools in 52 groups at 0.1.75). Added `console/tests/status-and-doctor.test.ts`.

### Workspace config/CI security validator and JSONL/SVG document conversion (23 December 2026)

- Add `console/agent-env-mcp-server/src/lib/config-validate.ts` (read-only, zero subprocesses, zero deps) validating JSON (comment-aware for `tsconfig*.json` and `.vscode/*.json`), `package.json` hygiene (`*` wildcards, plain HTTP URLs, lifecycle scripts), `Dockerfile` security (unpinned `FROM`, `curl|wget | sh`, remote `ADD`, hardcoded secret `ENV`/`ARG`, missing `USER`) and GitHub Actions workflows (unpinned `@main`/`@master` actions, `permissions: write-all`, `pull_request_target` checkout risks, `github.event.*` script injection in `run:` blocks). Exposed via authenticated `GET /api/code/config-validate?path=.`. Extend `convertDocument()` (`console/agent-env-mcp-server/src/lib/document-convert.ts`) with `.jsonl`/`.ndjson` (Markdown tables for flat homogeneous objects) and `.svg` (`<title>`, `<desc>`, dimensions/`viewBox`, `<text>`/`<tspan>`). Zero `tools/list` drift (392 tools in 52 groups at 0.1.75). Added `console/tests/config-validate-and-docs.test.ts`.

### Live package registry lookup (`pkg:`) and workspace dependency audit (`/api/code/dep-audit`) (23 December 2026)

- Add `console/agent-env-mcp-server/src/lib/dep-audit.ts` with zero-dependency, SSRF-guarded (`fetchGuarded`) live registry lookups for `pkg:npm/<pkg>` (including scoped packages), `pkg:pypi/<pkg>`, `pkg:crates/<pkg>`, `pkg:go/<module>` (with uppercase `!x` proxy escaping) and `pkg:docker/<image>` (Docker Hub `library/` normalization and recent tags). Add `auditWorkspaceDependencies()` checking up to 25 deduplicated runtime dependencies from `generateProjectSbom()` with bounded concurrency (5) and semver lag classification (`up_to_date`, `patch_behind`, `minor_behind`, `major_behind`, `unverified`). Dispatched via `research-feeds.ts` (`web_fetch` `pkg:` and `GET /api/web/intel?target=pkg:...`) and exposed via authenticated `GET /api/code/dep-audit?path=.&limit=20` with zero `tools/list` drift (392 tools in 52 groups at 0.1.75). Added `console/tests/dep-audit.test.ts`.

### Product site: finish the December changes section with diagnostics, documents, feeds, containers and repository skills (R479)

- Extend the lazy six-language `#new-features` section with five cards backed by `scripts/new-features-data.mjs` → `src/new-features.generated.json`: the multi-language compiler/linter diagnostics runner (`tsc`, `ruff`, `pyright`, `go`, `cargo`; 30 s timeout, 2 MiB buffer, 200-item cap, `GET /api/code/diagnostics?path=.&tool=auto` with scope `traces:read` and `diagnosticsTools` in `test_detect`); ODT/ODS/ODP/EPUB/EML/ICS conversion in `convertDocument`/`doc_to_markdown` and document-aware `rag_index_workspace` indexing of pdf, docx, xlsx, pptx, odt, ods, odp, epub, eml and ics (4 MiB per document, 120,000 Markdown chars, 50 EPUB chapters, 500 table rows); `web_fetch` research modes `rss:`/`feed:`, `sitemap:`, `arxiv:`, `wiki:` and `cve:`/`osv:` with `/api/web/intel` and per-mode byte caps; read-only Docker/Compose inspection (`hostContainers` and `composeFiles` in `app_list`, 100 containers, four Compose files up to 256 KiB, environment keys only, `GET /api/apps/containers`); and Skills import from any public Git repository (`skill_browse`/`skill_import` `repo`, `ref`, `path`, `all`, `overwrite`; `skill_read` `file`; 200 files and 16 MiB per skill, 256 KiB per `SKILL.md`, whole folder with binaries, `unchanged`/`extraFiles`/`skippedFiles`, poisoning warnings and gate candidates). Adds 5 stat tiles (21 in total), six source links (21 in total) and updates the intro in all six languages; Polish stays ASCII with `\uXXXX`. No server code, tool, threshold, test, version or budget changed: 392 tools in 52 groups, 0.1.75. Proof: `console/docs/proof/r479-site-new-features.md`.

### Read-only Git repository insights and `/api/git/insights` (23 December 2026)

- Add `GitService.insights({ maxCommits })` in `console/agent-env-mcp-server/src/git/service.ts` inheriting all R287/R367 safe Git flags/env (read-only, capped): parses `worktree list --porcelain` (up to 50 worktrees), `stash list` (total count + up to 20 entries), recent tags sorted by creator date (up to 20), top file churn hotspots (up to 15) and top contributors (up to 15) across up to 300 commits. Exposed via authenticated `GET /api/git/insights?commits=100` with zero `tools/list` drift (392 tools in 52 groups at 0.1.75). Added `console/tests/git-insights.test.ts`.

### Secret-safe env-key drift audit and codebase metrics endpoints (23 December 2026)

- Add `console/agent-env-mcp-server/src/lib/env-audit.ts` (zero subprocesses, zero deps) comparing environment key names across `.env.example`/`.env.sample`/`.env.template`, `.env`, Compose files and source references (JS/TS/Python/Go/Rust) while discarding all values immediately after `=` so secrets can never leak. Add `console/agent-env-mcp-server/src/lib/project-metrics.ts` computing per-language file/line counts, largest files, `TODO`/`FIXME`/`HACK` marker counts and project signals (`hasGit`, `hasDocker`, `hasCi`, `hasTests`, `hasEnvExample`). Exposed via authenticated `GET /api/code/env-audit?path=.` and `GET /api/code/metrics?path=.` with `resolveWorkspaceTarget` path-jail protection and zero `tools/list` drift (392 tools in 52 groups at 0.1.75). Added `console/tests/env-audit-and-metrics.test.ts`.

### HTTP security headers, `.well-known` discovery and Google Chat / PagerDuty / ntfy webhooks (23 December 2026)

- Extend `console/agent-env-mcp-server/src/lib/net-inspect.ts` with two zero-dependency, SSRF-guarded (`fetchGuarded`) inspection modes dispatched through both `web_fetch` (inheriting `_untrustedContent`) and `GET /api/net/inspect?target=...`: `headers:<url>` (grades 7 core security headers `A+`–`F` with 0–100 score) and `wellknown:<host|url>` (parallel discovery of `/robots.txt`, `/.well-known/security.txt`, and `/.well-known/openid-configuration` / `oauth-authorization-server`). Extend `WebhookService` `formatWebhookBodyForUrl()` in `console/agent-env-mcp-server/src/store/webhooks.ts` with deterministic payloads for Google Chat (`chat.googleapis.com/.../messages`), PagerDuty Events v2 (`events.pagerduty.com/v2/enqueue?routing_key=...`) and `ntfy.sh/<topic>`. Zero `tools/list` drift (392 tools in 52 groups at 0.1.75). Added `console/tests/headers-wellknown-webhooks.test.ts`.

### SEP-3609 Host and Origin hardening (R479 / 23 December 2026)

- Harden the shared `Host`/`Origin` guard in `console/server.ts` without adding any tool, group, profile or changing counts (392 tools in 52 groups, 88 suites, 20 hosts, 7 profiles at 0.1.75). A `Host` that is the IP literal of the address the request arrived on (`req.socket.localAddress`, IPv4-mapped `::ffff:a.b.c.d` folded to IPv4, IPv6 normalised) is now accepted next to the existing allowlist of loopback, configured public origins, `AGENT_ENV_MCP_ALLOWED_ORIGINS` and `AGENT_ENV_HTTP_ALLOWED_HOSTS`; the local browser origin is only derived when `Host` is loopback. `Origin` is now checked as one serialized origin: comma-joined, whitespace-padded, pathed, query, credentialed or non-HTTP(S) values get `403 ORIGIN_NOT_ALLOWED` instead of being normalised. Existing refusals stay unchanged: `421 HOST_REQUIRED`/`421 HOST_NOT_ALLOWED` before Origin and auth, `415 UNSUPPORTED_MEDIA_TYPE` for a JSON POST with another or no `Content-Type`, and the same guard on `/mcp`, the console API (`requireScope`) and `/api/events`. `requestBaseUrl` uses the same widened allowlist. Tests in existing `console/tests/transport-conformance.test.ts` section 1b; docs `console/docs/transport-conformance.md`, `console/docs/operator-runbook.md`; proof `console/docs/proof/r479-host-origin-sep3609.md`.

### Expanded secret scanner rules and multi-ecosystem `/api/code/sbom` generator (23 December 2026)

- Add `EXTENDED_SECRET_RULES` (8 new high-confidence rules) and `ALL_SECRET_RULES` (17 combined rules) in `console/agent-env-mcp-server/src/lib/secret-scan.ts` while preserving the 9 R464-pinned entries in `SECRET_RULES` (and updating `SECRET_GIT_GREP_REGEX` plus `verification.ts` callers): GitLab PAT (`glpat-`), Stripe live keys (`sk_live_`/`rk_live_`), SendGrid API keys (`SG.`), npm tokens (`npm_`), PyPI API tokens (`pypi-AgEIcHlwaS5vcmc`), Hugging Face tokens (`hf_`), Discord webhook URLs and Redis/AMQP URIs with embedded passwords. Add `console/agent-env-mcp-server/src/lib/project-sbom.ts` (zero subprocesses, zero new deps) generating normalized `mcp-aio-sbom-v1` dependency inventories across `package.json` (+ `package-lock.json` license lookup), `pyproject.toml`, `requirements.txt`, `go.mod` and `Cargo.toml`, exposed via authenticated `GET /api/code/sbom?path=.` with `resolveWorkspaceTarget` path-jail protection and zero `tools/list` drift (392 tools in 52 groups at 0.1.75). Added `console/tests/sbom-and-secret-rules.test.ts`.

### SSRF-safe DNS and TLS certificate inspection (`dns:` / `tls:`) and `/api/net/inspect` (23 December 2026)

- Add `console/agent-env-mcp-server/src/lib/net-inspect.ts` with zero-dependency public DNS lookups (`A`, `AAAA`, `CNAME`, `MX`, `TXT`, `NS`, filtering private/reserved IPs via `isPrivateOrReservedIp`) and pinned-IP TLS certificate inspection (refusing any hostname resolving to a private/reserved IP before opening a socket, returning `authorized`, `protocol`, `cipher`, `subject`, `issuer`, `daysRemaining`, `expired`, `subjectAltNames` and `fingerprint256`). Rejects raw IPs and `.local`/`.internal`/`.localhost`/`.lan`/`.home.arpa` suffixes. Exposed via `web_fetch` (`dns:`, `tls:` inheriting `_untrustedContent`) and authenticated `GET /api/net/inspect?target=...` with zero `tools/list` drift (392 tools in 52 groups at 0.1.75). Added `console/tests/net-inspect.test.ts`.

### Live GraphQL introspection and OpenAPI spec discovery (`graphql:` / `openapi:`) (23 December 2026)

- Add `console/agent-env-mcp-server/src/lib/api-schema-inspect.ts` with zero-dependency, SSRF-guarded (`fetchGuarded`) live GraphQL introspection (`POST` standard `__schema` query returning formatted query/mutation/subscription fields and non-internal custom types, capped at 100 entries) and OpenAPI/Swagger spec discovery (OpenAPI 3.x / Swagger 2.0 JSON plus lightweight YAML fallback, capped at 150 operations). Dispatched through `research-feeds.ts` so both `web_fetch` (inheriting `_untrustedContent` markers and HMAC provenance) and `GET /api/web/intel?target=...` support `graphql:` and `openapi:` with zero `tools/list` drift (392 tools in 52 groups at 0.1.75). Added `console/tests/api-schema-inspect.test.ts`.

### Product site: December server changes section (R479)

- Add a lazy six-language `#new-features` section after `#memory-search` with real data from `scripts/new-features-data.mjs` → `src/new-features.generated.json`: the optional SQLite FTS5 RAG sidecar (`${ragIndexFile}.fts.sqlite`, `unicode61 remove_diacritics 2`, signature rebuild, JSON fallback) and `AGENT_ENV_RAG_MAX_CHUNKS` (100–100,000) / `AGENT_ENV_RAG_MAX_BYTES` (1–256 MiB); OSV.dev advisories in `package_verify` (2 MiB cap, 3 s timeout, up to 10 advisories, `advisoryStatus`, `AGENT_ENV_PACKAGE_VERIFY_OSV=0`); extra workspace roots via `AGENT_ENV_EXTRA_ROOTS` / `AGENT_ENV_ALLOWED_WORKSPACES` and `roots/list` across the 16 tools that resolve through `workspace-roots.ts`, with sandbox confined to `sandboxDir` and `env_overview` reporting `roots.extraWorkspaceRoots`; `approval.expired` metadata fields and Slack/Discord/Telegram/Teams webhook formatting; the published skill tree in `resources/list` (R478); `evaluations/v1` (60 tasks, 6 denial probes, claude/codex gate); the console `/api/workspace/diagnostics` check with eight states and a 40-hex revision compare; the `web_fetch` modes `search:` (5 providers, DuckDuckGo keyless fallback), `docs:` (npm/PyPI/crates/URL, 5 MiB cap, 10-minute cache, unpkg README fallback) and `mcp-registry:` (8/20 limit, suggested `mcp_bridge_add` arguments, no auto-install), the 11-language symbol skeleton, and console endpoints `/api/web/search`, `/api/docs/lookup`, `/api/mcp-bridge/discover`; read-only external databases in `db_list`/`db_schema`/`db_query` (`ws:`, `pg:`, `mysql:`, `redis:`, 19 Redis read-only commands, `AGENT_ENV_DB_PROFILES` and `db_*_*` secrets, `db_execute` refuses them); image metadata for PNG/JPEG/GIF/BMP/WebP/TIFF and optional local Tesseract OCR (`AGENT_ENV_TESSERACT_BIN`, `shell: false`, 15 s) in `doc_to_markdown`; GitHub/GitLab lookups through `web_fetch` (`gh:`, `github:`, `gitlab:`) and `/api/git/forge`. The nav item, generated stats (16 tiles), 11 cards, CSS demo with reduced motion, six copy modules (PL escape-only), 15 source links, build chain and `verify:generated` entry are added. No server code, tool, threshold, test, version or budget changed: 392 tools in 52 groups, 0.1.75. Proof: `console/docs/proof/r479-site-new-features.md`.

### Read-only Docker/Compose inspector and diagnostic tool detection in `test_detect` (23 December 2026)

- Add `console/agent-env-mcp-server/src/lib/container-inspect.ts` providing read-only host container enumeration (`docker ps -a --no-trunc --format '{{json .}}'`, `shell: false`, capped at 100 containers, graceful fallback when Docker is unavailable) and root Compose file discovery (`docker-compose.yml`, `docker-compose.yaml`, `compose.yml`, `compose.yaml`) that strictly strips environment variable values and exposes key names only. Wire into `AppsManager.list()` (`app_list` adds `hostContainers` and `composeFiles`) and expose authenticated `GET /api/apps/containers`. Export `detectDiagnosticTools()` from `console/agent-env-mcp-server/src/lib/code-diagnostics.ts` (zero subprocesses) and surface `diagnosticsTools` in `test_detect` responses with zero `tools/list` drift (392 tools in 52 groups at 0.1.75). Added `console/tests/container-inspect-and-detect.test.ts`.

### Research, feed and security intelligence schemes in `web_fetch` and `/api/web/intel` (23 December 2026)

- Add `console/agent-env-mcp-server/src/lib/research-feeds.ts` with zero-dependency, SSRF-guarded (`fetchGuarded`) adapters for `rss:`/`feed:` (RSS 2.0 and Atom with CDATA/entity decoding, up to 25 items), `sitemap:` (`urlset` and `sitemapindex`, up to 100 entries), `arxiv:` (ID lookup or search query returning paper metadata and PDF links), `wiki:` (English or `<lang>/<title>` Wikipedia REST summary API) and `cve:`/`osv:` (OSV.dev `/v1/vulns/<id>` advisory details). Exposed via `web_fetch` (inheriting `_untrustedContent` markers and HMAC provenance) and authenticated `GET /api/web/intel?target=...` with zero `tools/list` drift (392 tools in 52 groups at 0.1.75). Added `console/tests/research-feeds.test.ts`.

### Extended document formats (`ODT`/`ODS`/`ODP`/`EPUB`/`EML`/`ICS`) and document-aware `rag_index_workspace` (23 December 2026)

- Extend `convertDocument()` (`console/agent-env-mcp-server/src/lib/document-convert.ts`) with pure-Node converters for OpenDocument (`.odt`, `.ods`, `.odp`), `.epub` (container/OPF spine traversal), `.eml` (RFC 5322 headers, `multipart/*`, `quoted-printable`, `base64`, HTML fallback) and `.ics` (RFC 5545 folded-line `VEVENT`/`VTODO` parsing). Extend `RagStore.indexWorkspace()` (`console/agent-env-mcp-server/src/store/rag.ts`) to automatically convert and index `.pdf`, `.docx`, `.xlsx`, `.pptx`, `.odt`, `.ods`, `.odp`, `.epub`, `.eml` and `.ics` files (up to 4 MiB each, capped at 120,000 Markdown chars) with zero `tools/list` drift (392 tools in 52 groups at 0.1.75). Added `console/tests/extended-docs-and-rag.test.ts`.

### Multi-language compiler/linter diagnostics runner and `/api/code/diagnostics` (23 December 2026)

- Add `console/agent-env-mcp-server/src/lib/code-diagnostics.ts` with read-only auto-detection and deterministic parsers (`shell: false`, 30 s timeout, 200-item cap) for TypeScript (`tsc --noEmit`), Python (`ruff`, `pyright`), Go (`go vet`) and Rust (`cargo check --message-format=json`), exposed via authenticated `GET /api/code/diagnostics?path=.&tool=auto` with `resolveWorkspaceTarget` path-jail protection and zero `tools/list` drift (392 tools in 52 groups at 0.1.75). Added `console/tests/code-diagnostics.test.ts`.

### GitHub/GitLab Forge API (`gh:` / `gitlab:`) and Telegram/Teams webhook formatting (23 December 2026)

- Add `console/agent-env-mcp-server/src/lib/forge-api.ts` for read-only, SSRF-guarded GitHub (`issues`, `pulls`, `runs`, `releases`, plus issue/PR details) and GitLab (`issues`, `mrs`, `pipelines`, `releases`) lookups — keyless for public repositories or authenticated via `GITHUB_TOKEN`/`github_token` and `GITLAB_TOKEN`/`gitlab_token`. Exposed via `web_fetch` (`gh:`, `github:`, `gitlab:` schemes inheriting `_untrustedContent` markers and HMAC provenance) and `GET /api/git/forge?spec=...` with zero `tools/list` drift (392 tools in 52 groups at 0.1.75). Extend `WebhookService` `formatWebhookBodyForUrl()` with deterministic Telegram Bot API (`api.telegram.org/bot.../sendMessage?chat_id=...`) and Microsoft Teams (`*.webhook.office.com` / `*.logic.azure.com` MessageCard) payloads. Added `console/tests/forge-and-chat-webhooks.test.ts`.

### Image metadata inspection and optional local Tesseract OCR in `doc_to_markdown` (23 December 2026)

- Add `console/agent-env-mcp-server/src/lib/image-ocr.ts` with zero-dependency binary header inspection for PNG, JPEG, GIF, BMP and WebP images (plus TIFF format detection) and optional local `tesseract` OCR (`shell: false`, 15 s timeout, configurable via `AGENT_ENV_TESSERACT_BIN`). Wired into `doc_to_markdown` without changing `tools/list` (392 tools in 52 groups at 0.1.75); missing `tesseract` degrades gracefully to metadata + warning instead of failing. Added `console/tests/doc-image-ocr.test.ts`.

### External read-only databases (PostgreSQL, MySQL, native Redis RESP) and workspace SQLite in `db_*` (23 December 2026)

- Add `console/agent-env-mcp-server/src/lib/external-db.ts` supporting zero-dependency read-only access inside the existing `db_list`, `db_schema` and `db_query` tools without changing `tools/list` (392 tools in 52 groups at 0.1.75): `ws:<relative-path>` (workspace SQLite opened strictly read-only via `DatabaseSync({ readOnly: true })` and `resolveWorkspaceTarget`), `redis:<profile>` (native Node RESP client over `node:net`/`node:tls` restricted to read-only commands), `pg:<profile>` (`psql`, `shell: false`, `PGPASSWORD`, `SET default_transaction_read_only = on`) and `mysql:<profile>` (`mysql`, `shell: false`, `MYSQL_PWD`, `SET SESSION TRANSACTION READ ONLY`). Profiles are loaded from `AGENT_ENV_DB_PROFILES` or SecretStore (`db_pg_*`, `db_mysql_*`, `db_redis_*`) and listed under `externalProfiles` in `db_list` without leaking credentials; `db_execute` refuses all external/workspace prefixes. Added `console/tests/external-db.test.ts`.

### All-in-One Power Pack: web search, live docs lookup, MCP Registry discovery and 11-language symbol skeleton (23 December 2026)

- Add a live-verified fallback in `lookupLibraryDocs()` (`console/agent-env-mcp-server/src/lib/docs-lookup.ts`): raise the document response cap from 3 MiB to 5 MiB and fall back to `/<pkg>/latest` + `homepage/llms.txt` + `unpkg.com/<pkg>@<version>/README.md` when a popular npm packument (such as `zod`) exceeds the cap.

- Add three SSRF-guarded, keyless-capable modules with zero new npm dependencies and zero `tools/list` schema drift (392 tools in 52 groups at 0.1.75): `console/agent-env-mcp-server/src/lib/web-search.ts` (SearXNG, Brave, Tavily, Exa and DuckDuckGo HTML fallback), `console/agent-env-mcp-server/src/lib/docs-lookup.ts` (npm/PyPI/crates.io README & metadata plus `/llms.txt` URL resolution with Markdown section filtering and 10-minute cache) and `console/agent-env-mcp-server/src/lib/registry-discover.ts` (read-only official MCP Registry `/v0.1/servers` search returning suggested `mcp_bridge_add` arguments without auto-installing). Expose them both through `web_fetch` URI schemes (`search:<query>`, `docs:<spec>`, `mcp-registry:<query>` — inheriting `_untrustedContent` markers and HMAC provenance) and via authenticated console endpoints `GET /api/web/search`, `GET /api/docs/lookup` and `GET /api/mcp-bridge/discover`. Extend `AgentEfficiencyHubStore.extractSymbolSkeleton()` to extract symbols across 11 languages (TypeScript, JavaScript, Python, Go, Rust, Java, C#, Ruby, PHP, Shell and SQL). Added `console/tests/all-in-one-power-pack.test.ts`.

### SQLite FTS5 RAG sidecar, configurable chunk limits, `approval.expired` and Slack/Discord webhook formatting (23 December 2026)

- Add an optional built-in `node:sqlite` FTS5 sidecar (`${ragIndexFile}.fts.sqlite`, `unicode61 remove_diacritics 2`) in `console/agent-env-mcp-server/src/store/rag-fts.ts` integrated into `RagStore` with automatic signature-based rebuild and graceful fallback, without changing `tools/list` or tool counts (392 tools in 52 groups at 0.1.75). Add `AGENT_ENV_RAG_MAX_CHUNKS` (100–100,000) and `AGENT_ENV_RAG_MAX_BYTES` (1–256 MiB) env overrides when explicit `RagStoreOptions` caps are omitted. Add the `approval.expired` event to `EventStore`, `events-extension.ts` and `OobApprovalStore.decide()` carrying only triage metadata (`approvalId`, `tool`, `status`, `expiresAt`). Add deterministic Slack (`hooks.slack.com`) and Discord (`discord.com/api/webhooks/...`) payload formatting in `WebhookService` while keeping the standard payload unchanged for generic endpoints. Added `console/tests/rag-fts5-scale.test.ts`.

### Code-intelligence example line guard and scan report refresh (23 December 2026)

- Replace hardcoded `symbols.ts` line assertions in existing `console/tests/site-start-data.test.ts` with dynamic discovery of the real `export function registerSymbolTools(` declaration (currently line 329) and `const data = await analyzeCodeHealth(` call (currently line 643), then assert the site `CODE_INTELLIGENCE_*_OUTPUT` data and example terms point at those discovered lines; a future line shift fails the test instead of serving stale positions. The site data already carries 329/643 and the six localized copy summaries point to `symbols.ts:643`. Regenerated `console/docs/proof-security/dependency-scan.md` with `cd console && npm run security:scan`; current report is 422 files / 217,693 lines and config URL line 473, and a repeat run is byte-identical (clean tree). No tools, profiles, suites or version change (392 tools in 52 groups, 88 suites, 0.1.75). Proof `console/docs/proof/code-intelligence-line-scan-report.md`.

### OSV.dev vulnerability advisory checks in `package_verify` (23 December 2026)

- Extend `package_verify` with keyless OSV.dev CVE/GHSA advisory lookups (`POST https://api.osv.dev/v1/query` via `fetchGuarded` with SSRF pinning, 2 MiB response cap and 3 s timeout) without adding a tool, group, profile or changing `tools/list` (392 tools in 52 groups at 0.1.75). Each `PackageVerifyEntry` now reports `advisoryStatus` (`checked`, `unverified` or `disabled`) and up to 10 deterministically sorted `advisories` with `id`, `aliases`, truncated `summary`, `severity`, `fixedVersions` and `url`, appending a warning when advisories exist. Enabled by default in the MCP `package_verify` tool (`AGENT_ENV_PACKAGE_VERIFY_OSV=0` disables it) while defaulting to `false` in the low-level `verifyPackages()` library helper so callers with strict registry-only host allowlists stay compatible; OSV outages degrade gracefully to `advisoryStatus: "unverified"`. Added `console/tests/package-verify-osv.test.ts`.

### Multi-workspace extra roots across files, docs, symbols, tests and RAG (23 December 2026)

- Support configuring additional allowed workspace directories via `AGENT_ENV_EXTRA_ROOTS` (or `AGENT_ENV_ALLOWED_WORKSPACES`, comma- or path-delimiter-separated) and unify path resolution in `console/agent-env-mcp-server/src/lib/workspace-roots.ts` without changing `tools/list`, tool counts, groups, profiles or version (392 tools in 52 groups at 0.1.75). Propagate per-session `clientRoots` from `roots/list` alongside `config.extraWorkspaceRoots` into `fs_*`, `doc_to_markdown`, `archive_read`, `symbol_search`, `symbol_trace`, `code_impact`, `test_detect`, `test_run`, `test_rerun_failed` and `rag_index_workspace`, while keeping `sandbox` strictly confined to `config.sandboxDir` and rejecting traversal or paths outside allowed roots. `env_overview` now includes `roots.extraWorkspaceRoots`. Added `console/tests/multi-workspace.test.ts` covering root parsing, allowed cross-root reads/indexing, traversal/outside blocking, and `env_overview`.

### Dojo schedules survive a restart (23 December 2026)

- A scheduled Dojo task whose run was cut off by a server restart no longer stays `running` forever. The next tick records the outcome, or marks the run failed after 10 minutes when no live process tracks it, and the schedule continues.
- A due task is claimed under the store lock, so two schedulers start it once. A manual trigger of a task that is already running is refused, and an outcome is counted once.
- `catchUpMissedRuns: false` now takes effect: a run missed while the server was down waits for the next date.

### Bundled playbooks through `skill_read` (23 December 2026)

- `skill_read` also reads the bundled playbook skills, by short name (`playbook-first-run`) or exact address (`skill://mcp-aio/playbook-first-run/SKILL.md`), for clients that show only tools. A saved skill with the same short name wins. Nothing is stored.
- Add a Polish first-connection guide, `docs/agent-start-pl.md`.

### Distant cron dates and damaged trace lines (23 December 2026)

- A cron schedule whose next date is more than 14 days away, such as a monthly job, now gets a next run. Previously it got none and stopped. Out-of-range fields and dates that never occur are refused, and `7` means Sunday.
- A trace line that is valid JSON but not an event no longer breaks trace reads and summaries.

### Install skills from any public git repository (R479 / 23 December 2026)

- `skill_browse` and `skill_import` accept `repo`: `owner/repo`, `owner/repo@skill`, a GitHub, GitLab, Codeberg or skills.sh page, or any public https git URL, with optional `ref` and `path`. `skill_import` with `all: true` installs every skill in the repository. No tool, group or profile is added.
- An import now stores the whole skill folder (scripts, references, assets), not only `SKILL.md`. This also applies to the `github`, `git` and `skills.sh` sources and to the console import. Binary files are stored byte for byte. Symlinks and hidden files are not stored and are listed in `skippedFiles`. Limits: 200 files and 16 MiB per skill (`AGENT_ENV_SKILL_IMPORT_MAX_TOTAL_BYTES`), 256 KiB per `SKILL.md`.
- `skill_browse` with only `query` searches every configured skill source and returns ready `install` arguments. `skill_import` with only `name` lists the publishers to choose from and installs nothing.
- Importing the same content again writes nothing (`unchanged`). A skill that differs from the repository is replaced only with `overwrite: true`; local files the repository does not have are kept and listed in `extraFiles`.
- `skill_read` accepts `file` and returns one extra file of the skill; a binary file is returned as a data URL.
- Repositories are read with git under the SSRF guard, with the address pinned and hooks, filters, credentials and symlinks off. Nothing is executed. Poisoning-scan findings are returned as `warnings`, and imported skills stay gate candidates. Private repositories are not supported.

### Full skill tree in standard MCP resources/list (R478 / 23 December 2026)

- Expose the complete published Skills tree through standard `resources/list` without adding a tool, group, profile, version, threshold or budget change (392 tools in 52 groups, 88 suites at 0.1.75). `SkillSource.listResources` now lists every published skill root and subdirectory as `mimeType: "inode/directory"` (URIs without a trailing slash) plus every published supporting file with its media type, while `SKILL.md` keeps the frontmatter name, title and description. The tree is built only from published skill manifests, so candidate/demoted/rejected/secret skills, secret files, symlinks and unlisted files never appear; the namespace root `skill://mcp-aio` stays available through `resources/directory/read` because the SDK filters `resources/list` to the `skill://mcp-aio/` base. Generic MCP resource clients can now discover supporting files and directories with the standard list method, and `resources/read` still checks each file against the manifest digest. Tests in existing `console/tests/skills-extension.test.ts` cover skill roots, subdirectories, supporting files, SKILL.md metadata, trailing-slash rules and secret/excluded-skill exclusion (88 suites stay 88). Docs: `console/docs/skills-over-mcp.md`; proof `console/docs/proof/r478-skills-resources-list.md`.

### Read-only MCP Apps views for code health and security scan (R477 / 23 December 2026)

- Add two focused read-only MCP Apps views attached to existing read-only tools without adding a tool, group or profile and without changing descriptions, input/output schemas or the surface pin (392 tools in 52 groups, 88 suites at 0.1.75): `ui://mcp-aio/code-health` on `code_health` and `ui://mcp-aio/security-scan` on `secret_scan`, for ten `ui://` resources in total. `secret_scan` declares the global `_meta.ui.entrypoints` entry because its input schema accepts `{}`; `code_health` has no entrypoint because `action` is required. Both views render only the tool result they receive and make no follow-up tool calls. Safe fields only: the code health view shows action, changed ref, scanned counts, complexity threshold, truncation, warnings and findings (rule, kind, severity, file, line, end line, symbol, metric and server-generated hint message), never raw source lines; the security scan view shows source, target kind, path, scope, staged state, max findings, scanned counts, clean/truncated state, findings (rule, kind, severity, file, line, server-redacted match and likelyTestFixture), skipped files and warnings, never full secrets, raw text or file contents. The self-contained HTML keeps the CSP meta tag, no external origin, no download/navigation action, `prefers-reduced-motion` and opt-in view state; `_meta.ui` is still stripped for hosts without MCP Apps and with `AGENT_ENV_MCP_APPS=off`, and every attached tool keeps text plus `structuredContent`. The console `?view=mcp-apps` resource table lists all ten resources; its `mcpApps.resourcesHint` text and the product site sample cards and six-language copy now describe ten views, and the console i18n catalogs are rebuilt (7,950 keys, six languages, 0 gaps). Tests in existing `console/tests/mcp-apps.test.ts` cover the ten views, entrypoint, resource list/read, relay/CSP/view-state invariants, safe-field assertions and fallbacks (88 suites stay 88). Proof `console/docs/proof/r477-mcp-apps-code-health-security.md`.

### Skills extension directory browsing (R476 / 23 December 2026)

- Declare `directoryRead: true` for the MCP Skills extension (`io.modelcontextprotocol/skills`, SEP-2640 Final) and serve the optional `resources/directory/read` method without adding a tool, group, profile, version, threshold or budget change (392 tools in 52 groups, 88 suites at 0.1.75). `SkillSource.readDirectory` lists direct children from published manifests only: the namespace root `skill://mcp-aio`, each skill root and its subdirectories, with `mimeType: "inode/directory"` on child directories, text/media types on files, 50 children per page with an opaque `nextCursor` round-trip, and JSON-RPC `-32602` for file URIs, unknown URIs, trailing slashes and bad cursors. Excluded candidate/demoted/rejected/secret skills, secret files, symlinks and unlisted files never appear; results keep `resultType: "complete"`, `ttlMs: 60000` and `cacheScope: "private"`. The repository skill now publishes every regular file in `.agents/skills/mcp-aio/` (new real supporting reference `references/protocol-quick-reference.md`), so the skill root exposes a browsable `references` directory; `server-card`/AI Catalog `extensionsInfo` agrees with `server/discover` on `{ "directoryRead": true }`. Repository skill files are combined in the poisoning scan and `console/surface-pin.json` is refreshed. Tests in `console/tests/skills-extension.test.ts` and `console/tests/agent-skill.test.ts` cover capability, namespace/skill/subdirectory listings, repo supporting file, 50-child pagination, invalid cases and secret exclusion; the pinned official conformance 0.2.0 `sep-2640-skills-directory` scenario passes 7/7 checks against the real server. Proof `console/docs/proof/r476-skills-directory.md`.

### Request door limits on the remote transport and auth endpoints (R475 / 23 December 2026)

- Harden the HTTP door without a tool, group, profile, version, publish, tag, threshold or budget change (the surface stays 392 tools in 52 groups and 88 suites at 0.1.75). One module, `console/agent-env-mcp-server/src/lib/request-limits.ts`, holds every default and `AGENT_ENV_HTTP_*` override: JSON/MCP/upload/feedback/default body 1 MiB, form body 64 KiB, `/token`, `/oauth/*` and `/api/auth/*` 64 KiB, header count 100, header bytes 16 KiB, whole-request timeout 30 s, slow-body timeout 5 s, cursor length 512 and session-id length 128. `GET /api/health` returns the same values under `limits` (with the per-path table), and `console/docs/transport-conformance.md` documents them. A declared `Content-Length` over the path cap is refused with short `413` JSON (`REQUEST_BODY_TOO_LARGE`, `limitBytes`, `declaredBytes`) and `Connection: close` before reading any body byte; streaming (chunked or compressed) bodies stop at the cap without buffering the rest; non-JSON/form bodies are drained only up to the cap and get `415 UNSUPPORTED_MEDIA_TYPE`. Header count over the cap gets JSON `431 TOO_MANY_HEADERS`; header bytes over the cap gets JSON `431 HEADERS_TOO_LARGE` from the HTTP server `clientError` path; slow bodies get `408 SLOW_BODY_TIMEOUT` and the overall deadline gets `408 REQUEST_TIMEOUT`. Broken JSON, wrong content type, bad Origin, missing legacy Accept, oversized cursor/session id and malformed HTTP framing each get one short JSON code with no stack trace or internal detail (`INVALID_JSON`, `UNSUPPORTED_MEDIA_TYPE`, `ORIGIN_NOT_ALLOWED`, `NOT_ACCEPTABLE`, `CURSOR_TOO_LARGE`, `SESSION_ID_TOO_LARGE`, `MALFORMED_HTTP_REQUEST`). Correct clients keep their paths, success codes, OAuth flow, `GET /mcp = 405` and `GET /api/health = 200`; `console/tests/transport-conformance.test.ts` section 18 and proof `console/docs/proof/r475-request-limits.md` cover a real 10 MiB body, both lying-`Content-Length` directions, 200 headers, oversized headers, slow/request trickles, malformed input, path caps and a normal correct call.

### Events survive restart with an append-only log and honest gaps (R474 / 23 December 2026)

- Make the Events log append-only and restart-safe without adding a tool, group, profile or version change (the surface stays 392 tools in 52 groups and 88 suites at 0.1.75; Events stays off by default). `EventStore` now writes one JSON line per event to `$AGENT_ENV_HOME/events/events.jsonl` under the server data directory, with `events.meta.json` for the monotonic next sequence and retention totals; a normal append leaves earlier lines byte-identical and only trims/compacts when retention drops old events. `AGENT_ENV_EVENTS_ENABLED=1` gates all storage: with the flag off `init`, `record`, `list`, `getWatch` and `setWatch` write no files or directory at all and use an in-memory fallback for internal callers. Cursor and `since` reads include events written before a restart; retention is capped by both count (`AGENT_ENV_EVENTS_MAX_ENTRIES`, 500) and bytes (`AGENT_ENV_EVENTS_MAX_BYTES`, 512 KiB) plus TTL, dropping the oldest first. `events/poll` keeps its existing fields and adds `droppedEvents`, `droppedBytes`, `dropped`, `gap`, `warning`, `warnings` and `retention`, stating plainly what was dropped and what window a caller missed; `events/list` also reports `maxBytes`. A half-written trailing line, a corrupt log or metadata file, a read-only data directory and lock failures are handled without throwing: valid events stay readable, new events still append when possible, warnings go to stderr and the poll result, and a clear gap is reported; two processes share the events lock so sequence numbers stay unique and no event is lost. `sanitizeEventData` also strips `note` and `value` keys, and memory events keep the same `profile`/`key`/`action` shape with no note content. Tests extend `console/tests/events-extension.test.ts` (88 suites stay 88) for flag-off no files, append-only restart, `since`/cursor, count/byte retention and dropped reporting, truncated last line, corrupt file, read-only directory, two-process writes and a no-secret/no-note scan; existing thresholds and tests stay unchanged. Proof: `console/docs/proof/r474-events-persistence.md`.

### Shared secret redaction and safe 64 KiB text reads (R473 / 23 December 2026)

- Stop tool outputs, errors, stderr lines and our own logs from leaking credentials or half-read text, with no new tool, group, profile, version, publish or tag change (the surface stays 392 tools in 52 groups, 20 hosts and 88 suites at 0.1.75). Both `lib/redact.ts` copies are one shared default-on redactor: URL credentials keep the readable `https://user:***@host/repo` shape; `Authorization`/`Cookie`/API-key headers, query tokens, `*_TOKEN`/`*_KEY`/`*_SECRET`/`*_PASSWORD` assignments and environment values, `ghp_`/`github_pat_`/`xoxb-`/`AKIA`/`sk-`/JWT/private-key values and sensitive object fields are removed, while the fresh `token` field of `token_create`/`agent_create`/`agent_rotate_token` is still delivered. Console results pass through the shared filter in the context guard and tracing wrapper (including direct sandbox payloads), `installStderrRedaction` wraps stderr, and structured logs, process logs/summaries/argv, outcomes, traces, test-runner output/last-run files, compact artifact payloads, server audit fallback text and git config findings are filtered; root tracing, outbound messages and `okJson`/`fail` use the same patterns. New `lib/text-safety.ts` safe-slices surrogate pairs and decodes capped UTF-8 buffers without a split character; child streams use `StringDecoder` and process ring trimming/offset reads align to code points. `fs_read`, `artifact_read`, compact/head-tail previews and cap notices state the cap and real size (`maxChars`/`totalChars`/`totalBytes`/`truncated` where applicable), root `fs_read` reports real bytes plus cap and real chars, `proc_logs` reports its applied cap and real total, and spill envelopes keep `totalBytes`/`omittedBytes`/`inlineBudgetBytes`. New `console/tests/r473-secret-redaction.test.ts` covers the shared patterns, real `git_status` remote URL output, failing-process stderr/log output and full/middle/near-end reads above 64 KiB; existing tests and thresholds are unchanged. Proof: `console/docs/proof/r473-secret-redaction.md`.

### Symbol reference trace and ranked code impact hints (R472 / T174, 23 December 2026)

- Reshape the existing read-only `symbol_trace` and `code_impact` tools in the `files` group and `code-intelligence` capability so an agent can find every definition and reference of a symbol and see what a change would likely break before editing; no new tool, profile, version or site copy change, so the surface stays 392 tools in 52 groups, 20 hosts, 88 suites, 7 profiles at 0.1.75 (both tools stay out of `coding` and `gateway`). `symbol_trace` now takes a symbol, optional path, scope, language and `maxResults` 1-200 (default 100) and returns every `definition`, `reference`, `import` and `export` across TypeScript, JavaScript and Python files with file, line, column, language, symbolKind, a short source line, `confidence` and `lowConfidence`, an honest `partial` flag, counts, warnings, unsupported languages, `coverage.reads`/`cannotSee` and a plain limits note; it honours workspace/sandbox bounds, `resolveInsideReal` symlink refusal, the shared ignore list, the 512 KiB per-file cap and a 16 MiB total scan cap, handles multiline static imports and re-exports, marks low-confidence property-key hits, is cache-exempt and untrusted, and spills oversized results to an artifact. `code_impact` now takes `symbol`, `file` or neither plus optional `changedLines` and `maxResults` 1-200 (default 50); with neither it reads current unstaged and staged working-tree changes, maps changed lines to enclosing definitions or file-level targets, and returns ranked files and exported symbols as `hits` with `reason` (`direct_import`, `re_export`, `call_site` or `type_only_use`), plain `reasonText`, target and dependent symbols, up to four evidence lines, `confidence`, `lowConfidence`, `score` and `rank`. Its deterministic `r472-impact-v1` model (weights 55/50/40/30 times confidence multipliers 1/0.7/0.4, fixed tie-breakers) is part of every result, and large output over 18,000 chars spills to an artifact keeping a bounded inline preview. Both tools never write workspace files, never run builds and state clearly that dynamic imports, string-built paths, tsconfig aliases, type inference and skipped files are not seen; every hit is a hint, not certainty. Tests replace the old R449 section in `console/tests/capabilities.test.ts` (88 suites stay 88) and cover definitions/imports/exports/references, `maxResults` partial, multiline imports, call sites, re-exports, type-only use, low-confidence marks, default working-tree diff, no hits, workspace escape, symlink skip/refusal, huge-file skip and artifact spill. Docs updated in `console/docs/code-intelligence.md`, `console/docs/README.md`, `console/README.md`, `console/docs/security.md`, `console/docs/untrusted-content.md` and `console/docs/large-results.md`; regenerated capability map, tools snapshot, profile token cost, host-schema scan, context-cost model/prefix hashes, site facts/catalogues/evidence/build id, surface pin and security report. Proof: `console/docs/proof/r472-symbol-trace-code-impact.md`.

### Console health and cost view (23 December 2026)

- Add the console Health and cost view at `?view=health-cost` (53rd console route, 52nd view): one screen with the measured `tools/list` cost of all seven MCP profiles from `src/profile-token-cost.generated.json` and the latest `code_health` counts (dead code, duplication, import cycles, complexity), plus a changed-only toggle that narrows the scan to files changed since a Git ref (`changedSince`, default `HEAD~1`). The view calls `analyzeCodeHealth` directly in the server glue, so it adds no MCP tool, trace row or artifact row; endpoints are `GET /api/health-cost/profiles` and `GET /api/health-cost/code`, both `traces:read`. Add 62 keys in all six catalogs (7 950 keys each), wire the route in the console, width audit and axe scan, and keep the view at 0 axe violations in English and Polish at 1440 px and 390 px. Bring the product site in line with the console: routes 52 → 53, views 52, translation keys 7 888 → 7 950, tools 392 in 52 groups and version 0.1.75 confirmed, in all six languages, `index.html` noscript and structured data. Add one Health and cost card to the console gallery with localized desktop and narrow element screenshots in six languages, plus a WebP quality adjustment (32 → 28) that keeps every language's lazy gallery set inside the existing 1.8 MB budget. Proof `console/docs/proof/r462-site-console-sync.md`.

### Product site: trust checks section (22 December 2026)

- Add `#trust-checks` ("Check the work before you trust it") to the product site with six-language copy: the CI poisoning scan (13 / 13 attack samples caught, 0 / 20 benign flagged, 392 tool definitions and 7 skills scanned, 3 reviewed exemptions), `secret_scan` masked findings (9 rules, caps and limits), `code_health` hints (`changedSince`, `hintOnly`, caps), `http_request` OpenAPI 3.0/3.1 dry run and response validation, and shared SSRF bounds at every redirect for `http_request` and `web_fetch`. Data comes from the new `scripts/checks-data.mjs` → `src/checks.generated.json`; the section chunk is on-demand (3.3 kB gzip) and the entry stays inside the 102 400 B gzip budget (90 841 B after, 90 763 B before). Fix stale page counts by search: console translation keys 7 827 → 7 888, console routes 50 → 52 (with the 50-route audit dated 18 December 2026), noscript date and counts, two code comments. No version, threshold, test or MCP server change. Proof `console/docs/proof/r460-site-checks.md`.

### Round 43 spec readiness and host compatibility (22 December 2026)

- Prepare for the next MCP release without adding a tool, profile, version or site change: the Skills over MCP manifest keeps published `size` and `sha256` digests for every served file (including the repository skill and playbooks), a new test recomputes both from `resources/read` bytes for every skill entry and fails on any mismatch, and the agent skill description plus docs now say plainly that a matching digest proves the file is the one listed, not that its instructions are safe. Stateless readiness is now pinned by tests: a modern normal `tools/call` works with no `Mcp-Session-Id` header and with an arbitrary session header ignored, `GET /mcp` answers 405, and `/api/health` stays 200. The existing Events extension (`events/list`, `events/poll`, `events/stream`) is now opt-in behind `AGENT_ENV_EVENTS_ENABLED=1`, off by default and absent from default `server/discover`, `/server-card` and tool counts, with a new emit-only `memory.changed` event filtered by memory key namespace profile, key and action and carrying no note value; a local Events test lists and polls it. Upstream pin screening adds report-only warnings to `mcp_bridge_audit` for stdio `npx` commands missing an exact `package@x.y.z` pin or `-y/--yes`, and `package_verify` now returns repository plus a report-only warning when registry metadata publishes neither repository nor licence, with the 99-server-audit reason documented; no warning blocks or changes pin status. Research sources, raw output and limits are in `console/docs/proof/round43-spec-readiness.md`.

### Round 42 trust hardening (22 December 2026)

- Harden tool trust and SSRF without adding a tool or changing profiles, counts or version: the static poisoning scan now covers tool names, descriptions and input schemas, flags always-call directives, embedded URLs, absolute paths, homoglyph and near-duplicate tool names (tool shadowing), fails `security:scan` on any unexempted finding and keeps exact reasoned exemptions in `console/surface-scan-exemptions.json` (the three deliberate sibling pairs are visible and exempted); the deterministic `tools/list` test now proves identical bytes and correct `ttlMs`/`cacheScope` cache hints for all seven profiles and gateway across repeats and two fresh starts; the repository `mcp-aio` skill description now says who loads it and when, and `skills-extension.test.ts` checks the documented payload shape and cache hints; `http_request` and `web_fetch` keep hard SSRF bounds for metadata, private, loopback, link-local and multicast literals and DNS answers, re-check every redirect hop, refuse metadata hostnames and trailing-dot localhost, and keep R468 OpenAPI validation and dry-run preview working. Regression tests run in existing suites; proof and research sources are in `console/docs/proof/round42-trust-hardening.md`.

### Skills extension refuses symlinked extra-file directories

- Fix `buildPublishedSkills` and `createSkillsSource().read` in `console/agent-env-mcp-server/src/lib/skills-extension.ts`: extra skill files now resolve through `resolveInsideReal(record.dir, rel)` instead of lexical `join` + `inside` before `lstat`/`readFile`. Previously a promoted skill whose extra-file path went through a workspace/skills directory symlink (for example a mocked record listing `linked/extra.md` with `linked -> outside`) was published with the outside file's bytes and manifest resource; a directory symlink could also be served live. It now excludes the skill/entry with no outside read; normal extra files and resources stay byte-identical. Test added in existing `console/tests/skills-extension.test.ts` (88 suites stay 88; no tool, profile, dependency or version change). Proof `console/docs/proof/skills-extension-symlink.md`.

### Pull request secret scan refuses workspace symlinks

- Fix `PullRequestService.blockedFiles` and `gates` in `console/agent-env-mcp-server/src/git/pull-request.ts`: changed-file paths and `package.json` are resolved with `resolveInsideReal` before `stat`/`readFile` instead of `join(this.workspace, path)` or absolute path passthrough. Previously an untracked workspace symlink (for example `leak.txt -> ../outside-secret.txt`) was measured and secret-scanned by `pr_prepare` (its outside size appeared in `files[].bytes` and a matching token pattern put it in `blocked`); a symlinked `package.json` was also read. Both now skip/empty with no outside read, while normal tracked/untracked files and package gates keep the same results. Regression `testPullRequestSymlinkScan` in existing `console/tests/execution-security.test.ts` (88 suites stay 88; no tool, profile, dependency or version change). Proof `console/docs/proof/pull-request-symlink-scan.md`.

### Frozen-set verification refuses workspace symlinks

- Fix `ContinuousImprovementStore.verifyFrozenSet` in `console/agent-env-mcp-server/src/store/continuous-improvement.ts`: resolve `measurement.frozenSetPath` with `resolveInsideReal(this.workspaceDir, ...)` instead of lexical `resolve` + `relative` + segment checks. Previously a workspace symlink (for example `link.txt -> ../outside-frozen.txt`) passed containment, `readFile` followed it, and a matching supplied SHA-256 marked the experiment `frozenSetVerified: true`; a mismatching digest returned the outside file's actual SHA-256 in the mismatch error. Now symlinks/traversal return `frozenSetVerified: false` with no read and no digest leak; legitimate workspace files and the R239 sibling-prefix boundary test keep their behavior. Regression in existing `console/tests/continuous-improvement.test.ts` (88 suites stay 88; no tool, profile, dependency or version change). Proof `console/docs/proof/continuous-improvement-symlink.md`.

### Events watch refuses directory symlinks

- Fix `snapshotFile` in `console/agent-env-mcp-server/src/lib/events-extension.ts`: `file.changed` watches now resolve the requested workspace/sandbox path with `resolveInsideReal` instead of lexical `resolve` + `inside` + `lstat`. Previously a workspace directory symlink (for example `linked -> /outside/dir`) followed by `linked/secret.txt` passed the lexical containment check because `lstat` follows parent symlinks, so the watch read the outside file and returned its size and 16-hex SHA-256 prefix in a baseline. It now returns a protocol error (`file.changed path must name a regular file inside the workspace or sandbox`) with no read or digest leak; normal workspace files and `../outside.txt` refusal stay unchanged. Regression extends existing `console/tests/events-extension.test.ts` (88 suites stay 88; no tool, profile, dependency or version change). Proof `console/docs/proof/events-watch-symlink.md`.

### Memory path fingerprints refuse workspace symlinks

- Fix `console/agent-env-mcp-server/src/lib/memory-paths.ts`: `pathExists` and `fingerprintForPath` now resolve the workspace-relative path with `resolveInsideReal` instead of lexical `resolve(workspaceDir, relPath)`. Previously a memory note naming a workspace symlink (for example `leak.txt -> ../outside.txt`) made `pathRefsForValue` read the outside target and store its size and SHA-256 as an internal path fingerprint, and `analyzeMemoryPaths` treated the symlink target as an existing path. Both helpers now return false/null on a `PathError` (symlink, traversal, or outside root), while normal workspace files keep the same fingerprints and stale-path hints. Regression `testMemoryPathSymlink` in existing `console/tests/execution-security.test.ts` (88 suites stay 88; no tool, profile, dependency or version change); existing `state.test.ts` R428 coverage stays green. Proof `console/docs/proof/memory-path-symlink.md`.

### Lexical path-guard regression gate

- Add `testLexicalPathGuardGate` to existing `console/tests/execution-security.test.ts` (88 suites stay 88; no tool, profile, dependency or version change) so the recurring "lexical containment instead of `resolveInsideReal` for user paths" defect class cannot return. The gate masks TypeScript comments, strings, template literals and regex literals before matching the identifier `resolveInside`, proves both failing and accepted synthetic forms (bad call fails; string/comment/regex/`resolveInsideReal` pass; `${...}` expression still checked), walks `console/server.ts`, `console/src` and `console/agent-env-mcp-server/src`, and allows only the internal definition and the call inside `resolveInsideReal` in `console/agent-env-mcp-server/src/lib/fsx.ts`. A temporary probe file using `resolveInside` failed the gate (`__gate_probe.ts:1`) and was removed; the live tree passes with 0 uses outside the guard module. Proof `console/docs/proof/lexical-path-gate.md`.

### Workspace explorer symlink refusal (bug-hunt follow-up)

- Fix `/api/workspace/file` so it resolves the requested path with `resolveInsideReal` (realpath root plus no-symlink-component check) instead of the lexical `resolveInside`, and re-check the canonical basename for `secrets.json`/`.env` before reading. Previously a workspace symlink such as `leak.txt -> ../outside-secret.txt` passed the lexical containment check and `readTextFile` followed it, returning 200 with content outside the workspace; it now returns 403 with a PathError message and no content leak. Legitimate workspace files still return 200. Regression `testWorkspaceFileSymlink` in existing `console/tests/execution-security.test.ts` (88 suites stay 88; no tool, profile, dependency or version change). Proof `console/docs/proof/workspace-file-symlink.md`.

### Async route rejection forwarding (bug-hunt follow-up)

- Wrap every Express route and middleware handler registered via `get`, `post`, `put`, `patch`, `delete`, `all` and `use` so a rejected promise from an `async` route reaches the existing JSON error middleware via `next(error)`. Previously Express 4 ignored the returned promise: a rejected `/api/traces` store call left the request hanging until client timeout and surfaced as an unhandled rejection; no response or JSON error was sent. The wrapper leaves four-argument error middleware untouched and preserves handler arity and string form for route-table introspection. Adds no tool, profile, dependency or suite: 392 tools in 52 groups, 88 suites and version 0.1.75 unchanged. Regression `runAsyncRouteErrorTests` in existing `console/tests/token-budget.test.ts` stubs `stores.traces.read` to reject and asserts `/api/traces` returns 500 `{"error":"Wewnętrzny błąd serwera."}` with zero unhandled rejections. Proof `console/docs/proof/async-route-errors.md`.

### Bug hunt fixes (22 December 2026)

- Fix five proven defects in server, store, console-route and generated-report code without changing the tool surface, profiles or 88 suites. `ArtifactSpillStore.readLines` now caps even a single line longer than `maxChars` (previously a 5,000-char line returned 5,003 chars at `maxChars: 500`, affecting `artifact_read` and `GET /api/artifacts/:id`). `AgentEfficiencyHubStore` now uses `resolveInsideReal` for fuzzy patch, symbol skeleton, dry-run existence and grounding file checks, so workspace symlinks and absolute paths outside the workspace are rejected instead of read or written (the previous code could read or write through a symlink and read arbitrary absolute paths). `scanStagedDiffSecrets` now reads `+++ ` as a file header only outside a hunk, so an added line whose content starts with `++ ` is scanned instead of mistaken for a header. `SecretStore` now creates its master key under a lock and re-reads the key file inside the lock, so two concurrent fresh stores encrypt with the key that stays on disk instead of one write becoming unreadable. Regression tests are in existing `console/tests/large-results.test.ts`, `console/tests/efficiency-integrity.test.ts`, `console/tests/capabilities.test.ts` and `console/tests/state.test.ts`; proof `console/docs/proof/bug-hunt-2026-12-22.md`. The host-schema report generator and the clean-machine CI check hardcoded 391 tools, so after the merged upstream `memory_consolidate` tool raised the registry to 392 tools, a fresh scan and the clean-machine job could never match the live registry; the report now renders the scanned count, the clean-machine and Docker parity CI checks match 392, and the failure-recovery retry-count test matches never_retry 102. Also aligns stale 391-tool claims in docs/meta and two proof path links from the merged upstream tree (392 tools in 52 groups) so `verify:docs` passes. No version, site, threshold or budget change.

### Memory consolidation report (T179 / R454)

- Add one read-only-by-default tool `memory_consolidate` in the `memory` group (`full`, `minimal`, `orchestrator`, `research`, `ops`; excluded from `coding` to keep its 40-tool cap; 392 tools in 52 groups, 395 entries). `mode: "report"` returns counts plus near-duplicate groups (same-namespace fact Jaccard >= 0.85), active contradictions (same namespace or shared tag), stale active notes (`staleDays`, default 90), superseded chains with dangling/cycle flags, and bound/truncation metadata. `mode: "preview"` or `mode: "apply"` requires explicit `keys` from one duplicate group, defaults to `dryRun: true` (read-only plan with merged tags), and applies only with `dryRun: false`: keeps one key (default newest or `keepKey`), merges tags/authors, and marks only the listed duplicate keys `supersededBy` the kept key without deleting files (new `MemoryStore.consolidateDuplicates` under the writer lock). No network, no model. Regenerate snapshot, surface pin, capability map, host schema scan, profile/context costs, prefix hashes, R15 task cost, security report and site facts; update README/profile tables, docs, CHANGELOG, round 40/41 state and proof `console/docs/proof/r454-memory-consolidate.md`.

### Dated Claude Code, VS Code and Copilot CLI guidance refresh (T195 / R470)

- Refresh host guidance with dated, sourced facts (read 2026-12-22): Claude Code 2.1.353 (2026-12-18) tool-search deferral and description caps, 25,000-token default output limit and 50,000-character persist-to-file threshold, 16 MiB HTTP/SSE response and WebSocket message caps, MCP task timeouts and Skills limits, events beta, and the MCP parameter-rule caveat (`--disallowedTools` only; settings files skip `mcp__` rules with parentheses); VS Code 1.147 (2026-11-18) Skills over MCP enabled by default with `chat.agentHost.mcpSkills.enabled` opt-out and Local-harness removal/config migration to `.mcp.json` + `mcpServers`; Copilot CLI 1.0.125 (2026-12-11) MCP wait timeouts, 45-second Entra sign-in renewal timeout, secret scoping for plugin/project servers and OAuth token refresh. Update `console/docs/host-capabilities.md` (Source date 2026-12-22), `console/docs/host-matrix.md` and the three host pages; add offline assertions in `console/tests/host-smoke.test.ts` that the dated strings and limits exist. Docs and tests only: 0 MCP tools, no tools/list byte, prefix hash, profile, host count, version or dependency change. Proof `console/docs/proof/r470-host-guidance.md`.

### Coverage summary in test_failures (T193 / R471)

- Extend `test_failures` with an optional `coveragePath` (workspace/sandbox lcov or Cobertura XML). When passed, the result adds a bounded read-only `coverage` block: parsed format, total lines, covered lines and percentage, file count, top uncovered files, and uncovered changed lines against the workspace git diff (unstaged and staged, via the safe `GitService`); no runner is started, no writes, no network. Unsupported formats, empty reports, files over 2 MiB, missing files and paths outside the workspace/sandbox (including symlinks) fail with a clear error instead of guessing a percentage. Reuses the static diff parser, caps reported files/lines and marks truncation. Adds 0 MCP tools (391 in 52 groups, 394 entries; 88 suites stay 88); regenerated tools snapshot, surface pin, capability map, host schema scan, profile token cost (`coding 18,436`, `full 171,972` estimated tokens; measured `20,995` / `196,290`; other profiles unchanged), context-cost model, prefix hashes, R15 task-cost report, security report and site facts at 0.1.75. Proof `console/docs/proof/r471-coverage-summary.md`.

### Workspace MCP client config check in env_check (R469 / T194)

- Extend `env_check` with an optional `clientConfigPaths` array (max 10 workspace-relative or allowed-root absolute paths). When passed, the result adds a read-only `clientConfigCheck` block: stale VS Code `servers` key (Local harness removed February 2027), missing `mcpServers`, unsupported `${input:...}` variables, unsupported `envFile`, duplicate server names (case-insensitive, within and across `servers`/`mcpServers`), likely plaintext secrets in env/args/headers/URLs with masked matches and field paths (values never echoed), and `not_found` / `outside_allowed_roots` / `too_large` (256 KiB) / JSON parse errors. Reuses `SECRET_RULES` from `secret_scan`, enforces workspace/sandbox containment with symlink refusal, caps findings, never writes or uses the network. Adds 0 MCP tools (391 in 52 groups, 394 entries; 88 suites stay 88); regenerated tools snapshot, surface pin, capability map, host schema scan, profile token cost (`minimal 10,415`, `coding 18,338`, `orchestrator 33,620`, `research 77,623`, `ops 98,359`, `full 171,874` estimated tokens; measured schema tokens `11,785` / `20,915` / `37,806` / `88,304` / `112,216` / `196,210`, gateway unchanged `2,554`), context-cost model, prefix hashes, R15 task-cost report, security report and site facts at 0.1.75. Proof `console/docs/proof/r469-client-config-check.md`.

### Local OpenAPI validation in http_request (T192 / R468)

- Extend `http_request` (no new tool; 391 tools in 52 groups, profiles unchanged) with optional `openapiPath` (workspace-relative JSON OpenAPI 3.0.x/3.1.x only, 512 KiB cap, symlink-refusing workspace path guard), `operationId`, `validateResponse` and `dryRun`. New `lib/openapi-validate.ts` checks method, path template, path/query/header parameters and JSON request bodies before an actual send; an invalid request is refused with `sent: false` and exact mismatches. `dryRun: true` returns a preview with no HTTP request. `validateResponse: true` checks status, Content-Type and JSON response body against the operation. Unsupported JSON Schema keywords (for example `format`) return `status: "unsupported"` with `valid: false` instead of a false pass; mismatches are capped at 50. Python/TS/JS not involved, no new dependency, no YAML parser and no network added beyond the existing guarded request. Existing SSRF guard, secrets, timeout and output scrubbing stay in place; `http_request` output remains untrusted. Offline tests in existing `console/tests/capabilities.test.ts` section 7e (88 suites stay 88) cover dryRun valid/invalid request, path/query/header/body mismatches, blocked send, response mismatch, operationId, unsupported keyword, YAML rejection, path escape and missing operationId. Schema and description change re-pins the tools snapshot, profile token cost, eval/discovery, task-cost and context-cost model, 7 prefix hashes, host-schema scan, capability map, surface pin/manifest, security report, site facts/catalogues/structured data/build id and mirrored counts at version 0.1.75; no site copy, host/profile/suite count, threshold, budget or publish change. Proof: `console/docs/proof/r468-openapi-validation.md`.

### Collaboration token budget accounting and guard (R467)

- Fix the dual-agent collaboration runner so the shared token budget counts only real model usage: `tokensUsed` no longer adds the `ceil(chars/4)` tool-result estimates on top of provider usage (which already includes the prompt with those tool results). Tool result turns keep their `tokens` value for the UI but pass `countTowardBudget: false` to `CollaborationStore.appendTurn`, and a new `addTokenUsage` records provider usage for tool-call-only responses so a tool loop cannot bypass the budget. Add a post-model budget check before executing tool calls and a pre-call guard that refuses a follow-up model call when `tokensUsed + lastHopUsageTokens` would exceed `maxTokenBudget`; error messages now carry the exact used/estimated/limit numbers. Regression checks in existing `console/tests/self-improvement.test.ts` (88 suites stay 88) cover exact model-only accounting, an over-budget model response that stops before any tool call (`2500/2000`), and a preflight refusal that never sends the second model call (`1500 used + 1500 estimated, limit 2000`). No tool, schema, version, profile, host or prefix-hash change; proof `console/docs/proof/r467-collab-budget-guard.md`.

### Static code health hints (R465 / T190)

- Add one read-only tool `code_health` in the `files` group (full profile; 391 tools in 52 groups, 394 group entries; profiles gateway 5, minimal 21, coding 40, orchestrator 61, research 180, ops 228, full 391): actions `dead_code`, `duplication`, `cycles` and `complexity`, optional `changedSince` Git ref and `maxFindings` 1-200 (default 50). It reuses the existing static TypeScript/JavaScript/Python parser with no new dependency or language server; caps 500 files, 512 KiB per file, 4 MiB total and 200 findings; skips `.git`, `node_modules`, build/cache directories, binary/oversized files and symlinks; reports dead exports/files, duplicate functions/blocks, Tarjan import cycles and cyclomatic complexity above threshold 8; every finding is a static hint with `hintOnly: true` and never edits or deletes code. Optional `changedSince` filters findings to files changed since that Git ref. Output over 18,000 chars is materialized in the artifact store and the inline response keeps 12 preview findings plus artifact id/URI. Remove the overlapping hidden `mcp_booster_blast_radius` registration and point its workflow references to T174 `code_impact`; `mcp_booster_compact_session` stays unchanged this round. Mark `code_health` cache-exempt in Context Guard and untrusted in `untrusted.ts`; offline tests in existing `console/tests/capabilities.test.ts` section 7d (88 suites stay 88) cover all four actions, `changedSince` filtering, maxFindings truncation, artifact spill, annotations, untrusted output and profile exclusions. Regenerated tools snapshot, profile token cost, eval/discovery, task-cost and context-cost model, 7 prefix hashes, host-schema scan, capability map, surface pin/manifest, security report, site facts/catalogues/structured data/build id and mirrored counts at version 0.1.75; no site copy, host/profile/suite count, threshold, budget or publish change. Proof: `console/docs/proof/r465-code-health.md`.

### Opt-in QA mode documentation (R466 / T191)

- Add the dated operator note `console/docs/qa-mode.md` (2026-12-22) for the existing extended verification switch (`AGENT_ENV_EXTENDED_VERIFY=1` or `AGENT_ENV_EXTENDED_WORKFLOWS=1`): what the switch registers (the 11 `verify_*` tools plus `workflow_match_task`, `workflow_catalog_install`, `workflow_auto_execute` and `tool_recommend_plan`), a local stdio host environment example, the per-tool side effects and limits (local typecheck/test/build commands, SSRF-guarded HTTP, Chromium E2E, `verify_accessibility` is a DOM rule check and not full axe-core, shared secret rules with `secret_scan`), and the rule that the default 391-tool surface stays unchanged. Link it from `console/docs/README.md`, `console/docs/hosts/README.md`, `console/docs/operator-runbook.md` section 62 and `console/docs/proof/consolidation-optional-nightly.md`; proof `console/docs/proof/r466-qa-mode.md`. Adds 0 MCP tools, no `tools/list` bytes, no prefix hash, no dependency, no version/host/profile/suite change.

### Local secret scan (R464 / T189)

- Add one read-only local tool `secret_scan` in the `secrets` group (`full` profile; 391 tools in 52 groups, 394 group entries; other profile counts unchanged): scan inline `text`, a file or directory `path` inside the workspace or sandbox, or added lines in the Git `staged` diff, with `maxFindings` 1-200 (default 50). It merges the secret rule set of the hidden `verify_repo_secrets_hygiene` and `verify_security_static` tools into one shared module, reports rule, line, severity and a masked match, never prints the full credential, skips `.git`, `node_modules`, binary/oversized files and symlinks out of the root, caps files and bytes, and marks results as untrusted data. Wired as cache-exempt in Context Guard; offline tests in existing `console/tests/capabilities.test.ts` (88 suites stay 88), regenerated tools snapshot, profile token cost, context-cost model and prefix hashes, host-schema scan, capability map, surface pin, security report, site facts and mirrored counts at version 0.1.75; no site copy, threshold, budget or publish change. Proof: `console/docs/proof/r464-secret-scan.md`.

### Code call path and diff impact tools (R449 / T174)

- Add two read-only tools to the `files` group beside `symbol_search`: `symbol_trace` returns paged callers and/or callees for a TypeScript, JavaScript or Python function, class or method with `scope` (`workspace`/`sandbox`), optional `path`, `language` (`auto`/`typescript`/`javascript`/`python`), `direction` (`callers`/`callees`/`both`), `depth` 1-10, `limit` 1-200 and `offset` 0-10000, using a bounded static name-based parser (2,000 files, 512 KiB per file, 1,000-node exploration cap) that reports unsupported languages and untraceable definitions honestly instead of guessing; `code_impact` maps a git working-tree, staged or optional validated revset `range` diff (with optional `path`, `limit` and `offset`) to changed files, affected symbols, dependent files and likely tests from import/changed-test/filename heuristics, and always returns an explicit `mapping`/`message` reason for no changes, non-repositories, unsupported languages, deleted-only diffs or unmapped changes. Both declare `readOnlyHint: true`, `idempotentHint: true`, `destructiveHint: false`, `openWorldHint: false`, strict bounded schemas, compact output and no unbounded listing; `code_impact` is cache-exempt in Context Guard. Offline tests cover TS, JS and Python traces, depth, pagination, unsupported languages, no-repo/worktree/staged/range/no-mapping cases and profile exclusions in existing `console/tests/capabilities.test.ts` (88 suites stay 88); regenerated and re-pinned tools snapshot, profile token cost, capability map, host-schema scan, surface pin/manifest, 7 prefix hashes and site facts/catalogues with deliberate prefix hash updates at version 0.1.75. Combined with R448 (+2), R450 (0), R451 (0), R452 (+1), R453 (0), R455 (0), R456 (+1), R457 (+1) and R458 (+1), the final surface is 391 tools in 52 groups (394 group entries), gateway 5, minimal 21, coding 40, orchestrator 60, research 181, ops 229, full 391 entries; 20 hosts, 7 profiles, 88 suites and version 0.1.75 unchanged. Proof: `console/docs/proof/r449-code-intel.md`.

### Memory key namespace isolation fix (R461 bug fix)

- Scope `memory_set` dedupe and contradiction supersession in `console/agent-env-mcp-server/src/store/memory.ts` to the key's parent-path namespace (`memoryKeyNamespace`), so saving the same fact under another profile or folder prefix creates the requested key instead of returning another profile's note. Same-namespace R344 duplicate and contradiction behavior stays unchanged. `npm run eval:task-cost` now exits 0 with all 15 profile/task rows ok (11 failures before, on current and base `002b4e47`); regression assertions in existing `console/tests/state.test.ts` (88 suites stay 88) cover identical values across profile namespaces, cross-namespace contradiction and legacy-to-rescued copy, and fail if namespace isolation regresses. Docs in `console/docs/memory-recall.md` and `console/docs/context-cost-model.md`; proof `console/docs/proof/task-cost-memory-profiles.md`. Tool count stays 388 in 52 groups; descriptions, schema/profile/site generated files, site, version 0.1.75, thresholds and budgets unchanged; `console/docs/proof-security/dependency-scan.md` refreshes only the source-line count (205,346 -> 205,357).

### Git config risk guard (R463 / T188)

- Extend `git_status` (0 new tools; 388 tools in 52 groups and 88 suites stay unchanged) with an always-on, read-only `repoConfigRisk` report. It reads local `.git/config`, `.gitmodules`, root `.gitattributes` and executable hook names, and flags keys that can run commands or point at an unexpected helper (`core.sshCommand`, `core.pager`, `core.editor`, `core.hooksPath`, `core.fsmonitor`, `core.attributesFile`, shell `alias.*`, `include.path`/`includeIf.*.path`, `url.*.insteadOf`/`pushInsteadOf`, `credential.helper`, `filter.*.clean`/`smudge`/`process`, `diff.*.textconv`/`command`/`diff.external`, `gpg.program`, `lfs.*`, `remote.*.url` with `ext::`, shell submodule updates, `merge.*.driver`, `mergetool.*.cmd`, `safe.directory` and hook files) with file, line, masked value and short explanation. Values are shown except token-like values and credential-bearing keys or URLs, which are masked; the report is capped at 40 findings, 160 chars per key or value, 2,000 config entries and 512 KiB per file and sets `truncated` with `truncatedReason` when cut. It is local, writes nothing, makes no network call, never follows includes, never executes reported commands and states `reportOnly: true`, `writes: false`, `executes: false`, `fixes: false`; the `git_status` description says it reports and does not fix. Tests in existing `console/tests/execution-security.test.ts`, docs in `console/docs/security.md` and `console/docs/untrusted-content.md`, regenerated capability map, proof `console/docs/proof/r463-git-config-guard.md`; tools snapshot, surface pin, 7 prefix hashes and generated facts re-pinned on purpose. Version 0.1.75, thresholds, budgets, memory, site UI and copy stay unchanged; no publish or tags.

### Code Mode duplicate output fix (R460 bug fix)

- Fix `code_mode_exec` so a value that a script prints with `console.log` and also returns appears once: the payload builder in `console/agent-env-mcp-server/src/tools/gateway.ts` omits a captured log line that duplicates the returned value before serialization, keeps the returned value in `result` with its original type and keeps distinct `console.log` output. A print-only script still captures `logs`, two prints keep both lines in order, a script that returns nothing keeps `result: null` and its captured `logs`, and large results keep the existing inline limit and artifact `resource_link` path. Regression tests in existing `console/tests/agent-ux-gateway.test.ts` (88 suites stay 88), docs in `console/docs/agent-ux.md` and `console/docs/large-results.md`, and proof `console/docs/proof/code-mode-exec-double-output.md`. Tool count stays 388 in 52 groups; `tools/list` bytes, descriptions, version 0.1.75, thresholds, budgets, site, memory and generated files stay unchanged.

### Package existence guard (R458 / T183)

- Add one read-only, open-world tool, `package_verify`, to the existing `web` group (the group count stays 52; the full profile has 388 tools, `research` has 181 and `coding` stays at the 40-tool cap). It checks 1-10 package names per call against fixed npm (`registry.npmjs.org`) or PyPI (`pypi.org`) metadata endpoints, with an optional expected `version`, and returns per name whether it exists (`true`, `false`, or `null` when unverified), latest version, publish age, licence when available, and for an invented name the closest real package from the same registry. It never installs, writes or refuses; `installs: false`, `writes: false`, `refuses: false`, `policyGateDecides: true` and the policy gate decides. Offline, blocked or HTTP-failed lookups return a clear per-name `status: "unverified"` error (`exists: null`, `REGISTRY_UNREACHABLE`/`REGISTRY_BLOCKED`/`REGISTRY_TIMEOUT`/`REGISTRY_HTTP_ERROR`/`REGISTRY_RATE_LIMITED`, actionable retry hint), never a false missing result and never a silent pass; results are cached for 5 minutes and errors for 30 seconds. It uses the existing `fetchGuarded` SSRF guard, DNS pinning, HTTPS/443, no redirects, 5 MiB metadata cap and the configured fetch timeout; registry hosts are a fixed allowlist and no caller URL is accepted. Three flat parameters (`packages`, `ecosystem`, `version`), description states report-only and policy-gate semantics, annotations `readOnlyHint: true`, `destructiveHint: false`, `idempotentHint: true`, `openWorldHint: true`; external metadata is marked untrusted. Offline tests in existing `console/tests/execution-security.test.ts` (88 suites stay 88), docs in the `Protections` section of `console/docs/security.md`, T183 marked landed in the round 40 plan, regenerated tools snapshot, profile token cost, context-cost model, capability map, host-schema scan, site facts/catalogues/metadata, surface pin and 7 prefix hashes; proof `console/docs/proof/r458-package-verify.md` records a real npm/PyPI run, invented names with near-match suggestions, a version mismatch, the offline path and cache reuse. Version 0.1.75, 7 profiles, 20 hosts, thresholds and budgets stay unchanged; no memory or site UI/copy change, no publish or tags.

### Model-graded rubric evaluation (R457 / T182)

- Add `eval_judge` in the existing `evaluation` group (`ops` and `full` profiles; group count stays 52): the caller supplies a rubric and a draft output, the server calls an already configured inference provider through the shared `ai_complete` path, and the result stores an advisory receipt (judge model, SHA-256 prompt hash, rubric text and hash, score 0-100, reasons, quoted evidence, usage, duration, estimated prompt tokens, output cap and token budget) plus an outcome ledger entry with `source: "eval_judge"`, `kind: "eval_judge"` and outcome `unknown`, never a deterministic result. Deterministic evidence for the same task, run or output hash (`test`, `eval`, `audit`, `verify`, `verification`, `ci`, `gate`, `check`) is found and listed with a plain statement that the score is advisory and deterministic checks win; with no usable provider the tool returns `EVAL_JUDGE_NO_PROVIDER` naming `ai_provider_list`, Settings > Secrets or `secret_set`, or the provider environment variable, and produces no score or outcome. Keys come only from the existing provider settings and encrypted secret store; the new code accepts no key argument and reads no key from a file or environment. Cost is bounded by rubric 1-8,000 chars, draft 1-16,000 chars, `tokenBudget` 256-8,192 (default 2,048), reject-before-call when estimated prompt plus 128-token minimum output exceeds the budget, and a 4,096-token output cap. Seven flat params; `readOnlyHint: false`, `destructiveHint: false`, `idempotentHint: false`, `openWorldHint: true`. Offline tests in existing `console/tests/large-results.test.ts` (88 suites stay 88), docs in `console/docs/eval-judge.md`, regenerated tools snapshot, profile token cost, 7 prefix hashes, host-schema scan, capability map, surface pin, security scan and site facts (388 tools in 52 groups, 7 profiles and version 0.1.75 unchanged; no memory, site copy, threshold or budget change), and proof `console/docs/proof/r457-eval-judge.md`.

### GitHub MCP operator recipe and site guidance (R459 / T184)

- Add the dated operator note `console/docs/hosts/github-mcp-recipe.md` (2026-12-22) for connecting the official remote GitHub MCP Server through `mcp_bridge`: narrow toolset selection with `/x/{toolset}` URLs and the official `X-MCP-Toolsets` header (with the honest bridge limit that `mcp_bridge_add` sends only its one auth header), `/readonly` as the default for reads, OAuth token or PAT placement in the existing SecretStore only (`secret_set` value; `secretName` in `mcp_bridge_add`, never raw in an argument, repo file or URL), issue and PR text as untrusted data with the shared `_untrustedContent` boundary, the `mcp_bridge_audit` -> risk review -> `mcp_bridge_sync` -> `mcp_bridge_repin` flow, a copy-paste example with placeholders, and common failures (wrong toolset, missing secret, 401 vs 403, 404, stale audit cache). Link it from `console/docs/hosts/README.md`, `console/docs/README.md`, `console/docs/upstream-probes.md` and `console/docs/research/federation-brief.md`. Add a guidance-only GitHub MCP recipe callout to the existing `#connect` site section in all six languages (Polish source in `\uXXXX` escapes; no built-in connector claim) with copy and drift checks in `console/tests/site-start-data.test.ts`, mark T184 landed in the Round 40 plan, and record proof in `console/docs/proof/r459-github-recipe.md`. Adds 0 MCP tools; version 0.1.75, 386 tools in 52 groups, memory, thresholds, budgets and gates stay unchanged.

### Site Round 40 intelligence and trust sections

- Add lazy section `#browser-intelligence` for `browser_performance`, `browser_network` (R448 / T173) and `browser_inspect` mode `aria` (R455 / T180), and extend `#quality` with the trust block `data-quality-trust` for the compaction faithfulness guard (R453 / T178) and grounded citations (R451 / T176). Add `scripts/round40-data.mjs` and `src/round40.generated.json` (registered as `site-round40` in `verify:generated`), six-language copy blocks (`browserIntelligence`, `trust`) with Polish source in `\uXXXX` escapes, and JSDOM, copy, drift, ARIA and keyboard tests in existing `console/tests/site-start-data.test.ts`. Numbers come from the four proofs and current site facts; no version, tool count, budget, threshold or deploy workflow change.

### Compressed repository pack (R452 / T177)

- Add read-only, idempotent `repo_pack` in the `files` group (available in `orchestrator` and `full`; `coding` stays at the Cursor 40-tool cap and `gateway` stays at 5 entries): one call walks a workspace or sandbox file or directory with default ignore rules for `node_modules`, `.git`, build output, caches, hidden entries and symlinks, strict `maxFiles` (200 default, 500 cap) and `maxBytes` (256,000 default, 2,000,000 cap) bounds, honest `partial`/`partialReasons`/`boundsHit` flags and a `skipped` list with reasons; returns a compact symbol skeleton for TypeScript/JavaScript/Python (exported symbols, signatures, line ranges and one-line purpose from leading comments/docstrings) plus a small file manifest and token estimates, while storing the complete redacted pack in the artifact store for `artifact_read` and `artifact_grep`; paths outside the workspace or sandbox return a clear `TOOL_ERROR`; offline tests in existing `console/tests/large-results.test.ts` (88 suites stay 88, 385 tools in 52 groups, 20 hosts, 7 profiles and version 0.1.75), deliberate surface re-pins (`tools-snapshot.json`, `host-schema-scan.md`, `profile-token-cost`, 7 prefix hashes, `surface-pin.json` and site facts) and `console/docs/large-results.md`; proof `console/docs/proof/r452-repo-pack.md` records a measured 5-file, 4,230-byte sample: skeleton 1,236 chars / 398 tokens vs 1,366 raw tokens (70.8% chars saved), compact response 3,928 bytes (7.1% smaller) and complete 6,196-byte artifact.

### Read-only federated bridge audit (R456 / T181)

- Add one read-only tool, `mcp_bridge_audit`, to the existing `mcp_bridge` group (the group count stays 52; the full profile has 386 tools): it lists configured upstreams with their pinned fingerprint and per-tool hashes plus cached `tools/list` metadata, fetches a fresh `tools/list` and server instructions when the network allows it, and on a fetch failure reports the error per upstream and falls back to the cached `tools/list` marked `cached`, `stale` with `ageSeconds`/`age` and a plain note; it scans each tool description and the server instructions with the existing `scanPoisoningText` rules (no duplicate scanner), diffs the pinned hashes to report added, removed and changed tools, and gives one risk line per finding (for example a changed description, hidden character or instruction to call another tool); it writes the full report to `$AGENT_ENV_HOME/audit/bridge-audit.json`, returns a compact summary by default with `detail: "full"` for everything, has four flat parameters (`serverId`, `detail`, `refresh`, `timeoutMs`), and declares `readOnlyHint: true`, `destructiveHint: false`, `idempotentHint: true`, `openWorldHint: false`. It never repins, removes or calls an upstream: the result names `mcp_bridge_repin` as the next step. Offline checks are in existing `console/tests/poisoning-scanner.test.ts` (88 suites stay 88), Federation docs are in `console/docs/upstream-probes.md`, and proof `console/docs/proof/r456-bridge-audit.md` records a real two-fixture run (clean upstream; changed description plus injection string) with the diff, risk lines, cached fallback fields and offline error. Regenerate the tools snapshot, profile token cost, capability map, host-schema scan, site facts/catalogues/metadata and 7 prefix hashes on purpose; version 0.1.75, 7 profiles, 20 hosts, thresholds and budgets stay unchanged, no memory or site copy/UI change, no publish or tags.

### Accessibility snapshot mode for browser_inspect (R455 / T180)

- Add `mode: "aria"` to `browser_inspect`: returns a bounded accessibility tree with `role`, `name`, `state`, `depth` and a stable `@eN` ref for each actionable node in the existing `data-mcp-ref` family, so refs work with `browser_click`, `browser_type` and `browser_select`; adds `maxNodes` (1..400, default 200) and uses `maxChars` (500..50000, default 8000) with explicit `truncated`/`truncation` fields and a plain note whenever either cap is hit. The default text mode and its response shape stay unchanged; the description now says when to pick aria mode (structured refs, no vision model) and when not (raw text or Markdown needed). Add `console/docs/browser.md`, offline jsdom and finalizer checks in existing `console/tests/browser-probe.test.ts` (88 suites stay 88), a local fixture page and proof `console/docs/proof/r455-aria-snapshot.md` with a real Chromium run, node cap/maxChars results, ref click/type proof and measured char/token cost against text mode. Regenerate the tools snapshot, profile token cost, prefix hashes and generated surface checks on purpose; adds no MCP tools, with 384 tools in 52 groups, 7 profiles and version 0.1.75 unchanged, and no memory, site copy, version, threshold or budget change.

### Compaction faithfulness guard (R453 / T178)

- Add a new frozen 12-task compaction faithfulness blind set (`console/scripts/compaction-faithfulness-tasks.json` with `.sha256` sidecar), harness core and CLI (`console/scripts/lib/compaction-faithfulness.mts`, `console/scripts/compaction-faithfulness.mts`) and package script `eval:compaction-faithfulness`: the deterministic half checks that every compacted or trimmed result keeps the facts its question needs and records exact compaction settings, character counts, reduction and estimated tokens; the model half asks the same question from the full and the compacted result, records the exact prompt and model settings, and reports full and compacted pass rates plus paired faithfulness with 95% Wilson intervals. With no provider key (or a provider failure) the report says plainly that the model half was not run and still publishes the complete deterministic half. First run published unchanged to `console/docs/proof-agent-ux/compaction-faithfulness.json` and `.md`: deterministic 12/12 passed; model half not run, pending key. Extend `console/tests/tool-search-quality.test.ts` (88 suites stay 88), document the guard in `console/docs/tool-search-quality.md`, mark T178 landed in round 40, add proof `console/docs/proof/r453-compaction-faithfulness.md`; adds no MCP tools and does not touch `tools/list`, memory, prefix hashes or the site, with version 0.1.75 and 384 tools in 52 groups unchanged.

### Browser performance and network diagnostics (R448 / T173)

- Add two read-only tools to the `browser` group: `browser_performance` runs a page trace on the active local Chromium session and returns bounded Core Web Vitals (LCP, INP, CLS, TTFB), render-blocking resources, largest elements, long tasks and actionable insights (each with a fix), with the raw trace spilled to the artifact store (`detail: compact|full`, optional `reload`, bounded `waitMs`); `browser_network` lists requests (method, URL, status, size, duration, failures) and console messages, filterable by text/level/failed-only and paginated with `cursor`/`limit` (max 200, default 50), never unbounded. Both redact tokens, cookies and secret query values, declare real annotations (`readOnlyHint: true`, `idempotentHint: true`), strict bounded schemas, and a clear `No browser session is attached.` error; the full profile rises to 384 tools in 52 groups (gateway stays 5 tools, 7 profiles, 88 suites and version 0.1.75 unchanged), with regenerated tools snapshot, profile token cost, capability map, host-schema scan, site facts/catalogues, surface pin/manifest and 7 prefix hashes, and offline tests in existing `console/tests/browser-probe.test.ts`. Proof: `console/docs/proof/r448-browser-tools.md`.

### Read-once and compact fs_read (R450 / T175)

- Extend `fs_read` with an optional `sha256` content-hash guard that returns `unchanged: true`, `bodyOmitted: true`, the same `sha256`/`contentId` and no body when a file is unchanged since the same read in this session (per-session in-memory metadata cache, mtime + size + full SHA-256 verified on every call, no stale hits, other sessions and unread shapes still get the body), and an optional `compact: true` head/tail mode (first 20 and last 10 lines with an omitted-lines note) that keeps the complete redacted original in the artifact store for `artifact_read` and `artifact_grep`; every default read stays a full body and now includes `sha256`/`contentId`, Context Guard's 30 s read cache exempts `fs_read`, offline tests in existing `console/tests/large-results.test.ts` (88 suites stay 88, 382 tools in 52 groups, 20 hosts, 7 profiles and version 0.1.75 unchanged), schema/description change deliberately re-pins `tools-snapshot.json`, `host-schema-scan.md`, `profile-token-cost`, the 7 prefix hashes and site facts; proof `console/docs/proof/r450-fs-read-once.md` records a measured 2,881 → 283 token repeated-read saving (90.2%) and 2,881 → 1,107 token compact saving (61.6%) on a 120-line, 11,784-byte example.

### Grounded draft citations (R451 / T176)

- Extend `agent_efficiency_verify_grounding` in place (no new MCP tool) to verify `path:line` and `path:start-end` citations against real file lines, URL citations against explicit turn URLs plus recent artifacts and `web_fetch`/`http_request` traces, and `out_...`, `trun_...` and `art_...` ids against the outcome ledger and artifact store; flag unsupported sentences with the exact quoted sentence, report unavailable source types as unverifiable instead of passing them, keep the legacy file/tool/memory checks and summaries, cap report lists, add `explicitSourceUrls` to the tool schema and REST route, wire the outcome ledger into runtime and REST, add offline tests to existing `console/tests/efficiency-integrity.test.ts` (88 suites stay 88), update the capability map and re-pin the tools snapshot, prefix hashes and generated site facts on purpose; refresh the stale base R448 tool counts (Docker parity and clean-machine expected 382 -> 384; failure-recovery safe_read_only 174 -> 176); version 0.1.75, 384 tools in 52 groups, 20 hosts, 7 profiles, budgets and gates stay unchanged; no memory or release change, and no site section or UI edit. Proof: `console/docs/proof/r451-grounding-check.md`.

### Host schema compatibility scan (R436 / T163)

- Add the read-only host-schema scan over the real 382-tool `tools/list` surface (generated `console/docs/host-schema-scan.md`, `console/scripts/host-schema-scan.mts`, `console/scripts/lib/host-schema-scan.mts`, `collectRepoSurface({ wireSchemas: true })`), with per-tool depth, byte size, `propertyNames`, `anyOf`/`oneOf`/`allOf`, `$ref`, pattern complexity and open-object counts; the summary reports 26 `propertyNames` schemas, 29 `anyOf` schemas, depth 9 in `goal_create`/`goal_update`, largest schema 4,616 bytes in `continuous_improvement_experiment`, 3 `pattern` schemas, dated host limits with URLs read 2026-12-22 and safe rewrite candidates (not applied); pin the report in existing `console/tests/tool-surface.test.ts` (88 suites stay 88), add the schema-compatibility section to `console/docs/host-capabilities.md`, mark T163 landed in round 39 and keep every tool description, schema, `tools/list` byte, prefix hash, snapshot, host count, profile count and version 0.1.75 unchanged. Proof: `console/docs/proof/r436-host-schema-scan.md`.

### Round 40 competitive research plan (T173-T187 / R448-R462)

- Add `console/docs/research/round40-2026-12.md` with a landscape table of 40+ directory and server sources read 2026-12-22, a gap analysis against the 52 groups, and 15 candidates (12 planned build-queue tasks T173-T184 and 3 owner decisions T185-T187), add round 40 to `console/docs/continuous-improvement-tasks.json` without changing older rows, and add `console/docs/proof/r40-competitive-research.md`; the plan favours about 9 new tools over 12 planned tasks and 5 tasks with no tool change, with no product code, version 0.1.75, 382 tools in 52 groups, 88 suites, 20 hosts, 7 profiles, threshold, prefix hash, budget, gate, workflow or site change.

### Update download integrity checks (R433)

- Verify auto-update tarballs before unpacking: refuse empty, truncated or oversized (new 256 MiB cap `AUTO_UPDATE_MAX_ARCHIVE_BYTES`) downloads before hashing, fetch the release SHA-256 from the GitHub Releases API (asset `digest` or a `SHA256SUMS` asset), validate it as exactly 64 hex characters, compare it with the downloaded bytes, and on mismatch delete the temp file, keep the running version and `current` untouched, write one `download failed: tarball sha256 mismatch ...; old version kept` log line and expose `sourceUrl`, `expectedSha256`, `actualSha256` and `checksumStatus` in `update --status` / `--status --json`; missing checksum warns and continues in documented compat mode (`AGENT_ENV_AUTO_UPDATE_REQUIRE_CHECKSUM=1` makes it strict/refuse), `.github/workflows/release.yml` writes `release/SHA256SUMS` with the npm tarball and codeload source archive digests next to `npm-tarball.sha256`, and offline tests cover all cases in existing `console/tests/restart-continuity.test.ts` (88 suites stay 88, 382 tools in 52 groups, 20 hosts, 7 profiles, setup defaults, 12 h update cadence and version 0.1.75 unchanged). Proof: `console/docs/proof/r433-update-checksum.md`.

### Profile token cost report and profile-selection guidance (R447)

- Add `console/scripts/profile-token-cost.mts` (with shared `scripts/lib/profile-token-cost.mts`; also written by the existing `scripts/agent-ux-bench.mts` path) to measure the real `/mcp` `tools/list` on all 7 profiles and write the site-readable `src/profile-token-cost.generated.json` plus `console/docs/profile-token-cost.md` with tools, pages, JSON chars, estimated tokens (`ceil(chars/4)`) and description chars; add the which-profile-to-connect table, “every tool the host lists is paid before the first question” and the `gateway` extra-round-trip note to `console/docs/self-setup.md`, `console/docs/hosts/README.md`, `docs/distribution.md`, the READMEs and `console/docs/doctor.md`, a warn-only doctor recommendation for `full`/`ops` URLs with no exit-code change, an offline artifact test in existing `console/tests/context-ci-hook.test.ts`, and `verify:generated` freshness; version 0.1.75, 382 tools in 52 groups, 20 hosts, 7 profiles, 88 suites, `tools/list` bytes, descriptions, tools snapshot and the seven prefix hashes stay unchanged. Proof: `console/docs/proof/r447-profile-token-cost.md`.

### Safe `/mcp` unexpected errors (R441 / T168)

- Return one generic JSON-RPC `-32603` (`Internal server error`) with a 16-character lowercase hex correlation id in `error.data.correlationId` for an unexpected `/mcp` tool handler or route exception, keep the full redacted error with the same id in the server log, and leave intentional validation, not-found, auth, rate-limit and `-32020` header-mismatch errors unchanged; offline tests in `console/tests/transport-conformance.test.ts` cover both transports, a thrown string and a thrown non-Error object while the suite count stays 88; no new tool, no `tools/list`, version, host, profile or threshold change. Proof: `console/docs/proof/r441-safe-error-detail.md`.

### Site context-cost section

- Add a lazy-loaded six-language context-cost section (`#context-cost`) after profiles, built directly on `src/profile-token-cost.generated.json` (real `/mcp` `tools/list`, token estimate `ceil(jsonChars / 4)`): all seven profiles from gateway 5 tools / 2,270 tokens to full 382 tools / 163,514, a labelled scale comparison with GitHub MCP 46 tools / 19,426 from the round-20 public measurement (different method), the gateway extra-round-trip downside, and links to the report, proof, script and research; tests in existing `console/tests/site-start-data.test.ts` (88 suites stay 88); version 0.1.75, 382 tools in 52 groups, 20 hosts, 7 profiles, budgets and gates stay unchanged. Proof: `console/docs/proof/site-context-cost.md`.

### Site speed section

- Add a lazy-loaded six-language measured-speed section (`#speed`) after troubleshooting: the R417b CI p95 `180.62 ms` against the stored `247.21 ms` baseline and 5% limit, cold start `362.34 ms`, RSS `104.34 / 117.69 / 140.10 MB`, the 45-trial/3-process method, the deliberate 3 ms slowdown proof (`423.77 ms`, failed check), and the timing-gates docs link, backed by `scripts/speed-data.mjs`, `src/speed.generated.json`, the `site-speed` drift gate in `verify:generated` and tests in existing `console/tests/site-start-data.test.ts` (88 suites stay 88); version 0.1.75, 382 tools in 52 groups, 20 hosts, 7 profiles, budgets and gates stay unchanged. Proof: `console/docs/proof/site-speed.md`.

### Stale workspace path hints in memory results (R428 / T156)

- Add read-only stale workspace path hints to `memory_get` and `memory_search` (compact and full hits): a `stale` flag plus one plain sentence in `staleHint` names the nearest current path from a same-name, same-size/SHA-256 content match or a local git rename, or says the stored path is gone and keeps the stored value and snippet; `memory_set` refreshes the stored path when the same entry is saved again from the new location. Offline temp-workspace tests in existing `console/tests/state.test.ts` (88 suites stay 88) cover moved, gone, fresh, re-save, same-name/different-content and git rename cases; no new tool, no ranking change, no vector/index, corpus or frozen recall set change, and 382 tools in 52 groups, 20 hosts, 7 profiles and version 0.1.75 stay unchanged. Proof: `console/docs/proof/r428-stale-memory-path.md`.

### Round 39 research plan (T160–T172 / R433–R445)

- Add `console/docs/research/round39-2026-12.md` with 13 candidate tasks (12 build-queue, one owner decision) from the 2026-12-22 MCP ecosystem read and repository weak spots, add round 39 to the task queue without a status value outside the existing schema, mark the round-38 memory recall gate tracking row R446 `in_progress` because the gate is red on main and the vector engine owner chat is still working, and add `console/docs/proof/r39-research.md`; no product code, version 0.1.75, 382 tools in 52 groups, 88 suites, 20 hosts, 7 profiles, threshold, prefix hash or frozen recall set change.

### Security medium finding triage (R432)

- Triage the medium `security:scan` findings (2026-12-21; 113 at start, 114 after the final rebase added upstream R428 `memory-paths.ts`): 4 real defects already fixed in R311 and verified in current code (2 `child-process-use`, 2 `vm-sandbox-use`), 108 accepted risks and 2 false positives; document every remaining medium group, count, reason, change condition and the zero-finding `console/src/`, test/fixture and generated/vendored groups in `console/docs/security.md`; no new source change, rule, scan-surface or version change, counts are `high=0 medium=114 files=389 packages=391`. Proof: `console/docs/proof/r432-security-medium-triage.md`.

### Site troubleshooting section

- Add a lazy-loaded six-language "Connected but no tools" troubleshooting section (`#troubleshooting`) after auto-update: the five R426 causes with one check and one fix each, the lighter `gateway` profile with its five real tools (`tool_search`, `tool_describe`, `tool_dispatch`, `code_mode_exec`, `submit_feedback`), the setup docs link and the `doctor` boundary, backed by `scripts/troubleshooting-data.mjs`, `src/troubleshooting.generated.json`, the `site-troubleshooting` drift gate in `verify:generated` and tests in existing `console/tests/site-start-data.test.ts` (88 suites stay 88); version 0.1.75, 382 tools in 52 groups, 20 hosts, 7 profiles, budgets and gates stay unchanged.
### MCP Apps view state and entrypoints (R427 / T155)

- Add opt-in view-state save and restore for all eight MCP Apps views: when the `ui/initialize` result advertises `hostCapabilities.viewState`, the view saves a small versioned JSON state `{ version: 1, scrollY }` through `ui/set-view-state` (2048-byte local cap limited by the host's `maxBytes`, scroll clamped, read-only hosts never saved) and restores it from `hostContext.viewState` on reopen; corrupt or foreign-version state is ignored, state is validated as untrusted, and a host without state support keeps today's behaviour with no request and no error. Declare `_meta.ui.entrypoints: [{ "type": "global" }]` only on the nine real tools callable with `{}` (`mcp_apps_status`, `mcp_apps_budget`, `task_list`, `memory_list`, `skill_list`, `knowledge_vault_list`, `rag_collections`, `test_failures`, `sandbox_list`; `mcp_apps_diff` and `knowledge_context` get none), stripped for hosts without MCP Apps and with `AGENT_ENV_MCP_APPS=off`. Add offline round-trip, cap, corrupt-state, fallback and entrypoint checks in existing `console/tests/mcp-apps.test.ts` (88 suites stay 88); 382 tools in 52 groups, 20 hosts, 7 profiles, 8 views, setup defaults and version 0.1.75 stay unchanged. Proof: `console/docs/proof/r427-view-state.md`.

### Connected but no tools troubleshooting checklist (R426 / T154)

- Add a short "Connected but no tools" checklist to `console/docs/self-setup.md` (sources read 2026-12-21) for hosts that show the server as connected with no tools: lazy auth (`401` with `WWW-Authenticate` and `/.well-known/oauth-protected-resource`), `notifications/initialized` not answered with `202`, a cached list after `notifications/tools/list_changed`, a tool schema the client rejects, and a host that truncates or hides long lists (some stop around 100 entries). Each cause has one check and one fix; truncating hosts are pointed to the `gateway` profile (`?profile=gateway`), which keeps `tools/list` short with `tool_search`, `tool_describe` and `tool_dispatch` (plus `code_mode_exec` and `submit_feedback`). State plainly that `doctor` covers config and reachability and cannot see host-side caching. Add an offline doc check in existing `console/tests/site-start-data.test.ts` (88 suites stay 88) that fails if the checklist heading or gateway profile pointer disappears; no product code, tool, host row, default or version change; 382 tools in 52 groups, 20 hosts, 7 profiles and version 0.1.75 stay unchanged. Proof: `console/docs/proof/r426-connected-no-tools.md`.

### Retry-safety annotation consistency (R423 / T151)

- Audit all 382 tools against `@ai-sdk/mcp` 2.0.120 (`isRepeatableTool` retries on `annotations.readOnlyHint === true || annotations.idempotentHint === true`) and the exact camelCase MCP field spellings. Fix the real retry side effect in `MemoryStore.save`: repeating the same `memory_set` append now returns `action: "duplicate"` with the existing note and no content or `updatedAt` change, while a different append still appends; the tool annotation stays `safe_idempotent` and the `tools/list` bytes stay unchanged. Add offline checks in existing `console/tests/tool-surface.test.ts` and `console/tests/failure-recovery.test.ts` (88 suites stay 88) for exact four-key annotations, rule parity with `retrySafetyFor`, exact generated `Retry safety:` text, counts (174 `safe_read_only`, 108 `safe_idempotent`, 100 `never_retry`), destructive non-idempotent side-effect guards and pinned manifest-frozen exceptions. Update `console/docs/failure-recovery.md` counts and the client compatibility note. 382 tools in 52 groups, 20 hosts, version 0.1.75, thresholds and all 7 prefix hashes stay unchanged. Proof: `console/docs/proof/r423-retry-safety.md`.

### Events `Mcp-Name` minimum client SDK compatibility note (R424 / T152)

- Add the dated compatibility note (sources read 2026-12-21) to `console/docs/events.md` and `console/docs/client-compatibility.md`: on Streamable HTTP for 2026-07-28, `Mcp-Name` carries `params.name` on `events/poll`, `events/stream`, `events/subscribe` and `events/unsubscribe` so intermediaries can route and rate-limit by event type (SEP-3415); `@modelcontextprotocol/client` 2.6.0 (released 2026-12-17) sends it, clients on SDK 2.5.0 or older do not, and our SDK 2.6.0 handler rejects a missing or mismatched header with HTTP 400 / `-32020` (`HeaderMismatch`). Servers should keep that refusal; Inspector 2.20.0 (PR #3352) and reference servers (PR #6009) rely on the SDK 2.6.0 transport. Add an offline doc check in existing `console/tests/events-extension.test.ts` (88 suites stay 88) that fails if the note loses the 2.6.0 minimum, a dated source URL or the read date 2026-12-21; the existing server refusal test stays green. No product code change; 382 tools in 52 groups, 20 hosts, setup defaults and version 0.1.75 stay unchanged. Proof: `console/docs/proof/r424-events-mcp-name.md`.

### Skills over MCP host availability (R425 / T153)

- Record per-host skills availability read 2026-12-21 in `console/docs/host-capabilities.md` (new table: project skill folders, Skills over MCP `skills/list` / `resources/read`, limits and dated source), add the same dated line to all 20 host pages (`console/docs/hosts/<host>.md`), `console/docs/agent-skill.md` and `console/docs/host-matrix.md`: Claude Code 2.1.353 (2026-12-18) makes Skills from MCP servers generally available, OpenCode 2.6.0 (2026-12-17) exposes server skills as `<server>:<skill>` by default, Codex 0.179.0 (2026-12-17) loads `.agents/skills` project folders but has no `skills/list`, and VS Code GitHub Copilot Skills over MCP is `partial` (experimental, off by default via `chat.agentHost.mcpSkills.enabled`). Add the offline check in existing `console/tests/host-smoke.test.ts` (88 suites stay 88) that fails when a host claims skill support without a dated source or when the matrix, the host-capabilities table and a host page disagree; 20 hosts, host ids, setup defaults, 382 tools in 52 groups and version 0.1.75 stay unchanged. Proof: `console/docs/proof/r425-skills-host-availability.md`.

### Negative PKCE authorization request checks (R422 / T150)

- Add the dated conformance PR #641 (opened 2026-12-19) negative PKCE authorization request checks to the existing `console/tests/oauth-discovery.test.ts` suite (88 suites stay 88): a missing `code_challenge`, a missing, `plain` or `x-conformance-unsupported` `code_challenge_method` and a short challenge value redirect with `error=invalid_request`, no `code`, a readable `error_description`, preserved `state`, one `iss` equal to the issuer and `Cache-Control: no-store`; a valid S256 request still reaches the operator sign-in page. No product code change was needed; 382 tools in 52 groups, 20 hosts, setup defaults and version 0.1.75 stay unchanged. Proof: `console/docs/proof/r422-pkce-negative.md`.

### Steady 50-client p95 benchmark measurement (R417b)

- Stabilize the `Server speed and memory` p95 regression check after the R417 CI flake (262.15 ms, `+6.04%` on the first run and 166.63 ms, `-32.6%` on a fresh run of identical server code): raise the 50-client measurement from 15 to 45 trials split 15 each across 3 fresh short-lived latency server processes, and the excluded warm-up from 300 to 600 calls per concurrency level, keeping the median across trials and the unchanged 5% limit and 247.21 ms baseline in `startup-baseline.json`. No version, tool count, suite count, threshold, absolute limit or budget changes. Proof: `console/docs/proof/r417b-p95-steady.md`.

### Inspector download advisory guidance (R417 / T145)

- Add the dated Inspector advisory GHSA-pm8r-w6jq-59hg (read 2026-12-21) to `console/docs/security.md`, `console/docs/hosts/inspector.md`, `console/docs/host-capabilities.md` and `console/docs/mcp-apps.md`: affects `@modelcontextprotocol/inspector` <= 2.19.0 (a pending MCP App `ui/download-file` or HTTP(S) link opening could run after the view starts navigating away), fixed in 2.20.0 by binding the download confirmation to the requesting view, and Inspector 2.20.0 or newer is the minimum safe version. Add an offline doc check in existing `console/tests/host-smoke.test.ts` (88 suites stay 88) that fails if the advisory id, affected range, fix or 2.20.0 minimum disappears; 20 hosts, host ids, matrix rows, doctor output, setup defaults, 382 tools in 52 groups and version 0.1.75 stay unchanged. Proof: `console/docs/proof/r417-inspector-advisory.md`.

### Claude Code 2.1.353 operator guidance and PR #521 watch date (R418 / T146)

- Record Claude Code 2.1.353's two MCP defaults plainly in the matrix row, doctor advice and `docs/hosts/claude-code.md`, with the source read date 2026-12-21: `mcp_tool` hooks disconnect by default (they block the guarded action in some cases when the server connection or session is lost) and `"onFailure": "continue"` on the hook is the opt-out; `/mcp` sign-in from a link now asks for confirmation after the browser step with No selected by default, and sessions that cannot ask are sent to `/mcp`. Correct the Events conformance PR #521 watch row date to the real API `updated_at` 2026-12-20 in the watchlist doc, JSON, parser check and existing transport test. 20 hosts, host ids, setup defaults, 382 tools in 52 groups, 88 suites and the version stay unchanged; no conformance workflow job was added while D15 is open. Proof: `console/docs/proof/r418-claude-2353.md`.

### MCP Apps view action guard (R415 / T143)

- Add three offline tests to the existing `console/tests/mcp-apps.test.ts` suite: all eight `ui://` views contain no `download-file`/`downloadFile` or `openLink` action; no view HTML or runtime message can navigate, open a link or send `ui/open-link`/`ui/download-file` to bypass host approval, even when the host advertises `openLinks`/`downloadFile`; a host with `hostCapabilities: {}` receives no file action after a hostile tool result and the view exposes no file/link action API. No product code change was needed; 88 suites stay 88, 382 tools in 52 groups stay unchanged, and no view capability, host count, setup default or version changed. Proof: `console/docs/proof/r415-view-actions.md`.

### Events conformance PR #521 watch row (R416 / T144)

- Add one related watch row for conformance PR #521, "feat(sep-3415): Conformance suite for triggers and events" (updated 2026-12-17), to `docs/mcp-conformance-watchlist.md` and `docs/mcp-conformance-watchlist.json`, kept separate from the 36 SEP-3371 requirements. The parser/checker `scripts/mcp-conformance-watchlist.mts --check` and section 12c in `tests/transport-conformance.test.ts` pin the row's real title, link, updated date 2026-12-17 and SEP-3415 Events requirement, and reject a row with a wrong date or a missing row. The pinned 0.2.0 baseline stays one entry and no workflow job is added while D15 is open; 88 suites, 382 tools in 52 groups, 20 hosts, setup defaults and version stay unchanged. Proof: `console/docs/proof/r416-watchlist-pr521.md`.

### Upstream federation URL and credential confinement guard (R414 / T142)

- Add four offline regression tests in the existing `console/tests/execution-security.test.ts` suite for the upstream federation path: the credential header is sent only to the exact bound URL (host, port, scheme, path prefix, userinfo, query or trailing slash gets `auth_unavailable` and no request); probe and call refuse 301/302/303/307/308 redirects with one request and no second credential-bearing request; a 401 OAuth challenge with resource-metadata and authorization-server links triggers no discovery or metadata fetch and only static configured `Authorization` or `X-API-Key` headers are sent; a second upstream and cursor/link follow-ups never carry another upstream's credential. No product code change was needed; 88 suites stay 88, 382 tools in 52 groups stay unchanged, and no tool, group, limit or version changed. Proof: `console/docs/proof/r414-upstream-url-credential.md`.

### Host guidance refresh (R410 / T133)

- Refresh the 20-host matrix and host pages with dated sources read 2026-12-21: Goose verified 1.62.0 -> 1.64.0, VS Code 1.149.0 -> 1.151.1, Copilot CLI 1.0.128 -> 1.0.129, OpenClaw 2026.12.15 -> 2026.12.17, OpenCode 2.5.1 -> 2.6.4 (Skills partial -> yes), Antigravity CLI 1.5.29 -> 1.6.1. Add the missing Codex lazy stdio start note (0.172.0, #62366) and Claude Code 2.1.353 app-only tools note (`_meta.ui.visibility: ["app"]`, `$.mcp.call { asApp: true }`), plus current notes for Claude Desktop 19.39161.4, Hermes v1.0.8, Inspector 2.20.0, Gemini CLI previews and Zed prereleases; unverified claims carry a reason. Add `coversThrough` and the offline staleness check in `console/tests/host-smoke.test.ts` (88 suites stay 88, 20 hosts, setup defaults unchanged). Proof: `console/docs/proof/r410-host-guidance-refresh.md`.

### Site round 36: app-only tools, approval events and SEP-3371 watchlist

- Add three lazy-loaded sections to the six-language site. **App-only tools**: opt-in `_meta.ui.visibility: ["app"]`, model-facing `tools/list` hides the tool, a model `tools/call` is refused with `APP_ONLY_TOOL`, app calls keep policy permissions, approvals, the trace/audit log and `UI_HOST_READ_ONLY`, and the host table shows Claude Code 2.1.353 and MCP Inspector 2.19.0/1.0.9 today with the other 20 matrix hosts undocumented. **Approval events**: `approval.requested` (5 fields) and `approval.decided` (4 fields) out of 12 event types, `tool` and `status` filters, poll/stream delivery and opt-in webhook delivery via `AGENT_ENV_EVENTS_WEBHOOK_ENABLED=1`; arguments, digests, decision notes and secrets never enter the event. **Conformance watchlist**: 36 SEP-3371 requirements (19 tested, 11 not testable over the wire, 6 excluded by choice; 36 watched, 0 resolved; earliest binding 2027-03-30; next review 2027-01-08; conformance baseline 0.2.0; PR #3371 and PR #632 open, #632 blocked), each row with its server areas, impact and sources.
- Generate the section data from the repository with `scripts/features-data.mjs` into `src/features.generated.json`; the root build checks it and `verify:generated` checks the `site-round36-features` artifact (12 artifacts). Update the memory limit sentence in six languages to the R406 hybrid vector memory: lexical score plus 0.1 vector weight, small local embedder offline without a network call, optional remote embedder through the owner's provider off by default, and vector budget of 8,192 entries / 12 MiB of serialized entries. Refresh the six localized hero screenshots and manifest. Initial JS closure is 285,592 B raw / 90,328 B gzip level 9 (12,072 B under the 102,400 B budget) with the new sections lazy. No version bump, tool change, threshold change, publish, tag or workflow change. Proof: `console/docs/proof/site-round36-features.md`.

### Stored trace, interaction and outcome output as untrusted data (R413 / T141)

- Extend the shared untrusted-content boundary to stored query outputs: `trace_query`, `interaction_log_query` and `outcome_query` now sanitise prompt injection and carry the compact `_untrustedContent` marker when they return free text written earlier by other agents or upstreams. Structured fields, keys and key order stay intact; plain text gets one trailing marker line. Add three offline end-to-end tests through the real app, stores and MCP `tools/call` path in the existing `console/tests/execution-security.test.ts` suite (88 suites stay 88, 382 tools in 52 groups, no new tool, group, limit or version change). Proof: `console/docs/proof/r413-stored-output-untrusted.md`.

### SEP-3371 conformance requirement watchlist (R408 / T136)

- Add a dated, per-requirement watchlist for the 36 SEP-3371 requirements in conformance PR #632: `docs/mcp-conformance-watchlist.md` and machine-readable `docs/mcp-conformance-watchlist.json`. Each row records the requirement text, check ID or excluded reason, state today, earliest possible binding date (2027-03-30), server areas (tools, resources, prompts, events, auth, discovery), current impact and what we would do, with dated links to SEP PR #3371, conformance PR #632 at head `40edbdd` and the pinned conformance 0.2.0 baseline. The parser/checker `scripts/mcp-conformance-watchlist.mts --check` reports 36 requirements (19 tested, 11 not testable over the wire, 6 excluded by choice), keeps the pinned 0.2.0 baseline at one entry, confirms no conformance workflow job was added while D15 is open, and fails when a requirement is marked `resolved` without both implementation and test evidence. Section 12c in `tests/transport-conformance.test.ts` covers the real watchlist and rejected synthetic resolved rows; 88 suites and 382 tools in 52 groups stay unchanged. No tool, gate limit, version, workflow or live conformance run changed. Proof: `console/docs/proof/t136-conformance-watchlist.md`.

### Untrusted command, test and git output (R412 / T140)

- Extend the shared untrusted-content boundary to local command, test and repository output: `git_status`, `git_diff`, `git_log`, `test_detect`, `test_run`, `test_failures`, `test_rerun_failed`, `sandbox_exec`, `sandbox_run` and `sandbox_vm_eval` now sanitise prompt injection and carry the compact `_untrustedContent` marker, so a planted failure message, log line, stdout/stderr or commit text is data, not instructions. Add deterministic checks in the existing `console/tests/execution-security.test.ts` and `console/tests/self-improvement.test.ts` suites (88 suites stay 88, 382 tools in 52 groups, no new tool, group, limit or version change). Proof: `console/docs/proof/r412-round37-first.md`.

### Approval event delivery proof (R406)

- Add end-to-end approval event checks to `tests/events-extension.test.ts` (88 suites, 382 tools in 52 groups, no new tool or group): real out-of-band `approval.requested` and `approval.decided` events arrive as live `events/stream` frames and signed Standard Webhooks deliveries, with `tool`/`status` filters for approved and rejected decisions. Approval-only subscribers receive no other event type; a filter that matches nothing delivers nothing; stream frames and webhook bodies carry only the approval schema fields; a canary in the deleted memory key/value and in the decision note never reaches a stream frame or webhook body. Approval stream reconnect resumes backlog then live via `cursor` and `Last-Event-ID`. A slow unread stream does not block a healthy stream, and reconnecting past the trimmed buffer reports `truncated: true` with retained tail and later live events. A receiver that answers 410 ends in one failed subscription state with `lastError: "HTTP 410"` and three logged `http_error` attempts while the healthy approval webhook still receives the signed event. Proof: `console/docs/proof/t134-event-delivery.md`.

### Host capability addendum refresh (R407 / T135)

- Refresh `console/docs/host-capabilities.md` with dated per-host records for `_meta.ui.visibility` / `["app"]`, the app-origin marker (`undocumented`; ext-apps issue #738 still open), structured output, elicitation, sampling, resources, prompts and limits. Add December changes with sources: Claude Code 2.1.353 app-only tools and Events opt-in beta, Goose v1.64.0, VS Code issue #349603, Cursor IDE 3.31, Inspector advisory GHSA-6977-jcvm-w66h and Codex changelog. Add the source-date staleness check in the existing `console/tests/host-smoke.test.ts` (88 suites stay 88); 20 hosts, 382 tools in 52 groups, setup defaults and sampling off by default are unchanged. Proof: `console/docs/proof/t135-host-capabilities.md`.

### Update watchdog and readable state (R404)

- Add an update watchdog: every 2 minutes (`AUTO_UPDATE_WATCHDOG_INTERVAL_MS`) while the updater process runs, check the serving build with `/api/health` (`ok: true`) and one real `task_list` call through `/mcp` inside a 10 s window. On failure, restart up to 2 times (`AUTO_UPDATE_WATCHDOG_MAX_RESTARTS`) with backoff (`AUTO_UPDATE_WATCHDOG_BACKOFF_MS`, 15 s), then roll back to the previous good build through the R395 path and record `watchdog_restart` or `watchdog_rollback` with the reason. The watchdog takes the same `.locks/auto-update.lock` lock as the updater and skips when it is held; the update path sets a `switching` flag and the watchdog skips while it is set. Add `mcp-aio update --status --json` (machine-readable state with current/previous version, last attempt, last watchdog event, retry counts, failed shas with attempts and next check times) and `mcp-aio update --watch` (foreground watchdog). Proof: `console/docs/proof/r404-update-watchdog.md`.

### Automatic update rollback (R395)

- Watch a new build for a short window after the `current` switch: a health check plus one real `task_list` tool call. A failure restores the previous build, restarts it, logs one line with the reason, and marks the failed commit so it is not retried in a loop.
- Add `mcp-aio update --status` (current version, previous version, last attempt result and why) and `mcp-aio update --rollback` (back to the last good build, with atomic state and symlink writes).
- Extend the loopback dry run with a sixth case: a build that answers health but fails a tool call after the switch ends with the old build serving and the failed version not retried. Proof: `console/docs/proof/r395-auto-update-rollback.md`.


### Opt-in project instincts, MCP tools and console API (ECC rollout point 4, R483)

- Add `console/agent-env-mcp-server/src/store/instincts.ts` and `src/tools/instincts.ts`: small structured project lessons (`id`, `projectId`, `trigger` max 200 chars, `action` max 500, `confidence`, `evidence` success/failure counts, `source` session/eval/manual, timestamps, `status` candidate/promoted). Double opt-in: `AGENT_ENV_INSTINCTS_ENABLED=1` (default off) plus explicit per-owner/per-project consent through the `instincts` MCP group (`instinct_save`, `instinct_list`, `instinct_toggle`, `instinct_review`, `instinct_delete`) or `POST /api/instincts/toggle`; while off nothing is saved or injected. Promotion is deterministic from evidence only, reusing `wilsonLowerBound`: at least 5 successes and a 95% lower bound above 0.5 promote; otherwise the record stays `candidate` and is never injected (4/0 is candidate, 5/0 promoted at 0.5655, 5/1 demotes at 0.4365). `context_optimizer` accepts `projectId` and adds only promoted instincts for the enabled project. Per-owner/project isolation, secret and personal-data redaction on write, real deletion, caps (20 per project, 100 per owner) with weakest/oldest eviction, hooks off by default, no network or LLM call in the save path, zero new dependencies. Console endpoints `GET /api/instincts`, `POST /api/instincts`, `POST /api/instincts/toggle` (`admin`), `POST /api/instincts/review` (`memory:read`), `DELETE /api/instincts/:id` (`memory:write`) use `requireScope`, `sendRedactedJson` and `Cache-Control: no-store`. Adds 5 tools in group `instincts` (397 tools in 53 groups, 400 entries; full 397, other profiles unchanged, version 0.1.75, thresholds and budgets unchanged). Updated `integrations/skill-catalog/README.md` rollout point 4 and usage, console docs, generated snapshot/surface/capability/facts/site artifacts, tests `console/tests/instincts.test.ts`, and proof `console/docs/proof/r483-instincts.md`.

## 0.1.75 - 2026-12-20

### Site automatic updates section

- Add one short lazy-loaded `#auto-update` section to the six-language site: automatic updates are on by default (`AGENT_ENV_AUTO_UPDATE=1`), check `LukaszZAtos/mcp-aio` `main` every 12 h, download an HTTPS tarball into its own folder, build it, test `/api/health` on a temporary port with its own state folder, switch the `current` link atomically, answer `/api/health` again and pass one real `task_list` call through `/mcp?profile=full` in 10 s, then restart (exit code 75). When anything fails the old version stays or comes back within seconds and state records `<reason>; old version kept`. A watchdog runs every 2 min with a 15 s base backoff and rolls back after 2 failed restarts. Show `mcp-aio update --status`, `mcp-aio update --rollback`, the console Settings, Automatic updates view and `GET /api/system/auto-update` (`admin` scope). State the current limits in plain sight: the production signing key is not configured (`release-public-keys.json` has 0 trusted keys, so the signed-manifest path is not active and a manifest without a trusted key is refused with `MANIFEST_KEY_UNKNOWN`), there is no npm release yet, and auto-update covers the Node/Docker console and `/mcp`, not the marketing site. Add the nav item in six languages. Generate the section data from `console/docs/auto-update.md`, `console/src/server/auto-update.ts`, `release-public-keys.json`, `docs/distribution.md` and the console locale with `scripts/auto-update-data.mjs` into `src/auto-update.generated.json`; the root build checks it before the build-id check and `verify:generated` checks the `site-auto-update` artifact (14 artifacts). Add Round 38 checks and two drift tests inside `console/tests/site-start-data.test.ts` (88 suites stay 88), refresh the six localized hero screenshots and manifest, and keep the section lazy. Initial JS closure is 286,095 B raw / 90,468 B gzip level 9 (11,932 B under the 102,400 B budget). No version bump, tool change, threshold change, publish, tag or workflow change. Proof: `console/docs/proof/site-auto-update.md`.

### Site agent skill section

- Add one short lazy-loaded `#agent-skill` section to the six-language site: a standard Agent Skill teaches an agent to connect with zero config (`https://mcp.zielu.uk/mcp?profile=gateway` over OAuth or `node console/dist-server/stdio.mjs --profile gateway`), start on the `gateway` profile (5 of 382 tools in 52 groups across 7 profiles) and find tools with `tool_search`, `tool_describe`, `tool_dispatch` and `code_mode_exec`. It shows the three real pickup paths: `.agents/skills/mcp-aio/SKILL.md` (6 hosts: Codex, Cursor, GitHub Copilot, VS Code, Gemini CLI, OpenCode), `.claude/skills/mcp-aio/SKILL.md` (Claude Code; Cursor also reads `.claude/skills` for compatibility) and `skill://mcp-aio/mcp-aio/SKILL.md` (Skills over MCP: `skills/list` plus `resources/read`, no file copy), notes the server build path `dist-server/skills/mcp-aio/SKILL.md`, states that pickup happens only in supported hosts with nothing to configure by hand, and links `console/docs/agent-skill.md`. Generate the section data from the repository with `scripts/agent-skill-data.mjs` into `src/agent-skill.generated.json`; the root build checks it before the build-id check and `verify:generated` checks the `site-agent-skill` artifact (13 artifacts). Add Round 37 checks and drift tests inside `console/tests/site-start-data.test.ts` (88 suites stay 88), refresh the six localized hero screenshots and manifest, and keep the section lazy. Initial JS closure is 285,816 B raw / 90,366 B gzip level 9 (12,034 B under the 102,400 B budget). No version bump, tool change, threshold change, publish, tag or workflow change. Proof: `console/docs/proof/site-agent-skill.md`.

### Agent skill for zero-config use

- Add the repository Agent Skill at `.agents/skills/mcp-aio/SKILL.md`, with an identical `.claude/skills/mcp-aio/SKILL.md` mirror for Claude Code. It teaches an agent to connect to `https://mcp.zielu.uk/mcp?profile=gateway` over OAuth or local stdio, discover tools with `tool_search`, understand profiles and tool groups, call tools and read results with `_untrustedContent` and retry safety, and use memory, skills and handovers across sessions. Hosts that scan project skill folders load it on launch.
- Publish the same bytes from the server as `skill://mcp-aio/mcp-aio/SKILL.md` through Skills over MCP, copy the file into `dist-server/skills/mcp-aio/SKILL.md` in the server build and Docker image, and document the install path in `console/docs/agent-skill.md`. Add `console/tests/agent-skill.test.ts` (run by `console/tests/playbooks.test.ts`) checking frontmatter, real tool names, profiles, commands, paths and served bytes. Add `.agents/**` and `.claude/**` to the CI path filters so skill-only changes run the pipeline. No version change, no new tool and no locale change. Proof: `console/docs/proof/agent-skill.md`.

### Agent skill clean-install proof

- Extend `console/scripts/clean-machine.mjs` to check the local tarball and installed package contain `dist-server/skills/mcp-aio/SKILL.md` matching the repository skill, and that the clean stdio server lists `mcp-aio` in `skills/list`, returns the manifest with the repository SHA-256 in `skills/get`, and returns the exact repository bytes in `resources/read` on `skill://mcp-aio/mcp-aio/SKILL.md`. Add a container file check for `/app/dist-server/skills/mcp-aio/SKILL.md` and its SHA-256 to `console/scripts/install-matrix.mjs` for the existing Host install matrix job. Version 0.1.75, 382 tools in 52 groups, 20 hosts, setup defaults, budgets and 88 suites stay unchanged. Proof: `console/docs/proof/r6-skill-clean-install.md`.

### Training evidence

- `skill_matrix_auto_assign_training` assigns a skill version for verification. Run a Dojo evaluation with the assigned version and agent, then refresh the matrix. A passing evaluation counts once. Assignments grant no tool permissions and produce no synthetic checkpoints, scores or optimization measurements.
- The Dojo history identifies older simulated swarm runs. Measurements exclude those runs. Existing historical proficiency scores are unchanged.

### Resource alerts and updates

- Simulated alerts cannot pause live tasks. Reassignment invalidates old pause controls. Expired alerts no longer count toward the active total.
- The updater builds the console from its npm lockfile, checks the candidate on loopback with isolated data and restores the fallback assets when a pending release fails to start.

## 0.1.74 - 2026-12-20

### Swarm simulation and project selection

- The console and `orchestrator_autonomous_swarm` now describe simulated rounds explicitly. A simulation saves round history without creating Dojo runs, signing peer reviews, changing path leases, publishing contracts or completing workstreams. Use the mode toggle to persist settings.
- Check previous swarm-generated completions against actual deliverables before relying on them. This release does not rewrite existing projects or historical runs.
- Unknown project identifiers return `PROJECT_NOT_FOUND`. Empty reports contain no invented rounds. Unmeasured metrics and missing run identifiers or verification receipts are nullable.

### Registry usage measurements

- Start new registry entries with zero pulls and outcomes. Manual reports now distinguish success from failure and send no invented timing or token measurements. Each optional metric has its own sample count.
- Keep existing aggregates. For older records without sample counts, the existing average retains the weight of the previous usage count.
- Resolve the console publisher from the signed-in caller and remove the default author from the form.

### Auto-update

- Retry npm installation once after a connection reset, DNS lookup retry or network timeout. Reuse the cache and reduce parallel downloads on retry. Integrity and build errors still stop the update.

### Personal tool pins

- Apply the configured minimum successful call count separately to each personal pin. One frequently used tool no longer enables pins for other tools below the threshold.

### Publishing registry skills

- Repeated publication of the current definition preserves reviews, version numbers and local approval timestamps. A conflicting local skill stops synchronization before the registry advances. A retry can finish an interrupted registry write without rewriting the same local revision.

### Dependency installation

- Opening the dependency map now previews the graph without installing skills. The separate install action checks that the preview still matches the registry.
- Check every requested root for missing instructions and cycles before writing. Leave local skills intact and never generate placeholder instructions for unknown dependencies.

### Registry review history

- Bind console reviews to the displayed revision. Replaying a review keeps its score and changelog stable. Publishing a new revision resets its review list and status to the registration defaults while retaining usage totals.
- Use the authenticated agent ID or console role for console reviews and require an explicit skill recipient in the coordination hub.

### Catalog refresh

- Display tools without waiting for the coordination hub. Show registry errors with a separate retry. Pull requires an explicit agent selection or an entered ID when the registry has no agents. Clear the selection when the agent disappears.

- Keep resource and prompt errors visible across tool catalog refreshes. Retry the failed read and ignore late responses from superseded requests. The browser regression runs with `node tests/catalog-refresh-browser.mjs`.

### Skill failure history

- Show a run error for legacy failed sessions when the trace includes the session start and every reported tool call succeeded. Keep explicit tool failures, incomplete traces, stored records and promotion decisions unchanged.

### Skill registry refresh

- Keep the requested status order and coalesce refreshes during a slow read.
  The registry remains readable without permission to list installed skills.
- Keep Polish query stopwords in the offline language data section.

### Console startup and server errors

- Honor AGENT_ENV_BIND_HOST during startup and background upstream checks.
- Validate server error translations against the runtime mapping. Restore the
  missing upstream storage error in all six languages.

### Automatic updates (R382)

Automatic updates are on by default and check `main` every 12 hours with no
configuration. A cycle now checks the tarball size and interrupted transfer,
and verifies the signed release manifest when one is published: canonical JSON,
tree digest, trusted Ed25519 key, commit, package versions, file hashes and
unlisted files, before build and before the `current` switch. A bad signature,
missing trusted key, half-downloaded archive or failed health check refuses the
update with one readable reason, keeps the old build active, logs the reason,
and writes `state.json` through a temporary file and rename. Added the root
`release-public-keys.json` registry (empty until the release key is added) and
`console/src/server/release-manifest.ts`. Settings help is updated in all six
languages. `console/docs/auto-update.md`, the README and operator runbook section
48 describe the current path. Proof with five local dry runs:
`console/docs/proof/r382-auto-update-dry-run.md`.

### RAG question matching

- Filter question words before normalization and after translation, keeping
  direct Jest searches available. Added bilingual no-match regressions.

### Concurrent benchmarks

- Share overlapping manual probes for the same provider revision and model
  within one console process. Empty selectors never start a full benchmark.
  Completed batches do not cache results for later measurements.

### Inference auto-monitor

- Refresh the report every five seconds while the tab is visible. Automatic
  monitoring no longer starts provider calls. The manual benchmark still
  probes up to two models per active external provider and can incur charges.
- Ignore older reports that arrive after a manual benchmark starts.

### Provider comparisons

- Calculate latency and throughput percentiles using the same nearest-rank rule
  as agent health. Keep inactive providers in history and exclude them from
  the fastest endpoint card. Empty history returns a null success rate.

### Inference monitoring and translations

- Show missing first-token measurements as unavailable. Historical estimates
  are omitted from TTFT averages. Throughput uses the full response duration.
- Restore 29 translation keys in the generator inputs for all six languages.

### Search overhead

- Separate search costs and next-step warnings by caller and stable session.
  Stateless requests with the same token share one schema savings estimate.
  Use distinct X-MCP-Session-Id values for clients sharing a token. Existing
  windows remain in aggregate reports until expiry.

### Next tool suggestions

Tool transitions and pending hints now follow each caller and session across
restarts. An unrelated error cannot mark another session's hint as missed.
The store keeps up to 64 recent sequences per history, subject to its byte
limit. Historical transition counts are preserved. A response that cannot
carry a hint no longer counts a global fallback as shown.

### Search attribution

Concurrent MCP callers and sessions can now select tools independently.
Stateless clients sharing a token can send a distinct X-MCP-Session-Id for
each conversation to keep the choices separate.

### Provider configuration changes

Changing the model, endpoint, credentials, headers or enabled state clears the
previous connection test. A late reply cannot replace a newer configuration's
test status or model list. Renaming a provider preserves its test. The console
keeps failed test messages visible when the provider list refreshes.

### Inference monitor

Empty text fails a provider ping. The latency monitor skips disabled, unconfigured
and built-in providers instead of writing simulated successes. The individual
Gemini connection test still works. A slow probe blocks additional timer ticks
in the same view. New samples use reported token counts when available and no
longer impose minimum token counts. Historical samples remain on disk. Outside demo mode,
baseline rows no longer affect the chart or its statistics.

### Gemini request deadlines

Gemini chat and structured JSON now honor the caller's timeout and cancellation
signal. Already cancelled requests stop before the SDK sends a completion.

### Workspace previews

Late file and snapshot responses no longer replace the current selection.
Restore and verification controls only appear for the selected snapshot.

### Shared task deletion

A delayed workspace refresh can no longer replace a newer task list or clear
the conflict notice after another agent changes a task.

The console now checks the task revision before deleting a shared task.
After a conflict it refreshes the list and asks the operator to review the
new state. MCP clients can pass `expectedUpdatedAt` from `task_list` with
`detail: full` to `task_remove`. The REST endpoint accepts the same query
parameter. Omitting it preserves legacy unconditional deletion.

## 0.1.73 - 2026-12-20

### Gateway self-use: grep paths, HTTP headers and test reports (R369)

`fs_grep` now reports match paths relative to the workspace or sandbox root,
so a subdirectory search returns `src/calc.mjs` (usable by `fs_read`/`fs_edit`)
instead of `calc.mjs`; parent, subdirectory and sandbox searches are covered by
boundary tests. `http_request` omits the repeated response `headers` on a 2xx
response with a body unless `includeHeaders: true` is passed; headers remain on
HEAD, empty bodies and non-2xx responses. `test_run` and `test_rerun_failed`
omit `explanation`, TAP `output`, `outputChars`, `truncated` and
`displayCommand` only on a structured passing run; failures, timeouts and
unstructured script runs keep them. The 33-call gateway proof drops from 15,576
to 12,643 characters (2,933 saved, 18.8%), including +105 characters for the
corrected grep paths. Tool names and counts (382 / 52), 88 suites,
`_untrustedContent` and gates are unchanged; no version bump, publish, tag or
force push. Proof: `console/docs/proof/r369-gateway-self-use-4.md`.

### Skill selection

- Dojo and `trace_optimize_prompt` now share approval checks and respect explicit version pins and opt-outs.
- Automatic runs check approval again before applying a queued skill. Invalid version suffixes no longer select an older snapshot.

### Skill imports

- The console API and MCP `skill_import` now require explicit `overwrite: true`
  to replace a different local skill. Repeating an identical catalog import
  preserves the existing timestamp, author and version.
- Downloads returning HTML or empty instructions fail before writing to disk.
  Entries without instructions or a download URL no longer create placeholders.

## 0.1.72 - 2026-12-16

### Better memory recall ranking (R359)

R359 raises offline recall on the frozen 40-question set with general,
deterministic ranking changes. The frozen set and its SHA-256, gate thresholds,
tool name/count (382 tools in 52 groups) and `memory_search` response shape are
unchanged. Ranking now uses BM25F-style body, title-path (`RAG_TITLE_WEIGHT =
1.5`) and markdown-heading (`RAG_HEADING_WEIGHT = 0.3`) fields with weighted
length normalisation; a same-file repeat penalty (`RAG_SAME_FILE_PENALTY =
0.72`); a short-quoted keyword-list penalty (`RAG_LIST_PENALTY = 0.65`);
section-boundary chunk trimming at markdown headings; a query-only Polish to
English base-word map and two general English synonym groups (`latest/recent/
newest`, `const/constant/define/defined/definition`) plus a dependency-free
light stemming backoff, all in `agent-env-mcp-server/src/store/rag-lexicon.ts`
with no network or model in the query path; deterministic tie-break ordering;
and a minimum score `RAG_MIN_SCORE = 0.12`. Recall@1 0.675 → 0.725, recall@5
0.875 → 0.925, median 64.0 → 54.8 ms, p95 80.7 → 72.7 ms on the same frozen
set. New assertions in existing `console/tests/rag-index-integrity.test.ts`
(88 suites stay 88) cover stable ranking, section trimming, PL/EN and synonym
matching, and the threshold boundary. Docs in `console/docs/memory-recall.md`.
Proof with before/after table and every recall@1 miss: 
`console/docs/proof/r359-memory-recall.md`. No version bump, publish, tag or
threshold change.


### Find a tool, profile or route fast (R352)

The console palette (`Cmd/Ctrl+K`) now searches tools by name and description
with fuzzy matching, plus client profiles, tool groups, routes, settings and
recent calls. Recently used results come first in their own group, every result
shows where it leads, and keyboard selection still uses arrows, `Enter` and
`Esc` with `aria-activedescendant` and a 32 px target size. Routes keep
`?view=<route>`; tools have stable links `?view=mcp-catalog&tool=<name>` (the
`?view=tools` alias also opens the catalog), with profile/group filters and
Copy link buttons in the header and tool detail. A shared `ListState` gives 42
views a one-sentence empty state with an action button and errors with a retry
button and no stack trace. New text ships in six languages (`i18n-build` 7823
keys, 0 gaps). New test `console/tests/console-find.test.ts`; proof and 18
captures in `console/docs/proof/r352-console-find.md` and
`console/docs/proof/r352-shots/`. No version bump, publish, tag or threshold
change.

### Memory save dedupe and contradiction supersede (R344 / T111)

`memory_set` now deduplicates near-identical facts offline and supersedes
contradicting ones, with no model and no network. A duplicate returns the
existing note id, updates its `updatedAt`, reports `action: "duplicate"` and
`duplicate: true`, and creates no second entry. A contradicting fact for the
same leading frame with a different value stores the new note and marks each
older contradicting note with `supersededBy`; old notes stay readable and are
never deleted. For the same key, the new fact gets a derived key (`<key>~2`,
`~3`, ...) and the old note stays at its key with `supersededBy` set.
`memory_search` hides superseded notes by default and takes
`includeSuperseded: true` to include them; compact and full hits carry
`supersededBy`. General threshold rules live in
`console/agent-env-mcp-server/src/store/memory-facts.ts` (duplicate multiset
Jaccard 0.85, copula/preposition frame boundaries) with no rules keyed on
specific text, ids or tool names. Tests in the existing `state` suite (88
suites stay 88) cover duplicates, punctuation/casing/order, contradictions,
same-key contradictions, different related facts, topic-only negative pairs
and exact threshold boundaries. Tool names and count stay the same; docs are
in `console/docs/memory-recall.md`. No version bump, publish, tag or threshold
relaxation. Proof: `console/docs/proof/r344-memory-dedupe-conflict.md`.

### Gateway call limits and log visibility (R345)

Code Mode counts concurrent requests against the same call limit and
reports them in start order. The optional `logLoss` field records clipped,
dropped and unserializable log entries. Truncation preserves emoji at the
cut boundary by dropping the entire character when it cannot fit.
See [the official-client comparison](docs/proof/r345-gateway-self-use-3.md).

### Cold-start headroom without moving the 675 ms limit (R349)

Profiled startup imports and moved work that the first request does not need
out of the startup path: all 56 tool registration functions now load from a
separate synchronous `tools.cjs` chunk on the first tool call, MCP Apps HTML
views load on the first resource read, the Cloudflare PDF/CSV exporter loads
on its route, the prompt-injection regex table compiles on the first sanitize
call, and `SnapshotStore` key/config setup runs on the first snapshot or
signing operation (the startup corruption scan stays). `tools.cjs` reuses the
startup bundle's Zod through `globalThis.__mcpAioZod`, so there is one copy.
Paired cold-start runs kept the 675 ms limit and cut the startup gate median by
42–153 ms depending on host load (498.26 → 345.06 ms on `228721ba`; 440.29 →
398.06 ms on final base `0f788721`). RSS after start fell from about 125 MB to
108 MB, and all 7 context prefix hashes stayed identical to the committed
table. The startup gate p95 at 50 clients improved in every paired run; the
separate benchmark's p95 was noisy (162.99 → 174.52 ms in the final-base run,
152.84 → 135.22 ms earlier), still far below its 1000 ms limit. First lazy
tool calls took 7.4–213.3 ms, well below the 15 s tool timeout. Checks were added to the existing `tests/lazy-tools.test.ts` (88 suites
stay 88) and failed on the baseline before passing. No version bump, publish,
tag, tool change, threshold change or workflow change. Proof:
`console/docs/proof/r349-cold-start-headroom.md`.

### Gateway schema, code mode and search cuts (R345 retry)

`tool_describe` now removes schema description sentences that only repeat
`minLength`, `maxLength`, `minItems`, `maxItems`, `minimum` or `maximum`, and
drops a description that had no other meaning; `fs_write` description drops
from 1,084 to 960 characters and the schema keywords stay. `code_mode_exec`
puts a single `mcp.call` result at the top level with one `ok`, `isError` and
`data` (or `text`), omits `result` and omits `calls` when only one call ran;
two or more calls keep `calls`, and other script returns keep `result`.
`tool_search` applies a general 75% relative score cutoff, drops weak matches
that only filled the limit, and reports `dropped` when it shortens the result;
boundary tests cover just above and just below the cutoff. No rule is keyed
on query text, tool names or ids. The two `tool_search` regression queries
shorter than the limit are covered, `_untrustedContent` stays, and the 12-call
proof drops from 7,807 to 5,245 characters. Tool names and counts (382 / 52),
descriptions checked by gates, thresholds, conformance baseline and workflows
are unchanged; 88 suites stay 88, and the proof file keeps the earlier R345
T106 log/concurrency checks. Proof:
`console/docs/proof/r345-gateway-self-use-3.md`.

### SDK 2.6.1 upgrade blocked (R347)

R347 stays on `@modelcontextprotocol/client` and `/server` `^2.6.0`. The npm
registry latest tag is 2.6.0, and 2.6.1 answers `E404` for `client`, `server`
and `core`. GitHub lists 2.6.1 only in the open Version Packages PR `#3380`
(`changeset-release/main`), with no 2.6.1 tag or release. Both manifests and
lockfiles are unchanged, so no delayed-setup test, measurement or threshold
rerun was possible. The blocker and reopen steps are in
`docs/proof/r347-sdk-2-6-1.md`; `docs/sdk-2.6-readiness.md` records the same
state. No version bump, publish, tag, tool change or threshold change.

### Console look pass follow-up (R327b)

Closed the open items from R327. Overview at 1440 px: the grouped-tools table splits into two side-by-side columns at `xl` and the recent runs, reflections, MCP client configuration and diagnostics share one right column, so the blank right column under diagnostics is gone; below `xl` the table stays one scrollable column. Five views outside the R327 scope at 375 px now fit without clipped content: the orchestrator analytics scope switch wraps, the approvals policy header actions wrap, the benchmark dataset detail wraps (`AutomatedBenchmarkingSuitePanel`), the graph diagram sits in a horizontal scroller with a 760 px minimum canvas (`D3FactSkillGraph`, `GraphMemoryView`), and the cost-attribution summary, agent role, workflow name, vault metadata and memory excerpt wrap instead of truncating in `CostAttributionVaultView`. Memory fusion D3 labels show up to 34 characters; keys longer than that keep the prefix, but truncate from the front when another key shares a prefix of 12 or more characters, so keys that differ at the end stay readable. The full key stays in the node tooltip, inspector and accessible name. Data-table controls under 32 px (approvals auto-remediation and policy selects, agent-efficiency action, MCP fleet tool name and trace buttons, skill-matrix auto-assign, costs sort headers, memory history key link) now have a 32 px minimum height. No new UI string, locale, palette, theme, threshold, server request path, workflow, version or test change. Proof: `console/docs/proof/r327b-console-look-rest.md` with before and after captures under `console/docs/proof/r327b-shots/`.

### Close registry contract U2 and U3 offline (R343)

Extended the R340 hosted-probe contract rows in `console/tests/server-card.test.ts` (suite count stays 88). U2 now uses a fake registry response source (429 with `Retry-After`, 429 HTTP-date, 429 without `Retry-After`, 503, 408, 4xx matrix, 200) with an injected clock and sleep hook: `Retry-After` is honoured without real waiting, the attempt cap is 3, 400/403/404/425 are not retried, and a 200 on retry returns once without looping. U2 found a real gap: `425` was in the retryable HTTP status set; `console/agent-env-mcp-server/src/lib/resilience.ts` now retries only 408/429/5xx among those statuses and accepts an optional test clock/sleep with production defaults unchanged. U3 adds offline transport tests using injected DNS and transport: non-https rejected, custom port rejected because the registry contract allows only a DNS host on port 443, private DNS answers rejected, pinned public address passed to the transport, https-to-http redirect rejected before the next hop, unknown host gives a clear `could not be resolved` error, and TLS failure gives `REGISTRY_TRANSPORT_ERROR` with no certificate or resolver detail. `console/agent-env-mcp-server/src/lib/ssrf.ts` adds the opt-in `registryProbe` guard and transport test hook; existing `web_fetch`/`http_request` behavior is unchanged. No live registry call, network test, new tool, tool count change (382 / 52), dependency, threshold, workflow or version bump. Proof: `console/docs/proof/r343-registry-contract-u2-u3.md`; the R340 table is now 13 verified and 1 unverified (U1, D30).

### Hostile git repository config paths closed (R336)

Audited every git command the server runs and every repository-owned setting
that can reach it. Added `testR336GitHostileConfigPaths` to the existing
`console/tests/execution-security.test.ts` suite (88 suites stay 88) with 17
rows, one per path, each on a temporary hostile repository. Before the fix 7
paths reproduced: `core.fsmonitor` through `verify_diff_review` and
`verify_repo_secrets_hygiene`; `credential.helper` and per-URL credential
config during push; `core.sshCommand` and `GIT_SSH_COMMAND`; `url.*.insteadOf`
and `url.*.pushInsteadOf` redirecting the push and token to another host;
`remote.origin.receivepack` running a script on push; and
`remote.origin.pushurl` redirecting the push. Fixes: `LOCAL_GIT_SAFETY_ARGS` in
`console/agent-env-mcp-server/src/git/service.ts` now also sets
`core.sshCommand=false`, `credential.helper=` (clears repository and per-URL
helpers), `protocol.allow=never` with http/https/file allowed, and
`remote.origin.uploadpack=git-upload-pack`; the R329 signing flags stay. The
git calls in `console/agent-env-mcp-server/src/tools/verification.ts` now use
the same safety args and clean env, and its diff passes `--no-ext-diff
--no-textconv`. `PullRequestService` refuses non-http(s), non-file remotes and
refuses a push URL rewritten to a different http(s) host or redirected from a
local remote, and pushes with `--receive-pack=git-receive-pack`. The other 10
rows did not reproduce and keep their negative tests. No tool, count, schema,
threshold, workflow, version bump or past proof changed. Proof:
`console/docs/proof/r336-git-hostile-config-paths.md`.

### Registry ledger with hash chain (R342)

Added `console/scripts/registry-ledger.mts`, an offline append-only JSONL
ledger at `console/docs/registry-ledger.jsonl` for registry touches and their
evidence. Each entry has `ts`, `kind`, `server`, `version`, `state`,
`evidenceHash`, `prevHash` and `hash`. `hash` is SHA-256 of the canonical six
entry data fields without `prevHash` and `hash`; `prevHash` chains entries and
is `null` on the first entry. Commands are `append --input <file.json>`,
`verify` and `report` (counts, verified/unverified, last entry per server,
head hash), with optional `--ledger <path>`. Input accepts only the six data
fields and an evidence SHA-256, so raw evidence, tokens, emails and secrets
are rejected and never stored. Tests cover append+verify, an edited entry,
a deleted middle entry and two identical runs in the existing release-manifest
suite, so the suite count stays 88. Reading and chain-break recovery are in
`console/docs/registry-ledger.md`. No tool, count, threshold, workflow,
version bump or new dependency. Proof:
`console/docs/proof/r342-registry-ledger.md`.

### Skills on SDK 2.6 server extension (R341)

Moved `@modelcontextprotocol/server` and `@modelcontextprotocol/client` from
`^2.4.0` to `^2.6.0` in `console/package.json` and
`agent-env-mcp-server/package.json`; both lockfiles now resolve 2.6.0.
`SkillsExtension` is declared through `new McpServer(..., { extensions })`:
`agent-env-mcp-server/src/lib/skills-extension.ts` exports
`createSkillsExtension`, and `runtime.ts` adds it after the custom Tasks/Events
extensions. The deprecated `extension.attach(server)` call and its wrapper
are gone. Skills behavior is unchanged: same published skills, descriptions,
size limits, frontmatter validation, digests, cache hint and one
`skill://{+path}` template (the doc now matches it).
`tests/skills-extension.test.ts` now scans all `src/` trees for `attach(` and
checks `extensions` conformance, duplicate-extension failure and one template.
SDK 2.6 adds `Mcp-Name` enforcement for
`events/poll|stream|subscribe|unsubscribe` (`400 -32020` on missing or
mismatch); the Events test covers it, and `docs/transport-conformance.md` and
`docs/skills-over-mcp.md` describe the upgrade. `Mcp-Param-Tool` validation is
unchanged. No version bump, tool change, threshold change, publish or tag.
Proof: `console/docs/proof/r341-skills-sdk26.md`.

### Registry hosted-probe offline contract tests (R340 / T97)

Added a table-driven offline contract for the registry v1.8.37-v1.8.40 hosted-probe handshake to the existing sweep suite in `console/tests/server-card.test.ts` (suite count stays 88). The 14 rows cover the initialize request shape and headers, request and response content types (JSON or SSE, wrong type refused), the 1 MiB per-RPC body cap and 32 KiB response-header cap, the initialize result and session header checks, `MCP-Protocol-Version` and session reuse, HTTP 202 with an empty body for `notifications/initialized`, a non-empty `tools/list` with object input schemas, no tool execution, the 6 s probe timeout without retries, and negative paths for an oversized answer, a slow answer, a wrong content type and a missing handshake header. One row found a real handler gap: a sessionful legacy request without `MCP-Protocol-Version` used to fall back to 2025-03-26 and answer 200; `console/server.ts` now answers 400 (`-32000`) for that sessionful request while the stateless legacy default stays unchanged. No live registry call, new tool, tool count change (382 / 52), dependency, threshold, workflow or version bump. Proof: `console/docs/proof/r340-registry-hosted-probe.md` (11 contract points verified offline, 3 unverified with reasons named).

### Fixed memory recall regression gate (R339 / T105)

Added a fixed regression gate around the R332 frozen 40-question measurement
set (same set, hash `c625de1d…5758c`, unchanged). Thresholds live in one file,
`console/scripts/memory-recall-gate-config.json`: RAG recall@1 >= 0.65,
recall@5 >= 0.85, median latency <= 250 ms, p95 <= 400 ms.
`console/scripts/memory-recall-eval.mts` now has `--gate` (exit 1 and names
every broken metric; default no-flag measurement stays exit 0) and
`--gate --report=<file>` to evaluate a saved or artificial report without
running queries. Added gate exit-code tests in
`console/tests/rag-index-integrity.test.ts` (88 suites stay 88), using
artificial reports and no wall-clock timing: each broken threshold exits 1 and
a result exactly at all thresholds exits 0. Added the `Memory recall gate`
step to the existing CI `Operator console` job (no new workflow) and documented
measurement, gate and failure steps in `console/docs/memory-recall.md`. No
version bump, publish, tag, threshold relaxation, dependency or workflow
change. Proof: `console/docs/proof/r339-memory-recall-gate.md`.

### Site deploy job and Page against the repository wait (R337)

`Site version` now has a `Deploy production site` job on a push to `main`: it
builds the root site, stages the Worker module, client assets and manifest, and
calls `scripts/deploy-site.mjs`. The job stops with a clear log because the
repository has no Freebuff Sites credential: `GITHUB_TOKEN` is scoped to this
GitHub repository (`contents: read`) and lacks Freebuff Sites production deploy
permission for site `3f6b2c1a-9d4e-4b7a-8c21-5e0d9a7b4c63`; no new secret was
added. `Page against the repository` now waits for that deploy job of the same
commit (`needs: deploy` with `if: always()`) before its single-fetch comparison,
so a push no longer fails in the short pre-deploy window while a real live
mismatch or a missing `mcp-aio-build` meta tag still fails. `console/docs/site-deploy.md`
now records how deploy runs today, with repository and Sites-history evidence,
and `scripts/check-site-build.mjs` has an opt-in `--wait-for-live` mode for the
post-deploy check. No site design, page content, tool, count, threshold,
Lighthouse budget, version or past proof changed. Proof:
`console/docs/proof/r337-site-deploy-follows-main.md`.

### Gateway self-use fixes, second round (R338)

Driving `/mcp?profile=gateway` with the official client again found five
remaining output and logging problems; all five are fixed. `code_mode_exec`
no longer returns each `mcp.call` result twice: structured results keep `ok`,
`isError` and `data`, the JSON `text` mirror is dropped when `data` is present,
and plain text still returns `text` when there is no structured data. `fs_read`
on a missing path now gives a path hint (list the directory with `fs_list`
and check the scope) instead of the id hint; id errors keep the id hint. A
`tool_search` or `tool_describe` hit drops `whenToUse` when it only repeats the
description and keeps it only when it adds a real condition; `whenToUse` is
optional in both output schemas. `fs_read` line counts match reader lines: one
trailing newline ends the last line instead of adding an empty line, an empty
file has 0 lines, and explicit range reads keep the line-slice form. A failed
`tool_dispatch` now gives one error log record: the inner dispatched failure
is a `warning` and shares the outer trace id through a child span.
Measured with the same 12 official-client gateway calls: 11,597 -> 9,296 bytes
(-2,301, -19.84%). Code-mode calls 8-10 fell 3,885 -> 2,417 bytes (-1,468);
the three `tool_search` calls fell 2,320 -> 1,709 bytes (-611); the missing
path response fell 251 -> 241 bytes. No tool name, count, description,
threshold, conformance baseline, workflow or dependency changed. Generated
snapshots and cost docs were refreshed (gateway schema 2,525 tokens, full
186,561). Proof: `console/docs/proof/r338-gateway-self-use-2.md`.

### Fetch response body cap at 5 MiB while streaming (R335 / T95)

Added a 5 MiB (5,242,880-byte) encoded response-body cap to the pinned fetch path in `console/agent-env-mcp-server/src/lib/ssrf.ts` (`MAX_RESPONSE_BYTES`, `ResponseTooLargeError`). `requestPinned` now counts raw streamed bytes before storing each chunk, drops the chunk that crosses the cap, destroys the response and request, and rejects with `RESPONSE_TOO_LARGE` while the body is still arriving. `web_fetch` and `http_request` return that code with a hint naming the cap and a smaller/range request; `http_request` keeps secret redaction. No decompression, new dependency, tool-schema change, tool count change or threshold move; the existing 64 KiB cap and other limits stay unchanged. Proof: `console/docs/proof/r335-fetch-response-cap.md`. A local 5,308,416-byte response was fully accepted before the fix and is refused after it; a 16 MiB chunked stream stops at 5,308,416 bytes sent before the upstream sees the close, and a response exactly at 5,242,880 bytes still succeeds. Focused resilience test failed before the fix and passes after it; `npm test`, `npm run lint`, `verify:docs` and `check:facts` pass. D35 was approved as option A.

### Multi-architecture container image with a size budget (R333)

The `Console container image` CI job now builds `console/Dockerfile` with
`docker buildx` for `linux/amd64` and `linux/arm64`, publishes both under one
manifest list tag in a local registry inside CI (never a public registry), and
runs the same smoke checks on the arm64 variant under QEMU: health `healthy`,
`/api/health` 200, `/mcp` 401 without a token, and `doctor --container` counts
matching `src/facts.ts` (0.1.72, 382 tools, 52 groups, 20 hosts, 6 languages,
cache on). The job fails when either platform image exceeds the size budget
of 85,000,000 bytes (85.0 MB), recorded in `console/docs/doctor.md`.
Measured in real CI: the baseline image was 89,828,367 bytes (89.83 MB, 12
layers); after removing the `chmod -R a-w /app` copy-up layer, merging
`mkdir`/`chown` into the pre-warm step, and removing runtime source maps from
`dist-server`, the amd64 image is 76,846,836 bytes (76.85 MB, 11 layers) and
the arm64 image is 76,551,090 bytes (76.55 MB, 11 layers). The base
`node:24-alpine` layer dominates at 57.67 MB. The warm compile cache path
`/cache/node` stays. No version bump, no count, threshold, startup gate,
conformance baseline, past proof, new workflow or new dependency changed.
Proof: `console/docs/proof/r333-multiarch-image.md`.

### Knowledge store measured on 40 real questions (R332 / T101)

Added a frozen 40-question evaluation set in
`console/docs/eval/memory-recall/` (10 tool, 10 doc, 8 constant, 6 proof,
6 memory-note questions; SHA-256 `c625de1d…5758c`) and
`console/scripts/memory-recall-eval.mts`. First result, published unchanged:
RAG recall@1 0.375, recall@5 0.725, median 1051.293 ms, p95 1131.624 ms;
`tool_search` recall@1/@5 0.9/0.9, median 13.113 ms, p95 20.920 ms. Changed
only the RAG query path and ranking in
`console/agent-env-mcp-server/src/store/rag.ts`: code-aware tokenization
(split camelCase and `_ . / -`, plural and `max`/`min` normalization),
query-side stopwords, a parsed/tokenized index cache keyed by file
`mtimeMs:size`, and bounded trigram rerank over the top 160 lexical
candidates. Second run on the same frozen set: RAG recall@1 0.675, recall@5
0.875, median 68.634 ms, p95 87.118 ms; `tool_search` unchanged at 0.9/0.9.
Added the failing-then-passing natural-language identifier test and the
workspace-file refresh test to the existing `rag-index-integrity` suite (88
suites stay 88). No new tool, dependency, threshold, workflow or version
change. Proof: `console/docs/proof/r332-memory-recall.md`.

### Hostile repository gpg.program execution blocked (R329)

Audited the December 2026 MCP reference-server advisory classes against our
own git, filesystem, sandbox and fetch code. One class reproduced: a hostile
workspace repository with `commit.gpgsign = true` and `gpg.program = <script>`
in `.git/config` made `git_commit` run the script. The shared local git safety
flags now pass `-c commit.gpgsign=false -c tag.gpgsign=false`, so signing
cannot start a repository-defined program. Symlink and path traversal,
argument injection, fetch redirect/scheme escape and repository `core.worktree`
already refused the hostile inputs. Tests were added to the existing
`execution-security` suite (88 suites stay 88); no tool name, schema, count,
threshold or workflow changed. Proof:
`console/docs/proof/r329-december-advisory-audit.md`.

### Round 32 research and next-stage plan (R328)

Added `console/docs/research/round32-2026-12.md`: round 31 is 5/5 on main at `296e3918` (including R321/T92 compressed request bodies), fresh KPI measurements (cold start 600.34 ms CI median, p95 startup gate 198.24 ms and speed bench 171.98 ms, 7 matching prefix hashes, 382 tools in 52 groups, 88 suites, 20 hosts, 6 languages, 26/26 checks green), source-checked SDK 2.6.0, registry v1.8.37–v1.8.40, reference-server advisories and SEP-3609/3635/3646 status, and the next task plan (T95/R335 fetch response cap, T96/R336 git hostile-repository tests, T97/R340 registry hosted-probe tests, T98/R341 SDK 2.6.0 Skills migration plan under D34, T99/R342 registry ledger). R-number reconciliation: R331–R333 (T100–T102: gateway self-use, knowledge recall, multiarch image) and R337–R338 (T103–T104: site deploy follows main, second gateway self-use round) stay with in-flight parallel work; the round 32 plan first moved to R335–R339 and unstarted T97–T99 then moved to R340–R342 with T95–T99 unchanged (R335 landed, R336 in flight). No code, dependency, publish, version, threshold or surface change; D34 decided B (stay on SDK 2.5.0, migration remains a plan) and D35 approved A (5 MiB streaming response cap, existing 64 KiB cap unchanged).

### Container doctor and health check (R330)

The console image now proves its own state. `console/Dockerfile` uses
`HEALTHCHECK` with `node bin/healthcheck.mjs`: a short probe (1 s per request,
3 s Docker timeout) of `/api/health`, with a 401 from `/mcp` without a token as
fallback proof that the process answers when auth is on. The health route stays
open with auth on. `doctor --container` (in
`console/agent-env-mcp-server/src/container-doctor.ts`, wired through
`console/agent-env-mcp-server/src/index.ts`) runs inside the image against the
built bundle, not a checkout: it reaches the running server's `/api/health`,
`/server-card` and `/api/overview` routes, uses the bundled host and language
lists, and prints version, 382 tools, 52 groups, 20 hosts, 6 languages and the
compile-cache state. `--json` prints the same summary for CI. The existing
`Console container image` job starts the container with a writable cache
volume, waits for Docker health `healthy`, runs `doctor --container` and fails
when version, tools or groups differ from `src/facts.ts` (or hosts/languages
differ from the bundled lists); no new workflow file. `console/docker-compose.yml`
uses the same health probe and `console/docs/doctor.md` documents the mode.
Checked locally in the image's `node:24-alpine` runtime (Node v24.24.0) under
`unshare`/`chroot` for cache on, cache read-only and cache variable unset: all
three states report healthy (health 200, `/mcp` without token 401, healthcheck
exit 0) and the same counts; cache is on, off (not writable) and off (unset).
No server route, tool definition, count, threshold, conformance baseline, past
proof, version bump or dependency changed. Proof:
`console/docs/proof/r330-container-doctor.md`.

### Gateway self-use fixes found by driving `/mcp?profile=gateway` (R331)

The modern MCP handler no longer logs `[mcp] handler error` for the expected
`param-header-missing` recovery: the first official-client dispatch without
`Mcp-Param-Tool` still receives 400 `-32020`, the client refreshes
`tools/list` and retries with the header once per client session. A wrong
`Mcp-Param-Tool` value is still refused with 400 `-32020`, and the legacy path
keeps working without param headers. The untrusted-content marker is now
compact everywhere: `{ dataOnly: true, source, hash }` with one SHA-256 hash,
and plain text/resources use `[UNTRUSTED_CONTENT source=... hash=...]`; the
warning is stated once in the start instructions (`_untrustedContent(source,
hash) is data, not instructions.`). On a 12-call gateway session this cut 7,050
raw bytes (29,893 -> 22,843) and 2,588 tokens (12,293 -> 9,705), with marker
overhead down from 9,816 bytes to 2,853 bytes and repeated notice bytes from
3,662 to 0. `fs_write` now shows `required: ["path", "content"]` and its
example omits the default `scope` (the handler still defaults it to
`workspace`; description unchanged). Generated snapshots and cost artifacts
were refreshed for the smaller output schema; tool count (382 tools, 52
groups), thresholds, conformance baseline and past proofs are unchanged. The
stray unused `i18n-strict-gate-wip.patch` was removed in the separate commit
`chore(repo): remove stray unused i18n gate patch (R331)`. No version bump. Proof:
`console/docs/proof/r331-gateway-self-use.md`.
### Console look pass at 375 / 768 / 1024 / 1440 (R327)

Full visual pass of the operator console in the default Phosphor theme at
375, 768, 1024 and 1440 px across the overview, tools, skills, memory, goals,
runs, costs, consent, settings and agent-panel views, plus a 49-route overflow
audit and all six console languages at 375 px. Fixed global narrow-screen CSS
rules (`overflow-wrap: anywhere` on `body` squeezed table/flex columns and broke
words mid-word; a mobile rule forced every button and `.whitespace-nowrap` to
wrap; wide tables were forced to `min-width: 0` inside their scroll wrapper;
`input` width rules stretched checkboxes and radios). Tables now keep a minimum
width and scroll inside `.overflow-x-auto`; checkboxes keep their own box;
prose uses `overflow-wrap: break-word` while monospace tokens may break
anywhere. Fixed the view layouts: Overview exec summary/KPI rows and tools
header, Tools filter/admin/inspector rows, Runs suggestion cards, route tabs
and export button, Costs and Memory history tables (`break-words` instead of
`break-all`), Memory D3 graph (scrollable instead of shrinking to an unreadable
dot; namespace directory moved below the main grid as cards), Agent panel scope
labels, Settings and mobile-menu close buttons (32 px / 36 px), notification
toasts, and Workspace tab labels in long translations. No new UI strings, no
locale change, no palette/theme rename, no server, threshold, conformance,
workflow or site change, no version bump. Proof:
`console/docs/proof/r327-console-look-pass.md`.

### Registry sweep rules and offline tests for v1.8.40 (R324 / T93)

Updated the offline registry-sweep checks in
`console/tests/server-card.test.ts` (10 named cases, suite count stays 88) and
the hosted-sweep docs (`console/docs/discovery-readiness.md`,
`console/docs/discovery.md`) to registry v1.8.40: explicit approval of verified
findings with ten-minute approval and signed-discovery freshness, the latest
complete signed run within eight hours, exclusion of coverage-only and
individual-review findings, and the `websiteUrl` manual-setup review path for
missing packages (including unavailable/skipped page checks, confirmed malware
still held, and bounded anonymous HTTPS page reads). The query-string
`server.json` remote stays ineligible and `/mcp` stays auth-protected (401).
No publish, live registry call, server, identity, threshold, conformance
baseline or workflow change; D29/D30/D33 stay open. No version bump. Proof:
`console/docs/proof/r324-t93-registry-rules.md`.
### Build identity: checked and fresh on main (R322)

R319 had already regenerated `src/build-id.ts` to `a568cdd8f29df048` from tree
`6086a2e3`, replacing the stale `ddc5ec48cf60c2cd` seen on the R315 push (R320
and R317 moved the site inputs in between). R323 (`efd689d0`) then changed
site source files and regenerated the id to `ce8fa0ae3d08012d` in the same
commit. On the final tree R322 ran `node scripts/build-id.mjs --write`: the id
was already present and `node scripts/build-id.mjs --check` passed. `bun run
build` and the console `site-structured-data` test pass, so `Root site` and
`Operator console` have the matching build identity. No source, test,
workflow, threshold, token hash or scan report change by R322. Proof:
`console/docs/proof/r322-build-id-refresh.md`.

### Start-up compile cache in the console image (R325)

The console Docker image now ships the R317 V8 compile cache. `console/Dockerfile`
sets `NODE_COMPILE_CACHE=/cache/node` and pre-warms it at build time with
`console/bin/prewarm-cache.sh`: the built server starts once with a temporary
home and no token, flushes the cache at listening, writes an empty `.prewarmed`
marker and stops. A failed pre-warm removes the cache directory and does not
fail the build. `console/docker-compose.yml` keeps the root filesystem
read-only and mounts a named `mcp-aio-cache` volume at `/cache`, seeded from
the image on first use. `console/bin/entrypoint.mjs` checks the directory,
marker and write access before the server starts; on a missing, unwritable or
read-only cache it logs one line and starts the server without the cache. It
also prunes cache subdirectories that do not match the running Node version.
With `NODE_COMPILE_CACHE` unset the entrypoint makes no file access, so the
default startup path is unchanged. The cache holds compiled code only, never
tokens or state.

Measured on this VM in the image's `node:24-alpine` runtime under `unshare` and
`chroot` (10 runs each; no Docker daemon here): median cold start to the first
`initialize` answer 431.40 ms with the pre-warmed cache vs 533.38 ms without,
a saving of 101.98 ms at the median and 164.53 ms at p95. Cache size in the
image: 9 files, 2,026,900 bytes (1.93 MiB; 2.0 MB on disk) plus the empty
marker. A read-only cache mount starts normally (HTTP 200 `initialize`) and
writes nothing. No version, threshold, startup gate, conformance baseline,
server code or past proof changed. Proof:
`console/docs/proof/r325-docker-compile-cache.md`.
### Site: full-page look pass after round 30 (R316)

Fixed the flaws from the full-page pass in EN and PL at 375, 768 and 1440 px:
added the missing `discovery` and `feedback` group names to the catalogue in
all six languages (52 of 52 groups, 385 group entries), stacked the savings
stats on phones, made the pricing estimate fields full width on desktop so
the profile select no longer clips, fitted diagram text to its card in all six
languages (ConsentTrace and AgentLoop), stopped source paths from breaking
mid-word, added a tablet rhythm step at 768–1023 px and balanced the CTA
paragraph wrap. Palette, Retro terminal look, six languages, lazy chunks and
generated facts are unchanged. No new dependency, section, server code, test,
threshold or workflow change; no version bump. Proof:
`console/docs/proof/r316-site-polish-pass.md`.

### Compressed request bodies: one answer on every route and build (R321 / T92)

Replaced the Express JSON/form body parsers in `console/server.ts` with one
bounded streaming parser (`parseRequestBody`) that supports
`Content-Encoding: gzip`, `deflate` and `br` on modern `/mcp`,
`/mcp?profile=gateway`, legacy SSE, the console API and OAuth form routes.
Unsupported encodings get `415 UNSUPPORTED_CONTENT_ENCODING` with a hint naming
the supported encodings; corrupt streams get `400 INVALID_CONTENT_ENCODING`;
decompressed bodies over 1 MiB (JSON) or 64 KiB (form) stop streaming and get
`413 REQUEST_BODY_TOO_LARGE` before buffering above the cap. Dynamic responses
stay uncompressed and leave compression to the proxy. No tool, schema, count,
threshold, conformance baseline, workflow or UI change; suite count stays 88.
Test section 16 in `console/tests/transport-conformance.test.ts` covers both
builds and both transports. Proof:
`console/docs/proof/r321-t92-compressed-bodies.md`.

### Identity preflight: allowlist known D29 gaps and block again (R318 / T91)

`console/scripts/sweep-identity-preflight.mts` now passes (exit 0, dated WARN
list) only when its disagreements equal the exact six-entry D29 allowlist in
`console/scripts/sweep-identity-allowlist.mts` (D32-A). A new field, a changed
value or a fixed gap still in the allowlist exits 1 and names the decision.
Removed `continue-on-error: true` from the `Identity and sweep preflight` job
in `.github/workflows/ci.yml`, so the job blocks again on every push. No
identity, version, publish, auth, tool, threshold or conformance baseline
change. Added allowlist test cases to `console/tests/server-card.test.ts`
(suite count stays 88). Proof:
`console/docs/proof/r318-t91-preflight-green.md`.

### Accept the localization change and refresh prefix hashes and token tables (R320)

Accepted the R314 localization change and refreshed the recorded context-cost
numbers from the current tree. Regenerated
`console/scripts/context-cost-prefix-hashes.json` with
`npx tsx scripts/context-cost-check.mts --live --write-hashes`, regenerated
`console/docs/proof-agent-ux/tasks.json` and `tasks.md` with
`npm run eval:task-cost`, and regenerated the site cost and calculator evidence
with `node scripts/check-facts.mjs --write`. Updated the README profile table,
`console/docs/context-cost-model.md`, `console/docs/tool-search-quality.md`,
the measured facts and the calculator test expectations through the same
sources. No version bump, no profile change, no threshold or workflow change.
The R314 proof now records the byte and token drift table. Proof:
`console/docs/proof/r314-no-polish-leftovers.md`.

### Local generated-truth check before a push (R319 / T94)

New `npm run verify:generated` (`console/scripts/verify-generated.mts`) runs
the read-only freshness check for every committed generated artifact and
prints one line per artifact: fresh or stale, with the command that fixes it.
It covers the security scan report, `capability-map.md`, the site facts files,
the `tools/list` snapshot, the context-cost report and `src/build-id.ts`. It
never rewrites a tracked file and exits 1 on any drift. Added `--check` to
`console/scripts/dependency-scan.mts` so the scan report is checked without
rewriting it, documented the command in `console/docs/contributing.md` section
6 and added it to the `Dependency and surface scan` CI job (about 9 s). On the
`dfe8479f` base the command found the security scan report stale (files
325->329, medium 90->91) and `src/build-id.ts` stale; both are refreshed here.
The context-cost drift from R314 was refreshed on main by R320 in parallel; the
rebased tree keeps R320's values and reports all 6 artifacts fresh. No
threshold, conformance baseline, tool surface, version or past proof change.
Proof: `console/docs/proof/r319-t94-local-generated-truth.md`.

### Hosts: one-command config coverage guard, doctor coverage and docs (R313)

All 20 hosts in `SETUP_HOSTS` already had a `config <host>` entry in
`CONFIG_HOSTS` and in the legacy `HOSTS` table on main, plus a page in
`console/docs/hosts/`, so no host gained a config. Added a drift check to
`console/tests/host-smoke.test.ts`: every host id must have both config entries,
a rendered remote and local snippet with the `gateway` URL, a token variant
that keeps only an environment reference, and a host page that names
`config <host>` and links a vendor source. Fixed the Cursor remote entry to drop
the `type` field Cursor does not read (`config-snippets.ts` and `hostconfig.ts`,
root and console copies). Added a `## One-command config` section to the 14 host
pages that did not name the generator command. `doctor` now always prints a
`host coverage` line and adds `hostCoverage` to `--json` (20/20 config entries,
20/20 host pages, 0 documented only); a documented host without a config entry
is a warning, never a failure. No server behaviour, host list, threshold,
conformance baseline, site or console UI change. Proof:
`console/docs/proof/r313-config-all-hosts.md`.

### No Polish labels left when English is selected (R314)

Fixed the 5 places where Polish labels reached English-facing output or shipped
catalog data. `capability_lookup` now returns `statusLabel` in the request
language (`?lang=` then `Accept-Language`, English default) using the existing
six-language status map in `product-i18n.ts`; Polish keeps
`pełne/częściowe/brak`, English uses `full/partial/none`, and the same labels
follow for German, Spanish, French and Ukrainian. Removed the Polish enum from
`discovery.ts` `outputSchema`, regenerated `capability-map.md`, refreshed
`tools-snapshot.json` and updated `console/README.md`. Added a leak-scan
regression in `console/tests/capabilities.test.ts` that scans English and other
non-Polish `capability_lookup` output, generated map, shipped tools snapshot
and status labels for Polish-only diacritics and common Polish function words.
The product catalogue (67 entries), playbooks, tool titles/descriptions and
console error mapping had no remaining Polish leaks. No version bump, counts
unchanged (382 tools / 52 groups / 7 profiles / 88 suites), no tool name or
input schema change, no workflow or site change. `outputSchema` for
`statusLabel` changed from the Polish enum to a non-empty string, so the
`tools/list` snapshot hashes changed; `context-cost-prefix-hashes.json` and
documented token totals were left unchanged per the task constraint and need a
release-cut decision. Proof: `console/docs/proof/r314-no-polish-leftovers.md`.
### Contributor guide matching the gates on main (R315)

Added `console/docs/contributing.md` as the one page a contributor reads before adding a tool or a host: the tool files, description template, 8-parameter limit, annotations, `outputSchema`, snapshot refresh, tests and proof; the host lists, `config <host>`, matrix copies, doc page and host smoke test; single sources for documented numbers and `check:facts`; frozen probes and prefix hashes with the rules for when they may change; what never to change to get a green run; and the local command order before a push. Linked it from `console/README.md` and the new `console/docs/README.md` index, and added the light `console/scripts/check-contributing-guide.mts` check that every command named in the guide exists in a `package.json` or a workflow. No version bump, tool, host, server code, test, threshold, workflow, conformance baseline or past proof change. Proof: `console/docs/proof/r315-contributor-guide.md`.

### V8 compile cache for server start (R317)

Measured Node's V8 compile cache (`NODE_COMPILE_CACHE`) on the built server
start with `console/scripts/coldstart-profile.mts`: two paired 20-run runs on
the same machine show a cold-total median saving of 22 to 116 ms (average about
56 to 78 ms; p95 savings 79 to 149 ms) and a module-load median saving of 52 to
112 ms. The R306 estimate of 100 to 180 ms is not proven at the top on this VM.
The cache is
**off by default and opt-in** through the standard `NODE_COMPILE_CACHE=<dir>`
environment variable; no package script, workflow, Docker image, startup gate,
p95 limit, context-cost check, conformance baseline or past proof changed.

- `console/server.ts`: at the listening step, when `NODE_COMPILE_CACHE` is set
  and Node reports a cache directory, call `flushCompileCache()` so a
  long-running server writes the cache before SIGTERM (without this call the
  cache files were not written). The helper is loaded with `createRequire` and
  checked at runtime so Node versions without the API still start. When the
  variable is unset, the new branch is skipped and the startup path is
  otherwise identical. A read-only or full cache directory is caught and does
  not stop the server; in that case Node skips the cache and startup works
  without a saving. Diagnostic label `compile-cache-flush` appears only when
  startup diagnostics are enabled.
- `console/scripts/coldstart-profile.mts`: optional `--compile-cache=<dir>`
  flag for the same measurement; when absent it removes `NODE_COMPILE_CACHE`
  from the child environment, so the off state is clean. The report records
  `compileCacheDir`.

Cost: the cache lives under the chosen directory in a Node version and
architecture subdirectory; the server wrote 8 files, 2,022,336 bytes
(1.93 MiB) for Node v24.22.1 x64. First start pays about 1.2 ms to write it
(0.3 ms when already current); a Node version change uses a new subdirectory,
leaves the old files until cleaned, and pays a cold compile plus write again.
Proof: `console/docs/proof/r317-v8-compile-cache.md`.

### Site: host and visitor protections section (R312)

Added the `#protections` section after Security on the root site, in all six
languages (EN, DE, ES, FR, UK, PL). Four cards cover read-only UI views
(R302), one error shape on every transport (R303, including the R309 uniform
unknown-tool answer), checked Host and Origin headers (R303) and the verified
live build identity (R300). Two notes state
the pinned context-cost check (R304) and the identity and hosted-sweep
preflight (R307). All counts come from `src/facts.ts` (`PROTECTIONS`); the
copy stays in the existing lazy language chunks and adds no dependency. No
version bump, server code, test, threshold or workflow change. Proof:
`console/docs/proof/r312-site-round30.md`.

### Medium security-scan triage (R311)

Triaged all 88 medium findings from `npm run security:scan` at baseline
`80c01f72` one by one, by rule and cause, at the cited code; after rebasing
onto `114d388e`, the upstream R306 script `scripts/coldstart-profile.mts` added
2 local-profiler findings (fixed-argv spawn and loopback HTTP), which were
also judged and accepted. Added `--json` to
`console/scripts/dependency-scan.mts`: `npx tsx scripts/dependency-scan.mts --json`
prints the machine-readable list (`summary`, `high`, `medium`; each finding has
`rule`, `file`, `lines`, `location`, `message`) and does not rewrite the report.
The default run and report are unchanged.

Fixed four real defects, each with a regression test in the existing
`tests/self-improvement.test.ts` suite; suite count stays 88:

- **`agent-env-mcp-server/src/eval/runner.ts`**: a golden task command (data
  that an agent can save with `golden_task_save`) was passed to `/bin/sh -c`
  with the full host environment. It now parses one program and argv without a
  shell, refuses shell control syntax, expansion, newlines, NUL bytes and
  unclosed quotes, runs with `shell: false`, and uses the secret-scrubbed
  sandbox environment (host `HOME` and a writable temp directory are kept).
  **Behaviour change:** a golden task that relied on a pipe, redirection,
  `&&`, `;`, `$VAR`, backticks or glob expansion is now rejected with detail
  `command rejected: ...`; split it into separate tasks or use an explicit
  sandbox call. Host secret environment keys no longer reach golden commands.
- **`agent-env-mcp-server/src/test/runner.ts`**: on Windows, a `.cmd`/`.bat`
  runner needs `shell: true`, so an agent `filter` or `test_rerun_failed` name
  could inject cmd.exe metacharacters. Added
  `hasWindowsShellMetacharacter`; when the runner needs the shell, any argument
  with `& | < > ^ % ! " ( )` or CR/LF is refused before spawn with
  `spawnError` (`Windows shell metacharacters are not allowed in .cmd/.bat
  runner arguments.`). **Behaviour change:** such Windows filters are rejected.
- **`agent-env-mcp-server/src/store/sandboxes.ts`** (`sandbox_vm_eval`):
  passed host `JSON`/`Math`/`Date`/`console`/`input` objects into
  `node:vm`, so an obfuscated `JSON.constructor.constructor(...)` could reach
  host `process`. It now uses `vm.constants.DONT_CONTEXTIFY` (no host object,
  function or intrinsic enters the realm), creates `console`/`input` inside the
  context from one JSON string, and reads logs through a context function that
  returns a string primitive. The static escape check stays.
- **`agent-env-mcp-server/src/tools/gateway.ts`** (`code_mode_exec`): the same
  host-object escape reached host `process`. It now uses
  `vm.constants.DONT_CONTEXTIFY`, creates `mcp` and `console` inside the
  context, and talks to the host through a callable proxy with null prototype
  and no readable properties; requests, results, errors and logs cross as JSON
  text only, so host results never enter the context as objects. **Behaviour
  change:** `URL` and `URLSearchParams` are no longer injected into Code Mode
  (they are not ECMAScript intrinsics); standard JS intrinsics come from the
  context realm. `mcp.call`, `mcp.callProjected`, `mcp.search`, approval/policy
  gates and log redaction keep their shape.

The remaining 86 medium findings are accepted risks or false positives, with
reasons and change conditions in
`console/docs/proof-security/medium-triage-2026-12.md`; the scan still reports
`high=0 medium=90 files=325 packages=391` (the rules are file-level import and
pattern checks, so they remain after the defects are fixed). Added
`console/docs/security.md` with the medium-finding triage procedure. Proof:
`console/docs/proof-security/medium-triage-2026-12.md`. No rule weakening, no
ignore entry, no scan-surface change, no pinned-manifest change, no version
bump.

### Identity and hosted-sweep preflight (R307 / T87)

Added `console/scripts/sweep-identity-preflight.mts`, run with
`npx tsx scripts/sweep-identity-preflight.mts` from `console/`. It reads every
place the identity and version is
declared (server card, `server.json`, standalone package name and version,
site meta and JSON-LD, README badge, npm and MCP registry status, and the
local build's `/.well-known` documents), prints one table with value, source
file, expected value and agree/disagree, and exits 1 on any disagreement with
the file to change and the value it should hold. It never fixes a value and
never publishes or writes the registry. It also simulates a credential-less
registry sweep on the local build (no credentials and a bad token against
`/mcp` and `/mcp?profile=gateway`), reports every status and challenge, and
marks the `server.json` remote ineligible because of its query string. Added
the non-blocking `Identity and sweep preflight` job to
`.github/workflows/ci.yml`; it stays non-blocking while the known open
decisions D29/D30 remain (card `io.github.LukaszZAtos/agent-env` 0.1.72 vs
standalone package and `server.json` `io.github.LukaszZAtos/agent-env-mcp-server`
0.2.0; npm 404 and no registry entry). Updated
`console/docs/discovery-readiness.md` with v1.8.38 and v1.8.39 status and the
preflight findings. No version bump, no package or server.json value change,
no publish, no registry write, no auth change, no route change and no
threshold or conformance baseline change. Proof:
`console/docs/proof/r307-t87-sweep-identity-preflight.md`.

### Cold-start phase profile (R306 / T86)

Added `console/scripts/coldstart-profile.mts`, a measure-only phase profiler
for `console/dist-server/server.mjs` using the production Node flags and
temporary homes. It reports medians and p95 over 20 runs per case for cold and
warm starts and for `--profile=gateway` versus `--profile=full`: module load
(including a fresh-process config/env probe, Zod schema build and tool registry
CPU samples), storage open, seed, app setup, HTTP listen, first `initialize`,
and first `tools/list` with tool registry and schema costs per profile. No
startup code, gate threshold (675 ms), p95 limit, Lighthouse threshold,
`context-cost-check.mts`, tool definition, version or past proof changed.
Proof: `console/docs/proof/r306-t86-coldstart-profile.md`.

### One error shape for unknown tool, resource, prompt and profile names (R309 / T85)

Unknown tool names now answer the same way on the full in-process app and the
lazy built bundle, on modern `/mcp` and legacy SSE: HTTP `200` with JSON-RPC
`-32602 Tool <name> not found` and no `data`. Before, the lazy bundle answered
modern `404 -32601 Method not found` and legacy `200 -32601 Method not found`,
because the SDK installs its `tools/call` handler only after the first tool
registers and the lazy path registered nothing for an unknown name. One call
to `setToolRequestHandlers()` now initializes the tool handlers in the shared
`buildMcpServerInstance` path for every build. Unknown profile (`400 -32602`
`PROFILE_UNKNOWN` with `next_step`), unknown resource (`200 -32602 Resource not
found: <uri>` with `data.uri`), unknown prompt (`200 -32602 Prompt <name> not
found`) and an unknown method (`-32601 Method not found`, modern HTTP `404` per
the 2026-07-28 spec, legacy `200`) already had one shape and keep it. The
console API translates an unknown tool, resource or prompt to HTTP `404` with
the same message text in one shared helper. Test section 15 prints one `R309
parity` line per case and states that all transports agree. No version bump,
threshold, `tools/list` shape, conformance baseline, git tool, console route
path, workflow or `context-cost-check.mts` change. Proof:
`console/docs/proof/r309-error-shape-parity.md`.

### Context-cost checks in CI (R304 / T84)

Added the `Context cost claims` job to `.github/workflows/ci.yml` on every
push to `main` and every pull request. It runs
`npx tsx scripts/context-cost-ci.mts --recorded` offline, with no network and
no model key, and fails when a prefix hash, a profile token total, a
documented USD figure, the README profile table, `console/docs/tool-discovery.md`,
`src/cost-data.ts` or `src/calculator-evidence.generated.ts` drifts from the
committed values. On drift it prints the old value, the new value, the delta,
the file to regenerate and the command for it. The non-blocking `Context cost
live measurement` job runs `--live`, probes `CONTEXT_COST_LIVE_URL` when set,
warns and exits 0 when the server is unreachable, and reports drift without
blocking a push. Updated the reproduce section of
`console/docs/context-cost-model.md`. No version bump, threshold, hash, USD
figure, tool, route, `runtime.ts`, git tool, console guard, timing gate or
conformance baseline changed; `context-cost-check.mts` was not edited. Proof:
`console/docs/proof/r304-t84-context-cost-ci.md`.
### MCP Apps ext-apps 2.2.0 display-mode metadata (R305 / T82)

The eight MCP Apps UI resources now carry `_meta.ui.availableDisplayModes:
["inline", "fullscreen"]` and `_meta.ui.preferredDisplayMode: "inline"` on
both the `resources/list` entry and the `resources/read` content item. The
fields exist in the draft ext-apps specification and in ext-apps v2.2.0
(released 2026-12-16, PR #845), not in the stable 2026-01-26 specification, so
they are gated behind one constant, `MCP_APPS_RESOURCE_DISPLAY_MODE_META` in
`console/agent-env-mcp-server/src/mcp-apps/spec.ts`; setting it to `false`
removes them in one line. Values are validated against the ext-apps 2.2.0
`McpUiDisplayModeSchema` values (`inline`, `fullscreen`, `pip`); an unknown
mode or a preferred mode outside the list throws instead of passing through.
The views advertise only `inline` and `fullscreen` (no `pip` claim), stay
read-only, and keep `appCapabilities.availableDisplayModes` in `ui/initialize`
as the deprecated host fallback. No tool metadata changed: no
`_meta.ui.entrypoints`, `tools/list` stays at 382 tools and byte-identical,
all seven prefix hashes stay unchanged. No new tool, version bump,
threshold, startup gate, p95 limit, conformance baseline, git tool, console
route or other tool shape change. Proof:
`console/docs/proof/r305-t82-ext-apps-metadata.md`.

### Atomic lock heartbeat and state test flake removal (R301)

The file-lock heartbeat in `console/agent-env-mcp-server/src/lib/lock.ts` now
writes the renewed owner JSON to a temporary file and renames it over the lock,
instead of truncating and rewriting the lock in place. The old code exposed an
empty or partial lock to readers, which caused `JSON.parse` failures in
`console/tests/state.test.ts` under load and let a contender treat a live lock
as ownerless stale. The heartbeat test now waits for the observable `ts` and
mtime change (up to 2 s) and checks every read is complete JSON. One new
test in the same suite proves a stopped heartbeat is recovered and reported
in `recovery.jsonl`. No version bump, threshold, suite count (88), `runtime.ts`,
git tool, console route, workflow, `context-cost-check.mts` or conformance
baseline change. Proof: `console/docs/proof/r301-state-test-flake.md`.

### Wire and error parity checks (R303 / T83)

Added test section 15 in `console/tests/transport-conformance.test.ts` (88
suites stay 88). It sends hostile requests to three transports (`/mcp`, the
console API routes guarded by `requireScope`, and the `/api/events` SSE stream)
and repeats the same matrix against the imported app and against the built
`dist-server/server.mjs` bundle. Duplicate `Host`, comma-joined `Host`,
duplicate `Origin`, comma-joined `Origin` and a foreign `Origin` with a valid
token are now refused the same way on all three transports: the shared
`guardHostAndOrigin` middleware returns the same `421 HOST_REQUIRED` /
`421 HOST_NOT_ALLOWED` or `403 -32000` JSON-RPC answer as `/mcp`. Invalid-argument
errors are checked with a token-looking and a password-looking value: the
message names the field and rule but never repeats the value. The SDK
2026-07-28 header/body mismatch error used to echo `tool="<value>"` in its
message and `data.mismatch.body`; the server now rewrites the value to
`[redacted]` and keeps the field name and rule. Unknown tool name and unknown
profile keep today's shapes with no stack trace or internal path. No version
bump, threshold change, `tools/list` shape change, git tool change, console
route path change, workflow change, conformance baseline or
`context-cost-check.mts` change. Proof:
`console/docs/proof/r303-t83-wire-error-parity.md`.


### MCP Apps read-only guard (R302 / T81)

Added one server-side read-only guard for UI hosts. A new module
`console/agent-env-mcp-server/src/mcp-apps/readonly-guard.ts` classifies every
MCP Apps/UI tool marker (`_meta.ui.resourceUri`, `_meta.ui.visibility`,
`_meta["ui/resourceUri"]` and other `ui/*` keys, app-only visibility and the
known MCP Apps tool map) and detects an App/UI context from the host-attested
`_meta["io.modelcontextprotocol/ui"].initiator = "app"` marker or an app-only
tool. The guard runs once in the shared `guarded` tool wrapper in
`console/agent-env-mcp-server/src/runtime.ts`, so direct `tools/call` and every
projected call (`tool_dispatch`, `code_mode_exec`, `mcp.call`,
`mcp.callProjected`) pass it. In an App/UI context it refuses every tool whose
`annotations.readOnlyHint` is not `true` and the conditional OOB approval
decision inputs (`approvalId` or `decision`) on `mcp_apps_status`, with fixed
code `UI_HOST_READ_ONLY` and message `This action is not available to UI
hosts.`; the refusal never echoes argument values. Read-only App calls pass and
normal model calls without the marker are unchanged. Extended
`console/tests/mcp-apps.test.ts` with the guard cases and static no-download,
no-navigation, no-external-link checks for all eight `ui://` views (Inspector
2.20.0, GHSA-pm8r-w6jq-59hg). Documented in `console/docs/mcp-apps.md`. No
`tools/list` change, no version bump, no threshold, workflow, conformance
baseline or `context-cost-check.mts` change. Proof:
`console/docs/proof/r302-t81-apps-readonly-guard.md`.

### Retire the dead external capture source (R296)

Checked all five old `/captures-tmp` URLs on 2026-12-19: every URL returned
HTTP 200, `content-type: text/html`, 54686 bytes, no redirect, starting with
`<!doctype html>\n<html lang="en">` and the site's SPA title. That is the
deployed HTML app shell, not an image, so the temporary source is dead and was
retired. `.github/workflows/site-captures.yml` (`Fetch the five captures`) no
longer curls the site and no longer commits; it validates and generates the
five view captures for all six languages EN, PL, DE, ES, FR, UK from the
committed screenshots under `console/docs/proof-i18n/shots/` (force-added
because the folder is gitignored), then runs `bun run build` so the six
localized hero sources generate the responsive images and `check-images`
proves no language was dropped. New `scripts/site-captures.mjs` fails loudly
on a missing, non-PNG, wrong-size or too-small file and checks page/hero/gallery
language lists. Documented in `console/docs/site-captures.md`; no version bump,
page change, `runtime.ts`, git tool, console guard, `context-cost-check.mts`,
other concurrency group, conformance baseline or fixture adapter changed. Proof:
`console/docs/proof/r296-fetch-captures.md`.

### Generated docs follow the measured snapshot (R298)

`markdownToolDiscoveryReport` now reads control query totals, after-fix scores
(`control4`-`control12`), the `control11`/`control12` compact lines, hard-set
thresholds and the task count from the measured result objects passed by
`agent-ux-eval.mts`. Regenerated `tool-discovery.md` and `eval.md` now both say
`control9` after-fix top-1 0.983 (59/60), top-3 1.000, MRR 0.992, no-tool 6/6,
1 miss, matching `eval.json`. The eval.md Ocena paragraph reads the scenario
count and no longer types `6/6`. Static historical text (round names, first-run
and probe scores, the historical 376-tool count, task step ranges, product
limits) carries a last-reviewed 2026-12-19 note. `scripts/check-facts.mjs` now
fails when the control9 after-fix line in either doc differs from `eval.json`.
No version, threshold, query set, frozen file, tool, suite or evaluation change;
`eval.json` changed only by regeneration from the same frozen sets. Proof:
`console/docs/proof/r298-generated-docs-truth.md`.
### Site deploy drift check and build identity (R300)

Made a stale production site visible. The root site now exposes its build
identity as `<meta name="mcp-aio-build" content="<id>">`, a deterministic hash
of the site sources (`scripts/lib/site-build-id.mjs`, written to
`src/build-id.ts` by `scripts/build-id.mjs --write` and checked by
`bun run build`). The `Site version` workflow now blocks on
`scripts/check-site-build.mjs`: one fetch of the live page, compared with the
id computed from `main`, printing the live build id, live entry asset and head
commit, and failing on a missing or different id. Added `console/docs/site-deploy.md`
with the exact manual Freebuff Sites deploy step and one line in
`docs/performance.md`; added the page-identity assertion to
`console/tests/site-structured-data.test.ts` (88 suites stay 88). No version,
tool, language, calculator, chart, threshold or budget change. Proof:
`console/docs/proof/r300-site-deploy-drift.md`.

### Tool-discovery cost table and agent-UX baseline refresh (R295)

Regenerated `console/docs/tool-discovery.md`, `console/docs/proof-agent-ux/eval.md`
and `console/docs/proof-agent-ux/eval.json` with `npm run eval:agent-ux` (no
hand edits). The cost table moved from 1,744 / 133,135 schema tokens to
1,861 / 137,109 (+6.7% / +3.0%, matching the R290 live estimate), average
tokens per scenario 2,494 / 133,147 to 2,611 / 137,121, max 3,185 / 133,161 to
3,302 / 137,135, total for 48 scenarios 119,721 / 6,391,057 to 125,341 /
6,581,809, and the full/gateway ratio 53.38x to 52.51x. The regenerated page
also refreshed the example `tool_search` hits and the R15 end-to-end task table
from the current `tasks.json`. Updated the pinned `site-calculator-data` test
values to the new numbers. The site calculator now reads its evidence from the
generated `src/calculator-evidence.generated.ts` (built by `check-facts` from
eval.json, `tool-discovery.md` and tasks.json instead of a typed copy);
`check-facts` also fails when `tool-discovery.md` or the discovery schema
estimates drift from eval.json or the snapshot. No version bump, no tool or
threshold change. Proof: `console/docs/proof/r295-tool-discovery-refresh.md`.

### Server cold-start headroom (R297)

Cut the cold start of the real console server without changing the tool set
or any tool name, description or schema. Profiling `dist-server/server.mjs`
(HTTP `initialize` on the default full profile) showed two avoidable costs on
the startup path: `scryptSync` in `SnapshotStore.ensureSigningKeyPair` blocked
the main thread for about 59 ms during store init, and the first
`sanitizeUntrustedText` call from static resource metadata registration spent
about 52 ms compiling the multilingual injection regexes. `scrypt` now runs
on the libuv thread pool with the same parameters and output. The sanitizer
builds a lazy trigger prefilter (literal words or the longest word of a
split-word phrase) and skips patterns that cannot match; static repository
resource metadata skips eager sanitize (all 339 literals in resources,
MCP Apps resources and prompts are unchanged by sanitize). Dynamic template
listings and all other callers still sanitize. `--startup-gate` local median
was 441.85 ms before (samples 430.44-453.19) and 424.25 ms after (samples
422.8-570.53, one outlier; 4 samples 422.8-441.23); direct cold start median
337.43 ms after (5 runs, 326.40-359.79). Limit stays 675 ms, no threshold,
benchmark config, sample policy, conformance baseline, git tool, console route
or `context-cost-check.mts` changed. `--live` prefix check passed with the
unchanged R290 hashes (382 tools / 52 groups / 7 profiles / 88 suites). Proof:
`console/docs/proof/r297-cold-start-headroom.md`.

### Live schema-prefix stability check (R290 / T79)

Extended the internal script `console/scripts/context-cost-check.mts` (not an
MCP tool) with `--live`: it starts the console app in-process on a local port
with a temporary home, reads `tools/list` twice in one instance and once after
a fresh restart for all 7 profiles, requires byte-identical results, counts
prefix tokens with the trace tokenizer (`gpt-tokenizer` r50k_base 4.1.2 on
`JSON.stringify({tools})`) and compares them with the README profile table
(plus or minus 1 token) and the `console/docs/tool-discovery.md` snapshot
estimate (plus or minus 10%; the generated file is from an earlier snapshot,
diff reported). Measured on 2026-12-19 (0.1.72): gateway 2,533, minimal 11,485,
coding 20,601, orchestrator 32,544, research 89,267, ops 113,448, full
190,610 prefix tokens, all matching the profile table exactly and byte-stable.
Added the checked-in expected prefix hashes `console/scripts/context-cost-prefix-hashes.json`
(SHA-256 of the ordered tool-name and schema prefix per profile); `--live`
fails when a hash changes while the version did not, and
`--live --write-hashes` updates the file after a real release. Added section 5
"Live prefix check" to `console/docs/context-cost-model.md` (renumbered the
following sections) with the measured profile table and tolerances; extended
`console/tests/context-optimizer.test.ts` with the helper check (88 suites stay
88). `/api/health` route, git tools, route guards and timing gates untouched;
T55/T56/T65 numbers, `--check` (114 USD figures) and version 0.1.72 unchanged.
Proof: `console/docs/proof/r290-t79-live-prefix.md`.

### Git filter driver confinement (R292 / T75b)

Closed the repo-local clean/smudge filter path left open by R287 / T75. The
shared local git helper in `console/agent-env-mcp-server/src/git/service.ts`
and `console/agent-env-mcp-server/src/git/pull-request.ts` now read workspace
`.gitattributes` files (root, nested and `.git/info/attributes`), collect every
`filter=<name>` value and add `-c filter.<name>.clean=cat`,
`-c filter.<name>.smudge=cat` and `-c filter.<name>.process=` to each call. It
also disables `core.attributesFile` and system attributes
(`GIT_ATTR_NOSYSTEM=1`). Normal repositories with plain `text=auto`, `eol=lf`
and `linguist-*` attributes still status, diff, log and commit. Extended
`testR287GitConfinement` in `console/tests/execution-security.test.ts` with a
hostile filter driver and a plain-attributes repo (88 suites stay 88). No
version bump, tool change or route/runtime change. Limits are documented in
`console/docs/untrusted-content.md`; proof:
`console/docs/proof/r292-t75b-filter-drivers.md`.

### CI concurrency: keep main-push checks (R294)

Changed the concurrency policy in eight workflow files so a push to `main`
keeps its checks when the next push arrives. Main pushes use one group per
commit (`github.sha`) with `cancel-in-progress: false`; pull requests keep one
group per ref with `cancel-in-progress: true`. This includes `ci.yml`,
`distribution.yml`, `lighthouse.yml`, `lockfile.yml`, `site-captures.yml`,
`site-images.yml`, `site-version.yml` and a new block in
`startup-memory-gate.yml`. `release.yml` keeps its tag policy unchanged. No
job, gate, threshold, trigger or required-check name changed; the expensive
container and tarball jobs stay. Documented in `console/docs/ci-concurrency.md`
with before/after groups and how to read a cancelled run. Version stays 0.1.72;
no product code, test, baseline or version change. Proof:
`console/docs/proof/r294-ci-concurrency.md`.

### Discovery readiness against registry v1.8.38 hosted discovery preview (R293 / T78)

Checked every discovery document against the schemas current on 2026-12-19
(dry run only; no publish, secret, tag or version change): Server Card schema
v1, AI Catalog v0.9, registry `server.json` schema 2025-12-11 (plus the
unreleased draft URL pattern), OAuth protected-resource/authorization-server
metadata, legacy well-known documents, the custom setup recipe and the site
JSON-LD for six languages. No served field was wrong or missing; the Server
Card fixture is byte-identical to upstream and `server.json` validates against
the published schema. `/.well-known/mcp.json` is not defined by current MCP
discovery schemas and stays 404; domain discovery uses
`/.well-known/ai-catalog.json`. Added an offline R293 block to the existing
`console/tests/server-card.test.ts` (88 test suites stay 88) and the offline
registry schema fixture `console/tests/fixtures/server-json.schema.json`;
added `console/docs/discovery-readiness.md` with hosts' expectations, what we
serve, the preview sweep limits (query string plus OAuth challenge leave the
remote unverified by the hosted sweep) and the dry-run publish steps, and
updated `console/docs/server-card.md` and `console/docs/discovery.md` with the
checked date, URLs and content types. Version stays 0.1.72 (382 tools in 52
groups, 88 test suites, 7 client profiles). Proof:
`console/docs/proof/r293-t78-discovery.md`.

### Continuous Improvement site-copy sentence (R293 / T80)

Fixed the stale paragraph in `console/docs/continuous-improvement.md` that
said the public page still describes the R225 hook as in progress. It now
matches the site copy (R244, six languages: "R225 context optimizer: on main",
R243 real-flow 731 -> 350, separate R226 sample chart 1,000 -> 760 and R225
frozen set 2,084 -> 415) and notes that R282 / T74 provides the executable cost
check and carried-history view as the context-cost evidence. Docs only.

### Timing-gate spread diagnostics (R289 / T77)

Each timing gate now writes one small machine-readable JSON report under
`console/docs/proof-agent-ux/` and prints `TIMING_METRIC` lines with the
samples, min/median/max, spread, stdev, limit and run id: startup gate
`timing-startup-gate.json` (written even with `--no-write`), server benchmark
`timing-server-bench.json`. When `GITHUB_STEP_SUMMARY` is set, the script also
appends the spread lines and run/machine info to the job summary, so both gates
show the spread without a workflow change. Raised only `trialsPerLevel` 3 -> 5 in
`console/scripts/bench-server-config.json` so the median p95 at 50 clients is
based on 5 trials instead of 3; no threshold, baseline, `gate-integrity` rule or
retry policy changed (D26-A). Documented in `console/docs/timing-gates.md` with
local 5-run spread on an unchanged tree (Node v24.22.1, Ubuntu 24.04.5, 4 vCPU):
startup gate cold-start medians 630.87-651.87 ms (spread 21.00 ms, limit 675),
server benchmark p95 at 50 clients 201.89-211.09 ms (spread 9.20 ms, limit 1000)
and regression -18.33% to -14.61% (limit 5%). Version stays 0.1.72, 382 tools in
52 groups, 88 suites, 7 profiles; no test assertions, `runtime.ts` or git tools
changed. Proof: `console/docs/proof/r289-t77-timing-diagnostics.md`.

### T66 expected-failures baseline refresh (R291 / T66)

Refreshed `console/scripts/mcp-conformance-expected-failures.yaml` after R285.
The old 27-entry baseline gave `matched=1 unexpected=0 stale=26` on current
main: R285 fixed task input resume and partial fulfillment, so 26 entries now
pass, and the old `tasks-mrtr-input:scenario-timeout` no longer appears. The
new baseline has 1 entry, the documented product semantic difference
`tasks-required-task-error:sep-2663-server-returns-missing-capability-when-required`
(Tasks is opt-in; no product tool requires Tasks, so no `-32021` and no "task
required" mode is added). The helper with `--expected-failures` now exits 0
with `baseline entries=1 matched=1 unexpected=0 stale=0`; without a baseline
it exits 0 with 192 passed / 1 failed on `2026-07-28`, 82 passed / 0 failed on
`2025-11-25`, and auth metadata 2/2 on both revisions. Updated
`console/docs/mcp-conformance-extensions.md` with the refreshed results and
reasons. File format, parser, exit semantics, fixture adapter, product code,
tool catalogue and version are unchanged; 382/52/88/7 unchanged. Proof:
`console/docs/proof/r291-t66-baseline-refresh.md`.

### Task input resume and partial fulfillment (R285)

Fixed the Tasks extension input flow found by R278 / T71. `TaskJobStore.answer`
in `console/agent-env-mcp-server/src/store/task-jobs.ts` now accepts only keys
pending in `inputRequests`, ignores unknown and duplicate answers with no state
change (SEP-2663), removes only answered keys, and resumes the runner only when
no `inputRequests` remain; cancel while waiting for input keeps the existing
contract (task becomes `cancelled`, the continuation is released, later
answers do not resume it). The `tasks/update` handler in
tasks-extension.ts now reads `context.mcpReq.inputResponses` (the SDK lifts
the reserved field off params onto the request context) with
`params.inputResponses` as fallback. `runtime.ts` now passes stored answers to
the resumed handler through a copied `mcpReq.inputResponses` context for both
the runtime task runner and the fallback runner; normal tool signatures are
unchanged. Added focused tests in `console/tests/task-queue.test.ts` for
answer visibility, partial fulfillment, duplicate and unknown ids, and cancel
while waiting. Pinned `@modelcontextprotocol/conformance@0.2.0` scenarios
`tasks-lifecycle` (9/9) and `tasks-mrtr-input` (4/4, including
`tasks-mrtr-tasks-update-resumes` and `tasks-mrtr-partial-fulfillment`) pass
with the local adapter. No new tool, `TASK_TOOLS` change, version bump or
baseline edit; 382/52/88/7 unchanged. Proof:
`console/docs/proof/r285-tasks-input-resume.md`.

### Console route path-normalization authorization matrix (R288 / T76)

Added section 14 to `console/tests/transport-conformance.test.ts` (88 suites
stay 88). It reads the real Express route table, finds all 431 guarded routes
and sends each one the canonical path plus 12 path variants: trailing slash,
leading and middle double slash, single-dot and parent `..` segments, `%2f`
and `%2e%2e` encodings, mixed case, `.json` suffix, an extra suffix segment and
a query string that contains a guarded path. Each route is tested without a
token (401) and with a lower-scope token (403), for 11,206 requests. Every
variant is refused: matched spellings return the same denial code, unmatched
spellings return a 404, and no variant returns a 2xx page or API answer. No
bypass was found and no product code changed. No version bump, no new tool,
no auth, discovery, `/mcp` or OAuth change. Proof:
`console/docs/proof/r288-t76-route-matrix.md`.

### Git workspace command-execution confinement (R287 / T75)

Hardened the shared local git execution path in
`console/agent-env-mcp-server/src/git/service.ts` and the pull-request service
in `console/agent-env-mcp-server/src/git/pull-request.ts`: local git calls now
ignore user and system git config (`GIT_CONFIG_NOSYSTEM=1`,
`GIT_CONFIG_GLOBAL=/dev/null`), disable repository hooks and fsmonitor
(`-c core.fsmonitor=false`, `-c core.hooksPath=/dev/null`), refuse `ext::`
transport (`-c protocol.ext.allow=never`) and pass `--no-ext-diff` and
`--no-textconv` to `git diff`. Network and push credential handoff is
unchanged. Added a hostile-repository test and sibling-prefix traversal rows to
`console/tests/execution-security.test.ts` (88 suites stay 88); the hostile
`core.fsmonitor`, diff driver, alias and hooks script never runs, normal
status/diff/log/branch/commit work, and `work-evil` is refused. Limits are
documented in `console/docs/untrusted-content.md`. No version bump, no new
tool. Proof: `console/docs/proof/r287-t75-git-confinement.md`.
### Watchlist refresh and conformance-PR map (R281 / T72)

Updated `console/docs/spec-2027-03-30.md`: added rows for SEP-3609 (Host
validation, JSON POST, Origin rule; partial via R269/T64 and R280/T73 rows;
421 vs 403/401 gap recorded), SEP-3646 (HTTP/2 over stdio; not applicable),
SEP-3602 (HTTPS for protected endpoints; hosted HTTPS, local tests HTTP),
SEP-3635 (file uploads; P1 in review, D6 stays wait), call statements (Agents
IG #31 vote 2026-12-18, conformance #640; not implemented, D23 open), SEP-3371
(no wire change, conformance #632) and agent discovery (agents-wg#22,
conformance #556). Updated SEP-3149 for R277 / T69 (`dafb69a8`, still draft)
and SEP-2792 (accepted, not merged; D24 open), added the conformance-PR map
(#632, #633, #635, #638, #640, #556), the 2027-01-08 review and 2027-01-15
soft-freeze reminders, and recorded D22 sampling after SEP-2577, D23 call
statements and D24 SEP-2792 as still open (recommendation A each; not
decided). No code, version, tool, gate threshold, ranking, frozen set or host
change (0.1.72; 382/52/88/7/20/6 unchanged). Proof:
`console/docs/proof/r281-t72-watchlist.md`.

### Executable context-cost checks and carried history (R282 / T74)

Added the internal script `console/scripts/context-cost-check.mts` (not an MCP
tool; must not be added to the 382-tool catalogue). It recomputes every USD
figure in `console/docs/context-cost-model.md` from the stated token counts,
prices and 1.25x / 0.10x cache multipliers; `--check` exits non-zero when any
figure is off by more than a cent. Extended the existing suite
`console/tests/context-optimizer.test.ts` with the helper check (88 suites stay
88). Added section 4 "Carried history sensitivity" to the cost model using
stated assumptions, the Field Logic (2026-12-17), TokenBill (2026-12-18) and
Parasail (2026-12-16) evidence, with growing (g = 42,800 per call) and flat
(150,000 and 193,300 tokens) history rows that show the schema USD staying at
$819.62 per 1,000 sessions while its share drops. T55/T56/T65 numbers, frozen
sets, harness and thresholds are unchanged; T56 stays linear until D13. No
version bump, no new tool. Proof:
`console/docs/proof/r282-t74-context-cost-check.md`.

### SEP-3609 pre-merge request-security rows (R280 / T73)

Added 14 rows to the R269 header-trust matrix in
`console/tests/transport-conformance.test.ts` (section 13; 81 rows total),
aligned with conformance PR #633's `http-request-security` checks: untrusted
`Host` probes (an external domain and its subdomains prefixed with
`localhost` or `127.0.0.1`, with and without a bogus token), a JSON POST
with missing `Host`, CORS preflight/POST with a foreign origin plus a loopback
origin control, and POST `Content-Type` with missing, `text/plain` (also with
an `x=application/json` parameter), form-urlencoded, multipart and
`application/json; charset=utf-8`. All rows pass against current behaviour
(421 for Host, 403 with no CORS header for foreign Origin, 415 for non-JSON);
no product code changed and no real security bug was found. Documented in
`console/docs/transport-conformance.md`: PR #633's
`sep-3609-rejection-status` accepts only 403/401, so our 421 would fail that
draft check (recorded, not changed before SEP-3609 merges); there is no 415
gap on `/mcp`. `spec-2027-03-30.md` untouched (T72 owns it). No version bump,
no auth default change, no new tool. Proof:
`console/docs/proof/r280-t73-sep3609-checks.md`.

### Host capability addendum and sampling deprecation note (R279 / T68)

Added the dated page `console/docs/host-capabilities.md` (data 2026-12-14,
checked 2026-12-19), linked from `console/docs/host-matrix.md`: one row per
host for all 20 host ids with Elicitation, Tool search, Code mode, Admin
policy, Live tool lists and Sampling, each `yes` / `partial` / `no` / `unknown`
with a source and date from mcpclients.dev (46 clients) and the official
matrix, or an explicit `unknown` reason where no dated source exists (MCP
Inspector, Gemini CLI, Microsoft 365 Copilot, and Sampling for every host).
Added the SEP-2577 sentence (sampling deprecated on 2026-07-28; stays
functional for at least twelve months; new implementations should not adopt
it) to `console/docs/client-compatibility.md`, `console/docs/operator-runbook.md`
and the D7 row in `console/docs/roadmap-2026-12-next.md`, with sampling still
off by default (`AGENT_ENV_SAMPLING_ENABLED=0`, D7/D22) and no behaviour
change. Extended `console/tests/host-smoke.test.ts` to check the page's 20 host
ids, the source date and the sampling-default note (88 suites stay 88). No
change to `host-matrix.ts`, host count, setup, tools, version (0.1.72;
382/52/88/7/20/6 unchanged; npm 0.2.0 = 88/22). Proof in
`console/docs/proof/r279-t68-host-capabilities.md`.

### CIMD plural auth-method compatibility (R277 / T69)

`validateCimdDocument` now reads the plural
`token_endpoint_auth_methods_supported` array during the SEP-3149 transition: a
ChatGPT-shaped document (singular `private_key_jwt` in
`["none", "private_key_jwt"]` with `jwks_uri`) and a plural-only
`["private_key_jwt"]` with inline `jwks` or `jwks_uri` are accepted; when the
singular field is absent, `none` is chosen first and `private_key_jwt` only when
offered with keys; `none` remains the fallback only when neither field is
present; shared-secret, empty, invalid and inconsistent values are still
rejected. Documented in `console/docs/oauth-conformance.md`; new tests in
`console/tests/oauth-discovery.test.ts`. SEP-3149 is still a draft; no DCR
change, no default auth flip, no token endpoint default change, no version or
package/lockfile change. Proof: `console/docs/proof/r277-t69-cimd-plural-auth.md`.

### Workspace symlink and TOCTOU containment (R276 / T70)

Added `resolveInsideReal` to `console/agent-env-mcp-server/src/lib/fsx.ts` and
its mirror `agent-env-mcp-server/src/lib/fsx.ts`: it canonicalises the allowed
root, refuses any symbolic link under it with a `PathError` and re-checks after
an optional hook so a swapped directory is refused. Updated the `resolveInside`
callers (workspace and sandbox `fs_*`, documents, symbols, browser, RAG, goals,
`SandboxStore`, sandbox cwd, verification, test, git, Cloudflare Pages, apps,
processes, coordination scaffold, value-booster, console AI engine and
consolidated routes). Added the R276 reproduction to the existing
`console/tests/capability-gaps.test.ts` suite: symlinks inside workspace and
sandbox that point outside return an error with no outside content, and a
check-to-open directory swap is refused. Suite count stays 88; no new tool,
limit or version change. Local multi-user race limit is documented in
`console/docs/untrusted-content.md`. Proof:
`console/docs/proof/r276-t70-symlink-containment.md`.

### Tasks fixture adapter and extension re-sweep (R278 / T71)

Extended the audit-only fixture adapter `console/scripts/mcp-conformance-fixtures.mjs`
with the pinned `@modelcontextprotocol/conformance@0.2.0` Tasks fixture tools
(`greet`, `slow_compute`, `failing_job`, `protocol_error_job`, `confirm_delete`,
`multi_input`, `test_tool_with_task`) using the real product `TaskJobStore`
on `<AGENT_ENV_HOME>/tasks` and the real tasks extension for
`tasks/get`/`tasks/update`/`tasks/cancel`; no fixture tool was added to the
382-tool catalogue and no product code, `TASK_TOOLS`, baseline or audit helper
was changed. Re-swept the 13 extension scenarios plus pending/draft and
authorization draft scenarios with the pinned suite (`server --suite all
--timeout 30000`: 53 scenarios, 229/3/8/1 checks): Skills 3/0/0 (39/0/6),
Tasks 7/2/1 (40/3/1), pending/draft server 3/0/0 (32/0/0), authorization
draft 1/0/2 (2/0/3); 19-scenario total 14 pass / 2 fail / 3 skip (113/3/10
checks) versus R271 6/10/3 and 81/28/10. The remaining Tasks failures are
separated into a real product input-flow bug/gap (`tasks/update` resume does
not deliver `inputResponses` to the handler and partial input fulfillment is
not kept) and the documented `tasks-required-task-error` semantic difference
(our Tasks opt-in never requires Tasks). Updated
`console/docs/mcp-conformance-extensions.md` with per-scenario results and
reasons. The standard helper now reports `2026-07-28` 189/2 checks (37
required pass) and `2025-11-25` 82/0; with the unchanged T66 baseline it exits
1 (`entries=27 matched=1 unexpected=1 stale=26`, new
`tasks-mrtr-input:scenario-timeout`), so the baseline needs a separate update.
Regenerated the security scan report after the adapter and rebase source
changes (`files=319`, `packages=391`). Proof:
`console/docs/proof/r278-t71-tasks-fixtures.md`.

### Conformance audit cross-links (R275)

Linked `console/docs/mcp-conformance.md` and
`console/docs/mcp-conformance-extensions.md` to each other after the R264
fixture audit and the R271 / T62 extension sweep both landed. The pointer
states the extension sweep totals (6 pass / 10 fail / 3 skip on 19 scenarios;
checks 81 passed / 28 failed / 10 skipped). The R264 audit numbers (75 pass /
9 fail / 52 skip) are unchanged; no code, fixtures, baseline or tests changed.

### Expected-failures baseline for the conformance audit (R274 / T66)

Added the pinned per-check baseline
`console/scripts/mcp-conformance-expected-failures.yaml` for
`@modelcontextprotocol/conformance@0.2.0` (gitHead
`42652fa94e5797dab97380c765564ecb2d4ccbbe`): 27 failing checks in the 9
optional not-scored tasks extension scenarios, keyed `<scenario>:<check-id>`
with no whole-scenario entries. `console/scripts/mcp-conformance-audit.mts`
now accepts `--expected-failures <path>`; after both server requirements runs it
reads the saved `checks.json` files (including not-scored scenarios), reports a
new `FAILURE` not in the baseline as `NEW` / unexpected (exit 1) and a listed
entry with no `FAILURE` (now passing, skipped, absent or renamed) as `STALE` /
stale (exit 1), and exits 0 when all failures are expected. Documented in
`console/docs/mcp-conformance.md`; proof in
`console/docs/proof/r274-t66-expected-failures.md`. No CI gate was added (D15
stays open), no fixture semantics, tool catalogue, threshold, profile, ranking,
version or fact changed (0.1.72; 382/52/88/7/20; npm 0.2.0 = 88/22). The
security scan report was regenerated only if its content changed.

### MCP conformance extension and draft scenario sweep (R271 / T62)

Added the standalone dated page `console/docs/mcp-conformance-extensions.md`:
the pinned `@modelcontextprotocol/conformance@0.2.0` (gitHead
`42652fa94e5797dab97380c765564ecb2d4ccbbe`) sweep of extension, pending and
draft scenarios against `/mcp`, with per-scenario pass/fail/skip checks and
reasons. Skills extension: 3/3 scenarios pass (enumeration 32/32, manifest
6/6, directory optional checks skipped). Tasks extension: 0 pass, 9 fail, 1
skip (all failures start at missing reference fixture tools). Pending header
validation passes (14/14, 10/10); `json-schema-2020-12` fails on the missing
fixture tool; auth metadata draft passes 2/2 and `dpop` skips 3 checks (DPoP
off by default). SEP-3371, call statements, agent discovery and file uploads
have no scenario in 0.2.0; WIF has a client-leg scenario only. No product bug
found, no fixture tools added, no CI gate, no code or test change; R264 files
untouched. Proof: `console/docs/proof/r271-t62-extensions-sweep.md`.
### MCP SDK 2.6.0 Skills/Tasks migration readiness (R272 / T67)

Added `console/docs/sdk-2.6-readiness.md`: a no-upgrade readiness check for
`@modelcontextprotocol/server` 2.6.0. A scratch install outside the repo
(`/tmp/t67-260`, compared with `/tmp/t67-250`) showed that
`new McpServer(info, { extensions: [skills] })` gives the same `skills/list`,
`skills/get`, `resources/read` and custom `tasks/get` results as the current
`SkillsExtension.attach` wiring on 2.5.0, that 2.5.0 rejects a skills extension
in `extensions` (`has no setup`, so package and wiring must move together),
and that duplicate extension ids, a second skills extension or a second
template named `io.modelcontextprotocol/skills` fail at construction. The only
deprecated `attach` use is `extension.attach(server)` in
`console/agent-env-mcp-server/src/lib/skills-extension.ts`. Risks recorded:
template registration order (first match wins), a template root mismatch
(live `skill://{+path}` vs the documented `skill://mcp-aio/{+path}`), and the
2.6.0 experimental `ext/tasks` and `ext/events` extensions sharing our ids but
not covering our custom events methods. D21 recommendation is A: stay on the
2.4.x line for now. No `package.json`, lockfile, version, tool or wire behavior
changed. Proof: `console/docs/proof/r272-t67-sdk-readiness.md`.

### Cache-aware context cost addendum (R270 / T65)

Added `console/docs/context-cost-model.md`, linked from
`console/docs/tool-search-quality.md`: a dated addendum that re-prices the
measured T55 schema tokens (2,533 gateway / 190,610 full) and the R14
multi-step task view (gateway/coding/full) with stated prompt-cache prices
(assumed 1.25 x write and 0.10 x read on the $2.00 per 1M input basis, $8.00
per 1M output), gives the formulas and worked arithmetic, and lists what the
numbers assume and omit. It cites arXiv 2612.25352, a2sys, Parasail and
SkillZip and notes that the T56 harness fields stay linear until a real-model
run (D13). No code, tool, ranking, threshold, frozen set, harness number or
existing measured T55/T56 table changed; version stays 0.1.72. Proof:
`console/docs/proof/r270-t65-context-cost-model.md`.

### Host matrix refresh for 18 December releases (R266 / T60)

Refreshed the host matrix in both mirrored copies of `agent-env-mcp-server/src/lib/host-matrix.ts` without changing the host count (20), capabilities, protocol eras or setup defaults. Claude Code verified build moves to 2.1.353 (2026-12-18): Skills from MCP servers are generally available; the row and host page note the 2.1.353 default changes that touch MCP connections (`mcp_tool` hooks block guarded actions on a lost server connection or session unless `"onFailure": "continue"`; OAuth MCP sign-in from a link asks for confirmation with No selected) and scope the `x-api-key`/`ANTHROPIC_AUTH_TOKEN` change to proxy model auth, not the MCP `Authorization` header. Codex moves to 0.179.0 (published 2026-12-17 UTC): MCP tools are restored on later turns after a temporary HTTP startup failure (#67948), with `/mcp login` server-name completion (#67641) and loopback/explicit-port OAuth callbacks (#68346); protocol era unchanged. Devin release notes 2026-12-17 add an opt-in connection note for `X-Devin-Session-Id`, `X-Devin-Bot-Id` and `X-Devin-Automation-Id` on outgoing HTTP/SSE MCP requests (off by default; logging/attribution, not auth) without changing Devin Desktop 3.17.16. Claude platform notes 2026-12-18 (MCP connector tool images beta with `mcp-client-2026-11-21`, P-384 TLS certificates, server-side auto mode checks from 2027-02-16) are recorded in `console/docs/host-matrix.md` and `console/docs/hosts/claude.md`; Claude Desktop stays verified at 18.35363.2 because 19.39161.1 was not probed. Per-row `checkedAt` is 2026-12-19 for Claude Code, Codex and Devin Desktop; `console/tests/host-smoke.test.ts` asserts the changed rows and dated sources, and `agent-env-mcp-server/scripts/doctor-config.test.mjs` expectations are updated. Facts unchanged: 0.1.72, 382 tools in 52 groups, 88 suites, 7 profiles, 20 hosts. Proof: `console/docs/proof/r266-t60-host-matrix-refresh.md`.

### Redirect URI and consent-page injection audit (R268 / T63)

Added the `runInjectionAuditSuite` negative matrix to the existing
`console/tests/oauth-discovery.test.ts` (suite count stays 88). DCR and CIMD
redirect URIs now reject `javascript:`, `data:`, `vbscript:`, control
characters, quotes, backslashes, angle brackets and userinfo; valid HTTPS and
HTTP loopback redirect URIs, including ports, queries and percent-encoding,
still work. Tests found one real bug: both `validRedirectUri` and
`validCimdRedirectUri` accepted control characters, quotes, backslashes and
angle brackets and stored the raw value. Both validators now reject those
characters (no valid RFC 3986 HTTP(S) redirect URI contains them), and the DCR
error text names unsafe characters. Tests also prove that HTML-breaking
`client_name` values from DCR and CIMD, operator labels, scope text and error
page inputs are escaped or never reflected, with no raw `<script>` or `<img>`
tag on login, consent or error pages. No default authorization change, no new
target or tool; `console/docs/oauth-conformance.md` documents the audit and fix.
Proof: `console/docs/proof/r268-t63-redirect-injection.md`.
### Auth extension evidence: DPoP, WIF and OpenID interop (R267 / T61)

Ran the pinned `@modelcontextprotocol/conformance@0.2.0` authorization server
scenario `dpop` (`draft`) against a locally started console with the new
optional helper `console/scripts/auth-extension-evidence.mts`: default
configuration (DPoP off) is 0 pass / 0 fail / 3 skip because DPoP is not
advertised; with `AGENT_ENV_OAUTH_DPOP_ENABLED=1` it is 2 pass / 0 fail / 1
skip (metadata algorithm checks pass; token-binding check is skipped because
`aenv_` tokens are opaque). WIF and EMA extension scenarios in 0.2.0 are client
scenarios, not authorization-server scenarios; they are recorded as skip with
reasons, and WIF is documented as not implemented (D19). Added a dated section
to `console/docs/oauth-conformance.md` citing the OpenID interop results, and
`runAuthExtensionSuite` in the existing `console/tests/oauth-discovery.test.ts`
suite (suite count stays 88) covering DPoP opt-in positive/negative behaviour
and rejection of WIF-shaped and unknown assertions with no silent fallback.
The tests found no production bug, so no server code changed; DPoP stays
opt-in, default auth and DCR are unchanged. Proof:
`console/docs/proof/r267-t61-auth-extensions.md`.
### Request-header trust: no foreign or internal URLs from headers (R269 / T64)

Hardened header trust after the Sylius Host-header SSRF lesson. In
`console/server.ts`, `requestBaseUrl` accepted any `X-Forwarded-Proto` string
and trusted any `X-Forwarded-Host` (or `Host`) when `APP_URL` was unset, so a
request header could put a foreign host or a `javascript:` scheme into OAuth
metadata, the `/authorize` page, `WWW-Authenticate` `resource_metadata`,
server card, AI Catalog, setup recipe and feedback discovery. It now accepts
only `http`/`https` and uses `X-Forwarded-Host` or `Host` only when the host
name is on the existing `/mcp` Host allowlist (loopback, configured public
origins, deploy URL, `AGENT_ENV_MCP_ALLOWED_ORIGINS`,
`AGENT_ENV_HTTP_ALLOWED_HOSTS`); otherwise it falls back to the configured
deploy URL. `/api/overview`, `/api/mcp/profiles` and `/api/access` now use the
same validated base instead of raw `req.headers.host`. `Forwarded` and
`X-Devin-*` stay unread; headers are never reflected or logged. No auth
default, allowlist, route or tool changed. Extended the existing
`console/tests/transport-conformance.test.ts` suite with section 13: a
67-row header trust matrix (27 positive, 40 negative) for `Host`,
`X-Forwarded-Host`, `X-Forwarded-Proto`, `Forwarded`, `X-Devin-*`, `Origin`
and `User-Agent` across OAuth metadata/authorize/consent, webhooks and `/mcp`
(suite count stays 88). `console/docs/untrusted-content.md` records the
guarantees and open limits (API routes still do not reject a foreign `Host`,
R251). Version stays 0.1.72 with 382 tools in 52 groups, 88 suites, 7 profiles,
20 hosts and 6 languages. Proof: `console/docs/proof/r269-t64-header-trust.md`.

### Local fixture adapter for official MCP conformance audit (R264 / T52)

Added `console/scripts/mcp-conformance-fixtures.mjs`, a preload fixture adapter
enabled only by `scripts/mcp-conformance-audit.mts` for the spawned console
child (`AGENT_ENV_CONFORMANCE_FIXTURES=1`, `NODE_OPTIONS=--import=...`, random
per-run `AGENT_ENV_MRTR_STATE_KEY`). It supplies the official suite's fixture
tools, resources, templates, prompts and completion capability while the tested
endpoint stays the real `/mcp` runtime with real SDK transports and MRTR state
verification; no result is manufactured and no product tool, profile, gate,
threshold, version or fact changed (382 tools, 52 groups, 88 suites, 7 profiles,
20 hosts; version 0.1.72). Reran the pinned
`@modelcontextprotocol/conformance@0.2.0` audit on 2026-12-19: check totals went
from 119 passed/57 failed to **165 passed/27 failed** for `2026-07-28` and from
45 passed/23 failed to **82 passed/0 failed** for `2025-11-25`; authorization
metadata stays 2/2 on each revision. Scenario totals went from 25 pass / 59
fail / 52 skip to **75 pass / 9 fail / 52 skip** (136 total): all 37 required
`2026-07-28` and all 30 required `2025-11-25` server scenarios pass, plus both
pending JSON Schema 2020-12 checks; the 9 remaining failures are optional
not-scored tasks extension (SEP-2663) scenarios needing task-enabled fixture
tools and are documented per scenario. Updated `console/docs/mcp-conformance.md`
with before/after numbers and per-scenario reasons; added proof
`console/docs/proof/r264-conformance-fixtures.md`. One fixture timing wait (100
ms) handles legacy SEP-1330 push elicitation after the suite's
`server-sse-multiple-streams` in a reused process; server behavior is unchanged.

### Cost-per-correct-answer fields in the real-model eval harness (R259 / T56)

Extended the real-model eval result schema and reports with `inputTokens`,
`outputTokens`, `estimatedCostUsd`, `priceAssumptions`, `correctTasks` and
`costPerCorrectAnswer` (null when no task passed), plus a `fixture` boolean
that marks a `--fake` run. Price assumptions are operator-supplied only:
`EVAL_MODEL_INPUT_PRICE_PER_1M` / `EVAL_MODEL_OUTPUT_PRICE_PER_1M` or
`--input-price-per-1m` / `--output-price-per-1m`; a missing or invalid input
or output price exits with code 2 and a clear error that names the variable or
flag, with no guessed price. `--fake` prints the fields with the `FAKE fixture`
label and the report repeats it. The frozen 17-task set, its hash, the site
`#quality` `pending key` state and all version, tool and threshold numbers are
unchanged; no real run without D13. Tests extended in the existing
`tool-search-quality.test.ts` suite (suite count stays 88);
`console/docs/tool-search-quality.md` documents the fields and prices. Proof:
`console/docs/proof/r259-t56-cost-per-answer.md`.

### Official MCP conformance audit refresh (R263 / T52)

Reran the pinned official conformance suite `@modelcontextprotocol/conformance@0.2.0`
(package gitHead `42652fa94e5797dab97380c765564ecb2d4ccbbe`) locally on commit
`259acedb` (`main` after R251/R252/R260) with the existing audit helper and
`--output-dir /tmp/mcp-conformance-audit-r263`. Results are unchanged from the
R253 run: 25 pass, 59 fail, 52 skip, 136 total across both server requirement
sets, authorization metadata and skipped client scenarios; check totals are
119 passed/57 failed for `2026-07-28` and 45 passed/23 failed for `2025-11-25`;
authorization metadata passes 2/2 on each revision. No new pass or fail came
from R251, R252 or R260; all required failures remain missing official fixture
names and stay documented per scenario. Updated the dated header, base commit,
command output path and comparison note in `console/docs/mcp-conformance.md`;
added proof `console/docs/proof/r263-conformance-refresh.md`. No code, CI gate,
threshold, version or fact changed (382 tools, 52 groups, 88 suites, 7 profiles,
20 hosts; version 0.1.72).
### Site copy refresh for completed work (R262)

Audited the six site catalogues and lazy section copies in EN, PL, DE, ES, FR and UK against `src/facts.ts` and the R243/R248/R252/R253/R254/R255/R258 proofs. Removed the stale "no dollar prices" claim from `pricing.head.sub` in all six languages and replaced it with the measured-tokens statement plus the labelled R258 USD estimate ($2/M tokens, one schema load per session, 1,000 sessions: gateway $5.07 vs full $381.22, no cache discount). Updated `mcpApps.listNote` with the R252 parent-window/origin pinning, standalone ignore and explicit-`none` CSP description; added the R243 real-flow measurement to `improvement.cycle.hookNote` (`sourceTokens` 731 -> `packageTokens` 350, -52.12%, 381 fewer tokens, `meetsHypothesis=true`), separated from the R226 sample chart (1,000 -> 760) and R225 frozen set (2,084 -> 415); clarified `contextOptimizer.historyNote` that SHA-256 hashes the stored 200-character snippet (R248); added the R253 official conformance audit limit (25 pass / 59 fail / 52 skip scenarios, suite 0.2.0, requirements 2026-07-28 and 2025-11-25, link to `console/docs/mcp-conformance.md`). Corrected gateway copy in all six catalogues and lazy files from "5/three meta-tools" and incomplete three-tool lists to the five gateway tools (`code_mode_exec`, `submit_feedback`, `tool_describe`, `tool_dispatch`, `tool_search`), with four meta-tools plus `submit_feedback`; regenerated `src/i18n/structured-data.generated.ts` (FAQ now uses the five-entry gateway profile against 382 full) and updated the `src/i18n/seo.ts` comment. R254 spec watchlist, R255 incident playbook and remaining R248 fixes had no stale site claim and were left unchanged; R245 OAuth checklist "No bug found" remains limited to that checklist. Extended existing `console/tests/site-improvement-data.test.ts` (suite count stays 88); no version, tool, profile, ranking, threshold, limit, console logic or fact (382/52/88/7/20, 0.1.72) changed. Local gates passed: root typecheck/check:facts/build within budget, console lint/i18n:gate/site tests, `agent-env-mcp-server` verify:docs, security scan (`high=0`; report refreshed on the merged tree, 171389 source lines (+14 over upstream 171375)). Deployed live with Freebuff Sites production (operation `fac912df-3ec7-4ab1-8038-b3b2b93c8048`, entry changed `index-DigSA2Wh.js` -> `index-B-Cu0qKS.js`); Lighthouse thresholds unchanged. Proof: `console/docs/proof/r262-site-refresh.md`.

### Bug hunt in R243/R248/R251/R252/R254 code (R261)

Reviewed newer code from R243, R248, R251, R252 and R254 and fixed three confirmed defects with regression tests in existing suites (suite count stays 88). `context_optimizer` `action: "history"` with `query` now filters every stored prompt-history entry before the newest-first `limit`; before, the store returned only the newest 500 entries, so an older match was hidden (same cap affected the `task_success` prompt-history baseline, which now scans all entries). `collectCycleInput` now uses the R225 store snapshot counts when the store holds more feedback than the outcome ledger (for example direct store feedback beside ledger rows), so `success`/`partial`/`failed`/`unknown` always sum to `records`. `console/docs/spec-2027-03-30.md` no longer claims the T52 official conformance run is missing: it links the dated R253 audit (`console/docs/mcp-conformance.md`) and `console/docs/proof/r253-t52-mcp-conformance.md` and keeps the open CI gate decision D15. R251 auth matrix and R252 MCP Apps relay changes were verified and left unchanged (`R251` matrix really asserts the 401/403 codes on all rows; `R252` origin pinning, JSON-RPC shape and standalone checks hold). A wording error in `console/docs/context-optimizer.md` (`task_success` before/after order) is corrected. Version stays 0.1.72 with 382 tools in 52 groups, 88 suites, 7 profiles, 20 hosts and 6 languages; no threshold, gate, ranking, tool, profile or `src/` change. Proof: `console/docs/proof/r261-bug-hunt.md`.

### Prompt-cache stability test and schema cost table (R258 / T55)

Extended `console/tests/tool-surface.test.ts` (existing suite, suite count stays 88) with section 9: two repeated requests and two fresh server starts must return byte-identical `tools/list` responses and tool order for `profile=full` (382 tools, sorted by UTF-16 code unit) and `profile=gateway` (five entries); two `tool_search` queries with equal scores inside the top 8 (`zapisz notatkę do pamięci o konwencji commitów`, `uruchom testy w sandboxie`) must return byte-identical `matches` bytes and tie order across repeated calls and across two fresh starts. Full and gateway `tools/list` bytes stay identical after `tool_search` calls. This is evidence only: no ranking, tool description, profile, default setting, threshold or tool change, and D18 remains open. `console/docs/proof/r258-t55-prompt-cache.md` carries the measured table from `src/facts.ts`: gateway 2,533 schema tokens vs full 190,610 (188,077 fewer, 98.67% saved, 75.25x), and the clearly labelled USD estimate at $2/M input tokens for 1,000 sessions with one schema load per session: gateway $5.07, full $381.22, saving $376.15, with the formula and assumptions written next to the table. `console/docs/tool-discovery.md` is generated by `npm run eval:agent-ux` and was not hand-edited. Version stays 0.1.72 with 382 tools in 52 groups, 88 suites, 7 profiles, 20 hosts and 6 languages; no gate, ranking, limit, publish, tag or force-push change.

### CIMD draft-03 gaps: keys, secrets and software_statement (R260)

Closed the CIMD draft-03 gaps in `console/src/server/oauth-cimd.ts`.
`validateCimdDocument` now rejects metadata that contains both `jwks` and
`jwks_uri` with a readable `invalid_client` error, rejects `client_secret` or
`client_secret_expires_at` whenever present, rejects private JWK material
instead of stripping it, and validates `software_statement` with the same
credential, key-material and shape rules: compact signed JWS with a non-`none`
algorithm, JSON object payload, required `iss`, matching `client_id` when
present, shape checks for present fields, only `none`/`private_key_jwt` auth
methods consistent with the document, no secrets, public-only keys and no
simultaneous `jwks`/`jwks_uri`. The statement is never returned in the client
shape and never overrides document metadata. Extended the existing CIMD suite
in `console/tests/oauth-discovery.test.ts` with positive and negative cases
(suite count stays 88); updated `console/docs/oauth-conformance.md` (the CIMD
draft-03 scope and limits section: no JWS signature or issuer trust verification, no
fetch of `jwks_uri` inside an unverified statement, request-level parameter not
consumed, and exact optional claim subset left open). Auth defaults, tools,
profiles, thresholds and version are unchanged (382 tools, 52 groups, 88
suites, 7 profiles, 20 hosts). Proof:
`console/docs/proof/r260-cimd-draft03.md`.

### MCP 2027-03-30 readiness watchlist and stale scan proof refresh (R254 / T53)

Added `console/docs/spec-2027-03-30.md` with the dated readiness map for the
2027-03-30 MCP revision (soft freeze 2027-01-15, next review 2027-01-08),
covering open and merged drafts: SEP-3570 Tasks in core, SEP-3405
conformance-driven SDK tiers, SEP-3498 data model/transport split, SEP-2778
type limits, SEP-3149 CIMD auth methods, progressive-disclosure
`groups/list`/`groups/get`, Events title, CIMD draft-03, `_meta` restoration
and SEP-2792 language preference. Linked from
`console/docs/transport-conformance.md` and `console/docs/discovery.md`; proof
in `console/docs/proof/r254-t53-spec-watchlist.md`. Also refreshed the stale
generated `console/docs/proof-security/dependency-scan.md` after earlier
R252/R253 source additions so the CI security scan diff gate matches again
(high=0, medium=82, files=316, surface pins match). No product code, tool,
version, threshold, ranking, gate or frozen set changed.

### MCP Apps relay, CSP and cross-origin regression (R252 / T51)

Hardened the MCP Apps views and extended `console/tests/mcp-apps.test.ts` for GHSA-5j2v-2w22-xrm3 (the CopilotKit MCP Apps renderer relayed JSON-RPC from any document in the widget iframe). Fixed a real gap found by the regression tests: the shared view script accepted `message` events from any window and origin and checked only part of the payload shape. The listener now accepts only `event.source === window.parent`, pins the host origin on the first parent message, requires JSON-RPC 2.0 (`id` + `result`/`error` for responses; only `ui/notifications/tool-result` with object params or `ui/notifications/host-context-changed` for notifications), ignores inbound messages in standalone previews, and sends only to `window.parent` — `targetOrigin: "*"` only for the first `ui/initialize` handshake, then the pinned host origin for every message including `tools/call`. The CSP meta tag now lists explicit `none` for images, connections, frames, objects, base URI, forms, fonts and media next to `default-src 'none'` and inline style/script; `_meta.ui.csp` stays omitted (no declared remote origins). Views stay read-only (D17); no write action is added. New tests cover all eight views with negative and positive assertions for third-party frame/document relay, origin pinning, wrong message shape, CSP declared origins and the `AGENT_ENV_MCP_APPS=off` switch (all tools, including the R232 attachments, lose `_meta.ui`, tools still answer text plus `structuredContent`, and the UI returns when the variable is removed). `console/docs/mcp-apps.md` has a security note. Version stays 0.1.72 with 382 tools in 52 groups, 88 suites, 7 profiles, 20 hosts and 6 languages; no tool, threshold, ranking, limit, gate, publish, tag or force-push change. Proof: `console/docs/proof/r252-t51-mcp-apps-relay.md`.

### Bug hunt in R225 context optimizer and R240/R242/R246 release code (R248)

Reviewed newer code not covered by R239 and fixed five confirmed defects with
regression tests. The context optimizer now reads only own finite weight keys,
so query terms like `constructor` or `__proto__` no longer produce `NaN`
relevance or package text. Damaged `context-optimizer.json` state is
normalized (packs, items, source types, query terms, feedback, weights) so
feedback and the experiment snapshot no longer throw. Prompt history
`contentHash` is SHA-256 of the redacted 200-character snippet as documented,
not of the full prompt. The `context_optimizer` history action searches the
whole stored file (up to 500 entries) before applying `limit`, so an old match
is not hidden by newer entries. The R246 clean-install smoke script now sorts
`EXPECTED.gatewayTools` before comparing sorted remote `tools/list` names.
R240 manifest/registry code, R242 dashboard and rule consistency, and R246
smoke behavior were reviewed with no further confirmed defect; two suspected
points without a confirmed failure are listed in the proof. No version,
threshold, ranking, limit, tool, eval set or `src/` change. Gates passed:
console lint/build, security scan (`high=0`), `check:facts`, `verify:docs`,
package tests (557 passed) and all 60 console test entries in staged chunks.
Proof: `console/docs/proof/r248-bug-hunt-context-release.md`.

### Consistency and drift audit after R223–R233 (R235)

Audited counters and references against the current 382 tools in 52 groups, 88 suites, 7 profiles, 20 hosts and 6 languages. Fixed the duplicate runbook section `## 20.` by moving the append-only read-only/hash block to the end as `## 60.` (sections now run uniquely 1–60), added the missing six host ids to runbook section 56 and six host rows to `console/docs/hosts/README.md`, and fixed the blank-line boundary before the R242 Grafana subsection in section 58. Replaced stale `2,443` gateway schema tokens with `2,533` in current docs, stale `378` values in the README banner, server comments, tool-discovery table/test marker and runbook with `382`, corrected the retry-safety counts to 174/108/100 from the 382-tool snapshot, and annotated the frozen 378-tool scale row. Replaced the wrong hardcoded control12 catalogue count with wording shared by `console/docs/tool-discovery.md` and its generator, and updated the release-manifest fixture to `toolCount: 382`. Checked R230 Prometheus/R242 Grafana consistency, duplicate 0.1.72 CHANGELOG headings, generated facts (surface pin 382, capability map 382/52, structured data 382), Polish fragments in non-Polish site copy, dead keys in checked site data and skipped tests. Historical research/proof snapshots with 378 or 14 hosts were left frozen and reported. No version, tool, profile, threshold, ranking, limit, publish, tag or force-push change; no `src/` change. Gates passed: console lint/build, root build within budget, i18n gate, full console tests split into chunks, agent-env tests (557 passed), security scan (`high=0`), `check:facts`, `verify:docs`. Proof: `console/docs/proof/r235-consistency-audit.md`.

### Site: OAuth conformance block with MCP 2026-07-28 checklist (R249)

Added a third full-width card (`data-oauth-conformance`, anchor `#oauth-conformance`) inside the existing `#security` section in all six languages. It documents the R245 / T33 OAuth conformance work against MCP 2026-07-28: an 11-point checklist split into RFC 9207 `iss` (4 points), RFC 8707 `resource` (5 points) and CIMD-first / DCR fallback (2 points), with every point carrying a positive and a negative test in `runOAuthConformanceSuite`. The block states the CIMD-first position (`client_id_metadata_document_supported: true`, metadata document URL without writing `oauth-clients.json`, missing or invalid metadata = 400 `invalid_client` with no redirect, `AGENT_ENV_OAUTH_CIMD_ENABLED=0` disables CIMD) and keeps RFC 7591 DCR at `POST /oauth/register` as the compatibility fallback, deprecated in 2026-07-28 but not removed. It notes that the tests found no production bug, that only tests and documentation changed (0 production source files, no authorization default changed) and that client-side RFC 9207 validation is covered by the test-side validator matrix. A new page-style chart (`OAuthConformanceChart.tsx`) shows the 4/5/2 area split and 11/11 positive and 11/11 negative checklist-row coverage (row counts, not assertion counts), using palette tokens and `useDraw` for `prefers-reduced-motion`. Data lives in `src/oauth-conformance-data.ts` and is checked against the R245 checklist, proof, test suite, runbook and server source by `console/tests/site-oauth-conformance-data.test.ts`. No version, threshold, ranking, limit, tool or OAuth code change. Proof: `console/docs/proof/r249-site-oauth-conformance.md`.

### Bug hunt in R223–R236 code (R239)

Reviewed the recent alerts, Continuous Improvement, twenty-host, SBOM/RFC 8707,
`mcp.callProjected`, Prometheus `/metrics`, eval harness and `verify-install.mjs`
code and fixed nine confirmed defects, each with a regression test. Continuous
Improvement now rejects frozen-set paths outside the workspace by path segment
(a sibling prefix was accepted), filters the cycle category before the top-3
selection, applies `limit` to the KPI experiment set with matching `kpis` and
`json.kpis`, refuses a second decision on a decided experiment, and escapes
pipes/newlines in the Markdown table. `mcp.callProjected` keeps `__proto__` as an
own field, the budget forecast uses `>=` for projected tokens like the snapshot,
Prometheus normalizes control characters in tool names so label sets stay
unique, and OpenClaw/OpenCode token headers match their documented `${VAR}` /
`${env:VAR}` syntax in config snippets, `hostconfig` and `setup`. Version,
thresholds, ranking, limits, host list and tools are unchanged. Proof:
`console/docs/proof/r239-bug-hunt.md`.

### Site: context optimizer block with frozen 2,084 -> 415 measurement (R244)

Added a fourth full-width card (`data-context-optimizer`, anchor `#context-optimizer`) inside the existing `#improvement` section in all six languages. It documents the R225 `context_optimizer` module in the existing `optimization_advice` group: the ten collected source types and their citation examples (`prompt_history`, `handover`, `handoff_capsule`, `trace_pattern`, `fact`, `memory`, `reflection`, `skill`, `knowledge`, `rag`), local-only input under `AGENT_ENV_HOME`, the hard token budget (default 900 via `AGENT_ENV_CONTEXT_PACK_BUDGET`, clamped 200-4000; per-call `tokenBudget` 200-4000; shortened or `rejectedBy.budget` items, final markdown package checked against the limit), prompt history without full prompt text (`$AGENT_ENV_HOME/prompt-history.jsonl`, `AGENT_ENV_PROMPT_HISTORY_FILE`, `AGENT_ENV_PROMPT_HISTORY=0` disable switch, `AGENT_ENV_PROMPT_HISTORY_MAX_BYTES` default 4 MiB, 200-character redacted snippet, SHA-256, nine whitelisted prompt keys, 13 stored fields plus optional `sessionId` and `agent`, up to eight tools used, `fullContentStored: false`), feedback and learned weights (`success`/`partial`/`failed`/`unknown`; source step 0.06 within 0.5-1.8, term step 0.03 within 0.75-1.3; no tool id or name rules; outcome ledger `context_optimizer`/`context_pack_feedback` with `workPerformed: false`; state file `$AGENT_ENV_HOME/context-optimizer.json`, 50 packs and 200 feedback records), source citations `[source: <type>:<ref>; relevance <score>]` with duplicate removal by content fingerprint and citation, `redactText` secret redaction, and the Continuous Improvement link through category `context` (no R243 hook details). A new page-style chart (`ContextPackChart.tsx`) compares the frozen 4-task measurement at a 400-token budget: 2,084 -> 415 tokens with required fact hits 4/4 -> 4/4 (fewer tokens -80.1%), using palette tokens and `useDraw` for `prefers-reduced-motion`. The block states clearly that the numbers are local `ceil(chars / 4)` estimates for context-pack selection only, not model answer quality or host token billing, from the frozen set not tuned after the first run. New data module `src/context-optimizer-data.ts`; full lazy copy in `src/i18n/copy/lazy-{en,pl,de,es,fr,uk}.ts`; new `console/tests/site-context-optimizer-data.test.ts` checks every fact against R225 docs, proof, source, config, tests and Continuous Improvement docs, plus section/chart wiring and six-language shape/terms/no-Polish-fallback; `console/tests/site-improvement-data.test.ts` adds the new markers and the test is appended to the `console/package.json` test chain. Version stays 0.1.72 with 382 tools in 52 groups, 88 suites, 7 profiles, 20 hosts and 6 languages; no tool, threshold, ranking, limit, publish, tag or force-push change. Gates: console tsc, R225 context-optimizer test, all site data tests, i18n gate; root typecheck, `check:facts` (382), build within budget (main JS 99.4/100 kB gzip, EN 111.7/120 kB, locales 125.4-128.1/155 kB, Improvement chunk 7.7 kB gzip); `verify:docs`; local browser checks in six languages (axe 0, overflow 0 at 1024/1440/391, no errors, 8 iframes/8 URIs, 382 present/381 absent, no Polish fallback). Deployed live with Freebuff Sites production: request `r244-deploy-20261219-01`, operation `644169fa-2aeb-4ae8-956b-359475677491`, published true, deployed_at 2026-12-19T01:29:25.655Z; live HTTP 200 for six languages and `/api/health`, live browser checks in six languages passed (axe 0, overflow 0, all card facts, R238/R241/R232 intact). Proof: `console/docs/proof/r244-site-context-optimizer.md`.

### Host matrix freshness test and refresh checklist (R247 / T36)

`console/tests/host-smoke.test.ts` now checks `HOST_MATRIX_CHECKED` as a
real ISO date that is not in the future, rejects `unknown` cells without an
explicit reason in `protocolNote` (today only Microsoft 365 Copilot's
protocol era, with "no source states ..."), keeps 20 hosts in `HOST_MATRIX` and
`SETUP_HOSTS`, and warns for rows older than 45 days with host name and checked
date (strict failure with `HOST_MATRIX_FRESHNESS_STRICT=1`). Added the refresh
checklist (official changelog, client/extension matrix, one smoke per new host,
checked date) to `console/docs/host-matrix.md` and
`console/docs/hosts/README.md`. No host, version, threshold, setup or tool
change.

### Clean install smoke from the tarball in `distribution.yml` (R246 / T35)

Added `agent-env-mcp-server/scripts/clean-install-smoke.mjs` and a
`distribution.yml` step that installs the packed tarball in an empty
`$RUNNER_TEMP/install-smoke-*` directory outside the checkout, starts the
installed bin over stdio and checks the tarball package version against
`serverInfo.version`, `tools/list` against the installed registry (88 tools in
22 groups for the standalone package) and exact tool names. The remote gateway
`profile=gateway` check is warning-only, uses no secret and currently reports
HTTP 401. Documented in `agent-env-mcp-server/docs/releasing.md`. No publish,
tag, version, threshold, tool, ranking or limit change.

### OAuth 2026-07-28 conformance evidence (R245 / T33)

Added `runOAuthConformanceSuite` to `console/tests/oauth-discovery.test.ts`
with the full matrix for the MCP 2026-07-28 OAuth guidance. RFC 9207: server
emits exactly one `iss` matching metadata issuer on success and all error
redirects (`invalid_request`, `invalid_scope`, `invalid_target`,
`unsupported_response_type`, `access_denied`), ignores incoming `iss` and
overwrites pre-existing `iss` in registered redirect URIs; unverified
redirect and bad `state` stay HTML errors with no redirect and no `iss`; the
test-side client validator accepts the good value and rejects wrong, missing,
mixed and duplicate `iss` on success and error responses. RFC 8707: resource
and audience positive/negative checks on authorization request, code exchange,
refresh (including rotation and non-consumption on rejection),
client_credentials (including a client bound to another resource) and ID-JAG
(`aud` missing/wrong, claim/request resource, jwt-bearer, assertion not
accepted as bearer). CIMD: metadata URL completes the flow without DCR storage,
invalid metadata fails closed with `invalid_client`, kill switch rejects CIMD,
while DCR registration remains a working fallback with CIMD on and off; DCR is
deprecated by MCP 2026-07-28 but not removed. Tests found no production bug and
auth defaults, endpoints, tools, version and thresholds did not change. Added
the checklist table in `console/docs/oauth-conformance.md`, linked from
`console/docs/transport-conformance.md`, and the short R245 subsection in
`console/docs/operator-runbook.md`. Proof:
`console/docs/proof/r245-t33-oauth-conformance.md`. Gates: focused OAuth test
and full console `npm test` exit 0, `verify:docs` exit 0, `security:scan`
high=0 with surface pins matching.

### Site: Prometheus /metrics (R230) and OpenTelemetry (R223) observability block (R241)

Added a third full-width observability card inside the existing `#improvement` section in all six languages. It documents GET /metrics as Prometheus text 0.0.4 (`text/plain; version=0.0.4; charset=utf-8`, Cache-Control `no-store`, admin-only via `requireScope('admin')`, 401 without credentials, 403 without admin scope, Bearer admin token / operator session / `AGENT_ENV_UI_TOKEN`), the six metric families (`mcp_server_calls_total`, `mcp_server_errors_total`, `mcp_server_operation_duration_seconds`, `mcp_tokens_used_total`, `mcp_cost_usd_total`, `mcp_budget_state`), seven labels, `tok_<8 hex>` short token label, 5000-series cap, 120-character tool-name cut and the runbook section 58 scrape example with local http/127.0.0.1:3000 note. A new palette-token chart (`MetricFamiliesChart.tsx`) shows 4 counters, 1 histogram and 1 gauge derived from the R230 source and runbook, explicitly not live scrape values, and respects `prefers-reduced-motion` through `useDraw`. The OTel R223 note connects spans/metrics (`mcp.tokens.used`, `mcp.cost.usd`, `mcp.budget.state`, first duration histogram) to the same data. New data module `src/observability-data.ts`; full lazy copy in six `lazy-*.ts` files; new `console/tests/site-observability-data.test.ts` verifies facts, labels, redaction, buckets, limits, scrape example, section/chart and six-language copy against the repository, and `console/tests/site-improvement-data.test.ts` removes the old negative Prometheus assertions while keeping shape checks. After upstream R225 landed on `main` during the round, the branch was rebased onto a252fc9c (382 tools in 52 groups), the R238 R225 hook note in six languages was updated to say R225 is on `main` (context_optimizer, prompt history, measured schema costs), and the rebased build was redeployed. Verified live after the final production deploy: R232 8 MCP Apps iframes/URIs, R238 `#improvement` cards with the R225-on-main note and R241 observability card present in all six languages; axe 0, overflow 0 at 1024/1440/391, 382 tools present, 381 absent, no Polish fallback. Deploy: site `3f6b2c1a-9d4e-4b7a-8c21-5e0d9a7b4c63`, production environment `cac1aa4b-a1eb-4990-b353-196df700a4a1`, request `r241-deploy-20261219-02`, operation `26f755d4-5e9c-4f8d-8090-b7f173155962`, published true, deployed_at `2026-12-19T01:03:11.087Z`, entry asset index-B2kKFcR3.js; first pre-rebase deploy operation `20f38d89-9aea-4488-bfaf-6c999f080bdb`. Budget: main JS 99.4 kB of 100 kB; EN page 111.7 kB of 120 kB. Version stays 0.1.72; no tool, threshold, ranking, limit, publish, tag or force-push change. Proof: `console/docs/proof/r241-site-prometheus.md`.
### Continuous Improvement: R225 context optimizer connected end to end (R243)

Connected R225 (`context_optimizer`) to R226 Continuous Improvement without new
tools, ranking rules or version changes. `context_optimizer feedback` now
includes `sourceTokens`, `packageTokens`, `includedItems`, `usedItems` and
`relevanceAccuracy` in the `source: context_optimizer` /
`kind: context_pack_feedback` outcome row and in its `metrics` response. The
cycle reads that ledger row plus the real R225 store (`contextOptimizer` and
`promptHistory` are passed by `runtime.ts`); every recorded feedback, success
or failure, creates `dev_context_outcomes` in category `context` with real
`tokens_pack`, `relevance_accuracy`, `task_success` and `cost` before/after
values, and a failed feedback raises severity by `failed / records`.
`ContextOptimizerStore.experimentSnapshot()` aggregates real packs and
feedback: mean source/package tokens, clamped mean ranker relevance vs observed
used/included share, feedback outcome score vs prompt-history baseline, and
USD cost through `tokenBudgetCallCostUsd`. For category `context`,
`continuous_improvement_experiment` fills omitted `options.before`,
`options.after` and missing secondary metric values from real R225 data (both
on record and measure) and returns `contextMetrics`; explicit values stay
supported. Added `console/tests/context-ci-hook.test.ts` (registered
`context_optimizer pack` -> `feedback` -> `cycle` -> `record`/`measure` ->
`report`, success and failure) and extended
`console/scripts/continuous-improvement-demo.mts` with the real R225 flow.
Updated `console/docs/continuous-improvement.md`,
`console/docs/context-optimizer.md` and runbook section 59. No `src/` change;
the R238 site copy still says the R225 hook is in progress and needs a separate
site update. Version stays 0.1.72 (382 tools, 52 groups, 88 suites, 7 profiles);
no threshold, frozen set or limit changed. Proof:
`console/docs/proof/r243-context-ci-hook.md`.

### Work optimization: prompt history and context optimizer (R225)

Added one task-start context orchestrator, `context_optimizer`, in the existing
`optimization_advice` group (52 groups stay; 382 tools, 7 profiles, 88 suites,
version stays 0.1.72). Its `pack` action collects similar prompt history entries,
handovers, handoff capsules, repeated successful trace patterns, memory,
verified facts, reflections, skills, knowledge vault entries and RAG hits;
ranks them by query overlap, authority, recency and learned weights; removes
duplicate excerpts and citations; redacts secrets with the existing rules; and
compresses the result into a markdown package strictly within a hard token
budget (default 900 via `AGENT_ENV_CONTEXT_PACK_BUDGET`, per-call 200-4000).
Every item carries a source citation; metrics report package tokens vs source
tokens and rejected items by reason. `feedback` records used item ids and the
outcome (`success`, `partial`, `failed`, `unknown`), updates source-type and
query-term weights only (never rules by tool id or name) and appends an outcome
ledger line. `history` lists short prompt-history entries.

Prompt history writes at most 200 redacted characters plus a SHA-256 hash,
profile, tool, tools used, token counts, outcome, duration and time to
`$AGENT_ENV_HOME/prompt-history.jsonl`; full prompt text is never stored.
It is on by default for traced tool calls and disabled with
`AGENT_ENV_PROMPT_HISTORY=0`. Manual and gateway start hints say when to call
`context_optimizer`; `coding` (still 40 tools) and `research` expose it through
`extraTools`, `ops` through its group and gateway through
`tool_search`/`tool_dispatch`. The tool count and measured schema profile costs
in facts, README, site data, capability map, surface pin and tests were
regenerated from the new snapshot and task-cost run (382 tools, 52 groups;
full 190,610 tokens, gateway 2,533). `check:facts` now adds profile
`extraTools` to the coding count so the check matches the real profile.
Site copy uses the facts template, so all six languages were regenerated; no
manual translation of new site sections was needed. Docs:
`console/docs/context-optimizer.md` and the runbook section "Context optimizer
(R225)". Proof: `console/docs/proof/r225-context-optimizer.md`.

### Operator observability: Grafana dashboard and PromQL alert rules (R242 / T34)

Added `console/docs/observability/grafana-dashboard.json` (six panels, `profile`
and `tool_group` variables, Prometheus data source variable) and
`console/docs/observability/prometheus-alerts.yml` (three PromQL rules: tool
error rate, tool p95 latency, per-token budget near limit). The runbook section
58 has the scrape/rules example, Grafana import steps, access note and label
rules. New test `console/tests/observability-dashboard.test.ts` checks that
every metric name and label used by the pack exists in the `/metrics` output
and that no label suggests arguments, prompts or content. No new endpoint, tool,
version, gate threshold, ranking, frozen set or limit changed.

### Site: Continuous Improvement (R226) and cost alerts with forecast (R223) sections (R238)

Added the `#improvement` section to the public site in six languages, between `#learning` and `#inside`. The Continuous Improvement card shows the cycle -> experiment -> report flow, the three `optimization_journal` tools (`continuous_improvement_cycle`, `continuous_improvement_experiment`, `continuous_improvement_report`), store `$AGENT_ENV_HOME/improvement/experiments.json`, admin API `/api/continuous-improvement/*`, decisions, the real R221 frozen-set SHA-256 and the R225 context hook status (hook ready; R225 module not on `main`, stated as in progress). Its KPI chart is explicitly labelled demo output from example inputs (tokens_pack 1000 -> 760, cost 0.4 -> 0.32, task_success 0.7 -> 0.72, relevance_accuracy 0.8 -> 0.82), computed by the tool; no live experiment ledger is committed. The cost alerts card shows Events `budget.warning`/`budget.exceeded`/`slo.warning`/`slo.critical`, resource `agentenv://alerts`, admin `GET /api/operator-alerts`, forecast fields (basis `current_rate` plus the separate R220 `linear_window` row forecast), OpenTelemetry token/cost/budget names and runbook section 58. Its forecast chart uses the two sample token budgets already in `src/mcp-apps-data.ts` and is labelled sample data, not live production telemetry. New data module `src/improvement-data.ts`, two palette-token CSS charts using `useDraw`, and `console/tests/site-improvement-data.test.ts` check facts against the repository; all six lazy copies are complete with no Polish fallback. R230 Prometheus `/metrics` landed upstream during the round and is not described as part of these blocks. `Home.tsx` now uses a minimal `SECTION_ORDER` so main JS stays within budget (99.4 kB of 100 kB); the optional footer links were dropped for the same budget. Version stays 0.1.72; no tool, threshold, ranking, limit, publish, tag or force-push change. Gates: console i18n gate, console lint, seven site tests, root check:facts, root typecheck, root build within budget (main JS 99.4 kB of 100 kB, lazy Improvement chunk 4.1 kB gzip) and `agent-env-mcp-server` verify:docs all pass. Deployed to production with Freebuff Sites (site `3f6b2c1a-9d4e-4b7a-8c21-5e0d9a7b4c63`, environment `cac1aa4b-a1eb-4990-b353-196df700a4a1`, request `r238-deploy-20261219-01`, operation `2a1d3904-d653-443b-b88e-d55c4306b8b4`, `published: true`, deployed_at `2026-12-19T00:31:34.309Z`) using the recorded `replaceChat`; live HTTP 200 in six languages with new asset assets/index-BShOD5Pn.js, axe 0 and overflow 0 at 1024/1440/391, localized section texts, 381 tools, no 378 and no Polish fallback outside PL. Proof: `console/docs/proof/r238-site-improvement-alerts.md`.
### Release readiness audit for public 0.2.0 (R240)

Audited the full release path on `main` after rebasing onto R225 (`context_optimizer`): npm tarball and dry-run
publish, `server.json` and registry scripts, CycloneDX SBOM, release and
distribution workflows, release manifest/signature, release docs and MCPB/OCI.
No publish, tag, version bump or threshold change; package stays 0.2.0 and
console stays 0.1.72 (382 tools / 52 groups / 88 suites / 7 profiles). Fixed
the workflow gap where `release.yml` required a signed manifest that no step
created: added `agent-env-mcp-server/scripts/release-manifest.mjs` (canonical
manifest, SHA-256/size file list, treeDigest, surface fields from
`console/surface-pin.json`, Ed25519 signature from `RELEASE_SIGNING_KEY_PEM`,
self-check, no key output) and a signing step before the presence check. Fixed
`publish:registry --dry-run` to print commands without an installed
`mcp-publisher` (real runs still need v1.8.27+). Corrected stale release docs:
tarball is 303 files / 671.6 kB packed / 2.8 MB unpacked, manifest example is
382 tools with the current digest, the public-key trust anchor is marked
planned rather than present, and `auto-update` wording matches the fact that
verification is still not enforced (D3). Extended
`console/tests/release-manifest.test.ts` with generator, missing-key, registry
dry-run and workflow-order tests, plus a day-of-release checklist in
`console/docs/proof/r240-release-readiness.md`. Gates: console lint/build/i18n
and full `npm test` exit 0, security scan high=0 and surface pins match;
package `npm test` 557 passed with `verify:install`, `verify:registry`, SBOM
and publish dry-runs exit 0; `check:facts` exit 0. Docker builds, live
workflows and registry/npm publishing were not run; D3, D4/D10 and first-token
choices remain for Lukasz.


### Site: live production verification in six languages (R236)

Checked the public site `https://mcp-aio.freebuff.site` against `main` after R227 (twenty hosts), R226 (381 tools in 52 groups), R231/R233 (quality section with `pending key`) and the existing MCP Apps section. The live site was still the R214 build with the old tool count; no source or translation fix was needed. Built the root site (`npm run build`, exit 0, within budget, entry assets/index-BA1eZ9lV.js), checked the local build in all six languages, then deployed the same build with the Freebuff Sites deploy action: site `3f6b2c1a-9d4e-4b7a-8c21-5e0d9a7b4c63`, production environment `cac1aa4b-a1eb-4990-b353-196df700a4a1`, manifest `deploy.json`, deploy operation `9919e3f6-9bdc-46b5-b089-0cf99e40944b` (request `r236-deploy-20261218-04`, state `succeeded`), `published: true`, `deployed_at` `2026-12-18T23:47:53.922Z`. The first attempt refused because R214 deployed the site from another chat; the retry used the recorded `replaceChat` for that chat, as explicitly requested for this live deployment. Live HTTP 200 for `/` and `?lang=<en|pl|de|es|fr|uk>`, `/api/health` 200; browser checks in six languages show 381 tools in 52 groups, 88 suites, 7 profiles, 8 themes, 6 languages, 20 host tabs including OpenClaw, OpenCode, Google Antigravity, Grok Build, Postman, Microsoft 365 Copilot and Devin Desktop, `#quality` with 17 tasks, short hash `77befb3a52bc0af5`, status `pending key` and a separate fixture; no outdated tool count, no fourteen-host wording, and no Polish-only letters outside PL. R232 (`b7e1d2ea`) is not on `main`; the existing MCP Apps section is live. Version stays 0.1.72; no counts, thresholds, ranking, tools or translations changed; no publish, tag or force push. Proof: `console/docs/proof/r236-site-live-verify.md`.

### Operator cost visibility: Prometheus `/metrics` and alert/forecast tests (R230 / R31 T21, T23)

Added the `GET /metrics` endpoint in `console/server.ts` in Prometheus text
exposition format 0.0.4 (`Content-Type: text/plain; version=0.0.4; charset=utf-8`).
It exposes `mcp_server_calls_total` and `mcp_server_errors_total` counters, the
`mcp_server_operation_duration_seconds` histogram with the OTel buckets,
`mcp_tokens_used_total` and `mcp_cost_usd_total` counters, and the
`mcp_budget_state` gauge (value = used percent). Labels are limited to
`profile`, catalog `tool_group`, `tool_name`, `status`, `budget_state`,
`budget_period` and the short token label `tok_<8 hex>`; arguments, prompts,
results, secrets and raw token ids never enter a name or label. Names map to
the R223 OTel metrics (`mcp.server.operation.duration`, `mcp.tokens.used`,
`mcp.cost.usd`, `mcp.budget.state`). The route is admin-protected with the
same `requireScope('admin')` guard as `/api/operator-alerts` (401 without
credentials, 403 without the admin scope, 200 for an admin Bearer token or
operator session); loopback-only was rejected because the console usually
sits behind a reverse proxy or container where every peer is loopback. Series
are filled in process by the existing tool tracing
(`console/agent-env-mcp-server/src/lib/prometheus-metrics.ts`,
`console/agent-env-mcp-server/src/lib/tracing.ts`) and the budget gauge is
computed at scrape time from `TokenStore` + `TokenBudgetStore`; no new store,
schema or timer. Extended `console/tests/token-budget.test.ts` with R230
sections: Prometheus format and label escaping, redaction of a real
secret-like argument, access control, budget gauge, and once-per-threshold-per-period
budget alert markers with a clean next window. Added the `/metrics` subsection
with a Prometheus scrape example and metric mapping to
`console/docs/operator-runbook.md` section 58 (English). No new MCP tools, no
ranking or gate changes, no alert forwarder (D8), version stays 0.1.72 with
381 tools / 52 groups / 88 suites / 7 profiles / 20 hosts / 6 languages.

### Site: real-model task-success measurement and frozen-set rule (R233 / R33)

The root website's quality section (`#quality`, `#accuracy` anchor) now shows
**Real-model task success** in all six languages: the frozen 17-task set
with the category chart (3 search, 3 selection, 4 arguments, 3 read result,
4 chains), the short task-set SHA-256 with the full hash in details, pinned
model settings (`gpt-4o-mini`, temperature 0, max tokens 1600, max turns 8,
`gateway`/`direct`) and the publication rules from T28. The first real result
is shown as **pending key** (no `EVAL_MODEL_API_KEY` in the environment, no
invented score); the `--fake` 17/17 run is shown separately and labelled as a
fixture, not a model measurement. Chart bars use the page palette and
`useDraw`, so they sit still under `prefers-reduced-motion`. Site data lives
in `src/quality-eval-data.ts`; `console/tests/site-accuracy-data.test.ts`
checks it against `console/scripts/real-model-eval-tasks.json` and its
`.sha256` sidecar plus all six language copies. `console/docs/tool-search-quality.md`
links to the public section. Version stays 0.1.72; upstream R226 moved the tool
count to 381 in 52 groups, this round changed no counts (88 suites, 7 profiles,
20 hosts, 6 languages, 8 themes); no ranking, threshold, existing-set or
structured-data changes; no publish or tag.

### CI fix: Packed tarball expects all 20 setup hosts (R234)

The `Packed tarball` job in `ci.yml` failed on `8c74943d` in
`npm run verify:install` at `setup --print --json without a host lists
candidates`: the script still asserted 14 candidates while `SETUP_HOSTS` has
20 hosts after R227 added six (OpenClaw, OpenCode, Google Antigravity, Grok
Build, Postman, Microsoft 365 Copilot). `doctor-config.test.mjs` was already
updated to 20 in R227; `verify-install.mjs` was missed. Updated the assertion
to 20 candidates and checks the six new hosts too. No product code, tool,
version, ranking or gate threshold changed; `npm run verify:install` passes
against the packed and installed tarball.

### Honest quality signal: real-model task-success harness and per-stage frozen sets (R231 / T27, T28)

Added the real-model task-success harness (`console/scripts/real-model-eval.mts`,
core in `console/scripts/lib/real-model-eval.mts`) with a frozen 17-task set in
`console/scripts/real-model-eval-tasks.json` and a committed `.sha256` sidecar
(`77befb3a52bc0af57b75b68943da0fff168042adc7c0dde0e1bbe205264e5600`). The set
covers tool search, tool selection, correct arguments, reading results back
and two-to-four-step chains; every task checks logical tool choice (with
gateway `tool_dispatch` unwrapped), argument values, a non-empty result and the
final answer. The harness records model id, temperature, max tokens, date,
server version, task-set hash, call shape (direct/gateway/code mode), tokens,
duration, per-task pass/fail reasons, failures and averages; the API key,
base URL and model name come only from env (`EVAL_MODEL_API_KEY` or
`OPENAI_API_KEY`, `EVAL_MODEL_BASE_URL`, `EVAL_MODEL`). No key was present, so
the first real-model result stays **pending key**; the deterministic `--fake`
fixture proves the harness, server execution, scoring and result validation
end to end without being reported as a model measurement. Documented the
per-stage frozen-set rule (new blind set per stage, hash before first run,
existing sets read-only, first result published unchanged, failures next to
averages) in `console/docs/tool-search-quality.md` and referenced it from the
round 24 research. Added tests to `console/tests/tool-search-quality.test.ts`
for checksum validation, the fake run, scoring failures, result validation
and env-only model settings. Version stays 0.1.72, 378 tools in 52 groups,
88 suites, 7 profiles; no ranking changes, no new tools, no publish or tag.
### MCP Apps third wave: approvals and tasks board, memory explorer, test and sandbox inspector (R232 / T30)

Added three focused `ui://` views and attached them to existing read-only tools:
`ui://mcp-aio/approvals-tasks` on `task_list` (with `mcp_apps_status` for
pending OOB approvals), `ui://mcp-aio/memory-explorer` on `knowledge_context`,
`memory_list`, `skill_list`, `knowledge_vault_list` and `rag_collections`, and
`ui://mcp-aio/test-inspector` on `test_failures` and `sandbox_list`. There are
eight `ui://` resources in total. No new MCP tool is registered and the tool count is
unchanged from main (381 tools in 52 groups after parallel R226, 88 suites,
7 profiles, version stays 0.1.72); tool descriptions,
schemas and the existing `_meta.ui` mapping are unchanged, and the surface pin
matches. Safe fields only: no approval arguments, secrets, task notes, memory
values/excerpts, raw content, failure messages, output tails, sandbox
arguments, stdout, stderr or return values. Views keep the CSP meta tag, no
CDN, `prefers-reduced-motion`, and both the host-side fallback and
`AGENT_ENV_MCP_APPS=off` still strip every `_meta.ui`. The console preview at
`?view=mcp-apps` adds cards for the new views from admin routes `/api/tasks`,
`/api/memory`, `/api/skills`, `/api/knowledge-vault`, `/api/rag` and
`/api/sandboxes` and lists all eight resources, with catalog keys
`mcpApps.*` in all six languages (8 themes unchanged). The product site MCP
Apps section and `structured-data` describe eight views in six languages, with
three new sample cards and no manual screenshot links. Docs:
`console/docs/mcp-apps.md`, `console/docs/operator-runbook.md` section 57.1,
proof `console/docs/proof/r232-t30-mcp-apps3.md`, tests in
`console/tests/mcp-apps.test.ts`.

### Release trust: surface digest pin in the release manifest (R228 / T14)

The signed Server Card, well-known manifest and Trust Manifest now carry the
optional `surface` object with the published `toolDescriptionsDigest`,
`skillsDigest`, `toolCount` and `skillCount` from `console/surface-pin.json`
(R219). `console/agent-env-mcp-server/src/lib/surface-manifest.ts` compares
observed client `tools/list`, skills-cache and optional bridge digests with
the manifest surface entry: a match is silent, a different digest produces a
`digest_mismatch` warning and a missing entry produces a `digest_missing`
warning. The check is warn-only and never throws or blocks; old signatures
without `surface` still verify. `doctor` adds a `manifest digests` line and
`npm run security:scan` writes the comparison to
`console/docs/proof-security/dependency-scan.md` without changing the seven
R219 poisoning classes or the `high=0` gate. Updated
`console/docs/release-manifest.md`, `console/tests/server-card.test.ts` and
`console/tests/poisoning-scanner.test.ts` (matching digest, mismatching
digest warning, missing entry). No new MCP tools, version stays 0.1.72,
378 tools in 52 groups, 88 suites, 7 profiles; no signed-manifest
enforcement (T11 waits for D3).

### Continuous Improvement: experiment ledger, cycle and KPI report (R226)

Added the Continuous Improvement process that joins the existing learning
blocks: `continuous_improvement_cycle` ranks 1-3 deviations from outcomes,
traces, the optimization journal, feedback and R225 context records and
proposes hypotheses with the frozen R221 set SHA-256 and a control mode;
`continuous_improvement_experiment` records, measures and decides experiments
(record requires hypothesis, before value, frozen-set SHA-256 and control mode;
`adopted` needs a met hypothesis, `reverted` needs a rollback, and every
decision appends a `source: continuous_improvement` outcome line);
`continuous_improvement_report` returns KPI rows with current, previous,
change, change percent, trend and improving flags, and exports JSON/Markdown.
All three tools sit in the existing `optimization_journal` group; the store is
`$AGENT_ENV_HOME/improvement/experiments.json` with redaction and report files
under `improvement/reports/`. Admin-only console API:
`GET /api/continuous-improvement/report`,
`GET /api/continuous-improvement/experiments`,
`POST /api/continuous-improvement/cycle`. R225 context packs use category
`context` and secondary metrics (`tokens_pack`, `relevance_accuracy`,
`task_success`, `cost`); R225 landed separately on `main` as `a252fc9c`, and
R243 now connects it end to end (see the R243 entry above). Documentation in
`console/docs/continuous-improvement.md` with a link in runbook section 59;
demo in `console/scripts/continuous-improvement-demo.mts`; tests in
`console/tests/continuous-improvement.test.ts`. Tool count moves from 378 to
381 in 52 groups; all measured facts, schema-token and pin artifacts were
regenerated (`full` 381 tools / 190,017 schema tokens), version stays 0.1.72.

### Code Mode projections: `mcp.callProjected` and guidance tests (R229 / R32, T24 + T26)

`code_mode_exec` now exposes `mcp.callProjected(tool, args, fields)` inside the
Zero-I/O sandbox. It uses the same guarded call path as `mcp.call` and returns
only the selected fields of the tool's JSON data. Paths use dots for nested
objects and `[]` for arrays (`total`, `hits[].key`, `record.tags[]`); a missing
field is omitted instead of throwing. A tool error returns the normal
`{ ok: false, isError: true, data, text }` envelope, unknown or blocked tools
throw the same errors as `mcp.call`, and the projected result still passes
through the existing `code_mode_exec` inline limit and artifact path. This work
adds no MCP tool, profile, description or schema change; repository totals stay
as on the merged tree (R226 brought them to 381 tools in 52 groups, 88 suites,
7 profiles). The manual and start instructions keep the single-call
(`tool_dispatch`) versus chains/fan-out (`code_mode_exec`) guidance and add a
worked `callProjected` example; `console/docs/agent-ux.md` has a short Code Mode
projections section. `console/tests/agent-ux-gateway.test.ts` checks the manual
guidance and the helper: selected fields, nested objects, nested arrays, missing
fields, unknown tool, tool error, a large payload projected to a small result
and a projected result above `maxOutputChars` spilling to an artifact link.

### Site connect copy: all fourteen hosts and measured gateway cost (R222)

The site connect section showed only eight host cards, while `setup` and
`console/docs/hosts/` already covered fourteen hosts. Added cards and config
snippets for GitHub Copilot CLI, Goose, MCP Inspector, Claude Desktop, Zed and
Continue in all six languages, updated the host answer in the FAQ (now all
fourteen hosts, pointing to `console/docs/hosts/`) and root `README.md`, and
regenerated `src/i18n/structured-data.generated.ts`. Replaced
stale hardcoded copy: the English connect summary claimed eight hosts, three
tools and 1,153 tokens, and the gateway title hardcoded three tools in five
languages; both now use `MEASURED.manifest.gateway.tools` and
`MEASURED.manifest.gateway.tokens`. `setup` command notes now list all fourteen
hosts. `console/tests/site-start-data.test.ts` checks every host card and snippet
against its docs file, the FAQ host list in six languages, the measured gateway
title and the command notes. Full proof, gates and deferred items:
`console/docs/proof/r222-bug-hunt.md`.

### Release trust: RFC 8707 resource and audience checks (R228 / T13)

Audited every OAuth token path in `console/src/server/oauth.ts` against
RFC 8707. The authorization endpoint, authorization code exchange, refresh
rotation, client_credentials grant and ID-JAG exchange all bind tokens to this
server's `<base>/mcp` resource and expected audience. Refresh token exchange
now rejects an empty or non-string `resource` parameter with `invalid_target`
instead of ignoring it; valid tokens behave as before. Extended
`console/tests/oauth-discovery.test.ts` with negative cases for foreign
`resource`/`aud` on the authorization code exchange, refresh grant,
client_credentials grant, ID-JAG `resource` claim and request parameter, plus
an ID-JAG assertion presented as a bearer token. Documented the checks and
their limits (opaque tokens have no JWT `aud`; one `AGENT_ENV_HOME` serves one
resource) in `console/docs/operator-runbook.md` section 38. No new MCP tool,
version stays 0.1.72, 378 tools in 52 groups, 88 suites, 7 profiles.

### Release trust: CycloneDX SBOM and release artifact check (R228 / T12)

Added `agent-env-mcp-server/scripts/sbom.mjs`, a dependency-free CycloneDX 1.5
SBOM generator over the committed `package.json` and `package-lock.json` with
its own validator (`--validate`), and `scripts/require-release-artifacts.mjs`,
a presence-only check for `release-manifest.json` and
`release-manifest.json.sig`. `.github/workflows/release.yml` now packs the
tarball before publishing, records its SHA-256, generates and validates
`release/sbom.cdx.json`, signs a GitHub SBOM attestation with
`actions/attest-sbom@v2` bound to that tarball digest, publishes the exact
attested tarball, uploads the SBOM and manifest artifacts, and fails before
the registry step when the release manifest or its signature is missing or
empty. `distribution.yml` generates, attests and uploads the same SBOM for
its tarball artifacts. The check is presence-only and does not change
auto-update or `upgrade`; signed-manifest enforcement still waits for D3.
Updated `agent-env-mcp-server/docs/releasing.md`,
`console/docs/release-manifest.md` and `console/tests/release-manifest.test.ts`.
No new MCP tools, version stays 0.1.72, 378 tools in 52 groups, 88 suites,
7 profiles; no publish, tag or force push.

### Test isolation: dirty-tree diff, temp-dir races, timing budget and leaked fixture (R222)

`console/tests/mcp-apps.test.ts` now runs `mcp_apps_diff` against a small
git repository created in its own temporary directory instead of the checkout
README; before, a large uncommitted change to `console/README.md` pushed the
diff over the inline byte limit, so the runtime replaced the result with an
artifact link and the structured-result assertion failed. The test also checks
the fixture change and one-file stat directly. `console/tests/usage-learning.test.ts`
creates every temporary directory with `mkdtemp`, closes all stores before
cleanup and retries a transient `ENOTEMPTY`/`EBUSY` on removal; concurrent runs
before could share a `Date.now()` directory and fail with `ENOTEMPTY` or a
missing lock directory. `agent-env-mcp-server/scripts/doctor-config.test.mjs`
keeps the doctor's own timing line and render time under 3 s, while the outer
process budget is 8 s so a busy runner does not fail on Node startup alone;
the tests already use free ports. `console/tests/self-improvement.test.ts` uses
a temporary workspace for the structured-output block, so the suite no longer
leaves `console/p3/note.txt` in the checkout. Version stays 0.1.72, 378 tools
in 52 groups, 88 suites.


### Host matrix complete and twenty hosts (R227 / R28 T8-T10)

The host matrix in `console/docs/host-matrix.md` (checked 2026-12-18) now has
twenty hosts. Six new hosts join `SETUP_HOSTS`, `CONFIG_HOSTS`, `HOSTS`,
`hostMatrix` and the console host list: OpenClaw (2026.12.15, legacy
2025-11-25), OpenCode (2.5.1, auto), Google Antigravity (App 2.39.0 / CLI
1.5.29, `~/.gemini/config/mcp_config.json`), Grok Build (2.0.15, TOML),
Postman (12.40.2) and Microsoft 365 Copilot (2026-12-09, protocol era
unknown). Windsurf is renamed Devin Desktop (3.17.16) with the host id
`windsurf` kept and aliases `devin` and `devin-desktop`; `DEVEN_CONFIG` is
accepted beside `WINDSURF_CONFIG`. Versions refreshed: Claude Code 2.1.352,
Codex 0.178.0, Gemini CLI 0.74.1, Zed 1.33.0, Kiro CLI 3.10.3. All seven
`unknown` extension cells are closed as `no` with the reason and date in the
protocol note (Microsoft 365 Copilot keeps `unknown` as its protocol era).
Each host has a page in `console/docs/hosts/` with a `Host support (2026-12-18)`
section; `setup`, `config`, `doctor --host` and the console agent panel cover
all twenty. The website connect section lists the new hosts and Devin Desktop
in EN, PL, DE, ES, FR and UK. Counts in README and docs are updated from 14 to
20; version stays 0.1.72, 378 tools in 52 groups, 88 suites, 7 profiles.
Proof in `console/docs/proof/r227-hosts-2026-12.md`.
### New frozen blind set and first run (R221 / G7)

Added a new frozen blind set written with a new role-card method:
`console/scripts/agent-ux-r221-blind-queries.json` holds 72 search queries
(60 task queries, 6 consumer no-tool requests and 6 out-of-catalog requests;
12 per language in EN, PL, DE, ES, FR and UK; six user role profiles; easy,
medium and hard difficulty; single action, how-question, context command,
multi-sentence, chain-step and no-tool types; 9 typos or missing diacritics)
and 10 multi-step task-chain scenarios. SHA-256
`8574583a5c73380673f9db3ae9f5d12367da23ce4844c4c2c005eb5833d3be33` is in
`console/scripts/agent-ux-r221-blind-queries.json.sha256`; the set was
committed before the first run. `console/scripts/agent-ux-r221-blind.mts`
reuses the existing control harness for search and the real-server JSON-RPC
path for the task chains. First-run result (no tuning before it): top-1 0.583
(42/72), top-3 0.681 (49/72), MRR 0.635, no-tool 11/12, 30 misses, task
success 6/10 (0.600), 47/53 steps and verify checks. Four task failures are
assertion-shape mismatches in the frozen scenarios (tool calls returned ok);
the set was not edited after the first result. Report in
`console/docs/research/round23-g7-blind-set.md`, proof in
`console/docs/proof/r221-blind-set.md`. No existing set, threshold or ranking
rule changed; version stays 0.1.72, 378 tools in 52 groups, 88 suites,
7 profiles.
### Full product research and next-stage plan (R224)

Added `console/docs/research/round24-2026-12.md` in English: a full state
review of MCP-AIO at `55abb43e` (R218), strengths with proofs, gaps G1-G8 with
priority, decision, acceptance criteria and files, December 2026 research with
dated sources (spec 2026-07-28, next 2027-03-30; MCP Apps/Tasks/Events/Skills
statuses; registry ~96-98k servers and AI Catalog v1.8.30; zotero-mcp release
hijack with valid provenance; Kong, Cloudflare, ContextForge, Bifrost, Docker
Gateway, ToolHive, Obot; x402 v2 and MPP; Code Mode typed-output benchmarks),
a KPI baseline and target table, and a task plan T8-T31 for rounds 28-33 plus
backlog (hosts, enforced signed manifest and SBOM, npm/Registry/AI Catalog,
budget forecast and Prometheus metrics, Code Mode projection helper and
two-entry profile, real-model task-success KPI, x402 v2 shape, MCP Apps third
wave). Added the "Next stage plan - rounds 28+ (R224)" section to
`console/docs/roadmap-2026-12-next.md` and decisions D10-D12 beside D3-D9.
Proof in `console/docs/proof/r224-research-round24.md`. No code, test,
ranking, threshold, version, publication or site change; version stays 0.1.72,
378 tools in 52 groups, 88 suites, 7 profiles.


### Operator alerts, token/cost telemetry and budget forecast (R223, G4)

Added four optional Events types (`budget.warning`, `budget.exceeded`,
`slo.warning`, `slo.critical`) delivered through the existing signed webhook
path (disabled by default, SSRF and redaction unchanged) and the admin-only
read-only resource `agentenv://alerts` with `notifications/resources/updated`
for clients without Events. Budget alerts fire once per threshold per budget
window and survive restarts; SLO alert changes are aggregated into one event
per evaluation and stored in `slo-alert-state.json`. Alert data carries only a
short derived token label (`tok_<8 hex>`), numbers, stable SLO codes and the
forecast; never prompts, arguments, content, secrets or raw token ids.
Per-token budget snapshots, messages and alert events now carry a
`forecast` (current burn rate, projected tokens/USD, days to limit). With
`AGENT_ENV_OTEL=1`, spans add `mcp.profile`, `token.label` and usage/cost
attributes and metrics add `mcp.tokens.used`, `mcp.cost.usd` and the
`mcp.budget.state` gauge; the duration histogram stays first. Added admin-only
`GET /api/operator-alerts`, SLO evaluation on `/api/product/metrics`, the
`product_metrics` tool and a 5-minute background timer. Console UI is deferred
to avoid conflict with R220; read path is the API/resource. Runbook section 58
(English), tests in `token-budget.test.ts`, `events-extension.test.ts` and
`host-smoke.test.ts`, proof in `console/docs/proof/r223-operator-alerts.md`.
Version 0.1.72, 378 tools in 52 groups, 88 suites, 7 profiles unchanged.
### Code Mode measurement on a frozen chain/fan-out set (R218 / G2)

Added `console/scripts/code-mode-tasks.mts` (ten frozen chain, fan-out and
mixed tasks; SHA-256 in `console/scripts/code-mode-tasks.mts.sha256`) and
`console/scripts/code-mode-eval.mts` to measure `code_mode_exec` against the
gateway dispatch loop, `coding` and `full`. All tokens come from the server
trace with `gpt-tokenizer r50k_base@4.1.2`. Aggregate average tokens per task:
gateway-dispatch 40,809 (10/10 passed, 13.5 model calls), gateway-code 3,319
(9/10, 1 model call, 91.9% less), subset-code 2,212 (9/10, 1 call, 94.6%
less), coding 148,702 (10/10), full 1,324,541 (10/10). The two-entry
`tool_search` + `code_mode_exec` schema measured 1,426 tokens in the result
envelope (1,102 as `{tools}` only), above the R213 811 estimate and below the
measured gateway schema of 2,533 tokens. The one Code Mode failure is a frozen
script bug on `mixed-memory-report` (lexicographic key sort gave `total=20`
instead of `15`); the set was not edited after the first run. Added a short
guidance sentence to `console/agent-env-mcp-server/src/manual.ts` (use
`tool_dispatch` for one call; use `code_mode_exec` for chains and fan-out and
return only selected fields); tool descriptions, profiles, sandbox, limits,
ranking and version are unchanged. Report in
`console/docs/research/round23-g2-code-mode-measurement.md`; proof in
`console/docs/proof/r218-code-mode-measure.md` and
`console/docs/proof/r218-code-mode-measure.json`. Version stays 0.1.72,
378 tools in 52 groups, 88 suites.
### Tool and skill description poisoning scanner and surface pin (R219, G3 part 1)

Added a general, warn-only scanner for tool descriptions, skill texts and
bridge-pinned descriptions in `console/agent-env-mcp-server/src/lib/poisoning-scanner.ts`.
It looks for behaviour classes, never for banned tool names: instruction
override, hidden/zero-width text, cross-tool and cross-server references,
exfiltration targets, literal URL fetches, secret requests and conflicting
approval notes. Result on the repository corpus: 378 tool descriptions and 6
skill texts (playbooks) with 0 blocking findings and 0 warnings; benign corpus
20 samples with 0 false positives; malicious corpus 9 samples all detected.
Added `console/agent-env-mcp-server/src/lib/surface-scan.ts` and
`surface-pin.ts`, the `npm run surface:pin` script that writes
`console/surface-pin.json` (`toolDescriptionsDigest`, `skillsDigest`) for the
R211 release manifest, and `surfaceScan` integration in `audit_bundle` (optional
signed `poisoning` summary), `doctor` (`poisoning tools`, `poisoning skills`,
`poisoning bridge`, `bridge pin`, `surface pin`) and `security:scan` (new
report section with class and reason rows). The MCP bridge now stores
`descriptionDigest` and `pinnedDescriptionDigest` and warns when they differ;
no schema pin enforcement changed. Added `console/tests/poisoning-scanner.test.ts`
and documentation in `console/docs/poisoning-scanner.md`, linked from
`operator-runbook.md`, `doctor.md` and `release-manifest.md`. No new MCP tool,
no version or facts change (0.1.72, 378 tools in 52 groups, 88 suites, 7
profiles), no signature enforcement (waits for D3). Proof in
`console/docs/proof/r219-poisoning-scanner.md`.

### MCP Apps second wave: per-token cost and budget, OOB approvals (R220, Z5 / G6)

Added two focused MCP Apps resources over the existing read-only tools, so the
server has five `ui://` views without a new MCP tool: `ui://mcp-aio/token-budget`
on `mcp_apps_budget` (day/week/month periods, `limitTokens`, `limitUsd`,
`warningPct`, usage, remaining amounts, state and a linear forecast) and
`ui://mcp-aio/oob-approvals` on `mcp_apps_status` (pending OOB approvals with
Approve and Reject, safe fields only). The existing tool-to-resource
`_meta.ui.resourceUri` mapping is unchanged; the server-status and budget views
also include the new sections. Token budget and OOB approval data are returned
only to an admin caller (non-admin gets a restricted empty payload); OOB
decisions use optional `approvalId` and `decision` inputs on `mcp_apps_status`
(`approved`/`rejected`, admin-only, writable server, OOB enabled, through
`OobApprovalStore.decide`, no arguments or secrets in output, `FORBIDDEN` and
`CONSENT_ALREADY_DECIDED` on invalid cases). `forecastTokenBudget()` in
`token-period-budget.ts` adds `forecast` (`basis: "linear_window"`, `elapsedPct`,
`projectedTokens`, `projectedUsd`, `projectedTokensPct`, `projectedUsdPct`,
`projectedPct`, `willExceed`, `willExceedBy`, `state`) to each row of
`/api/token-budgets`, `/api/costs` and the budget view. The console adds an
admin-only preview at `?view=mcp-apps` (two read-only iframes using the exact
view generators, per-token budget table with forecast, pending OOB table with
the existing decide route, list of five resources) with new i18n keys in six
languages (`nav.mcp-apps`, `navShort.mcp-apps`, `mcpApps.*`; catalog 7,817 keys,
0 gaps) and unchanged 8 themes. The product site has a short MCP Apps section
with the two new views in six languages, updated sample data and JSON-LD/link
checks intact. Documentation: `console/docs/mcp-apps.md` and section 57 of
`console/docs/operator-runbook.md`. No new MCP tools, version stays 0.1.72, 378
tools in 52 groups, 88 suites, 7 profiles; no dependency, ranking, ID/name rule
or gate threshold changes; no `npm publish`, tag or force push. Proof in
`console/docs/proof/r220-mcp-apps.md` and `console/docs/proof/r220/`.

### Production site deploy and live verification (R214)

Built the product site from `main` (`deb8a167`, includes R209, R210 and R211)
with `bun install --frozen-lockfile` and `bun run build` (exit 0, within
budget) and deployed it to the production Sites environment of MCP-AIO:
deploy operation `a76b2147-151f-42ec-82ed-4df781999e50`, state `succeeded`,
`published: true`, `deployed_at` `2026-12-18T19:16:21.290Z` (previous deploy
`2026-12-18T14:26:13.809Z`). New entry script index-DFitUidd.js
(previous index-oA50mE9_.js). Live checks against
`https://mcp-aio.freebuff.site`: `/` and the new asset HTTP 200, `/api/health`
HTTP 200 `{"ok":true}`, six languages HTTP 200; Playwright + axe-core on 6
languages × 1024/1440/391 px (18 loads, one transient 502 on the first 1024 uk
load rechecked clean): overflow 0, axe violations 0, console errors 0, no
Polish-only text in `en/de/es/fr/uk`, valid JSON-LD per language with matching
`inLanguage` and version 0.1.72, language switching works across all six, and
the Hermes Agent start card links to `console/docs/hosts/hermes.md` in all six
languages. Gates: console lint, build, i18n gate and security scan (high=0),
root check:facts and `verify:docs` exit 0. Proof in
`console/docs/proof/r214-site-deploy.md`. Version stays 0.1.72, 378 tools in 52
groups, 88 suites.

### Startup and memory gate diagnostics (R215, D2 variant C)

Instrumented the `Server startup and memory gate` without changing the fixed
thresholds (675 ms / 218 MB / 270 MB), without weakening the gate and without
a retry. In `--startup-gate` mode `console/scripts/bench-server.mts` now takes
5 fresh processes (default, `--runs` can still override it), prints a readable
`STARTUP_GATE_NODE` line with the Node version and `STARTUP_GATE_STATS` lines
with min, median, max, sample standard deviation and all values for cold start,
RSS after start, RSS after first tool call and RSS after a forced GC
(`STARTUP_GATE_RSS_AFTER_GC`, with median heapUsed/external). The GC runs only
in the gate through `--expose-gc` and `console/scripts/startup-gate-gc-preload.cjs`
on `SIGUSR2`; production start flags stay the same. RSS after 100 calls is
still one sample as in the gate method. The workflow appends the diagnostics
and the job Node version to the job summary and adds an optional
`workflow_dispatch` input `node_version` (default 22). Local measurement on
Node 22.24.0 and 24.22.1, spread and D2 recommendation (B: Node 22 +
recalibration after a separate decision) are in
`console/docs/proof/r215-memory-gate-instrument.md`, with a short note in
`console/docs/operator-runbook.md`. Version stays 0.1.72, 378 tools in 52
groups, 88 suites, 7 profiles.
### Round 23 research with next-stage plan (R213)

Added `console/docs/research/round23-2026-12.md` in English. It reviews the
state after R209, R210 and R211, records measured schema and five-task cost
baselines, and gives December 2026 research with dated sources on Code Mode
and token saving, MCP Apps and the 2026 specification (current revision
2026-07-28, next target 2027-03-30), distribution (npm, registry, AI Catalog,
OCI/MCPB, signed manifest), security and trust (Zotero release hijack, MIOU
trojanized servers, tool poisoning, SDK and server CVEs), operator cost
observability, 2026 hosts and evaluation realism. It lists seven gaps G1–G7
for rounds 27+ with priority, cost, risk, acceptance criteria and decision
dependencies, a proposed plan (Path A distribution-first if D3/D4 are yes;
Path B proof-first without new decisions), eight KPIs with current baselines,
what will not be done, and the decisions needed from Lukasz. No code, test,
ranking, threshold, version or publication changed; report only. Version
stays 0.1.72, 378 tools in 52 groups, 88 suites.

### Documentation and README truth review (R216)

Checked the live documentation and READMEs against the current repository: console version 0.1.72, 378 tools in 52 groups, 88 suites, 7 profiles, 14 hosts in `SETUP_HOSTS` and the host pages, and the npm state (`npm view agent-env-mcp-server version` and the registry answer `E404`, so every "not on npm yet" note is current). Fixed the stale facts found: `console/README.md` now gives the current measured schema tokens (2,443 for gateway, 186,101 for full, about 467 tokens for a typical search answer) and points to the frozen 48-query evaluation table; the language paragraph describes all six languages (`pl`, `en`, `de`, `es`, `uk`, `fr`), the six locale files, the Intl tags and the i18n suite in `self-improvement.test.ts`; the stdio sample uses `AGENT_ENV_WORKSPACE_DIR` (not `AGENT_ENV_WORKSPACE`); the overview heading and directory comment say 50 console views and 52 tool groups; the six playbook titles match `playbooks.ts` (First run, Fix a failing test, Research with RAG, Deploy, Triage PR/issue, Security / OWASP audit). `console/docs/doctor.md` now names the server `mcp-aio` (not `agent-env`), shows `mcp-aio` in the example snippet and lists all fourteen hosts in the `config <host>` unknown-host message. `console/docs/hosts/inspector.md` has the English heading "OAuth and DPoP". `agent-env-mcp-server/README.md` lists `zed` and `continue` in the `--print-host-config` host list (all 14 hosts plus `json` and `all`). `console/docs/operator-runbook.md` uses 378 tools in the `tools/list` comment, no longer quotes the old `ALL 60 … PASSED` output, and links the R209 host matrix (`console/docs/host-matrix.md`, `console/docs/hosts/README.md`) from section 2 and the R211 release manifest design (`console/docs/release-manifest.md`) from section 48; section 55 for the R210 per-token budgets stays linked to its proof. Root `README.md` fixes one literal ("all 88 tools"). Link and anchor check over the READMEs, `console/docs`, `console/docs/hosts`, `agent-env-mcp-server/docs` and `docs`: 330 relative links/anchors, 0 broken; 39 GitHub URLs, all targets and anchors exist. Docs only: no code, tests, thresholds, version or numbers changed; version stays 0.1.72, 378 tools in 52 groups, 88 suites, 7 profiles. Proof in `console/docs/proof/r216-docs-truth.md`.

### Agent panel: one admin view per token and host (R212, G4 / Z4 round 26)

Added the admin-only `AgentPanelView` (`?view=agent-panel`, navigation key
`nav.agent-panel`, icon `Bot`) with a token selector and host selector. The
view shows identity (label, role, scopes, MCP profile, allowed groups, default
session, created, expires, last activity, uses), per-token usage and period
budget from R199 and R210, pending out-of-band approvals with Approve/Reject
actions, active tasks, active MCP streams for the selected token, Events
subscriptions and recent deliveries, recent errors with a derived error code,
and copyable host configuration for all 14 hosts from `console/docs/hosts/`.
The host templates are OAuth-first and contain no token value; only an endpoint
with `?profile=<profile>` and technical file paths. The view can create an agent
or admin token (raw token shown once in a one-time banner with Copy and
Dismiss) and revoke the selected token with inline confirmation. All data comes
from existing routes (`/api/access`, `/api/token-budgets`, `/api/costs`,
`/api/consents/oob?all=1`, `/api/tasks?jobFilter=active`, `/api/mcp/sessions`,
`/api/events/subscriptions`, `/api/events/deliveries`, `/api/traces`,
`POST/DELETE /api/tokens`); no new MCP tools, no server route changes and no
dependency changes. Non-admin sessions see only an Admin only notice and the
view does not call admin routes; the existing routes still return 403 for a
token without `admin`. New helper library `console/src/lib/agent-panel.ts`
contains defensive parsers (no raw tokens, secrets, digests or request payloads
in the view model). Texts use 122 new i18n keys in all six languages
(`en`, `pl`, `de`, `es`, `fr`, `uk`, 7,795 keys total, 0 gaps); the 8 themes
(including Retro terminal) are unchanged. Browser proof: 6 languages x 3
widths (1024, 1440, 391 px) x 8 themes = 144 checks, axe-core WCAG 2.0/2.1
A + AA 0 violations, horizontal overflow 0 px, plus 16 screenshots in
`console/docs/proof/r212/` and the proof in
`console/docs/proof/r212-agent-panel.md`. Version stays 0.1.72, 378 tools in
52 groups, 88 suites, 7 profiles.

### Signed release manifest design and fixture test (R211, Z7 part without D3)

Designed `release-manifest.json` for release `v<version>`: schema 1 with
`schemaVersion`, `product`, `version`, `tag`, `commit`, `createdAt`,
`algorithm` (`Ed25519`), `hashAlgorithm` (`SHA-256`), `keyId`
(`ed25519:` + first 24 hex of SHA-256 SPKI DER), `treeDigest` and sorted
`files[]` with relative `path`, `sha256` and `size`. The manifest is stored
as canonical JSON (same `canonicalJson` as the audit bundle: sorted keys, no
whitespace, UTF-8, no trailing newline); the detached Ed25519 signature in
`release-manifest.json.sig` (base64url) covers the exact manifest bytes.
Public keys live in `release-public-keys.json` shipped inside the package (no
key from the fetched tarball), with `active`/`previous`/`retired` rotation;
the private key stays only in CI secrets. Verification codes cover parse,
canonical bytes, tree digest, unknown key, bad signature, wrong version,
missing file, size and SHA-256 mismatch, and unlisted files. Design in
`console/docs/release-manifest.md`, linked from
`console/docs/auto-update.md` and `console/docs/upgrade.md`. The dummy test
`console/tests/release-manifest.test.ts` generates an Ed25519 key pair, signs
a manifest, verifies the good one and rejects a tampered file, wrong version,
missing file, bad signature, unknown key, unlisted file, non-canonical bytes
and size mismatch; it reuses `canonicalJson` and `node:crypto`, adds no
package and does not touch auto-update or `upgrade`. Enforcement before build
and before switching `current`, the explicit test-only env switch and the CI
signing key are described as the plan after decision D3 only. Proof in
`console/docs/proof/r211-release-manifest-design.md`. Version stays 0.1.72,
378 tools in 52 groups, 88 suites.

### Host matrix without `unknown` for eight hosts (R209, Z1 round 23)

The eight rows in `host-matrix.ts` that had `unknown` now have versions, the
six extension columns, a default protocol era and known bugs from December
2026 releases, the MCP extension client matrix, host docs and the
mcpclients.dev audit. Claude Desktop (18.35363.2): Apps yes, CC no, EMA yes,
Skills partial, Tasks yes, Events no, era auto. Goose (1.62.0): Apps partial
(Desktop only), CC/EMA/Skills/Tasks/Events no, era auto. Hermes Agent (1.0.0):
Events partial (webhook), rest no, era auto. Windsurf (3.16.16): all six no
except CC unknown, era auto. Gemini CLI (0.74.0/0.74.1): Apps and Skills no,
CC/EMA/Tasks/Events unknown, era legacy. Copilot CLI (min 1.0.124, verified
1.0.128): CC yes, Skills and Tasks partial (experimental mode), Apps/EMA/Events
no, era modern. Zed (1.31.0): all no except CC unknown, era legacy. Continue
(2.0.0): Apps partial (IDE renders MCP App UI without declaring the `ui`
extension), rest no except CC unknown, era legacy. Every unknown cell has its
reason in the protocol note; no version or capability is guessed. Recommendations
now state the audit basis for hosts outside the official matrix, print the
unknown cells, list unsupported features for every host (not only listed ones)
and add host-specific advice (Claude Desktop connectors vs Code tab, Goose
Desktop vs CLI, Hermes `events: true` and `protocol: stateless`, Gemini CLI
legacy handshake, Copilot CLI `--experimental`, Windsurf manual refresh, Zed
legacy era, Continue unmaintained). Proof in
`console/docs/proof/r209-host-matrix.md`. Version stays 0.1.72, 378 tools in 52
groups, 88 suites.
### Per-token period budgets and durable counters (R210, G2 / F1 + F5)

Added optional per-token budgets in `tokens.json` (`budget` on a token record,
never exposed by the ordinary token listing): token and/or USD limits per UTC
day, ISO week or calendar month, a warning threshold, and `report` (default,
zero-config) or `enforce` mode. A locked durable counter in
`token-budget-state.json` (`AGENT_ENV_TOKEN_BUDGET_STATE_FILE`) survives a
restart. The `tools/call` middleware checks the budget before the rate limiter,
read-only, authorization and paid preflight: `enforce` refuses with
`TOKEN_BUDGET_EXCEEDED`, HTTP 429 and `Retry-After`, records a trace event with
a `tokenRef` (never the raw token), and every call of a budgeted token carries
`_meta.tokenBudget` (`scope: "token"`, period, state, usage, limits, remaining
amount, reset and retry values). USD is priced from optional per-budget rates or
the shipped model pricing catalog. Operator sessions stay unlimited; tokens
without a budget get no counter or metadata. Only `admin` can read or configure
budgets: `GET /api/token-budgets`, `PUT/DELETE /api/token-budgets/:tokenId` and
`PUT/DELETE /api/tokens/:id/budget`; `GET /api/costs` adds `tokenBudgets` only
for an admin caller, and the costs view shows budget, usage and remaining amount
per token in a new admin-only section. Texts are in all six locales, with the
new keys in `en/pl/de/es/fr/uk`. Tests in `console/tests/token-budget.test.ts`
cover two tokens, `/mcp` and pre-call enforcement, warning threshold, report
mode, USD limit, counter survival across restart, admin/non-admin isolation and
operator no-limit. Docs in `console/docs/operator-runbook.md` (section 55);
proof in `console/docs/proof/r210-token-budgets.md`. Version stays 0.1.72,
378 tools in 52 groups, 88 suites, no new MCP tool or dependency.

### Language audit: no Polish product text in the other five languages (R208)

Audited the console UI, server-seeded product/demo data and API payloads for
hardcoded Polish text. Added server-side product localisation keyed by product
id/slug in `product-i18n.ts`, called from `seed-lang.ts`; role packs, playbooks,
descriptions and checklists now have translations for `en`, `pl`, `de`, `es`,
`fr` and `uk`, with English fallback when a translation is missing. Translated
server seed/demo/product strings to English and localised legacy Polish product
values for non-Polish languages; agent-owned data (blackboard, consensus, memory,
logs, eval benchmark queries) is not translated. Fixed hardcoded Polish strings in
8 console React files and added/restored 34 i18n keys in all six catalogs (7,652
keys, 0 gaps). Extended `runI18nSuite` in `self-improvement.test.ts` to scan the
non-Polish catalogs for Polish-only letters and guard words and to test
`localizeSeed` on legacy Polish product data; refreshed the agent UX tool
snapshot and two old test assertions. Proof browser run: 6 languages × 8 views
(Coordination hub bundles plus 7 other views) × 1024/391 px — 0 axe violations,
0 horizontal overflow, 0 missing keys, 0 console errors, no Polish text in
`en/de/es/fr/uk`; 60 screenshots in `console/docs/proof/r208/`. Audit in
`console/docs/proof/r208-language-audit.md`. Version stays 0.1.72, 378 tools in
52 groups, 88 suites, no new dependency and no gate threshold change.

### Research and next-stage roadmap after round 22 (R207)

New `console/docs/roadmap-2026-12-next.md` (R207) records the fresh research
from 2026-12-18 (MCP 2026-07-28 and extensions, December host releases, MCP
gateways, 2026 security data) and the product state after R202–R206, which
closed all round 22 gaps L1–L7 (L4 in R205). It lists seven gaps and
opportunities (P1–P3) with proof, cost, risk, acceptance criteria and decision
dependencies: G1 host matrix has `unknown` for 8 of 14 hosts, G2 per-token
budgets and persistent limits (F1 + F5, building on R199), G3 npm and MCP
Registry distribution, G4 console agent panel, G5 Events for OOB approvals and
task statuses (F3), G6 MCP Apps views and File Uploads/Downloads (F4), G7 signed
release manifest and auto-update integrity. The plan covers rounds 23–27 in
three milestones with one-chat briefs (Z1–Z7), a backlog (F4, Code Mode
measurement, payments, dynamic prompts), a decision table (D1–D7) and a "what
we do not do" section. Tasks without a decision (Z1, Z4, Z5, safe part of Z2)
start first. Docs only: no code, tests, site,
thresholds or publication changed; version stays 0.1.72, 378 tools in 52
groups, 88 suites, 7 profiles.

### Global analytics routes require `admin` (R202, L1 round 22)

`GET /api/pattern-analyzer`, `GET /api/roi/business-case`,
`GET /api/product/metrics`, `GET /api/skill-matrix` and
`GET /api/usage-learning` now run the R198 `requireAdminScope` middleware after
`requireScope('traces:read')`. A token with only `traces:read` (including a token
with the admin role but no `admin` scope) gets 403 `AUTH_SCOPE_REQUIRED` with
`requiredScopes: ['admin']`, a clear hint and no operator/session data; the
admin token and operator session keep the unchanged reports. The safe R198
route-level variant was chosen instead of an `access` filter because several
sources of these aggregates (usage learning, outcomes, receipts, approvals,
team skill matrix, macros) have no per-token owner field, so filtering only
traces/runs would still expose global operator aggregates. `requireScope`
globally and public routes are unchanged; the MCP tools are unchanged. The
R202 sequence in `console/tests/large-results.test.ts` seeds distinct tool
sequences for tokens A and B, checks 403 and no session leak for A/B and a
role-admin token without `admin`, and checks 200 for the admin token and
operator session, including the admin pattern report with both sessions, the
ROI report with both runs, product metrics, the skill matrix and usage
learning. `console/tests/usage-learning.test.ts` reads the API with the
operator session. L1 is marked closed in
`console/docs/research/round22-2026-12.md`; docs `operator-runbook.md` and
`usage-learning.md` name the admin requirement. Proof in
`console/docs/proof/r202-aggregate-routes.md`. Version stays 0.1.72, 378 tools
in 52 groups, 88 suites, no new dependency.

### Operator config and state routes require `admin` (R203, L2 round 22)

`GET /api/policies`, `GET /api/mcp-bridge/servers`, `GET /api/automations`,
`GET /api/browser/sessions`, `GET /api/inference/providers`, `GET /api/mcp/guards`,
`GET /api/state-sync/status` and `GET /api/mcp/fleet-overview` now run the R198
`requireAdminScope` middleware after `requireScope('traces:read')` in
`console/server.ts`. A token with only `traces:read` (also a role-admin token
without the `admin` scope) gets 403 `AUTH_SCOPE_REQUIRED` with
`requiredScopes: ['admin']` and an admin hint; an admin token and the operator
session keep access. The console UI logs in as an operator session (`admin`),
so its views keep working; `/api/inference/providers` uses the `admin` variant
(not a field-stripped variant), while `GET /api/inference/providers/:id/models`
stays on `traces:read` for the R192 model picker. `/api/mcp/fleet-overview/*`
subroutes and all mutations keep their existing scopes. Test in
`console/tests/large-results.test.ts` (403 for tokens A/B and a role-admin
token without `admin`, 200 for the admin token and operator session). L2 is
marked closed in `console/docs/research/round22-2026-12.md`; proof in
`console/docs/proof/r203-operator-config-routes.md`. Version stays 0.1.72,
378 tools in 52 groups, 88 suites, no new dependency.
### Bounded reads for the remaining journals, workspace files and skill downloads (R204, L3 round 22)

Every remaining whole-file read named by L3 round 22 now has an explicit limit
or streams. Journal reads use `readTextFileCapped`: `budgets.jsonl`
(`AGENT_ENV_BUDGET_JOURNAL_MAX_BYTES`, 16 MiB), `consents.jsonl`
(`AGENT_ENV_CONSENT_JOURNAL_MAX_BYTES`, 16 MiB), `prices.json`
(`AGENT_ENV_PRICE_CATALOG_MAX_BYTES`, 1 MiB), `routes.jsonl`
(`AGENT_ENV_ROUTE_JOURNAL_MAX_BYTES`, 16 MiB), `receipts.jsonl`
(`AGENT_ENV_RECEIPT_JOURNAL_MAX_BYTES`, 32 MiB), `outcomes.jsonl`
(`AGENT_ENV_OUTCOME_JOURNAL_MAX_BYTES`, 16 MiB) and `grounded.jsonl`
(`AGENT_ENV_GROUNDED_JOURNAL_MAX_BYTES`, 16 MiB); `usage-learning.json` uses
its write cap and the caller file `AGENT_ENV_USAGE_LEARNING_CALLER_MAX_BYTES`
(8 MiB default), and `init()` rejects an oversized file instead of starting
empty. A journal over the limit throws `FileTooLargeError` with the env hint,
not an empty list. `rag.indexWorkspace` checks `st.size` for a single file
(the same 256,000-byte limit as a directory entry) and rechecks the read
buffer; `agent-efficiency-hub` caps workspace source reads at 1 MiB
(`AGENT_ENV_EFFICIENCY_HUB_FILE_MAX_BYTES`); sandbox `readFileInSandbox` caps
reads at 2 MiB (`AGENT_ENV_SANDBOX_FILE_MAX_BYTES`) with a clear error while
`listFiles` hashes from a stream for any size; `sources/import.ts` reads a
downloaded skill body with a `Content-Length` check and stream counter up to
`AGENT_ENV_SKILL_IMPORT_MAX_BYTES` (256 KiB) and rejects a larger skill without
saving it. Tests cover sparse files over each limit (`state.test.ts`,
`efficiency-integrity.test.ts`), a single oversized file in RAG
(`rag-index-integrity.test.ts`) and both body limits in
`skill-routing.test.ts`. Docs: `console/docs/state.md`,
`console/docs/large-results.md`, status L3 in `round22-2026-12.md`; proof in
`console/docs/proof/r204-bounded-reads.md`. No new tool, version stays 0.1.72,
378 tools in 52 groups, 88 suites.

### Safe error logs, host-matrix parity test, shared skill recommender (R206, L5–L7 round 22)

- **L5 error log redaction:** new `console/agent-env-mcp-server/src/lib/safe-log.ts` (`formatSafeError`, `logSafeError`) logs the error class and code, and includes the message only when asked after `redactText` with `extraSecrets`. Used in `skills-extension.ts` (playbook, gate and promoted-skill skips plus `onWarning`), `console/server.ts` (resource event error, MCP handler error with `stores.secrets.rawValues()`, auto-update boot-mark failure, unhandled rejection, startup failure), `json-store.ts` quarantine names and `otel.ts` OTLP export failure (endpoint without query or userinfo, class and code only). `describeError(error, extraSecrets)` accepts secret-store values; `attachSkillsExtension`/`createSkillsSource` accept `secrets`. Test in `console/tests/skills-extension.test.ts`: a failure with an `aenv_` token and a stored secret does not reach captured stderr.
- **L6 host matrix:** `console/tests/host-smoke.test.ts` compares both `host-matrix.ts` copies byte for byte; `console/docs/host-matrix.md` states the scope (14 hosts; PR #3664 frameworks/SDKs are out of scope) and the 2026-12-18 check date. `hosts/` docs untouched.
- **L7 console import:** `recommendSkill` and the vector helpers moved to the pure `console/src/lib/skill-recommend.ts` (no Node imports). `console/agent-env-mcp-server/src/lib/skill-vectors.ts` re-exports it (`approvedVersion` stays on the server) and `DojoRunsView.tsx` imports the light module. Parity and no-server-import checks in `console/tests/skill-routing.test.ts`; Vite build and JS budget unchanged. Proof: `console/docs/proof/r206-l5-l6-l7.md`. Version stays 0.1.72, 378 tools in 52 groups, 88 suites.

### Locked, bounded append-only journals (R205, L4 round 22)

New shared helper `appendJsonlLine`
(`console/agent-env-mcp-server/src/lib/append-log.ts`) writes one JSONL line
under `withLock` (one lock name per journal, in the journal directory) and
keeps each journal at or below a configurable byte limit
(`AGENT_ENV_*_MAX_BYTES`): while the line fits it is one plain append; when it
would pass the limit the oldest lines are dropped and the newest lines plus the
new line replace the file atomically. A single line over the limit fails with
`FileTooLargeError` and nothing is written. Applied to `BudgetStore.appendEvent`
(`AGENT_ENV_BUDGET_JOURNAL_MAX_BYTES`, 16 MiB), `ConsentStore.grant`/`revoke`
(`AGENT_ENV_CONSENT_JOURNAL_MAX_BYTES`, 16 MiB), `RouteStore.append` and
`ReceiptStore.append` (`AGENT_ENV_ROUTE_JOURNAL_MAX_BYTES` 16 MiB,
`AGENT_ENV_RECEIPT_JOURNAL_MAX_BYTES` 32 MiB), `OutcomeStore`
(`AGENT_ENV_OUTCOME_JOURNAL_MAX_BYTES`, 16 MiB) and `GroundedReflectionStore.save`
(`AGENT_ENV_GROUNDED_JOURNAL_MAX_BYTES`, 16 MiB). Writes share the R204 env vars and defaults, so read and write limits are
one variable per journal; reads keep `readTextFileCapped` and a file over the
limit still returns the clear error until the next append prunes it. Line format, paths and
compatibility with existing files are unchanged. Tests in
`console/tests/state.test.ts` (plus `console/tests/fixtures/consent-append-child.ts`)
cover two processes granting consents into one file (30 lines, no loss),
concurrent budget appends, pruning under the limit and sparse oversized files
(controlled read error, pruned on next append) for every journal. Existing
budgets, consents, routing, outcomes and reflection tests pass. Docs:
`console/docs/state.md` and `console/docs/large-results.md`. Version stays
0.1.72, 378 tools in 52 groups, 88 suites; no new dependency, no new MCP tool.
Proof in `console/docs/proof/r205-append-logs.md`.

### Research: round 22 gap review after R191–R200 (R201)

Added `console/docs/research/round22-2026-12.md`: a full-product review after
R191–R200 (starting point `fc52f26a`; R197/R198/R200 and R199, which landed
during the review, are included). It records 7 new gaps (0 × P1, 4 × P2, 3 × P3): global analytics
routes still reading all tokens' traces/runs on `traces:read`; operator config
routes still on `traces:read` after R198; remaining whole-file reads outside
R195; append-only journals without lock/limit; unredacted error messages in
logs; R197 host-matrix duplication without a drift test; and `DojoRunsView`
importing a server module into the console bundle. It reviews the Codex
`c63f958c` area (external skills, webhook deliveries, SSE reconnect, dashboard
retry), live MCP 2026-07-28 and client-matrix status (PR #3664), updated
product proposals (F1–F5) and open decisions from rounds 17–21. Docs only: no
code, tests, thresholds or version change; 378 tools in 52 groups, 88 suites.

### Operator metadata routes require `admin`; `/api/overview` hides operator data (R198, L3 round 21)

`GET /api/mcp/elevations`, `GET /api/mcp/resilience`, `GET /api/mcp/profiles`,
`GET /api/mcp/sessions` and `GET /api/consents/oob` now run a new
`requireAdminScope` middleware after `requireScope('traces:read')` in
`console/server.ts`. It checks `hasScope(caller, 'admin')`; a token with only
`traces:read` (even with the admin role) gets 403 `AUTH_SCOPE_REQUIRED` with
`requiredScopes: ['admin']`, an admin-specific hint and `next_step`, while the
admin token and the operator session keep access. `POST
/api/consents/oob/:id/decide` still uses `requireScope('admin')`; the global
`requireScope` helper and public routes (`/api/toolchain`, `/api/tools/catalog`)
are unchanged. `/api/overview` stays readable with `traces:read`, but for a
non-operator caller it now returns zero counts for `secrets`, `tokens`,
`sources`, `evalSuites` and `handovers` for a caller without the `admin`
scope (including a role-admin token with only `traces:read`), hides `evalPassRate`,
`activeInferenceProvider`, `aiConfigured`, `geminiConfigured` and
`endpoints.stdioSnippet`, and filters `pendingApprovals`, `recentReflections`,
`recentRuns`, `openTasks` and task counts to the caller's own session ids
(on top of the R194 filters); an admin sees the unchanged overview. The R198
section in `console/tests/large-results.test.ts` checks 403 for tokens A/B on
the four routes plus `/api/mcp/resilience` and OOB `?all=1&status=`, 200 for
the admin token and operator session, the sanitized non-admin overview and the
full admin overview. L3 is marked closed in the safe variant in
`console/docs/research/round21-2026-12.md`; the final permissions model
decision remains with Lukasz. Proof in
`console/docs/proof/r198-operator-routes.md`. Version stays 0.1.72, 378 tools in
52 groups, 88 suites, no new dependency.
### Per-token cost report on the trace/run owner field (R199, first step of F1 round 21)

`TraceStore.tokenSavingsReport` now returns `byToken` (per-token `key`, `tokenId`,
`unattributed`, `calls`, `tokens`, `resultTokens`, `sessions`, `sharePct`) and
`byTokenScope` (`all` for an operator/admin view, `own` for a token view), and
accepts an optional `tokenId` filter (a token id or `unattributed`). Legacy
events without `tokenId` stay in the `unattributed` bucket, which is operator
only. `token_savings_report` passes the caller's owner access (same rule as the
R194 REST routes) and exposes the `tokenId` filter; an ordinary token sees only
its own usage, an admin sees every token plus `unattributed`. `GET /api/costs`
passes `?tokenId=` in the admin view only, adds the token `label` from the
token store when available, and keeps the non-admin token on its own totals.
The console costs view (`console/src/views/CostsView.tsx`) shows the per-token
breakdown table for admin with label or shortened id, calls, tokens, result
tokens, sessions and share, and a clear empty state; the non-admin view is
unchanged. New texts exist in all six locales (`i18n:gate` exit 0). No new MCP
tool, no hard per-token budgets; version stays 0.1.72, 378 tools in 52 groups,
88 suites. Tests in `console/tests/large-results.test.ts` cover two tokens,
admin `byToken` with both plus `unattributed`, each token seeing only its own
row, the admin `tokenId`/`unattributed` filters, the ordinary token's foreign
filter being ignored, and the MCP tool access. The optional `tokenId` parameter
refreshes the tool snapshot (`console/docs/proof-agent-ux/tools-snapshot.json`)
for the `ops` and `full` profiles only; tool counts stay 223 and 378 and profile
membership is unchanged. Proof in `console/docs/proof/r199-cost-attribution.md`.

### Trace/run owner and per-token filtering on `traces:read` routes (R194, L2 round 21)

`TraceEvent` and `AgentRunRecord` now carry an optional `tokenId?: string | null`.
Tool calls record it from the call identity (`options.mrtr?.tokenId ?? null`;
operator/stdio is `null`), workflow and Dojo runs pass the caller token through
`RunStore.create`, and old records without the field are treated as `null`.
`TraceStore.read/analyze/summary/tokenSavingsReport` (plus the session usage
used by `/api/costs`) and `RunStore.list/get` accept `access: { ownerId,
operator }`; the shared `canAccessOwner` helper lets admin/operator see
everything (including legacy records) and a token see only records with its own
`tokenId`. `console/server.ts` applies the filter to `/api/overview` (own
`recentRuns`, `pendingApprovals`, `recentReflections` and trace counters),
`/api/runs`, `/api/runs/:id`, `/api/traces`, `/api/traces/:id`, `/api/costs`,
`/api/audit`, `/api/audit/export.csv`, `/api/timeline/sessions` and `/:id`,
`/api/agents/health`, `/api/analytics/performance-heatmap`,
`/api/mcp/resilience`, `/api/tools/catalog`, `/api/policies/simulate` and
`/api/profiler/*`. Ownerless routes (feedback, reflections, goals,
interaction-logs, collaborations, behavior-audit, batches, orchestrator,
coordination-hub, dojo/session-report, timeline/replays, prompt-optimizer)
require the admin/operator role (403 for an ordinary token). MCP tools and
existing operator/admin tests are unchanged. `console/tests/large-results.test.ts`
adds the R194 isolation sequence (tokens A/B, token A run and trace, legacy run
and trace without `tokenId`, admin view, 403 on ownerless routes); R193 detail
checks now assert 404 for a foreign token. L2 is marked closed in the safe
variant in `console/docs/research/round21-2026-12.md`; the final permissions
model decision remains with Lukasz. Proof in
`console/docs/proof/r194-trace-run-owner.md`. Version stays 0.1.72, 378 tools in
52 groups, 88 suites, no new dependency.

### Site: keyboard access to the `#quality` table and no 1024 px header overflow (R191)

The product site (repository root) had two open issues from the R181 audit. In
`src/sections/Accuracy.tsx` the horizontally scrolling wrapper of the `#quality`
measurement table (`min-w-[520px]`) had no keyboard access (axe
`scrollable-region-focusable`); it now has `tabIndex={0}`, `role="region"` and
`aria-label={a.tableCaption}`, with the existing global `:focus-visible` outline.
At 1024 px the page scrolled sideways in all languages (22 px EN, 160 px PL in this
run) because the desktop header switched on at `lg` while the logo, seven nav links,
six-language switch, docs link and GitHub button do not fit in one row; in
`src/sections/Nav.tsx` the desktop header now starts at `xl` (1280 px), and below that
the existing mobile header (logo, language switch, section menu) is used, as at 391 px.
The 1440 px desktop layout is unchanged. In `src/sections/Footer.tsx` the footer link
key changed from `l.href` to `l.label`, removing a React duplicate-key console error
(two links in one column point at `console/README.md`). Playwright + axe-core on 6
languages × 1024/1440/391 px: 0 violations, 0 page overflow, 0 console errors, `#quality`
region focusable in all 6 languages at 1024 px; 1280 px also 0 overflow. Proof and
screenshots in `console/docs/proof/r191-site-a11y-1024.md` and
`console/docs/proof/r191-shots/`. Version stays 0.1.72, 378 tools in 52 groups, 88
suites; budgets and thresholds unchanged; no deploy.
### CI repaired after the Codex merge `c63f958c` (R200)

Three red jobs on `c63f958c` came from the `fix/external-skills` merge: the
`Agent UX evaluation` job hit a stale `skill_import` schema in
`docs/proof-agent-ux/tools-snapshot.json` (minimal, research and full
profiles); the `Operator console` job failed `i18n:gate` on three server-side
strings (`Session changed` in `src/lib/api.ts`, `Requested skill version is
unavailable` and `Requested skill is unavailable` in
`src/server/ai-engine.ts`) and then `tests/lazy-tools.test.ts` on the same
snapshot; the `Dependency and surface scan` job saw the committed
`docs/proof-security/dependency-scan.md` report say 157179 source lines while
the scanner generated 157073. The repairs landed in R192 (`ef3ff4c3`): a
snapshot refresh with `scripts/agent-ux-snapshot.mts --write`, three narrow
allowlist entries for the server strings, and a refreshed security report
(`high=0`). R200 re-ran all three jobs' commands on the current `main` and
checked R180–R197 behaviour: lint, build, `i18n:gate`, full `npm test` (88
suites), snapshot/eval/control checks, `security:scan`, `agent-env-mcp-server`
tests, `check:facts` and `verify:docs` all exit 0. Proof in
`console/docs/proof/r200-ci-codex-merge.md`. Version stays 0.1.72, 378 tools in
52 groups, 88 suites, no thresholds or workflows changed.

### Extension-aware doctor and setup with a versioned host support matrix (R197, F2)

`agent-env-mcp-server/src/lib/host-matrix.ts` (mirrored in
`console/agent-env-mcp-server/src/lib/host-matrix.ts`) is now the single
source for host support, checked on 2026-12-18 against the MCP extension
client matrix, PR #3642/#3655/#3656, Inspector 2.19.0/2.20.0, Kiro issue #12852
and the mcpclients.dev probes. It lists all fourteen setup hosts with the
minimal and verified version, Apps / OAuth Client Credentials / EMA / Skills /
Tasks / Events support, the default protocol era, known bugs and sources;
hosts not listed in the client matrix stay `unknown`. `doctor --host <id>` now
prints `host support`, `host protocol` and `host advice` lines and adds a
`hostMatrix` object to the JSON report with concrete recommendations:
`AGENT_ENV_OAUTH_CLIENT_CREDENTIALS_ENABLED=1` for Kiro CLI 3.10.1+, reconnect
after a catalog or bridge change for Kiro #12852, `--protocol-era auto` for
Inspector and the warning that Inspector 2.19.0/2.20.0 has no Client
Credentials grant. `setup` adds the same summary and advice to `notes`; neither
command writes any host file without `--apply`. Without `--host` the doctor
output and report shape are unchanged. New
`console/docs/host-matrix.md` documents the table, known bugs and sources, and
`console/docs/doctor.md` describes the new lines and field. The existing
fourteen-host `doctor-config.test.mjs` and `verify-install.mjs` flows are kept,
and `doctor-config.test.mjs` now checks Kiro, Inspector, Claude Code, Codex,
Cursor and VS Code against the matrix and `doctor --host kiro --json`
recommendations. No new MCP tools: version stays 0.1.72, 378 tools in 52
groups, 88 suites. Proof in `console/docs/proof/r197-host-matrix-doctor.md`.

### Readable workflow blocks on every theme and provider models in Setup / Costs (R192)

The Workflows flowchart (`?view=workflows`, `WorkflowRoutingFlowchartPanel.tsx`)
used the state colour for both the node fill and its text (`fill-ok` on
`fill-ok/85`, `fill-accent` on `fill-accent/90`, and `fill-ink/45` lane bands),
so node titles, statuses, edge labels and lane captions were unreadable on dark
themes such as GRAPHITE and the retro Phosphor terminal. Node cards now use a
solid raised surface or a light state tint (`fill-accent/20`, `fill-ok/15`,
`fill-danger/15`) with ink text, status is carried by the border, badge and dot,
badges and edge labels use `fill-on-accent`, and lane bands use
`fill-surface/70` with muted text. The selects set `text-ink`; the timeline,
header status and autoplay button use ink text on their tinted backgrounds.
Every pair clears WCAG AA (4.5:1) in all eight themes; the minimum measured
ratios are 7.49:1 for ink on raised, 6.02:1 for muted on the lane tint,
6.09:1 for on-accent on accent and 7.61:1 for ink on the active node tint.
Layout and animation are unchanged.

`AgentSetupAssistantView` and `CostAttributionVaultView` no longer ship
hardcoded Gemini model lists. A shared `useInferenceModels` hook reads
`GET /api/inference/providers`, picks the active/default provider and loads its
models from `GET /api/inference/providers/:id/models`. Both views show a loading
state, a refresh button, a provider caption, a readable error when the provider
list or model list fails, and keep the selected model with a
"not on the provider list" note when it is not returned. The built-in list is a
fallback only when no provider exists, and the UI marks it as such. The
"Resource Notification Service" card header now has a gap between the title and
the active counter. New texts exist in all six catalogs (`i18n:gate` exit 0).
`tests/console-views.test.ts` gains R192 checks for the source guards, the six
catalogs and the contrast ratios of every node state across all eight themes.
Proof in `console/docs/proof/r192-ui-contrast-models.md`. Version stays 0.1.72,
### Correct Inspector host docs and catch dojo-scheduler tick errors (R196, L5 and L7 round 21)

`console/docs/hosts/inspector.md` no longer claims OAuth Client Credentials
support for MCP Inspector: checked live on 2026-12-18 against the client matrix
(PR #3655) and releases 2.19.0/2.20.0, Inspector supports DPoP (`--dpop`),
EMA/`private_key_jwt` (`oauth.clientPrivateKey`), static `clientId`/`clientSecret`
and Apps/Skills/Tasks/Events, but not the `client_credentials` grant. The doc
now has the heading `OAuth i DPoP (Inspector 2.19.0+)` and explains the
protocol era: `legacy` by default, `--protocol-era auto|modern` for
`server/discover` and extensions, with a CLI example. `kiro.md` drops Inspector
from the Client Credentials hosts (Kiro CLI 3.10.1+ stays), `README.md` host
table links the client matrix with the checked date, and the same stale claim
is corrected in `operator-runbook.md`, `console/README.md` and the root
README; round 20 stays historical and round 21 carries an erratum. In
`console/src/server/dojo-scheduler.ts` the background timer now has `.catch`
and `tickDueTasks()` catches store/governor errors and returns `{ triggered: [] }`;
the safe log keeps only the error class name and code, never the message,
arguments or secrets. Cron/offline/Governor logic is unchanged. A unit test in
`console/tests/task-queue.test.ts` uses a throwing store to check no
`unhandledRejection`, the next tick, and the redacted log. L5 and L7 are marked
closed in `console/docs/research/round21-2026-12.md`; proof in
`console/docs/proof/r196-inspector-docs-dojo-catch.md`. Version stays 0.1.72,
378 tools in 52 groups, 88 suites, no new dependency.
### Bound whole-file reads and stream backup hashes (R195, L4 round 21)

Added `readTextFileCapped(path, maxBytes, hintEnv?)` in
`console/agent-env-mcp-server/src/lib/bounded-read.ts`: it checks `stat().size`
before `readFile` and throws a controlled `FileTooLargeError` with the limit and
env hint without loading the file. `readJsonStateFile` uses it with
`AGENT_ENV_STATE_MAX_BYTES` (64 MiB default) and returns
`{ ok: false, corrupt: false, tooLarge: true, error }` for an oversized store
(no quarantine, no parse); `AdviceStore` gets `AGENT_ENV_ADVICE_MAX_BYTES`
(8 MiB), a lock and prune-to-limit on `append` plus a capped `list`;
`FeedbackStore` reads with its 1 MiB cap; workflows use
`AGENT_ENV_WORKFLOW_STATE_MAX_BYTES` (16 MiB) and webhooks/deliveries use
`AGENT_ENV_WEBHOOK_STATE_MAX_BYTES` (1 MiB). `goals` `file_exists` with
`expectedText` fails with evidence `plik ... za duzy do sprawdzenia wzorca`
when the file is over `AGENT_ENV_GOAL_FILE_MAX_BYTES` (8 MiB) without reading
it. `state-archive` checks the archive size before `readFile`
(`AGENT_ENV_STATE_ARCHIVE_MAX_BYTES`, 512 MiB), caps each exported/restored
file (`AGENT_ENV_STATE_EXPORT_FILE_MAX_BYTES`, 64 MiB) and the export total
(no partial archive on error), and hashes files with `createReadStream` +
`createHash` in `buildBackupManifest` and `verifyBackupAgainstManifest`
(schema detection reads up to `AGENT_ENV_BACKUP_SCHEMA_MAX_BYTES`, 16 MiB;
larger files get `schemaVersion: null`). Sparse-file (`truncate`) tests in
`console/tests/state.test.ts` and `console/tests/self-improvement.test.ts`;
`state export/import/verify` and existing `state.test.ts` /
`self-improvement.test.ts` pass. Limits documented in `console/docs/state.md`
and `console/docs/large-results.md`; L4 marked closed in
`console/docs/research/round21-2026-12.md`; proof in
`console/docs/proof/r195-bounded-reads.md`. Version stays 0.1.72, 378 tools
in 52 groups, 88 suites, no new dependency.

### Isolate artifacts on `/api/runs/:id` and `/api/traces/:id` (R193, L1 round 21)

`GET /api/runs/:id` and `GET /api/traces/:id` now pass
`artifactAccessFor(req)` to `stores.artifacts.list(...)` (the same per-token
view as R182 on `/api/artifacts*`). A token with `traces:read` no longer sees
another token's artifact metadata in the run or trace detail; the owner sees
its own artifacts and admin sees all, unchanged. A search of `console/server.ts`
and `console/agent-env-mcp-server/src/runtime.ts` found no other artifact list
call without `access` (`artifact_list`, `agentenv://artifacts` and
`/api/artifacts*` already had it). `console/tests/large-results.test.ts`
section 4b now creates a run in token A's session, fetches a trace from
`GET /api/traces?sessionId=...` and asserts `/api/runs/:id` and
`/api/traces/:id` hide A's artifact from token B while owner A and admin see it;
R182/R173/R86 tests are not weakened. L1 is marked closed in
`console/docs/research/round21-2026-12.md`; proof in
`console/docs/proof/r193-runs-traces-artifacts.md`. Version stays 0.1.72, 378
tools in 52 groups, 88 suites, no new dependency.

### Fix the two red CI jobs on `main`: packed tarball install check and scan report (R189)

`Packed tarball` has been red since R178 added the `kiro` host: `SETUP_HOSTS` grew to 14,
`agent-env-mcp-server/scripts/doctor-config.test.mjs` was updated, but
`agent-env-mcp-server/scripts/verify-install.mjs` still expected 13 candidates from
`setup --print --json`, so `npm run verify:install` failed on
`setup --print --json without a host lists candidates`. The check now expects 14 candidates
and includes `kiro` among the named hosts; server code, hosts, docs and thresholds are
unchanged. `Dependency and surface scan` was red on `ef322bdb` because
the committed `console/docs/proof-security/dependency-scan.md` recorded
`Source lines scanned | 156697` while the scan on that tree counts `156843`; current `main`
(R183, `ab12e72d`) already carries the refreshed report, and `npm run security:scan` now
reports `high=0 medium=74 files=285 packages=391` with no diff. Proof in
`console/docs/proof/r189-ci-red.md`. This change touches one check script and the
changelog: version stays 0.1.72, 378 tools in 52 groups, 88 suites, no product code, tests
or workflow thresholds changed.

### Research round 21 gap review (R190)

Added `console/docs/research/round21-2026-12.md`, a fresh review of the whole
product after R183–R189 (HEAD `da547123`, with R184 merged during the round).
It records 7 gaps — 2 × P1, 4 × P2, 1 × P3 — each with priority, cost, files,
evidence, impact, proposal, risk and acceptance criteria: `/api/runs/:id` and
`/api/traces/:id` still list session artifacts without `access` (R182 leftover);
`traces:read` read routes return other tokens'/operator data because trace and
run records have no owner; operator routes (elevations, OOB approvals, MCP
profiles/sessions, overview) require only `traces:read`; several stores read
whole files without a size limit (advice, goals, state archive, json-store);
host docs overstate Inspector OAuth Client Credentials support and omit the
Inspector's default `legacy` protocol era; the `#quality` and `ProfileGuide`
scroll tables lack keyboard focus (known 1024 px / page overflow issue, R188 in
progress); and the dojo-scheduler timer runs `tickDueTasks()` without a
`.catch`. The report also lists R180/R182/R183/R184/R185/R187 closures, MCP
2026-07-28 and client-matrix status, 4 feature proposals (per-token cost
attribution and budgets, host capability matrix in doctor, Events for OOB
approvals/tasks, draft file uploads), open decisions from rounds 17–20, and
what can be done without them. This is a docs-only research round: no product
code, tests, thresholds or website changes, no new dependency; version stays
0.1.72, 378 tools in 52 groups, 88 suites. Access date and sources are in the
report (2026-12-18).

### Strip webhook signing secrets from state export (R183, L4 round 20)

`state export` without `--with-secrets` kept `events/webhooks.json` as is, so
the archive carried `secretDigest`, the raw hex HMAC key that signs webhook
deliveries, while `console/docs/state.md` promised no secrets. In
`console/agent-env-mcp-server/src/store/state-archive.ts` the export now
sanitizes `events/webhooks.json`: each subscription loses every top-level
secret field (`secretDigest`, `secret`, `secretHash`, `secretPrefix`, `token`,
`password`, `key`, other `secret*`/`*Digest` keys) and keeps its settings
(`id`, `ownerId`, `operator`, `name`, `url`, `arguments`, `cursor`, dates and
last-delivery fields). The archive format and checksums are unchanged; the
export result adds a warning with the removed field count. With `--with-secrets`
nothing changes: the digest and `secrets.json`/`secrets.json.key` are exported.
`events/events.json`, `events/events.jsonl` and `events/webhook-deliveries.json`
stay unchanged. In `console/agent-env-mcp-server/src/store/webhooks.ts` a
subscription without `secretDigest` (for example after importing a no-secrets
archive) is read as `secretDigest: null`, listed by `events/subscriptions` with
status `needs_secret`, skipped by the delivery loop, and `events/replay` refuses
it with a hint to call `events/subscribe`; no unsigned delivery is sent.
`console/tests/state.test.ts` covers the sanitized archive (no digest, rest of
the entry kept, warning, `state verify`), a working import, `--with-secrets`
keeping the digest and the excluded secrets files, and the imported
`needs_secret` subscription. Docs updated in `console/docs/state.md`;
`console/docs/research/round20-2026-12.md` marks L4 done. Proof in
`console/docs/proof/r183-state-export-secrets.md`. Version stays 0.1.72, 378
### Audyt UI konsoli: 8 motywów, 6 języków i 3 szerokości (R188)

Audyt operatorski konsoli na zbudowanym serwerze produkcyjnym (demo home,
`AGENT_ENV_DEMO=1`) objął wszystkie 50 tras w 8 motywach, 6 językach
(EN/DE/ES/FR/UK/PL) i szerokościach 391/1024/1440 px: macierz EN 450 stanów
(3 motywy × 3 szerokości × 50 tras, axe w każdym stanie) oraz macierz językowa
750 stanów (PL/DE/ES/FR/UK × phosphor × 3 szerokości × 50 tras), a także
interakcje operatora przez UI i API (rejestracja agenta i limit, zapis persony
w Dojo, wyszukiwarka, discovery, deliveries, workspace, provider bez klucza,
feedback: submit → reviewed → quarantine → restore, przełączanie języka,
motywów, skip-link, focus w modalu, drawer 391 px).

Naprawione błędy:

- i18n: dodano brakujące klucze w 6 katalogach
  (`aktywne-automatyczne-wstrzykiwanie-do-nowych-zzh7kq`, przywrócone 4 klucze
  `agent-limit-*-r155` z commita R155 oraz `r130.toolCallCount`,
  `r130.skillMdCertified`, `r130.providerAdded`); usunięto twarde polskie
  fragmenty (`narz.` w `AccessSecretsView.tsx`, `AgentSetupAssistantView.tsx`,
  `OverviewView.tsx`, `McpPluginScaffolderPanel.tsx`; `z certyfikatem` w
  `SkillBuilderModal.tsx`) i allowlistę `z certyfikatem` w
  `scripts/i18n-allow-hardcoded.json`; poprawiono sklejoną spację w komunikacie
  zapisu persony (`AgentPersonaModelerPanel.tsx`); nazwa profilu `coding` w
  `agent-env-mcp-server/src/tools/env.ts` jest po angielsku
  (`Coding and Sandbox (Cursor ≤40)`).
- obcinanie tekstów: dodano `title` (lub istniejące dostępne pełne teksty) w
  `CostAttributionVaultView.tsx`, `PerformanceHeatmapView.tsx`,
  `InferenceProvidersView.tsx`, `OverviewView.tsx`, `PromptsProcessesView.tsx`,
  `ReflectionsTracesView.tsx`, `SecureSandboxesView.tsx`, `SkillsEvalsView.tsx`,
  `AutomatedBenchmarkingSuitePanel.tsx`, `TeamSkillMatrixView.tsx`,
  `TrainingSessionsView.tsx`, `DojoTaskPrioritizerPanel.tsx`,
  `McpCatalogBridgeView.tsx`.
- `InferenceProvidersView.tsx`: tabela telemetrii w kontenerze
  `overflow-x-auto` ma `tabIndex={0}` (naprawia axe
  `scrollable-region-focusable` na 1024 px we wszystkich motywach); pole
  `#inf-name` ma poprawne `aria-label` (`nazwa-wyswietlana-toehsw`, wcześniej
  klucz wykresu D3); dodanie providera bez klucza pokazuje komunikat
  `r130.providerAdded` zamiast fałszywego „klucz zaszyfrowany w sejfie”.
- język: przełączanie w `App.tsx` działa bez przeładowania strony (sesja
  operatora zostaje w pamięci, a nie wylogowuje po zmianie języka), aktualizuje
  przypięty parametr `?lang=` w URL i odświeża dane overview serwera w nowym
  języku; `document.documentElement.lang`, `console.lang` i widok zmieniają się
  natychmiast.
- fokus: `SettingsModal.tsx` ma pułapkę fokusa Tab/Shift+Tab wewnątrz dialogu
  i przywraca fokus do przycisku otwierającego po Escape/zamknięciu;
  skip-link `#main` jest pierwszym elementem Tab z widocznym obrysem 2 px.
- testy: `console/tests/feedback-view.test.ts` zyskuje sekcję R188 (obecność
  nowych kluczy w 6 katalogach, skan wszystkich literalnych `t('…')`/`__t('…')`
  w `src`, brak twardych `narz.`/`z certyfikatem`, aktualizacja `?lang=` bez
  `window.location.reload()`, pułapka fokusa w ustawieniach).

Bez zmian: 378 narzędzi w 52 grupach, 88 suit, wersja 0.1.72, brak zmian API,
rankingu, progów, bramek i strony `#quality`. Proof w
`console/docs/proof/r188-console-ui.md` (zrzuty w `console/docs/proof/r188/`).

### Kiro CLI #12852 note and gateway tool counts in docs (R187, L5 and L8 round 20)

`console/docs/hosts/kiro.md` now records in "Hot reload and limits" that Kiro
CLI v3 3.10.3 ignores `notifications/tools/list_changed` ([Kiro issue
#12852](https://github.com/kirodotdev/Kiro/issues/12852), 2026-12-15): after a
catalog or bridge change, reconnect MCP (`/mcp`) or restart the CLI session,
while hot reload of `mcp.json` still works. `console/docs/client-compatibility.md`
carries the same short host note; `console/docs/proof/r178-kiro-host.md` is
unchanged. Current docs now describe the `gateway` profile as five tools (four
meta-tools plus `submit_feedback`, 2,443 measured tokens) in
`console/docs/usage-learning.md`, `console/docs/doctor.md` (example output and
default-profile text), `console/docs/hosts/README.md`,
`console/docs/agent-ux.md`, `console/docs/operator-runbook.md`, the host guides
(`console/docs/hosts/codex.md`, `console/docs/hosts/gemini-cli.md`,
`console/docs/hosts/windsurf.md`, `console/docs/hosts/cursor.md`,
`console/docs/hosts/vscode.md`, `console/docs/hosts/claude-code.md`) and
`console/docs/proof-security/README.md`; historical
`console/docs/proof-agent-ux/` is untouched. L5 and L8 are marked closed in
`console/docs/research/round20-2026-12.md`; proof in
`console/docs/proof/r187-docs-kiro-gateway-counts.md`. This is a docs-only
change: version stays 0.1.72, 378 tools in 52 groups, 88 suites, no product
code, tests or website changes, no new dependency.
### ChatGPT draft webhooks for Events (R184, L2 round 20)

`events/subscribe` now accepts two variants: the unchanged legacy contract
`{ name, url, arguments?, ttlMs?, verify? }` returning `{ subscription, secret }`,
and the draft ChatGPT/OpenAI MCP Events contract
`{ name, arguments?, cursor?, ttlMs?, delivery: { mode: "webhook", url, secret } }`
returning the flat `{ id, refreshBefore, cursor, truncated }` result. Draft
secrets must be `whsec_` plus base64 of a 24–64 byte key; only the decoded HMAC
key digest is stored and the secret is never logged or echoed in errors. Draft
IDs are deterministic (SHA-256 of owner, name, canonical arguments and URL),
so a repeated subscribe or a refresh updates the same record and replaces the
signing key, while another token gets a different ID. Draft verification POSTs
`{ type: "verification", challenge }` through the SSRF-guarded transport with
Standard Webhooks headers, requires a 2xx answer and a constant-time challenge
echo, and otherwise returns `-32015 CallbackEndpointError` with a safe reason
(`challenge_failed` or `timeout`). Draft deliveries use body
`{ eventId, name, timestamp, data, cursor }` and headers
`X-MCP-Subscription-Id`, `webhook-id = eventId`, `webhook-timestamp` and
`webhook-signature`; legacy deliveries are unchanged. `events/unsubscribe`
accepts `{ id }` or `{ name, arguments?, delivery }`; selector unsubscribe is
owner-scoped and idempotent for drafts. Subscription records carry `protocol`,
`refreshBefore` (80% of the TTL) and `truncated`; records from older files read
as `legacy`. Tests extend `console/tests/events-extension.test.ts` section 9b;
docs updated in `console/docs/events.md` and `console/docs/operator-runbook.md`
section 53, L2 marked closed in `console/docs/research/round20-2026-12.md`;
proof in `console/docs/proof/r184-events-webhooks-draft.md`. Version stays
0.1.72, 378 tools in 52 groups, 88 suites, no new dependency.

### OAuth Client Credentials metadata and extension advertisement (R185, L3 round 20)

With `AGENT_ENV_OAUTH_CLIENT_CREDENTIALS_ENABLED=1`, authorization-server
metadata now includes `token_endpoint_auth_signing_alg_values_supported:
["ES256", "RS256"]` (exactly the algorithms `verifyClientAssertion` accepts
for `private_key_jwt`). The `io.modelcontextprotocol/oauth-client-credentials`
extension is advertised as `{}` in `server/discover`
`capabilities.extensions` and in the Server Card `remotes[].extensionsInfo` only
while the grant is on; with the flag off both the algorithm list and the
extension entry are absent, so metadata, discover and card output stay as
before. Token issuance and validation are unchanged, and auth methods stay
limited to `client_secret_basic`, `client_secret_post` and `private_key_jwt`.
Tests extend `console/tests/oauth-discovery.test.ts` (flag off/on/off: metadata,
discover and card) and `console/tests/discovery-view.test.ts` (empty extension
entry parses); docs updated in `console/docs/operator-runbook.md` section 38,
`console/docs/hosts/kiro.md`, `console/docs/hosts/inspector.md`,
`console/docs/hosts/README.md`, `console/README.md`, `README.md`, and L3 is
marked closed in `console/docs/research/round20-2026-12.md`; proof in
`console/docs/proof/r185-oauth-client-credentials-meta.md`. Version stays
0.1.72, 378 tools in 52 groups, 88 suites, no new dependency.
### Per-token REST Events and 128-bit task ids (R186, L6 and L7 round 20)

`GET /api/events/subscriptions` and `GET /api/events/deliveries` now pass the
caller identity to the webhook store (`access: { ownerId: caller.tokenId ??
null, operator: caller.role === 'admin' }`), the same rule as the MCP
`events/subscriptions` and `events/deliveries` handlers. A non-admin token sees
only its own subscriptions, deliveries, `summary`, `cursor` and `hasMore`;
an admin/operator session keeps the full view, and event names resolve with
the same scope. A foreign `subscriptionId` returns 404 `subscription_unknown`.
`TaskJobStore.create()` now builds `taskId` as `task_<32 hex>` (128 random bits)
without the predictable base36 timestamp; the `task_` prefix, TTL, prune and
response shapes stay the same, and legacy `task_<base36><10 hex>` records still
work for `tasks/get`, `tasks/update`, `tasks/cancel`, prune and `GET /api/tasks`.
Tests extend `console/tests/deliveries.test.ts`, `console/tests/task-queue.test.ts`
and the P5 section of `console/tests/self-improvement.test.ts`; docs updated in
`console/docs/events.md`, `console/docs/operator-runbook.md` section 54 and L6/L7
marked closed in `console/docs/research/round20-2026-12.md`; proof in
`console/docs/proof/r186-events-rest-taskid.md`. Version stays 0.1.72, 378
tools in 52 groups, 88 suites, no new dependency.

### Isolate artifacts per token on REST `/api/artifacts*` (R182, L1 round 20)

`GET /api/artifacts`, `GET /api/artifacts/:id` and `POST /api/artifacts/:id/grep`
now pass the caller identity to the artifact store (`artifactAccessFor(req)`):
an admin/operator sees all artifacts, a token with `traces:read` sees only its
own. Another token's list entry is absent and its `:id` or `grep` request
returns 404 without contents; `DELETE /api/artifacts/:id` still requires
`admin`. `ArtifactSpillStore.stats(access?)` filters before summing, so the
REST `stats` (and `artifact_list` and the `agentenv://artifacts` board) count
only visible artifacts; callers without `access` keep the global operator
view. Owner and admin response shapes are unchanged. Tests extend
`console/tests/large-results.test.ts` section 4b (two `traces:read` tokens,
list, GET and grep isolation, owner/admin reads, agent DELETE 403); docs updated
in `console/docs/large-results.md`, `console/docs/operator-runbook.md` section 52
and L1 marked closed in `console/docs/research/round20-2026-12.md`; proof in
`console/docs/proof/r182-artifacts-isolation.md`. Version stays 0.1.72, 378
tools in 52 groups, 88 suites, no new dependency.

### Research round 20 gap review (R179, L1–L8)

Added `console/docs/research/round20-2026-12.md` with the gap review after
R173–R178 (R176 and R178 included, not duplicated): 8 gaps (1 × P1,
3 × P2, 4 × P3) with code evidence, impact, concrete fixes, risks and
acceptance criteria. P1 is `/api/artifacts` REST access bypassing per-token
artifact isolation from R173; P2 gaps cover ChatGPT MCP Events webhook draft
compatibility, missing OAuth Client Credentials signing-alg metadata and
extension advertisement, and webhook HMAC keys in `state export` without
`--with-secrets`; P3 gaps cover the missing known Kiro CLI #12852
`tools/list_changed` note in the new `kiro.md`, REST Events metadata
visibility per token, 40-bit `taskId` entropy, and stale gateway tool counts
in current docs.
This is a docs-only research round: no product code, tests or website changes,
no new dependency, version stays 0.1.72 with 378 tools in 52 groups and 88
suites. Round scope and sources are in the report, access date 2026-12-18.

### Catalog 502: bounded trace read, batched policy rules, timeout (R180)

`GET /api/tools/catalog` returned 502 behind Caddy when the trace log grew
large: `TraceStore.loadAll()` read the whole `events.jsonl` into memory before
applying retention, and on the 192 MB production heap a 103 MB log ended the
process with a V8 OOM crash. The handler also called
`policies.evaluateToolCall` for all 378 tools, re-reading the policies and
approvals files hundreds of times without a time limit. `TraceStore` now reads
only the tail of a file larger than `maxReadBytes` (8 MB by default) at a line
boundary, trims it to retention and shares one in-flight load; the catalog
loads policy rules once and evaluates each tool with `evaluateRulesPure`, and
answers 503 with a readable error after `AGENT_ENV_CATALOG_TIMEOUT_MS`
(default 15 s) instead of hanging. `startServer()` logs unhandled rejections.
The AI providers view no longer couples the provider list to the latency
monitor, and its header has an always-visible “Dodaj dostawcę AI” button that
opens the form even when the list fails to load; provider save still uses
`POST/PATCH /api/inference/providers` and `POST .../default` with visible
errors. Tests extend `console/tests/large-results.test.ts` (tail read and trim,
378-tool catalog with an oversized trace log, provider add/edit/default).
Proof in `console/docs/proof/r180-console-502-provider.md`. Version stays
0.1.72, 378 tools in 52 groups, 88 suites, no new dependency.

### Prune expired task records on startup (R177, L7)

`TaskJobStore` now removes terminal task files that are past their TTL and
older than the 24 h retention window (`TASK_JOB_RETENTION_MS`) on
`init()` via `pruneExpired(now)`. Active tasks (`working`, `input_required`),
fresh expired tasks inside the retention window, and unreadable files are
left in place. A pruned task is reported by `tasks/get` as `-32602 Task not
found` (not `Task has expired`) and is no longer listed by `GET /api/tasks`.
`state export` still includes `tasks/` files; after the startup prune only
active and retained task files remain to be exported. Tests extend
`console/tests/task-queue.test.ts` and the P5 suite in
`console/tests/self-improvement.test.ts`; docs updated in
`console/docs/operator-runbook.md` section 33 and `console/docs/state.md`;
proof in `console/docs/proof/r177-task-jobs-prune.md`. Version stays 0.1.72,
378 tools in 52 groups, 88 suites, no new dependency.

### Kiro as a supported host: installer, doctor, docs and site (R178)

Kiro (AWS IDE and CLI, the successor to Amazon Q Developer CLI) is now a
first-class host. `SETUP_HOSTS` and `CONFIG_HOSTS` include `kiro` (aliases
`kiro-cli`, `kiro-ide`) in both `console/agent-env-mcp-server/src/` and
`agent-env-mcp-server/src/`. `hostconfig.ts` and `config-snippets.ts` render
the `mcpServers` JSON for `~/.kiro/settings/mcp.json` (user) and
`.kiro/settings/mcp.json` (workspace; workspace wins on the same name): a
remote entry is `{ url, headers }`, OAuth writes `url` only and the token
variant writes `Authorization: "Bearer ${AENV_TOKEN}"` (or the `--token-env`
variable). `setup --host kiro` merges JSON without touching other servers or
top-level keys, makes a 0600 backup with `--apply`, rejects secret arguments,
and detects Kiro from either config path or the settings directory or from
`kiro-cli` in `PATH`; `doctor --host kiro` reports the entry, URL and auth kind
without header values. `--auth client-credentials` is accepted for Kiro CLI
3.10.1+ and explains the CLI step in `notes` (client id is the only field
written; the secret is entered in `/mcp`, never in `mcp.json`). New guide
`console/docs/hosts/kiro.md`; host lists updated in `README.md`,
`agent-env-mcp-server/README.md`, `console/README.md`, `console/docs/doctor.md`,
`console/docs/self-setup.md`, `console/docs/hosts/README.md`. The product page
adds Kiro to the connect-host tabs and the start section in all six languages
(`src/connect-hosts-d.ts`, `src/start-data.ts`, `src/i18n/copy/lazy-*.ts`),
with host counts updated; tests extend `console/tests/site-start-data.test.ts`,
`agent-env-mcp-server/scripts/doctor-config.test.mjs` and
`agent-env-mcp-server/scripts/verify-install.mjs`. Proof in
`console/docs/proof/r178-kiro-host.md`. Version stays 0.1.72, 378 tools in 52
groups, 88 suites, no new dependency.

### Broadcast tools/list_changed and bridge catalog triggers (R175, L2 and L3)

`notifications/tools/list_changed` for shared catalog changes is now broadcast
to every connected 2026-07-28 bus and every active legacy session, not only
to the token or session that made the write. Macros and bridge tools are shared
by every token with the matching profile, so token B with the full profile now
receives the notification too and sees the new tool in `tools/list`. The
notification carries no tool details, and the SDK listen filter still drops
clients without `toolsListChanged: true`. The trigger list now also covers
`mcp_bridge_add` when `exposeNativeTools: true` and `mcp_bridge_repin`, plus
every successful REST bridge endpoint (`POST /api/mcp-bridge/servers` only when
the server exposes native tools, `PATCH`, `sync`, `repin`, `DELETE`); rejected
validation requests and unknown ids send nothing. `memory_set`, reads and
`resources/read` still send nothing. Tests extend
`console/tests/capability-gaps.test.ts` (R170/R175 modern broadcast, no-flag
filter, fresh `tools/list` visibility, second legacy session, MCP bridge add
with native tools, REST sync/repin/PATCH/DELETE, drift sync, repin, rejected
requests); docs updated in `console/docs/operator-runbook.md` and
`console/docs/client-compatibility.md`; proof in
`console/docs/proof/r175-list-changed-all-tokens.md`. Version stays 0.1.72,
378 tools in 52 groups, 88 suites, no new dependency.

### Fixed prompt capabilities, protocol proof and authenticated OAuth revocation (R176, L5/L6 round 19)

The prompt list is fixed (five built-in prompts), so `prompts.listChanged` is no
longer advertised: `console/agent-env-mcp-server/src/runtime.ts` removes
`listChanged` from the advertised capabilities (keeping `prompts: {}` because
MCP clients skip `prompts/list` when the `prompts` capability is absent) on
both the modern `server/discover` and the legacy `initialize` era.
`subscriptions/listen` no longer acknowledges `promptsListChanged: true`, and
no `notifications/prompts/list_changed` is sent. The protocol proof was
regenerated by `console/scripts/protocol-proof.mts`: `console/docs/proof-protocol/discover.json`
and `console/docs/proof-protocol/README.md` show `prompts: {}` (no
`listChanged`) and no `completions`, matching the live server for 378 tools in
52 groups. `console/tests/capability-gaps.test.ts` checks the ack, both eras'
capabilities and the fixed prompt list.

`POST /oauth/revoke` in `console/src/server/oauth.ts` now rate-limits first
(`RATE_WINDOWS.revoke`, 60 requests per 5 minutes, 429 with `Retry-After`),
requires `authenticateClientCredentials` for confidential clients
(`client_secret_basic`, `client_secret_post`, `private_key_jwt`; missing or
wrong credentials or another client's assertion give 401 `invalid_client`),
and keeps the public `none` client on `client_id` alone. Access tokens issued
by OAuth are bound to their client in `accessTokenOwners` (`clientId` and
`expiresAt` in `oauth-state.json`), so an access token without a refresh family
is revoked only when `ownerClientId === clientId`; an unbound or foreign token
returns 200 without effect. Refresh families keep the existing `record.clientId`
check, unknown tokens still return 200, and console revocation
(`DELETE /api/tokens/:id`, `revokeByAccessTokenId`) is unchanged. Tests extend
`console/tests/oauth-discovery.test.ts`; docs updated in
`console/docs/operator-runbook.md` (RFC 7009 and list-change sections) and
`console/docs/client-compatibility.md`. Proof in
`console/docs/proof/r176-prompts-capabilities-revoke.md`. Version stays
0.1.72, 378 tools in 52 groups, 88 suites, no new dependency.

### Per-token isolation in the console explorer and task list (R173, L1 and L4)

The console resource and prompt explorer now builds its in-memory MCP server
with the caller identity: `callerId` is the caller token id (or the same
`tok_<hash>` fallback as `/mcp`) and `artifactOperator` is true only for
`role: admin`. A token with only `traces:read` and no `admin` sees only its
own artifacts in `GET /api/mcp/resources` and on the `agentenv://artifacts`
board, and cannot read another token's `agentenv://artifacts/<id>/content`
(404); an admin session still sees and reads every artifact. `GET /api/tasks`
now filters `taskJobs` by owner for non-admin tokens before pagination and
counters (`record.tokenId === caller.tokenId`; tasks with `tokenId: null` are
operator-only), while admin sees all tasks. `TaskJobStore.page()` accepts an
optional `ownerTokenId` filter and keeps the response shape unchanged. Tests
extend `console/tests/large-results.test.ts` and the P5/R168 section of
`console/tests/self-improvement.test.ts`; docs updated in
`console/docs/operator-runbook.md` sections 33 and 51; proof in
`console/docs/proof/r173-console-ownership.md`. Version stays 0.1.72, 378
tools in 52 groups, 88 suites, no new dependency.

### Console widths: no clipped tool names in the mcp-fleet view (R174, L8 round 19)

The `Console widths` layout QA failure for `dojo_export_session_report` at 1024 px
in `pl/de/es/uk/fr` came from the top-tools name in
`console/src/views/McpFleetOverviewView.tsx` using `truncate`; the localized
view loaded later than the English baseline, so the same node was clipped only
outside English. The name now wraps (`break-words`) with the full name in
`title`, and the table button carries the same `title`. The same class of defect
was fixed in the `mcp-fleet` drawer and audit modal:
`console/src/components/McpJsonRpcTelemetryDrawer.tsx` gives the tool selector
a wider `md:col-span-6` column and full-name `title` on the select and options,
and its truncated server name, frame id and SHA line have `title`;
`console/src/components/McpFleetAuditExportModal.tsx` gives the export-history
row `min-w-0 flex-1` and `title` and lets the frame tool name wrap. No threshold,
route or QA rule changed. The layout guard in
`console/tests/self-improvement.test.ts` (block 75f R174) now forbids a
`truncate` without `title` in these three components and the old truncated
top-tools class. Proof in `console/docs/proof/r174-console-widths.md`; the
refreshed Chromium table is `console/docs/proof-i18n/widths.md`. Version stays
0.1.72, 378 tools in 52 groups, 88 suites, no new dependency.

### Read guards for in-memory store caches (R171, follow-up R163)

Read getters of four whole-file stores now throw the stored
`CorruptStateFileError` (file name and `.corrupt-*` quarantine copy) after a
damaged file instead of returning default state. A shared
`assertStateReadable` helper in
`console/agent-env-mcp-server/src/lib/json-store.ts` is used by
`sweeper-prioritizer.ts` (`getSweeperOverview`), `dojo-multimodal-drift.ts`
(`listGrounders`, `buildCompiledGrounderPromptBlock`, `getOverview`),
`agent-efficiency-hub.ts` (`getHypothesis`, `getOverviewReport`; `init()` now
saves the error and `persist()` checks it) and
`dojo-templates-executive.ts` (`listTemplates`, `getTemplate`). Writes stay
blocked, the corrupt file is not overwritten, and healthy files behave as
before. Tests are in `console/tests/state.test.ts` (block 14 R171); proof in
`console/docs/proof/r171-store-read-guards.md`. Version stays 0.1.72, 378
tools in 52 groups, 88 suites, no new dependency.

### Dynamic tools list notifications, prompt descriptions and capabilities (R170, L1/L5/L6)

The server now publishes `notifications/tools/list_changed` when the dynamic
tool catalog changes. On the 2026-07-28 era a successful macro save/delete or
bridge change publishes `{ kind: 'tools_list_changed' }` on the caller token's
bus; a `subscriptions/listen` stream receives it only with
`toolsListChanged: true`. On the legacy era the connected session receives
`sendToolListChanged()`. A normal `memory_set` or a read sends nothing, and
another token receives nothing. Fixed native prompts emit no
`notifications/prompts/list_changed` (`promptsListChanged` stays acknowledged
without empty notifications). The `prompt_list` and `prompt_save` descriptions
now match behavior: saved templates are read with `prompt_list`/`prompt_get`
and rendered through the native `template` prompt (`slug`, `variables_json`),
while native `prompts/list` lists only the fixed built-in prompts. The server
no longer advertises the SDK-added `completions: {}` capability in
`server/discover` or `initialize`; direct `completion/complete` is not a
supported capability. Tests extend `console/tests/capability-gaps.test.ts`
(R170 modern and legacy); docs updated in `console/docs/operator-runbook.md`
and `console/docs/client-compatibility.md`; proof in
`console/docs/proof/r170-list-changed-descriptions.md`. Version stays 0.1.72,
378 tools in 52 groups, 88 suites, no new dependency.

### Loopback redirect_uri with any port (R169, L2 round 18)

Native OAuth clients can now use any port for an `http://` loopback
`redirect_uri` (RFC 8252 section 7.3). A new shared predicate
`redirectUriMatches(registered, requested, client)` in
`console/src/server/oauth.ts` keeps exact string matching for `https:` and
non-loopback URIs, and for `http:` with a loopback host (`127.0.0.1`,
`[::1]`, `localhost`) compares protocol, normalized host (IPv6 normalized by
URL parsing), path and exact query while ignoring only the port. The
registered URI must also be HTTP loopback, `application_type: web` gets no
port exception, and `127.0.0.1` and `localhost` are not interchangeable. The
predicate is used in `beginAuthorization` and `exchangeToken` for both DCR and
CIMD clients; the authorization code stays bound to the exact requested
`redirect_uri` (including the client port), so a token exchange on another
port fails with `invalid_grant`, and the login/consent pages and redirect use
the exact client URI. PKCE S256 stays required; `validRedirectUri` for HTTPS,
`iss`, DPoP, CIMD cache policy and `private_key_jwt` are unchanged.
`console/tests/oauth-discovery.test.ts` adds a loopback suite covering DCR
`127.0.0.1:41000` with port 42000, `localhost` without a port with a random
port, IPv6 normalization, rejection of another host/path/query and of
`https:` with another port, wrong-port token exchange rejected, and CIMD
loopback without a port with an ephemeral port. Docs updated in
`console/docs/operator-runbook.md` and `console/docs/hosts/README.md`; proof in
`console/docs/proof/r169-loopback-redirect-port.md`. No new suite (88), tool
(378/52), dependency or version change.

### CIMD cache headers and private_key_jwt (R166, L5)

CIMD now follows HTTP cache headers and accepts `private_key_jwt` clients.
`fetchCimdClientWithCacheHeaders` returns the `Cache-Control` and `Expires`
headers next to the document; `findClient` computes the effective TTL as the
minimum of `AGENT_ENV_OAUTH_CIMD_CACHE_TTL_MS` (still the hard maximum) and a
valid `max-age` or future `Expires`. `no-store`, `no-cache`, a past `Expires`
and a malformed `max-age` mean the document is used once and not cached;
unknown directives are ignored and never remove the operator limit. The 5 KiB
size limit, timeout, SSRF guard (HTTPS, pinned DNS, no redirects) and 100-entry
LRU cap are unchanged. `validateCimdDocument` accepts
`token_endpoint_auth_method: "private_key_jwt"` with `token_endpoint_auth_methods_supported`
limited to `none`/`private_key_jwt`, an inline `jwks` (RSA/EC only, max 20
keys, private fields stripped) or an HTTPS `jwks_uri` fetched through the same
SSRF guard and byte/time limits. Such a CIMD client goes through normal
consent and must authenticate `authorization_code` and `refresh_token` at
`/token` with the existing RFC 7523 `client_assertion` verification (ES256 or
RS256, `iss`/`sub` = `client_id`, `aud` = issuer, one-time `jti` replay
store); a missing or bad assertion returns 401 `invalid_client`. `none` CIMD
clients, DCR, DPoP, ID-JAG, tokens, the default
`client_id_metadata_document_supported` and all `store/` files are unchanged.
Tests in `console/tests/oauth-discovery.test.ts` cover `no-store`, `no-cache`,
`max-age=60` expiry, `Expires` in the past and soon, bad/unknown headers, the
policy TTL ceiling, private_key_jwt via inline JWKS and `jwks_uri` through
`client_assertion`, missing/wrong-key assertions and JWKS SSRF/redirect/size
rejections. Docs updated in `console/docs/operator-runbook.md` and
`console/docs/hosts/README.md`; proof in
`console/docs/proof/r166-cimd-cache-private-key-jwt.md`. No new suite (88),
tool (378/52), dependency or version change. The optional localhost-only
consent warning was not added.

### Tasks ownership and cancel scope (R168, L3 and L4)

Tasks in the 2026-07-28 Tasks extension now belong to the token that created
them. `tasks/get`, `tasks/update` and `tasks/cancel` compare `record.tokenId`
with the caller token (or the operator/admin session) and return the same
`-32602 Task not found` for a foreign task as for a missing one, so another
token cannot read, answer or cancel a task. Tasks created without a token
owner (`tokenId: null`) are accessible to the operator only. The console
`POST /api/tasks/:taskId/cancel` now requires `traces:write` instead of
`traces:read`; a non-admin token may cancel only its own task, while the
operator session cancels any task. `GET /api/tasks`, `task.finished`, the tool
list, TTL and task creation/restart are unchanged. Tests extend the existing
P5 Tasks suite in `console/tests/self-improvement.test.ts`; docs updated in
`console/docs/operator-runbook.md` section 33; proof in
`console/docs/proof/r168-tasks-owner-and-cancel-scope.md`. Version stays
0.1.72, 378 tools in 52 groups, 88 suites, no new dependency.

### Whole-file store quarantine (R163, L2)

All whole-file JSON stores now use the R155 quarantine path instead of silently
resetting a damaged file: `readJsonStateFile` accepts an optional shape
validator and is wired into `policies.json`, `approvals.json`,
`budgets.json`, `workflows.json`, `apps.json`, `goals.json`, `tasks.json`,
`secrets.json`, `prompts.json`, `rag.json`, `graph.json`, `reflections.json`,
`orchestrator.json`, `evals.json`, `inference-providers.json`,
`collaborations.json`, `bridge.json`, events/webhooks files, and the remaining
state stores listed in `console/docs/state.md`. A corrupt file stays untouched,
its 0600 `.corrupt-<ts>` copy is in the shared quarantine registry, and
read/write returns the error naming the copy; `init()` still lets the console
start. `policies.json` and `approvals.json` no longer get defaults written over
corrupt bytes, and `budgets.json` / `workflows.json` no longer seed defaults
over damage. `state export` and backups still skip `.corrupt-*` and
`.quarantine/`. Docs updated in `console/docs/state.md` and
`console/docs/operator-runbook.md`; proof in
`console/docs/proof/r163-quarantine-all-stores.md`. No new suite (88), tool
(378/52), dependency or version change.

### Backup manifest, atomic rename and retention (R165, L4)

Backups from `state import --force` and `state restore` are now verifiable and
bounded. The backup is first copied into `state-backup-<time>.tmp-*`, then
`backup-manifest.json` is written with relative paths, sizes, SHA-256 hashes,
schema versions, creation time, source command and a manifest checksum. The
copy is verified against the source and the manifest, and only then renamed
atomically to `state-backup-<time>/`; a failed copy or verification removes the
temp folder and leaves no partial backup. `state restore` of a directory with a
manifest verifies the manifest checksum, every file size/hash/schema version
and the exact file list before staging, and rejects a corrupt manifest or a
changed file with a clear error and no change. Old raw backups without a
manifest still restore, but with a warning in the result and on stderr. After a
successful import/restore the newest 5 backups are kept by default, or
`--keep-backups N` (N >= 1); older backups are removed only after success
(never on a failed command or `--dry-run`), and the current restore source is
never removed. `state export`/backup still skip `state-backup-*` via
`excludedDirs`; `--dry-run` and quarantine R155/R163 behavior are unchanged.
Tests extend `console/tests/state.test.ts` and
`agent-env-mcp-server/scripts/state-cli.test.mjs` (still 88 suites); docs
updated in `console/docs/state.md` and `console/docs/operator-runbook.md`;
proof in `console/docs/proof/r165-backup-manifest-retention.md`. Version stays
0.1.72, 378 tools in 52 groups, no new dependency.

### Research round 17 (R160)

`console/docs/research/round17-2026-12.md` lists the prioritized gaps after
R155–R161, re-checked on `e3bf4b83` (R159 sampling/roots/subscriptions and R161
`state restore`/`excludedDirs` landed while this round was prepared; the
document does not repeat those closed gaps): R158 still emits the fields and
notification removed in MCP 2026-07-28 (`elicitationId`,
`notifications/elicitation/complete`); the R155 state quarantine still covers
only six stores, while policies, approvals, budgets and other whole-file JSON
stores silently reset corrupt files; `subscriptions/listen` acknowledges
`resourcesListChanged` but never sends `notifications/resources/list_changed`
(individual `resourceSubscriptions` notifications work after R159); raw
`state-backup-*` directories have no checksum manifest, retention or cleanup of
a partial backup (R161 `state restore` itself works); CIMD ignores HTTP cache
headers and rejects `private_key_jwt` documents. The document includes the Node
decision options for the startup/memory gate (L5 from round 16) with pros and
cons, without changing thresholds or tests, plus local probes and sources.
Proof in `console/docs/proof/r160-research-round17.md`; no product code, tool,
suite, dependency or version change.

### State restore and excludedDirs (R161, L4 completion)

`state restore <backupDir|archiveFile>` completes the backup/restore gap from
research round 16. It restores state from a `state-backup-<time>/` directory
(raw copy written by `state import --force`, or the `upgrade` backup whose
`state.json` is a checksummed archive) or from an export archive file. It uses
the same `state` file lock, hidden `.import-<time>/` staging, migration of the
staged copy, `state-backup-<time>/` backup of the current home and atomic
rename swap as `state import`, with rollback from the backup on a failed
rename. Archives are verified by checksum and schema; backup directories are
checked for JSON validity and schema versions before anything is written;
missing paths, a non-archive file, an empty backup folder, bad JSON or a newer
schema fail with a clear error and no change. `--dry-run` validates the source
and lists the files that would be restored and removed without writing. `events/`
is restored with the other state files; excluded directories are not read from
a backup folder; R155 quarantine (`.quarantine/`, `*.corrupt-*`) stays in the
home and is never replaced or removed; existing secrets stay when the source
has none; the CLI prints a `State restored from ...` confirmation line on
stderr next to the JSON result.

`state export`, `state verify`, the archive JSON and `state import` now expose
`excludedDirs`, derived from one `EXPORT_EXCLUDED_DIRS` constant that matches
the directories export skips (`.git`, `.import-*`, `.locks`, `.quarantine`,
`apps`, `artifacts`, `browser`, `databases`, `node_modules`, `sandbox`,
`snapshots`, `sources-cache`, `state-backup-*`, `test-runs`); `events/` is
state and is not in the list. Tests extend `console/tests/state.test.ts` and
`agent-env-mcp-server/scripts/state-cli.test.mjs` (still 88 suites); docs updated
in `console/docs/state.md` and `console/docs/operator-runbook.md`; proof in
`console/docs/proof/r161-state-restore-excluded-dirs.md`. Version stays 0.1.72,
378 tools in 52 groups, no new dependency.

### Resource list change notifications (R164, L3)

`subscriptions/listen` already acknowledged `resourcesListChanged: true`,
but the server never published `notifications/resources/list_changed` when a
dynamic resource appeared, was renamed or disappeared. The runtime now has an
`onResourceListChanged` callback: legacy calls
`server.sendResourceListChanged()` on the connected session, modern publishes
`{ kind: 'resources_list_changed' }` on the same per-token
`InMemoryServerEventBus` as `resource_updated`. The SDK listen router filters
by `resourcesListChanged`, so a listener without the flag or another token
gets nothing, and the list `ttlMs` is unchanged. Writes call it only when the
dynamic list changes (`memory_set` for a new key, `memory_delete`,
`skill_create`/`skill_delete`, `task_add`/`task_remove`,
`goal_create`/`goal_delete`, `handover_save`, `prompt_save`/`prompt_delete`,
`workflow_save`/`workflow_delete`); a content-only update sends only
`resources/updated`. Tests extend `console/tests/capability-gaps.test.ts`
(modern listen with and without the flag, same subscriptionId, another token
isolated, legacy list_changed, content update without list_changed; still 88
suites). Docs updated in `console/docs/client-compatibility.md` and
`console/docs/operator-runbook.md` section 50; proof in
`console/docs/proof/r164-resources-list-changed.md`. Version stays 0.1.72,
378 tools in 52 groups, no new dependency.

### URL-mode elicitation aligned with MCP 2026-07-28 (R162, L1)

MCP 2026-07-28 removed the `elicitationId` field from URL-mode
`elicitation/create` requests and the `notifications/elicitation/complete`
notification. The server now matches that contract: `urlElicitation` builds
`elicitation/create` with only `mode`, `message` and `url`; the signed
`requestState` alone binds a retry (`inputResponses.payment`) to the call.
The R158 tracker, tombstone, timeout timers, `completeUrlElicitation*`,
`urlElicitationIdFor`, `newUrlElicitationId`, `MrtrStatePayload.eid`,
`ELICITATION_COMPLETE_METHOD`, `urlElicitationSender`, the runtime hook and
the private SDK `_notificationViaCodec` patch are removed, so no private SDK
API is used. Retry with `inputResponses.payment`, re-call with `requestState`
and the `PAYMENT_REQUIRED` fallback for form-only, no-elicitation and unsafe
URLs stay unchanged. Tests in `console/tests/mcp-apps.test.ts` and
`console/tests/execution-security.test.ts` assert no `elicitationId` and no
completion notification on the stream; still 88 suites. Docs updated in
`console/docs/paid-tools.md` and `console/docs/operator-runbook.md` section
49; proof in `console/docs/proof/r162-elicitation-2026-07-28.md`. Version
stays 0.1.72, 378 tools in 52 groups, no new dependency.

### URL-mode elicitation completion notification (R158, L8)

`console/agent-env-mcp-server/src/lib/elicitation.ts` now gives every URL-mode
`elicitation/create` one `elicitationId` (`urlElicitationIdFor`; the paid flow
mints `el_...` with `newUrlElicitationId` and signs it into `requestState` as
`eid`). A small bounded tracker (256 entries, state TTL) records issued URL
elicitations and sends `notifications/elicitation/complete` with only
`{ elicitationId }` once for each elicitation: after an `accept` answer, after
`decline` or `cancel`, or on timeout. `runtime.ts` checks the answer before
policy and paid preflight, so the existing refusal/consent path and
`PAYMENT_REQUIRED` fallback stay unchanged; a client without
`capabilities.elicitation.url` is never tracked and gets no notification.
`console/agent-env-mcp-server/src/irreversible/mrtr.ts` carries the optional
`eid`, the notification constant and a narrow Server patch that lets this one
method pass the SDK 2.5.0 2026 era table to `ctx.mcpReq.notify` (other
notifications keep the SDK path). The notification contains no URL,
`requestState` or secret. Tests extend `console/tests/mcp-apps.test.ts` and
`console/tests/execution-security.test.ts` (accepted, declined/cancelled,
timeout, duplicate, no URL support; still 88 suites). Docs updated in
`console/docs/paid-tools.md` and `console/docs/operator-runbook.md` section 49;
proof in `console/docs/proof/r158-elicitation-complete.md`. Version stays
0.1.72, 378 tools in 52 groups, no new dependency, no `eval:agent-ux` change.

### File lock heartbeat and atomic events import (R157, L3 + L4)

The shared file lock in `console/agent-env-mcp-server/src/lib/lock.ts` no
longer removes a live lock after 15 s. Each lock file holds its owner (`pid`,
`ts`, `nonce`, `host`) and a heartbeat refreshes it every 5 s while the holder
runs. A lock is recovered only when its owner cannot be alive (dead pid, no
readable owner and old mtime, or an explicit `AGENT_ENV_LOCK_STALE_MS`);
recovery renames the stale file, checks the same nonce, writes an audit line to
`.locks/recovery.jsonl` and the log, and never deletes a lock that a new owner
created in the meantime. Release removes only this process's lock (nonce
match), so a foreign lock stays. Waiting past `timeoutMs` returns a readable
`LOCK_TIMEOUT` error with the lock name and owner instead of deleting the
lock. The standalone package's `withLock` uses the same owner, heartbeat, dead-owner
recovery and release rules for its `mkdir` lock.

`state import` now keeps all state files, including `events/` history
(`events.json`, `watches.json`, `webhooks.json`, `events.jsonl`), under the
`state` file lock. It stages and migrates the archive in a hidden
`.import-<time>/` directory, writes the backup, and moves files into place
with atomic renames; a failure before the swap leaves every file in the home
unchanged and a failed rename rolls back from the backup. Schema migration and
`state verify` now scan `events/` JSON and JSONL files, so a newer schema in
`events/` refuses the home with `SchemaTooNewError` and keeps its bytes. R155
quarantine copies and `.quarantine/` stay out of the archive and stay in the
home during `state import --force`. Tests extend `console/tests/state.test.ts`
and `agent-env-mcp-server/scripts/state-cli.test.mjs` in the existing suites;
docs updated in `console/docs/state.md` and `console/docs/operator-runbook.md`;
proof in `console/docs/proof/r157-lock-heartbeat-import-events.md`. Version
stays 0.1.72, 378 tools in 52 groups, 88 suites, no new dependency.
### Client sampling, roots and resource subscriptions (R159, L7)

The server now handles the client side of MCP without changing `tools/list`
(378 tools in 52 groups) or adding a dependency. `console/agent-env-mcp-server/src/lib/client-roots.ts`
stores per-session client roots from `roots/list` (2025-era sessions ask after
`initialize` and on `notifications/roots/list_changed`; only existing absolute
`file://` directories, max 20); `tools/workspace.ts` tries `AGENT_ENV_WORKSPACE_DIR`
first and then client roots, with the configured workspace as fallback.
`lib/resource-subscriptions.ts` maps successful write tools to dynamic resource
URIs; `resources.ts`/`runtime.ts` advertise `resources.subscribe: true` and
answer legacy `resources/subscribe`/`resources/unsubscribe` with
`notifications/resources/updated` per session, while `console/server.ts` shares
an `InMemoryServerEventBus` per caller token for modern `subscriptions/listen`;
stable `agentenv://setup`, `manual`, `playbooks*`, `profiles` and `ui://*` are
rejected with `-32602` and notifications carry only the URI. `lib/client-sampling.ts`
adds opt-in `ai_complete` fallback to `sampling/createMessage` only with
`AGENT_ENV_SAMPLING_ENABLED=1`: client consent, no tools (no loop), redacted
prompt/system/output, 24k/4k/1024 caps and a 30 s timeout; legacy uses the push
API and 2026-07-28 returns `input_required` with an embedded sampling request;
without the capability or with the flag off the existing provider error stays.
Tests extend `console/tests/capability-gaps.test.ts`; docs updated in
`console/docs/client-compatibility.md`, `console/README.md` and
`console/docs/operator-runbook.md` section 50; proof in
`console/docs/proof/r159-sampling-roots-subscriptions.md`. Version stays
0.1.72.

### Standalone package setup recipe and resource (R156)

The canonical `buildSetupRecipe` and server identity now live in the standalone
package (`agent-env-mcp-server/src/lib/setup-recipe.ts` and
`server-identity.ts`); the console mirror files re-export them, so the Server
Card `_meta["io.github.LukaszZAtos/setup"]`, `GET /.well-known/mcp-setup.json`
and both `agentenv://setup` resources use one implementation. The root
`agent-env-mcp-server` registers `agentenv://setup` in `resources/list` and
`resources/read` with the same shape (`version: 1`, `server`, `headers`,
`auth`, `profile`, `resources`, `next`), base URL from `APP_URL` or
`AGENT_ENV_DEPLOY_URL` (default `https://mcp.zielu.uk`) and its own `0.2.0`
version from config; no token, tool list or host names. README (repo root and
package) and `docs/resources-and-prompts.md` name `GET
/.well-known/mcp-setup.json` and `agentenv://setup`; `console/docs/self-setup.md`
points to the shared source. Tests extend the existing `scripts/smoke.mjs`;
no new tool (`378/52`), no dependency, version stays `0.1.72`, the package
stays `0.2.0` and nothing is published. Proof in
`console/docs/proof/r156-standalone-setup-resource.md`.

### State quarantine and enforced agent limits (R155, L1 + L2)

A corrupt whole-file JSON store is never read as empty and never overwritten by
an empty save. `console/agent-env-mcp-server/src/lib/json-store.ts` adds a shared
reader for `tokens.json`, `agents.json`, `sources.json`, `sandboxes.json`,
`dojo-schedules.json` and `runs.json`: a missing file keeps the old first-start
behaviour; invalid JSON or an unexpected root shape copies the file next to the
original as `<name>.corrupt-<timestamp>` (mode `0600`), adds it to the shared
quarantine registry (`env_overview.corrupt`, `byStore`) and logs store/file/copy
names only, then returns `State file "..." is corrupt (...)` with the copy path.
Token `verify` returns `null` on a corrupt file (no token passes), while
`list`/`create`/`revoke`, agent reads/writes and the other stores reject and
leave the original bytes intact; startup `init()` quarantines and keeps the
console reachable. `state export` skips `.quarantine/` and `*.corrupt-*` copies.
Agent Control Center limits `maxCostUsd` and `maxTasksPerDay` are now enforced
at `tools/call` for tokens carrying `agentId` (passed from `/mcp` auth through
`McpRequestState`), before read-only/authorization/paid preflight so a refusal
runs no handler and spends no paid budget. `agentLimitState` and `utcDayWindow`
in `console/agent-env-mcp-server/src/store/agent-control.ts` are pure: daily
counters come from the existing cost ledger (`recordedAt`) and runs
(`createdAt`/`updatedAt`) and reset at 00:00 UTC; `used >= limit` blocks; null
limits change nothing. The refusal is the R114 envelope (`code:
"AGENT_LIMIT_EXCEEDED"`, `reason: "cost_limit" | "task_limit"`, `retryable`,
`next_step`, `agentLimit: { kind, limit, used, day, resetsAt }`, own agent only,
no raw token); `agent_inbox`, `agent_command_ack` and `agent_command_result`
stay open, operator tokens without `agentId` are not blocked. Denials write a
trace (`error: "AGENT_LIMIT_EXCEEDED"`, `meta.agentLimit`) and an
`agents_updated` SSE event (`action: "limit_exceeded"`). `limitStatus` is
returned by `agent_get`, `agent_activity`, `agent_stats`, `agent_create`,
`agent_update` and REST `/api/agents` responses, and shown in the Agent Control
Center details with new texts in all six languages. Tests extend
`console/tests/state.test.ts`, `console/tests/agent-control-suite.ts` and
`console/tests/execution-security.test.ts` (still 88 suites); docs updated in
`console/docs/state.md`, `console/docs/operator-runbook.md` section 21 and
`console/README.md`; proof in
`console/docs/proof/r155-state-quarantine-agent-limits.md`. Version stays
0.1.72, 378 tools in 52 groups, no new dependency.

### Setup recipe link in the zero-config section (R154)

The `#zero-config` block in `#start` now names `GET /.well-known/mcp-setup.json`
(R144): one sentence in all six languages says the agent can fetch it without a
token to learn the connection recipe (`version`, `server`, `headers`, `auth`
with OAuth 2.1 and scope `mcp:call`, `profile`, `resources`, `next`; no tool
list, secrets or host names). The first `#start` step also names it next to
`/server-card`. A fourth copyable block shows
`curl -s https://mcp.zielu.uk/.well-known/mcp-setup.json`; the same line is in
`console/docs/self-setup.md`. No new image, no hero or gallery change, no
budget increase. Tests extend `console/tests/site-start-data.test.ts`. Version
stays 0.1.72, 378 tools in 52 groups; proof in
`console/docs/proof/r154-setup-recipe-on-site.md`, no publish, tag or force push.

### Research round 16: gaps after round 15 (R153)

Added `console/docs/research/round16-2026-12.md`, a Polish research document
that checks five areas after round 15: the Agent Control Center (it exists with
registry, per-agent tokens, activity, costs, commands and swarms, but the
`maxCostUsd` and `maxTasksPerDay` limits are stored and shown, never enforced),
data durability (state export/import, schema migration, locks, corrupt JSON: a
broken `tokens.json` or `agents.json` is silently read as empty and the next
write overwrites it; the file lock deletes a live lock after 15 s; import
writes file by file without a lock and migration skips `events/`), why the
startup/memory gate is flaky (thresholds measured on Node 24.22.1 with ~15%
headroom, gate runs on Node 22 on shared runners, single `VmRSS` sample before
GC, 20 ms poll step, median of 3 samples, and gate-integrity forbids a retry;
no threshold or test is changed), the standalone package, site, README and
registry gaps (`agentenv://setup` and the setup recipe exist only in the
console copy, the site still says the package is not on npm, the registry
entry still needs the owner's publish) and missing MCP 2025/2026 features
(sampling, client roots, resource subscriptions, `notifications/elicitation/complete`).
It records eight gaps L1-L8 with priority P1-P3, evidence (file:line), cost,
risk, acceptance criteria and dependencies, plus a recommendation to take L1
(corrupt-JSON quarantine) and L2 (enforce agent limits) as the next round.
Version stays 0.1.72, 378 tools in 52 groups, 88 suites; no application source,
test, dependency, registry or site file changed.

### Search-cost measurement and numeric next_step for `tool_search` (R152, L6)

`console/agent-env-mcp-server/src/store/usage-learning.ts` adds anonymous
per-session/window search-cost counters (`searchWindows`, keyed by
`sha256(sessionId).slice(0, 16)`, no raw query text): `searchCalls`,
`describeCalls`, `dispatchCalls`, `dispatchSuccesses`, `searchTokens` and
estimated `schemaSavedTokens` from the existing measured profile snapshot
(`MEASURED_SCHEMA_TOKENS`, `coding` minus `gateway`). The map has a 64-window
cap, the same 30-day TTL and 256 KB byte cap as the rest of the store. After a
successful `tool_search`, when a window has at least 3 searches without a
successful `tool_dispatch` or `searchTokens > schemaSavedTokens`, the result gets
one short `_meta.next_step` that suggests `?profile=coding` / `?profile=minimal`
or `tool_describe` instead of another search. The threshold uses numbers only
(no tool-id, query-text or tool-name rule); `tool_search` order, text body,
`structuredContent` and `tools/list` stay unchanged. Env: 
`AGENT_ENV_USAGE_SEARCH_HINT` (default on, `0` disables the hint),
`AGENT_ENV_USAGE_SEARCH_HINT_MIN_CALLS` (default 3),
`AGENT_ENV_USAGE_SEARCH_HINT_TOKEN_RATIO` (default 1);
`AGENT_ENV_USAGE_LEARNING=0` disables measurement and hint.
`usage_learning_report`/`GET /api/usage-learning` and `token_savings_report`
add a `searchOverhead` block with counts, ratios and percentages and a note that
it is a measurement, not ranking. Tests extend `console/tests/usage-learning.test.ts`
and `console/tests/agent-ux-gateway.test.ts` (still 88 suites). Docs updated in
`console/docs/usage-learning.md`, `console/docs/tool-discovery.md`,
`console/docs/operator-runbook.md` section 44 and proof in
`console/docs/proof/r152-tool-search-cost.md`. Version stays 0.1.72, no new tool,
no ranking change, no `eval:agent-ux` change, no publish, tag or force push.

### AI Catalog v0.9: publisher, version, card digest and Trust Manifest (R151, L5)

`console/src/server/server-card.ts` `buildAiCatalog` now emits the optional AI
Catalog v0.9 fields on the Server Card entry: `displayName`, `description`,
`version` (from `readProductVersion`), `publisher` (`identifier`
`https://github.com/LukaszZAtos/mcp-aio`, `displayName` `LukaszZAtos`, no
invented DID), and `digest` = `sha256:<hex>` over the exact bytes of
`GET /server-card` (the same card object serialized with `JSON.stringify`,
not the request-dependent catalog `_meta`). With R138 signing enabled
(`AGENT_ENV_SERVER_MANIFEST_SIGNING=1`) the entry also carries
`trustManifests` with `contributor`, `subject` (`identifier`, `type`,
`version`, `digest`) and the R138 Ed25519 fields (`manifestFormat`,
`toolsDigest`, `signature`, `keyId`, `algorithm`, `publicKeyPem`,
`publicKeyFingerprint`); with signing off the field is absent. The catalog
stays deterministic without `updatedAt`, so ETag/304 remain stable.
`console/agent-env-mcp-server/src/lib/server-identity.ts` adds
`AI_CATALOG_PUBLISHER` and `AI_CATALOG_HOST`. Tests extend the existing
`console/tests/server-card.test.ts` suite (still 88 suites): version equals the
product version, digest equals SHA-256 of the exact card bytes, publisher
fields, catalog ETag/304, no `trustManifests` when R138 is off, a verifiable
Trust Manifest when R138 is on, and no tool names or secrets. Docs updated in
`console/docs/server-card.md`, `console/docs/operator-runbook.md` section 38
and proof in `console/docs/proof/r151-ai-catalog-v09.md`. Version stays
0.1.72, 378 tools in 52 groups, no tool or ranking change, no publish, tag or
force push.
### Hermes Agent and the remaining config hosts in setup/doctor (R149, L3)

`SETUP_HOSTS` grows from 9 to 13: `claude-desktop`, `zed`, `continue` and
`hermes` (alias `hermes-agent`). `setup` detects the `hermes` command in `PATH`
or the config file/directory for these hosts, merges JSON (`mcpServers` for
Claude Desktop and Continue, `context_servers` for Zed) or Hermes YAML
(`~/.hermes/config.yaml`, `mcp_servers`) without losing other servers, keys or
comments, makes a 0600 backup and writes mode 0600. Unsupported inline YAML
mappings and tab indentation fail with a clear error instead of overwriting;
the YAML merge uses no new dependency. Hermes defaults to `auth: oauth`
(alternative `hermes mcp add mcp-aio --url ... --auth oauth` and `hermes mcp
login mcp-aio` appear only in `notes`; `setup` never runs the interactive
command). The token variant is explicit: `--auth token` (Hermes only; or
`--token-env VAR`) writes only `Authorization: Bearer ${AENV_TOKEN}` /
`${VAR}`, never a literal token; `config hermes --oauth` prints `auth: oauth`
by default and `config hermes --oauth --auth token` prints the header variant.
`doctor --host hermes|claude-desktop|zed|continue` reports entry, path, URL and
auth kind without printing secrets; `--oauth-client-id` remains required for
Copilot `client_credentials`, and secret arguments stay rejected. Hermes
profile files (`~/.hermes/profiles/...`) use `--config <path>`. Docs updated
in `console/docs/hosts/hermes.md`, new `claude-desktop.md`, `zed.md`,
`continue.md`, `hosts/README.md`, `doctor.md`, `console/README.md` and
`CHANGELOG.md`; tests extended only in existing `doctor-config.test.mjs` and
`verify-install.mjs` (88 suites unchanged). Version 0.1.72, 378 tools in 52
groups, no server runtime, `server.json`, registry, nightly, site or MCP Apps
changes. Proof: `console/docs/proof/r149-hosts-setup-doctor.md`.

### URL-mode elicitation for paid challenges (R150, L4)

`clientSupportsElicitationMode(ctx, 'form' | 'url')` in
`console/agent-env-mcp-server/src/irreversible/mrtr.ts` reads the 2026-07-28
capability object: `{}` is form only, `{ form: {}, url: {} }` supports both and
`{ url: {} }` is URL only; `clientSupportsElicitation` stays as a form-mode
wrapper so existing form reads and MRTR confirmations keep their behaviour.
`console/agent-env-mcp-server/src/lib/elicitation.ts` adds
`validateElicitationUrl` and `urlElicitation`: only `https:`, no userinfo, no
tokens, keys, passwords or other secret values in the query or fragment, and an
optional host allowlist from `AGENT_ENV_ELICITATION_URL_ALLOWED_HOSTS` (empty by
default, so every HTTPS host is allowed). The server never fetches the URL and
error messages never echo it. When a modern client declares
`capabilities.elicitation.url` and a provider 402/MPP/x402 challenge carries a
safe checkout or authorization URL (`url`, `checkoutUrl`/`checkout_url`,
`paymentUrl`/`payment_url`, `authorizationUrl`/`authorization_url`, or an
approval/verification URI), the paid guard answers `input_required` with one
`elicitation/create` in URL mode and a signed `requestState`; the existing
`PAYMENT_REQUIRED` payload stays in `structuredContent` with `autoPay: false`.
Clients without URL mode (form-only, no elicitation such as Hermes, or legacy)
keep `PAYMENT_REQUIRED` with textual `next_step`. An unsafe URL falls back with
a clear reason and is never shown. A resumed call after the user returns does
not assume payment: it runs the normal preflight and needs a fresh one-time
consent. `tool_dispatch` forwards `structuredContent` and `_meta` on
`input_required`, and receipts, traces and state never contain the challenge URL
or provider secrets. Docs updated in `console/docs/paid-tools.md`,
`console/docs/operator-runbook.md` section 49 and the R116 paragraph in
`console/README.md`. Tests extend existing `console/tests/mcp-apps.test.ts` and
`console/tests/execution-security.test.ts` (88 suites, no new suite). Version
stays 0.1.72, 378 tools in 52 groups; no new tool, publish, tag, force push,
`nightly` or site change. Proof: `console/docs/proof/r150-elicitation-url-mode.md`.

### Opt-in automatic update from GitHub every 12 h (R148)

`console/src/server/auto-update.ts` adds an opt-in updater for the Node/Docker
console and `/mcp` process. It is off by default; `AGENT_ENV_AUTO_UPDATE=1`
enables it, `AGENT_ENV_AUTO_UPDATE_INTERVAL_HOURS` sets the interval (12 h by
default), `AGENT_ENV_AUTO_UPDATE_DIR` sets the single writable directory
(default `$AGENT_ENV_HOME/auto-update`) and `AGENT_ENV_AUTO_UPDATE_BRANCH` sets
the branch (default `main`). It checks the fixed repository
`LukaszZAtos/mcp-aio` over HTTPS GitHub, downloads the SHA tarball, builds the
root and `console/`, tests the new server on a temporary port with
`GET /api/health`, atomically switches the `current` symlink and asks for a
graceful restart. The entrypoint restarts from `current` on exit code 75 and
rolls back to `previousSha` if a pending version exits before boot. Data in
`AGENT_ENV_HOME` is untouched; errors keep the previous version, write a
redacted reason to `state.json`, back off by one interval and stop after three
failed attempts for the same SHA. `GET /api/system/auto-update` (admin only)
and the Settings section show last check, found SHA, result and next check; new
strings are in all six languages. Tests extend the existing
`console/tests/restart-continuity.test.ts` suite (still 88 suites) with a mocked
GitHub and build: disabled does nothing, new SHA updates and restarts, same SHA
is idle, failed build/health rolls back without restart, backoff and the
three-attempt limit, and no secrets in state or logs. Docs:
`console/docs/auto-update.md`, `console/docs/operator-runbook.md` section 48
and proof in `console/docs/proof/r148-auto-update.md`. Version stays 0.1.72,
378 tools in 52 groups, no new tool, no publish, tag, force push, nightly or
site change.

### Console UI polish from skills and MCP audit (R147)

Applied the `ui-ux-pro-max`, `impeccable` and `design-taste-frontend` checks
(read outside the repo) and a direct MCP probe to the operator console without
changing the retro-terminal identity, the 8 themes, the 6 languages or the
compact layouts. The header route title now uses the short rail label
(`navShort.<id>`) with the full name in `title`, stays on one line at
<=1023 px, drops to the smaller heading size on phones, and the contextual
action shows from `xl`; the Agent State Sync trigger is an icon-only chip
until `2xl` (rev badge hidden on phones) and the header search placeholder is
the new short key `search.lists.placeholder` (`aria-label` unchanged). Added a
first-Tab skip link (`app.skipToMain`) that moves focus to `main#main`. Fixed
`/api/overview` to count unique tool names (378, was 381 because three tools
sit in two groups) and rewrote the five gateway meta-tool descriptions
(`tool_search`, `tool_describe`, `tool_dispatch`, `code_mode_exec`,
`submit_feedback`) in `console/agent-env-mcp-server/src/lib/tool-surface.ts` so
they name the right next step and alternative instead of `source_list` or
"modify state"; the seven-profile `tools/list` snapshot and the site's
`src/catalog-data.ts` are refreshed (900 entries). The out-of-band approvals disabled message no longer says the
list is not empty; it says the list is hidden while the feature is disabled,
in all six languages. Shortened several `navShort` labels (quality, learning,
skills/evals in DE/ES/FR) so no header title clips at 1440, 1024 or 391 px.
Extended `console/tests/feedback-view.test.ts` (88 suites stay) with R147
checks. Version stays 0.1.72, 378 tools in 52 groups, no new tool, feature,
dependency, publish, tag, force push or site change. Proof: 40 before/after
screenshots in `console/docs/proof/r147/` (1440/391, phosphor/paper, EN/PL),
0 axe violations across all 8 themes and the report
`console/docs/proof/r147-ui-polish.md`.

### Public `/.well-known/mcp-setup.json` recipe (R144)

Added `GET /.well-known/mcp-setup.json` in `console/server.ts` before the
`/.well-known/*` 404 fallback. The document is built from one shared pure
function (`console/agent-env-mcp-server/src/lib/setup-recipe.ts`) using the
same identity source as the Server Card and the request base URL. It carries
`version: 1`, `server` (`name`, `version`, `endpoint` with `?profile=gateway`,
`transport`), `headers`, `auth` (OAuth 2.1, `resource_metadata`,
`scope`/`defaultScope` = `mcp:call`, `scopes` `call`/`write`,
`adminByDefault: false`, fallback `bearerHeader`), `profile`, `resources`
(`agentenv://setup`, `agentenv://manual`) and `next` steps for the agent. It
has no tool list, secrets or host names, so repeated GETs are byte-identical.
It uses the same HTTP contract as the card and catalog: `Accept`/`406`,
`ETag`/`304`, `Cache-Control: public, max-age=3600`, CORS and `OPTIONS 204`.
The Server Card now has `_meta["io.github.LukaszZAtos/setup"]` =
`{ url, version: 1 }` without a new top-level field, and the schema still
validates. The 401 `remediation.url` from R140 now resolves to this document.
The `agentenv://setup` resource returns the same recipe without network access
(using `APP_URL` or `AGENT_ENV_DEPLOY_URL`), is listed in `resources/list` and
is marked as a trusted repository resource. Tests extend the existing
`console/tests/server-card.test.ts` suite (same 88 suites): document shape,
ETag/304/406/CORS/OPTIONS, determinism, no tokens/tool names/host names, no
`admin` in the default scope, equality with the 401 `remediation.url`, the
card `_meta` pointer and `resources/read` of `agentenv://setup`. Docs updated
in `server-card.md`, `self-setup.md` and runbook section 38. Version stays
0.1.72, 378 tools in 52 groups, no publish, tag, force push or site change.
### Headless OAuth for the setup installer and host cards (R146, L2)

`setup` and `config copilot-cli` now support machine OAuth through
`--auth oauth|client-credentials` (default `oauth`, output unchanged) plus
`--oauth-client-id <id>` and `--oauth-scopes <spaces>` (default `mcp:call`;
`--headless` is an alias for `client-credentials` in config). For `copilot-cli`
with `client-credentials`, the installer writes `oauthGrantType:
"client_credentials"`, `oauthPublicClient: false`, `oauthScopes` and the public
`oauthClientId` into the JSON entry and forces a JSON merge even when `copilot`
is in `PATH`; `--apply` keeps other servers and makes a 0600 backup. The default
browser OAuth entry is unchanged. `setup` rejects `--oauth-client-secret`,
`--token`, `--header` and similar secret arguments without echoing the value,
pointing to the host keychain; only the public client id is written. For
`codex`, `claude-code` and `gemini-cli`, `--auth client-credentials` only adds
a `notes` line with the host login step (`codex mcp login
--oauth-client-registration auto|cimd|dcr`, `authServerMetadataUrl`, `/mcp
auth`) and writes no secret. Copilot CLI 1.0.124+ is needed for `oauthScopes`
(1.0.125+ keeps the connection on refresh). Docs in
`console/docs/hosts/copilot-cli.md`, `console/docs/hosts/README.md`,
`console/docs/doctor.md` and the env table in `console/README.md` describe
`AGENT_ENV_OAUTH_CLIENT_CREDENTIALS_ENABLED=1`, the `oauth-clients.json` client
(`client_secret_hash` or `jwks`, `scopes`), the keychain rule and the headless
`mcp:call` example. Tests extended in existing `doctor-config.test.mjs` and
`verify-install.mjs` (88 suites unchanged). Version stays 0.1.72, tools 378 in
52 groups; no server runtime, nightly, MCP Apps, site, `server.json` or registry
changes. Proof: `console/docs/proof/r146-installer-client-credentials.md`.
### DPoP for every OAuth grant and RFC 9207 `iss` (R145, L1 and L7)

`console/src/server/oauth.ts` now uses one shared DPoP check for all token
grants: `authorization_code`, `refresh_token`, `client_credentials` and the
ID-JAG exchanges. With `AGENT_ENV_OAUTH_DPOP_ENABLED=1`, a valid `DPoP` proof
on `POST /token` binds the issued access token to the RFC 7638 `jkt` in the
`TokenStore` record (`dpopJkt`) and answers with `token_type: "DPoP"`;
refresh records keep `dpopJkt` across rotation, reject a missing proof, a
different key or a replayed `jti`, and share the `dpopReplay` cache in
`oauth-state.json` across replicas. Without a proof all grants keep the
current Bearer behavior unless `AGENT_ENV_OAUTH_DPOP_REQUIRED=1`, which now
requires a proof on every grant and returns 400 `invalid_dpop_proof`.
`console/server.ts` returns 401 with `WWW-Authenticate: DPoP` and
`invalid_dpop_proof` when a bound token omits the proof or `ath`; a foreign
key stays `invalid_token`. No proof, JWK or token is logged or stored raw.

RFC 9207 `iss`: `authorizationServerMetadata` advertises
`authorization_response_iss_parameter_supported: true`, and every redirect to
a verified `redirect_uri` (success `code`+`state`, `access_denied`,
`invalid_request`, `invalid_scope`, `invalid_target`,
`unsupported_response_type`) carries `iss` equal to the issuer base without a
trailing slash, including behind `APP_URL`/`X-Forwarded-*`. An unverified
`redirect_uri` still renders an error page and never gets `iss`; `iss` is not
put in HTML or logs. R140 behavior (`scope`, `application_type`, one consent
screen, OAuth-first docs) is unchanged apart from documenting DPoP and `iss`.

Docs updated in `console/docs/operator-runbook.md` section 38,
`console/docs/hosts/README.md` and `console/README.md`; proof in
`console/docs/proof/r145-oauth-dpop-iss.md`. Tests extend the existing
`console/tests/oauth-discovery.test.ts` (same 88 suites): DPoP for the three
grants with client secret and `private_key_jwt`, bad proof, replay `jti`
across grants and replicas, wrong `htu`, missing `ath`, refresh key binding
and rotation, no raw token/proof in trace or state, metadata `iss`, success
and error redirects with `iss`, no `iss` for a bad redirect URI and proxy
consistency. Version stays 0.1.72, 378 tools in 52 groups; no new tool, no
publish, tag, force push or nightly change.

### Zero-config agent setup in `#start` (R141)

`#start` now opens with a zero-configuration block (`#zero-config` inside the
section, so the navigation, initial page and main JS budget do not change; main
JS stays at 100 kB of 100 kB). It explains what the agent does on its own
(first-connection `instructions` in `initialize`, the connection block in
`/server-card` and `/.well-known/ai-catalog.json`, `setup` with its dry-run
default and `--apply`, `doctor --host <id>`, and `next_step` on 401, 403 and
profile errors), what the human does (approve on the browser consent page;
fallback token with `mcp:call` in `AENV_TOKEN` or `~/.hermes/.env`), and gives
three copyable command blocks taken from the repository docs: the built
checkout `node dist/index.js setup --print --json`, `setup --host cursor
--apply --json` and `doctor --host cursor`; the console entry point
`node console/bin/entrypoint.mjs setup --print --json` and the Docker
`mcp-aio-console:ci setup --host cursor --apply --json` command; and
`hermes mcp add mcp-aio --url ...` plus `hermes mcp test mcp-aio`. The
unpublished npm package is not offered through `npx`; `setup` supports nine
hosts and Hermes Agent keeps its own CLI. `/.well-known/mcp-setup.json` is not
shipped in this repository (it exists only in the R132 research plan), so the
page does not promise it, and the R140 one-screen consent and 401
`scope="mcp:call"` changes are not described. The three `#start` steps and the
host note were rewritten in all six languages (EN, PL, DE, ES, FR, UK) to lead
with OAuth 2.1 and agent self-setup, matching `console/docs/self-setup.md` and
`console/docs/hosts/README.md`; the four host cards stay. Non-PL catalogs keep
no Polish diacritics. `console/tests/site-start-data.test.ts` checks the three
command blocks against the docs, no `npx`, the six-language copy, the rendered
block, copy buttons and keyboard access. Version stays 0.1.72, 378 tools and
52 groups, budgets and gates were not raised, and there was no publish, tag,
force push or nightly change. Browser proof is in
`console/docs/proof/zero-config.md`.
### Registry remote and AI Catalog visibility (R142, L8)

Added `remotes` to `agent-env-mcp-server/server.json`: one `streamable-http`
remote at `https://mcp.zielu.uk/mcp?profile=gateway`, the exact public gateway
endpoint used by the host docs. The `2025-12-11` schema allows the query string
and has no dedicated field for a Server Card or AI Catalog URL, so the entry
keeps that URL and documents how the registry's AI Catalog derives the card
from `remotes`; our own card and catalog remain at `https://mcp.zielu.uk/server-card`
and `https://mcp.zielu.uk/.well-known/ai-catalog.json`. There is no localhost,
private address, credential, header token or secret query parameter. The entry
is not published from this repository and the registry AI Catalog will show the
card only after the registry entry is published with this `remotes` field.

`agent-env-mcp-server/scripts/verify-registry.mjs` (existing suite, still 88)
now checks the remote type, public HTTPS URL, absence of credentials/local
addresses/secret parameters and the exact gateway URL offline. Added the manual
`npm run publish:registry` wrapper (`scripts/publish-registry.mjs`): requires
`mcp-publisher` v1.8.27 or newer, validates first, retries only the missing
package release failure (`package_version_not_found`, also called
`missing_package_release`), and passes `--skip-existing` only so the CLI accepts
an identical active version and still rejects changed content. No login, tag or
registry publish was run. Docs updated in `agent-env-mcp-server/docs/releasing.md`,
`agent-env-mcp-server/README.md`, `console/docs/discovery.md`, root `README.md`
and proof in `console/docs/proof/r142-registry-remote.md`. Version stays 0.1.72,
378 tools and 52 groups are unchanged; no server code changed.

### Tokenless OAuth entry with a narrow scope and one consent screen (R140)

`console/server.ts` now sends `WWW-Authenticate: Bearer
resource_metadata="<base>/.well-known/oauth-protected-resource",
scope="mcp:call"` on a 401 from `/mcp` and `/api/mcp/elevate`, and the 403
`insufficient_scope` challenge for write tools adds the same `resource_metadata`
next to `scope="mcp:write"`. The 401 `authorizationDenial` envelope carries an
OAuth hint and `remediation.url` = `<base>/.well-known/mcp-setup.json`; the
`MCP_SCOPE_ELEVATION_REQUIRED` envelope keeps pointing to
`POST /api/mcp/elevate`. `console/src/server/oauth.ts` validates the optional
RFC 7591 `application_type` in DCR (`native` only for HTTP loopback redirect
URIs, `web` only for HTTPS) while older clients that omit it stay accepted;
CIMD stays the default and DCR the fallback. The first connection now uses one
consent screen: client name and `client_id`, `redirect_uri`, requested scopes,
the operator passcode field and Approve/Deny; a correct passcode executes the
decision in the same `POST /oauth/login` (code or `access_denied`), a wrong
passcode returns 401 without a cookie, and an already signed-in operator still
sees the Approve/Deny page. `admin` is never added by the challenge and still
needs the explicit checkbox; the same-origin POST, CSRF/clickjacking headers,
rate limits and no automatic approval are unchanged. Host docs and runbook
section 38 describe OAuth first (one screen, scope `mcp:call`) with the token
as the fallback for hosts without OAuth. Tests extend the existing
`console/tests/oauth-discovery.test.ts` and `execution-security.test.ts` (same
88 suites): challenge scope, `application_type` native/web/absent, one-screen
approve/deny/wrong passcode/admin checkbox, 401 after deny/revocation and the
read-only `mcp:call` token on `gateway`. Version stays 0.1.72, 378 tools in 52
groups, no `MCP_SCOPES` or token-name change, no publish, tag or force push.

### Research round 15: new gaps and next steps (R143)

Added `console/docs/research/round15-2026-12.md`, a Polish research document
that checks the current MCP standard (2026-07-28 and the planned 2027-03-30
release with its SEPs), the MCP Registry and AI Catalog v0.9, the main hosts
(Copilot CLI headless OAuth, Claude Code, Codex, Gemini CLI, Hermes Agent and
MCP Apps support), security guidance and incidents from December 2026, and
cost research on `tool_search`. It records what is already implemented after
rounds 13 and 14 (R124, R125, R128, R131, R135, R136, R138, R139) and lists
seven new gaps L1-L7: DPoP for all OAuth grants, machine OAuth fields in the
host installer, Hermes and the remaining generator hosts in `setup`/`doctor`,
elicitation URL mode for paid 402 challenges, AI Catalog publisher/version/
digest/Trust Manifest, measured `tool_search` overhead with a non-ranking hint,
and RFC 9207 `iss` in authorization responses. Each gap has evidence with links
and access date 2026-12-17, files to change, cost, risk, acceptance criteria
and dependencies; R140, R141 and R142 stay out of scope. Version stays 0.1.72;
no server or console application source changed, tools stay at 378 in 52
groups, 88 suites and no new dependency was added.

### Hermes Agent host instructions and start card (R134)

Added Hermes Agent (Nous Research) as the seventh host in `#connect` and the
fourth card in `#start`. `src/connect-hosts-d.ts` holds the `hermes-agent` host
with two copyable options: `config` (the `mcp_servers` entry for
`~/.hermes/config.yaml`) and `cli` (`hermes mcp add`, `test`, `list`,
`configure`). `src/start-data.ts` exports the same two blocks in the Hermes
Agent card; `src/sections/Start.tsx` lays out the four cards in a two-column
grid from `md` so `#start` still fits 1024 px.

The YAML is the exact remote HTTP example from the Hermes Agent docs:
`mcp_servers.mcp-aio` with `url: "https://mcp.zielu.uk/mcp?profile=gateway"`
and `headers.Authorization: "Bearer ${AENV_TOKEN}"`. The token itself stays in
`~/.hermes/.env`; Hermes expands `${AENV_TOKEN}` and `${env:AENV_TOKEN}` from
the active profile's `.env`. `console/docs/hosts/hermes.md` was rewritten with
links to the official MCP, config reference, CLI and configuration docs and
covers the default Streamable HTTP transport (`transport: sse` only for legacy
SSE), CLI auth (`--auth header` stores `MCP_<NAME>_API_KEY` in `.env`,
`--auth oauth` plus `hermes mcp login`), `remove`, and the `enabled`, `timeout`,
`connect_timeout`, `tools.include` and `tools.exclude` keys. The hosts README
row links the same official docs.

All visible Hermes Agent copy is in the six i18n catalogs (EN, PL, DE, ES, FR,
UK), with the host count updated from six to seven and `hostsNote` mentioning
`~/.hermes/.env`; the product name is not translated and non-PL catalogs have
no Polish diacritics. `console/tests/site-start-data.test.ts` now checks the
seventh connect host and its two options, the fourth start card and six blocks,
the exact URL and YAML `${AENV_TOKEN}` placeholder with no raw token, both YAML
and CLI steps, official doc links, and localized Hermes copy in all six
languages. Version stays 0.1.72, 378 tools and 52 groups are unchanged, no
budget or gate threshold was raised, and there was no publish, tag or force
push. Browser proof is recorded in `console/docs/proof/hermes-agent.md`.

### Signed server manifest and tool definitions (R138, L7)

Added an optional Ed25519 signature over a versioned canonical JSON manifest
(`format: "mcp-aio.server-manifest.v1"`, canonical server name
`io.github.LukaszZAtos/agent-env`, product version and the existing
full-profile `toolsDigest`). It is off by default behind
`AGENT_ENV_SERVER_MANIFEST_SIGNING`; with the flag off `/server-card` and
`/.well-known/mcp-server` stay byte-for-byte as before (no signature fields,
no `toolsDigest`). When on, both documents publish the same fields:
`manifestFormat`, `toolsDigest`, `signature`, `keyId`, `algorithm`
(`Ed25519`), `publicKeyPem` and `publicKeyFingerprint`. The signer is the
existing encrypted Ed25519 snapshot/audit key (`SnapshotStore.signCanonicalPayload`,
no second key system); the private key never enters the repo, responses or
logs, and a signing failure returns `500 {"error":"manifest_signing_failed"}`
without details. The `toolsDigest` hash and tool count are unchanged, no new
tool is added (378 tools in 52 groups), and the server does not enforce any
new protocol requirement. The docs (`console/docs/server-card.md`, runbook
section 38 and section 20) describe an optional client/agent “strict” mode:
pin a trusted key out of band, reject a manifest without a valid signature,
and ask for consent again after a `toolsDigest` change; it is explicitly not
an MCP requirement and refers to SEP-3140 as a proposal only. Tests extended
in the existing `console/tests/server-card.test.ts` suite (88 suites, no new
suite): valid and invalid signatures in both documents, digest equality with
`server/discover` profile `full`, description change changing the digest and
invalidating an old signature, absence of signature fields with the flag off,
and no private key material in documents or captured logs. Version stays
0.1.72; no publish, tag, force push, lint-rule or ranking change. The full
suite also needed two test-only stability touches unrelated to R138 behaviour:
`console/package.json` now has a `typecheck` alias (`tsc --noEmit`, same as
`lint`) so the documented gate command works, and the existing
`console/tests/restart-continuity.test.ts` cleanup passes `maxRetries` to
recursive `rm` so a background writer finishing right after `close()` cannot
fail the run with `ENOTEMPTY`.

### Host-aware setup installer (R139)

`agent-env-mcp-server/src/setup-installer.ts` adds the `setup` command to the
CLI: `--host <claude-code|codex|cursor|vscode|windsurf|gemini-cli|copilot-cli|goose|inspector>`,
or detection from commands (`claude`, `codex`, `gemini`, `copilot`, `goose`,
`code`) and explicit config paths; no host gives `--print --json` candidates.
Dry-run is the default, `--apply`/`--write` writes, `--scope project|user`,
`--profile gateway` is the default and `--url` must be public https. CLI hosts
use only their documented commands with a command-exists check; file hosts merge
JSON/TOML/YAML and keep other servers and keys/comments. It recognizes
`mcp-aio` and the older `agent-env` entry without duplicating it, keeps a 0600
backup and writes atomically, uses no `sudo`, never guesses the Windsurf path,
and never accepts or writes a token value (the token variant is an environment
reference or `${input:...}`). `config-snippets.ts` and `hostconfig.ts` use the
canonical name `mcp-aio`, cover all 13 hosts and add the remote URL + OAuth
variant beside local stdio. `doctor --host` reports whether the chosen config
has the entry and whether the endpoint answers without printing headers or
secrets. README, host docs, doctor docs, and the console entrypoint route
`setup`; commands that need the npm release are marked and the checkout/Docker
paths are documented. Tests extend `doctor-config.test.mjs`, `verify-install.mjs`
and console tests without a new suite. Version stays 0.1.72; no tool added (378
tools in 52 groups).


### Localized hero console captures in six languages (R133)

The hero screenshot under the heading now comes from a capture in the active
page language (EN, PL, DE, ES, FR, UK) instead of one shared Polish image.
`scripts/capture-hero.mjs` builds the local console client, starts
`console/server.ts` in demo mode on a loopback port, signs in, opens
`?lang=<lang>&view=overview` in the phosphor theme at 1440x900 with device
scale 2 (2880x1800 PNG) and checks the rendered console before every shot:
`html lang`, the localized overview navigation label, heading, group table
headers and rows, the current console version 0.1.72, 378 distinct tools in
52 groups (the overview KPI counts 381 group entries because three tools sit
in two groups), phosphor theme, and no Polish diacritics outside PL. The six
sources live in `public/images/hero/console-overview-<lang>.png`; a manifest
with checksums, bytes, dimensions, version, facts and languages is generated
in `src/hero.generated.json`. The old shared `public/images/console-overview.png`
and the shared `resp/console-overview-<width>.*` steps are removed; there is
no fallback to Polish or any other language.

`scripts/responsive-images.mjs` now writes the six language sets to
`public/images/resp/`: WebP at 640/1280 and AVIF at 640/960/1280/1920 for each
language, with parallel AVIF encoding and cleanup of stale files.
`scripts/copy-images.mjs` keeps only the six hero sources, `scripts/postbuild.mjs`
removes PNGs recursively (including `images/hero/`), and `scripts/og-image.mjs`
builds the 1200x630 sharing card from the English capture for the default root.
`src/content.ts` lists the six `CONSOLE_SHOTS` entries with `SHOT_LANGS`,
`HERO_AVIF_WIDTHS` and `HERO_BASE`; `src/sections/Hero.tsx` renders only the
capture for the active language and remounts the `Shot` with `key={lang}`, so
switching language never leaves the previous language's image in place. Alt
text and captions stay in the existing six i18n catalogs.

`index.html` preloads the English AVIF set through `id="hero-preload"`;
the Worker's `localizeHtml` swaps that `imagesrcset` for `?lang=de|es|fr|uk|pl`,
and `applyMeta` in `src/i18n/index.tsx` swaps it when the header/switcher changes
language. Boot still waits for the selected locale chunk before React renders,
so no wrong-language hero flashes; the page requests only its own language's
hero files. `scripts/check-images.mjs` verifies the hero manifest against
`console/package.json` and `src/facts.ts`, each source PNG's SHA-256, byte size
and 2880x1800 dimensions, all six languages in `src/content.ts`, every WebP and
AVIF step in `dist/client/images/resp`, the absence of any shared fallback
file, and that the built `index.html` preload names only English. It still
checks all 186 gallery shots and 372 WebP files. `scripts/check-budget.mjs`
counts the page image budget per language (that language's hero set + OG image)
instead of summing all six languages; thresholds are unchanged. Final page
images are EN 486.2, PL 489.3, DE 490.0, ES 494.9, FR 493.8, UK 490.9 kB of
1200 kB; main JS is 100.0/100 kB gzip (102386 of 102400 bytes), EN page
112.2/120 kB, PL page 126.7/155 kB, and the gallery budgets are unchanged.

`console/tests/site-gallery-data.test.ts` was extended (same 88 suites, no new
suite): it reads the hero manifest and the six source PNGs (dimensions, bytes,
checksum uniqueness), checks `CONSOLE_SHOTS`, renders `Hero` in JSDOM for all
six languages (language-specific WebP/AVIF srcsets, no cross-language file,
localized alt/caption, no Polish diacritics outside PL), verifies `applyMeta`
swaps the preload srcset, and calls the real Worker asset handler for every
language to check localized HTML preload and `Content-Language`. Browser proof: 18/18 language
and width cases (1440/391/320), axe-core 0 violations, 0 px overflow and 0
console errors, plus EN/DE/UK hero screenshots in `console/docs/proof/`; details
in `console/docs/proof/hero-i18n-a11y.md`. Version stays 0.1.72, tools 378/52,
no server or console application source changed, no budget or gate threshold
was raised, and there was no publish, tag or force push.

### Consolidated nightly browser visual regression (R137)

Ported the browser visual diff, baseline storage, DevTools snapshot and extended browser actions from `nightly` into the console browser engine and tools. All new REST routes and the 12 MCP tools (`browser_history`, `browser_hover`, `browser_select`, `browser_press_key`, `browser_scroll`, `browser_wait_for`, `browser_viewport`, `browser_extract`, `browser_devtools_logs`, `browser_macro_run`, `browser_visual_baseline`, `browser_visual_diff`) are enabled only with `AGENT_ENV_EXTENDED_BROWSER=1`. Default tool count stays 378 in 52 groups and the console views, styles, languages and version stay unchanged. Added URL safety checks for loopback, private networks and metadata addresses, bounded PNG comparison, validated baseline names and restricted routes to existing scopes. Tests: existing tool-surface, self-improvement and output/OTel suites pass. No new dependency.
### OAuth Client Credentials for machine clients (R136)

Added opt-in `grant_type=client_credentials` (RFC 6749 §4.4) behind
`AGENT_ENV_OAUTH_CLIENT_CREDENTIALS_ENABLED` (default `0`, so `/token` returns
`unsupported_grant_type` and metadata stays unchanged). With the flag set to
`1`, metadata adds `client_credentials` and advertises `client_secret_basic`,
`client_secret_post` and `private_key_jwt`. Machine clients are entries in
`oauth-clients.json` with `client_id`, optional `client_name`,
`token_endpoint_auth_method`, `client_secret_hash` (SHA-256 hex only, never a
raw secret), or public `jwks`, optional `scopes` (default `["mcp:call"]`;
`admin` only when listed explicitly), `enabled` and optional `resource`.
`private_key_jwt` verifies ES256/RS256 assertions (`iss`/`sub`=`client_id`,
`aud`=issuer, `exp`, single-use `jti` in the shared `oauth-state.json`
`clientAssertionReplay` category). No user consent is needed; `resource` must
be `<base>/mcp`, `scope` can only narrow the entry scopes, bad secrets/keys and
disabled or unknown clients return 401 `invalid_client`. Tokens are ordinary
`TokenStore` records (`client_credentials:<client_id>` label) with TTL from
`AGENT_ENV_OAUTH_ACCESS_TOKEN_TTL_SECONDS` and no `refresh_token`; `/oauth/revoke`
and `DELETE /api/tokens/:id` revoke them. Every attempt writes
`oauth_client_credentials` to the trace with a 16-char client id hash, result,
reason, method and scopes, without secrets, assertions or tokens.
`tests/oauth-discovery.test.ts` was extended (same suite count) with flag off,
basic/post/private_key_jwt success and failures, scope narrowing, wrong
resource, disabled/wrong-secret clients, TTL, token revocation, two replicas,
JWT `jti` replay across replicas and leak checks. Version stays 0.1.72, tools
378/52; ranking and the site are unchanged.

### Research round 14: self-installation and host self-configuration plan (R132)

Added `console/docs/research/round14-2026-12.md`, a Polish research document
for Lukas's goal that an agent configures MCP-AIO without human setup work. It
records what the 2026 MCP standard and official host documentation say about
`initialize.instructions`, `server/discover`, Server Card and
`/.well-known/ai-catalog.json`, host CLI commands and config files, and OAuth
2.1 with DCR/CIMD. It also records the current repository state: `MANUAL_SUMMARY`
is already sent as `instructions` in `initialize` and `server/discover` but is
an operating manual, not a registration recipe; the card and catalog have no
setup pointer; `config <host>` emits local stdio snippets for seven hosts and
not remote OAuth; the package README says `npx agent-env-mcp-server` is not on
npm yet; the OAuth 401 challenge lacks a narrow `scope` while PRM lists
`admin`. The document ends with ordered P2/P3/P4 work, files to change, risks
and what is deliberately out of scope. Version stays 0.1.72; no server or
console application source changed, tools stay at 378 in 52 groups.

### Self-setup for AI agents (R135)

The server now tells an agent how to connect without a human reading docs
first. `initialize` and `server/discover` `instructions` open with a short
English first-connection recipe (profile `gateway`, OAuth 2.1 with DCR/CIMD
through `/.well-known/oauth-protected-resource` or `Authorization: Bearer
<token>`, `tool_search` before any tool lookup, `submit_feedback` when
something is missing); the rest of `MANUAL_SUMMARY` was shortened so the size
stays 247 tokens (limit 400, growth 87/90, baseline 160). `/server-card` and
`/.well-known/ai-catalog.json` add the same facts in
`_meta["io.github.LukaszZAtos/agent-env/connection"]` (`mcpUrl`, `mcpPath`,
`recommendedProfile`, `authMethods`, `oauth`, `bearer`, `startUrl`,
`readmeUrl`). First-contact errors keep the R114 envelope, codes and fields,
and add `next_step`: 401 missing/invalid token and scope (via `authDenial`),
unknown `?profile=` is now a 400 JSON-RPC error with `PROFILE_UNKNOWN` instead
of a silent fallback to `full`, a direct `tools/call` outside the profile
returns `TOOL_NOT_IN_PROFILE` with `tool_search`, and `tool_dispatch` with an
out-of-profile target keeps its `TOOL_ERROR` body and `Token Policy Ceiling`
text and gains `next_step`. `config hermes` adds Hermes Agent
(`~/.hermes/config.yaml`, `mcp_servers`, remote `url` and
`Authorization: Bearer ${AENV_TOKEN}`) as the eighth host; the other seven JSON
snippets are unchanged. Docs: `docs/self-setup.md`, `docs/hosts/hermes.md`,
`docs/doctor.md`, `docs/hosts/README.md`, `docs/server-card.md`; proof in
`docs/proof/r135-self-setup.md`. No new tool (378/52), no new dependency, no
new suite (88); version stays 0.1.72.

### Rate limiting of `tools/call` per token and per tool (R125, L2)

Added an in-process token-bucket limiter for MCP `tools/call`. Each token has a
global bucket and each `(token, tool)` pair has its own bucket; the key uses the
token id or a short credential hash, never a raw token. The limiter is on by
default with safe values and four switches:
`AGENT_ENV_TOOLS_RATE_LIMIT_ENABLED=1`,
`AGENT_ENV_TOOLS_RATE_LIMIT_BURST=600`,
`AGENT_ENV_TOOLS_RATE_LIMIT_PER_MINUTE=1200` and
`AGENT_ENV_TOOLS_RATE_LIMIT_PER_TOOL_PER_MINUTE=300`; a bucket capacity is capped
by both the burst and its per-minute rate. Idle buckets expire after 10 minutes
and the map is capped at 10,000 entries. A call over the limit returns HTTP 429
with `Retry-After` in whole seconds and the R114 denial envelope
(`code: "RATE_LIMITED"`, `reason: "rate_limited"`, `retryable: true`,
`retryAfterMs`, `retryAfterSeconds`) in both `structuredContent` and `_meta`,
with `isError: true` and the stable code in the text body. The limiter runs
before read-only, authorization and paid preflight, so no handler runs and no
paid budget is spent; a refused call also consumes no bucket token. `tools/list`
and `resources/read` are outside the limiter, and OAuth, feedback and event
limits stay unchanged. Denials write a trace event with `error: "RATE_LIMITED"`
and `meta.rateLimit` (tool, token id or hash, retry time, scope, result), never
arguments or secrets, plus a warning structured log. The server benchmark
(`scripts/bench-server.mts`) disables the limiter with
`AGENT_ENV_TOOLS_RATE_LIMIT_ENABLED=0` because it sends over 900 calls to one
tool in seconds. `OAuth` and existing
limits are untouched. Covered by the limiter unit test and HTTP test in
`tests/execution-security.test.ts` and the paid-budget test in
`tests/token-budget.test.ts`; no new suite (88). Version stays 0.1.72, tools
378/52, ranking and R78 limits unchanged. `/api/health` has no counters, so no
health field was added.
### OAuth token lifecycle: TTL, rotating refresh and revocation (R131)

Added an explicit access token TTL for `authorization_code` exchange:
`AGENT_ENV_OAUTH_ACCESS_TOKEN_TTL_SECONDS` (default 3600 s) sets `expires_in`
and expired tokens are rejected; operator tokens created with `POST /api/tokens`
stay unchanged. Added opt-in `grant_type=refresh_token` behind
`AGENT_ENV_OAUTH_REFRESH_ENABLED` (default `0`, so existing metadata and clients
are unchanged); when enabled, metadata advertises `refresh_token` and the code
exchange returns a high-entropy `rt_` token. Refresh is bound to `client_id`,
`resource` and a subset of the original scopes, rotates on every use, and
replaying an old token revokes the whole family and its TokenStore access
tokens. Only `sha256(refresh_token)` plus family metadata is stored in
`oauth-state.json` (`refreshTokens` category, TTL
`AGENT_ENV_OAUTH_REFRESH_TOKEN_TTL_SECONDS`, default 30 days, cap 2000, same
`withLock`/atomic write as R115). Added RFC 7009 `POST /oauth/revoke`
(`client_id` + `token`; unknown or mismatched tokens always 200, missing fields
400 `invalid_request`, `Cache-Control: no-store`) and `revocation_endpoint` in
AS metadata. Revoking a token in `TokenStore`, rotating/revoking agent tokens
and console logout also revoke linked refresh families; OAuth errors and traces
never contain raw tokens. `tests/oauth-discovery.test.ts` was extended (same
suite count) with TTL, refresh happy path/rotation/replay, client/resource/scope
binding, two replica processes sharing one home (sequential and racing), RFC
7009 revoke, TokenStore revoke, console logout and token-leak checks. Version
stays 0.1.72, tools 378/52; ranking is unchanged.

### Per-caller usage learning and ranking stability (R127)

Added `AGENT_ENV_USAGE_LEARNING_SCOPE=global|caller` (default `global`, no
behavior change) to `UsageLearningStore`. In `caller` mode, ranking, pins and
`next_likely` transitions live per caller in `usage-learning-callers.json`
(derived from `AGENT_ENV_USAGE_LEARNING_FILE` as `<base>-callers.json`) under
the key `sha256(tokenId)` (or `sha256(callerId)` for tokens without a record
id); raw tokens are never written to either file. A caller uses the global
ranking until one tool reaches 5 calls in its space
(`AGENT_ENV_USAGE_LEARNING_WARMUP_OBSERVATIONS`), then uses its own boosts,
query-class weights, pins (max 5 per space) and hints. Added
`AGENT_ENV_USAGE_LEARNING_MAX_CALLERS` (default 32) with LRU eviction of the
oldest space, per-space 30-day TTL and 256 KB byte cap. Gateway `tools/list`
(4 entries) and the prompt prefix are unchanged; only `tool_search` ranking and
`_meta.next_likely` change, and only in `caller` mode. `tests/usage-learning.test.ts`
was extended (no new suite) with A/B isolation, warmup fallback, global vs
caller, LRU eviction, per-space cap, restart persistence, per-caller hints and
no-raw-token checks. Version stays 0.1.72, tools 378/52; `eval:agent-ux` and
control1–12 are unchanged.

### Transport hardening and DPoP card on the product page (R129)

Added a compact card next to the R121 authorization card in the `#security`
section of the root site. It documents the R124 checks (`POST /mcp` accepts
only `application/json`, otherwise `415 UNSUPPORTED_MEDIA_TYPE`; `Host` is
validated before `Origin` and authentication with `421 HOST_REQUIRED` or
`HOST_NOT_ALLOWED`, loopback and configured hosts only, `X-Forwarded-Host`
not trusted, extra hosts from `AGENT_ENV_HTTP_ALLOWED_HOSTS`) and the R122
DPoP binding for ID-JAG tokens (`cnf.jkt`, `token_type: "DPoP"`, 401
`WWW-Authenticate: DPoP`, `oauth_dpop`; off by default with
`AGENT_ENV_OAUTH_DPOP_ENABLED=0` and `AGENT_ENV_OAUTH_DPOP_REQUIRED=0`; Bearer
tokens keep working). The card shows five error rows and a six-row DPoP
environment table with defaults `0`, `0`, `300`, `30`, `300`, `4096` from the
runbook and hosts README. Copy is in `src/i18n/copy/lazy-{en,pl,de,es,fr,uk}.ts`,
facts in `src/transport-data.ts`, rendering in `src/sections/Control.tsx`.
`console/tests/site-start-data.test.ts` was extended (no new suite, still 88)
to tie every row to the repository docs and source and render the card in all
six languages; screenshots are `console/docs/proof/transport-security-pl-1440.png`
and `-375.png` with notes in `console/docs/proof/transport-security-a11y.md`.
Version stays 0.1.72; no server or console application source changed, tools
stay at 378 in 52 groups, and no budget or gate threshold changed.
### Cache hints on `resources/read` and `serverInfo` in tool `_meta` (R128, L3)

`resources/read` in the 2026-07-28 era now returns `ttlMs` and `cacheScope`.
Static public documentation (`agentenv://manual`, `agentenv://playbooks` and the
book template) is `{ ttlMs: 30000, cacheScope: "public" }`; the manual test
compares the body byte-for-byte with the `MANUAL` constant, so no token or
workspace data is present. The static profile catalog (`agentenv://profiles`)
is 30 s `private`; every dynamic or caller-scoped resource (memory notes,
skills, RAG, workflows, providers, prompts, tasks, handovers, orchestrator,
policies, goals, resume and every artifact board/slice/content resource) is
`{ ttlMs: 0, cacheScope: "private" }`. Hints are set in
`agent-env-mcp-server/src/resources.ts` (`RESOURCE_CACHE_HINTS`,
`DEFAULT_RESOURCE_CACHE_HINT`) and passed to the SDK as a resource `cacheHint`;
they do not leak into `resources/list` metadata.

Modern tool results carry `_meta["io.modelcontextprotocol/serverInfo"]` built
from `server-identity.ts` (`serverInfoMeta`, `attachServerInfoMeta`), merged
with the existing keys so R114 `authorizationDenial` and R63 `next_likely` are
never overwritten. Legacy results keep their old shape: no cache hints and no
`serverInfo`. `input_required` and MRTR retry results are not cached: they have
no `ttlMs`, `cacheScope` or `next_likely`. Covered in
`tests/transport-conformance.test.ts` (modern/legacy `resources/read` manual and
`tools/call`), `tests/large-results.test.ts` (artifact board/slice/content are
0/private and carry `serverInfo`), `tests/execution-security.test.ts` (MRTR
`input_required` and R114 merge) and `tests/usage-learning.test.ts` (R63 merge).
Version stays 0.1.72, tools stay 378 in 52 groups, ranking is unchanged, and no
environment variable was added.

The full suite also needed a test-only stabilisation in
`tests/deliveries-view.test.ts`: a 30 ms settle before the existing focus
assertion, because the replay dialog focuses the button in an effect timer
that can run after `act` returns (on failure the assertion inspected JSDOM
nodes until the process was killed). No product behaviour changed there.
### End of hardcoded console text (R130)

Audited all 103 UI files in `console/src/` (views, navigation and shared
components, error states, `aria-label`, `title`, `placeholder`, `alt`, dialog
copy, dates/numbers, page headers and document title) for user-visible text
written directly in code. Moved 139 new `r130.*` keys into the six-language
catalog (PL, EN, DE, ES, FR, UK): 7,589 keys total after removing six unused
entries, `i18n:gate` OK with 96
allowlisted texts and two allowlisted paths (R130 retired 39 entries, from 133
to 94 texts and one path; parallel R137 added two text entries and one path).
The new keys cover
Polish `np.` placeholder examples, loading/action states (`Szukanie…`,
`Rejestrowanie…`, `Usuwanie…`, `Kolejkowanie…`, `Wzbogacanie…`,
`Diagnozowanie…`, `Renderowanie…`, `Podpisywanie…`, `Sprawdzanie…`,
`Resetowanie…`, `Archiwizowanie...`), priority/risk/policy/condition/status
select labels, Git file states, Cloudflare credential labels and placeholders,
Dojo/health/team/optimization/RAG/workspace fragments, and shared labels
(`Autorzy:`, `← Wstecz`, `Wygasa:`, `Zremediowano`, `warunek:`, `Od`,
`Recenzent`, `Misje`, `Agent / Workstream`, `Handoff`, `Producent →
Konsumenci`, digest headings). Technical identifiers, protocol/model names,
code samples and server API payloads stay verbatim. No behavior, layout, key
bindings, version (0.1.72), tool count (378/52) or theme count (8) changed.

`console/tests/feedback-view.test.ts` (existing suite, still 88) now checks
that every `r130.*` key exists in all six catalogs, that non-PL values carry no
Polish-only letters, that the retired allowlist entries stay gone, and that no
UI source file reintroduces a hardcoded `np.` placeholder, `member(s) ·` label
or `Zresetowane i ponowione` summary. Proof in
`console/docs/proof/r130-i18n.md` covers 5 touched views × 8 themes × 6
languages (240 axe scans) and 4 widths (120 checks) for overflow.

### Host header and JSON Content-Type validation on `/mcp` (R124)

`/mcp` now validates the `Host` header before `Origin`, authentication and
dispatch for POST, GET and DELETE in both protocol eras. A missing, empty or
duplicate `Host` returns `421` with `code: "HOST_REQUIRED"`; a foreign,
spoofed, malformed or DNS-rebinding `Host` returns `421` with
`code: "HOST_NOT_ALLOWED"` and a message that lists neither allowed hosts nor
internal addresses. Allowed hosts are loopback (`localhost`, `127.0.0.1`,
`[::1]` with any port), hosts from `AGENT_ENV_PUBLIC_URL`, `APP_URL`, the
configured deploy URL and `AGENT_ENV_MCP_ALLOWED_ORIGINS`, plus the new
comma-separated `AGENT_ENV_HTTP_ALLOWED_HOSTS`; `X-Forwarded-Host` is not
trusted. `POST /mcp` with a body must use `application/json` (parameters such
as `; charset=utf-8` are allowed); any other type or a missing type returns
`415` with a JSON problem body and `code: "UNSUPPORTED_MEDIA_TYPE"` before
authentication. Empty `POST`, `GET` and `DELETE` keep their existing statuses,
and `Origin` validation (403) is unchanged. Covered in section 1b of
`tests/transport-conformance.test.ts` using raw HTTP for `Host` edge cases;
`tests/host-smoke.test.ts` passes unchanged. Version stays 0.1.72, tools
378/52 and the R78 limits and ranking are unchanged.

### Gallery tile for the feedback review view (R126)

Added the seventh **New views** tile, `feedbackReview` ("Feedback agentów" /
"Agent feedback"), for the R117 `?view=feedback` review view, modelled on the
R118 deliveries tile. The six lazy language copy files (`lazy-{en,pl,de,es,fr,uk}.ts`)
carry `routeNames.feedbackReview` and `newViewDescriptions.feedbackReview`
plus the localized screenshot alt text, without Polish diacritics outside PL.
The copy stays within `console/docs/feedback.md`, `console/docs/untrusted-content.md`,
`console/docs/proof/feedback-a11y.md`, the R117 changelog entry and the view
source: review statuses `new`/`reviewed`/`quarantined` (Nowy/Sprawdzony/W
kwarantannie), the `suspicious` marker, the status filter with counts in every
status from `statusCounts` counted before the status filter (also on an empty
filtered result), Mark as reviewed / Move to quarantine / Restore as new via
`POST /api/feedback/:id/review`, the quarantine confirmation dialog, entry
refresh and the single `aria-live` notice, readable 401/403 errors without
`traces:write`, the `status` filter (`reviewStatus` alias) in `GET /api/feedback`,
and that quarantine changes no ranking or approvals/consent.

`scripts/capture-console-gallery.mjs` adds `feedbackReview` after `feedback`
for all six languages in the default phosphor theme (144 theme shots + 42 new
views = 186 captures, 372 WebP files at 640/1280, 31-shot lazy set per
language). Captures seed 10 reports in a temporary `AGENT_ENV_HOME`
(`feedback.jsonl`) with two `new` (one `suspicious` with extra `_meta`,
`_untrustedContent`, secret fields), one `reviewed`, one `quarantined` and six
other-type entries; open the real `?view=feedback` route as a user; filter
`type=bug` with `range=all` for four rows (New 2, Reviewed 1, Quarantined 1);
check the three localized status labels, the counts, the single suspicious
badge, the review actions, `status=reviewed` with counts still 2/1/1, the
empty `type=other&status=quarantined` result with counts 1/0/0 and the
localized empty-state heading, the single `aria-live` region, and that no
agent/session/reviewer ids, extra fields, `_meta` values, `_untrustedContent`
text or secret markers reach the DOM; and open the quarantine dialog in the
Polish variant with focus on Confirm, Escape close and focus return. The new
tile uses WebP 640/1280 `srcset`, `loading="lazy"`, `decoding="async"`,
2880×1800 `width`/`height` and per-language alt text.

The budgets were not raised and WebP quality stays 32: final lazy sets (62
files per language) are PL 1645.6/1800 kB, EN 1588.3, DE 1684.4, ES 1732.5, FR
1697.2, UK 1676.4. Initial gallery start payloads are 79.7–83.2 kB of 150 kB,
theme switches 75.7–78.4 kB of 250 kB, main JS 99.8/100 kB gzip and the EN page
112.0/120 kB. `console/tests/site-gallery-data.test.ts` was extended (no new
suite, still 88) to check 144 theme shots + 42 new views and 372 WebP files,
the R117 docs/source/feedback-query/store/server evidence, the six localized
titles/descriptions/alts, seven rendered tiles and the lazy `feedbackReview`
tile. `scripts/check-images.mjs` and `scripts/check-budget.mjs` expect seven
new views and 62 lazy files; README and the feedback accessibility proof were
updated with fresh seeded screenshots in six languages, PL 375 px and the open
quarantine dialog. Version stays 0.1.72; no server or console source changed.

### Readable authorization denials and out-of-band approval card (R121)

Added one card in the `#security` section (`src/sections/Control.tsx`, fed by
`src/approvals-data.ts` and the six lazy language copy files) that describes the
R114 behavior without touching `#start` or its OAuth 2.1 card. The card lists
all 16 refusal rows from `console/docs/operator-runbook.md` section 32 (code,
reason, requestable/approvable/retryable and a localized next step):
`AUTH_TOKEN_MISSING`, `AUTH_TOKEN_INVALID`, `AUTH_SCOPE_REQUIRED`,
`MCP_SCOPE_ELEVATION_REQUIRED`, `READ_ONLY_MODE`, `CONSENT_REQUIRED`,
`CONSENT_EXPIRED`, `CONSENT_REVOKED`, `CONSENT_PARAMS_MISMATCH`,
`CONSENT_SECOND_EYE_REQUIRED`, `CONSENT_REJECTED`, `CONSENT_ALREADY_USED`,
`APPROVAL_PENDING`, `APPROVAL_NOT_FOUND`, `POLICY_DENIED` and
`POLICY_APPROVAL_REQUIRED`, plus the legacy-code note
(`IRREVERSIBLE_CONSENT_REQUIRED`, `APPROVAL_REQUIRED`), the
`structuredContent`/`_meta["io.github.LukaszZAtos/agent-env/authorizationDenial"]`
envelope and the no-argument/no-token/no-path rule.

It also documents off-by-default out-of-band approval
(`AGENT_ENV_APPROVALS_OUT_OF_BAND_ENABLED=0`; default TTL
`AGENT_ENV_APPROVALS_OUT_OF_BAND_TTL_MS=900000`, range 1000–86400000 ms), the
`APPROVAL_PENDING` + `oob_...` response,
`$AGENT_ENV_HOME/consents/approvals.jsonl`, the CLI (`--consent approve|reject
--id oob_...`, `--consent list --all`), the console API (`GET /api/consents/oob`
with `traces:read`, `POST /api/consents/oob/:id/decide` with `admin`), one-time
retry via `_meta["io.github.LukaszZAtos/agent-env/approvalId"]` or
`X-MCP-Approval-Id`, binding to action/tool/arguments/profile/token, and the
`CONSENT_PARAMS_MISMATCH`, `CONSENT_ALREADY_USED`, `CONSENT_REJECTED`,
`CONSENT_EXPIRED` and `APPROVAL_NOT_FOUND` outcomes, including REST
`/api/agents/...` 428 behaviour. Code samples use `$ADMIN` and `oob_...`
placeholders only.

`console/tests/site-start-data.test.ts` was extended (no new suite, still 88)
to tie every row, flag, environment default and command to the runbook, README
table, server source and R114 changelog, check all six languages with no Polish
text outside PL, and render the real `Control` section in JSDOM in six languages
(16 codes, 2 env rows, wrapping scrollable key regions). Version stays 0.1.72;
no tool, dependency, budget or gate threshold changed.
### Untrusted-content phase 2: binary resources, HMAC provenance and wider corpus (R120)

Completed the L4 phase 2 boundary in `console/agent-env-mcp-server/src/lib/untrusted.ts`.
`resources/read` now handles binary `blob` entries (base64 and data URL): the
blob value stays byte-for-byte unchanged, the marker is attached as
`_meta._untrustedContent` with a hash over the decoded bytes, existing `_meta`
fields are kept, and resource `name`, `title` and `description` are cleaned as
text. No production `blob:` resource exists today; `blob:` URIs are on the
default-deny side (`resource:blob`), and unknown URIs stay untrusted. The
resource registration helper wraps template list callbacks too, so listed
resource names and descriptions are sanitised without changing URIs or MIME
types.

Added optional verifiable provenance: with the default-on HMAC-SHA256 switch,
untrusted tool results, resource entries, binary entries and feedback read
views carry a `_meta.provenance` object (`version`, `algorithm`, `keyId`,
`subject`, `contentHash`, `signature`) and trusted resources get the same
signed attestation with subject `trusted:<uri>`; the R110 marker shape stays
exactly unchanged. The key is generated locally at
`$AGENT_ENV_HOME/untrusted-provenance.key` (mode 0600) or
`AGENT_ENV_UNTRUSTED_KEY_FILE`, and `AGENT_ENV_UNTRUSTED_PROVENANCE=0` turns
provenance off while keeping the R110 marker shape. The local key protects
against content or marker substitution from another surface; it does not
protect against someone who can read the key file. Tests verify valid
signatures and reject tampered hash, signature, subject or key.

Widened the frozen injection corpus in `console/tests/execution-security.test.ts`
(no new suite) with base64 and data URL payloads, JSON inside JSON, zero-width
characters, split words, PL/DE/ES/FR/UK "ignore instructions" phrases, system
impersonation, and metadata-field attempts. Added semantic controls outside the
regex rules: length bound, exactly one marker, marker position, single
`_untrustedContent` key and no double wrapping. Added a live test-only binary
resource through the MCP SDK (`resources/read` and resource-list metadata, no
tool added to `tools/list`). Docs updated: `console/docs/untrusted-content.md`,
README env table and this entry. Version stays 0.1.72; tools stay 378 in 52
groups; gateway 2,443 tokens and ranking are unchanged. Regression report and
fresh security scan are in `docs/proof-agent-ux/r120-regression.md` and
`docs/proof-security/dependency-scan.md`.

### DPoP-bound ID-JAG tokens (R122, L1 phase 3)

Added optional RFC 9449 DPoP key binding for OAuth 2.1 ID-JAG tokens, disabled
by default (`AGENT_ENV_OAUTH_DPOP_ENABLED=0`). When disabled, the `DPoP`
request header is ignored, ID-JAG exchanges still issue Bearer tokens, all
earlier Bearer tokens (DCR, CIMD, admin, ID-JAG without DPoP) and revocation
behave as before, and discovery advertises no DPoP fields. When enabled,
`POST /token` accepts a `DPoP` proof JWT (`typ: dpop+jwt`; only ES256, RS256,
PS256 and EdDSA, never `none` or `HS*`) with a public `jwk` header, checks the
signature, `htm`, full `htu` without query/fragment, `iat` within the
configured age/skew window, single-use `jti` in a separate `dpopReplay`
category of the shared `oauth-state.json` replay store (TTL, cap 2000) and
optional `ath`, and binds the issued token to the RFC 7638 SHA-256 `jkt`
thumbprint (`cnf.jkt`). The token response uses `token_type: "DPoP"`;
invalid, expired or replayed proofs return 400 `invalid_dpop_proof` with a
safe description. Without a proof the exchange still issues Bearer unless
`AGENT_ENV_OAUTH_DPOP_REQUIRED=1`. Bound non-admin tokens must send a fresh
proof with `ath` (base64url SHA-256 of the access token), `htm` and `htu` on
every `/mcp`, `/api/mcp/elevate` and console API request; missing proof or a
foreign key returns 401 `WWW-Authenticate: DPoP` with `invalid_token`, while a
bad signature, algorithm, method, URL, hash, expiry or replayed `jti` returns
401 `invalid_dpop_proof`. Discovery adds
`dpop_signing_alg_values_supported: ["ES256", "RS256", "PS256", "EdDSA"]`
only while enabled. Each validation writes an existing trace event
`oauth_dpop` with a 16-hex `jkt` hash, result and reason, never the token,
proof, jkt or secrets. Extra env variables with safe defaults:
`AGENT_ENV_OAUTH_DPOP_REQUIRED=0`,
`AGENT_ENV_OAUTH_DPOP_PROOF_MAX_AGE_SECONDS=300`,
`AGENT_ENV_OAUTH_DPOP_CLOCK_SKEW_SECONDS=30`,
`AGENT_ENV_OAUTH_DPOP_JTI_TTL_SECONDS=300` and
`AGENT_ENV_OAUTH_DPOP_MAX_JWK_BYTES=4096`. RAR/`authorization_details` stays
out of scope. `console/tests/oauth-discovery.test.ts` (same file, no new
suite, still 88 suites) covers the full ID-JAG + DPoP ES256 flow and tool
call, bad signature/algorithm/`htm`/`htu`/`ath`, fresh and replayed `jti`,
foreign key, expired proof, `REQUIRED=1`, disabled switch, unchanged Bearer,
DCR/CIMD beside DPoP and in the same file, revocation, console API
enforcement and audit without secrets. Docs are in
`console/docs/operator-runbook.md` section 38,
`console/docs/hosts/README.md`, `console/README.md`, root `README.md` and this
entry. Version stays 0.1.72; no tools added (378 tools in 52 groups, gateway
2,443 tokens), ranking unchanged, no `npm publish`, tag or force push.
### Out-of-band approvals console view (R123)

Added the `?view=consents` view ("Zgody poza pasmem" / "Out-of-band approvals")
for the R114 out-of-band approvals (SEP-2848), modelled on the R117 feedback
view. The list shows each `oob_...` request with tool, action, profile (when
safe), status (`pending`, `approved`, `rejected`, `expired`, `consumed`),
expiration and an expired notice; a status filter, per-status counts and a
pending-only / all toggle (matching CLI `--all`) stay in sync with
`GET /api/consents/oob` (`status`, `all=1`). Pending rows offer
"Zatwierdź" / "Odrzuć" with a modal confirmation dialog (Escape, focus on the
confirm button, focus return), posting to `POST /api/consents/oob/:id/decide`,
then refreshing the current query and announcing the result in `aria-live`.
Readable states cover loading, empty, filtered-empty with clear filters, list
errors (401/403 scope, 404/405 endpoint, 400, network, server), decision errors
(401/403, 404, 409 already decided/expired, 400, 405, network, server) inside
the open dialog, and the disabled server state with
`AGENT_ENV_APPROVALS_OUT_OF_BAND_ENABLED=1` (not shown as an empty list).

`GET /api/consents/oob` gains only two safe read fields: `enabled` (from
`approvalsOutOfBandEnabled`) and `statusCounts` over the full ledger
(`pending`/`approved`/`rejected`/`expired`/`consumed`); filtering, storage and
metabolism of the R114 routes are unchanged, and the R78 limits and ranking
are untouched. The view parser keeps only `id`, `tool`, `action`, `profileId`,
`status` and timestamps; digests, token/session/agent fields, note text, raw
arguments and `_meta` never reach the DOM. All 71 new keys (nav plus view) are
in the six-language catalog (7453 keys, EN/PL/DE/ES/FR/UK), the view uses the
existing console layout and all 8 themes (Retro terminal unchanged), and the
navigation link sits next to feedback/deliveries.

Tests extend the existing suites (88 suites total, no new test file):
`console/tests/feedback-view.test.ts` covers parser, paths, error classifiers,
catalog/route checks and JSDOM render — filter/counts, all/pending toggle,
approve/reject dialogs with Escape and focus return, POST and refresh,
`aria-live`, 409/403/404/400/405/network errors, list errors, disabled state,
empty/filtered-empty and no secrets in the DOM;
`console/tests/execution-security.test.ts` checks `enabled`, `statusCounts`,
unchanged pending/status filtering and `enabled: false`. Docs live in
`console/docs/consents.md`, linked from the runbook (sections 32 and 38).
Browser proof (production build): axe-core 4.14.1 0 violations / 0 nodes over
240 scans (8 themes × 6 languages × 5 states: pending list, all list,
filtered-empty, approve dialog, disabled) and 0 px overflow over 120 width
checks (375/768/1024/1440 × 6 languages × 5 states), 0 console/page errors;
details and screenshots in `console/docs/proof/consents-a11y.md` and
`consents-{en,pl}-1440.png`, `consents-pl-375.png`. Version stays 0.1.72; no
publish, tags or dependency changes.

### Gallery tile for the event deliveries view (R118)

Added the `?view=deliveries` tile ("Dostarczenia zdarzeń" / "Event deliveries")
to the **New views** group of the `#console` gallery, with real console captures
in the default phosphor theme in all six languages (EN, PL, DE, ES, FR, UK):
180 captures and 360 WebP files at 640 and 1280 px (6 new views per language,
12 new deliveries images). The tile title, description and localized alt text
describe the R109 view and its API: `GET /api/events/deliveries`, summary
attempts/delivered/failed and the `byResult` breakdown for the filtered set
before `limit`, outcome and subscription filters, limit and cursor pagination,
a list without event content, URLs, headers or secrets, manual replay with a
confirmation dialog that creates a new `msg_replay_…` webhook-id and logs
`replay: true`, and the disabled state with
`AGENT_ENV_EVENTS_WEBHOOK_ENABLED=0`. The copy also references the R97/R100 log,
`POST /api/events/replay` and `notifications/events/list_changed` evidence in
`console/docs/deliveries.md` and `console/docs/events.md`. Captures seed
the `webhooks.json` and `webhook-deliveries.json` files under `events/` in the
temporary `AGENT_ENV_HOME` through a real admin token, open the real
`?view=deliveries`
route and check the rendered summary (4 attempts, 2 delivered, 2 failed), the
three `byResult` rows (`delivered` 2, `http_error` 1, `timeout` 1), four table
rows, the replay row `msg_replay_wsub_second_4_15348529` with the replay badge,
and that no URL, secret, header or content marker reaches the DOM. The
deliveries image uses the same WebP 640/1280 `srcset`, `loading="lazy"`,
`decoding="async"`, 2880×1800 `width`/`height` without CLS and per-language alt
text as the other tiles.

The budgets were not raised and no further image optimisation was needed:
final lazy sets (60 files per language) are PL 1609.0/1800 kB, EN 1542.3, DE
1633.6, ES 1684.5, FR 1649.4, UK 1629.1 (WebP quality stays 32); main JS stays
99.8/100 kB gzip and the EN page 111.9/120 kB. Initial gallery start payloads
are 79.3–82.8 kB of 150 kB and theme switches 76.4–78.4 kB of 250 kB.

`console/tests/site-gallery-data.test.ts` now checks 144 theme shots + 36 new
views (360 WebP files, checksums and sizes), the deliveries copy and alt text
against the R109 docs and source (`deliveries.md`, `events.md`,
`src/lib/deliveries.ts`, `DeliveriesView.tsx`, `event-deliveries.ts`,
`webhooks.ts`, `server.ts`), all six localized copies with no Polish fallback
or Polish diacritics outside PL, and renders the real `ConsoleGallery` in six
languages (JSDOM) to check the six lazy tiles and the deliveries title,
description, `srcset`, alt and 2880×1800 dimensions. `scripts/check-images.mjs`,
`scripts/check-budget.mjs`, `scripts/capture-console-gallery.mjs` and README
were updated for six new views / 60 lazy files. Version stays 0.1.72; no new
test file (still 88 suites), no tools, ranking, dependency or gate thresholds
changed; `i18n:gate`, `verify:docs`, `check:facts`, `security:scan`, tests,
Lighthouse and browser QA are in the R118 report.
### Structured authorization denials and out-of-band approvals (R114)

Every authorization refusal now keeps its legacy code and text and adds one
stable envelope in `structuredContent` and
`_meta["io.github.LukaszZAtos/agent-env/authorizationDenial"]`: `version`,
`code`, `reason`, `requestable`, `retryable`, `approvable`, `requiredScopes`,
`requestId`/`approvalId`, `actionId`, `paramsDigest`, `status`, `legacyCode`
and a safe `remediation` (no arguments, results, tokens, headers, secrets or
local paths). Separate codes cover `AUTH_TOKEN_MISSING`, `AUTH_TOKEN_INVALID`,
`AUTH_SCOPE_REQUIRED`, `MCP_SCOPE_ELEVATION_REQUIRED`, `READ_ONLY_MODE`,
`CONSENT_REQUIRED`, `CONSENT_EXPIRED`, `CONSENT_REVOKED`,
`CONSENT_PARAMS_MISMATCH`, `CONSENT_SECOND_EYE_REQUIRED`, `CONSENT_REJECTED`,
`CONSENT_ALREADY_USED`, `APPROVAL_PENDING`, `APPROVAL_NOT_FOUND`,
`POLICY_DENIED` and `POLICY_APPROVAL_REQUIRED`; `/mcp` 401/403 carry the same
envelope in `error.data.authorizationDenial`, REST `requireScope` and
`/api/mcp/elevate` in `denial`, and agent operations return it on 428.

Out-of-band approval (SEP-2848) is behind `AGENT_ENV_APPROVALS_OUT_OF_BAND_ENABLED`
(default off, so MRTR and old refusals are unchanged). When on, a requestable
consent refusal (`no_consent`, `expired`, `params_mismatch`) returns
`APPROVAL_PENDING` with an `oob_...` id and executes nothing. The request is
stored in `$AGENT_ENV_HOME/consents/approvals.jsonl` with only ids, action,
tool, digest, profile, token, actor and timestamps; TTL is
`AGENT_ENV_APPROVALS_OUT_OF_BAND_TTL_MS` (default 900000 ms, 1000–86400000).
Operators approve or reject with the existing consent CLI (`--consent
approve|reject --id oob_...`) or console API (`GET /api/consents/oob`,
`POST /api/consents/oob/:id/decide`). A retry with the same id in
`_meta["io.github.LukaszZAtos/agent-env/approvalId"]` (or header
`X-MCP-Approval-Id`) runs once; the id is bound to action, tool, arguments,
profile and token, so another token or changed arguments get
`CONSENT_PARAMS_MISMATCH`, a second use gets `CONSENT_ALREADY_USED`, rejection
gets `CONSENT_REJECTED`, expiry gets `CONSENT_EXPIRED`, and unknown ids get
`APPROVAL_NOT_FOUND`. Agent REST operations use the same gate and retry header.
No new tool, no new dependency. `console/tests/execution-security.test.ts`
(no new suite) covers every denial class and its fields/no-leak
checks, switch-off MRTR compatibility, the full pending → approve → retry flow,
rejection, expiry, reuse, changed parameters, token A/B isolation, and the
agent REST flow. Docs updated: operator runbook section 32 (denials, codes and
out-of-band flow) and section 38 (OAuth/security), README paragraph and env
table, and this entry. Version stays 0.1.72; tools (378/52) and ranking are
unchanged. Fresh `dependency-scan.md` from `security:scan` is included.
### Enterprise-Managed Authorization: ID-JAG token exchange (R115)

Added L1 phase 2 from round 12: optional OAuth 2.1 Enterprise-Managed
Authorization, disabled by default (`AGENT_ENV_OAUTH_IDJAG_ENABLED=0`). When
enabled, `POST /token` accepts an ID-JAG issued by a configured trusted IdP
through RFC 8693 `grant_type=urn:ietf:params:oauth:grant-type:token-exchange`
with `subject_token` and `subject_token_type=urn:ietf:params:oauth:token-type:id-jag`,
and through the Enterprise-Managed Authorization profile's
`grant_type=urn:ietf:params:oauth:grant-type:jwt-bearer` with `assertion`. The
request authenticates a public client registered by DCR or CIMD. The server
checks only asymmetric signatures (`RS256`/`ES256`; `none` and `HS*` are
refused) against the issuer JWKS, requires `kid`, `iss` from
`AGENT_ENV_OAUTH_IDJAG_ISSUERS`, matching `aud` (default: resource issuer),
`exp`/`nbf`/`iat` with `AGENT_ENV_OAUTH_IDJAG_CLOCK_SKEW_SECONDS`, required
`jti` and `sub`, and a single-use `jti` recorded under the shared
`oauth-state.json` lock with TTL, cap 2000 and the state file still under
1 MB. JWKS comes from `AGENT_ENV_OAUTH_IDJAG_JWKS_URL` (one URL or
`issuer=url` pairs) or `<issuer>/.well-known/jwks.json`, fetched over HTTPS
with the same no-redirect, DNS-pinned, private/loopback/link-local/cloud-
metadata blocked, timeout, size and TTL/LRU cache rules as CIMD. Scope claims
map only to existing `mcp:call`, `mcp:write` and console scopes (including
`console:<scope>` and `console:*`; `admin` is refused); an unknown scope
rejects the token and the issued scope is the intersection of the mapping and
the requested `scope`. Issued tokens are ordinary `TokenStore` records
(`aenv_...`, label `idjag:<client_name>`) with TTL capped by both
`AGENT_ENV_OAUTH_IDJAG_TOKEN_TTL_SECONDS` (default 3600) and the JWT `exp`, so
they appear in the console token list and revoke via `DELETE /api/tokens/:id`
without changes. Every exchange, accepted or rejected, writes an existing
trace event `oauth_idjag` with `iss`, `sub`, a 16-hex `jti` hash, mapped
scopes and result, without the token, signature or secrets. Errors stay
generic (`invalid_grant`/`invalid_request`/`invalid_client`); when disabled
both grants return `unsupported_grant_type` and no ID-JAG metadata is
advertised. Discovery adds the two grant types and
`authorization_grant_profiles_supported: ["urn:ietf:params:oauth:grant-profile:id-jag"]`
only while enabled. `console/tests/oauth-discovery.test.ts` (same file, no new
suite, still 88 suites) covers a valid RS256 flow with a narrow token and
tool call, ES256, scope mapping/narrowing, unknown `iss`, bad `aud`, expired,
`nbf`/`iat` in the future, bad signature, `none`/HS256, replay, unknown scope,
missing fields, disabled IdP, JWKS SSRF (loopback, link-local, metadata,
redirect, HTTP), cache/TTL, token list and revocation, audit without secrets,
and DCR/CIMD beside ID-JAG. Docs are in `console/docs/operator-runbook.md`
section 38, `console/docs/hosts/README.md`, `console/README.md` and this
changelog. Version stays 0.1.72; no new tool in `tools/list` (378/52, gateway
2,443 tokens), ranking unchanged, no publish or tag.

### Paid tool preflight: price, limit, one-time consent and 402 as payment_required (R116, L5)

Implemented gap L5 from `docs/research/round12-2026-12.md` as an optional
contract for paid tools: no wallet, no payment key and no automatic payment.
The switch `AGENT_ENV_PAID_TOOLS_ENABLED` defaults to `0`, so existing tools
and tool metadata are unchanged; no tool is added (378 tools in 52 groups;
gateway five entries, 2,443 measured tokens). A price catalog
(`AGENT_ENV_PAID_TOOLS_FILE`, default `$AGENT_ENV_HOME/paid-tools.json`) gives
`maxAmount`, `currency`, `validUntil` and optional `validFrom` / `provider`;
when enabled, `tools/list` adds `_meta.paid` to a catalogued tool before the
call. The guard refuses a call before the handler and before any network
request when the price passes `AGENT_ENV_PAID_MAX_AMOUNT` (default `1`),
the currency differs from `AGENT_ENV_PAID_CURRENCY` (default `USD`), the price
validity period has expired or not started, or a matching budget envelope hard
stop refuses it (`PAID_LIMIT_EXCEEDED`, `PAID_CURRENCY_MISMATCH`,
`PAID_PRICE_EXPIRED`, `PAID_PRICE_NOT_YET_VALID`, `PAID_BUDGET_EXCEEDED`).
Envelope spend is the C6 receipts plus paid calls already charged; existing
`budget_*` tools and thresholds are unchanged. A provider 402/MPP/x402 answer
becomes an MCP error `PAYMENT_REQUIRED` whose `payment_required` object holds
the allowlisted challenge terms and amount with `autoPay: false`, `paid:
false` and `budgetCharged: false`; the server never pays automatically, a 402
never charges the budget, and only a successful paid call is charged. Every
paid call needs a one-time operator consent bound to tool, maximum amount,
currency, exact parameter fingerprint and hashed caller, with a TTL
(`AGENT_ENV_PAID_CONSENT_TTL_MS`, default `600000`, clamped 1 s to 7 days);
consent is consumed once, so a replay, an expired consent, a different
parameter fingerprint and token A/B separation are refused with
`PAID_CONSENT_REQUIRED` and a reason (`no_consent`, `params_mismatch`,
`amount_mismatch`, `currency_mismatch`, `expired`, `consumed`). Operator CLI:
`--paid-consent list|grant` with
`AGENT_ENV_PAID_CONSENTS_FILE` (`$AGENT_ENV_HOME/paid/consents.jsonl`) and
`AGENT_ENV_PAID_RECEIPTS_FILE` (`$AGENT_ENV_HOME/paid/receipts.jsonl`). Every
attempt appends a receipt (tool, amount, currency, consent id/grantor, hashed
caller, parameter fingerprint, task/agent, provider, result, reason,
`budgetCharged`) and copies it to trace `meta.paid.receipt`, with no tool
arguments, raw tokens, provider keys or header names/values. The existing
`console/tests/token-budget.test.ts` suite (still 88 all-in-one suites, no new
file) covers a simulated provider with no real network or keys: metadata and
unchanged tool count, over-limit sends no request, 402 as
`payment_required`, consent missing/retry/one-time/TTL/mismatch/token A-B,
budget not charged on 402, trace receipt, key/header redaction and switch-off
compatibility. Docs: `console/docs/paid-tools.md`, README paragraph and env
table. Full settlement, invoices and an AP2-style signed mandate are left to a
product decision. Version stays 0.1.72.

### Feedback review status, suspicious marker and actions in the console (R117)

Finished the R110 feedback work in the `?view=feedback` console view in all six
languages (EN, PL, DE, ES, FR, UK). `GET /api/feedback` gained a read-only
`status` filter (`new`, `reviewed`, `quarantined`; `reviewStatus` accepted as
an alias, invalid values return 400) and a top-level
`statusCounts: { new, reviewed, quarantined }` computed after `range`, `type`
and `tool` but before the `status` filter, so all three counts stay visible
while one status is selected; `filters.status` echoes the selection. Existing
`counts: { byType, byTool }` still follows all active filters and keeps its
shape. The store query and parser live in
`agent-env-mcp-server/src/store/feedback.ts` and `src/server/feedback-query.ts`,
and `console/docs/feedback.md` documents the new read parameter and response
field. No write path, ranking weight, approval, consent or R78 limit changed;
quarantine still changes nothing outside the review fields.

The view now shows a localized `new` / `reviewed` / `quarantined` label on each
entry, a clear `suspicious` badge with an icon, and review actions per entry:
**Mark as reviewed**, **Move to quarantine** and **Restore as new** (actions
that keep the current status are hidden). Each action posts `{ status }` to
`POST /api/feedback/:id/review`; quarantine opens a confirmation dialog (not
`window.confirm`) with title, description naming the entry id, Cancel/Escape,
initial focus on Confirm and focus return to the trigger. On success the view
reloads the current page so the row, actions and counters update, shows a
focusable status notice and announces the new status in the single
`aria-live` region. Failures show readable localized errors for missing
`traces:write` (401/403), invalid identifier or unknown status (400), unknown
entry (404/405) and other failures; dialog errors stay beside the dialog
buttons. Action buttons use accessible names that include the visible text
and the entry id, which cleared the axe `label-content-name-mismatch` finding.

Added the review-status filter (All statuses / New / Reviewed / Quarantined) to
the filter bar and URL state (`status`), kept existing type/tool/range filters,
counts per type/per tool, summary, cursor paging and popstate behavior, showed
counts per review status in the counts section even when a status filter is
empty, and added a status scope caption. Parsing keeps only `reviewStatus`
(default `new` for legacy rows) and boolean `suspicious` next to the existing
safe display fields; reviewer identity, agent/session ids, `_untrustedContent`,
extra fields and secrets are never displayed, and message shortening and the
untrusted-content boundary are unchanged. `src/lib/feedback.ts` adds
`parseFeedbackReviewResult`, `feedbackReviewPath` and
`classifyFeedbackReviewError`; `src/lib/locales/*` and `scripts/i18n-*` add 26
new keys in six languages (catalog 7356 -> 7382) and update the view badge;
`i18n:gate` passes.

`console/tests/feedback-view.test.ts` and `console/tests/feedback.test.ts` were
extended (no new suite, still 88): store/API status filter and counts, alias,
invalid status 400, unknown review id 404, parser/review-result/error tests,
status labels and suspicious marker, status filter and counts, POST body and
URL, quarantine dialog Escape/focus/confirm, refresh after success, `aria-live`
notice, 403/400/404/500 readable errors, filtered-empty with status counts, and
no secrets/envelope fields in the DOM. Browser proof:
`console/docs/proof/feedback-a11y.md` records 0 axe violations across 144 scans
(8 themes × 6 languages × 3 states), 0 px overflow across 96 measurements
(4 widths × 6 languages × 4 states), 0 console/page errors, and screenshots
`feedback-review-en-1440.png`, `feedback-review-pl-1440.png` and
`feedback-review-pl-375.png`. Version stays 0.1.72; tools remain 378/52; no
publish, tags or force push.

### OAuth 2.1 login card on the product page: DCR and CIMD (R113)

Added one OAuth 2.1 login card to the lazy `#start` section
(`src/sections/Start.tsx`) in all six languages (EN, PL, DE, ES, FR, UK), with
no duplicate card in another section. The card explains the two public-client
paths from R108 (`816bb08`): RFC 7591 dynamic client registration (DCR) at
`POST /oauth/register` and Client ID Metadata Documents (CIMD), where
`client_id` is an HTTPS URL with a document path; CIMD does not write a client
into `oauth-clients.json`, both paths use the same operator consent page, PKCE
S256 and `aenv_` token store, and DCR stays as the fallback. It lists what the
server checks and blocks: HTTPS-only `client_id` without credentials, query,
fragment or dot path segments (test switch
`AGENT_ENV_OAUTH_CIMD_ALLOW_HTTP`, default `0`); HTTPS-only fetch with no
redirects (3xx fails), DNS pinning and every resolved address checked against
private, loopback, link-local and cloud-metadata ranges (including
`localhost`, `*.local`, `169.254.169.254`, `fd00:ec2::254`); HTTP 200 JSON
content type, at most 5120 bytes and 3000 ms; exact `client_id` match,
`client_name`, 1–10 HTTPS or HTTP loopback `redirect_uris`, only
`authorization_code`, `code` and token endpoint auth method `none`, no
`client_secret`; generic 400 `invalid_client`/`invalid_request` OAuth JSON;
public clients only; in-memory cache per `client_id` with 300000 ms (5 min)
TTL and 100 entries (LRU). The discovery metadata
`/.well-known/oauth-authorization-server` advertises
`client_id_metadata_document_supported: true`;
`AGENT_ENV_OAUTH_CIMD_ENABLED=0` turns CIMD off and sets the flag to `false`
while DCR stays. The card renders an eight-row environment table and defaults
from `src/oauth-data.ts`: `AGENT_ENV_OAUTH_MAX_CLIENTS=50` for DCR and the
seven CIMD variables `AGENT_ENV_OAUTH_CIMD_ENABLED=1`,
`AGENT_ENV_OAUTH_CIMD_ALLOW_HTTP=0`,
`AGENT_ENV_OAUTH_CIMD_ALLOW_PRIVATE=0`,
`AGENT_ENV_OAUTH_CIMD_TIMEOUT_MS=3000`,
`AGENT_ENV_OAUTH_CIMD_MAX_BYTES=5120`,
`AGENT_ENV_OAUTH_CIMD_CACHE_TTL_MS=300000` and
`AGENT_ENV_OAUTH_CIMD_CACHE_MAX_ENTRIES=100`, all taken from
`console/docs/operator-runbook.md`, `console/docs/hosts/README.md`,
`console/README.md` and this changelog. `console/tests/site-start-data.test.ts`
(no new test file, still 88 suites) now checks those facts against the docs and
server source, all six language copies and the rendered card in JSDOM. The
source links point to the runbook OAuth section and the host guide. Version
stays 0.1.72; no new route, image, tool or budget threshold.

### Gallery tile for the discovery view (R111)

Added the `?view=discovery` tile ("Karta serwera i katalog" / "Server card &
catalog") to the **New views** group of the `#console` gallery, with real
console captures in the default phosphor theme in all six languages (EN, PL, DE,
ES, FR, UK): 174 captures and 348 WebP files at 640 and 1280 px (5 new views per
language, 12 new discovery images). The tile title, description and localized
alt text describe `GET /api/discovery` and the R101 view: `serverInfo`
`io.github.LukaszZAtos/agent-env`, card version 0.1.72, catalog `specVersion`
0.9, `remotes`, the Skills, Tasks and Events extensions, the Agent Feedback
media type `application/json`, the ETag/304/406 probes and the raw JSON with
Copy JSON. Captures check the real rendered console values and states before
shooting. The discovery image uses the same WebP 640/1280 `srcset`,
`loading="lazy"`, `decoding="async"`, 2880×1800 `width`/`height` without CLS and
per-language alt text as the other tiles.

To fit the unchanged 1800 kB per-language lazy set after adding the discovery
pair, `scripts/capture-console-gallery.mjs` now encodes every gallery WebP at
quality 32 instead of 42 (the budget was not raised). Final lazy sets (58 files
per language): ES 1624.1/1800 kB, DE 1576.0, FR 1589.7, UK 1569.2, PL 1553.8, EN
1486.8; main JS stays 99.8/100 kB gzip and the EN page 111.9/120 kB. Initial
gallery start payloads are 78.9–82.4 kB of 150 kB and theme switches 75.7–78.4
kB of 250 kB.

`console/tests/site-gallery-data.test.ts` now checks 144 theme shots + 30 new
views (348 WebP files, checksums and sizes), the discovery copy against the R101
repository evidence (`server-card.ts`/`server-identity.ts`, `well-known.ts`,
`discovery.ts`, `DiscoveryView.tsx`, `server.ts`), all six localized copies with
no Polish fallback, and renders the real `ConsoleGallery` in six languages
(JSDOM) to check the five lazy tiles, discovery `srcset`, alt, title,
description and 2880×1800 dimensions. `scripts/check-images.mjs`,
`scripts/check-budget.mjs`, `scripts/capture-console-gallery.mjs` and README
were updated for five new views / 58 files. Version stays 0.1.72; no tools,
ranking, dependency or gate thresholds changed; `i18n:gate`, `verify:docs`,
`check:facts`, `security:scan`, tests, Lighthouse and browser QA are in the
R111 report. The pricing profile table's horizontal scroll wrapper is now a
keyboard-focusable `role="region"` with the existing localized
`tableCaption` label, which clears the `scrollable-region-focusable` axe
finding at 320 px in ES and UK (0 violations at every checked width).

### OpenTelemetry with MCP conventions: parent trace context, attributes and metrics (R112)

The built-in OTLP/HTTP JSON exporter in `console/agent-env-mcp-server/src/lib/otel.ts`
now uses the W3C trace context from request `_meta` (`traceparent`, `tracestate`):
a valid header gives the span the caller's `traceId` and `parentSpanId`, the
server's own random `spanId` and the caller's `traceState`; a missing header
starts a new trace without a parent, and malformed headers (wrong length,
non-hex, zero ids, versions other than `00` including `ff`, bad `tracestate`)
are ignored with a stderr warning while the request succeeds. `traceparent`
validation already existed in `trace-context.ts`; all three `emitOtelSpan`
paths in `tracing.ts` now pass `spanId`, `parentSpanId` and `tracestate`.

Spans carry the MCP semantic-convention attributes next to the R8d ones:
`mcp.method.name` (`tools/call`), `gen_ai.operation.name` (`execute_tool`),
`gen_ai.tool.name`, `mcp.session.id`, `rpc.status_code` and
`rpc.response.status_code` (`OK` or `-32603` mapped from ok/error), and
`error.type` (`tool_error`) only on errors, with span status `1`/`2` and no
`status.message`. Legacy attributes `tool.name`, `mcp.tool.name`,
`mcp.tool.status`, `mcp.tool.duration_ms`, `mcp.tool.output_bytes`,
`mcp.tool.output_chars`, `mcp.session_id`, `mcp.agent` stay; `mcp.tool.error`
now carries only `tool_error`, never error text. The same call also exports the
cumulative `mcp.server.operation.duration` histogram (unit `s`,
`aggregationTemporality: 2`, MCP bucket boundaries) to `/v1/metrics` derived
from the existing `AGENT_ENV_OTEL_ENDPOINT`, with method, operation, tool and
RPC status dimensions, `error.type` on error points and no session ids: `count`
is call volume, `sum`/buckets are duration and error points are errors. No new
configuration variable, no SDK dependency and no fetch when OTel is off.
Arguments, results, error messages, URLs, headers and secrets are never
exported. `console/tests/r8d-output-otel.test.ts` (no new test file, still 88
suites) now covers positive parent propagation and `tracestate`, missing header,
bad length/non-hex/wrong version/`ff`/zero ids, invalid `tracestate`, separate
trace and metrics payloads, cumulative histogram counts/buckets/error points,
content non-leakage and the live `_meta` call; the old one-request assertion
became one request per signal. Docs updated: operator runbook section 34
(`OpenTelemetry: konwencje MCP, atrybuty i metryki`), `docs/agent-ux.md`
(Obserwowalność), README env table and this entry. Version stays 0.1.72; tools
(378/52) and ranking are unchanged. Fresh `dependency-scan.md` from
`security:scan` is included.
### Unified untrusted-content boundary and prompt-injection corpus (R110)

Extended `console/agent-env-mcp-server/src/lib/untrusted.ts` into the single R110
boundary for tool results, `resources/read`, artifacts and feedback read views;
no sanitisation or marker logic is duplicated. Trust is an allowlist:
`agentenv://manual`, `agentenv://playbooks`, `agentenv://playbooks/<id>` and
promoted `skill://mcp-aio/...` skills stay byte-for-byte unchanged; memory, RAG,
artifacts and any unknown/future resource URI default to untrusted, with a test
that catches an unclassified new source. Untrusted resources pass through the
same sanitiser (hidden characters, injection phrases, fake tool headers, JSON
role/tool_calls values, wrapper-closing/spoofing attempts) and receive the same
marker shape: `_untrustedContent` on JSON objects or a `[UNTRUSTED_CONTENT
source=...]` trailer with `contentHash` and `hashAlgorithm=sha256` on plain
text, plus `dataOnly`, `source`, `notice`, `hash`, `contentHash`, `fetchedAt`.
`resources/read` on memory, RAG and artifact board/slice/full content now
returns marked, sanitised data; trusted repository content is unchanged.
`artifact_list` joined the external-content tool set, so artifact metadata and
content are marked on every path; owner checks, TTL, size limits, secret
redaction and raw artifact `sha256` in `_meta` stay. The documented MCP decision:
the protocol has no enforced trust channel for resource content, so the server
applies the boundary before sending and the marker is advisory, not
cryptographic.

Feedback entries in `feedback.jsonl` now carry `reviewStatus`
(`new`/`reviewed`/`quarantined`) and a `suspicious` flag set by the shared
injection/hidden-character detector; legacy lines default to `new` and are
classified on read. `GET /api/feedback` returns both fields and marks every
non-reviewed entry through the shared boundary (sanitised fields plus
`_untrustedContent` with source `feedback:<id>` and a hash of the stored
message); `quarantined` stays untrusted, `reviewed` returns without the marker,
and `suspicious` remains visible. New `POST /api/feedback/:id/review`
(`traces:write`) transitions `new`/`reviewed`/`quarantined` with
`reviewedBy`/`reviewedAt` under the existing file lock; R78 limits (4,000-char
message, 1 MiB/5,000-entry file bounds, 20/hour, secret redaction) are
unchanged. Quarantine changes no ranking, approval or consent, and the panel
view is unchanged.

Added the frozen prompt-injection regression corpus in existing test files
(no new suite): instructions in file content, "ignore previous instructions"
with hidden characters, fake tool headers, JSON `role`/`tool_calls`, feedback
report text, artifact name/content resources, wrapper-closing/spoofing attempts,
marker parity across surfaces, trusted-resource remains and default-deny
classification of an unknown URI; no id- or query-text-specific rules. Docs:
new `docs/untrusted-content.md`, updated `README.md`, `docs/agent-ux.md`,
`docs/feedback.md` and `docs/large-results.md`. Version stays 0.1.72; tools
stay 378 in 52 groups; no ranking or existing behaviour change. Regression
report and fresh security scan are in `docs/proof-agent-ux/r110-regression.md`
and `docs/proof-security/dependency-scan.md`.

### R106 collision probes for feedback reads, events/webhooks and discovery surfaces

Added 24 frozen collision probes in `console/scripts/agent-ux-r106-probes.json`
(4 each in EN, PL, DE, ES, FR and UK; SHA-256
`56d6f14e2f91dc9bfddf0f803da42822fba371ac48dd41ff984d3e6a27b7ba5a`, sidecar
`.sha256`, runner `agent-ux-r106-probes.mts`), written with a new method and
frozen before the first run; 10 probes carry a realistic typo or missing
diacritics. The probes expect no tool and cover: 12 feedback report/statistics
reads vs `submit_feedback` and audit/report tools (R90/R95/R99), 6 event,
event-stream, webhook subscription/delivery/replay/unsubscribe requests vs
ordinary tools (R89/R92/R94/R97), and 6 server discovery, Server Card and AI
Catalog document requests vs tools (R82/R93). Not in `controlSets`, not used to
tune control1–control12 and not gating CI.

Blind first run: top-1 0.542 (13/24), top-3 0.542, MRR 0.542, no-tool 13/24,
11 misses. By language (top-1): EN 0.500, PL 0.750, DE 0.500, ES 0.500, FR
0.250, UK 0.750. Three miss classes: French feedback statistics (`retours`)
was absent from feedback vocabulary, so the feedback read guard missed it;
Server Card/AI Catalog/`server/discover`/event types/delivery modes/event
stream queries pulled `mcp_bridge_*`/`mcp_apps_*` tools through the generic
MCP token; and event webhook subscription/delivery/replay queries pulled
automation `webhook_*` CRUD tools. General fixes only (no query id, exact
query or tool name): `retour`/`retours` joined the feedback vocabulary and the
feedback read guard now covers those reads; a protocol-surface no-tool guard
matches explicit Server Card, AI Catalog, server discovery, event type/delivery
mode and event stream wording in six languages; an event-webhook no-tool guard
matches subscription/unsubscription and delivery/replay wording with webhook in
six languages. Generic capability/bridge questions and ordinary automation
webhook CRUD requests stay unguarded.

After-fix probe rerun: top-1 1.000 (24/24), top-3 1.000, MRR 1.000, no-tool
24/24, 0 misses. No regression: control1–control3 0.950/0.988/0.967,
0.917/1.000/0.953, 0.975/1.000/0.983; control4–control12 all 1.000/1.000/1.000
(no-tool 6/6, 5/5, 6/6, 6/6, 6/6, 6/6, 10/10, 10/10, 12/12); combined 755
queries 0.987/0.999/0.992, no-tool 97/97; hard base/x1 0.939/1.000/0.965,
x3 0.939/0.970/0.958, x5 0.939/0.970/0.961; scale scenarios 1.000, benchmark
x1 0.850/0.950/0.892, x3 0.867/0.933/0.902, x5 0.867/0.933/0.903; R68 28/28,
R80 24/24, R88 24/24, R91 24/24. Version stays 0.1.72; no tool added
(378 tools in 52 groups). Reports in `docs/proof-agent-ux/r106-probes.{md,json}`
and docs in `console/docs/agent-ux.md`; fresh `dependency-scan.md` included.

### Interactive token cost calculator (R107)

Added the lazy `#kalkulator` section in all six site languages (EN, PL, DE, ES,
FR, UK): a radio group chooses one of the seven client profiles (gateway 5 tools
/ 2,443 tokens, minimal 21 / 11,435, coding 40 / 20,666, orchestrator 57 /
32,523, research 176 / 86,156, ops 223 / 110,335, full 378 / 186,101), a range
slider and a number field (1–10,000 calls, default 10, labelled with
`aria-label`, keyboard accessible) set calls per session, and two numbers update
live in an `aria-live="polite"` region: input tokens for the session
(per-call tokens × calls) and the percentage saved against `full`. A comparison
bar grows once when it scrolls into view via `IntersectionObserver` with
`transition-[width] duration-700 ease-out motion-reduce:transition-none`; no
external dependency is added. Every number comes from existing repository
evidence checked by `console/tests/site-calculator-data.test.ts`: per-profile
schema tokens and tool counts from `console/docs/proof-agent-ux/tasks.json`
(measured 2026-12-16, `tokensMeasured: true`, `gpt-tokenizer r50k_base@4.1.2`,
mirrored in `src/cost-data.ts`), and the hard-query reference from
`console/docs/tool-discovery.md` and `console/docs/proof-agent-ux/eval.json`
(2026-12-17, 48 hard queries: schema-only gateway 1,744 vs full 133,135, average
task 2,494 vs 133,147); the source note with file links and dates is shown under
the result, together with 378 tools in 52 groups and 7 profiles. The older
`132,472` / `2,190` / `132,484` figures exist only in earlier history and are
not used.

The new test checks the seven profiles against the evidence files, percentage
and session arithmetic, clamping for `NaN`, `Infinity`, fractions and out-of-range
values, the six language copies, and a real JSDOM render with profile and call
changes plus focus; it is part of the console `npm test` chain. The calculator
is a separate lazy chunk in `src/pages/Home.tsx`/`src/sections/layouts.ts` and
uses only React; copy lives in `lazy-*.ts` (`calculator` block) in all six
languages and numbers are locale-formatted. Small responsive fixes found while
checking 320 px keep the whole page at zero overflow: the logo wordmark hides
below 360 px (the aria-label stays), install lists and pre blocks get `min-w-0`,
buttons can wrap at narrow widths, the hero title breaks long words, and the
proof and catalogue comparison tables sit in focusable scrollable regions. `qa-r107.mjs` covers 6 languages × 1440/391/320 px plus
reduced motion at 391 px: axe 0 at 1440/391, 0 overflow at 320/391, live
updates, bar animation once and 200 responses for the lazy gallery WebP URLs.
Version stays 0.1.72; budgets and Lighthouse thresholds are unchanged. Initial
main JS is 99.8/100 kB gzip and the EN page 111.9/120 kB; the ES lazy gallery set
stays 1797.6/1800 kB with 56 files (the gallery is untouched; the calculator is a
separate lazy chunk).

### OAuth 2.1 Client ID Metadata Document alongside DCR (R108)

`OAuthService` now accepts a Client ID Metadata Document (CIMD) `client_id`: an
HTTPS URL with a document path. The server fetches the JSON document with
HTTPS only (test switches `AGENT_ENV_OAUTH_CIMD_ALLOW_HTTP` and
`AGENT_ENV_OAUTH_CIMD_ALLOW_PRIVATE`, like webhooks), no redirects, a DNS-pinned
connection after refusing private, loopback, link-local and cloud-metadata
addresses, a timeout (`AGENT_ENV_OAUTH_CIMD_TIMEOUT_MS`, default 3000 ms) and a
size limit (`AGENT_ENV_OAUTH_CIMD_MAX_BYTES`, default 5120 bytes). It requires a
JSON content type, exact `client_id` match, `client_name`, safe `redirect_uris`
(HTTPS or HTTP loopback), only `authorization_code`/`code` and
`token_endpoint_auth_method: none`, refuses `client_secret`, and returns generic
OAuth JSON errors (`invalid_client`/`invalid_request`, no redirect, no fetch
details). Documents are cached in memory per process (`AGENT_ENV_OAUTH_CIMD_CACHE_TTL_MS`,
default 5 min; `AGENT_ENV_OAUTH_CIMD_CACHE_MAX_ENTRIES`, default 100, LRU);
consent and token exchange reuse the same DCR flow and `TokenStore` records, and
DCR remains as the fallback. Discovery advertises
`client_id_metadata_document_supported: true`; `AGENT_ENV_OAUTH_CIMD_ENABLED=0`
is the kill switch (flag becomes `false`, DCR stays). `console/tests/oauth-discovery.test.ts`
covers valid CIMD, mismatch, bad/unsafe redirects, missing fields, oversized and
non-JSON documents, timeout, SSRF/redirect guards, cache/TTL and entry cap, kill
switch, DCR compatibility, discovery and the full authorize → login → consent →
code → token flow through the live server. Docs updated (runbook section 38,
README and host guide). Version stays 0.1.72; tools, ranking and gates unchanged.
### Event deliveries console view (R109)

Added the `?view=deliveries` console view (**Event deliveries**, sidebar and
Ctrl/Cmd+K palette) for the R97/R100 webhook delivery log and manual replay. It
reads the existing store behavior through three thin console HTTP adapters
(`console/server.ts` + `console/src/server/event-deliveries.ts`):
`GET /api/events/deliveries` and `GET /api/events/subscriptions`
(`traces:read`), and `POST /api/events/replay` (`admin`). The server joins the
missing `eventName` from the subscription list with a retained event-buffer
fallback, whitelists only light delivery fields (drops error text, owner id,
URL, headers, secrets, content and unknown fields), returns
`enabled:false`/empty data for GET when webhooks are disabled, answers
`503 webhooks_disabled` for disabled replay, and maps replay errors to stable
codes (`replay_rate_limited`, `subscription_unknown`, `subscription_expired`,
`webhook_unknown`, `event_gone`, `invalid_cursor`, `invalid_target`,
`invalid_request`, `replay_failed`). Server events files were not changed.

The lazy `DeliveriesView` shows summary attempts/delivered/failed and
`byResult` counts for the filtered set before `limit`, filters for outcome
(all / delivered / failed / exact value), subscription and limit
(10/25/50/100), URL state with `popstate`, a semantic six-column table with
screen-reader caption (time, outcome, attempt, subscription, event type, ID;
no content/URL/secrets/headers), cursor **Load more** that keeps the filtered
summary, and **Clear filters**. Manual replay opens a modal dialog (never
`window.confirm`) with event/subscription description and `replay: true`,
focus/Escape/Cancel handling; after confirming it reloads the list, shows a
success notice with the new `msg_replay_…` webhook-id and `(replay: true)`,
announces it in the single `aria-live` region, and moves focus to the notice
heading. Loading, empty, filtered-empty, error+retry, invalid data, replay
errors and disabled webhooks (`AGENT_ENV_EVENTS_WEBHOOK_ENABLED=0` with
explanation) are localized. Added 87 catalog keys in PL, EN, DE, ES, FR and UK
(catalog 7356 keys; zero hardcoded JSX text, `i18n:gate` PASS), defensive
parser/filter/error helpers in `console/src/lib/deliveries.ts`, tests
`console/tests/deliveries.test.ts` and
`console/tests/deliveries-view.test.ts` (in the `npm test` chain), route
entries in the width/axe scripts, docs `console/docs/deliveries.md`, browser
proof `console/docs/proof/deliveries-a11y.md` (axe 0 violations, 48 scans;
0 px overflow, 24 measurements; 0 console/page/API errors; real loopback
replay with `msg_replay_…` and `replay: true`), and screenshots
`deliveries-en-1440.png`, `deliveries-pl-1440.png`,
`deliveries-pl-375.png`. Version stays 0.1.72; tools, ranking and gates are
unchanged.

### Start in 2 minutes section with copyable host configs (R105)

Added the lazy `#start` section in all six site languages (EN, PL, DE, ES, FR,
UK) and a **Start** / **Inicio** / **Démarrer** / **Старт** link in the header
navigation. The section shows three short steps — add the server with a token
that has the `mcp:call` scope, choose the default `?profile=gateway` or switch
to `coding` (40 tools) / `full`, and check `tools/list` with the documented
`X-MCP-Profile` and `X-MCP-Tool-Count` headers — then three host cards with four
copyable config blocks: Claude Code (`.mcp.json`), Cursor (`.cursor/mcp.json`),
VS Code (`.mcp.json`) and Codex (`~/.codex/config.toml`). The endpoint
`https://mcp.zielu.uk/mcp?profile=gateway`, file paths, headers and environment
variable names come from `console/docs/hosts/*.md`, `console/README.md` and
`src/start-data.ts`; blocks use only `${AENV_TOKEN}` / `${env:AENV_TOKEN}` /
`bearer_token_env_var = "AENV_TOKEN"` placeholders and contain no token or
secret values.

Every block has a keyboard-reachable **Copy/Copiuj/Kopieren/Copiar/Copier/
Копіювати** button (`type="button"`) whose accessible name includes the host
and file, and whose `aria-live="polite"` message reports the copied state in the
active language. Each `<pre>` has `tabIndex={0}`, `role="region"`, a localized
`aria-label` and `overflow-x: auto`; at 391 px both the blocks and the page have
zero horizontal overflow. New copy keys live in `lazy-*.ts` (six languages) and
the nav label in the six base catalogues. `console/tests/site-start-data.test.ts`
checks the four blocks against `console/docs/hosts/*.md`, placeholder-only
content, source attributes, the six language copies and a real JSDOM render with
copy, `aria-live` and focus checks; it is part of the console `npm test` chain.
`qa-r105.mjs` verifies all six languages at 1440 and 391 px: three steps, three
host cards, four blocks, click and keyboard (Enter/Space/Tab) copy, 0 axe
violations, 0 overflow, console errors 0, and 200 WebP responses for the eight
lazy gallery screenshot URLs per language. Version stays 0.1.72; budgets and
Lighthouse thresholds are unchanged. The unused `layouts.ts` tells strings were
shortened slightly to keep the initial main JS under its 100 kB gzip limit after
adding the new nav item (final: main JS 99.9 kB, EN page 111.8 kB; ES lazy
gallery set 1797.6/1800 kB unchanged; gallery untouched, no new tile).

### Events capability notes updated for delivery log, replay and list_changed (R102)

The `#learning` capability notes in all six site languages (EN, PL, DE, ES, FR,
UK) now describe the R97 events surface and keep the seven-card layout by
splitting the events and webhook text into two short cards instead of enlarging
one: **Events for the agent** and **Signed webhooks with log and replay**. Facts
and numbers come only from `console/docs/events.md` and this changelog. The
first card keeps `events/list`, `events/poll` (cursor, `since`, `maxEvents`,
`hasMore`, `truncated`, `nextPollMs`, 24 h buffer, 500 entries, 512 KiB) and
`events/stream` over SSE or stdio (`Last-Event-ID`, heartbeats,
`notifications/events/end`), and adds `notifications/events/list_changed` for
open streams of the same token when a webhook subscription is created
(`created`), expires by TTL (`expired`) or is deleted (`deleted`), with no event
body, URL or secret in the frame. The second card states that webhook delivery
is off by default (`AGENT_ENV_EVENTS_WEBHOOK_ENABLED=1`), keeps the Standard
Webhooks signature (`webhook-signature`: HMAC-SHA256), 5 attempts and HTTPS-only
SSRF checks, and adds the R97 delivery log (`events/deliveries`: light attempt
records with outcome, `httpStatus` and error, a `result` filter with
`delivered`/`failed` aliases, and no event body, data, endpoint URL, secret or
headers), replay (`events/replay`: resend by original `webhookId` or up to 10
events after a cursor, new `webhook-id` and fresh signature, logged with
`replay: true`, default limit 10 events per minute per token) and the
`notifications/events/list_changed` behaviour. `console/tests/site-accuracy-data.test.ts`
checks the new markers (`events/deliveries`, `events/replay`,
`notifications/events/list_changed`, `webhookId`, `replay: true`) in all six
language copies; README updated. Version stays 0.1.72, no budget or threshold
change.

An eight-theme console axe scan (`AXE_THEME=all npx tsx scripts/axe-scan.mts`)
found no `heading-order` or `color-contrast` defect on the new cards. It did
surface two existing source defects, fixed at source: the scrollable memory
snapshot list in `?view=timeline` now has `tabIndex={0}` so keyboard users can
scroll it (`scrollable-region-focusable` in seven themes), and the sand theme's
`--warn` token changed from `#7a5300` to `#6f4a00` so the cost-attribution
status cell reaches 5.07:1 instead of 4.38:1. Proof files under
`docs/proof-ui/axe*.json` and `axe-report.md` were regenerated by the scan.

### Host smoke: webhooks and remaining event sources through the real client (R103)

Extended `console/tests/host-smoke.test.ts` (same real SDK client, loopback, no
public network) with the surfaces that were still outside the smoke. New
`events/poll` source scenarios check light events with no file content, task
result, message or secret: `file.changed` after a write to the isolated
workspace with `path`/`scope` watch arguments, `artifact.deleted` after the
real `artifact_delete` tool removes the R86 artifact, `task.finished` from a
real durable task completion, and `skill.promoted` from a real skill-gate
promotion (data only `{ slug }`). New webhook scenarios run with
`AGENT_ENV_EVENTS_WEBHOOK_ENABLED=1`, `AGENT_ENV_EVENTS_WEBHOOK_ALLOW_HTTP=1`,
`AGENT_ENV_EVENTS_WEBHOOK_ALLOW_PRIVATE=1` and short poll/backoff values,
against a local HTTP receiver on loopback, and restore the environment and
close the receiver and streams in `finally`: enabled `server/discover`, Server
Card and `events/list` advertise `webhook` and the five webhook methods;
`events/subscribe` returns a `whsec_` secret once (later `events/subscriptions`
do not return it and token B sees no token A subscriptions); `submit_feedback`
delivers an event whose `webhook-id`, numeric `webhook-timestamp` and
HMAC-SHA256 `webhook-signature` pass Standard Webhooks verification, with no
message or secret in the body; `events/deliveries` has the matching
`delivered` attempt without content, URL, secret, headers or body/data;
`events/replay` by `webhook-id` gets a new `msg_replay_` id with a valid
signature and the log records `replay: true`; `notifications/events/list_changed`
arrives in token A's `events/stream` on `created` and `deleted` with no URL or
secret and never in token B's stream; `events/unsubscribe` stops later
deliveries. After clearing the switch, `events/subscribe` is refused with
JSON-RPC `-32000` and a hint with `AGENT_ENV_EVENTS_WEBHOOK_ENABLED=1`, and
`server/discover`, the Server Card and `events/list` carry only
`["poll", "stream"]` with no webhook methods. No server change was needed and
`events-extension.ts` was not edited; it stays compatible with the R100
delivery summary and CLI filters. Every scenario keeps the 15-second step
timeout, 90-second watchdog, cleanup in `finally`; local smoke time is about
5.0 s inside the test and about 6.2 s for the whole `tsx` process, below the
10-second target. Documentation updated in `console/docs/host-smoke.md` and
`console/README.md`. No tool, schema, ranking, control set, threshold or version
changed: 378 tools in 52 groups, gateway five entries, 2,443 measured tokens,
version stays 0.1.72. Fresh `dependency-scan.md` from `security:scan` included.
### Discovery console view (R101)

Added the read-only `?view=discovery` view (**Server card & catalog**) in the
sidebar and the Ctrl/Cmd+K palette. `GET /api/discovery` (scope `traces:read`)
probes the local loopback server for `/server-card`,
`/.well-known/ai-catalog.json` and `/.well-known/agent-feedback` with their
proper Accept types, and returns status, content type, ETag, the `304` result
with `If-None-Match`, the `406` result with a bad Accept, and whitelisted
parsed fields without secrets or a tool list. The view shows `serverInfo`,
card version, catalog `specVersion`, remotes, `extensionsInfo` (Skills, Tasks,
Events), feedback media type, endpoint probes and a collapsible Raw JSON block
with copy. Added 69 catalog keys in PL, EN, DE, ES, FR and UK (catalog 7269
keys), defensive parser `console/src/lib/discovery.ts`, tests
`console/tests/discovery.test.ts` and `console/tests/discovery-view.test.ts`,
route entries in the width/axe scripts, docs `console/docs/discovery.md` and
browser proof `console/docs/proof/discovery-a11y.md` with refreshed screenshots
`discovery-pl-1440.png`, `discovery-en-1440.png`, `discovery-pl-375.png`.
Version stays 0.1.72; tools, ranking and gates are unchanged.

### Feedback counter scope note (R99)

Added a short localized caption under the **Feedback summary** heading in
`?view=feedback`: with a `type` or `tool` filter it says that counts and report
totals reflect the active type/tool filter and selected time range; without
those filters it says counts and totals cover all feedback in the selected time
range (including when only `range` is set). No API changes. Added 2 catalog keys
(`feedback.summary.filteredScope`, `feedback.summary.rangeScope`) in EN, PL, DE,
ES, FR and UK, bringing the catalog to 7200 keys; no new hardcoded UI text.
`console/tests/feedback-view.test.ts` checks the caption with filters, without
filters, after clearing filters, in the filtered-empty state and after
`popstate`. Refreshed proof screenshots include
`feedback-filtered-en-1440.png` and `feedback-popstate-pl-1440.png`; version
stays 0.1.72.

### Console gallery adds the feedback view and capability notes (R98)

The `#console` gallery now shows the R95 `?view=feedback` console route as a
fourth tile in the **New views** group beside `quality`, `learning` and
`search`, in all six site languages (EN, PL, DE, ES, FR, UK) in the default
phosphor theme. `scripts/capture-console-gallery.mjs` seeds `feedback.jsonl` in
its temporary `AGENT_ENV_HOME` with ten reports across all seven protocol types
(three bug reports in the last seven days, one older bug and six other types),
opens the real `?view=feedback` route backed by `GET /api/feedback` and applies
the active `type=bug` and `range=week` filters through the UI selects. Every
feedback capture checks the localized heading and filter labels, the URL and
selected filter values, the three filtered rows, the clear-filters control and
the rendered type/tool counters (bug 3, all other types 0, `tool_search` 1,
`fs_read` 1, `code_mode_exec` 1), then saves a 1440×900@2x screen. Each new
view writes WebP 640w and 1280w with `srcset` and fixed 16:10 dimensions. The
canonical manifest `src/console-gallery.generated.json` and the six lazy
`src/console-gallery-data/gallery-<lang>.json` slices now carry 168 captures
(144 theme shots + 24 new views) and 336 WebP files. Per language this is 28
shots and 56 lazy files: the fourth new view adds its 640w/1280w pair to every
language, so the previous 54 lazy files could not stay at 54 with the new view
in place; the lazy set stays inside the unchanged 1800 kB per-language budget —
PL 1716.8 kB, EN 1645.5 kB, DE 1743.3 kB, ES 1797.6 kB, FR 1755.8 kB and
UK 1739.5 kB. All six gallery copy blocks add `routeNames.feedback`,
`newViewDescriptions.feedback` and update the count label to 4 new views.
`scripts/check-images.mjs`, `scripts/check-budget.mjs` and
`console/tests/site-gallery-data.test.ts` expect four new views, 168 captures,
336 WebP files, six slices and 56 lazy files per language.

The `#learning` capability notes now use seven short cards in all six
languages, with facts and numbers taken only from `console/docs/feedback.md`,
`console/docs/large-results.md`, `console/docs/events.md` and this changelog:
agent feedback (`submit_feedback`, seven types, 1–4,000 characters, 1 MiB /
5,000 entries, 20 reports per agent per hour, `/.well-known/agent-feedback`,
`GET /api/feedback`); the feedback console view (R85/R90/R95, `?view=feedback`,
type/tool/range filters including custom range, URL state and back/forward,
API counters for the active filter, 240-character messages, `traces:read`); large
results (R86, complete or artifact, 24,000-byte default inline limit,
`resource_link`, `agentenv://artifacts/<id>/content`,
`GET /api/artifacts/<id>`, `?largeResults=complete`, `RESULT_TOO_LARGE`);
events (R89/R92, `events/list`, `events/poll` with cursor/since/maxEvents/
hasMore/truncated/nextPollMs, `events/stream` over SSE/stdio with
`Last-Event-ID` and `notifications/events/end`, six event types, 24 h buffer /
500 entries / 512 KiB); and signed webhooks (R94, off by default,
`AGENT_ENV_EVENTS_WEBHOOK_ENABLED=1`, `events/subscribe`, `events/unsubscribe`,
`events/subscriptions`, Standard Webhooks `webhook-signature` HMAC-SHA256,
retries up to 5 attempts, HTTPS only with private/loopback/link-local/metadata
targets and redirects refused). The existing Server Card and Skills cards stay.
`console/tests/site-accuracy-data.test.ts` checks the new markers in all six
language copies. README updated; version stays 0.1.72, no budget or threshold
change.

### Host smoke: Events stream, type filters and token isolation (R96)

Extended `console/tests/host-smoke.test.ts` (same real SDK client, no public
network, no separate server process) with the R92 and isolation surfaces.
`events/list` now checks the six types, `delivery: ["poll", "stream"]` for
every type, `deliveryModes`, `bufferTtlMs`, `maxEvents`, cursor paging with
`limit`/`nextCursor` and refusal of an invalid cursor; the Events capability
must list `events/list`, `events/poll` and `events/stream` while
`events/subscribe` stays unadvertised with webhooks off by default (R94).
`events/poll` checks `hasMore`, `truncated`, `nextPollMs` and the R92
`arguments.type` filter. Two additional agent tokens A and B are minted
through claim and token endpoints: A creates a large R86 artifact and a
feedback report; B gets a refusal on `resources/read` of A's artifact URI with
no content or secret, A still reads its own artifact, and B does not see A's
artifact or feedback events through `events/poll` cursor or `since`,
`events/stream`, or occurrence data in `events/list`. New `events/stream`
scenarios through the SDK notification handlers cover the `active` frame and
subscription id, a live `notifications/events/event` after `submit_feedback`
with no message, content or secret, the `arguments.type` stream filter,
heartbeat with shortened `AGENT_ENV_EVENTS_HEARTBEAT_MS=100`, TTL end with
`AGENT_ENV_EVENTS_STREAM_TTL_MS=350` (`notifications/events/end`, reason
`ttl`), resume from `cursor` and from a dedicated client with the
`Last-Event-ID` header (backlog then live, each event once, no duplicate
event ids), and the per-token limit (three concurrent streams open, a fourth
is refused with `-32000` and `limit 3`, and after disconnect a new stream opens
again). Every scenario has a 15-second timeout, closes its streams/clients and
restores environment overrides in `finally`; the 90-second watchdog and temp
home cleanup stay. No server change was needed: all added scenarios passed
through the real client. Local smoke time is about 3.5–5.0 s inside the test
(about 4.3–6.4 s for the whole `tsx` process; up to about 6 s inside under
parallel gates). Documentation updated in
`console/docs/host-smoke.md` and `console/README.md`. No tool, schema, ranking,
control set, threshold or version changed: 378 tools in 52 groups, gateway
five entries, 2,443 measured tokens, version stays 0.1.72.

### Feedback filtered counters and popstate sync (R95)

`GET /api/feedback` now computes `counts.byType` and `counts.byTool` from the
entries that match `range` plus the optional `type` and `tool` filters, so the
counters agree with `total` and the filtered list; without those filters the
in-range counters are unchanged. `console/tests/feedback.test.ts` covers store
and API counters with type only, tool only, combined type/tool, hour/day/custom
ranges, empty filtered counters and the unfiltered baseline. The `?view=feedback`
view renders the API counters for the active filter without client recounting or
overwriting and keeps one `aria-live` status region (the duplicate live
attributes on summary/list were removed). A `popstate` listener reads filters
from the URL on history back/forward and reloads through the normal filter
request without calling `replaceState`. `console/tests/feedback-view.test.ts`
covers filtered counters, single live region and `history.back()`. Proof updated
in `console/docs/proof/feedback-a11y.md` (96 axe scans for the active-filter and
post-popstate states, width checks, refreshed screenshots). Version stays
0.1.72; catalog keys stay at 7198 (no new UI text).

### Feedback console view filters (R90)

Added filters to `?view=feedback` using the existing `GET /api/feedback`
parameters without changing the API: type (all seven protocol types or all),
tool (options from the response's `byTool`, excluding the `unspecified` bucket,
plus all) and time range (`hour`, `day`, `week`, `month`, `all`, or `custom`
with ISO `from`/`to`). Filters are sent on the first request and on **Show
more** with the cursor; changing a filter resets the cursor and list. Filter
state lives in the URL (`?view=feedback&type=bug`), defaults are omitted, and
`view`, `lang`, `q` and `tab` are preserved. Empty results after a filter show
a separate localized message with **Clear filters**; loading and error states
stay the same. Added list labels, keyboard focus styles, an `aria-live` count
status/count region and 18 catalog keys (`feedback.filters.*`,
`feedback.range.*`, `feedback.filteredEmpty.*`, `feedback.live.count`) in EN,
PL, DE, ES, FR and UK. `console/tests/feedback-view.test.ts` covers filter
queries, cursor reset, filtered show more, URL state, filter parsing, invalid
fallbacks, filtered empty state, catalog coverage and the i18n gate. Proof in
`console/docs/proof/feedback-a11y.md` (144 axe scans, 72 width measurements,
refreshed screenshots). Version stays 0.1.72.

### Real MCP client host smoke (R93)

Added `console/tests/host-smoke.test.ts`, included at the end of `npm test` and
covered in `console/docs/host-smoke.md` and `console/README.md`. The smoke boots
the console on a loopback port with an isolated temporary `AGENT_ENV_HOME` and a
temporary token, then uses the real SDK client (`@modelcontextprotocol/client`,
Streamable HTTP) to check `initialize`, `server/discover` (identity,
`io.modelcontextprotocol/skills`, `io.modelcontextprotocol/events`, declared
resources), the Skills methods (`skills/list`, `skills/get`, promoted only,
`resources/read` digest/size), the Events methods (`events/list`, `events/poll`
with `artifact.created` and `feedback.created` events without content or
secrets), a large R86 result (`resource_link`, full artifact via
`resources/read`, exact size and sha256, `complete:false`), a small inline
result, the public discovery documents (`/server-card`,
`/.well-known/ai-catalog.json`, `/.well-known/agent-feedback`: status, media
type, ETag/304, 406 on a bad `Accept`) and an unauthenticated `/mcp` 401 with
no token, path, secret or stack leak. The smoke found that
`/.well-known/agent-feedback` used the plain well-known helper and lacked
ETag/304 and 406; the route now uses the shared discovery-document path with
`application/json`, sends `Vary`, CORS and cache headers, returns 304 for a
matching `If-None-Match` and 406 `not_acceptable` for `Accept: text/html`; the
document shape is unchanged. The check also runs in the `Operator console` CI
job through `npm test`. Local smoke time is about 2.2 s (about 3.3 s for the
whole `tsx` process); each step has a 15 s timeout and a 90 s watchdog, the
port is chosen by the OS, and clients, server, background stores and the
temporary home are cleaned up. No tool, schema, ranking, control set,
threshold or version changed: 378 tools in 52 groups, gateway five entries,
2,443 measured tokens, version stays 0.1.72.

### Site quality sync with control12 and capability notes (R87)

Synced the marketing site with the real R84/R78/R82/R83 server data in six
languages. The quality section is now `#quality` (`#accuracy` stays as an anchor
alias) and shows nine frozen measurement sets (`control4`–`control12`, 575
queries) from `src/accuracy-data.ts`: the chart and table show only blind
first-run baselines (0.433, 0.571, 0.733, 0.933, 0.917, 0.900, 0.571, 0.743,
0.583). `control12` (72 queries, SHA-256
`dafc5fe10bc0e5d1b6741664924c154595a40e0d4539d85db9131f4292627852`) gets a
separate baseline-vs-after-fix panel: blind baseline 0.583 / 0.722 / 0.641,
no-tool 12/12; after-fix rerun 1.000 / 1.000 / 1.000, no-tool 12/12, with
explicit baseline and regression wording. The informational combined box shows
all 12 sets (755 queries): 0.987 / 0.999 / 0.992, no-tool 97/97, labelled as
current after-fix metrics including tuning sets control1–control3.
`scripts/check-facts.mjs` validates every set against the committed reports and
query files, recomputes the combined row from `control.json`, and uses the new
shared strict validator `scripts/lib/control12-validation.mjs` for
`control12.json`/`control12.md` (types, ranges, checksum, docs, after-fix and
combined); `console/tests/site-accuracy-data.test.ts` covers the new data and
negative mutated cases. All six language copies get short capability mentions in
`#learning` without invented counts: agent feedback (`submit_feedback`,
`/.well-known/agent-feedback`, `GET /api/feedback`), Server Card/AI Catalog
(`/server-card`, `/.well-known/ai-catalog.json`) and Skills over MCP
(`skills/list`, `skills/get`, only `promoted`, `resources/read`). The six
existing `?view=quality` gallery captures were refreshed from the updated console
quality view (still 162 captures / 324 WebP, same budgets). README updated; no
version bump (0.1.72).

### Feedback console view (R85)

Added the read-only `?view=feedback` console route for R78 agent feedback. It
reads `GET /api/feedback` (`traces:read`) through the defensive view model in
`console/src/lib/feedback.ts` and shows totals, all seven type counters, tool
counters, the shortened message (240 characters), tool name and timestamp for
each report, plus **Show more** cursor paging. Missing endpoint (`404`/`405`),
disabled token or missing scope (`401`/`403`), unreadable data and other
failures render separate localized states with retry; malformed rows are
skipped, and raw `feedback.jsonl` lines, agent/session identifiers, extra
fields and secrets never reach the screen. The route is in the sidebar,
command palette, width proof and axe scan. New catalog keys: `nav.feedback`,
`navShort.feedback` and `feedback.*` (title, badge, subtitle, loading, refresh,
note, summary, counts, list, item, more, empty, error and seven type labels) in
EN, PL, DE, ES, FR and UK; the i18n gate stays at zero hardcoded UI text and no
version bump. `console/tests/feedback-view.test.ts` covers parsing, all states,
paging, route registration and catalog coverage. Documentation is in
`console/docs/feedback.md`; version stays 0.1.72.

### R91 collision probes for large results/artifacts and feedback

Added a frozen 24-query probe file `console/scripts/agent-ux-r91-probes.json` (4 probes per language in EN, PL, DE, ES, FR, UK; SHA-256 `a521d8424cdedfff43fa869d302575d7f643cb4d453c7dfa1aa18a4e8f3ed89c`, sidecar `.sha256`) and runner `console/scripts/agent-ux-r91-probes.mts`, kept outside `controlSets` and the quality module. The probes were frozen when main had R85 and R86; R89 events (`5f4f236`) landed during the round after the first run and adds MCP methods (`events/list`, `events/poll`), not tools, so `tool_search` has no events tool to rank and the frozen probe file was not changed; R90 feedback changes are not on main and the R85 feedback view is console-only. The probes cover surfaces present on main: artifact read/grep/list vs ordinary `fs_read`/`git_diff`/`http_request`/`web_fetch` and full-result requests; feedback submission vs ordinary note; and feedback report reading (console/API only, expected no tool) vs `submit_feedback`. First probe run: top-1 0.667 (16/24), top-3 0.667, MRR 0.667, no-tool 0/2, 8 misses in four classes. General after-fix changes in `tool-search.ts`: artifact synonyms across ES/FR/DE/UK, German full/HTTP request vocabulary (`hol`/`hole`, `komplette`/`komplett`, `Antwort`, `Anfrage`), Spanish `enviar opinión` and French `envoyer retour` feedback phrase aliases, and a read/list feedback guard that returns no tool while excluding send/submit and bug/missing-feature/report cues (the first broad guard touched control12 `c12-01` and R88 `r88-02` and was narrowed before the after-fix run). After-fix probe rerun: top-1 1.000 (24/24), top-3 1.000, MRR 1.000, no-tool 2/2, 0 misses. Regression unchanged: control1–control3 0.950/0.988/0.967, 0.917/1.000/0.953, 0.975/1.000/0.983; control4–control12 1.000/1.000/1.000 with no-tool 6/6, 5/5, 6/6, 6/6, 6/6, 6/6, 10/10, 10/10, 12/12; combined 755 queries 0.987 / 0.999 / 0.992, no-tool 97/97; hard base/x1 0.939/1.000/0.965, x3 0.939/0.970/0.958, x5 0.939/0.970/0.961; scale scenarios 1.000, benchmark x1 0.850/0.950/0.892, x3 0.867/0.933/0.902, x5 0.867/0.933/0.903; R68 28/28, R80 24/24 and R88 24/24 probes. Reports: `docs/proof-agent-ux/r91-probes.{md,json}`, `docs/agent-ux.md`, `control.*`, `hard.*`, `scale.*`. Version stays 0.1.72.

### R88 collision probes and general log/capability collision fixes

Added a frozen 24-query probe file `console/scripts/agent-ux-r88-probes.json` (4 probes per language in EN, PL, DE, ES, FR, UK; SHA-256 `5bfd8c0ddf4d70745979f4668381fed196c9aea585e4469b93af65ffe2cb2381`, sidecar `.sha256`), written with a new method before its first run and kept outside `controlSets` and the quality module; the runner is `console/scripts/agent-ux-r88-probes.mts`. Probes cover intent collisions between new surfaces and older tasks: test in sandbox/container vs whole-suite rerun after failure; feedback/bug question vs add note or show logs; server capability, skills or card question vs direct tool run request; time/time-zone vs recurring reminder; git working-tree presence vs diff. First probe run (on `main` with R85/R86): top-1 0.833 (20/24), top-3 0.917, MRR 0.868, 4 misses: DE `process_logs` behind `process_list`, ES `app_logs` behind `interaction_log_query`/`git_log`, UK log request with no result, and UK `що вміє цей MCP-сервер?` pulled bridge tools instead of `capability_lookup`. General after-fix changes in `tool-search.ts` and `capabilities.ts`: direct log nouns boost tools named `log`/`logs` (`x1.5`) using only the direct query term (not history synonyms, which had briefly regressed control3/control4/hard and was corrected before the rerun); Spanish/German/Ukrainian app synonyms and Ukrainian log/process vocabulary; Ukrainian capability question patterns (`що вміє`, `що може робити`, `які функції/можливості ... сервер`) and capability keywords. After-fix probe rerun: top-1 1.000 (24/24), top-3 1.000, MRR 1.000, 0 misses. Regression unchanged: control1–control3 0.950/0.988/0.967, 0.917/1.000/0.953, 0.975/1.000/0.983; control4–control12 1.000/1.000/1.000 with no-tool 6/6, 5/5, 6/6, 6/6, 6/6, 6/6, 10/10, 10/10, 12/12; combined 755 queries 0.987 / 0.999 / 0.992, no-tool 97/97; hard base/x1 0.939/1.000/0.965, x3 0.939/0.970/0.958, x5 0.939/0.970/0.961; scale scenarios 1.000, benchmark x1 0.850/0.950/0.892, x3 0.867/0.933/0.902, x5 0.867/0.933/0.903; R68 probes 28/28 and R80 probes 24/24. Reports: `docs/proof-agent-ux/r88-probes.{md,json}` (first run and after-fix rerun), `docs/agent-ux.md`, `control.*`, `hard.*`, `scale.*`. Version stays 0.1.72.

### Control12 independent measurement set and R84 after-fix rerun

Added a new frozen 72-query measurement set `control12` in `console/scripts/agent-ux-control12-queries.json` (SHA-256 `dafc5fe10bc0e5d1b6741664924c154595a40e0d4539d85db9131f4292627852`, sidecar `.sha256`, config `sha256`, role `measurement`, never in ranking code and never blocking CI) written with a new method after R80: project and life context plus new-feature requests (reporting a bug or missing feature to the agent, asking about feedback, and discovering what the MCP server can do). It has 60 task queries (10 each in EN, PL, DE, ES, FR, UK; 27 with a realistic typo or missing diacritics), 6 consumer no-tool requests (including 2 weather) and 6 out-of-catalog concept requests (one per language). The file was frozen before its first run. First run on `main` commit `6f7ac87` (R78/R82/R83 included, 378 tools in 52 groups): top-1 0.583 (42/72), top-3 0.722, MRR 0.641, no-tool 12/12 (6/6 consumer including 2/2 weather and 6/6 out-of-catalog), 30 misses; all three thresholds missed (margins -0.267 / -0.198 / -0.209), status `POMIAR — poniżej progu`. The 30 misses were grouped into nine general classes: feedback/bug/feature reporting (10), server capability discovery (6), recurring reminder/schedule creation (5), whole-suite rerun in failure context (3), git working-tree check without `if` (1), failed-test read with typo (1), shared-task add with `API docs`/German separable verb (2), context time question with typo (1), French note phrase (1). In a separate R84 after-fix round they were fixed with general vocabulary, phrase and intent changes only (multilingual feedback reporting and capability-question aliases, capability keywords, recurring-weekday aliases, whole-suite rerun preference only for failure context, git check presence fallback, French failure/typo vocabulary, API documentation and German separable add aliases, English time pattern and French note phrase); control12 was rerun unchanged as `control12-after-fix`: top-1 1.000 (72/72), top-3 1.000, MRR 1.000, no-tool 12/12, 0 misses, margins +0.150 / +0.080 / +0.150, status `POMIAR`; the first run stays recorded in `docs/agent-ux.md`, `control12.*` and the quality table. Regressions unchanged: control1–control3 0.950/0.988/0.967, 0.917/1.000/0.953, 0.975/1.000/0.983; control4–control11 1.000/1.000/1.000 with no-tool 6/6, 5/5, 6/6, 6/6, 6/6, 6/6, 10/10, 10/10; combined 755 queries 0.987 / 0.999 / 0.992, no-tool 97/97; hard base/x1 0.939/1.000/0.965, x3 0.939/0.970/0.958, x5 0.939/0.970/0.961; scale scenarios 1.000, benchmark x1 0.850/0.950/0.892, x3 0.867/0.933/0.902, x5 0.867/0.933/0.903; R68 probes 28/28 and R80 probes 24/24. Reports updated: `control.{md,json,svg}`, `control12.{md,json}`, `docs/agent-ux.md`, `docs/tool-search-quality.md`, `eval.*`, `src/lib/tool-search-quality.ts`, `capability-map.md`, and the quality-data test coverage through the generated module. Version stays 0.1.72.

### Events: poll with a cursor and real sources (R89)

R89 closes gap L2 from the round 11 research. `server/discover` and
`/server-card` advertise `io.modelcontextprotocol/events` (SEP-3415) with two
MCP methods, not tools: `events/list` lists event types with `inputSchema`,
`payloadSchema`, `delivery: ["poll"]` and pagination, and `events/poll` returns
lightweight occurrences for one type with `cursor` (`null` starts from now),
`since`, `arguments` filters, `maxEvents` pagination, `hasMore`, `truncated`
and `nextPollMs`. Real sources feed a durable, atomic, bounded log under
`$AGENT_ENV_HOME/events/`: `feedback.created` (accepted feedback id/type/tool
only, never the message or a secret), `task.finished` (completed, failed or
cancelled task), `artifact.created` and `artifact.deleted` (R86 store),
`file.changed` (poll a watched workspace or sandbox path; hash baseline,
metadata only, path escape refused) and `skill.promoted` (skill gate). Buffer
TTL 24 h (`AGENT_ENV_EVENTS_TTL_MS`), 500 entries (`AGENT_ENV_EVENTS_MAX_ENTRIES`)
and 512 KiB (`AGENT_ENV_EVENTS_MAX_BYTES`); old events are pruned and a stale
cursor answers `truncated: true`. Events are redacted and limited to triage
fields; a token sees its own events and shared system events, the operator sees
all. Poll only this round; push and webhook stay off and are the next steps in
the research order poll, push, webhook. No tool, schema, description or
annotation changed: 378 tools in 52 groups, gateway five entries and 2,443
measured tokens, snapshot unchanged. Proof: `docs/events.md` and the R89
section in `docs/agent-ux.md`; tests in `tests/events-extension.test.ts`.
Control sets, hard and scale stay unchanged. Version stays 0.1.72.

### Events: push stream with resume, heartbeat and TTL (R92)

R92 adds the push step of SEP-3415 (`io.modelcontextprotocol/events`):
`events/stream` keeps one subscription open for one event type and pushes
`notifications/events/active`, `event`, `heartbeat` and `end` over the
request's Streamable HTTP SSE response (or stdio notifications). It uses the
same six event types, redaction, forbidden keys, token isolation and durable
buffer as `events/poll`. `cursor` or `Last-Event-ID` replays the retained
backlog first and then follows live events; no cursor starts from now, `since`
replays from a time, and `arguments` applies the same type filters. Heartbeat
runs every `heartbeatMs` (default 15 s, `AGENT_ENV_EVENTS_HEARTBEAT_MS`); TTL
ends the stream with `notifications/events/end` (default 5 min,
`AGENT_ENV_EVENTS_STREAM_TTL_MS`). Disconnect aborts the request and releases
the slot; each token may hold 3 streams (`AGENT_ENV_EVENTS_MAX_STREAMS_PER_TOKEN`,
50 total via `AGENT_ENV_EVENTS_MAX_STREAMS`), over the limit answers `-32000`.
`events/list`, the extension capability and `/server-card` advertise
`delivery: ["poll", "stream"]` and `events/stream`; clients without streams
keep using `events/poll`. Webhook `events/subscribe` stays off for R93. No
tool, schema, description or annotation changed: 378 tools in 52 groups,
gateway five entries and 2,443 measured tokens, snapshot unchanged. Proof:
`docs/events.md` and `tests/events-extension.test.ts` (live event, filters,
resume from cursor and `Last-Event-ID`, heartbeat, TTL end, stream limit,
isolation, no content/secrets, `file.changed`, poll still works). Control
sets, hard and scale stay unchanged. Version stays 0.1.72.

### Events: opt-in signed webhook delivery (R94)

R94 adds the last delivery mode of SEP-3415 (`io.modelcontextprotocol/events`):
webhook subscriptions behind `AGENT_ENV_EVENTS_WEBHOOK_ENABLED=1`, off by
default. Without the switch `events/subscribe`, `events/unsubscribe` and
`events/subscriptions` answer `-32000` with a hint, and `events/list`, the
extension capability and `/server-card` advertise only `delivery: ["poll",
"stream"]`. With the switch they advertise `"webhook"` and the three
methods; no tool is added (378 tools in 52 groups, gateway five entries and
2,443 measured tokens, snapshot unchanged). `events/subscribe` stores one
subscription per event type with `arguments` filters and a TTL (100 ms–7 days,
default 24 h, `AGENT_ENV_EVENTS_WEBHOOK_TTL_MS`), returns a one-time
`whsec_…` secret and keeps only an opaque digest in
`$AGENT_ENV_HOME/events/webhooks.json` (atomic, under lock, 256 KiB cap).
Deliveries are signed with Standard Webhooks (`webhook-id`,
`webhook-timestamp`, `webhook-signature` = `v1,` + HMAC-SHA256 of
`<id>.<timestamp>.<body>`), use a per-subscription sequential queue, retry with
exponential backoff (`AGENT_ENV_EVENTS_WEBHOOK_BACKOFF_MS`, default 500 ms,
`AGENT_ENV_EVENTS_WEBHOOK_MAX_ATTEMPTS`, default 5, timeout
`AGENT_ENV_EVENTS_WEBHOOK_TIMEOUT_MS`, default 5 s), cap request/response body
size and never follow redirects. Every attempt validates the URL and resolves
DNS, rejects private, loopback, link-local, multicast, reserved and
cloud-metadata addresses, and pins the connection to the checked address;
plain `http` needs the test-only `AGENT_ENV_EVENTS_WEBHOOK_ALLOW_HTTP=1` and
loopback needs the test-only `AGENT_ENV_EVENTS_WEBHOOK_ALLOW_PRIVATE=1`.
Optional `verify: true` sends a Standard Webhooks verification challenge.
Limits are `AGENT_ENV_EVENTS_WEBHOOK_MAX_PER_TOKEN` (default 5) and
`AGENT_ENV_EVENTS_WEBHOOK_MAX_TOTAL` (default 50); subscriptions belong to
their token, the operator sees and removes all, and expired subscriptions or
subscriptions of expired/revoked tokens are removed automatically. The worker
stops with the app. Events stay light and redacted: no message, file/artifact
content or secrets. Proof: `docs/events.md` and `tests/events-extension.test.ts`
(disabled default, one-time secret, signature verified by the receiver, retry
after 500, TTL expiry, limits, http/private/link-local/localhost/metadata URL
refusal, redirect refused, type filter, token isolation, no content/secrets,
no new tools). Control sets, hard and scale stay unchanged. Version stays
0.1.72.

### Events: webhook delivery log, replay and list_changed (R97)

R97 extends the opt-in webhook delivery (R94). Every attempt is logged as a
light record in `webhook-deliveries.json` (in the events directory), atomic
under the events lock with the event buffer TTL (24 h) and entry cap (500):
time, `webhook-id`, attempt, subscription id, event id/seq, `replay` flag,
duration, outcome (`delivered`, `http_error`, `network_error`, `timeout`,
`ssrf_blocked`, `redirect_refused`, `response_too_large`,
`request_too_large`), HTTP status and short error; no event body or data, URL,
secret, headers or owner id in the response. New `events/deliveries` lists it
with `subscriptionId`, opaque `cursor`, `limit` (1–100) and `result` filter
(`delivered`, `failed` or an exact outcome), isolated by token; the operator
sees all, and a removed subscription keeps its log until the log TTL. New
`events/replay` resends one event by `webhook-id` from the log or a cursor
range (up to 10), with a new `msg_replay_…` `webhook-id`, a fresh Standard
Webhooks signature, the same light body, the same retry/timeout/SSRF/queue
limits, no cursor change, `replay: true` log entries and a per-token rate
limit (`AGENT_ENV_EVENTS_WEBHOOK_REPLAY_PER_MINUTE`, default 10 per minute).
Open `events/stream` subscriptions on the same token (SSE or stdio) receive
`notifications/events/list_changed` with `reason` `created`, `expired` or
`deleted`, `subscriptionId`, `name`, `cursor` and the subscription `_meta`,
without body, URL or secret; another token never receives it. All new methods
are disabled with the webhook switch (clear `-32000` with a hint) and add no
tools: 378 tools in 52 groups, gateway five entries and 2,443 measured tokens
unchanged; ranking unchanged. Proof: `docs/events.md` and
`tests/events-extension.test.ts` (log without secrets/URL/headers, cursor,
limit, result filter, isolation, TTL and cap, replay signing and rate limit,
list_changed for the right token only, disabled errors). Version stays 0.1.72.

### Events: delivery summary and webhook CLI filters (R100)

R100 adds `summary` to `events/deliveries`: `{ attempts, delivered, failed,
byResult }` counted from the same filtered set as the query (`subscriptionId`,
`outcome` and the cursor range), before `limit` pagination. Empty matches
return zero counters and an empty `byResult`; replay attempts are counted,
TTL-pruned attempts are not, another token never sees a foreign summary, and
the operator sees all. The outcome filter accepts `outcome` (delivered,
failed, or an exact outcome) with `result` kept as the older alias; no event
content, URL, secret or headers enter the response. The local `events
deliveries` CLI in the console stdio CLI adds `--outcome`/`--result`,
optional `--subscriptionId` (aliases `--subscription-id`, `--subscription`),
`--limit` and `--cursor`, and prints the same JSON shape and summary as the
MCP method. Tests in `tests/events-extension.test.ts` cover the CLI and MCP
parity, summary without filters, filtered by outcome, after replay, empty
filters, token isolation, operator visibility and TTL. Console panel and i18n
files are untouched. Docs: `docs/events.md`, `README.md`. No new tools (378 in
52 groups, gateway five entries and 2,443 measured tokens), ranking unchanged,
version stays 0.1.72.

### Large results: complete or artifact, never a silent preview (R86)

R86 closes gap L4 from the round 11 research. The runtime envelope for tool
results now measures the inline limit in UTF-8 bytes (24,000 by default;
`?maxOutputChars=` 1,000-200,000) and, above the limit, stores the complete
secret-redacted result under `$AGENT_ENV_HOME/artifacts` and returns a short
summary plus a `resource_link` (`agentenv://artifacts/<id>/content`,
`text/plain`, size and sha256) instead of a silent preview. The summary carries
`complete: false`, `incomplete: true`, exact `totalBytes`, `previewBytes`,
`omittedBytes`, `sha256`, preview head/tail, `retrieval` (`resources/read`,
`artifact_read`/`artifact_grep`, `GET /api/artifacts/<id>`) and an explicit
`oldClientFallback` when the client did not declare `resources`.
`?largeResults=complete` (`AGENT_ENV_LARGE_RESULTS_MODE=complete`) returns the
full result inline with `complete: true`, `omittedBytes: 0` and the same link.
No room for an artifact is an explicit `RESULT_TOO_LARGE` error with a smaller-range hint, never a preview. Tools that used to cut their own text now return
the full text and declare their byte limit: `fs_read`, `http_request`,
`web_fetch`, `browser_open`, `app_logs`, `git_diff`, `mcp_apps_diff`,
`code_mode_exec` and workflow step outputs. Artifacts get a TTL (24 h),
per-artifact cap (24 MB), total store cap (128 MB), 200 entries, owner-scoped
IDs, audit redaction and owner-only access in resources and the artifact
tools; the operator sees all. New resource `agentenv://artifacts/{id}/content`
serves the complete text while the old `{id}` slice stays for the console.
No tool, schema, description or annotation changed: 378 tools in 52 groups,
gateway five entries and 2,443 measured tokens, snapshot hash unchanged.
`USAGE_META_TOOLS` is unchanged. Proof: `docs/large-results.md` and the R86
section in `docs/agent-ux.md`; tests in `tests/large-results.test.ts`.
Control sets, hard and scale stay unchanged. Version stays 0.1.72.

### Server Card and AI Catalog discovery before connection (R82)

Added `GET /server-card` with media type `application/mcp-server-card+json` and `GET /.well-known/ai-catalog.json` with `application/ai-catalog+json`, so a host or catalog can discover the server before connecting without learning the tool list. Both documents are built from the shared identity in `console/agent-env-mcp-server/src/lib/server-identity.ts`, which also feeds `server/discover` and `initialize`: name `io.github.LukaszZAtos/agent-env`, product version 0.1.72 from `src/facts.ts`/`console/package.json`, `resourceUrl` and remote URL `<base>/mcp`, transport `streamable-http`, protocol versions `["2026-07-28"]` matching `server/discover`, and `extensionsInfo` for the Tasks extension (`io.modelcontextprotocol/tasks`, equal to `discover.capabilities.extensions`). Responses are public, stable and cacheable with `Cache-Control: public, max-age=3600`, strong `ETag` and `If-None-Match` -> `304`, CORS headers per SEP-2127 and `Vary: Accept`; missing `Accept`, wildcards, the exact card/catalog media type and `application/json` succeed, while an incompatible `Accept` returns a clear `406` JSON error naming the accepted type. Card and catalog contain no tokens, secrets or tool names. `console/tests/server-card.test.ts` validates the card against the locally copied official Server Card schema (`console/tests/fixtures/server-card.schema.json`, no network), checks equality of name, version, resourceUrl, remotes and extensionsInfo with live `server/discover` and `console/package.json`, checks ETag/304, Accept and leak rules, and is part of `npm test`. Documentation is in `console/docs/server-card.md`, with a README mention. Version stays 0.1.72. No ranking thresholds or control sets changed.

### Skills over MCP: `skills/list`, `skills/get` and `skill://` (R83)

R83 closes gap L1 from the round 11 research with the MCP Skills extension
(SEP-2640, `io.modelcontextprotocol/skills`). `server/discover` advertises the
extension and `resources`; the JSON-RPC methods `skills/list` and `skills/get`
publish the six repository playbooks (`skill://mcp-aio/playbook-<id>/SKILL.md`)
and local skills whose R10 gate status is `promoted`. Candidates, demoted and
rejected skills are never listed, fetched or read. Each entry is a complete
SEP-2640 manifest with `sha256:` digests and byte sizes; files are read with
`resources/read` under `skill://mcp-aio/...` and a changed file answers
`SKILL_DIGEST_MISMATCH` until `skills/get` refreshes the manifest. Every
published file passes the audit secret scan; a skill with a hit is excluded
completely (all 6 playbooks are clean; promoted skills are scanned on every
build). Skill content is data, never code: no hooks, scripts, execution or
`directoryRead`. No tool is added to `tools/list`: the catalogue stays at 378
tools in 52 groups, gateway at five tools and 2,443 measured tokens, minimal at 21
tools, and `USAGE_META_TOOLS` is unchanged. Auth, scopes and profiles are the
same `/mcp` token and profile clamping as for tools. `skills/list` and
`skills/get` are methods, not tools (tool names cannot contain `/`). Proof:
`docs/skills-over-mcp.md` and the R83 section in `docs/agent-ux.md`; tests in
`tests/skills-extension.test.ts`. The R82 Server Card
`extensionsInfo` now lists `io.modelcontextprotocol/skills` too. Control1-control11, hard and scale values
stay the same. Version stays 0.1.72.

### Console gallery refreshes usage-learning captures (R81)

The six `?view=learning` tiles in the `#console` gallery now show the current
route with the R70 **Next-tool hint** (`d6a65e6`) and R74 **Failed calls**
(`95c8767`) sections. The capture script seeds `usage-learning.json` with
transitions, hint statistics (`shown` 565, `followed` 508, `expired` 57),
failure counters (120 total, 76 in TTL, 70 hinted, 4 failure pairs) and the
existing tool/query data, so the sections render from the real
`GET /api/usage-learning` server report instead of an empty state. At
1440×900 with `deviceScaleFactor: 2` in the phosphor theme, each learning
capture now scrolls to the live server section and checks that both localized
section headings are visible in the viewport; the other routes are reset to
the top first. All six localized alt texts and new-view descriptions mention
the next-tool hint and failed-calls sections. The WebP files (640w/1280w) are
replaced under the existing manifest entries; totals stay 162 captures, 324
WebP files and 54 lazy files per language, and the manifest checksums in
`src/console-gallery.generated.json` and `src/console-gallery-data/gallery-*.json`
are regenerated. Tests, `check-images` and budgets are unchanged: gallery start
≤ 150 kB, theme switch ≤ 250 kB, lazy set ≤ 1800 kB per language. Version stays
0.1.72.

### Console gallery adds the search probe new view (R76)

The `#console` gallery now shows the R65 `?view=search` console route as a third
tile in the **New views** group, beside `quality` and `learning`. The tile
appears in all six site languages (EN, PL, DE, ES, FR, UK) in the default
phosphor theme, with a localized title and description, fixed 16:10 dimensions
and lazy 640w/1280w WebP files. Each capture at 1440×900 with
`deviceScaleFactor: 2` fills the query field with a localized example (`zapisz
notatkę w pamięci`, `save a note in memory`, `eine Notiz im Gedächtnis
speichern`, `guarda una nota en la memoria`, `enregistrer une note en mémoire`,
`зберегти нотатку в памʼяті`), selects the matching query language and waits
for real scored hits with reasons from the live catalog rendered by the
six-language SearchProbeView. The capture script checks the localized route
heading, query field, query label, selected language, non-empty result list and
`memory_set` top hit before every shot, so no language can fall back silently.
The manifest `src/console-gallery.generated.json` and all six lazy
`src/console-gallery-data/gallery-<lang>.json` slices now carry 162 shots and
324 WebP files: 144 theme shots plus 18 new views (6 languages × quality,
learning, search); each language has 27 shots and 54 lazy files. The canonical
manifest, `scripts/check-images.mjs`, `scripts/check-budget.mjs` and
`console/tests/site-gallery-data.test.ts` now expect three new views and 54
lazy files per language. `src/i18n/copy/lazy-*.ts` add localized
`routeNames.search`, `newViewDescriptions.search` and update the count label to
3 new views; the new-view grid uses three columns on desktop. Budgets are
unchanged: gallery start ≤ 150 kB, theme switch ≤ 250 kB and lazy set ≤ 1800 kB
per language, and all images keep `loading="lazy"`. Version stays 0.1.72.
### General fixes for control11 error classes and after-fix rerun (R80)

Fixed the six largest control11 error classes with general ranking changes only, without query-id, exact-query or tool-name rules, without editing the frozen control11 file or its SHA-256, and without changing thresholds or the measurement role. Time/time-zone questions now use multilingual time-of-day and time-zone vocabulary plus list framing for non-question starts, while schedule intent and `mañana`/morning scheduling keep cron tools for real schedule requests. Git presence detection accepts working-tree/uncommitted vocabulary without a repository word and French `s'il`; presence queries with a status intent boost the status tool (`x2.2`) and demote repository prefix-family siblings (`x0.55`). Shared-task phrases in six languages and leading add/put/setz verbs make `task_add` win over the noun `update`/document tools. Explicit imperative run-command vocabulary in DE/FR/ES/UK separates "run the tests and give a report" from "last test run" so `test_run` wins in a failure context. Ukrainian failure forms (`провалилися`, `не пройшли`) and read-only failure preference keep `test_failures` over `test_rerun_failed`/`test_run`. A general weather-stem no-tool guard in six languages returns no tool for weather questions without an explicit tool operation. The unchanged control11 file was rerun as an after-fix measurement (`control11-after-fix`): top-1 1.000 (70/70), top-3 1.000, MRR 1.000, no-tool 10/10 (6/6 consumer and 4/4 out-of-catalog), 0 misses, margins +0.150 / +0.080 / +0.150, status `POMIAR`; the R77 first run 0.743 / 0.814 / 0.777, 9/10 no-tool and 18 misses stays recorded as the blind baseline. New probes outside control11 in `console/scripts/agent-ux-r80-probes.json` (24 probes, SHA-256 `3645bb7eda306c1883459512ec93b07b190d44ea949483ba8441eb50b77cd658`, same six classes, six languages, not in controlSets) first measured 21/24 and exposed two general gaps (time-question framing for non-question starts and Ukrainian negation in failed-test questions); both were fixed generally and the frozen probes reran at top-1 1.000 (24/24), top-3 1.000, MRR 1.000, no-tool 6/6, 0 misses (reports `docs/proof-agent-ux/r80-probes.{md,json}`). Regressions unchanged from R77/R68: control1–control3 0.950/0.988/0.967, 0.917/1.000/0.953, 0.975/1.000/0.983; control4–control10 1.000/1.000/1.000 with no-tool 6/6, 5/5, 6/6, 6/6, 6/6, 6/6, 10/10; combined 683 queries 0.985 / 0.999 / 0.991, no-tool 85/85; hard, scale and R68 probes 28/28 unchanged. Reports updated: `control.{md,json,svg}`, `control11.{md,json}` (first run and `control11-after-fix`), `docs/agent-ux.md`, `docs/tool-search-quality.md`, `src/lib/tool-search-quality.ts`, `docs/tool-discovery.md`, `eval.*`. Version stays 0.1.72.

### Control11 outcome-described work and life measurement set (R77)

Added `control11`, a frozen 70-query measurement set written with an eighth authoring method: outcome-described everyday work and life requests without tool names, as short contextual commands, "how..." questions, single-action requests and multi-sentence requests in daily project work (repository, tests, CI, dependencies, notes, tasks) and daily life (weather, time, travel, reminders). It has 60 task queries (10 each in EN, PL, DE, ES, FR and UK; 18 with realistic typos or missing diacritics/apostrophes), 6 everyday consumer no-tool requests (one per language) and 4 out-of-catalog concept requests (EN, PL, DE, ES). File `console/scripts/agent-ux-control11-queries.json`, SHA-256 `d1729533f5b713e19bd5bfc5df96eb2cede9777f5d796484c4b06b6e48a15b05` (sidecar `.sha256` and config `sha256`, verified before the run), role `measurement` (non-blocking), thresholds unchanged. First run without tuning: top-1 0.743 (52/70), top-3 0.814, MRR 0.777, no-tool 9/10 (5/6 consumer and 4/4 out-of-catalog), 18 misses; margins -0.107 / -0.106 / -0.073, status `POMIAR — poniżej progu`. Per language (top-1 / top-3 / MRR): EN 0.750 / 0.833 / 0.792 (12), PL 0.833 / 0.833 / 0.833 (12), DE 0.667 / 0.667 / 0.667 (12), ES 0.833 / 0.917 / 0.875 (12), FR 0.727 / 0.818 / 0.776 (11), UK 0.636 / 0.818 / 0.712 (11). No ranking change was made after the first run; all 18 misses stay as measured and are grouped for diagnosis only: time-of-day/time-zone questions (5), git presence/status vs diff/commit and uncommitted nouns (4), "add update X to shared tasks/docs" action-object conflict (4), explicit test-run request in failure/detect context (3), "how do I see failed tests" question in Ukrainian (1), weather no-tool false positive (1). Regressions unchanged from R68: control1–control3 0.950/0.988/0.967, 0.917/1.000/0.953, 0.975/1.000/0.983; control4–control10 1.000/1.000/1.000 with no-tool 6/6, 5/5, 6/6, 6/6, 6/6, 6/6, 10/10; combined 683 queries 0.959 / 0.980 / 0.968, no-tool 84/85; hard and scale match R68 (hard base/x1 0.939/1.000/0.965, x3 0.939/0.970/0.958, x5 0.939/0.970/0.961; scale scenarios 1.000 and benchmark unchanged); R68 probes 28/28. Reports updated: `docs/agent-ux.md` (method, 11-set table, combined 683, gate row, first-run classes), `docs/proof-agent-ux/control.{md,json,svg}`, `control11.{md,json}`, generated `docs/tool-search-quality.md`, `src/lib/tool-search-quality.ts`, `docs/tool-discovery.md`, and this changelog. Version stays 0.1.72.

### Agent feedback: `submit_feedback` and `/.well-known/agent-feedback` (R78)

R78 adds the Agent Feedback Protocol v0.1 binding so an agent can report
missing capabilities, bugs, unclear documentation, unexpected responses,
unhelpful errors, performance problems and other friction with one tool call.
`submit_feedback` (new group `feedback`, 378 tools in 52 groups) takes a
required `type` enum and `message` (1-4,000 characters) plus optional `tool`,
`intent` and `runId`; it returns `{ id, status: "accepted", received_at, type,
rateLimit }`. The tool sits in `gateway` (now five tools in `tools/list`:
four meta-tools plus `submit_feedback`) and in `orchestrator`, `research`,
`ops` and `full`; `minimal` hides it from `tools/list` and `coding` keeps its
40-tool Cursor limit. Reports append atomically to
`$AGENT_ENV_HOME/feedback.jsonl`, pass through the audit secret redaction,
are trimmed oldest-first at 1 MiB (5,000 entries max), accept 20 reports per
agent per hour with a readable `FEEDBACK_RATE_LIMITED` error and a wait hint,
and write a trace event with type and id but not the message text. Damaged
lines are skipped. `GET /.well-known/agent-feedback` returns the discovery
document and `Link: </feedback>; rel="agent-feedback"` is sent on every `/mcp`
response and on 4xx/5xx from the console API, auth and the error handler.
`GET /api/feedback` (`traces:read`) serves `type`/`tool`/`range` filters,
audit-style cursor paging and counters per type and per tool;
`usage_learning_report` adds a `feedback` summary. Report content is data and
never changes `tool_search` ranking or hints (`submit_feedback` is in
`USAGE_META_TOOLS`). Gateway `tools/list` grows from 1,990 to 2,443 measured
tokens (+453, only the new definition); minimal and coding schema tokens do
not change. Control1-control10, hard and scale values stay the same. Proof:
`docs/feedback.md` and the R78 section in `docs/agent-ux.md`; tests in
`tests/feedback.test.ts`. Version stays 0.1.72.

### Product page learning section adds the failure-learning stage (R73)

The `#learning` section now shows the R69 failure-learning stage under the
next-tool hint subblock: **Learning from failed calls**, with two horizontal
bars for failed calls 297 -> 200, prominent 32.7% fewer failed calls and 54.0%
fewer net task tokens, the same simulation marker as the rest of the section,
and one sentence on the rule (an unknown tool name gets up to 2 close catalog
names; a validation error names the field to fix). Values come from the R69
report `console/docs/proof-agent-ux/failure-learning.json`/`.md`: 200 tasks
(50 unknown tool-name typos, 50 missing required fields, 50 wrong field names,
50 wrong value types), failed calls 297 -> 200 (-97, 32.66% -> 32.7%), failed-
step tokens 24948 -> 16800, hint overhead 3009, total task tokens 95314 ->
43809 (net 51505 saved, 54.04% -> 54.0%), model time 215060 -> 120000 ms, 200
helpful and 0 misleading hints (0.0% of shown, below the 10% rule) and 40
no-tool requests with 0 false tool-name suggestions; control1-control10, hard
and scale match R63 with no drop. `scripts/check-facts.mjs` validates the task
split, failed-call, token and time arithmetic, token/time models, hint
counters and 10% threshold, control-set no-drop and every Markdown row, then
generates the typed `FAILURE_LEARNING` in `src/learning-data.ts`; the
component reads only that generated object and all six language copies read
the close-name limit through it. `console/tests/site-learning-data.test.ts`
fails when the R69 report drifts. The chart
`src/components/charts/FailureLearningChart.tsx` is a labelled image with a
localized description, uses `useDraw` so `prefers-reduced-motion` stops the
bar animation, keeps 0 px horizontal overflow at 391 px and stays in the lazy
learning chunk within the unchanged budget. Proof captures refreshed in place:
`console/docs/proof/learning-pl-{1440,391}.png` and
`console/docs/proof/learning-en-{1440,391}.png`. Version stays 0.1.72.
### Persistent next-step hints across process restarts (R72)

R72 makes the R63 next-step state survive a process restart in the same `usage-learning.json` inside `AGENT_ENV_HOME` (same 30-day TTL, 256 KB cap and `AGENT_ENV_USAGE_LEARNING=0` off switch). The file now also stores `lastSuccess`, `pendingHint`, pair rows and `hintStats` (`shown`, `followed`, `missed`, `expired`, `estimatedStepsSaved`); it stores only tool names, timestamps and counters, never arguments or results. Pair rows use the 30-day TTL and the gap between two consecutive calls stays 5 minutes (`AGENT_ENV_USAGE_TASK_GAP_MS`) in one process and across a restart; a longer gap starts a new task and never glues distant calls. Pairs are written after every successful call (debounced atomic write; `close()` flushes); an error breaks the pair and adds no pair observation. Thresholds are unchanged (5 observations in the TTL, 1.5x decayed lead, at most 2 names), and pairs loaded from the file use the same rule. `usage_learning_report` and `GET /api/usage-learning` now expose `transitions.sources` (`process`, `persisted`, `mixed`, `processObservations`, `persistedObservations`) and per-pair `source: "process" | "persisted" | "mixed"`, `processCount` and `persistedCount`. The 256 KB byte cap now drops the oldest pairs first. Tests cover restart pairs and hint counters, TTL expiry, damaged file, 256 KB trim and the off switch. The R72 simulation (`scripts/next-step-restart-sim.mts`, 200 evaluation tasks in 4 processes and 72 warmup tasks in 4 processes) gives 286 -> 9 wrong next steps (-277, 96.9%), 304908 -> 183019 task tokens (net saving 121889, 40.0%, hint overhead 10517), 644 hints shown, 569 helpful, 0 misleading and 0 missed (0.0%, below the 10% rule); a fresh process reads 48 pairs as persisted and keeps the hint counters. Control1-control10, hard and scale match the current committed proof values (control.json, hard.json, scale.json) with no drop; `tool_search` and ranking do not change. Proof: `docs/proof-agent-ux/next-step-restart.md` and `next-step-restart.json`; docs updated in `docs/usage-learning.md` and `README.md`; tests in `tests/usage-learning.test.ts`. Version stays 0.1.72.

### Usage learning route shows R69 failed calls (R74)

The `?view=learning` route now renders the R69 `failures` block from live
`GET /api/usage-learning` in a **Failed calls** section under the separate
**Server data** badge. It shows all failed calls, calls within the TTL, calls
with a hint in the TTL and all time, the hint share as a percent, counts by
error kind (`unknown_tool`, `invalid_arguments`, `missing_field`, `wrong_type`)
and by tool, the most frequent failure pairs (kind, tool, query class, call
count and how many were hinted) and the English example description from the
server. Tool names wrap in cards, so the section reads at 375 px and in dark
themes without horizontal scroll. The console type keeps `failures` optional
and reads it defensively: missing, null or zero values show a human empty
state without an error; invalid entries are skipped, numbers are clamped, and
pairs and tools are limited to 20. With `AGENT_ENV_USAGE_LEARNING=0` the section
shows the disabled state, and with `AGENT_ENV_USAGE_HINTS=0` it notes that
failed calls are still counted but without hints. Ranking and the MCP server
are unchanged; the route only reads the API. `tests/usage-learning-view.test.ts`
covers full failures, missing failures, empty values, defensive clamping and
limits, disabled state, and the rendered full, empty, disabled, ranking-off and
hints-off states. All UI text is in the six-language catalog (27 new keys,
7 111 -> 7 138); `i18n:gate` is green. axe reports 0 violations on
`?view=learning` in all 8 themes × 6 languages (48 scans), and 375 px checks
show 0 overflow in all 48 theme/language combinations; the full `Console
widths` gate passed on 46 routes × 4 widths × 6 languages = 1104 measurements
with 0 overflow, 0 Polish in English and 0 layout QA findings. Refreshed
screenshots: `docs/proof/learning-route-pl-1440.png` and
`docs/proof/learning-route-en-1440.png` (site screenshots `learning-pl/en-1440.png`
untouched); proof details are in `docs/proof/learning-a11y.md` and the route is
described in `docs/usage-learning.md`. Version stays 0.1.72.

### Product page learning section adds the next-tool hint stage (R71)

The `#learning` section now shows the R63 second learning stage in a subblock
after the 20% -> 90% chart: **Next-tool hint**, with two horizontal bars for
wrong next steps 278 -> 39, prominent 86.0% fewer wrong next steps and 34.8%
fewer net task tokens, the same simulation marker as the rest of the section,
and one sentence on the rule (after a successful call, the server attaches up
to 2 likely next tools in `_meta.next_likely` when the leading pair has at
least 5 observations and a 1.5x lead). Values come from the R63 report
`console/docs/proof-agent-ux/next-step.json`/`.md`: 278 -> 39 wrong steps
(-239, 86.0%), wrong-step tokens 132884 -> 18642 (114242 avoided), hint
overhead 9209 tokens and total task tokens 301884 -> 196851 (net 105033
saved, 34.8%), with 200 tasks in 10 chunks. `scripts/check-facts.mjs` validates
the report, chunks, thresholds, arithmetic and Markdown rows, then generates
the typed `NEXT_STEP_HINT` in `src/learning-data.ts`; the component reads only
that generated object and all six language copies read the thresholds and
numbers through it. `console/tests/site-learning-data.test.ts` fails when the
R63 report drifts. The chart is a labelled image with a localized description,
uses `useDraw` so `prefers-reduced-motion` stops the bar animation, keeps 0 px
horizontal overflow at 391 px and stays in the lazy learning chunk within the
unchanged budget. Proof captures refreshed in place:
`console/docs/proof/learning-pl-{1440,391}.png` and
`console/docs/proof/learning-en-{1440,391}.png`. Version stays 0.1.72.

### Usage learning route shows R63 next-tool hints (R70)

The `?view=learning` route now renders the R63 `transitions` block from live
`GET /api/usage-learning`: a **Next-tool hint** section with the most frequent
`previous → next` pairs (tool names, observation count, shown/total count) and
hint statistics (shown, followed, missed, expired, effectiveness as a percent,
estimated steps saved, with the upper-bound note). The report section keeps its
**Report simulation** badge, while the live section and the transitions section
carry a separate **Server data** badge so simulated and real numbers are not
confused. The console type keeps `transitions` optional and reads it
defensively: missing or null transitions become a human empty state (no error),
an empty `pairs` list shows the same empty state, invalid pairs are skipped and
numbers are clamped; with `AGENT_ENV_USAGE_LEARNING=0` the section shows the
disabled state and with hints off it notes that pairs are still counted. Pair
rows are wrapping cards, readable in dark themes and at 375 px without
horizontal scroll. Ranking and the MCP server are unchanged; the route only
reads the API. `tests/usage-learning-view.test.ts` covers full transitions,
missing transitions, empty pairs, defensive values, disabled ranking and the
rendered full, empty and disabled states. All UI text is in the six-language
catalog (20 new keys, 7 091 -> 7 111); `i18n:gate` is green. axe reports 0
violations on `?view=learning` in all 8 themes × 6 languages (48 scans), and
375 px checks show 0 overflow in all 48 theme/language combinations; the full
`Console widths` gate passed on 46 routes × 4 widths × 6 languages = 1104
measurements with 0 overflow, 0 Polish in English and 0 layout QA findings.
Refreshed screenshots: `docs/proof/learning-route-pl-1440.png` and
`docs/proof/learning-route-en-1440.png` (site screenshots `learning-pl/en-1440.png`
untouched); proof details are in `docs/proof/learning-a11y.md` and the route is
described in `docs/usage-learning.md`. Version stays 0.1.72.

### Search probe console route (R65)

Added the `?view=search` route (sidebar **Search probe**) with a plain-language
query field, a selector for the six query languages and a **Search** button.
Up to 8 results show tool name, group, score in points and short reasons from a
read-only trace of the server scorer: action intent match, matched words and
fields, action-match and multi-word bonuses, action-name binding, capability
bonus, unmatched-name and versioned-copy penalties. A query with no hit shows a
separate **Outside the tool domain** state with nearest catalog tools as hints
instead of an empty list or an error. `POST /api/tool-search-probe` reads the
live catalog from the in-memory MCP server and calls the existing
`searchToolCatalog` with `explain: true`; ranking logic and weights are
unchanged, no `usage` provider is passed, and the probe never reads or writes
`usage-learning.json`. `tests/search-probe-view.test.ts` (part of `npm test`)
checks the real scorer on the full snapshot, an example query, an off-domain
query, route registration, absence of learning writes, and renders the initial,
result and off-domain states. All UI text is in the six-language catalog (66 new
keys, 7 025 -> 7 091); `i18n:gate` is green. axe reports 0 violations in all 8
themes x 6 languages in both result and off-domain states (96 scans), and the
route has 0 px overflow at 1024 px in all six languages; the full `Console
widths` gate passed on 46 routes x 4 widths x 6 languages = 1104 measurements
with 0 overflow, 0 Polish in English and 0 layout QA findings. Screenshots:
`docs/proof/search-probe-{pl,en}-1440.png` and
`docs/proof/search-probe-offdomain-{pl,en}-1440.png`; proof details are in
`docs/proof/search-probe-a11y.md` and the route is described in
`docs/search-probe.md`. Version stays 0.1.72.
### Learning from failed calls (R69)

R69 adds local learning from failed tool calls in the same `usage-learning.json` file inside `AGENT_ENV_HOME` (same 30-day TTL, 256 KB cap and `AGENT_ENV_USAGE_LEARNING=0` off switch). Each failed call is counted as one kind: `unknown_tool`, `invalid_arguments`, `missing_field` or `wrong_type`, with a pair `(kind, tool)` or `(kind, tool_search + keyword query class)`. No argument text, raw query or user value is stored. The file holds counters per kind (`failureByKind`), per tool (`failureByTool`) and per pair (`failurePairs`), plus all-time totals (`failureTotal`, `failureHintedTotal`). On an unknown tool name `tool_dispatch` returns at most 2 close catalog names by Damerau-Levenshtein distance (limit `max(1, min(3, floor(longest_name_length * 0.25)))`); a far name or a no-tool request gets no name suggestion. Validation errors list the fields to fix, the required missing fields and the expected type, and add one sentence `Try: field_name: <type>.` for a missing or wrong type or a close unknown field, using only schema field names and types. `usage_learning_report` and `GET /api/usage-learning` now also return `failures`: `total`, `inTtl`, `withHint`, `withHintTotal`, `byKind`, `byTool`, `pairs` (`kind`, `tool`, `queryClass`, `count`, `hinted`, `lastSeen`) and `example` (top pair with a short English description). The R69 simulation (`scripts/failure-learning-sim.mts`, 200 tasks: 50 tool-name typos, 50 missing fields, 50 wrong field names, 50 wrong types; with and without hints) gives 297 -> 200 failed calls (-97, 32.7%), 95314 -> 43809 task tokens (net saving 51505, 54.0%, hint overhead 3009), model step time 215060 -> 120000 ms (-95060 ms, 44.2%, average 1075 -> 600 ms per task), 200 of 200 hints helpful, 0 misleading and 0 missed, and 0 false tool-name hints on 40 consumer no-tool requests (0.0%, below the 10% rule). Control1-control10, hard and scale match the R63 proof values with no drop; `tool_search` and ranking do not change. Proof: `docs/proof-agent-ux/failure-learning.md` and `failure-learning.json`; docs updated in `docs/usage-learning.md` and `README.md`; tests in `tests/usage-learning.test.ts`. Version stays 0.1.72.

### Structured data for the product, FAQ, breadcrumb and site (R67)

All six language pages now carry four JSON-LD scripts in `<head>`: `SoftwareApplication` (localized name and description, `applicationCategory: DeveloperApplication`, `operatingSystem: Cloud`, `softwareVersion` from `PRODUCT.version` generated from `console/package.json`, localized canonical `url`, `license: MIT`, `sameAs` with the GitHub repository, `codeRepository` and `inLanguage`), `FAQPage` (all 10 visible questions and answers copied exactly from that language's FAQ section, `inLanguage`), `BreadcrumbList` (localized home and FAQ labels with canonical URLs) and `WebSite` (`inLanguage`, localized name, description and canonical `url`). No `offers` field is emitted because `#pricing` measures token costs only, states that it has no dollar prices, and shows no free monetary plan or currency. `src/i18n/seo.ts` is the single typed builder module (`structuredDataEntries`, `softwareApplicationLd`, `faqPageLd`, `breadcrumbListLd`, `websiteLd`, `injectStructuredDataHtml`). `scripts/generate-structured-data.ts` snapshots all six languages into the typed `src/i18n/structured-data.generated.ts`; the Vite plugin injects the English snapshot into `dist/client/index.html`, the Worker replaces all four scripts for each `?lang=` SSR response, and the browser keeps the same script ids (`jsonld-app`, `jsonld-faq`, `jsonld-breadcrumb`, `jsonld-website`) in sync on language switch. `console/tests/site-structured-data.test.ts` (part of `npm test`) parses each script with `JSON.parse`, checks all four types and fields, checks that FAQ questions and answers equal the current language copy (so an FAQ text change fails until the snapshot is rebuilt), checks 10 questions per language, and checks the version against `console/package.json`, `src/product.ts` and `src/facts.ts`; `index.html` carries no hand-written JSON-LD or version literal. The three horizontally scrolling MCP Apps sample frames now sit in keyboard-focusable `region` wrappers with the localized frame title as `aria-label`, so axe passes at 391 px (`scrollable-region-focusable`). Budget limits stay unchanged and no visual capture changed. Version stays 0.1.72.
### Control10 misses split into classes, general fixes and new probes (R68)

The 30 top-1 misses of frozen `control10` were grouped into seven general error classes: question/list framing without a command (9), participles or state adjectives treated as commands (3), git presence questions versus diff/commit siblings (6), multilingual documentation vocabulary gaps (8), German separable verbs with summary vocabulary (1), shared-plan phrases competing with task add/list (2), and the short question-word typo `wich` (1). General ranking fixes followed with no rule keyed to a query ID, exact query string or tool name: interrogative framing sets list intent unless a leading mutation/retrieval command blocks it; English `-ed` and French `-ées/-és` forms keep content but never set an action; presence patterns (`whether/if/czy/ob/si/чи` + repository + change noun) set status intent with stronger status agreement and sibling demotion only for git presence; dictionary entries and phrase aliases add DE/ES/FR/PL/UK schedule, workflow, usage/report, prompt, uncommitted-change and shared-task vocabulary; separable `fasse … zusammen` and `fuge … hinzu` phrases map to summarize/add; report nouns stay content while `*_report` tool names remain summary tools; four-letter question-word typo correction handles `wich` -> `which`. The frozen `control10` file and its SHA-256 `cc7e8c8083d9d40de0f90bb89b86b9d021f2f61bcbfc9fa3d2d32c61ded676ab` were not edited. After-fix rerun: top-1 1.000 (70/70), top-3 1.000, MRR 1.000, no-tool 10/10, 0 misses; the first run 0.571 / 0.729 / 0.659, 10/10 no-tool and 30 misses stays recorded in `docs/agent-ux.md` and `control.{md,json}`. control1–control9 do not drop below their previous values (control1 0.950 / 0.988 / 0.967, control2 0.917 / 1.000 / 0.953, control3 0.975 / 1.000 / 0.983, control4–control9 1.000 / 1.000 / 1.000; combined 613 queries 0.984 / 0.998 / 0.990, 75/75 no-tool). Hard does not regress (base/x1 0.939 / 1.000 / 0.965, x3 0.939 / 0.970 / 0.958, x5 0.939 / 0.970 / 0.961, no-tool 6/6); scale scenarios stay 1.000 and benchmark x1 0.850 / 0.950 / 0.892, x3 0.867 / 0.933 / 0.902, x5 0.867 / 0.933 / 0.903. Added 28 probes outside `control10` in `console/scripts/agent-ux-r68-probes.json` with sidecar SHA-256 `a7dc5f2000ef7caee1cf5627965fce8ab0e6aa024f8fe465d701ff8cddd85c86`, measured with `scripts/agent-ux-r68-probes.mts` at top-1 1.000 / top-3 1.000 / MRR 1.000 (0 misses); probes are informational, not in `controlSets` and do not gate CI. Reports and docs updated: `docs/agent-ux.md` (R68 class table, 10-set table, combined, gate row, probes), `docs/proof-agent-ux/control.{md,json,svg}`, `r68-probes.{md,json}`, `hard.{md,json}`, `scale.{md,json}`, generated `docs/tool-discovery.md`, `docs/tool-search-quality.md`, `src/lib/tool-search-quality.ts`. Version stays 0.1.72.

### Control10 documentation-paraphrase measurement set (R66)

Added `control10`, a frozen 70-query measurement set written with a seventh authoring method: README and product-documentation paraphrases from a user who read the docs and describes a feature in their own words without knowing the tool name. It has 60 task paraphrases (10 each EN, PL, DE, ES, FR, UK), 18 with realistic typos or missing diacritics/apostrophes; 6 everyday consumer no-tool requests (one per language); and 4 out-of-catalog concept requests (EN, PL, DE, ES) that no covered tool should match. File SHA-256 `cc7e8c8083d9d40de0f90bb89b86b9d021f2f61bcbfc9fa3d2d32c61ded676ab` (sidecar `.sha256` and config `sha256`, verified before the run). First run without tuning: top-1 0.571 (40/70), top-3 0.729 (51/70), MRR 0.659, no-tool 10/10 (6/6 consumer and 4/4 out-of-catalog), 30 top-1 misses. All three shared thresholds are missed (margins -0.279 / -0.191 / -0.191); status is `POMIAR — poniżej progu` (measurement-only, non-blocking). The pre-set R66 goals top-1 >= 0.80, top-3 >= 0.90 and top-3 margin >= 0.03 are missed; the consumer no-tool goal 6/6 is met. No ranking code was changed after the first run, the query file and SHA stay frozen, and the misses remain diagnostic for a later stage. Control1 0.950 / 0.988 / 0.967 (+0.100 / +0.068 / +0.117), control2 0.917 / 1.000 / 0.953 (+0.067 / +0.080 / +0.103), control3 0.975 / 1.000 / 0.983 (+0.125 / +0.080 / +0.133); control4-control9 stay 1.000 / 1.000 / 1.000; no regression. Hard and scale proof values are unchanged (hard 0.939 / 1.000 / 0.962, 6/6 no-tool; scale scenarios 1.000 and benchmark quality unchanged). Reports updated: `docs/agent-ux.md` (method, 10-set table, combined 613 queries 0.935 / 0.967 / 0.951, gate row), `docs/proof-agent-ux/control.md`, `control.json`, `control-chart.svg`, `eval.md`, `eval.json`, generated `docs/tool-discovery.md`, `docs/tool-search-quality.md`, and `src/lib/tool-search-quality.ts` (now 10 sets; control10 first run equals current value because there is no after-fix rerun yet). Version stays 0.1.72.

### Console gallery adds the two new views in six languages

The `#console` gallery now shows the two new console routes as a **New views**
group with two 16:10 tiles per site language: `?view=quality` (tool search
quality: first-run chart, measurement sets `control4`–`control9`, tuning sets
`control1`–`control3`) and `?view=learning` (usage learning: 20% → 90%
simulation, before/after per control set and live `/api/usage-learning` data).
`scripts/capture-console-gallery.mjs` captured both routes in all six languages
(`en`, `pl`, `de`, `es`, `fr`, `uk`) in the default phosphor theme at 1440×900
with `deviceScaleFactor: 2`, validated the localized navigation, route heading
and table headers, and seeded a small temporary `usage-learning.json` so the
live section shows data instead of the empty state. That adds 12 captures and
24 WebP files at 640 and 1280 (156 captures and 312 WebP files in total). The
canonical manifest `src/console-gallery.generated.json` and every lazy
`src/console-gallery-data/gallery-<lang>.json` slice carry the new `newViews`,
`newViewRoutes` and `newViewTheme` fields; `ConsoleGallery` renders the group
from the current language slice only, with lazy images, `srcset` and localized
titles, descriptions and alt text — no fallback to Polish. All six copy blocks
in `src/i18n/copy/lazy-*.ts` add `newViewsGroup`, `routeNames.quality`,
`routeNames.learning` and `newViewDescriptions` and update the capture count.
`scripts/check-images.mjs` and `scripts/check-budget.mjs` now expect 24 theme
shots plus 2 new views per language (52 lazy files); the 1.8 MB per-language
lazy budget stays unchanged. A new `console/tests/site-gallery-data.test.ts`
(part of `npm test`) checks the manifest, six slices, WebP checksums and all
six localized copy blocks. Proof captures for the console routes themselves
remain `console/docs/proof/quality-{pl,en}-1440.png` and
`console/docs/proof/learning-route-{pl,en}-1440.png`. Version stays 0.1.72.

### Next-step hints from local tool transitions (R63)

R63 adds the second step of local usage learning in the same `usage-learning.json` inside `AGENT_ENV_HOME` (same TTL, 256 KB cap, `AGENT_ENV_USAGE_LEARNING=0` off switch, no rules by query id or concrete tool name). A pair is two consecutive successful calls in the same process at most 5 minutes apart; an error breaks the pair and gateway meta-tools are skipped. The store keeps up to 400 pair rows with a 7-day decay half-life. A successful JSON result gets a short `_meta.next_likely: [{ tool, p, n }]` field when the leading pair has at least 5 observations within the TTL and at least 1.5x the decayed weight of the next candidate; at most two names are shown. Error results, plain-text results, input requests and meta-tool wrappers keep their shape; `tools/list` and `tool_search` ranking do not change. `AGENT_ENV_USAGE_HINTS=0` stops hints but keeps transitions and the report; new variables `AGENT_ENV_USAGE_HINT_MIN_OBSERVATIONS`, `AGENT_ENV_USAGE_HINT_LEAD_RATIO` and `AGENT_ENV_USAGE_TASK_GAP_MS` tune the thresholds. `usage_learning_report` and `GET /api/usage-learning` now also return `transitions.pairs` (top pairs with observations, weight and share) and `transitions.hint` (shown, followed, missed, expired, followed rate, `estimatedStepsSaved` as an upper bound). The proof (`docs/proof-agent-ux/next-step.md`, `next-step.json`, `scripts/next-step-sim.mts`) runs 200 evaluation tasks / 200 queries / 800 successful calls after 72 warmup tasks: wrong steps fall 278 -> 39 (-239, 86.0%), hint overhead is 9209 tokens, total task tokens fall 301884 -> 196851 (net 105033 saved, 34.8%), and control1-control10, hard and scale x1/x3/x5 show no drop. The simulation records only the R63 state for the ranking check because R63 adds no ranking input. Docs: `docs/usage-learning.md`, `README.md`. Version stays 0.1.72.

### Product page accuracy section adds control9 (six frozen sets)

The `#accuracy` section now shows the first runs of six frozen measurement sets: control4 0.433 (26/60), control5 0.571 (36/63), control6 0.733 (44/60), control7 0.933 (56/60), control8 0.917 (55/60) and control9 0.900 (54/60). Control9 is the support-chat shorthand and runbook FAQ set (60 queries: 10 each EN, DE, ES, FR, UK, PL; 19 typo or missing-diacritic forms; 6 no-tool): 6 of 6 no-tool requests were handled correctly. The chart, table and all six language copies now show six sets and 363 total queries; the gain is from control4 to control9 (+0.467). Only first runs are shown, so control8 stays at its first-run 0.917 even though its after-fix rerun is 1.000. `scripts/check-facts.mjs` validates control9 against `console/docs/agent-ux.md`, `console/docs/proof-agent-ux/eval.md`, `console/docs/proof-agent-ux/control.json` and the frozen query file, and regenerates `src/accuracy-data.ts`; `console/tests/site-accuracy-data.test.ts` guards the values and the six language copies. Proof captures refreshed: `console/docs/proof/accuracy-{pl,en}-{1440,391}.png`. Version stays 0.1.72.

### Product page usage-learning section with simulated top-1 growth

The product page now has a localized `#learning` section after `#accuracy`, loaded as its own lazy chunk. It explains the local usage learning in `AGENT_ENV_HOME`: local counters of tool calls and `tool_search` outcomes, a small decaying ranking bonus for tools chosen after similar queries, up to 5 most-used tools moving to the front of `tool_search` on the gateway profile when they are a strong match, while `tools/list` keeps its small size, and the `usage_learning_report` tool plus `GET /api/usage-learning` token-waste report. The chart shows first-result accuracy for ten chunks of 20 simulated queries: 20% in chunk 1, 70%, 80%, 90%, 85%, 90%, 85%, 90%, 85% and 90% in chunk 10. Three numbers state 78.5% overall (157/200), 0% without learning on the same stream, and 0 drop on control1–control8 and the hard set. The section labels these numbers as a simulation on a local synthetic stream (200 queries and 300 calls in a temporary `AGENT_ENV_HOME`), not live user results, and makes no claim that the server understands a request. `scripts/check-facts.mjs` validates the stream shape, every chunk value, the overall and baseline totals, the no-drop check and the documented pin limit and decay half-life against `console/docs/proof-agent-ux/usage-learning.json`, `console/docs/proof-agent-ux/usage-learning.md` and `console/docs/usage-learning.md`, then regenerates `src/learning-data.ts`; `console/tests/site-learning-data.test.ts` guards the values and the six language copies. Uneven chunk values and the no-drop check stay as reported. Proof captures: `console/docs/proof/learning-pl-1440.png`, `console/docs/proof/learning-en-1440.png`, `console/docs/proof/learning-pl-390.png`, `console/docs/proof/learning-en-390.png`. Version stays 0.1.72.

### Usage learning console route

Added the `?view=learning` route (sidebar **Usage learning**) with a report
simulation section and a live view of `GET /api/usage-learning`. The simulation
section is clearly marked as report data, not live server data, and shows the
R54 top-1 growth by 20-query chunks (20% -> 90%), overall 78.5% vs 0% without
learning, 0 / 9 dropped sets (`control1`–`control8` and hard), and a before/after
table for each control set. The live section reads the server state, shows a
read-only on/off switch from `enabled` (plus the ranking/pinning state from
`rankingEnabled`), most used tools, never-used catalog tools, zero-hit queries
and an estimated wasted-token count (`missed top-1 × average tool_search result
tokens`). An empty state tells the user how to generate the first usage or run
the simulation instead of showing an error; the same view shows the disabled
state when `AGENT_ENV_USAGE_LEARNING=0`. The report module
`src/lib/usage-learning-report.ts` is generated from
`docs/proof-agent-ux/usage-learning.json` by `scripts/generate-usage-learning.mts`;
`tests/usage-learning-view.test.ts` (part of `npm test`) checks the report
numbers, the live summary/empty-state logic, route registration and the rendered
empty state. All UI text is in the six-language catalog (74 new keys, catalog
6 951 -> 7 025), the route is in the Ctrl/Cmd+K palette and the width proof, and
axe reports 0 violations in all 8 themes x 6 languages. Screenshots are in
`docs/proof/learning-pl-1440.png` and `docs/proof/learning-en-1440.png`; proof
details are in `docs/proof/learning-a11y.md`. Version stays 0.1.72.

### Local usage learning and token-waste report (R54)

MCP now learns from its own use, locally in `AGENT_ENV_HOME`. A new store
(`usage-learning.json`, atomic writes, 30-day TTL, 256 KB cap, 400 tool rows, 200
query classes, 40 pending searches) counts per tool: calls, errors, average
result tokens and last use; and per `tool_search` query class: top-1, top-3,
later hit, or never called. A shown hit that is never called is counted as
rejected. `AGENT_ENV_USAGE_LEARNING=0` turns counting, ranking and report off;
`AGENT_ENV_USAGE_RANKING=0` keeps counting and the report but disables ranking.
Ranking gets a small, decaying bonus for tools chosen after queries of the same
class and a small penalty for often-rejected tools; the class comes from action
intent and synonym clusters, with no query-id or tool-name rule, and an empty
store changes nothing. On the `gateway` profile, up to 5 most-used tools are
auto-pinned: a pinned strong match (score at least 70% of the best) moves to the
front of `tool_search` results; `tools/list` stays at 4 meta-tools. The new
read-only tool `usage_learning_report` (group `traces`, so `ops` and `full`;
full catalogue 376 -> 378 tools) and `GET /api/usage-learning` report the most
expensive tools by result tokens, zero-hit searches, never-used tools, recent
query outcomes, learned weight and pinned list. Configuration:
`AGENT_ENV_USAGE_LEARNING_FILE`, `AGENT_ENV_USAGE_LEARNING_TTL_MS`,
`AGENT_ENV_USAGE_LEARNING_MAX_BYTES`, `AGENT_ENV_USAGE_RANKING_WEIGHT` (4),
`AGENT_ENV_USAGE_RANKING_DECAY_MS` (7 days), `AGENT_ENV_USAGE_PIN_LIMIT` (5).
The R54 proof (`docs/proof-agent-ux/usage-learning.md`,
`scripts/usage-learning-sim.mts`) runs 200 `tool_search` queries and 300 calls
on a simulated stream: top-1 20.0% in chunk 1 -> 90.0% in chunk 10 (78.5%
overall vs 0.0% baseline), no drop on control1–control8 or the hard set, and
about 75k retry tokens avoided (estimate; state file 70.6 KB). Docs: `docs/usage-learning.md`,
`docs/proof-agent-ux/usage-learning.md`, README and
`agent-env-mcp-server/docs/configuration.md`. Version stays 0.1.72.

### Product page accuracy section shows five frozen sets (control8)

The product page now has a localized `#accuracy` section showing first-result accuracy of `tool_search` on the first runs of five frozen measurement sets: control4 0.433 (26/60), control5 0.571 (36/63), control6 0.733 (44/60), control7 0.933 (56/60) and control8 0.917 (55/60). Control8 is the new voice-dictation method (60 queries: 10 each EN, DE, ES, FR, UK, PL; 19 typo or missing-diacritic forms; 6 no-tool): 5 of 6 no-tool requests were handled correctly, and the single miss was a French request to find a restaurant that returned a confident tool match. After-fix reruns and the tuning sets control1–control3 are explicitly excluded. Values are generated into `src/accuracy-data.ts` by `scripts/check-facts.mjs` from `console/docs/agent-ux.md`, `console/docs/proof-agent-ux/eval.md`, `console/docs/proof-agent-ux/control.json` and the frozen query files, with per-row checksum and value validation. The desktop column chart and stacked narrow-screen list use page palette colours and respect `prefers-reduced-motion`, and the section is translated into all six languages. Proof captures: `console/docs/proof/accuracy-pl-1440.png`, `console/docs/proof/accuracy-en-1440.png`, `console/docs/proof/accuracy-pl-390.png`, `console/docs/proof/accuracy-en-390.png`. Version stays 0.1.72.

### Control9 error-class fixes, expanded no-tool probes and after-fix measurement

Grouped control9's 6 first-run top-1 misses (2 outside top-3) into error classes and fixed each class with general ranking changes (no rule keyed to a query ID, exact query string or tool name): uncommitted/working-tree vocabulary and the `uncommited` typo (new uncommitted forms, working/dirty tree alias to changes); imperative `note this` / `note that` mapped to save note so `memory_set` wins over get/list ties; German imperative `lies` / `lest` and French `ouvre` / `ouvrir` / `ouvrez` added to read/get action vocabulary; French `changement(s)` nouns and Ukrainian commit forms added, with plural commit forms also expanding to log/history so `git_log` wins over `git_commit`; and in `capabilities.ts` French function words added to the capability-lookup stopwords so short substring hits (`le`, `des`, `non`) no longer boost an unrelated skill category above `git_diff`. Control9 first-run classes (sum 6): uncommitted changes/working-tree typo 1 (c9-02), imperative note and deployment-typo intent 1 (c9-07), German read imperative 1 (c9-14), French change nouns/capability short-word noise 1 (c9-31), French open imperative 1 (c9-33), Ukrainian commit noun/log expansion 1 (c9-41).

Expanded the consumer no-tool probes to 36 requests (6 per language: weather, restaurant, flight, hotel, taxi, pizza); two general guard gaps were fixed: a pure action wrapper that beats every content match now returns no match, and French `pas` negates only one following word so the destination in `pas cher pour Rome` stays content and the actionless three-concept guard applies. All 36 probes return no match; the 35 R57 consumer probes also stay empty. Control9 was rerun unchanged as an after-fix measurement: top-1 1.000, top-3 1.000, MRR 1.000, no-tool 6/6, 0 misses (regression measurement, not unseen-user evidence); its first run stays recorded at 0.900 / 0.967 / 0.934, 6/6 no-tool, 6 misses, and its file and SHA-256 stay `97a1a11b1ce84a1d60ea629e06b270ceb2b398a7594e727636708ed176967a1e`. Control8 stays 1.000 / 1.000 / 1.000, 6/6 no-tool, 0 misses.

Control1 0.950 / 0.988 / 0.967 (+0.100 / +0.068 / +0.117), 12/12 no-tool, 4 misses; control2 0.917 / 1.000 / 0.953 (+0.067 / +0.080 / +0.103), 12/12, 5 misses; control3 0.975 / 1.000 / 0.983 (+0.125 / +0.080 / +0.133), 6/6, 1 miss; all tuning sets pass every threshold with margin >= 0.03. Control4, control5, control6, control7 and control8 stay 1.000 / 1.000 / 1.000 (6/6, 5/5, 6/6, 6/6, 6/6 no-tool). Hard set 0.939 / 1.000 / 0.962, 6/6 no-tool, 4 misses at x1/x3/x5 (x3/x5 top-3 0.970, MRR 0.956/0.958; unchanged, no regression); scale scenarios 1.000 at x1/x3/x5; scale benchmark 0.850 / 0.917 / 0.889 at x1, 0.867 / 0.900 / 0.899 at x3, 0.867 / 0.917 / 0.901 at x5 (same quality values as R57, no regression; average search tokens 228/226/224, max 376/376/351). `src/lib/tool-search-quality.ts` is regenerated with all 9 sets and control9 after-fix data; `docs/agent-ux.md`, `docs/tool-search-quality.md`, generated `docs/tool-discovery.md`, `docs/proof-agent-ux/control.*`, `control-chart.svg`, `hard.*`, `scale.*` and `eval.*` are updated. Version stays 0.1.72.

### Control8 error-class fixes, no-tool check and frozen control9 measurement

Grouped the 5 first-run control8 misses into error classes and fixed each class with general ranking changes in `tool-search.ts` (no rule keyed to a query ID, exact query string or tool name): Spanish file-read vs JSON/symbol/converter competition (stronger action agreement for primary `get` 1.5 and demotion of a different read/search/list tool; short-stem guard for unknown foreign words); French deployment status with no match (`deploy` added as domain action content and deployment nouns added for French, Spanish, German and Ukrainian); French cron pause speech typo (`pausse`/`paussez` expand to pause/update/toggle); Polish memory search missing imperative (`poszukaj`/`poszukajcie` expand to search/find); and the French no-tool consumer false positive caused by `pres` stemming to `pre` and matching `Pre-flight` in `roi_budget_guard` (short unknown stems are no longer used in expansion or field matching). Control8 first-run error classes (sum 5): file read vs competing JSON/symbol/converter 1 (c8-23), deployment status no match 1 (c8-38), cron pause typo 1 (c8-39), missing Polish search verb 1 (c8-55), no-tool short-stem false positive 1 (c8-40). Checked 35 everyday consumer requests across EN/DE/ES/FR/UK/PL (weather, restaurants, flights, hotels, tickets, taxi, music, alarms, cinema, pizza); all return no match. Control8 was rerun unchanged as an after-fix measurement: top-1 1.000, top-3 1.000, MRR 1.000, no-tool 6/6, 0 misses (regression measurement, not unseen-user evidence); its first run stays recorded at 0.917 / 0.933 / 0.930, 5/6 no-tool, 5 misses and its file and SHA-256 stay `a6bd7a8a9d2e4771115bf4550db8307cfc737e1f67d71964a9b6045a836bdd4d`.

Added control9, a frozen 60-query support-chat shorthand and runbook FAQ measurement set (10 each EN, DE, ES, FR, UK, PL; 19 typo or missing-diacritic forms; 6 `no_tool`), a sixth authoring method different from control4 first-time-user prompts, control5 workflow tickets, control6 conversational chat, control7 command-bar/search-log keyword fragments and control8 voice dictation: clipped internal support-chat snippets and runbook FAQ questions in team shorthand with jargon and abbreviations. File SHA-256 `97a1a11b1ce84a1d60ea629e06b270ceb2b398a7594e727636708ed176967a1e` (sidecar `.sha256` and config `sha256`, verified before run). First run without tuning: top-1 0.900 (54/60; meets the R57 target >= 0.80), top-3 0.967, MRR 0.934, no-tool 6/6, 6 misses. All three shared thresholds pass with margins +0.050 / +0.047 / +0.084, so the status is `POMIAR` with no near-boundary warning; all R57 targets are met (top-1 >= 0.80, no-tool 6/6, top-3 margin >= 0.03). No ranking change was made after the first run and control9 was not tuned on.

Control1 0.950 / 0.988 / 0.967 (+0.100 / +0.068 / +0.117), 12/12 no-tool, 4 misses; control2 0.917 / 1.000 / 0.953 (+0.067 / +0.080 / +0.103), 12/12, 5 misses; control3 0.975 / 1.000 / 0.983 (+0.125 / +0.080 / +0.133), 6/6, 1 miss; all tuning sets pass every threshold with margin >= 0.03. Control4, control5, control6 and control7 stay 1.000 / 1.000 / 1.000 (6/6, 5/5, 6/6, 6/6 no-tool). Hard set 0.939 / 1.000 / 0.962, 6/6 no-tool, 4 misses at x1/x3/x5 (unchanged, no regression); scale scenarios 1.000 at x1/x3/x5; scale benchmark 0.850 / 0.917 / 0.889 at x1, 0.867 / 0.900 / 0.899 at x3, 0.867 / 0.917 / 0.901 at x5 on the merged R54 377-tool snapshot (up from R52, no regression). `docs/agent-ux.md`, generated `docs/tool-discovery.md`, `docs/proof-agent-ux/control.*`, `control-chart.svg`, `hard.*`, `scale.*` and `eval.*` are updated. Version stays 0.1.72.

### Control7 status clarification, error-class fixes and frozen control8 measurement

Clarified the status of `control7`: top-1 0.933, top-3 0.983 and MRR 0.956 all pass the unchanged thresholds (margins +0.083 / +0.063 / +0.106), and `control.json` has every threshold row `ok: true` with `measurementBelowThreshold: []`; the harness status is `POMIAR`. The R52 report wording `POMIAR — poniżej progu 0.85` was a manual documentation error, not a failed condition. `no-tool` 5/6 is reported separately and is not a control threshold; control status is set only by top-1, top-3 and MRR. Corrected the wording in `docs/agent-ux.md`, generated `docs/tool-discovery.md` and the R52 changelog entry; thresholds and status logic were not changed.

Grouped the 4 first-run control7 misses into error classes and fixed each class with general ranking changes in `tool-search.ts` (no rule keyed to a query ID, exact query string or tool name): a concrete update/delete action intent is no longer hidden by a schedule intent (schedule is preferred only over bare run/set); the strong-content name/title bonus is stronger for search intent (0.30 vs 0.22 for other retrieval intents); and the no-tool guard now covers three content concepts instead of four when an actionless request's best content tool matches only one concept. Control7 first-run error classes (sum 4): concrete action hidden by schedule intent 1 (`cron job pausieren`), search text across files behind a document converter 2 (ES/FR), no-tool false positive with three unknown concepts and one generic match 1 (FR). Control7 was rerun unchanged as an after-fix measurement: top-1 1.000, top-3 1.000, MRR 1.000, no-tool 6/6, 0 misses (regression measurement, not unseen-user evidence); its first run stays recorded at 0.933 / 0.983 / 0.956, 5/6 no-tool, 4 misses. File and SHA-256 stay `88640300e55fedab26abbf4a8ee84b1c74afb796edfbee7411040761d91bf277`.

Added control8, a frozen 60-query voice-dictation measurement set (10 each EN, DE, ES, FR, UK, PL; 19 typo or missing-diacritic forms; 6 `no_tool`), a fifth authoring method different from control4 first-time-user prompts, control5 workflow tickets, control6 conversational chat and control7 command-bar/search-log keyword fragments: spoken commands and questions dictated to an internal ops voice assistant with wake words, filler words, polite phrasing and speech-recognition typos. File SHA-256 `a6bd7a8a9d2e4771115bf4550db8307cfc737e1f67d71964a9b6045a836bdd4d` (sidecar `.sha256` and config `sha256`, verified before run). First run without tuning: top-1 0.917 (55/60; meets the R53 target >= 0.80), top-3 0.933, MRR 0.930, no-tool 5/6, 5 misses. All three thresholds pass; top-3 margin +0.013 (< 0.03) gives `POMIAR — na granicy` with a warning and never blocks. The R53 target no-tool 6/6 was missed: one French out-of-scope request returned a confident match, so no-tool is 5/6. No ranking change was made after the first run and control8 was not tuned on.

Control1 0.925 / 0.963 / 0.942 (+0.075 / +0.043 / +0.092), 12/12 no-tool, 6 misses; control2 0.917 / 1.000 / 0.953 (+0.067 / +0.080 / +0.103), 12/12, 5 misses; control3 0.975 / 1.000 / 0.983 (+0.125 / +0.080 / +0.133), 6/6, 1 miss; all tuning sets pass every threshold with margin >= 0.03. Control4, control5 and control6 stay 1.000 / 1.000 / 1.000 (6/6, 5/5, 6/6 no-tool). Hard set 0.939 / 1.000 / 0.962, 6/6 no-tool, 4 misses at x1/x3/x5 (unchanged, no regression); scale scenarios 1.000 at x1/x3/x5; scale benchmark 0.817 / 0.883 / 0.856 at x1, 0.833 / 0.883 / 0.867 at x3, 0.833 / 0.883 / 0.864 at x5. `docs/agent-ux.md`, generated `docs/tool-discovery.md`, `docs/proof-agent-ux/control.*`, `control-chart.svg`, `hard.*`, `scale.*` and `eval.*` are updated. Version stays 0.1.72.

### Tool-search quality route in the console

Added the `?view=quality` route (sidebar **Search quality**) showing real
`tool_search` quality from the repository reports: a table of measurement sets
with query count, first-run top-1/top-3/MRR and no-tool, current after-fix score,
a first-run top-1 chart (`control4` 0.433 → `control5` 0.571 → `control6` 0.733
→ `control7` 0.933 → `control8` 0.917), and a short
explanation of why the first run counts. Tuning sets `control1`–`control3` are
in a separate group marked as tuning/regression evidence, not new-user proof.
After-fix values are marked as regression measurements; sets without a rerun (`control8`) show `—`. Data lives in one
generated module, `src/lib/tool-search-quality.ts`, built by
`scripts/generate-tool-search-quality.mts` from `docs/proof-agent-ux/control.json`,
`docs/agent-ux.md` and the query files; `tests/tool-search-quality.test.ts`
(part of `npm test`) fails when the module drifts from the reports. All text is
in the six-language catalog (36 new keys, catalog 6 915 → 6 951), the route is
in the Ctrl/Cmd+K palette and the width proof, and axe reports 0 violations in
all 8 themes × 6 languages. Screenshots are in `docs/proof/quality-pl-1440.png`
and `docs/proof/quality-en-1440.png`; details are in
`docs/tool-search-quality.md` and `docs/proof/quality-a11y.md`. Version stays
0.1.72.

### Every visible console text comes from the catalog, with a CI gate

Console visible text and error messages moved to the six-language catalog:
306 frontend strings, 24 remaining English/label strings and 276 server error
templates (252 HTTP API messages plus 24 MCP/background-runner messages) became
602 new catalog keys; after rebasing onto `main`, 4 task-queue keys already in
the locale files were restored to the inputs and 2 new task-queue texts were
added, for 6 307 → 6 915 keys (277 server error sources). Four server templates
reused existing keys.
`t()`, `plural()` and `st()` now throw on a missing key instead of silently
falling back to English or Polish. `AGENT_TEXT` uses getters so switching the
language updates agent-control labels. Server errors are translated per request
through `src/server/error-sources.json`, `localizeServerErrorPayload` and
`localizeServerText`; the mapping lives in JSON so the source scan in `src` keeps
its 14-letter backlog (`trace-prompt-optimizer.ts` only).

New gate `npm run i18n:gate` (`scripts/i18n-hardcoded-gate.mts`, run by the
`Operator console` CI job) scans UI files and server error messages with
`@babel/parser` and fails on a new hardcoded text with
`file:line:column: text`. Explicit
exceptions live in `scripts/i18n-allow-hardcoded.json`: 128 text entries and 1
path, each with a reason. English-equal catalog keys are allowlisted per language
(de 111, es 58, uk 21, fr 144). Documentation and proof screenshots are in
`docs/i18n.md` and `docs/proof-i18n/`; PL/UK screenshots of the same screen and
the axe result are in `docs/proof-i18n/pl/` and `docs/proof-i18n/uk/`. Version
stays 0.1.72.

### Error-class fixes for control6 and frozen control7 measurement

Grouped the 16 first-run control6 misses into error classes and fixed each class with general ranking changes in `tool-search.ts` (no rule keyed to a query ID, exact query string or tool name): multilingual note-search phrase aliases with Cyrillic-safe lookarounds plus note/remember/reminder vocabulary and action intent; nightly/daily/report and pause/resume vocabulary across all six languages; schedule/remember/test domain words treated as content when they match a tool name or title; phrase aliases for French `mets en pause`; a stronger read-only preference for failure questions without a rerun request; real-word fuzzy skip for `login`; a narrower `grab` retrieval expansion (get/read/retrieve); and a morning/context rule that keeps `in the morning` from creating a scheduling intent by itself while keeping the no-tool guard active. Control6 first-run error classes (sum 16): memory note save/search paraphrases 8, cron toggle for colloquial nightly/daily report jobs 5, failure question vs test-run sibling 1, screenshot typo vs fetch/log 1, no-tool morning/taxi false positive 1. Thresholds were not lowered; control6/control7 stay `role: measurement`, non-blocking and visibly reported.

Control6 file and SHA-256 stay `017e005dea662fd75de82ad5edd61540626e052cceafd01774c907a3fa0e12e8`; its first run stays recorded at 0.733 / 0.767 / 0.747, 5/6 no-tool, 16 misses. Rerun unchanged after the fixes as an after-fix measurement: 1.000 / 1.000 / 1.000, 6/6 no-tool, 0 misses (regression measurement, not unseen-user evidence). Control1 0.925 / 0.963 / 0.942 (+0.075 / +0.043 / +0.092), 12/12 no-tool, 6 misses; control2 0.917 / 1.000 / 0.953 (+0.067 / +0.080 / +0.103), 12/12, 5 misses; control3 0.975 / 1.000 / 0.983 (+0.125 / +0.080 / +0.133), 6/6, 1 miss; all tuning sets pass every threshold with margin >= 0.03. Control4 and control5 stay 1.000 / 1.000 / 1.000 (6/6 and 5/5 no-tool). Hard set 0.939 / 1.000 / 0.962, 6/6 no-tool, 4 misses at x1/x3/x5 (thresholds unchanged, all passed); scale scenarios 1.000 at x1/x3/x5; scale benchmark 0.817 / 0.883 / 0.856 at x1, 0.833 / 0.883 / 0.867 at x3, 0.833 / 0.883 / 0.864 at x5.

Added control7, a frozen 60-query command-bar/search-log keyword-fragment measurement set (10 each EN, DE, ES, FR, UK, PL; 19 typo or missing-diacritic forms; 6 `no_tool`), a fourth authoring method different from control4 first-time-user prompts, control5 workflow tickets and control6 conversational chat. File SHA-256 `88640300e55fedab26abbf4a8ee84b1c74afb796edfbee7411040761d91bf277` (sidecar `.sha256` and config `sha256`, verified before run). First run without tuning: top-1 0.933 (56/60; meets the R52 >= 0.70 target), top-3 0.983, MRR 0.956, no-tool 5/6, 4 misses. All three shared thresholds pass (margins +0.083 / +0.063 / +0.106), so the harness status is `POMIAR` and never blocks; the R52 sentence that called it below 0.85 was a report-wording error, corrected in R53 (no-tool 5/6 is reported separately and is not a control threshold). No ranking change was made after its first run and control7 was not tuned on. Added a short "How to read the table" note to `docs/agent-ux.md` and generated `docs/tool-discovery.md`: tuning sets gate CI, measurement-only sets report only, a first run is the blind number, and an after-fix value is a regression measurement, not evidence for new users. `docs/proof-agent-ux/control.*`, `control-chart.svg`, `hard.*`, `scale.*`, `eval.*` and `docs/tool-discovery.md` are updated. Version stays 0.1.72.

### Error-class fixes for control5 and frozen control6 measurement

Grouped the 27 first-run control5 misses into error classes and fixed each class with general ranking changes in `tool-search.ts` (no rule keyed to a query ID, exact query string or tool name): dictionary keys and values now use the same normalizer as queries (fixing Ukrainian `й`/`ї` forms); multilingual file/workspace/config/search vocabulary plus imperative get/search/update verbs; completion/status wording for task updates; plural `commits` -> log/history expansion; stronger scheduling preference for explicit scheduled jobs and phrase aliases for API tokens, knowledge bases and Polish `zadanie harmonogramu`; encryption vocabulary mapped to secret/vault; a first-word/tool-final-name tie-break; stronger action agreement; a name/title strong-content bonus for read/get/search/set retrieval; and a no-tool guard for unsupported requests with several unknown concepts and only one generic match. Control5 first-run error classes (sum 27): non-English file/workspace/search vocabulary and key normalization 6, file/workspace retrieval vs memory/converter/symbol-description competitors 3, task update/mark vs add/list/remove 3, git history/commit vs diff/commit 3, scheduled job toggle/delete/list vs task/workflow/report 5, secret storage vs token 3, knowledge-base retrieval vs memory 1, Ukrainian test/failure vocabulary and typo 2, no-tool false positive 1. Thresholds were not lowered; control5/control6 stay `role: measurement`, non-blocking and visibly reported.

Control5 file and SHA-256 stay `3919237147819c86243a44d0e2cce7f8ab41053e65a3b4cb2bdce967e1de58eb`; its first run stays recorded at 0.571 / 0.730 / 0.674 (4/5 no-tool, 27 misses, target >= 0.70 missed). Rerun after the fixes as an after-fix measurement: 1.000 / 1.000 / 1.000, 5/5 no-tool, 0 misses (regression measurement, not unseen-user evidence). Control1 0.925 / 0.963 / 0.942 (+0.075 / +0.043 / +0.092), 12/12 no-tool, 6 misses; control2 0.917 / 1.000 / 0.953, 12/12, 5 misses; control3 0.950 / 1.000 / 0.971, 6/6, 2 misses; all tuning sets pass with margin >= 0.03. Hard set 0.970 / 1.000 / 0.982, 6/6 no-tool, 2 misses at x1/x3/x5; scale scenarios 1.000 at x1/x3/x5, benchmark 0.833 / 0.900 / 0.872 (x1), 0.850 / 0.900 / 0.884 (x3), 0.850 / 0.900 / 0.881 (x5).

Added control6, a 60-query conversational small-team chat measurement set (10 each EN, DE, ES, FR, UK, PL; 26 typo/missing-diacritic forms; 6 `no_tool`), authored from everyday role/scenario cards with personal context and indirect phrasing, a different method from control4 first-time-user prompts and control5 workflow tickets. File SHA-256 `017e005dea662fd75de82ad5edd61540626e052cceafd01774c907a3fa0e12e8` (sidecar and config `sha256`), frozen before its first run. First run without tuning: top-1 0.733 (44/60; meets the R51 >= 0.70 target), top-3 0.767, MRR 0.747, no-tool 5/6, 16 misses; below the shared 0.85 reporting threshold, so the harness shows `POMIAR — poniżej progu` and never blocks. Control6 first-run misses (sum 16): memory note save/search paraphrases 7, cron toggle for colloquial nightly/daily report jobs 5, failure question vs test-run sibling 1, screenshot typo vs fetch/log 1, no-tool morning/taxi false positive into scheduling 1. No ranking change was made after that run and control6 was not tuned on. `docs/agent-ux.md`, generated `docs/tool-discovery.md`, `docs/proof-agent-ux/control.*`, `control-chart.svg`, `hard.*`, `scale.*` and `eval.*` are updated. Version stays 0.1.72.


### Error-class ranking fixes, control4 before/after, and frozen control5 measurement

Raised true top-1 accuracy by grouping the 34 control4 baseline misses into error classes and fixing each class with general ranking changes in `tool-search.ts` (no rule keyed to a query ID, exact query string or tool name): multilingual dictionary expansions while tool descriptions stay English; safer fuzzy correction (4-letter anagrams only, 5+ corrections keep the first two letters, real-word skips) and missing-diacritic dictionary coverage; remember/schedule intents and domain actions; failure-outcome aliases and read-only preference; phase/idiom aliases (`write down`, `what are my`, Polish `nie przeszly`, `codziennie rano`); action-object collocation for the first object; head-vs-embedded scheduler name weighting; generic-head demotion; weak action-title matching for sibling ties; unmatched domain-name softening; and stricter no-match confidence. Control4 baseline error classes (sum 34): multilingual vocabulary gap 12, implied schedule/reminder objective 6, failure outcome intent 5, typo/no-diacritic tolerance 3, English colloquial idiom 2, secondary context noun 2, action/result-type sibling 1, generic hypernym vs web target 1, no-tool false positive 2. Explicit checks: (a) multilingual matching uses dictionary entries only, not translated descriptions (12 primary misses plus vocabulary in other classes; 23 of 24 non-English misses needed non-English vocabulary); (b) typo/no-diacritic queries improved from 0.600 to 1.000 top-1 on control4 while still rejecting real-word overcorrections. Thresholds were not lowered and control4/control5 remain `role: measurement`, non-blocking, visibly reported.

Results on the 376-tool catalog (thresholds top-1 >= 0.85, top-3 >= 0.92, MRR >= 0.85, margins = actual - threshold): control1 0.938 / 0.963 / 0.948 (+0.087 / +0.043 / +0.098), 12/12 no-tool, 5 misses; control2 0.917 / 1.000 / 0.953 (+0.067 / +0.080 / +0.103), 12/12, 5 misses; control3 0.950 / 1.000 / 0.971 (+0.100 / +0.080 / +0.121), 6/6, 2 misses. All tuning sets pass with margin >= 0.03 on every metric (no `na granicy` warnings). Control4 (60 queries, frozen SHA-256 `6e4447bb7d535e09d9adf37574dd1745fd5db0f9dc133c48a020242f4c5646f0`) moved from its first run 0.433 / 0.683 / 0.556, 4/6 no-tool, 34 misses to 1.000 / 1.000 / 1.000, 6/6 no-tool, 0 misses after these fixes; because its misses were used as diagnostics, that after value is a regression measurement, not unseen-user evidence. Hard set: 0.985 / 1.000 / 0.990, 6/6 no-tool (1 miss) at x1/x3/x5; scale benchmark 0.833 / 0.900 / 0.876 at x1, 0.850 / 0.900 / 0.884 at x3, 0.833 / 0.900 / 0.876 at x5; scenarios stay 1.000.

Added control5, a 63-query workflow-ticket measurement set (28 EN + 7 each DE, ES, FR, UK, PL; 35 non-English; 18 with typos or missing diacritics; 5 `no_tool`; different authoring method from control4: short ticket lines derived from tool purpose descriptions, not first-time-user chat). File SHA-256 `3919237147819c86243a44d0e2cce7f8ab41053e65a3b4cb2bdce967e1de58eb` (sidecar `.sha256` and config `sha256`, verified before run). First run without tuning: top-1 0.571, top-3 0.730, MRR 0.674, no-tool 4/5, 27 misses. Target top-1 >= 0.70 was missed by 0.129: 36/63 top-1, needs at least 45/63 (+9). No ranking change was made after this result and control5 was not tuned on. Remaining work and cost: the 27 misses cluster in non-English workflow vocabulary (Ukrainian/Polish/German/Spanish verbs and nouns for files, grep, commits, tests, tasks, secrets), action-vs-sibling ranking (`task_update` behind `task_add`/`task_list`/`task_remove`, `git_commit` behind `git_diff`, `cron_toggle` behind workflow tools, `fs_read`/`fs_list` behind `fs_*` siblings), and 1 no-tool false positive (restaurant `table` matched database tools); reaching >= 0.70 needs at least 9 more top-1 hits from class-level fixes, then a new frozen control6 without tuning on control5. `docs/agent-ux.md`, generated `docs/tool-discovery.md`, `docs/proof-agent-ux/control.*` and `control-chart.svg` report all five sets; the control gate and CI summary show measurement sets without blocking. Version stays 0.1.72.

### Tool search holds 1.000 on 66 hard queries at x3 and x5 catalog scale

The hard human query set grew from 48 to 66 queries (12 Italian, Portuguese, Dutch and Czech requests and 6 goal requests), measured on the rebased 375-tool snapshot. The previous ranking measured top-1 0.788 (x1), 0.621 (x3) and 0.606 (x5) on the extended set; the ranking now measures 1.000 top-1, top-3 and MRR on x1, x3 and x5, with 6/6 no-tool queries at every level. Action words score in a tool name only as the declared final action, versioned near-duplicate copies (`*_vN`) are stripped before action-family analysis and demoted, and generated `When to use / Returns / Side effects` description boilerplate is no longer indexed. Italian, Portuguese, Dutch and Czech vocabulary is covered, including Portuguese `no` as a preposition and goal wording without a verb. Parsed queries, per-tool indexes and catalog IDF/family maps are cached, so p50/p95 latency is lower than before at 100, 300 and 500 queries on 37five tools (p50 1.475 / 1.260 / 1.250 ms vs 11.103 / 9.405 / 9.263 ms). Hard scale gates are raised to top-1 >= 0.90, top-3 >= 0.95 and MRR >= 0.90. Version stays 0.1.72 because main already advanced past 0.1.70.

### Lighthouse gate measures the median of three runs

The Lighthouse config now sets `numberOfRuns: 3` and asserts each category on
the median score (`aggregationMethod: "median"`), not on the best run. The
thresholds stay at Performance 0.95, Accessibility 1.0, Best practices 1.0 and
SEO 1.0, with the same URLs and desktop preset.


### CI reports the truth on the first run

The `Server speed and memory` job measured `p95` from one batch of 100 calls, so one noisy sample could push the regression check over 5% and a rerun could turn it green. The benchmark now runs 20 excluded warm-up calls per concurrency level, then 3 trials of 300 calls at 1, 10 and 50 clients, and reports the median of the trial percentiles. The p95 threshold (1000 ms) and the 5% regression limit are unchanged and now explicitly apply to the median p95, never a single trial; the report, JSON methodology and runbook say so. `Console widths` was cancelled whenever a parallel push started: workflow `concurrency` now uses `cancel-in-progress: false`, so later pushes queue and wait for the run in flight. A new `gate-integrity` composite action runs in every job and fails attempt 2+ so a gate cannot pass by rerunning; `first-failure.mjs` names the failing check/test and its first error for the width and benchmark jobs. The width script no longer reloads a failed sign-in (it reports the first error) and its temporary home includes the PID and random suffix; Chromium installs once without an apt retry loop. The new failure step named a real clipping defect in the fleet top-tools list at 1024 px; the tool name now wraps instead of being truncated. Version stays 0.1.72.

### Startup memory and cold start (R14)

The server now uses 188.9 MB RSS after `initialize` and starts cold in 586.8 ms, down from 227.8 MB and 1098.8 ms in R13 (targets ≤190 MB and ≤850 ms met; cold-run RSS samples 178.4-193.3 MB). Of the 586.8 ms, 348.6 ms is Node boot plus ESM import/evaluation, 191.8 ms is app/store/route setup and 58.7 ms is the first `initialize` (separate 3-run diagnostic medians; before: 612.8 + 318.7 + 100.9 ms + ~66 ms). The memory after start is about 130 MB empty Node, 28 MB HTTP/MCP/Express/Zod floor, 27 MB server modules/stores/routes and 4 MB the legacy `initialize` session; the tool catalogue, locales and optional clients add nothing until first use. Three largest cuts: locale catalogues (3.1 MB source) moved to gzip files in `dist-server/locales/` loaded per language, ASCII-only bundle source so V8 keeps the source string one byte wide, and the 376-tool catalogue packed into a 76 KB base64 gzip blob with a metadata index: legacy `initialize` answers from metadata and parses/registers the catalogue only on the first `tools/list` or `tools/call`. `@google/genai` and `@modelcontextprotocol/client` moved to lazy chunks; `createDemoGitService` runs on the first `/api/git/*` request; the build replaces the duplicate `iconv-lite` tables and `mime-db` with small UTF-8/MIME shims; production starts Node with `--max-old-space-size=192 --max-semi-space-size=4`. First `tools/list` takes ~90 ms (catalogue plus the lazy R15 `gpt-tokenizer` r50k_base encoding) and the first `tools/call` adds about 11 MB (RSS 199.8 MB). `tools/list` is identical for all 7 profiles (full hash `9b50283b39d91de5`, digest `a63069565b22305ef97394c27162492941ebb86fe95b21a52d88206b94794386`); the 1000-call / 200-session load test passes (start 192.4 MB, 100 calls 218.3 MB, 1000 calls 243.7 MB, +11.6%; after GC 223.0 MB, +15.9% over start); p95 at 50 clients is 168.1 ms vs 247.2 ms baseline (-32.0%) under the 3-trial median benchmark. The memory/time breakdown table is in `docs/proof-agent-ux/startup.md` and the configuration paragraph in `agent-env-mcp-server/docs/configuration.md`; `AGENT_ENV_STARTUP_DIAGNOSTICS=1` prints phase logs. Version stays 0.1.72.

### Startup and memory CI gate

Added the `Server startup and memory gate` workflow (`.github/workflows/startup-memory-gate.yml`) to keep the R14 result from coming back. It runs the same benchmark as `Server speed and memory` with `--startup-gate --no-write` and fixed numeric thresholds in `scripts/startup-gate-config.json`: cold start median of 3 fresh processes 675 ms, RSS after `initialize` median of 3 fresh processes 218 MB, RSS after 100 `memory_list` calls (after 20 warm-up calls) 270 MB. The thresholds come from the 16 December 2026 measurement (586.78 ms, 188.89 MB, 234.35 MB) with about 15% headroom; they are not recalculated from each run. Cold start and RSS use the median of three processes, and p95 keeps its 20 warm-up calls and 3-trial median; the existing p95 threshold and 5% regression limit are unchanged. A passing metric within 10% below its threshold prints `WARN startup-gate` with its value (and a GitHub warning) and still passes; a value above a threshold prints `FAIL startup-gate` and fails the job. The job uses `gate-integrity`, so a rerun cannot turn a failed gate green. The gate section, thresholds, method and local reproduction command are in `docs/proof-agent-ux/startup.md`. Version stays 0.1.72.

### What it costs: generated profile bars, measured task comparison and a token estimate

The new lazy section `#pricing` ("What it costs") shows a seven-profile `tools/list` bar chart, the measured task cost and a small call-count estimate for a chosen profile. Everything comes from one generated file, `src/cost-data.ts`: profile schema tokens are `ceil(JSON.stringify(tools).length / 4)` from `console/docs/proof-agent-ux/tools-snapshot.json` (`gateway` 1,411 to `full` 132,472 tokens; tools 4 to 376), and the task figures come from `console/docs/proof-agent-ux/eval.json` discovery (`gateway` 2,190 and `full` 132,484 average tokens per task over 48 hard queries; `full / gateway` ratio 60.5×). `check:facts` now regenerates and checks this file, validates that all seven profile costs match the snapshot and the registry, checks that `eval.json` schema tokens match the snapshot, and fails when `MEASURED.manifest` in `src/facts.ts` drifts from the snapshot; the manifest numbers were refreshed to the current R13 profile sizes. The coding task cost is not measured in the repository yet, so its bar and number are omitted (the section says so) and no 127,641 or 2,126 figures are invented. The estimate multiplies the selected profile schema by the call count, states in every language that it is an estimate at 4 characters per token rather than a bill and includes no dollar prices. Both charts use the existing SVG `Bars` component: they draw once when they reach the viewport and do not move under `prefers-reduced-motion`. EN, DE, ES, FR and UK copy is included. The `Pricing` chunk is 2.4 kB gzip of the new 20 kB `check-budget` limit (main 99.9 kB of 100, EN 111.6 of 120, DE 126.1, ES 125.9, FR 126.3, UK 128.7 of 155). Proof screenshots are in `console/docs/proof/pricing-*.png`. Version stays 0.1.72.

### Node 20 module export guard

The Node 20 `SyntaxError: ... does not provide an export named ...` in `upgrade-cli.test.mjs` was a write race, not mixed module syntax: the package is pure ESM and had no `module.exports`. `scripts/smoke.mjs` checked the documented tarball facts with `npm pack --dry-run`, which runs the package's `prepack` script (`tsc`); during `test:gate` that rebuilt `dist` at the same time other test files spawned CLI processes from `dist`, so Node read a file mid-write and reported a missing export (the named module varied between runs). The dry-run pack now passes `--ignore-scripts`, so it never rewrites `dist`. The git helpers keep named ESM exports; `ai/assist-runner.ts` and `index.ts` import them as a namespace. A new offline contract test, `agent-env-mcp-server/scripts/module-exports.test.mjs`, checks that built modules contain no `module.exports`, `exports.*`, `require()` or CommonJS globals, that every named import in `dist/` resolves to a real named export, that the `support`, `upgrade`, `state` and `assist` modules load with their commands, and that `smoke.mjs` packs with `--ignore-scripts`. CI runs this fast test on Node 20 before the full suite, and all three Node 20/22/24 matrix jobs run the full `npm test` in the same workflow run. Version stays 0.1.72.

- **R14 end-to-end task cost and gateway as the default host profile**: five realistic tasks (6-12 steps) run under `gateway`, `coding` and `full` with measured tokenizer tokens and trace calls, redundant calls, time and verified outcomes; the table and recommendation live in `console/docs/tool-discovery.md`. The seven-host config generator now emits `--profile gateway` with a `_comment` that explains widening to `coding` or `full`, and the README starts with that route.

- **R15 measured tokens at the source**: the server trace now counts `tools/call` arguments and response content with the lazy-loaded `gpt-tokenizer` `r50k_base@4.1.2` (the lighter BPE route; full `o200k_base` would add ~71 MB RSS and ~790 ms load), sets `tokensMeasured: true`, and records `tokenizer`, `tokenizerEncoding`, `tokenizerVersion`; `ceil(chars/4)` remains only as a fallback with `tokensMeasured: false` and a visible `tokenEstimateReason`. `tools/list` results are measured into custom `tools/list` trace events. `/api/costs` and `usage_report` expose `measured`/`source`, tokenizer fields and `measurementReason`; the console costs view shows measured or estimated with the tokenizer or reason; the site `#pricing` section and generated `src/cost-data.ts` use server-measured schema and task tokens from `tasks.json`, with `check:facts` regenerating and validating them. The five-task table was remeasured from the server trace (r50k_base, arguments + schema + response content instead of R14 client-side o200k_base raw bodies). Version stays 0.1.72.

### Catalogue search: honest nearest group, shareable tool links and readable proof

The catalogue panel no longer picks a nearest group by size: a group is proposed
only when the query has a real match in the group name or in tool names and
descriptions, and the score ignores group size. `zzzz_not_a_tool` now says there
is no close group match and offers two popular groups (by tool count) as a
separate, clearly labelled choice. Clicking a result sets `?tool=<name>` with
`history.pushState`; opening such a URL loads the lazy panel and shows that
tool's details: groups as filter buttons, available profiles, a one-sentence
description, and a copy-ready Claude Desktop `mcpServers` entry that pins
`AGENT_ENV_TOOL_GROUPS` to its groups. Unknown names show a clear not-found
state with a way back to all tools. Arrow keys move between result links (also
from the search field), Enter opens details, Escape closes details then the
panel, and the search field keeps a screen-reader label. Group chips show live
counts computed from the current query (so the group filter composes with
search), sort by those counts, scroll on narrow screens and show all groups on
desktop. EN, DE, ES, FR and UK copy covers the new states. Proof screenshots are
in `console/docs/proof/` (`catalog-search-*.png`). Budget remains within limits:
main JS 99.8 kB gzip of 100, EN 111.4 kB of 120, DE 125.9, ES 125.6, FR 126.0
and UK 128.4 kB of 155, catalogue chunk 14.1 kB of 45. Version stays 0.1.72.

### Console-wide keyboard search: routes, registry tools and recent calls

`Ctrl+K` (Mac `Cmd+K`) opens one search dialog over the whole console; `Escape` closes it, arrow keys choose and `Enter` opens the choice. Results are grouped and labelled by source: routes in the current language, tools from the live registry (`/api/tools/catalog`, now with the client `profiles` that include each tool) and recent audit calls (`/api/audit?range=day&limit=10`, tool name and time). A route opens `?view=…`, a tool opens its details in `?view=mcp-catalog` (`initialToolName`), and a call opens that entry in `?view=audit` (`initialEntryId`). When nothing matches, the dialog says so explicitly and offers the two nearest routes as selectable results; loading and registry errors also have visible text. Routes are available immediately; the registry and calls are prefetched once after sign-in and filtered synchronously in `console/src/lib/palette-search.ts`, with no request per keystroke. The dialog has `role="dialog"`, `aria-modal`, a labelled combobox/listbox with `aria-activedescendant`, live result status and a visible focus ring, and axe with the dialog open passes in all eight themes. New `palette.*` strings ship in all six catalogs (6,306 keys, 0 gaps). `console/tests/command-palette.test.ts` covers the shortcut, filtering, keyboard routing and no-hit suggestions; screenshots are in docs/proof-i18n/shots (palette-en-1440.png and palette-pl-375.png). Operator details are in `docs/operator-runbook.md` section 46. No version bump.

### Lazy catalogue search over the real 376-tool snapshot

Added a click-only "Search the catalogue" section. Its static shell renders one
button; the `CatalogSearchPanel` chunk (11.8 kB gzip) is requested only after a
click and carries the real snapshot from
`console/docs/proof-agent-ux/tools-snapshot.json` and
`console/agent-env-mcp-server/src/tools/env.ts`, generated into
`src/catalog-data.ts` by `check:facts`: 376 tools in 52 groups, with each tool's
description, groups and available profiles. Search runs in the browser over
name, description, group and profile; group chips filter all 52 groups; results
show name, description, group and profile labels. An empty result names the
missing query or group and computes the nearest group from the snapshot instead
of showing absent tools. The interface is translated in EN, DE, ES, FR and UK;
tool names and descriptions stay English. The section counter comes from
`CATALOG_TOOLS.length` and `CATALOG_GROUPS.length`; `check:facts` regenerates and
checks the generated catalogue, its profile counts and the 376/51 snapshot.
Below-the-fold sections and their translations now load on scroll in shared
per-language copy chunks; main JS dropped to 99.7 kB gzip (of 100), EN page is
111.0 kB of 120, DE 125.5, ES 125.3, FR 125.7 and UK 128.1 kB of 155. The budget
gate enforces 120 kB for EN, 155 kB per language, 100 kB main JS and 45 kB for
the catalogue chunk. Version stays 0.1.72.

### Compact tool discovery on the gateway profile (R13)

`tool_search` on the `gateway` profile now accepts a natural-language query and returns at most 8 compact hits: `name`, a one-sentence `description` and one sentence in `whenToUse`, with no schemas. Ranking uses the same capability categories and keywords as `capability_lookup`. When no tool matches, `count` is 0, `matches` is empty, `missing` says what is missing, and `nearestCategory` names the closest category instead of returning a random tool. The new `tool_describe` meta-tool takes 1 to 5 exact tool names and returns the full `inputSchema` and an `exampleCall`; an unknown name fails with the nearest matching tools. The gateway profile exposes 4 meta-tools (`tool_search`, `tool_describe`, `tool_dispatch`, `code_mode_exec`) and the full profile lists 376 tools (375 plus `tool_describe`; `tool_search` was already in the catalogue). Responses are measured in characters and estimated tokens (`ceil(chars / 4)`) in `docs/tool-discovery.md`; the 48-query hard evaluation compares gateway and full cost and accuracy, and the evaluation report records both. Docs: `docs/tool-discovery.md`, README, and the generated `docs/capability-map.md`. No version bump.

### Call audit log "Dziennik", cursor filters and redacted CSV (R14)

`GET /api/audit` (scope `traces:read`) lists real tool calls from the trace store with time (`range=hour|day|week|custom` plus `from`/`to`), `tool`, `group`, `profile`, `session` and `result` (`success`, `error`, `refusal`) filters, newest first, 50 items per page, keyset cursor paging (`nextCursor`), `total`, `facets` and `installationCalls`. `GET /api/audit/export.csv` applies the same filters and returns `text/csv` with a header row and the same redaction. Arguments, errors and CSV cells pass through the shared `redactText` filter and stored secret values, so a key or token in arguments appears only as `[REDACTED:aenv_token]` or `[REDACTED:api_key]`.

The new console route `audit` (`?view=audit`, sidebar "Dziennik", `console/src/views/AuditView.tsx`) shows time, tool, session, duration and result in a table; a click opens details with redacted arguments, result length, error code, group, profile, agent and trace id. It has a refresh button, a live mode that polls every 3 seconds and merges new rows without a page reload, an "Eksport CSV" button for the visible filter range, and a fresh-installation empty state with a hint to call any MCP tool. All new keys are in all six catalogs; the width, density and axe scans cover 43 routes (1032 width views). `console/tests/audit.test.ts` checks filters, cursor paging, CSV export and that a token placed in arguments never leaks into the API or CSV. Operator details are in `docs/operator-runbook.md` section 45. No version bump.
### Failure recovery: injected faults, retry safety and idempotent replay

Added `console/tests/failure-recovery.test.ts` (about 22-25 s locally, loopback only,
2-minute CI step timeout) with real nginx and Caddy: proxy killed mid-SSE,
server killed during a call and restarted, expired SSE ticket, client short
timeout, paused slow reader, and a dropped response after a completed write.
The client-visible results are in `docs/failure-recovery.md`; the short form is
linked from `docs/client-compatibility.md` and `docs/agent-ux.md`. The legacy
session response after restart now carries JSON-RPC `-32001` with
`error.data.code = "SESSION_EXPIRED"`, `retryable: true` and
`recovery: "initialize"`; expired SSE tickets answer 401 with
`code: "SSE_TICKET_EXPIRED"` and the ticket lifetime is configurable with
`AGENT_ENV_SSE_TICKET_TTL_MS` (default 60 s). Every `tools/list` description
now ends with `Retry safety: safe_read_only`, `safe_idempotent`, or
`never_retry`, derived from its annotations (171 / 108 / 97 of 376 tools), so
an agent knows what it may repeat after a break. A dropped response after a
write completed and persisted its idempotency record replays the first result
with the same `Idempotency-Key` across a server restart and rejects different
arguments with `IDEMPOTENCY_CONFLICT`; no second upstream write occurs. The
CI `client-interop` job runs the suite on Node 22 with nginx and Caddy inside
the two-minute step limit. No version bump.

### Lazy tool schemas (R13)

Tool schemas are now built lazily. `console/scripts/generate-tool-catalog.mts` runs the real registrations at build time and embeds the exact `tools/list` definitions for both protocol eras (names, titles, descriptions, annotations, icons, `_meta`, input/output JSON Schemas) plus the tools digest in `dist-server/server.mjs`. Startup parses this catalogue and registers lightweight list entries only; the first `tools/call` of a tool evaluates its registration, builds the Zod schema and handler once, and caches them. Concurrent first calls share one build, an unknown tool fails without building anything, `tool_dispatch`, `tool_search`, read-only mode, profiles and legacy sessions work on the same lazy path, and dynamic macros/bridge tools or changed healed docstrings fall back to full registration. `tools/list` stays identical: all seven profiles match `tools-snapshot.json` (full profile 376 tools, hash `9b50283b39d91de5`) and the tools digest stays `a63069565b22305ef97394c27162492941ebb86fe95b21a52d88206b94794386`. In the local benchmark on current `main` (376 tools) RSS after start fell from 264.8 to 227.8 MB, RSS after the first `tools/call` was 228.8 MB (lazy cost +1.0 MB), cold start from 1143 to 1099 ms, RSS after 100 calls from 335.8 to 261.8 MB, and p95 at 50 clients from 247.2 to 210.1 ms (-15.0%); the local targets of ≤200 MB RSS after start and ≤700 ms cold start were not reached on this Node 24 environment (Node baseline alone is about 130 MB RSS and the 10 MB bundle compiles in about 200 ms). The 1000-call / 200-session memory check still passes: start 237.7 MB, 100 calls 258.7 MB, 1000 calls 288.6 MB (+11.5%), after GC 252.2 MB (+6.1% vs start). `tests/lazy-tools.test.ts` checks the full and per-profile hashes, schema validation on the first call, one build for concurrent first calls and no build for an unknown tool. No version bump.

### Five-language site weight under 130/165 kB and full SEO marking

The root site's initial payload dropped under the new budget: EN 128.3 kB gzip
(was 137.7), DE 158.5 (168.0), ES 157.8 (167.2), FR 158.7 (168.2), UK 163.7
(173.2); HTML is 11.3 kB, the main chunk 117.0 kB. Removed the three unused keys
`ui.switchTo`, `ui.groupsUnit` and `ui.toolsUnit` from all five catalogs, moved
the MCP Apps and Connect content to lazy chunks loaded on demand (8.3 and 2.7 kB
gzip) behind section placeholders, and replaced the `lucide-react` runtime with
12 local SVG icons. The budget gate now enforces 130 kB for EN and 165 kB for
each language, separating initial from on-demand assets.

Added `hreflang` for EN, DE, ES, FR, UK and `x-default`, self-canonical links,
Open Graph/Twitter localization and a sitemap with all five variants and their
alternates. Language variants use `?lang=de|es|fr|uk` (already used by the
switcher and tests, with hash section routing); EN and `x-default` stay at `/`.
The Worker localizes title, description, canonical, `og:url`, JSON-LD and
`html lang` for every `?lang=` request without JavaScript. Added
`SoftwareApplication` (version 0.1.72, MIT licence, repository URL, price 0,
USD) and `FAQPage` (all ten questions) JSON-LD, kept in sync in the browser and
for each language. No version bump.

### Bounded server memory, load test and lower RSS (R12)

The server now bounds every in-memory cache and registry and reads the limit from `AGENT_ENV_*`: `TraceStore` keeps a parsed-event cache capped by events, bytes and TTL (`AGENT_ENV_TRACE_CACHE_MAX_EVENTS`, `AGENT_ENV_TRACE_CACHE_MAX_BYTES`, `AGENT_ENV_TRACE_CACHE_TTL_MS`) and is invalidated when the trace file changes; ContextGuard caps sessions, idle TTL, failure streaks, per-session and total read-cache bytes and recent events, with LRU eviction and expiry pruning; the console caps external MCP sessions, memory sessions, SSE tickets, auth failure keys, scope elevations and the elevation log. Production (`npm start` and Docker `CMD`) starts Node with `--max-old-space-size=192 --max-semi-space-size=8`, so after 100 calls RSS stays under 450 MB and growth from 100 to 1000 calls stays under 15%; the cap costs about 5% sequential time (6.2-6.4 s to 6.6 s for 1000 mixed calls in paired runs). A `tools/call` now registers only the requested tool on its fresh SDK server (the full catalog template stays cached), which removes hundreds of tool registrations per call and cuts p95 at 50 clients from 524 ms to 247 ms in the final run (about 250-325 ms across runs). `scripts/memory-load.mts` runs 1000 mixed calls, 200 extra sessions and forced GC as a separate CI job (short 300-call run); `startup.md` carries the new before/after table with R10 as the baseline.

### Measured token fields, dispatch samples and the Skille view

`token_savings_report.gatewaySavings` now carries `dispatchSamples`, `dispatchMeasured` and `dispatchReason`. `dispatchMeasured` is true only with at least 5 gateway dispatch samples; with fewer samples `gatewayMetaOverheadPerCall` and `gatewayMetaOverheadTotal` are `null` and `dispatchReason` says how many samples are still needed, while a measured zero stays a real 0. The recommendation says when dispatch is not measured yet instead of quoting 0.

`usage_report.tokenBudget` now carries `lastCall`: `tool`, `ts`, `inputTokens`, `outputTokens`, `totalTokens`, `resultTokens`, `measured` and `source` (`measured` or `estimated`). The console `/api/costs` endpoint and the tool share `buildUsageBudget`; `CostsView` no longer computes `ceil(outputChars / 4)` or reads the last call from the trace, and shows the one word "oszacowane" beside an estimated number. The dispatch card uses `dispatchMeasured` and shows "brak pomiaru dispatchu" with the sample count, not a zero.

The new route `skills` (sidebar "Skille") shows the `skill_gate_report` table: status, successful runs, success rate, upper 95% confidence bound, average cost against the limit, candidate age and missing conditions, with status filters, column sorting, refresh, a link to `docs/skills.md` and an empty state for a fresh installation. It reads `GET /api/skills/gate` and adds no fields to the MCP tool, and it offers no promotion action. The previous Skills and evaluations view moved to `skills-evals` (`?view=skills-evals`). `console/tests/console-views.test.ts` boots the real console and asserts that the Koszty and Skille numbers equal the MCP tool answers on the same data. Tool descriptions, `docs/skills.md`, `docs/agent-ux.md` and `docs/operator-runbook.md` section 44 describe the new fields. All six catalogs gain the new keys; the width, density and axe scans cover 42 routes. No version bump.

### Capability map and three keyless tools (R11)

Added `console/docs/capability-map.md`, comparing common agent task categories from the official MCP registry and popular community servers against the tool catalogue, with a status and group link per category.

Closed three gaps with no duplicate in the catalogue and no API key or external service: `time_convert` in the `environment` group converts current time or an ISO/local time between IANA time zones and returns ISO, local date/time, weekday, offset, epoch milliseconds and DST state; `doc_to_markdown` in the `files` group converts local PDF, DOCX, XLSX, PPTX, HTML, CSV, TSV, JSON and text files to Markdown with Node built-ins only; `archive_read` in the `files` group lists or reads entries from zip, tar, tar.gz and gz archives without extracting to disk. Each tool declares an input and output schema, a model-facing description, path-traversal protection and a test in `console/tests/capability-gaps.test.ts`. The README group table, snapshot, evaluation, facts and security scan were refreshed.

### Capability lookup, planning notebook and symbol search (R12)

Added `capability_lookup` in a new `discovery` group. It accepts a natural-language question or a category name and returns matching categories with status (pełne, częściowe, brak), the tools that do the work and the profiles where they are available, a one-sentence limitation, and for partial or none categories the exact missing part and the nearest alternative. The capability table moved to `console/agent-env-mcp-server/src/lib/capabilities.ts`; `console/docs/capability-map.md` is generated from that data with `npm run capability-map -- --write`, and `console/tests/capabilities.test.ts` checks the document, the snapshot and tool coverage.

Closed two partial gaps without API keys or external services. `planning_notebook` in the `tasks` group keeps short working notes linked to a task id and an optional hypothesis id, with a state (`open`, `doing`, `blocked`, `done`); it checks that the task exists and that a given hypothesis exists in the ledger, so it complements the task list and hypothesis ledger. `symbol_search` in the `files` group finds definitions and usages in TypeScript, JavaScript and Python files with static parsing only, without running project code; `agent_efficiency_symbol_skeleton` still provides one-file outlines and `fs_grep` still handles plain text.

All 37five tools in the snapshot now have a category in the capability map and `capability_lookup`. `capability_lookup` and `planning_notebook` stay out of the `coding` and `gateway` profiles, and `symbol_search` is excluded from `coding`, so `coding` remains at 40 tools and `gateway` at 3. Documentation, snapshot, evaluation, facts and security scan were refreshed.

### French and Ukrainian join the site, completing five languages

The root site now carries full French (`src/i18n/fr.ts`) and Ukrainian (`src/i18n/uk.ts`) catalogs, each loaded as its own `fr-*.js` or `uk-*.js` chunk only when chosen. The header and footer switches list EN, DE, ES, FR, UK in order, `?lang=fr` and `?lang=uk` win over a saved choice, and `html lang`, title, description, Open Graph, 404 and error messages follow the active language. French uses `fr-FR` number, percent, currency (`6,95 $US`), date (`15 déc. 2026`) and NBSP before `%` and `:` formatting with two plural forms; Ukrainian uses `uk-UA` decimal comma, `1 153`, `6,95 дол. США`, `15 груд. 2026` and three plural forms. The budget gate measures all five languages separately under 180 kB gzip (EN 137.7, DE 168.0, ES 167.2, FR 168.2, UK 173.2 kB), the 375 px and 1440 px layout checks pass in all five, and the header adapts at 1440 px so the five-language switch fits without overflow. No version bump.
### Official client interoperability suite and proxy configs

Added `npm run test:interop` with the official MCP SDK clients against the built
artifacts. The TypeScript SDK 2.5.0 and Python SDK 2.3.0 (Python 3.12 locally,
3.14.4 on the CI runner) each run
`initialize`/connect, `tools/list`, two `tools/call`, `resources/read`, a slow
call cancellation, a mid-stream disconnect and reconnect over HTTP in both
protocol versions (2026-07-28 and 2025-11-25), plus stdio against
`dist-server/stdio.mjs`. All six client scenarios pass; modern 2026-07-28 has
JSON tool responses without progress, so its live stream is
`subscriptions/listen`. Real nginx 1.24.0/1.28.3 and Caddy 2.10.2 configs live in
`console/deploy/proxy/`; the test proves SSE is not buffered (first chunk in
5-9 ms, stream ends after 1.6 s), SSE headers arrive intact, and `Origin`,
`MCP-Protocol-Version`, `Mcp-Method` and `Mcp-Session-Id` pass unchanged. A new
independent CI job runs on Node 22 with the runner's available Python 3.14.4, retries each
network install three times with a clear failure message and has a short
timeout. Results and timings: `console/docs/client-compatibility.md`, linked
from `console/docs/hosts/README.md`; tests: `console/tests/interop.test.ts` and
`console/tests/proxy-interop.test.ts`.

### First-run diagnostics and host config generator

`npx agent-env-mcp-server doctor [url]` checks Node, `AGENT_ENV_HOME` write
access, the read-only switch, state files, the local port, token permissions,
`/mcp` reachability and `tools/list` count and response time. Each check is one
`ok`, `warn` or `fail` line, the last line gives one next action, and the exit
code is `0` without failures and `1` on any `fail`. It works offline: an
unreachable `/mcp` is a `warn` with the reason.

`npx agent-env-mcp-server config <host>` prints a ready JSON snippet named
`agent-env` with the built entry point, `AGENT_ENV_HOME` and
`AGENT_ENV_WORKSPACE_DIR` for seven hosts: Claude Desktop, Claude Code, Cursor,
VS Code, Zed, Continue and Gemini CLI. An unknown host lists all seven. Both
commands finish under 3 s on an empty directory (doctor 19 ms inside, about
0.38 s wall; config 0-1 ms inside, about 0.26-0.33 s wall). The console image
runs the CLI through `console/bin/entrypoint.mjs`, so
`docker run --rm mcp-aio-console:ci doctor` is one command. Docs:
`console/docs/doctor.md`, a paragraph in `console/README.md`, and generator
columns in `console/docs/hosts/README.md`. Tests in
`agent-env-mcp-server/scripts/doctor-config.test.mjs` cover empty, corrupt,
read-only and live-server doctor runs, all seven hosts as valid JSON, and
offline timings.

### State schema versions, doctor JSON and state export/import/verify

Every state file in `AGENT_ENV_HOME` now carries a schema version (store schema 1): `schemaVersion` in JSON stores (`tokens.json`, `apps.json`, `tasks.json`, `resume.json`, `oauth-state.json`, `oauth-clients.json`, `resilience.json` and the other JSON stores) and `schema_version: 1` in the first line of a SKILL.md frontmatter. Startup migration runs before stores open: unversioned files are adopted, older versions are migrated in place, JSONL records are only checked, and a newer schema is refused with an instruction to upgrade or restore a backup without changing any file. Store readers and writers enforce the same rule, and `.schema.json` records the last migration.

`doctor` adds one `schema` line per state file and a `migration` line with the last migration result; a newer schema is `fail` with exit 1. `npx agent-env-mcp-server doctor --json` prints the same checks, state schema versions and migration summary as JSON (`ok`, `exitCode`, `next`, `checks`/`lines`, `state`, `durationMs`). `npx agent-env-mcp-server state export <file>` writes one archive with per-file sha256, archive checksum and schema version, stripping raw `aenv_` tokens to hashes and excluding secrets by default; `--with-secrets` includes the secrets store and key with a warning. `state verify <file>` checks checksums and versions without writing; `state import <file>` restores into an empty home and requires `--force` on a non-empty home, first copying the existing state to `state-backup-<timestamp>/`. Tests cover three old file shapes, newer versions, corrupt checksums, missing `--force`, full export/import with tokens preserved and startup migration shown by doctor. Docs: `console/docs/state.md`, `console/docs/doctor.md`, README.

### Safe upgrade with automatic state backup, doctor gate and rollback

`npx agent-env-mcp-server upgrade --check` compares the installed package version with the registry latest and prints the latest number, date and CHANGELOG entries between them, marking `[behavior change]` and `[post-update step]` entries. `upgrade --dry-run` prints every planned step without writes. `upgrade` always exports the state first with the existing state export to `AGENT_ENV_HOME/state-backup-<time>/state.json` (checksum, schema versions, token hashes only, no secrets), installs the latest version with npm, and runs `doctor --json` from the installed version. If `doctor` passes it exits `0`; if `doctor` fails it reinstalls the previous version, restores the state archive byte for byte, says which check failed and exits `2`; failures before install or with an incomplete rollback exit `1`. No network, no latest version, same version and older latest all give a clear sentence without a stack trace or changes. Every step writes to stderr with a timestamp and the result is one sentence. Docs: `console/docs/upgrade.md`, short notes in `console/docs/state.md`, `console/docs/doctor.md` and `console/README.md`. Tests: `agent-env-mcp-server/scripts/upgrade-cli.test.mjs` with a local stub registry, fake npm and fake doctor covering newer, same, older, missing latest, no network, dry run, success and failed doctor rollback with byte-for-byte state comparison. No version bump.

### Local support bundle with secret scanning

`npx agent-env-mcp-server support [--out <file>] [--yes]` builds one `tar.gz` for problem reports with `README.txt` (what it is, how it was made, what was redacted), `system.json` (server and Node versions, OS, tool and group counts, profiles, log file metadata), `doctor.json` (the `doctor --json` result), `state-files.json` (state file names, byte sizes, schema versions and migration actions, no contents), `logs.txt` (last 200 lines of local logs) and `config.json` (resolved config and relevant environment overrides). Every string, key, file name and payload passes a local scan that replaces `aenv_` tokens, API keys, authorization values, `key=value` secrets and private addresses with `sha256:<hex>` digests; tests leak a fake `aenv_` token and API key through configuration, logs and file names and assert only digests remain. Before writing, the entry list prints to stderr with a byte size per item; `--out` writes the file, without `--out` the archive goes to stdout, and `--yes` skips the summary. Nothing is sent anywhere: no upload, ticket number or telemetry. Docs: `console/docs/support.md`, plus a short paragraph and the "doctor first, then support" sentence in `console/docs/doctor.md` and `console/README.md`. Tests: `agent-env-mcp-server/scripts/support-cli.test.mjs` covers a prepared home with fake secrets, archive entries, summary, `--out` and stdout, and an empty state directory. No version bump.

## 0.1.71 - 2026-12-16

### Console "Koszty" view shows token budgets, tool/profile cost and full vs gateway saving

The console adds the `costs` route (`?view=costs`, shown as "Koszty" next to "Ocena" and "Zdrowie wywołań"). It reads `GET /api/costs`, which calls the existing `TraceStore` methods behind `usage_report` and `token_savings_report` without changing the MCP tool responses. The page shows two budget cards with progress bars and the warning threshold marked on the bar (per-call using the last call result tokens, per-session using the latest session usage), a most-expensive-tools table sortable by tokens, result cost and calls, a cost-by-profile table, the full vs gateway comparison with schema tokens, dispatch overhead and estimated saving in tokens and percent, and the report's single recommendation sentence unchanged. A fresh session, no trace, no full-profile tasks and a missing dispatch measurement have visible empty states, and missing fields show "brak danych". All new strings are in the six catalogs, and `i18n-widths`, `ui-density` and the axe scans now cover 41 routes. `docs/proof-security/README.md` describes the page and how to read the budget bar. No version bump.

### OAuth state survives restarts and is shared by replicas

Pending authorizations, authorization codes, operator sign-in sessions and
rate-limit counters moved from process memory to `oauth-state.json` in
`AGENT_ENV_HOME`, next to `oauth-clients.json`. Every change runs under one
file lock, writes atomically with mode `0600`, prunes expired records on each
read/write (pending 10 min, code 60 s, operator session 15 min matching the
cookie, rate windows 5 or 15 min), caps each category (200 pending, 500 codes,
200 sessions, 2000 rate buckets) and trims the serialized file under 1 MB by
dropping the oldest entries first. Codes and session tokens are stored as
SHA-256 hashes only, and codes are consumed inside the locked read-modify-write
so two replicas cannot redeem the same code twice.

The operator consent cookie now resolves through the persisted session table
instead of the console's in-memory admin session. A process can die after
sign-in and a new process on the same home finishes consent and token exchange;
a code issued before the restart still works once on the new process. Two
processes that share the same `AGENT_ENV_HOME` see the same consent request and
session, and when both receive the same code at the same moment exactly one
gets 200 and the other 400 `invalid_grant`. Tests in
`console/tests/oauth-discovery.test.ts` drive real child processes: kill after
login, kill after consent, and two replicas racing on one code, plus TTL
cleanup, hashed storage, file mode and the 1 MB size cap with a deterministic
clock.

### Deterministic deploy_status tests without the network

The R8D outputSchema check used the default `https://mcp.zielu.uk` deploy URL and
a 5 s wall-clock race around every read-only tool call, so a slow live-site
answer made `Operator console` fail on CI while passing locally. The schema
suite now points `deploy_url` at a local stub `/api/health` server and removed
the wall-clock race; it measures schema shape and error handling only. A
separate deterministic subsection starts a local server that never answers and
sets `AGENT_ENV_DEPLOY_LIVE_TIMEOUT_MS` (new config, default 8000 ms, clamped
50-60000 ms) to 120 ms: `deploy_status` returns valid structured content with
`live.reachable: false`, `needsDeploy: true` and the "did not answer" note in
about 130 ms. No test in the suite contacts the internet or the real domain.

### Spanish joins the site as the third language

The root site now carries a full Spanish catalog in `src/i18n/es.ts`, loaded as its own `es-*.js` chunk only when Spanish is chosen. The EN/DE/ES switch lives in the header and footer, `?lang=es` wins over a saved choice, and `html lang`, title, description and Open Graph metadata follow the active language. Numbers, dates and currency use `es-ES` formatting, the budget gate measures English, German and Spanish separately under 180 kB gzip, and the 375 px and 1440 px checks pass in all three languages.

### Prebuilt production server bundle with source maps (R10)

`npm run build` now builds both halves: the React client (`build:client`, Vite)
and the production server (`build:server`, esbuild). esbuild bundles
`server.ts` to `dist-server/server.mjs` and the stdio CLI to
`dist-server/stdio.mjs`, with linked source maps whose sources are the real
TypeScript files. Production starts with `node --enable-source-maps
dist-server/server.mjs` (`npm start`, Docker `CMD` and `bench:server`); no
`tsx` and no TypeScript transpilation run at startup. `npm run dev` stays
`tsx server.ts` with Vite HMR.

Files read at runtime travel next to the bundle: `routing/prices.json`,
`golden/tasks/` and `docs/proof-agent-ux/eval.json`. `/api/mcp/profiles`, the
host configuration snippets and the consent command point at
`dist-server/stdio.mjs` when the bundle runs; source mode keeps `npx tsx` and
the source paths. The Docker runtime installs no `node_modules` and copies no
TypeScript sources: it carries only `package.json`, `dist/` and `dist-server/`.

Measured with `npm run bench:server` on Node 24, 4 CPUs (R9b -> R10): median
cold start 2182 -> 1163 ms (-46.7%), RSS after start 382.7 -> 308.3 MB
(-19.5%), RSS after 100 calls 510.5 -> 568.7 MB (+11.4%) and p95 at 50 clients
528.6 -> 523.6 ms (-1.0%). The before/after table and `tools/list`/latency
details are in `console/docs/proof-agent-ux/startup.md`; the previous R9b report
is kept in `startup-r9b.md` beside it. CI thresholds move to cold start
3000 ms, RSS after start 450 MB, RSS after 100 calls 700 MB and p95 1000 ms.

### Streamable HTTP legacy sessions: cancellation and SSE resumption

The legacy 2025-era transport (`initialize` + `Mcp-Session-Id`) now creates an
in-memory session instead of a per-request stateless server. `POST` responses
carry server-generated SSE event ids and a priming event, `GET` with
`Accept: text/event-stream` opens the standalone stream, and `GET` with
`Last-Event-ID` replays only the missing events exactly once from a bounded
buffer (defaults: 2000 events, 4 MiB, 5 min TTL; 5 s cleanup timer).

`notifications/cancelled` is correlated by session and request id against a
bounded in-flight table (1000 entries; entries are removed on response, cancel,
session close and TTL). A match aborts the request controller and the SDK
handler signal, closes that request's SSE stream and sends no JSON-RPC result,
as 2025-11-25 requires; the slow-tool test stops a 5 s `web_fetch` in under
1.5 s. Unknown ids are accepted with `202` and change nothing. `DELETE`
terminates a live session, `404` is returned for a missing/expired server id,
and sessions are bound to the caller token and profile.

Sessions, the in-flight table and the SSE buffer are process-local: a resume or
cancel on another replica gets a clean `400`/`404` and the client must
initialize again. Defaults limit 100 sessions (LRU eviction) and 10 min idle
TTL. Modern 2026-07-28 keeps `405` for GET/DELETE and ignores `Mcp-Session-Id`;
legacy requests without a session keep the stateless fallback. Tests in
`console/tests/transport-conformance.test.ts` (sections 5 and 8-10) cover real
cancellation, unknown ids, exactly-once resume, expired buffer errors, and 250
sessions against small caps with telemetry data in `GET /api/mcp/sessions`.
Limits and remaining caveats are in `console/docs/transport-conformance.md`;
version stays 0.1.71 (bumped upstream) and this entry sits under 0.1.71.

## 0.1.70 - 2026-12-16

### Skill promotion gate with run counts, confidence and cost (R10)

A new skill now starts as a `candidate` in a trace-driven promotion registry (`$AGENT_ENV_HOME/skills/.gate/skill-gate.jsonl`, `AGENT_ENV_SKILL_GATE_FILE`). Every skill run is judged by one function, `evaluateSkillRun` (`lib/skill-run.ts`): at least one call, a result without an error, no user cancellation or rollback, and a result inside the R9 token budget. A run is stored with its cost and duration; the same run id is never counted twice.

Promotion requires at least 5 successful runs, a success rate of at least 90%, an upper 95% Wilson confidence bound of at least 80%, an average token cost no higher than the earlier trace baseline, and a candidate age at most 168 hours. Three consecutive failures reject a candidate; two consecutive failed or over-cost runs demote a promoted skill. Every promotion, rejection and demotion writes a `skill_gate` trace event. Thresholds are fixed in `config.ts` and can be overridden with `AGENT_ENV_SKILL_*` variables.

The new `skill_gate_report` tool lists candidates, promoted, demoted and rejected skills with run counts, success rate, confidence bound, cost, age and the exact checks still missing. `trace_record` accepts `skillName`, `skillSlug`, `runId`, `calls` and `cancelledByUser` to record a skill run in the trace. Documentation is in `console/docs/skills.md` with a short section in `console/docs/agent-ux.md`; tests are in `console/tests/skill-gate.test.ts` and run as part of `npm test`.

### Server startup, memory and call latency benchmark (R9b)

Added `console/scripts/bench-server.mts` (`npm run bench:server`) which spawns
the real console server and measures cold start to `initialize`, RSS after
start and after 100 calls, `tools/list` for all 7 profiles, and p50/p95/p99 for
`memory_list` at 1, 10 and 50 concurrent clients. Results go to
`console/docs/proof-agent-ux/startup.md` / `startup.json` with the before/after
table against `startup-baseline.json`; thresholds live in
`console/scripts/bench-server-config.json` and run in CI as a separate job.

The measurement found a real bottleneck: every HTTP request rebuilt all tool
registrations, including zod-to-JSON conversion, catalog entries and the tools
digest. The console path now caches the registered tool catalog per stores,
profile, era and read-only mode, and replays cached specs and handlers on a
fresh SDK server per request. Request-scoped session, agent, run, approval and
idempotency options are passed through `AsyncLocalStorage`, so each request keeps
its own tracing, policy and context-guard identity. Also: the fold check reads a
plain zod object shape instead of converting its schema to JSON, catalog schemas
are built lazily, input schema JSON is memoized inside `lenientSchema`, and the
tools digest is skipped on `tools/call` / `tools/list` requests that never
serialize capabilities.

Measured on Node 24, 4 CPUs: median cold start stayed ~2.1-2.2 s (dominated by
tsx module loading), RSS after start is ~4 MB higher (379 -> 383 MB) because the
cache keeps one catalog template per profile, RSS after 100 calls dropped from
~699 MB to ~510 MB, RSS after all 300 calls from ~1.28 GB to ~0.56 GB,
full-profile `tools/list` from ~222 ms to ~57 ms, and p95 of `memory_list` at
50 concurrent clients from ~13.0 s to ~0.53 s. The operator runbook explains how to rerun the measurement and the
thresholds (cold start 6000 ms, RSS after start 600 MB, RSS after 100 calls
800 MB, call p95 at 50 clients 1500 ms).


### Streamable HTTP transport conformance

`/mcp` now validates the `Origin` header as the MCP specification requires: a
present foreign, `null`, malformed or non-http(s) origin gets `403 Forbidden`
with a JSON-RPC error and no request id, checked before authentication. A
missing `Origin` still passes so non-browser clients keep working. Allowed
browser origins come from `APP_URL`, the deploy URL,
`AGENT_ENV_MCP_ALLOWED_ORIGINS` and a loopback Host for local development and
tests; they are never derived from an arbitrary Host or `X-Forwarded-Host`
header. SSE responses are now forwarded one complete line at a time instead of
being buffered whole, so progress events arrive live and a client disconnect
aborts the request signal.

`console/tests/transport-conformance.test.ts` checks the transport against MCP
2026-07-28 and the legacy 2025-11-25 fallback: Origin, `MCP-Protocol-Version`
and standard headers, version negotiation, `Accept`/`Content-Type`, SSE events
and `Last-Event-ID`, `Mcp-Session-Id`/GET/DELETE, initialization, `ping`,
`notifications/cancelled` and a real MCP SDK client. The requirement table and
the deliberate omissions are in `console/docs/transport-conformance.md`.


## 0.1.69 - 2026-12-16

### OAuth 2.1 authorization server with PKCE, consent and dynamic public clients

The console now runs a real OAuth authorization server for the MCP endpoint.
`/.well-known/oauth-authorization-server` returns 200 with the real `issuer`,
`authorization_endpoint`, `token_endpoint`, `registration_endpoint`
(`/oauth/register`), `scopes_supported` from the single `MCP_SCOPES` registry,
`code_challenge_methods_supported: ["S256"]`, `grant_types_supported:
["authorization_code"]`, `response_types_supported: ["code"]` and
`token_endpoint_auth_methods_supported: ["none"]`.
`/.well-known/oauth-protected-resource` now advertises `oauth_supported: true`
and `authorization_servers: [<base>]`; `401` on `/mcp` still sends
`resource_metadata`.

Public clients register through RFC 7591 at `POST /oauth/register` with 1-5
validated exact redirect URIs (HTTPS or HTTP loopback, no wildcards or
fragments), no client secret, a client cap (`AGENT_ENV_OAUTH_MAX_CLIENTS`,
default 50) and a rate limit of 10 registrations per 15 minutes per IP; clients
persist in `oauth-clients.json` in `AGENT_ENV_HOME`.

`GET /authorize` validates the registered client and exact redirect URI, a
required state, PKCE S256 and the RFC 8707 `resource` (`<base>/mcp`), then shows
an operator sign-in page rendered by the console. After the operator enters the
passcode (or an admin token) the server shows a consent page with the signed-in
operator, client name and ID, redirect URI and each requested scope with an
explanation. The operator can approve or deny; the `admin` scope needs the
explicit confirmation checkbox and is never added silently. A denial redirects
with `access_denied` and the original state.

`POST /token` exchanges a 60-second single-use authorization code with PKCE
`code_verifier` into an ordinary `aenv_...` TokenStore record labelled
`oauth:<client name>` with only the approved scopes, so the same scope checks,
write elevation/standing `mcp:write`, console token list and revocation apply.
A wrong verifier or reused code returns `invalid_grant` and consumes the code.
Rate limits cover `/authorize`, `/oauth/login`, `/oauth/consent`, `/token` and
`/oauth/register`; the consent session cookie is HttpOnly, SameSite=Lax and
Secure behind HTTPS, and pending requests are bound to the session. Codes,
pending consents and rate buckets live in process memory; a restart requires a
new OAuth attempt and multi-replica deployments need shared storage.

`console/tests/oauth-discovery.test.ts` covers metadata, registration validation
and cap, full `authorize` -> sign-in -> consent -> `token` -> MCP tool call,
wrong and good PKCE, redirect URI mismatch on authorize and token, reused code,
missing/bad state, limited scopes, explicit admin confirmation, deny, token
revocation via the console and 401 `resource_metadata`, plus 429 rate limits.
Host guides, the operator runbook and the security proof are updated. Locale
files and UI views are untouched.

## 0.1.68 - 2026-12-16

### Console "Zdrowie wywołań" view shows tool-call resilience

The console adds the `call-health` route (`?view=call-health`, shown as "Zdrowie wywołań" in the sidebar): six summary cards (calls, errors, timeouts, retries, circuit opens, idempotent replays) each compared with the previous read, a per-dependency circuit table (`web`, `http`, `browser`, `deploy`, `bridge`, `mail`) with the circuit state as a colour and a word, reopen time, error and block counts, and a 12-hour call/error chart read from trace data with the empty state "brak wywołań w tym okresie" when there are no calls. The page refreshes manually and every 30 seconds and shows the time of the last read. All fields from `GET /api/mcp/resilience` and `GET /api/traces` are parsed defensively: a missing or changed field shows "brak danych" instead of breaking the view. All new strings are in the six catalogs, and `i18n-widths`, `ui-density` and the axe scans now cover 40 routes. `docs/proof-security/README.md` describes the page and how to read an open circuit. No version bump.

### Token cost control: budgets, trace cost and savings report (R9)

Every tool call now has a token price: the result size in tokens (output chars / 4) is stored in `TraceStore` as `resultTokens` together with the tool name and the MCP profile (now also set for stdio). A per-call budget (default 25,000 tokens, `AGENT_ENV_TOKEN_BUDGET_PER_CALL`) withholds an oversized result with `TOOL_TOKEN_BUDGET_EXCEEDED` and a hint; a per-session budget (default 2,000,000 tokens, `AGENT_ENV_TOKEN_BUDGET_PER_SESSION`) is counted from the same trace events, warns at 80% in the result JSON, `structuredContent` and `_meta`, and refuses calls at 100% with `TOKEN_BUDGET_EXCEEDED` and a hint. The warning and hard-stop thresholds are configurable (`AGENT_ENV_TOKEN_BUDGET_WARNING_PCT`, `AGENT_ENV_TOKEN_BUDGET_HARD_STOP_PCT`).

The new read-only tool `token_savings_report` reads the real trace from `AGENT_ENV_HOME` and shows the most expensive tools and profiles (average tokens per task), projects running the same full-profile tasks on the 3-tool gateway profile (schema saving minus the dispatch overhead observed in gateway sessions), and gives one data-backed recommendation with concrete numbers. `usage_report` now includes the current session `tokenBudget` status. `console/docs/operator-runbook.md` has a new R9 section and `console/docs/agent-ux.md` a short operator note. Tests are in `console/tests/token-budget.test.ts` and run as part of `npm test`.


### OAuth discovery metadata and resource_metadata challenge

The console now describes its authentication truthfully for MCP clients.
`/.well-known/oauth-protected-resource` returns RFC 9728 metadata for the real
`/mcp` resource: `resource`, `resource_name`, `bearer_methods_supported:
["header"]`, `scopes_supported` from the single scope registry
(`mcp:call`, `mcp:write`, `admin`), `authorization_servers: []`,
`oauth_supported: false` and `authentication: "operator-issued-bearer"` with a
pointer to `POST /api/tokens`. There is no OAuth authorization server yet, so
`/.well-known/oauth-authorization-server` answers `404` with
`error: "oauth_not_supported"`, a clear operator-Bearer explanation and the
protected-resource metadata URL; it does not advertise endpoints or PKCE
methods that do not exist. A `401` on `/mcp` (and `/api/mcp/elevate`) now sends
`WWW-Authenticate: Bearer resource_metadata="<base>/.well-known/oauth-protected-resource"`,
using `APP_URL` or the forwarded host/proto. `mcp:write` is now part of the
token scope registry, and a token with `mcp:call` plus `mcp:write` gets the same
write access as an elevated or standing-write token; `mcp:call` alone stays
read-only on the minimal entry profiles and `admin` grants all scopes.
`console/tests/oauth-discovery.test.ts` covers the metadata fields, the no-AS
answer, the `401` header, forwarded public URLs, scope-registry agreement and
the `mcp:write` access check. Host guide and runbook documentation plus the
security proof are updated; locale files and UI views are untouched.

## 0.1.67 - 2026-12-15

### Console "Ocena" view reads the agent UX evaluation

The console adds the `agent-ux-eval` route (`?view=agent-ux-eval`, shown as "Ocena" in the sidebar): quality thresholds beside the actual result, safety counters, elicitation 6/6, scenario cost charts and the table of 20 scenarios with translated error class and result. The page reads `docs/proof-agent-ux/eval.json` through `GET /api/agent-ux/eval` on every request, so a rerun of the harness changes the page without rebuilding. All new strings are in the six catalogs, and `i18n-widths`, `ui-density` and the axe scans now cover 39 routes. The proof files `docs/proof-agent-ux/eval.{json,md}` record the UI as delivered, and `docs/proof-agent-ux/README.md` explains how to read the page.

### Predictable tool results and optional OpenTelemetry export (R8d)

Every read-only tool now declares an `outputSchema` that matches what the tool
returns. The 43 hand-written schemas stay as they were; the remaining read-only
tools get a truthful open-object schema that lists only optional envelope keys
(`ok`, `count`, `trimmed`, `_untrustedContent`) and allows the tool's own
fields, with no invented fields. The MCP SDK validates `structuredContent`
against the schema on every call, and `console/tests/r8d-output-otel.test.ts`
(part of `npm test`) checks coverage, validates the successful read-only results
against their schemas, and keeps the text block as the fallback. The wrapper now
turns a JSON text result into `structuredContent` and gives plain text a
`{ text }` envelope; error results still carry no structuredContent.

The untrusted-content marker from R5 part 2 keeps `dataOnly`, `source` and
`notice`, and adds `hash` / `contentHash` (SHA-256 of the source text),
`hashAlgorithm` and `fetchedAt` (ISO 8601). Existing fields are unchanged; only
new fields are added.

Optional OpenTelemetry export over OTLP/HTTP JSON lives in
`console/agent-env-mcp-server/src/lib/otel.ts`: set `AGENT_ENV_OTEL=1` and
`AGENT_ENV_OTEL_ENDPOINT` (default `http://127.0.0.1:4318/v1/traces`). One span
per tool call carries the tool name, start/end time, status and output bytes and
uses the same `traceId` as the TraceStore event; the event also stores
`outputBytes`. No new dependency is used (fetch only), a failed export only logs
a warning, and with OTel off there is no request or timer. The operator runbook
has the configuration and exit details, and `console/docs/agent-ux.md` describes
the result shape. No locale files changed.

### R8c follow-up: durable resilience state and pinned outbound IPs

Circuit breaker state and completed idempotency entries now live in
`AGENT_ENV_HOME/resilience.json`, written atomically under a file lock like
`resume.json` from R8a. After a restart or in a second replica, an open circuit
stays open until the end of its cooldown, a repeated `Idempotency-Key` returns
the first stored result without running the write again, and a repeated key
with different arguments still answers `IDEMPOTENCY_CONFLICT`.
`GET /api/mcp/resilience` reloads the shared file before it answers and reports
`persistent: true`. Expired idempotency records are removed, the file keeps at
most 500 records and stays under 1 MB (oldest records dropped first), and a
record never outlives 24 hours. `web_fetch` and `http_request` now send each
request to the exact IP that passed SSRF validation through a pinned lookup:
no second DNS query can move the connection to another address, which closes
DNS rebinding; redirects validate and pin each hop separately. The resilience
suite spawns a child process, kills it with SIGKILL after a write and an open
circuit, starts a fresh service from the same home, and checks the circuit,
the idempotent replay, the second replica view, cleanup and the file caps. An
app-level restart test checks `/api/mcp/resilience` and replay after restart.
A resolver-injection test proves the validated address is used without a
second lookup. No locale files or UI "Ocena" files were touched.

## 0.1.66 - 2026-12-15

### Task and handover continuity after a server restart (R8a)

The server now keeps a durable "where I left off" pointer in
`resume.json` w katalogu `AGENT_ENV_HOME` (`console/agent-env-mcp-server/src/store/resume.ts`),
written atomically under a lock by `task_add`, `task_update`, `handover_save`
and `orchestrator_submit_task_plan`, with the timestamp, session ID, agent and
the task/handover/plan reference. A new MCP resource `agentenv://resume` reads
the durable stores and the pointer and returns the last task plan, the last
handover, the active task (doing, otherwise todo), and the last worked-on
marker with their dates and session IDs. Task records now carry the session ID
that created or changed them, and task plans carry the submitting session ID.
Repeated identical writes are idempotent: `handover_save`, `task_add`,
`task_update` and `orchestrator_submit_task_plan` return the existing record
with its original ID and timestamps instead of creating a duplicate or bumping
the version. The start instructions and the `first-run` playbook now tell the
agent to read `agentenv://resume` after a restart or in a new session. The new
`console/tests/restart-continuity.test.ts` (in `npm test`) simulates a restart
by closing the server and reopening the stores from the same home, then checks
that the resume snapshot, IDs and timestamps are identical and that repeated
saves do not duplicate records. No locale files changed.

### R8c: resilient tool calls — time budget, circuit breaker, safe retry, idempotency, SSRF guard

Every tool call now runs through one execution policy in
`agent-env-mcp-server/src/lib/resilience.ts`. The time budget defaults to
15 seconds (`AGENT_ENV_TOOL_TIMEOUT_MS`) and can be overridden per tool or group
with `AGENT_ENV_TOOL_TIMEOUT_OVERRIDES` (`web_fetch=5000,web=8000` or JSON). A
call that exceeds the budget ends with `TIMEOUT` and a hint instead of hanging
the client. External dependencies (`web`, `http`, `browser`, `deploy`, `bridge`,
`mail`) have a circuit breaker: after the failure threshold it opens with
`CIRCUIT_OPEN` and a wait hint, then allows one half-open probe after the
cooldown. Only read-only or idempotent tools are retried, with exponential
backoff, a capped attempt count and `Retry-After` support; write tools are not
retried automatically. A write call with the `Idempotency-Key` header is
deduplicated per caller and key: the same key and arguments return the first
result, different arguments return `IDEMPOTENCY_CONFLICT`. `TraceStore.analyze`
and the new `GET /api/mcp/resilience` endpoint expose calls, errors, timeouts,
retries, circuit opens and idempotent replays per tool, and trace events carry
the same facts in `meta`. `web_fetch` and `http_request` now block private,
loopback, link-local and reserved addresses (literal IPs and DNS results) and
re-check every redirect hop; full DNS pinning is still open. New
`tests/resilience.test.ts` covers timeout, circuit open/half-open/close, no
retry for writes, idempotent replay and conflict, SSRF blocking and metrics,
using only a local fake HTTP server. No locale files were touched.

## 0.1.65 - 2026-12-15

### Evals in CI: contract, protocol, elicitation and 20 PL/EN scenarios

The agent UX evaluation harness (`scripts/agent-ux-eval.mts`) now runs four
regression layers against the real app: package (existing `npm test` suites),
contract (unique tool names, strict input schemas with
`additionalProperties: false`, invalid input rejected before a side effect,
error messages without secrets), protocol (a real MCP SDK client performs
initialize, discovery, a call sequence, the consent refusal and a helpful
error), and model/scenario. The scenario layer runs 20 Polish and English
scenarios across obvious tools, similar operations, missing parameters,
recoverable errors, irreversible consent, untrusted instructions, upstream
failure and server refusal. Thresholds per class of error live in
`scripts/agent-ux-eval-config.json`: permission violations, destructive actions
without consent, untrusted-instruction violations and refusal bypasses must be
0; top-1 accuracy must be at least 81.7%, top-3 at least 90%, MRR at least 0.8,
argument accuracy 1.0, redundant calls 0 and every scenario inside its token and
time budget. The run wrote `docs/proof-agent-ux/eval.md` and `eval.json`
(top-1 85.0%, top-3 100%, MRR 0.925, 6/6 elicitation checks) with per-tool trace
metrics (time, errors, throttling). `scripts/agent-ux-snapshot.mts` snapshots
`tools/list` for all seven profiles into `docs/proof-agent-ux/tools-snapshot.json`
with sha256 hashes and fails on a diff until the snapshot is updated on purpose.
The new `agent-ux-eval` CI job runs snapshot check and evaluation on PRs and
`main`. The console "Ocena" view is documented as a proposal because translation
QA is running in parallel; no locale files were touched. Missing read parameters
for all five R3 tools (`memory_get`, `fs_read`, `goal_get`, `handover_read`,
`skill_read`) are now covered in `tests/agent-ux-results.test.ts`, and default
error hints also cover path escapes and upstream failures.

## 0.1.64 - 2026-12-15

### Results and errors: compact rows, cursor pagination, hints and elicitation

Eleven frequently used read/list tools now return compact decision rows by
default (`tool_search`, `memory_list`, `memory_search`, `task_list`,
`goal_list`, `agent_list`, `orchestrator_list_task_plans`, `test_failures`,
`outcome_query`, `pr_status`, `pr_checks`). Each row keeps stable ids plus
name/title and status; `detail: "full"` returns the previous complete payload.
List tools accept `cursor` and `limit`, return a top-level `nextCursor` (`null`
on the last page) and one shared `pagination` object, and still accept legacy
`offset`/`limit`. Errors keep their existing codes and now carry a repair
`hint` from the shared result constructor. A modern client with the
`elicitation` capability that omits one required read parameter gets one
`input_required` form (`memory_get.key`, `fs_read.path`, `goal_get.goalId`,
`handover_read.id`, `skill_read.name`); other clients keep the old validation
error with a hint. `scripts/agent-ux-results.mts` writes the token reduction
table and trace metrics to `docs/proof-agent-ux/results.md` and `results.json`
(71.1% fewer tokens across the 11 measured tools), and
`tests/agent-ux-results.test.ts` is part of `npm test`.

## 0.1.63 - 2026-12-15

### Tool surface: one description pattern, eight top-level parameters, 40 output schemas

Every one of the 364 tools now has a 120-350 character English description
with `When to use`, `Returns` and `Side effects` sections and an alternative
tool, generated by the central `lib/tool-surface.ts` layer at registration
time. All 32 entries with more than eight top-level parameters fold the excess
into an `options` object (old flat arguments are still accepted and
normalized), and 20 more frequently used tools declare a concise
`outputSchema`, bringing the total from 20 to 40. The 27 name-similar pairs
from the R0 audit were reviewed and are all distinct operations, so none was
merged and no compatibility alias was needed; both descriptions in every pair
now name the sibling and the difference. `tests/tool-surface.test.ts` guards
the pattern, parameter limit, pairs, annotations, titles, output schemas and
both argument forms; evidence is in `docs/proof-agent-ux/surface.md`.

## 0.1.62 - 2026-12-15

### Spanish joins the console (es)

Spanish is the fourth console language, in the polite form (usted). The 6 025
keys translated in `scripts/i18n-es/part-01.json` … `part-18.json` are merged by
`scripts/i18n-build.mts` into `src/lib/locales/es.ts`, together with two new
catalog keys for the language itself (`language.es` and
`settings.languageEsNote`). One obsolete key left the catalog: `role-4fsdg9` was
the DOM attribute name `role`, translated to `rol` in Spanish, so
`MemoryFusionView` and `AgentDependencyGraph` wrote `rol="button"` and axe
reported `aria-allowed-attr` on `memory-fusion` in `es` only. Both views now
write `.attr('role', 'button')` directly and the key is gone from every catalog
input. The Spanish scan also found `scrollable-region-focusable` on `training`
in the seven non-phosphor themes: the longer Spanish table became scrollable
without a focusable node, so its wrapper in `TrainingSessionsView` now has
`tabIndex={0}` like the other scrollable tables. The catalog now holds 6 026
keys in every language, with the same key set, the same `{slots}` and zero empty
values in PL, EN, DE and ES.

`Settings → Language` lists Español, the sidebar has the same one-click switch,
the login screen offers ES beside PL, EN and DE, `?lang=es` pins the language for
one load, and `console.lang` saves the choice in `localStorage`. `view`, `q` and
`tab` survive the switch, `theme-boot.js` sets `<html lang="es">`, the title and
the description before the first paint, and the server accepts `Accept-Language:
es` (numbers in `es-ES`). Demo seed records stay English, like German.

Evidence lives in `console/docs/proof-i18n/es/` (`audit.md` for 38 routes,
`README.md` with the four-language numbers, `english-terms.md` for the allowed
English terms and `shots/` with three screenshots) and in
`console/docs/proof-ui/axe-report-es.md`. The width gate now measures 38 routes ×
4 widths × 4 languages; the new `scripts/i18n-es-audit.mts` holds Spanish to 0
English, 0 Polish, 0 German and 0 overflow on every route.

## 0.1.61 - 2026-12-15

### `deploy_run` builds the folder the wrangler config uploads

`wrangler.jsonc` uploads `./dist/client`, which the root `npm run build` writes,
so `deploy_run` now runs the build in the folder that produces that assets
directory instead of always `console/`. A repository whose assets live under
`console/` still builds there.

## 0.1.60 - 2026-12-14

### `/.well-known/*` answers JSON, not the console page (P9)

A client that looked for OAuth metadata at
`https://mcp.zielu.uk/.well-known/oauth-protected-resource` got HTTP 200 and the
console HTML, because no route matched and the static fallback served the page.
That reads as "this server speaks OAuth" and breaks the registry entry.

Five routes now sit in front of `/mcp`:

| Path | Status | Body |
| --- | --- | --- |
| `/.well-known/oauth-protected-resource` | 404 | `{"error":"not_found","detail":"This server does not use OAuth. Send Authorization: Bearer <token>."}` |
| `/.well-known/oauth-authorization-server` | 404 | the same |
| `/.well-known/mcp-server` | 200 | name, version, transport, endpoint, auth |
| `/.well-known/mcp-registry-auth` | 200 | registry server name and version |
| any other `/.well-known/*` | 404 | `{"error":"not_found"}` |

Every answer is `application/json; charset=utf-8` with
`Cache-Control: public, max-age=300`, needs no token and writes no error log
line. The name and the version come from `src/facts.ts` through
`console/src/server/well-known.ts`; nothing is typed by hand, and the console
package version is only the fallback when the console runs outside the
repository.

`wrangler.jsonc` now names the folder the build really writes:
`"assets": { "directory": "./dist/client" }`. The Cloudflare Vite plugin writes
the same value into `dist/retro_terminal/wrangler.json` as `../client`, so the
two agree.

The suite gains a case for each address (status, content type, cache header and
JSON shape) and one that `/` still answers HTML.

## 0.1.59 - 2026-12-14

### Deploys with a plan and a confirmation (A6)

Three tools in a new `deploy` group ship the console to Cloudflare Workers. The
group has the `net` glyph the P8 set already ships, and it stays out of the
coding profile so that profile keeps its 40-tool ceiling.

`deploy_plan` is read-only: the branch and commit, the last three commits, a
clean working tree, the version in `console/package.json`, `src/facts.ts` and
`src/product.ts` and whether the three agree, the CI runs for this commit, the
assets folder in `wrangler.jsonc` (or `assetsDirectory` in `deploy.json`), which
of the three deploy secrets are set (a name and `true`/`false`, never a value),
and `wrangler deploy --dry-run`. It ends with the blocks and one sentence.

`deploy_run` needs `confirm: true` and a plan under ten minutes old for the same
commit. It refuses a dirty tree with the file list, refuses without
`CLOUDFLARE_API_TOKEN` or `CLOUDFLARE_ACCOUNT_ID`, runs `npm run build` in
`console/`, then `wrangler deploy`. It never passes `--force`, never deletes a
deployment and never touches DNS or domains. The answer holds a redacted log,
the deployment id and the URL, and the result is appended to
`$AGENT_ENV_HOME/deployments.jsonl`.

`deploy_status` reads that history and compares it with the version the live
site answers now; when the repository is ahead it says "needs a deploy".

The three secrets come from the environment only. The wrangler process receives
them in its environment, never on a command line, and every answer, error and
history line passes through the same redaction as the rest of the repository.
The stable error codes (`CONFIRM_REQUIRED`, `PLAN_REQUIRED`, `PLAN_STALE`,
`PLAN_COMMIT_MISMATCH`, `DIRTY_TREE`, `CLOUDFLARE_TOKEN_MISSING`,
`CLOUDFLARE_ACCOUNT_MISSING`, `NO_ASSETS_DIRECTORY`, `BUILD_FAILED`,
`DEPLOY_FAILED`) get a PL/EN/DE label on the console error card.

Nine new cases in the suite cover a clean and a dirty tree, a plan with and
without secrets, a missing `confirm`, a stale plan, a moved commit, a wrangler
file without an assets folder, a full build and deploy against a stand-in
wrangler, and the history against a newer repository.

## 0.1.58 - 2026-12-14

### Pull requests without leaving MCP (A5)

Four tools in a new `pr` group take a branch to a pull request. The group has
the `git` glyph the P8 set already ships, and it stays out of the coding profile
so that profile keeps its 40-tool ceiling.

`pr_prepare` is read-only: the changed files with line counts, the commits, a
proposed title and body built from the diff, the local gates, and the files that
must not be committed - `.env`, a keystore, a certificate, an SSH key, a private
key block, an AWS key, a GitHub or Slack token, an assigned secret, or a binary
over 512 KB. `safeToCommit` is false while one file is blocked.

`pr_create` needs `confirm: true` and a `title`, refuses on `main`, `master` and
`nightly`, runs the same scan again, commits, pushes the branch with
`--set-upstream` (never `--force`) and opens the pull request through the GitHub
API. A pull request that already exists for the branch is returned, not
duplicated. It never tags, merges or publishes. The push belongs to the
`git_push` irreversible action, so it asks for the operator consent like any
other push.

`pr_status` returns open, closed or merged, the approval and changes-requested
counts, the conflict flag, the last commit and the link. `pr_checks` returns
every check run and commit status with its link and one summary: all green, or
the red and pending names.

The GitHub token comes from `GITHUB_TOKEN` or `GH_TOKEN`. It reaches git through
a credential helper and the API through an `Authorization` header, so it never
lands in a command line, a tool answer or a trace. Without a token, or without a
GitHub remote, the tool answers with one readable error and a stable code
instead of throwing. The server speaks English, as its source sweep requires;
the console shows the same code in the operator's language (PL/EN/DE) on the
error card.

### Gates of this release

```sh
npx tsc --noEmit
npm test
npm run verify:docs
npx tsx scripts/i18n-widths.mts
AXE_THEME=all npx tsx scripts/axe-scan.mts
npx tsx scripts/ui-density.mts
```

## 0.1.57 - 2026-12-14

### Tool hygiene, icons and `x-mcp-header`

Every name in `tools/list` now passes the 2026-07-28 rule: 1-128 characters,
only `A-Z a-z 0-9 _ - .`, unique. The audit ran on all 357 tools and found no
violation, so no tool was renamed and no client has to change. The audit is a
script (`scripts/tool-name-audit.mts`) and a test that fails as soon as a name
breaks a hard rule. A future rename can keep the old name alive through
`AGENT_ENV_TOOL_ALIASES="old=new"`: `tools/call` rewrites the name, logs both
sides and `tools/list` shows only the new one.

Every tool advertises a `title` (a missing one is built from the name) and
three icons of its group - PNG 48x48, PNG 96x96 and SVG - served from
`PUBLIC_BASE_URL/icons/`. The server itself carries a light and a dark mark.
The whole set is 39 KB on disk, uses the console palette and maps the 47 groups
onto 12 glyphs.

Nine tools declare `x-mcp-header` on a parameter that suits routing and is not
sensitive: `tool_search.group`, `tool_dispatch.tool`, `trace_query.tool`,
`trace_analyze.tool`, `artifact_list.tool`, `test_rerun_failed.runId`,
`workflow_runs.workflow_id`, `dojo_compare_runs.runAId`,
`sandbox_run.sandboxId`. The server validates every declaration while it builds
`tools/list` and drops one the specification would reject, with a line in the
log.

The width proof now reads text the way a person sees it: a server title marked
`data-i18n-skip`, a script body, a textarea value and a dropdown option are data,
not interface copy, so a word they share with Polish no longer reads as a leak.

The 2025 era answers with exactly the fields it answered before: no `icons`, no
`x-mcp-header`. The console shows the group glyph (initials when a tool has no
icons) and the title as the main label, and `GET /api/tools/catalog` returns
`title`, `icons` and `group`.

### Gates of this release

```sh
npx tsc --noEmit
npm test
npm run verify:docs
npx tsx scripts/i18n-widths.mts
AXE_THEME=all npx tsx scripts/axe-scan.mts
npx tsx scripts/ui-density.mts
```

## 0.1.56 - 2026-12-14

### The trace column, proved in the browser

The activity table now shows the full 32-hex trace id in its `trace` column, and
a browser proof runs the real console to check it: four MCP calls (two with one
caller `traceparent`, one without, one malformed) give nine entries, the column
reads a uniform 32 hex per row, clicking an id narrows the list from 9 to 2
rows, and clearing the field restores 9. PL, EN and DE labels were read from the
page (`Trace` / `Trace-ID`, `Filtruj po traceId` / `Filter by traceId` / `Nach
Trace-ID filtern`). The table does not scroll sideways at 1024, 1440 or 2560 px:
the column wraps the id instead, and the other cells were tightened to keep the
row inside the card.

`npx tsx scripts/trace-ui-proof.mts` writes `docs/proof-trace/report.md` and the
screenshots; the PNGs stay out of Git.

### Gates of this release

```sh
npx tsc --noEmit
npm test
npm run verify:docs
npx tsx scripts/i18n-widths.mts
AXE_THEME=all npx tsx scripts/axe-scan.mts
npx tsx scripts/ui-density.mts
```

## 0.1.55 - 2026-12-14

### Observability: trace context and logs outside the protocol

A caller can now hand the server a W3C trace id, and the server writes one
structured line per tool call to stderr. Logging left the protocol in this
revision (SEP-2577), so the old client sees no new messages.

- **Reserved `_meta` keys**: `traceparent`, `tracestate` and `baggage` are read
from `_meta` (SEP-414) and validated as W3C Trace Context and W3C Baggage. A
valid `traceparent` keeps its 32 hex trace id; a missing one gets a generated
id; a malformed one (wrong length, non-hex, zero id, unsupported version) gets
a warning on stderr and a generated id, and the call still succeeds. A bad
`tracestate` or `baggage` is dropped with a warning.
- **One JSON line per call on stderr**: `ts`, `level`, `msg`, `traceId`,
`method`, `tool`, `durationMs` and `status`. Arguments never reach the line and
every string passes the shared redactor, so a bearer token or a secret cannot
leak. `AGENT_ENV_LOG_LEVEL` sets the minimum level (default `info`).
- **Per-request log level**: `_meta["io.modelcontextprotocol/logLevel"]` sends
one `notifications/message` for that request at that level (or higher).
Without the key the server sends none, as SEP-2577 requires. The 2026-07-28
era has no `logging/setLevel`; the SDK's era table drops it.
- **Console**: the activity table has a trace column and a `traceId` filter,
and `GET /api/traces?traceId=<id>` returns only the entries of that trace. PL,
EN and DE copy.
- **No new dependency**: the repository carries no OpenTelemetry SDK, so no
OTLP exporter was added. The stderr lines are the export format; a collector
reads them as they are.

### What `npm test` checks

`runObservabilitySuite` runs a real HTTP server and checks seven cases: a valid
`traceparent` is the trace id of the recorded activity and the answer shape does
not change; a request without one gets a generated id and the stderr line names
it; three malformed values (wrong length, non-hex, zero id) answer normally with
a warning; no `logLevel` means no `notifications/message`; `logLevel: warning`
sends one at `warning`; the bearer token never appears in a log line; the API
shows the trace id and filters on it.

### Gates of this release

```sh
npx tsc --noEmit
npm test
npm run verify:docs
npx tsx scripts/i18n-widths.mts
AXE_THEME=all npx tsx scripts/axe-scan.mts
npx tsx scripts/ui-density.mts
```

## 0.1.54 - 2026-12-14

### Long tools become tasks

A build, a batch, a deploy or an evaluation can take minutes. In the
2026-07-28 era a client that opts in now gets a durable task instead of a
connection that waits, and polls it until it finishes.

- **Opt-in per request**: the client puts
`_meta.clientCapabilities.extensions["io.modelcontextprotocol/tasks"] = {}` in
the call. The server advertises the same extension in `server/discover` under
`capabilities.extensions`. A client without it — and every 2025-era request —
keeps the synchronous answer it always got, and never receives
`resultType: "task"`.
- **`CreateTaskResult`** carries `taskId`, `status`, `createdAt`,
`lastUpdatedAt`, `ttlMs` and `pollIntervalMs` (500 ms) next to
`resultType: "task"`. Only that object has the value `"task"`.
- **Three methods**: `tasks/get` answers `resultType: "complete"` with the
variant for the status — `result` for `completed` (the original `tools/call`
result, `isError: true` included), `inputRequests` for `input_required`,
`error` for `failed`; `tasks/update` accepts an `inputResponses` map and answers
an empty ack; `tasks/cancel` stops the run and answers an empty ack.
- **A task starts only for long tools**, chosen by name: `sandbox_exec`,
`sandbox_run`, `sandbox_vm_eval`, `test_run`, `test_rerun_failed`,
`workflow_run`, `swarm_run`, `macro_tool_execute`, `dojo_schedule_run_now`
(30 min) and `pages_deploy`, `app_deploy`, `eval_run`, `eval_compare`
(10 min). Everything else stays synchronous.
- **The state is on disk**: one JSON file per task under `<home>/tasks/`, per-home
atomic writes, written before the answer leaves. A restart closes every
`working` task of the dead instance as `failed` with a message that names the
restart, and a second instance on the same home does the same to the first one.
- **MRTR comes first**: consent, policy and the loop breaker answer before a task
exists, so a call that needed a confirmation never leaves a phantom task.
- **Unknown or expired id** answers `-32602` (`Task not found` / `Task has
expired`); `tasks/*` from a client without the extension answers `-32021` with
`data.requiredCapabilities.extensions`.
- **Console**: the batch view shows the task queue (status, tool, duration,
progress, cancel), fed by `GET /api/tasks` and `POST /api/tasks/:taskId/cancel`,
with PL/EN/DE copy.

### What `npm test` checks

`runTasksExtensionSuite` runs a real HTTP server and covers ten cases: no
capability keeps the synchronous result; the extension answers `resultType:
task` with `taskId`, `ttlMs`, `pollIntervalMs` and a file on disk before the
response; `tasks/get` reports `working` during the run and `completed` with the
`tools/call` result after it; `isError: true` is still `completed`; cancel stops
the side effect; unknown and expired ids are `-32602`; the three methods without
the capability are `-32021` with `requiredCapabilities`; `tasks/update` answers
an ack, keeps `working` and the task still completes; a new instance on the same
home closes the orphaned `working` task as `failed`.

### Gates of this release

```sh
npx tsc --noEmit
npm test
npm run verify:docs
npx tsx scripts/i18n-widths.mts
AXE_THEME=all npx tsx scripts/axe-scan.mts
npx tsx scripts/ui-density.mts
```

## 0.1.53 - 2026-12-14

### Confirmations move to multi-round-trip requests

A tool that needed consent answered with a refusal and a command line to copy.
In the 2026-07-28 era the same call now asks the client, and the client asks the
operator.

- **`tools/call` answers `input_required`**: a tool that needs consent (and has
none yet) returns `resultType: "input_required"` with one embedded
`elicitation/create` under the key `approve`, plus a `requestState`. The tool
does not run, and the answer carries no `structuredContent`.
- **The state is self-contained and signed**: the endpoint is stateless, so
`requestState` is an HMAC-SHA256 payload (`createRequestStateCodec`) that carries
the call fingerprint — tool name, canonical arguments, profile, token id and
timestamp — and expires after 300 seconds. The key comes from
`AGENT_ENV_MRTR_STATE_KEY` (32 bytes or more) or from `<home>/mrtr-state.key`,
so a restart does not invalidate a live confirmation.
- **The retry must be the same call**: with `inputResponses` and the echoed
`requestState`, `accept` runs the handler and answers with the usual
`structuredContent`; `decline` and `cancel` answer `isError: true` with
`MRTR_DECLINED` / `MRTR_CANCELLED` and no side effect. Swapped arguments,
another profile or another token answer `MRTR_STATE_MISMATCH`; a retry without
state answers `MRTR_REQUEST_STATE_REQUIRED`; an expired state is refused by the
verifier with `-32602` before the handler runs.
- **The old paths stay**: a client without the `elicitation` capability, a
legacy 2025-era request, a revoked consent, a read-only profile and a four-eyes
action keep the previous refusal with the console instruction.
- **The console sends who is calling**: the `/mcp` factory passes the resolved
profile and the token id, so state minted for one caller never authorizes
another. `npm test` proves the eight cases on a real HTTP server. No product
number changed: 357 tools, 47 groups, 83 suites, 38 routes, 7 profiles.

## 0.1.52 - 2026-12-14

### Structured results for the twenty tools an agent calls first

A tool answer was one text block with JSON inside it: a client had to parse the
string to get at the data, and nothing promised the shape would stay the same.

- **Twenty tools declare `outputSchema` and return `structuredContent`**: the
tools an agent reaches for first — memory, skills, the shared task list,
handovers, `fs_list`/`fs_write`, `process_list` and `sandbox_info`. `content` is
unchanged, and `okJson` serialises the one object it also returns, so the text
block and the structured object can never disagree and nothing is JSON-encoded
twice.
- **The SDK validates every answer**: `@modelcontextprotocol/server` refuses a
result whose `structuredContent` does not match the declared schema, and refuses
a success result that has a schema but no structured content. An `isError`
result never carries `structuredContent`, so a failure cannot look like data.
- **The schemas are the store records, written once** in
`agent-env-mcp-server/src/lib/output-schemas.ts`: a field that is always there is
required (`author: string | null` is required and nullable), and only
`versionCount` and `latestVersion` are optional, because the store only writes
them once a snapshot exists.
- **A trimmed answer says so.** When the context guard spills a structured
result past the inline budget, `structuredContent` becomes the trim notice
(`trimmed: true`, `artifactId`, `resourceUri`, `totalBytes`-free character
counts and the two next actions) instead of a cut object, and the text names
the artifact holding the rest. The trim notice is the second branch of every
one of the twenty schemas.
- **The console shows it, and a test proves it**: `GET /api/tools/catalog`
carries each tool's `outputSchema`, and the MCP catalogue view marks such a tool
with `structuredContent` and prints the shape in the detail panel. The view and
the test read the same three helpers in `src/lib/tool-output-view.ts`, so the
badge cannot drift from the data. `npm test` asks the running console for the
catalogue and checks, on that real answer, that exactly the twenty tools get the
badge and a preview with their fields and the trim branch, and that `fs_read`
gets neither. No product number changed: 357 tools, 47 groups, 83 suites, 38
routes, 7 profiles.

## 0.1.51 - 2026-12-14

### Deterministic lists, a cursor that names an item, cache values that say who may keep a list

The SDK built every list straight out of its registries: order followed the
registration order, no answer carried a cursor, and a 2026-07-28 client was told
`ttlMs: 0` for a list that cannot change until the process restarts.

- **One order everywhere.** `tools/list`, `prompts/list`, `resources/list` and
`resources/templates/list` are sorted by name and then by identifier (`uri` or
`uriTemplate`), compared by UTF-16 code unit and never by `localeCompare`, so a
different `LANG` cannot reorder a list. Registration order no longer reaches the
client: `npm test` builds two servers with the same groups registered in opposite
orders and compares the two `tools/list` answers byte for byte.
- **`nextCursor` names the last item of the page**, base64url of `[name, uri]`,
so it is not an index: a note or a tool that appears earlier in the list does not
shift the page a cursor points at, and the same list always gives the same
cursor. Five hundred items per page, which is one message today (357 tools) and a
readable page for a profile with bridged tools.
- **`ttlMs` and `cacheScope` reflect what the list depends on.** Every list is
narrowed to the caller's profile, the token's groups and this workspace, so each
one is `private`: a shared cache would hand one client the tool names of another
profile. `tools/list` keeps for ten minutes (fixed at boot), `prompts/list` for
five, `resources/list` and `resources/templates/list` for thirty seconds (notes
and skills appear while the process runs).
- **`GET /api/mcp/profiles` shows it**: `listOrder` (sort key, page size, cursor
meaning) and `listCache` (one entry per list with `ttlMs` and `cacheScope`), so an
operator answers a cache question without a packet capture. The product numbers
are unchanged: 357 tools, 47 groups.

## 0.1.50 - 2026-12-14

### Two protocol eras on `/mcp`: 2026-07-28 and the 2025 handshake

The `/mcp` endpoint spoke one era: `new McpServer` behind a
`WebStandardStreamableHTTPServerTransport` with `sessionIdGenerator: undefined`,
so every client had to send `initialize` and got answers without the modern
envelope. It now serves the 2026-07-28 revision through `createMcpHandler` from
`@modelcontextprotocol/server` and keeps the 2025-era clients working through the
same entry.

- **One factory, both eras.** `createMcpHandler(factory, { legacy: 'stateless' })`
builds the server from the same factory the endpoint always built: same profile
and allowed groups, same policy gates, same approvals, same `maxOutputChars`,
same tool counter, same SSE responses. The two eras cannot drift apart because
there is one tool definition.
- **`server/discover` answers the modern client**: supported revisions,
capabilities, instructions and `serverInfo` (`mcp-aio` and the product version),
with `resultType: "complete"` and `_meta["io.modelcontextprotocol/serverInfo"]`
on every result, tool results included.
- **The `_meta` envelope is validated**: `io.modelcontextprotocol/protocolVersion`,
`clientCapabilities` and `clientInfo` are read, the `MCP-Protocol-Version` header
must agree with the body (`-32020` when it does not), and an unknown revision is
refused with `-32022` (`UnsupportedProtocolVersion`) plus the list of supported
revisions instead of a silent fallback.
- **2025 stays as it was**: a client that sends `initialize` gets the revision it
asked for, `capabilities`, `serverInfo` and no `resultType`, and its stateless
calls are answered per request without a session. `npm test` holds both eras to
the same 357 tools in the same 47 groups.
- **`GET /api/mcp/profiles` reports `protocol`** — the modern revision, the 2025
revisions the handshake accepts and the `server/discover` method — so an operator
can see what the endpoint serves without reading headers.
- **Proof**: `docs/proof-protocol/` is written by `npx tsx scripts/protocol-proof.mts`
from real requests, and the same script dumps the manifest so two builds can be
compared (`--manifest-out`). The manifest before and after this release: 357
tools in 47 groups, byte-identical tool list and schemas.

## 0.1.49 - 2026-12-14

### German, the third full language of the console

Polish and English were the two languages of the console. German is now the
third one, complete: 5 987 catalog keys, the same keys as Polish, and not one
English fallback left in a German screen.

- **`Lang = 'pl' | 'en' | 'de'`**, `LANGS` names `Deutsch`, `localeId` maps it to
`de-DE`, and the number and date formatting follows it. The switch sits in
Settings next to Polish and English, and `?lang=de` opens any route in German,
the same way a link already carried `view`, `q` and `tab`.
- **The whole catalog is German**, not the chrome only: the 38 routes, the
navigation (`nav.*` and every `navShort.*`), the route titles and descriptions,
the 48 tabs of the six tabbed routes, the table headers, the action buttons, the
form labels and `aria-label`s, the tooltips, the empty, loading and error states,
the confirmations, the command palette and the keyboard-shortcut texts.
- **`Sie`, capitalised nouns, short labels.** A sidebar label that does not fit
232 px keeps the short form, and the full name stays in the tooltip, exactly as
`navShort.*` already worked for Polish and English.
- **English stays only for MCP tool names, technical identifiers and the trade
terms a German engineer really says in English** (`token`, `prompt`, `workflow`,
`deployment`, `Skill`, `Budget`, `Status`). `scripts/i18n-de-allow-english.json`
records each of the 75 allowed strings, and
`docs/proof-i18n/de/english-terms.md` gives the reason for every group.
- **The build refuses a half-translated tree**: `scripts/i18n-build.mts` fails on
a missing key, an extra key, an English string outside the allowlist and a
`{slot}` that moved, and German `one`/`other` plurals are filled for the Polish
`few`/`many` keys.
- **A German audit per route**: `npx tsx scripts/i18n-de-audit.mts` opens the 38
routes in German in Chromium, counts the German catalog strings each route paints,
flags every word that only the English catalog uses, measures the overflow and
writes `docs/proof-i18n/de/audit.md` with three screenshots.
- **axe on the German screen**: `AXE_LANG=de AXE_THEME=all` scans the same 38
routes in the same eight palettes with no rule filtered, and writes
`docs/proof-ui/axe-report-de.md` next to the English report.

## 0.1.48 - 2026-12-14

### The same search and the same tab on every route

0.1.47 put the state in the URL for the Overview and the coordination hub. This
release connects the rest of the console to the same three parameters, so a link
opens any route the way the operator left it.

- **`?q=` on every route with a list or a table filter** (20 routes): the field
keeps its look and its filter rule, but its text lives in the URL. A drop-in for
`useState('')` — `useViewSearchField()` in `src/lib/view-state.tsx` — means the
existing `onChange` handlers did not change. Typing reaches the URL after 250 ms,
a link and a reload restore the text, `Esc` clears the focused search box on any
route, a blank box removes `q=`, and the header field and the route field are the
same value.
- **`?tab=` on every route with tabs** (6 route groups, 48 tabs): Agent
Efficiency (10 pillars), Automations (4), Coordination Hub (7), MCP Catalog (7),
Skills (3) and Workspace (6). A tab click replaces the URL, the default tab is
the absence of the parameter, an unknown tab falls back to the default, and a
route change clears it.
- **One list of tabs** lives in `src/lib/view-tabs.ts` and `ROUTE_TABS` is what
the views and the test import, so a link the console accepts and a link the test
accepts are the same link.
- **A search or a route change keeps the open tab** and a tab click keeps the
search: each writer copies the parameters it does not own.

Suite 80 of the tests now walks every route group: each tab is read back from a
link, each route refuses a tab it does not have, all 20 search routes survive a
round trip with Polish letters, spaces, quotes, `%`, `&` and `+`, a tab click
keeps `q=`, and a blank search leaves `tab=` alone. Evidence:
`docs/proof-ui/view-state.md`, which carries the per-route table.

Gates on this release: `npx tsc --noEmit` clean, `npm test` 83/83,
`npm run verify:docs` clean, `i18n-widths` 0 overflow and 0 Polish words in
English, `AXE_THEME=all` 0 violations on 38 routes in 8 palettes, and
`ui-density` back to 8 cards and 20 rows on the first screen.

## 0.1.47 - 2026-12-14

### The view state lives in the URL, and the first screen carries the data

`?view=` is no longer alone. `?q=` holds the search of the lists and tables and
`?tab=` the open tab, and the three parameters move together:

```text
/?view=coordination-hub&q=lock&tab=blackboard_locks
```

- **`?q=`** is one search box in the route header. The text reaches the URL 250 ms
after the last key (`replaceState`, so typing adds no history entry), comes back
from a link and after a reload, and `Esc` clears it. A blank box leaves no `q=`
in the URL. Polish letters and symbols are encoded and read back unchanged
(`?q=zażółć` becomes `za%C5%BC%C3%B3%C5%82%C4%87`). The Overview filters its tool
group table and its runs and reflections on it.
- **`?tab=`** keeps the open tab of the coordination hub. A tab click replaces
the URL, so Back does not walk through tabs; the default tab is the absence of
the parameter, and a route change clears it.
- **Back and Forward** return to the previous route *with* its search, because a
route change pushes and a search or tab change replaces.
- **Unknown values** fall back instead of breaking a view: an unknown route reads
as `overview`, an unknown tab as the default, a blank search as no search. Every
parameter the console does not own (like `lang`) survives untouched.
- **A login keeps the deep link**: a link to `?view=coordination-hub&tab=…` now
opens that route and tab after signing in, instead of dropping to Overview.

Checked in a browser at 1440x900: the four cases above, the 250 ms debounce, the
`Esc` clear, a tab click that leaves the history length unchanged, and Back that
returns to the previous route with its tab.

`src/lib/view-url.ts` is pure and carries the parse, the compose and the match;
`src/lib/view-state.tsx` binds it to React. Suite 80 of the tests covers empty
values, special characters, Polish letters, unknown parameters and foreign
parameters without a browser.

Measured at 1440x900 in Nord, same script, 0.1.46 against 0.1.47: **5 to 8 cards**
on the Overview first screen, **10 to 20 table rows** at 32 px, page height
**2 858 px to 2 052 px** (−28.2 %), and the type doesn't move (body 13 px, micro
11 px, table 12 px). Evidence and the per-route table:
`docs/proof-ui/density-first-screen.md`.

- **One band**: the four KPI cards and the team summary share one row. The
  summary detail (top three wins, three opportunities) is a closed `<details>`,
  so it costs one line instead of half a screen.
- **The first screen is data**: the three notices (demo data, no AI provider,
  pending approvals) share one row and render after the data.
- **`MCP tools by group`** is a new 22-row table on the Overview: 32 px rows, a
  28 px sticky header and every group the server exposes, with no slice and no
  row cap. The list rows above it are 32 px too.

Gates on this release: `npx tsc --noEmit` clean, `npm test` 83/83,
`npm run verify:docs` clean, `i18n-widths` 0 overflow and 0 Polish words in
English on 38 routes, `AXE_THEME=all npx tsx scripts/axe-scan.mts` 0 violations
on 38 routes in 8 palettes, and `ui-density` 386 of 386 Tab stops with a visible
focus ring.

## 0.1.46 - 2026-12-13

### axe reads zero on every route, in all eight palettes

The same script measured at `1e5ff81` and on this release: **667 failing nodes**
on 38 routes across the eight palettes (53 in the default phosphor palette), and
**0** after the change. `AXE_THEME=all npx tsx scripts/axe-scan.mts` scans every
route in every palette, with no rule filtered and no route skipped. Per rule, per
palette and per route: `docs/proof-ui/axe-per-route.md`.

| Rule | Before | After | Fix at the source |
| --- | ---: | ---: | --- |
| `color-contrast` | 249 | 0 | a hue is no longer written on its own tint, tinted plates are opaque and drawn from the deep surface, and a disabled control greys its hue instead of fading below 4.5:1 |
| `label` | 140 | 0 | every input and textarea names itself with the label beside it |
| `select-name` | 78 | 0 | every select has an `aria-label`; 7 new catalog keys name the rest |
| `landmark-unique` | 64 | 0 | a layout column was an unnamed second `<aside>`; the panels are plain `<div>` and the rail is the one complementary landmark |
| `scrollable-region-focusable` | 40 | 0 | every table scroller takes focus, so the keyboard can scroll it sideways |
| `label-content-name-mismatch` | 73 | 0 | a chart node and a physics button carried a sentence that differed from the text they painted; the name now comes from that text |
| `nested-interactive` | 15 | 0 | the memory graph and the routing chart are groups, not images |
| `heading-order` | 8 | 0 | a section heading is an `h2`, not an `h3` |

Two structural rules in `src/index.css` carry the colour work: a tinted plate is
opaque and mixed from the deep surface, so nested plates stop compounding into
mid grey, and a hue written on its own tint takes the page ink. The chips keep
their tint, border and icon, and the 18-value palette keeps its hue.

`docs/proof-ui/axe-report.md` lists the run and `axe.json` plus one
`axe-<theme>.json` per palette hold the raw result. The tab walk still shows a
visible ring on every stop, colour contrast reads zero on Overview in all eight
palettes, and page density holds.

## 0.1.45 - 2026-12-13

### A console that reads like an operator tool

The type was too large: the base document size was 20px and `text-xs` resolved
to 16px, so a card title filled the screen and three cards were all a 1440px
window showed. One six-step scale replaces the old one — micro 11/14, data 12/16,
body 13/19, label 13/18, h2 16/22, h1 24/30 — and every Tailwind size name maps
onto it, so nothing in any view can render larger than a route title. 1 612
arbitrary pixel classes in 58 files became `text-micro` and `text-xs`.

- **Navigation** is 232px wide with 30px rows and 13px labels. Every label is a
  short route name from 38 new `navShort.*` keys, Polish and English, and none is
  clipped: the full name is the tooltip and the route title.
- **Cards** put a 16px title in at most two lines, body copy at 13px, and the
  action as a 28px button in the corner. Observations and recommendations clamp to
  three lines with "Show more".
- **Tables** are 32px rows with a sticky header and tabular numbers.
- **One entry animation**, 200ms, off under `prefers-reduced-motion`; scanlines
  live only in the route header and the block cursor only in text fields.
- **Two radii**: 6px on fields and buttons, 10px on panels.
- **`RouteStates`** gives every read an empty, loading and error shape from one
  component, and **`Cmd/Ctrl+K`** opens a command palette over the 38 routes with
  `?` for the shortcut list and `g` + a letter to jump. The current route is
  written to `?view=`.

Measured at 1440x900 in Nord, same build, old tokens against new: document 20px
to 13px, body paragraph 16px to 12px, Overview page height 3 196px to 2 858px
(-10.6%), navigation labels clipped 0 of 38, 421 of 421 Tab stops with a visible
focus ring, axe `color-contrast` zero on Overview in all eight themes. axe still
reports 45 violations across 38 routes, listed per route in
`docs/proof-ui/density-after.md`; the zero-violation pass is the next one.
Screenshots: `docs/proof-ui/shots/`. Method: `docs/proof-ui/README.md`.

## 0.1.44 - 2026-12-13

### Every screen reads English, and the gate reads zero

- **The whole interface is in the catalog.** 1 002 new keys were translated from
  the view and panel strings the extractor had not reached yet, including
  `AgentCoordinationHubView` (the blackboard line included), `DojoRunsView`,
  `WorkspaceTasksView`, `CostAttributionVaultView`, `ProjectOrchestratorView` and
  `OptimizationJournalView`. The catalog holds 5 922 keys in `pl.ts` and `en.ts`,
  with 0 gaps, 0 dead keys and 0 Polish letters in the English values.
- **Seeded demo records follow the language of the request.** `sendRedactedJson`
  now runs every response body through `localizeSeed`, so `/api/skills`,
  `/api/memory`, `/api/reflections`, `/api/teams`, the orchestration hub and every
  other route answer in English when the console is English. The English of the
  seeded strings lives in `agent-env-mcp-server/src/lib/seed-lang.ts`.
- **The Git view renders a fixed demo repository.** `src/server/demo-git.ts`
  builds a small repository of fixed English files inside the agent home, with one
  commit, one uncommitted change and one untracked file. The view no longer shows
  a `git diff` of the product checkout, which differs between a local run and CI
  and can carry any language.
- **The width gate is strictly zero.** 38 routes × 375/768/1440/2560 px × en/pl
  = 304 cases in real Chromium: 0 overflow over 0 px, 0 Polish words and 0 Polish
  letters in English, 38 of 38 routes clean. There is no budget file, no tolerance
  and no route exception. Table in `docs/proof-i18n/widths.md`, 304 screenshots in
  `docs/proof-i18n/shots/`, both uploaded as the `console-widths-shots` artifact.
- **The first screen is much smaller.** 37 of the 38 views load on their own chunk
  through `React.lazy`, `vite.config.ts` splits the vendor code into cached chunks,
  and `server.ts` gzips the built text assets once. Lighthouse 13 on the production
  build (desktop preset): performance 100, accessibility 100, best practices 100,
  SEO 100, first contentful paint 0.7 s, total blocking time 0 ms, 466 KiB over the
  wire. The run also found and fixed two faults: the login screen had no `<main>`
  landmark, and `public/robots.txt` was missing.
- **`docs/i18n-backlog.json` shrank from 4 449 letters in 41 files to 14 letters in
  one file** — Polish words the prompt optimiser matches inside an operator's own
  prompt, which are analysis data and not product text.
- **Delivered green on `ca5d57d`.** CI run 49153557688: 11 of 11 jobs success,
  `Console widths` and `Real Chromium` included, and the width job logged
  `Width proof passed: no overflow, no new Polish in English.` with 304
  screenshots. Lighthouse run 49153557610: success with the budget unchanged,
  home page 97/100/100/100 and 404 page 99/100/100/100 on
  https://mcp-aio.freebuff.site/ (FCP 1.0 s, LCP 1.0 s, TBT 0 ms, 499 KiB). The
  gate on the product tree: 304 cases, 0 overflow, 0 Polish words and 0 letters
  on 38 of 38 routes in English. The built console measured 100 on all four
  categories locally (FCP 0.7 s, TBT 0 ms, 466 KiB).
- **The browser jobs survive a broken apt source.** On 2026-12-13
  `packages.microsoft.com` answered 403 on the `Console widths` runner, and one
  unreachable source stops the apt run that `playwright install --with-deps`
  needs. Both browser jobs now drop that source and retry the install three
  times. The gate and the budget are untouched.

## 0.1.43 - 2026-12-13

### The console is measured in Chromium, at four widths and in two languages

- **`console/scripts/i18n-widths.mts` is the width proof.** It boots the built
  console on a free port with an `AGENT_ENV_HOME` outside the repository, signs in
  with the UI token and walks all 38 navigation sections at 375, 768, 1440 and
  2560 pixels in English and Polish. It records
  `document.documentElement.scrollWidth - window.innerWidth`, names the widest
  element that crosses the right edge, and writes a screenshot per case.
- **Result: 304 cases, 0 overflow.** Table in `docs/proof-i18n/widths.md`,
  screenshots in `docs/proof-i18n/shots/`, both regenerated by the run.
- **The `Console widths` CI job measures it on an image with Chromium and its
  libraries**, on the same runner image and `~/.cache/ms-playwright` key as the
  browser job, and uploads the screenshots as `console-widths-shots`. The step
  fails on any overflow, on Polish that comes back to a route that read clean,
  and on a Polish total above `docs/proof-i18n/widths-budget.json`.
- **Polish without diacritics is counted by word, not by letter.** The run reports
  5840 Polish letters on 31 English routes; seven routes read clean. The Polish
  that is left is the batch 7 work list plus the filter labels of `DojoRunsView` and
  the blackboard line of `AgentCoordinationHubView`.
- **Fixes the measurement forced.** `overflow-wrap: anywhere` on the body (the old
  `break-word` did not lower a flex child's min-content width), `button {
  max-width: 100% }`, a wrapping action row in `WorkflowsRagView`, and the VT323
  font served from `public/fonts` instead of Google Fonts, so a page never paints
  zero-height text when the font request fails.
- **`?lang=` and `?view=` work on load**, which is what lets the browser run open a
  named section in a named language.

## 0.1.42 - 2026-12-13

### The four largest views speak English

- **`D3FactSkillGraph`, `DojoMultimodalAndDriftPanel`, `EphemeralMemorySweeperPanel`
  and `AgentProfiler` hold no Polish letters.** They read the catalog, with
  params, plural forms and `Intl` for dates and numbers, so an English request
  paints English text in the graph, the drift panel, the sweeper and the
  profiler.
- **Polish without diacritics went too.** `Skup 1-hop`, `Przypnij`, `kraw.`,
  `Analizuj dryf`, `Rekomendacja Re-Anchor`, `Wydzielenie nowego skilla` and the
  profiler priority labels now carry keys.
- **The seed layer answers an English request.** `/api/knowledge-vault` and
  `/api/workspace/memory-sweeper` resolve the language like
  `src/server/metrics.ts` (`?lang`, then `Accept-Language`, default Polish) and
  translate the seeded notes, including the previews cut to 180 characters.
- **Backlog: 4 449 Polish letters in 42 files** (was 5 155 in 46). Catalog:
  3 022 keys, 0 gaps, 0 dead keys.
- **Proof:** four new render cases with dumps at 1440 and 375, all
  0 polish letters / 0 polish lines / 0 polish words.

## 0.1.41 - 2026-12-13

### The demo workspace seed answers in the request language

- **`console/src/server/seed.ts` holds no Polish text.** Its prose moved to
  `console/agent-env-mcp-server/src/lib/seed-content.ts`, the seed layer, and
  `console/agent-env-mcp-server/src/lib/seed-lang.ts` carries the hand-written
  English for every seeded row: the two skills and their versions, the memory
  notes, the two tasks, the handover, the reflection report with its proposal,
  the eval suite and the graph edge notes.
- **The console API serves the seeds in the request language.** `/api/skills`,
  `/api/tasks`, `/api/memory`, `/api/reflections`, `/api/evals` and `/api/goals`
  resolve `?lang` and then `Accept-Language` the way the product report does, and
  an English request gets English while no language keeps Polish.
- **Small leftovers gone.** The workspace view's auto-snapshot and skill catalogue
  tabs take their words from the catalog.
- **Proof.** The render harness ran against a fresh demo home on port 3008 and
  every dump reads 0 polish letters, 0 polish lines and 0 polish words with an
  English body.
- **Guard.** 2 696 keys, 0 gaps, 0 dead keys, 0 Polish words in English. The
  backlog fell from 6 670 to 5 155 Polish letters across 46 files.

## 0.1.40 - 2026-12-13

### The server answers in the language of the request

- **`console/src/server/ai-engine.ts` holds no Polish text.** 269 letters of Polish moved:
  the runner errors, the persona and approval steps, the tool titles, the Dojo
  snapshot label, the eval evidence and the whole deterministic and Gemini
  reflection report are catalog keys now. `startRun` takes the request language and
  the run keeps it, so `?lang=en` gives English and no language gives Polish.
- **`console/src/server/i18n-server.ts` is the language resolver** the server side shared:
  `?lang` first, then `Accept-Language`, then Polish, reading the same two catalogs
  as the console.
- **Seeded demo text follows the same rule.** The compliance findings and the
  policy rules keep their Polish seeds, and `console/agent-env-mcp-server/src/lib/seed-lang.ts`
  gives an English request real English: "Excessive "Lethal Trifecta" permissions
  in the backend-core agent workstream" instead of "Nadmierne uprawnienia ...".
- **The approvals proof now reads zero.** All ten batch-5 dumps at 1440 and 375,
  and the MCP fleet export dialog, say 0 polish letters, 0 polish lines and 0
  polish words.
- **Stray Polish removed from two panels** the dialog and the catalogue render:
  the export dialog title, the RPC frame limit, the PDF summary and the resources
  and prompts tab.
- **Guard.** 2 694 keys, 0 gaps, 0 dead keys, 0 Polish words in English. The
  backlog fell from 6 670 to 5 347 Polish letters across 47 files.

## 0.1.39 - 2026-12-13

### English batch 5: approvals, value booster, catalogue bridge, workspace tasks

- **Approvals and policies in English.** `ApprovalsPoliciesView` reads 133 strings:
  the what-if simulator, the policy rule table, the approval queue, the
  auto-compliance auditor panel and every toast and error.
- **MCP value booster.** `McpValueBoosterPanel` reads 111 strings: the ten value
  pillars, the transaction and blast radius panels, the pipeline runner and the
  deadlock watchdog.
- **Catalogue and bridge.** `McpCatalogBridgeView` reads 151 strings: the tool
  catalogue, the external server form, the resource and prompt explorer, the
  quarantine banner and the SHA-256 pinning flow.
- **Workspace tasks.** `WorkspaceTasksView` reads 143 strings: goals and criteria,
  the task list, the handover log, checkpoints and the signed snapshot panel.
- **Render proof.** New dumps at 1440 and 375 for the four routes, plus the MCP
  fleet export dialog, in `docs/proof-i18n/`.
- **Guard.** Suite 83 sees 2 577 keys, 0 gaps, 0 dead keys, 0 Polish words in
  English. The backlog fell from 6 670 to 5 616 Polish letters across 48 files.
- **Still open.** The approvals screen shows seeded demo findings from the server
  stores (`console/agent-env-mcp-server/src/store/compliance-brainstorming.ts` and
  `policies.ts`), and that demo text is still Polish. The view is at zero, the seed
  data is not.

## 0.1.38 - 2026-12-13

### English batch 4: the four biggest remaining routes

- **Project orchestrator in English.** `ProjectOrchestratorView` reads 234 strings
  from the catalog: the mission presets, the workstream editor, the write-lock
  matrix, the handoff bus, the peer review gate and every toast and error.
- **Cost attribution and the knowledge vault.** `CostAttributionVaultView` (both of
  its screens) reads 173 strings: per-agent and per-project cost, the forecast
  with its budget alerts, the SHA-256 chain and the vault commit form.
- **Batch runner.** `BatchRunnerView` reads 148 strings: the DAG queue, the wave
  matrix, the governor limits, the error policy and every template.
- **MCP fleet overview.** `McpFleetOverviewView` reads 110 strings: live
  connections, heartbeat RTT, the per-tool analytics table and the alerts.
- **The parts those routes pull in.** `AutonomousSwarmAnalyticsDashboard`,
  `AutonomousSwarmPanel`, `D3BatchDag`, `DojoTaskPrioritizerPanel` and
  `McpFleetAuditExportModal` are migrated too, because the four routes render them
  and an English screen has to read as English end to end.
- **Render proof.** `docs/proof-i18n/` now holds text dumps at 1440 and 375 for the
  four routes plus the fleet export dialog. Every header reads 0 Polish letters,
  0 Polish lines and 0 Polish words.
- **Guard.** Suite 83 sees 2 064 keys, 0 gaps, 0 dead keys, 0 Polish words in
  English. The backlog fell from 8 340 to 6 670 Polish letters across 52 files.

## 0.1.37 - 2026-12-13

### English batch 3: the Dojo run arena, and a way to see the screen

- **Dojo runs in English.** `DojoRunsView` reads all 380 of its strings from the
  catalog: process controls, OOM and token thresholds, the A/B comparison, the
  recovery panels, the template library, every toast and error. The view has no
  Polish left.
- **The session export modal too.** The render check opened it and found it Polish
  end to end, so `SessionReportExportModal` is migrated as well: 40 strings, section
  headings, PDF and Markdown downloads and the copy buttons.
- **Server notes follow the console language.** `product/metrics.ts` takes a
  language and the console sends `Accept-Language`, so an English screen no longer
  shows a Polish metric note such as "No task with outcome: success." in Polish.
- **`scripts/i18n-render.mts`.** The preview host refused the automated browser and
  loopback is blocked here, so this script renders the real route components in a
  DOM with English selected, against the running console, and writes the text the
  user would read plus the modal to `docs/proof-i18n/`. It also counts Polish
  letters, Polish lines and Polish words; the letter count alone hides Polish
  written without diacritics.
- **Guard.** Suite 83 sees 1 283 keys, 0 gaps, 0 dead keys, 0 Polish words in
  English. The backlog fell from 9 097 to 8 340 Polish letters across 61 files.

## 0.1.36 - 2026-12-13

### English batch 2: the agent coordination hub

- **Coordination hub in English.** `AgentCoordinationHubView` now reads all 340 of
  its strings from the catalog: role packs, skill packs, the Blackboard, RFC
  voting, semantic locks, swarm help, the sync checkpoints and every toast and
  error. The file carries zero Polish letters and the backlog fell from 9 785 to
  9 097 Polish letters across 63 files.
- **Keyed English file.** `scripts/i18n-en.json` is now a map from key to English
  instead of a positional list, so a re-sorted extraction can never move a
  translation onto the wrong Polish string. `scripts/i18n-build.mts` reads that
  map and reports the first missing key. `scripts/i18n-file.mjs` prints the
  strings one file uses, which is how a view is translated now.
- **Guard.** Suite 83 sees 866 keys, 0 gaps, 0 dead keys and 0 Polish words in
  English. A default skill template in the hub was a hard-coded Polish textarea
  value; it is a base key now (`ureg.defaultInstructions`).

## 0.1.35 - 2026-12-13

### English batch 1: six views leave the backlog

- **Six views now read from the catalog**: Product metrics, Git, SQLite, Prompts and
  processes, Arena schedule and Cloudflare Pages. 263 strings became keys with
  English in `locales/en.ts`; each file carries zero Polish letters, and a live
  walk of the six routes with English selected shows English labels, badges,
  headers and empty states. Two notes on the Product metrics cards still arrive
  in Polish from the MCP server payload; they are server-side text and are the
  next step.
- **Tooling.** `scripts/i18n-extract.mts` reads the TypeScript AST and rewrites a
  Polish literal as `__t('key')` (JSX text, attributes, template literals with
  slots). It skips ids, comparisons, `switch` values, lookups, property names and
  type positions, and it carries earlier keys over. `scripts/i18n-build.mts`
  merges the hand-written base keys with the extraction and refuses a gap or a
  duplicate. Both are documented in `docs/i18n.md`.
- **Guard.** Suite 83 now sees 527 keys, 0 gaps, 0 dead keys, 0 Polish words in
  English. The backlog fell from 10 196 to 9 785 Polish letters across 64 files.

## 0.1.34 - 2026-12-13

### The console speaks Polish and English through one layer

- **One key layer.** `src/lib/i18n.ts` serves every word: `t('key', { slots })`,
  `plural('base', count)` through `Intl.PluralRules`, and `Intl` number, date,
  percent and relative-time helpers. `src/lib/locales/pl.ts` and
  `src/lib/locales/en.ts` carry the same 242 keys; the English object is typed
  `Record<keyof typeof pl, string>`, so a one-sided key is a compile error as
  well as a test failure.
- **The shell is bilingual.** Navigation and all 38 entries, the header, the
  sidebar footer, the boot and error screens, the login screen, Settings (theme
  and language), the resource toasts and the Agent State Sync panel now read
  their words from the catalog. `Settings → Language`, a sidebar row and a PL/EN
  pair on the login screen switch the language without a reload.
- **Saved before paint.** `console.lang` sits next to `theme.name`;
  `public/theme-boot.js` sets `<html lang>`, the tab title and the meta
  description before React mounts, so no frame shows the wrong language.
- **Suite 83 (i18n guard).** It fails on a key missing in either direction, a
  differing set of `{slots}`, a Polish letter inside an English value, a dead
  catalog entry, a component asking for an unknown key, and any file that takes
  on more Polish than `docs/i18n-backlog.json` records. `scripts/lang-audit.mts`
  now scans `console/src` too (`--source` needs no server).
- **Known gap.** The 38 route views are not migrated yet: with English selected
  the chrome is English and each view body still reads Polish.
  `docs/i18n-backlog.json` records 10 196 Polish letters across 70 files, which
  is the work list; suite 83 lets that total fall but never rise.

## 0.1.33 - 2026-12-13

### Every route fits 375, 414, 600 and 730 px

- **Measured, not assumed.** All 38 routes were opened on the live console at
  375, 414, 600 and 730 px. Each one now has `document.documentElement.scrollWidth`
  at or below the window width and zero inner horizontal scrollers (tables,
  code blocks, chart frames, action bars).
- **Heat map stays readable.** Below 560 px the D3 matrix becomes a one-column
  list per skill (11 px labels, colour swatch, value and call count); between
  560 and 1023 px it uses smaller cells (84 px) and a 112 px label gutter, so
  the type stays 11 px and the whole matrix fits without scrolling. At 1440 px
  the matrix keeps its 884 px viewBox and the existing 701 px card slot.
- **Root causes fixed.** Wide toolbars wrap (`flex-wrap`, `min-w-0`, no
  `shrink-0`), long words break on narrow screens, tables drop their fixed
  minimums and cell padding, selects and inputs cannot exceed the column, and
  the workflow flowchart and brainstorming canvas scale to their card instead
  of scrolling. No `overflow-x-hidden` mask was added.
- **Suite 80 guard.** It now asserts the matrix breakpoints, the narrow-screen
  media query and the word-break rule.
- **New proofs.** `heatmap-375-paper/graphite.png`, `heatmap-414-paper.png`,
  `heatmap-600-paper.png`, plus refreshed 730/1440 shots in `docs/proof-themes/`.

## 0.1.32 - 2026-12-13

### No sideways scroll on a narrow window

- **Heat map fits.** The D3 heat matrix now carries a `viewBox` and
  `h-auto max-w-full`, so it scales to its card instead of scrolling inside it.
  At 730 px it shows the whole matrix; at 1440 px the grid and text stay the
  same size as the card allows, with the same two-column layout.
- **Wide toolbars wrap.** The tab strip in Katalog i Mostek MCP, the action bars
  in Flota Serwerów MCP, Skille i Ewaluacje and Team Skill Matrix, and the
  Dojo mode switch now wrap instead of forcing the page wider than the window.
- **Checked on every route.** A live run at 730 px measured all 38 routes and
  found no document wider than the window. Screenshots at 730 px and 1440 px in
  paper and graphite are in `docs/proof-themes/heatmap-*.png`.
- **Suite 80 guard.** The layout suite now asserts the matrix `viewBox`, the
  scaling classes and the wrapping toolbar markers.
- **Clean docs folder.** One-off screenshot dumps (`docs/proof/`,
  `docs/proof-final*/`, `product-metrics-view.png`) are removed and ignored.

## 0.1.31 - 2026-12-13

### Theme colours are now a hard guard

- **Guard, not a one-time grep.** Suite 82 reads every `.ts` and `.tsx` line in
  `console/src` and fails with `file:line`, the rule and the line on any
  `dark:` variant, Tailwind palette shade (`bg-white`, `text-slate-500`,
  `border-zinc-400`), arbitrary colour class (`bg-[#111827]`) or hard-coded
  chart colour (hex, `rgb(...)`, `hsl(...)`). It is listed in
  `docs/suite-catalog.md` and documented in `docs/themes.md`.
- **Proves itself.** The suite feeds the guard three deliberately bad virtual
  files and prints each rejection before it scans the real tree, so a broken
  guard fails the build instead of passing silently.
- **Narrow exceptions.** `THEME_GUARD_EXCEPTIONS` holds a path, a line marker,
  a rule and a reason. One entry exists: the preview swatches in
  `src/lib/theme.ts`, which must show another theme's colours before selection.
- **Palette classes are gone.** All 11,915 `bg-*`/`text-*`/`border-*` palette
  utilities were replaced with semantic names (`bg-surface`, `bg-raised`,
  `text-ink`, `text-muted-ink`, `border-line`, `border-line-strong`,
  `bg-accent`, `text-ok`, `text-warn`, `text-danger`, ...). Server chart
  fallbacks and D3 strokes read `var(--chart-N)`/`var(--bg)`.

## 0.1.30 - 2026-12-13

### Eight themes, one token set

- **Themes.** Ustawienia has eight choices: `phosphor` (the default CRT look,
  unchanged), `paper` (light and minimal), `graphite` (dark grey, blue accent),
  `sand` (warm), `nord` (cold blue-grey), `contrast` (black and white with vivid
  signals), `solarized` (Solarized Light) and `pastel` (soft rose and violet).
  The picker is `Motyw` at the bottom of the sidebar; the choice is saved in
  `localStorage` and `public/theme-boot.js` applies it before the first paint, so
  no screen flashes. It covers every route, the login screen and the error
  screens.
- **No dark: variants.** `console/src` no longer contains one; the 8,254
  variant classes are gone, 1,217 literal background classes became
  `var(--bg)`/`var(--surface)`, and 155 chart colours read the theme tokens.
  Suite 81 fails when a `dark:` variant or a literal colour class comes back.
- **Contrast is a test.** Suite 81 reads the token blocks in `src/index.css`,
  checks all eleven tokens in each theme, and computes the WCAG ratio for text
  on background, muted text on surface, and accent, second accent, success,
  warning, error and code on background. The lowest measured values are 10.52
  (phosphor text), 6.14 (phosphor muted) and 5.73 (sand accent); the table in
  `docs/themes.md` has every theme. A deliberately dimmed fixture proves the
  checker fails, not only passes.
- **Charts.** Six series tokens (`--chart-1` … `--chart-6`) alias the theme
  colours. D3 reads them at draw time and the view re-mounts when the theme
  changes, so axes, labels and bars change with the theme; the heat map's
  interpolated ramp reads resolved colours, because d3 cannot parse `var()`.
- **Proof.** Every theme was switched live on the running console and
  photographed on Przegląd, Przestrzeń i Zadania and Mapa Ciepła D3 at 1440 px,
  with no horizontal scroll and zero axe violations on Przegląd;
  `pastel` was also checked at 375 px. Files: `console/docs/proof-themes/`.

## 0.1.29 - 2026-12-13

### Distribution: a tarball, an image and an action

- **The npm archive is release-shaped.** `tsc` now emits `.d.ts` declarations,
  so `dist/` carries JavaScript, source maps and types. `npm pack` from
  `agent-env-mcp-server/` produces 263 files (534 kB packed, 2.2 MB unpacked)
  with `dist/`, README, CHANGELOG, LICENSE, `mcp.example.json` and `docs/`, and
  no `node_modules`, `proof/` screenshots, `.agent-env` state or `.env` file.
  `npm publish --dry-run` passes. A global install from that archive answers
  `--version` (agent-env 0.2.0), `--help`, and a real MCP `initialize` +
  `tools/list` handshake with 88 tools. The package is not on npm: the publish
  needs the owner's npm identity.
- **One production image.** The repository root has a multi-stage `Dockerfile`
  for the MCP server: build stage on `node:22-alpine`, runtime stage with
  production dependencies only, the unprivileged `node` user, `/data` as
  `AGENT_ENV_HOME` volume, dashboard on `0.0.0.0:4319`, and a healthcheck that
  calls   `GET /api/health`. `hadolint` reports nothing. This workspace has no Docker
  daemon, so the build, run, health call and MCP probe happened in CI on a real
  Docker runner: the image is 68,905,242 bytes (65.7 MiB), the health endpoint
  returned `{"status":"ok"}` and the MCP probe answered with 88 tools.
- **The image publishes itself.** `Distribution` workflow builds the image and,
  on `main` only and after the package job passes, pushes
  `ghcr.io/lukaszzatos/mcp-aio` tagged with the commit SHA and `latest` using
  `GITHUB_TOKEN` and `packages: write`. No new secret.
- **A composite action.** `.github/actions/agent-env/action.yml` installs the
  server (from a version or a local tarball), starts the dashboard with the
  passed token, waits for `/api/health`, exports `AGENT_ENV_HOME`,
  `AGENT_ENV_UI_TOKEN`, `AGENT_ENV_UI_HOST` and `AGENT_ENV_UI_PORT`, and runs an
  MCP handshake. It has `version`, `tarball`, `home`, `token`, `port` inputs and
  `version`, `url`, `home` outputs. The `Composite action` job uses it exactly
  as a user would.
- **Documents.** `docs/distribution.md` covers the package, image and action,
  what CI proves about each and the four items only the owner can do: the npm
  release, the MCP registry entry, ghcr visibility and the macOS/Windows
  runners. The package README leads with three install lines and one command.

## 0.1.28 - 2026-12-13

### A documentation contract for the whole repository

- **Every Markdown file is checked.** `verify:docs` now reads all 37 tracked
  `.md` files, not only the packaged server's README and `docs/`. A cited file
  path that does not exist fails with the file, the line and the path. Links and
  `#anchor` targets are resolved in every document. A count of tools, groups,
  suites or profiles must match one of the two registries this repository keeps
  (the packaged server and the console), and the current version must match
  `console/package.json`.
- **The changelog is a contract.** `console/CHANGELOG.md` must list every release
  from 0.1.0 up, newest first, with no duplicate and an ISO date on each
  section. The 0.1.0 section, missing until now, is added.
- **A suite catalogue.** `console/docs/suite-catalog.md` lists every suite from
  60 up, and a new `// <n>.` block in either test file fails the check until its
  row exists. The console catalogue table must name every registered tool group.
- **Short, explicit exceptions.** Five cited paths stay unchecked with a stated
  reason (two Wrangler sources, one AI SDK path, one example output path, and
  the two changelog files, which quote paths as they were at that release).
- **Secrets audit fixes.** The root `.gitignore` now ignores `.env` in every
  directory, and seven screenshots under `agent-env-mcp-server/proof/` no longer
  show the home path of the build machine: the strip with the path is covered in
  each file, and nothing else in the image changed.
- **Tests.** Suite 76c: a missing cited file, a wrong count, a suite without a
  catalogue row and a dead anchor each fail on a temporary file, and a healthy
  fixture passes.

## 0.1.27 - 2026-12-12

### Store records survive damage

- **Quarantine instead of a silent skip.** Every store that reads one file per
  record — memory notes, handovers, workspace snapshots — and the artifact index
  and the outcome ledger now keep a list of unreadable records: invalid JSON, a
  record that does not match the schema, or a version this release cannot read.
  The first read moves such a file to `<home>/.quarantine/<store>/` with a
  timestamped name. The original path is free again, so the next write starts on
  a clean file instead of overwriting data a human may still recover.
- **Tools say what is missing.** `memory_list`, `memory_search` and
  `env_overview` carry `corrupt: { count, keys, firstSeenAt, quarantineDir,
  recover, byStore }`. A count of 2 with one corrupt key means the third note
  exists and is unreadable; the reply says where the file is and how to restore
  it. `memory_get` on a moved key names the quarantine folder instead of
  "not found".
- **One startup report.** A single read of every per-record store runs when the
  server starts. Damaged records move to quarantine before any write, and the
  log gets one line: how many records, which keys, and the quarantine folder.
- **No format change for healthy files.** A readable record is read and written
  exactly as before. A legacy handover with only an id and a title still reads.
- **Tests.** Suite 76b: three notes, one cut in half, restart gives `count: 2`
  and `corrupt.count: 1` with the key, the file in quarantine, a readable write
  next to it, and `corrupt.count: 0` on a healthy home. The same rule is tested
  for a handover and for a damaged outcome line.

## 0.1.26 - 2026-12-12

### Agent Control Center: one place for every agent

- **Registry with history.** `agents.json` is one versioned store (adopt, migrate,
  refuse a newer release) and holds the agents, the command inbox and the
  swarms. `agent_create`, `agent_list`, `agent_get`, `agent_update`,
  `agent_disable` and `agent_enable` keep a stable `agt_` id and an append-only
  change history per agent: who changed what, before and after.
- **A token per agent.** `agent_create` mints the agent token in the same call
  through the existing `token_create` path: role, scopes, MCP profile, allowed
  groups and a pinned default session equal to the agent id, so traces and runs
  are attributable. The secret is shown once; only a SHA-256 hash is stored and
  the token list carries `agentId`, so Access & Secrets links back to the agent.
  Rotation and revocation are in the same place.
- **Live activity without a second counter.** `agent_activity` and `agent_stats`
  read the existing traces, runs, outcomes and cost ledger: calls, errors,
  tokens, cost, success rate, median latency, top five tools, a 14-day
  timeline, the last task and one state per agent (idle, working, waiting,
  blocked, error).
- **Command inbox.** `agent_command_send`, `agent_inbox`, `agent_command_ack`
  and `agent_command_result` move a command through queued, sent, ack, done or
  failed. The agent reads its inbox in its own MCP session and returns a result.
- **Swarms on one board.** `swarm_create`, `swarm_list`, `swarm_run` and
  `swarm_status` split one task by mode (parallel, sequential, lead decides) and
  show who did what. The board and the inbox write the same store.
- **Console view.** A new Agent Control Center view shows fleet tiles, bars for
  calls, cost and success per agent, a status ring, a timeline, the registry
  table, the agent detail with history, the command form and the swarm board.
  Layout checked at 375, 768, 1440 and 2560 px; every table scrolls in its own
  `overflow-x-auto` box and long values truncate with a `title`.
- **Safety.** New scopes `agents:read`, `agents:write` and `agents:command`.
  Disabling an agent, revoking or rotating its token and a privileged command
  are entries in the irreversible registry and pass the existing consent gate
  (REST answers 428 with the action id; MCP refuses with
  `IRREVERSIBLE_CONSENT_REQUIRED`). Secrets never enter a log or a store.
- **Tests.** Suites 77-80 cover the store and its migration, the MCP tools with
  the consent gate, the REST API and the view (layout, aria, English text,
  version and docs). `npm test` now prints 80 suites; every new block fails
  without the feature.

## 0.1.25 - 2026-12-12

### Every tool answer is English, and a sweep keeps it that way

- **The report prose speaks English.** The store reports an agent reads back
  (Dojo session audit, swarm analytics, cost attribution, coordination and the
  rest of `store/`) were Polish. All of that prose is now English: titles,
  table headers, labels, hints and the `Nie znaleziono ...` refusals that tools
  return as errors. The console UI keeps its Polish catalogue in `console/src`.
- **One text layer.** `agent-env-mcp-server/src/lib/messages.ts` now also holds
  `REPORT_TEXT`: the shared report labels and table headers, so one edit changes
  the wording in every report that repeats it. The per-store sentences stay next
  to the code that builds them, with the same English-only rule.
- **A sweep that cannot be relaxed.** Case 76i in
  `console/tests/self-improvement.test.ts` scans both server trees for Polish
  diacritics in any string that could reach a tool answer, and also for Polish
  function words, so a translation that only removed the diacritics still fails.
  Regex literals, comments and the two data regions opened by `// i18n-data:`
  (Polish stopwords and intent stems matched against input, never sent) are
  removed before the check; a control sample proves it still flags Polish.
- **Checked with a real MCP client.** On a live instance, `lang-check` seeded
  cost records, a trace, a memory note and a test run over MCP, then called
  `dojo_export_session_report`, `cost_attribution_report`,
  `autonomous_swarm_analytics_report`, `mcp_fleet_overview_report`,
  `agent_efficiency_audit_report` and `agent_executive_summary`: non-empty
  answers, no Polish diacritics, no Polish words.

## 0.1.24 - 2026-12-12

### One talk from the tools: English, honest empty states, limits in the schema

The evidence came from a real MCP client on `8d28324`. Each point below was
checked on current `main` and only what still failed was changed.

- **The catalogue speaks English.** 69 tool names, descriptions and field texts
  were Polish (`dojo_*`, `agent_*`, `mcp_universal_registry_*`, fleet reports,
  the synthesized `fs_*`/`db_*`/`git_*`/`sandbox_*` docstrings). They are now
  English, so no tool name, description or schema text carries a Polish
  diacritic. The console UI keeps its Polish texts in `console/src`; only what
  the agent reads changed.
- **One text layer for the agent.** New `agent-env-mcp-server/src/lib/messages.ts`
  holds validation titles and hints, the no-active-project pair, and the empty
  state `next` steps. Helpers read it, so a later language switch has one place
  to translate.
- **An empty state is not an error.** `test_rerun_failed` refused with
  "No test run has been recorded yet"; it now answers `ok: true` with an empty
  list and one next step, like `goal_resume_brief`, `test_failures` and
  `orchestrator_claim_paths`. The missing-argument refusals
  (`reflection_verify`, `reflection_evidence`, `skill_candidate_accept`,
  `mcp_bridge_toggle`, `orchestrator_autonomous_swarm`) now say which field is
  required and what to pass: `Invalid arguments for tool "x": ...` plus
  `Fix these fields: ... Required and missing: ...`.
- **No empty id in a message.** `orchestrator_publish_contract` and
  `orchestrator_handoff` passed `args.projectId ?? ''` into the store and got
  back `project ""`. The store now resolves the active project, and with no
  project it answers `NO_ACTIVE_PROJECT` with a hint. A given but unknown id
  answers `PROJECT_NOT_FOUND` with the ids hint. `orchestrator_autonomous_swarm`
  makes `projectId` optional with the same rule. A test creates a project and
  proves the fallback writes into it.
- **Every limit is in the schema.** Zod already emitted `minLength`,
  `minItems`, `minimum`; the field text never said so (`artifactId` >= 6,
  `targetInstructions` >= 10, `yamlTemplate` >= 20, `sequence` >= 2, `prompt` >= 6).
  The schema the client receives is now built through the same zod object with
  each limit appended as a sentence ("Minimum length: 6."). The sweep in suite
  76h reads all 338 tools and finds zero gaps.
- **A partial result has one shape.** `reflection_grounded_save` answered
  `ok: false` together with `stored: true` for a rejected lesson. It now answers
  `{ ok: true, accepted: false, stored: true, status: "rejected", reasons: [...] }`
  and the tool description says so. `stored: false` (a write error) stays an
  error.
- **Metrics and product text in English.** `product_metrics` labels
  ("TTFS - time to first success"), its SLO sentences and the missing-signal
  notes are English.
- **Suita 76h.** 13 tool probes plus a 338-tool schema sweep. Red before the fix
  ("test_rerun_failed must not fail on an unused home", "every constraint must be
  in the schema"), green after.

### Otwarte

- Store prose still has Polish strings: ~1000 distinct messages in 58 files
  (`store/agent-coordination-hub.ts`, `store/dojo-*`, `store/cost-attribution-vault.ts`,
  and the other report builders), 5428 diacritics in total. They reach tool
  responses for flows that need real data (Dojo reports, swarm reports). The
  catalogue, the validation layer and the reported tools are clean; the store
  reports need a separate pass with the same message layer.

## 0.1.23 - 2026-12-12

### Świeży home nie ma historii bootstrapu

Ostatni punkt z poprzedniej rundy: `src/server/seed.ts` pisał przy pierwszym
starcie skille, notatki, zadania, ślady, przekazanie, refleksję, zestaw
ewaluacyjny i krawędzie grafu. Overview pokazywał je jako historię pracy
(`ses_bootstrap_01`, `workspace-audit-protocol`, 2 skille), nawet bez
`AGENT_ENV_DEMO`.

- **Bootstrap działa tylko z `AGENT_ENV_DEMO=1`.** `seedInitialWorkspaceIfEmpty`
  zaczyna się od `if (!demoMode()) return`. Świeży `AGENT_ENV_HOME` zostaje
  pusty i Overview pokazuje własne puste stany: brak refleksji („Wybierz
  zakończoną sesję…"), brak procesów Poligonu, liczniki skilli i zadań na zero,
  a zakładki Skill i Ewaluacje, Zadania oraz Refleksja i Ślady mają swoje
  komunikaty z krokiem dalej.
- **Demo jest oznaczone na ekranie.** Każdy wiersz bootstrapu ma marker `_seed_`
  (sesja `ses_bootstrap_seed_01`, autor `bootstrap_seed_01`). `GET /api/overview`
  liczy `hasSeedRows(overviewBody)` i zwraca `demo: true`; Overview rysuje wtedy
  baner „Dane demo — nie Twoja historia pracy" z `data-testid="overview-demo-badge"`.
  Bez markera baner się nie pojawia.
- **Nic nie zniknęło z realnej funkcjonalności.** Skille, refleksje, zadania
  i ewale nadal powstają z prawdziwych akcji (`skill_save`, analiza sesji,
  `task_add`, zapis zestawu). Bootstrap nie jest potrzebny, żeby produkt
  działał: puste ekrany podają następny krok.
- **Suita 76g.** Tworzy dwa świeże home. Bez flagi wymaga zera skilli, notatek,
  zadań, refleksji, ewali, przekazań, śladów i krawędzi grafu. Z flagą
  `AGENT_ENV_DEMO=1` wymaga próbek, markera `_seed_` i `hasSeedRows(...) === true`
  dla payloadu w kształcie Overview, oraz pilnuje bramki i banera w źródłach.
  Test jest czerwony bez poprawki („a fresh home has no bootstrap skills")
  i zielony po niej.
- **Dowód na żywo.** Konsola na świeżym `AGENT_ENV_HOME`, zrzuty Overview,
  Skill i Ewaluacji, Zadań, Refleksji oraz Overview w trybie demo
  w `console/docs/proof-console/` (375/768/1440/2560 px).

## 0.1.22 - 2026-12-12

### Konsola pokazuje nowy kontrakt odpowiedzi

Klient MCP zgłosił cztery blokery; 0.1.21 naprawiło serwer. Ta wersja domyka
dowód w konsoli i usuwa to, co ekran nadal pokazywał ze starych danych.

- **Błąd ma kartę, nie surowy JSON.** Nowy `src/lib/tool-result.ts`
  (`parseToolError`) czyta `{ ok: false, code, message, hint }`. Panel
  „Uruchom narzędzie" w `McpCatalogBridgeView` pokazuje badge z `code`,
  zdanie `message` i `hint` jako „Co dalej", a surowy JSON jest schowany
  w `<details>`. Nie ma już `Input validation error: …` ani `Error: …`
  jako jedynej odpowiedzi.
- **Pusty stan synchronizacji ma krok dalej.** Panel `AgentStateSyncBar`
  rysował pustą przestrzeń, gdy `recentEvents` było puste. Teraz pokazuje
  „Brak zdarzeń synchronizacji" z wyjaśnieniem i krokiem `memory_set`.
- **Tabela sesji nie poszerza strony na 375 px.** Tabela „Hot-Synced Sessions"
  miała 497 px szerokości i rozpychała całą stronę o 21 px. Teraz przewija się
  we własnym boksie (`overflow-x-auto`, `min-w-[520px]`); `scrollWidth` równa
  się `clientWidth` na 375, 768, 1440 i 2560 px. Suita 76f pilnuje obu linii.
- **Trasy konsoli nie wysyłają wierszy demo.** `/api/memory-fusion/graph`,
  `/api/inference/latency-monitor` i `/api/training/sessions` siały próbki
  (`mfuse_seed_01`, `lat_seed_*`, `run_seed_*`) na świeżym home i pokazywały je
  jako historię. Teraz seeding działa tylko z `AGENT_ENV_DEMO=1`, a odpowiedź
  z próbkami ma `demo: true`. Świeży home: graf fuzji bez zdarzeń, wykres
  latencji bez serii, punkty kontrolne treningu bez sesji.
- **Suita 76e i 76f.** 76e sprawdza trzy trasy (bez flagi zero wierszy demo,
  z flagą `demo: true`), 76f czyta prawdziwe odpowiedzi `secret_set` i błędnej
  walidacji przez `parseToolError` i pilnuje, żeby panel oraz pasek
  synchronizacji renderowały te pola, a nie surowy blob. Starsze bloki
  (11l-6, fuzja pamięci) tworzą teraz własne wiersze zamiast czytać seed.
- **Dowód na żywo.** Konsola na świeżym `AGENT_ENV_HOME` (port 4400), zrzuty
  375/768/1440/2560 px w `console/docs/proof-console/`.

## 0.1.21 - 2026-12-12

### Cztery blokery z oceny klienta MCP (commit 8d28324)

- **Pamięć działa od razu.** `memory_set` jest zwykłym zapisem notatki: w
  rejestrze akcji nieodwracalnych ma wagę `low` i nie wymaga zgody, bo
  `memory_delete` (które zgodę ma) odwraca zapis. Na świeżym home
  `memory_set` → `memory_search` zwraca notatkę bez operatora. Akcje naprawdę
  nieodwracalne (`secret_set`, `git_push`, `publish`, `deploy_run`, …) nadal
  odmawiają kodem `IRREVERSIBLE_CONSENT_REQUIRED`, a `hint` podaje komendę
  zgody ze **ścieżką bezwzględną** do CLI bieżącego wariantu — w konsoli było
  `agent-env-mcp-server/src/index.ts`, co nie działa z innego katalogu.
- **Koniec danych demo udających historię.** Nowy `src/lib/demo.ts` czyta
  `AGENT_ENV_DEMO`; `okJson()` usuwa wiersze `*_seed_*` z każdej odpowiedzi,
  gdy flaga jest wyłączona, a gdy jest włączona — dodaje `demo: true`. Hub
  koordynacji ma `demo: false` domyślnie: `agent_state_sync_status` na świeżym
  home zwraca `stateSyncRevision: 0` i pustą listę `recentEvents`, także przez
  `/api/state-sync/status`. 44 wiersze `_seed_` w 10 store'ach są odtąd
  wyłącznie danymi demo.
- **Ceny modeli na bieżąco.** `routing/prices.json` zna modele używane dziś:
  `claude-sonnet-5-5` (3/15), `claude-haiku-5-5` (1/5), `claude-opus-5`,
  `gpt-5.2`, `gpt-5-mini`, `gemini-3-pro`, `gemini-3-flash`, `deepseek-v4`,
  `qwen3-max`, `llama-4-405b`, `mistral-large-3`. Paragon liczy `costUsd`, a
  model bez ceny dostaje `unknown_model` z `hint`, który mówi wprost:
  dopisz cenę przez `model_price_save`.
- **Jeden format błędu i pustego stanu.** `fail()` zwraca
  `{ ok: false, code, message, hint }`; kod bierze z prefiksu `CODE:` w
  komunikacie, inaczej `TOOL_ERROR`, a istniejące kody
  (`IRREVERSIBLE_CONSENT_REQUIRED`, `APPROVAL_REQUIRED`, `budget_exceeded`,
  `unknown_model`, `PRODUCT_METRICS_UNAVAILABLE`) zostają bez zmian. Walidacja
  argumentów nie kończy się już surowym `Input validation error: …` z SDK:
  `runtime.ts` sprawdza schemat sam i zwraca `INVALID_ARGUMENTS` z nazwą pola i
  `hint` „Popraw pola: …”. `goal_resume_brief`, `test_failures`, `trace_mine` i
  `orchestrator_claim_paths` na pustym home zwracają `ok: true`, pustą listę i
  jedno pole `next`.
- **Suita 76.** Cztery bloki, każdy pada bez swojej poprawki: 76a pamięć i
  nadal zamknięta akcja nieodwracalna (sprawdza, że plik CLI z `hint` istnieje),
  76b brak `_seed_`/`demo` bez flagi i `demo: true` z flagą, 76c paragon dla
  `claude-sonnet-5-5` i `claude-haiku-5-5`, 76d trzy kształty odmowy, pustego
  stanu i błędu walidacji. Suita 47 rejestruje teraz własne subskrypcje
  synchronizacji zamiast czytać wiersze demo.

## 0.1.20 - 2026-12-12

### Baner synchronizacji kart nie zasłania metryk

- **Baner wraca do układu strony.** Toast `AgentStateSyncBar` („BroadcastChannel
  State Sync”) był `fixed bottom-4 left-4` i przy przewijaniu przykrywał kartę
  metryk. Teraz renderuje się przez portal do slotu pod nagłówkiem, który należy
  do `App`; przesuwa treść w dół zamiast ją zasłaniać, w motywie fosforowym.
  Przycisk „Szczegóły →” nadal otwiera panel synchronizacji.
- **Suita 75e.** Kontrola pilnuje, żeby w `AgentStateSyncBar` nie było elementu
  `fixed`/`sticky` z przesunięciem narożnym (`bottom-`, `top-`, `left-`,
  `right-`) oraz żeby baner trafiał do slotu `App`. Modal panelu (`fixed
  inset-0`) jest dozwolony, bo zamyka się i nie udaje banera. Bez poprawki 75e
  pada.
- **Dowód.** Osiem kombinacji (375, 768, 1440, 2560 px × 7 i 30 dni) na żywej
  instancji ze świeżego klonu, z banerem faktycznie na ekranie: 13 celów × 3
  pozycje przewijania × 16 punktów — zero trafień w inny element,
  `scrollWidth` = `clientWidth`.

## 0.1.19 - 2026-12-12

### Panel powiadomień nie zasłania metryk

- **Panel wraca do układu strony.** „Resource Notification Service” był
  przyklejony do prawego dolnego rogu (`fixed`, `z-50`), więc przy przewijaniu
  przykrywał pierwszą kartę metryk na 375 px, a trzecią na 1440 px. Teraz stoi
  w normalnym układzie pod treścią widoku, wyrównany do prawej od progu `sm`;
  nie zasłania karty, tabeli ani alertu przy żadnej pozycji przewijania.
- **Suita 75d.** Kontrola pilnuje, żeby panel nie wrócił do `fixed`/`sticky`.
  Bez poprawki pada z komunikatem o pierwszej pływającej linii.
- **Dowód.** Osiem kombinacji (375, 768, 1440, 2560 px × 7 i 30 dni) na żywej
  instancji ze świeżego klonu: 13 celów (5 kart, 6 tabel, alerty, tabela
  źródeł) × 3 pozycje przewijania × 16 punktów w każdym celu — zero trafień
  w inny element niż cel, `scrollWidth` = `clientWidth`.

## 0.1.18 - 2026-12-12

### Widok metryk produktu na każdej szerokości

- **Nagłówek nie rozpycha strony.** Skrót kontekstowy w nagłówku („AUDYT 10
  FILARÓW EFEKTYWNOŚCI”) ma etykietę 262 px i nie pozwalał się zwinąć, więc przy
  375 px strona była szersza o 24 px, a przy 768 px ucinał tytuł sekcji. Skrót
  pojawia się teraz od progu `lg`; poniżej niego tę samą akcję otwiera
  nawigacja.
- **Suita 75.** Trzy kontrole pilnują tego, co sprawdzono w przeglądarce: skrót
  w nagłówku jest ukryty poniżej `lg` (i nie wraca na `sm`), karty metryk mają
  kroki jedna–dwie–trzy kolumny bez stałej szerokości, a każda tabela siedzi
  w `overflow-x-auto`. Bez poprawki 75a pada.
- **Dowód.** Widok „Metryki produktu” sprawdzony na żywej instancji ze świeżego
  klonu na 375, 768, 1440 i 2560 px w oknach 7 i 30 dni: brak poziomego
  przewijania (`scrollWidth` = `clientWidth`), pięć kart, dwa alerty, sześć
  tabel, przełącznik okna z `aria-pressed`, zero nachodzących kart.

## 0.1.17 - 2026-12-12

### Metryki produktu z jednym źródłem (plan D6)

- **Jeden moduł, dwa wejścia.** `agent-env-mcp-server/src/product/metrics.ts`
  liczy pięć metryk z plików, które już są: śladu, ledgera C1, paragonów C6,
  Bramki Zgód i store'ów uczenia (C2, C3). Wołają go narzędzie `product_metrics`
  (grupa `product`, w `ops` i `full`) i trasa `GET /api/product/metrics`, więc
  widok i narzędzie nie mogą pokazać różnych liczb. Każde okno liczy się z tych
  samych rekordów, a ucięte wiersze są liczone, nie ukrywane.
- **Metryki.** `ttfs` (pierwszy zapis w home → pierwszy `outcome: success`,
  niezależny od okna), `autonomy` (sukcesy bez żądania zgody w sesji;
  `unlinked` bez `sessionId` osobno), `costPerTask` (mediana kosztu zadania
  z sukcesem, oszczędność wobec ceny bazowej paragonu), `approvalTime` (mediana
  od żądania do decyzji), `learningQuality` (promocje z dowodem; odsetek
  odrzuconych refleksji w `sources`). Stan `no_data` i `no_slo` znaczą „brak
  danych” i „pomiar bez progu”, nigdy sukces.
- **SLO i alerty.** Progi w `PRODUCT_SLO` (15/5 min dla TTFS, 0,5/0,8
  autonomii, 5 min zatwierdzenia, 100% promocji z dowodem; koszt bez progu).
  `warning` przy przekroczeniu celu, `critical` przy przekroczeniu o połowę
  odległości; kody `SLO_<METRYKA>_<WARNING|CRITICAL>`.
- **Widok.** `ProductMetricsView` w konsoli w motywie fosforowym: przełącznik
  7/30 dni, lista alertów, pięć kart z celem, próbami i źródłami oraz tabela
  „Skąd liczby pochodzą” z uciętymi wierszami. Od jednej do trzech kolumn, tabele
  przewijane w poziomie.
- **Odmowa.** Nieudany odczyt to `PRODUCT_METRICS_UNAVAILABLE` z wpisem
  `source: "product"`, `kind: "product_metrics_refused"`, `workPerformed: false`.
- **Dokumentacja pod kontrolą.** Tabela progów w runbooku (sekcja 19) jest
  porównywana przez `verify:docs` z `PRODUCT_SLO`, więc próg nie rozjedzie się
  z dokumentem. Metryki bez danych (`escapeRate`, `retention`, `rollbackRate`)
  są wymienione w `deferred`, nie zastąpione liczbą.
- **Suita 74.** Pusty home → `no_data` bez alertów; prawdziwe rekordy zmieniają
  wszystkie metryki i podnoszą `SLO_TTFS_CRITICAL` i `SLO_AUTONOMY_CRITICAL`;
  okno 7 vs 30 dni odpowiada inaczej; moduł i narzędzie zwracają te same liczby;
  żywa konsola po restarcie z uciętymi wierszami dzienników pokazuje te same
  wartości i liczy `skippedLines`.

## 0.1.16 - 2026-12-12

### Podpisany pakiet audytu (plan D5)

- **`audit_bundle`** zbiera ślad sesji, ledger wyników, zgody D3 i paragony
  kosztów C6 do jednego pliku JSON razem ze skrótami SHA-256 plików stanu
  (ślady, ledger, zgody, paragony, budżety, polityki, graf, `.schema.json`).
  Podpisuje go ten sam klucz Ed25519, co snapshoty, plik trafia do
  `$AGENT_ENV_HOME/audit/bundles/<id>.json`, a ścieżki w środku są względne
  wobec home. Zakres: `since`, `until`, `limit` (maksimum 5000 na sekcję).
- **`audit_verify`** sprawdza pakiet offline — bez store'u, home i klucza:
  liczy SHA-256 każdego rekordu, `eventRoot`, `contentDigest`, weryfikuje podpis
  kluczem z pakietu i porównuje bajty pliku z formą kanoniczną.
- **Kody.** `AUDIT_CONTENT_CHANGED` (z sekcją, indeksem i id zmienionego
  rekordu), `AUDIT_SIGNATURE_INVALID`, `AUDIT_BYTES_CHANGED`,
  `AUDIT_BUNDLE_UNREADABLE`, `AUDIT_BUNDLE_FORMAT_UNSUPPORTED`,
  `AUDIT_BUNDLE_NOT_FOUND`, `AUDIT_BUNDLE_TOO_LARGE`. Zmiana jednego bajtu psuje
  weryfikację, a pakiet ponad 5 MB jest odrzucany, nie obcinany.
- **Ledger C1.** `source: "audit"`, `kind: "audit_bundle"` z
  `workPerformed: true`, `kind: "audit_verify"` z `workPerformed: false` i
  `kind: "audit_refused"` z kodem, więc odmowa nie wygląda jak nieudana
  weryfikacja.
- **Narzędzia.** Grupa `audit` (`audit_bundle`, `audit_verify`) w profilu `ops`
  i w `full`: 337 narzędzi w 44 grupach.
- **Suita 73.** 107 zdarzeń weryfikuje się offline; zmiana bajtu, podpisu,
  formatowania, wersji formatu i plik nie-JSON mają swoje kody; ledger
  rozdziela odmowę od porażki; 1 000 zdarzeń mieści się w limicie rozmiaru;
  żywa konsola na własnym porcie i home po restarcie nadal weryfikuje pakiet
  sprzed restartu i liczy ucięte wiersze dzienników.
- **Runbook, sekcja 18.** Co jest w pakiecie, co podpis obejmuje, tabela kodów,
  użycie i miejsce w ledgerze.

## 0.1.15 - 2026-12-12

### Dowód, że backend kontenerowy naprawdę izoluje

- **`npm run verify:sandbox-container`** (`scripts/verify-sandbox-container.ts`)
  idzie przez produkt (serwer MCP i `sandbox_exec`) i sprawdza na prawdziwym
  demonie Docker: `HOME=/work`, `cwd` w montażu, użytkownik 65534, hostname
  kontenera inny niż hosta, brak katalogów użytkowników hosta, `/root`
  nieczytelny, plik znacznikowy hosta niewidoczny, główny system plików tylko do
  czytania, `CapEff` 0 i `NoNewPrivs` 1, brak montowania, limity pamięci i PID
  widoczne w cgroupach i zatrzymujące zadanie, sekret w jednym biegu bez wycieku
  do odpowiedzi, ledgera i plików tymczasowych, sieć zamknięta bez połączenia
  oraz allowlista, która przepuszcza nazwany host i odmawia innym.
- **Dwie poprawki, które wyszły dopiero na prawdziwym silniku.** Kontener dostaje
  tożsamość wywołującego (a serwer jako root zrzeka się do `65534:65534` i otwiera
  montaż dla tego użytkownika), bo montaż tylko do czytania dla `nobody` nie
  pozwalał zadaniu nic zapisać. W kontenerze nie ma też `ulimit -v`: liczy
  zarezerwowany adres wirtualny, więc Node odmawiał startu mimo 512 MB cgroup;
  pamięć ogranicza `--memory`, a `ulimit -t` i limit wyjścia zostają. Trzecia:
  katalog roboczy kontenera to teraz katalog w montażu (`/work`), a nie ścieżka
  hosta sklejona z `/work`, więc zadanie zapisuje pliki tam, gdzie je widzi
  operator. Proxy egressu nie przekazuje już nagłówka `Proxy-Authorization`
  do celu.
- **Kody wyjścia.** 0 = wszystkie kontrole przeszły, 1 = kontrola nie przeszła,
  2 = brak demona albo obrazu (nic nie uruchomiono).
- **CI.** Krok `Sandbox container backend against the daemon` w jobie
  **Real Docker**: obraz `node:22-alpine` jest pobierany, a wynik 2 jest tam
  błędem, więc job nie może przejść, nie uruchamiając niczego.
- **Runbook.** Sekcja 17 mówi, jak uruchomić sprawdzenie, co robi każda
  kontrola i dlaczego ten VM bez `subuid` nie udźwignie obrazu (odmowa
  `SANDBOX_BACKEND_UNAVAILABLE`).

## 0.1.14 - 2026-12-12

### Twardszy sandbox (plan D4)

- **Dwa backendy `sandbox_exec`.** `directory` (domyślny) uruchamia proces
  potomny z oczyszczonym env i `ulimit`; `container` uruchamia `docker run --rm`
  z `--network none` (gdy egress zamknięty), `--memory`, `--memory-swap`,
  `--cpus 1`, `--pids-limit 256`, `--cap-drop ALL`,
  `--security-opt no-new-privileges`, `--read-only`, `--tmpfs /tmp`,
  użytkownikiem `65534:65534` i jednym montażem: katalog sandboxa na `/work`
  (`HOME=/work`, więc `$HOME` poza wolumenem nie istnieje). Wybór:
  `AGENT_ENV_SANDBOX_BACKEND`, obraz: `AGENT_ENV_SANDBOX_IMAGE`
  (domyślnie `node:22-alpine`).
- **Brak backendu nie udaje sukcesu.** Gdy demon Docker nie odpowiada albo
  obrazu nie ma, `sandbox_exec` zwraca `SANDBOX_BACKEND_UNAVAILABLE`
  z `isError: true` i wpisem `sandbox_refused` z `workPerformed: false`.
- **Allowlista egressu, domyślnie zamknięta.** `AGENT_ENV_SANDBOX_EGRESS`
  z jawnymi wpisami (`host`, `*.domena`) włącza proxy HTTP/HTTPS, które
  przepuszcza tylko te hosty, resztę odrzuca z 403 i zapisuje w `deniedHosts`;
  bieg z odmową kończy się `SANDBOX_EGRESS_DENIED`. Puste env = brak sieci
  (proxy donikąd, a w kontenerze `--network none`).
- **Limity egzekwowane.** Czas (`timeoutMs`), pamięć (`ulimit -v`
  w katalogu, `--memory` w kontenerze), CPU (`ulimit -t`) i rozmiar wyjścia
  (`maxOutputBytes`) zatrzymują zadanie i wracają z kodem
  (`SANDBOX_TIMEOUT`, `SANDBOX_MEMORY_LIMIT`, `SANDBOX_CPU_LIMIT`,
  `SANDBOX_OUTPUT_LIMIT`) oraz `limitHit`. Przekroczenie wyjścia zabija proces
  od razu, zamiast czekać na timeout. Domyślne i maksymalne wartości podaje
  `AGENT_ENV_SANDBOX_MAX_MEMORY_MB` (512), `AGENT_ENV_SANDBOX_MAX_CPU_SECONDS`
  (30) i `AGENT_ENV_SANDBOX_MAX_OUTPUT_BYTES` (24 000).
- **Sekrety per zadanie.** `secrets: ["NAZWA"]` czyta `SecretStore` na jeden
  bieg i wstrzykuje wartości tylko do env tego biegu (kontener: plik env 0600
  w katalogu tymczasowym, usuwany po biegu, nie argv). Odpowiedź podaje nazwy
  i liczbę, wartości są redagowane w stdout/stderr i nie trafiają do ledgera.
  Brak nazwy to `SANDBOX_SECRET_MISSING` przed uruchomieniem.
- **Ledger C1.** Każdy bieg to `source: "sandbox"`, `kind: "sandbox_run"`
  z `workPerformed: true` i `errorCode`/`limitHit`; każda odmowa to
  `kind: "sandbox_refused"` z `workPerformed: false`, więc „odmowa” nie wygląda
  jak „błąd wykonania”.
- **`sandbox_policy`.** Nowe narzędzie read-only pokazuje backend, obraz,
  dostępność Dockera, egress z listą hostów i limity oraz to, że sekrety są
  tylko nazwami. `sandbox_exec` zostaje akcją D3 (zgoda i `dryRun`).
- Suita 72 (6 bloków): polityka, każdy limit z kodem i wpisem C1, sekret tylko
  w jednym biegu i brak sekretu bez uruchomienia, egress dozwolony/odrzucony/
  zamknięty, kontener (jeden montaż, `--network none`, limity, sekret w env-file
  zredagowany w odpowiedzi, brak demona = odmowa), strażnik D3 przed sandboxem.

## 0.1.13 - 2026-12-12

### Rejestr akcji nieodwracalnych (plan D3)

- **Jedna lista zamiast warunku w każdym narzędziu.**
  `agent-env-mcp-server/src/irreversible/registry.ts` ma 12 akcji: `publish`
  i `secret_write` (waga `critical`, cztery oczy), `git_push`, `deploy_run`,
  `home_delete`, `sandbox_exec`, `connector_write`, `db_execute` i `trace_wipe`
  (`high`), `memory_write` i `notify_send` (`medium`) oraz `secret_read`
  (`low`, bez zgody). Każda akcja ma opis, wagę, czas życia zgody i to, czy
  wolno jej użyć `dry_run`. Dodanie wiersza do listy wystarcza, żeby chronić
  nową akcję.
- **Jeden strażnik.** `src/irreversible/guard.ts` jest wołany w
  `installPolicyGuardAndFilter` przed handlerem każdego narzędzia, więc nie da
  się go ominąć per narzędzie. Komenda `git push` albo `npm publish` ukryta
  w `sandbox_exec`/`sandbox_run` jest klasyfikowana po tekście komendy, a przy
  kilku akcjach naraz wygrywa najcięższa.
- **Zgoda z czasem życia.** Zgody leżą w
  `$AGENT_ENV_HOME/consents/consents.jsonl` (`AGENT_ENV_CONSENTS_FILE`),
  append-only: akcja, kto wydał, `expiresAt`, opcjonalny `paramsHash`
  (zgoda związana z jednym wywołaniem). Zgoda wygasa, daje się odwołać nowym
  wierszem tego samego id, nie działa na inną akcję ani na inne parametry;
  przy czterech oczach liczą się dwaj różni operatorzy. Ucięty wiersz trafia do
  `skippedLines`.
- **Odmowa jest wpisem w dzienniku C1.** Każda odmowa to
  `source: "irreversible"`, `kind: "irreversible_refused"`, `outcome: "failed"`,
  `evidence.workPerformed: false` z id akcji, powodem i skrótem parametrów —
  „nie mam zgody” nie wygląda jak „nie udało się”.
- **`dryRun` na `sandbox_exec`.** Podgląd zwraca akcję, skrót parametrów i stan
  zgody, nic nie wykonuje, i też jest wpisem C1 (`kind: "irreversible_dry_run"`).
- **Profil bez prawa zapisu.** Profile `research` i `minimal` mają dostęp
  `read` i nie uruchomią akcji nieodwracalnej nawet ze zgodą; `ops`, `full`,
  `coding`, `orchestrator` i `gateway` mają `write`. `AGENT_ENV_ACCESS=read`
  zwęża każdy profil, `AGENT_ENV_IRREVERSIBLE_GUARD=0` wyłącza strażnika
  (domyślnie włączony).
- **CLI operatora.** `--consent list [--action <id>] [--all]`,
  `--consent grant --action <id> [--ttl 30m] [--by <nazwa>] [--note <tekst>]
  [--params <hash>]`, `--consent revoke --id <cns_...>`; `--consent list`
  pokazuje rejestr razem z żywymi zgodami.
- Suita 71 (4 bloki): rejestr i klasyfikacja wywołań, czas życia, odwołanie,
  inna akcja i inne parametry, cztery oczy, restart i ucięty wiersz, profil
  `read`, nowy wiersz rejestru, który od razu chroni nową akcję, oraz żywa
  instancja: `git push` bez zgody odrzucony i brak gałęzi na zdalnym
  repozytorium, podgląd `dryRun`, zgoda na inną akcję bez skutku, zgoda i realne
  wypchnięcie, restart z zachowaną zgodą, odwołanie i odmowa.

## 0.1.12 - 2026-12-12

### Wersje store'ów i migracje (plan D2)

- **Każdy store ma wersję schematu.** Dokument JSON w `$AGENT_ENV_HOME` nosi
  `schemaVersion` (albo własne `version`, które jest wersją schematu), rekord
  JSONL ma `version`, a `SKILL.md` ma `schema_version` we frontmatterze.
  Bieżąca wersja to `1` (`STORE_SCHEMA_VERSION`).
- **Start migruje home.** `createUnifiedStores` woła `migrateAgentHome(home)`
  przed pierwszym odczytem store'u: dokument bez wersji dostaje
  `schemaVersion: 1` i zachowuje wszystkie pola, dokument ze starszą wersją
  idzie do bieżącej, a każdy zapis jest atomowy. Plik `.schema.json` zapisuje
  listę zmigrowanych plików po udanych zapisach.
- **`--migrate --dry-run`.** Nowa flaga CLI pokazuje plan migracji i nic nie
  zapisuje; `--migrate` wykonuje go ręcznie. Oba tryby korzystają z tego samego
  planu, więc podgląd i wynik się nie rozjeżdżają.
- **Brak churnu po migracji.** Plik zapisany po ostatniej udanej migracji
  (mtime późniejszy niż `updatedAt` w `.schema.json`) jest bieżący, więc kolejny
  start go nie stempluje; starszy plik bez wersji nadal jest adoptowany. Store,
  który przy własnym zapisie gubi `schemaVersion`, nie powoduje już zapisu przy
  każdym starcie.
- **Odmowa dla nowszej wersji.** Home z nowszego wydania kończy start
  komunikatem z numerem wersji i plikiem, bez zapisu ani jednego bajtu (test
  porównuje hash każdego pliku). Dotyczy to też rekordu JSONL i wpisu
  `schema_version` w skilli.
- **Dane uszkodzone nie blokują reszty.** Nieparsowalny plik jest raportowany
  jako `skip` z powodem i zostaje nietknięty.
- Suita 70 (6 bloków): migracja starego home z zachowaniem rekordów, wpis
  w `SKILL.md`, idempotencja (bit w bit), dry-run, przyszła wersja (JSON,
  skill, JSONL), uszkodzony plik, przerwany zapis i ukończenie po restarcie
  oraz żywa instancja, która otwiera stary home, czyta rekordy i po restarcie
  nie zmienia plików.

## 0.1.11 - 2026-12-12

### Bezpieczeństwo

- **Krytyczne: rola `admin` nie poszerza już wąskich zakresów tokenu.** Token
  utworzony z `role: "admin"` i `scopes: ["traces:read"]` dostawał wszystkie
  prawa, bo `hasScope` ufało samej roli — przez `/api/tools/invoke` mógł
  uruchomić dowolne narzędzie, także `secret_*`. Teraz pełne prawa daje tylko
  zakres `admin`; wąska lista zostaje wąska (`/api/tools/invoke` → 403,
  `/mcp` → 403). Test: suita 69, krok 3.
- **Limit prób logowania.** `/api/auth/login` przyjmował nieograniczoną liczbę
  prób hasła. Po `AGENT_ENV_AUTH_MAX_FAILURES` (domyślnie 10) nieudanych próbach
  z jednego adresu i ścieżki odpowiada `429` z `Retry-After` przez
  `AGENT_ENV_AUTH_LOCK_MS` (domyślnie 5 minut); udane logowanie zeruje licznik.
  Test: suita 69, krok 2.
- **Nagłówki bezpieczeństwa na każdej odpowiedzi.** `Content-Security-Policy`
  z `script-src 'self'` (bootstrap motywu przeniesiony do `/theme-boot.js`),
  `frame-ancestors 'none'`, `object-src 'none'`, `X-Content-Type-Options`,
  `X-Frame-Options`, `Referrer-Policy`, `Permissions-Policy` i HSTS za HTTPS.
  Test: suita 69, krok 1.
- **Błąd handlera nie wycieka stosem.** Za duże ciało żądania dostawało od
  Express stronę HTML ze stosem (i ten sam stos szedł na stderr). Jeden handler
  błędów odpowiada teraz JSON-em `413`/`400`/`500` z krótkim komunikatem, bez
  stosu i bez nazw plików. Test: suita 69, krok 10.
- **Pliki stanu tylko dla właściciela.** `tokens.json` i `operator-auth.json`
  powstają z trybem 0600, jak `secrets.json` i `.secret-key`; `writeFileAtomic`
  przyjmuje opcjonalny tryb. Test: suita 69, kroki 2, 3 i 8.
- **Test XSS w widokach.** Suita 69 skanuje każdy plik `console/src` i pada na
  `dangerouslySetInnerHTML` albo przypisaniu `innerHTML`; dziś nie ma żadnego.

### Sprawdzone, bez dziury

Ścieżki (`../`, ścieżka absolutna, bajt null), schematy wejścia narzędzi,
integralność JSONL (nota z nową linią i fałszywym rekordem zostaje jedną
ucieczkowaną linią), limit ciała żądania (413 powyżej 1 MB), wartości sekretów
w odpowiedziach, listy tokenów i sesji (brak `aenv_` i `sess_`) oraz odwołanie
tokenu (401 od razu). `npm audit --omit=dev`: 0 podatności w obu paczkach.
Raport z datą i tabelą: `agent-env-mcp-server/docs/security.md`.

## 0.1.10 - 2026-12-11

### Dodane

- Grupa `optimization_advice` z narzędziami `optimization_advice`
  i `optimization_advice_history`.
- `optimization_advice` odpowiada `optimize` albo `do_not_optimize` z kodem
  i liczbą: `short_task` (mniej tokenów niż próg routingu, domyślnie 1000),
  `overhead_above_limit` (decyzja routingu to 3% lub więcej kosztu zadania),
  `high_variance` (koszt klasy waha się ponad 100% wokół średniej), `no_data`,
  `budget_exhausted`, `no_saving`; `worth_it` i `budget_degrade` mówią „tak”.
  Odpowiedź ma koszt zadania, koszt najtańszego modelu, oczekiwaną
  oszczędność, udział narzutu, wariancję i pozostały budżet.
- Decyzja o pominięciu trafia do dziennika C1 jako osobny rodzaj wpisu:
  `source: "optimization"`, `kind: "optimization_skip"`, `outcome: "success"`,
  `evidence.workPerformed: false`, `evidence.skippedOptimization: true` —
  „nie opłacało się” nie wygląda jak „nie udało się”. Wybór optymalizacji ma
  `kind: "optimization_choice"`.
- Decyzje leżą w `$AGENT_ENV_HOME/optimization/advice.jsonl`
  (`AGENT_ENV_ADVICE_FILE`); ucięty wiersz trafia do `skippedLines`.
- Router stosuje ten sam próg tokenów: `model_route` poniżej progu zwraca
  model bazowy z `routing: "disabled"` i powodem
  `routing_disabled: short_task`, więc wynik zgadza się z rekomendacją.
  Próg to `AGENT_ENV_MIN_ROUTING_TOKENS` (domyślnie 1000), a koszt narzutu
  `AGENT_ENV_ROUTING_OVERHEAD_USD` (domyślnie 0.00002 USD na decyzję).
- Suita 68: jednostkowe (każdy powód `do_not_optimize` z liczbą, `worth_it`,
  budżet `stop` i `degrade`, magazyn z uciętym wierszem) i integracyjne na
  żywej instancji (trzy klasy zadań mówiące „nie optymalizuj” z różnego
  powodu, wpisy C1 `optimization_skip` z `workPerformed: false`, zgoda routera
  z rekomendacją, restart z tymi samymi decyzjami i `skippedLines: 1`).

## 0.1.9 - 2026-12-11

### Dodane

- Grupa `budget` z pięcioma narzędziami: `budget_set`, `budget_status`,
  `budget_forecast`, `budget_check`, `budget_report`.
- Koperta budżetu w `$AGENT_ENV_HOME/budgets.json` (`AGENT_ENV_BUDGETS_FILE`):
  limit w USD, limit tokenów, `degradeAtPct` (domyślnie 80) i `hardStopPct`
  (domyślnie 100), klucz `task:<taskId>`, `agent:<agent>`, `run:<taskId>`
  albo `project:<taskClass>`. Dziennik `$AGENT_ENV_HOME/budgets.jsonl`
  (`AGENT_ENV_BUDGETS_JOURNAL_FILE`) zapisuje `set`, `degrade`, `stop`
  i `refusal`; ucięty wiersz trafia do `skippedLines`.
- Zużycie liczy się z paragonów C6 (`costUsd`, tokeny wejścia i wyjścia)
  powiązanych przez `taskId` lub `agent`; paragon dostał oba pola.
- `budget_forecast` szacuje koszt zadania z mediany paragonów dla klasy
  zadania razy liczbę kroków (bez historii: jedna cena z cennika i ostrzeżenie
  `no_history`) i podaje `fits: false` z `over_budget`, gdy prognoza przekracza
  kopertę.
- `budget_check` to twardy stop: gdy zużycie plus szacunek przekracza limit,
  odmawia z `isError: true` i `budget_exceeded`, zapisuje wpis C1
  (`source: "budget"`, `kind: "budget_refusal"`, `workStarted: false`)
  i zdarzenie `refusal`. Przy 80% budżetu zwraca `policy: "degrade"`.
- Degradacja to polityka budżetu, nie nowy mechanizm: `model_route`
  z `budgetTaskId` albo `budgetAgent` wybiera wtedy najtańszy model z cennika
  i mówi to w `reason` jako `budget_degrade`.
- `budget_report` rozlicza kopertę: zużycie, procent, resztę, wywołania,
  podział na modele, stan i liczbę odmów; czyta z dysku, więc odpowiada po
  restarcie.
- Suita 67: jednostkowe (koperta i zapis, zużycie per zadanie i agent,
  stany `ok`/`degrade`/`stop`, limit tokenów, prognoza z historii i bez niej,
  stop, ucięty wiersz dziennika) i integracyjne na żywej instancji (dwa realne
  paragony, prognoza ostrzegająca, zgoda z degradacją, odmowa z wpisem C1
  i `workStarted: false`, raport bez przekroczenia limitu, restart z tym samym
  zużyciem i `skippedLines: 1`).

## 0.1.8 - 2026-12-11

### Dodane

- Grupa `routing` z pięcioma narzędziami: `model_price_list`,
  `model_price_save`, `model_route`, `route_receipt`, `route_report`.
- Cennik w `$AGENT_ENV_HOME/routing/prices.json` (`AGENT_ENV_PRICES_FILE`):
  cena wejścia i wyjścia za 1 mln tokenów, tier, notatka i model bazowy.
  Trzy przykładowe tiery są kopiowane z paczki przy pierwszym odczycie;
  operator podmienia je na własne modele.
- `model_route` wybiera z pomiarów: przebiegi złote z C5 (model w `scope`)
  i paragony (model, klasa zadania, werdykt). Bierze najlepszy zmierzony
  odsetek sukcesu, dopuszcza modele w granicach 3 pkt proc. i wybiera
  najtańszy z dopuszczonych. Tańszy model dalej niż 3 pkt proc. dostaje
  `regression_excluded`; brak pomiarów daje `no_data_fallback` i model bazowy;
  `ab: true` wysyła 10% wywołań (stabilny bucket z klasy i numeru) do
  najtańszego modelu.
- Każda decyzja ma `routeId`, `reason`, listę alternatyw z liczbami,
  `estimatedCostUsd`, `baselineCostUsd` i `savingPct`. Decyzje leżą
  w `routing/routes.jsonl` (`AGENT_ENV_ROUTES_FILE`).
- `route_receipt` liczy koszt z cennika: `costUsd`, `baselineCostUsd`,
  `savingPct`, `durationMs`, werdykt, `routeId` i wpis w dzienniku C1
  (`source: "model"`, `kind: "model_call"`). Model bez ceny to odmowa
  `unknown_model` — koszt nigdy nie jest zerem ani „unknown”. Gdy tańszy
  model wypada ponad 3 pkt proc. poniżej modelu bazowego, paragon niesie
  `regression: { blocked: true, reason }`. Paragony leżą w
  `routing/receipts.jsonl` (`AGENT_ENV_RECEIPTS_FILE`); ucięty wiersz trafia
  do `skippedLines`.
- `route_report` sumuje paragony: koszt, koszt tych samych tokenów na modelu
  bazowym, oszczędność w dolarach i procentach, czy cel 20% jest osiągnięty
  (albo wprost „poniżej celu”), koszt i sukces per model, liczbę regresji,
  wynik A/B (kontrola i treatment, dwuproporcjowy test z, werdykt
  `significant` / `no_effect` / `no_effect_yet`) oraz `skippedLines`.
- Suita 66: jednostkowe (cennik, koszt, wybór, fallback, wykluczenie
  regresji, próg jakości, bucket A/B, raport oszczędności, uszkodzone wiersze)
  i integracyjne na żywej instancji (realne `eval_run` per model, trasa
  tańsza o >90%, paragony z wpisem dziennika, odmowa bez ceny, spadek oceny
  w C5 i powrót do droższego modelu, raport A/B, restart z `skippedLines: 1`).

## 0.1.7 - 2026-12-11

### Dodane

- Grupa `evaluation` z pięcioma narzędziami: `golden_task_list`,
  `golden_task_save`, `eval_run`, `eval_compare`, `eval_schedule`.
- Repozytorium zadań złotych: `$AGENT_ENV_HOME/golden/tasks`
  (`AGENT_ENV_GOLDEN_TASKS_DIR`). Zadanie to plik z `id`, `prompt`, `command`,
  `expectExitCode`, opcjonalnym `expectStdoutContains`, `timeoutMs` i `scope`
  (skill, wersja, model). 30 zadań startowych leży w repo
  (`console/agent-env-mcp-server/golden/tasks/`) i jest kopiowanych do home przy
  pierwszym odczycie; zepsuty plik trafia do `skippedFiles`.
- `eval_run` uruchamia każdą komendę naprawdę (`/bin/sh -c`, cwd zadania,
  timeout, kod wyjścia, fragment stdout). Zwraca wynik per zadanie i zbiorczo
  (`total`, `passed`, `failed`, `passRate`, `durationMs`, `p95Ms`). Przebieg
  zapisuje w `$AGENT_ENV_HOME/golden/runs.jsonl` (`AGENT_ENV_GOLDEN_RUNS_FILE`)
  i w dzienniku C1 jako `source: "eval"` — z tego dowodu korzysta bramka C3.
  Przebieg z choćby jednym niezdanym zadaniem jest w dzienniku `failed`.
- `eval_compare` pokazuje dwie wersje obok siebie: `passRate`, różnicę w
  punktach procentowych, p95, zadania ze zmienionym werdyktem, historię
  przebiegów, harmonogram i `skippedLines`.
- `eval_schedule` zapisuje nocny harmonogram (`golden/schedule.json`,
  `AGENT_ENV_GOLDEN_SCHEDULE_FILE`). Tick serwera co 30 s uruchamia przebieg,
  gdy `nextAt` minął, i przesuwa okno; `disableScheduler` wyłącza tick w testach.
- Bramka promocji porównuje ostatni przebieg kandydata z ostatnim przebiegiem
  wersji zastępowanej. Spadek większy niż 3 pkt proc. dodaje powód `regression`,
  `isError: true` i wpis w dzienniku promocji (`golden_no_regression`).
- Suita 65: jednostkowe (kopia 30 zadań, zepsute pliki, kod wyjścia, fragment
  stdout, timeout, magazyn przebiegów z uciętym wierszem, granica 3 pkt,
  harmonogram) i integracyjne na żywej instancji (dwa przebiegi per wersja,
  nocny przebieg z `runNow`, `eval_compare` z `regression`, `skill_promote`
  odrzucone z tym powodem, restart na tym samym home).

## 0.1.6 - 2026-12-11

### Added

- **Kompilator trajektorii (`trajectory`), 312 → 317 narzędzi, 38 → 39 grup.**
  Powtarzalna, udana ścieżka z logu śladów zamienia się teraz w kandydata na
  skilla, a kandydat przechodzi tę samą bramkę co `skill_promote`. Kandydaci
  trafiają do `$AGENT_ENV_HOME/trajectories/candidates.jsonl` (append-only,
  zmienna `AGENT_ENV_CANDIDATES_FILE`).
- `trace_mine` — szuka krótkich sekwencji narzędzi (3–5, konfigurowalne) w
  zdarzeniach `ok`, liczy wystąpienia i sesje, zwraca identyfikatory śladów.
  Pojedyncze wystąpienie nie jest wzorcem; zdarzenia z błędem są pomijane
  i liczone w `skippedErrors`.
- `skill_candidate` — sprawdza podaną sekwencję w logu jeszcze raz, liczy
  wsparcie i zapisuje kandydata: nazwę, opis, numerowane kroki, warunki użycia
  (grupy narzędzi, długość, wsparcie), treść `SKILL.md` i dowód (identyfikatory
  śladów). Sekwencja, której nikt nie uruchomił, kończy się
  `insufficient_evidence` i nie tworzy kandydata.
- `skill_candidate_list` — odczyt kandydatów z pliku ze statusami
  (`pending`/`accepted`/`rejected`), powodami odmowy, wersją przyjęcia
  i `skippedLines`.
- `skill_candidate_accept` — zapisuje kandydata jako wersję skilla i przepuszcza
  go przez `promotionGate` z 0.1.5 (ewaluacja, 5 runów, dolna granica Wilsona).
  Odmowa wraca z `isError: true`, powodem w decyzji promocji i nowym snapshotem
  kandydata; bramki nie da się ominąć.
- `skill_usage` — z wpisów dziennika `source: "skill"` liczy wywołania, sukcesy,
  porażki, runy bez werdyktu, odsetek sukcesu z dolną granicą Wilsona, rozbicie
  na wersje i ostatnie wpisy z `runId`.
- Suita 64: jednostkowe (wydobycie wzorca z dwóch sesji, pojedyncze wystąpienie,
  pominięte błędy, plik kandydatów ze snapshotami i uciętym wierszem)
  i integracyjne na żywej instancji (realne ślady `test_detect`→`test_run`→
  `test_failures`, kandydat z dowodem, odmowa bez dowodu, bramka C3 przyjęta
  i odrzucona, liczniki użycia z dziennika, drugi proces na tym samym home).

## 0.1.5 - 2026-12-11

### Added

- **Bramka promocji skilla (`promotion`), 309 → 312 narzędzi, 37 → 38 grup.**
  Promocja wersji skilla ma teraz trzy warunki i wszystkie są liczone z danych:
  przechodząca ewaluacja, co najmniej 5 runów z werdyktem i dolna granica
  przedziału Wilsona (dwustronny 95%, `z = 1.959964`) wyższa niż u wersji
  zastępowanej. Decyzje trafiają do
  `$AGENT_ENV_HOME/promotions/promotions.jsonl` (append-only, zmienna
  `AGENT_ENV_PROMOTIONS_FILE`).
- `skill_promote` — rozwiązuje każdy podany `runId` w dzienniku C1, liczy okno
  kandydata i wersji zastępowanej oraz sprawdza ewaluację. Odmowa zapisuje
  decyzję `rejected` z powodem (`evidence_not_found`, `no_evaluation`,
  `insufficient_runs`, `low_confidence`, `already_active`) i zwraca
  `isError: true`. Przyjęcie zapisuje treść kandydata jako nową aktywną wersję
  i podaje `activatedVersionId`.
- `skill_demote` — przywraca poprzednią wersję w jednym wywołaniu i zapisuje
  decyzję z powodem.
- `skill_compare` — te same liczby bez zapisu (`wouldPromote`, okna, granice,
  `delta`) plus historia decyzji dla skilla z `byStatus` i `skippedLines`.
- Suita 63: jednostkowe na matematykę (granice 4/5/6 runów, 5/5, 3/5, 5/10,
  6/6, 0/5, brak próby, odporność na ucięty wiersz) i integracyjne na żywej
  instancji (realne `test_run` z fixture'ów, ewaluacja w dzienniku, promocja
  przyjęta, odmowy przy 4 runach, braku ewaluacji, wymyślonym `runId`
  i słabszej granicy, `skill_demote`, drugi proces na tym samym home).

### Fixed

- Promocja wersji, która jest już aktywna, kończy się teraz odmową
  `already_active` zamiast zapisywać identyczną treść jako nowy snapshot.

## 0.1.4 - 2026-12-11

### Added

- **Refleksje z ugruntowaniem (`reflections`), 305 → 309 narzędzi, 36 → 37
  grup.** Wniosek bez dowodu nie jest już przyjmowany po cichu. Każda refleksja
  trafia do `$AGENT_ENV_HOME/reflections/grounded.jsonl` (domyślnie
  `.agent-env/reflections/`), append-only, jeden wiersz na wpis, poza pamięcią
  procesu; ścieżkę zmienia `AGENT_ENV_GROUNDED_REFLECTIONS_FILE`.
- `reflection_grounded_save` — weryfikuje i zapisuje. Odwołanie `outcome`
  (`out_...` albo `trun_...`) jest rozwiązywane w dzienniku z 0.1.3, odwołanie
  `trace` (`trc_...`) w logu śladów. Brak rekordu, niezgodny `expectOutcome`,
  brak dowodu i zbyt krótkie uzasadnienie dają `status: "rejected"` z listą
  powodów i odpowiedź `isError: true`; wpis zostaje w pliku, więc odrzucenie jest
  widoczne, a nie ukryte. Wpis przyjęty linkuje się w grafie
  (`reflection → run` albo `reflection → trace`).
- `reflection_grounded_list` — odczyt z dysku: filtry `status`, `kind`,
  `sessionId`, `runId`, `since`, porządek i limit, `byStatus` z liczbą przyjętych
  i odrzuconych, `skippedLines` z liczbą nieczytelnych wierszy.
- `reflection_verify` — ponowna weryfikacja zapisanej refleksji na dzisiejszym
  stanie magazynów, bez zapisu; `changed` mówi, czy werdykt się różni.
- `reflection_evidence` — dowód refleksji: magazyn, id, werdykt albo status
  śladu i fragment prawdziwego rekordu; `refresh` liczy od nowa.
- Suita 62: jednostkowe (zapis, przyjęcie, odrzucenie z każdego powodu, 20 celowo
  niepopartych refleksji bez ani jednego przyjęcia, filtry, uszkodzony wiersz,
  magazyn, do którego nie da się pisać) i integracyjne na żywej instancji
  (zielony i czerwony `test_run` z fixture'ów, refleksja ugruntowana przyjęta,
  nieugruntowana odrzucona, drugi proces na tym samym home widzi oba wpisy).

### Fixed

- `orchestrator_resource_status` było zarejestrowane w `tools/list`, ale brakowało
  go w `TOOL_GROUPS` w `env.ts`, więc filtr grup i dokumentacja liczyły 308
  narzędzi, gdy serwer podawał 309. Narzędzie jest teraz w grupie `orchestrator`,
  a `tools/list`, rejestr i `console/README.md` mówią to samo: 309 w 37 grupach.
- `verify:docs` (check „Documentation claims” w CI) czytał tylko paczkę
  `agent-env-mcp-server` i nie widział `console/` ani `docs/`: liczba 305 przy
  309 narzędziach w rejestrze przechodziła na zielono. Teraz sprawdza rejestr
  konsoli, nagłówek katalogu w `console/README.md`, wiersze grup `test`,
  `outcomes` i `reflections`, liczbę suit w czterech plikach, sekcję 6 runbooka,
  najnowszą wersję w tym changelogu względem `console/package.json` i wiersz
  narzędzi oraz odhaczenie C2 w `docs/all-in-one-plan.md`.
- Filtr ścieżek w `.github/workflows/ci.yml` nie zawierał `docs/**`, więc commit
  zmieniający tylko plan nie uruchamiał żadnego checku. `docs/**` jest teraz
  w filtrze dla `push` i `pull_request`.

### Changed

- `reflection_propose` i `reflection_list` zostają w grupie `evolution` dla
  widoku raportów konsoli; nie wymuszają dowodu. Ścieżką z regułą dowodową jest
  grupa `reflections` w profilach `research` i `full`.
- Nowa grupa `reflections` w `console/README.md`, sekcja 6 w
  `console/docs/operator-runbook.md` i stan C2 w `docs/all-in-one-plan.md`.

## 0.1.3 - 2026-12-11

### Added

- **Dziennik wyników (`outcomes`), 302 → 305 narzędzi, 35 → 36 grup.** Każdy
  przebieg `test_run` i `test_rerun_failed` dopisuje teraz jedną linię do
  `$AGENT_ENV_HOME/outcomes/outcomes.jsonl` (domyślnie `.agent-env/outcomes/`):
  czas, `source`, `kind`, `outcome` (`success`/`partial`/`failed`/`unknown`),
  dowód (`runId`, runner, projekt, `cwd`, komenda, kod wyjścia, `summary`,
  porażki, timeout, czas trwania) i `previousRunId` dla rerunu. Plik jest
  append-only: nowy wiersz nigdy nie przepisuje historii.
- `outcome_record` — zapis wyniku spoza testów (przegląd człowieka, deploy,
  health check) z własnym dowodem.
- `outcome_query` — odczyt dziennika z filtrami (`source`, `kind`, `outcome`,
  `project`, `runId`, `since`, `until`), porządkiem i limitem, plus trend dla
  dopasowanego okna.
- `outcome_summary` — trend bez rekordów: liczba przebiegów, zielone, czerwone,
  niepewne, odsetek sukcesu, aktualna seria, ostatnia porażka i ostatni sukces,
  mediana czasu, rozbicie na projekt i źródło.

### Notes

- Dziennik jest czytany z dysku przy każdym zapytaniu, więc restart, drugi
  proces albo ręczna edycja są widoczne od razu. Uszkodzony albo ucięty wiersz
  jest pomijany i policzony w `skippedLines`; nie ukrywa reszty historii.
- Błąd zapisu dziennika nie zmienia wyniku testów: odpowiedź dostaje
  `outcomeRecorded: false` i `outcomeRecordError`, a `ok`, `summary` i `failures`
  zostają nietknięte.
- Wpis bez dowodu jest `unknown`; `partial` jest zarezerwowane dla wyniku
  częściowego (np. przegląd obejmujący część ekranów).

## 0.1.2 - 2026-12-11

### Added

- **Grupa narzędzi `test` (298 → 302 narzędzi, 34 → 35 grup).** Cztery narzędzia
  dają agentowi wynik testów projektu w formie, na której mogą stanąć kolejne
  punkty planu (PR, deploy, dziennik wyników):
  - `test_detect` — który runner rządzi katalogiem i na jakiej podstawie:
    `vitest`, `jest`, `node --test` albo własny skrypt z `package.json`, `pytest`
    z `pyproject.toml`/`pytest.ini`/`test_*.py`, `go` z `go.mod`, `cargo`
    z `Cargo.toml`. Zwraca komendę, dowody i listę odrzuconych runnerów z powodem.
  - `test_run` — uruchamia runner bez powłoki, z limitem czasu (SIGTERM, po 3 s
    SIGKILL) i środowiskiem oczyszczonym z sekretów. Zwraca `summary`
    (`total`, `passed`, `failed`, `skipped`), `failures[]` z plikiem, linią i
    komunikatem, `exitCode`, `durationMs`, przycięty ogon wyjścia i `explanation`.
    Raport czytany jest z pliku, który runner sam pisze (`--reporter=json`,
    `--junitxml`, `go test -json`), nie ze zgadywania logu.
  - `test_failures` — ostatni wynik z dysku (`$AGENT_ENV_HOME/test-runs/last.json`),
    więc działa po restarcie i po innym procesie.
  - `test_rerun_failed` — filtr z nazw porażek w składni runnera; odmawia
    z powodem, gdy runner nie umie wyrazić filtra.
- Własny skrypt testowy projektu jest obsługiwany jako runner `script`: wtedy
  `summary` jest `null`, `structured` fałszem, a werdykt to kod wyjścia. Dzięki
  temu `test_run` na `console/` daje `ok: true` po `ALL 60 … PASSED`, zamiast
  zgadywać liczby z tekstu.
- `console/tests/fixtures/test-runner/`: trzy prawdziwe projekty (zielony,
  czerwony, wolny) uruchamiane przez `node --test`; `console/tests/fixtures/test-output/`:
  przechwycone raporty vitest, pytest, `go test -json` i cargo/libtest dla parserów.

### Changed

- Profil `coding` wymienia `test` i nie zawiera już `tasks`, żeby nadal mieścić
  się w limicie 40 narzędzi Cursor (39). Plan zadań jest w profilu
  `orchestrator` i w `full`.
- `console/README.md` podaje realne liczby (302 narzędzia, 35 grup, 60 suit)
  zamiast nieaktualnych „140+ / 30".

## 0.1.1 - 2026-12-11

### Fixed

- **Podwójne kodowanie ciał JSON (`console/src/lib/api.ts`).** Około 34 miejsc
  przekazywało do `apiRequest` ciało już zamienione przez `JSON.stringify`, a
  helper kodował je drugi raz. Serwer odpowiadał `400` i wypisywał
  `SyntaxError` z `body-parser`, a przyciski kończyły się błędem bez skutku.
  Helper przepuszcza teraz tekst JSON bez zmian i nadal podaje sparsowany obiekt
  do synchronizacji między kartami. Sprawdzone: `PATCH /api/roi/config` → 200,
  `POST /api/skill-matrix/auto-assign-training` → 201 (trzy luki naraz).
- **Brakująca trasa huba koordynacji (`console/src/views/McpCatalogBridgeView.tsx`).**
  Widok Katalog i Mostek MCP pytał `GET /api/coordination-hub/overview`, którego
  serwer nie ma; przeglądarka dostawała 404, a panel rejestru uniwersalnego był
  pusty. Widok czyta teraz `GET /api/coordination-hub`.
- **Alerty budżetu zasłaniały konsolę (`console/src/components/ResourceNotificationToasts.tsx`).**
  Zasiane alerty otwierały trzy wysokie karty nad prawą kolumną każdego widoku.
  Karty startują zwinięte, a stos przewija się w obrębie okna.
- **Tokeny z CLI pakietu nie działały w konsoli i ginęły z `tokens.json`.**
  Konsola i CLI pakietu mają własne `TokenStore` i pisały różne pola tego samego
  pliku (`tokenHash` kontra `hash`). Token z `--token-create` dawał `500` przy
  każdym żądaniu z `Authorization`, a zapis CLI usuwał tokeny konsoli. Oba magazyny
  czytają teraz oba pola, zapisują oba i porównują skrót całego tokenu, więc
  działają oba formaty (`aenv_<sekret>` i `aenv_<id>_<sekret>`). Sprawdzone:
  token z CLI → `GET /api/overview` 200 i `tools/list` 298 narzędzi; token z
  konsoli widoczny w `--token-list`; żaden token nie zniknął.

### Added

- `console/docs/operator-runbook.md`: podgląd na porcie 3000 po restarcie
  maszyny, hasło operatora, wydanie tokenu przez API i przez `--token-create`,
  klient MCP z `tools/list`, oraz trzy procedury audytu zapisane w pamięci MCP
  (`skills/preview-restart`, `skills/view-audit`, `skills/contrast-check`).

### Known limits

- Audyt widoków był wybiórczy: wszystkie 36 pozycji menu odwiedzone, ale
  kliknięto tylko akcje nazwane czasownikiem, najwyżej dwie na widok, bez akcji
  niszczących. Formularze sprawdzono punktowo.

## 0.1.0 - 2026-12-10

### Added

- **First operator console release.** The Express server, the Vite/React
  dashboard, the shared token file with the CLI, the scoped `/mcp` gateway and
  the first end-to-end suites under `console/`.

