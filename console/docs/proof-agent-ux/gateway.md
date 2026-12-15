# Gateway 2.0 (R1): before and after

Generated 2026-12-15T16:07:13.511Z by `npx tsx scripts/agent-ux-bench.mts`, real `/mcp` on a local ephemeral port, protocol 2026-07-28.
Token estimate = `ceil(chars / 4)`. JSON size = UTF-16 length of `JSON.stringify(tools)` for the whole `tools/list` result.

## Before / after (gateway profile)

| Metric | R0 before | R1 after |
| --- | ---: | ---: |
| Gateway `tools/list` tools | 3 | 3 |
| Gateway `tools/list` est. tokens | 1097 | 1336 |
| Top-1 (all 60) | 0.0% (0) | 78.3% (47) |
| Top-3 (all 60) | 0.0% (0) | 95.0% (57) |
| MRR (all 60) | 0 | 0.8639 |
| Avg latency (ms) | 90.66 | 120.47 |
| Zero-result queries | 60 | 0 |

### Per language

| Language | Queries | Top-1 before | Top-1 after | Top-3 before | Top-3 after | MRR before | MRR after | Avg ms before | Avg ms after |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| pl | 30 | 0.0% | 83.3% | 0.0% | 96.7% | 0 | 0.8944 | 94.2 | 117.4 |
| en | 30 | 0.0% | 73.3% | 0.0% | 93.3% | 0 | 0.8333 | 87.11 | 123.55 |

### Five examples with a top-1 hit after R1

| ID | Lang | Query | Expected | Rank | Top result |
| --- | --- | --- | --- | ---: | --- |
| pl-01 | pl | zapisz notatkę do pamięci o konwencji commitów | `memory_set` | 1 | `memory_set` |
| pl-02 | pl | znajdź podobne wpisy w pamięci o wdrożeniu | `memory_search` | 1 | `memory_search` |
| pl-03 | pl | wylistuj wszystkie notatki z pamięci | `memory_list` | 1 | `memory_list` |
| en-01 | en | save a memory note about the release process | `memory_set` | 1 | `memory_set` |
| en-02 | en | search memory for deployment notes | `memory_search` | 1 | `memory_search` |


## Tools list per profile

| Profile | Tools | Pages | JSON chars | Est. tokens | Sum of description chars | Avg description chars |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| `gateway` | 3 | 1 | 5342 | 1336 | 1613 | 537.7 |
| `minimal` | 19 | 1 | 30008 | 7502 | 1711 | 90.1 |
| `coding` | 40 | 1 | 59929 | 14983 | 5881 | 147 |
| `orchestrator` | 50 | 1 | 83981 | 20996 | 6152 | 123 |
| `research` | 173 | 1 | 237313 | 59329 | 29808 | 172.3 |
| `ops` | 217 | 1 | 305296 | 76324 | 44098 | 203.2 |
| `full` | 364 | 1 | 498164 | 124541 | 68283 | 187.6 |

### Longest 10 descriptions per profile

#### `gateway`

| Tool | Description chars |
| --- | ---: |
| `code_mode_exec` | 631 |
| `tool_dispatch` | 520 |
| `tool_search` | 462 |

#### `minimal`

| Tool | Description chars |
| --- | ---: |
| `tool_search` | 462 |
| `env_overview` | 145 |
| `skill_semantic_search` | 136 |
| `env_check` | 99 |
| `source_add` | 78 |
| `skill_create` | 76 |
| `source_list` | 63 |
| `memory_set` | 62 |
| `skill_read` | 60 |
| `memory_list` | 59 |

#### `coding`

| Tool | Description chars |
| --- | ---: |
| `sandbox_exec` | 595 |
| `test_run` | 515 |
| `test_detect` | 424 |
| `fs_write` | 417 |
| `test_rerun_failed` | 349 |
| `sandbox_policy` | 278 |
| `test_failures` | 229 |
| `artifact_list` | 191 |
| `artifact_read` | 178 |
| `sandbox_run` | 149 |

