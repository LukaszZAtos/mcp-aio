# R326 — round 31 Continuous Improvement loop rules (proof)

Date: 2026-12-19. Base: `main` at `b5aa31db` (`docs(proof): record R322 build
identity check`), after `git pull --rebase origin main`; all other chats'
changes were kept. Console version stays `0.1.72`; 386 tools in 52 groups, 88
suites, 7 client profiles, 20 hosts, 6 languages. No version bump, no CHANGELOG
entry (no documented number moved), no threshold, workflow, research report,
older proof or product code change. No new test file; the suite count stays 88.

## What changed

- `console/docs/continuous-improvement.md`: new "Round loop rules (R326)"
  section with short, checkable rules:
  - every task gets one class: `defect-fix`, `guard/test`, `evidence/docs`,
    `process/CI` or `metadata/adopt`;
  - every task is keyed by its R-number, and task IDs come from one place:
    `console/docs/continuous-improvement-tasks.json`;
  - a proof header names its R-number and the task ID assigned to that
    R-number in the table; a task does not reuse a task ID owned by another
    R-number;
  - a round plans at most two `evidence/docs` or `process/CI` tasks in total,
    and reserves at least one task for a negative-path reproduction from that
    week's advisory or SDK release;
  - an audit task starts by adding a failing test; if the test passes, mark
    the audit `no defect` and close it without product edits;
  - every research report includes the per-round table (planned, landed, real
    defect fixes with the R-number of each fix) and does not list a fix that no
    report names.
- Same document: per-round table for rounds 26 to 31:

| Round | Planned | Landed | Real defect fixes (R-number) |
| --- | --- | --- | --- |
| 26 | 8 (T50–T57) | 8 / 8 | None planned; R260, R261 (4 confirmed fixes in the window) |
| 27 | 8 (T60–T67) | 8 / 8 | None (0) |
| 28 | 7 (T68–T74) | 7 / 7 | R277 (T69), R276 (T70), R285 (T71 follow-up) — 3 |
| 29 | 6 (T75–T80) | 6 / 6 | R287 + R292 (T75) — 1 |
| 30 | 7 (T81–T87) | 7 / 7 | R303 (T83), R301, R309 — 3 |
| 31 | 5 (T90–T94) | 5 / 5 (R317/T90, R318/T91, R321/T92, R324/T93, R319/T94) | None listed in the research report (0) |

- `console/docs/continuous-improvement-tasks.json` (new data file): one place
  for the classes, R-number keys, task IDs, planned/landed counts and fix
  R-numbers. Rounds 26–30 come from the next round research report
  (`round27`–`round31-2026-12.md`); round 31 planned tasks come from
  `console/docs/research/round31-2026-12.md`, and its five landed tasks come
  from the proofs on `main` because no round 32 report exists yet. No fix is
  added unless a report names it.
- `agent-env-mcp-server/scripts/docs-contract.mjs`: exported
  `checkTaskLoopRules(root)`. It checks that every task entry has a valid
  class label, every landed task has an R-number key, task IDs and R-number
  keys are not reused, fix R-numbers have task entries, round planned/landed
  counts match the planned task IDs, and every proof heading in the table's
  rounds claims a task ID owned by its R-number. `R309`'s old proof labels
  itself `T85` while `T85` is `R308`; `R326` does not edit older proofs, so the
  table records that one legacy label and the check adds no failure for it,
  while any new or different mismatch fails.
- `agent-env-mcp-server/scripts/verify-docs.mjs`: imports and runs
  `checkTaskLoopRules(repoRoot)`, so `verify:docs` and the `docs` CI job fail
  on a bad class label or task ID/R-number mismatch.

## Sources used for the table

- Round 26: `round27-2026-12.md` — T50/R251, T51/R252, T52/R253 (refresh R263),
  T53/R254, T54/R256, T55/R258, T56/R259, T57/R255; R260 CIMD draft-03 and
  R261 bug hunt (4 confirmed fixes in the window, not planned).
- Round 27: `round28-2026-12.md` and `round29-2026-12.md` — T60/R266,
  T61/R267, T62/R271, T63/R268, T64/R269, T65/R270, T66/R274 (refresh R291),
  T67/R272; R264 fixture adapter is test infrastructure, not a product defect;
  0 fixes.
- Round 28: `round29-2026-12.md` and `round31-2026-12.md` — T68/R279, T69/R277,
  T70/R276, T71/R278, T72/R281, T73/R280, T74/R282; fixes R277 (T69), R276
  (T70), R285 (T71 follow-up).
- Round 29: `round30-2026-12.md` — T75/R287 + R292 (T75b), T76/R288, T77/R289,
  T78/R293, T79/R290, T80/R293; fix R287+R292. R283 timing-gate failures led to
  R289 diagnostics and the R297 cold-start performance fix, not a correctness
  defect.
- Round 30: `round31-2026-12.md` — T81/R302, T82/R305, T83/R303, T84/R304,
  T85/R308, T86/R306, T87/R307; fixes R303 (T83), R301, R309.
- Round 31: `round31-2026-12.md` plans T90–T94; proofs on `main` show
  T90/R317, T91/R318, T92/R321, T93/R324 and T94/R319 landed; 0 fixes listed
  in the research report.

## Check results

- Clean `main` table and proofs (the exported check pointed at the repo root):
  `problems: 0`, exit 0.
- Temp copy `/tmp/r326-wrong`: changed the heading of
  `r318-t91-preflight-green.md` from `# R318 / T91` to `# R318 / T93`; the
  check returned 1 problem, exit 0 for the assertion harness:
  `FAIL console/docs/proof/r318-t91-preflight-green.md:1: proof claims task id
  T93 for R318, but the table maps T93 to R324 ...`
- Temp copy `/tmp/r326-noclass`: removed the `class` field from `T91` in the
  task table; the check returned 1 problem:
  `FAIL console/docs/continuous-improvement-tasks.json round 31 R318 (T91):
  task carries no valid class label null`.
- The clean check also runs inside `verify:docs` (exit 0).

## Gates

- New check on clean main: exit 0, `problems: 0`.
- New check with deliberately wrong label in a temp copy: 1 expected failure
  (T93 for R318); with missing class label in a temp copy: 1 expected failure.
- `npm test` (console): passed; the `&&` chain ran all test commands to the end and the log ends with `context-ci-hook.test.ts: ok` (and `continuous-improvement.test.ts: ok`).
- `npm run lint` (console `tsc --noEmit`): exit 0.
- `cd agent-env-mcp-server && npm run verify:docs`: exit 0 (`verify:docs 29
  files`; links, claims, console catalogue and unpublished-version checks
  pass, including the new task-loop check).
- `MCP_AIO_DIR=. npm run check:facts`: exit 0 (`facts match: 0.1.72 with 386
  tools in 52 groups, 88 test suites, 7 client profiles (local checkout)`).
- `git diff --check`: clean.
- No older proof, research report, threshold, workflow or product code was
  changed; the proof file is added with `git add -f` because
  `console/docs/proof/` is gitignored.

## Rule that catches the R309/T85 clash today

Every task is keyed by its R-number, and task IDs come from one table
(`console/docs/continuous-improvement-tasks.json`). A proof header must name
the task ID assigned to its R-number. `T85` is assigned to `R308`, so `R309`
cannot claim `T85`; the check rejects that pair unless it is the one documented
legacy label kept because R326 must not edit older proofs.
