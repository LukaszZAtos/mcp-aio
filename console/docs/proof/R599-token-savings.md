# R599 audit — whole-token IDF ranking, r593-02 fix and trace coverage at limits

Date: 2027-01-01. Status: delivered — local gates PASS, CI success (run 53081525859, 34/34 jobs) and production deploy succeeded (operation d716f1ed-4d75-4a83-b74a-11b34be2bd64); live check PASS on build b0af00e5ad428126. Functional commit `039d8715acfd078a0d80950adb12ee511548ed01` (initial R599 commit `605ca82720e27a6b1ff19604b61b3bbdab6edc91`).

## Goal

R598 reached 23/24 tasks and 6/6 trace tasks, leaving one handover miss: `r593-02`. R599 fixes the real selection cause in the context pack without weakening the rubric, adding corpus data or raising the hard limit 900. It also adds a regression test for `r593-02` and for trace coverage at limits 200 and 4000, reruns the same 24-task benchmark, adds the third R599 round to the six-language site table and CSV, and records this proof.

## r593-02 analysis (corpus and query check)

- Required facts: `prompt history` and `handovers and traces`; answer: "prompt history, handovers and traces"; critical source: `hnd_r592`.
- The facts exist in the corpus. The `hnd_r592` handover in `console/CHANGELOG.md` (first bullet, truncated to 240 chars in the deterministic corpus) contains "builds one package from prompt history, handovers and traces". No corpus data was added.
- The query is "Which three input kinds does the deterministic package read before ranking?" It does not contain the literal answer facts. Under the old ranking, generic substring matches (`read` inside "readable", `the`, `before`) in other handovers outranked `hnd_r592`, and the handover budget cut the target.
- R599 fixes selection, not the rubric: query terms match whole tokens (split on camel-case and plural/verb suffixes), weighted by section-local inverse document frequency, so `hnd_r592` rises above items matched only by generic words. Query terms that are numbers still match at digit boundaries (`67` matches `67ms`). Ties use timestamp and id.

## Builder changes (R599)

- **Whole-token ranking:** `searchTokens()` splits camel-case (`inputSchema` → `input`, `schema`; `diffDefinitionFields` → `diff`, `definition`, `field`) and compound separators, handles plural/verb suffixes (`diffs`/`diff`, `blocked`/`blocks`), keeps terms of length at least 3, and matches only item tokens. Overlap uses `sum(weight(term)) / sum(query weights)` with `weight = log((items + 1) / (df + 1)) + 0.1` inside the section. Numeric query values are matched against the lowercased text at digit boundaries.
- **Small-limit top-item protection:** minimum shares are now 15% handovers, 24% prompts and 24% traces (sum 63%), with the 50% single-item cap and exact section-budget sum preserved. After the first render, if the top-ranked item of a source is dropped or trimmed-to-fit and its full line is at most the 50% single-item cap, spare budget above the minimum flows from sections with strictly lower demand to the highest-demand unmet section; the pack is rendered again. If the top item cannot fit even the single-item cap (for example a huge source item), no transfer happens and the existing minimum/single-source guarantees stay intact.
- **Header:** the package header priority line is `Priority: adaptive per-source budgets.`, freeing 10 tokens at limit 200 for section content.
- **Unchanged:** rubric facts and tasks, the 24-task corpus (`console/CHANGELOG.md`, `console/scripts/real-model-eval-tasks.json`, `console/docs/proof-agent-ux/tasks.json`, `console/scripts/r593-context-pack-tasks.json`), the hard limit 900, limits 200–4000 and `POST /api/context-packs/build`.

## Tests

- New `console/tests/r599-context-pack-regression.test.ts` checks `r593-02` reaches `hnd_r592` with required facts at limit 900, and that all 6 trace tasks reach their target traces with required facts at limits 200 and 4000. Added to both plan and shard 4 in `console/scripts/test-plan.mjs`.
- `npx tsx tests/r598-context-pack-allocation.test.ts` PASS (minimum shares, 50% cap, empty-source return, adaptive priority/query, exact `gpt-tokenizer` equality, limits 200/4000).
- `npx tsx tests/r592-context-pack.test.ts` PASS (deterministic package/hash, hard limit, priority, clipped reasons, redaction, store, server routes, panel, six languages).
- `npx tsx tests/r599-context-pack-regression.test.ts` PASS.

