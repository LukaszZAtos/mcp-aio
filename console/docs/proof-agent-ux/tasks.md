# Task cost evaluation (R15)

Five realistic tasks, 6-12 steps each, run against the real server in three profiles. Every token number comes from the server trace: `tools/list` results are measured into custom trace events, and `tools/call` events measure arguments and response content with `tokensMeasured: true`. The tokenizer is `gpt-tokenizer` r50k_base (lazy-loaded lighter BPE route; version in `tasks.json`).

Compared with R14: R14 counted `o200k_base` in this script on raw JSON-RPC/HTTP bodies. R15 uses the lighter `r50k_base` in the server, takes the schema from the server `tools/list` trace, input from measured arguments (without the JSON-RPC envelope), and output from measured response content (without the HTTP/JSON-RPC envelope). Those three differences explain the change in every row.

R15 vs R14 average total tokens per task: gateway 58,355 → 61,249 (+5.0%); coding 159,118 → 178,111 (+11.9%); full 1,353,728 → 1,561,761 (+15.4%).

| Task | Profile | Input tokens | Output tokens | Total tokens | Calls | Redundant | Time | Result |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | --- |
| Znajdź plik i popraw błąd | gateway | 54099 | 13084 | 67183 | 22 | 0 | 2332 ms | ok |
| Znajdź plik i popraw błąd | coding | 169842 | 2393 | 172235 | 8 | 0 | 536 ms | ok |
| Znajdź plik i popraw błąd | full | 1519650 | 2376 | 1522026 | 8 | 0 | 576 ms | ok |
| Sprawdź stan instalacji i napraw | gateway | 54040 | 20373 | 74413 | 22 | 0 | 3023 ms | ok |
| Sprawdź stan instalacji i napraw | coding | 169788 | 11392 | 181180 | 8 | 0 | 1388 ms | ok |
| Sprawdź stan instalacji i napraw | full | 1519599 | 11438 | 1531037 | 8 | 0 | 1441 ms | ok |
| Uratuj pamięć i sprawdź jakość | gateway | 44327 | 10451 | 54778 | 18 | 0 | 945 ms | ok |
| Uratuj pamięć i sprawdź jakość | coding | 169887 | 2622 | 172509 | 8 | 0 | 89 ms | ok |
| Uratuj pamięć i sprawdź jakość | full | 1519697 | 3090 | 1522787 | 8 | 0 | 427 ms | ok |
| Przygotuj raport z dwóch źródeł | gateway | 49263 | 11112 | 60375 | 20 | 0 | 525 ms | ok |
| Przygotuj raport z dwóch źródeł | coding | 169917 | 1988 | 171905 | 8 | 0 | 97 ms | ok |
| Przygotuj raport z dwóch źródeł | full | 1519725 | 1980 | 1521705 | 8 | 0 | 258 ms | ok |
| Przejdź przez zgodę na akcję nieodwracalną | gateway | 41909 | 7588 | 49497 | 17 | 0 | 698 ms | ok |
| Przejdź przez zgodę na akcję nieodwracalną | coding | 191126 | 1598 | 192724 | 9 | 0 | 213 ms | ok |
| Przejdź przez zgodę na akcję nieodwracalną | full | 1709660 | 1589 | 1711249 | 9 | 0 | 382 ms | ok |

## Per-step measured tokens

