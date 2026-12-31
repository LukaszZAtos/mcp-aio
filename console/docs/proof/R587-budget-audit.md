# R587 audit — default budget policy in the Access view (renumbered from R586)

**Date:** 2026-12-31
**Baseline:** `main` after R585 `74fb01f1` (version stays 0.1.76; no publish/tag; workflows unchanged; no new MCP tool, route, backend store or dependency).

## Delivered

1. **Policy summary in `GET /api/access`**:
   - The route now also reads `stores.tokens.getDefaultBudgetPolicy()` and returns `defaultBudgetPolicy: { policy, source, enabled }` beside tokens, secrets, scopes, apps, profiles and `mcpHttpBaseUrl`.
   - The response is additive; `/api/tokens` and `/api/token-budgets/defaults` keep their existing contracts. Policy history stays admin-only in `GET /api/config-audit?target=token-budgets.defaults`.
2. **Access new-key form (`console/src/views/AccessSecretsView.tsx`)**:
   - **Hint**: an active policy panel (`data-default-policy-hint="active"`) shows the limits and period (`formatBudgetSummary`) and a localized link `Zmień w widoku Koszty` / `Change in Costs` (`data-r586-policy-link`, `href="/?view=costs"`) that calls `onNavigate('costs')`. A disabled policy shows the disabled hint (`data-default-policy-hint="disabled"`).
   - **Checkbox**: `Use default budget` (`data-r586-use-default`) is checked by default. Checked shows the budget the key will receive (`data-r586-granted-budget`) and posts neither `budget` nor `useDefaultBudget`; unchecked reveals the custom budget fields (`data-r586-own-budget`: period, calls, tokens, USD, warning %, mode) and posts `useDefaultBudget:false`, plus a `budget` object only when at least one limit is filled. Empty limits mean an unbudgeted key; invalid limits show localized errors before the request.
   - **Minted budget source**: the one-time token banner now reports `data-minted-budget-source="default|own|none"` with the localized budget summary: `Budżet klucza: domyślny · …`, `Budżet klucza: własny · …` or `Budżet klucza: brak (klucz bez budżetu).`
   - **Policy history**: a compact retro-terminal panel (`data-r586-policy-history`) fetches `/api/config-audit?target=token-budgets.defaults&limit=20` and lists each change with `<time>` date, author (`env-admin` in the captures), action (`update`/`delete`/`disable`) and the resulting policy or disabled state. A Polish pluralized counter (`data-r586-policy-history-count`) uses `1 zmiana`, `2 zmiany`, `5 zmian`, `22 zmiany`. A 403 for non-admins hides the panel.
3. **Six languages**:
   - 36 new keys: `r586.access.*` in `console/scripts/i18n-base.json` (pl/en) and `console/scripts/i18n-de|es|fr|uk/part-r586-access-budget.json`; `i18n-build` regenerated all locale files and the `console/src/lib/locales/pl-split/AccessSecretsView.ts` chunk.
   - Polish uses proper diacritics, NBSP grouping from `formatNumber` (`1 000 000`, `2 000 000`) and NBSP plural forms (`1 zmiana`, `2 zmiany`, `5 zmian`, `12 zmian`, `22 zmiany`).
4. **Tests and docs**:
   - New `console/tests/r586-access-default-budget.test.ts` (added to `console/scripts/test-plan.mjs` in plan/shard 4; 165 commands) covers: `/api/access` summary; real-server configured policy, default key, `useDefaultBudget:false` opt-out, custom own budget, config-audit policy history with date/author and agent-token 403; rendered Access view with checked payload (no own budget), unchecked payload (`useDefaultBudget:false` + custom fields), empty-limit opt-out, minted source `default`/`own`/`none`, policy history rows with date/author and non-admin hiding; Polish typography/plurals; six-language key completeness.
   - Docs refreshed: README index, `console/CHANGELOG.md` (own R587 section), `console/docs/release-notes-0.1.76.md`, `console/docs/research/round43-task-queue.md` (R586 header fix and R587 Access budget delivered, queue R588-R592: tool description languages, tool definition hash gate, header metering, per-key cost limit, context pack in token limit), `docs/architecture/SPEC-2027-03-30-READINESS.md`. The root site key-count copy and structured data were refreshed to 9,029 keys (`src/content.ts`, six catalogues, shell/lazy copy, `src/i18n/structured-data.generated.ts`) and the site build id is `d29c4f84c9d2739b` (after rebasing on the parallel R586 header change).

