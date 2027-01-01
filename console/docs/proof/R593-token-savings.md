# R593 audit — real-data token savings and rubric quality of the R592 context pack

Date: 2027-01-01. Status: delivered — local gates PASS, CI success (run 53071258230, 34/34 jobs, attempt 1), production deploy succeeded (operation 7fb96a9e-0e5e-4fbb-97ed-8d3bfd1e3f4d) and live check PASS on build 747cea565fb6c577. Functional commit `1d4b1923` (`fix(R593): include workflow name in live content check concurrency group`); initial feature commit `6e508b83`.

## Method and goal

Measure the real token savings and result quality of the R592 context pack on a frozen 24-task set grounded in repository data. The task file is `console/scripts/r593-context-pack-tasks.json` (24 prompts, 16 tool groups, required facts and critical sources). The benchmark is `console/scripts/r593-context-pack-bench.mts`; raw rows are in `console/docs/proof/R593-token-savings.csv` (72 data rows + header) and the same data as JSON is `console/docs/proof/R593-token-savings.json`.

Corpus (deterministic, read from the repository at run time):
- 9 handovers from the top first bullets of `console/CHANGELOG.md` (R592, R590, R591, R589, R588, R587, R585, R584, R582), each truncated to 240 body characters;
- 5 real prompt-history entries from the first goals in `console/scripts/real-model-eval-tasks.json`;
- 181 real measured trace steps from `console/docs/proof-agent-ux/tasks.json` (5 tasks × gateway/coding/full profiles).
- Total: 195 sources, full dump 16,081 real tokens (48,842 chars), SHA-256 `36d758c53a6472c75831db29fd9d30c330cdb10a1def1b65e9a299b89f345cc8`.

Three variants per task:

1. **full** — all sources in one dump; input = prompt + full context.
2. **clipped** — primitive first-900-token slice of the full dump (`gpt-tokenizer` encode/decode), input = prompt + slice.
3. **pack** — R592 `buildContextPack` with query = task prompt, `limitTokens: 900`, project `mcp-aio`, period `all`; input = prompt + package.

Measured locally with a real tokenizer: input tokens and context tokens with `gpt-tokenizer` `r50k_base` v4.1.2 (`measureTokens`), output tokens of a deterministic rubric extractor with the same tokenizer, local wall-clock time (median of 7 runs: context build + extraction + output token count), rubric relevance = matched required facts / required facts, and missed critical sections = critical sources whose marker and facts are absent.

### No model key: what is missing

No model key is present (`EVAL_MODEL_API_KEY` and `OPENAI_API_KEY` are unset; `npx tsx console/scripts/real-model-eval.mts --mode gateway` exits 2 with `pending key: set EVAL_MODEL_API_KEY (or OPENAI_API_KEY)`). Therefore this proof **does not claim** model input/output billing tokens, model latency, or model-judged answer quality. It measures real tokenizer input tokens, deterministic-reader output tokens, local pipeline time and rubric coverage, and labels them as such on the site.

## Real numbers

| Variant | Input mean | Input median | Input p95 | Output mean | Local time mean (ms) | Relevance mean | Pass rate | Missed critical | Input saving mean | Input saving median | Input saving p95 |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| full context | 16100.46 | 16101.00 | 16104.00 | 11.92 | 0.010 | 100.00% | 100.00% | 0 | 0.00% | 0.00% | 0.00% |
| primitive first-900-token clip | 919.46 | 920.00 | 923.00 | 10.21 | 0.004 | 58.33% | 58.33% | 10 | 94.29% | 94.29% | 94.32% |
| R592 context pack (limit 900) | 1166.29 | 1168.00 | 1173.00 | 11.63 | 36.226 | 75.00% | 75.00% | 6 | 92.76% | 92.75% | 92.80% |

Savings are computed per task against the full context variant (`(full - variant) / full × 100`) and then summarized: mean arithmetic, median middle value (average of two middle values for even n), p95 nearest-rank (`sorted[ceil(0.95 × 24) - 1]`).

