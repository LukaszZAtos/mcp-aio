# R261 — Bug hunt in R243, R248, R251, R252 and R254 code

Date: 2026-12-19. Base: `main` at `57a80ec9` (pulled with
`git pull --rebase origin main` before the review; rebased onto `cce68bee`,
which adds R259, R260, R262 and R263, before the push). The rebase kept the
upstream CHANGELOG entries next to the R261 entry; R260 had already updated
the CIMD draft-03 row in the watchlist and R263 refreshed the official audit
document, so the R261 watchlist edit keeps the R260 row, cites the R263
refresh and fixes the T52 audit claims. Version stays 0.1.72 with
390 tools in 52 groups, 88 suites, 7 client profiles and 20 hosts. No threshold,
gate, ranking, frozen set, profile, tool or `src/` change. `console/p3/` was not
touched.

## Confirmed defects fixed (each with a regression test in an existing suite)

1. **History query and task_success baseline stopped at the newest 500 entries
   (R248 / R243)**
   - Files: `console/agent-env-mcp-server/src/store/prompt-history.ts`,
     `console/agent-env-mcp-server/src/tools/context-optimizer.ts`,
     `console/agent-env-mcp-server/src/tools/continuous-improvement.ts`.
   - R248 changed `action: "history"` from `list({ limit })` to
     `list({ limit: 500 })` before filtering. `PromptHistoryStore.list` caps the
     returned entries at 500 after reversing the file, so an old match beyond
     the newest 500 entries was still hidden (the tool comment says the query
     searches all stored history). The same cap truncated the `task_success`
     before baseline in `collectContextExperimentMetrics` even though it skips
     `context_optimizer` entries.
   - Fix: `PromptHistoryStore.list` accepts `match` (a predicate applied to
     every stored entry before newest-first slicing) and `scanAll` (all stored
     entries without the 500-entry response cap). The history tool filters with
     `match` and then applies `limit`; the baseline reads with `scanAll: true`.
   - Tests: `console/tests/context-optimizer.test.ts` section 10 appends 600
     entries after the oldest `needle` entry and checks `query: "needle"` still
     returns it; `console/tests/context-ci-hook.test.ts` step 10 appends 600
     failed entries and checks `taskSuccessBefore` equals `1/603` rounded to
     4 decimals.

2. **Cycle context counts dropped direct store feedback beside ledger rows
   (R243)**
   - File: `console/agent-env-mcp-server/src/tools/continuous-improvement.ts`.
   - `collectCycleInput` set `records` to `max(ledger rows, snapshot feedback)`
     but took `success`/`partial`/`failed`/`unknown` only from the ledger
     whenever any ledger row existed. With one ledger row and one direct
     `ContextOptimizerStore.applyFeedback()` call, the cycle reported `records=2`
     with only the ledger counts, so the breakdown did not sum and the direct
     feedback was invisible (docs say direct store feedback is visible too).
   - Fix: when the snapshot holds more feedback than the ledger, all four
     counts come from the snapshot; otherwise the ledger counts stay as before.
     `records` remains the larger of the two.
   - Test: `console/tests/context-ci-hook.test.ts` step 9 adds direct store
     feedback after the ledger rows and checks `contextOutcomes=3`,
     `success=2`, `failed=1` and that the counts sum to `records`.

3. **Watchlist claimed the T52 official conformance run was still missing
   (R254)**
   - File: `console/docs/spec-2027-03-30.md`.
   - R254 was committed three minutes before R253/T52
     (`cba1c173`), which added the dated one-time official conformance   audit (`console/docs/mcp-conformance.md`, `console/docs/proof/r253-t52-mcp-conformance.md`),
     refreshed in R263 after R251/R252/R260.
     The watchlist row for SEP-3405 still said "still-missing dated official
     conformance run (T52)" and item 4 in "What needs work" still asked to run
     the audit.
   - Fix: row 2 now cites the dated one-time R253/T52 audit, links
     `mcp-conformance.md`, notes the open CI gate decision D15 and points to the
     missing-fixture follow-ups; item 4 now asks to decide the CI job after
     those follow-ups. The Links section links the audit and the R253 proof.
   - Test: `console/tests/transport-conformance.test.ts` section 12 reads the
     watchlist, the audit document and the R253 proof; it asserts the links
     exist, the audit document and dated proof are present, the stale claims
     are gone and D15 is still recorded.

