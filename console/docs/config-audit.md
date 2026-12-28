# Configuration audit trail (R550, R551 export and retention)

`console/agent-env-mcp-server/src/store/config-audit.ts` keeps an append-only
JSONL log at `$AGENT_ENV_HOME/config-audit.jsonl`. Every entry has:

- `id`, `at` (ISO time), `actor` and `actorRole`;
- `category`: `key`, `policy`, `flag`, `limit`, `trusted_description` or
  `other`;
- `action` (`create`, `update`, `delete`, `revoke`, `approve`, `reject`, ...),
  `target`;
- `before` and `after` values (plaintext secrets and tokens are never stored);
- optional `note`.

## What is recorded

| Category | Recorded changes |
| --- | --- |
| `key` | Token creation (`POST /api/tokens`) and revocation (`DELETE /api/tokens/:id`), with id/label/role/scopes/active and no plaintext token. |
| `policy` | Policy rule create/update (`PUT /api/policies/:id`) with the full rule before and after. |
| `limit` | Per-key budget create/update/delete (`PUT /api/token-budgets/:tokenId`, `PUT /api/tokens/:id/budget`, `DELETE /api/tokens/:id/budget`). |
| `flag` | Tool description guard mode change (`PUT /api/tool-description-gate/config`). |
| `trusted_description` | Operator approval or rejection of a pending description (`POST /api/tool-description-gate/approve|reject`), including `kind` and `subjectKind`. |
| `key` | Skill provenance trusted key create/revoke (`POST /api/skills/provenance/keys`, `DELETE /api/skills/provenance/keys/:keyId`), target `provenance-key/<keyId>`. |
| `policy` | MCP guards config, compliance auditor config, behavior audit config, loop-guard policy and reset, output guardrail policy, hooks upsert/delete, snapshots config and observability retention schedule config (R551). |
| `limit` | Resource governor config, ROI config, memory sweeper config, fleet heartbeat config, resource notifications config, cost attribution budget allocation, token budget scoped/group/model limits and tool-description gate `pendingTtlMs` (R551). |

R551 wires every remaining configuration mutation route through
`recordConfigAudit` with before/after values (see the table below).

## API and console

`GET /api/config-audit` (admin scope) returns newest-first entries with optional
`limit` (default 200, max 1000), `category`, `target` and `actor` filters, plus
`retentionTtlMs` and `prunedAtStartup`.

### R551 JSONL export and retention

- `GET /api/config-audit?format=jsonl` (also `ndjson`) returns chronological
  JSONL with `Content-Type: application/x-ndjson; charset=utf-8` and
  `Content-Disposition: attachment; filename="config-audit-YYYY-MM-DD.jsonl"`.
  The `category`, `target`, `actor` and `limit` filters apply; each line is
  passed through the shared redactor before sending.
- Retention default is 90 days. Set `AGENT_ENV_CONFIG_AUDIT_TTL_MS` (>= 1000 ms)
  or `AGENT_ENV_CONFIG_AUDIT_TTL_DAYS` to override it.
- `init()` prunes expired entries under the file lock and logs
  `config audit: pruned N expired entries during startup ttlMs=... remaining=...`
  (or `config audit: startup cleanup removed 0 expired entries ttlMs=...` when
  nothing matched). `record()` also prunes before append and logs the removed
  count. The log line names the count.

### R551 route coverage and intentionally skipped routes

Wired in R551: `PATCH /api/mcp/guards/config`,
`PATCH /api/roi/config`,
`PATCH /api/batches/resource-governor/config`,
`PATCH /api/workspace/memory-sweeper/config`,
`PATCH /api/dojo/compliance-auditor/config`,
`PATCH /api/behavior-audit/config`,
`PATCH /api/mcp/fleet-overview/heartbeat-config`,
`PATCH /api/resource-notifications/config`,
`PATCH /api/cost-attribution/budgets`,
`PUT /api/operator/loop-guard/:tokenId` and its `reset`,
`POST|DELETE /api/skills/provenance/keys`,
`PUT /api/operator/output-guardrail`,
`PUT /api/snapshots/config`, `PUT|DELETE /api/hooks` and
`PUT|PATCH /api/observability/retention/schedule/config`.

