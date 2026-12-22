# Task cost evaluation (R15)

Five realistic tasks, 6-12 steps each, run against the real server in three profiles. Every token number comes from the server trace: `tools/list` results are measured into custom trace events, and `tools/call` events measure arguments and response content with `tokensMeasured: true`. The tokenizer is `gpt-tokenizer` r50k_base (lazy-loaded lighter BPE route; version in `tasks.json`).

Compared with R14: R14 counted `o200k_base` in this script on raw JSON-RPC/HTTP bodies. R15 uses the lighter `r50k_base` in the server, takes the schema from the server `tools/list` trace, input from measured arguments (without the JSON-RPC envelope), and output from measured response content (without the HTTP/JSON-RPC envelope). Those three differences explain the change in every row.

R15 vs R14 average total tokens per task: gateway 58,355 → 59,840 (+2.5%); coding 159,118 → 176,391 (+10.9%); full 1,353,728 → 1,618,452 (+19.6%).

| Task | Profile | Input tokens | Output tokens | Total tokens | Calls | Redundant | Time | Result |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | --- |
| Znajdź plik i popraw błąd | gateway | 56606 | 8878 | 65484 | 22 | 0 | 2285 ms | ok |
| Znajdź plik i popraw błąd | coding | 168145 | 2090 | 170235 | 8 | 0 | 781 ms | ok |
| Znajdź plik i popraw błąd | full | 1574913 | 2087 | 1577000 | 8 | 0 | 515 ms | ok |
| Sprawdź stan instalacji i napraw | gateway | 56546 | 16995 | 73541 | 22 | 0 | 2778 ms | ok |
| Sprawdź stan instalacji i napraw | coding | 168090 | 11498 | 179588 | 8 | 0 | 1025 ms | ok |
| Sprawdź stan instalacji i napraw | full | 1574861 | 11531 | 1586392 | 8 | 0 | 1153 ms | ok |
| Uratuj pamięć i sprawdź jakość | gateway | 46374 | 6629 | 53003 | 18 | 0 | 591 ms | ok |
| Uratuj pamięć i sprawdź jakość | coding | 168186 | 2944 | 171130 | 8 | 0 | 353 ms | ok |
| Uratuj pamięć i sprawdź jakość | full | 1574956 | 3565 | 1578521 | 8 | 0 | 235 ms | ok |
| Przygotuj raport z dwóch źródeł | gateway | 51538 | 7091 | 58629 | 20 | 0 | 773 ms | ok |
| Przygotuj raport z dwóch źródeł | coding | 168216 | 1856 | 170072 | 8 | 0 | 115 ms | ok |
| Przygotuj raport z dwóch źródeł | full | 1574984 | 1841 | 1576825 | 8 | 0 | 212 ms | ok |
| Przejdź przez zgodę na akcję nieodwracalną | gateway | 43838 | 4705 | 48543 | 17 | 0 | 713 ms | ok |
| Przejdź przez zgodę na akcję nieodwracalną | coding | 189209 | 1721 | 190930 | 9 | 0 | 311 ms | ok |
| Przejdź przez zgodę na akcję nieodwracalną | full | 1771823 | 1701 | 1773524 | 9 | 0 | 313 ms | ok |

## Per-step measured tokens

