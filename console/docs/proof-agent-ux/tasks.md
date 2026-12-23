# Task cost evaluation (R15)

Five realistic tasks, 6-12 steps each, run against the real server in three profiles. Every token number comes from the server trace: `tools/list` results are measured into custom trace events, and `tools/call` events measure arguments and response content with `tokensMeasured: true`. The tokenizer is `gpt-tokenizer` r50k_base (lazy-loaded lighter BPE route; version in `tasks.json`).

Compared with R14: R14 counted `o200k_base` in this script on raw JSON-RPC/HTTP bodies. R15 uses the lighter `r50k_base` in the server, takes the schema from the server `tools/list` trace, input from measured arguments (without the JSON-RPC envelope), and output from measured response content (without the HTTP/JSON-RPC envelope). Those three differences explain the change in every row.

R15 vs R14 average total tokens per task: gateway 58,355 → 61,222 (+4.9%); coding 159,118 → 178,082 (+11.9%); full 1,353,728 → 1,553,678 (+14.8%).

| Task | Profile | Input tokens | Output tokens | Total tokens | Calls | Redundant | Time | Result |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | --- |
| Znajdź plik i popraw błąd | gateway | 54098 | 13077 | 67175 | 22 | 0 | 1781 ms | ok |
| Znajdź plik i popraw błąd | coding | 169841 | 2380 | 172221 | 8 | 0 | 1264 ms | ok |
| Znajdź plik i popraw błąd | full | 1511793 | 2372 | 1514165 | 8 | 0 | 654 ms | ok |
| Sprawdź stan instalacji i napraw | gateway | 54038 | 20322 | 74360 | 22 | 0 | 1762 ms | ok |
| Sprawdź stan instalacji i napraw | coding | 169786 | 11341 | 181127 | 8 | 0 | 1019 ms | ok |
| Sprawdź stan instalacji i napraw | full | 1511741 | 11386 | 1523127 | 8 | 0 | 747 ms | ok |
| Uratuj pamięć i sprawdź jakość | gateway | 44322 | 10428 | 54750 | 18 | 0 | 726 ms | ok |
| Uratuj pamięć i sprawdź jakość | coding | 169882 | 2586 | 172468 | 8 | 0 | 198 ms | ok |
| Uratuj pamięć i sprawdź jakość | full | 1511836 | 3046 | 1514882 | 8 | 0 | 261 ms | ok |
| Przygotuj raport z dwóch źródeł | gateway | 49258 | 11096 | 60354 | 20 | 0 | 937 ms | ok |
| Przygotuj raport z dwóch źródeł | coding | 169912 | 1975 | 171887 | 8 | 0 | 420 ms | ok |
| Przygotuj raport z dwóch źródeł | full | 1511864 | 1962 | 1513826 | 8 | 0 | 169 ms | ok |
| Przejdź przez zgodę na akcję nieodwracalną | gateway | 41900 | 7572 | 49472 | 17 | 0 | 1155 ms | ok |
| Przejdź przez zgodę na akcję nieodwracalną | coding | 191117 | 1591 | 192708 | 9 | 0 | 404 ms | ok |
| Przejdź przez zgodę na akcję nieodwracalną | full | 1700813 | 1579 | 1702392 | 9 | 0 | 759 ms | ok |

## Per-step measured tokens