Routes intentionally not sent to `recordConfigAudit` are operations, runtime
state or read-only checks, not configuration changes: guards reset (session
counters), ROI cache store/delete and budget-guard, provenance verify/install,
cost attribution record, predictor tasks and alert acknowledgement, resource
notification simulate/pause/dismiss, memory sweeper sweep/restore/toggle-pin
(memory content state), compliance/behavior scan and remediate, fleet probe,
heartbeat-poll, simulate-fault and alert actions, loop-guard evaluate, output
inspector inspect, checkpoint creation, hooks evaluate/runtime dispatch, fleet
coordinator machine/task runtime updates, and all GET/read-only routes.

The lazy panel `console/src/components/ConfigAuditPanel.tsx` in the Approvals
and policies view shows the audit entries with time, actor, category, target
and before/after JSON next to the tool description approval queue.

## R552 streaming export, HMAC signature, time filter and retention panel

- `GET /api/config-audit?format=jsonl` (also `ndjson`) streams redacted
  chronological JSONL line by line from the file. `format=csv` streams an
  RFC4180 CSV with the header
  `id,at,actor,actorRole,category,action,target,before,after,note`; `before`
  and `after` are JSON strings. Both formats apply the existing `category`,
  `target`, `actor` and `limit` filters plus the time window.
- Time filter: `from` and `to` (aliases `since` / `until`) accept ISO timestamps
  or numeric milliseconds and are inclusive; an invalid value answers 400
  `invalid-config-audit-time-filter`.
- Signature: when `AGENT_ENV_CONFIG_AUDIT_HMAC_KEY` is set (aliases
  `CONFIG_AUDIT_HMAC_KEY`, `AGENT_ENV_CONFIG_AUDIT_SIGNING_KEY`), every export
  runs the stream twice: the first pass computes
  `HMAC-SHA256(key, exact response bytes)` and sets
  `X-Config-Audit-Signature: hmac-sha256=<hex>` and
  `X-Config-Audit-Signature-Algorithm: HMAC-SHA256`; the second pass streams
  the same bytes to the client. Without a key the header is `unsigned` and the
  algorithm header is `none`. Empty JSONL is signed over the empty byte string;
  empty CSV is signed over the header line only.

Verification example (Node.js):

```js
import { createHmac } from 'node:crypto'
const body = await response.text() // exact bytes received, no re-encoding
const expected = 'hmac-sha256=' + createHmac('sha256', process.env.AGENT_ENV_CONFIG_AUDIT_HMAC_KEY)
  .update(body, 'utf8').digest('hex')
const valid = response.headers.get('x-config-audit-signature') === expected
```

Any changed byte (tampered body or wrong key) yields a different digest and
fails verification.

Retention stats and confirmed cleanup:

- `GET /api/config-audit` now also returns `count`, `oldest`, `newest`,
  `retentionTtlMs` and `stats: { count, oldest, newest, ttlMs, expiredCount }`.
- `POST /api/config-audit/prune` (admin, operator) requires body
  `{ "confirm": true }`: without it the answer is 400
  `confirmation-required`; with it expired entries are removed under the
  lock, the prune action is written to the audit trail (`action: prune`,
  `target: config-audit`) and the response carries `removed`, `remaining`,
  `ttlMs` and fresh `stats`.
- The configuration audit panel in the Approvals and policies view shows entry
  count, expired count, TTL in hours, oldest/newest timestamps and a clean
  button with a two-step confirmation.

## R553 HMAC key rotation, keyId and XLSX export

- Keyring environment (secrets never leave env):
  `AGENT_ENV_CONFIG_AUDIT_HMAC_KEYS` (JSON object or `keyId=secret` pairs),
  `AGENT_ENV_CONFIG_AUDIT_HMAC_KEY_ID` (active id; defaults to the first key),
  `AGENT_ENV_CONFIG_AUDIT_HMAC_OLD_KEYS` (extra verification keys),
  `AGENT_ENV_CONFIG_AUDIT_HMAC_TRANSITION_UNTIL` (ISO timestamp; alias
  `AGENT_ENV_CONFIG_AUDIT_HMAC_OLD_KEY_GRACE_UNTIL`). The legacy
  `AGENT_ENV_CONFIG_AUDIT_HMAC_KEY` still works with key id `default` (or the
  explicit id).
- Signed exports add `X-Config-Audit-Signature-Key-Id: <activeKeyId>` beside
  `X-Config-Audit-Signature` / `X-Config-Audit-Signature-Algorithm` for JSONL,
  CSV and XLSX. Verification uses the key named by the keyId; old keys are
  accepted while the transition deadline is active (no deadline means
  accepted until removed) and rejected with `old-key-expired` after it.
