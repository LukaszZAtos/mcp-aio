# R208 — language audit: no Polish product text in the other five languages

## Summary

- Audited the console UI, server-seeded product/demo data and `/api/*`
  payloads for hardcoded Polish text and missing translations.
- Added server-side product localisation keyed by product id/slug
  (`product-i18n.ts`, called from `seed-lang.ts` in `sendRedactedJson`).
  Role packs, playbooks, descriptions, checklists and labels have translations
  in all six languages (`en`, `pl`, `de`, `es`, `fr`, `uk`). Missing
  translations fall back to English, never Polish.
- Translated server seed/demo/product strings from Polish to English, and
  localise legacy Polish product values for non-Polish languages (`FALLBACK_EN`,
  `LEGACY_FRAGMENTS`, `collectRenames`).
- User/agent data (blackboard entries, consensus proposals, memory entries,
  logs, eval benchmark queries) is never translated — it is data, not UI.
- Fixed hardcoded Polish text in 8 console React files and added/restored 34
  i18n keys across all six catalogs (7,652 keys, 0 gaps after `i18n-build`).
- Added a regression check in `self-improvement.test.ts` (`runI18nSuite`):
  non-Polish catalogs are scanned for Polish-only letters and Polish guard
  words, and `localizeSeed` is tested on legacy Polish product data.
- Version stays **0.1.72**, **390 tools / 52 groups / 88 suites**, no new
  dependency, no gate thresholds weakened, no `npm publish`, tag or force push.

## Found places and changes

### 1. Server product data (main source of the screenshot issue)

- `console/agent-env-mcp-server/src/lib/product-i18n.ts` (new): six-language
  product translation table with aliases by id and slug for role packs,
  playbooks, names, descriptions, checklists, role labels and status labels.
  Contains the `// i18n-data:` region.
- `console/agent-env-mcp-server/src/lib/seed-lang.ts`: `localizeSeed` applies
  product overrides by id/slug for every language (including `pl`), maps old
  Polish product strings for `en/de/es/fr/uk` with English fallback, and
  `collectRenames` replaces old Polish pack/playbook names in doctor and
  report texts. Agent data stays untouched.
- `console/agent-env-mcp-server/src/store/agent-coordination-hub.ts`:
  pack/playbook names, descriptions, checklists, prompts and labels use English
  IDs/content; Polish names come from `product-i18n.ts`.
- `console/agent-env-mcp-server/src/store/compliance-brainstorming.ts`,
  `console/agent-env-mcp-server/src/store/dojo-comparison-guardian.ts`,
  `console/agent-env-mcp-server/src/store/dojo-templates-executive.ts`,
  `console/agent-env-mcp-server/src/store/dojo-multimodal-drift.ts`,
  `console/agent-env-mcp-server/src/store/inference.ts`,
  `console/agent-env-mcp-server/src/store/roi-engine.ts`,
  `console/agent-env-mcp-server/src/product/metrics.ts`,
  `console/agent-env-mcp-server/src/store/cost-attribution-vault.ts`,
  `console/agent-env-mcp-server/src/store/goals.ts`,
  `console/agent-env-mcp-server/src/store/sandboxes.ts`,
  `console/agent-env-mcp-server/src/store/policies.ts`,
  `console/agent-env-mcp-server/src/store/resource-governor.ts`,
  `console/agent-env-mcp-server/src/store/skills.ts`,
  `console/agent-env-mcp-server/src/store/workflows.ts`,
  `console/agent-env-mcp-server/src/store/sqlite.ts`,
  `console/agent-env-mcp-server/src/store/orchestrator.ts`,
  `console/agent-env-mcp-server/src/store/pattern-analyzer.ts`,
  `console/agent-env-mcp-server/src/store/prompts.ts`,
  `console/agent-env-mcp-server/src/store/mcp-value-booster.ts`,
  `console/agent-env-mcp-server/src/store/team-skill-matrix.ts`,
  `console/agent-env-mcp-server/src/store/agent-efficiency-hub.ts`,
  `console/agent-env-mcp-server/src/store/interaction-log.ts`,
  `console/agent-env-mcp-server/src/store/resource-notifications-setup.ts`,
  `console/agent-env-mcp-server/src/store/bridge.ts`,
  `console/agent-env-mcp-server/src/lib/seed-content.ts`,
  `console/agent-env-mcp-server/src/lib/messages.ts`,
  `console/agent-env-mcp-server/src/lib/professional-workflows.ts`:
  seed/demo/product strings, empty states, hints, error messages and labels
  changed to English product text.
- `console/agent-env-mcp-server/src/runtime.ts`,
  `console/agent-env-mcp-server/src/runtime/processes.ts`,
  `console/agent-env-mcp-server/src/browser/cdp.ts`,
  `console/agent-env-mcp-server/src/browser/engine.ts`,
  `console/agent-env-mcp-server/src/browser/visual-diff.ts`,
  `console/agent-env-mcp-server/src/cloudflare/pages.ts`,
  `console/agent-env-mcp-server/src/cloudflare/report-export.ts`,
  `console/agent-env-mcp-server/src/tools/verification.ts`,
  `console/agent-env-mcp-server/src/tools/env.ts`,
  `console/agent-env-mcp-server/src/tools/sources.ts`,
  `console/agent-env-mcp-server/src/tools/evolution.ts`,
  `console/agent-env-mcp-server/src/tools/goals.ts`,
  `console/agent-env-mcp-server/src/tools/promotion.ts`,
  `console/agent-env-mcp-server/src/tools/optimization-journal.ts`,
  `console/agent-env-mcp-server/src/ai/router.ts`,
  `console/agent-env-mcp-server/src/irreversible/guard.ts`: product/UI-facing
  messages and demo content changed to English or localised.
