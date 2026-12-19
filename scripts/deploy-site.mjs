/*
  Deploy the built root site to Freebuff Sites production.

  The job builds the site, stages dist/retro_terminal/index.js and dist/client
  with a manifest, then calls this script. When production is deployable this
  is where the upload goes; the next workflow step waits for the live
  <meta name="mcp-aio-build"> id to equal the id computed from this checkout.

  R337: GitHub Actions has only GITHUB_TOKEN, which is scoped to this GitHub
  repository and cannot authenticate to Freebuff Sites. The repository has no
  Freebuff Sites credential, and no new secret is added. The script stops with
  the exact missing permission instead of pretending to deploy.
*/
import { access, readFile } from 'node:fs/promises'

import { computeSiteBuildId } from './lib/site-build-id.mjs'

const SITE_ID = '3f6b2c1a-9d4e-4b7a-8c21-5e0d9a7b4c63'
const ENVIRONMENT = 'production'
const MANIFEST = process.env.SITE_DEPLOY_MANIFEST || ''
const githubToken = process.env.GITHUB_TOKEN || ''

async function built(path) {
  try {
    await access(path)
    return true
  } catch {
    return false
  }
}

const buildId = await computeSiteBuildId('.')
console.log('site deploy')
console.log(`  site:             ${SITE_ID}`)
console.log(`  environment:      ${ENVIRONMENT}`)
console.log(`  source build id:  ${buildId}`)

for (const file of ['dist/retro_terminal/index.js', 'dist/client/index.html']) {
  if (!(await built(file))) {
    console.error(`site deploy: FAIL: built output ${file} is missing; run bun run build first.`)
    process.exit(1)
  }
}

if (MANIFEST) {
  let manifest
  try {
    manifest = JSON.parse(await readFile(MANIFEST, 'utf8'))
  } catch (error) {
    console.error(`site deploy: FAIL: could not read manifest ${MANIFEST}: ${error instanceof Error ? error.message : String(error)}`)
    process.exit(1)
  }
  console.log(`  manifest:         ${MANIFEST}`)
  console.log(`  module:           ${manifest.modules?.[0]?.path ?? '(missing)'}`)
  console.log(`  assets:           ${manifest.assetsDirectory ?? '(missing)'}`)
}

if (!githubToken) {
  console.error('site deploy: BLOCKED: no credential is available to this job.')
  console.error(
    `site deploy: missing permission: Freebuff Sites production deploy permission for site ${SITE_ID} ` +
      `environment ${ENVIRONMENT} (write access to /api/v1/sites with a Freebuff bearer token).`,
  )
  console.error('site deploy: no deploy was attempted and no new secret was added. Stop here.')
  process.exit(1)
}

console.error(
  'site deploy: BLOCKED: the only credential available to GitHub Actions is GITHUB_TOKEN, ' +
    'scoped to this GitHub repository (contents: read).',
)
console.error(
  `site deploy: missing permission: Freebuff Sites production deploy permission for site ${SITE_ID} ` +
    `environment ${ENVIRONMENT} (write access to /api/v1/sites with a Freebuff bearer token).`,
)
console.error('site deploy: GITHUB_TOKEN cannot authenticate to Freebuff Sites; no deploy was attempted and no new secret was added. Stop here.')
process.exit(1)
