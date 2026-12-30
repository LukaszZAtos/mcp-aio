# Task cost evaluation (R15)

Five realistic tasks, 6-12 steps each, run against the real server in three profiles. Every token number comes from the server trace: `tools/list` results are measured into custom trace events, and `tools/call` events measure arguments and response content with `tokensMeasured: true`. The tokenizer is `gpt-tokenizer` r50k_base (lazy-loaded lighter BPE route; version in `tasks.json`).

Compared with R14: R14 counted `o200k_base` in this script on raw JSON-RPC/HTTP bodies. R15 uses the lighter `r50k_base` in the server, takes the schema from the server `tools/list` trace, input from measured arguments (without the JSON-RPC envelope), and output from measured response content (without the HTTP/JSON-RPC envelope). Those three differences explain the change in every row.

R15 vs R14 average total tokens per task: gateway 58,355 → 54,137 (-7.2%); coding 159,118 → 179,827 (+13.0%); full 1,353,728 → 1,714,060 (+26.6%).

| Task | Profile | Input tokens | Output tokens | Total tokens | Calls | Redundant | Time | Result |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | --- |
| Znajdź plik i popraw błąd | gateway | 56606 | 3572 | 60178 | 22 | 0 | 403 ms | ok |
| Znajdź plik i popraw błąd | coding | 173889 | 1369 | 175258 | 8 | 0 | 120 ms | ok |
| Znajdź plik i popraw błąd | full | 1670633 | 1356 | 1671989 | 8 | 0 | 127 ms | ok |
| Sprawdź stan instalacji i napraw | gateway | 56546 | 4243 | 60789 | 22 | 0 | 383 ms | ok |
| Sprawdź stan instalacji i napraw | coding | 173834 | 2231 | 176065 | 8 | 0 | 195 ms | ok |
| Sprawdź stan instalacji i napraw | full | 1670581 | 2250 | 1672831 | 8 | 0 | 199 ms | ok |
| Uratuj pamięć i sprawdź jakość | gateway | 46374 | 2764 | 49138 | 18 | 0 | 225 ms | ok |
| Uratuj pamięć i sprawdź jakość | coding | 173930 | 1774 | 175704 | 8 | 0 | 23 ms | ok |
| Uratuj pamięć i sprawdź jakość | full | 1670676 | 2148 | 1672824 | 8 | 0 | 23 ms | ok |
| Przygotuj raport z dwóch źródeł | gateway | 51538 | 2950 | 54488 | 20 | 0 | 141 ms | ok |
| Przygotuj raport z dwóch źródeł | coding | 173960 | 1230 | 175190 | 8 | 0 | 21 ms | ok |
| Przygotuj raport z dwóch źródeł | full | 1670704 | 1213 | 1671917 | 8 | 0 | 23 ms | ok |
| Przejdź przez zgodę na akcję nieodwracalną | gateway | 43838 | 2253 | 46091 | 17 | 0 | 111 ms | ok |
| Przejdź przez zgodę na akcję nieodwracalną | coding | 195671 | 1248 | 196919 | 9 | 0 | 23 ms | ok |
| Przejdź przez zgodę na akcję nieodwracalną | full | 1879508 | 1229 | 1880737 | 9 | 0 | 28 ms | ok |

## Per-step measured tokens

