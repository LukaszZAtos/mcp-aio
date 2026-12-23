# Task cost evaluation (R15)

Five realistic tasks, 6-12 steps each, run against the real server in three profiles. Every token number comes from the server trace: `tools/list` results are measured into custom trace events, and `tools/call` events measure arguments and response content with `tokensMeasured: true`. The tokenizer is `gpt-tokenizer` r50k_base (lazy-loaded lighter BPE route; version in `tasks.json`).

Compared with R14: R14 counted `o200k_base` in this script on raw JSON-RPC/HTTP bodies. R15 uses the lighter `r50k_base` in the server, takes the schema from the server `tools/list` trace, input from measured arguments (without the JSON-RPC envelope), and output from measured response content (without the HTTP/JSON-RPC envelope). Those three differences explain the change in every row.

R15 vs R14 average total tokens per task: gateway 58,355 → 61,228 (+4.9%); coding 159,118 → 178,086 (+11.9%); full 1,353,728 → 1,558,084 (+15.1%).

| Task | Profile | Input tokens | Output tokens | Total tokens | Calls | Redundant | Time | Result |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | --- |
| Znajdź plik i popraw błąd | gateway | 54098 | 13078 | 67176 | 22 | 0 | 1354 ms | ok |
| Znajdź plik i popraw błąd | coding | 169841 | 2385 | 172226 | 8 | 0 | 407 ms | ok |
| Znajdź plik i popraw błąd | full | 1516089 | 2370 | 1518459 | 8 | 0 | 410 ms | ok |
| Sprawdź stan instalacji i napraw | gateway | 54038 | 20346 | 74384 | 22 | 0 | 1380 ms | ok |
| Sprawdź stan instalacji i napraw | coding | 169786 | 11363 | 181149 | 8 | 0 | 599 ms | ok |
| Sprawdź stan instalacji i napraw | full | 1516037 | 11404 | 1527441 | 8 | 0 | 625 ms | ok |
| Uratuj pamięć i sprawdź jakość | gateway | 44322 | 10431 | 54753 | 18 | 0 | 708 ms | ok |
| Uratuj pamięć i sprawdź jakość | coding | 169882 | 2584 | 172466 | 8 | 0 | 329 ms | ok |
| Uratuj pamięć i sprawdź jakość | full | 1516132 | 3046 | 1519178 | 8 | 0 | 164 ms | ok |
| Przygotuj raport z dwóch źródeł | gateway | 49258 | 11098 | 60356 | 20 | 0 | 433 ms | ok |
| Przygotuj raport z dwóch źródeł | coding | 169912 | 1971 | 171883 | 8 | 0 | 81 ms | ok |
| Przygotuj raport z dwóch źródeł | full | 1516160 | 1961 | 1518121 | 8 | 0 | 123 ms | ok |
| Przejdź przez zgodę na akcję nieodwracalną | gateway | 41900 | 7572 | 49472 | 17 | 0 | 557 ms | ok |
| Przejdź przez zgodę na akcję nieodwracalną | coding | 191117 | 1589 | 192706 | 9 | 0 | 255 ms | ok |
| Przejdź przez zgodę na akcję nieodwracalną | full | 1705646 | 1577 | 1707223 | 9 | 0 | 285 ms | ok |

## Per-step measured tokens

