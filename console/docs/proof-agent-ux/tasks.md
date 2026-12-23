# Task cost evaluation (R15)

Five realistic tasks, 6-12 steps each, run against the real server in three profiles. Every token number comes from the server trace: `tools/list` results are measured into custom trace events, and `tools/call` events measure arguments and response content with `tokensMeasured: true`. The tokenizer is `gpt-tokenizer` r50k_base (lazy-loaded lighter BPE route; version in `tasks.json`).

Compared with R14: R14 counted `o200k_base` in this script on raw JSON-RPC/HTTP bodies. R15 uses the lighter `r50k_base` in the server, takes the schema from the server `tools/list` trace, input from measured arguments (without the JSON-RPC envelope), and output from measured response content (without the HTTP/JSON-RPC envelope). Those three differences explain the change in every row.

R15 vs R14 average total tokens per task: gateway 58,355 → 59,837 (+2.5%); coding 159,118 → 176,974 (+11.2%); full 1,353,728 → 1,620,885 (+19.7%).

| Task | Profile | Input tokens | Output tokens | Total tokens | Calls | Redundant | Time | Result |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | --- |
| Znajdź plik i popraw błąd | gateway | 56606 | 8871 | 65477 | 22 | 0 | 2764 ms | ok |
| Znajdź plik i popraw błąd | coding | 168713 | 2092 | 170805 | 8 | 0 | 1024 ms | ok |
| Znajdź plik i popraw błąd | full | 1577289 | 2074 | 1579363 | 8 | 0 | 939 ms | ok |
| Sprawdź stan instalacji i napraw | gateway | 56546 | 16995 | 73541 | 22 | 0 | 1935 ms | ok |
| Sprawdź stan instalacji i napraw | coding | 168658 | 11498 | 180156 | 8 | 0 | 1147 ms | ok |
| Sprawdź stan instalacji i napraw | full | 1577237 | 11527 | 1588764 | 8 | 0 | 941 ms | ok |
| Uratuj pamięć i sprawdź jakość | gateway | 46374 | 6630 | 53004 | 18 | 0 | 877 ms | ok |
| Uratuj pamięć i sprawdź jakość | coding | 168754 | 2944 | 171698 | 8 | 0 | 574 ms | ok |
| Uratuj pamięć i sprawdź jakość | full | 1577332 | 3564 | 1580896 | 8 | 0 | 334 ms | ok |
| Przygotuj raport z dwóch źródeł | gateway | 51538 | 7084 | 58622 | 20 | 0 | 1647 ms | ok |
| Przygotuj raport z dwóch źródeł | coding | 168784 | 1855 | 170639 | 8 | 0 | 266 ms | ok |
| Przygotuj raport z dwóch źródeł | full | 1577360 | 1839 | 1579199 | 8 | 0 | 345 ms | ok |
| Przejdź przez zgodę na akcję nieodwracalną | gateway | 43838 | 4704 | 48542 | 17 | 0 | 1707 ms | ok |
| Przejdź przez zgodę na akcję nieodwracalną | coding | 189848 | 1724 | 191572 | 9 | 0 | 452 ms | ok |
| Przejdź przez zgodę na akcję nieodwracalną | full | 1774496 | 1708 | 1776204 | 9 | 0 | 497 ms | ok |

## Per-step measured tokens

