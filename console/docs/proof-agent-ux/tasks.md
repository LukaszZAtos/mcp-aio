# Task cost evaluation (R15)

Five realistic tasks, 6-12 steps each, run against the real server in three profiles. Every token number comes from the server trace: `tools/list` results are measured into custom trace events, and `tools/call` events measure arguments and response content with `tokensMeasured: true`. The tokenizer is `gpt-tokenizer` r50k_base (lazy-loaded lighter BPE route; version in `tasks.json`).

Compared with R14: R14 counted `o200k_base` in this script on raw JSON-RPC/HTTP bodies. R15 uses the lighter `r50k_base` in the server, takes the schema from the server `tools/list` trace, input from measured arguments (without the JSON-RPC envelope), and output from measured response content (without the HTTP/JSON-RPC envelope). Those three differences explain the change in every row.

R15 vs R14 average total tokens per task: gateway 58,355 → 59,834 (+2.5%); coding 159,118 → 176,388 (+10.9%); full 1,353,728 → 1,613,921 (+19.2%).

| Task | Profile | Input tokens | Output tokens | Total tokens | Calls | Redundant | Time | Result |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | --- |
| Znajdź plik i popraw błąd | gateway | 56606 | 8874 | 65480 | 22 | 0 | 1393 ms | ok |
| Znajdź plik i popraw błąd | coding | 168145 | 2082 | 170227 | 8 | 0 | 443 ms | ok |
| Znajdź plik i popraw błąd | full | 1570497 | 2078 | 1572575 | 8 | 0 | 347 ms | ok |
| Sprawdź stan instalacji i napraw | gateway | 56546 | 16980 | 73526 | 22 | 0 | 1355 ms | ok |
| Sprawdź stan instalacji i napraw | coding | 168090 | 11483 | 179573 | 8 | 0 | 732 ms | ok |
| Sprawdź stan instalacji i napraw | full | 1570445 | 11512 | 1581957 | 8 | 0 | 536 ms | ok |
| Uratuj pamięć i sprawdź jakość | gateway | 46374 | 6634 | 53008 | 18 | 0 | 487 ms | ok |
| Uratuj pamięć i sprawdź jakość | coding | 168186 | 2943 | 171129 | 8 | 0 | 182 ms | ok |
| Uratuj pamięć i sprawdź jakość | full | 1570540 | 3562 | 1574102 | 8 | 0 | 114 ms | ok |
| Przygotuj raport z dwóch źródeł | gateway | 51538 | 7083 | 58621 | 20 | 0 | 671 ms | ok |
| Przygotuj raport z dwóch źródeł | coding | 168216 | 1860 | 170076 | 8 | 0 | 135 ms | ok |
| Przygotuj raport z dwóch źródeł | full | 1570568 | 1844 | 1572412 | 8 | 0 | 296 ms | ok |
| Przejdź przez zgodę na akcję nieodwracalną | gateway | 43838 | 4699 | 48537 | 17 | 0 | 552 ms | ok |
| Przejdź przez zgodę na akcję nieodwracalną | coding | 189209 | 1727 | 190936 | 9 | 0 | 341 ms | ok |
| Przejdź przez zgodę na akcję nieodwracalną | full | 1766855 | 1702 | 1768557 | 9 | 0 | 340 ms | ok |

## Per-step measured tokens

