# MCP SDK 2.6.0 Skills/Tasks migration readiness (R272 / T67)

**Date:** 2026-12-19
**Readiness check:** no upgrade, no dependency or lockfile change, no version bump, no tool or wire behavior change.
**Question:** how would our `skills/list`, `skills/get`, `skill://` resources and
Tasks extension behave with `new McpServer(info, { extensions: [...] })` in
`@modelcontextprotocol/server` 2.6.0, and what is needed before an upgrade?
**Decision:** D21 in `research/round27-2026-12.md` — recommendation **A**: stay
on the current 2.4.x line (lockfile 2.5.0 in `console`, 2.4.0 in
`agent-env-mcp-server`). T67 is the readiness check, not the upgrade.

**R341 update (2026-12-19):** migration done. Both manifests declare
`^2.6.0`, both lockfiles resolve 2.6.0, and Skills is passed through
`extensions` (`createSkillsExtension`); see `skills-over-mcp.md` and
`docs/proof/r341-skills-sdk26.md`. The readiness spike below is kept as the
pre-upgrade record.

**R347 update (2026-12-19):** the SDK 2.6.1 upgrade is **blocked**. The npm
registry latest tag is 2.6.0; `@modelcontextprotocol/client`, `/server` and
`/core` 2.6.1 answer `E404`. GitHub has the 2.6.1 changes only in the open
Version Packages PR `#3380` (`changeset-release/main`), with no 2.6.1 tag or
release. The manifests stay on `^2.6.0` and the lockfiles stay on 2.6.0. See
`docs/proof/r347-sdk-2-6-1.md`; reopen R347 after npm publishes 2.6.1.

## Current state (checked 2026-12-19, base `c8bb121b`)

| Item | Value |
| --- | --- |
| Declared range (both packages) | `@modelcontextprotocol/server` and `@modelcontextprotocol/client` `^2.4.0` |
| Resolved in `console/package-lock.json` | `@modelcontextprotocol/server` 2.5.0, `@modelcontextprotocol/client` 2.5.0 |
| Resolved in `agent-env-mcp-server/package-lock.json` | 2.4.0 |
| Skills wiring in `console/agent-env-mcp-server/src/lib/skills-extension.ts` | `new SkillsExtension({...})`, then `extension.attach(server)`; called from `runtime.ts` after `new McpServer(...)` |
| Tasks and Events wiring in `runtime.ts` | custom `ServerExtension` objects (`createTasksExtension`, `createEventsExtension`) already passed in `extensions: serverExtensions` |
| Deprecated `attach` uses | one: `extension.attach(server)` in `console/agent-env-mcp-server/src/lib/skills-extension.ts` |
| Published surface | console 0.1.72, 392 tools / 52 groups / 88 suites / 7 profiles / 20 hosts; standalone 0.2.0, 88 tools / 22 groups |

## Scratch spike (outside the tracked lockfile)

Both scratch folders live under `/tmp` and were not added to the repo:

- `/tmp/t67-260` — `@modelcontextprotocol/server` 2.6.0 + `@modelcontextprotocol/client` 2.6.0
- `/tmp/t67-250` — `@modelcontextprotocol/server` 2.5.0 + `@modelcontextprotocol/client` 2.5.0

The same script (a `SkillSource` with one playbook-style and one promoted-style
skill, a `skill://` resource template, a custom Tasks extension shaped like
ours, and a custom Events extension) ran against both versions. On 2.5.0 the
skills extension was wired with `attach`; on 2.6.0 it was passed in the
`extensions` array. A small strict TypeScript file using the planned 2.6 API
(`SkillsExtension({source, baseUri, cacheHint, strict, onWarning})`,
`ServerExtension` with `ctx.capability` and `ctx.setRequestHandler`, zod
schemas) compiled with exit 0 under `tsc --strict` against 2.6.0.

### Result

| Check | 2.5.0 (attach) | 2.6.0 (extensions array) |
| --- | --- | --- |
| `capabilities.extensions` | skills `{}`, tasks `{}`, events `{delivery, methods}` | same three entries, same values |
| `skills/list` | `{ skills }`, 2 entries, URIs in order | identical |
| `skills/get` | `{ skill }`, same URI and resources | identical |
| `resources/read` SKILL.md + extra file | text/markdown, same bytes | identical |
| `resources/templates/list` | `skill://{+path}`, `agentenv://playbooks/{id}` | identical |
| `tasks/get` (custom extension) | works | works |
| Skills extension in `extensions` array | constructor throws `Extension "io.modelcontextprotocol/skills" has no setup` | supported; `setup(ctx)` registers methods, template and capability |
| Duplicate extension ids in `extensions` | throws before setup | throws `Extension "io.modelcontextprotocol/skills" is listed more than once; pass each extension once` |
| `attach` same instance already in `extensions` | n/a | no-op |
| `attach` a different SkillsExtension after `extensions` | n/a | throws `another skills extension is already attached to this server...` |
| Custom overlapping template `skill://mcp-aio/{+path}` registered before `attach` | custom template wins; skills read callback skipped | same when registered before; with `extensions` the skills template is registered during construction and wins (first matching template) |
| Second template named `io.modelcontextprotocol/skills` | throws | throws `Resource template io.modelcontextprotocol/skills is already registered` |

