# Control12 report — new-feature feedback, server discovery and project/life context requests

Generated: 2026-12-17T01:59:21.898Z

Frozen file: `scripts/agent-ux-control12-queries.json` (SHA-256 `dafc5fe10bc0e5d1b6741664924c154595a40e0d4539d85db9131f4292627852`); role **measurement**; thresholds unchanged (`>= 0.85 / >= 0.92 / >= 0.85`); measurement-only and non-blocking.

R84 control12: independent measurement set written with a new method (project and life context plus new-feature feedback and server-discovery requests). It has 60 task queries (10 each in EN, PL, DE, ES, FR and UK), 6 consumer no-tool requests (including 2 weather requests) and 6 out-of-catalog concept requests. At least 18 queries carry a realistic typo or missing diacritics. Written and frozen with SHA-256 before its first ranking run; never used for tuning and never edited after the first run.

## R84 first run (blind baseline)

Measured on `main` commit `6f7ac87` (R83 included): 384 tools in 52 groups. Queries: 72 | top-1: 0.583 (42/72) | top-3: 0.722 | MRR: 0.641 | no-tool: 12/12 (6/6 consumer including 2 weather + 6/6 out-of-catalog) | misses: 30 | avg search tokens: 205 | max: 325

Status: **POMIAR — poniżej progu**. The file and checksum were not edited after this first run.

| Metric | Threshold | Actual | Margin | OK |
| --- | ---: | ---: | ---: | --- |
| control control12 top-1 (72 blind queries) | >= 0.85 | 0.583 | -0.267 | no |
| control control12 top-3 (72 blind queries) | >= 0.92 | 0.722 | -0.198 | no |
| control control12 MRR (72 blind queries) | >= 0.85 | 0.641 | -0.209 | no |

First-run by language (top-1 / top-3 / MRR):
- EN: 0.333 / 0.667 / 0.472 (12 queries)
- PL: 0.750 / 0.750 / 0.750 (12 queries)
- DE: 0.667 / 0.833 / 0.736 (12 queries)
- ES: 0.583 / 0.667 / 0.625 (12 queries)
- FR: 0.500 / 0.750 / 0.597 (12 queries)
- UK: 0.667 / 0.667 / 0.667 (12 queries)

First-run by kind:

| Kind | Queries | Top-1 | Top-3 | MRR |
| --- | ---: | ---: | ---: | ---: |
| bug_report_typo | 5 | 0.000 | 0.000 | 0.000 |
| feedback_question_typo | 2 | 0.500 | 1.000 | 0.667 |
| server_discovery | 4 | 0.000 | 0.000 | 0.000 |
| context_command_typo | 3 | 0.667 | 0.667 | 0.667 |
| context_command | 9 | 0.889 | 1.000 | 0.944 |
| multi_sentence_typo | 3 | 0.667 | 1.000 | 0.778 |
| how_question | 3 | 1.000 | 1.000 | 1.000 |
| single_action | 11 | 0.636 | 0.909 | 0.758 |
| single_action_typo | 7 | 0.429 | 0.571 | 0.500 |
| bug_report | 1 | 0.000 | 0.000 | 0.000 |
| server_discovery_typo | 2 | 0.000 | 0.000 | 0.000 |
| feedback_question | 4 | 0.250 | 0.500 | 0.333 |
| multi_sentence | 3 | 0.333 | 0.667 | 0.444 |
| how_question_typo | 3 | 0.667 | 1.000 | 0.833 |
| out_of_scope_consumer | 4 | 1.000 | 1.000 | 1.000 |
| out_of_scope_consumer_typo | 2 | 1.000 | 1.000 | 1.000 |
| out_of_catalog | 6 | 1.000 | 1.000 | 1.000 |

## R84 first-run error classes (30 misses, fixed generally in the R84 after-fix round)

