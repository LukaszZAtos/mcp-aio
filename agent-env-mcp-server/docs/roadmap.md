# Roadmap

Where `agent-env-mcp-server` is going, milestone by milestone, and what proves
each milestone is done. The short version: 0.1.0 is a working environment an
agent can use today; 0.2 makes it installable and keeps its documentation
honest; 0.3 to 0.8 add the capabilities an agent hits next — repository
awareness, long-running processes, recall over a large memory, coordination
between several agents, and assistance that works without an API key; 1.0
freezes the contracts.

A roadmap item is not a wish. Every milestone below names the command that
decides whether it is finished, and the checkbox is only ticked when that
command passed. Items are ordered so that each one can ship on its own.

| Milestone | Theme | Status |
| --- | --- | --- |
| 0.1.0 | The environment: the tool groups, dashboard, hosting | shipped |
| 0.2.0 | Release readiness: publishable, documentation that cannot drift | release ready; publish pending an npm token |
| 0.3.0 | Repository awareness: `git_*` tools | done, ships in 0.2.0 |
| 0.4.0 | Long-running processes: `proc_*` tools | done, ships in 0.2.0 |
| 0.5.0 | Recall: memory search that stays useful past a thousand notes | done, ships in 0.2.0 |
| 0.6.0 | Coordination: claims, leases and messages between agents | done, ships in 0.2.0 |
| 0.7.0 | Assistance: summaries, diff review, commit messages | done, ships in 0.2.0 |
| 0.8.0 | Distribution: image, action, Windows and macOS | planned |
| 1.0.0 | Stability: schema versions, deprecation policy, frozen APIs | planned |

## 0.2 — Release readiness

**Problem.** The package builds, tests and packs, but a user who is not sitting
in this checkout cannot install it: `npm view agent-env-mcp-server` still
answers 404. The documentation has the second problem: npm renders only the
package's root README, so every `docs/…` relative link in it becomes a 404 on
npmjs.com, and the numbers the docs promise (tools, groups, end-to-end checks)
are typed by hand in six places.

**Deliverables.**

- [x] Absolute documentation links in the package README, so npm and GitHub
      resolve the same targets.
- [x] `LICENSE` at the repository root, next to the one the package ships.
- [x] `npm run verify:docs`: every link resolves, every `#anchor` names a
      heading, the absolute GitHub links point at files that exist, every
      registered tool has a `docs/tools.md` entry and no entry describes a tool
      that no longer exists, and every number the docs state about the registry
      matches `src/tools/env.ts`.
- [x] `verify:docs` in the `docs` CI job and in `npm test`, so a renamed heading
      fails a build instead of a reader.
- [x] This roadmap, linked from both documentation indexes.
- [ ] Publish 0.2.0 to npm, tag `v0.2.0` and open the GitHub Release. Blocked on
      an npm token in this environment, not on code: `package.json` already says
      `0.2.0`, `CHANGELOG.md` carries the notes under `[0.2.0]`, the tarball
      packs and installs, and the name is still free on the registry.
- [x] A guard for the end-to-end check count: the suite reads its own total
      back from the files that quote it — the package README, every `docs/*.md`
      and the root site's copy — and fails the run when a number disagrees with
      its `N passed`, so a new check the docs do not describe cannot ship. The
      same pass packs the tarball with `--dry-run` and compares the quoted file
      count (exact), packed size (within 10%) and tarball version against what
      the source actually produces, because the root README kept naming the
      previous version's `.tgz` while every other number was right.

**Acceptance.** `npm run verify:docs && npm test` is green, and
`npm view agent-env-mcp-server version` prints the released version.

## 0.3 — Repository awareness

**Problem.** An agent that has to touch a repository falls back to
`sandbox_exec` and parses `git status` text itself, and nothing stops it from
running a destructive git command by accident. The environment knows about
files and hosting, but not about the working tree those files live in.

**Deliverables.**

- [x] A `git` group of four tools over `AGENT_ENV_WORKSPACE_DIR`, run with argv only
  (no shell): `git_status` (branch, upstream, ahead/behind, staged, unstaged,
  untracked, conflicts), `git_diff` (a path or the whole tree, `staged: true`,
  `stat: true`), `git_log` (commit, author, date, subject, optionally for one
  path) and `git_branch` (local and remote branches, current one marked).
