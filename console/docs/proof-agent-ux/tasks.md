# Task cost evaluation (R15)

Five realistic tasks, 6-12 steps each, run against the real server in three profiles. Every token number comes from the server trace: `tools/list` results are measured into custom trace events, and `tools/call` events measure arguments and response content with `tokensMeasured: true`. The tokenizer is `gpt-tokenizer` r50k_base (lazy-loaded lighter BPE route; version in `tasks.json`).

Compared with R14: R14 counted `o200k_base` in this script on raw JSON-RPC/HTTP bodies. R15 uses the lighter `r50k_base` in the server, takes the schema from the server `tools/list` trace, input from measured arguments (without the JSON-RPC envelope), and output from measured response content (without the HTTP/JSON-RPC envelope). Those three differences explain the change in every row.

R15 vs R14 average total tokens per task: gateway 58,355 → 59,837 (+2.5%); coding 159,118 → 175,733 (+10.4%); full 1,353,728 → 1,613,267 (+19.2%).

| Task | Profile | Input tokens | Output tokens | Total tokens | Calls | Redundant | Time | Result |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | --- |
| Znajdź plik i popraw błąd | gateway | 56606 | 8873 | 65479 | 22 | 0 | 957 ms | ok |
| Znajdź plik i popraw błąd | coding | 167505 | 2089 | 169594 | 8 | 0 | 444 ms | ok |
| Znajdź plik i popraw błąd | full | 1569857 | 2072 | 1571929 | 8 | 0 | 495 ms | ok |
| Sprawdź stan instalacji i napraw | gateway | 56546 | 16980 | 73526 | 22 | 0 | 1033 ms | ok |
| Sprawdź stan instalacji i napraw | coding | 167450 | 11487 | 178937 | 8 | 0 | 594 ms | ok |
| Sprawdź stan instalacji i napraw | full | 1569805 | 11516 | 1581321 | 8 | 0 | 647 ms | ok |
| Uratuj pamięć i sprawdź jakość | gateway | 46374 | 6636 | 53010 | 18 | 0 | 450 ms | ok |
| Uratuj pamięć i sprawdź jakość | coding | 167546 | 2942 | 170488 | 8 | 0 | 241 ms | ok |
| Uratuj pamięć i sprawdź jakość | full | 1569900 | 3568 | 1573468 | 8 | 0 | 81 ms | ok |
| Przygotuj raport z dwóch źródeł | gateway | 51538 | 7085 | 58623 | 20 | 0 | 488 ms | ok |
| Przygotuj raport z dwóch źródeł | coding | 167576 | 1858 | 169434 | 8 | 0 | 88 ms | ok |
| Przygotuj raport z dwóch źródeł | full | 1569928 | 1841 | 1571769 | 8 | 0 | 62 ms | ok |
| Przejdź przez zgodę na akcję nieodwracalną | gateway | 43838 | 4707 | 48545 | 17 | 0 | 325 ms | ok |
| Przejdź przez zgodę na akcję nieodwracalną | coding | 188489 | 1724 | 190213 | 9 | 0 | 165 ms | ok |
| Przejdź przez zgodę na akcję nieodwracalną | full | 1766135 | 1714 | 1767849 | 9 | 0 | 440 ms | ok |

## Per-step measured tokens

