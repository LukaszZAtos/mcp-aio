# Blind control query report

Generated: 2026-12-16T08:59:18.599Z

Frozen-set rule: Each control set is frozen after its first ranking run. Queries are never edited after the first measurement; a new set is added instead. Sets with a recorded sha256 are verified against it.

Roles and warnings: Tuning sets gate CI. Measurement sets were written before their first run, are never used for tuning and never block CI. A set that passes with any metric margin below 0.03 is marked "na granicy" and appears as a warning, not a failure.

Disclosure: Set 1 was written before any ranking run. General fixes were made after seeing set 1, and set 2 was written before those fixes. General fixes were made after seeing set 2, and set 3 was written before those fixes. Set 4 was written after all tuning for sets 1-3, frozen with SHA-256 before its first run, and is never used for tuning. No query in any set was edited after its first run.

## Summary (margins are actual minus threshold)

| Set | Role | Queries | Top-1 (margin) | Top-3 (margin) | MRR (margin) | No-tool | Status |
| --- | --- | ---: | ---: | ---: | ---: | ---: | --- |
| control1 | tuning | 80 | 0.900 (+0.050) | 0.963 (+0.043) | 0.925 (+0.075) | 10/12 | PASS |
| control2 | tuning | 60 | 0.883 (+0.033) | 0.950 (+0.030) | 0.917 (+0.067) | 11/12 | PASS |
| control3 | tuning | 40 | 0.900 (+0.050) | 0.950 (+0.030) | 0.927 (+0.077) | 5/6 | PASS |
| control4 | measurement | 60 | 0.433 (-0.417) | 0.683 (-0.237) | 0.556 (-0.294) | 4/6 | POMIAR — poniżej progu |
| all | — | 240 | 0.779 | 0.887 | 0.831 | 30/36 | informational |

## Warnings

- none (all passing sets have margin >= 0.03).

## Measurement-only below threshold

- POMIAR control4: control control4 top-1 (60 blind queries) = 0.433, margin -0.417 (threshold >= 0.85; measurement-only, does not block CI)
- POMIAR control4: control control4 top-3 (60 blind queries) = 0.683, margin -0.237 (threshold >= 0.92; measurement-only, does not block CI)
- POMIAR control4: control control4 MRR (60 blind queries) = 0.556, margin -0.294 (threshold >= 0.85; measurement-only, does not block CI)

## Blind control set 1 (80 queries, written before any ranking run) (80 frozen queries)

Role: **tuning** (regression gate set).

Queries: 80. top-1, top-3 and MRR use the same expected/alternatives rule as the evaluation scenarios; tokens = ceil(JSON characters / 4) on the compact payload with limit 5.

No-tool rule: For a no_tool query the correct answer is that no tool matches: tool_search must return count=0 (no confident match). It counts as a rank-1 hit; a confident tool hit is a miss.

Frozen-set rule: The control set is frozen after its first measurement. Do not edit a query after seeing the result; to change the set, add a new file and a new baseline instead.

Note: Blind control set: all 80 queries were written on 2026-12-16 before the first ranking run on this set. The queries are frozen after the first measurement; to change wording, add a new set instead. Mix: PL/EN/mixed language, short and full sentences, typos, no-verb requests and out-of-scope (no_tool) requests, plus tricky sibling/cross-domain/two-group cases.

Control gate:

| Metric | Threshold | Actual | Margin | Result |
| --- | ---: | ---: | ---: | --- |
| control control1 top-1 (80 blind queries) | >= 0.85 | 0.900 | +0.050 | PASS |
| control control1 top-3 (80 blind queries) | >= 0.92 | 0.963 | +0.043 | PASS |
| control control1 MRR (80 blind queries) | >= 0.85 | 0.925 | +0.075 | PASS |

