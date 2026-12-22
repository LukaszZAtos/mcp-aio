# R329 — December advisory classes audit

**Date:** 2026-12-19 (R329)
**Base commit:** `d2ca41b1` (`main` after `git pull --rebase origin main`);
rebased onto `a37036a0` (R328) after other chats landed R330 and the console
stream recovery commits. All other chats' changes were kept.
**Facts:** console 0.1.72; 392 tools / 52 groups / 88 suites / 7 profiles / 20
hosts / 6 languages. No version bump, no new MCP tool, no new suite, no tool
name, description, schema or count change, no threshold or workflow change, no
past proof change.

## Advisories read

Read the release notes for `modelcontextprotocol/servers` **v2.7.0**
(2026-12-05, 32 advisories), **v2.8.0** (2026-12-11, 1 advisory) and **v2.9.0**
(2026-12-18, 2 advisories), and the GitHub advisory database summaries. The 35
December advisories cover repository-config program execution, repository
paths/hooks/submodules/symlinks, filesystem read-only and symlink races, fetch
and robots/parser DoS, memory symlink races and a git remote credential leak.
Four classes have a counterpart in our own git, filesystem, sandbox and fetch
code. Each class got one test case in the existing suite
`console/tests/execution-security.test.ts` (88 suites stay 88). The tests ran
before any fix and then after the fix.

## Class results

| Class | Test name | Result before | Result after | Fix or reason none is needed |
| --- | --- | --- | --- | --- |
| Hostile repository content (hooks, config, submodules, paths) | `testR329HostileRepositoryContent` | **FAIL**: `hostile gpg.program script ran during git_commit` (repository `.git/config` set `commit.gpgsign = true` and `gpg.program = <script>`; `git_commit` ran the script, and git reported `gpg failed to sign the data`). The `core.worktree` check already refused the outside tree. | **PASS**: `PASS R329 hostile repository content: gpg.program never ran, core.worktree stayed confined` | **FIXED.** `console/agent-env-mcp-server/src/git/service.ts` `LOCAL_GIT_SAFETY_ARGS` now passes `-c commit.gpgsign=false -c tag.gpgsign=false`, so repository signing config cannot start `gpg.program`. `core.worktree` is already confined: git reports the repo is not a work tree and no outside file content is returned. Existing `testR287GitConfinement` keeps the fsmonitor, config hook, hooksPath, alias, `diff.external`, `textconv` and filter-driver cases; the sibling-prefix path cases also still pass. No submodule transport helper can be reached without a remote operation, and the read tools do not run one. |
| Symlink and path traversal on reads and writes | `testR329SymlinkTraversal` | **PASS**: `PASS R329 symlink and path traversal: reads, writes, lists and ../ refused` | **PASS**: `PASS R329 symlink and path traversal: reads, writes, lists and ../ refused` | **No product change.** `resolveInsideReal` in `console/agent-env-mcp-server/src/lib/fsx.ts` refuses null bytes, lexical escapes, `..` traversal and every symbolic-link component with `lstat`, and re-checks after an optional swap hook. `fs_read`, `fs_list` and `fs_write` refuse the symlinked file, symlinked directory and `../` path and never return outside content. R276 already covers the wider symlink and swap corpus. |
| Command injection through arguments | `testR329ArgumentInjection` | **PASS**: `PASS R329 argument injection: shell metacharacters, option names and --output paths refused` | **PASS**: `PASS R329 argument injection: shell metacharacters, option names and --output paths refused` | **No product change.** Git tools call `execFile` with an argv array and never a shell. `git_branch` rejects `x; touch <file>` and `--exec-path=...` through `validateBranchName` (shell characters, leading dash, `..` and `@{` refused). `git_diff` resolves the path inside the workspace and passes it after `--`, so `--output=...` is treated as a relative path and creates no file. A commit message with shell syntax is passed as one `-m` argument and runs nothing. |
| Fetch redirect or scheme escape | `testR329FetchRedirectEscape` | **PASS**: `PASS R329 fetch redirect and scheme escape: file/data redirects and metadata hop refused` | **PASS**: `PASS R329 fetch redirect and scheme escape: file/data redirects and metadata hop refused` | **No product change.** `fetchGuarded` in `console/agent-env-mcp-server/src/lib/ssrf.ts` follows redirects manually and calls `validateOutboundUrl` on every hop. A `302` to `file:///etc/passwd` or `data:` is refused with `only http:// and https:// URLs are allowed`; `validateOutboundUrl` also refuses `file:` and the link-local metadata address `169.254.169.254` unless the test-only `allowLocal` switch is on. The IP that passes validation is pinned to the connection. |

## Test details (before fix)

```text
cd console && npx tsx tests/execution-security.test.ts
exit code: 1
R329 hostile repository content: FAIL - hostile gpg.program script ran during git_commit
PASS R329 symlink and path traversal: reads, writes, lists and ../ refused
PASS R329 argument injection: shell metacharacters, option names and --output paths refused
PASS R329 fetch redirect and scheme escape: file/data redirects and metadata hop refused
Error: R329 December advisory classes failed: hostile repository content: hostile gpg.program script ran during git_commit
```

## Test details (after fix)

