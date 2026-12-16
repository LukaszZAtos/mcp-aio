/*
  The size gate. Reads the build and fails when the page gets heavier than the
  budget allows, so weight cannot creep back in without a red job.

  - English (HTML + CSS + main JS, without the German or Spanish chunk): 180 kB gzip
  - German (English + the dynamic de-*.js chunk): 180 kB gzip
  - Spanish (English + the dynamic es-*.js chunk): 180 kB gzip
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

/* The German and Spanish catalogs are the only dynamic chunks: de-<hash>.js and es-<hash>.js. */
const isGerman = ([name]) => /^assets\/de-[^/]+\.js$/.test(name)
const isSpanish = ([name]) => /^assets\/es-[^/]+\.js$/.test(name)
const germanChunks = assets.filter(isGerman)
const spanishChunks = assets.filter(isSpanish)
const shared = assets.filter((entry) => !isGerman(entry) && !isSpanish(entry))

const enBytes = [html, ...shared].reduce((sum, [, size]) => sum + size, 0)
const deBytes = enBytes + germanChunks.reduce((sum, [, size]) => sum + size, 0)
const esBytes = enBytes + spanishChunks.reduce((sum, [, size]) => sum + size, 0)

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
for (const [name, size] of germanChunks) console.log(`check-budget: ${name} ${kb(size)} kB gzip (DE chunk)`)
for (const [name, size] of spanishChunks) console.log(`check-budget: ${name} ${kb(size)} kB gzip (ES chunk)`)
console.log(`check-budget: EN page ${kb(enBytes)} kB gzip of ${PAGE_KB} kB`)
console.log(`check-budget: DE page ${kb(deBytes)} kB gzip of ${PAGE_KB} kB (EN + ${kb(deBytes - enBytes)} kB)`)
console.log(`check-budget: ES page ${kb(esBytes)} kB gzip of ${PAGE_KB} kB (EN + ${kb(esBytes - enBytes)} kB)`)
for (const [name, size] of images.sort((a, b) => b[1] - a[1]).slice(0, 4)) console.log(`check-budget: ${name} ${kb(size)} kB`)
console.log(`check-budget: ${images.length} images, ${kb(imageBytes)} kB of ${IMAGES_KB} kB`)

const problems = []
if (germanChunks.length !== 1) problems.push(`expected one de-*.js chunk, found ${germanChunks.length}`)
if (spanishChunks.length !== 1) problems.push(`expected one es-*.js chunk, found ${spanishChunks.length}`)
if (enBytes > PAGE_KB * 1024) problems.push(`EN page is ${kb(enBytes)} kB gzip, over ${PAGE_KB} kB`)
if (deBytes > PAGE_KB * 1024) problems.push(`DE page is ${kb(deBytes)} kB gzip, over ${PAGE_KB} kB`)
if (esBytes > PAGE_KB * 1024) problems.push(`ES page is ${kb(esBytes)} kB gzip, over ${PAGE_KB} kB`)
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
