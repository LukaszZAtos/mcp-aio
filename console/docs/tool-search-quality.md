# Tool-search quality route

The console route `?view=quality` (sidebar **Search quality**) shows how often
`tool_search` returns the right tool on the frozen control sets in the
repository. It reads only report data; it does not run a search or invent a
number.

## Data source

- `docs/proof-agent-ux/control.json` — current metrics, roles and query counts.
- `docs/agent-ux.md` — first-run metrics for each measurement set.
- `scripts/agent-ux-control*-queries.json` — frozen query files; the generator
  checks that each file has the same number of queries as the report.

The view imports one generated module, `src/lib/tool-search-quality.ts`. Run
`npx tsx scripts/generate-tool-search-quality.mts` from `console/` after the
reports change. `tests/tool-search-quality.test.ts` rebuilds the module from the
reports and fails when any number, role, query count or first-run value drifts.
The test is part of `npm test`.

## What the screen shows

- **Measurement sets** (`control4`–`control8`, plus control9, control10, control11,
  control12 and any newer measurement set in the reports; `control8` is the
  voice-dictation set, `control9` is the support-chat shorthand set, `control10`
  is the README and product-documentation paraphrase set, `control11` is the
  outcome-described everyday work and life set, each 70 queries with 18 typos, 6
  consumer no-tool requests and 4 out-of-catalog concept requests, and `control12`
  is the new-feature feedback/server-discovery/project-life set with 72 queries,
  27 typos, 6 consumer no-tool requests including 2 weather and 6 out-of-catalog
  concepts): query count, first-run
  top-1/top-3/MRR and no-tool, and the current after-fix score. The first run is
  the blind number because the set was frozen before its first run and never
  tuned on. An after-fix value is a regression measurement, not evidence for new
  users; a set without an after-fix rerun shows `—` in that column (`control9`
  has an R61 after-fix rerun of 1.000, 6/6 no-tool; `control10` has an R68
  after-fix rerun of 1.000, 10/10 no-tool, while its first run 0.571 / 0.729 /
  0.659 remains the blind value; `control11` has an R80 after-fix rerun of
  1.000 / 1.000 / 1.000, 10/10 no-tool, while its first run 0.743 / 0.814 /
  0.777, 9/10 no-tool remains the blind value; `control12` has an R84 after-fix
  rerun of 1.000 / 1.000 / 1.000, 12/12 no-tool, while its first run 0.583 /
  0.722 / 0.641, 12/12 no-tool remains the blind value).
- **First-run chart**: top-1 of each measurement set in order, on a 0–100% scale.
- **Tuning sets** (`control1`–`control3`): shown in a separate group with the
  note that they gate regressions and are not evidence for new users.
- **Why the first run counts**: a short explanation of frozen sets, after-fix
  regression values and tuning sets.

All visible text comes from the six-language catalog. The route is in the
sidebar, the Ctrl/Cmd+K palette and the width proof. It has no animation, so it
also respects `prefers-reduced-motion`.

## Proof

- `docs/proof/quality-pl-1440.png` — Polish screen.
- `docs/proof/quality-en-1440.png` — English screen.
- `docs/proof/quality-a11y.md` — axe and width results for all themes and
  languages.

## Per-stage frozen-set rule (R221 / R231 T28)

Every evaluation stage opens a **new blind set** before its first run. The
rule applies to query sets (`control1`–`control12`, R221) and to task sets
such as the R231 real-model task set.

1. **New set per stage.** A new stage writes a new set with a new method. It
does not reuse an older set, and it does not edit one.
2. **Hash before first run.** The set file gets a `.sha256` sidecar committed
before any measurement. The harness verifies it and refuses to run when the
hash differs. The sidecar is not refreshed when the set is edited after a
result.
3. **Existing sets are read-only.** The tuning and measurement sets from R2
and R221 (`control1`–`control12`, `agent-ux-r221-blind-queries.json` and the
other `agent-ux-*` sets) are never tuned on or changed. If a stage needs a new
case, it opens a new set instead.
4. **First result published without changes.** The first run of a frozen set
is the blind result and is published as measured, including misses. A rerun
after a fix is a regression value, not a new first-run number; it does not
replace the blind baseline.
5. **Failures next to averages.** Every report lists each failed task or
query with its reason beside the average, pass rate, tokens and time. It does
not hide failures, drop tasks or lower a threshold to make a number look
better.
6. **Honest pending state.** If a real-model run has no key or endpoint, the
report says `pending key` and gives the run command; a deterministic fake
fixture is labelled as a fixture and is never reported as a model result.

R231 / T27 harness: `scripts/real-model-eval.mts` (core in
`scripts/lib/real-model-eval.mts`), frozen task set in
`scripts/real-model-eval-tasks.json` with its `.sha256` sidecar. Run from
`console/` with `EVAL_MODEL_API_KEY=... npx tsx scripts/real-model-eval.mts
--mode gateway` (or `--mode direct`).

## Compaction faithfulness guard (R453 / T178)

Before a cost-saving compaction or trimming change ships, this guard measures
whether a model still answers correctly from the compacted tool result versus
the full result. It adds no MCP tools and does not touch `tools/list`, memory,
prefix hashes or the site.

