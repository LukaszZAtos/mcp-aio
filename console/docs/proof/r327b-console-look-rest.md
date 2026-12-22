# R327b — console look pass follow-up (proof)

Date: 2026-12-20. Started from `main` at `fb550d9e` after `git pull --rebase
origin main`; rebased on `main` at `228721ba` before the commit. Version stays `0.1.72`; 384 tools in 52 groups, 88 test suites, 7 client
profiles. No theme name, palette, i18n key, locale, layout language, threshold,
server request path, workflow or test change. No new UI string. `console/p3/`
is untracked and was not staged. Default theme is Phosphor; all captures use
Phosphor.

## What changed

1. **Overview at 1440 px.** The grouped-tools table now splits into two
   side-by-side tables at `xl` (52 groups as two 26-row columns) and the recent
   runs, recent reflections, MCP client configuration and runtime diagnostics
   share one right column. The right column is now the taller column, so the
   blank area under diagnostics beside the tall table is gone. Below `xl` the
   table stays a single scrollable column. No new content or UI string.
2. **Five views outside the R327 scope at 375 px.**
   - `orchestrator`: the swarm analytics scope switch wraps
     (`AutonomousSwarmAnalyticsDashboard`).
   - `approvals`: the active-policies header actions wrap
     (`ApprovalsPoliciesView`).
   - `skills-evals`: the benchmark dataset detail wraps instead of holding a
     no-shrink single line (`AutomatedBenchmarkingSuitePanel`).
   - `graph`: the D3 diagram sits in a horizontal scroller with a 760 px
     minimum canvas (`GraphMemoryView`, `D3FactSkillGraph`), so labels are no
     longer cut by the SVG edge; dimensions follow the 760 px canvas.
   - `cost-attribution`: the top-consumer summary, agent role/model, workflow
     name, vault metadata and memory excerpt wrap instead of truncating in
     `CostAttributionVaultView` (the shared knowledge-vault route benefits
     too; it uses the same file).
3. **Memory fusion D3 labels.** Labels show up to 34 characters (was 22). When
   a key is longer and shares a prefix of 12 or more characters with another
   key, it truncates from the front (`…` + suffix) so keys that differ at the
   end stay readable; otherwise it keeps the prefix and adds `…`. The full key
   stays in the node tooltip, the inspector and the node `aria-label` (the
   visible label is now part of the accessible name so axe stays at 0).
4. **Dense table controls under 32 px.** Raised to a 32 px minimum height
   where a layout allows it: approvals auto-remediation buttons and policy
   selects, agent-efficiency `Active below` / `Open engine` buttons, MCP fleet
   tool-name buttons and `Trace RPC` buttons, skill-matrix auto-assign buttons,
   costs sort-header buttons, and the memory-fusion history target-key button.
   No table control under 32 px remains in the checked views at 375 and 1440 px
   in English, so no table needed an exception.

## Flaw table

| # | View / width / languages | Before | After |
| --- | --- | --- | --- |
| 1 | Overview, 1440 px | Tall 52-row tools table on the left; right column ended at diagnostics with a large blank block beside it. | Tools table is two 26-row columns at `xl`; runs, reflections, config and diagnostics fill the right column, which is the taller column. `scrollWidth` 1440. |
| 2 | Orchestrator, 375 px | `Only the selected mission` button extended past the section (222..402) and was clipped. | Scope switch wraps inside the header; no clipped element in 6 languages. |
| 3 | Approvals, 375 px | `Test the changes in the what-if simulator` extended past the section (256..560) and was clipped. | Header actions wrap; no clipped element in 6 languages. |
| 4 | Skills-evals, 375 px | Dataset detail line extended to 814 px and was clipped. | Detail wraps (`min-w-0 max-w-full break-words`); no clipped element in 6 languages. |
| 5 | Graph, 375 px | Two node labels (`safe-sandbox-verifica…`, `workspace-audit-proto…`) were clipped by the SVG edge at 398 and 384 px. | Diagram scrolls inside a 760 px canvas; no clipped element in 6 languages. |
| 6 | Cost-attribution, 375 px, translated languages | Truncated UI cells (top-consumer summary, agent role/model, workflow name) clipped inside their cards in FR/UK and the shared vault metadata/excerpt cells in the knowledge-vault route. | All six `truncate` cells wrap with `break-words`; no own-clip element in 6 languages, no page scroll. |
| 7 | Memory fusion, 1440/375 px | Node labels clamped at 22 characters (`cross-pollinated…`, `[Skill] safe…`). | Labels show up to 34 characters; shared-prefix keys truncate from the front; tooltip, inspector and aria-label keep the full key. |
| 8 | Data tables (approvals, agent-efficiency, MCP fleet, skill-matrix, costs, memory-fusion history), 375/1440 px | 44 controls were under 32 px high (14–28 px). | All checked table controls are at least 32 px high; 0 remaining. |

