# Continuous Improvement (R226)

One measurable cycle for every change in MCP-AIO: measure, diagnose, state a
hypothesis, test on a frozen set, decide (adopt or revert), report KPI. The
process joins the existing learning blocks; it does not replace them.

Public site (R238): https://mcp-aio.freebuff.site/#improvement shows this cycle
and the R223 operator alerts with forecast in six languages, with demo and
sample data labelled as such. The R225 context optimizer is on `main` since
commit `a252fc9c`, and R243 connects it end-to-end to this cycle. The public
page copy from R238 originally described the R225 hook as in progress; R244
updated it in six languages, and it now says "R225 context optimizer: on main",
gives the R243 real-flow numbers (731 -> 350) and labels the R226 sample chart
(1,000 -> 760) as separate from the R225 frozen set (2,084 -> 415). R282 / T74
provides the executable cost check (`context-cost-check.mts --check`, 59
recomputed values) and the carried-history view in
`console/docs/context-cost-model.md` as the context-cost evidence.

## Round loop rules (R326)

- Every task gets one class: `defect-fix`, `guard/test`, `evidence/docs`, `process/CI` or `metadata/adopt`.
- Every task is keyed by its R-number. Task IDs come from one place: `console/docs/continuous-improvement-tasks.json`.
- A proof header names its R-number and the task ID assigned to that R-number in the table. A task does not reuse a task ID owned by another R-number.
- A round plans at most two `evidence/docs` or `process/CI` tasks in total. It reserves at least one task for a negative-path reproduction from that week's advisory or SDK release.
- An audit task starts by adding a failing test. If the test passes, mark the audit `no defect` and close it without product edits.
- Every research report includes the per-round table: planned, landed and real defect fixes, with the R-number of each fix. Do not list a fix that no report names.

### Per-round table (rounds 26 to 31)

| Round | Planned | Landed | Real defect fixes (R-number) |
| --- | --- | --- | --- |
| 26 | 8 (T50–T57) | 8 / 8 | None planned; R260, R261 (4 confirmed fixes in the window) |
| 27 | 8 (T60–T67) | 8 / 8 | None (0) |
| 28 | 7 (T68–T74) | 7 / 7 | R277 (T69), R276 (T70), R285 (T71 follow-up) — 3 |
| 29 | 6 (T75–T80) | 6 / 6 | R287 + R292 (T75) — 1 |
| 30 | 7 (T81–T87) | 7 / 7 | R303 (T83), R301, R309 — 3 |
| 31 | 5 (T90–T94) | 5 / 5 (R317/T90, R318/T91, R321/T92, R324/T93, R319/T94) | None listed in the research report (0) |

Rounds 26–30 are taken from the next round's research report. Round 31 planned tasks come from `console/docs/research/round31-2026-12.md`; no round 32 report exists yet, so its landed tasks come from the proofs on `main`. Task IDs, classes and R-number keys are in `console/docs/continuous-improvement-tasks.json`; `verify:docs` checks them against proof headers.

## What it adds and what it reuses

| Block | Role in the cycle | Duplicate? |
| --- | --- | --- |
| `optimization_journal_list` / `optimization_journal_record` | Skill-refactor records; the cycle reads their before/after deltas and an experiment can link one by `links.optimizationJournalId`. | No |
| `agent_efficiency_hypothesis_ledger` | Hypothesis ledger; an experiment can link one by `links.hypothesisId`. | No |
| `outcome_record` / `outcome_query` / `outcome_summary` | Outcome ledger; the cycle reads it for deviations and KPIs, and every `adopted`/`reverted`/`inconclusive` decision appends one `source: "continuous_improvement"` outcome line. | No |
| `submit_feedback` | User bug/wish reports; the feedback summary feeds the cycle. | No |
| `trace_analyze` / trace store | Error rate and token averages feed the cycle. | No |
| R221 blind set (`console/scripts/agent-ux-r221-blind-queries.json`) | Default frozen set for experiment drafts, with its published SHA-256 `8574583a…d3be33`. | No |
| R225 context optimizer | Context pack is one experiment category (`context`). `context_optimizer feedback` appends an outcome line with source `context_optimizer`, kind `context_pack_feedback` and pack metrics; the cycle reads both that line and the R225 store, and a `context` experiment fills missing before/after values and the `tokens_pack`, `relevance_accuracy`, `task_success`, `cost` metrics from real R225 data. | Connected (R243); no duplicate store or ledger |

New tools (3, all in the existing `optimization_journal` group):

