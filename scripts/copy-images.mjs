/*
  The console captures the page shows live in public/images/ and are committed
  with the site:

  - hero          console-overview.png   Overview (0.1.49, phosphor)

  These PNGs are inputs for scripts/responsive-images.mjs; postbuild removes
  them from the build, so the page ships the WebP steps only. The script keeps
  the list and deletes a capture the page no longer shows, so a figure cannot
  hide behind a stale file.

  The #console gallery is different: its 8 themes x 3 routes are captured and
  written as checksummed WebP steps by scripts/capture-console-gallery.mjs into
  public/images/gallery/, and listed in src/console-gallery.generated.json.
*/
import { readdir, rm } from 'node:fs/promises'
import { join } from 'node:path'

const OUT = 'public/images'

const KEEP = new Set(['console-overview.png'])

for (const name of await readdir(OUT).catch(() => [])) {
  if (!/^console-.*\.(png|webp)$/.test(name) || KEEP.has(name)) continue
  await rm(join(OUT, name))
  console.log(`copy-images: removed stale ${OUT}/${name}`)
}

console.log(`copy-images: ${KEEP.size} captures in ${OUT}`)
