# Task cost evaluation (R15)

Five realistic tasks, 6-12 steps each, run against the real server in three profiles. Every token number comes from the server trace: `tools/list` results are measured into custom trace events, and `tools/call` events measure arguments and response content with `tokensMeasured: true`. The tokenizer is `gpt-tokenizer` r50k_base (lazy-loaded lighter BPE route; version in `tasks.json`).

Compared with R14: R14 counted `o200k_base` in this script on raw JSON-RPC/HTTP bodies. R15 uses the lighter `r50k_base` in the server, takes the schema from the server `tools/list` trace, input from measured arguments (without the JSON-RPC envelope), and output from measured response content (without the HTTP/JSON-RPC envelope). Those three differences explain the change in every row.

R15 vs R14 average total tokens per task: gateway 58,355 → 59,864 (+2.6%); coding 159,118 → 177,786 (+11.7%); full 1,353,728 → 1,641,717 (+21.3%).

| Task | Profile | Input tokens | Output tokens | Total tokens | Calls | Redundant | Time | Result |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | --- |
| Znajdź plik i popraw błąd | gateway | 56606 | 8889 | 65495 | 22 | 0 | 557 ms | ok |
| Znajdź plik i popraw błąd | coding | 169481 | 2096 | 171577 | 8 | 0 | 167 ms | ok |
| Znajdź plik i popraw błąd | full | 1597585 | 2089 | 1599674 | 8 | 0 | 225 ms | ok |
| Sprawdź stan instalacji i napraw | gateway | 56546 | 17101 | 73647 | 22 | 0 | 494 ms | ok |
| Sprawdź stan instalacji i napraw | coding | 169426 | 11600 | 181026 | 8 | 0 | 278 ms | ok |
| Sprawdź stan instalacji i napraw | full | 1597533 | 11633 | 1609166 | 8 | 0 | 285 ms | ok |
| Uratuj pamięć i sprawdź jakość | gateway | 46374 | 6630 | 53004 | 18 | 0 | 349 ms | ok |
| Uratuj pamięć i sprawdź jakość | coding | 169522 | 2945 | 172467 | 8 | 0 | 37 ms | ok |
| Uratuj pamięć i sprawdź jakość | full | 1597628 | 3562 | 1601190 | 8 | 0 | 44 ms | ok |
| Przygotuj raport z dwóch źródeł | gateway | 51538 | 7087 | 58625 | 20 | 0 | 184 ms | ok |
| Przygotuj raport z dwóch źródeł | coding | 169552 | 1860 | 171412 | 8 | 0 | 30 ms | ok |
| Przygotuj raport z dwóch źródeł | full | 1597656 | 1845 | 1599501 | 8 | 0 | 41 ms | ok |
| Przejdź przez zgodę na akcję nieodwracalną | gateway | 43838 | 4710 | 48548 | 17 | 0 | 170 ms | ok |
| Przejdź przez zgodę na akcję nieodwracalną | coding | 190712 | 1738 | 192450 | 9 | 0 | 49 ms | ok |
| Przejdź przez zgodę na akcję nieodwracalną | full | 1797329 | 1724 | 1799053 | 9 | 0 | 52 ms | ok |

## Per-step measured tokens

