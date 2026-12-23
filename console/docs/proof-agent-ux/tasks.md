# Task cost evaluation (R15)

Five realistic tasks, 6-12 steps each, run against the real server in three profiles. Every token number comes from the server trace: `tools/list` results are measured into custom trace events, and `tools/call` events measure arguments and response content with `tokensMeasured: true`. The tokenizer is `gpt-tokenizer` r50k_base (lazy-loaded lighter BPE route; version in `tasks.json`).

Compared with R14: R14 counted `o200k_base` in this script on raw JSON-RPC/HTTP bodies. R15 uses the lighter `r50k_base` in the server, takes the schema from the server `tools/list` trace, input from measured arguments (without the JSON-RPC envelope), and output from measured response content (without the HTTP/JSON-RPC envelope). Those three differences explain the change in every row.

R15 vs R14 average total tokens per task: gateway 58,355 → 59,865 (+2.6%); coding 159,118 → 177,788 (+11.7%); full 1,353,728 → 1,641,650 (+21.3%).

| Task | Profile | Input tokens | Output tokens | Total tokens | Calls | Redundant | Time | Result |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | --- |
| Znajdź plik i popraw błąd | gateway | 56606 | 8888 | 65494 | 22 | 0 | 579 ms | ok |
| Znajdź plik i popraw błąd | coding | 169481 | 2098 | 171579 | 8 | 0 | 195 ms | ok |
| Znajdź plik i popraw błąd | full | 1597521 | 2080 | 1599601 | 8 | 0 | 241 ms | ok |
| Sprawdź stan instalacji i napraw | gateway | 56546 | 17097 | 73643 | 22 | 0 | 657 ms | ok |
| Sprawdź stan instalacji i napraw | coding | 169426 | 11604 | 181030 | 8 | 0 | 309 ms | ok |
| Sprawdź stan instalacji i napraw | full | 1597469 | 11629 | 1609098 | 8 | 0 | 304 ms | ok |
| Uratuj pamięć i sprawdź jakość | gateway | 46374 | 6631 | 53005 | 18 | 0 | 375 ms | ok |
| Uratuj pamięć i sprawdź jakość | coding | 169522 | 2943 | 172465 | 8 | 0 | 48 ms | ok |
| Uratuj pamięć i sprawdź jakość | full | 1597564 | 3568 | 1601132 | 8 | 0 | 40 ms | ok |
| Przygotuj raport z dwóch źródeł | gateway | 51538 | 7086 | 58624 | 20 | 0 | 213 ms | ok |
| Przygotuj raport z dwóch źródeł | coding | 169552 | 1859 | 171411 | 8 | 0 | 35 ms | ok |
| Przygotuj raport z dwóch źródeł | full | 1597592 | 1841 | 1599433 | 8 | 0 | 33 ms | ok |
| Przejdź przez zgodę na akcję nieodwracalną | gateway | 43838 | 4719 | 48557 | 17 | 0 | 205 ms | ok |
| Przejdź przez zgodę na akcję nieodwracalną | coding | 190712 | 1742 | 192454 | 9 | 0 | 49 ms | ok |
| Przejdź przez zgodę na akcję nieodwracalną | full | 1797257 | 1730 | 1798987 | 9 | 0 | 52 ms | ok |

## Per-step measured tokens

