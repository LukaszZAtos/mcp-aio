# R336 — hostile git repository config paths

Date: 2026-12-19
Repo: `LukaszZAtos/mcp-aio`, `main`
Test: `console/tests/execution-security.test.ts` → `testR336GitHostileConfigPaths`
(17 rows, fresh temporary hostile repositories under `/tmp`, no shared path).

## Commands audited

Every git command the server runs on a workspace repository:

- `console/agent-env-mcp-server/src/git/service.ts` (`GitService.runGit`):
  `rev-parse --is-inside-work-tree`, `init -b`, `status --porcelain=v1 --branch`,
  `diff --no-ext-diff --no-textconv --no-color [--cached] [-- path]`,
  `log -n <n> --pretty=format:...`, `branch --format=...`,
  `checkout -b <branch> [<from>]`, `checkout <branch>`, `branch -d|-D <branch>`,
  `add -- <paths>`, `add -A`, `-c user.name=... -c user.email=... commit -m`,
  `rev-parse HEAD`.
- `console/agent-env-mcp-server/src/git/pull-request.ts`
  (`PullRequestService.run`): `rev-parse --verify --quiet`,
  `config --get remote.origin.url`, `remote get-url origin` (fallback),
  `remote get-url --push origin` (new, validation before push),
  `diff --numstat --no-color`, `ls-files --others --exclude-standard`,
  `log --pretty=format:...`, `add -- <paths>`, `add -A`,
  `diff --cached --name-only`, `rev-parse HEAD`,
  `-c credential.helper=!f()... push --receive-pack=git-receive-pack --set-upstream origin HEAD:refs/heads/<branch>`.
- `console/agent-env-mcp-server/src/tools/verification.ts`
  (`verify_diff_review`, `verify_repo_secrets_hygiene`, `runMasterWorkGate`):
  `rev-parse --abbrev-ref HEAD`, `status --porcelain`,
  `diff --stat --no-ext-diff --no-textconv --no-color`, `ls-files`,
  `rev-list --all --max-count=80`, `log --all --max-count=120 --format=%ae`,
  `grep -nIE ... -- ...`.

## Results: one row per path

Before = focused suite on the unfixed tree, exit 1.
After = focused suite on the fixed tree, exit 0
(`ALL EXECUTION SECURITY TESTS PASSED`).

