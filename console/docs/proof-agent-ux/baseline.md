# Agent UX baseline (R0)

Generated 2026-12-15T14:58:51.493Z by `npx tsx scripts/agent-ux-bench.mts`, real `/mcp` on a local ephemeral port, protocol 2026-07-28.
Token estimate = `ceil(chars / 4)`. JSON size = UTF-16 length of `JSON.stringify(tools)` for the whole `tools/list` result.

## Tools list per profile

| Profile | Tools | Pages | JSON chars | Est. tokens | Sum of description chars | Avg description chars |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| `gateway` | 3 | 1 | 4385 | 1097 | 900 | 300 |
| `minimal` | 19 | 1 | 29518 | 7380 | 1457 | 76.7 |
| `coding` | 40 | 1 | 59929 | 14983 | 5881 | 147 |
| `orchestrator` | 50 | 1 | 83981 | 20996 | 6152 | 123 |
| `research` | 173 | 1 | 236823 | 59206 | 29554 | 170.8 |
| `ops` | 217 | 1 | 305296 | 76324 | 44098 | 203.2 |
| `full` | 364 | 1 | 497207 | 124302 | 67570 | 185.6 |

### Longest 10 descriptions per profile

#### `gateway`

| Tool | Description chars |
| --- | ---: |
| `code_mode_exec` | 425 |
| `tool_dispatch` | 267 |
| `tool_search` | 208 |

#### `minimal`

| Tool | Description chars |
| --- | ---: |
| `tool_search` | 208 |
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
| `agent_behavior_audit_module` | 352 |
| `auto_compliance_auditor_scan` | 330 |
| `mcp_universal_registry_pull` | 316 |
| `dojo_skill_suggestion_analyze` | 313 |
| `reflection_grounded_list` | 311 |
| `agent_efficiency_audit_report` | 307 |
| `reflection_verify` | 298 |
| `agent_state_sync_status` | 294 |
| `mcp_booster_report` | 294 |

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
| `sandbox_exec` | 595 |
| `budget_check` | 589 |
| `route_report` | 542 |
| `skill_promote` | 539 |

## `tool_search` accuracy (gateway profile)

Each command is sent as-is as tool_search({ query, limit: 25 }) through /mcp?profile=gateway. A query is a hit at rank r when any expected tool appears at rank r (1-based) in matches[]. MRR is the mean of 1/rank (0 when no expected tool is returned). Latency is the HTTP round trip in ms; one warm-up call is excluded.

| Set | Queries | Top-1 | Top-3 | MRR | Avg latency (ms) | Zero-result queries |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| all | 60 | 0.0% (0) | 0.0% (0) | 0.000 | 90.66 | 60 |
| pl | 30 | 0.0% (0) | 0.0% (0) | 0.000 | 94.20 | 30 |
| en | 30 | 0.0% (0) | 0.0% (0) | 0.000 | 87.11 | 30 |

Per-query detail:

| ID | Lang | Query | Expected | Rank | Top results | ms |
| --- | --- | --- | --- | ---: | --- | ---: |
| pl-01 | pl | zapisz notatkę do pamięci o konwencji commitów | `memory_set` | — | — | 95.62 |
| pl-02 | pl | znajdź podobne wpisy w pamięci o wdrożeniu | `memory_search` | — | — | 99.5 |
| pl-03 | pl | wylistuj wszystkie notatki z pamięci | `memory_list` | — | — | 67.46 |
| pl-04 | pl | usuń notatkę o starym hashu z pamięci | `memory_delete` | — | — | 100.4 |
| pl-05 | pl | odczytaj plik README projektu | `fs_read` | — | — | 162.44 |
| pl-06 | pl | wyszukaj w plikach gdzie używane jest createMcpAioApp | `fs_grep` | — | — | 92 |
| pl-07 | pl | wypisz pliki w katalogu console | `fs_list` | — | — | 86.16 |
| pl-08 | pl | edytuj plik server.ts i popraw błąd | `fs_edit` | — | — | 82.13 |
| pl-09 | pl | zapisz nowy plik konfiguracyjny | `fs_write` | — | — | 109.34 |
| pl-10 | pl | sprawdź status repozytorium git | `git_status` | — | — | 112.04 |
| pl-11 | pl | pokaż historię commitów | `git_log` | — | — | 127.3 |
| pl-12 | pl | pokaż diff moich zmian | `git_diff` | — | — | 164.35 |
| pl-13 | pl | utwórz PR z moich zmian | `pr_create` | — | — | 134.89 |
| pl-14 | pl | sprawdź status pull requesta | `pr_status` | — | — | 68.41 |
| pl-15 | pl | uruchom testy w sandboxie | `sandbox_run` | — | — | 89.68 |
| pl-16 | pl | wykonaj polecenie w sandboxie | `sandbox_exec` | — | — | 81.62 |
| pl-17 | pl | uruchom testy projektu | `test_run` | — | — | 71.15 |
| pl-18 | pl | pokaż nieudane testy | `test_failures` | — | — | 83.82 |
| pl-19 | pl | sprawdź status deploymentu | `deploy_status` | — | — | 96.22 |
| pl-20 | pl | wdróż aplikację na produkcję | `deploy_run` | — | — | 68.29 |
| pl-21 | pl | ile tokenów zużył dzisiejszy run | `usage_report` | — | — | 85.9 |
| pl-22 | pl | pokaż raport kosztów | `cost_attribution_report` | — | — | 94.04 |
| pl-23 | pl | ustaw miesięczny budżet | `budget_set` | — | — | 65.32 |
| pl-24 | pl | pokaż trace dla ostatniego wywołania | `trace_query` | — | — | 91.64 |
| pl-25 | pl | przeanalizuj trace wydajności | `trace_analyze` | — | — | 94.61 |
| pl-26 | pl | zagraj w dojo | `dojo_schedule_run_now`, `dojo_template_deploy` | — | — | 60.67 |
| pl-27 | pl | dodaj zadanie do listy zadań | `task_add` | — | — | 96.21 |
| pl-28 | pl | utwórz nowy cel | `goal_create` | — | — | 95.55 |
| pl-29 | pl | dodaj dokument do bazy RAG | `rag_ingest_text` | — | — | 61.59 |
| pl-30 | pl | przeszukaj bazę RAG | `rag_search` | — | — | 87.74 |
| en-01 | en | save a memory note about the release process | `memory_set` | — | — | 115.41 |
| en-02 | en | search memory for deployment notes | `memory_search` | — | — | 95.63 |
| en-03 | en | list all memories | `memory_list` | — | — | 81.53 |
| en-04 | en | read the README file | `fs_read` | — | — | 62.3 |
| en-05 | en | find files mentioning agent profile | `fs_grep` | — | — | 83.35 |
| en-06 | en | list files in console directory | `fs_list` | — | — | 151 |
| en-07 | en | edit server.ts to fix the handler | `fs_edit` | — | — | 108.89 |
| en-08 | en | check git status | `git_status` | — | — | 133.69 |
| en-09 | en | show recent commits | `git_log` | — | — | 86.06 |
| en-10 | en | show diff of my changes | `git_diff` | — | — | 59.13 |
| en-11 | en | create a pull request from my changes | `pr_create` | — | — | 94.33 |
| en-12 | en | check pull request status | `pr_status` | — | — | 72.25 |
| en-13 | en | run tests in sandbox | `sandbox_run` | — | — | 58.84 |
| en-14 | en | execute command in sandbox | `sandbox_exec` | — | — | 75.35 |
| en-15 | en | run the test suite | `test_run` | — | — | 72.64 |
| en-16 | en | show failed tests | `test_failures` | — | — | 56.64 |
| en-17 | en | check deployment status | `deploy_status` | — | — | 77.75 |
| en-18 | en | deploy the app to production | `deploy_run` | — | — | 74.45 |
| en-19 | en | how many tokens did today's run use | `usage_report` | — | — | 73.09 |
| en-20 | en | show cost attribution report | `cost_attribution_report` | — | — | 97.36 |
| en-21 | en | set monthly budget | `budget_set` | — | — | 87.23 |
| en-22 | en | show trace for the last call | `trace_query` | — | — | 60.48 |
| en-23 | en | add a task to the task list | `task_add` | — | — | 78.09 |
| en-24 | en | create a new goal | `goal_create` | — | — | 106.79 |
| en-25 | en | ingest text into RAG index | `rag_ingest_text` | — | — | 78.13 |
| en-26 | en | search RAG collections | `rag_search` | — | — | 85.92 |
| en-27 | en | link two knowledge graph nodes | `graph_link` | — | — | 90.29 |
| en-28 | en | fetch a web page | `web_fetch` | — | — | 63.77 |
| en-29 | en | open page in browser | `browser_navigate` | — | — | 163.27 |
| en-30 | en | store a secret | `secret_set` | — | — | 69.6 |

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

