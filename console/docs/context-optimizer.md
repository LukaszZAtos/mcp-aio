# Context optimizer (R225)

The context optimizer is one task-start orchestrator that turns local workspace
knowledge into a small, cited context pack. It answers the question "what does
the agent need to know before starting this task?" with fewer tokens and less
noise than dumping every store into the prompt.

- Tool: `context_optimizer` (group `optimization_advice`, existing group, no new
  group).
- Code: `console/agent-env-mcp-server/src/tools/context-optimizer.ts`,
  `src/lib/context-optimizer.ts`, `src/store/context-optimizer.ts`,
  `src/store/prompt-history.ts`.
- Test: `console/tests/context-optimizer.test.ts` (runs in `console/ npm test`).

## When to use it

Call `context_optimizer` with `action: "pack"` at the start of a complex task,
after a handover, or after a long pause. Inject the returned `package` text
into the task context. After the task, call `action: "feedback"` with the item
ids you actually used and the task outcome.

The manual and the gateway start hint carry this rule. In the gateway profile,
reach the tool through `tool_search` and `tool_dispatch`; `coding`, `research`
and `ops` expose it directly.

## What it collects

All input is local workspace data under `AGENT_ENV_HOME`. The optimizer makes no
network calls. Each candidate keeps its source type and reference as a citation.

| Source | Store / source | Citation example |
| --- | --- | --- |
| Prompt history | `$AGENT_ENV_HOME/prompt-history.jsonl` (similar prompts) | `prompt_history:ph_...` |
| Handovers | handover store | `handover:hnd_...` |
| Handoff capsules | coordination hub capsules | `handoff_capsule:cap_...` |
| Repeated trace patterns | `trace_mine` (`mineToolSequences`) over traces | `trace_pattern:<tools>` |
| Verified facts | memory entries tagged `fact` or `verified` | `fact:<key>` |
| Memory | memory search hits | `memory:<key>` |
| Reflections | reflections and grounded reflections | `reflection:<id>` |
| Skills | skill store | `skill:<slug>` |
| Knowledge vault | knowledge vault entries | `knowledge:<slug>` |
| RAG | RAG search hits | `rag:<doc>#<chunk>` |
| Project instincts | promoted project instincts (opt-in) | `instinct:<id>` |

## Ranking, dedupe and hard budget

- Ranking combines query-term overlap, phrase match, source authority, recency
  (30-day decay), learned source-type weights and learned query-term weights.
- Duplicates are removed by content fingerprint and by citation: a duplicated
  excerpt or source reference is counted in `rejectedBy.duplicate`.
- Candidates below the minimum relevance are rejected as `lowRelevance`.
- The package is built greedily by relevance. An item that does not fit is
  shortened to the remaining room; if even a shortened item does not fit, it is
  counted in `rejectedBy.budget`. The final markdown package is checked against
  the hard token budget before it is returned.
- Token counts use `ceil(chars / 4)` (`estimateTokens`), so they are fast local
  estimates rather than a tokenizer run.

`action: "pack"` returns:

- `package`: markdown text ready to inject into task context, with one line per
  item and `[source: <type>:<ref>; relevance <score>]` on every line;
- `items`: structured items with `id`, `sourceType`, `sourceRef`, `citation`,
  `title`, `excerpt`, `relevance`, `tokens`;
- `metrics`: `maxTokenBudget`, `packageTokens`, `sourceTokens`,
  `candidateItems`, `includedItems`, `rejectedItems`, `rejectedBy`
  (`duplicate`, `lowRelevance`, `budget`), `reductionPct`;
- `packId`, `sourcesUsed`, `promptHistory` (enabled flag, entries considered,
  skipped lines) and `weightsUsed`.

An empty workspace returns a small package that says no matching context was
found; it never fails and never exceeds the budget.

## Token budget

- Default: 900 tokens (`AGENT_ENV_CONTEXT_PACK_BUDGET`, clamped to 200-4000).
- Per call: `tokenBudget` (200-4000) in `action: "pack"`, a hard limit.

## Prompt history

Prompt history stores one short JSONL entry per prompt-bearing tool call when
tracing records a call. Prompt-like top-level arguments are read from a fixed
list: `prompt`, `taskPrompt`, `query`, `intent`, `message`, `goal`, `task`,
`focusTopic`, `symptom`.

Each entry keeps only whitelisted fields: `version`, `id`, `ts`,
`contentHash` (SHA-256 of the redacted snippet), `snippet` (at most 200
characters), `profile`, `tool`, `toolsUsed` (up to 8), `inputTokens`,
`outputTokens`, `durationMs`, `outcome`, `source`, and optional `sessionId` and
`agent`. Full prompt text is never stored.

- File: `$AGENT_ENV_HOME/prompt-history.jsonl` (`AGENT_ENV_PROMPT_HISTORY_FILE`
  overrides the path).
