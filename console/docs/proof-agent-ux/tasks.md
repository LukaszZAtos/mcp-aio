# Task cost evaluation (R15)

Five realistic tasks, 6-12 steps each, run against the real server in three profiles. Every token number comes from the server trace: `tools/list` results are measured into custom trace events, and `tools/call` events measure arguments and response content with `tokensMeasured: true`. The tokenizer is `gpt-tokenizer` r50k_base (lazy-loaded lighter BPE route; version in `tasks.json`).

Compared with R14: R14 counted `o200k_base` in this script on raw JSON-RPC/HTTP bodies. R15 uses the lighter `r50k_base` in the server, takes the schema from the server `tools/list` trace, input from measured arguments (without the JSON-RPC envelope), and output from measured response content (without the HTTP/JSON-RPC envelope). Those three differences explain the change in every row.

R15 vs R14 average total tokens per task: gateway 58,355 → 54,155 (-7.2%); coding 159,118 → 179,851 (+13.0%); full 1,353,728 → 1,707,386 (+26.1%).

| Task | Profile | Input tokens | Output tokens | Total tokens | Calls | Redundant | Time | Result |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | --- |
| Znajdź plik i popraw błąd | gateway | 56607 | 3579 | 60186 | 22 | 0 | 602 ms | ok |
| Znajdź plik i popraw błąd | coding | 173890 | 1374 | 175264 | 8 | 0 | 175 ms | ok |
| Znajdź plik i popraw błąd | full | 1664098 | 1365 | 1665463 | 8 | 0 | 171 ms | ok |
| Sprawdź stan instalacji i napraw | gateway | 56548 | 4259 | 60807 | 22 | 0 | 682 ms | ok |
| Sprawdź stan instalacji i napraw | coding | 173836 | 2248 | 176084 | 8 | 0 | 315 ms | ok |
| Sprawdź stan instalacji i napraw | full | 1664047 | 2268 | 1666315 | 8 | 0 | 318 ms | ok |
| Uratuj pamięć i sprawdź jakość | gateway | 46379 | 2787 | 49166 | 18 | 0 | 468 ms | ok |
| Uratuj pamięć i sprawdź jakość | coding | 173935 | 1807 | 175742 | 8 | 0 | 40 ms | ok |
| Uratuj pamięć i sprawdź jakość | full | 1664145 | 2193 | 1666338 | 8 | 0 | 85 ms | ok |
| Przygotuj raport z dwóch źródeł | gateway | 51543 | 2964 | 54507 | 20 | 0 | 248 ms | ok |
| Przygotuj raport z dwóch źródeł | coding | 173965 | 1246 | 175211 | 8 | 0 | 76 ms | ok |
| Przygotuj raport z dwóch źródeł | full | 1664173 | 1230 | 1665403 | 8 | 0 | 39 ms | ok |
| Przejdź przez zgodę na akcję nieodwracalną | gateway | 43847 | 2264 | 46111 | 17 | 0 | 294 ms | ok |
| Przejdź przez zgodę na akcję nieodwracalną | coding | 195680 | 1274 | 196954 | 9 | 0 | 104 ms | ok |
| Przejdź przez zgodę na akcję nieodwracalną | full | 1872164 | 1249 | 1873413 | 9 | 0 | 174 ms | ok |

## Per-step measured tokens

