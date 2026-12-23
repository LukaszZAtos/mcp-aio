# Task cost evaluation (R15)

Five realistic tasks, 6-12 steps each, run against the real server in three profiles. Every token number comes from the server trace: `tools/list` results are measured into custom trace events, and `tools/call` events measure arguments and response content with `tokensMeasured: true`. The tokenizer is `gpt-tokenizer` r50k_base (lazy-loaded lighter BPE route; version in `tasks.json`).

Compared with R14: R14 counted `o200k_base` in this script on raw JSON-RPC/HTTP bodies. R15 uses the lighter `r50k_base` in the server, takes the schema from the server `tools/list` trace, input from measured arguments (without the JSON-RPC envelope), and output from measured response content (without the HTTP/JSON-RPC envelope). Those three differences explain the change in every row.

R15 vs R14 average total tokens per task: gateway 58,355 → 61,216 (+4.9%); coding 159,118 → 177,611 (+11.6%); full 1,353,728 → 1,545,988 (+14.2%).

| Task | Profile | Input tokens | Output tokens | Total tokens | Calls | Redundant | Time | Result |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | --- |
| Znajdź plik i popraw błąd | gateway | 54098 | 13081 | 67179 | 22 | 0 | 1481 ms | ok |
| Znajdź plik i popraw błąd | coding | 169385 | 2383 | 171768 | 8 | 0 | 551 ms | ok |
| Znajdź plik i popraw błąd | full | 1504297 | 2368 | 1506665 | 8 | 0 | 600 ms | ok |
| Sprawdź stan instalacji i napraw | gateway | 54038 | 20275 | 74313 | 22 | 0 | 2287 ms | ok |
| Sprawdź stan instalacji i napraw | coding | 169330 | 11312 | 180642 | 8 | 0 | 681 ms | ok |
| Sprawdź stan instalacji i napraw | full | 1504245 | 11352 | 1515597 | 8 | 0 | 756 ms | ok |
| Uratuj pamięć i sprawdź jakość | gateway | 44322 | 10436 | 54758 | 18 | 0 | 686 ms | ok |
| Uratuj pamięć i sprawdź jakość | coding | 169426 | 2586 | 172012 | 8 | 0 | 147 ms | ok |
| Uratuj pamięć i sprawdź jakość | full | 1504340 | 3049 | 1507389 | 8 | 0 | 216 ms | ok |
| Przygotuj raport z dwóch źródeł | gateway | 49258 | 11097 | 60355 | 20 | 0 | 637 ms | ok |
| Przygotuj raport z dwóch źródeł | coding | 169456 | 1977 | 171433 | 8 | 0 | 161 ms | ok |
| Przygotuj raport z dwóch źródeł | full | 1504368 | 1964 | 1506332 | 8 | 0 | 187 ms | ok |
| Przejdź przez zgodę na akcję nieodwracalną | gateway | 41900 | 7574 | 49474 | 17 | 0 | 644 ms | ok |
| Przejdź przez zgodę na akcję nieodwracalną | coding | 190604 | 1596 | 192200 | 9 | 0 | 262 ms | ok |
| Przejdź przez zgodę na akcję nieodwracalną | full | 1692380 | 1575 | 1693955 | 9 | 0 | 385 ms | ok |

## Per-step measured tokens

