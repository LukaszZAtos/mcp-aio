# Blind control query report

Generated: 2026-12-17T02:41:54.784Z

Frozen-set rule: Each control set is frozen after its first ranking run. Queries are never edited after the first measurement; a new set is added instead. Sets with a recorded sha256 are verified against it.

Roles and warnings: Tuning sets gate CI. Measurement sets were written before their first run, are never used for tuning and never block CI. A set that passes with any metric margin below 0.03 is marked "na granicy" and appears as a warning, not a failure.

Disclosure: Set 1 was written before any ranking run. General fixes were made after seeing set 1, and set 2 was written before those fixes. General fixes were made after seeing set 2, and set 3 was written before those fixes. Set 4 was written after all tuning for sets 1-3, frozen with SHA-256 before its first run, and is never used for tuning. No query in any set was edited after its first run. control11 was frozen before its first run in R77; in R80 its six first-run error classes were fixed with general ranking changes and control11 was rerun unchanged as an after-fix measurement (the first-run result stays recorded in docs/agent-ux.md, control11.* and the quality table). control12 was frozen before its first run in R84; its 30 first-run error classes were fixed with general changes in a separate after-fix round and control12 was rerun unchanged as an after-fix measurement (the first-run result stays recorded in docs/agent-ux.md, control12.* and the quality table).

## Summary (margins are actual minus threshold)

| Set | Role | Queries | Top-1 (margin) | Top-3 (margin) | MRR (margin) | No-tool | Status |
| --- | --- | ---: | ---: | ---: | ---: | ---: | --- |
| control1 | tuning | 80 | 0.950 (+0.100) | 0.988 (+0.068) | 0.967 (+0.117) | 12/12 | PASS |
| control2 | tuning | 60 | 0.917 (+0.067) | 1.000 (+0.080) | 0.953 (+0.103) | 12/12 | PASS |
| control3 | tuning | 40 | 0.975 (+0.125) | 1.000 (+0.080) | 0.983 (+0.133) | 6/6 | PASS |
| control4 | measurement | 60 | 1.000 (+0.150) | 1.000 (+0.080) | 1.000 (+0.150) | 6/6 | POMIAR |
| control5 | measurement | 63 | 1.000 (+0.150) | 1.000 (+0.080) | 1.000 (+0.150) | 5/5 | POMIAR |
| control6 | measurement | 60 | 1.000 (+0.150) | 1.000 (+0.080) | 1.000 (+0.150) | 6/6 | POMIAR |
| control7 | measurement | 60 | 1.000 (+0.150) | 1.000 (+0.080) | 1.000 (+0.150) | 6/6 | POMIAR |
| control8 | measurement | 60 | 1.000 (+0.150) | 1.000 (+0.080) | 1.000 (+0.150) | 6/6 | POMIAR |
| control9 | measurement | 60 | 1.000 (+0.150) | 1.000 (+0.080) | 1.000 (+0.150) | 6/6 | POMIAR |
| control10 | measurement | 70 | 1.000 (+0.150) | 1.000 (+0.080) | 1.000 (+0.150) | 10/10 | POMIAR |
| control11 | measurement | 70 | 1.000 (+0.150) | 1.000 (+0.080) | 1.000 (+0.150) | 10/10 | POMIAR |
| control12 | measurement | 72 | 1.000 (+0.150) | 1.000 (+0.080) | 1.000 (+0.150) | 12/12 | POMIAR |
| all | — | 755 | 0.987 | 0.999 | 0.992 | 97/97 | informational |

## Warnings

- none (all passing sets have margin >= 0.03).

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
| Avg search tokens | 199 |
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
| control control9 top-1 (60 blind queries) | >= 0.85 | 1.000 | +0.150 | PASS (pomiar) |
| control control9 top-3 (60 blind queries) | >= 0.92 | 1.000 | +0.080 | PASS (pomiar) |
| control control9 MRR (60 blind queries) | >= 0.85 | 1.000 | +0.150 | PASS (pomiar) |

| Metric | Value |
| --- | ---: |
| Queries | 60 |
| Top-1 | 1.000 |
| Top-3 | 1.000 |
| MRR | 1.000 |
| No-tool accuracy | 6/6 |
| Avg search tokens | 200 |
| Max search tokens | 277 |

By kind:

| Bucket | Queries | Top-1 | Top-3 | MRR |
| --- | ---: | ---: | ---: | ---: |
| `support_shorthand` | 35 | 1.000 | 1.000 | 1.000 |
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
| `pl` | 10 | 1.000 | 1.000 | 1.000 |

By trait (a query can carry several tags):

| Bucket | Queries | Top-1 | Top-3 | MRR |
| --- | ---: | ---: | ---: | ---: |
| `measurement` | 60 | 1.000 | 1.000 | 1.000 |
| `support_shorthand` | 60 | 1.000 | 1.000 | 1.000 |
| `typo` | 19 | 1.000 | 1.000 | 1.000 |

Tricky queries (rank uses the expected or alternative list; picked shows the top 3):

| ID | Query | Picked (top 3) | Acceptable | Rank |
| --- | --- | --- | --- | ---: |

Misses:

- none on the base catalog.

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
