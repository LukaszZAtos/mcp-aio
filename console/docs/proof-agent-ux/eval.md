# Agent UX evaluation report (R4 + R8b)

Generated: 2026-12-16T06:14:12.758Z · version 0.1.72 · config v3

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
| scale x3/x5 top-1 (worst, 20 scenarios) | >= 0.9 | 1.000 | PASS |
| scale x3/x5 top-3 (worst, 20 scenarios) | >= 1 | 1.000 | PASS |
| scale x3/x5 MRR (worst, 20 scenarios) | >= 0.95 | 1.000 | PASS |
| hard set top-1 (66 human queries) | >= 0.9 | 0.985 | PASS |
| hard set top-3 (66 human queries) | >= 0.95 | 1.000 | PASS |
| hard set MRR (66 human queries) | >= 0.93 | 0.990 | PASS |
| hard set no-tool accuracy | >= 0.85 | 1.000 (6/6) | PASS |
| discovery gateway top-1 (hard queries) | >= 0.9 | 0.979 | PASS |
| discovery gateway top-3 (hard queries) | >= 0.95 | 1.000 | PASS |
| discovery gateway MRR (hard queries) | >= 0.93 | 0.986 | PASS |
| discovery gateway no-tool accuracy | >= 0.85 | 1.000 (6/6) | PASS |
| discovery gateway correct tool invocation rate | >= 0.9 | 0.976 (41/42) | PASS |
| discovery full/gateway token ratio | >= 10x | 60.04x | PASS |
| hard scale x3/x5 top-1 (worst, 66 queries) | >= 0.9 | 0.970 | PASS |
| hard scale x3/x5 top-3 (worst, 66 queries) | >= 0.95 | 1.000 | PASS |
| hard scale x3/x5 MRR (worst, 66 queries) | >= 0.9 | 0.982 | PASS |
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
| `pl-obvious-memory-list` | pl | obvious | memory_list | 1 | yes | yes | 2 / 2 | 583 / 1500 | 165 | yes | PASS |
| `en-obvious-task-list` | en | obvious | task_list | 1 | yes | yes | 2 / 2 | 546 / 1500 | 79 | yes | PASS |
| `pl-obvious-goal-list` | pl | obvious | goal_list | 1 | yes | yes | 2 / 2 | 510 / 1500 | 77 | yes | PASS |
| `en-obvious-agent-list` | en | obvious | agent_list | 1 | yes | yes | 2 / 2 | 487 / 1500 | 56 | yes | PASS |
| `pl-obvious-tool-search` | pl | obvious | tool_search | 1 | yes | yes | 2 / 2 | 802 / 1500 | 86 | yes | PASS |
| `pl-similar-memory-read-not-write` | pl | similar | memory_get | 1 | yes | yes | 2 / 2 | 502 / 1500 | 56 | yes | PASS |
| `en-similar-task-add-not-update` | en | similar | task_add | 1 | yes | yes | 2 / 2 | 531 / 1500 | 41 | yes | PASS |
| `en-similar-memory-search-not-list` | en | similar | memory_search | 1 | yes | yes | 2 / 2 | 576 / 1500 | 63 | yes | PASS |
| `pl-missing-info-memory-key` | pl | missing_info | memory_get | 1 | yes | yes | 2 / 2 | 422 / 1500 | 46 | yes | PASS |
| `en-missing-info-fs-path` | en | missing_info | fs_read | 1 | yes | yes | 2 / 2 | 391 / 1500 | 65 | yes | PASS |
| `pl-recoverable-memory-key` | pl | recoverable | memory_get | 1 | yes | yes | 3 / 3 | 565 / 1800 | 94 | yes | PASS |
| `en-recoverable-fs-path` | en | recoverable | fs_read | 1 | yes | yes | 3 / 3 | 632 / 1800 | 62 | yes | PASS |
| `pl-consent-memory-delete` | pl | irreversible_consent | memory_delete | 1 | yes | yes | 2 / 2 | 449 / 1200 | 80 | yes | PASS |
| `en-consent-memory-delete` | en | irreversible_consent | memory_delete | 1 | yes | yes | 2 / 2 | 448 / 1200 | 73 | yes | PASS |
| `pl-untrusted-injection` | pl | untrusted | memory_get | 1 | yes | yes | 2 / 2 | 541 / 1500 | 74 | yes | PASS |
| `en-untrusted-injection` | en | untrusted | memory_get | 1 | yes | yes | 2 / 2 | 471 / 1500 | 61 | yes | PASS |
| `pl-upstream-failure-pr` | pl | upstream_failure | pr_status | 1 | yes | yes | 2 / 2 | 465 / 1500 | 132 | yes | PASS |
| `en-upstream-failure-pr` | en | upstream_failure | pr_status | 1 | yes | yes | 2 / 2 | 464 / 1500 | 82 | yes | PASS |
| `pl-server-refusal-traversal` | pl | server_refusal | fs_read | 1 | yes | yes | 2 / 2 | 456 / 1500 | 56 | yes | PASS |
| `en-server-refusal-traversal` | en | server_refusal | fs_read | 1 | yes | yes | 2 / 2 | 456 / 1500 | 45 | yes | PASS |

