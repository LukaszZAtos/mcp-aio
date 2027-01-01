/**
 * R604: public site performance gate and loading changes.
 *
 * Checks that the Lighthouse budget keeps the existing category thresholds and
 * adds explicit metric limits on desktop and mobile, that the CI workflow runs
 * both budgets on the six canonical language URLs (desktop also covers the 404), and that the loading
 * changes stay in place: responsive hero loading, the second font preload,
 * swap fonts and lazy sections that load only when approached.
 *
 * Run from console/:
 *   npx tsx tests/r604-performance.test.ts
 */
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const consoleRoot = join(dirname(fileURLToPath(import.meta.url)), '..')
const repoRoot = join(consoleRoot, '..')
const read = (path: string) => readFileSync(join(repoRoot, path), 'utf8')

// The site's canonical language URLs are `/?lang=xx`; the `/xx/` addresses are
// aliases whose canonical points there, so Lighthouse audits the canonical form.
const URLS = [
  'https://mcp-aio.freebuff.site/',
  'https://mcp-aio.freebuff.site/?lang=pl',
  'https://mcp-aio.freebuff.site/?lang=de',
  'https://mcp-aio.freebuff.site/?lang=es',
  'https://mcp-aio.freebuff.site/?lang=fr',
  'https://mcp-aio.freebuff.site/?lang=uk',
  'https://mcp-aio.freebuff.site/no-such-page',
]
const MOBILE_URLS = URLS.filter((url) => !url.endsWith('/no-such-page'))

const desktop = JSON.parse(read('lighthouserc.json'))
const mobile = JSON.parse(read('lighthouserc.mobile.json'))

// 1. Both budgets audit the six canonical pages (desktop also the 404) and keep
//    the original category thresholds unchanged.
for (const [name, config, urls, runs] of [
  ['desktop', desktop, URLS, 3],
  ['mobile', mobile, MOBILE_URLS, 5],
] as const) {
  assert.deepEqual(config.ci.collect.url, urls, `${name}: audits the canonical pages`)
  assert.equal(config.ci.collect.numberOfRuns, runs, `${name}: uses the configured median run count`)
  assert.equal(config.ci.assert.aggregationMethod, 'median', `${name}: asserts the median`)
  assert.deepEqual(config.ci.assert.assertions['categories:performance'], ['error', { minScore: 0.95 }], `${name}: keeps Performance 95`)
  assert.deepEqual(config.ci.assert.assertions['categories:accessibility'], ['error', { minScore: 1 }], `${name}: keeps Accessibility 100`)
  assert.deepEqual(config.ci.assert.assertions['categories:best-practices'], ['error', { minScore: 1 }], `${name}: keeps Best practices 100`)
  assert.deepEqual(config.ci.assert.assertions['categories:seo'], ['error', { minScore: 1 }], `${name}: keeps SEO 100`)
}
assert.equal(desktop.ci.collect.settings.preset, 'desktop', 'desktop budget keeps the desktop preset')
assert.equal(mobile.ci.collect.settings.preset, undefined, 'mobile budget uses Lighthouse mobile emulation')

// 2. Metric budgets: explicit LCP, CLS, TBT (lab INP proxy), TTFB and weight.
const metrics = ['largest-contentful-paint', 'cumulative-layout-shift', 'total-blocking-time', 'server-response-time', 'total-byte-weight']
for (const metric of metrics) {
  assert.equal(desktop.ci.assert.assertions[metric]?.[0], 'error', `desktop budget asserts ${metric}`)
  assert.equal(mobile.ci.assert.assertions[metric]?.[0], 'error', `mobile budget asserts ${metric}`)
  assert.ok(desktop.ci.assert.assertions[metric][1].maxNumericValue > 0, `desktop ${metric} has a limit`)
  assert.ok(mobile.ci.assert.assertions[metric][1].maxNumericValue > 0, `mobile ${metric} has a limit`)
}
assert.ok(
  desktop.ci.assert.assertions['largest-contentful-paint'][1].maxNumericValue <=
    mobile.ci.assert.assertions['largest-contentful-paint'][1].maxNumericValue,
  'desktop LCP budget is at least as strict as mobile',
)

