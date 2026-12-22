# Task cost evaluation (R15)

Five realistic tasks, 6-12 steps each, run against the real server in three profiles. Every token number comes from the server trace: `tools/list` results are measured into custom trace events, and `tools/call` events measure arguments and response content with `tokensMeasured: true`. The tokenizer is `gpt-tokenizer` r50k_base (lazy-loaded lighter BPE route; version in `tasks.json`).

Compared with R14: R14 counted `o200k_base` in this script on raw JSON-RPC/HTTP bodies. R15 uses the lighter `r50k_base` in the server, takes the schema from the server `tools/list` trace, input from measured arguments (without the JSON-RPC envelope), and output from measured response content (without the HTTP/JSON-RPC envelope). Those three differences explain the change in every row.

R15 vs R14 average total tokens per task: gateway 58,355 → 59,798 (+2.5%); coding 159,118 → 174,687 (+9.8%); full 1,353,728 → 1,610,647 (+19.0%).

| Task | Profile | Input tokens | Output tokens | Total tokens | Calls | Redundant | Time | Result |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | --- |
| Znajdź plik i popraw błąd | gateway | 56607 | 8881 | 65488 | 22 | 0 | 959 ms | ok |
| Znajdź plik i popraw błąd | coding | 166466 | 2099 | 168565 | 8 | 0 | 190 ms | ok |
| Znajdź plik i popraw błąd | full | 1567282 | 2079 | 1569361 | 8 | 0 | 193 ms | ok |
| Sprawdź stan instalacji i napraw | gateway | 56548 | 16701 | 73249 | 22 | 0 | 803 ms | ok |
| Sprawdź stan instalacji i napraw | coding | 166412 | 11478 | 177890 | 8 | 0 | 354 ms | ok |
| Sprawdź stan instalacji i napraw | full | 1567231 | 11508 | 1578739 | 8 | 0 | 303 ms | ok |
| Uratuj pamięć i sprawdź jakość | gateway | 46379 | 6650 | 53029 | 18 | 0 | 186 ms | ok |
| Uratuj pamięć i sprawdź jakość | coding | 166511 | 2975 | 169486 | 8 | 0 | 51 ms | ok |
| Uratuj pamięć i sprawdź jakość | full | 1567329 | 3607 | 1570936 | 8 | 0 | 35 ms | ok |
| Przygotuj raport z dwóch źródeł | gateway | 51543 | 7099 | 58642 | 20 | 0 | 211 ms | ok |
| Przygotuj raport z dwóch źródeł | coding | 166541 | 1872 | 168413 | 8 | 0 | 29 ms | ok |
| Przygotuj raport z dwóch źródeł | full | 1567357 | 1856 | 1569213 | 8 | 0 | 43 ms | ok |
| Przejdź przez zgodę na akcję nieodwracalną | gateway | 43847 | 4737 | 48584 | 17 | 0 | 217 ms | ok |
| Przejdź przez zgodę na akcję nieodwracalną | coding | 187328 | 1753 | 189081 | 9 | 0 | 45 ms | ok |
| Przejdź przez zgodę na akcję nieodwracalną | full | 1763246 | 1738 | 1764984 | 9 | 0 | 43 ms | ok |

## Per-step measured tokens

