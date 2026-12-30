# Round 43 task queue - R581 to R585 (30 December 2026)

**Date:** 2026-12-30 (R580, planning only; no task below is implemented in R580).
**Basis:** [round43-2026-12-30.md](round43-2026-12-30.md), OWASP MCP Top 10, MCP-AIO code/docs state on `main` at `e4df51fa`.
**Rule:** do not implement unmerged SEP drafts. R581-R585 are product improvements grounded in existing gaps, not protocol drafts. Version stays 0.1.76 in R580; each later round keeps the normal gates and proof.

## Selection summary

| Round | Task | Class | Priority | Why now | Depends on |
| --- | --- | --- | --- | --- | --- |
| **R581** | Tool definition approval gate v2: bind approval to schema and annotations, not only description | `guard/test` | P0 security | The existing gate hashes description text only; an upstream/compromised build can change `annotations` (for example `readOnlyHint`) or input/output schema while keeping the same description. OWASP MCP03 Tool Poisoning and MCP04 supply chain. Upstream federation already pins full snapshots, but local registered tool definitions do not. | none |
| **R582** | Default per-key cost policy for new keys, with hard cutoff | `guard/test` | P0 cost | Per-key calls/tokens/USD limits, scoping, forecasts and cutoffs exist (R550-R559), but a newly created token has no budget until an operator sets one manually. A leaked or looping new key is unbounded until noticed. OWASP MCP01/MCP02. | none |
| **R583** | Conformance A-F scorecard from the pinned official summary | `evidence/docs` | P1 evidence | The official audit has a deterministic summary parser (R396) and pinned baseline, but no single reproducible A-F grade or score table. The raw audit page is dated and mixes required, optional and extension results. Needed for credible readiness reporting without adding a CI job while D15 is open. | none |
| **R584** | Metering and export keyed by `Mcp-Method` / `Mcp-Name` headers | `guard/test` | P1 observability/cost | Logs and traces already capture both headers and mismatch compliance; rate/token metering keeps the JSON-RPC body tool name and does not aggregate cost by header values. Header-keyed usage view closes the audit/telemetry and cost-attribution gap (OWASP MCP08). | R582 useful for budget context |
| **R585** | Public site demo of dry-run and description approval in six languages | `metadata/adopt` | P2 user-visible | Dry-run (R549) and the description gate (R550-R557) are backend/console features; the public site has no interactive demo of either. A small static fixture demo makes the safety story visible without adding a backend or network call. | R581 (for metadata-change demo wording) |

Why not the other listed candidates in this five-round slice: per-key cost limits, description approval gate, header logging, skill marketplace and the generic dry-run path are already implemented (R549-R559). R581/R582/R584 are the concrete residual gaps in those same areas. Skill marketplace polish and a separate demo of the marketplace are left for a later round unless the owner promotes them above R583.

## R581 - Tool definition approval gate v2 (metadata digest)

**Evidence:** `console/agent-env-mcp-server/src/store/tool-description-gate.ts` hashes the scanned description text (`scan.hash`). `runtime.ts` calls `inspectRegistration(name, effectiveDescription, ...)` and `inspectCall` with the description only. The gate covers tools, resources, prompts and skills (R550-R557), and federation upstream records pin the full snapshot separately (`console/docs/upstream-probes.md`), but a local tool's `inputSchema`, `outputSchema`, `annotations` or `title` can change while the description stays byte-identical and still match the approved hash.

**Scope:**
- Add a canonical metadata digest beside the existing description hash: normalised description + title + `annotations` + input schema + output schema (stable key order, no tool-surface change). Keep the legacy description hash for migration and comparison.
- Gate metadata changes with the same pending/approval workflow and alert channel, with a dedicated pending kind/diff (`metadata_changed`, before/after fields). Store previous metadata so an operator sees exactly which annotation/schema/field changed.
- Put the expanded coverage behind an opt-in flag (for example `MCP_TOOL_GATE_METADATA=on`, default `off`) so existing installations do not get a mass of `changed` pending entries on upgrade while the flag is off. With the flag on, old approvals migrate once: an approved description with matching old hash stays approved until its metadata differs, then blocks for approval.
- Include upstream/local parity only where it is missing: upstream records keep their existing snapshot pin and approval route; do not duplicate or bypass that store.
- Bound metadata size/diff output with the existing truncation rules; never include secret argument values. No new MCP tool, no `tools/list` byte change when the flag is off, no version bump.

**Acceptance and tests:**
- Unit test: same description + changed `annotations` or `inputSchema`/`outputSchema` produces a block (`TOOL_DESCRIPTION_APPROVAL_REQUIRED`) with flag on; approve restores the call; reject stays blocked; identical metadata stays allowed.
- Migration/compatibility test: pre-R581 approved state stays valid with flag off and migrates once with flag on; existing `tool-description-gate.test.ts`, `r551-subject-gate.test.ts` and R552-R557 tests stay green.
- Log-only mode records the metadata change without blocking; audit/config rows record approve/unapprove/restore with metadata hash.
- Proof: `console/docs/proof/R581-*.md` with before/after state, test output and gates.