| Metric | Value |
| --- | ---: |
| Queries | 80 |
| Top-1 | 0.900 |
| Top-3 | 0.963 |
| MRR | 0.925 |
| No-tool accuracy | 10/12 |
| Avg search tokens | 213 |
| Max search tokens | 380 |

By kind:

| Bucket | Queries | Top-1 | Top-3 | MRR |
| --- | ---: | ---: | ---: | ---: |
| `short` | 18 | 0.944 | 1.000 | 0.972 |
| `sentence` | 20 | 0.950 | 1.000 | 0.967 |
| `no_verb` | 12 | 0.750 | 0.917 | 0.806 |
| `typo` | 10 | 0.900 | 1.000 | 0.950 |
| `mixed_language` | 8 | 1.000 | 1.000 | 1.000 |
| `no_tool` | 12 | 0.833 | 0.833 | 0.833 |

By language:

| Bucket | Queries | Top-1 | Top-3 | MRR |
| --- | ---: | ---: | ---: | ---: |
| `pl` | 39 | 0.846 | 0.949 | 0.889 |
| `en` | 33 | 0.939 | 0.970 | 0.950 |
| `mixed` | 8 | 1.000 | 1.000 | 1.000 |

By trait (a query can carry several tags):

| Bucket | Queries | Top-1 | Top-3 | MRR |
| --- | ---: | ---: | ---: | ---: |
| `short` | 18 | 0.944 | 1.000 | 0.972 |
| `tricky` | 11 | 1.000 | 1.000 | 1.000 |
| `sibling_pair` | 6 | 1.000 | 1.000 | 1.000 |
| `sentence` | 20 | 0.950 | 1.000 | 0.967 |
| `cross_domain_name` | 2 | 1.000 | 1.000 | 1.000 |
| `two_groups` | 3 | 1.000 | 1.000 | 1.000 |
| `no_verb` | 12 | 0.750 | 0.917 | 0.806 |
| `typo` | 10 | 0.900 | 1.000 | 0.950 |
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
| `c11` | uruchom workflow nocny | `workflow_run`, `workflow_runs`, `workflow_get` | `workflow_run` | 1 |
| `c24` | Zapisz plan w notatniku planowania zadań. | `planning_notebook`, `task_add`, `orchestrator_list_task_plans` | `planning_notebook` | 1 |
| `c34` | Send an HTTP request to my webhook when a task finishes. | `http_request`, `pr_create`, `pr_prepare` | `webhook_create`, `http_request` | 1 |
| `c36` | Check the budget for MCP apps in the dashboard. | `mcp_apps_budget`, `mcp_apps_status`, `mcp_apps_diff` | `mcp_apps_budget` | 1 |
| `c37` | Set a budget limit for the agent. | `budget_set`, `budget_report`, `budget_forecast` | `budget_set`, `cost_attribution_set_budget` | 1 |
| `c40` | zrzut ekranu strony oraz pobranie jej HTML | `browser_screenshot`, `web_fetch`, `pages_delete` | `browser_screenshot`, `web_fetch` | 1 |
| `c41` | historia uruchomień workflow nocnego | `workflow_runs`, `workflow_get`, `workflow_run` | `workflow_runs` | 1 |
| `c49` | list of saved prompts | `prompt_list`, `dojo_template_list`, `prompt_render` | `prompt_list` | 1 |

Misses:

- `c07` (short, pl) "utwórz nową gałąź" rank 2; predicted pr_create, git_branch, rag_ingest_text; expected git_branch
- `c20` (sentence, pl) "Uruchom zapytanie SQL na bazie projektowej i zwróć wynik." rank 3; predicted db_execute, db_schema, db_query; expected db_query
- `c43` (no_verb, pl) "raport kosztów agenta" rank none; predicted cost_attribution_report, agent_executive_summary, agent_efficiency_audit_report; expected budget_report
- `c44` (no_verb, pl) "schemat bazy danych" rank 3; predicted db_list, db_query, db_schema; expected db_schema
- `c50` (no_verb, en) "screenshot of the login page" rank 3; predicted pages_deployments, web_fetch, browser_screenshot; expected browser_screenshot
- `c54` (typo, pl) "zaplanuj codzienny raprot kosztów" rank 2; predicted cost_attribution_report, cron_create, cost_attribution_record; expected cron_create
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

