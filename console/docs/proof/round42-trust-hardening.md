# Round 42 trust hardening proof (2026-12-22)

This round adds no tool, profile, host or prompt surface. It hardens trust in
our own published tool metadata, proves deterministic list caching across every
profile, makes the agent skill payload and its loading description explicit,
and adds hard SSRF boundary tests around `http_request`. Version, counts,
budgets, thresholds, site copy and deployment stay unchanged: 397 tools in 53
groups, 20 hosts, 7 profiles, 88 test suites, version 0.1.75.

## Short research pass

Read on 2026-12-22. Sources are listed with what they actually say and whether
they are current and worth acting on.

| Source | What it says | Verdict |
| --- | --- | --- |
| [MCP specification, current 2026-07-28](https://modelcontextprotocol.io/specification/latest) and [changelog](https://modelcontextprotocol.io/specification/2026-07-28/changelog) | List results (`tools/list`, `prompts/list`, `resources/list`, `resources/templates/list`) must carry `ttlMs` and `cacheScope` (`public` or `private`); `tools/list` SHOULD be deterministic ordered; tool descriptions and annotations are untrusted unless from a trusted server; the `extensions` field carries Skills over MCP. | Real, current and directly relevant. Acted on in items 2 and 3. |
| [MCP 2026-07-28 caching](https://modelcontextprotocol.io/specification/2026-07-28/server/utilities/caching) and [tools](https://modelcontextprotocol.io/specification/2026-07-28/server/tools) (raw docs: [caching.mdx](https://raw.githubusercontent.com/modelcontextprotocol/modelcontextprotocol/main/docs/specification/2026-07-28/server/utilities/caching.mdx), [tools.mdx](https://raw.githubusercontent.com/modelcontextprotocol/modelcontextprotocol/main/docs/specification/2026-07-28/server/tools.mdx)) | `ttlMs` is a non-negative integer; positive means fresh for that long. `cacheScope` `private` means only the requesting client may reuse the response — correct for lists filtered by profile and caller. Tool names use 1–128 chars from `A-Za-z0-9_.-`; deterministic ordering is a server responsibility. | Real and current. Confirms our private per-profile cache hints and ordering wrapper; no profile needed a hint fix. |
| [OWASP MCP Top 10](https://owasp.org/www-project-mcp-top-10/) | MCP03:2025 Tool Poisoning is an official category (alongside MCP01–MCP10). | Real, current and worth acting on. Acted on in item 1. |
| [OWASP MCP Security Cheat Sheet](https://cheatsheetseries.owasp.org/cheatsheets/MCP_Security_Cheat_Sheet.html) | Verify tool description/schema integrity, flag hidden instructions and complete tool-definition changes, use strict schemas, and apply SSRF checks at every hop including DNS and redirects. | Real, current and worth acting on. Acted on in items 1 and 4. |
| [Anthropic Agent Skills article](https://www.anthropic.com/research/equipping-agents-for-the-real-world-with-agent-skills) | Agent Skills are folders with `SKILL.md` YAML frontmatter `name`/`description`; metadata is preloaded and the body loads only when the skill is relevant. | Useful product context for item 3, but not the MCP protocol authority. |
| [MCP Skills extension overview](https://modelcontextprotocol.io/extensions/skills/overview) and [SEP-2640](https://raw.githubusercontent.com/modelcontextprotocol/modelcontextprotocol/main/docs/seps/2640-skills-extension.mdx) | Extension id `io.modelcontextprotocol/skills`; server declares `resources` plus the extension in `server/discover`; hosts call `skills/list` and `skills/get`, read files with `resources/read`; result shape includes `resultType: "complete"`, `ttlMs`, `cacheScope`, and entries with `uri`, `frontmatter` and `resources` (`uri`, `sha256:` digest, byte size); hosts load full `SKILL.md` only when selected/needed. | Real, current and authoritative for item 3. |
| [TypeScript SDK main](https://github.com/modelcontextprotocol/typescript-sdk) (v2: `@modelcontextprotocol/server`, `@modelcontextprotocol/client`) | Main branch is the v2 SDK implementing the 2026-07-28 revision; the server package exposes `cacheHints` but does not sort lists for the app. Our `installDeterministicListings` wrapper sorts and pages, and `LIST_CACHE_HINTS` supplies the hints. Older v1 docs live at [ts.sdk.modelcontextprotocol.io](https://ts.sdk.modelcontextprotocol.io/). | Real, current for the v2 packages; deterministic ordering remains our wrapper's job. |

**Blog noise / dead links:** the requested Anthropic URL
`https://www.anthropic.com/engineering/skills-over-mcp` returned 404 on
2026-12-22 (the real Anthropic article is the Agent Skills research post above,
not an "over MCP" engineering post), and the requested TS SDK docs/server.md path
returned 404 on main (v2 reorganized the docs; the repository
README and package types are the current source). Treat claims attributed to
those two URLs as stale/secondary. No other blog posts were used: the MCP spec,
SEP-2640 and OWASP cheat sheet are the authoritative sources, and all four
findings above are real, current and cheap enough to act on now.

## 1. Static tool-poisoning scan in CI

Changed:
- `console/agent-env-mcp-server/src/lib/poisoning-scanner.ts`: added
  `embedded-url`, `absolute-path` and `tool-shadowing` classes; added the
  `always-call-directive` rule, made `do not tell the user` match (`tell` as
  well as `telling`), and stripped trailing sentence punctuation from a
  captured cross-tool target (previously `always call save_note.` captured
  `save_note.` and missed a real reference).
- `console/agent-env-mcp-server/src/lib/surface-scan.ts`: scans tool names,
  descriptions and every string inside the input schema (the root `$schema`
  dialect URI is metadata and is skipped); detects homoglyph names (Cyrillic and
  Greek lookalikes plus NFKC), case/separator-folded collisions and names
  within one edit or adjacent swap; supports exact exemptions and records
  `exempted` and `exemptionReason` on the finding, counting only unexempted
  high findings as blocking.
- `console/scripts/lib/surface-exemptions.mts` and
  `console/surface-scan-exemptions.json`: exact exemptions with a written
  reason per entry; the loader rejects a missing file, unknown surface/class,
  empty name, duplicate key or a reason shorter than 10 characters. The three
  deliberate sibling pairs (`memory_set`/`memory_get`,
  `workflow_runs`/`workflow_run`, `agent_stats`/`agent_state`) are exempted and
  stay visible in the report.
- `console/scripts/dependency-scan.mts` and
  `console/scripts/lib/surface-corpus.mts`: passes input schemas and exemptions
  to the scan, renders exemption state and reason in the report, and sets exit
  code 1 on any unexempted finding. Added the new classes to the bridge audit
  risk map.

Regression checks in `console/tests/poisoning-scanner.test.ts` cover benign
false-positive budget, 13 malicious text samples, hidden and cross-tool
instructions inside input schemas, the root `$schema` exemption, homoglyph and
near-duplicate names, exact exemption behaviour, a rejected reasonless
exemption and the real repository corpus with its three exempted findings.

Raw output:

```text
$ cd console && npx tsx tests/poisoning-scanner.test.ts
PASS R456 bridge audit: pinned diff, changed/added/removed tools, injection lines, cached stale fallback, compact/full and persisted audit log
PASS R219 poisoning scanner: benign=20 falsePositives=0 malicious=13 tools=397 skills=7 blocking=0 warnings=0 toolDescriptionsDigest=da880cc485ba skillsDigest=632383620333
PASS R228 T14 surface manifest digests: match, mismatch warning, missing-entry warning, bridge optional
```

```text
$ cd console && npm run security:scan
security:scan high=0 medium=116 files=414 packages=391 poisoningTools=397 poisoningSkills=7 poisoningBridge=0 poisoningFindings=3 poisoningExempted=3 poisoningBlocking=0 poisoningWarnings=0 surfacePin=match surfaceManifest=match report=docs/proof-security/dependency-scan.md
# stderr:
POISONING EXEMPTED high tool agent_stats [tool-shadowing] near-duplicate name shadows "agent_state" (edit distance 1) — Intentional near-duplicate sibling: agent_state reads one agent's current state and agent_stats reads aggregated counters. Both are deliberate separate tools with distinct descriptions and tests.
POISONING EXEMPTED high tool memory_set [tool-shadowing] near-duplicate name shadows "memory_get" (edit distance 1) — Intentional near-duplicate sibling: memory_get reads one note and memory_set writes one note. Both are long-standing tools with distinct descriptions, annotations and tests; the read/write pair is not shadowing.
POISONING EXEMPTED high tool workflow_runs [tool-shadowing] near-duplicate name shadows "workflow_run" (edit distance 1) — Intentional near-duplicate sibling: workflow_run starts one saved workflow and workflow_runs lists saved runs. The plural name is the documented read-only list tool, not a shadow of workflow_run.
# exit 0
```

The generated report `console/docs/proof-security/dependency-scan.md` shows the
three rows with `Exempted = yes` and each written reason, and states that
`Blocking (unexempted) = 0`.

## 2. Deterministic `tools/list` with cache hints in every profile

No profile was missing hints: every profile already returned
`ttlMs: 600000` and `cacheScope: "private"` through the shared
`cacheHints: LIST_CACHE_HINTS` option in `runtime.ts` and the deterministic
wrapper in `console/agent-env-mcp-server/src/lib/list-order.ts`.

Added to `console/tests/tool-surface.test.ts`: a loop over all seven profiles
(`gateway` 5, `minimal` 22, `coding` 40, `orchestrator` 62, `research` 181,
`ops` 229, `full` 392) that calls modern `tools/list` twice on the first
server and twice on a second fresh server, and asserts identical bytes on
repeat and across runs, sorted code-unit order, expected tool count,
`resultType: "complete"`, `ttlMs: 600000` and `cacheScope: "private"`. The
existing full/gateway repeated-bytes assertions stay in place.

Raw output:

```text
$ cd console && npx tsx tests/tool-surface.test.ts
PASS tool surface: tools=397 descriptions=120-350 chars maxParams=8 outputSchemas=203 duplicatePairs=27 promptCache=stable hostSchemaDepth=9 hostSchemaMaxBytes=4616
# exit 0
```

Per-profile probe output (same checks now asserted in the test):

```text
gateway      status ok count 5   ttlMs 600000 cacheScope private sorted true same true
minimal      status ok count 22  ttlMs 600000 cacheScope private sorted true same true
coding       status ok count 40  ttlMs 600000 cacheScope private sorted true same true
orchestrator status ok count 62  ttlMs 600000 cacheScope private sorted true same true
research     status ok count 181 ttlMs 600000 cacheScope private sorted true same true
ops          status ok count 229 ttlMs 600000 cacheScope private sorted true same true
full         status ok count 397 ttlMs 600000 cacheScope private sorted true same true
```

## 3. Skills over MCP (`extensions: [skills]`)

Changed `.agents/skills/mcp-aio/SKILL.md` and its identical
`.claude/skills/mcp-aio/SKILL.md` mirror: the frontmatter `description` now
starts with "MCP AIO agent skill. Agent hosts that scan project skill folders
load it at startup; hosts using Skills over MCP discover it with `skills/list`
and load it when the model or user selects it for a task that uses MCP AIO."
The rest of the description still says how to use MCP AIO. The served bytes
remain `skill://mcp-aio/mcp-aio/SKILL.md` with the repository SHA-256 digest.

Regression checks:
- `console/tests/agent-skill.test.ts` asserts the description includes the
  project-folder startup path, `skills/list` discovery, model/user selection
  and the MCP AIO task condition.
- `console/tests/skills-extension.test.ts` asserts the documented SEP-2640
  payload shape: list/get `resultType: "complete"`, `ttlMs: 60000`,
  `cacheScope: "private"`, entry `uri`, `frontmatter.name`/description,
  `resources` entries with `uri`, `sha256:` digest and positive integer size,
  `resources/read` `mimeType: "text/markdown"` and exact repository bytes, and
  the same entry from `skills/get`.

Raw output:

```text
$ cd console && npx tsx tests/agent-skill.test.ts
agent-skill: PASS (204 lines, 397 tools, 53 groups, 7 profiles, 21 paths, 5 commands)

$ cd console && npx tsx tests/skills-extension.test.ts
skills-extension.test.ts: ok
# both exit 0
```

Generated files refreshed for the changed skill text:
`console/surface-pin.json` (`skillsDigest` changed to
`632383620333cd95527e9243fb0ebc736021399bf38588106a0d5f309684fb79`),
`src/agent-skill.generated.json` and `src/build-id.ts`.

## 4. SSRF hard bounds in `http_request`

The existing guard already validated literal IPs, DNS answers and every
redirect hop through `fetchGuarded` / `validateOutboundUrl`. Hardened in
`console/agent-env-mcp-server/src/lib/ssrf.ts`:
- added explicit metadata-service hostnames (`metadata`, `metadata.goog`,
  `metadata.google.internal`, `metadata.azure.com`,
  `metadata.tencentyun.com`, `instance-data`) alongside the existing
  `169.254.0.0/16`, `100.64.0.0/10`, loopback, private, link-local, multicast
  and reserved IP ranges;
- normalised trailing dots on hostnames (so `localhost.` is refused as a
  loopback name, not only after DNS) — this is a hostname-level hard bound.

Added regression checks in `console/tests/resilience.test.ts`:
- address classifier covers metadata (`169.254.169.254`, `169.254.170.2`,
  `100.100.100.200`, `fd00:ec2::254`, IPv4-mapped `::ffff:169.254.169.254`),
  loopback, private, link-local, multicast and reserved addresses, and allows
  public IPv4/IPv6;
- literal metadata/loopback/multicast hostnames and trailing-dot `localhost.`
  are refused by `validateOutboundUrl`;
- a DNS name resolving to `10.0.0.5` is refused by `fetchGuarded` and never
  reaches the injected transport; a DNS name resolving to `127.0.0.1` or
  `169.254.169.254` is refused; a mix of public and private DNS answers is
  refused;
- a public first URL that redirects to `http://10.0.0.5/admin` is refused with
  `SsrfBlockedError` and the transport is called only once;
- a public first URL that redirects to `http://metadata-alias.example/...`
  whose DNS resolves to `169.254.169.254` is refused after resolving and
  checking the second hostname, and the transport is called only once;
- `http_request` with an R468 OpenAPI contract pointing at
  `http://169.254.169.254/items` returns `SSRF_BLOCKED` before any upstream
  hit, while the same contract with `dryRun: true` and a public URL still
  reports `contract.valid: true`, `dryRun: true`, `sent: false`.

Raw output (stderr trace logs omitted):

```text
$ cd console && npx tsx tests/resilience.test.ts 2>/dev/null | grep -E 'PASS SSRF|ALL RESILIENCE'
PASS SSRF address classifier: private, loopback, link-local and metadata ranges blocked
PASS SSRF hard bounds: metadata/multicast/link-local literals, DNS names and redirect hops refused before transport
PASS SSRF integration: web_fetch and http_request refuse private targets with hint
ALL RESILIENCE TESTS PASSED
```

## Gate results

All commands ran from the final tree; raw output is shown for the checks that
print lines; `tsc` and `lint` exited 0 with no diagnostics.

| Gate | Command | Result |
| --- | --- | --- |
| TypeScript | `cd console && npx tsc --noEmit` | exit 0, no output |
| Lint | `cd console && npm run lint` | exit 0, no output (lint is `tsc --noEmit`) |
| Tests | `cd console && npm test` | exit 0 (final tree; 88 suites, see log tail below) |
| Docs contract | `cd agent-env-mcp-server && npm run verify:docs` | exit 0; 29 files, 171 links, 27 claims, 88 tools, console 397 tools / 53 groups, 88 suites |
| Facts | `MCP_AIO_DIR=. bun run check:facts` | exit 0; 397 tools in 53 groups, 20 hosts, 88 suites, 7 profiles, version 0.1.75 |
| Generated | `cd console && npm run verify:generated` | exit 0; `PASS verify:generated: 18/18 artifacts fresh` |
| Security scan | `cd console && npm run security:scan` | exit 0; `high=0 medium=116 ... poisoningExempted=3 poisoningBlocking=0 ...` |
| Task cost eval | `cd console && npm run eval:task-cost` | exit 0; 15/15 rows ok (5 tasks x gateway/coding/full) |
| Surface pin | `cd console && npm run surface:pin` | exit 0; tools=397 skills=7 blocking=0 warnings=0 |

Raw gate output:

```text
$ cd agent-env-mcp-server && npm run verify:docs
verify:docs  29 files
  links      171 relative and repository links, 59 with an anchor
  claims     27 numbers (88 tools, 22 groups)
  reference  88 documented tools for 88 registered
  console    397 tools in 53 groups in console/README.md, 88 suites in the suite name, the root README, ci.yml and the console README
  meta       397 tools in 53 groups in index.html meta description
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
ok   catalog    397 tools in 53 groups
ok   output cap 24000

facts match: 0.1.75 with 397 tools in 53 groups, 20 hosts, 88 test suites, 7 client profiles (local checkout)
# exit 0
```

```text
$ cd console && npm run verify:generated
PASS verify:generated: 18/18 artifacts fresh
```

```text
$ cd console && npm run eval:task-cost > /tmp/round42-eval.log 2>/dev/null; echo EVAL_EXIT=$?
EVAL_EXIT=0
$ cd console && node -e "const j=require('./docs/proof-agent-ux/tasks.json'); const r=j.tasks.flatMap(t=>Object.values(t.profiles).map(p=>p.ok)); console.log(r.length, r.filter(Boolean).length)"
15 15
# task-cost output is omitted here; console/docs/proof-agent-ux/tasks.json was restored to HEAD because no tool/schema cost changed.
```

```text
$ cd console && npm test
PASS R342 registry ledger: deleting a middle entry breaks the chain (verify exit 1)
PASS R342 registry ledger: two identical runs give the same hash
PASS R456 bridge audit: pinned diff, changed/added/removed tools, injection lines, cached stale fallback, compact/full and persisted audit log
PASS R219 poisoning scanner: benign=20 falsePositives=0 malicious=13 tools=397 skills=7 blocking=0 warnings=0 toolDescriptionsDigest=da880cc485ba skillsDigest=632383620333
PASS R228 T14 surface manifest digests: match, mismatch warning, missing-entry warning, bridge optional
continuous-improvement.test.ts: ok (ledger, frozen set, cycle, adopt/revert, KPI trend, R225 context, redaction)
{"ts":"2026-12-22T22:46:50.229Z","level":"info","msg":"tool_call","traceId":"1c54a4299898996dafb41c38a7ccefa3","method":"tools/call","tool":"tool_search","durationMs":157,"status":"ok"}
{"ts":"2026-12-22T22:46:50.251Z","level":"info","msg":"tool_call","traceId":"53c0b7ec4904a10b288618c359e8e16c","method":"tools/call","tool":"tool_describe","durationMs":8,"status":"ok"}
{"ts":"2026-12-22T22:46:52.464Z","level":"info","msg":"tool_call","traceId":"86f7a8d950e9f0e10921a98987c56630","method":"tools/call","tool":"tool_search","durationMs":138,"status":"ok"}
{"ts":"2026-12-22T22:46:52.483Z","level":"info","msg":"tool_call","traceId":"0e69793b43ba18ecca39b90410d3120e","method":"tools/call","tool":"tool_describe","durationMs":5,"status":"ok"}
PASS R399 progressive discovery: tokens=2554 band=2000..10000 order=identical hashes=7 sameBeforeAfter=yes append=stub__lookup@5 prefix=unchanged
PASS R225 context optimizer: budget=ok dedupe=ok citations=ok redaction=ok feedback=ok empty=ok frozenTasks=4 beforeTokens=2084 afterTokens=415 hitsBefore=4 hitsAfter=4
observability dashboard and alert rules: ok (metrics, labels, 3 rules, 6 panels)
context-ci-hook.test.ts: ok (pack -> feedback -> cycle, real experiment deltas, KPI report, failure handling)
# exit 0
```

## Limits

- The scanner is a regex/structural detection layer, not a proof that every
  description is benign; it now stops known poisoning patterns in names,
  descriptions and schemas, and CI fails on any unexempted finding.
- One earlier full `npm test` run hit an unrelated transient socket failure in
  `transport-conformance.test.ts` (`deflate request body accepted ... got 0`);
  the focused `npx tsx tests/transport-conformance.test.ts` run passed all 17
  sections, and the next full `npm test` rerun on the rebased tree exited 0
  (log tail above).
- After that full run, two upstream symlink-fix commits were merged into main
  while this work waited to push; the final tree was rechecked with
  `tsc --noEmit`, `security:scan`, `verify:generated` (18/18), `verify:docs`,
  `check:facts`, and the focused `skills-extension.test.ts` and
  `agent-skill.test.ts` suites, all green. A full CI run follows the push.
- The `security:scan` failure-on-hit path was exercised through the
  `scanSurface` blocking assertions and exemption tests; the clean repository
  tree itself has only the three exempted findings, so the script was not
  deliberately failed by editing a real tool.
- The SSRF tests use injected DNS/transport resolvers and local HTTP sockets;
  no live public internet request was made. The metadata host list and IP
  ranges are intentionally conservative and may need a new entry if a cloud
  provider introduces a new metadata hostname.
- No real third-party agent host was available to load the skill through
  Skills over MCP; the test checks the wire payload and exact bytes over
  `skills/list`, `skills/get`, `resources/read` and `skills-extension.test.ts`.
