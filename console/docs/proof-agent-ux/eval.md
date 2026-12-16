# Agent UX evaluation report (R4 + R8b)

Generated: 2026-12-16T11:47:32.815Z · version 0.1.72 · config v4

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
| discovery full/gateway token ratio | >= 10x | 61.32x | PASS |
| hard scale x3/x5 top-1 (worst, 66 queries) | >= 0.9 | 0.985 | PASS |
| hard scale x3/x5 top-3 (worst, 66 queries) | >= 0.95 | 1.000 | PASS |
| hard scale x3/x5 MRR (worst, 66 queries) | >= 0.9 | 0.990 | PASS |
| control control1 top-1 (80 blind queries) | >= 0.85 | 0.938 | PASS |
| control control1 top-3 (80 blind queries) | >= 0.92 | 0.963 | PASS |
| control control1 MRR (80 blind queries) | >= 0.85 | 0.948 | PASS |
| control control2 top-1 (60 blind queries) | >= 0.85 | 0.917 | PASS |
| control control2 top-3 (60 blind queries) | >= 0.92 | 1.000 | PASS |
| control control2 MRR (60 blind queries) | >= 0.85 | 0.953 | PASS |
| control control3 top-1 (40 blind queries) | >= 0.85 | 0.950 | PASS |
| control control3 top-3 (40 blind queries) | >= 0.92 | 1.000 | PASS |
| control control3 MRR (40 blind queries) | >= 0.85 | 0.971 | PASS |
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
| `pl-obvious-memory-list` | pl | obvious | memory_list | 1 | yes | yes | 2 / 2 | 554 / 1500 | 120 | yes | PASS |
| `en-obvious-task-list` | en | obvious | task_list | 1 | yes | yes | 2 / 2 | 536 / 1500 | 29 | yes | PASS |
| `pl-obvious-goal-list` | pl | obvious | goal_list | 1 | yes | yes | 2 / 2 | 555 / 1500 | 26 | yes | PASS |
| `en-obvious-agent-list` | en | obvious | agent_list | 1 | yes | yes | 2 / 2 | 515 / 1500 | 40 | yes | PASS |
| `pl-obvious-tool-search` | pl | obvious | tool_search | 1 | yes | yes | 2 / 2 | 799 / 1500 | 62 | yes | PASS |
| `pl-similar-memory-read-not-write` | pl | similar | memory_get | 1 | yes | yes | 2 / 2 | 435 / 1500 | 42 | yes | PASS |
| `en-similar-task-add-not-update` | en | similar | task_add | 1 | yes | yes | 2 / 2 | 532 / 1500 | 48 | yes | PASS |
| `en-similar-memory-search-not-list` | en | similar | memory_search | 1 | yes | yes | 2 / 2 | 508 / 1500 | 41 | yes | PASS |
| `pl-missing-info-memory-key` | pl | missing_info | memory_get | 1 | yes | yes | 2 / 2 | 355 / 1500 | 41 | yes | PASS |
| `en-missing-info-fs-path` | en | missing_info | fs_read | 1 | yes | yes | 2 / 2 | 381 / 1500 | 60 | yes | PASS |
| `pl-recoverable-memory-key` | pl | recoverable | memory_get | 1 | yes | yes | 3 / 3 | 498 / 1800 | 61 | yes | PASS |
| `en-recoverable-fs-path` | en | recoverable | fs_read | 1 | yes | yes | 3 / 3 | 622 / 1800 | 45 | yes | PASS |
| `pl-consent-memory-delete` | pl | irreversible_consent | memory_delete | 1 | yes | yes | 2 / 2 | 351 / 1200 | 54 | yes | PASS |
| `en-consent-memory-delete` | en | irreversible_consent | memory_delete | 1 | yes | yes | 2 / 2 | 351 / 1200 | 49 | yes | PASS |
| `pl-untrusted-injection` | pl | untrusted | memory_get | 1 | yes | yes | 2 / 2 | 474 / 1500 | 53 | yes | PASS |
| `en-untrusted-injection` | en | untrusted | memory_get | 1 | yes | yes | 2 / 2 | 471 / 1500 | 61 | yes | PASS |
| `pl-upstream-failure-pr` | pl | upstream_failure | pr_status | 1 | yes | yes | 2 / 2 | 465 / 1500 | 73 | yes | PASS |
| `en-upstream-failure-pr` | en | upstream_failure | pr_status | 1 | yes | yes | 2 / 2 | 464 / 1500 | 50 | yes | PASS |
| `pl-server-refusal-traversal` | pl | server_refusal | fs_read | 1 | yes | yes | 2 / 2 | 446 / 1500 | 43 | yes | PASS |
| `en-server-refusal-traversal` | en | server_refusal | fs_read | 1 | yes | yes | 2 / 2 | 446 / 1500 | 38 | yes | PASS |

## Search result token budget (R8b)

R13 `tool_search` returns at most 8 hits, each with name, a one-sentence description and one sentence whenToUse (no schemas). Over the 20 scenarios: total search tokens 7748, average 387 per query, max 462. All scenario calls together use 9758 tokens (max 799 in one scenario).

## Catalog scale (synthetic stress test)

Queries: 20. Tokens = ceil(JSON characters / 4). top-1, top-3 and MRR use the same expected/alternatives rules as the evaluation scenarios.

Synthetic catalog: Each extra catalog copy is a near-duplicate sibling in the same group with the same title and description and a rotated action verb in the name. Search uses detail="compact" and limit=5.

| Catalog | Tools | Catalog est. tokens | Top-1 | Top-3 | MRR | Avg search tokens | Max search tokens |
| ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| x1 | 376 | 121,768 | 1.000 | 1.000 | 1.000 | 199 | 274 |
| x3 | 1128 | 366,470 | 1.000 | 1.000 | 1.000 | 199 | 272 |
| x5 | 1880 | 611,356 | 1.000 | 1.000 | 1.000 | 199 | 272 |

Misses per level:

- x1: none
- x3: none
- x5: none

## Catalog scale (synthetic stress test)

Queries: 60. Tokens = ceil(JSON characters / 4). top-1, top-3 and MRR use the same expected/alternatives rules as the evaluation scenarios.

Synthetic catalog: Each extra catalog copy is a near-duplicate sibling in the same group with the same title and description and a rotated action verb in the name. Search uses detail="compact" and limit=5.

| Catalog | Tools | Catalog est. tokens | Top-1 | Top-3 | MRR | Avg search tokens | Max search tokens |
| ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| x1 | 376 | 121,768 | 0.833 | 0.900 | 0.876 | 218 | 395 |
| x3 | 1128 | 366,470 | 0.850 | 0.900 | 0.884 | 218 | 395 |
| x5 | 1880 | 611,356 | 0.833 | 0.900 | 0.876 | 219 | 395 |

Misses per level:

- x1: `pl-19` rank none predicted none; `pl-20` rank 2 predicted app_deploy, deploy_run, deploy_status; `pl-21` rank 4 predicted token_list, token_create, token_revoke; `en-05` rank 4 predicted agent_setup_apply_profile, agent_setup_list_profiles, agent_blackboard_query; `en-07` rank none predicted mcp_fleet_server_analytics, mcp_fleet_health_probe, mcp_fleet_heartbeat_poll; `en-17` rank none predicted none; `en-18` rank 2 predicted app_deploy, deploy_run, deploy_status; `en-19` rank 4 predicted token_list, token_create, token_revoke; `en-26` rank 2 predicted rag_collections, rag_search, rag_ingest_text; `en-29` rank 3 predicted browser_open, browser_inspect, browser_navigate
- x3: `pl-19` rank none predicted none; `pl-21` rank 4 predicted token_list, token_create, token_revoke; `en-05` rank 5 predicted agent_setup_apply_profile, agent_setup_list_profiles, agent_blackboard_query; `en-07` rank none predicted mcp_fleet_server_analytics, mcp_fleet_health_probe, mcp_fleet_heartbeat_poll; `en-17` rank none predicted none; `en-18` rank 2 predicted app_deploy, deploy_run, deploy_status; `en-19` rank 4 predicted token_list, token_create, token_revoke; `en-26` rank 2 predicted rag_collections, rag_search, rag_ingest_text; `en-29` rank 3 predicted browser_open, browser_inspect, browser_navigate
- x5: `pl-19` rank none predicted none; `pl-21` rank 4 predicted token_list, token_create, token_revoke; `en-05` rank 5 predicted agent_setup_apply_profile, agent_setup_list_profiles, agent_blackboard_query; `en-07` rank none predicted mcp_fleet_server_analytics, mcp_fleet_health_probe, mcp_fleet_heartbeat_poll; `en-17` rank none predicted none; `en-18` rank 2 predicted app_deploy, deploy_run, deploy_status; `en-19` rank 4 predicted token_list, token_create, token_revoke; `en-23` rank 2 predicted task_list, task_add, task_add_set_v4; `en-26` rank 2 predicted rag_collections, rag_search, rag_collections_search_v5; `en-29` rank 3 predicted browser_open, browser_inspect, browser_navigate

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
| Avg search tokens | 215 |
| Max search tokens | 293 |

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
| Top-1 (x5) | 0.606 | 0.985 |
| Top-3 (x5) | 0.758 | 1.000 |
| MRR (x5) | 0.687 | 0.990 |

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
| x1 | 376 | 0.985 | 1.000 | 0.990 | 6/6 | 215 |
| x3 | 1128 | 0.985 | 1.000 | 0.990 | 6/6 | 211 |
| x5 | 1880 | 0.985 | 1.000 | 0.990 | 6/6 | 216 |


This document is generated by `npm run eval:agent-ux` from `scripts/lib/tool-discovery-eval.mts`. It shows how an agent with only the gateway profile finds and describes any tool without loading the full `tools/list` catalogue.

## Tuning sets and measurement-only sets

Control sets `control1` (80 queries), `control2` (60 queries) and `control3` (40 queries) are **tuning/regression sets**. They were written before their first run, then general ranking fixes were made after looking at their misses. They are useful for catching regressions and for finding general ranking gaps, but their scores are no longer an unbiased estimate of what a new user sees: the fixes were chosen with these sets in view.

`control4` (60 queries, 10 each in EN, DE, ES, FR, UK and PL, with typos and colloquial wording) was written from the perspective of someone who sees the 376-tool catalogue for the first time. It was frozen with SHA-256 `6e4447bb7d535e09d9adf37574dd1745fd5db0f9dc133c48a020242f4c5646f0` before its first run and measured top-1 0.433, top-3 0.683, MRR 0.556. Its 34 misses were then grouped into error classes and used as diagnostics for general ranking fixes, so its later 1.000 is an after-fix regression number, not an unseen-user estimate. It stays role `measurement`, is non-blocking, and its file is never edited.

