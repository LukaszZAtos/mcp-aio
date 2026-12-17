/**
 * Root site console gallery data suite: the canonical manifest and the six
 * lazy language slices must agree, every shot file must match its checksum
 * and size, the six new views (quality, learning, search, feedback, discovery
 * and deliveries) must exist for all six languages in the default phosphor
 * theme, and the gallery copy must carry localized group labels and
 * descriptions with no fallback to Polish or English. The discovery and
 * deliveries tile copy is checked against the R101 and R109 evidence in the
 * repository, and the real ConsoleGallery component is rendered in all six
 * languages to verify the lazy image markup, localized title, description and
 * alt text, srcset and dimensions.
 *
 * Run from console/:
 *   npx tsx tests/site-gallery-data.test.ts
 */
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { access, readFile, stat, symlink } from 'node:fs/promises'
import { unlinkSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..')

// CI installs dependencies only under console/, while this suite renders the
// root site modules. Link console/node_modules at the repository root when a
// root install is not present so React resolves for the root site imports.
const rootNodeModules = join(root, 'node_modules')
try {
  await access(rootNodeModules)
} catch {
  await symlink(join(root, 'console', 'node_modules'), rootNodeModules, process.platform === 'win32' ? 'junction' : 'dir')
  process.once('exit', () => {
    try {
      unlinkSync(rootNodeModules)
    } catch {
      // The link is already gone; nothing to clean up.
    }
  })
}

type Lang = 'pl' | 'en' | 'de' | 'es' | 'fr' | 'uk'
const LANGS: Lang[] = ['pl', 'en', 'de', 'es', 'fr', 'uk']
const THEMES = ['phosphor', 'paper', 'graphite', 'sand', 'nord', 'contrast', 'solarized', 'pastel']
const ROUTES = ['overview', 'costs', 'audit']
const NEW_VIEW_ROUTES = ['quality', 'learning', 'search', 'feedback', 'discovery', 'deliveries']
const NEW_VIEW_THEME = 'phosphor'
const SERVER_INFO = 'io.github.LukaszZAtos/agent-env'
const CATALOG_SPEC_VERSION = '0.9'
const FEEDBACK_MEDIA_TYPE = 'application/json'
const EXTENSION_IDS = [
  'io.modelcontextprotocol/skills',
  'io.modelcontextprotocol/tasks',
  'io.modelcontextprotocol/events',
]
const EXTENSION_KEYS = [
  'discovery.extension.skills',
  'discovery.extension.tasks',
  'discovery.extension.events',
]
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

function localeValue(source: string, key: string): string {
  const escaped = key.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  const match = source.match(new RegExp(`^\\s*'${escaped}':\\s*'((?:\\\\.|[^'\\\\])*)',?\\s*$`, 'm'))
  assert.ok(match, `console locale has ${key}`)
  return match![1]!.replace(/\\(['"\\])/g, '$1')
}

async function main(): Promise<void> {
  const pkg = JSON.parse(await readFile(join(root, 'console', 'package.json'), 'utf8')) as { version: string }
  const manifest = JSON.parse(
    await readFile(join(root, 'src', 'console-gallery.generated.json'), 'utf8'),
  ) as Manifest

  // Discovery tile copy must agree with the R101 evidence in the repository.
  const serverIdentity = await readFile(
    join(root, 'console', 'agent-env-mcp-server', 'src', 'lib', 'server-identity.ts'),
    'utf8',
  )
  assert.ok(serverIdentity.includes(`export const SERVER_CARD_NAME = '${SERVER_INFO}'`), 'server card name evidence')
  assert.ok(
    serverIdentity.includes(`export const AI_CATALOG_SPEC_VERSION = '${CATALOG_SPEC_VERSION}'`),
    'AI catalog specVersion evidence',
  )
  for (const [constant, id] of [
    ['SKILLS_EXTENSION_ID', EXTENSION_IDS[0]],
    ['TASKS_EXTENSION_ID', EXTENSION_IDS[1]],
    ['EVENTS_EXTENSION_ID', EXTENSION_IDS[2]],
  ]) {
    assert.ok(serverIdentity.includes(`export const ${constant} = '${id}'`), `${constant} evidence`)
  }
  const wellKnown = await readFile(join(root, 'console', 'src', 'server', 'well-known.ts'), 'utf8')
  assert.ok(
    wellKnown.includes(`export const AGENT_FEEDBACK_MEDIA_TYPE = '${FEEDBACK_MEDIA_TYPE}'`),
    'feedback endpoint media type evidence',
  )
  const discoveryServer = await readFile(join(root, 'console', 'src', 'server', 'discovery.ts'), 'utf8')
  assert.match(discoveryServer, /if-none-match/i, 'discovery probe checks If-None-Match')
  assert.ok(discoveryServer.includes('BAD_ACCEPT_HEADER'), 'discovery probe checks bad Accept')
  assert.ok(discoveryServer.includes("'/server-card'") || discoveryServer.includes('SERVER_CARD_PATH'))
  const discoveryViewSource = await readFile(
    join(root, 'console', 'src', 'views', 'DiscoveryView.tsx'),
    'utf8',
  )
  assert.ok(discoveryViewSource.includes('id="discovery-raw"'), 'Discovery view has raw JSON details')
  assert.ok(discoveryViewSource.includes('copyTextSafe(rawJson)'), 'Discovery view copies raw JSON')
  assert.ok(discoveryViewSource.includes('discovery.raw.copy'), 'Discovery view has the copy label')
  const serverSource = await readFile(join(root, 'console', 'server.ts'), 'utf8')
  assert.ok(serverSource.includes("app.get('/api/discovery'"), 'GET /api/discovery route evidence')

  // Deliveries tile copy must agree with the R109 evidence in the repository.
  const deliveriesDoc = await readFile(join(root, 'console', 'docs', 'deliveries.md'), 'utf8')
  const eventsDoc = await readFile(join(root, 'console', 'docs', 'events.md'), 'utf8')
  for (const marker of [
    'GET /api/events/deliveries',
    'POST /api/events/replay',
    'before `limit`',
    'byResult',
    'outcome',
    'subscriptionId',
    'cursor',
    'content',
    'URLs',
    'secrets',
    'headers',
    'dialog',
    'msg_replay_…',
    'replay: true',
    'AGENT_ENV_EVENTS_WEBHOOK_ENABLED=0',
  ]) {
    assert.ok(deliveriesDoc.includes(marker), `deliveries.md documents ${marker}`)
  }
  for (const marker of [
    'events/deliveries',
    'events/replay',
    'notifications/events/list_changed',
    'byResult',
    'msg_replay_',
    'replay: true',
  ]) {
    assert.ok(eventsDoc.includes(marker), `events.md documents ${marker}`)
  }
  const deliveriesLib = await readFile(join(root, 'console', 'src', 'lib', 'deliveries.ts'), 'utf8')
  assert.ok(deliveriesLib.includes("DELIVERIES_PATH = '/api/events/deliveries'"), 'deliveries list path evidence')
  assert.ok(deliveriesLib.includes("DELIVERIES_REPLAY_PATH = '/api/events/replay'"), 'deliveries replay path evidence')
  assert.ok(
    deliveriesLib.includes("DELIVERIES_SUBSCRIPTIONS_PATH = '/api/events/subscriptions'"),
    'deliveries subscriptions path evidence',
  )
  const deliveriesView = await readFile(join(root, 'console', 'src', 'views', 'DeliveriesView.tsx'), 'utf8')
  for (const marker of [
    'deliveries.summary.byResult',
    'deliveries.filters.outcome',
    'deliveries.filters.subscription',
    'deliveries.filters.limit',
    'deliveries.replay.title',
    'deliveries.replay.button',
    'deliveries.row.replayBadge',
    'deliveries.disabled.title',
    'deliveries.note',
    'role="dialog"',
    'msg_replay_',
  ]) {
    assert.ok(deliveriesView.includes(marker), `DeliveriesView has ${marker}`)
  }
  const deliveriesServer = await readFile(join(root, 'console', 'src', 'server', 'event-deliveries.ts'), 'utf8')
  assert.ok(deliveriesServer.includes('sanitizeDelivery'), 'deliveries server sanitizes rows')
  const webhooksStore = await readFile(
    join(root, 'console', 'agent-env-mcp-server', 'src', 'store', 'webhooks.ts'),
    'utf8',
  )
  assert.ok(webhooksStore.includes('msg_replay_'), 'webhook store creates msg_replay_ ids')
  assert.ok(serverSource.includes("app.get('/api/events/deliveries'"), 'GET /api/events/deliveries route evidence')
  assert.ok(serverSource.includes("app.post('/api/events/replay'"), 'POST /api/events/replay route evidence')

  const consoleLocales: Record<string, Record<string, string>> = {}
  for (const lang of LANGS) {
    const locale = await readFile(join(root, 'console', 'src', 'lib', 'locales', `${lang}.ts`), 'utf8')
    consoleLocales[lang] = {
      navDiscovery: localeValue(locale, 'nav.discovery'),
      title: localeValue(locale, 'discovery.title'),
      navDeliveries: localeValue(locale, 'nav.deliveries'),
      deliveriesTitle: localeValue(locale, 'deliveries.title'),
      skills: localeValue(locale, EXTENSION_KEYS[0]!),
      tasks: localeValue(locale, EXTENSION_KEYS[1]!),
      events: localeValue(locale, EXTENSION_KEYS[2]!),
    }
  }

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

  for (const shot of manifest.newViews.filter((item) => item.route === 'discovery')) {
    const locale = consoleLocales[shot.lang]!
    assert.equal(shot.theme, NEW_VIEW_THEME)
    assert.equal(shot.heading, locale.title, `${shot.id}: heading matches the console discovery title`)
    assert.ok(shot.alt.includes(SERVER_INFO), `${shot.id}: alt names serverInfo`)
    assert.ok(shot.alt.includes(manifest.version), `${shot.id}: alt has the card version`)
    assert.ok(shot.alt.includes(CATALOG_SPEC_VERSION), `${shot.id}: alt has the catalog specVersion`)
    assert.ok(shot.alt.includes('specVersion'), `${shot.id}: alt names specVersion`)
    assert.ok(shot.alt.includes('remotes'), `${shot.id}: alt names remotes`)
    assert.ok(shot.alt.includes('ETag/304/406'), `${shot.id}: alt names ETag/304/406`)
    assert.ok(shot.alt.includes(FEEDBACK_MEDIA_TYPE), `${shot.id}: alt names the feedback media type`)
    assert.ok(shot.alt.includes('/api/discovery'), `${shot.id}: alt names GET /api/discovery`)
    assert.ok(shot.alt.includes('JSON'), `${shot.id}: alt names raw JSON copy`)
    for (const label of [locale.skills, locale.tasks, locale.events]) {
      assert.ok(shot.alt.includes(label), `${shot.id}: alt names extension ${label}`)
    }
  }

  for (const shot of manifest.newViews.filter((item) => item.route === 'deliveries')) {
    const locale = consoleLocales[shot.lang]!
    assert.equal(shot.theme, NEW_VIEW_THEME)
    assert.equal(shot.heading, locale.deliveriesTitle, `${shot.id}: heading matches the console deliveries title`)
    for (const marker of ['GET /api/events/deliveries', 'byResult', 'msg_replay_', 'replay: true', 'webhook-id', 'URL']) {
      assert.ok(shot.alt.includes(marker), `${shot.id}: alt names ${marker}`)
    }
    assert.match(shot.alt, /limit|limite|límite|ліміт/i, `${shot.id}: alt names the limit`)
    assert.match(shot.alt, /cursor|kursor|curseur|курсор/i, `${shot.id}: alt names cursor pagination`)
    assert.match(shot.alt, /content|treść|treści|inhalt|contenido|contenu|вміст/i, `${shot.id}: alt names content`)
    assert.match(shot.alt, /headers|nagłówk|header|cabeceras|en-têtes|заголовк/i, `${shot.id}: alt names headers`)
    assert.match(shot.alt, /secrets|sekret|geheimnis|secretos|секрет/i, `${shot.id}: alt names secrets`)
  }

  for (const lang of LANGS) {
    const shots = manifest.shots.filter((shot) => shot.lang === lang)
    const newViews = manifest.newViews.filter((shot) => shot.lang === lang)
    assert.equal(shots.length, 24, `${lang} has 24 theme shots`)
    assert.equal(newViews.length, 6, `${lang} has 6 new views`)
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
      discovery: routeBlock.match(/discovery: '([^']+)'/)?.[1] ?? '',
      deliveries: routeBlock.match(/deliveries: '([^']+)'/)?.[1] ?? '',
      qualityDescription: descriptionBlock.match(/quality: '([^']+)'/)?.[1] ?? '',
      learningDescription: descriptionBlock.match(/learning: '([^']+)'/)?.[1] ?? '',
      searchDescription: descriptionBlock.match(/search: '([^']+)'/)?.[1] ?? '',
      feedbackDescription: descriptionBlock.match(/feedback: '([^']+)'/)?.[1] ?? '',
      discoveryDescription: descriptionBlock.match(/discovery: '([^']+)'/)?.[1] ?? '',
      deliveriesDescription: descriptionBlock.match(/deliveries: '([^']+)'/)?.[1] ?? '',
    }
    for (const [key, value] of Object.entries(copyValues[code]!)) {
      assert.ok(value.trim(), `${code} copy has non-empty ${key}`)
    }
    assert.equal(
      copyValues[code]!.discovery,
      consoleLocales[code]!.navDiscovery,
      `${code} discovery route name matches the console navigation`,
    )
    assert.equal(
      copyValues[code]!.deliveries,
      consoleLocales[code]!.navDeliveries,
      `${code} deliveries route name matches the console navigation`,
    )
    assert.ok(
      copyValues[code]!.qualityDescription!.includes('control12'),
      `${code} quality tile description matches the current control12 measurement`,
    )
    assert.ok(copyValues[code]!.feedbackDescription!.includes('GET /api/feedback'), `${code} feedback tile description names GET /api/feedback`)
    assert.match(copyValues[code]!.feedbackDescription!, /type|typ|tipo|тип/i, `${code} feedback tile description names the type filter`)
    for (const marker of [
      SERVER_INFO,
      manifest.version,
      CATALOG_SPEC_VERSION,
      'specVersion',
      'remotes',
      FEEDBACK_MEDIA_TYPE,
      'GET /api/discovery',
      'ETag/304/406',
      'JSON',
    ]) {
      assert.ok(
        copyValues[code]!.discoveryDescription!.includes(marker),
        `${code} discovery tile description names ${marker}`,
      )
    }
    for (const label of [
      consoleLocales[code]!.skills,
      consoleLocales[code]!.tasks,
      consoleLocales[code]!.events,
    ]) {
      assert.ok(
        copyValues[code]!.discoveryDescription!.includes(label),
        `${code} discovery tile description names extension ${label}`,
      )
    }
    for (const marker of [
      'GET /api/events/deliveries',
      'byResult',
      'msg_replay_',
      'replay: true',
      'AGENT_ENV_EVENTS_WEBHOOK_ENABLED=0',
      'URL',
    ]) {
      assert.ok(
        copyValues[code]!.deliveriesDescription!.includes(marker),
        `${code} deliveries tile description names ${marker}`,
      )
    }
    assert.match(copyValues[code]!.deliveriesDescription!, /outcome|wynik|ergebnis|resultado|résultat|результат/i, `${code} deliveries tile description names the outcome filter`)
    assert.match(copyValues[code]!.deliveriesDescription!, /subscription|subskrypcj|abonnement|suscripción|підписк/i, `${code} deliveries tile description names the subscription filter`)
    assert.match(copyValues[code]!.deliveriesDescription!, /limit|limite|límite|ліміт/i, `${code} deliveries tile description names the limit`)
    assert.match(copyValues[code]!.deliveriesDescription!, /cursor|kursor|curseur|курсор/i, `${code} deliveries tile description names cursor pagination`)
    assert.match(copyValues[code]!.deliveriesDescription!, /content|treść|treści|inhalt|contenido|contenu|вміст/i, `${code} deliveries tile description names content`)
    assert.match(copyValues[code]!.deliveriesDescription!, /headers|nagłówk|header|cabeceras|en-têtes|заголовк/i, `${code} deliveries tile description names headers`)
    assert.match(copyValues[code]!.deliveriesDescription!, /secrets|sekret|geheimnis|secretos|секрет/i, `${code} deliveries tile description names secrets`)
    assert.match(copyValues[code]!.deliveriesDescription!, /dialog|diálog|діалог/i, `${code} deliveries tile description names the confirmation dialog`)
    assert.match(copyValues[code]!.deliveriesDescription!, /replay|wiederhol|odtwórz|repetición|rejeu|повтор/i, `${code} deliveries tile description names manual replay`)
    assert.match(copyValues[code]!.deliveriesDescription!, /disabled|deaktiviert|wyłącz|desactivad|désactiv|вимкн/i, `${code} deliveries tile description names the disabled state`)
    assert.ok(copyValues[code]!.countLabel!.includes('24'), `${code} countLabel has 24 theme shots`)
    assert.ok(copyValues[code]!.countLabel!.includes('6'), `${code} countLabel has 6 new views`)
    assert.ok(
      !/\b(?:2|4|5)\s+(?:nowe|new|neue|nuevas|nouvelles|нові|нових)/u.test(copyValues[code]!.countLabel!),
      `${code} countLabel does not still say 2, 4 or 5 new views`,
    )
  }
  for (const code of LANGS.filter((lang) => lang !== 'pl')) {
    for (const key of [
      'group',
      'quality',
      'learning',
      'search',
      'feedback',
      'discovery',
      'deliveries',
      'qualityDescription',
      'learningDescription',
      'searchDescription',
      'feedbackDescription',
      'discoveryDescription',
      'deliveriesDescription',
    ]) {
      assert.notEqual(
        copyValues[code]![key],
        copyValues.pl![key],
        `${code} ${key} is not a Polish fallback`,
      )
    }
    for (const key of ['deliveries', 'deliveriesDescription']) {
      assert.ok(
        !/[ąćęłńśźż]/i.test(copyValues[code]![key]!),
        `${code} ${key} contains no Polish diacritics`,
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

  // Real render of the gallery in all six site languages.
  const { JSDOM } = await import('jsdom')
  const requireRoot = createRequire(join(root, 'package.json'))
  const reactRoot = requireRoot('react') as typeof import('react')
  const { act, createElement } = reactRoot
  Object.defineProperty(globalThis, 'React', { value: reactRoot, configurable: true, writable: true })
  const dom = new JSDOM('<!doctype html><html lang="en"><body><div id="root"></div></body></html>', {
    url: 'http://127.0.0.1:3000/?lang=en',
    pretendToBeVisual: true,
  })
  const win = dom.window as unknown as Window & typeof globalThis
  for (const key of [
    'window',
    'document',
    'navigator',
    'HTMLElement',
    'HTMLInputElement',
    'Element',
    'Node',
    'Event',
    'MouseEvent',
    'KeyboardEvent',
    'requestAnimationFrame',
    'cancelAnimationFrame',
  ]) {
    Object.defineProperty(globalThis, key, { value: (win as unknown as Record<string, unknown>)[key], configurable: true, writable: true })
  }
  ;(globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true
  const { createRoot } = requireRoot('react-dom/client') as typeof import('react-dom/client')
  const { I18nProvider } = await import('../../src/i18n/index.tsx')
  const { ConsoleGallery } = await import('../../src/components/ConsoleGallery.tsx')
  const baseCopy = {
    en: (await import('../../src/i18n/en.ts')).en,
    pl: (await import('../../src/i18n/pl.ts')).pl,
    de: (await import('../../src/i18n/de.ts')).de,
    es: (await import('../../src/i18n/es.ts')).es,
    fr: (await import('../../src/i18n/fr.ts')).fr,
    uk: (await import('../../src/i18n/uk.ts')).uk,
  }
  const galleryCopy = {
    en: (await import('../../src/i18n/copy/lazy-en.ts')).lazyEn.console.gallery,
    pl: (await import('../../src/i18n/copy/lazy-pl.ts')).lazyPl.console.gallery,
    de: (await import('../../src/i18n/copy/lazy-de.ts')).lazyDe.console.gallery,
    es: (await import('../../src/i18n/copy/lazy-es.ts')).lazyEs.console.gallery,
    fr: (await import('../../src/i18n/copy/lazy-fr.ts')).lazyFr.console.gallery,
    uk: (await import('../../src/i18n/copy/lazy-uk.ts')).lazyUk.console.gallery,
  }
  for (const lang of LANGS) {
    const container = win.document.createElement('div')
    win.document.body.appendChild(container)
    const rootEl = createRoot(container)
    await act(async () => {
      rootEl.render(
        createElement(I18nProvider, {
          initial: { lang, t: baseCopy[lang] },
          children: createElement(ConsoleGallery, { copy: galleryCopy[lang] }),
        }),
      )
      await new Promise((resolve) => setTimeout(resolve, 150))
    })
    for (
      let attempt = 0;
      attempt < 40 && container.querySelectorAll('[data-new-view]').length !== NEW_VIEW_ROUTES.length;
      attempt++
    ) {
      await act(async () => {
        await new Promise((resolve) => setTimeout(resolve, 25))
      })
    }
    const tiles = Array.from(container.querySelectorAll('[data-gallery-new-views] figure[data-new-view]'))
    assert.equal(tiles.length, NEW_VIEW_ROUTES.length, `${lang}: six new view tiles render`)
    const discoveryTile = container.querySelector('[data-new-view="discovery"]') as HTMLElement | null
    assert.ok(discoveryTile, `${lang}: discovery tile renders`)
    const discoveryShot = manifest.newViews.find((shot) => shot.lang === lang && shot.route === 'discovery')
    assert.ok(discoveryShot, `${lang}: discovery shot exists in the manifest`)
    assert.equal(discoveryTile!.getAttribute('data-shot'), discoveryShot!.id)
    assert.equal(discoveryTile!.getAttribute('data-theme'), NEW_VIEW_THEME)
    assert.equal(discoveryTile!.getAttribute('data-version'), manifest.version)
    assert.equal(discoveryTile!.getAttribute('data-capture-lang'), lang)
    const image = discoveryTile!.querySelector('img') as HTMLImageElement | null
    assert.ok(image, `${lang}: discovery tile has an image`)
    assert.equal(image!.getAttribute('loading'), 'lazy', `${lang}: discovery image is lazy`)
    assert.equal(image!.getAttribute('width'), '2880', `${lang}: discovery image width prevents CLS`)
    assert.equal(image!.getAttribute('height'), '1800', `${lang}: discovery image height prevents CLS`)
    assert.equal(image!.getAttribute('alt'), discoveryShot!.alt, `${lang}: discovery alt matches evidence copy`)
    assert.equal(image!.getAttribute('src'), discoveryShot!.files['1280'], `${lang}: discovery 1280px source`)
    assert.equal(
      image!.getAttribute('srcset'),
      `${discoveryShot!.files['640']} 640w, ${discoveryShot!.files['1280']} 1280w`,
      `${lang}: discovery srcset has both WebP widths`,
    )
    assert.equal(image!.getAttribute('decoding'), 'async')
    const tileText = discoveryTile!.textContent ?? ''
    assert.ok(tileText.includes(copyValues[lang]!.discovery!), `${lang}: discovery title renders`)
    assert.ok(tileText.includes(copyValues[lang]!.discoveryDescription!), `${lang}: discovery description renders`)
    assert.ok(tileText.includes(SERVER_INFO), `${lang}: rendered description names serverInfo`)
    const deliveriesTile = container.querySelector('[data-new-view="deliveries"]') as HTMLElement | null
    assert.ok(deliveriesTile, `${lang}: deliveries tile renders`)
    const deliveriesShot = manifest.newViews.find((shot) => shot.lang === lang && shot.route === 'deliveries')
    assert.ok(deliveriesShot, `${lang}: deliveries shot exists in the manifest`)
    assert.equal(deliveriesTile!.getAttribute('data-shot'), deliveriesShot!.id)
    assert.equal(deliveriesTile!.getAttribute('data-theme'), NEW_VIEW_THEME)
    assert.equal(deliveriesTile!.getAttribute('data-version'), manifest.version)
    assert.equal(deliveriesTile!.getAttribute('data-capture-lang'), lang)
    const deliveriesImage = deliveriesTile!.querySelector('img') as HTMLImageElement | null
    assert.ok(deliveriesImage, `${lang}: deliveries tile has an image`)
    assert.equal(deliveriesImage!.getAttribute('loading'), 'lazy', `${lang}: deliveries image is lazy`)
    assert.equal(deliveriesImage!.getAttribute('width'), '2880', `${lang}: deliveries image width prevents CLS`)
    assert.equal(deliveriesImage!.getAttribute('height'), '1800', `${lang}: deliveries image height prevents CLS`)
    assert.equal(deliveriesImage!.getAttribute('alt'), deliveriesShot!.alt, `${lang}: deliveries alt matches evidence copy`)
    assert.equal(deliveriesImage!.getAttribute('src'), deliveriesShot!.files['1280'], `${lang}: deliveries 1280px source`)
    assert.equal(
      deliveriesImage!.getAttribute('srcset'),
      `${deliveriesShot!.files['640']} 640w, ${deliveriesShot!.files['1280']} 1280w`,
      `${lang}: deliveries srcset has both WebP widths`,
    )
    assert.equal(deliveriesImage!.getAttribute('decoding'), 'async')
    const deliveriesText = deliveriesTile!.textContent ?? ''
    assert.ok(deliveriesText.includes(copyValues[lang]!.deliveries!), `${lang}: deliveries title renders`)
    assert.ok(deliveriesText.includes(copyValues[lang]!.deliveriesDescription!), `${lang}: deliveries description renders`)
    for (const marker of ['GET /api/events/deliveries', 'byResult', 'msg_replay_', 'replay: true', 'AGENT_ENV_EVENTS_WEBHOOK_ENABLED=0']) {
      assert.ok(deliveriesText.includes(marker), `${lang}: rendered deliveries description names ${marker}`)
    }
    if (lang !== 'pl') {
      const visible = `${container.textContent ?? ''} ${Array.from(container.querySelectorAll('img'))
        .map((item) => item.getAttribute('alt') ?? '')
        .join(' ')}`
      assert.ok(!/[ąćęłńśźż]/i.test(visible), `${lang}: rendered gallery contains no Polish diacritics`)
    }
    rootEl.unmount()
    container.remove()
  }

  console.log(
    'site gallery data tests passed: 144 theme shots + 36 new views (6 languages), 360 WebP files, six localized copies, discovery and deliveries evidence and rendered lazy tiles',
  )
}

main().catch((error) => {
  console.error(error)
  process.exit(1)
})
