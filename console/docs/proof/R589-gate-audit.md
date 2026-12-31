# R589 audit — tool definition hash gate and approval panel

Date: 2026-12-31. Status: in progress (final commit/CI/deploy/live records are added after the push).

## What changed

- **Shared canonical definition hash (R589-001)**: `console/agent-env-mcp-server/src/lib/tool-definition-hash.ts` and `console/src/lib/tool-definition-hash.ts` implement the same pure SHA-256 `mcp-aio/tool-definition-hash/v1` over `name`, `description`, `title`, `inputSchema`, `outputSchema` and `annotations`. Object keys are sorted recursively and whitespace in strings is normalized (CRLF/LF, runs collapsed, trimmed); key order and whitespace do not change the hash. Per-field digests drive `changedFields` (`name`, `description`, `title`, `annotations`, `inputSchema`, `outputSchema`).
- **Server fail-closed gate (R589-002)**: the definition hash gate is always on for tools (`metadataMode = subjectKind === 'tool'`). `inspectSubject` rejects a call whose hash differs from the approved hash with `TOOL_DESCRIPTION_APPROVAL_REQUIRED`, message `definition hash <short> does not match approved <short> (changed fields)`, and refusal fields `definitionHash`, `approvedHash`, `changedFields`. Every blocked call writes a `trusted_description` / `call_blocked` row to config audit (before approved hash, after hash/reason/mode/changed fields/findings). Unchanged tools pass with reason `trusted` and no prompt. Limits and tool count are unchanged (399 tools, 53 groups). Genuine R581 metadata digests and description-only legacy approvals migrate once only when their stored definition matches; any other mismatch blocks.
- **Approval panel (R589-003)**: `ConfigAuditPanel.tsx` shows each pending tool's short definition hash with full hash in the `title` tooltip, changed-field chips, poisoning scan result (`clean` / `suspicious` with classes), surface-pin result (configured digest short with full digest tooltip; missing/mismatch states), the existing description diff, and an explicit confirmation checkbox required before the Approve button enables for a changed description. The approved list also shows the short hash with full tooltip. `GET /api/tool-description-gate` adds `surfacePin: { configured, ok, digest, toolCount, checkedAt }` from `surface-pin.json`; `POST /api/tool-description-gate/approve` requires `confirm: true` or `confirmHash` matching the pending hash for a changed tool description (400 `confirmation-required` otherwise) and records `changedFields`, `metadataScan`, `confirmed`, `definitionHash` in audit.
- **Six languages (R589-004)**: 13 new `r589.gate.*` keys in `console/scripts/i18n-base.json` and `part-r589-definition-hash.json` for de/es/fr/uk; `i18n-build` reports 9,050 keys (2,813 hand-written, 6,229 extracted; de/es/uk/fr 9,042/9,042; 0 gaps; PL split core 530, 51 view chunks, rest 378). Compact retro-terminal monospace badges and scan block.
- **Tests (R589-005)**: new `console/tests/r589-tool-definition-hash.test.ts` added to the console plan/shard 4 (167 commands) covers server/console hash parity, key-order/whitespace invariance, description/schema/annotation invalidation, unchanged pass, explicit confirmation, real-server rejection reason and `call_blocked` audit row. Existing `r581-gate-metadata.test.ts` updated to the default-on definition gate and `tool-description-gate.test.ts` updated for explicit confirmation.
- **Root site copy**: `LANGUAGE_KEYS` and the six catalogue cards, shell/lazy copy and `src/i18n/structured-data.generated.ts` updated to 9,050 keys.

## Screenshots (real console, production build, phosphor theme, 1440x1150)

- `console/docs/proof/r589-gate-pl.png`: Polish pending `memory_get` shows `Hash definicji: e028bd2ee67d… <- 5b010846e4d0…`, changed fields `description`, `inputSchema`, `Skan poisoning: czysty`, `Surface pin: zgodny fa413e2f3a…`, the diff, the unchecked confirmation checkbox and disabled Approve button; the surface-pin card shows `fa413e2f3a06517a… · 399 narzędzi`.
- `console/docs/proof/r589-gate-en.png`: English panel with `Definition hash: e028bd2ee67d…`, `Changed fields: description inputSchema`, `Poisoning scan: clean`, `Surface pin: ok`, unchecked confirmation checkbox and disabled Approve.
- `console/docs/proof/r589-gate-de.png`: German panel with `Definition-Hash: e028bd2ee67d…`, `Geänderte Felder: description inputSchema`, `Poisoning-Scan: sauber`, `Oberflächen-Pin: konform` and the German confirmation checkbox.

## Gates

- Pending final gate record.

## Commits, CI, deploy and live check

- Pending.
