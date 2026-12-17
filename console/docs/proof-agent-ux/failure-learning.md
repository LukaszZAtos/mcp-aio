# R69 failure-learning proof

Generated: 2026-12-16T21:49:02.006Z

The simulation runs 200 tasks in a temporary `AGENT_ENV_HOME`: 50 unknown tool-name typos, 50 missing required fields, 50 wrong field names (a close typo that leaves a required field missing) and 50 wrong value types. Each task is run once without R69 correction hints and once with them. The same seeded guess model (50% correct when no helpful hint exists) is used in both runs. Nothing reads user data or touches the network.

## Hints and the 10% misleading rule

An unknown tool name gets up to 2 close catalog names by edit distance; an unrelated far name gets none. A missing or wrong field gets one sentence `Try: field: type.` when the field (or a close schema field) exists. A hint is misleading when it points to a different tool or a different field than intended. The simulation includes 40 consumer no-tool requests to check that no tool name is suggested for them.

Hints shown: 200 of 200 tasks. Helpful: 200 (100.0%), misleading: 0 (0.0% of shown), missed: 0. No-tool requests checked: 40, false tool-name suggestions: 0. Misleading share including no-tool: 0.0% (rule: at most 10%: pass).

| Mistake | Tasks | Helpful | Misleading | Missed |
| --- | --- | --- | --- | --- |
| tool_typo | 50 | 50 | 0 | 0 |
| missing_field | 50 | 50 | 0 | 0 |
| wrong_field_name | 50 | 50 | 0 | 0 |
| wrong_type | 50 | 50 | 0 | 0 |

## Failed calls, tokens and step time

| Metric | Without hints | With hints | Difference |
| --- | --- | --- | --- |
| Failed calls (initial 200 included) | 297 | 200 | -97 |
| Failed-step tokens | 24948 | 16800 | -8148 |
| Hint overhead tokens | 0 | 3009 | +3009 |
| Total task tokens | 95314 | 43809 | -51505 |
| Total task time (model, ms) | 215060 | 120000 | -95060 |
| Average task time (model, ms) | 1075 | 600 | -475 |

Failed calls fall by 97 (32.7%). Total tokens fall by 51505 (54.0%). Model step time falls by 95060 ms (44.2%), average 1075 ms -> 600 ms per task. Token and time constants: successful step 120 tokens / 180 ms, search recovery 478 tokens / 560 ms, failed step 84 tokens / 420 ms. Hint tokens are measured per hint with the same estimator.

## Failure counters in usage-learning.json

Store bytes: 40997 of 262144. Failures recorded by the hint run: total 200, in TTL 200, with hint 200. By kind: unknown_tool 50, missing_field 100, wrong_type 50, invalid_arguments 0. Top pair: wrong_type on agent_semantic_lock_acquire (3).

Example description: The agent sent a value of the wrong type; the error names the field and the expected type.

## Existing sets: control1-control10, hard and scale

The R69 code records failure counters only; it does not change `tool_search` or the ranking bonus. The table below compares the measured baseline values with the R63 proof JSON and checks that the failure store active during the run does not drop any value.

| Set | Role | Top-1 | Top-3 | MRR | Matches R63 | Drop |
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
| control10 | measurement | 57.1% | 72.9% | 0.663 | yes | no |
| hard | hard | 93.9% | 100.0% | 0.962 | yes | no |

| Scale | Tools | Top-1 | Top-3 | MRR | Matches R63 | Drop |
| --- | --- | --- | --- | --- | --- | --- |
| x1 | 377 | 85.0% | 91.7% | 0.893 | yes | no |
| x3 | 1131 | 86.7% | 90.0% | 0.903 | yes | no |
| x5 | 1885 | 86.7% | 91.7% | 0.906 | yes | no |

No drop and identical to R63 on existing sets: **yes**. Control files and checksums were verified unchanged before the run.
