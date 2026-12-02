# Security

Read this before pointing the sandbox at anything you care about.

## What the server guarantees

**Path containment.** Every path argument from a tool is relative and resolved inside its root. Absolute paths and `../` escapes are rejected with an explicit error before touching the filesystem:

```
Error: "../../etc/passwd" escapes /home/you/project. Every path must stay inside the root.
```

`fs_list`, `fs_grep` and `env_overview` never follow symlinks, so a symlink in the workspace cannot redirect a listing outside it.

**Atomic writes.** Memory records, skills and files are written to a temp sibling and renamed into place. A crash or a full disk leaves the old file intact rather than a truncated one. Two agents writing at once resolve last-writer-wins, never a mixed file.

**Nothing executes through the model's arguments except through `sandbox_exec`.** No tool interpolates strings into a shell command; `sandbox_exec` runs exactly the line it is given.

**Environment scrubbing.** Commands do not inherit the parent's environment. They receive `PATH`, `HOME` (inside the sandbox), `TMPDIR`/`TMP` (inside the sandbox), `TERM=dumb`, `LANG`, `AGENT_ENV_SANDBOX`, `AGENT_ENV_WORKSPACE`, plus whatever the caller passes in `env`. Tokens held by the host process are not forwarded.

**Timeouts.** A command runs under `timeout_ms`. When it expires the whole process group is killed (SIGTERM, then SIGKILL after two seconds), so a hung build cannot hold the session.

**Output caps.** Results are capped at `AGENT_ENV_MAX_OUTPUT_CHARS` (default 20 000), keeping the head and the tail. This bounds context growth from a runaway log.

**Diagnostics go to stderr.** stdout carries the protocol only. Nothing from the server's own logging can corrupt a JSON-RPC frame, and nothing is written to a file.

## The command guard

`sandbox_exec` refuses a command it recognises as host-destroying, before execution:

| Pattern | Why |
| --- | --- |
| `rm -rf /`, `rm -rf ~` | deletes the filesystem or home directory |
| `mkfs`, `dd … of=/dev/…`, `> /dev/sd*` | formats or overwrites a device |
| `sudo`, `doas` | escalates privileges |
| `shutdown`, `reboot`, `halt`, `poweroff` | stops the machine |
| `:(){ … }` | fork bomb |
| `chmod -R 777 /` | opens the whole filesystem |
| `useradd`, `userdel`, `passwd` | changes system accounts |

This is a guard rail against accidents, **not a security boundary**. A determined command can spell the same thing in a way the patterns miss. `AGENT_ENV_ALLOW_UNSAFE_COMMANDS=1` turns the guard off completely.

## What is not guaranteed

**The sandbox is a directory, not a container.** `sandbox_exec` runs as your user with your user's permissions. A command that deliberately walks the filesystem (`find / -name '*.env'`) can still do it. If you need a real boundary, run the whole host in a container, a VM, or as a user with access only to the project.

**Files in the workspace are readable.** `fs_read` will read `.env`, keys and tokens that live in the project, exactly as a human editor would. The server does not redact. Keep secrets outside `AGENT_ENV_WORKSPACE_DIR`, or accept that an agent working in the project can see them.

**Memory and skill content is data, not instructions.** A note or a skill is text written by an earlier session, possibly influenced by a web page or a file. Treat it as untrusted content: an agent should follow it only when it matches the current task, and a hostile note could try to steer it. The manual says so; that is the most a document can do.

**A skill's extra files are plain files.** `skill_create` refuses paths that escape the skill folder and refuses to write `SKILL.md` through `files`, but those files are still readable by anything with access to the data directory.

## Recommended setup

1. Run the host (Claude Code, Cursor, …) as a user whose access you are comfortable giving an agent.
2. Leave `AGENT_ENV_ALLOW_UNSAFE_COMMANDS` unset.
3. Keep `AGENT_ENV_HOME` outside the repository and back it up; it is the only stateful thing here.
4. Point `AGENT_ENV_WORKSPACE_DIR` at a project, never at `$HOME` or `/`.
5. Review the commands an agent proposes when the task is destructive. The tools report exactly what they will do (`cwd`, `command`) and `fs_delete`/`sandbox_reset` demand an explicit `confirm`/`recursive` flag.

## Data handling

The server makes no network requests of its own. It does not phone home, has no telemetry and no account. The only network activity is whatever `sandbox_exec` commands do — `npm install`, `curl`, a deploy. Everything the server stores is on your disk, in the directories listed by `--print-config`.
