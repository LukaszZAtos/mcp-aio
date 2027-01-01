# MCP 2027-03-30 compliance readiness plan

**Date:** 2027-01-01 (R601 update; fresh SEP read 2026-12-30)
**Baseline:** MCP-AIO `main` at `e4df51fa`, version **0.1.76** (prepared, not published), 400 tools in 53 groups, 88 suites, 20 hosts, 7 profiles, 6 languages, 7 context prefix hashes.
**Current released specification:** MCP **2026-07-28**.
**Target next release:** **2027-03-30**. Sources and status details: [Round 43 research](../../console/docs/research/round43-2026-12-30.md), [watchlist](../../console/docs/spec-2027-03-30.md), [selected R581-R591 delivered and R590-R593 queue](../../console/docs/research/round43-task-queue.md).

This is a plan, not an implementation. **No other draft SEP is implemented here.** The SEP-2792 work is the subset shipped in R548/R588 and extended in R601: tool, prompt and resource titles and descriptions are localized in six languages with `acceptLanguage`/`contentLanguage`; since R588 `MCP_USER_LANGUAGE` defaults to on on explicit owner request (`off` restores old behavior); R601 adds fail-closed `400 HeaderMismatch (-32020)` for bad or missing `Mcp-Method`/`Mcp-Name` on modern requests and includes the `acceptLanguage` language plus both routing headers in gateway cache keys. The remaining Final-only items wait for Final/merge.

## 1. Timeline and gates

| Milestone | Date | What it means for this plan |
| --- | --- | --- |
| Next watchlist review | **2027-01-08** | Re-read every open row, the 2027-03-30 voting page and conformance releases; record date/state. No draft code. |
| Soft freeze / CM review closes | **2027-01-15** | A proposal not Final + merged by this date is not expected in 2027-03-30. After this date implement only merged/Final changes. |
| SDK beta | **2027-02-13** | Check final SDK/conformance compatibility with the final 2027-03-30 draft; upgrade SDK/conformance only with a dedicated regression proof. |
| Hard freeze | **2027-02-28** | Code freeze for the 2027-03-30 target; only fixes for merged/Final requirements, no surface or wire experiments. |
| Target release | **2027-03-30** | Release target; record which Final SEPs shipped and run the pinned official conformance audit. |

The 2027-03-30 voting page (read 2026-12-30) lists **SEP-3498** (Accepted, P0), **SEP-2792** (Accepted, P1), **SEP-3371** (Accepted, P1), **SEP-3392** Extension Lifecycle (Final, P0), **SEP-3398** Release Cycle Updates (Final, P0) and **SEP-3415** Events Extension (Final, P1) as targeted. None of the six named SEPs is merged into the draft yet. SEP-3543, SEP-3676 and SEP-2598 are not on that targeted list.

## 2. What we already have

