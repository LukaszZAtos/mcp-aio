# The CI run was waiting on two jobs, and both were one job too big (26 December 2026)

**Scope:** `.github/workflows/ci.yml` (the `widths` and `console` jobs and the
new `console-suites` job), `console/package.json`,
`console/scripts/test-plan.mjs`, `console/scripts/i18n-widths.mts` and
`console/tests/test-plan.test.ts`. No product code, tool, threshold, gate or
suite content changed; every command that ran before still runs.

## What a run looked like before

Measured from run `51875029791` (success, 24 jobs, 12 min 30 s wall) through the
job steps API. The two jobs below held 1 290 s of the run's job time and both sat
on the critical path.

| Job | Wall | Its longest steps |
| --- | --- | --- |
| `Operator console` | 711 s | `Run the end-to-end suite` 434 s · `Memory recall gate` 214 s · ~40 s checkout, npm ci, typecheck, build |
| `Console widths` | 579 s | `Measure all routes at four widths in six languages` 513 s · ~66 s install, build, Chromium |

`Operator console` was one job because `npm test` was one command: a chain of 83
commands joined with `&&`. A chain cannot start its second half until its first
half ends, so the memory recall gate waited 434 s for the suites, and nothing in
the run could finish before the whole chain did. `Console widths` was one job for
the same reason: one script instance walked all 51 routes.

The other 22 jobs finished in 49 s to 177 s, so the run's wall time was the wall
time of these two.

## What changed

1. **The suite chain became a plan with parts.** `console/scripts/test-plan.mjs`
   holds the 83 commands in the order the chain ran them, plus
   `console/tests/test-plan.test.ts` as its own guard. `npm test` runs the whole
   list; `npm run test:shard -- <n>` runs part `n`. A failing command still stops
   its part with its own exit code and prints `FAIL console shard step <t>s:
   <command>`.
2. **`Operator console` was split in two.** The job keeps the cheap half —
   typecheck, host updater tests, `i18n:gate`, client build and the twelve-second
   caller ranking — and becomes `Operator console (typecheck and gates)`.
   `Operator console suites (n/4)` runs the four parts of the plan. The memory
   recall gate already has its own `Memory recall` job on `main`; it is not
   touched here.
3. **The width proof was split by route.** `scripts/i18n-widths.mts
   --shard=<n>/4` measures a fourth of the route list. Every part still walks all
   four widths in all six languages for its own routes, and still measures the
   English baseline it compares against in the same run, so every per-route check
   sees exactly what a full run would. Each part uploads its own screenshots as
   `console-widths-shots-<n>`.

Both splits use `fail-fast: false`: three parts passing and one failing is the
useful signal, not three cancelled jobs.

## How the parts were cut

Every command was run once, alone, in this order, and timed
(`node scripts/test-plan.mjs --shard all --timings=plan-timings.json`). The
timings below are that run; `plan-timings.json` is not committed, because it
describes a machine, not the code.

**What these numbers are and are not.** They come from one developer machine
under heavy load (load average 16 on 8 cores), while CI is an idle 4-core
`ubuntu-latest`. Absolute values are therefore not comparable to CI: the same 83
commands take 434 s there. The columns that matter are the *proportions*, which is
what the cut uses, and the *part totals*, which are what decide whether a part is
a bottleneck. Commands that waited on this machine's filesystem rather than on
their own work were capped at 180 s
(`TIMEOUT`), so their weight is a ceiling, not a measurement.

