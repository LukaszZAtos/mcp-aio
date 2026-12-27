# Offline SLA export verification and retention

R534 adds an offline verifier for signed SLA metrics exports and an operator
endpoint that returns the complete audit chain. R535 adds multi-file CLI
verification, retention status endpoints and task age retention. It also
documents the state retention limits applied to long-running console files.

## Verify a downloaded export

1. Download a signed export from
   `GET /api/observability/sla/queue/metrics/exports/:id/download` (or keep the
   file from `sla-metrics-exports/<id>.json`).
2. Download the complete chain from
   `GET /api/observability/sla/queue/metrics/exports/chain?format=json` (or
   `format=ndjson`, or copy `sla-metrics-audit-chain.json`).
3. Run the verifier from `console/`:

```sh
npm run verify:sla-export -- /path/to/slaexp_<id>.json --chain /path/to/chain.json
npm run verify:sla-export -- /path/to/slaexp_<id>.json --chain /path/to/chain.ndjson --json
npm run verify:sla-export -- /path/to/export1.json /path/to/export2.json --chain /path/to/chain.json --json
```

R535 accepts any number of export paths in one invocation. The text output
starts with one block per file and ends with
`SUMMARY: <passed>/<total> verified, failed=<n>, usageErrors=<n>` plus
`VERIFIED`, `VERIFICATION FAILED` or `USAGE ERROR`. `--json` prints the batch
object `{ ok, total, passed, failed, usageErrors, chainFile, chainFormat, chain,
chainError, results }` where each result row carries the export id, index,
format, file/chain checks, `matchedEntry` and `errors`.

The command exits `0` when all files verify, `1` on any verification failure
and `2` on usage, unreadable file or unreadable/invalid chain errors. The text output reports the export id,
index and format, the Ed25519/content/chain-entry checks of the file, the chain
walk (`checked`, `firstIndex`, `trimmedStart`, `reason`, `brokenAt`) and whether
the chain entry for the file matches its index, `prevHash`, `entryHash`,
`contentSha256`, format, timestamps, key id and signature.

The implementation lives in `console/scripts/verify-sla-export.mts` and
`console/agent-env-mcp-server/src/lib/sla-export-verifier.ts`. The verifier
reuses `verifySlaMetricsExport` and `verifySlaMetricsChain` and accepts a JSON
chain object (`{ version, entries, trimmedStart, firstIndex, trimmedAt }`), a
plain JSON array of entries, or the NDJSON chain export (first line is
`{ kind: "meta", ... }`, later lines are chain entries).

## Operator chain export

`GET /api/observability/sla/queue/metrics/exports/chain?format=json|ndjson`
requires `traces:read` and the operator role. JSON returns:

- `chainFile`, `generatedAt`, `totalEntries`, `format: "json"`;
- `chain`: `ok`, `checked`, `brokenAt`, `reason`, `trimmedStart`, `firstIndex`,
  `lastEntryHash`;
- `chainState`: persisted `trimmedStart`, `firstIndex`, `trimmedAt`;
- `entries`: the full retained chain (each entry keeps its `signature`).

NDJSON streams a `meta` line first and then one entry per line. Both formats
set `X-Total-Count` and `X-Chain-Trimmed`. Invalid formats answer 400
`INVALID_SLA_CHAIN_FORMAT`; a tampered or oversized chain reports `ok: false`
with a reason instead of silently looking empty.

## Retention limits

All state files keep mode 0600 and schema `version: 1`. Trimming records
`trimmedStart: true` and `trimmedAt` without bumping the schema version.

| State | Limits | Trimming and verifiability |
| --- | --- | --- |
| `sla-metrics-audit-chain.json` and `sla-metrics-exports/` | 200 chain entries, 90 days, 200 export files, 20 MiB directory, 24 h orphan files | Oldest entries and their files are removed together; `trimmedStart`, `firstIndex` and `trimmedAt` are persisted. `verifySlaMetricsChain` accepts a retained first index > 1 and reports `trimmedStart: true`. A chain file larger than 1,000,000 B or unreadable is reported as an error, not reset. |
| `osiris-stall-alerts.json` | 100 alerts, 30 days alert age, 500 keys (daily keys 2 days, level-2 keys kept for active tasks), 200 tasks | Active stalled task state is preserved; old alerts, inactive task state and old daily keys are pruned and `trimmedStart`/`trimmedAt` are persisted; `GET /api/observability/osiris` and `/api/observability/export` expose `stallHistoryTrimmed`/`stallHistoryTrimmedAt`. |
| `sla-deliveries.json` | 200 delivery records and 100 history entries, 365 days, 200 queued jobs, 50 dead letters (7 days), dedupe 24 h | Age and count limits run in the queue/delivery prune and persist changed state. |
| `skill-sync-state.json` | 20 runs, 30-day run age, 200 backoffs, 7-day expired backoff age, 2 MiB state cap | Runs and backoffs are pruned on load and before save; oversized payloads drop oldest runs/backoffs until under the cap. |
| Stall watcher | 100 stalled tasks per watch pass (raised from 20) | `osirisStalled` returns `watched`, `watchLimit` and `truncated`; the batch is still emitted through the bounded SLA queue. |

