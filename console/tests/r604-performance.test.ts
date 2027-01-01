/**
 * R604: public site performance gate and loading changes.
 *
 * Checks that the Lighthouse budget keeps the existing category thresholds and
 * adds explicit metric limits on desktop and mobile, that the CI workflow runs
 * both budgets on the six canonical language URLs and the 404, and that the loading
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

const desktop = JSON.parse(read('lighthouserc.json'))
const mobile = JSON.parse(read('lighthouserc.mobile.json'))

// 1. Both budgets audit the six canonical pages and the 404, three runs each,
//    and keep the original category thresholds unchanged.
for (const [name, config] of [['desktop', desktop], ['mobile', mobile]] as const) {
  assert.deepEqual(config.ci.collect.url, URLS, `${name}: audits six pages and the 404`)
  assert.equal(config.ci.collect.numberOfRuns, 3, `${name}: uses the median of three runs`)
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
assert.match(index, /<link rel="preload" href="\/fonts\/source-serif-4-latin\.woff2" as="font" type="font\/woff2" crossorigin \/>/, 'Source Serif is preloaded for the hero text')

const styles = read('src/styles.css')
const faces = [...styles.matchAll(/@font-face\s*\{[^}]*\}/g)].map((match) => match[0])
const fontFaces = faces.filter((face) => /src:\s*url\('\/fonts\//.test(face))
assert.equal(fontFaces.length, 6, 'six self-hosted font faces')
for (const face of fontFaces) assert.match(face, /font-display:\s*swap;/, 'every remote font uses font-display: swap')

const shot = read('src/components/Shot.tsx')
assert.match(shot, /window\.matchMedia\('\(min-width: 1024px\)'\)\.matches/, 'Shot checks the desktop breakpoint')
assert.match(shot, /loading=\{eagerLoad \? 'eager' : 'lazy'\}/, 'hero is lazy on a narrow screen')
assert.match(shot, /fetchPriority=\{eagerLoad \? 'high' : undefined\}/, 'only the eager hero gets high fetch priority')

const deferred = read('src/components/Deferred.tsx')
assert.ok(!deferred.includes("addEventListener('scroll', reveal"), 'first scroll no longer mounts every lazy section')
assert.ok(deferred.includes("addEventListener('hashchange', revealHash"), 'anchor jumps load their target section')
assert.ok(deferred.includes("rootMargin: '800px 0px'"), 'sections still load ahead of the viewport')

const footer = read('src/components/DeferredFooter.tsx')
assert.ok(!footer.includes("addEventListener('scroll', reveal"), 'first scroll no longer loads the footer early')
assert.ok(footer.includes("rootMargin: '800px 0px'"), 'footer still loads near the bottom')

console.log('PASS r604 performance budget and loading tests')