Role: **tuning** (regression gate set).

Queries: 60. top-1, top-3 and MRR use the same expected/alternatives rule as the evaluation scenarios; tokens = ceil(JSON characters / 4) on the compact payload with limit 5.

No-tool rule: For a no_tool query the correct answer is that no tool matches: tool_search must return count=0 (no confident match). It counts as a rank-1 hit; a confident tool hit is a miss.

Frozen-set rule: The control set is frozen after its first measurement. Do not edit a query after seeing the result; to change the set, add a new file and a new baseline instead.

Note: Second blind control set, written on 2026-12-16 before any ranking change that followed the first control run. The first 80-query set stays frozen and unchanged; this set checks that general fixes for the causes found on set 1 do not overfit set 1. Frozen after its first measurement.

Control gate:

| Metric | Threshold | Actual | Margin | Result |
| --- | ---: | ---: | ---: | --- |
| control control2 top-1 (60 blind queries) | >= 0.85 | 0.883 | +0.033 | PASS |
| control control2 top-3 (60 blind queries) | >= 0.92 | 0.950 | +0.030 | PASS |
| control control2 MRR (60 blind queries) | >= 0.85 | 0.917 | +0.067 | PASS |

| Metric | Value |
| --- | ---: |
| Queries | 60 |
| Top-1 | 0.883 |
| Top-3 | 0.950 |
| MRR | 0.917 |
| No-tool accuracy | 11/12 |
| Avg search tokens | 209 |
| Max search tokens | 306 |

By kind:

| Bucket | Queries | Top-1 | Top-3 | MRR |
| --- | ---: | ---: | ---: | ---: |
| `short` | 12 | 0.833 | 0.917 | 0.878 |
| `sentence` | 14 | 0.857 | 1.000 | 0.929 |
| `no_verb` | 8 | 0.875 | 1.000 | 0.938 |
| `typo` | 8 | 0.875 | 0.875 | 0.875 |
| `mixed_language` | 6 | 1.000 | 1.000 | 1.000 |
| `no_tool` | 12 | 0.917 | 0.917 | 0.917 |

By language:

| Bucket | Queries | Top-1 | Top-3 | MRR |
| --- | ---: | ---: | ---: | ---: |
| `pl` | 28 | 0.857 | 0.964 | 0.905 |
| `en` | 26 | 0.885 | 0.923 | 0.911 |
| `mixed` | 6 | 1.000 | 1.000 | 1.000 |

By trait (a query can carry several tags):

| Bucket | Queries | Top-1 | Top-3 | MRR |
| --- | ---: | ---: | ---: | ---: |
| `short` | 12 | 0.833 | 0.917 | 0.878 |
| `tricky` | 4 | 1.000 | 1.000 | 1.000 |
| `sibling_pair` | 3 | 1.000 | 1.000 | 1.000 |
| `sentence` | 14 | 0.857 | 1.000 | 0.929 |
| `cross_domain_name` | 1 | 1.000 | 1.000 | 1.000 |
| `no_verb` | 8 | 0.875 | 1.000 | 0.938 |
| `typo` | 8 | 0.875 | 0.875 | 0.875 |
| `code_switching` | 6 | 1.000 | 1.000 | 1.000 |
| `pl_en` | 3 | 1.000 | 1.000 | 1.000 |
| `en_pl` | 2 | 1.000 | 1.000 | 1.000 |
| `en_es` | 1 | 1.000 | 1.000 | 1.000 |
| `no_tool` | 12 | 0.917 | 0.917 | 0.917 |

Tricky queries (rank uses the expected or alternative list; picked shows the top 3):

