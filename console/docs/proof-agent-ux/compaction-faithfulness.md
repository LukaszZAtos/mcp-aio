# Compaction faithfulness report (R453 / T178)

Measured: 2026-12-22T00:54:32.883Z
Set: `r453-compaction-faithfulness` (R453 / T178 (round 40)), frozen 2026-12-22, 12 tasks
Set file: `console/scripts/compaction-faithfulness-tasks.json` · SHA-256 `81f94c242d2b9234c6305f3001272907664c87ccb88856bdf94748956540822e`

## Prompt and model settings

- System prompt: "You answer a question using only the tool result provided. Reply with a short answer that contains the exact facts needed to answer the question. Do not use outside knowledge."
- User prompt template: "Question: {{question}}\n\nTool result:\n{{result}}\n\nAnswer with only the facts needed to answer the question."
- Model: `gpt-4o-mini` (openai-compatible), temperature 0, max tokens 400, base URL `https://api.openai.com/v1`, API key present: false (none)

## Deterministic half (compacted result keeps the facts the question needs)

Passed 12/12 tasks.

| Task | Policy | Full chars | Compacted chars | Reduction | Est. tokens full → compacted | Missing facts |
| --- | --- | ---: | ---: | ---: | ---: | --- |
| `json-deployment-trim` | `json_list_trim` | 5275 | 564 | 89.3081% | 1319 → 141 | none |
| `log-tail-errors` | `log_head_tail_errors` | 3930 | 278 | 92.9262% | 983 → 70 | none |
| `file-head-tail-export` | `head_tail_compact` | 3931 | 432 | 89.0104% | 983 → 108 | none |
| `grep-matches-trim` | `grep_query_aware_trim` | 1374 | 187 | 86.3901% | 344 → 47 | none |
| `table-region-totals` | `table_top_rows_trim` | 718 | 128 | 82.1727% | 180 → 32 | none |
| `network-failed-requests` | `failed_requests_only` | 222 | 77 | 65.3153% | 56 → 20 | none |
| `performance-trace-compact` | `trace_insight_compact` | 524 | 198 | 62.2137% | 131 → 50 | none |
| `artifact-annotated` | `artifact_pointer_trim` | 134 | 78 | 41.791% | 34 → 20 | none |
| `task-queue-summary` | `task_counts_compact` | 866 | 105 | 87.8753% | 217 → 27 | none |
| `test-output-tail` | `test_output_failures` | 1353 | 168 | 87.5831% | 339 → 42 | none |
| `memory-search-compact` | `memory_latest_first` | 300 | 137 | 54.3333% | 75 → 35 | none |
| `console-messages-summary` | `console_group_repeats` | 581 | 175 | 69.8795% | 146 → 44 | none |

## Model half

**Model half: NOT RUN.** compaction-faithfulness: model half not run: pending key: set EVAL_MODEL_API_KEY (or OPENAI_API_KEY) and rerun from console/: EVAL_MODEL_API_KEY=... npx tsx scripts/compaction-faithfulness.mts (current model setting without a key: gpt-4o-mini)

No model score is reported for this run. The deterministic half above is complete and unchanged.

The first run of this frozen set is published unchanged. A later rerun is a regression value, not a new first-run result; the set file and its sidecar are read-only.