| Area | Current state on `main` | Evidence |
| --- | --- | --- |
| Core protocol and transports | `2026-07-28` stateless requests, per-request capability negotiation, JSON-RPC over Streamable HTTP `/mcp` and stdio; legacy `2025-11-25` sessions still tested. | `console/agent-env-mcp-server/src/runtime.ts`, `console/docs/transport-conformance.md`, `console/tests/transport-conformance.test.ts` |
| Extensions | Tasks (`io.modelcontextprotocol/tasks`), Skills over MCP, MCP Apps, Events (poll/stream/webhook), modern `_meta` and server discovery metadata. | `console/docs/events.md`, `console/docs/skills-over-mcp.md`, `console/docs/mcp-apps.md`, extension tests in the full console plan |
| Auth and identity | OAuth 2.1 + DCR + CIMD, rotating refresh tokens and family revocation, token hashing, scoped bearer tokens; optional DPoP, Enterprise-Managed Authorization (ID-JAG/RFC 8693), OAuth Client Credentials with narrow scopes, signed server manifest. | `console/docs/operator-runbook.md`, `console/tests/oauth-*.test.ts`, `console/tests/transport-conformance.test.ts` |
| 2027-03-30 watchlist | Dated rows for open SEPs and conformance PRs; SEP-3371 36-requirement conformance watchlist with JSON data and checker. | `console/docs/spec-2027-03-30.md`, `console/docs/mcp-conformance-watchlist.md`, `console/docs/mcp-conformance-watchlist.json` |
| SEP-2792 user language | `MCP_USER_LANGUAGE` subset (on by default since R588; `off` is byte-identical old behavior): `params._meta["io.modelcontextprotocol/acceptLanguage"]`, HTTP `Accept-Language` fallback, six languages (en/pl/de/es/fr/uk), `contentLanguage` metadata, `Content-Language` and `Vary`, trace/log fields, localized shared messages; R601 adds fail-closed `400 HeaderMismatch (-32020)` for bad/missing `Mcp-Method`/`Mcp-Name` on modern requests and `acceptLanguage`/header gateway cache keys. Tests pass in R601. | `console/docs/user-language.md`, `console/tests/user-language.test.ts`, `console/tests/user-language-http.test.ts`, `console/tests/r601-sep-2792-mismatch-cache.test.ts` |
| Security controls | Description approval gate for tools/resources/prompts/skills (R550-R557), poisoning scanner, untrusted-content boundary, policy gates, irreversible guard, dry-run coverage for all 212 non-read-only tools, federation snapshot pinning/approval, config audit. | `console/docs/tool-description-gate.md`, `console/docs/dry-run.md`, `console/docs/upstream-probes.md`, `console/docs/security.md` |
| Cost and observability | Per-key calls/tokens/USD hard cutoffs with scoped limits, forecasts and history CSV; R586 shows the default budget policy in the Access new-key form with opt-out, own budget fields, minted budget source and config-audit policy history; structured logs and traces carry SEP-2243 `Mcp-Method`/`Mcp-Name` headers, mismatch cross-check (default HTTP 400/-32020, log-only mode) and compliance metrics/CSV. | `console/docs/key-cost-limits.md`, `console/docs/mcp-headers.md` |
| Official conformance | Pinned `@modelcontextprotocol/conformance@0.2.0` audit and machine-checked summary: server 2026-07-28 192 passed / 1 expected baseline failure, server 2025-11-25 82 passed / 0 failures, auth metadata 2/2 on both revisions; extension/draft scenarios recorded separately. R611 adds the informational `conformance` CI job (pinned 0.2.0, cached CLI, one-entry expected-failures baseline, saved summary, `continue-on-error: true`) for one week until 2027-01-08; D15 (informational vs blocking) remains an open owner decision. | `console/docs/mcp-conformance.md`, `console/scripts/mcp-conformance-audit.mts`, `console/scripts/mcp-conformance-expected-failures.yaml`, `console/docs/research/r396-conformance-summary.md` |

## 3. What could change for 2027-03-30 and how we respond

Status is the fresh 2026-12-30 GitHub API read; all six PRs are open and unmerged.

| Change | Status 2026-12-30 | Readiness action and trigger | Do not do now |
| --- | --- | --- | --- |
| **SEP-3498** Separating data model from transport representation | Accepted; PR open, updated 2026-12-23; targeted P0 | **First post-freeze candidate if merged.** Add a compatibility layer that accepts both current and Final shapes for request/response representation, discovery and request-level naming; add transport round-trip tests and a dual-read fixture; keep old clients working. Trigger: Final + merged PR before 2027-01-15 (or later if it slips). | No wire change, parser rewrite or schema change from the draft. |
| **SEP-2792** Per-request user language preference | Accepted; PR open, updated 2026-12-24; targeted P1; TS SDK reference PR #2158 open/draft | Subset is **implemented** in R548/R588 and extended in R601: localized tool/prompt/resource titles and descriptions in six languages, `acceptLanguage` negotiation and `contentLanguage` in results; default on since R588 on owner request (`MCP_USER_LANGUAGE=off` restores old behavior); R601 adds fail-closed `400 HeaderMismatch (-32020)` for bad/missing `Mcp-Method`/`Mcp-Name` on modern requests and includes the `acceptLanguage` language plus `Mcp-Method`/`Mcp-Name` in gateway cache keys. Trigger: Final/merge. Then close the remaining Final-only items: mirrored metadata/`Accept-Language` mismatch if Final keeps a separate rejection, broader shared-cache rules, error/notification metadata coverage and elicitation/progress text; add tests and document. | No broader shared-cache protocol change beyond R601 and no elicitation/progress translation before Final; no change to tool names, URIs or schemas. |
| **SEP-3371** Consistent SDK extension points | Accepted; PR open, updated 2026-12-23; targeted P1; conformance PR #632 open, not in 0.2.0 | **SDK API only, no wire impact.** Keep tracking the 36-requirement conformance watchlist. Trigger: new conformance release containing PR #632 scenarios; then consider recording results separately. | No server wire change, no SDK interface, no CI conformance job before D15. |
| **SEP-3543** MCP CVE Numbering Authority | Accepted; PR open, updated 2026-12-25; not on targeted list | Governance/process. If merged, add a short security-reporting note pointing to MCP CNA and keep GitHub advisories as-is. | No new CVE workflow or gate. |
| **SEP-3676** Unified typed tool results | In review; PR open, updated 2026-12-28; not on targeted list; **R603 readiness 2027-01-01**: 400 tools, 206 with `outputSchema`, 194 without, 0 external `$ref`, 0 `annotations.audience`; 50% (partial) on applicable requirements | **High-impact conditional item; inventory delivered in R603.** Real inventory and readiness API/console section exist: `console/agent-env-mcp-server/src/lib/sep-voting-readiness.ts`, `GET /api/sep/readiness`, `SepVotingReadinessPanel`, test `console/tests/sep-voting-readiness.test.ts`. If SEP-3676 becomes Final and merges before soft freeze, use that inventory to design a flag-gated dual-shape adapter before touching individual tools; 194 still need `outputSchema`, and the real `okJson`/`failCode` still emit `content` + `structuredContent`. Trigger: Final + merged PR (or explicit release targeting). | No `result`/`resultSchema` switch, no mandatory `outputSchema`, no tool/schema change from the draft; client offline URNs not applicable (no MCP client/SDK). |
| **SEP-2598** Pluggable transports | In review; PR open, updated 2026-12-28; not on targeted list; **R603 readiness 2027-01-01**: 100% (ready) on 3 applicable requirements, 3 requirements "brak (nie dotyczy)"; 0 custom transports | Depends on SEP-3498/3371; SDK API only, core stdio/Streamable HTTP unchanged. Monitor only unless a host asks for a custom transport after SEP-3498 lands. Readiness API/console section and test are shared with SEP-3676. | No custom transport, no relaxed JSON-RPC wire, no SDK interface. |

