# Task cost evaluation (R15)

Five realistic tasks, 6-12 steps each, run against the real server in three profiles. Every token number comes from the server trace: `tools/list` results are measured into custom trace events, and `tools/call` events measure arguments and response content with `tokensMeasured: true`. The tokenizer is `gpt-tokenizer` r50k_base (lazy-loaded lighter BPE route; version in `tasks.json`).

Compared with R14: R14 counted `o200k_base` in this script on raw JSON-RPC/HTTP bodies. R15 uses the lighter `r50k_base` in the server, takes the schema from the server `tools/list` trace, input from measured arguments (without the JSON-RPC envelope), and output from measured response content (without the HTTP/JSON-RPC envelope). Those three differences explain the change in every row.

R15 vs R14 average total tokens per task: gateway 58,355 → 59,773 (+2.4%); coding 159,118 → 174,666 (+9.8%); full 1,353,728 → 1,605,950 (+18.6%).

| Task | Profile | Input tokens | Output tokens | Total tokens | Calls | Redundant | Time | Result |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | --- |
| Znajdź plik i popraw błąd | gateway | 56606 | 8876 | 65482 | 22 | 0 | 748 ms | ok |
| Znajdź plik i popraw błąd | coding | 166465 | 2081 | 168546 | 8 | 0 | 203 ms | ok |
| Znajdź plik i popraw błąd | full | 1562721 | 2071 | 1564792 | 8 | 0 | 266 ms | ok |
| Sprawdź stan instalacji i napraw | gateway | 56546 | 16644 | 73190 | 22 | 0 | 558 ms | ok |
| Sprawdź stan instalacji i napraw | coding | 166410 | 11467 | 177877 | 8 | 0 | 389 ms | ok |
| Sprawdź stan instalacji i napraw | full | 1562669 | 11496 | 1574165 | 8 | 0 | 343 ms | ok |
| Uratuj pamięć i sprawdź jakość | gateway | 46374 | 6635 | 53009 | 18 | 0 | 221 ms | ok |
| Uratuj pamięć i sprawdź jakość | coding | 166506 | 2943 | 169449 | 8 | 0 | 35 ms | ok |
| Uratuj pamięć i sprawdź jakość | full | 1562764 | 3562 | 1566326 | 8 | 0 | 74 ms | ok |
| Przygotuj raport z dwóch źródeł | gateway | 51538 | 7087 | 58625 | 20 | 0 | 320 ms | ok |
| Przygotuj raport z dwóch źródeł | coding | 166536 | 1858 | 168394 | 8 | 0 | 56 ms | ok |
| Przygotuj raport z dwóch źródeł | full | 1562792 | 1841 | 1564633 | 8 | 0 | 31 ms | ok |
| Przejdź przez zgodę na akcję nieodwracalną | gateway | 43838 | 4720 | 48558 | 17 | 0 | 191 ms | ok |
| Przejdź przez zgodę na akcję nieodwracalną | coding | 187319 | 1745 | 189064 | 9 | 0 | 48 ms | ok |
| Przejdź przez zgodę na akcję nieodwracalną | full | 1758107 | 1727 | 1759834 | 9 | 0 | 57 ms | ok |

## Per-step measured tokens