- `continuous_improvement_cycle` (read-only)
- `continuous_improvement_experiment` (write)
- `continuous_improvement_report` (read-only; writes files only with `save: true`)

## The cycle

1. **Measure.** Call `continuous_improvement_cycle`. It reads outcomes, traces,
   the optimization journal, feedback and the R225 context records (outcome
   ledger rows plus the R225 pack/feedback snapshot), ranks the biggest
   deviations by severity and returns the full deviation list plus 1–3
   hypothesis proposals. With no data it returns no proposals and a hint that
   names the next step. Every recorded context feedback creates a `context`
   deviation (`dev_context_outcomes`) with the real before/after metrics; a
   failed feedback raises its severity by `failed / records`, and a successful
   feedback still feeds the cycle with severity 0.35 and the measured metrics.
2. **Diagnose and hypothesize.** Each proposal names a category (`context`,
   `tool_search`, `hints`, `cost`, `scanner`, `interface`), the metric, the
   direction and the expected delta in percent, and carries the frozen set name,
   path and SHA-256 plus a control mode (`before_after` or `control_group`).
3. **Record.** `continuous_improvement_experiment { "action": "record", ... }`
   stores the experiment only when it has a category, title, description,
   hypothesis (statement, metric, direction, optional expected delta percent),
   a numeric before value, a frozen set SHA-256 and a control mode. When
   `frozenSetPath` exists under the workspace, the file is hashed and a
   mismatch is refused. The record also takes version fields (console, server,
   profile, toolset), secondary metrics, links and a rollback description.
   For category `context`, if `options.before` is omitted, the before value is
   the mean source tokens per R225 context pack, and missing secondary before
   values come from R225 (`relevance_accuracy`, `task_success`, `cost`). No
   hand-entered values are needed; explicit caller values are kept.
4. **Test.** Run the change on the frozen set without tuning it. A frozen set
   must not be edited after its first run; use a new set.
5. **Measure after.** `action: "measure"` with `options.after` computes
   `delta`, `deltaPct` and `meetsHypothesis`, and returns a suggested decision.
   For category `context`, if `options.after` is omitted, the after value is the
   mean package tokens per R225 context pack and missing secondary after values
   are filled from R225 feedback (`relevance_accuracy`, `task_success`, `cost`);
   the response includes `contextMetrics` with the real snapshot used.
6. **Decide.** `action: "decide"` accepts `adopted`, `reverted` or
   `inconclusive`. Rules enforced in the store:
   - no decision before an after measurement;
   - `adopted` is refused when the hypothesis is not met (wrong direction or
     expected delta not reached) — a non-improving result is `reverted` or
     `inconclusive`, never hidden;
   - `reverted` needs a rollback description (record-level or on decide) and
     can mark `rollbackApplied`;
   - every decision appends one outcome line (`experiment_adopted` →
     `success`, `experiment_reverted` → `failed`, `experiment_inconclusive` →
     `unknown`) with the metric, before, after and delta.
7. **Report.** `continuous_improvement_report` lists KPI rows with current,
   previous, change, change percent, trend (`up`, `down`, `flat`,
   `insufficient_data`) and `improving` based on the metric direction. It
   returns JSON and Markdown; `save: true` writes both under
   `$AGENT_ENV_HOME/improvement/reports/`.

No rule in this module keys on a tool id, tool name or query text, and the
cycle never changes ranking.

## Tool inputs

`continuous_improvement_experiment` top-level: `action`, `id`, `category`,
`title`, `description`, `options` (six parameters). `options` holds
`hypothesis`, `before`, `after`, `measurement`, `secondaryMetrics`,
`decision`, `reason`, `rollback`, `rollbackApplied`, `versions`, `links`,
`status`, `limit`, `author`.

Example record for an R225 context-pack experiment:

```json
{
  "action": "record",
  "category": "context",
  "title": "R225 context pack on the R221 frozen set",
  "description": "Compare pack tokens, relevance accuracy, task success and cost.",
  "options": {
    "hypothesis": {
      "statement": "Pack tokens drop by at least 25% with task success unchanged",
      "metric": "tokens_pack",
      "unit": "tokens",
      "expectedDirection": "decrease",
      "expectedDeltaPct": 25
    },
    "before": { "value": 12000, "sampleSize": 72 },
    "measurement": {
      "frozenSetName": "r221-blind-set",
      "frozenSetPath": "console/scripts/agent-ux-r221-blind-queries.json",
      "frozenSetSha256": "8574583a5c73380673f9db3ae9f5d12367da23ce4844c4c2c005eb5833d3be33",
      "controlMode": "before_after"
    },
    "secondaryMetrics": [
      { "metric": "relevance_accuracy", "higherIsBetter": true },
      { "metric": "task_success", "higherIsBetter": true },
      { "metric": "cost", "unit": "usd", "higherIsBetter": false }
    ],
    "links": { "hypothesisId": "hyp_r225_context_pack" }
  }
}
```

