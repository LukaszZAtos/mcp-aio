/**
 * Guard for the R101 discovery console view (`?view=discovery`).
 *
 * - The defensive parser reads the local discovery response, drops extra
 *   fields/secrets/tool lists, keeps 304/406 probe flags and rejects bad data.
 * - The route is registered in the sidebar, Ctrl/Cmd+K palette source, width
 *   proof, axe scan and all six language catalogs.
 * - The real DiscoveryView renders the full card/catalog/feedback data, probes,
 *   304/406 flags, raw JSON copy, empty state, missing/bad/forbidden states and
 *   retry without crashing or leaking secrets/tool names.
 *
 * Run from console/:
 *   npx tsx tests/discovery-view.test.ts
 */
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

import { JSDOM } from 'jsdom'
import { act, createElement } from 'react'

import {
  classifyDiscoveryError,
  discoveryRawJson,
  isDiscoveryEmpty,
  parseDiscovery,
} from '../src/lib/discovery.ts'
import { buildPaletteResults, resolvePaletteTarget } from '../src/lib/palette-search.ts'
import { detectPolish } from '../scripts/i18n-widths-detect.mts'

const consoleRoot = process.cwd()

// --- R350: Polish detector precision ---------------------------------------
const catalogPolishWords = (
  JSON.parse(readFileSync(join(consoleRoot, 'scripts', 'i18n-pl-words.json'), 'utf8')) as { words: string[] }
).words
const detect = (text: string, routeNames: string[] = []) =>
  detectPolish(text, { catalogWords: catalogPolishWords, routeNames })

// Real Polish is caught, with and without diacritics, and the sample names it.
const realPolish = detect('Brak danych. Wybierz sekcję i odśwież stronę. W toku.')
assert.ok(realPolish.polishLetters > 0, 'real Polish diacritics are counted')
assert.ok(realPolish.polishWords >= 3, 'real Polish words are counted')
assert.match(realPolish.polishSample, /brak|danych|sekcj|odśwież|toku/i, 'sample names counted Polish words')
const asciiPolish = detect('W toku: brak danych i lista zadan')
assert.ok(asciiPolish.polishWords >= 3, 'Polish without diacritics is caught')
assert.match(asciiPolish.polishSample, /toku|brak|danych|lista/i, 'ASCII sample names counted words')

// Route names, catalog keys, identifiers and language names are not UI Polish.
const etag = '"3-Sa-cD198U2_Sl-6ki2ujrRuNCvrF5gQTOcNm0hDc8"'
assert.equal(detect(`ETag ${etag} and raw "etag": "\\"3-Sa-cD198U2_Sl-6ki2ujrRuNCvrF5gQTOcNm0hDc8\\""`).polishWords, 0, 'ETag tokens are not Polish words')
assert.equal(detect('discovery server-card /discovery lista', ['discovery', 'server-card', 'lista']).polishWords, 0, 'route names and paths are not Polish words')
assert.equal(detect('nav.lista app.viewFailed discovery.feedback.endpoint').polishWords, 0, 'catalog keys are not Polish words')
assert.equal(detect('urn:air:github.com:LukaszZAtos/agent-env:mcp io.modelcontextprotocol/events events/list application/mcp-server-card+json 2026-07-28 api-sa-v1').polishWords, 0, 'identifiers are not Polish words')
assert.equal(detect('Polski English Deutsch Español Українська Français').polishWords, 0, 'language names are not Polish words')
const mixed = detect(`Brak danych — ETag ${etag}`)
assert.ok(mixed.polishWords >= 2, 'real Polish next to an identifier is still caught')
assert.match(mixed.polishSample, /brak|danych/i, 'sample keeps the real Polish words')
assert.doesNotMatch(mixed.polishSample, /\bSa\b/i, 'identifier segment is not in the sample')

