# Task cost evaluation (R15)

Five realistic tasks, 6-12 steps each, run against the real server in three profiles. Every token number comes from the server trace: `tools/list` results are measured into custom trace events, and `tools/call` events measure arguments and response content with `tokensMeasured: true`. The tokenizer is `gpt-tokenizer` r50k_base (lazy-loaded lighter BPE route; version in `tasks.json`).

Compared with R14: R14 counted `o200k_base` in this script on raw JSON-RPC/HTTP bodies. R15 uses the lighter `r50k_base` in the server, takes the schema from the server `tools/list` trace, input from measured arguments (without the JSON-RPC envelope), and output from measured response content (without the HTTP/JSON-RPC envelope). Those three differences explain the change in every row.

R15 vs R14 average total tokens per task: gateway 58,355 → 51,366 (-12.0%); coding 159,118 → 173,542 (+9.1%); full 1,353,728 → 1,522,547 (+12.5%).

| Task | Profile | Input tokens | Output tokens | Total tokens | Calls | Redundant | Time | Result |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | --- |
| Znajdź plik i popraw błąd | gateway | 44199 | 12622 | 56821 | 22 | 0 | 726 ms | ok |
| Znajdź plik i popraw błąd | coding | 165514 | 2358 | 167872 | 8 | 0 | 309 ms | ok |
| Znajdź plik i popraw błąd | full | 1481522 | 2347 | 1483869 | 8 | 0 | 274 ms | ok |
| Sprawdź stan instalacji i napraw | gateway | 44140 | 19685 | 63825 | 22 | 0 | 1047 ms | ok |
| Sprawdź stan instalacji i napraw | coding | 165460 | 11094 | 176554 | 8 | 0 | 949 ms | ok |
| Sprawdź stan instalacji i napraw | full | 1481471 | 11136 | 1492607 | 8 | 0 | 1075 ms | ok |
| Uratuj pamięć i sprawdź jakość | gateway | 36227 | 8877 | 45104 | 18 | 0 | 210 ms | ok |
| Uratuj pamięć i sprawdź jakość | coding | 165559 | 2531 | 168090 | 8 | 0 | 63 ms | ok |
| Uratuj pamięć i sprawdź jakość | full | 1481569 | 3000 | 1484569 | 8 | 0 | 44 ms | ok |
| Przygotuj raport z dwóch źródeł | gateway | 40263 | 10019 | 50282 | 20 | 0 | 169 ms | ok |
| Przygotuj raport z dwóch źródeł | coding | 165589 | 1868 | 167457 | 8 | 0 | 38 ms | ok |
| Przygotuj raport z dwóch źródeł | full | 1481597 | 1854 | 1483451 | 8 | 0 | 39 ms | ok |
| Przejdź przez zgodę na akcję nieodwracalną | gateway | 34259 | 6538 | 40797 | 17 | 0 | 166 ms | ok |
| Przejdź przez zgodę na akcję nieodwracalną | coding | 186257 | 1479 | 187736 | 9 | 0 | 74 ms | ok |
| Przejdź przez zgodę na akcję nieodwracalną | full | 1666766 | 1471 | 1668237 | 9 | 0 | 111 ms | ok |

## Per-step measured tokens

