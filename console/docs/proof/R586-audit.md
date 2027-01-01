# R586 audit — compact site header with More dropdown

**Date:** 2026-12-31
**Baseline:** `main` after R585 `74fb01f` (version stays 0.1.76; no publish/tag; workflows unchanged; no new MCP tool, route, backend or dependency). `SECTION_IDS`, `t.nav.items` and their order are unchanged in all six `src/i18n/shell/*` files.

## Delivered

1. **Narrower header (`src/sections/Nav.tsx`)**:
   - The header row is `max-w-[1280px]` with `px-4 sm:px-6 lg:px-8` and `h-[76px]`; the old `min-[1700px]:max-w-[1700px]` expansion and the `i >= 7` link reveal are removed, so the header is one aligned row at every width.
   - `INLINE_NAV_COUNT = 5` and `splitNavItems()` keep at most five section links beside the logo, with `xl:gap-2` and `whitespace-nowrap` links at 13 px monospace (`t-mono text-[13px] leading-none`). The logo, language switch, Docs link (2xl+) and GitHub button sit in one `ml-auto shrink-0` group.
   - `SECTION_IDS` is untouched. The section list and order in `src/i18n/shell/{en,pl,de,es,fr,uk}.ts` are untouched; each shell gains only `nav.more` (`More`, `Więcej`, `Mehr`, `Más`, `Plus`, `Ще`).
2. **More dropdown**:
   - The remaining nine section links live in `#more-nav`, a 288 px panel aligned to the right edge of the button (`w-72`, `max-w-[calc(100vw-2rem)]`), with wrapped-safe labels, an active-section marker (`bg-raised text-fg`, left brand bar, `aria-current="location"`) and a highlighted More button while one of its sections is active.
   - The toggle exposes `aria-expanded`, `aria-controls="more-nav"` and `aria-haspopup="true"`. ArrowDown opens the dropdown and focuses the first link, Escape closes it and returns focus to the button, a click outside (`mousedown`) closes it, and a link click closes it. The narrow-screen hamburger menu (`#mobile-nav`) still lists all 14 sections plus Docs and GitHub.
   - A new `ChevronDown` icon in `src/components/icons.tsx` rotates when the dropdown is open.
3. **Test (`console/tests/r586-header-nav.test.ts`)**:
   - Added to `console/scripts/test-plan.mjs` (plan 165 commands, same shard as R585).
   - Checks: all six shell files keep the same 14 section ids/order and carry a translated non-empty `nav.more`; the real `Nav` rendered in jsdom shows exactly five inline links and nine dropdown links per language; the dropdown starts hidden with `aria-expanded="false"` and `aria-controls="more-nav"`; click opens; Escape closes and returns focus; ArrowDown opens and focuses the first link; outside click closes; the active dropdown link and More button are highlighted; the mobile menu lists all 14 sections plus Docs and GitHub; the header row budget fits at 1280, 1366, 1440, 1536 and 1920 px for PL and DE; the source keeps the compact layout rules.
4. **Docs**: refreshed `console/CHANGELOG.md` (new R586 section above untouched R585 entries), `console/docs/release-notes-0.1.76.md`, `console/docs/README.md`, `docs/architecture/SPEC-2027-03-30-READINESS.md` and this proof.

## Screenshots and width measurements (real dev server, Chromium, 1536 px)

Captured from `bun run dev -- --host 0.0.0.0 --port 3002` on the chat preview origin (`/?lang=pl#...` / `/?lang=de`) with the browser tool at viewport 1536x900, after focus was blurred (closed state) and after ArrowDown on the More button (open state).

- `console/docs/proof/r586-nav-pl-1536.png`: Polish header at 1536 px — logo, five inline links (`Start w 2 min`, `Dlaczego się opłaca`, `Katalog`, `Pamięć`, `Nowe`), `Więcej` toggle, language pills with PL active, `Dokumentacja` link and `GITHUB` button all in one row inside the 1280 px shell, no clipped items and no horizontal scrollbar.
- `console/docs/proof/r586-nav-de-1536.png`: German header at 1536 px — `Start in 2 Min`, `Vorteile`, `Katalog`, `Gedächtnis`, `Neu`, `Mehr`, language pills with DE active, `Doku` link and `GITHUB`.
- `console/docs/proof/r586-nav-pl-1536-dropdown.png`: Polish `Więcej` opened with ArrowDown — nine items (`Bezpieczeństwo` … `Nowości`, including `Automatyczne aktualizacje`), first item focused, active marker bar on each row, panel inside the viewport (`left 627`, `right 915`, `width 288`, text right edge `897`).
- `console/docs/proof/r586-nav-de-1536-dropdown.png`: German `Mehr` opened with ArrowDown — nine items (`Sicherheit` … `Neues`), first item focused, panel `left 545`, `right 833`, `width 288`.

Measured in Chromium at each viewport (`document.documentElement.scrollWidth` against `window.innerWidth`; the 15 px difference at 1536 is the vertical scrollbar):