- `console/docs/proof-agent-ux/tools-snapshot.json`: refreshed with
  `npx tsx scripts/agent-ux-snapshot.mts --write` after tool description
  changes.

### 2. Console UI hardcoded strings

- `console/src/views/AgentCoordinationHubView.tsx`
- `console/src/views/AgentBrainstormingView.tsx`
- `console/src/views/SecureSandboxesView.tsx`
- `console/src/views/BatchRunnerView.tsx`
- `console/src/views/DojoRunsView.tsx`
- `console/src/views/TrainingSessionsView.tsx`
- `console/src/components/AutonomousSwarmPanel.tsx`
- `console/src/components/McpValueBoosterPanel.tsx`

### 3. i18n catalogs

- `console/scripts/i18n-base.json` plus `part-r208.json` and
  `part-r208b.json` for `de/es/fr/uk`: added 17 new R208 keys and restored 17
  keys lost by an earlier build (`r192.models.*`, `costs.tokens.*`,
  `costs.section.tokens`, `skillRouting.approved`).
- Rebuilt `console/src/lib/locales/{pl,en,de,es,fr,uk}.ts`:
  **7,652 keys**, `de/es/fr/uk` all **7,652 / 7,652, 0 gaps**.
- `console/scripts/i18n-pl-guard-words.json` (new): Polish guard words used by
  the regression test; `console/scripts/i18n-pl-words.json` updated.

### 4. Regression gate

- `console/tests/self-improvement.test.ts` (`runI18nSuite`): scans the
  `de/es/fr/uk` locale files for Polish-only diacritics
  (`[ąćęłńśźżĄĆĘŁŃŚŹŻ]`) and the guard words, and checks `localizeSeed` on
  legacy Polish product data produces zero Polish markers in all five
  non-Polish languages while `pl` keeps Polish names.
- Two old assertions updated to the new English product strings
  (`MULTI-STEP TEMPLATE EXECUTION PLAN`, `/is too large for pattern matching/`).
- `npm run i18n:gate` unchanged and passing.

## API proof (fresh proof server)

Checked with a fresh server (`PORT=3000`, fresh `AGENT_ENV_HOME`, built from
the current tree) in `en`: `/api/brainstorming/boards`, `/api/dojo/compare`,
`/api/dojo/health-guardian`, `/api/dojo/templates`, `/api/evals/benchmarks`,
`/api/inference/providers`, `/api/knowledge-vault`,
`/api/mcp/plugin-scaffolder/templates`,
`/api/orchestrator/autonomous-swarm/analytics`,
`/api/overview/executive-summary`, `/api/product/metrics`,
`/api/roi/business-case`, `/api/skills/skill-builder`, `/api/dojo/personas`,
`/api/dojo/multimodal-drift` returned no Polish text (except allowed
agent-owned blackboard/consensus data and eval benchmark query data).
`?lang=pl` returns Polish package names; `?lang=en` returns English package
names.

## Browser proof

Method: production build served by the proof console, Playwright cloud browser
opened through the preview URL, token login (`r208-token`), language switched
through the console language dialog. For each language, 8 views were opened:
Coordination hub (`tab=bundles`) + Brainstorm, Arena, Batches, Sandboxes,
Training, Orchestrator, Eval (at least 5 other views). Each view was checked at
**1024 px** and **390 px** (`96` view × width checks in total).

Results for all six languages (`en`, `pl`, `de`, `es`, `fr`, `uk`):

- axe-core (WCAG 2.0/2.1 A + AA): **0 violations** in all 96 checks
  (both widths, all views, all languages).
- Horizontal overflow: **0 px** in all 96 checks.
- Missing translation keys / missing plural translations: **0**.
- Console errors and page errors: **0**.
- Polish-only diacritics and Polish guard words in rendered DOM for
  `en/de/es/fr/uk`: **0** (legal Spanish/French `ó` is not treated as a Polish
  marker). Polish text is present only in `pl`, as expected.
- Coordination hub bundles view shows English/Spanish/French/German/Ukrainian
  pack and playbook names and descriptions, and Polish in `pl`.

Screenshots in `console/docs/proof/r208/` (60 PNG files):

- 6 languages × 8 views at 1024 px:
  `<lang>-<view>-1024.png`
  (`coordination-hub`, `brainstorming`, `dojo`, `batches`, `sandboxes`,
  `training`, `orchestrator`, `agent-ux-eval`). Coordination hub screenshots
  are full-page so all role-pack/playbook cards are visible.
- 6 languages × 2 views at 390 px:
  `<lang>-coordination-hub-390.png`, `<lang>-brainstorming-390.png`.

## Gates

All local gates exit 0:

- `npm run lint`
- `npm run build`
- `npm run i18n:gate` (`OK`, 105 UI files, 98 allowlisted texts, 4 allowlisted
  paths)
- full `npm test` in `console/` (88 suites)
- `npm run security:scan` (`high=0 medium=74 files=291 packages=393`)
- `npm test` in `agent-env-mcp-server/` (`557 passed, 0 failed`)
- root `npm run check:facts` (`0.1.72`, 390 tools in 52 groups, 88 suites)
- `npm run verify:docs` in `agent-env-mcp-server/` (`29 files`)