Fixed: **8**. Left open from this round: **0**.

## Left open and reasons

- No item from the four R327b requests is left open.
- The tools table split into two columns only at `xl` (1280 px and above) so
  that at 1024 px each table would not be too narrow and force two separate
  horizontal scrollers; at 1024 px and below it stays one scrollable table.
- Memory labels are still capped at 34 characters on the 920×580 viewBox to
  keep the graph readable; the full key is in the tooltip and inspector.
- Other intentional truncations outside these views keep `title` and are not
  part of this round.

## Captures

Before: the production build of the base tree (`fb550d9e` base source).
After: the production build of this change. Both sets use
`console/scripts/r327b-look-pass.mts` on a local server with `AGENT_ENV_DEMO=1`,
a temporary `AGENT_ENV_HOME` and UI token login. Each folder also contains
`audit.json` with `pageScrollWidth`, clipped elements, table controls under
32 px and the memory SVG label text.

- Overview 1440: [`r327b-shots/before/overview-1440.png`](r327b-shots/before/overview-1440.png) → [`r327b-shots/after/overview-1440.png`](r327b-shots/after/overview-1440.png)
- Memory fusion 1440: [`r327b-shots/before/memory-fusion-1440.png`](r327b-shots/before/memory-fusion-1440.png) → [`r327b-shots/after/memory-fusion-1440.png`](r327b-shots/after/memory-fusion-1440.png)
- Memory fusion 375: [`r327b-shots/before/memory-fusion-375.png`](r327b-shots/before/memory-fusion-375.png) → [`r327b-shots/after/memory-fusion-375.png`](r327b-shots/after/memory-fusion-375.png)
- Orchestrator 375: [`r327b-shots/before/orchestrator-375.png`](r327b-shots/before/orchestrator-375.png) → [`r327b-shots/after/orchestrator-375.png`](r327b-shots/after/orchestrator-375.png)
- Approvals 375: [`r327b-shots/before/approvals-375.png`](r327b-shots/before/approvals-375.png) → [`r327b-shots/after/approvals-375.png`](r327b-shots/after/approvals-375.png)
- Approvals 1440: [`r327b-shots/before/approvals-1440.png`](r327b-shots/before/approvals-1440.png) → [`r327b-shots/after/approvals-1440.png`](r327b-shots/after/approvals-1440.png)
- Skills-evals 375: [`r327b-shots/before/skills-evals-375.png`](r327b-shots/before/skills-evals-375.png) → [`r327b-shots/after/skills-evals-375.png`](r327b-shots/after/skills-evals-375.png)
- Graph 375: [`r327b-shots/before/graph-375.png`](r327b-shots/before/graph-375.png) → [`r327b-shots/after/graph-375.png`](r327b-shots/after/graph-375.png)
- Cost-attribution 375: [`r327b-shots/before/cost-attribution-375.png`](r327b-shots/before/cost-attribution-375.png) → [`r327b-shots/after/cost-attribution-375.png`](r327b-shots/after/cost-attribution-375.png)
- Agent-efficiency 1440: [`r327b-shots/before/agent-efficiency-1440.png`](r327b-shots/before/agent-efficiency-1440.png) → [`r327b-shots/after/agent-efficiency-1440.png`](r327b-shots/after/agent-efficiency-1440.png)
- MCP fleet 1440: [`r327b-shots/before/mcp-fleet-1440.png`](r327b-shots/before/mcp-fleet-1440.png) → [`r327b-shots/after/mcp-fleet-1440.png`](r327b-shots/after/mcp-fleet-1440.png)
- Skill matrix 1440: [`r327b-shots/before/skill-matrix-1440.png`](r327b-shots/before/skill-matrix-1440.png) → [`r327b-shots/after/skill-matrix-1440.png`](r327b-shots/after/skill-matrix-1440.png)
- Costs 1440: [`r327b-shots/before/costs-1440.png`](r327b-shots/before/costs-1440.png) → [`r327b-shots/after/costs-1440.png`](r327b-shots/after/costs-1440.png)