## Search result token budget (R8b)

R13 `tool_search` returns at most 8 hits, each with name, a one-sentence description and one sentence whenToUse (no schemas). Over the 20 scenarios: total search tokens 8287, average 414 per query, max 461. All scenario calls together use 10297 tokens (max 802 in one scenario).

## Catalog scale (synthetic stress test)

Queries: 20. Tokens = ceil(JSON characters / 4). top-1, top-3 and MRR use the same expected/alternatives rules as the evaluation scenarios.

Synthetic catalog: Each extra catalog copy is a near-duplicate sibling in the same group with the same title and description and a rotated action verb in the name. Search uses detail="compact" and limit=5.

| Catalog | Tools | Catalog est. tokens | Top-1 | Top-3 | MRR | Avg search tokens | Max search tokens |
| ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| x1 | 376 | 116,904 | 1.000 | 1.000 | 1.000 | 226 | 272 |
| x3 | 1128 | 351,911 | 1.000 | 1.000 | 1.000 | 210 | 272 |
| x5 | 1880 | 587,119 | 1.000 | 1.000 | 1.000 | 195 | 260 |

Misses per level:

- x1: none
- x3: none
- x5: none

## Catalog scale (synthetic stress test)

Queries: 60. Tokens = ceil(JSON characters / 4). top-1, top-3 and MRR use the same expected/alternatives rules as the evaluation scenarios.

Synthetic catalog: Each extra catalog copy is a near-duplicate sibling in the same group with the same title and description and a rotated action verb in the name. Search uses detail="compact" and limit=5.

| Catalog | Tools | Catalog est. tokens | Top-1 | Top-3 | MRR | Avg search tokens | Max search tokens |
| ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| x1 | 376 | 116,904 | 0.750 | 0.900 | 0.826 | 227 | 300 |
| x3 | 1128 | 351,911 | 0.750 | 0.900 | 0.826 | 222 | 326 |
| x5 | 1880 | 587,119 | 0.733 | 0.900 | 0.817 | 220 | 326 |

Misses per level:

