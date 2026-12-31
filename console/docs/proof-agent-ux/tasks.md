# Task cost evaluation (R15)

Five realistic tasks, 6-12 steps each, run against the real server in three profiles. Every token number comes from the server trace: `tools/list` results are measured into custom trace events, and `tools/call` events measure arguments and response content with `tokensMeasured: true`. The tokenizer is `gpt-tokenizer` r50k_base (lazy-loaded lighter BPE route; version in `tasks.json`).

Compared with R14: R14 counted `o200k_base` in this script on raw JSON-RPC/HTTP bodies. R15 uses the lighter `r50k_base` in the server, takes the schema from the server `tools/list` trace, input from measured arguments (without the JSON-RPC envelope), and output from measured response content (without the HTTP/JSON-RPC envelope). Those three differences explain the change in every row.

R15 vs R14 average total tokens per task: gateway 58,355 → 54,474 (-6.7%); coding 159,118 → 180,857 (+13.7%); full 1,353,728 → 1,715,097 (+26.7%).

| Task | Profile | Input tokens | Output tokens | Total tokens | Calls | Redundant | Time | Result |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | --- |
| Znajdź plik i popraw błąd | gateway | 56959 | 3584 | 60543 | 22 | 0 | 588 ms | ok |
| Znajdź plik i popraw błąd | coding | 174874 | 1376 | 176250 | 8 | 0 | 239 ms | ok |
| Znajdź plik i popraw błąd | full | 1671618 | 1369 | 1672987 | 8 | 0 | 172 ms | ok |
| Sprawdź stan instalacji i napraw | gateway | 56900 | 4259 | 61159 | 22 | 0 | 548 ms | ok |
| Sprawdź stan instalacji i napraw | coding | 174820 | 2248 | 177068 | 8 | 0 | 333 ms | ok |
| Sprawdź stan instalacji i napraw | full | 1671567 | 2268 | 1673835 | 8 | 0 | 335 ms | ok |
| Uratuj pamięć i sprawdź jakość | gateway | 46667 | 2790 | 49457 | 18 | 0 | 258 ms | ok |
| Uratuj pamięć i sprawdź jakość | coding | 174919 | 1806 | 176725 | 8 | 0 | 31 ms | ok |
| Uratuj pamięć i sprawdź jakość | full | 1671665 | 2192 | 1673857 | 8 | 0 | 28 ms | ok |
| Przygotuj raport z dwóch źródeł | gateway | 51863 | 2965 | 54828 | 20 | 0 | 322 ms | ok |
| Przygotuj raport z dwóch źródeł | coding | 174949 | 1244 | 176193 | 8 | 0 | 42 ms | ok |
| Przygotuj raport z dwóch źródeł | full | 1671693 | 1233 | 1672926 | 8 | 0 | 42 ms | ok |
| Przejdź przez zgodę na akcję nieodwracalną | gateway | 44119 | 2264 | 46383 | 17 | 0 | 195 ms | ok |
| Przejdź przez zgodę na akcję nieodwracalną | coding | 196787 | 1262 | 198049 | 9 | 0 | 64 ms | ok |
| Przejdź przez zgodę na akcję nieodwracalną | full | 1880624 | 1254 | 1881878 | 9 | 0 | 57 ms | ok |

## Per-step measured tokens