Per-task raw summary (full output tokens are larger when more facts are found; raw per-run rows, prompts and answers are in the CSV):

| Task | Tool group | Required facts | Full | Clipped | Pack | Pack input tokens | Pack relevance | Pack missed |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| r593-01 | optimization_advice | 2 | 1.00 | 1.00 | 1.00 | 1161 | 100% | 0 |
| r593-02 | optimization_advice | 2 | 1.00 | 1.00 | 1.00 | 1159 | 100% | 0 |
| r593-03 | traces | 2 | 1.00 | 1.00 | 1.00 | 1163 | 100% | 0 |
| r593-04 | traces | 2 | 1.00 | 1.00 | 1.00 | 1168 | 100% | 0 |
| r593-05 | tokens | 2 | 1.00 | 1.00 | 1.00 | 1168 | 100% | 0 |
| r593-06 | budget | 2 | 1.00 | 1.00 | 1.00 | 1168 | 100% | 0 |
| r593-07 | gateway | 2 | 1.00 | 1.00 | 1.00 | 1162 | 100% | 0 |
| r593-08 | audit | 2 | 1.00 | 1.00 | 1.00 | 1162 | 100% | 0 |
| r593-09 | skills | 2 | 1.00 | 1.00 | 1.00 | 1168 | 100% | 0 |
| r593-10 | prompts | 2 | 1.00 | 1.00 | 1.00 | 1160 | 100% | 0 |
| r593-11 | budget | 2 | 1.00 | 1.00 | 1.00 | 1166 | 100% | 0 |
| r593-12 | tokens | 2 | 1.00 | 1.00 | 1.00 | 1159 | 100% | 0 |
| r593-13 | discovery | 2 | 1.00 | 1.00 | 1.00 | 1170 | 100% | 0 |
| r593-14 | discovery | 2 | 1.00 | 1.00 | 1.00 | 1166 | 100% | 0 |
| r593-15 | product | 2 | 1.00 | 0.00 | 1.00 | 1170 | 100% | 0 |
| r593-16 | http | 2 | 1.00 | 0.00 | 1.00 | 1161 | 100% | 0 |
| r593-17 | evaluation | 2 | 1.00 | 0.00 | 1.00 | 1168 | 100% | 0 |
| r593-18 | evaluation | 2 | 1.00 | 0.00 | 1.00 | 1168 | 100% | 0 |
| r593-19 | files | 2 | 1.00 | 0.00 | 0.00 | 1171 | 0% | 1 |
| r593-20 | test | 2 | 1.00 | 0.00 | 0.00 | 1173 | 0% | 1 |
| r593-21 | environment | 2 | 1.00 | 0.00 | 0.00 | 1167 | 0% | 1 |
| r593-22 | memory | 2 | 1.00 | 0.00 | 0.00 | 1168 | 0% | 1 |
| r593-23 | gateway | 2 | 1.00 | 0.00 | 0.00 | 1172 | 0% | 1 |
| r593-24 | memory | 2 | 1.00 | 0.00 | 0.00 | 1173 | 0% | 1 |

## Raw data

- CSV (header + 72 rows, one per task × variant): `console/docs/proof/R593-token-savings.csv`.
- JSON with corpus provenance hashes, aggregate stats and per-task metrics: `console/docs/proof/R593-token-savings.json`.
- Site data copy (no raw rows): `src/context-pack-benchmark.generated.json`.
- Reproduce from `console/`: `npx tsx scripts/r593-context-pack-bench.mts` (no network, no model call).

## Conclusions