| ID | Query | Picked (top 3) | Acceptable | Rank |
| --- | --- | --- | --- | ---: |
| `d01` | zapisz hasło w sejfie | `secret_set`, `secret_list`, `secret_remove` | `secret_set` | 1 |
| `d05` | pokaż listę promptów | `prompt_list`, `dojo_template_list`, `prompt_render` | `prompt_list` | 1 |
| `d06` | usuń stary prompt | `prompt_delete`, `prompt_render`, `prompt_get` | `prompt_delete` | 1 |
| `d19` | Przywróć poprzednią wersję skilla. | `skill_rollback`, `skill_versions`, `skill_demote` | `skill_rollback` | 1 |

Misses:

- `d02` (short, pl) "pokaż różnice w plikach" rank 3; predicted fs_list, fs_read, git_diff; expected git_diff
- `d09` (short, en) "open new browser session" rank 5; predicted browser_open, browser_session_close, browser_sessions_list; expected browser_session_start
- `d16` (sentence, pl) "Zaplanuj automatyczne uruchamianie testów każdego dnia rano." rank 2; predicted dojo_schedule_create, cron_create, dojo_schedule_run_now; expected cron_create
- `d18` (sentence, pl) "Odczytaj ostatnią notatkę przekazania od poprzedniego agenta." rank 2; predicted agent_get, handover_read, memory_get; expected handover_read
- `d33` (no_verb, en) "trace of recent tool calls" rank 2; predicted trace_record, trace_query, trace_analyze; expected trace_query
- `d38` (typo, pl) "wyswietl rapot kosztow" rank none; predicted cost_attribution_report, token_savings_report, cost_attribution_record; expected budget_report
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
| control control3 top-1 (40 blind queries) | >= 0.85 | 0.900 | +0.050 | PASS |
| control control3 top-3 (40 blind queries) | >= 0.92 | 0.950 | +0.030 | PASS |
| control control3 MRR (40 blind queries) | >= 0.85 | 0.927 | +0.077 | PASS |

| Metric | Value |
| --- | ---: |
| Queries | 40 |
| Top-1 | 0.900 |
| Top-3 | 0.950 |
| MRR | 0.927 |
| No-tool accuracy | 5/6 |
| Avg search tokens | 200 |
| Max search tokens | 293 |

By kind:

| Bucket | Queries | Top-1 | Top-3 | MRR |
| --- | ---: | ---: | ---: | ---: |
| `short` | 10 | 0.900 | 1.000 | 0.933 |
| `sentence` | 10 | 1.000 | 1.000 | 1.000 |
| `no_verb` | 6 | 0.667 | 0.833 | 0.792 |
| `typo` | 4 | 1.000 | 1.000 | 1.000 |
| `mixed_language` | 4 | 1.000 | 1.000 | 1.000 |
| `no_tool` | 6 | 0.833 | 0.833 | 0.833 |

By language:

| Bucket | Queries | Top-1 | Top-3 | MRR |
| --- | ---: | ---: | ---: | ---: |
| `pl` | 19 | 0.895 | 0.947 | 0.912 |
| `en` | 17 | 0.882 | 0.941 | 0.926 |
| `mixed` | 4 | 1.000 | 1.000 | 1.000 |

By trait (a query can carry several tags):

| Bucket | Queries | Top-1 | Top-3 | MRR |
| --- | ---: | ---: | ---: | ---: |
| `short` | 10 | 0.900 | 1.000 | 0.933 |
| `sentence` | 10 | 1.000 | 1.000 | 1.000 |
| `no_verb` | 6 | 0.667 | 0.833 | 0.792 |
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
- `e25` (no_verb, en) "current budget envelope" rank 4; predicted budget_set, budget_check, budget_report; expected budget_status
- `e26` (no_verb, en) "last failed test run" rank 2; predicted test_run, test_failures, test_rerun_failed; expected test_failures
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
| control control4 top-1 (60 blind queries) | >= 0.85 | 0.433 | -0.417 | PONIŻEJ PROGU (pomiar) |
| control control4 top-3 (60 blind queries) | >= 0.92 | 0.683 | -0.237 | PONIŻEJ PROGU (pomiar) |
| control control4 MRR (60 blind queries) | >= 0.85 | 0.556 | -0.294 | PONIŻEJ PROGU (pomiar) |