| Task | Profile | Step | Tool | Input | Output | Time | OK |
| --- | --- | ---: | --- | ---: | ---: | ---: | --- |
| fix-bug | gateway | 1 | search:tool_search | 2455 | 604 | 167 ms | ok |
| fix-bug | gateway | 2 | describe:tool_describe | 2448 | 835 | 9 ms | ok |
| fix-bug | gateway | 3 | dispatch:tool_dispatch | 2468 | 501 | 24 ms | ok |
| fix-bug | gateway | 4 | search:tool_search | 2456 | 616 | 83 ms | ok |
| fix-bug | gateway | 5 | describe:tool_describe | 2449 | 1008 | 8 ms | ok |
| fix-bug | gateway | 6 | dispatch:tool_dispatch | 2469 | 304 | 82 ms | ok |
| fix-bug | gateway | 7 | search:tool_search | 2454 | 588 | 259 ms | ok |
| fix-bug | gateway | 8 | describe:tool_describe | 2448 | 790 | 21 ms | ok |
| fix-bug | gateway | 9 | dispatch:tool_dispatch | 2467 | 328 | 16 ms | ok |
| fix-bug | gateway | 10 | search:tool_search | 2456 | 621 | 72 ms | ok |
| fix-bug | gateway | 11 | describe:tool_describe | 2449 | 401 | 14 ms | ok |
| fix-bug | gateway | 12 | dispatch:tool_dispatch | 2463 | 162 | 82 ms | ok |
| fix-bug | gateway | 13 | search:tool_search | 2455 | 600 | 45 ms | ok |
| fix-bug | gateway | 14 | describe:tool_describe | 2448 | 901 | 11 ms | ok |
| fix-bug | gateway | 15 | dispatch:tool_dispatch | 2483 | 40 | 28 ms | ok |
| fix-bug | gateway | 16 | dispatch:tool_dispatch | 2467 | 315 | 32 ms | ok |
| fix-bug | gateway | 17 | search:tool_search | 2455 | 624 | 31 ms | ok |
| fix-bug | gateway | 18 | describe:tool_describe | 2448 | 1017 | 6 ms | ok |
| fix-bug | gateway | 19 | dispatch:tool_dispatch | 2467 | 507 | 293 ms | ok |
| fix-bug | gateway | 20 | search:tool_search | 2453 | 604 | 45 ms | ok |
| fix-bug | gateway | 21 | describe:tool_describe | 2448 | 1491 | 7 ms | ok |
| fix-bug | gateway | 22 | dispatch:tool_dispatch | 2492 | 221 | 19 ms | ok |
| fix-bug | coding | 1 | fs_list | 21227 | 509 | 16 ms | ok |
| fix-bug | coding | 2 | fs_grep | 21226 | 304 | 51 ms | ok |
| fix-bug | coding | 3 | fs_read | 21225 | 317 | 9 ms | ok |
| fix-bug | coding | 4 | test_detect | 21220 | 162 | 31 ms | ok |
| fix-bug | coding | 5 | fs_edit | 21241 | 40 | 20 ms | ok |
| fix-bug | coding | 6 | fs_read | 21225 | 324 | 16 ms | ok |
| fix-bug | coding | 7 | test_run | 21226 | 508 | 252 ms | ok |
| fix-bug | coding | 8 | memory_set | 21251 | 221 | 12 ms | ok |
| fix-bug | full | 1 | fs_list | 189508 | 512 | 16 ms | ok |
| fix-bug | full | 2 | fs_grep | 189507 | 304 | 26 ms | ok |
| fix-bug | full | 3 | fs_read | 189506 | 313 | 7 ms | ok |
| fix-bug | full | 4 | test_detect | 189501 | 161 | 11 ms | ok |
| fix-bug | full | 5 | fs_edit | 189522 | 39 | 8 ms | ok |
| fix-bug | full | 6 | fs_read | 189506 | 315 | 11 ms | ok |
| fix-bug | full | 7 | test_run | 189507 | 507 | 318 ms | ok |
| fix-bug | full | 8 | memory_set | 189532 | 219 | 13 ms | ok |
| repair-install | gateway | 1 | search:tool_search | 2454 | 666 | 73 ms | ok |
| repair-install | gateway | 2 | describe:tool_describe | 2449 | 221 | 22 ms | ok |
| repair-install | gateway | 3 | dispatch:tool_dispatch | 2452 | 8879 | 152 ms | ok |
| repair-install | gateway | 4 | search:tool_search | 2455 | 727 | 33 ms | ok |
| repair-install | gateway | 5 | describe:tool_describe | 2448 | 226 | 4 ms | ok |
| repair-install | gateway | 6 | dispatch:tool_dispatch | 2451 | 700 | 386 ms | ok |
| repair-install | gateway | 7 | search:tool_search | 2455 | 604 | 54 ms | ok |
| repair-install | gateway | 8 | describe:tool_describe | 2448 | 835 | 11 ms | ok |
| repair-install | gateway | 9 | dispatch:tool_dispatch | 2464 | 274 | 33 ms | ok |
| repair-install | gateway | 10 | search:tool_search | 2455 | 629 | 39 ms | ok |
| repair-install | gateway | 11 | describe:tool_describe | 2448 | 667 | 12 ms | ok |
| repair-install | gateway | 12 | dispatch:tool_dispatch | 2479 | 40 | 122 ms | ok |
| repair-install | gateway | 13 | search:tool_search | 2454 | 588 | 33 ms | ok |
| repair-install | gateway | 14 | describe:tool_describe | 2448 | 790 | 12 ms | ok |
| repair-install | gateway | 15 | dispatch:tool_dispatch | 2468 | 320 | 13 ms | ok |
| repair-install | gateway | 16 | dispatch:tool_dispatch | 2451 | 700 | 246 ms | ok |
| repair-install | gateway | 17 | search:tool_search | 2453 | 589 | 45 ms | ok |
| repair-install | gateway | 18 | describe:tool_describe | 2448 | 1491 | 11 ms | ok |
| repair-install | gateway | 19 | dispatch:tool_dispatch | 2484 | 215 | 12 ms | ok |
| repair-install | gateway | 20 | search:tool_search | 2454 | 576 | 41 ms | ok |
| repair-install | gateway | 21 | describe:tool_describe | 2448 | 394 | 10 ms | ok |
| repair-install | gateway | 22 | dispatch:tool_dispatch | 2472 | 215 | 16 ms | ok |
| repair-install | coding | 1 | env_overview | 21209 | 8918 | 131 ms | ok |
| repair-install | coding | 2 | env_check | 21209 | 700 | 218 ms | ok |
| repair-install | coding | 3 | fs_list | 21223 | 277 | 27 ms | ok |
| repair-install | coding | 4 | fs_write | 21237 | 40 | 38 ms | ok |
| repair-install | coding | 5 | fs_read | 21226 | 298 | 10 ms | ok |
| repair-install | coding | 6 | env_check | 21209 | 700 | 155 ms | ok |
| repair-install | coding | 7 | memory_set | 21243 | 215 | 14 ms | ok |
| repair-install | coding | 8 | memory_get | 21230 | 215 | 6 ms | ok |
| repair-install | full | 1 | env_overview | 189491 | 8956 | 163 ms | ok |
| repair-install | full | 2 | env_check | 189491 | 700 | 207 ms | ok |
| repair-install | full | 3 | fs_list | 189504 | 272 | 7 ms | ok |
| repair-install | full | 4 | fs_write | 189518 | 39 | 21 ms | ok |
| repair-install | full | 5 | fs_read | 189507 | 311 | 23 ms | ok |
| repair-install | full | 6 | env_check | 189491 | 700 | 186 ms | ok |
| repair-install | full | 7 | memory_set | 189524 | 213 | 10 ms | ok |
| repair-install | full | 8 | memory_get | 189511 | 213 | 8 ms | ok |
| rescue-memory | gateway | 1 | search:tool_search | 2454 | 575 | 36 ms | ok |
| rescue-memory | gateway | 2 | describe:tool_describe | 2448 | 1385 | 122 ms | ok |
| rescue-memory | gateway | 3 | dispatch:tool_dispatch | 2475 | 296 | 106 ms | ok |
| rescue-memory | gateway | 4 | search:tool_search | 2454 | 577 | 36 ms | ok |
| rescue-memory | gateway | 5 | describe:tool_describe | 2448 | 394 | 16 ms | ok |
| rescue-memory | gateway | 6 | dispatch:tool_dispatch | 2475 | 244 | 38 ms | ok |
| rescue-memory | gateway | 7 | search:tool_search | 2453 | 573 | 74 ms | ok |
| rescue-memory | gateway | 8 | describe:tool_describe | 2448 | 1430 | 8 ms | ok |
| rescue-memory | gateway | 9 | dispatch:tool_dispatch | 2460 | 300 | 35 ms | ok |
| rescue-memory | gateway | 10 | search:tool_search | 2453 | 603 | 64 ms | ok |
| rescue-memory | gateway | 11 | describe:tool_describe | 2448 | 1491 | 16 ms | ok |
| rescue-memory | gateway | 12 | dispatch:tool_dispatch | 2506 | 252 | 10 ms | ok |
| rescue-memory | gateway | 13 | dispatch:tool_dispatch | 2476 | 252 | 20 ms | ok |
| rescue-memory | gateway | 14 | dispatch:tool_dispatch | 2462 | 422 | 12 ms | ok |
| rescue-memory | gateway | 15 | dispatch:tool_dispatch | 2476 | 299 | 40 ms | ok |
| rescue-memory | gateway | 16 | search:tool_search | 2455 | 630 | 35 ms | ok |
| rescue-memory | gateway | 17 | describe:tool_describe | 2448 | 667 | 10 ms | ok |
| rescue-memory | gateway | 18 | dispatch:tool_dispatch | 2483 | 41 | 30 ms | ok |
| rescue-memory | coding | 1 | memory_list | 21234 | 296 | 80 ms | ok |
| rescue-memory | coding | 2 | memory_get | 21233 | 240 | 50 ms | ok |
| rescue-memory | coding | 3 | memory_search | 21219 | 541 | 25 ms | ok |
| rescue-memory | coding | 4 | memory_set | 21265 | 252 | 11 ms | ok |
| rescue-memory | coding | 5 | memory_get | 21234 | 252 | 6 ms | ok |
| rescue-memory | coding | 6 | memory_search | 21221 | 663 | 61 ms | ok |
| rescue-memory | coding | 7 | memory_list | 21235 | 299 | 78 ms | ok |
| rescue-memory | coding | 8 | fs_write | 21241 | 41 | 18 ms | ok |
| rescue-memory | full | 1 | memory_list | 189515 | 293 | 20 ms | ok |
| rescue-memory | full | 2 | memory_get | 189514 | 240 | 8 ms | ok |
| rescue-memory | full | 3 | memory_search | 189501 | 779 | 52 ms | ok |
| rescue-memory | full | 4 | memory_set | 189546 | 250 | 21 ms | ok |
| rescue-memory | full | 5 | memory_get | 189515 | 250 | 4 ms | ok |
| rescue-memory | full | 6 | memory_search | 189503 | 898 | 18 ms | ok |
| rescue-memory | full | 7 | memory_list | 189516 | 296 | 17 ms | ok |
| rescue-memory | full | 8 | fs_write | 189522 | 40 | 24 ms | ok |
| two-source-report | gateway | 1 | search:tool_search | 2454 | 576 | 32 ms | ok |
| two-source-report | gateway | 2 | describe:tool_describe | 2448 | 1385 | 5 ms | ok |
| two-source-report | gateway | 3 | dispatch:tool_dispatch | 2476 | 405 | 43 ms | ok |
| two-source-report | gateway | 4 | search:tool_search | 2454 | 577 | 44 ms | ok |
| two-source-report | gateway | 5 | describe:tool_describe | 2448 | 394 | 4 ms | ok |
| two-source-report | gateway | 6 | dispatch:tool_dispatch | 2475 | 208 | 14 ms | ok |
| two-source-report | gateway | 7 | dispatch:tool_dispatch | 2475 | 209 | 10 ms | ok |
| two-source-report | gateway | 8 | search:tool_search | 2455 | 629 | 29 ms | ok |
| two-source-report | gateway | 9 | describe:tool_describe | 2448 | 667 | 11 ms | ok |
| two-source-report | gateway | 10 | dispatch:tool_dispatch | 2516 | 39 | 18 ms | ok |
| two-source-report | gateway | 11 | search:tool_search | 2454 | 588 | 35 ms | ok |
| two-source-report | gateway | 12 | describe:tool_describe | 2448 | 790 | 3 ms | ok |
| two-source-report | gateway | 13 | dispatch:tool_dispatch | 2467 | 334 | 41 ms | ok |
| two-source-report | gateway | 14 | search:tool_search | 2453 | 593 | 47 ms | ok |
| two-source-report | gateway | 15 | describe:tool_describe | 2448 | 1491 | 18 ms | ok |
| two-source-report | gateway | 16 | dispatch:tool_dispatch | 2496 | 227 | 15 ms | ok |
| two-source-report | gateway | 17 | dispatch:tool_dispatch | 2474 | 227 | 15 ms | ok |
| two-source-report | gateway | 18 | search:tool_search | 2455 | 604 | 33 ms | ok |
| two-source-report | gateway | 19 | describe:tool_describe | 2448 | 835 | 3 ms | ok |
| two-source-report | gateway | 20 | dispatch:tool_dispatch | 2466 | 320 | 13 ms | ok |
| two-source-report | coding | 1 | memory_list | 21235 | 405 | 23 ms | ok |
| two-source-report | coding | 2 | memory_get | 21233 | 206 | 5 ms | ok |
| two-source-report | coding | 3 | memory_get | 21233 | 209 | 8 ms | ok |
| two-source-report | coding | 4 | fs_write | 21274 | 39 | 8 ms | ok |
| two-source-report | coding | 5 | fs_read | 21225 | 338 | 18 ms | ok |
| two-source-report | coding | 6 | memory_set | 21255 | 227 | 8 ms | ok |
| two-source-report | coding | 7 | memory_get | 21232 | 227 | 7 ms | ok |
| two-source-report | coding | 8 | fs_list | 21225 | 320 | 4 ms | ok |
| two-source-report | full | 1 | memory_list | 189516 | 399 | 38 ms | ok |
| two-source-report | full | 2 | memory_get | 189514 | 206 | 17 ms | ok |
| two-source-report | full | 3 | memory_get | 189514 | 208 | 14 ms | ok |
| two-source-report | full | 4 | fs_write | 189555 | 38 | 8 ms | ok |
| two-source-report | full | 5 | fs_read | 189506 | 341 | 10 ms | ok |
| two-source-report | full | 6 | memory_set | 189536 | 225 | 14 ms | ok |
| two-source-report | full | 7 | memory_get | 189513 | 225 | 13 ms | ok |
| two-source-report | full | 8 | fs_list | 189506 | 319 | 9 ms | ok |
| consent-action | gateway | 1 | search:tool_search | 2453 | 601 | 39 ms | ok |
| consent-action | gateway | 2 | describe:tool_describe | 2448 | 1491 | 9 ms | ok |
| consent-action | gateway | 3 | dispatch:tool_dispatch | 2484 | 216 | 16 ms | ok |
| consent-action | gateway | 4 | search:tool_search | 2454 | 578 | 62 ms | ok |
| consent-action | gateway | 5 | describe:tool_describe | 2448 | 394 | 9 ms | ok |
| consent-action | gateway | 6 | dispatch:tool_dispatch | 2474 | 216 | 11 ms | ok |
| consent-action | gateway | 7 | search:tool_search | 2454 | 576 | 38 ms | ok |
| consent-action | gateway | 8 | describe:tool_describe | 2448 | 1385 | 7 ms | ok |
| consent-action | gateway | 9 | dispatch:tool_dispatch | 2475 | 293 | 32 ms | ok |
| consent-action | gateway | 10 | search:tool_search | 2454 | 569 | 47 ms | ok |
| consent-action | gateway | 11 | describe:tool_describe | 2448 | 390 | 9 ms | ok |
| consent-action | gateway | 12 | dispatch:tool_dispatch | 2474 | 176 | 43 ms | error |
| consent-action | gateway | 13 | dispatch:tool_dispatch | 2474 | 112 | 85 ms | error |
| consent-action | gateway | 14 | dispatch:tool_dispatch | 2474 | 38 | 88 ms | ok |
| consent-action | gateway | 15 | dispatch:tool_dispatch | 2474 | 97 | 17 ms | error |
| consent-action | gateway | 16 | dispatch:tool_dispatch | 2489 | 220 | 26 ms | ok |
| consent-action | gateway | 17 | dispatch:tool_dispatch | 2475 | 220 | 19 ms | ok |
| consent-action | coding | 1 | memory_set | 21242 | 214 | 16 ms | ok |
| consent-action | coding | 2 | memory_get | 21232 | 214 | 7 ms | ok |
| consent-action | coding | 3 | memory_list | 21234 | 293 | 27 ms | ok |
| consent-action | coding | 4 | memory_delete | 21232 | 176 | 12 ms | error |
| consent-action | coding | 5 | memory_delete | 21232 | 117 | 89 ms | error |
| consent-action | coding | 6 | memory_delete | 21232 | 38 | 70 ms | ok |
| consent-action | coding | 7 | memory_get | 21232 | 97 | 14 ms | error |
| consent-action | coding | 8 | memory_set | 21248 | 220 | 14 ms | ok |
| consent-action | coding | 9 | memory_get | 21233 | 220 | 6 ms | ok |
| consent-action | full | 1 | memory_set | 189523 | 212 | 33 ms | ok |
| consent-action | full | 2 | memory_get | 189513 | 212 | 19 ms | ok |
| consent-action | full | 3 | memory_list | 189515 | 290 | 49 ms | ok |
| consent-action | full | 4 | memory_delete | 189513 | 176 | 4 ms | error |
| consent-action | full | 5 | memory_delete | 189513 | 114 | 72 ms | error |
| consent-action | full | 6 | memory_delete | 189513 | 37 | 83 ms | ok |
| consent-action | full | 7 | memory_get | 189513 | 96 | 3 ms | error |
| consent-action | full | 8 | memory_set | 189529 | 220 | 16 ms | ok |
| consent-action | full | 9 | memory_get | 189514 | 220 | 6 ms | ok |

