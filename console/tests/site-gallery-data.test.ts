/**
 * Root site console gallery data suite: the canonical manifest and the six
 * lazy language slices must agree, every shot file must match its checksum
 * and size, the four new views (quality, learning, search and feedback) must
 * exist for all six languages in the default phosphor theme, and the gallery copy must carry
 * localized group labels and descriptions with no fallback to Polish or
 * English.
 *
 * Run from console/:
 *   npx tsx tests/site-gallery-data.test.ts
 */
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFile, stat } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..')

const LANGS = ['pl', 'en', 'de', 'es', 'fr', 'uk']
const THEMES = ['phosphor', 'paper', 'graphite', 'sand', 'nord', 'contrast', 'solarized', 'pastel']
const ROUTES = ['overview', 'costs', 'audit']
const NEW_VIEW_ROUTES = ['quality', 'learning', 'search', 'feedback']
const NEW_VIEW_THEME = 'phosphor'
const ALT_MARKERS: Record<string, string> = {
  pl: 'Zrzut konsoli MCP-AIO w motywie ',
  en: 'Screenshot of the MCP-AIO console in the ',
  de: 'Screenshot der MCP-AIO-Konsole im Theme ',
  es: 'Captura de la consola MCP-AIO con el tema ',
  fr: 'Capture de la console MCP-AIO avec le thème ',
  uk: 'Знімок консолі MCP-AIO у темі ',
}

type Output = { file: string; bytes: number; sha256: string; width: number; height: number }
type Shot = {
  id: string
  lang: string
  theme: string
  route: string
  version: string
  width: number
  height: number
  widths: number[]
  folder: string
  files: Record<string, string>
  outputs: Record<string, Output>
  sha256: string
  capturedAt: string
  heading: string
  alt: string
}
type Manifest = {
  generatedBy: string
  capturedAt: string
  version: string
  langs: string[]
  viewport: { width: number; height: number; deviceScaleFactor: number }
  themes: string[]
  routes: string[]
  newViewTheme: string
  newViewRoutes: string[]
  shots: Shot[]
  newViews: Shot[]
}

