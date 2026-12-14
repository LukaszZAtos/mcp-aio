/*
  Fails when the build refers to an image that is not in the build.

  The page builds its image paths at run time, so a grep of the bundle cannot
  see every name. This script reads both places:

  - dist/client/index.html and dist/client/assets: every literal `/images/<name>`
  - src/content.ts: every `file: '<name>'` a Shot is given

  Every capture named in src/content.ts must have a 640 and a 1280 WebP step in
  dist/client/images/resp. A figure that would show its "not loaded" panel in
  the browser therefore fails here, in CI, instead of in front of a reader.
*/
import { readFile, readdir, stat } from 'node:fs/promises'
import { join } from 'node:path'

const DIST = 'dist/client'
const RESP = join(DIST, 'images', 'resp')

const built = ['index.html']
for (const name of await readdir(join(DIST, 'assets')).catch(() => [])) {
  if (/\.(js|css|html)$/.test(name)) built.push(join('assets', name))
}

const refs = new Set()
for (const name of built) {
  const text = await readFile(join(DIST, name), 'utf8').catch(() => '')
  for (const m of text.matchAll(/\/images\/[A-Za-z0-9._@-]+\.(?:png|webp|jpg|jpeg|svg|avif)/g)) refs.add(m[0].replace(/^\/images\//, ''))
}

const content = await readFile('src/content.ts', 'utf8')
const shots = [...content.matchAll(/file:\s*'([^']+\.(?:png|webp|jpg|jpeg|svg|avif))'/g)].map((m) => m[1])
const made = new Set(await readdir(RESP).catch(() => []))

if (shots.length === 0) {
  console.error('check-images: no capture in src/content.ts, which cannot be right')
  process.exit(1)
}

const missing = []
for (const name of shots) {
  const base = name.replace(/\.[a-z]+$/, '')
  for (const width of [640, 1280]) {
    const file = `${base}-${width}.webp`
    if (!made.has(file)) missing.push(`images/resp/${file}`)
    refs.add(`resp/${file}`)
  }
  /* The hero is the one capture the first screen waits for, and the only one
     with AVIF steps: the picture element picks them when the browser can. */
  if (base === 'console-overview') {
    for (const width of [640, 960, 1280, 1920]) {
      const file = `${base}-${width}.avif`
      if (!made.has(file)) missing.push(`images/resp/${file}`)
    }
  }
}

for (const name of [...refs].sort()) {
  try {
    await stat(join(DIST, 'images', name))
  } catch {
    missing.push(`images/${name}`)
  }
}

if (missing.length) {
  console.error(`check-images: ${missing.length} image(s) missing from ${DIST}`)
  for (const m of missing) console.error(`  ${m}`)
  console.error('run: node scripts/responsive-images.mjs')
  process.exit(1)
}

console.log(`check-images: ${shots.length} captures, ${refs.size} references, all present as AVIF and WebP in ${RESP}`)
