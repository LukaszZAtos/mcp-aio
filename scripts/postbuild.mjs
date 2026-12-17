// Strips files the Sites uploader refuses (hidden files and source maps) from
// the build output, and drops the capture PNGs, which are inputs for the WebP
// steps and are never requested by the page.
import { readdirSync, rmSync, statSync } from 'node:fs'
import { join } from 'node:path'

const DIST = new URL('../dist', import.meta.url).pathname

function clean(dir) {
  for (const name of readdirSync(dir)) {
    const path = join(dir, name)
    if (name.startsWith('.') || name.endsWith('.map')) {
      rmSync(path, { recursive: true, force: true })
      continue
    }
    if (statSync(path).isDirectory()) clean(path)
  }
}

clean(DIST)

function stripPngs(dir) {
  for (const name of readdirSync(dir)) {
    const path = join(dir, name)
    if (statSync(path).isDirectory()) {
      stripPngs(path)
      if (readdirSync(path).length === 0) rmSync(path, { recursive: true, force: true })
      continue
    }
    if (name.endsWith('.png')) rmSync(path, { force: true })
  }
}

/* Source captures live in public/images/hero/ and are inputs for the
   responsive steps; no PNG is requested by the page. */
const images = join(DIST, 'client', 'images')
try {
  stripPngs(images)
} catch {
  /* no images in this build */
}
