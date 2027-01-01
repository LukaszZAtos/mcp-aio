# R598 audit — adaptive per-source context pack budget and R593 before/after benchmark

Date: 2027-01-01. Status: delivered — local gates PASS, CI success (run 53076723423, 34/34 jobs) and production deploy succeeded (operation fb86e817-b48e-40ea-bb26-e6562389b008); live check PASS on build 84165808516056bd. Functional commit `2e90a225`.

## Goal

R593 measured a real limitation of the R592 context pack: fixed section priority (`handovers > prompts > traces`) spent the whole 900-token limit on handovers, so the pack reached 0 of 6 trace tasks and relevance was 75% (18/24 tasks). R598 changes the builder to split the hard token limit across sources (handovers, prompt history, traces) with a minimum share per source and an adaptive remainder based on the query and available data. The hard limit 900 and the `POST /api/context-packs/build` API are unchanged.

## Builder change (R598)

- **Per-source minimum shares:** each non-empty source gets a reserved minimum share of the section budget (hard limit minus package header, counted with `gpt-tokenizer` `r50k_base`): 20% handovers, 24% prompts, 24% traces. An empty source reserves 0 and its share returns to the remaining sources.
- **Adaptive remainder:** after minimum shares, the remaining section budget is split by demand: `0.1 + 0.55 × querySignal + 0.25 × availability + 0.1 × importance`, where `querySignal` uses top-item query overlap, `availability` uses `log1p(candidates)` against the 80-item cap, and `importance` uses the top-item importances. Empty sources have demand 0.
- **Adaptive priority, not fixed:** section order and `priority` rank 1..3 are sorted by allocated budget descending (ties by demand, then fixed source order); each section records `minTokens`, `budgetTokens`, `budgetSharePct` and `demand`. No single source item can exceed 50% of the hard limit; section budgets sum exactly to the section budget.
- **Query-aware ranking:** query overlap is the strongest item signal (`0.25 × importance + 0.25 × recency + 0.65 × overlap`, ties by timestamp and id); numeric query tokens such as `67` or `37` are kept for matching durations (`67ms`). This lets a specific trace request reach its matching step even when a recent failure has higher base importance.
- **Token counting:** `token-count.ts` exports `getTokenCountFn()` using the same lazy `gpt-tokenizer` `r50k_base` v4.1.2 path as server traces; `usedTokens` equals the tokenizer count to the token, `tokensMeasured: true`, `tokenEstimate: "gpt-tokenizer r50k_base"`; token-aware truncation and the final guard keep `usedTokens <= limitTokens` for 200–4000.
- **Callers and storage:** `context-pack-run.ts` awaits the async builder; `store/context-pack.ts` preserves `minTokens`, `budgetTokens`, `budgetSharePct`, `demand`, `allocation`, `tokensMeasured` and tokenizer fields. The HTTP route `POST /api/context-packs/build` and limit 900 are unchanged.
- **Tests:** new `console/tests/r598-context-pack-allocation.test.ts` checks each source minimum, no single source eats the whole limit, empty data returns budget to remaining sources, `usedTokens` equals `gpt-tokenizer` to the token, limits 200 and 4000 are never exceeded, adaptive priority changes with the query and results are deterministic. `console/tests/r592-context-pack.test.ts` was updated for async/tokenizer/adaptive priority and still passes. Both tests are in `console/scripts/test-plan.mjs` (both plan and shard 4).

## Method of the rerun

- **Same 24 frozen tasks:** `console/scripts/r593-context-pack-tasks.json` (24 prompts, 16 tool groups; trace tasks `r593-19`..`r593-24` have critical sources starting `trace_`).
- **Same deterministic corpus:** 9 handovers from the top first bullets of `console/CHANGELOG.md` (R592, R590, R591, R589, R588, R587, R585, R584, R582), 5 real prompt-history entries from `console/scripts/real-model-eval-tasks.json`, 181 real measured trace steps from `console/docs/proof-agent-ux/tasks.json` — 195 sources, full dump 16,081 real r50k_base tokens (48,842 chars, SHA-256 `36d758c53a6472c75831db29fd9d30c330cdb10a1def1b65e9a299b89f345cc8`).
- **Same three variants:** full context dump, primitive first-900-token clip (`gpt-tokenizer` encode/decode), and the context pack at `limitTokens: 900`, project `mcp-aio`, period `all`, query = task prompt. R598 reruns all three; input mean, output mean, local time, relevance, missed critical and trace coverage after are measured now.
- **Before baseline:** R593 raw rows from `console/docs/proof/R593-token-savings.json` are reused instead of overwriting R593 files. Both rounds are in one R598 CSV with a `round` column.
- **No model key:** `EVAL_MODEL_API_KEY` and `OPENAI_API_KEY` are unset. This proof does not claim model input/output billing tokens, model latency or model-judged answer quality. Measured locally: `gpt-tokenizer` `r50k_base` input tokens for prompt + context, output tokens of a deterministic rubric extractor with the same tokenizer, local pipeline time (median of 7 runs over context build + extraction + token count), rubric relevance = matched required facts / required facts, missed critical sections = critical sources whose marker and facts are absent, and trace task coverage = passed trace tasks / 6.

