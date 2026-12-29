# Task cost evaluation (R15)

Five realistic tasks, 6-12 steps each, run against the real server in three profiles. Every token number comes from the server trace: `tools/list` results are measured into custom trace events, and `tools/call` events measure arguments and response content with `tokensMeasured: true`. The tokenizer is `gpt-tokenizer` r50k_base (lazy-loaded lighter BPE route; version in `tasks.json`).

Compared with R14: R14 counted `o200k_base` in this script on raw JSON-RPC/HTTP bodies. R15 uses the lighter `r50k_base` in the server, takes the schema from the server `tools/list` trace, input from measured arguments (without the JSON-RPC envelope), and output from measured response content (without the HTTP/JSON-RPC envelope). Those three differences explain the change in every row.

R15 vs R14 average total tokens per task: gateway 58,355 → 54,137 (-7.2%); coding 159,118 → 179,828 (+13.0%); full 1,353,728 → 1,706,690 (+26.1%).

| Task | Profile | Input tokens | Output tokens | Total tokens | Calls | Redundant | Time | Result |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | --- |
| Znajdź plik i popraw błąd | gateway | 56606 | 3574 | 60180 | 22 | 0 | 639 ms | ok |
| Znajdź plik i popraw błąd | coding | 173889 | 1371 | 175260 | 8 | 0 | 162 ms | ok |
| Znajdź plik i popraw błąd | full | 1663441 | 1357 | 1664798 | 8 | 0 | 162 ms | ok |
| Sprawdź stan instalacji i napraw | gateway | 56546 | 4243 | 60789 | 22 | 0 | 491 ms | ok |
| Sprawdź stan instalacji i napraw | coding | 173834 | 2231 | 176065 | 8 | 0 | 258 ms | ok |
| Sprawdź stan instalacji i napraw | full | 1663389 | 2254 | 1665643 | 8 | 0 | 271 ms | ok |
| Uratuj pamięć i sprawdź jakość | gateway | 46374 | 2763 | 49137 | 18 | 0 | 287 ms | ok |
| Uratuj pamięć i sprawdź jakość | coding | 173930 | 1772 | 175702 | 8 | 0 | 27 ms | ok |
| Uratuj pamięć i sprawdź jakość | full | 1663484 | 2148 | 1665632 | 8 | 0 | 37 ms | ok |
| Przygotuj raport z dwóch źródeł | gateway | 51538 | 2952 | 54490 | 20 | 0 | 184 ms | ok |
| Przygotuj raport z dwóch źródeł | coding | 173960 | 1228 | 175188 | 8 | 0 | 27 ms | ok |
| Przygotuj raport z dwóch źródeł | full | 1663512 | 1219 | 1664731 | 8 | 0 | 29 ms | ok |
| Przejdź przez zgodę na akcję nieodwracalną | gateway | 43838 | 2249 | 46087 | 17 | 0 | 157 ms | ok |
| Przejdź przez zgodę na akcję nieodwracalną | coding | 195671 | 1252 | 196923 | 9 | 0 | 31 ms | ok |
| Przejdź przez zgodę na akcję nieodwracalną | full | 1871417 | 1231 | 1872648 | 9 | 0 | 37 ms | ok |

## Per-step measured tokens

