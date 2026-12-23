# Task cost evaluation (R15)

Five realistic tasks, 6-12 steps each, run against the real server in three profiles. Every token number comes from the server trace: `tools/list` results are measured into custom trace events, and `tools/call` events measure arguments and response content with `tokensMeasured: true`. The tokenizer is `gpt-tokenizer` r50k_base (lazy-loaded lighter BPE route; version in `tasks.json`).

Compared with R14: R14 counted `o200k_base` in this script on raw JSON-RPC/HTTP bodies. R15 uses the lighter `r50k_base` in the server, takes the schema from the server `tools/list` trace, input from measured arguments (without the JSON-RPC envelope), and output from measured response content (without the HTTP/JSON-RPC envelope). Those three differences explain the change in every row.

R15 vs R14 average total tokens per task: gateway 58,355 → 61,224 (+4.9%); coding 159,118 → 178,085 (+11.9%); full 1,353,728 → 1,553,774 (+14.8%).

| Task | Profile | Input tokens | Output tokens | Total tokens | Calls | Redundant | Time | Result |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | --- |
| Znajdź plik i popraw błąd | gateway | 54098 | 13077 | 67175 | 22 | 0 | 1999 ms | ok |
| Znajdź plik i popraw błąd | coding | 169841 | 2386 | 172227 | 8 | 0 | 550 ms | ok |
| Znajdź plik i popraw błąd | full | 1511889 | 2370 | 1514259 | 8 | 0 | 544 ms | ok |
| Sprawdź stan instalacji i napraw | gateway | 54038 | 20322 | 74360 | 22 | 0 | 1602 ms | ok |
| Sprawdź stan instalacji i napraw | coding | 169786 | 11341 | 181127 | 8 | 0 | 809 ms | ok |
| Sprawdź stan instalacji i napraw | full | 1511837 | 11382 | 1523219 | 8 | 0 | 1096 ms | ok |
| Uratuj pamięć i sprawdź jakość | gateway | 44322 | 10435 | 54757 | 18 | 0 | 670 ms | ok |
| Uratuj pamięć i sprawdź jakość | coding | 169882 | 2588 | 172470 | 8 | 0 | 85 ms | ok |
| Uratuj pamięć i sprawdź jakość | full | 1511932 | 3046 | 1514978 | 8 | 0 | 183 ms | ok |
| Przygotuj raport z dwóch źródeł | gateway | 49258 | 11100 | 60358 | 20 | 0 | 845 ms | ok |
| Przygotuj raport z dwóch źródeł | coding | 169912 | 1977 | 171889 | 8 | 0 | 299 ms | ok |
| Przygotuj raport z dwóch źródeł | full | 1511960 | 1962 | 1513922 | 8 | 0 | 277 ms | ok |
| Przejdź przez zgodę na akcję nieodwracalną | gateway | 41900 | 7570 | 49470 | 17 | 0 | 950 ms | ok |
| Przejdź przez zgodę na akcję nieodwracalną | coding | 191117 | 1593 | 192710 | 9 | 0 | 276 ms | ok |
| Przejdź przez zgodę na akcję nieodwracalną | full | 1700921 | 1572 | 1702493 | 9 | 0 | 178 ms | ok |

## Per-step measured tokens