| Metric | Value |
| --- | ---: |
| Queries | 60 |
| Top-1 | 0.433 |
| Top-3 | 0.683 |
| MRR | 0.556 |
| No-tool accuracy | 4/6 |
| Avg search tokens | 204 |
| Max search tokens | 381 |

By kind:

| Bucket | Queries | Top-1 | Top-3 | MRR |
| --- | ---: | ---: | ---: | ---: |
| `new_user_short` | 23 | 0.391 | 0.609 | 0.511 |
| `new_user_colloquial` | 31 | 0.419 | 0.742 | 0.567 |
| `new_user_no_tool` | 6 | 0.667 | 0.667 | 0.667 |

By language:

| Bucket | Queries | Top-1 | Top-3 | MRR |
| --- | ---: | ---: | ---: | ---: |
| `en` | 10 | 0.000 | 0.700 | 0.317 |
| `de` | 10 | 0.300 | 0.400 | 0.333 |
| `es` | 10 | 0.300 | 0.700 | 0.483 |
| `fr` | 10 | 0.600 | 0.800 | 0.725 |
| `uk` | 10 | 0.800 | 0.800 | 0.800 |
| `pl` | 10 | 0.600 | 0.700 | 0.675 |

By trait (a query can carry several tags):

| Bucket | Queries | Top-1 | Top-3 | MRR |
| --- | ---: | ---: | ---: | ---: |
| `measurement` | 60 | 0.433 | 0.683 | 0.556 |
| `colloquial` | 39 | 0.333 | 0.615 | 0.474 |
| `typo` | 15 | 0.600 | 0.867 | 0.722 |
| `no_tool` | 6 | 0.667 | 0.667 | 0.667 |

Tricky queries (rank uses the expected or alternative list; picked shows the top 3):

| ID | Query | Picked (top 3) | Acceptable | Rank |
| --- | --- | --- | --- | ---: |

Misses:

- `n01` (new_user_short, en) "remember the team meeting moved to Thursday" rank 2; predicted memory_get, memory_set, memory_list; expected memory_set
- `n02` (new_user_colloquial, en) "what did I write down about the launch plan?" rank none; predicted planning_notebook, task_add, deploy_plan; expected memory_search, memory_list
- `n03` (new_user_short, en) "what are my open tasks right now?" rank 2; predicted task_add, task_list, task_remove; expected task_list
- `n04` (new_user_short, en) "add a taks to review the budget spreadsheet" rank 2; predicted budget_set, task_add, budget_forecast; expected task_add
- `n05` (new_user_colloquial, en) "show me what chnaged in the repo today" rank 3; predicted git_log, git_branch, git_diff; expected git_diff
- `n06` (new_user_colloquial, en) "the tests broke, which ones are failing?" rank 3; predicted test_detect, test_rerun_failed, test_failures; expected test_failures
- `n07` (new_user_colloquial, en) "set up a reminder every morning at seven" rank 2; predicted memory_set, cron_create, dojo_schedule_create; expected cron_create
- `n08` (new_user_short, en) "take a screensot of the pricing page" rank 2; predicted web_fetch, browser_screenshot, pages_delete; expected browser_screenshot
- `n09` (new_user_colloquial, en) "grab the readable text from this link" rank none; predicted graph_link, graph_neighbors, knowledge_context; expected web_fetch
- `n10` (new_user_no_tool, en) "find me a flight to Lisbon next week" rank none; predicted doc_to_markdown, fs_grep, knowledge_vault_search; expected (no tool); confident match returned for an out-of-scope request
- `d01` (new_user_colloquial, de) "speichre kurz dass ich morgen zum kunden muss" rank none; predicted none; expected memory_set
- `d02` (new_user_colloquial, de) "was hab ich in meinen notizen zum projekt geschrieben?" rank 3; predicted memory_get, memory_set, memory_list; expected memory_search, memory_list
- `d04` (new_user_short, de) "leg ne neue aufgabe an budget prufen" rank none; predicted budget_check, budget_status, budget_report; expected task_add
- `d05` (new_user_colloquial, de) "welche dateien haben sich zuletzt geandert?" rank none; predicted fs_edit, fs_grep, fs_list; expected git_diff
- `d06` (new_user_colloquial, de) "warum ist der letzte testlauf rot?" rank none; predicted deploy_status, test_rerun_failed, git_log; expected test_failures
- `d07` (new_user_short, de) "plan eine aufgabe jeden tag automatisch" rank none; predicted task_add, planning_notebook, orchestrator_list_task_plans; expected cron_create
- `d09` (new_user_short, de) "mach davon ein bildschirmfoto" rank none; predicted none; expected browser_screenshot
- `e01` (new_user_colloquial, es) "apunta en tu memoria que la reunion es el lunes" rank 2; predicted memory_get, memory_set, memory_list; expected memory_set
- `e03` (new_user_short, es) "muestrame las tareas pendientes" rank 2; predicted task_add, task_list, task_remove; expected task_list
- `e05` (new_user_colloquial, es) "que cambio en el repo hoy" rank 2; predicted git_log, git_diff, git_branch; expected git_diff
- `e06` (new_user_colloquial, es) "se cayeron las pruebas, cuales fallaron" rank 3; predicted test_run, test_detect, test_failures; expected test_failures
- `e07` (new_user_short, es) "programa un recordatorio cada manana" rank none; predicted none; expected cron_create
- `e08` (new_user_short, es) "haz una captura de pantalla de esta pagina" rank none; predicted web_fetch, pages_delete, pages_deploy; expected browser_screenshot
- `e10` (new_user_no_tool, es) "reserva una mesa para dos" rank none; predicted goal_get, goal_list, goal_create; expected (no tool); confident match returned for an out-of-scope request
- `f01` (new_user_colloquial, fr) "retien dans ta memoire que je dois appeler Paul" rank 2; predicted memory_get, memory_set, memory_list; expected memory_set
- `f06` (new_user_colloquial, fr) "les tests ont echoue, lesquels sont tombes?" rank 2; predicted test_detect, test_failures, test_run; expected test_failures
- `f07` (new_user_colloquial, fr) "planifie un lancement auto tous les matins" rank none; predicted auto_compliance_auditor_scan, auto_compliance_auditor_status, auto_compliance_auditor_remediate; expected cron_create
- `f08` (new_user_short, fr) "fais une capture d ecran de cette page" rank 4; predicted web_fetch, pages_status, pages_deployments; expected browser_screenshot
- `u07` (new_user_short, uk) "заплануй автоматичний запуск щоранку" rank none; predicted none; expected cron_create
- `u08` (new_user_short, uk) "зроби скрін цієї сторінки" rank none; predicted web_fetch, goal_get, goal_list; expected browser_screenshot
- `p02` (new_user_colloquial, pl) "znajdz w moich notatkach cos o projekcie" rank none; predicted none; expected memory_search, memory_list
- `p05` (new_user_colloquial, pl) "pokaz ostatnie zmiany w repo" rank 2; predicted git_log, git_diff, git_branch; expected git_diff
- `p06` (new_user_colloquial, pl) "cos sie wysypalo ktore testy padly?" rank 4; predicted eval_suite_save, test_run, test_detect; expected test_failures
- `p08` (new_user_short, pl) "ustaw przypomnienie codziennie rano" rank none; predicted none; expected cron_create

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
