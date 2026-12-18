# R221 / G7 frozen blind set — first run

Source: `scripts/agent-ux-r221-blind-queries.json` (SHA-256 `8574583a5c73380673f9db3ae9f5d12367da23ce4844c4c2c005eb5833d3be33`).

## First run (blind baseline)

Queries: 72 | top-1: 0.583 (42/72) | top-3: 0.681 | MRR: 0.635 | no-tool: 11/12 | misses: 30

| Bucket | Queries | Top-1 | Top-3 | MRR |
| --- | ---: | ---: | ---: | ---: |
| lang en | 12 | 0.583 | 0.750 | 0.688 |
| lang pl | 12 | 0.583 | 0.583 | 0.583 |
| lang de | 12 | 0.583 | 0.750 | 0.653 |
| lang es | 12 | 0.583 | 0.750 | 0.653 |
| lang fr | 12 | 0.583 | 0.583 | 0.625 |
| lang uk | 12 | 0.583 | 0.667 | 0.611 |
| kind single_action | 19 | 0.684 | 0.737 | 0.711 |
| kind chain_step | 11 | 0.364 | 0.364 | 0.386 |
| kind multi_sentence | 7 | 0.857 | 1.000 | 0.929 |
| kind context_command | 10 | 0.300 | 0.300 | 0.325 |
| kind how_question | 13 | 0.385 | 0.769 | 0.558 |
| kind out_of_scope_consumer | 6 | 1.000 | 1.000 | 1.000 |
| kind out_of_catalog | 6 | 0.833 | 0.833 | 0.833 |
| tag profile:developer | 12 | 0.750 | 0.833 | 0.792 |
| tag difficulty:easy | 16 | 0.938 | 0.938 | 0.938 |
| tag difficulty:medium | 44 | 0.523 | 0.659 | 0.589 |
| tag profile:team_lead | 12 | 0.917 | 1.000 | 0.958 |
| tag profile:ops_oncall | 12 | 0.250 | 0.333 | 0.319 |
| tag difficulty:hard | 12 | 0.333 | 0.417 | 0.403 |
| tag profile:security_reviewer | 12 | 0.333 | 0.333 | 0.333 |
| tag profile:data_analyst | 6 | 0.000 | 0.667 | 0.319 |
| tag profile:personal_assistant | 6 | 0.667 | 0.667 | 0.667 |
| tag profile:consumer | 12 | 0.917 | 0.917 | 0.917 |

Task scenarios: 6/10 passed (task success 0.600); steps 47/53.

| Task | Lang | Profile | Difficulty | Steps ok | Verify ok | Pass | Problems |
| --- | --- | --- | --- | ---: | ---: | --- | --- |
| r221-t1 | en | developer | medium | 5/5 | 1/1 | yes | — |
| r221-t2 | pl | developer | easy | 4/4 | 1/1 | yes | — |
| r221-t3 | en | team_lead | medium | 4/4 | 2/2 | yes | — |
| r221-t4 | de | ops_oncall | medium | 3/4 | 1/1 | no | env_check: missing field count |
| r221-t5 | en | security_reviewer | hard | 3/5 | 1/1 | no | rag_search: missing field count; rag_collections: missing field count |
| r221-t6 | es | data_analyst | medium | 3/4 | 1/1 | no | rag_search: missing field count |
| r221-t7 | fr | personal_assistant | easy | 2/3 | 0/1 | no | memory_list: missing text: Tokyo time checked; verify memory_list: missing text: Tokyo time checked |
| r221-t8 | en | team_lead | medium | 4/4 | 1/1 | yes | — |
| r221-t9 | uk | developer | medium | 4/4 | 1/1 | yes | — |
| r221-t10 | pl | developer | medium | 5/5 | 1/1 | yes | — |

## First-run search misses

