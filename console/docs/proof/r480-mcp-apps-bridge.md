# R480: MCP Apps view bridge — visibility, hostCapabilities and download approval

## 1. Scope

This follow-up adds the missing host/view side of MCP Apps authorization after
the SEP-3609 `Host`/`Origin` work (commit `f1c0d2b`, not repeated here) and
builds on the existing R409 app-only path, R415 view action guard, R252 message
hardening and R427 view-state checks. No page, tool, profile, version, limit or
threshold changed: 0.1.75 with 397 tools in 53 groups.

- `console/agent-env-mcp-server/src/mcp-apps/readonly-guard.ts`: add
  `APP_TOOL_NOT_VISIBLE_CODE`, `APP_TOOL_NOT_VISIBLE_MESSAGE`,
  `APP_TOOL_NOT_VISIBLE_HINT` and `appVisibilityRefusal()`. An app-marked
  `tools/call` for a tool whose `_meta.ui.visibility` does not include `"app"`
  is refused with code `APP_TOOL_NOT_VISIBLE`; absent visibility still defaults
  to `["model", "app"]`; explicit `["model"]`, `[]` and malformed values fail
  closed.
- `console/agent-env-mcp-server/src/runtime.ts`: call `appVisibilityRefusal`
  in the shared guarded wrapper directly after `appOnlyToolRefusal`, before
  policy, approval, audit or handler execution.
- `console/agent-env-mcp-server/src/mcp-apps/view-bridge.ts`: new host-side
  `McpAppsViewBridge` (and `createMcpAppsViewBridge`). `callTool` and the
  minimal JSON-RPC `handleMessage` gate `tools/call` against the server tool
  list: unknown tools and tools without app visibility get the same
  `VIEW_TOOL_NOT_VISIBLE` refusal (JSON-RPC `-32602 Invalid Params`), and the
  forwarded request never runs. `requestHost` gates `ui/download-file` on
  `hostCapabilities.downloadFile`, `ui/open-link` on `hostCapabilities.openLinks`
  and `ui/set-view-state` on `hostCapabilities.viewState`, refusing with
  `HOST_CAPABILITY_MISSING` before any host action. A `ui/download-file`
  approval is bound to the current view generation: `navigateView()` starts a
  new generation, aborts a pending confirmation prompt and clears earlier
  grants; a late approval or stale grant is refused with
  `DOWNLOAD_CONSENT_EXPIRED` and never reaches the host handler. Grants from
  `grantDownloadFile()` are single-use and valid only in the generation that
  issued them.
- `console/tests/mcp-apps.test.ts`: add the three required cases plus the
  server-floor probe through the real MCP client:
  1. view tries to call a model-only tool (`visibility: ["model"]`, plus `[]`,
     malformed and unlisted) — refused with `VIEW_TOOL_NOT_VISIBLE`; JSON-RPC
     returns `-32602` and does not echo arguments; dual/app-only/default tools
     are forwarded; the MCP server also refuses an app-marked call to a
     synthetic model-only read-only tool with `APP_TOOL_NOT_VISIBLE` before the
     handler, while the model can still call it;
  2. missing host capability — `ui/download-file`, `ui/open-link` and
     `ui/set-view-state` are refused with `HOST_CAPABILITY_MISSING` and the
     host forwarder is not called; a host with only `openLinks` can open a link
     but still cannot download;
  3. `ui/download-file` approval after navigation — pending prompt is aborted,
     late `true` is refused with `DOWNLOAD_CONSENT_EXPIRED`, an explicit grant
     from the old generation is expired, and a fresh grant in the new
     generation succeeds once.

## 2. Checks

- `npx tsx tests/mcp-apps.test.ts` → `ALL MCP APPS TESTS PASSED`, exit 0; all
  existing R252/R409/R415/R427 assertions still pass.
- `cd console && npm run lint` (tsc), `npm run verify:generated`,
  `npm run security:scan`, `npm test`, `MCP_AIO_DIR=. node scripts/check-facts.mjs`
  and `git diff --check` as recorded in the delivery message; see section 3
  for the results written after the run.
- No `console/docs/proof` screenshot or browser check is needed: no HTML view,
  console UI or response shape changed that the views render; only a new
  server module, one guard function and its call site were added.

## 3. Results

- `cd console && npm run lint` → exit 0.
- `cd console && npx tsx tests/mcp-apps.test.ts` → exit 0
  (`ALL MCP APPS TESTS PASSED`).
- `cd console && npm test` → exit 0 (full suite, including `mcp-apps.test.ts`).
- `cd console && npm run verify:generated` → `PASS verify:generated: 22/22
  artifacts fresh`.
- `cd console && npm run security:scan` → exit 0 (0 high findings; refresh of
  `console/docs/proof-security/dependency-scan.md` for the one added source
  file, 445 source files / 227260 lines, is part of this change).
- `MCP_AIO_DIR=. node scripts/check-facts.mjs` → 397 tools in 53 groups,
  20 hosts, 88 suites, 7 profiles at 0.1.75.
- `git diff --check` → clean.

## 4. Upstream repair included in this commit

While rebasing onto `origin/main`, the tip (`222b3773`, "fix: restore
console/package.json after placeholder commit") replaced
`console/package.json` with the single line `PLACEHOLDER_WILL_FIX`, so every
npm script and `check-facts` failed. The file is restored byte-for-byte from
its parent `582ce7de` (and is identical to the valid restore in `b7cb2a64`).
No dependency, script or version changed: 0.1.75, 397 tools in 53 groups.

## 5. Limits

- The new `McpAppsViewBridge` is a host-side library; no host application in
  this repository embeds it yet. Its behavior is covered by direct unit tests
  of the bridge and by the server-side `appVisibilityRefusal` probe through the
  real MCP client. Browser iframe navigation is represented by `navigateView()`;
  no browser host is exercised here.
- `ui/download-file` consent is enforced by the bridge's generation-bound
  approval path; the existing R415 guard still keeps every shipped `ui://` view
  free of download, open-link and navigation actions.
- No new tool, group, profile, version, release, publish or tag.
