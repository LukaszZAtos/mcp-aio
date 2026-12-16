# R63 next-step hints proof

Generated: 2026-12-16T20:55:41.995Z

The stream runs 200 evaluation tasks in a temporary `AGENT_ENV_HOME`. Every task is one `tool_search` query (200 queries) followed by four tool steps (800 successful calls). 6 rounds of 12 workflows (72 warmup tasks) teach the pairs; the evaluation stream mixes 12 seen workflows and 4 unseen workflows (each unseen workflow repeats during the stream). Nothing reads user data or touches the network.

## Task boundary and thresholds

A transition pair is two consecutive successful calls in the same process, at most 5 minutes apart. An error breaks the pair, gateway meta-tools are skipped, and the sequence state is process memory only. A hint is returned only when the leading pair has at least 5 observations within the TTL and leads the next candidate by at least 1.5x on decayed weight; at most two names are shown, as `_meta.next_likely: [{ tool, p, n }]` in the tool result metadata. The state uses a 7-day decay half-life and the same 30-day TTL and 256 KB cap as R54.

## Wrong steps and tokens: baseline without hints vs hints

Both runs use the same seeded guess model (50% correct next tool when no hint is shown). The hint run follows a shown hint; when the hint is absent it uses the same guess model. Deterministic seeds make the comparison repeatable.

| Metric | Without hints | With hints | Difference |
| --- | --- | --- | --- |
| Wrong next steps | 278 | 39 | -239 |
| Wrong-step tokens | 132884 | 18642 | -114242 |
| Hint overhead tokens | 0 | 9209 | +9209 |
| Total task tokens (queries + steps + wrong steps + hints) | 301884 | 196851 | -105033 |

Wrong steps fall by 239 (85.97%). Net tokens saved: 105033 (34.79% of the baseline total). One wrong step is charged at 478 result tokens (the R54 measured average `tool_search` result); a successful step is 120 tokens and the average task query result is 365 tokens. Hint precision on transition hints: 100.0% (508/508); hints attached to the last tool of a task are billed and then expire at the task gap.

### Per chunk (20 tasks)

| Chunk | Tasks | Wrong without | Wrong with | Removed | Hints shown | Followed | Hint tokens | Net tokens saved |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | 20 | 22 | 6 | 16 | 54 | 48 | 880 | 6768 |
| 2 | 20 | 31 | 4 | 27 | 53 | 48 | 864 | 12042 |
| 3 | 20 | 30 | 6 | 24 | 53 | 48 | 864 | 10608 |
| 4 | 20 | 26 | 5 | 21 | 43 | 39 | 701 | 9337 |
| 5 | 20 | 24 | 4 | 20 | 56 | 50 | 913 | 8647 |
| 6 | 20 | 31 | 4 | 27 | 58 | 52 | 945 | 11961 |
| 7 | 20 | 30 | 2 | 28 | 61 | 55 | 994 | 12390 |
| 8 | 20 | 32 | 5 | 27 | 60 | 54 | 978 | 11928 |
| 9 | 20 | 26 | 2 | 24 | 64 | 57 | 1043 | 10429 |
| 10 | 20 | 26 | 1 | 25 | 63 | 57 | 1027 | 10923 |

## Learned transitions and saved steps in the report

Store size after warmup and evaluation: 7344 bytes (cap 262144). Learned transition pairs: 47.

Hint stats in the report (evaluation only; warmup taught pairs without hints): shown 565, followed 508, missed 0, expired 57, followed rate 100.0%, estimated steps saved 508. The report estimate is an upper bound: one followed hint is assumed to replace one wrong step, while the controlled comparison above measures the actual removed wrong steps against the no-hint run.

Top transitions (share is the decayed share from the previous tool):

| From | To | Observations | Weight | Share |
| --- | --- | --- | --- | --- |
| `orchestrator_status` | `orchestrator_sync` | 22 | 21.031 | 100.0% |
| `workflow_run` | `workflow_runs` | 19 | 17.747 | 100.0% |
| `workflow_list` | `workflow_run` | 19 | 17.747 | 100.0% |
| `workflow_save` | `workflow_list` | 19 | 17.746 | 100.0% |
| `sandbox_info` | `sandbox_exec` | 19 | 17.738 | 100.0% |
| `sandbox_list` | `sandbox_info` | 19 | 17.738 | 100.0% |
| `sandbox_create` | `sandbox_list` | 19 | 17.737 | 100.0% |
| `source_remove` | `source_list` | 19 | 17.729 | 100.0% |
| `source_list` | `source_remove` | 19 | 17.729 | 100.0% |
| `source_add` | `source_list` | 19 | 17.728 | 100.0% |

