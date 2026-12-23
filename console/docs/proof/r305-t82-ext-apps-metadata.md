# R305 / T82 — ext-apps 2.2.0 display-mode metadata (proof)

Date: 2026-12-19. Version stays 0.1.72; 397 tools in 53 groups, 88 test suites, 7 client profiles. No threshold, startup gate config, p95 limit, conformance baseline, git tool, console route or other tool shape change. `console/p3/` was not touched.

## Sources checked (versions and dates)

Checked on 2026-12-19 directly from the ext-apps repository, not only from the round 30 research note:

| Source | Version / date | What it says |
| --- | --- | --- |
| ext-apps release `v2.2.0` | released 2026-12-16T20:06:25Z | ships the resource display-mode fields in the ext-apps source files spec.types.ts and generated schema.ts |
| ext-apps PR #845 | merged 2026-12-16 | moved display-mode declaration to the UI resource, deprecated `appCapabilities.availableDisplayModes`, resource list wins, hosts ignore unknown modes |
| ext-apps draft spec (`specification/draft/apps.mdx` on `main`) | draft | `McpUiResourceMeta` carries `availableDisplayModes?: Array<"inline" \| "fullscreen" \| "pip">` and `preferredDisplayMode?: "inline" \| "fullscreen" \| "pip"` on `_meta.ui` (listing and read content); preferred mode is a hint and must be in `availableDisplayModes` if set; view reads actual mode from `hostContext.displayMode` |
| ext-apps stable spec (`specification/2026-01-26/apps.mdx`) | stable 2026-01-26 | does **not** have either field on the UI resource; display modes are declared only through `appCapabilities.availableDisplayModes` |
| `McpUiDisplayModeSchema` in v2.2.0 generated schema | v2.2.0, 2026-12-16 | `z.union([z.literal("inline"), z.literal("fullscreen"), z.literal("pip")])`; no other allowed values |

**Final vs draft:** the spec is still **draft** for these fields. They are released in ext-apps v2.2.0 types/schema, but the stable 2026-01-26 specification does not define them on the resource. The implementation therefore gates both fields behind one constant.

## Fields added

On the UI resource `_meta.ui` (same object on both the `resources/list` entry and the `resources/read` content item, for all eight `ui://` views):

- `availableDisplayModes: ["inline", "fullscreen"]`
- `preferredDisplayMode: "inline"`

Placement and constraints:

- Tool metadata is unchanged: no display-mode fields and no `_meta.ui.entrypoints` on any tool.
- `ui/initialize` keeps `appCapabilities: { availableDisplayModes: ["inline", "fullscreen"] }` as the deprecated host fallback, as T82 requires.
- `pip` is a valid `McpUiDisplayMode` in ext-apps 2.2.0, but no view implements picture-in-picture, so it is **not** advertised.
- Display modes change presentation only. The views stay read-only; no mode adds a write action, download, top-level navigation or external origin.
- Both fields are gated by `MCP_APPS_RESOURCE_DISPLAY_MODE_META` in `console/agent-env-mcp-server/src/mcp-apps/spec.ts`. Setting it to `false` removes both fields from every listing and read result (one-line change).
- Values are validated by `mcpAppsDisplayModeMeta` against the three ext-apps 2.2.0 allowed values. An unknown mode, an unknown preferred mode, or a preferred mode outside the available list throws instead of passing through.

## Changes