| Path (test row) | Before | After | Fix or reason no fix needed |
| --- | --- | --- | --- |
| `core.hooksPath` | PASS | PASS | Already closed: `-c core.hooksPath=/dev/null` in `LOCAL_GIT_SAFETY_ARGS`. |
| `core.fsmonitor` (`git_*` tools) | PASS | PASS | Already closed: `-c core.fsmonitor=false`. |
| `core.fsmonitor` (`verify_diff_review`) | **FAIL** — hostile script ran on `git status` | PASS | Fixed: `runDiffReviewVerification` now runs git with `buildLocalGitSafetyArgs` and `buildSafeGitEnv`; diff adds `--no-ext-diff --no-textconv`. |
| `core.fsmonitor` (`verify_repo_secrets_hygiene`) | **FAIL** — hostile script ran on `git ls-files` | PASS | Fixed: `runRepoSecretsAndHygieneAudit` now runs its git calls with the same safety args and clean env. |
| `core.pager` | PASS | PASS | Already closed: `-c core.pager=cat`; tools run non-interactive. |
| `credential.helper` and per-URL credential config | **FAIL** — hostile helper ran with `GITHUB_TOKEN` in push env | PASS | Fixed: `-c credential.helper=` in `LOCAL_GIT_SAFETY_ARGS` clears repository helpers and per-URL `credential.<url>.helper`; the push token helper is added after it. |
| `sshCommand` / `GIT_SSH_COMMAND` | **FAIL** — repository `core.sshCommand` ran on push to an ssh remote | PASS | Fixed: `core.sshCommand=false` in safety args; `PullRequestService.remote()` refuses non-http(s), non-file remotes before push; `buildSafeGitEnv` does not copy process `GIT_SSH_COMMAND`. |
| `url.*.insteadOf` / `url.*.pushInsteadOf` | **FAIL** — push and token went to another http host | PASS | Fixed: `create()` compares configured `remote.origin.url` with `git remote get-url --push origin`; a different http(s) URL or non-file scheme is refused (`REMOTE_REWRITTEN` / `UNSUPPORTED_REMOTE`). A rewrite to a local path stays allowed for the existing PR test. |
| `protocol.ext.allow` / `ext::` remote | PASS | PASS | Already closed: `-c protocol.ext.allow=never`; `remote()` now also refuses the scheme in code; `protocol.allow=never` with http/https/file allowed is added. |
| `diff.external` / `textconv` | PASS | PASS | Already closed: `--no-ext-diff --no-textconv` on tool diff and verification diff; config override not needed. |
| `filter.*.clean` / `smudge` / `process` | PASS | PASS | Already closed: workspace attribute filter names collected and overridden with `cat` / empty process; `core.attributesFile` forced empty. |
| `core.worktree` | PASS | PASS | Already closed (R329): git reports the repo is not a work tree; no outside content returned. |
| `include.path` | PASS | PASS | No new channel: overrides apply after included config too. Row includes fsmonitor, pager, sshCommand, diff, filter, gpg signing and credential helper. |
| `core.attributesfile` | PASS | PASS | Already closed: `-c core.attributesFile=/dev/null` and `GIT_ATTR_NOSYSTEM=1`. |
| `remote.*.receivepack` | **FAIL** — hostile script ran during push | PASS | Fixed: push passes `--receive-pack=git-receive-pack` (the `-c` key override did not stop it); push still reaches the local bare remote. |
| `remote.*.uploadpack` | PASS | PASS | No product command fetches or runs `ls-remote`; `-c remote.origin.uploadpack=git-upload-pack` added as defence in depth. |
| `push.*` / `remote.origin.pushurl` | **FAIL** — push went to the `pushurl` repository instead of `origin` | PASS | Fixed: push URL is validated against the configured `origin`; a local origin redirected by `pushurl` is refused; push uses an explicit refspec and remote name `origin`. |

## Reproduced before fix

7 of 17 rows: `core.fsmonitor` (2 verification paths), `credential.helper`
and per-URL config, `core.sshCommand` / `GIT_SSH_COMMAND`, `url.*.insteadOf` /
`pushInsteadOf`, `remote.*.receivepack`, and `push.*` /
`remote.origin.pushurl`. All 7 pass after the fix. 10 rows passed before and
still pass; the R287 and R329 tests and the normal commit, branch, diff, log
and local push checks still pass.

## Changes

- `console/agent-env-mcp-server/src/git/service.ts`: `LOCAL_GIT_SAFETY_ARGS`
  adds `core.sshCommand=false`, `credential.helper=`, `protocol.allow=never`,
  `protocol.ext.allow=never`, `protocol.http.allow=always`,
  `protocol.https.allow=always`, `protocol.file.allow=always`,
  `remote.origin.uploadpack=git-upload-pack`. R329 signing flags kept.
- `console/agent-env-mcp-server/src/tools/verification.ts`: git calls in
  `runDiffReviewVerification` and `runRepoSecretsAndHygieneAudit` use
  `buildLocalGitSafetyArgs` and `buildSafeGitEnv`; diff adds
  `--no-ext-diff --no-textconv --no-color`.
- `console/agent-env-mcp-server/src/git/pull-request.ts`: scheme validation on
  `origin` (http(s) or local file only), push URL rewrite/redirect validation,
  and `--receive-pack=git-receive-pack` on push.
- `console/tests/execution-security.test.ts`: `testR336GitHostileConfigPaths`
  called from `main`; imports `PullRequestService`,
  `runDiffReviewVerification`, `runRepoSecretsAndHygieneAudit`.
- `console/CHANGELOG.md`: R336 entry under `## 0.1.72`.
- No tool name, description, schema, count, threshold, workflow, version or
  past proof changed.

## Focused test output

Before fix (`npx tsx tests/execution-security.test.ts`, exit 1):