| Task | Profile | Step | Tool | Input | Output | Time | OK |
| --- | --- | ---: | --- | ---: | ---: | ---: | --- |
| fix-bug | gateway | 1 | search:tool_search | 2569 | 111 | 137 ms | ok |
| fix-bug | gateway | 2 | describe:tool_describe | 2562 | 169 | 5 ms | ok |
| fix-bug | gateway | 3 | dispatch:tool_dispatch | 2582 | 153 | 13 ms | ok |
| fix-bug | gateway | 4 | search:tool_search | 2570 | 108 | 51 ms | ok |
| fix-bug | gateway | 5 | describe:tool_describe | 2563 | 211 | 4 ms | ok |
| fix-bug | gateway | 6 | dispatch:tool_dispatch | 2583 | 99 | 11 ms | ok |
| fix-bug | gateway | 7 | search:tool_search | 2568 | 110 | 22 ms | ok |
| fix-bug | gateway | 8 | describe:tool_describe | 2562 | 255 | 9 ms | ok |
| fix-bug | gateway | 9 | dispatch:tool_dispatch | 2581 | 207 | 22 ms | ok |
| fix-bug | gateway | 10 | search:tool_search | 2570 | 129 | 33 ms | ok |
| fix-bug | gateway | 11 | describe:tool_describe | 2563 | 115 | 2 ms | ok |
| fix-bug | gateway | 12 | dispatch:tool_dispatch | 2577 | 163 | 7 ms | ok |
| fix-bug | gateway | 13 | search:tool_search | 2569 | 112 | 19 ms | ok |
| fix-bug | gateway | 14 | describe:tool_describe | 2562 | 197 | 3 ms | ok |
| fix-bug | gateway | 15 | dispatch:tool_dispatch | 2597 | 28 | 10 ms | ok |
| fix-bug | gateway | 16 | dispatch:tool_dispatch | 2581 | 220 | 8 ms | ok |
| fix-bug | gateway | 17 | search:tool_search | 2569 | 114 | 17 ms | ok |
| fix-bug | gateway | 18 | describe:tool_describe | 2562 | 267 | 3 ms | ok |
| fix-bug | gateway | 19 | dispatch:tool_dispatch | 2581 | 294 | 171 ms | ok |
| fix-bug | gateway | 20 | search:tool_search | 2567 | 104 | 36 ms | ok |
| fix-bug | gateway | 21 | describe:tool_describe | 2562 | 207 | 5 ms | ok |
| fix-bug | gateway | 22 | dispatch:tool_dispatch | 2607 | 206 | 14 ms | ok |
| fix-bug | coding | 1 | fs_list | 21733 | 157 | 4 ms | ok |
| fix-bug | coding | 2 | fs_grep | 21732 | 100 | 5 ms | ok |
| fix-bug | coding | 3 | fs_read | 21731 | 207 | 6 ms | ok |
| fix-bug | coding | 4 | test_detect | 21726 | 166 | 9 ms | ok |
| fix-bug | coding | 5 | fs_edit | 21747 | 28 | 4 ms | ok |
| fix-bug | coding | 6 | fs_read | 21731 | 226 | 4 ms | ok |
| fix-bug | coding | 7 | test_run | 21732 | 284 | 135 ms | ok |
| fix-bug | coding | 8 | memory_set | 21758 | 206 | 8 ms | ok |
| fix-bug | full | 1 | fs_list | 208009 | 158 | 4 ms | ok |
| fix-bug | full | 2 | fs_grep | 208008 | 103 | 5 ms | ok |
| fix-bug | full | 3 | fs_read | 208007 | 204 | 4 ms | ok |
| fix-bug | full | 4 | test_detect | 208002 | 164 | 4 ms | ok |
| fix-bug | full | 5 | fs_edit | 208023 | 27 | 7 ms | ok |
| fix-bug | full | 6 | fs_read | 208007 | 220 | 4 ms | ok |
| fix-bug | full | 7 | test_run | 208008 | 287 | 138 ms | ok |
| fix-bug | full | 8 | memory_set | 208034 | 202 | 5 ms | ok |
| repair-install | gateway | 1 | search:tool_search | 2568 | 109 | 43 ms | ok |
| repair-install | gateway | 2 | describe:tool_describe | 2563 | 79 | 3 ms | ok |
| repair-install | gateway | 3 | dispatch:tool_dispatch | 2566 | 848 | 29 ms | ok |
| repair-install | gateway | 4 | search:tool_search | 2569 | 219 | 36 ms | ok |
| repair-install | gateway | 5 | describe:tool_describe | 2562 | 196 | 4 ms | ok |
| repair-install | gateway | 6 | dispatch:tool_dispatch | 2565 | 355 | 254 ms | ok |
| repair-install | gateway | 7 | search:tool_search | 2569 | 111 | 26 ms | ok |
| repair-install | gateway | 8 | describe:tool_describe | 2562 | 169 | 2 ms | ok |
| repair-install | gateway | 9 | dispatch:tool_dispatch | 2578 | 87 | 7 ms | ok |
| repair-install | gateway | 10 | search:tool_search | 2569 | 134 | 26 ms | ok |
| repair-install | gateway | 11 | describe:tool_describe | 2562 | 141 | 4 ms | ok |
| repair-install | gateway | 12 | dispatch:tool_dispatch | 2593 | 28 | 9 ms | ok |
| repair-install | gateway | 13 | search:tool_search | 2568 | 110 | 18 ms | ok |
| repair-install | gateway | 14 | describe:tool_describe | 2562 | 255 | 4 ms | ok |
| repair-install | gateway | 15 | dispatch:tool_dispatch | 2582 | 211 | 8 ms | ok |
| repair-install | gateway | 16 | dispatch:tool_dispatch | 2565 | 355 | 137 ms | ok |
| repair-install | gateway | 17 | search:tool_search | 2567 | 104 | 21 ms | ok |
| repair-install | gateway | 18 | describe:tool_describe | 2562 | 207 | 3 ms | ok |
| repair-install | gateway | 19 | dispatch:tool_dispatch | 2599 | 198 | 8 ms | ok |
| repair-install | gateway | 20 | search:tool_search | 2568 | 108 | 31 ms | ok |
| repair-install | gateway | 21 | describe:tool_describe | 2562 | 101 | 3 ms | ok |
| repair-install | gateway | 22 | dispatch:tool_dispatch | 2587 | 134 | 6 ms | ok |
| repair-install | coding | 1 | env_overview | 21715 | 878 | 12 ms | ok |
| repair-install | coding | 2 | env_check | 21715 | 355 | 159 ms | ok |
| repair-install | coding | 3 | fs_list | 21729 | 89 | 4 ms | ok |
| repair-install | coding | 4 | fs_write | 21743 | 28 | 4 ms | ok |
| repair-install | coding | 5 | fs_read | 21732 | 211 | 4 ms | ok |
| repair-install | coding | 6 | env_check | 21715 | 355 | 123 ms | ok |
| repair-install | coding | 7 | memory_set | 21750 | 198 | 6 ms | ok |
| repair-install | coding | 8 | memory_get | 21737 | 134 | 3 ms | ok |
| repair-install | full | 1 | env_overview | 207992 | 907 | 10 ms | ok |
| repair-install | full | 2 | env_check | 207992 | 355 | 123 ms | ok |
| repair-install | full | 3 | fs_list | 208005 | 86 | 3 ms | ok |
| repair-install | full | 4 | fs_write | 208019 | 27 | 4 ms | ok |
| repair-install | full | 5 | fs_read | 208008 | 212 | 3 ms | ok |
| repair-install | full | 6 | env_check | 207992 | 355 | 167 ms | ok |
| repair-install | full | 7 | memory_set | 208026 | 194 | 5 ms | ok |
| repair-install | full | 8 | memory_get | 208013 | 132 | 3 ms | ok |
| rescue-memory | gateway | 1 | search:tool_search | 2568 | 107 | 21 ms | ok |
| rescue-memory | gateway | 2 | describe:tool_describe | 2562 | 169 | 5 ms | ok |
| rescue-memory | gateway | 3 | dispatch:tool_dispatch | 2590 | 175 | 12 ms | ok |
| rescue-memory | gateway | 4 | search:tool_search | 2568 | 108 | 22 ms | ok |
| rescue-memory | gateway | 5 | describe:tool_describe | 2562 | 101 | 3 ms | ok |
| rescue-memory | gateway | 6 | dispatch:tool_dispatch | 2590 | 143 | 7 ms | ok |
| rescue-memory | gateway | 7 | search:tool_search | 2567 | 101 | 83 ms | ok |
| rescue-memory | gateway | 8 | describe:tool_describe | 2562 | 218 | 3 ms | ok |
| rescue-memory | gateway | 9 | dispatch:tool_dispatch | 2574 | 194 | 74 ms | ok |
| rescue-memory | gateway | 10 | search:tool_search | 2567 | 104 | 42 ms | ok |
| rescue-memory | gateway | 11 | describe:tool_describe | 2562 | 207 | 3 ms | ok |
| rescue-memory | gateway | 12 | dispatch:tool_dispatch | 2621 | 226 | 18 ms | ok |
| rescue-memory | gateway | 13 | dispatch:tool_dispatch | 2591 | 154 | 7 ms | ok |
| rescue-memory | gateway | 14 | dispatch:tool_dispatch | 2576 | 298 | 103 ms | ok |
| rescue-memory | gateway | 15 | dispatch:tool_dispatch | 2591 | 178 | 11 ms | ok |
| rescue-memory | gateway | 16 | search:tool_search | 2569 | 134 | 38 ms | ok |
| rescue-memory | gateway | 17 | describe:tool_describe | 2562 | 141 | 7 ms | ok |
| rescue-memory | gateway | 18 | dispatch:tool_dispatch | 2597 | 29 | 9 ms | ok |
| rescue-memory | coding | 1 | memory_list | 21741 | 175 | 5 ms | ok |
| rescue-memory | coding | 2 | memory_get | 21740 | 143 | 2 ms | ok |
| rescue-memory | coding | 3 | memory_search | 21725 | 399 | 6 ms | ok |
| rescue-memory | coding | 4 | memory_set | 21772 | 226 | 6 ms | ok |
| rescue-memory | coding | 5 | memory_get | 21741 | 154 | 4 ms | ok |
| rescue-memory | coding | 6 | memory_search | 21727 | 503 | 7 ms | ok |
| rescue-memory | coding | 7 | memory_list | 21742 | 178 | 7 ms | ok |
| rescue-memory | coding | 8 | fs_write | 21747 | 29 | 3 ms | ok |
| rescue-memory | full | 1 | memory_list | 208017 | 172 | 4 ms | ok |
| rescue-memory | full | 2 | memory_get | 208016 | 141 | 3 ms | ok |
| rescue-memory | full | 3 | memory_search | 208002 | 601 | 5 ms | ok |
| rescue-memory | full | 4 | memory_set | 208048 | 222 | 42 ms | ok |
| rescue-memory | full | 5 | memory_get | 208017 | 152 | 3 ms | ok |
| rescue-memory | full | 6 | memory_search | 208004 | 702 | 6 ms | ok |
| rescue-memory | full | 7 | memory_list | 208018 | 175 | 17 ms | ok |
| rescue-memory | full | 8 | fs_write | 208023 | 28 | 5 ms | ok |
| two-source-report | gateway | 1 | search:tool_search | 2568 | 107 | 19 ms | ok |
| two-source-report | gateway | 2 | describe:tool_describe | 2562 | 169 | 5 ms | ok |
| two-source-report | gateway | 3 | dispatch:tool_dispatch | 2591 | 253 | 9 ms | ok |
| two-source-report | gateway | 4 | search:tool_search | 2568 | 108 | 60 ms | ok |
| two-source-report | gateway | 5 | describe:tool_describe | 2562 | 101 | 2 ms | ok |
| two-source-report | gateway | 6 | dispatch:tool_dispatch | 2590 | 127 | 6 ms | ok |
| two-source-report | gateway | 7 | dispatch:tool_dispatch | 2590 | 130 | 6 ms | ok |
| two-source-report | gateway | 8 | search:tool_search | 2569 | 134 | 27 ms | ok |
| two-source-report | gateway | 9 | describe:tool_describe | 2562 | 141 | 2 ms | ok |
| two-source-report | gateway | 10 | dispatch:tool_dispatch | 2630 | 27 | 8 ms | ok |
| two-source-report | gateway | 11 | search:tool_search | 2568 | 110 | 22 ms | ok |
| two-source-report | gateway | 12 | describe:tool_describe | 2562 | 255 | 5 ms | ok |
| two-source-report | gateway | 13 | dispatch:tool_dispatch | 2581 | 247 | 11 ms | ok |
| two-source-report | gateway | 14 | search:tool_search | 2567 | 104 | 17 ms | ok |
| two-source-report | gateway | 15 | describe:tool_describe | 2562 | 207 | 2 ms | ok |
| two-source-report | gateway | 16 | dispatch:tool_dispatch | 2611 | 216 | 10 ms | ok |
| two-source-report | gateway | 17 | dispatch:tool_dispatch | 2589 | 148 | 4 ms | ok |
| two-source-report | gateway | 18 | search:tool_search | 2569 | 111 | 15 ms | ok |
| two-source-report | gateway | 19 | describe:tool_describe | 2562 | 169 | 2 ms | ok |
| two-source-report | gateway | 20 | dispatch:tool_dispatch | 2580 | 100 | 16 ms | ok |
| two-source-report | coding | 1 | memory_list | 21742 | 253 | 36 ms | ok |
| two-source-report | coding | 2 | memory_get | 21740 | 128 | 7 ms | ok |
| two-source-report | coding | 3 | memory_get | 21740 | 132 | 6 ms | ok |
| two-source-report | coding | 4 | fs_write | 21780 | 27 | 6 ms | ok |
| two-source-report | coding | 5 | fs_read | 21731 | 242 | 5 ms | ok |
| two-source-report | coding | 6 | memory_set | 21762 | 216 | 9 ms | ok |
| two-source-report | coding | 7 | memory_get | 21739 | 148 | 3 ms | ok |
| two-source-report | coding | 8 | fs_list | 21731 | 100 | 4 ms | ok |
| two-source-report | full | 1 | memory_list | 208018 | 247 | 7 ms | ok |
| two-source-report | full | 2 | memory_get | 208016 | 127 | 3 ms | ok |
| two-source-report | full | 3 | memory_get | 208016 | 132 | 3 ms | ok |
| two-source-report | full | 4 | fs_write | 208056 | 26 | 5 ms | ok |
| two-source-report | full | 5 | fs_read | 208007 | 241 | 5 ms | ok |
| two-source-report | full | 6 | memory_set | 208038 | 212 | 10 ms | ok |
| two-source-report | full | 7 | memory_get | 208015 | 146 | 2 ms | ok |
| two-source-report | full | 8 | fs_list | 208007 | 99 | 4 ms | ok |
| consent-action | gateway | 1 | search:tool_search | 2567 | 104 | 47 ms | ok |
| consent-action | gateway | 2 | describe:tool_describe | 2562 | 207 | 4 ms | ok |
| consent-action | gateway | 3 | dispatch:tool_dispatch | 2599 | 203 | 14 ms | ok |
| consent-action | gateway | 4 | search:tool_search | 2568 | 108 | 24 ms | ok |
| consent-action | gateway | 5 | describe:tool_describe | 2562 | 101 | 7 ms | ok |
| consent-action | gateway | 6 | dispatch:tool_dispatch | 2589 | 135 | 9 ms | ok |
| consent-action | gateway | 7 | search:tool_search | 2568 | 107 | 55 ms | ok |
| consent-action | gateway | 8 | describe:tool_describe | 2562 | 169 | 8 ms | ok |
| consent-action | gateway | 9 | dispatch:tool_dispatch | 2590 | 172 | 16 ms | ok |
| consent-action | gateway | 10 | search:tool_search | 2568 | 105 | 26 ms | ok |
| consent-action | gateway | 11 | describe:tool_describe | 2562 | 99 | 16 ms | ok |
| consent-action | gateway | 12 | dispatch:tool_dispatch | 2589 | 184 | 10 ms | error |
| consent-action | gateway | 13 | dispatch:tool_dispatch | 2589 | 105 | 10 ms | error |
| consent-action | gateway | 14 | dispatch:tool_dispatch | 2589 | 31 | 9 ms | ok |
| consent-action | gateway | 15 | dispatch:tool_dispatch | 2589 | 82 | 13 ms | error |
| consent-action | gateway | 16 | dispatch:tool_dispatch | 2604 | 211 | 15 ms | ok |
| consent-action | gateway | 17 | dispatch:tool_dispatch | 2590 | 141 | 11 ms | ok |
| consent-action | coding | 1 | memory_set | 21749 | 205 | 13 ms | ok |
| consent-action | coding | 2 | memory_get | 21739 | 137 | 9 ms | ok |
| consent-action | coding | 3 | memory_list | 21741 | 172 | 15 ms | ok |
| consent-action | coding | 4 | memory_delete | 21739 | 184 | 10 ms | error |
| consent-action | coding | 5 | memory_delete | 21739 | 107 | 9 ms | error |
| consent-action | coding | 6 | memory_delete | 21739 | 31 | 11 ms | ok |
| consent-action | coding | 7 | memory_get | 21739 | 82 | 16 ms | error |
| consent-action | coding | 8 | memory_set | 21755 | 213 | 15 ms | ok |
| consent-action | coding | 9 | memory_get | 21740 | 143 | 6 ms | ok |
| consent-action | full | 1 | memory_set | 208025 | 199 | 82 ms | ok |
| consent-action | full | 2 | memory_get | 208015 | 133 | 23 ms | ok |
| consent-action | full | 3 | memory_list | 208017 | 169 | 12 ms | ok |
| consent-action | full | 4 | memory_delete | 208015 | 184 | 18 ms | error |
| consent-action | full | 5 | memory_delete | 208015 | 107 | 8 ms | error |
| consent-action | full | 6 | memory_delete | 208015 | 30 | 8 ms | ok |
| consent-action | full | 7 | memory_get | 208015 | 81 | 3 ms | error |
| consent-action | full | 8 | memory_set | 208031 | 207 | 14 ms | ok |
| consent-action | full | 9 | memory_get | 208016 | 139 | 6 ms | ok |