| Task | Profile | Step | Tool | Input | Output | Time | OK |
| --- | --- | ---: | --- | ---: | ---: | ---: | --- |
| fix-bug | gateway | 1 | search:tool_search | 2455 | 604 | 344 ms | ok |
| fix-bug | gateway | 2 | describe:tool_describe | 2448 | 835 | 54 ms | ok |
| fix-bug | gateway | 3 | dispatch:tool_dispatch | 2468 | 501 | 66 ms | ok |
| fix-bug | gateway | 4 | search:tool_search | 2456 | 616 | 122 ms | ok |
| fix-bug | gateway | 5 | describe:tool_describe | 2449 | 1008 | 5 ms | ok |
| fix-bug | gateway | 6 | dispatch:tool_dispatch | 2469 | 304 | 31 ms | ok |
| fix-bug | gateway | 7 | search:tool_search | 2454 | 588 | 88 ms | ok |
| fix-bug | gateway | 8 | describe:tool_describe | 2448 | 790 | 20 ms | ok |
| fix-bug | gateway | 9 | dispatch:tool_dispatch | 2467 | 328 | 16 ms | ok |
| fix-bug | gateway | 10 | search:tool_search | 2456 | 621 | 82 ms | ok |
| fix-bug | gateway | 11 | describe:tool_describe | 2449 | 401 | 13 ms | ok |
| fix-bug | gateway | 12 | dispatch:tool_dispatch | 2463 | 162 | 57 ms | ok |
| fix-bug | gateway | 13 | search:tool_search | 2455 | 599 | 170 ms | ok |
| fix-bug | gateway | 14 | describe:tool_describe | 2448 | 901 | 8 ms | ok |
| fix-bug | gateway | 15 | dispatch:tool_dispatch | 2483 | 40 | 151 ms | ok |
| fix-bug | gateway | 16 | dispatch:tool_dispatch | 2467 | 314 | 47 ms | ok |
| fix-bug | gateway | 17 | search:tool_search | 2455 | 624 | 77 ms | ok |
| fix-bug | gateway | 18 | describe:tool_describe | 2448 | 1017 | 11 ms | ok |
| fix-bug | gateway | 19 | dispatch:tool_dispatch | 2467 | 506 | 488 ms | ok |
| fix-bug | gateway | 20 | search:tool_search | 2453 | 604 | 55 ms | ok |
| fix-bug | gateway | 21 | describe:tool_describe | 2448 | 1491 | 6 ms | ok |
| fix-bug | gateway | 22 | dispatch:tool_dispatch | 2492 | 223 | 88 ms | ok |
| fix-bug | coding | 1 | fs_list | 21227 | 509 | 39 ms | ok |
| fix-bug | coding | 2 | fs_grep | 21226 | 304 | 23 ms | ok |
| fix-bug | coding | 3 | fs_read | 21225 | 316 | 32 ms | ok |
| fix-bug | coding | 4 | test_detect | 21220 | 162 | 24 ms | ok |
| fix-bug | coding | 5 | fs_edit | 21241 | 40 | 47 ms | ok |
| fix-bug | coding | 6 | fs_read | 21225 | 324 | 4 ms | ok |
| fix-bug | coding | 7 | test_run | 21226 | 510 | 363 ms | ok |
| fix-bug | coding | 8 | memory_set | 21251 | 221 | 18 ms | ok |
| fix-bug | full | 1 | fs_list | 188983 | 512 | 26 ms | ok |
| fix-bug | full | 2 | fs_grep | 188982 | 304 | 75 ms | ok |
| fix-bug | full | 3 | fs_read | 188981 | 313 | 19 ms | ok |
| fix-bug | full | 4 | test_detect | 188976 | 161 | 17 ms | ok |
| fix-bug | full | 5 | fs_edit | 188997 | 39 | 48 ms | ok |
| fix-bug | full | 6 | fs_read | 188981 | 315 | 26 ms | ok |
| fix-bug | full | 7 | test_run | 188982 | 507 | 320 ms | ok |
| fix-bug | full | 8 | memory_set | 189007 | 219 | 13 ms | ok |
| repair-install | gateway | 1 | search:tool_search | 2454 | 665 | 37 ms | ok |
| repair-install | gateway | 2 | describe:tool_describe | 2449 | 221 | 6 ms | ok |
| repair-install | gateway | 3 | dispatch:tool_dispatch | 2452 | 8861 | 166 ms | ok |
| repair-install | gateway | 4 | search:tool_search | 2455 | 727 | 49 ms | ok |
| repair-install | gateway | 5 | describe:tool_describe | 2448 | 226 | 15 ms | ok |
| repair-install | gateway | 6 | dispatch:tool_dispatch | 2451 | 700 | 530 ms | ok |
| repair-install | gateway | 7 | search:tool_search | 2455 | 604 | 76 ms | ok |
| repair-install | gateway | 8 | describe:tool_describe | 2448 | 835 | 10 ms | ok |
| repair-install | gateway | 9 | dispatch:tool_dispatch | 2464 | 273 | 50 ms | ok |
| repair-install | gateway | 10 | search:tool_search | 2455 | 629 | 54 ms | ok |
| repair-install | gateway | 11 | describe:tool_describe | 2448 | 667 | 13 ms | ok |
| repair-install | gateway | 12 | dispatch:tool_dispatch | 2479 | 40 | 46 ms | ok |
| repair-install | gateway | 13 | search:tool_search | 2454 | 588 | 43 ms | ok |
| repair-install | gateway | 14 | describe:tool_describe | 2448 | 790 | 4 ms | ok |
| repair-install | gateway | 15 | dispatch:tool_dispatch | 2468 | 321 | 30 ms | ok |
| repair-install | gateway | 16 | dispatch:tool_dispatch | 2451 | 700 | 252 ms | ok |
| repair-install | gateway | 17 | search:tool_search | 2453 | 589 | 43 ms | ok |
| repair-install | gateway | 18 | describe:tool_describe | 2448 | 1491 | 12 ms | ok |
| repair-install | gateway | 19 | dispatch:tool_dispatch | 2484 | 213 | 65 ms | ok |
| repair-install | gateway | 20 | search:tool_search | 2454 | 575 | 74 ms | ok |
| repair-install | gateway | 21 | describe:tool_describe | 2448 | 394 | 8 ms | ok |
| repair-install | gateway | 22 | dispatch:tool_dispatch | 2472 | 213 | 19 ms | ok |
| repair-install | coding | 1 | env_overview | 21209 | 8900 | 157 ms | ok |
| repair-install | coding | 2 | env_check | 21209 | 700 | 269 ms | ok |
| repair-install | coding | 3 | fs_list | 21223 | 277 | 15 ms | ok |
| repair-install | coding | 4 | fs_write | 21237 | 40 | 6 ms | ok |
| repair-install | coding | 5 | fs_read | 21226 | 298 | 18 ms | ok |
| repair-install | coding | 6 | env_check | 21209 | 700 | 279 ms | ok |
| repair-install | coding | 7 | memory_set | 21243 | 213 | 58 ms | ok |
| repair-install | coding | 8 | memory_get | 21230 | 213 | 7 ms | ok |
| repair-install | full | 1 | env_overview | 188966 | 8938 | 220 ms | ok |
| repair-install | full | 2 | env_check | 188966 | 700 | 267 ms | ok |
| repair-install | full | 3 | fs_list | 188979 | 272 | 21 ms | ok |
| repair-install | full | 4 | fs_write | 188993 | 39 | 13 ms | ok |
| repair-install | full | 5 | fs_read | 188982 | 311 | 20 ms | ok |
| repair-install | full | 6 | env_check | 188966 | 700 | 514 ms | ok |
| repair-install | full | 7 | memory_set | 188999 | 211 | 19 ms | ok |
| repair-install | full | 8 | memory_get | 188986 | 211 | 22 ms | ok |
| rescue-memory | gateway | 1 | search:tool_search | 2454 | 575 | 43 ms | ok |
| rescue-memory | gateway | 2 | describe:tool_describe | 2448 | 1385 | 61 ms | ok |
| rescue-memory | gateway | 3 | dispatch:tool_dispatch | 2475 | 296 | 95 ms | ok |
| rescue-memory | gateway | 4 | search:tool_search | 2454 | 577 | 96 ms | ok |
| rescue-memory | gateway | 5 | describe:tool_describe | 2448 | 394 | 24 ms | ok |
| rescue-memory | gateway | 6 | dispatch:tool_dispatch | 2475 | 244 | 99 ms | ok |
| rescue-memory | gateway | 7 | search:tool_search | 2453 | 572 | 95 ms | ok |
| rescue-memory | gateway | 8 | describe:tool_describe | 2448 | 1430 | 10 ms | ok |
| rescue-memory | gateway | 9 | dispatch:tool_dispatch | 2460 | 300 | 10 ms | ok |
| rescue-memory | gateway | 10 | search:tool_search | 2453 | 603 | 63 ms | ok |
| rescue-memory | gateway | 11 | describe:tool_describe | 2448 | 1491 | 3 ms | ok |
| rescue-memory | gateway | 12 | dispatch:tool_dispatch | 2506 | 254 | 10 ms | ok |
| rescue-memory | gateway | 13 | dispatch:tool_dispatch | 2476 | 254 | 5 ms | ok |
| rescue-memory | gateway | 14 | dispatch:tool_dispatch | 2462 | 422 | 5 ms | ok |
| rescue-memory | gateway | 15 | dispatch:tool_dispatch | 2476 | 299 | 4 ms | ok |
| rescue-memory | gateway | 16 | search:tool_search | 2455 | 631 | 37 ms | ok |
| rescue-memory | gateway | 17 | describe:tool_describe | 2448 | 667 | 2 ms | ok |
| rescue-memory | gateway | 18 | dispatch:tool_dispatch | 2483 | 41 | 8 ms | ok |
| rescue-memory | coding | 1 | memory_list | 21234 | 296 | 54 ms | ok |
| rescue-memory | coding | 2 | memory_get | 21233 | 244 | 4 ms | ok |
| rescue-memory | coding | 3 | memory_search | 21219 | 541 | 5 ms | ok |
| rescue-memory | coding | 4 | memory_set | 21265 | 252 | 8 ms | ok |
| rescue-memory | coding | 5 | memory_get | 21234 | 252 | 3 ms | ok |
| rescue-memory | coding | 6 | memory_search | 21221 | 663 | 4 ms | ok |
| rescue-memory | coding | 7 | memory_list | 21235 | 299 | 4 ms | ok |
| rescue-memory | coding | 8 | fs_write | 21241 | 41 | 3 ms | ok |
| rescue-memory | full | 1 | memory_list | 188990 | 293 | 55 ms | ok |
| rescue-memory | full | 2 | memory_get | 188989 | 240 | 3 ms | ok |
| rescue-memory | full | 3 | memory_search | 188976 | 779 | 33 ms | ok |
| rescue-memory | full | 4 | memory_set | 189021 | 250 | 25 ms | ok |
| rescue-memory | full | 5 | memory_get | 188990 | 250 | 9 ms | ok |
| rescue-memory | full | 6 | memory_search | 188978 | 898 | 11 ms | ok |
| rescue-memory | full | 7 | memory_list | 188991 | 296 | 9 ms | ok |
| rescue-memory | full | 8 | fs_write | 188997 | 40 | 38 ms | ok |
| two-source-report | gateway | 1 | search:tool_search | 2454 | 575 | 99 ms | ok |
| two-source-report | gateway | 2 | describe:tool_describe | 2448 | 1385 | 21 ms | ok |
| two-source-report | gateway | 3 | dispatch:tool_dispatch | 2476 | 405 | 85 ms | ok |
| two-source-report | gateway | 4 | search:tool_search | 2454 | 577 | 95 ms | ok |
| two-source-report | gateway | 5 | describe:tool_describe | 2448 | 394 | 11 ms | ok |
| two-source-report | gateway | 6 | dispatch:tool_dispatch | 2475 | 206 | 18 ms | ok |
| two-source-report | gateway | 7 | dispatch:tool_dispatch | 2475 | 212 | 4 ms | ok |
| two-source-report | gateway | 8 | search:tool_search | 2455 | 630 | 85 ms | ok |
| two-source-report | gateway | 9 | describe:tool_describe | 2448 | 667 | 60 ms | ok |
| two-source-report | gateway | 10 | dispatch:tool_dispatch | 2516 | 39 | 56 ms | ok |
| two-source-report | gateway | 11 | search:tool_search | 2454 | 589 | 73 ms | ok |
| two-source-report | gateway | 12 | describe:tool_describe | 2448 | 790 | 13 ms | ok |
| two-source-report | gateway | 13 | dispatch:tool_dispatch | 2467 | 334 | 18 ms | ok |
| two-source-report | gateway | 14 | search:tool_search | 2453 | 593 | 89 ms | ok |
| two-source-report | gateway | 15 | describe:tool_describe | 2448 | 1491 | 2 ms | ok |
| two-source-report | gateway | 16 | dispatch:tool_dispatch | 2496 | 227 | 14 ms | ok |
| two-source-report | gateway | 17 | dispatch:tool_dispatch | 2474 | 227 | 46 ms | ok |
| two-source-report | gateway | 18 | search:tool_search | 2455 | 604 | 30 ms | ok |
| two-source-report | gateway | 19 | describe:tool_describe | 2448 | 835 | 7 ms | ok |
| two-source-report | gateway | 20 | dispatch:tool_dispatch | 2466 | 320 | 19 ms | ok |
| two-source-report | coding | 1 | memory_list | 21235 | 405 | 166 ms | ok |
| two-source-report | coding | 2 | memory_get | 21233 | 207 | 19 ms | ok |
| two-source-report | coding | 3 | memory_get | 21233 | 210 | 27 ms | ok |
| two-source-report | coding | 4 | fs_write | 21274 | 39 | 32 ms | ok |
| two-source-report | coding | 5 | fs_read | 21225 | 338 | 12 ms | ok |
| two-source-report | coding | 6 | memory_set | 21255 | 229 | 28 ms | ok |
| two-source-report | coding | 7 | memory_get | 21232 | 229 | 12 ms | ok |
| two-source-report | coding | 8 | fs_list | 21225 | 320 | 3 ms | ok |
| two-source-report | full | 1 | memory_list | 188991 | 399 | 5 ms | ok |
| two-source-report | full | 2 | memory_get | 188989 | 206 | 21 ms | ok |
| two-source-report | full | 3 | memory_get | 188989 | 208 | 63 ms | ok |
| two-source-report | full | 4 | fs_write | 189030 | 38 | 45 ms | ok |
| two-source-report | full | 5 | fs_read | 188981 | 341 | 8 ms | ok |
| two-source-report | full | 6 | memory_set | 189011 | 225 | 86 ms | ok |
| two-source-report | full | 7 | memory_get | 188988 | 225 | 34 ms | ok |
| two-source-report | full | 8 | fs_list | 188981 | 320 | 15 ms | ok |
| consent-action | gateway | 1 | search:tool_search | 2453 | 602 | 45 ms | ok |
| consent-action | gateway | 2 | describe:tool_describe | 2448 | 1491 | 39 ms | ok |
| consent-action | gateway | 3 | dispatch:tool_dispatch | 2484 | 214 | 14 ms | ok |
| consent-action | gateway | 4 | search:tool_search | 2454 | 577 | 157 ms | ok |
| consent-action | gateway | 5 | describe:tool_describe | 2448 | 394 | 3 ms | ok |
| consent-action | gateway | 6 | dispatch:tool_dispatch | 2474 | 214 | 16 ms | ok |
| consent-action | gateway | 7 | search:tool_search | 2454 | 575 | 117 ms | ok |
| consent-action | gateway | 8 | describe:tool_describe | 2448 | 1385 | 28 ms | ok |
| consent-action | gateway | 9 | dispatch:tool_dispatch | 2475 | 293 | 83 ms | ok |
| consent-action | gateway | 10 | search:tool_search | 2454 | 569 | 163 ms | ok |
| consent-action | gateway | 11 | describe:tool_describe | 2448 | 390 | 13 ms | ok |
| consent-action | gateway | 12 | dispatch:tool_dispatch | 2474 | 176 | 58 ms | error |
| consent-action | gateway | 13 | dispatch:tool_dispatch | 2474 | 115 | 191 ms | error |
| consent-action | gateway | 14 | dispatch:tool_dispatch | 2474 | 38 | 9 ms | ok |
| consent-action | gateway | 15 | dispatch:tool_dispatch | 2474 | 97 | 4 ms | error |
| consent-action | gateway | 16 | dispatch:tool_dispatch | 2489 | 220 | 6 ms | ok |
| consent-action | gateway | 17 | dispatch:tool_dispatch | 2475 | 220 | 4 ms | ok |
| consent-action | coding | 1 | memory_set | 21242 | 214 | 7 ms | ok |
| consent-action | coding | 2 | memory_get | 21232 | 214 | 10 ms | ok |
| consent-action | coding | 3 | memory_list | 21234 | 293 | 24 ms | ok |
| consent-action | coding | 4 | memory_delete | 21232 | 176 | 2 ms | error |
| consent-action | coding | 5 | memory_delete | 21232 | 117 | 39 ms | error |
| consent-action | coding | 6 | memory_delete | 21232 | 38 | 73 ms | ok |
| consent-action | coding | 7 | memory_get | 21232 | 97 | 80 ms | error |
| consent-action | coding | 8 | memory_set | 21248 | 222 | 9 ms | ok |
| consent-action | coding | 9 | memory_get | 21233 | 222 | 32 ms | ok |
| consent-action | full | 1 | memory_set | 188998 | 212 | 17 ms | ok |
| consent-action | full | 2 | memory_get | 188988 | 212 | 6 ms | ok |
| consent-action | full | 3 | memory_list | 188990 | 290 | 8 ms | ok |
| consent-action | full | 4 | memory_delete | 188988 | 176 | 28 ms | error |
| consent-action | full | 5 | memory_delete | 188988 | 113 | 51 ms | error |
| consent-action | full | 6 | memory_delete | 188988 | 37 | 11 ms | ok |
| consent-action | full | 7 | memory_get | 188988 | 96 | 3 ms | error |
| consent-action | full | 8 | memory_set | 189004 | 218 | 5 ms | ok |
| consent-action | full | 9 | memory_get | 188989 | 218 | 49 ms | ok |

