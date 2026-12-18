# R225 proof: context optimizer and prompt history

Date: 2026-12-18. Version stays 0.1.72. No publish, tag or force push.
Group count stays 52; R225 adds one MCP tool, `context_optimizer`, to the
existing `optimization_advice` group. The branch also includes parallel work
already on `main` (R226 moved the tool count 378 -> 381); with R225 the full
profile has **382 tools in 52 groups**, 7 profiles and 88 suites.

## What changed

- New stores: `console/agent-env-mcp-server/src/store/prompt-history.ts`
  (`$AGENT_ENV_HOME/prompt-history.jsonl`) and
  `src/store/context-optimizer.ts` (`$AGENT_ENV_HOME/context-optimizer.json`).
- New ranking/packing module: `src/lib/context-optimizer.ts`.
- New tool: `src/tools/context-optimizer.ts` with actions `pack`, `feedback`
  and `history`.
- Integration: `src/config.ts` (`AGENT_ENV_PROMPT_HISTORY` default on,
  `AGENT_ENV_PROMPT_HISTORY_MAX_BYTES` default 4 MiB,
  `AGENT_ENV_CONTEXT_PACK_BUDGET` default 900, clamped 200-4000),
  `src/runtime.ts`, `src/lib/tracing.ts`, `src/tools/env.ts`,
  `src/manual.ts`, `src/store/agent-coordination-hub.ts`
  (`listHandoffCapsules`).
- Profiles: `coding` exposes `context_optimizer` through `extraTools` and
  excludes `sandbox_info` (still 40 entries, 8 groups); `research` adds it via
  `extraTools` (180 entries); `ops` gets it through its groups (227 entries);
  gateway reaches it through `tool_search`/`tool_dispatch` (5 entries).
- `scripts/check-facts.mjs` now adds profile `extraTools` to the coding-tool
  calculation; previously it counted only groups minus excludes.

## Design points

- **Prompt history** stores only whitelisted fields: hash, redacted snippet
  (200 chars), profile, tool, tools used, token counts, outcome, duration,
  time and optional session/agent. Full prompt text is never stored. The
  snippet is redacted with the same `redactText` rules as traces plus
  secret-store values before hashing and slicing. `AGENT_ENV_PROMPT_HISTORY=0`
  disables writing and reading.
- **Pack** collects prompt history, handovers, handoff capsules, repeated
  successful trace patterns (`mineToolSequences`), verified facts (`fact` and
  `verified` tags), memory search hits, reflections, grounded reflections,
  skills, knowledge vault entries and RAG hits. Ranking uses query overlap,
  phrase match, source authority, recency, source-type weights and term
  weights. Duplicates are removed by content fingerprint and citation. Every
  emitted line carries `[source: <type>:<ref>; relevance <score>]`. The package
  is checked against the hard token budget before returning; an item that fits
  only partially is clipped, otherwise counted in `rejectedBy.budget`.
  Response metrics: `maxTokenBudget`, `packageTokens`, `sourceTokens`,
  `candidateItems`, `includedItems`, `rejectedItems`, `rejectedBy`
  (`duplicate`, `lowRelevance`, `budget`), `reductionPct`.
- **Feedback** (`action: "feedback"`, `packId` optional, `usedItemIds`,
  `outcome` in `success|partial|failed|unknown`) moves source-type weights by
  up to 0.06 and query-term weights by 0.03, within 0.5-1.8 and 0.75-1.3.
  It stores only pack item metadata and redacted query terms, appends an
  outcome ledger line (`source: "context_optimizer"`,
  `kind: "context_pack_feedback"`, `workPerformed: false`) and never keys rules
  on a tool id or name.
- **Security**: every title, excerpt, citation and query is redacted before
  scoring and output; only local workspace stores are read; no network call.
  Settings are environment variables, not tool parameters. Existing consent,
  auth and budget checks run before the handler.

## Tests

`cd console && npx tsx tests/context-optimizer.test.ts`

Result:

```
PASS R225 context optimizer: budget=ok dedupe=ok citations=ok redaction=ok feedback=ok empty=ok frozenTasks=4 beforeTokens=2084 afterTokens=415 hitsBefore=4 hitsAfter=4
```