```text
cd console && npx tsx tests/execution-security.test.ts
exit code: 0
PASS R287 git confinement: fsmonitor/diff driver/filter driver/alias/hooks script never ran, normal status/diff/log/branch/commit work, sibling prefix refused
PASS R329 hostile repository content: gpg.program never ran, core.worktree stayed confined
PASS R329 symlink and path traversal: reads, writes, lists and ../ refused
PASS R329 argument injection: shell metacharacters, option names and --output paths refused
PASS R329 fetch redirect and scheme escape: file/data redirects and metadata hop refused
ALL EXECUTION SECURITY TESTS PASSED
```

The hostile repository test uses a temporary directory under `/tmp` only. It
never points a hostile repository at a shared path.

## Changes

- `console/agent-env-mcp-server/src/git/service.ts`: added
  `-c commit.gpgsign=false` and `-c tag.gpgsign=false` to the shared
  `LOCAL_GIT_SAFETY_ARGS` (used by local git tools and `pull-request.ts`).
- `console/tests/execution-security.test.ts`: added
  `testR329AdvisoryClasses` and its four class checks
  (`testR329HostileRepositoryContent`, `testR329SymlinkTraversal`,
  `testR329ArgumentInjection`, `testR329FetchRedirectEscape`) to the existing
  suite.
- `console/CHANGELOG.md`: entry under `## 0.1.72`.
- `console/docs/proof-security/dependency-scan.md`: refreshed by
  `npm run security:scan` after the source change.
- `console/docs/proof/r329-december-advisory-audit.md`: this proof.

No tool name, description, input schema, output schema, annotation, tool
count, group count, suite count, profile, threshold, conformance baseline,
workflow or earlier proof changed.

## Gates

Run from `console/` unless shown otherwise:

- New tests before fix: `npx tsx tests/execution-security.test.ts` — exit 1
  (hostile repository content failed with the gpg marker effect; the other
  three classes passed).
- New tests after fix: `npx tsx tests/execution-security.test.ts` — exit 0
  (`ALL EXECUTION SECURITY TESTS PASSED`).
- `npm test` — exit 0 on the final tree after the rebase (all console suites,
  including the new `realtime-stream` suite from main and the focused
  `execution-security` suite; log ends with `context-ci-hook.test.ts: ok` and
  `NPM_TEST_EXIT=0`).
- `npm run lint` (`tsc --noEmit`) — exit 0.
- `cd agent-env-mcp-server && npm run verify:docs` — exit 0 (every link,
  anchor and number matches; unpublished versions intact).
- `MCP_AIO_DIR=. npm run check:facts` — exit 0 (`facts match: 0.1.72 with 391
  tools in 52 groups, 88 test suites, 7 client profiles (local checkout)`).
- `npm run security:scan` — exit 0 (`high=0 medium=92 files=330 packages=394`,
  `poisoningTools=382 poisoningSkills=6 poisoningBridge=0 poisoningBlocks=0`,
  surface pin and manifest match); report refreshed.
- `npm run verify:generated` — exit 0 (`PASS verify:generated: 6/6 artifacts
  fresh`). After the rebase onto `a37036a0`, the site build id in
  `src/build-id.ts` was stale (`ce8fa0ae3d08012d`; the site inputs produced
  `27183e8be49be003` after another chat changed `console/package.json`).
  `node scripts/build-id.mjs --write` was run and `--check` passes; the new id
  `27183e8be49be003` is in the same commit, and `verify:generated` passes again.

## Push and CI

Commit `47b2e0a3` was pushed to `main` after rebasing onto `21282a6e` (R333
CI baseline commits). Other chats moved `main` to `290f1dbf` while the checks
ran.

CI check-runs on `47b2e0a3` (`27` total): `26` success, `1` failure,
`0` pending.

- Success: `Root site`, `Operator console`, `Console widths`, `Node 20`, `Node
  22`, `Node 24`, `Documentation claims`, `Dependency and surface scan`,
  `Context cost claims`, `Context cost live measurement`, `Scores against the
  budget`, `Server startup and memory gate`, `Server speed and memory`,
  `Server memory load`, `Real Chromium`, `Real Docker`, `Every image in the
  build`, `Console container image`, `Container image`, `Packed tarball`, `npm
  tarball`, `Composite action`, `MCP Registry entry`, `Official client
  interoperability`, `Agent UX evaluation` and `Identity and sweep preflight`.
  The `Site images`, `Lighthouse` and `Distribution` workflow runs for
  `47b2e0a3` also completed success.
- Failure: `Page against the repository`. The site inputs moved when another
  chat changed `console/package.json` (`bf7148ad`), so the tree now computes
  build id `27183e8be49be003` (regenerated here and green in `Root site` and
  `Operator console`). Live production still serves `ce8fa0ae3d08012d`, and
  production is deployed by hand with Freebuff Sites (`site-version.yml`
  comment, `console/docs/site-deploy.md`). The live check therefore reports
  `live build ce8fa0ae3d08012d does not match main build 27183e8be49be003`
  until the site is deployed. The same check failed for the neighboring main
  commits `21282a6e`, `c33c52ea`, `3aadc956` and `290f1dbf`.
