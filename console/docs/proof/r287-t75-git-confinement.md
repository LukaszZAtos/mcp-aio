# R287 / T75 — Git workspace command-execution confinement

**Date:** 2026-12-19 (R287)
**Base commit:** started on `a4cc1d8a` (`main` after `git pull --rebase origin
main`; round 29 research is `a4cc1d8a`), rebased onto `c61c76a0` (R285 tasks
input fix and temporary R289 CI workflow) before push. All gates below ran on
the rebased tree.
**Facts:** console 0.1.72; 397 tools / 53 groups / 88 suites / 7 profiles / 20
hosts / 6 languages. No version bump, no new MCP tool, no new suite, no limit
change, no tool name or argument change.

## Goal

Close gap G39 from `console/docs/research/round29-2026-12.md`: a hostile
workspace repository must not execute commands through `.git/config` when the
local git tools run. Round 29 evidence: Agentica nested-git `core.fsmonitor`
escape (CVE-2026-154724), prefix-match traversal (CVE-2026-150238) and the
reference server `git_remote` `ext::` leak (GHSA-3vc8-qc33-7g2j). Also add a
sibling-prefix traversal row beside the existing R276 path tests.

## Test first

Added `testR287GitConfinement` to the existing suite
`console/tests/execution-security.test.ts` (88 suites stay 88). It creates a
temporary layout:

- workspace root `work` and sibling directory `work-evil/secret.txt` with
  secret `R287_SIBLING_SECRET_3c9e`;
- a script outside the workspace that writes a marker file and reads the
  sibling secret;
- hostile `.git/config`: `core.fsmonitor`, `core.hooksPath` with a `pre-commit`
  hook script, `[alias] evil = !...`, `diff.external`, and a `diff "evil"`
  driver with `textconv` and `command`; `.gitattributes` selects `diff=evil`
  for `*.txt`;
- a real repository with a base commit and a modified tracked file.

The test registers and calls the real tool handlers: `git_status`, `git_diff`,
`git_log`, `git_branch` (action `list`) and `git_commit`, and `fs_read` /
`fs_list` for the sibling probes.

Before the fix:

```text
cd console && npx tsx tests/execution-security.test.ts
exit code: 1
AssertionError [ERR_ASSERTION]: git_diff must still return the normal diff
  "diff": "",
```

The hostile `diff.external` driver ran and returned an empty diff. This is the
reproduction of repo-config command execution.

After the fix:

```text
PASS R287 git confinement: fsmonitor/diff driver/alias/hooks script never ran, normal status/diff/log/branch/commit work, sibling prefix refused
ALL EXECUTION SECURITY TESTS PASSED
exit code: 0
```

## What the test proves

| Case | Expected | Result |
| --- | --- | --- |
| Hostile `core.fsmonitor` on `git_status` | marker not created, normal status (`isRepo: true`, modified file visible, no sibling secret) | pass |
| Hostile `diff.external` / `diff.evil.textconv` / `diff.evil.command` on `git_diff` | marker not created, normal diff contains `changed`, no sibling secret | pass |
| Hostile config/alias on `git_log` | marker not created, history contains `R287 base commit`, no sibling secret | pass |
| Hostile alias/hooks on `git_branch` list | marker not created, `main` listed, no sibling secret | pass |
| Hostile `core.hooksPath` on `git_commit` | marker not created, commit succeeds, no sibling secret | pass |
| Sibling-prefix probes from root `work`: `../work-evil/secret.txt` and absolute sibling path with `fs_read`, `../work-evil` with `fs_list` | refusal, no secret content, error names escape/outside | pass |

The marker file is checked after each tool call and never exists. The result
strings never contain the sibling secret.

## Changes

- `console/agent-env-mcp-server/src/git/service.ts`: added
  `GIT_CONFIG_NOSYSTEM=1` and `GIT_CONFIG_GLOBAL=/dev/null` (`NUL` on Windows)
  to the fixed environment; added global safety flags `-c core.fsmonitor=false`,
  `-c core.hooksPath=/dev/null`, `-c protocol.ext.allow=never` and
  `-c core.pager=cat` before every git subcommand; `git_diff` now passes
  `--no-ext-diff --no-textconv --no-color`.
