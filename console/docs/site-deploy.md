# Site deploy (manual)

Production at <https://mcp-aio.freebuff.site/> is deployed by hand with
Freebuff Sites. No GitHub Actions workflow publishes it: `Site images` builds
and checks images, `Lighthouse` measures the live page, and `Site version`
fails when the live page's build identity does not match `main`.
`Site version` runs after every push, so a forgotten deploy shows up as a failed
check.

The page exposes its build identity as
`<meta name="mcp-aio-build" content="<id>">`, generated from the site sources
by `scripts/build-id.mjs` (`src/build-id.ts`). A site change requires
`node scripts/build-id.mjs --write` in the same commit, and `bun run build`
fails when `src/build-id.ts` is stale.

## Exact step after a push to `main`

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
