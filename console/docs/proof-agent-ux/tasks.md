# Task cost evaluation (R15)

Five realistic tasks, 6-12 steps each, run against the real server in three profiles. Every token number comes from the server trace: `tools/list` results are measured into custom trace events, and `tools/call` events measure arguments and response content with `tokensMeasured: true`. The tokenizer is `gpt-tokenizer` r50k_base (lazy-loaded lighter BPE route; version in `tasks.json`).

Compared with R14: R14 counted `o200k_base` in this script on raw JSON-RPC/HTTP bodies. R15 uses the lighter `r50k_base` in the server, takes the schema from the server `tools/list` trace, input from measured arguments (without the JSON-RPC envelope), and output from measured response content (without the HTTP/JSON-RPC envelope). Those three differences explain the change in every row.

R15 vs R14 average total tokens per task: gateway 58,355 → 62,030 (+6.3%); coding 159,118 → 173,038 (+8.7%); full 1,353,728 → 1,567,202 (+15.8%).

| Task | Profile | Input tokens | Output tokens | Total tokens | Calls | Redundant | Time | Result |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | --- |
| Znajdź plik i popraw błąd | gateway | 56145 | 12506 | 68651 | 22 | 0 | 396 ms | ok |
| Znajdź plik i popraw błąd | coding | 164994 | 2356 | 167350 | 8 | 0 | 146 ms | ok |
| Znajdź plik i popraw błąd | full | 1525058 | 2344 | 1527402 | 8 | 0 | 147 ms | ok |
| Sprawdź stan instalacji i napraw | gateway | 56086 | 19688 | 75774 | 22 | 0 | 398 ms | ok |
| Sprawdź stan instalacji i napraw | coding | 164940 | 11263 | 176203 | 8 | 0 | 251 ms | ok |
| Sprawdź stan instalacji i napraw | full | 1525007 | 11305 | 1536312 | 8 | 0 | 234 ms | ok |
| Uratuj pamięć i sprawdź jakość | gateway | 46001 | 8790 | 54791 | 18 | 0 | 112 ms | ok |
| Uratuj pamięć i sprawdź jakość | coding | 165039 | 2524 | 167563 | 8 | 0 | 19 ms | ok |
| Uratuj pamięć i sprawdź jakość | full | 1525105 | 3000 | 1528105 | 8 | 0 | 33 ms | ok |
| Przygotuj raport z dwóch źródeł | gateway | 51123 | 9929 | 61052 | 20 | 0 | 116 ms | ok |
| Przygotuj raport z dwóch źródeł | coding | 165069 | 1862 | 166931 | 8 | 0 | 13 ms | ok |
| Przygotuj raport z dwóch źródeł | full | 1525133 | 1851 | 1526984 | 8 | 0 | 17 ms | ok |
| Przejdź przez zgodę na akcję nieodwracalną | gateway | 43490 | 6394 | 49884 | 17 | 0 | 99 ms | ok |
| Przejdź przez zgodę na akcję nieodwracalną | coding | 185672 | 1470 | 187142 | 9 | 0 | 17 ms | ok |
| Przejdź przez zgodę na akcję nieodwracalną | full | 1715744 | 1461 | 1717205 | 9 | 0 | 18 ms | ok |

## Per-step measured tokens