| Task | Profile | Step | Tool | Input | Output | Time | OK |
| --- | --- | ---: | --- | ---: | ---: | ---: | --- |
| fix-bug | gateway | 1 | search:tool_search | 2455 | 604 | 373 ms | ok |
| fix-bug | gateway | 2 | describe:tool_describe | 2448 | 835 | 68 ms | ok |
| fix-bug | gateway | 3 | dispatch:tool_dispatch | 2468 | 502 | 68 ms | ok |
| fix-bug | gateway | 4 | search:tool_search | 2456 | 616 | 174 ms | ok |
| fix-bug | gateway | 5 | describe:tool_describe | 2449 | 1008 | 85 ms | ok |
| fix-bug | gateway | 6 | dispatch:tool_dispatch | 2469 | 304 | 79 ms | ok |
| fix-bug | gateway | 7 | search:tool_search | 2454 | 588 | 101 ms | ok |
| fix-bug | gateway | 8 | describe:tool_describe | 2448 | 790 | 17 ms | ok |
| fix-bug | gateway | 9 | dispatch:tool_dispatch | 2467 | 328 | 52 ms | ok |
| fix-bug | gateway | 10 | search:tool_search | 2456 | 622 | 96 ms | ok |
| fix-bug | gateway | 11 | describe:tool_describe | 2449 | 401 | 2 ms | ok |
| fix-bug | gateway | 12 | dispatch:tool_dispatch | 2463 | 163 | 44 ms | ok |
| fix-bug | gateway | 13 | search:tool_search | 2455 | 599 | 100 ms | ok |
| fix-bug | gateway | 14 | describe:tool_describe | 2448 | 901 | 2 ms | ok |
| fix-bug | gateway | 15 | dispatch:tool_dispatch | 2483 | 40 | 18 ms | ok |
| fix-bug | gateway | 16 | dispatch:tool_dispatch | 2467 | 314 | 5 ms | ok |
| fix-bug | gateway | 17 | search:tool_search | 2455 | 624 | 75 ms | ok |
| fix-bug | gateway | 18 | describe:tool_describe | 2448 | 1017 | 3 ms | ok |
| fix-bug | gateway | 19 | dispatch:tool_dispatch | 2467 | 511 | 774 ms | ok |
| fix-bug | gateway | 20 | search:tool_search | 2453 | 603 | 119 ms | ok |
| fix-bug | gateway | 21 | describe:tool_describe | 2448 | 1491 | 21 ms | ok |
| fix-bug | gateway | 22 | dispatch:tool_dispatch | 2493 | 223 | 56 ms | ok |
| fix-bug | coding | 1 | fs_list | 21227 | 509 | 12 ms | ok |
| fix-bug | coding | 2 | fs_grep | 21226 | 304 | 14 ms | ok |
| fix-bug | coding | 3 | fs_read | 21225 | 316 | 49 ms | ok |
| fix-bug | coding | 4 | test_detect | 21220 | 163 | 14 ms | ok |
| fix-bug | coding | 5 | fs_edit | 21241 | 40 | 28 ms | ok |
| fix-bug | coding | 6 | fs_read | 21225 | 324 | 3 ms | ok |
| fix-bug | coding | 7 | test_run | 21226 | 514 | 391 ms | ok |
| fix-bug | coding | 8 | memory_set | 21252 | 223 | 25 ms | ok |
| fix-bug | full | 1 | fs_list | 189953 | 512 | 4 ms | ok |
| fix-bug | full | 2 | fs_grep | 189952 | 304 | 9 ms | ok |
| fix-bug | full | 3 | fs_read | 189951 | 313 | 7 ms | ok |
| fix-bug | full | 4 | test_detect | 189946 | 162 | 12 ms | ok |
| fix-bug | full | 5 | fs_edit | 189967 | 39 | 6 ms | ok |
| fix-bug | full | 6 | fs_read | 189951 | 316 | 14 ms | ok |
| fix-bug | full | 7 | test_run | 189952 | 509 | 490 ms | ok |
| fix-bug | full | 8 | memory_set | 189978 | 221 | 34 ms | ok |
| repair-install | gateway | 1 | search:tool_search | 2454 | 665 | 192 ms | ok |
| repair-install | gateway | 2 | describe:tool_describe | 2449 | 221 | 3 ms | ok |
| repair-install | gateway | 3 | dispatch:tool_dispatch | 2452 | 8907 | 453 ms | ok |
| repair-install | gateway | 4 | search:tool_search | 2455 | 727 | 115 ms | ok |
| repair-install | gateway | 5 | describe:tool_describe | 2448 | 226 | 15 ms | ok |
| repair-install | gateway | 6 | dispatch:tool_dispatch | 2451 | 700 | 1339 ms | ok |
| repair-install | gateway | 7 | search:tool_search | 2455 | 605 | 36 ms | ok |
| repair-install | gateway | 8 | describe:tool_describe | 2448 | 835 | 5 ms | ok |
| repair-install | gateway | 9 | dispatch:tool_dispatch | 2464 | 273 | 9 ms | ok |
| repair-install | gateway | 10 | search:tool_search | 2455 | 629 | 92 ms | ok |
| repair-install | gateway | 11 | describe:tool_describe | 2448 | 667 | 8 ms | ok |
| repair-install | gateway | 12 | dispatch:tool_dispatch | 2479 | 40 | 6 ms | ok |
| repair-install | gateway | 13 | search:tool_search | 2454 | 588 | 62 ms | ok |
| repair-install | gateway | 14 | describe:tool_describe | 2448 | 790 | 7 ms | ok |
| repair-install | gateway | 15 | dispatch:tool_dispatch | 2468 | 320 | 6 ms | ok |
| repair-install | gateway | 16 | dispatch:tool_dispatch | 2451 | 700 | 440 ms | ok |
| repair-install | gateway | 17 | search:tool_search | 2453 | 590 | 101 ms | ok |
| repair-install | gateway | 18 | describe:tool_describe | 2448 | 1491 | 2 ms | ok |
| repair-install | gateway | 19 | dispatch:tool_dispatch | 2485 | 215 | 72 ms | ok |
| repair-install | gateway | 20 | search:tool_search | 2454 | 575 | 46 ms | ok |
| repair-install | gateway | 21 | describe:tool_describe | 2448 | 394 | 2 ms | ok |
| repair-install | gateway | 22 | dispatch:tool_dispatch | 2473 | 215 | 12 ms | ok |
| repair-install | coding | 1 | env_overview | 21209 | 8947 | 290 ms | ok |
| repair-install | coding | 2 | env_check | 21209 | 700 | 494 ms | ok |
| repair-install | coding | 3 | fs_list | 21223 | 277 | 90 ms | ok |
| repair-install | coding | 4 | fs_write | 21237 | 40 | 54 ms | ok |
| repair-install | coding | 5 | fs_read | 21226 | 298 | 42 ms | ok |
| repair-install | coding | 6 | env_check | 21209 | 700 | 412 ms | ok |
| repair-install | coding | 7 | memory_set | 21244 | 215 | 3 ms | ok |
| repair-install | coding | 8 | memory_get | 21231 | 215 | 3 ms | ok |
| repair-install | full | 1 | env_overview | 189936 | 8986 | 373 ms | ok |
| repair-install | full | 2 | env_check | 189936 | 700 | 475 ms | ok |
| repair-install | full | 3 | fs_list | 189949 | 272 | 3 ms | ok |
| repair-install | full | 4 | fs_write | 189963 | 39 | 42 ms | ok |
| repair-install | full | 5 | fs_read | 189952 | 311 | 3 ms | ok |
| repair-install | full | 6 | env_check | 189936 | 700 | 380 ms | ok |
| repair-install | full | 7 | memory_set | 189970 | 215 | 95 ms | ok |
| repair-install | full | 8 | memory_get | 189957 | 215 | 70 ms | ok |
| rescue-memory | gateway | 1 | search:tool_search | 2454 | 575 | 95 ms | ok |
| rescue-memory | gateway | 2 | describe:tool_describe | 2448 | 1385 | 40 ms | ok |
| rescue-memory | gateway | 3 | dispatch:tool_dispatch | 2476 | 299 | 19 ms | ok |
| rescue-memory | gateway | 4 | search:tool_search | 2454 | 577 | 103 ms | ok |
| rescue-memory | gateway | 5 | describe:tool_describe | 2448 | 394 | 9 ms | ok |
| rescue-memory | gateway | 6 | dispatch:tool_dispatch | 2476 | 242 | 13 ms | ok |
| rescue-memory | gateway | 7 | search:tool_search | 2453 | 572 | 100 ms | ok |
| rescue-memory | gateway | 8 | describe:tool_describe | 2448 | 1430 | 35 ms | ok |
| rescue-memory | gateway | 9 | dispatch:tool_dispatch | 2460 | 303 | 109 ms | ok |
| rescue-memory | gateway | 10 | search:tool_search | 2453 | 603 | 154 ms | ok |
| rescue-memory | gateway | 11 | describe:tool_describe | 2448 | 1491 | 8 ms | ok |
| rescue-memory | gateway | 12 | dispatch:tool_dispatch | 2507 | 256 | 24 ms | ok |
| rescue-memory | gateway | 13 | dispatch:tool_dispatch | 2477 | 256 | 37 ms | ok |
| rescue-memory | gateway | 14 | dispatch:tool_dispatch | 2462 | 428 | 18 ms | ok |
| rescue-memory | gateway | 15 | dispatch:tool_dispatch | 2477 | 302 | 18 ms | ok |
| rescue-memory | gateway | 16 | search:tool_search | 2455 | 630 | 100 ms | ok |
| rescue-memory | gateway | 17 | describe:tool_describe | 2448 | 667 | 5 ms | ok |
| rescue-memory | gateway | 18 | dispatch:tool_dispatch | 2483 | 41 | 58 ms | ok |
| rescue-memory | coding | 1 | memory_list | 21235 | 299 | 26 ms | ok |
| rescue-memory | coding | 2 | memory_get | 21234 | 243 | 4 ms | ok |
| rescue-memory | coding | 3 | memory_search | 21219 | 550 | 5 ms | ok |
| rescue-memory | coding | 4 | memory_set | 21266 | 256 | 6 ms | ok |
| rescue-memory | coding | 5 | memory_get | 21235 | 256 | 4 ms | ok |
| rescue-memory | coding | 6 | memory_search | 21221 | 675 | 37 ms | ok |
| rescue-memory | coding | 7 | memory_list | 21236 | 302 | 4 ms | ok |
| rescue-memory | coding | 8 | fs_write | 21241 | 41 | 3 ms | ok |
| rescue-memory | full | 1 | memory_list | 189961 | 296 | 7 ms | ok |
| rescue-memory | full | 2 | memory_get | 189960 | 241 | 6 ms | ok |
| rescue-memory | full | 3 | memory_search | 189946 | 794 | 7 ms | ok |
| rescue-memory | full | 4 | memory_set | 189992 | 252 | 206 ms | ok |
| rescue-memory | full | 5 | memory_get | 189961 | 252 | 52 ms | ok |
| rescue-memory | full | 6 | memory_search | 189948 | 916 | 11 ms | ok |
| rescue-memory | full | 7 | memory_list | 189962 | 299 | 69 ms | ok |
| rescue-memory | full | 8 | fs_write | 189967 | 40 | 69 ms | ok |
| two-source-report | gateway | 1 | search:tool_search | 2454 | 575 | 49 ms | ok |
| two-source-report | gateway | 2 | describe:tool_describe | 2448 | 1385 | 17 ms | ok |
| two-source-report | gateway | 3 | dispatch:tool_dispatch | 2477 | 411 | 33 ms | ok |
| two-source-report | gateway | 4 | search:tool_search | 2454 | 577 | 100 ms | ok |
| two-source-report | gateway | 5 | describe:tool_describe | 2448 | 394 | 3 ms | ok |
| two-source-report | gateway | 6 | dispatch:tool_dispatch | 2476 | 209 | 5 ms | ok |
| two-source-report | gateway | 7 | dispatch:tool_dispatch | 2476 | 213 | 7 ms | ok |
| two-source-report | gateway | 8 | search:tool_search | 2455 | 629 | 39 ms | ok |
| two-source-report | gateway | 9 | describe:tool_describe | 2448 | 667 | 2 ms | ok |
| two-source-report | gateway | 10 | dispatch:tool_dispatch | 2516 | 39 | 33 ms | ok |
| two-source-report | gateway | 11 | search:tool_search | 2454 | 588 | 31 ms | ok |
| two-source-report | gateway | 12 | describe:tool_describe | 2448 | 790 | 2 ms | ok |
| two-source-report | gateway | 13 | dispatch:tool_dispatch | 2467 | 334 | 35 ms | ok |
| two-source-report | gateway | 14 | search:tool_search | 2453 | 593 | 32 ms | ok |
| two-source-report | gateway | 15 | describe:tool_describe | 2448 | 1491 | 38 ms | ok |
| two-source-report | gateway | 16 | dispatch:tool_dispatch | 2497 | 229 | 9 ms | ok |
| two-source-report | gateway | 17 | dispatch:tool_dispatch | 2475 | 229 | 11 ms | ok |
| two-source-report | gateway | 18 | search:tool_search | 2455 | 604 | 67 ms | ok |
| two-source-report | gateway | 19 | describe:tool_describe | 2448 | 835 | 3 ms | ok |
| two-source-report | gateway | 20 | dispatch:tool_dispatch | 2466 | 320 | 9 ms | ok |
| two-source-report | coding | 1 | memory_list | 21236 | 411 | 10 ms | ok |
| two-source-report | coding | 2 | memory_get | 21234 | 210 | 4 ms | ok |
| two-source-report | coding | 3 | memory_get | 21234 | 212 | 4 ms | ok |
| two-source-report | coding | 4 | fs_write | 21274 | 39 | 11 ms | ok |
| two-source-report | coding | 5 | fs_read | 21225 | 338 | 52 ms | ok |
| two-source-report | coding | 6 | memory_set | 21256 | 229 | 3 ms | ok |
| two-source-report | coding | 7 | memory_get | 21233 | 229 | 11 ms | ok |
| two-source-report | coding | 8 | fs_list | 21225 | 320 | 2 ms | ok |
| two-source-report | full | 1 | memory_list | 189962 | 405 | 92 ms | ok |
| two-source-report | full | 2 | memory_get | 189960 | 208 | 13 ms | ok |
| two-source-report | full | 3 | memory_get | 189960 | 211 | 13 ms | ok |
| two-source-report | full | 4 | fs_write | 190000 | 38 | 59 ms | ok |
| two-source-report | full | 5 | fs_read | 189951 | 341 | 5 ms | ok |
| two-source-report | full | 6 | memory_set | 189982 | 229 | 4 ms | ok |
| two-source-report | full | 7 | memory_get | 189959 | 229 | 60 ms | ok |
| two-source-report | full | 8 | fs_list | 189951 | 319 | 12 ms | ok |
| consent-action | gateway | 1 | search:tool_search | 2453 | 601 | 77 ms | ok |
| consent-action | gateway | 2 | describe:tool_describe | 2448 | 1491 | 53 ms | ok |
| consent-action | gateway | 3 | dispatch:tool_dispatch | 2485 | 216 | 10 ms | ok |
| consent-action | gateway | 4 | search:tool_search | 2454 | 577 | 60 ms | ok |
| consent-action | gateway | 5 | describe:tool_describe | 2448 | 394 | 5 ms | ok |
| consent-action | gateway | 6 | dispatch:tool_dispatch | 2475 | 216 | 53 ms | ok |
| consent-action | gateway | 7 | search:tool_search | 2454 | 575 | 28 ms | ok |
| consent-action | gateway | 8 | describe:tool_describe | 2448 | 1385 | 41 ms | ok |
| consent-action | gateway | 9 | dispatch:tool_dispatch | 2476 | 296 | 14 ms | ok |
| consent-action | gateway | 10 | search:tool_search | 2454 | 569 | 62 ms | ok |
| consent-action | gateway | 11 | describe:tool_describe | 2448 | 390 | 11 ms | ok |
| consent-action | gateway | 12 | dispatch:tool_dispatch | 2475 | 176 | 40 ms | error |
| consent-action | gateway | 13 | dispatch:tool_dispatch | 2475 | 117 | 124 ms | error |
| consent-action | gateway | 14 | dispatch:tool_dispatch | 2475 | 39 | 105 ms | ok |
| consent-action | gateway | 15 | dispatch:tool_dispatch | 2475 | 98 | 6 ms | error |
| consent-action | gateway | 16 | dispatch:tool_dispatch | 2490 | 224 | 5 ms | ok |
| consent-action | gateway | 17 | dispatch:tool_dispatch | 2476 | 224 | 4 ms | ok |
| consent-action | coding | 1 | memory_set | 21243 | 216 | 4 ms | ok |
| consent-action | coding | 2 | memory_get | 21233 | 216 | 3 ms | ok |
| consent-action | coding | 3 | memory_list | 21235 | 296 | 8 ms | ok |
| consent-action | coding | 4 | memory_delete | 21233 | 176 | 8 ms | error |
| consent-action | coding | 5 | memory_delete | 21233 | 113 | 45 ms | error |
| consent-action | coding | 6 | memory_delete | 21233 | 39 | 83 ms | ok |
| consent-action | coding | 7 | memory_get | 21233 | 98 | 3 ms | error |
| consent-action | coding | 8 | memory_set | 21249 | 222 | 49 ms | ok |
| consent-action | coding | 9 | memory_get | 21234 | 222 | 10 ms | ok |
| consent-action | full | 1 | memory_set | 189969 | 214 | 7 ms | ok |
| consent-action | full | 2 | memory_get | 189959 | 214 | 5 ms | ok |
| consent-action | full | 3 | memory_list | 189961 | 293 | 8 ms | ok |
| consent-action | full | 4 | memory_delete | 189959 | 176 | 5 ms | error |
| consent-action | full | 5 | memory_delete | 189959 | 117 | 173 ms | error |
| consent-action | full | 6 | memory_delete | 189959 | 38 | 171 ms | ok |
| consent-action | full | 7 | memory_get | 189959 | 97 | 3 ms | error |
| consent-action | full | 8 | memory_set | 189975 | 220 | 7 ms | ok |
| consent-action | full | 9 | memory_get | 189960 | 220 | 3 ms | ok |

