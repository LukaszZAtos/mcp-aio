# R232 / T30 — MCP Apps third wave: approvals and tasks, memory explorer, test and sandbox inspector

Date: 2026-12-18. Version stays 0.1.72; no tool count change from this round
(main carries 386 tools in 52 groups after the parallel R226 merge), 88 suites,
7 profiles, 20 hosts, 8 themes, 6 languages.

## Scope delivered

No new MCP tool is registered. Three focused `ui://` resources are registered
next to the five R220 resources (eight in total) and attached with
`_meta.ui.resourceUri` to existing read-only tools:

| View resource (`ui://`) | Attached existing read-only tools | Safe content |
| :--- | :--- | :--- |
| `ui://mcp-aio/approvals-tasks` | `task_list` (reads pending OOB approvals through the existing read-only `mcp_apps_status`) | Task `id`, `title`, `status`, counts; pending OOB approvals (`id`, `tool`, `action`, `tokenId`, `createdAt`, `expiresAt`). No arguments, digests, secrets or task notes. |
| `ui://mcp-aio/memory-explorer` | `knowledge_context`, `memory_list`, `skill_list`, `knowledge_vault_list`, `rag_collections` | Memory keys/tags/score/updatedAt; skills; reflections; vault entries; RAG collection counts; graph edge endpoints/relation/weight. No memory values, excerpts, raw content or edge notes. |
| `ui://mcp-aio/test-inspector` | `test_failures`, `sandbox_list` (loads the missing test or sandbox part through the other read-only tool) | Run id, runner, exit code, counts, failure names/suites/locations, sandbox cells, execution status/exit code/duration. No failure messages, output tails, arguments, stdout, stderr or return values. |

Existing tool descriptions, input schemas, output schemas and the original
`_meta.ui` mapping (`mcp_apps_status` → `server-status`, `mcp_apps_diff` → `diff`,
`mcp_apps_budget` → `budget`) are unchanged; `console/surface-pin.json` still
matches. `installMcpAppsToolMeta` strips `_meta.ui` for hosts without the
extension, and `AGENT_ENV_MCP_APPS=off` strips every `_meta.ui` for every host.
Every attached tool keeps its text + `structuredContent` fallback.

## Security properties

- Each view is a self-contained HTML5 document built with the R220 `shell()`:
  CSP meta tag (`default-src 'none'`, inline style/script only), no CDN, no
  external URL, no external font/image/script.
- `prefers-reduced-motion` removes motion; scroll regions use
  `tabindex="0"`, `role="region"` and accessible names.
- No approval arguments/digests/secrets, task notes, memory values/excerpts,
  raw content, edge notes, failure messages, output tails, sandbox arguments,
  stdout, stderr or return values are rendered.
- `AGENT_ENV_MCP_APPS=off` remains a kill switch; the tools stay registered.

## Console and site

- Console `?view=mcp-apps` (`console/src/views/McpAppsPreviewView.tsx`) adds
  three preview cards from `GET /api/tasks`, `GET /api/memory`,
  `GET /api/skills`, `GET /api/knowledge-vault`, `GET /api/rag` and
  `GET /api/sandboxes` with reduced safe payloads, and lists all eight
  resources with their attached tools. The inspector preview combines live
  sandbox data with a clearly marked sample test run. New `mcpApps.*` keys
  live in `console/scripts/i18n-base.json` and the four locale `part-r220.json`
  files; catalogs rebuilt with `npx tsx scripts/i18n-build.mts` (7,826 keys,
  0 gaps, 6 languages, EN without Polish strings). 8 themes unchanged.
- Product site: MCP Apps section copy updated in all six languages
  (`src/i18n/copy/lazy-{en,pl,de,es,fr,uk}.ts`), three new sample cards in
  `src/mcp-apps-content.ts` with safe sample payloads in
  `src/mcp-apps-data.ts`; exact view HTML comes from the canonical generators.
  No manual screenshot links were added. `structured-data.generated.ts`
  regenerated with `bun scripts/generate-structured-data.ts`.
- Docs: `console/docs/mcp-apps.md`, `console/docs/operator-runbook.md`
  section 57.1, `console/CHANGELOG.md` under 0.1.72, `console/README.md`.

## Tests

`console/tests/mcp-apps.test.ts` now checks:

- plain host: no `_meta.ui` on the three MCP Apps tools and all eight attached
  tools; `resources/list` includes all eight focused views with the MCP Apps
  MIME type;
- capable host: `_meta.ui.resourceUri` and visibility on all attached tools;
- fallback for `task_list`, `memory_list`, `skill_list`, `knowledge_context`,
  `knowledge_vault_list`, `rag_collections`, `test_failures`, `sandbox_list`:
  text and `structuredContent` agree;
- every view: HTML5, CSP meta tag, `prefers-reduced-motion`, `ui/initialize`,
  `ui/notifications/initialized`, `ui/notifications/tool-result`, no external
  URL, `_meta.ui.prefersBorder`, plus forbidden raw-field checks for the new
  views;
- `AGENT_ENV_MCP_APPS=off`: zero `_meta.ui` entries even for a capable host.

Result: `npx tsx tests/mcp-apps.test.ts` -> `ALL MCP APPS TESTS PASSED`.

## Gates

All run on 2026-12-18/19 unless noted; exit codes 0:

- `console`: `npm run lint` (tsc --noEmit) -> 0; `npm run build` -> 0 (client
  vite build and `dist-server/` build); `npm run i18n:gate` -> OK (108 UI files
  + server files, 98 allowlisted texts, 4 allowlisted paths); full `npm test`
  -> 0 (all 52 commands in the chain, including `mcp-apps.test.ts`,
  `site-start-data.test.ts`, `site-structured-data.test.ts`,
  `site-gallery-data.test.ts`, `lazy-tools.test.ts`).
- `console`: `npm run security:scan` -> `high=0 medium=80 files=311
  packages=391 poisoningTools=381 poisoningSkills=6 poisoningBridge=0
  poisoningBlocking=0 poisoningWarnings=0 surfacePin=match
  surfaceManifest=match` (rebuilt report included).
- root: `MCP_AIO_DIR=$(pwd) npm run check:facts` -> 0 after rebase onto
  1cbe81b8 (`facts match: 0.1.72 with 386 tools in 52 groups, 88 test suites,
  7 client profiles (local checkout)`; `server schema tokens fresh`).
- `agent-env-mcp-server`: `npm test` -> 0 (`557 passed, 0 failed` after build,
  gate, registry, docs, smoke); `npm run verify:docs` -> 0 ("Every link
  resolves, every anchor exists, every number matches the registry...").
- Note: `verify:docs` flagged a pre-existing citation in the R228 proof
  (the release SBOM file `sbom.cdx.json`, an artifact generated only by the tag release
  workflow). The sentence was reworded to name the file without a repo-relative
  path; no R228 code or manifests changed.
- Not run: a separate product-site build (the checkout has no root
  `node_modules`); site data and copy are covered by the console site tests in
  the full `npm test` chain.
