# Task cost evaluation (R15)

Five realistic tasks, 6-12 steps each, run against the real server in three profiles. Every token number comes from the server trace: `tools/list` results are measured into custom trace events, and `tools/call` events measure arguments and response content with `tokensMeasured: true`. The tokenizer is `gpt-tokenizer` r50k_base (lazy-loaded lighter BPE route; version in `tasks.json`).

Compared with R14: R14 counted `o200k_base` in this script on raw JSON-RPC/HTTP bodies. R15 uses the lighter `r50k_base` in the server, takes the schema from the server `tools/list` trace, input from measured arguments (without the JSON-RPC envelope), and output from measured response content (without the HTTP/JSON-RPC envelope). Those three differences explain the change in every row.

R15 vs R14 average total tokens per task: gateway 58,355 → 51,255 (-12.2%); coding 159,118 → 173,547 (+9.1%); full 1,353,728 → 1,526,437 (+12.8%).

| Task | Profile | Input tokens | Output tokens | Total tokens | Calls | Redundant | Time | Result |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | --- |
| Znajdź plik i popraw błąd | gateway | 44199 | 12510 | 56709 | 22 | 0 | 1609 ms | ok |
| Znajdź plik i popraw błąd | coding | 165514 | 2363 | 167877 | 8 | 0 | 830 ms | ok |
| Znajdź plik i popraw błąd | full | 1485314 | 2346 | 1487660 | 8 | 0 | 873 ms | ok |
| Sprawdź stan instalacji i napraw | gateway | 44140 | 19531 | 63671 | 22 | 0 | 1761 ms | ok |
| Sprawdź stan instalacji i napraw | coding | 165460 | 11109 | 176569 | 8 | 0 | 1548 ms | ok |
| Sprawdź stan instalacji i napraw | full | 1485263 | 11155 | 1496418 | 8 | 0 | 1480 ms | ok |
| Uratuj pamięć i sprawdź jakość | gateway | 36227 | 8789 | 45016 | 18 | 0 | 394 ms | ok |
| Uratuj pamięć i sprawdź jakość | coding | 165559 | 2529 | 168088 | 8 | 0 | 88 ms | ok |
| Uratuj pamięć i sprawdź jakość | full | 1485361 | 3000 | 1488361 | 8 | 0 | 98 ms | ok |
| Przygotuj raport z dwóch źródeł | gateway | 40263 | 9934 | 50197 | 20 | 0 | 365 ms | ok |
| Przygotuj raport z dwóch źródeł | coding | 165589 | 1863 | 167452 | 8 | 0 | 64 ms | ok |
| Przygotuj raport z dwóch źródeł | full | 1485389 | 1851 | 1487240 | 8 | 0 | 101 ms | ok |
| Przejdź przez zgodę na akcję nieodwracalną | gateway | 34259 | 6421 | 40680 | 17 | 0 | 303 ms | ok |
| Przejdź przez zgodę na akcję nieodwracalną | coding | 186257 | 1492 | 187749 | 9 | 0 | 97 ms | ok |
| Przejdź przez zgodę na akcję nieodwracalną | full | 1671032 | 1476 | 1672508 | 9 | 0 | 125 ms | ok |

## Per-step measured tokens

