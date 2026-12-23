# R477 — MCP Apps views for code health and security scan, plus research pass

Date: 2026-12-23. Repository: `mcp-aio`, branch `main`, console version
`0.1.75`. No tool, group, profile, version, threshold or budget changed: the
surface stays 397 tools in 53 groups, 88 test suites, 20 hosts and 7 profiles.

## 1. Research pass (read 2026-12-23)

| Source | What it says | Decision |
| --- | --- | --- |
| [MCP roadmap](https://modelcontextprotocol.io/development/roadmap) (last updated 2026-11-16) | The next specification release is targeted for 2027-03-30 on a six-month cycle, with soft freeze 2027-01-15. Priority areas are agentic messaging, HTTP-native transport/caching, agent identity and improved primitives. | Confirms direction; no new stable core requirement is due now. |
| [MCP draft changelog](https://modelcontextprotocol.io/specification/draft/changelog) | Since the released 2026-07-28 revision the draft contains only the CIMD draft-03 reference update and optional `_meta` restoration on sampling, elicitation and roots params/results. | Draft only; no server behavior change needed. The watchlist review stays 2027-01-08. |
| [MCP Apps docs](https://modelcontextprotocol.io/docs/extensions/apps) and [ext-apps v2.2.0](https://github.com/modelcontextprotocol/ext-apps/releases/tag/v2.2.0) (released 2026-12-16, latest) | Stable extension `io.modelcontextprotocol/ui` (spec 2026-01-26): a tool advertises a `ui://` resource in `_meta.ui.resourceUri`; the host renders self-contained HTML in a sandboxed iframe and sends tool results over `postMessage`. v2.2.0 remains the latest release. | Real, current and safe. Add views for the two read-only tools added in R464/R465 that had structured output but no view: `code_health` and `secret_scan`. |
| [TypeScript SDK releases](https://github.com/modelcontextprotocol/typescript-sdk/releases) and `@modelcontextprotocol/server` 2.6.0 (17 Dec 2026, latest) | 2.6.0 remains the latest SDK package. | Already installed and used; no upgrade or tool change. |
| [MCP conformance releases](https://github.com/modelcontextprotocol/conformance/releases) / npm `@modelcontextprotocol/conformance` 0.2.0 (17 Dec 2026, latest) | 0.2.0 is still the latest published conformance package. | No new scenario or fixture change in this round. |
| Open MCP proposals: SEP-3635 file uploads/downloads, SEP-3602 HTTPS for protected endpoints, SEP-3676 unified typed tool results, `notifications/tasks` via `subscriptions/listen` | All remain open/draft or depend on SDK event-kind support not present in SDK 2.6.0 (`ServerEventBus` maps only tools/prompts/resources list-change and resource-updated events). | Not adopted without a released contract and scope decision. The safe, stable MCP Apps gap was taken instead. |

## 2. What changed

- `console/agent-env-mcp-server/src/mcp-apps/spec.ts`: added
  `MCP_APPS_RESOURCES.codeHealth` (`ui://mcp-aio/code-health`) and
  `MCP_APPS_RESOURCES.securityScan` (`ui://mcp-aio/security-scan`);
  added both to `MCP_APPS_FOCUSED_RESOURCES`; attached
  `code_health -> ui://mcp-aio/code-health` and
  `secret_scan -> ui://mcp-aio/security-scan` in
  `MCP_APPS_ATTACHED_TOOL_RESOURCE`; added
  `secret_scan: [{ type: "global" }]` to `MCP_APPS_TOOL_ENTRYPOINTS` because
  its schema accepts `{}`. `code_health` requires `action`, so it has no
  entrypoint. No `mcp_apps_*` tool mapping changed.
- `console/agent-env-mcp-server/src/mcp-apps/resources.ts`: registered the two
  new resources with `mimeType: text/html;profile=mcp-app`, the same display
  mode metadata, `prefersBorder` and no external CSP origins. The doc comment
  now says ten resources.
- `console/agent-env-mcp-server/src/mcp-apps/views.ts`: added
  `codeHealthHtml()` and `securityScanHtml()`, both built with the shared
  `shell()` (one self-contained HTML5 document, CSP meta tag, no external
  origin, `prefers-reduced-motion`, opt-in view state).
  - Code health view: static hint report with action, scanned counts,
    complexity threshold, truncation, warnings and findings (rule, kind,
    severity, file, line, end line, symbol, metric and server-generated hint
    message). It never reads raw source fields.
  - Security scan view: target metadata, scanned counts, clean/truncated
    status, findings (rule, kind, severity, file and line, the
    server-redacted match and `likelyTestFixture`), skipped files and
    warnings. It never reads raw text or file contents.
  - Neither view calls any tool; both render only the tool result delivered by
    the host. No write action, download, navigation or external request is
    added.
- `console/agent-env-mcp-server/src/tools/symbols.ts` and
  `console/agent-env-mcp-server/src/tools/secrets.ts`: the `code_health` and
  `secret_scan` registrations now carry `_meta: mcpAppsAttachedMeta(...)`.
  Descriptions, input schemas and output schemas are unchanged, so
  `console/surface-pin.json` still matches (verified by `security:scan`).
  `installMcpAppsToolMeta` strips `_meta.ui` for hosts without MCP Apps and
  `AGENT_ENV_MCP_APPS=off`; every tool keeps its text + `structuredContent`
  fallback.
- Console `?view=mcp-apps`: the registered resources table in
  `console/src/views/McpAppsPreviewView.tsx` now lists `code_health` and
  `secret_scan`; no admin preview cards were added because no admin data route
  exists for these tools. `mcpApps.resourcesHint` now says ten resources in all
  six languages; the i18n catalog inputs and generated catalogs were rebuilt
  (`7,950 keys`, six languages, 0 gaps).
- Product site: added `SAMPLE_CODE_HEALTH` and `SAMPLE_SECURITY_SCAN` in
  `src/mcp-apps-data.ts`, two canonical sample cards in
  `src/mcp-apps-content.ts` and ten-view copy plus two item captions in all six
  `src/i18n/copy/lazy-*.ts` languages; `src/sections/layouts.ts` says ten HTML
  views. `src/build-id.ts` was regenerated to `6800828dd5ee70f7`.
- Docs: `console/docs/mcp-apps.md` (ten views, new table rows, R477 attachment
  and safe-field notes, entrypoints, console preview, tests),
  `console/docs/operator-runbook.md` section 57.2, `console/README.md`,
  `console/CHANGELOG.md` under Unreleased.
- Tests in existing `console/tests/mcp-apps.test.ts` (88 suites stay 88):
  expected entrypoint for `secret_scan`; two focused view checks
  (`Code health hints`, `Security scan findings`); forbidden raw-field
  assertions for both new views; fallback text/structuredContent checks for
  `code_health` and `secret_scan`; view count 8 -> 10 for all generic
  relay/CSP/no-download/view-state checks.

## 3. Verification performed

Local targeted checks:

- `cd console && npx tsx tests/mcp-apps.test.ts` -> `ALL MCP APPS TESTS PASSED`
  (covers tools/list, resource list/read, the ten views, relay/CSP and view
  state, entrypoints, off switch and safe-field assertions).
- Temporary jsdom render check for both new views (removed before commit):
  `code-health: ok (1)` and `security-scan: ok (findings)`; it rendered sample
  findings, warnings and skipped files and confirmed no full secret appeared.
- `cd console && npx tsx tests/site-start-data.test.ts` -> passed.
- `cd console && npx tsx tests/site-structured-data.test.ts` -> passed
  (6 languages, 4 types each, 10 FAQ questions per language, version 0.1.75).

Repository gates:

- `cd console && npm run lint` (`tsc --noEmit`) -> exit 0.
- `cd console && npm run security:scan` -> `high=0 medium=116 files=417
  packages=391 poisoningTools=392 poisoningSkills=7 poisoningBridge=0
  poisoningFindings=3 poisoningExempted=3 poisoningBlocking=0
  poisoningWarnings=0 surfacePin=match surfaceManifest=match` (report updated).
- `MCP_AIO_DIR=. node scripts/check-facts.mjs` -> `facts match: 0.1.75 with
  397 tools in 53 groups, 20 hosts, 88 test suites, 7 client profiles`.
- `cd console && npm run verify:generated` -> `PASS verify:generated: 20/20
  artifacts fresh`.
- `cd agent-env-mcp-server && npm run verify:docs` -> **PASS** (29 files;
  re-run after this proof was added).
- `cd console && npm test` -> **PASS**, exit 0 (full 88-suite chain, including
  `mcp-apps.test.ts`, the site suites, console views and i18n checks).

## 4. Limits

- The views were checked with the existing offline MCP Apps tests, static
  security assertions and a temporary jsdom render check, not in a real
  MCP Apps host iframe. The host-side integration remains covered by the
  existing MCP Apps handshake contract and the `?view=mcp-apps` preview.
- No new protocol proposal was implemented; open SEPs and SDK-dependent
  `notifications/tasks` stay on the watchlist.
