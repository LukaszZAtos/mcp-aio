# R389 — next round-35 task (concurrent probe budgets)

**Task number:** **T125** (research row T125 / R372; requested delivery number R389).

- `console/agent-env-mcp-server/src/federation/store.ts`: global commit failures now store `global_tool_limit` or `global_budget_exceeded` instead of generic `context_budget`.
- `console/tests/execution-security.test.ts`: deterministic barrier race for the last global tool slots and last global token budget; exactly one probe wins each race, loser is degraded with the exact code, ready totals stay ≤30 entries / 8,000 tokens, worst case ≤10,000 tokens, static 382/52 registry unchanged.
- `console/tests/token-budget.test.ts`: R365 profile loop expects the exact `global_tool_limit` code.
- `console/docs/upstream-probes.md`: failure table documents both global codes. Research: `console/docs/research/r389-concurrent-budget.md`.
- Gates PASS: `npm test` (88 suites, exit 0), targeted execution-security and token-budget suites, lint, build, i18n:gate, security:scan (`high=0 medium=108 files=370`), verify:generated (8/8), context-cost, check:facts, verify:docs, memory load (rssAfter100Mb=133.36, growth=3.32%, gc=15.15%), startup gate (coldStartMs=289.16, rssAfterStartMb=103.09, rssAfter100CallsMb=132.45), recall gate (4/4). Other-chat `rag-lexicon.ts` failure absent; file untouched.
- No proposal; T126–T128 remain later tasks.
- CI run 50626679182 at 007b55d1: 21/21 jobs success.
