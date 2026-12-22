# R259 / T56 — cost-per-correct-answer fields in the real-model eval harness

Date: 2026-12-19. Version stays 0.1.72 with 387 tools in 52 groups, 88 test
suites, 7 client profiles, 20 hosts and 6 languages. No tool, ranking, limit,
threshold, site number or version change. The frozen 17-task set
(`console/scripts/real-model-eval-tasks.json`) and its `.sha256` sidecar are
unchanged: `77befb3a52bc0af57b75b68943da0fff168042adc7c0dde0e1bbe205264e5600`.

## What changed

- **Result schema (`console/scripts/lib/real-model-eval.mts`):**
  `RealModelEvalReport` now carries `inputTokens`, `outputTokens`,
  `estimatedCostUsd`, `priceAssumptions`, `correctTasks` and
  `costPerCorrectAnswer`, plus a `fixture` boolean that marks a `--fake` run.
  - `inputTokens` / `outputTokens` sum the per-task measured usage.
  - `correctTasks` equals `passed`.
  - `estimatedCostUsd = (inputTokens / 1,000,000) × inputUsdPer1M +
    (outputTokens / 1,000,000) × outputUsdPer1M`, rounded to 8 decimal places.
  - `priceAssumptions` holds `currency: "USD"`, `unit: "per 1M tokens"`,
    `inputUsdPer1M`, `outputUsdPer1M`, the source of the values, and a note
    that they are operator-supplied assumptions, not a provider quote.
  - `costPerCorrectAnswer = estimatedCostUsd / correctTasks`, or `null` when
    `correctTasks` is 0 (no division by zero, no invented number).
- **Price inputs:** `EVAL_MODEL_INPUT_PRICE_PER_1M` and
  `EVAL_MODEL_OUTPUT_PRICE_PER_1M` (USD per 1M tokens), or the CLI flags
  `--input-price-per-1m` and `--output-price-per-1m` (`resolvePriceAssumptions`).
  Missing and invalid (non-numeric or negative) prices throw a clear error.
  The CLI prints `real-model-eval: missing input price: ...` (or
  `missing output price: ...`) and exits 2; the library throws the same
  message from `resolvePriceAssumptions` and from `runEvaluation` when the
  price assumptions are absent or invalid. No price is guessed or defaulted.
- **CLI and reports (`console/scripts/real-model-eval.mts`):** the console line
  now prints `correctTasks`, `inputTokens`, `outputTokens`, `estimatedCostUsd`,
  `priceAssumptions`, `costPerCorrectAnswer` and `fixture`; the Markdown report
  adds the same fields and labels a fake run `FAKE fixture (not a real model
  measurement)` / `(fixture tokens, not a model bill)`.
- **Validation:** `validateReport` requires the new fields, checks
  `correctTasks === passed`, the token sums, the cost formula, the
  `costPerCorrectAnswer` rule and the `fixture` boolean, and rejects missing or
  inconsistent values.
- **Docs:** `console/docs/tool-search-quality.md` has the section
  **Cost per correct answer (R259 / T56)** with the fields, price variables and
  flags, the missing-price error rule and the `--fake` check command. The site
  `#quality` section still shows `pending key`; `src/quality-eval-data.ts` was
  not changed.
- **Tests:** `console/tests/tool-search-quality.test.ts` (existing suite, suite
  count stays 88) checks price parsing and overrides, the clear missing-input,
  missing-output and invalid-price errors, the cost fields and cost formula on
  the fixture report, the fixture label, `costPerCorrectAnswer: null` for a
  fully failing fixture run, the hard failure of a run without price
  assumptions, and the new validation errors.

## `--fake` run with fixture label

From `console/`:

```
EVAL_MODEL_INPUT_PRICE_PER_1M=0.15 EVAL_MODEL_OUTPUT_PRICE_PER_1M=0.6 \
  npx tsx scripts/real-model-eval.mts --fake --output /tmp/r259-fake.json --md /tmp/r259-fake.md
```

Exit 0. Console output:

```
real-model-eval: tasks=17 sha256=77befb3a52bc0af57b75b68943da0fff168042adc7c0dde0e1bbe205264e5600 model=gpt-4o-mini temperature=0 maxTokens=1600 mode=gateway
real-model-eval: FAKE fixture (not a real model measurement) passed=17/17 correctTasks=17 average=1 tokensPerTask=521 inputTokens=680 outputTokens=8182 estimatedCostUsd=0.0050112 priceAssumptions=input:0.15/output:0.6 USD per 1M tokens costPerCorrectAnswer=0.00029478 msPerTask=73 failures=0 fixture=true sha256=77befb3a52bc0af57b75b68943da0fff168042adc7c0dde0e1bbe205264e5600
```

Result JSON fields (same run): `"fixture": true`, `"correctTasks": 17`,
`"inputTokens": 680`, `"outputTokens": 8182`,
`"estimatedCostUsd": 0.0050112`,
`"priceAssumptions": { "currency": "USD", "unit": "per 1M tokens",
"inputUsdPer1M": 0.15, "outputUsdPer1M": 0.6, "source":
"operator-supplied via EVAL_MODEL_INPUT_PRICE_PER_1M/EVAL_MODEL_OUTPUT_PRICE_PER_1M
or --input-price-per-1m/--output-price-per-1m", "note": "Price assumptions are
not a provider quote; estimatedCostUsd applies them to the measured input and
output tokens." }`, `"costPerCorrectAnswer": 0.00029478`.

Check: `(680 / 1e6) × 0.15 + (8182 / 1e6) × 0.6 = 0.000102 + 0.0049092 =
0.0050112`; `0.0050112 / 17 = 0.000294776...` → `0.00029478`. These are
fixture tokens, not a model measurement or a model bill.

## Missing price error

From `console/` with both price variables unset:

```
$ npx tsx scripts/real-model-eval.mts --fake --output /tmp/r259-noprice.json --md /tmp/r259-noprice.md
real-model-eval: tasks=17 sha256=77befb3a52bc0af57b75b68943da0fff168042adc7c0dde0e1bbe205264e5600 model=gpt-4o-mini temperature=0 maxTokens=1600 mode=gateway
real-model-eval: missing input price: set EVAL_MODEL_INPUT_PRICE_PER_1M (USD per 1M input tokens) or pass --input-price-per-1m <usd-per-1m>; no price is guessed
```

Exit 2; no result file is written. The unit test also checks the missing
output price error (`missing output price: set EVAL_MODEL_OUTPUT_PRICE_PER_1M
...`) and rejects `free` and `-1` as `invalid input price`.

## Honest pending state (D13)

`EVAL_MODEL_API_KEY` and `OPENAI_API_KEY` are not set. A real run without
`--fake` still exits 2 with `pending key` before any price check or model call.
The site `#quality` data and tests were not changed and still show
`pending key`; no real-model run was made.

## Gates

| Gate | Result |
| --- | --- |
| `console/`: `npm run lint` (`tsc --noEmit`) | PASS, exit 0 |
| `console/`: `tsx tests/tool-search-quality.test.ts` | PASS, exit 0 (includes R259 T56 cost checks) |
| `console/`: `--fake` run with prices | PASS, exit 0, 17/17 fixture, fields and fixture label present |
| `console/`: `--fake` run without prices | exit 2, `missing input price: ...`, no guessed price, no result file |
| `console/`: `npm test` | PASS, all 60 entries exit 0 (run in staged loops because one invocation exceeds the 5-minute command limit) |
| `console/`: `npm run security:scan` | PASS, exit 0, `high=0 medium=82 files=316 packages=391`, `surfacePin=match surfaceManifest=match`; `docs/proof-security/dependency-scan.md` refreshed for the shifted `real-model-eval.mts` line numbers |
| `agent-env-mcp-server/`: `npm run verify:docs` | PASS, exit 0 (29 files) |
| root: `npm run check:facts` | PASS, exit 0 (0.1.72, 387 tools / 52 groups / 88 suites / 7 profiles) |
