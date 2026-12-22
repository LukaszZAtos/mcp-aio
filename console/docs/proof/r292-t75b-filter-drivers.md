# R292 / T75b — Git filter driver confinement

**Date:** 2026-12-19 (R292)
**Base commit:** started on `b29d7594` (`main` after `git pull --rebase origin
main`; R287 / T75 is `5060fcb8` and `b29d7594`), rebased onto `83fddf32` (R290
/ T79 and R291 baseline refresh) before push. Gates below ran on the rebased
tree.
**Facts:** console 0.1.72; 385 tools / 52 groups / 88 suites / 7 profiles / 20
hosts / 6 languages. No version bump, no new MCP tool, no new suite, no tool
name or argument change.

## Goal

Close the remaining repo-local clean/smudge filter path from R287 / T75. A
repository can declare `filter.<name>.clean` or `filter.<name>.smudge` in
`.git/config` and select it with `filter=<name>` in `.gitattributes`; git then
runs that command on checkout, add, diff or status.

## Test first

Extended `testR287GitConfinement` in
`console/tests/execution-security.test.ts` (88 suites stay 88):

- The hostile repo `.gitattributes` now contains
  `*.txt diff=evil filter=r287evil` and applies to the tracked, modified
  `a.txt`.
- `.git/config` adds `[filter "r287evil"]` with `clean` and `smudge` pointing
  at the marker script outside the workspace. The script writes the outside
  marker and reads the sibling secret.
- The existing tool calls still run: `git_status`, `git_diff`, `git_log`,
  `git_branch` (list), `git_commit`, plus `fs_read` / `fs_list` sibling rows.
- A second normal repository has `.gitattributes`
  `*.txt text=auto eol=lf linguist-documentation=false` and a plain tracked
  file. Status, diff, log and commit must still work.

Before the fix (service and pull-request reverted to R287 for this run):

```text
cd console && npx tsx tests/execution-security.test.ts
exit code: 1
AssertionError [ERR_ASSERTION]: git_diff must still return the normal diff
  "diff": "diff --git a/a.txt b/a.txt\nindex 4b48dee..e69de29 100644\n--- a/a.txt\n+++ b/a.txt\n@@ -1 +0,0 @@\n-original\n"
```

The hostile clean filter ran during `git_diff` and converted the file to empty
content. The marker script ran. This is the filter-driver reproduction.

After the fix:

```text
PASS R287 git confinement: fsmonitor/diff driver/filter driver/alias/hooks script never ran, normal status/diff/log/branch/commit work, sibling prefix refused
ALL EXECUTION SECURITY TESTS PASSED
exit code: 0
```

## What the test proves

| Case | Expected | Result |
| --- | --- | --- |
| Hostile `filter=r287evil` selected by `.gitattributes`, with clean/smudge pointing at marker script | marker never created, no sibling secret, normal diff of `a.txt` contains `changed` | pass |
| Same filter on `git_status`, `git_log`, `git_branch` list, `git_commit` | marker never created, normal results and history remain | pass |
| Plain attributes `text=auto eol=lf linguist-documentation=false` | status sees modified file, diff contains change, log and commit succeed | pass |
| Sibling-prefix paths (`../work-evil/secret.txt`, absolute sibling path, `../work-evil`) | refused with no secret content | pass |

## Changes

- `console/agent-env-mcp-server/src/git/service.ts`:
  - `collectWorkspaceFilterNames` walks regular workspace directories (bounded
    to 10,000, no symlink following), reads root and nested `.gitattributes`
    plus `.git/info/attributes`, and collects every `filter=<name>` value.
  - `buildLocalGitSafetyArgs` adds
    `-c filter.<name>.clean=cat -c filter.<name>.smudge=cat -c filter.<name>.process=`
    for each collected name, plus `-c core.attributesFile=/dev/null`
    (`NUL` on Windows).
  - `buildSafeGitEnv` adds `GIT_ATTR_NOSYSTEM=1`.
  - Every `runGit` call uses the dynamic safety args; normal plain attributes
    are not refused.
- `console/agent-env-mcp-server/src/git/pull-request.ts`: its git calls use the
  same `buildLocalGitSafetyArgs(this.workspace)`. The explicit `pr_create`
  credential helper and `GITHUB_TOKEN` push handoff stay unchanged.
- `console/tests/execution-security.test.ts`: extended
  `testR287GitConfinement` with the hostile filter driver and the plain
  attributes repository.
- `console/docs/untrusted-content.md`: added the R292 / T75b section and removed
  the R287 filter limit.
- `console/CHANGELOG.md`: entry under `## 0.1.72`.

No change to `runtime.ts`, `task-jobs.ts`, console routes,
`context-cost-check.mts`, the conformance baseline or the fixture adapter.

## Gates

Run from `console/` unless shown otherwise:

- Focused suite `npx tsx tests/execution-security.test.ts` — exit 0 (PASS line
  above); with the R287 code it exited 1 (before-fix output above).
- `npm test` — exit 0 (all 88 suites, including the focused suite).
- `npm run lint` (`tsc --noEmit`) — exit 0.
- `cd agent-env-mcp-server && npm run verify:docs` — exit 0 (29 files, 171
  links, 59 anchors; console 385 tools in 52 groups, 88 suites).
- `MCP_AIO_DIR=. node scripts/check-facts.mjs` — exit 0 (`facts match: 0.1.72
  with 385 tools in 52 groups, 88 test suites, 7 client profiles`).
- `npm run security:scan` — exit 0 (`high=0 medium=85 files=320 packages=391`,
  `poisoningTools=382 poisoningSkills=6 poisoningBlocking=0`, surface pin and
  manifest match). The extra medium item is the R290
  `scripts/context-cost-check.mts` plain-HTTP literal; it is not from R292.
  `console/docs/proof-security/dependency-scan.md` refreshed and included in the
  commit.

## Limits

Full text in `console/docs/untrusted-content.md` under "Git filter drivers are
neutralised (R292 / T75b)". Short version:

- The attributes scan stops at 10,000 directories and follows no symlinks. A
  filter selected only below that bound, or created after the scan and before
  git starts, is not neutralised.
- A repository that depends on an external filter to convert content (for
  example Git LFS) now gets raw bytes through `cat`; no command runs, and the
  converted form is not applied.
- Non-execution `.git/config` keys, the explicit push credential handoff, and
  other tools that run commands stay as documented in R287.

## Push and CI

Commit `e8aec9fb` pushed to `main` (rebased on `83fddf32`, after R290 / T79 and
R291). A later commit `22db76df` landed on `main` while CI was queued.

CI check-runs on `e8aec9fb` at the read (6): 4 completed success, 1 completed
failure, 1 still in progress.

- Success: `Composite action`, `Container image`, `Page against the repository`
  and `npm tarball`.
- In progress: `Scores against the budget`.
- Failure: `Server startup and memory gate`,
  `coldStartMs=686.59 (limit 675)`. This is the same cold-start timing miss as
  R283 and R287; R292 changes no server startup code or build input. No
  threshold was changed.
- The `CI` run 623 is still pending on the shared `main` concurrency group, and
  `Lighthouse` run 694 is in progress. Other workflows for this commit:
  `Distribution` and `Site version` completed success.

All required local gates passed on the rebased tree: focused suite, `npm test`,
`npm run lint`, `verify:docs`, `check:facts` and `security:scan` with a matching
committed report.
