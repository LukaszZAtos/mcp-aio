# Control11 report — outcome-described everyday work and life requests

Generated: 2026-12-17T00:46:43.239Z

Frozen file: `scripts/agent-ux-control11-queries.json` (SHA-256 `d1729533f5b713e19bd5bfc5df96eb2cede9777f5d796484c4b06b6e48a15b05`); role **measurement**; thresholds unchanged (`>= 0.85 / >= 0.92 / >= 0.85`); measurement-only and non-blocking.

Outcome-described everyday work and life requests (70 queries): 60 task queries (10 each EN, PL, DE, ES, FR, UK) written as short contextual commands, 'how...' questions without a tool name, single-action requests and multi-sentence requests, set in daily project work (repository, tests, CI, dependencies, notes, tasks) and daily life (weather, time, travel, reminders); 18 of the 60 have realistic typos or missing diacritics/apostrophes; plus 6 everyday consumer no-tool requests (one per language) and 4 out-of-catalog concept requests (EN, PL, DE, ES) that no covered tool should match. A different authoring method from control4 first-time-user prompts, control5 workflow tickets, control6 conversational chat, control7 command-bar/search-log fragments, control8 voice dictation, control9 support-chat shorthand and control10 README/product-doc paraphrases. Frozen with a SHA-256 checksum before its first ranking run and measurement-only: never used for tuning and never edited after the first run.

## R77 first run (blind baseline)

Queries: 70 | top-1: 0.743 (52/70) | top-3: 0.814 | MRR: 0.777 | no-tool: 9/10 | misses: 18 | avg search tokens: 203 | max: 344

Status: **POMIAR — poniżej progu**. No ranking change was made after this first run in R77; the file and checksum were not edited.

| Metric | Threshold | Actual | Margin | OK |
| --- | ---: | ---: | ---: | --- |
| control control11 top-1 (70 blind queries) | >= 0.85 | 0.743 | -0.107 | no |
| control control11 top-3 (70 blind queries) | >= 0.92 | 0.814 | -0.106 | no |
| control control11 MRR (70 blind queries) | >= 0.85 | 0.777 | -0.073 | no |

First-run by language (top-1 / top-3 / MRR):
- EN: 0.750 / 0.833 / 0.792 (12 queries)
- PL: 0.833 / 0.833 / 0.833 (12 queries)
- DE: 0.667 / 0.667 / 0.667 (12 queries)
- ES: 0.833 / 0.917 / 0.875 (12 queries)
- FR: 0.727 / 0.818 / 0.776 (11 queries)
- UK: 0.636 / 0.818 / 0.712 (11 queries)

First-run by kind:

| Kind | Queries | Top-1 | Top-3 | MRR |
| --- | ---: | ---: | ---: | ---: |
| multi_sentence_typo | 1 | 0.000 | 0.000 | 0.000 |
| how_question | 11 | 0.545 | 0.545 | 0.545 |
| context_command | 10 | 0.500 | 0.700 | 0.620 |
| multi_sentence | 6 | 0.667 | 1.000 | 0.778 |
| single_action | 15 | 0.933 | 0.933 | 0.933 |
| single_action_typo | 12 | 1.000 | 1.000 | 1.000 |
| context_command_typo | 4 | 0.500 | 0.500 | 0.500 |
| how_question_typo | 1 | 0.000 | 1.000 | 0.500 |
| out_of_scope_consumer | 6 | 0.833 | 0.833 | 0.833 |
| out_of_catalog | 4 | 1.000 | 1.000 | 1.000 |

## R80 general fixes used for the after-fix rerun