| Task | Profile | Step | Tool | Input | Output | Time | OK |
| --- | --- | ---: | --- | ---: | ---: | ---: | --- |
| fix-bug | gateway | 1 | search:tool_search | 2455 | 604 | 209 ms | ok |
| fix-bug | gateway | 2 | describe:tool_describe | 2448 | 835 | 23 ms | ok |
| fix-bug | gateway | 3 | dispatch:tool_dispatch | 2468 | 502 | 83 ms | ok |
| fix-bug | gateway | 4 | search:tool_search | 2456 | 617 | 113 ms | ok |
| fix-bug | gateway | 5 | describe:tool_describe | 2449 | 1008 | 29 ms | ok |
| fix-bug | gateway | 6 | dispatch:tool_dispatch | 2469 | 304 | 116 ms | ok |
| fix-bug | gateway | 7 | search:tool_search | 2454 | 588 | 51 ms | ok |
| fix-bug | gateway | 8 | describe:tool_describe | 2448 | 790 | 25 ms | ok |
| fix-bug | gateway | 9 | dispatch:tool_dispatch | 2467 | 328 | 55 ms | ok |
| fix-bug | gateway | 10 | search:tool_search | 2456 | 622 | 79 ms | ok |
| fix-bug | gateway | 11 | describe:tool_describe | 2449 | 401 | 8 ms | ok |
| fix-bug | gateway | 12 | dispatch:tool_dispatch | 2463 | 162 | 18 ms | ok |
| fix-bug | gateway | 13 | search:tool_search | 2455 | 600 | 44 ms | ok |
| fix-bug | gateway | 14 | describe:tool_describe | 2448 | 901 | 8 ms | ok |
| fix-bug | gateway | 15 | dispatch:tool_dispatch | 2483 | 40 | 36 ms | ok |
| fix-bug | gateway | 16 | dispatch:tool_dispatch | 2467 | 314 | 19 ms | ok |
| fix-bug | gateway | 17 | search:tool_search | 2455 | 624 | 123 ms | ok |
| fix-bug | gateway | 18 | describe:tool_describe | 2448 | 1017 | 9 ms | ok |
| fix-bug | gateway | 19 | dispatch:tool_dispatch | 2467 | 508 | 343 ms | ok |
| fix-bug | gateway | 20 | search:tool_search | 2453 | 604 | 55 ms | ok |
| fix-bug | gateway | 21 | describe:tool_describe | 2448 | 1491 | 6 ms | ok |
| fix-bug | gateway | 22 | dispatch:tool_dispatch | 2492 | 221 | 29 ms | ok |
| fix-bug | coding | 1 | fs_list | 21170 | 509 | 23 ms | ok |
| fix-bug | coding | 2 | fs_grep | 21169 | 304 | 15 ms | ok |
| fix-bug | coding | 3 | fs_read | 21168 | 316 | 13 ms | ok |
| fix-bug | coding | 4 | test_detect | 21163 | 162 | 20 ms | ok |
| fix-bug | coding | 5 | fs_edit | 21184 | 40 | 16 ms | ok |
| fix-bug | coding | 6 | fs_read | 21168 | 324 | 8 ms | ok |
| fix-bug | coding | 7 | test_run | 21169 | 505 | 354 ms | ok |
| fix-bug | coding | 8 | memory_set | 21194 | 223 | 102 ms | ok |
| fix-bug | full | 1 | fs_list | 188034 | 512 | 35 ms | ok |
| fix-bug | full | 2 | fs_grep | 188033 | 305 | 24 ms | ok |
| fix-bug | full | 3 | fs_read | 188032 | 313 | 11 ms | ok |
| fix-bug | full | 4 | test_detect | 188027 | 161 | 27 ms | ok |
| fix-bug | full | 5 | fs_edit | 188048 | 39 | 12 ms | ok |
| fix-bug | full | 6 | fs_read | 188032 | 315 | 16 ms | ok |
| fix-bug | full | 7 | test_run | 188033 | 504 | 463 ms | ok |
| fix-bug | full | 8 | memory_set | 188058 | 219 | 12 ms | ok |
| repair-install | gateway | 1 | search:tool_search | 2454 | 666 | 66 ms | ok |
| repair-install | gateway | 2 | describe:tool_describe | 2449 | 221 | 6 ms | ok |
| repair-install | gateway | 3 | dispatch:tool_dispatch | 2452 | 8827 | 267 ms | ok |
| repair-install | gateway | 4 | search:tool_search | 2455 | 714 | 38 ms | ok |
| repair-install | gateway | 5 | describe:tool_describe | 2448 | 226 | 8 ms | ok |
| repair-install | gateway | 6 | dispatch:tool_dispatch | 2451 | 700 | 1033 ms | ok |
| repair-install | gateway | 7 | search:tool_search | 2455 | 604 | 255 ms | ok |
| repair-install | gateway | 8 | describe:tool_describe | 2448 | 835 | 15 ms | ok |
| repair-install | gateway | 9 | dispatch:tool_dispatch | 2464 | 273 | 12 ms | ok |
| repair-install | gateway | 10 | search:tool_search | 2455 | 629 | 45 ms | ok |
| repair-install | gateway | 11 | describe:tool_describe | 2448 | 667 | 7 ms | ok |
| repair-install | gateway | 12 | dispatch:tool_dispatch | 2479 | 40 | 28 ms | ok |
| repair-install | gateway | 13 | search:tool_search | 2454 | 588 | 36 ms | ok |
| repair-install | gateway | 14 | describe:tool_describe | 2448 | 790 | 4 ms | ok |
| repair-install | gateway | 15 | dispatch:tool_dispatch | 2468 | 320 | 12 ms | ok |
| repair-install | gateway | 16 | dispatch:tool_dispatch | 2451 | 700 | 193 ms | ok |
| repair-install | gateway | 17 | search:tool_search | 2453 | 589 | 109 ms | ok |
| repair-install | gateway | 18 | describe:tool_describe | 2448 | 1491 | 10 ms | ok |
| repair-install | gateway | 19 | dispatch:tool_dispatch | 2484 | 213 | 35 ms | ok |
| repair-install | gateway | 20 | search:tool_search | 2454 | 575 | 56 ms | ok |
| repair-install | gateway | 21 | describe:tool_describe | 2448 | 394 | 13 ms | ok |
| repair-install | gateway | 22 | dispatch:tool_dispatch | 2472 | 213 | 39 ms | ok |
| repair-install | coding | 1 | env_overview | 21152 | 8866 | 176 ms | ok |
| repair-install | coding | 2 | env_check | 21152 | 700 | 260 ms | ok |
| repair-install | coding | 3 | fs_list | 21166 | 277 | 23 ms | ok |
| repair-install | coding | 4 | fs_write | 21180 | 40 | 11 ms | ok |
| repair-install | coding | 5 | fs_read | 21169 | 299 | 9 ms | ok |
| repair-install | coding | 6 | env_check | 21152 | 700 | 162 ms | ok |
| repair-install | coding | 7 | memory_set | 21186 | 215 | 18 ms | ok |
| repair-install | coding | 8 | memory_get | 21173 | 215 | 22 ms | ok |
| repair-install | full | 1 | env_overview | 188017 | 8904 | 308 ms | ok |
| repair-install | full | 2 | env_check | 188017 | 700 | 203 ms | ok |
| repair-install | full | 3 | fs_list | 188030 | 272 | 6 ms | ok |
| repair-install | full | 4 | fs_write | 188044 | 39 | 8 ms | ok |
| repair-install | full | 5 | fs_read | 188033 | 311 | 8 ms | ok |
| repair-install | full | 6 | env_check | 188017 | 700 | 186 ms | ok |
| repair-install | full | 7 | memory_set | 188050 | 213 | 20 ms | ok |
| repair-install | full | 8 | memory_get | 188037 | 213 | 17 ms | ok |
| rescue-memory | gateway | 1 | search:tool_search | 2454 | 575 | 92 ms | ok |
| rescue-memory | gateway | 2 | describe:tool_describe | 2448 | 1385 | 18 ms | ok |
| rescue-memory | gateway | 3 | dispatch:tool_dispatch | 2475 | 296 | 42 ms | ok |
| rescue-memory | gateway | 4 | search:tool_search | 2454 | 577 | 144 ms | ok |
| rescue-memory | gateway | 5 | describe:tool_describe | 2448 | 394 | 17 ms | ok |
| rescue-memory | gateway | 6 | dispatch:tool_dispatch | 2475 | 245 | 20 ms | ok |
| rescue-memory | gateway | 7 | search:tool_search | 2453 | 572 | 48 ms | ok |
| rescue-memory | gateway | 8 | describe:tool_describe | 2448 | 1430 | 9 ms | ok |
| rescue-memory | gateway | 9 | dispatch:tool_dispatch | 2460 | 300 | 38 ms | ok |
| rescue-memory | gateway | 10 | search:tool_search | 2453 | 604 | 49 ms | ok |
| rescue-memory | gateway | 11 | describe:tool_describe | 2448 | 1491 | 6 ms | ok |
| rescue-memory | gateway | 12 | dispatch:tool_dispatch | 2506 | 254 | 18 ms | ok |
| rescue-memory | gateway | 13 | dispatch:tool_dispatch | 2476 | 254 | 20 ms | ok |
| rescue-memory | gateway | 14 | dispatch:tool_dispatch | 2462 | 422 | 37 ms | ok |
| rescue-memory | gateway | 15 | dispatch:tool_dispatch | 2476 | 299 | 52 ms | ok |
| rescue-memory | gateway | 16 | search:tool_search | 2455 | 630 | 51 ms | ok |
| rescue-memory | gateway | 17 | describe:tool_describe | 2448 | 667 | 6 ms | ok |
| rescue-memory | gateway | 18 | dispatch:tool_dispatch | 2483 | 41 | 19 ms | ok |
| rescue-memory | coding | 1 | memory_list | 21177 | 296 | 26 ms | ok |
| rescue-memory | coding | 2 | memory_get | 21176 | 242 | 5 ms | ok |
| rescue-memory | coding | 3 | memory_search | 21162 | 541 | 21 ms | ok |
| rescue-memory | coding | 4 | memory_set | 21208 | 252 | 18 ms | ok |
| rescue-memory | coding | 5 | memory_get | 21177 | 252 | 5 ms | ok |
| rescue-memory | coding | 6 | memory_search | 21164 | 663 | 45 ms | ok |
| rescue-memory | coding | 7 | memory_list | 21178 | 299 | 17 ms | ok |
| rescue-memory | coding | 8 | fs_write | 21184 | 41 | 10 ms | ok |
| rescue-memory | full | 1 | memory_list | 188041 | 293 | 35 ms | ok |
| rescue-memory | full | 2 | memory_get | 188040 | 243 | 8 ms | ok |
| rescue-memory | full | 3 | memory_search | 188027 | 779 | 16 ms | ok |
| rescue-memory | full | 4 | memory_set | 188072 | 250 | 61 ms | ok |
| rescue-memory | full | 5 | memory_get | 188041 | 250 | 18 ms | ok |
| rescue-memory | full | 6 | memory_search | 188029 | 898 | 26 ms | ok |
| rescue-memory | full | 7 | memory_list | 188042 | 296 | 23 ms | ok |
| rescue-memory | full | 8 | fs_write | 188048 | 40 | 29 ms | ok |
| two-source-report | gateway | 1 | search:tool_search | 2454 | 575 | 35 ms | ok |
| two-source-report | gateway | 2 | describe:tool_describe | 2448 | 1385 | 29 ms | ok |
| two-source-report | gateway | 3 | dispatch:tool_dispatch | 2476 | 405 | 84 ms | ok |
| two-source-report | gateway | 4 | search:tool_search | 2454 | 577 | 75 ms | ok |
| two-source-report | gateway | 5 | describe:tool_describe | 2448 | 394 | 34 ms | ok |
| two-source-report | gateway | 6 | dispatch:tool_dispatch | 2475 | 208 | 16 ms | ok |
| two-source-report | gateway | 7 | dispatch:tool_dispatch | 2475 | 209 | 37 ms | ok |
| two-source-report | gateway | 8 | search:tool_search | 2455 | 629 | 37 ms | ok |
| two-source-report | gateway | 9 | describe:tool_describe | 2448 | 667 | 5 ms | ok |
| two-source-report | gateway | 10 | dispatch:tool_dispatch | 2516 | 39 | 23 ms | ok |
| two-source-report | gateway | 11 | search:tool_search | 2454 | 588 | 30 ms | ok |
| two-source-report | gateway | 12 | describe:tool_describe | 2448 | 790 | 9 ms | ok |
| two-source-report | gateway | 13 | dispatch:tool_dispatch | 2467 | 334 | 16 ms | ok |
| two-source-report | gateway | 14 | search:tool_search | 2453 | 593 | 47 ms | ok |
| two-source-report | gateway | 15 | describe:tool_describe | 2448 | 1491 | 12 ms | ok |
| two-source-report | gateway | 16 | dispatch:tool_dispatch | 2496 | 227 | 18 ms | ok |
| two-source-report | gateway | 17 | dispatch:tool_dispatch | 2474 | 227 | 36 ms | ok |
| two-source-report | gateway | 18 | search:tool_search | 2455 | 604 | 60 ms | ok |
| two-source-report | gateway | 19 | describe:tool_describe | 2448 | 835 | 5 ms | ok |
| two-source-report | gateway | 20 | dispatch:tool_dispatch | 2466 | 320 | 29 ms | ok |
| two-source-report | coding | 1 | memory_list | 21178 | 405 | 19 ms | ok |
| two-source-report | coding | 2 | memory_get | 21176 | 210 | 24 ms | ok |
| two-source-report | coding | 3 | memory_get | 21176 | 211 | 11 ms | ok |
| two-source-report | coding | 4 | fs_write | 21217 | 39 | 35 ms | ok |
| two-source-report | coding | 5 | fs_read | 21168 | 338 | 14 ms | ok |
| two-source-report | coding | 6 | memory_set | 21198 | 227 | 32 ms | ok |
| two-source-report | coding | 7 | memory_get | 21175 | 227 | 11 ms | ok |
| two-source-report | coding | 8 | fs_list | 21168 | 320 | 15 ms | ok |
| two-source-report | full | 1 | memory_list | 188042 | 399 | 34 ms | ok |
| two-source-report | full | 2 | memory_get | 188040 | 207 | 71 ms | ok |
| two-source-report | full | 3 | memory_get | 188040 | 210 | 22 ms | ok |
| two-source-report | full | 4 | fs_write | 188081 | 38 | 8 ms | ok |
| two-source-report | full | 5 | fs_read | 188032 | 341 | 18 ms | ok |
| two-source-report | full | 6 | memory_set | 188062 | 225 | 19 ms | ok |
| two-source-report | full | 7 | memory_get | 188039 | 225 | 8 ms | ok |
| two-source-report | full | 8 | fs_list | 188032 | 319 | 7 ms | ok |
| consent-action | gateway | 1 | search:tool_search | 2453 | 601 | 79 ms | ok |
| consent-action | gateway | 2 | describe:tool_describe | 2448 | 1491 | 16 ms | ok |
| consent-action | gateway | 3 | dispatch:tool_dispatch | 2484 | 214 | 34 ms | ok |
| consent-action | gateway | 4 | search:tool_search | 2454 | 577 | 38 ms | ok |
| consent-action | gateway | 5 | describe:tool_describe | 2448 | 394 | 8 ms | ok |
| consent-action | gateway | 6 | dispatch:tool_dispatch | 2474 | 214 | 11 ms | ok |
| consent-action | gateway | 7 | search:tool_search | 2454 | 576 | 51 ms | ok |
| consent-action | gateway | 8 | describe:tool_describe | 2448 | 1385 | 5 ms | ok |
| consent-action | gateway | 9 | dispatch:tool_dispatch | 2475 | 293 | 28 ms | ok |
| consent-action | gateway | 10 | search:tool_search | 2454 | 570 | 38 ms | ok |
| consent-action | gateway | 11 | describe:tool_describe | 2448 | 390 | 16 ms | ok |
| consent-action | gateway | 12 | dispatch:tool_dispatch | 2474 | 176 | 23 ms | error |
| consent-action | gateway | 13 | dispatch:tool_dispatch | 2474 | 118 | 193 ms | error |
| consent-action | gateway | 14 | dispatch:tool_dispatch | 2474 | 38 | 16 ms | ok |
| consent-action | gateway | 15 | dispatch:tool_dispatch | 2474 | 97 | 33 ms | error |
| consent-action | gateway | 16 | dispatch:tool_dispatch | 2489 | 220 | 14 ms | ok |
| consent-action | gateway | 17 | dispatch:tool_dispatch | 2475 | 220 | 41 ms | ok |
| consent-action | coding | 1 | memory_set | 21185 | 216 | 80 ms | ok |
| consent-action | coding | 2 | memory_get | 21175 | 216 | 11 ms | ok |
| consent-action | coding | 3 | memory_list | 21177 | 293 | 21 ms | ok |
| consent-action | coding | 4 | memory_delete | 21175 | 176 | 6 ms | error |
| consent-action | coding | 5 | memory_delete | 21175 | 120 | 28 ms | error |
| consent-action | coding | 6 | memory_delete | 21175 | 38 | 49 ms | ok |
| consent-action | coding | 7 | memory_get | 21175 | 97 | 17 ms | error |
| consent-action | coding | 8 | memory_set | 21191 | 220 | 44 ms | ok |
| consent-action | coding | 9 | memory_get | 21176 | 220 | 6 ms | ok |
| consent-action | full | 1 | memory_set | 188049 | 212 | 17 ms | ok |
| consent-action | full | 2 | memory_get | 188039 | 212 | 14 ms | ok |
| consent-action | full | 3 | memory_list | 188041 | 290 | 196 ms | ok |
| consent-action | full | 4 | memory_delete | 188039 | 176 | 11 ms | error |
| consent-action | full | 5 | memory_delete | 188039 | 116 | 22 ms | error |
| consent-action | full | 6 | memory_delete | 188039 | 37 | 48 ms | ok |
| consent-action | full | 7 | memory_get | 188039 | 96 | 38 ms | error |
| consent-action | full | 8 | memory_set | 188055 | 218 | 24 ms | ok |
| consent-action | full | 9 | memory_get | 188040 | 218 | 15 ms | ok |

