# R367 — git `ext::` negative path and credential redaction

- **Task:** R367 (requested number for the T118 advisory; the round-35 table already maps T118 to R365 and R367 to T120, and that table is intentionally not edited here).
- **Advisory:** GHSA-3vc8-qc33-7g2j — `mcp-server-git` `ext::` remote helper and credential leak.
- **Base:** `f2f8f7f2` (`origin/main`, pulled with `--rebase` before the commit); console base version is `0.1.73` from the upstream pull, standalone is `0.2.0`. This change does not bump a version, publish, tag or force-push. The work started on `0.1.72` and the upstream pull brought unrelated commits, including `0.1.73` and the refreshed 0.1.73 gallery; nothing from those commits is reverted. No R367 tool, count, threshold or prefix hash changed.
- **No new tool, group, dependency or threshold:** console remains 392 tools / 52 groups; standalone remains 88 tools / 22 groups; 88 console suites unchanged; prefix hashes and manifest unchanged.

## Red test before the change

The regression test was added to the existing `console/tests/execution-security.test.ts` before the validator existed. It failed with the validator missing (exit 1):

```text
$ cd console && npx tsx tests/execution-security.test.ts
Error [ERR_MODULE_NOT_FOUND]: Cannot find module '.../console/agent-env-mcp-server/src/lib/git-remote.js' imported from .../console/tests/execution-security.test.ts
    code: 'ERR_MODULE_NOT_FOUND'
Node.js v24.22.1
```

After the change the same suite prints:

```text
PASS R367 git ext negative path: 48 bad inputs rejected, 9 good inputs accepted, no fake git call, URL/query/header/env secrets sanitized in response and log
ALL EXECUTION SECURITY TESTS PASSED
```

## Validator contract

The validator is duplicated identically at:

- `console/agent-env-mcp-server/src/lib/git-remote.ts`
- `agent-env-mcp-server/src/lib/git-remote.ts`

Exports: `GIT_REMOTE_MAX_LENGTH = 2000`, `GitRemoteError`, `validateGitRemoteUrl`, `validateGitArgv`, `sanitizeGitSecrets`.

Allowed remote forms: `https://host/...`, `ssh://[user@]host[:port]/...`, `user@host:path` with an explicit host and non-flag path, and `git+https://host/...`. URLs are length-capped at 2,000 characters. Error messages never echo the input, so a secret in a rejected URL cannot leak through the refusal text.

Refused before any git process starts:

- `ext::`, case-insensitive, and any `scheme::` marker (`fd::`, `https::`, etc.)
- `file://`, `file:`, `git://`, `http://`, `ftp://` and every other scheme
- flags starting with `-`: `-c`, `-u`, `--upload-pack`, `--receive-pack`, `--config`, `--help` and any other `-...`
- control characters, NUL, CR/LF/TAB, and percent-encoded `%0a`, `%0d`, `%00`
- spaces, backslashes, and shell characters (`; | & outside query $ ( ) < > { } [ ] * ! ' "` and backtick)
- missing/empty/invalid host, port or ssh host, local paths, and relative paths

`validateGitArgv` also checks every git argument array: it rejects forbidden flags/NUL and runs every URL-like argument (and every `clone` remote target) through `validateGitRemoteUrl`. The one exact internal flag `--receive-pack=git-receive-pack` is allowlisted so the fixed safety value can be passed to `git push`; any other `--receive-pack` value is still rejected. No argument can inject `-c`, `--upload-pack`, `--config`, `-u` or a helper scheme.

## Bad-input matrix (48 inputs)

Each row is checked against the console validator, the standalone validator, console `validateGitArgv(['clone', input])` and standalone `validateGitArgv(['clone', input])`. All rows pass with the expected code and none starts a git process.