- **New frozen set:** `scripts/compaction-faithfulness-tasks.json` with
  `scripts/compaction-faithfulness-tasks.json.sha256`, written before its first
  run and never tuned on afterwards. The 12 tasks cover JSON lists, logs,
  compact file reads, search matches, tables, network failures, performance
  traces, artifacts, task counts, test output, memory hits and console
  messages. Each task records the question, the hidden required facts, the
  full result, the compacted or trimmed result and the exact compaction policy
  and settings. No existing measurement set is edited.
- **Harness:** `scripts/lib/compaction-faithfulness.mts` holds the checks and
  `scripts/compaction-faithfulness.mts` is the CLI, wired as
  `npm run eval:compaction-faithfulness` from `console/`. Every run verifies
  the set's `.sha256` sidecar first and refuses a changed set.
- **Deterministic half:** checks that every compacted or trimmed result keeps
  every fact the question needs (and that the full result has those facts),
  and records the frozen compaction settings, character counts, reduction
  percentages and estimated tokens (`ceil(chars / 4)`).
- **Model half:** sends the exact recorded prompt template and model settings
  to an OpenAI-compatible chat model twice per task, once with the full result
  and once with the compacted result. It records the exact prompt, model,
  temperature, max tokens, base URL, answers, token counts and durations, then
  reports full and compacted pass rates with 95% Wilson intervals plus the
  paired retention rate on tasks the full result got right. Failures stay next
  to the averages.
- **Honest pending state:** without a key (`EVAL_MODEL_API_KEY` or
  `OPENAI_API_KEY`, optional `EVAL_MODEL` and `EVAL_MODEL_BASE_URL`) the report
  says plainly **Model half: NOT RUN** with a `pending key` message and the
  rerun command, keeps the complete deterministic half, and invents no model
  score. A provider error does the same with the error reason. A fake fixture
  is labelled as a fixture and is never reported as a model result.
- **First run:** published unchanged to
  `docs/proof-agent-ux/compaction-faithfulness.json` and
  `docs/proof-agent-ux/compaction-faithfulness.md`. The deterministic half
  passed 12/12 tasks; the model half was not run because no provider key was
  configured, so the first model result stays pending a key. This is a
  regression guard, not a new-user estimate, and the frozen-set rule stays
  visible above.
- **Wiring and proof:** `tests/tool-search-quality.test.ts` (part of
  `npm test`, 88 suites stay 88) checks the sidecar, tamper refusal,
  deterministic checks, Wilson math, the no-key pending report, a labelled fake
  model run, the committed first report and this section. Proof:
  `console/docs/proof/r453-compaction-faithfulness.md`.

## Cost per correct answer (R259 / T56)

The result JSON and Markdown report carry these fields next to the pass counts:
`inputTokens` and `outputTokens` (sums of the measured model usage),
`estimatedCostUsd`, `priceAssumptions`, `correctTasks` (number of passed tasks)
and `costPerCorrectAnswer` (`estimatedCostUsd / correctTasks`, or `null` when
no task passed). A `fixture` boolean marks a `--fake` run; the output and the
report say `FAKE fixture (not a real model measurement)`, and the cost fields
of a fake run come from fixture tokens, not from a model bill.

Price assumptions come only from the operator: set
`EVAL_MODEL_INPUT_PRICE_PER_1M` and `EVAL_MODEL_OUTPUT_PRICE_PER_1M` (USD per
1M tokens), or pass `--input-price-per-1m` and `--output-price-per-1m`. The
assumptions are copied into the result with their source and a note that they
are not a provider quote. A missing or invalid input or output price stops the
run with a clear error (exit code 2) that starts with `missing input price` or
`missing output price` and names the variable or flag; no price is guessed.
Example fake check from `console/`:

```
EVAL_MODEL_INPUT_PRICE_PER_1M=0.15 EVAL_MODEL_OUTPUT_PRICE_PER_1M=0.6 \
  npx tsx scripts/real-model-eval.mts --fake --output /tmp/r259-fake.json --md /tmp/r259-fake.md
```

The frozen 17-task set and its hash do not change. The site `#quality` section
still shows `pending key`, and no real-model run happens without D13
(`EVAL_MODEL_API_KEY` is not set).

## Cache-aware context cost (R270 / T65)

The T55 schema table and the T56 fields above stay as measured. A dated
document, `console/docs/context-cost-model.md`, re-prices the same measured
schema tokens (2,533 gateway / 190,601 full) and the multi-step R14 task-cost
view (gateway / coding / full) with stated prompt-cache write and read prices
(assumed 1.25x write and 0.10x read on the $2.00 per 1M input basis), shows
what the numbers assume and omit, and cites arXiv 2612.25352, a2sys, Parasail
and SkillZip. The T56 harness fields stay linear until a real-model run
(D13). No threshold, frozen set, harness number or code changed.

## Public quality section on the site (R233 / R33)

The website shows this measurement in the existing quality section
(`#quality`, with the `#accuracy` anchor) as **Real-model task success** in six
languages: the frozen 17-task set (3 search, 3 selection, 4 arguments, 3 read
result, 4 chains), the short task-set hash with the full SHA-256 in details,
the model and settings, the first result status **pending key**, the
`--fake` 17/17 run clearly labelled as a fixture and not a model measurement,
and the five publication rules above (new blind set per stage, hash before the
first run, existing sets read-only, first result unchanged, failures beside
averages). Values live in `src/quality-eval-data.ts` and the test in
`console/tests/site-accuracy-data.test.ts` checks them against the frozen task
JSON and its `.sha256` sidecar. Proof: `console/docs/proof/r231-r33-site-quality.md`.
