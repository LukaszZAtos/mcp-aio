# R147 proof — console UI polish (skills + MCP audit)

Date: 2026-12-17. Version stays 0.1.72, 397 tools in 53 groups, 88 test
suites, 6 languages and 8 themes. No new feature, tool or dependency. No
tokens appear below.

## Inputs

- Skills read outside the repo: `ui-ux-pro-max` (`pro-rules.md`,
  `quick-reference.md`), `impeccable` (`craft-floor.md`, `critique-rubric.md`)
  and `design-taste-frontend`. Their checks were applied to the live console;
  nothing from those skills is copied into the repo.
- Live audit: demo console on `127.0.0.1:3111` (`AGENT_ENV_DEMO=1`,
  `AGENT_ENV_HOME=/tmp/r147-home`) at 1440, 1024, 391 and 375 px, themes
  phosphor and paper (plus all 8 themes in axe), EN and PL (plus all 6
  languages in the header check).
- MCP path probed directly: `initialize` / instructions, `tools/list`,
  `tool_search`, `tool_describe`, `tool_dispatch` (wrong and correct input),
  `submit_feedback`, `resources/read agentenv://setup`, 401
  `WWW-Authenticate`, `/api/overview`, `/api/tools/catalog`,
  `/api/consents/oob`, `/api/discovery`.

## Findings

### Skills

| Finding | Where it was visible | Action |
| --- | --- | --- |
| Route title broke into 2–3 lines at <=1023 px and was clipped by the 56 px header; at 1440 px long DE/ES/FR/PL titles were cut by the right-hand blocks | header `h1` on every route | show the short rail label (`navShort`) in the header with the full route name in `title`; keep it on one line; smaller title on phones; compact sync chip |
| Header search placeholder cut mid-word (`Search lists and tc`) | header, all routes | new short key `search.lists.placeholder`; `aria-label` stays `search.lists.label` |
| First Tab stop was the sidebar, not the content | keyboard, every route | skip link to `#main`; `main` is `tabIndex={-1}` and receives focus |
| Long right-hand action squeezed the header at 1024–1279 px | `skills-evals`, `quality` in DE/ES/FR | contextual action shows from `xl`; shortened `navShort` labels; headers fit at 1024, 1440, 391 |
| Several `navShort` values were full sentences (e.g. "Calidad de la búsqueda de herramientas", "Apprentissage par l’usage") | sidebar and 391 px header | shortened in 6 languages (`Quality`, `Jakość`, `Qualität`, `Calidad`, `Qualité`, `Якість`, `Habilidades`, `Fähigkeiten`, `Compétences`, `Apprentissage`) |

### MCP

| Finding | Evidence | Action |
| --- | --- | --- |
| `/api/overview` showed 381 entries, while catalog and MCP showed 378 | `agent_inbox`, `agent_command_ack` and `agent_command_result` appear in more than one group, so summing group lengths double-counts them | count unique names with a `Set` in `console/server.ts`; overview and catalog both show 378 |
| Five gateway meta-tools had misleading descriptions in the catalog, `tools/list` and `tool_search` | `tool_search` said "not other tasks (use source_list)"; `submit_feedback` said "modify state; use tool_search"; `tool_dispatch`/`code_mode_exec` gave no next step | `CORE_OVERRIDES` + `META_GUIDANCE` in `console/agent-env-mcp-server/src/lib/tool-surface.ts`; still 120–350 chars with `When to use`, `Returns`, `Side effects` |
| Wrong-tool and wrong-argument `tool_dispatch` responses carried `next_step`, but the plain error text did not repeat the next step | MCP probe | left as is: structured error already has `hint` and `next_step`; protocol contract unchanged |
| `submit_feedback` needs `type` + `message`; the UI copy names the fields, the tool schema confirms them | probe first failed on a guessed `summary` field | left as is: schema already says `message`; the new meta description states the purpose clearly |
| Out-of-band approvals disabled message said "The list is not empty — the feature is disabled" | Consents screen, all languages | now says the approvals list is hidden while the feature is disabled (6 languages) |

## What changed

- `console/src/App.tsx`: header uses `navShort.<id>` + `title` with the full
  label; short placeholder key; skip link `app.skipToMain`; `main#main`
  focusable; contextual action from `xl`; phone title `text-h2`, `sm:text-h1`.
- `console/src/index.css`: route title stays `nowrap` at <=1023 px;
  `.skip-link` styles (`translateY(-200%)`, visible on `:focus` /
  `:focus-visible` with a 2 px outline).
- `console/src/components/AgentStateSyncBar.tsx`: only the icon compact chip
  until `2xl`; rev badge hidden on phones; full `State Sync` text at `2xl`.
- `console/server.ts`: `totalTools` = unique tool names (378).
- `console/agent-env-mcp-server/src/lib/tool-surface.ts`: `CORE_OVERRIDES`
  for `tool_dispatch`, `code_mode_exec`, `submit_feedback`; `META_GUIDANCE`
  for `tool_search` and the other four meta-tools in `surfaceDescriptionFor`.
