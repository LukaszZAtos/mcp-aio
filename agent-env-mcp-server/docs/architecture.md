# Architecture

## Shape

One Node process. It speaks MCP over stdio (JSON-RPC on stdin/stdout, diagnostics on stderr) and owns no daemon, no database and no network client. State lives in directories of plain files.

A second, optional process — `--ui` — serves a dashboard on loopback over HTTP and reads the same files. It never speaks MCP and the MCP server never depends on it.

```
src/
  index.ts          entry point: arg handling, stores, server wiring, stdio transport, signals
  config.ts         every root and limit, resolved from the environment once at boot
  manual.ts         the manual text (served as a resource) and its short initialize summary
  resources.ts      agentenv:// manual, memory/{key}, skills/{name}
  prompts.ts        the briefing prompt
  hostconfig.ts     --print-host-config snippets per host
  apps/
    manager.ts      AppsManager: build, run, compose, port discovery, logs, control, remove
  browser/
    engine.ts       headless browser: discovery, launch flags, dump-dom, screenshot, HTML -> text/links
  env/
    toolchain.ts    tool catalogue, version probes, required tools, install hints
  proc/
    manager.ts      ProcessManager: background spawn, ring-buffered logs, SIGTERM/SIGKILL
  sources/
    types.ts        source kinds, catalog entries, MCP server records
    github.ts       repository tree, raw reads, SKILL.md discovery, skill fetch
    git.ts          shallow clone and update of any git remote, quoted argv only
    index-catalog.ts one SKILL.md or a JSON index; skills.sh search and resolution
    mcp.ts          MCP registry search, package/remote -> host-registration snippet
    catalog.ts      dispatch per kind, cache policy, one-skill fetch
  pages/
    cloudflare.ts   Cloudflare Pages: Direct Upload, deployments, rollback, custom domains
  dns/
    cloudflare.ts   Cloudflare DNS: zones, records, create and delete
  store/
    memory.ts       MemoryStore: one JSON file per key, search, slug collisions, author/authors, per-key lock
    skills.ts       SkillStore: one folder per skill, frontmatter parsing (author/authors, source/source_url), extra files, per-skill lock
    sources.ts      SourceStore: source registry, defaults, cached listings, validation per kind
    traces.ts       TraceStore: append-only JSONL, serialised appends, retention, latency and token analysis, duplicate detection
    handovers.ts    HandoverStore: one JSON handover per session, locked merge on append
    tokens.ts       TokenStore: scoped tokens, SHA-256 at rest, verify/revoke
    apps.ts         AppStore: registry of hosted apps (no environment values)
  tools/
    memory.ts       memory_set/get/search/list/delete
    skills.ts       skill_create/list/read/delete
    sources.ts      source_list/add/remove, skill_browse/import/sync, tool_search
    workspace.ts    fs_list/read/write/edit/grep/delete
    git.ts          git_status/diff/log/branch: read-only repository state over argv
    sandbox.ts      sandbox_exec/info/reset
    processes.ts    proc_start/list/logs/stop
    telemetry.ts    trace_record/query/analyze, usage_report, session ids
    handovers.ts    handover_save/list/read
    tokens.ts       token_create/list/revoke
    apps.ts         app_deploy/list/logs/control/remove
    dns.ts          dns_zones/records/record_create/record_update/record_delete
    browser.ts      browser_open, browser_screenshot
    env.ts          env_overview, env_check, TOOL_GROUPS
  ui/
    page.ts         the dashboard as one self-contained HTML document
    server.ts       node:http JSON API, bearer auth, scope checks, static page
  lib/
    fsx.ts          resolveInside, atomic write, walk, slugify
    lock.ts         per-entry cross-process lock (atomic mkdir) for shared notes and skills
    context.ts      AgentContext: session id plus agent label, stamped on knowledge writes
    tokens.ts       output measurement: characters of tool text, estimated tokens (chars / 4)
    http.ts         outbound fetch: timeout, size cap, status-specific hints
    exec.ts         spawn with timeout, process-group kill, output caps
    cmdline.ts      shared process runner: argv, timeouts, output caps, host environment
    docker.ts       Docker CLI runner (no shell), engine probe, hints
    guard.ts        destructive-command patterns
    result.ts       ok/okJson/fail, output capping
    tracing.ts      registerTool wrapper: duration, status, redacted arguments, output size and estimated tokens
    request.ts      per-call context (AsyncLocalStorage): abort signal and progress token for long operations
scripts/smoke.mjs   spawns the built server and the dashboard, checks both end to end, with a stand-in Docker CLI, browser and Cloudflare API, or a real Chromium when `AGENT_ENV_BROWSER` names one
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

The wrapper around every handler writes one trace line before returning, so tracing is invisible to the tool code:

```
browser/curl ──HTTP──▶ ui/server.ts
                          │  Bearer token → TokenStore.verify (hash compare)
                          │  scope check (admin or the endpoint's scope)
                          ▼
                 same stores, same files
```

The wrapper also makes a long call stoppable. It reads the SDK's per-request context — the client's abort signal and the progress token — into an `AsyncLocalStorage` context, so a child process, a Docker command, an upload loop or a page load observes a cancellation without a context argument being threaded through every module. On cancellation `runCommand` kills the shell's process group and `runExecutable` (the Docker CLI and the browser) kills the CLI's group, so a build, a `docker run` or a Chromium tree stops; `AppsManager` removes the container or compose project the cancelled call started, `CloudflarePages` aborts the request and stops between upload batches, and `web_fetch`/`http_request` close the connection. Each tool returns `cancelled: true` with a hint naming what may remain remotely. While a call runs, a host that asked for progress gets `notifications/progress`; a host that did not supply a token sees no difference.

Nothing is cached between calls. Every read hits the filesystem, so a note written by another session, by the dashboard or by hand with `vim` is visible immediately.

## Boot sequence

1. Parse `--help` / `--version` / `--print-config` / `--print-host-config` / `--ui` / `--token-*` and exit for those.
2. Create `home`, `memory`, `skills`, `sandbox`, `traces`, `handovers`, `apps` if missing.
3. Construct the six stores (directories already created).
4. Build `McpServer` with `name`, `version` and `instructions` (the manual summary).
5. Wrap `registerTool` for tracing, mint a session id and record `session-start`.
6. Register 80 tools, 3 resources, 1 prompt.
7. Connect `StdioServerTransport`, print one line to stderr.
8. On SIGINT/SIGTERM: record `session-end`, flush the trace queue, close the server, exit 0.

`--ui` shares steps 1–3 and then serves the dashboard instead of MCP: it prints the URL (and a fresh admin token when the store has none) and waits for Ctrl+C. The two modes can run at the same time — they only share files.

## Storage decisions

**Files, not a database.** A note is one JSON file, a skill is one folder. That makes the entire state visible to `ls`, editable with an editor, greppable, diffable and backup-able with `tar` — and it removes a dependency, a schema and a migration step from a tool whose job is to be present in every session. At the scale memory notes actually reach (hundreds), a directory scan is faster than a query.

**Slug + collision hash.** The file name is the slugged key, which keeps paths readable. If two different keys slug to the same name, the second gets `-<sha256[0..8]>` so neither note is lost.

**Atomic writes everywhere.** `writeFileAtomic` writes a temp sibling and renames. `rename` is atomic on the same filesystem, so a reader never sees a partial record.

**Frontmatter, not JSON, for skills.** A skill is prose. `---` frontmatter keeps it a valid Markdown document that renders in any editor and still carries `name`, `description` and `updated`.

**JSONL for traces.** One line per event appends in O(1) with no rewrite and no index; a killed process can lose at most a partial last line, which the reader skips. Appends go through a promise queue so two tools finishing together cannot interleave a line. Retention is enforced on read, which keeps writes cheap.

**Hashed tokens in one JSON file.** A token is `aenv_<id>_<secret>`; the store keeps the id, label, scopes, a SHA-256 of the whole token, `uses` and `lastUsedAt`. Verification hashes the presented token and compares in constant time, so the file on disk is useless to an attacker. There is no session table and no cookie: every request presents the token, which is what a local console needs.

**Remote catalogs are cached; an imported skill is copied.** A listing lives in `sources/<id>.json` for an hour, and a `git` source is a shallow clone under `sources/git/<id>`. An import copies the files into the skills directory and records the provenance in the frontmatter, so the library keeps working with the network down, and a later sync can still tell an update from a local edit.

**Handovers keyed by session.** The session id is the filename, so a handover can be updated in place without deciding which one is current; `mode: "append"` merges lists and summary so a later, longer context can extend the note instead of replacing it.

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
| stdio for the agent | No remote MCP clients | Every local host supports it; no auth surface on the protocol path |
| loopback HTTP console | A second process to start, and one token to keep | A human can see and steer what the agent did without reading JSON files by hand; binding to loopback keeps it local |
| Plain-text JSON results | ~30% more tokens than a compact form | Readable in a transcript and parseable by the model without a decoder |
| Guard patterns | Incomplete by construction | Zero dependencies, no sandbox escape hatch to misconfigure |
| Docker CLI instead of an SDK | Needs the CLI on PATH and its output format to stay stable | The user already has Docker; a CLI wrapper adds no dependency, inherits `DOCKER_HOST`, contexts and rootless setups, and works with `podman` |
| Registry of apps in one JSON file | Docker remains the source of truth, so the file can drift | The console needs a URL, a name and an env file path that the container itself does not store; labels make the containers findable if the file is lost |
| No caching | Re-reads after a write | Correct across sessions and external edits, which is the point of memory |
| Remote listings cached for an hour | A source can be stale until the cache expires | Browsing a 20-skill repository otherwise costs 20 requests on every call; `refresh: true` and `max_age_minutes` make the trade explicit |
| Imports are copies, not links | A pull is needed to pick up an upstream change | The library works offline, a local edit stays local, and the provenance in the frontmatter makes the difference visible |

## Extending

To add a tool: create the handler in `src/tools/<group>.ts` using `server.registerTool(name, { title, description, inputSchema, annotations }, handler)`, add it to `TOOL_GROUPS` in `src/tools/env.ts`, call it from `index.ts`, and add a check to `scripts/smoke.mjs`. Tracing comes for free — the wrapper installed at boot covers every tool registered afterwards.

To add a source kind: one module in `src/sources/` that returns `CatalogEntry[]` and one skill, plus a case in `src/sources/catalog.ts` and the dispatch in `src/store/sources.ts` for validation.

To add an endpoint: a route in `src/ui/server.ts` (one `if` block, a scope check, a store call), the matching view in `src/ui/page.ts` and a check in the smoke suite.
