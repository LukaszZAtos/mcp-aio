# R300 — stale production site drift check and build identity (proof)

Date: 2026-12-19. Started from `main` at `c2f09ea0` after `git pull --rebase
origin main`; while this round ran, R296/R298 pushed `be94f67b`, `3fe01429`,
`457d7336`, `62373b89` to `main`. The R300 commit was rebased onto
`62373b89` and the build id regenerated (R296/R298 changed `scripts/`), so
nothing from the other chats was reverted. Version stays 0.1.72; 382 tools in
52 groups, 88 test suites, 7 client profiles, 6 languages. No version bump, no
language, calculator number, chart data, page budget or threshold change.
`runtime.ts`, git tools, console route guards, `context-cost-check.mts`,
conformance baseline and non-site workflows were not touched.

## Root cause: why production did not follow the push

Production is published by hand with Freebuff Sites. No GitHub Actions workflow
deploys the root site. Evidence in the repository:

- `.github/workflows/lighthouse.yml` header: "The site is deployed by Freebuff
  Sites, not by this workflow, so the run on a push measures the deployment
  that is live at that moment."
- `.github/workflows/` contains no deploy step: `site-version.yml` only checked
  the page against the repository and was `continue-on-error: true`;
  `site-images.yml` builds and checks images; `site-captures.yml` generates
  the five PNG captures; `lighthouse.yml` measures the live page; `ci.yml`
  Root site builds and serves locally. None of them calls Freebuff Sites or
  deploys on a `main` push.
- `console/docs/proof/r236-site-live-verify.md` records the same deploy path:
  the site is hosted on Freebuff Sites, not GitHub Pages, and there is no
  Pages deploy workflow.

The Freebuff Sites production history (`sites inspect`, site
`3f6b2c1a-9d4e-4b7a-8c21-5e0d9a7b4c63`, environment
`cac1aa4b-a1eb-4990-b353-196df700a4a1`) shows manual deploy operations only:

| Time (UTC) | Operation | What happened |
| --- | --- | --- |
| `2026-12-19T04:39:17.657Z` -> `04:39:20.391Z` | `fac912df-3ec7-4ab1-8038-b3b2b93c8048`, request `r262-deploy-20261219-01` | Last successful production deploy before R295; `deployed_at` `04:39:20.375Z`. The R262 commit `eaeb5ef3` is dated `04:48:35Z`, so the deploy was built from the local R262 tree before that push. |
| `2026-12-19T11:17:44Z` / push event `11:17:47Z` | commit `af450928` (R295) | Pushed to `main`. No deploy workflow started. |
| `2026-12-19T11:17:47Z` -> `11:18:11Z` | Actions run `50480835721` (`Site version`) | Completed `success` although the live site was still the R262 build: the job was warning-only. |
| `2026-12-19T11:17:47Z` -> `11:22:53Z` | Actions run `50480835746` (`Lighthouse`) | Completed `success`; it measured the stale R262 live page, because it does not deploy. |
| `2026-12-19T11:17:47Z` -> `11:26:01Z` | Actions run `50480835759` (`CI`) | Completed `success`; Root site built the pushed tree locally, it did not publish production. |
| `2026-12-19T11:39:02.541Z` -> `11:39:05.171Z` | `f8a2e3e1-8d20-4b65-b4ba-7eb35581726f`, request `r295-production-20261219-fix-01` | Manual R295 fix deploy; `deployed_at` `11:39:05.141Z`. |

Cause: production deploy is manual by design, and the only site check on `main`
(`Site version`) could not fail. A push with newer site sources therefore left
the R262 build live for about seven hours with every check green, and the
calculator showed the older numbers until the manual R295 deploy.

## What changed

### Build identity exposed by the page

- `scripts/lib/site-build-id.mjs` computes a deterministic 16-hex id: SHA-256
  over `index.html`, `package.json`, `bun.lock`, `tsconfig.json`,
  `vite.config.ts`, `console/package.json`, and all files under `src/`,
  `scripts/` and `public/`. Excluded are build outputs and files rewritten by
  `bun run build`: `src/build-id.ts`, `src/product.ts`, `public/fonts/`,
  `public/images/resp/`, `public/og-image.png`.
- `scripts/build-id.mjs --write` writes `src/build-id.ts`
  (`SITE_BUILD_ID = '7105a945863cfd30'` on this tree); `--check` fails when it
  is stale and is part of `bun run build`.
- `src/i18n/seo.ts` adds `injectBuildIdHtml`, and `vite.config.ts` emits
  `<meta name="mcp-aio-build" content="<id>">` into the built page head. The
  Worker SSR language rewrite preserves the tag.
- `console/tests/site-structured-data.test.ts` adds the focused assertion:
  the meta tag injected into `index.html` equals the id computed from the repo
  (`assert.equal(exposedBuildId, await computeSiteBuildId(root), ...)`). No new
  suite: 88 stays 88.

