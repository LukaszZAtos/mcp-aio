# Round 43 task queue - R581-R589 delivered, queue R590-R592 (31 December 2026)

**Date:** 2026-12-31 (updated at the end of round R588; R586 compact header fix, R587 Access budget and R588 SEP-2792 descriptions delivered).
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

- **Delivered: compact site header with More dropdown.** Five inline section links plus a keyboard-accessible More dropdown in six languages, no horizontal scroll at 1280-1920 px, unchanged section list and order; tests `console/tests/r586-header-nav.test.ts`; proof `console/docs/proof/R586-audit.md`.

## What round R587 delivered (Access budget, renumbered from R586)

- **Delivered: default budget policy in the Access view and policy history.** `GET /api/access` now returns `defaultBudgetPolicy: { policy, source, enabled }` from `stores.tokens.getDefaultBudgetPolicy()` with no new route, store or dependency. `AccessSecretsView.tsx` shows the active policy hint (limits, period and a localized link to the Costs view; disabled-policy hint otherwise), a `Use default budget` checkbox (`data-r586-use-default`, checked by default) that previews the granted budget, and own budget fields (`data-r586-own-budget`: period, calls, tokens, USD, warning %, mode) when unchecked. Checked posts no `budget`/`useDefaultBudget` fields; unchecked posts `useDefaultBudget:false` and a `budget` object only when at least one limit is filled (empty limits mean an unbudgeted key); invalid limits show localized errors before the request. The minted-key banner reports `data-minted-budget-source` (`default`, `own` or `none`) with the applied limits and period. A compact retro-terminal policy history panel (`data-r586-policy-history`) reads `/api/config-audit?target=token-budgets.defaults&limit=20` and lists date (`<time>`), author, action and resulting policy with a Polish pluralized counter; non-admins receive 403 and see no history panel. 36 new keys in `scripts/i18n-base.json` and the four `part-r586-access-budget.json` files (9,029 keys, 0 gaps) with Polish typography/NBSP and plurals (`1 zmiana`, `2 zmiany`, `5 zmian`, `22 zmiany`). Tests: `console/tests/r586-access-default-budget.test.ts` (real-server HTTP + rendered Access view in JSDOM + six languages; plan/shard 4, 166 commands after the parallel header test). Proof: `console/docs/proof/R587-budget-audit.md`; screenshots PL/EN/DE.

**Findings that changed the queue:** R587 closes the Access-view policy gap from R581; the policy summary now travels with `/api/access`, while policy history stays admin-only in config audit. R586 is the compact header fix. R588 delivered SEP-2792 localized tool/prompt/resource titles and descriptions (default on) and R589 the tool definition hash gate (shared canonical definition hash, changed-fields diff, poisoning/surface-pin scan results, explicit confirmation, fail-closed server rejection audited). R591 delivered the per-key hard cost limit (calls/tokens/USD enforced on every call, once-per-call charging, policy-period renewal, Costs/Access retro usage bars, admin-only 403 hiding, config-audit changes and rejections, 32 keys in six languages). The next planned rounds are R590 header metering follow-up (parallel chat), R592 context pack in the token limit and R593 token savings and quality measurement. No draft SEP was implemented.

## R589 delivered: tool definition hash gate