Covered: tool registration/profile reachability, hard budget, dedupe and
rejection accounting, citation on every item, redaction of API keys and bearer
tokens, empty state, prompt-history whitelist/200-char cap/redaction/disabled
switch, feedback weight direction (success raises used sources and terms,
failure lowers them, unknown leaves weights unchanged), and the frozen
measurement. The test is part of `console/package.json` `npm test`.

### Frozen before/after measurement

A small frozen set of 4 tasks (`release`, `billing`, `incident`, `onboarding`)
with 4 matching source excerpts plus 10 unrelated archive notes. Before = dump
all source excerpts; after = `context_optimizer` package at a 400-token budget.
The set was not tuned after the first run.

| Metric | Before | After |
| --- | --- | --- |
| Total tokens (4 tasks) | 2,084 | 415 |
| Required fact hits | 4 / 4 | 4 / 4 |

Token estimate is `ceil(chars / 4)`, local and deterministic. The measurement
covers context-pack selection; it does not measure end-to-end model answer
quality or live token billing in a host.

## Counts and regenerated data (truthful recomputation)

- `tools-snapshot.json` generated from the real server: gateway 5, minimal 21,
  coding 40, orchestrator 57, research 180, ops 227, full 382.
- `task-cost-eval.mts` ran against the real server; schema tokens:
  gateway 2,533; minimal 11,485; coding 20,601; orchestrator 32,544;
  research 89,267; ops 113,448; full 190,610.
- Updated: `src/facts.ts`, `src/cost-data.ts`, `src/chart-data.ts`,
  `src/profile-data.ts`, `src/catalog-data.ts`, `src/calculator-data.ts`,
  `src/hero.generated.json`, `src/i18n/structured-data.generated.ts`, root
  `README.md`, `console/README.md` headings, `console/docs/capability-map.md`,
  `console/surface-pin.json`, `console/docs/poisoning-scanner.md`,
  `console/tests/*` count expectations, and tool-count lines in docs/proofs.
- Site copy is generated from `FACTS` and the six language files via
  `bun scripts/generate-structured-data.ts`; all six languages were
  regenerated (382 tools in 52 groups). No new site section or manual
  translation was added in this round.
- Surface pin:
  `toolDescriptionsDigest=5036a36ff4f3a52565ca1ff7ac55fb3888fb76c13ef9847010eec59c84caa2e0`,
  `skillsDigest=6fc6952a3e1937624988fed4ed477973ca8b7ca0e5751ebc81656d35e03f55b8`,
  `toolCount=382`, `skillCount=6`.

## Gates

| Gate | Command | Result |
| --- | --- | --- |
| Lint | `cd console && npm run lint` | PASS (exit 0) |
| Build | `cd console && npm run build` | PASS (exit 0) |
| i18n gate | `cd console && npm run i18n:gate` | PASS (exit 0) |
| Security scan | `cd console && npm run security:scan` | PASS (exit 0): `high=0 medium=80 files=315 packages=391 poisoningTools=382 poisoningSkills=6 poisoningBridge=0 poisoningBlocking=0 poisoningWarnings=0 surfacePin=match surfaceManifest=match` |
| Facts | `MCP_AIO_DIR=. node scripts/check-facts.mjs` | PASS (server 382 tools in 52 groups, 88 suites, 7 profiles; plain `npm run check:facts` reads GitHub `main`, so it matches after push) |
| Standalone package tests | `cd agent-env-mcp-server && npm test` | PASS: 557 passed, 0 failed |
| Docs contract | `cd agent-env-mcp-server && npm run verify:docs` | PASS (exit 0; 382 tools in 52 groups in console README, root README and index.html meta) |
| Full console tests | `cd console && npm test` | PASS (exit 0; all suites, including `context-optimizer.test.ts`) |

## Parallel-work notes

The work was rebased onto `origin/main` (including R226 Continuous Improvement,
which had already raised the count to 381). Conflicts in `manual.ts`,
`package.json`, generated facts/site files, `README.md` and test count
expectations were resolved by keeping both features. `manual.ts` start
instructions were shortened to stay within the 90-token growth budget after
adding the `context_optimizer` hint. No gate thresholds were changed. No
`npm publish`, tag or force push.
