# R409: app-only MCP Apps tool visibility

Date: 2026-12-20. Repository: `mcp-aio`, branch `main`, console version
`0.1.75` (measured by `check:facts`; not bumped). No publish, tag or force
push. No deploy workflow, release keys, site, console UI, auto-update or
federation code was changed. 387 tools in 52 groups, 88 suites, 7 client
profiles, 20 hosts and all gates/thresholds stay unchanged. The request calls
this round-36 item T132; the repo task table records T132 as R404, so the proof
uses the requested R409 number without claiming the table's T132 id.

## 1. Sources checked (all read 2026-12-20)

| Source | Date | What it documents |
| --- | --- | --- |
| [MCP Apps specification 2026-01-26](https://github.com/modelcontextprotocol/ext-apps/blob/main/specification/2026-01-26/apps.mdx) | stable spec 2026-01-26 | `_meta.ui.visibility` is an array of contexts; absent visibility defaults to `["model", "app"]`; `"app"` is required for an app call. |
| [Claude Code 2.1.353](https://github.com/anthropics/claude-code/releases/tag/v2.1.353) | 2026-12-18 | Adds app-only tools marked `_meta.ui.visibility: ["app"]`; they stay hidden from the model and `$.mcp.call` takes `{ asApp: true }` in the host Mods API. |
| [Inspector advisory GHSA-6977-jcvm-w66h](https://github.com/modelcontextprotocol/inspector/security/advisories/GHSA-6977-jcvm-w66h) | published 2026-12-11, patched 2.19.0 / 1.0.9 | An app host must reject app `tools/call` for a tool whose visibility excludes `"app"`; absent visibility defaults to `["model", "app"]`; explicit `["model"]` or `[]` is refused. |
| [ext-apps issue #738](https://github.com/modelcontextprotocol/ext-apps/issues/738) | still open 2026-12-20 | Proposed host-attested app-origin marker: `_meta["io.modelcontextprotocol/ui"] = { "initiator": "app" }`. |

Host agreement: Claude Code and Inspector both use the spec metadata shape
`_meta.ui.visibility: ["app"]`. They differ on the call-side signal (Claude
Code documents a local `asApp` API option; Inspector enforces visibility on the
host). This server uses the spec metadata shape and the proposed issue #738
marker to distinguish an app call from a model call.

## 2. Visibility shape before and after

Before (HEAD `79e146dc`): the only two places that produced the visibility
array were:

- `console/agent-env-mcp-server/src/mcp-apps/spec.ts`:
  `mcpAppsAttachedMeta(tool)` returned `{ ui: { resourceUri, visibility:
  ['model', 'app'] } }`;
- `console/agent-env-mcp-server/src/mcp-apps/tools.ts`: `mcpAppsToolMeta(tool)`
  returned the same `['model', 'app']` shape.

Measured today with an HTTP `tools/list` that declares MCP Apps: 387 tools,
11 of them carrying `_meta.ui` (3 `mcp_apps_*` + 8 attached read-only tools),
and every one of those 11 had `visibility: ['model', 'app']`. There was no
app-only opt-in and no server-side filter.

After:

- one producer, `mcpAppsUiMeta(resourceUri, options)` in
  `console/agent-env-mcp-server/src/mcp-apps/spec.ts` (used by both `mcpAppsAttachedMeta` and
  `mcpAppsToolMeta`); both old entry points still default to
  `MCP_APPS_DEFAULT_VISIBILITY = ['model', 'app']`;
- opt-in per tool: named constant `MCP_APPS_APP_ONLY_VISIBILITY = ['app']`,
  helper `mcpAppsAppOnlyMeta(resourceUri)` / `mcpAppsUiMeta(uri, { appOnly:
  true })`, explicit metadata field `_meta.ui.visibility: ['app']`, or
  `mcpAppsAttachedMeta(tool, { appOnly: true })`;
- no production tool opts in, so all 382 existing tools keep their exact
  previous visibility shape (tested: model `tools/list` stays at 382; all 11
  MCP Apps tools still have `['model', 'app']`);
- `tools/list` filtering: model-facing (no app-origin marker) hides tools whose
  visibility excludes `"model"`; app-marker requests include app-only tools
  and hide tools whose visibility excludes `"app"`; absent visibility still
  defaults to `['model', 'app']`; malformed visibility fails closed for both;
- server author opt-in is documented in `console/docs/mcp-apps.md`.

Synthetic proof tool: `r409_app_only_helper` with
`_meta.ui.visibility: ['app']`, read-only annotation and unique description
text `R409_HELPER_PROMPT_TEXT_MUST_NOT_REACH_THE_MODEL`.

## 3. Guard refusal code

Model-context `tools/call` for an app-only tool is refused by
`appOnlyToolRefusal` before policy, approval or the handler, with one clear
code and a fixed argument-free message:

```json
{
  "ok": false,
  "code": "APP_ONLY_TOOL",
  "message": "This tool is available only to an MCP Apps app context.",
  "hint": "Call this helper from its MCP Apps view. The model cannot list or call app-only tools."
}
```

The check runs in the shared `guarded` wrapper in
`console/agent-env-mcp-server/src/runtime.ts`, before
`uiHostGuardRefusal`, policy gates and the handler. An app-context call
(marker `_meta["io.modelcontextprotocol/ui"].initiator = "app"`) passes this
guard and still goes through policy permission, approvals, the trace/audit
log and the read-only floor (`UI_HOST_READ_ONLY` for write or side-effect
app-only tools). The test measures:

- model `tools/list`: 387 tools, no `r409_app_only_*`, helper prompt text absent
  from the serialized model-facing list;
- app-context `tools/list` (marker): 387 entries (382 existing + 2 synthetic
  app-only entries), both synthetic app-only tools present with
  `visibility: ['app']`;
- model-context call: `APP_ONLY_TOOL`, handler run count 0;
- app-context write app-only call: `UI_HOST_READ_ONLY`, writer run count 0;
- app-context helper call with policy `require_approval`: `APPROVAL_REQUIRED:`,
  handler run count 0;
- app-context helper call after allow rule: succeeds once; trace log contains
  the successful `ok` event and the refused model-context `APP_ONLY_TOOL`
  error event.

The test was added first and failed on HEAD (`exit=1`) with the missing
`APP_ONLY_TOOL` export; the focused suite then passed (`exit=0`,
`ALL MCP APPS TESTS PASSED`).

## 4. Host table (dated)

| Host | Version and date | App-only metadata shape | App call today | Limit |
| --- | --- | --- | --- | --- |
| Claude Code | 2.1.353, 2026-12-18 | Supports `_meta.ui.visibility: ["app"]`; hidden from the model | `$.mcp.call` `{ asApp: true }` in the host Mods API | Release note does not document a wire marker, so server-side app-origin verification is unverified for Claude Code. |
| MCP Inspector | 2.19.0 / 1.0.9, advisory 2026-12-11 | Enforces spec shape; absent defaults to `["model", "app"]` | Refuses app calls unless visibility includes `"app"`; refuses explicit `["model"]` or `[]` | Host-side enforcement only; server still applies its own floor. |
| Other 20-host matrix hosts | checked 2026-12-20 | Not documented for app-only | Not documented | Unsupported: no app-only tool is added to their model list; existing dual-visible tools keep their shape. |

What stays unsupported: the issue #738 app-origin marker is still a proposal,
so a host that does not send it cannot call an app-only tool through this
server (the call gets `APP_ONLY_TOOL`). Because unmarked `tools/list` hides
app-only tools, a host that only discovers via a model-facing list will not
see them; it needs an app-context list or host-side visibility handling.

## 5. Gates

Local gates (2026-12-20):

- `cd console && npx tsx tests/mcp-apps.test.ts` - exit 0.
- `cd console && npm test` - exit 0 (88 suites kept).
- `cd console && npm run lint` - exit 0.
- `cd console && npm run build` - exit 0.
- `cd console && npm run i18n:gate` - exit 0 (115 UI files + server files,
  101 allowlisted texts, 4 allowlisted paths).
- `cd agent-env-mcp-server && npm run verify:docs` - exit 0 (29 files, 171
  relative/repository links, 387 tools in 52 groups, 88 suites).
- `cd mcp-aio && MCP_AIO_DIR=. npm run check:facts` - exit 0 (387 tools, 52
  groups, 20 hosts, 88 suites, version 0.1.75).
- `cd console && npm run security:scan` - exit 0 (high=0, medium=113, files=381,
  packages=391, poisoningTools=382, surfacePin=match, surfaceManifest=match).
- `cd console && npm run verify:generated` - exit 0, 11/11 artifacts fresh.
- Memory load: `npx tsx scripts/memory-load.mts --calls=300 --sessions=50
  --step=50 --no-write --json` - exit 0; 3/3 PASS:
  `rssAfter100Mb=132.87 (limit 450)`,
  `growthFinalVs100Pct=3.67 (limit 15)`,
  `rssAfterGcVsStartPct=15.82 (limit 20)`.
- Recall gate: `npx tsx scripts/memory-recall-eval.mts --gate --no-json` -
  exit 0, 4/4 PASS: recall@1 0.75 (>= 0.65), recall@5 0.925 (>= 0.85),
  median 25.539 ms (<= 250), p95 27.651 ms (<= 400); frozen set hash
  `c625de1d6a2f10ca977195f543f52d9ea81966b86e968814947da6509435758c`.

## 6. CI

Commit `df1af55e` was pushed to `main`; `ci.yml` was dispatched by hand on
`main` at `df1af55e`.
Run [50664154482](https://github.com/LukaszZAtos/mcp-aio/actions/runs/50664154482)
completed **success** with **23/23 jobs success** (including Node 20/22/24,
Host install matrix, Operator console, Server memory load, Server speed and
memory, Real Docker, Real Chromium, Official client interoperability,
Dependency and surface scan, Root site and Console container image).

Check-runs on commit `df1af55e`: **53 total, 50 success, 3 failure**. The three
failures are the site checks, left red on the deploy credential as expected:
`Page against the repository`, `Scores against the budget` and `Deploy
production site`.
