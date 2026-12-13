/*
  The size gate. Reads the build and fails when the page gets heavier than the
  budget allows, so weight cannot creep back in without a red job.

  - HTML + CSS + JS, gzipped, together: 180 kB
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

const page = []
page.push(['index.html', await gz(join(DIST, 'index.html'))])
for (const name of await readdir(join(DIST, 'assets'))) {
  if (/\.(js|css)$/.test(name)) page.push([`assets/${name}`, await gz(join(DIST, `assets/${name}`))])
}

const pageBytes = page.reduce((n, [, size]) => n + size, 0)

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

const imageBytes = images.reduce((n, [, size]) => n + size, 0)

for (const [name, size] of page) console.log(`check-budget: ${name} ${kb(size)} kB gzip`)
console.log(`check-budget: page ${kb(pageBytes)} kB gzip of ${PAGE_KB} kB`)
for (const [name, size] of images.sort((a, b) => b[1] - a[1]).slice(0, 4)) console.log(`check-budget: ${name} ${kb(size)} kB`)
console.log(`check-budget: ${images.length} images, ${kb(imageBytes)} kB of ${IMAGES_KB} kB`)

const problems = []
if (pageBytes > PAGE_KB * 1024) problems.push(`page is ${kb(pageBytes)} kB gzip, over ${PAGE_KB} kB`)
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
