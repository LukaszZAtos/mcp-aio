/*
  The size gate. Reads the build and fails when the initial page gets heavier
  than the budget allows, so weight cannot creep back in without a red job.

  - English (HTML + inline CSS + main JS, without translation or on-demand chunks): 130 kB gzip
  - German (English + the dynamic de-*.js chunk): 165 kB gzip
  - Spanish (English + the dynamic es-*.js chunk): 165 kB gzip
  - French (English + the dynamic fr-*.js chunk): 165 kB gzip
  - Ukrainian (English + the dynamic uk-*.js chunk): 165 kB gzip
  - every image file: 250 kB
  - every image file together: 1.2 MB

  Chunks created by `import()` for a below-the-fold section (McpApps, Connect)
  are not in the initial page: the browser fetches them only when the reader
  approaches that section. They are printed separately as on-demand chunks.
  Locale chunks are also dynamic on the page, but each one is charged to its
  own language page because choosing that language is the page's payload.

  Run by `bun run build` and by the Lighthouse job.
*/
import { readFile, readdir, stat } from 'node:fs/promises'
import { join } from 'node:path'
import { gzipSync } from 'node:zlib'

const DIST = 'dist/client'
const EN_KB = 130
const LANG_KB = 165
const IMAGE_KB = 250
const IMAGES_KB = 1200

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
for (const [name, size] of onDemand) console.log(`check-budget: ${name} ${kb(size)} kB gzip (on-demand, not initial)`)
for (const { code, label } of LOCALES) {
  for (const [name, size] of localeChunks[code]) console.log(`check-budget: ${name} ${kb(size)} kB gzip (${label} chunk)`)
}
console.log(`check-budget: EN page ${kb(enBytes)} kB gzip of ${EN_KB} kB`)
for (const { code, label } of LOCALES) {
  const bytes = localeBytes[code]
  console.log(`check-budget: ${label} page ${kb(bytes)} kB gzip of ${LANG_KB} kB (EN + ${kb(bytes - enBytes)} kB)`)
}
for (const [name, size] of images.sort((a, b) => b[1] - a[1]).slice(0, 4)) console.log(`check-budget: ${name} ${kb(size)} kB`)
console.log(`check-budget: ${images.length} images, ${kb(imageBytes)} kB of ${IMAGES_KB} kB`)

const problems = []
for (const { code, label } of LOCALES) {
  if (localeChunks[code].length !== 1) problems.push(`expected one ${code}-*.js chunk, found ${localeChunks[code].length}`)
  if (localeBytes[code] > LANG_KB * 1024) problems.push(`${label} page is ${kb(localeBytes[code])} kB gzip, over ${LANG_KB} kB`)
}
if (enBytes > EN_KB * 1024) problems.push(`EN page is ${kb(enBytes)} kB gzip, over ${EN_KB} kB`)
for (const [name, size] of images) {
  if (size > IMAGE_KB * 1024) problems.push(`${name} is ${kb(size)} kB, over ${IMAGE_KB} kB`)
}
if (imageBytes > IMAGES_KB * 1024) problems.push(`images are ${kb(imageBytes)} kB, over ${IMAGES_KB} kB`)

if (problems.length) {
  console.error('check-budget: over budget')
  for (const p of problems) console.error(`  ${p}`)
  process.exit(1)
}
console.log('check-budget: within budget')