Workflows: memory: `memory_set` -> `memory_get` -> `memory_list` -> `memory_search`; tasks: `task_add` -> `task_update` -> `task_list` -> `task_update`; handover: `handover_save` -> `handover_list` -> `handover_read` -> `handover_list`; goals: `goal_create` -> `goal_list` -> `goal_get` -> `goal_update`; skills: `skill_create` -> `skill_list` -> `skill_read` -> `skill_semantic_search`; sources: `source_add` -> `source_list` -> `source_remove` -> `source_list`; sandbox: `sandbox_create` -> `sandbox_list` -> `sandbox_info` -> `sandbox_exec`; workflows: `workflow_save` -> `workflow_list` -> `workflow_run` -> `workflow_runs`; prompts: `prompt_save` -> `prompt_list` -> `prompt_get` -> `prompt_render`; secrets: `secret_set` -> `secret_list` -> `secret_remove` -> `secret_list`; agents: `agent_create` -> `agent_list` -> `agent_get` -> `agent_update`; traces: `trace_record` -> `trace_query` -> `trace_analyze` -> `usage_report`; files (unseen): `fs_write` -> `fs_read` -> `fs_grep` -> `fs_list`; inbox (unseen): `agent_inbox` -> `agent_command_ack` -> `agent_command_result` -> `agent_inbox`; swarm (unseen): `swarm_create` -> `swarm_list` -> `swarm_run` -> `swarm_status`; orchestrator (unseen): `orchestrator_status` -> `orchestrator_sync` -> `orchestrator_status` -> `orchestrator_sync`.

## Existing sets: control1-control10, hard and scale

The R63 hint path does not change `tool_search` or the ranking bonus. The simulated stream records the R63 transition and hint state only (no R54 tool-usage ranking weights), so this comparison isolates the new feature; R54 already proved the ranking bonus separately. No metric may drop.

| Set | Role | Top-1 before | Top-1 after | Top-3 before | Top-3 after | MRR before | MRR after | Drop |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| control1 | tuning | 95.0% | 95.0% | 98.8% | 98.8% | 0.967 | 0.967 | no |
| control2 | tuning | 91.7% | 91.7% | 100.0% | 100.0% | 0.953 | 0.953 | no |
| control3 | tuning | 97.5% | 97.5% | 100.0% | 100.0% | 0.983 | 0.983 | no |
| control4 | measurement | 100.0% | 100.0% | 100.0% | 100.0% | 1.000 | 1.000 | no |
| control5 | measurement | 100.0% | 100.0% | 100.0% | 100.0% | 1.000 | 1.000 | no |
| control6 | measurement | 100.0% | 100.0% | 100.0% | 100.0% | 1.000 | 1.000 | no |
| control7 | measurement | 100.0% | 100.0% | 100.0% | 100.0% | 1.000 | 1.000 | no |
| control8 | measurement | 100.0% | 100.0% | 100.0% | 100.0% | 1.000 | 1.000 | no |
| control9 | measurement | 100.0% | 100.0% | 100.0% | 100.0% | 1.000 | 1.000 | no |
| control10 | measurement | 57.1% | 57.1% | 72.9% | 72.9% | 0.663 | 0.663 | no |
| hard | hard | 93.9% | 93.9% | 100.0% | 100.0% | 0.962 | 0.962 | no |

Scale benchmark (60 queries, x1/x3/x5):

| Multiplier | Tools | Top-1 before | Top-1 after | Top-3 before | Top-3 after | MRR before | MRR after | Drop |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| x1 | 377 | 85.0% | 85.0% | 91.7% | 91.7% | 0.893 | 0.893 | no |
| x3 | 1131 | 86.7% | 86.7% | 90.0% | 90.0% | 0.903 | 0.903 | no |
| x5 | 1885 | 86.7% | 86.7% | 91.7% | 91.7% | 0.906 | 0.906 | no |

No drop on existing sets: **yes**. Control files and checksums were verified unchanged.

## Where the hint lives and what it costs

The hint is `_meta.next_likely: [{ "tool": "...", "p": 0.83, "n": 10 }]` in the MCP tool result. It was first tried in the JSON body and `structuredContent`, but a real client validates `structuredContent` against the declared `outputSchema` and rejects extra properties, so the field moved to `_meta`: the text body, `structuredContent` and every schema stay byte-for-byte unchanged. `tool_dispatch` forwards `_meta` from the inner tool, so the gateway profile receives the hint too. Error results, plain-text results, input requests and the other meta-tools keep their shape. `tools/list` does not change (gateway stays at 4 meta-tools) and `tool_search` results and ranking do not change. The simulation charges every shown hint in the token comparison above. `AGENT_ENV_USAGE_LEARNING=0` turns pairs and hints off; `AGENT_ENV_USAGE_HINTS=0` keeps counters, pairs and the report but stops attaching hints.