## R582 - Default per-key budget policy for new keys

**Evidence:** `console/docs/key-cost-limits.md` documents hard calls/tokens/USD cutoffs and group/model/tool scopes (R550-R559), but `console/agent-env-mcp-server/src/config.ts` and the token store have no default budget template for newly created tokens; `PUT /api/token-budgets/:tokenId` sets a budget only after the key exists.

**Scope:**
- Add an operator-managed default policy for new keys: `period` (`day`/`week`/`month`), optional `limitCalls`, `limitTokens`, `limitUsd`, `warningPct`, `mode` (`enforce` default or `log-only`), optional inheritance of group limits. It is a template, not a retroactive change: existing keys keep their current budgets unless the operator applies the template explicitly.
- Apply the template atomically when a token is created through the normal admin API/UI; audit the creation with both the token id and the applied template (no secrets). Provide an explicit opt-out (`budget: null`) for a key that must stay unbounded, and validate that at least one limit is set in an enabled template.
- Expose `GET`/`PUT /api/token-budgets/defaults` (admin + operator), persisted in the existing budget config and written to config audit. Show the default policy and a "applied on create" hint in the Costs budget editor; no new tool or `tools/list` change.
- Counters remain in the existing `token-budget-state.json`; existing hard-cutoff `429`/`TOKEN_BUDGET_EXCEEDED`, `_meta.tokenBudget`, trace and log behavior stays unchanged.

**Acceptance and tests:**
- API/store test: new token receives the default template and is refused on the next call after the limit; opt-out token has no budget; existing keys are not rewritten when the template changes; invalid template returns a readable 400 and no partial write.
- End-to-end HTTP test with `AUTHORIZATION` bearer token: 429 + `Retry-After` + `TOKEN_BUDGET_EXCEEDED` on a key created through the normal route, and log/trace/audit rows match.
- Six-language UI strings only if a new label is added (i18n gate stays green); existing key-cost/budget tests remain green.
- Proof: `console/docs/proof/R582-*.md`.

## R583 - Conformance A-F scorecard

**Evidence:** `console/docs/mcp-conformance.md` records the R264 audit table (75 pass / 9 fail / 52 skip scenarios) and the R396 machine-checked summary (192 passed / 1 expected baseline failure on 2026-07-28, 82/0 on 2025-11-25, auth 2/2). `console/scripts/mcp-conformance-audit.mts` has `--summary-out` and `--summary-only`; no grade, weighted score or scorecard JSON exists. Conformance 0.2.0 is still the latest and D15 (CI job) is open.

**Scope:**
- Add a deterministic scorer over the existing summary JSON (no live network in unit tests): separate **Required** (server 2026-07-28, server 2025-11-25, authorization metadata), **Optional/not-scored** (including extension checks) and **Expected baseline** counts. Publish a documented formula mapping percentage of required checks/scenarios to **A-F**, with the exact thresholds in the doc and code constants.
- An expected baseline failure is not a regression and is shown separately; an unexpected failure lowers the grade. Skipped/optional checks must not inflate or silently hide the required grade. If both revisions are present, report each revision and the combined grade with the weaker revision not hidden.
- Output: `mcp-conformance-score.json` (schema versioned: suite version, revision, counts, score, grade, breakdown, generatedFrom hashes), a Markdown table block, and a small read-only API/console panel or CLI summary that reads saved artifacts only. Prefer reusing `scripts/mcp-conformance-audit.mts` with a new `--score-out` flag rather than a second parser.
- Keep D15 unchanged: no new workflow job, no CI threshold, no version/tool/surface change. Do not re-grade the old raw R264 numbers incorrectly; use the pinned R396 summary format and state the source date clearly. The task round may rerun the pinned 0.2.0 suite once to refresh the date, with the same baseline and no gate change.

**Acceptance and tests:**
- Parser/scorer unit tests: current pinned summary -> expected grade; one unexpected failure -> lower grade and explicit failure list; stale baseline -> flagged; missing optional/extension artifacts -> separate "not measured", not a fake A; both revisions present -> both reported.
- The scorer rejects unknown summary schema/version, duplicate checks and wrong check counts; output is deterministic for the same input.
- `console/docs/mcp-conformance.md` and `docs/architecture/SPEC-2027-03-30-READINESS.md` (repository root) link the score output and formula; docs/links gates pass.
- Proof: `console/docs/proof/R583-*.md` with score table and command output.

## R584 - Header-keyed metering and export (`Mcp-Method` / `Mcp-Name`)

