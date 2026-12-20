/**
 * R352 console find test.
 *
 * Covers: the palette finds a tool by part of its description (and by a fuzzy
 * typo), searches profiles, groups and settings, puts recently used entries on
 * top, and names the destination of each result. Deep links open the named tool
 * in the real catalog view. A real list view renders an empty state with an
 * action button, and error text never carries a stack trace.
 *
 * Run from console/:
 *   npx tsx tests/console-find.test.ts
 */
import assert from 'node:assert/strict'
import { JSDOM } from 'jsdom'
import { act, createElement } from 'react'

import {
  buildPaletteResults,
  resolvePaletteTarget,
  type PaletteCall,
  type PaletteRoute,
  type PaletteSetting,
  type PaletteTool,
} from '../src/lib/palette-search'
import { readDeepLink, routeDeepLinkUrl, toolDeepLink } from '../src/lib/deep-link'
import { parseViewUrl } from '../src/lib/view-url'

const ROUTES: PaletteRoute[] = [
  { id: 'overview', label: 'Overview', short: 'Home' },
  { id: 'mcp-catalog', label: 'MCP catalog', short: 'Tools' },
  { id: 'costs', label: 'Costs', short: 'Spend' },
]
const TOOLS: PaletteTool[] = [
  {
    name: 'web_search',
    group: 'web',
    profiles: ['research', 'full'],
    title: 'Web search',
    description: 'Search the web for pages and current facts',
  },
  {
    name: 'memory_set',
    group: 'memory',
    profiles: ['coding', 'ops', 'full'],
    title: 'Remember a fact',
    description: 'Write a durable note into agent memory',
  },
  {
    name: 'cost_report',
    group: 'costs',
    profiles: ['ops', 'full'],
    title: 'Cost report',
    description: 'Show token spend by model and profile',
  },
]
const CALLS: PaletteCall[] = [{ id: 'call-1', tool: 'memory_set', ts: '2026-12-20T09:00:00.000Z' }]
const SETTINGS: PaletteSetting[] = [
  { id: 'theme', label: 'Theme', detail: 'Change the console theme', keywords: 'settings colour color dark light' },
  { id: 'language', label: 'Language', detail: 'Change the console language', keywords: 'settings locale translate' },
  { id: 'shortcuts', label: 'Keyboard shortcuts', detail: 'Show all shortcuts', keywords: 'settings keys help' },
]
const data = { routes: ROUTES, tools: TOOLS, calls: CALLS, settings: SETTINGS }

// --- palette: description, fuzzy and new sources -----------------------------
const byDescription = buildPaletteResults(data, 'current facts')
assert.ok(
  byDescription.options.some((option) => option.kind === 'tool' && option.id === 'web_search'),
  'typing words from the description finds the tool',
)
assert.ok(
  !byDescription.options.some((option) => option.kind === 'tool' && option.id === 'memory_set'),
  'a tool whose description does not match stays out',
)

const fuzzy = buildPaletteResults(data, 'web serch')
assert.ok(
  fuzzy.options.some((option) => option.kind === 'tool' && option.id === 'web_search'),
  'a small typo still finds the tool',
)

const profiles = buildPaletteResults(data, 'research')
assert.ok(
  profiles.options.some((option) => option.kind === 'profile' && option.id === 'research'),
  'a profile is searchable',
)
const groups = buildPaletteResults(data, 'memory')
assert.ok(
  groups.options.some((option) => option.kind === 'group' && option.id === 'memory'),
  'a tool group is searchable',
)
const settings = buildPaletteResults(data, 'theme')
assert.ok(
  settings.options.some((option) => option.kind === 'setting' && option.id === 'theme'),
  'a setting is searchable',
)

assert.deepEqual(resolvePaletteTarget({ kind: 'profile', id: 'research' }), {
  view: 'mcp-catalog',
  profile: 'research',
})
assert.deepEqual(resolvePaletteTarget({ kind: 'group', id: 'memory' }), {
  view: 'mcp-catalog',
  group: 'memory',
})
assert.deepEqual(resolvePaletteTarget({ kind: 'setting', id: 'theme' }), {
  view: 'settings',
  setting: 'theme',
})