| Task | Profile | Step | Tool | Input | Output | Time | OK |
| --- | --- | ---: | --- | ---: | ---: | ---: | --- |
| fix-bug | gateway | 1 | search:tool_search | 2569 | 182 | 207 ms | ok |
| fix-bug | gateway | 2 | describe:tool_describe | 2562 | 738 | 14 ms | ok |
| fix-bug | gateway | 3 | dispatch:tool_dispatch | 2582 | 360 | 73 ms | ok |
| fix-bug | gateway | 4 | search:tool_search | 2570 | 179 | 103 ms | ok |
| fix-bug | gateway | 5 | describe:tool_describe | 2563 | 912 | 7 ms | ok |
| fix-bug | gateway | 6 | dispatch:tool_dispatch | 2583 | 170 | 91 ms | ok |
| fix-bug | gateway | 7 | search:tool_search | 2568 | 181 | 128 ms | ok |
| fix-bug | gateway | 8 | describe:tool_describe | 2562 | 867 | 4 ms | ok |
| fix-bug | gateway | 9 | dispatch:tool_dispatch | 2581 | 263 | 38 ms | ok |
| fix-bug | gateway | 10 | search:tool_search | 2570 | 225 | 42 ms | ok |
| fix-bug | gateway | 11 | describe:tool_describe | 2563 | 374 | 5 ms | ok |
| fix-bug | gateway | 12 | dispatch:tool_dispatch | 2577 | 248 | 29 ms | ok |
| fix-bug | gateway | 13 | search:tool_search | 2569 | 183 | 45 ms | ok |
| fix-bug | gateway | 14 | describe:tool_describe | 2562 | 800 | 11 ms | ok |
| fix-bug | gateway | 15 | dispatch:tool_dispatch | 2597 | 40 | 49 ms | ok |
| fix-bug | gateway | 16 | dispatch:tool_dispatch | 2581 | 276 | 6 ms | ok |
| fix-bug | gateway | 17 | search:tool_search | 2569 | 185 | 88 ms | ok |
| fix-bug | gateway | 18 | describe:tool_describe | 2562 | 944 | 8 ms | ok |
| fix-bug | gateway | 19 | dispatch:tool_dispatch | 2581 | 422 | 291 ms | ok |
| fix-bug | gateway | 20 | search:tool_search | 2567 | 175 | 92 ms | ok |
| fix-bug | gateway | 21 | describe:tool_describe | 2562 | 854 | 11 ms | ok |
| fix-bug | gateway | 22 | dispatch:tool_dispatch | 2606 | 296 | 51 ms | ok |
| fix-bug | coding | 1 | fs_list | 21015 | 364 | 5 ms | ok |
| fix-bug | coding | 2 | fs_grep | 21014 | 171 | 51 ms | ok |
| fix-bug | coding | 3 | fs_read | 21013 | 263 | 4 ms | ok |
| fix-bug | coding | 4 | test_detect | 21008 | 244 | 11 ms | ok |
| fix-bug | coding | 5 | fs_edit | 21029 | 40 | 9 ms | ok |
| fix-bug | coding | 6 | fs_read | 21013 | 282 | 4 ms | ok |
| fix-bug | coding | 7 | test_run | 21014 | 422 | 335 ms | ok |
| fix-bug | coding | 8 | memory_set | 21039 | 296 | 24 ms | ok |
| fix-bug | full | 1 | fs_list | 196309 | 365 | 19 ms | ok |
| fix-bug | full | 2 | fs_grep | 196308 | 174 | 13 ms | ok |
| fix-bug | full | 3 | fs_read | 196307 | 260 | 13 ms | ok |
| fix-bug | full | 4 | test_detect | 196302 | 246 | 18 ms | ok |
| fix-bug | full | 5 | fs_edit | 196323 | 39 | 14 ms | ok |
| fix-bug | full | 6 | fs_read | 196307 | 276 | 6 ms | ok |
| fix-bug | full | 7 | test_run | 196308 | 426 | 240 ms | ok |
| fix-bug | full | 8 | memory_set | 196333 | 292 | 24 ms | ok |
| repair-install | gateway | 1 | search:tool_search | 2568 | 180 | 57 ms | ok |
| repair-install | gateway | 2 | describe:tool_describe | 2563 | 200 | 5 ms | ok |
| repair-install | gateway | 3 | dispatch:tool_dispatch | 2566 | 9111 | 223 ms | ok |
| repair-install | gateway | 4 | search:tool_search | 2569 | 365 | 102 ms | ok |
| repair-install | gateway | 5 | describe:tool_describe | 2562 | 478 | 14 ms | ok |
| repair-install | gateway | 6 | dispatch:tool_dispatch | 2565 | 700 | 370 ms | ok |
| repair-install | gateway | 7 | search:tool_search | 2569 | 182 | 42 ms | ok |
| repair-install | gateway | 8 | describe:tool_describe | 2562 | 738 | 7 ms | ok |
| repair-install | gateway | 9 | dispatch:tool_dispatch | 2578 | 126 | 14 ms | ok |
| repair-install | gateway | 10 | search:tool_search | 2569 | 230 | 76 ms | ok |
| repair-install | gateway | 11 | describe:tool_describe | 2562 | 564 | 10 ms | ok |
| repair-install | gateway | 12 | dispatch:tool_dispatch | 2593 | 40 | 17 ms | ok |
| repair-install | gateway | 13 | search:tool_search | 2568 | 181 | 44 ms | ok |
| repair-install | gateway | 14 | describe:tool_describe | 2562 | 867 | 8 ms | ok |
| repair-install | gateway | 15 | dispatch:tool_dispatch | 2582 | 267 | 56 ms | ok |
| repair-install | gateway | 16 | dispatch:tool_dispatch | 2565 | 700 | 166 ms | ok |
| repair-install | gateway | 17 | search:tool_search | 2567 | 175 | 53 ms | ok |
| repair-install | gateway | 18 | describe:tool_describe | 2562 | 854 | 20 ms | ok |
| repair-install | gateway | 19 | dispatch:tool_dispatch | 2598 | 288 | 17 ms | ok |
| repair-install | gateway | 20 | search:tool_search | 2568 | 179 | 28 ms | ok |
| repair-install | gateway | 21 | describe:tool_describe | 2562 | 345 | 6 ms | ok |
| repair-install | gateway | 22 | dispatch:tool_dispatch | 2586 | 210 | 20 ms | ok |
| repair-install | coding | 1 | env_overview | 20997 | 9150 | 257 ms | ok |
| repair-install | coding | 2 | env_check | 20997 | 700 | 251 ms | ok |
| repair-install | coding | 3 | fs_list | 21011 | 128 | 8 ms | ok |
| repair-install | coding | 4 | fs_write | 21025 | 40 | 13 ms | ok |
| repair-install | coding | 5 | fs_read | 21014 | 267 | 12 ms | ok |
| repair-install | coding | 6 | env_check | 20997 | 700 | 163 ms | ok |
| repair-install | coding | 7 | memory_set | 21031 | 288 | 21 ms | ok |
| repair-install | coding | 8 | memory_get | 21018 | 210 | 7 ms | ok |
| repair-install | full | 1 | env_overview | 196292 | 9188 | 140 ms | ok |
| repair-install | full | 2 | env_check | 196292 | 700 | 185 ms | ok |
| repair-install | full | 3 | fs_list | 196305 | 125 | 7 ms | ok |
| repair-install | full | 4 | fs_write | 196319 | 39 | 13 ms | ok |
| repair-install | full | 5 | fs_read | 196308 | 268 | 13 ms | ok |
| repair-install | full | 6 | env_check | 196292 | 700 | 154 ms | ok |
| repair-install | full | 7 | memory_set | 196325 | 284 | 14 ms | ok |
| repair-install | full | 8 | memory_get | 196312 | 208 | 10 ms | ok |
| rescue-memory | gateway | 1 | search:tool_search | 2568 | 178 | 34 ms | ok |
| rescue-memory | gateway | 2 | describe:tool_describe | 2562 | 729 | 4 ms | ok |
| rescue-memory | gateway | 3 | dispatch:tool_dispatch | 2589 | 296 | 20 ms | ok |
| rescue-memory | gateway | 4 | search:tool_search | 2568 | 179 | 35 ms | ok |
| rescue-memory | gateway | 5 | describe:tool_describe | 2562 | 345 | 4 ms | ok |
| rescue-memory | gateway | 6 | dispatch:tool_dispatch | 2589 | 239 | 14 ms | ok |
| rescue-memory | gateway | 7 | search:tool_search | 2567 | 172 | 42 ms | ok |
| rescue-memory | gateway | 8 | describe:tool_describe | 2562 | 903 | 9 ms | ok |
| rescue-memory | gateway | 9 | dispatch:tool_dispatch | 2574 | 340 | 26 ms | ok |
| rescue-memory | gateway | 10 | search:tool_search | 2567 | 175 | 50 ms | ok |
| rescue-memory | gateway | 11 | describe:tool_describe | 2562 | 854 | 9 ms | ok |
| rescue-memory | gateway | 12 | dispatch:tool_dispatch | 2620 | 337 | 29 ms | ok |
| rescue-memory | gateway | 13 | dispatch:tool_dispatch | 2590 | 251 | 19 ms | ok |
| rescue-memory | gateway | 14 | dispatch:tool_dispatch | 2576 | 502 | 65 ms | ok |
| rescue-memory | gateway | 15 | dispatch:tool_dispatch | 2590 | 299 | 52 ms | ok |
| rescue-memory | gateway | 16 | search:tool_search | 2569 | 230 | 42 ms | ok |
| rescue-memory | gateway | 17 | describe:tool_describe | 2562 | 564 | 11 ms | ok |
| rescue-memory | gateway | 18 | dispatch:tool_dispatch | 2597 | 41 | 22 ms | ok |
| rescue-memory | coding | 1 | memory_list | 21022 | 296 | 23 ms | ok |
| rescue-memory | coding | 2 | memory_get | 21021 | 239 | 10 ms | ok |
| rescue-memory | coding | 3 | memory_search | 21007 | 661 | 57 ms | ok |
| rescue-memory | coding | 4 | memory_set | 21053 | 335 | 38 ms | ok |
| rescue-memory | coding | 5 | memory_get | 21022 | 249 | 4 ms | ok |
| rescue-memory | coding | 6 | memory_search | 21009 | 823 | 23 ms | ok |
| rescue-memory | coding | 7 | memory_list | 21023 | 299 | 14 ms | ok |
| rescue-memory | coding | 8 | fs_write | 21029 | 41 | 13 ms | ok |
| rescue-memory | full | 1 | memory_list | 196316 | 293 | 16 ms | ok |
| rescue-memory | full | 2 | memory_get | 196315 | 238 | 2 ms | ok |
| rescue-memory | full | 3 | memory_search | 196302 | 979 | 6 ms | ok |
| rescue-memory | full | 4 | memory_set | 196347 | 331 | 7 ms | ok |
| rescue-memory | full | 5 | memory_get | 196316 | 247 | 3 ms | ok |
| rescue-memory | full | 6 | memory_search | 196304 | 1138 | 20 ms | ok |
| rescue-memory | full | 7 | memory_list | 196317 | 296 | 24 ms | ok |
| rescue-memory | full | 8 | fs_write | 196323 | 40 | 36 ms | ok |
| two-source-report | gateway | 1 | search:tool_search | 2568 | 178 | 47 ms | ok |
| two-source-report | gateway | 2 | describe:tool_describe | 2562 | 729 | 8 ms | ok |
| two-source-report | gateway | 3 | dispatch:tool_dispatch | 2590 | 405 | 35 ms | ok |
| two-source-report | gateway | 4 | search:tool_search | 2568 | 179 | 78 ms | ok |
| two-source-report | gateway | 5 | describe:tool_describe | 2562 | 345 | 16 ms | ok |
| two-source-report | gateway | 6 | dispatch:tool_dispatch | 2589 | 204 | 19 ms | ok |
| two-source-report | gateway | 7 | dispatch:tool_dispatch | 2589 | 206 | 16 ms | ok |
| two-source-report | gateway | 8 | search:tool_search | 2569 | 230 | 32 ms | ok |
| two-source-report | gateway | 9 | describe:tool_describe | 2562 | 564 | 7 ms | ok |
| two-source-report | gateway | 10 | dispatch:tool_dispatch | 2630 | 39 | 15 ms | ok |
| two-source-report | gateway | 11 | search:tool_search | 2568 | 181 | 69 ms | ok |
| two-source-report | gateway | 12 | describe:tool_describe | 2562 | 867 | 12 ms | ok |
| two-source-report | gateway | 13 | dispatch:tool_dispatch | 2581 | 302 | 14 ms | ok |
| two-source-report | gateway | 14 | search:tool_search | 2567 | 175 | 40 ms | ok |
| two-source-report | gateway | 15 | describe:tool_describe | 2562 | 854 | 34 ms | ok |
| two-source-report | gateway | 16 | dispatch:tool_dispatch | 2610 | 306 | 105 ms | ok |
| two-source-report | gateway | 17 | dispatch:tool_dispatch | 2588 | 224 | 31 ms | ok |
| two-source-report | gateway | 18 | search:tool_search | 2569 | 182 | 40 ms | ok |
| two-source-report | gateway | 19 | describe:tool_describe | 2562 | 738 | 14 ms | ok |
| two-source-report | gateway | 20 | dispatch:tool_dispatch | 2580 | 175 | 39 ms | ok |
| two-source-report | coding | 1 | memory_list | 21023 | 405 | 22 ms | ok |
| two-source-report | coding | 2 | memory_get | 21021 | 206 | 20 ms | ok |
| two-source-report | coding | 3 | memory_get | 21021 | 208 | 6 ms | ok |
| two-source-report | coding | 4 | fs_write | 21062 | 39 | 10 ms | ok |
| two-source-report | coding | 5 | fs_read | 21013 | 297 | 8 ms | ok |
| two-source-report | coding | 6 | memory_set | 21043 | 306 | 38 ms | ok |
| two-source-report | coding | 7 | memory_get | 21020 | 224 | 19 ms | ok |
| two-source-report | coding | 8 | fs_list | 21013 | 175 | 12 ms | ok |
| two-source-report | full | 1 | memory_list | 196317 | 399 | 129 ms | ok |
| two-source-report | full | 2 | memory_get | 196315 | 204 | 4 ms | ok |
| two-source-report | full | 3 | memory_get | 196315 | 205 | 20 ms | ok |
| two-source-report | full | 4 | fs_write | 196356 | 38 | 27 ms | ok |
| two-source-report | full | 5 | fs_read | 196307 | 296 | 11 ms | ok |
| two-source-report | full | 6 | memory_set | 196337 | 304 | 86 ms | ok |
| two-source-report | full | 7 | memory_get | 196314 | 224 | 9 ms | ok |
| two-source-report | full | 8 | fs_list | 196307 | 174 | 10 ms | ok |
| consent-action | gateway | 1 | search:tool_search | 2567 | 175 | 26 ms | ok |
| consent-action | gateway | 2 | describe:tool_describe | 2562 | 854 | 13 ms | ok |
| consent-action | gateway | 3 | dispatch:tool_dispatch | 2598 | 293 | 43 ms | ok |
| consent-action | gateway | 4 | search:tool_search | 2568 | 179 | 33 ms | ok |
| consent-action | gateway | 5 | describe:tool_describe | 2562 | 345 | 5 ms | ok |
| consent-action | gateway | 6 | dispatch:tool_dispatch | 2588 | 211 | 29 ms | ok |
| consent-action | gateway | 7 | search:tool_search | 2568 | 178 | 69 ms | ok |
| consent-action | gateway | 8 | describe:tool_describe | 2562 | 729 | 12 ms | ok |
| consent-action | gateway | 9 | dispatch:tool_dispatch | 2589 | 293 | 91 ms | ok |
| consent-action | gateway | 10 | search:tool_search | 2568 | 176 | 35 ms | ok |
| consent-action | gateway | 11 | describe:tool_describe | 2562 | 343 | 8 ms | ok |
| consent-action | gateway | 12 | dispatch:tool_dispatch | 2588 | 168 | 18 ms | error |
| consent-action | gateway | 13 | dispatch:tool_dispatch | 2588 | 102 | 18 ms | error |
| consent-action | gateway | 14 | dispatch:tool_dispatch | 2588 | 38 | 67 ms | ok |
| consent-action | gateway | 15 | dispatch:tool_dispatch | 2588 | 97 | 32 ms | error |
| consent-action | gateway | 16 | dispatch:tool_dispatch | 2603 | 301 | 42 ms | ok |
| consent-action | gateway | 17 | dispatch:tool_dispatch | 2589 | 217 | 11 ms | ok |
| consent-action | coding | 1 | memory_set | 21030 | 293 | 61 ms | ok |
| consent-action | coding | 2 | memory_get | 21020 | 211 | 6 ms | ok |
| consent-action | coding | 3 | memory_list | 21022 | 293 | 33 ms | ok |
| consent-action | coding | 4 | memory_delete | 21020 | 168 | 14 ms | error |
| consent-action | coding | 5 | memory_delete | 21020 | 105 | 22 ms | error |
| consent-action | coding | 6 | memory_delete | 21020 | 38 | 25 ms | ok |
| consent-action | coding | 7 | memory_get | 21020 | 97 | 29 ms | error |
| consent-action | coding | 8 | memory_set | 21036 | 303 | 140 ms | ok |
| consent-action | coding | 9 | memory_get | 21021 | 219 | 11 ms | ok |
| consent-action | full | 1 | memory_set | 196324 | 289 | 134 ms | ok |
| consent-action | full | 2 | memory_get | 196314 | 209 | 6 ms | ok |
| consent-action | full | 3 | memory_list | 196316 | 290 | 38 ms | ok |
| consent-action | full | 4 | memory_delete | 196314 | 168 | 7 ms | error |
| consent-action | full | 5 | memory_delete | 196314 | 101 | 33 ms | error |
| consent-action | full | 6 | memory_delete | 196314 | 37 | 35 ms | ok |
| consent-action | full | 7 | memory_get | 196314 | 96 | 11 ms | error |
| consent-action | full | 8 | memory_set | 196330 | 297 | 64 ms | ok |
| consent-action | full | 9 | memory_get | 196315 | 215 | 12 ms | ok |

