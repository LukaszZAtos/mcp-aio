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

import { createLimiter, fetchWithRetry } from './lib/http-retry.mjs'
import { computeSiteBuildId } from './lib/site-build-id.mjs'

const SITE_URL = process.env.SITE_URL || 'https://mcp-aio.freebuff.site/'
const META_NAME = 'mcp-aio-build'
const args = process.argv.slice(2)
const WAIT_FOR_LIVE = args.includes('--wait-for-live')
const ALLOW_STALE = args.includes('--allow-stale')
const WAIT_MS = Number(process.env.SITE_LIVE_WAIT_MS ?? (WAIT_FOR_LIVE ? 300000 : 0))
const POLL_MS = Number(process.env.SITE_LIVE_POLL_MS ?? 5000)
// R612: every live request goes through one limiter and a bounded 429 retry.
// The checks themselves (status, headers, body, content type, build id) stay
// exactly as they were; only a rate-limited answer is asked again.
const numberEnv = (name, fallback) => {
  const value = Number(process.env[name])
  return Number.isFinite(value) && value > 0 ? value : fallback
}
const LIVE_RETRY = {
  timeoutMs: 20000,
  redirect: 'follow',
  headers: { 'cache-control': 'no-cache', pragma: 'no-cache' },
}
const LIVE_RETRY_OPTIONS = {
  onRetry: ({ delay, status, attempt, url }) => {
    console.log(`  HTTP ${status} from ${url}; retry ${attempt} in ${Math.ceil(delay / 1000)} s`)
  },
  maxAttempts: numberEnv('LIVE_RETRY_MAX_ATTEMPTS', 6),
  baseDelayMs: numberEnv('LIVE_RETRY_BASE_DELAY_MS', 2000),
  maxDelayMs: numberEnv('LIVE_RETRY_MAX_DELAY_MS', 30000),
  totalBudgetMs: numberEnv('LIVE_RETRY_TOTAL_BUDGET_MS', 240000),
  maxRetryAfterMs: numberEnv('LIVE_RETRY_MAX_RETRY_AFTER_MS', 120000),
  maxConcurrent: numberEnv('LIVE_RETRY_MAX_CONCURRENT', 2),
}
const liveLimit = createLimiter(LIVE_RETRY_OPTIONS.maxConcurrent)
function liveFetch(url, extra = {}) {
  return fetchWithRetry(url, { ...LIVE_RETRY, ...extra }, { ...LIVE_RETRY_OPTIONS, limit: liveLimit })
}
const LATIN_EXT_FONTS = ['jetbrains-mono-latin-ext.woff2', 'jost-latin-ext.woff2', 'source-serif-4-latin-ext.woff2']
const SITE_LANGS = ['en', 'pl', 'de', 'es', 'fr', 'uk']
const ENGLISH_LEFTOVERS = ['the most complete working environment for an mcp agent', 'one mcp server with', 'console routes', 'translation keys', 'tools in 53 groups']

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

function fontCheckError(message) {
  return { ok: false, error: message }
}