## Method of the rerun

- **Same 24 frozen tasks:** `console/scripts/r593-context-pack-tasks.json` (24 prompts, 16 tool groups; trace tasks `r593-19`..`r593-24`).
- **Same deterministic corpus:** 9 handovers from the top first bullets of `console/CHANGELOG.md` (R592, R590, R591, R589, R588, R587, R585, R584, R582), 5 prompt-history entries from `console/scripts/real-model-eval-tasks.json`, 181 measured trace steps from `console/docs/proof-agent-ux/tasks.json` — 195 sources, full dump 16,081 real `r50k_base` tokens (48,842 chars, SHA-256 `36d758c53a6472c75831db29fd9d30c330cdb10a1def1b65e9a299b89f345cc8`). No corpus data was added or changed.
- **Same three variants:** full context dump, primitive first-900-token clip (`gpt-tokenizer` encode/decode), and context pack at `limitTokens: 900`, project `mcp-aio`, period `all`, query = task prompt. Local measurements: `gpt-tokenizer` `r50k_base` input tokens, deterministic-reader output tokens, local pipeline time (median of 7 runs), rubric relevance = matched required facts / required facts, missed critical sections and trace task coverage (passed trace tasks / 6).
- **Before baselines:** raw rows for R593 and R598 come from `console/docs/proof/R593-token-savings.json` and `console/docs/proof/R598-token-savings.json` without overwriting those files. The R599 CSV has a leading `round` column with R593, R598 and R599 rows.
- **No model key:** `EVAL_MODEL_API_KEY` and `OPENAI_API_KEY` are unset. Model billing tokens, model latency and model answer quality are not measured. The deterministic rubric reader is a coverage check, not a semantic judge.

## Three-round comparison table (same 24 tasks: R593 / R598 / R599)

| Round | Variant | Input mean | Input median | Input p95 | Output mean | Local time mean (ms) | Relevance | Pass rate | Missed critical | Trace coverage | Saving mean | Saving median | Saving p95 |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| R593 | Full context | 16100.46 | 16101.00 | 16104.00 | 11.92 | 0.010 | 100.00% | 100.00% | 0 | 6/6 | 0.00% | 0.00% | 0.00% |
| R593 | Primitive first-900-token clip | 919.46 | 920.00 | 923.00 | 10.21 | 0.004 | 58.33% | 58.33% | 10 | 0/6 | 94.29% | 94.29% | 94.32% |
| R593 | Context pack before (fixed priority, limit 900) | 1166.29 | 1168.00 | 1173.00 | 11.63 | 36.226 | 75.00% | 75.00% | 6 | 0/6 | 92.76% | 92.75% | 92.80% |
| R598 | Full context | 16100.46 | 16101.00 | 16104.00 | 11.92 | 0.008 | 100.00% | 100.00% | 0 | 6/6 | 0.00% | 0.00% | 0.00% |
| R598 | Primitive first-900-token clip | 919.46 | 920.00 | 923.00 | 10.21 | 0.005 | 58.33% | 58.33% | 10 | 0/6 | 94.29% | 94.29% | 94.32% |
| R598 | Context pack after (adaptive per-source, limit 900) | 853.88 | 839.00 | 920.00 | 11.83 | 80.071 | 95.83% | 95.83% | 1 | 6/6 | 94.70% | 94.79% | 94.97% |
| R599 | Full context | 16100.46 | 16101.00 | 16104.00 | 11.92 | 0.005 | 100.00% | 100.00% | 0 | 6/6 | 0.00% | 0.00% | 0.00% |
| R599 | Primitive first-900-token clip | 919.46 | 920.00 | 923.00 | 10.21 | 0.003 | 58.33% | 58.33% | 10 | 0/6 | 94.29% | 94.29% | 94.32% |
| R599 | Context pack after (whole-token IDF, limit 900) | 892.08 | 889.00 | 921.00 | 11.92 | 34.563 | 100.00% | 100.00% | 0 | 6/6 | 94.46% | 94.48% | 94.67% |

Savings are per task against the full context variant (`(full - variant) / full × 100`), then summarized: mean arithmetic, median middle value, p95 nearest-rank. Full context and primitive clip are unchanged in quality across rounds.

