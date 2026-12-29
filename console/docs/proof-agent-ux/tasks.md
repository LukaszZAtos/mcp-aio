# Task cost evaluation (R15)

Five realistic tasks, 6-12 steps each, run against the real server in three profiles. Every token number comes from the server trace: `tools/list` results are measured into custom trace events, and `tools/call` events measure arguments and response content with `tokensMeasured: true`. The tokenizer is `gpt-tokenizer` r50k_base (lazy-loaded lighter BPE route; version in `tasks.json`).

Compared with R14: R14 counted `o200k_base` in this script on raw JSON-RPC/HTTP bodies. R15 uses the lighter `r50k_base` in the server, takes the schema from the server `tools/list` trace, input from measured arguments (without the JSON-RPC envelope), and output from measured response content (without the HTTP/JSON-RPC envelope). Those three differences explain the change in every row.

R15 vs R14 average total tokens per task: gateway 58,355 → 54,156 (-7.2%); coding 159,118 → 179,850 (+13.0%); full 1,353,728 → 1,697,901 (+25.4%).

| Task | Profile | Input tokens | Output tokens | Total tokens | Calls | Redundant | Time | Result |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | --- |
| Znajdź plik i popraw błąd | gateway | 56607 | 3581 | 60188 | 22 | 0 | 839 ms | ok |
| Znajdź plik i popraw błąd | coding | 173890 | 1379 | 175269 | 8 | 0 | 350 ms | ok |
| Znajdź plik i popraw błąd | full | 1654842 | 1370 | 1656212 | 8 | 0 | 179 ms | ok |
| Sprawdź stan instalacji i napraw | gateway | 56548 | 4259 | 60807 | 22 | 0 | 569 ms | ok |
| Sprawdź stan instalacji i napraw | coding | 173836 | 2248 | 176084 | 8 | 0 | 559 ms | ok |
| Sprawdź stan instalacji i napraw | full | 1654791 | 2268 | 1657059 | 8 | 0 | 746 ms | ok |
| Uratuj pamięć i sprawdź jakość | gateway | 46379 | 2786 | 49165 | 18 | 0 | 567 ms | ok |
| Uratuj pamięć i sprawdź jakość | coding | 173935 | 1808 | 175743 | 8 | 0 | 113 ms | ok |
| Uratuj pamięć i sprawdź jakość | full | 1654889 | 2194 | 1657083 | 8 | 0 | 48 ms | ok |
| Przygotuj raport z dwóch źródeł | gateway | 51543 | 2966 | 54509 | 20 | 0 | 485 ms | ok |
| Przygotuj raport z dwóch źródeł | coding | 173965 | 1245 | 175210 | 8 | 0 | 53 ms | ok |
| Przygotuj raport z dwóch źródeł | full | 1654917 | 1227 | 1656144 | 8 | 0 | 45 ms | ok |
| Przejdź przez zgodę na akcję nieodwracalną | gateway | 43847 | 2263 | 46110 | 17 | 0 | 313 ms | ok |
| Przejdź przez zgodę na akcję nieodwracalną | coding | 195680 | 1265 | 196945 | 9 | 0 | 73 ms | ok |
| Przejdź przez zgodę na akcję nieodwracalną | full | 1861751 | 1257 | 1863008 | 9 | 0 | 117 ms | ok |

## Per-step measured tokens

