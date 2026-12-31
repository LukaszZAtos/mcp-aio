# Round 43 task queue - R584 delivered, R585-R586 updated (31 December 2026)

**Date:** 2026-12-31 (updated at the end of round R584).
**Basis:** [round43-2026-12-30.md](round43-2026-12-30.md), OWASP MCP Top 10, MCP-AIO state on `main`.
**Rule:** do not implement unmerged SEP drafts. Version stays 0.1.76. Each round keeps the normal gates and proof.

## What round R581 delivered (old R581 + old R582 from this queue)

The round nested both security/cost items from the queue and renumbered the remaining queue R582-R586:

- **Old R581 -> delivered: tool definition approval gate v2.** Flag `MCP_TOOL_GATE_METADATA=on` (default off) hashes description + title + annotations + input/output schemas with canonical JSON; a change to any field blocks with `changedFields`; legacy description-hash approvals migrate once and idempotently without blocking startup; flag off keeps old behavior. Tests: `console/tests/r581-gate-metadata.test.ts`. Docs: [tool-description-gate.md](../tool-description-gate.md).
- **Old R582 -> delivered: default per-key budget policy.** Built-in hard-cutoff policy for new keys (`day`, 1,000 calls, 1,000,000 tokens, USD 10, warning 80%, enforce), operator policy API `GET/PUT/DELETE /api/token-budgets/defaults`, per-key opt-out (`budget: null` or `useDefaultBudget: false`), global disable, existing keys unchanged, visible in `/api/token-budgets`, `keyCostLimits`, `_meta.tokenBudget` and the Costs `Default key budget` panel. Tests: `console/tests/r581-default-budget-policy.test.ts`. Docs: [key-cost-limits.md](../key-cost-limits.md).

**Findings that changed the queue:** (1) R581 hashes metadata but the poisoning scanner still scans only the description text, and the console approval UI still shows only the description diff; (2) the budget policy is configurable in Costs and opt-out is API-only, while the Access view's new-key form does not show the policy hint or an opt-out checkbox yet; (3) existing tests that assumed an unbudgeted new key keep that behavior via explicit opt-out (updated `token-budget.test.ts`). No draft SEP was implemented.

## What round R582 delivered

- **Old R582 -> delivered: conformance A-F scorecard.** Deterministic A-F score from the pinned saved summary (`console/docs/mcp-conformance-summary.json`, suite 0.2.0, SHA-256 `4c126d3c...e1b6`, audit 2026-12-19): named weights (server 2026-07-28 50, server 2025-11-25 25, authorization 15, baseline integrity 10), thresholds (A >= 95, B >= 85, C >= 70, D >= 60, F < 60), baseline penalties (unexpected 25, stale 15), a gap list with requirement, code location and action, `notMeasured` for optional extensions, schema/count/pin validation. Current pinned result **A / 99.7**. Used by CLI/JSON (`console/scripts/mcp-conformance-score.mts`, `console/docs/mcp-conformance-score.json`), `GET /api/conformance/score` and the Quality view panel. No new CI job; D15 stays open. Tests: `console/tests/r582-conformance-score.test.ts`.
- **Old R585 scan half -> delivered early: metadata poisoning scan.** `scanToolDefinitionMetadata` scans bounded description/title/annotation/schema metadata for hidden chars, prompt injection/obfuscation and title/description/annotation contradictions with field paths; gate status/decisions store `metadataScan`, the ConfigAuditPanel shows the scan summary/findings (`data-gate-metadata-scan`) and metering exposes it in traces, structured logs, refusal payload and `/api/observability/tools`; advisory only, no new block path outside the existing gate. Baseline 399-tool snapshot: 0 suspicious, 10 advisory findings. Tests: `console/tests/r582-metadata-scan.test.ts`.