**Before → after R599 (pack, limit 900, vs R593 before):** mean input tokens 1166.29 → 892.08 (−274.21); mean saving 92.76% → 94.46% (+1.70 percentage points); saving median 92.75% → 94.48%; saving p95 92.80% → 94.67%; relevance 75.00% → 100.00% (+25.00 points); pass rate 75.00% → 100.00% (24/24); missed critical sections 6 → 0; trace task coverage 0/6 → 6/6. **R598 → R599:** relevance 95.83% → 100.00% (+4.17 points), missed 1 → 0, pass 23/24 → 24/24, trace 6/6 → 6/6; mean input tokens 853.88 → 892.08 (+38.20) and mean saving 94.70% → 94.46% (−0.24 points) because every task now carries the facts needed to pass the unchanged rubric. Local time 34.563 ms is local pipeline time, not model latency.

## Per-task after result (R599 pack)

| Task | Tool group | Required facts | Before R593 pass | R598 pass | R599 pass | R599 input tokens | R599 relevance | R599 missed |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| r593-01 | optimization_advice | 2 | 1 | 1 | 1 | 873 | 100% | 0 |
| r593-02 | optimization_advice | 2 | 1 | 0 | 1 | 915 | 100% | 0 |
| r593-03 | traces | 2 | 1 | 1 | 1 | 863 | 100% | 0 |
| r593-04 | traces | 2 | 1 | 1 | 1 | 870 | 100% | 0 |
| r593-05 | tokens | 2 | 1 | 1 | 1 | 862 | 100% | 0 |
| r593-06 | budget | 2 | 1 | 1 | 1 | 921 | 100% | 0 |
| r593-07 | gateway | 2 | 1 | 1 | 1 | 917 | 100% | 0 |
| r593-08 | audit | 2 | 1 | 1 | 1 | 880 | 100% | 0 |
| r593-09 | skills | 2 | 1 | 1 | 1 | 878 | 100% | 0 |
| r593-10 | prompts | 2 | 1 | 1 | 1 | 857 | 100% | 0 |
| r593-11 | budget | 2 | 1 | 1 | 1 | 859 | 100% | 0 |
| r593-12 | tokens | 2 | 1 | 1 | 1 | 914 | 100% | 0 |
| r593-13 | discovery | 2 | 1 | 1 | 1 | 879 | 100% | 0 |
| r593-14 | discovery | 2 | 1 | 1 | 1 | 919 | 100% | 0 |
| r593-15 | product | 2 | 1 | 1 | 1 | 903 | 100% | 0 |
| r593-16 | http | 2 | 1 | 1 | 1 | 913 | 100% | 0 |
| r593-17 | evaluation | 2 | 1 | 1 | 1 | 917 | 100% | 0 |
| r593-18 | evaluation | 2 | 1 | 1 | 1 | 921 | 100% | 0 |
| r593-19 | files | 2 | 0 | 1 | 1 | 894 | 100% | 0 |
| r593-20 | test | 2 | 0 | 1 | 1 | 883 | 100% | 0 |
| r593-21 | environment | 2 | 0 | 1 | 1 | 884 | 100% | 0 |
| r593-22 | memory | 2 | 0 | 1 | 1 | 912 | 100% | 0 |
| r593-23 | gateway | 2 | 0 | 1 | 1 | 918 | 100% | 0 |
| r593-24 | memory | 2 | 0 | 1 | 1 | 858 | 100% | 0 |

`r593-02` now passes with both required facts at 915 input tokens and 100% relevance; all 24 tasks pass and all 6 trace tasks pass after R599. Raw per-task rows and deterministic-reader answers are in `R599-token-savings.csv` and `R599-token-savings.json`.

## Raw data