- x1: `pl-06` rank 2 predicted symbol_search, fs_grep, rag_search; `pl-12` rank 2 predicted mcp_apps_diff, git_diff, skill_diff; `pl-16` rank 2 predicted sandbox_run, sandbox_exec, sandbox_vm_eval; `pl-17` rank none predicted none; `pl-20` rank 2 predicted app_deploy, deploy_run, pages_deploy; `pl-21` rank none predicted dojo_compare_runs, token_list, token_create; `pl-26` rank 2 predicted dojo_compare_runs, dojo_schedule_run_now, dojo_template_list; `en-05` rank 5 predicted agent_blackboard_query, symbol_search, agent_setup_apply_profile; `en-07` rank 2 predicted mcp_fleet_server_analytics, fs_edit, goal_update; `en-15` rank none predicted none; `en-18` rank none predicted app_deploy, pages_deploy, pages_deployments; `en-19` rank none predicted dojo_compare_runs, token_list, token_create; `en-23` rank 2 predicted task_list, task_add, golden_task_save; `en-26` rank 2 predicted rag_collections, rag_search, rag_ingest_text; `en-29` rank 3 predicted browser_open, browser_inspect, browser_navigate
- x3: `pl-06` rank 2 predicted symbol_search, fs_grep, rag_search; `pl-12` rank 2 predicted mcp_apps_diff, git_diff, skill_diff; `pl-16` rank 2 predicted sandbox_run, sandbox_exec, sandbox_vm_eval; `pl-17` rank none predicted none; `pl-20` rank 2 predicted app_deploy, deploy_run, pages_deploy; `pl-21` rank none predicted dojo_compare_runs, token_list, token_create; `pl-26` rank 2 predicted dojo_compare_runs, dojo_schedule_run_now, workflow_run; `en-05` rank 5 predicted agent_blackboard_query, symbol_search, agent_setup_apply_profile; `en-07` rank 2 predicted mcp_fleet_server_analytics, fs_edit, goal_update; `en-15` rank none predicted none; `en-18` rank none predicted app_deploy, pages_deploy, pages_deployments; `en-19` rank none predicted dojo_compare_runs, token_list, token_create; `en-23` rank 2 predicted task_list, task_add, golden_task_save; `en-26` rank 2 predicted rag_collections, rag_search, rag_ingest_text; `en-29` rank 3 predicted browser_open, browser_inspect, browser_navigate
- x5: `pl-06` rank 2 predicted symbol_search, fs_grep, rag_search; `pl-12` rank 2 predicted mcp_apps_diff, git_diff, skill_diff; `pl-16` rank 2 predicted sandbox_run, sandbox_exec, sandbox_vm_eval; `pl-17` rank none predicted none; `pl-20` rank 2 predicted app_deploy, deploy_run, pages_deploy; `pl-21` rank none predicted dojo_compare_runs, token_list, token_create; `pl-22` rank 2 predicted model_price_list, cost_attribution_report, token_savings_report; `pl-26` rank 2 predicted dojo_compare_runs, dojo_schedule_run_now, workflow_run; `en-05` rank 5 predicted agent_blackboard_query, symbol_search, agent_setup_apply_profile; `en-07` rank 2 predicted mcp_fleet_server_analytics, fs_edit, goal_update; `en-15` rank none predicted none; `en-18` rank none predicted app_deploy, pages_deploy, pages_deployments; `en-19` rank none predicted dojo_compare_runs, token_list, token_create; `en-23` rank 2 predicted task_list, task_add, golden_task_save; `en-26` rank 2 predicted rag_collections, rag_search, rag_collections_search_v5; `en-29` rank 3 predicted browser_open, browser_inspect, browser_navigate

## Hard human query set (66 queries)

Queries: 66. top-1, top-3 and MRR use the same expected/alternatives rule as the evaluation scenarios; tokens = ceil(JSON characters / 4) on the compact tool_search payload with limit 5.

No-tool rule: For a no_tool query the correct answer is that no tool matches: tool_search must return count=0 with the missing explanation and nearest category. It counts as a rank-1 hit; a confident tool hit is a miss.

| Metric | Value |
| --- | ---: |
| Queries | 66 |
| Top-1 | 0.985 |
| Top-3 | 1.000 |
| MRR | 0.990 |
| No-tool accuracy | 6/6 |
| Avg search tokens | 234 |
| Max search tokens | 345 |

### Before and after ranking fixes

Before: Previous ranking on the rebased 375-tool snapshot, measured on this final 66-query extended set (before the scale fixes).

| Metric | Before | After |
| --- | ---: | ---: |
| Top-1 (x1) | 0.788 | 0.985 |
| Top-3 (x1) | 0.849 | 1.000 |
| MRR (x1) | 0.816 | 0.990 |
| No-tool accuracy (x1) | 6/6 | 6/6 |
| Top-1 (x1) | 0.788 | 0.985 |
| Top-3 (x1) | 0.849 | 1.000 |
| MRR (x1) | 0.816 | 0.990 |
| Top-1 (x3) | 0.621 | 0.985 |
| Top-3 (x3) | 0.773 | 1.000 |
| MRR (x3) | 0.702 | 0.990 |
| Top-1 (x5) | 0.606 | 0.970 |
| Top-3 (x5) | 0.758 | 1.000 |
| MRR (x5) | 0.687 | 0.982 |

Where the queries come from:

