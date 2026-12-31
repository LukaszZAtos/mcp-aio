# Round 43 task queue - R582 delivered, R583-R586 updated (31 December 2026)

**Date:** 2026-12-31 (updated at the end of round R582).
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

**Findings that changed the queue:** metadata scanning is now delivered, so R585 is narrowed to the metadata diff UI (changed field/part diff and scanned excerpts in the approval panel) and follow-up tuning of contradiction heuristics; header-keyed metering, the public site demo and Access-view policy UI remain R583, R584 and R586. No draft SEP was implemented.

## Queue R583-R586

| Round | Task | Class | Priority | Why now | Depends on |
| --- | --- | --- | --- | --- | --- |
| **R583** | Metering and export keyed by `Mcp-Method` / `Mcp-Name` headers | `guard/test` | P1 observability/cost | Logs/traces capture both headers and mismatch compliance; rate/token metering keeps the JSON-RPC body tool name and does not aggregate cost by header values. | R581 default budgets, R582 gate metering (done) |
| **R584** | Public site demo of dry-run and description/metadata approval in six languages | `metadata/adopt` | P2 user-visible | Dry-run, the description gate and the R582 metadata poisoning scan are backend/console features; the public site has no interactive demo. Show the dry-run preview and the description/metadata approval (include metadata change and scan wording from R581/R582). | R581/R582 (done) |
| **R585** | Metadata diff UI in the console gate panel (changed fields/parts, scanned excerpts) | `guard/test` | P1 security/UX | R582 delivers the metadata scan findings, status aggregate and UI finding list, but the approval panel still shows only the description diff; operators need field-level metadata diff (`changedFields`, metadata parts/hash) and scanned metadata excerpts before approving. | R581/R582 (done) |
| **R586** | Default budget policy in the Access view (hint, per-key opt-out control, policy history) | `metadata/adopt` | P2 user-visible | The Costs panel and API exist, but admins creating a key in Access do not see that the default policy applies or have an opt-out checkbox; add the hint, `useDefaultBudget` control, applied-budget feedback and a small policy change history from config audit. | R581 (done) |

Skill marketplace polish and a separate site demo of the marketplace stay candidates for a later round unless the owner promotes them above R582.

## R582 - Conformance A-F scorecard (delivered)

Delivered in R582 (see the delivered section above and `console/docs/mcp-conformance.md`). Current pinned summary scores **A / 99.7**; `console/docs/proof/R582-audit.md` records the gates. D15 (CI job) remains open.

## R583 - Header-keyed metering and export (`Mcp-Method` / `Mcp-Name`)

**Evidence:** R550-R565 store `mcpMethodHeader`/`mcpNameHeader` on `McpRequestState`, traces and structured logs, cross-check them against the body (default HTTP 400 `-32020`, log-only allowed), and export mismatch/compliance metrics. Metering limits and budget charges use the body tool name, so there is no cost/token usage aggregate keyed by SEP-2243 headers and no reconciliation of header-keyed cost versus body-keyed cost.

**Scope:** read-only admin metering endpoint + CSV over existing traces/logs (or bounded durable rollup): group by key id, `Mcp-Method`, `Mcp-Name`; metrics calls, errors, duration sum/p50/p95 if bounded, tokens, USD, header/body mismatch count; fallback to body method/name for legacy clients with `source: header | body-fallback | header-mismatch`; do not double count log-only mismatch requests; respect time filters/token scoping/admin permissions; redact secrets/prompt content; cap header-key cardinality with explicit overflow; compact table in existing MCP headers panel; per-key cost cross-check header total vs body total; no new MCP tool or enforcement change. Reuse existing trace data, no new telemetry backend/dependency.

**Acceptance:** matching headers keyed by header; legacy no headers body fallback; log-only mismatch no double count and mismatch delta visible; token scoping hides other keys; CSV escaping/formula protection; overflow explicit; real `/mcp` HTTP test with header calls + budget charge -> export attribution; existing header tests green; i18n six languages if labels added; proof `console/docs/proof/R583-*.md`.

## R584 - Public site demo: dry-run and description/metadata approval

