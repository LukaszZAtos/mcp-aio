# Task cost evaluation (R15)

Five realistic tasks, 6-12 steps each, run against the real server in three profiles. Every token number comes from the server trace: `tools/list` results are measured into custom trace events, and `tools/call` events measure arguments and response content with `tokensMeasured: true`. The tokenizer is `gpt-tokenizer` r50k_base (lazy-loaded lighter BPE route; version in `tasks.json`).

Compared with R14: R14 counted `o200k_base` in this script on raw JSON-RPC/HTTP bodies. R15 uses the lighter `r50k_base` in the server, takes the schema from the server `tools/list` trace, input from measured arguments (without the JSON-RPC envelope), and output from measured response content (without the HTTP/JSON-RPC envelope). Those three differences explain the change in every row.

R15 vs R14 average total tokens per task: gateway 58,355 → 54,155 (-7.2%); coding 159,118 → 179,852 (+13.0%); full 1,353,728 → 1,702,868 (+25.8%).

| Task | Profile | Input tokens | Output tokens | Total tokens | Calls | Redundant | Time | Result |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | --- |
| Znajdź plik i popraw błąd | gateway | 56607 | 3576 | 60183 | 22 | 0 | 834 ms | ok |
| Znajdź plik i popraw błąd | coding | 173890 | 1385 | 175275 | 8 | 0 | 294 ms | ok |
| Znajdź plik i popraw błąd | full | 1659690 | 1367 | 1661057 | 8 | 0 | 247 ms | ok |
| Sprawdź stan instalacji i napraw | gateway | 56548 | 4259 | 60807 | 22 | 0 | 896 ms | ok |
| Sprawdź stan instalacji i napraw | coding | 173836 | 2248 | 176084 | 8 | 0 | 515 ms | ok |
| Sprawdź stan instalacji i napraw | full | 1659639 | 2272 | 1661911 | 8 | 0 | 374 ms | ok |
| Uratuj pamięć i sprawdź jakość | gateway | 46379 | 2788 | 49167 | 18 | 0 | 395 ms | ok |
| Uratuj pamięć i sprawdź jakość | coding | 173935 | 1806 | 175741 | 8 | 0 | 72 ms | ok |
| Uratuj pamięć i sprawdź jakość | full | 1659737 | 2193 | 1661930 | 8 | 0 | 57 ms | ok |
| Przygotuj raport z dwóch źródeł | gateway | 51543 | 2963 | 54506 | 20 | 0 | 279 ms | ok |
| Przygotuj raport z dwóch źródeł | coding | 173965 | 1241 | 175206 | 8 | 0 | 55 ms | ok |
| Przygotuj raport z dwóch źródeł | full | 1659765 | 1226 | 1660991 | 8 | 0 | 35 ms | ok |
| Przejdź przez zgodę na akcję nieodwracalną | gateway | 43847 | 2265 | 46112 | 17 | 0 | 245 ms | ok |
| Przejdź przez zgodę na akcję nieodwracalną | coding | 195680 | 1272 | 196952 | 9 | 0 | 72 ms | ok |
| Przejdź przez zgodę na akcję nieodwracalną | full | 1867205 | 1244 | 1868449 | 9 | 0 | 69 ms | ok |

## Per-step measured tokens