## R535 retention status, policy preview and task retention

`GET /api/observability/retention` (operator role, `traces:read`) returns
`generatedAt`, `policy`, and per-state status. The same `retention` object is
included in `GET /api/observability/sla/queue/metrics/exports`; the operator
panel shows it under `[data-retention-status]` with one
`[data-retention-row]` per state.

| State key | Fields |
| --- | --- |
| `chain` | `file`, `exists`, `sizeBytes`, `entries`, `trimmedStart`, `trimmedAt`, `firstIndex`, `oldestAt`, `newestAt` |
| `exports` | `dir`, `exists`, `files`, `sizeBytes`, `orphanFiles`, `oldestAt`, `newestAt` (file mtimes) |
| `osirisStallAlerts` | `file`, `exists`, `sizeBytes`, `alerts`, `keys`, `tasks`, `trimmedStart`, `trimmedAt`, `oldestAt`, `newestAt` |
| `slaDeliveries` | `file`, `exists`, `sizeBytes`, `deliveries`, `history`, `queue`, `deadLetters`, `oldestAt`, `newestAt` |
| `skillSyncState` | `file`, `exists`, `sizeBytes`, `runs`, `backoffs`, `oldestAt`, `newestAt` |
| `tasks` | `file`, `exists`, `sizeBytes`, `tasks`, `retainedTasks`, `trimmedStart`, `trimmedAt`, `oldestAt`, `newestAt` |

`GET /api/observability/osiris` includes `retentionPolicy`, a preview of every
limit: SLA chain (200 entries / 90 days / 1 MB), export files (200 files /
20 MiB / 24 h orphan), osiris alerts (100 alerts / 30 days / 500 keys /
200 tasks / 2-day daily keys / 100-task watch), SLA deliveries (200 records /
100 history / 365 days / 200 jobs / 50 dead letters / 7-day dead letters /
24 h dedupe), skill sync (20 runs / 30 days / 200 backoffs / 7-day backoffs /
2 MiB state) and tasks (500 entries / 180 days).

Task retention: `observability-tasks.json` prunes tasks older than 180 days and
caps the list at 500 newest entries. `pruneObservabilityTasks(tasks, nowMs)`
returns the complete original task objects in `kept` with
`dropped`, `trimmed`, `oldestAt`, `newestAt`. The store prunes on load, on
every persist, in `evaluateSla` (watch) and exposes `store.prune(nowMs)`;
trimming persists optional `trimmedStart`/`trimmedAt` in the state file without
changing schema `version: 1`.

R535 retention review fixes: failed unlink calls in `pruneSlaExportFiles` no
longer loop forever; the helper returns the actual `droppedIds`; task prune
persists metadata even when `load()` already pruned in memory; a large
recommendation fixture writes directly to the console trace store path in
tests. Chain writes stay serialized by the `sla-metrics-audit-chain` lock,
write the signed file atomically before the chain atomically, and orphan files
from a failed chain write are reported in `exports.orphanFiles`.

Limits: cursors freeze `asOf` but not late-arriving events with timestamps
older than `asOf` (they can still change the snapshot on a later page); filter
and window parameters should stay unchanged while following a cursor. A
`pageSize` response is bounded at 1000 rows. Retention status reads state files
directly and can briefly differ from a concurrent export append; it is a
diagnostic view, not an audit transaction. Task retention drops tasks older
than 180 days regardless of status, so resolved history older than 180 days is
not listed by tasks/trend APIs (export before archiving if needed).


## R536 directory verification, report artifact, prune actions and task archive

Directory mode verifies every export in one directory and the chain in one
command:

```bash
npm run verify:sla-export -- --dir /path/to/sla-metrics-exports --chain /path/to/sla-metrics-audit-chain.json
npm run verify:sla-export -- --dir /path/to/sla-metrics-exports --chain /path/to/chain.ndjson --json
npm run verify:sla-export -- --dir /path/to/sla-metrics-exports --chain /path/to/chain.json --report /tmp/report.json
```

