# Site deploy

Production at <https://mcp-aio.freebuff.site/> is deployed with Freebuff Sites.
This document records how deploy has run, the evidence for that path, what the
automated job in `Site version` now tries to do, and the exact manual step when
the job cannot deploy.

The page exposes its build identity as
`<meta name="mcp-aio-build" content="<id>">`, generated from the site sources
by `scripts/build-id.mjs` (`src/build-id.ts`). A site change requires
`node scripts/build-id.mjs --write` in the same commit, and `bun run build`
fails when `src/build-id.ts` is stale.

## How deploy runs today

### Which workflow deploys?

None of the workflows in `.github/workflows/` deployed production before R337.
The repository history and the workflow headers say the same thing:

- `Lighthouse` says: "The site is deployed by Freebuff Sites, not by this
  workflow, so the run on a push measures the deployment that is live at that
  moment."
- `CI` (`Root site`) installs from `bun.lock`, runs `bun run typecheck`, runs
  `bun run build`, checks branding and serves the build locally. It does not
  publish anything.
- `Site images` checks every image in the build; `Site captures` generates the
  five captures and builds the site; `Site version` compares the live page with
  the repository. None calls Freebuff Sites or deploys on a push.
- `console/docs/proof/r300-site-deploy-drift.md` records the same finding:
  production was published by hand with Freebuff Sites, and no Actions workflow
  or Pages deploy existed.

The Freebuff Sites activity for site `3f6b2c1a-9d4e-4b7a-8c21-5e0d9a7b4c63`
(production environment `cac1aa4b-a1eb-4990-b353-196df700a4a1`) contains only
interactive chat deployments: `originApp` is `desktop` or `web`, every entry
carries an `originChatId`, and the request ids are round deploys such as
`r262-deploy-20261219-01`, `r295-production-20261219-fix-01`,
`r300-production-20261219-04`, `r312-transfer-20261219-01`,
`r323-production-20261219-03`, `r326-production-20261219-clean` and
`r331-site-restore-20261219-a2`. No deployment operation came from GitHub
Actions.

### Which secret or token?

There was no Freebuff Sites token in the repository or in Actions. The
credentials the workflows do use are all GitHub or npm credentials:

- `GITHUB_TOKEN` is automatic and, with the workflow permissions,
  `contents: read` for checks; `Distribution` adds `packages: write` on the
  container job to push to ghcr.io using `secrets.GITHUB_TOKEN`.
- `Release` uses `id-token: write` (npm trusted publishing) and only the first
  release path reads `NPM_TOKEN`; `RELEASE_SIGNING_KEY_PEM` signs the release
  manifest. `ci.yml` optionally reads `CONTEXT_COST_LIVE_TOKEN`.
- None of these can call Freebuff Sites. A Freebuff Sites deploy is a
  `POST /api/v1/sites/<siteId>/environments/production/deployments` request
  with a Freebuff bearer token and an idempotency key; the token belongs to the
  signed-in Freebuff account, not to GitHub. The connected chat performs the
  deploy through its Sites tool.

### Why it does not start on every push to `main`

There is no deploy trigger and no deploy credential for the push event. A push
to `main` starts the check workflows, not a deploy. History shows the gap:

| When (UTC, 2026-12-19) | Event | What happened |
| --- | --- | --- |
| `04:39:17Z` to `04:39:20Z` | `r262-deploy-20261219-01` | Manual production deploy; live build served R262. |
| `11:17:42Z` | commit `af450928` (R295) | Pushed to `main`; no deploy workflow started. |
| `11:17:47Z` to `11:18:11Z` | `Site version` run `50480835721` | Completed `success` although the live page was still the R262 build; the only live check was warning-only. |
| `11:17:47Z` to `11:22:53Z` | `Lighthouse` run `50480835746` | Completed `success`; it measured the stale R262 page. |
| `11:17:47Z` to `11:26:01Z` | `CI` run `50480835759` | Completed `success`; `Root site` built the pushed tree locally, not production. |
| `11:39:02Z` to `11:39:05Z` | `r295-production-20261219-fix-01` | Manual fix deploy, about seven hours after the R262 build. |
| `19:23:50Z` | commit `47b2e0a3` (R329) | Pushed to `main`; `Page against the repository` failed at `19:38:01Z` because production served an older build than the sources; it passed only after a later chat restored the site by hand. |
| `19:57:51Z` | `r331-site-restore-20261219-a2` | Manual production restore; live build id `3a5a77bb51c2ecde`. |
| `19:59:04Z` to `19:59:19Z` | `Page against the repository` on `20f4d6cc` (run `50532914749`) | Failed again: live build `3a5a77bb51c2ecde` versus source build `f37d33c8f5967c15`. |