The in-memory client negotiated `2025-11-25`, so the modern-only
`ttlMs` / `cacheScope` fields were not exercised in the spike. The 2.5 → 2.6
diff of the Skills implementation changes the wiring (`setup` plus the
deprecated `attach`, one catalog per server) and leaves the list/get/read
cache logic unchanged; the focused modern-era skill tests must still run on a
real upgrade.

## Migration checklist (when D21 changes to an upgrade)

1. **Upgrade both SDK packages together** in `console/package.json` and
   `agent-env-mcp-server/package.json` (`@modelcontextprotocol/server` and
   `@modelcontextprotocol/client` to the same 2.6.x or later), regenerate both
   lockfiles, and keep the version bump for the release task (no 0.1.72 bump
   here).
2. **Do the wiring change in the same commit as the bump.** On 2.5.0 a
   `SkillsExtension` in `extensions` throws `has no setup`; on 2.6.0
   `attach` still works but is deprecated and marked for removal in a later
   minor release.
3. **`console/agent-env-mcp-server/src/lib/skills-extension.ts`:**
   replace `attachSkillsExtension(server, deps, options)` with a function that
   builds and returns the extension (`new SkillsExtension({ source, baseUri,
   cacheHint, strict, onWarning })`); remove `extension.attach(server)` and the
   now-unused `McpServer` import. Keep `createSkillsSource`,
   `buildPublishedSkills`, `SKILLS_BASE_URI`, `SKILLS_CACHE_TTL_MS` and the
   exported names that tests import.
4. **`console/agent-env-mcp-server/src/runtime.ts`:** add the skills extension
   to `serverExtensions` before `new McpServer(...)` (order there is
   `tasks`, `events`, optional `client_credentials`; adding `skills` last keeps
   the current order of templates), and delete the
   `attachSkillsExtension(server, ...)` call at the current line ~3592.
   `registerResources(...)` stays after construction, so it still registers
   `agentenv://` templates after the extension templates, as today.
5. **Decide the skills template root.** Both 2.5 and 2.6 default
   `SkillSourceOptions.baseUri` to `skill://`, so the live template is
   `skill://{+path}` (spike result); `console/docs/skills-over-mcp.md` says
   `skill://mcp-aio/{+path}`. Passing `baseUri: SKILLS_BASE_URI` makes the
   template `skill://mcp-aio/{+path}` and adds prefix filtering to
   `listResources`, which changes `resources/templates/list` output. Treat it
   as a deliberate wire change with a test and doc update; do not slip it into
   the upgrade by accident. If the current `skill://{+path}` is accepted,
   correct the doc instead.
6. **Review each deprecated item** the compiler and the 2.6 changelog name
   after the bump; `attach` is the only deprecated use we know of today.
7. **Run the focused and full checks:** `console/tests/skills-extension.test.ts`,
   `console/tests/host-smoke.test.ts` (skills/list, skills/get,
   resources/read, tasks), the events and resources tests, `npm run lint`,
   `npm test` in `console`, `verify:docs`, `check:facts`, `security:scan`
   (dependency report changes with the bump).
8. **Add a regression row for the new wiring:** `server/discover` lists
   `io.modelcontextprotocol/skills`, `resources/templates/list` contains the
   one skills template, `skills/list` + `skills/get` + `resources/read` work
   with the extension in `extensions`, and a second skills extension or a
   second template with the same name fails fast.

## Risks

