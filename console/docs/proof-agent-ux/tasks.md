# Task cost evaluation (R15)

Five realistic tasks, 6-12 steps each, run against the real server in three profiles. Every token number comes from the server trace: `tools/list` results are measured into custom trace events, and `tools/call` events measure arguments and response content with `tokensMeasured: true`. The tokenizer is `gpt-tokenizer` r50k_base (lazy-loaded lighter BPE route; version in `tasks.json`).

Compared with R14: R14 counted `o200k_base` in this script on raw JSON-RPC/HTTP bodies. R15 uses the lighter `r50k_base` in the server, takes the schema from the server `tools/list` trace, input from measured arguments (without the JSON-RPC envelope), and output from measured response content (without the HTTP/JSON-RPC envelope). Those three differences explain the change in every row.

R15 vs R14 average total tokens per task: gateway 58,355 → 62,012 (+6.3%); coding 159,118 → 173,554 (+9.1%); full 1,353,728 → 1,562,317 (+15.4%).

| Task | Profile | Input tokens | Output tokens | Total tokens | Calls | Redundant | Time | Result |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | --- |
| Znajdź plik i popraw błąd | gateway | 56144 | 12496 | 68640 | 22 | 0 | 620 ms | ok |
| Znajdź plik i popraw błąd | coding | 165513 | 2359 | 167872 | 8 | 0 | 219 ms | ok |
| Znajdź plik i popraw błąd | full | 1520313 | 2339 | 1522652 | 8 | 0 | 221 ms | ok |
| Sprawdź stan instalacji i napraw | gateway | 56084 | 19657 | 75741 | 22 | 0 | 472 ms | ok |
| Sprawdź stan instalacji i napraw | coding | 165458 | 11234 | 176692 | 8 | 0 | 224 ms | ok |
| Sprawdź stan instalacji i napraw | full | 1520261 | 11280 | 1531541 | 8 | 0 | 336 ms | ok |
| Uratuj pamięć i sprawdź jakość | gateway | 45996 | 8770 | 54766 | 18 | 0 | 177 ms | ok |
| Uratuj pamięć i sprawdź jakość | coding | 165554 | 2493 | 168047 | 8 | 0 | 34 ms | ok |
| Uratuj pamięć i sprawdź jakość | full | 1520356 | 2955 | 1523311 | 8 | 0 | 26 ms | ok |
| Przygotuj raport z dwóch źródeł | gateway | 51118 | 9923 | 61041 | 20 | 0 | 214 ms | ok |
| Przygotuj raport z dwóch źródeł | coding | 165584 | 1852 | 167436 | 8 | 0 | 29 ms | ok |
| Przygotuj raport z dwóch źródeł | full | 1520384 | 1840 | 1522224 | 8 | 0 | 25 ms | ok |
| Przejdź przez zgodę na akcję nieodwracalną | gateway | 43481 | 6391 | 49872 | 17 | 0 | 143 ms | ok |
| Przejdź przez zgodę na akcję nieodwracalną | coding | 186248 | 1473 | 187721 | 9 | 0 | 65 ms | ok |
| Przejdź przez zgodę na akcję nieodwracalną | full | 1710398 | 1459 | 1711857 | 9 | 0 | 41 ms | ok |

## Per-step measured tokens

