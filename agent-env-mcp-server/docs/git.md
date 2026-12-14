# Git

Four tools read the repository that `AGENT_ENV_WORKSPACE_DIR` lives in, so an
agent can answer "what changed, on which branch, and what did it look like
before" without shelling out and parsing `git status` by hand.

| Tool | Answers |
| --- | --- |
| `git_status` | the branch, its upstream, commits ahead and behind, and every staged, unstaged, untracked and conflicted path |
| `git_diff` | the unified diff of the working tree, or of the index with `staged: true`, with file and line totals from git's own `--numstat` |
| `git_log` | the newest commits: hash, short hash, author, ISO date, subject, optionally for one path |
| `git_branch` | local and remote branches, the current one marked, with each branch's upstream and last commit date |

## What it needs

The `git` executable on `PATH`. There is nothing to configure: the tools resolve
the folder you pass against `AGENT_ENV_WORKSPACE_DIR`, then ask git for the
repository root, so a call from a subfolder works and the answer names the root
it found.

```sh
node dist/index.js --check      # reports git like every other tool
```

## Read-only on purpose

These tools observe; they do not rewrite. `commit`, `add`, `reset`,
`checkout`, `merge` and `push` are not reachable through them — that is the
point. A repository is the one place where a plausible-looking tool call can
destroy uncommitted work, so the writing side stays in `sandbox_exec`, where the
command line is visible in the trace and goes through the destructive-command
guard. An agent that wants to commit asks the human, or runs the command where
the user can see it.

## What each call returns

`git_status`, on a tree that has one modified file:

```json
{"root":"/work/app","branch":"main","upstream":"origin/main","ahead":1,"behind":0,
 "clean":false,"counts":{"staged":0,"unstaged":1,"untracked":0,"conflicts":0},
 "staged":[],"unstaged":[{"status":"M","path":"src/app.ts"}],"untracked":[],
 "conflicts":[],"hint":"git_diff shows what changed, git_diff with staged: true shows what is staged."}
```

`status` is git's porcelain column: `M` modified, `A` added, `D` deleted,
`R` renamed. `clean` is true only when all four counts are zero, so an agent
can branch on one field instead of comparing arrays.

`git_diff` reports the size of the change even when the patch itself is capped:

```json
{"diff":"…","files":3,"additions":41,"deletions":7,"truncated":false,"empty":false}
```

`files`, `additions` and `deletions` come from `git diff --numstat`, which is
read in the same call, so a 200 000-character patch still says how big it was.
Binary files count as a file with no line totals.

`git_log` returns records, not text:

```json
{"commits":[{"hash":"…","short":"a1b2c3d","author":"Ada","date":"2026-12-04T10:11:12+01:00","subject":"Add the retry"}],"count":1}
```

`git_branch` marks the current branch twice — `current` at the top level and
`current: true` on the record — so a client can read either shape.

## Limits and errors

- Every call runs argv, never a shell line, with `GIT_TERMINAL_PROMPT=0` (no
  credential prompt can hang the call), `GIT_OPTIONAL_LOCKS=0` (a read never
  takes the index lock) and `LC_ALL=C` (parseable output). The host environment
  is reduced to the variables a CLI needs: no tokens, no `GIT_ASKPASS`.
- 20 seconds per call. A hung filesystem or a network-backed checkout fails with
  a sentence rather than hanging the session.
- `git_diff` output is capped at `AGENT_ENV_MAX_OUTPUT_CHARS` (20 000 by
  default), head and tail kept, with `truncated: true`.
- A path outside the workspace is refused before git runs. `cwd` is a folder,
  and `path` is a file or folder, both relative to `cwd`.
- A folder that is not a repository is a failure that names the folder and the
  fix (`git init`), not a raw git message.
- A shallow clone stops at its boundary; `git_log` reports what git reports.

## What the tests prove

`npm test` builds a throwaway repository inside the smoke workspace, makes one
commit, then reads it back through the four tools: a clean tree with the branch
git reports, a modified file listed as unstaged, the added line in the diff with
`files: 1` and `additions: 1`, the same hunk from the index with `staged: true`,
one commit with its author and subject, the current branch marked, a path
outside the workspace refused before git runs, and a folder that is not a
repository explained with the fix. The suite needs `git` on `PATH`; the CI
runner has it.

## Pull requests

Four more tools in a `pr` group take a branch to a pull request, and stop at
every step that a person should decide. The group uses the `git` glyph and stays
out of the 40-tool `coding` profile.

| Tool | Answers |
| --- | --- |
| `pr_prepare` | the changed files with line counts, the commits, a proposed title and body built from the diff, the files that must not be committed, and the local gates |
| `pr_create` | one commit, the pushed branch and the opened pull request, or the reason it refused |
| `pr_status` | open, closed or merged, approvals, changes requested, conflicts, the last commit and the link |
| `pr_checks` | every check run and commit status for the head, plus "all green" or the red ones by name |

`pr_prepare` writes nothing. It reads the branch against its base
(`origin/main`, else `main`), lists the files, and reads every changed text file
under 512 KB for a private key block, an AWS key, a GitHub or Slack token, an
assigned secret, an `.env` file, a keystore or a certificate. A big binary is
named too. `safeToCommit` is false while a single file is blocked.

```json
{
  "branch": "feat/a5-pr-tools",
  "base": "origin/main",
  "changedFiles": 4,
  "proposal": { "title": "feat: a5 pr tools", "body": "## Summary\n\n- add the PR tools" },
  "blocked": [{ "path": ".env", "reason": "environment file", "detail": "the file name says it holds a credential" }],
  "safeToCommit": false
}
```

`pr_create` needs `confirm: true` and a `title`. It refuses on `main`,
`master` and `nightly`, runs the secret scan again before it stages anything,
pushes with `--set-upstream` and never with `--force`, and opens the pull
request through the GitHub API. It does not tag, merge or publish. When a pull
request for that branch already exists it answers with the existing one instead
of failing. A push needs the operator consent for the `git_push` action, the
same as any other push.

```json
{ "title": "feat: a5 pr tools", "base": "main", "confirm": true }
```

The GitHub token comes from `GITHUB_TOKEN` (or `GH_TOKEN`) in the server
environment. It reaches git through a credential helper and the API through an
`Authorization` header; it never appears in the command line, a tool answer or
a trace. Without a token the tool answers with one readable error and a stable code,
and stops. The server answers in English; the console prints the same code in
the operator's language:

```json
{ "ok": false, "code": "GITHUB_TOKEN_MISSING", "message": "No GitHub token: set GITHUB_TOKEN (or GH_TOKEN) in the server environment." }
```

`AGENT_ENV_GITHUB_API` points the API calls at another host, which is how the
suite drives a local stand-in without a network.
