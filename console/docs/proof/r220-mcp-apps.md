# R220 — MCP Apps second wave: per-token cost and budget, OOB approvals (Z5 / G6)

## Summary

- Added two focused MCP Apps resources over the existing read-only tools, so the
  server now serves **five `ui://` views** without a new MCP tool:
  - `ui://mcp-aio/token-budget` on `mcp_apps_budget`: per-token period budgets
    for day, week and month with `limitTokens`, `limitUsd`, `warningPct`,
    usage, remaining amounts, state and a linear forecast; the existing
    `ui://mcp-aio/budget` view also includes the token-budget section.
  - `ui://mcp-aio/oob-approvals` on `mcp_apps_status`: pending OOB approvals with
    Approve and Reject actions and status counts; the existing
    `ui://mcp-aio/server-status` view also includes the pending-approvals
    section.
- The existing tool-to-resource `_meta.ui.resourceUri` mapping is unchanged
  (`mcp_apps_status` → `server-status`, `mcp_apps_diff` → `diff`,
  `mcp_apps_budget` → `budget`), and the tools keep the same text +
  `structuredContent` fallback. No new MCP tool was registered; tool registry
  stays 391 tools in 52 groups, 88 suites, 7 profiles.
- Token budget and OOB approval data are admin-only. On HTTP `/mcp` the request
  state carries `isAdmin` (`admin` scope) and `callerLabel`; stdio/local
  without an HTTP state counts as the local admin operator. A non-admin caller
  gets `{ restricted: true, items: [] }` for `tokenBudgets` and
  `{ enabled, restricted: true, statusCounts: null, items: [] }` for
  `approvals`, and the views show a restricted notice.
- OOB payloads carry only safe fields: `id`, `tool`, `action`, `status`,
  `tokenId`, `createdAt`, `expiresAt` plus `statusCounts`. Arguments, digests,
  request payloads, secrets and raw tokens never enter the view model or the
  tool result. Pending rows only are listed; a decision removes the row from
  pending.
- Approve/Reject from a view call `mcp_apps_status` with optional `approvalId`
  and `decision` (`approved` or `rejected`). A decision requires an admin
  caller, a writable server (`!config.readOnly`) and OOB approvals enabled; it
  goes through `OobApprovalStore.decide`. Invalid cases return `FORBIDDEN` or
  `CONSENT_ALREADY_DECIDED`; without those optional inputs the call is a plain
  read. The annotation keeps `readOnlyHint: true` for the default read, with the
  explicit handler guard for decisions.
- Forecast: `forecastTokenBudget()` in
  `console/agent-env-mcp-server/src/lib/token-period-budget.ts` adds a
  `forecast` object (`basis: "linear_window"`, `elapsedPct`, `projectedTokens`,
  `projectedUsd`, `projectedTokensPct`, `projectedUsdPct`, `projectedPct`,
  `willExceed`, `willExceedBy`, `state`) to each row returned by
  `GET /api/token-budgets`, `GET /api/costs` and the `mcp_apps_budget` view.
- The additive input/output schema fields changed the `tools/list` snapshot for
  the `full` profile only (`mcp_apps_status` and `mcp_apps_budget`); all other
  profiles are byte-identical and no tool was added or removed. The snapshot
  was regenerated on purpose with `npx tsx scripts/agent-ux-snapshot.mts
  --write`; `lazy-tools.test.ts` passes with the new hash.
- Console: added the admin-only view `console/src/views/McpAppsPreviewView.tsx`
  at `?view=mcp-apps` (navigation keys `nav.mcp-apps`, `navShort.mcp-apps`; icon
  `Blocks` in `console/src/App.tsx`, `'mcp-apps'` in `NavSection`). It shows the
  two focused views in read-only iframes built from the exact generators in
  `views.ts` (both flagged with `window.__mcpAppsPreview`), the per-token budget
  table with forecast from `GET /api/token-budgets`, the pending OOB table from
  `GET /api/consents/oob?all=1` with Approve/Reject against
  `POST /api/consents/oob/:id/decide`, and the list of five registered
  resources. `parseBudgetForecast` in `console/src/lib/agent-panel.ts` adds the
  defender-parsed forecast fields.
- New i18n keys (`nav.mcp-apps`, `navShort.mcp-apps`, `mcpApps.*`, 22 keys) in
  `console/scripts/i18n-base.json` and
  `console/scripts/i18n-de/part-r220.json`,
  `console/scripts/i18n-es/part-r220.json`,
  `console/scripts/i18n-fr/part-r220.json`,
  `console/scripts/i18n-uk/part-r220.json`; rebuilt
  `console/src/lib/locales/{pl,en,de,es,fr,uk}.ts` (7,817 keys, 0 gaps). The 8
  themes are unchanged. Views carry no CDN, keep the CSP meta tag and
  `prefers-reduced-motion`, and the scrollable tables are `tabindex="0"` with
  `role="region"` and accessible names.