| Task | Profile | Step | Tool | Input | Output | Time | OK |
| --- | --- | ---: | --- | ---: | ---: | ---: | --- |
| fix-bug | gateway | 1 | search:tool_search | 2569 | 182 | 484 ms | ok |
| fix-bug | gateway | 2 | describe:tool_describe | 2562 | 738 | 16 ms | ok |
| fix-bug | gateway | 3 | dispatch:tool_dispatch | 2582 | 360 | 102 ms | ok |
| fix-bug | gateway | 4 | search:tool_search | 2570 | 179 | 102 ms | ok |
| fix-bug | gateway | 5 | describe:tool_describe | 2563 | 912 | 5 ms | ok |
| fix-bug | gateway | 6 | dispatch:tool_dispatch | 2583 | 170 | 14 ms | ok |
| fix-bug | gateway | 7 | search:tool_search | 2568 | 181 | 89 ms | ok |
| fix-bug | gateway | 8 | describe:tool_describe | 2562 | 867 | 19 ms | ok |
| fix-bug | gateway | 9 | dispatch:tool_dispatch | 2581 | 263 | 46 ms | ok |
| fix-bug | gateway | 10 | search:tool_search | 2570 | 225 | 105 ms | ok |
| fix-bug | gateway | 11 | describe:tool_describe | 2563 | 374 | 18 ms | ok |
| fix-bug | gateway | 12 | dispatch:tool_dispatch | 2577 | 248 | 49 ms | ok |
| fix-bug | gateway | 13 | search:tool_search | 2569 | 183 | 186 ms | ok |
| fix-bug | gateway | 14 | describe:tool_describe | 2562 | 800 | 6 ms | ok |
| fix-bug | gateway | 15 | dispatch:tool_dispatch | 2597 | 40 | 77 ms | ok |
| fix-bug | gateway | 16 | dispatch:tool_dispatch | 2581 | 276 | 279 ms | ok |
| fix-bug | gateway | 17 | search:tool_search | 2569 | 185 | 72 ms | ok |
| fix-bug | gateway | 18 | describe:tool_describe | 2562 | 944 | 4 ms | ok |
| fix-bug | gateway | 19 | dispatch:tool_dispatch | 2581 | 426 | 455 ms | ok |
| fix-bug | gateway | 20 | search:tool_search | 2567 | 175 | 86 ms | ok |
| fix-bug | gateway | 21 | describe:tool_describe | 2562 | 854 | 10 ms | ok |
| fix-bug | gateway | 22 | dispatch:tool_dispatch | 2606 | 296 | 61 ms | ok |
| fix-bug | coding | 1 | fs_list | 21015 | 364 | 46 ms | ok |
| fix-bug | coding | 2 | fs_grep | 21014 | 171 | 33 ms | ok |
| fix-bug | coding | 3 | fs_read | 21013 | 263 | 41 ms | ok |
| fix-bug | coding | 4 | test_detect | 21008 | 243 | 40 ms | ok |
| fix-bug | coding | 5 | fs_edit | 21029 | 40 | 30 ms | ok |
| fix-bug | coding | 6 | fs_read | 21013 | 282 | 91 ms | ok |
| fix-bug | coding | 7 | test_run | 21014 | 431 | 494 ms | ok |
| fix-bug | coding | 8 | memory_set | 21039 | 296 | 6 ms | ok |
| fix-bug | full | 1 | fs_list | 196861 | 365 | 8 ms | ok |
| fix-bug | full | 2 | fs_grep | 196860 | 174 | 12 ms | ok |
| fix-bug | full | 3 | fs_read | 196859 | 260 | 4 ms | ok |
| fix-bug | full | 4 | test_detect | 196854 | 248 | 5 ms | ok |
| fix-bug | full | 5 | fs_edit | 196875 | 39 | 6 ms | ok |
| fix-bug | full | 6 | fs_read | 196859 | 276 | 27 ms | ok |
| fix-bug | full | 7 | test_run | 196860 | 431 | 420 ms | ok |
| fix-bug | full | 8 | memory_set | 196885 | 294 | 33 ms | ok |
| repair-install | gateway | 1 | search:tool_search | 2568 | 180 | 98 ms | ok |
| repair-install | gateway | 2 | describe:tool_describe | 2563 | 200 | 8 ms | ok |
| repair-install | gateway | 3 | dispatch:tool_dispatch | 2566 | 9126 | 316 ms | ok |
| repair-install | gateway | 4 | search:tool_search | 2569 | 365 | 164 ms | ok |
| repair-install | gateway | 5 | describe:tool_describe | 2562 | 478 | 40 ms | ok |
| repair-install | gateway | 6 | dispatch:tool_dispatch | 2565 | 700 | 1231 ms | ok |
| repair-install | gateway | 7 | search:tool_search | 2569 | 182 | 79 ms | ok |
| repair-install | gateway | 8 | describe:tool_describe | 2562 | 738 | 6 ms | ok |
| repair-install | gateway | 9 | dispatch:tool_dispatch | 2578 | 126 | 10 ms | ok |
| repair-install | gateway | 10 | search:tool_search | 2569 | 230 | 95 ms | ok |
| repair-install | gateway | 11 | describe:tool_describe | 2562 | 564 | 4 ms | ok |
| repair-install | gateway | 12 | dispatch:tool_dispatch | 2593 | 40 | 102 ms | ok |
| repair-install | gateway | 13 | search:tool_search | 2568 | 181 | 38 ms | ok |
| repair-install | gateway | 14 | describe:tool_describe | 2562 | 867 | 4 ms | ok |
| repair-install | gateway | 15 | dispatch:tool_dispatch | 2582 | 267 | 17 ms | ok |
| repair-install | gateway | 16 | dispatch:tool_dispatch | 2565 | 700 | 356 ms | ok |
| repair-install | gateway | 17 | search:tool_search | 2567 | 175 | 50 ms | ok |
| repair-install | gateway | 18 | describe:tool_describe | 2562 | 854 | 50 ms | ok |
| repair-install | gateway | 19 | dispatch:tool_dispatch | 2598 | 288 | 23 ms | ok |
| repair-install | gateway | 20 | search:tool_search | 2568 | 179 | 37 ms | ok |
| repair-install | gateway | 21 | describe:tool_describe | 2562 | 345 | 15 ms | ok |
| repair-install | gateway | 22 | dispatch:tool_dispatch | 2586 | 210 | 35 ms | ok |
| repair-install | coding | 1 | env_overview | 20997 | 9165 | 198 ms | ok |
| repair-install | coding | 2 | env_check | 20997 | 700 | 403 ms | ok |
| repair-install | coding | 3 | fs_list | 21011 | 128 | 19 ms | ok |
| repair-install | coding | 4 | fs_write | 21025 | 40 | 19 ms | ok |
| repair-install | coding | 5 | fs_read | 21014 | 267 | 5 ms | ok |
| repair-install | coding | 6 | env_check | 20997 | 700 | 329 ms | ok |
| repair-install | coding | 7 | memory_set | 21031 | 288 | 33 ms | ok |
| repair-install | coding | 8 | memory_get | 21018 | 210 | 19 ms | ok |
| repair-install | full | 1 | env_overview | 196844 | 9203 | 348 ms | ok |
| repair-install | full | 2 | env_check | 196844 | 700 | 365 ms | ok |
| repair-install | full | 3 | fs_list | 196857 | 125 | 12 ms | ok |
| repair-install | full | 4 | fs_write | 196871 | 39 | 9 ms | ok |
| repair-install | full | 5 | fs_read | 196860 | 268 | 20 ms | ok |
| repair-install | full | 6 | env_check | 196844 | 700 | 336 ms | ok |
| repair-install | full | 7 | memory_set | 196877 | 286 | 53 ms | ok |
| repair-install | full | 8 | memory_get | 196864 | 210 | 10 ms | ok |
| rescue-memory | gateway | 1 | search:tool_search | 2568 | 178 | 39 ms | ok |
| rescue-memory | gateway | 2 | describe:tool_describe | 2562 | 729 | 44 ms | ok |
| rescue-memory | gateway | 3 | dispatch:tool_dispatch | 2589 | 296 | 28 ms | ok |
| rescue-memory | gateway | 4 | search:tool_search | 2568 | 179 | 43 ms | ok |
| rescue-memory | gateway | 5 | describe:tool_describe | 2562 | 345 | 9 ms | ok |
| rescue-memory | gateway | 6 | dispatch:tool_dispatch | 2589 | 238 | 33 ms | ok |
| rescue-memory | gateway | 7 | search:tool_search | 2567 | 172 | 72 ms | ok |
| rescue-memory | gateway | 8 | describe:tool_describe | 2562 | 903 | 20 ms | ok |
| rescue-memory | gateway | 9 | dispatch:tool_dispatch | 2574 | 340 | 67 ms | ok |
| rescue-memory | gateway | 10 | search:tool_search | 2567 | 175 | 57 ms | ok |
| rescue-memory | gateway | 11 | describe:tool_describe | 2562 | 854 | 26 ms | ok |
| rescue-memory | gateway | 12 | dispatch:tool_dispatch | 2620 | 335 | 31 ms | ok |
| rescue-memory | gateway | 13 | dispatch:tool_dispatch | 2590 | 249 | 21 ms | ok |
| rescue-memory | gateway | 14 | dispatch:tool_dispatch | 2576 | 502 | 26 ms | ok |
| rescue-memory | gateway | 15 | dispatch:tool_dispatch | 2590 | 299 | 13 ms | ok |
| rescue-memory | gateway | 16 | search:tool_search | 2569 | 230 | 45 ms | ok |
| rescue-memory | gateway | 17 | describe:tool_describe | 2562 | 564 | 8 ms | ok |
| rescue-memory | gateway | 18 | dispatch:tool_dispatch | 2597 | 41 | 9 ms | ok |
| rescue-memory | coding | 1 | memory_list | 21022 | 296 | 132 ms | ok |
| rescue-memory | coding | 2 | memory_get | 21021 | 240 | 7 ms | ok |
| rescue-memory | coding | 3 | memory_search | 21007 | 661 | 23 ms | ok |
| rescue-memory | coding | 4 | memory_set | 21053 | 335 | 49 ms | ok |
| rescue-memory | coding | 5 | memory_get | 21022 | 249 | 9 ms | ok |
| rescue-memory | coding | 6 | memory_search | 21009 | 823 | 28 ms | ok |
| rescue-memory | coding | 7 | memory_list | 21023 | 299 | 62 ms | ok |
| rescue-memory | coding | 8 | fs_write | 21029 | 41 | 43 ms | ok |
| rescue-memory | full | 1 | memory_list | 196868 | 293 | 13 ms | ok |
| rescue-memory | full | 2 | memory_get | 196867 | 237 | 6 ms | ok |
| rescue-memory | full | 3 | memory_search | 196854 | 979 | 24 ms | ok |
| rescue-memory | full | 4 | memory_set | 196899 | 333 | 97 ms | ok |
| rescue-memory | full | 5 | memory_get | 196868 | 249 | 15 ms | ok |
| rescue-memory | full | 6 | memory_search | 196856 | 1138 | 17 ms | ok |
| rescue-memory | full | 7 | memory_list | 196869 | 296 | 9 ms | ok |
| rescue-memory | full | 8 | fs_write | 196875 | 40 | 54 ms | ok |
| two-source-report | gateway | 1 | search:tool_search | 2568 | 178 | 74 ms | ok |
| two-source-report | gateway | 2 | describe:tool_describe | 2562 | 729 | 15 ms | ok |
| two-source-report | gateway | 3 | dispatch:tool_dispatch | 2590 | 405 | 25 ms | ok |
| two-source-report | gateway | 4 | search:tool_search | 2568 | 179 | 68 ms | ok |
| two-source-report | gateway | 5 | describe:tool_describe | 2562 | 345 | 4 ms | ok |
| two-source-report | gateway | 6 | dispatch:tool_dispatch | 2589 | 207 | 8 ms | ok |
| two-source-report | gateway | 7 | dispatch:tool_dispatch | 2589 | 207 | 11 ms | ok |
| two-source-report | gateway | 8 | search:tool_search | 2569 | 230 | 80 ms | ok |
| two-source-report | gateway | 9 | describe:tool_describe | 2562 | 564 | 13 ms | ok |
| two-source-report | gateway | 10 | dispatch:tool_dispatch | 2630 | 39 | 32 ms | ok |
| two-source-report | gateway | 11 | search:tool_search | 2568 | 181 | 47 ms | ok |
| two-source-report | gateway | 12 | describe:tool_describe | 2562 | 867 | 7 ms | ok |
| two-source-report | gateway | 13 | dispatch:tool_dispatch | 2581 | 302 | 67 ms | ok |
| two-source-report | gateway | 14 | search:tool_search | 2567 | 175 | 64 ms | ok |
| two-source-report | gateway | 15 | describe:tool_describe | 2562 | 854 | 17 ms | ok |
| two-source-report | gateway | 16 | dispatch:tool_dispatch | 2610 | 308 | 26 ms | ok |
| two-source-report | gateway | 17 | dispatch:tool_dispatch | 2588 | 226 | 43 ms | ok |
| two-source-report | gateway | 18 | search:tool_search | 2569 | 182 | 96 ms | ok |
| two-source-report | gateway | 19 | describe:tool_describe | 2562 | 738 | 38 ms | ok |
| two-source-report | gateway | 20 | dispatch:tool_dispatch | 2580 | 175 | 38 ms | ok |
| two-source-report | coding | 1 | memory_list | 21023 | 405 | 8 ms | ok |
| two-source-report | coding | 2 | memory_get | 21021 | 204 | 7 ms | ok |
| two-source-report | coding | 3 | memory_get | 21021 | 206 | 4 ms | ok |
| two-source-report | coding | 4 | fs_write | 21062 | 39 | 13 ms | ok |
| two-source-report | coding | 5 | fs_read | 21013 | 297 | 5 ms | ok |
| two-source-report | coding | 6 | memory_set | 21043 | 306 | 50 ms | ok |
| two-source-report | coding | 7 | memory_get | 21020 | 224 | 11 ms | ok |
| two-source-report | coding | 8 | fs_list | 21013 | 175 | 17 ms | ok |
| two-source-report | full | 1 | memory_list | 196869 | 399 | 60 ms | ok |
| two-source-report | full | 2 | memory_get | 196867 | 203 | 10 ms | ok |
| two-source-report | full | 3 | memory_get | 196867 | 207 | 6 ms | ok |
| two-source-report | full | 4 | fs_write | 196908 | 38 | 8 ms | ok |
| two-source-report | full | 5 | fs_read | 196859 | 296 | 39 ms | ok |
| two-source-report | full | 6 | memory_set | 196889 | 302 | 18 ms | ok |
| two-source-report | full | 7 | memory_get | 196866 | 222 | 60 ms | ok |
| two-source-report | full | 8 | fs_list | 196859 | 174 | 11 ms | ok |
| consent-action | gateway | 1 | search:tool_search | 2567 | 175 | 69 ms | ok |
| consent-action | gateway | 2 | describe:tool_describe | 2562 | 854 | 36 ms | ok |
| consent-action | gateway | 3 | dispatch:tool_dispatch | 2598 | 293 | 57 ms | ok |
| consent-action | gateway | 4 | search:tool_search | 2568 | 179 | 62 ms | ok |
| consent-action | gateway | 5 | describe:tool_describe | 2562 | 345 | 16 ms | ok |
| consent-action | gateway | 6 | dispatch:tool_dispatch | 2588 | 211 | 84 ms | ok |
| consent-action | gateway | 7 | search:tool_search | 2568 | 178 | 63 ms | ok |
| consent-action | gateway | 8 | describe:tool_describe | 2562 | 729 | 4 ms | ok |
| consent-action | gateway | 9 | dispatch:tool_dispatch | 2589 | 293 | 51 ms | ok |
| consent-action | gateway | 10 | search:tool_search | 2568 | 176 | 69 ms | ok |
| consent-action | gateway | 11 | describe:tool_describe | 2562 | 343 | 6 ms | ok |
| consent-action | gateway | 12 | dispatch:tool_dispatch | 2588 | 168 | 17 ms | error |
| consent-action | gateway | 13 | dispatch:tool_dispatch | 2588 | 108 | 32 ms | error |
| consent-action | gateway | 14 | dispatch:tool_dispatch | 2588 | 38 | 43 ms | ok |
| consent-action | gateway | 15 | dispatch:tool_dispatch | 2588 | 97 | 11 ms | error |
| consent-action | gateway | 16 | dispatch:tool_dispatch | 2603 | 301 | 16 ms | ok |
| consent-action | gateway | 17 | dispatch:tool_dispatch | 2589 | 217 | 77 ms | ok |
| consent-action | coding | 1 | memory_set | 21030 | 293 | 81 ms | ok |
| consent-action | coding | 2 | memory_get | 21020 | 211 | 12 ms | ok |
| consent-action | coding | 3 | memory_list | 21022 | 293 | 50 ms | ok |
| consent-action | coding | 4 | memory_delete | 21020 | 168 | 17 ms | error |
| consent-action | coding | 5 | memory_delete | 21020 | 103 | 32 ms | error |
| consent-action | coding | 6 | memory_delete | 21020 | 38 | 72 ms | ok |
| consent-action | coding | 7 | memory_get | 21020 | 97 | 6 ms | error |
| consent-action | coding | 8 | memory_set | 21036 | 301 | 11 ms | ok |
| consent-action | coding | 9 | memory_get | 21021 | 217 | 30 ms | ok |
| consent-action | full | 1 | memory_set | 196876 | 289 | 87 ms | ok |
| consent-action | full | 2 | memory_get | 196866 | 209 | 10 ms | ok |
| consent-action | full | 3 | memory_list | 196868 | 290 | 81 ms | ok |
| consent-action | full | 4 | memory_delete | 196866 | 168 | 8 ms | error |
| consent-action | full | 5 | memory_delete | 196866 | 100 | 6 ms | error |
| consent-action | full | 6 | memory_delete | 196866 | 37 | 53 ms | ok |
| consent-action | full | 7 | memory_get | 196866 | 96 | 7 ms | error |
| consent-action | full | 8 | memory_set | 196882 | 297 | 55 ms | ok |
| consent-action | full | 9 | memory_get | 196867 | 215 | 6 ms | ok |

