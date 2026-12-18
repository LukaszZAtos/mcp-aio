# R218 / G2 Code Mode measurement

Generated: 2026-12-18T20:41:25.601Z
Frozen task set: `console/scripts/code-mode-tasks.mts` (10 tasks; SHA-256 `5ce22ae3394bec24ca28e579eb88308e878208e002410ce0ce7ea985851a94ae`).

## Method

- Ten deterministic tasks: chain, fan-out and mixed. Each task writes a file or memory note; success is checked on real state.
- Five variants: `gateway-dispatch` (tool_search + tool_describe + tool_dispatch loop), `gateway-code` (one `code_mode_exec` under gateway), `subset-code` (one `code_mode_exec` with a measured two-entry `tool_search` + `code_mode_exec` schema), `coding` and `full` (direct calls).
- Every token number comes from the server trace with `gpt-tokenizer r50k_base@4.1.2`. Model-visible input = schema tokens per outer call + measured arguments; output = measured response content. Inner calls made by `tool_dispatch`/`code_mode_exec` have `meta.dispatched=true` and are reported separately, not counted as model-visible tokens.
- The two-entry subset is a schema measurement only: no profile or tool was added, and its task calls run through the existing gateway endpoint.
- No live LLM was used. The plans are deterministic scripts, so this measures tool-call and token mechanics, not model reasoning accuracy.

## Schema tokens (measured)

| Schema | Tools | Tokens |
| --- | ---: | ---: |
| gateway | 5 | 2533 |
| subset (tool_search + code_mode_exec) | 2 | 1426 |
| coding | 40 | 20666 |
| full | 378 | 186280 |

Gateway recomputed with the same tokenizer on the raw tools/list result: 2857 tokens. Subset with only `{tools}`: 1102 tokens.

## Aggregate results

| Variant | Passed | Avg tokens/task | Avg input | Avg output | Avg model calls | Inner calls | Avg tool ms | Relative to gateway-dispatch | Saving vs gateway-dispatch | Relative to coding | Relative to full |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| gateway-dispatch | 10/10 | 40809 | 34553 | 6256 | 13.5 | 71 | 109 | 1× | 0% | 0.2744× | 0.0308× |
| gateway-code | 9/10 | 3319 | 2827 | 492 | 1 | 71 | 27 | 0.0813× | 91.9% | 0.0223× | 0.0025× |
| subset-code | 9/10 | 2212 | 1720 | 492 | 1 | 71 | 26 | 0.0542× | 94.6% | 0.0149× | 0.0017× |
| coding | 10/10 | 148702 | 146930 | 1772 | 7.1 | 0 | 20 | 3.6439× | -264.4% | 1× | 0.1123× |
| full | 10/10 | 1324541 | 1322783 | 1759 | 7.1 | 0 | 20 | 32.4574× | -3145.7% | 8.9074× | 1× |

## Per-task results