| Task | Profile | Step | Tool | Input | Output | Time | OK |
| --- | --- | ---: | --- | ---: | ---: | ---: | --- |
| fix-bug | gateway | 1 | search:tool_search | 2569 | 111 | 99 ms | ok |
| fix-bug | gateway | 2 | describe:tool_describe | 2562 | 169 | 3 ms | ok |
| fix-bug | gateway | 3 | dispatch:tool_dispatch | 2582 | 153 | 9 ms | ok |
| fix-bug | gateway | 4 | search:tool_search | 2570 | 108 | 26 ms | ok |
| fix-bug | gateway | 5 | describe:tool_describe | 2563 | 211 | 3 ms | ok |
| fix-bug | gateway | 6 | dispatch:tool_dispatch | 2583 | 99 | 8 ms | ok |
| fix-bug | gateway | 7 | search:tool_search | 2568 | 110 | 18 ms | ok |
| fix-bug | gateway | 8 | describe:tool_describe | 2562 | 255 | 3 ms | ok |
| fix-bug | gateway | 9 | dispatch:tool_dispatch | 2581 | 207 | 7 ms | ok |
| fix-bug | gateway | 10 | search:tool_search | 2570 | 129 | 16 ms | ok |
| fix-bug | gateway | 11 | describe:tool_describe | 2563 | 115 | 2 ms | ok |
| fix-bug | gateway | 12 | dispatch:tool_dispatch | 2577 | 166 | 6 ms | ok |
| fix-bug | gateway | 13 | search:tool_search | 2569 | 112 | 15 ms | ok |
| fix-bug | gateway | 14 | describe:tool_describe | 2562 | 197 | 2 ms | ok |
| fix-bug | gateway | 15 | dispatch:tool_dispatch | 2597 | 28 | 9 ms | ok |
| fix-bug | gateway | 16 | dispatch:tool_dispatch | 2581 | 220 | 8 ms | ok |
| fix-bug | gateway | 17 | search:tool_search | 2569 | 114 | 16 ms | ok |
| fix-bug | gateway | 18 | describe:tool_describe | 2562 | 267 | 3 ms | ok |
| fix-bug | gateway | 19 | dispatch:tool_dispatch | 2581 | 286 | 118 ms | ok |
| fix-bug | gateway | 20 | search:tool_search | 2567 | 104 | 23 ms | ok |
| fix-bug | gateway | 21 | describe:tool_describe | 2562 | 207 | 2 ms | ok |
| fix-bug | gateway | 22 | dispatch:tool_dispatch | 2606 | 204 | 7 ms | ok |
| fix-bug | coding | 1 | fs_list | 21733 | 157 | 3 ms | ok |
| fix-bug | coding | 2 | fs_grep | 21732 | 100 | 3 ms | ok |
| fix-bug | coding | 3 | fs_read | 21731 | 207 | 4 ms | ok |
| fix-bug | coding | 4 | test_detect | 21726 | 160 | 3 ms | ok |
| fix-bug | coding | 5 | fs_edit | 21747 | 28 | 3 ms | ok |
| fix-bug | coding | 6 | fs_read | 21731 | 226 | 2 ms | ok |
| fix-bug | coding | 7 | test_run | 21732 | 289 | 94 ms | ok |
| fix-bug | coding | 8 | memory_set | 21757 | 202 | 8 ms | ok |
| fix-bug | full | 1 | fs_list | 208826 | 158 | 3 ms | ok |
| fix-bug | full | 2 | fs_grep | 208825 | 103 | 3 ms | ok |
| fix-bug | full | 3 | fs_read | 208824 | 204 | 3 ms | ok |
| fix-bug | full | 4 | test_detect | 208819 | 163 | 3 ms | ok |
| fix-bug | full | 5 | fs_edit | 208840 | 27 | 4 ms | ok |
| fix-bug | full | 6 | fs_read | 208824 | 220 | 3 ms | ok |
| fix-bug | full | 7 | test_run | 208825 | 283 | 104 ms | ok |
| fix-bug | full | 8 | memory_set | 208850 | 198 | 4 ms | ok |
| repair-install | gateway | 1 | search:tool_search | 2568 | 109 | 23 ms | ok |
| repair-install | gateway | 2 | describe:tool_describe | 2563 | 79 | 2 ms | ok |
| repair-install | gateway | 3 | dispatch:tool_dispatch | 2566 | 838 | 17 ms | ok |
| repair-install | gateway | 4 | search:tool_search | 2569 | 219 | 15 ms | ok |
| repair-install | gateway | 5 | describe:tool_describe | 2562 | 196 | 2 ms | ok |
| repair-install | gateway | 6 | dispatch:tool_dispatch | 2565 | 355 | 90 ms | ok |
| repair-install | gateway | 7 | search:tool_search | 2569 | 111 | 19 ms | ok |
| repair-install | gateway | 8 | describe:tool_describe | 2562 | 169 | 3 ms | ok |
| repair-install | gateway | 9 | dispatch:tool_dispatch | 2578 | 87 | 6 ms | ok |
| repair-install | gateway | 10 | search:tool_search | 2569 | 134 | 19 ms | ok |
| repair-install | gateway | 11 | describe:tool_describe | 2562 | 141 | 22 ms | ok |
| repair-install | gateway | 12 | dispatch:tool_dispatch | 2593 | 28 | 7 ms | ok |
| repair-install | gateway | 13 | search:tool_search | 2568 | 110 | 16 ms | ok |
| repair-install | gateway | 14 | describe:tool_describe | 2562 | 255 | 2 ms | ok |
| repair-install | gateway | 15 | dispatch:tool_dispatch | 2582 | 211 | 6 ms | ok |
| repair-install | gateway | 16 | dispatch:tool_dispatch | 2565 | 355 | 87 ms | ok |
| repair-install | gateway | 17 | search:tool_search | 2567 | 104 | 17 ms | ok |
| repair-install | gateway | 18 | describe:tool_describe | 2562 | 207 | 3 ms | ok |
| repair-install | gateway | 19 | dispatch:tool_dispatch | 2598 | 194 | 4 ms | ok |
| repair-install | gateway | 20 | search:tool_search | 2568 | 108 | 16 ms | ok |
| repair-install | gateway | 21 | describe:tool_describe | 2562 | 101 | 2 ms | ok |
| repair-install | gateway | 22 | dispatch:tool_dispatch | 2586 | 132 | 5 ms | ok |
| repair-install | coding | 1 | env_overview | 21715 | 867 | 8 ms | ok |
| repair-install | coding | 2 | env_check | 21715 | 355 | 88 ms | ok |
| repair-install | coding | 3 | fs_list | 21729 | 89 | 3 ms | ok |
| repair-install | coding | 4 | fs_write | 21743 | 28 | 4 ms | ok |
| repair-install | coding | 5 | fs_read | 21732 | 211 | 2 ms | ok |
| repair-install | coding | 6 | env_check | 21715 | 355 | 84 ms | ok |
| repair-install | coding | 7 | memory_set | 21749 | 194 | 4 ms | ok |
| repair-install | coding | 8 | memory_get | 21736 | 132 | 2 ms | ok |
| repair-install | full | 1 | env_overview | 208809 | 895 | 8 ms | ok |
| repair-install | full | 2 | env_check | 208809 | 355 | 91 ms | ok |
| repair-install | full | 3 | fs_list | 208822 | 86 | 2 ms | ok |
| repair-install | full | 4 | fs_write | 208836 | 27 | 3 ms | ok |
| repair-install | full | 5 | fs_read | 208825 | 212 | 4 ms | ok |
| repair-install | full | 6 | env_check | 208809 | 355 | 85 ms | ok |
| repair-install | full | 7 | memory_set | 208842 | 190 | 4 ms | ok |
| repair-install | full | 8 | memory_get | 208829 | 130 | 2 ms | ok |
| rescue-memory | gateway | 1 | search:tool_search | 2568 | 107 | 15 ms | ok |
| rescue-memory | gateway | 2 | describe:tool_describe | 2562 | 169 | 2 ms | ok |
| rescue-memory | gateway | 3 | dispatch:tool_dispatch | 2589 | 172 | 5 ms | ok |
| rescue-memory | gateway | 4 | search:tool_search | 2568 | 108 | 14 ms | ok |
| rescue-memory | gateway | 5 | describe:tool_describe | 2562 | 101 | 2 ms | ok |
| rescue-memory | gateway | 6 | dispatch:tool_dispatch | 2589 | 141 | 3 ms | ok |
| rescue-memory | gateway | 7 | search:tool_search | 2567 | 101 | 15 ms | ok |
| rescue-memory | gateway | 8 | describe:tool_describe | 2562 | 218 | 3 ms | ok |
| rescue-memory | gateway | 9 | dispatch:tool_dispatch | 2574 | 191 | 58 ms | ok |
| rescue-memory | gateway | 10 | search:tool_search | 2567 | 104 | 15 ms | ok |
| rescue-memory | gateway | 11 | describe:tool_describe | 2562 | 207 | 1 ms | ok |
| rescue-memory | gateway | 12 | dispatch:tool_dispatch | 2620 | 222 | 5 ms | ok |
| rescue-memory | gateway | 13 | dispatch:tool_dispatch | 2590 | 152 | 4 ms | ok |
| rescue-memory | gateway | 14 | dispatch:tool_dispatch | 2576 | 292 | 58 ms | ok |
| rescue-memory | gateway | 15 | dispatch:tool_dispatch | 2590 | 175 | 4 ms | ok |
| rescue-memory | gateway | 16 | search:tool_search | 2569 | 134 | 14 ms | ok |
| rescue-memory | gateway | 17 | describe:tool_describe | 2562 | 141 | 2 ms | ok |
| rescue-memory | gateway | 18 | dispatch:tool_dispatch | 2597 | 29 | 5 ms | ok |
| rescue-memory | coding | 1 | memory_list | 21740 | 172 | 3 ms | ok |
| rescue-memory | coding | 2 | memory_get | 21739 | 143 | 2 ms | ok |
| rescue-memory | coding | 3 | memory_search | 21725 | 390 | 3 ms | ok |
| rescue-memory | coding | 4 | memory_set | 21771 | 222 | 4 ms | ok |
| rescue-memory | coding | 5 | memory_get | 21740 | 152 | 2 ms | ok |
| rescue-memory | coding | 6 | memory_search | 21727 | 491 | 4 ms | ok |
| rescue-memory | coding | 7 | memory_list | 21741 | 175 | 3 ms | ok |
| rescue-memory | coding | 8 | fs_write | 21747 | 29 | 2 ms | ok |
| rescue-memory | full | 1 | memory_list | 208833 | 169 | 3 ms | ok |
| rescue-memory | full | 2 | memory_get | 208832 | 141 | 2 ms | ok |
| rescue-memory | full | 3 | memory_search | 208819 | 586 | 4 ms | ok |
| rescue-memory | full | 4 | memory_set | 208864 | 218 | 4 ms | ok |
| rescue-memory | full | 5 | memory_get | 208833 | 150 | 2 ms | ok |
| rescue-memory | full | 6 | memory_search | 208821 | 684 | 4 ms | ok |
| rescue-memory | full | 7 | memory_list | 208834 | 172 | 2 ms | ok |
| rescue-memory | full | 8 | fs_write | 208840 | 28 | 2 ms | ok |
| two-source-report | gateway | 1 | search:tool_search | 2568 | 107 | 15 ms | ok |
| two-source-report | gateway | 2 | describe:tool_describe | 2562 | 169 | 3 ms | ok |
| two-source-report | gateway | 3 | dispatch:tool_dispatch | 2590 | 247 | 10 ms | ok |
| two-source-report | gateway | 4 | search:tool_search | 2568 | 108 | 13 ms | ok |
| two-source-report | gateway | 5 | describe:tool_describe | 2562 | 101 | 2 ms | ok |
| two-source-report | gateway | 6 | dispatch:tool_dispatch | 2589 | 127 | 5 ms | ok |
| two-source-report | gateway | 7 | dispatch:tool_dispatch | 2589 | 128 | 4 ms | ok |
| two-source-report | gateway | 8 | search:tool_search | 2569 | 134 | 15 ms | ok |
| two-source-report | gateway | 9 | describe:tool_describe | 2562 | 141 | 2 ms | ok |
| two-source-report | gateway | 10 | dispatch:tool_dispatch | 2630 | 27 | 5 ms | ok |
| two-source-report | gateway | 11 | search:tool_search | 2568 | 110 | 13 ms | ok |
| two-source-report | gateway | 12 | describe:tool_describe | 2562 | 255 | 4 ms | ok |
| two-source-report | gateway | 13 | dispatch:tool_dispatch | 2581 | 247 | 5 ms | ok |
| two-source-report | gateway | 14 | search:tool_search | 2567 | 104 | 14 ms | ok |
| two-source-report | gateway | 15 | describe:tool_describe | 2562 | 207 | 2 ms | ok |
| two-source-report | gateway | 16 | dispatch:tool_dispatch | 2610 | 212 | 5 ms | ok |
| two-source-report | gateway | 17 | dispatch:tool_dispatch | 2588 | 146 | 3 ms | ok |
| two-source-report | gateway | 18 | search:tool_search | 2569 | 111 | 15 ms | ok |
| two-source-report | gateway | 19 | describe:tool_describe | 2562 | 169 | 2 ms | ok |
| two-source-report | gateway | 20 | dispatch:tool_dispatch | 2580 | 100 | 4 ms | ok |
| two-source-report | coding | 1 | memory_list | 21741 | 247 | 4 ms | ok |
| two-source-report | coding | 2 | memory_get | 21739 | 127 | 2 ms | ok |
| two-source-report | coding | 3 | memory_get | 21739 | 129 | 1 ms | ok |
| two-source-report | coding | 4 | fs_write | 21780 | 27 | 3 ms | ok |
| two-source-report | coding | 5 | fs_read | 21731 | 242 | 3 ms | ok |
| two-source-report | coding | 6 | memory_set | 21761 | 212 | 4 ms | ok |
| two-source-report | coding | 7 | memory_get | 21738 | 146 | 2 ms | ok |
| two-source-report | coding | 8 | fs_list | 21731 | 100 | 2 ms | ok |
| two-source-report | full | 1 | memory_list | 208834 | 241 | 4 ms | ok |
| two-source-report | full | 2 | memory_get | 208832 | 126 | 2 ms | ok |
| two-source-report | full | 3 | memory_get | 208832 | 128 | 2 ms | ok |
| two-source-report | full | 4 | fs_write | 208873 | 26 | 3 ms | ok |
| two-source-report | full | 5 | fs_read | 208824 | 241 | 2 ms | ok |
| two-source-report | full | 6 | memory_set | 208854 | 208 | 5 ms | ok |
| two-source-report | full | 7 | memory_get | 208831 | 144 | 3 ms | ok |
| two-source-report | full | 8 | fs_list | 208824 | 99 | 2 ms | ok |
| consent-action | gateway | 1 | search:tool_search | 2567 | 104 | 14 ms | ok |
| consent-action | gateway | 2 | describe:tool_describe | 2562 | 207 | 2 ms | ok |
| consent-action | gateway | 3 | dispatch:tool_dispatch | 2598 | 201 | 7 ms | ok |
| consent-action | gateway | 4 | search:tool_search | 2568 | 108 | 15 ms | ok |
| consent-action | gateway | 5 | describe:tool_describe | 2562 | 101 | 2 ms | ok |
| consent-action | gateway | 6 | dispatch:tool_dispatch | 2588 | 135 | 3 ms | ok |
| consent-action | gateway | 7 | search:tool_search | 2568 | 107 | 14 ms | ok |
| consent-action | gateway | 8 | describe:tool_describe | 2562 | 169 | 2 ms | ok |
| consent-action | gateway | 9 | dispatch:tool_dispatch | 2589 | 169 | 5 ms | ok |
| consent-action | gateway | 10 | search:tool_search | 2568 | 105 | 14 ms | ok |
| consent-action | gateway | 11 | describe:tool_describe | 2562 | 99 | 1 ms | ok |
| consent-action | gateway | 12 | dispatch:tool_dispatch | 2588 | 184 | 6 ms | error |
| consent-action | gateway | 13 | dispatch:tool_dispatch | 2588 | 107 | 5 ms | error |
| consent-action | gateway | 14 | dispatch:tool_dispatch | 2588 | 30 | 6 ms | ok |
| consent-action | gateway | 15 | dispatch:tool_dispatch | 2588 | 81 | 4 ms | error |
| consent-action | gateway | 16 | dispatch:tool_dispatch | 2603 | 207 | 7 ms | ok |
| consent-action | gateway | 17 | dispatch:tool_dispatch | 2589 | 139 | 4 ms | ok |
| consent-action | coding | 1 | memory_set | 21748 | 199 | 4 ms | ok |
| consent-action | coding | 2 | memory_get | 21738 | 133 | 2 ms | ok |
| consent-action | coding | 3 | memory_list | 21740 | 169 | 3 ms | ok |
| consent-action | coding | 4 | memory_delete | 21738 | 184 | 2 ms | error |
| consent-action | coding | 5 | memory_delete | 21738 | 106 | 2 ms | error |
| consent-action | coding | 6 | memory_delete | 21738 | 30 | 3 ms | ok |
| consent-action | coding | 7 | memory_get | 21738 | 81 | 1 ms | error |
| consent-action | coding | 8 | memory_set | 21754 | 207 | 4 ms | ok |
| consent-action | coding | 9 | memory_get | 21739 | 139 | 2 ms | ok |
| consent-action | full | 1 | memory_set | 208841 | 195 | 6 ms | ok |
| consent-action | full | 2 | memory_get | 208831 | 131 | 2 ms | ok |
| consent-action | full | 3 | memory_list | 208833 | 166 | 4 ms | ok |
| consent-action | full | 4 | memory_delete | 208831 | 184 | 2 ms | error |
| consent-action | full | 5 | memory_delete | 208831 | 104 | 3 ms | error |
| consent-action | full | 6 | memory_delete | 208831 | 29 | 3 ms | ok |
| consent-action | full | 7 | memory_get | 208831 | 80 | 2 ms | error |
| consent-action | full | 8 | memory_set | 208847 | 203 | 4 ms | ok |
| consent-action | full | 9 | memory_get | 208832 | 137 | 2 ms | ok |

