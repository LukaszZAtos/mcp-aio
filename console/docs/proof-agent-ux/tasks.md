# Task cost evaluation (R15)

Five realistic tasks, 6-12 steps each, run against the real server in three profiles. Every token number comes from the server trace: `tools/list` results are measured into custom trace events, and `tools/call` events measure arguments and response content with `tokensMeasured: true`. The tokenizer is `gpt-tokenizer` r50k_base (lazy-loaded lighter BPE route; version in `tasks.json`).

Compared with R14: R14 counted `o200k_base` in this script on raw JSON-RPC/HTTP bodies. R15 uses the lighter `r50k_base` in the server, takes the schema from the server `tools/list` trace, input from measured arguments (without the JSON-RPC envelope), and output from measured response content (without the HTTP/JSON-RPC envelope). Those three differences explain the change in every row.

R15 vs R14 average total tokens per task: gateway 58,355 → 54,156 (-7.2%); coding 159,118 → 180,728 (+13.6%); full 1,353,728 → 1,721,131 (+27.1%).

| Task | Profile | Input tokens | Output tokens | Total tokens | Calls | Redundant | Time | Result |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | --- |
| Znajdź plik i popraw błąd | gateway | 56607 | 3573 | 60180 | 22 | 0 | 651 ms | ok |
| Znajdź plik i popraw błąd | coding | 174746 | 1375 | 176121 | 8 | 0 | 233 ms | ok |
| Znajdź plik i popraw błąd | full | 1677506 | 1377 | 1678883 | 8 | 0 | 221 ms | ok |
| Sprawdź stan instalacji i napraw | gateway | 56548 | 4259 | 60807 | 22 | 0 | 681 ms | ok |
| Sprawdź stan instalacji i napraw | coding | 174692 | 2248 | 176940 | 8 | 0 | 350 ms | ok |
| Sprawdź stan instalacji i napraw | full | 1677455 | 2272 | 1679727 | 8 | 0 | 388 ms | ok |
| Uratuj pamięć i sprawdź jakość | gateway | 46379 | 2790 | 49169 | 18 | 0 | 286 ms | ok |
| Uratuj pamięć i sprawdź jakość | coding | 174791 | 1810 | 176601 | 8 | 0 | 67 ms | ok |
| Uratuj pamięć i sprawdź jakość | full | 1677553 | 2193 | 1679746 | 8 | 0 | 84 ms | ok |
| Przygotuj raport z dwóch źródeł | gateway | 51543 | 2967 | 54510 | 20 | 0 | 266 ms | ok |
| Przygotuj raport z dwóch źródeł | coding | 174821 | 1248 | 176069 | 8 | 0 | 47 ms | ok |
| Przygotuj raport z dwóch źródeł | full | 1677581 | 1224 | 1678805 | 8 | 0 | 70 ms | ok |
| Przejdź przez zgodę na akcję nieodwracalną | gateway | 43847 | 2266 | 46113 | 17 | 0 | 218 ms | ok |
| Przejdź przez zgodę na akcję nieodwracalną | coding | 196643 | 1265 | 197908 | 9 | 0 | 103 ms | ok |
| Przejdź przez zgodę na akcję nieodwracalną | full | 1887248 | 1248 | 1888496 | 9 | 0 | 119 ms | ok |

## Per-step measured tokens