- i18n: `app.skipToMain`, `search.lists.placeholder`, `consents.disabled.help`
  and shortened `navShort` labels in all six catalogs; rebuilt with
  `npx tsx scripts/i18n-build.mts` (7610 keys, 0 gaps).
- `console/scripts/i18n-pl-words.json`: removed `list`, a Polish word that
  also appears in English UI text; the width proof read it as Polish in
  English. `ukryta` and `wyłączona` stay.
- `console/docs/proof-agent-ux/tools-snapshot.json`: refreshed with
  `npx tsx scripts/agent-ux-snapshot.mts --write` (7 profiles, 900 entries)
  because the five meta-tool descriptions changed; the root site file
  `src/catalog-data.ts` was regenerated with `node scripts/check-facts.mjs
  --write` for the same five descriptions.
- `console/tests/feedback-view.test.ts`: extended the existing suite (suite
  count stays 88) with R147 checks: new keys in 6 catalogs, disabled consent
  copy, skip link, header label, CSS rule, unique tool count and the five meta
  descriptions.
- Docs: this report and `console/CHANGELOG.md` under 0.1.72.

## What was left alone on purpose

- Visual identity: retro terminal, all 8 themes, 6 languages, rail, fonts and
  compact layouts stay; no new UI feature, route or tool.
- Counters 378 / 52 / 88 and version 0.1.72 are unchanged.
- Non-meta tool descriptions in the catalog still use the generated
  "When to use: read data; not other tasks (use agent_list)" pattern where no
  hand-written text exists; the five gateway meta-tools were the confusing
  ones and are fixed. Rewriting all 378 generated descriptions is a separate
  content change.
- `agent-setup` keeps its view heading plus the card heading (two `h1`
  elements in one view); this is pre-existing structure and not an axe
  failure.
- Deliberate ellipsis with a `title` tooltip stays where the compact table or
  card grid needs it (long tool names, KPI labels, sidebar workspace
  subtitle).
- R145/R146 files (`oauth.ts`, `setup-installer.ts`) were not touched.
- The earlier `Server memory load` failure on `267837c` is a runner
  variation; its limits and tests were not changed or re-run.

## Checks observed

| Check | Result |
| --- | --- |
| `cd console && npx tsc --noEmit` (`npm run lint`) | pass |
| `cd console && npm run i18n:gate` | see run log: pass, 103 UI files, 96 allowlisted texts |
| `cd console && npm run build` | pass (`server.mjs=3533.4KiB`) |
| `cd console && npx tsx tests/tool-surface.test.ts` | pass: 397 tools, descriptions 120–350 chars, 192 output schemas |
| `cd console && npx tsx tests/tool-descriptions-scan.test.ts` | pass: 397 tools, hiddenChars=0, injection=0, crossToolOrders=0, secrets=0 |
| `cd console && npx tsx tests/tool-search-quality.test.ts` | pass: data matches control.json, eval.md and agent-ux.md |
| `cd console && npx tsx scripts/agent-ux-snapshot.mts` | pass: 7 profiles, 900 tool entries, hashes match |
| `cd console && npx tsx tests/feedback-view.test.ts` | pass, includes R147 checks |
| `cd agent-env-mcp-server && npm run verify:docs` | pass: every link, anchor, number and unpublished-version claim matches |
| `npm run check:facts` (root) | pass: 0.1.72, 397 tools in 53 groups, 88 test suites, 7 client profiles |
| `cd console && npm run security:scan` | fresh `console/docs/proof-security/dependency-scan.md` after the last rebase |
| `cd console && AXE_THEME=all npx tsx scripts/axe-scan.mts` | pass: 0 violations on 50 routes × 8 themes (400 scans) |
| Header/skip-link browser check (50 routes × 6 languages × 1440/1024/391) | 0 clipped titles, 0 horizontal overflow, 0 page errors; first Tab focuses the skip link and Enter moves focus to `main#main` |
| Before/after screenshots | 40 pairs in `console/docs/proof/r147/` (5 views × EN/PL × phosphor/paper × 1440/391) |

## Axe

`AXE_THEME=all npx tsx scripts/axe-scan.mts` on this worktree: **0 violations**
on 50 routes × 8 themes (400 scans, every route, no rule filtered). The run
refreshed the tracked proof files `console/docs/proof-ui/axe-report.md`,
`console/docs/proof-ui/axe-per-route.md`, `console/docs/proof-ui/axe.json` and
the eight per-theme `axe-*.json` files; `axe-paper.json` and the other
per-theme files now include the `consents`, `discovery` and `deliveries`
routes that were missing from the previous committed copy.

## Screenshots

`console/docs/proof/r147/` holds `before-<view>-<lang>-<theme>-<width>.png`
and `after-<view>-<lang>-<theme>-<width>.png` for `overview`, `feedback`,
`consents`, `mcp-catalog` and `agent-setup`, in EN and PL, themes phosphor
(dark) and paper (light), at 1440 and 391 px. The demo home has four feedback
reports seeded through MCP `submit_feedback` before the "before" run, so both
sets show the same data.