- **Token savings (pack vs full):** input tokens drop from mean 16,100.46 to 1,166.29 — mean saving **92.76%**, median **92.75%**, p95 **92.80%**. This is the headline savings number; it is measured with the real r50k_base tokenizer, not estimated with `ceil(chars/4)`.
- **Pack vs primitive clip:** the pack uses more input tokens than the raw 900-token clip (1,166.29 vs 919.46, +26.8%) because the R592 limit counts `ceil(chars/4)` while r50k_base tokenizes the same package to about 1,152–1,173 tokens plus the prompt. The pack still wins on quality: rubric relevance 75.00% vs 58.33% for the clip, pass rate 75.00% vs 58.33%, missed critical sections 6 vs 10.
- **Where the pack fails:** all 18 handover tasks pass in the pack, but all 6 trace tasks fail (`r593-19`..`r593-24`). With fixed section priority (`handovers > prompts > traces`) and 9 handovers already consuming the 900-token budget, the package spends its room on handovers and never reaches prompts or traces. The primitive clip also misses 4 late handover tasks (`r593-15`..`r593-18`) plus all 6 trace tasks. This is a real quality limit of the R592 default at 900 tokens, not a tokenizer artifact.
- **Output tokens / time:** deterministic-reader output mean is 11.92 (full), 10.21 (clip), 11.63 (pack); the clip writes shorter answers partly because it finds fewer facts. Local pipeline time is tiny for full/clip (0.010 ms / 0.004 ms) and about 36.226 ms for the pack build; this is local processing time, not model latency.
- **Model-key gap:** model answer quality, model token billing and model latency remain unmeasured because no model key is present; the deterministic rubric reader is a coverage check, not a semantic judge.

## Site and tests

- `src/sections/Improvement.tsx` renders the R593 table inside the existing `data-context-optimizer` / `#context-optimizer` section with `data-context-pack-benchmark` and numeric data attributes; the short conclusion states the 92.76% mean saving, 75% vs 58.33% coverage and missing model key.
- Six-language copy (`src/i18n/copy/lazy-{en,pl,de,es,fr,uk}.ts`) adds the same keys, including the table headings, variant labels, conclusion and model-key note. R225 frozen measurement copy (2,084/400/415) is unchanged.
- `console/tests/site-context-optimizer-data.test.ts` checks the 24 tasks, 16 tool groups, 3 variants, real numbers, CSV 73 lines, proof markers, section wiring and six-language copy shape/terms.

## Commits, CI, deploy and live check

- CI fix after the first R593 run (`Operator console suites (3/4)` failed `ci-concurrency-groups.test.ts` on the R597 workflow): `.github/workflows/live-content-check.yml` now uses `group: live-content-check-${{ github.workflow }}` so the workflow name is part of its concurrency group.

- Functional changes: `6e508b83` (`feat(R593): measure real context pack token savings and quality`, plus code and proof files) and `1d4b1923` (`fix(R593): include workflow name in live content check concurrency group`).
- First CI run on `6e508b83`: run 53070220643 failed 33/34; only `Operator console suites (3/4)` failed `ci-concurrency-groups.test.ts` on the pre-existing R597 `.github/workflows/live-content-check.yml` bare concurrency group. Fixed in `1d4b1923` by adding `${{ github.workflow }}` to the group.
- CI: success on `1d4b1923` — run 53071258230, 34/34 jobs, attempt 1.
- Production deploy: success — operation `7fb96a9e-0e5e-4fbb-97ed-8d3bfd1e3f4d`, environment production, requestId `r593-context-pack-bench-20270101-01`, URL `https://mcp-aio.freebuff.site`.
- Live check: success — `scripts/check-site-build.mjs --wait-for-live` PASS on build `747cea565fb6c577` (entry `/assets/index-URXDNNPH.js`); all six language pages HTTP 200 with matching build id; live `/assets/Improvement-C_oahD-j.js` contains `data-context-pack-benchmark`, `data-benchmark-variant`, `92.76`, `EVAL_MODEL_API_KEY`; live `lazy-{en,pl,de,es,fr,uk}` chunks all HTTP 200 and contain `R593`, `92.76`, `benchModelNote` (en `lazy-en-BDaUcKw8.js`, pl `lazy-pl-D_-9k6S8.js`, de `lazy-de-BJc1VIYL.js`, es `lazy-es-DwE7rFLR.js`, fr `lazy-fr-DNHMwUSE.js`, uk `lazy-uk-cDHbqe7J.js`).
