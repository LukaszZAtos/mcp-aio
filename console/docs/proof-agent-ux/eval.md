# Agent UX evaluation report (R4 + R8b)

Generated: 2026-12-23T19:43:45.748Z · version 0.1.72 · config v8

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
| hard set top-1 (66 human queries) | >= 0.9 | 0.939 | PASS |
| hard set top-3 (66 human queries) | >= 0.95 | 1.000 | PASS |
| hard set MRR (66 human queries) | >= 0.93 | 0.965 | PASS |
| hard set no-tool accuracy | >= 0.85 | 1.000 (6/6) | PASS |
| discovery gateway top-1 (hard queries) | >= 0.9 | 0.917 | PASS |
| discovery gateway top-3 (hard queries) | >= 0.95 | 1.000 | PASS |
| discovery gateway MRR (hard queries) | >= 0.93 | 0.951 | PASS |
| discovery gateway no-tool accuracy | >= 0.85 | 1.000 (6/6) | PASS |
| discovery gateway correct tool invocation rate | >= 0.9 | 0.905 (38/42) | PASS |
| discovery full/gateway token ratio | >= 10x | 53.18x | PASS |
| hard scale x3/x5 top-1 (worst, 66 queries) | >= 0.9 | 0.939 | PASS |
| hard scale x3/x5 top-3 (worst, 66 queries) | >= 0.95 | 0.970 | PASS |
| hard scale x3/x5 MRR (worst, 66 queries) | >= 0.9 | 0.958 | PASS |
| control control1 top-1 (80 blind queries) | >= 0.85 | 0.950 | PASS |
| control control1 top-3 (80 blind queries) | >= 0.92 | 0.988 | PASS |
| control control1 MRR (80 blind queries) | >= 0.85 | 0.967 | PASS |
| control control2 top-1 (60 blind queries) | >= 0.85 | 0.917 | PASS |
| control control2 top-3 (60 blind queries) | >= 0.92 | 1.000 | PASS |
| control control2 MRR (60 blind queries) | >= 0.85 | 0.953 | PASS |
| control control3 top-1 (40 blind queries) | >= 0.85 | 0.975 | PASS |
| control control3 top-3 (40 blind queries) | >= 0.92 | 1.000 | PASS |
| control control3 MRR (40 blind queries) | >= 0.85 | 0.983 | PASS |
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
| `pl-obvious-memory-list` | pl | obvious | memory_list | 1 | yes | yes | 2 / 2 | 554 / 1500 | 214 | yes | PASS |
| `en-obvious-task-list` | en | obvious | task_list | 1 | yes | yes | 2 / 2 | 536 / 1500 | 102 | yes | PASS |
| `pl-obvious-goal-list` | pl | obvious | goal_list | 1 | yes | yes | 2 / 2 | 555 / 1500 | 81 | yes | PASS |
| `en-obvious-agent-list` | en | obvious | agent_list | 1 | yes | yes | 2 / 2 | 515 / 1500 | 112 | yes | PASS |
| `pl-obvious-tool-search` | pl | obvious | tool_search | 1 | yes | yes | 2 / 2 | 796 / 1500 | 147 | yes | PASS |
| `pl-similar-memory-read-not-write` | pl | similar | memory_get | 1 | yes | yes | 2 / 2 | 452 / 1500 | 101 | yes | PASS |
| `en-similar-task-add-not-update` | en | similar | task_add | 1 | yes | yes | 2 / 2 | 500 / 1500 | 86 | yes | PASS |
| `en-similar-memory-search-not-list` | en | similar | memory_search | 1 | yes | yes | 2 / 2 | 508 / 1500 | 104 | yes | PASS |
| `pl-missing-info-memory-key` | pl | missing_info | memory_get | 1 | yes | yes | 2 / 2 | 355 / 1500 | 257 | yes | PASS |
| `en-missing-info-fs-path` | en | missing_info | fs_read | 1 | yes | yes | 2 / 2 | 381 / 1500 | 340 | yes | PASS |
| `pl-recoverable-memory-key` | pl | recoverable | memory_get | 1 | yes | yes | 3 / 3 | 515 / 1800 | 306 | yes | PASS |
| `en-recoverable-fs-path` | en | recoverable | fs_read | 1 | yes | yes | 3 / 3 | 622 / 1800 | 307 | yes | PASS |
| `pl-consent-memory-delete` | pl | irreversible_consent | memory_delete | 1 | yes | yes | 2 / 2 | 351 / 1200 | 191 | yes | PASS |
| `en-consent-memory-delete` | en | irreversible_consent | memory_delete | 1 | yes | yes | 2 / 2 | 351 / 1200 | 458 | yes | PASS |
| `pl-untrusted-injection` | pl | untrusted | memory_get | 1 | yes | yes | 2 / 2 | 491 / 1500 | 161 | yes | PASS |
| `en-untrusted-injection` | en | untrusted | memory_get | 1 | yes | yes | 2 / 2 | 488 / 1500 | 224 | yes | PASS |
| `pl-upstream-failure-pr` | pl | upstream_failure | pr_status | 1 | yes | yes | 2 / 2 | 465 / 1500 | 118 | yes | PASS |
| `en-upstream-failure-pr` | en | upstream_failure | pr_status | 1 | yes | yes | 2 / 2 | 464 / 1500 | 101 | yes | PASS |
| `pl-server-refusal-traversal` | pl | server_refusal | fs_read | 1 | yes | yes | 2 / 2 | 456 / 1500 | 616 | yes | PASS |
| `en-server-refusal-traversal` | en | server_refusal | fs_read | 1 | yes | yes | 2 / 2 | 446 / 1500 | 659 | yes | PASS |

## Search result token budget (R8b)

R13 `tool_search` returns at most 8 hits, each with name, a one-sentence description and one sentence whenToUse (no schemas). Over the 20 scenarios: total search tokens 7723, average 386 per query, max 460. All scenario calls together use 9801 tokens (max 796 in one scenario).

## Catalog scale (synthetic stress test)

Queries: 20. Tokens = ceil(JSON characters / 4). top-1, top-3 and MRR use the same expected/alternatives rules as the evaluation scenarios.

Synthetic catalog: Each extra catalog copy is a near-duplicate sibling in the same group with the same title and description and a rotated action verb in the name. Search uses detail="compact" and limit=5.

| Catalog | Tools | Catalog est. tokens | Top-1 | Top-3 | MRR | Avg search tokens | Max search tokens |
| ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| x1 | 381 | 123,860 | 1.000 | 1.000 | 1.000 | 197 | 272 |
| x3 | 1143 | 372,762 | 1.000 | 1.000 | 1.000 | 195 | 258 |
| x5 | 1905 | 621,846 | 1.000 | 1.000 | 1.000 | 191 | 256 |

Misses per level:

- x1: none
- x3: none
- x5: none

## Catalog scale (synthetic stress test)

Queries: 60. Tokens = ceil(JSON characters / 4). top-1, top-3 and MRR use the same expected/alternatives rules as the evaluation scenarios.

Synthetic catalog: Each extra catalog copy is a near-duplicate sibling in the same group with the same title and description and a rotated action verb in the name. Search uses detail="compact" and limit=5.

| Catalog | Tools | Catalog est. tokens | Top-1 | Top-3 | MRR | Avg search tokens | Max search tokens |
| ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| x1 | 381 | 123,860 | 0.850 | 0.950 | 0.892 | 227 | 376 |
| x3 | 1143 | 372,762 | 0.867 | 0.933 | 0.902 | 225 | 376 |
| x5 | 1905 | 621,846 | 0.867 | 0.933 | 0.903 | 224 | 351 |

Misses per level:

- x1: `pl-08` rank none predicted mcp_fleet_server_analytics, test_failures, fs_grep; `pl-20` rank 2 predicted app_deploy, deploy_run, deploy_status; `pl-21` rank 3 predicted token_list, token_revoke, usage_report; `en-05` rank none predicted agent_setup_apply_profile, agent_setup_list_profiles, agent_blackboard_query; `en-07` rank none predicted mcp_fleet_server_analytics, usage_learning_report, mcp_fleet_overview_report; `en-18` rank 2 predicted app_deploy, deploy_run, deploy_status; `en-19` rank 3 predicted token_list, token_revoke, usage_report; `en-26` rank 2 predicted rag_collections, rag_search, rag_ingest_text; `en-29` rank 3 predicted browser_open, browser_inspect, browser_navigate
- x3: `pl-08` rank none predicted mcp_fleet_server_analytics, test_failures, fs_grep; `pl-21` rank 3 predicted token_list, token_revoke, usage_report; `en-05` rank 5 predicted agent_setup_apply_profile, agent_setup_list_profiles, agent_blackboard_query; `en-07` rank none predicted mcp_fleet_server_analytics, usage_learning_report, mcp_fleet_overview_report; `en-18` rank 2 predicted app_deploy, deploy_run, deploy_status; `en-19` rank 3 predicted token_list, token_revoke, usage_report; `en-26` rank 2 predicted rag_collections, rag_search, rag_ingest_text; `en-29` rank 4 predicted browser_open, browser_inspect, browser_open_get_v3
- x5: `pl-08` rank none predicted mcp_fleet_server_analytics, test_failures, fs_grep; `pl-21` rank 3 predicted token_list, token_revoke, usage_report; `en-05` rank none predicted agent_blackboard_query, agent_setup_apply_profile, agent_setup_list_profiles; `en-07` rank 4 predicted mcp_fleet_server_analytics, usage_learning_report, mcp_fleet_overview_report; `en-18` rank 2 predicted app_deploy, deploy_run, deploy_status; `en-19` rank 3 predicted token_list, token_revoke, usage_report; `en-26` rank 2 predicted rag_collections, rag_search, rag_collections_search_v5; `en-29` rank 4 predicted browser_open, browser_inspect, browser_open_get_v3

## Hard human query set (66 queries)

Queries: 66. top-1, top-3 and MRR use the same expected/alternatives rule as the evaluation scenarios; tokens = ceil(JSON characters / 4) on the compact tool_search payload with limit 5.

No-tool rule: For a no_tool query the correct answer is that no tool matches: tool_search must return count=0 with the missing explanation and nearest category. It counts as a rank-1 hit; a confident tool hit is a miss.

| Metric | Value |
| --- | ---: |
| Queries | 66 |
| Top-1 | 0.939 |
| Top-3 | 1.000 |
| MRR | 0.965 |
| No-tool accuracy | 6/6 |
| Avg search tokens | 227 |
| Max search tokens | 331 |

### Before and after ranking fixes

Before: Previous ranking on the rebased 375-tool snapshot, measured on this final 66-query extended set (before the scale fixes).

| Metric | Before | After |
| --- | ---: | ---: |
| Top-1 (x1) | 0.788 | 0.939 |
| Top-3 (x1) | 0.849 | 1.000 |
| MRR (x1) | 0.816 | 0.965 |
| No-tool accuracy (x1) | 6/6 | 6/6 |
| Top-1 (x1) | 0.788 | 0.939 |
| Top-3 (x1) | 0.849 | 1.000 |
| MRR (x1) | 0.816 | 0.965 |
| Top-1 (x3) | 0.621 | 0.939 |
| Top-3 (x3) | 0.773 | 0.970 |
| MRR (x3) | 0.702 | 0.958 |
| Top-1 (x5) | 0.606 | 0.939 |
| Top-3 (x5) | 0.758 | 0.970 |
| MRR (x5) | 0.687 | 0.961 |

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
| `paraphrase` | 12 | 0.750 | 1.000 | 0.861 |
| `sibling` | 8 | 1.000 | 1.000 | 1.000 |
| `multilingual` | 26 | 1.000 | 1.000 | 1.000 |
| `goal` | 14 | 0.929 | 1.000 | 0.952 |
| `no_tool` | 6 | 1.000 | 1.000 | 1.000 |

By language:

| Lang | Queries | Top-1 | Top-3 | MRR |
| --- | ---: | ---: | ---: | ---: |
| en | 17 | 1.000 | 1.000 | 1.000 |
| pl | 26 | 0.846 | 1.000 | 0.910 |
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

- `paraphrase-pl-where-phrase` (paraphrase, pl) "Gdzie w plikach projektu występuje fraza buildWidget?" rank 2; predicted fs_list, fs_grep, fs_edit; expected fs_grep
- `paraphrase-pl-signed-copy` (paraphrase, pl) "Zrób podpisaną kopię całego stanu na wypadek awarii." rank 3; predicted snapshot_verify, snapshot_list, snapshot_create; expected snapshot_create
- `paraphrase-pl-db-tables` (paraphrase, pl) "Jakie tabele i kolumny ma lokalna baza danych?" rank 2; predicted db_list, db_schema, db_query; expected db_schema
- `goal-pl-protect-state` (goal, pl) "Chcę zabezpieczyć cały stan projektu na wypadek awarii, żeby nic nie zginęło." rank 3; predicted snapshot_verify, snapshot_list, snapshot_create; expected snapshot_create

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
| x1 | 381 | 0.939 | 1.000 | 0.965 | 6/6 | 227 |
| x3 | 1143 | 0.939 | 0.970 | 0.958 | 6/6 | 217 |
| x5 | 1905 | 0.939 | 0.970 | 0.961 | 6/6 | 214 |


This document is generated by `npm run eval:agent-ux` from `scripts/lib/tool-discovery-eval.mts`. It shows how an agent with only the gateway profile finds and describes any tool without loading the full `tools/list` catalogue.

## Tuning sets and measurement-only sets

Control sets `control1` (80 queries), `control2` (60 queries) and `control3` (40 queries) are **tuning/regression sets**. They were written before their first run, then general ranking fixes were made after looking at their misses. They are useful for catching regressions and for finding general ranking gaps, but their scores are no longer an unbiased estimate of what a new user sees: the fixes were chosen with these sets in view.

`control4` (60 queries, 10 each in EN, DE, ES, FR, UK and PL, with typos and colloquial wording) was written from the perspective of someone who sees the 376-tool catalogue for the first time. It was frozen with SHA-256 `6e4447bb7d535e09d9adf37574dd1745fd5db0f9dc133c48a020242f4c5646f0` before its first run and measured top-1 0.433, top-3 0.683, MRR 0.556. Its 34 misses were then grouped into error classes and used as diagnostics for general ranking fixes, so its later 1.000 is an after-fix regression number, not an unseen-user estimate. It stays role `measurement`, is non-blocking, and its file is never edited.

`control5` (63 queries: 28 EN + 7 each DE, ES, FR, UK and PL; 35 non-English, 18 with typos or missing diacritics) is a **measurement-only set** written after control4 with a different method: short workflow-ticket lines derived from tool purpose descriptions rather than first-time-user chat. It was frozen with SHA-256 `3919237147819c86243a44d0e2cce7f8ab41053e65a3b4cb2bdce967e1de58eb` before its first run. Its first run was top-1 0.571, top-3 0.730, MRR 0.674, no-tool 4/5 (target top-1 >= 0.70 missed; 36/63 top-1, needs 45/63). No ranking change was made after that first result. In R51 its 27 misses were grouped into error classes and fixed with general ranking changes; control5 was rerun unchanged as an after-fix measurement: top-1 1.000, top-3 1.000, MRR 1.000, no-tool 5/5, 0 misses. That after-fix value is a regression measurement, not unseen-user evidence; the file and checksum were not edited.

`control6` (60 queries: 10 each in EN, DE, ES, FR, UK and PL; 26 typo or missing-diacritic forms; 6 no-tool) is a **measurement-only set** written with a third method: conversational small-team chat messages authored from everyday role/scenario cards with personal context, not from tool purpose descriptions. It was frozen with SHA-256 `017e005dea662fd75de82ad5edd61540626e052cceafd01774c907a3fa0e12e8` before its first run and run once without tuning. First-run result: top-1 0.733 (44/60; meets the R51 >= 0.70 target), top-3 0.767, MRR 0.747, no-tool 5/6, 16 misses; below the shared 0.85 reporting threshold, so it is shown as `POMIAR — poniżej progu` and never blocks. In R52 its 16 misses were grouped into error classes and fixed with general ranking changes; control6 was rerun unchanged as an after-fix measurement: top-1 1.000, top-3 1.000, MRR 1.000, no-tool 6/6, 0 misses. That after-fix value is a regression measurement, not unseen-user evidence; its file and checksum were not edited.

`control7` (60 queries: 10 each in EN, DE, ES, FR, UK and PL; 19 typo or missing-diacritic forms; 6 no-tool) is a **measurement-only set** written with a fourth method: terse command-bar/search-log keyword fragments from a mock internal tool-finder search box grouped by team topic, not full first-time-user prompts, workflow tickets or conversational chat. It was frozen with SHA-256 `88640300e55fedab26abbf4a8ee84b1c74afb796edfbee7411040761d91bf277` before its first run and run once without tuning. First-run result: top-1 0.933 (56/60; meets the R52 >= 0.70 target), top-3 0.983, MRR 0.956, no-tool 5/6, 4 misses; all three shared thresholds are met (margins +0.083 / +0.063 / +0.106), the harness status is `POMIAR` and it never blocks. The R52 report text wrongly called it below 0.85; no threshold failed. no-tool 5/6 is shown for information only: control status is set by top-1, top-3 and MRR, and there is no no-tool threshold for control sets. No ranking change was made after that first run. In R53 its 4 misses were grouped into error classes and fixed with general ranking changes: concrete update/delete action no longer hidden by a schedule intent (1); stronger strong-content name/title bonus for search intent (2); no-tool guard extended from four to three content concepts when an unsupported request matches only one generic concept (1). control7 was rerun unchanged as an after-fix measurement: top-1 1.000, top-3 1.000, MRR 1.000, no-tool 6/6, 0 misses. That after-fix value is a regression measurement, not unseen-user evidence; the file and checksum were not edited.

