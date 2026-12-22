# R272 / T67 proof — MCP SDK 2.6.0 Skills/Tasks migration readiness

Date: 2026-12-19
Base: `c8bb121b` (`main`, after `git pull --rebase origin main`)
Repo rules applied: no `package.json` or lockfile change, no install into the
repo, no version bump, no tool or wire behavior change, no test or source file
changed. New files: `console/docs/sdk-2.6-readiness.md` and this proof.
CHANGELOG entry under `## 0.1.72`.

## 1. Deprecated `attach` grep

Command (repo root):

```sh
grep -rn "\.attach(" console/agent-env-mcp-server/src agent-env-mcp-server/src console/src
```

Output:

```text
console/agent-env-mcp-server/src/lib/skills-extension.ts:393:  extension.attach(server)
```

Only one SDK `attach` call. Tasks and Events are custom `ServerExtension`
objects already passed in `extensions: serverExtensions` in
`console/agent-env-mcp-server/src/runtime.ts`.

## 2. Scratch installs (outside the repo)

```sh
mkdir -p /tmp/t67-260 && cd /tmp/t67-260 && npm init -y && npm install --no-audit --no-fund @modelcontextprotocol/server@2.6.0 @modelcontextprotocol/client@2.6.0
# exit 0, added 15 packages
mkdir -p /tmp/t67-250 && cd /tmp/t67-250 && npm init -y && npm install --no-audit --no-fund @modelcontextprotocol/server@2.5.0 @modelcontextprotocol/client@2.5.0
# exit 0, added 15 packages
```

The repo lockfiles were not modified:

```text
console/package-lock.json: @modelcontextprotocol/server 2.5.0
agent-env-mcp-server/package-lock.json: @modelcontextprotocol/server 2.4.0
```

## 3. Behaviour spike, 2.6.0 vs 2.5.0

Script `/tmp/t67-260/spike.cjs` (copy at `/tmp/t67-250/spike.cjs`): in-memory
client + server, a `SkillSource` with two `skillEntry` entries under
`skill://mcp-aio/` (one playbook-style, one promoted-style with one extra
reference file), a custom `io.modelcontextprotocol/tasks` extension with
`ctx.capability({})` + `ctx.setRequestHandler('tasks/get', z.object(...))`, and
a custom `io.modelcontextprotocol/events` extension with
`ctx.capability({delivery, methods})`. On 2.6.0 the skills extension is passed
in `extensions: [skills, tasksExt, eventsExt]`; on 2.5.0 it is attached with
`skills.attach(server)` and the array has `[tasksExt, eventsExt]`.

### 2.6.0 (extensions array) — exit 0

```json
{
  "sdk": "2.6.0",
  "negotiated": "2025-11-25",
  "extensions": {
    "io.modelcontextprotocol/skills": {},
    "io.modelcontextprotocol/tasks": {},
    "io.modelcontextprotocol/events": { "delivery": ["poll", "stream"], "methods": ["events/list", "events/poll"] }
  },
  "skills/list": { "keys": ["skills"], "count": 2, "uris": ["skill://mcp-aio/playbook-first-run/SKILL.md", "skill://mcp-aio/deploy-checklist/SKILL.md"] },
  "skills/get": { "keys": ["skill"], "uri": "skill://mcp-aio/deploy-checklist/SKILL.md", "resources": ["skill://mcp-aio/deploy-checklist/SKILL.md", "skill://mcp-aio/deploy-checklist/references/guide.md"] },
  "resources/read SKILL.md": { "mimeType": "text/markdown", "textHead": "---\nname: deploy-che", "uri": "skill://mcp-aio/deploy-checklist/SKILL.md" },
  "resources/read extra file": { "mimeType": "text/markdown", "text": "guide\n" },
  "resources/templates/list": ["agentenv://playbooks/{id}", "skill://{+path}"],
  "tasks/get custom extension": { "taskId": "t1" },
  "duplicate extension in extensions array": { "ok": false, "error": "Extension \"io.modelcontextprotocol/skills\" is listed more than once; pass each extension once" },
  "attach same extension to server built with extensions": { "ok": true, "value": "attach no-op" },
  "attach second skills extension after extensions array": { "ok": false, "error": "another skills extension is already attached to this server; attach one per server (to serve several folders or sources, combine them behind one SkillFiles adapter or SkillSource)" },
  "overlap: custom template registered before skills.attach": { "ok": true, "value": { "served": "custom template (skills read callback skipped)" } },
  "overlap: skills in extensions, custom template registered after construction": { "ok": true, "value": { "served": "skills read callback (first matching template)" } },
  "duplicate template name io.modelcontextprotocol/skills": { "ok": false, "error": "Resource template io.modelcontextprotocol/skills is already registered" },
  "warnings": 0
}
```