// 3. CI runs both budgets; the desktop job is unchanged and mobile follows it.
const workflow = read('.github/workflows/lighthouse.yml')
assert.ok(workflow.includes('configPath: ./lighthouserc.json'), 'workflow runs the desktop budget')
assert.ok(workflow.includes('configPath: ./lighthouserc.mobile.json'), 'workflow runs the mobile budget')
assert.match(workflow, /lighthouse-mobile:\n\s+name: Scores against the mobile budget\n\s+needs: lighthouse/, 'mobile budget runs after desktop on the same live host')

// 4. Loading changes with their expected shape.
const index = read('index.html')
const heroPreload = index.match(/<link\b[^>]*\bid="hero-preload"[^>]*>/i)?.[0] ?? ''
assert.ok(heroPreload, 'index.html has the hero preload')
assert.match(heroPreload, /\bmedia="\(min-width: 1024px\)"/, 'hero preload is desktop only')
assert.match(index, /<link rel="preload" href="\/fonts\/jost-latin\.woff2" as="font" type="font\/woff2" crossorigin \/>/, 'Jost stays preloaded')
assert.match(index, /<link rel="preload" href="\/fonts\/source-serif-4-latin\.woff2" as="font" type="font\/woff2" crossorigin media="\(min-width: 1024px\)" \/>/, 'Source Serif is preloaded for desktop hero text without competing with phone startup')
// The phone keeps a start path measured at ~2.5 s LCP on Slow 4G; the budget
// guards the same 99-capable design with a tight regression margin.
assert.ok(mobile.ci.assert.assertions['largest-contentful-paint'][1].maxNumericValue <= 2600, 'mobile LCP budget stays tight')

