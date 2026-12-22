# R337 — site deploy follows main (proof)

Date: 2026-12-19. Started from `main` at `20f4d6cc` after
`git pull --rebase origin main`; other chats' changes were kept. No version
bump; 391 tools in 52 groups, 88 suites, 7 client profiles, 6 languages. No
site design, page content, tool, count, threshold, Lighthouse budget or past
proof was changed. Version stays 0.1.72 and the new CHANGELOG entry is under
`## 0.1.72`.

## Before picture in words

Production at `https://mcp-aio.freebuff.site/` was published by hand from a
Freebuff chat with the Freebuff Sites tool. No GitHub Actions workflow deployed
it. `Site version` only compared the live page with the checkout and failed
whenever production lagged behind `main`:

- Commit `47b2e0a3` (R329) pushed to `main` at `2026-12-19T19:23:50Z`.
  `Page against the repository` (run `50530804376`, job `155916642165`) failed
  at `19:38:01Z` because the live build id did not match the commit, while 26
  other checks on that commit completed successfully. It passed again only
  after a chat restored the site by hand.
- The pattern repeated on `20f4d6cc`: `Page against the repository` (run
  `50532914749`, job `155923282003`) failed at `19:59:19Z`. At the start of
  R337 the live page had `<meta name="mcp-aio-build" content="3a5a77bb51c2ecde">`
  while `main` computed `f37d33c8f5967c15`; the last production operation was
  the manual `r331-site-restore-20261219-a2` at `19:57:51Z`.
- `Sites inspect` for site `3f6b2c1a-9d4e-4b7a-8c21-5e0d9a7b4c63` production
  environment `cac1aa4b-a1eb-4990-b353-196df700a4a1` lists only chat
  deployments (`originApp` `desktop`/`web`, every entry with an origin chat id):
  `r262-deploy-20261219-01`, `r295-production-20261219-fix-01`,
  `r300-production-20261219-04`, `r312-transfer-20261219-01`,
  `r323-production-20261219-03`, `r326-production-20261219-clean`,
  `r331-site-restore-20261219-a2`. No deployment came from GitHub Actions.
- `console/docs/proof/r300-site-deploy-drift.md` and the headers of
  `.github/workflows/lighthouse.yml` and `.github/workflows/site-version.yml`
  record the same manual deploy path. The repository has no Freebuff Sites
  credential: `GITHUB_TOKEN` is the automatic GitHub token with `contents:
  read` for checks (and `packages: write` on the container image job), while a
  Freebuff Sites deploy needs a Freebuff bearer token with write access to the
  site's `/api/v1/sites/<siteId>/environments/production/deployments` endpoint.

## What changed

- `.github/workflows/site-version.yml`: added job `Deploy production site` on
  push to `main` and manual dispatch. It installs from `bun.lock`, runs
  `bun run typecheck`, runs `bun run build`, stages the Worker module, client
  assets and production manifest, calls `scripts/deploy-site.mjs`, and on a
  successful deploy would run `scripts/check-site-build.mjs --wait-for-live`.
  The job stops at the deploy step because GitHub Actions only has
  `GITHUB_TOKEN`, which cannot authenticate to Freebuff Sites. No new secret
  was added. `Page against the repository` now has `needs: deploy` with
  `if: always()`: it waits for that deploy job of the same commit (or its skip
  on the daily schedule), then runs the same single-fetch comparison and still
  fails on a live mismatch or missing `mcp-aio-build` meta tag.
- `scripts/deploy-site.mjs`: validates the built output and manifest, prints
  the source build id, and fails with the exact missing permission: Freebuff
  Sites production deploy permission for site
  `3f6b2c1a-9d4e-4b7a-8c21-5e0d9a7b4c63` environment `production` (write
  access to `/api/v1/sites` with a Freebuff bearer token).
- `scripts/check-site-build.mjs`: added opt-in `--wait-for-live` polling mode
  used after a deploy; default behavior is still one fetch, and a missing meta
  tag or different id exits 1.
- `console/docs/site-deploy.md`: records how deploy runs today, which workflow
  and credentials exist and why none deploys, the history evidence, the manual
  step, and the missing permission.
- `docs/performance.md`: points to the deploy job and the missing permission.
- `src/build-id.ts`: refreshed with `node scripts/build-id.mjs --write` after
  `scripts/deploy-site.mjs` and `scripts/check-site-build.mjs` changed (and
  after the earlier `console/package.json` change on `main`), giving build id
  `4f50142e76a38194`.
- `console/CHANGELOG.md`: R337 entry under `## 0.1.72`.
- `console/docs/proof-security/dependency-scan.md` is not changed by R337; the
  received `main` already refreshed it for R335, and `verify:generated` reports
  6/6 fresh on the rebased tree.

## Gates (local, 2026-12-19)

| Gate | Result |
| --- | --- |
| `node scripts/build-id.mjs --write` / `--check` | PASS: `4f50142e76a38194` matches `src/build-id.ts` |
| root `bun run typecheck` | PASS |
| root `bun run build` | PASS: build id `4f50142e76a38194` matches; `check-budget: within budget`; built page carries `<meta name="mcp-aio-build" content="4f50142e76a38194">` |
| `GITHUB_TOKEN=dry-run-token node scripts/deploy-site.mjs` | expected FAIL (exit 1): prints `BLOCKED` and missing Freebuff Sites production deploy permission |
| mock live-page wait test | PASS: `--wait-for-live` picked the matching build on attempt 2; missing meta still failed; default one-fetch mismatch still failed |
| `cd agent-env-mcp-server && npm run verify:docs` | PASS: 29 files, 171 links, 59 anchors, every link/anchor/number matches |
| `MCP_AIO_DIR=. npm run check:facts` | PASS: 0.1.72, 391 tools / 52 groups / 88 suites / 7 profiles; generated data fresh |
| `cd console && npm run verify:generated` | PASS: 6/6 artifacts fresh |
| `cd console && npm test` | PASS (exit 0): full suite completed through `context-ci-hook.test.ts: ok` on the rebased tree |
| `git diff --check` | PASS |

