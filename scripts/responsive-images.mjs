/*
  Builds smaller responsive steps of the six localized hero captures, so a
  phone does not download the 2880 px file that a desktop screen uses and one
  page loads only its own language.

  Input:  public/images/hero/console-overview-<lang>.png, committed with the
          site (each capture is 2880 px wide, already 2x for a 1440 px layout)
          and listed in src/hero.generated.json.
  Output: public/images/resp/console-overview-<lang>-<width>.webp at 640 and
          1280, and console-overview-<lang>-<width>.avif at 640, 960, 1280 and
          1920. The #console gallery has its own 640/1280 WebP steps in
          public/images/gallery/ written by scripts/capture-console-gallery.mjs.

  Stale files in public/images/resp are removed, including the old shared
  console-overview-*.{webp,avif} steps that had no language in the name.

  Run by `npm run build`, before Vite copies public/ into dist/.
*/
import { mkdir, readFile, readdir, rm, stat } from 'node:fs/promises'
import { availableParallelism } from 'node:os'
import { join } from 'node:path'
import sharp from 'sharp'

const SRC = 'public/images/hero'
const OUT = 'public/images/resp'
const MANIFEST = 'src/hero.generated.json'
const WIDTHS_WEBP = [640, 1280]
const WIDTHS_AVIF = [640, 960, 1280, 1920]

await mkdir(OUT, { recursive: true })

let manifest
try {
  manifest = JSON.parse(await readFile(MANIFEST, 'utf8'))
} catch (error) {
  console.log(`responsive-images: cannot read ${MANIFEST}: ${error instanceof Error ? error.message : String(error)}`)
  process.exit(0)
}

const shots = Array.isArray(manifest.shots) ? manifest.shots : []
if (shots.length === 0) {
  console.log(`responsive-images: no hero captures in ${MANIFEST}`)
  process.exit(0)
}

const sources = []
for (const shot of shots) {
  const input = join(SRC, shot.file)
  const info = await stat(input).catch(() => null)
  if (!info) throw new Error(`responsive-images: missing hero source ${input}; run node scripts/capture-hero.mjs`)
  const { width, height } = await sharp(input).metadata()
  if (width !== shot.width || height !== shot.height) {
    throw new Error(`${input} is ${width}x${height}, expected ${shot.width}x${shot.height}`)
  }
  sources.push({ file: shot.file, input, base: shot.file.replace(/\.png$/, ''), width, mtimeMs: info.mtimeMs })
}

/* Keep only the exact files this build can request: a step for a dropped
   capture, an old width, or a shared file without a language cannot stay and
   eat the image budget (check-images rejects unexpected hero outputs). */
const expectedFiles = new Set()
for (const source of sources) {
  for (const w of WIDTHS_WEBP) if (w <= (source.width ?? 0)) expectedFiles.add(`${source.base}-${w}.webp`)
  for (const w of WIDTHS_AVIF) if (w <= (source.width ?? 0)) expectedFiles.add(`${source.base}-${w}.avif`)
}
for (const name of await readdir(OUT)) {
  if (!/\.(webp|avif)$/.test(name)) continue
  if (expectedFiles.has(name)) continue
  await rm(join(OUT, name))
  console.log(`responsive-images: removed stale resp/${name}`)
}

/* Encode the six languages in parallel: AVIF is the slow part and a serial
   run would take several minutes on every clean build. */
const jobs = []
for (const source of sources) {
  const { input, base, width, mtimeMs } = source
  for (const w of WIDTHS_WEBP) {
    if (w > (width ?? 0)) continue
    const out = join(OUT, `${base}-${w}.webp`)
    const existing = await stat(out).catch(() => null)
    if (existing && existing.mtimeMs > mtimeMs) continue
    jobs.push({ input, out, width: w, format: 'webp' })
  }
  /* The hero is the one image the first screen waits for, so it also ships
     AVIF: the same pixels in fewer bytes. AVIF covers every evergreen browser;
     the WebP steps above stay the fallback. */
  for (const w of WIDTHS_AVIF) {
    if (w > (width ?? 0)) continue
    const out = join(OUT, `${base}-${w}.avif`)
    const existing = await stat(out).catch(() => null)
    if (existing && existing.mtimeMs > mtimeMs) continue
    jobs.push({ input, out, width: w, format: 'avif' })
  }
}

let made = 0
const workers = Math.max(1, Math.min(4, availableParallelism(), jobs.length))
await Promise.all(
  Array.from({ length: workers }, async () => {
    for (let job = jobs.shift(); job; job = jobs.shift()) {
      const resized = sharp(job.input).resize({ width: job.width, withoutEnlargement: true })
      if (job.format === 'webp') await resized.webp({ quality: 76, effort: 6 }).toFile(job.out)
      else await resized.avif({ quality: 55, effort: 4 }).toFile(job.out)
      made += 1
    }
  }),
)

for (const source of sources) {
  const sizes = []
  for (const w of WIDTHS_WEBP) {
    const s = await stat(join(OUT, `${source.base}-${w}.webp`)).catch(() => null)
    sizes.push(`${w}w ${s ? Math.round(s.size / 1024) : 'MISSING'} kB webp`)
  }
  for (const w of WIDTHS_AVIF) {
    const a = await stat(join(OUT, `${source.base}-${w}.avif`)).catch(() => null)
    sizes.push(`${w}w ${a ? Math.round(a.size / 1024) : 'MISSING'} kB avif`)
  }
  console.log(`responsive-images: ${source.base} — ${sizes.join(', ')}`)
}

console.log(`responsive-images: wrote ${made} file(s) for ${sources.length} hero languages to ${OUT}`)
