# R270 / T65 — cache-aware context cost addendum (proof)

Date: 2026-12-19. Version stays 0.1.72; 391 tools in 52 groups, 88 test
suites, 7 client profiles, 20 hosts, 6 languages. Docs only: no code, tool,
ranking, threshold, frozen set, harness number or existing measured table
changed. Added `console/docs/context-cost-model.md` and its link in
`console/docs/tool-search-quality.md`; CHANGELOG entry under `## 0.1.72`.

## Inputs (all quoted from the repo, unchanged)

- T55 schema tokens (`src/facts.ts` `MEASURED.manifest`, r50k_base, 391 tools):
  full 190,610; gateway 2,533 (5 entries).
- T55 USD table (unchanged): full $381.22, gateway $5.07, difference $376.15
  per 1,000 sessions at $2.00/M input, one schema load per session.
- R14 averages from `console/docs/proof-agent-ux/tasks.md` line 7 (o200k_base,
  raw bodies, unchanged): gateway 58,355; coding 159,118; full 1,353,728 total
  tokens per task.
- Current trace run of the same five R14 tasks/sessions (`r14-*`, r50k_base) in
  `console/docs/proof-agent-ux/tasks.md` and `tasks.json`:
  - gateway input 56,145 / 56,086 / 46,001 / 51,123 / 43,490; output 12,506 /
    19,688 / 8,790 / 9,929 / 6,394; calls 22 / 22 / 18 / 20 / 17.
  - coding input 164,994 / 164,940 / 165,039 / 165,069 / 185,672; output 2,356 /
    11,263 / 2,524 / 1,862 / 1,470; calls 8 / 8 / 8 / 8 / 9.
  - full input 1,525,058 / 1,525,007 / 1,525,105 / 1,525,133 / 1,715,744;
    output 2,344 / 11,305 / 3,000 / 1,851 / 1,461; calls 8 / 8 / 8 / 8 / 9.
  - schema tokens per call: gateway 2,533; coding 20,601; full 190,610.
- Assumed prices (stated in the doc, not a provider quote): input $2.00/M,
  output $8.00/M, cache write 1.25 x input = $2.50/M, cache read 0.10 x input
  = $0.20/M.

## Formula recomputation

Schema per 1,000 sessions, `schema x factor x 2.00 / 1,000,000 x 1,000`:

- Linear T55: full `190,610 x 1 x 2 x 1,000 / 1e6 = 381.22`; gateway
  `2,533 x 1 x 2 x 1,000 / 1e6 = 5.066 -> 5.07`.
- Write once (factor 1.25): full `190,610 x 1.25 x 2 x 1,000 / 1e6 = 476.525 ->
  476.53`; gateway `2,533 x 1.25 x 2 x 1,000 / 1e6 = 6.3325 -> 6.33`.
- N = 10 (factor `1.25 + 0.10 x 9 = 2.15`): full `190,610 x 2.15 x 2 x 1,000 /
  1e6 = 819.623 -> 819.62`; gateway `2,533 x 2.15 x 2 x 1,000 / 1e6 = 10.892 ->
  10.89`. Linear N = 10: full 3,812.20; gateway 50.66; saving
  `1 - 2.15/10 = 78.50%`.
- N = 20 (factor `1.25 + 0.10 x 19 = 3.15`): full `190,610 x 3.15 x 2 x 1,000 /
  1e6 = 1,200.843 -> 1,200.84`; gateway `2,533 x 3.15 x 2 x 1,000 / 1e6 =
  15.958 -> 15.96`. Linear: full 7,624.40; gateway 101.32; saving 84.25%.
- N = 50 (factor `1.25 + 0.10 x 49 = 6.15`): full `190,610 x 6.15 x 2 x 1,000 /
  1e6 = 2,344.503 -> 2,344.50`; gateway `2,533 x 6.15 x 2 x 1,000 / 1e6 =
  31.156 -> 31.16`. Linear: full 19,061.00; gateway 253.30; saving 87.70%.