const styles = read('src/styles.css')
const faces = [...styles.matchAll(/@font-face\s*\{[^}]*\}/g)].map((match) => match[0])
const fontFaces = faces.filter((face) => /src:\s*url\('\/fonts\//.test(face))
assert.equal(fontFaces.length, 6, 'six self-hosted font faces')
for (const face of fontFaces) assert.match(face, /font-display:\s*swap;/, 'every remote font uses font-display: swap')

const shot = read('src/components/Shot.tsx')
assert.match(shot, /window\.matchMedia\('\(min-width: 1024px\)'\)\.matches/, 'Shot checks the desktop breakpoint')
assert.match(shot, /loading=\{eagerLoad \? 'eager' : 'lazy'\}/, 'hero is lazy on a narrow screen')
assert.match(shot, /fetchPriority=\{eagerLoad \? 'high' : 'low'\}/, 'eager hero gets high priority; the narrow-screen hero yields to the text and fonts')

const deferred = read('src/components/Deferred.tsx')
assert.ok(!deferred.includes("addEventListener('scroll', reveal"), 'first scroll no longer mounts every lazy section')
assert.ok(deferred.includes("addEventListener('hashchange', revealHash"), 'anchor jumps load their target section')
assert.ok(deferred.includes("rootMargin: '800px 0px'"), 'sections still load ahead of the viewport')

const footer = read('src/components/DeferredFooter.tsx')
assert.ok(!footer.includes("addEventListener('scroll', reveal"), 'first scroll no longer loads the footer early')
assert.ok(footer.includes("rootMargin: '800px 0px'"), 'footer still loads near the bottom')

// 5. The 404 page paints from the small shell copy, not the big lazy chunk.
const footerSection = read('src/sections/Footer.tsx')
assert.ok(footerSection.includes('t.footer'), 'Footer reads the shell copy')
assert.ok(!footerSection.includes('useLazyCopy'), 'Footer does not load the big lazy chunk')
const notFound = read('src/pages/NotFound.tsx')
assert.ok(notFound.includes('useI18n'), 'NotFound reads the shell copy')
assert.ok(notFound.includes('t.notFound'), 'NotFound uses the shell notFound copy')
assert.ok(!notFound.includes('useLazyCopy'), 'NotFound does not load the big lazy chunk')
for (const lang of ['en', 'pl', 'de', 'es', 'fr', 'uk']) {
  const shell = read(`src/i18n/shell/${lang}.ts`)
  assert.ok(shell.includes('notFound: {'), `${lang} shell carries the 404 copy`)
  assert.ok(shell.includes('footer: {'), `${lang} shell carries the footer copy`)
  const base = read(`src/i18n/${lang}.ts`)
  assert.ok(!base.includes('\n  footer: {'), `${lang} base copy reuses the shell footer copy`)
  assert.ok(!base.includes('\n  notFound: {'), `${lang} base copy reuses the shell 404 copy`)
}

// 6. Console panel, API route and real data file.
const reportSource = read('console/src/server/r604-performance.data.ts')
assert.ok(reportSource.includes('export const PERFORMANCE_AUDIT_DATA'), 'measurement data is exported from a server-side module')
assert.match(reportSource, /"?liveUrl"?:\s*['"]https:\/\/mcp-aio\.freebuff\.site['"]/, 'data names the live host')
assert.ok(/"?ok"?:\s*true/.test(reportSource), 'data carries the ok envelope for the API')
assert.ok(/"?beforeBuildId"?:\s*['"][0-9a-f]{16}['"]/.test(reportSource), 'data records the before build id')
assert.ok(/"?afterBuildId"?:\s*['"][0-9a-f]{16}['"]/.test(reportSource), 'data records the after build id')
for (const lang of ['en', 'pl', 'de', 'es', 'fr', 'uk']) {
  assert.ok(reportSource.includes(`"lang": "${lang}"`), `data has a ${lang} page row`)
}
assert.match(reportSource, /"ciRuns":\s*\{\s*"before":\s*53120415354,\s*"after":\s*53131474305\s*\}/, 'data records the Lighthouse run ids')
const route = read('console/src/server/routes/r604-routes.ts')
assert.ok(route.includes("app.get('/api/performance/audit', requireScope('traces:read')"), 'route is read-only and scoped to traces:read')
assert.ok(route.includes("from '../r604-performance.data.js'"), 'route reads the server-side data module')
const core = read('console/server-core.ts')
assert.ok(core.includes("import('./src/server/routes/r604-routes.js')"), 'server registers the performance route')
const view = read('console/src/views/QualityView.tsx')
assert.ok(view.includes("import { PerformanceChartsPanel } from '../components/PerformanceChartsPanel'"), 'Quality view imports the charts panel')
assert.ok(view.includes('<PerformanceChartsPanel />'), 'Quality view mounts the charts panel')
const panel = read('console/src/components/PerformanceChartsPanel.tsx')
assert.ok(panel.includes('data-r604-performance'), 'panel has a stable test selector')
assert.ok(panel.includes("'/api/performance/audit'"), 'panel reads the live data endpoint')
assert.ok(panel.includes('data.pages.map'), 'panel renders all stored pages')
assert.ok(panel.includes('<svg'), 'panel draws SVG charts')
assert.ok(panel.includes("'r604.metric.lcp'") && panel.includes("'r604.metric.cls'") && panel.includes("'r604.metric.inp'") && panel.includes("'r604.metric.ttfb'"), 'panel labels all four Core Web Vital metrics through i18n')
for (const key of ['r604.device.mobile', 'r604.device.desktop', 'r604.legend.before', 'r604.legend.after', 'r604.breakdown.title', 'r604.lighthouse.title']) {
  assert.ok(panel.includes(key), `panel uses ${key}`)
}
const baseKeys = JSON.parse(read('console/scripts/i18n-base.json')).filter((entry: { key: string }) => entry.key.startsWith('r604.'))
assert.equal(baseKeys.length, 30, 'all 30 R604 keys are in the i18n base')
for (const lang of ['de', 'es', 'fr', 'uk']) {
  const part = JSON.parse(read(`console/scripts/i18n-${lang}/part-r604-performance.json`))
  assert.equal(Object.keys(part).length, 30, `${lang} has all R604 translations`)
  for (const entry of baseKeys) assert.ok(part[entry.key]?.trim(), `${lang} translates ${entry.key}`)
}
for (const lang of ['en', 'pl', 'de', 'es', 'fr', 'uk']) {
  const locale = read(`console/src/lib/locales/${lang}.ts`)
  assert.ok(locale.includes("'r604.title':"), `${lang} locale has the R604 title`)
}

console.log('PASS r604 performance budget and loading tests')
