# R539 audit proof — signed archive manifest, verify-report key checks, prune schedule, NDJSON audit and multi-page E2E

Date: 27 December 2026. Branch base: `main` `33c5cfed` (CI 25/25 after R538).

## Scope delivered

1. **Signed task archive manifest (Ed25519)**
   - `archive-manifest.json` stays `version: 1` and adds `signature`
     (`algorithm: "Ed25519"`, `keyId`, `publicKeyFingerprint`,
     `publicKeyPem`, `signature`, `signedAt`).
   - Signed payload: `mcp-aio.task-archive-manifest.v1\n<manifestHash>`;
     `manifestHash` is SHA-256 of canonical JSON without `signature`.
   - Signing key: `task-archive-signing.key` next to the archive directory
     (mode 0600, not inside the archive). Anchor:
     `task-archive-manifest-anchor.json` in the same parent directory for the
     default `observability-tasks-archive` (other archive names use
     `<archive-basename>.manifest-anchor.json`), holding `manifestHash`, `keyId`
     and `publicKeyFingerprint`, so two archives in one parent do not overwrite
     each other.
   - Verification on restore, archive read and prune checks signature, key
     identity, trusted key file and anchor. Replacing the manifest together
     with all segments fails with `manifest_key_mismatch` +
     `manifest_replaced` (`anchor_mismatch`).
   - Error codes: `TASK_ARCHIVE_MANIFEST_UNSIGNED`,
     `TASK_ARCHIVE_MANIFEST_SIGNATURE_INVALID`,
     `TASK_ARCHIVE_MANIFEST_KEY_MISMATCH`,
     `TASK_ARCHIVE_MANIFEST_KEY_MISSING`,
     `TASK_ARCHIVE_MANIFEST_REPLACED`,
     `TASK_ARCHIVE_MANIFEST_ANCHOR_INVALID`,
     `TASK_ARCHIVE_MANIFEST_INVALID`,
     `TASK_ARCHIVE_SEGMENT_MISSING|CORRUPTED|UNLISTED`.
     `TaskArchiveIntegrityError` keeps `code: "TASK_ARCHIVE_INTEGRITY_ERROR"`
     and adds `codes[]`; every issue has `code`/`reason`/`detail`/`message`.
   - 409 API responses include `codes` and `issues`; restore CLI prints
     `codes: ...` and each issue code. Prune action `tasks` adds
     `archiveIntegrity` on success or `errorCode`/`errorCodes`/`issues` on
     failure; audit event `observability.retention.pruned` adds `trigger`,
     `archiveSigned`, `archiveManifestHash`, `archiveKeyId`,
     `archiveErrorCodes`, and failure records a separate
     `observability.retention.archive.integrity` event.
   - Offline copies use `expectedPublicKeyPem`, `expectedKeyId` or
     `allowEmbeddedKey: true`.

2. **`--verify-report` key/fingerprint and batch error summaries**
   - `--expect-public-key <pem>` (aliases `--expected-public-key`,
     `--public-key`) and `--expect-key-fingerprint <fp>` (aliases
     `--expected-key-fingerprint`, `--fingerprint`; accepts
     `ed25519:<24hex>`, `sha256:<64hex>`, full hex or `key_<12hex>`).
   - Mismatch exits 1 with `reason: "expected_key_mismatch"`; rows expose
     `expectedKeyValid` and `publicKeyFingerprint`; invalid PEM exits 2.
   - `--error-summary-csv <file>` and `--error-summary-json <file>` (aliases
     `--errors-csv|json`, `--error-report-csv|json`) work for `--dir`,
     batch `--dir`, export files and `--verify-report`. CSV header
     `scope,id,status,code,reason,file,message,errors`; JSON
     `{ version: 1, generatedAt, mode, ok, totalErrors, failed, usageErrors,
     errors }`; write error exits 2. Signed JSON report bodies stay unchanged
     so their signatures verify.

3. **Automatic prune schedule**
   - `AGENT_ENV_RETENTION_PRUNE_SCHEDULE_ENABLED` (default true),
     `AGENT_ENV_RETENTION_PRUNE_INTERVAL_MS` (default 6 h, 100 ms–7 d),
     `AGENT_ENV_RETENTION_PRUNE_DRY_RUN` (default true),
     `AGENT_ENV_RETENTION_PRUNE_ORPHAN_MAX_AGE_HOURS|_MS` (fallback to
     `AGENT_ENV_SLA_EXPORT_ORPHAN_MAX_AGE_*`, default 24 h).
   - The prune handler was refactored into `performRetentionPrune` shared by
     operator and scheduler; scheduled runs use `actor: "scheduler"`,
     `trigger: "schedule"`, record `observability.retention.pruned`, persist
     `retention-prune-schedule.json` (runs, lastRunAt, lastFinishedAt,
     lastStatus, lastTrigger, lastEventId, lastError, lastSummary, nextRunAt),
     and are stopped in `stopBackground`.
   - `GET /api/observability/retention` adds `schedule`; operator panel shows
     `[data-retention-schedule]` with enabled/dry-run/interval/threshold,
     runs, last status/time, next run and last error.