- Product site: updated the MCP Apps section in all six languages
  (`src/i18n/copy/lazy-{en,pl,de,es,fr,uk}.ts`), sample payloads
  (`src/mcp-apps-data.ts`: safe pending approval, token budgets with forecast)
  and gallery (`src/mcp-apps-content.ts`: five cards, heights adjusted). Date
  in the section is 18 Dec 2026. `src/mcp-apps-content.ts` uses the exact view
  generators; site main JS stays within the 100 kB gzip budget.
- Documentation: `console/docs/mcp-apps.md` (five resources, admin gating, safe
  fields, decisions, forecast shape, console preview, tests),
  `console/docs/operator-runbook.md` section 57, `console/README.md`,
  `README.md`, and the `console/CHANGELOG.md` entry under 0.1.72.
- No version bump (0.1.72), no dependency changes, no ranking/ID/name-rule/gate
  threshold changes, no `npm publish`, tag or force push.

## Gates and tests

All commands ran from the final working tree:

| Command | Result |
| :--- | :--- |
| `console/`: `npm run lint` | exit 0, `tsc --noEmit` clean |
| `console/`: `npm run build` | exit 0 (`vite build` + `build-server`) |
| `console/`: `npm run i18n:gate` | exit 0 (`108 UI files + server files`, 0 hardcoded leaks) |
| `console/`: every suite in `npm test` | exit 0 (all suites run in batches; the single long pipeline hit the 5-minute terminal cap, so the same `tsx tests/...` commands were run in three batches, no test skipped or weakened) |
| `console/`: `npx tsx tests/mcp-apps.test.ts` (after final view edit) | `ALL MCP APPS TESTS PASSED` |
| `console/`: `npx tsx tests/lazy-tools.test.ts` | `PASS lazy tool schemas: full hash matches...` |
| `console/`: `npm run security:scan` | exit 0, `high=0 medium=78 files=302 packages=394`, poisoning tools 378 / skills 6 / blocking 0 / warnings 0, `surfacePin=match` |
| root: `npm run check:facts` | exit 0, `0.1.72 with 391 tools in 52 groups, 88 test suites, 7 client profiles` |
| root: `npm run typecheck` | exit 0 |
| root: `npm run build` | exit 0, `check-budget: within budget` |
| root `agent-env-mcp-server/`: `npm run verify:docs` | exit 0 (checked after this proof was added) |

`console/tests/mcp-apps.test.ts` now also covers: signed resources list/read for
all five `ui://` resources; admin token budget rows with forecast and the same
forecast fields through `/api/token-budgets`; admin safe OOB approvals;
restricted empty payloads for a non-admin with no arguments/digests/secrets/raw
tokens leak; decision updates through `mcp_apps_status` (`approvalId` +
`decision`) with pending removal, `FORBIDDEN` for a non-admin and
`CONSENT_ALREADY_DECIDED` for an already decided row; all existing fallback,
elicitation and `AGENT_ENV_MCP_APPS=off` checks.

## Console UI verification

Method: final source served by a fresh local dev console (`npm run dev`,
`PORT=3000`) with a temporary `AGENT_ENV_HOME` (`/tmp/r220-ui-home`) seeded with
five configured token budgets and three pending OOB approvals (two for
`tok_1b7da8f3b7` / `claude-code`, one for another token),
`AGENT_ENV_APPROVALS_OUT_OF_BAND_ENABLED=1`,
`AGENT_ENV_EVENTS_WEBHOOK_ENABLED=1` and a temporary admin UI token. The cloud
browser logged in through the normal operator form. The two embedded iframes
received their payloads via the same `ui/notifications/tool-result`
`postMessage` path as an MCP Apps host.

- Matrix: **6 languages (`en`, `pl`, `de`, `es`, `fr`, `uk`) x 3 widths
  (`1024`, `1440`, `391` px) x 8 themes (`phosphor`, `paper`, `graphite`,
  `sand`, `nord`, `contrast`, `solarized`, `pastel`) = 144 checks**.
- axe-core (tags `wcag2a`, `wcag2aa`, `wcag21a`, `wcag21aa`) ran on the main
  document **and both embedded view iframes** in every cell: **0 violations**
  in all 144 cells (288 iframe scans + 144 main scans).
- Horizontal overflow: **0 px** in all 144 cells on the main document and inside
  both iframes (`documentElement.scrollWidth - clientWidth`).