| ID | Lang | Kind | Query | Expected | Rank | Predicted |
| --- | --- | --- | --- | --- | ---: | --- |
| r221-03 | en | multi_sentence | The sprint review is tomorrow. Show me all tasks that are still open. | task_list | 2 | orchestrator_list_task_plans, task_list, task_add |
| r221-05 | en | context_command | check node, git and docker versions on this machine | env_check | — | git_status, git_log, git_diff |
| r221-06 | en | chain_step | the deployment failed, so list the recent commits on the current branch before we roll back | git_log | 4 | pages_deployments, app_logs, deploy_status |
| r221-08 | en | chain_step | index the security docs folder so I can search it before the audit | rag_index_workspace | — | fs_grep, doc_to_markdown, audit_verify |
| r221-09 | en | single_action | ingest this incident summary text into the knowledge collection for later search | rag_ingest_text | 2 | rag_collections, rag_ingest_text, knowledge_vault_search |
| r221-12 | pl | context_command | sprawdź, co ostatnio zmieniłem w kodzie przed commitem | git_diff | — | deploy_status, agent_state_sync_status, knowledge_vault_commit |
| r221-15 | pl | single_action | wyszukaj w projekcie wszystkie miejsca, gdzie pojawia się token API | fs_grep | — | token_create, token_revoke, token_list |
| r221-17 | pl | chain_step | zaindeksuj katalog dokumentów bezpieczeństwa, żeby móc go przeszukać | rag_index_workspace | — | fs_grep, doc_to_markdown, rag_ingest_text |
| r221-19 | pl | chain_step | po dodaniu artykułu do bazy wiedzy znajdź go według hasła | rag_search | — | db_query, secret_set, secret_remove |
| r221-20 | pl | context_command | spotkanie z zespołem w Nowym Jorku; ktora godzina jest tam teraz? | time_convert | — | agent_create, agent_handoff_capsule_create, swarm_create |
| r221-22 | de | how_question | wie lese ich eine Datei aus dem Arbeitsbereich, ohne sie zu ändern? | fs_read | 2 | fs_list, fs_read, archive_read |
| r221-27 | de | single_action | durchsuche den Arbeitsbereich nach hartcodierten Paswörtern | fs_grep | — |  |
| r221-28 | de | chain_step | indexiere den Sicherheitsordner für die spätere Suche | rag_index_workspace | — |  |
| r221-29 | de | how_question | wie kann ich einen Text in die Wissensdatenbank aufnehmen, damit ich ihn später finde? | rag_ingest_text | 3 | doc_to_markdown, rag_delete_document, rag_ingest_text |
| r221-32 | es | chain_step | después de editar el archivo, leelo de nuevo para confirmar el texto | fs_read | — | doc_to_markdown, fs_edit, symbol_search |
| r221-35 | es | context_command | comprueba qué herramientas y versiones hay instaladas en este entorno | env_check | — |  |
| r221-36 | es | how_question | ¿cómo veo los últimos commits en la rama actual? | git_log | 3 | deploy_status, git_status, git_log |
| r221-37 | es | single_action | busca en el proyecto cadenas que parezcan contraseñas | fs_grep | — | secret_set, secret_remove, secret_list |
| r221-39 | es | how_question | ¿cómo añado un texto a la base de conocimiento para encontrarlo luego? | rag_ingest_text | 2 | rag_delete_document, rag_ingest_text, rag_collections |
| r221-45 | fr | how_question | comment vérifier que node, git et docker sont installés sur cette machine ? | env_check | — | git_status, git_diff, git_log |
| r221-46 | fr | context_command | après l'échec du déploiement, affiche l'historique des commits de la branche | git_log | 4 | deploy_status, pages_deployments, deploy_plan |
| r221-47 | fr | single_action | cherche dans le projet des chaînes qui ressemblent à des mots de passe | fs_grep | — | test_run, test_detect, test_failures |
| r221-49 | fr | how_question | comment ajouter un texte à la base de connaissances pour le retrouver plus tard ? | rag_ingest_text | 4 | rag_collections, rag_index_workspace, rag_delete_document |
| r221-50 | fr | context_command | l'équipe est à Londres; quelle heure est-il la bas maitenant? | time_convert | — | agent_bundle_list, agent_list, agent_playbook_list |
| r221-55 | uk | how_question | як перевірити, які інструменти та версії встановлені в цьому середовищі? | env_check | — | tool_describe, tool_dispatch, tool_search |
| r221-56 | uk | context_command | після збою розгортання покажи останні коміти в поточній гілці | git_log | — | deploy_status, pages_deployments, app_logs |
| r221-57 | uk | single_action | знайди в проєкті рядки, схожі на паролі | fs_grep | — | secret_set, secret_remove, secret_list |
| r221-58 | uk | chain_step | проіндексуй папку безпеки, щоб потім її шукати | rag_index_workspace | — |  |
| r221-59 | uk | how_question | як додати текст до бази знань, щоб знайти його пізніше? | rag_ingest_text | 3 | pages_deployments, rag_delete_document, rag_ingest_text |
| r221-66 | de | out_of_catalog | wie viele Liter Wasser passen in einen Swimmingpool? |  | — | graph_link, graph_neighbors, planning_notebook |

