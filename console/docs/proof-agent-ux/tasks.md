# Task cost evaluation (R15)

Five realistic tasks, 6-12 steps each, run against the real server in three profiles. Every token number comes from the server trace: `tools/list` results are measured into custom trace events, and `tools/call` events measure arguments and response content with `tokensMeasured: true`. The tokenizer is `gpt-tokenizer` r50k_base (lazy-loaded lighter BPE route; version in `tasks.json`).

Compared with R14: R14 counted `o200k_base` in this script on raw JSON-RPC/HTTP bodies. R15 uses the lighter `r50k_base` in the server, takes the schema from the server `tools/list` trace, input from measured arguments (without the JSON-RPC envelope), and output from measured response content (without the HTTP/JSON-RPC envelope). Those three differences explain the change in every row.

R15 vs R14 average total tokens per task: gateway 58,355 → 59,883 (+2.6%); coding 159,118 → 182,326 (+14.6%); full 1,353,728 → 1,700,199 (+25.6%).

| Task | Profile | Input tokens | Output tokens | Total tokens | Calls | Redundant | Time | Result |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | --- |
| Znajdź plik i popraw błąd | gateway | 56607 | 8890 | 65497 | 22 | 0 | 4387 ms | ok |
| Znajdź plik i popraw błąd | coding | 173890 | 2103 | 175993 | 8 | 0 | 1183 ms | ok |
| Znajdź plik i popraw błąd | full | 1654618 | 2092 | 1656710 | 8 | 0 | 743 ms | ok |
| Sprawdź stan instalacji i napraw | gateway | 56548 | 17135 | 73683 | 22 | 0 | 9101 ms | ok |
| Sprawdź stan instalacji i napraw | coding | 173836 | 11639 | 185475 | 8 | 0 | 1601 ms | ok |
| Sprawdź stan instalacji i napraw | full | 1654567 | 11669 | 1666236 | 8 | 0 | 2687 ms | ok |
| Uratuj pamięć i sprawdź jakość | gateway | 46379 | 6650 | 53029 | 18 | 0 | 1245 ms | ok |
| Uratuj pamięć i sprawdź jakość | coding | 173935 | 2977 | 176912 | 8 | 0 | 464 ms | ok |
| Uratuj pamięć i sprawdź jakość | full | 1654665 | 3607 | 1658272 | 8 | 0 | 305 ms | ok |
| Przygotuj raport z dwóch źródeł | gateway | 51543 | 7097 | 58640 | 20 | 0 | 1149 ms | ok |
| Przygotuj raport z dwóch źródeł | coding | 173965 | 1870 | 175835 | 8 | 0 | 551 ms | ok |
| Przygotuj raport z dwóch źródeł | full | 1654693 | 1858 | 1656551 | 8 | 0 | 416 ms | ok |
| Przejdź przez zgodę na akcję nieodwracalną | gateway | 43847 | 4720 | 48567 | 17 | 0 | 540 ms | ok |
| Przejdź przez zgodę na akcję nieodwracalną | coding | 195680 | 1737 | 197417 | 9 | 0 | 176 ms | ok |
| Przejdź przez zgodę na akcję nieodwracalną | full | 1861499 | 1726 | 1863225 | 9 | 0 | 474 ms | ok |

## Per-step measured tokens