| Language | 1280 px doc scroll / inner | 1366 px | 1440 px | 1536 px | 1920 px | Horizontal overflow |
| --- | --- | --- | --- | --- | --- | --- |
| PL | 1265 / 1280 | 1351 / 1366 | 1425 / 1440 | 1521 / 1536 | 1905 / 1920 | none |
| DE | 1265 / 1280 | 1351 / 1366 | 1425 / 1440 | 1521 / 1536 | 1905 / 1920 | none |
| EN, ES, FR, UK | no overflow at 1280 and 1536; five inline links each | — | — | no overflow | — | none |

At 1536 px the row's last element ends at 1369 px inside a row ending at 1401 px; the PL nav ends 25 px before the action group (tightest language), DE 180 px, ES 25 px, FR 70 px, UK 89 px, EN 171 px. `row.scrollWidth <= row.clientWidth + 1` and `nav.scrollWidth <= nav.clientWidth + 1` at every measured width.

## Local gates (run 2026-12-31)

- Console `tsc --noEmit`: PASS; root `tsc --noEmit`: PASS.
- Console test plan (165 commands): shard 1 passed (23 commands, 241s), shard 2 passed (26 commands, 195s), shard 3 passed (23 commands, 224s), shard 4 passed (93 commands, 490s). All 165 commands passed across the shards, including `tests/r586-header-nav.test.ts` and `tests/test-plan.test.ts`.
- Python tests (`integrations/skill-catalog/.venv` + `requirements.lock`, `python -m unittest discover`): PASS (129 tests).
- `i18n:gate`: PASS (140 UI files + server files, 110 allowlisted texts, 4 allowlisted paths).
- `i18n-build --check`: PASS (8,993 keys: 2,764 hand-written, 6,229 extracted; de/es/uk/fr 8,993/8,993; 0 gaps).
- `security:scan`: PASS (high=0, medium=130, files=545, sourceLines=253,499, packages=391, poisoningTools=399, poisoningSkills=7, poisoningBridge=0, poisoningFindings=3, poisoningExempted=3, poisoningBlocking=0, poisoningWarnings=0, surfacePin=match, surfaceManifest=match).
- `verify:generated`: PASS (22/22 artifacts fresh, 15.9s; site build id refreshed to `f118a3747f00fec9`).
- `verify:docs` (from `agent-env-mcp-server`): PASS (links, anchors and counts; unpublished versions still unpublished).
- `check:facts`: PASS (0.1.76, 400 tools in 53 groups, 20 hosts, 88 test suites, 7 client profiles, github main).
- `security:audit`: PASS (0 advisories, `bun audit --json`).
- Workflow lint: PASS (2 bounded checkout jobs, retry/backoff contract, workflow-lint job, console-integration job, actions/checkout@v7).
- Console build + `chunk-report --check-budget`: PASS (53/53 routes, default overview 130,896 B, budget 333,587 B).
- Root `bun run build`: PASS; image budgets within budget; leftover template branding check: `NO_TEMPLATE_BRANDING`.

## Commits, push, deploy, live check and CI

- Functional commit `f622908a422545922d13506fd125a300fc298209` (`feat(R586): compact site header with More dropdown`). Short hash `f622908a`.
- Pushed `main` without force: `74fb01f1..f622908a` after `git pull --rebase` (no tags, no publish, workflows unchanged; 21 files, 4 screenshots included).
- CI run `52960209690` on `f622908a`: **success** (34/34 jobs), including Root site, Operator console suites (4 shards, 165 commands), Console chunk budget, Documentation claims and Dependency and surface scan.
- Site version run `52960209588` on `f622908a`: Deploy production site success (the workflow deploy step is skipped without a Freebuff Sites credential as documented), Page against the repository success; `Proof freshness and live build` failed only because this proof commit did not exist yet and the run's proof had no successful CI result line. This proof commit adds the CI, deploy and live record.
- Freebuff Sites production deploy, site `3f6b2c1a-9d4e-4b7a-8c21-5e0d9a7b4c63`, environment production: request `r586-deploy-20261231-01`, operation `75edc22f-2fe2-4dbe-b6f4-753d1af73c69`, state **succeeded**, created `2026-12-31T11:57:51.504Z`, completed `2026-12-31T11:57:55.112Z`, URL `https://mcp-aio.freebuff.site`. The deploy replaced the previous chat's production deployment of the same site (confirmed for this chat's version).
- Live check `SITE_LIVE_WAIT_MS=60000 SITE_LIVE_POLL_MS=2000 node scripts/check-site-build.mjs --wait-for-live`: **PASS** on build `f118a3747f00fec9` (asset `/assets/index-CS-NapQs.js`); all six language pages `en=f118a3747f00fec9 pl=f118a3747f00fec9 de=f118a3747f00fec9 es=f118a3747f00fec9 fr=f118a3747f00fec9 uk=f118a3747f00fec9`; 6 modulepreload JS links and 30 preload assets HTTP 200, 3 latin-ext fonts with unicode-range verified, HTML and hashed asset cache headers verified, localized meta present.
- Screenshots committed with this proof: `console/docs/proof/r586-nav-pl-1536.png`, `console/docs/proof/r586-nav-de-1536.png`, `console/docs/proof/r586-nav-pl-1536-dropdown.png`, `console/docs/proof/r586-nav-de-1536-dropdown.png`.
- `.github/workflows` unchanged; no publish, no tags; version stays 0.1.76.
