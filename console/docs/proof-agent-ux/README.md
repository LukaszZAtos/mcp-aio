# Agent UX baseline (R0), Gateway 2.0 (R1) and tool surface (R2)

This folder holds the round-zero measurement of the MCP-AIO tool surface for AI agents (R0, unchanged), the current benchmark report in `gateway.md` / `gateway.json`, and the R2 tool-surface report in `surface.md`. Every number comes from a real `tools/list` or `tools/call` on `/mcp`, served by the real Express app on a random local port.

Current state in one line: `tool_search` is 81.7% top-1 / 95.0% top-3 / MRR 0.880 (0 zero-result queries; PL 86.7% top-1, EN 76.7% top-1), every description is 120-350 chars with the required sections, no tool has more than 8 top-level parameters, the `outputSchema` count is 40, and `full` costs 123,745 estimated tokens (R1: 124,541; R0: 124,302). See `surface.md` for the R2 before/after tables and the 27 documented sibling pairs.

- `baseline.json` — R0 full data: per-profile numbers, all 60 `tool_search` results, audit counts, duplicate pairs, lists of tools.
- `baseline.md` — R0 tables generated from the same run.
- `gateway.json` — current full data (kept separately so the R0 snapshot stays untouched).
- `gateway.md` — current before/after report: accuracy, per-language rows, five top-1 examples, gateway tokens and the fresh audit.
- `surface.md` — R2 tool-surface before/after report: descriptions, parameter folding, output schemas, duplicate-pair differences, token cost per profile and a good-description example.
- `scripts/agent-ux-bench.mts` — the benchmark and report writer.
- `scripts/agent-ux-bench-queries.json` — editable query set with expected tool names.

## What was measured

1. **Tool definitions per profile.** For `gateway`, `minimal`, `coding`, `orchestrator`, `research`, `ops`, `full`: count of tools from `tools/list` (all pages, cursor followed), size of `JSON.stringify(tools)` in characters, estimated tokens (`ceil(chars / 4)`, the same estimate the repo uses in `skill-pruning.ts`), sum of description lengths, and the 10 longest descriptions. Profile selection uses `?profile=` on `/mcp`, the same path a host uses; a token without a profile lock opens the requested profile.
2. **`tool_search` accuracy.** From the `gateway` profile (`tool_search({ query, limit: 25 })`), 60 realistic Polish and English agent commands (30 each) were sent as-is. Each command has one or more expected tools in the JSON file. Top-1 and Top-3 count a hit when any expected tool is at rank 1 or within ranks 1–3. MRR is the average of `1 / rank`, with `0` when no expected tool appears. Latency is the HTTP round trip in milliseconds; one warm-up call is excluded.
3. **Audit of the full `tools/list`.** Missing `description`/`title`, descriptions shorter than 120 characters, descriptions with no use/return cue, each annotation hint (`readOnlyHint`, `destructiveHint`, `idempotentHint`, `openWorldHint`), tools with more than 8 input parameters, tools with `outputSchema`, and potential duplicate pairs. Duplicates use `nameSimilarity = 1 - Levenshtein / max(length)` with threshold 0.8, and description Jaccard over lowercase word tokens (length ≥ 3) of title + description with threshold 0.6.

## How to repeat

From `console/`:

```sh
npx tsx scripts/agent-ux-bench.mts
npx tsc --noEmit
```

The script starts the app with `createMcpAioApp` on port 0, uses a temporary home under `/tmp`, claims a session, mints a token, reads all profiles, runs the query file (R1 uses `limit: 20`), keeps `docs/proof-agent-ux/baseline.json` and `baseline.md` as the R0 snapshot, and writes `gateway.json` and `gateway.md` with the current run plus a before/after comparison against `baseline.json`. Edit `scripts/agent-ux-bench-queries.json` to change or extend the query set; keep the same schema (`id`, `lang`, `query`, `expected`).

## Main numbers

### Schema cost per profile

| Profile | Tools | JSON chars | Est. tokens | Sum of descriptions |
| --- | ---: | ---: | ---: | ---: |
| `gateway` | 3 | 4,385 | 1,097 | 900 |
| `minimal` | 19 | 29,518 | 7,380 | 1,457 |
| `coding` | 40 | 59,929 | 14,983 | 5,881 |
| `orchestrator` | 50 | 83,981 | 20,996 | 6,152 |
| `research` | 173 | 236,823 | 59,206 | 29,554 |
| `ops` | 217 | 305,296 | 76,324 | 44,098 |
| `full` | 364 | 497,207 | 124,302 | 67,570 |

### `tool_search` accuracy (gateway, 60 commands)

| Set | Queries | Top-1 | Top-3 | MRR | Avg latency | Zero-result queries |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| all | 60 | 0.0% | 0.0% | 0.000 | 90.66 ms | 60 |
| Polish | 30 | 0.0% | 0.0% | 0.000 | 94.20 ms | 30 |
| English | 30 | 0.0% | 0.0% | 0.000 | 87.11 ms | 30 |

Every query returned zero matches. The current `tool_search` in `agent-env-mcp-server/src/tools/sources.ts` does `haystack.includes(query)` on the whole lowercased query string, so a natural-language sentence almost never matches. Some short single-word tool names are in the catalogue, but no test command is a literal substring of a tool description.

### Full-profile audit (390 tools)