| Task | Profile | Step | Tool | Input | Output | Time | OK |
| --- | --- | ---: | --- | ---: | ---: | ---: | --- |
| fix-bug | gateway | 1 | search:tool_search | 2569 | 182 | 149 ms | ok |
| fix-bug | gateway | 2 | describe:tool_describe | 2562 | 738 | 5 ms | ok |
| fix-bug | gateway | 3 | dispatch:tool_dispatch | 2582 | 360 | 14 ms | ok |
| fix-bug | gateway | 4 | search:tool_search | 2570 | 179 | 33 ms | ok |
| fix-bug | gateway | 5 | describe:tool_describe | 2563 | 912 | 4 ms | ok |
| fix-bug | gateway | 6 | dispatch:tool_dispatch | 2583 | 170 | 9 ms | ok |
| fix-bug | gateway | 7 | search:tool_search | 2568 | 181 | 22 ms | ok |
| fix-bug | gateway | 8 | describe:tool_describe | 2562 | 867 | 4 ms | ok |
| fix-bug | gateway | 9 | dispatch:tool_dispatch | 2581 | 263 | 9 ms | ok |
| fix-bug | gateway | 10 | search:tool_search | 2570 | 225 | 21 ms | ok |
| fix-bug | gateway | 11 | describe:tool_describe | 2563 | 374 | 3 ms | ok |
| fix-bug | gateway | 12 | dispatch:tool_dispatch | 2577 | 258 | 12 ms | ok |
| fix-bug | gateway | 13 | search:tool_search | 2569 | 183 | 22 ms | ok |
| fix-bug | gateway | 14 | describe:tool_describe | 2562 | 800 | 3 ms | ok |
| fix-bug | gateway | 15 | dispatch:tool_dispatch | 2597 | 40 | 8 ms | ok |
| fix-bug | gateway | 16 | dispatch:tool_dispatch | 2581 | 276 | 8 ms | ok |
| fix-bug | gateway | 17 | search:tool_search | 2569 | 185 | 21 ms | ok |
| fix-bug | gateway | 18 | describe:tool_describe | 2562 | 944 | 3 ms | ok |
| fix-bug | gateway | 19 | dispatch:tool_dispatch | 2581 | 427 | 163 ms | ok |
| fix-bug | gateway | 20 | search:tool_search | 2567 | 175 | 26 ms | ok |
| fix-bug | gateway | 21 | describe:tool_describe | 2562 | 854 | 7 ms | ok |
| fix-bug | gateway | 22 | dispatch:tool_dispatch | 2606 | 296 | 11 ms | ok |
| fix-bug | coding | 1 | fs_list | 21182 | 364 | 6 ms | ok |
| fix-bug | coding | 2 | fs_grep | 21181 | 171 | 7 ms | ok |
| fix-bug | coding | 3 | fs_read | 21180 | 263 | 5 ms | ok |
| fix-bug | coding | 4 | test_detect | 21175 | 254 | 5 ms | ok |
| fix-bug | coding | 5 | fs_edit | 21196 | 40 | 8 ms | ok |
| fix-bug | coding | 6 | fs_read | 21180 | 282 | 5 ms | ok |
| fix-bug | coding | 7 | test_run | 21181 | 426 | 126 ms | ok |
| fix-bug | coding | 8 | memory_set | 21206 | 296 | 5 ms | ok |
| fix-bug | full | 1 | fs_list | 199695 | 365 | 4 ms | ok |
| fix-bug | full | 2 | fs_grep | 199694 | 174 | 5 ms | ok |
| fix-bug | full | 3 | fs_read | 199693 | 260 | 4 ms | ok |
| fix-bug | full | 4 | test_detect | 199688 | 256 | 5 ms | ok |
| fix-bug | full | 5 | fs_edit | 199709 | 39 | 5 ms | ok |
| fix-bug | full | 6 | fs_read | 199693 | 276 | 5 ms | ok |
| fix-bug | full | 7 | test_run | 199694 | 425 | 191 ms | ok |
| fix-bug | full | 8 | memory_set | 199719 | 294 | 6 ms | ok |
| repair-install | gateway | 1 | search:tool_search | 2568 | 180 | 26 ms | ok |
| repair-install | gateway | 2 | describe:tool_describe | 2563 | 200 | 2 ms | ok |
| repair-install | gateway | 3 | dispatch:tool_dispatch | 2566 | 9250 | 36 ms | ok |
| repair-install | gateway | 4 | search:tool_search | 2569 | 365 | 21 ms | ok |
| repair-install | gateway | 5 | describe:tool_describe | 2562 | 478 | 3 ms | ok |
| repair-install | gateway | 6 | dispatch:tool_dispatch | 2565 | 689 | 135 ms | ok |
| repair-install | gateway | 7 | search:tool_search | 2569 | 182 | 21 ms | ok |
| repair-install | gateway | 8 | describe:tool_describe | 2562 | 738 | 3 ms | ok |
| repair-install | gateway | 9 | dispatch:tool_dispatch | 2578 | 126 | 7 ms | ok |
| repair-install | gateway | 10 | search:tool_search | 2569 | 230 | 26 ms | ok |
| repair-install | gateway | 11 | describe:tool_describe | 2562 | 564 | 3 ms | ok |
| repair-install | gateway | 12 | dispatch:tool_dispatch | 2593 | 40 | 6 ms | ok |
| repair-install | gateway | 13 | search:tool_search | 2568 | 181 | 18 ms | ok |
| repair-install | gateway | 14 | describe:tool_describe | 2562 | 867 | 3 ms | ok |
| repair-install | gateway | 15 | dispatch:tool_dispatch | 2582 | 267 | 7 ms | ok |
| repair-install | gateway | 16 | dispatch:tool_dispatch | 2565 | 689 | 117 ms | ok |
| repair-install | gateway | 17 | search:tool_search | 2567 | 175 | 20 ms | ok |
| repair-install | gateway | 18 | describe:tool_describe | 2562 | 854 | 3 ms | ok |
| repair-install | gateway | 19 | dispatch:tool_dispatch | 2598 | 290 | 7 ms | ok |
| repair-install | gateway | 20 | search:tool_search | 2568 | 179 | 20 ms | ok |
| repair-install | gateway | 21 | describe:tool_describe | 2562 | 345 | 3 ms | ok |
| repair-install | gateway | 22 | dispatch:tool_dispatch | 2586 | 212 | 7 ms | ok |
| repair-install | coding | 1 | env_overview | 21164 | 9289 | 20 ms | ok |
| repair-install | coding | 2 | env_check | 21164 | 689 | 119 ms | ok |
| repair-install | coding | 3 | fs_list | 21178 | 128 | 5 ms | ok |
| repair-install | coding | 4 | fs_write | 21192 | 40 | 4 ms | ok |
| repair-install | coding | 5 | fs_read | 21181 | 267 | 3 ms | ok |
| repair-install | coding | 6 | env_check | 21164 | 689 | 117 ms | ok |
| repair-install | coding | 7 | memory_set | 21198 | 288 | 7 ms | ok |
| repair-install | coding | 8 | memory_get | 21185 | 210 | 3 ms | ok |
| repair-install | full | 1 | env_overview | 199678 | 9327 | 19 ms | ok |
| repair-install | full | 2 | env_check | 199678 | 689 | 126 ms | ok |
| repair-install | full | 3 | fs_list | 199691 | 125 | 3 ms | ok |
| repair-install | full | 4 | fs_write | 199705 | 39 | 3 ms | ok |
| repair-install | full | 5 | fs_read | 199694 | 268 | 4 ms | ok |
| repair-install | full | 6 | env_check | 199678 | 689 | 122 ms | ok |
| repair-install | full | 7 | memory_set | 199711 | 286 | 6 ms | ok |
| repair-install | full | 8 | memory_get | 199698 | 210 | 2 ms | ok |
| rescue-memory | gateway | 1 | search:tool_search | 2568 | 178 | 20 ms | ok |
| rescue-memory | gateway | 2 | describe:tool_describe | 2562 | 729 | 3 ms | ok |
| rescue-memory | gateway | 3 | dispatch:tool_dispatch | 2589 | 296 | 10 ms | ok |
| rescue-memory | gateway | 4 | search:tool_search | 2568 | 179 | 31 ms | ok |
| rescue-memory | gateway | 5 | describe:tool_describe | 2562 | 345 | 2 ms | ok |
| rescue-memory | gateway | 6 | dispatch:tool_dispatch | 2589 | 239 | 6 ms | ok |
| rescue-memory | gateway | 7 | search:tool_search | 2567 | 172 | 19 ms | ok |
| rescue-memory | gateway | 8 | describe:tool_describe | 2562 | 903 | 3 ms | ok |
| rescue-memory | gateway | 9 | dispatch:tool_dispatch | 2574 | 340 | 94 ms | ok |
| rescue-memory | gateway | 10 | search:tool_search | 2567 | 175 | 19 ms | ok |
| rescue-memory | gateway | 11 | describe:tool_describe | 2562 | 854 | 3 ms | ok |
| rescue-memory | gateway | 12 | dispatch:tool_dispatch | 2620 | 335 | 9 ms | ok |
| rescue-memory | gateway | 13 | dispatch:tool_dispatch | 2590 | 249 | 4 ms | ok |
| rescue-memory | gateway | 14 | dispatch:tool_dispatch | 2576 | 502 | 88 ms | ok |
| rescue-memory | gateway | 15 | dispatch:tool_dispatch | 2590 | 299 | 8 ms | ok |
| rescue-memory | gateway | 16 | search:tool_search | 2569 | 230 | 21 ms | ok |
| rescue-memory | gateway | 17 | describe:tool_describe | 2562 | 564 | 3 ms | ok |
| rescue-memory | gateway | 18 | dispatch:tool_dispatch | 2597 | 41 | 6 ms | ok |
| rescue-memory | coding | 1 | memory_list | 21189 | 296 | 6 ms | ok |
| rescue-memory | coding | 2 | memory_get | 21188 | 241 | 3 ms | ok |
| rescue-memory | coding | 3 | memory_search | 21174 | 661 | 5 ms | ok |
| rescue-memory | coding | 4 | memory_set | 21220 | 335 | 6 ms | ok |
| rescue-memory | coding | 5 | memory_get | 21189 | 249 | 2 ms | ok |
| rescue-memory | coding | 6 | memory_search | 21176 | 823 | 6 ms | ok |
| rescue-memory | coding | 7 | memory_list | 21190 | 299 | 4 ms | ok |
| rescue-memory | coding | 8 | fs_write | 21196 | 41 | 5 ms | ok |
| rescue-memory | full | 1 | memory_list | 199702 | 293 | 9 ms | ok |
| rescue-memory | full | 2 | memory_get | 199701 | 238 | 3 ms | ok |
| rescue-memory | full | 3 | memory_search | 199688 | 979 | 6 ms | ok |
| rescue-memory | full | 4 | memory_set | 199733 | 331 | 7 ms | ok |
| rescue-memory | full | 5 | memory_get | 199702 | 247 | 3 ms | ok |
| rescue-memory | full | 6 | memory_search | 199690 | 1138 | 6 ms | ok |
| rescue-memory | full | 7 | memory_list | 199703 | 296 | 6 ms | ok |
| rescue-memory | full | 8 | fs_write | 199709 | 40 | 4 ms | ok |
| two-source-report | gateway | 1 | search:tool_search | 2568 | 178 | 20 ms | ok |
| two-source-report | gateway | 2 | describe:tool_describe | 2562 | 729 | 3 ms | ok |
| two-source-report | gateway | 3 | dispatch:tool_dispatch | 2590 | 405 | 11 ms | ok |
| two-source-report | gateway | 4 | search:tool_search | 2568 | 179 | 18 ms | ok |
| two-source-report | gateway | 5 | describe:tool_describe | 2562 | 345 | 3 ms | ok |
| two-source-report | gateway | 6 | dispatch:tool_dispatch | 2589 | 206 | 6 ms | ok |
| two-source-report | gateway | 7 | dispatch:tool_dispatch | 2589 | 208 | 4 ms | ok |
| two-source-report | gateway | 8 | search:tool_search | 2569 | 230 | 19 ms | ok |
| two-source-report | gateway | 9 | describe:tool_describe | 2562 | 564 | 3 ms | ok |
| two-source-report | gateway | 10 | dispatch:tool_dispatch | 2630 | 39 | 7 ms | ok |
| two-source-report | gateway | 11 | search:tool_search | 2568 | 181 | 16 ms | ok |
| two-source-report | gateway | 12 | describe:tool_describe | 2562 | 867 | 3 ms | ok |
| two-source-report | gateway | 13 | dispatch:tool_dispatch | 2581 | 302 | 7 ms | ok |
| two-source-report | gateway | 14 | search:tool_search | 2567 | 175 | 19 ms | ok |
| two-source-report | gateway | 15 | describe:tool_describe | 2562 | 854 | 3 ms | ok |
| two-source-report | gateway | 16 | dispatch:tool_dispatch | 2610 | 306 | 10 ms | ok |
| two-source-report | gateway | 17 | dispatch:tool_dispatch | 2588 | 224 | 5 ms | ok |
| two-source-report | gateway | 18 | search:tool_search | 2569 | 182 | 18 ms | ok |
| two-source-report | gateway | 19 | describe:tool_describe | 2562 | 738 | 3 ms | ok |
| two-source-report | gateway | 20 | dispatch:tool_dispatch | 2580 | 175 | 6 ms | ok |
| two-source-report | coding | 1 | memory_list | 21190 | 405 | 6 ms | ok |
| two-source-report | coding | 2 | memory_get | 21188 | 207 | 2 ms | ok |
| two-source-report | coding | 3 | memory_get | 21188 | 207 | 2 ms | ok |
| two-source-report | coding | 4 | fs_write | 21229 | 39 | 4 ms | ok |
| two-source-report | coding | 5 | fs_read | 21180 | 297 | 3 ms | ok |
| two-source-report | coding | 6 | memory_set | 21210 | 306 | 7 ms | ok |
| two-source-report | coding | 7 | memory_get | 21187 | 224 | 3 ms | ok |
| two-source-report | coding | 8 | fs_list | 21180 | 175 | 3 ms | ok |
| two-source-report | full | 1 | memory_list | 199703 | 399 | 6 ms | ok |
| two-source-report | full | 2 | memory_get | 199701 | 206 | 3 ms | ok |
| two-source-report | full | 3 | memory_get | 199701 | 208 | 3 ms | ok |
| two-source-report | full | 4 | fs_write | 199742 | 38 | 4 ms | ok |
| two-source-report | full | 5 | fs_read | 199693 | 296 | 4 ms | ok |
| two-source-report | full | 6 | memory_set | 199723 | 302 | 16 ms | ok |
| two-source-report | full | 7 | memory_get | 199700 | 222 | 2 ms | ok |
| two-source-report | full | 8 | fs_list | 199693 | 174 | 3 ms | ok |
| consent-action | gateway | 1 | search:tool_search | 2567 | 175 | 28 ms | ok |
| consent-action | gateway | 2 | describe:tool_describe | 2562 | 854 | 2 ms | ok |
| consent-action | gateway | 3 | dispatch:tool_dispatch | 2598 | 293 | 10 ms | ok |
| consent-action | gateway | 4 | search:tool_search | 2568 | 179 | 18 ms | ok |
| consent-action | gateway | 5 | describe:tool_describe | 2562 | 345 | 4 ms | ok |
| consent-action | gateway | 6 | dispatch:tool_dispatch | 2588 | 211 | 6 ms | ok |
| consent-action | gateway | 7 | search:tool_search | 2568 | 178 | 20 ms | ok |
| consent-action | gateway | 8 | describe:tool_describe | 2562 | 729 | 3 ms | ok |
| consent-action | gateway | 9 | dispatch:tool_dispatch | 2589 | 293 | 9 ms | ok |
| consent-action | gateway | 10 | search:tool_search | 2568 | 176 | 18 ms | ok |
| consent-action | gateway | 11 | describe:tool_describe | 2562 | 343 | 3 ms | ok |
| consent-action | gateway | 12 | dispatch:tool_dispatch | 2588 | 180 | 8 ms | error |
| consent-action | gateway | 13 | dispatch:tool_dispatch | 2588 | 101 | 8 ms | error |
| consent-action | gateway | 14 | dispatch:tool_dispatch | 2588 | 38 | 8 ms | ok |
| consent-action | gateway | 15 | dispatch:tool_dispatch | 2588 | 97 | 5 ms | error |
| consent-action | gateway | 16 | dispatch:tool_dispatch | 2603 | 301 | 13 ms | ok |
| consent-action | gateway | 17 | dispatch:tool_dispatch | 2589 | 217 | 7 ms | ok |
| consent-action | coding | 1 | memory_set | 21197 | 293 | 10 ms | ok |
| consent-action | coding | 2 | memory_get | 21187 | 211 | 4 ms | ok |
| consent-action | coding | 3 | memory_list | 21189 | 293 | 6 ms | ok |
| consent-action | coding | 4 | memory_delete | 21187 | 180 | 2 ms | error |
| consent-action | coding | 5 | memory_delete | 21187 | 104 | 5 ms | error |
| consent-action | coding | 6 | memory_delete | 21187 | 38 | 6 ms | ok |
| consent-action | coding | 7 | memory_get | 21187 | 97 | 5 ms | error |
| consent-action | coding | 8 | memory_set | 21203 | 303 | 8 ms | ok |
| consent-action | coding | 9 | memory_get | 21188 | 219 | 3 ms | ok |
| consent-action | full | 1 | memory_set | 199710 | 291 | 11 ms | ok |
| consent-action | full | 2 | memory_get | 199700 | 211 | 3 ms | ok |
| consent-action | full | 3 | memory_list | 199702 | 290 | 12 ms | ok |
| consent-action | full | 4 | memory_delete | 199700 | 180 | 4 ms | error |
| consent-action | full | 5 | memory_delete | 199700 | 107 | 4 ms | error |
| consent-action | full | 6 | memory_delete | 199700 | 37 | 6 ms | ok |
| consent-action | full | 7 | memory_get | 199700 | 96 | 3 ms | error |
| consent-action | full | 8 | memory_set | 199716 | 297 | 7 ms | ok |
| consent-action | full | 9 | memory_get | 199701 | 215 | 2 ms | ok |