| Task | Profile | Step | Tool | Input | Output | Time | OK |
| --- | --- | ---: | --- | ---: | ---: | ---: | --- |
| fix-bug | gateway | 1 | search:tool_search | 2569 | 111 | 157 ms | ok |
| fix-bug | gateway | 2 | describe:tool_describe | 2562 | 169 | 14 ms | ok |
| fix-bug | gateway | 3 | dispatch:tool_dispatch | 2582 | 153 | 21 ms | ok |
| fix-bug | gateway | 4 | search:tool_search | 2570 | 108 | 32 ms | ok |
| fix-bug | gateway | 5 | describe:tool_describe | 2563 | 211 | 5 ms | ok |
| fix-bug | gateway | 6 | dispatch:tool_dispatch | 2583 | 99 | 22 ms | ok |
| fix-bug | gateway | 7 | search:tool_search | 2568 | 110 | 34 ms | ok |
| fix-bug | gateway | 8 | describe:tool_describe | 2562 | 255 | 5 ms | ok |
| fix-bug | gateway | 9 | dispatch:tool_dispatch | 2581 | 207 | 11 ms | ok |
| fix-bug | gateway | 10 | search:tool_search | 2570 | 129 | 29 ms | ok |
| fix-bug | gateway | 11 | describe:tool_describe | 2563 | 115 | 4 ms | ok |
| fix-bug | gateway | 12 | dispatch:tool_dispatch | 2577 | 163 | 14 ms | ok |
| fix-bug | gateway | 13 | search:tool_search | 2569 | 112 | 18 ms | ok |
| fix-bug | gateway | 14 | describe:tool_describe | 2562 | 197 | 5 ms | ok |
| fix-bug | gateway | 15 | dispatch:tool_dispatch | 2597 | 28 | 20 ms | ok |
| fix-bug | gateway | 16 | dispatch:tool_dispatch | 2581 | 220 | 9 ms | ok |
| fix-bug | gateway | 17 | search:tool_search | 2569 | 114 | 21 ms | ok |
| fix-bug | gateway | 18 | describe:tool_describe | 2562 | 267 | 4 ms | ok |
| fix-bug | gateway | 19 | dispatch:tool_dispatch | 2581 | 293 | 156 ms | ok |
| fix-bug | gateway | 20 | search:tool_search | 2567 | 104 | 34 ms | ok |
| fix-bug | gateway | 21 | describe:tool_describe | 2562 | 207 | 5 ms | ok |
| fix-bug | gateway | 22 | dispatch:tool_dispatch | 2606 | 202 | 19 ms | ok |
| fix-bug | coding | 1 | fs_list | 21733 | 157 | 6 ms | ok |
| fix-bug | coding | 2 | fs_grep | 21732 | 100 | 6 ms | ok |
| fix-bug | coding | 3 | fs_read | 21731 | 207 | 4 ms | ok |
| fix-bug | coding | 4 | test_detect | 21726 | 166 | 4 ms | ok |
| fix-bug | coding | 5 | fs_edit | 21747 | 28 | 5 ms | ok |
| fix-bug | coding | 6 | fs_read | 21731 | 226 | 4 ms | ok |
| fix-bug | coding | 7 | test_run | 21732 | 285 | 128 ms | ok |
| fix-bug | coding | 8 | memory_set | 21757 | 202 | 5 ms | ok |
| fix-bug | full | 1 | fs_list | 207927 | 158 | 7 ms | ok |
| fix-bug | full | 2 | fs_grep | 207926 | 103 | 8 ms | ok |
| fix-bug | full | 3 | fs_read | 207925 | 204 | 4 ms | ok |
| fix-bug | full | 4 | test_detect | 207920 | 161 | 3 ms | ok |
| fix-bug | full | 5 | fs_edit | 207941 | 27 | 3 ms | ok |
| fix-bug | full | 6 | fs_read | 207925 | 220 | 4 ms | ok |
| fix-bug | full | 7 | test_run | 207926 | 284 | 128 ms | ok |
| fix-bug | full | 8 | memory_set | 207951 | 200 | 5 ms | ok |
| repair-install | gateway | 1 | search:tool_search | 2568 | 109 | 41 ms | ok |
| repair-install | gateway | 2 | describe:tool_describe | 2563 | 79 | 4 ms | ok |
| repair-install | gateway | 3 | dispatch:tool_dispatch | 2566 | 838 | 29 ms | ok |
| repair-install | gateway | 4 | search:tool_search | 2569 | 219 | 44 ms | ok |
| repair-install | gateway | 5 | describe:tool_describe | 2562 | 196 | 2 ms | ok |
| repair-install | gateway | 6 | dispatch:tool_dispatch | 2565 | 355 | 111 ms | ok |
| repair-install | gateway | 7 | search:tool_search | 2569 | 111 | 17 ms | ok |
| repair-install | gateway | 8 | describe:tool_describe | 2562 | 169 | 3 ms | ok |
| repair-install | gateway | 9 | dispatch:tool_dispatch | 2578 | 87 | 5 ms | ok |
| repair-install | gateway | 10 | search:tool_search | 2569 | 134 | 27 ms | ok |
| repair-install | gateway | 11 | describe:tool_describe | 2562 | 141 | 2 ms | ok |
| repair-install | gateway | 12 | dispatch:tool_dispatch | 2593 | 28 | 5 ms | ok |
| repair-install | gateway | 13 | search:tool_search | 2568 | 110 | 15 ms | ok |
| repair-install | gateway | 14 | describe:tool_describe | 2562 | 255 | 2 ms | ok |
| repair-install | gateway | 15 | dispatch:tool_dispatch | 2582 | 211 | 6 ms | ok |
| repair-install | gateway | 16 | dispatch:tool_dispatch | 2565 | 355 | 102 ms | ok |
| repair-install | gateway | 17 | search:tool_search | 2567 | 104 | 24 ms | ok |
| repair-install | gateway | 18 | describe:tool_describe | 2562 | 207 | 5 ms | ok |
| repair-install | gateway | 19 | dispatch:tool_dispatch | 2598 | 194 | 7 ms | ok |
| repair-install | gateway | 20 | search:tool_search | 2568 | 108 | 34 ms | ok |
| repair-install | gateway | 21 | describe:tool_describe | 2562 | 101 | 2 ms | ok |
| repair-install | gateway | 22 | dispatch:tool_dispatch | 2586 | 132 | 4 ms | ok |
| repair-install | coding | 1 | env_overview | 21715 | 867 | 12 ms | ok |
| repair-install | coding | 2 | env_check | 21715 | 355 | 99 ms | ok |
| repair-install | coding | 3 | fs_list | 21729 | 89 | 2 ms | ok |
| repair-install | coding | 4 | fs_write | 21743 | 28 | 4 ms | ok |
| repair-install | coding | 5 | fs_read | 21732 | 211 | 3 ms | ok |
| repair-install | coding | 6 | env_check | 21715 | 355 | 132 ms | ok |
| repair-install | coding | 7 | memory_set | 21749 | 194 | 3 ms | ok |
| repair-install | coding | 8 | memory_get | 21736 | 132 | 3 ms | ok |
| repair-install | full | 1 | env_overview | 207910 | 895 | 8 ms | ok |
| repair-install | full | 2 | env_check | 207910 | 355 | 123 ms | ok |
| repair-install | full | 3 | fs_list | 207923 | 86 | 3 ms | ok |
| repair-install | full | 4 | fs_write | 207937 | 27 | 3 ms | ok |
| repair-install | full | 5 | fs_read | 207926 | 212 | 11 ms | ok |
| repair-install | full | 6 | env_check | 207910 | 355 | 117 ms | ok |
| repair-install | full | 7 | memory_set | 207943 | 192 | 4 ms | ok |
| repair-install | full | 8 | memory_get | 207930 | 132 | 2 ms | ok |
| rescue-memory | gateway | 1 | search:tool_search | 2568 | 107 | 16 ms | ok |
| rescue-memory | gateway | 2 | describe:tool_describe | 2562 | 169 | 2 ms | ok |
| rescue-memory | gateway | 3 | dispatch:tool_dispatch | 2589 | 172 | 6 ms | ok |
| rescue-memory | gateway | 4 | search:tool_search | 2568 | 108 | 15 ms | ok |
| rescue-memory | gateway | 5 | describe:tool_describe | 2562 | 101 | 2 ms | ok |
| rescue-memory | gateway | 6 | dispatch:tool_dispatch | 2589 | 140 | 4 ms | ok |
| rescue-memory | gateway | 7 | search:tool_search | 2567 | 101 | 22 ms | ok |
| rescue-memory | gateway | 8 | describe:tool_describe | 2562 | 218 | 2 ms | ok |
| rescue-memory | gateway | 9 | dispatch:tool_dispatch | 2574 | 191 | 83 ms | ok |
| rescue-memory | gateway | 10 | search:tool_search | 2567 | 104 | 15 ms | ok |
| rescue-memory | gateway | 11 | describe:tool_describe | 2562 | 207 | 5 ms | ok |
| rescue-memory | gateway | 12 | dispatch:tool_dispatch | 2620 | 222 | 6 ms | ok |
| rescue-memory | gateway | 13 | dispatch:tool_dispatch | 2590 | 152 | 4 ms | ok |
| rescue-memory | gateway | 14 | dispatch:tool_dispatch | 2576 | 292 | 68 ms | ok |
| rescue-memory | gateway | 15 | dispatch:tool_dispatch | 2590 | 175 | 6 ms | ok |
| rescue-memory | gateway | 16 | search:tool_search | 2569 | 134 | 18 ms | ok |
| rescue-memory | gateway | 17 | describe:tool_describe | 2562 | 141 | 4 ms | ok |
| rescue-memory | gateway | 18 | dispatch:tool_dispatch | 2597 | 29 | 9 ms | ok |
| rescue-memory | coding | 1 | memory_list | 21740 | 172 | 4 ms | ok |
| rescue-memory | coding | 2 | memory_get | 21739 | 141 | 3 ms | ok |
| rescue-memory | coding | 3 | memory_search | 21725 | 390 | 4 ms | ok |
| rescue-memory | coding | 4 | memory_set | 21771 | 222 | 4 ms | ok |
| rescue-memory | coding | 5 | memory_get | 21740 | 152 | 2 ms | ok |
| rescue-memory | coding | 6 | memory_search | 21727 | 491 | 4 ms | ok |
| rescue-memory | coding | 7 | memory_list | 21741 | 175 | 3 ms | ok |
| rescue-memory | coding | 8 | fs_write | 21747 | 29 | 3 ms | ok |
| rescue-memory | full | 1 | memory_list | 207934 | 169 | 9 ms | ok |
| rescue-memory | full | 2 | memory_get | 207933 | 141 | 2 ms | ok |
| rescue-memory | full | 3 | memory_search | 207920 | 586 | 4 ms | ok |
| rescue-memory | full | 4 | memory_set | 207965 | 218 | 6 ms | ok |
| rescue-memory | full | 5 | memory_get | 207934 | 150 | 3 ms | ok |
| rescue-memory | full | 6 | memory_search | 207922 | 684 | 6 ms | ok |
| rescue-memory | full | 7 | memory_list | 207935 | 172 | 4 ms | ok |
| rescue-memory | full | 8 | fs_write | 207941 | 28 | 3 ms | ok |
| two-source-report | gateway | 1 | search:tool_search | 2568 | 107 | 18 ms | ok |
| two-source-report | gateway | 2 | describe:tool_describe | 2562 | 169 | 4 ms | ok |
| two-source-report | gateway | 3 | dispatch:tool_dispatch | 2590 | 247 | 7 ms | ok |
| two-source-report | gateway | 4 | search:tool_search | 2568 | 108 | 35 ms | ok |
| two-source-report | gateway | 5 | describe:tool_describe | 2562 | 101 | 2 ms | ok |
| two-source-report | gateway | 6 | dispatch:tool_dispatch | 2589 | 127 | 4 ms | ok |
| two-source-report | gateway | 7 | dispatch:tool_dispatch | 2589 | 130 | 5 ms | ok |
| two-source-report | gateway | 8 | search:tool_search | 2569 | 134 | 15 ms | ok |
| two-source-report | gateway | 9 | describe:tool_describe | 2562 | 141 | 3 ms | ok |
| two-source-report | gateway | 10 | dispatch:tool_dispatch | 2630 | 27 | 6 ms | ok |
| two-source-report | gateway | 11 | search:tool_search | 2568 | 110 | 14 ms | ok |
| two-source-report | gateway | 12 | describe:tool_describe | 2562 | 255 | 2 ms | ok |
| two-source-report | gateway | 13 | dispatch:tool_dispatch | 2581 | 247 | 6 ms | ok |
| two-source-report | gateway | 14 | search:tool_search | 2567 | 104 | 16 ms | ok |
| two-source-report | gateway | 15 | describe:tool_describe | 2562 | 207 | 2 ms | ok |
| two-source-report | gateway | 16 | dispatch:tool_dispatch | 2610 | 212 | 10 ms | ok |
| two-source-report | gateway | 17 | dispatch:tool_dispatch | 2588 | 146 | 8 ms | ok |
| two-source-report | gateway | 18 | search:tool_search | 2569 | 111 | 21 ms | ok |
| two-source-report | gateway | 19 | describe:tool_describe | 2562 | 169 | 2 ms | ok |
| two-source-report | gateway | 20 | dispatch:tool_dispatch | 2580 | 100 | 4 ms | ok |
| two-source-report | coding | 1 | memory_list | 21741 | 247 | 3 ms | ok |
| two-source-report | coding | 2 | memory_get | 21739 | 126 | 2 ms | ok |
| two-source-report | coding | 3 | memory_get | 21739 | 128 | 3 ms | ok |
| two-source-report | coding | 4 | fs_write | 21780 | 27 | 3 ms | ok |
| two-source-report | coding | 5 | fs_read | 21731 | 242 | 4 ms | ok |
| two-source-report | coding | 6 | memory_set | 21761 | 212 | 5 ms | ok |
| two-source-report | coding | 7 | memory_get | 21738 | 146 | 5 ms | ok |
| two-source-report | coding | 8 | fs_list | 21731 | 100 | 2 ms | ok |
| two-source-report | full | 1 | memory_list | 207935 | 241 | 4 ms | ok |
| two-source-report | full | 2 | memory_get | 207933 | 128 | 2 ms | ok |
| two-source-report | full | 3 | memory_get | 207933 | 128 | 2 ms | ok |
| two-source-report | full | 4 | fs_write | 207974 | 26 | 3 ms | ok |
| two-source-report | full | 5 | fs_read | 207925 | 241 | 9 ms | ok |
| two-source-report | full | 6 | memory_set | 207955 | 210 | 4 ms | ok |
| two-source-report | full | 7 | memory_get | 207932 | 146 | 3 ms | ok |
| two-source-report | full | 8 | fs_list | 207925 | 99 | 2 ms | ok |
| consent-action | gateway | 1 | search:tool_search | 2567 | 104 | 32 ms | ok |
| consent-action | gateway | 2 | describe:tool_describe | 2562 | 207 | 2 ms | ok |
| consent-action | gateway | 3 | dispatch:tool_dispatch | 2598 | 199 | 7 ms | ok |
| consent-action | gateway | 4 | search:tool_search | 2568 | 108 | 17 ms | ok |
| consent-action | gateway | 5 | describe:tool_describe | 2562 | 101 | 3 ms | ok |
| consent-action | gateway | 6 | dispatch:tool_dispatch | 2588 | 133 | 5 ms | ok |
| consent-action | gateway | 7 | search:tool_search | 2568 | 107 | 17 ms | ok |
| consent-action | gateway | 8 | describe:tool_describe | 2562 | 169 | 2 ms | ok |
| consent-action | gateway | 9 | dispatch:tool_dispatch | 2589 | 169 | 7 ms | ok |
| consent-action | gateway | 10 | search:tool_search | 2568 | 105 | 16 ms | ok |
| consent-action | gateway | 11 | describe:tool_describe | 2562 | 99 | 2 ms | ok |
| consent-action | gateway | 12 | dispatch:tool_dispatch | 2588 | 184 | 6 ms | error |
| consent-action | gateway | 13 | dispatch:tool_dispatch | 2588 | 107 | 15 ms | error |
| consent-action | gateway | 14 | dispatch:tool_dispatch | 2588 | 30 | 5 ms | ok |
| consent-action | gateway | 15 | dispatch:tool_dispatch | 2588 | 81 | 6 ms | error |
| consent-action | gateway | 16 | dispatch:tool_dispatch | 2603 | 207 | 10 ms | ok |
| consent-action | gateway | 17 | dispatch:tool_dispatch | 2589 | 139 | 5 ms | ok |
| consent-action | coding | 1 | memory_set | 21748 | 201 | 6 ms | ok |
| consent-action | coding | 2 | memory_get | 21738 | 135 | 2 ms | ok |
| consent-action | coding | 3 | memory_list | 21740 | 169 | 6 ms | ok |
| consent-action | coding | 4 | memory_delete | 21738 | 184 | 2 ms | error |
| consent-action | coding | 5 | memory_delete | 21738 | 102 | 3 ms | error |
| consent-action | coding | 6 | memory_delete | 21738 | 30 | 3 ms | ok |
| consent-action | coding | 7 | memory_get | 21738 | 81 | 2 ms | error |
| consent-action | coding | 8 | memory_set | 21754 | 209 | 5 ms | ok |
| consent-action | coding | 9 | memory_get | 21739 | 141 | 2 ms | ok |
| consent-action | full | 1 | memory_set | 207942 | 197 | 5 ms | ok |
| consent-action | full | 2 | memory_get | 207932 | 133 | 3 ms | ok |
| consent-action | full | 3 | memory_list | 207934 | 166 | 5 ms | ok |
| consent-action | full | 4 | memory_delete | 207932 | 184 | 3 ms | error |
| consent-action | full | 5 | memory_delete | 207932 | 102 | 3 ms | error |
| consent-action | full | 6 | memory_delete | 207932 | 29 | 3 ms | ok |
| consent-action | full | 7 | memory_get | 207932 | 80 | 2 ms | error |
| consent-action | full | 8 | memory_set | 207948 | 203 | 11 ms | ok |
| consent-action | full | 9 | memory_get | 207933 | 137 | 2 ms | ok |