function fullResponse(overrides: Record<string, unknown> = {}): Record<string, any> {
  return {
    ok: true,
    generatedAt: '2026-12-17T12:00:00.000Z',
    endpoints: {
      serverCard: {
        path: '/server-card',
        accept: 'application/mcp-server-card+json',
        status: 200,
        contentType: 'application/mcp-server-card+json; charset=utf-8',
        etag: '"card-etag"',
        notModifiedStatus: 304,
        badAcceptStatus: 406,
        notModified: true,
        badAccept: true,
        parsed: {
          name: 'io.github.LukaszZAtos/agent-env',
          title: 'MCP-AIO agent-env',
          version: '0.1.72',
          resourceUrl: 'http://127.0.0.1:3000/mcp',
          websiteUrl: 'https://github.com/LukaszZAtos/mcp-aio',
          token: 'CARD_SECRET',
          tools: ['tool_search'],
          remotes: [
            {
              type: 'streamable-http',
              url: 'http://127.0.0.1:3000/mcp',
              supportedProtocolVersions: ['2026-07-28'],
              extensionsInfo: {
                'io.modelcontextprotocol/tasks': {},
                'io.modelcontextprotocol/skills': {},
                'io.modelcontextprotocol/events': {
                  delivery: ['poll', 'stream'],
                  methods: ['events/list', 'events/poll', 'events/stream'],
                },
                'io.modelcontextprotocol/oauth-client-credentials': {},
              },
            },
          ],
        },
      },
      aiCatalog: {
        path: '/.well-known/ai-catalog.json',
        accept: 'application/ai-catalog+json',
        status: 200,
        contentType: 'application/ai-catalog+json; charset=utf-8',
        etag: '"catalog-etag"',
        notModifiedStatus: 304,
        badAcceptStatus: 406,
        notModified: true,
        badAccept: true,
        parsed: {
          specVersion: '0.9',
          secret: 'CATALOG_SECRET',
          entries: [
            {
              identifier: 'urn:air:github.com:LukaszZAtos/agent-env:mcp',
              type: 'application/mcp-server-card+json',
              url: 'http://127.0.0.1:3000/server-card',
            },
          ],
        },
      },
      agentFeedback: {
        path: '/.well-known/agent-feedback',
        accept: 'application/json',
        status: 200,
        contentType: 'application/json; charset=utf-8',
        etag: '"feedback-etag"',
        notModifiedStatus: 304,
        badAcceptStatus: 406,
        notModified: true,
        badAccept: true,
        parsed: {
          specVersion: '0.1',
          service: 'agent-env',
          endpoint: 'http://127.0.0.1:3000/mcp',
          transport: 'mcp',
          auth: 'optional',
          types: ['missing_capability', 'bug', 'other'],
          maxBytes: 16384,
          maxMessageChars: 4000,
          rateLimitPerHour: 20,
          tool: 'submit_feedback',
          tools: ['tool_search', 'fs_read'],
          token: 'FEEDBACK_SECRET',
        },
      },
    },
    ...overrides,
  }
}

// --- defensive parser -------------------------------------------------------
const full = parseDiscovery(fullResponse())
assert.ok(full, 'full discovery response parses')
assert.equal(full.serverInfo, 'io.github.LukaszZAtos/agent-env')
assert.equal(full.serverTitle, 'MCP-AIO agent-env')
assert.equal(full.version, '0.1.72')
assert.equal(full.catalogSpecVersion, '0.9')
assert.equal(full.remotes.length, 1)
assert.equal(full.remotes[0]?.type, 'streamable-http')
assert.deepEqual(full.remotes[0]?.supportedProtocolVersions, ['2026-07-28'])
assert.deepEqual(
  full.extensions.map((extension) => extension.id),
  [
    'io.modelcontextprotocol/tasks',
    'io.modelcontextprotocol/skills',
    'io.modelcontextprotocol/events',
    'io.modelcontextprotocol/oauth-client-credentials',
  ],
)
// R185: an extension with no delivery/methods still parses as empty lists.
const oauthExtension = full.extensions.find((extension) => extension.id.endsWith('/oauth-client-credentials'))
assert.deepEqual(oauthExtension?.delivery, [])
assert.deepEqual(oauthExtension?.methods, [])
const eventsExtension = full.extensions.find((extension) => extension.id.endsWith('/events'))
assert.deepEqual(eventsExtension?.delivery, ['poll', 'stream'])
assert.deepEqual(eventsExtension?.methods, ['events/list', 'events/poll', 'events/stream'])
assert.equal(full.catalogEntries.length, 1)
assert.equal(full.feedbackMediaType, 'application/json')
assert.equal(full.feedback.specVersion, '0.1')
assert.equal(full.feedback.service, 'agent-env')
assert.equal(full.feedback.maxBytes, 16384)
assert.equal(full.probes.serverCard.status, 200)
assert.equal(full.probes.serverCard.notModified, true)
assert.equal(full.probes.serverCard.notModifiedStatus, 304)
assert.equal(full.probes.serverCard.badAccept, true)
assert.equal(full.probes.serverCard.badAcceptStatus, 406)
assert.equal(full.probes.aiCatalog.etag, '"catalog-etag"')
assert.equal(full.probes.agentFeedback.contentType, 'application/json; charset=utf-8')
assert.equal(isDiscoveryEmpty(full), false)