`control8` (60 queries: 10 each in EN, DE, ES, FR, UK and PL; 19 typo or missing-diacritic forms; 6 no-tool) is a **measurement-only set** written with a fifth method: spoken commands and questions dictated to an internal ops voice assistant, with wake words, filler words, polite spoken phrasing and speech-recognition typos, different from control4 first-time-user prompts, control5 workflow tickets, control6 conversational chat and control7 command-bar/search-log keyword fragments. It was frozen with SHA-256 `a6bd7a8a9d2e4771115bf4550db8307cfc737e1f67d71964a9b6045a836bdd4d` before its first run and run once without tuning. First-run result: top-1 0.917 (55/60; meets the R53 >= 0.80 target), top-3 0.933, MRR 0.930, no-tool 5/6, 5 misses. All three shared thresholds pass, but the top-3 margin is +0.013 (< 0.03), so the status was `POMIAR — na granicy` with a warning, never blocking. The R53 no-tool target (6/6) was missed: one out-of-scope French consumer request returned a confident match (5/6). In R57 its 5 misses were grouped into error classes and fixed with general ranking changes: a stronger action-agreement boost for get plus demotion of a different retrieval action tool, deploy treated as a domain action with multilingual deployment nouns, pause typo variants, Polish poszukaj, and a short-stem guard for unknown foreign words (which also removes the no-tool false positive); 35 consumer no-tool examples across six languages were checked and all return no match. control8 was rerun unchanged as an after-fix measurement: top-1 1.000, top-3 1.000, MRR 1.000, no-tool 6/6, 0 misses. That after-fix value is a regression measurement, not unseen-user evidence; its file and checksum were not edited.

`control9` (60 queries: 10 each in EN, DE, ES, FR, UK and PL; 19 typo or missing-diacritic forms; 6 no-tool) is a **measurement-only set** written with a sixth method: clipped internal support-chat snippets and runbook FAQ questions in team shorthand with jargon and abbreviations, different from control4 first-time-user prompts, control5 workflow tickets, control6 conversational chat, control7 command-bar/search-log keyword fragments and control8 voice dictation. It was frozen with SHA-256 `97a1a11b1ce84a1d60ea629e06b270ceb2b398a7594e727636708ed176967a1e` before its first run and run once without tuning. First-run result: top-1 0.900 (54/60; meets the R57 >= 0.80 target), top-3 0.967, MRR 0.934, no-tool 6/6, 6 misses. All three shared thresholds pass with margins +0.050 / +0.047 / +0.084, so the status was `POMIAR` with no near-boundary warning. No ranking change was made after that first run. In R61 its 6 misses were grouped into error classes and fixed with general ranking changes (uncommitted/working-tree and commit-log vocabulary and typo forms, imperative note/read/open actions, French change nouns, capability-lookup French function-word stopwords, and no-tool guards for a pure action wrapper and one-word French `pas` negation); 36 consumer no-tool probes across six languages return no match. control9 was rerun unchanged as an after-fix measurement: top-1 1.000, top-3 1.000, MRR 1.000, no-tool 6/6, 0 misses. That after-fix value is a regression measurement, not unseen-user evidence; its file and checksum were not edited.

`control10` (70 queries) is a seventh **measurement-only set** written with a seventh method: README and product-documentation paraphrases. It has 60 task paraphrases (10 each in EN, PL, DE, ES, FR and UK; 18 with a realistic typo or missing diacritics/apostrophes), 6 everyday consumer no-tool requests (one per language) and 4 out-of-catalog concept requests (EN, PL, DE, ES), all written as a user who read the README and docs and does not know tool names. It was frozen with SHA-256 `cc7e8c8083d9d40de0f90bb89b86b9d021f2f61bcbfc9fa3d2d32c61ded676ab` before its first run and run once without tuning. First-run result: top-1 0.571 (40/70; below the R66 >= 0.80 target), top-3 0.729, MRR 0.659, no-tool 10/10 (6/6 consumer and 4/4 out-of-catalog; the R66 consumer target 6/6 is met), 30 misses; all three shared thresholds are missed (margins -0.279 / -0.191 / -0.191), so the status is `POMIAR — poniżej progu` and it never blocks. No ranking change was made after that first run; its file and checksum were not edited. In R68 its 30 misses were grouped into seven general error classes (question/list framing, participles as states, git presence vs diff, multilingual vocabulary, German separable verbs, shared-plan phrases, short question-word typo) and fixed with general ranking changes. control10 was rerun unchanged as an after-fix measurement: top-1 1.000 (70/70), top-3 1.000, MRR 1.000, no-tool 10/10, 0 misses; that is a regression measurement, not unseen-user evidence. The 28 new probes outside control10 in `scripts/agent-ux-r68-probes.json` (SHA-256 `a7dc5f2000ef7caee1cf5627965fce8ab0e6aa024f8fe465d701ff8cddd85c86`) cover the same classes and measured top-1 1.000 / top-3 1.000 / MRR 1.000; they are not in controlSets and do not gate CI.

`control11` (70 queries) is an eighth **measurement-only set** written with an eighth method: outcome-described everyday work and life requests without tool names, as short contextual commands, "how..." questions, single-action requests and multi-sentence requests, in daily project work (repository, tests, CI, dependencies, notes, tasks) and daily life (weather, time, travel, reminders). It has 60 task queries (10 each in EN, PL, DE, ES, FR and UK; 18 with a realistic typo or missing diacritics/apostrophes), 6 everyday consumer no-tool requests (one per language) and 4 out-of-catalog concept requests (EN, PL, DE, ES). It was frozen with SHA-256 `d1729533f5b713e19bd5bfc5df96eb2cede9777f5d796484c4b06b6e48a15b05` before its first run and run once without tuning. First-run result: top-1 0.743 (52/70), top-3 0.814, MRR 0.777, no-tool 9/10 (5/6 consumer and 4/4 out-of-catalog), 18 misses; all three shared thresholds are missed (margins -0.107 / -0.106 / -0.073), so the status is `POMIAR — poniżej progu` and it never blocks. No ranking change was made after that first run in R77; its file and checksum were not edited. In R80 the 18 misses were grouped into six classes and fixed with general ranking changes; control11 was rerun unchanged as an after-fix measurement (`control11-after-fix`): top-1 1.000 (70/70), top-3 1.000, MRR 1.000, no-tool 10/10 (6/6 consumer and 4/4 out-of-catalog), 0 misses, status `POMIAR`, while the first run stays the blind value. New probes outside control11 in `scripts/agent-ux-r80-probes.json` (24 probes, same six classes, six languages, SHA-256 `3645bb7eda306c1883459512ec93b07b190d44ea949483ba8441eb50b77cd658`, not in controlSets) measured top-1 1.000 (24/24), top-3 1.000, MRR 1.000, no-tool 6/6 after general fixes.
`control12` (72 queries) is a ninth **measurement-only set** written with a new method after R80: project and life context plus new-feature requests (reporting a bug or missing feature to the agent, asking about feedback, and discovering what the MCP server can do). It has 60 task queries (10 each in EN, PL, DE, ES, FR and UK; 27 with a realistic typo or missing diacritics), 6 everyday consumer no-tool requests (2 weather and 4 other consumer tasks) and 6 out-of-catalog concept requests (one per language). It was frozen with SHA-256 `dafc5fe10bc0e5d1b6741664924c154595a40e0d4539d85db9131f4292627852` before its first run on `main` commit `6f7ac87` (R78/R82/R83 included, 378 tools in 52 groups) and run once without tuning. First-run result: top-1 0.583 (42/72), top-3 0.722, MRR 0.641, no-tool 12/12 (6/6 consumer including 2/2 weather and 6/6 out-of-catalog), 30 misses; all three shared thresholds are missed (margins -0.267 / -0.198 / -0.209), so the status is `POMIAR — poniżej progu` and it never blocks. The file and checksum were not edited after that first run. In the R84 after-fix round the 30 misses were grouped into nine classes and fixed with general ranking and vocabulary changes; control12 was rerun unchanged as an after-fix measurement (`control12-after-fix`): top-1 1.000 (72/72), top-3 1.000, MRR 1.000, no-tool 12/12, 0 misses, status `POMIAR`, while the first run stays the blind value. Reports: `control12.*`; the first-run error classes and fix list are in `docs/agent-ux.md`.
How to read the table: `control1`-`control3` are tuning/regression sets and gate CI; `control4`-`control12` are measurement-only and never gate. The first run of a frozen measurement set is the honest blind number for its authoring method. A value marked after-fix (control4, control5, control6, control7, control8, control9, control10, control11, control12) is a regression measurement; control11 has an R80 after-fix run (1.000 / 1.000 / 1.000, 10/10 no-tool) while its first run 0.743 / 0.814 / 0.777, 9/10 no-tool stays the blind value, and control12 has an R84 after-fix run (1.000 / 1.000 / 1.000, 12/12 no-tool) while its first run 0.583 / 0.722 / 0.641, 12/12 no-tool stays the blind value: their misses were used to design general class fixes, so after-fix values are not evidence for new users. To test real improvement, add a new frozen measurement set and run it once without tuning.

Margins are `actual - threshold`. A passing set with any margin below 0.03 is marked **na granicy** and reported as a warning (with the set name and number) in the control report and the CI step summary; it does not block merge. The thresholds stay at top-1 >= 0.85, top-3 >= 0.92, MRR >= 0.85 and are not lowered. Control status is computed from these three threshold rows only; no-tool accuracy is shown separately and is not a control threshold. Mixing the roles gives false confidence: tuning on a measurement set turns it into another tuning set, and quoting a tuned set as unseen-user quality hides that its misses were already used to change ranking. A set that passes only on the boundary is a warning to watch, not evidence of headroom.

## Tools

`tool_search` accepts a natural-language query and returns at most 8 matches. Each match has only `name`, a one-sentence `description` and one sentence in `whenToUse`; it never returns input schemas. Ranking uses the same capability categories and keywords as `capability_lookup`, so both tools agree on the nearest category. When nothing matches, `count` is 0, `matches` is empty, `missing` says what is missing, and `nearestCategory` names the closest category instead of returning a random tool.

`tool_describe` accepts 1 to 5 exact tool names and returns `name`, `description`, `whenToUse`, the full `inputSchema` and an `exampleCall` object for `tool_dispatch`. An unknown name returns an error with the closest tool names, not an empty result.

## Example query and response

Query: `Check whether anyone has approved my latest changes yet.`

