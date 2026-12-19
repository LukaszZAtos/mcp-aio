# Continuous Improvement (R226)

One measurable cycle for every change in MCP-AIO: measure, diagnose, state a
hypothesis, test on a frozen set, decide (adopt or revert), report KPI. The
process joins the existing learning blocks; it does not replace them.

Public site (R238): https://mcp-aio.freebuff.site/#improvement shows this cycle
and the R223 operator alerts with forecast in six languages, with demo and
sample data labelled as such. The R225 context optimizer is not on `main` at
the R238 base; the page shows the hook as ready and the module in progress.

## What it adds and what it reuses

| Block | Role in the cycle | Duplicate? |
| --- | --- | --- |
| `optimization_journal_list` / `optimization_journal_record` | Skill-refactor records; the cycle reads their before/after deltas and an experiment can link one by `links.optimizationJournalId`. | No |
| `agent_efficiency_hypothesis_ledger` | Hypothesis ledger; an experiment can link one by `links.hypothesisId`. | No |
| `outcome_record` / `outcome_query` / `outcome_summary` | Outcome ledger; the cycle reads it for deviations and KPIs, and every `adopted`/`reverted`/`inconclusive` decision appends one `source: "continuous_improvement"` outcome line. | No |
| `submit_feedback` | User bug/wish reports; the feedback summary feeds the cycle. | No |
| `trace_analyze` / trace store | Error rate and token averages feed the cycle. | No |
| R221 blind set (`console/scripts/agent-ux-r221-blind-queries.json`) | Default frozen set for experiment drafts, with its published SHA-256 `8574583a…d3be33`. | No |
| R225 context optimizer | Context pack is one experiment category (`context`). Its outcome lines with source or kind containing `context` feed the cycle; secondary metrics record `tokens_pack`, `relevance_accuracy`, `task_success` and `cost`. | Hook only |

New tools (3, all in the existing `optimization_journal` group):

- `continuous_improvement_cycle` (read-only)
- `continuous_improvement_experiment` (write)
- `continuous_improvement_report` (read-only; writes files only with `save: true`)

## The cycle

1. **Measure.** Call `continuous_improvement_cycle`. It reads outcomes, traces,
   the optimization journal, feedback and the R225 context records, ranks the
   biggest deviations by severity and returns the full deviation list plus
   1–3 hypothesis proposals. With no data it returns no proposals and a hint
   that names the next step.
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
4. **Test.** Run the change on the frozen set without tuning it. A frozen set
   must not be edited after its first run; use a new set.
5. **Measure after.** `action: "measure"` with `options.after` computes
   `delta`, `deltaPct` and `meetsHypothesis`, and returns a suggested decision.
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

Then `action: "measure"` with `options.after` and the `secondaryMetrics`
before/after values, then `action: "decide"`.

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

`npx tsx scripts/continuous-improvement-demo.mts` (from `console/`) runs the
real store on example before/after inputs and computes every number:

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

## Tests

`console/tests/continuous-improvement.test.ts` covers: tool contract and
description limits, empty state, frozen-set SHA-256 (match, mismatch, short
hash), record and read, decision rules (no measure, non-improving adopt
refused, revert without rollback refused, revert with rollback), R225 context
experiment with secondary metrics, cycle proposals from live store data,
deterministic pure builder with top-3 cap, KPI trend (up, flat, down,
insufficient_data, improving directions, outcome and revert rates), JSON and
Markdown export, and secret redaction.

## Integration with R225

R225 (context optimizer) was not on `main` when this round started; the
integration surface is ready:

- category `context` and secondary metrics `tokens_pack`,
  `relevance_accuracy`, `task_success`, `cost`;
- outcome lines with `source` or `kind` containing `context` count as context
  optimizer outcomes and feed the cycle's `task_success` deviation;
- feedback records from R225 feed the cycle and can be linked by
  `links.feedbackIds`;
- a context experiment can link a hypothesis from the efficiency hub and a
  skill-refactor record from the optimization journal; no second ledger is
  created.
