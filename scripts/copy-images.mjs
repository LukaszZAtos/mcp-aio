/*
  The console captures the page shows live in public/images/ and are committed
  with the site: five views of 0.1.49, captured at 1440x900 in the phosphor
  theme at 2x (2880x1800 PNG), Polish interface.

  - hero          console-overview.png      Overview
  - catalogue     console-catalog.png       Catalogue and bridge
  - fleet         console-fleet.png         MCP fleet overview
  - coordination  console-coordination.png  Coordination hub
  - dojo          console-dojo.png          Dojo runner

  These PNGs are inputs for scripts/responsive-images.mjs; postbuild removes
  them from the build, so the page ships the WebP steps only. The script keeps
  the list and deletes a capture the page no longer shows, so a figure cannot
  hide behind a stale file.
*/
import { readdir, rm } from 'node:fs/promises'
import { join } from 'node:path'

const OUT = 'public/images'

const KEEP = new Set([
  'console-overview.png',
  'console-catalog.png',
  'console-fleet.png',
  'console-coordination.png',
  'console-dojo.png',
])

for (const name of await readdir(OUT).catch(() => [])) {
  if (!/^console-.*\.(png|webp)$/.test(name) || KEEP.has(name)) continue
  await rm(join(OUT, name))
  console.log(`copy-images: removed stale ${OUT}/${name}`)
}

console.log(`copy-images: ${KEEP.size} captures in ${OUT}`)