| Task | Profile | Step | Tool | Input | Output | Time | OK |
| --- | --- | ---: | --- | ---: | ---: | ---: | --- |
| fix-bug | gateway | 1 | search:tool_search | 2569 | 182 | 437 ms | ok |
| fix-bug | gateway | 2 | describe:tool_describe | 2562 | 738 | 12 ms | ok |
| fix-bug | gateway | 3 | dispatch:tool_dispatch | 2582 | 360 | 52 ms | ok |
| fix-bug | gateway | 4 | search:tool_search | 2570 | 179 | 69 ms | ok |
| fix-bug | gateway | 5 | describe:tool_describe | 2563 | 912 | 26 ms | ok |
| fix-bug | gateway | 6 | dispatch:tool_dispatch | 2583 | 170 | 30 ms | ok |
| fix-bug | gateway | 7 | search:tool_search | 2568 | 181 | 204 ms | ok |
| fix-bug | gateway | 8 | describe:tool_describe | 2562 | 867 | 201 ms | ok |
| fix-bug | gateway | 9 | dispatch:tool_dispatch | 2581 | 263 | 59 ms | ok |
| fix-bug | gateway | 10 | search:tool_search | 2570 | 225 | 83 ms | ok |
| fix-bug | gateway | 11 | describe:tool_describe | 2563 | 374 | 21 ms | ok |
| fix-bug | gateway | 12 | dispatch:tool_dispatch | 2577 | 246 | 25 ms | ok |
| fix-bug | gateway | 13 | search:tool_search | 2569 | 183 | 101 ms | ok |
| fix-bug | gateway | 14 | describe:tool_describe | 2562 | 800 | 20 ms | ok |
| fix-bug | gateway | 15 | dispatch:tool_dispatch | 2597 | 40 | 83 ms | ok |
| fix-bug | gateway | 16 | dispatch:tool_dispatch | 2581 | 276 | 205 ms | ok |
| fix-bug | gateway | 17 | search:tool_search | 2569 | 185 | 396 ms | ok |
| fix-bug | gateway | 18 | describe:tool_describe | 2562 | 944 | 4 ms | ok |
| fix-bug | gateway | 19 | dispatch:tool_dispatch | 2581 | 421 | 553 ms | ok |
| fix-bug | gateway | 20 | search:tool_search | 2567 | 175 | 63 ms | ok |
| fix-bug | gateway | 21 | describe:tool_describe | 2562 | 854 | 9 ms | ok |
| fix-bug | gateway | 22 | dispatch:tool_dispatch | 2606 | 296 | 111 ms | ok |
| fix-bug | coding | 1 | fs_list | 21086 | 364 | 19 ms | ok |
| fix-bug | coding | 2 | fs_grep | 21085 | 171 | 38 ms | ok |
| fix-bug | coding | 3 | fs_read | 21084 | 263 | 32 ms | ok |
| fix-bug | coding | 4 | test_detect | 21079 | 247 | 79 ms | ok |
| fix-bug | coding | 5 | fs_edit | 21100 | 40 | 128 ms | ok |
| fix-bug | coding | 6 | fs_read | 21084 | 282 | 30 ms | ok |
| fix-bug | coding | 7 | test_run | 21085 | 427 | 661 ms | ok |
| fix-bug | coding | 8 | memory_set | 21110 | 298 | 37 ms | ok |
| fix-bug | full | 1 | fs_list | 197158 | 365 | 272 ms | ok |
| fix-bug | full | 2 | fs_grep | 197157 | 174 | 30 ms | ok |
| fix-bug | full | 3 | fs_read | 197156 | 260 | 29 ms | ok |
| fix-bug | full | 4 | test_detect | 197151 | 244 | 32 ms | ok |
| fix-bug | full | 5 | fs_edit | 197172 | 39 | 28 ms | ok |
| fix-bug | full | 6 | fs_read | 197156 | 276 | 21 ms | ok |
| fix-bug | full | 7 | test_run | 197157 | 422 | 421 ms | ok |
| fix-bug | full | 8 | memory_set | 197182 | 294 | 106 ms | ok |
| repair-install | gateway | 1 | search:tool_search | 2568 | 180 | 43 ms | ok |
| repair-install | gateway | 2 | describe:tool_describe | 2563 | 200 | 10 ms | ok |
| repair-install | gateway | 3 | dispatch:tool_dispatch | 2566 | 9126 | 388 ms | ok |
| repair-install | gateway | 4 | search:tool_search | 2569 | 365 | 77 ms | ok |
| repair-install | gateway | 5 | describe:tool_describe | 2562 | 478 | 30 ms | ok |
| repair-install | gateway | 6 | dispatch:tool_dispatch | 2565 | 700 | 357 ms | ok |
| repair-install | gateway | 7 | search:tool_search | 2569 | 182 | 42 ms | ok |
| repair-install | gateway | 8 | describe:tool_describe | 2562 | 738 | 8 ms | ok |
| repair-install | gateway | 9 | dispatch:tool_dispatch | 2578 | 126 | 50 ms | ok |
| repair-install | gateway | 10 | search:tool_search | 2569 | 230 | 161 ms | ok |
| repair-install | gateway | 11 | describe:tool_describe | 2562 | 564 | 44 ms | ok |
| repair-install | gateway | 12 | dispatch:tool_dispatch | 2593 | 40 | 101 ms | ok |
| repair-install | gateway | 13 | search:tool_search | 2568 | 181 | 44 ms | ok |
| repair-install | gateway | 14 | describe:tool_describe | 2562 | 867 | 6 ms | ok |
| repair-install | gateway | 15 | dispatch:tool_dispatch | 2582 | 267 | 23 ms | ok |
| repair-install | gateway | 16 | dispatch:tool_dispatch | 2565 | 700 | 180 ms | ok |
| repair-install | gateway | 17 | search:tool_search | 2567 | 175 | 48 ms | ok |
| repair-install | gateway | 18 | describe:tool_describe | 2562 | 854 | 12 ms | ok |
| repair-install | gateway | 19 | dispatch:tool_dispatch | 2598 | 288 | 75 ms | ok |
| repair-install | gateway | 20 | search:tool_search | 2568 | 179 | 153 ms | ok |
| repair-install | gateway | 21 | describe:tool_describe | 2562 | 345 | 68 ms | ok |
| repair-install | gateway | 22 | dispatch:tool_dispatch | 2586 | 210 | 15 ms | ok |
| repair-install | coding | 1 | env_overview | 21068 | 9165 | 174 ms | ok |
| repair-install | coding | 2 | env_check | 21068 | 700 | 482 ms | ok |
| repair-install | coding | 3 | fs_list | 21082 | 128 | 217 ms | ok |
| repair-install | coding | 4 | fs_write | 21096 | 40 | 30 ms | ok |
| repair-install | coding | 5 | fs_read | 21085 | 267 | 16 ms | ok |
| repair-install | coding | 6 | env_check | 21068 | 700 | 192 ms | ok |
| repair-install | coding | 7 | memory_set | 21102 | 288 | 23 ms | ok |
| repair-install | coding | 8 | memory_get | 21089 | 210 | 13 ms | ok |
| repair-install | full | 1 | env_overview | 197141 | 9203 | 215 ms | ok |
| repair-install | full | 2 | env_check | 197141 | 700 | 256 ms | ok |
| repair-install | full | 3 | fs_list | 197154 | 125 | 23 ms | ok |
| repair-install | full | 4 | fs_write | 197168 | 39 | 19 ms | ok |
| repair-install | full | 5 | fs_read | 197157 | 268 | 42 ms | ok |
| repair-install | full | 6 | env_check | 197141 | 700 | 337 ms | ok |
| repair-install | full | 7 | memory_set | 197174 | 284 | 41 ms | ok |
| repair-install | full | 8 | memory_get | 197161 | 208 | 8 ms | ok |
| rescue-memory | gateway | 1 | search:tool_search | 2568 | 178 | 62 ms | ok |
| rescue-memory | gateway | 2 | describe:tool_describe | 2562 | 729 | 19 ms | ok |
| rescue-memory | gateway | 3 | dispatch:tool_dispatch | 2589 | 296 | 53 ms | ok |
| rescue-memory | gateway | 4 | search:tool_search | 2568 | 179 | 41 ms | ok |
| rescue-memory | gateway | 5 | describe:tool_describe | 2562 | 345 | 10 ms | ok |
| rescue-memory | gateway | 6 | dispatch:tool_dispatch | 2589 | 239 | 35 ms | ok |
| rescue-memory | gateway | 7 | search:tool_search | 2567 | 172 | 54 ms | ok |
| rescue-memory | gateway | 8 | describe:tool_describe | 2562 | 903 | 9 ms | ok |
| rescue-memory | gateway | 9 | dispatch:tool_dispatch | 2574 | 340 | 44 ms | ok |
| rescue-memory | gateway | 10 | search:tool_search | 2567 | 175 | 67 ms | ok |
| rescue-memory | gateway | 11 | describe:tool_describe | 2562 | 854 | 11 ms | ok |
| rescue-memory | gateway | 12 | dispatch:tool_dispatch | 2620 | 335 | 65 ms | ok |
| rescue-memory | gateway | 13 | dispatch:tool_dispatch | 2590 | 249 | 109 ms | ok |
| rescue-memory | gateway | 14 | dispatch:tool_dispatch | 2576 | 502 | 73 ms | ok |
| rescue-memory | gateway | 15 | dispatch:tool_dispatch | 2590 | 299 | 65 ms | ok |
| rescue-memory | gateway | 16 | search:tool_search | 2569 | 230 | 54 ms | ok |
| rescue-memory | gateway | 17 | describe:tool_describe | 2562 | 564 | 6 ms | ok |
| rescue-memory | gateway | 18 | dispatch:tool_dispatch | 2597 | 41 | 100 ms | ok |
| rescue-memory | coding | 1 | memory_list | 21093 | 296 | 33 ms | ok |
| rescue-memory | coding | 2 | memory_get | 21092 | 240 | 55 ms | ok |
| rescue-memory | coding | 3 | memory_search | 21078 | 661 | 73 ms | ok |
| rescue-memory | coding | 4 | memory_set | 21124 | 335 | 55 ms | ok |
| rescue-memory | coding | 5 | memory_get | 21093 | 249 | 13 ms | ok |
| rescue-memory | coding | 6 | memory_search | 21080 | 823 | 25 ms | ok |
| rescue-memory | coding | 7 | memory_list | 21094 | 299 | 232 ms | ok |
| rescue-memory | coding | 8 | fs_write | 21100 | 41 | 88 ms | ok |
| rescue-memory | full | 1 | memory_list | 197165 | 293 | 34 ms | ok |
| rescue-memory | full | 2 | memory_get | 197164 | 240 | 6 ms | ok |
| rescue-memory | full | 3 | memory_search | 197151 | 979 | 83 ms | ok |
| rescue-memory | full | 4 | memory_set | 197196 | 331 | 47 ms | ok |
| rescue-memory | full | 5 | memory_get | 197165 | 247 | 14 ms | ok |
| rescue-memory | full | 6 | memory_search | 197153 | 1138 | 91 ms | ok |
| rescue-memory | full | 7 | memory_list | 197166 | 296 | 24 ms | ok |
| rescue-memory | full | 8 | fs_write | 197172 | 40 | 35 ms | ok |
| two-source-report | gateway | 1 | search:tool_search | 2568 | 178 | 51 ms | ok |
| two-source-report | gateway | 2 | describe:tool_describe | 2562 | 729 | 113 ms | ok |
| two-source-report | gateway | 3 | dispatch:tool_dispatch | 2590 | 405 | 120 ms | ok |
| two-source-report | gateway | 4 | search:tool_search | 2568 | 179 | 63 ms | ok |
| two-source-report | gateway | 5 | describe:tool_describe | 2562 | 345 | 14 ms | ok |
| two-source-report | gateway | 6 | dispatch:tool_dispatch | 2589 | 204 | 22 ms | ok |
| two-source-report | gateway | 7 | dispatch:tool_dispatch | 2589 | 207 | 298 ms | ok |
| two-source-report | gateway | 8 | search:tool_search | 2569 | 230 | 48 ms | ok |
| two-source-report | gateway | 9 | describe:tool_describe | 2562 | 564 | 89 ms | ok |
| two-source-report | gateway | 10 | dispatch:tool_dispatch | 2630 | 39 | 95 ms | ok |
| two-source-report | gateway | 11 | search:tool_search | 2568 | 181 | 95 ms | ok |
| two-source-report | gateway | 12 | describe:tool_describe | 2562 | 867 | 20 ms | ok |
| two-source-report | gateway | 13 | dispatch:tool_dispatch | 2581 | 302 | 60 ms | ok |
| two-source-report | gateway | 14 | search:tool_search | 2567 | 175 | 93 ms | ok |
| two-source-report | gateway | 15 | describe:tool_describe | 2562 | 854 | 45 ms | ok |
| two-source-report | gateway | 16 | dispatch:tool_dispatch | 2610 | 306 | 238 ms | ok |
| two-source-report | gateway | 17 | dispatch:tool_dispatch | 2588 | 224 | 21 ms | ok |
| two-source-report | gateway | 18 | search:tool_search | 2569 | 182 | 120 ms | ok |
| two-source-report | gateway | 19 | describe:tool_describe | 2562 | 738 | 9 ms | ok |
| two-source-report | gateway | 20 | dispatch:tool_dispatch | 2580 | 175 | 33 ms | ok |
| two-source-report | coding | 1 | memory_list | 21094 | 405 | 25 ms | ok |
| two-source-report | coding | 2 | memory_get | 21092 | 204 | 8 ms | ok |
| two-source-report | coding | 3 | memory_get | 21092 | 205 | 13 ms | ok |
| two-source-report | coding | 4 | fs_write | 21133 | 39 | 16 ms | ok |
| two-source-report | coding | 5 | fs_read | 21084 | 297 | 19 ms | ok |
| two-source-report | coding | 6 | memory_set | 21114 | 306 | 129 ms | ok |
| two-source-report | coding | 7 | memory_get | 21091 | 224 | 39 ms | ok |
| two-source-report | coding | 8 | fs_list | 21084 | 175 | 17 ms | ok |
| two-source-report | full | 1 | memory_list | 197166 | 399 | 49 ms | ok |
| two-source-report | full | 2 | memory_get | 197164 | 203 | 9 ms | ok |
| two-source-report | full | 3 | memory_get | 197164 | 205 | 20 ms | ok |
| two-source-report | full | 4 | fs_write | 197205 | 38 | 41 ms | ok |
| two-source-report | full | 5 | fs_read | 197156 | 296 | 41 ms | ok |
| two-source-report | full | 6 | memory_set | 197186 | 302 | 112 ms | ok |
| two-source-report | full | 7 | memory_get | 197163 | 222 | 9 ms | ok |
| two-source-report | full | 8 | fs_list | 197156 | 174 | 64 ms | ok |
| consent-action | gateway | 1 | search:tool_search | 2567 | 175 | 167 ms | ok |
| consent-action | gateway | 2 | describe:tool_describe | 2562 | 854 | 39 ms | ok |
| consent-action | gateway | 3 | dispatch:tool_dispatch | 2598 | 293 | 516 ms | ok |
| consent-action | gateway | 4 | search:tool_search | 2568 | 179 | 160 ms | ok |
| consent-action | gateway | 5 | describe:tool_describe | 2562 | 345 | 9 ms | ok |
| consent-action | gateway | 6 | dispatch:tool_dispatch | 2588 | 211 | 96 ms | ok |
| consent-action | gateway | 7 | search:tool_search | 2568 | 178 | 37 ms | ok |
| consent-action | gateway | 8 | describe:tool_describe | 2562 | 729 | 7 ms | ok |
| consent-action | gateway | 9 | dispatch:tool_dispatch | 2589 | 293 | 74 ms | ok |
| consent-action | gateway | 10 | search:tool_search | 2568 | 176 | 36 ms | ok |
| consent-action | gateway | 11 | describe:tool_describe | 2562 | 343 | 7 ms | ok |
| consent-action | gateway | 12 | dispatch:tool_dispatch | 2588 | 169 | 41 ms | error |
| consent-action | gateway | 13 | dispatch:tool_dispatch | 2588 | 102 | 105 ms | error |
| consent-action | gateway | 14 | dispatch:tool_dispatch | 2588 | 38 | 27 ms | ok |
| consent-action | gateway | 15 | dispatch:tool_dispatch | 2588 | 97 | 43 ms | error |
| consent-action | gateway | 16 | dispatch:tool_dispatch | 2603 | 303 | 239 ms | ok |
| consent-action | gateway | 17 | dispatch:tool_dispatch | 2589 | 219 | 104 ms | ok |
| consent-action | coding | 1 | memory_set | 21101 | 293 | 103 ms | ok |
| consent-action | coding | 2 | memory_get | 21091 | 211 | 9 ms | ok |
| consent-action | coding | 3 | memory_list | 21093 | 293 | 45 ms | ok |
| consent-action | coding | 4 | memory_delete | 21091 | 169 | 9 ms | error |
| consent-action | coding | 5 | memory_delete | 21091 | 101 | 41 ms | error |
| consent-action | coding | 6 | memory_delete | 21091 | 38 | 126 ms | ok |
| consent-action | coding | 7 | memory_get | 21091 | 97 | 9 ms | error |
| consent-action | coding | 8 | memory_set | 21107 | 303 | 95 ms | ok |
| consent-action | coding | 9 | memory_get | 21092 | 219 | 15 ms | ok |
| consent-action | full | 1 | memory_set | 197173 | 289 | 47 ms | ok |
| consent-action | full | 2 | memory_get | 197163 | 209 | 15 ms | ok |
| consent-action | full | 3 | memory_list | 197165 | 290 | 57 ms | ok |
| consent-action | full | 4 | memory_delete | 197163 | 169 | 10 ms | error |
| consent-action | full | 5 | memory_delete | 197163 | 102 | 79 ms | error |
| consent-action | full | 6 | memory_delete | 197163 | 37 | 41 ms | ok |
| consent-action | full | 7 | memory_get | 197163 | 96 | 11 ms | error |
| consent-action | full | 8 | memory_set | 197179 | 299 | 219 ms | ok |
| consent-action | full | 9 | memory_get | 197164 | 217 | 18 ms | ok |

