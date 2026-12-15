# Agent UX benchmark (R0 baseline to current): before and after

Generated 2026-12-15T19:42:43.346Z by `npx tsx scripts/agent-ux-bench.mts`, real `/mcp` on a local ephemeral port, protocol 2026-07-28.
Token estimate = `ceil(chars / 4)`. JSON size = UTF-16 length of `JSON.stringify(tools)` for the whole `tools/list` result.

## Before / after (gateway profile)

| Metric | R0 before | R1 after |
| --- | ---: | ---: |
| Gateway `tools/list` tools | 3 | 3 |
| Gateway `tools/list` est. tokens | 1097 | 1153 |
| Top-1 (all 60) | 0.0% (0) | 81.7% (49) |
| Top-3 (all 60) | 0.0% (0) | 95.0% (57) |
| MRR (all 60) | 0 | 0.8803 |
| Avg latency (ms) | 90.66 | 119.14 |
| Zero-result queries | 60 | 0 |

### Per language

| Language | Queries | Top-1 before | Top-1 after | Top-3 before | Top-3 after | MRR before | MRR after | Avg ms before | Avg ms after |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| pl | 30 | 0.0% | 86.7% | 0.0% | 96.7% | 0 | 0.9103 | 94.2 | 124.77 |
| en | 30 | 0.0% | 76.7% | 0.0% | 93.3% | 0 | 0.8503 | 87.11 | 113.51 |

### Five examples with a top-1 hit in the current run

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
| `gateway` | 3 | 1 | 4610 | 1153 | 432 | 144 |
| `minimal` | 19 | 1 | 31751 | 7938 | 2592 | 136.4 |
| `coding` | 40 | 1 | 62072 | 15518 | 5572 | 139.3 |
| `orchestrator` | 50 | 1 | 86923 | 21731 | 7076 | 141.5 |
| `research` | 173 | 1 | 238989 | 59748 | 26888 | 155.4 |
| `ops` | 217 | 1 | 301324 | 75331 | 33113 | 152.6 |
| `full` | 364 | 1 | 497597 | 124400 | 54289 | 149.1 |

### Longest 10 descriptions per profile

#### `gateway`

| Tool | Description chars |
| --- | ---: |
| `code_mode_exec` | 152 |
| `tool_dispatch` | 149 |
| `tool_search` | 131 |

#### `minimal`

| Tool | Description chars |
| --- | ---: |
| `skill_sync` | 149 |
| `skill_import` | 147 |
| `memory_set` | 146 |
| `skill_create` | 145 |
| `source_add` | 145 |
| `source_remove` | 144 |
| `skill_delete` | 138 |
| `env_check` | 137 |
| `skill_semantic_search` | 137 |
| `memory_delete` | 136 |

#### `coding`

| Tool | Description chars |
| --- | ---: |
| `fs_write` | 225 |
| `git_commit` | 151 |
| `git_branch` | 150 |
| `sandbox_create` | 150 |
| `sandbox_run` | 150 |
| `sandbox_reset` | 148 |
| `memory_set` | 146 |
| `test_rerun_failed` | 146 |
| `fs_edit` | 145 |
| `skill_create` | 145 |

#### `orchestrator`

| Tool | Description chars |
| --- | ---: |
| `fs_write` | 225 |
| `orchestrator_handoff` | 160 |
| `orchestrator_claim_paths` | 159 |
| `orchestrator_peer_review_signoff` | 158 |
| `orchestrator_checkpoint_workstream` | 153 |
| `orchestrator_publish_contract` | 153 |
| `orchestrator_submit_task_plan` | 152 |
| `goal_update` | 151 |
| `goal_create` | 150 |
| `graph_link` | 148 |

#### `research`

| Tool | Description chars |
| --- | ---: |
| `ephemeral_memory_sweeper_sweep` | 217 |
| `ephemeral_memory_sweeper_restore` | 210 |
| `mcp_universal_registry_verify` | 208 |
| `dojo_intake_grounder_commit` | 205 |
| `dojo_intake_grounder_list` | 196 |
| `mcp_universal_registry_query` | 196 |
| `ephemeral_memory_sweeper_scan` | 193 |
| `dojo_intake_grounder_inject` | 185 |
| `agent_brainstorming_upsert_board` | 173 |
| `dojo_skill_suggestion_apply` | 170 |