## Screenshots (real local production console server on the reserved preview port in Chromium)

Captured from the built console (`NODE_ENV=production PORT=3005`, temporary `AGENT_ENV_HOME`, `AGENT_ENV_DEMO=1`, UI token login) on the chat preview origin (`/?lang=<lang>&view=access`) at viewport 1440x1100 with the sticky header hidden for the capture; the server was stopped after the segment. The policy history was seeded with two API updates (weekly 25 calls / 1,500,000 tokens / USD 4, then daily 40 calls / 2,000,000 tokens / USD 5); the final policy visible in all captures is daily 40 calls / 2,000,000 tokens / USD 5, warning 80%, enforce.

- `console/docs/proof/r587-access-pl.png` (1166x767): Polish Access view; hint "Aktywna domyślna polityka budżetu: Wywołania: 40 · Tokeny: 2 000 000 · USD: 5 · okres: dzień." with link "Zmień w widoku Koszty", checkbox "Użyj domyślnego budżetu" checked with "Klucz dostanie domyślny budżet: …", and "HISTORIA POLITYKI BUDŻETU" with counter "2 zmiany" and two rows: `31.12.2026, 06:44:54 env-admin [zmiana]` daily 40 / 2 000 000 / USD 5 and `31.12.2026, 06:44:53 env-admin [zmiana]` weekly 25 / 1 500 000 / USD 4.
- `console/docs/proof/r587-access-en.png` (1166x868): English Access view with the checkbox unchecked; hint "Active default budget policy: Calls: 40 · Tokens: 2,000,000 · USD: 5 · period: day." with "Change in Costs", note "Empty limits mean the key gets no budget.", "Custom key budget" fields (Period day, Calls/Tokens/USD empty, Warning threshold 80, Mode enforce) and "BUDGET POLICY HISTORY" with "2 changes" and both `env-admin [update]` rows.
- `console/docs/proof/r587-access-de.png` (1198x1767): German Access view after issuing the key `demo-screenshot`; the one-time banner shows the token and the applied budget source "Schlüsselbudget: Standard · Aufrufe: 40 · Token: 2.000.000 · US-Dollar: 5 · Zeitraum: Tag", the token list shows `demo-screenshot` and `curl-test` active, the hint reads "Aktive Standardbudget-Richtlinie: …" with "In Kosten ändern", the "Standardbudget verwenden" checkbox is checked, and "VERLAUF DER BUDGETRICHTLINIE" shows "2 Änderungen" with both `env-admin [Änderung]` rows.

## Local gates (run 2026-12-31)

