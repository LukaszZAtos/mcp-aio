# R54 usage learning report

Generated: 2026-12-16T17:34:02.143Z

The simulated stream uses 200 `tool_search` queries (10 chunks of 20) and 300 tool calls (200 query-triggered calls plus 100 background calls), all in a temporary `AGENT_ENV_HOME`. Each of the 20 query classes starts from a capability-category keyword query whose intended tool was the baseline rank-2 hit, so the first query in a class is a top-1 miss. The intended tool is called after each query; the rest of the shown hits are rejected. The stream never touches the network and never reads real user data.

## Top-1 growth on successive chunks

| Chunk (20 queries) | Top-1 | Top-3 | MRR | Top-1 hits |
| --- | --- | --- | --- | --- |
| 1 | 20.0% | 100.0% | 0.592 | 4/20 |
| 2 | 70.0% | 100.0% | 0.833 | 14/20 |
| 3 | 80.0% | 100.0% | 0.900 | 16/20 |
| 4 | 90.0% | 100.0% | 0.950 | 18/20 |
| 5 | 85.0% | 100.0% | 0.925 | 17/20 |
| 6 | 90.0% | 100.0% | 0.950 | 18/20 |
| 7 | 85.0% | 100.0% | 0.925 | 17/20 |
| 8 | 90.0% | 100.0% | 0.950 | 18/20 |
| 9 | 85.0% | 100.0% | 0.925 | 17/20 |
| 10 | 90.0% | 100.0% | 0.950 | 18/20 |

Overall top-1 on the stream: 78.5% with learning vs 0.0% on the same 200 queries without usage data; chunk 1 20.0% -> chunk 10 90.0% (70 percentage points). The stream never reinforces a tool that already appears in a top-8 match of control1-control8 or the hard set, so any change there would come only from the small generic bonus or penalty.

## Existing sets (control1-control8 and hard) before and after learning

| Set | Role | Top-1 before | Top-1 after | Top-3 before | Top-3 after | MRR before | MRR after | Drop |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| control1 | tuning | 92.5% | 92.5% | 96.3% | 96.3% | 0.942 | 0.942 | no |
| control2 | tuning | 91.7% | 91.7% | 100.0% | 100.0% | 0.953 | 0.953 | no |
| control3 | tuning | 97.5% | 97.5% | 100.0% | 100.0% | 0.983 | 0.983 | no |
| control4 | measurement | 100.0% | 100.0% | 100.0% | 100.0% | 1.000 | 1.000 | no |
| control5 | measurement | 100.0% | 100.0% | 100.0% | 100.0% | 1.000 | 1.000 | no |
| control6 | measurement | 100.0% | 100.0% | 100.0% | 100.0% | 1.000 | 1.000 | no |
| control7 | measurement | 100.0% | 100.0% | 100.0% | 100.0% | 1.000 | 1.000 | no |
| control8 | measurement | 91.7% | 91.7% | 93.3% | 93.3% | 0.930 | 0.930 | no |
| hard | hard | 93.9% | 93.9% | 100.0% | 100.0% | 0.962 | 0.962 | no |

No drop on existing sets: **yes**. Thresholds and query files were not changed (control checksums verified; a passing margin under 0.03 stays a warning).

## Where tokens go (report from the same simulated stream)

Local store size after 300 calls and 200 queries: 70560 bytes (cap 262144).

Most expensive tools by result tokens (top 5 of 10; result tokens are simulated per call):

| Tool | Calls | Errors | Result tokens | Avg tokens |
| --- | --- | --- | --- | --- |
| `mcp_universal_registry_query` | 40 | 4 | 2800 | 70 |
| `auto_compliance_auditor_scan` | 30 | 2 | 2800 | 93 |
| `agent_efficiency_model_tier_route` | 30 | 2 | 2600 | 87 |
| `orchestrator_sync` | 30 | 2 | 2200 | 73 |
| `skill_candidate` | 30 | 2 | 2200 | 73 |

Zero-hit queries: 0. Never-used catalog tools (excluding gateway meta-tools): 358.

Pinned gateway tools (up to 5, ordered by usage): `mcp_universal_registry_query`, `auto_compliance_auditor_scan`, `skill_candidate`, `agent_efficiency_model_tier_route`, `orchestrator_sync`.

Search top-1/top-3/later/never settled: 157/43/0/0 of 200 queries.

Token impact (estimate): top-1 misses fall from 200 to 43 out of 200 queries; one avoided follow-up search at the measured average of 478 result tokens per `tool_search` saves about 75046 tokens across the stream. The learned state itself stays local (70560 bytes) and ranking adds no extra tokens to `tools/list`.

The counter, ranking weight, TTL and byte cap live in `usage-learning.json` inside `AGENT_ENV_HOME`; `AGENT_ENV_USAGE_LEARNING=0` turns learning off and `AGENT_ENV_USAGE_RANKING=0` keeps counters and the report but disables the ranking bonus. The report is available as the read-only tool `usage_learning_report` and `GET /api/usage-learning`.