| # | Input | Expected code | Result |
|---:|---|---|---|
| 1 | `''` (empty) | `GIT_REMOTE_EMPTY` | PASS |
| 2 | `'   '` (blank) | `GIT_REMOTE_SPACE` | PASS |
| 3 | `https://github.com/octo/` + 2,000 `a` characters | `GIT_REMOTE_TOO_LONG` | PASS |
| 4 | `ext::sh -c id` | `GIT_REMOTE_EXT` | PASS |
| 5 | `ext::` | `GIT_REMOTE_EXT` | PASS |
| 6 | `EXT::/bin/sh` | `GIT_REMOTE_EXT` | PASS |
| 7 | `fd::3` | `GIT_REMOTE_SCHEME_MARKER` | PASS |
| 8 | `https::example.com/repo.git` | `GIT_REMOTE_SCHEME_MARKER` | PASS |
| 9 | `file:///etc/passwd` | `GIT_REMOTE_SCHEME` | PASS |
| 10 | `file:/etc/passwd` | `GIT_REMOTE_SCHEME` | PASS |
| 11 | `git://example.com/repo.git` | `GIT_REMOTE_SCHEME` | PASS |
| 12 | `http://example.com/repo.git` | `GIT_REMOTE_SCHEME` | PASS |
| 13 | `ftp://example.com/repo.git` | `GIT_REMOTE_SCHEME` | PASS |
| 14 | `-c core.sshCommand=id` | `GIT_REMOTE_FLAG` | PASS |
| 15 | `--upload-pack=evil` | `GIT_REMOTE_FLAG` | PASS |
| 16 | `--receive-pack=evil` | `GIT_REMOTE_FLAG` | PASS |
| 17 | `--config=core.fsmonitor=evil` | `GIT_REMOTE_FLAG` | PASS |
| 18 | `-u evil` | `GIT_REMOTE_FLAG` | PASS |
| 19 | `--help` | `GIT_REMOTE_FLAG` | PASS |
| 20 | `https://example.com/repo\n` | `GIT_REMOTE_CONTROL` | PASS |
| 21 | `https://example.com/repo\r` | `GIT_REMOTE_CONTROL` | PASS |
| 22 | `https://example.com/repo\t` | `GIT_REMOTE_CONTROL` | PASS |
| 23 | `https://example.com/repo\0` | `GIT_REMOTE_CONTROL` | PASS |
| 24 | `https://example.com/repo%0a` | `GIT_REMOTE_ENCODED_NEWLINE` | PASS |
| 25 | `https://example.com/repo%0Afoo` | `GIT_REMOTE_ENCODED_NEWLINE` | PASS |
| 26 | `https://example.com/repo%0dfoo` | `GIT_REMOTE_ENCODED_NEWLINE` | PASS |
| 27 | `https://example.com/repo name` | `GIT_REMOTE_SPACE` | PASS |
| 28 | `https://example.com/repo\evil` | `GIT_REMOTE_BACKSLASH` | PASS |
| 29 | `C:\repo` | `GIT_REMOTE_BACKSLASH` | PASS |
| 30 | `https://example.com/repo;id` | `GIT_REMOTE_SHELL` | PASS |
| 31 | `https://example.com/repo$(id)` | `GIT_REMOTE_SHELL` | PASS |
| 32 | `https://example.com/repo\|cat` | `GIT_REMOTE_SHELL` | PASS |
| 33 | ``https://example.com/repo`id` `` | `GIT_REMOTE_SHELL` | PASS |
| 34 | `https://example.com/repo'` | `GIT_REMOTE_SHELL` | PASS |
| 35 | `https://example.com/repo"` | `GIT_REMOTE_SHELL` | PASS |
| 36 | `https://example.com/repo<id` | `GIT_REMOTE_SHELL` | PASS |
| 37 | `https://example.com/repo&id` | `GIT_REMOTE_SHELL` | PASS |
| 38 | `ssh://` | `GIT_REMOTE_SSH_HOST` | PASS |
| 39 | `ssh://git@/repo.git` | `GIT_REMOTE_SSH_HOST` | PASS |
| 40 | `git@:repo.git` | `GIT_REMOTE_SSH_HOST` | PASS |
| 41 | `git@github.com:` | `GIT_REMOTE_SSH_HOST` | PASS |
| 42 | `git@-host:repo.git` | `GIT_REMOTE_SSH_HOST` | PASS |
| 43 | `https://` | `GIT_REMOTE_HOST` | PASS |
| 44 | `https:///repo.git` | `GIT_REMOTE_HOST` | PASS |
| 45 | `https://user@:443/repo.git` | `GIT_REMOTE_HOST` | PASS |
| 46 | `https://example.com:bad/repo.git` | `GIT_REMOTE_INVALID` | PASS |
| 47 | `../../../etc/passwd` | `GIT_REMOTE_SCHEME` | PASS |
| 48 | `github.com/octo/demo.git` | `GIT_REMOTE_SCHEME` | PASS |

