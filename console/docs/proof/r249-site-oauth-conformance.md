# R249 site: R245 OAuth conformance block

Date: 2026-12-19. Base: `main` at 49041fb2 (R245 / T33). Version stays
0.1.72: 387 tools in 52 groups, 88 suites, 7 profiles, 20 hosts, 6 languages.
R249 adds no tool, version, threshold, ranking, limit, publish, tag or
force-push change, and does not touch OAuth code or defaults.

## What was added

- `src/oauth-conformance-data.ts` — one data module for the R249 block, copied
  from `console/docs/oauth-conformance.md`,
  `console/docs/proof/r245-t33-oauth-conformance.md` and
  `console/tests/oauth-discovery.test.ts`:
  - R245 / MCP 2026-07-28 OAuth conformance: 11 checklist points split into
    4 for RFC 9207, 5 for RFC 8707 and 2 for CIMD/DCR.
  - Coverage counts 11/11 positive rows and 11/11 negative rows because every
    checklist row has at least one positive and one negative test; these are
    checklist-row counts, not assertion counts, and no new measurement was
    invented.
  - RFC 9207 `iss`: metadata `authorization_response_iss_parameter_supported:
    true`, issuer equal to the public base, one `iss` on success and on five
    error redirects (`invalid_request`, `invalid_scope`, `invalid_target`,
    `unsupported_response_type`, `access_denied`), preserved `state`,
    unverified redirect or bad `state` = 400 with no `Location` and no `iss`,
    incoming or pre-existing `iss` overwritten, validator rejects wrong,
    missing, mixed and duplicate `iss`.
  - RFC 8707 `resource`: authorization request, `authorization_code`,
    `refresh_token`, `client_credentials` and ID-JAG/EMA; missing defaults to
    `<base>/mcp`; foreign or empty `resource` = `invalid_target` (ID-JAG:
    `invalid_request`), without consuming the code or token family; rotation
    keeps the binding; the assertion never works as a bearer token.
  - CIMD-first: `client_id_metadata_document_supported: true`, metadata
    document URL completes the flow without writing `oauth-clients.json`,
    missing or invalid metadata = 400 `invalid_client` with no redirect,
    `AGENT_ENV_OAUTH_CIMD_ENABLED=0` disables CIMD; DCR (RFC 7591) stays
    advertised at `POST /oauth/register` as the compatibility fallback,
    deprecated in MCP 2026-07-28 but kept.
  - Findings: no production bug found; only tests and documentation changed
    (0 production source files, no auth default changed); client-side RFC 9207
    validation is covered by the test-side validator matrix because the
    repository has no OAuth client callback.
- `src/components/charts/OAuthConformanceChart.tsx` — page-style horizontal
  bars for the 11/11 checklist points per area (4 RFC 9207, 5 RFC 8707,
  2 CIMD/DCR) plus separate positive and negative coverage rows (11/11 each),
  with `role="img"` and a localized aria-label, `data-oauth-conformance-chart`,
  `data-oauth-area`, `data-oauth-area-count`, `data-oauth-positive`,
  `data-oauth-negative`, page palette tokens and `useDraw`, so bars sit still
  under `prefers-reduced-motion`.
- `src/sections/Control.tsx` — added a third full-width card
  (`data-oauth-conformance`, anchor `#oauth-conformance`) in the existing
  `#security` section below the R114 denials/OOB and R129 transport/DPoP
  cards. It shows the chart, the no-bug finding, the 11-point checklist
  grouped by RFC 9207 / RFC 8707 / CIMD/DCR with positive and negative chips,
  the CIMD-first with DCR fallback position, and source links to the
  conformance guide, proof and test.
- Full translations added as an `oauthConformance` block inside the existing
  `security` copy in `src/i18n/copy/lazy-en.ts`, `lazy-pl.ts`, `lazy-de.ts`,
  `lazy-es.ts`, `lazy-fr.ts` and `lazy-uk.ts`. Technical names stay unchanged;
  no Polish fragments or Polish-only diacritics outside PL.
