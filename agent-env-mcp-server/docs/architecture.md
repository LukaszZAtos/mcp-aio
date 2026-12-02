# Architecture

## Shape

One Node process. It speaks MCP over stdio (JSON-RPC on stdin/stdout, diagnostics on stderr) and owns no daemon, no database and no network client. State lives in four directories.

```
src/
  index.ts          entry point: arg handling, stores, server wiring, stdio transport, signals
  config.ts         every root and limit, resolved from the environment once at boot
  manual.ts         the manual text (served as a resource) and its short initialize summary
  resources.ts      agentenv:// manual, memory/{key}, skills/{name}
  prompts.ts        the briefing prompt
  hostconfig.ts     --print-host-config snippets per host
  store/
    memory.ts       MemoryStore: one JSON file per key, search, slug collision handling
    skills.ts       SkillStore: one folder per skill, frontmatter parsing, extra files
  tools/
    memory.ts       memory_set/get/search/list/delete
    skills.ts       skill_create/list/read/delete
    workspace.ts    fs_list/read/write/edit/grep/delete
    sandbox.ts      sandbox_exec/info/reset
    env.ts          env_overview
  lib/
    fsx.ts          resolveInside, atomic write, walk, slugify
    exec.ts         spawn with timeout, process-group kill, output caps
    guard.ts        destructive-command patterns
    result.ts       ok/okJson/fail, output capping
scripts/smoke.mjs   spawns the built server and checks every group end to end
```

## Request flow

```
host ──stdio──▶ McpServer (SDK)
                  │  tools/call
                  ▼
             registerTool handler
                  │  Zod validates the arguments (SDK side)
                  ▼
        resolveInside(root, path)        ← path guard, once per path argument
                  ▼
        store / fsx / exec               ← plain node:fs and node:child_process
                  ▼
        { content: [{ type: 'text' }] }  ← JSON or numbered text, capped
                  ▲
host ◀──stdio──────┘
```

Nothing is cached between calls. Every read hits the filesystem, so a note written by another session or by hand with `vim` is visible immediately.

## Boot sequence

1. Parse `--help` / `--version` / `--print-config` / `--print-host-config` and exit for those.
2. Create `home`, `memory`, `skills`, `sandbox` if missing.
3. Construct `MemoryStore` and `SkillStore` (directories already created).
4. Build `McpServer` with `name`, `version` and `instructions` (the manual summary).
5. Register 19 tools, 3 resources, 1 prompt.
6. Connect `StdioServerTransport`, print one line to stderr.
7. On SIGINT/SIGTERM: close the server, then exit 0.

## Storage decisions

**Files, not a database.** A note is one JSON file, a skill is one folder. That makes the entire state visible to `ls`, editable with an editor, greppable, diffable and backup-able with `tar` — and it removes a dependency, a schema and a migration step from a tool whose job is to be present in every session. At the scale memory notes actually reach (hundreds), a directory scan is faster than a query.

**Slug + collision hash.** The file name is the slugged key, which keeps paths readable. If two different keys slug to the same name, the second gets `-<sha256[0..8]>` so neither note is lost.

**Atomic writes everywhere.** `writeFileAtomic` writes a temp sibling and renames. `rename` is atomic on the same filesystem, so a reader never sees a partial record.

**Frontmatter, not JSON, for skills.** A skill is prose. `---` frontmatter keeps it a valid Markdown document that renders in any editor and still carries `name`, `description` and `updated`.

## Sandbox decisions

**A minimal environment.** The child gets `PATH`, `HOME`, `TMPDIR`, `TERM`, `LANG`, `AGENT_ENV_*` and caller-supplied `env`. Forwarding `process.env` would hand every host secret to every `npm install`. Pointing `HOME` inside the sandbox also keeps tool caches out of the real home.

**Process group kill.** The child is spawned `detached` (on POSIX), so a timeout can kill the whole tree with `process.kill(-pid, …)`. Killing only the shell leaves `npm` grandchildren running.

**Head-and-tail truncation.** When output exceeds the cap, the middle is dropped and the ends are kept, with a note of how much went missing. The beginning carries the command's setup, the end carries the error.

**Guard, not jail.** See [Security](security.md). The patterns catch accidents; they are not a container.

## Result conventions

- Success: one text block, JSON for data, numbered lines for `fs_read`.
- Failure: `isError: true`, text beginning `Error: <what>`, then optionally a second paragraph with the fix (`Run memory_list …`, `Pass overwrite: true …`, `Read the file and copy the exact text …`).
- Every failure names the root it looked in or the values it accepted, so an agent can correct itself without guessing.

## Trade-offs

| Decision | Cost | Why it is worth it |
| --- | --- | --- |
| Directory scan per read | O(files) per call | No index to corrupt, no invalidation bugs, visible state |
| stdio only | No remote clients | Every local host supports it; no auth surface, no port, nothing to expose |
| Plain-text JSON results | ~30% more tokens than a compact form | Readable in a transcript and parseable by the model without a decoder |
| Guard patterns | Incomplete by construction | Zero dependencies, no sandbox escape hatch to misconfigure |
| No caching | Re-reads after a write | Correct across sessions and external edits, which is the point of memory |

## Extending

To add a tool: create the handler in `src/tools/<group>.ts` using `server.registerTool(name, { title, description, inputSchema, annotations }, handler)`, call it from `index.ts`, and add a check to `scripts/smoke.mjs`. Keep the name prefixed by its group so models can find it, and make the description say when to use it, what it returns and what the errors mean.
