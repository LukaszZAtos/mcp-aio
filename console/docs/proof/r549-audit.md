# R549 audit — marketplace, six-host agent simulation and universal dry-run

Date: 2026-12-27. Version stays **0.1.75** (no `npm publish`, no tags, no force
push). Base: `main` after R548 (`3e9f8065`). Three scopes delivered: (1) skill
and template marketplace in the console, (2) deterministic six-host external
agent simulator with a CI end-to-end suite, (3) universal dry-run for every
state-changing tool with an enforced coverage test (uncovered = 0).

## 1. Skill and template marketplace

Files:

- `console/agent-env-mcp-server/src/lib/skill-marketplace.ts` — catalog
  aggregation, deterministic 0-100 score, signature state from
  `SkillProvenanceStore` pins/drift, version history from `SkillStore`, local
  catalog (JSON and `SKILL.md` folders), cached repo/URL entries from
  `SourceStore`, install/uninstall and source add helpers.
- `console/server.ts` — routes registered before `/api/skills/:slug`:
  `GET /api/skills/marketplace`, `GET /api/skills/marketplace/entry/:id`,
  `POST /api/skills/marketplace/install`,
  `POST /api/skills/marketplace/uninstall`,
  `POST /api/skills/marketplace/sources`,
  `DELETE /api/skills/marketplace/sources/:id`.
- `console/src/components/SkillMarketplacePanel.tsx` + lazy mount in
  `console/src/views/SkillsGateView.tsx` — list with source, version, signature
  and score badges; preview content; version history; install/uninstall; source
  list and add/remove form.
- `console/scripts/i18n-base.json` and
  `console/scripts/i18n-{de,es,fr,uk}/part-r549-marketplace.json` — 56 new
  `r549.market.*` keys; six console catalogs rebuilt.
- `console/tests/skill-marketplace.test.ts` — real server boot, local JSON and
  `SKILL.md` catalog, template list/detail/versions, install/uninstall,
  idempotent install, pin drift signature, repo source add/cache/install/remove,
  error paths. Result:
  `PASS skill marketplace: entries=9 templates=6 local=2 repo=1 signed=1`.

Coverage: installed skills, 6 playbooks, local catalog, cached GitHub/Git repo
and URL/skills-sh entries. Signature: pin verified/drifted/missing or unsigned;
catalog-local signature accepted. Score: identity 5 + description 10 +
instructions 30 + versions 15 + signature 20 + provenance 10 + files 10 = 100.

## 2. External agent simulator (six hosts)

Files:

- `console/scripts/external-agent-simulator.mts` — boots the real console server
  on loopback with a temporary home/workspace and local webhook receiver, then
  runs the complete client path for `claude-code`, `claude-desktop`, `cursor`,
  `vscode`, `mcp-inspector` and `opencode`:
  `tools/list` (400 tools, MCP Apps `_meta.ui.resourceUri`) -> `mcp_apps_status`
  structured call + `resources/read` (`text/html;profile=mcp-app`, HTML5) ->
  MRTR `memory_delete` (`input_required`, `requestState`, retry with
  `inputResponses.approve`, deleted note confirmed gone) -> OAuth discovery,
  RFC 7591 registration, PKCE S256 authorize, passcode login, consent, token
  exchange, `tools/list` and read-only call with `mcp:call` -> `events/stream`
  active frame + `events/subscribe` webhook subscription + `submit_feedback`
  -> `notifications/events/event` -> `events/unsubscribe`.
- `console/docs/proof/r549-external-agent-simulation.json` — deterministic report
  (no timestamps, tokens, client ids, codes, subscription ids or feedback ids).
  Summary: `hosts=6`, `okHosts=6`, `allOk=true`, steps
  `list, call, mcpApps, elicitation, oauth, events`.
- `console/tests/external-agent-simulator.test.ts` — reruns the simulator and
  requires `assert.deepEqual(actual, expected)` against the committed report.
  Result: `PASS external-agent-simulator: hosts=6 ok=6 deterministic=true`.
- `console/docs/external-agent-simulator.md`.

No external network is used; only loopback HTTP and the local receiver. The
suite is its own planned command (`tsx tests/external-agent-simulator.test.ts`)
in shard 4.

## 3. Universal dry-run

Files:

- `console/agent-env-mcp-server/src/lib/dry-run.ts` — `DRY_RUN_ARG`,
  `DRY_RUN_FORMAT`, `toolNeedsDryRun`, `hasDryRunRequest`, `hasDryRunFalse`,
  `stripDryRunArg`, `buildDryRunPreview`, `dryRunPreviewSchema`.