const serialized = JSON.stringify(full)
for (const secret of ['CARD_SECRET', 'CATALOG_SECRET', 'FEEDBACK_SECRET', 'SECRET_TOKEN']) {
  assert.ok(!serialized.includes(secret), `parser drops ${secret}`)
}
for (const tool of ['tool_search', 'fs_read', 'submit_feedback']) {
  assert.ok(!serialized.includes(tool), `parser drops tool name ${tool}`)
}
assert.equal(serialized.includes('"tools"'), false, 'parser drops tools arrays')
assert.equal(serialized.includes('"tool"'), false, 'parser drops tool fields')
const rawJson = discoveryRawJson(full)
assert.ok(rawJson.includes('io.github.LukaszZAtos/agent-env'))
assert.ok(rawJson.includes('application/json'))
assert.ok(!rawJson.includes('CARD_SECRET'))
assert.ok(!rawJson.includes('tool_search'))
assert.ok(!rawJson.includes('submit_feedback'))

// False probe flags and status fallbacks.
const falseFlags = parseDiscovery({
  ...fullResponse(),
  endpoints: {
    ...fullResponse().endpoints,
    serverCard: {
      ...fullResponse().endpoints.serverCard,
      notModified: false,
      notModifiedStatus: 200,
      badAccept: false,
      badAcceptStatus: 200,
    },
  },
})
assert.ok(falseFlags)
assert.equal(falseFlags.probes.serverCard.notModified, false)
assert.equal(falseFlags.probes.serverCard.badAccept, false)

// Defensive empty/bad responses.
assert.equal(parseDiscovery(null), null)
assert.equal(parseDiscovery('nope'), null)
assert.equal(parseDiscovery([]), null)
assert.equal(parseDiscovery({ ok: false, endpoints: fullResponse().endpoints }), null)
assert.equal(parseDiscovery({ ok: true }), null)
assert.equal(parseDiscovery({ ok: true, endpoints: { serverCard: {} } }), null)
const badCard = fullResponse()
badCard.endpoints.serverCard.parsed.remotes = 'broken'
assert.equal(parseDiscovery(badCard), null, 'bad remotes type is rejected')
const badPaths = fullResponse()
badPaths.endpoints.serverCard.path = ''
assert.equal(parseDiscovery(badPaths), null, 'missing endpoint path is rejected')
const badCatalog = fullResponse()
badCatalog.endpoints.aiCatalog.parsed.entries = 'broken'
assert.equal(parseDiscovery(badCatalog), null, 'bad catalog entries are rejected')
const badFeedback = fullResponse()
badFeedback.endpoints.agentFeedback.parsed.types = 'broken'
assert.equal(parseDiscovery(badFeedback), null, 'bad feedback types are rejected')

const emptyBody = {
  ok: true,
  generatedAt: '2026-12-17T12:00:00.000Z',
  endpoints: {
    serverCard: { ...fullResponse().endpoints.serverCard, parsed: {} },
    aiCatalog: { ...fullResponse().endpoints.aiCatalog, parsed: {} },
    agentFeedback: { ...fullResponse().endpoints.agentFeedback, parsed: {} },
  },
}
const emptyView = parseDiscovery(emptyBody)
assert.ok(emptyView, 'empty discovery fields parse for the empty state')
assert.equal(isDiscoveryEmpty(emptyView), true)

assert.equal(classifyDiscoveryError({ status: 403 }), 'forbidden')
assert.equal(classifyDiscoveryError({ status: 401 }), 'forbidden')
assert.equal(classifyDiscoveryError({ status: 404 }), 'missing')
assert.equal(classifyDiscoveryError({ status: 405 }), 'missing')
assert.equal(classifyDiscoveryError({ status: 500 }), 'failed')
assert.equal(classifyDiscoveryError(new Error('network')), 'failed')