| Task | Profile | Step | Tool | Input | Output | Time | OK |
| --- | --- | ---: | --- | ---: | ---: | ---: | --- |
| fix-bug | gateway | 1 | search:tool_search | 2005 | 632 | 168 ms | ok |
| fix-bug | gateway | 2 | describe:tool_describe | 1998 | 835 | 5 ms | ok |
| fix-bug | gateway | 3 | dispatch:tool_dispatch | 2018 | 501 | 12 ms | ok |
| fix-bug | gateway | 4 | search:tool_search | 2006 | 609 | 39 ms | ok |
| fix-bug | gateway | 5 | describe:tool_describe | 1999 | 1008 | 6 ms | ok |
| fix-bug | gateway | 6 | dispatch:tool_dispatch | 2019 | 304 | 29 ms | ok |
| fix-bug | gateway | 7 | search:tool_search | 2004 | 601 | 22 ms | ok |
| fix-bug | gateway | 8 | describe:tool_describe | 1998 | 790 | 3 ms | ok |
| fix-bug | gateway | 9 | dispatch:tool_dispatch | 2017 | 328 | 7 ms | ok |
| fix-bug | gateway | 10 | search:tool_search | 2006 | 649 | 25 ms | ok |
| fix-bug | gateway | 11 | describe:tool_describe | 1999 | 401 | 3 ms | ok |
| fix-bug | gateway | 12 | dispatch:tool_dispatch | 2013 | 163 | 10 ms | ok |
| fix-bug | gateway | 13 | search:tool_search | 2005 | 599 | 27 ms | ok |
| fix-bug | gateway | 14 | describe:tool_describe | 1998 | 901 | 9 ms | ok |
| fix-bug | gateway | 15 | dispatch:tool_dispatch | 2033 | 40 | 24 ms | ok |
| fix-bug | gateway | 16 | dispatch:tool_dispatch | 2017 | 314 | 6 ms | ok |
| fix-bug | gateway | 17 | search:tool_search | 2005 | 624 | 47 ms | ok |
| fix-bug | gateway | 18 | describe:tool_describe | 1998 | 1017 | 3 ms | ok |
| fix-bug | gateway | 19 | dispatch:tool_dispatch | 2017 | 510 | 249 ms | ok |
| fix-bug | gateway | 20 | search:tool_search | 2003 | 660 | 23 ms | ok |
| fix-bug | gateway | 21 | describe:tool_describe | 1998 | 944 | 2 ms | ok |
| fix-bug | gateway | 22 | dispatch:tool_dispatch | 2043 | 192 | 7 ms | ok |
| fix-bug | coding | 1 | fs_list | 20686 | 510 | 6 ms | ok |
| fix-bug | coding | 2 | fs_grep | 20685 | 305 | 6 ms | ok |
| fix-bug | coding | 3 | fs_read | 20684 | 316 | 6 ms | ok |
| fix-bug | coding | 4 | test_detect | 20679 | 163 | 3 ms | ok |
| fix-bug | coding | 5 | fs_edit | 20700 | 40 | 4 ms | ok |
| fix-bug | coding | 6 | fs_read | 20684 | 324 | 3 ms | ok |
| fix-bug | coding | 7 | test_run | 20685 | 508 | 275 ms | ok |
| fix-bug | coding | 8 | memory_set | 20711 | 192 | 6 ms | ok |
| fix-bug | full | 1 | fs_list | 185187 | 512 | 4 ms | ok |
| fix-bug | full | 2 | fs_grep | 185186 | 304 | 5 ms | ok |
| fix-bug | full | 3 | fs_read | 185185 | 313 | 3 ms | ok |
| fix-bug | full | 4 | test_detect | 185180 | 162 | 4 ms | ok |
| fix-bug | full | 5 | fs_edit | 185201 | 39 | 5 ms | ok |
| fix-bug | full | 6 | fs_read | 185185 | 316 | 3 ms | ok |
| fix-bug | full | 7 | test_run | 185186 | 511 | 246 ms | ok |
| fix-bug | full | 8 | memory_set | 185212 | 190 | 4 ms | ok |
| repair-install | gateway | 1 | search:tool_search | 2004 | 690 | 18 ms | ok |
| repair-install | gateway | 2 | describe:tool_describe | 1999 | 221 | 2 ms | ok |
| repair-install | gateway | 3 | dispatch:tool_dispatch | 2002 | 8717 | 35 ms | ok |
| repair-install | gateway | 4 | search:tool_search | 2005 | 765 | 27 ms | ok |
| repair-install | gateway | 5 | describe:tool_describe | 1998 | 226 | 1 ms | ok |
| repair-install | gateway | 6 | dispatch:tool_dispatch | 2001 | 677 | 300 ms | ok |
| repair-install | gateway | 7 | search:tool_search | 2005 | 632 | 20 ms | ok |
| repair-install | gateway | 8 | describe:tool_describe | 1998 | 835 | 2 ms | ok |
| repair-install | gateway | 9 | dispatch:tool_dispatch | 2014 | 273 | 6 ms | ok |
| repair-install | gateway | 10 | search:tool_search | 2005 | 610 | 16 ms | ok |
| repair-install | gateway | 11 | describe:tool_describe | 1998 | 667 | 3 ms | ok |
| repair-install | gateway | 12 | dispatch:tool_dispatch | 2029 | 40 | 15 ms | ok |
| repair-install | gateway | 13 | search:tool_search | 2004 | 601 | 18 ms | ok |
| repair-install | gateway | 14 | describe:tool_describe | 1998 | 790 | 2 ms | ok |
| repair-install | gateway | 15 | dispatch:tool_dispatch | 2018 | 320 | 4 ms | ok |
| repair-install | gateway | 16 | dispatch:tool_dispatch | 2001 | 677 | 508 ms | ok |
| repair-install | gateway | 17 | search:tool_search | 2003 | 661 | 19 ms | ok |
| repair-install | gateway | 18 | describe:tool_describe | 1998 | 944 | 2 ms | ok |
| repair-install | gateway | 19 | dispatch:tool_dispatch | 2035 | 184 | 7 ms | ok |
| repair-install | gateway | 20 | search:tool_search | 2004 | 577 | 33 ms | ok |
| repair-install | gateway | 21 | describe:tool_describe | 1998 | 394 | 3 ms | ok |
| repair-install | gateway | 22 | dispatch:tool_dispatch | 2023 | 184 | 6 ms | ok |
| repair-install | coding | 1 | env_overview | 20668 | 8757 | 25 ms | ok |
| repair-install | coding | 2 | env_check | 20668 | 677 | 419 ms | ok |
| repair-install | coding | 3 | fs_list | 20682 | 277 | 5 ms | ok |
| repair-install | coding | 4 | fs_write | 20696 | 40 | 4 ms | ok |
| repair-install | coding | 5 | fs_read | 20685 | 298 | 4 ms | ok |
| repair-install | coding | 6 | env_check | 20668 | 677 | 469 ms | ok |
| repair-install | coding | 7 | memory_set | 20703 | 184 | 10 ms | ok |
| repair-install | coding | 8 | memory_get | 20690 | 184 | 13 ms | ok |
| repair-install | full | 1 | env_overview | 185170 | 8796 | 52 ms | ok |
| repair-install | full | 2 | env_check | 185170 | 677 | 452 ms | ok |
| repair-install | full | 3 | fs_list | 185183 | 272 | 5 ms | ok |
| repair-install | full | 4 | fs_write | 185197 | 39 | 8 ms | ok |
| repair-install | full | 5 | fs_read | 185186 | 311 | 3 ms | ok |
| repair-install | full | 6 | env_check | 185170 | 677 | 538 ms | ok |
| repair-install | full | 7 | memory_set | 185204 | 182 | 4 ms | ok |
| repair-install | full | 8 | memory_get | 185191 | 182 | 13 ms | ok |
| rescue-memory | gateway | 1 | search:tool_search | 2004 | 575 | 20 ms | ok |
| rescue-memory | gateway | 2 | describe:tool_describe | 1998 | 875 | 6 ms | ok |
| rescue-memory | gateway | 3 | dispatch:tool_dispatch | 2026 | 299 | 15 ms | ok |
| rescue-memory | gateway | 4 | search:tool_search | 2004 | 577 | 23 ms | ok |
| rescue-memory | gateway | 5 | describe:tool_describe | 1998 | 394 | 5 ms | ok |
| rescue-memory | gateway | 6 | dispatch:tool_dispatch | 2026 | 212 | 15 ms | ok |
| rescue-memory | gateway | 7 | search:tool_search | 2003 | 624 | 39 ms | ok |
| rescue-memory | gateway | 8 | describe:tool_describe | 1998 | 920 | 3 ms | ok |
| rescue-memory | gateway | 9 | dispatch:tool_dispatch | 2010 | 303 | 8 ms | ok |
| rescue-memory | gateway | 10 | search:tool_search | 2003 | 660 | 20 ms | ok |
| rescue-memory | gateway | 11 | describe:tool_describe | 1998 | 944 | 4 ms | ok |
| rescue-memory | gateway | 12 | dispatch:tool_dispatch | 2057 | 223 | 5 ms | ok |
| rescue-memory | gateway | 13 | dispatch:tool_dispatch | 2027 | 223 | 4 ms | ok |
| rescue-memory | gateway | 14 | dispatch:tool_dispatch | 2012 | 428 | 10 ms | ok |
| rescue-memory | gateway | 15 | dispatch:tool_dispatch | 2027 | 302 | 7 ms | ok |
| rescue-memory | gateway | 16 | search:tool_search | 2005 | 610 | 18 ms | ok |
| rescue-memory | gateway | 17 | describe:tool_describe | 1998 | 667 | 3 ms | ok |
| rescue-memory | gateway | 18 | dispatch:tool_dispatch | 2033 | 41 | 5 ms | ok |
| rescue-memory | coding | 1 | memory_list | 20694 | 299 | 17 ms | ok |
| rescue-memory | coding | 2 | memory_get | 20693 | 214 | 9 ms | ok |
| rescue-memory | coding | 3 | memory_search | 20678 | 550 | 6 ms | ok |
| rescue-memory | coding | 4 | memory_set | 20725 | 225 | 3 ms | ok |
| rescue-memory | coding | 5 | memory_get | 20694 | 225 | 2 ms | ok |
| rescue-memory | coding | 6 | memory_search | 20680 | 675 | 11 ms | ok |
| rescue-memory | coding | 7 | memory_list | 20695 | 302 | 9 ms | ok |
| rescue-memory | coding | 8 | fs_write | 20700 | 41 | 6 ms | ok |
| rescue-memory | full | 1 | memory_list | 185195 | 296 | 9 ms | ok |
| rescue-memory | full | 2 | memory_get | 185194 | 213 | 3 ms | ok |
| rescue-memory | full | 3 | memory_search | 185180 | 794 | 11 ms | ok |
| rescue-memory | full | 4 | memory_set | 185226 | 221 | 4 ms | ok |
| rescue-memory | full | 5 | memory_get | 185195 | 221 | 1 ms | ok |
| rescue-memory | full | 6 | memory_search | 185182 | 916 | 6 ms | ok |
| rescue-memory | full | 7 | memory_list | 185196 | 299 | 5 ms | ok |
| rescue-memory | full | 8 | fs_write | 185201 | 40 | 5 ms | ok |
| two-source-report | gateway | 1 | search:tool_search | 2004 | 575 | 22 ms | ok |
| two-source-report | gateway | 2 | describe:tool_describe | 1998 | 875 | 2 ms | ok |
| two-source-report | gateway | 3 | dispatch:tool_dispatch | 2027 | 411 | 6 ms | ok |
| two-source-report | gateway | 4 | search:tool_search | 2004 | 577 | 16 ms | ok |
| two-source-report | gateway | 5 | describe:tool_describe | 1998 | 394 | 2 ms | ok |
| two-source-report | gateway | 6 | dispatch:tool_dispatch | 2026 | 178 | 4 ms | ok |
| two-source-report | gateway | 7 | dispatch:tool_dispatch | 2026 | 181 | 3 ms | ok |
| two-source-report | gateway | 8 | search:tool_search | 2005 | 610 | 15 ms | ok |
| two-source-report | gateway | 9 | describe:tool_describe | 1998 | 667 | 2 ms | ok |
| two-source-report | gateway | 10 | dispatch:tool_dispatch | 2066 | 39 | 9 ms | ok |
| two-source-report | gateway | 11 | search:tool_search | 2004 | 601 | 15 ms | ok |
| two-source-report | gateway | 12 | describe:tool_describe | 1998 | 790 | 3 ms | ok |
| two-source-report | gateway | 13 | dispatch:tool_dispatch | 2017 | 334 | 4 ms | ok |
| two-source-report | gateway | 14 | search:tool_search | 2003 | 660 | 16 ms | ok |
| two-source-report | gateway | 15 | describe:tool_describe | 1998 | 944 | 3 ms | ok |
| two-source-report | gateway | 16 | dispatch:tool_dispatch | 2047 | 198 | 19 ms | ok |
| two-source-report | gateway | 17 | dispatch:tool_dispatch | 2025 | 198 | 3 ms | ok |
| two-source-report | gateway | 18 | search:tool_search | 2005 | 632 | 17 ms | ok |
| two-source-report | gateway | 19 | describe:tool_describe | 1998 | 835 | 2 ms | ok |
| two-source-report | gateway | 20 | dispatch:tool_dispatch | 2016 | 320 | 6 ms | ok |
| two-source-report | coding | 1 | memory_list | 20695 | 411 | 6 ms | ok |
| two-source-report | coding | 2 | memory_get | 20693 | 178 | 5 ms | ok |
| two-source-report | coding | 3 | memory_get | 20693 | 181 | 8 ms | ok |
| two-source-report | coding | 4 | fs_write | 20733 | 39 | 7 ms | ok |
| two-source-report | coding | 5 | fs_read | 20684 | 339 | 2 ms | ok |
| two-source-report | coding | 6 | memory_set | 20715 | 200 | 5 ms | ok |
| two-source-report | coding | 7 | memory_get | 20692 | 200 | 2 ms | ok |
| two-source-report | coding | 8 | fs_list | 20684 | 320 | 3 ms | ok |
| two-source-report | full | 1 | memory_list | 185196 | 405 | 8 ms | ok |
| two-source-report | full | 2 | memory_get | 185194 | 177 | 3 ms | ok |
| two-source-report | full | 3 | memory_get | 185194 | 181 | 4 ms | ok |
| two-source-report | full | 4 | fs_write | 185234 | 38 | 5 ms | ok |
| two-source-report | full | 5 | fs_read | 185185 | 341 | 9 ms | ok |
| two-source-report | full | 6 | memory_set | 185216 | 196 | 7 ms | ok |
| two-source-report | full | 7 | memory_get | 185193 | 196 | 2 ms | ok |
| two-source-report | full | 8 | fs_list | 185185 | 320 | 1 ms | ok |
| consent-action | gateway | 1 | search:tool_search | 2003 | 661 | 18 ms | ok |
| consent-action | gateway | 2 | describe:tool_describe | 1998 | 944 | 4 ms | ok |
| consent-action | gateway | 3 | dispatch:tool_dispatch | 2035 | 185 | 12 ms | ok |
| consent-action | gateway | 4 | search:tool_search | 2004 | 577 | 22 ms | ok |
| consent-action | gateway | 5 | describe:tool_describe | 1998 | 394 | 2 ms | ok |
| consent-action | gateway | 6 | dispatch:tool_dispatch | 2025 | 185 | 4 ms | ok |
| consent-action | gateway | 7 | search:tool_search | 2004 | 576 | 22 ms | ok |
| consent-action | gateway | 8 | describe:tool_describe | 1998 | 875 | 2 ms | ok |
| consent-action | gateway | 9 | dispatch:tool_dispatch | 2026 | 296 | 7 ms | ok |
| consent-action | gateway | 10 | search:tool_search | 2004 | 643 | 19 ms | ok |
| consent-action | gateway | 11 | describe:tool_describe | 1998 | 390 | 2 ms | ok |
| consent-action | gateway | 12 | dispatch:tool_dispatch | 2025 | 178 | 10 ms | error |
| consent-action | gateway | 13 | dispatch:tool_dispatch | 2025 | 115 | 14 ms | error |
| consent-action | gateway | 14 | dispatch:tool_dispatch | 2025 | 39 | 6 ms | ok |
| consent-action | gateway | 15 | dispatch:tool_dispatch | 2025 | 98 | 4 ms | error |
| consent-action | gateway | 16 | dispatch:tool_dispatch | 2040 | 191 | 9 ms | ok |
| consent-action | gateway | 17 | dispatch:tool_dispatch | 2026 | 191 | 9 ms | ok |
| consent-action | coding | 1 | memory_set | 20702 | 185 | 14 ms | ok |
| consent-action | coding | 2 | memory_get | 20692 | 185 | 8 ms | ok |
| consent-action | coding | 3 | memory_list | 20694 | 296 | 22 ms | ok |
| consent-action | coding | 4 | memory_delete | 20692 | 178 | 2 ms | error |
| consent-action | coding | 5 | memory_delete | 20692 | 116 | 4 ms | error |
| consent-action | coding | 6 | memory_delete | 20692 | 39 | 7 ms | ok |
| consent-action | coding | 7 | memory_get | 20692 | 98 | 4 ms | error |
| consent-action | coding | 8 | memory_set | 20708 | 191 | 6 ms | ok |
| consent-action | coding | 9 | memory_get | 20693 | 191 | 7 ms | ok |
| consent-action | full | 1 | memory_set | 185203 | 183 | 9 ms | ok |
| consent-action | full | 2 | memory_get | 185193 | 183 | 14 ms | ok |
| consent-action | full | 3 | memory_list | 185195 | 293 | 33 ms | ok |
| consent-action | full | 4 | memory_delete | 185193 | 178 | 4 ms | error |
| consent-action | full | 5 | memory_delete | 185193 | 117 | 11 ms | error |
| consent-action | full | 6 | memory_delete | 185193 | 38 | 19 ms | ok |
| consent-action | full | 7 | memory_get | 185193 | 97 | 7 ms | error |
| consent-action | full | 8 | memory_set | 185209 | 191 | 9 ms | ok |
| consent-action | full | 9 | memory_get | 185194 | 191 | 5 ms | ok |