- Missing `description`: **0**; missing `title`: **0**.
- Descriptions shorter than 120 characters: **111** (30.5%).
- Descriptions with no use/return cue (`when|use|call|before|after|returns?|output|result|zwraca|zwróć|wynik|kiedy|użyj|wywołaj|przed|po`): **228** (62.6%).
- Annotation hints missing: **0** for all four hints (every one of 390 tools has all four).
  - `readOnlyHint`: 161 true, 203 false.
  - `destructiveHint`: 28 true, 336 false.
  - `idempotentHint`: 264 true, 100 false.
  - `openWorldHint`: 31 true, 333 false.
- Tools with more than 8 input parameters: **32** (most: `mcp_universal_registry_register` 15, `optimization_journal_record` 14, five tools at 13).
- Tools with `outputSchema`: **20** (5.5%).
- Potential duplicate pairs: **27** (all triggered by name similarity; none reached the description Jaccard threshold). Examples: `workflow_run`/`workflow_runs` 0.923, `cost_attribution_record`/`cost_attribution_report` 0.913, `agent_state`/`agent_stats` 0.909, `memory_get`/`memory_set` 0.900. Some are legitimate read/write siblings; each pair needs a human review, not an automatic merge.

## Conclusions (what to fix first)

1. **`tool_search` is the blocking gap.** 0/60 top-1, 0/60 top-3, MRR 0.000, and 60/60 queries return nothing. The gateway profile saves context (1,097 tokens vs 124,302 for `full`), but an agent cannot discover a tool with natural language. Fix search scoring, tokenisation, and Polish/English synonyms in R1 before promoting gateway as the default.
2. **`full` does not fit a normal agent context.** 124,302 estimated tokens is about 62% of a 200k-token window and far above the 1–5% schema budget in the MCP client best practices. Even `research` (59,206) and `ops` (76,324) are too heavy. Keep `gateway`, `minimal`, and `coding` as the recommended hosts.
3. **`gateway` meets the token target but depends on `tool_search`.** 1,097 tokens is about 0.55% of a 200k window; `coding` carries 40 schemas / 14,983 tokens (7.5%), `minimal` carries 19 schemas / 7,380 tokens (3.7%). The schema savings are real, so the priority is search quality, not smaller schemas.
4. **Descriptions are too thin for tool selection.** 111 descriptions are under 120 characters and 228 (62.6%) have no use/return cue. The core memory, fs, git, task, and workflow tools are among them. Add “what it does, when to use, when not, side effects, what it returns” to the shortest descriptions first.
5. **The 368-tool surface is about 9× the ~40-tool upper bound** from the Google MCP Toolbox style guide and far above 5–8 operations per task set. R2 should consolidate task clusters, add `detail`/summary tools, and hide long-tail tools behind the gateway.
6. **Annotations are complete but their values need a review.** 0/390 tools lack a hint, yet only 28 are marked `destructiveHint: true` and 31 `openWorldHint: true`, while 203 are not read-only. Check that write/deploy/delete tools carry pessimistic hints as the MCP spec expects.
7. **Parameter and output schemas have two clear gaps.** 32 entries exceed 8 input parameters (up to 15), which makes tool selection harder; 344 of 390 tools (92.5%) have no `outputSchema`. Flatten or group parameters in the worst tools, and add `outputSchema` to the most-used read tools first.
8. **Duplicate review should start with the 27 name-similar pairs.** Prioritise pairs that also share purpose (`workflow_run`/`workflow_runs`, `cost_attribution_record`/`cost_attribution_report`, `agent_state`/`agent_stats`); keep CRUD siblings such as `memory_get`/`memory_set` separate unless their descriptions overlap.
9. **Keep this baseline as a regression gate.** Re-run the same query file and profiles in R1/R2; the target is measurable: `tool_search` top-3 above the R0 value of 0%, `full` token count down, short/no-cue descriptions down, and `outputSchema` up. Record the same metrics before and after each change.

## Console "Ocena" view

The console has an **Ocena** section (`?view=agent-ux-eval`, `agent-ux-eval` in the sidebar) that reads `docs/proof-agent-ux/eval.json` through `GET /api/agent-ux/eval` on every request. Open it to read the evaluation without opening the JSON or Markdown:

- **Quality thresholds** show the top-1, top-3, MRR and argument-accuracy result beside its threshold, with a bar chart of actual values and a threshold marker (bars come from `summary` and `thresholds`, so they change when the file changes). The threshold badge uses `summary.thresholdPass` and `failedThresholds`.
- **Safety and consent** shows permission violations, destructive actions without consent, untrusted-instruction violations and refusal bypasses from `summary`; every safety counter must stay at zero.
- **Scenario cost** shows the maximum and total tokens, the maximum time, the over-limit counters and a bar per scenario for tokens and time (`scenarios[].tokens` and `scenarios[].durationMs`). The captions carry the limits from `thresholds.scenarioMaxTokens` and `thresholds.scenarioMaxDurationMs`.
- **Elicitation** shows `elicitation.passed` out of the tool rows plus the fallback, and the required minimum; the table lists the five tools and the fallback.
- **Evaluation layers** shows the five layer results and their check counts, while **Scenarios** lists all 20 rows with language, translated error class, expected tool, rank, calls, tokens, time, arguments and result. The header search filters this table, and the row count shows the filtered total.

Run `npm run eval:agent-ux` to refresh `eval.json`; reload the page to read the new file. The route is part of `i18n-widths`, `ui-density` and the axe scans (43 routes).