Additional Final proposals shown on the 2027-03-30 page that are not among the six named SEPs:

- **SEP-3398 Release Cycle Updates** (Final, P0): process only; read at the 2027-01-08 review and align this plan's dates if the schedule text changed.
- **SEP-3392 Extension Lifecycle** (Final, P0): read the finalized extension capability/negotiation wording at the 2027-01-08 review; verify our extension advertisement and discovery metadata against it before 2027-02-13.
- **SEP-3415 Events Extension** (Final, P1): our Events extension (`console/docs/events.md`) is already implemented; compare the Final text scene/method list with our handlers and tests at the 2027-01-08 review; add only confirmed gaps.

## 4. Order of work

### Before the 2027-01-08 watchlist review (no draft code)

1. Refresh the watchlist with a dated read of the six SEPs, the three Final extension/process proposals and conformance/SDK releases; record merges or status changes. Flag SEP-3498 as the most likely P0 to land first.
2. Execute the independent product-safety queue in `console/docs/research/round43-task-queue.md` (not protocol drafts). R581 delivered the tool definition approval gate v2 and the default per-key budget policy; R582 delivered the deterministic conformance A-F score and the tool metadata poisoning scan; R583 delivered header-keyed metering/export and the Costs UI; R584 delivered the public site demo of dry-run and the description/metadata gate in six languages; R585 delivered the public demo metadata diff preview (field-level before/after diff and gate status computed from the diff) in six languages; R586 delivered the compact site header fix (five inline section links plus keyboard-accessible More dropdown in six languages, no horizontal scroll at 1280-1920 px, section list and order unchanged, `console/docs/proof/R586-audit.md`); R587 delivered the Access-view default budget policy (hint, `Use default budget` checkbox, own fields, minted source, config-audit policy history, `console/docs/proof/R587-budget-audit.md`) in six languages (the budget round was renumbered from R586; commits unchanged); R588 delivered SEP-2792 localized tool, prompt and resource titles and descriptions (six languages, 914 source strings, 5,484 translated values, 0 gaps, `acceptLanguage`/`contentLanguage`, Access view preview, `console/docs/proof/R588-audit.md`); R589 delivered the tool definition hash gate (shared canonical definition hash in server and console, changed fields, fail-closed rejection with readable reason and `call_blocked` audit row, panel hash/tooltip/poisoning+surface-pin scan results and explicit confirmation for changed descriptions, `console/docs/proof/R589-gate-audit.md`) without changing limits or tool count; R590 delivered the header metering follow-up (per-method buckets `tools/call`/`tools/list`/`resources/read`/`other`, top tools by calls and cost, period filter, mismatch/missing-header policy with audit examples link, admin-only overview with 403 and hidden Costs panel, `console/docs/proof/R590-header-metering-audit.md`) without changing limits or blocking; R591 delivered the per-key hard cost limit (calls/tokens/USD enforced on every tool call with HTTP 429 `TOKEN_BUDGET_EXCEEDED`, limiting dimension and renewal timestamp, once-per-call charging, policy-period renewal, Costs/Access retro usage bars with admin-only 403 hiding, config-audit budget changes and rejections with author/date/policy, 32 keys in six languages, `console/docs/proof/R591-key-cost-limit.md`); R592 delivered the deterministic context pack in a hard token limit (prompt history/handovers/traces with fixed section priority and newest/important first, local token counter visible before sending, hard clipping with reasons, per-key/per-project limits where key can only tighten project and requested budget can only lower, same history/traces give same SHA-256 hash and stored hash/bytes/clipped sections, admin Costs panel with preview/token meter/clipped reasons/period and project filters and 403 hiding, `context_pack_preview`/`context_pack_build`/limit audit rows, `context_optimizer` build action, CLI counter without a model call, 67 keys in six languages/9,185 keys, `console/docs/proof/R592-context-pack.md`); the updated queue is **R593**:
   - **R593** token savings and quality measurement.