- CSV: `console/docs/proof/R599-token-savings.csv` — header + 216 data rows: R593 24 tasks × 3 variants (72 rows), R598 24 × 3 (72 rows) and R599 24 × 3 (72 rows), with leading `round` column, prompt, input/output tokens, time, relevance, missed critical sections, passed, context tokens/chars/SHA-256, facts, missing critical sources and deterministic-reader answers.
- JSON: `console/docs/proof/R599-token-savings.json` — method, model-key gap, tokenizer, builder ranking/allocation constants (minimum shares 15% handovers, 24% prompts, 24% traces; 50% single-source cap; whole-token IDF ranking; top-item protection), corpus provenance hashes, R593/R598/R599 aggregates, per-task results with `before`, `afterR598` and `after`, explicit comparison fields for pack before, afterR598, after, delta and deltaFromR598, raw rows for all three rounds and trace task IDs.
- Site data copy (no raw rows): `src/context-pack-benchmark-r599.generated.json`; historical R593 and R598 site JSON files stay unchanged.
- Reproduce from `console/`: `npx tsx scripts/r599-context-pack-bench.mts` (no network, no model call). R593/R598 proof and raw files are not overwritten.
- Local tests: `npx tsx tests/r599-context-pack-regression.test.ts` PASS; `npx tsx tests/r598-context-pack-allocation.test.ts` PASS; `npx tsx tests/r592-context-pack.test.ts` PASS; `npx tsx tests/site-context-optimizer-data.test.ts` PASS (R593/R598 historical checks plus R599 three-round CSV/proof/copy checks).

## Conclusions

- **r593-02 fixed in selection, not in the rubric:** facts were already in `hnd_r592`; whole-token/camel-case/IDF ranking and small-limit top-item protection make the pack reach 24/24, 100% relevance and 0 missed critical sections without adding corpus data or raising limit 900.
- **Trace coverage protected:** 6/6 trace tasks pass at limit 900, and the new regression test proves all 6 trace targets and required facts remain reachable at both limit 200 and limit 4000; all existing allocation guarantees pass.
- **Savings before and after:** compared with R593, mean input tokens fall from 1166.29 to 892.08 and mean saving rises from 92.76% to 94.46% (median 94.48%, p95 94.67%); compared with R598, mean saving is 0.24 points lower because the pack now carries the facts needed for the last missed task while still saving 94.46% on average.
- **Hard limit/API unchanged:** limit 900, limits 200–4000 and `POST /api/context-packs/build` are unchanged.
- **Still unmeasured:** no `EVAL_MODEL_API_KEY`/`OPENAI_API_KEY`; model billing tokens, model latency and model answer quality remain unmeasured.

## CI, deploy and live check

- Local gates: focused R599/R598/R592/site tests PASS; root typecheck and production site build PASS; follow-up commit `039d8715` fixes console TypeScript build errors (`npx tsc --noEmit` in console PASS, `npm run build:server` PASS).
- CI: success — run `53081525859`, 34/34 jobs, head `039d8715acfd078a0d80950adb12ee511548ed01` (earlier run `53081064286` failed console TS build because of a const reassignment and benchmark row typing; fixed in this commit, final CI all green).
- Production deploy: success — operation `d716f1ed-4d75-4a83-b74a-11b34be2bd64`, environment production, requestId `r599-whole-token-idf-20270101-01`, URL `https://mcp-aio.freebuff.site`, published true, deployed_at `2027-01-01T03:33:22.157Z`.
- Live check: success — `scripts/check-site-build.mjs --wait-for-live` PASS on build `b0af00e5ad428126` (entry `/assets/index-CVOLUpmf.js`); all six language pages (`/`, `/pl/`, `/de/`, `/es/`, `/fr/`, `/uk/`) returned HTTP 200 with matching build id `b0af00e5ad428126`; live `/assets/Improvement-DA536Ija.js` returned HTTP 200 and contains `data-context-pack-benchmark`, `data-benchmark-round`, `data-benchmark-trace-passed`, `benchVariantPackAfterR599`, `R593`, `R598`, `R599`, `892.08`, `94.46`, `6/6`; live `lazy-{en,pl,de,es,fr,uk}` chunks all returned HTTP 200 and contain `R599`, `benchVariantPackAfterR599`, `892.08`, `94.46`, `6/6` (`lazy-en-CUbVgrO3.js`, `lazy-pl-B7PltbgV.js`, `lazy-de-D1LrYVIh.js`, `lazy-es-BApHruhy.js`, `lazy-fr-BOAxmYwi.js`, `lazy-uk-Dz4wkDWH.js`). `EXPECTED_BUILD_ID=b0af00e5ad428126 node scripts/live-content-check.mjs` PASS: ALL CHECKS PASSED (only pre-existing SEP/date warnings, no errors).