**Evidence:** `console/docs/dry-run.md` covers all 212 non-read-only tools (3 native + 209 generic, 0 uncovered); `tool-description-gate.md` covers approval, diff and expiry; R581 adds metadata-change approval. The root site has no demo of dry-run or the gate and has one page with hash sections and no backend.

**Scope:** one lazy section with two accessible panels fed by committed deterministic fixtures from real server output (no network): dry-run preview (`ok`, `dryRun`, `executed:false`, `wouldExecute`, `argumentKeys`, `argumentsDigest`) and a pending description/metadata change with old/new snippet, changed field (`inputSchema` when R581 flag on), hash change, approval actions and `TOOL_DESCRIPTION_APPROVAL_REQUIRED` refusal. Static, keyboard-operable tabs, `aria-live` result, reduced-motion safe, no secrets, six languages with Polish diacritics, build-time fixture check, root budgets and screenshot checks; no new route/dependency/backend; follow build-id/deploy/live-check procedure when `src` changes.

**Acceptance:** six-language SSR tests assert heading/tabs/preview fields and no Polish diacritics in non-Polish languages; fixture checked against `mcp-aio-dry-run-v1`; root typecheck/build/budget/release-sync pass; site section tests updated; proof `console/docs/proof/R584-*.md`.

## R585 - Metadata diff UI in the console gate panel

**Evidence:** R582 adds `scanToolDefinitionMetadata` (hidden chars, injection/obfuscation, annotation/title contradictions) with field paths, stores `metadataScan` on pending/approved records and decisions, and renders the scan summary/findings in `ConfigAuditPanel` under `data-gate-metadata-scan`. R581 already stores `changedFields` and `metadataParts` on pending/approved records. The remaining gap: `DescriptionDiff` and the approval panel still show only the description text, not which metadata fields changed, the prior/current field digests, or scanned metadata excerpts.

**Scope:** show `changedFields`, per-field digest change (description/title/annotations/inputSchema/outputSchema) and bounded scanned metadata excerpts in the approval panel with six-language labels; keep the R582 scan findings visible; add a host tool with the same description and a poisoned schema description test proving the pending record shows `changedFields` including `inputSchema` and the finding field; tune contradiction heuristics only with snapshot regression counts; no `tools/list` byte change and no new blocking path.

**Acceptance:** UI SSR renders metadata diff in six languages; host tool with same description but poisoned schema description blocks via the existing gate with findings and `changedFields` includes `inputSchema`; clean schemas produce no findings; performance bounded on 399 tools; existing R581/R582 tests green; proof `console/docs/proof/R585-*.md`.

## R586 - Default budget policy in the Access view and policy history

**Evidence:** R581 adds Costs `Default key budget` panel, `/api/token-budgets/defaults`, per-key API opt-out and config audit rows. `AccessSecretsView.tsx` still posts `{ label, role, scopes, mcpProfile, defaultSessionId }` with no policy hint, no opt-out checkbox and no applied-budget feedback; `/api/access` does not return default policy info.

**Scope:** include a compact default policy summary in `GET /api/access` (or fetch `/api/token-budgets/defaults` for admins), show a hint under the new-key form when a policy is active, add a `Use default budget` checkbox defaulting to on (unchecked sends `useDefaultBudget:false`), show applied budget in the minted-key notice, and show policy change history from config audit (`target token-budgets.defaults`). Six-language labels, no new backend store/dependency, existing token API unchanged.

**Acceptance:** SSR/source test for hint/checkbox/applied budget; API test that unchecked checkbox body opts out; admins see policy history while non-admins do not; i18n gate 0 gaps; existing Access tests green; proof `console/docs/proof/R586-*.md`.

## Explicitly not in R583-R586

- No wire implementation of SEP-3498, SEP-3371, SEP-3543, SEP-3676 or SEP-2598 before Final/merge; SEP-2792 stays behind `MCP_USER_LANGUAGE=on`.
- No new CI conformance job without D15; no publish/tag/version bump; no dependency upgrade without dedicated review and proof.
- Owner decisions stay separate: publish 0.1.76, migrate `@cloudflare/vite-plugin` 1.72.4 -> 2.2.3, D15, SEP-2792 default.