## Good inputs (9 accepted)

`https://github.com/octocat/hello-world.git`, `https://github.com:443/octocat/hello-world.git`, `https://user:token@github.com/octocat/hello-world.git`, `git+https://github.com/octocat/hello-world.git`, `ssh://git@github.com/octocat/hello-world.git`, `ssh://github.com/octocat/hello-world.git`, `ssh://git@github.com:2222/octocat/hello-world.git`, `git@github.com:octocat/hello-world.git`, and `https://github.com/octocat/hello-world.git?token=abc&ref=main`.

## No process on refusal

The test puts a fake `git` first on `PATH` and calls standalone `syncGitRepo` with `ext::sh -c id`. The call rejects with `GitRemoteError` code `GIT_REMOTE_EXT`; the fake git marker file is absent, so validation happens before `spawn`/`execFile`.

## Credential redaction

R367 extends `console/agent-env-mcp-server/src/lib/redact.ts` and `agent-env-mcp-server/src/lib/redact.ts` and exposes `sanitizeGitSecrets` through the git validator:

- URL userinfo: `https://user:token@host/...` → `https://[REDACTED]@host/...`, plus `scheme://user:pass@` in any scheme.
- Query parameters: `access_token`, `token`, `auth`, `authorization`, `api_key`/`apikey`, `key`, `secret`, `password`/`passwd`, `sig`, `signature`, `credential`, `x-amz-signature`, `private_token` → `[REDACTED]`.
- Headers: `Authorization`, `Proxy-Authorization`, `Private-Token`, `X-Auth-Token`, `X-Api-Key`, `Api-Key`, `Cookie`, `Set-Cookie`, `X-Access-Token`, with optional `Bearer`/`Basic`/`Token` prefix; backslashes in JSON-escaped text are preserved so JSON remains valid.
- Environment values: names matching `TOKEN`, `SECRET`, `PASSWORD`, `PASSWD`, `API_KEY`, `APIKEY`, `PRIVATE_KEY`, `CREDENTIAL` (values at least 6 characters, skipping boolean/mode literals) are removed even when no secret-store entry exists.
- Stored secret values and the existing exact-pattern redaction still apply, and both `redactText` and `redactMessage` walk tool results and logs.

The regression test verifies a test token in each of four positions (URL userinfo, query string, `Authorization` header, `GITHUB_TOKEN` env) is absent from: `sanitizeGitSecrets` and standalone `sanitizeRootGitSecrets`, the `fail()` tool response, `formatSafeError(..., { includeMessage: true })` log line, and standalone `redactRootText`. Both responses and logs contain `[REDACTED]`. Git tool error paths in `console/agent-env-mcp-server/src/git/service.ts`, `console/agent-env-mcp-server/src/git/pull-request.ts`, `agent-env-mcp-server/src/sources/git.ts`, `agent-env-mcp-server/src/tools/git.ts`, `console/agent-env-mcp-server/src/tools/verification.ts`, `console/agent-env-mcp-server/src/deploy/deployment.ts`, `console/agent-env-mcp-server/src/env/toolchain.ts` and `agent-env-mcp-server/src/env/toolchain.ts` pass git stderr/stdout through `redactText`.

## Enforcement: does any git call skip the validator?