4. **Audit NDJSON and eventId/count filters**
   - `format=ndjson` returns `application/x-ndjson` with one event per line
     and `.ndjson` download filename.
   - Filters: `eventId` (`^[A-Za-z0-9_.:-]{1,200}$`), total `minCount`/`maxCount`
     and named ranges for every count field. Invalid values return 400
     `INVALID_RETENTION_AUDIT_EVENT_ID`,
     `INVALID_RETENTION_AUDIT_COUNT_RANGE` (including min > max) or
     `INVALID_RETENTION_AUDIT_FORMAT`.
   - `filtersHash` binds `eventId` and all count ranges; cursor context
     mismatch returns `INVALID_RETENTION_AUDIT_CURSOR_CONTEXT`.
   - Audit rows include `trigger` and `archive` fields; panel adds
     `eventId|minCount|maxCount` inputs and NDJSON export.

5. **E2E three pages both directions**
   - `tests/retention-prune-browser.mjs` seeds 10 extra dry-run audit events
     (12 total, 5/page), walks next through pages 1→2→3, checks disjoint page
     ids, then prev 3→2→1 with identical page ids, downloads NDJSON and
     filters by `eventId`, and checks schedule status in the panel.

## Bug fixed during the round

- `GET /api/observability/retention/audit` with `after` returned the first
  `limit` newer events, so `prev` from page 3 jumped to page 1. It now returns
  `eligible.slice(-limit)` (nearest newer events, newest-first order), so
  `prev` walks back one page at a time.
- Anchor default was initially shared by archive basename under one parent;
  fixed to `<archive-basename>.manifest-anchor.json` so sibling archives do not
  overwrite each other's anchor.

## Verification

Commands run in `mcp-aio` / `mcp-aio/console`:

- `npx tsc --noEmit` (root): pass.
- `npx tsc --noEmit -p tsconfig.json` (console): pass.
- `npx tsx tests/trace-anomaly.test.ts`: pass (R539 covers Ed25519 signature/
  anchor/key/fingerprint, moved-copy options, unsigned/tampered/replaced
  manifest codes, prune refusal, `--verify-report` key/fingerprint and CSV/JSON
  error summaries).
- `npx tsx tests/console-views.test.ts`: pass (R539 covers NDJSON, eventId and
  count range validation/ranges, cursor filter binding, 3-page prev/next
  consistency, schedule status, tampered-manifest prune audit and 409 codes).
- Scheduled prune manual integration check with
  `AGENT_ENV_RETENTION_PRUNE_INTERVAL_MS=200`: state file, `schedule.runs >= 1`,
  `lastStatus=ok`, audit rows `scheduler:schedule:true`, lastEventId match.
- `npm run i18n:gate`: pass (126 UI files + server files).
- `npx tsx scripts/i18n-build.mts --check`: pass (8383 keys, 4 locales 0 gaps).
- `npm run security:scan`: high=0, poisoningBlocking=0.
- `npm run check:facts`: pass (0.1.75, 400 tools, 53 groups, 88 suites).
- `cd agent-env-mcp-server && npm run verify:docs`: pass.
- `npx tsx tests/self-improvement.test.ts`: pass (see run log; unused key gate).
- `npx tsx tests/route-authz-audit.test.ts`: pass.
- `npx tsx tests/mcp-surface-docs.test.ts`: pass.
- `npx tsx tests/tool-descriptions-scan.test.ts`: pass.
- `console npm run build` + `node scripts/chunk-report.mjs --check-budget`:
  pass, `call-health` ≤ 139 799 B.
- root `node scripts/build-id.mjs --write` / `--check`: pass; root `npm run
  build`: pass.
- `node scripts/check-screenshots.mjs --check`: refreshed via hero workflow
  (six localized hero captures) before final CI.
- Browser E2E cannot run locally (Chromium lacks `libglib-2.0.so.0`); CI runs
  it with `--with-deps` and verifies `tests/retention-prune-browser.mjs`.
