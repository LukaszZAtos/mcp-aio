# MCP Apps — interactive views for read tools

MCP Apps is the official MCP extension identified as `io.modelcontextprotocol/ui`
(specification revision **2026-01-26**). A server can attach an interactive HTML
view to a tool: the tool advertises a `ui://` resource in `_meta.ui.resourceUri`,
the host fetches that resource with `resources/read`, renders it in a sandboxed
iframe and forwards the tool result to the view over `postMessage` using the
MCP JSON-RPC dialect (`ui/initialize`, `ui/notifications/initialized`,
`ui/notifications/tool-result`).

The view is **always an addition, never a requirement**. Every tool below
returns the same text block and `structuredContent` on every host, with or
without MCP Apps support. The extension only decides whether `tools/list` also
carries `_meta.ui`.

Sources checked on 23 December 2026:

- <https://modelcontextprotocol.io/docs/extensions/apps>
- <https://github.com/modelcontextprotocol/ext-apps/blob/main/specification/2026-01-26/apps.mdx>
- <https://github.com/modelcontextprotocol/ext-apps/releases/tag/v2.2.0> (released 2026-12-16)
- <https://github.com/modelcontextprotocol/ext-apps/pull/845> (merged 2026-12-16)
- <https://github.com/modelcontextprotocol/ext-apps/blob/main/specification/draft/apps.mdx> (draft)

- <https://github.com/modelcontextprotocol/ext-apps/issues/738> (app-origin request marker proposal, open)
- <https://github.com/modelcontextprotocol/inspector/security/advisories/GHSA-pm8r-w6jq-59hg> (read 2026-12-21; Inspector 2.20.0 download approval)
- <https://github.com/modelcontextprotocol/inspector/security/advisories/GHSA-6977-jcvm-w66h> (Inspector 2.19.0 app tool visibility)