#### `orchestrator`

| Tool | Description chars |
| --- | ---: |
| `fs_write` | 417 |
| `orchestrator_submit_task_plan` | 243 |
| `goal_verify` | 231 |
| `goal_create` | 228 |
| `goal_resume_brief` | 212 |
| `orchestrator_peer_review_signoff` | 207 |
| `goal_update` | 193 |
| `artifact_list` | 191 |
| `orchestrator_sync` | 179 |
| `artifact_read` | 178 |

#### `research`

| Tool | Description chars |
| --- | ---: |
| `reflection_grounded_save` | 685 |
| `tool_search` | 462 |
| `agent_behavior_audit_module` | 352 |
| `auto_compliance_auditor_scan` | 330 |
| `mcp_universal_registry_pull` | 316 |
| `dojo_skill_suggestion_analyze` | 313 |
| `reflection_grounded_list` | 311 |
| `agent_efficiency_audit_report` | 307 |
| `reflection_verify` | 298 |
| `agent_state_sync_status` | 294 |

#### `ops`

| Tool | Description chars |
| --- | ---: |
| `optimization_advice` | 967 |
| `product_metrics` | 844 |
| `route_receipt` | 664 |
| `model_route` | 663 |
| `budget_check` | 589 |
| `route_report` | 542 |
| `skill_promote` | 539 |
| `audit_verify` | 531 |
| `budget_forecast` | 528 |
| `budget_set` | 519 |

#### `full`

| Tool | Description chars |
| --- | ---: |
| `pages_deploy` | 1182 |
| `optimization_advice` | 967 |
| `product_metrics` | 844 |
| `reflection_grounded_save` | 685 |
| `route_receipt` | 664 |
| `model_route` | 663 |
| `code_mode_exec` | 631 |
| `sandbox_exec` | 595 |
| `budget_check` | 589 |
| `route_report` | 542 |

## `tool_search` accuracy (gateway profile)

Each command is sent as-is as tool_search({ query, limit: 20 }) through /mcp?profile=gateway. A query is a hit at rank r when any expected tool appears at rank r (1-based) in matches[]. MRR is the mean of 1/rank (0 when no expected tool is returned). Latency is the HTTP round trip in ms; one warm-up call is excluded.

| Set | Queries | Top-1 | Top-3 | MRR | Avg latency (ms) | Zero-result queries |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| all | 60 | 78.3% (47) | 95.0% (57) | 0.864 | 120.47 | 0 |
| pl | 30 | 83.3% (25) | 96.7% (29) | 0.894 | 117.40 | 0 |
| en | 30 | 73.3% (22) | 93.3% (28) | 0.833 | 123.55 | 0 |

Per-query detail:

| ID | Lang | Query | Expected | Rank | Top results | ms |
| --- | --- | --- | --- | ---: | --- | ---: |
| pl-01 | pl | zapisz notatkę do pamięci o konwencji commitów | `memory_set` | 1 | `memory_set`, `memory_delete`, `memory_get` | 142.14 |
| pl-02 | pl | znajdź podobne wpisy w pamięci o wdrożeniu | `memory_search` | 1 | `memory_search`, `memory_delete`, `memory_get` | 111.74 |
| pl-03 | pl | wylistuj wszystkie notatki z pamięci | `memory_list` | 1 | `memory_list`, `memory_delete`, `memory_get` | 139.87 |
| pl-04 | pl | usuń notatkę o starym hashu z pamięci | `memory_delete` | 1 | `memory_delete`, `memory_get`, `memory_list` | 129.65 |
| pl-05 | pl | odczytaj plik README projektu | `fs_read` | 1 | `fs_read`, `skill_read`, `browser_inspect` | 130.38 |
| pl-06 | pl | wyszukaj w plikach gdzie używane jest createMcpAioApp | `fs_grep` | 1 | `fs_grep`, `knowledge_vault_search`, `memory_search` | 196.76 |
| pl-07 | pl | wypisz pliki w katalogu console | `fs_list` | 1 | `fs_list`, `orchestrator_claim_paths`, `fs_delete` | 125.9 |
| pl-08 | pl | edytuj plik server.ts i popraw błąd | `fs_edit` | 1 | `fs_edit`, `agent_efficiency_fuzzy_patch`, `goal_update` | 104.36 |
| pl-09 | pl | zapisz nowy plik konfiguracyjny | `fs_write` | 1 | `fs_write`, `orchestrator_claim_paths`, `rag_ingest_text` | 128.21 |
| pl-10 | pl | sprawdź status repozytorium git | `git_status` | 1 | `git_status`, `git_diff`, `git_branch` | 100.96 |
| pl-11 | pl | pokaż historię commitów | `git_log` | 1 | `git_log`, `handover_list`, `process_logs` | 94.75 |
| pl-12 | pl | pokaż diff moich zmian | `git_diff` | 1 | `git_diff`, `skill_diff`, `agent_get` | 96.29 |
| pl-13 | pl | utwórz PR z moich zmian | `pr_create` | 1 | `pr_create`, `pr_prepare`, `pr_status` | 80.58 |
| pl-14 | pl | sprawdź status pull requesta | `pr_status` | 2 | `pr_checks`, `pr_status`, `pr_prepare` | 101.17 |
| pl-15 | pl | uruchom testy w sandboxie | `sandbox_run` | 3 | `test_run`, `sandbox_exec`, `sandbox_run` | 107 |
| pl-16 | pl | wykonaj polecenie w sandboxie | `sandbox_exec` | 1 | `sandbox_exec`, `sandbox_run`, `sandbox_policy` | 123.43 |
| pl-17 | pl | uruchom testy projektu | `test_run` | 1 | `test_run`, `test_failures`, `test_rerun_failed` | 112.18 |
| pl-18 | pl | pokaż nieudane testy | `test_failures` | 1 | `test_failures`, `test_rerun_failed`, `eval_suite_list` | 116.84 |
| pl-19 | pl | sprawdź status deploymentu | `deploy_status` | 1 | `deploy_status`, `deploy_plan`, `pr_checks` | 111.95 |
| pl-20 | pl | wdróż aplikację na produkcję | `deploy_run` | 3 | `app_deploy`, `deploy_plan`, `deploy_run` | 138.18 |
| pl-21 | pl | ile tokenów zużył dzisiejszy run | `usage_report` | 6 | `token_create`, `token_list`, `token_revoke` | 121.08 |
| pl-22 | pl | pokaż raport kosztów | `cost_attribution_report` | 1 | `cost_attribution_report`, `budget_report`, `model_price_list` | 101.26 |
| pl-23 | pl | ustaw miesięczny budżet | `budget_set` | 1 | `budget_set`, `cost_attribution_set_budget`, `budget_check` | 101.98 |
| pl-24 | pl | pokaż trace dla ostatniego wywołania | `trace_query` | 1 | `trace_query`, `trace_record`, `trace_mine` | 130.38 |
| pl-25 | pl | przeanalizuj trace wydajności | `trace_analyze` | 1 | `trace_analyze`, `trace_optimize_prompt`, `agent_insight_engine_analyze` | 122.02 |
| pl-26 | pl | zagraj w dojo | `dojo_schedule_run_now`, `dojo_template_deploy` | 2 | `dojo_compare_runs`, `dojo_schedule_run_now`, `skill_matrix_auto_assign_training` | 108.16 |
| pl-27 | pl | dodaj zadanie do listy zadań | `task_add` | 1 | `task_add`, `task_list`, `golden_task_list` | 109.62 |
| pl-28 | pl | utwórz nowy cel | `goal_create` | 1 | `goal_create`, `goal_verify`, `goal_delete` | 94.3 |
| pl-29 | pl | dodaj dokument do bazy RAG | `rag_ingest_text` | 1 | `rag_ingest_text`, `rag_delete_document`, `rag_collections` | 122.78 |
| pl-30 | pl | przeszukaj bazę RAG | `rag_search` | 1 | `rag_search`, `rag_collections`, `rag_index_workspace` | 117.96 |
| en-01 | en | save a memory note about the release process | `memory_set` | 1 | `memory_set`, `memory_delete`, `memory_get` | 124.68 |
| en-02 | en | search memory for deployment notes | `memory_search` | 1 | `memory_search`, `memory_delete`, `memory_get` | 194.35 |
| en-03 | en | list all memories | `memory_list` | 1 | `memory_list`, `agent_brainstorming_list_boards`, `handover_list` | 169.11 |
| en-04 | en | read the README file | `fs_read` | 1 | `fs_read`, `skill_read`, `browser_inspect` | 112.56 |
| en-05 | en | find files mentioning agent profile | `fs_grep` | 6 | `agent_setup_list_profiles`, `agent_blackboard_query`, `agent_swarm_help_request` | 116.66 |
| en-06 | en | list files in console directory | `fs_list` | 1 | `fs_list`, `orchestrator_claim_paths`, `fs_delete` | 128.23 |
| en-07 | en | edit server.ts to fix the handler | `fs_edit` | 2 | `agent_efficiency_fuzzy_patch`, `fs_edit`, `mcp_fleet_server_analytics` | 89.97 |
| en-08 | en | check git status | `git_status` | 1 | `git_status`, `env_check`, `pr_checks` | 121.41 |
| en-09 | en | show recent commits | `git_log` | 1 | `git_log`, `handover_list`, `cron_list` | 188.37 |
| en-10 | en | show diff of my changes | `git_diff` | 1 | `git_diff`, `skill_diff`, `agent_list` | 134.29 |
| en-11 | en | create a pull request from my changes | `pr_create` | 1 | `pr_create`, `pr_prepare`, `pr_status` | 122.47 |
| en-12 | en | check pull request status | `pr_status` | 2 | `pr_checks`, `pr_status`, `mcp_universal_registry_pull` | 95.15 |
| en-13 | en | run tests in sandbox | `sandbox_run` | 3 | `test_run`, `sandbox_exec`, `sandbox_run` | 107.08 |
| en-14 | en | execute command in sandbox | `sandbox_exec` | 1 | `sandbox_exec`, `sandbox_run`, `process_start` | 132.15 |
| en-15 | en | run the test suite | `test_run` | 1 | `test_run`, `test_failures`, `test_rerun_failed` | 130.07 |
| en-16 | en | show failed tests | `test_failures` | 1 | `test_failures`, `test_rerun_failed`, `eval_suite_list` | 111.02 |
| en-17 | en | check deployment status | `deploy_status` | 1 | `deploy_status`, `pr_checks`, `agent_state` | 94.41 |
| en-18 | en | deploy the app to production | `deploy_run` | 3 | `app_deploy`, `deploy_plan`, `deploy_run` | 135.89 |
| en-19 | en | how many tokens did today's run use | `usage_report` | 6 | `token_create`, `token_list`, `token_revoke` | 121.17 |
| en-20 | en | show cost attribution report | `cost_attribution_report` | 1 | `cost_attribution_report`, `cost_attribution_record`, `cost_attribution_set_budget` | 122.77 |
| en-21 | en | set monthly budget | `budget_set` | 1 | `budget_set`, `cost_attribution_set_budget`, `budget_check` | 115.86 |
| en-22 | en | show trace for the last call | `trace_query` | 1 | `trace_query`, `trace_record`, `trace_analyze` | 74.46 |
| en-23 | en | add a task to the task list | `task_add` | 1 | `task_add`, `task_list`, `golden_task_list` | 89.59 |
| en-24 | en | create a new goal | `goal_create` | 1 | `goal_create`, `goal_update`, `goal_verify` | 91.61 |
| en-25 | en | ingest text into RAG index | `rag_ingest_text` | 1 | `rag_ingest_text`, `rag_index_workspace`, `rag_delete_document` | 142.49 |
| en-26 | en | search RAG collections | `rag_search` | 2 | `rag_collections`, `rag_search`, `rag_index_workspace` | 134.81 |
| en-27 | en | link two knowledge graph nodes | `graph_link` | 2 | `graph_neighbors`, `graph_link`, `knowledge_context` | 104.69 |
| en-28 | en | fetch a web page | `web_fetch` | 1 | `web_fetch`, `pages_delete`, `pages_deploy` | 114.02 |
| en-29 | en | open page in browser | `browser_navigate` | 1 | `browser_navigate`, `browser_open`, `browser_screenshot` | 189.29 |
| en-30 | en | store a secret | `secret_set` | 1 | `secret_set`, `secret_list`, `secret_remove` | 97.94 |

