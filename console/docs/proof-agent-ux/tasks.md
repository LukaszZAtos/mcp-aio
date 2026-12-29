# Task cost evaluation (R15)

Five realistic tasks, 6-12 steps each, run against the real server in three profiles. Every token number comes from the server trace: `tools/list` results are measured into custom trace events, and `tools/call` events measure arguments and response content with `tokensMeasured: true`. The tokenizer is `gpt-tokenizer` r50k_base (lazy-loaded lighter BPE route; version in `tasks.json`).

Compared with R14: R14 counted `o200k_base` in this script on raw JSON-RPC/HTTP bodies. R15 uses the lighter `r50k_base` in the server, takes the schema from the server `tools/list` trace, input from measured arguments (without the JSON-RPC envelope), and output from measured response content (without the HTTP/JSON-RPC envelope). Those three differences explain the change in every row.

R15 vs R14 average total tokens per task: gateway 58,355 → 54,156 (-7.2%); coding 159,118 → 179,852 (+13.0%); full 1,353,728 → 1,704,950 (+25.9%).

| Task | Profile | Input tokens | Output tokens | Total tokens | Calls | Redundant | Time | Result |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | --- |
| Znajdź plik i popraw błąd | gateway | 56607 | 3578 | 60185 | 22 | 0 | 533 ms | ok |
| Znajdź plik i popraw błąd | coding | 173890 | 1378 | 175268 | 8 | 0 | 202 ms | ok |
| Znajdź plik i popraw błąd | full | 1661722 | 1364 | 1663086 | 8 | 0 | 194 ms | ok |
| Sprawdź stan instalacji i napraw | gateway | 56548 | 4259 | 60807 | 22 | 0 | 742 ms | ok |
| Sprawdź stan instalacji i napraw | coding | 173836 | 2248 | 176084 | 8 | 0 | 386 ms | ok |
| Sprawdź stan instalacji i napraw | full | 1661671 | 2268 | 1663939 | 8 | 0 | 428 ms | ok |
| Uratuj pamięć i sprawdź jakość | gateway | 46379 | 2790 | 49169 | 18 | 0 | 429 ms | ok |
| Uratuj pamięć i sprawdź jakość | coding | 173935 | 1812 | 175747 | 8 | 0 | 40 ms | ok |
| Uratuj pamięć i sprawdź jakość | full | 1661769 | 2193 | 1663962 | 8 | 0 | 30 ms | ok |
| Przygotuj raport z dwóch źródeł | gateway | 51543 | 2965 | 54508 | 20 | 0 | 188 ms | ok |
| Przygotuj raport z dwóch źródeł | coding | 173965 | 1246 | 175211 | 8 | 0 | 31 ms | ok |
| Przygotuj raport z dwóch źródeł | full | 1661797 | 1233 | 1663030 | 8 | 0 | 39 ms | ok |
| Przejdź przez zgodę na akcję nieodwracalną | gateway | 43847 | 2265 | 46112 | 17 | 0 | 179 ms | ok |
| Przejdź przez zgodę na akcję nieodwracalną | coding | 195680 | 1268 | 196948 | 9 | 0 | 46 ms | ok |
| Przejdź przez zgodę na akcję nieodwracalną | full | 1869491 | 1241 | 1870732 | 9 | 0 | 66 ms | ok |

## Per-step measured tokens

