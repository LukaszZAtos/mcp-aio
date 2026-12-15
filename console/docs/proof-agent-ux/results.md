# R3 results and errors proof

Generated: 2026-12-15T19:40:44.211Z · version 0.6.0

Token estimate: `ceil(chars / 4)`. Each tool was called twice on the same seeded data: once with the default `detail: "compact"` and once with `detail: "full"`.

## Token reduction (compact default vs full)

| Tool | Fixture | Compact chars | Full chars | Compact tokens | Full tokens | Saved tokens | Reduction |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: |
| `tool_search` | 10 matches | 2389 | 3368 | 598 | 842 | 244 | 29.1% |
| `memory_list` | 20 notes | 2475 | 5572 | 619 | 1393 | 774 | 55.6% |
| `memory_search` | 20 hits | 2819 | 9116 | 705 | 2279 | 1574 | 69.1% |
| `task_list` | 20 tasks | 3221 | 11649 | 806 | 2913 | 2107 | 72.3% |
| `goal_list` | 12 goals | 1629 | 5289 | 408 | 1323 | 915 | 69.2% |
| `agent_list` | 6 agents | 1013 | 8888 | 254 | 2222 | 1968 | 88.6% |
| `orchestrator_list_task_plans` | 8 task plans | 942 | 15231 | 236 | 3808 | 3572 | 93.8% |
| `test_failures` | 12 failures | 2215 | 6895 | 554 | 1724 | 1170 | 67.9% |
| `outcome_query` | 20 outcomes | 3704 | 13594 | 926 | 3399 | 2473 | 72.8% |
| `pr_status` | one PR | 252 | 849 | 63 | 213 | 150 | 70.3% |
| `pr_checks` | 32 checks | 4456 | 6361 | 1114 | 1591 | 477 | 29.9% |
| **Total (all measured tools)** | — | — | — | **6283** | **21707** | **15424** | **71.1%** |

Full payloads remain available with `detail: "full"`; compact is the default and keeps stable ids plus the decision fields (name/title/status). List tools also accept `cursor` and `limit` and return a top-level `nextCursor` (`null` on the last page) plus one shared `pagination` object; legacy `offset` and `limit` calls still work.

## Trace metrics from the existing trace store

Source: existing `TraceStore` analysis via `GET /api/traces` after the benchmark calls. Duration is in milliseconds; throttling counts error events whose message mentions rate limit/throttling/429.

| Tool | Calls | Errors | Error rate | p50 ms | p95 ms | Throttled | Trace tokens |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `tool_search` | 2 | 0 | 0.0% | 18 | 40 | 0 | 1468 |
| `memory_list` | 2 | 0 | 0.0% | 7 | 9 | 0 | 2036 |
| `memory_search` | 2 | 0 | 0.0% | 8 | 9 | 0 | 3012 |
| `task_list` | 2 | 0 | 0.0% | 2 | 3 | 0 | 3733 |
| `goal_list` | 2 | 0 | 0.0% | 5 | 15 | 0 | 1745 |
| `agent_list` | 2 | 0 | 0.0% | 14 | 15 | 0 | 2490 |
| `orchestrator_list_task_plans` | 2 | 0 | 0.0% | 17 | 61 | 0 | 4072 |
| `test_failures` | 2 | 0 | 0.0% | 11 | 18 | 0 | 2293 |
| `outcome_query` | 2 | 0 | 0.0% | 17 | 17 | 0 | 4350 |
| `pr_status` | 2 | 0 | 0.0% | 37 | 45 | 0 | 291 |
| `pr_checks` | 2 | 0 | 0.0% | 36 | 38 | 0 | 2725 |

## Notes

- No tool side effects changed for irreversible actions; the irreversible guard and MRTR confirmation path are untouched.
- Errors keep existing codes and now carry a `hint` with a repair step; validation errors name the field, type and allowed values.
- Elicitation returns an `input_required` form for one missing read parameter (`memory_get.key`, `fs_read.path`, `goal_get.goalId`, `handover_read.id`, `skill_read.name`); clients without the capability get the old error with a hint.