## Audit of the full `tools/list`

- Tools audited: **364**
- Missing `description`: **0**
- Missing `title`: **0**
- Descriptions shorter than 120 chars: **111**
- Descriptions with no use/return cue (`\b(when|use|call|before|after|returns?|output|result|zwraca|zwr[oó][cć]|wynik|kiedy|u[zż]yj|wywo[łl]aj|przed|po)\b`): **228**
- Tools missing at least one annotation hint: **0**
- Tools with no annotations object: **0**
- Tools with more than 8 input parameters: **32**
- Tools with `outputSchema`: **20**
- Potential duplicate pairs (thresholds 0.8 name / 0.6 description Jaccard): **27**

### Annotations

| Hint | true | false | missing |
| --- | ---: | ---: | ---: |
| `readOnlyHint` | 161 | 203 | 0 |
| `destructiveHint` | 28 | 336 | 0 |
| `idempotentHint` | 264 | 100 | 0 |
| `openWorldHint` | 31 | 333 | 0 |

### Tools with more than 8 input parameters

| Tool | Parameters |
| --- | ---: |
| `mcp_universal_registry_register` | 15 |
| `optimization_journal_record` | 14 |
| `agent_handoff_capsule_create` | 13 |
| `agent_setup_apply_profile` | 13 |
| `cost_attribution_record` | 13 |
| `dojo_schedule_create` | 13 |
| `orchestrator_submit_task_plan` | 13 |
| `agent_efficiency_hypothesis_ledger` | 12 |
| `goal_update` | 12 |
| `knowledge_vault_commit` | 12 |
| `agent_blackboard_upsert` | 11 |
| `dojo_intake_grounder_commit` | 11 |
| `mcp_bridge_add` | 11 |
| `skill_builder_sandbox_validate` | 11 |
| `agent_bundle_assemble` | 10 |
| `agent_shared_env_pack_assemble` | 10 |
| `orchestrator_peer_review_signoff` | 10 |
| `outcome_query` | 10 |
| `outcome_record` | 10 |
| `route_receipt` | 10 |
| `agent_behavior_audit_module` | 9 |
| `agent_create` | 9 |
| `agent_presence_heartbeat` | 9 |
| `agent_swarm_help_request` | 9 |
| `agent_update` | 9 |
| `cron_create` | 9 |
| `dojo_task_prioritizer_record_rl_feedback` | 9 |
| `dojo_template_save` | 9 |
| `eval_suite_save` | 9 |
| `goal_create` | 9 |
| `mcp_plugin_scaffold_generate` | 9 |
| `sandbox_exec` | 9 |

