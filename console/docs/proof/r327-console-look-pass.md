# R327 — operator console look pass at 375 / 768 / 1024 / 1440 (proof)

Date: 2026-12-19. Based on `main` at `b5aa31db` after `git pull --rebase
origin main`; no earlier R327 work was present. Version stays `0.1.72`; 386
tools in 52 groups, 88 test suites, 7 client profiles. CHANGELOG entry is under
`## 0.1.72` in `console/CHANGELOG.md`. Default theme is Phosphor ("Retro
terminal"), captured in every shot. No palette/theme rename, no new UI string,
no locale change, no server request path, threshold, conformance baseline,
workflow or site source change, and no version bump.

## Method

- Captures: 10 views (`overview`, `tools`, `skills`, `memory`, `goals`, `runs`,
  `costs`, `consent`, `settings` modal, `agent-panel`) at 375, 768, 1024 and
  1440 px, in Phosphor, full page. The **before** set is the production build
  of the base tree; the **after** set is the production build after every
  change below. Both sets were captured with the same Playwright script on a
  local server with `AGENT_ENV_DEMO=1`, a temporary `AGENT_ENV_HOME` and UI
  token login.
- Files: `r327-shots/before/<view>-<width>.png` and
  `r327-shots/after/<view>-<width>.png` (40 pairs), plus measured
  `r327-shots/{before,after}/audit.json` (`pageScrollWidth`, clipped elements,
  overflow, tiny controls, `break-all`/`anywhere` usage). A stray debug
  capture in the before folder was deleted.
- Automated checks against the final build:
  - `OVERFLOW_ROUTES_375 ok`: 49 routes at 375 px, no horizontal page scroll
    (`scrollWidth == 375`).
  - `AXE_PHOSPHOR ok 0 violations (9 views x 2 widths)`: Phosphor theme axe run
    at 1440 and 375 px.
  - `OVERFLOW_6_LANGS_375 ok (9 views x 6 languages)`: 54 locale/view pairs at
    375 px, no page scroll and no element past the viewport outside a declared
    horizontal scroller.
  - `AGENT_PANEL ok open`: the agent panel opens from the console.
  - Tool call from the Tools inspector: `memory_list` with `{}` ->
    `Result: success · Time: 197 ms · Session: op_ses_mxuxs74p_accd0154 ·
    Trace: trc_d8c1ce166b`.

## Flaw list, ranked by visibility

| # | View / width / languages | Flaw | Status and change |
| --- | --- | --- | --- |
| 1 | All views, <=1023 px, all 6 languages | Wide tables collapsed and split headers/cells mid-word: `.overflow-x-auto > table` was forced to `min-width: 0 !important; table-layout: fixed`, and every `th`/`td` got `min-width: 0` + `overflow-wrap: anywhere` + tiny padding. `select, input, textarea { width: 100% }` stretched checkboxes and radios to full width. The global `body { overflow-wrap: anywhere }` and the mobile `button, .whitespace-nowrap` wrap rule are load-bearing for narrow layouts elsewhere, so they stay; the fix is local where they caused a defect. | **Fixed** in `console/src/index.css`: removed the fixed-table override and cell padding/nowrap overrides; wide tables keep their minimum width and scroll inside `.overflow-x-auto`; added higher-specificity rules so table headers, table buttons and nowrap cells inside a scroller stay nowrap; width rule applies to `input:not([type='checkbox']):not([type='radio'])`; checkboxes keep their own small box. Views where `anywhere` split a title mid-word use `break-words` and stacked rows (below). |
| 2 | Overview, 375–1024 px | Exec summary title, readiness text and KPI labels were clipped/squeezed into narrow columns; reflection/run rows had a fixed `h-8` that clipped wrapped text; tools subtitle and header clipped; the grouped-tools table compressed columns; header actions crowded the title. | **Fixed** in `console/src/views/OverviewView.tsx`: wrapping summary header, one-column KPI bar on phones, `min-h` + stacking for run/reflection rows, stacked tools header/subtitle, `min-w-[34rem]` scrollable tools table, wrapping page header. |
| 3 | Tools (`mcp-catalog`), 375 px, all 6 languages | Tool name in the inspector header broke mid-word (`agent_activi ty`); filter row and selects were cramped; admin-mode checkbox was squeezed; long tool titles and the inspector header overflowed in longer translations; checkbox row stretched. | **Fixed** in `console/src/views/McpCatalogBridgeView.tsx`: mobile selects stack full-width, filter/admin labels can wrap (`max-w-full`, `min-h-6`, checkbox `shrink-0`), inspector header `flex-wrap`, tool list wraps with `line-clamp-2` titles, admin label wraps inside the viewport. |
| 4 | Runs (`dojo`), 375–768 px, all 6 languages | Suggestion tool names broke mid-word (`agent_env_dependency_docto r`, `agent_efficiency_symbol_skele ton`) because the title shared a row with the success/match metrics; auto-scale checkbox squeezed; long route-tab and export-button labels pushed the page to 391–434 px in DE/ES/FR/UK. | **Fixed** in `console/src/views/DojoRunsView.tsx`: suggestion card header stacks title, then the metrics row, at every width (`flex-col`), so `code.break-words` keeps full tool names; auto-scale label `min-h-6`/`min-w-0`; route tabs and export button wrap under 640 px (`sm:whitespace-nowrap`). |
| 5 | Costs, 375–1024 px | Token/result cells used `break-all` and the table columns squeezed values apart. | **Fixed** in `console/src/views/CostsView.tsx`: `break-all` -> `break-words` in three table cells; tables now keep their width and scroll inside `.overflow-x-auto`. |
| 6 | Memory fusion, 375 and 1440 px | D3 graph shrank with its viewBox to a tiny unreadable diagram at 375 with a large blank area below; header icons were vertically centred on the middle line; inspector title broke mid-word; history table squeezed columns; at 1440 the namespace list sat only in the left column leaving the right column blank below the main grid. | **Fixed** in `console/src/views/MemoryFusionView.tsx`: graph wrapper `overflow-x-auto` with `svg min-w-[760px]` (readable and scrollable at 375); header icon rows `items-start`; inspector title `break-words`; history table `min-w-[64rem]` + `break-words`; namespace directory moved below the main grid as a `grid-cols-1 sm:grid-cols-2 lg:grid-cols-3` card grid. |
| 7 | Agent panel, 375 px | Scope labels were cramped against their controls. | **Fixed** in `console/src/views/AgentPanelView.tsx`: labels get `min-h-6 py-0.5`. |
| 8 | Settings modal, 375 px | Close button was smaller than 30 px. | **Fixed** in `console/src/components/SettingsModal.tsx`: 32×32 px close button. |
| 9 | Mobile menu, 375 px | Close button was smaller than 30 px. | **Fixed** in `console/src/App.tsx`: 36×36 px close button. |
| 10 | Notification toasts, 375 px | Toast header and close buttons were cramped. | **Fixed** in `console/src/components/ResourceNotificationToasts.tsx`: wrapping header, title nowrap, 28 px icon buttons. |
| 11 | Goals (`workspace`), 375 px, all 6 languages | Long tab labels (`Zamiatacz pamięci…`, `Narzedzia…`, `Tareas y traspasos`) pushed the page to 412–431 px in PL/ES/FR/UK. | **Fixed** in `console/src/views/WorkspaceTasksView.tsx`: tab buttons wrap under 640 px (`max-w-full`, `whitespace-normal`, `sm:whitespace-nowrap`). |

Fixed: **11**. Left open with reasons: **4**.

## Left open

1. **Overview at 1440 px** — the right side under the diagnostics block has
   blank vertical space because the grouped-tools registry table on the left is
   much taller. Filling it needs new content or a different dashboard layout;
   not a clipping or readability defect.
2. **Memory D3 node labels** — labels are clamped to 22 characters with an
   ellipsis; the full key is in the node tooltip and the inspector. Keeping the
   graph readable on a 760 px canvas needs the clamp; no data is hidden from
   the inspector.
3. **Intentional truncation** — header cockpit values and table cells with
   `truncate`/`line-clamp` keep the full value in `title` or open in the
   inspector; `audit.json` clipped entries are these plus cells inside the
   horizontal table scrollers. Dense 28–30 px controls in data tables were kept
   for density; all close buttons now meet 32 px.
4. **Non-target routes outside this pass** — the all-routes audit found
   elements extending past the 375 px viewport inside clipped ancestors (page
   `scrollWidth` stays 375) on `orchestrator`, `approvals`, `skills-evals`,
   `graph` and `cost-attribution`. These views were not in the 10-view list for
   this round and were left unchanged; they need their own look pass.

## Worst three flaws — before and after

All links are relative to this file; each image is the full-page capture.

### 1. Overview at 375 px — clipped summary and rows

- Before: [`r327-shots/before/overview-375.png`](r327-shots/before/overview-375.png)
  — squeezed title/readiness/KPI columns, fixed-height reflection rows cut
  wrapped text, tools subtitle clipped.
- After: [`r327-shots/after/overview-375.png`](r327-shots/after/overview-375.png)
  — full-width summary with wrapping title, one-column KPI bar, rows grow with
  their text, tools table scrolls inside its card. Page `scrollWidth` 375.

### 2. Memory fusion at 375 and 1440 px — unreadable graph and empty column

- Before: [`r327-shots/before/memory-375.png`](r327-shots/before/memory-375.png)
  — graph shrinks to a tiny diagram with a large blank block below; header icon
  centred on the middle line.
- After: [`r327-shots/after/memory-375.png`](r327-shots/after/memory-375.png)
  — graph is a readable 760 px canvas inside a horizontal scroller; history
  table scrolls; namespaces are compact cards below.
- Before: [`r327-shots/before/memory-1440.png`](r327-shots/before/memory-1440.png)
  — namespace list occupies only the left column, right column blank beside it.
- After: [`r327-shots/after/memory-1440.png`](r327-shots/after/memory-1440.png)
  — balanced two-column main grid, namespace cards span the full width below as
  a three-column grid. Page `scrollWidth` 1440.

### 3. Costs at 375 px — squeezed and mid-word table cells

- Before: [`r327-shots/before/costs-375.png`](r327-shots/before/costs-375.png)
  — `break-all` cells and compressed table columns split labels and numbers.
- After: [`r327-shots/after/costs-375.png`](r327-shots/after/costs-375.png)
  — `break-words` labels, wide tables scroll inside their card, no page
  overflow (`scrollWidth` 375).

Other verified pairs: Tools admin checkbox/filter rows
(`r327-shots/after/tools-375.png`), Runs names and auto-scale checkbox
(`r327-shots/after/runs-375.png`), Settings 32 px close button
(`r327-shots/after/settings-375.png`), toast and agent-panel controls
(`r327-shots/after/agent-panel-375.png`).

## Changes

- `console/src/index.css`
- `console/src/views/OverviewView.tsx`
- `console/src/views/McpCatalogBridgeView.tsx`
- `console/src/views/DojoRunsView.tsx`
- `console/src/views/CostsView.tsx`
- `console/src/views/MemoryFusionView.tsx`
- `console/src/views/AgentPanelView.tsx`
- `console/src/views/WorkspaceTasksView.tsx`
- `console/src/components/SettingsModal.tsx`
- `console/src/components/ResourceNotificationToasts.tsx`
- `console/src/App.tsx`
- `console/scripts/r327-look-pass.mts`, `console/scripts/r327-check.mts`: capture
  and verification scripts used for this proof.
- `console/CHANGELOG.md`: R327 entry under `## 0.1.72`.
- `console/docs/proof-security/dependency-scan.md`: regenerated by
  `npm run security:scan` for the two added scripts (files 334).
- Proof captures and this file under `console/docs/proof/r327-*` (gitignored,
  added with `git add -f`).

## Gates and sizes

- `cd console && npm run typecheck` -> exit 0.
- `cd console && npm run build` -> exit 0; `dist-server/server.mjs` 3858.4 KiB,
  client entry `dist/assets/index-B2D6cNU8.js` 3,738.24 kB raw / 1,293.60 kB
  gzip, stylesheet `dist/assets/index-Dpyn8LJC.css` 132.50 kB raw / 19.76 kB
  gzip (console bundle, unchanged palette and theme set).
- `bun run build` at repo root -> exit 0, `check-budget: within budget`;
  `src/product.ts` restored afterward (site source unchanged).
- `cd console && npm run i18n:gate` -> exit 0 (`108 UI files + server files,
  101 allowlisted texts, 4 allowlisted paths`).
- `MCP_AIO_DIR=. npm run check:facts` -> exit 0 (`facts match: 0.1.72 with 386
  tools in 52 groups, 88 test suites, 7 client profiles`).
- `cd agent-env-mcp-server && npm run verify:docs` -> exit 0 (every link,
  anchor and registry number matches).
- `cd console && npm test` -> full 60-suite chain passed; the log ends at
  `context-ci-hook.test.ts: ok` and contains no failure. The layout suite in
  `self-improvement.test.ts` required `overflow-wrap: anywhere` in the narrow
  media query; the baseline rules keep it, and `npx tsx
  tests/self-improvement.test.ts` was run again after the final CSS/Dojo edits
  (exit 0).
- `npx tsx scripts/i18n-widths.mts` (the CI `Console widths` job) -> exit 0:
  `Width proof passed: no overflow, no new Polish in English, no layout QA
  findings` (49 routes x 4 widths x 6 languages, 1,200 screenshots; the
  regenerated `proof-i18n` output was restored so past proofs stay untouched).
- `cd console && npm run security:scan` -> exit 0 (`high=0 medium=96 files=334
  packages=391`); `security:scan` report refreshed for the two added scripts.
- `cd console && npm run verify:generated` -> exit 0 (`6/6 artifacts fresh`).

## Live build

Push to `main` deploys the console from the same commit. Check-runs and the
console deploy status are read from GitHub after the push and reported in the
R327 reply.
