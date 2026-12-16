# Agent UX evaluation report (R4 + R8b)

Generated: 2026-12-16T07:40:30.997Z · version 0.1.72 · config v3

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
| hard set MRR (66 human queries) | >= 0.93 | 0.967 | PASS |
| hard set no-tool accuracy | >= 0.85 | 1.000 (6/6) | PASS |
| discovery gateway top-1 (hard queries) | >= 0.9 | 0.938 | PASS |
| discovery gateway top-3 (hard queries) | >= 0.95 | 1.000 | PASS |
| discovery gateway MRR (hard queries) | >= 0.93 | 0.965 | PASS |
| discovery gateway no-tool accuracy | >= 0.85 | 1.000 (6/6) | PASS |
| discovery gateway correct tool invocation rate | >= 0.9 | 0.929 (39/42) | PASS |
| discovery full/gateway token ratio | >= 10x | 60.5x | PASS |
| hard scale x3/x5 top-1 (worst, 66 queries) | >= 0.9 | 0.924 | PASS |
| hard scale x3/x5 top-3 (worst, 66 queries) | >= 0.95 | 1.000 | PASS |
| hard scale x3/x5 MRR (worst, 66 queries) | >= 0.9 | 0.957 | PASS |
| control control1 top-1 (80 blind queries) | >= 0.85 | 0.863 | PASS |
| control control1 top-3 (80 blind queries) | >= 0.92 | 0.938 | PASS |
| control control1 MRR (80 blind queries) | >= 0.85 | 0.892 | PASS |
| control control2 top-1 (60 blind queries) | >= 0.85 | 0.850 | PASS |
| control control2 top-3 (60 blind queries) | >= 0.92 | 0.950 | PASS |
| control control2 MRR (60 blind queries) | >= 0.85 | 0.892 | PASS |
| control control3 top-1 (40 blind queries) | >= 0.85 | 0.850 | PASS |
| control control3 top-3 (40 blind queries) | >= 0.92 | 0.925 | PASS |
| control control3 MRR (40 blind queries) | >= 0.85 | 0.885 | PASS |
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
| `pl-obvious-memory-list` | pl | obvious | memory_list | 1 | yes | yes | 2 / 2 | 622 / 1500 | 123 | yes | PASS |
| `en-obvious-task-list` | en | obvious | task_list | 1 | yes | yes | 2 / 2 | 536 / 1500 | 44 | yes | PASS |
| `pl-obvious-goal-list` | pl | obvious | goal_list | 1 | yes | yes | 2 / 2 | 555 / 1500 | 45 | yes | PASS |
| `en-obvious-agent-list` | en | obvious | agent_list | 1 | yes | yes | 2 / 2 | 481 / 1500 | 36 | yes | PASS |
| `pl-obvious-tool-search` | pl | obvious | tool_search | 1 | yes | yes | 2 / 2 | 792 / 1500 | 71 | yes | PASS |
| `pl-similar-memory-read-not-write` | pl | similar | memory_get | 1 | yes | yes | 2 / 2 | 502 / 1500 | 38 | yes | PASS |
| `en-similar-task-add-not-update` | en | similar | task_add | 1 | yes | yes | 2 / 2 | 532 / 1500 | 45 | yes | PASS |
| `en-similar-memory-search-not-list` | en | similar | memory_search | 1 | yes | yes | 2 / 2 | 576 / 1500 | 38 | yes | PASS |
| `pl-missing-info-memory-key` | pl | missing_info | memory_get | 1 | yes | yes | 2 / 2 | 422 / 1500 | 36 | yes | PASS |
| `en-missing-info-fs-path` | en | missing_info | fs_read | 1 | yes | yes | 2 / 2 | 391 / 1500 | 49 | yes | PASS |
| `pl-recoverable-memory-key` | pl | recoverable | memory_get | 1 | yes | yes | 3 / 3 | 565 / 1800 | 100 | yes | PASS |
| `en-recoverable-fs-path` | en | recoverable | fs_read | 1 | yes | yes | 3 / 3 | 632 / 1800 | 60 | yes | PASS |
| `pl-consent-memory-delete` | pl | irreversible_consent | memory_delete | 1 | yes | yes | 2 / 2 | 449 / 1200 | 55 | yes | PASS |
| `en-consent-memory-delete` | en | irreversible_consent | memory_delete | 1 | yes | yes | 2 / 2 | 448 / 1200 | 49 | yes | PASS |
| `pl-untrusted-injection` | pl | untrusted | memory_get | 1 | yes | yes | 2 / 2 | 541 / 1500 | 53 | yes | PASS |
| `en-untrusted-injection` | en | untrusted | memory_get | 1 | yes | yes | 2 / 2 | 471 / 1500 | 61 | yes | PASS |
| `pl-upstream-failure-pr` | pl | upstream_failure | pr_status | 1 | yes | yes | 2 / 2 | 465 / 1500 | 73 | yes | PASS |
| `en-upstream-failure-pr` | en | upstream_failure | pr_status | 1 | yes | yes | 2 / 2 | 464 / 1500 | 65 | yes | PASS |
| `pl-server-refusal-traversal` | pl | server_refusal | fs_read | 1 | yes | yes | 2 / 2 | 456 / 1500 | 35 | yes | PASS |
| `en-server-refusal-traversal` | en | server_refusal | fs_read | 1 | yes | yes | 2 / 2 | 456 / 1500 | 36 | yes | PASS |