### Potential duplicate pairs

Method: nameSimilarity = 1 - Levenshtein(nameA, nameB) / max(lenA, lenB); descriptionJaccard = Jaccard over lowercase word tokens (length >= 3) of title + description. A pair is listed when either score reaches its threshold.

| A | B | Name similarity | Description Jaccard | Reason |
| --- | --- | ---: | ---: | --- |
| `workflow_run` | `workflow_runs` | 0.923 | 0.174 | name |
| `cost_attribution_record` | `cost_attribution_report` | 0.913 | 0.22 | name |
| `agent_state` | `agent_stats` | 0.909 | 0.15 | name |
| `memory_get` | `memory_set` | 0.9 | 0.158 | name |
| `ai_provider_list` | `ai_provider_test` | 0.875 | 0.103 | name |
| `auto_compliance_auditor_scan` | `auto_compliance_auditor_status` | 0.867 | 0.298 | name |
| `ephemeral_memory_sweeper_scan` | `ephemeral_memory_sweeper_sweep` | 0.867 | 0.298 | name |
| `dojo_skill_suggestion_analyze` | `dojo_skill_suggestion_apply` | 0.862 | 0.233 | name |
| `mcp_universal_registry_query` | `mcp_universal_registry_verify` | 0.862 | 0.136 | name |
| `mcp_universal_registry_pull` | `mcp_universal_registry_query` | 0.857 | 0.109 | name |
| `knowledge_vault_get` | `knowledge_vault_list` | 0.85 | 0.108 | name |
| `agent_health_guardian_logs` | `agent_health_guardian_scan` | 0.846 | 0.176 | name |
| `agent_brainstorming_list_boards` | `agent_brainstorming_upsert_board` | 0.844 | 0.387 | name |
| `reflection_grounded_list` | `reflection_grounded_save` | 0.833 | 0.107 | name |
| `skill_delete` | `skill_demote` | 0.833 | 0.105 | name |
| `mcp_plugin_scaffold_generate` | `mcp_plugin_scaffold_templates` | 0.828 | 0.136 | name |
| `agent_blackboard_query` | `agent_blackboard_upsert` | 0.826 | 0.294 | name |
| `dojo_drift_detector_reanchor` | `dojo_drift_detector_report` | 0.821 | 0.159 | name |
| `dojo_intake_grounder_commit` | `dojo_intake_grounder_inject` | 0.815 | 0.217 | name |
| `dojo_intake_grounder_commit` | `dojo_intake_grounder_list` | 0.815 | 0.239 | name |
| `dojo_intake_grounder_inject` | `dojo_intake_grounder_list` | 0.815 | 0.424 | name |
| `ephemeral_memory_sweeper_restore` | `ephemeral_memory_sweeper_scan` | 0.813 | 0.167 | name |
| `ephemeral_memory_sweeper_restore` | `ephemeral_memory_sweeper_sweep` | 0.813 | 0.282 | name |
| `browser_session_close` | `browser_sessions_list` | 0.81 | 0.167 | name |
| `mcp_universal_registry_register` | `mcp_universal_registry_verify` | 0.806 | 0.159 | name |
| `dojo_schedule_create` | `dojo_schedule_delete` | 0.8 | 0.167 | name |
| `mcp_bridge_add` | `mcp_bridge_call` | 0.8 | 0.308 | name |

