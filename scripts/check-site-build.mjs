/*
  Checks that production serves the site built from the current main tree.

  It makes ONE HTTP request to the live page (no browser, no build) and reads
  <meta name="mcp-aio-build">, then compares it with the id computed from the
  checked-out repository and prints both values, the live entry asset and the
  head commit. A missing meta tag or a different id exits 1.

  node scripts/check-site-build.mjs
  node scripts/check-site-build.mjs --expected <id>     test override

  SITE_URL overrides https://mcp-aio.freebuff.site/ (used for local checks).
*/
import { execFileSync } from 'node:child_process'

import { computeSiteBuildId } from './lib/site-build-id.mjs'

const SITE_URL = process.env.SITE_URL || 'https://mcp-aio.freebuff.site/'
const META_NAME = 'mcp-aio-build'

function expectedOverride() {
  const args = process.argv.slice(2)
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

const expected = expectedOverride() || (await computeSiteBuildId('.'))
const commit = headCommit()
const url = fetchUrl(SITE_URL)

console.log('site build check')
console.log(`  live URL:         ${url.toString()}`)
console.log(`  head commit:      ${commit}`)
console.log(`  expected build:   ${expected}`)

let response
try {
  response = await fetch(url, {
    redirect: 'follow',
    headers: { 'cache-control': 'no-cache', pragma: 'no-cache' },
    signal: AbortSignal.timeout(20000),
  })
} catch (error) {
  console.error(`site build check: FAIL: could not fetch ${url.toString()}: ${error instanceof Error ? error.message : String(error)}`)
  process.exit(1)
}

if (!response.ok) {
  console.error(`site build check: FAIL: ${url.toString()} answered HTTP ${response.status}`)
  process.exit(1)
}

const html = await response.text()
const liveBuild = html.match(new RegExp(`<meta\\s+name="${META_NAME}"\\s+content="([^"]+)"`, 'i'))?.[1] ?? '(missing)'
const liveAsset = html.match(/<script[^>]+src="(\/assets\/[^"]+\.js)"/i)?.[1] ?? html.match(/(\/assets\/index-[^"]+\.js)/i)?.[1] ?? '(missing)'

console.log(`  live build id:    ${liveBuild}`)
console.log(`  live entry asset: ${liveAsset}`)

if (liveBuild === '(missing)') {
  console.error(
    `site build check: FAIL: live page does not expose <meta name="${META_NAME}">; ` +
      `production is stale (expected build ${expected}, head ${commit}, live asset ${liveAsset}).`,
  )
  process.exit(1)
}

if (liveBuild !== expected) {
  console.error(
    `site build check: FAIL: live build ${liveBuild} does not match main build ${expected} ` +
      `(head ${commit}, live asset ${liveAsset}). Deploy main to production.`,
  )
  process.exit(1)
}

console.log(`site build check: PASS: live build ${liveBuild} matches main (${commit}, asset ${liveAsset})`)