## One comparison table (before R593 vs after R598, same 24 tasks)

| Round | Variant | Input mean | Input median | Input p95 | Output mean | Local time mean (ms) | Relevance | Pass rate | Missed critical | Trace coverage | Saving mean | Saving median | Saving p95 |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| R593 | Full context | 16100.46 | 16101.00 | 16104.00 | 11.92 | 0.010 | 100.00% | 100.00% | 0 | 6/6 | 0.00% | 0.00% | 0.00% |
| R593 | Primitive first-900-token clip | 919.46 | 920.00 | 923.00 | 10.21 | 0.004 | 58.33% | 58.33% | 10 | 0/6 | 94.29% | 94.29% | 94.32% |
| R593 | Context pack before (fixed priority, limit 900) | 1166.29 | 1168.00 | 1173.00 | 11.63 | 36.226 | 75.00% | 75.00% | 6 | 0/6 | 92.76% | 92.75% | 92.80% |
| R598 | Full context | 16100.46 | 16101.00 | 16104.00 | 11.92 | 0.008 | 100.00% | 100.00% | 0 | 6/6 | 0.00% | 0.00% | 0.00% |
| R598 | Primitive first-900-token clip | 919.46 | 920.00 | 923.00 | 10.21 | 0.005 | 58.33% | 58.33% | 10 | 0/6 | 94.29% | 94.29% | 94.32% |
| R598 | Context pack after (adaptive per-source, limit 900) | 853.88 | 839.00 | 920.00 | 11.83 | 80.071 | 95.83% | 95.83% | 1 | 6/6 | 94.70% | 94.79% | 94.97% |

Savings are computed per task against the full context variant (`(full - variant) / full × 100`) and then summarized: mean arithmetic, median middle value (average of two middle values for even n), p95 nearest-rank (`sorted[ceil(0.95 × 24) - 1]`).

**Before → after (pack, limit 900):** mean input tokens 1166.29 → 853.88 (−312.41); mean saving 92.76% → 94.70% (+1.94 percentage points); relevance 75.00% → 95.83% (+20.83 points); pass rate 75.00% → 95.83%; missed critical sections 6 → 1; trace task coverage 0/6 → 6/6. Full context and the primitive clip are unchanged in quality (100% and 58.33%); the clip stays at 0/6 trace tasks.

## Per-task after result (R598 pack)

| Task | Tool group | Required facts | Before R593 pass | After R598 pass | After input tokens | After relevance | After missed |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: |
| r593-01 | optimization_advice | 2 | 1 | 1 | 814 | 100% | 0 |
| r593-02 | optimization_advice | 2 | 1 | 0 | 893 | 0% | 1 |
| r593-03 | traces | 2 | 1 | 1 | 839 | 100% | 0 |
| r593-04 | traces | 2 | 1 | 1 | 838 | 100% | 0 |
| r593-05 | tokens | 2 | 1 | 1 | 853 | 100% | 0 |
| r593-06 | budget | 2 | 1 | 1 | 847 | 100% | 0 |
| r593-07 | gateway | 2 | 1 | 1 | 825 | 100% | 0 |
| r593-08 | audit | 2 | 1 | 1 | 833 | 100% | 0 |
| r593-09 | skills | 2 | 1 | 1 | 822 | 100% | 0 |
| r593-10 | prompts | 2 | 1 | 1 | 813 | 100% | 0 |
| r593-11 | budget | 2 | 1 | 1 | 796 | 100% | 0 |
| r593-12 | tokens | 2 | 1 | 1 | 810 | 100% | 0 |
| r593-13 | discovery | 2 | 1 | 1 | 864 | 100% | 0 |
| r593-14 | discovery | 2 | 1 | 1 | 861 | 100% | 0 |
| r593-15 | product | 2 | 1 | 1 | 815 | 100% | 0 |
| r593-16 | http | 2 | 1 | 1 | 839 | 100% | 0 |
| r593-17 | evaluation | 2 | 1 | 1 | 819 | 100% | 0 |
| r593-18 | evaluation | 2 | 1 | 1 | 833 | 100% | 0 |
| r593-19 | files | 2 | 0 | 1 | 916 | 100% | 0 |
| r593-20 | test | 2 | 0 | 1 | 916 | 100% | 0 |
| r593-21 | environment | 2 | 0 | 1 | 919 | 100% | 0 |
| r593-22 | memory | 2 | 0 | 1 | 920 | 100% | 0 |
| r593-23 | gateway | 2 | 0 | 1 | 920 | 100% | 0 |
| r593-24 | memory | 2 | 0 | 1 | 888 | 100% | 0 |