#### `ops`

| Tool | Description chars |
| --- | ---: |
| `ephemeral_memory_sweeper_sweep` | 217 |
| `ephemeral_memory_sweeper_restore` | 210 |
| `mcp_universal_registry_verify` | 208 |
| `dojo_intake_grounder_commit` | 205 |
| `dojo_intake_grounder_list` | 196 |
| `mcp_universal_registry_query` | 196 |
| `ephemeral_memory_sweeper_scan` | 193 |
| `dojo_intake_grounder_inject` | 185 |
| `agent_brainstorming_upsert_board` | 173 |
| `dojo_skill_suggestion_apply` | 170 |

#### `full`

| Tool | Description chars |
| --- | ---: |
| `fs_write` | 225 |
| `ephemeral_memory_sweeper_sweep` | 217 |
| `ephemeral_memory_sweeper_restore` | 210 |
| `mcp_universal_registry_verify` | 208 |
| `dojo_intake_grounder_commit` | 205 |
| `dojo_intake_grounder_list` | 196 |
| `mcp_universal_registry_query` | 196 |
| `ephemeral_memory_sweeper_scan` | 193 |
| `agent_rotate_token` | 185 |
| `dojo_intake_grounder_inject` | 185 |

## `tool_search` accuracy (gateway profile)

Each command is sent as-is as tool_search({ query, limit: 20 }) through /mcp?profile=gateway. A query is a hit at rank r when any expected tool appears at rank r (1-based) in matches[]. MRR is the mean of 1/rank (0 when no expected tool is returned). Latency is the HTTP round trip in ms; one warm-up call is excluded.

| Set | Queries | Top-1 | Top-3 | MRR | Avg latency (ms) | Zero-result queries |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| all | 60 | 81.7% (49) | 95.0% (57) | 0.880 | 119.14 | 0 |
| pl | 30 | 86.7% (26) | 96.7% (29) | 0.910 | 124.77 | 0 |
| en | 30 | 76.7% (23) | 93.3% (28) | 0.850 | 113.51 | 0 |

Per-query detail:

