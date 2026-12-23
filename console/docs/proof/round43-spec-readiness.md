# Round 43 spec readiness proof (2026-12-22)

This round prepares for the next MCP specification release and for hosts that
already ship Events and Skills without adding a tool, profile, version or site
change. Final counts stay 392 tools in 52 groups, 20 hosts, 7 profiles and 88
test suites at version 0.1.75.

## Short research pass

Sources read on 2026-12-22.

| Source | What it says | Status / verdict |
| --- | --- | --- |
| [MCP specification draft changelog](https://modelcontextprotocol.io/specification/draft/changelog) (raw [draft changelog.mdx](https://raw.githubusercontent.com/modelcontextprotocol/modelcontextprotocol/main/docs/specification/draft/changelog.mdx)) | Since the released 2026-07-28 revision only two changes are in the draft: OAuth Client ID Metadata Document updated from `draft-00` to `draft-03`, and restore optional `_meta` on `CreateMessageRequestParams`, `ElicitRequestFormParams`, `ElicitRequestURLParams`, `ElicitResult` and `ListRootsResult` (#3468). | **Draft only** toward the [2027-03-30 release](https://modelcontextprotocol.io/development/roadmap) (target March 30, 2027; soft freeze January 15, 2027). The current stable spec is still **2026-07-28**. Not yet shipped; no server change needed now. |
| [MCP roadmap](https://modelcontextprotocol.io/development/roadmap) | Next release target is 2027-03-30 on the six-month cycle; roadmap lists Events (server-initiated events), Tasks, caching/ETags, progressive discovery and tool result shape as directions. | Current roadmap, not a released contract. Events and Skills are extensions, not core stable features. |
| [Python SDK v2.4.0 release](https://github.com/modelcontextprotocol/python-sdk/releases/tag/v2.4.0) | Released 18 December 2026. Adds provisional Agent Skills support (`mcp[skills]`, SEP-2640): `SkillsClientExtension` verifies downloaded file **sizes and SHA-256 digests**; notes that stateless servers answer `GET` with **405**; adds provisional extensions API/middleware; requires Python 3.11+. | **Real and current.** Python SDK 2.4.0 calls the Skills extension API **provisional**; the digest verification and stateless `GET 405` behavior are release notes. Acted on in items 1 and 2. |
| [TypeScript SDK v2.6.0 release](https://github.com/modelcontextprotocol/typescript-sdk/releases/tag/v2.6.0) | Released 17 December 2026. Under **New (experimental)**: Events (SEP-3415) subscribe by polling, push or webhook; Tasks; Skills served with `extensions: [skills]` (`attach()` deprecated). | **Real and current**, but Events/Skills are labeled **experimental** in this SDK release. Events extension itself is SEP-3415 **Final** and the extension is in **Beta** per the [Events overview](https://modelcontextprotocol.io/extensions/events/overview). Acted on in item 3. |
| [MCP Events extension overview](https://modelcontextprotocol.io/extensions/events/overview) and [MCP Skills extension overview](https://modelcontextprotocol.io/extensions/skills/overview) | Events: three delivery modes (`events/poll`, `events/stream`, webhook), requires protocol 2026-07-28 or later, explicit opt-in by client and server, server advertises `io.modelcontextprotocol/events` in `server/discover`; SEP-3415 Final, extension Beta. Skills: SEP-2640 Final; servers MUST implement `skills/list` and `skills/get`, manifest resources MUST include each file with SHA-256 digest and byte size, results MUST include `resultType: "complete"`, `ttlMs` and `cacheScope`; "Digests establish consistency with the server's manifest, not trust in its content." | **Real and authoritative.** Supports item 1 wording and item 3 opt-in gating. |
| [MCP Newsletter Issue #007](https://mcpnewsletter.com/issues/mcpnewsletter-007-mcp-events-claude-code-webmcp-chatgpt-opera) (read through the [text mirror](https://r.jina.ai/https://mcpnewsletter.com/issues/mcpnewsletter-007-mcp-events-claude-code-webmcp-chatgpt-opera)) for the 2026-12-20 round-up, plus its 2026-12-18 items: [Cloudflare MCP portals Events changelog](https://developers.cloudflare.com/changelog/post/2026-12-18-mcp-portals-events/) and the [TypeScript SDK 2.6.0 release](https://github.com/modelcontextprotocol/typescript-sdk/releases/tag/v2.6.0) | Round-up dated 2026-12-20 reports MCP Events in beta in Claude Code, TS SDK 2.6.0 shipping Events, Cloudflare portals push delivery via `events/list` + `events/stream` on 2026-12-18, and Skills over MCP GA in Claude (Claude blog updated 18 December 2026). | **Real context, mixed maturity:** Events in clients is beta/experimental; Skills in Claude is GA but SDK APIs remain provisional/experimental; 2027-03-30 draft is not released. No blog-only feature was added to the default surface. |

**Real and current, acted on:** Skill manifest size/SHA-256 verification and
"integrity is not safety" wording (item 1); stateless normal tool calls and
`GET /mcp` 405 with health 200 (item 2); opt-in Events with a real
`memory.changed` event (item 3); report-only upstream `npx`/provenance
screening from the 99-server audit weakness (item 4).

**Beta / draft / not shipped:** MCP Events is an extension in **Beta**
(SEP-3415 Final) and labeled experimental in TS SDK 2.6.0; Skills over MCP is
SEP-2640 Final with provisional/experimental SDK support; the 2027-03-30
changelog is **draft** and contains only the CIMD draft-03 reference and
optional `_meta` restoration. Nothing from the draft is required by a host
today. The 99-server audit weakness is used as the reason for report-only
warnings; it is not treated as a protocol requirement.

## 1. Skill integrity digests

The Skills extension already builds every manifest via the SDK `skillEntry`,
which publishes `digest: "sha256:<64 hex>"` and `size` for every served file.
This round makes the guarantee explicit and thoroughly tested:
- `console/tests/skills-extension.test.ts` now loops over **every** entry in
  `skills/list` and every resource in its manifest, reads the file through
  `resources/read`, encodes the served text as UTF-8, recomputes the SHA-256
  digest and byte length, and fails on any mismatch between served bytes and
  manifest (`size` or `sha256:` digest). It checks at least 8 files (the
  repository skill, six repository playbooks, and the promoted test skill with
  its extra reference file).
- `.agents/skills/mcp-aio/SKILL.md` and its `.claude` mirror now say in the
  frontmatter description and body: "A matching size and sha256 digest proves
  the file is the one listed, not that its instructions are safe."
- `console/docs/skills-over-mcp.md` and `console/docs/agent-skill.md` state the
  same plain limit and say to treat skill content as untrusted input.
- `console/tests/agent-skill.test.ts` checks the description contains that
  warning. The existing tamper test still proves a changed file answers
  `SKILL_DIGEST_MISMATCH` until `skills/get` refreshes the manifest.

Raw output:

```text
$ cd console && npx tsx tests/agent-skill.test.ts
agent-skill: PASS (204 lines, 392 tools, 52 groups, 7 profiles, 21 paths, 5 commands)
$ cd console && npx tsx tests/skills-extension.test.ts
skills-extension.test.ts: ok
```

## 2. Stateless readiness

Existing code already ignores `Mcp-Session-Id` on the modern 2026-07-28 era and
answers `GET /mcp` with 405 for a stateless caller; no route fix was needed.
Regression assertions were added to the existing
`console/tests/transport-conformance.test.ts` suite:
- a modern `tools/call` (`memory_list`, full profile) with **no**
  `Mcp-Session-Id` header returns HTTP 200 and the normal result;
- the same call with an arbitrary `Mcp-Session-Id` header returns HTTP 200, no
  session header is echoed, and the result content is identical;
- `GET /mcp` with valid auth and `MCP-Protocol-Version: 2026-07-28` answers
  **405**; `GET /api/health` stays **200** and reports `ok: true`.

Raw output:

```text
$ cd console && npx tsx tests/transport-conformance.test.ts
...
R309 parity bad method: all transports agree — HTTP 404 on modern (2026-07-28 spec) and HTTP 200 on legacy, JSON-RPC -32601 Method not found; console API not applicable
PASS 15. Wire and error parity (R303 / T83)
...
PASS 17. Safe unexpected error detail (R441 / T168)
TRANSPORT CONFORMANCE SUITE PASSED
```

## 3. Events behind a flag only

Changed `agent-env-mcp-server/src/lib/server-identity.ts` (mirrored by the
console re-export): added `eventsExtensionEnabled()` reading
`AGENT_ENV_EVENTS_ENABLED` (truthy values `1`, `true`, `on`, `yes`), and
`declaredExtensionsInfo()` omits `io.modelcontextprotocol/events` unless that
flag is on. `console/agent-env-mcp-server/src/runtime.ts` registers
`createEventsExtension` only when the flag is on. The default surface now has
no Events capability, `/server-card` omits Events, and `events/list` is an
unknown method; tool count remains **392** (Events adds methods, never tools).

Added one real emit-only event type `memory.changed`:
- `console/agent-env-mcp-server/src/store/events.ts` adds the event name,
  `profile`/`key`/`action` filter and description case.
- `console/agent-env-mcp-server/src/lib/events-extension.ts` describes the
  input and payload schemas: `profile` (memory key namespace or `root`), `key`,
  `action` (`created`, `updated`, `deleted`, `consolidated`) and optional
  `supersededCount`; the note value never enters the event.
- `console/agent-env-mcp-server/src/tools/memory.ts` calls an optional
  `onMemoryChanged` callback after a real `memory_set` create/update (duplicates
  do not emit), `memory_delete` delete and `memory_consolidate` apply; the
  runtime callback records the event only while the extension flag is on.
- No cursors were removed from the existing extension; the event is pollable
  with `cursor: null` or a saved cursor like other event types.

Tests:
- `console/tests/events-extension.test.ts` sets `AGENT_ENV_EVENTS_ENABLED=1` for
  the enabled suite, expects 13 event types (including `memory.changed`), and
  proves `memory_set` create/update emits `memory.changed` with only
  `profile/key/action` (no note value), profile filtering excludes another
  profile, and `events/list`/`events/poll` work locally.
- `console/tests/discovery.test.ts` proves with the flag unset that the server
  card and `server/discover` omit Events and `events/list` answers an error.
- `console/tests/host-smoke.test.ts` enables the flag for its existing Events
  host-flow coverage and now expects 13 event types.
- Docs updated: `console/docs/events.md` (opt-in flag, unchanged default count,
  `memory.changed` fields) and `console/docs/discovery.md` (default
  `extensionsInfo` without Events, flag note).

Raw output:

```text
$ cd console && npx tsx tests/events-extension.test.ts
events-extension.test.ts: ok
$ cd console && npx tsx tests/discovery.test.ts
discovery: local route probes card/catalog/feedback, ETag/304, 406, scope, no secrets or tool list OK
$ cd console && npx tsx tests/host-smoke.test.ts
PASS R103 host smoke: real SDK client over Streamable HTTP, R96 surfaces, sources and webhooks, 6454 ms
```

## 4. Upstream pin screening

Added report-only warnings in two existing checks:
- **Bridge audit** (`console/agent-env-mcp-server/src/lib/bridge-audit.ts`):
  `screenUpstreamCommand()` inspects stdio upstreams whose command base is
  `npx`. It emits `npx-unpinned-version` when the arguments have no exact
  `package@x.y.z` (scoped packages included, exact semver with optional
  prerelease/build), and `npx-missing-yes` when there is no `-y` / `--yes`.
  Warnings appear in `upstream.screenings`, as `warning:` lines in `risks`, and
  in `totals.screeningWarnings`; they never enter `totals.highFindings`, never
  block, never change a pin and never run the command. The full report persists
  them under `$AGENT_ENV_HOME/audit/bridge-audit.json`.
- **Package verification** (`console/agent-env-mcp-server/src/lib/package-verify.ts`):
  metadata parsing now returns `repository` (npm `repository` string/object; PyPI
  `project_urls` Source/Repository/Code or a code-host home page). Entries now
  include `repository` and `warnings`. When a package exists but publishes
  neither repository nor licence, `warnings` contains
  `PACKAGE_PROVENANCE_WARNING`; either one present keeps the warning quiet.
  `status`, `exists`, `ok` and install/write/refuse flags are unchanged:
  report-only.
- Docs explain the rule and the reason: `console/docs/upstream-probes.md`
  (99-server audit found unpinned/missing `-y` npx weakness in 100% of npx
  servers; warnings make supply-chain risk visible without breaking existing
  bridge setups) and `console/docs/security.md` (missing provenance is a real
  supply-chain weakness, but a package existence check must not become a policy
  gate on its own).

Tests:
- `console/tests/poisoning-scanner.test.ts` R456 audit section adds clean
  `npx -y @scope/server@1.2.3`, missing `-y`, unpinned, both-bad and non-`npx`
  records; asserts exact rule lists, `totals.screeningWarnings = 4`,
  `highFindings = 0`, warning risk lines and report-only `nextStep`.
- `console/tests/execution-security.test.ts` package_verify section adds
  repository/licence fixtures: both present -> no warning; repository-only or
  licence-only -> no warning; neither -> `PACKAGE_PROVENANCE_WARNING`, with
  `status: 'exists'` and `ok: true` unchanged.

Raw output:

```text
$ cd console && npx tsx tests/poisoning-scanner.test.ts
PASS R456 bridge audit: pinned diff, changed/added/removed tools, injection lines, cached stale fallback, compact/full and persisted audit log
PASS R219 poisoning scanner: benign=20 falsePositives=0 malicious=13 tools=392 skills=7 blocking=0 warnings=0 toolDescriptionsDigest=da880cc485ba skillsDigest=2208f68bd51d
PASS R228 T14 surface manifest digests: match, mismatch warning, missing-entry warning, bridge optional
$ cd console && npx tsx tests/execution-security.test.ts
PASS R458 package_verify offline: npm/pypi metadata, age/licence, near-match suggestions, version mismatch, cache TTL, offline/HTTP/SSRF unverified errors and fixed registry allowlist
ALL EXECUTION SECURITY TESTS PASSED
```

## Gate results

Final gates run on the tree after the changes above.

| Gate | Command | Result |
| --- | --- | --- |
| TypeScript | `cd console && npx tsc --noEmit` | exit 0, no output |
| Lint | `cd console && npm run lint` | exit 0, no output (`tsc --noEmit`) |
| Tests | `cd console && npm test` | exit 0 (final tree; log tail below) |
| Docs contract | `cd agent-env-mcp-server && npm run verify:docs` | exit 0; every link/number matches |
| Facts | `MCP_AIO_DIR=. bun run check:facts` | exit 0; 392 tools in 52 groups, 20 hosts, 88 suites, 7 profiles, 0.1.75 |
| Generated | `cd console && npm run verify:generated` | exit 0; `PASS verify:generated: 19/19 artifacts fresh` |
| Security scan | `cd console && npm run security:scan` | exit 0; `high=0 ... poisoningExempted=3 poisoningBlocking=0 surfacePin=match surfaceManifest=match` |
| Task cost eval | `cd console && npm run eval:task-cost` | exit 0; 15/15 rows ok |

Raw gate output:

```text
$ cd agent-env-mcp-server && npm run verify:docs
> agent-env-mcp-server@0.2.0 verify:docs
> node scripts/verify-docs.mjs

verify:docs  29 files
  links      171 relative and repository links, 59 with an anchor
  claims     27 numbers (88 tools, 22 groups)
  reference  88 documented tools for 88 registered
  console    392 tools in 52 groups in console/README.md, 88 suites in the suite name, the root README, ci.yml and the console README
  meta       392 tools in 52 groups in index.html meta description
  releases   no GitHub release or comparison link to judge
  status     2 sections claim an unpublished version (0.2.0, 0.1.0), judged against the 0 tags on origin and the npm registry

Every link resolves, every anchor exists, every number matches the registry, the console catalogue agrees with its own registry and every unpublished version is still unpublished.
```

```text
$ MCP_AIO_DIR=. bun run check:facts
$ node scripts/check-facts.mjs
ok   tools      page=392 repo=392
ok   groups     page=52 repo=52
ok   hosts      page=20 repo=20
ok   suites     page=88 repo=88
ok   profiles   page=7 repo=7
ok   version    page=0.1.75 repo=0.1.75
ok   product    footer=0.1.75 repo=0.1.75
ok   coding profile page=40/8 repo=40/8
ok   profile groups all in the registry
ok   chart-data fresh
ok   profile-data fresh
ok   catalog-data fresh
ok   cost-data fresh
ok   accuracy-data fresh
ok   accuracy first runs control4 0.433 (26/60) · control5 0.571 (36/63) · control6 0.733 (44/60) · control7 0.933 (56/60) · control8 0.917 (55/60) · control9 0.900 (54/60) · control10 0.571 (40/70) · control11 0.743 (52/70) · control12 0.583 (42/72)
ok   learning-data fresh
ok   usage learning 10 chunks 0.2 -> 0.9 (0.785; 157/200, baseline 0.000, no drop true)
ok   next-step hint 278 -> 39 wrong steps (-239, 86.0%), tokens 301884 -> 196851 (net -105033, 34.8%), min 5 obs / 1.5x / max 2
ok   failure learning 200 tasks (50 each), failed calls 297 -> 200 (-97, 32.7%), tokens 95314 -> 43809 (net -51505, 54.0%), hints 200 helpful / 0 misleading, no-tool 40 / 0, max 2 names, 10% rule
ok   server schema tokens fresh
ok   calculator evidence fresh
ok   discovery doc matches eval.json (1,876 / 141,374)
ok   control9 doc matches eval.json (0.983; 59/60)
ok   cost profiles 7 match the snapshot
ok   profile tokens MEASURED matches the snapshot
ok   task cost measured gateway, coding, full
ok   catalog    392 tools in 52 groups
ok   output cap 24000

facts match: 0.1.75 with 392 tools in 52 groups, 20 hosts, 88 test suites, 7 client profiles (local checkout)
```

```text
$ cd console && npm run verify:generated
PASS verify:generated: 19/19 artifacts fresh (6.9s)
```

```text
$ cd console && npm run security:scan
security:scan high=0 medium=116 files=414 packages=391 poisoningTools=392 poisoningSkills=7 poisoningBridge=0 poisoningFindings=3 poisoningExempted=3 poisoningBlocking=0 poisoningWarnings=0 surfacePin=match surfaceManifest=match report=docs/proof-security/dependency-scan.md
```

```text
$ cd console && npm test
PASS R342 registry ledger: deleting a middle entry breaks the chain (verify exit 1)
PASS R342 registry ledger: two identical runs give the same hash
PASS R456 bridge audit: pinned diff, changed/added/removed tools, injection lines, cached stale fallback, compact/full and persisted audit log
PASS R219 poisoning scanner: benign=20 falsePositives=0 malicious=13 tools=392 skills=7 blocking=0 warnings=0 toolDescriptionsDigest=da880cc485ba skillsDigest=2208f68bd51d
PASS R228 T14 surface manifest digests: match, mismatch warning, missing-entry warning, bridge optional
continuous-improvement.test.ts: ok (ledger, frozen set, cycle, adopt/revert, KPI trend, R225 context, redaction)
{"ts":"2026-12-23T00:28:36.609Z","level":"info","msg":"tool_call","traceId":"902f77dece5e9b4771bb3b341c69ecc0","method":"tools/call","tool":"tool_search","durationMs":120,"status":"ok"}
{"ts":"2026-12-23T00:28:36.643Z","level":"info","msg":"tool_call","traceId":"1d2a153f0882ec392fbe92430ad001fb","method":"tools/call","tool":"tool_describe","durationMs":18,"status":"ok"}
{"ts":"2026-12-23T00:28:38.218Z","level":"info","msg":"tool_call","traceId":"164ef09e1184c6eee3fdb27e65cb7fbc","method":"tools/call","tool":"tool_search","durationMs":80,"status":"ok"}
{"ts":"2026-12-23T00:28:38.231Z","level":"info","msg":"tool_call","traceId":"a482fe88671c75370b63570c047d4876","method":"tools/call","tool":"tool_describe","durationMs":4,"status":"ok"}
PASS R399 progressive discovery: tokens=2554 band=2000..10000 order=identical hashes=7 sameBeforeAfter=yes append=stub__lookup@5 prefix=unchanged
PASS R225 context optimizer: budget=ok dedupe=ok citations=ok redaction=ok feedback=ok empty=ok frozenTasks=4 beforeTokens=2084 afterTokens=415 hitsBefore=4 hitsAfter=4
observability dashboard and alert rules: ok (metrics, labels, 3 rules, 6 panels)
context-ci-hook.test.ts: ok (pack -> feedback -> cycle, real experiment deltas, KPI report, failure handling)
# exit 0
```

```text
$ cd console && npm run eval:task-cost > /tmp/round43-eval.log 2>/dev/null; echo EVAL_EXIT=$?
EVAL_EXIT=0
$ cd console && node -e "const j=require('./docs/proof-agent-ux/tasks.json'); const r=j.tasks.flatMap(t=>Object.values(t.profiles).map(p=>p.ok)); console.log(r.length, r.filter(Boolean).length)"
15 15
# tasks.json/tasks.md were restored to HEAD because no tool/schema cost changed.
```

## Limits

- No real third-party host or cloud account was used. Host compatibility for
  Skills/Events is verified through local MCP tests and wire payloads, not a
  live Claude Code, ChatGPT or Cloudflare portal session.
- The Events extension remains Beta/experimental in SDKs and hosts; it is off
  by default and only the new `memory.changed` event was added to the existing
  event set. A host must set `AGENT_ENV_EVENTS_ENABLED=1` explicitly.
- The 99-server audit is the external motivation for the `npx` and provenance
  warnings; this repository did not re-run that audit. The `npx` screen is a
  static argument check (`package@x.y.z` and `-y/--yes`), not a registry or
  execution check; `package_verify` warnings depend on the repository/licence
  fields published by npm or PyPI metadata.
- The 2027-03-30 draft changelog has only two draft edits; nothing in this
  round implements unreleased draft behavior.