No production git call bypasses argument validation. Every `git` process starts with a validated argument array and `shell: false`, with `--` before positional arguments where git accepts it, and safe environment settings: `GIT_CONFIG_NOSYSTEM=1`, `GIT_TERMINAL_PROMPT=0`, `GIT_ASKPASS` set to an empty program (`/bin/true`, or `NUL` on Windows), `GIT_CONFIG_GLOBAL` empty, and `GIT_ALLOW_PROTOCOL=https:ssh`. The console's local repository test push is the only deliberate compatibility exception: when the repository's `origin` is a local filesystem path (not `file://`), the push environment adds `file` to `GIT_ALLOW_PROTOCOL` so existing R336/A5 local bare-repo tests keep passing; strict validation still rejects local paths and `file://` for agent-supplied URLs and for the console git tools. Repository safety config also sets `protocol.ext.allow=never`, `protocol.http.allow=never`, fixed upload-pack/receive-pack, and neutral filters/hooks.

### Validator users

| File | Entry point | Validator use |
|---|---|---|
| `console/agent-env-mcp-server/src/git/service.ts` | `GitService.runGit` | `validateGitArgv` before every local git command; safe env and safety args; redacted errors |
| `console/agent-env-mcp-server/src/git/pull-request.ts` | `PullRequestService.run`, `remote`, `create` | `validateGitArgv` on every run; `validateGitRemoteUrl` on origin URL and effective push URL; sanitized `url` returned, raw URL kept internal; `--receive-pack=git-receive-pack` fixed; `--` on push/remote get-url |
| `console/agent-env-mcp-server/src/tools/verification.ts` | diff review and hygiene checks | `validateGitArgv` on every arguments array before `execFileAsync`, `shell: false` |
| `console/agent-env-mcp-server/src/deploy/deployment.ts` | `gitText` | `validateGitArgv` before git call, safe env, `shell: false`, redacted stdout |
| `console/agent-env-mcp-server/src/env/toolchain.ts` | git probe | `validateGitArgv` for git, safe env, `shell: false` |
| `agent-env-mcp-server/src/sources/git.ts` | `assertGitTarget`, `git`, `gitHead` | `validateGitRemoteUrl` on source target; `validateGitArgv` on clone/fetch/reset/rev-parse; safe env; no shell; redacted failure |
| `agent-env-mcp-server/src/tools/git.ts` | `runGit` | `validateGitArgv`, safe env, `shell: false`, redacted stderr |
| `agent-env-mcp-server/src/env/toolchain.ts` | git probe | `validateGitArgv` when binary is git, safe env, `shell: false` |
| `agent-env-mcp-server/src/lib/cmdline.ts` | `runExecutable` | `shell: false` on spawn (all standalone external commands) |
| `console/tests/execution-security.test.ts` | `testR367GitExtNegative` | Tests both validators, both argv guards, fake-git refusal and all redaction surfaces |

Console `console/agent-env-mcp-server/src/tools/git.ts` has no direct spawn path; it calls `GitService`, which validates in `runGit`. Root git tools (`agent-env-mcp-server/src/tools/git.ts`) call standalone `runGit`, which validates. No raw `execFile('git', ...)` or `spawn('git', ...)` remains outside these entry points.

### Inventory: where an external URL/remote can reach git