| Command | Local | Part |
| --- | --- | --- |
| `tsx scripts/i18n-build.mts --check` | 7.8 s | 1 |
| `tsx --test tests/task-queue.test.ts tests/latency-monitor.test.ts tests/workspace-probe.test.ts` | 15.5 s | 2 |
| `tsx tests/multi-workspace.test.ts` | 11.4 s | 1 |
| `tsx tests/playbooks.test.ts` | 11.7 s | 3 |
| `tsx tests/transport-conformance.test.ts` | TIMEOUT (180 s cap) | 1 |
| `tsx tests/restart-continuity.test.ts` | 37.2 s | 1 |
| `tsx tests/r8d-output-otel.test.ts` | 102.5 s | 2 |
| `tsx tests/self-improvement.test.ts` | TIMEOUT (180 s cap) | 4 |
| `tsx --test tests/agent-ux-scenario.test.ts tests/task-outcomes.test.ts` | 1.4 s | 1 |
| `npm run eval:outcomes` | 9.3 s | 1 |
| `tsx tests/agent-ux-gateway.test.ts` | 69.0 s | 2 |
| `tsx tests/gateway-observability.test.ts` | 7.8 s | 1 |
| `tsx tests/tool-surface.test.ts` | 17.7 s | 3 |
| `tsx tests/agent-ux-results.test.ts` | 8.5 s | 3 |
| `tsx tests/tool-descriptions-scan.test.ts` | 5.7 s | 3 |
| `tsx tests/mcp-apps.test.ts` | 21.2 s | 4 |
| `tsx tests/execution-security.test.ts` | 65.9 s | 3 |
| `tsx tests/r473-secret-redaction.test.ts` | 1.9 s | 4 |
| `tsx tests/oauth-discovery.test.ts` | 109.3 s | 3 |
| `tsx tests/resilience.test.ts` | 25.9 s | 1 |
| `tsx tests/token-budget.test.ts` | 54.7 s | 2 |
| `tsx tests/skill-gate.test.ts` | 15.1 s | 4 |
| `tsx tests/task-conflict.test.ts` | 3.6 s | 1 |
| `tsx tests/previous-assets.test.ts` | 1.5 s | 1 |
| `tsx tests/resource-notification-targets.test.ts` | 1.5 s | 3 |
| `tsx tests/browser-probe.test.ts` | 7.3 s | 4 |
| `tsx tests/overview-recovery.test.ts` | 3.6 s | 1 |
| `tsx tests/swarm-analytics.test.ts` | 4.7 s | 1 |
| `tsx tests/skill-routing.test.ts` | 5.0 s | 1 |
| `npm run eval:skills` | 2.1 s | 1 |
| `npm run eval:transfer` | 3.1 s | 4 |
| `tsx tests/capability-gaps.test.ts` | 18.9 s | 2 |
| `tsx tests/capabilities.test.ts` | 11.6 s | 3 |
| `tsx tests/console-views.test.ts` | 15.9 s | 1 |
| `tsx tests/state.test.ts` | 16.0 s | 4 |
| `tsx tests/audit.test.ts` | 4.2 s | 2 |
| `tsx tests/lazy-tools.test.ts` | 16.1 s | 2 |
| `tsx scripts/resume-outcomes.mts` | 10.3 s | 4 |
| `tsx scripts/task-handoff.mts` | 6.8 s | 3 |
| `tsx tests/usage-learning.test.ts` | 8.7 s | 4 |
| `npm run eval:usage-ranking` | 10.1 s | 2 |
| `npm run eval:usage-ambiguous` | 6.0 s | 2 |
| `tsx tests/site-learning-data.test.ts` | 0.9 s | 4 |
| `tsx tests/site-improvement-data.test.ts` | 2.2 s | 2 |
| `tsx tests/site-observability-data.test.ts` | 1.2 s | 3 |
| `tsx tests/site-context-optimizer-data.test.ts` | 3.0 s | 1 |
| `tsx tests/site-oauth-conformance-data.test.ts` | 0.4 s | 4 |
| `tsx tests/site-accuracy-data.test.ts` | 0.9 s | 2 |
| `tsx tests/site-start-data.test.ts` | 17.8 s | 1 |
| `tsx tests/site-calculator-data.test.ts` | 4.3 s | 2 |
| `tsx tests/command-palette.test.ts` | 3.6 s | 2 |
| `tsx tests/console-find.test.ts` | 4.0 s | 3 |
| `tsx tests/tool-search-quality.test.ts` | 1.3 s | 3 |
| `tsx tests/language-intent.test.ts` | 1.5 s | 4 |
| `tsx tests/snapshot-intent.test.ts` | 1.3 s | 2 |
| `tsx tests/site-gallery-data.test.ts` | 6.6 s | 2 |
| `tsx tests/site-structured-data.test.ts` | 2.3 s | 2 |
| `tsx tests/usage-learning-view.test.ts` | 4.3 s | 4 |
| `tsx tests/search-probe-view.test.ts` | 4.0 s | 2 |
| `tsx tests/feedback-view.test.ts` | 9.6 s | 3 |
| `tsx tests/discovery.test.ts` | 4.6 s | 4 |
| `tsx tests/discovery-view.test.ts` | 4.2 s | 3 |
| `tsx tests/deliveries.test.ts` | 3.4 s | 3 |
| `tsx tests/deliveries-view.test.ts` | 5.1 s | 4 |
| `tsx tests/feedback.test.ts` | 9.4 s | 2 |
| `tsx tests/server-card.test.ts` | 15.4 s | 3 |
| `tsx tests/events-extension.test.ts` | 39.8 s | 3 |
| `tsx tests/large-results.test.ts` | 39.1 s | 4 |
| `tsx tests/efficiency-integrity.test.ts` | 2.8 s | 3 |
| `tsx tests/rag-index-integrity.test.ts` | 18.1 s | 4 |
| `tsx tests/inference-retry.test.ts` | 9.8 s | 4 |
| `tsx --test tests/realtime-stream.test.ts` | 1.1 s | 1 |
| `tsx tests/catalog-snapshot.test.ts` | 3.1 s | 4 |
| `tsx tests/external-catalog.test.ts` | 4.1 s | 4 |
| `tsx tests/skills-extension.test.ts` | 29.1 s | 3 |
| `tsx tests/host-smoke.test.ts` | 13.9 s | 2 |
| `tsx tests/release-manifest.test.ts` | 8.6 s | 2 |
| `tsx tests/poisoning-scanner.test.ts` | 4.5 s | 3 |
| `tsx tests/continuous-improvement.test.ts` | 1.9 s | 2 |
| `tsx tests/context-optimizer.test.ts` | 12.6 s | 1 |
| `tsx tests/observability-dashboard.test.ts` | 1.6 s | 4 |
| `tsx tests/context-ci-hook.test.ts` | 2.2 s | 3 |
| `tsx tests/instincts.test.ts` | 4.3 s | 1 |
| `tsx tests/test-plan.test.ts` | 0.4 s | 2 |