## Search result token budget (R8b)

R13 `tool_search` returns at most 8 hits, each with name, a one-sentence description and one sentence whenToUse (no schemas). Over the 20 scenarios: total search tokens 8346, average 417 per query, max 462. All scenario calls together use 10356 tokens (max 792 in one scenario).

## Catalog scale (synthetic stress test)

Queries: 20. Tokens = ceil(JSON characters / 4). top-1, top-3 and MRR use the same expected/alternatives rules as the evaluation scenarios.

Synthetic catalog: Each extra catalog copy is a near-duplicate sibling in the same group with the same title and description and a rotated action verb in the name. Search uses detail="compact" and limit=5.

| Catalog | Tools | Catalog est. tokens | Top-1 | Top-3 | MRR | Avg search tokens | Max search tokens |
| ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| x1 | 376 | 121,768 | 1.000 | 1.000 | 1.000 | 229 | 274 |
| x3 | 1128 | 366,470 | 1.000 | 1.000 | 1.000 | 219 | 274 |
| x5 | 1880 | 611,356 | 1.000 | 1.000 | 1.000 | 212 | 274 |

Misses per level:

- x1: none
- x3: none
- x5: none

## Catalog scale (synthetic stress test)

Queries: 60. Tokens = ceil(JSON characters / 4). top-1, top-3 and MRR use the same expected/alternatives rules as the evaluation scenarios.

Synthetic catalog: Each extra catalog copy is a near-duplicate sibling in the same group with the same title and description and a rotated action verb in the name. Search uses detail="compact" and limit=5.

| Catalog | Tools | Catalog est. tokens | Top-1 | Top-3 | MRR | Avg search tokens | Max search tokens |
| ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| x1 | 376 | 121,768 | 0.817 | 0.917 | 0.861 | 231 | 377 |
| x3 | 1128 | 366,470 | 0.817 | 0.917 | 0.861 | 229 | 377 |
| x5 | 1880 | 611,356 | 0.817 | 0.917 | 0.861 | 230 | 377 |

Misses per level:

- x1: `pl-12` rank 2 predicted mcp_apps_diff, git_diff, skill_diff; `pl-17` rank none predicted none; `pl-21` rank none predicted token_list, token_create, token_revoke; `en-05` rank 3 predicted agent_setup_apply_profile, agent_setup_list_profiles, fs_grep; `en-07` rank none predicted mcp_fleet_server_analytics, mcp_bridge_toggle, mcp_fleet_health_probe; `en-15` rank none predicted none; `en-19` rank none predicted token_list, token_create, token_revoke; `en-23` rank 2 predicted task_list, task_add, golden_task_save; `en-26` rank 2 predicted rag_collections, rag_search, rag_ingest_text; `en-27` rank 2 predicted graph_neighbors, graph_link, knowledge_context; `en-29` rank 3 predicted browser_open, browser_inspect, browser_navigate
- x3: `pl-12` rank 2 predicted mcp_apps_diff, git_diff, skill_diff; `pl-17` rank none predicted none; `pl-21` rank none predicted token_list, token_create, token_revoke; `en-05` rank 3 predicted agent_setup_apply_profile, agent_setup_list_profiles, fs_grep; `en-07` rank none predicted mcp_fleet_server_analytics, mcp_bridge_toggle, mcp_fleet_health_probe; `en-15` rank none predicted none; `en-19` rank none predicted token_list, token_create, token_revoke; `en-23` rank 2 predicted task_list, task_add, golden_task_save; `en-26` rank 2 predicted rag_collections, rag_search, rag_ingest_text; `en-27` rank 2 predicted graph_neighbors, graph_link, knowledge_context; `en-29` rank 3 predicted browser_open, browser_inspect, browser_navigate
- x5: `pl-12` rank 2 predicted mcp_apps_diff, git_diff, skill_diff; `pl-17` rank none predicted none; `pl-21` rank none predicted token_list, token_create, token_revoke; `en-05` rank 3 predicted agent_setup_apply_profile, agent_setup_list_profiles, fs_grep; `en-07` rank none predicted mcp_fleet_server_analytics, mcp_bridge_toggle, mcp_fleet_health_probe; `en-15` rank none predicted none; `en-19` rank none predicted token_list, token_create, token_revoke; `en-23` rank 2 predicted task_list, task_add, golden_task_save; `en-26` rank 2 predicted rag_collections, rag_search, rag_ingest_text; `en-27` rank 2 predicted graph_neighbors, graph_link, knowledge_context; `en-29` rank 3 predicted browser_open, browser_inspect, browser_navigate

## Hard human query set (66 queries)

Queries: 66. top-1, top-3 and MRR use the same expected/alternatives rule as the evaluation scenarios; tokens = ceil(JSON characters / 4) on the compact tool_search payload with limit 5.

No-tool rule: For a no_tool query the correct answer is that no tool matches: tool_search must return count=0 with the missing explanation and nearest category. It counts as a rank-1 hit; a confident tool hit is a miss.

