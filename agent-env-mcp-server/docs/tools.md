# Tool reference

88 tools in twenty-two groups. Names are stable; arguments are validated by Zod before a handler runs, so a bad argument comes back as an ordinary error result the model can read and correct.

Every result is a single `text` block. The tools that return data return compact JSON (no indentation, which would be whitespace the model pays for); `fs_read` returns numbered lines as text. Failures set `isError: true` and the text starts with `Error:` and, where useful, a second paragraph saying what to do next.

Every result is measured: the trace records its characters and an estimated token count, and [`usage_report`](#usage_report) turns that history into advice. See [Context budget](context-budget.md).

The 88 tools below are the registry. One process can expose a subset of it with `AGENT_ENV_TOOL_GROUPS`, because every definition here is context a session pays for before it starts; the groups and the measured cost are in [Context budget](context-budget.md#the-manifest-is-part-of-the-budget).

Annotations in the tables: **R** read-only, **D** destructive, **I** idempotent, **O** open-world (touches things outside the server's own data).

## Cancellation and progress

When the host cancels a call (Ctrl+C, its own timeout, a closed connection), the server stops the work instead of letting it run on after the agent has moved away. The SDK passes the cancellation as an abort signal; the server keeps it in a per-call context so a child process, a Docker command, an upload loop or a page load can observe it.

| Tool | What is stopped |
| --- | --- |
| `sandbox_exec` | The whole process group: SIGTERM, then SIGKILL after 2 s. |
| `app_deploy` | The Docker CLI or build is killed; a container started for this call is removed with `docker rm -f`, and a compose project this call brought up is taken down. |
| `pages_deploy`, `pages_rollback` | The in-flight Cloudflare request is aborted and the upload loop stops between batches. |
| `browser_open`, `browser_screenshot` | The browser process group is killed and its private profile is removed. |
| `web_fetch`, `http_request`, `ai_chat`, `ai_models` | The connection is closed. A provider may already have generated and billed tokens for a request it received. |

The tool reports `cancelled: true` and a `hint` naming what, if anything, was left behind: an unfinished image build or a named volume on this machine, or on Cloudflare a deployment and uploaded assets that already exist (check `pages_deployments` before publishing again). A host that aborts its own request may see its abort error instead of the result — the SDK rejects the caller at once — but the trace records the same hint under the call.

Normal success and error paths are unchanged, and a second cancellation is harmless: the kill and the cleanup are guarded and the result is produced once. If the client supplied `_meta.progressToken`, a long call also sends `notifications/progress`: `started`, then a heartbeat every 5 s, so a host can show activity instead of an apparent hang.

---

## Memory

### `memory_set`

Save a durable note under a key. R: no · D: no · I: yes · O: no

| Argument | Type | Required | Default |
| --- | --- | --- | --- |
| `key` | string, 1–200 | yes | |
| `value` | string, ≤100000 | yes | |
| `tags` | string[] ≤20, each 1–40 | no | `[]` (existing tags kept on update) |
| `mode` | `"overwrite"` \| `"append"` | no | `"overwrite"` |

Returns `{status: "saved"\|"appended", key, tags, chars, author, authors, sessionId, createdAt, updatedAt}`.

- The note is shared with every agent pointed at the same memory directory; `author` is the agent label that wrote this value and `authors` lists every agent that has contributed. See [Sharing knowledge](sharing.md).
- `mode: "append"` keeps the old value and adds the new one on a new line — good for decision logs. Appends are serialised by a per-key lock, so two agents appending at the same moment keep both lines.
- `mode: "overwrite"` replaces the value; the last writer wins but the contributors are still listed.
- Writing an existing key keeps `createdAt`.
- The file is written atomically: temp sibling, then rename.

Errors: invalid key/value lengths; a filesystem error if the memory directory is not writable.

### `memory_get`

Read one note by exact key. R: yes · D: no · I: yes · O: no

| Argument | Type | Required |
| --- | --- | --- |
| `key` | string, 1–200 | yes |

Returns the stored record `{key, value, tags, author, authors, sessionId, createdAt, updatedAt}`. `author` is the agent that wrote the current value; `authors` lists every agent that has written the key.

On a miss the error lists the five closest matching keys, or tells the caller to run `memory_list` / `memory_search`.

### `memory_search`

Case-insensitive search across keys, values and tags. R: yes · D: no · I: yes · O: no

| Argument | Type | Required | Default |
| --- | --- | --- | --- |
| `query` | string, ≤500 | no | `""` (matches everything) |
| `tags` | string[] | no | |
| `author` | string, 1–80 | no | |
| `limit` | int 1–100 | no | `20` |
| `offset` | int ≥0 | no | `0` |

Returns `{total, count, offset, query, hits: [{key, tags, author, updatedAt, snippet, score, matched}]}`, best first. Scoring per word: exact key 100, key prefix 30, key substring 20, exact tag 25, tag substring 12, value match 8 (plus 2 when it lands in the first 120 characters), author label 3 — summed, then the newest note wins a tie. Every word has to match somewhere, so `deploy kubernetes` does not return a note that only says `deploy`. `matched` names the parts that matched (`key`, `tag`, `value`, `author`); `snippet` is a window around the first match, at most 200 characters, never the whole note. With `tags`, a note must carry **all** of them; with `author`, that agent must be one of its contributors — use it to ask what another agent learned.

Cost: a search reads the directory, so it is linear in the number of notes — 1 000 notes took 97 ms (p50) and 10 000 took 1 010 ms on the machine the [benchmark](memory.md#the-benchmark) was run on. Narrow with `tags` on a large store.

### `memory_list`

Newest first, without the full text. R: yes · D: no · I: yes · O: no

| Argument | Type | Required | Default |
| --- | --- | --- | --- |
| `tags` | string[] | no | |
| `author` | string, 1–80 | no | |
| `limit` | int 1–200 | no | `50` |
| `offset` | int ≥0 | no | `0` |

Returns `{total, count, offset, directory, items: [{key, tags, author, authors, updatedAt, chars, preview}]}`. `author` filters to notes that agent has contributed to.

### `memory_delete`

Delete one note permanently. R: no · D: yes · I: yes · O: no

| Argument | Type | Required |
| --- | --- | --- |
| `key` | string, 1–200 | yes |

Returns `{deleted: true, key}`; an error when the key does not exist.

---

### `memory_export`

Write every note into one `.tar.gz`. R: no · D: no · I: yes · O: no

| Argument | Type | Required | Default |
| --- | --- | --- | --- |
| `path` | string, ≤500 | no | `"memory-export.tar.gz"` |

Returns `{exported: true, path, absolute_path, bytes, notes, manifest: {format, version, createdAt, notes, source, tool}}`.

- A real tarball: `tar -tzf memory-export.tar.gz` lists `manifest.json` and `notes/<file>.json`, and `tar -xzf` extracts it without this server.
- `path` is relative to the workspace and parent folders are created.
- The archive holds note values in clear text. It is a backup, not a secret store: do not commit or publish it.

Errors: a path outside the workspace, an unwritable folder. An empty memory directory still writes a manifest-only archive and says so.

### `memory_import`

Restore notes from an archive `memory_export` wrote. R: no · D: yes · I: yes · O: no

| Argument | Type | Required | Default |
| --- | --- | --- | --- |
| `path` | string, ≤500 | yes | |
| `overwrite` | boolean | no | `false` |

Returns `{imported, skipped, overwritten, invalid, total, directory, manifest, hint?}`.

- Keys are the identity, not file names, so an archive from another machine or another home imports cleanly.
- Without `overwrite`, a note whose key already exists is skipped and counted; with it, the archived value replaces the local one.
- A note that is not a readable record is counted as `invalid` instead of aborting the import.

Errors: no file at that path; not a gzip archive; not a tar; a manifest with another `format` or `version` (the message names it). There is no merge of two values: importing with `overwrite: true` replaces the local note.

## Skills

### `skill_create`

Create or update a skill. R: no · D: no · I: yes · O: no

| Argument | Type | Required | Default |
| --- | --- | --- | --- |
| `name` | string, 1–80 | yes | |
| `description` | string, 1–500 | yes | |
| `instructions` | string, ≤200000 | yes | |
| `files` | object: path (1–200) → content (≤200000) | no | |
| `overwrite` | boolean | no | `true` |

Writes `$SKILLS_DIR/<slug>/SKILL.md` with `name`, `description`, `updated`, `author` and `authors` frontmatter, then any extra files (parent folders created). The skill is shared with every agent pointed at the same skills directory; concurrent writes are serialised by a per-skill lock. Returns `{status: "created"\|"updated", skill: {name, slug, description, updatedAt, author, authors, instructionsChars, files}}`.

Errors: `overwrite: false` against an existing name; a file path that escapes the skill folder; a `files` key containing `SKILL.md` (it is managed by the tool).

Write the instructions for someone with none of your context: when to use the skill, the ordered steps, the exact commands, the pitfalls, how to verify success.

### `skill_list`

R: yes · D: no · I: yes · O: no — no arguments.

Returns `{count, directory, skills: [{name, slug, description, updatedAt, author, authors, files, dir}]}`, sorted by name.

### `skill_read`

R: yes · D: no · I: yes · O: no

| Argument | Type | Required |
| --- | --- | --- |
| `name` | string, 1–120 | yes |

Returns `{name, slug, description, updatedAt, author, authors, instructions, files}`. Matching is lenient (the name is slugged before lookup). On a miss the error lists the available skill names.

### `skill_delete`

R: no · D: yes · I: yes · O: no

| Argument | Type | Required |
| --- | --- | --- |
| `name` | string, 1–120 | yes |

Removes the whole skill folder. Returns `{deleted: true, name}`.

---

## Sources

Where skills and tool servers can be fetched from. A source is a bookmark plus a cached listing; browsing writes nothing, importing writes one skill folder, syncing repeats it. Guide: [Imported skills and tools](sources.md).

### `source_list`

R: yes · D: no · I: yes · O: no — no arguments.

Returns `{count, cacheDir, cacheMaxAgeMinutes, sources: [{id, kind, label, target, path?, ref?, builtin, lastSyncAt, lastError, catalog: {fetchedAt, count} | null}]}`. Three sources exist on a fresh install: `anthropics-skills` (github), `skills-sh` and `mcp-registry`.

### `source_add`

R: no · D: no · I: yes · O: yes

| Argument | Type | Required | Default |
| --- | --- | --- | --- |
| `kind` | `"github"` \| `"git"` \| `"url"` \| `"skills-sh"` \| `"mcp"` | yes | |
| `target` | string, ≤2000 | yes | |
| `id` | string, 1–80 | no | derived from the target |
| `label` | string, 1–120 | no | derived |
| `path` | string, ≤500 | no | |
| `ref` | string, ≤200 | no | default branch |
| `overwrite` | boolean | no | `false` |

Returns `{status: "created"\|"updated", source: {...}}`. Targets are validated per kind: `github` takes `owner/repo` or a github.com URL, `git` a clone URL, the rest an http(s) base URL. A GitHub Enterprise, GitLab or Gitea host must be added as `kind: "git"`, and the error says so.

### `source_remove`

R: no · D: yes · I: yes · O: no

| Argument | Type | Required |
| --- | --- | --- |
| `id` | string, 1–120 | yes |

Forgets the source and its cached listing; imported skills stay. Returns `{removed: true, id, label}`.

### `skill_browse`

R: yes · D: no · I: yes · O: yes

| Argument | Type | Required | Default |
| --- | --- | --- | --- |
| `source` | string, 1–120 | no | every skill source |
| `query` | string, ≤200 | no | everything |
| `limit` | int 1–100 | no | `20` |
| `refresh` | boolean | no | `false` |
| `max_age_minutes` | int 0–10080 | no | `60` |

Returns `{count, totalMatches, truncated?, query, sources: [{id, kind, cached, fetchedAt, count, matched, error?}], skills: [{source, name, description, path, url, provenance, files}]}`. A source that cannot be reached is reported in its own entry instead of failing the call, and `skills-sh` without a query is marked `skipped` rather than failing - it is a search service, so it needs one.

### `skill_import`

R: no · D: no · I: yes · O: yes

| Argument | Type | Required | Default |
| --- | --- | --- | --- |
| `name` | string, 1–120 | yes | |
| `source` | string, 1–120 | no | any skill source |
| `path` | string, ≤1000 | no | |
| `overwrite` | boolean | no | `false` |
| `refresh` | boolean | no | `false` |

Downloads `SKILL.md` and its extra files and saves them with `source` and `source_url` in the frontmatter. Returns `{status: "created"\|"updated", skill, provenance, ref, skippedFiles, warning}`.

- The same name in two sources is an error listing both; pass `source`.
- A local skill, or one from another source, is refused without `overwrite: true`.
- Re-importing the same provenance updates in place, which is what `skill_sync` relies on.

### `skill_sync`

R: no · D: no · I: yes · O: yes

| Argument | Type | Required | Default |
| --- | --- | --- | --- |
| `source` | string, 1–120 | no | `"all"` |
| `query` | string, ≤200 | no | |
| `limit` | int 1–100 | no | `20` per source |
| `overwrite` | boolean | no | `false` |
| `dry_run` | boolean | no | `false` |
| `refresh` | boolean | no | `true` |

Returns `{dryRun, sources: [{id, matched, total, error?}], imported: string[], updated: string[], skipped: [{name, reason}], failed: [{name, error}], counts}`. Skills from the same source are refreshed; local skills and skills from other sources are skipped unless `overwrite`. `dry_run` reports without writing.

### `tool_search`

R: yes · D: no · I: yes · O: yes

| Argument | Type | Required | Default |
| --- | --- | --- | --- |
| `query` | string, ≤200 | no | `""` (newest entries) |
| `source` | string, 1–120 | no | every mcp source |
| `limit` | int 1–50 | no | `10` per source |

Returns `{count, query, sources: [{id, matched, error?}], tools: [{name, title, description, version, repository, homepage, slug, transport, install, requiredEnv, optionalEnv, config, note, packages, remotes}]}`.

- A package becomes `{"command": "npx", "args": ["-y", "<identifier>"]}` (npm), `uvx` (PyPI) or `docker run -i --rm` (OCI); a hosted remote becomes `{"type": "http", "url": …}`.
- `requiredEnv` and `optionalEnv` name the variables to fill before starting the server.
- Entries are deduplicated by name, because a registry lists every published version.
- The registry is queried live: this call proves the network and the registry shape, so it has no cached fallback.

## Files (workspace root)

All `fs_*` paths are relative to `AGENT_ENV_WORKSPACE_DIR`. Absolute paths and `../` escapes are refused with `… escapes <root>`.

### `fs_list`

| Argument | Type | Required | Default |
| --- | --- | --- | --- |
| `path` | string, ≤500 | no | `"."` |
| `depth` | int 1–10 | no | `2` |
| `limit` | int 1–1000 | no | `200` |

Returns `{root, path, count, truncated, entries: [{path, type: "file"\|"directory", size}]}`. Breadth-first, symlinks skipped.

### `fs_read`

| Argument | Type | Required | Default |
| --- | --- | --- | --- |
| `path` | string, ≤500 | yes | |
| `offset` | int ≥1 | no | `1` |
| `limit` | int 1–2000 | no | `300` |

Returns a header line (`path`, line count, size) followed by numbered lines, and `[N more lines; continue with offset: M]` when the file continues. Long results are capped by `AGENT_ENV_MAX_OUTPUT_CHARS` (head and tail kept).

### `fs_write`

| Argument | Type | Required | Default |
| --- | --- | --- | --- |
| `path` | string, ≤500 | yes | |
| `content` | string, ≤2000000 | yes | |
| `mode` | `"overwrite"` \| `"append"` | no | `"overwrite"` |
| `create_dirs` | boolean | no | `true` |

Returns `{path, bytes, mode}`. Atomic write; parent folders created when `create_dirs`.

### `fs_edit`

| Argument | Type | Required | Default |
| --- | --- | --- | --- |
| `path` | string, ≤500 | yes | |
| `find` | string, 1–20000 | yes | |
| `replace` | string, ≤20000 | no | `""` |
| `all` | boolean | no | `false` |

Replaces the first occurrence (or every one with `all: true`). Returns `{path, replaced, occurrences, bytes}`.

When `find` is absent the tool fails and says so — that is the signal to re-read the file and copy the anchor exactly, whitespace included. Anchors are plain strings, not patterns.

### `fs_grep`

| Argument | Type | Required | Default |
| --- | --- | --- | --- |
| `pattern` | string, 1–500 | yes | |
| `path` | string, ≤500 | no | `"."` |
| `glob` | string, ≤200 | no | |
| `ignore_case` | boolean | no | `false` |
| `max_results` | int 1–500 | no | `50` |

Returns `{pattern, count, scanned, truncated, matches: [{path, line, text}]}`.

Skips `node_modules`, `.git`, `dist`, `.next`, `.wrangler`, binary files (a NUL byte in the first chunk) and files over 1 MB. An invalid regular expression is reported as such.

### `fs_delete`

| Argument | Type | Required | Default |
| --- | --- | --- | --- |
| `path` | string, ≤500 | yes | |
| `recursive` | boolean | no | `false` |

Returns `{deleted: true, path, kind}`. Refuses the workspace root (`.`), and refuses a non-empty folder without `recursive: true`.

---

## Git

Read-only repository awareness over `AGENT_ENV_WORKSPACE_DIR`: every call is
argv, no shell, and nothing here writes. `commit`, `reset`, `checkout` and
`push` stay in `sandbox_exec`, behind its guard. See [Git](git.md).

### `git_status`

What changed and where the branch stands. R: yes · D: no · I: yes · O: no

| Argument | Type | Required | Default |
| --- | --- | --- | --- |
| `cwd` | string, ≤500 | no | `"."` |

Returns `{root, branch, upstream, ahead, behind, clean, counts: {staged, unstaged, untracked, conflicts}, staged: [{status, path}], unstaged: [{status, path}], untracked, conflicts, hint}`.

- `status` is git's porcelain column: `M`, `A`, `D`, `R`. `clean` is true only when all four counts are zero.
- `ahead` and `behind` are `null` when the branch has no upstream, so the two cases stay distinguishable from `0`.
- The repository is found upwards from `cwd`, and `root` names what git answered.

Errors: no `git` on `PATH` (says where to install it); a folder that is not a repository (names it and suggests `git init`); a path outside the workspace.

### `git_diff`

The unified diff, or the summary with `stat: true`. R: yes · D: no · I: yes · O: no

| Argument | Type | Required | Default |
| --- | --- | --- | --- |
| `cwd` | string, ≤500 | no | `"."` |
| `path` | string, ≤500 | no | whole tree |
| `staged` | boolean | no | `false` |
| `stat` | boolean | no | `false` |
| `context` | number, 0–20 | no | `3` |

Returns `{diff, files, additions, deletions, truncated, empty, hint}`.

- `files`, `additions` and `deletions` come from a second `git diff --numstat` in the same call, so a capped patch still reports the full size. A binary file counts as a file with no line totals.
- `truncated` is true when the patch hit `AGENT_ENV_MAX_OUTPUT_CHARS`; head and tail are kept.
- `empty` carries the hint: pass `staged: true` for the index, or read `git_status` first.

Errors: no `git`, not a repository, a path outside the workspace, an unknown path (git's message is passed through).

### `git_log`

The newest commits as records. R: yes · D: no · I: yes · O: no

| Argument | Type | Required | Default |
| --- | --- | --- | --- |
| `cwd` | string, ≤500 | no | `"."` |
| `limit` | number, 1–200 | no | `20` |
| `path` | string, ≤500 | no | whole history |
| `since` | string, ≤120 | no | |

Returns `{commits: [{hash, short, author, date, subject}], count, truncated, hint}`.

- `since` accepts a date or any git date expression (`"2 weeks ago"`).
- A shallow clone stops at its boundary; that is git's answer, not an error.
- An unborn branch returns `count: 0` with the hint, not a failure.

Errors: no `git`, not a repository, a path outside the workspace, an unparsable `since` (git's message is passed through).

### `git_branch`

Local and remote branches with the current one marked. R: yes · D: no · I: yes · O: no

| Argument | Type | Required | Default |
| --- | --- | --- | --- |
| `cwd` | string, ≤500 | no | `"."` |
| `remote` | boolean | no | `true` |

Returns `{current, local: [{name, current, upstream, updatedAt, subject}], remote: [{name, updatedAt, subject}], hint}`.

- `current` is repeated at the top level and as `current: true` on the record.
- `remote: false` skips `git branch --remotes`, which is the cheaper call on a repository with many remotes.

Errors: no `git`, not a repository, a path outside the workspace.

## Processes

Long-running programs — a dev server, a watch build, a database — that must
outlive the call that started them. Every call is argv, never a shell line, and
runs inside the workspace. The registry lives in the server process; see
[Long-running processes](processes.md).

### `proc_start`

Start a program in the background. R: no · D: no · I: no · O: yes

| Argument | Type | Required | Default |
| --- | --- | --- | --- |
| `argv` | string[] 1–50, each ≤2000 | yes | |
| `cwd` | string, ≤500 | no | `"."` |
| `name` | string, ≤80 | no | the program's file name |

Returns `{id, name, command, argv, cwd, pid, state, startedAt, durationMs, uptimeMs, exitCode, signal, hint}`.

- `argv` is executed directly: `npm run dev` is `["npm", "run", "dev"]`, and quoting, globbing and pipes are not interpreted.
- `cwd` is resolved inside `AGENT_ENV_WORKSPACE_DIR`; `..` and absolute paths are refused before anything starts.
- The child gets the reduced environment `sandbox_exec` uses (`PATH`, `HOME` in the sandbox, `TMPDIR`, `TERM`, `LANG`, `AGENT_ENV_*`), not the host's tokens.
- At most `AGENT_ENV_MAX_PROCESSES` processes (8 by default) may run at once; `state` is `running` only after a successful spawn.

Errors: an empty `argv`; a program not on `PATH`; a `cwd` outside the workspace or missing; the parallel limit reached (names the running ids); a command the destructive guard refuses.

### `proc_list`

Every process this server started, oldest first. R: yes · D: no · I: yes · O: no

Args: none.

Returns `{count, running, processes: [{id, name, command, argv, cwd, pid, state, startedAt, endedAt, durationMs, uptimeMs, exitCode, signal, error?}], limits: {max_processes, log_chars, retained_records}}`.

- `state` is `running`, `exited` (the program finished on its own) or `killed` (this server stopped it, with `proc_stop` or on shutdown).
- `uptimeMs` is set while it runs and `null` afterwards; `durationMs` is always the full span.
- An ended record keeps its logs until 32 newer ended records push it out.

### `proc_logs`

stdout and stderr since an offset. R: yes · D: no · I: yes · O: no

| Argument | Type | Required | Default |
| --- | --- | --- | --- |
| `id` | string, ≤120 | yes | |
| `offset` | number ≥0 | no | `0` |
| `limit_chars` | number, 100–200000 | no | `20000` |

Returns `{id, name, state, command, offset, nextOffset, stdout, stderr, dropped, truncated, totalChars, retainedChars, hint?}`.

- One cursor covers both streams in arrival order: pass the previous `nextOffset` as `offset` and nothing is repeated.
- `dropped` is what the ring had already discarded before `offset` — gone, not hidden. The ring keeps `AGENT_ENV_PROCESS_LOG_CHARS` characters per process (200 000 by default); a single write larger than the ring keeps its tail.
- `truncated: true` means this delta was cut at `limit_chars` and more waits at `nextOffset`.
- Logs stay readable after the process ends, until the record is pruned.

Errors: an unknown id (lists the ids that exist), an id prefix that matches more than one process.

### `proc_stop`

SIGTERM to the process group, then SIGKILL after 3 seconds. R: no · D: yes · I: yes · O: no

| Argument | Type | Required | Default |
| --- | --- | --- | --- |
| `id` | string, ≤120 | yes | |

Returns `{stopped: true, already_stopped, signal, process: {id, name, state, exitCode, signal, durationMs, ...}, hint?}`.

- The whole process group is signalled, so a script's `npm` and its `vite` child both stop.
- `state: "killed"` means this server ended it; `exitCode` is what the program exited with.
- Stopping a process that already ended is not an error: `already_stopped: true` with the final record, so a retry is safe.
- On shutdown the server stops every running process, which is why a dev server cannot outlive the session that started it.

Errors: an unknown id (lists the ids that exist), an ambiguous prefix.

## Sandbox

### `sandbox_exec`

Run one shell line. R: no · D: yes · I: no · O: yes

| Argument | Type | Required | Default |
| --- | --- | --- | --- |
| `command` | string, 1–20000 | yes | |
| `workdir` | `"sandbox"` \| `"workspace"` | no | `"sandbox"` |
| `cwd` | string, ≤500 | no | `"."` |
| `timeout_ms` | int 500–300000 | no | `AGENT_ENV_COMMAND_TIMEOUT_MS` |
| `env` | object: name → value | no | |

Runs `bash -c "<command>"` (or `powershell -NoProfile -NonInteractive -Command`) in `cwd` resolved inside the chosen root. Returns:

```json
{
  "command": "npm test",
  "cwd": "/home/you/project",
  "exit_code": 0,
  "timed_out": false,
  "cancelled": false,
  "duration_ms": 4213,
  "stdout": "...",
  "stderr": "...",
  "truncated": false
}
```

- The child gets only `PATH`, `HOME` (inside the sandbox), `TMPDIR`/`TMP` (inside the sandbox), `TERM=dumb`, `LANG`, `AGENT_ENV_SANDBOX`, `AGENT_ENV_WORKSPACE`, plus `env`. The parent's tokens and secrets are not forwarded.
- On timeout the whole process group is killed (SIGTERM, then SIGKILL after 2 s) and `timed_out: true` comes back with a `hint`.
- On cancellation the same kill path runs and `cancelled: true` comes back: when the host cancels the call (Ctrl+C, its own timeout, a dropped connection), the command stops instead of building on after the agent has moved on. While the call runs, a host that supplied a progress token receives `notifications/progress` (`started`, then a heartbeat every 5 s), so it can show activity instead of an apparent hang.
- Commands matching the destructive guard are refused before execution: deleting `/` or `~`, `mkfs`, raw `dd` to a device, `sudo`/`doas`, shutdown/reboot, fork bombs, `> /dev/sd*`, `chmod -R 777 /`, user account changes.
- An unknown `cwd` fails with the root it looked in.

### `sandbox_info`

No arguments. Returns the five roots, up to 100 sandbox files with sizes, total sandbox size and file count, the shell, the timeout, the output cap and whether unsafe commands are allowed.

### `sandbox_reset`

| Argument | Type | Required |
| --- | --- | --- |
| `confirm` | boolean | yes (must be `true`) |

Deletes everything inside the sandbox directory (memory, skills and workspace untouched). Returns `{reset: true, removed, sandbox}`.

---

## Traces

Every tool call is traced automatically by the server (name, duration, status, redacted arguments, output size and estimated tokens), so these tools are for reading the record and for adding steps that happen outside the tools. The log is `$AGENT_ENV_HOME/traces/events.jsonl`.

### `trace_record`

Record your own step. R: no · D: no · I: no · O: no

| Argument | Type | Required | Default |
| --- | --- | --- | --- |
| `name` | string, 1–120 | yes | |
| `status` | `"ok"` \| `"error"` | no | `"ok"` |
| `duration_ms` | int 0–3600000 | no | |
| `note` | string, ≤2000 | no | |
| `session_id` | string, 1–120 | no | this session |

Returns `{recorded: true, id, sessionId, ts, status}`. Use it for a deploy, an HTTP request, an edit made in an IDE, or a decision worth seeing on the timeline.

### `trace_query`

R: yes · D: no · I: yes · O: no

| Argument | Type | Required | Default |
| --- | --- | --- | --- |
| `session_id` | string | no | every session |
| `tool` | string | no | |
| `status` | `"ok"` \| `"error"` | no | |
| `kind` | `"session-start"` \| `"session-end"` \| `"tool"` \| `"custom"` | no | |
| `limit` | int 1–500 | no | `50` (the newest matches) |

Returns `{count, returned, events: [{id, ts, sessionId, agent, kind, tool, status, durationMs, args, error, outputChars, tokens}]}`, oldest first within the window. `tokens` is the estimate for that result; see [Context budget](context-budget.md).

### `trace_analyze`

R: yes · D: no · I: yes · O: no

| Argument | Type | Required | Default |
| --- | --- | --- | --- |
| `session_id` | string | no | every session |
| `limit` | int 1–5000 | no | `2000` |

Returns `{generatedAt, window, totals, tools, sessions, slowest, expensive, duplicates, failures, timeline, handovers, insights}`:

- `totals`: `{events, calls, errors, errorRate, averageMs, p50Ms, p95Ms, maxMs, tokens, averageTokens, errorTokens}`
- `tools`: per tool `{tool, calls, errors, errorRate, p50Ms, p95Ms, maxMs, lastAt, tokens, outputChars, averageTokens}`, busiest first
- `sessions`: `{sessionId, agent, startedAt, endedAt, calls, errors, durationMs, active, tokens}`
- `slowest`: the five longest calls; `expensive`: the five calls with the most estimated tokens
- `duplicates`: repeated identical `tool` + arguments with `count`, `tokens` and the `saving` a single call would have given
- `failures`: grouped error messages with counts
- `timeline`: `{date, calls, errors}` per day
- `handovers`: `{sessions, covered, missing}` — which sessions never wrote one
- `insights`: plain sentences, including token findings such as "`fs_read` accounts for 62% of them: 24100 tokens over 6 calls."

### `usage_report`

Measure one session's output and get advice for spending less. R: yes · D: no · I: yes · O: no

| Argument | Type | Required | Default |
| --- | --- | --- | --- |
| `session_id` | string, 1–120 | no | this session |
| `budget_tokens` | int 1–2000000 | no | |

Returns `{scope, estimate, usage: {calls, tokens, chars, averageTokensPerCall}, budget, trend, byTool, heaviest, duplicates, advice}`.

- `budget` is `null` without `budget_tokens`; otherwise `{limit, used, remaining, usedPct, status}` with `status` = `ok`, `watch` (80% or more) or `over`.
- `trend` compares this session with the median of the others: `{otherSessions, medianTokens, ratio}`.
- `advice` is derived from the measured window (repeated calls, tools above a size threshold, tokens spent on failures, budget state), not from a fixed list. Full guide: [Context budget](context-budget.md).

---

## Handovers

### `handover_save`

Write the note the next session starts from. R: no · D: no · I: yes · O: no

| Argument | Type | Required | Default |
| --- | --- | --- | --- |
| `title` | string, 1–200 | yes | |
| `summary` | string, ≤20000 | no | |
| `done` / `next` / `blockers` / `artifacts` | string[] ≤50, each ≤500 | no | `[]` |
| `session_id` | string, 1–120 | no | this session |
| `mode` | `"overwrite"` \| `"append"` | no | `"overwrite"` |

One handover per session by default; `append` merges the lists and adds to the summary. Returns `{status: "created"\|"updated", id, sessionId, title, updatedAt, counts}`.

### `handover_list`

R: yes · D: no · I: yes · O: no

| Argument | Type | Required | Default |
| --- | --- | --- | --- |
| `limit` | int 1–200 | no | `20` |
| `query` | string, ≤200 | no | |

Returns `{count, total, handovers: [{id, sessionId, agent, title, updatedAt, preview, counts}]}`, most recently updated first.

### `handover_read`

R: yes · D: no · I: yes · O: no

| Argument | Type | Required |
| --- | --- | --- |
| `id` | string, 1–200 | yes (handover id or session id) |

Returns the full record. A miss lists the ids that do exist.

---

## Tokens

Tokens authorise the dashboard HTTP API ([Dashboard](dashboard.md)). Only agent tokens can be created here, so a tool call cannot escalate its own privileges; admin tokens come from the CLI.

### `token_create`

R: no · D: no · I: no · O: no

| Argument | Type | Required | Default |
| --- | --- | --- | --- |
| `label` | string, 1–80 | yes | |
| `scopes` | array of `traces:read`, `traces:write`, `handovers:read`, `handovers:write`, `memory:read` | no | all five |
| `expires_in_days` | int 1–365 | no | no expiry |

Returns `{id, label, prefix, scopes, expiresAt, token, warning, dashboard}`. `token` is the only time the secret exists in clear — it is stored as a SHA-256 hash.

### `token_list`

R: yes · D: no · I: yes · O: no — no arguments.

Returns `{count, active, tokens: [{id, label, role, scopes, prefix, createdAt, expiresAt, lastUsedAt, uses, revokedAt, expired, active}]}`. Never the secret, never the hash.

### `token_revoke`

R: no · D: yes · I: yes · O: no

| Argument | Type | Required |
| --- | --- | --- |
| `id` | string, 1–120 | yes (id or prefix) |

Returns `{revoked: true, id, label, revokedAt}`. The next request with that token gets `401`.

---

## Apps (Docker)

These tools run the Docker CLI. Check the engine with `app_list` before blaming a deploy. Full guide: [Hosting apps](apps.md).

### `app_deploy`

R: no · D: no · I: no · O: yes

| Argument | Type | Required | Default |
| --- | --- | --- | --- |
| `name` | string, 1–60 | yes | |
| `project` | string, ≤500 | one of these three | |
| `image` | string, 1–300 | | |
| `compose` | string, ≤500 | | |
| `dockerfile` | string, ≤200 | no | `Dockerfile` inside `project` |
| `port` | string, ≤20 | no | |
| `bind` | `"127.0.0.1"` \| `"0.0.0.0"` | no | `"127.0.0.1"` |
| `env` | object: name → value | no | |
| `binds` | `{source, target, readonly}`[] ≤20 | no | |
| `volumes` | `{name, target, readonly}`[] ≤20 | no | |
| `command` | string, ≤1000 | no | the image's own |
| `workdir` | string, ≤500 | no | |
| `memory` | string, ≤20 | no | |
| `cpus` | number 0.1–64 | no | |
| `health_path` | string, ≤500 | no | |
| `wait_ms` | int 0–120000 | no | `0` |
| `restart_policy` | `no` \| `on-failure` \| `always` \| `unless-stopped` | no | `unless-stopped` |
| `pull` / `redeploy` / `build` | boolean | no | `true` / `true` / `false` |

Builds `project` as `agent-env/<name>:<timestamp>` and runs it, pulls and runs `image`, or runs `docker compose up -d` for `compose`. Returns `{app, url, health, logs, built}`:

```json
{
  "app": {"name": "preview", "mode": "container", "status": "running", "url": "http://127.0.0.1:49153", "image": "agent-env/preview:20261202-185012", "port": {"container": 3000, "host": 49153}},
  "url": "http://127.0.0.1:49153",
  "health": {"checked": false, "ok": false, "status": null, "waitedMs": 0, "error": null},
  "logs": "",
  "built": true
}
```

- `port: "3000"` lets Docker pick the host port and the tool reads it back with `docker port`, so `url` is always real. `"8080:3000"` pins it. Without `port` the app runs but `url` is `null`.
- Environment values go into `$AGENT_ENV_HOME/apps/<name>.env` (mode `0600`, read by Docker) and are never written to the registry or the trace log — only the names are.
- `binds.source` is resolved inside the workspace; escapes are refused. Targets must be absolute container paths.
- A non-zero Docker exit is an error result carrying the tail of the build or run output. The container keeps `restart_policy` after the session ends.
- `redeploy: false` asks to deploy only when the name is free: called for a name that is already deployed, it fails with `… redeploy is false, so nothing was touched` before the image is built or pulled, and the existing container keeps its URL. `redeploy: true` (the default) builds a fresh tag and replaces it; `app_remove` clears the name first.

Errors: no Docker engine; no Dockerfile at the path; a folder or mount source outside the workspace; a port outside 1–65535; an invalid app name or env key; `redeploy: false` against a name that is already deployed; `docker build`/`run`/`compose up` failing.

### `app_list`

R: yes · D: no · I: yes · O: yes — no arguments.

Returns `{engine: {available, clientVersion, serverVersion, error, hint, command}, apps: [{name, mode, status, url, image, container, project, port, envNames, mounts, restartPolicy, createdAt, updatedAt, lastError}]}`. `status` is re-read from Docker: `running`, `stopped`, `missing` or `unknown`. With no engine, `error` carries Docker's message and `hint` says what to install.

### `app_logs`

R: yes · D: no · I: yes · O: yes

| Argument | Type | Required | Default |
| --- | --- | --- | --- |
| `name` | string, 1–60 | yes | |
| `tail` | int 1–2000 | no | `120` |

Returns `{app, logs}`: the container's stdout and stderr, or the compose project's service logs. `(no output yet)` when it has printed nothing.

### `app_control`

R: no · D: no · I: yes · O: yes

| Argument | Type | Required |
| --- | --- | --- |
| `name` | string, 1–60 | yes |
| `action` | `"start"` \| `"stop"` \| `"restart"` | yes |

Returns `{app, output}` with the status re-read afterwards. The container, its environment file and its volumes are kept. A host port Docker picked is assigned at start, so `app.url` and `app.port` are re-read after `start` and `restart`.

### `app_remove`

R: no · D: yes · I: yes · O: yes

| Argument | Type | Required | Default |
| --- | --- | --- | --- |
| `name` | string, 1–60 | yes | |
| `confirm` | boolean | yes (must be `true`) | |
| `volumes` | boolean | no | `false` |

Removes the container (or `docker compose down`) and the registry entry, and deletes the env file. Returns `{removed: true, app, output}`. Named volumes survive unless `volumes: true`.

---

## Pages (Cloudflare)

Static hosting on Cloudflare's network: the same files, served for anyone while this machine is off. `pages_deploy` uploads a built folder and returns `https://<project>.pages.dev`; `app_deploy` is for anything that needs a container. The dashboard's **Pages** tab does the same calls over HTTP with an `apps:read`/`apps:write` token, including the deployment history, rollback and custom domains. Credentials, the upload flow and what is tested: [Cloudflare Pages](pages.md).

### `pages_deploy`

R: no · D: no · I: no · O: yes

| Argument | Type | Required | Default |
| --- | --- | --- | --- |
| `directory` | string, 1–500 | yes | |
| `project` | string, 1–80 | no | the folder name, lowercased, digits and dashes |
| `branch` | string, 1–100 | no | `main` |
| `commit_message` | string, ≤384 | no | |
| `wait_ms` | int 0–120000 | no | `15000` |

Reads every regular file under `directory` (resolved inside the workspace), creates the Pages project when it does not exist, uploads the files, and creates a deployment:

```json
{
  "project": "my-site",
  "url": "https://my-site.pages.dev",
  "deployment_url": "https://1a2b3c4d.my-site.pages.dev",
  "deployment_id": "b1f2…",
  "alias": "https://my-site.pages.dev",
  "environment": "production",
  "branch": "main",
  "project_created": true,
  "files": 42,
  "uploaded": 39,
  "cached": 0,
  "bytes": 1843200,
  "skipped": ["node_modules/"],
  "stage": "deploy",
  "stage_status": "success",
  "warning": null
}
```

- `url` is the stable project address; `deployment_url` is this deployment; `alias` is Cloudflare's own `*.pages.dev` alias when it reports one. `environment` is `production` on the project's production branch and `preview` otherwise.
- `files` counts paths, `uploaded` counts the distinct contents sent and `cached` the distinct contents Cloudflare already had — identical files are sent once.
- Assets go up as Cloudflare's Direct Upload expects: a `check-missing` call, then a JSON batch of `{key, value: base64, metadata: {contentType}, base64: true}`, then the hash list. `_headers` and `_redirects` at the folder root are sent as configuration fields, not as assets; `_routes.json` is ignored because Cloudflare applies it only with a Pages Function bundle. A `_worker.js` is refused: this tool publishes static files and does not bundle a Pages Function.
- `stage` and `stage_status` are Cloudflare's `latest_stage` name and state; a deployment that has not reached `success` when `wait_ms` ends comes back with a `warning`.
- Symlinks, `node_modules/`, `.git/`, `.wrangler/`, `functions/` and `.DS_Store` are skipped and listed. A file over 25 MiB, more than `AGENT_ENV_PAGES_MAX_FILES` files (default 2000) or more than 100 MiB in total is refused before anything is uploaded.
- Credentials: `AGENT_ENV_CLOUDFLARE_TOKEN` / `AGENT_ENV_CLOUDFLARE_ACCOUNT_ID`, or the encrypted secrets `cloudflare-api-token` / `cloudflare-account-id`. The token needs **Cloudflare Pages: Edit**. Neither value is returned, traced or logged.

Errors: a missing token or account id (named, with how to set it); a folder outside the workspace, missing or empty; a `_worker.js`; the file or size ceiling; a project connected to a Git repository; any non-2xx answer from Cloudflare, with its status, code and message.

Cancellation: the in-flight request is aborted and the upload loop stops between batches. The result is `cancelled: true` with a hint; assets already uploaded stay in the project cache and a deployment may already exist on Cloudflare, so check `pages_deployments` before publishing again. See [Cancellation and progress](#cancellation-and-progress).

### `pages_list`

R: yes · D: no · I: yes · O: yes — no arguments.

Returns `{count, projects: [{project, url, createdAt, latestDeployment: {id, url, environment, stage, status, createdAt} | null, deployedFrom: {directory, updatedAt} | null}]}`. The list is read from Cloudflare, so projects made elsewhere appear too; it is paged at 10 entries per request (Cloudflare's maximum), so an account with more projects still lists every one. `deployedFrom` is filled only for a project this home deployed, from `AGENT_ENV_PAGES_FILE`. `latestDeployment.stage` and `.status` are Cloudflare's `latest_stage` name and state.

### `pages_deployments`

R: yes · D: no · I: yes · O: yes

| Argument | Type | Required |
| --- | --- | --- |
| `project` | string, 1–80 | yes |

Reads the newest deployments of one project through `GET …/deployments?page=1&per_page=10` — at most 10, newest first:

```json
{
  "project": "my-site",
  "count": 2,
  "deployments": [
    {
      "id": "f64788e9-…",
      "shortId": "f64788e9",
      "url": "https://1a2b3c4d.my-site.pages.dev",
      "environment": "production",
      "createdAt": "2026-12-03T00:00:00Z",
      "stage": "deploy",
      "status": "success",
      "commitMessage": "fix the footer",
      "isSkipped": false
    }
  ]
}
```

`commitMessage` is `deployment_trigger.metadata.commit_message`, cut to 200 characters; `isSkipped` is Cloudflare's `is_skipped`. Use it to find the id for `pages_rollback`, or to see why a site serves an older build.

Errors: a missing token or account id, an unknown project, any non-2xx answer from Cloudflare.

### `pages_rollback`

R: no · D: yes · I: no · O: yes

| Argument | Type | Required | Default |
| --- | --- | --- | --- |
| `project` | string, 1–80 | yes | |
| `deployment_id` | string, 1–120 | no | the previous successful production deployment |
| `confirm` | boolean | yes (must be `true`) | |
| `wait_ms` | int 0–120000 | no | `15000` |

Moves production back through `POST …/deployments/{deployment_id}/rollback`, which takes no body. Without `deployment_id` it restores the newest successful production deployment other than the one currently live; Cloudflare validates an explicit id and answers `404` (`8000009`) for one it does not have.

Returns `{project, url, deployment_url, deployment_id, rolled_back_to, environment, stage, stage_status, warning}`. `rolled_back_to` is the deployment restored, `deployment_id` the new deployment Cloudflare recorded for it. The newer deployment stays in the history, so rolling forward is another `pages_rollback`. `warning` is set when the stage has not reached `success` within `wait_ms`.

Errors: `confirm` missing or false; no earlier successful production deployment (with what to do); an unknown deployment id; a missing token or account id; any non-2xx answer from Cloudflare.

### `pages_domains`

R: yes · D: no · I: yes · O: yes

| Argument | Type | Required |
| --- | --- | --- |
| `project` | string, 1–80 | yes |

Reads the project's custom domains through `GET …/domains` (`pages-domains-get-domains`), paged at Cloudflare's 25 per page:

```json
{
  "project": "my-site",
  "count": 1,
  "domains": [
    {
      "id": "dom_1",
      "name": "www.example.com",
      "status": "pending",
      "createdAt": "2026-12-03T00:00:00Z",
      "certificateAuthority": "lets_encrypt",
      "zoneTag": null,
      "validation": { "status": "pending", "method": "txt", "txtName": "_cf-custom-hostname.www.example.com", "txtValue": "…", "errorMessage": null },
      "verification": { "status": "pending", "errorMessage": null }
    }
  ]
}
```

`status` is `initializing`, `pending`, `active`, `deactivated`, `blocked` or `error`; a domain serves only when it is `active`. `zoneTag` means the hostname is a zone on this account, so Cloudflare manages its DNS; otherwise `validation.txt_name`/`txt_value` is the TXT record to create.

Errors: a missing token or account id, an unknown project, any non-2xx answer from Cloudflare.

### `pages_domain_add`

R: no · D: no · I: no · O: yes

| Argument | Type | Required |
| --- | --- | --- |
| `project` | string, 1–80 | yes |
| `domain` | string, 3–253 | yes |

Attaches a hostname through `POST …/domains` (`pages-domains-add-domain`) with a JSON `{name}`. The value is trimmed, lowercased and stripped of a scheme, path or trailing dot; a value that is not a hostname is refused before a request is made.

Returns `{project, added: true, domain, dnsSetup, warning}`. `dnsSetup` is `null` when Cloudflare manages the zone (DNS and the certificate are automatic), or `{type: "CNAME", name, target}` with the project's `pages.dev` host when the record has to be created elsewhere. `warning` repeats it until the domain is `active`. Adding needs no confirmation — it creates, it does not remove.

Errors: an invalid hostname; a domain already attached (Cloudflare's `409`); a missing token or account id; any non-2xx answer from Cloudflare.

### `pages_domain_remove`

R: no · D: yes · I: yes · O: yes

| Argument | Type | Required |
| --- | --- | --- |
| `project` | string, 1–80 | yes |
| `domain` | string, 3–253 | yes |
| `confirm` | boolean | yes (must be `true`) |

Detaches the hostname through `DELETE …/domains/{domain_name}` (`pages-domains-delete-domain`), whose result is empty. The project keeps its `pages.dev` address, deployments and files; only that hostname stops serving it. Returns `{removed: true, project, domain, alreadyGone}`; `alreadyGone: true` means Cloudflare no longer had it attached.

Errors: `confirm` missing or false; an invalid hostname; a missing token or account id; any non-2xx answer other than 404.

### `pages_remove`

R: no · D: yes · I: yes · O: yes

| Argument | Type | Required |
| --- | --- | --- |
| `project` | string, 1–80 | yes |
| `confirm` | boolean | yes (must be `true`) |

Deletes the Pages project — its `pages.dev` address stops answering — and clears the local record. Returns `{removed: true, project, alreadyGone}`; `alreadyGone: true` means Cloudflare no longer had it. Files in the workspace are not touched.

---

## DNS

Five tools for Cloudflare DNS: the CNAME a Pages custom domain needs, changing a record when its target moves, and deleting one. Full guide, credentials and limits: [Cloudflare DNS](dns.md).

### `dns_zones`

List the zones this Cloudflare token can see. R: yes · D: no · I: yes · O: yes

No arguments.

Returns `{count, zones: [{id, name, status, type, paused, plan, account, nameServers, createdAt, modifiedAt}], hint}`. `status` is Cloudflare's zone state (`active`, `pending`, `moved`, `initializing`); `nameServers` are the ones the registrar must point at. The list is filtered to `AGENT_ENV_CLOUDFLARE_ACCOUNT_ID` and paged at the 50 Cloudflare allows. A domain whose DNS is hosted elsewhere is not a zone here, and `hint` says so.

Errors: a missing token or account id; a non-2xx answer with its status and code — `403` means the token lacks **Zone: Read**.

### `dns_records`

Read a zone's records, optionally for one name or type. R: yes · D: no · I: yes · O: yes

| Argument | Type | Required | Default |
| --- | --- | --- | --- |
| `zone` | string, 1–255 | yes | |
| `name` | string, 1–255 | no | every name |
| `type` | string, 1–20 | no | every type |
| `limit` | number, 1–500 | no | `200` |

`zone` is a domain name or a 32-character zone id. `name` accepts `@` for the apex, a label (`www`, completed with the zone) or a full name; underscores are allowed, because certificate validation records need them.

Returns `{zone: {id, name}, count, records: [{id, type, name, content, proxied, proxiable, ttl, priority, comment, tags, createdAt, modifiedAt}], truncated}`. `ttl: 1` is automatic; a record with a structured `data` map comes back with `content: null`.

Reads through `GET /zones/{zone_id}/dns_records` (`dns-records-for-a-zone-list-dns-records`), 100 records per Cloudflare page.

Errors: an unknown zone (the message names `dns_zones`); an invalid name; a missing token or account id; any non-2xx answer.

### `dns_record_create`

Create one DNS record — most often the CNAME a Pages custom domain needs. R: no · D: no · I: no · O: yes

| Argument | Type | Required | Default |
| --- | --- | --- | --- |
| `zone` | string, 1–255 | yes | |
| `type` | `A` \| `AAAA` \| `CNAME` \| `TXT` \| `MX` \| `NS` \| `PTR` | yes | |
| `name` | string, 1–255 | yes | |
| `content` | string, 1–2048 | yes | |
| `ttl` | number | no | `1` (automatic), else 60–86400 |
| `proxied` | boolean | no | unset; A, AAAA, CNAME only |
| `priority` | number, 0–65535 | MX only | |
| `comment` | string, ≤100 | no | |

Returns `{zone, created: true, record, warning}` through `POST /zones/{zone_id}/dns_records` (`dns-records-for-a-zone-create-dns-record`). `warning` reminds that a Pages hostname is live only once `pages_domains` reports `active`.

Every value that can be checked locally is checked **before any HTTP request**: the type list (a `data`-map type is refused by name), `@`/label/full-name rules, IPv4 for A, IPv6 for AAAA, a hostname for CNAME/NS/PTR/MX, the TTL rule, MX priority, and `proxied` only on A/AAAA/CNAME.

No confirmation: it creates and replaces nothing. Cloudflare's own rules (a CNAME beside an A/AAAA on the same name, a second CNAME, a shared NS) come back with their status and code.

Errors: any rule above, an unknown zone, a missing token or account id, any non-2xx answer.

### `dns_record_update`

Change a record that already exists. R: no · D: yes · I: yes · O: yes

| Argument | Type | Required | Default |
| --- | --- | --- | --- |
| `zone` | string, 1–255 | yes | |
| `record_id` | string, 1–64 | yes | |
| `confirm` | boolean | yes — `true` | |
| `type` | `A` \| `AAAA` \| `CNAME` \| `TXT` \| `MX` \| `NS` \| `PTR` | no | unchanged |
| `name` | string, 1–255 | no | unchanged |
| `content` | string, 1–2048 | no | unchanged |
| `ttl` | number | no | unchanged; `1` or 60–86400 |
| `proxied` | boolean | no | unchanged; A, AAAA, CNAME only |
| `priority` | number, 0–65535 | when the type changes to MX | unchanged |
| `comment` | string, ≤100 | no | unchanged |

Reads the record with `GET …/dns_records/{id}` (so it validates against the record's current type), then sends `PATCH /zones/{zone_id}/dns_records/{dns_record_id}` (`dns-records-for-a-zone-patch-dns-record`) with **only the fields you named**. Returns `{zone, updated: true, record, changed, warning}`; `changed` lists what was sent, so an omitted TTL or proxy flag is visibly untouched.

Every rule from `dns_record_create` applies before any HTTP request: the type list, `@`/label/full-name rules, IPv4/IPv6/hostname content, the TTL range, proxy only on A/AAAA/CNAME, and priority when the type becomes MX. Changing type without content validates the existing value against the new type. A structured type this tool does not edit is refused by name unless a supported `type` is passed. Without `confirm: true`, and with no field to change, nothing is sent.

Errors: no `confirm`; nothing to change; any validation above; an unknown zone or record id (Cloudflare's `404`); a missing token or account id; any non-2xx answer.

### `dns_record_delete`

Delete one record by id. R: no · D: yes · I: yes · O: yes

| Argument | Type | Required |
| --- | --- | --- |
| `zone` | string, 1–255 | yes |
| `record_id` | string, 1–64 | yes |
| `confirm` | boolean | yes — `true` |

Without `confirm: true` nothing is sent. Returns `{removed: true, zone, recordId, alreadyGone}` through `DELETE /zones/{zone_id}/dns_records/{dns_record_id}` (`dns-records-for-a-zone-delete-dns-record`); `alreadyGone: true` means Cloudflare no longer had it, which is still a success.

Removing the CNAME behind a Pages custom domain takes that hostname off the internet while the domain stays attached; detach it as well with `pages_domain_remove`.

Errors: no `confirm`; an id that cannot be a record id; an unknown zone; a missing token or account id; any non-2xx answer other than `404`.

## Browser

A headless Chromium-family browser: rendered text, links and status for a page, or a PNG of it. Full guide, install commands and limits: [Browsing pages](browser.md).

### `browser_open`

R: yes · D: no · I: no · O: yes

| Argument | Type | Required | Default |
| --- | --- | --- | --- |
| `url` | string, 1–2000 | yes | |
| `wait_ms` | int 0–30000 | no | `1500` |
| `max_chars` | int 500–100000 | no | `8000` |
| `include_html` | boolean | no | `false` |

Loads the page in a real browser (`--headless`, private profile, `--dump-dom`), strips scripts and styles, and returns:

```json
{
  "url": "http://127.0.0.1:49153",
  "final_url": "http://127.0.0.1:49153/",
  "status": 200,
  "content_type": "text/html; charset=utf-8",
  "title": "Preview",
  "text": "Welcome\nEverything is up.",
  "text_chars": 28,
  "truncated": false,
  "links": [{"text": "Docs", "href": "http://127.0.0.1:49153/docs"}],
  "browser": {"command": "/usr/bin/chromium", "version": "Chromium 131.0.6778.85", "headless": "--headless=new"}
}
```

- `status` and `final_url` come from a plain HTTP request, so a redirect or a 404 is visible even when the browser renders a friendly page.
- Only `http://` and `https://`; a bare host gets `http://`. `file://`, `javascript:` and `data:` are refused.
- `links` are resolved against the final URL, capped at 40, and skip fragments, `mailto:`, `tel:` and `javascript:`.
- `include_html: true` adds the rendered HTML, capped at 50000 characters or `AGENT_ENV_MAX_OUTPUT_CHARS`, whichever is smaller.

Errors: no browser found (names the install command and `AGENT_ENV_BROWSER`); a render that times out; a URL that is not http(s).

Cancellation: the browser process group is killed and its private profile removed, and the result is `cancelled: true` with a hint. Nothing of the page load is left running. See [Cancellation and progress](#cancellation-and-progress).

### `browser_screenshot`

R: no · D: no · I: no · O: yes

| Argument | Type | Required | Default |
| --- | --- | --- | --- |
| `url` | string, 1–2000 | yes | |
| `path` | string, 1–500, ending in `.png` | no | `$AGENT_ENV_BROWSER_DIR/screenshots/<host>-<time>.png` |
| `width` | int 320–3840 | no | `1280` |
| `height` | int 240–2160 | no | `800` |
| `wait_ms` | int 0–30000 | no | `1500` |

Returns `{url, path, workspace_path?, width, height, bytes, browser}`. `path` is resolved inside the workspace, so `docs/preview.png` lands in the project and `../..` is refused. The file is a real PNG.

## Web (no browser)

A plain HTTP GET reduced to what a reader needs. No browser, no install, a fraction of the context a rendered page costs. [Browsing pages](browser.md) covers the browser tools; reach for those only when JavaScript, a login or clicks are involved.

### `web_fetch`

R: yes · D: no · I: yes · O: yes

| Argument | Type | Required | Default |
| --- | --- | --- | --- |
| `url` | string, 4–2000 | yes | |
| `max_chars` | int 500–200000 | no | `12000` |
| `max_links` | int 0–200 | no | `40` |
| `timeout_ms` | int 1000–120000 | no | `AGENT_ENV_FETCH_TIMEOUT_MS` |

```json
{
  "url": "https://example.com/docs",
  "final_url": "https://example.com/docs/",
  "status": 200,
  "ok": true,
  "content_type": "text/html",
  "title": "Docs",
  "bytes": 18244,
  "truncated": false,
  "ms": 212,
  "text_chars": 1024,
  "text": "# Docs\n\nInstall it with npm.",
  "links": [{"text": "Install", "href": "https://example.com/docs/install"}]
}
```

- HTML becomes readable text: headings, `- ` list items, `| ` table cells, links inline as `label (href)`, entities decoded, scripts, styles and comments dropped.
- `links` are absolute against `final_url`, in document order, de-duplicated, with fragments, `mailto:`, `tel:` and `javascript:` skipped.
- A JSON answer comes back pretty-printed; any other text type is returned as-is.
- `status` and `ok` are always reported: a 404 body comes back with `ok: false` and a `hint`, because the error page is often the answer.
- Redirects are followed and `final_url` says where the read ended.

Errors: a non-http(s) scheme or a malformed URL, a binary content type (image, PDF, zip), an unreachable host (the DNS or connection error is named) and a timeout. A thin result usually means the page needs JavaScript — the body is the shell, not the content; use `browser_open`. Downloaded files are `sandbox_exec` with `curl`.

## HTTP with a stored secret

### `http_request`

R: no · D: no · I: no · O: yes

| Argument | Type | Required | Default |
| --- | --- | --- | --- |
| `method` | `GET` \| `POST` \| `PUT` \| `PATCH` \| `DELETE` \| `HEAD` \| `OPTIONS` | no | `GET`, or `POST` when a body is given |
| `url` | string, 4–2000 | yes | |
| `headers` | object, name → value ≤8000 | no | |
| `body` | string ≤200000 | no | |
| `json` | object | no | |
| `timeout_ms` | int 1000–120000 | no | `AGENT_ENV_FETCH_TIMEOUT_MS` |
| `max_bytes` | int 1000–`AGENT_ENV_WEB_MAX_BYTES` | no | `AGENT_ENV_WEB_MAX_BYTES` |
| `max_chars` | int 500–200000 | no | `12000` |

Any header value or the body may contain `{{secret:name}}`:

```json
{"method": "POST", "url": "https://api.example.com/v1/chat",
 "headers": {"authorization": "Bearer {{secret:example-key}}"},
 "json": {"model": "demo", "prompt": "hi"}}
```

Returns `{method, url, final_url, status, ok, content_type, bytes, truncated, ms, text, body, text_chars, secrets, request, response_headers}`. `secrets` lists the names used (never values); `text` is the readable form when the answer is HTML, `body` the raw response. A non-2xx is reported through `status`/`ok` with the body intact, plus a hint.

- `body` and `json` are mutually exclusive; `json` also sets `content-type: application/json` unless you set one.
- HEAD, GET and OPTIONS never send a body, even if one is passed.
- An unknown `{{secret:name}}` fails the call and names what is stored; nothing is sent.
- The response body is capped by `max_bytes` and then by `max_chars` in both `text` and `body`.
- Every occurrence of a stored value in the result is replaced with `«redacted:name»` — by the same filter that covers `sandbox_exec`, `web_fetch`, the trace log and the dashboard API.

## AI inference

One shape for four provider APIs plus every OpenAI-compatible gateway. Keys come from the environment or the encrypted secret store; `ai_providers` says which is configured without sending anything anywhere.

| Provider | Base (`base_url` override) | Key | Endpoint used |
| --- | --- | --- | --- |
| `openai` | `AGENT_ENV_OPENAI_BASE_URL`, default `https://api.openai.com/v1` | `AGENT_ENV_OPENAI_API_KEY` or secret `openai-api-key` | `POST /chat/completions`, `GET /models` |
| `anthropic` | `AGENT_ENV_ANTHROPIC_BASE_URL`, default `https://api.anthropic.com/v1` | `AGENT_ENV_ANTHROPIC_API_KEY` or secret `anthropic-api-key` | `POST /messages`, `GET /models` |
| `google` | `AGENT_ENV_GOOGLE_BASE_URL`, default `https://generativelanguage.googleapis.com/v1beta` | `AGENT_ENV_GOOGLE_API_KEY` (or `GEMINI_API_KEY`) or secret `google-api-key` | `POST /models/{model}:generateContent`, `GET /models` |
| `ollama` | `AGENT_ENV_OLLAMA_BASE_URL`, default `http://127.0.0.1:11434` | none | `POST /api/chat`, `GET /api/tags` |
| `openai-compatible` | required `base_url` per call, e.g. `https://openrouter.ai/api/v1` | optional `AGENT_ENV_OPENAI_COMPATIBLE_API_KEY` or secret `openai-compatible-api-key` | `POST /chat/completions`, `GET /models` |

### `ai_providers`

**R I** · Answers "which AI can I call from here?" without a network call: every provider, its base URL, whether a key is required and configured, and whether it came from an environment variable (named) or the secret store (named). Key values are never returned.

Args:
  - `base_url` (string): optional gateway root to display for the `openai-compatible` row.

Returns: `{default_provider, providers: [{provider, label, base_url, key_required, key_configured, key_source, key_variable, secret_name, docs, capabilities: {chat, streaming, embeddings}, embeddings_model, embeddings_model_variable}], hint, checked_at}`. `capabilities` states the truth per family: Anthropic has chat and streaming but no embeddings.

```json
{"default_provider":"ollama","providers":[{"provider":"openai","label":"OpenAI","base_url":"https://api.openai.com/v1","key_required":true,"key_configured":true,"key_source":"env","key_variable":"AGENT_ENV_OPENAI_API_KEY","secret_name":"openai-api-key","docs":"https://platform.openai.com/docs/api-reference/chat"}]}
```

### `ai_models`

**R O** · Asks one provider which model ids it currently offers, so a model is never guessed. Anthropic's list, Gemini's `generateContent` models only, Ollama's local tags, or `/models` for the OpenAI shape.

Args:
  - `provider` (`openai`, `anthropic`, `google`, `ollama`, `openai-compatible`): which API to ask.
  - `base_url` (string): root override; required for `openai-compatible`.
  - `limit` (number 1–200): how many ids to return. Default 50.

Returns: `{provider, count, truncated, models: [{id, name}], docs}`.

Errors: no key (names where to put one); the provider's status and message (401/403 key, 404 base URL, 429 quota); a base URL that is not http(s).

### `ai_chat`

**O** · One prompt or a short conversation to any provider, with the reply and its token usage. The request is stateless: send the history you want the model to see.

Args:
  - `provider`: optional only when `AGENT_ENV_AI_PROVIDER` names a default.
  - `model` (string): required; an id from `ai_models`.
  - `prompt` (string): one user message. Use `prompt` or `messages`.
  - `messages` (array of `{role: "system"|"user"|"assistant", content}`): a conversation, oldest first, up to 200 messages.
  - `system` (string): optional system prompt, placed before the conversation.
  - `temperature` (number 0–2), `max_tokens` (number, default `AGENT_ENV_AI_MAX_TOKENS`, 2048).
  - `base_url` (string): root override; required for `openai-compatible`.
  - `stream` (boolean, default false): use the provider's native stream — OpenAI/compatible SSE (`data:` + `[DONE]`), Anthropic SSE (`content_block_delta`, `message_delta`), Gemini `streamGenerateContent?alt=sse`, Ollama NDJSON — and emit each reply delta as a progress notification (progress = chunk number, message = the delta) while it arrives. The final result still carries the assembled reply.

Returns: `{provider, model, text, finish_reason, usage: {input, output, total}, latency_ms, chars, streamed, complete, chunks, hint?}`. With `stream: true` the text is joined from every delta; a stream that ends without its terminator (`[DONE]`, `message_stop`, `done: true`) returns the partial text with `complete: false` and a hint instead of pretending it is whole. An empty reply is returned as `text: ""` with a hint, not hidden.

Errors: no key; no provider and no default; neither `prompt` nor `messages`; 401/403 (key), 404 (model or base URL), 429 (rate limit or quota), a timeout; the provider's own message is included. None of these contain the key.

Cancellation: the HTTP request is aborted and the result is `cancelled: true`; the provider may still count tokens for a request it had received. See [Cancellation and progress](#cancellation-and-progress).

### `ai_embeddings`

**O** · Vectors for a list of texts, in the shape each provider really offers: OpenAI and OpenAI-compatible `POST /embeddings`, Gemini `:batchEmbedContents`, Ollama `POST /api/embed`. Anthropic has no embeddings endpoint and is refused explicitly, never redirected to another model: vectors from a different embedding space are not comparable.

Args:
  - `provider` (`openai`, `anthropic`, `google`, `ollama`, `openai-compatible`).
  - `texts` (string[]): 1–128 texts.
  - `model` (string): the embeddings model. Required unless a provider variable (`AGENT_ENV_OPENAI_EMBEDDINGS_MODEL`, `AGENT_ENV_GOOGLE_EMBEDDINGS_MODEL`, `AGENT_ENV_OLLAMA_EMBEDDINGS_MODEL`, `AGENT_ENV_OPENAI_COMPATIBLE_EMBEDDINGS_MODEL`) or `AGENT_ENV_AI_EMBEDDINGS_MODEL` names one. No default is guessed.
  - `base_url` (string): root override; required for `openai-compatible`.
  - `full` (boolean, default false): return every value of every vector.
  - `preview` (number 1–64, default 8): with `full: false`, how many values per vector to include.

Returns: `{provider, model, count, dimensions, vectors, preview, truncated, values_total, usage: {input, total}, latency_ms, hint?}`. By default each vector is cut to its first `preview` values, so a 1536-dimension batch does not flood the transcript; `dimensions` always states the real size and `hint` says how many numbers `full: true` would return.

Errors: `anthropic` (no embeddings API, no request sent); no model (names the variable to set); no key; a provider returning fewer vectors or mixed dimensions (refused); the provider's 401/403/404/429 with its message. Cancellation returns `{cancelled: true}`; embeddings may already have been computed and billed.

## AI assistance

Five calls that turn raw material into something an agent can act on: a long
text into a summary, a diff into a review, a change into a commit message, a
stack trace into a failure signal and a commit range into release notes. Each
runs **locally by default** — deterministic extraction, no key, no network — and
sends the same input to a model only when `provider` and `model` are named. The
console's **Assist** tab runs all five. Full guide: [AI assistance](assist.md).

### `ai_summarize`

**O** · Condense a text without losing its facts. Local mode selects the
highest-scoring sentences, keeps them in their original order and joins them, so
nothing is rewritten; model mode sends the text and returns the written summary.

| Argument | Type | Required | Default |
| --- | --- | --- | --- |
| `text` | string, ≤200000 | one of the two | |
| `path` | string, ≤500 | one of the two | |
| `max_points` | int 1–20 | no | `5` |
| `max_chars` | int 500–200000 | no | `20000` |
| `provider` / `model` / `base_url` | see [AI inference](#ai-inference) | no | local mode |

Returns `{mode, source: {kind: "text"|"file", path?}, stats: {chars, words,
 sentences, truncated, original_chars}, summary, points, keywords: [{term,
 count}], provider?, model?, usage?, latency_ms?, hint?}`. Local scoring sums the
frequency of a sentence's content words (English and Polish stopwords removed),
divides by the square root of its length and adds 2 for the first sentence and 1
for the second. `points` is empty in model mode when the reply was prose;
`summary` always holds the whole answer.

Errors: neither `text` nor `path`; both at once; an empty text; a workspace path
that escapes the root, is missing or is not a file; `provider` without `model`;
a model without a provider and no `AGENT_ENV_AI_PROVIDER`; the provider's own
401/404/429. A missing key never falls back to another provider, and the error
suggests the local mode.

### `diff_review`

**O** · Review the working tree, or the index with `staged: true`, before a
commit.

| Argument | Type | Required | Default |
| --- | --- | --- | --- |
| `cwd` | string, ≤500 | no | `"."` |
| `path` | string, ≤500 | no | whole tree |
| `staged` | boolean | no | `false` |
| `max_findings` | int 1–100 | no | `20` |
| `max_chars` | int 2000–200000 | no | `20000` |
| `provider` / `model` / `base_url` | see [AI inference](#ai-inference) | no | local mode |

Returns `{mode, root, stats: {files, additions, deletions, truncated,
 original_chars}, findings: [{severity, rule, file, line, detail}], counts:
 {high, medium, low}, summary, provider?, model?, usage?, latency_ms?,
 parsed?, review?, hint}`.

Local rules, first match on each added line: `merge-marker` (high),
`private-key` (high), `secret` (high: a key-like name assigned a quoted value of
8+ characters), `debug` (medium: `console.log`, `debugger`, `print`,
`fmt.Print`, `System.out.print`, `dbg!`), `skipped-test` (medium), `env-file`
(medium, once per file), `todo` (low), and `wide-change` (low, more than 400
changed lines). `line` is the line in the new file and `detail` the added line,
cut to 160 characters.

A clean tree is a success with no findings and a summary saying so. In model mode
the prompt asks for `{summary, findings}`; a reply that is not that JSON comes
back as `review` with `parsed: false` and an empty `findings` list instead of
being dropped.

The rules are patterns, not judgement: they find leftovers, and they cannot tell
whether a change is correct. Run the tests.

Errors: no `git`, not a repository, a path outside the workspace, a provider
without a model, a provider that refuses the key.

### `commit_message`

**O** · The commit message for what changed — a proposal, never a commit.

| Argument | Type | Required | Default |
| --- | --- | --- | --- |
| `cwd` | string, ≤500 | no | `"."` |
| `path` | string, ≤500 | no | whole tree |
| `staged` | boolean | no | `false` |
| `max_length` | int 20–200 | no | `72` |
| `provider` / `model` / `base_url` | see [AI inference](#ai-inference) | no | local mode |

Returns `{mode, root, type, subject, body, files: [{path, additions, deletions}],
 stats, provider?, model?, usage?, latency_ms?, hint}`.

The local type comes from the paths: every workflow → `ci`; every manifest →
`build`; every test → `test`; every Markdown/README/CHANGELOG/LICENSE → `docs`;
a removal-only change → `chore`; deletions more than twice the additions →
`refactor`; anything else → `feat`. The subject names the file when one changed
or the file count and their common top-level folder when several did, cut at a
word boundary to `max_length`; the body lists each path with `(+added/-removed)`
up to 20 and states the totals.

Nothing is staged, committed, pushed or written. The local mode knows what
changed and where, not why: read the subject before using it. In model mode the
first line of the reply is the subject and the rest the body.

Errors: nothing changed for this scope (says to make a change or pass
`staged: true`), no `git`, not a repository, a path outside the workspace, a
provider without a model, a provider that refuses the key.

### `explain_error`

**O** · Read a stack trace, build log or test output and extract the failure:
the error type and message, the frames that resolve to real files, the command,
the exit code and a ranked list of likely causes.

| Argument | Type | Required | Default |
| --- | --- | --- | --- |
| `text` | string, ≤200000 | one of the two | |
| `path` | string, ≤500 | one of the two | |
| `cwd` | string, ≤500 | no | `"."` (resolves relative frames) |
| `max_frames` | int 1–50 | no | `8` |
| `max_chars` | int 500–200000 | no | `40000` |
| `provider` / `model` / `base_url` | see [AI inference](#ai-inference) | no | local mode |

Returns `{mode, source, stats: {chars, lines, truncated, original_chars},
 signal: {error, errors, command, exit_code, frames, code_frames}, causes,
 clean, summary, explanation?, next_step?, parsed?, provider?, model?, usage?,
 latency_ms?, hint}`.

`signal.error` is the first error line the log states — `TypeError: …`,
`AssertionError: …`, `error TS2345: …`, `error[E0382]: …`, a Python exception or
`npm ERR! code …` — and `signal.errors` keeps up to five in the order they
appeared. `signal.frames` holds every `at … (file:line:column)`, `File "…", line
N`, `file:line:column - error TS…` and vitest `❯ file:line:column` line, each
with `exists` (was the path found on disk?), `in_workspace`, `in_repo` and
`internal` (`node:`, `internal/`, `node_modules/`). `code_frames` keeps the
resolved frames inside the workspace, in stack order — those are the clickable
ones. `signal.command` is the command the log shows (`> npm test`, `$ …`, a CI
`Run …` step) and `signal.exit_code` the status when one is stated.

`causes` matches patterns in the text, most specific first, and each entry
carries `rule`, `confidence` (`high`/`medium`), the lines that matched as
`evidence` and a `next` step: `module-not-found`, `type-error`, `assertion`,
`network`, `permission`, `missing-file`, `syntax`, `address-in-use`,
`undefined-access`, `out-of-memory` and, only when nothing more specific matched,
`exit-code`. Up to five are returned.

A log with no error is a success: `clean: true`, `signal.error: null`, no causes
and a summary saying so. Model mode sends that extracted signal (not the whole
log) and returns `explanation` and `next_step` as separate fields, with `parsed:
false` when the reply was prose.

Errors: neither `text` nor `path`, both at once, an empty log, a path outside
the workspace or missing, a folder outside the workspace, a provider without a
model, a provider that refuses the key.

### `changelog_draft`

**O** · Release notes from git history: breaking changes first, then features,
fixes, performance, refactoring, documentation, tests, chores and everything
that is not a conventional commit.

| Argument | Type | Required | Default |
| --- | --- | --- | --- |
| `cwd` | string, ≤500 | no | `"."` |
| `from` | string, ≤200 | no | the last tag, else recent commits |
| `to` | string, ≤200 | no | `"HEAD"` |
| `path` | string, ≤500 | no | whole history (a git pathspec) |
| `limit` | int 1–1000 | no | `200` (only without a tag) |
| `provider` / `model` / `base_url` | see [AI inference](#ai-inference) | no | local mode |

Returns `{mode, root, range: {from, to, kind: "explicit"|"tag"|"recent"},
 counts: {commits, breaking, conventional}, breaking, sections: [{type, title,
 entries}], summary, stats: {commits, limit, truncated}, markdown,
 local_markdown?, provider?, model?, usage?, latency_ms?, hint}`.

Each entry has `hash`, `short`, `author`, `date`, `subject`, `description`
(without the prefix), `type`, `scope` (from `type(scope):`) and `breaking`,
which is set by a `!` after the scope or a `BREAKING CHANGE:` paragraph, whose
text is kept as `breakNote`. Types map to sections in this order: `feat`, `fix`,
`perf`, `refactor`, `docs`, `test`, `chore`, and `other`; `build`, `ci`, `style`
and `revert` fold into `chore`. The default range is the last tag..`to`, falling
back to the newest `limit` commits when the repository has no tag.

`markdown` is the rendered note (`## Breaking changes`, `### Features`, … with
`- **scope:** text (\`hash\`)` and a range footer). An empty range is a success
with zero commits and a note saying so; a repository with no commits yet is the
same, and staged changes are not history. Model mode keeps `sections`,
`breaking` and the order exactly as git produced them and returns the reworded
`markdown`, with the untouched version in `local_markdown`.

Read-only: nothing is tagged, committed or written, and no file is created.

Errors: no `git`, not a repository, a folder or path outside the workspace, a
`from` or `to` that is not a revision, a provider without a model, a provider
that refuses the key.

## Environment

### `env_overview`

No arguments. One call to orient a session:

```json
{
  "roots": {"home": "...", "memory": "...", "skills": "...", "sandbox": "...", "workspace": "...", "tasks": "..."},
  "memory": {"count": 12, "recent": [{"key": "project/stack", "tags": ["project"], "author": "planner", "authors": ["planner", "reviewer"], "updatedAt": "..."}], "shared": "..."},
  "skills": {"count": 3, "names": ["release-checklist"], "shared": "..."},
  "workspace": {"top_level": ["src/", "package.json"], "truncated": false},
  "sandbox": {"files": 4, "size": "1.2 MB"},
  "traces": {"events": 214, "sessions": 3, "errors": 2, "lastAt": "2026-01-02T09:30:00.000Z"},
  "handovers": {"count": 2, "latest": [{"id": "s_mx6inl_9a1b2c", "sessionId": "s_mx6inl_9a1b2c", "title": "Dashboard and tokens", "updatedAt": "..."}]},
  "tasks": {"counts": {"total": 3, "todo": 1, "doing": 1, "done": 1, "dropped": 0, "open": 2}, "open": [{"id": "t_mx7dvbb3f0a74d", "title": "Add the retry", "status": "doing", "agent": "planner"}], "hint": "..."},
  "apps": {"count": 1, "running": 1, "docker": {"command": "docker", "available": true, "version": "27.4.0"}, "hosted": [{"name": "preview", "status": "running", "url": "http://127.0.0.1:49153"}]},
  "capabilities": {"platform": {"os": "linux", "arch": "x64", "node": "v22.11.0"}, "browser": {"available": true, "command": "/usr/bin/chromium", "version": "Chromium 131.0.6778.85"}, "docker": {"available": true, "serverVersion": "27.4.0"}, "shell": "bash", "required_tools": ["node"]},
  "limits": {"shell": "bash", "command_timeout_ms": 30000, "max_output_chars": 20000, "unsafe_commands_allowed": false, "trace_retention": 5000, "agent_label": "local", "dashboard": "agent-env-mcp --ui (default http://127.0.0.1:4319)"},
  "tools": {"exposed": 88, "total": 88, "groups": ["memory", "..."], "hidden_groups": [], "hint": "AGENT_ENV_TOOL_GROUPS narrows the manifest; a tool that is not listed here is not registered at all."},
  "tool_groups": [{"group": "memory", "tools": ["memory_set", "..."]}]
}
```

### `env_check`

Prove what this machine can run. R: yes · D: no · I: yes · O: yes

| Argument | Type | Required | Default |
| --- | --- | --- | --- |
| `require` | string[] ≤30, each ≤80 | no | `AGENT_ENV_REQUIRED_TOOLS` (`node` unless set) |

Runs each tool with its version flag (about a second) and returns:

```json
{
  "ok": true,
  "platform": {"os": "linux", "arch": "x64", "node": "v22.11.0", "shell": "bash"},
  "required": ["node"],
  "missing_required": [],
  "browser": {"available": true, "command": "/usr/bin/chromium", "version": "Chromium 131.0.6778.85"},
  "docker": {"available": true, "clientVersion": "27.4.0", "serverVersion": "27.4.0", "error": null, "hint": null, "command": "docker"},
  "tools": [{"name": "node", "group": "runtime", "available": true, "version": "v22.11.0", "required": true, "hint": null}],
  "missing": ["go", "ruby"],
  "install_hints": [{"tool": "go", "hint": "Install Go: https://go.dev/dl/"}],
  "checked_at": "2026-01-02T09:30:00.000Z"
}
```

- Probes Node, npm, npx, Bun, pnpm, Yarn, Git, bash, curl, wget, Docker, Podman, Python, pip, Go, Cargo, Rust, Java, Ruby, PHP, .NET, make, gcc, ffmpeg, and the browser.
- A `require` name outside the catalogue is probed too (`<name> --version`), so a project-specific tool can be checked with one call.
- `ok` is true when every required tool is available. Missing optional tools are listed with an install hint but do not fail the call.
- The same report is printed by `agent-env-mcp --check` (add `--json` for scripting).

## Tasks (shared plan)

One list for every agent. A session writes the plan down so the next context window, or another agent, can pick the work up without replaying the conversation. It is a single JSON file (`AGENT_ENV_TASKS_FILE`, default `$AGENT_ENV_HOME/tasks.json`), written under a lock so two sessions cannot lose a task, and the console's **Tasks** tab is the same list.

Statuses: `todo`, `doing`, `done`, `dropped`. `open` means todo plus doing — the number to drive to zero before stopping.

### `task_add`

R: no · D: no · I: no · O: no

| Argument | Type | Required | Default |
| --- | --- | --- | --- |
| `title` | string, 1–300 | yes | |
| `note` | string ≤4000 | no | empty |
| `status` | `todo` \| `doing` \| `done` \| `dropped` | no | `todo` |

Returns `{status: "created", task, counts}` where `task` is `{id, title, status, note, agent, createdAt, updatedAt, lease}` (`lease` is null until somebody claims it) and `counts` is `{total, todo, doing, done, dropped, open}`. The id is stable for the life of the task.

### `task_update`

R: no · D: no · I: yes · O: no

| Argument | Type | Required | Default |
| --- | --- | --- | --- |
| `id` | string, 1–120 | yes | |
| `status` | `todo` \| `doing` \| `done` \| `dropped` | no | unchanged |
| `title` | string, 1–300 | no | unchanged |
| `note` | string ≤4000 | no | unchanged (`""` clears it) |

Returns `{status: "updated", task, changed, counts}`. `changed` names the fields that actually moved. A miss lists the ids that exist, so a retry needs no search.

### `task_list`

R: yes · D: no · I: yes · O: no

| Argument | Type | Required | Default |
| --- | --- | --- | --- |
| `status` | `todo` \| `doing` \| `done` \| `dropped` | no | all |
| `query` | string ≤200 | no | |
| `agent` | string ≤120 | no | |
| `limit` | int 1–500 | no | `100` |

Returns `{count, total, counts, tasks}`, oldest first. Each task carries `lease: {owner, expiresAt, active, secondsLeft} | null`, so who is on what is visible without a second call. Start a resumed session here, next to `handover_list`.

### `task_claim`

R: no · D: no · I: no · O: no

| Argument | Type | Required | Default |
| --- | --- | --- | --- |
| `id` | string, 1–120 | yes | |
| `ttl_minutes` | number, 0.01–1440 | no | `30` |

Returns `{status: "claimed" | "renewed" | "took-over", id, task, lease, previous_owner?, counts}`. `lease` is the same view `task_list` returns: `{owner, expiresAt, secondsLeft, active, expired}`.

A claim never breaks a live lease held by another agent: it fails with the holder and the expiry and writes nothing. Claiming a task you already hold renews it — `claimedAt` stays, `expiresAt` moves out — which is how a long job keeps its place without asking for hours up front. Claiming an expired lease takes it over and reports `previous_owner`. Expiry is checked when a claim or a list reads the file; no timer runs. The model, examples and limits: [Coordination](coordination.md#the-lease).

### `task_release`

R: no · D: no · I: yes · O: no

| Argument | Type | Required | Default |
| --- | --- | --- | --- |
| `id` | string, 1–120 | yes | |

Returns `{released, id, task, counts}`. The holder frees the task and a `doing` task goes back to `todo`; releasing what nobody holds returns `released: false`, so a retry is safe. A non-holder cannot release a live lease, and nobody has to — it expires.

### `task_remove`

R: no · D: yes · I: yes · O: no

| Argument | Type | Required | Default |
| --- | --- | --- | --- |
| `id` | string, 1–120 | yes | |

Returns `{removed: true, id, title, counts}`. Prefer `status: "dropped"` when the reason is worth keeping; remove for a duplicate or a mistake.

The console moves a task with `POST /api/tasks/{id}`, adds one with `POST /api/tasks` and removes one with `DELETE /api/tasks/{id}`, all with an `admin` token — an agent token can read the plan (`memory:read`) but not rewrite it from the browser.

## Inbox (coordination)

Messages between agent labels: one file (`AGENT_ENV_INBOX_FILE`, default `$AGENT_ENV_HOME/inbox.json`), written under the same lock as the plan. A label reads only its own mail. Model and limits: [Coordination](coordination.md#the-inbox).

### `agent_inbox`

R: no · D: no · I: no · O: no

| Argument | Type | Required | Default |
| --- | --- | --- | --- |
| `action` | `send` \| `list` \| `read` | yes | |
| `to` | string, 1–120 (send) | for `send` | |
| `subject` | string, 1–200 (send) | for `send` | |
| `body` | string ≤4000 (send) | for `send` | |
| `status` | `unread` \| `read` \| `all` (list) | no | `all` |
| `as` | string, 1–120 (list) | no | your label; another label is refused |
| `limit` | int 1–100 (list) | no | `20` |
| `offset` | int ≥0 (list) | no | `0` |
| `id` | string, 1–120 (read) | for `read` | |

Returns `{sent: true, message}` for `send`, `{for, status, total, unread, count, messages}` for `list` (newest first) and `{message, already_read}` for `read`.

Isolation: `list` returns only messages addressed to the caller's label, `read` refuses an id addressed to somebody else ("not addressed to"), and `as` naming another agent is refused. A sender cannot read its own message back through the inbox. The newest 500 messages are kept; older ones are dropped. There is no push, no thread and no delivery callback — the other agent sees the message on its next call.

## Secrets

API keys the agent can use but never see. Values are encrypted at rest and replaced with `«redacted:name»` wherever they would otherwise surface; `http_request` is the way to spend one. Details and limits: [Security](security.md#secrets-and-authenticated-requests) (in the package: `docs/security.md`).

### `secret_set`

R: no · D: no · I: no · O: no

| Argument | Type | Required | Default |
| --- | --- | --- | --- |
| `name` | string 1–64, lowercase identifier | yes | |
| `value` | string 8–20000 | yes | |
| `description` | string ≤500 | no | empty |
| `overwrite` | boolean | no | `false` |

Returns `{status: "created" | "updated", name, length, description, createdAt, updatedAt, keySource}` — no value, ever. Replacing an existing name without `overwrite: true` fails and reports the stored length and update time, so an overwrite cannot happen by accident.

A value shorter than 8 characters is refused with an error naming the minimum. The store and the redaction filter share one constant, so every stored value is one the filter replaces; a store written before this rule keeps its short values usable and redacted, but a new one has to meet it.

The published JSON Schema says `minLength: 1` for `value`. That is deliberate and it is not the rule: the schema describes what the transport carries, while the 8-character floor belongs to the store, the only writer. A client that pre-validates against `minLength` therefore does not get a value past the store — it gets the sentence above, from `secret_set`, instead of a protocol error, which keeps the error readable and keeps one place (the store) that can decide.

Names are `a-z`, `0-9`, `.`, `-` and `_`, up to 64 characters, e.g. `github-token`, `stripe.test_key`. The file is written under a lock, so two agents storing at once both land.

### `secret_list`

R: yes · D: no · I: yes · O: no

| Argument | Type | Required | Default |
| --- | --- | --- | --- |
| `query` | string ≤200 | no | |

Returns `{count, total, file, keySource, mode, secrets: [{name, description, length, author, createdAt, updatedAt}]}`. `mode` is the file mode (`600`). There is no way to read a value through this tool.

### `secret_remove`

R: no · D: yes · I: yes · O: no

| Argument | Type | Required | Default |
| --- | --- | --- | --- |
| `name` | string 1–64 | yes | |

Returns `{removed: true, name, description, length}`. The file is rewritten, the key stays, and the redaction filter forgets the value immediately. An unknown name lists what is stored.

### Storage and encryption

- File: `AGENT_ENV_SECRETS_FILE`, default `$AGENT_ENV_HOME/secrets.json`, mode `0600`; the directory is set to `0700`.
- Cipher: AES-256-GCM, random 96-bit IV per record, auth tag stored beside the ciphertext, AAD `agent-env/secrets/v1`.
- Key: `AGENT_ENV_SECRET_KEY` when set, otherwise a generated `<secrets file>.key` (mode `0600`) created once. The key is never written into the store, so a copy of the store alone reveals nothing.
- The key derivation is `scrypt(keyMaterial, "agent-env/secrets/v1", 32)`.
- Losing the key means the values are gone; there is no recovery path and no backdoor.
- Minimum value length: 8 characters (`MIN_SECRET_LENGTH`, shared with the filter).
