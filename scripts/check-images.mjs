/*
  Fails when the build refers to an image that is not in the build.

  The page builds its image paths at run time (`/images/${file}`), so a grep of
  the bundle cannot see every name. This script reads both places:

  - dist/client/index.html and dist/client/assets: every literal `/images/<name>`
  - src/content.ts: every `file: '<name>'` a Shot is given

  Each name must exist in dist/client/images. A figure that would hide itself in
  the browser therefore fails here, in CI, instead of in front of a reader.

  Run by `bun run build` and by .github/workflows/site-images.yml.
*/
import { readFile, readdir, stat } from 'node:fs/promises'
import { join } from 'node:path'

const DIST = 'dist/client'
const IMAGES = join(DIST, 'images')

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
for (const name of shots) refs.add(name)

if (refs.size === 0) {
  console.error('check-images: no image reference found, which cannot be right')
  process.exit(1)
}

const missing = []
for (const name of [...refs].sort()) {
  try {
    await stat(join(IMAGES, name))
  } catch {
    missing.push(`images/${name}`)
  }
}

if (missing.length) {
  console.error(`check-images: ${missing.length} image(s) missing from ${IMAGES}`)
  for (const m of missing) console.error(`  ${m}`)
  console.error('run: node scripts/copy-images.mjs (inside the mcp-aio repository)')
  process.exit(1)
}

console.log(`check-images: ${refs.size} image references (${shots.length} from src/content.ts), all present in ${IMAGES}`)
