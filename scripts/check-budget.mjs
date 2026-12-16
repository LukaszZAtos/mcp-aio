/*
  The size gate. Reads the build and fails when the page gets heavier than the
  budget allows, so weight cannot creep back in without a red job.

  - English (HTML + CSS + main JS, without any translation chunk): 180 kB gzip
  - German (English + the dynamic de-*.js chunk): 180 kB gzip
  - Spanish (English + the dynamic es-*.js chunk): 180 kB gzip
  - French (English + the dynamic fr-*.js chunk): 180 kB gzip
  - Ukrainian (English + the dynamic uk-*.js chunk): 180 kB gzip
  - every image file: 250 kB
  - every image file together: 1.2 MB

  Run by `bun run build` and by the Lighthouse job.
*/
import { readFile, readdir, stat } from 'node:fs/promises'
import { join } from 'node:path'
import { gzipSync } from 'node:zlib'

const DIST = 'dist/client'
const PAGE_KB = 180
const IMAGE_KB = 250
const IMAGES_KB = 1200

const gz = async (path) => gzipSync(await readFile(path), { level: 9 }).length
const kb = (bytes) => Math.round((bytes / 1024) * 10) / 10

const html = ['index.html', await gz(join(DIST, 'index.html'))]
const assets = []
for (const name of (await readdir(join(DIST, 'assets'))).sort()) {
  if (/\.(js|css)$/.test(name)) assets.push([`assets/${name}`, await gz(join(DIST, `assets/${name}`))])
}

/* The translation catalogs are the only dynamic chunks: de-<hash>.js and so on. */
const LOCALES = [
  { code: 'de', label: 'DE' },
  { code: 'es', label: 'ES' },
  { code: 'fr', label: 'FR' },
  { code: 'uk', label: 'UK' },
]
const matchChunk = (name, code) => new RegExp(`^assets/${code}-[^/]+\\.js$`).test(name)
const localeChunks = Object.fromEntries(LOCALES.map(({ code }) => [code, assets.filter(([name]) => matchChunk(name, code))]))
const shared = assets.filter(([name]) => LOCALES.every(({ code }) => !matchChunk(name, code)))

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
for (const { code, label } of LOCALES) {
  for (const [name, size] of localeChunks[code]) console.log(`check-budget: ${name} ${kb(size)} kB gzip (${label} chunk)`)
}
console.log(`check-budget: EN page ${kb(enBytes)} kB gzip of ${PAGE_KB} kB`)
for (const { code, label } of LOCALES) {
  const bytes = localeBytes[code]
  console.log(`check-budget: ${label} page ${kb(bytes)} kB gzip of ${PAGE_KB} kB (EN + ${kb(bytes - enBytes)} kB)`)
}
for (const [name, size] of images.sort((a, b) => b[1] - a[1]).slice(0, 4)) console.log(`check-budget: ${name} ${kb(size)} kB`)
console.log(`check-budget: ${images.length} images, ${kb(imageBytes)} kB of ${IMAGES_KB} kB`)

const problems = []
for (const { code, label } of LOCALES) {
  if (localeChunks[code].length !== 1) problems.push(`expected one ${code}-*.js chunk, found ${localeChunks[code].length}`)
  if (localeBytes[code] > PAGE_KB * 1024) problems.push(`${label} page is ${kb(localeBytes[code])} kB gzip, over ${PAGE_KB} kB`)
}
if (enBytes > PAGE_KB * 1024) problems.push(`EN page is ${kb(enBytes)} kB gzip, over ${PAGE_KB} kB`)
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
