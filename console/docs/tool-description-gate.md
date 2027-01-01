# Tool description approval gate (R550, R551 subject kinds)

A new or changed tool, resource, prompt or skill description is a supply-chain
change. R550 introduced the gate for tools; R551 extends the same scanner,
baseline, block code and log-only mode to resources, prompts and installed
skills. Every registered description is scanned at startup and on the fly,
records an alert, and in enforce mode blocks access until an operator
explicitly approves the description after reviewing the full invocation
parameters.

## Scanner

`console/agent-env-mcp-server/src/lib/tool-description-guard.ts` combines:

- the existing poisoning scanner (instruction override, cross-tool calls,
  exfiltration, secret requests, embedded URLs/paths, hidden HTML comments);
- hidden characters from `scanDiscoveryHiddenText` (zero-width, bidi controls,
  Unicode tag characters, variation selectors, controls);
- `detectUntrustedSignals` (multilingual and split-word prompt injection,
  base64-encoded injection, fake chat/tool JSON);
- a homoglyph check for Latin words mixed with Cyrillic/Greek lookalikes or
  confusable characters;
- an obfuscation check for escape-heavy descriptions.

Every description gets a SHA-256 hash and a list of findings
(`class`, `severity`, `reason`).

## Store and lifecycle

`console/agent-env-mcp-server/src/store/tool-description-gate.ts` stores
`$AGENT_ENV_HOME/tool-description-gate.json`:

- the first full catalogue registration seeds the approved baseline (397 clean
  tools at 0.1.76, plus resource, prompt and skill descriptions in R551) and
  sets `bootstrapped: true`; tool keys stay the tool name, other kinds use
  `${kind}:${subject}`;
- a later unseen tool creates a `new` pending record and a `new_tool` alert; a clean new tool is allowed with the alert, a suspicious new tool is blocked;
- a changed description creates a `changed` (or `suspicious`) pending record, a
  `description_changed` alert and a `suspicious_description` alert when findings
  are high severity; it blocks calls until explicit approval;
- a blocked call records the full invocation arguments, session, token, agent
  and time on the pending record; the refusal body
  (`TOOL_DESCRIPTION_APPROVAL_REQUIRED`) also carries the full arguments;
- every pending record carries `subjectKind` and `objectKind` (`tool`,
  `resource`, `prompt` or `skill`) and `subject`; alerts carry the same kind;
- approval records the new hash/description and removes the pending record;
  rejection records the alert and leaves the subject blocked.

Mode:

- `enforce` (default): a pending description blocks every call;
- `log-only`: the call runs, the `log_only_would_block` alert is recorded and
  the structured log line is written (AWS AgentCore observe pattern).

Mode can be set with `PUT /api/tool-description-gate/config` (`{ "mode":
"enforce" | "log-only", "pendingTtlMs"? }`) or overridden with the
`AGENT_ENV_TOOL_DESCRIPTION_GUARD` environment variable. Changes are written to
the configuration audit trail.

## R551 subject kinds and pending TTL

- Tools use the existing `tools/call` gate and `TOOL_DESCRIPTION_APPROVAL_REQUIRED`
  tool error body.
- Resources and prompts are wrapped at `registerResource` / `registerPrompt`:
  the description enters the baseline and `resources/read` or `prompts/get`
  with a changed or suspicious description answers JSON-RPC `-32000` with
  `TOOL_DESCRIPTION_APPROVAL_REQUIRED`, the full arguments and `subjectKind`.
- Installed skills are seeded into the baseline at store startup; `skill_read`,
  `skill_create` (existing skill description change) and skill resource reads
  use the same gate and block a changed skill description.
- Pending TTL: `AGENT_ENV_TOOL_DESCRIPTION_PENDING_TTL_MS` overrides the stored
  `pendingTtlMs` (default seven days, min 1000 ms, max 365 days). `init()`
  removes expired pending entries, never the approved baseline, and writes
  `tool description gate: startup cleanup removed N expired pending record(s)
  ttlMs=...` to the structured log. `PUT /api/tool-description-gate/config`
  with `pendingTtlMs` prunes immediately and records the change in the config
  audit trail.

## API and console

| Method and path | Purpose |
| --- | --- |
| `GET /api/tool-description-gate` | Status: mode, approved count, pending descriptions with findings and full `invocation.arguments`, recent alerts. |
| `POST /api/tool-description-gate/approve` | Body `{ tool, kind?, note? }`; approves the pending description (`kind`: tool, resource, prompt or skill). |
| `POST /api/tool-description-gate/reject` | Body `{ tool, kind?, note? }`; rejects the pending description. |
| `PUT /api/tool-description-gate/config` | Body `{ mode?, pendingTtlMs? }`; switches enforce / log-only and sets pending TTL. |
| `POST /api/tool-description-gate/approve-all` | Body `{ kind?: tool|resource|prompt|skill, note? }`; approves every matching pending record in one call. |
| `POST /api/tool-description-gate/unapprove` | Body `{ tool, kind?, note? }`; removes an approved description, creates a changed pending record and blocks until re-approved. |