| Task | Profile | Step | Tool | Input | Output | Time | OK |
| --- | --- | ---: | --- | ---: | ---: | ---: | --- |
| fix-bug | gateway | 1 | search:tool_search | 2569 | 111 | 104 ms | ok |
| fix-bug | gateway | 2 | describe:tool_describe | 2562 | 169 | 10 ms | ok |
| fix-bug | gateway | 3 | dispatch:tool_dispatch | 2582 | 153 | 38 ms | ok |
| fix-bug | gateway | 4 | search:tool_search | 2570 | 108 | 42 ms | ok |
| fix-bug | gateway | 5 | describe:tool_describe | 2563 | 211 | 4 ms | ok |
| fix-bug | gateway | 6 | dispatch:tool_dispatch | 2583 | 99 | 24 ms | ok |
| fix-bug | gateway | 7 | search:tool_search | 2568 | 110 | 30 ms | ok |
| fix-bug | gateway | 8 | describe:tool_describe | 2562 | 255 | 14 ms | ok |
| fix-bug | gateway | 9 | dispatch:tool_dispatch | 2581 | 207 | 14 ms | ok |
| fix-bug | gateway | 10 | search:tool_search | 2570 | 129 | 30 ms | ok |
| fix-bug | gateway | 11 | describe:tool_describe | 2563 | 115 | 5 ms | ok |
| fix-bug | gateway | 12 | dispatch:tool_dispatch | 2577 | 160 | 11 ms | ok |
| fix-bug | gateway | 13 | search:tool_search | 2569 | 112 | 40 ms | ok |
| fix-bug | gateway | 14 | describe:tool_describe | 2562 | 197 | 4 ms | ok |
| fix-bug | gateway | 15 | dispatch:tool_dispatch | 2597 | 28 | 14 ms | ok |
| fix-bug | gateway | 16 | dispatch:tool_dispatch | 2581 | 220 | 14 ms | ok |
| fix-bug | gateway | 17 | search:tool_search | 2569 | 114 | 24 ms | ok |
| fix-bug | gateway | 18 | describe:tool_describe | 2562 | 267 | 9 ms | ok |
| fix-bug | gateway | 19 | dispatch:tool_dispatch | 2581 | 291 | 166 ms | ok |
| fix-bug | gateway | 20 | search:tool_search | 2567 | 104 | 36 ms | ok |
| fix-bug | gateway | 21 | describe:tool_describe | 2562 | 207 | 4 ms | ok |
| fix-bug | gateway | 22 | dispatch:tool_dispatch | 2607 | 206 | 14 ms | ok |
| fix-bug | coding | 1 | fs_list | 21840 | 157 | 11 ms | ok |
| fix-bug | coding | 2 | fs_grep | 21839 | 100 | 9 ms | ok |
| fix-bug | coding | 3 | fs_read | 21838 | 207 | 6 ms | ok |
| fix-bug | coding | 4 | test_detect | 21833 | 164 | 9 ms | ok |
| fix-bug | coding | 5 | fs_edit | 21854 | 28 | 9 ms | ok |
| fix-bug | coding | 6 | fs_read | 21838 | 226 | 4 ms | ok |
| fix-bug | coding | 7 | test_run | 21839 | 287 | 175 ms | ok |
| fix-bug | coding | 8 | memory_set | 21865 | 206 | 10 ms | ok |
| fix-bug | full | 1 | fs_list | 209685 | 158 | 11 ms | ok |
| fix-bug | full | 2 | fs_grep | 209684 | 103 | 7 ms | ok |
| fix-bug | full | 3 | fs_read | 209683 | 204 | 6 ms | ok |
| fix-bug | full | 4 | test_detect | 209678 | 165 | 9 ms | ok |
| fix-bug | full | 5 | fs_edit | 209699 | 27 | 5 ms | ok |
| fix-bug | full | 6 | fs_read | 209683 | 220 | 4 ms | ok |
| fix-bug | full | 7 | test_run | 209684 | 298 | 169 ms | ok |
| fix-bug | full | 8 | memory_set | 209710 | 202 | 10 ms | ok |
| repair-install | gateway | 1 | search:tool_search | 2568 | 109 | 39 ms | ok |
| repair-install | gateway | 2 | describe:tool_describe | 2563 | 79 | 6 ms | ok |
| repair-install | gateway | 3 | dispatch:tool_dispatch | 2566 | 848 | 37 ms | ok |
| repair-install | gateway | 4 | search:tool_search | 2569 | 219 | 22 ms | ok |
| repair-install | gateway | 5 | describe:tool_describe | 2562 | 196 | 4 ms | ok |
| repair-install | gateway | 6 | dispatch:tool_dispatch | 2565 | 355 | 146 ms | ok |
| repair-install | gateway | 7 | search:tool_search | 2569 | 111 | 31 ms | ok |
| repair-install | gateway | 8 | describe:tool_describe | 2562 | 169 | 5 ms | ok |
| repair-install | gateway | 9 | dispatch:tool_dispatch | 2578 | 87 | 7 ms | ok |
| repair-install | gateway | 10 | search:tool_search | 2569 | 134 | 55 ms | ok |
| repair-install | gateway | 11 | describe:tool_describe | 2562 | 141 | 5 ms | ok |
| repair-install | gateway | 12 | dispatch:tool_dispatch | 2593 | 28 | 11 ms | ok |
| repair-install | gateway | 13 | search:tool_search | 2568 | 110 | 42 ms | ok |
| repair-install | gateway | 14 | describe:tool_describe | 2562 | 255 | 3 ms | ok |
| repair-install | gateway | 15 | dispatch:tool_dispatch | 2582 | 211 | 6 ms | ok |
| repair-install | gateway | 16 | dispatch:tool_dispatch | 2565 | 355 | 155 ms | ok |
| repair-install | gateway | 17 | search:tool_search | 2567 | 104 | 25 ms | ok |
| repair-install | gateway | 18 | describe:tool_describe | 2562 | 207 | 3 ms | ok |
| repair-install | gateway | 19 | dispatch:tool_dispatch | 2599 | 198 | 14 ms | ok |
| repair-install | gateway | 20 | search:tool_search | 2568 | 108 | 49 ms | ok |
| repair-install | gateway | 21 | describe:tool_describe | 2562 | 101 | 7 ms | ok |
| repair-install | gateway | 22 | dispatch:tool_dispatch | 2587 | 134 | 9 ms | ok |
| repair-install | coding | 1 | env_overview | 21822 | 878 | 30 ms | ok |
| repair-install | coding | 2 | env_check | 21822 | 355 | 168 ms | ok |
| repair-install | coding | 3 | fs_list | 21836 | 89 | 6 ms | ok |
| repair-install | coding | 4 | fs_write | 21850 | 28 | 6 ms | ok |
| repair-install | coding | 5 | fs_read | 21839 | 211 | 7 ms | ok |
| repair-install | coding | 6 | env_check | 21822 | 355 | 123 ms | ok |
| repair-install | coding | 7 | memory_set | 21857 | 198 | 7 ms | ok |
| repair-install | coding | 8 | memory_get | 21844 | 134 | 3 ms | ok |
| repair-install | full | 1 | env_overview | 209668 | 907 | 9 ms | ok |
| repair-install | full | 2 | env_check | 209668 | 355 | 144 ms | ok |
| repair-install | full | 3 | fs_list | 209681 | 86 | 4 ms | ok |
| repair-install | full | 4 | fs_write | 209695 | 27 | 8 ms | ok |
| repair-install | full | 5 | fs_read | 209684 | 212 | 15 ms | ok |
| repair-install | full | 6 | env_check | 209668 | 355 | 194 ms | ok |
| repair-install | full | 7 | memory_set | 209702 | 196 | 7 ms | ok |
| repair-install | full | 8 | memory_get | 209689 | 134 | 7 ms | ok |
| rescue-memory | gateway | 1 | search:tool_search | 2568 | 107 | 19 ms | ok |
| rescue-memory | gateway | 2 | describe:tool_describe | 2562 | 169 | 3 ms | ok |
| rescue-memory | gateway | 3 | dispatch:tool_dispatch | 2590 | 175 | 14 ms | ok |
| rescue-memory | gateway | 4 | search:tool_search | 2568 | 108 | 33 ms | ok |
| rescue-memory | gateway | 5 | describe:tool_describe | 2562 | 101 | 6 ms | ok |
| rescue-memory | gateway | 6 | dispatch:tool_dispatch | 2590 | 142 | 29 ms | ok |
| rescue-memory | gateway | 7 | search:tool_search | 2567 | 101 | 34 ms | ok |
| rescue-memory | gateway | 8 | describe:tool_describe | 2562 | 218 | 5 ms | ok |
| rescue-memory | gateway | 9 | dispatch:tool_dispatch | 2574 | 194 | 11 ms | ok |
| rescue-memory | gateway | 10 | search:tool_search | 2567 | 104 | 27 ms | ok |
| rescue-memory | gateway | 11 | describe:tool_describe | 2562 | 207 | 4 ms | ok |
| rescue-memory | gateway | 12 | dispatch:tool_dispatch | 2621 | 228 | 10 ms | ok |
| rescue-memory | gateway | 13 | dispatch:tool_dispatch | 2591 | 156 | 6 ms | ok |
| rescue-memory | gateway | 14 | dispatch:tool_dispatch | 2576 | 298 | 12 ms | ok |
| rescue-memory | gateway | 15 | dispatch:tool_dispatch | 2591 | 178 | 16 ms | ok |
| rescue-memory | gateway | 16 | search:tool_search | 2569 | 134 | 47 ms | ok |
| rescue-memory | gateway | 17 | describe:tool_describe | 2562 | 141 | 2 ms | ok |
| rescue-memory | gateway | 18 | dispatch:tool_dispatch | 2597 | 29 | 8 ms | ok |
| rescue-memory | coding | 1 | memory_list | 21848 | 175 | 9 ms | ok |
| rescue-memory | coding | 2 | memory_get | 21847 | 142 | 3 ms | ok |
| rescue-memory | coding | 3 | memory_search | 21832 | 399 | 6 ms | ok |
| rescue-memory | coding | 4 | memory_set | 21879 | 228 | 12 ms | ok |
| rescue-memory | coding | 5 | memory_get | 21848 | 156 | 4 ms | ok |
| rescue-memory | coding | 6 | memory_search | 21834 | 503 | 19 ms | ok |
| rescue-memory | coding | 7 | memory_list | 21849 | 178 | 5 ms | ok |
| rescue-memory | coding | 8 | fs_write | 21854 | 29 | 9 ms | ok |
| rescue-memory | full | 1 | memory_list | 209693 | 172 | 6 ms | ok |
| rescue-memory | full | 2 | memory_get | 209692 | 141 | 5 ms | ok |
| rescue-memory | full | 3 | memory_search | 209678 | 601 | 23 ms | ok |
| rescue-memory | full | 4 | memory_set | 209724 | 222 | 10 ms | ok |
| rescue-memory | full | 5 | memory_get | 209693 | 152 | 3 ms | ok |
| rescue-memory | full | 6 | memory_search | 209680 | 702 | 7 ms | ok |
| rescue-memory | full | 7 | memory_list | 209694 | 175 | 23 ms | ok |
| rescue-memory | full | 8 | fs_write | 209699 | 28 | 7 ms | ok |
| two-source-report | gateway | 1 | search:tool_search | 2568 | 107 | 25 ms | ok |
| two-source-report | gateway | 2 | describe:tool_describe | 2562 | 169 | 3 ms | ok |
| two-source-report | gateway | 3 | dispatch:tool_dispatch | 2591 | 253 | 25 ms | ok |
| two-source-report | gateway | 4 | search:tool_search | 2568 | 108 | 25 ms | ok |
| two-source-report | gateway | 5 | describe:tool_describe | 2562 | 101 | 3 ms | ok |
| two-source-report | gateway | 6 | dispatch:tool_dispatch | 2590 | 129 | 8 ms | ok |
| two-source-report | gateway | 7 | dispatch:tool_dispatch | 2590 | 131 | 9 ms | ok |
| two-source-report | gateway | 8 | search:tool_search | 2569 | 134 | 20 ms | ok |
| two-source-report | gateway | 9 | describe:tool_describe | 2562 | 141 | 5 ms | ok |
| two-source-report | gateway | 10 | dispatch:tool_dispatch | 2630 | 27 | 6 ms | ok |
| two-source-report | gateway | 11 | search:tool_search | 2568 | 110 | 27 ms | ok |
| two-source-report | gateway | 12 | describe:tool_describe | 2562 | 255 | 4 ms | ok |
| two-source-report | gateway | 13 | dispatch:tool_dispatch | 2581 | 247 | 17 ms | ok |
| two-source-report | gateway | 14 | search:tool_search | 2567 | 104 | 27 ms | ok |
| two-source-report | gateway | 15 | describe:tool_describe | 2562 | 207 | 3 ms | ok |
| two-source-report | gateway | 16 | dispatch:tool_dispatch | 2611 | 216 | 12 ms | ok |
| two-source-report | gateway | 17 | dispatch:tool_dispatch | 2589 | 148 | 13 ms | ok |
| two-source-report | gateway | 18 | search:tool_search | 2569 | 111 | 23 ms | ok |
| two-source-report | gateway | 19 | describe:tool_describe | 2562 | 169 | 3 ms | ok |
| two-source-report | gateway | 20 | dispatch:tool_dispatch | 2580 | 100 | 8 ms | ok |
| two-source-report | coding | 1 | memory_list | 21849 | 253 | 4 ms | ok |
| two-source-report | coding | 2 | memory_get | 21847 | 130 | 3 ms | ok |
| two-source-report | coding | 3 | memory_get | 21847 | 132 | 2 ms | ok |
| two-source-report | coding | 4 | fs_write | 21887 | 27 | 9 ms | ok |
| two-source-report | coding | 5 | fs_read | 21838 | 242 | 4 ms | ok |
| two-source-report | coding | 6 | memory_set | 21869 | 216 | 11 ms | ok |
| two-source-report | coding | 7 | memory_get | 21846 | 148 | 4 ms | ok |
| two-source-report | coding | 8 | fs_list | 21838 | 100 | 10 ms | ok |
| two-source-report | full | 1 | memory_list | 209694 | 247 | 42 ms | ok |
| two-source-report | full | 2 | memory_get | 209692 | 125 | 4 ms | ok |
| two-source-report | full | 3 | memory_get | 209692 | 128 | 3 ms | ok |
| two-source-report | full | 4 | fs_write | 209732 | 26 | 4 ms | ok |
| two-source-report | full | 5 | fs_read | 209683 | 241 | 4 ms | ok |
| two-source-report | full | 6 | memory_set | 209714 | 212 | 7 ms | ok |
| two-source-report | full | 7 | memory_get | 209691 | 146 | 3 ms | ok |
| two-source-report | full | 8 | fs_list | 209683 | 99 | 3 ms | ok |
| consent-action | gateway | 1 | search:tool_search | 2567 | 104 | 22 ms | ok |
| consent-action | gateway | 2 | describe:tool_describe | 2562 | 207 | 3 ms | ok |
| consent-action | gateway | 3 | dispatch:tool_dispatch | 2599 | 203 | 9 ms | ok |
| consent-action | gateway | 4 | search:tool_search | 2568 | 108 | 33 ms | ok |
| consent-action | gateway | 5 | describe:tool_describe | 2562 | 101 | 6 ms | ok |
| consent-action | gateway | 6 | dispatch:tool_dispatch | 2589 | 135 | 6 ms | ok |
| consent-action | gateway | 7 | search:tool_search | 2568 | 107 | 30 ms | ok |
| consent-action | gateway | 8 | describe:tool_describe | 2562 | 169 | 4 ms | ok |
| consent-action | gateway | 9 | dispatch:tool_dispatch | 2590 | 172 | 8 ms | ok |
| consent-action | gateway | 10 | search:tool_search | 2568 | 105 | 25 ms | ok |
| consent-action | gateway | 11 | describe:tool_describe | 2562 | 99 | 8 ms | ok |
| consent-action | gateway | 12 | dispatch:tool_dispatch | 2589 | 182 | 8 ms | error |
| consent-action | gateway | 13 | dispatch:tool_dispatch | 2589 | 105 | 14 ms | error |
| consent-action | gateway | 14 | dispatch:tool_dispatch | 2589 | 31 | 10 ms | ok |
| consent-action | gateway | 15 | dispatch:tool_dispatch | 2589 | 82 | 10 ms | error |
| consent-action | gateway | 16 | dispatch:tool_dispatch | 2604 | 213 | 11 ms | ok |
| consent-action | gateway | 17 | dispatch:tool_dispatch | 2590 | 143 | 11 ms | ok |
| consent-action | coding | 1 | memory_set | 21856 | 203 | 20 ms | ok |
| consent-action | coding | 2 | memory_get | 21846 | 135 | 3 ms | ok |
| consent-action | coding | 3 | memory_list | 21848 | 172 | 14 ms | ok |
| consent-action | coding | 4 | memory_delete | 21846 | 182 | 10 ms | error |
| consent-action | coding | 5 | memory_delete | 21846 | 108 | 12 ms | error |
| consent-action | coding | 6 | memory_delete | 21846 | 31 | 9 ms | ok |
| consent-action | coding | 7 | memory_get | 21846 | 82 | 5 ms | error |
| consent-action | coding | 8 | memory_set | 21862 | 211 | 23 ms | ok |
| consent-action | coding | 9 | memory_get | 21847 | 141 | 7 ms | ok |
| consent-action | full | 1 | memory_set | 209701 | 201 | 37 ms | ok |
| consent-action | full | 2 | memory_get | 209691 | 135 | 5 ms | ok |
| consent-action | full | 3 | memory_list | 209693 | 169 | 14 ms | ok |
| consent-action | full | 4 | memory_delete | 209691 | 182 | 14 ms | error |
| consent-action | full | 5 | memory_delete | 209691 | 104 | 15 ms | error |
| consent-action | full | 6 | memory_delete | 209691 | 30 | 12 ms | ok |
| consent-action | full | 7 | memory_get | 209691 | 81 | 5 ms | error |
| consent-action | full | 8 | memory_set | 209707 | 207 | 13 ms | ok |
| consent-action | full | 9 | memory_get | 209692 | 139 | 4 ms | ok |