- Console `tsc --noEmit`: PASS; root `tsc --noEmit`: PASS (rerun after the site key-count fix: PASS).
- Console test plan (165 commands): shard 1 passed (23 commands, 167s); shard 3 passed (23 commands, 140s); shard 4 passed (92 commands, 509s). The first shard 2 run failed `tests/site-structured-data.test.ts` because the root site copy still advertised 8,993 console keys while the catalog had 9,029; the site key-count copy and structured data were refreshed to 9,029 keys, `tests/site-structured-data.test.ts` passed, and the shard 2 rerun passed (26 commands, 134s, 47 PASS lines). All 165 commands passed across the shards, including `tests/r586-access-default-budget.test.ts` and `tests/test-plan.test.ts`.
- Python tests (`integrations/skill-catalog`, `.venv` + `requirements.lock`, `python -m unittest discover`): PASS (129 tests).
- `i18n:gate`: PASS (140 UI files + server files, 110 allowlisted texts, 4 allowlisted paths).
- `i18n-build --check`: PASS (9,029 keys: 2,800 hand-written, 6,229 extracted; de/es/uk/fr 9,029/9,029; 0 gaps).
- `security:scan`: PASS (high=0, medium=130, files=545, sourceLines=253,499, packages=391, poisoningTools=399, poisoningSkills=7, poisoningBridge=0, poisoningFindings=3, poisoningExempted=3, poisoningBlocking=0, poisoningWarnings=0, surfacePin=match, surfaceManifest=match).
- `verify:generated`: PASS (22/22 artifacts fresh, 8.4s before the site key-count fix; rerun after refreshing copy/structured data and rebasing on the parallel header change: build id `d29c4f84c9d2739b`).
- `verify:docs` (from `agent-env-mcp-server`): PASS (links, anchors and counts; unpublished versions still unpublished). The first run failed on a relative proof citation of the split Polish chunk; the proof now cites the full repository path, and the final rerun passed after the proof text was cleaned of the old relative path.
- `check:facts`: PASS (0.1.76, 399 tools in 53 groups, 20 hosts, 88 test suites, 7 client profiles, github main).
- `security:audit`: PASS (0 advisories, `bun audit --json`).
- Workflow lint: PASS (2 bounded checkout jobs, retry/backoff contract, workflow-lint job, console-integration job, actions/checkout@v7).
- Console build + `chunk-report --check-budget`: PASS (53/53 routes, default overview 130,881 B, budget 333,587 B; Access route 138,076 B gzip of 141,253 B budget).
- Root `bun run build`: PASS (rerun after the site key-count fix: PASS); leftover template branding check: `NO_TEMPLATE_BRANDING`.

## Merged-tree verification (rebase onto the parallel R586 header change)

- Rebased onto `f622908a` (compact site header with More dropdown) and `8afffbba` (its proof record). Conflicts kept both chats' entries: both R586/R587 sections in `console/CHANGELOG.md`, both rows in `console/docs/README.md`, both highlights in `release-notes-0.1.76.md`, both deliveries and the R588-R592 queue in the readiness SPEC, and both `r586-header-nav.test.ts` and `r586-access-default-budget.test.ts` in `console/scripts/test-plan.mjs`. The header proof stays at `console/docs/proof/R586-audit.md` (R586); this budget proof is `console/docs/proof/R587-budget-audit.md` (R587, renumbered from R586).
- Console `tsc --noEmit`: PASS; root `tsc --noEmit`: PASS.
- Merged console test plan (166 commands): shard 1 passed (23 commands, 160s, 92 PASS lines), shard 2 passed (26 commands, 82s, 47 PASS lines), shard 3 passed (23 commands, 133s, 146 PASS lines), shard 4 passed (94 commands, 474s, 212 PASS lines). All 166 commands passed; focused merged reruns of `tests/r586-access-default-budget.test.ts`, `tests/r586-header-nav.test.ts`, `tests/site-structured-data.test.ts` and `tests/test-plan.test.ts` passed.
- Python tests: PASS (129 tests).
- `i18n:gate`: PASS (140 UI files + server files, 110 allowlisted texts, 4 allowlisted paths). `i18n-build --check`: PASS (9,029 keys: 2,800 hand-written, 6,229 extracted; de/es/uk/fr 9,029/9,029; 0 gaps; PL split core 530, 51 view chunks, rest 378).
- `security:scan`: PASS (high=0, medium=130, files=545, sourceLines=253,501, packages=391, poisoningTools=399, poisoningSkills=7, poisoningBridge=0, poisoningFindings=3, poisoningExempted=3, poisoningBlocking=0, poisoningWarnings=0, surfacePin=match, surfaceManifest=match).
- `verify:generated`: PASS (22/22 artifacts fresh, 11.6s; site build id `d29c4f84c9d2739b`). `verify:docs`: PASS. `check:facts`: PASS (0.1.76, 399 tools in 53 groups, 20 hosts, 88 test suites, 7 client profiles). `security:audit`: PASS (0 advisories). Workflow lint: PASS.
- Console build + `chunk-report --check-budget`: PASS (53/53 routes; default overview 130,911 B of 333,587 B budget, baseline 317,702 B + 5%). Root `bun run build`: PASS; gallery/theme/lazy budgets within budget (FR gallery start 80.4 kB of 150 kB, theme switch max 78.5 kB of 250 kB, lazy set 66 files 1,722.4 kB of 1,800 kB).