**Findings that changed the queue:** metadata scanning is now delivered, so R585 is narrowed to the metadata diff UI (changed field/part diff and scanned excerpts in the approval panel) and follow-up tuning of contradiction heuristics; the public site demo, metadata diff UI and Access-view policy UI remain R584, R585 and R586. No draft SEP was implemented.

## What round R583 delivered

- **Old R583 -> delivered: header-keyed metering and export.** Every tool trace records `mcpMethod`/`mcpName` from `Mcp-Method`/`Mcp-Name` with `body-fallback` for legacy headerless clients and `header-mismatch` keeping original header values while log-only requests still execute. Existing token-budget charges add bounded `byMethod`/`byName` buckets without changing limits or blocking. `GET /api/metering/headers` (alias `/api/mcp/headers/metering`) returns rows, per-method/per-name aggregates, separate mismatch count (`traced` + `rejected` without double counting log-only mismatches), bound of 500 groups and JSON/CSV export with method/name filters, row limit 1,000/max 5,000 and export version `1` (`X-MCP-AIO-Export-Version`, JSON `exportVersion`, CSV `export_version`). Costs view adds a `HeaderMeteringPanel` with Method and Tool name columns, filters, CSV/JSON export, mismatch badge and Polish plural forms. Tests: `console/tests/r583-header-metering.test.ts` (4 scenarios); docs: `console/docs/header-metering.md`.

**Findings that changed the queue:** mismatch mode remains log-only/existing 400 behavior; no new blocking path was added. R584 delivered the public site demo; R585-R586 keep the metadata diff UI/metadata scan follow-up and the Access-view budget policy. No draft SEP was implemented.

## What round R584 delivered

- **Delivered: public site demo of dry-run and description/metadata approval.** Lazy product-page section `#demo` (`src/sections/Demo.tsx`) with pure browser logic in `src/demo-data.ts`: tool selection (`memory_list`, `file_write`, `http_request`), editable JSON arguments, schema validation (JSON, required, type, length, bounds, pattern, enum, undeclared fields), dry-run response preview (`dryRun: true`, `executed: false`, `network: false`, `sideEffects: false`), and the R581/R582 description/metadata gate. A changed definition hash blocks with `changedFields` (`description`, `annotations`, `inputSchema` for `memory_list`) until the simulated approval button stores the candidate hash in component state (this tab only, nothing saved); the metadata scan shows suspicious hidden-character/injection findings and advisory contradictions, staying advisory as on the server. No network, no account, no cost and no side effects; deterministic local FNV-1a demo digest (not a production security hash). Six-language copy under `demo` in `src/i18n/copy/lazy-en.ts`, `lazy-pl.ts`, `lazy-de.ts`, `lazy-es.ts`, `lazy-fr.ts` and `lazy-uk.ts`; Polish uses non-breaking spaces, Polish quotes and plural forms for changed fields, scan findings and character counts. Tests: `console/tests/r584-public-demo.test.ts` (4 checks, in the console plan). Docs: [public-demo.md](../public-demo.md); proof `console/docs/proof/R584-audit.md`.

**Findings that changed the queue:** R584 adds no new route, backend, dependency or console key; the fixture is deterministic client-side demo data derived from the R581/R582 gate semantics (canonical definition hash, changed fields, advisory metadata scan), so the queue stays at R585-R586. No draft SEP was implemented.

## Queue R585-R586

| Round | Task | Class | Priority | Why now | Depends on |
| --- | --- | --- | --- | --- | --- |
| **R585** | Metadata diff UI in the console gate panel (changed fields/parts, scanned excerpts) | `guard/test` | P1 security/UX | R582 delivers the metadata scan findings, status aggregate and UI finding list, but the approval panel still shows only the description diff; operators need field-level metadata diff (`changedFields`, metadata parts/hash) and scanned metadata excerpts before approving. | R581/R582/R583 (done) |
| **R586** | Default budget policy in the Access view (hint, per-key opt-out control, policy history) | `metadata/adopt` | P2 user-visible | The Costs panel and API exist, but admins creating a key in Access do not see that the default policy applies or have an opt-out checkbox; add the hint, `useDefaultBudget` control, applied-budget feedback and a small policy change history from config audit. | R581 (done) |

