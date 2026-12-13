/*
  Builds smaller WebP versions of every console capture, so a phone does not
  download the 2880 px file that a desktop screen uses.

  Input:  public/images/console-*.png, copied from the repository by
          scripts/copy-images.mjs (the hero capture is 2880 px wide, already 2x
          for a 1440 px layout).
  Output: public/images/resp/<name>-<width>.webp at 640, 960, 1280, 1920 and
          2880, skipping any width larger than the source. The 960 step is for a
          phone at DPR 2.6, which needs about 960 device pixels for a 364 px box.

  Run by `bun run build`, before Vite copies public/ into dist/.
*/
import { mkdir, readdir, stat } from 'node:fs/promises'
import { join } from 'node:path'
import sharp from 'sharp'

const SRC = 'public/images'
const OUT = join(SRC, 'resp')
const WIDTHS = [640, 960, 1280, 1920]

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
  const used = WIDTHS.filter((w) => w <= (width ?? 0))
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
}

for (const file of sources) {
  const { width } = await sharp(join(SRC, file)).metadata()
  const base = file.replace(/\.png$/, '')
  const used = WIDTHS.filter((w) => w <= (width ?? 0))
  if (used.length === 0) used.push(width)
  const sizes = []
  for (const w of used) {
    const out = join(OUT, `${base}-${w}.webp`)
    const s = await stat(out).catch(() => null)
    sizes.push(s ? `${w}w ${Math.round(s.size / 1024)} kB` : `${w}w MISSING`)
  }
  console.log(`responsive-images: ${base} — ${sizes.join(', ')}`)
}

console.log(`responsive-images: wrote ${made} file(s) to ${OUT}`)