| Task | Profile | Step | Tool | Input | Output | Time | OK |
| --- | --- | ---: | --- | ---: | ---: | ---: | --- |
| fix-bug | gateway | 1 | search:tool_search | 2569 | 111 | 124 ms | ok |
| fix-bug | gateway | 2 | describe:tool_describe | 2562 | 169 | 11 ms | ok |
| fix-bug | gateway | 3 | dispatch:tool_dispatch | 2582 | 153 | 10 ms | ok |
| fix-bug | gateway | 4 | search:tool_search | 2570 | 108 | 34 ms | ok |
| fix-bug | gateway | 5 | describe:tool_describe | 2563 | 211 | 7 ms | ok |
| fix-bug | gateway | 6 | dispatch:tool_dispatch | 2583 | 99 | 10 ms | ok |
| fix-bug | gateway | 7 | search:tool_search | 2568 | 110 | 22 ms | ok |
| fix-bug | gateway | 8 | describe:tool_describe | 2562 | 255 | 4 ms | ok |
| fix-bug | gateway | 9 | dispatch:tool_dispatch | 2581 | 207 | 12 ms | ok |
| fix-bug | gateway | 10 | search:tool_search | 2570 | 129 | 25 ms | ok |
| fix-bug | gateway | 11 | describe:tool_describe | 2563 | 115 | 2 ms | ok |
| fix-bug | gateway | 12 | dispatch:tool_dispatch | 2577 | 166 | 7 ms | ok |
| fix-bug | gateway | 13 | search:tool_search | 2569 | 112 | 17 ms | ok |
| fix-bug | gateway | 14 | describe:tool_describe | 2562 | 197 | 4 ms | ok |
| fix-bug | gateway | 15 | dispatch:tool_dispatch | 2597 | 28 | 17 ms | ok |
| fix-bug | gateway | 16 | dispatch:tool_dispatch | 2581 | 220 | 6 ms | ok |
| fix-bug | gateway | 17 | search:tool_search | 2569 | 114 | 27 ms | ok |
| fix-bug | gateway | 18 | describe:tool_describe | 2562 | 267 | 2 ms | ok |
| fix-bug | gateway | 19 | dispatch:tool_dispatch | 2581 | 288 | 143 ms | ok |
| fix-bug | gateway | 20 | search:tool_search | 2567 | 104 | 32 ms | ok |
| fix-bug | gateway | 21 | describe:tool_describe | 2562 | 207 | 4 ms | ok |
| fix-bug | gateway | 22 | dispatch:tool_dispatch | 2607 | 208 | 13 ms | ok |
| fix-bug | coding | 1 | fs_list | 21733 | 157 | 4 ms | ok |
| fix-bug | coding | 2 | fs_grep | 21732 | 100 | 8 ms | ok |
| fix-bug | coding | 3 | fs_read | 21731 | 207 | 12 ms | ok |
| fix-bug | coding | 4 | test_detect | 21726 | 169 | 6 ms | ok |
| fix-bug | coding | 5 | fs_edit | 21747 | 28 | 5 ms | ok |
| fix-bug | coding | 6 | fs_read | 21731 | 226 | 10 ms | ok |
| fix-bug | coding | 7 | test_run | 21732 | 285 | 152 ms | ok |
| fix-bug | coding | 8 | memory_set | 21758 | 206 | 5 ms | ok |
| fix-bug | full | 1 | fs_list | 207712 | 158 | 3 ms | ok |
| fix-bug | full | 2 | fs_grep | 207711 | 103 | 3 ms | ok |
| fix-bug | full | 3 | fs_read | 207710 | 204 | 6 ms | ok |
| fix-bug | full | 4 | test_detect | 207705 | 160 | 7 ms | ok |
| fix-bug | full | 5 | fs_edit | 207726 | 27 | 4 ms | ok |
| fix-bug | full | 6 | fs_read | 207710 | 220 | 6 ms | ok |
| fix-bug | full | 7 | test_run | 207711 | 288 | 159 ms | ok |
| fix-bug | full | 8 | memory_set | 207737 | 204 | 6 ms | ok |
| repair-install | gateway | 1 | search:tool_search | 2568 | 109 | 43 ms | ok |
| repair-install | gateway | 2 | describe:tool_describe | 2563 | 79 | 3 ms | ok |
| repair-install | gateway | 3 | dispatch:tool_dispatch | 2566 | 848 | 26 ms | ok |
| repair-install | gateway | 4 | search:tool_search | 2569 | 219 | 43 ms | ok |
| repair-install | gateway | 5 | describe:tool_describe | 2562 | 196 | 5 ms | ok |
| repair-install | gateway | 6 | dispatch:tool_dispatch | 2565 | 355 | 160 ms | ok |
| repair-install | gateway | 7 | search:tool_search | 2569 | 111 | 17 ms | ok |
| repair-install | gateway | 8 | describe:tool_describe | 2562 | 169 | 5 ms | ok |
| repair-install | gateway | 9 | dispatch:tool_dispatch | 2578 | 87 | 8 ms | ok |
| repair-install | gateway | 10 | search:tool_search | 2569 | 134 | 26 ms | ok |
| repair-install | gateway | 11 | describe:tool_describe | 2562 | 141 | 3 ms | ok |
| repair-install | gateway | 12 | dispatch:tool_dispatch | 2593 | 28 | 10 ms | ok |
| repair-install | gateway | 13 | search:tool_search | 2568 | 110 | 42 ms | ok |
| repair-install | gateway | 14 | describe:tool_describe | 2562 | 255 | 4 ms | ok |
| repair-install | gateway | 15 | dispatch:tool_dispatch | 2582 | 211 | 10 ms | ok |
| repair-install | gateway | 16 | dispatch:tool_dispatch | 2565 | 355 | 206 ms | ok |
| repair-install | gateway | 17 | search:tool_search | 2567 | 104 | 63 ms | ok |
| repair-install | gateway | 18 | describe:tool_describe | 2562 | 207 | 3 ms | ok |
| repair-install | gateway | 19 | dispatch:tool_dispatch | 2599 | 198 | 10 ms | ok |
| repair-install | gateway | 20 | search:tool_search | 2568 | 108 | 28 ms | ok |
| repair-install | gateway | 21 | describe:tool_describe | 2562 | 101 | 4 ms | ok |
| repair-install | gateway | 22 | dispatch:tool_dispatch | 2587 | 134 | 23 ms | ok |
| repair-install | coding | 1 | env_overview | 21715 | 878 | 15 ms | ok |
| repair-install | coding | 2 | env_check | 21715 | 355 | 182 ms | ok |
| repair-install | coding | 3 | fs_list | 21729 | 89 | 2 ms | ok |
| repair-install | coding | 4 | fs_write | 21743 | 28 | 4 ms | ok |
| repair-install | coding | 5 | fs_read | 21732 | 211 | 7 ms | ok |
| repair-install | coding | 6 | env_check | 21715 | 355 | 166 ms | ok |
| repair-install | coding | 7 | memory_set | 21750 | 198 | 6 ms | ok |
| repair-install | coding | 8 | memory_get | 21737 | 134 | 4 ms | ok |
| repair-install | full | 1 | env_overview | 207695 | 907 | 14 ms | ok |
| repair-install | full | 2 | env_check | 207695 | 355 | 175 ms | ok |
| repair-install | full | 3 | fs_list | 207708 | 86 | 4 ms | ok |
| repair-install | full | 4 | fs_write | 207722 | 27 | 6 ms | ok |
| repair-install | full | 5 | fs_read | 207711 | 212 | 5 ms | ok |
| repair-install | full | 6 | env_check | 207695 | 355 | 214 ms | ok |
| repair-install | full | 7 | memory_set | 207729 | 194 | 8 ms | ok |
| repair-install | full | 8 | memory_get | 207716 | 132 | 2 ms | ok |
| rescue-memory | gateway | 1 | search:tool_search | 2568 | 107 | 34 ms | ok |
| rescue-memory | gateway | 2 | describe:tool_describe | 2562 | 169 | 6 ms | ok |
| rescue-memory | gateway | 3 | dispatch:tool_dispatch | 2590 | 175 | 13 ms | ok |
| rescue-memory | gateway | 4 | search:tool_search | 2568 | 108 | 29 ms | ok |
| rescue-memory | gateway | 5 | describe:tool_describe | 2562 | 101 | 2 ms | ok |
| rescue-memory | gateway | 6 | dispatch:tool_dispatch | 2590 | 142 | 6 ms | ok |
| rescue-memory | gateway | 7 | search:tool_search | 2567 | 101 | 17 ms | ok |
| rescue-memory | gateway | 8 | describe:tool_describe | 2562 | 218 | 4 ms | ok |
| rescue-memory | gateway | 9 | dispatch:tool_dispatch | 2574 | 194 | 101 ms | ok |
| rescue-memory | gateway | 10 | search:tool_search | 2567 | 104 | 25 ms | ok |
| rescue-memory | gateway | 11 | describe:tool_describe | 2562 | 207 | 4 ms | ok |
| rescue-memory | gateway | 12 | dispatch:tool_dispatch | 2621 | 228 | 11 ms | ok |
| rescue-memory | gateway | 13 | dispatch:tool_dispatch | 2591 | 156 | 6 ms | ok |
| rescue-memory | gateway | 14 | dispatch:tool_dispatch | 2576 | 298 | 116 ms | ok |
| rescue-memory | gateway | 15 | dispatch:tool_dispatch | 2591 | 178 | 11 ms | ok |
| rescue-memory | gateway | 16 | search:tool_search | 2569 | 134 | 31 ms | ok |
| rescue-memory | gateway | 17 | describe:tool_describe | 2562 | 141 | 3 ms | ok |
| rescue-memory | gateway | 18 | dispatch:tool_dispatch | 2597 | 29 | 10 ms | ok |
| rescue-memory | coding | 1 | memory_list | 21741 | 175 | 6 ms | ok |
| rescue-memory | coding | 2 | memory_get | 21740 | 144 | 4 ms | ok |
| rescue-memory | coding | 3 | memory_search | 21725 | 399 | 5 ms | ok |
| rescue-memory | coding | 4 | memory_set | 21772 | 228 | 5 ms | ok |
| rescue-memory | coding | 5 | memory_get | 21741 | 156 | 2 ms | ok |
| rescue-memory | coding | 6 | memory_search | 21727 | 503 | 7 ms | ok |
| rescue-memory | coding | 7 | memory_list | 21742 | 178 | 7 ms | ok |
| rescue-memory | coding | 8 | fs_write | 21747 | 29 | 4 ms | ok |
| rescue-memory | full | 1 | memory_list | 207720 | 172 | 4 ms | ok |
| rescue-memory | full | 2 | memory_get | 207719 | 141 | 3 ms | ok |
| rescue-memory | full | 3 | memory_search | 207705 | 601 | 4 ms | ok |
| rescue-memory | full | 4 | memory_set | 207751 | 222 | 5 ms | ok |
| rescue-memory | full | 5 | memory_get | 207720 | 152 | 2 ms | ok |
| rescue-memory | full | 6 | memory_search | 207707 | 702 | 4 ms | ok |
| rescue-memory | full | 7 | memory_list | 207721 | 175 | 4 ms | ok |
| rescue-memory | full | 8 | fs_write | 207726 | 28 | 4 ms | ok |
| two-source-report | gateway | 1 | search:tool_search | 2568 | 107 | 27 ms | ok |
| two-source-report | gateway | 2 | describe:tool_describe | 2562 | 169 | 3 ms | ok |
| two-source-report | gateway | 3 | dispatch:tool_dispatch | 2591 | 253 | 8 ms | ok |
| two-source-report | gateway | 4 | search:tool_search | 2568 | 108 | 15 ms | ok |
| two-source-report | gateway | 5 | describe:tool_describe | 2562 | 101 | 2 ms | ok |
| two-source-report | gateway | 6 | dispatch:tool_dispatch | 2590 | 128 | 5 ms | ok |
| two-source-report | gateway | 7 | dispatch:tool_dispatch | 2590 | 130 | 5 ms | ok |
| two-source-report | gateway | 8 | search:tool_search | 2569 | 134 | 22 ms | ok |
| two-source-report | gateway | 9 | describe:tool_describe | 2562 | 141 | 4 ms | ok |
| two-source-report | gateway | 10 | dispatch:tool_dispatch | 2630 | 27 | 6 ms | ok |
| two-source-report | gateway | 11 | search:tool_search | 2568 | 110 | 15 ms | ok |
| two-source-report | gateway | 12 | describe:tool_describe | 2562 | 255 | 3 ms | ok |
| two-source-report | gateway | 13 | dispatch:tool_dispatch | 2581 | 247 | 13 ms | ok |
| two-source-report | gateway | 14 | search:tool_search | 2567 | 104 | 21 ms | ok |
| two-source-report | gateway | 15 | describe:tool_describe | 2562 | 207 | 2 ms | ok |
| two-source-report | gateway | 16 | dispatch:tool_dispatch | 2611 | 216 | 7 ms | ok |
| two-source-report | gateway | 17 | dispatch:tool_dispatch | 2589 | 148 | 5 ms | ok |
| two-source-report | gateway | 18 | search:tool_search | 2569 | 111 | 17 ms | ok |
| two-source-report | gateway | 19 | describe:tool_describe | 2562 | 169 | 3 ms | ok |
| two-source-report | gateway | 20 | dispatch:tool_dispatch | 2580 | 100 | 5 ms | ok |
| two-source-report | coding | 1 | memory_list | 21742 | 253 | 4 ms | ok |
| two-source-report | coding | 2 | memory_get | 21740 | 127 | 2 ms | ok |
| two-source-report | coding | 3 | memory_get | 21740 | 129 | 3 ms | ok |
| two-source-report | coding | 4 | fs_write | 21780 | 27 | 3 ms | ok |
| two-source-report | coding | 5 | fs_read | 21731 | 242 | 4 ms | ok |
| two-source-report | coding | 6 | memory_set | 21762 | 218 | 9 ms | ok |
| two-source-report | coding | 7 | memory_get | 21739 | 150 | 3 ms | ok |
| two-source-report | coding | 8 | fs_list | 21731 | 100 | 3 ms | ok |
| two-source-report | full | 1 | memory_list | 207721 | 247 | 12 ms | ok |
| two-source-report | full | 2 | memory_get | 207719 | 127 | 5 ms | ok |
| two-source-report | full | 3 | memory_get | 207719 | 131 | 3 ms | ok |
| two-source-report | full | 4 | fs_write | 207759 | 26 | 3 ms | ok |
| two-source-report | full | 5 | fs_read | 207710 | 241 | 4 ms | ok |
| two-source-report | full | 6 | memory_set | 207741 | 214 | 6 ms | ok |
| two-source-report | full | 7 | memory_get | 207718 | 148 | 3 ms | ok |
| two-source-report | full | 8 | fs_list | 207710 | 99 | 3 ms | ok |
| consent-action | gateway | 1 | search:tool_search | 2567 | 104 | 15 ms | ok |
| consent-action | gateway | 2 | describe:tool_describe | 2562 | 207 | 2 ms | ok |
| consent-action | gateway | 3 | dispatch:tool_dispatch | 2599 | 203 | 12 ms | ok |
| consent-action | gateway | 4 | search:tool_search | 2568 | 108 | 19 ms | ok |
| consent-action | gateway | 5 | describe:tool_describe | 2562 | 101 | 3 ms | ok |
| consent-action | gateway | 6 | dispatch:tool_dispatch | 2589 | 135 | 8 ms | ok |
| consent-action | gateway | 7 | search:tool_search | 2568 | 107 | 28 ms | ok |
| consent-action | gateway | 8 | describe:tool_describe | 2562 | 169 | 3 ms | ok |
| consent-action | gateway | 9 | dispatch:tool_dispatch | 2590 | 172 | 11 ms | ok |
| consent-action | gateway | 10 | search:tool_search | 2568 | 105 | 19 ms | ok |
| consent-action | gateway | 11 | describe:tool_describe | 2562 | 99 | 2 ms | ok |
| consent-action | gateway | 12 | dispatch:tool_dispatch | 2589 | 184 | 12 ms | error |
| consent-action | gateway | 13 | dispatch:tool_dispatch | 2589 | 102 | 7 ms | error |
| consent-action | gateway | 14 | dispatch:tool_dispatch | 2589 | 31 | 6 ms | ok |
| consent-action | gateway | 15 | dispatch:tool_dispatch | 2589 | 82 | 11 ms | error |
| consent-action | gateway | 16 | dispatch:tool_dispatch | 2604 | 213 | 16 ms | ok |
| consent-action | gateway | 17 | dispatch:tool_dispatch | 2590 | 143 | 5 ms | ok |
| consent-action | coding | 1 | memory_set | 21749 | 203 | 8 ms | ok |
| consent-action | coding | 2 | memory_get | 21739 | 135 | 3 ms | ok |
| consent-action | coding | 3 | memory_list | 21741 | 172 | 9 ms | ok |
| consent-action | coding | 4 | memory_delete | 21739 | 184 | 3 ms | error |
| consent-action | coding | 5 | memory_delete | 21739 | 105 | 7 ms | error |
| consent-action | coding | 6 | memory_delete | 21739 | 31 | 6 ms | ok |
| consent-action | coding | 7 | memory_get | 21739 | 82 | 2 ms | error |
| consent-action | coding | 8 | memory_set | 21755 | 213 | 6 ms | ok |
| consent-action | coding | 9 | memory_get | 21740 | 143 | 2 ms | ok |
| consent-action | full | 1 | memory_set | 207728 | 199 | 11 ms | ok |
| consent-action | full | 2 | memory_get | 207718 | 133 | 2 ms | ok |
| consent-action | full | 3 | memory_list | 207720 | 169 | 17 ms | ok |
| consent-action | full | 4 | memory_delete | 207718 | 184 | 10 ms | error |
| consent-action | full | 5 | memory_delete | 207718 | 99 | 8 ms | error |
| consent-action | full | 6 | memory_delete | 207718 | 30 | 5 ms | ok |
| consent-action | full | 7 | memory_get | 207718 | 81 | 2 ms | error |
| consent-action | full | 8 | memory_set | 207734 | 207 | 8 ms | ok |
| consent-action | full | 9 | memory_get | 207719 | 139 | 3 ms | ok |

