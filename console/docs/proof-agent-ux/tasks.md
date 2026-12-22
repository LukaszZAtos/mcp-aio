# Task cost evaluation (R15)

Five realistic tasks, 6-12 steps each, run against the real server in three profiles. Every token number comes from the server trace: `tools/list` results are measured into custom trace events, and `tools/call` events measure arguments and response content with `tokensMeasured: true`. The tokenizer is `gpt-tokenizer` r50k_base (lazy-loaded lighter BPE route; version in `tasks.json`).

Compared with R14: R14 counted `o200k_base` in this script on raw JSON-RPC/HTTP bodies. R15 uses the lighter `r50k_base` in the server, takes the schema from the server `tools/list` trace, input from measured arguments (without the JSON-RPC envelope), and output from measured response content (without the HTTP/JSON-RPC envelope). Those three differences explain the change in every row.

R15 vs R14 average total tokens per task: gateway 58,355 → 59,799 (+2.5%); coding 159,118 → 174,687 (+9.8%); full 1,353,728 → 1,612,222 (+19.1%).

| Task | Profile | Input tokens | Output tokens | Total tokens | Calls | Redundant | Time | Result |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | --- |
| Znajdź plik i popraw błąd | gateway | 56607 | 8884 | 65491 | 22 | 0 | 777 ms | ok |
| Znajdź plik i popraw błąd | coding | 166466 | 2090 | 168556 | 8 | 0 | 288 ms | ok |
| Znajdź plik i popraw błąd | full | 1568818 | 2079 | 1570897 | 8 | 0 | 283 ms | ok |
| Sprawdź stan instalacji i napraw | gateway | 56548 | 16701 | 73249 | 22 | 0 | 724 ms | ok |
| Sprawdź stan instalacji i napraw | coding | 166412 | 11482 | 177894 | 8 | 0 | 769 ms | ok |
| Sprawdź stan instalacji i napraw | full | 1568767 | 11508 | 1580275 | 8 | 0 | 493 ms | ok |
| Uratuj pamięć i sprawdź jakość | gateway | 46379 | 6650 | 53029 | 18 | 0 | 337 ms | ok |
| Uratuj pamięć i sprawdź jakość | coding | 166511 | 2975 | 169486 | 8 | 0 | 89 ms | ok |
| Uratuj pamięć i sprawdź jakość | full | 1568865 | 3606 | 1572471 | 8 | 0 | 78 ms | ok |
| Przygotuj raport z dwóch źródeł | gateway | 51543 | 7101 | 58644 | 20 | 0 | 258 ms | ok |
| Przygotuj raport z dwóch źródeł | coding | 166541 | 1869 | 168410 | 8 | 0 | 33 ms | ok |
| Przygotuj raport z dwóch źródeł | full | 1568893 | 1858 | 1570751 | 8 | 0 | 98 ms | ok |
| Przejdź przez zgodę na akcję nieodwracalną | gateway | 43847 | 4737 | 48584 | 17 | 0 | 258 ms | ok |
| Przejdź przez zgodę na akcję nieodwracalną | coding | 187328 | 1760 | 189088 | 9 | 0 | 71 ms | ok |
| Przejdź przez zgodę na akcję nieodwracalną | full | 1764974 | 1744 | 1766718 | 9 | 0 | 67 ms | ok |

## Per-step measured tokens