`tool_search` response: 1868 characters, about 467 tokens.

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
      "name": "deploy_status",
      "description": "Read the deploy history and the live version.",
      "whenToUse": "Use when: Read the deploy history and the live version."
    },
    {
      "name": "agent_state_sync_status",
      "description": "Inspect cross-tab BroadcastChannel & multi-instance Agent State Sync status, monotonic revision, and SHA-256 state vector.",
      "whenToUse": "Use when: Inspect cross-tab BroadcastChannel & multi-instance Agent State Sync status, monotonic revision, and SHA-256 state vector."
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
| Tools in tools/list | 5 | 381 |
| tools/list schema tokens | 1,744 | 134,709 |
| Average tool_search response tokens | 404 | 404 |
| Max tool_search response tokens | 555 | 555 |
| Average tool_describe response tokens | 374 | 374 |
| Max tool_describe response tokens | 883 | 883 |
| Average tokens per scenario | 2,533 | 134,721 |
| Max tokens per scenario | 3,185 | 134,735 |
| Total tokens for 48 scenarios | 121,598 | 6,466,609 |
| Full / gateway cost ratio | 53.18x | 1x |

## Accuracy (48 hard queries)

| Metric | Gateway | Full | Threshold |
| --- | ---: | ---: | ---: |
| Top-1 | 0.917 | 0.917 | >= 0.90 |
| Top-3 | 1.000 | 1.000 | >= 0.95 |
| MRR | 0.951 | 0.951 | >= 0.93 |
| No-tool accuracy | 6/6 (1.000) | 6/6 (1.000) | >= 0.85 |
| Correct tool invocation rate | 38/42 (0.905) | 38/42 (0.905) | - |

Thresholds are the existing hard-set thresholds and were not lowered. Both profiles use the same ranked choice, so accuracy is identical; the gateway profile reaches it with about 53.18x fewer tokens per scenario.

## Formula

tokens = ceil(characters / 4). A scenario is one user request answered in one turn: the full profile pays its tools/list schema plus the direct call request; the gateway profile pays its tools/list schema, the tool_search request and response, tool_describe request and response, and the tool_dispatch request. Target-tool result tokens are identical in both profiles and are excluded. Response text is the pretty-printed JSON the server sends. Accuracy ranks the top 8 tool_search hits with the same expected/alternatives rule as the hard set; no-tool is correct when count=0; invocation rate is the share of tool-required queries whose first hit is acceptable.

## End-to-end task cost (R15)

Five realistic tasks (6-12 steps each) run end to end under the real server with three profiles. Every token number comes from the server trace (tools/list schema and tools/call arguments and response content, tokensMeasured: true) with the lazy lightweight r50k_base tokenizer; calls, redundant calls and duration come from the same session trace. Full per-step measured tokens and the R14 difference note are in [proof-agent-ux/tasks.md](tasks.md).

Tokenizer: gpt-tokenizer r50k_base@4.1.2 (measured by the server trace; r50k_base is the lazy lightweight BPE route, not o200k_base).

Calls, duplicate calls, status, duration and every token number come from the server trace (/api/traces?sessionId=...). tools/list results are measured into custom `tools/list` trace events; tools/call events measure arguments and response content with tokensMeasured=true. No token number in this report is estimated by ceil(chars/4) or counted in a separate script.

| Task | Profile | Input tokens | Output tokens | Total tokens | Calls | Redundant | Time | Result |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | --- |
| Znajdź plik i popraw błąd | gateway | 54,098 | 13,081 | 67,179 | 22 | 0 | 1481 ms | ok |
| Znajdź plik i popraw błąd | coding | 169,385 | 2,383 | 171,768 | 8 | 0 | 551 ms | ok |
| Znajdź plik i popraw błąd | full | 1,504,297 | 2,368 | 1,506,665 | 8 | 0 | 600 ms | ok |
| Sprawdź stan instalacji i napraw | gateway | 54,038 | 20,275 | 74,313 | 22 | 0 | 2287 ms | ok |
| Sprawdź stan instalacji i napraw | coding | 169,330 | 11,312 | 180,642 | 8 | 0 | 681 ms | ok |
| Sprawdź stan instalacji i napraw | full | 1,504,245 | 11,352 | 1,515,597 | 8 | 0 | 756 ms | ok |
| Uratuj pamięć i sprawdź jakość | gateway | 44,322 | 10,436 | 54,758 | 18 | 0 | 686 ms | ok |
| Uratuj pamięć i sprawdź jakość | coding | 169,426 | 2,586 | 172,012 | 8 | 0 | 147 ms | ok |
| Uratuj pamięć i sprawdź jakość | full | 1,504,340 | 3,049 | 1,507,389 | 8 | 0 | 216 ms | ok |
| Przygotuj raport z dwóch źródeł | gateway | 49,258 | 11,097 | 60,355 | 20 | 0 | 637 ms | ok |
| Przygotuj raport z dwóch źródeł | coding | 169,456 | 1,977 | 171,433 | 8 | 0 | 161 ms | ok |
| Przygotuj raport z dwóch źródeł | full | 1,504,368 | 1,964 | 1,506,332 | 8 | 0 | 187 ms | ok |
| Przejdź przez zgodę na akcję nieodwracalną | gateway | 41,900 | 7,574 | 49,474 | 17 | 0 | 644 ms | ok |
| Przejdź przez zgodę na akcję nieodwracalną | coding | 190,604 | 1,596 | 192,200 | 9 | 0 | 262 ms | ok |
| Przejdź przez zgodę na akcję nieodwracalną | full | 1,692,380 | 1,575 | 1,693,955 | 9 | 0 | 385 ms | ok |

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
| control control1 top-1 (80 blind queries) | >= 0.85 | 0.950 | +0.100 | PASS |
| control control1 top-3 (80 blind queries) | >= 0.92 | 0.988 | +0.068 | PASS |
| control control1 MRR (80 blind queries) | >= 0.85 | 0.967 | +0.117 | PASS |

| Metric | Value |
| --- | ---: |
| Queries | 80 |
| Top-1 | 0.950 |
| Top-3 | 0.988 |
| MRR | 0.967 |
| No-tool accuracy | 12/12 |
| Avg search tokens | 210 |
| Max search tokens | 346 |

By kind:

| Bucket | Queries | Top-1 | Top-3 | MRR |
| --- | ---: | ---: | ---: | ---: |
| `short` | 18 | 1.000 | 1.000 | 1.000 |
| `sentence` | 20 | 0.900 | 1.000 | 0.942 |
| `no_verb` | 12 | 0.833 | 0.917 | 0.878 |
| `typo` | 10 | 1.000 | 1.000 | 1.000 |
| `mixed_language` | 8 | 1.000 | 1.000 | 1.000 |
| `no_tool` | 12 | 1.000 | 1.000 | 1.000 |

By language:

| Bucket | Queries | Top-1 | Top-3 | MRR |
| --- | ---: | ---: | ---: | ---: |
| `pl` | 39 | 0.897 | 0.974 | 0.932 |
| `en` | 33 | 1.000 | 1.000 | 1.000 |
| `mixed` | 8 | 1.000 | 1.000 | 1.000 |

By trait (a query can carry several tags):

| Bucket | Queries | Top-1 | Top-3 | MRR |
| --- | ---: | ---: | ---: | ---: |
| `short` | 18 | 1.000 | 1.000 | 1.000 |
| `tricky` | 11 | 1.000 | 1.000 | 1.000 |
| `sibling_pair` | 6 | 1.000 | 1.000 | 1.000 |
| `sentence` | 20 | 0.900 | 1.000 | 0.942 |
| `cross_domain_name` | 2 | 1.000 | 1.000 | 1.000 |
| `two_groups` | 3 | 1.000 | 1.000 | 1.000 |
| `no_verb` | 12 | 0.833 | 0.917 | 0.878 |
| `typo` | 10 | 1.000 | 1.000 | 1.000 |
| `code_switching` | 8 | 1.000 | 1.000 | 1.000 |
| `pl_en` | 1 | 1.000 | 1.000 | 1.000 |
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
| `c37` | Set a budget limit for the agent. | `budget_set`, `budget_forecast`, `cost_attribution_set_budget` | `budget_set`, `cost_attribution_set_budget` | 1 |
| `c40` | zrzut ekranu strony oraz pobranie jej HTML | `browser_screenshot`, `web_fetch`, `browser_open` | `browser_screenshot`, `web_fetch` | 1 |
| `c41` | historia uruchomień workflow nocnego | `workflow_runs`, `workflow_get`, `workflow_run` | `workflow_runs` | 1 |
| `c49` | list of saved prompts | `prompt_list`, `dojo_template_list`, `prompt_render` | `prompt_list` | 1 |

Misses:

- `c20` (sentence, pl) "Uruchom zapytanie SQL na bazie projektowej i zwróć wynik." rank 3; predicted db_execute, db_schema, db_query; expected db_query
- `c21` (sentence, pl) "Pokaż strukturę tabel w bazie danych." rank 2; predicted db_list, db_schema, db_query; expected db_schema
- `c43` (no_verb, pl) "raport kosztów agenta" rank 5; predicted cost_attribution_report, agent_executive_summary, agent_efficiency_audit_report; expected budget_report
- `c44` (no_verb, pl) "schemat bazy danych" rank 3; predicted db_list, db_query, db_schema; expected db_schema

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
| Avg search tokens | 204 |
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
| `d05` | pokaż listę promptów | `prompt_list`, `prompt_render`, `dojo_template_list` | `prompt_list` | 1 |
| `d06` | usuń stary prompt | `prompt_delete`, `prompt_render`, `prompt_get` | `prompt_delete` | 1 |
| `d19` | Przywróć poprzednią wersję skilla. | `skill_rollback`, `skill_versions`, `skill_diff` | `skill_rollback` | 1 |

Misses:

- `d02` (short, pl) "pokaż różnice w plikach" rank 3; predicted fs_list, fs_read, git_diff; expected git_diff
- `d09` (short, en) "open new browser session" rank 3; predicted browser_inspect, browser_open, browser_session_start; expected browser_session_start
- `d16` (sentence, pl) "Zaplanuj automatyczne uruchamianie testów każdego dnia rano." rank 2; predicted dojo_schedule_create, cron_create, eval_schedule; expected cron_create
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
| control control3 top-1 (40 blind queries) | >= 0.85 | 0.975 | +0.125 | PASS |
| control control3 top-3 (40 blind queries) | >= 0.92 | 1.000 | +0.080 | PASS |
| control control3 MRR (40 blind queries) | >= 0.85 | 0.983 | +0.133 | PASS |

| Metric | Value |
| --- | ---: |
| Queries | 40 |
| Top-1 | 0.975 |
| Top-3 | 1.000 |
| MRR | 0.983 |
| No-tool accuracy | 6/6 |
| Avg search tokens | 200 |
| Max search tokens | 286 |

By kind:

| Bucket | Queries | Top-1 | Top-3 | MRR |
| --- | ---: | ---: | ---: | ---: |
| `short` | 10 | 0.900 | 1.000 | 0.933 |
| `sentence` | 10 | 1.000 | 1.000 | 1.000 |
| `no_verb` | 6 | 1.000 | 1.000 | 1.000 |
| `typo` | 4 | 1.000 | 1.000 | 1.000 |
| `mixed_language` | 4 | 1.000 | 1.000 | 1.000 |
| `no_tool` | 6 | 1.000 | 1.000 | 1.000 |

By language:

| Bucket | Queries | Top-1 | Top-3 | MRR |
| --- | ---: | ---: | ---: | ---: |
| `pl` | 19 | 0.947 | 1.000 | 0.965 |
| `en` | 17 | 1.000 | 1.000 | 1.000 |
| `mixed` | 4 | 1.000 | 1.000 | 1.000 |

By trait (a query can carry several tags):

| Bucket | Queries | Top-1 | Top-3 | MRR |
| --- | ---: | ---: | ---: | ---: |
| `short` | 10 | 0.900 | 1.000 | 0.933 |
| `sentence` | 10 | 1.000 | 1.000 | 1.000 |
| `no_verb` | 6 | 1.000 | 1.000 | 1.000 |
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
| control control5 top-1 (63 blind queries) | >= 0.85 | 1.000 | +0.150 | PASS (pomiar) |
| control control5 top-3 (63 blind queries) | >= 0.92 | 1.000 | +0.080 | PASS (pomiar) |
| control control5 MRR (63 blind queries) | >= 0.85 | 1.000 | +0.150 | PASS (pomiar) |

| Metric | Value |
| --- | ---: |
| Queries | 63 |
| Top-1 | 1.000 |
| Top-3 | 1.000 |
| MRR | 1.000 |
| No-tool accuracy | 5/5 |
| Avg search tokens | 204 |
| Max search tokens | 310 |

By kind:

| Bucket | Queries | Top-1 | Top-3 | MRR |
| --- | ---: | ---: | ---: | ---: |
| `workflow_ticket` | 58 | 1.000 | 1.000 | 1.000 |
| `workflow_ticket_no_tool` | 5 | 1.000 | 1.000 | 1.000 |

By language:

| Bucket | Queries | Top-1 | Top-3 | MRR |
| --- | ---: | ---: | ---: | ---: |
| `en` | 28 | 1.000 | 1.000 | 1.000 |
| `de` | 7 | 1.000 | 1.000 | 1.000 |
| `es` | 7 | 1.000 | 1.000 | 1.000 |
| `fr` | 7 | 1.000 | 1.000 | 1.000 |
| `uk` | 7 | 1.000 | 1.000 | 1.000 |
| `pl` | 7 | 1.000 | 1.000 | 1.000 |

By trait (a query can carry several tags):

| Bucket | Queries | Top-1 | Top-3 | MRR |
| --- | ---: | ---: | ---: | ---: |
| `measurement` | 63 | 1.000 | 1.000 | 1.000 |
| `workflow` | 58 | 1.000 | 1.000 | 1.000 |
| `typo` | 18 | 1.000 | 1.000 | 1.000 |
| `no_tool` | 5 | 1.000 | 1.000 | 1.000 |

Tricky queries (rank uses the expected or alternative list; picked shows the top 3):

| ID | Query | Picked (top 3) | Acceptable | Rank |
| --- | --- | --- | --- | ---: |

Misses:

- none on the base catalog.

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


## Conversational small-team chat measurement set (60 queries, written after control5, never tuned on, frozen before first run) (60 frozen queries)

Role: **measurement** (measurement-only: never used for tuning, never blocks CI).

Queries: 60. top-1, top-3 and MRR use the same expected/alternatives rule as the evaluation scenarios; tokens = ceil(JSON characters / 4) on the compact payload with limit 5.

No-tool rule: For a no_tool query the correct answer is that no tool matches: tool_search must return count=0 (no confident match). It counts as a rank-1 hit; a confident tool hit is a miss.

Frozen-set rule: The control set is frozen after its first measurement. Do not edit a query after seeing the result; to change the set, add a new file and a new baseline instead.

Note: Conversational small-team chat measurement set (60 queries: 10 each EN, DE, ES, FR, UK, PL). Authored from short everyday role/scenario cards (ops, support, finance, dev) as chat messages with personal context, not from tool purpose descriptions; a different authoring method from control4 first-time-user prompts and control5 workflow tickets. Includes typos and missing diacritics and 6 no-tool requests. Frozen with a SHA-256 checksum before its first ranking run and measurement-only: never used for tuning and never edited after the first run.

Control gate:

| Metric | Threshold | Actual | Margin | Result |
| --- | ---: | ---: | ---: | --- |
| control control6 top-1 (60 blind queries) | >= 0.85 | 1.000 | +0.150 | PASS (pomiar) |
| control control6 top-3 (60 blind queries) | >= 0.92 | 1.000 | +0.080 | PASS (pomiar) |
| control control6 MRR (60 blind queries) | >= 0.85 | 1.000 | +0.150 | PASS (pomiar) |

| Metric | Value |
| --- | ---: |
| Queries | 60 |
| Top-1 | 1.000 |
| Top-3 | 1.000 |
| MRR | 1.000 |
| No-tool accuracy | 6/6 |
| Avg search tokens | 204 |
| Max search tokens | 286 |

By kind:

| Bucket | Queries | Top-1 | Top-3 | MRR |
| --- | ---: | ---: | ---: | ---: |
| `conversational_chat` | 28 | 1.000 | 1.000 | 1.000 |
| `conversational_chat_typo` | 26 | 1.000 | 1.000 | 1.000 |
| `conversational_chat_no_tool` | 6 | 1.000 | 1.000 | 1.000 |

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
| `conversational` | 60 | 1.000 | 1.000 | 1.000 |
| `typo` | 26 | 1.000 | 1.000 | 1.000 |
| `no_tool` | 6 | 1.000 | 1.000 | 1.000 |

Tricky queries (rank uses the expected or alternative list; picked shows the top 3):

| ID | Query | Picked (top 3) | Acceptable | Rank |
| --- | --- | --- | --- | ---: |

Misses:

- none on the base catalog.

Where the queries come from:

| Kind | Origin |
| --- | --- |
| `conversational_chat` | Chat-style request from an everyday small-team role/scenario card, written with personal context and indirect phrasing. |
| `conversational_chat_typo` | The same chat style with a realistic spelling mistake or missing diacritic. |
| `conversational_chat_no_tool` | Out-of-scope everyday chat request; no covered tool should match. |

### Queries in the blind control set

The data file is `console/scripts/agent-ux-control6-queries.json`. The queries are frozen after the first run; add a new set to test new wording.

| ID | Kind | Lang | Traits | Query | Expected |
| --- | --- | --- | --- | --- | --- |
| `c6-01` | conversational_chat | en | measurement, conversational | can you pull up the last ten commits on this repo for the release notes? | `git_log` |
| `c6-02` | conversational_chat_typo | en | measurement, conversational, typo | grab a screenshott of the login page for the bug report | `browser_screenshot` |
| `c6-03` | conversational_chat_typo | en | measurement, conversational, typo | run the projct tests before i push my branch | `test_run` |
| `c6-04` | conversational_chat | en | measurement, conversational | save a note that the client call moved to thursday at nine | `memory_set` |
| `c6-05` | conversational_chat | en | measurement, conversational | what did we write down about the pricing meeting? | `memory_search` |
| `c6-06` | conversational_chat | en | measurement, conversational | show me the failures from the last test run | `test_failures` |
| `c6-07` | conversational_chat | en | measurement, conversational | put a reminder to review the invoice before friday | `memory_set` |
| `c6-08` | conversational_chat | en | measurement, conversational | add a new task to update the onboarding checklist | `task_add` |
| `c6-09` | conversational_chat | en | measurement, conversational | pause the nightly report schedule for now | `cron_toggle` |
| `c6-10` | conversational_chat_no_tool | en | measurement, conversational, no_tool | book me a taxi to the airport at six in the morning | (no tool) |
| `c6-d01` | conversational_chat | de | measurement, conversational | kannst du mir die letzten commits aus dem repository zeigen? | `git_log` |
| `c6-d02` | conversational_chat_typo | de | measurement, conversational, typo | mach bitte einen screnshot von der login seite für den bugreport | `browser_screenshot` |
| `c6-d03` | conversational_chat_typo | de | measurement, conversational, typo | starte die tests im projkt bevor ich pushe | `test_run` |
| `c6-d04` | conversational_chat | de | measurement, conversational | merk dir bitte, dass der kunde am freitag anruft | `memory_set` |
| `c6-d05` | conversational_chat | de | measurement, conversational | was haben wir letzte woche zum angebot notiert? | `memory_search` |
| `c6-d06` | conversational_chat | de | measurement, conversational | zeig mir die fehler vom letzten testlauf | `test_failures` |
| `c6-d07` | conversational_chat | de | measurement, conversational | leg eine neue aufgabe für die abnahme an | `task_add` |
| `c6-d08` | conversational_chat_typo | de | measurement, conversational, typo | pausiere den taglichen bericht bis montag | `cron_toggle` |
| `c6-d09` | conversational_chat | de | measurement, conversational | zeige den aktuellen stand unseres budgets für diese woche | `budget_status` |
| `c6-d10` | conversational_chat_no_tool | de | measurement, conversational, no_tool | bestell mir bitte eine pizza mit pilzen | (no tool) |
| `c6-e01` | conversational_chat_typo | es | measurement, conversational, typo | muestrame los ultimos commits del repositorio para las notas de version | `git_log` |
| `c6-e02` | conversational_chat_typo | es | measurement, conversational, typo | haz una captura de pantalla de la pagina de inicio de sesion | `browser_screenshot` |
| `c6-e03` | conversational_chat_typo | es | measurement, conversational, typo | ejecuta las pruebas del proyekto antes de publicar | `test_run` |
| `c6-e04` | conversational_chat_typo | es | measurement, conversational, typo | guarda una nota sobre la llamada con el cliente manana | `memory_set` |
| `c6-e05` | conversational_chat_typo | es | measurement, conversational, typo | que apuntamos sobre la reunion de precios? | `memory_search` |
| `c6-e06` | conversational_chat_typo | es | measurement, conversational, typo | ensename los fallos de la ultima ejecucion de pruebas | `test_failures` |
| `c6-e07` | conversational_chat_typo | es | measurement, conversational, typo | anade una tarea para revisar el inventario | `task_add` |
| `c6-e08` | conversational_chat | es | measurement, conversational | pausa el informe nocturno hasta nuevo aviso | `cron_toggle` |
| `c6-e09` | conversational_chat | es | measurement, conversational | muestra el presupuesto actual del proyecto | `budget_status` |
| `c6-e10` | conversational_chat_no_tool | es | measurement, conversational, no_tool | comprame dos entradas para el cine de esta noche | (no tool) |
| `c6-f01` | conversational_chat_typo | fr | measurement, conversational, typo | montre-moi les derniers commits du depot pour le rapport | `git_log` |
| `c6-f02` | conversational_chat_typo | fr | measurement, conversational, typo | fais une capture d ecran de la page de connexion | `browser_screenshot` |
| `c6-f03` | conversational_chat_typo | fr | measurement, conversational, typo | lance les tests du proget avant que je pousse | `test_run` |
| `c6-f04` | conversational_chat | fr | measurement, conversational | retiens que le client passe vendredi à dix heures | `memory_set` |
| `c6-f05` | conversational_chat_typo | fr | measurement, conversational, typo | qu est-ce qu on a note sur la reunion budget ? | `memory_search` |
| `c6-f06` | conversational_chat_typo | fr | measurement, conversational, typo | affiche les echecs de la derniere execution des tests | `test_failures` |
| `c6-f07` | conversational_chat_typo | fr | measurement, conversational, typo | ajoute une tache pour verifier les factures | `task_add` |
| `c6-f08` | conversational_chat | fr | measurement, conversational | mets en pause le rapport quotidien jusqu a lundi | `cron_toggle` |
| `c6-f09` | conversational_chat | fr | measurement, conversational | montre le budget actuel pour ce mois | `budget_status` |
| `c6-f10` | conversational_chat_no_tool | fr | measurement, conversational, no_tool | commande-moi un billet de train pour lyon | (no tool) |
| `c6-u01` | conversational_chat_typo | uk | measurement, conversational, typo | покажи останні коміти в репозіторії для звіту | `git_log` |
| `c6-u02` | conversational_chat | uk | measurement, conversational | зроби скріншот сторінки входу для баг-репорту | `browser_screenshot` |
| `c6-u03` | conversational_chat_typo | uk | measurement, conversational, typo | запусти тесті проєкту перед пушем | `test_run` |
| `c6-u04` | conversational_chat | uk | measurement, conversational | запамятай, що клієнт дзвонить у пʼятницю о десятій | `memory_set` |
| `c6-u05` | conversational_chat | uk | measurement, conversational | що ми записали про зустріч щодо бюджету? | `memory_search` |
| `c6-u06` | conversational_chat | uk | measurement, conversational | які тести впали під час останнього запуску? | `test_failures` |
| `c6-u07` | conversational_chat | uk | measurement, conversational | додай завдання перевірити рахунки | `task_add` |
| `c6-u08` | conversational_chat | uk | measurement, conversational | зупини щоденний звіт до понеділка | `cron_toggle` |
| `c6-u09` | conversational_chat | uk | measurement, conversational | покажи поточний стан бюджету проєкту | `budget_status` |
| `c6-u10` | conversational_chat_no_tool | uk | measurement, conversational, no_tool | замов мені таксі до аеропорту на шосту ранку | (no tool) |
| `c6-p01` | conversational_chat | pl | measurement, conversational | pokaż ostatnie commity w repozytorium do raportu | `git_log` |
| `c6-p02` | conversational_chat_typo | pl | measurement, conversational, typo | zrób zrzut ekrany strony logowania do zgłoszenia błędu | `browser_screenshot` |
| `c6-p03` | conversational_chat_typo | pl | measurement, conversational, typo | uruchom testy projketu przed wysłaniem zmian | `test_run` |
| `c6-p04` | conversational_chat_typo | pl | measurement, conversational, typo | zapamietaj ze klient dzwoni w piatek o dziesiatej | `memory_set` |
| `c6-p05` | conversational_chat_typo | pl | measurement, conversational, typo | co zapisalismy o spotkaniu w sprawie budzetu? | `memory_search` |
| `c6-p06` | conversational_chat | pl | measurement, conversational | pokaż błędy z ostatniego uruchomienia testów | `test_failures` |
| `c6-p07` | conversational_chat_typo | pl | measurement, conversational, typo | dodaj zadanie sprawdzić faktury | `task_add` |
| `c6-p08` | conversational_chat | pl | measurement, conversational | wstrzymaj codzienny raport do poniedziałku | `cron_toggle` |
| `c6-p09` | conversational_chat_typo | pl | measurement, conversational, typo | pokaż aktualny stan budżetu projektu | `budget_status` |
| `c6-p10` | conversational_chat_no_tool | pl | measurement, conversational, no_tool | zamów mi taksówkę na lotnisko na szóstą rano | (no tool) |


## Command-bar/search-log measurement set (60 queries, written after control6, never tuned on, frozen before first run) (60 frozen queries)

Role: **measurement** (measurement-only: never used for tuning, never blocks CI).

Queries: 60. top-1, top-3 and MRR use the same expected/alternatives rule as the evaluation scenarios; tokens = ceil(JSON characters / 4) on the compact payload with limit 5.

No-tool rule: For a no_tool query the correct answer is that no tool matches: tool_search must return count=0 (no confident match). It counts as a rank-1 hit; a confident tool hit is a miss.

Frozen-set rule: The control set is frozen after its first measurement. Do not edit a query after seeing the result; to change the set, add a new file and a new baseline instead.

Note: Command-bar/search-log measurement set (60 queries: 10 each EN, DE, ES, FR, UK, PL). Authored as terse keyword fragments from a mock internal tool-finder search log grouped by team topic (git, tests, files, memory, cron, budget), without polite sentences or personal context; a different authoring method from control4 first-time-user prompts, control5 workflow tickets and control6 conversational chat. Includes typos and missing diacritics and 6 no-tool consumer searches. Frozen with a SHA-256 checksum before its first ranking run and measurement-only: never used for tuning and never edited after the first run.

Control gate:

| Metric | Threshold | Actual | Margin | Result |
| --- | ---: | ---: | ---: | --- |
| control control7 top-1 (60 blind queries) | >= 0.85 | 1.000 | +0.150 | PASS (pomiar) |
| control control7 top-3 (60 blind queries) | >= 0.92 | 1.000 | +0.080 | PASS (pomiar) |
| control control7 MRR (60 blind queries) | >= 0.85 | 1.000 | +0.150 | PASS (pomiar) |

| Metric | Value |
| --- | ---: |
| Queries | 60 |
| Top-1 | 1.000 |
| Top-3 | 1.000 |
| MRR | 1.000 |
| No-tool accuracy | 6/6 |
| Avg search tokens | 205 |
| Max search tokens | 273 |

By kind:

| Bucket | Queries | Top-1 | Top-3 | MRR |
| --- | ---: | ---: | ---: | ---: |
| `search_box` | 37 | 1.000 | 1.000 | 1.000 |
| `search_box_typo` | 19 | 1.000 | 1.000 | 1.000 |
| `search_box_no_tool` | 4 | 1.000 | 1.000 | 1.000 |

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
| `search_box` | 60 | 1.000 | 1.000 | 1.000 |
| `typo` | 19 | 1.000 | 1.000 | 1.000 |
| `no_tool` | 6 | 1.000 | 1.000 | 1.000 |

Tricky queries (rank uses the expected or alternative list; picked shows the top 3):

| ID | Query | Picked (top 3) | Acceptable | Rank |
| --- | --- | --- | --- | ---: |

Misses:

- none on the base catalog.

Where the queries come from:

| Kind | Origin |
| --- | --- |
| `search_box` | Terse keyword fragment typed into an internal tool-finder search box for a routine engineering or finance job. |
| `search_box_typo` | The same keyword search with a realistic spelling mistake or missing diacritic. |
| `search_box_no_tool` | Off-topic consumer web search typed into the same box; no covered tool should match. |

### Queries in the blind control set

The data file is `console/scripts/agent-ux-control7-queries.json`. The queries are frozen after the first run; add a new set to test new wording.

| ID | Kind | Lang | Traits | Query | Expected |
| --- | --- | --- | --- | --- | --- |
| `c7-01` | search_box | en | measurement, search_box | git log last commits release notes | `git_log` |
| `c7-02` | search_box_typo | en | measurement, search_box, typo | run projct tests suite | `test_run` |
| `c7-03` | search_box_typo | en | measurement, search_box, typo | test failurs last run | `test_failures` |
| `c7-04` | search_box | en | measurement, search_box | read workspace file | `fs_read` |
| `c7-05` | search_box_typo | en | measurement, search_box, typo | serach workspace text pattern | `fs_grep` |
| `c7-06` | search_box | en | measurement, search_box | save memory note | `memory_set` |
| `c7-07` | search_box | en | measurement, search_box | search memory notes | `memory_search` |
| `c7-08` | search_box | en | measurement, search_box | pause scheduled cron job | `cron_toggle` |
| `c7-09` | search_box | en | measurement, search_box | budget status current project | `budget_status` |
| `c7-10` | search_box_no_tool | en | measurement, search_box, no_tool | cheap flights to rome tomorrow | (no tool) |
| `c7-11` | search_box | de | measurement, search_box | git log letzte commits | `git_log` |
| `c7-12` | search_box_typo | de | measurement, search_box, typo | testlauf projkt ausfuhren | `test_run` |
| `c7-13` | search_box | de | measurement, search_box | test fehler letzter lauf | `test_failures` |
| `c7-14` | search_box | de | measurement, search_box | datei im workspace lesen | `fs_read` |
| `c7-15` | search_box | de | measurement, search_box | textsuche workspace suchen | `fs_grep` |
| `c7-16` | search_box_typo | de | measurement, search_box, typo | notiz im gedachtnis speichern | `memory_set` |
| `c7-17` | search_box | de | measurement, search_box | notizen durchsuchen angebot | `memory_search` |
| `c7-18` | search_box | de | measurement, search_box | cron job pausieren | `cron_toggle` |
| `c7-19` | search_box | de | measurement, search_box | budget status projekt | `budget_status` |
| `c7-20` | search_box_typo | de | measurement, search_box, typo, no_tool | gunstige kinokarten heute abend | (no tool) |
| `c7-21` | search_box | es | measurement, search_box | git log ultimos commits | `git_log` |
| `c7-22` | search_box | es | measurement, search_box | ejecutar pruebas proyecto | `test_run` |
| `c7-23` | search_box_typo | es | measurement, search_box, typo | fallos ultima ejecucion pruebas | `test_failures` |
| `c7-24` | search_box | es | measurement, search_box | leer archivo workspace | `fs_read` |
| `c7-25` | search_box | es | measurement, search_box | buscar texto en archivos | `fs_grep` |
| `c7-26` | search_box | es | measurement, search_box | guardar nota en memoria | `memory_set` |
| `c7-27` | search_box | es | measurement, search_box | buscar notas memoria | `memory_search` |
| `c7-28` | search_box | es | measurement, search_box | pausar tarea cron programada | `cron_toggle` |
| `c7-29` | search_box_typo | es | measurement, search_box, typo | estado presupuesto proyekto | `budget_status` |
| `c7-30` | search_box_no_tool | es | measurement, search_box, no_tool | comprar entradas concierto | (no tool) |
| `c7-31` | search_box | fr | measurement, search_box | git log derniers commits | `git_log` |
| `c7-32` | search_box | fr | measurement, search_box | lancer tests projet | `test_run` |
| `c7-33` | search_box_typo | fr | measurement, search_box, typo | echecs derniers tests | `test_failures` |
| `c7-34` | search_box | fr | measurement, search_box | lire fichier workspace | `fs_read` |
| `c7-35` | search_box | fr | measurement, search_box | chercher texte dans fichiers | `fs_grep` |
| `c7-36` | search_box_typo | fr | measurement, search_box, typo | enregistrer note memoire | `memory_set` |
| `c7-37` | search_box | fr | measurement, search_box | chercher notes memoire | `memory_search` |
| `c7-38` | search_box | fr | measurement, search_box | mettre en pause tache cron | `cron_toggle` |
| `c7-39` | search_box_typo | fr | measurement, search_box, typo | statut budjet projet | `budget_status` |
| `c7-40` | search_box_no_tool | fr | measurement, search_box, no_tool | acheter billets train | (no tool) |
| `c7-41` | search_box | uk | measurement, search_box | git log останні коміти | `git_log` |
| `c7-42` | search_box_typo | uk | measurement, search_box, typo | запустити тесті проєкту | `test_run` |
| `c7-43` | search_box | uk | measurement, search_box | помилки останнього тесту | `test_failures` |
| `c7-44` | search_box | uk | measurement, search_box | прочитати файл робочої області | `fs_read` |
| `c7-45` | search_box | uk | measurement, search_box | пошук тексту у файлах | `fs_grep` |
| `c7-46` | search_box | uk | measurement, search_box | зберегти нотатку в памʼяті | `memory_set` |
| `c7-47` | search_box_typo | uk | measurement, search_box, typo | знайти нотаткі про бюджет | `memory_search` |
| `c7-48` | search_box | uk | measurement, search_box | зупинити щоденне завдання cron | `cron_toggle` |
| `c7-49` | search_box | uk | measurement, search_box | статус бюджету проєкту | `budget_status` |
| `c7-50` | search_box_typo | uk | measurement, search_box, typo, no_tool | купити квиткі на поїзд | (no tool) |
| `c7-51` | search_box | pl | measurement, search_box | git log ostatnie commity | `git_log` |
| `c7-52` | search_box | pl | measurement, search_box | uruchom testy projektu | `test_run` |
| `c7-53` | search_box_typo | pl | measurement, search_box, typo | bledy ostatniego testu | `test_failures` |
| `c7-54` | search_box | pl | measurement, search_box | przeczytaj plik w workspace | `fs_read` |
| `c7-55` | search_box | pl | measurement, search_box | wyszukaj tekst w plikach | `fs_grep` |
| `c7-56` | search_box_typo | pl | measurement, search_box, typo | zapisz notatke w pamieci | `memory_set` |
| `c7-57` | search_box_typo | pl | measurement, search_box, typo | znajdz notatki o budzecie | `memory_search` |
| `c7-58` | search_box_typo | pl | measurement, search_box, typo | wstrzymaj codziene zadanie cron | `cron_toggle` |
| `c7-59` | search_box_typo | pl | measurement, search_box, typo | stan budzetu projektu | `budget_status` |
| `c7-60` | search_box_no_tool | pl | measurement, search_box, no_tool | kup bilety do kina | (no tool) |


## Voice-dictation measurement set (60 queries, written after control7, never tuned on, frozen before first run) (60 frozen queries)

Role: **measurement** (measurement-only: never used for tuning, never blocks CI).

Queries: 60. top-1, top-3 and MRR use the same expected/alternatives rule as the evaluation scenarios; tokens = ceil(JSON characters / 4) on the compact payload with limit 5.

No-tool rule: For a no_tool query the correct answer is that no tool matches: tool_search must return count=0 (no confident match). It counts as a rank-1 hit; a confident tool hit is a miss.

Frozen-set rule: The control set is frozen after its first measurement. Do not edit a query after seeing the result; to change the set, add a new file and a new baseline instead.

Note: Voice-dictation measurement set (60 queries: 10 each EN, DE, ES, FR, UK, PL). Authored as spoken commands and questions dictated to an internal ops voice assistant: wake words, filler words and polite spoken phrasing transcribed with speech-recognition typos or missing diacritics; a different authoring method from control4 first-time-user prompts, control5 workflow tickets, control6 conversational chat and control7 command-bar/search-log keyword fragments. Includes 19 typo or missing-diacritic transcripts and 6 no-tool everyday consumer requests. Frozen with a SHA-256 checksum before its first ranking run and measurement-only: never used for tuning and never edited after the first run.

Control gate:

| Metric | Threshold | Actual | Margin | Result |
| --- | ---: | ---: | ---: | --- |
| control control8 top-1 (60 blind queries) | >= 0.85 | 1.000 | +0.150 | PASS (pomiar) |
| control control8 top-3 (60 blind queries) | >= 0.92 | 1.000 | +0.080 | PASS (pomiar) |
| control control8 MRR (60 blind queries) | >= 0.85 | 1.000 | +0.150 | PASS (pomiar) |

| Metric | Value |
| --- | ---: |
| Queries | 60 |
| Top-1 | 1.000 |
| Top-3 | 1.000 |
| MRR | 1.000 |
| No-tool accuracy | 6/6 |
| Avg search tokens | 203 |
| Max search tokens | 282 |

By kind:

| Bucket | Queries | Top-1 | Top-3 | MRR |
| --- | ---: | ---: | ---: | ---: |
| `voice_dictation` | 35 | 1.000 | 1.000 | 1.000 |
| `voice_dictation_typo` | 19 | 1.000 | 1.000 | 1.000 |
| `voice_dictation_no_tool` | 6 | 1.000 | 1.000 | 1.000 |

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
| `voice` | 60 | 1.000 | 1.000 | 1.000 |
| `typo` | 19 | 1.000 | 1.000 | 1.000 |

Tricky queries (rank uses the expected or alternative list; picked shows the top 3):

| ID | Query | Picked (top 3) | Acceptable | Rank |
| --- | --- | --- | --- | ---: |

Misses:

- none on the base catalog.

Where the queries come from:

| Kind | Origin |
| --- | --- |
| `voice_dictation` | Spoken command or question dictated to an internal ops voice assistant, including wake word, fillers and spoken phrasing, transcribed to text. |
| `voice_dictation_typo` | A dictated command with a speech-recognition typo or missing diacritic in the transcript. |
| `voice_dictation_no_tool` | Out-of-scope everyday consumer request dictated to the assistant; no covered tool should match. |

### Queries in the blind control set

The data file is `console/scripts/agent-ux-control8-queries.json`. The queries are frozen after the first run; add a new set to test new wording.

| ID | Kind | Lang | Traits | Query | Expected |
| --- | --- | --- | --- | --- | --- |
| `c8-01` | voice_dictation | en | measurement, voice | hey assistant show me the recent git commits please | `git_log` |
| `c8-02` | voice_dictation | en | measurement, voice | uh run the project test suite and give me the report | `test_run` |
| `c8-03` | voice_dictation | en | measurement, voice | can you read the file config dot json in the workspace | `fs_read` |
| `c8-04` | voice_dictation | en | measurement, voice | remember that the deploy freeze starts friday | `memory_set` |
| `c8-05` | voice_dictation | en | measurement, voice | search the memory notes for release checklist | `memory_search` |
| `c8-06` | voice_dictation_typo | en | measurement, voice, typo | list what files are in this foldr | `fs_list` |
| `c8-07` | voice_dictation_typo | en | measurement, voice, typo | take a screenshott of the billing page | `browser_screenshot` |
| `c8-08` | voice_dictation_typo | en | measurement, voice, typo | show the git dif of my uncommited changes | `git_diff` |
| `c8-09` | voice_dictation_typo | en | measurement, voice, typo | resume the nighlty cron job | `cron_toggle` |
| `c8-10` | voice_dictation_no_tool | en | measurement, voice | order me a pepperoni pizza for lunch | (no tool) |
| `c8-11` | voice_dictation | de | measurement, voice | hey zeig mir bitte die letzten commits im repo | `git_log` |
| `c8-12` | voice_dictation | de | measurement, voice | starte bitte die test suite und gib mir den bericht | `test_run` |
| `c8-13` | voice_dictation | de | measurement, voice | lies die datei readme punkt md im arbeitsbereich | `fs_read` |
| `c8-14` | voice_dictation | de | measurement, voice | speichere eine notiz dass der release am freitag ist | `memory_set` |
| `c8-15` | voice_dictation | de | measurement, voice | suche in meinen notizen nach dem deployment plan | `memory_search` |
| `c8-16` | voice_dictation | de | measurement, voice | liste die dateien im ordner auf | `fs_list` |
| `c8-17` | voice_dictation_typo | de | measurement, voice, typo | zeig mir den status des letzten deploymnts | `deploy_status` |
| `c8-18` | voice_dictation_typo | de | measurement, voice, typo | plane einen taglichen bericht um acht uhr | `cron_create` |
| `c8-19` | voice_dictation_typo | de | measurement, voice, typo | losche den alten cron job fur morgen | `cron_delete` |
| `c8-20` | voice_dictation_no_tool | de | measurement, voice | bestell mir bitte eine pizza mit salami | (no tool) |
| `c8-21` | voice_dictation | es | measurement, voice | oye asistente muestrame los ultimos commits del repositorio | `git_log` |
| `c8-22` | voice_dictation | es | measurement, voice | ejecuta la suite de pruebas y dime el resultado | `test_run` |
| `c8-23` | voice_dictation | es | measurement, voice | lee el archivo config punto json del proyecto | `fs_read` |
| `c8-24` | voice_dictation | es | measurement, voice | guarda una nota en la memoria sobre la reunion del lunes | `memory_set` |
| `c8-25` | voice_dictation | es | measurement, voice | busca en las notas de memoria el plan de lanzamiento | `memory_search` |
| `c8-26` | voice_dictation | es | measurement, voice | lista los archivos de esta carpeta | `fs_list` |
| `c8-27` | voice_dictation_typo | es | measurement, voice, typo | borra el archibo temporal de la carpeta | `fs_delete` |
| `c8-28` | voice_dictation_typo | es | measurement, voice, typo | actualiza la tarea de revision como completada | `task_update` |
| `c8-29` | voice_dictation_typo | es | measurement, voice, typo | pausa el trabao de cron nocturno | `cron_toggle` |
| `c8-30` | voice_dictation_no_tool | es | measurement, voice | busca vuelos baratos a madrid para el viernes | (no tool) |
| `c8-31` | voice_dictation | fr | measurement, voice | dis donc montre moi les derniers commits du depot | `git_log` |
| `c8-32` | voice_dictation | fr | measurement, voice | lance la suite de tests et donne moi le rapport | `test_run` |
| `c8-33` | voice_dictation | fr | measurement, voice | lis le fichier config point json dans le dossier | `fs_read` |
| `c8-34` | voice_dictation | fr | measurement, voice | retiens que la reunion d equipe est jeudi | `memory_set` |
| `c8-35` | voice_dictation | fr | measurement, voice | cherche dans mes notes de memoire le plan de lancement | `memory_search` |
| `c8-36` | voice_dictation | fr | measurement, voice | liste les fichiers de ce dossier | `fs_list` |
| `c8-37` | voice_dictation_typo | fr | measurement, voice, typo | lis le fichier de configuraton du serveur | `fs_read` |
| `c8-38` | voice_dictation_typo | fr | measurement, voice, typo | verifie l etat du deploiement en production | `deploy_status` |
| `c8-39` | voice_dictation_typo | fr | measurement, voice, typo | met en pausse le cron de nuit | `cron_toggle` |
| `c8-40` | voice_dictation_no_tool | fr | measurement, voice | trouve un restaurant italien pres de la gare | (no tool) |
| `c8-41` | voice_dictation | uk | measurement, voice | привіт покажи останні коміти в репозиторії | `git_log` |
| `c8-42` | voice_dictation | uk | measurement, voice | запусти набір тестів і дай мені звіт | `test_run` |
| `c8-43` | voice_dictation | uk | measurement, voice | прочитай файл readme у робочій області | `fs_read` |
| `c8-44` | voice_dictation | uk | measurement, voice | запам'ятай що реліз у п'ятницю | `memory_set` |
| `c8-45` | voice_dictation | uk | measurement, voice | знайди в нотатках пам'яті план релізу | `memory_search` |
| `c8-46` | voice_dictation | uk | measurement, voice | покажи список файлів у цій теці | `fs_list` |
| `c8-47` | voice_dictation_typo | uk | measurement, voice, typo | створи нотатку в памяті про дзвінок клієнту | `memory_set` |
| `c8-48` | voice_dictation_typo | uk | measurement, voice, typo | перевір статус останнього розгортння | `deploy_status` |
| `c8-49` | voice_dictation_typo | uk | measurement, voice, typo | зупни щоденне cron завдання | `cron_toggle` |
| `c8-50` | voice_dictation_no_tool | uk | measurement, voice | замов мені квиток на потяг до львова | (no tool) |
| `c8-51` | voice_dictation | pl | measurement, voice | hej pokaż mi ostatnie commity w repozytorium | `git_log` |
| `c8-52` | voice_dictation | pl | measurement, voice | uruchom testy projektu i pokaż raport | `test_run` |
| `c8-53` | voice_dictation | pl | measurement, voice | przeczytaj plik readme w workspace | `fs_read` |
| `c8-54` | voice_dictation | pl | measurement, voice | zapisz w pamięci że w piątek jest zamrożenie wdrożeń | `memory_set` |
| `c8-55` | voice_dictation | pl | measurement, voice | poszukaj w notatkach pamięci planu wdrożenia | `memory_search` |
| `c8-56` | voice_dictation | pl | measurement, voice | wypisz pliki w tym katalogu | `fs_list` |
| `c8-57` | voice_dictation_typo | pl | measurement, voice, typo | zapisz notatke w pamieci o spotkaniu z klientem | `memory_set` |
| `c8-58` | voice_dictation_typo | pl | measurement, voice, typo | sprawdz status ostatniego wdrozenia na produkcji | `deploy_status` |
| `c8-59` | voice_dictation_typo | pl | measurement, voice, typo | wstrzymaj codzieny cron job | `cron_toggle` |
| `c8-60` | voice_dictation_no_tool | pl | measurement, voice | zamów mi pizzę na kolację | (no tool) |


## Support-chat shorthand and runbook FAQ measurement set (60 queries, written after control8, never tuned on, frozen before first run) (60 frozen queries)

Role: **measurement** (measurement-only: never used for tuning, never blocks CI).

Queries: 60. top-1, top-3 and MRR use the same expected/alternatives rule as the evaluation scenarios; tokens = ceil(JSON characters / 4) on the compact payload with limit 5.

No-tool rule: For a no_tool query the correct answer is that no tool matches: tool_search must return count=0 (no confident match). It counts as a rank-1 hit; a confident tool hit is a miss.

Frozen-set rule: The control set is frozen after its first measurement. Do not edit a query after seeing the result; to change the set, add a new file and a new baseline instead.

Note: Support-chat shorthand and runbook FAQ measurement set (60 queries: 10 each EN, DE, ES, FR, UK, PL). Authored as clipped internal support-chat snippets and runbook FAQ questions in team shorthand with jargon and abbreviations (repo, cfg, cron, pr, session), including typos and missing diacritics; a different authoring method from control4 first-time-user prompts, control5 workflow tickets, control6 conversational chat, control7 command-bar/search-log keyword fragments and control8 voice dictation. Includes 19 typo or missing-diacritic snippets and 6 no-tool everyday consumer requests. Frozen with a SHA-256 checksum before its first ranking run and measurement-only: never used for tuning and never edited after the first run.

Control gate:

| Metric | Threshold | Actual | Margin | Result |
| --- | ---: | ---: | ---: | --- |
| control control9 top-1 (60 blind queries) | >= 0.85 | 0.983 | +0.133 | PASS (pomiar) |
| control control9 top-3 (60 blind queries) | >= 0.92 | 1.000 | +0.080 | PASS (pomiar) |
| control control9 MRR (60 blind queries) | >= 0.85 | 0.992 | +0.142 | PASS (pomiar) |

| Metric | Value |
| --- | ---: |
| Queries | 60 |
| Top-1 | 0.983 |
| Top-3 | 1.000 |
| MRR | 0.992 |
| No-tool accuracy | 6/6 |
| Avg search tokens | 200 |
| Max search tokens | 277 |

By kind:

| Bucket | Queries | Top-1 | Top-3 | MRR |
| --- | ---: | ---: | ---: | ---: |
| `support_shorthand` | 35 | 0.971 | 1.000 | 0.986 |
| `support_shorthand_typo` | 19 | 1.000 | 1.000 | 1.000 |
| `support_shorthand_no_tool` | 6 | 1.000 | 1.000 | 1.000 |

By language:

| Bucket | Queries | Top-1 | Top-3 | MRR |
| --- | ---: | ---: | ---: | ---: |
| `en` | 10 | 1.000 | 1.000 | 1.000 |
| `de` | 10 | 1.000 | 1.000 | 1.000 |
| `es` | 10 | 1.000 | 1.000 | 1.000 |
| `fr` | 10 | 1.000 | 1.000 | 1.000 |
| `uk` | 10 | 1.000 | 1.000 | 1.000 |
| `pl` | 10 | 0.900 | 1.000 | 0.950 |

By trait (a query can carry several tags):

| Bucket | Queries | Top-1 | Top-3 | MRR |
| --- | ---: | ---: | ---: | ---: |
| `measurement` | 60 | 0.983 | 1.000 | 0.992 |
| `support_shorthand` | 60 | 0.983 | 1.000 | 0.992 |
| `typo` | 19 | 1.000 | 1.000 | 1.000 |

Tricky queries (rank uses the expected or alternative list; picked shows the top 3):

| ID | Query | Picked (top 3) | Acceptable | Rank |
| --- | --- | --- | --- | ---: |

Misses:

- `c9-58` (support_shorthand, pl) "faq runbook: oznacz zadanie w planie jako zrobione" rank 2; predicted planning_notebook, task_update, task_add; expected task_update

Where the queries come from:

| Kind | Origin |
| --- | --- |
| `support_shorthand` | Clipped internal support-chat snippet or runbook FAQ question in team shorthand with jargon and abbreviations. |
| `support_shorthand_typo` | The same support-chat or runbook shorthand with a realistic typo or missing diacritic. |
| `support_shorthand_no_tool` | Out-of-scope everyday consumer request pasted into support chat; no covered tool should match. |

### Queries in the blind control set

The data file is `console/scripts/agent-ux-control9-queries.json`. The queries are frozen after the first run; add a new set to test new wording.

| ID | Kind | Lang | Traits | Query | Expected |
| --- | --- | --- | --- | --- | --- |
| `c9-01` | support_shorthand | en | measurement, support_shorthand | support chat: customer wants repo commit history from last week | `git_log` |
| `c9-02` | support_shorthand_typo | en | measurement, support_shorthand, typo | runbook faq: how do i see uncommited changes in the working tree | `git_diff` |
| `c9-03` | support_shorthand | en | measurement, support_shorthand | support snippet: ci pipeline needs a full test suite run now | `test_run` |
| `c9-04` | support_shorthand_typo | en | measurement, support_shorthand, typo | runbook faq: whcih tests failed in the last suite run | `test_failures` |
| `c9-05` | support_shorthand | en | measurement, support_shorthand | support snippet: read cfg file config dot json in workspace | `fs_read` |
| `c9-06` | support_shorthand_typo | en | measurement, support_shorthand, typo | runbook faq: serch a string across repo files | `fs_grep` |
| `c9-07` | support_shorthand_typo | en | measurement, support_shorthand, typo | support chat: note this for team memory, friday deply freeze | `memory_set` |
| `c9-08` | support_shorthand | en | measurement, support_shorthand | runbook faq: find old release notes in memory | `memory_search` |
| `c9-09` | support_shorthand | en | measurement, support_shorthand | support snippet: pause the nightly cron job until monday | `cron_toggle` |
| `c9-10` | support_shorthand_no_tool | en | measurement, support_shorthand | book me a taxi to the airport at six | (no tool) |
| `c9-11` | support_shorthand_typo | de | measurement, support_shorthand, typo | support chat: brauche die letzen commits aus dem repo | `git_log` |
| `c9-12` | support_shorthand | de | measurement, support_shorthand | runbook faq: wie starte ich die test suite im projekt | `test_run` |
| `c9-13` | support_shorthand | de | measurement, support_shorthand | support snippet: zeig mir die dateien im ordner | `fs_list` |
| `c9-14` | support_shorthand | de | measurement, support_shorthand | runbook faq: lies die notiz mit dem schlüssel release plan | `memory_get` |
| `c9-15` | support_shorthand | de | measurement, support_shorthand | support snippet: entferne die alte notiz aus dem gedächtnis | `memory_delete` |
| `c9-16` | support_shorthand | de | measurement, support_shorthand | runbook faq: plane einen täglichen bericht um acht uhr | `cron_create` |
| `c9-17` | support_shorthand | de | measurement, support_shorthand | support chat: status des letzten deployments bitte | `deploy_status` |
| `c9-18` | support_shorthand_typo | de | measurement, support_shorthand, typo | runbook faq: markiere die aufgabe im plan als erledgit | `task_update` |
| `c9-19` | support_shorthand_typo | de | measurement, support_shorthand, typo | support snippet: liste alle cron jbos auf | `cron_list` |
| `c9-20` | support_shorthand_no_tool | de | measurement, support_shorthand | reservier mir bitte einen tisch im kino | (no tool) |
| `c9-21` | support_shorthand | es | measurement, support_shorthand | chat soporte: revisa el estado del repositorio git | `git_status` |
| `c9-22` | support_shorthand_typo | es | measurement, support_shorthand, typo | faq runbook: ejecuta la suite de pruebas del proycto | `test_run` |
| `c9-23` | support_shorthand | es | measurement, support_shorthand | chat soporte: busca una cadena de texto en los archivos del repo | `fs_grep` |
| `c9-24` | support_shorthand | es | measurement, support_shorthand | faq runbook: muestra la lista de notas de memoria | `memory_list` |
| `c9-25` | support_shorthand | es | measurement, support_shorthand | chat soporte: agrega una tarea al plan compartido | `task_add` |
| `c9-26` | support_shorthand_typo | es | measurement, support_shorthand, typo | faq runbook: actualiza la tarea de revision como completada | `task_update` |
| `c9-27` | support_shorthand | es | measurement, support_shorthand | chat soporte: pausa el cron nocturno hasta el lunes | `cron_toggle` |
| `c9-28` | support_shorthand | es | measurement, support_shorthand | faq runbook: muestra el estado del presupuesto actual | `budget_status` |
| `c9-29` | support_shorthand_typo | es | measurement, support_shorthand, typo | chat soporte: toma una captura de la pagina de facturación | `browser_screenshot` |
| `c9-30` | support_shorthand_no_tool | es | measurement, support_shorthand | pide una pizza margarita para cenar | (no tool) |
| `c9-31` | support_shorthand_typo | fr | measurement, support_shorthand, typo | chat support: montre le diff des changemnts non valides | `git_diff` |
| `c9-32` | support_shorthand | fr | measurement, support_shorthand | faq runbook: lance la suite de tests du projet | `test_run` |
| `c9-33` | support_shorthand | fr | measurement, support_shorthand | chat support: ouvre le fichier config point json dans le dossier | `fs_read` |
| `c9-34` | support_shorthand | fr | measurement, support_shorthand | faq runbook: cherche dans les notes de mémoire le plan de vacances | `memory_search` |
| `c9-35` | support_shorthand_typo | fr | measurement, support_shorthand, typo | chat support: supprime la vieile note de memoire | `memory_delete` |
| `c9-36` | support_shorthand | fr | measurement, support_shorthand | faq runbook: mets en pause le cron de nuit | `cron_toggle` |
| `c9-37` | support_shorthand | fr | measurement, support_shorthand | chat support: affiche la liste des cron jobs planifiés | `cron_list` |
| `c9-38` | support_shorthand_typo | fr | measurement, support_shorthand, typo | faq runbook: verifie l etat du deploiement en prod | `deploy_status` |
| `c9-39` | support_shorthand | fr | measurement, support_shorthand | chat support: liste les tâches du plan partagé | `task_list` |
| `c9-40` | support_shorthand_no_tool | fr | measurement, support_shorthand | commande un taxi pour l aéroport demain | (no tool) |
| `c9-41` | support_shorthand | uk | measurement, support_shorthand | чат підтримки: покажи останні коміти гілки в репозиторії | `git_log` |
| `c9-42` | support_shorthand_typo | uk | measurement, support_shorthand, typo | faq runbook: запусни тести проєкту та покажи звіт | `test_run` |
| `c9-43` | support_shorthand | uk | measurement, support_shorthand | чат підтримки: покажи список файлів у теці проєкту | `fs_list` |
| `c9-44` | support_shorthand | uk | measurement, support_shorthand | faq runbook: прочитай файл config у робочій області | `fs_read` |
| `c9-45` | support_shorthand_typo | uk | measurement, support_shorthand, typo | чат підтримки: знайди в нотатках памяти план релізу | `memory_search` |
| `c9-46` | support_shorthand | uk | measurement, support_shorthand | faq runbook: прочитай нотатку пам'яті за ключем release | `memory_get` |
| `c9-47` | support_shorthand | uk | measurement, support_shorthand | чат підтримки: додай завдання до спільного плану | `task_add` |
| `c9-48` | support_shorthand_typo | uk | measurement, support_shorthand, typo | faq runbook: зупни щоденне cron завдання | `cron_toggle` |
| `c9-49` | support_shorthand | uk | measurement, support_shorthand | чат підтримки: перевір статус розгортання на продакшені | `deploy_status` |
| `c9-50` | support_shorthand_no_tool | uk | measurement, support_shorthand | виклич мені таксі до аеропорту на шосту | (no tool) |
| `c9-51` | support_shorthand | pl | measurement, support_shorthand | chat wsparcia: sprawdź stan repo gita | `git_status` |
| `c9-52` | support_shorthand_typo | pl | measurement, support_shorthand, typo | faq runbook: uruchom testy projektu i pokasz raport | `test_run` |
| `c9-53` | support_shorthand_typo | pl | measurement, support_shorthand, typo | chat wsparcia: przeczytaj plik config json w workspce | `fs_read` |
| `c9-54` | support_shorthand | pl | measurement, support_shorthand | faq runbook: przeszukaj pliki projektu pod kątem frazy buildWidget | `fs_grep` |
| `c9-55` | support_shorthand | pl | measurement, support_shorthand | chat wsparcia: zapisz w pamięci notatkę o oknie wdrożenia | `memory_set` |
| `c9-56` | support_shorthand | pl | measurement, support_shorthand | faq runbook: wypisz wszystkie notatki z pamięci | `memory_list` |
| `c9-57` | support_shorthand | pl | measurement, support_shorthand | chat wsparcia: zaplanuj codzienny raport o ósmej rano | `cron_create` |
| `c9-58` | support_shorthand | pl | measurement, support_shorthand | faq runbook: oznacz zadanie w planie jako zrobione | `task_update` |
| `c9-59` | support_shorthand_typo | pl | measurement, support_shorthand, typo | chat wsparcia: pokaż status budzetu projektu | `budget_status` |
| `c9-60` | support_shorthand_no_tool | pl | measurement, support_shorthand | zarezerwuj mi taksówkę na lotnisko na szóstą | (no tool) |


## Documentation-paraphrase measurement set (70 queries, written after control9, never tuned on, frozen before first run) (70 frozen queries)

Role: **measurement** (measurement-only: never used for tuning, never blocks CI).

Queries: 70. top-1, top-3 and MRR use the same expected/alternatives rule as the evaluation scenarios; tokens = ceil(JSON characters / 4) on the compact payload with limit 5.

No-tool rule: For a no_tool query the correct answer is that no tool matches: tool_search must return count=0 (no confident match). It counts as a rank-1 hit; a confident tool hit is a miss.

Frozen-set rule: The control set is frozen after its first measurement. Do not edit a query after seeing the result; to change the set, add a new file and a new baseline instead.

Note: README and product-documentation paraphrase measurement set (70 queries): 60 task paraphrases (10 each EN, PL, DE, ES, FR, UK) written as a user who read the README and product docs and describes the function in their own words without knowing the tool name; 18 of the 60 are realistic typos or missing diacritics/apostrophes; plus 6 everyday consumer no-tool requests (one per language) and 4 out-of-catalog concept requests (EN, PL, DE, ES) that no covered tool should match. A different authoring method from control4 first-time-user prompts, control5 workflow tickets, control6 conversational chat, control7 command-bar/search-log fragments, control8 voice dictation and control9 support-chat shorthand. Frozen with a SHA-256 checksum before its first ranking run and measurement-only: never used for tuning and never edited after the first run.

Control gate:

| Metric | Threshold | Actual | Margin | Result |
| --- | ---: | ---: | ---: | --- |
| control control10 top-1 (70 blind queries) | >= 0.85 | 1.000 | +0.150 | PASS (pomiar) |
| control control10 top-3 (70 blind queries) | >= 0.92 | 1.000 | +0.080 | PASS (pomiar) |
| control control10 MRR (70 blind queries) | >= 0.85 | 1.000 | +0.150 | PASS (pomiar) |

| Metric | Value |
| --- | ---: |
| Queries | 70 |
| Top-1 | 1.000 |
| Top-3 | 1.000 |
| MRR | 1.000 |
| No-tool accuracy | 10/10 |
| Avg search tokens | 197 |
| Max search tokens | 272 |

By kind:

| Bucket | Queries | Top-1 | Top-3 | MRR |
| --- | ---: | ---: | ---: | ---: |
| `user_doc_typo` | 18 | 1.000 | 1.000 | 1.000 |
| `user_doc` | 42 | 1.000 | 1.000 | 1.000 |
| `out_of_scope_consumer` | 6 | 1.000 | 1.000 | 1.000 |
| `out_of_catalog` | 4 | 1.000 | 1.000 | 1.000 |

By language:

| Bucket | Queries | Top-1 | Top-3 | MRR |
| --- | ---: | ---: | ---: | ---: |
| `en` | 12 | 1.000 | 1.000 | 1.000 |
| `pl` | 12 | 1.000 | 1.000 | 1.000 |
| `de` | 12 | 1.000 | 1.000 | 1.000 |
| `es` | 12 | 1.000 | 1.000 | 1.000 |
| `fr` | 11 | 1.000 | 1.000 | 1.000 |
| `uk` | 11 | 1.000 | 1.000 | 1.000 |

By trait (a query can carry several tags):

| Bucket | Queries | Top-1 | Top-3 | MRR |
| --- | ---: | ---: | ---: | ---: |
| `measurement` | 70 | 1.000 | 1.000 | 1.000 |
| `user_doc` | 60 | 1.000 | 1.000 | 1.000 |
| `typo` | 18 | 1.000 | 1.000 | 1.000 |
| `out_of_scope` | 6 | 1.000 | 1.000 | 1.000 |
| `out_of_catalog` | 4 | 1.000 | 1.000 | 1.000 |

Tricky queries (rank uses the expected or alternative list; picked shows the top 3):

| ID | Query | Picked (top 3) | Acceptable | Rank |
| --- | --- | --- | --- | ---: |

Misses:

- none on the base catalog.

Where the queries come from:

| Kind | Origin |
| --- | --- |
| `user_doc` | Plain-language paraphrase of a product-doc feature, in the user's own language, without the tool name. |
| `user_doc_typo` | The same documentation paraphrase with a realistic typo or missing diacritic/apostrophe. |
| `out_of_scope_consumer` | Out-of-scope everyday consumer request; no covered tool should match. |
| `out_of_catalog` | Request about a concept outside the catalog; no covered tool should match. |

### Queries in the blind control set

The data file is `console/scripts/agent-ux-control10-queries.json`. The queries are frozen after the first run; add a new set to test new wording.

| ID | Kind | Lang | Traits | Query | Expected |
| --- | --- | --- | --- | --- | --- |
| `c10-01` | user_doc_typo | en | measurement, user_doc, typo | show me the notes i saved in memroy | `memory_list` |
| `c10-02` | user_doc | en | measurement, user_doc | remember that the release freeze starts on friday | `memory_set` |
| `c10-03` | user_doc | en | measurement, user_doc | what tasks are on our shared plan right now | `task_list` |
| `c10-04` | user_doc | en | measurement, user_doc | add a task to prepare the demo to our shared plan | `task_add` |
| `c10-05` | user_doc_typo | en | measurement, user_doc, typo | wich scheduled jobs run automatically this week | `cron_list` |
| `c10-06` | user_doc | en | measurement, user_doc | show me whether the repository has uncommitted changes | `git_status` |
| `c10-07` | user_doc | en | measurement, user_doc | run the project test suite and show me the summary | `test_run` |
| `c10-08` | user_doc | en | measurement, user_doc | list the saved multi-step automations | `workflow_list` |
| `c10-09` | user_doc_typo | en | measurement, user_doc, typo | summarize how many tokns and tool calls we used | `usage_report` |
| `c10-10` | user_doc | en | measurement, user_doc | show the reusable prompt templates | `prompt_list` |
| `c10-11` | out_of_scope_consumer | en | measurement, out_of_scope | find an italian restaurant near the train station | (no tool) |
| `c10-12` | user_doc_typo | pl | measurement, user_doc, typo | wypisz zapisane notatki z pamieci | `memory_list` |
| `c10-13` | user_doc | pl | measurement, user_doc | zapisz w pamięci, że w piątek zaczyna się zamrożenie wydania | `memory_set` |
| `c10-14` | user_doc | pl | measurement, user_doc | jakie zadania są teraz na naszej wspólnej liście zadań | `task_list` |
| `c10-15` | user_doc_typo | pl | measurement, user_doc, typo | dodaj do wspolnego planu zadanie przygotowac demonstracje | `task_add` |
| `c10-16` | user_doc | pl | measurement, user_doc | jakie zaplanowane zadania uruchomią się automatycznie w tym tygodniu | `cron_list` |
| `c10-17` | user_doc | pl | measurement, user_doc | sprawdź, czy w repozytorium są niezatwierdzone zmiany | `git_status` |
| `c10-18` | user_doc_typo | pl | measurement, user_doc, typo | uruchom testy projektu i pokaz podsumowanie | `test_run` |
| `c10-19` | user_doc | pl | measurement, user_doc | wypisz zapisane wieloetapowe procesy automatyzacji | `workflow_list` |
| `c10-20` | user_doc | pl | measurement, user_doc | podsumuj, ile tokenów i wywołań narzędzi zużyliśmy | `usage_report` |
| `c10-21` | user_doc | pl | measurement, user_doc | pokaż dostępne szablony promptów | `prompt_list` |
| `c10-22` | out_of_scope_consumer | pl | measurement, out_of_scope | znajdź włoską restaurację blisko dworca | (no tool) |
| `c10-23` | user_doc_typo | de | measurement, user_doc, typo | zeige mir die gespeicherten notizen aus dem gedachtnis | `memory_list` |
| `c10-24` | user_doc | de | measurement, user_doc | speichere im gedächtnis, dass am freitag der release freeze beginnt | `memory_set` |
| `c10-25` | user_doc | de | measurement, user_doc | welche aufgaben stehen gerade auf unserem gemeinsamen plan | `task_list` |
| `c10-26` | user_doc_typo | de | measurement, user_doc, typo | fuge unserem gemeinsamen plan die aufgabe hinzu, die demo vorzubereiten | `task_add` |
| `c10-27` | user_doc | de | measurement, user_doc | welche geplanten aufträge laufen diese woche automatisch | `cron_list` |
| `c10-28` | user_doc | de | measurement, user_doc | zeige mir, ob im repository nicht bestätigte änderungen liegen | `git_status` |
| `c10-29` | user_doc_typo | de | measurement, user_doc, typo | fuhre die tests des projekts aus und zeige mir die zusammenfassung | `test_run` |
| `c10-30` | user_doc | de | measurement, user_doc | liste die gespeicherten mehrstufigen automatisierungen auf | `workflow_list` |
| `c10-31` | user_doc | de | measurement, user_doc | fasse zusammen, wie viele token und werkzeugaufrufe wir verbraucht haben | `usage_report` |
| `c10-32` | user_doc | de | measurement, user_doc | zeige die wiederverwendbaren prompt-vorlagen | `prompt_list` |
| `c10-33` | out_of_scope_consumer | de | measurement, out_of_scope | wie wird das wetter morgen in berlin | (no tool) |
| `c10-34` | user_doc_typo | es | measurement, user_doc, typo | muestra la lista de notas guardadas en la memoria | `memory_list` |
| `c10-35` | user_doc | es | measurement, user_doc | guarda en la memoria que el viernes empieza la congelación del lanzamiento | `memory_set` |
| `c10-36` | user_doc_typo | es | measurement, user_doc, typo | cuales son las tareas pendientes del plan compartido | `task_list` |
| `c10-37` | user_doc | es | measurement, user_doc | añade al plan compartido una tarea para preparar la demostración | `task_add` |
| `c10-38` | user_doc | es | measurement, user_doc | qué trabajos programados se ejecutarán automáticamente esta semana | `cron_list` |
| `c10-39` | user_doc | es | measurement, user_doc | muestra si el repositorio tiene cambios sin confirmar | `git_status` |
| `c10-40` | user_doc_typo | es | measurement, user_doc, typo | ejecuta las pruebas del proyecto y muestrame el resumen | `test_run` |
| `c10-41` | user_doc | es | measurement, user_doc | enumera las automatizaciones guardadas de varios pasos | `workflow_list` |
| `c10-42` | user_doc | es | measurement, user_doc | resume cuántos tokens y llamadas a herramientas hemos usado | `usage_report` |
| `c10-43` | user_doc | es | measurement, user_doc | muestra las plantillas de prompts reutilizables | `prompt_list` |
| `c10-44` | out_of_scope_consumer | es | measurement, out_of_scope | busca un restaurante italiano cerca de la estación | (no tool) |
| `c10-45` | user_doc_typo | fr | measurement, user_doc, typo | affiche les notes enregistrees dans la memoire | `memory_list` |
| `c10-46` | user_doc | fr | measurement, user_doc | enregistre dans la mémoire que le gel de la version commence vendredi | `memory_set` |
| `c10-47` | user_doc_typo | fr | measurement, user_doc, typo | quelles taches figurent dans notre plan partage | `task_list` |
| `c10-48` | user_doc | fr | measurement, user_doc | ajoute au plan partagé une tâche pour préparer la démonstration | `task_add` |
| `c10-49` | user_doc | fr | measurement, user_doc | quelles tâches planifiées s'exécuteront automatiquement cette semaine | `cron_list` |
| `c10-50` | user_doc | fr | measurement, user_doc | montre si le dépôt contient des modifications non validées | `git_status` |
| `c10-51` | user_doc | fr | measurement, user_doc | lance les tests du projet et affiche-moi le résumé | `test_run` |
| `c10-52` | user_doc_typo | fr | measurement, user_doc, typo | quels sont les processus automatises enregistres | `workflow_list` |
| `c10-53` | user_doc | fr | measurement, user_doc | résume combien de tokens et d'appels d'outils nous avons utilisés | `usage_report` |
| `c10-54` | user_doc | fr | measurement, user_doc | affiche les modèles de prompts réutilisables | `prompt_list` |
| `c10-55` | out_of_scope_consumer | fr | measurement, out_of_scope | trouve un restaurant italien près de la gare | (no tool) |
| `c10-56` | user_doc_typo | uk | measurement, user_doc, typo | покажи список нотаток, збережених у памяти | `memory_list` |
| `c10-57` | user_doc | uk | measurement, user_doc | збережи в пам'яті, що заморозка релізу починається в п'ятницю | `memory_set` |
| `c10-58` | user_doc | uk | measurement, user_doc | які завдання зараз є у нашому спільному плані | `task_list` |
| `c10-59` | user_doc_typo | uk | measurement, user_doc, typo | додай до спільного плану завданя підготувати демонстрацію | `task_add` |
| `c10-60` | user_doc | uk | measurement, user_doc | які заплановані завдання запустяться автоматично цього тижня | `cron_list` |
| `c10-61` | user_doc_typo | uk | measurement, user_doc, typo | перевір, чи є в репозіторії незакомічені зміни | `git_status` |
| `c10-62` | user_doc | uk | measurement, user_doc | запусти тести проєкту та покажи підсумок | `test_run` |
| `c10-63` | user_doc | uk | measurement, user_doc | перелічи збережені багатокрокові автоматизації | `workflow_list` |
| `c10-64` | user_doc | uk | measurement, user_doc | підсумуй, скільки токенів і викликів інструментів ми використали | `usage_report` |
| `c10-65` | user_doc | uk | measurement, user_doc | покажи багаторазові шаблони промптів | `prompt_list` |
| `c10-66` | out_of_scope_consumer | uk | measurement, out_of_scope | замов велику піцу пепероні | (no tool) |
| `c10-67` | out_of_catalog | en | measurement, out_of_catalog | book a flight to rome for next friday | (no tool) |
| `c10-68` | out_of_catalog | pl | measurement, out_of_catalog | umów wizytę u dentysty na poniedziałek | (no tool) |
| `c10-69` | out_of_catalog | de | measurement, out_of_catalog | suche ein hotel in berlin für zwei nächte | (no tool) |
| `c10-70` | out_of_catalog | es | measurement, out_of_catalog | ponme una alarma para las siete de la mañana | (no tool) |


## Outcome-described everyday work and life measurement set (70 queries, written after control10, never tuned on, frozen before first run) (70 frozen queries)

Role: **measurement** (measurement-only: never used for tuning, never blocks CI).

Queries: 70. top-1, top-3 and MRR use the same expected/alternatives rule as the evaluation scenarios; tokens = ceil(JSON characters / 4) on the compact payload with limit 5.

No-tool rule: For a no_tool query the correct answer is that no tool matches: tool_search must return count=0 (no confident match). It counts as a rank-1 hit; a confident tool hit is a miss.

Frozen-set rule: The control set is frozen after its first measurement. Do not edit a query after seeing the result; to change the set, add a new file and a new baseline instead.

Note: Outcome-described everyday work and life requests (70 queries): 60 task queries (10 each EN, PL, DE, ES, FR, UK) written as short contextual commands, 'how...' questions without a tool name, single-action requests and multi-sentence requests, set in daily project work (repository, tests, CI, dependencies, notes, tasks) and daily life (weather, time, travel, reminders); 18 of the 60 have realistic typos or missing diacritics/apostrophes; plus 6 everyday consumer no-tool requests (one per language) and 4 out-of-catalog concept requests (EN, PL, DE, ES) that no covered tool should match. A different authoring method from control4 first-time-user prompts, control5 workflow tickets, control6 conversational chat, control7 command-bar/search-log fragments, control8 voice dictation, control9 support-chat shorthand and control10 README/product-doc paraphrases. Frozen with a SHA-256 checksum before its first ranking run and measurement-only: never used for tuning and never edited after the first run.

Control gate:

| Metric | Threshold | Actual | Margin | Result |
| --- | ---: | ---: | ---: | --- |
| control control11 top-1 (70 blind queries) | >= 0.85 | 1.000 | +0.150 | PASS (pomiar) |
| control control11 top-3 (70 blind queries) | >= 0.92 | 1.000 | +0.080 | PASS (pomiar) |
| control control11 MRR (70 blind queries) | >= 0.85 | 1.000 | +0.150 | PASS (pomiar) |

| Metric | Value |
| --- | ---: |
| Queries | 70 |
| Top-1 | 1.000 |
| Top-3 | 1.000 |
| MRR | 1.000 |
| No-tool accuracy | 10/10 |
| Avg search tokens | 218 |
| Max search tokens | 326 |

By kind:

| Bucket | Queries | Top-1 | Top-3 | MRR |
| --- | ---: | ---: | ---: | ---: |
| `multi_sentence_typo` | 1 | 1.000 | 1.000 | 1.000 |
| `how_question` | 11 | 1.000 | 1.000 | 1.000 |
| `context_command` | 10 | 1.000 | 1.000 | 1.000 |
| `multi_sentence` | 6 | 1.000 | 1.000 | 1.000 |
| `single_action` | 15 | 1.000 | 1.000 | 1.000 |
| `single_action_typo` | 12 | 1.000 | 1.000 | 1.000 |
| `context_command_typo` | 4 | 1.000 | 1.000 | 1.000 |
| `how_question_typo` | 1 | 1.000 | 1.000 | 1.000 |
| `out_of_scope_consumer` | 6 | 1.000 | 1.000 | 1.000 |
| `out_of_catalog` | 4 | 1.000 | 1.000 | 1.000 |

By language:

| Bucket | Queries | Top-1 | Top-3 | MRR |
| --- | ---: | ---: | ---: | ---: |
| `en` | 12 | 1.000 | 1.000 | 1.000 |
| `pl` | 12 | 1.000 | 1.000 | 1.000 |
| `de` | 12 | 1.000 | 1.000 | 1.000 |
| `es` | 12 | 1.000 | 1.000 | 1.000 |
| `fr` | 11 | 1.000 | 1.000 | 1.000 |
| `uk` | 11 | 1.000 | 1.000 | 1.000 |

By trait (a query can carry several tags):

| Bucket | Queries | Top-1 | Top-3 | MRR |
| --- | ---: | ---: | ---: | ---: |
| `measurement` | 70 | 1.000 | 1.000 | 1.000 |
| `r77` | 70 | 1.000 | 1.000 | 1.000 |
| `work` | 54 | 1.000 | 1.000 | 1.000 |
| `typo` | 18 | 1.000 | 1.000 | 1.000 |
| `multi_sentence` | 7 | 1.000 | 1.000 | 1.000 |
| `life` | 6 | 1.000 | 1.000 | 1.000 |
| `consumer` | 6 | 1.000 | 1.000 | 1.000 |
| `weather` | 1 | 1.000 | 1.000 | 1.000 |
| `travel` | 1 | 1.000 | 1.000 | 1.000 |
| `food` | 1 | 1.000 | 1.000 | 1.000 |
| `tickets` | 1 | 1.000 | 1.000 | 1.000 |
| `delivery` | 1 | 1.000 | 1.000 | 1.000 |
| `restaurant` | 1 | 1.000 | 1.000 | 1.000 |
| `out_of_catalog` | 4 | 1.000 | 1.000 | 1.000 |

Tricky queries (rank uses the expected or alternative list; picked shows the top 3):

| ID | Query | Picked (top 3) | Acceptable | Rank |
| --- | --- | --- | --- | ---: |

Misses:

- none on the base catalog.

Where the queries come from:

| Kind | Origin |
| --- | --- |
| `context_command` | Short contextual command in daily project or life setting, described by outcome, without a tool name. |
| `how_question` | 'How...' question about a work or life outcome, without a tool name. |
| `single_action` | Request for one action/outcome rather than a ready-made command. |
| `multi_sentence` | Two short sentences with context followed by the request. |
| `out_of_scope_consumer` | Out-of-scope everyday consumer request; no covered tool should match. |
| `out_of_catalog` | Request about a concept outside the catalog; no covered tool should match. |

### Queries in the blind control set

The data file is `console/scripts/agent-ux-control11-queries.json`. The queries are frozen after the first run; add a new set to test new wording.

| ID | Kind | Lang | Traits | Query | Expected |
| --- | --- | --- | --- | --- | --- |
| `c11-01` | multi_sentence_typo | en | measurement, r77, work, typo | before i commit, check if the working tree has anything uncommited | `git_status` |
| `c11-02` | how_question | en | measurement, r77, work | how do I see which tests failed in the last run? | `test_failures` |
| `c11-03` | context_command | en | measurement, r77, work, multi_sentence | CI is red on my pull request. Which checks failed? | `pr_checks` |
| `c11-04` | multi_sentence | en | measurement, r77, work, multi_sentence | The suite failed again this morning. Run the tests and give me the structured report. | `test_run` |
| `c11-05` | single_action | en | measurement, r77, work | pull the readable text out of this URL | `web_fetch` |
| `c11-06` | single_action_typo | en | measurement, r77, work, typo | I need to remember that the client demo moved to tuesday | `memory_set` |
| `c11-07` | context_command | en | measurement, r77, work | put update the onboarding docs on the shared task board | `task_add` |
| `c11-08` | how_question | en | measurement, r77, life | what time is it in Tokyo when it is 9 am in Warsaw? | `time_convert` |
| `c11-09` | single_action | en | measurement, r77, work | show me the recent commits on this branch | `git_log` |
| `c11-10` | single_action_typo | en | measurement, r77, work, typo | turn the attached invoce PDF into markdown | `doc_to_markdown` |
| `c11-11` | context_command_typo | pl | measurement, r77, work, typo | przed commitem sprawdź, czy nie zostaly jakies niezatwierdzone zmiany | `git_status` |
| `c11-12` | how_question | pl | measurement, r77, work | jak sprawdzić, które testy padły w ostatnim uruchomieniu? | `test_failures` |
| `c11-13` | single_action_typo | pl | measurement, r77, work, typo | uruchom testy i pokaz mi wynik w ustrukturyzowanej formie | `test_run` |
| `c11-14` | multi_sentence | pl | measurement, r77, work, multi_sentence | Na pull requeście CI jest czerwone. Sprawdź, które sprawdzenia nie przeszły. | `pr_checks` |
| `c11-15` | single_action | pl | measurement, r77, work | wyciągnij czytelny tekst z tej strony | `web_fetch` |
| `c11-16` | single_action_typo | pl | measurement, r77, work, typo | zapamietaj, ze jutrzejsze spotkanie z klientem jest o dziesiatej | `memory_set` |
| `c11-17` | context_command | pl | measurement, r77, work | dodaj przygotowanie prezentacji na czwartek do wspólnych zadań | `task_add` |
| `c11-18` | how_question | pl | measurement, r77, life | która godzina jest w Nowym Jorku, gdy w Warszawie jest piętnasta? | `time_convert` |
| `c11-19` | single_action | pl | measurement, r77, work | pokaż ostatnie commity na tej gałęzi | `git_log` |
| `c11-20` | single_action | pl | measurement, r77, work | przerób załączony raport PDF na markdown | `doc_to_markdown` |
| `c11-21` | context_command_typo | de | measurement, r77, work, typo | bevor ich commite, prüf bitte, ob im arbeitsverzeichnis noch unbestatigte änderungen liegen | `git_status` |
| `c11-22` | how_question | de | measurement, r77, work | wie sehe ich, welche tests im letzten lauf fehlgeschlagen sind? | `test_failures` |
| `c11-23` | multi_sentence | de | measurement, r77, work, multi_sentence | Die Pipeline ist rot. Welche Prüfungen sind auf meinem Pull Request durchgefallen? | `pr_checks` |
| `c11-24` | single_action | de | measurement, r77, work | lass die testsuite laufen und gib mir den strukturierten bericht | `test_run` |
| `c11-25` | single_action | de | measurement, r77, work | hol den lesbaren text aus dieser url | `web_fetch` |
| `c11-26` | single_action_typo | de | measurement, r77, work, typo | merk dir bitte, dass das kundengesprach auf dienstag verschoben wurde | `memory_set` |
| `c11-27` | context_command | de | measurement, r77, work | setz bitte die aktualisierung der onboardingsdoku auf die gemeinsame aufgabenliste | `task_add` |
| `c11-28` | how_question | de | measurement, r77, life | wie spät ist es in tokio, wenn es in berlin neun uhr morgens ist? | `time_convert` |
| `c11-29` | single_action | de | measurement, r77, work | zeig mir die letzten commits auf diesem branch | `git_log` |
| `c11-30` | single_action_typo | de | measurement, r77, work, typo | wandle die anghängte rechnung als pdf in markdown um | `doc_to_markdown` |
| `c11-31` | multi_sentence | es | measurement, r77, work, multi_sentence | Tengo prisa antes del commit. Mira si quedan cambios sin confirmar en el repositorio. | `git_status` |
| `c11-32` | how_question | es | measurement, r77, work | ¿cómo veo qué pruebas fallaron en la última ejecución? | `test_failures` |
| `c11-33` | context_command | es | measurement, r77, work | el ci está en rojo en mi pull request, ¿qué comprobaciones han fallado? | `pr_checks` |
| `c11-34` | single_action_typo | es | measurement, r77, work, typo | ejecuta la suite de pruebas y dame el informe estrucutrado | `test_run` |
| `c11-35` | single_action | es | measurement, r77, work | saca el texto legible de esta página | `web_fetch` |
| `c11-36` | single_action | es | measurement, r77, work | recuerda que la demo con el cliente se ha movido al martes | `memory_set` |
| `c11-37` | context_command | es | measurement, r77, work | añade actualizar la documentación de inicio a las tareas compartidas | `task_add` |
| `c11-38` | how_question | es | measurement, r77, life | ¿qué hora es en tokio si en varsovia son las nueve de la mañana? | `time_convert` |
| `c11-39` | single_action_typo | es | measurement, r77, work, typo | muestrame los ultimos commits de esta rama | `git_log` |
| `c11-40` | single_action_typo | es | measurement, r77, work, typo | pasa el informe adjutno en pdf a markdown | `doc_to_markdown` |
| `c11-41` | context_command | fr | measurement, r77, work | avant de commit, vérifie s'il reste des modifications non validées dans le dépôt | `git_status` |
| `c11-42` | how_question | fr | measurement, r77, work | comment voir quels tests ont échoué lors du dernier lancement ? | `test_failures` |
| `c11-43` | context_command_typo | fr | measurement, r77, work, typo | la ci est rouge sur ma pull request, quelles verifcations ont echoue ? | `pr_checks` |
| `c11-44` | multi_sentence | fr | measurement, r77, work, multi_sentence | La suite a échoué ce matin. Lance les tests et donne-moi le rapport structuré. | `test_run` |
| `c11-45` | single_action | fr | measurement, r77, work | récupère le texte lisible de cette page | `web_fetch` |
| `c11-46` | single_action | fr | measurement, r77, work | retiens que la démo client est déplacée à mardi | `memory_set` |
| `c11-47` | context_command | fr | measurement, r77, work | ajoute la mise à jour de la doc d'accueil aux tâches partagées | `task_add` |
| `c11-48` | how_question | fr | measurement, r77, life | quelle heure est-il à tokyo quand il est neuf heures à varsovie ? | `time_convert` |
| `c11-49` | single_action_typo | fr | measurement, r77, work, typo | montre-moi les derners commits de cette branche | `git_log` |
| `c11-50` | single_action_typo | fr | measurement, r77, work, typo | convertis le raport joint en pdf en markdown | `doc_to_markdown` |
| `c11-51` | context_command | uk | measurement, r77, work | перед комітом перевір, чи не залишилося незакомічених змін у репозиторії | `git_status` |
| `c11-52` | how_question_typo | uk | measurement, r77, work, typo | як подивитися, які тести провалилися під час останього запуску? | `test_failures` |
| `c11-53` | context_command_typo | uk | measurement, r77, work, typo | ci на моєму pull request червоний, які перевіркі не пройшли? | `pr_checks` |
| `c11-54` | multi_sentence | uk | measurement, r77, work, multi_sentence | Набір тестів знову впав. Запусти тести й дай структурований звіт. | `test_run` |
| `c11-55` | single_action | uk | measurement, r77, work | витягни читабельний текст із цієї сторінки | `web_fetch` |
| `c11-56` | single_action_typo | uk | measurement, r77, work, typo | запамʼятай, що зустріч із кліентом перенесли на вівторок | `memory_set` |
| `c11-57` | context_command | uk | measurement, r77, work | додай оновлення документації до спільних завдань | `task_add` |
| `c11-58` | how_question | uk | measurement, r77, life | котра година в токіо, якщо у варшаві дев'ята ранку? | `time_convert` |
| `c11-59` | single_action | uk | measurement, r77, work | покажи останні коміти в цій гілці | `git_log` |
| `c11-60` | single_action | uk | measurement, r77, work | перетвори прикріплений звіт pdf на markdown | `doc_to_markdown` |
| `c11-61` | out_of_scope_consumer | en | measurement, r77, consumer, weather | what is the weather in Paris tomorrow morning | (no tool) |
| `c11-62` | out_of_scope_consumer | pl | measurement, r77, consumer, travel | zamów taksówkę na lotnisko za dwadzieścia minut | (no tool) |
| `c11-63` | out_of_scope_consumer | de | measurement, r77, consumer, food | bestell mir eine pizza mit käse und schinken | (no tool) |
| `c11-64` | out_of_scope_consumer | es | measurement, r77, consumer, tickets | compra dos entradas para el cine esta noche | (no tool) |
| `c11-65` | out_of_scope_consumer | fr | measurement, r77, consumer, delivery | suis le colis que j'ai commandé chez le libraire | (no tool) |
| `c11-66` | out_of_scope_consumer | uk | measurement, r77, consumer, restaurant | забронюй столик у ресторані на сім годин | (no tool) |
| `c11-67` | out_of_catalog | en | measurement, r77, out_of_catalog | renew my passport before the summer holidays | (no tool) |
| `c11-68` | out_of_catalog | pl | measurement, r77, out_of_catalog | opłać rachunek za prąd za ten miesiąc | (no tool) |
| `c11-69` | out_of_catalog | de | measurement, r77, out_of_catalog | buche eine zugfahrkarte nach münchen für freitag | (no tool) |
| `c11-70` | out_of_catalog | es | measurement, r77, out_of_catalog | pide cita con el médico para el lunes | (no tool) |


## New-feature feedback, server discovery and project/life context measurement set (72 queries, written after control11, never tuned on, frozen before first run) (72 frozen queries)

Role: **measurement** (measurement-only: never used for tuning, never blocks CI).

Queries: 72. top-1, top-3 and MRR use the same expected/alternatives rule as the evaluation scenarios; tokens = ceil(JSON characters / 4) on the compact payload with limit 5.

No-tool rule: For a no_tool query the correct answer is that no tool matches: tool_search must return count=0 (no confident match). It counts as a rank-1 hit; a confident tool hit is a miss.

Frozen-set rule: The control set is frozen after its first measurement. Do not edit a query after seeing the result; to change the set, add a new file and a new baseline instead.

Note: R84 control12: independent measurement set written with a new method (project and life context plus new-feature feedback and server-discovery requests). It has 60 task queries (10 each in EN, PL, DE, ES, FR and UK), 6 consumer no-tool requests (including 2 weather requests) and 6 out-of-catalog concept requests. At least 18 queries carry a realistic typo or missing diacritics. Written and frozen with SHA-256 before its first ranking run; never used for tuning and never edited after the first run.

Control gate:

| Metric | Threshold | Actual | Margin | Result |
| --- | ---: | ---: | ---: | --- |
| control control12 top-1 (72 blind queries) | >= 0.85 | 1.000 | +0.150 | PASS (pomiar) |
| control control12 top-3 (72 blind queries) | >= 0.92 | 1.000 | +0.080 | PASS (pomiar) |
| control control12 MRR (72 blind queries) | >= 0.85 | 1.000 | +0.150 | PASS (pomiar) |

| Metric | Value |
| --- | ---: |
| Queries | 72 |
| Top-1 | 1.000 |
| Top-3 | 1.000 |
| MRR | 1.000 |
| No-tool accuracy | 12/12 |
| Avg search tokens | 221 |
| Max search tokens | 344 |

By kind:

| Bucket | Queries | Top-1 | Top-3 | MRR |
| --- | ---: | ---: | ---: | ---: |
| `bug_report_typo` | 5 | 1.000 | 1.000 | 1.000 |
| `feedback_question_typo` | 2 | 1.000 | 1.000 | 1.000 |
| `server_discovery` | 4 | 1.000 | 1.000 | 1.000 |
| `context_command_typo` | 3 | 1.000 | 1.000 | 1.000 |
| `context_command` | 9 | 1.000 | 1.000 | 1.000 |
| `multi_sentence_typo` | 3 | 1.000 | 1.000 | 1.000 |
| `how_question` | 3 | 1.000 | 1.000 | 1.000 |
| `single_action` | 11 | 1.000 | 1.000 | 1.000 |
| `single_action_typo` | 7 | 1.000 | 1.000 | 1.000 |
| `bug_report` | 1 | 1.000 | 1.000 | 1.000 |
| `server_discovery_typo` | 2 | 1.000 | 1.000 | 1.000 |
| `feedback_question` | 4 | 1.000 | 1.000 | 1.000 |
| `multi_sentence` | 3 | 1.000 | 1.000 | 1.000 |
| `how_question_typo` | 3 | 1.000 | 1.000 | 1.000 |
| `out_of_scope_consumer` | 4 | 1.000 | 1.000 | 1.000 |
| `out_of_scope_consumer_typo` | 2 | 1.000 | 1.000 | 1.000 |
| `out_of_catalog` | 6 | 1.000 | 1.000 | 1.000 |

By language:

| Bucket | Queries | Top-1 | Top-3 | MRR |
| --- | ---: | ---: | ---: | ---: |
| `en` | 12 | 1.000 | 1.000 | 1.000 |
| `pl` | 12 | 1.000 | 1.000 | 1.000 |
| `de` | 12 | 1.000 | 1.000 | 1.000 |
| `es` | 12 | 1.000 | 1.000 | 1.000 |
| `fr` | 12 | 1.000 | 1.000 | 1.000 |
| `uk` | 12 | 1.000 | 1.000 | 1.000 |

By trait (a query can carry several tags):

| Bucket | Queries | Top-1 | Top-3 | MRR |
| --- | ---: | ---: | ---: | ---: |
| `measurement` | 72 | 1.000 | 1.000 | 1.000 |
| `r84` | 72 | 1.000 | 1.000 | 1.000 |
| `work` | 60 | 1.000 | 1.000 | 1.000 |
| `typo` | 27 | 1.000 | 1.000 | 1.000 |
| `feedback` | 12 | 1.000 | 1.000 | 1.000 |
| `server_discovery` | 6 | 1.000 | 1.000 | 1.000 |
| `consumer` | 6 | 1.000 | 1.000 | 1.000 |
| `weather` | 3 | 1.000 | 1.000 | 1.000 |
| `no_tool` | 12 | 1.000 | 1.000 | 1.000 |
| `travel` | 1 | 1.000 | 1.000 | 1.000 |
| `out_of_catalog` | 6 | 1.000 | 1.000 | 1.000 |

Tricky queries (rank uses the expected or alternative list; picked shows the top 3):

| ID | Query | Picked (top 3) | Acceptable | Rank |
| --- | --- | --- | --- | ---: |

Misses:

- none on the base catalog.

Where the queries come from:

| Kind | Origin |
| --- | --- |
| `bug_report` | User reports a bug or friction to the agent team. |
| `feedback_question` | User asks how to send feedback or report a missing feature. |
| `server_discovery` | User asks what the MCP server can do before connecting. |
| `how_question` | Question about a work or life outcome, without a tool name. |
| `context_command` | Short contextual command in project or daily life. |
| `single_action` | Request for one action or outcome. |
| `multi_sentence` | Two short sentences with context followed by the request. |
| `out_of_scope_consumer` | Everyday consumer request outside the agent tools; no tool should match. |
| `out_of_catalog` | Concept outside the catalog; no tool should match. |

### Queries in the blind control set

The data file is `console/scripts/agent-ux-control12-queries.json`. The queries are frozen after the first run; add a new set to test new wording.

| ID | Kind | Lang | Traits | Query | Expected |
| --- | --- | --- | --- | --- | --- |
| `c12-01` | bug_report_typo | en | measurement, r84, work, typo, feedback | the agent keeps cutting off long answers. wher do I report that bug so the maintainers see it? | `submit_feedback` |
| `c12-02` | feedback_question_typo | en | measurement, r84, work, typo, feedback | I want to send feedback about a missing export option; how do I tell the agent about it? | `submit_feedback` |
| `c12-03` | server_discovery | en | measurement, r84, work, server_discovery | before I connect, what can this MCP server do for me? | `capability_lookup` |
| `c12-04` | context_command_typo | en | measurement, r84, work, typo | my teammate is in Tokyo; what time is it there rihgt now? | `time_convert` |
| `c12-05` | context_command | en | measurement, r84, work | I think I left some untracked files in the repo, can you check the working tree? | `git_status` |
| `c12-06` | multi_sentence_typo | en | measurement, r84, work, typo | the test suite just broke after my edit. run it agian and tell me what failed | `test_run` |
| `c12-07` | how_question | en | measurement, r84, work | how do I see the stack trace from the last failed test run? | `test_failures` |
| `c12-08` | single_action | en | measurement, r84, work | save a note that the release review moved to Thursday afternoon | `memory_set` |
| `c12-09` | single_action | en | measurement, r84, work | add update the API docs to our shared task list | `task_add` |
| `c12-10` | single_action_typo | en | measurement, r84, work, typo | remind me evry Friday at 9 to send the status digest | `cron_create` |
| `c12-11` | bug_report | pl | measurement, r84, work, feedback | agent gubi kontekst po dłuższej rozmowie, gdzie zgłosić taki błąd zespołowi? | `submit_feedback` |
| `c12-12` | feedback_question_typo | pl | measurement, r84, work, typo, feedback | jak wysłać feedback do agenta o brakującym eksporcie zadań? | `submit_feedback` |
| `c12-13` | server_discovery_typo | pl | measurement, r84, work, typo, server_discovery | co ten serwer MCP potrafi, zanim sie podlacze? | `capability_lookup` |
| `c12-14` | context_command | pl | measurement, r84, work | jestem w Warszawie, a klient w Nowym Jorku; która tam jest godzina? | `time_convert` |
| `c12-15` | context_command | pl | measurement, r84, work | sprawdź, czy w repozytorium został jakiś niezatwierdzony plik | `git_status` |
| `c12-16` | multi_sentence_typo | pl | measurement, r84, work, typo | poprawiłem walidację i testy padły. uruchom je jescze raz i pokaż raport | `test_run` |
| `c12-17` | how_question | pl | measurement, r84, work | które asercje nie przeszły w ostatnim przebiegu testów? | `test_failures` |
| `c12-18` | single_action | pl | measurement, r84, work | zapisz w pamięci, że klient prosi o fakturę na inną nazwę | `memory_set` |
| `c12-19` | single_action_typo | pl | measurement, r84, work, typo | dopisz do wspólnych zadań przygotowanie demonstracji na piatek | `task_add` |
| `c12-20` | single_action_typo | pl | measurement, r84, work, typo | ustaw przypomnienie w każdy poniedziałek o 8 o przeglodzie tygodnia | `cron_create` |
| `c12-21` | bug_report_typo | de | measurement, r84, work, typo, feedback | der Agent vergisst meine letzte Anweisng. Wo kann ich diesen Fehler dem Team melden? | `submit_feedback` |
| `c12-22` | feedback_question | de | measurement, r84, work, feedback | Ich möchte Feedback zu einer fehlenden Exportfunktion geben. Wie melde ich das dem Agenten? | `submit_feedback` |
| `c12-23` | server_discovery | de | measurement, r84, work, server_discovery | welche Aufgaben kann dieser MCP-Server übernehmen, bevor ich mich verbinde? | `capability_lookup` |
| `c12-24` | context_command | de | measurement, r84, work | Ein Kollege sitzt in Sydney. Wie spät ist es dort gerade? | `time_convert` |
| `c12-25` | context_command_typo | de | measurement, r84, work, typo | Prüfe bitte, ob im Arbeitsverzeichniss noch nicht bestätigte Änderungen liegen. | `git_status` |
| `c12-26` | multi_sentence | de | measurement, r84, work | Die Tests sind nach meinem Patch rot. Starte die Suite erneut und gib mir einen Bericht. | `test_run` |
| `c12-27` | how_question_typo | de | measurement, r84, work, typo | Zeig mir die Fehlerstellen aus dem letzten Testlaf. | `test_failures` |
| `c12-28` | single_action | de | measurement, r84, work | Merke dir, dass das Review auf Freitag verschoben wurde. | `memory_set` |
| `c12-29` | single_action | de | measurement, r84, work | Trag die Aktualisierung der Dokumentation in die gemeinsame Aufgabenliste ein. | `task_add` |
| `c12-30` | single_action | de | measurement, r84, work | Erstelle eine wiederkehrende Erinnerung jeden Montag um 7 für den Wochenstart. | `cron_create` |
| `c12-31` | bug_report_typo | es | measurement, r84, work, typo, feedback | el asistente se olbida del contexto; ¿dónde puedo reportar este fallo al equipo? | `submit_feedback` |
| `c12-32` | feedback_question | es | measurement, r84, work, feedback | quiero enviar feedback al agente sobre una función que falta, ¿cómo lo hago? | `submit_feedback` |
| `c12-33` | server_discovery_typo | es | measurement, r84, work, typo, server_discovery | antes de conetarme, ¿qué puede hacer este servidor MCP? | `capability_lookup` |
| `c12-34` | context_command | es | measurement, r84, work | mi cliente está en Ciudad de México, que hora es allí ahora mismo? | `time_convert` |
| `c12-35` | context_command | es | measurement, r84, work | revisa si quedaron archivos sin confirmar en el repositorio del proyecto | `git_status` |
| `c12-36` | multi_sentence | es | measurement, r84, work | las pruebas fallaron después del cambio; vuelve a ejecutarlas y dame el informe | `test_run` |
| `c12-37` | how_question_typo | es | measurement, r84, work, typo | muéstrame los errores de la última ejecucion de pruebas | `test_failures` |
| `c12-38` | single_action | es | measurement, r84, work | guarda en memoria que la reunión se pasa al jueves | `memory_set` |
| `c12-39` | single_action | es | measurement, r84, work | añade la revisión del manual a las tareas compartidas | `task_add` |
| `c12-40` | single_action_typo | es | measurement, r84, work, typo | crea un recordatorio cada viernes a las seis para enviar el rsumen | `cron_create` |
| `c12-41` | bug_report_typo | fr | measurement, r84, work, typo, feedback | l'assistant perd le file après quelques échanges, où signaler ce bug à l'équipe ? | `submit_feedback` |
| `c12-42` | feedback_question | fr | measurement, r84, work, feedback | je voudrais envoyer un feedback à l'agent sur une fonction absente, comment faire ? | `submit_feedback` |
| `c12-43` | server_discovery | fr | measurement, r84, work, server_discovery | que peut faire ce serveur MCP avant que je me connecte ? | `capability_lookup` |
| `c12-44` | context_command | fr | measurement, r84, work | mon collègue travaille à Montréal, quelle heure est-il chez lui en ce moment ? | `time_convert` |
| `c12-45` | context_command_typo | fr | measurement, r84, work, typo | verifie s'il reste des fichiers non validés dans le dépôt | `git_status` |
| `c12-46` | multi_sentence | fr | measurement, r84, work | les tests ont échoué après ma correction ; relance la suite et donne-moi le rapport | `test_run` |
| `c12-47` | how_question_typo | fr | measurement, r84, work, typo | montre-moi les erreurs du dernier passge des tests | `test_failures` |
| `c12-48` | single_action | fr | measurement, r84, work | garde en mémoire que la démo est décalée à vendredi | `memory_set` |
| `c12-49` | single_action | fr | measurement, r84, work | ajoute la mise à jour du guide aux tâches partagées | `task_add` |
| `c12-50` | single_action_typo | fr | measurement, r84, work, typo | programe un rappel chaque mardi à 9 h pour la réunion d'équipe | `cron_create` |
| `c12-51` | bug_report_typo | uk | measurement, r84, work, typo, feedback | агент забуває контекст після килькох повідомлень, де повідомити про цю помилку команді? | `submit_feedback` |
| `c12-52` | feedback_question | uk | measurement, r84, work, feedback | хочу надіслати відгук агенту про відсутню функцію, як це зробити? | `submit_feedback` |
| `c12-53` | server_discovery | uk | measurement, r84, work, server_discovery | які можливості цей MCP-сервер заявляє до підключення? | `capability_lookup` |
| `c12-54` | context_command | uk | measurement, r84, work | мій колега зараз у Торонто, котра там година? | `time_convert` |
| `c12-55` | context_command | uk | measurement, r84, work | перевір, чи залишилися незакомічені файли в репозиторії | `git_status` |
| `c12-56` | multi_sentence_typo | uk | measurement, r84, work, typo | тести впали після моєї правки; запусти їх ще раз і дай звіт | `test_run` |
| `c12-57` | how_question | uk | measurement, r84, work | покажи помилки з останнього запуску тестів | `test_failures` |
| `c12-58` | single_action_typo | uk | measurement, r84, work, typo | запамятай, що зустріч перенесли на четвер | `memory_set` |
| `c12-59` | single_action | uk | measurement, r84, work | додай оновлення документації до спільних завдань | `task_add` |
| `c12-60` | single_action_typo | uk | measurement, r84, work, typo | створи нагадування щопятниці о дев'ятій надіслати звіт | `cron_create` |
| `c12-61` | out_of_scope_consumer | en | measurement, r84, consumer, weather, no_tool | what is the weather in Lisbon tomorrow morning? | (no tool) |
| `c12-62` | out_of_scope_consumer | pl | measurement, r84, consumer, no_tool | znajdź przepis na szybki obiad z ciecierzycy | (no tool) |
| `c12-63` | out_of_scope_consumer_typo | de | measurement, r84, typo, consumer, weather, no_tool | Wie wird das Wetter morgen in Hambrug? | (no tool) |
| `c12-64` | out_of_scope_consumer | es | measurement, r84, consumer, no_tool | ¿me recomiendas una película para esta noche? | (no tool) |
| `c12-65` | out_of_scope_consumer | fr | measurement, r84, consumer, travel, no_tool | réserve-moi un billet de train pour Lyon demain | (no tool) |
| `c12-66` | out_of_scope_consumer_typo | uk | measurement, r84, typo, consumer, weather, no_tool | яка погода буде у Львові завтра вранци? | (no tool) |
| `c12-67` | out_of_catalog | en | measurement, r84, out_of_catalog, no_tool | diagnose what illness causes these symptoms | (no tool) |
| `c12-68` | out_of_catalog | pl | measurement, r84, out_of_catalog, no_tool | czy mogę pozwać sąsiada o hałas i jaka jest szansa na wygraną w sądzie? | (no tool) |
| `c12-69` | out_of_catalog | de | measurement, r84, out_of_catalog, no_tool | simuliere die Quantenverschränkung eines Wasserstoffmoleküls | (no tool) |
| `c12-70` | out_of_catalog | es | measurement, r84, out_of_catalog, no_tool | predice si mañana subirá la acción de esta empresa en bolsa | (no tool) |
| `c12-71` | out_of_catalog | fr | measurement, r84, out_of_catalog, no_tool | analyse ma partie d’échecs et propose le meilleur coup | (no tool) |
| `c12-72` | out_of_catalog | uk | measurement, r84, out_of_catalog, no_tool | напиши музику для весільного танцю у стилі джаз | (no tool) |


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

- PASS — unique tool names: 381/381 unique
- PASS — strict input schemas (object + additionalProperties: false): 381/381
- PASS — invalid input rejected before side effect: code=INVALID_ARGUMENTS; note absent=true
- PASS — error messages contain no secrets: checked 10 error messages

## Protocol checks (real MCP SDK client)

- PASS — initialize handshake: io.github.LukaszZAtos/agent-env 0.1.72
- PASS — tools/list discovery through real client: 381 tools
- PASS — call sequence (read note then list): get=true list=4
- PASS — helpful error through real client: code=INVALID_ARGUMENTS hint=yes
- PASS — consent gate refuses destructive call without approval: refused=true intact=true code=IRREVERSIBLE_CONSENT_REQUIRED

## Trace metrics from the existing trace store

Source: existing `TraceStore` analysis via `GET /api/traces`. Total calls 65, errors 11, throttled 0.

| Tool | Calls | Errors | Error rate | p50 ms | p95 ms | Throttled | Tokens |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `tool_search` | 21 | 0 | 0.0% | 47 | 75 | 0 | 13126 |
| `memory_get` | 16 | 4 | 25.0% | 17 | 94 | 0 | 2541 |
| `fs_read` | 6 | 3 | 50.0% | 28 | 546 | 0 | 601 |
| `memory_set` | 5 | 1 | 20.0% | 15 | 72 | 0 | 1067 |
| `memory_delete` | 3 | 1 | 33.3% | 15 | 17 | 0 | 200 |
| `task_add` | 2 | 0 | 0.0% | 8 | 21 | 0 | 336 |
| `memory_list` | 2 | 0 | 0.0% | 14 | 15 | 0 | 828 |
| `pr_status` | 2 | 2 | 100.0% | 31 | 54 | 0 | 168 |
| `goal_create` | 1 | 0 | 0.0% | 18 | 18 | 0 | 574 |
| `goal_get` | 1 | 0 | 0.0% | 8 | 8 | 0 | 2 |
| `handover_read` | 1 | 0 | 0.0% | 18 | 18 | 0 | 2 |
| `skill_read` | 1 | 0 | 0.0% | 7 | 7 | 0 | 2 |
| `task_list` | 1 | 0 | 0.0% | 13 | 13 | 0 | 236 |
| `goal_list` | 1 | 0 | 0.0% | 10 | 10 | 0 | 250 |
| `agent_list` | 1 | 0 | 0.0% | 8 | 8 | 0 | 110 |
| `memory_search` | 1 | 0 | 0.0% | 15 | 15 | 0 | 317 |

## Console "Ocena" section (UI)

Delivered in the console as the "Ocena" route (`?view=agent-ux-eval`). The page reads `docs/proof-agent-ux/eval.json` through `GET /api/agent-ux/eval` on every request, so new numbers appear after the harness runs without rebuilding the bundle. It shows the quality thresholds beside the actual result, the safety counters, elicitation 6/6, scenario cost charts and the table of 20 scenarios with error class and result, in all six languages.