- `GET /api/config-audit/signing-keys` (admin) returns
  `{ activeKeyId, keyIds, transitionUntil, transitionActive }` without secrets.
- `POST /api/config-audit/verify` (admin) accepts `{ body, signature, keyId? }`
  and returns `{ ok, valid, keyId, activeKeyId, usedOldKey, acceptedOldKey,
  transitionUntil, error }`; bad key id answers `unknown-key-id`, wrong bytes
  `invalid-signature`, expired old key `old-key-expired`.
- `GET /api/config-audit?format=xlsx` returns a minimal OOXML workbook
  (`application/vnd.openxmlformats-officedocument.spreadsheetml.sheet`,
  `config-audit-YYYY-MM-DD.xlsx`) built with the existing retention-audit
  XLSX writer, with the same category/target/actor/from/to/limit filters and
  redacted cells, signed over the exact ZIP bytes. No new dependency is added.

Tests: `tests/config-audit.test.ts` (R550), `tests/tool-description-gate.test.ts`
(trusted-description audit), `tests/r551-config-audit.test.ts` (TTL cleanup,
JSONL export and remaining route hooks), `tests/r552-audit-export.test.ts`
(valid/wrong/tampered signatures, CSV and JSONL, time filter, empty export,
retention stats and confirmed prune) and `tests/r553-audit-rotation-xlsx.test.ts`
(new key keyId/signature, old key transition acceptance and expiry, bad keyId,
valid XLSX opened with Python zipfile). Proof: `console/docs/proof/r550-audit.md`,
`console/docs/proof/r551-audit.md`, `console/docs/proof/r552-audit.md` and
`console/docs/proof/r553-audit.md`.

## R554 verify CLI and signing key rotation

The keyring can be persisted in `$AGENT_ENV_HOME/config-audit-keyring.json` (mode 0600) when environment keys are absent; `POST /api/config-audit/rotate-key` (admin + operator) accepts `{ newKeyId, newSecret?, transitionUntil? }` (`newSecret` 16–512 chars, generated and returned once as `generatedSecret` when omitted; `transitionUntil` must be a future ISO timestamp). Env-managed keys return 409 `signing-key-env-override`. Every rotation writes audit category `key`, action `rotate`, target `config-audit.signing-key` with before/after `{ activeKeyId, keyIds, transitionUntil }` and never records secrets. Existing signatures verify during the transition window (`acceptedOldKey: true`).

CLI `npm run verify:config-audit -- --file <path> (--signature <sig> | --signature-file <path>) (--key <secret> | --keyring <json> | --keyring-file <path>) [--key-id <id>] [--active-key-id <id>] [--transition-until <iso>]` verifies JSONL, CSV or XLSX bodies. Exit code `0` prints `VALID ...`; `1` prints `INVALID ... error=<invalid-signature|unknown-key-id|old-key-expired>`; `2` is a usage or file error. The console signing panel (`data-signing-panel`) shows the active key id, key history and transition, and rotates the key with a confirmation-free single form; the audit log records each change.

## R555 hash chain, signed package manifest and old-key expiry audit

