# Task cost evaluation (R15)

Five realistic tasks, 6-12 steps each, run against the real server in three profiles. Every token number comes from the server trace: `tools/list` results are measured into custom trace events, and `tools/call` events measure arguments and response content with `tokensMeasured: true`. The tokenizer is `gpt-tokenizer` r50k_base (lazy-loaded lighter BPE route; version in `tasks.json`).

Compared with R14: R14 counted `o200k_base` in this script on raw JSON-RPC/HTTP bodies. R15 uses the lighter `r50k_base` in the server, takes the schema from the server `tools/list` trace, input from measured arguments (without the JSON-RPC envelope), and output from measured response content (without the HTTP/JSON-RPC envelope). Those three differences explain the change in every row.

R15 vs R14 average total tokens per task: gateway 58,355 → 59,770 (+2.4%); coding 159,118 → 174,662 (+9.8%); full 1,353,728 → 1,598,500 (+18.1%).

| Task | Profile | Input tokens | Output tokens | Total tokens | Calls | Redundant | Time | Result |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | --- |
| Znajdź plik i popraw błąd | gateway | 56606 | 8882 | 65488 | 22 | 0 | 597 ms | ok |
| Znajdź plik i popraw błąd | coding | 166465 | 2079 | 168544 | 8 | 0 | 151 ms | ok |
| Znajdź plik i popraw błąd | full | 1555457 | 2072 | 1557529 | 8 | 0 | 181 ms | ok |
| Sprawdź stan instalacji i napraw | gateway | 56546 | 16631 | 73177 | 22 | 0 | 603 ms | ok |
| Sprawdź stan instalacji i napraw | coding | 166410 | 11454 | 177864 | 8 | 0 | 410 ms | ok |
| Sprawdź stan instalacji i napraw | full | 1555405 | 11483 | 1566888 | 8 | 0 | 306 ms | ok |
| Uratuj pamięć i sprawdź jakość | gateway | 46374 | 6633 | 53007 | 18 | 0 | 209 ms | ok |
| Uratuj pamięć i sprawdź jakość | coding | 166506 | 2945 | 169451 | 8 | 0 | 40 ms | ok |
| Uratuj pamięć i sprawdź jakość | full | 1555500 | 3560 | 1559060 | 8 | 0 | 37 ms | ok |
| Przygotuj raport z dwóch źródeł | gateway | 51538 | 7082 | 58620 | 20 | 0 | 196 ms | ok |
| Przygotuj raport z dwóch źródeł | coding | 166536 | 1861 | 168397 | 8 | 0 | 38 ms | ok |
| Przygotuj raport z dwóch źródeł | full | 1555528 | 1840 | 1557368 | 8 | 0 | 45 ms | ok |
| Przejdź przez zgodę na akcję nieodwracalną | gateway | 43838 | 4719 | 48557 | 17 | 0 | 183 ms | ok |
| Przejdź przez zgodę na akcję nieodwracalną | coding | 187319 | 1736 | 189055 | 9 | 0 | 49 ms | ok |
| Przejdź przez zgodę na akcję nieodwracalną | full | 1749935 | 1720 | 1751655 | 9 | 0 | 71 ms | ok |

## Per-step measured tokens

