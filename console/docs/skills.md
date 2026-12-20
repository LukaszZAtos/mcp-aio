# Skill promotion gate (R10)

A skill does not go to use because an agent judged it good. It starts as a
`candidate`, collects real runs from the trace, and becomes `promoted` only when
all thresholds below hold. The same numbers are readable with
`skill_gate_report`.

## What counts as a successful run

One function, `evaluateSkillRun` in
`console/agent-env-mcp-server/src/lib/skill-run.ts`, is the single definition.
A trace event names a skill (`meta.skillSlug` / `meta.skillName`, or the
`skillName` / `skillSlug` fields of `trace_record`). The run is successful only
when every condition holds:

- at least one call was made (`calls >= 1`, default 1);
- the result has no error (`status: "ok"`, no error text);
- the user did not cancel or roll back the run (`cancelledByUser: false`);
- the result is inside the R9 budget (no budget stop, and result tokens do not
  exceed the per-call budget).

If any condition fails, the run is unsuccessful, with `reasons` such as
`no_calls`, `tool_error`, `user_cancelled` or `token_budget_exceeded`. The
registry still stores its cost and duration.

Dojo checks the remaining budget before each tool in a batch. A step or time
limit records `step_limit` or `duration_limit`. A tool that also failed retains
`tool_error`. For R9, Dojo records individual result sizes. The evaluator uses
them only when the count and total match the trace and every size is a
nonnegative safe integer. Otherwise it checks the aggregate conservatively.
When Dojo explicitly reports no tool failure, a provider failure is recorded as
`run_error` and cancellation alone as `user_cancelled`. Both remain unsuccessful.
Existing gate outcomes are unchanged.

## Thresholds and environment variables

All thresholds are fixed in `config.ts` with these defaults. Each one can be
changed with the named environment variable.

| Threshold | Default | Environment variable | What it rejects |
| --- | --- | --- | --- |
| Minimum successful runs | 5 | `AGENT_ENV_SKILL_MIN_SUCCESSFUL_RUNS` | Promotion with 4 good runs; the report says `1 more successful run(s)` |
| Success rate | 90% | `AGENT_ENV_SKILL_MIN_SUCCESS_RATE_PCT` | Promotion after too many failures, e.g. 5/6 = 83% |
| Upper 95% confidence bound | 80% | `AGENT_ENV_SKILL_MIN_CONFIDENCE_UPPER_PCT` | Promotion when the Wilson 95% upper bound is below 80% |
| Average cost against baseline | 100% (no higher) | `AGENT_ENV_SKILL_MAX_COST_RATIO_PCT` | Promotion when average tokens per run exceed the previous way |
| Candidate age | 168 h (7 days) | `AGENT_ENV_SKILL_CANDIDATE_MAX_AGE_HOURS` | Promotion after 7 days; an old candidate is rejected with `candidate_expired` |
| Consecutive failures before rejection | 3 | `AGENT_ENV_SKILL_MAX_CONSECUTIVE_FAILURES` | A candidate with 3 failed runs in a row is rejected |
| Consecutive bad runs before demotion | 2 | `AGENT_ENV_SKILL_DEMOTE_AFTER_BAD_RUNS` | A promoted skill with 2 failed or over-budget-cost runs in a row is demoted |
| Baseline cost when trace has no history | 1200 tokens | `AGENT_ENV_SKILL_BASELINE_COST_TOKENS` | Used only when no earlier successful tool call exists in the trace |
| Registry file | `$AGENT_ENV_HOME/skills/.gate/skill-gate.jsonl` | `AGENT_ENV_SKILL_GATE_FILE` | Where candidate snapshots are stored (append-only) |

The baseline is the average result-token cost of earlier successful tool calls
in the trace. A candidate registers its baseline when it is created.

## Status flow

- `candidate` → `promoted`: every check passes on a run.
- `candidate` → `rejected`: 3 consecutive failures or age above 168 h.
- `promoted` → `demoted`: 2 consecutive runs fail or cost more than the
  baseline.
- Every transition writes a trace event with `tool: "skill_gate"` and
  `meta.skillGateAction` (`promoted`, `demoted`, `rejected`), so a demotion is
  visible in the trace after a restart.

The registry is append-only JSONL: each line is a full snapshot of one skill,
the newest snapshot wins, and a damaged line is counted in `skippedLines`.

## Example

Record runs in the trace with `trace_record`:

```json
{
  "tool": "skill_run",
  "status": "ok",
  "skillName": "release-check",
  "runId": "run-001",
  "calls": 3,
  "tokens": 420,
  "durationMs": 850
}
```

A successful run needs `status: "ok"`, `calls >= 1`, `cancelledByUser` false,
and `tokens` at most 25,000 (the R9 per-call budget). The same `runId` is never
counted twice. A cancelled run sets `"cancelledByUser": true` and counts as
unsuccessful.

Then read the gate:

```json
{ "skill": "release-check" }
```

`skill_gate_report` returns `thresholds`, `counts`, and the lists `candidates`,
`promoted`, `demoted` and `rejected`. Each item holds `runs` (successful,
unsuccessful, average cost, average duration), `ageHours`, `successRatePct`,
`confidenceUpperBoundPct`, `checks` and `missing`. For a candidate after four
good runs the report says:

```json
{
  "status": "candidate",
  "runs": { "total": 4, "successful": 4, "unsuccessful": 0, "averageCostTokens": 420 },
  "successRatePct": 100,
  "confidenceUpperBoundPct": 100,
  "missing": ["minimum_successful_runs: 1 more successful run(s)"]
}
```

With a fifth good run the same skill becomes `promoted`, and the trace gets a
`skill_gate` event with `skillGateAction: "promoted"`. If the next two runs fail
(or cost more than the baseline), the report shows `status: "demoted"` and the
trace records `skillGateAction: "demoted"`.

A new skill created with `skill_create` or accepted through a console reflection
starts as a `candidate`. The console shows the revision under evaluation.
Before replaying traces, the gate checks tracked entries against installed
versions. This repairs a missed registration after an interrupted save.
An unchanged legacy entry keeps its results when its revision predates
registration. A changed revision starts with a new evaluation window.
Late results naming a previous revision are ignored.
The old promotion tools (`skill_promote`, `skill_candidate_accept`) still use
the outcome ledger and eval gate; this registry is the trace-based gate that
adds the run-count, statistical and cost conditions.

## Console view (Skille)

The console route `skills` (`?view=skills`, sidebar "Skille") reads
`GET /api/skills/gate`, which returns the `skill_gate_report` payload unchanged
(no new fields in the tool). The table shows every skill with status, successful
runs, success rate, upper 95% confidence bound, average cost against the limit,
candidate age and the missing conditions. Expand **Recent runs** under a
skill name to see up to ten recorded outcomes, newest first. Each shows the
local timestamp and the result, including all recorded failure reasons.
The status buttons filter the table,
a column header sorts it, and the refresh button reads the report again. A link
opens this document. A fresh installation shows an empty state. There is no
promotion or demotion button in the console: the gate decides, and the agent
changes the status through recorded runs. The older Skills and evaluations view
now lives under `?view=skills-evals`.