- `console/tests/site-oauth-conformance-data.test.ts` — new test that parses
  the 11-row checklist table in `console/docs/oauth-conformance.md` (each row
  Pass, positive and negative evidence), checks the area split and all facts
  against `console/docs/proof/r245-t33-oauth-conformance.md`,
  `console/tests/oauth-discovery.test.ts`, `console/docs/operator-runbook.md`,
  `console/docs/transport-conformance.md` and
  `console/src/server/oauth.ts`, checks the no-bug and no-default-change
  statements, section/chart wiring and all six language copies.
- `console/package.json` — appended
  `tests/site-oauth-conformance-data.test.ts` to the test chain after
  `site-context-optimizer-data.test.ts`.

## Honest numbers note

The block shows 11 checklist points, 4/5/2 per area, and 11/11 positive and
11/11 negative row coverage. The area counts come from the R245 table rows, and
the coverage counts state that every table row has at least one positive and
one negative test. No raw assertion count is claimed, and no new measurement,
percentage or test count was invented.

## Checks

Local checks on 2026-12-19 before commit:

- console: `npx tsc --noEmit` exit 0; site data tests
  `site-oauth-conformance-data`, `site-start-data` (renders the `#security`
  cards in all six languages), `site-improvement-data` and
  `site-context-optimizer-data` all exit 0; `npx tsx
  scripts/i18n-hardcoded-gate.mts` exit 0 (108 UI files plus server files,
  98 allowlisted texts, 4 allowlisted paths).
- root: `npm run typecheck` exit 0; `npm run check:facts` exit 0 (0.1.72, 387
  tools in 52 groups, 88 suites, 7 profiles, github main); `npm run build` exit
  0 and within budget. Main JS 99.4 kB gzip of 100 kB; EN page 111.7 kB gzip of
  120 kB; locale pages DE 125.7, ES 125.5, FR 125.8, UK 128.1, PL 126.1 kB
  gzip of 155 kB; entry asset `index-DigSA2Wh.js`; Control asset
  `Control-DNNyL5Uk.js`. `src/product.ts` generated date change was reverted
  so the commit carries no incidental product change.
- `agent-env-mcp-server`: `npm run verify:docs` exit 0 after this proof and the
  CHANGELOG entry were added.

## Live deployment

Deployed with Freebuff Sites production on 2026-12-19: site
`3f6b2c1a-9d4e-4b7a-8c21-5e0d9a7b4c63`, production environment
`cac1aa4b-a1eb-4990-b353-196df700a4a1`, request
`r249-deploy-20261219-01`, operation
`df9f817a-2425-42b8-b7e3-458976c1d0ee`, state succeeded, manifest
`r249-deploy.json` (module `./dist/retro_terminal/index.js`, assets
`./dist/client`). Environment inspect after deploy: published true,
deployed_at 2026-12-19T02:13:24.707Z, URL https://mcp-aio.freebuff.site.

Live checks after the deployment:

- HTTP 200 for `/` and `?lang=en|pl|de|es|fr|uk`; `/api/health` HTTP 200 with
  `{"ok":true}`; live HTML in all six languages serves entry asset
  `index-DigSA2Wh.js`; `Control-DNNyL5Uk.js` HTTP 200 `text/javascript` and
  contains the new `oauth-conformance` section.
- Browser live checks in all six languages at 1440, 1024 and 390 px: axe
  violations 0 in `#security`, horizontal overflow 0, page errors 0; localized
  R249 card title, 11 `[data-oauth-point]` checklist rows, chart areas
  `rfc9207:4`, `rfc8707:5`, `cimd:2`, positive 11 and negative 11 split rows,
  `11/11` coverage, RFC 9207 / RFC 8707 / CIMD / DCR / MCP 2026-07-28 / R245
  terms, no-bug note present; 387 tools present and 381 absent; no Polish-only
  diacritics outside PL.