## Post-push CI fix: refreshed console-overview hero screenshots

- The first CI run on functional commit `3d39f232` failed at `check-screenshots`: the six committed `public/images/hero/console-overview-*.png` shots (from commit `040d43c96700`) were older than the last console UI change `3d39f232`; `Root site`, `Root site browser E2E` and `Operator console suites (2/4)` stopped there. `Site version` failed on proof freshness (functional proof still said Pending) and `Site images` failed on the same screenshot check.
- Recaptured the six localized hero shots from the real merged console production server (0.1.76, 399 distinct tools in 53 groups, phosphor theme, 1440x900 at deviceScaleFactor 2 = 2880x1800, logged in with the one-time env token): `public/images/hero/console-overview-{en,pl,de,es,fr,uk}.png` and `src/hero.generated.json` now record shot commit `3d39f232b46f3ebec274fe4b36e975b48d17e72f` with fresh SHA-256 hashes and byte sizes.
- `node scripts/check-screenshots.mjs --check`: PASS (6 localized screenshots match page languages, disk hashes and console UI history). `node scripts/build-id.mjs --write`: new site build id `d29c4f84c9d2739b`. Root `bun run build`: PASS (FR gallery start 80.4 kB of 150 kB, theme switch max 78.5 kB of 250 kB, lazy set 66 files 1,722.4 kB of 1,800 kB, within budget). `verify:generated`: PASS 22/22 (5.9s); `verify:docs`: PASS.
- Follow-up commit on `main`: `fa1c9666` (`fix(R586): refresh console overview hero screenshots`), after `3d39f232`.

## Commits, push, deploy, live check and CI

- Functional commit on `main`: `3d39f232` (`feat(R586): show default budget policy in the Access view`, rebased on the parallel header commits `f622908a` and `8afffbba`).
- Follow-up commit on `main`: `fa1c9666` (`fix(R586): refresh console overview hero screenshots`, refreshes the six hero PNGs and `src/hero.generated.json` for the merged console UI, recomputes build id `d29c4f84c9d2739b`).
- CI: run `52968608907` success on `fa1c9666` (34/34 jobs, including `Root site`, `Root site browser E2E`, `Operator console suites (1/4..4/4)`, `Site images`, `Distribution`, `Lighthouse` and `Server startup and memory gate`). The first run `52965758406` on `3d39f232` failed at `check-screenshots` because the hero shots were older than the console UI change; the refresh fixed it.
- Deploy: production deploy succeeded on `https://mcp-aio.freebuff.site` (request `r586-budget-deploy-20261231-03`, build id `d29c4f84c9d2739b`); earlier deploy `r586-budget-deploy-20261231-02` succeeded for `760f7ba32633cdd6`.
- Live check (`SITE_LIVE_WAIT_MS=60000 SITE_LIVE_POLL_MS=2000 node scripts/check-site-build.mjs --wait-for-live`): PASS on `main` `fa1c9666` with live build `d29c4f84c9d2739b` and entry asset `/assets/index-BgsJj5GI.js`; all six language pages report the same build id (`en=pl=de=es=fr=uk=d29c4f84c9d2739b`), three latin-ext fonts and CSS unicode-range rules verified, preload font 200, 6 modulepreloads and 30 preload assets verified, cache headers verified, localized meta titles present for en/pl/de/es/fr/uk.
- Version stays 0.1.76; no `npm publish`, no tag, no workflow change. Push to `main` without force.