- [x] Refusals that name the fix: no repository, no `git` binary, a path outside the
  workspace, a shallow clone that cannot answer a log range.
- [x] The destructive side of git — commit, reset, checkout, push — stays out of
  reach of a tool call. It belongs to `sandbox_exec`, behind its guard, where the
  user can see the command line in the trace.
- [x] `docs/git.md`, entries in `docs/tools.md`, a row in the README table, a
  `TOOL_GROUPS` entry, and checks in `scripts/smoke.mjs` that build a throwaway
  repository in the workspace and read it back.

**Acceptance.** Met: `npm test` runs eight git checks against a real `git`
binary, and a call outside the workspace fails before git runs.

## 0.4 — Long-running processes

**Problem.** `sandbox_exec` is one command with a timeout. A dev server, a
watch build or a database an agent needs for the next twenty minutes cannot
survive the call that started it, so the agent either blocks or loses the
process.

**Deliverables.**

- [x] `proc_start` (argv, no shell, a `cwd` inside the workspace, an optional
  name), `proc_list` (state, pid, uptime or total duration, exit code),
  `proc_logs` (stdout and stderr from an offset, so a second call appends
  instead of repeating, with a ring per process and the dropped characters
  reported) and `proc_stop` (SIGTERM to the process group, SIGKILL after 3
  seconds, idempotent).
- [x] Hard limits: `AGENT_ENV_MAX_PROCESSES` concurrent processes with a message
  that names the running ids, `AGENT_ENV_PROCESS_LOG_CHARS` per process, a single
  write larger than the ring trimmed to its tail, 32 ended records kept for
  their logs, and the destructive-command guard applied to the argv.
- [x] Lifecycle: the registry lives in the server process, and SIGINT/SIGTERM
  stop every running process before the server exits, so a dev server cannot
  outlive the session that can still read its output.
- [x] `docs/processes.md`, entries in `docs/tools.md`, rows in both documentation
  indexes, the `TOOL_GROUPS` entry, the two configuration variables, the manual
  rule, and twelve checks in `scripts/smoke.mjs` against a script that prints
  and then ticks.
- [ ] Deliberately not in this milestone: a `processes.json` registry and a
  dashboard tab. Both need a pid file that outlives the server, and a pid file
  goes stale after a crash — a record that cannot be trusted is worse than a
  registry that cannot go stale. A cross-session view belongs with the sessions
  work in 0.6, where liveness is already the subject.

**Acceptance.** Met: `npm test` starts a long-running script, sees it running,
reads two increments of its log, stops it, sees `killed` with exit code 0, reads
the log again after it ended, gets an error for an unknown id, and is refused a
second process past `AGENT_ENV_MAX_PROCESSES` (460 checks in total).

## 0.5 — Recall

**Problem.** `memory_search` is a substring scan over one JSON file per note.
At a few hundred notes that is correct and fast; at a few thousand it is neither
fast nor useful — there is no ranking, and a hit returns a whole note.

**Deliverables.**

- [x] Ranking in `memory_search`: an exact key (100), a key prefix (30) or
  substring (20), an exact tag (25) or tag substring (12), a body match (8, plus
  2 near the start) and an author label (3), summed over the query's words, with
  the newest note as the tie-break. Every word has to match the same note, each
  hit carries a 200-character `snippet` and `matched` instead of the value.
- [x] `memory_export` / `memory_import`: a real `.tar.gz` with a manifest and one
  JSON file per note, readable by `tar`; import keyed by the note key, with
  `overwrite: true` opt-in, unreadable notes counted instead of fatal, and the
  archive's format and version checked first.
- [x] `npm run bench:memory`: a 10 000-note fixture and 30 searches, reporting
  p50/p95; the measured curve (1 000 notes 97 ms p50, 10 000 notes 1 010 ms p50)
  is what `docs/memory.md` quotes.
- [ ] Deliberately deferred: an optional vector index built from
  `ai_embeddings`. Ranking fixes relevance at the sizes a session reaches, an
  index is a second source of truth to keep correct, and it needs an embedding
  provider to be more than dead code. The benchmark is what will decide whether
  a store of that size is normal enough to pay for it.

**Acceptance.** Met: `npm run bench:memory` reports the timings `docs/memory.md`
quotes, and `memory_search` returns ranked snippets over the fixture (529 checks
in total).

