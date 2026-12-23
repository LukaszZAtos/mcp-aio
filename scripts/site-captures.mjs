/*
  Fallback for the retired external capture source.

  The old job downloaded five PNGs from
  https://mcp-aio.freebuff.site/captures-tmp/<name>.png. That folder was
  temporary and the deployed site now answers those paths with its HTML page,
  not an image. This script uses the committed repository screenshots under
  console/docs/proof-i18n/shots/ instead:

  - overview-<lang>-1440.png          -> console-overview-<lang>.png
  - mcp-catalog-<lang>-1440.png       -> console-catalog-<lang>.png
  - mcp-fleet-<lang>-1440.png         -> console-fleet-<lang>.png
  - coordination-hub-<lang>-1440.png  -> console-coordination-<lang>.png
  - dojo-<lang>-1440.png              -> console-dojo-<lang>.png

  Languages: EN, PL, DE, ES, FR, UK (six, no fallback). Every source and every
  generated copy is checked as a real PNG with the expected 1440x950
  dimensions and more than 100000 bytes. A missing or broken file stops the
  job with the path and the reason; it never writes a bad image silently.

  Output:
  - public/images/captures/console-<view>-<lang>.png (5 x 6 = 30 captures)
  - public/images/captures/captures.generated.json (source, bytes, SHA-256)

  The script also checks that the page still has all six languages in
  src/shell-content.ts, that src/hero.generated.json has all six languages, and that
  the six committed hero PNGs under public/images/hero/ are valid 2880x1800
  images. The workflow then runs the site build to generate the responsive
  WebP/AVIF hero steps and run check-images and check-budget.

  Run from the repository root:

    node scripts/site-captures.mjs
*/
import { createHash } from 'node:crypto'
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import { dirname, join, relative } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const SHOTS_DIR = join(ROOT, 'console', 'docs', 'proof-i18n', 'shots')
const OUT_DIR = join(ROOT, 'public', 'images', 'captures')
const HERO_DIR = join(ROOT, 'public', 'images', 'hero')
const HERO_MANIFEST = join(ROOT, 'src', 'hero.generated.json')
const GALLERY_MANIFEST = join(ROOT, 'src', 'console-gallery.generated.json')
const CONTENT_FILE = join(ROOT, 'src', 'shell-content.ts')

const LANGS = ['en', 'pl', 'de', 'es', 'fr', 'uk']
const CAPTURE_WIDTH = 1440
const CAPTURE_HEIGHT = 950
const HERO_WIDTH = 2880
const HERO_HEIGHT = 1800
const MIN_CAPTURE_BYTES = 100_000
const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])

const VIEWS = [
  { name: 'overview', source: (lang) => `overview-${lang}-1440.png` },
  { name: 'catalog', source: (lang) => `mcp-catalog-${lang}-1440.png` },
  { name: 'fleet', source: (lang) => `mcp-fleet-${lang}-1440.png` },
  { name: 'coordination', source: (lang) => `coordination-hub-${lang}-1440.png` },
  { name: 'dojo', source: (lang) => `dojo-${lang}-1440.png` },
]

const sha256 = (bytes) => createHash('sha256').update(bytes).digest('hex')
const short = (value) => value.slice(0, 12)
const rel = (path) => relative(ROOT, path).split('\\').join('/')
const sorted = (values) => [...values].sort()
const sameLanguages = (values) => JSON.stringify(sorted(values)) === JSON.stringify(sorted(LANGS))

function fail(message) {
  throw new Error(`site-captures: ${message}`)
}

function parsePng(bytes, path) {
  if (bytes.length < 24) {
    fail(`${rel(path)} is ${bytes.length} bytes, too small to be a PNG`)
  }
  if (!bytes.subarray(0, 8).equals(PNG_SIGNATURE)) {
    fail(`${rel(path)} is not a PNG (first bytes ${bytes.subarray(0, 8).toString('hex')})`)
  }
  const chunk = bytes.toString('ascii', 12, 16)
  if (chunk !== 'IHDR') {
    fail(`${rel(path)} has no PNG IHDR chunk (found "${chunk}")`)
  }
  return {
    width: bytes.readUInt32BE(16),
    height: bytes.readUInt32BE(20),
  }
}

async function checkPng(path, expectedWidth, expectedHeight, minBytes = 0) {
  let bytes
  try {
    bytes = await readFile(path)
  } catch (error) {
    fail(`cannot read ${rel(path)}: ${error instanceof Error ? error.message : String(error)}`)
  }
  const { width, height } = parsePng(bytes, path)
  if (width !== expectedWidth || height !== expectedHeight) {
    fail(`${rel(path)} is ${width}x${height}, expected ${expectedWidth}x${expectedHeight}`)
  }
  if (bytes.length < minBytes) {
    fail(`${rel(path)} is ${bytes.length} bytes, expected at least ${minBytes} bytes`)
  }
  return { bytes, width, height, sha256: sha256(bytes), bytesLength: bytes.length }
}