| Task | Profile | Step | Tool | Input | Output | Time | OK |
| --- | --- | ---: | --- | ---: | ---: | ---: | --- |
| fix-bug | gateway | 1 | search:tool_search | 2569 | 182 | 997 ms | ok |
| fix-bug | gateway | 2 | describe:tool_describe | 2562 | 738 | 56 ms | ok |
| fix-bug | gateway | 3 | dispatch:tool_dispatch | 2582 | 360 | 79 ms | ok |
| fix-bug | gateway | 4 | search:tool_search | 2570 | 179 | 192 ms | ok |
| fix-bug | gateway | 5 | describe:tool_describe | 2563 | 912 | 41 ms | ok |
| fix-bug | gateway | 6 | dispatch:tool_dispatch | 2583 | 170 | 153 ms | ok |
| fix-bug | gateway | 7 | search:tool_search | 2568 | 181 | 80 ms | ok |
| fix-bug | gateway | 8 | describe:tool_describe | 2562 | 867 | 5 ms | ok |
| fix-bug | gateway | 9 | dispatch:tool_dispatch | 2581 | 263 | 190 ms | ok |
| fix-bug | gateway | 10 | search:tool_search | 2570 | 225 | 135 ms | ok |
| fix-bug | gateway | 11 | describe:tool_describe | 2563 | 374 | 4 ms | ok |
| fix-bug | gateway | 12 | dispatch:tool_dispatch | 2577 | 254 | 74 ms | ok |
| fix-bug | gateway | 13 | search:tool_search | 2569 | 183 | 173 ms | ok |
| fix-bug | gateway | 14 | describe:tool_describe | 2562 | 800 | 8 ms | ok |
| fix-bug | gateway | 15 | dispatch:tool_dispatch | 2597 | 40 | 129 ms | ok |
| fix-bug | gateway | 16 | dispatch:tool_dispatch | 2581 | 276 | 265 ms | ok |
| fix-bug | gateway | 17 | search:tool_search | 2569 | 185 | 212 ms | ok |
| fix-bug | gateway | 18 | describe:tool_describe | 2562 | 944 | 17 ms | ok |
| fix-bug | gateway | 19 | dispatch:tool_dispatch | 2581 | 428 | 1124 ms | ok |
| fix-bug | gateway | 20 | search:tool_search | 2567 | 175 | 194 ms | ok |
| fix-bug | gateway | 21 | describe:tool_describe | 2562 | 854 | 84 ms | ok |
| fix-bug | gateway | 22 | dispatch:tool_dispatch | 2607 | 300 | 175 ms | ok |
| fix-bug | coding | 1 | fs_list | 21733 | 364 | 62 ms | ok |
| fix-bug | coding | 2 | fs_grep | 21732 | 171 | 28 ms | ok |
| fix-bug | coding | 3 | fs_read | 21731 | 263 | 40 ms | ok |
| fix-bug | coding | 4 | test_detect | 21726 | 259 | 51 ms | ok |
| fix-bug | coding | 5 | fs_edit | 21747 | 40 | 128 ms | ok |
| fix-bug | coding | 6 | fs_read | 21731 | 282 | 83 ms | ok |
| fix-bug | coding | 7 | test_run | 21732 | 424 | 775 ms | ok |
| fix-bug | coding | 8 | memory_set | 21758 | 300 | 16 ms | ok |
| fix-bug | full | 1 | fs_list | 206824 | 365 | 41 ms | ok |
| fix-bug | full | 2 | fs_grep | 206823 | 174 | 20 ms | ok |
| fix-bug | full | 3 | fs_read | 206822 | 260 | 62 ms | ok |
| fix-bug | full | 4 | test_detect | 206817 | 258 | 5 ms | ok |
| fix-bug | full | 5 | fs_edit | 206838 | 39 | 46 ms | ok |
| fix-bug | full | 6 | fs_read | 206822 | 276 | 5 ms | ok |
| fix-bug | full | 7 | test_run | 206823 | 424 | 557 ms | ok |
| fix-bug | full | 8 | memory_set | 206849 | 296 | 7 ms | ok |
| repair-install | gateway | 1 | search:tool_search | 2568 | 180 | 153 ms | ok |
| repair-install | gateway | 2 | describe:tool_describe | 2563 | 200 | 12 ms | ok |
| repair-install | gateway | 3 | dispatch:tool_dispatch | 2566 | 9260 | 6578 ms | ok |
| repair-install | gateway | 4 | search:tool_search | 2569 | 365 | 87 ms | ok |
| repair-install | gateway | 5 | describe:tool_describe | 2562 | 478 | 6 ms | ok |
| repair-install | gateway | 6 | dispatch:tool_dispatch | 2565 | 700 | 630 ms | ok |
| repair-install | gateway | 7 | search:tool_search | 2569 | 182 | 82 ms | ok |
| repair-install | gateway | 8 | describe:tool_describe | 2562 | 738 | 73 ms | ok |
| repair-install | gateway | 9 | dispatch:tool_dispatch | 2578 | 126 | 60 ms | ok |
| repair-install | gateway | 10 | search:tool_search | 2569 | 230 | 59 ms | ok |
| repair-install | gateway | 11 | describe:tool_describe | 2562 | 564 | 16 ms | ok |
| repair-install | gateway | 12 | dispatch:tool_dispatch | 2593 | 40 | 129 ms | ok |
| repair-install | gateway | 13 | search:tool_search | 2568 | 181 | 132 ms | ok |
| repair-install | gateway | 14 | describe:tool_describe | 2562 | 867 | 101 ms | ok |
| repair-install | gateway | 15 | dispatch:tool_dispatch | 2582 | 267 | 91 ms | ok |
| repair-install | gateway | 16 | dispatch:tool_dispatch | 2565 | 700 | 395 ms | ok |
| repair-install | gateway | 17 | search:tool_search | 2567 | 175 | 64 ms | ok |
| repair-install | gateway | 18 | describe:tool_describe | 2562 | 854 | 72 ms | ok |
| repair-install | gateway | 19 | dispatch:tool_dispatch | 2599 | 292 | 18 ms | ok |
| repair-install | gateway | 20 | search:tool_search | 2568 | 179 | 153 ms | ok |
| repair-install | gateway | 21 | describe:tool_describe | 2562 | 345 | 149 ms | ok |
| repair-install | gateway | 22 | dispatch:tool_dispatch | 2587 | 212 | 41 ms | ok |
| repair-install | coding | 1 | env_overview | 21715 | 9300 | 474 ms | ok |
| repair-install | coding | 2 | env_check | 21715 | 700 | 612 ms | ok |
| repair-install | coding | 3 | fs_list | 21729 | 128 | 7 ms | ok |
| repair-install | coding | 4 | fs_write | 21743 | 40 | 61 ms | ok |
| repair-install | coding | 5 | fs_read | 21732 | 267 | 19 ms | ok |
| repair-install | coding | 6 | env_check | 21715 | 700 | 388 ms | ok |
| repair-install | coding | 7 | memory_set | 21750 | 292 | 18 ms | ok |
| repair-install | coding | 8 | memory_get | 21737 | 212 | 22 ms | ok |
| repair-install | full | 1 | env_overview | 206807 | 9339 | 1418 ms | ok |
| repair-install | full | 2 | env_check | 206807 | 700 | 572 ms | ok |
| repair-install | full | 3 | fs_list | 206820 | 125 | 9 ms | ok |
| repair-install | full | 4 | fs_write | 206834 | 39 | 49 ms | ok |
| repair-install | full | 5 | fs_read | 206823 | 268 | 15 ms | ok |
| repair-install | full | 6 | env_check | 206807 | 700 | 570 ms | ok |
| repair-install | full | 7 | memory_set | 206841 | 288 | 43 ms | ok |
| repair-install | full | 8 | memory_get | 206828 | 210 | 11 ms | ok |
| rescue-memory | gateway | 1 | search:tool_search | 2568 | 178 | 66 ms | ok |
| rescue-memory | gateway | 2 | describe:tool_describe | 2562 | 729 | 43 ms | ok |
| rescue-memory | gateway | 3 | dispatch:tool_dispatch | 2590 | 299 | 118 ms | ok |
| rescue-memory | gateway | 4 | search:tool_search | 2568 | 179 | 116 ms | ok |
| rescue-memory | gateway | 5 | describe:tool_describe | 2562 | 345 | 7 ms | ok |
| rescue-memory | gateway | 6 | dispatch:tool_dispatch | 2590 | 238 | 26 ms | ok |
| rescue-memory | gateway | 7 | search:tool_search | 2567 | 172 | 169 ms | ok |
| rescue-memory | gateway | 8 | describe:tool_describe | 2562 | 903 | 30 ms | ok |
| rescue-memory | gateway | 9 | dispatch:tool_dispatch | 2574 | 343 | 60 ms | ok |
| rescue-memory | gateway | 10 | search:tool_search | 2567 | 175 | 89 ms | ok |
| rescue-memory | gateway | 11 | describe:tool_describe | 2562 | 854 | 11 ms | ok |
| rescue-memory | gateway | 12 | dispatch:tool_dispatch | 2621 | 339 | 30 ms | ok |
| rescue-memory | gateway | 13 | dispatch:tool_dispatch | 2591 | 251 | 138 ms | ok |
| rescue-memory | gateway | 14 | dispatch:tool_dispatch | 2576 | 508 | 216 ms | ok |
| rescue-memory | gateway | 15 | dispatch:tool_dispatch | 2591 | 302 | 16 ms | ok |
| rescue-memory | gateway | 16 | search:tool_search | 2569 | 230 | 84 ms | ok |
| rescue-memory | gateway | 17 | describe:tool_describe | 2562 | 564 | 5 ms | ok |
| rescue-memory | gateway | 18 | dispatch:tool_dispatch | 2597 | 41 | 21 ms | ok |
| rescue-memory | coding | 1 | memory_list | 21741 | 299 | 7 ms | ok |
| rescue-memory | coding | 2 | memory_get | 21740 | 240 | 16 ms | ok |
| rescue-memory | coding | 3 | memory_search | 21725 | 670 | 20 ms | ok |
| rescue-memory | coding | 4 | memory_set | 21772 | 339 | 28 ms | ok |
| rescue-memory | coding | 5 | memory_get | 21741 | 251 | 38 ms | ok |
| rescue-memory | coding | 6 | memory_search | 21727 | 835 | 219 ms | ok |
| rescue-memory | coding | 7 | memory_list | 21742 | 302 | 22 ms | ok |
| rescue-memory | coding | 8 | fs_write | 21747 | 41 | 114 ms | ok |
| rescue-memory | full | 1 | memory_list | 206832 | 296 | 32 ms | ok |
| rescue-memory | full | 2 | memory_get | 206831 | 238 | 30 ms | ok |
| rescue-memory | full | 3 | memory_search | 206817 | 994 | 86 ms | ok |
| rescue-memory | full | 4 | memory_set | 206863 | 335 | 117 ms | ok |
| rescue-memory | full | 5 | memory_get | 206832 | 249 | 7 ms | ok |
| rescue-memory | full | 6 | memory_search | 206819 | 1156 | 16 ms | ok |
| rescue-memory | full | 7 | memory_list | 206833 | 299 | 13 ms | ok |
| rescue-memory | full | 8 | fs_write | 206838 | 40 | 4 ms | ok |
| two-source-report | gateway | 1 | search:tool_search | 2568 | 178 | 104 ms | ok |
| two-source-report | gateway | 2 | describe:tool_describe | 2562 | 729 | 46 ms | ok |
| two-source-report | gateway | 3 | dispatch:tool_dispatch | 2591 | 411 | 69 ms | ok |
| two-source-report | gateway | 4 | search:tool_search | 2568 | 179 | 103 ms | ok |
| two-source-report | gateway | 5 | describe:tool_describe | 2562 | 345 | 26 ms | ok |
| two-source-report | gateway | 6 | dispatch:tool_dispatch | 2590 | 205 | 11 ms | ok |
| two-source-report | gateway | 7 | dispatch:tool_dispatch | 2590 | 207 | 18 ms | ok |
| two-source-report | gateway | 8 | search:tool_search | 2569 | 230 | 298 ms | ok |
| two-source-report | gateway | 9 | describe:tool_describe | 2562 | 564 | 11 ms | ok |
| two-source-report | gateway | 10 | dispatch:tool_dispatch | 2630 | 39 | 27 ms | ok |
| two-source-report | gateway | 11 | search:tool_search | 2568 | 181 | 33 ms | ok |
| two-source-report | gateway | 12 | describe:tool_describe | 2562 | 867 | 8 ms | ok |
| two-source-report | gateway | 13 | dispatch:tool_dispatch | 2581 | 302 | 12 ms | ok |
| two-source-report | gateway | 14 | search:tool_search | 2567 | 175 | 101 ms | ok |
| two-source-report | gateway | 15 | describe:tool_describe | 2562 | 854 | 35 ms | ok |
| two-source-report | gateway | 16 | dispatch:tool_dispatch | 2611 | 310 | 104 ms | ok |
| two-source-report | gateway | 17 | dispatch:tool_dispatch | 2589 | 226 | 8 ms | ok |
| two-source-report | gateway | 18 | search:tool_search | 2569 | 182 | 61 ms | ok |
| two-source-report | gateway | 19 | describe:tool_describe | 2562 | 738 | 7 ms | ok |
| two-source-report | gateway | 20 | dispatch:tool_dispatch | 2580 | 175 | 67 ms | ok |
| two-source-report | coding | 1 | memory_list | 21742 | 411 | 142 ms | ok |
| two-source-report | coding | 2 | memory_get | 21740 | 205 | 142 ms | ok |
| two-source-report | coding | 3 | memory_get | 21740 | 207 | 11 ms | ok |
| two-source-report | coding | 4 | fs_write | 21780 | 39 | 8 ms | ok |
| two-source-report | coding | 5 | fs_read | 21731 | 297 | 132 ms | ok |
| two-source-report | coding | 6 | memory_set | 21762 | 310 | 16 ms | ok |
| two-source-report | coding | 7 | memory_get | 21739 | 226 | 16 ms | ok |
| two-source-report | coding | 8 | fs_list | 21731 | 175 | 84 ms | ok |
| two-source-report | full | 1 | memory_list | 206833 | 405 | 25 ms | ok |
| two-source-report | full | 2 | memory_get | 206831 | 204 | 43 ms | ok |
| two-source-report | full | 3 | memory_get | 206831 | 207 | 57 ms | ok |
| two-source-report | full | 4 | fs_write | 206871 | 38 | 8 ms | ok |
| two-source-report | full | 5 | fs_read | 206822 | 296 | 199 ms | ok |
| two-source-report | full | 6 | memory_set | 206853 | 308 | 60 ms | ok |
| two-source-report | full | 7 | memory_get | 206830 | 226 | 14 ms | ok |
| two-source-report | full | 8 | fs_list | 206822 | 174 | 10 ms | ok |
| consent-action | gateway | 1 | search:tool_search | 2567 | 175 | 58 ms | ok |
| consent-action | gateway | 2 | describe:tool_describe | 2562 | 854 | 10 ms | ok |
| consent-action | gateway | 3 | dispatch:tool_dispatch | 2599 | 297 | 27 ms | ok |
| consent-action | gateway | 4 | search:tool_search | 2568 | 179 | 37 ms | ok |
| consent-action | gateway | 5 | describe:tool_describe | 2562 | 345 | 4 ms | ok |
| consent-action | gateway | 6 | dispatch:tool_dispatch | 2589 | 213 | 7 ms | ok |
| consent-action | gateway | 7 | search:tool_search | 2568 | 178 | 58 ms | ok |
| consent-action | gateway | 8 | describe:tool_describe | 2562 | 729 | 8 ms | ok |
| consent-action | gateway | 9 | dispatch:tool_dispatch | 2590 | 296 | 46 ms | ok |
| consent-action | gateway | 10 | search:tool_search | 2568 | 176 | 35 ms | ok |
| consent-action | gateway | 11 | describe:tool_describe | 2562 | 343 | 131 ms | ok |
| consent-action | gateway | 12 | dispatch:tool_dispatch | 2589 | 169 | 32 ms | error |
| consent-action | gateway | 13 | dispatch:tool_dispatch | 2589 | 105 | 41 ms | error |
| consent-action | gateway | 14 | dispatch:tool_dispatch | 2589 | 39 | 19 ms | ok |
| consent-action | gateway | 15 | dispatch:tool_dispatch | 2589 | 98 | 10 ms | error |
| consent-action | gateway | 16 | dispatch:tool_dispatch | 2604 | 305 | 11 ms | ok |
| consent-action | gateway | 17 | dispatch:tool_dispatch | 2590 | 219 | 6 ms | ok |
| consent-action | coding | 1 | memory_set | 21749 | 297 | 62 ms | ok |
| consent-action | coding | 2 | memory_get | 21739 | 213 | 28 ms | ok |
| consent-action | coding | 3 | memory_list | 21741 | 296 | 7 ms | ok |
| consent-action | coding | 4 | memory_delete | 21739 | 169 | 5 ms | error |
| consent-action | coding | 5 | memory_delete | 21739 | 101 | 13 ms | error |
| consent-action | coding | 6 | memory_delete | 21739 | 39 | 11 ms | ok |
| consent-action | coding | 7 | memory_get | 21739 | 98 | 18 ms | error |
| consent-action | coding | 8 | memory_set | 21755 | 305 | 27 ms | ok |
| consent-action | coding | 9 | memory_get | 21740 | 219 | 5 ms | ok |
| consent-action | full | 1 | memory_set | 206840 | 295 | 18 ms | ok |
| consent-action | full | 2 | memory_get | 206830 | 213 | 7 ms | ok |
| consent-action | full | 3 | memory_list | 206832 | 293 | 9 ms | ok |
| consent-action | full | 4 | memory_delete | 206830 | 169 | 29 ms | error |
| consent-action | full | 5 | memory_delete | 206830 | 103 | 5 ms | error |
| consent-action | full | 6 | memory_delete | 206830 | 38 | 127 ms | ok |
| consent-action | full | 7 | memory_get | 206830 | 97 | 17 ms | error |
| consent-action | full | 8 | memory_set | 206846 | 301 | 243 ms | ok |
| consent-action | full | 9 | memory_get | 206831 | 217 | 19 ms | ok |