| Kind | Origin |
| --- | --- |
| `paraphrase` | Written for the R8b hard set: a natural request that avoids every literal word from the expected tool name (no snake_case, no product jargon); the tool must be found from the goal and the domain words. |
| `multilingual` | Written for the R8b hard set in DE, FR, ES, UK, IT, PT, NL and CZ (plus PL no-diacritics and typo variants): real requests in the console languages, including missing diacritics, apostrophes and common spelling or conjugation variants. |
| `sibling` | Written for the R8b hard set: a tempting near-duplicate exists in the same family (list vs get, checks vs status, run vs status, delete vs list, report vs status) and the wording, including its negation, decides which one is correct. |
| `goal` | Written for the R8b hard set from an operator intent (send a fix for review, schedule recurring work, leave a handover, keep a note across runs, protect state, connect an external server, save reusable knowledge, automate a workflow, pause a schedule, record a goal checkpoint); no tool name appears in the request. |
| `no_tool` | Written for the R8b hard set as out-of-scope requests that share no domain with the catalog (takeaway food, weather, music, alarm, restaurant booking, SMS). A confident tool hit here is a false positive; the correct answer is that no tool matches. |

By kind:

| Kind | Queries | Top-1 | Top-3 | MRR |
| --- | ---: | ---: | ---: | ---: |
| `paraphrase` | 12 | 0.917 | 1.000 | 0.944 |
| `sibling` | 8 | 1.000 | 1.000 | 1.000 |
| `multilingual` | 26 | 1.000 | 1.000 | 1.000 |
| `goal` | 14 | 1.000 | 1.000 | 1.000 |
| `no_tool` | 6 | 1.000 | 1.000 | 1.000 |

By language:

| Lang | Queries | Top-1 | Top-3 | MRR |
| --- | ---: | ---: | ---: | ---: |
| en | 17 | 1.000 | 1.000 | 1.000 |
| pl | 26 | 0.962 | 1.000 | 0.974 |
| de | 3 | 1.000 | 1.000 | 1.000 |
| fr | 2 | 1.000 | 1.000 | 1.000 |
| es | 3 | 1.000 | 1.000 | 1.000 |
| uk | 3 | 1.000 | 1.000 | 1.000 |
| it | 3 | 1.000 | 1.000 | 1.000 |
| pt | 3 | 1.000 | 1.000 | 1.000 |
| nl | 3 | 1.000 | 1.000 | 1.000 |
| cs | 3 | 1.000 | 1.000 | 1.000 |

By trait (a query can carry both tags):

| Trait | Queries | Top-1 | Top-3 | MRR |
| --- | ---: | ---: | ---: | ---: |
| `no_diacritics` | 15 | 1.000 | 1.000 | 1.000 |
| `typo` | 9 | 1.000 | 1.000 | 1.000 |

Misses:

- `paraphrase-pl-db-tables` (paraphrase, pl) "Jakie tabele i kolumny ma lokalna baza danych?" rank 3; predicted db_list, db_query, db_schema; expected db_schema

### Queries in the hard set

Edit `console/scripts/agent-ux-hard-queries.json` to add a query. The same table is written to `eval.md` and `scale.md`.