// --- route registration, palette and catalog coverage -----------------------
const appSource = readFileSync(join(consoleRoot, 'src', 'App.tsx'), 'utf8')
assert.ok(appSource.includes("id: 'discovery'"), 'sidebar has the discovery route')
assert.ok(appSource.includes("labelKey: 'nav.discovery'"), 'sidebar label uses the catalog key')
assert.ok(appSource.includes('DiscoveryView'), 'App lazy-loads DiscoveryView')
assert.ok(appSource.includes("section === 'discovery'"), 'App renders DiscoveryView for the route')
assert.ok(appSource.includes('routes={NAV_ITEMS.map'), 'Ctrl/Cmd+K palette receives all nav routes')
assert.ok(readFileSync(join(consoleRoot, 'src', 'types.ts'), 'utf8').includes("| 'discovery'"), 'NavSection includes discovery')
assert.ok(
  readFileSync(join(consoleRoot, 'scripts', 'i18n-widths.mts'), 'utf8').includes("id: 'discovery'"),
  'width proof includes discovery',
)
assert.ok(
  readFileSync(join(consoleRoot, 'scripts', 'axe-scan.mts'), 'utf8').includes("'discovery'"),
  'axe scan includes discovery',
)
const paletteHit = buildPaletteResults(
  {
    routes: [{ id: 'discovery', label: 'Server card & catalog', short: 'Server card' }],
    tools: [],
    calls: [],
  },
  'catalog',
)
assert.ok(
  paletteHit.options.some((option) => option.kind === 'route' && option.id === 'discovery'),
  'palette search finds discovery',
)
assert.deepEqual(resolvePaletteTarget({ kind: 'route', id: 'discovery' }), { view: 'discovery' })

const base = JSON.parse(readFileSync(join(consoleRoot, 'scripts', 'i18n-base.json'), 'utf8')) as Array<{
  key: string
}>
const baseKeys = new Set(base.map((entry) => entry.key))
const discoveryKeys = base.filter((entry) => entry.key.startsWith('discovery.')).map((entry) => entry.key)
assert.ok(discoveryKeys.length >= 60, 'base catalog holds the discovery keys')
for (const key of ['nav.discovery', 'navShort.discovery', ...discoveryKeys]) {
  assert.ok(baseKeys.has(key), `base catalog has ${key}`)
}
const { CATALOGS, loadLang } = await import('../src/lib/i18n.ts')
for (const lang of ['pl', 'en', 'de', 'es', 'fr', 'uk'] as const) await loadLang(lang)
for (const lang of ['pl', 'en', 'de', 'es', 'fr', 'uk'] as const) {
  for (const key of ['nav.discovery', 'navShort.discovery', ...discoveryKeys]) {
    const text = (CATALOGS[lang] as Record<string, string>)[key]
    assert.ok(text && text.trim(), `${lang} catalog has ${key}`)
  }
}

