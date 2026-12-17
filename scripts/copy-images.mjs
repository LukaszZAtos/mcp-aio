/*
  The console captures the page shows live in public/images/ are committed
  with the site:

  - hero          public/images/hero/console-overview-<lang>.png
                  Overview (0.1.72, phosphor) in EN, PL, DE, ES, FR and UK

  These six PNGs are inputs for scripts/responsive-images.mjs and
  scripts/og-image.mjs; postbuild removes every PNG from the build, so the
  page ships the WebP/AVIF steps only. The script keeps the six hero sources
  and deletes stale top-level captures and stale hero files, so a figure
  cannot hide behind a shared or old Polish file. There is no generic
  console-overview.png fallback.

  The #console gallery is different: its 8 themes x 3 routes are captured and
  written as checksummed WebP steps by scripts/capture-console-gallery.mjs into
  public/images/gallery/, and listed in src/console-gallery.generated.json.
*/
import { mkdir, readdir, rm } from 'node:fs/promises'
import { join } from 'node:path'

const OUT = 'public/images'
const HERO_DIR = join(OUT, 'hero')
const HERO_FILES = ['en', 'pl', 'de', 'es', 'fr', 'uk'].map((lang) => `console-overview-${lang}.png`)
const KEEP = new Set(HERO_FILES)

for (const name of await readdir(OUT).catch(() => [])) {
  if (!/^console-.*\.(png|webp|avif)$/.test(name)) continue
  await rm(join(OUT, name))
  console.log(`copy-images: removed stale ${OUT}/${name}`)
}

await mkdir(HERO_DIR, { recursive: true })
for (const name of await readdir(HERO_DIR).catch(() => [])) {
  if (KEEP.has(name)) continue
  await rm(join(HERO_DIR, name), { recursive: true, force: true })
  console.log(`copy-images: removed stale ${HERO_DIR}/${name}`)
}

console.log(`copy-images: ${KEEP.size} hero captures in ${HERO_DIR}`)