```
R336 core.fsmonitor (verify_diff_review): FAIL - core.fsmonitor verify_diff_review: hostile script ran: R336_HOSTILE_RAN ...
R336 core.fsmonitor (verify_repo_secrets_hygiene): FAIL - ... hostile script ran ...
R336 credential.helper and per-URL credential config: FAIL - credential.helper: hostile script ran: ... cred get
R336 sshCommand / GIT_SSH_COMMAND: FAIL - core.sshCommand: hostile script ran: ... -G git@example.invalid
R336 url.*.insteadOf / url.*.pushInsteadOf: FAIL - url.insteadOf must not send the push or token to another host
R336 remote.*.receivepack: FAIL - remote.origin.receivepack: hostile script ran: ... receivepack ...
R336 push.* / remote.origin.pushurl: FAIL - remote.origin.pushurl must not redirect the push to another repository
Error: R336 git hostile config paths failed (7 of 17): ...
```

After fix (exit 0):

```
PASS R336 core.hooksPath ...
PASS R336 core.fsmonitor (git_* tools) ...
PASS R336 core.fsmonitor (verify_diff_review) ...
PASS R336 core.fsmonitor (verify_repo_secrets_hygiene) ...
PASS R336 core.pager ...
PASS R336 credential.helper and per-URL credential config ...
PASS R336 sshCommand / GIT_SSH_COMMAND ...
PASS R336 url.*.insteadOf / url.*.pushInsteadOf ...
PASS R336 protocol.ext.allow / ext:: remote ...
PASS R336 diff.external / textconv ...
PASS R336 filter.*.clean / smudge / process ...
PASS R336 core.worktree ...
PASS R336 include.path ...
PASS R336 core.attributesfile ...
PASS R336 remote.*.receivepack ...
PASS R336 remote.*.uploadpack ...
PASS R336 push.* / remote.origin.pushurl ...
PASS R287 git confinement: ...
PASS R329 hostile repository content: ...
PASS R329 symlink and path traversal: ...
PASS R329 argument injection: ...
PASS R329 fetch redirect and scheme escape: ...
ALL EXECUTION SECURITY TESTS PASSED
```

## Gates

All ran on the fixed tree after the final edit.

- Focused suite before fix: `cd console && npx tsx tests/execution-security.test.ts` → exit 1, 7 of 17 R336 rows failed (output above).
- Focused suite after fix: same command → exit 0, all 17 R336 rows, R287 and R329 pass, `ALL EXECUTION SECURITY TESTS PASSED`.
- `cd console && npm test` → exit 0; last lines `context-ci-hook.test.ts: ok ...`, `NPM_TEST_EXIT=0`. Existing `A5 pull request tools` suite passed (normal PR push output works with the safety args).
- `cd console && npm run lint` → exit 0 (`tsc --noEmit`).
- `cd agent-env-mcp-server && npm run verify:docs` → exit 0.
- `MCP_AIO_DIR=. npm run check:facts` → exit 0 (`facts match: 0.1.72 with 384 tools in 52 groups, 88 test suites, 7 client profiles`).
- `cd console && npm run security:scan` → exit 0 on the final rebased tree (`high=0 medium=96 files=338 packages=391 poisoningTools=382 ... surfacePin=match surfaceManifest=match`); `console/docs/proof-security/dependency-scan.md` refreshed by the scan.
- `cd console && npm run verify:generated` → exit 0 (`PASS verify:generated: 6/6 artifacts fresh`).
- Focused suite rerun after the rebase: exit 0, `ALL EXECUTION SECURITY TESTS PASSED`.

Note: `console/src/server/demo-git.ts` also runs `git init/add/commit`, but only
on its own fixed seed files inside the console home demo directory, then uses
`GitService` for every later command; no workspace repository setting reaches
those seed calls. The root `agent-env-mcp-server/src` copy has no git command.

## CI

Check-runs are reported in the pull request/commit report for the pushed
commit. `Page against the repository` and `Deploy production site` are
expected to fail until the site deploy has its credential.