// --- palette: recently used on top, without duplicates -----------------------
const recentData = { ...data, recent: ['tool:web_search', 'route:costs'] }
const recent = buildPaletteResults(recentData, '')
assert.equal(recent.groups[0]?.source, 'recent', 'the recent group is first')
const recentTools = recent.groups[0]!.options.filter((option) => option.kind === 'tool')
assert.equal(recentTools[0]?.id, 'web_search', 'the most recent tool is first')
const allToolOccurrences = recent.options.filter((option) => option.kind === 'tool' && option.id === 'web_search')
assert.equal(allToolOccurrences.length, 1, 'a recent result is not repeated in its normal group')
assert.ok(
  recent.groups.every((group) => group.source !== 'recent' || group.options.every((option) => option.kind === 'tool' || option.kind === 'route')),
)

const withRecentQuery = buildPaletteResults(recentData, 'costs')
assert.equal(withRecentQuery.groups[0]?.source, 'recent', 'recent matches stay on top while typing')
assert.ok(withRecentQuery.groups[0]?.options.some((option) => option.kind === 'route' && option.id === 'costs'))

// --- deep links ---------------------------------------------------------------
const current = new URL('https://example.org/ui/?view=mcp-catalog&tab=tools&lang=pl&tool=memory_get&group=memory&profile=full&q=old&extra=omit#private')
const shared = new URL(routeDeepLinkUrl(current, 'ważne + nowe'))
assert.equal(shared.pathname, '/ui/')
assert.equal(shared.hash, '')
assert.equal(shared.searchParams.get('q'), 'ważne + nowe')
assert.equal(shared.searchParams.has('extra'), false)
for (const key of ['view', 'tab', 'lang', 'tool', 'group', 'profile']) {
  assert.equal(shared.searchParams.get(key), current.searchParams.get(key))
}
assert.equal(new URL(routeDeepLinkUrl(current, '')).searchParams.has('q'), false)

const link = toolDeepLink('cost_report')
assert.equal(link, '?view=mcp-catalog&tool=cost_report', 'a tool link is stable and readable')
assert.equal(readDeepLink(link).tool, 'cost_report')
assert.equal(readDeepLink('?view=mcp-catalog&profile=research').profile, 'research')
assert.equal(readDeepLink('?view=mcp-catalog&group=memory').group, 'memory')
assert.equal(
  parseViewUrl('?view=tools&tool=cost_report', { views: ['overview', 'mcp-catalog'] }).view,
  'mcp-catalog',
  'the short example alias opens the MCP catalog route',
)
assert.equal(readDeepLink('?view=tools&tool=cost_report').tool, 'cost_report')