## CI job log, live build id and fresh-commit check

Pushed code commit: `81d7339b22d2a1a71b3ce919457996b2611782b5` (`ci(site): add Sites deploy job and Page wait in Site version (R337)`). Temporary helper workflows used only to move the commit and read a log were removed; the final tree has no temporary workflow.

### Deploy job log (`Deploy production site`, run `50537078271`, job `155936296836`)

The workflow change ran in CI on the pushed commit. `Typecheck`, `Build` and `Stage the production bundle and manifest` passed; `Deploy with Freebuff Sites` failed at `2026-12-19T20:40:24Z` with exit code 1, and the post-deploy live wait was skipped. Excerpt from the job log:

```text
2026-12-19T20:40:00.1095451Z $ node scripts/fetch-fonts.mjs && node scripts/copy-images.mjs && node scripts/responsive-images.mjs && node scripts/og-image.mjs && node scripts/site-files.mjs && node scripts/product-version.mjs && node scripts/build-id.mjs --check && vite build && node scripts/postbuild.mjs && node scripts/inline-css.mjs && node scripts/check-images.mjs && node scripts/check-budget.mjs
2026-12-19T20:40:22.4676294Z product-version: 0.1.72 written to src/product.ts
2026-12-19T20:40:22.5560379Z build-id: 4f50142e76a38194 matches src/build-id.ts
2026-12-19T20:40:24.1346222Z staged 466 assets in /home/runner/work/_temp/site-deploy
2026-12-19T20:40:24.2302675Z site deploy: BLOCKED: the only credential available to GitHub Actions is GITHUB_TOKEN, scoped to this GitHub repository (contents: read).
2026-12-19T20:40:24.2304029Z site deploy: missing permission: Freebuff Sites production deploy permission for site 3f6b2c1a-9d4e-4b7a-8c21-5e0d9a7b4c63 environment production (write access to /api/v1/sites with a Freebuff bearer token).
2026-12-19T20:40:24.2305044Z site deploy: GITHUB_TOKEN cannot authenticate to Freebuff Sites; no deploy was attempted and no new secret was added. Stop here.
2026-12-19T20:40:24.2442386Z Post job cleanup.
##[error]Process completed with exit code 1.
```

### `Page against the repository` on the pushed commit

Job `155936524419` was created at `20:40:26Z` and started at `20:40:31Z`, after the deploy job completed at `20:40:26Z`; it completed successfully at `20:40:47Z`. It compared this commit against the live site:

```text
site build check
  live URL:         https://mcp-aio.freebuff.site/?site-build-check=1
  head commit:      81d7339b22d2a1a71b3ce919457996b2611782b5
  expected build:   4f50142e76a38194
  live build id:    4f50142e76a38194
  live entry asset: /assets/index-DSjVEq0y.js
site build check: PASS: live build 4f50142e76a38194 matches main (81d7339b22d2a1a71b3ce919457996b2611782b5, asset /assets/index-DSjVEq0y.js)
```

### Live build id after the deploy

Production operation `r337-production-20261219-clean` (id `8e18c138-9f93-4899-baa8-5df8e39082ca`, origin chat `73810fb9-b7ed-4e08-8808-f07763ac7f29`) succeeded at `20:40:48.737Z`; `Sites inspect` reports `deployed_at: 2026-12-19T20:40:48.727Z` and `published: true`. The live page carries `<meta name="mcp-aio-build" content="4f50142e76a38194" />`. The temporary transfer asset path `/r337-transfer.b64` now returns the SPA HTML (not the bundle). A local `node scripts/check-site-build.mjs` against the same tree printed: `site build check: PASS: live build 4f50142e76a38194 matches main (66805f0ce421ce3374e9d4fb2ff7c5abda4b0187, asset /assets/index-DSjVEq0y.js)` (exit 0).

### Check-runs on `81d7339b` (6 total)

| Check run | Run / job | Result | Completed |
| --- | --- | --- | --- |
| Deploy production site | `50537078271` / `155936296836` | failure — expected missing Freebuff Sites credential | `2026-12-19T20:40:26Z` |
| Page against the repository | `50537078271` / `155936524419` | success | `2026-12-19T20:40:47Z` |
| Container image | `50537078330` / `155936511343` | success | `2026-12-19T20:41:12Z` |
| Composite action | `50537078330` / `155936511307` | success | `2026-12-19T20:41:00Z` |
| npm tarball | `50537078330` / `155936297004` | success | `2026-12-19T20:40:23Z` |
| Scores against the budget | `50537078293` / `155936296716` | success | `2026-12-19T20:44:49Z` |

The site still needs a human to deploy because GitHub Actions has no Freebuff Sites credential. The one missing permission is Freebuff Sites production deploy permission for site `3f6b2c1a-9d4e-4b7a-8c21-5e0d9a7b4c63` environment `production` (a Freebuff bearer token with write access to `/api/v1/sites`).