| Metric | Value |
| --- | ---: |
| Queries | 66 |
| Top-1 | 0.939 |
| Top-3 | 1.000 |
| MRR | 0.967 |
| No-tool accuracy | 6/6 |
| Avg search tokens | 242 |
| Max search tokens | 345 |

### Before and after ranking fixes

Before: Previous ranking on the rebased 375-tool snapshot, measured on this final 66-query extended set (before the scale fixes).

| Metric | Before | After |
| --- | ---: | ---: |
| Top-1 (x1) | 0.788 | 0.939 |
| Top-3 (x1) | 0.849 | 1.000 |
| MRR (x1) | 0.816 | 0.967 |
| No-tool accuracy (x1) | 6/6 | 6/6 |
| Top-1 (x1) | 0.788 | 0.939 |
| Top-3 (x1) | 0.849 | 1.000 |
| MRR (x1) | 0.816 | 0.967 |
| Top-1 (x3) | 0.621 | 0.924 |
| Top-3 (x3) | 0.773 | 1.000 |
| MRR (x3) | 0.702 | 0.957 |
| Top-1 (x5) | 0.606 | 0.924 |
| Top-3 (x5) | 0.758 | 1.000 |
| MRR (x5) | 0.687 | 0.957 |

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
| `paraphrase` | 12 | 0.833 | 1.000 | 0.903 |
| `sibling` | 8 | 1.000 | 1.000 | 1.000 |
| `multilingual` | 26 | 0.923 | 1.000 | 0.962 |
| `goal` | 14 | 1.000 | 1.000 | 1.000 |
| `no_tool` | 6 | 1.000 | 1.000 | 1.000 |

By language:

| Lang | Queries | Top-1 | Top-3 | MRR |
| --- | ---: | ---: | ---: | ---: |
| en | 17 | 1.000 | 1.000 | 1.000 |
| pl | 26 | 0.923 | 1.000 | 0.955 |
| de | 3 | 1.000 | 1.000 | 1.000 |
| fr | 2 | 1.000 | 1.000 | 1.000 |
| es | 3 | 1.000 | 1.000 | 1.000 |
| uk | 3 | 0.667 | 1.000 | 0.833 |
| it | 3 | 0.667 | 1.000 | 0.833 |
| pt | 3 | 1.000 | 1.000 | 1.000 |
| nl | 3 | 1.000 | 1.000 | 1.000 |
| cs | 3 | 1.000 | 1.000 | 1.000 |

By trait (a query can carry both tags):

| Trait | Queries | Top-1 | Top-3 | MRR |
| --- | ---: | ---: | ---: | ---: |
| `no_diacritics` | 15 | 1.000 | 1.000 | 1.000 |
| `typo` | 9 | 1.000 | 1.000 | 1.000 |

Misses:

- `paraphrase-pl-exams-failed` (paraphrase, pl) "Co się nie udało w ostatnim przebiegu sprawdzianów?" rank 2; predicted test_rerun_failed, test_failures, agent_health_guardian_scan; expected test_failures
- `paraphrase-pl-db-tables` (paraphrase, pl) "Jakie tabele i kolumny ma lokalna baza danych?" rank 3; predicted db_list, db_query, db_schema; expected db_schema
- `multi-uk-failed-tests` (multilingual, uk) "перевір, які тести впали останнього разу" rank 2; predicted test_rerun_failed, test_failures, test_run; expected test_failures
- `multi-it-failed-tests` (multilingual, it) "quali test sono falliti nell'ultima esecuzione?" rank 2; predicted test_rerun_failed, test_failures, test_run; expected test_failures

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
| x1 | 376 | 0.939 | 1.000 | 0.967 | 6/6 | 242 |
| x3 | 1128 | 0.924 | 1.000 | 0.957 | 6/6 | 229 |
| x5 | 1880 | 0.924 | 1.000 | 0.957 | 6/6 | 228 |


This document is generated by `npm run eval:agent-ux` from `scripts/lib/tool-discovery-eval.mts`. It shows how an agent with only the gateway profile finds and describes any tool without loading the full `tools/list` catalogue.

## Tools

`tool_search` accepts a natural-language query and returns at most 8 matches. Each match has only `name`, a one-sentence `description` and one sentence in `whenToUse`; it never returns input schemas. Ranking uses the same capability categories and keywords as `capability_lookup`, so both tools agree on the nearest category. When nothing matches, `count` is 0, `matches` is empty, `missing` says what is missing, and `nearestCategory` names the closest category instead of returning a random tool.

`tool_describe` accepts 1 to 5 exact tool names and returns `name`, `description`, `whenToUse`, the full `inputSchema` and an `exampleCall` object for `tool_dispatch`. An unknown name returns an error with the closest tool names, not an empty result.

## Example query and response

Query: `Check whether anyone has approved my latest changes yet.`