- No cache hit, N = 10 (factor 12.5): full `190,610 x 12.5 x 2 x 1,000 / 1e6 =
  4,765.25`; gateway `2,533 x 12.5 x 2 x 1,000 / 1e6 = 63.325 -> 63.33`.
- Break-even `h = 0.25 x N / (1.15 x (N - 1))`: N = 2 -> 0.5/1.15 = 43.5%;
  N = 8 -> 2/(1.15 x 7) = 24.8%; N = 20 -> 5/(1.15 x 19) = 22.9%.

Multi-step averages over the five tasks (current trace run):

- gateway: avg input `252,845 / 5 = 50,569.0`; avg output `57,307 / 5 =
  11,461.4`; avg calls `99 / 5 = 19.8`; schema tokens `19.8 x 2,533 =
  50,153.4`; arguments `50,569.0 - 50,153.4 = 415.6`.
- coding: avg input `845,714 / 5 = 169,142.8`; avg output `19,475 / 5 =
  3,895.0`; avg calls `41 / 5 = 8.2`; schema `8.2 x 20,601 = 168,928.2`;
  arguments `214.6`.
- full: avg input `7,816,047 / 5 = 1,563,209.4`; avg output `19,961 / 5 =
  3,992.2`; avg calls `41 / 5 = 8.2`; schema `8.2 x 190,610 = 1,563,002.0`;
  arguments `207.4`.

Per-task average USD, `linear_i = input x 2/1e6 + output x 8/1e6`,
`cache_i(h) = schema x (1.25 + (N-1)(1.25(1-h) + 0.10h)) x 2/1e6 + args x
2/1e6 + output x 8/1e6`:

| Profile | Linear | h = 1 | h = 0.5 | h = 0 |
| --- | ---: | ---: | ---: | ---: |
| gateway | $0.192829 | $0.108379 | $0.163142 | $0.217906 |
| coding | $0.369446 | $0.112757 | $0.283333 | $0.453910 |
| full | $3.158356 | $0.783356 | $2.361607 | $3.939857 |

- gateway worked example (h = 1): schema factor `1.25 + 0.10 x 18.8 = 3.13`;
  `2,533 x 3.13 = 7,928.29` tokens x $2/M = $0.015857; arguments 415.6 x $2/M =
  $0.000831; output 11,461.4 x $8/M = $0.091691; total $0.108379. Linear:
  50,569 x $2/M = $0.101138 + $0.091691 = $0.192829.
- full worked example (h = 1): schema factor `1.25 + 0.10 x 7.2 = 1.97`;
  `190,610 x 1.97 = 375,501.7` tokens x $2/M = $0.751003; arguments 207.4 x
  $2/M = $0.000415; output 3,992.2 x $8/M = $0.031938; total $0.783356.
  Linear: 1,563,209.4 x $2/M = $3.126419 + $0.031938 = $3.158357.
- Saving at h = 1: gateway `1 - 0.108379/0.192829 = 43.80%`; coding
  `1 - 0.112757/0.369446 = 69.48%`; full `1 - 0.783356/3.158356 = 75.20%`.
- Per 1,000 tasks: gateway $192.83 vs $108.38; coding $369.45 vs $112.76;
  full $3,158.36 vs $783.36.
- Schema share of tokens: gateway `50,153.4 / 62,030.4 = 80.9%`; coding
  `168,928.2 / 173,037.8 = 97.6%`; full `1,563,002.0 / 1,567,201.6 = 99.7%`;
  linear ratio full/gateway `3.158356 / 0.192829 = 16.4x`.

The recomputation was run in Node against the same arrays and matches every USD
value in the doc to the shown decimal places.

## Checks

- T55 table and T56 fields untouched: `console/docs/proof/r258-t55-prompt-cache.md`
  and `console/docs/proof/r259-t56-cost-per-answer.md` have no diff; no test,
  script, threshold, frozen set, profile or tool changed.
- `cd agent-env-mcp-server && npm run verify:docs` -> exit 0.
- root `MCP_AIO_DIR=. node scripts/check-facts.mjs` -> exit 0 (0.1.72, 391
  tools in 52 groups, 88 test suites, 7 client profiles).
- No `npm test` needed: no code or test changed.