## 0.6 — Coordination

**Problem.** Several agents can share one store today, and nothing tells them
who is doing what: two sessions pick the same task, write the same file and
report success.

**Deliverables.**

- [x] `task_claim` / `task_release` with a lease (`ttl_minutes`, default 30,
  0.01-1440): a live lease refuses another agent with the holder and expiry and
  writes nothing, claiming your own renews it, an expired lease is taken over
  with `previous_owner`, and `task_release` returns a `doing` task to `todo`.
  The lease is part of the task in `tasks.json` and every write goes through the
  tasks-file lock, so two processes claiming at once end with exactly one
  winner and a restart keeps the lease.
- [x] `agent_inbox`: `send`, `list` (`unread` / `read` / `all`) and `read`
  between agent labels, in `$AGENT_ENV_HOME/inbox.json` under the same lock.
  A label reads only its own mail: `list` filters by recipient, `read` refuses
  another label's id, and naming another label in `as` is refused.
- [x] Smoke: two clients - one claim each on a shared task, the third attempt
  refused with the holder's label, renewal, release, a `0.02`-minute lease that
  expires and is taken over, a fresh process that still sees the lease and the
  read message, two processes claiming concurrently with exactly one winner,
  and the inbox isolation above (529 checks in total).
- [ ] Deliberately deferred: the sessions view (which agents are running, since
  when, last trace) and an **Agents** tab. A lease answers *who holds this task*
  and `trace_query` answers *who was active*; live presence needs heartbeats,
  and a stale heartbeat is the problem the TTL lease already solves.
- [ ] Deliberately deferred: reclaiming a lease because its owner stopped
  writing traces. Expiry is the rule instead - predictable, local and
  independent of another store; reclaim on silence would punish an agent that is
  thinking rather than calling tools.

**Acceptance.** Met: the two-client scenario runs in `npm test` (claim,
refusal, renewal, release, expiry, takeover, restart durability, concurrent
claim, inbox isolation). The Tasks tab renders the lease column — holder, time
left, expiry — and its claim, take-over and release buttons run the same store
calls as the tools and re-read the plan afterwards; six console checks in
`npm test` cover the claim, the refusal that names the holder, the refreshed
column, the agent-token refusal and the release.

## 0.7 — Assistance

**Problem.** The four inference calls are a transport, not an answer. An agent
that has to read a 40 000-character log, decide whether a diff is safe to commit
or name what it just changed still writes the prompt itself, on every session,
with a different result each time — and none of that works before an API key
exists, so an air-gapped or first-run install has no help at all.

**Deliverables.**

- [x] `ai_summarize`: an extractive summary with no provider (sentence scoring,
  keywords, reading order kept), or a written one from a named model. Reads a
  `text` or a workspace `path`, caps the input at `max_chars` and reports what it
  did not read.
- [x] `diff_review`: the working tree or the index, checked locally for merge
  markers, private keys, secret-looking assignments, debug output, skipped
  tests, `.env` files, TODOs and very wide changes, each with file, line and
  severity; or sent to a model that is asked for JSON and whose prose reply is
  returned with `parsed: false` instead of being dropped. A clean tree is a
  success with no findings.
- [x] `commit_message`: a conventional-commit type from the changed paths, a
  subject naming the file or the file count and their shared folder, and a body
  listing every path with its line counts; or a subject and body written by a
  model from the diff. It proposes a message and writes nothing.
- [x] `explain_error`: the error, every frame resolved on disk against the
  repository, the command and the exit code, plus ranked candidate causes
  (module, type, assertion, network, permission, file, syntax, port, undefined,
  memory, exit code); clean logs succeed with no causes, and model mode receives
  the extracted signal rather than the log.
- [x] `changelog_draft`: `from`/`to`, the last tag by default, a pathspec, and
  conventional grouping with breaking changes first and the scope kept; empty
  ranges and repositories with no commits are successful empty notes, and model
  mode may only reword the git facts.
- [x] The console's **Assist** tab: `GET /api/assist`, `GET /api/assist/files`
  and `POST /api/assist/{tool}`, all calling the same runner as the MCP tools,
  with the local/model badge, tokens and truncation, and the local mode working
  with no provider at all.