Every config audit entry now carries `prevHash` (the previous entry's hash, `null` for the first entry) and `hash`: SHA-256 of the canonical fields `{ id, at, actor, actorRole, category, action, target, before, after, note, prevHash }`. `GET /api/config-audit/chain` verifies the chain and reports `{ ok, valid, count, head, reason, brokenAt, brokenIndex, expectedPrevHash, actualPrevHash }`; a removed or reordered entry fails with `broken-link`, an edited entry with `invalid-hash`, a missing hash with `missing-hash` and a corrupt line with `corrupt-entry`. Legacy entries without hashes are chained once on startup/record. Exported JSONL includes both hash fields.

`GET /api/config-audit/package` builds JSONL, CSV and XLSX exports from the same entries, hashes each file (SHA-256 and bytes), includes the chain result and signs the manifest body once with the active HMAC key (response `{ ok, manifest, signature, algorithm, keyId }`). The CLI verifies a package with `tsx scripts/verify-config-audit.mts --manifest <package.json> [--dir <export-dir>] --key <secret>|--keyring <json>|--keyring-file <path> [--key-id <id>]`: a valid package prints `VALID manifest=... keyId=... files=3 chain=valid` (exit 0), a bad manifest signature prints `INVALID ... error=invalid-signature`, a broken chain prints `error=chain-invalid`, a changed file `error=file-hash-mismatch` and a missing file `error=missing-file` (exit 1).

When the persisted keyring's `transitionUntil` deadline has passed and older keys exist, the first signing-key read, export, package or verify writes one audit row category `key`, action `expire_old_keys`, actor `system:config-audit-keyring`, target `config-audit.signing-key` with before `{ activeKeyId, oldKeyIds, transitionUntil }` and after `{ activeKeyId, expiredKeyIds, transitionUntil, transitionExpired: true }`, plus one warning log line. A persisted `oldKeyExpiryAuditedFor` marker prevents repeated rows across reads, exports and restarts.

## R556 signed chain anchor, offline CLI verification and key history cleanup

`POST /api/config-audit/anchor` (admin + operator) saves a signed checkpoint at `$AGENT_ENV_HOME/config-audit-anchor.json` containing `{ anchor: { version: 1, count, head, at }, signature, keyId, algorithm }`, where the signature is the active-key HMAC over `JSON.stringify(anchor)`. `GET /api/config-audit/anchor/verify` checks the signature, the chain and the prefix head at `anchor.count`; it returns `{ ok: true, valid, reason, anchor, chain, current, keyId }` with failure reasons `signature-invalid`, `chain-invalid`, `anchor-count-mismatch`, `anchor-head-mismatch` or `anchor-invalid`. A substituted entry with a recomputed valid chain still fails with `anchor-head-mismatch`; a missing anchor file returns 404 `anchor-missing`.

The verify CLI works offline from files: `tsx scripts/verify-config-audit.mts --file <audit.jsonl> --chain` validates hashes, `prevHash` links and order without a server or key (`VALID chain file=... count=... head=...`; `INVALID chain ... error=broken-link|invalid-hash|missing-hash|corrupt-entry index=...`); `--file <audit.jsonl> --anchor <anchor.json>` with `--key`/`--keyring` verifies the anchor signature, file chain, count and prefix head (`VALID anchor=... keyId=...`; errors `invalid-signature`, `anchor-chain-invalid`, `anchor-count-mismatch`, `anchor-head-mismatch`).

Key rotation history is stored in `config-audit-keyring.json` (`history` entries with `at`, `actor`, `previousActiveKeyId`, `activeKeyId`, `keyIds`, `transitionUntil`) and returned by `GET /api/config-audit/signing-keys` and `GET /api/config-audit/signing-keys/history`. After `transitionUntil` passes, expired old keys are removed from the active `keys` list (snapshot and `keyIds` contain only the active key) while `history` stays intact; the one-time `key/expire_old_keys` audit row and log line still use the removed key ids, and the `oldKeyExpiryAuditedFor` marker prevents repeats.


## R557 anchor history, signed anchor manifest and confirmed key removal

`POST /api/config-audit/anchor` appends each signed checkpoint to `config-audit-anchors.json` (in the console home) (`{ version: 1, anchors: [...] }`) and stores `prevAnchorHash` (SHA-256 of the previous `anchor` JSON, `null` for the first) inside the anchor; the latest anchor stays in `config-audit-anchor.json` (in the console home) for R556 compatibility. `GET /api/config-audit/anchors` returns `{ ok, count, anchors }`. The verify CLI adds `--file <audit.jsonl> --anchors <anchors.json>`: it verifies every anchor signature, the `prevAnchorHash` chain, each prefix count/head against the JSONL chain, and prints `VALID anchors=... count=... lastAnchorCount=... lastHead=... chainCount=...` or `INVALID anchors=... error=...`.

`GET /api/config-audit/anchor/manifest` returns `{ manifest, signature, algorithm, keyId }` where `manifest.anchors` holds `{ anchor, signature, keyId }` entries, `anchorsDigest` is the SHA-256 of `JSON.stringify(manifest.anchors)` and `manifest.chain` carries the current chain summary; the manifest is signed by the active key. The CLI flag `--file <audit.jsonl> --anchor-manifest <manifest.json>` verifies the manifest signature, digest, every anchor and the JSONL chain; a substituted entry with a recomputed internal chain fails with `error=manifest-anchor-head-mismatch` and a modified manifest fails signature verification.

Key rotation can remove old keys immediately with `removeOldKeys: true` on `POST /api/config-audit/rotate-key`, but only with `confirm: true` (otherwise 400 `confirmation-required` with keys unchanged). The offline CLI `scripts/rotate-config-audit-key.mts` (npm script `rotate:config-audit`) supports `--keyring-file|--home`, `--new-key-id`, `--new-secret`, `--transition-until`, `--remove-old`, `--confirm` and `--json`; without `--confirm` it rotates and keeps old keys (`OLD_KEYS_KEPT`, `removalSkipped: true`), with `--confirm` it removes all old keys (`REMOVED_OLD_KEYS`, `removedKeyIds`) while rotation history stays intact.


## R558 anchor history and manifest preview in the console

The audit panel adds an anchor history block (`data-audit-anchor-panel`) fed by `GET /api/config-audit/anchors`. Each signed checkpoint (`data-audit-anchor-item`) shows its count, head, key id, time, full `prevAnchorHash` (`data-anchor-prev-hash-line`, first anchor `null`) and the audit entry range it covers (`data-anchor-coverage`: entries previous count + 1 to this count). The `Preview anchor manifest` button (`data-audit-anchor-manifest-load`) loads `GET /api/config-audit/anchor/manifest` and renders `data-audit-anchor-manifest-preview` with the signed manifest summary, `anchorsDigest`, chain validity/count/head, key id, each manifest anchor with its previous hash and covered entry range, and an explicit statement of the audit entries covered by the manifest (`data-anchor-manifest-coverage`).


## R559 anchor chain verification in the console

`POST /api/config-audit/anchor/verify` (admin scope + operator role) verifies the audit JSONL hash chain, every signed anchor in the history (signature, `prevAnchorHash` chain link, prefix count and head against the JSONL entries) and the latest `config-audit-anchor.json` file signature/coverage. It returns `{ ok: true, status: 'ok' | 'mismatch', verified, reason, failedIndex, anchorCount, chainCount, chainValid, head, checkedAt }` with mismatch reasons such as `chain-invalid:<reason>`, `anchor-signature-invalid`, `anchor-chain-link`, `anchor-count-mismatch`, `anchor-head-mismatch`, `anchor-file-signature-invalid` or `anchor-file-mismatch`.

Every verification writes a config audit row category `other`, action `verify_anchor`, target `config-audit.anchor`, before `{ anchorCount, chainCount, chainValid, head }` and after `{ status, reason, failedIndex, checkedAt }`. The anchor panel adds a `Verify chain and anchors` button (`data-audit-anchor-verify`) that shows the result (`data-audit-anchor-verify-result`, `data-anchor-verify-status=ok|mismatch`, reason and counts) and refreshes the audit list.


## R560 manifest verification result and automatic mismatch alert

`GET /api/config-audit/anchor/manifest` now runs the same verification as `POST /api/config-audit/anchor/verify` and returns `verification` (`status`, `verified`, `reason`, `failedIndex`, counts, timestamps) plus `alert` (`active`, `reason`, `auditRecorded`); `manifest.verification` also carries the status/reason inside the signed manifest. `GET /api/config-audit/anchors` returns `verification` and `alert` too, so the panel detects a mismatch on load.

When either read detects a mismatch (`status: 'mismatch'`), the server automatically records one config audit row category `other`, action `anchor_mismatch_alert`, target `config-audit.anchor` with before anchor/chain state and after `{ status: 'mismatch', reason, failedIndex, source: 'auto-anchors'|'auto-manifest', checkedAt }`. The alert is deduplicated per mismatch fingerprint (`reason`, `chainValid`, `anchorCount`, `failedIndex`) so repeated panel refreshes do not duplicate rows; a successful verification resets the marker. The audit panel shows `data-audit-anchor-alert` with the reason whenever a verification mismatch is active, and the manifest preview shows `data-anchor-manifest-verify-status=ok|mismatch` with `Manifest verification: ok` or the mismatch reason.


## R561 anchor alert filter, CSV export and reset

`GET /api/config-audit` accepts an exact `action` filter (for example `action=anchor_mismatch_alert`) for both JSON listing and `format=csv|jsonl|xlsx` exports; it combines with `category`, `target`, `actor`, `from` and `to`. Config audit CSV cells now also apply the formula guard (leading `= + - @ tab CR` gets a `'` prefix) before RFC 4180 quoting. The audit panel adds an anchor-alert filter toggle (`data-audit-alert-filter`, `aria-pressed`) that reloads only `category=other&action=anchor_mismatch_alert` entries (`data-config-audit-entry` per row), and an export button (`data-audit-alert-export`) that downloads the same filtered CSV. The Costs forecast filter adds a reset button; see `docs/key-cost-limits.md`.