Before audit summary: orchestrator/approvals/skills-evals/graph had 1/1/1/2
clipped elements at 375 px; approvals, agent-efficiency, mcp-fleet,
skill-matrix, costs and memory-fusion had 19/10/16/3/3/1 table controls under
32 px. After audit: all listed views have 0 clipped elements, 0 table controls
under 32 px and `scrollWidth == viewport` at every captured width.

## Verification

- `npx tsx scripts/r327b-check.mts` → exit 0:
  - `AXE_2_THEMES_2_WIDTHS ok 0 violations (11 views x 2 themes x 2 widths)`
    (Phosphor and Paper, 1440 and 375 px; views: overview, orchestrator,
    approvals, skills-evals, graph, cost-attribution, memory-fusion,
    agent-efficiency, mcp-fleet, skill-matrix, costs).
  - `FIVE_VIEWS_6_LANGS_375 ok` (the five follow-up views at 375 px in en, pl,
    de, es, fr, uk; no page scroll and no clipped element).
  - `TABLE_CONTROLS_32 ok` (no control under 32 px in data tables at 1440 and
    375 px in the checked views).
- `npx tsx scripts/r327b-audit.mts` → five routes at 375 px in 6 languages:
  all `scroll 375/375 clipped=0`; cost-attribution and knowledge-vault
  `ownClip=0` in 6 languages after the wrap fix.
- `cd console && npm run typecheck` → exit 0.
- `cd console && npm run build` → exit 0; `dist-server/server.mjs` 3877.3 KiB
  (client entry and stylesheet rebuilt with the same palette and theme set).
- `cd console && npm run i18n:gate` → exit 0 (108 UI files + server files,
  101 allowlisted texts, 4 allowlisted paths; no i18n key added).
- `cd console && npm run security:scan` → exit 0 (  `high=0 medium=102 files=344
  packages=391`); `console/docs/proof-security/dependency-scan.md` refreshed
  for the three R327b scripts.
- `cd console && npm run verify:generated` → exit 0 (`PASS verify:generated:
  6/6 artifacts fresh`).
- `MCP_AIO_DIR=. npm run check:facts` at repo root → exit 0 (`facts match:
  0.1.72 with 384 tools in 52 groups, 88 test suites, 7 client profiles`).
- `cd agent-env-mcp-server && npm run verify:docs` → exit 0 (every link,
  anchor and registry number matches).
- `cd console && npm test` → exit 0 (60-suite chain passed; log ends at
  `context-ci-hook.test.ts: ok` and `TEST_EXIT=0`).
- `cd console && npx tsx scripts/i18n-widths.mts` (49 routes x 4 widths x 6
  languages, 1200 screenshots) → exit 0: `Width proof passed: no overflow, no
  new Polish in English, no layout QA findings`; the regenerated `proof-i18n`
  output was restored so past proofs stay untouched.

## Files changed

- `console/src/views/OverviewView.tsx`
- `console/src/components/AutonomousSwarmAnalyticsDashboard.tsx`
- `console/src/views/ApprovalsPoliciesView.tsx`
- `console/src/components/AutomatedBenchmarkingSuitePanel.tsx`
- `console/src/views/GraphMemoryView.tsx`
- `console/src/components/D3FactSkillGraph.tsx`
- `console/src/views/CostAttributionVaultView.tsx`
- `console/src/views/MemoryFusionView.tsx`
- `console/src/views/AgentEfficiencyHubView.tsx`
- `console/src/views/McpFleetOverviewView.tsx`
- `console/src/views/TeamSkillMatrixView.tsx`
- `console/src/views/CostsView.tsx`
- `console/scripts/r327b-look-pass.mts`, `console/scripts/r327b-check.mts`,
  `console/scripts/r327b-audit.mts` (capture and verification scripts)
- `console/CHANGELOG.md` (R327b entry under `## 0.1.72`)
- `console/docs/proof-security/dependency-scan.md` (regenerated)
- `console/docs/proof/r327b-shots/` and this file