| ID | Lang | Query | Expected | Rank | Top results | ms |
| --- | --- | --- | --- | ---: | --- | ---: |
| pl-01 | pl | zapisz notatkę do pamięci o konwencji commitów | `memory_set` | 1 | `memory_set`, `memory_get`, `memory_delete` | 142.13 |
| pl-02 | pl | znajdź podobne wpisy w pamięci o wdrożeniu | `memory_search` | 1 | `memory_search`, `memory_delete`, `memory_get` | 134.46 |
| pl-03 | pl | wylistuj wszystkie notatki z pamięci | `memory_list` | 1 | `memory_list`, `memory_search`, `memory_delete` | 126.33 |
| pl-04 | pl | usuń notatkę o starym hashu z pamięci | `memory_delete` | 1 | `memory_delete`, `memory_get`, `memory_list` | 138.55 |
| pl-05 | pl | odczytaj plik README projektu | `fs_read` | 1 | `fs_read`, `browser_inspect`, `artifact_read` | 135.55 |
| pl-06 | pl | wyszukaj w plikach gdzie używane jest createMcpAioApp | `fs_grep` | 1 | `fs_grep`, `agent_bundle_match_task`, `agent_blackboard_query` | 147.93 |
| pl-07 | pl | wypisz pliki w katalogu console | `fs_list` | 1 | `fs_list`, `orchestrator_claim_paths`, `fs_delete` | 125.68 |
| pl-08 | pl | edytuj plik server.ts i popraw błąd | `fs_edit` | 1 | `fs_edit`, `agent_efficiency_fuzzy_patch`, `task_update` | 130.65 |
| pl-09 | pl | zapisz nowy plik konfiguracyjny | `fs_write` | 1 | `fs_write`, `rag_ingest_text`, `orchestrator_claim_paths` | 116.23 |
| pl-10 | pl | sprawdź status repozytorium git | `git_status` | 1 | `git_status`, `git_diff`, `git_branch` | 125.35 |
| pl-11 | pl | pokaż historię commitów | `git_log` | 1 | `git_log`, `process_logs`, `dojo_schedule_list` | 111.72 |
| pl-12 | pl | pokaż diff moich zmian | `git_diff` | 1 | `git_diff`, `skill_diff`, `agent_get` | 117.64 |
| pl-13 | pl | utwórz PR z moich zmian | `pr_create` | 1 | `pr_create`, `mcp_universal_registry_pull`, `agent_swarm_help_request` | 107.91 |
| pl-14 | pl | sprawdź status pull requesta | `pr_status` | 2 | `pr_checks`, `pr_status`, `pr_create` | 119.7 |
| pl-15 | pl | uruchom testy w sandboxie | `sandbox_run` | 3 | `test_run`, `sandbox_exec`, `sandbox_run` | 109.72 |
| pl-16 | pl | wykonaj polecenie w sandboxie | `sandbox_exec` | 1 | `sandbox_exec`, `sandbox_run`, `sandbox_vm_eval` | 113.16 |
| pl-17 | pl | uruchom testy projektu | `test_run` | 1 | `test_run`, `test_failures`, `test_rerun_failed` | 107.09 |
| pl-18 | pl | pokaż nieudane testy | `test_failures` | 1 | `test_failures`, `test_rerun_failed`, `eval_suite_list` | 112.7 |
| pl-19 | pl | sprawdź status deploymentu | `deploy_status` | 1 | `deploy_status`, `pr_checks`, `deploy_plan` | 179.42 |
| pl-20 | pl | wdróż aplikację na produkcję | `deploy_run` | 3 | `app_deploy`, `deploy_plan`, `deploy_run` | 124.59 |
| pl-21 | pl | ile tokenów zużył dzisiejszy run | `usage_report` | 7 | `token_create`, `token_list`, `token_revoke` | 151.78 |
| pl-22 | pl | pokaż raport kosztów | `cost_attribution_report` | 1 | `cost_attribution_report`, `budget_report`, `cost_attribution_record` | 129.75 |
| pl-23 | pl | ustaw miesięczny budżet | `budget_set` | 1 | `budget_set`, `cost_attribution_set_budget`, `budget_check` | 108.46 |
| pl-24 | pl | pokaż trace dla ostatniego wywołania | `trace_query` | 1 | `trace_query`, `trace_mine`, `trace_record` | 110.55 |
| pl-25 | pl | przeanalizuj trace wydajności | `trace_analyze` | 1 | `trace_analyze`, `trace_optimize_prompt`, `trace_query` | 118.51 |
| pl-26 | pl | zagraj w dojo | `dojo_schedule_run_now`, `dojo_template_deploy` | 1 | `dojo_schedule_run_now`, `dojo_compare_runs`, `skill_matrix_auto_assign_training` | 119.95 |
| pl-27 | pl | dodaj zadanie do listy zadań | `task_add` | 1 | `task_add`, `task_list`, `golden_task_save` | 123.05 |
| pl-28 | pl | utwórz nowy cel | `goal_create` | 1 | `goal_create`, `goal_delete`, `goal_log_progress` | 108.35 |
| pl-29 | pl | dodaj dokument do bazy RAG | `rag_ingest_text` | 1 | `rag_ingest_text`, `rag_delete_document`, `rag_collections` | 118.18 |
| pl-30 | pl | przeszukaj bazę RAG | `rag_search` | 1 | `rag_search`, `rag_collections`, `rag_delete_document` | 127.99 |
| en-01 | en | save a memory note about the release process | `memory_set` | 1 | `memory_set`, `memory_get`, `memory_delete` | 128.52 |
| en-02 | en | search memory for deployment notes | `memory_search` | 1 | `memory_search`, `memory_delete`, `memory_get` | 132.77 |
| en-03 | en | list all memories | `memory_list` | 1 | `memory_list`, `handover_list`, `memory_search` | 119.61 |
| en-04 | en | read the README file | `fs_read` | 1 | `fs_read`, `browser_inspect`, `artifact_read` | 132.14 |
| en-05 | en | find files mentioning agent profile | `fs_grep` | 5 | `agent_setup_list_profiles`, `agent_blackboard_query`, `agent_bundle_match_task` | 102.35 |
| en-06 | en | list files in console directory | `fs_list` | 1 | `fs_list`, `orchestrator_claim_paths`, `fs_delete` | 131.45 |
| en-07 | en | edit server.ts to fix the handler | `fs_edit` | 2 | `agent_efficiency_fuzzy_patch`, `fs_edit`, `task_update` | 113.15 |
| en-08 | en | check git status | `git_status` | 1 | `git_status`, `env_check`, `pr_checks` | 105.95 |
| en-09 | en | show recent commits | `git_log` | 1 | `git_log`, `process_logs`, `dojo_schedule_list` | 110.97 |
| en-10 | en | show diff of my changes | `git_diff` | 1 | `git_diff`, `skill_diff`, `golden_task_save` | 102.65 |
| en-11 | en | create a pull request from my changes | `pr_create` | 1 | `pr_create`, `mcp_universal_registry_pull`, `agent_swarm_help_request` | 106.26 |
| en-12 | en | check pull request status | `pr_status` | 2 | `pr_checks`, `pr_status`, `pr_create` | 107.33 |
| en-13 | en | run tests in sandbox | `sandbox_run` | 3 | `test_run`, `sandbox_exec`, `sandbox_run` | 108.57 |
| en-14 | en | execute command in sandbox | `sandbox_exec` | 1 | `sandbox_exec`, `sandbox_run`, `sandbox_vm_eval` | 109.9 |
| en-15 | en | run the test suite | `test_run` | 1 | `test_run`, `test_failures`, `test_rerun_failed` | 111.75 |
| en-16 | en | show failed tests | `test_failures` | 1 | `test_failures`, `test_rerun_failed`, `eval_suite_list` | 108.8 |
| en-17 | en | check deployment status | `deploy_status` | 1 | `deploy_status`, `pr_checks`, `env_check` | 165.67 |
| en-18 | en | deploy the app to production | `deploy_run` | 3 | `app_deploy`, `deploy_plan`, `deploy_run` | 112.6 |
| en-19 | en | how many tokens did today's run use | `usage_report` | 7 | `token_create`, `token_list`, `token_revoke` | 109.73 |
| en-20 | en | show cost attribution report | `cost_attribution_report` | 1 | `cost_attribution_report`, `cost_attribution_record`, `cost_attribution_set_budget` | 111.7 |
| en-21 | en | set monthly budget | `budget_set` | 1 | `budget_set`, `cost_attribution_set_budget`, `budget_check` | 102.24 |
| en-22 | en | show trace for the last call | `trace_query` | 1 | `trace_query`, `trace_analyze`, `trace_record` | 104.98 |
| en-23 | en | add a task to the task list | `task_add` | 1 | `task_add`, `task_list`, `golden_task_save` | 109.34 |
| en-24 | en | create a new goal | `goal_create` | 1 | `goal_create`, `goal_delete`, `goal_log_progress` | 103.25 |
| en-25 | en | ingest text into RAG index | `rag_ingest_text` | 1 | `rag_ingest_text`, `rag_index_workspace`, `rag_delete_document` | 100.05 |
| en-26 | en | search RAG collections | `rag_search` | 2 | `rag_collections`, `rag_search`, `rag_index_workspace` | 101.1 |
| en-27 | en | link two knowledge graph nodes | `graph_link` | 1 | `graph_link`, `graph_neighbors`, `knowledge_context` | 105.54 |
| en-28 | en | fetch a web page | `web_fetch` | 1 | `web_fetch`, `pages_delete`, `pages_deploy` | 110.64 |
| en-29 | en | open page in browser | `browser_navigate` | 1 | `browser_navigate`, `browser_open`, `browser_inspect` | 125.86 |
| en-30 | en | store a secret | `secret_set` | 1 | `secret_set`, `secret_remove`, `secret_list` | 110.55 |