| Task | Profile | Step | Tool | Input | Output | Time | OK |
| --- | --- | ---: | --- | ---: | ---: | ---: | --- |
| fix-bug | gateway | 1 | search:tool_search | 2585 | 111 | 89 ms | ok |
| fix-bug | gateway | 2 | describe:tool_describe | 2578 | 169 | 6 ms | ok |
| fix-bug | gateway | 3 | dispatch:tool_dispatch | 2598 | 153 | 9 ms | ok |
| fix-bug | gateway | 4 | search:tool_search | 2586 | 108 | 67 ms | ok |
| fix-bug | gateway | 5 | describe:tool_describe | 2579 | 211 | 3 ms | ok |
| fix-bug | gateway | 6 | dispatch:tool_dispatch | 2599 | 99 | 9 ms | ok |
| fix-bug | gateway | 7 | search:tool_search | 2584 | 110 | 19 ms | ok |
| fix-bug | gateway | 8 | describe:tool_describe | 2578 | 255 | 3 ms | ok |
| fix-bug | gateway | 9 | dispatch:tool_dispatch | 2597 | 207 | 7 ms | ok |
| fix-bug | gateway | 10 | search:tool_search | 2586 | 129 | 36 ms | ok |
| fix-bug | gateway | 11 | describe:tool_describe | 2579 | 115 | 4 ms | ok |
| fix-bug | gateway | 12 | dispatch:tool_dispatch | 2593 | 167 | 13 ms | ok |
| fix-bug | gateway | 13 | search:tool_search | 2585 | 112 | 27 ms | ok |
| fix-bug | gateway | 14 | describe:tool_describe | 2578 | 197 | 4 ms | ok |
| fix-bug | gateway | 15 | dispatch:tool_dispatch | 2613 | 28 | 16 ms | ok |
| fix-bug | gateway | 16 | dispatch:tool_dispatch | 2597 | 220 | 12 ms | ok |
| fix-bug | gateway | 17 | search:tool_search | 2585 | 114 | 31 ms | ok |
| fix-bug | gateway | 18 | describe:tool_describe | 2578 | 267 | 5 ms | ok |
| fix-bug | gateway | 19 | dispatch:tool_dispatch | 2597 | 295 | 168 ms | ok |
| fix-bug | gateway | 20 | search:tool_search | 2583 | 104 | 39 ms | ok |
| fix-bug | gateway | 21 | describe:tool_describe | 2578 | 207 | 5 ms | ok |
| fix-bug | gateway | 22 | dispatch:tool_dispatch | 2623 | 206 | 16 ms | ok |
| fix-bug | coding | 1 | fs_list | 21856 | 157 | 6 ms | ok |
| fix-bug | coding | 2 | fs_grep | 21855 | 100 | 7 ms | ok |
| fix-bug | coding | 3 | fs_read | 21854 | 207 | 7 ms | ok |
| fix-bug | coding | 4 | test_detect | 21849 | 163 | 7 ms | ok |
| fix-bug | coding | 5 | fs_edit | 21870 | 28 | 6 ms | ok |
| fix-bug | coding | 6 | fs_read | 21854 | 226 | 6 ms | ok |
| fix-bug | coding | 7 | test_run | 21855 | 289 | 194 ms | ok |
| fix-bug | coding | 8 | memory_set | 21881 | 206 | 6 ms | ok |
| fix-bug | full | 1 | fs_list | 208949 | 158 | 5 ms | ok |
| fix-bug | full | 2 | fs_grep | 208948 | 103 | 4 ms | ok |
| fix-bug | full | 3 | fs_read | 208947 | 204 | 3 ms | ok |
| fix-bug | full | 4 | test_detect | 208942 | 164 | 19 ms | ok |
| fix-bug | full | 5 | fs_edit | 208963 | 27 | 5 ms | ok |
| fix-bug | full | 6 | fs_read | 208947 | 220 | 5 ms | ok |
| fix-bug | full | 7 | test_run | 208948 | 289 | 127 ms | ok |
| fix-bug | full | 8 | memory_set | 208974 | 204 | 4 ms | ok |
| repair-install | gateway | 1 | search:tool_search | 2584 | 109 | 18 ms | ok |
| repair-install | gateway | 2 | describe:tool_describe | 2579 | 79 | 2 ms | ok |
| repair-install | gateway | 3 | dispatch:tool_dispatch | 2582 | 848 | 26 ms | ok |
| repair-install | gateway | 4 | search:tool_search | 2585 | 219 | 18 ms | ok |
| repair-install | gateway | 5 | describe:tool_describe | 2578 | 196 | 4 ms | ok |
| repair-install | gateway | 6 | dispatch:tool_dispatch | 2581 | 355 | 120 ms | ok |
| repair-install | gateway | 7 | search:tool_search | 2585 | 111 | 29 ms | ok |
| repair-install | gateway | 8 | describe:tool_describe | 2578 | 169 | 4 ms | ok |
| repair-install | gateway | 9 | dispatch:tool_dispatch | 2594 | 87 | 9 ms | ok |
| repair-install | gateway | 10 | search:tool_search | 2585 | 134 | 35 ms | ok |
| repair-install | gateway | 11 | describe:tool_describe | 2578 | 141 | 4 ms | ok |
| repair-install | gateway | 12 | dispatch:tool_dispatch | 2609 | 28 | 10 ms | ok |
| repair-install | gateway | 13 | search:tool_search | 2584 | 110 | 14 ms | ok |
| repair-install | gateway | 14 | describe:tool_describe | 2578 | 255 | 2 ms | ok |
| repair-install | gateway | 15 | dispatch:tool_dispatch | 2598 | 211 | 6 ms | ok |
| repair-install | gateway | 16 | dispatch:tool_dispatch | 2581 | 355 | 146 ms | ok |
| repair-install | gateway | 17 | search:tool_search | 2583 | 104 | 44 ms | ok |
| repair-install | gateway | 18 | describe:tool_describe | 2578 | 207 | 3 ms | ok |
| repair-install | gateway | 19 | dispatch:tool_dispatch | 2615 | 198 | 12 ms | ok |
| repair-install | gateway | 20 | search:tool_search | 2584 | 108 | 28 ms | ok |
| repair-install | gateway | 21 | describe:tool_describe | 2578 | 101 | 4 ms | ok |
| repair-install | gateway | 22 | dispatch:tool_dispatch | 2603 | 134 | 10 ms | ok |
| repair-install | coding | 1 | env_overview | 21838 | 878 | 12 ms | ok |
| repair-install | coding | 2 | env_check | 21838 | 355 | 102 ms | ok |
| repair-install | coding | 3 | fs_list | 21852 | 89 | 4 ms | ok |
| repair-install | coding | 4 | fs_write | 21866 | 28 | 4 ms | ok |
| repair-install | coding | 5 | fs_read | 21855 | 211 | 3 ms | ok |
| repair-install | coding | 6 | env_check | 21838 | 355 | 202 ms | ok |
| repair-install | coding | 7 | memory_set | 21873 | 198 | 4 ms | ok |
| repair-install | coding | 8 | memory_get | 21860 | 134 | 2 ms | ok |
| repair-install | full | 1 | env_overview | 208932 | 907 | 9 ms | ok |
| repair-install | full | 2 | env_check | 208932 | 355 | 171 ms | ok |
| repair-install | full | 3 | fs_list | 208945 | 86 | 4 ms | ok |
| repair-install | full | 4 | fs_write | 208959 | 27 | 4 ms | ok |
| repair-install | full | 5 | fs_read | 208948 | 212 | 5 ms | ok |
| repair-install | full | 6 | env_check | 208932 | 355 | 132 ms | ok |
| repair-install | full | 7 | memory_set | 208966 | 194 | 6 ms | ok |
| repair-install | full | 8 | memory_get | 208953 | 132 | 4 ms | ok |
| rescue-memory | gateway | 1 | search:tool_search | 2584 | 107 | 30 ms | ok |
| rescue-memory | gateway | 2 | describe:tool_describe | 2578 | 169 | 6 ms | ok |
| rescue-memory | gateway | 3 | dispatch:tool_dispatch | 2606 | 175 | 14 ms | ok |
| rescue-memory | gateway | 4 | search:tool_search | 2584 | 108 | 32 ms | ok |
| rescue-memory | gateway | 5 | describe:tool_describe | 2578 | 101 | 4 ms | ok |
| rescue-memory | gateway | 6 | dispatch:tool_dispatch | 2606 | 142 | 10 ms | ok |
| rescue-memory | gateway | 7 | search:tool_search | 2583 | 101 | 37 ms | ok |
| rescue-memory | gateway | 8 | describe:tool_describe | 2578 | 218 | 4 ms | ok |
| rescue-memory | gateway | 9 | dispatch:tool_dispatch | 2590 | 194 | 15 ms | ok |
| rescue-memory | gateway | 10 | search:tool_search | 2583 | 104 | 20 ms | ok |
| rescue-memory | gateway | 11 | describe:tool_describe | 2578 | 207 | 3 ms | ok |
| rescue-memory | gateway | 12 | dispatch:tool_dispatch | 2637 | 228 | 13 ms | ok |
| rescue-memory | gateway | 13 | dispatch:tool_dispatch | 2607 | 156 | 7 ms | ok |
| rescue-memory | gateway | 14 | dispatch:tool_dispatch | 2592 | 298 | 8 ms | ok |
| rescue-memory | gateway | 15 | dispatch:tool_dispatch | 2607 | 178 | 11 ms | ok |
| rescue-memory | gateway | 16 | search:tool_search | 2585 | 134 | 30 ms | ok |
| rescue-memory | gateway | 17 | describe:tool_describe | 2578 | 141 | 4 ms | ok |
| rescue-memory | gateway | 18 | dispatch:tool_dispatch | 2613 | 29 | 10 ms | ok |
| rescue-memory | coding | 1 | memory_list | 21864 | 175 | 4 ms | ok |
| rescue-memory | coding | 2 | memory_get | 21863 | 142 | 2 ms | ok |
| rescue-memory | coding | 3 | memory_search | 21848 | 399 | 5 ms | ok |
| rescue-memory | coding | 4 | memory_set | 21895 | 226 | 5 ms | ok |
| rescue-memory | coding | 5 | memory_get | 21864 | 154 | 3 ms | ok |
| rescue-memory | coding | 6 | memory_search | 21850 | 503 | 5 ms | ok |
| rescue-memory | coding | 7 | memory_list | 21865 | 178 | 4 ms | ok |
| rescue-memory | coding | 8 | fs_write | 21870 | 29 | 3 ms | ok |
| rescue-memory | full | 1 | memory_list | 208957 | 172 | 3 ms | ok |
| rescue-memory | full | 2 | memory_get | 208956 | 140 | 3 ms | ok |
| rescue-memory | full | 3 | memory_search | 208942 | 601 | 5 ms | ok |
| rescue-memory | full | 4 | memory_set | 208988 | 222 | 5 ms | ok |
| rescue-memory | full | 5 | memory_get | 208957 | 152 | 2 ms | ok |
| rescue-memory | full | 6 | memory_search | 208944 | 702 | 4 ms | ok |
| rescue-memory | full | 7 | memory_list | 208958 | 175 | 3 ms | ok |
| rescue-memory | full | 8 | fs_write | 208963 | 28 | 3 ms | ok |
| two-source-report | gateway | 1 | search:tool_search | 2584 | 107 | 34 ms | ok |
| two-source-report | gateway | 2 | describe:tool_describe | 2578 | 169 | 5 ms | ok |
| two-source-report | gateway | 3 | dispatch:tool_dispatch | 2607 | 253 | 11 ms | ok |
| two-source-report | gateway | 4 | search:tool_search | 2584 | 108 | 16 ms | ok |
| two-source-report | gateway | 5 | describe:tool_describe | 2578 | 101 | 4 ms | ok |
| two-source-report | gateway | 6 | dispatch:tool_dispatch | 2606 | 128 | 11 ms | ok |
| two-source-report | gateway | 7 | dispatch:tool_dispatch | 2606 | 130 | 11 ms | ok |
| two-source-report | gateway | 8 | search:tool_search | 2585 | 134 | 30 ms | ok |
| two-source-report | gateway | 9 | describe:tool_describe | 2578 | 141 | 3 ms | ok |
| two-source-report | gateway | 10 | dispatch:tool_dispatch | 2646 | 27 | 17 ms | ok |
| two-source-report | gateway | 11 | search:tool_search | 2584 | 110 | 20 ms | ok |
| two-source-report | gateway | 12 | describe:tool_describe | 2578 | 255 | 11 ms | ok |
| two-source-report | gateway | 13 | dispatch:tool_dispatch | 2597 | 247 | 54 ms | ok |
| two-source-report | gateway | 14 | search:tool_search | 2583 | 104 | 24 ms | ok |
| two-source-report | gateway | 15 | describe:tool_describe | 2578 | 207 | 4 ms | ok |
| two-source-report | gateway | 16 | dispatch:tool_dispatch | 2627 | 216 | 11 ms | ok |
| two-source-report | gateway | 17 | dispatch:tool_dispatch | 2605 | 148 | 11 ms | ok |
| two-source-report | gateway | 18 | search:tool_search | 2585 | 111 | 31 ms | ok |
| two-source-report | gateway | 19 | describe:tool_describe | 2578 | 169 | 4 ms | ok |
| two-source-report | gateway | 20 | dispatch:tool_dispatch | 2596 | 100 | 10 ms | ok |
| two-source-report | coding | 1 | memory_list | 21865 | 253 | 7 ms | ok |
| two-source-report | coding | 2 | memory_get | 21863 | 126 | 8 ms | ok |
| two-source-report | coding | 3 | memory_get | 21863 | 128 | 3 ms | ok |
| two-source-report | coding | 4 | fs_write | 21903 | 27 | 3 ms | ok |
| two-source-report | coding | 5 | fs_read | 21854 | 242 | 4 ms | ok |
| two-source-report | coding | 6 | memory_set | 21885 | 218 | 6 ms | ok |
| two-source-report | coding | 7 | memory_get | 21862 | 150 | 5 ms | ok |
| two-source-report | coding | 8 | fs_list | 21854 | 100 | 6 ms | ok |
| two-source-report | full | 1 | memory_list | 208958 | 247 | 5 ms | ok |
| two-source-report | full | 2 | memory_get | 208956 | 128 | 4 ms | ok |
| two-source-report | full | 3 | memory_get | 208956 | 130 | 2 ms | ok |
| two-source-report | full | 4 | fs_write | 208996 | 26 | 3 ms | ok |
| two-source-report | full | 5 | fs_read | 208947 | 241 | 5 ms | ok |
| two-source-report | full | 6 | memory_set | 208978 | 214 | 6 ms | ok |
| two-source-report | full | 7 | memory_get | 208955 | 148 | 14 ms | ok |
| two-source-report | full | 8 | fs_list | 208947 | 99 | 3 ms | ok |
| consent-action | gateway | 1 | search:tool_search | 2583 | 104 | 16 ms | ok |
| consent-action | gateway | 2 | describe:tool_describe | 2578 | 207 | 3 ms | ok |
| consent-action | gateway | 3 | dispatch:tool_dispatch | 2615 | 203 | 10 ms | ok |
| consent-action | gateway | 4 | search:tool_search | 2584 | 108 | 15 ms | ok |
| consent-action | gateway | 5 | describe:tool_describe | 2578 | 101 | 4 ms | ok |
| consent-action | gateway | 6 | dispatch:tool_dispatch | 2605 | 135 | 9 ms | ok |
| consent-action | gateway | 7 | search:tool_search | 2584 | 107 | 27 ms | ok |
| consent-action | gateway | 8 | describe:tool_describe | 2578 | 169 | 5 ms | ok |
| consent-action | gateway | 9 | dispatch:tool_dispatch | 2606 | 172 | 19 ms | ok |
| consent-action | gateway | 10 | search:tool_search | 2584 | 105 | 26 ms | ok |
| consent-action | gateway | 11 | describe:tool_describe | 2578 | 99 | 3 ms | ok |
| consent-action | gateway | 12 | dispatch:tool_dispatch | 2605 | 182 | 13 ms | error |
| consent-action | gateway | 13 | dispatch:tool_dispatch | 2605 | 107 | 13 ms | error |
| consent-action | gateway | 14 | dispatch:tool_dispatch | 2605 | 31 | 12 ms | ok |
| consent-action | gateway | 15 | dispatch:tool_dispatch | 2605 | 82 | 6 ms | error |
| consent-action | gateway | 16 | dispatch:tool_dispatch | 2620 | 211 | 8 ms | ok |
| consent-action | gateway | 17 | dispatch:tool_dispatch | 2606 | 141 | 6 ms | ok |
| consent-action | coding | 1 | memory_set | 21872 | 203 | 11 ms | ok |
| consent-action | coding | 2 | memory_get | 21862 | 135 | 10 ms | ok |
| consent-action | coding | 3 | memory_list | 21864 | 172 | 9 ms | ok |
| consent-action | coding | 4 | memory_delete | 21862 | 182 | 4 ms | error |
| consent-action | coding | 5 | memory_delete | 21862 | 101 | 5 ms | error |
| consent-action | coding | 6 | memory_delete | 21862 | 31 | 6 ms | ok |
| consent-action | coding | 7 | memory_get | 21862 | 82 | 4 ms | error |
| consent-action | coding | 8 | memory_set | 21878 | 213 | 10 ms | ok |
| consent-action | coding | 9 | memory_get | 21863 | 143 | 5 ms | ok |
| consent-action | full | 1 | memory_set | 208965 | 201 | 12 ms | ok |
| consent-action | full | 2 | memory_get | 208955 | 135 | 6 ms | ok |
| consent-action | full | 3 | memory_list | 208957 | 169 | 8 ms | ok |
| consent-action | full | 4 | memory_delete | 208955 | 182 | 4 ms | error |
| consent-action | full | 5 | memory_delete | 208955 | 110 | 6 ms | error |
| consent-action | full | 6 | memory_delete | 208955 | 30 | 5 ms | ok |
| consent-action | full | 7 | memory_get | 208955 | 81 | 4 ms | error |
| consent-action | full | 8 | memory_set | 208971 | 207 | 9 ms | ok |
| consent-action | full | 9 | memory_get | 208956 | 139 | 3 ms | ok |