`console/src/components/ConfigAuditPanel.tsx` (lazy, in the Approvals and
policies view) shows pending descriptions, findings, the new and previous
description, the full invocation parameters in a readable JSON block, approve
and reject buttons, alerts and the mode toggle.

## R552 bulk approval and description diff

- `POST /api/tool-description-gate/approve-all` accepts an optional `kind`
  filter (`tool`, `resource`, `prompt`, `skill`) and `note`. It approves every
  matching pending record, returns `approvedCount`, `filters` and updated
  status, and writes one `trusted_description` config-audit row with
  `action: approve_all`, `before.pendingCount`, `after.approvedCount`,
  `after.filters.kind` and the approved types. A filter that matches no pending
  record returns `approvedCount: 0` and still records the count and filter.
- The pending queue has a kind filter and an `Approve all` button with the
  matching count. A rejected / already approved record answers 404
  `no-pending-description`.
- `src/components/DescriptionDiff.tsx` and `src/lib/description-diff.ts` render
  the old trusted description beside the new pending description, mark removed
  and added words and replace hidden characters with visible labels such as
  `[ZWSP U+200B]`, `[RLO U+202E]` and `[TAG U+E0041]` in red.

## R553 review-before-approve modal and unapprove

- The approve-all button opens a modal (`data-approve-all-modal`) listing every
  pending record matching the kind filter with its `DescriptionDiff` old/new
  preview. The confirm button (`data-approve-all-confirm`) stays disabled until
  the operator ticks the review checkbox (`data-approve-all-reviewed`), then
  calls the same `POST /api/tool-description-gate/approve-all` endpoint.
- `POST /api/tool-description-gate/unapprove` removes an approved entry (baseline
  or operator approval), creates a pending `changed` record with the same
  description/hash, emits an `unapproved` alert and returns the pending record
  and status. The next tool call, resource read, prompt get or skill read is
  blocked with `TOOL_DESCRIPTION_APPROVAL_REQUIRED` until approved again. An
  unknown or unapproved subject answers 404 `no-approved-description` and is
  not written to audit. A successful unapprove writes one
  `trusted_description` audit row `action: unapprove` with the removed source,
  hash, description and actor and `after: { approved: false, pendingKind:
  changed }`.

## R581 definition metadata digest (flag `MCP_TOOL_GATE_METADATA=on`)

With `MCP_TOOL_GATE_METADATA=on` (alias `AGENT_ENV_TOOL_DESCRIPTION_METADATA`; default off) the approval hash covers the whole registered tool definition, not only the description text:

- `description` (normalized line endings and trim, as before);
- `title`;
- `annotations` (all present fields, including `readOnlyHint`, `destructiveHint`, `idempotentHint`, `openWorldHint`);
- `inputSchema` (the JSON schema the catalogue exposes, after `toSafeJsonSchema` and strict object normalization);
- `outputSchema` (the effective output JSON schema when present).

The digest uses a canonical JSON form (sorted object keys, undefined fields omitted, arrays in order), so a harmless key reorder, whitespace in the description or empty/omitted annotations produce the same digest and do not block. A change to any of the five fields alone creates a `changed` pending record with `changedFields` naming the changed field (for example `inputSchema`) and blocks calls until an operator approves. Approving stores `metadataHash`, `metadataParts` and `descriptionHash`; unapprove, expire and restore keep those fields so the diff and restore stay accurate.

Resources, prompts and skills keep the old description-only hash even when the flag is on. Without the flag the behavior is byte-identical to R550-R557 (tool metadata is ignored).

**Legacy migration:** when the flag is first enabled against an existing gate file, an approved tool whose old `hash` matches the current description hash is migrated in place on its first registration to the metadata digest: `hash`/`metadataHash` are set, `descriptionHash` is kept, a `metadataMigrations` counter increments once and no pending block or alert is created. The migration is idempotent in the same process and across restarts; old approved entries therefore do not block startup. Turning the flag off again trusts entries by `descriptionHash`, so a metadata-mode approval does not start blocking old clients.

Tests: `tests/r581-gate-metadata.test.ts` covers flag-off compatibility, input-schema-only block, title/annotations/output-schema blocks, canonical no-op changes, one-time migration and restart idempotence. Proof: `console/docs/proof/R581-audit.md`.

## R582 metadata poisoning scan (second gate direction)