- **Delivered: shared canonical definition hash and fail-closed gate.** `tool-definition-hash.ts` in the server and console computes the same SHA-256 (`mcp-aio/tool-definition-hash/v1`) over name, description, title, input/output schema and annotations, independent of key order and whitespace, with per-field digests for `changedFields`. The definition hash gate is always on for tools: a call whose hash differs from the approved hash is rejected with `TOOL_DESCRIPTION_APPROVAL_REQUIRED`, a readable mismatch message with both short hashes and changed fields (`definitionHash`, `approvedHash`, `changedFields`), and a `trusted_description` / `call_blocked` config-audit row; unchanged tools pass without a prompt and limits/tool count do not change. Legacy description-only or R581 approvals migrate once only when their stored definition matches; any other mismatch blocks.
- **Delivered: approval panel hash, scans and explicit confirmation.** `ConfigAuditPanel.tsx` shows each pending tool's short hash with full hash tooltip, changed-field chips, poisoning scan result (clean/suspicious with classes), surface-pin result (digest short/full tooltip, missing/mismatch), the existing diff, and a confirmation checkbox required before approving a changed description; the server rejects changed tool description approval without `confirm: true`/`confirmHash` (400 `confirmation-required`). Approved entries show their hash too. 13 keys in six languages (`part-r589-definition-hash.json`, 9,050 keys, 0 gaps), compact retro-terminal style. Tests: `console/tests/r589-tool-definition-hash.test.ts` (plan/shard 4, 167 commands). Proof: `console/docs/proof/R589-gate-audit.md` with PL/EN/DE screenshots. Root site key-count copy refreshed to 9,050 keys (`LANGUAGE_KEYS`, catalogues, shell/lazy copy, structured data).

## Queue R590-R593

| Round | Task | Class | Priority | Why now | Depends on |
| --- | --- | --- | --- | --- | --- |
| **R590** | Header metering follow-up | `observability` | P2 | R583 meters `Mcp-Method`/`Mcp-Name` with body fallback, mismatch counter and export; the next step is clearer mismatch policy/settings (log-only vs 400) and per-method/per-name budget or alert visibility without changing existing limits or blocking. | R583 (done) |
| **R592** | Context pack in token limit | `costs` | P2 | Build the context pack inside the token limit with explicit budget accounting and truncation; R591 provides per-key hard cost limits and usage visibility. | R591 (done) |
| **R593** | Token savings and quality measurement | `costs` | P2 | Measure token savings and answer quality after R592 so context-pack reductions do not hide quality regressions. | R592 |

Skill marketplace polish and a separate site demo of the marketplace remain candidates for a later round unless the owner promotes them above the R590-R592 queue.

## R591 - Per-key hard cost limit (delivered)

Delivered in R591 (see the delivered section above): every tool call enforces the key budget (calls, tokens, USD) in the current policy period; over-limit calls return HTTP 429 `TOKEN_BUDGET_EXCEEDED` with `Retry-After`, limiting dimension and renewal timestamp; keys without a budget and other keys stay available; one `callId` per request prevents double charging failed/partial calls; renewal follows the UTC policy period start; Costs and Access add retro-terminal `KeyBudgetUsagePanel` with bars, remaining amount, renewal date, warning threshold and rejections (non-admins get 403 and no panel); budget changes and rejections record `category: limit` in `config-audit` with author, date and resulting policy; 32 keys in six languages (9,082 keys, 0 gaps) with Polish plurals; `console/tests/r591-key-cost-limit.test.ts` (plan/shard 4, 168 commands); proof `console/docs/proof/R591-key-cost-limit.md` with PL/EN/DE screenshots. Queue continues R590 (parallel), R592 context pack in token limit, R593 token savings and quality measurement.

## R589 - Tool definition hash gate (delivered)

Delivered in R589 (see the delivered section above): shared canonical definition hash in server and console, definition hash gate always on for tools with fail-closed rejection (`TOOL_DESCRIPTION_APPROVAL_REQUIRED`, readable mismatch reason, `changedFields`, `call_blocked` audit row), approval panel hash/tooltip, changed fields, poisoning and surface-pin scan results, explicit confirmation for changed descriptions, 13 keys in six languages and `console/tests/r589-tool-definition-hash.test.ts`. `console/docs/proof/R589-gate-audit.md` records gates, screenshots PL/EN/DE, CI, deploy and live check. Queue continues R590-R592.

## R582 - Conformance A-F scorecard (delivered)

Delivered in R582 (see the delivered section above and `console/docs/mcp-conformance.md`). Current pinned summary scores **A / 99.7**; `console/docs/proof/R582-audit.md` records the gates. D15 (CI job) remains open.

## R583 - Header-keyed metering and export (delivered)