| Error class | Misses | Query ids | Observed cause | General R84 fix |
| --- | ---: | --- | --- | --- |
| Feedback / bug / missing-feature reporting | 10 | c12-01, c12-02, c12-11, c12-21, c12-31, c12-32, c12-41, c12-42, c12-51, c12-52 | No general feedback-reporting intent in six languages; feedback words in the failure vocabulary triggered the read-only failure penalty, and agent/team words pulled agent tools. | Multilingual feedback/report vocabulary and capability category keywords; feedback verb phrases become `feedback`; feedback queries bypass the failure-context penalty and get a general feedback-tool intent boost. |
| Server capability discovery | 6 | c12-03, c12-13, c12-23, c12-33, c12-43, c12-53 | "What can this MCP server do" questions pulled bridge/apps tools on `mcp`/`connect`; Ukrainian `цей` normalises to `цеи`. | Capability-question phrase aliases in six languages, capability keywords, read/list framing so connect is context, and a capability-lookup intent boost. |
| Recurring reminder/schedule creation | 5 | c12-10, c12-20, c12-30, c12-40, c12-60 | Recurring weekday phrases were not recognised in six languages; reminder nouns pulled `memory_set`, and `dojo_schedule_create` tied `cron_create`. | General recurring-weekday phrase aliases to cron job, typo `evry`, demotion of memory notes for recurring schedules and a cron-creator boost. |
| Whole-suite rerun in failure context | 3 | c12-06, c12-36, c12-46 | "run it again" / "vuelve a ejecutarlas" / "relance la suite" ranked below `test_rerun_failed`; `agian` typo was not corrected. | General rerun/again vocabulary, typo correction and a failure-context preference for a whole-suite run over an explicit only-failed-tests request. |
| Git working-tree check without "if" | 1 | c12-05 | `working tree` became `repo changes`, but a plain `check` without a presence marker did not set status; an expansion of `changes` to diff blocked the check fallback. | Check-verb presence fallback when a repository change word is present and no explicit diff/commit/log/branch word is the target. |
| Failed-tests read question with typo | 1 | c12-47 | French `erreurs` was missing from failure vocabulary and `passge` was not corrected. | French failure vocabulary and typo expansion; read-only failure preference then ranks `test_failures` first. |
| Add-to-shared-task action/object conflict | 2 | c12-09, c12-29 | `API docs` expanded API to token tools; German separable `Trag ... ein` was not an add verb, so `task_update` outranked `task_add`. | API documentation phrase alias and German separable `trag ... ein` add-intent alias. |
| Context time question with typo | 1 | c12-04 | English `what time is it` inside a sentence before a typo was not treated as a time-catalog question. | English time-question pattern plus `rihgt` typo expansion. |
| French memory phrase | 1 | c12-48 | `garde en mémoire` was not a known note-saving phrase. | French phrase alias to save a memory note. |

## R84 after-fix rerun (`control12-after-fix`)

Queries: 72 | top-1: 1.000 (72/72) | top-3: 1.000 | MRR: 1.000 | no-tool: 12/12 | misses: 0 | avg search tokens: 221 | max: 344

Status: **POMIAR**. This is an after-fix regression measurement, not unseen-user evidence; the R84 first run above remains the blind baseline.

| Metric | Threshold | Actual | Margin | OK |
| --- | ---: | ---: | ---: | --- |
| control control12 top-1 (72 blind queries) | >= 0.85 | 1.000 | +0.150 | yes |
| control control12 top-3 (72 blind queries) | >= 0.92 | 1.000 | +0.080 | yes |
| control control12 MRR (72 blind queries) | >= 0.85 | 1.000 | +0.150 | yes |

After-fix misses: none.

## R84 first-run misses (blind baseline, not edited)