**Evidence:** R550-R565 store `mcpMethodHeader`/`mcpNameHeader` on `McpRequestState`, traces and structured logs, cross-check them against the body (default HTTP 400 `-32020`, log-only mode allowed), and export mismatch/compliance metrics by method, tool and client. The metering limits and budget charges deliberately use the body tool name, so there is no cost/token usage aggregate keyed by the SEP-2243 headers and no reconciliation of header-keyed cost versus body-keyed cost.

**Scope:**
- Add a read-only admin metering endpoint (and CSV export) over existing trace/log records and/or a bounded in-memory/durable rollup: group by key id, `Mcp-Method` header and `Mcp-Name` header; metrics: calls, errors, duration p50/p95 (or sums if p95 needs a bounded reservoir), tokens, USD, and header/body mismatch count. Fall back to body method/name when a legacy client sends no headers, with an explicit `source: "header" | "body-fallback" | "header-mismatch"` field; do not double count log-only mismatch requests.
- Respect existing time filters, token scoping and admin permissions; redact secrets/prompt content; keep bounded key cardinality (for example cap distinct header-name keys and report overflow, not unbounded memory).
- Surface the same numbers in the existing MCP headers panel (compact table) and reuse CSV formula protection/RFC 4180 quoting. Add a per-key cost view cross-check line: header total vs body total and mismatch delta. No new MCP tool, no change to metering enforcement or tool surface.
- If an authoritative durable source is needed, derive from existing traces; do not add a new telemetry backend or dependency.

**Acceptance and tests:**
- Unit/API tests: header and body values match -> row keyed by header; legacy no-header -> body fallback row; log-only mismatch -> no double count and mismatch delta visible; token scoping hides other keys; CSV escaping/formula protection; bounds overflow is explicit.
- HTTP test through real `/mcp` with `Mcp-Method`/`Mcp-Name` headers, a tool call and budget charge, then fetch the export and assert calls/tokens/USD attribution; restart persistence if stored durably.
- Existing `mcp-headers.test.ts`, R551-R565 header/compliance tests stay green; i18n strings in six languages if UI labels are added.
- Proof: `console/docs/proof/R584-*.md`.

## R585 - Public site demo: dry-run and description approval

**Evidence:** `console/docs/dry-run.md` covers every non-read-only tool (`212` required: 3 native + 209 generic, 0 uncovered) and `console/docs/tool-description-gate.md` covers approval, diff and expiry. The root site has interactive demos for memory search and other calculators, but no demo of dry-run or the approval gate. Site routes are a single page with hash sections; there is no backend on the site.

**Scope:**
- Add one lazy section on the public site with two tabs or panels, fed from a committed deterministic fixture captured from real server output (no fake claims, no network):
  1. **Dry-run preview:** show a real `{ dryRun: true }` preview for a representative write tool (for example `fs_write` or `memory_set`): `ok: true`, `dryRun: true`, `executed: false`, `wouldExecute`, `argumentKeys`, `argumentsDigest`, note; a toggle explains that the handler did not run.
  2. **Description approval:** show one pending `changed` tool with the old/new description snippet, hash change, approval actions and the resulting blocked `TOOL_DESCRIPTION_APPROVAL_REQUIRED` error. Include the metadata-change case from R581 only if R581 has landed; otherwise phrase it as description change and leave a data hook.
- Keep it static and accessible: labelled controls, keyboard operable tabs, `aria-live` result, reduced-motion safe, no secrets/arguments values beyond the fixture. Six languages with correct Polish diacritics, new i18n keys in all languages; generated fixture/check data via the existing build-time script pattern. No new route, dependency, backend or network call.
- Respect root site budgets (JS/CSS/lazy sets) and screenshot/gallery budget; no version bump or build-id change unless `src` genuinely changes in the task round (then follow the usual build-id/deploy/live-check procedure).

**Acceptance and tests:**
- Site render tests in all six languages assert the heading, tab labels, preview fields and no non-Polish diacritics text in non-Polish languages; keyboard/ARIA attributes checked.
- Fixture is checked against the server output schema/expected digest and does not drift from the documented `mcp-aio-dry-run-v1` format; root typecheck, build, budget and release-sync gates pass.
- Proof: `console/docs/proof/R585-*.md` and updated site section tests.

## Explicitly not in R581-R585

- No wire implementation of SEP-3498, SEP-3371, SEP-3543, SEP-3676 or SEP-2598 before Final/merge; SEP-2792 stays behind `MCP_USER_LANGUAGE=on` with its existing tests and no default-on change.
- No new CI conformance job without D15; no publish/tag/version bump; no dependency upgrade without its own review and proof.
- Package owner decisions stay separate: publish 0.1.76, and migrate `@cloudflare/vite-plugin` 1.72.4 -> 2.2.3 with `cloudflare.config.ts` and deployment verification.