`scanToolDefinitionMetadata` in `console/agent-env-mcp-server/src/lib/tool-description-guard.ts` scans bounded text from the tool `description`, `title`, string annotation values and `description`/`title` fields inside `inputSchema`/`outputSchema` (limits: 80 fields, 2,000 characters per field, depth 8; deduplicated findings capped at 20):

- hidden characters and untrusted signals in any metadata field -> `hidden-text` / `prompt-injection` / `obfuscation` findings with severity `high` and `suspicious: true`;
- annotation contradictions (`readOnlyHint=true` with `destructiveHint=true`, `readOnlyHint=true` with state-changing verbs, `destructiveHint=false` with destructive verbs) -> `annotation-contradiction` severity `medium`;
- title/description cue contradictions -> `title-description-mismatch` severity `medium`.

Each finding carries the `field` path (for example `title`, `inputSchema.properties.key.description`, `annotations`). The existing description scan still runs; the gate combines both finding sets, stores `metadataScan` on approved/pending records and decisions, and copies it through approve, unapprove, expire and restore. `GET /api/tool-description-gate` status adds an aggregate `metadataScan` block (`toolsScanned`, `toolsWithFindings`, `findingCount`, `classes`, up to 100 sorted `findings` with subject/field/class/severity/reason), and the ConfigAuditPanel renders it under `data-gate-metadata-scan`.

**Metering (no new blocking):** the gate result is copied into per-request storage as `toolGate`; trace `meta.toolDescriptionGate.metadataScan` (compact: suspicious, fieldsScanned, classes, first 10 findings), refusal payload `metadataScan`, structured log line `toolDescriptionGate`, and `/api/observability/tools` (`toolDescriptionGate.metadataScan`) expose the scan. Metadata findings do not add a new block path outside the existing approval gate: they are advisory findings on pending/approved records, and an approved tool is allowed even when it has medium or high findings. Hashing/flag behavior from R581 is unchanged.

Baseline on the 400-tool snapshot: `suspicious: 0`; 10 advisory findings (8 `annotation-contradiction`, 2 `title-description-mismatch`) on existing definitions. Tests: `console/tests/r582-metadata-scan.test.ts`; proof: `console/docs/proof/R582-audit.md`.


Tests: `tests/tool-description-gate.test.ts` (R550),
`tests/r551-subject-gate.test.ts` (subject kinds, pending TTL cleanup, resource,
prompt and skill blocks and approvals), `tests/r552-gate-approve-all.test.ts`
(kind filter approve all, empty filter, reject after approve all, hidden-char diff)
and `tests/r553-gate-unapprove-preview.test.ts` (unapprove blocks, unknown 404,
audit row, preview modal with disabled confirm in real Chromium when available).
Proof: `console/docs/proof/r550-audit.md`, `console/docs/proof/r551-audit.md`,
`console/docs/proof/r552-audit.md` and `console/docs/proof/r553-audit.md`.

## R554 bulk unapprove and approval history

`GET /api/tool-description-gate/approved` lists approved subjects. `POST /api/tool-description-gate/unapprove-batch` accepts `{ items: [{ tool, kind? }], note? }` (1–500 items), returns `{ unapprovedCount, skippedCount, unapproved, skipped }`, turns existing approved subjects into pending `changed` entries (blocking calls until re-approved) and writes one config audit row: category `trusted_description`, action `unapprove_batch`, target `tool-description-gate.approved`, before `{ selectedCount, items }`, after `{ unapprovedCount, skippedCount, unapproved, skipped }`. Missing subjects are reported in `skipped` with `no-approved-description` and do not fail the batch. The console panel shows approved checkboxes, a single confirmation modal, the unapproved/skipped result, and an approval/unapproval history (`data-gate-history`) with kind and action filters (`approve`, `reject`, `approve_all`, `unapprove`, `unapprove_batch`).

## R555 approval expiry and one-click restore

`POST /api/tool-description-gate/approve` accepts optional `expiresAt` (future ISO timestamp; invalid or past values return 400 `invalid-tool-description-expires-at`). An approval without `expiresAt` never expires and behaves as before. When the deadline passes, the entry leaves `approved`, returns to `pending` as `changed` (blocking calls), records an `expired` gate alert and writes one config audit row category `trusted_description`, action `expire`, actor `system:tool-description-expiry`, target subject (prefixed with kind when not `tool`) with before `{ hash, description, source, subjectKind, approvedAt, approvedBy, expiresAt }` and after `{ approved: false, pendingKind: 'changed', expiresAt, expiredAt }`. The expiry audit is not repeated.