| Task | Profile | Step | Tool | Input | Output | Time | OK |
| --- | --- | ---: | --- | ---: | ---: | ---: | --- |
| fix-bug | gateway | 1 | search:tool_search | 2005 | 605 | 232 ms | ok |
| fix-bug | gateway | 2 | describe:tool_describe | 1998 | 835 | 5 ms | ok |
| fix-bug | gateway | 3 | dispatch:tool_dispatch | 2018 | 501 | 45 ms | ok |
| fix-bug | gateway | 4 | search:tool_search | 2006 | 616 | 55 ms | ok |
| fix-bug | gateway | 5 | describe:tool_describe | 1999 | 1008 | 9 ms | ok |
| fix-bug | gateway | 6 | dispatch:tool_dispatch | 2019 | 304 | 23 ms | ok |
| fix-bug | gateway | 7 | search:tool_search | 2004 | 588 | 67 ms | ok |
| fix-bug | gateway | 8 | describe:tool_describe | 1998 | 790 | 7 ms | ok |
| fix-bug | gateway | 9 | dispatch:tool_dispatch | 2017 | 328 | 13 ms | ok |
| fix-bug | gateway | 10 | search:tool_search | 2006 | 621 | 40 ms | ok |
| fix-bug | gateway | 11 | describe:tool_describe | 1999 | 401 | 6 ms | ok |
| fix-bug | gateway | 12 | dispatch:tool_dispatch | 2013 | 163 | 17 ms | ok |
| fix-bug | gateway | 13 | search:tool_search | 2005 | 600 | 51 ms | ok |
| fix-bug | gateway | 14 | describe:tool_describe | 1998 | 901 | 8 ms | ok |
| fix-bug | gateway | 15 | dispatch:tool_dispatch | 2033 | 40 | 13 ms | ok |
| fix-bug | gateway | 16 | dispatch:tool_dispatch | 2017 | 314 | 12 ms | ok |
| fix-bug | gateway | 17 | search:tool_search | 2005 | 625 | 33 ms | ok |
| fix-bug | gateway | 18 | describe:tool_describe | 1998 | 1017 | 7 ms | ok |
| fix-bug | gateway | 19 | dispatch:tool_dispatch | 2017 | 512 | 891 ms | ok |
| fix-bug | gateway | 20 | search:tool_search | 2003 | 603 | 41 ms | ok |
| fix-bug | gateway | 21 | describe:tool_describe | 1998 | 944 | 8 ms | ok |
| fix-bug | gateway | 22 | dispatch:tool_dispatch | 2043 | 194 | 26 ms | ok |
| fix-bug | coding | 1 | fs_list | 20686 | 510 | 11 ms | ok |
| fix-bug | coding | 2 | fs_grep | 20685 | 305 | 7 ms | ok |
| fix-bug | coding | 3 | fs_read | 20684 | 316 | 5 ms | ok |
| fix-bug | coding | 4 | test_detect | 20679 | 163 | 35 ms | ok |
| fix-bug | coding | 5 | fs_edit | 20700 | 40 | 19 ms | ok |
| fix-bug | coding | 6 | fs_read | 20684 | 324 | 7 ms | ok |
| fix-bug | coding | 7 | test_run | 20685 | 513 | 732 ms | ok |
| fix-bug | coding | 8 | memory_set | 20711 | 192 | 14 ms | ok |
| fix-bug | full | 1 | fs_list | 185661 | 513 | 12 ms | ok |
| fix-bug | full | 2 | fs_grep | 185660 | 304 | 23 ms | ok |
| fix-bug | full | 3 | fs_read | 185659 | 313 | 4 ms | ok |
| fix-bug | full | 4 | test_detect | 185654 | 162 | 6 ms | ok |
| fix-bug | full | 5 | fs_edit | 185675 | 39 | 8 ms | ok |
| fix-bug | full | 6 | fs_read | 185659 | 315 | 4 ms | ok |
| fix-bug | full | 7 | test_run | 185660 | 508 | 809 ms | ok |
| fix-bug | full | 8 | memory_set | 185686 | 192 | 7 ms | ok |
| repair-install | gateway | 1 | search:tool_search | 2004 | 667 | 26 ms | ok |
| repair-install | gateway | 2 | describe:tool_describe | 1999 | 221 | 5 ms | ok |
| repair-install | gateway | 3 | dispatch:tool_dispatch | 2002 | 8732 | 55 ms | ok |
| repair-install | gateway | 4 | search:tool_search | 2005 | 714 | 45 ms | ok |
| repair-install | gateway | 5 | describe:tool_describe | 1998 | 226 | 4 ms | ok |
| repair-install | gateway | 6 | dispatch:tool_dispatch | 2001 | 677 | 546 ms | ok |
| repair-install | gateway | 7 | search:tool_search | 2005 | 605 | 37 ms | ok |
| repair-install | gateway | 8 | describe:tool_describe | 1998 | 835 | 8 ms | ok |
| repair-install | gateway | 9 | dispatch:tool_dispatch | 2014 | 273 | 21 ms | ok |
| repair-install | gateway | 10 | search:tool_search | 2005 | 629 | 50 ms | ok |
| repair-install | gateway | 11 | describe:tool_describe | 1998 | 667 | 8 ms | ok |
| repair-install | gateway | 12 | dispatch:tool_dispatch | 2029 | 40 | 27 ms | ok |
| repair-install | gateway | 13 | search:tool_search | 2004 | 588 | 54 ms | ok |
| repair-install | gateway | 14 | describe:tool_describe | 1998 | 790 | 5 ms | ok |
| repair-install | gateway | 15 | dispatch:tool_dispatch | 2018 | 320 | 10 ms | ok |
| repair-install | gateway | 16 | dispatch:tool_dispatch | 2001 | 677 | 705 ms | ok |
| repair-install | gateway | 17 | search:tool_search | 2003 | 589 | 71 ms | ok |
| repair-install | gateway | 18 | describe:tool_describe | 1998 | 944 | 5 ms | ok |
| repair-install | gateway | 19 | dispatch:tool_dispatch | 2035 | 184 | 19 ms | ok |
| repair-install | gateway | 20 | search:tool_search | 2004 | 575 | 28 ms | ok |
| repair-install | gateway | 21 | describe:tool_describe | 1998 | 394 | 10 ms | ok |
| repair-install | gateway | 22 | dispatch:tool_dispatch | 2023 | 184 | 22 ms | ok |
| repair-install | coding | 1 | env_overview | 20668 | 8772 | 42 ms | ok |
| repair-install | coding | 2 | env_check | 20668 | 677 | 644 ms | ok |
| repair-install | coding | 3 | fs_list | 20682 | 277 | 95 ms | ok |
| repair-install | coding | 4 | fs_write | 20696 | 40 | 17 ms | ok |
| repair-install | coding | 5 | fs_read | 20685 | 298 | 4 ms | ok |
| repair-install | coding | 6 | env_check | 20668 | 677 | 727 ms | ok |
| repair-install | coding | 7 | memory_set | 20703 | 184 | 10 ms | ok |
| repair-install | coding | 8 | memory_get | 20690 | 184 | 9 ms | ok |
| repair-install | full | 1 | env_overview | 185644 | 8811 | 70 ms | ok |
| repair-install | full | 2 | env_check | 185644 | 677 | 591 ms | ok |
| repair-install | full | 3 | fs_list | 185657 | 272 | 7 ms | ok |
| repair-install | full | 4 | fs_write | 185671 | 39 | 12 ms | ok |
| repair-install | full | 5 | fs_read | 185660 | 311 | 7 ms | ok |
| repair-install | full | 6 | env_check | 185644 | 677 | 588 ms | ok |
| repair-install | full | 7 | memory_set | 185678 | 184 | 186 ms | ok |
| repair-install | full | 8 | memory_get | 185665 | 184 | 19 ms | ok |
| rescue-memory | gateway | 1 | search:tool_search | 2004 | 576 | 68 ms | ok |
| rescue-memory | gateway | 2 | describe:tool_describe | 1998 | 875 | 9 ms | ok |
| rescue-memory | gateway | 3 | dispatch:tool_dispatch | 2026 | 299 | 23 ms | ok |
| rescue-memory | gateway | 4 | search:tool_search | 2004 | 577 | 58 ms | ok |
| rescue-memory | gateway | 5 | describe:tool_describe | 1998 | 394 | 4 ms | ok |
| rescue-memory | gateway | 6 | dispatch:tool_dispatch | 2026 | 212 | 8 ms | ok |
| rescue-memory | gateway | 7 | search:tool_search | 2003 | 572 | 27 ms | ok |
| rescue-memory | gateway | 8 | describe:tool_describe | 1998 | 920 | 7 ms | ok |
| rescue-memory | gateway | 9 | dispatch:tool_dispatch | 2010 | 303 | 12 ms | ok |
| rescue-memory | gateway | 10 | search:tool_search | 2003 | 603 | 44 ms | ok |
| rescue-memory | gateway | 11 | describe:tool_describe | 1998 | 944 | 4 ms | ok |
| rescue-memory | gateway | 12 | dispatch:tool_dispatch | 2057 | 223 | 10 ms | ok |
| rescue-memory | gateway | 13 | dispatch:tool_dispatch | 2027 | 223 | 12 ms | ok |
| rescue-memory | gateway | 14 | dispatch:tool_dispatch | 2012 | 428 | 17 ms | ok |
| rescue-memory | gateway | 15 | dispatch:tool_dispatch | 2027 | 302 | 20 ms | ok |
| rescue-memory | gateway | 16 | search:tool_search | 2005 | 630 | 51 ms | ok |
| rescue-memory | gateway | 17 | describe:tool_describe | 1998 | 667 | 6 ms | ok |
| rescue-memory | gateway | 18 | dispatch:tool_dispatch | 2033 | 41 | 14 ms | ok |
| rescue-memory | coding | 1 | memory_list | 20694 | 299 | 14 ms | ok |
| rescue-memory | coding | 2 | memory_get | 20693 | 212 | 4 ms | ok |
| rescue-memory | coding | 3 | memory_search | 20678 | 550 | 16 ms | ok |
| rescue-memory | coding | 4 | memory_set | 20725 | 225 | 10 ms | ok |
| rescue-memory | coding | 5 | memory_get | 20694 | 225 | 8 ms | ok |
| rescue-memory | coding | 6 | memory_search | 20680 | 675 | 13 ms | ok |
| rescue-memory | coding | 7 | memory_list | 20695 | 302 | 12 ms | ok |
| rescue-memory | coding | 8 | fs_write | 20700 | 41 | 11 ms | ok |
| rescue-memory | full | 1 | memory_list | 185669 | 296 | 28 ms | ok |
| rescue-memory | full | 2 | memory_get | 185668 | 213 | 5 ms | ok |
| rescue-memory | full | 3 | memory_search | 185654 | 794 | 11 ms | ok |
| rescue-memory | full | 4 | memory_set | 185700 | 221 | 7 ms | ok |
| rescue-memory | full | 5 | memory_get | 185669 | 221 | 4 ms | ok |
| rescue-memory | full | 6 | memory_search | 185656 | 916 | 13 ms | ok |
| rescue-memory | full | 7 | memory_list | 185670 | 299 | 20 ms | ok |
| rescue-memory | full | 8 | fs_write | 185675 | 40 | 10 ms | ok |
| two-source-report | gateway | 1 | search:tool_search | 2004 | 575 | 32 ms | ok |
| two-source-report | gateway | 2 | describe:tool_describe | 1998 | 875 | 9 ms | ok |
| two-source-report | gateway | 3 | dispatch:tool_dispatch | 2027 | 411 | 27 ms | ok |
| two-source-report | gateway | 4 | search:tool_search | 2004 | 577 | 44 ms | ok |
| two-source-report | gateway | 5 | describe:tool_describe | 1998 | 394 | 8 ms | ok |
| two-source-report | gateway | 6 | dispatch:tool_dispatch | 2026 | 178 | 12 ms | ok |
| two-source-report | gateway | 7 | dispatch:tool_dispatch | 2026 | 179 | 10 ms | ok |
| two-source-report | gateway | 8 | search:tool_search | 2005 | 629 | 48 ms | ok |
| two-source-report | gateway | 9 | describe:tool_describe | 1998 | 667 | 14 ms | ok |
| two-source-report | gateway | 10 | dispatch:tool_dispatch | 2066 | 39 | 10 ms | ok |
| two-source-report | gateway | 11 | search:tool_search | 2004 | 589 | 51 ms | ok |
| two-source-report | gateway | 12 | describe:tool_describe | 1998 | 790 | 9 ms | ok |
| two-source-report | gateway | 13 | dispatch:tool_dispatch | 2017 | 334 | 13 ms | ok |
| two-source-report | gateway | 14 | search:tool_search | 2003 | 594 | 23 ms | ok |
| two-source-report | gateway | 15 | describe:tool_describe | 1998 | 944 | 7 ms | ok |
| two-source-report | gateway | 16 | dispatch:tool_dispatch | 2047 | 200 | 11 ms | ok |
| two-source-report | gateway | 17 | dispatch:tool_dispatch | 2025 | 200 | 7 ms | ok |
| two-source-report | gateway | 18 | search:tool_search | 2005 | 604 | 22 ms | ok |
| two-source-report | gateway | 19 | describe:tool_describe | 1998 | 835 | 3 ms | ok |
| two-source-report | gateway | 20 | dispatch:tool_dispatch | 2016 | 320 | 5 ms | ok |
| two-source-report | coding | 1 | memory_list | 20695 | 411 | 19 ms | ok |
| two-source-report | coding | 2 | memory_get | 20693 | 178 | 4 ms | ok |
| two-source-report | coding | 3 | memory_get | 20693 | 181 | 5 ms | ok |
| two-source-report | coding | 4 | fs_write | 20733 | 39 | 7 ms | ok |
| two-source-report | coding | 5 | fs_read | 20684 | 338 | 6 ms | ok |
| two-source-report | coding | 6 | memory_set | 20715 | 198 | 7 ms | ok |
| two-source-report | coding | 7 | memory_get | 20692 | 198 | 5 ms | ok |
| two-source-report | coding | 8 | fs_list | 20684 | 320 | 11 ms | ok |
| two-source-report | full | 1 | memory_list | 185670 | 405 | 22 ms | ok |
| two-source-report | full | 2 | memory_get | 185668 | 177 | 3 ms | ok |
| two-source-report | full | 3 | memory_get | 185668 | 179 | 37 ms | ok |
| two-source-report | full | 4 | fs_write | 185708 | 38 | 14 ms | ok |
| two-source-report | full | 5 | fs_read | 185659 | 341 | 8 ms | ok |
| two-source-report | full | 6 | memory_set | 185690 | 196 | 9 ms | ok |
| two-source-report | full | 7 | memory_get | 185667 | 196 | 4 ms | ok |
| two-source-report | full | 8 | fs_list | 185659 | 319 | 4 ms | ok |
| consent-action | gateway | 1 | search:tool_search | 2003 | 602 | 26 ms | ok |
| consent-action | gateway | 2 | describe:tool_describe | 1998 | 944 | 4 ms | ok |
| consent-action | gateway | 3 | dispatch:tool_dispatch | 2035 | 185 | 18 ms | ok |
| consent-action | gateway | 4 | search:tool_search | 2004 | 577 | 37 ms | ok |
| consent-action | gateway | 5 | describe:tool_describe | 1998 | 394 | 6 ms | ok |
| consent-action | gateway | 6 | dispatch:tool_dispatch | 2025 | 185 | 14 ms | ok |
| consent-action | gateway | 7 | search:tool_search | 2004 | 576 | 42 ms | ok |
| consent-action | gateway | 8 | describe:tool_describe | 1998 | 875 | 4 ms | ok |
| consent-action | gateway | 9 | dispatch:tool_dispatch | 2026 | 296 | 21 ms | ok |
| consent-action | gateway | 10 | search:tool_search | 2004 | 570 | 33 ms | ok |
| consent-action | gateway | 11 | describe:tool_describe | 1998 | 390 | 4 ms | ok |
| consent-action | gateway | 12 | dispatch:tool_dispatch | 2025 | 188 | 7 ms | error |
| consent-action | gateway | 13 | dispatch:tool_dispatch | 2025 | 116 | 19 ms | error |
| consent-action | gateway | 14 | dispatch:tool_dispatch | 2025 | 39 | 33 ms | ok |
| consent-action | gateway | 15 | dispatch:tool_dispatch | 2025 | 98 | 12 ms | error |
| consent-action | gateway | 16 | dispatch:tool_dispatch | 2040 | 193 | 12 ms | ok |
| consent-action | gateway | 17 | dispatch:tool_dispatch | 2026 | 193 | 11 ms | ok |
| consent-action | coding | 1 | memory_set | 20702 | 185 | 7 ms | ok |
| consent-action | coding | 2 | memory_get | 20692 | 185 | 8 ms | ok |
| consent-action | coding | 3 | memory_list | 20694 | 296 | 31 ms | ok |
| consent-action | coding | 4 | memory_delete | 20692 | 188 | 3 ms | error |
| consent-action | coding | 5 | memory_delete | 20692 | 119 | 11 ms | error |
| consent-action | coding | 6 | memory_delete | 20692 | 39 | 18 ms | ok |
| consent-action | coding | 7 | memory_get | 20692 | 98 | 5 ms | error |
| consent-action | coding | 8 | memory_set | 20708 | 191 | 8 ms | ok |
| consent-action | coding | 9 | memory_get | 20693 | 191 | 6 ms | ok |
| consent-action | full | 1 | memory_set | 185677 | 183 | 7 ms | ok |
| consent-action | full | 2 | memory_get | 185667 | 183 | 8 ms | ok |
| consent-action | full | 3 | memory_list | 185669 | 293 | 53 ms | ok |
| consent-action | full | 4 | memory_delete | 185667 | 188 | 5 ms | error |
| consent-action | full | 5 | memory_delete | 185667 | 116 | 16 ms | error |
| consent-action | full | 6 | memory_delete | 185667 | 38 | 12 ms | ok |
| consent-action | full | 7 | memory_get | 185667 | 97 | 6 ms | error |
| consent-action | full | 8 | memory_set | 185683 | 189 | 8 ms | ok |
| consent-action | full | 9 | memory_get | 185668 | 189 | 10 ms | ok |