async function checkFontsAndCss(pageUrl, html) {
  // R571: the page must reference the latin-ext font files in CSS rules with
  // unicode-range, and each font must answer with content-type: font/woff2.
  const cssParts = []
  for (const match of html.matchAll(/<style[^>]*>([\s\S]*?)<\/style>/gi)) cssParts.push(match[1])
  const stylesheets = [...html.matchAll(/<link[^>]+rel=["']stylesheet["'][^>]+href=["']([^"']+\.css[^"']*)["']/gi)].map((m) => m[1])
  for (const href of stylesheets) {
    try {
      const cssUrl = new URL(href, pageUrl)
      const response = await liveFetch(cssUrl)
      if (!response.ok) return fontCheckError(`stylesheet ${cssUrl.toString()} answered HTTP ${response.status}`)
      cssParts.push(await response.text())
    } catch (error) {
      return fontCheckError(`could not fetch stylesheet ${href}: ${error instanceof Error ? error.message : String(error)}`)
    }
  }
  const css = cssParts.join('\n') || html
  const cssChecks = []
  for (const font of LATIN_EXT_FONTS) {
    const base = font.replace(/\.woff2$/, '')
    const rule = new RegExp(`@font-face\\{[^}]*${base.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\.woff2[^}]*unicode-range\\s*:[^}]*U\\+100-2BA`, 'i')
    const referenced = new RegExp(`fonts/${base.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\.woff2`, 'i').test(css)
    const hasRule = rule.test(css.replace(/\s+/g, ' '))
    if (!referenced) return fontCheckError(`latin-ext CSS missing reference to ${font}`)
    if (!hasRule) return fontCheckError(`latin-ext CSS missing @font-face unicode-range rule for ${font}`)
    cssChecks.push(font)
  }
  const fontResults = []
  for (const font of LATIN_EXT_FONTS) {
    const fontUrl = new URL(`/fonts/${font}`, pageUrl)
    try {
      const response = await liveFetch(fontUrl)
      const contentType = (response.headers.get('content-type') ?? '').split(';')[0].trim().toLowerCase()
      const bytes = (await response.arrayBuffer()).byteLength
      if (!response.ok) return fontCheckError(`${fontUrl.toString()} answered HTTP ${response.status}`)
      if (contentType !== 'font/woff2') return fontCheckError(`${fontUrl.toString()} content-type is ${contentType || '(missing)'}, expected font/woff2`)
      if (bytes <= 0) return fontCheckError(`${fontUrl.toString()} returned an empty body`)
      fontResults.push({ font, bytes, contentType })
    } catch (error) {
      return fontCheckError(`could not fetch ${fontUrl.toString()}: ${error instanceof Error ? error.message : String(error)}`)
    }
  }
  return { ok: true, cssChecks, fontResults }
}

function metaDescription(html) {
  const tags = [...html.matchAll(/<meta\b[^>]*>/gi)].map((match) => match[0])
  const tag = tags.find((candidate) => /\bname=["']description["']/i.test(candidate))
  if (!tag) return ''
  return tag.match(/\bcontent=["']([^"']*)["']/i)?.[1] ?? ''
}

const JS_CONTENT_TYPES = ['text/javascript', 'application/javascript', 'application/ecmascript', 'text/ecmascript']
const LONG_CACHE_MAX_AGE = 31536000

function parseCacheAge(cacheControl, name) {
  const match = new RegExp(`(?:^|,)\\s*${name}=(\\d+)`, 'i').exec(cacheControl)
  return match ? Number(match[1]) : null
}

function parseMaxAge(cacheControl) {
  return parseCacheAge(cacheControl, 'max-age')
}

function hashedAssetPath(pathname) {
  return /^\/assets\/.*-[A-Za-z0-9_-]{8,}\.[A-Za-z0-9]+$/.test(pathname)
}

function checkAssetCacheHeader(url, cacheControl) {
  const pathname = url.pathname
  const value = cacheControl.toLowerCase()
  if (hashedAssetPath(pathname)) {
    const maxAge = parseMaxAge(value)
    if (!value.includes('immutable') || maxAge === null || maxAge < LONG_CACHE_MAX_AGE) {
      return `hashed asset ${url.toString()} cache-control is ${cacheControl || '(missing)'}, expected immutable with max-age >= ${LONG_CACHE_MAX_AGE}`
    }
    return null
  }
  return null
}

function checkHtmlCacheHeader(url, cacheControl) {
  const value = cacheControl.toLowerCase()
  if (!value) return `page ${url.toString()} has no cache-control header`
  if (value.includes('immutable')) return `HTML page ${url.toString()} must not be immutable cached (${cacheControl})`
  const maxAge = parseMaxAge(value)
  const sharedMaxAge = parseCacheAge(value, 's-maxage')
  if (
    (maxAge !== null && maxAge > 0) ||
    (sharedMaxAge !== null && sharedMaxAge > 300) ||
    (!/(?:no-cache|no-store)/.test(value) && maxAge !== 0)
  ) {
    return `HTML page ${url.toString()} has a long cache-control: ${cacheControl} (expected max-age=0 or no-cache/no-store, s-maxage <= 300)`
  }
  return null
}

function expectedContentType(tag, href) {
  const asValue = (tag.match(/\bas=["']([^"']+)["']/i)?.[1] ?? '').toLowerCase()
  const typeValue = (tag.match(/\btype=["']([^"']+)["']/i)?.[1] ?? '').split(';')[0].trim().toLowerCase()
  const path = new URL(href, 'http://example.invalid').pathname.toLowerCase()
  if (asValue === 'script' || /\.m?js$/.test(path)) return 'javascript'
  if (asValue === 'style' || path.endsWith('.css')) return 'css'
  if (asValue === 'font' || path.endsWith('.woff2')) return 'font'
  if (asValue === 'image' || /\.(?:png|jpe?g|gif|webp|avif|svg|ico)$/.test(path)) return 'image'
  if (typeValue) return typeValue
  return 'any'
}

function contentTypeMatches(expected, contentType) {
  if (expected === 'javascript') return JS_CONTENT_TYPES.includes(contentType)
  if (expected === 'css') return contentType === 'text/css'
  if (expected === 'font') return contentType === 'font/woff2' || (contentType.startsWith('font/') && contentType.length > 5)
  if (expected === 'image') return contentType.startsWith('image/')
  if (expected === 'any') return contentType.length > 0
  return contentType === expected
}

async function fetchPreloadAsset(baseUrl, href, expected, cache) {
  const key = `${expected}|${href}`
  if (cache.has(key)) return cache.get(key)
  const url = new URL(href, baseUrl)
  const result = await (async () => {
    let response
    try {
      response = await liveFetch(url)
    } catch (error) {
      return { ok: false, error: `could not fetch ${expected} asset ${url.toString()}: ${error instanceof Error ? error.message : String(error)}` }
    }
    const contentType = (response.headers.get('content-type') ?? '').split(';')[0].trim().toLowerCase()
    const cacheControl = response.headers.get('cache-control') ?? ''
    const bytes = (await response.arrayBuffer()).byteLength
    if (!response.ok) return { ok: false, error: `${expected} asset ${url.toString()} answered HTTP ${response.status}` }
    if (!contentTypeMatches(expected, contentType)) {
      const wanted = expected === 'javascript' ? 'text/javascript' : expected === 'font' ? 'font/woff2' : expected === 'css' ? 'text/css' : expected
      return { ok: false, error: `${expected} asset ${url.toString()} content-type is ${contentType || '(missing)'}, expected ${wanted}` }
    }
    if (bytes <= 0) return { ok: false, error: `${expected} asset ${url.toString()} returned an empty body` }
    const cacheError = checkAssetCacheHeader(url, cacheControl)
    if (cacheError) return { ok: false, error: cacheError }
    return { ok: true, href, bytes, contentType, cacheControl, expected }
  })()
  cache.set(key, result)
  return result
}

async function checkLanguagePages(baseUrl, expectedLiveBuild) {
  // R572/R573/R574: every localized page must answer 200 with the same build
  // id, matching <html lang>, no long HTML cache, localized title/description,
  // and every preload/modulepreload asset must answer 200 with the right
  // content-type (hashed /assets files require immutable long caching).
  const pages = []
  const preloadFonts = new Map()
  const assetCache = new Map()
  const preloadAssets = new Map()
  let englishTitle = null
  let englishDescription = null
  for (const lang of SITE_LANGS) {
    const pageUrl = new URL(baseUrl.toString())
    pageUrl.searchParams.set('lang', lang)
    let response
    try {
      response = await liveFetch(pageUrl)
    } catch (error) {
      return { ok: false, error: `could not fetch ${pageUrl.toString()}: ${error instanceof Error ? error.message : String(error)}` }
    }
    if (!response.ok) return { ok: false, error: `${pageUrl.toString()} answered HTTP ${response.status}` }
    const pageCacheError = checkHtmlCacheHeader(pageUrl, response.headers.get('cache-control') ?? '')
    if (pageCacheError) return { ok: false, error: pageCacheError }
    const html = await response.text()
    const build = html.match(new RegExp(`<meta\\s+name="${META_NAME}"\\s+content="([^"]+)"`, 'i'))?.[1] ?? '(missing)'
    if (build !== expectedLiveBuild) {
      return { ok: false, error: `language page ${lang} serves build ${build}, expected ${expectedLiveBuild}` }
    }
    const htmlLang = html.match(/<html[^>]*\blang="([^"]+)"/i)?.[1] ?? '(missing)'
    if (htmlLang.toLowerCase() !== lang) {
      return { ok: false, error: `language page ${lang} has <html lang="${htmlLang}">, expected "${lang}"` }
    }
    const title = (html.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1] ?? '').trim()
    const description = metaDescription(html).trim()
    if (!title) return { ok: false, error: `language page ${lang} is missing <title>` }
    if (!description) return { ok: false, error: `language page ${lang} is missing <meta name="description">` }
    if (lang === 'en') {
      englishTitle = title
      englishDescription = description
    } else {
      if (title === englishTitle) return { ok: false, error: `language page ${lang} title is still English: ${title}` }
      if (description === englishDescription) return { ok: false, error: `language page ${lang} meta description is still English` }
      const haystack = `${title}\n${description}`.toLowerCase()
      for (const marker of ENGLISH_LEFTOVERS) {
        if (haystack.includes(marker)) return { ok: false, error: `language page ${lang} has English leftovers in title/description: "${marker}"` }
      }
      if (!/[^\x00-\x7F]/.test(title) && !/[^\x00-\x7F]/.test(description)) {
        return { ok: false, error: `language page ${lang} title and description look untranslated (ASCII only)` }
      }
    }
    const allLinks = [...html.matchAll(/<link\b[^>]*>/gi)].map((match) => match[0])
    const preloadLinks = allLinks.filter((tag) => /rel=["']preload["']/i.test(tag))
    const modulepreloadTags = allLinks.filter((tag) => /rel=["']modulepreload["']/i.test(tag))
    if (modulepreloadTags.length === 0) return { ok: false, error: `language page ${lang} is missing modulepreload links` }
    const preload = preloadLinks.find((tag) => /\.woff2/i.test(tag) || /as=["']font["']/i.test(tag)) ?? ''
    const href = preload.match(/href=["']([^"']*\/fonts\/[^"']+\.woff2[^"']*)["']/i)?.[1] ?? ''
    const asFont = /\bas=["']font["']/i.test(preload)
    const typeOk = /\btype=["']font\/woff2["']/i.test(preload)
    const crossorigin = /\bcrossorigin(?:=["'][^"']*["'])?/i.test(preload)
    if (!preload || !href || !asFont || !typeOk || !crossorigin) {
      return { ok: false, error: `language page ${lang} is missing a preload font link (as="font" type="font/woff2" crossorigin)` }
    }
    for (const tag of preloadLinks) {
      const assetHref = tag.match(/\bhref=["']([^"']+)["']/i)?.[1] ?? ''
      if (!assetHref) {
        const srcset = tag.match(/\bimagesrcset=["']([^"']+)["']/i)?.[1] ?? ''
        const candidates = srcset
          .split(',')
          .map((part) => part.trim().split(/\s+/)[0] ?? '')
          .filter(Boolean)
        if (candidates.length === 0) return { ok: false, error: `language page ${lang} has a preload link without href or imagesrcset` }
        for (const candidate of candidates) {
          const result = await fetchPreloadAsset(baseUrl, candidate, 'image', assetCache)
          if (!result.ok) return { ok: false, error: result.error }
          preloadAssets.set(`image|${candidate}`, result)
        }
        continue
      }
      if (tag === preload) {
        if (!preloadFonts.has(assetHref)) {
          const fontUrl = new URL(assetHref, baseUrl)
          try {
            const fontResponse = await liveFetch(fontUrl)
            const contentType = (fontResponse.headers.get('content-type') ?? '').split(';')[0].trim().toLowerCase()
            const bytes = (await fontResponse.arrayBuffer()).byteLength
            if (!fontResponse.ok) return { ok: false, error: `preload font ${fontUrl.toString()} answered HTTP ${fontResponse.status}` }
            if (contentType !== 'font/woff2') return { ok: false, error: `preload font ${fontUrl.toString()} content-type is ${contentType || '(missing)'}, expected font/woff2` }
            if (bytes <= 0) return { ok: false, error: `preload font ${fontUrl.toString()} returned an empty body` }
            const cacheError = checkAssetCacheHeader(fontUrl, fontResponse.headers.get('cache-control') ?? '')
            if (cacheError) return { ok: false, error: cacheError }
            preloadFonts.set(assetHref, { href: assetHref, bytes })
          } catch (error) {
            return { ok: false, error: `could not fetch preload font ${fontUrl.toString()}: ${error instanceof Error ? error.message : String(error)}` }
          }
        }
        continue
      }
      const expected = expectedContentType(tag, assetHref)
      const result = await fetchPreloadAsset(baseUrl, assetHref, expected, assetCache)
      if (!result.ok) return { ok: false, error: result.error }
      preloadAssets.set(`${expected}|${assetHref}`, result)
    }
    for (const tag of modulepreloadTags) {
      const moduleHref = tag.match(/\bhref=["']([^"']+\.js[^"']*)["']/i)?.[1] ?? ''
      if (!moduleHref) return { ok: false, error: `language page ${lang} has a modulepreload link without a .js href` }
      const result = await fetchPreloadAsset(baseUrl, moduleHref, 'javascript', assetCache)
      if (!result.ok) return { ok: false, error: result.error }
      preloadAssets.set(`javascript|${moduleHref}`, result)
    }
    pages.push({ lang, build, href, title, description })
  }
  return {
    ok: true,
    pages,
    preloadFonts: [...preloadFonts.values()],
    preloadAssets: [...preloadAssets.values()],
    modulePreloads: [...preloadAssets.values()].filter((entry) => entry.expected === 'javascript'),
  }
}

async function fetchLive(url) {
  let response
  try {
    response = await liveFetch(url)
  } catch (error) {
    return {
      error: `could not fetch ${url.toString()}: ${error instanceof Error ? error.message : String(error)}`,
    }
  }
  if (!response.ok) {
    return { error: `${url.toString()} answered HTTP ${response.status}`, status: response.status }
  }
  const html = await response.text()
  const htmlCacheError = checkHtmlCacheHeader(url, response.headers.get('cache-control') ?? '')
  if (htmlCacheError) return { error: htmlCacheError, status: response.status }
  return {
    liveBuild: html.match(new RegExp(`<meta\\s+name="${META_NAME}"\\s+content="([^"]+)"`, 'i'))?.[1] ?? '(missing)',
    liveAsset:
      html.match(/<script[^>]+src="(\/assets\/[^"]+\.js)"/i)?.[1] ??
      html.match(/(\/assets\/index-[^"]+\.js)/i)?.[1] ??
      '(missing)',
    pageUrl: url.toString(),
    html,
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

const { liveBuild, liveAsset, pageUrl, html } = live

console.log(`  live build id:    ${liveBuild}`)
console.log(`  live entry asset: ${liveAsset}`)

// R571: check fonts and latin-ext CSS even when the build id is checked with
// --allow-stale; a broken font response or missing latin-ext rule is a real
// failure, not a stale deployment.
const fontCheck = await checkFontsAndCss(pageUrl, html)
if (!fontCheck.ok) {
  console.error(`site build check: FAIL: ${fontCheck.error}`)
  process.exit(1)
}
for (const font of fontCheck.fontResults) {
  console.log(`  latin-ext font:   ${font.font} HTTP 200 content-type=${font.contentType} ${font.bytes} B unicode-range rule ok`)
}
console.log(`  latin-ext CSS:    ${fontCheck.cssChecks.length} @font-face rules with unicode-range U+100-2BA verified`)

const languageCheck = await checkLanguagePages(new URL(SITE_URL), liveBuild)
if (!languageCheck.ok) {
  console.error(`site build check: FAIL: ${languageCheck.error}`)
  process.exit(1)
}
for (const font of languageCheck.preloadFonts) {
  console.log(`  preload font:     ${font.href} HTTP 200 content-type=font/woff2 ${font.bytes} B`)
}
console.log(`  language pages:   ${languageCheck.pages.map((page) => `${page.lang}=${page.build}`).join(' ')}`)
console.log(`  modulepreloads:   ${languageCheck.modulePreloads.length} JavaScript link(s) HTTP 200 content-type=${languageCheck.modulePreloads[0]?.contentType ?? 'none'} verified`)
console.log(`  preload assets:  ${languageCheck.preloadAssets.length} preload/modulepreload asset link(s) HTTP 200 content-type verified`)
console.log(`  cache headers:   HTML max-age=0/no-cache verified; hashed /assets immutable long max-age verified`)
console.log(`  localized meta:  ${languageCheck.pages.map((page) => `${page.lang}=${page.title.slice(0, 24)}`).join(' | ')}`)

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