`POST /api/tool-description-gate/restore` accepts `{ tool, kind?, note? }`, restores the pending subject from its previous approved hash/description in one call, removes the pending entry, writes a gate alert `restored` and audit category `trusted_description`, action `restore` with pending before values and approved after values (`source: 'restore'`, `expiresAt: null`). The restored tool is unblocked. The console panel has a datetime input `data-gate-expiry` for approval validity and a `Restore` button (`data-gate-restore`) on pending entries that have a previous description.

## R556 expiry editing, bulk restore and expiringSoon filter

`PATCH /api/tool-description-gate/approved/expiry` (alias `PATCH /api/tool-description-gate/expiry`) accepts `{ tool, kind?, expiresAt: ISO|null, note? }`. It changes only the deadline of an approved entry: hash, description, source and approved state stay the same, no pending record is created, invalid/past timestamps return 400 `invalid-tool-description-expires-at` and unknown subjects 404 `no-approved-description`. Each successful edit (extend, shorten, clear or set) writes config audit category `trusted_description`, action `extend`, target subject with before `{ expiresAt, state: 'approved', hash }`, after `{ expiresAt, state: 'approved', hash, direction: 'extended'|'shortened'|'cleared'|'set' }`.

`POST /api/tool-description-gate/restore-batch` accepts `{ items: [{ tool, kind? }], note? }` (1–500 items), restores each pending subject from its previous approval, and returns `{ ok, restoredCount, failedCount, restored: [{ tool, kind, hash }], failed: [{ tool, kind, error }] }`. Partial failures are reported per item without failing the request. Each restored item writes a `trusted_description/restore` audit row (`after.batch: true`) and one `restore_batch` audit row records selected/restored/failed details.

`GET /api/tool-description-gate/approved?filter=expiringSoon&days=7` (aliases `windowDays`, `expiringSoonDays`, `expiringSoon=<days>`) returns only approved entries with `expiresAt` within the next `days` days (1–3650, default 7; invalid value returns 400 `invalid-expiry-window-days`), with response fields `filter`, `windowDays`, `count`. Entries without `expiresAt` are excluded from the expiring filter. The panel has per-entry expiry editing (`data-approved-expiry-input`/`data-approved-expiry-save`), the expiringSoon checkbox and days input (`data-approved-expiring-filter`, `data-approved-expiring-days`), and pending restore checkboxes with a bulk restore button (`data-pending-restore-checkbox`, `data-restore-selected`, result `data-restore-batch-feedback`).


## R557 default expiry, templates, expiry notices and filtered bulk restore

`PUT /api/tool-description-gate/config` accepts `defaultExpiryDays` (`1..3650` or `null`, default `null`), `expiryTemplates` (1-12 integers `1..3650`, default `[7, 30]`) and `expiryNoticeHours` (`1..8760`, default `24`); invalid values return 400 `invalid-tool-description-guard-config`. The gate status and config response expose `defaultExpiryDays`, `expiryTemplates` and `expiryNoticeLeadMs`, and the change writes a config audit row category `flag`, action `update`, target `tool-description-gate.expiry-policy` with before/after values. `POST /api/tool-description-gate/approve` without `expiresAt` uses the default expiry when configured; an explicit `expiresAt: null` still means no expiry.

Before an approved entry expires, `reconcileGateExpiry` records one `approval.expiring` event per entry and expiry (`{ tool, subject, subjectKind, hash, expiresAt, msRemaining }`) in the event store, visible in `/api/operator-alerts`; repeated reconciles do not duplicate it and entries without expiry get none. A new expiry or re-approval resets the marker. `POST /api/tool-description-gate/restore-batch` accepts `{ filter: 'expiringSoon', days?, items?, note? }` (`days` default 7, 400 `invalid-expiry-window-days`), unioning filter-selected pending entries that have `expiresAt` inside the window with explicit items; entries outside the window stay pending and results report restored/failed per item. The panel adds `data-gate-expiry-template` (default/no-expiry/configured day templates filling the expiry input), `data-restore-expiring` (enabled with the expiringSoon filter) and shows the pending entry expiry.

## R589 definition hash gate

- Every tool definition (name, description, title, input/output schema, annotations) is hashed with the shared canonical SHA-256 `mcp-aio/tool-definition-hash/v1`; key order and whitespace do not change the digest.
- The gate is always on for tools: a call with a hash different from the approved hash fails closed with `TOOL_DESCRIPTION_APPROVAL_REQUIRED`, readable hash mismatch message, `definitionHash`, `approvedHash` and `changedFields`, and writes a `trusted_description` / `call_blocked` row to config audit. Unchanged tools pass without a prompt; no limits change.
- The console approval panel shows the hash (short, full in tooltip), changed fields, poisoning scan result, surface-pin result and the diff; approving a changed tool description requires explicit confirmation (`confirm: true` or `confirmHash`), otherwise the API answers 400 `confirmation-required`.
