# Task cost evaluation (R15)

Five realistic tasks, 6-12 steps each, run against the real server in three profiles. Every token number comes from the server trace: `tools/list` results are measured into custom trace events, and `tools/call` events measure arguments and response content with `tokensMeasured: true`. The tokenizer is `gpt-tokenizer` r50k_base (lazy-loaded lighter BPE route; version in `tasks.json`).

Compared with R14: R14 counted `o200k_base` in this script on raw JSON-RPC/HTTP bodies. R15 uses the lighter `r50k_base` in the server, takes the schema from the server `tools/list` trace, input from measured arguments (without the JSON-RPC envelope), and output from measured response content (without the HTTP/JSON-RPC envelope). Those three differences explain the change in every row.

R15 vs R14 average total tokens per task: gateway 58,355 → 54,156 (-7.2%); coding 159,118 → 179,852 (+13.0%); full 1,353,728 → 1,713,609 (+26.6%).

| Task | Profile | Input tokens | Output tokens | Total tokens | Calls | Redundant | Time | Result |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | --- |
| Znajdź plik i popraw błąd | gateway | 56607 | 3576 | 60183 | 22 | 0 | 759 ms | ok |
| Znajdź plik i popraw błąd | coding | 173890 | 1381 | 175271 | 8 | 0 | 222 ms | ok |
| Znajdź plik i popraw błąd | full | 1670170 | 1366 | 1671536 | 8 | 0 | 152 ms | ok |
| Sprawdź stan instalacji i napraw | gateway | 56548 | 4259 | 60807 | 22 | 0 | 881 ms | ok |
| Sprawdź stan instalacji i napraw | coding | 173836 | 2252 | 176088 | 8 | 0 | 413 ms | ok |
| Sprawdź stan instalacji i napraw | full | 1670119 | 2268 | 1672387 | 8 | 0 | 327 ms | ok |
| Uratuj pamięć i sprawdź jakość | gateway | 46379 | 2786 | 49165 | 18 | 0 | 504 ms | ok |
| Uratuj pamięć i sprawdź jakość | coding | 173935 | 1806 | 175741 | 8 | 0 | 58 ms | ok |
| Uratuj pamięć i sprawdź jakość | full | 1670217 | 2193 | 1672410 | 8 | 0 | 63 ms | ok |
| Przygotuj raport z dwóch źródeł | gateway | 51543 | 2967 | 54510 | 20 | 0 | 292 ms | ok |
| Przygotuj raport z dwóch źródeł | coding | 173965 | 1243 | 175208 | 8 | 0 | 84 ms | ok |
| Przygotuj raport z dwóch źródeł | full | 1670245 | 1226 | 1671471 | 8 | 0 | 43 ms | ok |
| Przejdź przez zgodę na akcję nieodwracalną | gateway | 43847 | 2266 | 46113 | 17 | 0 | 212 ms | ok |
| Przejdź przez zgodę na akcję nieodwracalną | coding | 195680 | 1272 | 196952 | 9 | 0 | 62 ms | ok |
| Przejdź przez zgodę na akcję nieodwracalną | full | 1878995 | 1244 | 1880239 | 9 | 0 | 53 ms | ok |

## Per-step measured tokens