// --- real view renders all states ------------------------------------------
const dom = new JSDOM('<!doctype html><html lang="en"><body><div id="root"></div></body></html>', {
  url: 'http://127.0.0.1:3000/?view=discovery&lang=en',
  pretendToBeVisual: true,
})
const win = dom.window as unknown as Window & typeof globalThis
const copyKeys: Array<keyof typeof win> = [
  'window',
  'document',
  'navigator',
  'localStorage',
  'sessionStorage',
  'HTMLElement',
  'HTMLInputElement',
  'HTMLTextAreaElement',
  'Element',
  'Node',
  'Event',
  'MouseEvent',
  'KeyboardEvent',
  'CustomEvent',
  'getComputedStyle',
  'requestAnimationFrame',
  'cancelAnimationFrame',
  'MutationObserver',
]
for (const key of copyKeys) {
  const value = (win as unknown as Record<string, unknown>)[key as string]
  Object.defineProperty(globalThis, key as string, { value, configurable: true, writable: true })
}
;(globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true
win.matchMedia = ((query: string) => ({
  matches: false,
  media: query,
  onchange: null,
  addListener: () => {},
  removeListener: () => {},
  addEventListener: () => {},
  removeEventListener: () => {},
  dispatchEvent: () => false,
})) as unknown as typeof win.matchMedia

let clipboardText = ''
Object.defineProperty(win.navigator, 'clipboard', {
  value: {
    writeText: async (text: string) => {
      clipboardText = text
    },
  },
  configurable: true,
})

type FetchMode = { kind: 'body'; body: unknown } | { kind: 'fail'; status: number }
let fetchMode: FetchMode = { kind: 'body', body: fullResponse() }
const calls: string[] = []
const originalFetch = globalThis.fetch
globalThis.fetch = (async (input: string | URL | Request) => {
  const url = String(input)
  calls.push(url)
  if (fetchMode.kind === 'fail') {
    const error = new Error('request failed') as Error & { status: number }
    error.status = fetchMode.status
    throw error
  }
  const current = fetchMode.body
  return {
    ok: true,
    status: 200,
    text: async () => JSON.stringify(current),
  } as Response
}) as typeof fetch

const mounted: Array<{ unmount: () => void }> = []
try {
  const { createRoot } = await import('react-dom/client')
  const { applyLang, loadLang, saveLang } = await import('../src/lib/i18n.ts')
  await loadLang('en')
  saveLang('en')
  applyLang('en')
  const { DiscoveryView } = await import('../src/views/DiscoveryView.tsx')

  async function mount() {
    const container = win.document.createElement('div')
    win.document.body.appendChild(container)
    const root = createRoot(container)
    mounted.push(root)
    await act(async () => {
      root.render(createElement(DiscoveryView))
      await new Promise((resolve) => setTimeout(resolve, 40))
    })
    return { root, container }
  }

  function findButton(container: HTMLElement, label: string): HTMLButtonElement | undefined {
    return Array.from(container.querySelectorAll('button')).find((button) =>
      (button.textContent ?? '').includes(label),
    )
  }

  // Full view, including probes, extensions and raw JSON copy.
  calls.length = 0
  clipboardText = ''
  fetchMode = { kind: 'body', body: fullResponse() }
  const fullMount = await mount()
  let text = fullMount.container.textContent ?? ''
  assert.ok(text.includes('Server card & catalog'), 'title is visible')
  assert.ok(text.includes('io.github.LukaszZAtos/agent-env'), 'serverInfo is visible')
  assert.ok(text.includes('0.1.72'), 'card version is visible')
  assert.ok(text.includes('0.9'), 'catalog specVersion is visible')
  assert.ok(text.includes('streamable-http'), 'remote transport type is visible')
  assert.ok(text.includes('http://127.0.0.1:3000/mcp'), 'remote URL is visible')
  assert.ok(text.includes('2026-07-28'), 'supported protocol version is visible')
  assert.ok(text.includes('Tasks'), 'Tasks extension label is visible')
  assert.ok(text.includes('Skills'), 'Skills extension label is visible')
  assert.ok(text.includes('Events'), 'Events extension label is visible')
  assert.ok(text.includes('io.modelcontextprotocol/events'), 'Events extension id is visible')
  assert.ok(text.includes('events/list'), 'Events methods are visible')
  assert.ok(text.includes('application/json'), 'feedback media type is visible')
  assert.ok(text.includes('"card-etag"'), 'card ETag is visible')
  assert.ok(text.includes('yes (304)'), '304 probe result is visible')
  assert.ok(text.includes('yes (406)'), '406 probe result is visible')
  assert.ok(text.includes('urn:air:github.com:LukaszZAtos/agent-env:mcp'), 'catalog entry is visible')
  const rawDetails = fullMount.container.querySelector('#discovery-raw') as HTMLDetailsElement | null
  assert.ok(rawDetails, 'raw JSON details block is present')
  assert.equal(rawDetails.open, false, 'raw JSON is collapsed by default')
  assert.equal(fullMount.container.querySelectorAll('[aria-live]').length, 1, 'single live region')
  for (const secret of ['CARD_SECRET', 'CATALOG_SECRET', 'FEEDBACK_SECRET']) {
    assert.ok(!text.includes(secret), `view never shows ${secret}`)
  }
  for (const tool of ['tool_search', 'fs_read', 'submit_feedback']) {
    assert.ok(!text.includes(tool), `view never shows tool name ${tool}`)
  }
  const copyButton = findButton(fullMount.container, 'Copy JSON')
  assert.ok(copyButton, 'raw JSON copy button is present')
  await act(async () => {
    copyButton.dispatchEvent(new win.MouseEvent('click', { bubbles: true }))
    await new Promise((resolve) => setTimeout(resolve, 20))
  })
  assert.ok(clipboardText.includes('io.github.LukaszZAtos/agent-env'), 'copy writes the raw JSON')
  assert.ok(clipboardText.includes('"catalogSpecVersion": "0.9"'), 'copied JSON includes catalog fields')
  assert.ok(!clipboardText.includes('CARD_SECRET'), 'copied JSON has no secrets')
  assert.ok(!clipboardText.includes('tool_search'), 'copied JSON has no tool names')
  assert.ok(text.includes('Copy JSON') || (fullMount.container.textContent ?? '').includes('Copied'), 'copy button acknowledges success')
  assert.ok((fullMount.container.textContent ?? '').includes('Copied'), 'copy button label changes to Copied')
  await act(async () => fullMount.root.unmount())

  // False 304/406 probes show the localized "no" with status.
  fetchMode = { kind: 'body', body: fullResponse() }
  const flagsResponse = fullResponse()
  flagsResponse.endpoints.serverCard = {
    ...flagsResponse.endpoints.serverCard,
    notModified: false,
    notModifiedStatus: 200,
    badAccept: false,
    badAcceptStatus: 200,
  }
  fetchMode = { kind: 'body', body: flagsResponse }
  const flagsMount = await mount()
  text = flagsMount.container.textContent ?? ''
  assert.ok(text.includes('no (200)'), 'failed 304/406 checks render the localized no with status')
  await act(async () => flagsMount.root.unmount())

  // Missing endpoint (404) with retry reloading the full view.
  calls.length = 0
  fetchMode = { kind: 'fail', status: 404 }
  const missingMount = await mount()
  text = missingMount.container.textContent ?? ''
  assert.ok(text.includes('The /api/discovery endpoint is missing'), '404 title is visible')
  assert.ok(
    text.includes('This console does not provide GET /api/discovery.'),
    '404 help explains the missing route',
  )
  assert.ok(missingMount.container.querySelector('[role="alert"]'), '404 is an error alert')
  const retryButton = findButton(missingMount.container, 'Try again')
  assert.ok(retryButton, '404 state offers retry')
  fetchMode = { kind: 'body', body: fullResponse() }
  await act(async () => {
    retryButton.dispatchEvent(new win.MouseEvent('click', { bubbles: true }))
    await new Promise((resolve) => setTimeout(resolve, 40))
  })
  text = missingMount.container.textContent ?? ''
  assert.ok(text.includes('io.github.LukaszZAtos/agent-env'), 'retry loads the discovery view')
  assert.equal(missingMount.container.querySelector('[role="alert"]'), null, 'retry clears the alert')
  await act(async () => missingMount.root.unmount())

  // Forbidden/403 state.
  fetchMode = { kind: 'fail', status: 403 }
  const forbiddenMount = await mount()
  text = forbiddenMount.container.textContent ?? ''
  assert.ok(text.includes('Discovery access is not available'), '403 title is visible')
  assert.ok(text.includes('lacks the traces:read scope'), '403 help explains the missing scope')
  await act(async () => forbiddenMount.root.unmount())

  // Bad data.
  fetchMode = { kind: 'body', body: { ok: true, endpoints: { serverCard: 'broken' } } }
  const invalidMount = await mount()
  text = invalidMount.container.textContent ?? ''
  assert.ok(text.includes('Discovery data cannot be read'), 'invalid data title is visible')
  assert.ok(text.includes('invalid shape and was rejected'), 'invalid data help is visible')
  assert.ok(findButton(invalidMount.container, 'Try again'), 'invalid data offers retry')
  await act(async () => invalidMount.root.unmount())

  // Empty fields state with retry.
  calls.length = 0
  fetchMode = { kind: 'body', body: emptyBody }
  const emptyMount = await mount()
  text = emptyMount.container.textContent ?? ''
  assert.ok(text.includes('No discovery data'), 'empty state title is visible')
  assert.ok(emptyMount.container.querySelector('#discovery-empty-heading'), 'empty heading is addressable')
  assert.ok(findButton(emptyMount.container, 'Try again'), 'empty state offers retry')
  assert.equal(emptyMount.container.querySelector('#discovery-raw'), null, 'empty state hides raw JSON')
  await act(async () => emptyMount.root.unmount())
} finally {
  for (const root of mounted) {
    try {
      await act(async () => root.unmount())
    } catch {
      // already unmounted
    }
  }
  globalThis.fetch = originalFetch
}

console.log('discovery-view: parser, secrets/tools, empty/error/retry, 304/406, raw copy, route and i18n catalog OK')