| Task | Profile | Step | Tool | Input | Output | Time | OK |
| --- | --- | ---: | --- | ---: | ---: | ---: | --- |
| fix-bug | gateway | 1 | search:tool_search | 2569 | 182 | 228 ms | ok |
| fix-bug | gateway | 2 | describe:tool_describe | 2562 | 738 | 11 ms | ok |
| fix-bug | gateway | 3 | dispatch:tool_dispatch | 2582 | 360 | 24 ms | ok |
| fix-bug | gateway | 4 | search:tool_search | 2570 | 179 | 46 ms | ok |
| fix-bug | gateway | 5 | describe:tool_describe | 2563 | 912 | 5 ms | ok |
| fix-bug | gateway | 6 | dispatch:tool_dispatch | 2583 | 170 | 27 ms | ok |
| fix-bug | gateway | 7 | search:tool_search | 2568 | 181 | 41 ms | ok |
| fix-bug | gateway | 8 | describe:tool_describe | 2562 | 867 | 11 ms | ok |
| fix-bug | gateway | 9 | dispatch:tool_dispatch | 2581 | 263 | 30 ms | ok |
| fix-bug | gateway | 10 | search:tool_search | 2570 | 225 | 33 ms | ok |
| fix-bug | gateway | 11 | describe:tool_describe | 2563 | 374 | 5 ms | ok |
| fix-bug | gateway | 12 | dispatch:tool_dispatch | 2577 | 244 | 13 ms | ok |
| fix-bug | gateway | 13 | search:tool_search | 2569 | 183 | 46 ms | ok |
| fix-bug | gateway | 14 | describe:tool_describe | 2562 | 800 | 3 ms | ok |
| fix-bug | gateway | 15 | dispatch:tool_dispatch | 2597 | 40 | 16 ms | ok |
| fix-bug | gateway | 16 | dispatch:tool_dispatch | 2581 | 276 | 11 ms | ok |
| fix-bug | gateway | 17 | search:tool_search | 2569 | 185 | 30 ms | ok |
| fix-bug | gateway | 18 | describe:tool_describe | 2562 | 944 | 7 ms | ok |
| fix-bug | gateway | 19 | dispatch:tool_dispatch | 2581 | 425 | 289 ms | ok |
| fix-bug | gateway | 20 | search:tool_search | 2567 | 175 | 47 ms | ok |
| fix-bug | gateway | 21 | describe:tool_describe | 2562 | 854 | 7 ms | ok |
| fix-bug | gateway | 22 | dispatch:tool_dispatch | 2606 | 296 | 27 ms | ok |
| fix-bug | coding | 1 | fs_list | 20935 | 364 | 9 ms | ok |
| fix-bug | coding | 2 | fs_grep | 20934 | 171 | 34 ms | ok |
| fix-bug | coding | 3 | fs_read | 20933 | 263 | 7 ms | ok |
| fix-bug | coding | 4 | test_detect | 20928 | 247 | 14 ms | ok |
| fix-bug | coding | 5 | fs_edit | 20949 | 40 | 11 ms | ok |
| fix-bug | coding | 6 | fs_read | 20933 | 282 | 17 ms | ok |
| fix-bug | coding | 7 | test_run | 20934 | 426 | 328 ms | ok |
| fix-bug | coding | 8 | memory_set | 20959 | 296 | 24 ms | ok |
| fix-bug | full | 1 | fs_list | 196229 | 365 | 20 ms | ok |
| fix-bug | full | 2 | fs_grep | 196228 | 174 | 15 ms | ok |
| fix-bug | full | 3 | fs_read | 196227 | 260 | 15 ms | ok |
| fix-bug | full | 4 | test_detect | 196222 | 240 | 34 ms | ok |
| fix-bug | full | 5 | fs_edit | 196243 | 39 | 20 ms | ok |
| fix-bug | full | 6 | fs_read | 196227 | 276 | 28 ms | ok |
| fix-bug | full | 7 | test_run | 196228 | 426 | 348 ms | ok |
| fix-bug | full | 8 | memory_set | 196253 | 292 | 15 ms | ok |
| repair-install | gateway | 1 | search:tool_search | 2568 | 180 | 55 ms | ok |
| repair-install | gateway | 2 | describe:tool_describe | 2563 | 200 | 7 ms | ok |
| repair-install | gateway | 3 | dispatch:tool_dispatch | 2566 | 9111 | 140 ms | ok |
| repair-install | gateway | 4 | search:tool_search | 2569 | 365 | 41 ms | ok |
| repair-install | gateway | 5 | describe:tool_describe | 2562 | 478 | 6 ms | ok |
| repair-install | gateway | 6 | dispatch:tool_dispatch | 2565 | 700 | 234 ms | ok |
| repair-install | gateway | 7 | search:tool_search | 2569 | 182 | 33 ms | ok |
| repair-install | gateway | 8 | describe:tool_describe | 2562 | 738 | 7 ms | ok |
| repair-install | gateway | 9 | dispatch:tool_dispatch | 2578 | 126 | 8 ms | ok |
| repair-install | gateway | 10 | search:tool_search | 2569 | 230 | 35 ms | ok |
| repair-install | gateway | 11 | describe:tool_describe | 2562 | 564 | 4 ms | ok |
| repair-install | gateway | 12 | dispatch:tool_dispatch | 2593 | 40 | 32 ms | ok |
| repair-install | gateway | 13 | search:tool_search | 2568 | 181 | 30 ms | ok |
| repair-install | gateway | 14 | describe:tool_describe | 2562 | 867 | 20 ms | ok |
| repair-install | gateway | 15 | dispatch:tool_dispatch | 2582 | 267 | 23 ms | ok |
| repair-install | gateway | 16 | dispatch:tool_dispatch | 2565 | 700 | 184 ms | ok |
| repair-install | gateway | 17 | search:tool_search | 2567 | 175 | 36 ms | ok |
| repair-install | gateway | 18 | describe:tool_describe | 2562 | 854 | 7 ms | ok |
| repair-install | gateway | 19 | dispatch:tool_dispatch | 2598 | 288 | 25 ms | ok |
| repair-install | gateway | 20 | search:tool_search | 2568 | 179 | 71 ms | ok |
| repair-install | gateway | 21 | describe:tool_describe | 2562 | 345 | 16 ms | ok |
| repair-install | gateway | 22 | dispatch:tool_dispatch | 2586 | 210 | 19 ms | ok |
| repair-install | coding | 1 | env_overview | 20917 | 9150 | 108 ms | ok |
| repair-install | coding | 2 | env_check | 20917 | 700 | 154 ms | ok |
| repair-install | coding | 3 | fs_list | 20931 | 128 | 4 ms | ok |
| repair-install | coding | 4 | fs_write | 20945 | 40 | 14 ms | ok |
| repair-install | coding | 5 | fs_read | 20934 | 267 | 30 ms | ok |
| repair-install | coding | 6 | env_check | 20917 | 700 | 274 ms | ok |
| repair-install | coding | 7 | memory_set | 20951 | 290 | 6 ms | ok |
| repair-install | coding | 8 | memory_get | 20938 | 212 | 4 ms | ok |
| repair-install | full | 1 | env_overview | 196212 | 9188 | 175 ms | ok |
| repair-install | full | 2 | env_check | 196212 | 700 | 203 ms | ok |
| repair-install | full | 3 | fs_list | 196225 | 125 | 10 ms | ok |
| repair-install | full | 4 | fs_write | 196239 | 39 | 7 ms | ok |
| repair-install | full | 5 | fs_read | 196228 | 268 | 14 ms | ok |
| repair-install | full | 6 | env_check | 196212 | 700 | 215 ms | ok |
| repair-install | full | 7 | memory_set | 196245 | 286 | 15 ms | ok |
| repair-install | full | 8 | memory_get | 196232 | 210 | 8 ms | ok |
| rescue-memory | gateway | 1 | search:tool_search | 2568 | 178 | 49 ms | ok |
| rescue-memory | gateway | 2 | describe:tool_describe | 2562 | 729 | 6 ms | ok |
| rescue-memory | gateway | 3 | dispatch:tool_dispatch | 2589 | 296 | 55 ms | ok |
| rescue-memory | gateway | 4 | search:tool_search | 2568 | 179 | 46 ms | ok |
| rescue-memory | gateway | 5 | describe:tool_describe | 2562 | 345 | 3 ms | ok |
| rescue-memory | gateway | 6 | dispatch:tool_dispatch | 2589 | 241 | 16 ms | ok |
| rescue-memory | gateway | 7 | search:tool_search | 2567 | 172 | 31 ms | ok |
| rescue-memory | gateway | 8 | describe:tool_describe | 2562 | 903 | 7 ms | ok |
| rescue-memory | gateway | 9 | dispatch:tool_dispatch | 2574 | 340 | 20 ms | ok |
| rescue-memory | gateway | 10 | search:tool_search | 2567 | 175 | 59 ms | ok |
| rescue-memory | gateway | 11 | describe:tool_describe | 2562 | 854 | 6 ms | ok |
| rescue-memory | gateway | 12 | dispatch:tool_dispatch | 2620 | 337 | 25 ms | ok |
| rescue-memory | gateway | 13 | dispatch:tool_dispatch | 2590 | 251 | 20 ms | ok |
| rescue-memory | gateway | 14 | dispatch:tool_dispatch | 2576 | 502 | 30 ms | ok |
| rescue-memory | gateway | 15 | dispatch:tool_dispatch | 2590 | 299 | 24 ms | ok |
| rescue-memory | gateway | 16 | search:tool_search | 2569 | 230 | 26 ms | ok |
| rescue-memory | gateway | 17 | describe:tool_describe | 2562 | 564 | 9 ms | ok |
| rescue-memory | gateway | 18 | dispatch:tool_dispatch | 2597 | 41 | 18 ms | ok |
| rescue-memory | coding | 1 | memory_list | 20942 | 296 | 5 ms | ok |
| rescue-memory | coding | 2 | memory_get | 20941 | 238 | 3 ms | ok |
| rescue-memory | coding | 3 | memory_search | 20927 | 661 | 156 ms | ok |
| rescue-memory | coding | 4 | memory_set | 20973 | 335 | 35 ms | ok |
| rescue-memory | coding | 5 | memory_get | 20942 | 249 | 7 ms | ok |
| rescue-memory | coding | 6 | memory_search | 20929 | 823 | 13 ms | ok |
| rescue-memory | coding | 7 | memory_list | 20943 | 299 | 13 ms | ok |
| rescue-memory | coding | 8 | fs_write | 20949 | 41 | 9 ms | ok |
| rescue-memory | full | 1 | memory_list | 196236 | 293 | 12 ms | ok |
| rescue-memory | full | 2 | memory_get | 196235 | 240 | 3 ms | ok |
| rescue-memory | full | 3 | memory_search | 196222 | 979 | 7 ms | ok |
| rescue-memory | full | 4 | memory_set | 196267 | 333 | 24 ms | ok |
| rescue-memory | full | 5 | memory_get | 196236 | 249 | 6 ms | ok |
| rescue-memory | full | 6 | memory_search | 196224 | 1138 | 9 ms | ok |
| rescue-memory | full | 7 | memory_list | 196237 | 296 | 11 ms | ok |
| rescue-memory | full | 8 | fs_write | 196243 | 40 | 9 ms | ok |
| two-source-report | gateway | 1 | search:tool_search | 2568 | 178 | 41 ms | ok |
| two-source-report | gateway | 2 | describe:tool_describe | 2562 | 729 | 3 ms | ok |
| two-source-report | gateway | 3 | dispatch:tool_dispatch | 2590 | 405 | 31 ms | ok |
| two-source-report | gateway | 4 | search:tool_search | 2568 | 179 | 37 ms | ok |
| two-source-report | gateway | 5 | describe:tool_describe | 2562 | 345 | 6 ms | ok |
| two-source-report | gateway | 6 | dispatch:tool_dispatch | 2589 | 206 | 13 ms | ok |
| two-source-report | gateway | 7 | dispatch:tool_dispatch | 2589 | 206 | 8 ms | ok |
| two-source-report | gateway | 8 | search:tool_search | 2569 | 230 | 89 ms | ok |
| two-source-report | gateway | 9 | describe:tool_describe | 2562 | 564 | 6 ms | ok |
| two-source-report | gateway | 10 | dispatch:tool_dispatch | 2630 | 39 | 15 ms | ok |
| two-source-report | gateway | 11 | search:tool_search | 2568 | 181 | 36 ms | ok |
| two-source-report | gateway | 12 | describe:tool_describe | 2562 | 867 | 9 ms | ok |
| two-source-report | gateway | 13 | dispatch:tool_dispatch | 2581 | 302 | 12 ms | ok |
| two-source-report | gateway | 14 | search:tool_search | 2567 | 175 | 35 ms | ok |
| two-source-report | gateway | 15 | describe:tool_describe | 2562 | 854 | 10 ms | ok |
| two-source-report | gateway | 16 | dispatch:tool_dispatch | 2610 | 306 | 59 ms | ok |
| two-source-report | gateway | 17 | dispatch:tool_dispatch | 2588 | 224 | 17 ms | ok |
| two-source-report | gateway | 18 | search:tool_search | 2569 | 182 | 43 ms | ok |
| two-source-report | gateway | 19 | describe:tool_describe | 2562 | 738 | 4 ms | ok |
| two-source-report | gateway | 20 | dispatch:tool_dispatch | 2580 | 175 | 14 ms | ok |
| two-source-report | coding | 1 | memory_list | 20943 | 405 | 7 ms | ok |
| two-source-report | coding | 2 | memory_get | 20941 | 205 | 3 ms | ok |
| two-source-report | coding | 3 | memory_get | 20941 | 207 | 3 ms | ok |
| two-source-report | coding | 4 | fs_write | 20982 | 39 | 4 ms | ok |
| two-source-report | coding | 5 | fs_read | 20933 | 297 | 43 ms | ok |
| two-source-report | coding | 6 | memory_set | 20963 | 306 | 10 ms | ok |
| two-source-report | coding | 7 | memory_get | 20940 | 224 | 7 ms | ok |
| two-source-report | coding | 8 | fs_list | 20933 | 175 | 11 ms | ok |
| two-source-report | full | 1 | memory_list | 196237 | 399 | 14 ms | ok |
| two-source-report | full | 2 | memory_get | 196235 | 204 | 7 ms | ok |
| two-source-report | full | 3 | memory_get | 196235 | 206 | 3 ms | ok |
| two-source-report | full | 4 | fs_write | 196276 | 38 | 14 ms | ok |
| two-source-report | full | 5 | fs_read | 196227 | 296 | 5 ms | ok |
| two-source-report | full | 6 | memory_set | 196257 | 302 | 11 ms | ok |
| two-source-report | full | 7 | memory_get | 196234 | 222 | 3 ms | ok |
| two-source-report | full | 8 | fs_list | 196227 | 174 | 5 ms | ok |
| consent-action | gateway | 1 | search:tool_search | 2567 | 175 | 20 ms | ok |
| consent-action | gateway | 2 | describe:tool_describe | 2562 | 854 | 4 ms | ok |
| consent-action | gateway | 3 | dispatch:tool_dispatch | 2598 | 295 | 19 ms | ok |
| consent-action | gateway | 4 | search:tool_search | 2568 | 179 | 27 ms | ok |
| consent-action | gateway | 5 | describe:tool_describe | 2562 | 345 | 4 ms | ok |
| consent-action | gateway | 6 | dispatch:tool_dispatch | 2588 | 213 | 18 ms | ok |
| consent-action | gateway | 7 | search:tool_search | 2568 | 178 | 27 ms | ok |
| consent-action | gateway | 8 | describe:tool_describe | 2562 | 729 | 5 ms | ok |
| consent-action | gateway | 9 | dispatch:tool_dispatch | 2589 | 293 | 40 ms | ok |
| consent-action | gateway | 10 | search:tool_search | 2568 | 176 | 30 ms | ok |
| consent-action | gateway | 11 | describe:tool_describe | 2562 | 343 | 6 ms | ok |
| consent-action | gateway | 12 | dispatch:tool_dispatch | 2588 | 169 | 20 ms | error |
| consent-action | gateway | 13 | dispatch:tool_dispatch | 2588 | 105 | 30 ms | error |
| consent-action | gateway | 14 | dispatch:tool_dispatch | 2588 | 38 | 25 ms | ok |
| consent-action | gateway | 15 | dispatch:tool_dispatch | 2588 | 97 | 10 ms | error |
| consent-action | gateway | 16 | dispatch:tool_dispatch | 2603 | 301 | 27 ms | ok |
| consent-action | gateway | 17 | dispatch:tool_dispatch | 2589 | 217 | 13 ms | ok |
| consent-action | coding | 1 | memory_set | 20950 | 293 | 71 ms | ok |
| consent-action | coding | 2 | memory_get | 20940 | 211 | 3 ms | ok |
| consent-action | coding | 3 | memory_list | 20942 | 293 | 20 ms | ok |
| consent-action | coding | 4 | memory_delete | 20940 | 169 | 10 ms | error |
| consent-action | coding | 5 | memory_delete | 20940 | 105 | 18 ms | error |
| consent-action | coding | 6 | memory_delete | 20940 | 38 | 13 ms | ok |
| consent-action | coding | 7 | memory_get | 20940 | 97 | 11 ms | error |
| consent-action | coding | 8 | memory_set | 20956 | 301 | 14 ms | ok |
| consent-action | coding | 9 | memory_get | 20941 | 217 | 5 ms | ok |
| consent-action | full | 1 | memory_set | 196244 | 289 | 48 ms | ok |
| consent-action | full | 2 | memory_get | 196234 | 209 | 13 ms | ok |
| consent-action | full | 3 | memory_list | 196236 | 290 | 68 ms | ok |
| consent-action | full | 4 | memory_delete | 196234 | 169 | 44 ms | error |
| consent-action | full | 5 | memory_delete | 196234 | 112 | 30 ms | error |
| consent-action | full | 6 | memory_delete | 196234 | 37 | 72 ms | ok |
| consent-action | full | 7 | memory_get | 196234 | 96 | 6 ms | error |
| consent-action | full | 8 | memory_set | 196250 | 297 | 144 ms | ok |
| consent-action | full | 9 | memory_get | 196235 | 215 | 15 ms | ok |