- Scans only `slaexp_<16 hex>.json` names in sorted order and ignores other
  files (including its own report). `verifySlaExportDirectory(dir, chain)` in
  `sla-export-verifier.ts` wraps `verifySlaExportBatchFiles`.
- Writes a JSON report artifact: default
  `<dir>/sla-export-verification-report.json`, override with `--report <file>`.
  Report fields: `version`, `generatedAt`, `mode: "dir"`, `ok`, `directory`,
  `scannedFiles`, `total`, `passed`, `failed`, `usageErrors`, `chainFile`,
  `chainFormat`, `chain`, `chainError`, optional `error`, `results`; `--json`
  adds `reportFile` (or `reportError`). Text mode prints per-file blocks,
  `SUMMARY: passed/total verified, failed=, usageErrors=`, `report:` and the
  final `VERIFIED` / `VERIFICATION FAILED` / `USAGE ERROR` line.
- Exit codes: 0 all exports and chain verify; 1 verification failure (tampered
  export, broken chain/missing entry, chain mismatch); 2 usage error, missing
  or unreadable directory, empty directory (no `slaexp_*` files), unreadable
  chain, or report write error. Explicit export-file lists remain supported and
  accept optional `--report`.
- Limits: directory mode is not recursive; only top-level export files are
  checked. Symlinks are read through the filesystem; verify from a trusted copy.

Retention prune and archive (R536):

- `POST /api/observability/retention/prune` with `{ "dryRun": true }` (default)
  reports planned work without changing files; `{ "dryRun": false }` applies it.
  Actions cover chain/export files, osiris stall state, SLA deliveries, skill
  sync state and tasks. The response includes the orphan export report, current
  `health`, the applied per-state `actions`, `audit` metadata (actor, timestamp,
  event id) and `retention`.
- Every call records `observability.retention.pruned` in the event store; actor
  label/token id, `dryRun`, changed states and dropped counts are stored for
  operator accountability. Authz: `traces:read` plus operator role (403 for
  agent tokens, 401 without auth).
- `GET /api/observability/retention` adds `health` (`ok`, `warn`, `critical`
  with warnings and per-state limit metrics at 80%/100%), `exports.orphans`
  (each with `id`, `sizeBytes`, `mtimeAt`, `ageMs`, `olderThanOrphanMaxAge`),
  `exports.orphanBytes`, `tasks.byOwner` and `tasks.archive`.
- Task archive: `observability-tasks.json` dropped tasks are appended to
  `observability-tasks-archive/<YYYY-MM-DD>.jsonl` (0600) before deletion in
  both explicit `prune()` and `persist()`. `load()` no longer drops tasks.
- Limits: prune is per-state serialized, not a cross-file transaction; dry-run
  still audits; task archive files are not auto-capped; skill sync dry-run reads
  the current state file through the sync service; osiris standalone prune uses
  conservative caps and cannot see active watched tasks (the watcher keeps
  active-aware pruning).


## R537 recursive signed directory verification

- CLI options: `--recursive` walks subdirectories; `--include-nonstandard`
  also verifies files whose names are not `slaexp_<16hex>.json` (only `.json`
  files in directory mode). Default directory mode still scans only root
  standard exports.
- Symlinks: targets are resolved with `realpath`; a file symlink resolving
  outside the scanned root is skipped and listed under `skipped` with reason
  `symlink_outside_directory`. Symlinked directories are not traversed.
  In-root symlinks are verified by content.
- Signed report: every result row adds `exportFileSha256` (SHA-256 of the
  export file). Directory/file report artifacts include
  `integrity: { algorithm: 'sha256', reportHash, signature: { algorithm:
  'Ed25519', keyId, publicKeyFingerprint, publicKeyPem, signature, signedAt } }`.
  `verifySignedSlaVerificationReport(report)` checks the canonical JSON hash and
  signature offline. Use `--key <private-key.pem>` or
  `SLA_EXPORT_REPORT_SIGNING_KEY` (escaped `\n` newlines); without a key an
  ephemeral Ed25519 key is generated and its public key embedded in the report.
- Report artifact: default `<dir>/sla-export-verification-report.json`; the
  report file and signature sidecars are excluded from directory verification.
  `reportFile` is included in the signed report and in JSON stdout, so the JSON
  output verifies with the same routine as the artifact. CLI text output adds
  `scannedFiles`, `passed`, `failed`, `skipped`, `recursive`,
  `includeNonstandard` and report integrity status.

## R538 batch directories, signed aggregate report and `--verify-report`