Real R225 flow: run `context_optimizer { "action": "pack" }` and then
`context_optimizer { "action": "feedback", "packId": "...", "usedItemIds": [...], "outcome": "success" }`.
After that, the same record call can omit `options.before` and
`secondaryMetrics`; `action: "measure"` with `options: {}` fills `after` and the
secondary after values from R225. Then call `action: "decide"`. Manual
`options.before`, `options.after` and `secondaryMetrics` remain supported.

## KPI report

- Metric KPIs come from experiment observations: each recorded experiment adds
  its `before` value at creation and its `after` value (and secondary metric
  before/after pairs) at measurement. For each metric, current is the latest
  observation and previous is the one before it, so a single measured
  experiment already gives a before/after trend; later experiments chain it.
- `outcome_success_rate` splits the outcome ledger into an older half and a
  newer half (success ratio) and needs at least two records.
- `revert_rate` splits adopted/reverted decisions the same way and needs at
  least two decided experiments.
- A metric with fewer than two observations reports `insufficient_data`.

## Admin API

The console exposes three admin-only routes (`requireScope('admin')`):

- `GET /api/continuous-improvement/report` — KPI report, summary, Markdown and
  the latest experiments.
- `GET /api/continuous-improvement/experiments?category=&status=&limit=` —
  the ledger.
- `POST /api/continuous-improvement/cycle` with `{ "limit": 1..3 }` — the
  cycle proposals.

The console UI does not add a page in R226; the API keeps the view server-side
and does not collide with the R220 MCP Apps view or the R222 fixes.

## Storage and redaction

- Experiments: `$AGENT_ENV_HOME/improvement/experiments.json` (atomic writes,
  lock, corrupt file quarantine through the shared JSON store helpers).
- Reports: `$AGENT_ENV_HOME/improvement/reports/continuous-improvement-*.json`
  and `.md`.
- All free text fields pass the shared `redactText`/`redactMessage` before
  they reach disk or outcomes; the test records an `sk-proj-…` token and
  checks that it is not in the ledger or the report files.

## Demo (real frozen set, example inputs)

`npx tsx scripts/continuous-improvement-demo.mts` (from `console/`) has two
parts. Part 1 runs the real store on example before/after inputs and computes
every number:

```
frozen set: console/scripts/agent-ux-r221-blind-queries.json
sha256: 8574583a5c73380673f9db3ae9f5d12367da23ce4844c4c2c005eb5833d3be33 (matches published: true)
recorded: ci_mxtjt84e4c4d99 category=context frozenSetVerified=true decision=pending
measured: before=1000 after=760 delta=-240 deltaPct=-24 meetsHypothesis=true
decision: adopted rollback="Disable the context pack and rerun the R221 blind set."

| KPI | Unit | Current | Previous | Change | Change % | Trend | Improving | Source |
| --- | --- | ---: | ---: | ---: | ---: | --- | --- | --- |
| cost | usd | 0.32 | 0.4 | -0.08 | -20% | down | yes | experiment ledger |
| relevance_accuracy | — | 0.82 | 0.8 | 0.02 | 2.5% | up | yes | experiment ledger |
| task_success | — | 0.72 | 0.7 | 0.02 | 2.8571% | up | yes | experiment ledger |
| tokens_pack | tokens | 760 | 1000 | -240 | -24% | down | yes | experiment ledger |
| outcome_success_rate | ratio | 1 | — | — | — | insufficient_data | — | outcome ledger |
```

The full demo output also prints three cycle proposals (context first) from an
example cycle input with failed runs, trace errors, two bug reports and one
failed R225 context run. The inputs are example values; the deltas, KPI rows
and proposals are computed by the code.

Part 2 runs the real R225 flow through the registered tools (no example
before/after values): `context_optimizer pack` -> `feedback` ->
`continuous_improvement_cycle` -> `continuous_improvement_experiment record`
-> `measure` -> `continuous_improvement_report`. Observed output:

```
Real R225 flow: pack copt_... sourceTokens=731 packageTokens=350
feedback: outcome=success usedItems=3/3 relevanceAccuracy=1 ledgerId=out_...
cycle: dataSources.contextOutcomes=1 deviations=dev_context_outcomes
cycle context summary: Context optimizer feedback reports 1 successful, 0 partial and 0 failed of 1 recorded run(s). Metrics: tokens_pack 731 -> 350 (52.12%), relevance_accuracy 0.995 -> 1, task_success 0.3333 -> 1, cost 0.00010965 -> 0.0000525 usd.
cycle context proposal: tokens_pack, relevance_accuracy, task_success, cost
recorded: ci_... before=731 (from 1 real pack)
secondary before: relevance_accuracy=0.995, task_success=0.3333, cost=0.00010965
measured: before=731 after=350 delta=-381 deltaPct=-52.1204% meetsHypothesis=true
secondary after: relevance_accuracy=0.995->1, task_success=0.3333->1, cost=0.00010965->0.0000525
KPI relevance_accuracy: 0.995 -> 1 (up, improving=true)
KPI task_success: 0.3333 -> 1 (up, improving=true)
KPI tokens_pack: 731 -> 350 (down, improving=true)
```

`cost` uses `tokenBudgetCallCostUsd` from the model pricing catalog; the KPI
table rounds USD to 4 decimals, so very small token counts can display the same
rounded value while the trend is still computed from the real values. The raw
cost before/after is in `secondaryMetrics` and `contextMetrics`.

## Tests

`console/tests/continuous-improvement.test.ts` covers: tool contract and
description limits, empty state, frozen-set SHA-256 (match, mismatch, short
hash), record and read, decision rules (no measure, non-improving adopt
refused, revert without rollback refused, revert with rollback), R225 context
experiment with secondary metrics, cycle proposals from live store data,
deterministic pure builder with top-3 cap, KPI trend (up, flat, down,
insufficient_data, improving directions, outcome and revert rates), JSON and
Markdown export, and secret redaction.

`console/tests/context-ci-hook.test.ts` (R243) covers the real end-to-end flow
through the registered tools: `context_optimizer pack` -> `feedback` (real
outcome ledger row with pack metrics) -> `continuous_improvement_cycle`
(success and failure, `dev_context_outcomes`, context proposal) ->
`continuous_improvement_experiment record` with no manual before -> `measure`
with no manual after -> `continuous_improvement_report` deltas and trends for
all four context metrics.

## Integration with R225 (R243)

R225 is on `main` (commit `a252fc9c`); R243 connects it end to end. The
runtime passes `stores.contextOptimizer` and `stores.promptHistory` into
`registerContinuousImprovementTools`.

- **Feedback -> outcome ledger -> cycle.** `context_optimizer feedback`
  appends `source: "context_optimizer"`, `kind: "context_pack_feedback"`, the
  outcome and evidence with `packId`, `sourceTokens`, `packageTokens`,
  `includedItems`, `usedItems`, `relevanceAccuracy`, `usedItemIds`,
  `unusedItemIds`, `sourceDeltas`, `termDelta` and `workPerformed: false`. The
  cycle counts these records in `dataSources.contextOutcomes` and also reads
  the R225 store snapshot, so direct store feedback is visible too.
- **Cycle.** `dev_context_outcomes` covers both successful and failed feedback.
  Severity is `failed / records` when a failure exists, otherwise 0.35. The
  summary and evidence carry real `tokens_pack`, `relevance_accuracy`,
  `task_success` and `cost` before/after values. A category `context` proposal
  lists `expectedMetrics: ["tokens_pack", "relevance_accuracy", "task_success", "cost"]`.
  The older baseline deviation (`dev_context_baseline`) still appears only when
  there are no context outcomes, no context experiment and traces exist.
- **Experiment.** For category `context`, omitted `options.before` and
  `options.after` are computed from the R225 store; omitted secondary values
  are filled from R225. The metric definitions are:
  - `tokens_pack`: mean source tokens per pack -> mean package tokens per pack;
  - `relevance_accuracy`: mean ranker relevance of packed items clamped to
    0..1 -> observed used items / included items across feedback;
  - `task_success`: mean work outcome score from R225 prompt history (success
    1, partial 0.5, failed 0, unknown excluded; entries from the
    `context_optimizer` tool are excluded) -> mean feedback outcome score;
  - `cost`: `tokenBudgetCallCostUsd` of the mean source tokens -> the same for
    the mean package tokens (zero output tokens).
- **No duplicate ledger.** R225 feedback rows and the experiment ledger stay
  in their existing stores; links can still point to `links.feedbackIds`,
  `links.hypothesisId` and `links.optimizationJournalId`.
- **No ranking change.** R243 adds no rule keyed on tool id, tool name or
  query text.
