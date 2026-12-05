# Long-running processes

`sandbox_exec` runs one command and waits for it. A dev server, a watch build or
a database has to keep running after the call that started it, and its output has
to be readable later — that is what the `proc_*` tools are for.

| Tool | Answers |
| --- | --- |
| `proc_start` | start a program in the background; returns its id, pid and start time |
| `proc_list` | what is running, what already ended, with exit code and uptime |
| `proc_logs` | stdout and stderr from an offset, so repeated calls append instead of repeating |
| `proc_stop` | SIGTERM to the process group, then SIGKILL after 3 seconds; idempotent |

## `proc_start`

argv only — there is no shell. `npm run dev` is
`{"argv": ["npm", "run", "dev"]}`; nothing is quoted, expanded or interpreted,
so a `|`, a `>` or a `*` is passed to the program as an ordinary argument.

```json
{"argv": ["npm", "run", "dev"], "cwd": "webapp", "name": "dev server"}
```

```json
{"id":"proc_mb3k91_1e4f","name":"dev server","command":"npm run dev",
 "argv":["npm","run","dev"],"cwd":"/work/app/webapp","pid":48213,
 "state":"running","startedAt":"2026-12-05T12:31:04.221Z",
 "durationMs":12,"uptimeMs":12,"exitCode":null,"signal":null,
 "hint":"proc_logs {id} reads its output; proc_stop {id} ends it."}
```

- `cwd` is resolved inside `AGENT_ENV_WORKSPACE_DIR`; `..` and absolute paths
  are refused before anything is spawned.
- The child gets the same reduced environment `sandbox_exec` uses: `PATH`,
  `HOME` (inside the sandbox), `TMPDIR`, `TERM`, `LANG` and `AGENT_ENV_*`.
  Host tokens are not forwarded.
- The destructive-command guard still applies: `["rm", "-rf", "/"]` is refused
  unless `AGENT_ENV_ALLOW_UNSAFE_COMMANDS=1`.
- `state` is `running` once the process is spawned, so a missing program is an
  error from this call ("The program … was not found on PATH"), not a record you
  have to poll.

## `proc_list`

```json
{"count":1,"running":1,
 "processes":[{"id":"proc_mb3k91_1e4f","name":"dev server","pid":48213,
   "state":"running","uptimeMs":18422,"exitCode":null}],
 "limits":{"max_processes":8,"log_chars":200000,"retained_records":32}}
```

- `state` is `running`, `exited` (the program finished on its own) or `killed`
  (this server stopped it, with `proc_stop` or on shutdown).
- `uptimeMs` is set while it runs and `null` afterwards; `durationMs` is always
  the time from start to now or to the end.
- An ended record keeps its logs until 32 newer ended records push it out.

## `proc_logs`

One cursor covers both streams, in arrival order. Pass `nextOffset` back as
`offset` and you get only what was written since.

```json
{"id":"proc_mb3k91_1e4f","offset":0,"nextOffset":0,"stdout":"","stderr":""}
```

```json
{"id":"proc_mb3k91_1e4f","state":"running","offset":0,"nextOffset":61,
 "stdout":"\n> webapp@0.1.0 dev\n> vite --port 5273\n\n  VITE v8.3.0  ready in 214 ms\n",
 "stderr":"","dropped":0,"truncated":false,"totalChars":61,"retainedChars":61}
```

```json
{"offset":61,"nextOffset":61,"stdout":"","stderr":"","truncated":false,
 "hint":"Nothing new yet; call again after the process writes something."}
```

- `dropped` is not "there is more": it is what the ring had already discarded
  before `offset`. The text is gone, not hidden. The ring keeps
  `AGENT_ENV_PROCESS_LOG_CHARS` characters per process (200 000 by default), and
  a single write larger than the whole ring keeps its tail.
- `truncated: true` means the delta itself was cut at `limit_chars` and more is
  waiting at `nextOffset`; call again with it.
- Logs stay readable after the process ends, until the record is pruned.
- Both streams are returned every call; there is no filter, and `stderr` is
  where a program writes its failures even when it exits 0.

## `proc_stop`

```json
{"stopped":true,"already_stopped":false,"signal":"SIGTERM",
 "process":{"id":"proc_mb3k91_1e4f","state":"killed","exitCode":0,
   "signal":null,"durationMs":19204}}
```

- SIGTERM goes to the whole process group, so a shell script's `npm` and its
  `vite` child both get it. If anything is still alive after 3 seconds, SIGKILL
  follows and `signal` reports `SIGKILL`.
- `state: "killed"` means this server ended it; `exitCode` is whatever the
  program exited with (0 for a clean SIGTERM handler).
- Stopping a process that already ended is not an error: `already_stopped:
  true`, with the final record, and its logs are still there. The call is
  idempotent, so a retry after a dropped connection is safe.

## Limits, lifecycle and errors

| Limit | Default | Variable |
| --- | --- | --- |
| Processes alive at once | 8 | `AGENT_ENV_MAX_PROCESSES` (1–64) |
| Log characters kept per process | 200 000 | `AGENT_ENV_PROCESS_LOG_CHARS` (10 000–5 000 000) |
| Characters in one `proc_logs` call | `limit_chars`, default 20 000 | request |
| Ended records kept | 32 | fixed |
| Grace between SIGTERM and SIGKILL | 3 s | fixed |

A start past the parallel limit fails with the running ids named:

```
Error: Refusing to start another process: AGENT_ENV_MAX_PROCESSES is 1 and 1 are running (proc_mb3k91_1e4f dev server). Stop one with proc_stop first.
```

Other errors: an empty `argv`, a program that is not on `PATH`, a `cwd` outside
the workspace or a folder that does not exist, an unknown process id (the
message lists the ids that do exist), and an id prefix that matches more than
one process.

**The registry is memory, not a file.** It lives in the MCP server process, so:

- a process a session started is visible to that session, not to a second
  server pointed at the same `AGENT_ENV_HOME`;
- when the server shuts down — SIGINT, SIGTERM, or the host closing the pipe —
  it sends SIGTERM to every running process and SIGKILL to whatever is left, so
  a dev server cannot outlive the session that can still read its output;
- there is no dashboard tab and no `processes.json`: a pid file that goes stale
  after a crash is worse than a registry that cannot go stale at all.

Background processes have no timeout. A command that hangs is stopped with
`proc_stop`, which is why the tool exists; `sandbox_exec` keeps the timeout for
commands that are supposed to finish.

## What the tests prove

`npm test` starts a Node script that prints a line and then ticks every
120 ms, and checks the whole lifecycle against it: `proc_start` returns an id
and a pid, `proc_list` shows it running with an uptime, the first `proc_logs`
returns the first line, a second `proc_logs` at that `nextOffset` returns only
the new ticks, `proc_stop` reports `killed` with exit code 0, `proc_list` shows
it ended with `uptimeMs: null`, the logs are still readable afterwards, a second
`proc_stop` is idempotent, an unknown id is an error that lists the known ones,
a program that exits by itself is reported as `exited` with code 0, a `cwd`
outside the workspace is refused before spawning, and a server started with
`AGENT_ENV_MAX_PROCESSES=1` refuses the second process with the setting named.
It also proves the buffer bounds and the shutdown: a server started with
`AGENT_ENV_PROCESS_LOG_CHARS=10000` keeps only the tail of a 30 000-character
write and reports the dropped characters, `limit_chars` cuts a delta and points
at the offset of the rest, and a process left running when its server closes is
gone within ten seconds.