`npm run verify:sla-export` accepts `--dir` more than once. Each directory is
verified with the same `--recursive`/`--include-nonstandard` options and gets
its own signed report artifact (`<dir>/sla-export-verification-report.json`).
With several directories and `--report <batch.json>`, the CLI writes a signed
aggregate report with `mode: "batch"`, `directories[]`, `reportFiles[]`,
totals and `artifactErrors`; without `--report` it prints the batch summary and
per-directory report paths.

`--verify-report <file>` verifies one or more signed directory or batch reports
(repeat the flag), checking the report hash and Ed25519 signature with
`verifySignedSlaVerificationReport`. It can run alone or together with `--dir`
(combined JSON adds `reportVerification`). Output lists
`verify-report: <file> OK|FAIL|ERROR (...)` and `REPORT SUMMARY: passed/total`.
Exit codes are 0 when all directories and reports verify, 1 for a verification
failure or tampered report, and 2 for usage, missing/unreadable files, invalid
JSON or a report artifact write error.

## R539 expected report key/fingerprint and batch error summaries

`--verify-report` accepts an optional expected signing key or fingerprint:

- `--expect-public-key <pem>` (aliases `--expected-public-key`, `--public-key`)
  compares the report public key identity with the PEM file; an unreadable or
  invalid PEM exits 2.
- `--expect-key-fingerprint <fp>` (aliases `--expected-key-fingerprint`,
  `--fingerprint`) accepts `ed25519:<24hex>`, `sha256:<64hex>`, the full hex
  digest or `key_<12hex>`. Both can be supplied together.

Verification rows expose `expectedKeyValid` and `publicKeyFingerprint`; a key
or fingerprint mismatch exits 1 with `reason: "expected_key_mismatch"`. The
same options are supported by the library call
`verifySignedSlaVerificationReport(report, { expectedPublicKeyPem,
expectedKeyFingerprint })`.

`--error-summary-csv <file>` and `--error-summary-json <file>` (aliases
`--errors-csv|json`, `--error-report-csv|json`) export the error summary for
batch `--dir`, single `--dir`, export files and `--verify-report` runs:

- CSV header: `scope,id,status,code,reason,file,message,errors` (CRLF, quoted
  when needed; a clean run writes only the header).
- JSON: `{ version: 1, generatedAt, mode, ok, totalErrors, failed,
  usageErrors, errors: [{ scope, id, status, code, reason, file, message,
  errors }] }`. Scopes are `directory`, `export`, `report`, `artifact` and
  `chain`; status is `failed` or `usage_error`.

A write failure prints `error summary: ERROR (...)` and exits 2. Human output
prints `error summary CSV: <path>` / `error summary JSON: <path>`; signed JSON
report bodies are unchanged so their Ed25519 signature still verifies.

## R540 archive signing key rotation and offline package verification

`npm run rotate:task-archive-key -- [--dir <archive-dir>] [--json]` rotates the Ed25519 archive signing key without losing the old key: the anchor `keys[]` list keeps every key with `validFrom`/`validUntil`, and old-key signatures remain verifiable with a `TASK_ARCHIVE_MANIFEST_OLD_KEY` warning while signatures after `validUntil` fail with `TASK_ARCHIVE_MANIFEST_KEY_EXPIRED`.

`npm run package:task-archive -- --dir <archive-dir> --out <package.json>` builds a portable package with manifest, signature, anchor, key history and segments. Verify it offline with `npm run package:task-archive -- --verify <package.json> [--expect-key-fingerprint <fp>] [--expect-public-key <pem>] [--expect-manifest-hash <hex>] [--json]` (exit 0 ok, 1 failed, 2 usage/I/O); missing segments return `TASK_ARCHIVE_SEGMENT_MISSING`, tampered data `TASK_ARCHIVE_SEGMENT_CORRUPTED`, replaced manifest/anchor `TASK_ARCHIVE_MANIFEST_REPLACED`/`TASK_ARCHIVE_MANIFEST_ANCHOR_MISSING`, and a wrong pinned key `TASK_ARCHIVE_MANIFEST_KEY_MISMATCH`. Import with `npm run package:task-archive -- --import <package.json> --out <archive-dir>` to extract segments, manifest and anchor, then use `restore:tasks-archive` or read the archive without server access.

## R541 archive package signature, key chain and alarm notifications