1. `console/agent-env-mcp-server/src/mcp-apps/spec.ts`: added `MCP_APPS_RESOURCE_DISPLAY_MODE_META`, `MCP_APPS_DISPLAY_MODE_VALUES`, `McpUiDisplayMode`, `MCP_APPS_SUPPORTED_DISPLAY_MODES`, `MCP_APPS_PREFERRED_DISPLAY_MODE` and `mcpAppsDisplayModeMeta`.
2. `console/agent-env-mcp-server/src/mcp-apps/resources.ts`: `uiMeta` is now `{ ui: { prefersBorder: true, ...displayModeMeta } }`, with `displayModeMeta` computed from the gated helper and reused by listing and read.
3. `console/tests/mcp-apps.test.ts` (existing suite, no new suite): imports the new exports; checks the ext-apps v2.2.0 allowed values and the local Zod mirror of `McpUiDisplayModeSchema` / resource `_meta.ui`; checks all eight resources in `resources/list` and `resources/read` carry valid metadata with `["inline", "fullscreen"]` and preferred `"inline"`, no `pip`, no `entrypoints`; checks unknown and out-of-list modes are rejected; checks `tools/list` stays at 397 tools with and without MCP Apps and no tool carries `_meta.ui.entrypoints`.
4. `console/docs/mcp-apps.md`: updated sources checked date, resource fetch/listing metadata, and added the "Display modes (R305 / T82)" section with the draft status, field placement, supported modes and one-line gate.
5. `console/CHANGELOG.md`: R305 entry under `## 0.1.72 - 2026-12-16`.
6. `console/docs/proof-security/dependency-scan.md`: refreshed by `npm run security:scan` after rebasing on upstream R304 and R303 (source files 321, source lines 175485; high=0, medium=86). Before those rebases the scan reported files=320, source lines 174775, high=0, medium=85.

## T81 read-only guard check

T81 is **not on `main`** at the base commit `c0b1f351` (`console/tests/mcp-apps.test.ts` has no `download`/`allow-downloads`/`window.open`/`location.href` guard; T81 appears only in the round 30 research file, and there is no T81 commit on the branch). Because the guard is absent, no T81 compatibility check was added here, as instructed by the request ("if that guard is on main"). The new metadata itself adds no download, navigation or write behaviour.

## Test and gate results

- `cd console && npx tsx tests/mcp-apps.test.ts`: exit 0, `ALL MCP APPS TESTS PASSED`.
- `cd console && npx tsx tests/server-card.test.ts`: exit 0, PASS R82 Server Card and AI Catalog, PASS R138 signed manifest, PASS R293 discovery readiness.
- `cd console && npx tsx scripts/context-cost-check.mts --live`: exit 0; all 7 profile prefixes byte-identical across repeat calls and restart; tokens match the profile table within 1 token; hashes match `console/scripts/context-cost-prefix-hashes.json`:
  - gateway tools=5 tokens=2533 hash=405cf328b4faf311
  - minimal tools=21 tokens=11485 hash=79d39769844f613c
  - coding tools=40 tokens=20601 hash=357ccfe989dbf7dd
  - orchestrator tools=57 tokens=32544 hash=aded917e6d6df408
  - research tools=180 tokens=89267 hash=7b2726e73c20d58b
  - ops tools=227 tokens=113448 hash=6c81bc205ebe62f5
  - full tools=382 bytes=669625 tokens=190610 hash=d75fae293f7ec99b
- `cd console && npm run lint`: exit 0 (`tsc --noEmit`).
- `cd console/agent-env-mcp-server && npm run verify:docs`: exit 0 (`verify:docs 29 files`; links, claims, console catalogue and unpublished-version checks pass).
- `MCP_AIO_DIR=. node scripts/check-facts.mjs`: exit 0 (`facts match: 0.1.72 with 397 tools in 53 groups, 88 test suites, 7 client profiles`).
- `cd console && npm run security:scan`: exit 0, `high=0 medium=86 files=321 packages=394 ... surfacePin=match surfaceManifest=match` on the rebased tree (before the R304 rebase: `high=0 medium=85 files=320 packages=394`).
- `cd console && npm test`: exit 0 in the background run, final line `ALL 88 ALL-IN-ONE MCP PLATFORM TEST SUITES PASSED`.
- Extra diagnostic (not a requested gate): after `npm run build:server`, `npx tsx scripts/bench-server.mts --startup-gate --no-write` reported `FAIL startup-gate coldStartMs=1208.53 (limit 675)` on this cloud VM (earlier local runs ranged 903-1192 ms; RSS gates passed). The change adds only small resource-metadata constants at startup, no new imports or eager work; the CI startup gate run on the pushed commit is the authoritative check.

## Left out and why

- `pip` was not advertised: no view implements picture-in-picture, and claiming a mode we cannot serve is forbidden.
- `_meta.ui.entrypoints` was not added to tools: it would change `tools/list` bytes and the 7 prefix hashes (explicitly forbidden by T82).
- `appCapabilities.availableDisplayModes` was not removed: ext-apps keeps it as the host fallback until hosts read the resource metadata.
- No new tool, write/download action, navigation action, version bump, threshold or baseline change.
