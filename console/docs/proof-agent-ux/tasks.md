# Task cost evaluation (R15)

Five realistic tasks, 6-12 steps each, run against the real server in three profiles. Every token number comes from the server trace: `tools/list` results are measured into custom trace events, and `tools/call` events measure arguments and response content with `tokensMeasured: true`. The tokenizer is `gpt-tokenizer` r50k_base (lazy-loaded lighter BPE route; version in `tasks.json`).

Compared with R14: R14 counted `o200k_base` in this script on raw JSON-RPC/HTTP bodies. R15 uses the lighter `r50k_base` in the server, takes the schema from the server `tools/list` trace, input from measured arguments (without the JSON-RPC envelope), and output from measured response content (without the HTTP/JSON-RPC envelope). Those three differences explain the change in every row.

R15 vs R14 average total tokens per task: gateway 58,355 → 59,838 (+2.5%); coding 159,118 → 176,389 (+10.9%); full 1,353,728 → 1,618,442 (+19.6%).

| Task | Profile | Input tokens | Output tokens | Total tokens | Calls | Redundant | Time | Result |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | --- |
| Znajdź plik i popraw błąd | gateway | 56606 | 8882 | 65488 | 22 | 0 | 501 ms | ok |
| Znajdź plik i popraw błąd | coding | 168145 | 2081 | 170226 | 8 | 0 | 150 ms | ok |
| Znajdź plik i popraw błąd | full | 1574905 | 2076 | 1576981 | 8 | 0 | 152 ms | ok |
| Sprawdź stan instalacji i napraw | gateway | 56546 | 16977 | 73523 | 22 | 0 | 413 ms | ok |
| Sprawdź stan instalacji i napraw | coding | 168090 | 11476 | 179566 | 8 | 0 | 237 ms | ok |
| Sprawdź stan instalacji i napraw | full | 1574853 | 11505 | 1586358 | 8 | 0 | 236 ms | ok |
| Uratuj pamięć i sprawdź jakość | gateway | 46374 | 6628 | 53002 | 18 | 0 | 364 ms | ok |
| Uratuj pamięć i sprawdź jakość | coding | 168186 | 2942 | 171128 | 8 | 0 | 28 ms | ok |
| Uratuj pamięć i sprawdź jakość | full | 1574948 | 3565 | 1578513 | 8 | 0 | 36 ms | ok |
| Przygotuj raport z dwóch źródeł | gateway | 51538 | 7083 | 58621 | 20 | 0 | 154 ms | ok |
| Przygotuj raport z dwóch źródeł | coding | 168216 | 1864 | 170080 | 8 | 0 | 28 ms | ok |
| Przygotuj raport z dwóch źródeł | full | 1574976 | 1839 | 1576815 | 8 | 0 | 29 ms | ok |
| Przejdź przez zgodę na akcję nieodwracalną | gateway | 43838 | 4716 | 48554 | 17 | 0 | 135 ms | ok |
| Przejdź przez zgodę na akcję nieodwracalną | coding | 189209 | 1737 | 190946 | 9 | 0 | 38 ms | ok |
| Przejdź przez zgodę na akcję nieodwracalną | full | 1771814 | 1730 | 1773544 | 9 | 0 | 42 ms | ok |

## Per-step measured tokens

