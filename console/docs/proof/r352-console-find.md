# R352 — find a tool, a profile or a route in 5 seconds

Console 0.1.72. No new dependency. No version bump, publish, tag or gate
threshold change.

## Goal

The console has 397 tools and 50 routes. Search by name alone was not enough.
This pass makes the palette reach every tool by description, every client
profile, every tool group, every route and the settings, opens the result from
the keyboard, gives every route and tool a stable link, and gives list views a
clear empty state and a safe error with a retry action.

## 1. Global palette (`Cmd/Ctrl+K`)

- Sources: routes, tools (name, title, description, group and profiles), client
  profiles, tool groups, settings, recent calls, and a **Recently used** group on
  top. Recent keys live in `localStorage` under `console.palette.recent` and are
  not repeated in their normal group.
- Matching is fuzzy (`console/src/lib/palette-search.ts`): every query word must
  hit one field; a word matches as an exact word, prefix, substring, a
  same-word subsequence (`serch` finds `search`) or, from six letters, an edit
  distance of one or two. A hit in the name ranks above a hit only in the
  description. `cost` does not match `coding orchestrator` because a
  subsequence never crosses a word boundary.
- Every result shows its destination in the current language, for example
  `Opens MCP catalog: cost_report`, `Opens MCP catalog: profile ops`,
  `Opens route: Costs`, `Opens settings: Theme`.
- Profiles and groups lead to `?view=mcp-catalog&profile=<name>` and
  `?view=mcp-catalog&group=<group>` and the catalog applies that filter.
- Settings results open the settings dialog (theme, language), show the shortcut
  list, or switch the phosphor colour.
- Keyboard and accessibility kept and checked: arrow keys, `Enter`, `Esc`
  closes, focus returns to the previous element, `role="combobox"` with
  `aria-controls`, `aria-activedescendant` always names the active option,
  options are `role="option"` with `aria-selected`, `role="dialog"` with
  `aria-modal`, and the palette input, options, close button and empty-state
  action are at least 32 px high.

## 2. Deep links and copy link

- Route links keep the existing `?view=<route>` form.
- Tool links are `?view=mcp-catalog&tool=<name>` (for example
  `?view=mcp-catalog&tool=agent_activity`). The short alias
  `?view=tools&tool=<name>` from the brief also opens the MCP catalog. The link
  is read on first load, after login, on browser Back/Forward and by the palette,
  and the catalog selects that tool immediately.
- Profile and group links use `&profile=<name>` and `&group=<group>`.
- A **Copy link** button in the header copies the full current URL (including a
  tool parameter when present). The tool detail has its own **Copy link** button
  that copies the canonical tool URL. Both show a copied state.
- Selecting a tool row writes `tool=<name>` into the URL so the address bar and
  the copy button agree.
- Pure helpers live in `console/src/lib/deep-link.ts`; the `tools` alias is in
  `console/src/lib/view-url.ts`.

## 3. Empty states and errors

- New shared `ListState` component (`console/src/components/ListState.tsx`):
  one sentence that says what to do next and one action button of at least
  32 px. Empty uses `role="status"`; an error uses `role="alert"`, shows what
  happened and has a Retry/Refresh button.
- `safeErrorMessage` keeps the first line of an error and removes stack frames
  and file paths, so no raw stack trace reaches the screen.
- Applied to 42 view files: error cards changed to `ListState` with the route's
  own reload function in AccessSecrets, AgentBrainstorming, AgentCollaboration,
  AgentControlCenter, AgentCoordinationHub, AgentEfficiencyHub, AgentEval,
  AgentHealth, AgentInteractionLog, AgentSetupAssistant, AgentTimelineDebugger,
  ApprovalsPolicies, Audit, AutomationsBrowser, BatchRunner, CallHealth,
  CloudflarePages, CostAttributionVault, Costs, DojoRuns, DojoScheduler,
  GitControl, GraphMemory, InferenceProviders, MCP catalog, MCP fleet,
  MemoryFusion, OptimizationJournal, PerformanceHeatmap, ProductMetrics,
  ProjectOrchestrator, PromptsProcesses, ReflectionsTraces, SearchProbe,
  SecureSandboxes, SkillsEvals, SkillsGate, SQLite, TeamSkillMatrix,
  TrainingSessions, WorkflowsRAG and WorkspaceTasks.
- Empty list states with an action button were added to the MCP catalog tool
  list (clear filters or refresh), SQLite databases, prompts/processes, skill
  matrix recent trainings, memory-fusion graph, training sessions, audit log,
  costs token budgets/tools/profiles/tokens, workspace goals/tasks/handovers,
  approvals list, skills gate, inference providers and MCP fleet
  connections/tools. Discovery, deliveries, feedback and consents already had
  localised empty/error sections with retry buttons; they were left as they
  were.
- The catalog's error card, filters and empty state keep their filter values in
  the URL and offer a one-click clear.