### Tools with short descriptions

`agent_blackboard_query`, `agent_bundle_assemble`, `agent_bundle_match_task`, `agent_command_ack`, `agent_enable`, `agent_get`, `agent_list`, `agent_semantic_lock_release`, `agent_state`, `ai_provider_test`, `app_control`, `app_deploy`, `app_list`, `app_logs`, `app_remove`, `artifact_delete`, `browser_inspect`, `browser_navigate`, `browser_open`, `browser_screenshot`, `browser_session_close`, `browser_sessions_list`, `browser_type`, `cron_delete`, `cron_list`, `cron_toggle`, `db_list`, `db_schema`, `dojo_schedule_delete`, `dojo_schedule_toggle`, `env_check`, `eval_suite_list`, `fs_delete`, `fs_edit`, `fs_grep`, `fs_list`, `fs_read`, `git_commit`, `git_log`, `git_status`, `goal_delete`, `handover_list`, `handover_read`, `handover_save`, `knowledge_vault_search`, `macro_tool_execute`, `mcp_booster_tx_commit`, `mcp_bridge_call`, `mcp_bridge_list`, `mcp_bridge_remove`, `mcp_bridge_sync`, `mcp_bridge_toggle`, `memory_delete`, `memory_get`, `memory_list`, `memory_search`, `memory_set`, `optimization_journal_record`, `policy_status`, `process_logs`, `process_stop`, `prompt_delete`, `prompt_get`, `prompt_list`, `prompt_render`, `prompt_save`, `rag_collections`, `rag_delete_document`, `rag_ingest_text`, `roi_cache_invalidate`, `sandbox_destroy`, `sandbox_info`, `sandbox_list`, `sandbox_reset`, `sandbox_vm_eval`, `secret_list`, `secret_remove`, `secret_set`, `skill_browse`, `skill_create`, `skill_delete`, `skill_diff`, `skill_import`, `skill_list`, `skill_prune_consolidate`, `skill_read`, `skill_rollback`, `skill_sync`, `source_add`, `source_list`, `source_remove`, `swarm_list`, `swarm_status`, `task_add`, `task_list`, `task_remove`, `task_update`, `token_list`, `token_revoke`, `trace_analyze`, `trace_query`, `trace_record`, `usage_report`, `web_fetch`, `webhook_delete`, `webhook_list`, `workflow_delete`, `workflow_get`, `workflow_list`, `workflow_run`, `workflow_runs`