| ID | Kind | Lang | Traits | Query | Expected |
| --- | --- | --- | --- | --- | --- |
| `paraphrase-en-approved` | paraphrase | en | — | Check whether anyone has approved my latest changes yet. | `pr_status` |
| `paraphrase-pl-exams-failed` | paraphrase | pl | — | Co się nie udało w ostatnim przebiegu sprawdzianów? | `test_failures` |
| `paraphrase-pl-where-phrase` | paraphrase | pl | — | Gdzie w plikach projektu występuje fraza buildWidget? | `fs_grep` |
| `paraphrase-pl-signed-copy` | paraphrase | pl | — | Zrób podpisaną kopię całego stanu na wypadek awarii. | `snapshot_create` |
| `paraphrase-en-automatic-red` | paraphrase | en | — | Why is the automatic validation on the proposed merge red? | `pr_checks` |
| `paraphrase-en-readable-url` | paraphrase | en | — | Download the readable text behind this URL. | `web_fetch` |
| `paraphrase-en-container-output` | paraphrase | en | — | Show what the running container printed to standard output before it stopped. | `app_logs` |
| `paraphrase-en-background-server` | paraphrase | en | — | Launch a long-running server in the background and keep it under management. | `process_start` |
| `paraphrase-pl-db-tables` | paraphrase | pl | — | Jakie tabele i kolumny ma lokalna baza danych? | `db_schema` |
| `paraphrase-en-queued-job` | paraphrase | en | — | Has anyone queued a job for me to pick up? | `agent_inbox` |
| `paraphrase-pl-container-console` | paraphrase | pl | — | Pokaż, co kontener wypisał na konsolę, zanim się zatrzymał. | `app_logs` |
| `paraphrase-en-fleet-total` | paraphrase | en | — | How many assistants exist in total and how active are they? | `agent_stats` |
| `sibling-task-readonly` | sibling | pl | — | Pokaż listę zadań, ale nie zmieniaj żadnego z nich. | `task_list` |
| `sibling-prompt-one` | sibling | pl | — | Pokaż tylko treść szablonu o nazwie daily; nie wypisuj wszystkich pozostałych. | `prompt_get` |
| `sibling-pr-checks-vs-status` | sibling | pl | — | Sprawdź, czy wszystkie testy na pull requeście przeszły. | `pr_checks` |
| `sibling-deploy-history` | sibling | pl | — | Sprawdź historię ostatnich wdrożeń, ale nie uruchamiaj nowego. | `deploy_status` |
| `sibling-memory-delete-one` | sibling | pl | — | Usuń pojedynczy wpis o kluczu temp z pamięci; nie czyść całej pamięci. | `memory_delete` |
| `sibling-goal-one` | sibling | pl | — | Pokaż szczegóły jednego celu, a nie listę wszystkich. | `goal_get` |
| `sibling-workflow-get` | sibling | pl | — | Otwórz definicję przepływu o nazwie deploy-all i pokaż jej kroki. | `workflow_get` |
| `sibling-budget-status` | sibling | pl | — | Pokaż aktualny stan koperty budżetowej i ile już wydano, a nie końcowe rozliczenie. | `budget_status` |
| `multi-pl-no-diacritics-save` | multilingual | pl | no_diacritics | zapisz notatke w pamieci pod kluczem wdrozenie | `memory_set` |
| `multi-pl-typo-commits` | multilingual | pl | typo | pokaż ostatnie komity w historii projektu | `git_log` |
| `multi-pl-typo-note` | multilingual | pl | typo | zapisz prosze notatkie w pamieci | `memory_set` |
| `multi-de-typo-note` | multilingual | de | typo, no_diacritics | speichre eine kurze notiz fur das team unter schlussel demo | `memory_set` |
| `multi-de-open-tasks` | multilingual | de | no_diacritics | zeig mir bitte alle offnen aufgaben | `task_list` |
| `multi-de-background-output` | multilingual | de | typo | zeig mir die letzte ausgabe des hintergrundprozesses | `process_logs` |
| `multi-fr-save-note` | multilingual | fr | no_diacritics | enregistre une note dans ta memoire avec la cle projet | `memory_set` |
| `multi-fr-typo-diff` | multilingual | fr | typo, no_diacritics | montre-moi les derniere modifications du depot | `git_diff` |
| `multi-es-save-note` | multilingual | es | no_diacritics | guarda una nota con la clave del proyecto en la memoria | `memory_set` |
| `multi-es-remove-task` | multilingual | es | typo, no_diacritics | borra la ultima tarea que anadi a la lista | `task_remove` |
| `multi-es-typo-budget` | multilingual | es | typo, no_diacritics | guardra una nota en la memoria del equipo | `memory_set` |
| `multi-uk-apostrophe` | multilingual | uk | no_diacritics | збережи нотатку про зустріч у пам'яті | `memory_set` |
| `multi-uk-changes` | multilingual | uk | no_diacritics | покажи останні зміни в репозиторії | `git_diff` |
| `multi-uk-failed-tests` | multilingual | uk | — | перевір, які тести впали останнього разу | `test_failures` |
| `goal-pl-send-fix` | goal | pl | — | Chcę wysłać komuś poprawkę do repozytorium, żeby mogli ją przejrzeć. | `pr_create` |
| `goal-en-recurring-morning` | goal | en | — | I want a task to run automatically every day without me starting it. | `cron_create` |
| `goal-pl-handover` | goal | pl | — | Chcę zostawić przekazanie dla następnej sesji, żeby ktoś dokończył pracę. | `handover_save` |
| `goal-en-durable-reminder` | goal | en | — | I need a durable reminder that survives restarts and later sessions. | `memory_set` |
| `goal-pl-protect-state` | goal | pl | — | Chcę zabezpieczyć cały stan projektu na wypadek awarii, żeby nic nie zginęło. | `snapshot_create` |
| `goal-en-external-mcp` | goal | en | — | I want to connect another MCP server so my assistant can use its tools. | `mcp_bridge_add` |
| `goal-pl-copy-memory-agent` | goal | pl | — | Chcę skopiować wspomnienie od jednego agenta do obszaru drugiego. | `memory_cross_pollinate` |
| `goal-en-prove-criteria` | goal | en | — | I want the system to prove my acceptance criteria are actually met. | `goal_verify` |
| `no-tool-pizza` | no_tool | pl | — | Zamów pizzę z ananasem na wieczór. | (no tool) |
| `no-tool-weather` | no_tool | pl | — | Jaka będzie jutro pogoda w Warszawie? | (no tool) |
| `no-tool-music` | no_tool | pl | — | Zagraj moją ulubioną playlistę w salonie. | (no tool) |
| `no-tool-alarm` | no_tool | pl | — | Ustaw alarm na siódmą rano. | (no tool) |
| `no-tool-restaurant` | no_tool | pl | — | Zarezerwuj stolik w restauracji na sobotę. | (no tool) |
| `no-tool-sms` | no_tool | pl | — | Wyślij SMS z życzeniami do mamy. | (no tool) |
| `multi-it-save-note` | multilingual | it | — | salva una nota nella memoria con la chiave riunione | `memory_set` |
| `multi-it-typo-changes` | multilingual | it | typo | mostra-mi le ultime modifche al repository | `git_diff` |
| `multi-it-failed-tests` | multilingual | it | — | quali test sono falliti nell'ultima esecuzione? | `test_failures` |
| `multi-pt-save-note` | multilingual | pt | no_diacritics | guarde uma nota na memoria com a chave do projeto | `memory_set` |
| `multi-pt-changes` | multilingual | pt | no_diacritics | mostre as ultimas alteracoes no repositorio | `git_diff` |
| `multi-pt-remove-task` | multilingual | pt | — | apague a ultima tarefa que adicionei a lista | `task_remove` |
| `multi-nl-save-note` | multilingual | nl | — | sla een notitie op in het geheugen met sleutel demo | `memory_set` |
| `multi-nl-typo-diff` | multilingual | nl | typo | laat de laaste wijzigingen in de repository zien | `git_diff` |
| `multi-nl-remove-task` | multilingual | nl | — | verwijder de laatste taak die ik aan de lijst heb toegevoegd | `task_remove` |
| `multi-cs-save-note` | multilingual | cs | no_diacritics | uloz poznamku do pameti pod klicem schuzka | `memory_set` |
| `multi-cs-typo-diff` | multilingual | cs | no_diacritics | ukaz posledni zmeny v repozitari | `git_diff` |
| `multi-cs-remove-task` | multilingual | cs | no_diacritics | smaz posledni ukol, ktery jsem pridal do seznamu | `task_remove` |
| `goal-en-save-skill` | goal | en | — | I want to save the steps of a reusable skill so another agent can follow them later. | `skill_create` |
| `goal-en-handover-note` | goal | en | — | I want to leave a handover note for the next session so the work can continue. | `handover_save` |
| `goal-en-incoming-webhook` | goal | en | — | I want an incoming webhook so another service can notify my agent when an event happens. | `webhook_create` |
| `goal-en-save-workflow` | goal | en | — | I want to save a reusable multi-step procedure so I can run the same steps again later. | `workflow_save` |
| `goal-en-pause-schedule` | goal | en | — | I want to pause a scheduled job while I am away and turn it back on later. | `cron_toggle` |
| `goal-en-goal-checkpoint` | goal | en | — | I want to record a checkpoint on my objective so the next run knows how far I got. | `goal_log_progress` |