| Task | Profile | Step | Tool | Input | Output | Time | OK |
| --- | --- | ---: | --- | ---: | ---: | ---: | --- |
| fix-bug | gateway | 1 | search:tool_search | 2569 | 182 | 201 ms | ok |
| fix-bug | gateway | 2 | describe:tool_describe | 2562 | 738 | 5 ms | ok |
| fix-bug | gateway | 3 | dispatch:tool_dispatch | 2582 | 360 | 14 ms | ok |
| fix-bug | gateway | 4 | search:tool_search | 2570 | 179 | 37 ms | ok |
| fix-bug | gateway | 5 | describe:tool_describe | 2563 | 912 | 4 ms | ok |
| fix-bug | gateway | 6 | dispatch:tool_dispatch | 2583 | 170 | 9 ms | ok |
| fix-bug | gateway | 7 | search:tool_search | 2568 | 181 | 29 ms | ok |
| fix-bug | gateway | 8 | describe:tool_describe | 2562 | 867 | 3 ms | ok |
| fix-bug | gateway | 9 | dispatch:tool_dispatch | 2581 | 263 | 13 ms | ok |
| fix-bug | gateway | 10 | search:tool_search | 2570 | 225 | 51 ms | ok |
| fix-bug | gateway | 11 | describe:tool_describe | 2563 | 374 | 2 ms | ok |
| fix-bug | gateway | 12 | dispatch:tool_dispatch | 2577 | 244 | 10 ms | ok |
| fix-bug | gateway | 13 | search:tool_search | 2569 | 183 | 29 ms | ok |
| fix-bug | gateway | 14 | describe:tool_describe | 2562 | 800 | 3 ms | ok |
| fix-bug | gateway | 15 | dispatch:tool_dispatch | 2597 | 40 | 11 ms | ok |
| fix-bug | gateway | 16 | dispatch:tool_dispatch | 2581 | 276 | 15 ms | ok |
| fix-bug | gateway | 17 | search:tool_search | 2569 | 185 | 23 ms | ok |
| fix-bug | gateway | 18 | describe:tool_describe | 2562 | 944 | 2 ms | ok |
| fix-bug | gateway | 19 | dispatch:tool_dispatch | 2581 | 428 | 208 ms | ok |
| fix-bug | gateway | 20 | search:tool_search | 2567 | 175 | 65 ms | ok |
| fix-bug | gateway | 21 | describe:tool_describe | 2562 | 854 | 4 ms | ok |
| fix-bug | gateway | 22 | dispatch:tool_dispatch | 2606 | 296 | 10 ms | ok |
| fix-bug | coding | 1 | fs_list | 20805 | 364 | 4 ms | ok |
| fix-bug | coding | 2 | fs_grep | 20804 | 171 | 6 ms | ok |
| fix-bug | coding | 3 | fs_read | 20803 | 263 | 3 ms | ok |
| fix-bug | coding | 4 | test_detect | 20798 | 245 | 5 ms | ok |
| fix-bug | coding | 5 | fs_edit | 20819 | 40 | 5 ms | ok |
| fix-bug | coding | 6 | fs_read | 20803 | 282 | 4 ms | ok |
| fix-bug | coding | 7 | test_run | 20804 | 420 | 170 ms | ok |
| fix-bug | coding | 8 | memory_set | 20829 | 296 | 6 ms | ok |
| fix-bug | full | 1 | fs_list | 195337 | 365 | 5 ms | ok |
| fix-bug | full | 2 | fs_grep | 195336 | 174 | 5 ms | ok |
| fix-bug | full | 3 | fs_read | 195335 | 260 | 4 ms | ok |
| fix-bug | full | 4 | test_detect | 195330 | 243 | 5 ms | ok |
| fix-bug | full | 5 | fs_edit | 195351 | 39 | 8 ms | ok |
| fix-bug | full | 6 | fs_read | 195335 | 276 | 4 ms | ok |
| fix-bug | full | 7 | test_run | 195336 | 422 | 229 ms | ok |
| fix-bug | full | 8 | memory_set | 195361 | 292 | 6 ms | ok |
| repair-install | gateway | 1 | search:tool_search | 2568 | 180 | 22 ms | ok |
| repair-install | gateway | 2 | describe:tool_describe | 2563 | 200 | 2 ms | ok |
| repair-install | gateway | 3 | dispatch:tool_dispatch | 2566 | 9117 | 16 ms | ok |
| repair-install | gateway | 4 | search:tool_search | 2569 | 322 | 20 ms | ok |
| repair-install | gateway | 5 | describe:tool_describe | 2562 | 201 | 6 ms | ok |
| repair-install | gateway | 6 | dispatch:tool_dispatch | 2565 | 689 | 161 ms | ok |
| repair-install | gateway | 7 | search:tool_search | 2569 | 182 | 21 ms | ok |
| repair-install | gateway | 8 | describe:tool_describe | 2562 | 738 | 3 ms | ok |
| repair-install | gateway | 9 | dispatch:tool_dispatch | 2578 | 126 | 5 ms | ok |
| repair-install | gateway | 10 | search:tool_search | 2569 | 230 | 27 ms | ok |
| repair-install | gateway | 11 | describe:tool_describe | 2562 | 564 | 3 ms | ok |
| repair-install | gateway | 12 | dispatch:tool_dispatch | 2593 | 40 | 8 ms | ok |
| repair-install | gateway | 13 | search:tool_search | 2568 | 181 | 28 ms | ok |
| repair-install | gateway | 14 | describe:tool_describe | 2562 | 867 | 4 ms | ok |
| repair-install | gateway | 15 | dispatch:tool_dispatch | 2582 | 267 | 5 ms | ok |
| repair-install | gateway | 16 | dispatch:tool_dispatch | 2565 | 689 | 153 ms | ok |
| repair-install | gateway | 17 | search:tool_search | 2567 | 175 | 21 ms | ok |
| repair-install | gateway | 18 | describe:tool_describe | 2562 | 854 | 9 ms | ok |
| repair-install | gateway | 19 | dispatch:tool_dispatch | 2598 | 288 | 11 ms | ok |
| repair-install | gateway | 20 | search:tool_search | 2568 | 179 | 25 ms | ok |
| repair-install | gateway | 21 | describe:tool_describe | 2562 | 345 | 3 ms | ok |
| repair-install | gateway | 22 | dispatch:tool_dispatch | 2586 | 210 | 5 ms | ok |
| repair-install | coding | 1 | env_overview | 20787 | 9156 | 18 ms | ok |
| repair-install | coding | 2 | env_check | 20787 | 689 | 177 ms | ok |
| repair-install | coding | 3 | fs_list | 20801 | 128 | 7 ms | ok |
| repair-install | coding | 4 | fs_write | 20815 | 40 | 4 ms | ok |
| repair-install | coding | 5 | fs_read | 20804 | 267 | 4 ms | ok |
| repair-install | coding | 6 | env_check | 20787 | 689 | 168 ms | ok |
| repair-install | coding | 7 | memory_set | 20821 | 288 | 8 ms | ok |
| repair-install | coding | 8 | memory_get | 20808 | 210 | 3 ms | ok |
| repair-install | full | 1 | env_overview | 195320 | 9194 | 13 ms | ok |
| repair-install | full | 2 | env_check | 195320 | 689 | 140 ms | ok |
| repair-install | full | 3 | fs_list | 195333 | 125 | 3 ms | ok |
| repair-install | full | 4 | fs_write | 195347 | 39 | 5 ms | ok |
| repair-install | full | 5 | fs_read | 195336 | 268 | 7 ms | ok |
| repair-install | full | 6 | env_check | 195320 | 689 | 167 ms | ok |
| repair-install | full | 7 | memory_set | 195353 | 284 | 5 ms | ok |
| repair-install | full | 8 | memory_get | 195340 | 208 | 3 ms | ok |
| rescue-memory | gateway | 1 | search:tool_search | 2568 | 178 | 32 ms | ok |
| rescue-memory | gateway | 2 | describe:tool_describe | 2562 | 729 | 2 ms | ok |
| rescue-memory | gateway | 3 | dispatch:tool_dispatch | 2589 | 296 | 8 ms | ok |
| rescue-memory | gateway | 4 | search:tool_search | 2568 | 179 | 32 ms | ok |
| rescue-memory | gateway | 5 | describe:tool_describe | 2562 | 345 | 3 ms | ok |
| rescue-memory | gateway | 6 | dispatch:tool_dispatch | 2589 | 240 | 8 ms | ok |
| rescue-memory | gateway | 7 | search:tool_search | 2567 | 172 | 24 ms | ok |
| rescue-memory | gateway | 8 | describe:tool_describe | 2562 | 903 | 3 ms | ok |
| rescue-memory | gateway | 9 | dispatch:tool_dispatch | 2574 | 340 | 10 ms | ok |
| rescue-memory | gateway | 10 | search:tool_search | 2567 | 175 | 31 ms | ok |
| rescue-memory | gateway | 11 | describe:tool_describe | 2562 | 854 | 3 ms | ok |
| rescue-memory | gateway | 12 | dispatch:tool_dispatch | 2620 | 337 | 10 ms | ok |
| rescue-memory | gateway | 13 | dispatch:tool_dispatch | 2590 | 251 | 7 ms | ok |
| rescue-memory | gateway | 14 | dispatch:tool_dispatch | 2576 | 502 | 9 ms | ok |
| rescue-memory | gateway | 15 | dispatch:tool_dispatch | 2590 | 299 | 10 ms | ok |
| rescue-memory | gateway | 16 | search:tool_search | 2569 | 230 | 18 ms | ok |
| rescue-memory | gateway | 17 | describe:tool_describe | 2562 | 564 | 5 ms | ok |
| rescue-memory | gateway | 18 | dispatch:tool_dispatch | 2597 | 41 | 6 ms | ok |
| rescue-memory | coding | 1 | memory_list | 20812 | 296 | 5 ms | ok |
| rescue-memory | coding | 2 | memory_get | 20811 | 239 | 3 ms | ok |
| rescue-memory | coding | 3 | memory_search | 20797 | 661 | 6 ms | ok |
| rescue-memory | coding | 4 | memory_set | 20843 | 335 | 6 ms | ok |
| rescue-memory | coding | 5 | memory_get | 20812 | 249 | 2 ms | ok |
| rescue-memory | coding | 6 | memory_search | 20799 | 823 | 6 ms | ok |
| rescue-memory | coding | 7 | memory_list | 20813 | 299 | 4 ms | ok |
| rescue-memory | coding | 8 | fs_write | 20819 | 41 | 3 ms | ok |
| rescue-memory | full | 1 | memory_list | 195344 | 293 | 8 ms | ok |
| rescue-memory | full | 2 | memory_get | 195343 | 238 | 2 ms | ok |
| rescue-memory | full | 3 | memory_search | 195330 | 979 | 9 ms | ok |
| rescue-memory | full | 4 | memory_set | 195375 | 331 | 13 ms | ok |
| rescue-memory | full | 5 | memory_get | 195344 | 247 | 24 ms | ok |
| rescue-memory | full | 6 | memory_search | 195332 | 1138 | 6 ms | ok |
| rescue-memory | full | 7 | memory_list | 195345 | 296 | 9 ms | ok |
| rescue-memory | full | 8 | fs_write | 195351 | 40 | 3 ms | ok |
| two-source-report | gateway | 1 | search:tool_search | 2568 | 178 | 23 ms | ok |
| two-source-report | gateway | 2 | describe:tool_describe | 2562 | 729 | 5 ms | ok |
| two-source-report | gateway | 3 | dispatch:tool_dispatch | 2590 | 405 | 14 ms | ok |
| two-source-report | gateway | 4 | search:tool_search | 2568 | 179 | 35 ms | ok |
| two-source-report | gateway | 5 | describe:tool_describe | 2562 | 345 | 4 ms | ok |
| two-source-report | gateway | 6 | dispatch:tool_dispatch | 2589 | 207 | 5 ms | ok |
| two-source-report | gateway | 7 | dispatch:tool_dispatch | 2589 | 207 | 4 ms | ok |
| two-source-report | gateway | 8 | search:tool_search | 2569 | 230 | 34 ms | ok |
| two-source-report | gateway | 9 | describe:tool_describe | 2562 | 564 | 4 ms | ok |
| two-source-report | gateway | 10 | dispatch:tool_dispatch | 2630 | 39 | 14 ms | ok |
| two-source-report | gateway | 11 | search:tool_search | 2568 | 181 | 39 ms | ok |
| two-source-report | gateway | 12 | describe:tool_describe | 2562 | 867 | 15 ms | ok |
| two-source-report | gateway | 13 | dispatch:tool_dispatch | 2581 | 302 | 9 ms | ok |
| two-source-report | gateway | 14 | search:tool_search | 2567 | 175 | 24 ms | ok |
| two-source-report | gateway | 15 | describe:tool_describe | 2562 | 854 | 9 ms | ok |
| two-source-report | gateway | 16 | dispatch:tool_dispatch | 2610 | 306 | 14 ms | ok |
| two-source-report | gateway | 17 | dispatch:tool_dispatch | 2588 | 224 | 8 ms | ok |
| two-source-report | gateway | 18 | search:tool_search | 2569 | 182 | 44 ms | ok |
| two-source-report | gateway | 19 | describe:tool_describe | 2562 | 738 | 4 ms | ok |
| two-source-report | gateway | 20 | dispatch:tool_dispatch | 2580 | 175 | 12 ms | ok |
| two-source-report | coding | 1 | memory_list | 20813 | 405 | 7 ms | ok |
| two-source-report | coding | 2 | memory_get | 20811 | 205 | 6 ms | ok |
| two-source-report | coding | 3 | memory_get | 20811 | 207 | 3 ms | ok |
| two-source-report | coding | 4 | fs_write | 20852 | 39 | 6 ms | ok |
| two-source-report | coding | 5 | fs_read | 20803 | 297 | 3 ms | ok |
| two-source-report | coding | 6 | memory_set | 20833 | 306 | 17 ms | ok |
| two-source-report | coding | 7 | memory_get | 20810 | 224 | 2 ms | ok |
| two-source-report | coding | 8 | fs_list | 20803 | 175 | 12 ms | ok |
| two-source-report | full | 1 | memory_list | 195345 | 399 | 6 ms | ok |
| two-source-report | full | 2 | memory_get | 195343 | 204 | 2 ms | ok |
| two-source-report | full | 3 | memory_get | 195343 | 206 | 3 ms | ok |
| two-source-report | full | 4 | fs_write | 195384 | 38 | 3 ms | ok |
| two-source-report | full | 5 | fs_read | 195335 | 296 | 3 ms | ok |
| two-source-report | full | 6 | memory_set | 195365 | 302 | 10 ms | ok |
| two-source-report | full | 7 | memory_get | 195342 | 222 | 2 ms | ok |
| two-source-report | full | 8 | fs_list | 195335 | 174 | 2 ms | ok |
| consent-action | gateway | 1 | search:tool_search | 2567 | 175 | 18 ms | ok |
| consent-action | gateway | 2 | describe:tool_describe | 2562 | 854 | 2 ms | ok |
| consent-action | gateway | 3 | dispatch:tool_dispatch | 2598 | 293 | 11 ms | ok |
| consent-action | gateway | 4 | search:tool_search | 2568 | 179 | 23 ms | ok |
| consent-action | gateway | 5 | describe:tool_describe | 2562 | 345 | 2 ms | ok |
| consent-action | gateway | 6 | dispatch:tool_dispatch | 2588 | 211 | 4 ms | ok |
| consent-action | gateway | 7 | search:tool_search | 2568 | 178 | 29 ms | ok |
| consent-action | gateway | 8 | describe:tool_describe | 2562 | 729 | 5 ms | ok |
| consent-action | gateway | 9 | dispatch:tool_dispatch | 2589 | 293 | 10 ms | ok |
| consent-action | gateway | 10 | search:tool_search | 2568 | 176 | 16 ms | ok |
| consent-action | gateway | 11 | describe:tool_describe | 2562 | 343 | 2 ms | ok |
| consent-action | gateway | 12 | dispatch:tool_dispatch | 2588 | 184 | 9 ms | error |
| consent-action | gateway | 13 | dispatch:tool_dispatch | 2588 | 107 | 8 ms | error |
| consent-action | gateway | 14 | dispatch:tool_dispatch | 2588 | 38 | 10 ms | ok |
| consent-action | gateway | 15 | dispatch:tool_dispatch | 2588 | 97 | 10 ms | error |
| consent-action | gateway | 16 | dispatch:tool_dispatch | 2603 | 301 | 27 ms | ok |
| consent-action | gateway | 17 | dispatch:tool_dispatch | 2589 | 217 | 5 ms | ok |
| consent-action | coding | 1 | memory_set | 20820 | 293 | 10 ms | ok |
| consent-action | coding | 2 | memory_get | 20810 | 211 | 2 ms | ok |
| consent-action | coding | 3 | memory_list | 20812 | 293 | 7 ms | ok |
| consent-action | coding | 4 | memory_delete | 20810 | 184 | 2 ms | error |
| consent-action | coding | 5 | memory_delete | 20810 | 107 | 5 ms | error |
| consent-action | coding | 6 | memory_delete | 20810 | 38 | 5 ms | ok |
| consent-action | coding | 7 | memory_get | 20810 | 97 | 2 ms | error |
| consent-action | coding | 8 | memory_set | 20826 | 303 | 11 ms | ok |
| consent-action | coding | 9 | memory_get | 20811 | 219 | 4 ms | ok |
| consent-action | full | 1 | memory_set | 195352 | 289 | 9 ms | ok |
| consent-action | full | 2 | memory_get | 195342 | 209 | 5 ms | ok |
| consent-action | full | 3 | memory_list | 195344 | 290 | 9 ms | ok |
| consent-action | full | 4 | memory_delete | 195342 | 184 | 3 ms | error |
| consent-action | full | 5 | memory_delete | 195342 | 110 | 5 ms | error |
| consent-action | full | 6 | memory_delete | 195342 | 37 | 8 ms | ok |
| consent-action | full | 7 | memory_get | 195342 | 96 | 2 ms | error |
| consent-action | full | 8 | memory_set | 195358 | 297 | 11 ms | ok |
| consent-action | full | 9 | memory_get | 195343 | 215 | 5 ms | ok |

