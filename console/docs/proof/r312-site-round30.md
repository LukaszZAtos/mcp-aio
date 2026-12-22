# R312 — round 29 and 30 protections on the product site (proof)

Date: 2026-12-19. Started from `main` with `git pull --rebase origin main`;
rebased onto `8865540d` before the final build. R309 (`7ad77f78`, `fix(errors):
one shape for unknown tool, resource, prompt names (R309 / T85)`) landed on
`main` while this task was in progress; it is included. The R312 change landed
as `cea0ef5e`; the temporary transfer workflow `9272c48b` was restored by
`97091a13`. Version stays `0.1.72`; 390 tools in 52 groups, 88 test suites, 7
client profiles. No version bump, no server code, test, threshold or workflow
change, and no new dependency; `.github/workflows/site-captures.yml` ends with
the original blob `4f2a3079`.

## What the site now shows

A new section with anchor `#protections`, placed after `Security`, in all six
languages (EN, DE, ES, FR, UK, PL). It has four cards and two short notes:

1. **Read-only views** (R302): an app-marked host passes one shared guard; a
   write is refused with `UI_HOST_READ_ONLY`, nothing runs, no state changes,
   argument values are not echoed, and the 8 views download nothing and open no
   external origin.
2. **One error shape** (R303 and R309): bad Host or Origin answers one JSON
   body (`421 HOST_REQUIRED`, `421 HOST_NOT_ALLOWED` or `403 -32000`) on `/mcp`,
   the console API and the event stream; a header/body mismatch replaces the
   supplied value with `[redacted]`; an unknown tool name answers `200` with
   JSON-RPC `-32602 Tool <name> not found` on the full app and built bundle,
   modern and legacy, while the console API returns `404` with the same message
   text; 30 header cases and 15 error cases pass on both builds.
3. **Checked hosts** (R303): Host and Origin are checked before authentication
   on every guarded route; a foreign, duplicate or comma-joined Host returns
   `421`; a foreign, duplicate or comma-joined Origin returns `403`; public
   health and discovery routes keep their own rules.
4. **Verified live build** (R300): the build writes a 16-hex identity into a
   meta tag; on every push the Site version check compares the live id with
   `main` and fails on a missing or different value; current id
   `ddc5ec48cf60c2cd`.
5. Note (R304 / T84): on every push a recorded check pins all 7 client
   profiles, 114 USD figures and 59 recomputed values against the committed cost
   evidence.
6. Note (R307): a registry preflight lists 6 open identity disagreements and
   records that all 16 credential-less sweep requests answer `401`; it stays
   non-blocking while D29 and D30 are open.

Only claims written in these proof files were used:

- `console/docs/proof/r300-site-deploy-drift.md`
- `console/docs/proof/r302-t81-apps-readonly-guard.md`
- `console/docs/proof/r303-t83-wire-error-parity.md`
- `console/docs/proof/r304-t84-context-cost-ci.md`
- `console/docs/proof/r307-t87-sweep-identity-preflight.md`
- `console/docs/proof/r309-error-shape-parity.md`

All counts and status codes in the copy come from `PROTECTIONS` in
`src/facts.ts` (new keys: `unknownToolHttp: 200`, `unknownToolCode: -32602`,
`consoleNotFound: 404`) and from the existing `FACTS` / `SITE_BUILD_ID`.
No number is typed by hand in a component. English has no Polish text
(checked on the rendered section: no Polish diacritics or Polish words).

R309 was not yet on `main` at the start of the task; its proof landed during
the work and was read before the final build, so the unknown-tool claim is
included and nothing from the requested list was left out.

## Implementation and size

- New lazy component `src/sections/Protections.tsx`, registered in
  `src/pages/Home.tsx`, `src/sections/layouts.ts` and `src/sections/Nav.tsx`
  (`SECTION_IDS` includes `protections`). English copy is bundled with the lazy
  component; the five other languages are added to the existing lazy language
  chunks. The increment in each lazy language chunk is below 3 kB gzip, so no
  extra copy chunk is needed.
- Existing palette, Retro terminal styles and 6-language switch are unchanged.
  `package.json` / lockfile unchanged; no new dependency.

Measured on the final build:

| Chunk | Role | gzip | raw |
| --- | --- | ---: | ---: |
| `Protections-DSt9DC2Q.js` | lazy section component (includes EN copy) | 0.59 kB | 1,319 B |
| `lazy-en-jyqOZXBy.js` | lazy language copy | 37.12 kB | 103,443 B |
| `lazy-de-Bx2S99C6.js` | lazy language copy | 41.99 kB | 116,139 B |
| `lazy-es-Wt3mG4X3.js` | lazy language copy | 40.52 kB | 117,452 B |
| `lazy-fr-B67io9cf.js` | lazy language copy | 41.76 kB | 122,264 B |
| `lazy-uk-BbYf5W2D.js` | lazy language copy | 48.34 kB | 168,489 B |
| `lazy-pl-_-9oguwC.js` | lazy language copy | 42.24 kB | 114,190 B |

Initial locale chunks (from `check-budget`): DE `de-DhTOG7sz.js` 14.00 kB gzip,
ES `es-BtEaA0Wt.js` 13.78 kB, FR `fr-_pbbyDnZ.js` 14.17 kB, UK
`uk-CFe05c0L.js` 16.45 kB, PL `pl-BRzlH0Uu.js` 14.41 kB. EN page 112 kB gzip
of 120 kB; DE 126, ES 125.8, FR 126.1, UK 128.4, PL 126.4 kB of 155 kB; main
JS 99.6 kB gzip of 100 kB. `check-budget` reports: `within budget`.

## Screenshots

Taken from the live production site after the final build, at 1440 px viewport
with the sticky header hidden for the crop:

- [`r312-protections-en.png`](r312-protections-en.png) — 1425×1310, EN,
  `#protections`
- [`r312-protections-pl.png`](r312-protections-pl.png) — 1425×1457, PL,
  `#protections`

## Gates

- `npm run typecheck` -> exit 0.
- `bun run build` -> exit 0; `check-budget: within budget`; `src/product.ts`
  restored afterward.
- `MCP_AIO_DIR=. npm run check:facts` -> exit 0 (`facts match: 0.1.72 with 390
  tools in 52 groups, 88 test suites, 7 client profiles (local checkout)`).
- `cd agent-env-mcp-server && npm run verify:docs` -> exit 0 (29 files).
- `cd console && npx tsx tests/site-structured-data.test.ts` -> exit 0.
- `cd console && npx tsx tests/site-improvement-data.test.ts` -> exit 0.
- `node scripts/check-site-build.mjs` -> PASS: live build
  `ddc5ec48cf60c2cd` matches `main` (`97091a13…`, entry
  `/assets/index-BHv_jwCc.js`).
- Browser check on the live page: `#protections` renders in EN and PL; EN text
  has no Polish content.
- Workflow runs on pushed head `97091a13`, all `completed/success`:
  - Site captures `50504367396` (check run `Fetch the five captures`)
  - Lighthouse `50504367434` (check runs `Page against the repository` and
    `Scores against the budget`)
  - Site version `50504367442`
  - Distribution `50504367369` (check runs `Container image`, `Composite
    action`, `npm tarball`)
- No check run failed on `97091a13`. `check:facts` and `verify:docs` were run
  locally; the push workflows above cover the site build, live build check and
  Lighthouse.

## Deploy

- Production deploy `r312-production-20261219-02` (operation
  `3a13de1e-82e5-4d5f-8281-25017987c4af`), state `succeeded`, created
  `2026-12-19T15:18:18.061Z`, completed `2026-12-19T15:18:21.282Z`, URL
  `https://mcp-aio.freebuff.site`.
- Live build id `ddc5ec48cf60c2cd`; entry `/assets/index-BHv_jwCc.js`;
  `/api/health` returns `{"ok":true}`.
- An earlier deploy `r312-production-20261219-01` with the pre-R309 copy
  (`dc2da64743bf4e4c`) was superseded by `-02`.
- Temporary transfer deploy `r312-transfer-20261219-01` (operation
  `5d9f6115-c627-44ef-8cc2-e668df526b03`) served `/transfer-r312.b64` for the
  bundle; the temporary workflow commit `9272c48b` was restored by `97091a13`,
  which triggered the successful runs above.
- Final clean production deploy `r312-production-20261219-03` (operation
  `40b08ea8-97eb-4371-b670-e46bf972d4e8`), state `succeeded`, created
  `2026-12-19T15:27:54.621Z`, completed `2026-12-19T15:27:56.451Z`,
  `published: true`, `deployed_at` `2026-12-19T15:27:56.431Z`, URL
  `https://mcp-aio.freebuff.site`. `/transfer-r312.b64` is removed and now
  answers the SPA HTML (`200 text/html`); live `check-site-build` passes with
  build `ddc5ec48cf60c2cd` against `97091a13` and `/api/health` returns
  `{"ok":true}`.