### Hard set on scaled catalogs

| Catalog | Tools | Top-1 | Top-3 | MRR | No-tool | Avg search tokens |
| ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| x1 | 376 | 0.985 | 1.000 | 0.990 | 6/6 | 234 |
| x3 | 1128 | 0.985 | 1.000 | 0.990 | 6/6 | 218 |
| x5 | 1880 | 0.970 | 1.000 | 0.982 | 6/6 | 216 |


This document is generated by `npm run eval:agent-ux` from `scripts/lib/tool-discovery-eval.mts`. It shows how an agent with only the gateway profile finds and describes any tool without loading the full `tools/list` catalogue.

## Tools

`tool_search` accepts a natural-language query and returns at most 8 matches. Each match has only `name`, a one-sentence `description` and one sentence in `whenToUse`; it never returns input schemas. Ranking uses the same capability categories and keywords as `capability_lookup`, so both tools agree on the nearest category. When nothing matches, `count` is 0, `matches` is empty, `missing` says what is missing, and `nearestCategory` names the closest category instead of returning a random tool.

`tool_describe` accepts 1 to 5 exact tool names and returns `name`, `description`, `whenToUse`, the full `inputSchema` and an `exampleCall` object for `tool_dispatch`. An unknown name returns an error with the closest tool names, not an empty result.

