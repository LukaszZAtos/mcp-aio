# R341 — Skills on SDK 2.6 server extension (proof)

Date: 2026-12-19. Started from `main` at `387033d6` after
`git pull --rebase origin main`; other chats' changes were kept
(`_unused-keys.mjs` and `console/p3/` stay untracked and untouched). Product
version stays **0.1.72**; no npm publish, tag, force push, tool/schema/count
change or threshold change (cold start gate 675 ms, Lighthouse and p95 stay as
they are). The surface stays 391 tools in 52 groups, 88 suites, 7 client
profiles, 20 hosts and 6 languages.

## Package and lock check before change

- `console/package.json` and `agent-env-mcp-server/package.json` declared
  `@modelcontextprotocol/server` and `@modelcontextprotocol/client` `^2.4.0`;
  `console/package-lock.json` resolved 2.5.0 and the standalone lockfile 2.4.0.
- No in-flight change touched those manifests or lockfiles: the working tree
  was clean before the edits (apart from the two pre-existing untracked paths)
  and the last commits touching them were old (`c05137db` and earlier).
- Both manifests now declare `^2.6.0`; both lockfiles resolve
  `@modelcontextprotocol/server`, `/client` and `/core` **2.6.0**.

## What changed

- `console/agent-env-mcp-server/src/lib/skills-extension.ts`: removed the
  deprecated `extension.attach(server)` call and the unused `McpServer` import;
  replaced `attachSkillsExtension` with `createSkillsExtension(deps, options)`,
  which returns `new SkillsExtension({ source, cacheHint, strict, onWarning })`.
  `createSkillsSource`, `buildPublishedSkills`, `SKILLS_BASE_URI`,
  `SKILLS_CACHE_TTL_MS`, size limits, frontmatter checks, digest checks and
  descriptions are unchanged. No `baseUri` is passed: the template stays
  `skill://{+path}` while entry URIs use `skill://mcp-aio/...`.
- `console/agent-env-mcp-server/src/runtime.ts`: constructs Skills through
  `createSkillsExtension(...)` and puts it in the existing `serverExtensions`
  array passed to `new McpServer(..., { extensions })`, after the custom
  Tasks/Events extensions and the optional client-credentials extension. The
  post-construction `attachSkillsExtension` call is gone; `registerResources`
  stays after the constructor. Custom Tasks/Events extensions stay; SDK
  `ext/events` and `ext/tasks` are not adopted.
- `console/tests/skills-extension.test.ts`: added the R341 conformance block
  (construct `McpServer` with `extensions: [SkillsExtension]`, reject a second
  skills extension as a duplicate id), a scan of all four `src/` trees that
  fails if `attach(` appears, and a check that
  `resources/templates/list` has exactly one `skill://` template
  (`skill://{+path}`).
- `console/tests/events-extension.test.ts`: the RPC helper now sends `Mcp-Name`
  for `events/poll|stream|subscribe|unsubscribe` when `params.name` exists.
  Added the SDK 2.6 Events guard: missing or mismatched `Mcp-Name` on
  `events/poll` must answer HTTP `400` with JSON-RPC `-32020`.
- `console/package.json`, `console/package-lock.json`,
  `agent-env-mcp-server/package.json`,
  `agent-env-mcp-server/package-lock.json`: SDK ranges and lockfiles moved to
  2.6.0.
- `console/docs/skills-over-mcp.md`: corrected the template to
  `skill://{+path}` and added the short SDK 2.6 migration paragraph (what
  changed, what to do on upgrade, header addition).
- `console/docs/transport-conformance.md`: added the SDK 2.6 `Mcp-Name` Events
  header rule and noted that `Mcp-Param-Tool` validation did not change.
- `console/docs/sdk-2.6-readiness.md`: added the R341 done note while keeping
  the readiness spike as the pre-upgrade record.
- `console/CHANGELOG.md`: R341 entry under `## 0.1.72`.
- `src/build-id.ts`: refreshed to `d39b65e4f8fd0c0c` after the console change
  so `verify:generated` reports 6/6 fresh.

## Red before the migration (SDK 2.5.0, `attach()` in source)

Focused command: `npx tsx tests/skills-extension.test.ts` (from `console/`).

```text
TypeError: Extension "io.modelcontextprotocol/skills" has no setup
    at installExtensions (.../node_modules/@modelcontextprotocol/core-internal/src/shared/extensions.ts:95:19)
    at installServerExtensions (.../node_modules/@modelcontextprotocol/server/src/server/extension.ts:102:5)
    at new McpServer (.../node_modules/@modelcontextprotocol/server/src/server/mcp.ts:200:9)
    at main (.../console/tests/skills-extension.test.ts:191:29)
```

With the conformance block ordered after the conformance check, the static
`attach(` test failed on the old wiring:

```text
AssertionError [ERR_ASSERTION]: attach() must not appear in src/:
agent-env-mcp-server/src/lib/skills-extension.ts:394: extension.attach(server)
```

Focused command: `npx tsx tests/events-extension.test.ts` (from `console/`).

```text
events-extension.test.ts: failed AssertionError [ERR_ASSERTION]: events/poll without Mcp-Name must be HTTP 400

200 !== 400
    at main (.../console/tests/events-extension.test.ts:237:12)
```