The same pattern repeats for every site-changing round: another chat pushes
`main`, deploys the new build manually with `r...-production-...`, and the
live build id finally matches. Between the push and that manual deploy,
`Page against the repository` is red on an otherwise healthy commit.

### What a human has to do after a push

Until Freebuff Sites can be deployed from the workflow, a human or a chat with
the Sites tool runs the deploy after the push:

1. Start from the pushed commit:

   ```bash
   git pull --rebase origin main
   git rev-parse HEAD
   ```

2. Build and check the site from that commit:

   ```bash
   bun install --frozen-lockfile
   bun run typecheck
   bun run build
   ```

3. In the chat workspace root (not inside the hidden `.work` folder), copy the
   build and write a manifest for this round:

   ```bash
   cp .work/lh/dist/retro_terminal/index.js r300-upload/index.js
   cp -r .work/lh/dist/client r300-upload/client
   cat > r300-deploy.json <<'JSON'
   {
     "entrypoint": "index.js",
     "compatibilityDate": "2026-09-29",
     "modules": [{ "name": "index.js", "type": "esm", "path": "./r300-upload/index.js" }],
     "assetsDirectory": "./r300-upload/client",
     "spa": true
   }
   JSON
   ```

4. Deploy to production with the Sites tool:

   - `action: "deploy"`
   - siteId `3f6b2c1a-9d4e-4b7a-8c21-5e0d9a7b4c63`
   - environment `production`
   - requestId `r300-production-<date>-01` (a new request id for each deploy)
   - manifestPath `r300-deploy.json`

5. Confirm the deploy and the live identity:

   ```bash
   sites: inspect → published: true, deployed_at updated
   node scripts/check-site-build.mjs
   curl -fsS https://mcp-aio.freebuff.site/api/health
   ```

`scripts/check-site-build.mjs` prints the live build id, the live entry asset
and the head commit and exits 0 only when the live build id equals the id
computed from `main`. If the live page has no `mcp-aio-build` meta tag, it
fails as stale.

The first deployment of a site already owned by another chat can be refused
with `site_deployed_from_another_chat`; only use `replaceChat` with the
recorded id when the user explicitly asks this chat's build to replace that
deployment.

## Automated deploy job and the missing permission

R337 adds a `Deploy production site` job to the `Site version` workflow on a
push to `main` (and manual dispatch). The job installs from `bun.lock`, runs
`bun run typecheck`, runs `bun run build`, stages the Worker module and client
assets with a production manifest, and calls `scripts/deploy-site.mjs`. If the
deploy succeeds, the next step runs `node scripts/check-site-build.mjs
--wait-for-live`, which polls until the live build id equals the source build
id and fails if it does not.

That job cannot deploy with the credentials the repository has. GitHub Actions
only has the automatic `GITHUB_TOKEN`, scoped to this GitHub repository with
`contents: read`. The missing permission is **Freebuff Sites production deploy
permission** for site `3f6b2c1a-9d4e-4b7a-8c21-5e0d9a7b4c63` environment
`production`: write access to `/api/v1/sites` using a Freebuff bearer token.
`GITHUB_TOKEN` cannot authenticate to Freebuff Sites, and the repository has
no Freebuff Sites credential. The job stops at `scripts/deploy-site.mjs` and
prints this missing permission in its log. No new secret was added and no
token is requested in chat. Since R338 the job first detects
`secrets.FREEBUFF_SITES_TOKEN` and skips the deploy step when it is absent,
writing the missing permission into the job summary; the strict live comparison
returns by itself once that secret exists (see the R338 section below).

`Page against the repository` now depends on `deploy` (`needs: deploy` with
`if: always()`), so on a push it waits for the deploy job of the same commit
and then runs the single-fetch live comparison. On the daily schedule the
deploy job is skipped and the comparison runs with `--allow-stale`.

## R338: the live comparison distinguishes stale from broken

