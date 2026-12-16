/*
  The size gate. Reads the build and fails when the initial page gets heavier
  than the budget allows, so weight cannot creep back in without a red job.

  - English (HTML + inline CSS + main JS, without translation or on-demand chunks): 120 kB gzip
  - German (English + the dynamic de-*.js chunk): 155 kB gzip
  - Spanish (English + the dynamic es-*.js chunk): 155 kB gzip
  - French (English + the dynamic fr-*.js chunk): 155 kB gzip
  - Ukrainian (English + the dynamic uk-*.js chunk): 155 kB gzip
  - Polish (English + the dynamic pl-*.js chunk): 155 kB gzip
  - initial main JavaScript (all statically imported JS): 100 kB gzip
  - the catalogue search chunk (CatalogSearchPanel-*.js): 45 kB gzip
  - the pricing section chunk (Pricing-*.js): 20 kB gzip
  - every image file: 250 kB
  - page images (hero + og image, everything outside the lazy gallery): 1.2 MB
  - gallery images (48 checksummed WebP steps loaded only in #console): 1.8 MB

  Chunks created by `import()` for a below-the-fold section (McpApps, Connect)
  and the click-only catalogue search panel are not in the initial page. They
  are printed separately as on-demand chunks. Locale chunks are also dynamic
  on the page, but each one is charged to its own language page because
  choosing that language is the page's payload.

  Run by `bun run build` and by the Lighthouse job.
*/
import { readFile, readdir, stat } from 'node:fs/promises'
import { join } from 'node:path'
import { gzipSync } from 'node:zlib'

const DIST = 'dist/client'
const EN_KB = 120
const LANG_KB = 155
const MAIN_KB = 100
const CATALOG_KB = 45
const PRICING_KB = 20
const IMAGE_KB = 250
const IMAGES_KB = 1200
const GALLERY_KB = 1800
const CONSOLE_KB = 12

const gz = async (path) => gzipSync(await readFile(path), { level: 9 }).length
const kb = (bytes) => Math.round((bytes / 1024) * 10) / 10

const htmlText = await readFile(join(DIST, 'index.html'), 'utf8')
const html = ['index.html', await gz(join(DIST, 'index.html'))]
const assets = []
for (const name of (await readdir(join(DIST, 'assets'))).sort()) {
  if (/\.(js|css)$/.test(name)) assets.push([`assets/${name}`, await gz(join(DIST, `assets/${name}`))])
}

const LOCALES = [
  { code: 'de', label: 'DE' },
  { code: 'es', label: 'ES' },
  { code: 'fr', label: 'FR' },
  { code: 'uk', label: 'UK' },
  { code: 'pl', label: 'PL' },
]
const matchChunk = (name, code) => name.startsWith(`assets/${code}-`) && name.endsWith('.js')
const localeChunks = Object.fromEntries(LOCALES.map(({ code }) => [code, assets.filter(([name]) => matchChunk(name, code))]))

/* Follow static imports from the entry script in index.html. */
const entryMatch = htmlText.match(/<script[^>]+src="\/assets\/([^"]+\.js)"/)
if (!entryMatch) throw new Error('check-budget: cannot find the entry script in dist/client/index.html')
const entry = entryMatch[1]
const initialJs = new Set([entry])
const queue = [entry]
while (queue.length) {
  const name = queue.pop()
  const code = await readFile(join(DIST, 'assets', name), 'utf8')
  for (const match of code.matchAll(/\b(?:from|import)\s*["']\.\/([^"']+\.js)["']/g)) {
    const dep = match[1]
    if (initialJs.has(dep)) continue
    initialJs.add(dep)
    queue.push(dep)
  }
}