| Task | Profile | Step | Tool | Input | Output | Time | OK |
| --- | --- | ---: | --- | ---: | ---: | ---: | --- |
| fix-bug | gateway | 1 | search:tool_search | 2569 | 182 | 143 ms | ok |
| fix-bug | gateway | 2 | describe:tool_describe | 2562 | 738 | 4 ms | ok |
| fix-bug | gateway | 3 | dispatch:tool_dispatch | 2582 | 360 | 9 ms | ok |
| fix-bug | gateway | 4 | search:tool_search | 2570 | 179 | 37 ms | ok |
| fix-bug | gateway | 5 | describe:tool_describe | 2563 | 912 | 3 ms | ok |
| fix-bug | gateway | 6 | dispatch:tool_dispatch | 2583 | 170 | 8 ms | ok |
| fix-bug | gateway | 7 | search:tool_search | 2568 | 181 | 16 ms | ok |
| fix-bug | gateway | 8 | describe:tool_describe | 2562 | 867 | 3 ms | ok |
| fix-bug | gateway | 9 | dispatch:tool_dispatch | 2581 | 263 | 8 ms | ok |
| fix-bug | gateway | 10 | search:tool_search | 2570 | 225 | 19 ms | ok |
| fix-bug | gateway | 11 | describe:tool_describe | 2563 | 374 | 2 ms | ok |
| fix-bug | gateway | 12 | dispatch:tool_dispatch | 2577 | 248 | 7 ms | ok |
| fix-bug | gateway | 13 | search:tool_search | 2569 | 183 | 18 ms | ok |
| fix-bug | gateway | 14 | describe:tool_describe | 2562 | 800 | 3 ms | ok |
| fix-bug | gateway | 15 | dispatch:tool_dispatch | 2597 | 40 | 8 ms | ok |
| fix-bug | gateway | 16 | dispatch:tool_dispatch | 2581 | 276 | 6 ms | ok |
| fix-bug | gateway | 17 | search:tool_search | 2569 | 185 | 18 ms | ok |
| fix-bug | gateway | 18 | describe:tool_describe | 2562 | 944 | 3 ms | ok |
| fix-bug | gateway | 19 | dispatch:tool_dispatch | 2581 | 430 | 146 ms | ok |
| fix-bug | gateway | 20 | search:tool_search | 2567 | 175 | 26 ms | ok |
| fix-bug | gateway | 21 | describe:tool_describe | 2562 | 854 | 2 ms | ok |
| fix-bug | gateway | 22 | dispatch:tool_dispatch | 2606 | 296 | 12 ms | ok |
| fix-bug | coding | 1 | fs_list | 21015 | 364 | 4 ms | ok |
| fix-bug | coding | 2 | fs_grep | 21014 | 171 | 5 ms | ok |
| fix-bug | coding | 3 | fs_read | 21013 | 263 | 5 ms | ok |
| fix-bug | coding | 4 | test_detect | 21008 | 244 | 8 ms | ok |
| fix-bug | coding | 5 | fs_edit | 21029 | 40 | 4 ms | ok |
| fix-bug | coding | 6 | fs_read | 21013 | 282 | 4 ms | ok |
| fix-bug | coding | 7 | test_run | 21014 | 421 | 116 ms | ok |
| fix-bug | coding | 8 | memory_set | 21039 | 296 | 4 ms | ok |
| fix-bug | full | 1 | fs_list | 196860 | 365 | 4 ms | ok |
| fix-bug | full | 2 | fs_grep | 196859 | 174 | 4 ms | ok |
| fix-bug | full | 3 | fs_read | 196858 | 260 | 3 ms | ok |
| fix-bug | full | 4 | test_detect | 196853 | 249 | 4 ms | ok |
| fix-bug | full | 5 | fs_edit | 196874 | 39 | 3 ms | ok |
| fix-bug | full | 6 | fs_read | 196858 | 276 | 3 ms | ok |
| fix-bug | full | 7 | test_run | 196859 | 421 | 127 ms | ok |
| fix-bug | full | 8 | memory_set | 196884 | 292 | 4 ms | ok |
| repair-install | gateway | 1 | search:tool_search | 2568 | 180 | 24 ms | ok |
| repair-install | gateway | 2 | describe:tool_describe | 2563 | 200 | 2 ms | ok |
| repair-install | gateway | 3 | dispatch:tool_dispatch | 2566 | 9126 | 15 ms | ok |
| repair-install | gateway | 4 | search:tool_search | 2569 | 365 | 16 ms | ok |
| repair-install | gateway | 5 | describe:tool_describe | 2562 | 478 | 3 ms | ok |
| repair-install | gateway | 6 | dispatch:tool_dispatch | 2565 | 689 | 119 ms | ok |
| repair-install | gateway | 7 | search:tool_search | 2569 | 182 | 18 ms | ok |
| repair-install | gateway | 8 | describe:tool_describe | 2562 | 738 | 2 ms | ok |
| repair-install | gateway | 9 | dispatch:tool_dispatch | 2578 | 126 | 5 ms | ok |
| repair-install | gateway | 10 | search:tool_search | 2569 | 230 | 23 ms | ok |
| repair-install | gateway | 11 | describe:tool_describe | 2562 | 564 | 3 ms | ok |
| repair-install | gateway | 12 | dispatch:tool_dispatch | 2593 | 40 | 6 ms | ok |
| repair-install | gateway | 13 | search:tool_search | 2568 | 181 | 15 ms | ok |
| repair-install | gateway | 14 | describe:tool_describe | 2562 | 867 | 2 ms | ok |
| repair-install | gateway | 15 | dispatch:tool_dispatch | 2582 | 267 | 6 ms | ok |
| repair-install | gateway | 16 | dispatch:tool_dispatch | 2565 | 689 | 103 ms | ok |
| repair-install | gateway | 17 | search:tool_search | 2567 | 175 | 19 ms | ok |
| repair-install | gateway | 18 | describe:tool_describe | 2562 | 854 | 2 ms | ok |
| repair-install | gateway | 19 | dispatch:tool_dispatch | 2598 | 290 | 6 ms | ok |
| repair-install | gateway | 20 | search:tool_search | 2568 | 179 | 18 ms | ok |
| repair-install | gateway | 21 | describe:tool_describe | 2562 | 345 | 2 ms | ok |
| repair-install | gateway | 22 | dispatch:tool_dispatch | 2586 | 212 | 4 ms | ok |
| repair-install | coding | 1 | env_overview | 20997 | 9165 | 11 ms | ok |
| repair-install | coding | 2 | env_check | 20997 | 689 | 107 ms | ok |
| repair-install | coding | 3 | fs_list | 21011 | 128 | 3 ms | ok |
| repair-install | coding | 4 | fs_write | 21025 | 40 | 3 ms | ok |
| repair-install | coding | 5 | fs_read | 21014 | 267 | 3 ms | ok |
| repair-install | coding | 6 | env_check | 20997 | 689 | 103 ms | ok |
| repair-install | coding | 7 | memory_set | 21031 | 288 | 4 ms | ok |
| repair-install | coding | 8 | memory_get | 21018 | 210 | 3 ms | ok |
| repair-install | full | 1 | env_overview | 196843 | 9203 | 11 ms | ok |
| repair-install | full | 2 | env_check | 196843 | 689 | 104 ms | ok |
| repair-install | full | 3 | fs_list | 196856 | 125 | 4 ms | ok |
| repair-install | full | 4 | fs_write | 196870 | 39 | 4 ms | ok |
| repair-install | full | 5 | fs_read | 196859 | 268 | 3 ms | ok |
| repair-install | full | 6 | env_check | 196843 | 689 | 104 ms | ok |
| repair-install | full | 7 | memory_set | 196876 | 284 | 4 ms | ok |
| repair-install | full | 8 | memory_get | 196863 | 208 | 2 ms | ok |
| rescue-memory | gateway | 1 | search:tool_search | 2568 | 178 | 17 ms | ok |
| rescue-memory | gateway | 2 | describe:tool_describe | 2562 | 729 | 2 ms | ok |
| rescue-memory | gateway | 3 | dispatch:tool_dispatch | 2589 | 296 | 6 ms | ok |
| rescue-memory | gateway | 4 | search:tool_search | 2568 | 179 | 17 ms | ok |
| rescue-memory | gateway | 5 | describe:tool_describe | 2562 | 345 | 5 ms | ok |
| rescue-memory | gateway | 6 | dispatch:tool_dispatch | 2589 | 237 | 5 ms | ok |
| rescue-memory | gateway | 7 | search:tool_search | 2567 | 172 | 18 ms | ok |
| rescue-memory | gateway | 8 | describe:tool_describe | 2562 | 903 | 3 ms | ok |
| rescue-memory | gateway | 9 | dispatch:tool_dispatch | 2574 | 340 | 92 ms | ok |
| rescue-memory | gateway | 10 | search:tool_search | 2567 | 175 | 18 ms | ok |
| rescue-memory | gateway | 11 | describe:tool_describe | 2562 | 854 | 2 ms | ok |
| rescue-memory | gateway | 12 | dispatch:tool_dispatch | 2620 | 335 | 8 ms | ok |
| rescue-memory | gateway | 13 | dispatch:tool_dispatch | 2590 | 249 | 5 ms | ok |
| rescue-memory | gateway | 14 | dispatch:tool_dispatch | 2576 | 502 | 119 ms | ok |
| rescue-memory | gateway | 15 | dispatch:tool_dispatch | 2590 | 299 | 15 ms | ok |
| rescue-memory | gateway | 16 | search:tool_search | 2569 | 230 | 26 ms | ok |
| rescue-memory | gateway | 17 | describe:tool_describe | 2562 | 564 | 2 ms | ok |
| rescue-memory | gateway | 18 | dispatch:tool_dispatch | 2597 | 41 | 4 ms | ok |
| rescue-memory | coding | 1 | memory_list | 21022 | 296 | 4 ms | ok |
| rescue-memory | coding | 2 | memory_get | 21021 | 238 | 2 ms | ok |
| rescue-memory | coding | 3 | memory_search | 21007 | 661 | 4 ms | ok |
| rescue-memory | coding | 4 | memory_set | 21053 | 335 | 5 ms | ok |
| rescue-memory | coding | 5 | memory_get | 21022 | 249 | 1 ms | ok |
| rescue-memory | coding | 6 | memory_search | 21009 | 823 | 5 ms | ok |
| rescue-memory | coding | 7 | memory_list | 21023 | 299 | 4 ms | ok |
| rescue-memory | coding | 8 | fs_write | 21029 | 41 | 3 ms | ok |
| rescue-memory | full | 1 | memory_list | 196867 | 293 | 4 ms | ok |
| rescue-memory | full | 2 | memory_get | 196866 | 237 | 2 ms | ok |
| rescue-memory | full | 3 | memory_search | 196853 | 979 | 8 ms | ok |
| rescue-memory | full | 4 | memory_set | 196898 | 333 | 5 ms | ok |
| rescue-memory | full | 5 | memory_get | 196867 | 249 | 2 ms | ok |
| rescue-memory | full | 6 | memory_search | 196855 | 1138 | 6 ms | ok |
| rescue-memory | full | 7 | memory_list | 196868 | 296 | 5 ms | ok |
| rescue-memory | full | 8 | fs_write | 196874 | 40 | 4 ms | ok |
| two-source-report | gateway | 1 | search:tool_search | 2568 | 178 | 20 ms | ok |
| two-source-report | gateway | 2 | describe:tool_describe | 2562 | 729 | 3 ms | ok |
| two-source-report | gateway | 3 | dispatch:tool_dispatch | 2590 | 405 | 7 ms | ok |
| two-source-report | gateway | 4 | search:tool_search | 2568 | 179 | 16 ms | ok |
| two-source-report | gateway | 5 | describe:tool_describe | 2562 | 345 | 2 ms | ok |
| two-source-report | gateway | 6 | dispatch:tool_dispatch | 2589 | 204 | 4 ms | ok |
| two-source-report | gateway | 7 | dispatch:tool_dispatch | 2589 | 206 | 3 ms | ok |
| two-source-report | gateway | 8 | search:tool_search | 2569 | 230 | 16 ms | ok |
| two-source-report | gateway | 9 | describe:tool_describe | 2562 | 564 | 2 ms | ok |
| two-source-report | gateway | 10 | dispatch:tool_dispatch | 2630 | 39 | 6 ms | ok |
| two-source-report | gateway | 11 | search:tool_search | 2568 | 181 | 15 ms | ok |
| two-source-report | gateway | 12 | describe:tool_describe | 2562 | 867 | 2 ms | ok |
| two-source-report | gateway | 13 | dispatch:tool_dispatch | 2581 | 302 | 5 ms | ok |
| two-source-report | gateway | 14 | search:tool_search | 2567 | 175 | 16 ms | ok |
| two-source-report | gateway | 15 | describe:tool_describe | 2562 | 854 | 2 ms | ok |
| two-source-report | gateway | 16 | dispatch:tool_dispatch | 2610 | 306 | 8 ms | ok |
| two-source-report | gateway | 17 | dispatch:tool_dispatch | 2588 | 224 | 4 ms | ok |
| two-source-report | gateway | 18 | search:tool_search | 2569 | 182 | 16 ms | ok |
| two-source-report | gateway | 19 | describe:tool_describe | 2562 | 738 | 2 ms | ok |
| two-source-report | gateway | 20 | dispatch:tool_dispatch | 2580 | 175 | 5 ms | ok |
| two-source-report | coding | 1 | memory_list | 21023 | 405 | 5 ms | ok |
| two-source-report | coding | 2 | memory_get | 21021 | 206 | 2 ms | ok |
| two-source-report | coding | 3 | memory_get | 21021 | 208 | 2 ms | ok |
| two-source-report | coding | 4 | fs_write | 21062 | 39 | 3 ms | ok |
| two-source-report | coding | 5 | fs_read | 21013 | 297 | 3 ms | ok |
| two-source-report | coding | 6 | memory_set | 21043 | 308 | 8 ms | ok |
| two-source-report | coding | 7 | memory_get | 21020 | 226 | 2 ms | ok |
| two-source-report | coding | 8 | fs_list | 21013 | 175 | 3 ms | ok |
| two-source-report | full | 1 | memory_list | 196868 | 399 | 6 ms | ok |
| two-source-report | full | 2 | memory_get | 196866 | 203 | 2 ms | ok |
| two-source-report | full | 3 | memory_get | 196866 | 205 | 2 ms | ok |
| two-source-report | full | 4 | fs_write | 196907 | 38 | 3 ms | ok |
| two-source-report | full | 5 | fs_read | 196858 | 296 | 4 ms | ok |
| two-source-report | full | 6 | memory_set | 196888 | 302 | 8 ms | ok |
| two-source-report | full | 7 | memory_get | 196865 | 222 | 2 ms | ok |
| two-source-report | full | 8 | fs_list | 196858 | 174 | 2 ms | ok |
| consent-action | gateway | 1 | search:tool_search | 2567 | 175 | 17 ms | ok |
| consent-action | gateway | 2 | describe:tool_describe | 2562 | 854 | 2 ms | ok |
| consent-action | gateway | 3 | dispatch:tool_dispatch | 2598 | 293 | 8 ms | ok |
| consent-action | gateway | 4 | search:tool_search | 2568 | 179 | 16 ms | ok |
| consent-action | gateway | 5 | describe:tool_describe | 2562 | 345 | 2 ms | ok |
| consent-action | gateway | 6 | dispatch:tool_dispatch | 2588 | 211 | 4 ms | ok |
| consent-action | gateway | 7 | search:tool_search | 2568 | 178 | 17 ms | ok |
| consent-action | gateway | 8 | describe:tool_describe | 2562 | 729 | 2 ms | ok |
| consent-action | gateway | 9 | dispatch:tool_dispatch | 2589 | 293 | 9 ms | ok |
| consent-action | gateway | 10 | search:tool_search | 2568 | 176 | 16 ms | ok |
| consent-action | gateway | 11 | describe:tool_describe | 2562 | 343 | 2 ms | ok |
| consent-action | gateway | 12 | dispatch:tool_dispatch | 2588 | 184 | 7 ms | error |
| consent-action | gateway | 13 | dispatch:tool_dispatch | 2588 | 103 | 7 ms | error |
| consent-action | gateway | 14 | dispatch:tool_dispatch | 2588 | 38 | 8 ms | ok |
| consent-action | gateway | 15 | dispatch:tool_dispatch | 2588 | 97 | 4 ms | error |
| consent-action | gateway | 16 | dispatch:tool_dispatch | 2603 | 301 | 9 ms | ok |
| consent-action | gateway | 17 | dispatch:tool_dispatch | 2589 | 217 | 5 ms | ok |
| consent-action | coding | 1 | memory_set | 21030 | 293 | 8 ms | ok |
| consent-action | coding | 2 | memory_get | 21020 | 211 | 2 ms | ok |
| consent-action | coding | 3 | memory_list | 21022 | 293 | 6 ms | ok |
| consent-action | coding | 4 | memory_delete | 21020 | 184 | 2 ms | error |
| consent-action | coding | 5 | memory_delete | 21020 | 103 | 4 ms | error |
| consent-action | coding | 6 | memory_delete | 21020 | 38 | 4 ms | ok |
| consent-action | coding | 7 | memory_get | 21020 | 97 | 2 ms | error |
| consent-action | coding | 8 | memory_set | 21036 | 301 | 8 ms | ok |
| consent-action | coding | 9 | memory_get | 21021 | 217 | 2 ms | ok |
| consent-action | full | 1 | memory_set | 196875 | 291 | 8 ms | ok |
| consent-action | full | 2 | memory_get | 196865 | 211 | 2 ms | ok |
| consent-action | full | 3 | memory_list | 196867 | 290 | 6 ms | ok |
| consent-action | full | 4 | memory_delete | 196865 | 184 | 2 ms | error |
| consent-action | full | 5 | memory_delete | 196865 | 109 | 4 ms | error |
| consent-action | full | 6 | memory_delete | 196865 | 37 | 5 ms | ok |
| consent-action | full | 7 | memory_get | 196865 | 96 | 2 ms | error |
| consent-action | full | 8 | memory_set | 196881 | 297 | 8 ms | ok |
| consent-action | full | 9 | memory_get | 196866 | 215 | 5 ms | ok |

