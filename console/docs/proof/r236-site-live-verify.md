# R236: live site verification and production deploy in six languages

Date: 2026-12-18. Base: `main` after `git pull --rebase origin main`
(`69f866d1`, R234; includes R227 `3fb614cd`, R226 `8c74943d`, R231
`9e53291c`, R233 `61c32cd4`). Version stays 0.1.72, 397 tools in 53 groups,
88 suites, 7 profiles, 20 hosts, 8 themes and 6 languages. No site source or
translation file changed in this round; only this proof and the
`console/CHANGELOG.md` entry were added.

## What was stale and what was checked

- Live before deploy: `https://mcp-aio.freebuff.site` served the R214 build
  (assets/index-DFitUidd.js) with the old tool count in the HTML.
- R214 deploy path: the site is hosted on Freebuff Sites, not GitHub Pages.
  `.github/workflows/site-version.yml` only checks the version, the image and
  capture workflows do not deploy, and there is no Pages deploy workflow.
  Deploying needs no new secret: it uses the Sites deploy action with
  `deploy.json` (the same path as R214). The only live site domain in the
  repository is `https://mcp-aio.freebuff.site/`; there is no owner custom
  domain in the site files.
- R232: commit `b7e1d2ea` is not present on `origin/main`; the MCP Apps
  section from earlier rounds is on the site and was checked live.
- Local build: root `npm run build` exit 0, `within budget`; new client entry
  assets/index-BA1eZ9lV.js. Local preview checks in EN, PL, DE, ES, FR and
  UK showed current facts, new hosts, `#quality` with `pending key` and no
  Polish-only letters outside PL.

## Deploy

- Site: MCP-AIO `3f6b2c1a-9d4e-4b7a-8c21-5e0d9a7b4c63`, environment
  production `cac1aa4b-a1eb-4990-b353-196df700a4a1`, manifest `deploy.json`.
- The first deploy attempt returned `site_deployed_from_another_chat`: R214
  deployed from chat `204f8f8c-62e7-4ace-bce2-5e64da5e0e28`. The user
  explicitly requested deploying this round's build to the live site, so the
  retry used `replaceChat` set to that recorded chat id.
- The Sites tool reads the chat workspace root, whose `deploy.json` expected
  the build under workspace `dist/agent_env` and `dist/client`; those two
  paths were populated from the current `.work/lh` build and the root
  manifest was used unchanged.
- Deploy operation `9919e3f6-9bdc-46b5-b089-0cf99e40944b`, request id
  `r236-deploy-20261218-04`, state `succeeded`, created
  `2026-12-18T23:47:51.329Z`, completed `2026-12-18T23:47:53.953Z`. Sites
  `inspect`: `published: true`, `deployed_at`
  `2026-12-18T23:47:53.922Z` (the R214 deploy was
  `2026-12-18T19:16:21.290Z`).

## Live checks against `https://mcp-aio.freebuff.site`

HTTP checks on 2026-12-18 after deploy:

| URL | HTTP | `<html lang>` | Entry asset | Raw HTML |
| --- | --- | --- | --- | --- |
| `/` | 200 | `en` | assets/index-BA1eZ9lV.js | 381 present, no outdated count |
| `/?lang=pl` | 200 | `pl` | assets/index-BA1eZ9lV.js | 381 present, no outdated count |
| `/?lang=de` | 200 | `de` | assets/index-BA1eZ9lV.js | 381 present, no outdated count |
| `/?lang=es` | 200 | `es` | assets/index-BA1eZ9lV.js | 381 present, no outdated count |
| `/?lang=fr` | 200 | `fr` | assets/index-BA1eZ9lV.js | 381 present, no outdated count |
| `/?lang=uk` | 200 | `uk` | assets/index-BA1eZ9lV.js | 381 present, no outdated count |

`GET /api/health` HTTP 200, body `{"ok":true}`.

Browser checks (Playwright Chromium, live site, all six languages, page
scrolled through every section so lazy copy loads):

- Header fact is localized correctly: `397 tools in 53 groups` in EN,
  `382 narzędzia w 53 grupach` in PL, `382 Werkzeuge in 52 Gruppen` in DE,
  `382 herramientas en 53 grupos` in ES, `382 outils dans 52 groupes` in FR,
  `381 інструментів у 52 групах` in UK.
- Facts on the page: 88 test suites, 7 client profiles, 20 host tabs, text
  `Eight themes, six languages, one token set` in all six languages.
- Host tabs: 20 tabs in every language, including OpenClaw, OpenCode, Google
  Antigravity, Grok Build, Postman, Microsoft 365 Copilot and Devin Desktop.
- `#quality`: real-model task-success block present, 17 tasks, short hash
  `77befb3a52bc0af5`, status `pending key`, and the `--fake` 17/17 result on a
  separate fixture label.
- `#mcp-apps`: section and localized heading present in all six languages.
- Stale content: no outdated tool count and no fourteen-host wording in the
  rendered text of any language.
- Language isolation: 0 Polish-only letters (`ąćęłńśźżĄĆĘŁŃŚŹŻ`) in EN, DE,
  ES, FR and UK; PL has Polish text as expected (2,672 Polish-only letters).
- JSON-LD: 4 scripts (`SoftwareApplication`, `FAQPage`, `BreadcrumbList`,
  `WebSite`), all parse as JSON; page has no horizontal overflow.

## Gates

| Gate | Result |
| --- | --- |
| root `npm run build` | PASS (`within budget`, entry assets/index-BA1eZ9lV.js) |
| `console/` `npm run lint` | PASS |
| `console/` `npm run build` | PASS |
| `console/` `npm run i18n:gate` | PASS |
| `console/` site tests (`site-start-data`, `site-accuracy-data`, `site-structured-data`, `site-learning-data`) | PASS |
| root `npm run check:facts` | PASS (0.1.72, 397 tools in 53 groups, 88 test suites, 7 profiles) |
| `agent-env-mcp-server/` `npm run verify:docs` | PASS |

No version, count, threshold, ranking, tool, existing set or translation was
changed; no `npm publish`, tag or force push.