// --- DOM: real view, deep link, empty state and error text -------------------
const dom = new JSDOM('<!doctype html><html lang="en"><body><div id="root"></div></body></html>', {
  url: 'http://127.0.0.1:3000/?view=mcp-catalog&tool=cost_report&lang=en',
  pretendToBeVisual: true,
})
const win = dom.window as unknown as Window & typeof globalThis
const copy: Array<keyof typeof win> = [
  'window',
  'document',
  'navigator',
  'localStorage',
  'sessionStorage',
  'HTMLElement',
  'HTMLInputElement',
  'HTMLSelectElement',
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
for (const key of copy) {
  const value = (win as unknown as Record<string, unknown>)[key as string]
  Object.defineProperty(globalThis, key as string, { value, configurable: true, writable: true })
}
;(globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true
class NoopObserver {
  observe(): void {}
  unobserve(): void {}
  disconnect(): void {}
  takeRecords(): [] {
    return []
  }
}
;(globalThis as Record<string, unknown>).ResizeObserver = NoopObserver
;(globalThis as Record<string, unknown>).IntersectionObserver = NoopObserver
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

const fetchLog: string[] = []
const originalFetch = globalThis.fetch
globalThis.fetch = (async (input: string | URL | Request) => {
  const url = String(input)
  fetchLog.push(url)
  let body: unknown = {}
  if (url.includes('/api/tools/catalog')) {
    body = {
      groups: [
        { group: 'costs', tools: ['cost_report'] },
        { group: 'memory', tools: ['memory_set'] },
      ],
      tools: [
        {
          name: 'cost_report',
          title: 'Cost report',
          group: 'costs',
          profiles: ['ops', 'full'],
          description: 'Show token spend by model and profile',
          inputSchema: { type: 'object', properties: {} },
          policy: { action: 'allow', riskLevel: 'low' },
        },
        {
          name: 'memory_set',
          title: 'Remember a fact',
          group: 'memory',
          profiles: ['coding', 'ops'],
          description: 'Write a durable note into agent memory',
          inputSchema: { type: 'object', properties: {} },
          policy: { action: 'allow', riskLevel: 'low' },
        },
      ],
      bridgeServers: [],
    }
  } else if (url.includes('/api/sqlite/databases')) {
    body = { databases: [] }
  } else if (url.includes('/api/coordination-hub')) {
    body = {
      universalRegistry: [],
      agentPresence: [],
      pullReceipts: [],
      sharedEnvPacks: [],
    }
  }
  return {
    ok: true,
    status: 200,
    text: async () => JSON.stringify(body),
  } as Response
}) as typeof fetch

try {
  const { createRoot } = await import('react-dom/client')
  const { applyLang, loadLang, saveLang } = await import('../src/lib/i18n')
  await loadLang('en')
  saveLang('en')
  applyLang('en')
  const { McpCatalogBridgeView } = await import('../src/views/McpCatalogBridgeView')
  const { SqliteDatabaseView } = await import('../src/views/SqliteDatabaseView')
  const { safeErrorMessage } = await import('../src/components/ListState')

  const host = win.document.getElementById('root') as HTMLElement
  const root = createRoot(host)
  await act(async () => {
    root.render(
      createElement(McpCatalogBridgeView, {
        refreshSignal: 0,
        onNavigate: () => {},
        initialToolName: 'cost_report',
      }),
    )
  })
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 80))
  })
  const catalogText = host.textContent ?? ''
  assert.ok(catalogText.includes('Cost report'), 'the deep link opens the named tool')
  assert.ok(catalogText.includes('Show token spend by model and profile'), 'the tool detail shows the description')
  assert.ok(
    host.querySelector('[data-copy-link="tool"]'),
    'the tool detail has a copy-link button',
  )
  await act(async () => {
    root.unmount()
  })

  // Empty list state in a real route with an action button.
  fetchLog.length = 0
  const emptyRoot = createRoot(host)
  await act(async () => {
    emptyRoot.render(createElement(SqliteDatabaseView, { refreshSignal: 0 }))
  })
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 80))
  })
  const emptyText = host.textContent ?? ''
  assert.ok(emptyText.includes('No rows yet. Refresh to load the data.'), 'the empty state explains what to do')
  const refresh = Array.from(host.querySelectorAll('button')).find(
    (button) => button.textContent?.trim() === 'Refresh' && button.closest('[data-list-state="empty"]'),
  )
  assert.ok(refresh, 'the empty state has a button for the next action')
  const beforeClicks = fetchLog.length
  await act(async () => {
    refresh.dispatchEvent(new win.MouseEvent('click', { bubbles: true }))
  })
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 40))
  })
  assert.ok(fetchLog.length > beforeClicks, 'the empty-state action reloads the list')
  await act(async () => {
    emptyRoot.unmount()
  })

  // Error text keeps the first line and drops stack frames.
  assert.equal(
    safeErrorMessage(new Error('Boom while loading\n    at handler (server.ts:12:3)'), 'Fallback'),
    'Boom while loading',
  )
  assert.equal(safeErrorMessage('plain failure', 'Fallback'), 'plain failure')
} finally {
  globalThis.fetch = originalFetch
}

console.log('console-find: palette description/fuzzy search, profiles, groups, settings, recents, deep link, empty state OK')
