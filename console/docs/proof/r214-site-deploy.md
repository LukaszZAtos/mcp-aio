# R214: production deploy of the MCP-AIO product site and live checks

Date: 2026-12-18. Base: `main` after `git pull --rebase origin main`
(`deb8a167`, R210; includes `711ce260` R209, `9cec7c03` R211 and `deb8a167` R210).
Version stays 0.1.72, 392 tools / 52 groups / 88 suites. Site code in the
repository root; no site source file changed in this round.

## Build and deploy (2026-12-18)

- `bun install --frozen-lockfile` exit 0 (no changes), `bun run build` exit 0
  within budget (`scripts/check-budget.mjs` exit 0). New client build: entry
  script assets/index-DFitUidd.js in `dist/client/index.html` (previous
  production build was assets/index-oA50mE9_.js from R191).
- Site: MCP-AIO (`3f6b2c1a-9d4e-4b7a-8c21-5e0d9a7b4c63`), environment
  production (`cac1aa4b-a1eb-4990-b353-196df700a4a1`), manifest `deploy.json`,
  deployed with the Sites deploy action (same path as R191).
- Deploy operation ID: `a76b2147-151f-42ec-82ed-4df781999e50`, idempotency
  key `r214-deploy-20261218-a1b2c3d4`, state `succeeded`. Sites `inspect`:
  `published: true`, `deployed_at: 2026-12-18T19:16:21.290Z` (previous deploy
  was `2026-12-18T14:26:13.809Z`). No `replaceChat` was needed because the
  site's recorded deploying chat was the same chat context.

## Live checks against `https://mcp-aio.freebuff.site`

HTTP checks (2026-12-18):

- `GET /` HTTP 200; HTML references assets/index-DFitUidd.js under assets/
  (different from the previous index-oA50mE9_.js); that asset HTTP 200.
- `GET /api/health` HTTP 200, body `{"ok":true}`.
- `GET /?lang=<en|de|es|fr|uk|pl>` HTTP 200 for all six languages; `<html lang>`
  and `<title>` match the language.

Browser checks (Playwright Chromium + axe-core, live site, 6 languages × 1024,
1440 and 391 px = 18 loads). For every load:

- HTTP 200, page horizontal overflow 0 (`documentElement.scrollWidth - innerWidth`).
- axe-core WCAG 2.0/2.1 A + AA full document scan: 0 violations.
- Browser console and page errors: 0.
- `en`, `de`, `es`, `fr`, `uk` visible text: 0 Polish-only diacritics
  (`ąćęłńśźżĄĆĘŁŃŚŹŻ`); `pl` has Polish text as expected.
- JSON-LD: 4 scripts (`SoftwareApplication`, `FAQPage`, `BreadcrumbList`,
  `WebSite`), all valid JSON, `@context` `https://schema.org`, `inLanguage`
  equal to the page language, canonical URL `/?lang=<code>` (or `/` for `en`),
  `softwareVersion` `0.1.72`.
- Hermes Agent start card (`[data-start-host="hermes-agent"]`): present with the
  `hermes mcp add` command and one link to
  `https://github.com/LukaszZAtos/mcp-aio/blob/main/console/docs/hosts/hermes.md`
  in all six languages.

Language switching (1440 px, clicks on the header switch):
`de → es → fr → uk → pl → en`. Each click updates `<html lang>`, the URL query
(`?lang=de` … `?lang=pl`, empty for `en`), the visible `h1`, the pressed state
of the switch and the JSON-LD `inLanguage`; 0 console errors.

One live load (`1024 px`, `uk`) returned a transient HTTP 502 error page on the
first attempt (no site content, axe flagged the missing title/lang on the error
page). The same case was rechecked and returned HTTP 200 with all checks clean;
the recheck is recorded in the raw results.

Raw results: `console/docs/proof/r214-results.json`. Screenshots (24 files):
`console/docs/proof/r214-shots/<lang>-<width>.png`, plus
`<lang>-1024-start.png` for the start section.

## Gates

| Gate | Result |
| --- | --- |
| `npm run lint` (console) | exit 0 |
| `npm run build` (console client + server) | exit 0 |
| `npm run i18n:gate` (console) | OK (105 UI files + server, 98 allowlisted texts, 4 allowlisted paths) |
| `npm run security:scan` (console) | exit 0, `high=0 medium=74 files=293 packages=394`, committed report unchanged |
| `bun run check:facts` (root) | exit 0 (`0.1.72 with 392 tools in 52 groups, 88 test suites, 7 client profiles`) |
| `npm run verify:docs` (`agent-env-mcp-server/`) | exit 0 |

No thresholds, budgets, tools, suites or version were changed; no `npm publish`,
tags or force push.