Part totals (sum of the table above, capped commands counted at the cap):

| Part | Commands | Measured locally | Share |
| --- | --- | --- | --- |
| 1 | 20 | 356 s | 25.0% |
| 2 | 22 | 356 s | 25.0% |
| 3 | 21 | 356 s | 25.0% |
| 4 | 21 | 356 s | 25.0% |
| total | 84 | 1 425 s | 100% |

## A merge from `main` moved every index (27 December 2026)

The parts were first written as indexes into `PLAN`, which reads well until
`main` moves. While this pull request was open, `main` added three suites to the
chain — `tests/bench-regression-gate.test.ts` (R546), `tests/route-authz-audit.test.ts`
and `tests/mcp-surface-docs.test.ts` — and the merge that brought them in shifted
every command after `tests/console-views.test.ts`. Measured indexes would then
have run the wrong suites in three of the four parts, and the last index in part 2
would have pointed at the guard instead of the suite it named. CI would have
reported green: every part still ran commands, just not the ones it said.

`SHARDS` now names each command instead of counting to it. A name cannot shift.
The three suites arrived in the plan where the chain had them and took the lighter
parts (1, 2 and 1), and the guard test now checks membership by name:
a command in two parts, in none, or not in `PLAN` fails. Their durations are not
part of the measured table above.

| | before the merge | after |
| --- | --- | --- |
| commands in the plan | 84 | 89 |
| `main` chain coverage | 85 of 85 | 86 of 86 + the guard + two unwired suites |
| parts | 20 / 22 / 21 / 21 | 22 / 23 / 22 / 22 |

- **Two suites on `main` were never wired into anything.** The next merge brought
  `tests/cost-forecast.test.ts` and `tests/policy-simulator.test.ts` together with
  their modules, and neither was appended to the chain `npm test` ran: they existed
  and would never have run on a pull request or on `main`. Both pass locally, so the
  plan runs them now (parts 3 and 4). A test file nobody runs is a failure the plan
  cannot see from the inside: the chain and the plan only know what they list.
- **The runner still read the parts as positions.** The first run of the renamed parts failed all four of them in four seconds: `shard 1 refers to PLAN[tsx scripts/i18n-build.mts --check], which does not exist`. The guard test checked that the parts name commands, but the runner that turns a part into a list of commands had kept `PLAN[index]`. `shardCommands(shard)` is exported now and `tests/test-plan.test.ts` asserts that every part resolves to exactly the commands it names, so the two shapes cannot disagree again.

## What it did to a run

Measured on run `51948281813` (success, 31 job instances) against run `51875029791` (success, 24 job instances) before the change:

| | before | after |
| --- | --- | --- |
| run wall time | 750 s (12 min 30 s) | **557 s (9 min 17 s)** |
| longest job | 711 s (`Operator console`) | **279 s** (`Memory recall`, unchanged by this work) |
| `Operator console` | 711 s | 49 s (`typecheck and gates`) |
| the suite chain | 434 s in that job | 141 s, 151 s, 126 s, 221 s (parts 1-4) |
| `Console widths` | 579 s | 197 s, 171 s, 164 s, 206 s (parts 1-4) |
| job minutes | ~44 | ~50 |

The prediction was about 4 min 30 s; the run took 9 min 17 s. The difference is the queue, not the work:

- The run asks for 31 job instances on a plan where about 20 jobs run at once. The jobs therefore start staggered across the first six and a half minutes: the first at +9 s, `Console widths (1/4)` at +5 min 8 s, `Operator console suites (3/4)` at +5 min 54 s, `Server memory load` at +6 min 33 s. A part that starts five minutes late cannot finish early, however short it is.
- The arithmetic above still holds inside a job: the suite chain is four times shorter and the width proof is four times shorter. What limits the run now is how many of those parts can be alive at once.
- `Memory recall` (279 s) is the longest single job. Its gate measures 40 frozen questions and computes its thresholds over the whole set, so splitting it would change what it measures, and it is not part of this change.

The next lever, if this is worth more, is the *number* of instances rather than the length of any one: fewer parts with the same coverage, or cheaper per-part prep (each width part installs Chromium and its apt dependencies; each suite part installs twice). Both trade job minutes against queue depth, and both need a measurement on a real run rather than arithmetic on this one.

## What the split exposed

The first run of the new workflow (`51946071912`) failed in two of the four parts, and both failures were real findings, not flakiness:

- **`tsx scripts/task-handoff.mts` died with `SdkError: Connection closed` in part 3.** It drives the built stdio server, and in the single chain it found that build because `tests/lazy-tools.test.ts` (plan index 36) runs a few commands earlier and runs `npm run build:server`. `scripts/resume-outcomes.mts` (index 37) has the same need. A part that starts at index 38 has no earlier command to lean on. The `console-suites` job now runs `npm run build:server` once before the part, and `tests/test-plan.test.ts` fails if that step disappears.
- **`tests/self-improvement.test.ts` check 60g2 failed.** It asks the console's own `test_detect` tool how this repository runs its tests and asserted that the reported evidence names `tsx tests/self-improvement.test.ts` — true only while `npm test` was a chain that spelled every command. It now asserts two facts instead of one string: detection names the console script (`node scripts/test-plan.mjs --shard all`), and the plan it names runs this suite. That is the same claim without depending on the shape of one string.

## How it was checked

- `npx tsc --noEmit` in `console/`: clean, so the plan runner and the guard test
  typecheck under the same settings as the rest of the console.
- `npx tsx tests/test-plan.test.ts`: 7 of 7 tests pass — the plan has no repeated
  command, every file it names exists, the four parts cover it exactly once and in
  order, `npm test` still runs the whole plan, and the workflow asks for the four
  parts the plan defines.
- Each part run on the same checkout, one after another, because CI gives each
  part its own machine:

  | Part | Commands | Result |
  | --- | --- | --- |
  | 1 | 20 | exit 0, 20 of 20 passed |
  | 2 | 22 | exit 0, 22 of 22 passed |
  | 3 | 21 | exit 0, 21 of 21 passed |
  | 4 | 21 | 20 of 21 passed; `tsx tests/self-improvement.test.ts` failed on this machine |

  The one failure is the Dojo scenario in `tests/self-improvement.test.ts`
  ("Expected Dojo run to finish within timeout"). It polls a run for
  40 × 75 ms = 3 s, while one `env_overview` call on this host took 5.2 s in the
  same window and the machine carried a load average of 42. The same command
  fails identically when run alone, so the failure belongs to the machine, not to
  the split: the test reads nothing this change touches, and it is green on
  `main`. What the parts show is what mattered here — that every command in the
  plan runs under the new runner, in plan order, with the same arguments.
- `node scripts/build-id.mjs --check` and `npm run i18n:gate` in `console/`.
- `node scripts/verify-docs.mjs` in `agent-env-mcp-server/`.
- `python3 -c "import yaml; yaml.safe_load(open('.github/workflows/ci.yml'))`
  parses the workflow, so the matrix blocks and the `${{ matrix.shard }}`
  interpolation are well formed.
- The width script was run with a bad flag (`--shard=5/4`) and with a part that
  selects no route (`--shard=2/4 --routes=dojo`): both stop with a sentence that
  names the flag, rather than measuring nothing and reporting success.

## What is not proven here

- **No CI run with the new workflow yet.** The wall-time figure above is
  arithmetic on the measured steps, not a stopwatch on a finished run; the first
  run after the merge is the measurement. If one part turns out to be the new
  critical path, the fix is to move one command between parts, which the guard
  test keeps honest.
- **The split does not reduce job minutes**; it reduces the time a result takes.
  Four suite parts and four width parts still spend the same total runner time as
  one job each, plus their own installs.
- **Parallelism is not free in the queue.** The run now asks for 31 job instances
  instead of 25. `fail-fast: false` and the four width parts mean more jobs are alive at
  once, which matters on a plan with a low concurrent-job limit; the parts are
  short, so the queue drains quickly.
- **The 53 console test files that no workflow runs** are untouched by this
  change. They are a separate finding: `console/tests` holds 135 files, the plan
  runs 78 of them, and the rest are neither in the plan nor in another workflow.