- Each cell verified `document.documentElement.lang` matches the selected
  language, `data-theme` matches the selected theme, `mcpApps.` / `agentPanel.`
  raw keys are absent, and Polish guard strings (`Widoki MCP Apps`, `Dane tylko
  dla administratora`, `Widok kosztu i budżetu per token`, `Widok zgod OOB`,
  `Brak oczekujących zgod OOB.`) are absent from `en`, `de`, `es`, `fr` and
  `uk`.
- During the first pass, axe found `scrollable-region-focusable` inside the
  narrow (391 px) preview iframe for the horizontally scrollable table wrapper.
  Fixed in `views.ts` by making every `.scroll` wrapper focusable with
  `tabindex="0" role="region"` and an accessible name; after the fix all 144
  cells were clean. A few cells where the cloud browser detached a freshly
  remounted iframe during a theme switch were re-run; the final result for every
  cell is clean.
- Live data rendered: 5 configured budgets (for example `claude-code` day
  10,250 / 12,000 tokens = 85.4%, USD 1.93 / 3.00, warning; `host-zed` month
  4,157 / 4,000 tokens = 103.9% over; `host-codex` week with forecast
  `17,795 tok · $0.01 · 118.6%` over; `host-claude` day 8,314 / 8,500 =
  97.8% warning), forecast alerts 4, and 3 pending OOB rows in both the
  read-only preview and the native console table.
- Interactive checks:
  - Clicking the native `Reject` button for `publish-workflow` showed
    `Approval rejected.` and removed that row from pending.
  - Clicking the native `Approve` button for `deploy-preview-production`
    showed `Approval granted.` and left only the other token's pending row.
  - Both embedded preview iframes contain **0 buttons**; the OOB preview shows
    read-only text (`Open in an MCP Apps host to decide.`) and cannot decide
    from the iframe.
  - Non-admin gate: logging in with a temporary agent token (`mcp:call`,
    `traces:read`, no `admin`) at `?view=mcp-apps` showed only `MCP Apps views`
    + `Admin only` notice; `Token cost and budget view` and `OOB approvals view`
    were absent. Direct requests with that token returned **403** for
    `GET /api/token-budgets`, `GET /api/consents/oob?all=1` and
    `GET /api/mcp/sessions`.

## Product site verification

Method: production site build (`npm run build`) served locally and loaded in the
cloud browser at the preview hostname with `?lang=...`, scrolled to
`#mcp-apps`; the lazy section loaded five embedded sample views per language.

- **18 checks**: 6 languages (`en`, `pl`, `de`, `es`, `fr`, `uk`) x 3 widths
  (`1024`, `1440`, `391` px).
- axe-core on the main page and all five embedded iframes in every check:
  **0 violations** (18 main + 90 frame scans).
- Horizontal overflow: **0 px** on the main document and inside all five iframes
  in all 18 checks.
- Every check had five `iframe`s in `#mcp-apps`, the two new URIs
  `ui://mcp-aio/token-budget` and `ui://mcp-aio/oob-approvals` in the section
  copy, the localized section text (`five self-contained HTML views`, `pięć
  widoków`, `fünf Ansichten`, `cinco vistas`, `cinq vues`, `п’ять подань`),
  and no Polish guard strings in `en/de/es/fr/uk`.
- JSON-LD: 4 valid JSON-LD scripts per language with `inLanguage` matching the
  page language (18/18 checks). Section links: 3 valid GitHub `blob/main` links
  (`views.ts`, `resources.ts`, `console/docs/mcp-apps.md`) in every language.
- Site build stayed within all budgets (main JS 100 kB gzip limit included).

## Screenshots

All in `console/docs/proof/r220/` (32 PNG files):

- Console preview, languages at 1440 px (two shots each: token section and OOB
  section): `r220-{en,pl,de,es,fr,uk}-1440-token.png`,
  `r220-{en,pl,de,es,fr,uk}-1440-oob.png`.
- Console preview, widths at English: `r220-en-1024-token.png`,
  `r220-en-1024-oob.png`, `r220-en-391-token.png`, `r220-en-391-oob.png`.
- Console preview, themes at English 1440 px (token section):
  `r220-theme-{phosphor,paper,graphite,sand,nord,contrast,solarized,pastel}-1440.png`.
- Product site MCP Apps section, languages at 1440 px:
  `site-mcp-apps-{en,pl,de,es,fr,uk}-1440.png`.
- Product site MCP Apps section, English widths:
  `site-mcp-apps-en-1024.png`, `site-mcp-apps-en-390.png`.

Note: the iframe preview is a sandboxed `srcDoc` frame; full-page screenshots of
a page taller than the viewport did not paint the second (below-the-fold)
iframe reliably in the browser tooling, so the proof screenshots are viewport
shots scrolled to each section (and the OOB section is shown separately where
needed).