### Blocking live drift check

- `scripts/check-site-build.mjs` makes one HTTP request to the live page (no
  browser, no build), reads `<meta name="mcp-aio-build">`, extracts the live
  entry asset, computes the expected id from the checked-out `main` tree and
  prints the live URL, head commit, expected build, live build id and live
  entry asset. A missing meta tag or a different id exits 1 with both values,
  the live entry asset and the head commit. `--expected <id>` is a local test
  override.
- `.github/workflows/site-version.yml` keeps the existing warning for the page
  version gap and adds the blocking step `Live site build matches main
  (blocking)` running `node scripts/check-site-build.mjs` on push to `main`,
  daily schedule and dispatch. Job and workflow names stay the same.

### Manual deploy documentation

- New `console/docs/site-deploy.md`: exact five-step manual deploy after a push
  to `main` (pull the pushed commit, build, stage manifest outside `.work`,
  deploy with Freebuff Sites production, confirm with `inspect` and
  `check-site-build.mjs`), with the site/environment ids and the request-id
  pattern.
- `docs/performance.md`: one line pointing to `console/docs/site-deploy.md` and
  stating that `Site version` now fails when the live build identity differs
  from `main`.

## Gates (local, 2026-12-19, rebased tree)

| Gate | Result |
| --- | --- |
| `node scripts/build-id.mjs --write` | `src/build-id.ts` written with `7105a945863cfd30` |
| `bun run build` | PASS: `build-id: 7105a945863cfd30 matches src/build-id.ts`; `check-budget: within budget`; main JS 99.4/100 kB gzip, EN page 111.8/120 kB gzip (was 111.7; limits unchanged); entry `index-CG8kKAP6.js`; built `dist/client/index.html` has `<meta name="mcp-aio-build" content="7105a945863cfd30">` |
| focal site test: `cd console && npx tsx tests/site-structured-data.test.ts` | PASS: `site structured data: 6 languages, 4 types each, 10 FAQ questions per language, version 0.1.72` |
| new check on live R300 deploy: `node scripts/check-site-build.mjs` | PASS (exit 0): expected build `7105a945863cfd30`, live build id `7105a945863cfd30`, live entry asset `/assets/index-CG8kKAP6.js` |
| new check with wrong expected value: `node scripts/check-site-build.mjs --expected 0000000000000000` | FAIL (exit 1): `FAIL: live build 7105a945863cfd30 does not match main build 0000000000000000 (... live asset /assets/index-CG8kKAP6.js)` |
| root `npm run typecheck` | PASS |
| console `npm run lint` | PASS |
| `cd agent-env-mcp-server && npm run verify:docs` | PASS (29 files, 171 links) |
| `MCP_AIO_DIR=. npm run check:facts` | PASS (0.1.72, 382 tools / 52 groups / 88 suites / 7 profiles; calculator evidence fresh; discovery doc matches 1,861 / 137,109) |
| console `npm test` | PASS, exit 0 (88 suites, full chain to `context-ci-hook.test.ts: ok (pack -> feedback -> cycle, real experiment deltas, KPI report, failure handling)`) |
| stale build-id negative test: `src/build-id.ts` set to `0000000000000000`, `cd console && npx tsx tests/site-structured-data.test.ts` | FAIL, exit 1 (`page build identity matches the value in the repo`: expected `7105a945863cfd30`, got `0000000000000000`), then restored and `node scripts/build-id.mjs --check` PASS |

## Live deployment of R300

Deployed the same build with Freebuff Sites production on 2026-12-19:

- Site `3f6b2c1a-9d4e-4b7a-8c21-5e0d9a7b4c63`, production environment
  `cac1aa4b-a1eb-4990-b353-196df700a4a1`, request
  `r300-production-20261219-02`, operation
  `dd0506ea-f8fd-40c2-b1e8-04e68fb8f514`, state `succeeded`, created
  `2026-12-19T12:33:40.738Z`, completed `2026-12-19T12:33:43.340Z`.
- `sites inspect`: `published: true`, `deployed_at`
  `2026-12-19T12:33:43.265Z`, URL `https://mcp-aio.freebuff.site`.
- Live page (`?site-build-check=1`): HTTP 200,
  `<meta name="mcp-aio-build" content="7105a945863cfd30">`, entry asset
  `/assets/index-CG8kKAP6.js`; `/api/health` HTTP 200 `{"ok":true}`.
- An earlier R300 deploy (`r300-production-20261219-01`, operation
  `77435e58-6565-4b69-85d5-eaf1b2d68ebe`, build `3da85d9bb51af06f`) was made
  before the rebase onto R296/R298; the rebased build above replaces it.

## Commit and CI

Filled after the push to `main`.