| Task | Profile | Step | Tool | Input | Output | Time | OK |
| --- | --- | ---: | --- | ---: | ---: | ---: | --- |
| fix-bug | gateway | 1 | search:tool_search | 2569 | 111 | 184 ms | ok |
| fix-bug | gateway | 2 | describe:tool_describe | 2562 | 169 | 5 ms | ok |
| fix-bug | gateway | 3 | dispatch:tool_dispatch | 2582 | 153 | 14 ms | ok |
| fix-bug | gateway | 4 | search:tool_search | 2570 | 108 | 49 ms | ok |
| fix-bug | gateway | 5 | describe:tool_describe | 2563 | 211 | 5 ms | ok |
| fix-bug | gateway | 6 | dispatch:tool_dispatch | 2583 | 99 | 10 ms | ok |
| fix-bug | gateway | 7 | search:tool_search | 2568 | 110 | 37 ms | ok |
| fix-bug | gateway | 8 | describe:tool_describe | 2562 | 255 | 3 ms | ok |
| fix-bug | gateway | 9 | dispatch:tool_dispatch | 2581 | 207 | 9 ms | ok |
| fix-bug | gateway | 10 | search:tool_search | 2570 | 129 | 19 ms | ok |
| fix-bug | gateway | 11 | describe:tool_describe | 2563 | 115 | 12 ms | ok |
| fix-bug | gateway | 12 | dispatch:tool_dispatch | 2577 | 163 | 17 ms | ok |
| fix-bug | gateway | 13 | search:tool_search | 2569 | 112 | 47 ms | ok |
| fix-bug | gateway | 14 | describe:tool_describe | 2562 | 197 | 15 ms | ok |
| fix-bug | gateway | 15 | dispatch:tool_dispatch | 2597 | 28 | 12 ms | ok |
| fix-bug | gateway | 16 | dispatch:tool_dispatch | 2581 | 220 | 8 ms | ok |
| fix-bug | gateway | 17 | search:tool_search | 2569 | 114 | 31 ms | ok |
| fix-bug | gateway | 18 | describe:tool_describe | 2562 | 267 | 6 ms | ok |
| fix-bug | gateway | 19 | dispatch:tool_dispatch | 2581 | 291 | 279 ms | ok |
| fix-bug | gateway | 20 | search:tool_search | 2567 | 104 | 41 ms | ok |
| fix-bug | gateway | 21 | describe:tool_describe | 2562 | 207 | 4 ms | ok |
| fix-bug | gateway | 22 | dispatch:tool_dispatch | 2607 | 206 | 27 ms | ok |
| fix-bug | coding | 1 | fs_list | 21733 | 157 | 6 ms | ok |
| fix-bug | coding | 2 | fs_grep | 21732 | 100 | 8 ms | ok |
| fix-bug | coding | 3 | fs_read | 21731 | 207 | 10 ms | ok |
| fix-bug | coding | 4 | test_detect | 21726 | 168 | 8 ms | ok |
| fix-bug | coding | 5 | fs_edit | 21747 | 28 | 15 ms | ok |
| fix-bug | coding | 6 | fs_read | 21731 | 226 | 6 ms | ok |
| fix-bug | coding | 7 | test_run | 21732 | 291 | 232 ms | ok |
| fix-bug | coding | 8 | memory_set | 21758 | 208 | 9 ms | ok |
| fix-bug | full | 1 | fs_list | 207458 | 158 | 11 ms | ok |
| fix-bug | full | 2 | fs_grep | 207457 | 103 | 8 ms | ok |
| fix-bug | full | 3 | fs_read | 207456 | 204 | 4 ms | ok |
| fix-bug | full | 4 | test_detect | 207451 | 164 | 4 ms | ok |
| fix-bug | full | 5 | fs_edit | 207472 | 27 | 4 ms | ok |
| fix-bug | full | 6 | fs_read | 207456 | 220 | 5 ms | ok |
| fix-bug | full | 7 | test_run | 207457 | 289 | 206 ms | ok |
| fix-bug | full | 8 | memory_set | 207483 | 202 | 5 ms | ok |
| repair-install | gateway | 1 | search:tool_search | 2568 | 109 | 33 ms | ok |
| repair-install | gateway | 2 | describe:tool_describe | 2563 | 79 | 3 ms | ok |
| repair-install | gateway | 3 | dispatch:tool_dispatch | 2566 | 848 | 31 ms | ok |
| repair-install | gateway | 4 | search:tool_search | 2569 | 219 | 22 ms | ok |
| repair-install | gateway | 5 | describe:tool_describe | 2562 | 196 | 5 ms | ok |
| repair-install | gateway | 6 | dispatch:tool_dispatch | 2565 | 355 | 439 ms | ok |
| repair-install | gateway | 7 | search:tool_search | 2569 | 111 | 31 ms | ok |
| repair-install | gateway | 8 | describe:tool_describe | 2562 | 169 | 12 ms | ok |
| repair-install | gateway | 9 | dispatch:tool_dispatch | 2578 | 87 | 15 ms | ok |
| repair-install | gateway | 10 | search:tool_search | 2569 | 134 | 49 ms | ok |
| repair-install | gateway | 11 | describe:tool_describe | 2562 | 141 | 7 ms | ok |
| repair-install | gateway | 12 | dispatch:tool_dispatch | 2593 | 28 | 8 ms | ok |
| repair-install | gateway | 13 | search:tool_search | 2568 | 110 | 23 ms | ok |
| repair-install | gateway | 14 | describe:tool_describe | 2562 | 255 | 2 ms | ok |
| repair-install | gateway | 15 | dispatch:tool_dispatch | 2582 | 211 | 11 ms | ok |
| repair-install | gateway | 16 | dispatch:tool_dispatch | 2565 | 355 | 136 ms | ok |
| repair-install | gateway | 17 | search:tool_search | 2567 | 104 | 19 ms | ok |
| repair-install | gateway | 18 | describe:tool_describe | 2562 | 207 | 3 ms | ok |
| repair-install | gateway | 19 | dispatch:tool_dispatch | 2599 | 198 | 8 ms | ok |
| repair-install | gateway | 20 | search:tool_search | 2568 | 108 | 25 ms | ok |
| repair-install | gateway | 21 | describe:tool_describe | 2562 | 101 | 4 ms | ok |
| repair-install | gateway | 22 | dispatch:tool_dispatch | 2587 | 134 | 10 ms | ok |
| repair-install | coding | 1 | env_overview | 21715 | 878 | 47 ms | ok |
| repair-install | coding | 2 | env_check | 21715 | 355 | 223 ms | ok |
| repair-install | coding | 3 | fs_list | 21729 | 89 | 5 ms | ok |
| repair-install | coding | 4 | fs_write | 21743 | 28 | 8 ms | ok |
| repair-install | coding | 5 | fs_read | 21732 | 211 | 7 ms | ok |
| repair-install | coding | 6 | env_check | 21715 | 355 | 195 ms | ok |
| repair-install | coding | 7 | memory_set | 21750 | 198 | 22 ms | ok |
| repair-install | coding | 8 | memory_get | 21737 | 134 | 8 ms | ok |
| repair-install | full | 1 | env_overview | 207441 | 907 | 12 ms | ok |
| repair-install | full | 2 | env_check | 207441 | 355 | 138 ms | ok |
| repair-install | full | 3 | fs_list | 207454 | 86 | 5 ms | ok |
| repair-install | full | 4 | fs_write | 207468 | 27 | 4 ms | ok |
| repair-install | full | 5 | fs_read | 207457 | 212 | 4 ms | ok |
| repair-install | full | 6 | env_check | 207441 | 355 | 188 ms | ok |
| repair-install | full | 7 | memory_set | 207475 | 196 | 16 ms | ok |
| repair-install | full | 8 | memory_get | 207462 | 134 | 7 ms | ok |
| rescue-memory | gateway | 1 | search:tool_search | 2568 | 107 | 28 ms | ok |
| rescue-memory | gateway | 2 | describe:tool_describe | 2562 | 169 | 4 ms | ok |
| rescue-memory | gateway | 3 | dispatch:tool_dispatch | 2590 | 175 | 20 ms | ok |
| rescue-memory | gateway | 4 | search:tool_search | 2568 | 108 | 30 ms | ok |
| rescue-memory | gateway | 5 | describe:tool_describe | 2562 | 101 | 2 ms | ok |
| rescue-memory | gateway | 6 | dispatch:tool_dispatch | 2590 | 144 | 6 ms | ok |
| rescue-memory | gateway | 7 | search:tool_search | 2567 | 101 | 25 ms | ok |
| rescue-memory | gateway | 8 | describe:tool_describe | 2562 | 218 | 6 ms | ok |
| rescue-memory | gateway | 9 | dispatch:tool_dispatch | 2574 | 194 | 106 ms | ok |
| rescue-memory | gateway | 10 | search:tool_search | 2567 | 104 | 40 ms | ok |
| rescue-memory | gateway | 11 | describe:tool_describe | 2562 | 207 | 2 ms | ok |
| rescue-memory | gateway | 12 | dispatch:tool_dispatch | 2621 | 226 | 8 ms | ok |
| rescue-memory | gateway | 13 | dispatch:tool_dispatch | 2591 | 154 | 5 ms | ok |
| rescue-memory | gateway | 14 | dispatch:tool_dispatch | 2576 | 298 | 68 ms | ok |
| rescue-memory | gateway | 15 | dispatch:tool_dispatch | 2591 | 178 | 7 ms | ok |
| rescue-memory | gateway | 16 | search:tool_search | 2569 | 134 | 21 ms | ok |
| rescue-memory | gateway | 17 | describe:tool_describe | 2562 | 141 | 2 ms | ok |
| rescue-memory | gateway | 18 | dispatch:tool_dispatch | 2597 | 29 | 15 ms | ok |
| rescue-memory | coding | 1 | memory_list | 21741 | 175 | 9 ms | ok |
| rescue-memory | coding | 2 | memory_get | 21740 | 142 | 6 ms | ok |
| rescue-memory | coding | 3 | memory_search | 21725 | 399 | 12 ms | ok |
| rescue-memory | coding | 4 | memory_set | 21772 | 226 | 20 ms | ok |
| rescue-memory | coding | 5 | memory_get | 21741 | 154 | 3 ms | ok |
| rescue-memory | coding | 6 | memory_search | 21727 | 503 | 4 ms | ok |
| rescue-memory | coding | 7 | memory_list | 21742 | 178 | 8 ms | ok |
| rescue-memory | coding | 8 | fs_write | 21747 | 29 | 10 ms | ok |
| rescue-memory | full | 1 | memory_list | 207466 | 172 | 7 ms | ok |
| rescue-memory | full | 2 | memory_get | 207465 | 141 | 2 ms | ok |
| rescue-memory | full | 3 | memory_search | 207451 | 601 | 7 ms | ok |
| rescue-memory | full | 4 | memory_set | 207497 | 222 | 6 ms | ok |
| rescue-memory | full | 5 | memory_get | 207466 | 152 | 7 ms | ok |
| rescue-memory | full | 6 | memory_search | 207453 | 702 | 7 ms | ok |
| rescue-memory | full | 7 | memory_list | 207467 | 175 | 11 ms | ok |
| rescue-memory | full | 8 | fs_write | 207472 | 28 | 10 ms | ok |
| two-source-report | gateway | 1 | search:tool_search | 2568 | 107 | 31 ms | ok |
| two-source-report | gateway | 2 | describe:tool_describe | 2562 | 169 | 38 ms | ok |
| two-source-report | gateway | 3 | dispatch:tool_dispatch | 2591 | 253 | 10 ms | ok |
| two-source-report | gateway | 4 | search:tool_search | 2568 | 108 | 22 ms | ok |
| two-source-report | gateway | 5 | describe:tool_describe | 2562 | 101 | 3 ms | ok |
| two-source-report | gateway | 6 | dispatch:tool_dispatch | 2590 | 127 | 14 ms | ok |
| two-source-report | gateway | 7 | dispatch:tool_dispatch | 2590 | 129 | 7 ms | ok |
| two-source-report | gateway | 8 | search:tool_search | 2569 | 134 | 18 ms | ok |
| two-source-report | gateway | 9 | describe:tool_describe | 2562 | 141 | 3 ms | ok |
| two-source-report | gateway | 10 | dispatch:tool_dispatch | 2630 | 27 | 8 ms | ok |
| two-source-report | gateway | 11 | search:tool_search | 2568 | 110 | 19 ms | ok |
| two-source-report | gateway | 12 | describe:tool_describe | 2562 | 255 | 2 ms | ok |
| two-source-report | gateway | 13 | dispatch:tool_dispatch | 2581 | 247 | 6 ms | ok |
| two-source-report | gateway | 14 | search:tool_search | 2567 | 104 | 22 ms | ok |
| two-source-report | gateway | 15 | describe:tool_describe | 2562 | 207 | 3 ms | ok |
| two-source-report | gateway | 16 | dispatch:tool_dispatch | 2611 | 216 | 20 ms | ok |
| two-source-report | gateway | 17 | dispatch:tool_dispatch | 2589 | 148 | 5 ms | ok |
| two-source-report | gateway | 18 | search:tool_search | 2569 | 111 | 16 ms | ok |
| two-source-report | gateway | 19 | describe:tool_describe | 2562 | 169 | 15 ms | ok |
| two-source-report | gateway | 20 | dispatch:tool_dispatch | 2580 | 100 | 17 ms | ok |
| two-source-report | coding | 1 | memory_list | 21742 | 253 | 6 ms | ok |
| two-source-report | coding | 2 | memory_get | 21740 | 127 | 5 ms | ok |
| two-source-report | coding | 3 | memory_get | 21740 | 128 | 3 ms | ok |
| two-source-report | coding | 4 | fs_write | 21780 | 27 | 10 ms | ok |
| two-source-report | coding | 5 | fs_read | 21731 | 242 | 5 ms | ok |
| two-source-report | coding | 6 | memory_set | 21762 | 216 | 16 ms | ok |
| two-source-report | coding | 7 | memory_get | 21739 | 148 | 4 ms | ok |
| two-source-report | coding | 8 | fs_list | 21731 | 100 | 6 ms | ok |
| two-source-report | full | 1 | memory_list | 207467 | 247 | 6 ms | ok |
| two-source-report | full | 2 | memory_get | 207465 | 126 | 6 ms | ok |
| two-source-report | full | 3 | memory_get | 207465 | 129 | 3 ms | ok |
| two-source-report | full | 4 | fs_write | 207505 | 26 | 3 ms | ok |
| two-source-report | full | 5 | fs_read | 207456 | 241 | 4 ms | ok |
| two-source-report | full | 6 | memory_set | 207487 | 212 | 7 ms | ok |
| two-source-report | full | 7 | memory_get | 207464 | 146 | 3 ms | ok |
| two-source-report | full | 8 | fs_list | 207456 | 99 | 3 ms | ok |
| consent-action | gateway | 1 | search:tool_search | 2567 | 104 | 17 ms | ok |
| consent-action | gateway | 2 | describe:tool_describe | 2562 | 207 | 2 ms | ok |
| consent-action | gateway | 3 | dispatch:tool_dispatch | 2599 | 205 | 13 ms | ok |
| consent-action | gateway | 4 | search:tool_search | 2568 | 108 | 20 ms | ok |
| consent-action | gateway | 5 | describe:tool_describe | 2562 | 101 | 5 ms | ok |
| consent-action | gateway | 6 | dispatch:tool_dispatch | 2589 | 137 | 4 ms | ok |
| consent-action | gateway | 7 | search:tool_search | 2568 | 107 | 20 ms | ok |
| consent-action | gateway | 8 | describe:tool_describe | 2562 | 169 | 10 ms | ok |
| consent-action | gateway | 9 | dispatch:tool_dispatch | 2590 | 172 | 17 ms | ok |
| consent-action | gateway | 10 | search:tool_search | 2568 | 105 | 17 ms | ok |
| consent-action | gateway | 11 | describe:tool_describe | 2562 | 99 | 3 ms | ok |
| consent-action | gateway | 12 | dispatch:tool_dispatch | 2589 | 184 | 14 ms | error |
| consent-action | gateway | 13 | dispatch:tool_dispatch | 2589 | 102 | 10 ms | error |
| consent-action | gateway | 14 | dispatch:tool_dispatch | 2589 | 31 | 24 ms | ok |
| consent-action | gateway | 15 | dispatch:tool_dispatch | 2589 | 82 | 7 ms | error |
| consent-action | gateway | 16 | dispatch:tool_dispatch | 2604 | 211 | 53 ms | ok |
| consent-action | gateway | 17 | dispatch:tool_dispatch | 2590 | 141 | 9 ms | ok |
| consent-action | coding | 1 | memory_set | 21749 | 205 | 13 ms | ok |
| consent-action | coding | 2 | memory_get | 21739 | 137 | 3 ms | ok |
| consent-action | coding | 3 | memory_list | 21741 | 172 | 12 ms | ok |
| consent-action | coding | 4 | memory_delete | 21739 | 184 | 8 ms | error |
| consent-action | coding | 5 | memory_delete | 21739 | 109 | 11 ms | error |
| consent-action | coding | 6 | memory_delete | 21739 | 31 | 8 ms | ok |
| consent-action | coding | 7 | memory_get | 21739 | 82 | 4 ms | error |
| consent-action | coding | 8 | memory_set | 21755 | 211 | 9 ms | ok |
| consent-action | coding | 9 | memory_get | 21740 | 141 | 4 ms | ok |
| consent-action | full | 1 | memory_set | 207474 | 199 | 17 ms | ok |
| consent-action | full | 2 | memory_get | 207464 | 133 | 8 ms | ok |
| consent-action | full | 3 | memory_list | 207466 | 169 | 8 ms | ok |
| consent-action | full | 4 | memory_delete | 207464 | 184 | 9 ms | error |
| consent-action | full | 5 | memory_delete | 207464 | 102 | 3 ms | error |
| consent-action | full | 6 | memory_delete | 207464 | 30 | 6 ms | ok |
| consent-action | full | 7 | memory_get | 207464 | 81 | 8 ms | error |
| consent-action | full | 8 | memory_set | 207480 | 207 | 8 ms | ok |
| consent-action | full | 9 | memory_get | 207465 | 139 | 2 ms | ok |