const isLocale = (name) => LOCALES.some(({ code }) => matchChunk(name, code))
const isJs = (name) => name.endsWith('.js')
const initial = assets.filter(([name]) => initialJs.has(name.replace(/^assets\//, '')))
const onDemand = assets.filter(([name]) => isJs(name) && !initialJs.has(name.replace(/^assets\//, '')) && !isLocale(name))
const shared = initial
const mainJsBytes = initial.filter(([name]) => isJs(name)).reduce((sum, [, size]) => sum + size, 0)
const catalogChunks = onDemand.filter(([name]) => /\/CatalogSearchPanel-[^/]+\.js$/.test(name))
const pricingChunks = onDemand.filter(([name]) => /\/Pricing-[^/]+\.js$/.test(name))
const consoleChunks = onDemand.filter(([name]) => /\/Console-[^/]+\.js$/.test(name))

const enBytes = [html, ...shared].reduce((sum, [, size]) => sum + size, 0)
const localeBytes = Object.fromEntries(
  LOCALES.map(({ code }) => [code, enBytes + localeChunks[code].reduce((sum, [, size]) => sum + size, 0)]),
)

const images = []
const walk = async (dir) => {
  for (const name of await readdir(dir, { withFileTypes: true })) {
    const path = join(dir, name.name)
    if (name.isDirectory()) await walk(path)
    else if (/\.(png|webp|jpe?g|avif|svg)$/.test(name.name)) images.push([path.replace(`${DIST}/`, ''), (await stat(path)).size])
  }
}
await walk(join(DIST, 'images')).catch(() => {})
const og = await stat(join(DIST, 'og-image.png')).catch(() => null)
if (og) images.push(['og-image.png', og.size])

const imageBytes = images.reduce((sum, [, size]) => sum + size, 0)

console.log(`check-budget: ${html[0]} ${kb(html[1])} kB gzip`)
for (const [name, size] of shared) console.log(`check-budget: ${name} ${kb(size)} kB gzip (EN)`)
for (const [name, size] of onDemand) {
  const kind = /\/CatalogSearchPanel-[^/]+\.js$/.test(name)
    ? 'catalogue chunk'
    : /\/Pricing-[^/]+\.js$/.test(name)
      ? 'pricing chunk'
      : 'on-demand, not initial'
  console.log(`check-budget: ${name} ${kb(size)} kB gzip (${kind})`)
}
console.log(`check-budget: main JS ${kb(mainJsBytes)} kB gzip of ${MAIN_KB} kB`)
for (const { code, label } of LOCALES) {
  for (const [name, size] of localeChunks[code]) console.log(`check-budget: ${name} ${kb(size)} kB gzip (${label} chunk)`)
}
console.log(`check-budget: EN page ${kb(enBytes)} kB gzip of ${EN_KB} kB`)
for (const { code, label } of LOCALES) {
  const bytes = localeBytes[code]
  console.log(`check-budget: ${label} page ${kb(bytes)} kB gzip of ${LANG_KB} kB (EN + ${kb(bytes - enBytes)} kB)`)
}
const galleryImages = images.filter(([name]) => name.startsWith('images/gallery/'))
const pageImages = images.filter(([name]) => !name.startsWith('images/gallery/'))
const pageImageBytes = pageImages.reduce((sum, [, size]) => sum + size, 0)
const galleryImageBytes = galleryImages.reduce((sum, [, size]) => sum + size, 0)
for (const [name, size] of images.sort((a, b) => b[1] - a[1]).slice(0, 4)) console.log(`check-budget: ${name} ${kb(size)} kB`)
console.log(`check-budget: ${pageImages.length} page images, ${kb(pageImageBytes)} kB of ${IMAGES_KB} kB`)
console.log(`check-budget: ${galleryImages.length} lazy gallery images, ${kb(galleryImageBytes)} kB of ${GALLERY_KB} kB`)
console.log(`check-budget: ${images.length} images total, ${kb(pageImageBytes + galleryImageBytes)} kB (gallery is not on the initial page)`)

const problems = []
if (mainJsBytes > MAIN_KB * 1024) problems.push(`main JS is ${kb(mainJsBytes)} kB gzip, over ${MAIN_KB} kB`)
if (catalogChunks.length !== 1) problems.push(`expected one CatalogSearchPanel-*.js chunk, found ${catalogChunks.length}`)
for (const [name, size] of catalogChunks) {
  if (size > CATALOG_KB * 1024) problems.push(`${name} is ${kb(size)} kB gzip, over ${CATALOG_KB} kB`)
}
if (pricingChunks.length !== 1) problems.push(`expected one Pricing-*.js chunk, found ${pricingChunks.length}`)
for (const [name, size] of pricingChunks) {
  if (size > PRICING_KB * 1024) problems.push(`${name} is ${kb(size)} kB gzip, over ${PRICING_KB} kB`)
}
if (consoleChunks.length !== 1) problems.push(`expected one Console-*.js chunk, found ${consoleChunks.length}`)
for (const [name, size] of consoleChunks) {
  if (size > CONSOLE_KB * 1024) problems.push(`${name} is ${kb(size)} kB gzip, over ${CONSOLE_KB} kB`)
}
for (const { code, label } of LOCALES) {
  if (localeChunks[code].length !== 1) problems.push(`expected one ${code}-*.js chunk, found ${localeChunks[code].length}`)
  if (localeBytes[code] > LANG_KB * 1024) problems.push(`${label} page is ${kb(localeBytes[code])} kB gzip, over ${LANG_KB} kB`)
}
if (enBytes > EN_KB * 1024) problems.push(`EN page is ${kb(enBytes)} kB gzip, over ${EN_KB} kB`)
for (const [name, size] of images) {
  if (size > IMAGE_KB * 1024) problems.push(`${name} is ${kb(size)} kB, over ${IMAGE_KB} kB`)
}
if (pageImageBytes > IMAGES_KB * 1024) problems.push(`page images are ${kb(pageImageBytes)} kB, over ${IMAGES_KB} kB`)
if (galleryImageBytes > GALLERY_KB * 1024) problems.push(`gallery images are ${kb(galleryImageBytes)} kB, over ${GALLERY_KB} kB`)

if (problems.length) {
  console.error('check-budget: over budget')
  for (const p of problems) console.error(`  ${p}`)
  process.exit(1)
}
console.log('check-budget: within budget')
