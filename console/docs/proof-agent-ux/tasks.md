# Task cost evaluation (R15)

Five realistic tasks, 6-12 steps each, run against the real server in three profiles. Every token number comes from the server trace: `tools/list` results are measured into custom trace events, and `tools/call` events measure arguments and response content with `tokensMeasured: true`. The tokenizer is `gpt-tokenizer` r50k_base (lazy-loaded lighter BPE route; version in `tasks.json`).

Compared with R14: R14 counted `o200k_base` in this script on raw JSON-RPC/HTTP bodies. R15 uses the lighter `r50k_base` in the server, takes the schema from the server `tools/list` trace, input from measured arguments (without the JSON-RPC envelope), and output from measured response content (without the HTTP/JSON-RPC envelope). Those three differences explain the change in every row.

R15 vs R14 average total tokens per task: gateway 58,355 → 61,259 (+5.0%); coding 159,118 → 178,118 (+11.9%); full 1,353,728 → 1,570,113 (+16.0%).

| Task | Profile | Input tokens | Output tokens | Total tokens | Calls | Redundant | Time | Result |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | --- |
| Znajdź plik i popraw błąd | gateway | 54099 | 13082 | 67181 | 22 | 0 | 2805 ms | ok |
| Znajdź plik i popraw błąd | coding | 169842 | 2392 | 172234 | 8 | 0 | 826 ms | ok |
| Znajdź plik i popraw błąd | full | 1527794 | 2374 | 1530168 | 8 | 0 | 829 ms | ok |
| Sprawdź stan instalacji i napraw | gateway | 54040 | 20412 | 74452 | 22 | 0 | 3905 ms | ok |
| Sprawdź stan instalacji i napraw | coding | 169788 | 11427 | 181215 | 8 | 0 | 1822 ms | ok |
| Sprawdź stan instalacji i napraw | full | 1527743 | 11468 | 1539211 | 8 | 0 | 2416 ms | ok |
| Uratuj pamięć i sprawdź jakość | gateway | 44327 | 10448 | 54775 | 18 | 0 | 911 ms | ok |
| Uratuj pamięć i sprawdź jakość | coding | 169887 | 2621 | 172508 | 8 | 0 | 466 ms | ok |
| Uratuj pamięć i sprawdź jakość | full | 1527841 | 3091 | 1530932 | 8 | 0 | 456 ms | ok |
| Przygotuj raport z dwóch źródeł | gateway | 49263 | 11128 | 60391 | 20 | 0 | 934 ms | ok |
| Przygotuj raport z dwóch źródeł | coding | 169917 | 1988 | 171905 | 8 | 0 | 147 ms | ok |
| Przygotuj raport z dwóch źródeł | full | 1527869 | 1973 | 1529842 | 8 | 0 | 100 ms | ok |
| Przejdź przez zgodę na akcję nieodwracalną | gateway | 41909 | 7587 | 49496 | 17 | 0 | 1006 ms | ok |
| Przejdź przez zgodę na akcję nieodwracalną | coding | 191126 | 1603 | 192729 | 9 | 0 | 195 ms | ok |
| Przejdź przez zgodę na akcję nieodwracalną | full | 1718822 | 1590 | 1720412 | 9 | 0 | 420 ms | ok |

## Per-step measured tokens

