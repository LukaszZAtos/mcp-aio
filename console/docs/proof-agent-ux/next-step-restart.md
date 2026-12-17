# R72 next-step hints across process restarts proof

Generated: 2026-12-16T22:52:07.168Z

The simulation runs 200 evaluation tasks in 4 processes (50 tasks per process). Each process creates a new UsageLearningStore and reads the same usage-learning.json in a temporary AGENT_ENV_HOME; the store is closed after each process. Warmup is 72 tasks in 4 processes (18 tasks each). Baseline has hints off; the hint run follows learned hints. Both runs use the same seeded guess model (50% correct when no hint is shown). Nothing reads user data or touches the network.

## Persistence and time window

Pairs, the last successful call, the pending hint and the hint counters are written to the same usage-learning.json. A pair is two consecutive successful calls at most 5 minutes apart (AGENT_ENV_USAGE_TASK_GAP_MS), also across a process restart; a gap over 5 minutes starts a new task and does not glue distant calls. Pair rows follow the 30-day TTL; the byte cap drops the oldest pairs first. Thresholds stay at 5 observations in the TTL, 1.5x lead after decay and at most 2 names. Errors break the pair and do not add a pair observation.

## Wrong steps and tokens: baseline without hints vs hints

| Metric | Without hints | With hints | Difference |
| --- | --- | --- | --- |
| Wrong next steps | 286 | 9 | -277 |
| Wrong-step tokens | 136708 | 4302 | -132406 |
| Hint overhead tokens | 0 | 10517 | +10517 |
| Total task tokens | 304908 | 183019 | -121889 |

Wrong steps fall by 277 (96.9%). Net tokens saved: 121889 (40.0%). Hints shown: 644; followed (helpful): 569; misleading: 0; helpful rate 100.0%; misleading rate 0.0% (rule: at most 10%: pass).

### Per chunk (20 tasks)

| Chunk | Tasks | Wrong without | Wrong with | Removed | Hints shown | Followed | Hint tokens | Net tokens saved |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | 20 | 24 | 6 | 18 | 46 | 38 | 751 | 7853 |
| 2 | 20 | 28 | 1 | 27 | 61 | 54 | 996 | 11910 |
| 3 | 20 | 27 | 2 | 25 | 65 | 58 | 1061 | 10889 |
| 4 | 20 | 28 | 0 | 28 | 67 | 59 | 1094 | 12290 |
| 5 | 20 | 28 | 0 | 28 | 68 | 60 | 1110 | 12274 |
| 6 | 20 | 36 | 0 | 36 | 67 | 60 | 1094 | 16114 |
| 7 | 20 | 24 | 0 | 24 | 67 | 60 | 1094 | 10378 |
| 8 | 20 | 27 | 0 | 27 | 68 | 60 | 1110 | 11796 |
| 9 | 20 | 35 | 0 | 35 | 68 | 60 | 1110 | 15620 |
| 10 | 20 | 29 | 0 | 29 | 67 | 60 | 1094 | 12768 |

## Report after restart

Store size: 9462 bytes (cap 262144). Final process report: pairs 48, sources process 0, persisted 1, mixed 47, process observations 150, persisted observations 658. Hint counters: shown 644, followed 569, missed 0, expired 75, estimatedStepsSaved 569.

Fresh process after all restarts: pairs 48, sources process 0, persisted 48, mixed 0, persisted observations 808. Hint counters: shown 644, followed 569, missed 0, expired 75, estimatedStepsSaved 569.

## Existing sets: control1-control10, hard and scale

R72 changes only persistence of next-step state; it does not change tool_search or the ranking bonus. Values below match the current committed proof JSON (control.json, hard.json and scale.json) and the active failure/transition store does not drop any value.

| Set | Role | Top-1 | Top-3 | MRR | Matches current | Drop |
| --- | --- | --- | --- | --- | --- | --- |
| control1 | tuning | 95.0% | 98.8% | 0.967 | yes | no |
| control2 | tuning | 91.7% | 100.0% | 0.953 | yes | no |
| control3 | tuning | 97.5% | 100.0% | 0.983 | yes | no |
| control4 | measurement | 100.0% | 100.0% | 1.000 | yes | no |
| control5 | measurement | 100.0% | 100.0% | 1.000 | yes | no |
| control6 | measurement | 100.0% | 100.0% | 1.000 | yes | no |
| control7 | measurement | 100.0% | 100.0% | 1.000 | yes | no |
| control8 | measurement | 100.0% | 100.0% | 1.000 | yes | no |
| control9 | measurement | 100.0% | 100.0% | 1.000 | yes | no |
| control10 | measurement | 100.0% | 100.0% | 1.000 | yes | no |
| hard | hard | 93.9% | 100.0% | 0.965 | yes | no |

| Scale | Tools | Top-1 | Top-3 | MRR | Matches current | Drop |
| --- | --- | --- | --- | --- | --- | --- |
| x1 | 377 | 85.0% | 95.0% | 0.892 | yes | no |
| x3 | 1131 | 86.7% | 93.3% | 0.902 | yes | no |
| x5 | 1885 | 86.7% | 93.3% | 0.903 | yes | no |

No drop and identical to current committed proof values on existing sets: **yes**. Control files and checksums were verified unchanged before the run.
