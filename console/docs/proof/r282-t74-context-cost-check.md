# R282 / T74 — executable context-cost checks and carried history (proof)

Date: 2026-12-19. Version stays 0.1.72; 384 tools in 52 groups, 88 test
suites, 7 client profiles, 20 hosts, 6 languages. No version bump, no new MCP
tool, no threshold, ranking, frozen set, harness or T55/T56/T65 number changed.
Added `console/scripts/context-cost-check.mts` (internal script, not an MCP
tool and not in the 384-tool catalogue), extended
`console/docs/context-cost-model.md` (section 4 carried history, renumbered
external evidence to 6 and reproduce to 7, note that the script is internal),
extended `console/tests/context-optimizer.test.ts` with the helper check (88
suites stay 88), CHANGELOG entry under `## 0.1.72`.

## Script

`console/scripts/context-cost-check.mts` recomputes all USD figures from the
stated token counts and prices:

- T55 schema tokens: full 190,610, gateway 2,533; input $2.00/M, output
  $8.00/M, cache write 1.25x = $2.50/M, cache read 0.10x = $0.20/M.
- Section 2: linear, write once, cached N = 10 / 20 / 50 and no-hit N = 10 per
  1,000 sessions, plus linear N = 10 / 20 / 50.
- Section 3: the R14 per-task input, output and call arrays (gateway, coding,
  full) for linear and cache h = 1 / 0.5 / 0, the averaged and per-1,000-task
  values, and the worked-example components.
- Section 4: growing history (`g = 42,800`, `N = 10`) and flat history
  (`H = 150,000` and `H = 193,300`) for the T65 full profile.

`--check` reads `console/docs/context-cost-model.md`, extracts every `$`
figure and fails if a doc figure matches no recomputed value within $0.01, or
if a recomputed value is missing from the doc (or off by more than a cent).

Run:

```
cd console
npx tsx scripts/context-cost-check.mts --check
```

Result: `PASS context cost check: 114 USD figures in
console/docs/context-cost-model.md match 59 recomputed values within $0.01`
(exit 0).

## Carried history arithmetic (section 4)

Full profile, N = 10 calls, schema 190,610 tokens, factor
`1.25 + 0.10 x 9 = 2.15`:

- Schema cached per 1,000 sessions: `190,610 x 2.15 x 2.00 / 1M x 1,000 =
  $819.623 -> $819.62` (unchanged in every row).
- Schema linear per 1,000 sessions: `$3,812.20` (unchanged).
- Growing history, g = 42,800 per call: average carried
  `9 x 42,800 / 2 = 192,600` tokens (Field Logic average 193,300). Sum factor
  `9 x 1.25 + 36 x 0.10 = 14.85`; history `42,800 x 14.85 x 2.00 / 1M x 1,000
  = $1,271.16`; total cached `$819.62 + $1,271.16 = $2,090.78`; linear history
  `42,800 x 45 x 2.00 / 1M x 1,000 = $3,852.00`, linear total
  `$3,812.20 + $3,852.00 = $7,664.20`. Schema share of cached total
  `819.623 / 2,090.783 = 39.2%`; cache saving `1 - 2,090.783 / 7,664.20 =
  72.7%`.
- Flat 150,000: history `150,000 x 2.15 x 2.00 / 1M x 1,000 = $645.00`;
  total cached `$1,464.62`; linear history `150,000 x 10 x 2.00 / 1M x 1,000 =
  $3,000.00`, linear total `$6,812.20`; schema share `56.0%`, saving `78.5%`.
- Flat 193,300: history `193,300 x 2.15 x 2.00 / 1M x 1,000 = $831.19`;
  total cached `$1,650.81`; linear history `193,300 x 10 x 2.00 / 1M x 1,000 =
  $3,866.00`, linear total `$7,678.20`; schema share `49.6%`, saving `78.5%`.
- None: schema `$819.62`, total cached `$819.62`, linear total `$3,812.20`,
  saving `78.5%`.

Evidence cited in section 4 (all already in
`console/docs/research/round28-2026-12.md`): Field Logic (2026-12-17: 916
transcripts, 711 sessions, 57,451 requests, 11.6B tokens, 11.1B re-read, median
starting context 42,800, average carried 193,300, 37% above 150K), TokenBill
(2026-12-18: eight servers 489-17,161 tokens per request, Notion 17,161,
caching cuts monthly cost by about 89%), Parasail (2026-12-16: 78% cache
coverage, two prefix-changing calls caused 52% of uncached input).

T56 stays linear until D13 (`real-model-eval.mts` has no cache or history
term); T55/T56/T65 tables are untouched.

## Checks

- `cd console && npx tsx scripts/context-cost-check.mts --check` -> exit 0.
- `cd console && npx tsx tests/context-optimizer.test.ts` -> exit 0 (`PASS
  R225 context optimizer ...`, R282 helper check inside).
- `cd console && npm run lint` -> exit 0.
- `cd agent-env-mcp-server && npm run verify:docs` -> exit 0 (29 files, 171
  links, 384 tools in 52 groups, 88 suites).
- root `MCP_AIO_DIR=. node scripts/check-facts.mjs` -> exit 0 (0.1.72, 384
  tools in 52 groups, 88 test suites, 7 client profiles).
- T55/T56/T65 docs and proofs have no diff; no frozen set, harness, threshold
  or profile changed; 382/52/88/7/20/6 unchanged; `console/p3/` untouched.