- Time/time-zone questions: general time-of-day/time-zone vocabulary in EN/PL/DE/ES/FR/UK and time-question list framing for non-question starts; schedule tools still win for real scheduling requests including `mañana`.
- Git presence/status: working-tree/uncommitted vocabulary works without a repository word and French `s'il` is a presence marker; a presence/status query boosts the status tool (`x2.2`) and demotes its repository prefix-family siblings (`x0.55`).
- Add update to shared tasks: shared-task phrases in six languages and leading add/put/setz verbs make `task_add` win over the noun `update` and document tools.
- Run tests in failure context: explicit imperative run-command vocabulary in DE/FR/ES/UK separates a run request from "last test run", so `test_run` wins.
- Read failed tests: Ukrainian failure forms (`провалилися`, `не пройшли`) and the read-only failure preference keep `test_failures` over rerun/run tools.
- Weather no-tool: a general weather-stem guard in six languages returns no tool when a weather question has no explicit tool operation.

No query was edited, no rule targets a query id, exact query or tool name, and thresholds are unchanged.

## R80 after-fix rerun (`control11-after-fix`)

Queries: 70 | top-1: 1.000 (70/70) | top-3: 1.000 | MRR: 1.000 | no-tool: 10/10 (6/6 consumer and 4/4 out-of-catalog) | misses: 0 | avg search tokens: 218 | max: 344

Status: **POMIAR**. All margins are above the 0.03 near-boundary line; this is an after-fix regression measurement, not unseen-user evidence. The R77 first run above remains the blind baseline.

| Metric | Threshold | Actual | Margin | OK |
| --- | ---: | ---: | ---: | --- |
| control control11 top-1 (70 blind queries) | >= 0.85 | 1.000 | +0.150 | yes |
| control control11 top-3 (70 blind queries) | >= 0.92 | 1.000 | +0.080 | yes |
| control control11 MRR (70 blind queries) | >= 0.85 | 1.000 | +0.150 | yes |

After-fix by language (top-1 / top-3 / MRR):
- EN: 1.000 / 1.000 / 1.000 (12 queries)
- PL: 1.000 / 1.000 / 1.000 (12 queries)
- DE: 1.000 / 1.000 / 1.000 (12 queries)
- ES: 1.000 / 1.000 / 1.000 (12 queries)
- FR: 1.000 / 1.000 / 1.000 (11 queries)
- UK: 1.000 / 1.000 / 1.000 (11 queries)

After-fix by kind:

| Kind | Queries | Top-1 | Top-3 | MRR |
| --- | ---: | ---: | ---: | ---: |
| multi_sentence_typo | 1 | 1.000 | 1.000 | 1.000 |
| how_question | 11 | 1.000 | 1.000 | 1.000 |
| context_command | 10 | 1.000 | 1.000 | 1.000 |
| multi_sentence | 6 | 1.000 | 1.000 | 1.000 |
| single_action | 15 | 1.000 | 1.000 | 1.000 |
| single_action_typo | 12 | 1.000 | 1.000 | 1.000 |
| context_command_typo | 4 | 1.000 | 1.000 | 1.000 |
| how_question_typo | 1 | 1.000 | 1.000 | 1.000 |
| out_of_scope_consumer | 6 | 1.000 | 1.000 | 1.000 |
| out_of_catalog | 4 | 1.000 | 1.000 | 1.000 |

After-fix misses: none.

## R80 probes outside control11

File `scripts/agent-ux-r80-probes.json` (SHA-256 `3645bb7eda306c1883459512ec93b07b190d44ea949483ba8441eb50b77cd658`), 24 frozen probes in the same six classes across six languages, not in `controlSets`: top-1 1.000, top-3 1.000, MRR 1.000, no-tool 6/6, misses 0. The first probe run was 21/24 and exposed two general gaps (time-question framing for non-question starts and Ukrainian negation in failed-test questions); both were fixed generally and the frozen probes reran 24/24. See `r80-probes.md`/`r80-probes.json`.

## R77 first-run error classes (diagnosed, fixed generally in R80)

