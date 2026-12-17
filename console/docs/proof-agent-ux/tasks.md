# Task cost evaluation (R15)

Five realistic tasks, 6-12 steps each, run against the real server in three profiles. Every token number comes from the server trace: `tools/list` results are measured into custom trace events, and `tools/call` events measure arguments and response content with `tokensMeasured: true`. The tokenizer is `gpt-tokenizer` r50k_base (lazy-loaded lighter BPE route; version in `tasks.json`).

Compared with R14: R14 counted `o200k_base` in this script on raw JSON-RPC/HTTP bodies. R15 uses the lighter `r50k_base` in the server, takes the schema from the server `tools/list` trace, input from measured arguments (without the JSON-RPC envelope), and output from measured response content (without the HTTP/JSON-RPC envelope). Those three differences explain the change in every row.

R15 vs R14 average total tokens per task: gateway 58,355 → 60,234 (+3.2%); coding 159,118 → 173,556 (+9.1%); full 1,353,728 → 1,530,212 (+13.0%).

| Task | Profile | Input tokens | Output tokens | Total tokens | Calls | Redundant | Time | Result |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | --- |
| Znajdź plik i popraw błąd | gateway | 54165 | 12502 | 66667 | 22 | 0 | 467 ms | ok |
| Znajdź plik i popraw błąd | coding | 165514 | 2356 | 167870 | 8 | 0 | 217 ms | ok |
| Znajdź plik i popraw błąd | full | 1488986 | 2343 | 1491329 | 8 | 0 | 191 ms | ok |
| Sprawdź stan instalacji i napraw | gateway | 54106 | 19587 | 73693 | 22 | 0 | 542 ms | ok |
| Sprawdź stan instalacji i napraw | coding | 165460 | 11163 | 176623 | 8 | 0 | 359 ms | ok |
| Sprawdź stan instalacji i napraw | full | 1488935 | 11205 | 1500140 | 8 | 0 | 332 ms | ok |
| Uratuj pamięć i sprawdź jakość | gateway | 44381 | 8794 | 53175 | 18 | 0 | 108 ms | ok |
| Uratuj pamięć i sprawdź jakość | coding | 165559 | 2525 | 168084 | 8 | 0 | 19 ms | ok |
| Uratuj pamięć i sprawdź jakość | full | 1489033 | 2997 | 1492030 | 8 | 0 | 25 ms | ok |
| Przygotuj raport z dwóch źródeł | gateway | 49323 | 9929 | 59252 | 20 | 0 | 113 ms | ok |
| Przygotuj raport z dwóch źródeł | coding | 165589 | 1864 | 167453 | 8 | 0 | 16 ms | ok |
| Przygotuj raport z dwóch źródeł | full | 1489061 | 1854 | 1490915 | 8 | 0 | 15 ms | ok |
| Przejdź przez zgodę na akcję nieodwracalną | gateway | 41960 | 6422 | 48382 | 17 | 0 | 88 ms | ok |
| Przejdź przez zgodę na akcję nieodwracalną | coding | 186257 | 1494 | 187751 | 9 | 0 | 20 ms | ok |
| Przejdź przez zgodę na akcję nieodwracalną | full | 1675163 | 1481 | 1676644 | 9 | 0 | 20 ms | ok |

## Per-step measured tokens

