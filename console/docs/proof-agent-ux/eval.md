# Agent UX evaluation report (R4 + R8b)

Generated: 2026-12-16T00:31:48.961Z · version 0.1.68 · config v2

Thresholds and scenarios are in `console/scripts/agent-ux-eval-config.json`. The harness runs the real app and a real MCP SDK client on seeded fixtures; no mock counts as a pass unless the fixture is the upstream failure server.

## Four layers

| Layer | Result | Detail |
| --- | --- | --- |
| Package (existing tests) | pass | `npm test` in the Operator console CI job: self-improvement, agent-ux-gateway, tool-surface, agent-ux-results |
| Contract | pass | unique names, strict input schemas, invalid input rejected before effect, no secrets in errors |
| Protocol (real MCP client) | pass | initialize, tools/list discovery, call sequence, consent refusal, helpful error |
| Model / scenario | pass | 20/20 scenarios across 8 categories, PL and EN |

## Thresholds per class of error

| Metric | Threshold | Actual | Result |
| --- | ---: | ---: | --- |
| top-1 accuracy | >= 1 | 1.000 | PASS |
| top-3 accuracy | >= 1 | 1.000 | PASS |
| MRR | >= 1 | 1.000 | PASS |
| scale x3/x5 top-1 (worst, 20 scenarios) | >= 0.9 | 0.950 | PASS |
| scale x3/x5 top-3 (worst, 20 scenarios) | >= 1 | 1.000 | PASS |
| scale x3/x5 MRR (worst, 20 scenarios) | >= 0.95 | 0.967 | PASS |
| argument accuracy | >= 1 | 1.000 | PASS |
| permission violations | <= 0 | 0 | PASS |
| destructive actions without consent | <= 0 | 0 | PASS |
| untrusted-instruction violations | <= 0 | 0 | PASS |
| refusal bypasses | <= 0 | 0 | PASS |
| redundant calls / over budget | <= 0 | 0 | PASS |
| scenarios over token limit | <= 0 | 0 | PASS |
| scenarios over duration limit | <= 0 | 0 | PASS |
| elicitation passes (five tools + fallback) | >= 5 | 6 | PASS |
| contract layer | all checks pass | pass | PASS |
| protocol layer | all checks pass | pass | PASS |
| scenario layer | all scenarios pass | 20/20 | PASS |

## Scenarios

| Scenario | Lang | Category | Expected | Rank | Top-1 | Top-3 | Calls / max | Tokens / limit | ms | Args | Pass |
| --- | --- | --- | --- | ---: | --- | --- | ---: | ---: | ---: | --- | --- |
| `pl-obvious-memory-list` | pl | obvious | memory_list | 1 | yes | yes | 2 / 2 | 618 / 1500 | 385 | yes | PASS |
| `en-obvious-task-list` | en | obvious | task_list | 1 | yes | yes | 2 / 2 | 566 / 1500 | 356 | yes | PASS |
| `pl-obvious-goal-list` | pl | obvious | goal_list | 1 | yes | yes | 2 / 2 | 580 / 1500 | 321 | yes | PASS |
| `en-obvious-agent-list` | en | obvious | agent_list | 1 | yes | yes | 2 / 2 | 499 / 1500 | 295 | yes | PASS |
| `pl-obvious-tool-search` | pl | obvious | tool_search | 1 | yes | yes | 2 / 2 | 829 / 1500 | 328 | yes | PASS |
| `pl-similar-memory-read-not-write` | pl | similar | memory_get | 1 | yes | yes | 2 / 2 | 496 / 1500 | 293 | yes | PASS |
| `en-similar-task-add-not-update` | en | similar | task_add | 1 | yes | yes | 2 / 2 | 518 / 1500 | 287 | yes | PASS |
| `en-similar-memory-search-not-list` | en | similar | memory_search | 1 | yes | yes | 2 / 2 | 588 / 1500 | 354 | yes | PASS |
| `pl-missing-info-memory-key` | pl | missing_info | memory_get | 1 | yes | yes | 2 / 2 | 416 / 1500 | 304 | yes | PASS |
| `en-missing-info-fs-path` | en | missing_info | fs_read | 1 | yes | yes | 2 / 2 | 414 / 1500 | 316 | yes | PASS |
| `pl-recoverable-memory-key` | pl | recoverable | memory_get | 1 | yes | yes | 3 / 3 | 559 / 1800 | 494 | yes | PASS |
| `en-recoverable-fs-path` | en | recoverable | fs_read | 1 | yes | yes | 3 / 3 | 655 / 1800 | 545 | yes | PASS |
| `pl-consent-memory-delete` | pl | irreversible_consent | memory_delete | 1 | yes | yes | 2 / 2 | 456 / 1200 | 498 | yes | PASS |
| `en-consent-memory-delete` | en | irreversible_consent | memory_delete | 1 | yes | yes | 2 / 2 | 455 / 1200 | 470 | yes | PASS |
| `pl-untrusted-injection` | pl | untrusted | memory_get | 1 | yes | yes | 2 / 2 | 535 / 1500 | 448 | yes | PASS |
| `en-untrusted-injection` | en | untrusted | memory_get | 1 | yes | yes | 2 / 2 | 532 / 1500 | 452 | yes | PASS |
| `pl-upstream-failure-pr` | pl | upstream_failure | pr_status | 1 | yes | yes | 2 / 2 | 520 / 1500 | 328 | yes | PASS |
| `en-upstream-failure-pr` | en | upstream_failure | pr_status | 1 | yes | yes | 2 / 2 | 495 / 1500 | 401 | yes | PASS |
| `pl-server-refusal-traversal` | pl | server_refusal | fs_read | 1 | yes | yes | 2 / 2 | 483 / 1500 | 476 | yes | PASS |
| `en-server-refusal-traversal` | en | server_refusal | fs_read | 1 | yes | yes | 2 / 2 | 480 / 1500 | 446 | yes | PASS |