| Git operation | Location | Guard / result |
|---|---|---|
| `git clone` | `agent-env-mcp-server/src/sources/git.ts` `syncGitRepo` (clone on first sync and after failed update) | Target passes `assertGitTarget` → `validateGitRemoteUrl`, then `validateGitArgv`; `--` before target and destination; `GIT_ALLOW_PROTOCOL=https:ssh`; `ext::`, `file://`, local paths, `git://`, flags and shell characters refused before spawn |
| `git fetch` | `agent-env-mcp-server/src/sources/git.ts` update path (`-C repoDir fetch --depth 1 -- origin HEAD`) | Origin is the already validated cached remote; `validateGitArgv`, `--` before origin/ref, safe env; failure removes clone and re-clones through validated target |
| `git push` | `console/agent-env-mcp-server/src/git/pull-request.ts` `create` | Origin and effective push URL checked with `validateGitRemoteUrl` (local path exception only for test remotes); repository rewrites refused; `validateGitArgv`; `--` before origin/refspec; fixed `--receive-pack=git-receive-pack`; token passed via env/credential helper, never argv |
| `git remote` (read/rewrite check) | `console/agent-env-mcp-server/src/git/pull-request.ts` `remote`, `effectivePushUrl` | `git config --get remote.origin.url` and `git remote get-url [--push] -- origin` run through `validateGitArgv`; returned URL sanitized before returning; both raw and effective URLs validated |
| `git pull` | — | No production code path invokes `git pull`. If added, it must go through the validator (the shared guard already treats `pull` as a remote command). |
| `git ls-remote` | — | No production code path invokes `git ls-remote`. |
| `git submodule` | — | No production code path invokes `git submodule`. |
| `git archive` | — | No git archive invocation exists (state archive code is file-system only). |
| `git remote add` | — | No production code path adds a remote; `pr_prepare` only tells the user the command. |
| `git bundle` | — | No production code path invokes `git bundle`. |
| Local-only git calls | `console/agent-env-mcp-server/src/git/service.ts`, `console/agent-env-mcp-server/src/git/pull-request.ts`, `console/agent-env-mcp-server/src/tools/verification.ts`, `console/agent-env-mcp-server/src/deploy/deployment.ts`, `console/agent-env-mcp-server/src/env/toolchain.ts`, `agent-env-mcp-server/src/tools/git.ts`, `agent-env-mcp-server/src/sources/git.ts`, `agent-env-mcp-server/src/env/toolchain.ts` | `init/status/diff/log/branch/commit/reset/add/rev-parse/switch/grep/ls-files/rev-list` and version probes run through the same `validateGitArgv` and safe env; `remote.ts`/service branch operations use `--` before branch/path positions. No external URL reaches these except the documented remote/push paths. |

## Gates (final worktree)

| Gate | Command | Result |
|---|---|---|
| Focused execution security | `cd console && npx tsx tests/execution-security.test.ts` | PASS, exit 0; `PASS R367 ... 48 bad inputs rejected, 9 good inputs accepted ...` |
| Console lint/typecheck | `cd console && npm run lint` | PASS, exit 0 (`tsc --noEmit`) |
| Console build | `cd console && npm run build` | PASS, exit 0 (client and `dist-server/` built) |
| Full console suite | `cd console && npm test` | PASS, exit 0 (`NPMTEST_RC=0`); all suites including execution-security, self-improvement, resilience, gallery, structured data and host smoke passed on `cd6f1e35`; rebased over the unrelated `54056742`/`f2f8f7f2` RAG and console commits before push |
| Standalone typecheck | `cd agent-env-mcp-server && npm run typecheck` | PASS, exit 0 |
| Standalone build | `cd agent-env-mcp-server && npm run build` | PASS, exit 0 |
| Standalone smoke | `cd agent-env-mcp-server && npm run smoke` | PASS, `557 passed, 0 failed`, exit 0; https git remote accepted, `file://` refused with `GIT_REMOTE_SCHEME`, `ext::` refused with `GIT_REMOTE_EXT` |
| Docs verification | `cd agent-env-mcp-server && npm run verify:docs` | PASS, exit 0 (29 files, 88 tools/22 groups, console 392 tools/52 groups) |
| Fact check | `npm run check:facts` and `MCP_AIO_DIR=. npm run check:facts` | PASS, exit 0; 0.1.73, 392 tools/52 groups, 88 suites, 7 profiles |
| Generated artifacts | `cd console && npm run verify:generated` | PASS, `6/6 artifacts fresh`, exit 0 (after `security:scan` refresh) |
| Security scan | `cd console && npm run security:scan` | PASS, exit 0; `high=0 medium=104 files=365 packages=394`, surface pin/manifest match; report refreshed in `console/docs/proof-security/dependency-scan.md` |
| Server memory load | `cd console && npx tsx scripts/memory-load.mts --calls=300 --sessions=50 --step=50 --no-write` | PASS, exit 0; `rss100=132.88MB` (limit 450), growth `3.54%` (limit 15), RSS after GC vs start `15.84%` (limit 20) |
| Whitespace check | `git diff --check` | PASS, exit 0 |

No R336 negative row was weakened or removed; the existing R336 suite including `remote.*.receivepack`, `uploadpack`, `protocol.ext.allow`, `url.*.insteadOf`, credential helper and ssh command rows stays green because the fixed internal receive-pack value is allowlisted and local test push keeps the file transport only for local bare remotes.