| Task | Profile | Step | Tool | Input | Output | Time | OK |
| --- | --- | ---: | --- | ---: | ---: | ---: | --- |
| fix-bug | gateway | 1 | search:tool_search | 2458 | 604 | 112 ms | ok |
| fix-bug | gateway | 2 | describe:tool_describe | 2451 | 835 | 3 ms | ok |
| fix-bug | gateway | 3 | dispatch:tool_dispatch | 2471 | 501 | 6 ms | ok |
| fix-bug | gateway | 4 | search:tool_search | 2459 | 617 | 25 ms | ok |
| fix-bug | gateway | 5 | describe:tool_describe | 2452 | 1008 | 2 ms | ok |
| fix-bug | gateway | 6 | dispatch:tool_dispatch | 2472 | 304 | 6 ms | ok |
| fix-bug | gateway | 7 | search:tool_search | 2457 | 588 | 17 ms | ok |
| fix-bug | gateway | 8 | describe:tool_describe | 2451 | 790 | 2 ms | ok |
| fix-bug | gateway | 9 | dispatch:tool_dispatch | 2470 | 328 | 4 ms | ok |
| fix-bug | gateway | 10 | search:tool_search | 2459 | 621 | 18 ms | ok |
| fix-bug | gateway | 11 | describe:tool_describe | 2452 | 401 | 2 ms | ok |
| fix-bug | gateway | 12 | dispatch:tool_dispatch | 2466 | 163 | 5 ms | ok |
| fix-bug | gateway | 13 | search:tool_search | 2458 | 599 | 22 ms | ok |
| fix-bug | gateway | 14 | describe:tool_describe | 2451 | 901 | 1 ms | ok |
| fix-bug | gateway | 15 | dispatch:tool_dispatch | 2486 | 40 | 5 ms | ok |
| fix-bug | gateway | 16 | dispatch:tool_dispatch | 2470 | 314 | 4 ms | ok |
| fix-bug | gateway | 17 | search:tool_search | 2458 | 625 | 18 ms | ok |
| fix-bug | gateway | 18 | describe:tool_describe | 2451 | 1017 | 2 ms | ok |
| fix-bug | gateway | 19 | dispatch:tool_dispatch | 2470 | 506 | 181 ms | ok |
| fix-bug | gateway | 20 | search:tool_search | 2456 | 604 | 25 ms | ok |
| fix-bug | gateway | 21 | describe:tool_describe | 2451 | 944 | 2 ms | ok |
| fix-bug | gateway | 22 | dispatch:tool_dispatch | 2496 | 192 | 5 ms | ok |
| fix-bug | coding | 1 | fs_list | 20686 | 509 | 2 ms | ok |
| fix-bug | coding | 2 | fs_grep | 20685 | 304 | 3 ms | ok |
| fix-bug | coding | 3 | fs_read | 20684 | 316 | 2 ms | ok |
| fix-bug | coding | 4 | test_detect | 20679 | 163 | 3 ms | ok |
| fix-bug | coding | 5 | fs_edit | 20700 | 40 | 3 ms | ok |
| fix-bug | coding | 6 | fs_read | 20684 | 324 | 2 ms | ok |
| fix-bug | coding | 7 | test_run | 20685 | 508 | 199 ms | ok |
| fix-bug | coding | 8 | memory_set | 20711 | 192 | 3 ms | ok |
| fix-bug | full | 1 | fs_list | 186120 | 512 | 2 ms | ok |
| fix-bug | full | 2 | fs_grep | 186119 | 304 | 3 ms | ok |
| fix-bug | full | 3 | fs_read | 186118 | 313 | 1 ms | ok |
| fix-bug | full | 4 | test_detect | 186113 | 162 | 2 ms | ok |
| fix-bug | full | 5 | fs_edit | 186134 | 39 | 2 ms | ok |
| fix-bug | full | 6 | fs_read | 186118 | 315 | 2 ms | ok |
| fix-bug | full | 7 | test_run | 186119 | 508 | 177 ms | ok |
| fix-bug | full | 8 | memory_set | 186145 | 190 | 2 ms | ok |
| repair-install | gateway | 1 | search:tool_search | 2457 | 665 | 22 ms | ok |
| repair-install | gateway | 2 | describe:tool_describe | 2452 | 221 | 2 ms | ok |
| repair-install | gateway | 3 | dispatch:tool_dispatch | 2455 | 8786 | 23 ms | ok |
| repair-install | gateway | 4 | search:tool_search | 2458 | 714 | 15 ms | ok |
| repair-install | gateway | 5 | describe:tool_describe | 2451 | 226 | 2 ms | ok |
| repair-install | gateway | 6 | dispatch:tool_dispatch | 2454 | 677 | 191 ms | ok |
| repair-install | gateway | 7 | search:tool_search | 2458 | 604 | 21 ms | ok |
| repair-install | gateway | 8 | describe:tool_describe | 2451 | 835 | 2 ms | ok |
| repair-install | gateway | 9 | dispatch:tool_dispatch | 2467 | 274 | 3 ms | ok |
| repair-install | gateway | 10 | search:tool_search | 2458 | 630 | 30 ms | ok |
| repair-install | gateway | 11 | describe:tool_describe | 2451 | 667 | 2 ms | ok |
| repair-install | gateway | 12 | dispatch:tool_dispatch | 2482 | 40 | 4 ms | ok |
| repair-install | gateway | 13 | search:tool_search | 2457 | 589 | 14 ms | ok |
| repair-install | gateway | 14 | describe:tool_describe | 2451 | 790 | 1 ms | ok |
| repair-install | gateway | 15 | dispatch:tool_dispatch | 2471 | 321 | 3 ms | ok |
| repair-install | gateway | 16 | dispatch:tool_dispatch | 2454 | 677 | 161 ms | ok |
| repair-install | gateway | 17 | search:tool_search | 2456 | 590 | 17 ms | ok |
| repair-install | gateway | 18 | describe:tool_describe | 2451 | 944 | 2 ms | ok |
| repair-install | gateway | 19 | dispatch:tool_dispatch | 2488 | 184 | 4 ms | ok |
| repair-install | gateway | 20 | search:tool_search | 2457 | 575 | 17 ms | ok |
| repair-install | gateway | 21 | describe:tool_describe | 2451 | 394 | 2 ms | ok |
| repair-install | gateway | 22 | dispatch:tool_dispatch | 2476 | 184 | 4 ms | ok |
| repair-install | coding | 1 | env_overview | 20668 | 8826 | 18 ms | ok |
| repair-install | coding | 2 | env_check | 20668 | 677 | 173 ms | ok |
| repair-install | coding | 3 | fs_list | 20682 | 277 | 2 ms | ok |
| repair-install | coding | 4 | fs_write | 20696 | 40 | 2 ms | ok |
| repair-install | coding | 5 | fs_read | 20685 | 298 | 2 ms | ok |
| repair-install | coding | 6 | env_check | 20668 | 677 | 159 ms | ok |
| repair-install | coding | 7 | memory_set | 20703 | 184 | 2 ms | ok |
| repair-install | coding | 8 | memory_get | 20690 | 184 | 1 ms | ok |
| repair-install | full | 1 | env_overview | 186103 | 8865 | 13 ms | ok |
| repair-install | full | 2 | env_check | 186103 | 677 | 155 ms | ok |
| repair-install | full | 3 | fs_list | 186116 | 272 | 2 ms | ok |
| repair-install | full | 4 | fs_write | 186130 | 39 | 3 ms | ok |
| repair-install | full | 5 | fs_read | 186119 | 311 | 1 ms | ok |
| repair-install | full | 6 | env_check | 186103 | 677 | 155 ms | ok |
| repair-install | full | 7 | memory_set | 186137 | 182 | 2 ms | ok |
| repair-install | full | 8 | memory_get | 186124 | 182 | 1 ms | ok |
| rescue-memory | gateway | 1 | search:tool_search | 2457 | 576 | 14 ms | ok |
| rescue-memory | gateway | 2 | describe:tool_describe | 2451 | 875 | 1 ms | ok |
| rescue-memory | gateway | 3 | dispatch:tool_dispatch | 2479 | 299 | 4 ms | ok |
| rescue-memory | gateway | 4 | search:tool_search | 2457 | 577 | 14 ms | ok |
| rescue-memory | gateway | 5 | describe:tool_describe | 2451 | 394 | 1 ms | ok |
| rescue-memory | gateway | 6 | dispatch:tool_dispatch | 2479 | 212 | 2 ms | ok |
| rescue-memory | gateway | 7 | search:tool_search | 2456 | 572 | 13 ms | ok |
| rescue-memory | gateway | 8 | describe:tool_describe | 2451 | 920 | 8 ms | ok |
| rescue-memory | gateway | 9 | dispatch:tool_dispatch | 2463 | 303 | 5 ms | ok |
| rescue-memory | gateway | 10 | search:tool_search | 2456 | 604 | 13 ms | ok |
| rescue-memory | gateway | 11 | describe:tool_describe | 2451 | 944 | 1 ms | ok |
| rescue-memory | gateway | 12 | dispatch:tool_dispatch | 2510 | 225 | 3 ms | ok |
| rescue-memory | gateway | 13 | dispatch:tool_dispatch | 2480 | 225 | 3 ms | ok |
| rescue-memory | gateway | 14 | dispatch:tool_dispatch | 2465 | 428 | 4 ms | ok |
| rescue-memory | gateway | 15 | dispatch:tool_dispatch | 2480 | 302 | 4 ms | ok |
| rescue-memory | gateway | 16 | search:tool_search | 2458 | 630 | 13 ms | ok |
| rescue-memory | gateway | 17 | describe:tool_describe | 2451 | 667 | 2 ms | ok |
| rescue-memory | gateway | 18 | dispatch:tool_dispatch | 2486 | 41 | 3 ms | ok |
| rescue-memory | coding | 1 | memory_list | 20694 | 299 | 4 ms | ok |
| rescue-memory | coding | 2 | memory_get | 20693 | 212 | 1 ms | ok |
| rescue-memory | coding | 3 | memory_search | 20678 | 550 | 3 ms | ok |
| rescue-memory | coding | 4 | memory_set | 20725 | 223 | 2 ms | ok |
| rescue-memory | coding | 5 | memory_get | 20694 | 223 | 1 ms | ok |
| rescue-memory | coding | 6 | memory_search | 20680 | 675 | 3 ms | ok |
| rescue-memory | coding | 7 | memory_list | 20695 | 302 | 3 ms | ok |
| rescue-memory | coding | 8 | fs_write | 20700 | 41 | 2 ms | ok |
| rescue-memory | full | 1 | memory_list | 186128 | 296 | 4 ms | ok |
| rescue-memory | full | 2 | memory_get | 186127 | 210 | 1 ms | ok |
| rescue-memory | full | 3 | memory_search | 186113 | 794 | 3 ms | ok |
| rescue-memory | full | 4 | memory_set | 186159 | 221 | 2 ms | ok |
| rescue-memory | full | 5 | memory_get | 186128 | 221 | 2 ms | ok |
| rescue-memory | full | 6 | memory_search | 186115 | 916 | 8 ms | ok |
| rescue-memory | full | 7 | memory_list | 186129 | 299 | 3 ms | ok |
| rescue-memory | full | 8 | fs_write | 186134 | 40 | 2 ms | ok |
| two-source-report | gateway | 1 | search:tool_search | 2457 | 575 | 13 ms | ok |
| two-source-report | gateway | 2 | describe:tool_describe | 2451 | 875 | 1 ms | ok |
| two-source-report | gateway | 3 | dispatch:tool_dispatch | 2480 | 411 | 5 ms | ok |
| two-source-report | gateway | 4 | search:tool_search | 2457 | 577 | 14 ms | ok |
| two-source-report | gateway | 5 | describe:tool_describe | 2451 | 394 | 1 ms | ok |
| two-source-report | gateway | 6 | dispatch:tool_dispatch | 2479 | 178 | 2 ms | ok |
| two-source-report | gateway | 7 | dispatch:tool_dispatch | 2479 | 180 | 2 ms | ok |
| two-source-report | gateway | 8 | search:tool_search | 2458 | 629 | 13 ms | ok |
| two-source-report | gateway | 9 | describe:tool_describe | 2451 | 667 | 1 ms | ok |
| two-source-report | gateway | 10 | dispatch:tool_dispatch | 2519 | 39 | 3 ms | ok |
| two-source-report | gateway | 11 | search:tool_search | 2457 | 588 | 17 ms | ok |
| two-source-report | gateway | 12 | describe:tool_describe | 2451 | 790 | 1 ms | ok |
| two-source-report | gateway | 13 | dispatch:tool_dispatch | 2470 | 334 | 3 ms | ok |
| two-source-report | gateway | 14 | search:tool_search | 2456 | 593 | 14 ms | ok |
| two-source-report | gateway | 15 | describe:tool_describe | 2451 | 944 | 2 ms | ok |
| two-source-report | gateway | 16 | dispatch:tool_dispatch | 2500 | 198 | 2 ms | ok |
| two-source-report | gateway | 17 | dispatch:tool_dispatch | 2478 | 198 | 2 ms | ok |
| two-source-report | gateway | 18 | search:tool_search | 2458 | 604 | 13 ms | ok |
| two-source-report | gateway | 19 | describe:tool_describe | 2451 | 835 | 1 ms | ok |
| two-source-report | gateway | 20 | dispatch:tool_dispatch | 2469 | 320 | 3 ms | ok |
| two-source-report | coding | 1 | memory_list | 20695 | 411 | 4 ms | ok |
| two-source-report | coding | 2 | memory_get | 20693 | 179 | 1 ms | ok |
| two-source-report | coding | 3 | memory_get | 20693 | 181 | 2 ms | ok |
| two-source-report | coding | 4 | fs_write | 20733 | 39 | 2 ms | ok |
| two-source-report | coding | 5 | fs_read | 20684 | 338 | 2 ms | ok |
| two-source-report | coding | 6 | memory_set | 20715 | 198 | 2 ms | ok |
| two-source-report | coding | 7 | memory_get | 20692 | 198 | 2 ms | ok |
| two-source-report | coding | 8 | fs_list | 20684 | 320 | 1 ms | ok |
| two-source-report | full | 1 | memory_list | 186129 | 405 | 5 ms | ok |
| two-source-report | full | 2 | memory_get | 186127 | 176 | 1 ms | ok |
| two-source-report | full | 3 | memory_get | 186127 | 178 | 2 ms | ok |
| two-source-report | full | 4 | fs_write | 186167 | 38 | 1 ms | ok |
| two-source-report | full | 5 | fs_read | 186118 | 342 | 2 ms | ok |
| two-source-report | full | 6 | memory_set | 186149 | 198 | 2 ms | ok |
| two-source-report | full | 7 | memory_get | 186126 | 198 | 1 ms | ok |
| two-source-report | full | 8 | fs_list | 186118 | 319 | 1 ms | ok |
| consent-action | gateway | 1 | search:tool_search | 2456 | 601 | 14 ms | ok |
| consent-action | gateway | 2 | describe:tool_describe | 2451 | 944 | 1 ms | ok |
| consent-action | gateway | 3 | dispatch:tool_dispatch | 2488 | 185 | 3 ms | ok |
| consent-action | gateway | 4 | search:tool_search | 2457 | 577 | 13 ms | ok |
| consent-action | gateway | 5 | describe:tool_describe | 2451 | 394 | 1 ms | ok |
| consent-action | gateway | 6 | dispatch:tool_dispatch | 2478 | 185 | 3 ms | ok |
| consent-action | gateway | 7 | search:tool_search | 2457 | 576 | 13 ms | ok |
| consent-action | gateway | 8 | describe:tool_describe | 2451 | 875 | 1 ms | ok |
| consent-action | gateway | 9 | dispatch:tool_dispatch | 2479 | 296 | 7 ms | ok |
| consent-action | gateway | 10 | search:tool_search | 2457 | 569 | 13 ms | ok |
| consent-action | gateway | 11 | describe:tool_describe | 2451 | 390 | 1 ms | ok |
| consent-action | gateway | 12 | dispatch:tool_dispatch | 2478 | 188 | 3 ms | error |
| consent-action | gateway | 13 | dispatch:tool_dispatch | 2478 | 119 | 4 ms | error |
| consent-action | gateway | 14 | dispatch:tool_dispatch | 2478 | 39 | 4 ms | ok |
| consent-action | gateway | 15 | dispatch:tool_dispatch | 2478 | 98 | 2 ms | error |
| consent-action | gateway | 16 | dispatch:tool_dispatch | 2493 | 193 | 3 ms | ok |
| consent-action | gateway | 17 | dispatch:tool_dispatch | 2479 | 193 | 2 ms | ok |
| consent-action | coding | 1 | memory_set | 20702 | 187 | 2 ms | ok |
| consent-action | coding | 2 | memory_get | 20692 | 187 | 1 ms | ok |
| consent-action | coding | 3 | memory_list | 20694 | 296 | 5 ms | ok |
| consent-action | coding | 4 | memory_delete | 20692 | 188 | 1 ms | error |
| consent-action | coding | 5 | memory_delete | 20692 | 113 | 4 ms | error |
| consent-action | coding | 6 | memory_delete | 20692 | 39 | 3 ms | ok |
| consent-action | coding | 7 | memory_get | 20692 | 98 | 1 ms | error |
| consent-action | coding | 8 | memory_set | 20708 | 193 | 2 ms | ok |
| consent-action | coding | 9 | memory_get | 20693 | 193 | 1 ms | ok |
| consent-action | full | 1 | memory_set | 186136 | 185 | 2 ms | ok |
| consent-action | full | 2 | memory_get | 186126 | 185 | 1 ms | ok |
| consent-action | full | 3 | memory_list | 186128 | 293 | 6 ms | ok |
| consent-action | full | 4 | memory_delete | 186126 | 188 | 1 ms | error |
| consent-action | full | 5 | memory_delete | 186126 | 113 | 2 ms | error |
| consent-action | full | 6 | memory_delete | 186126 | 38 | 4 ms | ok |
| consent-action | full | 7 | memory_get | 186126 | 97 | 1 ms | error |
| consent-action | full | 8 | memory_set | 186142 | 191 | 2 ms | ok |
| consent-action | full | 9 | memory_get | 186127 | 191 | 1 ms | ok |

