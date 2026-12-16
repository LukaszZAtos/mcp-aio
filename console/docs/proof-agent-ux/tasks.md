# Task cost evaluation (R14)

Five realistic tasks, 6-12 steps each, run against the real server in three profiles. Tokens are measured with `gpt-tokenizer` (o200k_base) on exact MCP request and response bodies; calls, duplicate calls and duration come from the real session trace. The trace token fields are still `ceil(chars/4)` estimates and are not used.

| Task | Profile | Input tokens | Output tokens | Total tokens | Calls | Redundant | Time | Result |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | --- |
| Znajdź plik i popraw błąd | gateway | 46350 | 19103 | 65453 | 22 | 0 | 644 ms | ok |
| Znajdź plik i popraw błąd | coding | 148741 | 5773 | 154514 | 8 | 0 | 322 ms | ok |
| Znajdź plik i popraw błąd | full | 1314109 | 5759 | 1319868 | 8 | 0 | 455 ms | ok |
| Sprawdź stan instalacji i napraw | gateway | 46297 | 22675 | 68972 | 22 | 0 | 1051 ms | ok |
| Sprawdź stan instalacji i napraw | coding | 148689 | 12781 | 161470 | 8 | 0 | 658 ms | ok |
| Sprawdź stan instalacji i napraw | full | 1314060 | 12829 | 1326889 | 8 | 0 | 696 ms | ok |
| Uratuj pamięć i sprawdź jakość | gateway | 37965 | 13897 | 51862 | 18 | 0 | 188 ms | ok |
| Uratuj pamięć i sprawdź jakość | coding | 148761 | 5462 | 154223 | 8 | 0 | 43 ms | ok |
| Uratuj pamięć i sprawdź jakość | full | 1314131 | 6032 | 1320163 | 8 | 0 | 36 ms | ok |
| Przygotuj raport z dwóch źródeł | gateway | 42196 | 15862 | 58058 | 20 | 0 | 240 ms | ok |
| Przygotuj raport z dwóch źródeł | coding | 148792 | 4901 | 153693 | 8 | 0 | 41 ms | ok |
| Przygotuj raport z dwóch źródeł | full | 1314160 | 4859 | 1319019 | 8 | 0 | 38 ms | ok |
| Przejdź przez zgodę na akcję nieodwracalną | gateway | 35903 | 11527 | 47430 | 17 | 0 | 146 ms | ok |
| Przejdź przez zgodę na akcję nieodwracalną | coding | 167378 | 4311 | 171689 | 9 | 0 | 39 ms | ok |
| Przejdź przez zgodę na akcję nieodwracalną | full | 1478417 | 4285 | 1482702 | 9 | 0 | 40 ms | ok |

## Per-step measured tokens