| Task | Kind | Variant | Tokens | Input | Output | Model calls | Inner calls | Tool ms | Result |
| --- | --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | --- |
| chain-fix-read-note | chain | gateway-dispatch | 30897 | 25563 | 5334 | 10 | 4 | 195 | ok |
| chain-fix-read-note | chain | gateway-code | 3103 | 2801 | 302 | 1 | 4 | 18 | ok |
| chain-fix-read-note | chain | subset-code | 1996 | 1694 | 302 | 1 | 4 | 14 | ok |
| chain-fix-read-note | chain | coding | 83667 | 82783 | 884 | 4 | 0 | 12 | ok |
| chain-fix-read-note | chain | full | 746117 | 745235 | 882 | 4 | 0 | 18 | ok |
| chain-grep-edit-note | chain | gateway-dispatch | 37625 | 30679 | 6946 | 12 | 4 | 113 | ok |
| chain-grep-edit-note | chain | gateway-code | 3164 | 2851 | 313 | 1 | 4 | 19 | ok |
| chain-grep-edit-note | chain | subset-code | 2057 | 1744 | 313 | 1 | 4 | 14 | ok |
| chain-grep-edit-note | chain | coding | 83696 | 82808 | 888 | 4 | 0 | 13 | ok |
| chain-grep-edit-note | chain | full | 746146 | 745260 | 886 | 4 | 0 | 12 | ok |
| chain-memory-copy | chain | gateway-dispatch | 39582 | 33243 | 6339 | 13 | 5 | 113 | ok |
| chain-memory-copy | chain | gateway-code | 3261 | 2900 | 361 | 1 | 5 | 16 | ok |
| chain-memory-copy | chain | subset-code | 2154 | 1793 | 361 | 1 | 5 | 22 | ok |
| chain-memory-copy | chain | coding | 104535 | 103498 | 1037 | 5 | 0 | 11 | ok |
| chain-memory-copy | chain | full | 932589 | 931563 | 1026 | 5 | 0 | 15 | ok |
| chain-config-update | chain | gateway-dispatch | 39845 | 33213 | 6632 | 13 | 5 | 112 | ok |
| chain-config-update | chain | gateway-code | 3208 | 2838 | 370 | 1 | 5 | 21 | ok |
| chain-config-update | chain | subset-code | 2101 | 1731 | 370 | 1 | 5 | 23 | ok |
| chain-config-update | chain | coding | 104342 | 103465 | 877 | 5 | 0 | 12 | ok |
| chain-config-update | chain | full | 932427 | 931530 | 897 | 5 | 0 | 15 | ok |
| fanout-read-files | fanout | gateway-dispatch | 44308 | 38432 | 5876 | 15 | 11 | 93 | ok |
| fanout-read-files | fanout | gateway-code | 3510 | 2793 | 717 | 1 | 11 | 40 | ok |
| fanout-read-files | fanout | subset-code | 2403 | 1686 | 717 | 1 | 11 | 47 | ok |
| fanout-read-files | fanout | coding | 230760 | 227586 | 3174 | 11 | 0 | 34 | ok |
| fanout-read-files | fanout | full | 2052466 | 2049329 | 3137 | 11 | 0 | 28 | ok |
| fanout-memory-search | fanout | gateway-dispatch | 47687 | 40997 | 6690 | 16 | 10 | 111 | ok |
| fanout-memory-search | fanout | gateway-code | 3481 | 2799 | 682 | 1 | 10 | 33 | ok |
| fanout-memory-search | fanout | subset-code | 2374 | 1692 | 682 | 1 | 10 | 30 | ok |
| fanout-memory-search | fanout | coding | 209758 | 206947 | 2811 | 10 | 0 | 27 | ok |
| fanout-memory-search | fanout | full | 1865836 | 1863078 | 2758 | 10 | 0 | 23 | ok |
| fanout-grep-read | fanout | gateway-dispatch | 39728 | 33270 | 6458 | 13 | 7 | 88 | ok |
| fanout-grep-read | fanout | gateway-code | 3272 | 2781 | 491 | 1 | 7 | 25 | ok |
| fanout-grep-read | fanout | subset-code | 2165 | 1674 | 491 | 1 | 7 | 23 | ok |
| fanout-grep-read | fanout | coding | 146997 | 144849 | 2148 | 7 | 0 | 22 | ok |
| fanout-grep-read | fanout | full | 1306300 | 1304140 | 2160 | 7 | 0 | 24 | ok |
| fanout-write-notes | fanout | gateway-dispatch | 36748 | 33354 | 3394 | 13 | 9 | 86 | ok |
| fanout-write-notes | fanout | gateway-code | 3337 | 2745 | 592 | 1 | 9 | 44 | ok |
| fanout-write-notes | fanout | subset-code | 2230 | 1638 | 592 | 1 | 9 | 41 | ok |
| fanout-write-notes | fanout | coding | 186803 | 186267 | 536 | 9 | 0 | 31 | ok |
| fanout-write-notes | fanout | full | 1677310 | 1676784 | 526 | 9 | 0 | 30 | ok |
| mixed-list-read-summary | mixed | gateway-dispatch | 42768 | 35834 | 6934 | 14 | 8 | 80 | ok |
| mixed-list-read-summary | mixed | gateway-code | 3403 | 2860 | 543 | 1 | 8 | 27 | ok |
| mixed-list-read-summary | mixed | subset-code | 2296 | 1753 | 543 | 1 | 8 | 23 | ok |
| mixed-list-read-summary | mixed | coding | 168341 | 165537 | 2804 | 8 | 0 | 19 | ok |
| mixed-list-read-summary | mixed | full | 1493240 | 1490441 | 2799 | 8 | 0 | 20 | ok |
| mixed-memory-report | mixed | gateway-dispatch | 48898 | 40944 | 7954 | 16 | 8 | 95 | ok |
| mixed-memory-report | mixed | gateway-code | 3455 | 2903 | 552 | 1 | 8 | 25 | FAIL: file report.txt misses "count=5 total=15" (got: count=5 total=20
); memory r218/mixed-memory-report/gateway-code/1797626478058/report/latest misses "total=15" |
| mixed-memory-report | mixed | subset-code | 2348 | 1796 | 552 | 1 | 8 | 22 | FAIL: file report.txt misses "count=5 total=15" (got: count=5 total=20
); memory r218/mixed-memory-report/subset-code/1797626478058/report/latest misses "total=15" |
| mixed-memory-report | mixed | coding | 168118 | 165561 | 2557 | 8 | 0 | 21 | ok |
| mixed-memory-report | mixed | full | 1492979 | 1490465 | 2514 | 8 | 0 | 18 | ok |

## Limits

- No live model: plans are deterministic scripts; the result does not measure whether a model writes correct Code Mode scripts or chooses the right variant.
- The task set is small (ten tasks) and uses only fs and memory tools; it does not cover approvals, network tools, large payloads or errors.
- `subset-code` uses the gateway endpoint; only the schema token count is hypothetical. A real two-entry profile would need a separate decision and would change profile counts.
- Schema tokens are charged per model-visible call, matching the R15 task-cost method; real hosts may cache or resend schemas differently.
- `r50k_base` is the repository tokenizer, not the vocabulary of every model; absolute numbers differ from other tokenizers, ratios are the useful signal.