| # | Risk | Evidence | Mitigation / trigger |
| --- | --- | --- | --- |
| 1 | **Partial upgrade breaks startup.** Putting `SkillsExtension` in `extensions` while still on 2.5.0 throws `has no setup`. | Spike on 2.5.0 | Upgrade packages, lockfiles and wiring in one commit. |
| 2 | **`attach` removal in a later minor.** 2.6.0 marks `attach` deprecated: "will be removed in a later minor release". | 2.6.0 type docs | Move to `extensions` during the upgrade, before the next jump. |
| 3 | **Caret range can drift.** `^2.4.0` allows 2.6+; a lockfile refresh without the wiring change would still run (`attach` exists in 2.6.0) but would be on the deprecated path, and a later minor could remove it. | `package.json`, lockfiles (2.5.0 / 2.4.0) | Upgrade with the checklist; consider exact pins only with D21. |
| 4 | **Duplicate extension id fails construction.** 2.6.0 ships `TasksExtension` (`ext/tasks`) and `EventsExtension` (`ext/events`) with the same ids as our custom `createTasksExtension` / `createEventsExtension`. | Spike duplicate test; package exports `./ext/tasks`, `./ext/events` | Keep our custom Tasks/Events extensions until a separate migration task; never pass both copies. |
| 5 | **Template overlap / shadowing.** Templates match in registration order; first match wins. A broader template registered earlier shadows the skills read callback. Same-name template throws. | Spike overlap cases; 2.6.0 `mcp` implementation | Keep extensions in the constructor, `registerResources` after; add the regression row in checklist item 8. |
| 6 | **Template root mismatch.** Live template is `skill://{+path}` while the skills doc claims `skill://mcp-aio/{+path}`; `baseUri` was never passed. | Spike on 2.5.0 and 2.6.0; `console/docs/skills-over-mcp.md` | Decide in checklist item 5; add a test either way. |
| 7 | **Events API is a different contract.** SDK 2.6.0 `EventsExtension` (experimental) registers only `events/list`, `poll`, `stream`, `subscribe`, `unsubscribe`; it has no `events/subscriptions`, `events/deliveries` or `events/replay` (our R94/R97 methods), advertises the extension as `{}` (not our `{delivery, methods}`), and uses StandardSchema event definitions with `check`/`emitOnly`, its own webhook sender/store/retry options and `getPrincipal`. Experimental markers say the API may change in a minor release. | `console/agent-env-mcp-server/src/lib/events-extension.ts`; 2.6.0 `ext/events` type docs and setup | Do not adopt SDK Events without D16 and a wire-compatibility review; keep our custom events extension. |
| 8 | **Tasks behaviour differences if adopting SDK `TasksExtension` later.** SDK registers `tasks/get`, `tasks/update`, `tasks/cancel` with its own store contract, principal binding, result wrapping and a `tools/call` middleware that cancels an undeclared task; our custom extension uses our durable `TaskJobStore`, TTL map and token ownership. | 2.6.0 `ext/tasks` type docs and setup | Separate task; on upgrade keep our custom extension (it typechecks against 2.6.0 `ServerExtensionContext`). |
| 9 | **Experimental wiring may change again.** 2.6.0 labels `extensions`, `setup`, skills, tasks and events APIs experimental and says they may change in a minor release. | 2.6.0 type docs | D21 A: stay on 2.4.x line; re-check on the next SDK release or when a bug/need requires it. |

## Events API implications (detail)

- Our events extension advertises `capabilities.extensions["io.modelcontextprotocol/events"] = { delivery, methods }`
  in both `server/discover` and the Server Card (`DECLARED_EXTENSIONS` /
  `declaredExtensionsInfo()`). The SDK 2.6.0 extension advertises `{}`, so
  switching would change discovery and the card unless we kept a custom wrapper.
- Our webhook management methods (`events/subscriptions`, `events/deliveries`,
  `events/replay`) and `notifications/events/list_changed` are outside the SDK
  extension's method set; adopting the SDK extension would remove them or need
  wrappers.
- The SDK extension adds `tools/call` input-length middleware and parameter
  header sources via `registerParamHeaderSource`; our custom extension keeps
  its own guards (`isModernRequest`, token/operator access, stream limits).
- Our `events/list`, `events/poll` schemas and cursor format are custom
  (`encodeEventCursor` / `list`); the SDK has its own poll/check model and
  subscription store. No drop-in replacement exists.

## D21 recommendation

**A — stay on the current 2.4.x line for now.** 2.6.0 marks the extension
wiring experimental and may change in a minor release; the only deprecated use
in the repo (`SkillsExtension.attach`) still works, no bug needs 2.6.0, and the
migration is small and fully mapped above. Re-open D21 when the extension
wiring settles, a security fix or a concrete feature needs a newer SDK, or
before the next dependency refresh; at that point do the checklist in one
commit with the focused tests.

## Sources

- Repository: `console/agent-env-mcp-server/src/lib/skills-extension.ts`,
  `console/agent-env-mcp-server/src/lib/tasks-extension.ts`,
  `console/agent-env-mcp-server/src/lib/events-extension.ts`,
  `console/agent-env-mcp-server/src/runtime.ts`, `console/docs/skills-over-mcp.md`,
  `agent-env-mcp-server/src/lib/server-identity.ts`, `console/package.json`,
  `console/package-lock.json`, `agent-env-mcp-server/package.json`,
  `agent-env-mcp-server/package-lock.json`, `console/docs/research/round27-2026-12.md`.
- Scratch installs: `@modelcontextprotocol/server` and
  `@modelcontextprotocol/client` 2.6.0 and 2.5.0 in `/tmp/t67-260` and
  `/tmp/t67-250` (outside the repo, not in any lockfile).
- Proof: `console/docs/proof/r272-t67-sdk-readiness.md`.