| Task | Profile | Step | Tool | Input | Output | Time | OK |
| --- | --- | ---: | --- | ---: | ---: | ---: | --- |
| fix-bug | gateway | 1 | search:tool_search | 2569 | 182 | 258 ms | ok |
| fix-bug | gateway | 2 | describe:tool_describe | 2562 | 738 | 12 ms | ok |
| fix-bug | gateway | 3 | dispatch:tool_dispatch | 2582 | 360 | 19 ms | ok |
| fix-bug | gateway | 4 | search:tool_search | 2570 | 179 | 62 ms | ok |
| fix-bug | gateway | 5 | describe:tool_describe | 2563 | 912 | 8 ms | ok |
| fix-bug | gateway | 6 | dispatch:tool_dispatch | 2583 | 170 | 17 ms | ok |
| fix-bug | gateway | 7 | search:tool_search | 2568 | 181 | 82 ms | ok |
| fix-bug | gateway | 8 | describe:tool_describe | 2562 | 867 | 5 ms | ok |
| fix-bug | gateway | 9 | dispatch:tool_dispatch | 2581 | 263 | 16 ms | ok |
| fix-bug | gateway | 10 | search:tool_search | 2570 | 225 | 22 ms | ok |
| fix-bug | gateway | 11 | describe:tool_describe | 2563 | 374 | 11 ms | ok |
| fix-bug | gateway | 12 | dispatch:tool_dispatch | 2577 | 245 | 15 ms | ok |
| fix-bug | gateway | 13 | search:tool_search | 2569 | 183 | 26 ms | ok |
| fix-bug | gateway | 14 | describe:tool_describe | 2562 | 800 | 3 ms | ok |
| fix-bug | gateway | 15 | dispatch:tool_dispatch | 2597 | 40 | 9 ms | ok |
| fix-bug | gateway | 16 | dispatch:tool_dispatch | 2581 | 276 | 7 ms | ok |
| fix-bug | gateway | 17 | search:tool_search | 2569 | 185 | 26 ms | ok |
| fix-bug | gateway | 18 | describe:tool_describe | 2562 | 944 | 5 ms | ok |
| fix-bug | gateway | 19 | dispatch:tool_dispatch | 2581 | 428 | 290 ms | ok |
| fix-bug | gateway | 20 | search:tool_search | 2567 | 175 | 45 ms | ok |
| fix-bug | gateway | 21 | describe:tool_describe | 2562 | 854 | 4 ms | ok |
| fix-bug | gateway | 22 | dispatch:tool_dispatch | 2607 | 300 | 17 ms | ok |
| fix-bug | coding | 1 | fs_list | 20805 | 364 | 4 ms | ok |
| fix-bug | coding | 2 | fs_grep | 20804 | 171 | 9 ms | ok |
| fix-bug | coding | 3 | fs_read | 20803 | 263 | 5 ms | ok |
| fix-bug | coding | 4 | test_detect | 20798 | 246 | 5 ms | ok |
| fix-bug | coding | 5 | fs_edit | 20819 | 40 | 4 ms | ok |
| fix-bug | coding | 6 | fs_read | 20803 | 282 | 3 ms | ok |
| fix-bug | coding | 7 | test_run | 20804 | 433 | 153 ms | ok |
| fix-bug | coding | 8 | memory_set | 20830 | 300 | 7 ms | ok |
| fix-bug | full | 1 | fs_list | 195907 | 365 | 3 ms | ok |
| fix-bug | full | 2 | fs_grep | 195906 | 174 | 6 ms | ok |
| fix-bug | full | 3 | fs_read | 195905 | 260 | 3 ms | ok |
| fix-bug | full | 4 | test_detect | 195900 | 244 | 8 ms | ok |
| fix-bug | full | 5 | fs_edit | 195921 | 39 | 7 ms | ok |
| fix-bug | full | 6 | fs_read | 195905 | 276 | 3 ms | ok |
| fix-bug | full | 7 | test_run | 195906 | 425 | 158 ms | ok |
| fix-bug | full | 8 | memory_set | 195932 | 296 | 5 ms | ok |
| repair-install | gateway | 1 | search:tool_search | 2568 | 180 | 30 ms | ok |
| repair-install | gateway | 2 | describe:tool_describe | 2563 | 200 | 3 ms | ok |
| repair-install | gateway | 3 | dispatch:tool_dispatch | 2566 | 9121 | 40 ms | ok |
| repair-install | gateway | 4 | search:tool_search | 2569 | 365 | 27 ms | ok |
| repair-install | gateway | 5 | describe:tool_describe | 2562 | 201 | 4 ms | ok |
| repair-install | gateway | 6 | dispatch:tool_dispatch | 2565 | 689 | 201 ms | ok |
| repair-install | gateway | 7 | search:tool_search | 2569 | 182 | 31 ms | ok |
| repair-install | gateway | 8 | describe:tool_describe | 2562 | 738 | 3 ms | ok |
| repair-install | gateway | 9 | dispatch:tool_dispatch | 2578 | 126 | 7 ms | ok |
| repair-install | gateway | 10 | search:tool_search | 2569 | 230 | 32 ms | ok |
| repair-install | gateway | 11 | describe:tool_describe | 2562 | 564 | 6 ms | ok |
| repair-install | gateway | 12 | dispatch:tool_dispatch | 2593 | 40 | 22 ms | ok |
| repair-install | gateway | 13 | search:tool_search | 2568 | 181 | 45 ms | ok |
| repair-install | gateway | 14 | describe:tool_describe | 2562 | 867 | 5 ms | ok |
| repair-install | gateway | 15 | dispatch:tool_dispatch | 2582 | 267 | 6 ms | ok |
| repair-install | gateway | 16 | dispatch:tool_dispatch | 2565 | 689 | 161 ms | ok |
| repair-install | gateway | 17 | search:tool_search | 2567 | 175 | 29 ms | ok |
| repair-install | gateway | 18 | describe:tool_describe | 2562 | 854 | 13 ms | ok |
| repair-install | gateway | 19 | dispatch:tool_dispatch | 2599 | 294 | 48 ms | ok |
| repair-install | gateway | 20 | search:tool_search | 2568 | 179 | 33 ms | ok |
| repair-install | gateway | 21 | describe:tool_describe | 2562 | 345 | 6 ms | ok |
| repair-install | gateway | 22 | dispatch:tool_dispatch | 2587 | 214 | 51 ms | ok |
| repair-install | coding | 1 | env_overview | 20787 | 9161 | 21 ms | ok |
| repair-install | coding | 2 | env_check | 20787 | 689 | 171 ms | ok |
| repair-install | coding | 3 | fs_list | 20801 | 128 | 2 ms | ok |
| repair-install | coding | 4 | fs_write | 20815 | 40 | 4 ms | ok |
| repair-install | coding | 5 | fs_read | 20804 | 267 | 4 ms | ok |
| repair-install | coding | 6 | env_check | 20787 | 689 | 143 ms | ok |
| repair-install | coding | 7 | memory_set | 20822 | 292 | 5 ms | ok |
| repair-install | coding | 8 | memory_get | 20809 | 212 | 4 ms | ok |
| repair-install | full | 1 | env_overview | 195890 | 9200 | 15 ms | ok |
| repair-install | full | 2 | env_check | 195890 | 689 | 143 ms | ok |
| repair-install | full | 3 | fs_list | 195903 | 125 | 3 ms | ok |
| repair-install | full | 4 | fs_write | 195917 | 39 | 5 ms | ok |
| repair-install | full | 5 | fs_read | 195906 | 268 | 4 ms | ok |
| repair-install | full | 6 | env_check | 195890 | 689 | 125 ms | ok |
| repair-install | full | 7 | memory_set | 195924 | 288 | 5 ms | ok |
| repair-install | full | 8 | memory_get | 195911 | 210 | 3 ms | ok |
| rescue-memory | gateway | 1 | search:tool_search | 2568 | 178 | 19 ms | ok |
| rescue-memory | gateway | 2 | describe:tool_describe | 2562 | 729 | 9 ms | ok |
| rescue-memory | gateway | 3 | dispatch:tool_dispatch | 2590 | 299 | 7 ms | ok |
| rescue-memory | gateway | 4 | search:tool_search | 2568 | 179 | 24 ms | ok |
| rescue-memory | gateway | 5 | describe:tool_describe | 2562 | 345 | 3 ms | ok |
| rescue-memory | gateway | 6 | dispatch:tool_dispatch | 2590 | 238 | 4 ms | ok |
| rescue-memory | gateway | 7 | search:tool_search | 2567 | 172 | 18 ms | ok |
| rescue-memory | gateway | 8 | describe:tool_describe | 2562 | 903 | 4 ms | ok |
| rescue-memory | gateway | 9 | dispatch:tool_dispatch | 2574 | 343 | 10 ms | ok |
| rescue-memory | gateway | 10 | search:tool_search | 2567 | 175 | 22 ms | ok |
| rescue-memory | gateway | 11 | describe:tool_describe | 2562 | 854 | 3 ms | ok |
| rescue-memory | gateway | 12 | dispatch:tool_dispatch | 2621 | 339 | 8 ms | ok |
| rescue-memory | gateway | 13 | dispatch:tool_dispatch | 2591 | 251 | 3 ms | ok |
| rescue-memory | gateway | 14 | dispatch:tool_dispatch | 2576 | 508 | 8 ms | ok |
| rescue-memory | gateway | 15 | dispatch:tool_dispatch | 2591 | 302 | 6 ms | ok |
| rescue-memory | gateway | 16 | search:tool_search | 2569 | 230 | 31 ms | ok |
| rescue-memory | gateway | 17 | describe:tool_describe | 2562 | 564 | 2 ms | ok |
| rescue-memory | gateway | 18 | dispatch:tool_dispatch | 2597 | 41 | 5 ms | ok |
| rescue-memory | coding | 1 | memory_list | 20813 | 299 | 4 ms | ok |
| rescue-memory | coding | 2 | memory_get | 20812 | 238 | 2 ms | ok |
| rescue-memory | coding | 3 | memory_search | 20797 | 670 | 8 ms | ok |
| rescue-memory | coding | 4 | memory_set | 20844 | 339 | 11 ms | ok |
| rescue-memory | coding | 5 | memory_get | 20813 | 251 | 3 ms | ok |
| rescue-memory | coding | 6 | memory_search | 20799 | 835 | 9 ms | ok |
| rescue-memory | coding | 7 | memory_list | 20814 | 302 | 11 ms | ok |
| rescue-memory | coding | 8 | fs_write | 20819 | 41 | 3 ms | ok |
| rescue-memory | full | 1 | memory_list | 195915 | 296 | 5 ms | ok |
| rescue-memory | full | 2 | memory_get | 195914 | 238 | 2 ms | ok |
| rescue-memory | full | 3 | memory_search | 195900 | 994 | 6 ms | ok |
| rescue-memory | full | 4 | memory_set | 195946 | 335 | 6 ms | ok |
| rescue-memory | full | 5 | memory_get | 195915 | 249 | 3 ms | ok |
| rescue-memory | full | 6 | memory_search | 195902 | 1156 | 6 ms | ok |
| rescue-memory | full | 7 | memory_list | 195916 | 299 | 4 ms | ok |
| rescue-memory | full | 8 | fs_write | 195921 | 40 | 3 ms | ok |
| two-source-report | gateway | 1 | search:tool_search | 2568 | 178 | 51 ms | ok |
| two-source-report | gateway | 2 | describe:tool_describe | 2562 | 729 | 2 ms | ok |
| two-source-report | gateway | 3 | dispatch:tool_dispatch | 2591 | 411 | 18 ms | ok |
| two-source-report | gateway | 4 | search:tool_search | 2568 | 179 | 20 ms | ok |
| two-source-report | gateway | 5 | describe:tool_describe | 2562 | 345 | 3 ms | ok |
| two-source-report | gateway | 6 | dispatch:tool_dispatch | 2590 | 206 | 4 ms | ok |
| two-source-report | gateway | 7 | dispatch:tool_dispatch | 2590 | 208 | 3 ms | ok |
| two-source-report | gateway | 8 | search:tool_search | 2569 | 230 | 16 ms | ok |
| two-source-report | gateway | 9 | describe:tool_describe | 2562 | 564 | 2 ms | ok |
| two-source-report | gateway | 10 | dispatch:tool_dispatch | 2630 | 39 | 5 ms | ok |
| two-source-report | gateway | 11 | search:tool_search | 2568 | 181 | 15 ms | ok |
| two-source-report | gateway | 12 | describe:tool_describe | 2562 | 867 | 2 ms | ok |
| two-source-report | gateway | 13 | dispatch:tool_dispatch | 2581 | 302 | 5 ms | ok |
| two-source-report | gateway | 14 | search:tool_search | 2567 | 175 | 24 ms | ok |
| two-source-report | gateway | 15 | describe:tool_describe | 2562 | 854 | 3 ms | ok |
| two-source-report | gateway | 16 | dispatch:tool_dispatch | 2611 | 310 | 9 ms | ok |
| two-source-report | gateway | 17 | dispatch:tool_dispatch | 2589 | 226 | 5 ms | ok |
| two-source-report | gateway | 18 | search:tool_search | 2569 | 182 | 17 ms | ok |
| two-source-report | gateway | 19 | describe:tool_describe | 2562 | 738 | 2 ms | ok |
| two-source-report | gateway | 20 | dispatch:tool_dispatch | 2580 | 175 | 5 ms | ok |
| two-source-report | coding | 1 | memory_list | 20814 | 411 | 5 ms | ok |
| two-source-report | coding | 2 | memory_get | 20812 | 207 | 2 ms | ok |
| two-source-report | coding | 3 | memory_get | 20812 | 207 | 2 ms | ok |
| two-source-report | coding | 4 | fs_write | 20852 | 39 | 4 ms | ok |
| two-source-report | coding | 5 | fs_read | 20803 | 297 | 3 ms | ok |
| two-source-report | coding | 6 | memory_set | 20834 | 310 | 8 ms | ok |
| two-source-report | coding | 7 | memory_get | 20811 | 226 | 2 ms | ok |
| two-source-report | coding | 8 | fs_list | 20803 | 175 | 3 ms | ok |
| two-source-report | full | 1 | memory_list | 195916 | 405 | 11 ms | ok |
| two-source-report | full | 2 | memory_get | 195914 | 204 | 4 ms | ok |
| two-source-report | full | 3 | memory_get | 195914 | 209 | 2 ms | ok |
| two-source-report | full | 4 | fs_write | 195954 | 38 | 4 ms | ok |
| two-source-report | full | 5 | fs_read | 195905 | 296 | 3 ms | ok |
| two-source-report | full | 6 | memory_set | 195936 | 306 | 8 ms | ok |
| two-source-report | full | 7 | memory_get | 195913 | 224 | 3 ms | ok |
| two-source-report | full | 8 | fs_list | 195905 | 174 | 8 ms | ok |
| consent-action | gateway | 1 | search:tool_search | 2567 | 175 | 17 ms | ok |
| consent-action | gateway | 2 | describe:tool_describe | 2562 | 854 | 3 ms | ok |
| consent-action | gateway | 3 | dispatch:tool_dispatch | 2599 | 297 | 10 ms | ok |
| consent-action | gateway | 4 | search:tool_search | 2568 | 179 | 52 ms | ok |
| consent-action | gateway | 5 | describe:tool_describe | 2562 | 345 | 5 ms | ok |
| consent-action | gateway | 6 | dispatch:tool_dispatch | 2589 | 213 | 4 ms | ok |
| consent-action | gateway | 7 | search:tool_search | 2568 | 178 | 18 ms | ok |
| consent-action | gateway | 8 | describe:tool_describe | 2562 | 729 | 2 ms | ok |
| consent-action | gateway | 9 | dispatch:tool_dispatch | 2590 | 296 | 11 ms | ok |
| consent-action | gateway | 10 | search:tool_search | 2568 | 176 | 19 ms | ok |
| consent-action | gateway | 11 | describe:tool_describe | 2562 | 343 | 12 ms | ok |
| consent-action | gateway | 12 | dispatch:tool_dispatch | 2589 | 184 | 8 ms | error |
| consent-action | gateway | 13 | dispatch:tool_dispatch | 2589 | 107 | 8 ms | error |
| consent-action | gateway | 14 | dispatch:tool_dispatch | 2589 | 39 | 7 ms | ok |
| consent-action | gateway | 15 | dispatch:tool_dispatch | 2589 | 98 | 8 ms | error |
| consent-action | gateway | 16 | dispatch:tool_dispatch | 2604 | 305 | 22 ms | ok |
| consent-action | gateway | 17 | dispatch:tool_dispatch | 2590 | 219 | 11 ms | ok |
| consent-action | coding | 1 | memory_set | 20821 | 297 | 7 ms | ok |
| consent-action | coding | 2 | memory_get | 20811 | 213 | 2 ms | ok |
| consent-action | coding | 3 | memory_list | 20813 | 296 | 7 ms | ok |
| consent-action | coding | 4 | memory_delete | 20811 | 184 | 2 ms | error |
| consent-action | coding | 5 | memory_delete | 20811 | 102 | 4 ms | error |
| consent-action | coding | 6 | memory_delete | 20811 | 39 | 6 ms | ok |
| consent-action | coding | 7 | memory_get | 20811 | 98 | 3 ms | error |
| consent-action | coding | 8 | memory_set | 20827 | 305 | 11 ms | ok |
| consent-action | coding | 9 | memory_get | 20812 | 219 | 3 ms | ok |
| consent-action | full | 1 | memory_set | 195923 | 293 | 8 ms | ok |
| consent-action | full | 2 | memory_get | 195913 | 211 | 2 ms | ok |
| consent-action | full | 3 | memory_list | 195915 | 293 | 8 ms | ok |
| consent-action | full | 4 | memory_delete | 195913 | 184 | 2 ms | error |
| consent-action | full | 5 | memory_delete | 195913 | 100 | 4 ms | error |
| consent-action | full | 6 | memory_delete | 195913 | 38 | 5 ms | ok |
| consent-action | full | 7 | memory_get | 195913 | 97 | 4 ms | error |
| consent-action | full | 8 | memory_set | 195929 | 303 | 8 ms | ok |
| consent-action | full | 9 | memory_get | 195914 | 219 | 2 ms | ok |