## Audit of the full `tools/list`

- Tools audited: **364**
- Missing `description`: **0**
- Missing `title`: **0**
- Descriptions shorter than 120 chars: **0**
- Descriptions with no use/return cue (`\b(when|use|call|before|after|returns?|output|result|zwraca|zwr[oó][cć]|wynik|kiedy|u[zż]yj|wywo[łl]aj|przed|po)\b`): **0**
- Tools missing at least one annotation hint: **0**
- Tools with no annotations object: **0**
- Tools with more than 8 input parameters: **0**
- Tools with `outputSchema`: **40**
- Potential duplicate pairs (thresholds 0.8 name / 0.6 description Jaccard): **27**

### Annotations

| Hint | true | false | missing |
| --- | ---: | ---: | ---: |
| `readOnlyHint` | 161 | 203 | 0 |
| `destructiveHint` | 28 | 336 | 0 |
| `idempotentHint` | 264 | 100 | 0 |
| `openWorldHint` | 31 | 333 | 0 |

### Tools with more than 8 input parameters

None.

### Potential duplicate pairs

Method: nameSimilarity = 1 - Levenshtein(nameA, nameB) / max(lenA, lenB); descriptionJaccard = Jaccard over lowercase word tokens (length >= 3) of title + the tool-specific description core before the shared When to use / Returns / Side effects pattern. A pair is listed when either score reaches its threshold.