## Green after the migration (SDK 2.6.0, `extensions: [skills]`)

- Versions in both directories: server 2.6.0, client 2.6.0, core 2.6.0.
- `npx tsx tests/skills-extension.test.ts` → `skills-extension.test.ts: ok`
  (conformance, duplicate-extension failure, all `src/` attach scan, one
  `skill://{+path}` template, existing skills/list/get/read/digest checks).
- `npx tsx tests/events-extension.test.ts` → `events-extension.test.ts: ok`
  (missing/mismatched `Mcp-Name` now answers 400 `-32020`; existing Events
  poll/stream/webhook flows pass with the 2.6 client and the updated helper).
- `cd agent-env-mcp-server && npm run typecheck` → exit 0.
- Standalone `npm test` is re-run after this proof file exists (its docs check
  cites this file).

## SDK 2.6 behavior notes

- **Skills wiring:** SDK 2.6.0 makes `SkillsExtension` a server extension.
  `new McpServer(info, { extensions: [skills] })` constructs it; a second
  skills extension fails construction with
  `Extension "io.modelcontextprotocol/skills" is listed more than once`. The
  skills template is registered during construction, before `registerResources`
  and the MCP Apps resource; no other template uses the `skill://` scheme.
  Skills content, descriptions, limits, frontmatter validation, digests,
  `ttlMs: 60000`, `cacheScope: "private"` and entry URIs are unchanged.
- **Transport / headers:** SDK 2.6.0 adds `events/poll`, `events/stream`,
  `events/subscribe` and `events/unsubscribe` to the `Mcp-Name` standard
  request-header table (source `params.name`). On 2026-07-28,
  `createMcpHandler` answers `400 -32020` when the header is missing while
  `params.name` is a string, or when it does not match `params.name`;
  `events/list` and `events/unsubscribe` by `id` do not need it. The 2.6 client
  sends it automatically; clients up to 2.5.0 do not. Our custom Events
  extension keeps its methods, so the Events test covers the new guard and the
  docs state the client upgrade requirement. `Mcp-Param-Tool` and the other
  `Mcp-Param-*` tool-argument checks are unchanged; existing gateway/conformance
  tests stay green.
- **Other 2.6 changes read from the release notes:** `-32021` for a tool that
  throws `MissingRequiredClientCapabilityError` on 2026-07-28, `-32602` for
  schema-invalid spec-method params, per-session UUID EventStore stream IDs and
  `404 Session not found` after session close. Our source has no
  `MissingRequiredClientCapabilityError` throw and no custom EventStore; the
  full suite and transport conformance checks stay green. SDK `ext/events` and
  `ext/tasks` are experimental and out of scope.

## Gates (local, 2026-12-19)

| Gate | Result |
| --- | --- |
| `cd console && npx tsx tests/skills-extension.test.ts` | PASS: red on 2.5 (`has no setup`, `attach(` hit), green on 2.6 (`ok`) |
| `cd console && npx tsx tests/events-extension.test.ts` | PASS: red on 2.5 (`200 !== 400`), green on 2.6 (`ok`) |
| `cd console && npm run lint` | PASS: exit 0 (`tsc --noEmit`) |
| `cd console && npm run build` | PASS: exit 0 (client and server bundles written) |
| `cd console && npm test` | PASS: exit 0, full suite completed through `context-ci-hook.test.ts: ok` |
| `cd agent-env-mcp-server && npm run typecheck` | PASS: exit 0 |
| `cd agent-env-mcp-server && npm run build` | PASS: exit 0 |
| `cd agent-env-mcp-server && npm test` | PASS: exit 0 (build, 42 gate tests, verify:registry, verify:docs, smoke `557 passed, 0 failed`) |
| `cd agent-env-mcp-server && npm run verify:docs` | PASS: 29 files, 171 links, 59 anchors, every link/anchor/number matches |
| `npm run check:facts` (repo root) | PASS: 0.1.72, 391 tools / 52 groups / 88 suites / 7 profiles; generated data fresh |
| `cd console && npm run security:scan` | PASS: high=0 medium=96 files=334 packages=394 poisoningBlocking=0 surfacePin=match |
| `cd console && npm run verify:generated` | PASS: 6/6 artifacts fresh after `src/build-id.ts` refresh (`d39b65e4f8fd0c0c`) |
| `git diff --check` | PASS: exit 0 |

## CI

- R341 code commit on `main`: `08001e211fff0652a87ca3513b0e7cd54f142e18`
  (tree matches local `5a8d9d67`). Temporary transfer commits were removed
  afterwards.
- CI run `50542567008` on `9dbee332` passed 19 of 20 jobs. The only failure
  was `Console widths` at `overview` 1024px English, from a pre-existing R327
  width regression: R341 did not change console UI files.
- Remote width baseline fix `0200d288` restored `overflow-wrap: anywhere`; the
  `Console widths` job (`155972687930`) then passed in run `50548718823`.
- CI run `50549477126` on `e23a3afe` (which contains R341 and `0200d288`)
  completed **success**.
- Startup memory gate run `50542683087` on `9dbee332`: **success**.
- This CI status update is a proof-only `[skip ci]` commit.