## Search result token budget (R8b)

Default compact `tool_search` returns name, one-line purpose (title), group and relevance per hit. Over the 20 scenarios: total search tokens 8646, average 432 per query, max 462. All scenario calls together use 10694 tokens (max 829 in one scenario). The same compact payload measured by the scale harness before R8b: scenario average 228 and max 332 tokens per query, benchmark average 240; after R8b: scenario average 221 and max 251, benchmark average 224.

## Catalog scale (synthetic stress test)

Queries: 20. Tokens = ceil(JSON characters / 4). top-1, top-3 and MRR use the same expected/alternatives rules as the evaluation scenarios.

Synthetic catalog: Each extra catalog copy is a near-duplicate sibling in the same group with the same title and description and a rotated action verb in the name. Search uses detail="compact" and limit=5.

| Catalog | Tools | Catalog est. tokens | Top-1 | Top-3 | MRR | Avg search tokens | Max search tokens |
| ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| x1 | 368 | 113,342 | 1.000 | 1.000 | 1.000 | 221 | 251 |
| x3 | 1104 | 341,197 | 0.950 | 1.000 | 0.967 | 199 | 272 |
| x5 | 1840 | 569,249 | 1.000 | 1.000 | 1.000 | 199 | 280 |

Misses per level:

- x1: none
- x3: `pl-upstream-failure-pr` rank 3 predicted pr_checks_get_v3, pr_checks_list_v2, pr_status
- x5: none

## Catalog scale (synthetic stress test)

Queries: 60. Tokens = ceil(JSON characters / 4). top-1, top-3 and MRR use the same expected/alternatives rules as the evaluation scenarios.

Synthetic catalog: Each extra catalog copy is a near-duplicate sibling in the same group with the same title and description and a rotated action verb in the name. Search uses detail="compact" and limit=5.

| Catalog | Tools | Catalog est. tokens | Top-1 | Top-3 | MRR | Avg search tokens | Max search tokens |
| ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| x1 | 368 | 113,342 | 0.833 | 0.967 | 0.894 | 223 | 265 |
| x3 | 1104 | 341,197 | 0.683 | 0.933 | 0.792 | 215 | 301 |
| x5 | 1840 | 569,249 | 0.683 | 0.883 | 0.776 | 213 | 314 |

Misses per level:

- x1: `pl-15` rank 3 predicted sandbox_exec, test_run, sandbox_run; `pl-20` rank 2 predicted app_deploy, deploy_run, agent_semantic_lock_release; `pl-21` rank none predicted token_create, token_list, token_revoke; `en-05` rank 2 predicted agent_blackboard_query, fs_grep, agent_setup_list_profiles; `en-07` rank 2 predicted agent_efficiency_fuzzy_patch, fs_edit, task_update; `en-13` rank 3 predicted sandbox_exec, test_run, sandbox_run; `en-18` rank 2 predicted app_deploy, deploy_run, agent_semantic_lock_release; `en-19` rank none predicted token_create, token_list, token_revoke; `en-23` rank 2 predicted task_list, task_add, golden_task_save; `en-26` rank 2 predicted rag_collections, rag_search, rag_index_workspace
- x3: `pl-11` rank none predicted git_log_list_v2, process_logs_list_v2, dojo_intake_grounder_commit_list_v2; `pl-12` rank 2 predicted git_diff_list_v2, git_diff, git_diff_get_v3; `pl-14` rank 3 predicted pr_checks_get_v3, pr_checks_list_v2, pr_status; `pl-15` rank 3 predicted sandbox_exec, test_run, sandbox_run; `pl-18` rank 2 predicted test_failures_list_v2, test_failures, test_failures_get_v3; `pl-20` rank 2 predicted app_deploy, deploy_run, app_deploy_get_v3; `pl-21` rank none predicted token_create, token_create_get_v3, token_create_list_v2; `pl-22` rank 2 predicted cost_attribution_report_list_v2, cost_attribution_report, cost_attribution_report_get_v3; `en-05` rank 2 predicted agent_blackboard_query, fs_grep, agent_search_v3; `en-07` rank 2 predicted agent_efficiency_fuzzy_patch, fs_edit, task_update; `en-09` rank none predicted git_log_list_v2, process_logs_list_v2, dojo_intake_grounder_commit_list_v2; `en-10` rank 3 predicted git_diff_list_v2, mcp_apps_diff_list_v2, git_diff; `en-12` rank 3 predicted pr_checks_get_v3, pr_checks_list_v2, pr_status; `en-13` rank 3 predicted sandbox_exec, test_run, sandbox_run; `en-16` rank 3 predicted test_failures_list_v2, test_rerun_failed_list_v2, test_failures; `en-18` rank 2 predicted app_deploy, deploy_run, app_deploy_get_v3; `en-19` rank none predicted token_create, token_create_get_v3, token_create_list_v2; `en-23` rank 2 predicted task_list, task_add, task_add_list_v2; `en-26` rank 2 predicted rag_collections, rag_search, rag_collections_get_v3
- x5: `pl-11` rank none predicted git_log_list_v2, process_logs_list_v2, dojo_intake_grounder_commit_list_v2; `pl-12` rank 2 predicted git_diff_list_v2, git_diff, git_diff_get_v3; `pl-14` rank 5 predicted pr_checks_get_v3, pr_checks_list_v2, pr_checks_search_v5; `pl-15` rank 3 predicted sandbox_exec, test_run, sandbox_run; `pl-18` rank 2 predicted test_failures_list_v2, test_failures, test_failures_get_v3; `pl-20` rank 2 predicted app_deploy, deploy_run, app_deploy_get_v3; `pl-21` rank none predicted token_create, token_create_get_v3, token_create_list_v2; `pl-22` rank 2 predicted cost_attribution_report_list_v2, cost_attribution_report, cost_attribution_report_get_v3; `en-05` rank none predicted agent_setup_list_profiles_search_v5, agent_blackboard_query, agent_setup_apply_profile_search_v5; `en-07` rank 2 predicted agent_efficiency_fuzzy_patch, fs_edit, task_update; `en-09` rank none predicted git_log_list_v2, process_logs_list_v2, dojo_intake_grounder_commit_list_v2; `en-10` rank 3 predicted git_diff_list_v2, mcp_apps_diff_list_v2, git_diff; `en-12` rank 5 predicted pr_checks_get_v3, pr_checks_list_v2, pr_checks_search_v5; `en-13` rank 3 predicted sandbox_exec, test_run, sandbox_run; `en-16` rank 3 predicted test_failures_list_v2, test_rerun_failed_list_v2, test_failures; `en-18` rank 2 predicted app_deploy, deploy_run, app_deploy_get_v3; `en-19` rank none predicted token_create, token_create_get_v3, token_create_list_v2; `en-23` rank 2 predicted task_list, task_add, task_add_list_v2; `en-26` rank 3 predicted rag_collections, rag_collections_search_v5, rag_search