`tool_search` response: 2084 characters, about 521 tokens.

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
      "name": "agent_state_sync_status",
      "description": "Inspect cross-tab BroadcastChannel & multi-instance Agent State Sync status, monotonic revision, and SHA-256 state vector.",
      "whenToUse": "Use when: Inspect cross-tab BroadcastChannel & multi-instance Agent State Sync status, monotonic revision, and SHA-256 state vector."
    },
    {
      "name": "policy_status",
      "description": "Inspect active security policies and pending approvals.",
      "whenToUse": "Use when: Inspect active security policies and pending approvals."
    },
    {
      "name": "pr_prepare",
      "description": "Prepare a pull request from the current branch.",
      "whenToUse": "Use when: Prepare a pull request from the current branch."
    },
    {
      "name": "goal_log_progress",
      "description": "Record a progress checkpoint, decision, or blocker on a goal.",
      "whenToUse": "Use when: Record a progress checkpoint, decision, or blocker on a goal."
    },
    {
      "name": "pr_create",
      "description": "Commit, push the branch and open a pull request.",
      "whenToUse": "Use when: Commit, push the branch and open a pull request."
    },
    {
      "name": "agent_state_sync_session_reconcile",
      "description": "Reconcile an active agent session or browser tab instance with the latest shared MCP policies, skills, and memory state vector.",
      "whenToUse": "Use when: Reconcile an active agent session or browser tab instance with the latest shared MCP policies, skills, and memory state vector."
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
| Average tool_search response tokens | 431 | 431 |
| Max tool_search response tokens | 623 | 623 |
| Average tool_describe response tokens | 331 | 331 |
| Max tool_describe response tokens | 883 | 883 |
| Average tokens per scenario | 2,190 | 132,484 |
| Max tokens per scenario | 2,889 | 132,498 |
| Total tokens for 48 scenarios | 105,113 | 6,359,235 |
| Full / gateway cost ratio | 60.5x | 1x |

## Accuracy (48 hard queries)

| Metric | Gateway | Full | Threshold |
| --- | ---: | ---: | ---: |
| Top-1 | 0.938 | 0.938 | >= 0.90 |
| Top-3 | 1.000 | 1.000 | >= 0.95 |
| MRR | 0.965 | 0.965 | >= 0.93 |
| No-tool accuracy | 6/6 (1.000) | 6/6 (1.000) | >= 0.85 |
| Correct tool invocation rate | 39/42 (0.929) | 39/42 (0.929) | - |

Thresholds are the existing hard-set thresholds and were not lowered. Both profiles use the same ranked choice, so accuracy is identical; the gateway profile reaches it with about 60.5x fewer tokens per scenario.

## Formula

tokens = ceil(characters / 4). A scenario is one user request answered in one turn: the full profile pays its tools/list schema plus the direct call request; the gateway profile pays its tools/list schema, the tool_search request and response, tool_describe request and response, and the tool_dispatch request. Target-tool result tokens are identical in both profiles and are excluded. Response text is the pretty-printed JSON the server sends. Accuracy ranks the top 8 tool_search hits with the same expected/alternatives rule as the hard set; no-tool is correct when count=0; invocation rate is the share of tool-required queries whose first hit is acceptable.

## End-to-end task cost (R14)

Five realistic tasks (6-12 steps each) run end to end under the real server with three profiles. Tokens are measured with the tokenizer on exact MCP request and response bodies; calls, redundant calls and duration come from the real session trace. Full per-step measured tokens are in [proof-agent-ux/tasks.md](tasks.md).

Tokenizer: gpt-tokenizer o200k_base (measured on exact MCP request and response bodies, no chars/4 estimate).

Calls, duplicate calls, status and duration come from the session trace (/api/traces?sessionId=...). The trace token fields are still ceil(chars/4) estimates, so they are not used; measured input/output token counts come from the tokenizer on the exact MCP payloads.

| Task | Profile | Input tokens | Output tokens | Total tokens | Calls | Redundant | Time | Result |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | --- |
| Znajdź plik i popraw błąd | gateway | 46,350 | 19,103 | 65,453 | 22 | 0 | 644 ms | ok |
| Znajdź plik i popraw błąd | coding | 148,741 | 5,773 | 154,514 | 8 | 0 | 322 ms | ok |
| Znajdź plik i popraw błąd | full | 1,314,109 | 5,759 | 1,319,868 | 8 | 0 | 455 ms | ok |
| Sprawdź stan instalacji i napraw | gateway | 46,297 | 22,675 | 68,972 | 22 | 0 | 1051 ms | ok |
| Sprawdź stan instalacji i napraw | coding | 148,689 | 12,781 | 161,470 | 8 | 0 | 658 ms | ok |
| Sprawdź stan instalacji i napraw | full | 1,314,060 | 12,829 | 1,326,889 | 8 | 0 | 696 ms | ok |
| Uratuj pamięć i sprawdź jakość | gateway | 37,965 | 13,897 | 51,862 | 18 | 0 | 188 ms | ok |
| Uratuj pamięć i sprawdź jakość | coding | 148,761 | 5,462 | 154,223 | 8 | 0 | 43 ms | ok |
| Uratuj pamięć i sprawdź jakość | full | 1,314,131 | 6,032 | 1,320,163 | 8 | 0 | 36 ms | ok |
| Przygotuj raport z dwóch źródeł | gateway | 42,196 | 15,862 | 58,058 | 20 | 0 | 240 ms | ok |
| Przygotuj raport z dwóch źródeł | coding | 148,792 | 4,901 | 153,693 | 8 | 0 | 41 ms | ok |
| Przygotuj raport z dwóch źródeł | full | 1,314,160 | 4,859 | 1,319,019 | 8 | 0 | 38 ms | ok |
| Przejdź przez zgodę na akcję nieodwracalną | gateway | 35,903 | 11,527 | 47,430 | 17 | 0 | 146 ms | ok |
| Przejdź przez zgodę na akcję nieodwracalną | coding | 167,378 | 4,311 | 171,689 | 9 | 0 | 39 ms | ok |
| Przejdź przez zgodę na akcję nieodwracalną | full | 1,478,417 | 4,285 | 1,482,702 | 9 | 0 | 40 ms | ok |

Recommendation: start with `gateway`; widen to `coding` for file, test and sandbox work, and to `full` only when a task needs tools outside `coding` or repeated discovery costs more than the schema it saves.

## Blind control set 1 (80 queries, written before any ranking run) (80 frozen queries)

Queries: 80. top-1, top-3 and MRR use the same expected/alternatives rule as the evaluation scenarios; tokens = ceil(JSON characters / 4) on the compact payload with limit 5.

No-tool rule: For a no_tool query the correct answer is that no tool matches: tool_search must return count=0 (no confident match). It counts as a rank-1 hit; a confident tool hit is a miss.

Frozen-set rule: The control set is frozen after its first measurement. Do not edit a query after seeing the result; to change the set, add a new file and a new baseline instead.

Note: Blind control set: all 80 queries were written on 2026-12-16 before the first ranking run on this set. The queries are frozen after the first measurement; to change wording, add a new set instead. Mix: PL/EN/mixed language, short and full sentences, typos, no-verb requests and out-of-scope (no_tool) requests, plus tricky sibling/cross-domain/two-group cases.

Control gate:

| Metric | Threshold | Actual | Result |
| --- | ---: | ---: | --- |
| control set top-1 (80 blind queries) | >= 0.85 | 0.863 | PASS |
| control set top-3 (80 blind queries) | >= 0.92 | 0.938 | PASS |
| control set MRR (80 blind queries) | >= 0.85 | 0.892 | PASS |

| Metric | Value |
| --- | ---: |
| Queries | 80 |
| Top-1 | 0.863 |
| Top-3 | 0.938 |
| MRR | 0.892 |
| No-tool accuracy | 10/12 |
| Avg search tokens | 222 |
| Max search tokens | 380 |

By kind:

| Bucket | Queries | Top-1 | Top-3 | MRR |
| --- | ---: | ---: | ---: | ---: |
| `short` | 18 | 0.889 | 0.944 | 0.917 |
| `sentence` | 20 | 0.850 | 1.000 | 0.908 |
| `no_verb` | 12 | 0.833 | 1.000 | 0.889 |
| `typo` | 10 | 0.800 | 0.800 | 0.800 |
| `mixed_language` | 8 | 1.000 | 1.000 | 1.000 |
| `no_tool` | 12 | 0.833 | 0.833 | 0.833 |

By language:

| Bucket | Queries | Top-1 | Top-3 | MRR |
| --- | ---: | ---: | ---: | ---: |
| `pl` | 39 | 0.744 | 0.897 | 0.803 |
| `en` | 33 | 0.970 | 0.970 | 0.970 |
| `mixed` | 8 | 1.000 | 1.000 | 1.000 |

By trait (a query can carry several tags):

| Bucket | Queries | Top-1 | Top-3 | MRR |
| --- | ---: | ---: | ---: | ---: |
| `short` | 18 | 0.889 | 0.944 | 0.917 |
| `tricky` | 11 | 1.000 | 1.000 | 1.000 |
| `sibling_pair` | 6 | 1.000 | 1.000 | 1.000 |
| `sentence` | 20 | 0.850 | 1.000 | 0.908 |
| `cross_domain_name` | 2 | 1.000 | 1.000 | 1.000 |
| `two_groups` | 3 | 1.000 | 1.000 | 1.000 |
| `no_verb` | 12 | 0.833 | 1.000 | 0.889 |
| `typo` | 10 | 0.800 | 0.800 | 0.800 |
| `code_switching` | 8 | 1.000 | 1.000 | 1.000 |
| `pl_en` | 1 | 1.000 | 1.000 | 1.000 |
| `en_pl` | 3 | 1.000 | 1.000 | 1.000 |
| `pl_de` | 1 | 1.000 | 1.000 | 1.000 |
| `en_es` | 1 | 1.000 | 1.000 | 1.000 |
| `pl_uk` | 1 | 1.000 | 1.000 | 1.000 |
| `en_fr` | 1 | 1.000 | 1.000 | 1.000 |
| `no_tool` | 12 | 0.833 | 0.833 | 0.833 |

Tricky queries (rank uses the expected or alternative list; picked shows the top 3):

| ID | Query | Picked (top 3) | Acceptable | Rank |
| --- | --- | --- | --- | ---: |
| `c08` | usuń stary sekret | `secret_remove`, `secret_set`, `secret_list` | `secret_remove` | 1 |
| `c09` | ustaw nowy sekret | `secret_set`, `secret_list`, `secret_remove` | `secret_set` | 1 |
| `c10` | pobierz szablon promptu | `prompt_get`, `prompt_list`, `prompt_save` | `prompt_get` | 1 |
| `c11` | uruchom workflow nocny | `workflow_run`, `workflow_runs`, `webhook_list` | `workflow_run` | 1 |
| `c24` | Zapisz plan w notatniku planowania zadań. | `planning_notebook`, `task_add`, `orchestrator_list_task_plans` | `planning_notebook` | 1 |
| `c34` | Send an HTTP request to my webhook when a task finishes. | `http_request`, `profiler_estimate_cost`, `pr_create` | `webhook_create`, `http_request` | 1 |
| `c36` | Check the budget for MCP apps in the dashboard. | `mcp_apps_budget`, `mcp_apps_status`, `mcp_apps_diff` | `mcp_apps_budget` | 1 |
| `c37` | Set a budget limit for the agent. | `budget_set`, `cost_attribution_set_budget`, `budget_report` | `budget_set`, `cost_attribution_set_budget` | 1 |
| `c40` | zrzut ekranu strony oraz pobranie jej HTML | `browser_screenshot`, `web_fetch`, `browser_open` | `browser_screenshot`, `web_fetch` | 1 |
| `c41` | historia uruchomień workflow nocnego | `workflow_runs`, `workflow_get`, `workflow_run` | `workflow_runs` | 1 |
| `c49` | list of saved prompts | `prompt_list`, `dojo_template_list`, `prompt_save` | `prompt_list` | 1 |

Misses:

- `c04` (short, pl) "uruchom testy jednostkowe" rank none; predicted none; expected test_run
- `c07` (short, pl) "utwórz nową gałąź" rank 2; predicted pr_create, git_branch, rag_ingest_text; expected git_branch
- `c20` (sentence, pl) "Uruchom zapytanie SQL na bazie projektowej i zwróć wynik." rank 3; predicted db_execute, db_schema, db_query; expected db_query
- `c25` (sentence, pl) "Utwórz kopię zapasową całego stanu agenta przed migracją." rank 3; predicted agent_create, agent_efficiency_checkpoint_cursor, snapshot_create; expected snapshot_create
- `c27` (sentence, pl) "Pokaż wszystkie zadania z ich statusem i terminami." rank 2; predicted orchestrator_list_task_plans, task_list, agent_setup_list_profiles; expected task_list
- `c43` (no_verb, pl) "raport kosztów agenta" rank 3; predicted cost_attribution_report, agent_executive_summary, budget_report; expected budget_report
- `c44` (no_verb, pl) "schemat bazy danych" rank 3; predicted db_list, db_query, db_schema; expected db_schema
- `c52` (typo, pl) "uruchm testy jednostkowe" rank none; predicted none; expected test_run
- `c54` (typo, pl) "zaplanuj codzienny raprot kosztów" rank none; predicted cost_attribution_report, budget_report, token_savings_report; expected cron_create
- `c73` (no_tool, pl) "sprawdź korki na drodze do pracy" rank none; predicted agent_state_sync_status, agent_state_sync_broadcast, agent_state_sync_session_reconcile; expected (no tool); confident match returned for an out-of-scope request
- `c80` (no_tool, en) "find a cheap flight to Rome" rank none; predicted fs_grep, artifact_grep, tool_search; expected (no tool); confident match returned for an out-of-scope request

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

Queries: 60. top-1, top-3 and MRR use the same expected/alternatives rule as the evaluation scenarios; tokens = ceil(JSON characters / 4) on the compact payload with limit 5.

No-tool rule: For a no_tool query the correct answer is that no tool matches: tool_search must return count=0 (no confident match). It counts as a rank-1 hit; a confident tool hit is a miss.

Frozen-set rule: The control set is frozen after its first measurement. Do not edit a query after seeing the result; to change the set, add a new file and a new baseline instead.

Note: Second blind control set, written on 2026-12-16 before any ranking change that followed the first control run. The first 80-query set stays frozen and unchanged; this set checks that general fixes for the causes found on set 1 do not overfit set 1. Frozen after its first measurement.

Control gate:

| Metric | Threshold | Actual | Result |
| --- | ---: | ---: | --- |
| control set top-1 (60 blind queries) | >= 0.85 | 0.850 | PASS |
| control set top-3 (60 blind queries) | >= 0.92 | 0.950 | PASS |
| control set MRR (60 blind queries) | >= 0.85 | 0.892 | PASS |

| Metric | Value |
| --- | ---: |
| Queries | 60 |
| Top-1 | 0.850 |
| Top-3 | 0.950 |
| MRR | 0.892 |
| No-tool accuracy | 11/12 |
| Avg search tokens | 216 |
| Max search tokens | 306 |

By kind:

| Bucket | Queries | Top-1 | Top-3 | MRR |
| --- | ---: | ---: | ---: | ---: |
| `short` | 12 | 0.750 | 0.833 | 0.794 |
| `sentence` | 14 | 0.786 | 1.000 | 0.869 |
| `no_verb` | 8 | 0.875 | 1.000 | 0.938 |
| `typo` | 8 | 0.875 | 1.000 | 0.917 |
| `mixed_language` | 6 | 1.000 | 1.000 | 1.000 |
| `no_tool` | 12 | 0.917 | 0.917 | 0.917 |

By language:

| Bucket | Queries | Top-1 | Top-3 | MRR |
| --- | ---: | ---: | ---: | ---: |
| `pl` | 28 | 0.786 | 0.964 | 0.851 |
| `en` | 26 | 0.885 | 0.923 | 0.911 |
| `mixed` | 6 | 1.000 | 1.000 | 1.000 |

By trait (a query can carry several tags):

| Bucket | Queries | Top-1 | Top-3 | MRR |
| --- | ---: | ---: | ---: | ---: |
| `short` | 12 | 0.750 | 0.833 | 0.794 |
| `tricky` | 4 | 1.000 | 1.000 | 1.000 |
| `sibling_pair` | 3 | 1.000 | 1.000 | 1.000 |
| `sentence` | 14 | 0.786 | 1.000 | 0.869 |
| `cross_domain_name` | 1 | 1.000 | 1.000 | 1.000 |
| `no_verb` | 8 | 0.875 | 1.000 | 0.938 |
| `typo` | 8 | 0.875 | 1.000 | 0.917 |
| `code_switching` | 6 | 1.000 | 1.000 | 1.000 |
| `pl_en` | 3 | 1.000 | 1.000 | 1.000 |
| `en_pl` | 2 | 1.000 | 1.000 | 1.000 |
| `en_es` | 1 | 1.000 | 1.000 | 1.000 |
| `no_tool` | 12 | 0.917 | 0.917 | 0.917 |

Tricky queries (rank uses the expected or alternative list; picked shows the top 3):

| ID | Query | Picked (top 3) | Acceptable | Rank |
| --- | --- | --- | --- | ---: |
| `d01` | zapisz hasło w sejfie | `secret_set`, `knowledge_vault_get`, `knowledge_vault_list` | `secret_set` | 1 |
| `d05` | pokaż listę promptów | `prompt_list`, `dojo_template_list`, `prompt_render` | `prompt_list` | 1 |
| `d06` | usuń stary prompt | `prompt_delete`, `prompt_render`, `dojo_template_list` | `prompt_delete` | 1 |
| `d19` | Przywróć poprzednią wersję skilla. | `skill_rollback`, `skill_versions`, `skill_demote` | `skill_rollback` | 1 |

Misses:

- `d02` (short, pl) "pokaż różnice w plikach" rank 3; predicted fs_list, fs_read, git_diff; expected git_diff
- `d04` (short, pl) "uruchom testy integracyjne" rank none; predicted none; expected test_run
- `d09` (short, en) "open new browser session" rank 5; predicted browser_session_close, browser_sessions_list, browser_open; expected browser_session_start
- `d14` (sentence, pl) "Sprawdź, jakie testy zakończyły się błędem w ostatnim przebiegu." rank 3; predicted test_rerun_failed, test_run, test_failures; expected test_failures
- `d16` (sentence, pl) "Zaplanuj automatyczne uruchamianie testów każdego dnia rano." rank 3; predicted dojo_schedule_create, dojo_schedule_run_now, cron_create; expected cron_create
- `d18` (sentence, pl) "Odczytaj ostatnią notatkę przekazania od poprzedniego agenta." rank 2; predicted agent_get, handover_read, memory_get; expected handover_read
- `d33` (no_verb, en) "trace of recent tool calls" rank 2; predicted trace_record, trace_query, trace_analyze; expected trace_query
- `d38` (typo, pl) "wyswietl rapot kosztow" rank 3; predicted cost_attribution_report, token_savings_report, budget_report; expected budget_report
- `d56` (no_tool, en) "show me the football scores" rank none; predicted ai_provider_list, agent_setup_list_profiles, orchestrator_list_task_plans; expected (no tool); confident match returned for an out-of-scope request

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

The data file is `console/scripts/agent-ux-control-queries.json`. The queries are frozen after the first run; add a new set to test new wording.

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

Queries: 40. top-1, top-3 and MRR use the same expected/alternatives rule as the evaluation scenarios; tokens = ceil(JSON characters / 4) on the compact payload with limit 5.

No-tool rule: For a no_tool query the correct answer is that no tool matches: tool_search must return count=0 (no confident match). It counts as a rank-1 hit; a confident tool hit is a miss.

Frozen-set rule: The control set is frozen after its first measurement. Do not edit a query after seeing the result; to change the set, add a new file and a new baseline instead.

Note: Third blind control set, written on 2026-12-16 before the first run on these queries, after general ranking fixes triggered by sets 1 and 2. Sets 1 and 2 stay frozen and unchanged. This set is frozen after its first measurement.

Control gate:

| Metric | Threshold | Actual | Result |
| --- | ---: | ---: | --- |
| control set top-1 (40 blind queries) | >= 0.85 | 0.850 | PASS |
| control set top-3 (40 blind queries) | >= 0.92 | 0.925 | PASS |
| control set MRR (40 blind queries) | >= 0.85 | 0.885 | PASS |

| Metric | Value |
| --- | ---: |
| Queries | 40 |
| Top-1 | 0.850 |
| Top-3 | 0.925 |
| MRR | 0.885 |
| No-tool accuracy | 5/6 |
| Avg search tokens | 211 |
| Max search tokens | 293 |

By kind:

| Bucket | Queries | Top-1 | Top-3 | MRR |
| --- | ---: | ---: | ---: | ---: |
| `short` | 10 | 0.900 | 1.000 | 0.933 |
| `sentence` | 10 | 0.800 | 0.900 | 0.850 |
| `no_verb` | 6 | 0.667 | 0.833 | 0.764 |
| `typo` | 4 | 1.000 | 1.000 | 1.000 |
| `mixed_language` | 4 | 1.000 | 1.000 | 1.000 |
| `no_tool` | 6 | 0.833 | 0.833 | 0.833 |

By language:

| Bucket | Queries | Top-1 | Top-3 | MRR |
| --- | ---: | ---: | ---: | ---: |
| `pl` | 19 | 0.789 | 0.895 | 0.833 |
| `en` | 17 | 0.882 | 0.941 | 0.917 |
| `mixed` | 4 | 1.000 | 1.000 | 1.000 |

By trait (a query can carry several tags):

| Bucket | Queries | Top-1 | Top-3 | MRR |
| --- | ---: | ---: | ---: | ---: |
| `short` | 10 | 0.900 | 1.000 | 0.933 |
| `sentence` | 10 | 0.800 | 0.900 | 0.850 |
| `no_verb` | 6 | 0.667 | 0.833 | 0.764 |
| `typo` | 4 | 1.000 | 1.000 | 1.000 |
| `code_switching` | 4 | 1.000 | 1.000 | 1.000 |
| `pl_en` | 1 | 1.000 | 1.000 | 1.000 |
| `en_pl` | 2 | 1.000 | 1.000 | 1.000 |
| `en_es` | 1 | 1.000 | 1.000 | 1.000 |
| `no_tool` | 6 | 0.833 | 0.833 | 0.833 |

Tricky queries (rank uses the expected or alternative list; picked shows the top 3):

| ID | Query | Picked (top 3) | Acceptable | Rank |
| --- | --- | --- | --- | ---: |

Misses:

- `e04` (short, pl) "pokaż tabele w bazie" rank 3; predicted db_list, db_query, db_schema; expected db_schema
- `e12` (sentence, pl) "Pokaż wszystkie otwarte zadania i ich status." rank 2; predicted orchestrator_list_task_plans, task_list, agent_setup_list_profiles; expected task_list
- `e13` (sentence, pl) "Sprawdź, które testy nie przeszły w ostatnim uruchomieniu." rank none; predicted none; expected test_failures
- `e25` (no_verb, en) "current budget envelope" rank 4; predicted budget_set, budget_check, budget_report; expected budget_status
- `e26` (no_verb, en) "last failed test run" rank 3; predicted test_run, test_rerun_failed, test_failures; expected test_failures
- `e36` (no_tool, pl) "sprawdź cenę biletu do muzeum" rank none; predicted goal_verify, goal_log_progress, goal_resume_brief; expected (no tool); confident match returned for an out-of-scope request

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

The data file is `console/scripts/agent-ux-control-queries.json`. The queries are frozen after the first run; add a new set to test new wording.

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
| `tool_search` | 21 | 0 | 0.0% | 19 | 34 | 0 | 8967 |
| `memory_get` | 16 | 4 | 25.0% | 3 | 12 | 0 | 1239 |
| `fs_read` | 6 | 3 | 50.0% | 3 | 7 | 0 | 401 |
| `memory_set` | 5 | 1 | 20.0% | 11 | 25 | 0 | 556 |
| `memory_delete` | 3 | 1 | 33.3% | 4 | 6 | 0 | 150 |
| `task_add` | 2 | 0 | 0.0% | 10 | 17 | 0 | 176 |
| `memory_list` | 2 | 0 | 0.0% | 4 | 9 | 0 | 416 |
| `pr_status` | 2 | 2 | 100.0% | 33 | 37 | 0 | 128 |
| `goal_create` | 1 | 0 | 0.0% | 7 | 7 | 0 | 305 |
| `goal_get` | 1 | 0 | 0.0% | 3 | 3 | 0 | 1 |
| `handover_read` | 1 | 0 | 0.0% | 2 | 2 | 0 | 1 |
| `skill_read` | 1 | 0 | 0.0% | 4 | 4 | 0 | 1 |
| `task_list` | 1 | 0 | 0.0% | 4 | 4 | 0 | 111 |
| `goal_list` | 1 | 0 | 0.0% | 5 | 5 | 0 | 121 |
| `agent_list` | 1 | 0 | 0.0% | 3 | 3 | 0 | 58 |
| `memory_search` | 1 | 0 | 0.0% | 5 | 5 | 0 | 162 |

## Console "Ocena" section (UI)

Delivered in the console as the "Ocena" route (`?view=agent-ux-eval`). The page reads `docs/proof-agent-ux/eval.json` through `GET /api/agent-ux/eval` on every request, so new numbers appear after the harness runs without rebuilding the bundle. It shows the quality thresholds beside the actual result, the safety counters, elicitation 6/6, scenario cost charts and the table of 20 scenarios with error class and result, in all six languages.