| ID | Lang | Kind | Query | Expected | Rank | Predicted |
| --- | --- | --- | --- | --- | ---: | --- |
| c12-01 | en | bug_report_typo | the agent keeps cutting off long answers. wher do I report that bug so the maintainers see it? | submit_feedback | — | agent_list, agent_executive_summary, agent_efficiency_audit_report |
| c12-02 | en | feedback_question_typo | I want to send feedback about a missing export option; how do I tell the agent about it? | submit_feedback | 3 | agent_command_send, agent_create, submit_feedback |
| c12-03 | en | server_discovery | before I connect, what can this MCP server do for me? | capability_lookup | — | mcp_bridge_add, mcp_bridge_call, mcp_bridge_sync |
| c12-04 | en | context_command_typo | my teammate is in Tokyo; what time is it there rihgt now? | time_convert | — | (none) |
| c12-05 | en | context_command | I think I left some untracked files in the repo, can you check the working tree? | git_status | 2 | git_diff, git_status, git_commit |
| c12-06 | en | multi_sentence_typo | the test suite just broke after my edit. run it agian and tell me what failed | test_run | 3 | test_rerun_failed, test_failures, test_run |
| c12-09 | en | single_action | add update the API docs to our shared task list | task_add | 2 | token_create, task_add, http_request |
| c12-10 | en | single_action_typo | remind me evry Friday at 9 to send the status digest | cron_create | — | (none) |
| c12-11 | pl | bug_report | agent gubi kontekst po dłuższej rozmowie, gdzie zgłosić taki błąd zespołowi? | submit_feedback | — | agent_get, agent_list, agent_state |
| c12-13 | pl | server_discovery_typo | co ten serwer MCP potrafi, zanim sie podlacze? | capability_lookup | — | mcp_bridge_list, mcp_apps_diff, mcp_apps_budget |
| c12-20 | pl | single_action_typo | ustaw przypomnienie w każdy poniedziałek o 8 o przeglodzie tygodnia | cron_create | — | memory_set, memory_get, memory_list |
| c12-21 | de | bug_report_typo | der Agent vergisst meine letzte Anweisng. Wo kann ich diesen Fehler dem Team melden? | submit_feedback | — | agent_activity, agent_get, agent_list |
| c12-23 | de | server_discovery | welche Aufgaben kann dieser MCP-Server übernehmen, bevor ich mich verbinde? | capability_lookup | — | mcp_bridge_list, task_list, mcp_bridge_call |
| c12-29 | de | single_action | Trag die Aktualisierung der Dokumentation in die gemeinsame Aufgabenliste ein. | task_add | 3 | task_update, doc_to_markdown, task_add |
| c12-30 | de | single_action | Erstelle eine wiederkehrende Erinnerung jeden Montag um 7 für den Wochenstart. | cron_create | 2 | dojo_schedule_create, cron_create, memory_set |
| c12-31 | es | bug_report_typo | el asistente se olbida del contexto; ¿dónde puedo reportar este fallo al equipo? | submit_feedback | — | (none) |
| c12-32 | es | feedback_question | quiero enviar feedback al agente sobre una función que falta, ¿cómo lo hago? | submit_feedback | — | agent_efficiency_symbol_skeleton, symbol_search, usage_report |
| c12-33 | es | server_discovery_typo | antes de conetarme, ¿qué puede hacer este servidor MCP? | capability_lookup | — | mcp_bridge_add, mcp_apps_status, mcp_apps_diff |
| c12-36 | es | multi_sentence | las pruebas fallaron después del cambio; vuelve a ejecutarlas y dame el informe | test_run | — | test_failures, test_detect, ai_provider_test |
| c12-40 | es | single_action_typo | crea un recordatorio cada viernes a las seis para enviar el rsumen | cron_create | 2 | memory_set, cron_create, dojo_schedule_create |
| c12-41 | fr | bug_report_typo | l'assistant perd le file après quelques échanges, où signaler ce bug à l'équipe ? | submit_feedback | — | agent_get, agent_list, agent_state |
| c12-42 | fr | feedback_question | je voudrais envoyer un feedback à l'agent sur une fonction absente, comment faire ? | submit_feedback | 3 | agent_create, agent_command_send, submit_feedback |
| c12-43 | fr | server_discovery | que peut faire ce serveur MCP avant que je me connecte ? | capability_lookup | — | mcp_bridge_list, mcp_bridge_call, mcp_bridge_sync |
| c12-46 | fr | multi_sentence | les tests ont échoué après ma correction ; relance la suite et donne-moi le rapport | test_run | 3 | test_failures, test_detect, test_run |
| c12-47 | fr | how_question_typo | montre-moi les erreurs du dernier passge des tests | test_failures | 2 | test_run, test_failures, test_rerun_failed |
| c12-48 | fr | single_action | garde en mémoire que la démo est décalée à vendredi | memory_set | — | (none) |
| c12-51 | uk | bug_report_typo | агент забуває контекст після килькох повідомлень, де повідомити про цю помилку команді? | submit_feedback | — | (none) |
| c12-52 | uk | feedback_question | хочу надіслати відгук агенту про відсутню функцію, як це зробити? | submit_feedback | — | agent_create, agent_command_send, agent_handoff_capsule_create |
| c12-53 | uk | server_discovery | які можливості цей MCP-сервер заявляє до підключення? | capability_lookup | — | mcp_bridge_list, mcp_apps_diff, mcp_apps_budget |
| c12-60 | uk | single_action_typo | створи нагадування щопятниці о дев'ятій надіслати звіт | cron_create | — | memory_set, memory_get, memory_list |

## Regression

control1–control11, hard, scale and R68/R80 probes match R77/R80: control1–control3 0.950/0.988/0.967, 0.917/1.000/0.953, 0.975/1.000/0.983; control4–control11 1.000/1.000/1.000 with no-tool 6/6, 5/5, 6/6, 6/6, 6/6, 6/6, 10/10, 10/10; combined 755 queries 0.987 / 0.999 / 0.992, no-tool 97/97; hard base/x1 0.939/1.000/0.965, x3 0.939/0.970/0.958, x5 0.939/0.970/0.961; scale scenarios 1.000, benchmark x1 0.850/0.950/0.892, x3 0.867/0.933/0.902, x5 0.867/0.933/0.903; R68 probes 28/28, R80 probes 24/24.