- `console/agent-env-mcp-server/src/runtime.ts` — generic gate in `guarded`
  before validation, policy, approval, irreversible guard and handler; native
  `dryRun` tools keep their own path; `dryRun: false` is stripped; a Standard
  Schema wrapper for output validation accepts the preview while advertising the
  original `tools/list` output schema (so tool surface, digest, schema tokens,
  prefix hashes and snapshot are unchanged).
- `console/tests/dry-run.test.ts` — boots the real server, calls every
  non-read-only tool with `{ dryRun: true }`, requires an empty uncovered list,
  proves `memory_set` and `fs_write` dry-run changes nothing and real calls work.
  Result:
  `PASS dry-run coverage: required=212 native=3 generic=209 uncovered=0`.
- `console/docs/dry-run.md`.

Preview contract: `{ ok: true, dryRun: true, format: "mcp-aio-dry-run-v1",
tool, executed: false, wouldExecute: true, argumentKeys, argumentBytes,
argumentsDigest, annotations, note }`. Requirement satisfied: every tool with a
side effect has a dry-run path, enforced by a test whose uncovered list is 0.

## 4. Round gates

| Gate | Result |
| --- | --- |
| `npx tsc --noEmit` (console) | 0 errors |
| `npx tsx tests/dry-run.test.ts` | PASS required=212 native=3 generic=209 uncovered=0 |
| `npx tsx tests/skill-marketplace.test.ts` | PASS entries=9 templates=6 local=2 repo=1 signed=1 |
| `npx tsx tests/external-agent-simulator.test.ts` | PASS hosts=6 ok=6 deterministic=true |
| `npx tsx tests/test-plan.test.ts` | PASS 8/8 (plan now 96 commands) |
| full `npm test` | PASS: 96 commands in 497 s (exit 0), including dry-run, marketplace and simulator suites |
| `npm run i18n:gate` (console) | OK: 127 UI files + server files, 109 allowlisted texts, 4 allowlisted paths |
| `npm run security:scan` (console) | high=0, medium=126, 400 tools, surfacePin=match, surfaceManifest=match |
| `npm run verify:generated` (console) | 22/22 fresh after final build-id write |
| `npm run check:facts` (root) | match: 0.1.75, 400 tools in 53 groups, 20 hosts, 88 suites, 7 profiles |
| `node agent-env-mcp-server/scripts/verify-docs.mjs` (root) | PASS: every link/anchor/number matches; no unpublished version exposed |
| `node scripts/chunk-report.mjs --check-budget` (console) | PASS: 53/53 routes; `call-health` 138 787 B <= 139 799 B; `reflections` 144 762 B <= 150 363 B |
| `node scripts/build-id.mjs --write/--check` (root) | written `5cf7e60460eac30c`, then `--check` PASS after final edits |
| `npm run check:screenshots` (root) | PASS after capture-hero for the new UI (`R549` commit) |
| root `npm run build` | PASS (vite build + postbuild + inline-css + check-images + check-budget) |

Tool surface after R549: still 400 tools in 53 groups; `tools/list` bytes,
`toolsDigest`, `surface-pin.json`, context-cost prefix hashes and
`tools-snapshot.json` unchanged (the Standard Schema wrapper returns the
original JSON schema). No new runtime dependency was added.

## 5. CI

Pushed to `main`: `da87660e` (R549 feature, marketplace, simulator, dry-run,
docs, proof) and `02f9066f` (localized hero screenshots and final build id
`5cf7e60460eac30c`). CI run **52188324143** on `02f9066f` completed with
**32/32 jobs success** (all four console test shards, typecheck/gates, widths
shards, dependency/surface scan, container image, root site checks). There was
no `actions/checkout` stall, so no `workflow_dispatch` rerun was needed.

## 6. Limits and follow-ups for R550

- Marketplace source sync and signature verification of catalog manifests stay
  delegated to the existing source sync and signed provenance install flows;
  the marketplace only reads cached content and never fetches the network.
- The simulator uses loopback and the test-environment webhook switch; a real
  external host matrix and remote OAuth client compatibility stay outside CI.
- A dry-run preview is a plan, not a validation oracle: tools with required
  fields still answer a dry-run plan with `{ dryRun: true }` instead of input
  validation errors, because the gate runs before validation; callers that want
  a schema check should send a real call or use `tool_describe`.