| Task | Profile | Step | Tool | Input | Output | Time | OK |
| --- | --- | ---: | --- | ---: | ---: | ---: | --- |
| fix-bug | gateway | 1 | search:tool_search | 2455 | 604 | 291 ms | ok |
| fix-bug | gateway | 2 | describe:tool_describe | 2448 | 835 | 55 ms | ok |
| fix-bug | gateway | 3 | dispatch:tool_dispatch | 2468 | 501 | 32 ms | ok |
| fix-bug | gateway | 4 | search:tool_search | 2456 | 616 | 111 ms | ok |
| fix-bug | gateway | 5 | describe:tool_describe | 2449 | 1008 | 10 ms | ok |
| fix-bug | gateway | 6 | dispatch:tool_dispatch | 2469 | 304 | 12 ms | ok |
| fix-bug | gateway | 7 | search:tool_search | 2454 | 588 | 62 ms | ok |
| fix-bug | gateway | 8 | describe:tool_describe | 2448 | 790 | 132 ms | ok |
| fix-bug | gateway | 9 | dispatch:tool_dispatch | 2467 | 328 | 54 ms | ok |
| fix-bug | gateway | 10 | search:tool_search | 2456 | 621 | 55 ms | ok |
| fix-bug | gateway | 11 | describe:tool_describe | 2449 | 401 | 16 ms | ok |
| fix-bug | gateway | 12 | dispatch:tool_dispatch | 2463 | 162 | 57 ms | ok |
| fix-bug | gateway | 13 | search:tool_search | 2455 | 600 | 140 ms | ok |
| fix-bug | gateway | 14 | describe:tool_describe | 2448 | 901 | 26 ms | ok |
| fix-bug | gateway | 15 | dispatch:tool_dispatch | 2483 | 40 | 179 ms | ok |
| fix-bug | gateway | 16 | dispatch:tool_dispatch | 2467 | 314 | 15 ms | ok |
| fix-bug | gateway | 17 | search:tool_search | 2455 | 624 | 42 ms | ok |
| fix-bug | gateway | 18 | describe:tool_describe | 2448 | 1017 | 12 ms | ok |
| fix-bug | gateway | 19 | dispatch:tool_dispatch | 2467 | 507 | 381 ms | ok |
| fix-bug | gateway | 20 | search:tool_search | 2453 | 604 | 57 ms | ok |
| fix-bug | gateway | 21 | describe:tool_describe | 2448 | 1491 | 19 ms | ok |
| fix-bug | gateway | 22 | dispatch:tool_dispatch | 2492 | 221 | 23 ms | ok |
| fix-bug | coding | 1 | fs_list | 21227 | 509 | 23 ms | ok |
| fix-bug | coding | 2 | fs_grep | 21226 | 304 | 153 ms | ok |
| fix-bug | coding | 3 | fs_read | 21225 | 316 | 122 ms | ok |
| fix-bug | coding | 4 | test_detect | 21220 | 162 | 36 ms | ok |
| fix-bug | coding | 5 | fs_edit | 21241 | 40 | 29 ms | ok |
| fix-bug | coding | 6 | fs_read | 21225 | 324 | 57 ms | ok |
| fix-bug | coding | 7 | test_run | 21226 | 504 | 616 ms | ok |
| fix-bug | coding | 8 | memory_set | 21251 | 221 | 228 ms | ok |
| fix-bug | full | 1 | fs_list | 188971 | 512 | 38 ms | ok |
| fix-bug | full | 2 | fs_grep | 188970 | 304 | 60 ms | ok |
| fix-bug | full | 3 | fs_read | 188969 | 313 | 9 ms | ok |
| fix-bug | full | 4 | test_detect | 188964 | 161 | 29 ms | ok |
| fix-bug | full | 5 | fs_edit | 188985 | 39 | 19 ms | ok |
| fix-bug | full | 6 | fs_read | 188969 | 316 | 57 ms | ok |
| fix-bug | full | 7 | test_run | 188970 | 508 | 407 ms | ok |
| fix-bug | full | 8 | memory_set | 188995 | 219 | 35 ms | ok |
| repair-install | gateway | 1 | search:tool_search | 2454 | 665 | 140 ms | ok |
| repair-install | gateway | 2 | describe:tool_describe | 2449 | 221 | 24 ms | ok |
| repair-install | gateway | 3 | dispatch:tool_dispatch | 2452 | 8861 | 198 ms | ok |
| repair-install | gateway | 4 | search:tool_search | 2455 | 727 | 57 ms | ok |
| repair-install | gateway | 5 | describe:tool_describe | 2448 | 226 | 5 ms | ok |
| repair-install | gateway | 6 | dispatch:tool_dispatch | 2451 | 700 | 482 ms | ok |
| repair-install | gateway | 7 | search:tool_search | 2455 | 604 | 38 ms | ok |
| repair-install | gateway | 8 | describe:tool_describe | 2448 | 835 | 33 ms | ok |
| repair-install | gateway | 9 | dispatch:tool_dispatch | 2464 | 273 | 38 ms | ok |
| repair-install | gateway | 10 | search:tool_search | 2455 | 629 | 88 ms | ok |
| repair-install | gateway | 11 | describe:tool_describe | 2448 | 667 | 14 ms | ok |
| repair-install | gateway | 12 | dispatch:tool_dispatch | 2479 | 40 | 36 ms | ok |
| repair-install | gateway | 13 | search:tool_search | 2454 | 588 | 81 ms | ok |
| repair-install | gateway | 14 | describe:tool_describe | 2448 | 790 | 19 ms | ok |
| repair-install | gateway | 15 | dispatch:tool_dispatch | 2468 | 321 | 49 ms | ok |
| repair-install | gateway | 16 | dispatch:tool_dispatch | 2451 | 700 | 263 ms | ok |
| repair-install | gateway | 17 | search:tool_search | 2453 | 589 | 46 ms | ok |
| repair-install | gateway | 18 | describe:tool_describe | 2448 | 1491 | 7 ms | ok |
| repair-install | gateway | 19 | dispatch:tool_dispatch | 2484 | 213 | 28 ms | ok |
| repair-install | gateway | 20 | search:tool_search | 2454 | 575 | 77 ms | ok |
| repair-install | gateway | 21 | describe:tool_describe | 2448 | 394 | 15 ms | ok |
| repair-install | gateway | 22 | dispatch:tool_dispatch | 2472 | 213 | 24 ms | ok |
| repair-install | coding | 1 | env_overview | 21209 | 8900 | 269 ms | ok |
| repair-install | coding | 2 | env_check | 21209 | 700 | 218 ms | ok |
| repair-install | coding | 3 | fs_list | 21223 | 277 | 25 ms | ok |
| repair-install | coding | 4 | fs_write | 21237 | 40 | 152 ms | ok |
| repair-install | coding | 5 | fs_read | 21226 | 298 | 6 ms | ok |
| repair-install | coding | 6 | env_check | 21209 | 700 | 293 ms | ok |
| repair-install | coding | 7 | memory_set | 21243 | 213 | 48 ms | ok |
| repair-install | coding | 8 | memory_get | 21230 | 213 | 8 ms | ok |
| repair-install | full | 1 | env_overview | 188954 | 8938 | 127 ms | ok |
| repair-install | full | 2 | env_check | 188954 | 700 | 282 ms | ok |
| repair-install | full | 3 | fs_list | 188967 | 272 | 6 ms | ok |
| repair-install | full | 4 | fs_write | 188981 | 39 | 15 ms | ok |
| repair-install | full | 5 | fs_read | 188970 | 311 | 5 ms | ok |
| repair-install | full | 6 | env_check | 188954 | 700 | 292 ms | ok |
| repair-install | full | 7 | memory_set | 188987 | 213 | 13 ms | ok |
| repair-install | full | 8 | memory_get | 188974 | 213 | 7 ms | ok |
| rescue-memory | gateway | 1 | search:tool_search | 2454 | 575 | 61 ms | ok |
| rescue-memory | gateway | 2 | describe:tool_describe | 2448 | 1385 | 9 ms | ok |
| rescue-memory | gateway | 3 | dispatch:tool_dispatch | 2475 | 296 | 26 ms | ok |
| rescue-memory | gateway | 4 | search:tool_search | 2454 | 577 | 45 ms | ok |
| rescue-memory | gateway | 5 | describe:tool_describe | 2448 | 394 | 111 ms | ok |
| rescue-memory | gateway | 6 | dispatch:tool_dispatch | 2475 | 242 | 78 ms | ok |
| rescue-memory | gateway | 7 | search:tool_search | 2453 | 572 | 56 ms | ok |
| rescue-memory | gateway | 8 | describe:tool_describe | 2448 | 1430 | 9 ms | ok |
| rescue-memory | gateway | 9 | dispatch:tool_dispatch | 2460 | 300 | 95 ms | ok |
| rescue-memory | gateway | 10 | search:tool_search | 2453 | 603 | 48 ms | ok |
| rescue-memory | gateway | 11 | describe:tool_describe | 2448 | 1491 | 46 ms | ok |
| rescue-memory | gateway | 12 | dispatch:tool_dispatch | 2506 | 252 | 17 ms | ok |
| rescue-memory | gateway | 13 | dispatch:tool_dispatch | 2476 | 252 | 6 ms | ok |
| rescue-memory | gateway | 14 | dispatch:tool_dispatch | 2462 | 422 | 17 ms | ok |
| rescue-memory | gateway | 15 | dispatch:tool_dispatch | 2476 | 299 | 9 ms | ok |
| rescue-memory | gateway | 16 | search:tool_search | 2455 | 630 | 49 ms | ok |
| rescue-memory | gateway | 17 | describe:tool_describe | 2448 | 667 | 7 ms | ok |
| rescue-memory | gateway | 18 | dispatch:tool_dispatch | 2483 | 41 | 37 ms | ok |
| rescue-memory | coding | 1 | memory_list | 21234 | 296 | 31 ms | ok |
| rescue-memory | coding | 2 | memory_get | 21233 | 242 | 3 ms | ok |
| rescue-memory | coding | 3 | memory_search | 21219 | 541 | 19 ms | ok |
| rescue-memory | coding | 4 | memory_set | 21265 | 252 | 19 ms | ok |
| rescue-memory | coding | 5 | memory_get | 21234 | 252 | 6 ms | ok |
| rescue-memory | coding | 6 | memory_search | 21221 | 663 | 85 ms | ok |
| rescue-memory | coding | 7 | memory_list | 21235 | 299 | 18 ms | ok |
| rescue-memory | coding | 8 | fs_write | 21241 | 41 | 17 ms | ok |
| rescue-memory | full | 1 | memory_list | 188978 | 293 | 50 ms | ok |
| rescue-memory | full | 2 | memory_get | 188977 | 240 | 11 ms | ok |
| rescue-memory | full | 3 | memory_search | 188964 | 779 | 36 ms | ok |
| rescue-memory | full | 4 | memory_set | 189009 | 250 | 8 ms | ok |
| rescue-memory | full | 5 | memory_get | 188978 | 250 | 44 ms | ok |
| rescue-memory | full | 6 | memory_search | 188966 | 898 | 71 ms | ok |
| rescue-memory | full | 7 | memory_list | 188979 | 296 | 34 ms | ok |
| rescue-memory | full | 8 | fs_write | 188985 | 40 | 7 ms | ok |
| two-source-report | gateway | 1 | search:tool_search | 2454 | 575 | 50 ms | ok |
| two-source-report | gateway | 2 | describe:tool_describe | 2448 | 1385 | 26 ms | ok |
| two-source-report | gateway | 3 | dispatch:tool_dispatch | 2476 | 405 | 95 ms | ok |
| two-source-report | gateway | 4 | search:tool_search | 2454 | 577 | 108 ms | ok |
| two-source-report | gateway | 5 | describe:tool_describe | 2448 | 394 | 8 ms | ok |
| two-source-report | gateway | 6 | dispatch:tool_dispatch | 2475 | 207 | 72 ms | ok |
| two-source-report | gateway | 7 | dispatch:tool_dispatch | 2475 | 208 | 39 ms | ok |
| two-source-report | gateway | 8 | search:tool_search | 2455 | 629 | 56 ms | ok |
| two-source-report | gateway | 9 | describe:tool_describe | 2448 | 667 | 21 ms | ok |
| two-source-report | gateway | 10 | dispatch:tool_dispatch | 2516 | 39 | 10 ms | ok |
| two-source-report | gateway | 11 | search:tool_search | 2454 | 588 | 47 ms | ok |
| two-source-report | gateway | 12 | describe:tool_describe | 2448 | 790 | 7 ms | ok |
| two-source-report | gateway | 13 | dispatch:tool_dispatch | 2467 | 334 | 11 ms | ok |
| two-source-report | gateway | 14 | search:tool_search | 2453 | 593 | 78 ms | ok |
| two-source-report | gateway | 15 | describe:tool_describe | 2448 | 1491 | 23 ms | ok |
| two-source-report | gateway | 16 | dispatch:tool_dispatch | 2496 | 227 | 35 ms | ok |
| two-source-report | gateway | 17 | dispatch:tool_dispatch | 2474 | 227 | 26 ms | ok |
| two-source-report | gateway | 18 | search:tool_search | 2455 | 604 | 38 ms | ok |
| two-source-report | gateway | 19 | describe:tool_describe | 2448 | 835 | 18 ms | ok |
| two-source-report | gateway | 20 | dispatch:tool_dispatch | 2466 | 321 | 169 ms | ok |
| two-source-report | coding | 1 | memory_list | 21235 | 405 | 88 ms | ok |
| two-source-report | coding | 2 | memory_get | 21233 | 206 | 17 ms | ok |
| two-source-report | coding | 3 | memory_get | 21233 | 209 | 11 ms | ok |
| two-source-report | coding | 4 | fs_write | 21274 | 39 | 195 ms | ok |
| two-source-report | coding | 5 | fs_read | 21225 | 338 | 19 ms | ok |
| two-source-report | coding | 6 | memory_set | 21255 | 229 | 54 ms | ok |
| two-source-report | coding | 7 | memory_get | 21232 | 229 | 30 ms | ok |
| two-source-report | coding | 8 | fs_list | 21225 | 320 | 6 ms | ok |
| two-source-report | full | 1 | memory_list | 188979 | 399 | 89 ms | ok |
| two-source-report | full | 2 | memory_get | 188977 | 207 | 8 ms | ok |
| two-source-report | full | 3 | memory_get | 188977 | 208 | 8 ms | ok |
| two-source-report | full | 4 | fs_write | 189018 | 38 | 21 ms | ok |
| two-source-report | full | 5 | fs_read | 188969 | 341 | 7 ms | ok |
| two-source-report | full | 6 | memory_set | 188999 | 225 | 8 ms | ok |
| two-source-report | full | 7 | memory_get | 188976 | 225 | 16 ms | ok |
| two-source-report | full | 8 | fs_list | 188969 | 319 | 12 ms | ok |
| consent-action | gateway | 1 | search:tool_search | 2453 | 601 | 52 ms | ok |
| consent-action | gateway | 2 | describe:tool_describe | 2448 | 1491 | 33 ms | ok |
| consent-action | gateway | 3 | dispatch:tool_dispatch | 2484 | 214 | 19 ms | ok |
| consent-action | gateway | 4 | search:tool_search | 2454 | 577 | 59 ms | ok |
| consent-action | gateway | 5 | describe:tool_describe | 2448 | 394 | 15 ms | ok |
| consent-action | gateway | 6 | dispatch:tool_dispatch | 2474 | 214 | 20 ms | ok |
| consent-action | gateway | 7 | search:tool_search | 2454 | 576 | 84 ms | ok |
| consent-action | gateway | 8 | describe:tool_describe | 2448 | 1385 | 4 ms | ok |
| consent-action | gateway | 9 | dispatch:tool_dispatch | 2475 | 293 | 235 ms | ok |
| consent-action | gateway | 10 | search:tool_search | 2454 | 569 | 39 ms | ok |
| consent-action | gateway | 11 | describe:tool_describe | 2448 | 390 | 70 ms | ok |
| consent-action | gateway | 12 | dispatch:tool_dispatch | 2474 | 176 | 24 ms | error |
| consent-action | gateway | 13 | dispatch:tool_dispatch | 2474 | 113 | 73 ms | error |
| consent-action | gateway | 14 | dispatch:tool_dispatch | 2474 | 38 | 75 ms | ok |
| consent-action | gateway | 15 | dispatch:tool_dispatch | 2474 | 97 | 72 ms | error |
| consent-action | gateway | 16 | dispatch:tool_dispatch | 2489 | 222 | 196 ms | ok |
| consent-action | gateway | 17 | dispatch:tool_dispatch | 2475 | 222 | 85 ms | ok |
| consent-action | coding | 1 | memory_set | 21242 | 214 | 31 ms | ok |
| consent-action | coding | 2 | memory_get | 21232 | 214 | 35 ms | ok |
| consent-action | coding | 3 | memory_list | 21234 | 293 | 51 ms | ok |
| consent-action | coding | 4 | memory_delete | 21232 | 176 | 6 ms | error |
| consent-action | coding | 5 | memory_delete | 21232 | 115 | 24 ms | error |
| consent-action | coding | 6 | memory_delete | 21232 | 38 | 29 ms | ok |
| consent-action | coding | 7 | memory_get | 21232 | 97 | 5 ms | error |
| consent-action | coding | 8 | memory_set | 21248 | 222 | 36 ms | ok |
| consent-action | coding | 9 | memory_get | 21233 | 222 | 187 ms | ok |
| consent-action | full | 1 | memory_set | 188986 | 212 | 33 ms | ok |
| consent-action | full | 2 | memory_get | 188976 | 212 | 23 ms | ok |
| consent-action | full | 3 | memory_list | 188978 | 290 | 152 ms | ok |
| consent-action | full | 4 | memory_delete | 188976 | 176 | 8 ms | error |
| consent-action | full | 5 | memory_delete | 188976 | 120 | 75 ms | error |
| consent-action | full | 6 | memory_delete | 188976 | 37 | 13 ms | ok |
| consent-action | full | 7 | memory_get | 188976 | 96 | 208 ms | error |
| consent-action | full | 8 | memory_set | 188992 | 218 | 199 ms | ok |
| consent-action | full | 9 | memory_get | 188977 | 218 | 48 ms | ok |