| Task | Profile | Step | Tool | Input | Output | Time | OK |
| --- | --- | ---: | --- | ---: | ---: | ---: | --- |
| fix-bug | gateway | 1 | search:tool_search | 2548 | 605 | 90 ms | ok |
| fix-bug | gateway | 2 | describe:tool_describe | 2541 | 835 | 2 ms | ok |
| fix-bug | gateway | 3 | dispatch:tool_dispatch | 2561 | 502 | 5 ms | ok |
| fix-bug | gateway | 4 | search:tool_search | 2549 | 616 | 20 ms | ok |
| fix-bug | gateway | 5 | describe:tool_describe | 2542 | 1008 | 2 ms | ok |
| fix-bug | gateway | 6 | dispatch:tool_dispatch | 2562 | 304 | 4 ms | ok |
| fix-bug | gateway | 7 | search:tool_search | 2547 | 588 | 12 ms | ok |
| fix-bug | gateway | 8 | describe:tool_describe | 2541 | 790 | 2 ms | ok |
| fix-bug | gateway | 9 | dispatch:tool_dispatch | 2560 | 328 | 4 ms | ok |
| fix-bug | gateway | 10 | search:tool_search | 2549 | 622 | 14 ms | ok |
| fix-bug | gateway | 11 | describe:tool_describe | 2542 | 401 | 1 ms | ok |
| fix-bug | gateway | 12 | dispatch:tool_dispatch | 2556 | 163 | 4 ms | ok |
| fix-bug | gateway | 13 | search:tool_search | 2548 | 599 | 13 ms | ok |
| fix-bug | gateway | 14 | describe:tool_describe | 2541 | 901 | 2 ms | ok |
| fix-bug | gateway | 15 | dispatch:tool_dispatch | 2576 | 40 | 4 ms | ok |
| fix-bug | gateway | 16 | dispatch:tool_dispatch | 2560 | 315 | 3 ms | ok |
| fix-bug | gateway | 17 | search:tool_search | 2548 | 624 | 13 ms | ok |
| fix-bug | gateway | 18 | describe:tool_describe | 2541 | 1017 | 1 ms | ok |
| fix-bug | gateway | 19 | dispatch:tool_dispatch | 2560 | 508 | 167 ms | ok |
| fix-bug | gateway | 20 | search:tool_search | 2546 | 604 | 28 ms | ok |
| fix-bug | gateway | 21 | describe:tool_describe | 2541 | 944 | 1 ms | ok |
| fix-bug | gateway | 22 | dispatch:tool_dispatch | 2586 | 192 | 4 ms | ok |
| fix-bug | coding | 1 | fs_list | 20621 | 509 | 2 ms | ok |
| fix-bug | coding | 2 | fs_grep | 20620 | 304 | 3 ms | ok |
| fix-bug | coding | 3 | fs_read | 20619 | 316 | 2 ms | ok |
| fix-bug | coding | 4 | test_detect | 20614 | 163 | 3 ms | ok |
| fix-bug | coding | 5 | fs_edit | 20635 | 40 | 3 ms | ok |
| fix-bug | coding | 6 | fs_read | 20619 | 324 | 2 ms | ok |
| fix-bug | coding | 7 | test_run | 20620 | 508 | 128 ms | ok |
| fix-bug | coding | 8 | memory_set | 20646 | 192 | 3 ms | ok |
| fix-bug | full | 1 | fs_list | 190629 | 512 | 3 ms | ok |
| fix-bug | full | 2 | fs_grep | 190628 | 304 | 2 ms | ok |
| fix-bug | full | 3 | fs_read | 190627 | 313 | 2 ms | ok |
| fix-bug | full | 4 | test_detect | 190622 | 162 | 2 ms | ok |
| fix-bug | full | 5 | fs_edit | 190643 | 39 | 2 ms | ok |
| fix-bug | full | 6 | fs_read | 190627 | 315 | 2 ms | ok |
| fix-bug | full | 7 | test_run | 190628 | 509 | 132 ms | ok |
| fix-bug | full | 8 | memory_set | 190654 | 190 | 2 ms | ok |
| repair-install | gateway | 1 | search:tool_search | 2547 | 665 | 15 ms | ok |
| repair-install | gateway | 2 | describe:tool_describe | 2542 | 221 | 1 ms | ok |
| repair-install | gateway | 3 | dispatch:tool_dispatch | 2545 | 8862 | 12 ms | ok |
| repair-install | gateway | 4 | search:tool_search | 2548 | 714 | 18 ms | ok |
| repair-install | gateway | 5 | describe:tool_describe | 2541 | 226 | 1 ms | ok |
| repair-install | gateway | 6 | dispatch:tool_dispatch | 2544 | 689 | 134 ms | ok |
| repair-install | gateway | 7 | search:tool_search | 2548 | 604 | 15 ms | ok |
| repair-install | gateway | 8 | describe:tool_describe | 2541 | 835 | 2 ms | ok |
| repair-install | gateway | 9 | dispatch:tool_dispatch | 2557 | 273 | 3 ms | ok |
| repair-install | gateway | 10 | search:tool_search | 2548 | 629 | 18 ms | ok |
| repair-install | gateway | 11 | describe:tool_describe | 2541 | 667 | 1 ms | ok |
| repair-install | gateway | 12 | dispatch:tool_dispatch | 2572 | 40 | 3 ms | ok |
| repair-install | gateway | 13 | search:tool_search | 2547 | 588 | 14 ms | ok |
| repair-install | gateway | 14 | describe:tool_describe | 2541 | 790 | 1 ms | ok |
| repair-install | gateway | 15 | dispatch:tool_dispatch | 2561 | 321 | 3 ms | ok |
| repair-install | gateway | 16 | dispatch:tool_dispatch | 2544 | 689 | 107 ms | ok |
| repair-install | gateway | 17 | search:tool_search | 2546 | 590 | 23 ms | ok |
| repair-install | gateway | 18 | describe:tool_describe | 2541 | 944 | 2 ms | ok |
| repair-install | gateway | 19 | dispatch:tool_dispatch | 2578 | 186 | 5 ms | ok |
| repair-install | gateway | 20 | search:tool_search | 2547 | 575 | 14 ms | ok |
| repair-install | gateway | 21 | describe:tool_describe | 2541 | 394 | 2 ms | ok |
| repair-install | gateway | 22 | dispatch:tool_dispatch | 2566 | 186 | 4 ms | ok |
| repair-install | coding | 1 | env_overview | 20603 | 8902 | 13 ms | ok |
| repair-install | coding | 2 | env_check | 20603 | 689 | 115 ms | ok |
| repair-install | coding | 3 | fs_list | 20617 | 277 | 1 ms | ok |
| repair-install | coding | 4 | fs_write | 20631 | 40 | 2 ms | ok |
| repair-install | coding | 5 | fs_read | 20620 | 298 | 2 ms | ok |
| repair-install | coding | 6 | env_check | 20603 | 689 | 113 ms | ok |
| repair-install | coding | 7 | memory_set | 20638 | 184 | 3 ms | ok |
| repair-install | coding | 8 | memory_get | 20625 | 184 | 2 ms | ok |
| repair-install | full | 1 | env_overview | 190612 | 8941 | 9 ms | ok |
| repair-install | full | 2 | env_check | 190612 | 689 | 114 ms | ok |
| repair-install | full | 3 | fs_list | 190625 | 272 | 1 ms | ok |
| repair-install | full | 4 | fs_write | 190639 | 39 | 2 ms | ok |
| repair-install | full | 5 | fs_read | 190628 | 311 | 1 ms | ok |
| repair-install | full | 6 | env_check | 190612 | 689 | 103 ms | ok |
| repair-install | full | 7 | memory_set | 190646 | 182 | 2 ms | ok |
| repair-install | full | 8 | memory_get | 190633 | 182 | 2 ms | ok |
| rescue-memory | gateway | 1 | search:tool_search | 2547 | 575 | 19 ms | ok |
| rescue-memory | gateway | 2 | describe:tool_describe | 2541 | 875 | 1 ms | ok |
| rescue-memory | gateway | 3 | dispatch:tool_dispatch | 2569 | 299 | 5 ms | ok |
| rescue-memory | gateway | 4 | search:tool_search | 2547 | 577 | 14 ms | ok |
| rescue-memory | gateway | 5 | describe:tool_describe | 2541 | 394 | 1 ms | ok |
| rescue-memory | gateway | 6 | dispatch:tool_dispatch | 2569 | 213 | 3 ms | ok |
| rescue-memory | gateway | 7 | search:tool_search | 2546 | 572 | 11 ms | ok |
| rescue-memory | gateway | 8 | describe:tool_describe | 2541 | 920 | 1 ms | ok |
| rescue-memory | gateway | 9 | dispatch:tool_dispatch | 2553 | 303 | 4 ms | ok |
| rescue-memory | gateway | 10 | search:tool_search | 2546 | 603 | 12 ms | ok |
| rescue-memory | gateway | 11 | describe:tool_describe | 2541 | 944 | 1 ms | ok |
| rescue-memory | gateway | 12 | dispatch:tool_dispatch | 2600 | 223 | 3 ms | ok |
| rescue-memory | gateway | 13 | dispatch:tool_dispatch | 2570 | 223 | 2 ms | ok |
| rescue-memory | gateway | 14 | dispatch:tool_dispatch | 2555 | 428 | 5 ms | ok |
| rescue-memory | gateway | 15 | dispatch:tool_dispatch | 2570 | 302 | 5 ms | ok |
| rescue-memory | gateway | 16 | search:tool_search | 2548 | 631 | 21 ms | ok |
| rescue-memory | gateway | 17 | describe:tool_describe | 2541 | 667 | 1 ms | ok |
| rescue-memory | gateway | 18 | dispatch:tool_dispatch | 2576 | 41 | 3 ms | ok |
| rescue-memory | coding | 1 | memory_list | 20629 | 299 | 3 ms | ok |
| rescue-memory | coding | 2 | memory_get | 20628 | 211 | 1 ms | ok |
| rescue-memory | coding | 3 | memory_search | 20613 | 550 | 2 ms | ok |
| rescue-memory | coding | 4 | memory_set | 20660 | 223 | 2 ms | ok |
| rescue-memory | coding | 5 | memory_get | 20629 | 223 | 1 ms | ok |
| rescue-memory | coding | 6 | memory_search | 20615 | 675 | 4 ms | ok |
| rescue-memory | coding | 7 | memory_list | 20630 | 302 | 4 ms | ok |
| rescue-memory | coding | 8 | fs_write | 20635 | 41 | 2 ms | ok |
| rescue-memory | full | 1 | memory_list | 190637 | 296 | 6 ms | ok |
| rescue-memory | full | 2 | memory_get | 190636 | 213 | 3 ms | ok |
| rescue-memory | full | 3 | memory_search | 190622 | 794 | 6 ms | ok |
| rescue-memory | full | 4 | memory_set | 190668 | 221 | 3 ms | ok |
| rescue-memory | full | 5 | memory_get | 190637 | 221 | 2 ms | ok |
| rescue-memory | full | 6 | memory_search | 190624 | 916 | 5 ms | ok |
| rescue-memory | full | 7 | memory_list | 190638 | 299 | 5 ms | ok |
| rescue-memory | full | 8 | fs_write | 190643 | 40 | 3 ms | ok |
| two-source-report | gateway | 1 | search:tool_search | 2547 | 575 | 17 ms | ok |
| two-source-report | gateway | 2 | describe:tool_describe | 2541 | 875 | 1 ms | ok |
| two-source-report | gateway | 3 | dispatch:tool_dispatch | 2570 | 411 | 5 ms | ok |
| two-source-report | gateway | 4 | search:tool_search | 2547 | 578 | 17 ms | ok |
| two-source-report | gateway | 5 | describe:tool_describe | 2541 | 394 | 1 ms | ok |
| two-source-report | gateway | 6 | dispatch:tool_dispatch | 2569 | 177 | 2 ms | ok |
| two-source-report | gateway | 7 | dispatch:tool_dispatch | 2569 | 180 | 3 ms | ok |
| two-source-report | gateway | 8 | search:tool_search | 2548 | 629 | 13 ms | ok |
| two-source-report | gateway | 9 | describe:tool_describe | 2541 | 667 | 1 ms | ok |
| two-source-report | gateway | 10 | dispatch:tool_dispatch | 2609 | 39 | 3 ms | ok |
| two-source-report | gateway | 11 | search:tool_search | 2547 | 588 | 10 ms | ok |
| two-source-report | gateway | 12 | describe:tool_describe | 2541 | 790 | 2 ms | ok |
| two-source-report | gateway | 13 | dispatch:tool_dispatch | 2560 | 334 | 3 ms | ok |
| two-source-report | gateway | 14 | search:tool_search | 2546 | 593 | 14 ms | ok |
| two-source-report | gateway | 15 | describe:tool_describe | 2541 | 944 | 1 ms | ok |
| two-source-report | gateway | 16 | dispatch:tool_dispatch | 2590 | 198 | 3 ms | ok |
| two-source-report | gateway | 17 | dispatch:tool_dispatch | 2568 | 198 | 3 ms | ok |
| two-source-report | gateway | 18 | search:tool_search | 2548 | 604 | 13 ms | ok |
| two-source-report | gateway | 19 | describe:tool_describe | 2541 | 835 | 1 ms | ok |
| two-source-report | gateway | 20 | dispatch:tool_dispatch | 2559 | 320 | 3 ms | ok |
| two-source-report | coding | 1 | memory_list | 20630 | 411 | 4 ms | ok |
| two-source-report | coding | 2 | memory_get | 20628 | 178 | 1 ms | ok |
| two-source-report | coding | 3 | memory_get | 20628 | 180 | 1 ms | ok |
| two-source-report | coding | 4 | fs_write | 20668 | 39 | 2 ms | ok |
| two-source-report | coding | 5 | fs_read | 20619 | 338 | 1 ms | ok |
| two-source-report | coding | 6 | memory_set | 20650 | 198 | 1 ms | ok |
| two-source-report | coding | 7 | memory_get | 20627 | 198 | 1 ms | ok |
| two-source-report | coding | 8 | fs_list | 20619 | 320 | 2 ms | ok |
| two-source-report | full | 1 | memory_list | 190638 | 405 | 4 ms | ok |
| two-source-report | full | 2 | memory_get | 190636 | 177 | 2 ms | ok |
| two-source-report | full | 3 | memory_get | 190636 | 179 | 2 ms | ok |
| two-source-report | full | 4 | fs_write | 190676 | 38 | 2 ms | ok |
| two-source-report | full | 5 | fs_read | 190627 | 341 | 1 ms | ok |
| two-source-report | full | 6 | memory_set | 190658 | 196 | 3 ms | ok |
| two-source-report | full | 7 | memory_get | 190635 | 196 | 2 ms | ok |
| two-source-report | full | 8 | fs_list | 190627 | 319 | 1 ms | ok |
| consent-action | gateway | 1 | search:tool_search | 2546 | 601 | 16 ms | ok |
| consent-action | gateway | 2 | describe:tool_describe | 2541 | 944 | 2 ms | ok |
| consent-action | gateway | 3 | dispatch:tool_dispatch | 2578 | 185 | 3 ms | ok |
| consent-action | gateway | 4 | search:tool_search | 2547 | 577 | 12 ms | ok |
| consent-action | gateway | 5 | describe:tool_describe | 2541 | 394 | 1 ms | ok |
| consent-action | gateway | 6 | dispatch:tool_dispatch | 2568 | 185 | 3 ms | ok |
| consent-action | gateway | 7 | search:tool_search | 2547 | 575 | 12 ms | ok |
| consent-action | gateway | 8 | describe:tool_describe | 2541 | 875 | 2 ms | ok |
| consent-action | gateway | 9 | dispatch:tool_dispatch | 2569 | 296 | 6 ms | ok |
| consent-action | gateway | 10 | search:tool_search | 2547 | 569 | 14 ms | ok |
| consent-action | gateway | 11 | describe:tool_describe | 2541 | 390 | 1 ms | ok |
| consent-action | gateway | 12 | dispatch:tool_dispatch | 2568 | 180 | 5 ms | error |
| consent-action | gateway | 13 | dispatch:tool_dispatch | 2568 | 104 | 5 ms | error |
| consent-action | gateway | 14 | dispatch:tool_dispatch | 2568 | 39 | 6 ms | ok |
| consent-action | gateway | 15 | dispatch:tool_dispatch | 2568 | 98 | 4 ms | error |
| consent-action | gateway | 16 | dispatch:tool_dispatch | 2583 | 191 | 4 ms | ok |
| consent-action | gateway | 17 | dispatch:tool_dispatch | 2569 | 191 | 3 ms | ok |
| consent-action | coding | 1 | memory_set | 20637 | 185 | 2 ms | ok |
| consent-action | coding | 2 | memory_get | 20627 | 185 | 1 ms | ok |
| consent-action | coding | 3 | memory_list | 20629 | 296 | 4 ms | ok |
| consent-action | coding | 4 | memory_delete | 20627 | 180 | 1 ms | error |
| consent-action | coding | 5 | memory_delete | 20627 | 105 | 3 ms | error |
| consent-action | coding | 6 | memory_delete | 20627 | 39 | 2 ms | ok |
| consent-action | coding | 7 | memory_get | 20627 | 98 | 1 ms | error |
| consent-action | coding | 8 | memory_set | 20643 | 191 | 2 ms | ok |
| consent-action | coding | 9 | memory_get | 20628 | 191 | 1 ms | ok |
| consent-action | full | 1 | memory_set | 190645 | 183 | 2 ms | ok |
| consent-action | full | 2 | memory_get | 190635 | 183 | 1 ms | ok |
| consent-action | full | 3 | memory_list | 190637 | 293 | 4 ms | ok |
| consent-action | full | 4 | memory_delete | 190635 | 180 | 1 ms | error |
| consent-action | full | 5 | memory_delete | 190635 | 105 | 3 ms | error |
| consent-action | full | 6 | memory_delete | 190635 | 38 | 3 ms | ok |
| consent-action | full | 7 | memory_get | 190635 | 97 | 1 ms | error |
| consent-action | full | 8 | memory_set | 190651 | 191 | 2 ms | ok |
| consent-action | full | 9 | memory_get | 190636 | 191 | 1 ms | ok |

