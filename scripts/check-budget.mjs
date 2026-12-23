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
  - the gallery component chunk (Console-*.js): 12 kB gzip
  - one lazy gallery manifest slice per language (gallery-<lang>-*.js): 12 kB gzip each
  - every image file: 250 kB
  - page images for one language (its hero WebP/AVIF set + og image): 1.2 MB
    (each language has its own hero set; the page loads only the active language's
    files, so the six-language catalogue is never charged to one page)
  - gallery start payload for one page: the selected 1280px image for the default
    theme and view plus the Console chunk and that language's manifest slice: 150 kB
  - gallery theme switch: the largest 1280px image a switch can request: 250 kB
  - gallery lazy set for one language: its 32 shots x 2 widths (64 files: 24
    theme shots plus the 8 new views, each new view adding a 640w/1280w pair)
    plus the 300w/450w narrow pair for the health and cost element capture (66
    files): 1.8 MB
    (the old 1.8 MB limit, now per language; the 360-file six-language catalogue
    is never loaded by one page and is not charged to one page)

  Chunks created by `import()` for a below-the-fold section (McpApps, Connect),
  the click-only catalogue search panel and the gallery are not in the initial
  page. They are printed separately as on-demand chunks. Locale chunks are also
  dynamic on the page, but each one is charged to its own language page because
  choosing that language is the page's payload.

  Run by `npm run build` and by the Lighthouse job.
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
const CONSOLE_KB = 12
const GALLERY_DATA_KB = 12
const GALLERY_START_KB = 150
const IMAGE_KB = 250
const IMAGES_KB = 1200
const GALLERY_KB = 1800
const GALLERY_MANIFEST = 'src/console-gallery.generated.json'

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
const ALL_LANGS = [{ code: 'en', label: 'EN' }, ...LOCALES]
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
const gallerySliceChunks = (code) => onDemand.filter(([name]) => new RegExp(`/gallery-${code}-[^/]+\\.js$`).test(name))
const consoleJsBytes = consoleChunks.reduce((sum, [, size]) => sum + size, 0)

const enBytes = [html, ...shared].reduce((sum, [, size]) => sum + size, 0)
const localeBytes = Object.fromEntries(
  LOCALES.map(({ code }) => [code, enBytes + localeChunks[code].reduce((sum, [, size]) => sum + size, 0)]),
)

const images = []
const imageBytesByName = new Map()
const walk = async (dir) => {
  for (const name of await readdir(dir, { withFileTypes: true })) {
    const path = join(dir, name.name)
    if (name.isDirectory()) await walk(path)
    else if (/\.(png|webp|jpe?g|avif|svg)$/.test(name.name)) {
      const relative = path.replace(`${DIST}/`, '')
      const size = (await stat(path)).size
      images.push([relative, size])
      imageBytesByName.set(relative, size)
    }
  }
}
await walk(join(DIST, 'images')).catch(() => {})
const og = await stat(join(DIST, 'og-image.png')).catch(() => null)
if (og) images.push(['og-image.png', og.size])

const galleryManifest = JSON.parse(await readFile(GALLERY_MANIFEST, 'utf8'))
const manifestShots = Array.isArray(galleryManifest.shots) ? galleryManifest.shots : []