| Task | Profile | Step | Tool | Input | Output | Time | OK |
| --- | --- | ---: | --- | ---: | ---: | ---: | --- |
| fix-bug | gateway | 1 | search:tool_search | 2569 | 111 | 124 ms | ok |
| fix-bug | gateway | 2 | describe:tool_describe | 2562 | 169 | 9 ms | ok |
| fix-bug | gateway | 3 | dispatch:tool_dispatch | 2582 | 153 | 51 ms | ok |
| fix-bug | gateway | 4 | search:tool_search | 2570 | 108 | 54 ms | ok |
| fix-bug | gateway | 5 | describe:tool_describe | 2563 | 211 | 13 ms | ok |
| fix-bug | gateway | 6 | dispatch:tool_dispatch | 2583 | 99 | 12 ms | ok |
| fix-bug | gateway | 7 | search:tool_search | 2568 | 110 | 34 ms | ok |
| fix-bug | gateway | 8 | describe:tool_describe | 2562 | 255 | 3 ms | ok |
| fix-bug | gateway | 9 | dispatch:tool_dispatch | 2581 | 207 | 8 ms | ok |
| fix-bug | gateway | 10 | search:tool_search | 2570 | 129 | 34 ms | ok |
| fix-bug | gateway | 11 | describe:tool_describe | 2563 | 115 | 3 ms | ok |
| fix-bug | gateway | 12 | dispatch:tool_dispatch | 2577 | 163 | 9 ms | ok |
| fix-bug | gateway | 13 | search:tool_search | 2569 | 112 | 38 ms | ok |
| fix-bug | gateway | 14 | describe:tool_describe | 2562 | 197 | 11 ms | ok |
| fix-bug | gateway | 15 | dispatch:tool_dispatch | 2597 | 28 | 22 ms | ok |
| fix-bug | gateway | 16 | dispatch:tool_dispatch | 2581 | 220 | 20 ms | ok |
| fix-bug | gateway | 17 | search:tool_search | 2569 | 114 | 61 ms | ok |
| fix-bug | gateway | 18 | describe:tool_describe | 2562 | 267 | 4 ms | ok |
| fix-bug | gateway | 19 | dispatch:tool_dispatch | 2581 | 296 | 210 ms | ok |
| fix-bug | gateway | 20 | search:tool_search | 2567 | 104 | 76 ms | ok |
| fix-bug | gateway | 21 | describe:tool_describe | 2562 | 207 | 10 ms | ok |
| fix-bug | gateway | 22 | dispatch:tool_dispatch | 2607 | 206 | 33 ms | ok |
| fix-bug | coding | 1 | fs_list | 21733 | 157 | 5 ms | ok |
| fix-bug | coding | 2 | fs_grep | 21732 | 100 | 32 ms | ok |
| fix-bug | coding | 3 | fs_read | 21731 | 207 | 7 ms | ok |
| fix-bug | coding | 4 | test_detect | 21726 | 162 | 6 ms | ok |
| fix-bug | coding | 5 | fs_edit | 21747 | 28 | 6 ms | ok |
| fix-bug | coding | 6 | fs_read | 21731 | 226 | 29 ms | ok |
| fix-bug | coding | 7 | test_run | 21732 | 291 | 244 ms | ok |
| fix-bug | coding | 8 | memory_set | 21758 | 208 | 21 ms | ok |
| fix-bug | full | 1 | fs_list | 206852 | 158 | 6 ms | ok |
| fix-bug | full | 2 | fs_grep | 206851 | 103 | 5 ms | ok |
| fix-bug | full | 3 | fs_read | 206850 | 204 | 4 ms | ok |
| fix-bug | full | 4 | test_detect | 206845 | 168 | 4 ms | ok |
| fix-bug | full | 5 | fs_edit | 206866 | 27 | 5 ms | ok |
| fix-bug | full | 6 | fs_read | 206850 | 220 | 4 ms | ok |
| fix-bug | full | 7 | test_run | 206851 | 286 | 147 ms | ok |
| fix-bug | full | 8 | memory_set | 206877 | 204 | 4 ms | ok |
| repair-install | gateway | 1 | search:tool_search | 2568 | 109 | 36 ms | ok |
| repair-install | gateway | 2 | describe:tool_describe | 2563 | 79 | 14 ms | ok |
| repair-install | gateway | 3 | dispatch:tool_dispatch | 2566 | 848 | 16 ms | ok |
| repair-install | gateway | 4 | search:tool_search | 2569 | 219 | 18 ms | ok |
| repair-install | gateway | 5 | describe:tool_describe | 2562 | 196 | 2 ms | ok |
| repair-install | gateway | 6 | dispatch:tool_dispatch | 2565 | 355 | 153 ms | ok |
| repair-install | gateway | 7 | search:tool_search | 2569 | 111 | 39 ms | ok |
| repair-install | gateway | 8 | describe:tool_describe | 2562 | 169 | 4 ms | ok |
| repair-install | gateway | 9 | dispatch:tool_dispatch | 2578 | 87 | 9 ms | ok |
| repair-install | gateway | 10 | search:tool_search | 2569 | 134 | 32 ms | ok |
| repair-install | gateway | 11 | describe:tool_describe | 2562 | 141 | 3 ms | ok |
| repair-install | gateway | 12 | dispatch:tool_dispatch | 2593 | 28 | 8 ms | ok |
| repair-install | gateway | 13 | search:tool_search | 2568 | 110 | 16 ms | ok |
| repair-install | gateway | 14 | describe:tool_describe | 2562 | 255 | 3 ms | ok |
| repair-install | gateway | 15 | dispatch:tool_dispatch | 2582 | 211 | 8 ms | ok |
| repair-install | gateway | 16 | dispatch:tool_dispatch | 2565 | 355 | 121 ms | ok |
| repair-install | gateway | 17 | search:tool_search | 2567 | 104 | 25 ms | ok |
| repair-install | gateway | 18 | describe:tool_describe | 2562 | 207 | 3 ms | ok |
| repair-install | gateway | 19 | dispatch:tool_dispatch | 2599 | 198 | 15 ms | ok |
| repair-install | gateway | 20 | search:tool_search | 2568 | 108 | 29 ms | ok |
| repair-install | gateway | 21 | describe:tool_describe | 2562 | 101 | 5 ms | ok |
| repair-install | gateway | 22 | dispatch:tool_dispatch | 2587 | 134 | 10 ms | ok |
| repair-install | coding | 1 | env_overview | 21715 | 878 | 22 ms | ok |
| repair-install | coding | 2 | env_check | 21715 | 355 | 307 ms | ok |
| repair-install | coding | 3 | fs_list | 21729 | 89 | 11 ms | ok |
| repair-install | coding | 4 | fs_write | 21743 | 28 | 5 ms | ok |
| repair-install | coding | 5 | fs_read | 21732 | 211 | 3 ms | ok |
| repair-install | coding | 6 | env_check | 21715 | 355 | 197 ms | ok |
| repair-install | coding | 7 | memory_set | 21750 | 198 | 7 ms | ok |
| repair-install | coding | 8 | memory_get | 21737 | 134 | 7 ms | ok |
| repair-install | full | 1 | env_overview | 206835 | 907 | 16 ms | ok |
| repair-install | full | 2 | env_check | 206835 | 355 | 229 ms | ok |
| repair-install | full | 3 | fs_list | 206848 | 86 | 6 ms | ok |
| repair-install | full | 4 | fs_write | 206862 | 27 | 5 ms | ok |
| repair-install | full | 5 | fs_read | 206851 | 212 | 7 ms | ok |
| repair-install | full | 6 | env_check | 206835 | 355 | 438 ms | ok |
| repair-install | full | 7 | memory_set | 206869 | 194 | 28 ms | ok |
| repair-install | full | 8 | memory_get | 206856 | 132 | 17 ms | ok |
| rescue-memory | gateway | 1 | search:tool_search | 2568 | 107 | 28 ms | ok |
| rescue-memory | gateway | 2 | describe:tool_describe | 2562 | 169 | 4 ms | ok |
| rescue-memory | gateway | 3 | dispatch:tool_dispatch | 2590 | 175 | 10 ms | ok |
| rescue-memory | gateway | 4 | search:tool_search | 2568 | 108 | 15 ms | ok |
| rescue-memory | gateway | 5 | describe:tool_describe | 2562 | 101 | 3 ms | ok |
| rescue-memory | gateway | 6 | dispatch:tool_dispatch | 2590 | 142 | 7 ms | ok |
| rescue-memory | gateway | 7 | search:tool_search | 2567 | 101 | 60 ms | ok |
| rescue-memory | gateway | 8 | describe:tool_describe | 2562 | 218 | 4 ms | ok |
| rescue-memory | gateway | 9 | dispatch:tool_dispatch | 2574 | 194 | 95 ms | ok |
| rescue-memory | gateway | 10 | search:tool_search | 2567 | 104 | 74 ms | ok |
| rescue-memory | gateway | 11 | describe:tool_describe | 2562 | 207 | 16 ms | ok |
| rescue-memory | gateway | 12 | dispatch:tool_dispatch | 2621 | 226 | 33 ms | ok |
| rescue-memory | gateway | 13 | dispatch:tool_dispatch | 2591 | 154 | 10 ms | ok |
| rescue-memory | gateway | 14 | dispatch:tool_dispatch | 2576 | 298 | 143 ms | ok |
| rescue-memory | gateway | 15 | dispatch:tool_dispatch | 2591 | 178 | 18 ms | ok |
| rescue-memory | gateway | 16 | search:tool_search | 2569 | 134 | 26 ms | ok |
| rescue-memory | gateway | 17 | describe:tool_describe | 2562 | 141 | 9 ms | ok |
| rescue-memory | gateway | 18 | dispatch:tool_dispatch | 2597 | 29 | 12 ms | ok |
| rescue-memory | coding | 1 | memory_list | 21741 | 175 | 8 ms | ok |
| rescue-memory | coding | 2 | memory_get | 21740 | 144 | 3 ms | ok |
| rescue-memory | coding | 3 | memory_search | 21725 | 399 | 6 ms | ok |
| rescue-memory | coding | 4 | memory_set | 21772 | 226 | 8 ms | ok |
| rescue-memory | coding | 5 | memory_get | 21741 | 154 | 21 ms | ok |
| rescue-memory | coding | 6 | memory_search | 21727 | 503 | 8 ms | ok |
| rescue-memory | coding | 7 | memory_list | 21742 | 178 | 35 ms | ok |
| rescue-memory | coding | 8 | fs_write | 21747 | 29 | 24 ms | ok |
| rescue-memory | full | 1 | memory_list | 206860 | 172 | 5 ms | ok |
| rescue-memory | full | 2 | memory_get | 206859 | 142 | 2 ms | ok |
| rescue-memory | full | 3 | memory_search | 206845 | 601 | 7 ms | ok |
| rescue-memory | full | 4 | memory_set | 206891 | 222 | 9 ms | ok |
| rescue-memory | full | 5 | memory_get | 206860 | 152 | 4 ms | ok |
| rescue-memory | full | 6 | memory_search | 206847 | 702 | 10 ms | ok |
| rescue-memory | full | 7 | memory_list | 206861 | 175 | 7 ms | ok |
| rescue-memory | full | 8 | fs_write | 206866 | 28 | 4 ms | ok |
| two-source-report | gateway | 1 | search:tool_search | 2568 | 107 | 58 ms | ok |
| two-source-report | gateway | 2 | describe:tool_describe | 2562 | 169 | 21 ms | ok |
| two-source-report | gateway | 3 | dispatch:tool_dispatch | 2591 | 253 | 37 ms | ok |
| two-source-report | gateway | 4 | search:tool_search | 2568 | 108 | 15 ms | ok |
| two-source-report | gateway | 5 | describe:tool_describe | 2562 | 101 | 2 ms | ok |
| two-source-report | gateway | 6 | dispatch:tool_dispatch | 2590 | 129 | 6 ms | ok |
| two-source-report | gateway | 7 | dispatch:tool_dispatch | 2590 | 130 | 6 ms | ok |
| two-source-report | gateway | 8 | search:tool_search | 2569 | 134 | 37 ms | ok |
| two-source-report | gateway | 9 | describe:tool_describe | 2562 | 141 | 9 ms | ok |
| two-source-report | gateway | 10 | dispatch:tool_dispatch | 2630 | 27 | 74 ms | ok |
| two-source-report | gateway | 11 | search:tool_search | 2568 | 110 | 17 ms | ok |
| two-source-report | gateway | 12 | describe:tool_describe | 2562 | 255 | 9 ms | ok |
| two-source-report | gateway | 13 | dispatch:tool_dispatch | 2581 | 247 | 21 ms | ok |
| two-source-report | gateway | 14 | search:tool_search | 2567 | 104 | 37 ms | ok |
| two-source-report | gateway | 15 | describe:tool_describe | 2562 | 207 | 7 ms | ok |
| two-source-report | gateway | 16 | dispatch:tool_dispatch | 2611 | 216 | 69 ms | ok |
| two-source-report | gateway | 17 | dispatch:tool_dispatch | 2589 | 148 | 16 ms | ok |
| two-source-report | gateway | 18 | search:tool_search | 2569 | 111 | 35 ms | ok |
| two-source-report | gateway | 19 | describe:tool_describe | 2562 | 169 | 2 ms | ok |
| two-source-report | gateway | 20 | dispatch:tool_dispatch | 2580 | 100 | 7 ms | ok |
| two-source-report | coding | 1 | memory_list | 21742 | 253 | 7 ms | ok |
| two-source-report | coding | 2 | memory_get | 21740 | 128 | 4 ms | ok |
| two-source-report | coding | 3 | memory_get | 21740 | 131 | 14 ms | ok |
| two-source-report | coding | 4 | fs_write | 21780 | 27 | 6 ms | ok |
| two-source-report | coding | 5 | fs_read | 21731 | 242 | 6 ms | ok |
| two-source-report | coding | 6 | memory_set | 21762 | 216 | 8 ms | ok |
| two-source-report | coding | 7 | memory_get | 21739 | 148 | 4 ms | ok |
| two-source-report | coding | 8 | fs_list | 21731 | 100 | 4 ms | ok |
| two-source-report | full | 1 | memory_list | 206861 | 247 | 11 ms | ok |
| two-source-report | full | 2 | memory_get | 206859 | 127 | 3 ms | ok |
| two-source-report | full | 3 | memory_get | 206859 | 129 | 11 ms | ok |
| two-source-report | full | 4 | fs_write | 206899 | 26 | 3 ms | ok |
| two-source-report | full | 5 | fs_read | 206850 | 241 | 4 ms | ok |
| two-source-report | full | 6 | memory_set | 206881 | 212 | 8 ms | ok |
| two-source-report | full | 7 | memory_get | 206858 | 146 | 2 ms | ok |
| two-source-report | full | 8 | fs_list | 206850 | 99 | 3 ms | ok |
| consent-action | gateway | 1 | search:tool_search | 2567 | 104 | 50 ms | ok |
| consent-action | gateway | 2 | describe:tool_describe | 2562 | 207 | 26 ms | ok |
| consent-action | gateway | 3 | dispatch:tool_dispatch | 2599 | 203 | 21 ms | ok |
| consent-action | gateway | 4 | search:tool_search | 2568 | 108 | 36 ms | ok |
| consent-action | gateway | 5 | describe:tool_describe | 2562 | 101 | 8 ms | ok |
| consent-action | gateway | 6 | dispatch:tool_dispatch | 2589 | 135 | 12 ms | ok |
| consent-action | gateway | 7 | search:tool_search | 2568 | 107 | 32 ms | ok |
| consent-action | gateway | 8 | describe:tool_describe | 2562 | 169 | 5 ms | ok |
| consent-action | gateway | 9 | dispatch:tool_dispatch | 2590 | 172 | 12 ms | ok |
| consent-action | gateway | 10 | search:tool_search | 2568 | 105 | 30 ms | ok |
| consent-action | gateway | 11 | describe:tool_describe | 2562 | 99 | 8 ms | ok |
| consent-action | gateway | 12 | dispatch:tool_dispatch | 2589 | 184 | 13 ms | error |
| consent-action | gateway | 13 | dispatch:tool_dispatch | 2589 | 104 | 13 ms | error |
| consent-action | gateway | 14 | dispatch:tool_dispatch | 2589 | 31 | 11 ms | ok |
| consent-action | gateway | 15 | dispatch:tool_dispatch | 2589 | 82 | 10 ms | error |
| consent-action | gateway | 16 | dispatch:tool_dispatch | 2604 | 211 | 19 ms | ok |
| consent-action | gateway | 17 | dispatch:tool_dispatch | 2590 | 141 | 7 ms | ok |
| consent-action | coding | 1 | memory_set | 21749 | 203 | 12 ms | ok |
| consent-action | coding | 2 | memory_get | 21739 | 135 | 16 ms | ok |
| consent-action | coding | 3 | memory_list | 21741 | 172 | 9 ms | ok |
| consent-action | coding | 4 | memory_delete | 21739 | 184 | 6 ms | error |
| consent-action | coding | 5 | memory_delete | 21739 | 106 | 7 ms | error |
| consent-action | coding | 6 | memory_delete | 21739 | 31 | 7 ms | ok |
| consent-action | coding | 7 | memory_get | 21739 | 82 | 3 ms | error |
| consent-action | coding | 8 | memory_set | 21755 | 211 | 9 ms | ok |
| consent-action | coding | 9 | memory_get | 21740 | 141 | 4 ms | ok |
| consent-action | full | 1 | memory_set | 206868 | 201 | 12 ms | ok |
| consent-action | full | 2 | memory_get | 206858 | 135 | 3 ms | ok |
| consent-action | full | 3 | memory_list | 206860 | 169 | 6 ms | ok |
| consent-action | full | 4 | memory_delete | 206858 | 184 | 14 ms | error |
| consent-action | full | 5 | memory_delete | 206858 | 107 | 29 ms | error |
| consent-action | full | 6 | memory_delete | 206858 | 30 | 5 ms | ok |
| consent-action | full | 7 | memory_get | 206858 | 81 | 5 ms | error |
| consent-action | full | 8 | memory_set | 206874 | 209 | 39 ms | ok |
| consent-action | full | 9 | memory_get | 206859 | 141 | 4 ms | ok |