The first version of the live comparison failed every push to `main`, and no
run could ever turn it green: the deploy job cannot deploy without the
Freebuff Sites credential above, production is published by hand, so the live
build id differs from every new commit by design. A gate that is red for a
state no workflow can fix stops carrying information, so the check now reads
the outcome of its own deploy step:

- `needs.deploy.outputs.deploy_outcome == 'success'` (the credential exists
  and this run deployed): `node scripts/check-site-build.mjs` in the strict
  mode described above, exit 1 on a missing or different build id, because a
  live site that did not pick up the build this run published is a real
  defect.
- anything else (scheduled run, or the deploy step stopped on the missing
  credential, R337): `node scripts/check-site-build.mjs --allow-stale`. It
  makes the same single request, prints the same facts (live build id, live
  entry asset, expected build id, head commit) and exits 0 while adding a line
  that names the manual deploy procedure and this document. The run log still
  shows how far production lags behind `main`.

`--allow-stale` never hides a broken deployment: an unreachable page, a
transport error or a non-200 answer still exits 1. A reachable page is the only
thing the flag accepts, and there it reports two stale shapes: an id that
differs from the checkout, and a page with no `mcp-aio-build` meta tag at all
(a build older than the meta tag, which is as stale as a mismatch gets). After
a manual deploy, run the strict form to confirm that production now serves the
commit you published:

```bash
node scripts/check-site-build.mjs            # must exit 0
```

## R571 live font and CSS verification

`scripts/check-site-build.mjs` now also fetches the three `*-latin-ext.woff2` files and requires HTTP 200, `content-type: font/woff2`, a non-empty body and `@font-face` `unicode-range: U+100-2BA` rules in the inline or linked CSS. A wrong content type or a missing rule fails the check even with `--allow-stale`.

## R573 proof freshness and live build job

`site-version.yml` adds job **Proof freshness and live build** after `deploy`: it fetches full history, runs `console/scripts/check-proof-freshness.mjs` (the newest `R*-` proof must be at/after the newest functional commit, match its round and mention its commit hash) and runs `check-site-build.mjs` strictly after a deploy or with `--allow-stale` when no deploy credential was present. The site check now verifies all `modulepreload` links (HTTP 200, JavaScript content type) and localized `title`/`meta description` on all six languages.


## R574 preload/cache checks and mock-live proof coverage

`scripts/check-site-build.mjs` now checks all `preload` and `modulepreload` links on the six language pages (HTTP 200, matching content type, including every `imagesrcset` candidate of the responsive hero preload), requires hashed `/assets/*` responses to carry `cache-control: immutable` with a long `max-age`, and rejects HTML with a positive `max-age` or `immutable` cache. `console/scripts/check-proof-freshness.mjs` also fails when the newest proof lacks a successful CI result line or a successful deploy result line. `console/tests/r574-site-version-mock-live.test.ts` covers the proof-and-live job against a local mock site, including mismatched build id, 404 language page and wrong `<html lang>`.


## R575 site checks and version consistency

Root site `package.json` now reports `0.1.75`, matching `console/package.json`; `check:facts` reports the `site pkg` line and fails on drift. `check-site-build.mjs` also rejects HTML responses with `s-maxage > 300`, while `responsive-images.mjs` deletes stale width/language outputs before the image check runs. The `Dependency and surface scan` CI job no longer runs the full `verify:generated` site artifact check, so site screenshot or build-id updates cannot fail the security job.

## R576 site version and count consistency

Index fallback meta copy, shell facts, MCP Apps sample status and six-language structured data now match the 399-tool site facts and 8,917 console translation keys. The generated JSON-LD snapshot was rebuilt and the build id refreshed before deploy; live checks verify the new build id, six language pages, assets and headers.

## R577 root audit and absent-version surface refresh

The `Root site` CI job runs `bun run security:audit` (`scripts/root-audit.mjs`, wrapping `bun audit --json`) after `bun install --frozen-lockfile`; root dependencies were updated in `bun.lock` to clear the hono/ws advisories while the product version stays 0.1.75. The new osiris brief mode adds one tool-schema parameter, so the measured prefixes are now 208,807 full / 119,453 ops tokens; README, profile cost, context-cost model, site facts and prefix hashes were refreshed together. Site language counts move to 8,927 keys in six languages and structured data was regenerated.