- Enabled by default with `AGENT_ENV_PROMPT_HISTORY=1`; set
  `AGENT_ENV_PROMPT_HISTORY=0` to disable writing and reading.
- Size cap: `AGENT_ENV_PROMPT_HISTORY_MAX_BYTES`, default 4 MiB, enforced by the
  existing append-log rotation.
- Redaction: the snippet and every stored text field pass through the same
  `redactText` rules as trace logs and `security:scan`, plus values from the
  secret store. A redacted prompt is hashed after redaction.
- Inspect with `action: "history"` (`limit`, optional `query` filter). The
  response reports `fullContentStored: false`.

## Feedback and learning

`action: "feedback"` takes `outcome` (`success`, `partial`, `failed`, `unknown`),
optional `packId` (default: latest pack for the session, then latest pack), and
`usedItemIds` (for example `["item-1", "item-3"]`). Unknown item ids are ignored.

- Source-type weights move by up to 0.06 per feedback: used sources with a
  successful outcome rise, unused sources with a successful outcome fall, and a
  failed outcome lowers the sources in the pack. Weights stay within 0.5-1.8.
- Query-term weights move by 0.03 per feedback: a successful outcome with used
  items raises them, a failed outcome lowers them; a successful outcome with no
  used items lowers them. Weights stay within 0.75-1.3.
- Learning is keyed by source type and query term only. There are no rules by
  tool id or tool name.
- The feedback response includes `usedItemIds`, `unusedItemIds`, `feedback`
  (deltas), `weights` and an `outcomeLedgerId`. A line is appended to the
  outcome ledger with `source: "context_optimizer"` and
  `kind: "context_pack_feedback"`; it stores `workPerformed: false` and item
  metadata only.
- State file: `$AGENT_ENV_HOME/context-optimizer.json`
  (`AGENT_ENV_CONTEXT_OPTIMIZER_FILE` overrides the path). It stores pack item
  metadata and redacted query terms, and the learned weights. It does not store
  excerpts or prompt text. Packs are capped at 50 and feedback records at 200.

Use the verdict from `outcome_record` or `submit_feedback` when available; the
optimizer records a separate ledger line and does not change those tools.

## Continuous Improvement hook (R243)

`context_optimizer feedback` feeds the Continuous Improvement cycle
(`console/docs/continuous-improvement.md`) as category `context`:

- The outcome ledger row now carries `packId`, `feedbackId`, `feedbackAt`,
  `usedItemIds`, `unusedItemIds`, `sourceDeltas`, `termDelta`,
  `workPerformed: false`, `sourceTokens`, `packageTokens`, `includedItems`,
  `usedItems` and `relevanceAccuracy`. The feedback response repeats the last
  five fields under `metrics`.
- The cycle reads both the ledger row and the store snapshot, so it reports
  `dev_context_outcomes` for successful and failed feedback. A failed feedback
  raises severity by `failed / records`; with no failures severity is 0.35.
- `ContextOptimizerStore.experimentSnapshot()` aggregates real packs and
  feedback for R226: mean source tokens per pack -> mean package tokens per
  pack, clamped mean ranker relevance of packed items -> observed used/included
  share, prompt-history work outcome baseline -> feedback outcome score
  (success 1, partial 0.5, failed 0, unknown excluded), and cost through
  `tokenBudgetCallCostUsd` on the same token means.
- A `continuous_improvement_experiment` with `category: "context"` fills
  omitted `options.before`, `options.after` and missing secondary metric values
  (`relevance_accuracy`, `task_success`, `cost`) from this real R225 data and
  returns `contextMetrics`. Explicit values still win when supplied.
- No new ranking rule, store or ledger is added; the R225 weights still move
  only by source type and query term.

## Security

- Redaction: every title, excerpt, source reference and query in the package
  passes through `redactText` with additional secret-store values before it is
  scored or emitted. The package never includes a raw secret.
- Workspace only: reads only the local stores listed above. No network call.
- Admin settings: the environment switches and budget are server configuration
  (`AGENT_ENV_PROMPT_HISTORY`, `AGENT_ENV_PROMPT_HISTORY_MAX_BYTES`,
  `AGENT_ENV_CONTEXT_PACK_BUDGET`), not tool parameters.
- Existing consent, auth and budget checks run before the tool handler, as for
  every MCP tool call.

## Verification

```sh
cd console
npx tsx tests/context-optimizer.test.ts
npx tsx tests/context-ci-hook.test.ts
```

The suite checks: hard budget, no duplicate citations or excerpts, every item
has a source citation, redaction of keys and bearer tokens, prompt history
whitelist/snippet cap/redaction/disable switch, feedback weight direction,
empty state, tool registration and profile reachability, and a four-task frozen
before/after measurement (raw source excerpts vs packed context).

Proof, gate results and the measurement table: `console/docs/proof/r225-context-optimizer.md`.
R243 hook proof: `console/docs/proof/r243-context-ci-hook.md`.