console.log(`check-budget: ${html[0]} ${kb(html[1])} kB gzip`)
for (const [name, size] of shared) console.log(`check-budget: ${name} ${kb(size)} kB gzip (EN)`)
for (const [name, size] of onDemand) {
  const kind = /\/CatalogSearchPanel-[^/]+\.js$/.test(name)
    ? 'catalogue chunk'
    : /\/Pricing-[^/]+\.js$/.test(name)
      ? 'pricing chunk'
      : /\/Console-[^/]+\.js$/.test(name)
        ? 'gallery component chunk'
        : /\/gallery-[a-z]{2}-[^/]+\.js$/.test(name)
          ? 'gallery language slice'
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
const heroOwner = (name) => name.match(/^images\/resp\/console-overview-([a-z]{2})-(?:640|960|1280|1920)\.(?:webp|avif)$/)?.[1] ?? null
const pageImagesFor = (code) =>
  images.filter(([name]) => !name.startsWith('images/gallery/') && (heroOwner(name) === null || heroOwner(name) === code))
const pageImageBytesByLang = Object.fromEntries(
  ALL_LANGS.map(({ code }) => [code, pageImagesFor(code).reduce((sum, [, size]) => sum + size, 0)]),
)
const allPageImages = images.filter(([name]) => !name.startsWith('images/gallery/'))
const allPageImageBytes = allPageImages.reduce((sum, [, size]) => sum + size, 0)
const galleryImageBytes = galleryImages.reduce((sum, [, size]) => sum + size, 0)
for (const [name, size] of images.sort((a, b) => b[1] - a[1]).slice(0, 4)) console.log(`check-budget: ${name} ${kb(size)} kB`)
console.log('check-budget: page image payloads (per language; a page loads only its own hero set + og image)')
for (const { code, label } of ALL_LANGS) {
  const list = pageImagesFor(code)
  console.log(`check-budget: ${label} page images ${list.length} files, ${kb(pageImageBytesByLang[code])} kB of ${IMAGES_KB} kB`)
}
console.log(`check-budget: ${allPageImages.length} page image files across ${ALL_LANGS.length} languages, ${kb(allPageImageBytes)} kB total catalogue (one page loads only its own language)`)
console.log(`check-budget: ${galleryImages.length} lazy gallery images across ${ALL_LANGS.length} languages, ${kb(galleryImageBytes)} kB total catalogue (never loaded by one page)`)

const manifestNewViews = Array.isArray(galleryManifest.newViews) ? galleryManifest.newViews : []
const galleryByLang = {}
for (const { code, label } of ALL_LANGS) {
  const shots = manifestShots.filter((shot) => shot.lang === code)
  const newViews = manifestNewViews.filter((shot) => shot.lang === code)
  const lazyFiles = [...shots, ...newViews]
    .flatMap((shot) => [
      ...Object.values(shot.files ?? {}),
      ...Object.values(shot.narrow?.files ?? {}),
    ])
    .filter(Boolean)
  const lazyBytes = lazyFiles.reduce((sum, file) => sum + (imageBytesByName.get(file.replace(/^\//, '')) ?? 0), 0)
  const defaultShot = shots.find((shot) => shot.theme === 'phosphor' && shot.route === 'overview') ?? shots[0]
  const startImageBytes = defaultShot?.outputs?.['1280']?.bytes ?? 0
  const maxSwitchBytes = [...shots, ...newViews].reduce((max, shot) => Math.max(max, shot.outputs?.['1280']?.bytes ?? 0), 0)
  const sliceChunks = gallerySliceChunks(code)
  const sliceJsBytes = sliceChunks.reduce((sum, [, size]) => sum + size, 0)
  /* Transfer bytes: WebP images are already compressed, JS chunks are gzip. */
  const startBytes = startImageBytes + consoleJsBytes + sliceJsBytes
  galleryByLang[code] = { label, shots, newViews, lazyFiles, lazyBytes, startImageBytes, maxSwitchBytes, sliceChunks, sliceJsBytes, startBytes }
}

console.log('check-budget: gallery payloads (per language; one page loads only its own language)')
for (const { code, label } of ALL_LANGS) {
  const g = galleryByLang[code]
  console.log(
    `check-budget: ${label} gallery start ${kb(g.startBytes)} kB of ${GALLERY_START_KB} kB (image ${kb(g.startImageBytes)} + JS ${kb(consoleJsBytes + g.sliceJsBytes)}), theme switch max ${kb(g.maxSwitchBytes)} kB of ${IMAGE_KB} kB, lazy set ${g.lazyFiles.length} files ${kb(g.lazyBytes)} kB of ${GALLERY_KB} kB`,
  )
}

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
for (const { code, label } of ALL_LANGS) {
  const bytes = pageImageBytesByLang[code]
  if (bytes > IMAGES_KB * 1024) problems.push(`${label} page images are ${kb(bytes)} kB, over ${IMAGES_KB} kB`)
}
for (const { code, label } of ALL_LANGS) {
  const g = galleryByLang[code]
  if (g.shots.length !== 24) problems.push(`${label} gallery manifest has ${g.shots.length} shots, expected 24`)
  if (g.newViews.length !== 8) problems.push(`${label} gallery manifest has ${g.newViews.length} new views, expected 8`)
  if (g.sliceChunks.length !== 1) problems.push(`expected one gallery-${code}-*.js manifest chunk, found ${g.sliceChunks.length}`)
  for (const [name, size] of g.sliceChunks) {
    if (size > GALLERY_DATA_KB * 1024) problems.push(`${name} is ${kb(size)} kB gzip, over ${GALLERY_DATA_KB} kB`)
  }
  if (!g.startImageBytes) problems.push(`${label} gallery has no default 1280px image`)
  if (g.startBytes > GALLERY_START_KB * 1024) problems.push(`${label} gallery start payload is ${kb(g.startBytes)} kB, over ${GALLERY_START_KB} kB`)
  if (g.maxSwitchBytes > IMAGE_KB * 1024) problems.push(`${label} gallery theme switch image is ${kb(g.maxSwitchBytes)} kB, over ${IMAGE_KB} kB`)
  if (g.lazyBytes > GALLERY_KB * 1024) problems.push(`${label} gallery lazy set is ${kb(g.lazyBytes)} kB, over ${GALLERY_KB} kB`)
  if (g.lazyFiles.length !== 66) problems.push(`${label} gallery lazy set has ${g.lazyFiles.length} files, expected 66`)
}

if (problems.length) {
  console.error('check-budget: over budget')
  for (const p of problems) console.error(`  ${p}`)
  process.exit(1)
}
console.log('check-budget: within budget')
