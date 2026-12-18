# R174 — `Console widths`: tool names in the mcp-fleet view (L8, round 19)

## Problem

The `Console widths` job in `.github/workflows/ci.yml` failed on run
`49763528668` (commit `e0e39e5`, 2026-12-16, job `153304109303`) with five
layout QA findings:

```
- layout QA at mcp-fleet 1024px pl: text clipped with ellipsis (EN fits): dojo_export_session_report
- layout QA at mcp-fleet 1024px de: text clipped with ellipsis (EN fits): dojo_export_session_report
- layout QA at mcp-fleet 1024px es: text clipped with ellipsis (EN fits): dojo_export_session_report
- layout QA at mcp-fleet 1024px uk: text clipped with ellipsis (EN fits): dojo_export_session_report
- layout QA at mcp-fleet 1024px fr: text clipped with ellipsis (EN fits): dojo_export_session_report
```

The real DOM node was the top-tools name button in
`console/src/views/McpFleetOverviewView.tsx` (line 957 at `e0e39e5`):

```tsx
className="font-semibold text-accent hover:underline truncate cursor-pointer"
```

It used `truncate` (`text-overflow: ellipsis; overflow: hidden`) and had no
`title`. Layout QA compares the localized page with the English baseline by
DOM path (`console/scripts/i18n-widths.mts`, `clipped` rule); when the
localized render has the tool list while the earlier English baseline at the
same path holds a different text, the same tool name reads as "clipped only
outside English". The English text for the same name fits, so the defect was
the ellipsis node, not the translation width.

## Fix

The current `main` already carried the class change `truncate` →
`break-words` on that button and `title` on the other server-name/endpoint
`truncate` nodes in the view. R174 keeps that primary fix and closes the same
class of defect in every remaining `mcp-fleet` component:

- `console/src/views/McpFleetOverviewView.tsx`
  - top-tools name button: `break-words` (no `truncate`), `title={tool.toolName}`,
    left group gets `min-w-0` so it wraps before it can push the row;
  - tools table name button: `break-words`, `title={tool.toolName}`.
- `console/src/components/McpJsonRpcTelemetryDrawer.tsx`
  - tool selector column widened `md:col-span-5` → `md:col-span-6` (the
    simulate-error column `md:col-span-4` → `md:col-span-3`, total stays 12),
    so `dojo_export_session_report (optimization_journal)` fits at 1024 px;
  - the select and every option carry a full-name `title`;
  - the truncated server name, frame id and SHA-256 line carry `title`.
- `console/src/components/McpFleetAuditExportModal.tsx`
  - export-history row gets `min-w-0 flex-1` and a full-text `title`;
  - the frame tool name wraps (`break-words`) and has `title`.

No threshold, route, test exclusion or QA rule was changed; the `clipped`
rule in `console/scripts/i18n-widths.mts` and the zero-finding gate stay as
they are. No ranking, telemetry or data logic changed.

## Regression guard

`console/tests/self-improvement.test.ts` block 75f (R174) in
`runConsoleLayoutSuite`:

- the mcp-fleet top-tools name must keep the `break-words` class and the old
  `hover:underline truncate cursor-pointer` class must not return;
- the tool-name buttons carry `title={tool.toolName}`;
- the telemetry drawer keeps the wider `md:col-span-6` selector column and
  full-name `title` on the select and options;
- every line containing `truncate` in the three mcp-fleet components has
  `title=` in its opening tag, so no truncated text loses its full value.

## Local gates (2026-12-18)

| Gate | Result |
| --- | --- |
| `npm run lint` (console) | exit 0 (`tsc --noEmit`) |
| `npm run build` (console) | exit 0 (`server.mjs=3590.0KiB`, `stdio.mjs=5034.6KiB`) |
| `npm run i18n:gate` (console) | exit 0 (`OK (103 UI files + server files, 96 allowlisted texts, 3 allowlisted paths)`) |
| `npm test` (console, full) | exit 0 (`PASS R103 host smoke: real SDK client over Streamable HTTP, R96 surfaces, sources and webhooks, 13523 ms`) |
| `npx tsx scripts/i18n-widths.mts` (console, real Chromium 141.0.7390.37; the package has no `widths` script) | exit 0 — 50 routes × 375/768/1024/1440 px × en/pl/de/es/uk/fr = 1200 measurements; `Overflow: 0 of 1200`, `Polish in English: 0 words and 0 letters on 0 routes (50 routes read clean)`, `Layout QA: 0 findings on 0 of 1200 views (3600 checks: overlap, clipped label, chrome height)`; `Width proof passed` |
| `npm run verify:docs` (repo root `agent-env-mcp-server/`) | exit 0 |
| `npm run check:facts` (repo root) | exit 0 (`0.1.72 with 382 tools in 52 groups, 88 test suites, 7 client profiles`) |

The Chromium run used Playwright's Chromium 141 headless shell with the local
system libraries and fonts loaded through `LD_LIBRARY_PATH`/`FONTCONFIG_FILE`
(no repository change); the refreshed report is
`console/docs/proof-i18n/widths.md`. On `main` the CI `Console widths` job
also passed on the previous commits (`50259182585`, `50257073858`,
`50252572459`), so the widened selector and titles are a hardening addition,
not a lowering of the gate.

## Verification of nearby views

The same full Chromium run covers all 50 console routes at all four widths
and six languages, including the drawer/modal host route `mcp-fleet`: zero
ellipsis clips, overlaps, vertical growth or overflow. The `truncate`-without-
`title` scan in block 75f covers the three mcp-fleet components; the other
views keep their own `title`/wrapping guards from block 75.