### Tools with no use/return cue in the description

`agent_behavior_audit_module`, `agent_blackboard_query`, `agent_blackboard_upsert`, `agent_brainstorming_list_boards`, `agent_brainstorming_serialize_to_orchestrator`, `agent_brainstorming_upsert_board`, `agent_bundle_assemble`, `agent_bundle_list`, `agent_bundle_match_task`, `agent_command_ack`, `agent_consensus_propose`, `agent_consensus_vote`, `agent_disable`, `agent_efficiency_checkpoint_cursor`, `agent_efficiency_hypothesis_ledger`, `agent_efficiency_json_repair`, `agent_efficiency_model_tier_route`, `agent_efficiency_symbol_skeleton`, `agent_enable`, `agent_env_dependency_doctor`, `agent_executive_summary`, `agent_handoff_capsule_create`, `agent_health_guardian_logs`, `agent_health_guardian_reset_retry`, `agent_health_guardian_scan`, `agent_insight_engine_analyze`, `agent_playbook_compose`, `agent_playbook_list`, `agent_presence_heartbeat`, `agent_rotate_token`, `agent_semantic_lock_acquire`, `agent_semantic_lock_release`, `agent_setup_apply_profile`, `agent_shared_env_pack_assemble`, `agent_shared_env_pack_list`, `agent_state_sync_broadcast`, `agent_swarm_help_request`, `agent_swarm_help_resolve`, `agent_swarm_toolbelt_federate`, `agent_task_auction_delegate`, `agent_update`, `ai_complete`, `ai_provider_test`, `app_control`, `app_deploy`, `app_logs`, `app_remove`, `audit_verify`, `auto_compliance_auditor_remediate`, `auto_compliance_auditor_scan`, `autonomous_swarm_analytics_report`, `browser_inspect`, `browser_screenshot`, `browser_session_close`, `browser_type`, `budget_set`, `cost_attribution_report`, `cost_attribution_set_budget`, `cost_predictor_configure_alert`, `cost_predictor_forecast`, `cron_delete`, `cron_toggle`, `db_execute`, `db_list`, `db_query`, `dojo_compare_runs`, `dojo_drift_detector_analyze`, `dojo_export_session_report`, `dojo_intake_grounder_commit`, `dojo_intake_grounder_inject`, `dojo_intake_grounder_list`, `dojo_schedule_delete`, `dojo_schedule_list`, `dojo_schedule_run_now`, `dojo_schedule_toggle`, `dojo_skill_suggestion_analyze`, `dojo_task_prioritizer_apply`, `dojo_task_prioritizer_evaluate`, `dojo_task_prioritizer_record_rl_feedback`, `dojo_template_deploy`, `dojo_template_list`, `dojo_template_save`, `env_check`, `ephemeral_memory_sweeper_restore`, `ephemeral_memory_sweeper_scan`, `ephemeral_memory_sweeper_sweep`, `eval_suite_list`, `eval_suite_save`, `fs_delete`, `fs_edit`, `fs_grep`, `fs_list`, `fs_read`, `git_branch`, `git_commit`, `goal_create`, `goal_delete`, `goal_log_progress`, `goal_resume_brief`, `goal_update`, `golden_task_list`, `golden_task_save`, `graph_link`, `graph_neighbors`, `handover_list`, `handover_read`, `handover_save`, `http_request`, `interaction_log_query`, `knowledge_vault_commit`, `knowledge_vault_get`, `knowledge_vault_search`, `knowledge_vault_verify`, `macro_tool_execute`, `mcp_booster_compact_session`, `mcp_booster_scan_injection`, `mcp_booster_semantic_route`, `mcp_booster_tx_rollback`, `mcp_booster_verify_contracts`, `mcp_booster_watchdog_scan`, `mcp_bridge_add`, `mcp_bridge_remove`, `mcp_bridge_repin`, `mcp_bridge_sync`, `mcp_bridge_toggle`, `mcp_fleet_disconnect_alerts`, `mcp_fleet_health_probe`, `mcp_fleet_overview_report`, `mcp_plugin_scaffold_generate`, `mcp_universal_registry_pull`, `mcp_universal_registry_query`, `mcp_universal_registry_register`, `mcp_universal_registry_resolve_deps`, `mcp_universal_registry_verify`, `memory_cross_pollinate`, `memory_delete`, `memory_get`, `memory_list`, `memory_search`, `memory_set`, `optimization_advice`, `orchestrator_autonomous_swarm`, `orchestrator_checkpoint_workstream`, `orchestrator_claim_paths`, `orchestrator_handoff`, `orchestrator_peer_review_signoff`, `orchestrator_publish_contract`, `orchestrator_status`, `pages_deployments`, `pattern_analyzer_scan`, `persona_modeler_list`, `persona_modeler_upsert_yaml`, `policy_simulate`, `policy_status`, `pr_create`, `pr_prepare`, `process_logs`, `process_stop`, `product_metrics`, `profiler_analyze`, `profiler_estimate_cost`, `prompt_delete`, `prompt_list`, `prompt_save`, `rag_collections`, `rag_delete_document`, `rag_index_workspace`, `rag_ingest_text`, `rag_search`, `reflection_list`, `reflection_propose`, `resource_notification_pause_task`, `resource_notification_poll`, `roi_business_case_report`, `roi_cache_lookup`, `sandbox_create`, `sandbox_destroy`, `sandbox_info`, `sandbox_reset`, `sandbox_run`, `sandbox_vm_eval`, `secret_remove`, `secret_set`, `skill_browse`, `skill_builder_sandbox_validate`, `skill_candidate_accept`, `skill_compare`, `skill_create`, `skill_delete`, `skill_demote`, `skill_diff`, `skill_import`, `skill_list`, `skill_matrix_add_requirement`, `skill_matrix_auto_assign_training`, `skill_matrix_evaluate`, `skill_promote`, `skill_prune_analyze`, `skill_prune_consolidate`, `skill_read`, `skill_rollback`, `skill_semantic_search`, `skill_sync`, `skills_eval_benchmark_suite`, `snapshot_create`, `snapshot_restore`, `snapshot_verify`, `source_add`, `source_list`, `source_remove`, `swarm_create`, `swarm_run`, `task_add`, `task_list`, `task_remove`, `task_update`, `token_create`, `token_list`, `token_revoke`, `trace_analyze`, `trace_optimize_prompt`, `trace_query`, `trace_record`, `web_fetch`, `webhook_create`, `webhook_delete`, `workflow_delete`, `workflow_run`