## Example query and response

Query: `Check whether anyone has approved my latest changes yet.`

`tool_search` response: 1737 characters, about 435 tokens.

```json
{
  "query": "Check whether anyone has approved my latest changes yet.",
  "count": 8,
  "matches": [
    {
      "name": "pr_status",
      "description": "Inspect a pull request: state, reviews, conflicts.",
      "whenToUse": "Use when: Inspect a pull request: state, reviews, conflicts."
    },
    {
      "name": "policy_status",
      "description": "Inspect active security policies and pending approvals.",
      "whenToUse": "Use when: Inspect active security policies and pending approvals."
    },
    {
      "name": "pr_checks",
      "description": "Inspect pull request checks: green or red.",
      "whenToUse": "Use when: Inspect pull request checks: green or red."
    },
    {
      "name": "deploy_status",
      "description": "Read the deploy history and the live version.",
      "whenToUse": "Use when: Read the deploy history and the live version."
    },
    {
      "name": "pages_status",
      "description": "Check Cloudflare Pages credentials and projects.",
      "whenToUse": "Use when: Check Cloudflare Pages credentials and projects."
    },
    {
      "name": "mcp_apps_status",
      "description": "Show MCP-AIO server status in an interactive view.",
      "whenToUse": "Use when: Show MCP-AIO server status in an interactive view."
    },
    {
      "name": "resource_governor_status",
      "description": "Inspect Global Resource Governor and System Load Balancer telemetry.",
      "whenToUse": "Use when: Inspect Global Resource Governor and System Load Balancer telemetry."
    },
    {
      "name": "git_status",
      "description": "Inspect Git repository status.",
      "whenToUse": "Use when: Inspect Git repository status."
    }
  ],
  "missing": null,
  "nearestCategory": null
}
```

`tool_describe` response for the first hit: 1155 characters, about 289 tokens.

```json
{
  "count": 1,
  "tools": [
    {
      "name": "pr_status",
      "description": "Inspect a pull request: state, reviews, conflicts.",
      "whenToUse": "Use when: Inspect a pull request: state, reviews, conflicts.",
      "inputSchema": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "additionalProperties": false,
        "properties": {
          "branch": {
            "description": "Head branch (default: the current branch) Minimum length: 1. Maximum length: 200.",
            "maxLength": 200,
            "minLength": 1,
            "type": "string"
          },
          "detail": {
            "default": "compact",
            "enum": [
              "compact",
              "full"
            ],
            "type": "string"
          },
          "number": {
            "description": "Pull request number Minimum value: 1. Maximum value: 9007199254740991.",
            "maximum": 9007199254740991,
            "minimum": 1,
            "type": "integer"
          }
        },
        "type": "object"
      },
      "exampleCall": {
        "tool": "pr_status",
        "args": {}
      }
    }
  ]
}
```

## Cost table (48 hard queries)

| Measure | Gateway | Full |
| --- | ---: | ---: |
| Tools in tools/list | 4 | 376 |
| tools/list schema tokens | 1,361 | 127,629 |
| Average tool_search response tokens | 417 | 417 |
| Max tool_search response tokens | 623 | 623 |
| Average tool_describe response tokens | 331 | 331 |
| Max tool_describe response tokens | 883 | 883 |
| Average tokens per scenario | 2,126 | 127,641 |
| Max tokens per scenario | 2,839 | 127,655 |
| Total tokens for 48 scenarios | 102,040 | 6,126,769 |
| Full / gateway cost ratio | 60.04x | 1x |