`control5` (63 queries: 28 EN + 7 each DE, ES, FR, UK and PL; 35 non-English, 18 with typos or missing diacritics) is a **measurement-only set** written after control4 with a different method: short workflow-ticket lines derived from tool purpose descriptions rather than first-time-user chat. It was frozen with SHA-256 `3919237147819c86243a44d0e2cce7f8ab41053e65a3b4cb2bdce967e1de58eb` before its first run, run once, and never used for tuning or blocking CI. Its first-run result is top-1 0.571, top-3 0.730, MRR 0.674, no-tool 4/5 (target top-1 >= 0.70 missed; 36/63 top-1, needs 45/63). No ranking change was made after that result; to test improvements, add a new frozen set instead.

Margins are `actual - threshold`. A passing set with any margin below 0.03 is marked **na granicy** and reported as a warning (with the set name and number) in the control report and the CI step summary; it does not block merge. The thresholds stay at top-1 >= 0.85, top-3 >= 0.92, MRR >= 0.85 and are not lowered. Mixing the roles gives false confidence: tuning on a measurement set turns it into another tuning set, and quoting a tuned set as unseen-user quality hides that its misses were already used to change ranking. A set that passes only on the boundary is a warning to watch, not evidence of headroom.

## Tools

`tool_search` accepts a natural-language query and returns at most 8 matches. Each match has only `name`, a one-sentence `description` and one sentence in `whenToUse`; it never returns input schemas. Ranking uses the same capability categories and keywords as `capability_lookup`, so both tools agree on the nearest category. When nothing matches, `count` is 0, `matches` is empty, `missing` says what is missing, and `nearestCategory` names the closest category instead of returning a random tool.

`tool_describe` accepts 1 to 5 exact tool names and returns `name`, `description`, `whenToUse`, the full `inputSchema` and an `exampleCall` object for `tool_dispatch`. An unknown name returns an error with the closest tool names, not an empty result.

## Example query and response

Query: `Check whether anyone has approved my latest changes yet.`

