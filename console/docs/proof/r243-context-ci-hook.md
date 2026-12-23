# R243 proof: R225 context optimizer -> R226 Continuous Improvement

Base: `main` after R225 (`a252fc9c`). Version stays 0.1.72; no new MCP tools
(397 tools, 53 groups, 88 suites, 7 profiles), no threshold, frozen set, limit
or ranking change, no `src/` change, no publish or tag.

## What was connected

1. **`context_optimizer feedback` -> outcome ledger -> cycle.**
   `console/agent-env-mcp-server/src/tools/context-optimizer.ts` adds
   `sourceTokens`, `packageTokens`, `includedItems`, `usedItems` and
   `relevanceAccuracy` to the `source: context_optimizer`,
   `kind: context_pack_feedback` outcome row and returns the same values under
   `metrics`. `workPerformed: false` stays.
2. **Real R225 snapshot.** `ContextOptimizerStore.experimentSnapshot()` in
   `console/agent-env-mcp-server/src/store/context-optimizer.ts` aggregates
   stored packs and feedback:
   - `tokens_pack`: mean source tokens per pack -> mean package tokens per pack;
   - `relevance_accuracy`: mean ranker relevance of packed items clamped to
     0..1 -> observed used / included share across feedback;
   - `task_success`: mean feedback outcome score (success 1, partial 0.5, failed
     0, unknown excluded) and prompt-history baseline work outcome score
     (entries from `context_optimizer` excluded);
   - `cost`: `tokenBudgetCallCostUsd` for the mean source and package tokens
     (zero output tokens, model pricing catalog).
3. **Cycle category `context`.**
   `collectCycleInput` in
   `console/agent-env-mcp-server/src/tools/continuous-improvement.ts` reads
   both the ledger rows and the R225 snapshot. `buildCycleProposals` in
   `console/agent-env-mcp-server/src/store/continuous-improvement.ts` creates
   `dev_context_outcomes` for successful and failed feedback. Severity is
   `failed / records` when a failure exists, otherwise 0.35. Summary and
   evidence carry the real before/after metrics; the category `context`
   proposal keeps `expectedMetrics: [tokens_pack, relevance_accuracy,
   task_success, cost]`.
4. **Experiment deltas from real data.**
   `registerContinuousImprovementTools` receives `contextOptimizer` and
   `promptHistory` from `runtime.ts`. For `category: context`:
   - `record` fills omitted `options.before` (mean source tokens per pack) and
     missing secondary before values from R225;
   - `measure` fills omitted `options.after` (mean package tokens per pack) and
     missing secondary after values from R225 feedback, preserving before
     values and returning `contextMetrics`;
   - explicit caller values still work.
5. **Demo and test.**
   `console/scripts/continuous-improvement-demo.mts` part 2 runs the real flow
   through the registered tools. `console/tests/context-ci-hook.test.ts` runs:
   `context_optimizer pack` -> `feedback` -> `continuous_improvement_cycle` ->
   `continuous_improvement_experiment record` (no before) -> `measure` (no
   after) -> `continuous_improvement_report`, then a failed feedback round.
   The test is added to the `console/package.json` `test` chain.

## Measured real flow (test/demo run)

From the R225 store on the real stubs in the test:

- pack: `sourceTokens=731`, `packageTokens=350`, reduction 52.12%;
- feedback: `success`, `usedItems=3/3`, `relevanceAccuracy=1`, one outcome row
  `source=context_optimizer`, `kind=context_pack_feedback`;
- cycle: `dataSources.contextOutcomes=1`, deviation `dev_context_outcomes`,
  context proposal with four expected metrics;
- experiment record (no manual before): `before=731`, secondary before
  `relevance_accuracy=0.995`, `task_success=0.3333` (1 success / 2 failed in
  prompt history), `cost=0.00010965 usd`;
- measure (no manual after): `after=350`, `delta=-381`, `deltaPct=-52.1204%`,
  `meetsHypothesis=true`; secondary after `relevance_accuracy=1`,
  `task_success=1`, `cost=0.0000525 usd`;
- report: `tokens_pack` down improving, `relevance_accuracy` up improving,
  `task_success` up improving, `cost` down improving (the KPI table rounds USD
  to 4 decimals; raw cost is in `secondaryMetrics`/`contextMetrics`);
- failed feedback round: `dataSources.contextOutcomes=2`, one failed and one
  successful, severity rises above the success-only baseline.

## Checks

Run on the final tree after rebase onto `origin/main` (`481fe10c`):

- `console/tests/context-ci-hook.test.ts`: ok (pack -> feedback -> cycle, real
  experiment deltas, KPI report, failure handling)
- `console/tests/continuous-improvement.test.ts`: ok
- `console/tests/context-optimizer.test.ts`: ok
- `console/tests/site-improvement-data.test.ts` and
  `console/tests/site-context-optimizer-data.test.ts`: ok (the site data test
  now asserts the R225-on-main wording and the R243 connection in the guide)
- `npx tsx scripts/continuous-improvement-demo.mts`: ok (example + real R225
  flow)
- `console` `npm run lint`: exit 0
- `console` `npm run build`: exit 0 (client + server)
- `console` `npm run i18n:gate`: exit 0 (108 UI files + server files)
- `console` `npm run security:scan`: exit 0; `high=0 medium=80 files=315
  packages=394 poisoningTools=382 poisoningSkills=6 poisoningBridge=0
  poisoningBlocking=0 poisoningWarnings=0 surfacePin=match
  surfaceManifest=match`; report regenerated
- root `MCP_AIO_DIR=. node scripts/check-facts.mjs`: exit 0 (397 tools in 53
  groups, 88 suites, 7 profiles, version 0.1.72, local checkout)
- `agent-env-mcp-server` `npm run verify:docs`: exit 0 (29 files, 171 links,
  console catalogue agrees)
- `agent-env-mcp-server` `npm test`: exit 0, 557 passed, 0 failed
- full `console` `npm test`: exit 0; `ALL 88 ALL-IN-ONE MCP PLATFORM TEST
  SUITES PASSED`, including `context-ci-hook.test.ts`

## Rebase note

Rebased onto `origin/main` at `481fe10c` (includes R239, R244, R245, R246,
R247 and R249). Conflicts in `console/CHANGELOG.md` (kept both sides),
`console/package.json` (kept the upstream test additions and appended
`context-ci-hook.test.ts`) and `console/docs/proof-security/dependency-scan.md`
(regenerated by `security:scan`) were resolved. No gate threshold changed.

## Not changed / follow-up

- No `src/` change. The R238 public site copy still says the R225 hook is in
  progress and needs a separate site change after R241.
- No ranking rule by tool id or name was added.
- No new tool, store or ledger; R225 feedback lines and experiments stay in
  their existing stores.
