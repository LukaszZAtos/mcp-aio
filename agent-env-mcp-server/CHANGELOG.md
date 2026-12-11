# Changelog

Notable changes to `agent-env-mcp-server`. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and the version follows
[Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## 0.2.0 - 2026-12-05

### Added

- **`.github/workflows/release.yml`, a release that cannot lie about npm.**
  Pushing a `v*` tag now publishes the package: the tag has to name the
  `version` in `package.json` and sit on `main`, the same gate `npm test` runs
  has to pass, and a version already on the registry is refused. Publishing uses
  OIDC trusted publishing — `id-token: write`, no stored secret, provenance
  generated from the workflow identity — with the `NPM_TOKEN` secret as the one
  path the first release needs, because npm cannot trust a package that does not
  exist yet. The run ends by reading the version back from the registry.
  [docs/releasing.md](docs/releasing.md) has the npm side: the token, the trusted
  publisher fields, and the failures worth telling apart.
- **`server.json` and `mcpName`, the entry the MCP Registry reads.** The registry
  hosts metadata rather than artifacts, so its entry names the npm package and
  the version a client should install, and it refuses one whose owner it cannot
  prove: `mcpName` in `package.json` has to equal `name` in `server.json`
  character for character, and the published tarball is where the registry reads
  it from. The entry carries the npm identifier and version, the stdio
  transport, the three environment variables a host may set, and the repository
  subfolder the source lives in. [docs/releasing.md](docs/releasing.md#publish-it-in-the-official-mcp-registry)
  has the order — npm first, because the entry repeats a version that has to
  exist, then `mcp-publisher validate`, `login` and `publish` — the casing rule
  that makes the namespace match the GitHub login, and the failures worth
  telling apart. `npm run verify:install` reads the manifest back out of the
  installed tarball and holds the entry to it: a `mcpName` that drifts from
  `name`, either of the two versions `server.json` states — the top-level one
  and the `packages[0]` one a client installs — and a `packages[0]`
  `registryType` that is not `npm`, which the registry's own validator accepts
  even beside an npm identifier, fail there instead of at the registry, which
  would only refuse them after publishing.
- **`npm run verify:registry`, the offline half of the registry entry.** The
  values that tie `server.json` to `package.json` — `mcpName` against the
  entry's `name`, the entry's package identifier against the package name, and
  both versions `server.json` states against the package version, plus
  `packages[0].registryType` — are compared by reading the two files: no
  network, no build, no install, so `npm test` runs it on every machine. A bump
  that updates one file and forgets the other fails in a second instead of at
  `mcp-publisher publish`, and `verify:install` keeps the same fields pinned to
  an installed tarball, which is what the registry actually reads.
- **`mcp-publisher validate` in CI, so the registry entry is checked before
  publishing rather than after.** The `MCP Registry entry` job in `ci.yml`
  downloads the registry's publisher CLI (the `latest` release, deliberately:
  the CLI is the registry's own validator and asks its API for the schema, so a
  move upstream reaches the check) and runs `mcp-publisher validate
  server.json` — no `login`, no `publish`, no registry credential. The file is
  held to the registry's schema and semantic rules on every push, so a field the
  registry renamed or a value it refuses fails the build instead of surfacing
  when someone runs `publish` by hand, once the npm version the entry names is
  already immutable. A run that cannot download the CLI fails instead of
  skipping, so the job never reports green on an entry it did not validate.
- **`AGENT_ENV_TOOL_GROUPS`, a narrower manifest.** Every tool definition is
  context the model pays for before it reads the task: the 88 tools are 132 800
  characters of `tools/list` JSON, about 33 200 estimated tokens. The variable
  takes a comma list of groups; a hidden tool is not registered at all, so it
  costs nothing and a call to it answers the protocol's unknown-tool error. A
  coding subset (`memory,skills,files,git,sandbox,processes,traces,handovers,
  tasks,environment,web,secrets,http,assist`) is 53 tools and ~18 000 tokens,
  54% of the full manifest. A misspelled group stops the process with the real
  names, `env_overview` reports `tools.exposed`/`groups`/`hidden_groups`, and
  `--print-config` shows the resolved list.
- **`npm run bench:manifest`.** Measures the manifest the way a host receives
  it — one stdio server per configuration, `tools/list` over the protocol — and
  prints the total plus each group's marginal cost in tokens, which is what
  hiding that group saves.
- **`npm run verify:install`, the outside-in proof.** Packs this checkout,
  installs the tarball with its dependencies into an empty temporary folder the
  way getting-started says, then runs every documented step against that
  installed copy: the CLI flags, the JSON and Claude Code host snippets, a stdio
  session (`initialize`, `tools/list`, `briefing`, `memory_set`, `memory_get`,
  the missing-key error, `handover_save`), `AGENT_ENV_TOOL_GROUPS` (narrowed,
  `all`, a typo, `env_overview`'s `tools` block, the 53-tool subset), and a
  first `--ui` start with its one-time token. Each assertion is a sentence the
  documentation makes, so a page that drifts from the product fails here. It
  needs npm registry access, so it is not part of `npm test`; the packed-tarball
  job in `ci.yml` runs it on every push, and `release.yml` runs it before
  `npm publish`, so a tag whose tarball contradicts a page never reaches the
  registry. The version it holds the install to is read from `package.json`,
  not written into the check, so a bump does not fail a correct tarball.

- **`docs/first-session.md`, and the check that keeps it true.** One host
  (Claude Code), one path from an empty machine to a session that remembers:
  the registration line `--print-host-config claude-code` prints, `initialize`,
  `tools/list`, the `briefing` prompt, `memory_set`, reading the note back with
  `memory_get`, and `handover_save`, each with the output that means it worked.
  It also separates the two failures that look alike from outside — a
  registration pointing at a path that is gone exits with `Cannot find module`
  before any tool exists, while a tool that refuses answers with a hint and
  leaves the server running. `npm test` walks that path over real stdio against
  a home directory that does not exist yet, and then re-reads every `text`
  block the page quotes: a fragment the run did not produce fails the suite.
- **`explain_error`.** A pasted stack trace, build log or workspace log file
  becomes the failure signal: the error type and message (and the next four), the
  frames resolved on disk against the repository with `exists`/`in_workspace`/
  `internal`, the command the log shows, the exit code, and up to five ranked
  candidate causes with the lines that matched and a next step. A clean log is a
  success with no causes. Model mode sends that signal (not the whole log) and
  returns `explanation` and `next_step` beside the local extraction.
- **`changelog_draft`.** Release notes from a commit range: `from`/`to`, the last
  tag by default or the newest commits when there is no tag, an optional
  pathspec, conventional grouping (`feat`, `fix`, `perf`, `refactor`, `docs`,
  `test`, `chore`, `other`) with `build`/`ci`/`style`/`revert` folded into chores,
  the scope inherited from the prefix, and breaking changes first from a `!` or a
  `BREAKING CHANGE:` paragraph. Empty ranges and repositories with no commits are
  successful empty notes; nothing is tagged, committed or written. Model mode may
  reword the lines but `sections` and `breaking` stay exactly as git produced
  them.
- **An Assist tab in the console.** `GET /api/assist` lists the five tools with
  their fields and the provider state, `GET /api/assist/files` lists workspace
  files for the picker, and `POST /api/assist/{tool}` runs any of them through
  the same runner the MCP tools use. The panel shows the `local`/`model` badge,
  provider, tokens and truncation, and works with no provider at all; the local
  modes need `memory:read` and a model run needs `admin`.
- **`ai_summarize`.** Condense a text or a workspace file into at most
  `max_points` points. Without a provider it is a local extractive summary —
  sentences scored by content-word frequency, length and position, kept in
  reading order, with keywords — so it needs no key and no network; with
  `provider` and `model` the text goes to the model and its written summary comes
  back with usage. `max_chars` caps the input and `stats.truncated` says what it
  did not read.
- **`diff_review`.** The working tree, or the index with `staged: true`, is
  checked for merge markers, private keys, secret-looking assignments, debug output,
  skipped tests, `.env` files, TODOs and very wide changes, each finding with
  file, line, severity and the added line. A clean tree is a success with no
  findings. With a provider the diff goes to a model that is asked for JSON; a
  prose reply comes back as `review` with `parsed: false` rather than an empty
  list.
- **`commit_message`.** A conventional-commit type from the changed paths, a
  subject naming the file or the file count and their shared folder, and a body
  listing each path with its line counts — or the same from a model. It proposes
  a message and stages, commits and writes nothing.
- **One rule for all three:** no provider means local mode, a provider without a
  model is an error instead of a silent fallback, and a failed model call points
  back at the local mode. `docs/assist.md` documents the scoring, the rules and
  what the modes deliberately cannot do.
- **Task leases.** `task_claim` takes a task for `ttl_minutes` (default 30): a
  live lease refuses another agent and names the holder, claiming your own
  renews it, and an expired lease is taken over with `previous_owner` reported.
  `task_release` gives it back early. Claims are serialized by the tasks-file
  lock, so two processes claiming at once end with exactly one winner, and the
  lease lives in `tasks.json`, so a restart keeps it. Setting a task done or
  dropped drops its lease.
- **`agent_inbox`.** Send, list (unread/read/all) and mark read between agent
  labels, in `$AGENT_ENV_HOME/inbox.json`; a label can read only its own mail,
  and the sender cannot read a message back through the inbox. The newest 500
  messages are kept.
- **Coordination documentation.** `docs/coordination.md`: the lease model, the
  request/response examples, expiry and takeover, inbox isolation, and what is
  deliberately not here (a sessions view, trace-based reclaim, push).
- **Ranked memory search.** `memory_search` scores an exact key above a key
  prefix, a tag, the body and an author label, sums the score over every word of
  the query, requires each word to match the same note and breaks ties by
  recency. A hit now carries a 200-character `snippet` and the `matched` fields
  instead of an excerpt of the value.
- **`memory_export` / `memory_import`.** A real `.tar.gz` (`manifest.json` plus
  one JSON file per note, readable by `tar`), written into the workspace and
  imported back by key, with `overwrite: true` opt-in and a format/version check
  before anything is written.
- **`npm run bench:memory`.** A 10 000-note fixture and 30 searches reporting
  p50/p95; the numbers in `docs/memory.md` come from it.
- **A long-running process group.** `proc_start` (argv, no shell, a working
  directory inside the workspace), `proc_list` (state, pid, uptime or total
  duration, exit code), `proc_logs` (stdout and stderr from an offset, so a
  second call appends instead of repeating, with the ring's dropped characters
  and a cap per call) and `proc_stop` (SIGTERM to the process group, SIGKILL
  after 3 seconds, idempotent). The registry is memory, it keeps 32 ended
  records with their logs, it is capped by `AGENT_ENV_MAX_PROCESSES` and
  `AGENT_ENV_PROCESS_LOG_CHARS`, and it stops every process when the server
  shuts down. With `docs/processes.md`, the `docs/tools.md` entries and fifteen
  checks: a script that prints and ticks through the whole lifecycle, plus the
  ring's dropped characters, a `limit_chars` cut and a process stopped when its
  server shuts down.
- **A read-only git group.** `git_status` (branch, upstream, ahead/behind,
  staged, unstaged, untracked and conflicted paths), `git_diff` (the patch or
  the `--numstat` totals, for the working tree or the index), `git_log`
  (records, optionally for one path or since a date) and `git_branch` (local and
  remote branches, current one marked). Every call is argv with no shell, no
  credential prompt and no index lock; a folder outside a repository fails with
  the fix. Committing and pushing stay in `sandbox_exec`, where the command is
  visible in the trace and behind the guard. With `docs/git.md`, the
  `docs/tools.md` entries and eight checks against a throwaway repository.
- `docs/roadmap.md`: the development plan from 0.2 to 1.0, one milestone per
  capability, each with the command that decides whether it is finished.
- `npm run verify:docs`: every Markdown link, every `#anchor`, every absolute
  GitHub link in the package README, every `docs/tools.md` entry and every tool
  count the docs state, all read from the files and from `src/tools/env.ts`. It
  runs in `npm test` and as its own job in CI, so a renamed heading or a stale
  count fails a build instead of a reader. The site's meta description in
  `index.html` is checked the same way: it must name the tool and group counts
  the registry has, because a search result is copy no Markdown check reads, and
  that sentence had already drifted to the previous registry size while every
  document agreed. A GitHub release or comparison link
  is held to the tags origin actually publishes, which is the only way to tell
  a live page from a 404: a URL with a scheme is invisible to a link walker, so
  two dead changelog links read exactly like real ones. A `CHANGELOG.md` section
  that calls its version unpublished is held to the same two services: origin
  publishes no tag for that version and npm serves no version a client could
  install, so the sentence fails the build on the day a tag or a publish makes
  it false instead of outliving the release. Origin and the registry are asked
  only when a link or a claim needs them, so a run whose docs name no release
  and claim none stays offline.
- `LICENSE` at the repository root, next to the one the package ships.
- `npx agent-env-mcp-server` as the first install path in the README, Getting
  started and Integrations, and a CI step that runs the packed tarball through
  the same `npx` install-and-run path from an empty directory.
- The console's **Tasks** tab renders a **lease** column: who holds each task,
  how long is left of the lease and when it expires, with claim, take-over and
  release buttons that run the same store calls as `task_claim` and
  `task_release` and re-read the plan afterwards. A live lease held by another
  console label is refused with the holder named, and `/api/tasks` returns the
  lease view (`active`, `secondsLeft`) the column shows.
- A test for the second red case of the `SMOKE_REQUIRE_REAL_BROWSER` gate: a
  run that named a browser still fails when the live checks never ran
  (`scripts/smoke-gate.test.mjs`, run by `npm test`).

### Changed

- The package README links its documents with absolute GitHub URLs. npm renders
  only the root README and has no repository to resolve `docs/…` against, so
  every relative path there was a 404 on npmjs.com; GitHub resolves both forms.

### Notes

- **0.2.0 is written but not published, so `server.json` is a draft, not a
  listing.** Each part of that status is a check rather than an inference:
  `npm view agent-env-mcp-server` answers 404, `git ls-remote --tags --refs
  origin` lists no tag for the release workflow to publish, and the MCP
  Registry's search answers no server named
  `io.github.LukaszZAtos/agent-env-mcp-server`. Until the version reaches npm
  there is nothing for a client to install, whatever the entry says.

## 0.1.0 - 2026-12-04

The first version written in this repository, and **not published**: npm never
served it and no release was cut from it, so there is no release page and no
comparison to point at. 0.2.0 is the first version this package ships.

One stdio MCP server for the agent, one optional loopback HTTP server for the
dashboard, and plain files on disk for everything they own.

### Added

- **Memory, skills, sources, tasks and handovers.** `memory_*`, `skill_*`,
  `source_*`, `task_*` and `handover_*` tools, shared by every agent pointed at
  the same `AGENT_ENV_HOME`, with per-write attribution and locked appends.
- **Skill and tool imports.** Browse and import skills from a GitHub repository,
  any git remote, a JSON catalog or skills.sh, re-sync them later with
  provenance, and search the official MCP registry for tool servers.
- **Workspace file tools and a command sandbox.** `fs_*` stays inside
  `AGENT_ENV_WORKSPACE_DIR`; `sandbox_exec` runs one shell line with a timeout, a
  minimal environment, output caps and a destructive-command guard.
- **Headless browser and browser-free page reading.** `browser_open` and
  `browser_screenshot` drive a Chromium-family browser (auto-detected, or named
  by `AGENT_ENV_BROWSER`) without root; `web_fetch` reads a page as text when no
  JavaScript is needed.
- **Encrypted secrets and authenticated HTTP.** `secret_*` stores values with
  AES-256-GCM at rest, `http_request` resolves `{{secret:name}}` inside the
  process, and one filtered exit (`src/lib/outbound.ts`) replaces every stored
  value with `«redacted:name»` in results, resources, prompts, traces, logs and
  API responses.
- **AI inference.** `ai_chat` with optional streaming and `ai_embeddings` across
  OpenAI, Anthropic, Google Gemini, a local Ollama and OpenAI-compatible
  gateways, with keys from the environment or the secret store.
- **Docker hosting.** `app_deploy`, `app_list`, `app_logs`, `app_control` and
  `app_remove` build a Dockerfile, run an image or bring up a compose project,
  publish a port and report the URL it answers on.
- **Cloudflare Pages and DNS.** `pages_*` publishes a built static site with the
  Direct Upload API, lists deployments, rolls a bad publish back, manages custom
  domains; `dns_*` manages the CNAME such a domain needs on the same token.
- **Traces and context budget.** Every tool call is traced with the size and
  estimated token cost of its output; `trace_query`, `trace_analyze` and
  `usage_report` turn that record into cheaper next calls.
- **Dashboard.** `--ui` serves a self-contained page on loopback with traces,
  analysis, handovers, tasks, secrets, tokens, hosted apps, Pages projects,
  memory, skills and sources, backed by a scoped JSON API and hashed tokens
  shown once.
- **CLI.** `--version`, `--help`, `--check`, `--print-config`,
  `--print-host-config` for Claude Code, Claude Desktop, Cursor, VS Code and
  generic JSON, `--token-create`, `--token-list`, `--token-revoke` and `--ui`.
- **70 tools in 18 groups**, the `agentenv://manual`, `agentenv://memory/{key}`
  and `agentenv://skills/{name}` resources, and the `briefing` prompt.
- **Tests.** `npm test` builds and runs 429 end-to-end checks over stdio and HTTP
  against a temporary home, and `npm run verify:hosting` checks every hosting
  promise against a real Docker daemon.

### Notes

- Node.js 20 or newer. `dist/` is built on `prepack`, so the published tarball
  always matches the tagged source.
- Docker is needed only for `app_*`, a browser only for `browser_*`, Cloudflare
  credentials only for `pages_*` and `dns_*`, and provider keys only for
  `ai_*`. Everything else runs with Node and npm alone.