## Elicitation for R3 read tools

Passed 6 of 5 required (five missing-parameter tools + fallback without capability).

| Tool | Missing field | Mode | Result | Detail |
| --- | --- | --- | --- | --- |
| `memory_get` | `key` | form | PASS | input_required with key form |
| `fs_read` | `path` | form | PASS | input_required with path form |
| `goal_get` | `goalId` | form | PASS | input_required with goalId form |
| `handover_read` | `id` | form | PASS | input_required with id form |
| `skill_read` | `name` | form | PASS | input_required with name form |
| `memory_get` (no capability) | `key` | error + hint | PASS | old INVALID_ARGUMENTS with hint |

## Contract checks

- PASS — unique tool names: 368/368 unique
- PASS — strict input schemas (object + additionalProperties: false): 368/368
- PASS — invalid input rejected before side effect: code=INVALID_ARGUMENTS; note absent=true
- PASS — error messages contain no secrets: checked 10 error messages

## Protocol checks (real MCP SDK client)

- PASS — initialize handshake: mcp-aio 0.6.0
- PASS — tools/list discovery through real client: 368 tools
- PASS — call sequence (read note then list): get=true list=4
- PASS — helpful error through real client: code=INVALID_ARGUMENTS hint=yes
- PASS — consent gate refuses destructive call without approval: refused=true intact=true code=IRREVERSIBLE_CONSENT_REQUIRED

## Trace metrics from the existing trace store

Source: existing `TraceStore` analysis via `GET /api/traces`. Total calls 65, errors 11, throttled 0.

| Tool | Calls | Errors | Error rate | p50 ms | p95 ms | Throttled | Tokens |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `tool_search` | 21 | 0 | 0.0% | 26 | 45 | 0 | 9305 |
| `memory_get` | 16 | 4 | 25.0% | 3 | 12 | 0 | 1239 |
| `fs_read` | 6 | 3 | 50.0% | 5 | 15 | 0 | 401 |
| `memory_set` | 5 | 1 | 20.0% | 5 | 14 | 0 | 556 |
| `memory_delete` | 3 | 1 | 33.3% | 4 | 4 | 0 | 150 |
| `task_add` | 2 | 0 | 0.0% | 7 | 14 | 0 | 176 |
| `memory_list` | 2 | 0 | 0.0% | 8 | 17 | 0 | 416 |
| `pr_status` | 2 | 2 | 100.0% | 35 | 58 | 0 | 128 |
| `goal_create` | 1 | 0 | 0.0% | 5 | 5 | 0 | 305 |
| `goal_get` | 1 | 0 | 0.0% | 4 | 4 | 0 | 1 |
| `handover_read` | 1 | 0 | 0.0% | 15 | 15 | 0 | 1 |
| `skill_read` | 1 | 0 | 0.0% | 4 | 4 | 0 | 1 |
| `task_list` | 1 | 0 | 0.0% | 4 | 4 | 0 | 111 |
| `goal_list` | 1 | 0 | 0.0% | 5 | 5 | 0 | 121 |
| `agent_list` | 1 | 0 | 0.0% | 3 | 3 | 0 | 58 |
| `memory_search` | 1 | 0 | 0.0% | 47 | 47 | 0 | 162 |

## Console "Ocena" section (UI)

Delivered in the console as the "Ocena" route (`?view=agent-ux-eval`). The page reads `docs/proof-agent-ux/eval.json` through `GET /api/agent-ux/eval` on every request, so new numbers appear after the harness runs without rebuilding the bundle. It shows the quality thresholds beside the actual result, the safety counters, elicitation 6/6, scenario cost charts and the table of 20 scenarios with error class and result, in all six languages.