| Task | Profile | Step | Tool | Input | Output | Time | OK |
| --- | --- | ---: | --- | ---: | ---: | ---: | --- |
| fix-bug | gateway | 1 | search:tool_search | 2569 | 111 | 171 ms | ok |
| fix-bug | gateway | 2 | describe:tool_describe | 2562 | 169 | 9 ms | ok |
| fix-bug | gateway | 3 | dispatch:tool_dispatch | 2582 | 153 | 16 ms | ok |
| fix-bug | gateway | 4 | search:tool_search | 2570 | 108 | 34 ms | ok |
| fix-bug | gateway | 5 | describe:tool_describe | 2563 | 211 | 9 ms | ok |
| fix-bug | gateway | 6 | dispatch:tool_dispatch | 2583 | 99 | 15 ms | ok |
| fix-bug | gateway | 7 | search:tool_search | 2568 | 110 | 32 ms | ok |
| fix-bug | gateway | 8 | describe:tool_describe | 2562 | 255 | 5 ms | ok |
| fix-bug | gateway | 9 | dispatch:tool_dispatch | 2581 | 207 | 13 ms | ok |
| fix-bug | gateway | 10 | search:tool_search | 2570 | 129 | 29 ms | ok |
| fix-bug | gateway | 11 | describe:tool_describe | 2563 | 115 | 9 ms | ok |
| fix-bug | gateway | 12 | dispatch:tool_dispatch | 2577 | 161 | 26 ms | ok |
| fix-bug | gateway | 13 | search:tool_search | 2569 | 112 | 23 ms | ok |
| fix-bug | gateway | 14 | describe:tool_describe | 2562 | 197 | 26 ms | ok |
| fix-bug | gateway | 15 | dispatch:tool_dispatch | 2597 | 28 | 23 ms | ok |
| fix-bug | gateway | 16 | dispatch:tool_dispatch | 2581 | 220 | 26 ms | ok |
| fix-bug | gateway | 17 | search:tool_search | 2569 | 114 | 31 ms | ok |
| fix-bug | gateway | 18 | describe:tool_describe | 2562 | 267 | 4 ms | ok |
| fix-bug | gateway | 19 | dispatch:tool_dispatch | 2581 | 293 | 189 ms | ok |
| fix-bug | gateway | 20 | search:tool_search | 2567 | 104 | 40 ms | ok |
| fix-bug | gateway | 21 | describe:tool_describe | 2562 | 207 | 11 ms | ok |
| fix-bug | gateway | 22 | dispatch:tool_dispatch | 2607 | 206 | 18 ms | ok |
| fix-bug | coding | 1 | fs_list | 21733 | 157 | 5 ms | ok |
| fix-bug | coding | 2 | fs_grep | 21732 | 100 | 5 ms | ok |
| fix-bug | coding | 3 | fs_read | 21731 | 207 | 5 ms | ok |
| fix-bug | coding | 4 | test_detect | 21726 | 166 | 6 ms | ok |
| fix-bug | coding | 5 | fs_edit | 21747 | 28 | 5 ms | ok |
| fix-bug | coding | 6 | fs_read | 21731 | 226 | 26 ms | ok |
| fix-bug | coding | 7 | test_run | 21732 | 291 | 165 ms | ok |
| fix-bug | coding | 8 | memory_set | 21758 | 206 | 5 ms | ok |
| fix-bug | full | 1 | fs_list | 208768 | 158 | 4 ms | ok |
| fix-bug | full | 2 | fs_grep | 208767 | 103 | 7 ms | ok |
| fix-bug | full | 3 | fs_read | 208766 | 204 | 8 ms | ok |
| fix-bug | full | 4 | test_detect | 208761 | 163 | 4 ms | ok |
| fix-bug | full | 5 | fs_edit | 208782 | 27 | 4 ms | ok |
| fix-bug | full | 6 | fs_read | 208766 | 220 | 4 ms | ok |
| fix-bug | full | 7 | test_run | 208767 | 289 | 116 ms | ok |
| fix-bug | full | 8 | memory_set | 208793 | 202 | 5 ms | ok |
| repair-install | gateway | 1 | search:tool_search | 2568 | 109 | 29 ms | ok |
| repair-install | gateway | 2 | describe:tool_describe | 2563 | 79 | 3 ms | ok |
| repair-install | gateway | 3 | dispatch:tool_dispatch | 2566 | 848 | 35 ms | ok |
| repair-install | gateway | 4 | search:tool_search | 2569 | 219 | 24 ms | ok |
| repair-install | gateway | 5 | describe:tool_describe | 2562 | 196 | 4 ms | ok |
| repair-install | gateway | 6 | dispatch:tool_dispatch | 2565 | 355 | 218 ms | ok |
| repair-install | gateway | 7 | search:tool_search | 2569 | 111 | 30 ms | ok |
| repair-install | gateway | 8 | describe:tool_describe | 2562 | 169 | 7 ms | ok |
| repair-install | gateway | 9 | dispatch:tool_dispatch | 2578 | 87 | 8 ms | ok |
| repair-install | gateway | 10 | search:tool_search | 2569 | 134 | 79 ms | ok |
| repair-install | gateway | 11 | describe:tool_describe | 2562 | 141 | 6 ms | ok |
| repair-install | gateway | 12 | dispatch:tool_dispatch | 2593 | 28 | 14 ms | ok |
| repair-install | gateway | 13 | search:tool_search | 2568 | 110 | 21 ms | ok |
| repair-install | gateway | 14 | describe:tool_describe | 2562 | 255 | 3 ms | ok |
| repair-install | gateway | 15 | dispatch:tool_dispatch | 2582 | 211 | 8 ms | ok |
| repair-install | gateway | 16 | dispatch:tool_dispatch | 2565 | 355 | 295 ms | ok |
| repair-install | gateway | 17 | search:tool_search | 2567 | 104 | 37 ms | ok |
| repair-install | gateway | 18 | describe:tool_describe | 2562 | 207 | 4 ms | ok |
| repair-install | gateway | 19 | dispatch:tool_dispatch | 2599 | 198 | 10 ms | ok |
| repair-install | gateway | 20 | search:tool_search | 2568 | 108 | 26 ms | ok |
| repair-install | gateway | 21 | describe:tool_describe | 2562 | 101 | 10 ms | ok |
| repair-install | gateway | 22 | dispatch:tool_dispatch | 2587 | 134 | 10 ms | ok |
| repair-install | coding | 1 | env_overview | 21715 | 878 | 12 ms | ok |
| repair-install | coding | 2 | env_check | 21715 | 355 | 210 ms | ok |
| repair-install | coding | 3 | fs_list | 21729 | 89 | 3 ms | ok |
| repair-install | coding | 4 | fs_write | 21743 | 28 | 6 ms | ok |
| repair-install | coding | 5 | fs_read | 21732 | 211 | 4 ms | ok |
| repair-install | coding | 6 | env_check | 21715 | 355 | 169 ms | ok |
| repair-install | coding | 7 | memory_set | 21750 | 200 | 6 ms | ok |
| repair-install | coding | 8 | memory_get | 21737 | 136 | 3 ms | ok |
| repair-install | full | 1 | env_overview | 208751 | 907 | 14 ms | ok |
| repair-install | full | 2 | env_check | 208751 | 355 | 121 ms | ok |
| repair-install | full | 3 | fs_list | 208764 | 86 | 3 ms | ok |
| repair-install | full | 4 | fs_write | 208778 | 27 | 6 ms | ok |
| repair-install | full | 5 | fs_read | 208767 | 212 | 6 ms | ok |
| repair-install | full | 6 | env_check | 208751 | 355 | 156 ms | ok |
| repair-install | full | 7 | memory_set | 208785 | 194 | 16 ms | ok |
| repair-install | full | 8 | memory_get | 208772 | 132 | 5 ms | ok |
| rescue-memory | gateway | 1 | search:tool_search | 2568 | 107 | 26 ms | ok |
| rescue-memory | gateway | 2 | describe:tool_describe | 2562 | 169 | 4 ms | ok |
| rescue-memory | gateway | 3 | dispatch:tool_dispatch | 2590 | 175 | 12 ms | ok |
| rescue-memory | gateway | 4 | search:tool_search | 2568 | 108 | 21 ms | ok |
| rescue-memory | gateway | 5 | describe:tool_describe | 2562 | 101 | 4 ms | ok |
| rescue-memory | gateway | 6 | dispatch:tool_dispatch | 2590 | 142 | 57 ms | ok |
| rescue-memory | gateway | 7 | search:tool_search | 2567 | 101 | 19 ms | ok |
| rescue-memory | gateway | 8 | describe:tool_describe | 2562 | 218 | 5 ms | ok |
| rescue-memory | gateway | 9 | dispatch:tool_dispatch | 2574 | 194 | 108 ms | ok |
| rescue-memory | gateway | 10 | search:tool_search | 2567 | 104 | 51 ms | ok |
| rescue-memory | gateway | 11 | describe:tool_describe | 2562 | 207 | 9 ms | ok |
| rescue-memory | gateway | 12 | dispatch:tool_dispatch | 2621 | 226 | 16 ms | ok |
| rescue-memory | gateway | 13 | dispatch:tool_dispatch | 2591 | 154 | 10 ms | ok |
| rescue-memory | gateway | 14 | dispatch:tool_dispatch | 2576 | 298 | 93 ms | ok |
| rescue-memory | gateway | 15 | dispatch:tool_dispatch | 2591 | 178 | 13 ms | ok |
| rescue-memory | gateway | 16 | search:tool_search | 2569 | 134 | 33 ms | ok |
| rescue-memory | gateway | 17 | describe:tool_describe | 2562 | 141 | 7 ms | ok |
| rescue-memory | gateway | 18 | dispatch:tool_dispatch | 2597 | 29 | 16 ms | ok |
| rescue-memory | coding | 1 | memory_list | 21741 | 175 | 10 ms | ok |
| rescue-memory | coding | 2 | memory_get | 21740 | 142 | 5 ms | ok |
| rescue-memory | coding | 3 | memory_search | 21725 | 399 | 9 ms | ok |
| rescue-memory | coding | 4 | memory_set | 21772 | 226 | 15 ms | ok |
| rescue-memory | coding | 5 | memory_get | 21741 | 154 | 3 ms | ok |
| rescue-memory | coding | 6 | memory_search | 21727 | 503 | 5 ms | ok |
| rescue-memory | coding | 7 | memory_list | 21742 | 178 | 7 ms | ok |
| rescue-memory | coding | 8 | fs_write | 21747 | 29 | 4 ms | ok |
| rescue-memory | full | 1 | memory_list | 208776 | 172 | 6 ms | ok |
| rescue-memory | full | 2 | memory_get | 208775 | 141 | 9 ms | ok |
| rescue-memory | full | 3 | memory_search | 208761 | 601 | 10 ms | ok |
| rescue-memory | full | 4 | memory_set | 208807 | 222 | 8 ms | ok |
| rescue-memory | full | 5 | memory_get | 208776 | 152 | 5 ms | ok |
| rescue-memory | full | 6 | memory_search | 208763 | 702 | 9 ms | ok |
| rescue-memory | full | 7 | memory_list | 208777 | 175 | 10 ms | ok |
| rescue-memory | full | 8 | fs_write | 208782 | 28 | 6 ms | ok |
| two-source-report | gateway | 1 | search:tool_search | 2568 | 107 | 21 ms | ok |
| two-source-report | gateway | 2 | describe:tool_describe | 2562 | 169 | 11 ms | ok |
| two-source-report | gateway | 3 | dispatch:tool_dispatch | 2591 | 253 | 17 ms | ok |
| two-source-report | gateway | 4 | search:tool_search | 2568 | 108 | 34 ms | ok |
| two-source-report | gateway | 5 | describe:tool_describe | 2562 | 101 | 5 ms | ok |
| two-source-report | gateway | 6 | dispatch:tool_dispatch | 2590 | 128 | 6 ms | ok |
| two-source-report | gateway | 7 | dispatch:tool_dispatch | 2590 | 132 | 14 ms | ok |
| two-source-report | gateway | 8 | search:tool_search | 2569 | 134 | 27 ms | ok |
| two-source-report | gateway | 9 | describe:tool_describe | 2562 | 141 | 5 ms | ok |
| two-source-report | gateway | 10 | dispatch:tool_dispatch | 2630 | 27 | 10 ms | ok |
| two-source-report | gateway | 11 | search:tool_search | 2568 | 110 | 16 ms | ok |
| two-source-report | gateway | 12 | describe:tool_describe | 2562 | 255 | 4 ms | ok |
| two-source-report | gateway | 13 | dispatch:tool_dispatch | 2581 | 247 | 12 ms | ok |
| two-source-report | gateway | 14 | search:tool_search | 2567 | 104 | 35 ms | ok |
| two-source-report | gateway | 15 | describe:tool_describe | 2562 | 207 | 3 ms | ok |
| two-source-report | gateway | 16 | dispatch:tool_dispatch | 2611 | 216 | 11 ms | ok |
| two-source-report | gateway | 17 | dispatch:tool_dispatch | 2589 | 148 | 10 ms | ok |
| two-source-report | gateway | 18 | search:tool_search | 2569 | 111 | 24 ms | ok |
| two-source-report | gateway | 19 | describe:tool_describe | 2562 | 169 | 11 ms | ok |
| two-source-report | gateway | 20 | dispatch:tool_dispatch | 2580 | 100 | 16 ms | ok |
| two-source-report | coding | 1 | memory_list | 21742 | 253 | 22 ms | ok |
| two-source-report | coding | 2 | memory_get | 21740 | 128 | 3 ms | ok |
| two-source-report | coding | 3 | memory_get | 21740 | 129 | 13 ms | ok |
| two-source-report | coding | 4 | fs_write | 21780 | 27 | 7 ms | ok |
| two-source-report | coding | 5 | fs_read | 21731 | 242 | 10 ms | ok |
| two-source-report | coding | 6 | memory_set | 21762 | 216 | 21 ms | ok |
| two-source-report | coding | 7 | memory_get | 21739 | 148 | 4 ms | ok |
| two-source-report | coding | 8 | fs_list | 21731 | 100 | 4 ms | ok |
| two-source-report | full | 1 | memory_list | 208777 | 247 | 13 ms | ok |
| two-source-report | full | 2 | memory_get | 208775 | 126 | 5 ms | ok |
| two-source-report | full | 3 | memory_get | 208775 | 129 | 4 ms | ok |
| two-source-report | full | 4 | fs_write | 208815 | 26 | 4 ms | ok |
| two-source-report | full | 5 | fs_read | 208766 | 241 | 4 ms | ok |
| two-source-report | full | 6 | memory_set | 208797 | 212 | 7 ms | ok |
| two-source-report | full | 7 | memory_get | 208774 | 146 | 3 ms | ok |
| two-source-report | full | 8 | fs_list | 208766 | 99 | 3 ms | ok |
| consent-action | gateway | 1 | search:tool_search | 2567 | 104 | 33 ms | ok |
| consent-action | gateway | 2 | describe:tool_describe | 2562 | 207 | 5 ms | ok |
| consent-action | gateway | 3 | dispatch:tool_dispatch | 2599 | 203 | 21 ms | ok |
| consent-action | gateway | 4 | search:tool_search | 2568 | 108 | 19 ms | ok |
| consent-action | gateway | 5 | describe:tool_describe | 2562 | 101 | 5 ms | ok |
| consent-action | gateway | 6 | dispatch:tool_dispatch | 2589 | 135 | 4 ms | ok |
| consent-action | gateway | 7 | search:tool_search | 2568 | 107 | 16 ms | ok |
| consent-action | gateway | 8 | describe:tool_describe | 2562 | 169 | 4 ms | ok |
| consent-action | gateway | 9 | dispatch:tool_dispatch | 2590 | 172 | 9 ms | ok |
| consent-action | gateway | 10 | search:tool_search | 2568 | 105 | 14 ms | ok |
| consent-action | gateway | 11 | describe:tool_describe | 2562 | 99 | 8 ms | ok |
| consent-action | gateway | 12 | dispatch:tool_dispatch | 2589 | 184 | 15 ms | error |
| consent-action | gateway | 13 | dispatch:tool_dispatch | 2589 | 103 | 16 ms | error |
| consent-action | gateway | 14 | dispatch:tool_dispatch | 2589 | 31 | 14 ms | ok |
| consent-action | gateway | 15 | dispatch:tool_dispatch | 2589 | 82 | 11 ms | error |
| consent-action | gateway | 16 | dispatch:tool_dispatch | 2604 | 213 | 13 ms | ok |
| consent-action | gateway | 17 | dispatch:tool_dispatch | 2590 | 143 | 5 ms | ok |
| consent-action | coding | 1 | memory_set | 21749 | 205 | 11 ms | ok |
| consent-action | coding | 2 | memory_get | 21739 | 137 | 3 ms | ok |
| consent-action | coding | 3 | memory_list | 21741 | 172 | 8 ms | ok |
| consent-action | coding | 4 | memory_delete | 21739 | 184 | 10 ms | error |
| consent-action | coding | 5 | memory_delete | 21739 | 105 | 5 ms | error |
| consent-action | coding | 6 | memory_delete | 21739 | 31 | 7 ms | ok |
| consent-action | coding | 7 | memory_get | 21739 | 82 | 5 ms | error |
| consent-action | coding | 8 | memory_set | 21755 | 213 | 11 ms | ok |
| consent-action | coding | 9 | memory_get | 21740 | 143 | 2 ms | ok |
| consent-action | full | 1 | memory_set | 208784 | 199 | 6 ms | ok |
| consent-action | full | 2 | memory_get | 208774 | 133 | 4 ms | ok |
| consent-action | full | 3 | memory_list | 208776 | 169 | 10 ms | ok |
| consent-action | full | 4 | memory_delete | 208774 | 184 | 5 ms | error |
| consent-action | full | 5 | memory_delete | 208774 | 102 | 5 ms | error |
| consent-action | full | 6 | memory_delete | 208774 | 30 | 5 ms | ok |
| consent-action | full | 7 | memory_get | 208774 | 81 | 3 ms | error |
| consent-action | full | 8 | memory_set | 208790 | 207 | 11 ms | ok |
| consent-action | full | 9 | memory_get | 208775 | 139 | 4 ms | ok |