| Task | Profile | Step | Tool | Input | Output | Time | OK |
| --- | --- | ---: | --- | ---: | ---: | ---: | --- |
| fix-bug | gateway | 1 | search:tool_search | 2569 | 182 | 196 ms | ok |
| fix-bug | gateway | 2 | describe:tool_describe | 2562 | 738 | 5 ms | ok |
| fix-bug | gateway | 3 | dispatch:tool_dispatch | 2582 | 360 | 11 ms | ok |
| fix-bug | gateway | 4 | search:tool_search | 2570 | 179 | 53 ms | ok |
| fix-bug | gateway | 5 | describe:tool_describe | 2563 | 912 | 7 ms | ok |
| fix-bug | gateway | 6 | dispatch:tool_dispatch | 2583 | 170 | 20 ms | ok |
| fix-bug | gateway | 7 | search:tool_search | 2568 | 181 | 50 ms | ok |
| fix-bug | gateway | 8 | describe:tool_describe | 2562 | 867 | 4 ms | ok |
| fix-bug | gateway | 9 | dispatch:tool_dispatch | 2581 | 263 | 11 ms | ok |
| fix-bug | gateway | 10 | search:tool_search | 2570 | 225 | 26 ms | ok |
| fix-bug | gateway | 11 | describe:tool_describe | 2563 | 374 | 4 ms | ok |
| fix-bug | gateway | 12 | dispatch:tool_dispatch | 2577 | 247 | 14 ms | ok |
| fix-bug | gateway | 13 | search:tool_search | 2569 | 183 | 23 ms | ok |
| fix-bug | gateway | 14 | describe:tool_describe | 2562 | 800 | 3 ms | ok |
| fix-bug | gateway | 15 | dispatch:tool_dispatch | 2597 | 40 | 10 ms | ok |
| fix-bug | gateway | 16 | dispatch:tool_dispatch | 2581 | 276 | 6 ms | ok |
| fix-bug | gateway | 17 | search:tool_search | 2569 | 185 | 20 ms | ok |
| fix-bug | gateway | 18 | describe:tool_describe | 2562 | 944 | 3 ms | ok |
| fix-bug | gateway | 19 | dispatch:tool_dispatch | 2581 | 427 | 225 ms | ok |
| fix-bug | gateway | 20 | search:tool_search | 2567 | 175 | 40 ms | ok |
| fix-bug | gateway | 21 | describe:tool_describe | 2562 | 854 | 21 ms | ok |
| fix-bug | gateway | 22 | dispatch:tool_dispatch | 2607 | 302 | 25 ms | ok |
| fix-bug | coding | 1 | fs_list | 20805 | 364 | 5 ms | ok |
| fix-bug | coding | 2 | fs_grep | 20804 | 171 | 9 ms | ok |
| fix-bug | coding | 3 | fs_read | 20803 | 263 | 4 ms | ok |
| fix-bug | coding | 4 | test_detect | 20798 | 245 | 8 ms | ok |
| fix-bug | coding | 5 | fs_edit | 20819 | 40 | 8 ms | ok |
| fix-bug | coding | 6 | fs_read | 20803 | 282 | 9 ms | ok |
| fix-bug | coding | 7 | test_run | 20804 | 425 | 223 ms | ok |
| fix-bug | coding | 8 | memory_set | 20830 | 300 | 22 ms | ok |
| fix-bug | full | 1 | fs_list | 196099 | 365 | 14 ms | ok |
| fix-bug | full | 2 | fs_grep | 196098 | 174 | 31 ms | ok |
| fix-bug | full | 3 | fs_read | 196097 | 260 | 22 ms | ok |
| fix-bug | full | 4 | test_detect | 196092 | 244 | 28 ms | ok |
| fix-bug | full | 5 | fs_edit | 196113 | 39 | 12 ms | ok |
| fix-bug | full | 6 | fs_read | 196097 | 276 | 9 ms | ok |
| fix-bug | full | 7 | test_run | 196098 | 423 | 161 ms | ok |
| fix-bug | full | 8 | memory_set | 196124 | 298 | 6 ms | ok |
| repair-install | gateway | 1 | search:tool_search | 2568 | 180 | 45 ms | ok |
| repair-install | gateway | 2 | describe:tool_describe | 2563 | 200 | 8 ms | ok |
| repair-install | gateway | 3 | dispatch:tool_dispatch | 2566 | 9121 | 35 ms | ok |
| repair-install | gateway | 4 | search:tool_search | 2569 | 365 | 21 ms | ok |
| repair-install | gateway | 5 | describe:tool_describe | 2562 | 201 | 3 ms | ok |
| repair-install | gateway | 6 | dispatch:tool_dispatch | 2565 | 689 | 230 ms | ok |
| repair-install | gateway | 7 | search:tool_search | 2569 | 182 | 27 ms | ok |
| repair-install | gateway | 8 | describe:tool_describe | 2562 | 738 | 6 ms | ok |
| repair-install | gateway | 9 | dispatch:tool_dispatch | 2578 | 126 | 6 ms | ok |
| repair-install | gateway | 10 | search:tool_search | 2569 | 230 | 59 ms | ok |
| repair-install | gateway | 11 | describe:tool_describe | 2562 | 564 | 7 ms | ok |
| repair-install | gateway | 12 | dispatch:tool_dispatch | 2593 | 40 | 8 ms | ok |
| repair-install | gateway | 13 | search:tool_search | 2568 | 181 | 25 ms | ok |
| repair-install | gateway | 14 | describe:tool_describe | 2562 | 867 | 3 ms | ok |
| repair-install | gateway | 15 | dispatch:tool_dispatch | 2582 | 267 | 6 ms | ok |
| repair-install | gateway | 16 | dispatch:tool_dispatch | 2565 | 689 | 162 ms | ok |
| repair-install | gateway | 17 | search:tool_search | 2567 | 175 | 22 ms | ok |
| repair-install | gateway | 18 | describe:tool_describe | 2562 | 854 | 3 ms | ok |
| repair-install | gateway | 19 | dispatch:tool_dispatch | 2599 | 294 | 7 ms | ok |
| repair-install | gateway | 20 | search:tool_search | 2568 | 179 | 31 ms | ok |
| repair-install | gateway | 21 | describe:tool_describe | 2562 | 345 | 3 ms | ok |
| repair-install | gateway | 22 | dispatch:tool_dispatch | 2587 | 214 | 7 ms | ok |
| repair-install | coding | 1 | env_overview | 20787 | 9161 | 87 ms | ok |
| repair-install | coding | 2 | env_check | 20787 | 689 | 187 ms | ok |
| repair-install | coding | 3 | fs_list | 20801 | 128 | 5 ms | ok |
| repair-install | coding | 4 | fs_write | 20815 | 40 | 6 ms | ok |
| repair-install | coding | 5 | fs_read | 20804 | 267 | 37 ms | ok |
| repair-install | coding | 6 | env_check | 20787 | 689 | 427 ms | ok |
| repair-install | coding | 7 | memory_set | 20822 | 294 | 14 ms | ok |
| repair-install | coding | 8 | memory_get | 20809 | 214 | 6 ms | ok |
| repair-install | full | 1 | env_overview | 196082 | 9200 | 38 ms | ok |
| repair-install | full | 2 | env_check | 196082 | 689 | 183 ms | ok |
| repair-install | full | 3 | fs_list | 196095 | 125 | 7 ms | ok |
| repair-install | full | 4 | fs_write | 196109 | 39 | 8 ms | ok |
| repair-install | full | 5 | fs_read | 196098 | 268 | 5 ms | ok |
| repair-install | full | 6 | env_check | 196082 | 689 | 228 ms | ok |
| repair-install | full | 7 | memory_set | 196116 | 288 | 10 ms | ok |
| repair-install | full | 8 | memory_get | 196103 | 210 | 14 ms | ok |
| rescue-memory | gateway | 1 | search:tool_search | 2568 | 178 | 40 ms | ok |
| rescue-memory | gateway | 2 | describe:tool_describe | 2562 | 729 | 11 ms | ok |
| rescue-memory | gateway | 3 | dispatch:tool_dispatch | 2590 | 299 | 20 ms | ok |
| rescue-memory | gateway | 4 | search:tool_search | 2568 | 179 | 24 ms | ok |
| rescue-memory | gateway | 5 | describe:tool_describe | 2562 | 345 | 3 ms | ok |
| rescue-memory | gateway | 6 | dispatch:tool_dispatch | 2590 | 238 | 8 ms | ok |
| rescue-memory | gateway | 7 | search:tool_search | 2567 | 172 | 38 ms | ok |
| rescue-memory | gateway | 8 | describe:tool_describe | 2562 | 903 | 4 ms | ok |
| rescue-memory | gateway | 9 | dispatch:tool_dispatch | 2574 | 343 | 19 ms | ok |
| rescue-memory | gateway | 10 | search:tool_search | 2567 | 175 | 34 ms | ok |
| rescue-memory | gateway | 11 | describe:tool_describe | 2562 | 854 | 3 ms | ok |
| rescue-memory | gateway | 12 | dispatch:tool_dispatch | 2621 | 339 | 7 ms | ok |
| rescue-memory | gateway | 13 | dispatch:tool_dispatch | 2591 | 251 | 22 ms | ok |
| rescue-memory | gateway | 14 | dispatch:tool_dispatch | 2576 | 508 | 28 ms | ok |
| rescue-memory | gateway | 15 | dispatch:tool_dispatch | 2591 | 302 | 20 ms | ok |
| rescue-memory | gateway | 16 | search:tool_search | 2569 | 230 | 38 ms | ok |
| rescue-memory | gateway | 17 | describe:tool_describe | 2562 | 564 | 7 ms | ok |
| rescue-memory | gateway | 18 | dispatch:tool_dispatch | 2597 | 41 | 11 ms | ok |
| rescue-memory | coding | 1 | memory_list | 20813 | 299 | 15 ms | ok |
| rescue-memory | coding | 2 | memory_get | 20812 | 238 | 2 ms | ok |
| rescue-memory | coding | 3 | memory_search | 20797 | 670 | 6 ms | ok |
| rescue-memory | coding | 4 | memory_set | 20844 | 339 | 19 ms | ok |
| rescue-memory | coding | 5 | memory_get | 20813 | 251 | 4 ms | ok |
| rescue-memory | coding | 6 | memory_search | 20799 | 835 | 8 ms | ok |
| rescue-memory | coding | 7 | memory_list | 20814 | 302 | 24 ms | ok |
| rescue-memory | coding | 8 | fs_write | 20819 | 41 | 11 ms | ok |
| rescue-memory | full | 1 | memory_list | 196107 | 296 | 11 ms | ok |
| rescue-memory | full | 2 | memory_get | 196106 | 237 | 5 ms | ok |
| rescue-memory | full | 3 | memory_search | 196092 | 994 | 10 ms | ok |
| rescue-memory | full | 4 | memory_set | 196138 | 335 | 17 ms | ok |
| rescue-memory | full | 5 | memory_get | 196107 | 249 | 4 ms | ok |
| rescue-memory | full | 6 | memory_search | 196094 | 1156 | 13 ms | ok |
| rescue-memory | full | 7 | memory_list | 196108 | 299 | 14 ms | ok |
| rescue-memory | full | 8 | fs_write | 196113 | 40 | 4 ms | ok |
| two-source-report | gateway | 1 | search:tool_search | 2568 | 178 | 23 ms | ok |
| two-source-report | gateway | 2 | describe:tool_describe | 2562 | 729 | 3 ms | ok |
| two-source-report | gateway | 3 | dispatch:tool_dispatch | 2591 | 411 | 14 ms | ok |
| two-source-report | gateway | 4 | search:tool_search | 2568 | 179 | 17 ms | ok |
| two-source-report | gateway | 5 | describe:tool_describe | 2562 | 345 | 6 ms | ok |
| two-source-report | gateway | 6 | dispatch:tool_dispatch | 2590 | 207 | 14 ms | ok |
| two-source-report | gateway | 7 | dispatch:tool_dispatch | 2590 | 209 | 24 ms | ok |
| two-source-report | gateway | 8 | search:tool_search | 2569 | 230 | 20 ms | ok |
| two-source-report | gateway | 9 | describe:tool_describe | 2562 | 564 | 2 ms | ok |
| two-source-report | gateway | 10 | dispatch:tool_dispatch | 2630 | 39 | 8 ms | ok |
| two-source-report | gateway | 11 | search:tool_search | 2568 | 181 | 30 ms | ok |
| two-source-report | gateway | 12 | describe:tool_describe | 2562 | 867 | 3 ms | ok |
| two-source-report | gateway | 13 | dispatch:tool_dispatch | 2581 | 302 | 5 ms | ok |
| two-source-report | gateway | 14 | search:tool_search | 2567 | 175 | 20 ms | ok |
| two-source-report | gateway | 15 | describe:tool_describe | 2562 | 854 | 2 ms | ok |
| two-source-report | gateway | 16 | dispatch:tool_dispatch | 2611 | 310 | 25 ms | ok |
| two-source-report | gateway | 17 | dispatch:tool_dispatch | 2589 | 226 | 7 ms | ok |
| two-source-report | gateway | 18 | search:tool_search | 2569 | 182 | 28 ms | ok |
| two-source-report | gateway | 19 | describe:tool_describe | 2562 | 738 | 2 ms | ok |
| two-source-report | gateway | 20 | dispatch:tool_dispatch | 2580 | 175 | 5 ms | ok |
| two-source-report | coding | 1 | memory_list | 20814 | 411 | 6 ms | ok |
| two-source-report | coding | 2 | memory_get | 20812 | 204 | 2 ms | ok |
| two-source-report | coding | 3 | memory_get | 20812 | 207 | 2 ms | ok |
| two-source-report | coding | 4 | fs_write | 20852 | 39 | 4 ms | ok |
| two-source-report | coding | 5 | fs_read | 20803 | 297 | 4 ms | ok |
| two-source-report | coding | 6 | memory_set | 20834 | 310 | 7 ms | ok |
| two-source-report | coding | 7 | memory_get | 20811 | 226 | 3 ms | ok |
| two-source-report | coding | 8 | fs_list | 20803 | 175 | 5 ms | ok |
| two-source-report | full | 1 | memory_list | 196108 | 405 | 10 ms | ok |
| two-source-report | full | 2 | memory_get | 196106 | 206 | 5 ms | ok |
| two-source-report | full | 3 | memory_get | 196106 | 205 | 5 ms | ok |
| two-source-report | full | 4 | fs_write | 196146 | 38 | 7 ms | ok |
| two-source-report | full | 5 | fs_read | 196097 | 296 | 4 ms | ok |
| two-source-report | full | 6 | memory_set | 196128 | 308 | 59 ms | ok |
| two-source-report | full | 7 | memory_get | 196105 | 226 | 5 ms | ok |
| two-source-report | full | 8 | fs_list | 196097 | 174 | 3 ms | ok |
| consent-action | gateway | 1 | search:tool_search | 2567 | 175 | 19 ms | ok |
| consent-action | gateway | 2 | describe:tool_describe | 2562 | 854 | 3 ms | ok |
| consent-action | gateway | 3 | dispatch:tool_dispatch | 2599 | 299 | 14 ms | ok |
| consent-action | gateway | 4 | search:tool_search | 2568 | 179 | 37 ms | ok |
| consent-action | gateway | 5 | describe:tool_describe | 2562 | 345 | 2 ms | ok |
| consent-action | gateway | 6 | dispatch:tool_dispatch | 2589 | 215 | 12 ms | ok |
| consent-action | gateway | 7 | search:tool_search | 2568 | 178 | 25 ms | ok |
| consent-action | gateway | 8 | describe:tool_describe | 2562 | 729 | 4 ms | ok |
| consent-action | gateway | 9 | dispatch:tool_dispatch | 2590 | 296 | 28 ms | ok |
| consent-action | gateway | 10 | search:tool_search | 2568 | 176 | 26 ms | ok |
| consent-action | gateway | 11 | describe:tool_describe | 2562 | 343 | 2 ms | ok |
| consent-action | gateway | 12 | dispatch:tool_dispatch | 2589 | 184 | 10 ms | error |
| consent-action | gateway | 13 | dispatch:tool_dispatch | 2589 | 103 | 14 ms | error |
| consent-action | gateway | 14 | dispatch:tool_dispatch | 2589 | 39 | 18 ms | ok |
| consent-action | gateway | 15 | dispatch:tool_dispatch | 2589 | 98 | 16 ms | error |
| consent-action | gateway | 16 | dispatch:tool_dispatch | 2604 | 305 | 22 ms | ok |
| consent-action | gateway | 17 | dispatch:tool_dispatch | 2590 | 219 | 6 ms | ok |
| consent-action | coding | 1 | memory_set | 20821 | 297 | 23 ms | ok |
| consent-action | coding | 2 | memory_get | 20811 | 213 | 8 ms | ok |
| consent-action | coding | 3 | memory_list | 20813 | 296 | 10 ms | ok |
| consent-action | coding | 4 | memory_delete | 20811 | 184 | 2 ms | error |
| consent-action | coding | 5 | memory_delete | 20811 | 105 | 4 ms | error |
| consent-action | coding | 6 | memory_delete | 20811 | 39 | 7 ms | ok |
| consent-action | coding | 7 | memory_get | 20811 | 98 | 2 ms | error |
| consent-action | coding | 8 | memory_set | 20827 | 307 | 9 ms | ok |
| consent-action | coding | 9 | memory_get | 20812 | 221 | 6 ms | ok |
| consent-action | full | 1 | memory_set | 196115 | 293 | 13 ms | ok |
| consent-action | full | 2 | memory_get | 196105 | 211 | 3 ms | ok |
| consent-action | full | 3 | memory_list | 196107 | 293 | 9 ms | ok |
| consent-action | full | 4 | memory_delete | 196105 | 184 | 2 ms | error |
| consent-action | full | 5 | memory_delete | 196105 | 106 | 6 ms | error |
| consent-action | full | 6 | memory_delete | 196105 | 38 | 7 ms | ok |
| consent-action | full | 7 | memory_get | 196105 | 97 | 3 ms | error |
| consent-action | full | 8 | memory_set | 196121 | 303 | 18 ms | ok |
| consent-action | full | 9 | memory_get | 196106 | 219 | 6 ms | ok |

