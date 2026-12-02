# Configuration

Everything is an environment variable. Nothing else is read: no config file, no flags, no defaults file in the repository.

## Variables

| Variable | Default | Range | Meaning |
| --- | --- | --- | --- |
| `AGENT_ENV_HOME` | `./.agent-env` | path | Root for everything the server owns. The three directories below default to children of it. |
| `AGENT_ENV_MEMORY_DIR` | `$AGENT_ENV_HOME/memory` | path | Where memory notes live (one JSON file per key). |
| `AGENT_ENV_SKILLS_DIR` | `$AGENT_ENV_HOME/skills` | path | Where skills live (one folder per skill). |
| `AGENT_ENV_SANDBOX_DIR` | `$AGENT_ENV_HOME/sandbox` | path | Scratch space and the default `cwd` for `sandbox_exec`. |
| `AGENT_ENV_WORKSPACE_DIR` | current directory | path | The project the `fs_*` tools work on. |
| `AGENT_ENV_SHELL` | `bash`, `powershell.exe` on Windows | executable | Shell used by `sandbox_exec`. |
| `AGENT_ENV_COMMAND_TIMEOUT_MS` | `30000` | 1000–300000 | Default timeout for a command. A tool call may ask for less, never more than 300000. |
| `AGENT_ENV_MAX_OUTPUT_CHARS` | `20000` | 2000–200000 | Cap on text returned by a single tool result. Longer output keeps its head and tail and says how much was cut. |
| `AGENT_ENV_ALLOW_UNSAFE_COMMANDS` | unset | `1`/`true`/`yes`/`on` | Lifts the destructive-command guard. Leave it unset. |

Relative paths are resolved against the server's working directory, which is the host's project directory. `--print-config` prints every value after resolution:

```sh
AGENT_ENV_HOME=~/agent-env node dist/index.js --print-config
```

```json
{
  "name": "agent-env",
  "version": "0.1.0",
  "home": "/home/you/agent-env",
  "memoryDir": "/home/you/agent-env/memory",
  "skillsDir": "/home/you/agent-env/skills",
  "sandboxDir": "/home/you/agent-env/sandbox",
  "workspaceDir": "/home/you/project",
  "shell": "bash",
  "commandTimeoutMs": 30000,
  "maxTimeoutMs": 300000,
  "maxOutputChars": 20000,
  "allowUnsafeCommands": false
}
```

## Layout on disk

```
$AGENT_ENV_HOME/
  memory/
    project-stack.json           # {"key","value","tags","createdAt","updatedAt"}
    user-preferences.json
  skills/
    release-checklist/
      SKILL.md                   # YAML frontmatter + instructions
      templates/release-notes.md # optional extra files (skill_create "files")
  sandbox/
    .tmp/                        # TMPDIR for commands
    build/                       # whatever the agent put here
```

`$AGENT_ENV_WORKSPACE_DIR` is your code, untouched otherwise. The sandbox never writes into the workspace unless a command asks it to with an explicit path.

### Memory file format

```json
{
  "key": "project/stack",
  "value": "Bun + Vite + Hono; tests with vitest.",
  "tags": ["project"],
  "createdAt": "2026-01-01T10:00:00.000Z",
  "updatedAt": "2026-01-02T09:30:00.000Z"
}
```

The file name is the key, slugged (lowercase, `[a-z0-9._-]`, everything else `-`). A key that would collide with a different key on disk gets a short hash suffix, so `Project/Stack` and `project-stack` can coexist.

### Skill folder format

```markdown
---
name: release-checklist
description: How to cut and verify a release of this project.
updated: 2026-01-01T00:00:00.000Z
---

# Release checklist

1. Run `npm run typecheck` and `npm test`.
2. Bump the version, write the changelog entry.
3. Tag and push; confirm CI is green.
```

Extra files passed to `skill_create` are written next to `SKILL.md` and listed by `skill_read`.

## Common setups

### One memory, many projects

Keep `AGENT_ENV_HOME` at a fixed path and change only the workspace:

```json
{
  "mcpServers": {
    "agent-env": {
      "command": "node",
      "args": ["/opt/agent-env-mcp-server/dist/index.js"],
      "env": {
        "AGENT_ENV_HOME": "/home/you/agent-data",
        "AGENT_ENV_WORKSPACE_DIR": "/home/you/project-a"
      }
    }
  }
}
```

Register the server once per project, all pointing at the same `AGENT_ENV_HOME`. Notes then carry over between projects; use tags (`["project-a"]`) to keep them apart.

### Per-project isolation

Point `AGENT_ENV_HOME` inside the project (`.agent-env`), and add `.agent-env` to `.gitignore`. Each checkout gets its own memory, skills and sandbox.

### Read-only exploration

Point `AGENT_ENV_WORKSPACE_DIR` at a directory you do not mind changing and leave the workspace out of the host config: `fs_*` still works, but its root is the sandbox. Or give the workspace a read-only filesystem mount — the tools surface `EACCES` as a clear error.

### Slow or large builds

```json
"env": { "AGENT_ENV_COMMAND_TIMEOUT_MS": "180000", "AGENT_ENV_MAX_OUTPUT_CHARS": "60000" }
```

The per-call `timeout_ms` argument still wins when it is smaller. For anything longer than five minutes, start it in the background inside the sandbox and poll.

## Multiple instances

Nothing is locked or shared through a daemon: each session is an independent process reading and writing the same folders. Two agents writing the same memory key at the same instant resolve last-writer-wins; each write is atomic, so a file is never half-written. Use distinct keys or namespaces when several agents work at once.