### 2.5.0 (attach) — exit 0

Same `skills/list` (`{ skills }`, 2 entries, same URIs), same `skills/get`,
same `resources/read` results, same `resources/templates/list`
(`["agentenv://playbooks/{id}", "skill://{+path}"]`), same `tasks/get`
(`{ "taskId": "t1" }`), same duplicate-id error in `extensions`.

Differences:

```json
"attach same extension to server built with extensions": { "ok": false, "error": "Extension \"io.modelcontextprotocol/skills\" has no setup" },
"attach second skills extension after extensions array": { "ok": false, "error": "Extension \"io.modelcontextprotocol/skills\" has no setup" },
"overlap: skills in extensions, custom template registered after construction": { "ok": false, "error": "Extension \"io.modelcontextprotocol/skills\" has no setup" },
"duplicate template name io.modelcontextprotocol/skills": { "ok": false, "error": "Extension \"io.modelcontextprotocol/skills\" has no setup" }
```

A first run of the unchanged 2.6 script on the 2.5 packages failed at
construction with `TypeError: Extension "io.modelcontextprotocol/skills" has
no setup` — proof that packages and wiring must move in one commit.

## 4. Type check against 2.6.0 types

`/tmp/t67-260/spike-types.ts` uses the planned API: `SkillsExtension({ source,
baseUri, cacheHint, strict, onWarning })`, `skillEntry`, `SkillSource` with
`list`/`get`/`read`/`listResources`, `ServerExtension` objects with
`ctx.capability` and `ctx.setRequestHandler` using zod schemas,
`new McpServer(info, { extensions: [...] })`, and `server.registerResource`
with `ResourceTemplate`.

```sh
cd /tmp/t67-260 && ./node_modules/.bin/tsc --noEmit --strict --target ES2022 --module NodeNext --moduleResolution NodeNext --skipLibCheck --types node spike-types.ts
# exit 0 (first run failed only on missing @types/node; installed in /tmp/t67-260)
```

## 5. SDK 2.6.0 code inspection

- Package exports add `./ext/tasks`, `./ext/events`, `./ext/events/node`,
  `./ext/skills/node`; 2.5.0 has only `./ext/skills` and `./ext/skills/node`.
- `SkillsExtension` in 2.6.0 adds `setup(ctx)` with
  `ctx.capability(...)`; `attach(mcp)` is marked `@deprecated` with "will be
  removed in a later minor release". 2.5.0 has only `attach(mcp)`.
- `SkillSourceOptions.baseUri` exists in both; default is `skill://`, and the
  template is `${this.#baseRoot}{+path}` in both. Our code never passes
  `baseUri`, so the live template string is `skill://{+path}` while
  `console/docs/skills-over-mcp.md` says `skill://mcp-aio/{+path}` — recorded
  as a risk.
- 2.6.0 `mcp` implementation: duplicate extension ids fail in
  `installExtensions`; resource templates are read by iterating
  `Object.values(this._registeredResourceTemplates)` and taking the first URI
  template match; a second template with the same name throws
  `Resource template <name> is already registered`.
- 2.6.0 `TasksExtension` (id `io.modelcontextprotocol/tasks`, experimental):
  `setup` registers `tasks/get`, `tasks/update`, `tasks/cancel` with its own
  store contract and adds a `tools/call` middleware; no `ctx.capability` call.
- 2.6.0 `EventsExtension` (id `io.modelcontextprotocol/events`, experimental):
  `setup` registers only `events/list`, `events/poll`, `events/stream`,
  `events/subscribe`, `events/unsubscribe`, adds middleware and parameter
  header sources, and advertises `{}`. No `events/subscriptions`,
  `events/deliveries` or `events/replay` methods.
- 2.6.0 `ServerExtensionContext` has `mcp`, `capability`, `require`, `use`,
  `setRequestHandler`; 2.5.0 context surface used by our custom Tasks/Events
  extensions remains compatible (spike and type check).

## 6. Gates

- Scratch install check: both installs exit 0; spike on 2.6.0 and 2.5.0 exit 0;
  `tsc --strict` type check of the 2.6 API exit 0.
- No repo source, test, `package.json`, lockfile or version change: `git diff
  --stat` lists only the readiness doc, this proof and the CHANGELOG entry.
  Suites are unaffected (88 suites, 388 tools, 52 groups, 7 profiles, 20 hosts
  unchanged); full `npm test` not run because no source changed.
- `verify:docs`: see final gate output in the commit report.
- `check:facts`: see final gate output in the commit report.

## 7. Decision

D21 recommendation **A**: stay on the current 2.4.x line for now (console
lockfile 2.5.0, standalone lockfile 2.4.0). Migration checklist, risks and
events API implications are in `console/docs/sdk-2.6-readiness.md`.