`npm run package:task-archive -- --verify <package.json>` now also prints and checks the second-level package signature and the offline key rotation chain. A package is accepted only when `packageSignature` verifies against the canonical content hash (`mcp-aio.task-archive-package.v1`) with the manifest signer key, every key in `keys[]` has a matching identity and sane validity period, the history is contiguous (no overlap, no gap), exactly one key is active, and both the manifest and package signatures were made inside their signer key validity. Failure codes: `TASK_ARCHIVE_PACKAGE_SIGNATURE_MISSING`, `TASK_ARCHIVE_PACKAGE_SIGNATURE_INVALID`, `TASK_ARCHIVE_PACKAGE_KEY_EXPIRED`, `TASK_ARCHIVE_KEY_CHAIN_INVALID`. Replacing the package with another validly signed package is detected with `--expect-key-fingerprint`, `--expect-public-key` or `--expect-manifest-hash`.

Schedule alarms use the SLA delivery service: when `schedule.alarm.active` is true and its fingerprint (codes, reasons, lastStatus, threshold) differs from the last notified alarm, every route with `channels` receives a `retention_schedule_alarm` message (`webhook`/`paging`, quiet hours and SSRF rules from R529 still apply) and the console records `observability.retention.schedule.alarm`. `GET /api/observability/retention` and `GET /api/observability/retention/schedule` expose `alarm.notified`, `notifiedAt`, `notificationCount`, `lastNotificationEventId` and `deliveryRoutes`. The same alarm is not re-sent on repeated polls or repeated failing runs until it recovers or changes.


## R542 archive stream, alarm deliveries and audit XLSX

- **Stream export/import**: the stream stores raw JSON and `D` chunks up to 64 KiB in 4-byte length frames, so archive contents are never held as base64 in memory. `verifyTaskArchiveStream` checks frame structure, `streamHash`, manifest/package signatures, rotation history and every reconstructed segment archive, plus an offline trust store (`--trust-store`). A corrupted byte yields `TASK_ARCHIVE_STREAM_CORRUPTED`/hash/segment/signature codes; a truncated stream yields `TASK_ARCHIVE_STREAM_TRUNCATED` and `importTaskArchiveStream` leaves no target directory; a second import fails with `TASK_ARCHIVE_STREAM_TARGET_EXISTS`.
- **Alarm deliveries**: level 1 and level 2 use `retention_schedule_alarm` and `retention_schedule_alarm_level2`; custom webhook/paging templates render `{{level}}`, `{{alarmCodes}}`, `{{alarmReasons}}`, `{{missedIntervals}}`, `{{lastStatus}}`, `{{lastRunAt}}`, `{{auditLink}}` and related fields. Failed deliveries stay in the SLA queue/dead-letter store and can be retried from `/api/observability/retention/schedule/alarm/retry/:id` or the panel.
- **Audit exports**: compare JSON includes per-group period A/B/delta rows and `changesByActor`; compare and normal XLSX are real ZIP workbooks (`application/vnd.openxmlformats-officedocument.spreadsheetml.sheet`) built without external packages. Saved views persist across restarts.

## R543 encrypted stream resume, alarm quiet/level 3 and trend audit exports

- `--encrypt` writes AES-256-GCM data chunks using `--encryption-key-id` from the trust store; verify fails with a key mismatch under a wrong key. `--rotate-trust-store` rotates the key with a grace window for the previous key, and `--resume`/`--checkpoint`/`--simulate-interrupt-bytes` continue an interrupted import from the last committed offset.
- Alarm deliveries honour `alarmQuietWindows` per channel (suppressed deliveries are audited), level 3 uses `retention_schedule_alarm_level3`, and conditional `alarmTemplateRules` select templates by severity/route; automatic level 3 is sent only inside `alarmEscalationWindows` when configured.
- Schedule windows carry IANA timezones (DST-aware), state limits merge per state with delta patches, and approvals keep the operator comment. Audit XLSX exports embed a trend chart; multi-period audit returns one column per period; shared views are read-only for other operators and share/unshare is audited.

## R544 envelope stream, auto-rotation and signed audit share links

- Trust-store recipients enable envelope encryption (`--envelope`); every recipient can verify/import with its own key, while a non-recipient key fails with `TASK_ARCHIVE_ENVELOPE_RECIPIENT_UNAUTHORIZED`. `--auto-rotate-trust-store <file> --out <file>` rotates on schedule with `rotationHistory` and audit descriptor; interrupted imports expose progress (offset, segments, percent) and resume after trust-store rotation.
- Schedule alarm ack is audited and duplicate-blocked, maintenance windows mute all channels, L3 extra routes receive only level 3, schedule changes can require two-person approval, and exception windows override standard windows.
- Audit annotations are CRUD with audit; anomaly detection reports per-actor trend spikes; shared views export as signed read-only links with expiry, tamper rejection and revocation.