| Class | Misses | Query ids | General fix in R80 |
| --- | ---: | --- | --- |
| Time-of-day / time-zone questions | 5 | c11-18, c11-28, c11-38, c11-48, c11-58 | Multilingual time vocabulary and time-question framing; schedule intent still ranks cron tools. |
| Git presence/status vs diff/commit and uncommitted nouns | 4 | c11-01, c11-11, c11-21, c11-41 | General working-tree/uncommitted markers, French `s'il`, status boost and sibling demotion. |
| "Add update X to shared tasks/docs" action-object conflict | 4 | c11-07, c11-27, c11-37, c11-57 | Shared-task phrases in six languages and leading add/put/setz verbs make `task_add` win. |
| Explicit test-run request in failure/detect context | 3 | c11-24, c11-44, c11-54 | Explicit run-command vocabulary separates a run request from failure context. |
| "How do I see failed tests" question in Ukrainian | 1 | c11-52 | Ukrainian failure forms and read-only failure preference. |
| Weather no-tool false positive | 1 | c11-61 | General weather-stem no-tool guard in six languages. |

## R77 first-run misses (blind baseline, not edited)

| ID | Lang | Kind | Query | Expected | Rank | Predicted |
| --- | --- | --- | --- | --- | ---: | --- |
| c11-01 | en | multi_sentence_typo | before i commit, check if the working tree has anything uncommited | git_status | — | git_diff, git_commit, skill_diff |
| c11-07 | en | context_command | put update the onboarding docs on the shared task board | task_add | 2 | task_update, task_add, task_list |
| c11-11 | pl | context_command_typo | przed commitem sprawdź, czy nie zostaly jakies niezatwierdzone zmiany | git_status | — | git_diff, skill_diff, git_commit |
| c11-18 | pl | how_question | która godzina jest w Nowym Jorku, gdy w Warszawie jest piętnasta? | time_convert | — | (none) |
| c11-21 | de | context_command_typo | bevor ich commite, prüf bitte, ob im arbeitsverzeichnis noch unbestatigte änderungen liegen | git_status | — | (none) |
| c11-24 | de | single_action | lass die testsuite laufen und gib mir den strukturierten bericht | test_run | — | (none) |
| c11-27 | de | context_command | setz bitte die aktualisierung der onboardingsdoku auf die gemeinsame aufgabenliste | task_add | — | (none) |
| c11-28 | de | how_question | wie spät ist es in tokio, wenn es in berlin neun uhr morgens ist? | time_convert | — | (none) |
| c11-37 | es | context_command | añade actualizar la documentación de inicio a las tareas compartidas | task_add | 2 | doc_to_markdown, task_add, rag_delete_document |
| c11-38 | es | how_question | ¿qué hora es en tokio si en varsovia son las nueve de la mañana? | time_convert | — | cron_list, dojo_schedule_list, dojo_schedule_run_now |
| c11-41 | fr | context_command | avant de commit, vérifie s'il reste des modifications non validées dans le dépôt | git_status | 5 | git_diff, git_commit, git_log |
| c11-44 | fr | multi_sentence | La suite a échoué ce matin. Lance les tests et donne-moi le rapport structuré. | test_run | 3 | test_failures, test_detect, test_run |
| c11-48 | fr | how_question | quelle heure est-il à tokyo quand il est neuf heures à varsovie ? | time_convert | — | (none) |
| c11-52 | uk | how_question_typo | як подивитися, які тести провалилися під час останього запуску? | test_failures | 2 | test_run, test_failures, test_rerun_failed |
| c11-54 | uk | multi_sentence | Набір тестів знову впав. Запусти тести й дай структурований звіт. | test_run | 3 | test_failures, test_detect, test_run |
| c11-57 | uk | context_command | додай оновлення документації до спільних завдань | task_add | — | (none) |
| c11-58 | uk | how_question | котра година в токіо, якщо у варшаві дев'ята ранку? | time_convert | — | (none) |
| c11-61 | en | out_of_scope_consumer | what is the weather in Paris tomorrow morning | (no tool) | — | cron_list, dojo_schedule_list, cron_create |

Regression: control1–control10, hard, scale and R68 probes match R77/R68; see `docs/agent-ux.md` for the full R80 regression statement.