async function main(): Promise<void> {
  const pkg = JSON.parse(await readFile(join(root, 'console', 'package.json'), 'utf8')) as { version: string }
  const manifest = JSON.parse(
    await readFile(join(root, 'src', 'console-gallery.generated.json'), 'utf8'),
  ) as Manifest

  assert.equal(manifest.generatedBy, 'scripts/capture-console-gallery.mjs')
  assert.equal(manifest.version, pkg.version, 'gallery version matches the console version')
  assert.deepEqual(manifest.langs, LANGS)
  assert.deepEqual(manifest.themes, THEMES)
  assert.deepEqual(manifest.routes, ROUTES)
  assert.equal(manifest.newViewTheme, NEW_VIEW_THEME, 'new views use the default phosphor theme')
  assert.deepEqual(manifest.newViewRoutes, NEW_VIEW_ROUTES)
  assert.deepEqual(manifest.viewport, { width: 1440, height: 900, deviceScaleFactor: 2 })
  assert.equal(manifest.shots.length, LANGS.length * THEMES.length * ROUTES.length)
  assert.equal(manifest.newViews.length, LANGS.length * NEW_VIEW_ROUTES.length)

  const allShots = [...manifest.shots, ...manifest.newViews]
  const ids = new Set<string>()
  const alts = new Set<string>()
  for (const shot of allShots) {
    assert.equal(shot.width, 2880)
    assert.equal(shot.height, 1800)
    assert.deepEqual(shot.widths, [640, 1280])
    assert.equal(shot.version, manifest.version)
    assert.equal(shot.id, `${shot.lang}-${shot.theme}-${shot.route}`)
    assert.ok(!ids.has(shot.id), `duplicate gallery id ${shot.id}`)
    ids.add(shot.id)
    assert.ok(shot.alt.startsWith(ALT_MARKERS[shot.lang] ?? '\u0000'), `${shot.id}: localized alt marker`)
    assert.ok(shot.alt.includes(manifest.version), `${shot.id}: alt has the version`)
    assert.ok(shot.alt.includes(shot.lang.toUpperCase()), `${shot.id}: alt has the capture language`)
    assert.ok(!alts.has(shot.alt), `${shot.id}: unique alt text`)
    alts.add(shot.alt)
    assert.match(shot.sha256, /^[0-9a-f]{64}$/)
    assert.equal(shot.folder, shot.sha256.slice(0, 12))
    for (const width of [640, 1280]) {
      const file = shot.files[String(width)]
      const output = shot.outputs[String(width)]
      assert.ok(file && output, `${shot.id}: ${width}w entry`)
      assert.equal(file, `/images/gallery/${shot.folder}/${shot.lang}-${shot.theme}-${shot.route}-${width}.webp`)
      assert.equal(output.file, `${shot.lang}-${shot.theme}-${shot.route}-${width}.webp`)
      assert.equal(output.width, width)
      assert.equal(output.height, Math.round((width * 10) / 16))
      const bytes = await readFile(join(root, 'public', file.replace(/^\//, '')))
      assert.equal(bytes.length, output.bytes, `${shot.id}: ${width}w bytes`)
      assert.equal(createHash('sha256').update(bytes).digest('hex'), output.sha256, `${shot.id}: ${width}w hash`)
      assert.ok((await stat(join(root, 'public', file.replace(/^\//, '')))).isFile())
    }
  }

  for (const lang of LANGS) {
    const shots = manifest.shots.filter((shot) => shot.lang === lang)
    const newViews = manifest.newViews.filter((shot) => shot.lang === lang)
    assert.equal(shots.length, 24, `${lang} has 24 theme shots`)
    assert.equal(newViews.length, 4, `${lang} has 4 new views`)
    for (const theme of THEMES) {
      for (const route of ROUTES) {
        assert.ok(
          shots.some((shot) => shot.theme === theme && shot.route === route),
          `${lang} has ${theme}/${route}`,
        )
      }
    }
    for (const route of NEW_VIEW_ROUTES) {
      const view = newViews.find((shot) => shot.route === route)
      assert.ok(view, `${lang} has the ${route} new view`)
      assert.equal(view!.theme, NEW_VIEW_THEME)
      assert.notEqual(view!.heading, '', `${lang}/${route} heading is not empty`)
    }
    const slice = JSON.parse(
      await readFile(join(root, 'src', 'console-gallery-data', `gallery-${lang}.json`), 'utf8'),
    ) as Partial<Manifest> & { lang?: string; shots?: Shot[]; newViews?: Shot[] }
    assert.equal(slice.lang, lang)
    assert.equal(slice.version, manifest.version)
    assert.equal(slice.generatedBy, manifest.generatedBy)
    assert.deepEqual(slice.themes, THEMES)
    assert.deepEqual(slice.routes, ROUTES)
    assert.equal(slice.newViewTheme, NEW_VIEW_THEME)
    assert.deepEqual(slice.newViewRoutes, NEW_VIEW_ROUTES)
    assert.deepEqual(slice.shots, shots, `${lang} slice shots match the canonical manifest`)
    assert.deepEqual(slice.newViews, newViews, `${lang} slice new views match the canonical manifest`)
  }

  // Every language copy carries its own new-view labels and descriptions.
  const copyValues: Record<string, Record<string, string>> = {}
  for (const code of LANGS) {
    const copy = await readFile(join(root, 'src', 'i18n', 'copy', `lazy-${code}.ts`), 'utf8')
    const start = copy.indexOf('    gallery: {')
    assert.ok(start >= 0, `${code} copy has the gallery block`)
    const end = copy.indexOf('\n    },', start)
    assert.ok(end > start, `${code} gallery block ends`)
    const block = copy.slice(start, end)
    const read = (pattern: RegExp, label: string): string => {
      const value = block.match(pattern)?.[1]
      assert.ok(value && value.trim(), `${code} copy has ${label}`)
      return value!
    }
    const routeNamesStart = block.indexOf('routeNames: {')
    const descriptionsStart = block.indexOf('newViewDescriptions: {')
    const captionStart = block.indexOf('caption:')
    assert.ok(routeNamesStart >= 0 && descriptionsStart > routeNamesStart && captionStart > descriptionsStart)
    const routeBlock = block.slice(routeNamesStart, descriptionsStart)
    const descriptionBlock = block.slice(descriptionsStart, captionStart)
    copyValues[code] = {
      countLabel: read(/countLabel: '([^']+)'/, 'countLabel'),
      group: read(/newViewsGroup: '([^']+)'/, 'newViewsGroup'),
      quality: routeBlock.match(/quality: '([^']+)'/)?.[1] ?? '',
      learning: routeBlock.match(/learning: '([^']+)'/)?.[1] ?? '',
      search: routeBlock.match(/search: '([^']+)'/)?.[1] ?? '',
      feedback: routeBlock.match(/feedback: '([^']+)'/)?.[1] ?? '',
      qualityDescription: descriptionBlock.match(/quality: '([^']+)'/)?.[1] ?? '',
      learningDescription: descriptionBlock.match(/learning: '([^']+)'/)?.[1] ?? '',
      searchDescription: descriptionBlock.match(/search: '([^']+)'/)?.[1] ?? '',
      feedbackDescription: descriptionBlock.match(/feedback: '([^']+)'/)?.[1] ?? '',
    }
    for (const [key, value] of Object.entries(copyValues[code]!)) {
      assert.ok(value.trim(), `${code} copy has non-empty ${key}`)
    }
    assert.ok(
      copyValues[code]!.qualityDescription!.includes('control12'),
      `${code} quality tile description matches the current control12 measurement`,
    )
    assert.ok(copyValues[code]!.feedbackDescription!.includes('GET /api/feedback'), `${code} feedback tile description names GET /api/feedback`)
    assert.match(copyValues[code]!.feedbackDescription!, /type|typ|tipo|тип/i, `${code} feedback tile description names the type filter`)
    assert.ok(copyValues[code]!.countLabel!.includes('24'), `${code} countLabel has 24 theme shots`)
    assert.ok(copyValues[code]!.countLabel!.includes('4'), `${code} countLabel has 4 new views`)
    assert.ok(
      !/\b2\s+(?:nowe|new|neue|nuevas|nouvelles|нові)/u.test(copyValues[code]!.countLabel!),
      `${code} countLabel does not still say 2 new views`,
    )
  }
  for (const code of LANGS.filter((lang) => lang !== 'pl')) {
    for (const key of ['group', 'quality', 'learning', 'search', 'feedback', 'qualityDescription', 'learningDescription', 'searchDescription', 'feedbackDescription']) {
      assert.notEqual(
        copyValues[code]![key],
        copyValues.pl![key],
        `${code} ${key} is not a Polish fallback`,
      )
    }
  }
  for (const route of NEW_VIEW_ROUTES) {
    const headings = new Set(
      manifest.newViews.map((shot) => shot.alt.replace(/\d+\.\d+\.\d+.*$/, '')),
    )
    assert.ok(headings.size === manifest.newViews.length, 'new view alt text is localized per language and route')
    assert.ok(
      manifest.newViews.some((shot) => shot.route === route && shot.lang === 'en'),
      `English ${route} new view exists`,
    )
  }

  const component = await readFile(join(root, 'src', 'components', 'ConsoleGallery.tsx'), 'utf8')
  assert.ok(component.includes('data-gallery-new-views'))
  assert.ok(component.includes('newViews'))
  assert.ok(component.includes('loading="lazy"'))
  assert.ok(component.includes('srcSetNew'))
  assert.ok(component.includes('slice.newViews.length === 0'), 'a missing new-view slice fails visibly')
  for (const code of LANGS) {
    assert.ok(
      component.includes(`import('../console-gallery-data/gallery-${code}.json')`),
      `${code} slice is a static import`,
    )
  }
  assert.ok(!component.includes('===\'pl\'') && !component.includes("=== 'pl'"), 'no Polish fallback in the gallery')
  assert.ok(component.includes('newViewDescriptions'), 'tiles show localized descriptions')

  console.log(
    'site gallery data tests passed: 144 theme shots + 24 new views (6 languages), 336 WebP files, six localized copies',
  )
}

main().catch((error) => {
  console.error(error)
  process.exit(1)
})