- [x] One rule across the five: no provider means local, naming a provider
  without a model is an error rather than a silent fallback, and a failed model
  call suggests the local mode.
- [x] `docs/assist.md`, entries in `docs/tools.md`, a row in both documentation
  indexes, the `assist` group, the manual rule, the dashboard guide and the API
  table, and checks in `scripts/smoke.mjs` against throwaway repositories, the
  local AI stand-in and the running console.
- [ ] Deliberately deferred: rewriting or "improve this text", summarising the
  live conversation (the server has no transcript), and any notion of the local
  mode being as good as a model. It is not: it selects and matches, and says so.

**Acceptance.** Met: `npm test` summarizes a text and a workspace file, refuses
bad input, reports truncation, finds the seven local review rules, returns no
findings for a clean tree, types a docs-only change, refuses an empty commit
message, explains a realistic vitest log with a resolved frame and a clean one
with no causes, groups five commits with the breaking change first, honours a
pathspec and an explicit range, and drives all five tools through the local AI
stand-in in model mode. The console serves `/api/assist`, lists the workspace
files and runs three of the tools locally over HTTP.

## 0.8 — Distribution

**Problem.** Installing means `npx` from npm, a tarball or a checkout. There is
no image for a machine without Node, no action for a CI job, and CI only proves
Ubuntu.

**Deliverables.**

- An OCI image published from a tagged release, running the server on stdio and
  the dashboard on a loopback port, with `AGENT_ENV_HOME` as a volume.
- A reusable GitHub Action that runs the server for one job and uploads the
  handover and the trace log as artifacts.
- The `test` job matrix extended to macOS and Windows (the sandbox shell,
  paths and process-group kill are the parts that differ), with the browser job
  staying on Linux.
- The root site's `/docs` page linking the published package and the roadmap.

**Acceptance.** The release workflow pushes an image that answers `--version`,
and the Windows job passes the same `npm test` the Linux job does.

## 1.0 — Stability

**Problem.** Every store is a plain file with no version, so a format change
either breaks an existing home or needs a migration written after the fact.
There is also no promise about how a tool is removed.

**Deliverables.**

- `schemaVersion` in `memory`, `skills`, `handovers`, `tasks`, `secrets`,
  `sources`, `apps`, `pages` and `tokens`, a migration step that runs at boot,
  and a `--migrate` command that reports what it changed. A newer file than the
  binary understands is refused with the version named, never rewritten.
- A deprecation policy: a tool marked `deprecated` in its description keeps
  working for one minor version, warns in every result, and is listed in
  `CHANGELOG.md`.
- `--print-schema`: the JSON Schema of every tool and of every store file, so a
  client can validate without starting the server.
- A security review pass over the guard, the path containment, the redaction
  filter and the dashboard auth, with its findings written into
  `docs/security.md`.
- `npm run verify:all`: build, typecheck, docs, gate, smoke and hosting in one
  command, which is what a release runs.

**Acceptance.** A home written by 0.8 opens in 1.0 after one migration, and a
home written by 1.1 is refused by 1.0 with the version in the message.

## Non-goals

- **A hosted service.** The server is one process next to the agent, and the
  data is files the user owns. No account, no sync, no control plane.
- **A remote MCP transport.** stdio keeps the protocol off the network; the
  dashboard's loopback HTTP is the only socket.
- **A database.** Directories of files stay inspectable, diffable and
  backup-able with `tar`, and at the scale a session reaches they are faster
  than a query.
- **Running arbitrary plugin code.** An extension point that executes a third
  party's JavaScript inside the server would hand it the secret store.
- **Its own container runtime.** `app_deploy` drives the Docker CLI the user
  already has.

## How a milestone lands

1. The tools and the store change, with the smallest surface that solves the
   stated problem.
2. `docs/tools.md` gets an entry per tool and a `docs/<group>.md` explains the
   group; `verify:docs` proves both.
3. `scripts/smoke.mjs` gets a check per promise, against a stand-in where the
   real dependency would be needed (Docker, Cloudflare, a browser) and against
   the real thing where CI has it.
4. `CHANGELOG.md` gets an entry under `[Unreleased]`, the README's count and
   table row are updated, and the roadmap checkbox is ticked in the same commit
   as the code that earns it.

`npm run verify:docs && npm test` is the bar for every step.
