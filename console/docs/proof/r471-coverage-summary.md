# T193 / R471 coverage summary in test_failures — proof

Date: 2026-12-22. Repository: `mcp-aio`, branch `main`, based on `e8863adb`
(R469 / T194 already landed). Version stays `0.1.75`, 392 tools in 52 groups,
88 suites, 7 profiles, 20 hosts.

## 1. Task

Round 41 row 7: after tests run, an agent should be able to summarise an
existing coverage report and list changed lines or files no test covers,
without adding a tool or a coverage runner.

## 2. Change

- New `console/agent-env-mcp-server/src/lib/coverage-report.ts`:
  - parses **lcov** (`SF:`/`DA:`/`end_of_record`) and **Cobertura XML**
    (`<coverage>`, `<class filename>`, direct `<lines><line number hits>`; method
    line records are ignored to avoid double counting) with no new dependency;
  - rejects unsupported formats, empty reports, more than 10,000 files or
    250,000 line records, and files over 2 MiB instead of guessing a percentage;
  - confines reads to `workspaceDir`/`sandboxDir` through `resolveInsideReal`
    (symlinks and escapes refused), never writes and never uses the network;
  - computes total/covered lines and percentage, top uncovered files, and
    changed lines against the workspace diff (unstaged + staged through the
    safe `GitService`, parsed with the existing `parseUnifiedDiff`); reports
    `changed.available=false` with a reason when git is unavailable or the
    workspace is not a repository;
  - caps output (15 top files, 20 changed files, 100 uncovered changed lines)
    and reports `truncated`.
- `console/agent-env-mcp-server/src/tools/test.ts`: `test_failures` schema gains
  optional `coveragePath` (`string[1..400]`); when passed, `coverage` is added
  to the empty-run and normal responses. Default calls and description are
  unchanged; no new tool, no group change, no writes.
- `console/agent-env-mcp-server/src/runtime.ts`: passes `stores.git` to
  `registerTestTools` so the diff step uses the safe Git service.
- Docs/CHANGELOG/round-41 row updated; regenerated snapshot, surface pin,
  capability map, host schema scan, profile/context costs, prefix hashes, R15
  task cost, security report and site facts.

## 3. Verification

```text
cd console && npx tsc --noEmit                 # exit 0
cd console && npx tsx tests/execution-security.test.ts
...
PASS R471 coverage summary: lcov=33.33% cobertura=50% changedUncovered=2
ALL EXECUTION SECURITY TESTS PASSED            # EXIT:0
```

`testR471CoverageSummary` covers a two-file lcov report (2/6 lines = 33.33%,
changed lines 2 and 3 in the first fixture file and line 1 in the second fixture file -> 1 covered, 2
uncovered, 33.33% changed coverage), a Cobertura report where a `<methods>` line
is ignored (1/2 = 50%), no-git and not-a-repo paths (`available:false` with
reason), unsupported text, missing file and a report outside allowed roots
(`CoverageError`).

After regeneration:

```text
cd console && npx tsx scripts/context-cost-check.mts --check
PASS context cost check: 116 USD figures ... match 59 recomputed values within $0.01

cd console && npx tsx scripts/context-cost-ci.mts --recorded
PASS context-cost CI (recorded)

cd console && npx tsx scripts/verify-generated.mts
PASS verify:generated: 18/18 artifacts fresh
```

The new optional property changed only the `coding` and `full` schemas:
estimated tokens `coding 18,436`, `full 171,972`; measured r50k tokens
`20,995` / `196,290`; gateway/minimal/orchestrator/research/ops unchanged.
R15 task-cost eval was rerun (`npx tsx scripts/task-cost-eval.mts`, EXIT 0):
per-task averages gateway 59,834.4, coding 176,388.2, full 1,613,920.6 tokens;
all recomputed USD figures, site data and hardcoded site tests were updated.

## 4. Limits (stated, not fixed here)

- Coverage parsing is a local format reader (lcov + Cobertura), not a coverage
  runner and not a full XML schema validator; unsupported formats fail clearly.
- Changed lines come from the current workspace diff (unstaged and staged),
  not from a branch comparison against a base ref.
- A clean result does not prove that tests cover runtime behaviour; it reports
  only what the provided report says.