| Task | Profile | Step | Tool | Input | Output | Time | OK |
| --- | --- | ---: | --- | ---: | ---: | ---: | --- |
| fix-bug | gateway | 1 | search:tool_search | 2455 | 605 | 581 ms | ok |
| fix-bug | gateway | 2 | describe:tool_describe | 2448 | 835 | 54 ms | ok |
| fix-bug | gateway | 3 | dispatch:tool_dispatch | 2468 | 501 | 90 ms | ok |
| fix-bug | gateway | 4 | search:tool_search | 2456 | 616 | 205 ms | ok |
| fix-bug | gateway | 5 | describe:tool_describe | 2449 | 1008 | 68 ms | ok |
| fix-bug | gateway | 6 | dispatch:tool_dispatch | 2469 | 305 | 60 ms | ok |
| fix-bug | gateway | 7 | search:tool_search | 2454 | 588 | 203 ms | ok |
| fix-bug | gateway | 8 | describe:tool_describe | 2448 | 790 | 60 ms | ok |
| fix-bug | gateway | 9 | dispatch:tool_dispatch | 2467 | 328 | 78 ms | ok |
| fix-bug | gateway | 10 | search:tool_search | 2456 | 621 | 182 ms | ok |
| fix-bug | gateway | 11 | describe:tool_describe | 2449 | 401 | 9 ms | ok |
| fix-bug | gateway | 12 | dispatch:tool_dispatch | 2463 | 163 | 11 ms | ok |
| fix-bug | gateway | 13 | search:tool_search | 2455 | 599 | 101 ms | ok |
| fix-bug | gateway | 14 | describe:tool_describe | 2448 | 901 | 7 ms | ok |
| fix-bug | gateway | 15 | dispatch:tool_dispatch | 2483 | 40 | 95 ms | ok |
| fix-bug | gateway | 16 | dispatch:tool_dispatch | 2467 | 315 | 60 ms | ok |
| fix-bug | gateway | 17 | search:tool_search | 2455 | 624 | 117 ms | ok |
| fix-bug | gateway | 18 | describe:tool_describe | 2448 | 1017 | 22 ms | ok |
| fix-bug | gateway | 19 | dispatch:tool_dispatch | 2467 | 508 | 662 ms | ok |
| fix-bug | gateway | 20 | search:tool_search | 2453 | 603 | 114 ms | ok |
| fix-bug | gateway | 21 | describe:tool_describe | 2448 | 1491 | 11 ms | ok |
| fix-bug | gateway | 22 | dispatch:tool_dispatch | 2493 | 223 | 15 ms | ok |
| fix-bug | coding | 1 | fs_list | 21227 | 509 | 50 ms | ok |
| fix-bug | coding | 2 | fs_grep | 21226 | 305 | 18 ms | ok |
| fix-bug | coding | 3 | fs_read | 21225 | 316 | 13 ms | ok |
| fix-bug | coding | 4 | test_detect | 21220 | 163 | 80 ms | ok |
| fix-bug | coding | 5 | fs_edit | 21241 | 40 | 70 ms | ok |
| fix-bug | coding | 6 | fs_read | 21225 | 324 | 68 ms | ok |
| fix-bug | coding | 7 | test_run | 21226 | 510 | 519 ms | ok |
| fix-bug | coding | 8 | memory_set | 21252 | 225 | 8 ms | ok |
| fix-bug | full | 1 | fs_list | 190971 | 512 | 101 ms | ok |
| fix-bug | full | 2 | fs_grep | 190970 | 304 | 106 ms | ok |
| fix-bug | full | 3 | fs_read | 190969 | 313 | 3 ms | ok |
| fix-bug | full | 4 | test_detect | 190964 | 162 | 15 ms | ok |
| fix-bug | full | 5 | fs_edit | 190985 | 39 | 11 ms | ok |
| fix-bug | full | 6 | fs_read | 190969 | 315 | 12 ms | ok |
| fix-bug | full | 7 | test_run | 190970 | 508 | 568 ms | ok |
| fix-bug | full | 8 | memory_set | 190996 | 221 | 13 ms | ok |
| repair-install | gateway | 1 | search:tool_search | 2454 | 665 | 263 ms | ok |
| repair-install | gateway | 2 | describe:tool_describe | 2449 | 221 | 56 ms | ok |
| repair-install | gateway | 3 | dispatch:tool_dispatch | 2452 | 8941 | 421 ms | ok |
| repair-install | gateway | 4 | search:tool_search | 2455 | 727 | 105 ms | ok |
| repair-install | gateway | 5 | describe:tool_describe | 2448 | 226 | 42 ms | ok |
| repair-install | gateway | 6 | dispatch:tool_dispatch | 2451 | 700 | 1199 ms | ok |
| repair-install | gateway | 7 | search:tool_search | 2455 | 604 | 198 ms | ok |
| repair-install | gateway | 8 | describe:tool_describe | 2448 | 835 | 41 ms | ok |
| repair-install | gateway | 9 | dispatch:tool_dispatch | 2464 | 274 | 80 ms | ok |
| repair-install | gateway | 10 | search:tool_search | 2455 | 629 | 211 ms | ok |
| repair-install | gateway | 11 | describe:tool_describe | 2448 | 667 | 14 ms | ok |
| repair-install | gateway | 12 | dispatch:tool_dispatch | 2479 | 40 | 108 ms | ok |
| repair-install | gateway | 13 | search:tool_search | 2454 | 589 | 152 ms | ok |
| repair-install | gateway | 14 | describe:tool_describe | 2448 | 790 | 19 ms | ok |
| repair-install | gateway | 15 | dispatch:tool_dispatch | 2468 | 321 | 16 ms | ok |
| repair-install | gateway | 16 | dispatch:tool_dispatch | 2451 | 700 | 688 ms | ok |
| repair-install | gateway | 17 | search:tool_search | 2453 | 589 | 84 ms | ok |
| repair-install | gateway | 18 | describe:tool_describe | 2448 | 1491 | 9 ms | ok |
| repair-install | gateway | 19 | dispatch:tool_dispatch | 2485 | 217 | 76 ms | ok |
| repair-install | gateway | 20 | search:tool_search | 2454 | 575 | 97 ms | ok |
| repair-install | gateway | 21 | describe:tool_describe | 2448 | 394 | 7 ms | ok |
| repair-install | gateway | 22 | dispatch:tool_dispatch | 2473 | 217 | 19 ms | ok |
| repair-install | coding | 1 | env_overview | 21209 | 8981 | 462 ms | ok |
| repair-install | coding | 2 | env_check | 21209 | 700 | 597 ms | ok |
| repair-install | coding | 3 | fs_list | 21223 | 277 | 9 ms | ok |
| repair-install | coding | 4 | fs_write | 21237 | 40 | 77 ms | ok |
| repair-install | coding | 5 | fs_read | 21226 | 299 | 48 ms | ok |
| repair-install | coding | 6 | env_check | 21209 | 700 | 609 ms | ok |
| repair-install | coding | 7 | memory_set | 21244 | 215 | 13 ms | ok |
| repair-install | coding | 8 | memory_get | 21231 | 215 | 7 ms | ok |
| repair-install | full | 1 | env_overview | 190954 | 9020 | 692 ms | ok |
| repair-install | full | 2 | env_check | 190954 | 700 | 764 ms | ok |
| repair-install | full | 3 | fs_list | 190967 | 272 | 70 ms | ok |
| repair-install | full | 4 | fs_write | 190981 | 39 | 50 ms | ok |
| repair-install | full | 5 | fs_read | 190970 | 311 | 52 ms | ok |
| repair-install | full | 6 | env_check | 190954 | 700 | 699 ms | ok |
| repair-install | full | 7 | memory_set | 190988 | 213 | 68 ms | ok |
| repair-install | full | 8 | memory_get | 190975 | 213 | 21 ms | ok |
| rescue-memory | gateway | 1 | search:tool_search | 2454 | 575 | 96 ms | ok |
| rescue-memory | gateway | 2 | describe:tool_describe | 2448 | 1385 | 22 ms | ok |
| rescue-memory | gateway | 3 | dispatch:tool_dispatch | 2476 | 299 | 104 ms | ok |
| rescue-memory | gateway | 4 | search:tool_search | 2454 | 577 | 138 ms | ok |
| rescue-memory | gateway | 5 | describe:tool_describe | 2448 | 394 | 11 ms | ok |
| rescue-memory | gateway | 6 | dispatch:tool_dispatch | 2476 | 242 | 11 ms | ok |
| rescue-memory | gateway | 7 | search:tool_search | 2453 | 573 | 241 ms | ok |
| rescue-memory | gateway | 8 | describe:tool_describe | 2448 | 1430 | 5 ms | ok |
| rescue-memory | gateway | 9 | dispatch:tool_dispatch | 2460 | 303 | 12 ms | ok |
| rescue-memory | gateway | 10 | search:tool_search | 2453 | 603 | 64 ms | ok |
| rescue-memory | gateway | 11 | describe:tool_describe | 2448 | 1491 | 5 ms | ok |
| rescue-memory | gateway | 12 | dispatch:tool_dispatch | 2507 | 254 | 10 ms | ok |
| rescue-memory | gateway | 13 | dispatch:tool_dispatch | 2477 | 254 | 7 ms | ok |
| rescue-memory | gateway | 14 | dispatch:tool_dispatch | 2462 | 428 | 13 ms | ok |
| rescue-memory | gateway | 15 | dispatch:tool_dispatch | 2477 | 302 | 10 ms | ok |
| rescue-memory | gateway | 16 | search:tool_search | 2455 | 630 | 104 ms | ok |
| rescue-memory | gateway | 17 | describe:tool_describe | 2448 | 667 | 33 ms | ok |
| rescue-memory | gateway | 18 | dispatch:tool_dispatch | 2483 | 41 | 25 ms | ok |
| rescue-memory | coding | 1 | memory_list | 21235 | 299 | 6 ms | ok |
| rescue-memory | coding | 2 | memory_get | 21234 | 242 | 37 ms | ok |
| rescue-memory | coding | 3 | memory_search | 21219 | 550 | 8 ms | ok |
| rescue-memory | coding | 4 | memory_set | 21266 | 256 | 8 ms | ok |
| rescue-memory | coding | 5 | memory_get | 21235 | 256 | 74 ms | ok |
| rescue-memory | coding | 6 | memory_search | 21221 | 675 | 94 ms | ok |
| rescue-memory | coding | 7 | memory_list | 21236 | 302 | 195 ms | ok |
| rescue-memory | coding | 8 | fs_write | 21241 | 41 | 44 ms | ok |
| rescue-memory | full | 1 | memory_list | 190979 | 296 | 32 ms | ok |
| rescue-memory | full | 2 | memory_get | 190978 | 242 | 20 ms | ok |
| rescue-memory | full | 3 | memory_search | 190964 | 794 | 28 ms | ok |
| rescue-memory | full | 4 | memory_set | 191010 | 252 | 16 ms | ok |
| rescue-memory | full | 5 | memory_get | 190979 | 252 | 24 ms | ok |
| rescue-memory | full | 6 | memory_search | 190966 | 916 | 314 ms | ok |
| rescue-memory | full | 7 | memory_list | 190980 | 299 | 18 ms | ok |
| rescue-memory | full | 8 | fs_write | 190985 | 40 | 4 ms | ok |
| two-source-report | gateway | 1 | search:tool_search | 2454 | 575 | 179 ms | ok |
| two-source-report | gateway | 2 | describe:tool_describe | 2448 | 1385 | 44 ms | ok |
| two-source-report | gateway | 3 | dispatch:tool_dispatch | 2477 | 411 | 21 ms | ok |
| two-source-report | gateway | 4 | search:tool_search | 2454 | 577 | 146 ms | ok |
| two-source-report | gateway | 5 | describe:tool_describe | 2448 | 394 | 10 ms | ok |
| two-source-report | gateway | 6 | dispatch:tool_dispatch | 2476 | 209 | 62 ms | ok |
| two-source-report | gateway | 7 | dispatch:tool_dispatch | 2476 | 211 | 24 ms | ok |
| two-source-report | gateway | 8 | search:tool_search | 2455 | 634 | 43 ms | ok |
| two-source-report | gateway | 9 | describe:tool_describe | 2448 | 667 | 10 ms | ok |
| two-source-report | gateway | 10 | dispatch:tool_dispatch | 2516 | 39 | 6 ms | ok |
| two-source-report | gateway | 11 | search:tool_search | 2454 | 588 | 88 ms | ok |
| two-source-report | gateway | 12 | describe:tool_describe | 2448 | 790 | 19 ms | ok |
| two-source-report | gateway | 13 | dispatch:tool_dispatch | 2467 | 335 | 85 ms | ok |
| two-source-report | gateway | 14 | search:tool_search | 2453 | 601 | 83 ms | ok |
| two-source-report | gateway | 15 | describe:tool_describe | 2448 | 1491 | 19 ms | ok |
| two-source-report | gateway | 16 | dispatch:tool_dispatch | 2497 | 231 | 12 ms | ok |
| two-source-report | gateway | 17 | dispatch:tool_dispatch | 2475 | 231 | 30 ms | ok |
| two-source-report | gateway | 18 | search:tool_search | 2455 | 604 | 36 ms | ok |
| two-source-report | gateway | 19 | describe:tool_describe | 2448 | 835 | 8 ms | ok |
| two-source-report | gateway | 20 | dispatch:tool_dispatch | 2466 | 320 | 9 ms | ok |
| two-source-report | coding | 1 | memory_list | 21236 | 411 | 29 ms | ok |
| two-source-report | coding | 2 | memory_get | 21234 | 209 | 10 ms | ok |
| two-source-report | coding | 3 | memory_get | 21234 | 211 | 7 ms | ok |
| two-source-report | coding | 4 | fs_write | 21274 | 39 | 53 ms | ok |
| two-source-report | coding | 5 | fs_read | 21225 | 339 | 4 ms | ok |
| two-source-report | coding | 6 | memory_set | 21256 | 229 | 17 ms | ok |
| two-source-report | coding | 7 | memory_get | 21233 | 229 | 18 ms | ok |
| two-source-report | coding | 8 | fs_list | 21225 | 321 | 9 ms | ok |
| two-source-report | full | 1 | memory_list | 190980 | 405 | 48 ms | ok |
| two-source-report | full | 2 | memory_get | 190978 | 207 | 4 ms | ok |
| two-source-report | full | 3 | memory_get | 190978 | 209 | 8 ms | ok |
| two-source-report | full | 4 | fs_write | 191018 | 38 | 11 ms | ok |
| two-source-report | full | 5 | fs_read | 190969 | 341 | 4 ms | ok |
| two-source-report | full | 6 | memory_set | 191000 | 227 | 7 ms | ok |
| two-source-report | full | 7 | memory_get | 190977 | 227 | 11 ms | ok |
| two-source-report | full | 8 | fs_list | 190969 | 319 | 7 ms | ok |
| consent-action | gateway | 1 | search:tool_search | 2453 | 602 | 122 ms | ok |
| consent-action | gateway | 2 | describe:tool_describe | 2448 | 1491 | 20 ms | ok |
| consent-action | gateway | 3 | dispatch:tool_dispatch | 2485 | 216 | 29 ms | ok |
| consent-action | gateway | 4 | search:tool_search | 2454 | 577 | 107 ms | ok |
| consent-action | gateway | 5 | describe:tool_describe | 2448 | 394 | 5 ms | ok |
| consent-action | gateway | 6 | dispatch:tool_dispatch | 2475 | 216 | 5 ms | ok |
| consent-action | gateway | 7 | search:tool_search | 2454 | 575 | 41 ms | ok |
| consent-action | gateway | 8 | describe:tool_describe | 2448 | 1385 | 2 ms | ok |
| consent-action | gateway | 9 | dispatch:tool_dispatch | 2476 | 296 | 13 ms | ok |
| consent-action | gateway | 10 | search:tool_search | 2454 | 569 | 91 ms | ok |
| consent-action | gateway | 11 | describe:tool_describe | 2448 | 390 | 8 ms | ok |
| consent-action | gateway | 12 | dispatch:tool_dispatch | 2475 | 176 | 48 ms | error |
| consent-action | gateway | 13 | dispatch:tool_dispatch | 2475 | 119 | 171 ms | error |
| consent-action | gateway | 14 | dispatch:tool_dispatch | 2475 | 39 | 215 ms | ok |
| consent-action | gateway | 15 | dispatch:tool_dispatch | 2475 | 98 | 22 ms | error |
| consent-action | gateway | 16 | dispatch:tool_dispatch | 2490 | 222 | 91 ms | ok |
| consent-action | gateway | 17 | dispatch:tool_dispatch | 2476 | 222 | 16 ms | ok |
| consent-action | coding | 1 | memory_set | 21243 | 216 | 6 ms | ok |
| consent-action | coding | 2 | memory_get | 21233 | 216 | 4 ms | ok |
| consent-action | coding | 3 | memory_list | 21235 | 296 | 43 ms | ok |
| consent-action | coding | 4 | memory_delete | 21233 | 176 | 4 ms | error |
| consent-action | coding | 5 | memory_delete | 21233 | 114 | 71 ms | error |
| consent-action | coding | 6 | memory_delete | 21233 | 39 | 41 ms | ok |
| consent-action | coding | 7 | memory_get | 21233 | 98 | 2 ms | error |
| consent-action | coding | 8 | memory_set | 21249 | 224 | 17 ms | ok |
| consent-action | coding | 9 | memory_get | 21234 | 224 | 7 ms | ok |
| consent-action | full | 1 | memory_set | 190987 | 214 | 8 ms | ok |
| consent-action | full | 2 | memory_get | 190977 | 214 | 3 ms | ok |
| consent-action | full | 3 | memory_list | 190979 | 293 | 78 ms | ok |
| consent-action | full | 4 | memory_delete | 190977 | 176 | 3 ms | error |
| consent-action | full | 5 | memory_delete | 190977 | 114 | 79 ms | error |
| consent-action | full | 6 | memory_delete | 190977 | 38 | 185 ms | ok |
| consent-action | full | 7 | memory_get | 190977 | 97 | 5 ms | error |
| consent-action | full | 8 | memory_set | 190993 | 222 | 9 ms | ok |
| consent-action | full | 9 | memory_get | 190978 | 222 | 50 ms | ok |

