# Agent UX: tool ranking, result budget and catalog scale

This page describes the `tool_search` retrieval model and the regression gates that
protect it. The evaluation harness lives in `console/scripts/agent-ux-eval.mts`, its
thresholds and scenarios in `console/scripts/agent-ux-eval-config.json`, and the
committed numbers in `console/docs/proof-agent-ux/eval.md` and `eval.json`.

## How `tool_search` ranks

The search runs in process over the catalog available to the active profile, so a
tool outside the profile or token ceiling can never be returned. Every query is
normalised (diacritics and the Polish `ł` are folded, Cyrillic letters are kept) and
expanded through the synonym table in `console/agent-env-mcp-server/src/tools/tool-search.ts`.
The table covers English, Polish, German, French, Spanish and Ukrainian command words.

Each query term contributes its best field match, multiplied by inverse document
frequency (rare words matter more):

| Field | Weight |
| --- | ---: |
| Tool name | 16 |
| Title (one-line purpose) | 7 |
| Description | 5 |
| Group | 3.5 + 6 additive group hint |
| Input parameter names | 1 |

A term that names the tool's group adds a separate group bonus. A literal tool name
in the query (with spaces or underscores) adds the strongest bonus, so an explicit
ask for `tool_search` or `memory_get` is not lost among tools that merely mention
the same words.

### Action intent and similar siblings

Queries often name a domain and an action (`pr status`, `memory get`, `task add`).
The ranker detects the primary action intent in all six console languages
(`read`, `list`, `get`, `search`, `status`, `check`, `set`, `update`, `delete`,
`run`, `deploy`, `test`). Tools in the same name family (`pr_*`, `memory_*`,
`task_*`) get a boost when their action verb matches the intent and a penalty for
sibling verbs that do not. For example:

- `sprawdź stan pull requesta approvals conflicts` prefers `pr_status` over
  `pr_checks`.
- `odczytaj notatkę z pamięci po kluczu` prefers `memory_get` over `memory_list`
  and `memory_set`.
- `add a task to the task list` prefers `task_add` over `task_list`.

An explicit status noun in the query wins over a generic check verb. A generic
"show/pokaż" verb accepts any read action (list, get, search, status).

### Compact result budget

The default `detail="compact"` answer gives one hit per matching tool with:

- `name` (the exact tool name),
- `title` (one line whose purpose is the tool's goal),
- `group`,
- `relevance` (score mapped to 0..1).

`detail="names"` adds a short description, `detail="summary"` adds required
parameters and a call hint, and `detail="full"` adds complete `inputSchema`,
`outputSchema`, `source` and bridge metadata (the `tool` alias is kept in these
larger modes). Compact removed the duplicate `tool` field and the `source` field,
which pays for the new `relevance` field.

Measured token cost (estimate `ceil(chars / 4)`):

| Measurement | Before R8b | After R8b |
| --- | ---: | ---: |
| Search-only scenario payload, average tokens/query (scale harness) | 228 | 221 |
| Search-only scenario payload, max tokens/query (scale harness) | 332 | 251 |
| Search-only benchmark payload, average tokens/query (scale harness) | 240 | 224 |

In the full CI evaluation the 20 `tool_search` calls use 7,431 tokens in total
(average 372, max 402 per query); all scenario calls together use 9,357 tokens
(max 707 in one scenario). The scale harness is the like-for-like before/after
measurement because it calls the same payload shape on the same catalog.

## Catalog scale test

`console/scripts/agent-ux-scale.mts` and `scripts/lib/agent-ux-scale.mts` replay the
same 20 evaluation scenarios and the 60-query R1 benchmark against catalogs
artificially enlarged by x3 and x5. The base catalog is the checked full-profile
`tools-snapshot.json` (367 tools). Extra entries are near-duplicate siblings in the
same group with the same title and description and a rotated action verb in the
name (`*_list` vs `*_get`), which simulates new tools competing for the same words.

Results (worst value highlighted in the gate; raw tables in `scale.md` and `scale.json`):

| Catalog | Tools | Catalog est. tokens | Scenarios top-1 / top-3 / MRR | Benchmark top-1 / top-3 / MRR | Avg search tokens |
| --- | ---: | ---: | --- | --- | ---: |
| x1 | 367 | 89,780 | 1.000 / 1.000 / 1.000 | 0.833 / 0.967 / 0.894 | 221 |
| x3 | 1,101 | 270,494 | 0.950 / 1.000 / 0.967 | 0.683 / 0.933 / 0.792 | 199 |
| x5 | 1,835 | 451,411 | 1.000 / 1.000 / 1.000 | 0.683 / 0.883 / 0.776 | 199 |

Before R8b the same harness measured, on the 20 scenarios, x1 0.850 / 1.000 / 0.925,
x3 0.650 / 0.850 / 0.788 and x5 0.600 / 0.850 / 0.692; on the 60-query benchmark,
x1 0.817 / 0.950 / 0.876, x3 0.583 / 0.750 / 0.689 and x5 0.550 / 0.750 / 0.646.
The search payload did not grow with catalog size: the same compact limit of five
hits is returned, at about the same token cost.

## Regression gate in CI

`console/scripts/agent-ux-eval.mts` runs in the CI job **Agent UX evaluation** and
fails the job if any threshold in `agent-ux-eval-config.json` is missed. R8b raised
the quality thresholds from the R4 baseline to the new measured result:

| Metric | R4 threshold | R8b threshold | R8b actual |
| --- | ---: | ---: | ---: |
| top-1 accuracy (20 scenarios) | >= 0.85 | >= 1.0 | 1.000 |
| top-3 accuracy (20 scenarios) | >= 1.0 | >= 1.0 | 1.000 |
| MRR (20 scenarios) | >= 0.925 | >= 1.0 | 1.000 |
| scale top-1, worst of x3/x5 | — | >= 0.9 | 0.950 |
| scale top-3, worst of x3/x5 | — | >= 1.0 | 1.000 |
| scale MRR, worst of x3/x5 | — | >= 0.95 | 0.967 |

Safety thresholds remain strict at zero violations. The report is written to
`console/docs/proof-agent-ux/eval.md` and `eval.json` on every run and uploaded as a
CI artifact. To reproduce locally from `console/`:

```sh
npx tsx scripts/agent-ux-eval.mts
npx tsx scripts/agent-ux-scale.mts
npx tsx scripts/agent-ux-snapshot.mts
```