| Task | Profile | Step | Tool | Input | Output | Time | OK |
| --- | --- | ---: | --- | ---: | ---: | ---: | --- |
| fix-bug | gateway | 1 | search:tool_search | 2569 | 182 | 142 ms | ok |
| fix-bug | gateway | 2 | describe:tool_describe | 2562 | 738 | 5 ms | ok |
| fix-bug | gateway | 3 | dispatch:tool_dispatch | 2582 | 360 | 10 ms | ok |
| fix-bug | gateway | 4 | search:tool_search | 2570 | 179 | 27 ms | ok |
| fix-bug | gateway | 5 | describe:tool_describe | 2563 | 912 | 4 ms | ok |
| fix-bug | gateway | 6 | dispatch:tool_dispatch | 2583 | 170 | 12 ms | ok |
| fix-bug | gateway | 7 | search:tool_search | 2568 | 181 | 18 ms | ok |
| fix-bug | gateway | 8 | describe:tool_describe | 2562 | 867 | 3 ms | ok |
| fix-bug | gateway | 9 | dispatch:tool_dispatch | 2581 | 263 | 10 ms | ok |
| fix-bug | gateway | 10 | search:tool_search | 2570 | 225 | 23 ms | ok |
| fix-bug | gateway | 11 | describe:tool_describe | 2563 | 374 | 4 ms | ok |
| fix-bug | gateway | 12 | dispatch:tool_dispatch | 2577 | 255 | 12 ms | ok |
| fix-bug | gateway | 13 | search:tool_search | 2569 | 183 | 21 ms | ok |
| fix-bug | gateway | 14 | describe:tool_describe | 2562 | 800 | 4 ms | ok |
| fix-bug | gateway | 15 | dispatch:tool_dispatch | 2597 | 40 | 8 ms | ok |
| fix-bug | gateway | 16 | dispatch:tool_dispatch | 2581 | 276 | 8 ms | ok |
| fix-bug | gateway | 17 | search:tool_search | 2569 | 185 | 20 ms | ok |
| fix-bug | gateway | 18 | describe:tool_describe | 2562 | 944 | 4 ms | ok |
| fix-bug | gateway | 19 | dispatch:tool_dispatch | 2581 | 427 | 188 ms | ok |
| fix-bug | gateway | 20 | search:tool_search | 2567 | 175 | 37 ms | ok |
| fix-bug | gateway | 21 | describe:tool_describe | 2562 | 854 | 4 ms | ok |
| fix-bug | gateway | 22 | dispatch:tool_dispatch | 2606 | 298 | 15 ms | ok |
| fix-bug | coding | 1 | fs_list | 21182 | 364 | 6 ms | ok |
| fix-bug | coding | 2 | fs_grep | 21181 | 171 | 11 ms | ok |
| fix-bug | coding | 3 | fs_read | 21180 | 263 | 5 ms | ok |
| fix-bug | coding | 4 | test_detect | 21175 | 257 | 7 ms | ok |
| fix-bug | coding | 5 | fs_edit | 21196 | 40 | 4 ms | ok |
| fix-bug | coding | 6 | fs_read | 21180 | 282 | 3 ms | ok |
| fix-bug | coding | 7 | test_run | 21181 | 425 | 153 ms | ok |
| fix-bug | coding | 8 | memory_set | 21206 | 296 | 6 ms | ok |
| fix-bug | full | 1 | fs_list | 199687 | 365 | 7 ms | ok |
| fix-bug | full | 2 | fs_grep | 199686 | 174 | 8 ms | ok |
| fix-bug | full | 3 | fs_read | 199685 | 260 | 4 ms | ok |
| fix-bug | full | 4 | test_detect | 199680 | 254 | 6 ms | ok |
| fix-bug | full | 5 | fs_edit | 199701 | 39 | 4 ms | ok |
| fix-bug | full | 6 | fs_read | 199685 | 276 | 4 ms | ok |
| fix-bug | full | 7 | test_run | 199686 | 420 | 202 ms | ok |
| fix-bug | full | 8 | memory_set | 199711 | 292 | 6 ms | ok |
| repair-install | gateway | 1 | search:tool_search | 2568 | 180 | 26 ms | ok |
| repair-install | gateway | 2 | describe:tool_describe | 2563 | 200 | 3 ms | ok |
| repair-install | gateway | 3 | dispatch:tool_dispatch | 2566 | 9250 | 36 ms | ok |
| repair-install | gateway | 4 | search:tool_search | 2569 | 365 | 23 ms | ok |
| repair-install | gateway | 5 | describe:tool_describe | 2562 | 478 | 4 ms | ok |
| repair-install | gateway | 6 | dispatch:tool_dispatch | 2565 | 689 | 151 ms | ok |
| repair-install | gateway | 7 | search:tool_search | 2569 | 182 | 41 ms | ok |
| repair-install | gateway | 8 | describe:tool_describe | 2562 | 738 | 91 ms | ok |
| repair-install | gateway | 9 | dispatch:tool_dispatch | 2578 | 126 | 8 ms | ok |
| repair-install | gateway | 10 | search:tool_search | 2569 | 230 | 28 ms | ok |
| repair-install | gateway | 11 | describe:tool_describe | 2562 | 564 | 3 ms | ok |
| repair-install | gateway | 12 | dispatch:tool_dispatch | 2593 | 40 | 9 ms | ok |
| repair-install | gateway | 13 | search:tool_search | 2568 | 181 | 19 ms | ok |
| repair-install | gateway | 14 | describe:tool_describe | 2562 | 867 | 5 ms | ok |
| repair-install | gateway | 15 | dispatch:tool_dispatch | 2582 | 267 | 7 ms | ok |
| repair-install | gateway | 16 | dispatch:tool_dispatch | 2565 | 689 | 129 ms | ok |
| repair-install | gateway | 17 | search:tool_search | 2567 | 175 | 26 ms | ok |
| repair-install | gateway | 18 | describe:tool_describe | 2562 | 854 | 4 ms | ok |
| repair-install | gateway | 19 | dispatch:tool_dispatch | 2598 | 288 | 13 ms | ok |
| repair-install | gateway | 20 | search:tool_search | 2568 | 179 | 22 ms | ok |
| repair-install | gateway | 21 | describe:tool_describe | 2562 | 345 | 3 ms | ok |
| repair-install | gateway | 22 | dispatch:tool_dispatch | 2586 | 210 | 6 ms | ok |
| repair-install | coding | 1 | env_overview | 21164 | 9289 | 20 ms | ok |
| repair-install | coding | 2 | env_check | 21164 | 689 | 145 ms | ok |
| repair-install | coding | 3 | fs_list | 21178 | 128 | 3 ms | ok |
| repair-install | coding | 4 | fs_write | 21192 | 40 | 5 ms | ok |
| repair-install | coding | 5 | fs_read | 21181 | 267 | 5 ms | ok |
| repair-install | coding | 6 | env_check | 21164 | 689 | 122 ms | ok |
| repair-install | coding | 7 | memory_set | 21198 | 290 | 5 ms | ok |
| repair-install | coding | 8 | memory_get | 21185 | 212 | 4 ms | ok |
| repair-install | full | 1 | env_overview | 199670 | 9327 | 20 ms | ok |
| repair-install | full | 2 | env_check | 199670 | 689 | 145 ms | ok |
| repair-install | full | 3 | fs_list | 199683 | 125 | 3 ms | ok |
| repair-install | full | 4 | fs_write | 199697 | 39 | 4 ms | ok |
| repair-install | full | 5 | fs_read | 199686 | 268 | 4 ms | ok |
| repair-install | full | 6 | env_check | 199670 | 689 | 120 ms | ok |
| repair-install | full | 7 | memory_set | 199703 | 284 | 5 ms | ok |
| repair-install | full | 8 | memory_get | 199690 | 208 | 3 ms | ok |
| rescue-memory | gateway | 1 | search:tool_search | 2568 | 178 | 21 ms | ok |
| rescue-memory | gateway | 2 | describe:tool_describe | 2562 | 729 | 3 ms | ok |
| rescue-memory | gateway | 3 | dispatch:tool_dispatch | 2589 | 296 | 8 ms | ok |
| rescue-memory | gateway | 4 | search:tool_search | 2568 | 179 | 25 ms | ok |
| rescue-memory | gateway | 5 | describe:tool_describe | 2562 | 345 | 3 ms | ok |
| rescue-memory | gateway | 6 | dispatch:tool_dispatch | 2589 | 240 | 6 ms | ok |
| rescue-memory | gateway | 7 | search:tool_search | 2567 | 172 | 20 ms | ok |
| rescue-memory | gateway | 8 | describe:tool_describe | 2562 | 903 | 3 ms | ok |
| rescue-memory | gateway | 9 | dispatch:tool_dispatch | 2574 | 340 | 110 ms | ok |
| rescue-memory | gateway | 10 | search:tool_search | 2567 | 175 | 26 ms | ok |
| rescue-memory | gateway | 11 | describe:tool_describe | 2562 | 854 | 3 ms | ok |
| rescue-memory | gateway | 12 | dispatch:tool_dispatch | 2620 | 335 | 8 ms | ok |
| rescue-memory | gateway | 13 | dispatch:tool_dispatch | 2590 | 249 | 5 ms | ok |
| rescue-memory | gateway | 14 | dispatch:tool_dispatch | 2576 | 502 | 97 ms | ok |
| rescue-memory | gateway | 15 | dispatch:tool_dispatch | 2590 | 299 | 8 ms | ok |
| rescue-memory | gateway | 16 | search:tool_search | 2569 | 230 | 21 ms | ok |
| rescue-memory | gateway | 17 | describe:tool_describe | 2562 | 564 | 2 ms | ok |
| rescue-memory | gateway | 18 | dispatch:tool_dispatch | 2597 | 41 | 6 ms | ok |
| rescue-memory | coding | 1 | memory_list | 21189 | 296 | 13 ms | ok |
| rescue-memory | coding | 2 | memory_get | 21188 | 239 | 2 ms | ok |
| rescue-memory | coding | 3 | memory_search | 21174 | 661 | 5 ms | ok |
| rescue-memory | coding | 4 | memory_set | 21220 | 335 | 8 ms | ok |
| rescue-memory | coding | 5 | memory_get | 21189 | 249 | 3 ms | ok |
| rescue-memory | coding | 6 | memory_search | 21176 | 823 | 5 ms | ok |
| rescue-memory | coding | 7 | memory_list | 21190 | 299 | 4 ms | ok |
| rescue-memory | coding | 8 | fs_write | 21196 | 41 | 8 ms | ok |
| rescue-memory | full | 1 | memory_list | 199694 | 293 | 5 ms | ok |
| rescue-memory | full | 2 | memory_get | 199693 | 240 | 3 ms | ok |
| rescue-memory | full | 3 | memory_search | 199680 | 979 | 6 ms | ok |
| rescue-memory | full | 4 | memory_set | 199725 | 333 | 6 ms | ok |
| rescue-memory | full | 5 | memory_get | 199694 | 249 | 3 ms | ok |
| rescue-memory | full | 6 | memory_search | 199682 | 1138 | 8 ms | ok |
| rescue-memory | full | 7 | memory_list | 199695 | 296 | 5 ms | ok |
| rescue-memory | full | 8 | fs_write | 199701 | 40 | 4 ms | ok |
| two-source-report | gateway | 1 | search:tool_search | 2568 | 178 | 22 ms | ok |
| two-source-report | gateway | 2 | describe:tool_describe | 2562 | 729 | 7 ms | ok |
| two-source-report | gateway | 3 | dispatch:tool_dispatch | 2590 | 405 | 11 ms | ok |
| two-source-report | gateway | 4 | search:tool_search | 2568 | 179 | 19 ms | ok |
| two-source-report | gateway | 5 | describe:tool_describe | 2562 | 345 | 2 ms | ok |
| two-source-report | gateway | 6 | dispatch:tool_dispatch | 2589 | 206 | 7 ms | ok |
| two-source-report | gateway | 7 | dispatch:tool_dispatch | 2589 | 207 | 6 ms | ok |
| two-source-report | gateway | 8 | search:tool_search | 2569 | 230 | 19 ms | ok |
| two-source-report | gateway | 9 | describe:tool_describe | 2562 | 564 | 3 ms | ok |
| two-source-report | gateway | 10 | dispatch:tool_dispatch | 2630 | 39 | 7 ms | ok |
| two-source-report | gateway | 11 | search:tool_search | 2568 | 181 | 16 ms | ok |
| two-source-report | gateway | 12 | describe:tool_describe | 2562 | 867 | 3 ms | ok |
| two-source-report | gateway | 13 | dispatch:tool_dispatch | 2581 | 302 | 7 ms | ok |
| two-source-report | gateway | 14 | search:tool_search | 2567 | 175 | 20 ms | ok |
| two-source-report | gateway | 15 | describe:tool_describe | 2562 | 854 | 3 ms | ok |
| two-source-report | gateway | 16 | dispatch:tool_dispatch | 2610 | 306 | 11 ms | ok |
| two-source-report | gateway | 17 | dispatch:tool_dispatch | 2588 | 224 | 5 ms | ok |
| two-source-report | gateway | 18 | search:tool_search | 2569 | 182 | 34 ms | ok |
| two-source-report | gateway | 19 | describe:tool_describe | 2562 | 738 | 3 ms | ok |
| two-source-report | gateway | 20 | dispatch:tool_dispatch | 2580 | 175 | 8 ms | ok |
| two-source-report | coding | 1 | memory_list | 21190 | 405 | 6 ms | ok |
| two-source-report | coding | 2 | memory_get | 21188 | 205 | 3 ms | ok |
| two-source-report | coding | 3 | memory_get | 21188 | 208 | 3 ms | ok |
| two-source-report | coding | 4 | fs_write | 21229 | 39 | 4 ms | ok |
| two-source-report | coding | 5 | fs_read | 21180 | 297 | 4 ms | ok |
| two-source-report | coding | 6 | memory_set | 21210 | 306 | 7 ms | ok |
| two-source-report | coding | 7 | memory_get | 21187 | 224 | 3 ms | ok |
| two-source-report | coding | 8 | fs_list | 21180 | 175 | 5 ms | ok |
| two-source-report | full | 1 | memory_list | 199695 | 399 | 7 ms | ok |
| two-source-report | full | 2 | memory_get | 199693 | 204 | 2 ms | ok |
| two-source-report | full | 3 | memory_get | 199693 | 206 | 2 ms | ok |
| two-source-report | full | 4 | fs_write | 199734 | 38 | 3 ms | ok |
| two-source-report | full | 5 | fs_read | 199685 | 296 | 4 ms | ok |
| two-source-report | full | 6 | memory_set | 199715 | 302 | 9 ms | ok |
| two-source-report | full | 7 | memory_get | 199692 | 222 | 3 ms | ok |
| two-source-report | full | 8 | fs_list | 199685 | 174 | 3 ms | ok |
| consent-action | gateway | 1 | search:tool_search | 2567 | 175 | 30 ms | ok |
| consent-action | gateway | 2 | describe:tool_describe | 2562 | 854 | 3 ms | ok |
| consent-action | gateway | 3 | dispatch:tool_dispatch | 2598 | 295 | 14 ms | ok |
| consent-action | gateway | 4 | search:tool_search | 2568 | 179 | 34 ms | ok |
| consent-action | gateway | 5 | describe:tool_describe | 2562 | 345 | 3 ms | ok |
| consent-action | gateway | 6 | dispatch:tool_dispatch | 2588 | 213 | 6 ms | ok |
| consent-action | gateway | 7 | search:tool_search | 2568 | 178 | 20 ms | ok |
| consent-action | gateway | 8 | describe:tool_describe | 2562 | 729 | 3 ms | ok |
| consent-action | gateway | 9 | dispatch:tool_dispatch | 2589 | 293 | 12 ms | ok |
| consent-action | gateway | 10 | search:tool_search | 2568 | 176 | 20 ms | ok |
| consent-action | gateway | 11 | describe:tool_describe | 2562 | 343 | 3 ms | ok |
| consent-action | gateway | 12 | dispatch:tool_dispatch | 2588 | 180 | 13 ms | error |
| consent-action | gateway | 13 | dispatch:tool_dispatch | 2588 | 106 | 10 ms | error |
| consent-action | gateway | 14 | dispatch:tool_dispatch | 2588 | 38 | 9 ms | ok |
| consent-action | gateway | 15 | dispatch:tool_dispatch | 2588 | 97 | 7 ms | error |
| consent-action | gateway | 16 | dispatch:tool_dispatch | 2603 | 301 | 12 ms | ok |
| consent-action | gateway | 17 | dispatch:tool_dispatch | 2589 | 217 | 6 ms | ok |
| consent-action | coding | 1 | memory_set | 21197 | 293 | 8 ms | ok |
| consent-action | coding | 2 | memory_get | 21187 | 211 | 3 ms | ok |
| consent-action | coding | 3 | memory_list | 21189 | 293 | 8 ms | ok |
| consent-action | coding | 4 | memory_delete | 21187 | 180 | 3 ms | error |
| consent-action | coding | 5 | memory_delete | 21187 | 108 | 5 ms | error |
| consent-action | coding | 6 | memory_delete | 21187 | 38 | 6 ms | ok |
| consent-action | coding | 7 | memory_get | 21187 | 97 | 3 ms | error |
| consent-action | coding | 8 | memory_set | 21203 | 303 | 9 ms | ok |
| consent-action | coding | 9 | memory_get | 21188 | 219 | 4 ms | ok |
| consent-action | full | 1 | memory_set | 199702 | 291 | 9 ms | ok |
| consent-action | full | 2 | memory_get | 199692 | 211 | 3 ms | ok |
| consent-action | full | 3 | memory_list | 199694 | 290 | 10 ms | ok |
| consent-action | full | 4 | memory_delete | 199692 | 180 | 2 ms | error |
| consent-action | full | 5 | memory_delete | 199692 | 109 | 6 ms | error |
| consent-action | full | 6 | memory_delete | 199692 | 37 | 5 ms | ok |
| consent-action | full | 7 | memory_get | 199692 | 96 | 3 ms | error |
| consent-action | full | 8 | memory_set | 199708 | 299 | 11 ms | ok |
| consent-action | full | 9 | memory_get | 199693 | 217 | 3 ms | ok |