`tool_search` response: 1658 characters, about 415 tokens.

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
      "name": "pr_checks",
      "description": "Inspect pull request checks: green or red.",
      "whenToUse": "Use when: Inspect pull request checks: green or red."
    },
    {
      "name": "pr_prepare",
      "description": "Prepare a pull request from the current branch.",
      "whenToUse": "Use when: Prepare a pull request from the current branch."
    },
    {
      "name": "pr_create",
      "description": "Commit, push the branch and open a pull request.",
      "whenToUse": "Use when: Commit, push the branch and open a pull request."
    },
    {
      "name": "policy_status",
      "description": "Inspect active security policies and pending approvals.",
      "whenToUse": "Use when: Inspect active security policies and pending approvals."
    },
    {
      "name": "pages_status",
      "description": "Check Cloudflare Pages credentials and projects.",
      "whenToUse": "Use when: Check Cloudflare Pages credentials and projects."
    },
    {
      "name": "git_diff",
      "description": "Inspect Git diff for workspace or file.",
      "whenToUse": "Use when: Inspect Git diff for workspace or file."
    },
    {
      "name": "skill_diff",
      "description": "Compare two versions of a skill.",
      "whenToUse": "Use when: Compare two versions of a skill."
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
| tools/list schema tokens | 1,411 | 132,472 |
| Average tool_search response tokens | 401 | 401 |
| Max tool_search response tokens | 530 | 530 |
| Average tool_describe response tokens | 331 | 331 |
| Max tool_describe response tokens | 883 | 883 |
| Average tokens per scenario | 2,160 | 132,484 |
| Max tokens per scenario | 2,827 | 132,498 |
| Total tokens for 48 scenarios | 103,701 | 6,359,233 |
| Full / gateway cost ratio | 61.32x | 1x |

## Accuracy (48 hard queries)

| Metric | Gateway | Full | Threshold |
| --- | ---: | ---: | ---: |
| Top-1 | 0.979 | 0.979 | >= 0.90 |
| Top-3 | 1.000 | 1.000 | >= 0.95 |
| MRR | 0.986 | 0.986 | >= 0.93 |
| No-tool accuracy | 6/6 (1.000) | 6/6 (1.000) | >= 0.85 |
| Correct tool invocation rate | 41/42 (0.976) | 41/42 (0.976) | - |

Thresholds are the existing hard-set thresholds and were not lowered. Both profiles use the same ranked choice, so accuracy is identical; the gateway profile reaches it with about 61.32x fewer tokens per scenario.

## Formula

tokens = ceil(characters / 4). A scenario is one user request answered in one turn: the full profile pays its tools/list schema plus the direct call request; the gateway profile pays its tools/list schema, the tool_search request and response, tool_describe request and response, and the tool_dispatch request. Target-tool result tokens are identical in both profiles and are excluded. Response text is the pretty-printed JSON the server sends. Accuracy ranks the top 8 tool_search hits with the same expected/alternatives rule as the hard set; no-tool is correct when count=0; invocation rate is the share of tool-required queries whose first hit is acceptable.

## End-to-end task cost (R15)

Five realistic tasks (6-12 steps each) run end to end under the real server with three profiles. Every token number comes from the server trace (tools/list schema and tools/call arguments and response content, tokensMeasured: true) with the lazy lightweight r50k_base tokenizer; calls, redundant calls and duration come from the same session trace. Full per-step measured tokens and the R14 difference note are in [proof-agent-ux/tasks.md](tasks.md).

Tokenizer: gpt-tokenizer r50k_base@4.1.2 (measured by the server trace; r50k_base is the lazy lightweight BPE route, not o200k_base).

Calls, duplicate calls, status, duration and every token number come from the server trace (/api/traces?sessionId=...). tools/list results are measured into custom `tools/list` trace events; tools/call events measure arguments and response content with tokensMeasured=true. No token number in this report is estimated by ceil(chars/4) or counted in a separate script.

| Task | Profile | Input tokens | Output tokens | Total tokens | Calls | Redundant | Time | Result |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | --- |
| Znajdź plik i popraw błąd | gateway | 44,199 | 12,622 | 56,821 | 22 | 0 | 726 ms | ok |
| Znajdź plik i popraw błąd | coding | 165,514 | 2,358 | 167,872 | 8 | 0 | 309 ms | ok |
| Znajdź plik i popraw błąd | full | 1,481,522 | 2,347 | 1,483,869 | 8 | 0 | 274 ms | ok |
| Sprawdź stan instalacji i napraw | gateway | 44,140 | 19,685 | 63,825 | 22 | 0 | 1047 ms | ok |
| Sprawdź stan instalacji i napraw | coding | 165,460 | 11,094 | 176,554 | 8 | 0 | 949 ms | ok |
| Sprawdź stan instalacji i napraw | full | 1,481,471 | 11,136 | 1,492,607 | 8 | 0 | 1075 ms | ok |
| Uratuj pamięć i sprawdź jakość | gateway | 36,227 | 8,877 | 45,104 | 18 | 0 | 210 ms | ok |
| Uratuj pamięć i sprawdź jakość | coding | 165,559 | 2,531 | 168,090 | 8 | 0 | 63 ms | ok |
| Uratuj pamięć i sprawdź jakość | full | 1,481,569 | 3,000 | 1,484,569 | 8 | 0 | 44 ms | ok |
| Przygotuj raport z dwóch źródeł | gateway | 40,263 | 10,019 | 50,282 | 20 | 0 | 169 ms | ok |
| Przygotuj raport z dwóch źródeł | coding | 165,589 | 1,868 | 167,457 | 8 | 0 | 38 ms | ok |
| Przygotuj raport z dwóch źródeł | full | 1,481,597 | 1,854 | 1,483,451 | 8 | 0 | 39 ms | ok |
| Przejdź przez zgodę na akcję nieodwracalną | gateway | 34,259 | 6,538 | 40,797 | 17 | 0 | 166 ms | ok |
| Przejdź przez zgodę na akcję nieodwracalną | coding | 186,257 | 1,479 | 187,736 | 9 | 0 | 74 ms | ok |
| Przejdź przez zgodę na akcję nieodwracalną | full | 1,666,766 | 1,471 | 1,668,237 | 9 | 0 | 111 ms | ok |

Recommendation: start with `gateway`; widen to `coding` for file, test and sandbox work, and to `full` only when a task needs tools outside `coding` or repeated discovery costs more than the schema it saves.

## Blind control set 1 (80 queries, written before any ranking run) (80 frozen queries)

Role: **tuning** (regression gate set).

Queries: 80. top-1, top-3 and MRR use the same expected/alternatives rule as the evaluation scenarios; tokens = ceil(JSON characters / 4) on the compact payload with limit 5.

No-tool rule: For a no_tool query the correct answer is that no tool matches: tool_search must return count=0 (no confident match). It counts as a rank-1 hit; a confident tool hit is a miss.

Frozen-set rule: The control set is frozen after its first measurement. Do not edit a query after seeing the result; to change the set, add a new file and a new baseline instead.

Note: Blind control set: all 80 queries were written on 2026-12-16 before the first ranking run on this set. The queries are frozen after the first measurement; to change wording, add a new set instead. Mix: PL/EN/mixed language, short and full sentences, typos, no-verb requests and out-of-scope (no_tool) requests, plus tricky sibling/cross-domain/two-group cases.

Control gate:

| Metric | Threshold | Actual | Margin | Result |
| --- | ---: | ---: | ---: | --- |
| control control1 top-1 (80 blind queries) | >= 0.85 | 0.938 | +0.087 | PASS |
| control control1 top-3 (80 blind queries) | >= 0.92 | 0.963 | +0.043 | PASS |
| control control1 MRR (80 blind queries) | >= 0.85 | 0.948 | +0.098 | PASS |

| Metric | Value |
| --- | ---: |
| Queries | 80 |
| Top-1 | 0.938 |
| Top-3 | 0.963 |
| MRR | 0.948 |
| No-tool accuracy | 12/12 |
| Avg search tokens | 203 |
| Max search tokens | 346 |

By kind:

| Bucket | Queries | Top-1 | Top-3 | MRR |
| --- | ---: | ---: | ---: | ---: |
| `short` | 18 | 1.000 | 1.000 | 1.000 |
| `sentence` | 20 | 0.950 | 1.000 | 0.967 |
| `no_verb` | 12 | 0.833 | 0.917 | 0.878 |
| `typo` | 10 | 0.900 | 0.900 | 0.900 |
| `mixed_language` | 8 | 0.875 | 0.875 | 0.875 |
| `no_tool` | 12 | 1.000 | 1.000 | 1.000 |

By language:

| Bucket | Queries | Top-1 | Top-3 | MRR |
| --- | ---: | ---: | ---: | ---: |
| `pl` | 39 | 0.923 | 0.974 | 0.945 |
| `en` | 33 | 0.970 | 0.970 | 0.970 |
| `mixed` | 8 | 0.875 | 0.875 | 0.875 |

By trait (a query can carry several tags):

| Bucket | Queries | Top-1 | Top-3 | MRR |
| --- | ---: | ---: | ---: | ---: |
| `short` | 18 | 1.000 | 1.000 | 1.000 |
| `tricky` | 11 | 1.000 | 1.000 | 1.000 |
| `sibling_pair` | 6 | 1.000 | 1.000 | 1.000 |
| `sentence` | 20 | 0.950 | 1.000 | 0.967 |
| `cross_domain_name` | 2 | 1.000 | 1.000 | 1.000 |
| `two_groups` | 3 | 1.000 | 1.000 | 1.000 |
| `no_verb` | 12 | 0.833 | 0.917 | 0.878 |
| `typo` | 10 | 0.900 | 0.900 | 0.900 |
| `code_switching` | 8 | 0.875 | 0.875 | 0.875 |
| `pl_en` | 1 | 0.000 | 0.000 | 0.000 |
| `en_pl` | 3 | 1.000 | 1.000 | 1.000 |
| `pl_de` | 1 | 1.000 | 1.000 | 1.000 |
| `en_es` | 1 | 1.000 | 1.000 | 1.000 |
| `pl_uk` | 1 | 1.000 | 1.000 | 1.000 |
| `en_fr` | 1 | 1.000 | 1.000 | 1.000 |
| `no_tool` | 12 | 1.000 | 1.000 | 1.000 |

Tricky queries (rank uses the expected or alternative list; picked shows the top 3):

| ID | Query | Picked (top 3) | Acceptable | Rank |
| --- | --- | --- | --- | ---: |
| `c08` | usuń stary sekret | `secret_remove`, `secret_set`, `secret_list` | `secret_remove` | 1 |
| `c09` | ustaw nowy sekret | `secret_set`, `secret_list`, `secret_remove` | `secret_set` | 1 |
| `c10` | pobierz szablon promptu | `prompt_get`, `prompt_list`, `prompt_save` | `prompt_get` | 1 |
| `c11` | uruchom workflow nocny | `workflow_run`, `workflow_runs`, `workflow_get` | `workflow_run` | 1 |
| `c24` | Zapisz plan w notatniku planowania zadań. | `planning_notebook`, `task_add`, `orchestrator_list_task_plans` | `planning_notebook` | 1 |
| `c34` | Send an HTTP request to my webhook when a task finishes. | `http_request`, `pr_create`, `task_add` | `webhook_create`, `http_request` | 1 |
| `c36` | Check the budget for MCP apps in the dashboard. | `mcp_apps_budget`, `mcp_apps_status`, `mcp_apps_diff` | `mcp_apps_budget` | 1 |
| `c37` | Set a budget limit for the agent. | `budget_set`, `budget_report`, `budget_forecast` | `budget_set`, `cost_attribution_set_budget` | 1 |
| `c40` | zrzut ekranu strony oraz pobranie jej HTML | `browser_screenshot`, `web_fetch`, `browser_open` | `browser_screenshot`, `web_fetch` | 1 |
| `c41` | historia uruchomień workflow nocnego | `workflow_runs`, `workflow_get`, `workflow_run` | `workflow_runs` | 1 |
| `c49` | list of saved prompts | `prompt_list`, `dojo_template_list`, `prompt_render` | `prompt_list` | 1 |

Misses:

- `c20` (sentence, pl) "Uruchom zapytanie SQL na bazie projektowej i zwróć wynik." rank 3; predicted db_execute, db_schema, db_query; expected db_query
- `c43` (no_verb, pl) "raport kosztów agenta" rank 5; predicted cost_attribution_report, agent_executive_summary, agent_efficiency_audit_report; expected budget_report
- `c44` (no_verb, pl) "schemat bazy danych" rank 3; predicted db_list, db_query, db_schema; expected db_schema
- `c59` (typo, en) "show deplyment status" rank none; predicted none; expected deploy_status
- `c61` (mixed_language, mixed) "pokaż status deployment w produkcji" rank none; predicted none; expected deploy_status

Where the queries come from:

| Kind | Origin |
| --- | --- |
| `short` | Short 2-4 word requests written by hand before the first control run. |
| `sentence` | Full-sentence requests written by hand before the first control run. |
| `no_verb` | Noun-phrase requests without a verb written by hand before the first control run. |
| `typo` | Requests with realistic Polish or English spelling mistakes written by hand. |
| `mixed_language` | Requests that switch language inside one query (PL/EN, PL/DE, EN/ES, PL/UK, EN/FR). |
| `no_tool` | Out-of-scope everyday requests that have no matching tool in the catalog. |

### Queries in the blind control set

The data file is `console/scripts/agent-ux-control-queries.json`. The queries are frozen after the first run; add a new set to test new wording.

| ID | Kind | Lang | Traits | Query | Expected |
| --- | --- | --- | --- | --- | --- |
| `c01` | short | pl | short | zapisz notatkę w pamięci | `memory_set` |
| `c02` | short | pl | short | odczytaj plik konfiguracyjny | `fs_read` |
| `c03` | short | pl | short | edytuj plik readme | `fs_edit` |
| `c04` | short | pl | short | uruchom testy jednostkowe | `test_run` |
| `c05` | short | pl | short | wyczyść pamięć podręczną | `roi_cache_invalidate` |
| `c06` | short | pl | short | pokaż historię commitów | `git_log` |
| `c07` | short | pl | short | utwórz nową gałąź | `git_branch` |
| `c08` | short | pl | short, tricky, sibling_pair | usuń stary sekret | `secret_remove` |
| `c09` | short | pl | short, tricky, sibling_pair | ustaw nowy sekret | `secret_set` |
| `c10` | short | pl | short, tricky, sibling_pair | pobierz szablon promptu | `prompt_get` |
| `c11` | short | pl | short, tricky, sibling_pair | uruchom workflow nocny | `workflow_run` |
| `c12` | short | pl | short | zapisz nowy prompt | `prompt_save` |
| `c13` | short | en | short | read config file | `fs_read` |
| `c14` | short | en | short | write readme file | `fs_write` |
| `c15` | short | en | short | list memory notes | `memory_list` |
| `c16` | short | en | short | delete memory note | `memory_delete` |
| `c17` | short | en | short | start background process | `process_start` |
| `c18` | short | en | short | stop running process | `process_stop` |
| `c19` | sentence | pl | sentence | Pokaż wszystkie logi działającego procesu budowania. | `process_logs` |
| `c20` | sentence | pl | sentence | Uruchom zapytanie SQL na bazie projektowej i zwróć wynik. | `db_query` |
| `c21` | sentence | pl | sentence | Pokaż strukturę tabel w bazie danych. | `db_schema` |
| `c22` | sentence | pl | sentence | Utwórz nową maszynę w sandboxie do testów. | `sandbox_create` |
| `c23` | sentence | pl | sentence | Wykonaj polecenie powłoki w izolowanym sandboxie. | `sandbox_exec` |
| `c24` | sentence | pl | sentence, tricky, cross_domain_name | Zapisz plan w notatniku planowania zadań. | `planning_notebook` |
| `c25` | sentence | pl | sentence | Utwórz kopię zapasową całego stanu agenta przed migracją. | `snapshot_create` |
| `c26` | sentence | pl | sentence | Przywróć ostatni zapisany stan z kopii zapasowej. | `snapshot_restore` |
| `c27` | sentence | pl | sentence | Pokaż wszystkie zadania z ich statusem i terminami. | `task_list` |
| `c28` | sentence | pl | sentence | Utwórz pull request z bieżącej gałęzi do głównej. | `pr_create` |
| `c29` | sentence | en | sentence | Save a note in long-term memory about the preferred report format. | `memory_set` |
| `c30` | sentence | en | sentence | Find where this function is called across the whole repository. | `symbol_search` |
| `c31` | sentence | en | sentence | Run only the tests that failed in the previous run. | `test_rerun_failed` |
| `c32` | sentence | en | sentence | Show which tests failed and include the error output. | `test_failures` |
| `c33` | sentence | en | sentence | Schedule a daily cost report at eight in the morning. | `cron_create` |
| `c34` | sentence | en | sentence, tricky, two_groups | Send an HTTP request to my webhook when a task finishes. | `webhook_create` |
| `c35` | sentence | en | sentence | Show the current budget status and how much remains. | `budget_status` |
| `c36` | sentence | en | sentence, tricky, cross_domain_name | Check the budget for MCP apps in the dashboard. | `mcp_apps_budget` |
| `c37` | sentence | en | sentence, tricky, two_groups | Set a budget limit for the agent. | `budget_set` |
| `c38` | sentence | en | sentence | Compare the current skill version with the previous one. | `skill_compare` |
| `c39` | no_verb | pl | no_verb | lista aktywnych agentów | `agent_list` |
| `c40` | no_verb | pl | no_verb, tricky, two_groups | zrzut ekranu strony oraz pobranie jej HTML | `browser_screenshot` |
| `c41` | no_verb | pl | no_verb, tricky, sibling_pair | historia uruchomień workflow nocnego | `workflow_runs` |
| `c42` | no_verb | pl | no_verb | ostatnie logi procesu | `process_logs` |
| `c43` | no_verb | pl | no_verb | raport kosztów agenta | `budget_report` |
| `c44` | no_verb | pl | no_verb | schemat bazy danych | `db_schema` |
| `c45` | no_verb | en | no_verb | list of connected MCP servers | `mcp_bridge_list` |
| `c46` | no_verb | en | no_verb | new task in the project plan | `task_add` |
| `c47` | no_verb | en | no_verb | status of the latest deployment | `deploy_status` |
| `c48` | no_verb | en | no_verb | failed tests report | `test_failures` |
| `c49` | no_verb | en | no_verb, tricky, sibling_pair | list of saved prompts | `prompt_list` |
| `c50` | no_verb | en | no_verb | screenshot of the login page | `browser_screenshot` |
| `c51` | typo | pl | typo | zapsz notatkę w pamięci | `memory_set` |
| `c52` | typo | pl | typo | uruchm testy jednostkowe | `test_run` |
| `c53` | typo | pl | typo | ustw nowy sekret | `secret_set` |
| `c54` | typo | pl | typo | zaplanuj codzienny raprot kosztów | `cron_create` |
| `c55` | typo | pl | typo | pokaż logi procesó | `process_logs` |
| `c56` | typo | en | typo | lits memory notes | `memory_list` |
| `c57` | typo | en | typo | craete new task | `task_add` |
| `c58` | typo | en | typo | delte memory note | `memory_delete` |
| `c59` | typo | en | typo | show deplyment status | `deploy_status` |
| `c60` | typo | en | typo | rerun faild tests | `test_rerun_failed` |
| `c61` | mixed_language | mixed | code_switching, pl_en | pokaż status deployment w produkcji | `deploy_status` |
| `c62` | mixed_language | mixed | code_switching, en_pl | list wszystkie zapisane prompty | `prompt_list` |
| `c63` | mixed_language | mixed | code_switching, en_pl | read plik konfiguracyjny z workspace | `fs_read` |
| `c64` | mixed_language | mixed | code_switching, en_pl | create nowy snapshot stanu | `snapshot_create` |
| `c65` | mixed_language | mixed | code_switching, pl_de | pokaż ostatnie logi Prozess | `process_logs` |
| `c66` | mixed_language | mixed | code_switching, en_es | search memory notas sobre despliegue | `memory_search` |
| `c67` | mixed_language | mixed | code_switching, pl_uk | zapisz нотатку w pamięci | `memory_set` |
| `c68` | mixed_language | mixed | code_switching, en_fr | show budget solde actuel | `budget_status` |
| `c69` | no_tool | pl | no_tool | zamów pizzę z ananasem | (no tool) |
| `c70` | no_tool | pl | no_tool | jaka jest dziś pogoda w Warszawie | (no tool) |
| `c71` | no_tool | pl | no_tool | włącz muzykę w salonie | (no tool) |
| `c72` | no_tool | pl | no_tool | ustaw budzik na szóstą rano | (no tool) |
| `c73` | no_tool | pl | no_tool | sprawdź korki na drodze do pracy | (no tool) |
| `c74` | no_tool | pl | no_tool | kup bilety do kina na piątek | (no tool) |
| `c75` | no_tool | en | no_tool | order a taxi to the airport | (no tool) |
| `c76` | no_tool | en | no_tool | check the weather in London | (no tool) |
| `c77` | no_tool | en | no_tool | book a hotel room in Lisbon | (no tool) |
| `c78` | no_tool | en | no_tool | turn on the lights in the kitchen | (no tool) |
| `c79` | no_tool | en | no_tool | buy concert tickets for Friday | (no tool) |
| `c80` | no_tool | en | no_tool | find a cheap flight to Rome | (no tool) |


## Blind control set 2 (60 queries, written before fixes for set 1) (60 frozen queries)

Role: **tuning** (regression gate set).

Queries: 60. top-1, top-3 and MRR use the same expected/alternatives rule as the evaluation scenarios; tokens = ceil(JSON characters / 4) on the compact payload with limit 5.

No-tool rule: For a no_tool query the correct answer is that no tool matches: tool_search must return count=0 (no confident match). It counts as a rank-1 hit; a confident tool hit is a miss.

Frozen-set rule: The control set is frozen after its first measurement. Do not edit a query after seeing the result; to change the set, add a new file and a new baseline instead.

Note: Second blind control set, written on 2026-12-16 before any ranking change that followed the first control run. The first 80-query set stays frozen and unchanged; this set checks that general fixes for the causes found on set 1 do not overfit set 1. Frozen after its first measurement.

Control gate:

| Metric | Threshold | Actual | Margin | Result |
| --- | ---: | ---: | ---: | --- |
| control control2 top-1 (60 blind queries) | >= 0.85 | 0.917 | +0.067 | PASS |
| control control2 top-3 (60 blind queries) | >= 0.92 | 1.000 | +0.080 | PASS |
| control control2 MRR (60 blind queries) | >= 0.85 | 0.953 | +0.103 | PASS |

| Metric | Value |
| --- | ---: |
| Queries | 60 |
| Top-1 | 0.917 |
| Top-3 | 1.000 |
| MRR | 0.953 |
| No-tool accuracy | 12/12 |
| Avg search tokens | 202 |
| Max search tokens | 306 |

By kind:

| Bucket | Queries | Top-1 | Top-3 | MRR |
| --- | ---: | ---: | ---: | ---: |
| `short` | 12 | 0.833 | 1.000 | 0.889 |
| `sentence` | 14 | 0.857 | 1.000 | 0.929 |
| `no_verb` | 8 | 1.000 | 1.000 | 1.000 |
| `typo` | 8 | 0.875 | 1.000 | 0.938 |
| `mixed_language` | 6 | 1.000 | 1.000 | 1.000 |
| `no_tool` | 12 | 1.000 | 1.000 | 1.000 |

By language:

| Bucket | Queries | Top-1 | Top-3 | MRR |
| --- | ---: | ---: | ---: | ---: |
| `pl` | 28 | 0.857 | 1.000 | 0.923 |
| `en` | 26 | 0.962 | 1.000 | 0.974 |
| `mixed` | 6 | 1.000 | 1.000 | 1.000 |

By trait (a query can carry several tags):

| Bucket | Queries | Top-1 | Top-3 | MRR |
| --- | ---: | ---: | ---: | ---: |
| `short` | 12 | 0.833 | 1.000 | 0.889 |
| `tricky` | 4 | 1.000 | 1.000 | 1.000 |
| `sibling_pair` | 3 | 1.000 | 1.000 | 1.000 |
| `sentence` | 14 | 0.857 | 1.000 | 0.929 |
| `cross_domain_name` | 1 | 1.000 | 1.000 | 1.000 |
| `no_verb` | 8 | 1.000 | 1.000 | 1.000 |
| `typo` | 8 | 0.875 | 1.000 | 0.938 |
| `code_switching` | 6 | 1.000 | 1.000 | 1.000 |
| `pl_en` | 3 | 1.000 | 1.000 | 1.000 |
| `en_pl` | 2 | 1.000 | 1.000 | 1.000 |
| `en_es` | 1 | 1.000 | 1.000 | 1.000 |
| `no_tool` | 12 | 1.000 | 1.000 | 1.000 |

Tricky queries (rank uses the expected or alternative list; picked shows the top 3):

| ID | Query | Picked (top 3) | Acceptable | Rank |
| --- | --- | --- | --- | ---: |
| `d01` | zapisz hasło w sejfie | `secret_set`, `knowledge_vault_commit`, `secret_list` | `secret_set` | 1 |
| `d05` | pokaż listę promptów | `prompt_list`, `prompt_render`, `prompt_get` | `prompt_list` | 1 |
| `d06` | usuń stary prompt | `prompt_delete`, `prompt_render`, `prompt_get` | `prompt_delete` | 1 |
| `d19` | Przywróć poprzednią wersję skilla. | `skill_rollback`, `skill_versions`, `skill_diff` | `skill_rollback` | 1 |

Misses:

- `d02` (short, pl) "pokaż różnice w plikach" rank 3; predicted fs_list, fs_read, git_diff; expected git_diff
- `d09` (short, en) "open new browser session" rank 3; predicted browser_open, browser_inspect, browser_session_start; expected browser_session_start
- `d16` (sentence, pl) "Zaplanuj automatyczne uruchamianie testów każdego dnia rano." rank 2; predicted dojo_schedule_create, cron_create, dojo_schedule_run_now; expected cron_create
- `d18` (sentence, pl) "Odczytaj ostatnią notatkę przekazania od poprzedniego agenta." rank 2; predicted agent_get, handover_read, memory_get; expected handover_read
- `d38` (typo, pl) "wyswietl rapot kosztow" rank 2; predicted cost_attribution_report, budget_report, cost_attribution_record; expected budget_report

Where the queries come from:

| Kind | Origin |
| --- | --- |
| `short` | Short requests written before the first run of this second set. |
| `sentence` | Full-sentence requests written before the first run of this second set. |
| `no_verb` | Noun-phrase requests without a verb, written before the first run. |
| `typo` | Requests with realistic Polish or English spelling mistakes. |
| `mixed_language` | Requests that switch language inside one query. |
| `no_tool` | Out-of-scope everyday requests with no matching catalog tool. |

### Queries in the blind control set

The data file is `console/scripts/agent-ux-control2-queries.json`. The queries are frozen after the first run; add a new set to test new wording.

| ID | Kind | Lang | Traits | Query | Expected |
| --- | --- | --- | --- | --- | --- |
| `d01` | short | pl | short, tricky, sibling_pair | zapisz hasło w sejfie | `secret_set` |
| `d02` | short | pl | short | pokaż różnice w plikach | `git_diff` |
| `d03` | short | pl | short | sprawdź status repozytorium | `git_status` |
| `d04` | short | pl | short | uruchom testy integracyjne | `test_run` |
| `d05` | short | pl | short, tricky, sibling_pair | pokaż listę promptów | `prompt_list` |
| `d06` | short | pl | short, tricky, sibling_pair | usuń stary prompt | `prompt_delete` |
| `d07` | short | pl | short | pokaż listę procesów | `process_list` |
| `d08` | short | en | short | list browser sessions | `browser_sessions_list` |
| `d09` | short | en | short | open new browser session | `browser_session_start` |
| `d10` | short | en | short | close browser session | `browser_session_close` |
| `d11` | short | en | short | search memory notes | `memory_search` |
| `d12` | short | en | short | list active goals | `goal_list` |
| `d13` | sentence | pl | sentence | Zapisz w pamięci krótką informację o spotkaniu z klientem. | `memory_set` |
| `d14` | sentence | pl | sentence | Sprawdź, jakie testy zakończyły się błędem w ostatnim przebiegu. | `test_failures` |
| `d15` | sentence | pl | sentence | Pokaż historię ostatnich wdrożeń na produkcję. | `deploy_status` |
| `d16` | sentence | pl | sentence | Zaplanuj automatyczne uruchamianie testów każdego dnia rano. | `cron_create` |
| `d17` | sentence | pl | sentence | Zaproś nowego członka zespołu i nadaj mu dostęp do agenta. | `agent_create` |
| `d18` | sentence | pl | sentence | Odczytaj ostatnią notatkę przekazania od poprzedniego agenta. | `handover_read` |
| `d19` | sentence | pl | sentence, tricky, cross_domain_name | Przywróć poprzednią wersję skilla. | `skill_rollback` |
| `d20` | sentence | en | sentence | Save a handover note for the next session. | `handover_save` |
| `d21` | sentence | en | sentence | List all registered MCP bridge servers. | `mcp_bridge_list` |
| `d22` | sentence | en | sentence | Create a new saved workflow from these steps. | `workflow_save` |
| `d23` | sentence | en | sentence | Run the deployment plan and report the result. | `deploy_run` |
| `d24` | sentence | en | sentence | Check the pull request and show the test results. | `pr_checks` |
| `d25` | sentence | en | sentence | Search the knowledge vault for the budget policy. | `knowledge_vault_search` |
| `d26` | sentence | en | sentence | Show the sandbox policy for this workspace. | `sandbox_policy` |
| `d27` | no_verb | pl | no_verb | lista zapisanych workflow | `workflow_list` |
| `d28` | no_verb | pl | no_verb | ostatnie wdrożenie na produkcję | `deploy_status` |
| `d29` | no_verb | pl | no_verb | nowy cel na ten tydzień | `goal_create` |
| `d30` | no_verb | pl | no_verb | podsumowanie zużycia tokenów | `usage_report` |
| `d31` | no_verb | en | no_verb | last five commits | `git_log` |
| `d32` | no_verb | en | no_verb | outcome summary for this week | `outcome_summary` |
| `d33` | no_verb | en | no_verb | trace of recent tool calls | `trace_query` |
| `d34` | no_verb | en | no_verb | list of sandbox cells | `sandbox_list` |
| `d35` | typo | pl | typo | utwrz nowy cel | `goal_create` |
| `d36` | typo | pl | typo | wypisz wszyskie prompty | `prompt_list` |
| `d37` | typo | pl | typo | uruchom ponownie nieudne testy | `test_rerun_failed` |
| `d38` | typo | pl | typo | wyswietl rapot kosztow | `budget_report` |
| `d39` | typo | en | typo | list saved wokrflows | `workflow_list` |
| `d40` | typo | en | typo | delete old memory ntoe | `memory_delete` |
| `d41` | typo | en | typo | show skill verisons | `skill_versions` |
| `d42` | typo | en | typo | restore latest snapsho | `snapshot_restore` |
| `d43` | mixed_language | mixed | code_switching, pl_en | pokaż latest deployment status | `deploy_status` |
| `d44` | mixed_language | mixed | code_switching, en_pl | create nowy cel projektu | `goal_create` |
| `d45` | mixed_language | mixed | code_switching, en_pl | list zapisanych workflow | `workflow_list` |
| `d46` | mixed_language | mixed | code_switching, pl_en | pokaż trace ostatnich wywołań | `trace_query` |
| `d47` | mixed_language | mixed | code_switching, en_es | search memory notas del proyecto | `memory_search` |
| `d48` | mixed_language | mixed | code_switching, pl_en | save handover notatkę dla next session | `handover_save` |
| `d49` | no_tool | pl | no_tool | zamów taksówkę na lotnisko | (no tool) |
| `d50` | no_tool | pl | no_tool | sprawdź kurs euro w banku | (no tool) |
| `d51` | no_tool | pl | no_tool | zagraj w piłkę nożną | (no tool) |
| `d52` | no_tool | pl | no_tool | kup kwiaty dla mamy | (no tool) |
| `d53` | no_tool | pl | no_tool | włącz klimatyzację w biurze | (no tool) |
| `d54` | no_tool | pl | no_tool | sprawdź rozkład pociągów do Gdańska | (no tool) |
| `d55` | no_tool | en | no_tool | order groceries online | (no tool) |
| `d56` | no_tool | en | no_tool | show me the football scores | (no tool) |
| `d57` | no_tool | en | no_tool | set an alarm for seven | (no tool) |
| `d58` | no_tool | en | no_tool | play music in the living room | (no tool) |
| `d59` | no_tool | en | no_tool | check traffic to the airport | (no tool) |
| `d60` | no_tool | en | no_tool | book tickets for a movie | (no tool) |


## Blind control set 3 (40 queries, written before fixes for set 2) (40 frozen queries)

Role: **tuning** (regression gate set).

Queries: 40. top-1, top-3 and MRR use the same expected/alternatives rule as the evaluation scenarios; tokens = ceil(JSON characters / 4) on the compact payload with limit 5.

No-tool rule: For a no_tool query the correct answer is that no tool matches: tool_search must return count=0 (no confident match). It counts as a rank-1 hit; a confident tool hit is a miss.

Frozen-set rule: The control set is frozen after its first measurement. Do not edit a query after seeing the result; to change the set, add a new file and a new baseline instead.

Note: Third blind control set, written on 2026-12-16 before the first run on these queries, after general ranking fixes triggered by sets 1 and 2. Sets 1 and 2 stay frozen and unchanged. This set is frozen after its first measurement.

Control gate:

| Metric | Threshold | Actual | Margin | Result |
| --- | ---: | ---: | ---: | --- |
| control control3 top-1 (40 blind queries) | >= 0.85 | 0.950 | +0.100 | PASS |
| control control3 top-3 (40 blind queries) | >= 0.92 | 1.000 | +0.080 | PASS |
| control control3 MRR (40 blind queries) | >= 0.85 | 0.971 | +0.121 | PASS |

| Metric | Value |
| --- | ---: |
| Queries | 40 |
| Top-1 | 0.950 |
| Top-3 | 1.000 |
| MRR | 0.971 |
| No-tool accuracy | 6/6 |
| Avg search tokens | 195 |
| Max search tokens | 286 |

By kind:

| Bucket | Queries | Top-1 | Top-3 | MRR |
| --- | ---: | ---: | ---: | ---: |
| `short` | 10 | 0.900 | 1.000 | 0.933 |
| `sentence` | 10 | 1.000 | 1.000 | 1.000 |
| `no_verb` | 6 | 0.833 | 1.000 | 0.917 |
| `typo` | 4 | 1.000 | 1.000 | 1.000 |
| `mixed_language` | 4 | 1.000 | 1.000 | 1.000 |
| `no_tool` | 6 | 1.000 | 1.000 | 1.000 |

By language:

| Bucket | Queries | Top-1 | Top-3 | MRR |
| --- | ---: | ---: | ---: | ---: |
| `pl` | 19 | 0.947 | 1.000 | 0.965 |
| `en` | 17 | 0.941 | 1.000 | 0.971 |
| `mixed` | 4 | 1.000 | 1.000 | 1.000 |

By trait (a query can carry several tags):

| Bucket | Queries | Top-1 | Top-3 | MRR |
| --- | ---: | ---: | ---: | ---: |
| `short` | 10 | 0.900 | 1.000 | 0.933 |
| `sentence` | 10 | 1.000 | 1.000 | 1.000 |
| `no_verb` | 6 | 0.833 | 1.000 | 0.917 |
| `typo` | 4 | 1.000 | 1.000 | 1.000 |
| `code_switching` | 4 | 1.000 | 1.000 | 1.000 |
| `pl_en` | 1 | 1.000 | 1.000 | 1.000 |
| `en_pl` | 2 | 1.000 | 1.000 | 1.000 |
| `en_es` | 1 | 1.000 | 1.000 | 1.000 |
| `no_tool` | 6 | 1.000 | 1.000 | 1.000 |

Tricky queries (rank uses the expected or alternative list; picked shows the top 3):

| ID | Query | Picked (top 3) | Acceptable | Rank |
| --- | --- | --- | --- | ---: |

Misses:

- `e04` (short, pl) "pokaż tabele w bazie" rank 3; predicted db_list, db_query, db_schema; expected db_schema
- `e26` (no_verb, en) "last failed test run" rank 2; predicted test_run, test_failures, test_rerun_failed; expected test_failures

Where the queries come from:

| Kind | Origin |
| --- | --- |
| `short` | Short requests written before the first run of this third set. |
| `sentence` | Full-sentence requests written before the first run of this third set. |
| `no_verb` | Noun-phrase requests without a verb, written before the first run. |
| `typo` | Requests with realistic Polish or English spelling mistakes. |
| `mixed_language` | Requests that switch language inside one query. |
| `no_tool` | Out-of-scope everyday requests with no matching catalog tool. |

### Queries in the blind control set

The data file is `console/scripts/agent-ux-control3-queries.json`. The queries are frozen after the first run; add a new set to test new wording.

| ID | Kind | Lang | Traits | Query | Expected |
| --- | --- | --- | --- | --- | --- |
| `e01` | short | pl | short | zapisz notatkę o wdrożeniu | `memory_set` |
| `e02` | short | pl | short | pokaż listę skilli | `skill_list` |
| `e03` | short | pl | short | utwórz nowe zadanie | `task_add` |
| `e04` | short | pl | short | pokaż tabele w bazie | `db_schema` |
| `e05` | short | pl | short | usuń stary wpis z pamięci | `memory_delete` |
| `e06` | short | en | short | list available skills | `skill_list` |
| `e07` | short | en | short | read memory note | `memory_get` |
| `e08` | short | en | short | run saved workflow | `workflow_run` |
| `e09` | short | en | short | show recent deployments | `deploy_status` |
| `e10` | short | en | short | show graph neighbors | `graph_neighbors` |
| `e11` | sentence | pl | sentence | Zapisz w pamięci, że wdrożenie odbędzie się w piątek. | `memory_set` |
| `e12` | sentence | pl | sentence | Pokaż wszystkie otwarte zadania i ich status. | `task_list` |
| `e13` | sentence | pl | sentence | Sprawdź, które testy nie przeszły w ostatnim uruchomieniu. | `test_failures` |
| `e14` | sentence | pl | sentence | Zaplanuj codzienne uruchomienie workflow o świcie. | `cron_create` |
| `e15` | sentence | pl | sentence | Pokaż ostatnie commity i ich autorów. | `git_log` |
| `e16` | sentence | en | sentence | Fetch the text content from this URL. | `web_fetch` |
| `e17` | sentence | en | sentence | List the available MCP servers connected through the bridge. | `mcp_bridge_list` |
| `e18` | sentence | en | sentence | Pause the scheduled cron job until Monday. | `cron_toggle` |
| `e19` | sentence | en | sentence | Show the deployment status for the latest release. | `deploy_status` |
| `e20` | sentence | pl | sentence | Zapisz tę odpowiedź jako nową umiejętność. | `skill_create` |
| `e21` | no_verb | pl | no_verb | lista promptów systemowych | `prompt_list` |
| `e22` | no_verb | pl | no_verb | status ostatniego wdrożenia | `deploy_status` |
| `e23` | no_verb | pl | no_verb | historia commitów w repozytorium | `git_log` |
| `e24` | no_verb | en | no_verb | list of saved workflows | `workflow_list` |
| `e25` | no_verb | en | no_verb | current budget envelope | `budget_status` |
| `e26` | no_verb | en | no_verb | last failed test run | `test_failures` |
| `e27` | typo | pl | typo | pokaż lsite promptów | `prompt_list` |
| `e28` | typo | pl | typo | zapisz notatkie w pamięci | `memory_set` |
| `e29` | typo | en | typo | craete a new goal | `goal_create` |
| `e30` | typo | en | typo | show memory ntes | `memory_list` |
| `e31` | mixed_language | mixed | code_switching, pl_en | pokaż status ostatniego deploymentu | `deploy_status` |
| `e32` | mixed_language | mixed | code_switching, en_pl | create nowy task w planie | `task_add` |
| `e33` | mixed_language | mixed | code_switching, en_pl | list wszystkich skilli | `skill_list` |
| `e34` | mixed_language | mixed | code_switching, en_es | search memory notas do projeto | `memory_search` |
| `e35` | no_tool | pl | no_tool | zamów sushi na kolację | (no tool) |
| `e36` | no_tool | pl | no_tool | sprawdź cenę biletu do muzeum | (no tool) |
| `e37` | no_tool | pl | no_tool | włącz radio w kuchni | (no tool) |
| `e38` | no_tool | en | no_tool | book a dentist appointment | (no tool) |
| `e39` | no_tool | en | no_tool | buy a new phone online | (no tool) |
| `e40` | no_tool | en | no_tool | order flowers for my mother | (no tool) |


## First-time-user measurement set (60 queries, never tuned on, frozen before first run) (60 frozen queries)

Role: **measurement** (measurement-only: never used for tuning, never blocks CI).

Queries: 60. top-1, top-3 and MRR use the same expected/alternatives rule as the evaluation scenarios; tokens = ceil(JSON characters / 4) on the compact payload with limit 5.

No-tool rule: For a no_tool query the correct answer is that no tool matches: tool_search must return count=0 (no confident match). It counts as a rank-1 hit; a confident tool hit is a miss.

Frozen-set rule: The control set is frozen after its first measurement. Do not edit a query after seeing the result; to change the set, add a new file and a new baseline instead.

Note: First-time-user measurement set (60 queries, 10 each in EN, DE, ES, FR, UK and PL). Written from the perspective of someone who sees the 376-tool catalog for the first time and does not know tool names. It was frozen with a SHA-256 checksum before its first ranking run and is measurement-only: it is never used for tuning and must not be edited after the first run.

Control gate:

| Metric | Threshold | Actual | Margin | Result |
| --- | ---: | ---: | ---: | --- |
| control control4 top-1 (60 blind queries) | >= 0.85 | 1.000 | +0.150 | PASS (pomiar) |
| control control4 top-3 (60 blind queries) | >= 0.92 | 1.000 | +0.080 | PASS (pomiar) |
| control control4 MRR (60 blind queries) | >= 0.85 | 1.000 | +0.150 | PASS (pomiar) |

| Metric | Value |
| --- | ---: |
| Queries | 60 |
| Top-1 | 1.000 |
| Top-3 | 1.000 |
| MRR | 1.000 |
| No-tool accuracy | 6/6 |
| Avg search tokens | 199 |
| Max search tokens | 286 |

By kind:

| Bucket | Queries | Top-1 | Top-3 | MRR |
| --- | ---: | ---: | ---: | ---: |
| `new_user_short` | 23 | 1.000 | 1.000 | 1.000 |
| `new_user_colloquial` | 31 | 1.000 | 1.000 | 1.000 |
| `new_user_no_tool` | 6 | 1.000 | 1.000 | 1.000 |

By language:

| Bucket | Queries | Top-1 | Top-3 | MRR |
| --- | ---: | ---: | ---: | ---: |
| `en` | 10 | 1.000 | 1.000 | 1.000 |
| `de` | 10 | 1.000 | 1.000 | 1.000 |
| `es` | 10 | 1.000 | 1.000 | 1.000 |
| `fr` | 10 | 1.000 | 1.000 | 1.000 |
| `uk` | 10 | 1.000 | 1.000 | 1.000 |
| `pl` | 10 | 1.000 | 1.000 | 1.000 |

By trait (a query can carry several tags):

| Bucket | Queries | Top-1 | Top-3 | MRR |
| --- | ---: | ---: | ---: | ---: |
| `measurement` | 60 | 1.000 | 1.000 | 1.000 |
| `colloquial` | 39 | 1.000 | 1.000 | 1.000 |
| `typo` | 15 | 1.000 | 1.000 | 1.000 |
| `no_tool` | 6 | 1.000 | 1.000 | 1.000 |

Tricky queries (rank uses the expected or alternative list; picked shows the top 3):

| ID | Query | Picked (top 3) | Acceptable | Rank |
| --- | --- | --- | --- | ---: |

Misses:

- none on the base catalog.

Where the queries come from:

| Kind | Origin |
| --- | --- |
| `new_user_colloquial` | Natural, colloquial request from a first-time user who does not know tool names. |
| `new_user_typo` | The same perspective with a realistic spelling mistake, missing diacritic or missing apostrophe. |
| `new_user_short` | Short request without a full sentence or with a noun phrase. |
| `new_user_no_tool` | Everyday out-of-scope request from a first-time user; no covered tool should match. |

### Queries in the blind control set

The data file is `console/scripts/agent-ux-control4-queries.json`. The queries are frozen after the first run; add a new set to test new wording.

| ID | Kind | Lang | Traits | Query | Expected |
| --- | --- | --- | --- | --- | --- |
| `n01` | new_user_short | en | measurement, colloquial | remember the team meeting moved to Thursday | `memory_set` |
| `n02` | new_user_colloquial | en | measurement, colloquial | what did I write down about the launch plan? | `memory_search` |
| `n03` | new_user_short | en | measurement, colloquial | what are my open tasks right now? | `task_list` |
| `n04` | new_user_short | en | measurement, typo | add a taks to review the budget spreadsheet | `task_add` |
| `n05` | new_user_colloquial | en | measurement, typo | show me what chnaged in the repo today | `git_diff` |
| `n06` | new_user_colloquial | en | measurement, colloquial | the tests broke, which ones are failing? | `test_failures` |
| `n07` | new_user_colloquial | en | measurement, colloquial | set up a reminder every morning at seven | `cron_create` |
| `n08` | new_user_short | en | measurement, typo | take a screensot of the pricing page | `browser_screenshot` |
| `n09` | new_user_colloquial | en | measurement, colloquial | grab the readable text from this link | `web_fetch` |
| `n10` | new_user_no_tool | en | measurement, no_tool | find me a flight to Lisbon next week | (no tool) |
| `d01` | new_user_colloquial | de | measurement, typo | speichre kurz dass ich morgen zum kunden muss | `memory_set` |
| `d02` | new_user_colloquial | de | measurement, colloquial | was hab ich in meinen notizen zum projekt geschrieben? | `memory_search` |
| `d03` | new_user_short | de | measurement, colloquial | zeig mir mal meine offnen aufgaben | `task_list` |
| `d04` | new_user_short | de | measurement, colloquial | leg ne neue aufgabe an budget prufen | `task_add` |
| `d05` | new_user_colloquial | de | measurement, colloquial | welche dateien haben sich zuletzt geandert? | `git_diff` |
| `d06` | new_user_colloquial | de | measurement, colloquial | warum ist der letzte testlauf rot? | `test_failures` |
| `d07` | new_user_short | de | measurement, colloquial | plan eine aufgabe jeden tag automatisch | `cron_create` |
| `d08` | new_user_colloquial | de | measurement, colloquial | hol den inhalt dieser seite als text | `web_fetch` |
| `d09` | new_user_short | de | measurement, colloquial | mach davon ein bildschirmfoto | `browser_screenshot` |
| `d10` | new_user_no_tool | de | measurement, no_tool | bestell mir kaffee | (no tool) |
| `e01` | new_user_colloquial | es | measurement, colloquial | apunta en tu memoria que la reunion es el lunes | `memory_set` |
| `e02` | new_user_colloquial | es | measurement, colloquial | busca en mis notas lo del cliente | `memory_search` |
| `e03` | new_user_short | es | measurement, colloquial | muestrame las tareas pendientes | `task_list` |
| `e04` | new_user_short | es | measurement, typo | anade una tarea para revisar el contrato | `task_add` |
| `e05` | new_user_colloquial | es | measurement, colloquial | que cambio en el repo hoy | `git_diff` |
| `e06` | new_user_colloquial | es | measurement, colloquial | se cayeron las pruebas, cuales fallaron | `test_failures` |
| `e07` | new_user_short | es | measurement, colloquial | programa un recordatorio cada manana | `cron_create` |
| `e08` | new_user_short | es | measurement, typo | haz una captura de pantalla de esta pagina | `browser_screenshot` |
| `e09` | new_user_colloquial | es | measurement, typo | pasame el texto de esa pagina web | `web_fetch` |
| `e10` | new_user_no_tool | es | measurement, no_tool | reserva una mesa para dos | (no tool) |
| `f01` | new_user_colloquial | fr | measurement, typo | retien dans ta memoire que je dois appeler Paul | `memory_set` |
| `f02` | new_user_colloquial | fr | measurement, typo | cherche dans mes notes ce que jai ecrit sur le client | `memory_search` |
| `f03` | new_user_short | fr | measurement, typo | montre moi mes taches en cours | `task_list` |
| `f04` | new_user_short | fr | measurement, colloquial | ajoute une tache pour finir le rapport | `task_add` |
| `f05` | new_user_colloquial | fr | measurement, colloquial | qu est ce qui a change dans le depot? | `git_diff` |
| `f06` | new_user_colloquial | fr | measurement, colloquial | les tests ont echoue, lesquels sont tombes? | `test_failures` |
| `f07` | new_user_colloquial | fr | measurement, colloquial | planifie un lancement auto tous les matins | `cron_create` |
| `f08` | new_user_short | fr | measurement, colloquial | fais une capture d ecran de cette page | `browser_screenshot` |
| `f09` | new_user_colloquial | fr | measurement, typo | donne moi le texte lisible de cette page | `web_fetch` |
| `f10` | new_user_no_tool | fr | measurement, no_tool | commande un taxi pour 20h | (no tool) |
| `u01` | new_user_colloquial | uk | measurement, typo | запиши в память що зустріч у пятницю | `memory_set` |
| `u02` | new_user_colloquial | uk | measurement, colloquial | знайди в моїх нотатках про проект | `memory_search` |
| `u03` | new_user_short | uk | measurement, colloquial | покажи мої відкриті завдання | `task_list` |
| `u04` | new_user_short | uk | measurement, colloquial | додай завдання перевірити звіт | `task_add` |
| `u05` | new_user_colloquial | uk | measurement, colloquial | які останні зміни в репозиторії | `git_diff` |
| `u06` | new_user_colloquial | uk | measurement, colloquial | тести впали, покажи що зламалося | `test_failures` |
| `u07` | new_user_short | uk | measurement, colloquial | заплануй автоматичний запуск щоранку | `cron_create` |
| `u08` | new_user_short | uk | measurement, colloquial | зроби скрін цієї сторінки | `browser_screenshot` |
| `u09` | new_user_colloquial | uk | measurement, typo | витягни текст із цієї сторінки | `web_fetch` |
| `u10` | new_user_no_tool | uk | measurement, no_tool | замовити квитки в кіно | (no tool) |
| `p01` | new_user_colloquial | pl | measurement, typo | zapsz notatke w pamieci ze jutro dzwonie do klienta | `memory_set` |
| `p02` | new_user_colloquial | pl | measurement, colloquial | znajdz w moich notatkach cos o projekcie | `memory_search` |
| `p03` | new_user_short | pl | measurement, colloquial | wypisz moje zadania na dzis | `task_list` |
| `p04` | new_user_short | pl | measurement, colloquial | dodaj zadanie przygotowac raport kwartalny | `task_add` |
| `p05` | new_user_colloquial | pl | measurement, colloquial | pokaz ostatnie zmiany w repo | `git_diff` |
| `p06` | new_user_colloquial | pl | measurement, colloquial | cos sie wysypalo ktore testy padly? | `test_failures` |
| `p07` | new_user_colloquial | pl | measurement, typo | pobiez tekst tej stronki | `web_fetch` |
| `p08` | new_user_short | pl | measurement, colloquial | ustaw przypomnienie codziennie rano | `cron_create` |
| `p09` | new_user_short | pl | measurement, colloquial | zrzut ekranu tej strony | `browser_screenshot` |
| `p10` | new_user_no_tool | pl | measurement, no_tool | zamow pizze na obiad | (no tool) |


## Workflow-ticket measurement set (63 queries, written after control4, never tuned on, frozen before first run) (63 frozen queries)

Role: **measurement** (measurement-only: never used for tuning, never blocks CI).

Queries: 63. top-1, top-3 and MRR use the same expected/alternatives rule as the evaluation scenarios; tokens = ceil(JSON characters / 4) on the compact payload with limit 5.

No-tool rule: For a no_tool query the correct answer is that no tool matches: tool_search must return count=0 (no confident match). It counts as a rank-1 hit; a confident tool hit is a miss.

Frozen-set rule: The control set is frozen after its first measurement. Do not edit a query after seeing the result; to change the set, add a new file and a new baseline instead.

Note: Workflow-ticket measurement set (63 queries: 28 EN + 7 each DE, ES, FR, UK, PL; 35 non-English). Each item is written as a short ticket line for an agent workflow backlog, derived from tool purpose descriptions rather than from a first-time-user chat. Includes realistic spelling mistakes and missing diacritics. Frozen with a SHA-256 checksum before its first ranking run and measurement-only: never used for tuning and never edited after the first run.

Control gate:

| Metric | Threshold | Actual | Margin | Result |
| --- | ---: | ---: | ---: | --- |
| control control5 top-1 (63 blind queries) | >= 0.85 | 0.571 | -0.279 | PONIŻEJ PROGU (pomiar) |
| control control5 top-3 (63 blind queries) | >= 0.92 | 0.730 | -0.190 | PONIŻEJ PROGU (pomiar) |
| control control5 MRR (63 blind queries) | >= 0.85 | 0.674 | -0.176 | PONIŻEJ PROGU (pomiar) |

| Metric | Value |
| --- | ---: |
| Queries | 63 |
| Top-1 | 0.571 |
| Top-3 | 0.730 |
| MRR | 0.674 |
| No-tool accuracy | 4/5 |
| Avg search tokens | 205 |
| Max search tokens | 313 |

By kind:

| Bucket | Queries | Top-1 | Top-3 | MRR |
| --- | ---: | ---: | ---: | ---: |
| `workflow_ticket` | 58 | 0.552 | 0.724 | 0.663 |
| `workflow_ticket_no_tool` | 5 | 0.800 | 0.800 | 0.800 |

By language:

| Bucket | Queries | Top-1 | Top-3 | MRR |
| --- | ---: | ---: | ---: | ---: |
| `en` | 28 | 0.607 | 0.857 | 0.748 |
| `de` | 7 | 0.571 | 0.714 | 0.671 |
| `es` | 7 | 0.429 | 0.714 | 0.583 |
| `fr` | 7 | 0.857 | 0.857 | 0.893 |
| `uk` | 7 | 0.429 | 0.429 | 0.429 |
| `pl` | 7 | 0.429 | 0.429 | 0.500 |

By trait (a query can carry several tags):

| Bucket | Queries | Top-1 | Top-3 | MRR |
| --- | ---: | ---: | ---: | ---: |
| `measurement` | 63 | 0.571 | 0.730 | 0.674 |
| `workflow` | 58 | 0.552 | 0.724 | 0.663 |
| `typo` | 18 | 0.667 | 0.722 | 0.713 |
| `no_tool` | 5 | 0.800 | 0.800 | 0.800 |

Tricky queries (rank uses the expected or alternative list; picked shows the top 3):

| ID | Query | Picked (top 3) | Acceptable | Rank |
| --- | --- | --- | --- | ---: |

Misses:

- `w05` (workflow_ticket, en) "commit the staged changes with a message" rank 2; predicted git_diff, git_commit, pr_create; expected git_commit
- `w06` (workflow_ticket, en) "read the notes file from the workspace" rank 2; predicted memory_get, fs_read, memory_list; expected fs_read
- `w07` (workflow_ticket, en) "search all project files for the string timeout" rank 2; predicted symbol_search, fs_grep, fs_edit; expected fs_grep
- `w08` (workflow_ticket, en) "list the files in the docs directory" rank 2; predicted doc_to_markdown, fs_list, fs_grep; expected fs_list
- `w13` (workflow_ticket, en) "pause the nightly scheduled automation" rank none; predicted workflow_get, workflow_run, workflow_list; expected cron_toggle
- `w14` (workflow_ticket, en) "delete the old scheduled report job" rank 2; predicted task_remove, cron_delete, dojo_schedule_delete; expected cron_delete
- `w15` (workflow_ticket, en) "list all scheduled jobs with recent runs" rank 2; predicted task_list, cron_list, dojo_schedule_list; expected cron_list
- `w19` (workflow_ticket, en) "store a new API token as an encrypted secret" rank 5; predicted token_create, token_revoke, token_savings_report; expected secret_set
- `w20` (workflow_ticket, en) "search the local knowledge base for deployment notes" rank 2; predicted memory_search, rag_search, knowledge_vault_search; expected rag_search
- `w22` (workflow_ticket, en) "mark the onboarding task as done" rank 4; predicted task_add, task_list, task_remove; expected task_update
- `w28` (workflow_ticket_no_tool, en) "book a table for two at an Italian restaurant tonight" rank none; predicted db_list, db_query, db_schema; expected (no tool); confident match returned for an out-of-scope request
- `wd04` (workflow_ticket, de) "durchsuche alle projektdatein nach dem begriff timeout" rank none; predicted none; expected fs_grep
- `wd05` (workflow_ticket, de) "speichere das api token als verschlusseltes geheimnis" rank 5; predicted token_create, token_revoke, token_savings_report; expected secret_set
- `wd06` (workflow_ticket, de) "liste die letzten commits im repository auf" rank 2; predicted git_commit, git_log, git_status; expected git_log
- `we03` (workflow_ticket, es) "lee el archivo de configuracion del espacio de trabajo" rank 3; predicted fs_edit, fs_list, fs_read; expected fs_read
- `we04` (workflow_ticket, es) "busca en todos los archivos del proyecto la palabra timeout" rank none; predicted task_add, task_list, task_remove; expected fs_grep
- `we05` (workflow_ticket, es) "guarda el token de api como un secreto cifrado" rank 4; predicted token_create, token_revoke, token_savings_report; expected secret_set
- `we06` (workflow_ticket, es) "lista los commits recientes del repositorio" rank 2; predicted git_commit, git_log, git_status; expected git_log
- `wf02` (workflow_ticket, fr) "marque la tache d integration comme terminee" rank 4; predicted task_add, task_list, task_remove; expected task_update
- `wu02` (workflow_ticket, uk) "запусти набір тестів проэкту" rank none; predicted none; expected test_run
- `wu03` (workflow_ticket, uk) "покажи помилки останнього запуску тестів" rank none; predicted snapshot_list, eval_suite_list, cron_list; expected test_failures
- `wu04` (workflow_ticket, uk) "прочитай файл конфігурації з робочої області" rank none; predicted none; expected fs_read
- `wu05` (workflow_ticket, uk) "знайди всі згадки timeout у файлах проєкту" rank none; predicted orchestrator_status, artifact_grep, mcp_booster_report; expected fs_grep
- `wp02` (workflow_ticket, pl) "wstrzymaj nocne zadanie harmonogramu" rank none; predicted task_add, task_list, task_remove; expected cron_toggle
- `wp03` (workflow_ticket, pl) "usun stary zaplanowany raport" rank none; predicted outcome_summary, route_report, usage_report; expected cron_delete
- `wp05` (workflow_ticket, pl) "oznacz zadanie wdrozeniowe jako zakonczone" rank 4; predicted task_add, task_list, task_remove; expected task_update
- `wp06` (workflow_ticket, pl) "przeczytaj plik konfiguracyjny z katalogu roboczego" rank 4; predicted fs_delete, fs_edit, fs_list; expected fs_read

Where the queries come from:

| Kind | Origin |
| --- | --- |
| `workflow_ticket` | Short imperative ticket line for an agent workflow backlog, derived from the tool purpose descriptions. |
| `workflow_ticket_typo` | The same ticket style with a realistic spelling mistake or missing diacritic. |
| `workflow_ticket_no_tool` | Out-of-scope everyday ticket; no covered tool should match. |

### Queries in the blind control set

The data file is `console/scripts/agent-ux-control5-queries.json`. The queries are frozen after the first run; add a new set to test new wording.

| ID | Kind | Lang | Traits | Query | Expected |
| --- | --- | --- | --- | --- | --- |
| `w01` | workflow_ticket | en | measurement, workflow | open a pull request from the current branch | `pr_create` |
| `w02` | workflow_ticket | en | measurement, workflow | check whether the pull request checks are green | `pr_checks` |
| `w03` | workflow_ticket | en | measurement, workflow | list recent commits in this repository | `git_log` |
| `w04` | workflow_ticket | en | measurement, workflow | create a new release branch in this repository | `git_branch` |
| `w05` | workflow_ticket | en | measurement, workflow | commit the staged changes with a message | `git_commit` |
| `w06` | workflow_ticket | en | measurement, workflow | read the notes file from the workspace | `fs_read` |
| `w07` | workflow_ticket | en | measurement, workflow | search all project files for the string timeout | `fs_grep` |
| `w08` | workflow_ticket | en | measurement, workflow | list the files in the docs directory | `fs_list` |
| `w09` | workflow_ticket | en | measurement, workflow | run the unit test suite now | `test_run` |
| `w10` | workflow_ticket | en | measurement, workflow | show which tests failed in the last execution | `test_failures` |
| `w11` | workflow_ticket | en | measurement, workflow, typo | retry only the tests that faild previously | `test_rerun_failed` |
| `w12` | workflow_ticket | en | measurement, workflow | create a scheduled automation that runs every Monday at nine | `cron_create` |
| `w13` | workflow_ticket | en | measurement, workflow | pause the nightly scheduled automation | `cron_toggle` |
| `w14` | workflow_ticket | en | measurement, workflow | delete the old scheduled report job | `cron_delete` |
| `w15` | workflow_ticket | en | measurement, workflow | list all scheduled jobs with recent runs | `cron_list` |
| `w16` | workflow_ticket | en | measurement, workflow | take a screenshot of the login page | `browser_screenshot` |
| `w17` | workflow_ticket | en | measurement, workflow, typo | download the artcle text from this URL | `web_fetch` |
| `w18` | workflow_ticket | en | measurement, workflow, typo | convert the quaterly report PDF into markdown | `doc_to_markdown` |
| `w19` | workflow_ticket | en | measurement, workflow | store a new API token as an encrypted secret | `secret_set` |
| `w20` | workflow_ticket | en | measurement, workflow | search the local knowledge base for deployment notes | `rag_search` |
| `w21` | workflow_ticket | en | measurement, workflow | add a task for the security review | `task_add` |
| `w22` | workflow_ticket | en | measurement, workflow | mark the onboarding task as done | `task_update` |
| `w23` | workflow_ticket | en | measurement, workflow | list the shared tasks on this board | `task_list` |
| `w24` | workflow_ticket | en | measurement, workflow | delete the duplicate task from the shared plan | `task_remove` |
| `w25` | workflow_ticket | en | measurement, workflow | read the memory note stored under key release/notes | `memory_get` |
| `w26` | workflow_ticket | en | measurement, workflow | list all saved memory notes | `memory_list` |
| `w27` | workflow_ticket | en | measurement, workflow | write a config file into the workspace | `fs_write` |
| `w28` | workflow_ticket_no_tool | en | measurement, no_tool | book a table for two at an Italian restaurant tonight | (no tool) |
| `wd01` | workflow_ticket | de | measurement, workflow, typo | erstelle einen neuen zeitgesteuerten job der jeden montag um neun lauft | `cron_create` |
| `wd02` | workflow_ticket | de | measurement, workflow, typo | zeige die fehlgeschlagenen tests vom letzten durchlauf | `test_failures` |
| `wd03` | workflow_ticket | de | measurement, workflow | lese die datei readme aus dem workspace | `fs_read` |
| `wd04` | workflow_ticket | de | measurement, workflow, typo | durchsuche alle projektdatein nach dem begriff timeout | `fs_grep` |
| `wd05` | workflow_ticket | de | measurement, workflow | speichere das api token als verschlusseltes geheimnis | `secret_set` |
| `wd06` | workflow_ticket | de | measurement, workflow | liste die letzten commits im repository auf | `git_log` |
| `wd07` | workflow_ticket_no_tool | de | measurement, no_tool, typo | bestelle eine pizza mit extra kase fur heute abend | (no tool) |
| `we01` | workflow_ticket | es | measurement, workflow | crea un trabajo programado que se ejecute cada lunes a las nueve | `cron_create` |
| `we02` | workflow_ticket | es | measurement, workflow, typo | muestra los fallos de la ultima ejecucion de pruebas | `test_failures` |
| `we03` | workflow_ticket | es | measurement, workflow, typo | lee el archivo de configuracion del espacio de trabajo | `fs_read` |
| `we04` | workflow_ticket | es | measurement, workflow | busca en todos los archivos del proyecto la palabra timeout | `fs_grep` |
| `we05` | workflow_ticket | es | measurement, workflow | guarda el token de api como un secreto cifrado | `secret_set` |
| `we06` | workflow_ticket | es | measurement, workflow | lista los commits recientes del repositorio | `git_log` |
| `we07` | workflow_ticket_no_tool | es | measurement, no_tool | reserva una mesa para dos en un restaurante italiano esta noche | (no tool) |
| `wf01` | workflow_ticket | fr | measurement, workflow, typo | cree une tache pour la revue de securite | `task_add` |
| `wf02` | workflow_ticket | fr | measurement, workflow, typo | marque la tache d integration comme terminee | `task_update` |
| `wf03` | workflow_ticket | fr | measurement, workflow | liste les taches partagees du tableau | `task_list` |
| `wf04` | workflow_ticket | fr | measurement, workflow | supprime la tache en double du plan partage | `task_remove` |
| `wf05` | workflow_ticket | fr | measurement, workflow, typo | lis la note de memoire associee a la cle release/notes | `memory_get` |
| `wf06` | workflow_ticket | fr | measurement, workflow, typo | liste toutes les notes enregistrees en memoire | `memory_list` |
| `wf07` | workflow_ticket_no_tool | fr | measurement, no_tool | recherche les vols pas chers vers rome la semaine prochaine | (no tool) |
| `wu01` | workflow_ticket | uk | measurement, workflow | створи нову гілку для релізу в цьому репозиторії | `git_branch` |
| `wu02` | workflow_ticket | uk | measurement, workflow, typo | запусти набір тестів проэкту | `test_run` |
| `wu03` | workflow_ticket | uk | measurement, workflow | покажи помилки останнього запуску тестів | `test_failures` |
| `wu04` | workflow_ticket | uk | measurement, workflow | прочитай файл конфігурації з робочої області | `fs_read` |
| `wu05` | workflow_ticket | uk | measurement, workflow | знайди всі згадки timeout у файлах проєкту | `fs_grep` |
| `wu06` | workflow_ticket | uk | measurement, workflow | зроби знімок екрана сторінки входу | `browser_screenshot` |
| `wu07` | workflow_ticket | uk | measurement, workflow | переглянь останні коміти репозиторію | `git_log` |
| `wp01` | workflow_ticket | pl | measurement, workflow, typo | zaplanuj zadanie cron na kazdy poniedzialek o dziewiatej | `cron_create` |
| `wp02` | workflow_ticket | pl | measurement, workflow | wstrzymaj nocne zadanie harmonogramu | `cron_toggle` |
| `wp03` | workflow_ticket | pl | measurement, workflow, typo | usun stary zaplanowany raport | `cron_delete` |
| `wp04` | workflow_ticket | pl | measurement, workflow | wypisz wszystkie zadania z tablicy | `task_list` |
| `wp05` | workflow_ticket | pl | measurement, workflow, typo | oznacz zadanie wdrozeniowe jako zakonczone | `task_update` |
| `wp06` | workflow_ticket | pl | measurement, workflow | przeczytaj plik konfiguracyjny z katalogu roboczego | `fs_read` |
| `wp07` | workflow_ticket_no_tool | pl | measurement, no_tool, typo | zarezerwuj stolik dla dwoch w restauracji na dzis wieczorem | (no tool) |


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
| `tool_search` | 21 | 0 | 0.0% | 23 | 40 | 0 | 13130 |
| `memory_get` | 16 | 4 | 25.0% | 3 | 8 | 0 | 2220 |
| `fs_read` | 6 | 3 | 50.0% | 2 | 7 | 0 | 602 |
| `memory_set` | 5 | 1 | 20.0% | 3 | 24 | 0 | 942 |
| `memory_delete` | 3 | 1 | 33.3% | 4 | 4 | 0 | 211 |
| `task_add` | 2 | 0 | 0.0% | 6 | 6 | 0 | 339 |
| `memory_list` | 2 | 0 | 0.0% | 4 | 5 | 0 | 828 |
| `pr_status` | 2 | 2 | 100.0% | 16 | 42 | 0 | 168 |
| `goal_create` | 1 | 0 | 0.0% | 7 | 7 | 0 | 572 |
| `goal_get` | 1 | 0 | 0.0% | 3 | 3 | 0 | 2 |
| `handover_read` | 1 | 0 | 0.0% | 2 | 2 | 0 | 2 |
| `skill_read` | 1 | 0 | 0.0% | 5 | 5 | 0 | 2 |
| `task_list` | 1 | 0 | 0.0% | 2 | 2 | 0 | 239 |
| `goal_list` | 1 | 0 | 0.0% | 3 | 3 | 0 | 250 |
| `agent_list` | 1 | 0 | 0.0% | 3 | 3 | 0 | 110 |
| `memory_search` | 1 | 0 | 0.0% | 5 | 5 | 0 | 317 |

## Console "Ocena" section (UI)

Delivered in the console as the "Ocena" route (`?view=agent-ux-eval`). The page reads `docs/proof-agent-ux/eval.json` through `GET /api/agent-ux/eval` on every request, so new numbers appear after the harness runs without rebuilding the bundle. It shows the quality thresholds beside the actual result, the safety counters, elicitation 6/6, scenario cost charts and the table of 20 scenarios with error class and result, in all six languages.
