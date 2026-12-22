# Pull request secret scan refuses workspace symlinks — proof

Date: 2026-12-22. Repository: `mcp-aio`, branch `main`, based on `767aef3b`.
Version stays `0.1.75`; tools stay 392 in 52 groups, 88 suites stay 88, no
profile, dependency or tool-surface change.

## 1. Bug proved before the fix

`PullRequestService.blockedFiles` in
`console/agent-env-mcp-server/src/git/pull-request.ts` built
`absolute = isAbsolute(file.path) ? file.path : join(this.workspace, file.path)`
and then called `stat(absolute)` and `readFile(absolute)`. A workspace symlink
listed as an untracked change (for example `leak.txt -> ../outside-secret.txt`)
was therefore measured and read outside the workspace; when the outside content
matched a secret rule it appeared in `blocked` with its reason and line number.
`gates()` also read `join(this.workspace, 'package.json')`, following a
symlinked package manifest.

Regression added to existing `console/tests/execution-security.test.ts`
(`testPullRequestSymlinkScan`): temp Git repo with a base commit, an untracked
symlink `leak.txt` pointing to `../outside-secret.txt` containing a GitHub
token pattern. Pre-fix:

```text
AssertionError [ERR_ASSERTION]: symlink target outside workspace must not be measured
  actual: 41,
  expected: null,
```

(`files[].bytes` was the outside file size.)

## 2. Fix

- `blockedFiles` resolves every `file.path` with
  `await resolveInsideReal(this.workspace, file.path)` before `stat`/`readFile`;
  a `PathError` (symlink, traversal, absolute outside path) skips the file with
  `continue` and leaves `bytes: null` / no `blocked` entry. Normal relative and
  absolute-inside-workspace paths keep working via the same resolver.
- `gates()` resolves `package.json` with `resolveInsideReal` before reading;
  a symlinked or missing manifest falls into the existing empty-scripts path.
- Remove the now-unused `isAbsolute` import; `join` and `resolveInsideReal` are
  used for other workspace paths.

## 3. Verification

- Pre-fix `npx tsx tests/execution-security.test.ts` — RED with
  `symlink target outside workspace must not be measured` (`actual: 41`,
  `expected: null`).
- Post-fix `cd console && npx tsc --noEmit` — exit 0.
- Post-fix `npx tsx tests/execution-security.test.ts` — EXIT 0:
  `PASS pull request symlink scan: untracked symlink outside target neither measured nor scanned`,
  `ALL EXECUTION SECURITY TESTS PASSED`.
- `npm run lint` — exit 0.
- `node scripts/build-id.mjs --write` — refreshed if needed;
  `npx tsx scripts/verify-generated.mts` — 18/18 fresh.
- `agent-env-mcp-server`: `npm run verify:docs` — PASS.
- `bun run check:facts` — 0.1.75 with 392 tools, 88 suites.

## 4. Limits

- The static `resolveInside` gate and behavioral symlink tests do not cover
  every hand-rolled path helper in the repo; this fix is pinned by its own
  regression test. Git itself still reports symlink paths in the file list;
  only their target is never measured or scanned.
- Binary/large-file and secret-content blocking behavior for legitimate regular
  files is unchanged (same path rules, size limits and line-number detail).