The one remaining miss (`r593-02`, a non-trace handover task) is a handover-specific query whose words do not include the answer facts; the adaptive handover budget ranks two other handover bullets ahead of the target. All 6 trace tasks (`r593-19`..`r593-24`) now pass, and the overall relevance 95.83% stays well above the required 75% floor. Raw per-task rows and answers are in the CSV; per-task input token values in the table are from `R598-token-savings.json` / `R598-token-savings.csv`.

## Raw data

- CSV: `console/docs/proof/R598-token-savings.csv` — header + 144 data rows: R593 24 tasks × 3 variants (72 rows) and R598 24 tasks × 3 variants (72 rows), with a leading `round` column, prompt, input/output tokens, time, relevance, missed critical sections, passed, context tokens/chars/SHA-256, facts, missing critical sources and deterministic-reader answers.
- JSON: `console/docs/proof/R598-token-savings.json` — method, model-key gap, tokenizer, builder allocation constants, corpus provenance hashes, before R593 aggregates and raw rows, after R598 aggregates, per-task after results, explicit `comparison.pack.{before,after,delta}`, raw rows for both rounds, and trace task IDs.
- Site data copy (no raw rows): `src/context-pack-benchmark-r598.generated.json`; the R593 site data `src/context-pack-benchmark.generated.json` stays unchanged for the historical baseline.
- Reproduce from `console/`: `npx tsx scripts/r598-context-pack-bench.mts` (no network, no model call). The R593 baseline files (`R593-token-savings.{md,csv,json}`) are not overwritten.
- Local tests: `npx tsx tests/r598-context-pack-allocation.test.ts` PASS (minimum per source, single-source 50% cap, empty-source return, adaptive priority/query, exact gpt-tokenizer equality, limits 200 and 4000); `npx tsx tests/r592-context-pack.test.ts` PASS (4 sections, including the real server, panel, six languages); `npx tsx tests/site-context-optimizer-data.test.ts` PASS (R593 historical checks plus R598 comparison/CSV/proof/copy checks).

## Conclusions

- **Fixed the measured trace blind spot:** the pack now reaches all 6 of 6 trace tasks (0/6 before), with relevance rising from 75.00% to 95.83% (23/24 tasks pass; 1 missed critical section vs 6 before) while staying under the unchanged hard limit 900.
- **Savings improved too:** mean input tokens fall from 1,166.29 to 853.88 and mean savings rise from 92.76% to 94.70% (median 94.79%, p95 94.97%), because the package is now counted with real `gpt-tokenizer` r50k_base and fills the budget more evenly across sources.
- **Hard limit/API unchanged:** limit 900 and `POST /api/context-packs/build` are unchanged; minimum shares, the 50% single-source cap, empty-source return and adaptive priority are deterministic and covered by tests.
- **Cost:** local pipeline time rises from about 36.2 ms to about 80.1 ms because each build now runs real tokenizer counts and adaptive ranking; this is local processing time, not model latency.
- **Still unmeasured:** no `EVAL_MODEL_API_KEY`/`OPENAI_API_KEY`, so model billing tokens, model latency and model answer quality remain unmeasured. The deterministic rubric reader is a coverage check, not a semantic judge.

## CI, deploy and live check

- Local gates: focused R598/R592/site tests PASS; typecheck and production site build PASS (recorded here before push).
- CI: success — run 53076723423, 34/34 jobs, head `2e90a225c127fe416cd7321e4fd9f4e90a4d7921`.
- Production deploy: success — operation `fb86e817-b48e-40ea-bb26-e6562389b008`, environment production, requestId `r598-adaptive-context-pack-20270101-01`, URL `https://mcp-aio.freebuff.site`.
- Live check: success — `scripts/check-site-build.mjs --wait-for-live` PASS on build `84165808516056bd` (entry `/assets/index-CaK62ZwX.js`); all six language pages (`/`, `/pl/`, `/de/`, `/es/`, `/fr/`, `/uk/`) returned HTTP 200 with matching build id; live `/assets/Improvement-3QJPNBw7.js` contains `data-benchmark-round`, `data-benchmark-trace-passed`, `data-benchmark-trace-total`, `benchVariantPackBefore`, `benchVariantPackAfter`, `benchTraceCoverage`, `R598`, `853.88`, `6/6`, `EVAL_MODEL_API_KEY`; live `lazy-{en,pl,de,es,fr,uk}` chunks all HTTP 200 and contain `R598`, `94.70`, `95.83%`, `853.88`, `6/6`, `benchVariantPackBefore`, `benchVariantPackAfter`, `benchTraceCoverage`, `EVAL_MODEL_API_KEY` (assets `lazy-en-DuaI3D5e.js`, `lazy-pl-DGc2EsMU.js`, `lazy-de-BD8WkoRg.js`, `lazy-es-DSZoc-EU.js`, `lazy-fr-CsnSHKZW.js`, `lazy-uk-DatFd9gG.js`).
