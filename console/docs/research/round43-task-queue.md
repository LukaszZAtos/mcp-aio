# Round 43 task queue - R586 delivered, R587-R589 updated (31 December 2026)

**Date:** 2026-12-31 (updated at the end of round R586).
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

**Findings that changed the queue:** R584 adds no new route, backend, dependency or console key; the fixture is deterministic client-side demo data derived from the R581/R582 gate semantics (canonical definition hash, changed fields, advisory metadata scan), so the queue moved to R585-R586. No draft SEP was implemented.

## What round R585 delivered

- **Delivered: public demo metadata diff preview.** The product-page `#demo` demo now shows a field-level definition metadata diff before approval. `diffDefinitionFields` in `src/demo-data.ts` returns only changed fields (`title`, `description`, `annotations`, `inputSchema`, `outputSchema`) as `{ field, before, after }`; the gate status is computed from this diff via `gateFromDiff` (empty diff allows, a non-empty diff blocks until the candidate hash is approved), and `runDemoDryRun` carries the same `diff`. `#demo` (`src/sections/Demo.tsx`) renders a compact monospace diff list with the field name, before/after values, wrapped long values, a localized counter with Polish plural forms (`1 zmienione pole`, `2 zmienione pola`, `5 zmienionych pól`), and an empty-diff state for clean tools. No network, account, storage, dependency, route or console key. Four diff copy keys (`diffTitle`, `diffBefore`, `diffAfter`, `diffNoChange`) in all six languages. Tests: `console/tests/r585-demo-metadata-diff.test.ts` (4 checks, console plan 164 commands); docs [public-demo.md](../public-demo.md); proof `console/docs/proof/R585-audit.md`; screenshots PL/EN/DE.

**Findings that changed the queue:** R585 delivers the metadata diff preview in the public demo (the product-page scope requested for this round). The console approval-panel field diff and metadata scan follow-up from the original R585 wording remain a candidate improvement beyond R586. R586 keeps the Access-view budget policy. No draft SEP was implemented.

## What round R586 delivered

- **Delivered: default budget policy in the Access view and policy history.** `GET /api/access` now returns `defaultBudgetPolicy: { policy, source, enabled }` from `stores.tokens.getDefaultBudgetPolicy()` with no new route, store or dependency. `AccessSecretsView.tsx` shows the active policy hint (limits, period and a localized link to the Costs view; disabled-policy hint otherwise), a `Use default budget` checkbox (`data-r586-use-default`, checked by default) that previews the granted budget, and own budget fields (`data-r586-own-budget`: period, calls, tokens, USD, warning %, mode) when unchecked. Checked posts no `budget`/`useDefaultBudget` fields; unchecked posts `useDefaultBudget:false` and a `budget` object only when at least one limit is filled (empty limits mean an unbudgeted key); invalid limits show localized errors before the request. The minted-key banner reports `data-minted-budget-source` (`default`, `own` or `none`) with the applied limits and period. A compact retro-terminal policy history panel (`data-r586-policy-history`) reads `/api/config-audit?target=token-budgets.defaults&limit=20` and lists date (`<time>`), author, action and resulting policy with a Polish pluralized counter; non-admins receive 403 and see no history panel. 36 new keys in `scripts/i18n-base.json` and the four `part-r586-access-budget.json` files (9,029 keys, 0 gaps) with Polish typography/NBSP and plurals (`1 zmiana`, `2 zmiany`, `5 zmian`, `22 zmiany`). Tests: `console/tests/r586-access-default-budget.test.ts` (real-server HTTP + rendered Access view in JSDOM + six languages; plan/shard 4, 166 commands after the parallel header test). Proof: `console/docs/proof/R586-budget-audit.md`; screenshots PL/EN/DE.

**Findings that changed the queue:** R586 closes the Access-view policy gap from R581; the policy summary now travels with `/api/access`, while policy history stays admin-only in config audit. The next planned rounds are protocol/readiness follow-up (R587 SEP-2792), the console tool definition hash gate (R588) and header metering follow-up (R589). No draft SEP was implemented.

## Queue R587-R589

| Round | Task | Class | Priority | Why now | Depends on |
| --- | --- | --- | --- | --- | --- |
| **R587** | SEP-2792 per-request user language follow-up behind `MCP_USER_LANGUAGE=on` | `protocol/readiness` | P1 readiness | The flag-gated subset ships and stays default off until SEP-2792 is Final/merged and the owner approves; then finish the Final-only mismatch/cache semantics and coverage behind the same flag with tests. | SEP-2792 Final/merge (owner decision) |
| **R588** | Tool definition hash gate in the console approval panel | `metadata/adopt` | P2 user-visible | R581/R582/R585 cover canonical definition hashing, the metadata scan and the public diff preview; the console approval panel should show the canonical definition hash, changed-fields diff and scan findings for the subject being approved without weakening the existing gate. | R581, R582, R585 (done) |
| **R589** | Header metering follow-up | `observability` | P2 | R583 meters `Mcp-Method`/`Mcp-Name` with body fallback, mismatch counter and export; the next step is clearer mismatch policy/settings (log-only vs 400) and per-method/per-name budget or alert visibility without changing existing limits or blocking. | R583 (done) |

Skill marketplace polish, a separate site demo of the marketplace and the console approval-panel metadata diff remain candidates for a later round unless the owner promotes them above the R587-R589 queue.

## R582 - Conformance A-F scorecard (delivered)

Delivered in R582 (see the delivered section above and `console/docs/mcp-conformance.md`). Current pinned summary scores **A / 99.7**; `console/docs/proof/R582-audit.md` records the gates. D15 (CI job) remains open.

## R583 - Header-keyed metering and export (delivered)

Delivered in R583 (see the delivered section above and `console/docs/header-metering.md`). `console/docs/proof/R583-audit.md` records the gates.

## R584 - Public site demo: dry-run and description/metadata gate (delivered)

Delivered in R584 (see the delivered section above and `console/docs/public-demo.md`). `console/docs/proof/R584-audit.md` records the gates, screenshots, deploy and live check.

## R585 - Public demo metadata diff preview (delivered)

Delivered in R585 (see the delivered section above and `console/docs/public-demo.md`): field-level `{ field, before, after }` diff in `#demo`, gate status computed from the diff, wrapped compact monospace diff list, Polish plural counter and four new copy keys in six languages. `console/docs/proof/R585-audit.md` records the gates, screenshots, deploy and live check. The console approval-panel field diff and metadata scan follow-up remain a candidate improvement beyond R586.

## R586 - Default budget policy in the Access view and policy history (delivered)

Delivered in R586 (see the delivered section above): `/api/access` policy summary, Access view hint with Costs link, `Use default budget` checkbox with own budget fields, minted-key budget source notice, admin-only config-audit policy history, 36 keys in six languages and `console/tests/r586-access-default-budget.test.ts` (plan 166 commands after the parallel header test). `console/docs/proof/R586-budget-audit.md` records the gates, screenshots, deploy and live check.

## Explicitly not in R586-R589

- No wire implementation of SEP-3498, SEP-3371, SEP-3543, SEP-3676 or SEP-2598 before Final/merge; SEP-2792 stays behind `MCP_USER_LANGUAGE=on`.
- No new CI conformance job without D15; no publish/tag/version bump; no dependency upgrade without dedicated review and proof.
- Owner decisions stay separate: publish 0.1.76, migrate `@cloudflare/vite-plugin` 1.72.4 -> 2.2.3, D15, SEP-2792 default.
