/*
  Checks that production serves the site built from the current main tree.

  By default it makes ONE HTTP request to the live page (no browser, no build)
  and reads <meta name="mcp-aio-build">, then compares it with the id computed
  from the checked-out repository and prints both values, the live entry asset
  and the head commit. A missing meta tag or a different id exits 1.

  With --wait-for-live it polls the live page until the id matches or the
  timeout (SITE_LIVE_WAIT_MS, default 300000 ms) expires, then applies the same
  strict pass/fail rules. The deploy job uses this after a deploy. The drift
  check keeps the default single fetch.

  node scripts/check-site-build.mjs
  node scripts/check-site-build.mjs --expected <id>     test override
  node scripts/check-site-build.mjs --wait-for-live     poll after a deploy
  node scripts/check-site-build.mjs --allow-stale       report a mismatch, do not fail

  --allow-stale is for the scheduled check (and for any run in which the deploy
  job did NOT run because CI has no Freebuff Sites credential, see R337 and
  console/docs/site-deploy.md): production is published manually, so a stale
  live build is expected there and must be reported, not turned into a red run
  nobody can fix from CI. It still fails on an unreachable page or a non-200
  answer, so a broken deployment cannot hide behind the flag.

  SITE_URL overrides https://mcp-aio.freebuff.site/ (used for local checks).
*/
import { execFileSync } from 'node:child_process'

import { computeSiteBuildId } from './lib/site-build-id.mjs'

const SITE_URL = process.env.SITE_URL || 'https://mcp-aio.freebuff.site/'
const META_NAME = 'mcp-aio-build'
const args = process.argv.slice(2)
const WAIT_FOR_LIVE = args.includes('--wait-for-live')
const ALLOW_STALE = args.includes('--allow-stale')
const WAIT_MS = Number(process.env.SITE_LIVE_WAIT_MS ?? (WAIT_FOR_LIVE ? 300000 : 0))
const POLL_MS = Number(process.env.SITE_LIVE_POLL_MS ?? 5000)

function expectedOverride() {
  const index = args.indexOf('--expected')
  if (index >= 0) return args[index + 1] ?? ''
  const inline = args.find((arg) => arg.startsWith('--expected='))
  if (inline) return inline.slice('--expected='.length)
  return process.env.SITE_EXPECTED_BUILD_ID ?? null
}

function headCommit() {
  if (process.env.GITHUB_SHA) return process.env.GITHUB_SHA
  try {
    return execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim()
  } catch {
    return 'unknown'
  }
}

function fetchUrl(raw) {
  const url = new URL(raw)
  if (!url.search) url.searchParams.set('site-build-check', '1')
  return url
}

async function fetchLive(url) {
  let response
  try {
    response = await fetch(url, {
      redirect: 'follow',
      headers: { 'cache-control': 'no-cache', pragma: 'no-cache' },
      signal: AbortSignal.timeout(20000),
    })
  } catch (error) {
    return {
      error: `could not fetch ${url.toString()}: ${error instanceof Error ? error.message : String(error)}`,
    }
  }
  if (!response.ok) {
    return { error: `${url.toString()} answered HTTP ${response.status}` }
  }
  const html = await response.text()
  return {
    liveBuild: html.match(new RegExp(`<meta\\s+name="${META_NAME}"\\s+content="([^"]+)"`, 'i'))?.[1] ?? '(missing)',
    liveAsset:
      html.match(/<script[^>]+src="(\/assets\/[^"]+\.js)"/i)?.[1] ??
      html.match(/(\/assets\/index-[^"]+\.js)/i)?.[1] ??
      '(missing)',
  }
}

const expected = expectedOverride() || (await computeSiteBuildId('.'))
const commit = headCommit()
const url = fetchUrl(SITE_URL)

console.log('site build check')
console.log(`  live URL:         ${url.toString()}`)
console.log(`  head commit:      ${commit}`)
console.log(`  expected build:   ${expected}`)

const started = Date.now()
const deadline = started + (WAIT_FOR_LIVE ? Math.max(0, WAIT_MS) : 0)
const pollMs = Math.max(1, Number.isFinite(POLL_MS) ? POLL_MS : 5000)
let attempt = 0
let live

for (;;) {
  attempt += 1
  live = await fetchLive(url)
  if (WAIT_FOR_LIVE) {
    if (live.error) {
      console.log(`  attempt ${attempt}: ${live.error}`)
    } else {
      console.log(`  attempt ${attempt}: live build id ${live.liveBuild} (asset ${live.liveAsset})`)
    }
  }
  if (live.error) {
    if (!WAIT_FOR_LIVE || Date.now() >= deadline) {
      console.error(`site build check: FAIL: ${live.error}`)
      process.exit(1)
    }
  } else if (!WAIT_FOR_LIVE || live.liveBuild === expected || Date.now() >= deadline) {
    break
  }
  await new Promise((resolve) => setTimeout(resolve, Math.min(pollMs, Math.max(1, deadline - Date.now()))))
}

const { liveBuild, liveAsset } = live

console.log(`  live build id:    ${liveBuild}`)
console.log(`  live entry asset: ${liveAsset}`)

// A mismatch is the signal this check exists for. With --allow-stale it is
// reported with the same facts and the exact manual step, but it does not fail
// the run: no credential means no workflow can deploy production (R337).
const staleNotice = (reason) => {
  console.error(`site build check: ${ALLOW_STALE ? 'STALE' : 'FAIL'}: ${reason}`)
  if (!ALLOW_STALE) process.exit(1)
  console.error(
    '  production is deployed manually with Freebuff Sites (console/docs/site-deploy.md); ' +
      'the workflow has no Freebuff Sites credential, so --allow-stale reports this instead of failing.',
  )
}

if (liveBuild === '(missing)') {
  staleNotice(
    `live page does not expose <meta name="${META_NAME}">; ` +
      `production is stale (expected build ${expected}, head ${commit}, live asset ${liveAsset}).`,
  )
  process.exit(0)
}

if (liveBuild !== expected) {
  staleNotice(
    `live build ${liveBuild} does not match main build ${expected} ` +
      `(head ${commit}, live asset ${liveAsset}). Deploy main to production.`,
  )
  process.exit(0)
}

console.log(`site build check: PASS: live build ${liveBuild} matches main (${commit}, asset ${liveAsset})`)
