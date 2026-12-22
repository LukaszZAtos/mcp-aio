# Task cost evaluation (R15)

Five realistic tasks, 6-12 steps each, run against the real server in three profiles. Every token number comes from the server trace: `tools/list` results are measured into custom trace events, and `tools/call` events measure arguments and response content with `tokensMeasured: true`. The tokenizer is `gpt-tokenizer` r50k_base (lazy-loaded lighter BPE route; version in `tasks.json`).

Compared with R14: R14 counted `o200k_base` in this script on raw JSON-RPC/HTTP bodies. R15 uses the lighter `r50k_base` in the server, takes the schema from the server `tools/list` trace, input from measured arguments (without the JSON-RPC envelope), and output from measured response content (without the HTTP/JSON-RPC envelope). Those three differences explain the change in every row.

R15 vs R14 average total tokens per task: gateway 58,355 → 59,764 (+2.4%); coding 159,118 → 174,659 (+9.8%); full 1,353,728 → 1,574,704 (+16.3%).

| Task | Profile | Input tokens | Output tokens | Total tokens | Calls | Redundant | Time | Result |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | --- |
| Znajdź plik i popraw błąd | gateway | 56606 | 8876 | 65482 | 22 | 0 | 461 ms | ok |
| Znajdź plik i popraw błąd | coding | 166465 | 2084 | 168549 | 8 | 0 | 133 ms | ok |
| Znajdź plik i popraw błąd | full | 1532241 | 2087 | 1534328 | 8 | 0 | 121 ms | ok |
| Sprawdź stan instalacji i napraw | gateway | 56546 | 16604 | 73150 | 22 | 0 | 381 ms | ok |
| Sprawdź stan instalacji i napraw | coding | 166410 | 11427 | 177837 | 8 | 0 | 259 ms | ok |
| Sprawdź stan instalacji i napraw | full | 1532189 | 11456 | 1543645 | 8 | 0 | 202 ms | ok |
| Uratuj pamięć i sprawdź jakość | gateway | 46374 | 6634 | 53008 | 18 | 0 | 159 ms | ok |
| Uratuj pamięć i sprawdź jakość | coding | 166506 | 2949 | 169455 | 8 | 0 | 19 ms | ok |
| Uratuj pamięć i sprawdź jakość | full | 1532284 | 3562 | 1535846 | 8 | 0 | 22 ms | ok |
| Przygotuj raport z dwóch źródeł | gateway | 51538 | 7086 | 58624 | 20 | 0 | 159 ms | ok |
| Przygotuj raport z dwóch źródeł | coding | 166536 | 1858 | 168394 | 8 | 0 | 21 ms | ok |
| Przygotuj raport z dwóch źródeł | full | 1532312 | 1846 | 1534158 | 8 | 0 | 17 ms | ok |
| Przejdź przez zgodę na akcję nieodwracalną | gateway | 43838 | 4718 | 48556 | 17 | 0 | 110 ms | ok |
| Przejdź przez zgodę na akcję nieodwracalną | coding | 187319 | 1742 | 189061 | 9 | 0 | 29 ms | ok |
| Przejdź przez zgodę na akcję nieodwracalną | full | 1723817 | 1725 | 1725542 | 9 | 0 | 35 ms | ok |

## Per-step measured tokens