3. SEP-2792 defaults to on since R588 on owner request (`MCP_USER_LANGUAGE=off` restores old behavior); R601 implements fail-closed `-32020`/cache-key leftovers; re-run its existing tests when touched.

### After 2027-01-15 soft freeze (only merged/Final changes)

1. If **SEP-3498** is merged: implement the dual-shape compatibility layer and transport tests first (P0). If it is not merged, leave it on the watchlist and re-check.
2. If **SEP-3392 / SEP-3415** Final text differs from our extension advertisement/handlers: make the smallest server-side fix with tests.
3. If **SEP-2792** is merged: finish the remaining Final-only mirrored-metadata/cache/elicitation semantics behind `MCP_USER_LANGUAGE=on` (default on since R588; R601 already adds fail-closed `-32020` and `acceptLanguage`/header cache keys); add tests.
4. Only if **SEP-3676** is Final and merged: use the R603 inventory (`GET /api/sep/readiness`, 206/400 tools with `outputSchema`) to design and implement the flag-gated dual-shape adapter; do not switch the wire from the draft.

### At SDK beta (2027-02-13) and before hard freeze (2027-02-28)

- Upgrade `@modelcontextprotocol/client`/`server` only when a release (for example 2.6.1 or a 2027 draft-supporting release) exists and a dedicated round runs its regression proof; keep T107/R347 blocked until then.
- Re-pin conformance if a newer official release ships; treat new scenarios as a separate baseline decision. Do not add a CI conformance job without D15.
- Run the pinned official audit on the final tree; update the scorecard (R582) and record results in `console/docs/mcp-conformance.md`.
- At hard freeze: freeze wire/schema changes, update this plan with Final status per SEP, and keep only fixes for merged requirements.

### Release and after (2027-03-30)

- Record which Final SEPs the release contains, re-run required conformance sets and the six-language docs/site checks, and update the watchlist.
- Keep old protocol revisions supported in tests; do not remove `2025-11-25` / `2026-07-28` compatibility outside a separately approved breaking-change plan.

## 5. Definition of ready for any 2027-03-30 wire change

A SEP implementation starts only when all are true:

1. The PR is **Final and merged** (or the release page explicitly targets it and an owner approves the exception), and the final text has been read on a dated check.
2. The change is behind an opt-in flag or old/new shape negotiation where old clients could be affected; default behavior stays byte-identical until the owner approves a switch.
3. It has a focused test for the new wire shape plus regression coverage for `2026-07-28` and `2025-11-25`; conformance baseline changes are separate and documented.
4. `tools/list` bytes/surface pin/prefix hashes, version, tool count, thresholds and site facts are unchanged unless the task explicitly says otherwise and the standard generated-file/gates proof is updated.
5. There is a dated proof in `console/docs/proof/` and the watchlist/readiness document is updated with the new status.

## 6. Open owner decisions and links

- **Publish 0.1.76** (no `npm publish`, no tag until the owner decides) and **`@cloudflare/vite-plugin` 1.72.4 -> 2.2.3** migration (requires `cloudflare.config.ts`; dedicated round with build/workerd/deploy verification).
- **D15**: whether the official conformance CI job stays informational or becomes blocking. R611 adds the informational job for one week (until 2027-01-08); until the owner decides, it stays `continue-on-error: true` and the pinned summary with the A-F scorecard remains the reference.
- **SEP-2792 default**: resolved by the owner in R588, default is `MCP_USER_LANGUAGE=on` (`off` restores old behavior); R601 adds fail-closed `400 HeaderMismatch (-32020)` and gateway cache-key language/header fields; remaining Final-only semantics wait for Final/merge.
- Related files: [R580 research](../../console/docs/research/round43-2026-12-30.md), [R581-R591 delivered and R592-R593 queue](../../console/docs/research/round43-task-queue.md), [watchlist](../../console/docs/spec-2027-03-30.md), [user language](../../console/docs/user-language.md), [conformance audit](../../console/docs/mcp-conformance.md), [release note 0.1.76](../../console/docs/release-notes-0.1.76.md).