| A | B | Name similarity | Description Jaccard | Reason |
| --- | --- | ---: | ---: | --- |
| `workflow_run` | `workflow_runs` | 0.923 | 0.083 | name |
| `cost_attribution_record` | `cost_attribution_report` | 0.913 | 0.217 | name |
| `agent_state` | `agent_stats` | 0.909 | 0.385 | name |
| `memory_get` | `memory_set` | 0.9 | 0.154 | name |
| `ai_provider_list` | `ai_provider_test` | 0.875 | 0.077 | name |
| `auto_compliance_auditor_scan` | `auto_compliance_auditor_status` | 0.867 | 0.185 | name |
| `ephemeral_memory_sweeper_scan` | `ephemeral_memory_sweeper_sweep` | 0.867 | 0.261 | name |
| `dojo_skill_suggestion_analyze` | `dojo_skill_suggestion_apply` | 0.862 | 0.435 | name |
| `mcp_universal_registry_query` | `mcp_universal_registry_verify` | 0.862 | 0.16 | name |
| `mcp_universal_registry_pull` | `mcp_universal_registry_query` | 0.857 | 0.172 | name |
| `knowledge_vault_get` | `knowledge_vault_list` | 0.85 | 0.15 | name |
| `agent_health_guardian_logs` | `agent_health_guardian_scan` | 0.846 | 0.115 | name |
| `agent_brainstorming_list_boards` | `agent_brainstorming_upsert_board` | 0.844 | 0.176 | name |
| `reflection_grounded_list` | `reflection_grounded_save` | 0.833 | 0 | name |
| `skill_delete` | `skill_demote` | 0.833 | 0.067 | name |
| `mcp_plugin_scaffold_generate` | `mcp_plugin_scaffold_templates` | 0.828 | 0.261 | name |
| `agent_blackboard_query` | `agent_blackboard_upsert` | 0.826 | 0.263 | name |
| `dojo_drift_detector_reanchor` | `dojo_drift_detector_report` | 0.821 | 0.111 | name |
| `dojo_intake_grounder_commit` | `dojo_intake_grounder_inject` | 0.815 | 0.192 | name |
| `dojo_intake_grounder_commit` | `dojo_intake_grounder_list` | 0.815 | 0.273 | name |
| `dojo_intake_grounder_inject` | `dojo_intake_grounder_list` | 0.815 | 0.278 | name |
| `ephemeral_memory_sweeper_restore` | `ephemeral_memory_sweeper_scan` | 0.813 | 0.095 | name |
| `ephemeral_memory_sweeper_restore` | `ephemeral_memory_sweeper_sweep` | 0.813 | 0.2 | name |
| `browser_session_close` | `browser_sessions_list` | 0.81 | 0.231 | name |
| `mcp_universal_registry_register` | `mcp_universal_registry_verify` | 0.806 | 0.24 | name |
| `dojo_schedule_create` | `dojo_schedule_delete` | 0.8 | 0.333 | name |
| `mcp_bridge_add` | `mcp_bridge_call` | 0.8 | 0.25 | name |

### Tools with short descriptions

None.

### Tools with no use/return cue in the description

None.