## Documentation wording corrected (R243)

- `console/docs/context-optimizer.md` described the `task_success` before/after
  direction in reverse ("feedback outcome score -> prompt-history baseline").
  Code and `console/docs/continuous-improvement.md` use prompt-history baseline
  as before and feedback outcome score as after; the sentence now matches.
  The existing assertions in `context-ci-hook.test.ts` (`task_success` before
  `1/3` from prompt history, after `1` from feedback) cover the code order.

## Reviewed, no confirmed defect (left unchanged)

- **R251 auth matrix** (`console/tests/transport-conformance.test.ts` section
  11): every `expect: 401`/`403` row also asserts the real error code, positive
  rows assert the handler payload (`tools`, `artifacts`, `ok`, ticket format),
  unauthorised `/mcp` rows assert no `"tools"` key, and the run printed
  `R251 auth parity matrix: 119 rows passed (116 matrix rows + 3 positive
  protocol rows)`. No false positive or missing 401/403 code assertion found.
  No file changed.
- **R252 MCP Apps relay** (`console/agent-env-mcp-server/src/mcp-apps/views.ts`):
  inbound messages require `event.source === window.parent`, pin the parent
  origin on first contact, reject other origins, require JSON-RPC 2.0 and a
  pending string/number id with `result`/`error`; only
  `ui/notifications/tool-result` (object params) and
  `ui/notifications/host-context-changed` are accepted notifications; outbound
  posts target `window.parent` at the pinned origin after the handshake; a page
  without a host parent prevents inbound messages and sets `data-standalone`.
  The CSP meta tag lists explicit `none` directives and no view uses a relay or
  network API. Every view passed the section 7 negative and positive checks. No
  file changed.
- **R254 other links and claims**: every inline repository path and relative
  link in `console/docs/spec-2027-03-30.md` exists; the CIMD, `_meta`, Events
  `title`, Tasks, `groups/list` and SEP-2792 claims match the code and tests;
  only the T52 audit claim was stale and is fixed above.

## Files changed

- `console/agent-env-mcp-server/src/store/prompt-history.ts`
- `console/agent-env-mcp-server/src/tools/context-optimizer.ts`
- `console/agent-env-mcp-server/src/tools/continuous-improvement.ts`
- `console/tests/context-optimizer.test.ts`
- `console/tests/context-ci-hook.test.ts`
- `console/tests/transport-conformance.test.ts`
- `console/docs/context-optimizer.md`
- `console/docs/spec-2027-03-30.md`
- `console/docs/proof-security/dependency-scan.md` (regenerated on the
  rebased tree: source lines 171389 -> 171407; `high=0 medium=82 files=316
  packages=393 surfacePin=match`)
- `console/CHANGELOG.md` (entry under 0.1.72)
- `console/docs/proof/r261-bug-hunt.md` (this proof)

## Gates run

- `cd console && npx tsx tests/context-optimizer.test.ts` — exit 0.
- `cd console && npx tsx tests/context-ci-hook.test.ts` — exit 0.
- `cd console && npx tsx tests/transport-conformance.test.ts` — exit 0,
  section 12 passed (`R251 auth parity matrix: 119 rows passed (116 matrix rows
  + 3 positive protocol rows)`), `TRANSPORT CONFORMANCE SUITE PASSED`.
- `cd console && npm run lint` — exit 0 (`tsc --noEmit`).
- `cd agent-env-mcp-server && npm run verify:docs` — exit 0; 29 files, 171
  links, 59 anchors, every link resolves, every number matches the registry.
- `MCP_AIO_DIR=. node scripts/check-facts.mjs` (root) — exit 0; `facts match:
  0.1.72 with 390 tools in 52 groups, 88 test suites, 7 client profiles (local
  checkout)`.
- `cd console && npm run security:scan` — exit 0; `high=0 medium=82 files=316
  packages=393 poisoningTools=382 poisoningSkills=6 poisoningBridge=0
  poisoningBlocking=0 poisoningWarnings=0 surfacePin=match
  surfaceManifest=match`; report refreshed in the commit.
- `cd console && npm test` — exit 0; `ALL 88 ALL-IN-ONE MCP PLATFORM TEST
  SUITES PASSED`, no suite added or removed.
