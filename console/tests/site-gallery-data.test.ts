/**
 * Root site console gallery data suite: the canonical manifest and the six
 * lazy language slices must agree, every shot file must match its checksum
 * and size, the eight new views (healthCost, quality, learning, search,
 * feedback, feedbackReview, discovery and deliveries) must exist for all six
 * languages in the default phosphor theme, including the desktop and narrow
 * element screenshots for healthCost, and the gallery copy must carry localized
 * group
 * labels and descriptions with no fallback to Polish or English. The
 * discovery, deliveries and feedback-review tile copy is checked against the
 * R101, R109 and R117 evidence in the repository, and the real ConsoleGallery
 * component is rendered in all six languages to verify the lazy image markup,
 * localized title, description and alt text, srcset and dimensions. The same
 * suite checks the six localized hero captures (manifest, PNG checksums and
 * dimensions), the Hero component render per language, the preload swap in
 * applyMeta and the Worker's ?lang= preload localization.
 *
 * Run from console/:
 *   npx tsx tests/site-gallery-data.test.ts
 */
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { access, mkdtemp, readFile, rm, stat, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { unlinkSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { readServerSource } from './server-source.js'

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
const NEW_VIEW_ROUTES = ['healthCost', 'quality', 'learning', 'search', 'feedback', 'feedbackReview', 'discovery', 'deliveries']
const NEW_VIEW_THEME = 'phosphor'
const NARROW_ROUTE = 'healthCost'
const NARROW_WIDTHS = [300, 450]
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
type NarrowShot = {
  width: number
  height: number
  widths: number[]
  folder: string
  files: Record<string, string>
  outputs: Record<string, Output>
  sha256: string
  alt: string
}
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
  narrow?: NarrowShot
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
  // R156: canonical shared identity lives in the standalone package; the
  // console mirror re-exports it.
  const serverIdentity = await readFile(
    join(root, 'agent-env-mcp-server', 'src', 'lib', 'server-identity.ts'),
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
  const serverSource = readServerSource(join(root, 'console', 'server.ts'))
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

  // Feedback review tile copy must agree with the R117 docs and source.
  const feedbackDoc = await readFile(join(root, 'console', 'docs', 'feedback.md'), 'utf8')
  const untrustedDoc = await readFile(join(root, 'console', 'docs', 'untrusted-content.md'), 'utf8')
  const feedbackProof = await readFile(join(root, 'console', 'docs', 'proof', 'feedback-a11y.md'), 'utf8')
  for (const marker of [
    'reviewStatus',
    'new',
    'reviewed',
    'quarantined',
    'suspicious',
    'POST /api/feedback/:id/review',
    'traces:write',
    '401/403',
    'statusCounts',
    'reviewStatus` is accepted as an alias',
    'status filter',
    'confirmation dialog with Cancel/Escape',
    'aria-live',
    'changes no ranking weight, approval or consent',
    'status counters stay visible',
  ]) {
    assert.ok(feedbackDoc.includes(marker), `feedback.md documents ${marker}`)
  }
  for (const marker of [
    'reviewStatus',
    'suspicious',
    '_untrustedContent',
    'POST /api/feedback/:id/review',
    'traces:write',
    'Quarantine changes no ranking weight, approval, consent',
    'quarantine confirmation',
  ]) {
    assert.ok(untrustedDoc.includes(marker), `untrusted-content.md documents ${marker}`)
  }
  for (const marker of [
    'axe-core',
    'aria-live',
    'suspicious',
    'quarantined',
    'feedback-review-en-1440.png',
    'feedback-review-pl-375.png',
  ]) {
    assert.ok(feedbackProof.includes(marker), `feedback-a11y.md documents ${marker}`)
  }
  const feedbackViewSource = await readFile(join(root, 'console', 'src', 'views', 'FeedbackView.tsx'), 'utf8')
  for (const marker of [
    "'feedback.status.new'",
    "'feedback.status.reviewed'",
    "'feedback.status.quarantined'",
    "'feedback.badge.suspicious'",
    "'feedback.review.markReviewed'",
    "'feedback.review.quarantine'",
    "'feedback.review.restoreNew'",
    "'feedback.review.error.forbidden'",
    'feedback-filter-status',
    'feedback-status-counts-heading',
    'feedback-filtered-empty-heading',
    'feedback-review-notice-heading',
    'aria-live="polite"',
    'role="dialog"',
    'aria-modal="true"',
  ]) {
    assert.ok(feedbackViewSource.includes(marker), `FeedbackView has ${marker}`)
  }
  const feedbackLibSource = await readFile(join(root, 'console', 'src', 'lib', 'feedback.ts'), 'utf8')
  for (const marker of [
    "FEEDBACK_REVIEW_STATUSES = ['new', 'reviewed', 'quarantined']",
    'feedbackReviewPath',
    'parseFeedbackReviewResult',
    'classifyFeedbackReviewError',
    'statusCounts',
    'suspicious',
  ]) {
    assert.ok(feedbackLibSource.includes(marker), `feedback lib has ${marker}`)
  }
  const feedbackQuerySource = await readFile(join(root, 'console', 'src', 'server', 'feedback-query.ts'), 'utf8')
  assert.ok(feedbackQuerySource.includes('single(query.status) ?? single(query.reviewStatus)'), 'status filter accepts the reviewStatus alias')
  const feedbackStoreSource = await readFile(
    join(root, 'console', 'agent-env-mcp-server', 'src', 'store', 'feedback.ts'),
    'utf8',
  )
  assert.ok(feedbackStoreSource.includes('for (const entry of baseFiltered) statusCounts[entry.reviewStatus] += 1'), 'statusCounts is computed before the status filter')
  assert.ok(serverSource.includes("app.get('/api/feedback', requireScope('traces:read')"), 'GET /api/feedback route evidence')
  assert.ok(serverSource.includes("app.post('/api/feedback/:id/review', requireScope('traces:write')"), 'POST /api/feedback/:id/review scope evidence')
  assert.ok(serverSource.includes('status: parsed.query.reviewStatus ?? null'), 'GET /api/feedback echoes filters.status')
  assert.ok(serverSource.includes('body.status ?? body.reviewStatus'), 'review endpoint accepts status or reviewStatus')

  const consoleLocales: Record<string, Record<string, string>> = {}
  for (const lang of LANGS) {
    const locale = await readFile(join(root, 'console', 'src', 'lib', 'locales', `${lang}.ts`), 'utf8')
    consoleLocales[lang] = {
      navDiscovery: localeValue(locale, 'nav.discovery'),
      title: localeValue(locale, 'discovery.title'),
      navDeliveries: localeValue(locale, 'nav.deliveries'),
      deliveriesTitle: localeValue(locale, 'deliveries.title'),
      feedbackTitle: localeValue(locale, 'feedback.title'),
      healthNav: localeValue(locale, 'nav.health-cost'),
      healthTitle: localeValue(locale, 'healthCost.title'),
      healthChangedOnly: localeValue(locale, 'healthCost.health.changedOnly'),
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
    const elementShot = shot.route === NARROW_ROUTE && manifest.newViews.some((item) => item.id === shot.id)
    if (elementShot) {
      assert.ok(shot.width > shot.height, `${shot.id}: desktop element shot is landscape`)
      assert.ok(shot.width !== 2880 || shot.height !== 1800, `${shot.id}: element shot is not a full viewport`)
    } else {
      assert.equal(shot.width, 2880)
      assert.equal(shot.height, 1800)
    }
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
      assert.equal(output.height, Math.round((width * shot.height) / shot.width))
      const bytes = await readFile(join(root, 'public', file.replace(/^\//, '')))
      assert.equal(bytes.length, output.bytes, `${shot.id}: ${width}w bytes`)
      assert.equal(createHash('sha256').update(bytes).digest('hex'), output.sha256, `${shot.id}: ${width}w hash`)
      assert.ok((await stat(join(root, 'public', file.replace(/^\//, '')))).isFile())
    }
    if (elementShot) {
      const narrow = shot.narrow
      assert.ok(narrow, `${shot.id}: narrow element shot exists`)
      assert.ok(narrow!.height > narrow!.width, `${shot.id}: narrow element shot is portrait`)
      assert.deepEqual(narrow!.widths, NARROW_WIDTHS)
      assert.ok(narrow!.alt.startsWith(ALT_MARKERS[shot.lang] ?? '\u0000'), `${shot.id}: narrow localized alt marker`)
      assert.ok(narrow!.alt.includes(manifest.version), `${shot.id}: narrow alt has the version`)
      assert.ok(narrow!.alt.includes(shot.lang.toUpperCase()), `${shot.id}: narrow alt has the capture language`)
      assert.notEqual(narrow!.alt, shot.alt, `${shot.id}: narrow alt differs from desktop alt`)
      assert.ok(!alts.has(narrow!.alt), `${shot.id}: unique narrow alt text`)
      alts.add(narrow!.alt)
      assert.match(narrow!.sha256, /^[0-9a-f]{64}$/)
      assert.equal(narrow!.folder, narrow!.sha256.slice(0, 12))
      for (const width of NARROW_WIDTHS) {
        const file: string | undefined = narrow!.files[String(width)]
        const output: { file: string; bytes: number; sha256: string; width: number; height: number } | undefined =
          narrow!.outputs[String(width)]
        assert.ok(file && output, `${shot.id}: narrow ${width}w entry`)
        assert.equal(file, `/images/gallery/${narrow!.folder}/${shot.lang}-${shot.theme}-${shot.route}-narrow-${width}.webp`)
        assert.equal(output.file, `${shot.lang}-${shot.theme}-${shot.route}-narrow-${width}.webp`)
        assert.equal(output.width, width)
        assert.equal(output.height, Math.round((width * narrow!.height) / narrow!.width))
        const bytes: Buffer = await readFile(join(root, 'public', file.replace(/^\//, '')))
        assert.equal(bytes.length, output.bytes, `${shot.id}: narrow ${width}w bytes`)
        assert.equal(createHash('sha256').update(bytes).digest('hex'), output.sha256, `${shot.id}: narrow ${width}w hash`)
        assert.ok((await stat(join(root, 'public', file.replace(/^\//, '')))).isFile())
      }
    } else {
      assert.equal(shot.narrow, undefined, `${shot.id}: no unexpected narrow shot`)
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

  for (const shot of manifest.newViews.filter((item) => item.route === 'feedbackReview')) {
    const locale = consoleLocales[shot.lang]!
    assert.equal(shot.theme, NEW_VIEW_THEME)
    assert.equal(shot.heading, locale.feedbackTitle, `${shot.id}: heading matches the console feedback title`)
    for (const marker of [
      'GET /api/feedback',
      'POST /api/feedback/:id/review',
      'statusCounts',
      'traces:write',
      'aria-live',
      'suspicious',
      'new',
      'reviewed',
      'quarantined',
      '401/403',
    ]) {
      assert.ok(shot.alt.includes(marker), `${shot.id}: alt names ${marker}`)
    }
    assert.match(shot.alt, /dialog|diálogo|dialogue|діалог/i, `${shot.id}: alt names the quarantine dialog`)
    assert.ok(shot.alt.includes(pkg.version), `${shot.id}: alt names the release version`)
  }

  for (const lang of LANGS) {
    const shots = manifest.shots.filter((shot) => shot.lang === lang)
    const newViews = manifest.newViews.filter((shot) => shot.lang === lang)
    assert.equal(shots.length, 24, `${lang} has 24 theme shots`)
    assert.equal(newViews.length, NEW_VIEW_ROUTES.length, `${lang} has ${NEW_VIEW_ROUTES.length} new views`)
    const healthShot = newViews.find((shot) => shot.route === NARROW_ROUTE)
    assert.ok(healthShot, `${lang} has the healthCost new view`)
    assert.equal(healthShot!.heading, consoleLocales[lang]!.healthTitle, `${lang}: healthCost heading matches the console title`)
    assert.equal(healthShot!.theme, NEW_VIEW_THEME)
    assert.ok(healthShot!.alt.includes(consoleLocales[lang]!.healthChangedOnly), `${lang}: healthCost alt names the changed-only toggle`)
    assert.ok(healthShot!.narrow?.alt.includes(consoleLocales[lang]!.healthChangedOnly), `${lang}: healthCost narrow alt names the changed-only toggle`)
    for (const marker of ['tools/list', 'code_health', '390']) {
      assert.ok(healthShot!.narrow?.alt.includes(marker), `${lang}: healthCost narrow alt names ${marker}`)
    }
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
  const galleryCopy = {
    en: (await import('../../src/i18n/copy/lazy-en.ts')).lazyEn.console.gallery,
    pl: (await import('../../src/i18n/copy/lazy-pl.ts')).lazyPl.console.gallery,
    de: (await import('../../src/i18n/copy/lazy-de.ts')).lazyDe.console.gallery,
    es: (await import('../../src/i18n/copy/lazy-es.ts')).lazyEs.console.gallery,
    fr: (await import('../../src/i18n/copy/lazy-fr.ts')).lazyFr.console.gallery,
    uk: (await import('../../src/i18n/copy/lazy-uk.ts')).lazyUk.console.gallery,
  }
  const copyValues: Record<string, Record<string, string>> = {}
  for (const code of LANGS) {
    // Read the rendered values so interpolated release facts are tested too.
    const copy = galleryCopy[code]
    const routes = ['healthCost', 'quality', 'learning', 'search', 'feedback', 'feedbackReview', 'discovery', 'deliveries'] as const
    copyValues[code] = {
      countLabel: copy.countLabel,
      group: copy.newViewsGroup,
      ...Object.fromEntries(routes.flatMap(route => [
        [route, copy.routeNames[route]],
        [route + 'Description', copy.newViewDescriptions[route]],
      ])),
    }
    for (const [key, value] of Object.entries(copyValues[code]!)) {
      assert.ok(value.trim(), `${code} copy has non-empty ${key}`)
    }
    assert.equal(
      copyValues[code]!.healthCost,
      consoleLocales[code]!.healthNav,
      `${code} healthCost route name matches the console navigation`,
    )
    assert.ok(copyValues[code]!.healthCostDescription!.includes('tools/list'), `${code} healthCost tile description names tools/list cost`)
    assert.ok(copyValues[code]!.healthCostDescription!.includes('code_health'), `${code} healthCost tile description names code_health`)
    assert.match(copyValues[code]!.healthCostDescription!, /cost|koszt|kosten|coste|coût|вартіст/i, `${code} healthCost tile description names cost`)
    assert.match(copyValues[code]!.healthCostDescription!, /profile|profil|perfil|профіл/i, `${code} healthCost tile description names profiles`)
    assert.match(copyValues[code]!.healthCostDescription!, /dead code|martwy kod|toter Code|código muerto|code mort|мертвий код/i, `${code} healthCost tile description names dead code`)
    assert.match(copyValues[code]!.healthCostDescription!, /duplication|duplikac|duplikat|duplicación|дублювання/i, `${code} healthCost tile description names duplication`)
    assert.match(copyValues[code]!.healthCostDescription!, /cycle|cykl|zyklen|ciclos|cycles|цикли/i, `${code} healthCost tile description names import cycles`)
    assert.match(copyValues[code]!.healthCostDescription!, /complex|komplex|złożono|complejidad|complexité|складн/i, `${code} healthCost tile description names complexity`)
    assert.match(copyValues[code]!.healthCostDescription!, /changed|zmienion|geändert|modificad|modifi|змінен/i, `${code} healthCost tile description names changed-only mode`)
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
      'GET /api/feedback',
      'POST /api/feedback/:id/review',
      'statusCounts',
      'traces:write',
      'aria-live',
      'suspicious',
      'new',
      'reviewed',
      'quarantined',
      '401/403',
    ]) {
      assert.ok(
        copyValues[code]!.feedbackReviewDescription!.includes(marker),
        `${code} feedback review tile description names ${marker}`,
      )
    }
    assert.match(copyValues[code]!.feedbackReviewDescription!, /ranking|classement|рейтинг/i, `${code} feedback review tile description names ranking`)
    assert.match(copyValues[code]!.feedbackReviewDescription!, /dialog|diálogo|dialogue|діалог/i, `${code} feedback review tile description names the dialog`)
    assert.match(copyValues[code]!.feedbackReviewDescription!, /empty|leer|vide|vac|pust|порожн|пуст/i, `${code} feedback review tile description names the empty filter result`)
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
    assert.ok(copyValues[code]!.countLabel!.includes('8'), `${code} countLabel has 8 new views`)
    assert.ok(
      !/\b(?:2|3|4|5|6|7)\s+(?:nowe|new|neue|nuevas|nouvelles|нові|нових)/u.test(copyValues[code]!.countLabel!),
      `${code} countLabel does not still say 2 to 7 new views`,
    )
  }
  for (const code of LANGS.filter((lang) => lang !== 'pl')) {
    for (const key of [
      'group',
      'quality',
      'learning',
      'search',
      'feedback',
      'feedbackReview',
      'discovery',
      'deliveries',
      'healthCost',
      'qualityDescription',
      'learningDescription',
      'searchDescription',
      'feedbackDescription',
      'feedbackReviewDescription',
      'discoveryDescription',
      'deliveriesDescription',
      'healthCostDescription',
    ]) {
      assert.notEqual(
        copyValues[code]![key],
        copyValues.pl![key],
        `${code} ${key} is not a Polish fallback`,
      )
    }
    for (const key of ['deliveries', 'deliveriesDescription', 'feedbackReview', 'feedbackReviewDescription', 'healthCost', 'healthCostDescription']) {
      assert.ok(
        !/[ąćęłńśźż]/i.test(copyValues[code]![key]!),
        `${code} ${key} contains no Polish diacritics`,
      )
    }
  }
  assert.equal(copyValues.pl!.feedbackReview, 'Feedback agentów', 'Polish feedback review tile title')
  assert.equal(copyValues.en!.feedbackReview, 'Agent feedback', 'English feedback review tile title')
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
  assert.ok(component.includes('item.narrow'))
  assert.ok(component.includes('data-health-cost-narrow'))
  assert.ok(component.includes('srcSetNarrow'))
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
  const { I18nProvider, applyMeta } = await import('../../src/i18n/index.tsx')
  const { ConsoleGallery } = await import('../../src/components/ConsoleGallery.tsx')
  const baseCopy = {
    en: (await import('../../src/i18n/en.ts')).en,
    pl: (await import('../../src/i18n/pl.ts')).pl,
    de: (await import('../../src/i18n/de.ts')).de,
    es: (await import('../../src/i18n/es.ts')).es,
    fr: (await import('../../src/i18n/fr.ts')).fr,
    uk: (await import('../../src/i18n/uk.ts')).uk,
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
    assert.equal(tiles.length, NEW_VIEW_ROUTES.length, `${lang}: ${NEW_VIEW_ROUTES.length} new view tiles render`)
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
    const healthCostTile = container.querySelector('[data-new-view="healthCost"]') as HTMLElement | null
    assert.ok(healthCostTile, `${lang}: healthCost tile renders`)
    const healthCostShot = manifest.newViews.find((shot) => shot.lang === lang && shot.route === NARROW_ROUTE)
    assert.ok(healthCostShot, `${lang}: healthCost shot exists in the manifest`)
    const healthNarrow = healthCostShot!.narrow!
    assert.equal(healthCostTile!.getAttribute('data-shot'), healthCostShot!.id)
    assert.equal(healthCostTile!.getAttribute('data-theme'), NEW_VIEW_THEME)
    assert.equal(healthCostTile!.getAttribute('data-version'), manifest.version)
    assert.equal(healthCostTile!.getAttribute('data-capture-lang'), lang)
    const healthCostImages = Array.from(healthCostTile!.querySelectorAll('img')) as HTMLImageElement[]
    assert.equal(healthCostImages.length, 2, `${lang}: healthCost tile renders desktop and narrow images`)
    const [healthDesktop, healthNarrowImage] = healthCostImages
    assert.equal(healthDesktop!.getAttribute('loading'), 'lazy', `${lang}: healthCost desktop image is lazy`)
    assert.equal(healthDesktop!.getAttribute('width'), String(healthCostShot!.width), `${lang}: healthCost desktop width prevents CLS`)
    assert.equal(healthDesktop!.getAttribute('height'), String(healthCostShot!.height), `${lang}: healthCost desktop height prevents CLS`)
    assert.equal(healthDesktop!.getAttribute('alt'), healthCostShot!.alt, `${lang}: healthCost desktop alt matches evidence copy`)
    assert.equal(healthDesktop!.getAttribute('src'), healthCostShot!.files['1280'], `${lang}: healthCost desktop 1280px source`)
    assert.equal(
      healthDesktop!.getAttribute('srcset'),
      `${healthCostShot!.files['640']} 640w, ${healthCostShot!.files['1280']} 1280w`,
      `${lang}: healthCost desktop srcset has both WebP widths`,
    )
    assert.ok(healthCostTile!.querySelector('[data-health-cost-narrow="healthCost"]'), `${lang}: healthCost narrow frame renders`)
    assert.equal(healthNarrowImage!.getAttribute('loading'), 'lazy', `${lang}: healthCost narrow image is lazy`)
    assert.equal(healthNarrowImage!.getAttribute('width'), String(healthNarrow.width), `${lang}: healthCost narrow width prevents CLS`)
    assert.equal(healthNarrowImage!.getAttribute('height'), String(healthNarrow.height), `${lang}: healthCost narrow height prevents CLS`)
    assert.equal(healthNarrowImage!.getAttribute('alt'), healthNarrow.alt, `${lang}: healthCost narrow alt matches evidence copy`)
    assert.equal(
      healthNarrowImage!.getAttribute('src'),
      healthNarrow.files[String(NARROW_WIDTHS[NARROW_WIDTHS.length - 1])],
      `${lang}: healthCost narrow largest source`,
    )
    assert.equal(
      healthNarrowImage!.getAttribute('srcset'),
      NARROW_WIDTHS.map((width) => `${healthNarrow.files[String(width)]} ${width}w`).join(', '),
      `${lang}: healthCost narrow srcset has both WebP widths`,
    )
    const healthCostText = healthCostTile!.textContent ?? ''
    assert.ok(healthCostText.includes(copyValues[lang]!.healthCost!), `${lang}: healthCost title renders`)
    assert.ok(healthCostText.includes(copyValues[lang]!.healthCostDescription!), `${lang}: healthCost description renders`)
    for (const marker of ['tools/list', 'code_health']) {
      assert.ok(healthCostText.includes(marker), `${lang}: rendered healthCost description names ${marker}`)
    }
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
    const feedbackReviewTile = container.querySelector('[data-new-view="feedbackReview"]') as HTMLElement | null
    assert.ok(feedbackReviewTile, `${lang}: feedbackReview tile renders`)
    const feedbackReviewShot = manifest.newViews.find((shot) => shot.lang === lang && shot.route === 'feedbackReview')
    assert.ok(feedbackReviewShot, `${lang}: feedbackReview shot exists in the manifest`)
    assert.equal(feedbackReviewTile!.getAttribute('data-shot'), feedbackReviewShot!.id)
    assert.equal(feedbackReviewTile!.getAttribute('data-theme'), NEW_VIEW_THEME)
    assert.equal(feedbackReviewTile!.getAttribute('data-version'), manifest.version)
    assert.equal(feedbackReviewTile!.getAttribute('data-capture-lang'), lang)
    const feedbackReviewImage = feedbackReviewTile!.querySelector('img') as HTMLImageElement | null
    assert.ok(feedbackReviewImage, `${lang}: feedbackReview tile has an image`)
    assert.equal(feedbackReviewImage!.getAttribute('loading'), 'lazy', `${lang}: feedbackReview image is lazy`)
    assert.equal(feedbackReviewImage!.getAttribute('width'), '2880', `${lang}: feedbackReview image width prevents CLS`)
    assert.equal(feedbackReviewImage!.getAttribute('height'), '1800', `${lang}: feedbackReview image height prevents CLS`)
    assert.equal(feedbackReviewImage!.getAttribute('alt'), feedbackReviewShot!.alt, `${lang}: feedbackReview alt matches evidence copy`)
    assert.equal(feedbackReviewImage!.getAttribute('src'), feedbackReviewShot!.files['1280'], `${lang}: feedbackReview 1280px source`)
    assert.equal(
      feedbackReviewImage!.getAttribute('srcset'),
      `${feedbackReviewShot!.files['640']} 640w, ${feedbackReviewShot!.files['1280']} 1280w`,
      `${lang}: feedbackReview srcset has both WebP widths`,
    )
    assert.equal(feedbackReviewImage!.getAttribute('decoding'), 'async')
    const feedbackReviewText = feedbackReviewTile!.textContent ?? ''
    assert.ok(feedbackReviewText.includes(copyValues[lang]!.feedbackReview!), `${lang}: feedbackReview title renders`)
    assert.ok(feedbackReviewText.includes(copyValues[lang]!.feedbackReviewDescription!), `${lang}: feedbackReview description renders`)
    for (const marker of [
      'GET /api/feedback',
      'POST /api/feedback/:id/review',
      'statusCounts',
      'traces:write',
      'aria-live',
      'suspicious',
      'new',
      'reviewed',
      'quarantined',
      '401/403',
    ]) {
      assert.ok(feedbackReviewText.includes(marker), `${lang}: rendered feedbackReview description names ${marker}`)
    }
    if (lang !== 'pl') {
      const visible = `${container.textContent ?? ''} ${Array.from(container.querySelectorAll('img'))
        .map((item) => item.getAttribute('alt') ?? '')
        .join(' ')}`
      assert.ok(!/[ąćęłńśźż]/i.test(visible), `${lang}: rendered gallery contains no Polish diacritics`)
    }
    await act(async () => { rootEl.unmount() })
    container.remove()
  }

  // Localized hero: manifest and PNG sources, content entries, active-language
  // render, preload swap in applyMeta and the Worker's ?lang= localization.
  const heroManifest = JSON.parse(await readFile(join(root, 'src', 'hero.generated.json'), 'utf8'))
  const consolePkg = JSON.parse(await readFile(join(root, 'console', 'package.json'), 'utf8'))
  // R405: the manifest carries the route, viewport, theme, path and commit, and
  // the screenshot gate checks page language, disk hash and console UI age.
  assert.match(heroManifest.commit, /^[0-9a-f]{40}$/, 'hero manifest records the capture commit')
  assert.match(heroManifest.consoleUiCommit, /^[0-9a-f]{40}$/, 'hero manifest records the console UI commit')
  const gate = spawnSync(process.execPath, [join(root, 'scripts', 'check-screenshots.mjs'), '--check'], {
    cwd: root,
    encoding: 'utf8',
  })
  assert.equal(gate.status, 0, `screenshot gate passes on the committed manifest: ${gate.stderr}`)
  assert.match(gate.stdout, /check-screenshots: PASS — 6 localized screenshots/)
  const gateTemp = await mkdtemp(join(tmpdir(), 'r405-screenshot-gate-'))
  try {
    // Negative test: point a manifest entry at the wrong language and confirm
    // the gate refuses with the exact language mismatch.
    const wrongLanguage = structuredClone(heroManifest)
    const enEntry = wrongLanguage.shots.find((entry: { lang: string }) => entry.lang === 'en')
    assert.ok(enEntry, 'the en hero entry exists')
    enEntry.lang = 'de'
    const wrongLanguagePath = join(gateTemp, 'wrong-language.json')
    await writeFile(wrongLanguagePath, JSON.stringify(wrongLanguage, null, 2))
    const wrongLanguageRun = spawnSync(
      process.execPath,
      [join(root, 'scripts', 'check-screenshots.mjs'), '--check', '--manifest', wrongLanguagePath],
      { cwd: root, encoding: 'utf8' },
    )
    assert.equal(wrongLanguageRun.status, 1, 'gate rejects a manifest entry pointed at the wrong language')
    assert.match(
      wrongLanguageRun.stderr,
      /screenshot console-overview-en\.png: manifest language "de" does not match page language "en"/,
      'gate names the manifest language and the page language',
    )

    // Negative test: change the manifest hash and confirm the disk check fails.
    const wrongHash = structuredClone(heroManifest)
    wrongHash.shots[0].sha256 = '0'.repeat(64)
    const wrongHashPath = join(gateTemp, 'wrong-hash.json')
    await writeFile(wrongHashPath, JSON.stringify(wrongHash, null, 2))
    const wrongHashRun = spawnSync(
      process.execPath,
      [join(root, 'scripts', 'check-screenshots.mjs'), '--check', '--manifest', wrongHashPath],
      { cwd: root, encoding: 'utf8' },
    )
    assert.equal(wrongHashRun.status, 1, 'gate rejects a manifest hash that disagrees with disk')
    assert.match(
      wrongHashRun.stderr,
      /screenshot console-overview-en\.png: file hash does not match the file on disk/,
      'gate names the file hash mismatch',
    )

    // Negative test: record a commit older than the last console UI change.
    const uiParent = spawnSync('git', ['rev-parse', `${heroManifest.consoleUiCommit}^`], {
      cwd: root,
      encoding: 'utf8',
    })
    if (uiParent.status === 0) {
      const olderCommit = structuredClone(heroManifest)
      olderCommit.shots[0].commit = uiParent.stdout.trim()
      const olderCommitPath = join(gateTemp, 'older-commit.json')
      await writeFile(olderCommitPath, JSON.stringify(olderCommit, null, 2))
      const olderCommitRun = spawnSync(
        process.execPath,
        [join(root, 'scripts', 'check-screenshots.mjs'), '--check', '--manifest', olderCommitPath],
        { cwd: root, encoding: 'utf8' },
      )
      assert.equal(olderCommitRun.status, 1, 'gate rejects a shot older than the console UI change')
      assert.match(
        olderCommitRun.stderr,
        /is older than the last console UI change/,
        'gate names the stale console UI commit',
      )
    }
  } finally {
    await rm(gateTemp, { recursive: true, force: true })
  }
  assert.equal(heroManifest.version, consolePkg.version, 'hero manifest matches the console version')
  assert.equal(heroManifest.version, manifest.version, 'hero and gallery describe the same release')
  assert.equal(heroManifest.toolCount, 399, 'hero manifest keeps 399 distinct tools')
  assert.equal(heroManifest.groupCount, 53, 'hero manifest keeps 53 groups')
  assert.equal(heroManifest.theme, 'phosphor')
  assert.equal(heroManifest.route, 'overview')
  assert.deepEqual(heroManifest.viewport, { width: 1440, height: 900, deviceScaleFactor: 2 })
  assert.deepEqual([...heroManifest.langs].sort(), [...LANGS].sort(), 'hero manifest covers all six languages')
  assert.equal(heroManifest.shots.length, 6)
  const heroHashes = new Set<string>()
  for (const lang of LANGS) {
    const shot = heroManifest.shots.find(
      (entry: {
        lang: string
        file: string
        path: string
        route: string
        viewport: { width: number; height: number; deviceScaleFactor: number }
        theme: string
        commit: string
        bytes: number
        sha256: string
        width: number
        height: number
      }) => entry.lang === lang,
    )
    assert.ok(shot, `${lang}: hero manifest shot exists`)
    assert.equal(shot.file, `console-overview-${lang}.png`)
    assert.equal(shot.path, `public/images/hero/console-overview-${lang}.png`)
    assert.equal(shot.route, 'overview')
    assert.deepEqual(shot.viewport, { width: 1440, height: 900, deviceScaleFactor: 2 })
    assert.equal(shot.theme, 'phosphor')
    assert.match(shot.commit, /^[0-9a-f]{40}$/)
    assert.equal(shot.width, 2880)
    assert.equal(shot.height, 1800)
    const source = await readFile(join(root, 'public', 'images', 'hero', shot.file))
    assert.equal(source.length, shot.bytes, `${lang}: hero source bytes match the manifest`)
    assert.equal(source.readUInt32BE(16), 2880, `${lang}: hero source width is 2880`)
    assert.equal(source.readUInt32BE(20), 1800, `${lang}: hero source height is 1800`)
    assert.equal(createHash('sha256').update(source).digest('hex'), shot.sha256, `${lang}: hero source checksum matches the manifest`)
    assert.ok(!heroHashes.has(shot.sha256), `${lang}: hero source is unique`)
    heroHashes.add(shot.sha256)
  }

  const contentSource = await readFile(join(root, 'src', 'content.ts'), 'utf8')
  const { CONSOLE_SHOTS, SHOT_LANGS } = await import('../../src/content.ts')
  const heroSource = await readFile(join(root, 'src', 'sections', 'Hero.tsx'), 'utf8')
  assert.ok(heroSource.includes('CONSOLE_SHOTS[SHOT_LANGS.indexOf(lang)]'), 'Hero picks the capture for the active language')
  assert.ok(!heroSource.includes('CONSOLE_SHOTS[0]'), 'Hero never falls back to the first capture')
  assert.equal(CONSOLE_SHOTS.length, 6, 'CONSOLE_SHOTS has six language captures')
  for (const lang of LANGS) {
    const shot = CONSOLE_SHOTS[SHOT_LANGS.indexOf(lang)]
    assert.ok(shot, `${lang}: CONSOLE_SHOTS has its own entry`)
    assert.equal(shot.key, 'overview')
    assert.equal(shot.file, `console-overview-${lang}.png`, `${lang}: CONSOLE_SHOTS uses its own language file`)
    assert.equal(shot.w, 2880)
    assert.equal(shot.h, 1800)
  }
  assert.ok(contentSource.includes('file: `${HERO_BASE}${lang}.png`'), 'content builds language-specific file names')
  assert.ok(!contentSource.includes('console-overview.png'), 'no shared hero capture remains in content')

  const expectedAvif = (lang: string) =>
    [640, 960, 1280, 1920].map((w) => `/images/resp/console-overview-${lang}-${w}.avif ${w}w`).join(', ')
  const preloadSrcset = (tag: string) => tag.match(/\bimagesrcset="([^"]*)"/i)?.[1] ?? ''
  const indexSource = await readFile(join(root, 'index.html'), 'utf8')
  const sourcePreload = indexSource.match(/<link\b[^>]*\bid="hero-preload"[^>]*>/i)?.[0] ?? ''
  assert.ok(sourcePreload, 'index.html has a dedicated hero preload link')
  assert.equal(preloadSrcset(sourcePreload), expectedAvif('en'), 'index.html preloads the English AVIF set')
  for (const lang of LANGS) {
    if (lang === 'en') continue
    assert.ok(!sourcePreload.includes(`console-overview-${lang}-`), `index.html preload does not name ${lang}`)
  }

  const { renderToStaticMarkup } = requireRoot('react-dom/server') as typeof import('react-dom/server')
  const { Hero } = await import('../../src/sections/Hero.tsx')
  for (const lang of LANGS) {
    const markup = renderToStaticMarkup(
      createElement(I18nProvider, {
        initial: { lang, t: baseCopy[lang] },
        children: createElement(Hero),
      }),
    )
    const holder = win.document.createElement('div')
    holder.innerHTML = markup
    const image = holder.querySelector('figure img') as HTMLImageElement | null
    const avif = holder.querySelector('figure picture source') as HTMLSourceElement | null
    const caption = holder.querySelector('figcaption')?.textContent ?? ''
    assert.ok(image, `${lang}: hero renders its screenshot`)
    assert.equal(image!.getAttribute('src'), `/images/resp/console-overview-${lang}-1280.webp`, `${lang}: hero WebP source uses the active language`)
    assert.equal(
      image!.getAttribute('srcset'),
      [640, 1280].map((w) => `/images/resp/console-overview-${lang}-${w}.webp ${w}w`).join(', '),
      `${lang}: hero WebP srcset uses the active language`,
    )
    assert.ok(avif, `${lang}: hero renders AVIF source`)
    assert.equal(avif!.getAttribute('type'), 'image/avif')
    assert.equal(avif!.getAttribute('srcset'), expectedAvif(lang), `${lang}: hero AVIF srcset uses the active language`)
    assert.equal(image!.getAttribute('alt'), baseCopy[lang]!.shots.overview.alt, `${lang}: hero alt comes from the catalog`)
    assert.equal(caption, baseCopy[lang]!.shots.overview.caption, `${lang}: hero caption comes from the catalog`)
    assert.equal(image!.getAttribute('width'), '2880')
    assert.equal(image!.getAttribute('height'), '1800')
    assert.equal(image!.getAttribute('loading'), 'eager')
    assert.equal(image!.getAttribute('fetchpriority'), 'high')
    assert.ok(!markup.includes('console-overview-640.'), `${lang}: hero has no shared capture fallback`)
    for (const other of LANGS) {
      if (other === lang) continue
      assert.ok(!markup.includes(`console-overview-${other}-`), `${lang}: hero does not reference ${other}`)
    }
    const visible = `${holder.textContent ?? ''} ${image!.getAttribute('alt') ?? ''} ${caption}`
    if (lang !== 'pl') assert.ok(!/[ąćęłńśźż]/i.test(visible), `${lang}: hero copy contains no Polish diacritics`)
  }

  const preloadLink = win.document.createElement('link')
  preloadLink.id = 'hero-preload'
  preloadLink.setAttribute('rel', 'preload')
  preloadLink.setAttribute('imagesrcset', expectedAvif('en'))
  win.document.head.appendChild(preloadLink)
  for (const lang of LANGS) {
    applyMeta(lang, baseCopy[lang]!)
    assert.equal(win.document.documentElement.lang, lang, `${lang}: applyMeta updates the document language`)
    const srcset = preloadLink.getAttribute('imagesrcset') ?? ''
    assert.equal(srcset, expectedAvif(lang), `${lang}: applyMeta swaps the hero preload`)
    for (const other of LANGS) {
      if (other !== lang) assert.ok(!srcset.includes(`console-overview-${other}-`), `${lang}: preload does not name ${other}`)
    }
  }

  // The asset handler has no framework imports, so the console suite can run it
  // without installing root-only dependencies such as hono.
  const { handleAssetRequest } = await import('../../src/worker/app.ts')
  const workerEnv = {
    ASSETS: {
      fetch: async () => new Response(indexSource, { headers: { 'content-type': 'text/html; charset=utf-8' } }),
    },
  }
  for (const lang of LANGS) {
    const url = lang === 'en' ? 'https://example.test/' : `https://example.test/?lang=${lang}`
    const response = await handleAssetRequest(new Request(url), workerEnv as never)
    assert.equal(response.status, 200, `${lang}: Worker returns 200`)
    const html = await response.text()
    const tag = html.match(/<link\b[^>]*\bid="hero-preload"[^>]*>/i)?.[0] ?? ''
    assert.equal(preloadSrcset(tag), expectedAvif(lang), `${lang}: Worker localizes the hero preload`)
    if (lang !== 'en') assert.equal(response.headers.get('content-language'), lang, `${lang}: Worker sets Content-Language`)
    for (const other of LANGS) {
      if (other !== lang) assert.ok(!tag.includes(`console-overview-${other}-`), `${lang}: Worker preload does not name ${other}`)
    }
  }

  console.log(
    'site gallery data tests passed: 144 theme shots + 48 new views (6 languages), 396 WebP files, six localized copies, health and cost element screenshots, discovery, deliveries and feedback-review evidence, rendered lazy tiles and six localized hero captures with preload and Worker localization',
  )
}

main().catch((error) => {
  console.error(error)
  process.exit(1)
})
