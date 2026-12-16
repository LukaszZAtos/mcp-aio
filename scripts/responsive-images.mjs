/*
  Builds smaller WebP versions of every console capture, so a phone does not
  download the 2880 px file that a desktop screen uses.

  Input:  public/images/console-*.png, committed with the site (each capture is
          2880 px wide, already 2x for a 1440 px layout).
  Output: public/images/resp/<name>-<width>.webp for the hero figure, which
          fills 1216 px on a desktop and is preloaded with WebP steps at 640 and
          1280 plus AVIF steps at 640, 960, 1280 and 1920. The #console gallery
          has its own 640/1280 WebP steps written by
          scripts/capture-console-gallery.mjs into public/images/gallery/.

  Run by `bun run build`, before Vite copies public/ into dist/.
*/
import { mkdir, readdir, rm, stat } from 'node:fs/promises'
import { join } from 'node:path'
import sharp from 'sharp'

const SRC = 'public/images'
const OUT = join(SRC, 'resp')
const HERO = 'console-overview'
const WIDTHS_HERO = [640, 1280]
const WIDTHS_FIGURE = [640, 1280]
/* The hero's AVIF steps carry the larger sizes; see the AVIF block below. */
const widthsFor = (base) => (base === HERO ? WIDTHS_HERO : WIDTHS_FIGURE)

await mkdir(OUT, { recursive: true })

let sources = []
try {
  sources = (await readdir(SRC)).filter((f) => /^console-.*\.png$/.test(f))
} catch {
  console.log(`responsive-images: no ${SRC}, nothing to resize`)
  process.exit(0)
}

if (sources.length === 0) {
  console.log(`responsive-images: no capture in ${SRC}`)
  process.exit(0)
}

let made = 0
for (const file of sources) {
  const input = join(SRC, file)
  const { width } = await sharp(input).metadata()
  const base = file.replace(/\.png$/, '')
  const used = widthsFor(base).filter((w) => w <= (width ?? 0))
  /* A source narrower than every step still gets one file at its own width. */
  if (used.length === 0) used.push(width)
  for (const w of used) {
    const out = join(OUT, `${base}-${w}.webp`)
    const existing = await stat(out).catch(() => null)
    const source = await stat(input)
    if (existing && existing.mtimeMs > source.mtimeMs) continue
    await sharp(input).resize({ width: w, withoutEnlargement: true }).webp({ quality: 76, effort: 6 }).toFile(out)
    made += 1
  }
  /* The hero is the one image the first screen waits for, so it also ships
     AVIF: the same pixels in about a third fewer bytes (106 kB -> 69 kB at
     1280). AVIF covers every evergreen browser; the WebP steps above stay the
     fallback, and they carry the hero's two sizes that matter. */
  if (base === HERO) {
    const source = await stat(input)
    for (const w of [640, 960, 1280, 1920].filter((step) => step <= (width ?? 1920))) {
      const avif = join(OUT, `${base}-${w}.avif`)
      const existingAvif = await stat(avif).catch(() => null)
      if (existingAvif && existingAvif.mtimeMs > source.mtimeMs) continue
      await sharp(input).resize({ width: w, withoutEnlargement: true }).avif({ quality: 55, effort: 6 }).toFile(avif)
      made += 1
    }
  }
}

/* A step for a capture the page dropped cannot stay and eat the image budget. */
const bases = new Set(sources.map((file) => file.replace(/\.png$/, '')))
for (const name of await readdir(OUT)) {
  if (!/\.(webp|avif)$/.test(name)) continue
  if ([...bases].some((base) => name.startsWith(`${base}-`))) continue
  await rm(join(OUT, name))
  console.log(`responsive-images: removed stale resp/${name}`)
}

for (const file of sources) {
  const { width } = await sharp(join(SRC, file)).metadata()
  const base = file.replace(/\.png$/, '')
  const used = widthsFor(base).filter((w) => w <= (width ?? 0))
  if (used.length === 0) used.push(width)
  const sizes = []
  for (const w of used) {
    const s = await stat(join(OUT, `${base}-${w}.webp`)).catch(() => null)
    const a = await stat(join(OUT, `${base}-${w}.avif`)).catch(() => null)
    const pair = `${s ? Math.round(s.size / 1024) : 'MISSING'} kB webp / ${a ? Math.round(a.size / 1024) : 'MISSING'} kB avif`
    sizes.push(`${w}w ${pair}`)
  }
  console.log(`responsive-images: ${base} — ${sizes.join(', ')}`)
}

console.log(`responsive-images: wrote ${made} file(s) to ${OUT}`)