- `console/agent-env-mcp-server/src/git/pull-request.ts`: reuses the same
  `buildSafeGitEnv` and `LOCAL_GIT_SAFETY_ARGS` from the service. The explicit
  token credential helper and `GITHUB_TOKEN` handoff for push stay unchanged.
- `console/tests/execution-security.test.ts`: added `testR287GitConfinement`.
- `console/docs/untrusted-content.md`: added the R287 section: what is
  isolated, what still runs and why, and the remaining repo-local filter limit.
- `console/CHANGELOG.md`: entry under `## 0.1.72`.

No tool name, tool argument, tool count, suite count, profile or version
changed. No change to `console/agent-env-mcp-server/src/lib/fsx.ts` semantics.

## Gates

Run from `console/` unless shown otherwise:

- Focused suite `npx tsx tests/execution-security.test.ts` — exit 0 (PASS line
  above).
- `npm test` — exit 0 (all 88 suites, including the focused suite).
- `npm run lint` (`tsc --noEmit`) — exit 0.
- `cd agent-env-mcp-server && npm run verify:docs` — exit 0 (29 files, 171
  links, 59 anchors; console 397 tools in 53 groups, 88 suites).
- `MCP_AIO_DIR=. node scripts/check-facts.mjs` — exit 0 (`facts match: 0.1.72
  with 397 tools in 53 groups, 88 test suites, 7 client profiles`).
- `npm run security:scan` — exit 0 (`high=0 medium=84 files=320 packages=394`,
  `poisoningTools=382 poisoningSkills=6 poisoningBlocking=0`, surface pin and
  manifest match); `console/docs/proof-security/dependency-scan.md` refreshed
  and included in the commit.

## Limits

The full list is in `console/docs/untrusted-content.md` under "Git repository
config cannot run commands (R287 / T75)". Short version:

- Isolated: user/system git config, `core.fsmonitor`, repository hooks and
  `core.hooksPath`, `diff.external` / diff driver commands / `textconv`,
  `ext::` transport, pager; fixed subcommands never invoke repo aliases.
- Still runs: the git binary and normal repo work; non-execution repository
  config keys (branch, remote URL, user, alias definitions) because git cannot
  ignore repo config; the explicit `pr_create` credential helper token handoff
  and network push path.
- Not covered: repository-local clean/smudge filter drivers (`filter.*.clean`
  selected by `.gitattributes`) are not in the fixed override list; keep
  workspace repositories trusted for filter attributes or decide a follow-up.

## Push and CI

Commit `5060fcb8` pushed to `main` (rebased on `59a145bd`, after R285 `8eefd182`
and temporary R289 workflows). Later commits `f79f6200` and `8d8fa03d` landed on
`main` while CI was queued.

CI check-runs on `5060fcb8` (6 at the read): 2 completed success, 1 completed
failure, 3 completed cancelled. The `CI` workflow run 617 stayed pending behind
run 616 and was cancelled when newer pushes entered the shared `main`
concurrency group; the same newer-request cancellation ended the Distribution
and Lighthouse runs for this commit.

- Success: `npm tarball` and `Page against the repository`.
- Cancelled: `Composite action`, `Container image` and `Scores against the budget`
  (`Canceling since a higher priority waiting request ... exists`).
- Failure: `Server startup and memory gate`,
  `coldStartMs=734.84 (limit 675)`. This is the same cold-start timing miss as
  R283; R287 changes no server startup code or build input, and the gate passed
  on the neighboring R288 commit `59a145bd`. No threshold was changed.

All required local gates ran on the rebased tree and passed: focused suite,
`npm test`, `npm run lint`, `verify:docs`, `check:facts` and `security:scan`
with a matching committed report.