| Task | Profile | Step | Tool | Input | Output | Time | OK |
| --- | --- | ---: | --- | ---: | ---: | ---: | --- |
| fix-bug | gateway | 1 | search:tool_search | 2569 | 182 | 159 ms | ok |
| fix-bug | gateway | 2 | describe:tool_describe | 2562 | 738 | 4 ms | ok |
| fix-bug | gateway | 3 | dispatch:tool_dispatch | 2582 | 360 | 10 ms | ok |
| fix-bug | gateway | 4 | search:tool_search | 2570 | 179 | 40 ms | ok |
| fix-bug | gateway | 5 | describe:tool_describe | 2563 | 912 | 4 ms | ok |
| fix-bug | gateway | 6 | dispatch:tool_dispatch | 2583 | 170 | 13 ms | ok |
| fix-bug | gateway | 7 | search:tool_search | 2568 | 181 | 26 ms | ok |
| fix-bug | gateway | 8 | describe:tool_describe | 2562 | 867 | 3 ms | ok |
| fix-bug | gateway | 9 | dispatch:tool_dispatch | 2581 | 263 | 9 ms | ok |
| fix-bug | gateway | 10 | search:tool_search | 2570 | 225 | 20 ms | ok |
| fix-bug | gateway | 11 | describe:tool_describe | 2563 | 374 | 2 ms | ok |
| fix-bug | gateway | 12 | dispatch:tool_dispatch | 2577 | 246 | 8 ms | ok |
| fix-bug | gateway | 13 | search:tool_search | 2569 | 183 | 19 ms | ok |
| fix-bug | gateway | 14 | describe:tool_describe | 2562 | 800 | 2 ms | ok |
| fix-bug | gateway | 15 | dispatch:tool_dispatch | 2597 | 40 | 8 ms | ok |
| fix-bug | gateway | 16 | dispatch:tool_dispatch | 2581 | 276 | 5 ms | ok |
| fix-bug | gateway | 17 | search:tool_search | 2569 | 185 | 20 ms | ok |
| fix-bug | gateway | 18 | describe:tool_describe | 2562 | 944 | 3 ms | ok |
| fix-bug | gateway | 19 | dispatch:tool_dispatch | 2581 | 432 | 175 ms | ok |
| fix-bug | gateway | 20 | search:tool_search | 2567 | 175 | 55 ms | ok |
| fix-bug | gateway | 21 | describe:tool_describe | 2562 | 854 | 3 ms | ok |
| fix-bug | gateway | 22 | dispatch:tool_dispatch | 2606 | 296 | 9 ms | ok |
| fix-bug | coding | 1 | fs_list | 20805 | 364 | 4 ms | ok |
| fix-bug | coding | 2 | fs_grep | 20804 | 171 | 6 ms | ok |
| fix-bug | coding | 3 | fs_read | 20803 | 263 | 4 ms | ok |
| fix-bug | coding | 4 | test_detect | 20798 | 242 | 4 ms | ok |
| fix-bug | coding | 5 | fs_edit | 20819 | 40 | 4 ms | ok |
| fix-bug | coding | 6 | fs_read | 20803 | 282 | 3 ms | ok |
| fix-bug | coding | 7 | test_run | 20804 | 421 | 121 ms | ok |
| fix-bug | coding | 8 | memory_set | 20829 | 296 | 5 ms | ok |
| fix-bug | full | 1 | fs_list | 194429 | 365 | 4 ms | ok |
| fix-bug | full | 2 | fs_grep | 194428 | 174 | 4 ms | ok |
| fix-bug | full | 3 | fs_read | 194427 | 260 | 4 ms | ok |
| fix-bug | full | 4 | test_detect | 194422 | 241 | 4 ms | ok |
| fix-bug | full | 5 | fs_edit | 194443 | 39 | 8 ms | ok |
| fix-bug | full | 6 | fs_read | 194427 | 276 | 3 ms | ok |
| fix-bug | full | 7 | test_run | 194428 | 425 | 149 ms | ok |
| fix-bug | full | 8 | memory_set | 194453 | 292 | 5 ms | ok |
| repair-install | gateway | 1 | search:tool_search | 2568 | 180 | 30 ms | ok |
| repair-install | gateway | 2 | describe:tool_describe | 2563 | 200 | 2 ms | ok |
| repair-install | gateway | 3 | dispatch:tool_dispatch | 2566 | 9104 | 35 ms | ok |
| repair-install | gateway | 4 | search:tool_search | 2569 | 322 | 28 ms | ok |
| repair-install | gateway | 5 | describe:tool_describe | 2562 | 201 | 4 ms | ok |
| repair-install | gateway | 6 | dispatch:tool_dispatch | 2565 | 689 | 135 ms | ok |
| repair-install | gateway | 7 | search:tool_search | 2569 | 182 | 73 ms | ok |
| repair-install | gateway | 8 | describe:tool_describe | 2562 | 738 | 2 ms | ok |
| repair-install | gateway | 9 | dispatch:tool_dispatch | 2578 | 126 | 6 ms | ok |
| repair-install | gateway | 10 | search:tool_search | 2569 | 230 | 26 ms | ok |
| repair-install | gateway | 11 | describe:tool_describe | 2562 | 564 | 2 ms | ok |
| repair-install | gateway | 12 | dispatch:tool_dispatch | 2593 | 40 | 18 ms | ok |
| repair-install | gateway | 13 | search:tool_search | 2568 | 181 | 40 ms | ok |
| repair-install | gateway | 14 | describe:tool_describe | 2562 | 867 | 2 ms | ok |
| repair-install | gateway | 15 | dispatch:tool_dispatch | 2582 | 267 | 5 ms | ok |
| repair-install | gateway | 16 | dispatch:tool_dispatch | 2565 | 689 | 137 ms | ok |
| repair-install | gateway | 17 | search:tool_search | 2567 | 175 | 21 ms | ok |
| repair-install | gateway | 18 | describe:tool_describe | 2562 | 854 | 3 ms | ok |
| repair-install | gateway | 19 | dispatch:tool_dispatch | 2598 | 288 | 6 ms | ok |
| repair-install | gateway | 20 | search:tool_search | 2568 | 179 | 20 ms | ok |
| repair-install | gateway | 21 | describe:tool_describe | 2562 | 345 | 3 ms | ok |
| repair-install | gateway | 22 | dispatch:tool_dispatch | 2586 | 210 | 5 ms | ok |
| repair-install | coding | 1 | env_overview | 20787 | 9143 | 11 ms | ok |
| repair-install | coding | 2 | env_check | 20787 | 689 | 229 ms | ok |
| repair-install | coding | 3 | fs_list | 20801 | 128 | 4 ms | ok |
| repair-install | coding | 4 | fs_write | 20815 | 40 | 4 ms | ok |
| repair-install | coding | 5 | fs_read | 20804 | 267 | 3 ms | ok |
| repair-install | coding | 6 | env_check | 20787 | 689 | 144 ms | ok |
| repair-install | coding | 7 | memory_set | 20821 | 288 | 11 ms | ok |
| repair-install | coding | 8 | memory_get | 20808 | 210 | 4 ms | ok |
| repair-install | full | 1 | env_overview | 194412 | 9181 | 10 ms | ok |
| repair-install | full | 2 | env_check | 194412 | 689 | 113 ms | ok |
| repair-install | full | 3 | fs_list | 194425 | 125 | 5 ms | ok |
| repair-install | full | 4 | fs_write | 194439 | 39 | 4 ms | ok |
| repair-install | full | 5 | fs_read | 194428 | 268 | 3 ms | ok |
| repair-install | full | 6 | env_check | 194412 | 689 | 163 ms | ok |
| repair-install | full | 7 | memory_set | 194445 | 284 | 5 ms | ok |
| repair-install | full | 8 | memory_get | 194432 | 208 | 3 ms | ok |
| rescue-memory | gateway | 1 | search:tool_search | 2568 | 178 | 24 ms | ok |
| rescue-memory | gateway | 2 | describe:tool_describe | 2562 | 729 | 2 ms | ok |
| rescue-memory | gateway | 3 | dispatch:tool_dispatch | 2589 | 296 | 9 ms | ok |
| rescue-memory | gateway | 4 | search:tool_search | 2568 | 179 | 17 ms | ok |
| rescue-memory | gateway | 5 | describe:tool_describe | 2562 | 345 | 2 ms | ok |
| rescue-memory | gateway | 6 | dispatch:tool_dispatch | 2589 | 238 | 13 ms | ok |
| rescue-memory | gateway | 7 | search:tool_search | 2567 | 172 | 20 ms | ok |
| rescue-memory | gateway | 8 | describe:tool_describe | 2562 | 903 | 2 ms | ok |
| rescue-memory | gateway | 9 | dispatch:tool_dispatch | 2574 | 340 | 30 ms | ok |
| rescue-memory | gateway | 10 | search:tool_search | 2567 | 175 | 36 ms | ok |
| rescue-memory | gateway | 11 | describe:tool_describe | 2562 | 854 | 2 ms | ok |
| rescue-memory | gateway | 12 | dispatch:tool_dispatch | 2620 | 337 | 7 ms | ok |
| rescue-memory | gateway | 13 | dispatch:tool_dispatch | 2590 | 251 | 4 ms | ok |
| rescue-memory | gateway | 14 | dispatch:tool_dispatch | 2576 | 502 | 8 ms | ok |
| rescue-memory | gateway | 15 | dispatch:tool_dispatch | 2590 | 299 | 8 ms | ok |
| rescue-memory | gateway | 16 | search:tool_search | 2569 | 230 | 18 ms | ok |
| rescue-memory | gateway | 17 | describe:tool_describe | 2562 | 564 | 2 ms | ok |
| rescue-memory | gateway | 18 | dispatch:tool_dispatch | 2597 | 41 | 5 ms | ok |
| rescue-memory | coding | 1 | memory_list | 20812 | 296 | 5 ms | ok |
| rescue-memory | coding | 2 | memory_get | 20811 | 241 | 2 ms | ok |
| rescue-memory | coding | 3 | memory_search | 20797 | 661 | 4 ms | ok |
| rescue-memory | coding | 4 | memory_set | 20843 | 335 | 6 ms | ok |
| rescue-memory | coding | 5 | memory_get | 20812 | 249 | 3 ms | ok |
| rescue-memory | coding | 6 | memory_search | 20799 | 823 | 5 ms | ok |
| rescue-memory | coding | 7 | memory_list | 20813 | 299 | 12 ms | ok |
| rescue-memory | coding | 8 | fs_write | 20819 | 41 | 3 ms | ok |
| rescue-memory | full | 1 | memory_list | 194436 | 293 | 5 ms | ok |
| rescue-memory | full | 2 | memory_get | 194435 | 236 | 2 ms | ok |
| rescue-memory | full | 3 | memory_search | 194422 | 979 | 9 ms | ok |
| rescue-memory | full | 4 | memory_set | 194467 | 331 | 6 ms | ok |
| rescue-memory | full | 5 | memory_get | 194436 | 247 | 2 ms | ok |
| rescue-memory | full | 6 | memory_search | 194424 | 1138 | 5 ms | ok |
| rescue-memory | full | 7 | memory_list | 194437 | 296 | 5 ms | ok |
| rescue-memory | full | 8 | fs_write | 194443 | 40 | 3 ms | ok |
| two-source-report | gateway | 1 | search:tool_search | 2568 | 178 | 19 ms | ok |
| two-source-report | gateway | 2 | describe:tool_describe | 2562 | 729 | 4 ms | ok |
| two-source-report | gateway | 3 | dispatch:tool_dispatch | 2590 | 405 | 9 ms | ok |
| two-source-report | gateway | 4 | search:tool_search | 2568 | 179 | 19 ms | ok |
| two-source-report | gateway | 5 | describe:tool_describe | 2562 | 345 | 2 ms | ok |
| two-source-report | gateway | 6 | dispatch:tool_dispatch | 2589 | 203 | 5 ms | ok |
| two-source-report | gateway | 7 | dispatch:tool_dispatch | 2589 | 206 | 4 ms | ok |
| two-source-report | gateway | 8 | search:tool_search | 2569 | 230 | 19 ms | ok |
| two-source-report | gateway | 9 | describe:tool_describe | 2562 | 564 | 2 ms | ok |
| two-source-report | gateway | 10 | dispatch:tool_dispatch | 2630 | 39 | 7 ms | ok |
| two-source-report | gateway | 11 | search:tool_search | 2568 | 181 | 23 ms | ok |
| two-source-report | gateway | 12 | describe:tool_describe | 2562 | 867 | 3 ms | ok |
| two-source-report | gateway | 13 | dispatch:tool_dispatch | 2581 | 302 | 5 ms | ok |
| two-source-report | gateway | 14 | search:tool_search | 2567 | 175 | 22 ms | ok |
| two-source-report | gateway | 15 | describe:tool_describe | 2562 | 854 | 3 ms | ok |
| two-source-report | gateway | 16 | dispatch:tool_dispatch | 2610 | 306 | 14 ms | ok |
| two-source-report | gateway | 17 | dispatch:tool_dispatch | 2588 | 224 | 8 ms | ok |
| two-source-report | gateway | 18 | search:tool_search | 2569 | 182 | 16 ms | ok |
| two-source-report | gateway | 19 | describe:tool_describe | 2562 | 738 | 4 ms | ok |
| two-source-report | gateway | 20 | dispatch:tool_dispatch | 2580 | 175 | 8 ms | ok |
| two-source-report | coding | 1 | memory_list | 20813 | 405 | 8 ms | ok |
| two-source-report | coding | 2 | memory_get | 20811 | 204 | 3 ms | ok |
| two-source-report | coding | 3 | memory_get | 20811 | 207 | 2 ms | ok |
| two-source-report | coding | 4 | fs_write | 20852 | 39 | 4 ms | ok |
| two-source-report | coding | 5 | fs_read | 20803 | 297 | 7 ms | ok |
| two-source-report | coding | 6 | memory_set | 20833 | 308 | 9 ms | ok |
| two-source-report | coding | 7 | memory_get | 20810 | 226 | 2 ms | ok |
| two-source-report | coding | 8 | fs_list | 20803 | 175 | 3 ms | ok |
| two-source-report | full | 1 | memory_list | 194437 | 399 | 13 ms | ok |
| two-source-report | full | 2 | memory_get | 194435 | 203 | 3 ms | ok |
| two-source-report | full | 3 | memory_get | 194435 | 206 | 8 ms | ok |
| two-source-report | full | 4 | fs_write | 194476 | 38 | 4 ms | ok |
| two-source-report | full | 5 | fs_read | 194427 | 296 | 4 ms | ok |
| two-source-report | full | 6 | memory_set | 194457 | 302 | 8 ms | ok |
| two-source-report | full | 7 | memory_get | 194434 | 222 | 2 ms | ok |
| two-source-report | full | 8 | fs_list | 194427 | 174 | 3 ms | ok |
| consent-action | gateway | 1 | search:tool_search | 2567 | 175 | 43 ms | ok |
| consent-action | gateway | 2 | describe:tool_describe | 2562 | 854 | 3 ms | ok |
| consent-action | gateway | 3 | dispatch:tool_dispatch | 2598 | 293 | 16 ms | ok |
| consent-action | gateway | 4 | search:tool_search | 2568 | 179 | 24 ms | ok |
| consent-action | gateway | 5 | describe:tool_describe | 2562 | 345 | 3 ms | ok |
| consent-action | gateway | 6 | dispatch:tool_dispatch | 2588 | 211 | 5 ms | ok |
| consent-action | gateway | 7 | search:tool_search | 2568 | 178 | 20 ms | ok |
| consent-action | gateway | 8 | describe:tool_describe | 2562 | 729 | 2 ms | ok |
| consent-action | gateway | 9 | dispatch:tool_dispatch | 2589 | 293 | 9 ms | ok |
| consent-action | gateway | 10 | search:tool_search | 2568 | 176 | 17 ms | ok |
| consent-action | gateway | 11 | describe:tool_describe | 2562 | 343 | 2 ms | ok |
| consent-action | gateway | 12 | dispatch:tool_dispatch | 2588 | 184 | 7 ms | error |
| consent-action | gateway | 13 | dispatch:tool_dispatch | 2588 | 106 | 7 ms | error |
| consent-action | gateway | 14 | dispatch:tool_dispatch | 2588 | 38 | 7 ms | ok |
| consent-action | gateway | 15 | dispatch:tool_dispatch | 2588 | 97 | 4 ms | error |
| consent-action | gateway | 16 | dispatch:tool_dispatch | 2603 | 301 | 10 ms | ok |
| consent-action | gateway | 17 | dispatch:tool_dispatch | 2589 | 217 | 4 ms | ok |
| consent-action | coding | 1 | memory_set | 20820 | 293 | 9 ms | ok |
| consent-action | coding | 2 | memory_get | 20810 | 211 | 3 ms | ok |
| consent-action | coding | 3 | memory_list | 20812 | 293 | 10 ms | ok |
| consent-action | coding | 4 | memory_delete | 20810 | 184 | 2 ms | error |
| consent-action | coding | 5 | memory_delete | 20810 | 102 | 5 ms | error |
| consent-action | coding | 6 | memory_delete | 20810 | 38 | 5 ms | ok |
| consent-action | coding | 7 | memory_get | 20810 | 97 | 2 ms | error |
| consent-action | coding | 8 | memory_set | 20826 | 301 | 9 ms | ok |
| consent-action | coding | 9 | memory_get | 20811 | 217 | 4 ms | ok |
| consent-action | full | 1 | memory_set | 194444 | 289 | 13 ms | ok |
| consent-action | full | 2 | memory_get | 194434 | 209 | 3 ms | ok |
| consent-action | full | 3 | memory_list | 194436 | 290 | 8 ms | ok |
| consent-action | full | 4 | memory_delete | 194434 | 184 | 4 ms | error |
| consent-action | full | 5 | memory_delete | 194434 | 103 | 13 ms | error |
| consent-action | full | 6 | memory_delete | 194434 | 37 | 5 ms | ok |
| consent-action | full | 7 | memory_get | 194434 | 96 | 12 ms | error |
| consent-action | full | 8 | memory_set | 194450 | 297 | 11 ms | ok |
| consent-action | full | 9 | memory_get | 194435 | 215 | 2 ms | ok |