| Task | Profile | Step | Tool | Input | Output | Time | OK |
| --- | --- | ---: | --- | ---: | ---: | ---: | --- |
| fix-bug | gateway | 1 | search:tool_search | 2569 | 182 | 139 ms | ok |
| fix-bug | gateway | 2 | describe:tool_describe | 2562 | 738 | 3 ms | ok |
| fix-bug | gateway | 3 | dispatch:tool_dispatch | 2582 | 360 | 6 ms | ok |
| fix-bug | gateway | 4 | search:tool_search | 2570 | 179 | 26 ms | ok |
| fix-bug | gateway | 5 | describe:tool_describe | 2563 | 912 | 2 ms | ok |
| fix-bug | gateway | 6 | dispatch:tool_dispatch | 2583 | 170 | 5 ms | ok |
| fix-bug | gateway | 7 | search:tool_search | 2568 | 181 | 16 ms | ok |
| fix-bug | gateway | 8 | describe:tool_describe | 2562 | 867 | 2 ms | ok |
| fix-bug | gateway | 9 | dispatch:tool_dispatch | 2581 | 263 | 5 ms | ok |
| fix-bug | gateway | 10 | search:tool_search | 2570 | 225 | 24 ms | ok |
| fix-bug | gateway | 11 | describe:tool_describe | 2563 | 374 | 1 ms | ok |
| fix-bug | gateway | 12 | dispatch:tool_dispatch | 2577 | 246 | 5 ms | ok |
| fix-bug | gateway | 13 | search:tool_search | 2569 | 183 | 25 ms | ok |
| fix-bug | gateway | 14 | describe:tool_describe | 2562 | 800 | 2 ms | ok |
| fix-bug | gateway | 15 | dispatch:tool_dispatch | 2597 | 40 | 4 ms | ok |
| fix-bug | gateway | 16 | dispatch:tool_dispatch | 2581 | 276 | 4 ms | ok |
| fix-bug | gateway | 17 | search:tool_search | 2569 | 185 | 16 ms | ok |
| fix-bug | gateway | 18 | describe:tool_describe | 2562 | 944 | 2 ms | ok |
| fix-bug | gateway | 19 | dispatch:tool_dispatch | 2581 | 426 | 139 ms | ok |
| fix-bug | gateway | 20 | search:tool_search | 2567 | 175 | 24 ms | ok |
| fix-bug | gateway | 21 | describe:tool_describe | 2562 | 854 | 3 ms | ok |
| fix-bug | gateway | 22 | dispatch:tool_dispatch | 2606 | 296 | 8 ms | ok |
| fix-bug | coding | 1 | fs_list | 20805 | 364 | 4 ms | ok |
| fix-bug | coding | 2 | fs_grep | 20804 | 171 | 4 ms | ok |
| fix-bug | coding | 3 | fs_read | 20803 | 263 | 4 ms | ok |
| fix-bug | coding | 4 | test_detect | 20798 | 245 | 4 ms | ok |
| fix-bug | coding | 5 | fs_edit | 20819 | 40 | 4 ms | ok |
| fix-bug | coding | 6 | fs_read | 20803 | 282 | 3 ms | ok |
| fix-bug | coding | 7 | test_run | 20804 | 423 | 108 ms | ok |
| fix-bug | coding | 8 | memory_set | 20829 | 296 | 2 ms | ok |
| fix-bug | full | 1 | fs_list | 191527 | 365 | 2 ms | ok |
| fix-bug | full | 2 | fs_grep | 191526 | 174 | 3 ms | ok |
| fix-bug | full | 3 | fs_read | 191525 | 260 | 2 ms | ok |
| fix-bug | full | 4 | test_detect | 191520 | 250 | 2 ms | ok |
| fix-bug | full | 5 | fs_edit | 191541 | 39 | 2 ms | ok |
| fix-bug | full | 6 | fs_read | 191525 | 276 | 2 ms | ok |
| fix-bug | full | 7 | test_run | 191526 | 431 | 105 ms | ok |
| fix-bug | full | 8 | memory_set | 191551 | 292 | 3 ms | ok |
| repair-install | gateway | 1 | search:tool_search | 2568 | 180 | 19 ms | ok |
| repair-install | gateway | 2 | describe:tool_describe | 2563 | 200 | 2 ms | ok |
| repair-install | gateway | 3 | dispatch:tool_dispatch | 2566 | 9077 | 15 ms | ok |
| repair-install | gateway | 4 | search:tool_search | 2569 | 322 | 39 ms | ok |
| repair-install | gateway | 5 | describe:tool_describe | 2562 | 201 | 1 ms | ok |
| repair-install | gateway | 6 | dispatch:tool_dispatch | 2565 | 689 | 94 ms | ok |
| repair-install | gateway | 7 | search:tool_search | 2569 | 182 | 16 ms | ok |
| repair-install | gateway | 8 | describe:tool_describe | 2562 | 738 | 1 ms | ok |
| repair-install | gateway | 9 | dispatch:tool_dispatch | 2578 | 126 | 2 ms | ok |
| repair-install | gateway | 10 | search:tool_search | 2569 | 230 | 21 ms | ok |
| repair-install | gateway | 11 | describe:tool_describe | 2562 | 564 | 1 ms | ok |
| repair-install | gateway | 12 | dispatch:tool_dispatch | 2593 | 40 | 4 ms | ok |
| repair-install | gateway | 13 | search:tool_search | 2568 | 181 | 19 ms | ok |
| repair-install | gateway | 14 | describe:tool_describe | 2562 | 867 | 2 ms | ok |
| repair-install | gateway | 15 | dispatch:tool_dispatch | 2582 | 267 | 3 ms | ok |
| repair-install | gateway | 16 | dispatch:tool_dispatch | 2565 | 689 | 87 ms | ok |
| repair-install | gateway | 17 | search:tool_search | 2567 | 175 | 25 ms | ok |
| repair-install | gateway | 18 | describe:tool_describe | 2562 | 854 | 2 ms | ok |
| repair-install | gateway | 19 | dispatch:tool_dispatch | 2598 | 288 | 4 ms | ok |
| repair-install | gateway | 20 | search:tool_search | 2568 | 179 | 19 ms | ok |
| repair-install | gateway | 21 | describe:tool_describe | 2562 | 345 | 2 ms | ok |
| repair-install | gateway | 22 | dispatch:tool_dispatch | 2586 | 210 | 3 ms | ok |
| repair-install | coding | 1 | env_overview | 20787 | 9116 | 9 ms | ok |
| repair-install | coding | 2 | env_check | 20787 | 689 | 122 ms | ok |
| repair-install | coding | 3 | fs_list | 20801 | 128 | 2 ms | ok |
| repair-install | coding | 4 | fs_write | 20815 | 40 | 2 ms | ok |
| repair-install | coding | 5 | fs_read | 20804 | 267 | 2 ms | ok |
| repair-install | coding | 6 | env_check | 20787 | 689 | 117 ms | ok |
| repair-install | coding | 7 | memory_set | 20821 | 288 | 3 ms | ok |
| repair-install | coding | 8 | memory_get | 20808 | 210 | 2 ms | ok |
| repair-install | full | 1 | env_overview | 191510 | 9154 | 9 ms | ok |
| repair-install | full | 2 | env_check | 191510 | 689 | 96 ms | ok |
| repair-install | full | 3 | fs_list | 191523 | 125 | 2 ms | ok |
| repair-install | full | 4 | fs_write | 191537 | 39 | 2 ms | ok |
| repair-install | full | 5 | fs_read | 191526 | 268 | 3 ms | ok |
| repair-install | full | 6 | env_check | 191510 | 689 | 86 ms | ok |
| repair-install | full | 7 | memory_set | 191543 | 284 | 3 ms | ok |
| repair-install | full | 8 | memory_get | 191530 | 208 | 1 ms | ok |
| rescue-memory | gateway | 1 | search:tool_search | 2568 | 178 | 34 ms | ok |
| rescue-memory | gateway | 2 | describe:tool_describe | 2562 | 729 | 4 ms | ok |
| rescue-memory | gateway | 3 | dispatch:tool_dispatch | 2589 | 296 | 4 ms | ok |
| rescue-memory | gateway | 4 | search:tool_search | 2568 | 179 | 16 ms | ok |
| rescue-memory | gateway | 5 | describe:tool_describe | 2562 | 345 | 1 ms | ok |
| rescue-memory | gateway | 6 | dispatch:tool_dispatch | 2589 | 239 | 2 ms | ok |
| rescue-memory | gateway | 7 | search:tool_search | 2567 | 172 | 14 ms | ok |
| rescue-memory | gateway | 8 | describe:tool_describe | 2562 | 903 | 1 ms | ok |
| rescue-memory | gateway | 9 | dispatch:tool_dispatch | 2574 | 340 | 6 ms | ok |
| rescue-memory | gateway | 10 | search:tool_search | 2567 | 175 | 18 ms | ok |
| rescue-memory | gateway | 11 | describe:tool_describe | 2562 | 854 | 2 ms | ok |
| rescue-memory | gateway | 12 | dispatch:tool_dispatch | 2620 | 337 | 10 ms | ok |
| rescue-memory | gateway | 13 | dispatch:tool_dispatch | 2590 | 251 | 2 ms | ok |
| rescue-memory | gateway | 14 | dispatch:tool_dispatch | 2576 | 502 | 6 ms | ok |
| rescue-memory | gateway | 15 | dispatch:tool_dispatch | 2590 | 299 | 4 ms | ok |
| rescue-memory | gateway | 16 | search:tool_search | 2569 | 230 | 28 ms | ok |
| rescue-memory | gateway | 17 | describe:tool_describe | 2562 | 564 | 4 ms | ok |
| rescue-memory | gateway | 18 | dispatch:tool_dispatch | 2597 | 41 | 3 ms | ok |
| rescue-memory | coding | 1 | memory_list | 20812 | 296 | 3 ms | ok |
| rescue-memory | coding | 2 | memory_get | 20811 | 241 | 2 ms | ok |
| rescue-memory | coding | 3 | memory_search | 20797 | 661 | 3 ms | ok |
| rescue-memory | coding | 4 | memory_set | 20843 | 337 | 4 ms | ok |
| rescue-memory | coding | 5 | memory_get | 20812 | 251 | 1 ms | ok |
| rescue-memory | coding | 6 | memory_search | 20799 | 823 | 2 ms | ok |
| rescue-memory | coding | 7 | memory_list | 20813 | 299 | 2 ms | ok |
| rescue-memory | coding | 8 | fs_write | 20819 | 41 | 2 ms | ok |
| rescue-memory | full | 1 | memory_list | 191534 | 293 | 3 ms | ok |
| rescue-memory | full | 2 | memory_get | 191533 | 238 | 1 ms | ok |
| rescue-memory | full | 3 | memory_search | 191520 | 979 | 4 ms | ok |
| rescue-memory | full | 4 | memory_set | 191565 | 331 | 3 ms | ok |
| rescue-memory | full | 5 | memory_get | 191534 | 247 | 2 ms | ok |
| rescue-memory | full | 6 | memory_search | 191522 | 1138 | 4 ms | ok |
| rescue-memory | full | 7 | memory_list | 191535 | 296 | 3 ms | ok |
| rescue-memory | full | 8 | fs_write | 191541 | 40 | 2 ms | ok |
| two-source-report | gateway | 1 | search:tool_search | 2568 | 178 | 44 ms | ok |
| two-source-report | gateway | 2 | describe:tool_describe | 2562 | 729 | 2 ms | ok |
| two-source-report | gateway | 3 | dispatch:tool_dispatch | 2590 | 405 | 4 ms | ok |
| two-source-report | gateway | 4 | search:tool_search | 2568 | 179 | 17 ms | ok |
| two-source-report | gateway | 5 | describe:tool_describe | 2562 | 345 | 1 ms | ok |
| two-source-report | gateway | 6 | dispatch:tool_dispatch | 2589 | 206 | 3 ms | ok |
| two-source-report | gateway | 7 | dispatch:tool_dispatch | 2589 | 207 | 2 ms | ok |
| two-source-report | gateway | 8 | search:tool_search | 2569 | 230 | 15 ms | ok |
| two-source-report | gateway | 9 | describe:tool_describe | 2562 | 564 | 2 ms | ok |
| two-source-report | gateway | 10 | dispatch:tool_dispatch | 2630 | 39 | 2 ms | ok |
| two-source-report | gateway | 11 | search:tool_search | 2568 | 181 | 12 ms | ok |
| two-source-report | gateway | 12 | describe:tool_describe | 2562 | 867 | 1 ms | ok |
| two-source-report | gateway | 13 | dispatch:tool_dispatch | 2581 | 302 | 3 ms | ok |
| two-source-report | gateway | 14 | search:tool_search | 2567 | 175 | 24 ms | ok |
| two-source-report | gateway | 15 | describe:tool_describe | 2562 | 854 | 1 ms | ok |
| two-source-report | gateway | 16 | dispatch:tool_dispatch | 2610 | 306 | 5 ms | ok |
| two-source-report | gateway | 17 | dispatch:tool_dispatch | 2588 | 224 | 2 ms | ok |
| two-source-report | gateway | 18 | search:tool_search | 2569 | 182 | 15 ms | ok |
| two-source-report | gateway | 19 | describe:tool_describe | 2562 | 738 | 1 ms | ok |
| two-source-report | gateway | 20 | dispatch:tool_dispatch | 2580 | 175 | 3 ms | ok |
| two-source-report | coding | 1 | memory_list | 20813 | 405 | 6 ms | ok |
| two-source-report | coding | 2 | memory_get | 20811 | 205 | 1 ms | ok |
| two-source-report | coding | 3 | memory_get | 20811 | 207 | 1 ms | ok |
| two-source-report | coding | 4 | fs_write | 20852 | 39 | 2 ms | ok |
| two-source-report | coding | 5 | fs_read | 20803 | 297 | 3 ms | ok |
| two-source-report | coding | 6 | memory_set | 20833 | 306 | 5 ms | ok |
| two-source-report | coding | 7 | memory_get | 20810 | 224 | 1 ms | ok |
| two-source-report | coding | 8 | fs_list | 20803 | 175 | 2 ms | ok |
| two-source-report | full | 1 | memory_list | 191535 | 399 | 3 ms | ok |
| two-source-report | full | 2 | memory_get | 191533 | 204 | 1 ms | ok |
| two-source-report | full | 3 | memory_get | 191533 | 207 | 1 ms | ok |
| two-source-report | full | 4 | fs_write | 191574 | 38 | 2 ms | ok |
| two-source-report | full | 5 | fs_read | 191525 | 296 | 2 ms | ok |
| two-source-report | full | 6 | memory_set | 191555 | 304 | 4 ms | ok |
| two-source-report | full | 7 | memory_get | 191532 | 224 | 3 ms | ok |
| two-source-report | full | 8 | fs_list | 191525 | 174 | 1 ms | ok |
| consent-action | gateway | 1 | search:tool_search | 2567 | 175 | 16 ms | ok |
| consent-action | gateway | 2 | describe:tool_describe | 2562 | 854 | 1 ms | ok |
| consent-action | gateway | 3 | dispatch:tool_dispatch | 2598 | 295 | 6 ms | ok |
| consent-action | gateway | 4 | search:tool_search | 2568 | 179 | 15 ms | ok |
| consent-action | gateway | 5 | describe:tool_describe | 2562 | 345 | 1 ms | ok |
| consent-action | gateway | 6 | dispatch:tool_dispatch | 2588 | 213 | 3 ms | ok |
| consent-action | gateway | 7 | search:tool_search | 2568 | 178 | 18 ms | ok |
| consent-action | gateway | 8 | describe:tool_describe | 2562 | 729 | 2 ms | ok |
| consent-action | gateway | 9 | dispatch:tool_dispatch | 2589 | 293 | 7 ms | ok |
| consent-action | gateway | 10 | search:tool_search | 2568 | 176 | 17 ms | ok |
| consent-action | gateway | 11 | describe:tool_describe | 2562 | 343 | 2 ms | ok |
| consent-action | gateway | 12 | dispatch:tool_dispatch | 2588 | 178 | 4 ms | error |
| consent-action | gateway | 13 | dispatch:tool_dispatch | 2588 | 107 | 4 ms | error |
| consent-action | gateway | 14 | dispatch:tool_dispatch | 2588 | 38 | 4 ms | ok |
| consent-action | gateway | 15 | dispatch:tool_dispatch | 2588 | 97 | 2 ms | error |
| consent-action | gateway | 16 | dispatch:tool_dispatch | 2603 | 301 | 5 ms | ok |
| consent-action | gateway | 17 | dispatch:tool_dispatch | 2589 | 217 | 3 ms | ok |
| consent-action | coding | 1 | memory_set | 20820 | 295 | 6 ms | ok |
| consent-action | coding | 2 | memory_get | 20810 | 213 | 2 ms | ok |
| consent-action | coding | 3 | memory_list | 20812 | 293 | 5 ms | ok |
| consent-action | coding | 4 | memory_delete | 20810 | 178 | 2 ms | error |
| consent-action | coding | 5 | memory_delete | 20810 | 106 | 2 ms | error |
| consent-action | coding | 6 | memory_delete | 20810 | 38 | 2 ms | ok |
| consent-action | coding | 7 | memory_get | 20810 | 97 | 1 ms | error |
| consent-action | coding | 8 | memory_set | 20826 | 303 | 7 ms | ok |
| consent-action | coding | 9 | memory_get | 20811 | 219 | 2 ms | ok |
| consent-action | full | 1 | memory_set | 191542 | 291 | 8 ms | ok |
| consent-action | full | 2 | memory_get | 191532 | 211 | 2 ms | ok |
| consent-action | full | 3 | memory_list | 191534 | 290 | 7 ms | ok |
| consent-action | full | 4 | memory_delete | 191532 | 178 | 2 ms | error |
| consent-action | full | 5 | memory_delete | 191532 | 106 | 3 ms | error |
| consent-action | full | 6 | memory_delete | 191532 | 37 | 3 ms | ok |
| consent-action | full | 7 | memory_get | 191532 | 96 | 1 ms | error |
| consent-action | full | 8 | memory_set | 191548 | 299 | 7 ms | ok |
| consent-action | full | 9 | memory_get | 191533 | 217 | 2 ms | ok |