| Task | Profile | Step | Tool | Input | Output | Time | OK |
| --- | --- | ---: | --- | ---: | ---: | ---: | --- |
| fix-bug | gateway | 1 | search:tool_search | 2548 | 605 | 197 ms | ok |
| fix-bug | gateway | 2 | describe:tool_describe | 2541 | 835 | 4 ms | ok |
| fix-bug | gateway | 3 | dispatch:tool_dispatch | 2561 | 501 | 9 ms | ok |
| fix-bug | gateway | 4 | search:tool_search | 2549 | 616 | 36 ms | ok |
| fix-bug | gateway | 5 | describe:tool_describe | 2542 | 1008 | 3 ms | ok |
| fix-bug | gateway | 6 | dispatch:tool_dispatch | 2562 | 304 | 9 ms | ok |
| fix-bug | gateway | 7 | search:tool_search | 2547 | 588 | 23 ms | ok |
| fix-bug | gateway | 8 | describe:tool_describe | 2541 | 790 | 2 ms | ok |
| fix-bug | gateway | 9 | dispatch:tool_dispatch | 2560 | 328 | 7 ms | ok |
| fix-bug | gateway | 10 | search:tool_search | 2549 | 621 | 26 ms | ok |
| fix-bug | gateway | 11 | describe:tool_describe | 2542 | 401 | 2 ms | ok |
| fix-bug | gateway | 12 | dispatch:tool_dispatch | 2556 | 162 | 7 ms | ok |
| fix-bug | gateway | 13 | search:tool_search | 2548 | 599 | 31 ms | ok |
| fix-bug | gateway | 14 | describe:tool_describe | 2541 | 901 | 2 ms | ok |
| fix-bug | gateway | 15 | dispatch:tool_dispatch | 2576 | 40 | 9 ms | ok |
| fix-bug | gateway | 16 | dispatch:tool_dispatch | 2560 | 314 | 4 ms | ok |
| fix-bug | gateway | 17 | search:tool_search | 2548 | 624 | 24 ms | ok |
| fix-bug | gateway | 18 | describe:tool_describe | 2541 | 1017 | 2 ms | ok |
| fix-bug | gateway | 19 | dispatch:tool_dispatch | 2560 | 505 | 178 ms | ok |
| fix-bug | gateway | 20 | search:tool_search | 2546 | 603 | 37 ms | ok |
| fix-bug | gateway | 21 | describe:tool_describe | 2541 | 944 | 2 ms | ok |
| fix-bug | gateway | 22 | dispatch:tool_dispatch | 2585 | 190 | 6 ms | ok |
| fix-bug | coding | 1 | fs_list | 20686 | 509 | 3 ms | ok |
| fix-bug | coding | 2 | fs_grep | 20685 | 305 | 4 ms | ok |
| fix-bug | coding | 3 | fs_read | 20684 | 317 | 4 ms | ok |
| fix-bug | coding | 4 | test_detect | 20679 | 162 | 15 ms | ok |
| fix-bug | coding | 5 | fs_edit | 20700 | 40 | 5 ms | ok |
| fix-bug | coding | 6 | fs_read | 20684 | 324 | 2 ms | ok |
| fix-bug | coding | 7 | test_run | 20685 | 512 | 182 ms | ok |
| fix-bug | coding | 8 | memory_set | 20710 | 190 | 4 ms | ok |
| fix-bug | full | 1 | fs_list | 190036 | 512 | 2 ms | ok |
| fix-bug | full | 2 | fs_grep | 190035 | 304 | 7 ms | ok |
| fix-bug | full | 3 | fs_read | 190034 | 313 | 3 ms | ok |
| fix-bug | full | 4 | test_detect | 190029 | 161 | 8 ms | ok |
| fix-bug | full | 5 | fs_edit | 190050 | 39 | 8 ms | ok |
| fix-bug | full | 6 | fs_read | 190034 | 315 | 4 ms | ok |
| fix-bug | full | 7 | test_run | 190035 | 507 | 182 ms | ok |
| fix-bug | full | 8 | memory_set | 190060 | 188 | 7 ms | ok |
| repair-install | gateway | 1 | search:tool_search | 2547 | 665 | 24 ms | ok |
| repair-install | gateway | 2 | describe:tool_describe | 2542 | 221 | 4 ms | ok |
| repair-install | gateway | 3 | dispatch:tool_dispatch | 2545 | 8838 | 16 ms | ok |
| repair-install | gateway | 4 | search:tool_search | 2548 | 714 | 39 ms | ok |
| repair-install | gateway | 5 | describe:tool_describe | 2541 | 226 | 2 ms | ok |
| repair-install | gateway | 6 | dispatch:tool_dispatch | 2544 | 689 | 128 ms | ok |
| repair-install | gateway | 7 | search:tool_search | 2548 | 605 | 21 ms | ok |
| repair-install | gateway | 8 | describe:tool_describe | 2541 | 835 | 1 ms | ok |
| repair-install | gateway | 9 | dispatch:tool_dispatch | 2557 | 273 | 5 ms | ok |
| repair-install | gateway | 10 | search:tool_search | 2548 | 629 | 28 ms | ok |
| repair-install | gateway | 11 | describe:tool_describe | 2541 | 667 | 2 ms | ok |
| repair-install | gateway | 12 | dispatch:tool_dispatch | 2572 | 40 | 6 ms | ok |
| repair-install | gateway | 13 | search:tool_search | 2547 | 589 | 16 ms | ok |
| repair-install | gateway | 14 | describe:tool_describe | 2541 | 790 | 2 ms | ok |
| repair-install | gateway | 15 | dispatch:tool_dispatch | 2561 | 321 | 3 ms | ok |
| repair-install | gateway | 16 | dispatch:tool_dispatch | 2544 | 689 | 118 ms | ok |
| repair-install | gateway | 17 | search:tool_search | 2546 | 589 | 26 ms | ok |
| repair-install | gateway | 18 | describe:tool_describe | 2541 | 944 | 2 ms | ok |
| repair-install | gateway | 19 | dispatch:tool_dispatch | 2577 | 182 | 4 ms | ok |
| repair-install | gateway | 20 | search:tool_search | 2547 | 575 | 20 ms | ok |
| repair-install | gateway | 21 | describe:tool_describe | 2541 | 394 | 2 ms | ok |
| repair-install | gateway | 22 | dispatch:tool_dispatch | 2565 | 182 | 3 ms | ok |
| repair-install | coding | 1 | env_overview | 20668 | 8877 | 11 ms | ok |
| repair-install | coding | 2 | env_check | 20668 | 689 | 96 ms | ok |
| repair-install | coding | 3 | fs_list | 20682 | 277 | 2 ms | ok |
| repair-install | coding | 4 | fs_write | 20696 | 40 | 3 ms | ok |
| repair-install | coding | 5 | fs_read | 20685 | 298 | 2 ms | ok |
| repair-install | coding | 6 | env_check | 20668 | 689 | 101 ms | ok |
| repair-install | coding | 7 | memory_set | 20702 | 182 | 3 ms | ok |
| repair-install | coding | 8 | memory_get | 20689 | 182 | 6 ms | ok |
| repair-install | full | 1 | env_overview | 190019 | 8915 | 17 ms | ok |
| repair-install | full | 2 | env_check | 190019 | 689 | 161 ms | ok |
| repair-install | full | 3 | fs_list | 190032 | 273 | 3 ms | ok |
| repair-install | full | 4 | fs_write | 190046 | 39 | 6 ms | ok |
| repair-install | full | 5 | fs_read | 190035 | 311 | 5 ms | ok |
| repair-install | full | 6 | env_check | 190019 | 689 | 140 ms | ok |
| repair-install | full | 7 | memory_set | 190052 | 182 | 2 ms | ok |
| repair-install | full | 8 | memory_get | 190039 | 182 | 2 ms | ok |
| rescue-memory | gateway | 1 | search:tool_search | 2547 | 575 | 29 ms | ok |
| rescue-memory | gateway | 2 | describe:tool_describe | 2541 | 875 | 2 ms | ok |
| rescue-memory | gateway | 3 | dispatch:tool_dispatch | 2568 | 296 | 6 ms | ok |
| rescue-memory | gateway | 4 | search:tool_search | 2547 | 578 | 15 ms | ok |
| rescue-memory | gateway | 5 | describe:tool_describe | 2541 | 394 | 2 ms | ok |
| rescue-memory | gateway | 6 | dispatch:tool_dispatch | 2568 | 212 | 3 ms | ok |
| rescue-memory | gateway | 7 | search:tool_search | 2546 | 572 | 16 ms | ok |
| rescue-memory | gateway | 8 | describe:tool_describe | 2541 | 920 | 2 ms | ok |
| rescue-memory | gateway | 9 | dispatch:tool_dispatch | 2553 | 300 | 6 ms | ok |
| rescue-memory | gateway | 10 | search:tool_search | 2546 | 603 | 24 ms | ok |
| rescue-memory | gateway | 11 | describe:tool_describe | 2541 | 944 | 2 ms | ok |
| rescue-memory | gateway | 12 | dispatch:tool_dispatch | 2599 | 221 | 4 ms | ok |
| rescue-memory | gateway | 13 | dispatch:tool_dispatch | 2569 | 221 | 3 ms | ok |
| rescue-memory | gateway | 14 | dispatch:tool_dispatch | 2555 | 422 | 5 ms | ok |
| rescue-memory | gateway | 15 | dispatch:tool_dispatch | 2569 | 299 | 6 ms | ok |
| rescue-memory | gateway | 16 | search:tool_search | 2548 | 630 | 45 ms | ok |
| rescue-memory | gateway | 17 | describe:tool_describe | 2541 | 667 | 2 ms | ok |
| rescue-memory | gateway | 18 | dispatch:tool_dispatch | 2576 | 41 | 5 ms | ok |
| rescue-memory | coding | 1 | memory_list | 20693 | 296 | 6 ms | ok |
| rescue-memory | coding | 2 | memory_get | 20692 | 211 | 3 ms | ok |
| rescue-memory | coding | 3 | memory_search | 20678 | 541 | 4 ms | ok |
| rescue-memory | coding | 4 | memory_set | 20724 | 221 | 4 ms | ok |
| rescue-memory | coding | 5 | memory_get | 20693 | 221 | 3 ms | ok |
| rescue-memory | coding | 6 | memory_search | 20680 | 663 | 5 ms | ok |
| rescue-memory | coding | 7 | memory_list | 20694 | 299 | 5 ms | ok |
| rescue-memory | coding | 8 | fs_write | 20700 | 41 | 4 ms | ok |
| rescue-memory | full | 1 | memory_list | 190043 | 293 | 3 ms | ok |
| rescue-memory | full | 2 | memory_get | 190042 | 211 | 1 ms | ok |
| rescue-memory | full | 3 | memory_search | 190029 | 779 | 3 ms | ok |
| rescue-memory | full | 4 | memory_set | 190074 | 219 | 2 ms | ok |
| rescue-memory | full | 5 | memory_get | 190043 | 219 | 2 ms | ok |
| rescue-memory | full | 6 | memory_search | 190031 | 898 | 3 ms | ok |
| rescue-memory | full | 7 | memory_list | 190044 | 296 | 7 ms | ok |
| rescue-memory | full | 8 | fs_write | 190050 | 40 | 5 ms | ok |
| two-source-report | gateway | 1 | search:tool_search | 2547 | 575 | 20 ms | ok |
| two-source-report | gateway | 2 | describe:tool_describe | 2541 | 875 | 3 ms | ok |
| two-source-report | gateway | 3 | dispatch:tool_dispatch | 2569 | 405 | 6 ms | ok |
| two-source-report | gateway | 4 | search:tool_search | 2547 | 577 | 28 ms | ok |
| two-source-report | gateway | 5 | describe:tool_describe | 2541 | 394 | 1 ms | ok |
| two-source-report | gateway | 6 | dispatch:tool_dispatch | 2568 | 176 | 3 ms | ok |
| two-source-report | gateway | 7 | dispatch:tool_dispatch | 2568 | 179 | 3 ms | ok |
| two-source-report | gateway | 8 | search:tool_search | 2548 | 629 | 23 ms | ok |
| two-source-report | gateway | 9 | describe:tool_describe | 2541 | 667 | 3 ms | ok |
| two-source-report | gateway | 10 | dispatch:tool_dispatch | 2609 | 39 | 8 ms | ok |
| two-source-report | gateway | 11 | search:tool_search | 2547 | 588 | 15 ms | ok |
| two-source-report | gateway | 12 | describe:tool_describe | 2541 | 790 | 2 ms | ok |
| two-source-report | gateway | 13 | dispatch:tool_dispatch | 2560 | 335 | 18 ms | ok |
| two-source-report | gateway | 14 | search:tool_search | 2546 | 594 | 25 ms | ok |
| two-source-report | gateway | 15 | describe:tool_describe | 2541 | 944 | 3 ms | ok |
| two-source-report | gateway | 16 | dispatch:tool_dispatch | 2589 | 198 | 4 ms | ok |
| two-source-report | gateway | 17 | dispatch:tool_dispatch | 2567 | 198 | 5 ms | ok |
| two-source-report | gateway | 18 | search:tool_search | 2548 | 604 | 36 ms | ok |
| two-source-report | gateway | 19 | describe:tool_describe | 2541 | 835 | 3 ms | ok |
| two-source-report | gateway | 20 | dispatch:tool_dispatch | 2559 | 321 | 5 ms | ok |
| two-source-report | coding | 1 | memory_list | 20694 | 405 | 9 ms | ok |
| two-source-report | coding | 2 | memory_get | 20692 | 178 | 3 ms | ok |
| two-source-report | coding | 3 | memory_get | 20692 | 180 | 2 ms | ok |
| two-source-report | coding | 4 | fs_write | 20733 | 39 | 4 ms | ok |
| two-source-report | coding | 5 | fs_read | 20684 | 338 | 2 ms | ok |
| two-source-report | coding | 6 | memory_set | 20714 | 196 | 4 ms | ok |
| two-source-report | coding | 7 | memory_get | 20691 | 196 | 2 ms | ok |
| two-source-report | coding | 8 | fs_list | 20684 | 320 | 3 ms | ok |
| two-source-report | full | 1 | memory_list | 190044 | 399 | 8 ms | ok |
| two-source-report | full | 2 | memory_get | 190042 | 176 | 2 ms | ok |
| two-source-report | full | 3 | memory_get | 190042 | 179 | 2 ms | ok |
| two-source-report | full | 4 | fs_write | 190083 | 38 | 3 ms | ok |
| two-source-report | full | 5 | fs_read | 190034 | 341 | 2 ms | ok |
| two-source-report | full | 6 | memory_set | 190064 | 194 | 3 ms | ok |
| two-source-report | full | 7 | memory_get | 190041 | 194 | 3 ms | ok |
| two-source-report | full | 8 | fs_list | 190034 | 319 | 2 ms | ok |
| consent-action | gateway | 1 | search:tool_search | 2546 | 601 | 17 ms | ok |
| consent-action | gateway | 2 | describe:tool_describe | 2541 | 944 | 2 ms | ok |
| consent-action | gateway | 3 | dispatch:tool_dispatch | 2577 | 183 | 5 ms | ok |
| consent-action | gateway | 4 | search:tool_search | 2547 | 577 | 31 ms | ok |
| consent-action | gateway | 5 | describe:tool_describe | 2541 | 394 | 1 ms | ok |
| consent-action | gateway | 6 | dispatch:tool_dispatch | 2567 | 183 | 4 ms | ok |
| consent-action | gateway | 7 | search:tool_search | 2547 | 575 | 17 ms | ok |
| consent-action | gateway | 8 | describe:tool_describe | 2541 | 875 | 2 ms | ok |
| consent-action | gateway | 9 | dispatch:tool_dispatch | 2568 | 293 | 6 ms | ok |
| consent-action | gateway | 10 | search:tool_search | 2547 | 569 | 25 ms | ok |
| consent-action | gateway | 11 | describe:tool_describe | 2541 | 390 | 2 ms | ok |
| consent-action | gateway | 12 | dispatch:tool_dispatch | 2567 | 187 | 12 ms | error |
| consent-action | gateway | 13 | dispatch:tool_dispatch | 2567 | 107 | 5 ms | error |
| consent-action | gateway | 14 | dispatch:tool_dispatch | 2567 | 38 | 5 ms | ok |
| consent-action | gateway | 15 | dispatch:tool_dispatch | 2567 | 97 | 3 ms | error |
| consent-action | gateway | 16 | dispatch:tool_dispatch | 2582 | 189 | 3 ms | ok |
| consent-action | gateway | 17 | dispatch:tool_dispatch | 2568 | 189 | 3 ms | ok |
| consent-action | coding | 1 | memory_set | 20701 | 183 | 3 ms | ok |
| consent-action | coding | 2 | memory_get | 20691 | 183 | 2 ms | ok |
| consent-action | coding | 3 | memory_list | 20693 | 293 | 8 ms | ok |
| consent-action | coding | 4 | memory_delete | 20691 | 187 | 4 ms | error |
| consent-action | coding | 5 | memory_delete | 20691 | 110 | 24 ms | error |
| consent-action | coding | 6 | memory_delete | 20691 | 38 | 4 ms | ok |
| consent-action | coding | 7 | memory_get | 20691 | 97 | 7 ms | error |
| consent-action | coding | 8 | memory_set | 20707 | 191 | 10 ms | ok |
| consent-action | coding | 9 | memory_get | 20692 | 191 | 3 ms | ok |
| consent-action | full | 1 | memory_set | 190051 | 183 | 4 ms | ok |
| consent-action | full | 2 | memory_get | 190041 | 183 | 2 ms | ok |
| consent-action | full | 3 | memory_list | 190043 | 290 | 7 ms | ok |
| consent-action | full | 4 | memory_delete | 190041 | 187 | 2 ms | error |
| consent-action | full | 5 | memory_delete | 190041 | 109 | 6 ms | error |
| consent-action | full | 6 | memory_delete | 190041 | 37 | 8 ms | ok |
| consent-action | full | 7 | memory_get | 190041 | 96 | 3 ms | error |
| consent-action | full | 8 | memory_set | 190057 | 187 | 5 ms | ok |
| consent-action | full | 9 | memory_get | 190042 | 187 | 4 ms | ok |