Delivered in R583 (see the delivered section above and `console/docs/header-metering.md`). `console/docs/proof/R583-audit.md` records the gates.

## R584 - Public site demo: dry-run and description/metadata gate (delivered)

Delivered in R584 (see the delivered section above and `console/docs/public-demo.md`). `console/docs/proof/R584-audit.md` records the gates, screenshots, deploy and live check.

## R585 - Public demo metadata diff preview (delivered)

Delivered in R585 (see the delivered section above and `console/docs/public-demo.md`): field-level `{ field, before, after }` diff in `#demo`, gate status computed from the diff, wrapped compact monospace diff list, Polish plural counter and four new copy keys in six languages. `console/docs/proof/R585-audit.md` records the gates, screenshots, deploy and live check. The console approval-panel field diff and metadata scan follow-up remain a candidate improvement beyond R586.

## R587 - Default budget policy in the Access view and policy history (delivered, renumbered from R586)

Delivered in R587 (see the delivered section above): `/api/access` policy summary, Access view hint with Costs link, `Use default budget` checkbox with own budget fields, minted-key budget source notice, admin-only config-audit policy history, 36 keys in six languages and `console/tests/r586-access-default-budget.test.ts` (plan 166 commands after the parallel header test). `console/docs/proof/R587-budget-audit.md` records the gates, screenshots, deploy and live check. Commits `3d39f232`, `fa1c9666`, `2a59e7f9` and live build `d29c4f84c9d2739b` are unchanged.

## What round R588 delivered

- **Delivered: SEP-2792 localized tool, prompt and resource titles and descriptions.** `console/agent-env-mcp-server/src/lib/tool-language.ts` plus `tool-language-catalog.json` carry 399 tools, 5 prompts (with argument descriptions), 41 resources and 8 resource templates in `en`, `pl`, `de`, `es`, `fr`, `uk` (914 source strings, 5,484 translated values, 0 gaps; shared user-language/product texts reused, missing texts filled briefly). `installLocalizedListings(server)` localizes `tools/list`, `prompts/list`, `resources/list`, `resources/templates/list`, `prompts/get` descriptions and `resources/read` metadata; `acceptLanguage` in `params._meta["io.modelcontextprotocol/acceptLanguage"]` (HTTP `Accept-Language` fallback) picks the first supported language, unknown/no match -> English, and results carry `_meta["io.modelcontextprotocol/contentLanguage"]`. `MCP_USER_LANGUAGE` now defaults to on (owner request; `off` keeps old behavior). Names, URIs and schemas never change. Console Access view adds the compact retro-terminal `ToolLanguagePreviewPanel` backed by `GET /api/tool-language` (detected browser language, language select, sample tools, agent JSON preview). Tests: `console/tests/r588-tool-language.test.ts` (in the plan, 167 commands) and updated `user-language-http.test.ts`; docs: [user-language.md](../user-language.md); proof: `console/docs/proof/R588-audit.md` with PL/EN/DE screenshots.

**Findings that changed the queue:** SEP-2792 listing/get metadata is now fully catalogued for six languages, so the remaining SEP-2792 work is Final-only (`400 HeaderMismatch -32020`, cache-key/shared-cache semantics, elicitation/progress text); `tools/list` bytes now change with the request language, while names, schemas, digests and surface pins stay unchanged. R587 (default budget policy in the Access view) ran in parallel and both entries stay in CHANGELOG/README/release notes/SPEC.

## Explicitly not in R588

- No `400 HeaderMismatch (-32020)` rejection, no cache-key/shared-cache protocol change and no elicitation/progress translation until SEP-2792 is Final/merged.
- No wire implementation of SEP-3498, SEP-3371, SEP-3543, SEP-3676 or SEP-2598 before Final/merge.
- No new CI conformance job without D15; no publish/tag/version bump; no dependency upgrade without dedicated review and proof.
- Owner decisions stay separate: publish 0.1.76, migrate `@cloudflare/vite-plugin` 1.72.4 -> 2.2.3, D15.
