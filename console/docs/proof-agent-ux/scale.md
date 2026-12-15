# R8b catalog scale report

Generated: 2026-12-15T23:13:03.438Z

Same ranking function (`searchToolCatalog`) and the same query sets as `eval.md` (20 scenarios) and `agent-ux-bench-queries.json` (60 queries), run on x1, x3 and x5 synthetic catalogs.

## Evaluation scenarios (20)

## Catalog scale (synthetic stress test)

Queries: 20. Tokens = ceil(JSON characters / 4). top-1, top-3 and MRR use the same expected/alternatives rules as the evaluation scenarios.

Synthetic catalog: Each extra catalog copy is a near-duplicate sibling in the same group with the same title and description and a rotated action verb in the name. Search uses detail="compact" and limit=5.

| Catalog | Tools | Catalog est. tokens | Top-1 | Top-3 | MRR | Avg search tokens | Max search tokens |
| ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| x1 | 367 | 89,780 | 1.000 | 1.000 | 1.000 | 221 | 251 |
| x3 | 1101 | 270,494 | 0.950 | 1.000 | 0.967 | 199 | 272 |
| x5 | 1835 | 451,411 | 1.000 | 1.000 | 1.000 | 199 | 280 |

Misses per level:

- x1: none
- x3: `pl-upstream-failure-pr` rank 3 predicted pr_checks_get_v3, pr_checks_list_v2, pr_status
- x5: none

## Gateway benchmark queries (60)

## Catalog scale (synthetic stress test)

Queries: 60. Tokens = ceil(JSON characters / 4). top-1, top-3 and MRR use the same expected/alternatives rules as the evaluation scenarios.

Synthetic catalog: Each extra catalog copy is a near-duplicate sibling in the same group with the same title and description and a rotated action verb in the name. Search uses detail="compact" and limit=5.

| Catalog | Tools | Catalog est. tokens | Top-1 | Top-3 | MRR | Avg search tokens | Max search tokens |
| ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| x1 | 367 | 89,780 | 0.833 | 0.967 | 0.894 | 224 | 266 |
| x3 | 1101 | 270,494 | 0.683 | 0.933 | 0.792 | 215 | 301 |
| x5 | 1835 | 451,411 | 0.683 | 0.883 | 0.776 | 213 | 314 |

Misses per level:

- x1: `pl-15` rank 3 predicted sandbox_exec, test_run, sandbox_run; `pl-20` rank 2 predicted app_deploy, deploy_run, agent_semantic_lock_release; `pl-21` rank none predicted token_create, token_list, token_revoke; `en-05` rank 2 predicted agent_blackboard_query, fs_grep, agent_setup_list_profiles; `en-07` rank 2 predicted agent_efficiency_fuzzy_patch, fs_edit, task_update; `en-13` rank 3 predicted sandbox_exec, test_run, sandbox_run; `en-18` rank 2 predicted app_deploy, deploy_run, agent_semantic_lock_release; `en-19` rank none predicted token_create, token_list, token_revoke; `en-23` rank 2 predicted task_list, task_add, golden_task_save; `en-26` rank 2 predicted rag_collections, rag_search, rag_index_workspace
- x3: `pl-11` rank none predicted git_log_list_v2, process_logs_list_v2, dojo_intake_grounder_commit_list_v2; `pl-12` rank 2 predicted git_diff_list_v2, git_diff, git_diff_get_v3; `pl-14` rank 3 predicted pr_checks_get_v3, pr_checks_list_v2, pr_status; `pl-15` rank 3 predicted sandbox_exec, test_run, sandbox_run; `pl-18` rank 2 predicted test_failures_list_v2, test_failures, test_failures_get_v3; `pl-20` rank 2 predicted app_deploy, deploy_run, app_deploy_get_v3; `pl-21` rank none predicted token_create, token_create_get_v3, token_create_list_v2; `pl-22` rank 2 predicted cost_attribution_report_list_v2, cost_attribution_report, cost_attribution_report_get_v3; `en-05` rank 2 predicted agent_blackboard_query, fs_grep, agent_search_v3; `en-07` rank 2 predicted agent_efficiency_fuzzy_patch, fs_edit, task_update; `en-09` rank none predicted git_log_list_v2, process_logs_list_v2, dojo_intake_grounder_commit_list_v2; `en-10` rank 3 predicted git_diff_list_v2, mcp_apps_diff_list_v2, git_diff; `en-12` rank 3 predicted pr_checks_get_v3, pr_checks_list_v2, pr_status; `en-13` rank 3 predicted sandbox_exec, test_run, sandbox_run; `en-16` rank 3 predicted test_failures_list_v2, test_rerun_failed_list_v2, test_failures; `en-18` rank 2 predicted app_deploy, deploy_run, app_deploy_get_v3; `en-19` rank none predicted token_create, token_create_get_v3, token_create_list_v2; `en-23` rank 2 predicted task_list, task_add, task_add_list_v2; `en-26` rank 2 predicted rag_collections, rag_search, rag_collections_get_v3
- x5: `pl-11` rank none predicted git_log_list_v2, process_logs_list_v2, dojo_intake_grounder_commit_list_v2; `pl-12` rank 2 predicted git_diff_list_v2, git_diff, git_diff_get_v3; `pl-14` rank 5 predicted pr_checks_get_v3, pr_checks_list_v2, pr_checks_search_v5; `pl-15` rank 3 predicted sandbox_exec, test_run, sandbox_run; `pl-18` rank 2 predicted test_failures_list_v2, test_failures, test_failures_get_v3; `pl-20` rank 2 predicted app_deploy, deploy_run, app_deploy_get_v3; `pl-21` rank none predicted token_create, token_create_get_v3, token_create_list_v2; `pl-22` rank 2 predicted cost_attribution_report_list_v2, cost_attribution_report, cost_attribution_report_get_v3; `en-05` rank none predicted agent_setup_list_profiles_search_v5, agent_blackboard_query, agent_setup_apply_profile_search_v5; `en-07` rank 2 predicted agent_efficiency_fuzzy_patch, fs_edit, task_update; `en-09` rank none predicted git_log_list_v2, process_logs_list_v2, dojo_intake_grounder_commit_list_v2; `en-10` rank 3 predicted git_diff_list_v2, mcp_apps_diff_list_v2, git_diff; `en-12` rank 5 predicted pr_checks_get_v3, pr_checks_list_v2, pr_checks_search_v5; `en-13` rank 3 predicted sandbox_exec, test_run, sandbox_run; `en-16` rank 3 predicted test_failures_list_v2, test_rerun_failed_list_v2, test_failures; `en-18` rank 2 predicted app_deploy, deploy_run, app_deploy_get_v3; `en-19` rank none predicted token_create, token_create_get_v3, token_create_list_v2; `en-23` rank 2 predicted task_list, task_add, task_add_list_v2; `en-26` rank 3 predicted rag_collections, rag_collections_search_v5, rag_search