async function checkPageLanguages() {
  const content = await readFile(CONTENT_FILE, 'utf8')
  const langSource = content.match(/export const SHOT_LANGS:\s*ShotLang\[\]\s*=\s*\[([^\]]+)\]/)?.[1]
  if (!langSource) fail(`${rel(CONTENT_FILE)} has no SHOT_LANGS list`)
  const pageLangs = [...langSource.matchAll(/'([a-z]{2})'/g)].map((match) => match[1])
  if (!sameLanguages(pageLangs) || pageLangs.length !== LANGS.length) {
    fail(`${rel(CONTENT_FILE)} SHOT_LANGS is ${JSON.stringify(pageLangs)}, expected ${JSON.stringify(LANGS)}`)
  }

  const heroManifest = JSON.parse(await readFile(HERO_MANIFEST, 'utf8'))
  if (!Array.isArray(heroManifest.langs) || !sameLanguages(heroManifest.langs)) {
    fail(`${rel(HERO_MANIFEST)} languages are ${JSON.stringify(heroManifest.langs)}, expected ${JSON.stringify(LANGS)}`)
  }
  const galleryManifest = JSON.parse(await readFile(GALLERY_MANIFEST, 'utf8'))
  if (!Array.isArray(galleryManifest.langs) || !sameLanguages(galleryManifest.langs)) {
    fail(`${rel(GALLERY_MANIFEST)} languages are ${JSON.stringify(galleryManifest.langs)}, expected ${JSON.stringify(LANGS)}`)
  }
  return { pageLangs, heroManifest }
}

async function checkHeroSources(heroManifest) {
  const byLang = new Map((heroManifest.shots ?? []).map((shot) => [shot.lang, shot]))
  const results = []
  for (const lang of LANGS) {
    const path = join(HERO_DIR, `console-overview-${lang}.png`)
    const checked = await checkPng(path, HERO_WIDTH, HERO_HEIGHT, MIN_CAPTURE_BYTES)
    const expected = byLang.get(lang)
    if (!expected) fail(`${rel(HERO_MANIFEST)} has no hero capture for ${lang}`)
    if (checked.bytesLength !== expected.bytes) {
      fail(`${rel(path)} is ${checked.bytesLength} bytes, manifest says ${expected.bytes}`)
    }
    if (checked.sha256 !== expected.sha256) {
      fail(`${rel(path)} SHA-256 does not match ${rel(HERO_MANIFEST)}`)
    }
    results.push({ lang, path, ...checked })
    console.log(`site-captures: valid hero ${rel(path)} ${checked.width}x${checked.height} ${checked.bytesLength} bytes sha256=${short(checked.sha256)}`)
  }
  return results
}

async function main() {
  console.log('site-captures: external /captures-tmp source retired; using committed repository screenshots')
  const { pageLangs, heroManifest } = await checkPageLanguages()
  console.log(`site-captures: page languages ${pageLangs.join(', ')}; hero manifest and gallery manifest match`)

  const heroResults = await checkHeroSources(heroManifest)

  await rm(OUT_DIR, { recursive: true, force: true })
  await mkdir(OUT_DIR, { recursive: true })

  const captures = []
  for (const view of VIEWS) {
    for (const lang of LANGS) {
      const sourceName = view.source(lang)
      const sourcePath = join(SHOTS_DIR, sourceName)
      const source = await checkPng(sourcePath, CAPTURE_WIDTH, CAPTURE_HEIGHT, MIN_CAPTURE_BYTES)
      const outputName = `console-${view.name}-${lang}.png`
      const outputPath = join(OUT_DIR, outputName)
      await writeFile(outputPath, source.bytes)
      const output = await checkPng(outputPath, CAPTURE_WIDTH, CAPTURE_HEIGHT, MIN_CAPTURE_BYTES)
      if (output.sha256 !== source.sha256) {
        fail(`${rel(outputPath)} does not match its source ${rel(sourcePath)}`)
      }
      captures.push({
        view: view.name,
        lang,
        source: rel(sourcePath),
        output: rel(outputPath),
        width: output.width,
        height: output.height,
        bytes: output.bytesLength,
        sha256: output.sha256,
      })
      console.log(
        `site-captures: valid capture ${rel(outputPath)} <- ${rel(sourcePath)} ${output.width}x${output.height} ${output.bytesLength} bytes sha256=${short(output.sha256)}`,
      )
    }
  }

  if (captures.length !== VIEWS.length * LANGS.length) {
    fail(`generated ${captures.length} captures, expected ${VIEWS.length * LANGS.length}`)
  }
  for (const view of VIEWS) {
    for (const lang of LANGS) {
      if (!captures.some((entry) => entry.view === view.name && entry.lang === lang)) {
        fail(`missing generated capture ${view.name}/${lang}`)
      }
    }
  }

  await writeFile(
    join(OUT_DIR, 'captures.generated.json'),
    `${JSON.stringify(
      {
        generatedBy: 'scripts/site-captures.mjs',
        externalSource: 'retired: https://mcp-aio.freebuff.site/captures-tmp',
        sourceDir: rel(SHOTS_DIR),
        languages: LANGS,
        views: VIEWS.map((view) => view.name),
        hero: heroResults.map((entry) => ({
          lang: entry.lang,
          source: rel(entry.path),
          width: entry.width,
          height: entry.height,
          bytes: entry.bytesLength,
          sha256: entry.sha256,
        })),
        captures,
      },
      null,
      2,
    )}\n`,
  )

  console.log(
    `site-captures: ${captures.length} valid PNG captures (${VIEWS.length} views x ${LANGS.length} languages) generated in ${rel(OUT_DIR)}; ${heroResults.length} valid localized hero PNGs; languages ${LANGS.join(', ')}`,
  )
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : String(error))
  process.exit(1)
})