R302 adds one server-side read-only guard for every App/UI call path; see
[Read-only guard for UI hosts](#read-only-guard-for-ui-hosts-r302--t81).
R409 adds an opt-in app-only visibility path; see
[App-only tools](#app-only-tools-r409--t132).

## Tools, resources and views

All three tools are read-only by default, declare an `outputSchema`, and live in
the `mcp_apps` group (profile `full`, which is the default when no profile is
named). R220 adds two focused resources, so there are **five `ui://` views**
over the same three existing tools — no new MCP tool is registered. R232 adds a
third wave of **three focused views** attached to existing read-only tools
(`task_list`, `knowledge_context`, `memory_list`, `skill_list`,
`knowledge_vault_list`, `rag_collections`, `test_failures`, `sandbox_list`), for
eight views. R477 adds a fourth wave of **two focused views** attached to
existing read-only tools (`code_health` and `secret_scan`), for
**ten `ui://` views** in total. No new MCP tool is registered, so the tool
count does not change in this round.

| Tool | View resource (`ui://`) | What it returns |
| :--- | :--- | :--- |
| `mcp_apps_status` | `ui://mcp-aio/server-status` | Server name and version, registered tool and group counts, every client profile with its tool count and access, the latest eval run, the latest trace event and (admin only) pending OOB approvals plus their status counts |
| `mcp_apps_diff` | `ui://mcp-aio/diff` | Read-only unified Git diff for one workspace-relative `path` (`staged` optional), with file, addition and deletion counts and parsed hunks with line kinds |
| `mcp_apps_budget` | `ui://mcp-aio/budget` | Budget envelopes (USD and token limits, spend, remaining, used percent, call count, state `ok`/`degrade`/`stop`), totals, recent journal events and (admin only) per-token period budgets with a linear forecast; `scope` and `ref` filter the list |
| `mcp_apps_budget` | `ui://mcp-aio/token-budget` | Focused per-token cost and budget view: day, week and month periods, `limitTokens`, `limitUsd`, `warningPct`, usage, remaining amounts, state and forecast |
| `mcp_apps_status` | `ui://mcp-aio/oob-approvals` | Focused pending OOB approvals view with Approve and Reject actions; safe fields only (`id`, `tool`, `action`, `status`, `tokenId`, `createdAt`, `expiresAt`) and status counts |
| `task_list` (reads pending approvals through `mcp_apps_status`) | `ui://mcp-aio/approvals-tasks` | Read-only approvals and tasks board: shared tasks (`id`, `title`, `status`, counts) and pending OOB approvals with safe fields only; no arguments, digests, secrets or task notes |
| `knowledge_context`, `memory_list`, `skill_list`, `knowledge_vault_list`, `rag_collections` | `ui://mcp-aio/memory-explorer` | Read-only memory and knowledge explorer: memory keys, tags, score and timestamps, skills (name, slug, version, description), reflections (title, severity, verification, evidence count), knowledge vault entries, RAG collection counts and graph edges (endpoints, relation, weight); no memory values, excerpts, raw content or edge notes |
| `test_failures`, `sandbox_list` | `ui://mcp-aio/test-inspector` | Read-only test and sandbox inspector: last test run id, runner, exit code, counts, failure names/suites/locations and duration; sandbox cells (id, name, profile, mode) and executions (id, sandbox, status, exit code, duration, time). Failure messages, output tails, arguments, stdout, stderr and return values are never rendered |
| `code_health` | `ui://mcp-aio/code-health` | Read-only static code health hints: action, changed ref, files/lines/bytes scanned, complexity threshold, truncation, warnings and findings (rule, kind, severity, file, line, end line, symbol, metric, message). Raw source lines are never rendered |
| `secret_scan` | `ui://mcp-aio/security-scan` | Read-only secret scan: source, target kind, path, scope, staged state, max findings, scanned files/lines/bytes, clean/truncated state, findings (rule, kind, severity, file, line, server-redacted match, likelyTestFixture), skipped files and warnings. Full secrets, raw text and file contents are never rendered |

The existing tool-to-resource mapping in `_meta.ui.resourceUri` is unchanged
(`mcp_apps_status` → `server-status`, `mcp_apps_diff` → `diff`,
`mcp_apps_budget` → `budget`), so existing clients keep working. The
`server-status` and `budget` views include the new R220 sections (pending OOB
approvals, per-token budgets with forecasts); `token-budget` and `oob-approvals`
are focused views of the same data on the same tools.

R232 attaches `_meta.ui.resourceUri` to existing read-only tools without
changing their descriptions, input schemas or output schemas, so the surface
digest pin stays the same. `installMcpAppsToolMeta` strips `_meta.ui` for any
host that does not declare MCP Apps, and `AGENT_ENV_MCP_APPS=off` strips it for
every host. The `approvals-tasks` view loads pending approvals through the
existing read-only `mcp_apps_status` tool when the host opens it from
`task_list`; the `test-inspector` view loads the missing test run or sandbox
list through the existing read-only `test_failures` / `sandbox_list` tool. Both
render only the safe fields of the structured results.

R477 attaches `_meta.ui.resourceUri` to `code_health` and `secret_scan` in the
same way, without changing their descriptions, input schemas or output schemas.
`secret_scan` also declares the global `_meta.ui.entrypoints` entry because its
`inputSchema` accepts `{}`; `code_health` has no entrypoint because `action` is
required. Both views render the tool result they receive and make no
follow-up tool calls.

Each view HTML is one self-contained document per resource. It loads no CDN, no
external font, image or script, and its palette is the console palette (phosphor
orange on the dark glass surface). It carries its own
`Content-Security-Policy` meta tag (`default-src 'none'`, inline style and script
only), and all motion is removed under `prefers-reduced-motion: reduce`.

## Admin gating and safe fields

Token budget data and OOB approval data are admin-only:

- On HTTP `/mcp`, the request state carries `isAdmin` (`admin` scope) and
  `callerLabel`; stdio/local runs without an HTTP state count as the local admin
  operator. `mcp_apps_budget` returns `tokenBudgets` only for an admin; other
  callers get `{ restricted: true, items: [] }` and the view shows a restricted
  notice. `mcp_apps_status` returns `approvals` only for an admin; other callers
  get `{ enabled, restricted: true, statusCounts: null, items: [] }`.
- The OOB payload never contains arguments, digests, request payloads, secrets
  or raw tokens. It lists pending approvals only; a decision changes the status
  and removes the row from pending.
- R232 views keep the same rule: the board never renders task notes or approval
  arguments, and the explorer never renders memory values, excerpts, raw
  content or edge notes. Memory search hits include an `excerpt` on the server
  side, and sandbox executions include `args`, `stdout`, `stderr` and
  `returnValue`, but the views do not read or display those fields. The test
  inspector omits failure `message` and `outputTail` too.
- R477 views keep the same rule: the code health view renders file paths,
  symbols, metrics and server-generated hint text only (never raw source
  lines), and the security scan view renders only the server-redacted match
  (never full secrets, raw text or file contents).
-   `mcp_apps_status` accepts two optional inputs for decisions:
  `approvalId` and `decision` (`approved` or `rejected`). A decision requires an
  admin caller, a non-read-only server and OOB approvals enabled; it is applied
  through the existing `OobApprovalStore.decide` path and the result still
  contains no arguments or secrets. `FORBIDDEN` is returned for a non-admin,
  and `CONSENT_ALREADY_DECIDED` for a row that is no longer pending. The default
  call without those inputs remains a read. The tool annotation keeps
  `readOnlyHint: true` for the default read, with the explicit handler guard for
  decisions. In an App/UI context the read-only guard refuses these two inputs
  with `UI_HOST_READ_ONLY` before the handler runs (R302 / T81); the operator
  path is the console route `POST /api/consents/oob/:id/decide` or the CLI.
- Forecast shape per token budget row: `basis: "linear_window"`, `elapsedPct`,
  `projectedTokens`, `projectedUsd`, `projectedTokensPct`, `projectedUsdPct`,
  `projectedPct`, `willExceed`, `willExceedBy`, `state`. It comes from
  `forecastTokenBudget()` in
  `console/agent-env-mcp-server/src/lib/token-period-budget.ts` and is also
  added to `/api/token-budgets` and `/api/costs` items.

## Read-only guard for UI hosts (R302 / T81)

Our product promise is that the server exposes no write actions to UI hosts.
The guard lives in one module,
`console/agent-env-mcp-server/src/mcp-apps/readonly-guard.ts`, and runs at one
choke point: the shared `guarded` tool wrapper in
`console/agent-env-mcp-server/src/runtime.ts` (`installPolicyGuardAndFilter`).
Every direct `tools/call` passes there, and so does every projected call:
`tool_dispatch`, `code_mode_exec`, `mcp.call` and `mcp.callProjected` all reach
the target through `invokeGuardedTool` and the same wrapper. No per-tool check
is added and `tools/list` is unchanged.

The guard covers every marker that exposes a tool to a UI host:

- MCP Apps metadata on the tool: `_meta.ui.resourceUri` and
  `_meta.ui.visibility` (including `app`);
- the old flat `ui/*` resource link: `_meta["ui/resourceUri"]` or another
  `ui/*` key;
- tools registered for the app only (`visibility` includes `app` and not
  `model`);
- the known MCP Apps tool map (`mcp_apps_*` and the ten attached read-only
  tools) when a lazy or cached registration drops `_meta`.

A call is in an App/UI context when either the request carries the host-attested
marker proposed in ext-apps issue #738,
`_meta["io.modelcontextprotocol/ui"] = {"initiator": "app"}` (the SDK may lift
it into the envelope; both copies are read), or the target tool is app-only.
The marker is not merged yet, so a host that does not send it cannot be
distinguished from the model on a dual-visible tool. The MCP Apps spec still
requires the host to reject app `tools/call` requests for tools whose visibility
lacks `app` (Inspector 2.19.0, GHSA-6977-jcvm-w66h); our guard is the
server-side floor for marked and app-only calls. Absence of the marker means
unknown, not proof that the model called.

In an App/UI context the guard refuses:

- any tool whose `annotations.readOnlyHint` is not `true` (for example
  `memory_set`, `fs_write`, `app_control`, `tool_dispatch` and
  `code_mode_exec`), so no write tool and no code-mode projection can run;
- the conditional side effect on the read-only UI tool `mcp_apps_status`:
  `approvalId` or `decision` inputs (an OOB approval decision).

Read-only App calls pass: `mcp_apps_status` without approval inputs, `task_list`,
`memory_list`, `skill_list`, `knowledge_context`, `knowledge_vault_list`,
`rag_collections`, `test_failures`, `sandbox_list`, `mcp_apps_diff` and
`mcp_apps_budget` in an App/UI context answer normally.

The refusal is one plain, stable shape with a fixed message, a stable code and
no argument values:

```json
{
  "ok": false,
  "code": "UI_HOST_READ_ONLY",
  "message": "This action is not available to UI hosts.",
  "hint": "UI hosts can call read-only tools only. Nothing ran and no state changed. Ask the agent to run this action outside the view, or use the operator CLI or console route."
}
```

The same guard also covers Inspector advisory GHSA-pm8r-w6jq-59hg (read
2026-12-21; Low, published 2026-12-18), which affects
`@modelcontextprotocol/inspector` <= 2.19.0: a view that starts navigating away
while a synchronous `ui/download-file` confirmation is open can execute the
pending file download or HTTP(S) link opening for the departing view. It is
fixed in 2.20.0 (published 2026-12-18) by binding the confirmation to the
requesting view (#3334, #3335); **Inspector 2.20.0 or newer is the minimum safe
version**. The existing view tests in `console/tests/mcp-apps.test.ts` assert
that every `ui://` HTML/JS document has no download attribute, `allow-downloads`,
Blob or object URL, `download` action, `window.open`, `location` navigation,
`<a href>` or `data:text/html` link, and no network API or external origin.
Those checks run over all ten views and fail if a view adds one.

R480 adds the host-side counterpart as a library,
`console/agent-env-mcp-server/src/mcp-apps/view-bridge.ts` (`McpAppsViewBridge`).
For a rendered view it enforces the two host obligations from the MCP Apps
specification: `callTool` / JSON-RPC `tools/call` refuses unknown tools and
tools whose `_meta.ui.visibility` lacks `"app"` with `VIEW_TOOL_NOT_VISIBLE`
(JSON-RPC `-32602`), and `requestHost` refuses `ui/download-file`,
`ui/open-link` and `ui/set-view-state` with `HOST_CAPABILITY_MISSING` unless
`hostCapabilities` advertised `downloadFile`, `openLinks` or `viewState`.
A `ui/download-file` approval is bound to the current view generation:
`navigateView()` aborts a pending confirmation and expires earlier grants, so a
late approval or stale grant fails with `DOWNLOAD_CONSENT_EXPIRED` and never
reaches the host handler; grants are single-use. The server floor also refuses
an app-marked call to a model-only or unlisted tool with `APP_TOOL_NOT_VISIBLE`
before policy or the handler (`runtime.ts`). The bridge is not yet embedded in
a console host; its behavior is unit-tested in `console/tests/mcp-apps.test.ts`.
The existing views still contain no download or link actions.

## App-only tools (R409 / T132)

Sources checked on 20 December 2026:

- MCP Apps stable specification 2026-01-26 (tool visibility shape and default):
  <https://github.com/modelcontextprotocol/ext-apps/blob/main/specification/2026-01-26/apps.mdx>
- Claude Code 2.1.353 release, published 2026-12-18 (app-only tools with
  `_meta.ui.visibility: ["app"]` and `$.mcp.call` `{ asApp: true }`):
  <https://github.com/anthropics/claude-code/releases/tag/v2.1.353>
- MCP Inspector app-visibility advisory GHSA-6977-jcvm-w66h, published
  2026-12-11, patched in 2.19.0 / 1.0.9 (absent visibility defaults to
  `["model", "app"]`; app calls to tools whose visibility excludes `"app"` are
  refused; explicit `["model"]` or `[]` is refused for app calls):
  <https://github.com/modelcontextprotocol/inspector/security/advisories/GHSA-6977-jcvm-w66h>
- app-origin request marker proposal, ext-apps issue #738 (still open):
  <https://github.com/modelcontextprotocol/ext-apps/issues/738>

**What app-only means.** `_meta.ui.visibility` is the MCP Apps array of
contexts that may see and call a tool. A normal tool is `["model", "app"]`.
An app-only tool is `["app"]`: it is hidden from the model-facing
`tools/list`, is not described to the model, and a model-context `tools/call`
for it is refused before policy, approval or handler execution. An app context
can list it and call it through the normal guarded wrapper. Absent visibility
still defaults to `["model", "app"]`; malformed visibility fails closed for
both contexts. Explicit `["model"]` and `[]` are not app-callable.

**How a server author opts in.** The default stays exactly the existing shape:
`mcpAppsAttachedMeta(tool)` and `mcpAppsToolMeta(tool)` return
`visibility: ["model", "app"]`, and no existing tool changes. Opt in per tool
with one of:

- the helper `mcpAppsAppOnlyMeta("ui://your-app/helper")` from
  `console/agent-env-mcp-server/src/mcp-apps/spec.ts`, or
  `mcpAppsUiMeta("ui://your-app/helper", { appOnly: true })`;
- the explicit metadata field `_meta: { ui: { resourceUri: "ui://your-app/helper",
  visibility: ["app"] } }`;
- the named constant `MCP_APPS_APP_ONLY_VISIBILITY` (`["app"]`) when building
  the metadata directly;
- for an existing mapped tool, `mcpAppsAttachedMeta(tool, { appOnly: true })`
  (do not pass the option on existing registrations unless you intend to hide
  that tool from the model).

Use `mcpAppsAppOnlyMeta` for a new app-only helper. Its description, prompt
text and schema are not returned in the model-facing `tools/list`.

**What the hosts do today (all rows read 2026-12-20).**

| Host | Version and date | App-only metadata shape | App-context call | Notes |
| --- | --- | --- | --- | --- |
| Claude Code | 2.1.353, 2026-12-18 | Supports `_meta.ui.visibility: ["app"]`; app-only tools stay hidden from the model. | `$.mcp.call` takes `{ asApp: true }` in the host Mods API. | The release note documents the local API option, not a wire marker. |
| MCP Inspector | 2.19.0 / 1.0.9, advisory published 2026-12-11 | Enforces the spec shape; absent visibility defaults to `["model", "app"]`. | Refuses app `tools/call` when visibility excludes `"app"`; explicit `["model"]` or `[]` is refused. | Host-side enforcement was the subject of GHSA-6977-jcvm-w66h. |
| Other hosts in the 20-host matrix | matrix checked 2026-12-20 | Not documented for app-only tools. | Not documented. | Treated as unsupported: no app-only tool is added to their model list; all existing dual-visible tools keep their shape. |

The hosts agree on the metadata shape: `_meta.ui.visibility: ["app"]`, which
this server uses. They differ on the call-side signal: Claude Code exposes an
`asApp` option in its host API, Inspector enforces visibility on the host, and
this server uses the proposed host-attested app-origin marker
`_meta["io.modelcontextprotocol/ui"] = { "initiator": "app" }` (issue #738)
to tell an app call from a model call.

**Server behavior.**

- **`tools/list`**: a model-facing request (no app-origin marker) filters out
tools whose visibility excludes `"model"` (for example `["app"]`, `[]` or a
malformed value). A request carrying the app-origin marker includes app-only
tools and filters out tools whose visibility excludes `"app"`. Hosts without
MCP Apps capability still get `_meta.ui` stripped as before. Existing tools
keep 382 entries in the model list; no helper description text is sent there.
- **`tools/call`**: a model-context call to an app-only tool returns the fixed
  refusal code `APP_ONLY_TOOL` with message
  `This tool is available only to an MCP Apps app context.` before policy,
  approval or handler execution. An app-context call passes that guard and
  continues through the normal guarded wrapper: permission policy, approvals,
  the trace/audit log and the read-only floor all still apply. A write or
  side-effect app-only tool remains refused in an app context with
  `UI_HOST_READ_ONLY`.

**What stays unsupported (limits).**

- The app-origin request marker from ext-apps issue #738 is still a proposal.
  A host that does not send it cannot call an app-only tool through this
  server: the call is indistinguishable from a model call and is refused with
  `APP_ONLY_TOOL`. Claude Code 2.1.353 documents `{ asApp: true }` in its host
  API but does not document a wire marker, so end-to-end Claude Code app calls
  to this server are unverified until that mapping is documented or merged.
- Because the server hides app-only tools from unmarked `tools/list`, a host
  that discovers tools only through a model-facing list will not see them. It
  must request an app-context list (or use a host that reads visibility
  metadata itself) before calling them.
- Hosts other than Claude Code and Inspector have no dated source for
  app-only support; do not rely on app-only helpers there. No console UI,
  site, deploy workflow or federation behavior is changed by this path.

## What the agent sees

The agent sees ordinary tools. The tool description, input schema and
`outputSchema` are the same with or without a UI. A call returns:

- one `text` content block with the JSON of the answer, and
- the same object as `structuredContent`.

A host that does **not** declare MCP Apps receives exactly the same tools, but
without `_meta.ui` in `tools/list`. The result is identical; there is nothing to
render and nothing breaks. This is the fallback.

`mcp_apps_diff` requires `path`. When it is missing, the tool uses the existing
R3 elicitation path (the same `ELICITATION_FIELDS` table as `memory_get`,
`fs_read`, `goal_get`, `handover_read` and `skill_read`):

- a modern (`2026-07-28`) client that declares `elicitation` gets
  `resultType: "input_required"` with one embedded `elicitation/create` form
  under `path` and a signed `requestState`; it retries the same call with
  `inputResponses`;
- a client without `elicitation` keeps `INVALID_ARGUMENTS` with a repair hint.

No second elicitation mechanism exists.

## How the host displays it

1. **Capability negotiation.** The host declares the extension in
   `initialize` under `capabilities.extensions`, or in the per-request
   `_meta.clientCapabilities` envelope on the 2026-07-28 revision:

   ```json
   {
     "extensions": {
       "io.modelcontextprotocol/ui": {
         "mimeTypes": ["text/html;profile=mcp-app"]
       }
     }
   }
   ```

   The server answers `tools/list` with `_meta.ui.resourceUri` (and
   `visibility: ["model", "app"]`) on the three MCP Apps tools and the ten
   attached read-only tools only for such a host. The
   `/mcp` endpoint reads the capability from `params._meta` for a modern request
   and from `params.capabilities` for a 2025 `initialize`; stdio reads the
   client capabilities the SDK stored at initialization. A server instance that
   was not told otherwise checks the request envelope, then the SDK's stored
   client capabilities.

2. **Prefetch / discovery.** The host may read the `ui://` resources from
   `resources/list` (they carry `mimeType: "text/html;profile=mcp-app"` and the
   same `_meta.ui` as the read result) or use the URI from the tool definition
   directly. All ten resources are listed.

3. **Resource fetch.** `resources/read` for one of the ten URIs returns one
   content item with `mimeType: "text/html;profile=mcp-app"`, the HTML in `text`
   and `_meta.ui` with `prefersBorder: true`, `availableDisplayModes:
   ["inline", "fullscreen"]` and `preferredDisplayMode: "inline"` (see Display
   modes below). The resource advertises no external origins (`_meta.ui.csp`
   is omitted), so the host applies its restrictive default CSP; inline script
   and inline style are the only things the view needs.

4. **Sandboxed render.** The host renders the HTML in a sandboxed iframe and
   acts as the MCP peer for the view. The view sends `ui/initialize` with
   `protocolVersion: "2026-01-26"`, then `ui/notifications/initialized`. The
   host then sends `ui/notifications/tool-result` (the normal `CallToolResult`)
   and, optionally, `ui/notifications/host-context-changed`. Approve and Reject
   buttons call `tools/call` for `mcp_apps_status` with `approvalId` and
   `decision`; the view starts read-only, wait for host initialization with a
   1500 ms timeout, and disables actions in the console preview.

5. **Rendering the answer.** The view reads `structuredContent` first and falls
   back to parsing the first JSON `text` block. Outside a host (`window.parent
   === window`) the page shows a small preview notice instead of live data.

## Display modes (R305 / T82)

Sources checked on 19 December 2026:

- ext-apps v2.2.0 release, published 2026-12-16:
  <https://github.com/modelcontextprotocol/ext-apps/releases/tag/v2.2.0>
- ext-apps PR #845, merged 2026-12-16:
  <https://github.com/modelcontextprotocol/ext-apps/pull/845>
- draft specification: <https://github.com/modelcontextprotocol/ext-apps/blob/main/specification/draft/apps.mdx>
- stable 2026-01-26 specification:
  <https://github.com/modelcontextprotocol/ext-apps/blob/main/specification/2026-01-26/apps.mdx>

**Status: draft.** The two resource fields are in the draft specification and
in the released ext-apps v2.2.0 types and generated schema
(`McpUiDisplayModeSchema` = `"inline" | "fullscreen" | "pip"`), but they are
not in the stable 2026-01-26 specification, which declares display modes only
through `appCapabilities.availableDisplayModes`. ext-apps v2.2.0 marks that
capability field deprecated and keeps it as the host fallback. Both resource
fields are gated behind one constant, `MCP_APPS_RESOURCE_DISPLAY_MODE_META` in
`console/agent-env-mcp-server/src/mcp-apps/spec.ts`: setting it to `false`
removes both fields from every `resources/list` entry and every
`resources/read` content item in one line.

- **UI resource `_meta.ui`** carries `availableDisplayModes: ["inline",
  "fullscreen"]` and `preferredDisplayMode: "inline"`. The same object is sent
  on the listing entry and on the read content item. `preferredDisplayMode` is
  a hint for the first render and the host may ignore it; the view reads the
  mode it actually got from `hostContext.displayMode`.
- **Tool metadata** carries no display-mode fields. R427 adds
  `_meta.ui.entrypoints` only on real tools that open a view with `{}` (see
  [View state and entrypoints](#view-state-and-entrypoints-r427--t155)); hosts
  without MCP Apps and `AGENT_ENV_MCP_APPS=off` still receive no `_meta.ui`, so
  the non-UI `tools/list` bytes and seven prefix hashes stay unchanged.
- **View `ui/initialize`** keeps `appCapabilities: { availableDisplayModes:
  ["inline", "fullscreen"] }` as the deprecated fallback for hosts that do not
  read the resource metadata. If both are present, the resource list wins.

The supported modes are `inline` and `fullscreen` only. No view implements
picture-in-picture, so `pip` is not advertised even though it is a valid
`McpUiDisplayMode`. Display modes change presentation only: the views stay
read-only and no mode adds a write action, download, top-level navigation or
external origin. An unknown display mode is rejected by
`mcpAppsDisplayModeMeta` (and by the ext-apps SDK schema, which rejects the
whole resource metadata object for one unknown mode) instead of being passed
through to the host.

The T81 static read-only guard (download/navigation checks in the MCP Apps
suite) is not on `main` at the time of this change, so no compatibility check
for it was added here.

## View state and entrypoints (R427 / T155)

Sources checked on 21 December 2026:

- ext-apps v2.2.0 release, published 2026-12-16:
  <https://github.com/modelcontextprotocol/ext-apps/releases/tag/v2.2.0>
- view-state PR #844, merged 2026-12-16:
  <https://github.com/modelcontextprotocol/ext-apps/pull/844>
- entrypoints PR #847, merged 2026-12-16:
  <https://github.com/modelcontextprotocol/ext-apps/pull/847>
- draft specification (View State Persistence and Entrypoints):
  <https://github.com/modelcontextprotocol/ext-apps/blob/main/specification/draft/apps.mdx>

**View state is opt-in per host.** The ten views keep their small UI state
(vertical scroll position) in a versioned JSON object
`{ "version": 1, "scrollY": <number> }`. A view only saves it through
`ui/set-view-state` when the `ui/initialize` result advertises
`hostCapabilities.viewState: { maxBytes, readOnly? }`. Each save sends
`params: { state }` as one whole replacement; the host's result fields are
ignored. The view does not send when the capability is absent or when
`readOnly: true`, and it swallows save errors without breaking the view. The
state is returned in `hostContext.viewState` on the next `ui/initialize` and
is reapplied when the view renders.

The state has a local cap of 2048 bytes, further limited by the host's
`maxBytes` (UTF-8 JSON length); a state over the limit is rejected locally and
never sent. `scrollY` is clamped to `0..10000000`. Restored state is treated as
untrusted: it must be a plain object with `version === 1` and a finite
non-negative numeric `scrollY`; unknown fields are dropped, corrupt or
foreign-version state is ignored, and nothing is written to HTML. A host
without view-state support gets today's behaviour: no request, no error, no
scroll change and normal rendering. No capability default changes and no new
tool or host row is added.

**Tool entrypoints are declared only where real.** `_meta.ui.entrypoints` is a
list of typed objects; this server declares `[{ "type": "global" }]` on the
ten tools whose view opens with `{}` and whose `inputSchema` has no required
property: `mcp_apps_status`, `mcp_apps_budget`, `task_list`, `memory_list`,
`skill_list`, `knowledge_vault_list`, `rag_collections`, `test_failures`,
`sandbox_list` and `secret_scan`. `mcp_apps_diff` (requires `path`),
`knowledge_context` (requires `query`) and `code_health` (requires `action`)
get no entrypoint because a host's `{}` open call would fail. The list lives in `MCP_APPS_TOOL_ENTRYPOINTS` in
`console/agent-env-mcp-server/src/mcp-apps/spec.ts`. `installMcpAppsToolMeta`
strips `_meta.ui` (including entrypoints) for hosts without MCP Apps and for
`AGENT_ENV_MCP_APPS=off`, so those hosts see identical `tools/list` bytes.

## Console preview

The console has an admin-only view at `?view=mcp-apps` (navigation key
`nav.mcp-apps`, component `console/src/views/McpAppsPreviewView.tsx`). It shows
the two R220 focused views and the three R232 focused views in iframes using
the exact view generators from
`console/agent-env-mcp-server/src/mcp-apps/views.ts`, the per-token budget
table with forecast from `GET /api/token-budgets`, the pending OOB approvals
table from `GET /api/consents/oob?all=1` with Approve and Reject actions
(`POST /api/consents/oob/:id/decide`), and all ten registered `ui://`
resources with their attached tools. The R477 `code-health` and `security-scan`
resources appear in the registered resources table with their tools; they have
no admin preview cards because there is no admin data route for them.

The R232 cards post reduced safe payloads built from `GET /api/tasks`,
`GET /api/memory`, `GET /api/skills`, `GET /api/knowledge-vault`, `GET /api/rag`
and `GET /api/sandboxes`; the inspector card combines live sandbox data with a
small sample test run marked as sample in the view. Preview iframes are flagged
read-only (`window.__mcpAppsPreview`) where approval actions exist. Texts live
in the existing i18n catalog (`nav.mcp-apps`, `mcpApps.*`) in all six
languages; the 8 themes are unchanged.

## How to disable it

There are two independent switches:

- **Host side (per client):** do not declare the
  `io.modelcontextprotocol/ui` extension (or declare it without
  `text/html;profile=mcp-app` in `mimeTypes`). `tools/list` then has no
  `_meta.ui`, and the tools answer with text and `structuredContent` only. This
  is the default for every host that does not know MCP Apps.
- **Server side (all clients):** set `AGENT_ENV_MCP_APPS=off` (also accepted:
  `0`, `false`, `disabled`) in the console or stdio server environment. The
  tools stay registered and keep working, but `_meta.ui` is stripped from
  `tools/list` for every host. Use a profile that does not include the
  `mcp_apps` group (`gateway`, `minimal`, `coding`, `orchestrator`, `research`,
  `ops`) to hide the tools themselves.

## Security notes (R252 / T51)

The December 2026 CopilotKit advisory **GHSA-5j2v-2w22-xrm3** showed the risk
for MCP Apps hosts: `@copilotkit/mcp-apps-renderer` before 1.93.0 relayed
JSON-RPC to any document loaded in the widget iframe, so one external link let
a third-party page call any connected tool. Our views do not act as a host
relay; the regression tests in `console/tests/mcp-apps.test.ts` cover the same
classes and name that advisory in the test comment.

- **Relay is bound to the host parent.** The shared view script accepts a
  `message` event only when `event.source === window.parent`. Messages from a
  third-party frame, opener or other window are ignored for handshake replies,
  `ui/notifications/tool-result`, host context and pending tool calls. The view
  never writes to `event.source`, `window.top` or `window.opener`, and never
  embeds another frame or document.
- **Origin is pinned.** The first message from the parent host pins its origin;
  later messages from another origin are ignored even with the parent window
  reference. The first `ui/initialize` request uses `targetOrigin: "*"` because
  a sandboxed frame does not know the host origin yet. After the host answers,
  every message (including `tools/call`) targets only the pinned host origin.
  A page without a host parent (standalone preview) marks itself
  `data-standalone="true"` and trusts no inbound message.
- **Message shape is checked.** Only JSON-RPC 2.0 objects are accepted:
  responses need a pending numeric or string `id` and a `result` or `error`;
  notifications are limited to `ui/notifications/tool-result` (object `params`
  required) and `ui/notifications/host-context-changed`. An inbound message
  never triggers an arbitrary tool call; the view's own calls stay the fixed
  read-only set it already had (plus the existing admin Approve/Reject
  decision through `mcp_apps_status`).
- **CSP permits only declared origins.** Every view document carries one CSP
  meta tag with `default-src 'none'`, inline style and script only
  (`'unsafe-inline'`), and explicit `none` for images, connections, frames,
  objects, base URI, forms, fonts and media. The views use no external origin
  and no network API. `_meta.ui.csp` is omitted on the resource listing and on
  `resources/read`, so the host applies its restrictive default and permits no
  remote origin; if a future view needs an external origin, its
  `_meta.ui.csp` domains must list that origin and the test checks the
  declared set against the origins used in the HTML.
- **Read-only stays (D17, R302 / T81).** No write action is added to the views.
  The only state-changing path remains the existing OOB approval decision in
  `mcp_apps_status`, which still requires an admin caller and explicit
  `approvalId` + `decision` inputs; in an App/UI context the R302 read-only
  guard refuses that side effect with `UI_HOST_READ_ONLY`, and all other views
  and attached tools are read-only. The guard also refuses every non-read-only
  tool in a marked App/UI context or an app-only tool. All ten view documents
  carry no download, navigation, external link or network action.
- **Off switch still removes the UI.** `AGENT_ENV_MCP_APPS=off` (and `0`,
  `false`, `disabled`) strips `_meta.ui` from every tool in `tools/list`,
  including the R232 and R477 attached read-only tools, while the tools keep answering
  text plus `structuredContent`. Removing the variable restores `_meta.ui` for
  capable hosts only.

## Tests

`console/tests/mcp-apps.test.ts` boots the console against a temporary home and
checks through `/mcp`:

- no MCP Apps capability: the three MCP Apps tools and all ten attached
  read-only tools have no `_meta.ui`, and each returns text plus
  `structuredContent` (status, diff, budget, tasks, memory, skills, knowledge
  context, knowledge vault, RAG collections, test failures, sandbox list, code
  health and secret scan);
- declared capability: each tool carries its `_meta.ui.resourceUri` and
  visibility (including the R232 attachments for `task_list`,
  `knowledge_context`, `memory_list`, `skill_list`, `knowledge_vault_list`,
  `rag_collections`, `test_failures` and `sandbox_list`, and the R477
  attachments for `code_health` and `secret_scan`);
- `resources/list` and `resources/read` for all ten `ui://` resources: right
  `mimeType`, HTML5 document, self-contained (no `http://` / `https://`), CSP
  meta tag, `prefers-reduced-motion`, `ui/initialize`,
  `ui/notifications/initialized` and `ui/notifications/tool-result`,
  `_meta.ui.prefersBorder`, plus view-specific content markers and forbidden
  raw-field checks for the R232 views;
- admin token: `mcp_apps_budget` returns `tokenBudgets` with `forecast`, and
  `/api/token-budgets` includes the same forecast fields; `mcp_apps_status`
  returns safe pending OOB approvals;
- non-admin token: `approvals` and `tokenBudgets` are restricted with empty
  items, and no arguments, digests, secrets or raw tokens leak;
- OOB decisions through `mcp_apps_status` (`approvalId` + `decision`) update
  the store, remove pending rows, return `FORBIDDEN` for a non-admin and
  `CONSENT_ALREADY_DECIDED` for a row already decided;
- missing `path` on `mcp_apps_diff`: `input_required` with elicitation,
  `INVALID_ARGUMENTS` with a hint without it;
- `AGENT_ENV_MCP_APPS=off`: no `_meta.ui` even for a capable host; every
  attached tool loses `_meta.ui`, the tools still answer text plus
  `structuredContent`, and the UI returns after the variable is removed.
- R252 / T51 regression (GHSA-5j2v-2w22-xrm3): for all ten views, a third-party
  frame/document cannot complete the handshake, render, change the theme or
  relay a tool call; `postMessage` rejects wrong source, pinned-origin mismatch
  and wrong JSON-RPC shape; `_meta.ui.csp` and the CSP meta tag permit only
  declared origins (none here); the view posts only to `window.parent` and,
  after the handshake, only at the pinned host origin.
- R302 / T81 read-only guard: every `tools/list` tool that carries `_meta.ui`
  is annotated `readOnlyHint: true`; a read-only App call (`task_list`,
  `mcp_apps_status` without approval inputs) passes; `memory_set` with the
  app-origin marker is refused with code `UI_HOST_READ_ONLY` and message
  `This action is not available to UI hosts.`; `tool_dispatch` and
  `code_mode_exec` (`mcp.callProjected`) in the same App context are refused
  before any target runs; the refusal never includes the argument key, value or
  approval id, and the refused write leaves no stored memory row; an OOB
  approval decision through `mcp_apps_status` in an App context is refused and
  the row stays pending; the same write and decision without an App context
  still pass; all ten views pass the static no-download/no-navigation checks.
- R409 / T132 app-only path: every existing tool keeps visibility
  `["model", "app"]` (382 model-visible tools); a synthetic app-only helper
  with `_meta.ui.visibility: ["app"]` is absent from the model-facing
  `tools/list` and its helper prompt text is absent there, while an app-context
  list includes it; a model-context call is refused with `APP_ONLY_TOOL` before
  the handler; an app-context call reaches the policy approval gate, then runs
  after the rule is allowed and is recorded in the trace/audit log; a write
  app-only tool stays refused with `UI_HOST_READ_ONLY`; malformed visibility
  fails closed.
- R427 / T155 view state and entrypoints: all ten views save
  `{ version: 1, scrollY }` with `ui/set-view-state` after a scroll only when
  `hostCapabilities.viewState` is advertised, restore it from
  `hostContext.viewState` and reapply it after render; a read-only host state
  restores but never saves; oversized state is rejected or clamped; corrupt or
  foreign-version state is ignored and the view still renders; a host without
  view-state support gets no request, no error and normal rendering; every
  `_meta.ui.entrypoints` entry matches a real tool callable with `{}`
  (`mcp_apps_diff`, `knowledge_context` and `code_health` stay without one),
  and the off switch strips entrypoints.

Run it from `console/`:

```sh
npx tsx tests/mcp-apps.test.ts
```

## Host setup guides

- [ChatGPT custom MCP server](hosts/chatgpt.md)
- [Claude connectors (claude.ai and Claude Desktop)](hosts/claude.md)