Skill marketplace polish and a separate site demo of the marketplace stay candidates for a later round unless the owner promotes them above R586.

## R582 - Conformance A-F scorecard (delivered)

Delivered in R582 (see the delivered section above and `console/docs/mcp-conformance.md`). Current pinned summary scores **A / 99.7**; `console/docs/proof/R582-audit.md` records the gates. D15 (CI job) remains open.

## R583 - Header-keyed metering and export (delivered)

Delivered in R583 (see the delivered section above and `console/docs/header-metering.md`). `console/docs/proof/R583-audit.md` records the gates.

## R584 - Public site demo: dry-run and description/metadata gate (delivered)

Delivered in R584 (see the delivered section above and `console/docs/public-demo.md`). `console/docs/proof/R584-audit.md` records the gates, screenshots, deploy and live check.

## R585 - Metadata diff UI in the console gate panel

**Evidence:** R582 adds `scanToolDefinitionMetadata` (hidden chars, injection/obfuscation, annotation/title contradictions) with field paths, stores `metadataScan` on pending/approved records and decisions, and renders the scan summary/findings in `ConfigAuditPanel` under `data-gate-metadata-scan`. R581 already stores `changedFields` and `metadataParts` on pending/approved records. The remaining gap: `DescriptionDiff` and the approval panel still show only the description text, not which metadata fields changed, the prior/current field digests, or scanned metadata excerpts.

**Scope:** show `changedFields`, per-field digest change (description/title/annotations/inputSchema/outputSchema) and bounded scanned metadata excerpts in the approval panel with six-language labels; keep the R582 scan findings visible; add a host tool with the same description and a poisoned schema description test proving the pending record shows `changedFields` including `inputSchema` and the finding field; tune contradiction heuristics only with snapshot regression counts; no `tools/list` byte change and no new blocking path.

**Acceptance:** UI SSR renders metadata diff in six languages; host tool with same description but poisoned schema description blocks via the existing gate with findings and `changedFields` includes `inputSchema`; clean schemas produce no findings; performance bounded on 399 tools; existing R581/R582 tests green; proof `console/docs/proof/R585-*.md`.

## R586 - Default budget policy in the Access view and policy history

**Evidence:** R581 adds Costs `Default key budget` panel, `/api/token-budgets/defaults`, per-key API opt-out and config audit rows. `AccessSecretsView.tsx` still posts `{ label, role, scopes, mcpProfile, defaultSessionId }` with no policy hint, no opt-out checkbox and no applied-budget feedback; `/api/access` does not return default policy info.

**Scope:** include a compact default policy summary in `GET /api/access` (or fetch `/api/token-budgets/defaults` for admins), show a hint under the new-key form when a policy is active, add a `Use default budget` checkbox defaulting to on (unchecked sends `useDefaultBudget:false`), show applied budget in the minted-key notice, and show policy change history from config audit (`target token-budgets.defaults`). Six-language labels, no new backend store/dependency, existing token API unchanged.

**Acceptance:** SSR/source test for hint/checkbox/applied budget; API test that unchecked checkbox body opts out; admins see policy history while non-admins do not; i18n gate 0 gaps; existing Access tests green; proof `console/docs/proof/R586-*.md`.

## Explicitly not in R585-R586

- No wire implementation of SEP-3498, SEP-3371, SEP-3543, SEP-3676 or SEP-2598 before Final/merge; SEP-2792 stays behind `MCP_USER_LANGUAGE=on`.
- No new CI conformance job without D15; no publish/tag/version bump; no dependency upgrade without dedicated review and proof.
- Owner decisions stay separate: publish 0.1.76, migrate `@cloudflare/vite-plugin` 1.72.4 -> 2.2.3, D15, SEP-2792 default.