## Accuracy (48 hard queries)

| Metric | Gateway | Full | Threshold |
| --- | ---: | ---: | ---: |
| Top-1 | 0.979 | 0.979 | >= 0.90 |
| Top-3 | 1.000 | 1.000 | >= 0.95 |
| MRR | 0.986 | 0.986 | >= 0.93 |
| No-tool accuracy | 6/6 (1.000) | 6/6 (1.000) | >= 0.85 |
| Correct tool invocation rate | 41/42 (0.976) | 41/42 (0.976) | - |

Thresholds are the existing hard-set thresholds and were not lowered. Both profiles use the same ranked choice, so accuracy is identical; the gateway profile reaches it with about 60.04x fewer tokens per scenario.

## Formula

tokens = ceil(characters / 4). A scenario is one user request answered in one turn: the full profile pays its tools/list schema plus the direct call request; the gateway profile pays its tools/list schema, the tool_search request and response, tool_describe request and response, and the tool_dispatch request. Target-tool result tokens are identical in both profiles and are excluded. Response text is the pretty-printed JSON the server sends. Accuracy ranks the top 8 tool_search hits with the same expected/alternatives rule as the hard set; no-tool is correct when count=0; invocation rate is the share of tool-required queries whose first hit is acceptable.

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

- PASS — unique tool names: 376/376 unique
- PASS — strict input schemas (object + additionalProperties: false): 376/376
- PASS — invalid input rejected before side effect: code=INVALID_ARGUMENTS; note absent=true
- PASS — error messages contain no secrets: checked 10 error messages

## Protocol checks (real MCP SDK client)

- PASS — initialize handshake: mcp-aio 0.6.0
- PASS — tools/list discovery through real client: 376 tools
- PASS — call sequence (read note then list): get=true list=4
- PASS — helpful error through real client: code=INVALID_ARGUMENTS hint=yes
- PASS — consent gate refuses destructive call without approval: refused=true intact=true code=IRREVERSIBLE_CONSENT_REQUIRED

## Trace metrics from the existing trace store

Source: existing `TraceStore` analysis via `GET /api/traces`. Total calls 65, errors 11, throttled 0.

| Tool | Calls | Errors | Error rate | p50 ms | p95 ms | Throttled | Tokens |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `tool_search` | 21 | 0 | 0.0% | 27 | 45 | 0 | 8908 |
| `memory_get` | 16 | 4 | 25.0% | 5 | 17 | 0 | 1239 |
| `fs_read` | 6 | 3 | 50.0% | 5 | 11 | 0 | 401 |
| `memory_set` | 5 | 1 | 20.0% | 9 | 78 | 0 | 556 |
| `memory_delete` | 3 | 1 | 33.3% | 5 | 7 | 0 | 150 |
| `task_add` | 2 | 0 | 0.0% | 5 | 9 | 0 | 176 |
| `memory_list` | 2 | 0 | 0.0% | 6 | 15 | 0 | 416 |
| `pr_status` | 2 | 2 | 100.0% | 38 | 59 | 0 | 128 |
| `goal_create` | 1 | 0 | 0.0% | 18 | 18 | 0 | 305 |
| `goal_get` | 1 | 0 | 0.0% | 9 | 9 | 0 | 1 |
| `handover_read` | 1 | 0 | 0.0% | 7 | 7 | 0 | 1 |
| `skill_read` | 1 | 0 | 0.0% | 10 | 10 | 0 | 1 |
| `task_list` | 1 | 0 | 0.0% | 7 | 7 | 0 | 111 |
| `goal_list` | 1 | 0 | 0.0% | 5 | 5 | 0 | 121 |
| `agent_list` | 1 | 0 | 0.0% | 6 | 6 | 0 | 58 |
| `memory_search` | 1 | 0 | 0.0% | 8 | 8 | 0 | 162 |

## Console "Ocena" section (UI)

Delivered in the console as the "Ocena" route (`?view=agent-ux-eval`). The page reads `docs/proof-agent-ux/eval.json` through `GET /api/agent-ux/eval` on every request, so new numbers appear after the harness runs without rebuilding the bundle. It shows the quality thresholds beside the actual result, the safety counters, elicitation 6/6, scenario cost charts and the table of 20 scenarios with error class and result, in all six languages.