## 4. i18n

- New `palette.*`, `palette.leads.*`, `palette.toolCount` and `r352.*` keys ship
  in all six catalogs (`pl`, `en`, `de`, `es`, `uk`, `fr`). `palette.searchPlaceholder`
  now names tools, profiles, groups, routes and settings. `i18n-build` reports
  7823 keys (1583 hand-written, 6240 extracted) with 0 gaps. The 27 keys left
  unused when old inline empty/error text moved to `ListState` were removed
  from the inputs and all language part files, so the catalog stays clean.
- `i18n:gate` is green: 111 UI files, 101 allowlisted texts, 4 allowlisted paths.
- Three keys that main generated directly in its locale files
  (`app.viewFailed`, `app.reloadPage`, `catalog-refresh-failed-cache`) were kept
  by adding them back to the inputs, so no main string was lost.

## 5. Tests

- New file `console/tests/console-find.test.ts`, added to the `npm test` chain
  after `command-palette.test.ts`.
- **Red before the change:** running the new test before the code failed with
  `ERR_MODULE_NOT_FOUND` for `src/lib/deep-link` (exit 1).
- **Green:** `npx tsx tests/console-find.test.ts` exits 0:
  - a tool is found by words from its description (`current facts` →
    `web_search`);
  - a small typo still finds it (`web serch` → `web_search`);
  - profile, group and setting searches return their kinds and targets;
  - recently used entries are first and not duplicated;
  - `toolDeepLink('cost_report')` is `?view=mcp-catalog&tool=cost_report`,
    `readDeepLink` reads it, and the `view=tools` alias opens the catalog;
  - the real `McpCatalogBridgeView` opened with `?view=mcp-catalog&tool=cost_report`
    shows the tool title, its description and the copy-link button;
  - the real `SqliteDatabaseView` with an empty database list renders the empty
    sentence and a Refresh button, and the button reloads the list;
  - `safeErrorMessage` keeps the first line and drops stack frames.
- Existing `command-palette.test.ts` stays green; its grouping, keyboard routing
  and no-hit assertions still pass.

## 6. Gates

Run on the R352 tree after the last code edit, in `console/` unless noted.

| Gate | Result |
| --- | --- |
| `npm test` | 0 (`TEST_EXIT=0`) |
| `npm run lint` (`tsc --noEmit`) | 0 |
| `npm run build` | 0 |
| `npm run i18n:gate` | 0 |
| `npx tsx scripts/i18n-widths.mts` | 0 (`WIDTHS_EXIT=0`, no overflow, no new Polish in English) |
| axe — `npx tsx scripts/r352-check.mts` | 0 violations in palette, deep link and empty state in all 6 languages at 1440, 0 controls under 32 px in the new states |
| axe — `npx tsx scripts/r327b-check.mts` | 0 violations on 11 views × 2 themes × 2 widths; 32 px table controls ok |
| `npm run verify:generated` | 0 (6/6 artifacts fresh, after `node scripts/build-id.mjs --write`) |
| `npm run check:facts` | 0 (`0.1.72`, 397 tools in 53 groups, 88 suites) |
| `npm run verify:docs` (`cd agent-env-mcp-server`) | 0 |
| `npm run security:scan` | 0 (`high=0 medium=104`, report refreshed for the new `scripts/r352-check.mts`) |

## 7. Captures

`console/docs/proof/r352-shots/` (committed with `git add -f`):

- `palette-{en,pl,de,es,fr,uk}.png` — palette open with `memory` typed, active
  option and destination labels.
- `deep-link-{en,pl,de,es,fr,uk}.png` — a fresh load of
  `?view=mcp-catalog&tool=agent_activity&lang=<lang>` opens that tool.
- `empty-{en,pl,de,es,fr,uk}.png` — an unknown group filter shows the empty
  sentence and the Clear filters button.
- `audit.json` — axe results, 32 px control measures and page widths for every
  capture; `failures` is empty.

Reproduce with the built console:

```
cd console
LD_LIBRARY_PATH=/tmp/chlibs/usr/lib/x86_64-linux-gnu:/tmp/chlibs/lib/x86_64-linux-gnu \
FONTCONFIG_FILE=/tmp/chlibs/fonts.conf npx tsx scripts/r352-check.mts
```

## Left open

- Some secondary panels inside large dashboards keep their existing inline
  empty text instead of `ListState`: AgentControlCenter charts, AgentHealth
  chart panels, GraphMemory side lists, AgentPanel, McpAppsPreview, and the
  existing Discovery/Deliveries/Feedback/Consents sections (already have their
  own retry/empty actions). They are not route-level list views but do not all
  share the new component yet.
- The 30 px sidebar rail is the R327 layout and was not raised; new controls
  in R352 meet 32 px.
- No console deploy job exists; only the production site deploy checks remain
  red until the site has its deploy credential.