| Task | Profile | Step | Tool | Input | Output | Time | OK |
| --- | --- | ---: | --- | ---: | ---: | ---: | --- |
| fix-bug | gateway | 1 | search:tool_search | 2104 | 1191 | 194 ms | ok |
| fix-bug | gateway | 2 | describe:tool_describe | 2097 | 916 | 17 ms | ok |
| fix-bug | gateway | 3 | dispatch:tool_dispatch | 2116 | 677 | 25 ms | ok |
| fix-bug | gateway | 4 | search:tool_search | 2105 | 1141 | 43 ms | ok |
| fix-bug | gateway | 5 | describe:tool_describe | 2098 | 1018 | 22 ms | ok |
| fix-bug | gateway | 6 | dispatch:tool_dispatch | 2116 | 541 | 22 ms | ok |
| fix-bug | gateway | 7 | search:tool_search | 2103 | 1135 | 34 ms | ok |
| fix-bug | gateway | 8 | describe:tool_describe | 2097 | 919 | 15 ms | ok |
| fix-bug | gateway | 9 | dispatch:tool_dispatch | 2112 | 580 | 12 ms | ok |
| fix-bug | gateway | 10 | search:tool_search | 2104 | 1219 | 30 ms | ok |
| fix-bug | gateway | 11 | describe:tool_describe | 2097 | 631 | 26 ms | ok |
| fix-bug | gateway | 12 | dispatch:tool_dispatch | 2108 | 421 | 21 ms | ok |
| fix-bug | gateway | 13 | search:tool_search | 2104 | 1123 | 29 ms | ok |
| fix-bug | gateway | 14 | describe:tool_describe | 2097 | 975 | 15 ms | ok |
| fix-bug | gateway | 15 | dispatch:tool_dispatch | 2128 | 307 | 15 ms | ok |
| fix-bug | gateway | 16 | dispatch:tool_dispatch | 2112 | 564 | 11 ms | ok |
| fix-bug | gateway | 17 | search:tool_search | 2104 | 1183 | 25 ms | ok |
| fix-bug | gateway | 18 | describe:tool_describe | 2097 | 1120 | 10 ms | ok |
| fix-bug | gateway | 19 | dispatch:tool_dispatch | 2114 | 762 | 264 ms | ok |
| fix-bug | gateway | 20 | search:tool_search | 2102 | 1235 | 30 ms | ok |
| fix-bug | gateway | 21 | describe:tool_describe | 2097 | 1009 | 9 ms | ok |
| fix-bug | gateway | 22 | dispatch:tool_dispatch | 2138 | 436 | 12 ms | ok |
| fix-bug | coding | 1 | fs_list | 18590 | 943 | 16 ms | ok |
| fix-bug | coding | 2 | fs_grep | 18591 | 739 | 14 ms | ok |
| fix-bug | coding | 3 | fs_read | 18587 | 793 | 13 ms | ok |
| fix-bug | coding | 4 | test_detect | 18583 | 510 | 12 ms | ok |
| fix-bug | coding | 5 | fs_edit | 18603 | 328 | 14 ms | ok |
| fix-bug | coding | 6 | fs_read | 18587 | 801 | 15 ms | ok |
| fix-bug | coding | 7 | test_run | 18588 | 1109 | 297 ms | ok |
| fix-bug | coding | 8 | memory_set | 18612 | 550 | 16 ms | ok |
| fix-bug | full | 1 | fs_list | 164261 | 957 | 15 ms | ok |
| fix-bug | full | 2 | fs_grep | 164262 | 739 | 17 ms | ok |
| fix-bug | full | 3 | fs_read | 164258 | 783 | 17 ms | ok |
| fix-bug | full | 4 | test_detect | 164254 | 508 | 13 ms | ok |
| fix-bug | full | 5 | fs_edit | 164274 | 326 | 39 ms | ok |
| fix-bug | full | 6 | fs_read | 164258 | 791 | 17 ms | ok |
| fix-bug | full | 7 | test_run | 164259 | 1109 | 409 ms | ok |
| fix-bug | full | 8 | memory_set | 164283 | 546 | 28 ms | ok |
| repair-install | gateway | 1 | search:tool_search | 2103 | 1281 | 52 ms | ok |
| repair-install | gateway | 2 | describe:tool_describe | 2098 | 501 | 15 ms | ok |
| repair-install | gateway | 3 | dispatch:tool_dispatch | 2101 | 5095 | 63 ms | ok |
| repair-install | gateway | 4 | search:tool_search | 2104 | 1397 | 33 ms | ok |
| repair-install | gateway | 5 | describe:tool_describe | 2097 | 513 | 17 ms | ok |
| repair-install | gateway | 6 | dispatch:tool_dispatch | 2100 | 789 | 452 ms | ok |
| repair-install | gateway | 7 | search:tool_search | 2104 | 1191 | 35 ms | ok |
| repair-install | gateway | 8 | describe:tool_describe | 2097 | 916 | 10 ms | ok |
| repair-install | gateway | 9 | dispatch:tool_dispatch | 2111 | 519 | 18 ms | ok |
| repair-install | gateway | 10 | search:tool_search | 2104 | 1139 | 34 ms | ok |
| repair-install | gateway | 11 | describe:tool_describe | 2097 | 794 | 18 ms | ok |
| repair-install | gateway | 12 | dispatch:tool_dispatch | 2121 | 306 | 26 ms | ok |
| repair-install | gateway | 13 | search:tool_search | 2103 | 1135 | 29 ms | ok |
| repair-install | gateway | 14 | describe:tool_describe | 2097 | 919 | 16 ms | ok |
| repair-install | gateway | 15 | dispatch:tool_dispatch | 2112 | 568 | 19 ms | ok |
| repair-install | gateway | 16 | dispatch:tool_dispatch | 2100 | 789 | 354 ms | ok |
| repair-install | gateway | 17 | search:tool_search | 2102 | 1235 | 36 ms | ok |
| repair-install | gateway | 18 | describe:tool_describe | 2097 | 1009 | 14 ms | ok |
| repair-install | gateway | 19 | dispatch:tool_dispatch | 2131 | 428 | 21 ms | ok |
| repair-install | gateway | 20 | search:tool_search | 2103 | 1099 | 30 ms | ok |
| repair-install | gateway | 21 | describe:tool_describe | 2097 | 624 | 15 ms | ok |
| repair-install | gateway | 22 | dispatch:tool_dispatch | 2118 | 428 | 15 ms | ok |
| repair-install | coding | 1 | env_overview | 18575 | 7667 | 63 ms | ok |
| repair-install | coding | 2 | env_check | 18574 | 1117 | 316 ms | ok |
| repair-install | coding | 3 | fs_list | 18585 | 728 | 15 ms | ok |
| repair-install | coding | 4 | fs_write | 18596 | 326 | 20 ms | ok |
| repair-install | coding | 5 | fs_read | 18587 | 758 | 15 ms | ok |
| repair-install | coding | 6 | env_check | 18574 | 1117 | 299 ms | ok |
| repair-install | coding | 7 | memory_set | 18605 | 534 | 17 ms | ok |
| repair-install | coding | 8 | memory_get | 18593 | 534 | 11 ms | ok |
| repair-install | full | 1 | env_overview | 164247 | 7721 | 37 ms | ok |
| repair-install | full | 2 | env_check | 164246 | 1117 | 337 ms | ok |
| repair-install | full | 3 | fs_list | 164256 | 718 | 23 ms | ok |
| repair-install | full | 4 | fs_write | 164267 | 324 | 19 ms | ok |
| repair-install | full | 5 | fs_read | 164258 | 772 | 10 ms | ok |
| repair-install | full | 6 | env_check | 164246 | 1117 | 347 ms | ok |
| repair-install | full | 7 | memory_set | 164276 | 530 | 20 ms | ok |
| repair-install | full | 8 | memory_get | 164264 | 530 | 11 ms | ok |
| rescue-memory | gateway | 1 | search:tool_search | 2103 | 1079 | 30 ms | ok |
| rescue-memory | gateway | 2 | describe:tool_describe | 2097 | 952 | 16 ms | ok |
| rescue-memory | gateway | 3 | dispatch:tool_dispatch | 2120 | 520 | 19 ms | ok |
| rescue-memory | gateway | 4 | search:tool_search | 2103 | 1099 | 28 ms | ok |
| rescue-memory | gateway | 5 | describe:tool_describe | 2097 | 624 | 14 ms | ok |
| rescue-memory | gateway | 6 | dispatch:tool_dispatch | 2118 | 444 | 12 ms | ok |
| rescue-memory | gateway | 7 | search:tool_search | 2102 | 1167 | 31 ms | ok |
| rescue-memory | gateway | 8 | describe:tool_describe | 2097 | 977 | 12 ms | ok |
| rescue-memory | gateway | 9 | dispatch:tool_dispatch | 2109 | 518 | 19 ms | ok |
| rescue-memory | gateway | 10 | search:tool_search | 2102 | 1235 | 31 ms | ok |
| rescue-memory | gateway | 11 | describe:tool_describe | 2097 | 1009 | 12 ms | ok |
| rescue-memory | gateway | 12 | dispatch:tool_dispatch | 2147 | 452 | 20 ms | ok |
| rescue-memory | gateway | 13 | dispatch:tool_dispatch | 2119 | 452 | 12 ms | ok |
| rescue-memory | gateway | 14 | dispatch:tool_dispatch | 2109 | 607 | 21 ms | ok |
| rescue-memory | gateway | 15 | dispatch:tool_dispatch | 2121 | 523 | 18 ms | ok |
| rescue-memory | gateway | 16 | search:tool_search | 2104 | 1139 | 41 ms | ok |
| rescue-memory | gateway | 17 | describe:tool_describe | 2097 | 794 | 11 ms | ok |
| rescue-memory | gateway | 18 | dispatch:tool_dispatch | 2123 | 306 | 12 ms | ok |
| rescue-memory | coding | 1 | memory_list | 18594 | 667 | 13 ms | ok |
| rescue-memory | coding | 2 | memory_get | 18593 | 556 | 8 ms | ok |
| rescue-memory | coding | 3 | memory_search | 18583 | 970 | 12 ms | ok |
| rescue-memory | coding | 4 | memory_set | 18621 | 572 | 14 ms | ok |
| rescue-memory | coding | 5 | memory_get | 18594 | 572 | 11 ms | ok |
| rescue-memory | coding | 6 | memory_search | 18583 | 1126 | 17 ms | ok |
| rescue-memory | coding | 7 | memory_list | 18595 | 673 | 17 ms | ok |
| rescue-memory | coding | 8 | fs_write | 18598 | 326 | 16 ms | ok |
| rescue-memory | full | 1 | memory_list | 164265 | 661 | 11 ms | ok |
| rescue-memory | full | 2 | memory_get | 164264 | 554 | 9 ms | ok |
| rescue-memory | full | 3 | memory_search | 164255 | 1270 | 14 ms | ok |
| rescue-memory | full | 4 | memory_set | 164292 | 568 | 10 ms | ok |
| rescue-memory | full | 5 | memory_get | 164265 | 568 | 9 ms | ok |
| rescue-memory | full | 6 | memory_search | 164255 | 1420 | 13 ms | ok |
| rescue-memory | full | 7 | memory_list | 164266 | 667 | 11 ms | ok |
| rescue-memory | full | 8 | fs_write | 164269 | 324 | 11 ms | ok |
| two-source-report | gateway | 1 | search:tool_search | 2103 | 1079 | 25 ms | ok |
| two-source-report | gateway | 2 | describe:tool_describe | 2097 | 952 | 12 ms | ok |
| two-source-report | gateway | 3 | dispatch:tool_dispatch | 2121 | 605 | 20 ms | ok |
| two-source-report | gateway | 4 | search:tool_search | 2103 | 1099 | 60 ms | ok |
| two-source-report | gateway | 5 | describe:tool_describe | 2097 | 624 | 14 ms | ok |
| two-source-report | gateway | 6 | dispatch:tool_dispatch | 2119 | 423 | 21 ms | ok |
| two-source-report | gateway | 7 | dispatch:tool_dispatch | 2119 | 425 | 17 ms | ok |
| two-source-report | gateway | 8 | search:tool_search | 2104 | 1139 | 28 ms | ok |
| two-source-report | gateway | 9 | describe:tool_describe | 2097 | 794 | 10 ms | ok |
| two-source-report | gateway | 10 | dispatch:tool_dispatch | 2155 | 304 | 13 ms | ok |
| two-source-report | gateway | 11 | search:tool_search | 2103 | 1135 | 29 ms | ok |
| two-source-report | gateway | 12 | describe:tool_describe | 2097 | 919 | 19 ms | ok |
| two-source-report | gateway | 13 | dispatch:tool_dispatch | 2110 | 582 | 21 ms | ok |
| two-source-report | gateway | 14 | search:tool_search | 2102 | 1235 | 29 ms | ok |
| two-source-report | gateway | 15 | describe:tool_describe | 2097 | 1009 | 17 ms | ok |
| two-source-report | gateway | 16 | dispatch:tool_dispatch | 2142 | 439 | 23 ms | ok |
| two-source-report | gateway | 17 | dispatch:tool_dispatch | 2117 | 439 | 21 ms | ok |
| two-source-report | gateway | 18 | search:tool_search | 2104 | 1191 | 31 ms | ok |
| two-source-report | gateway | 19 | describe:tool_describe | 2097 | 916 | 12 ms | ok |
| two-source-report | gateway | 20 | dispatch:tool_dispatch | 2112 | 553 | 21 ms | ok |
| two-source-report | coding | 1 | memory_list | 18595 | 818 | 19 ms | ok |
| two-source-report | coding | 2 | memory_get | 18594 | 524 | 10 ms | ok |
| two-source-report | coding | 3 | memory_get | 18594 | 528 | 13 ms | ok |
| two-source-report | coding | 4 | fs_write | 18630 | 322 | 20 ms | ok |
| two-source-report | coding | 5 | fs_read | 18585 | 838 | 8 ms | ok |
| two-source-report | coding | 6 | memory_set | 18616 | 556 | 10 ms | ok |
| two-source-report | coding | 7 | memory_get | 18592 | 556 | 8 ms | ok |
| two-source-report | coding | 8 | fs_list | 18586 | 759 | 10 ms | ok |
| two-source-report | full | 1 | memory_list | 164266 | 806 | 21 ms | ok |
| two-source-report | full | 2 | memory_get | 164265 | 522 | 10 ms | ok |
| two-source-report | full | 3 | memory_get | 164265 | 526 | 12 ms | ok |
| two-source-report | full | 4 | fs_write | 164301 | 320 | 18 ms | ok |
| two-source-report | full | 5 | fs_read | 164256 | 824 | 13 ms | ok |
| two-source-report | full | 6 | memory_set | 164287 | 552 | 12 ms | ok |
| two-source-report | full | 7 | memory_get | 164263 | 552 | 10 ms | ok |
| two-source-report | full | 8 | fs_list | 164257 | 757 | 17 ms | ok |
| consent-action | gateway | 1 | search:tool_search | 2102 | 1235 | 24 ms | ok |
| consent-action | gateway | 2 | describe:tool_describe | 2097 | 1009 | 16 ms | ok |
| consent-action | gateway | 3 | dispatch:tool_dispatch | 2129 | 425 | 14 ms | ok |
| consent-action | gateway | 4 | search:tool_search | 2103 | 1099 | 23 ms | ok |
| consent-action | gateway | 5 | describe:tool_describe | 2097 | 624 | 8 ms | ok |
| consent-action | gateway | 6 | dispatch:tool_dispatch | 2120 | 425 | 15 ms | ok |
| consent-action | gateway | 7 | search:tool_search | 2103 | 1079 | 27 ms | ok |
| consent-action | gateway | 8 | describe:tool_describe | 2097 | 952 | 11 ms | ok |
| consent-action | gateway | 9 | dispatch:tool_dispatch | 2122 | 526 | 17 ms | ok |
| consent-action | gateway | 10 | search:tool_search | 2103 | 1205 | 38 ms | ok |
| consent-action | gateway | 11 | describe:tool_describe | 2097 | 616 | 7 ms | ok |
| consent-action | gateway | 12 | dispatch:tool_dispatch | 2120 | 431 | 10 ms | error |
| consent-action | gateway | 13 | dispatch:tool_dispatch | 2120 | 375 | 14 ms | error |
| consent-action | gateway | 14 | dispatch:tool_dispatch | 2120 | 305 | 13 ms | ok |
| consent-action | gateway | 15 | dispatch:tool_dispatch | 2120 | 363 | 10 ms | error |
| consent-action | gateway | 16 | dispatch:tool_dispatch | 2133 | 429 | 12 ms | ok |
| consent-action | gateway | 17 | dispatch:tool_dispatch | 2120 | 429 | 11 ms | ok |
| consent-action | coding | 1 | memory_set | 18604 | 530 | 14 ms | ok |
| consent-action | coding | 2 | memory_get | 18595 | 530 | 9 ms | ok |
| consent-action | coding | 3 | memory_list | 18596 | 679 | 15 ms | ok |
| consent-action | coding | 4 | memory_delete | 18595 | 431 | 7 ms | error |
| consent-action | coding | 5 | memory_delete | 18595 | 373 | 11 ms | error |
| consent-action | coding | 6 | memory_delete | 18595 | 329 | 14 ms | ok |
| consent-action | coding | 7 | memory_get | 18595 | 363 | 10 ms | error |
| consent-action | coding | 8 | memory_set | 18608 | 538 | 12 ms | ok |
| consent-action | coding | 9 | memory_get | 18595 | 538 | 17 ms | ok |
| consent-action | full | 1 | memory_set | 164275 | 526 | 14 ms | ok |
| consent-action | full | 2 | memory_get | 164266 | 526 | 9 ms | ok |
| consent-action | full | 3 | memory_list | 164267 | 673 | 15 ms | ok |
| consent-action | full | 4 | memory_delete | 164266 | 431 | 7 ms | error |
| consent-action | full | 5 | memory_delete | 164266 | 372 | 15 ms | error |
| consent-action | full | 6 | memory_delete | 164266 | 327 | 16 ms | ok |
| consent-action | full | 7 | memory_get | 164266 | 362 | 8 ms | error |
| consent-action | full | 8 | memory_set | 164279 | 534 | 8 ms | ok |
| consent-action | full | 9 | memory_get | 164266 | 534 | 7 ms | ok |

