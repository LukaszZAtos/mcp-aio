/**
 * Guard for the R65 search probe console route.
 *
 * - The probe uses the real `searchToolCatalog` scorer from the server and
 *   returns the same top hit for an example query, with a score and reasons.
 * - An off-domain query returns the explicit rejected state, not a tool.
 * - The API route never reads or writes the usage-learning store.
 * - The route is registered in the sidebar, palette source, width proof and
 *   axe scan.
 * - The real SearchProbeView renders its initial empty state, the result view
 *   and the off-domain state, and sends the localized language with the query.
 *
 * Run from console/:
 *   npx tsx tests/search-probe-view.test.ts
 */
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

import { JSDOM } from 'jsdom'
import { act, createElement } from 'react'

import { TOOL_GROUPS } from '../agent-env-mcp-server/src/tools/env.js'
import { buildProbeCatalog, probeToolSearch } from '../src/server/tool-search-probe.ts'
import { isProbeLang, type ToolSearchProbeResponse } from '../src/lib/tool-search-probe.ts'
import { readServerSource } from './server-source.js'

const consoleRoot = process.cwd()

interface SnapshotTool {
  name: string
  title?: string | null
  description?: string | null
  inputSchema?: Record<string, unknown> | null
  outputSchema?: Record<string, unknown> | null
}
interface SnapshotFile {
  profiles: Record<string, { tools: SnapshotTool[] }>
}

const snapshot = JSON.parse(
  readFileSync(join(consoleRoot, 'docs', 'proof-agent-ux', 'tools-snapshot.json'), 'utf8'),
) as SnapshotFile
const groupByTool = new Map<string, string>()
for (const group of TOOL_GROUPS) {
  for (const tool of group.tools) {
    if (!groupByTool.has(tool)) groupByTool.set(tool, group.group)
  }
}
const catalog = buildProbeCatalog(snapshot.profiles.full?.tools ?? [], groupByTool)
assert.ok(catalog.length > 300, 'probe catalog has the full tool set')

// --- real scorer: example query finds memory_set with score and reasons ------
const found = probeToolSearch(catalog, 'zapisz notatke w pamieci', 'pl')
assert.equal(found.rejected, false)
assert.ok(found.count > 0, 'example query has hits')
assert.ok(found.count <= 8, 'probe shows at most 8 hits')
const top = found.matches[0]!
assert.equal(top.name, 'memory_set')
assert.equal(top.group, 'memory')
assert.ok(top.score > 0, 'top hit has a positive score')
assert.ok(top.explanation, 'top hit carries the scoring trace')
assert.equal(top.explanation?.actionMatched, true)
assert.equal(top.explanation?.actionIntent, 'set')
assert.ok((top.explanation?.terms.length ?? 0) >= 2, 'trace lists matched query words')
assert.ok(
  top.explanation?.terms.every((term) => typeof term.points === 'number' && term.points > 0),
  'each matched term has points',
)
assert.ok(
  top.explanation?.events.some((event) => event.kind === 'action_match' && event.op === 'multiply'),
  'trace includes the action-match bonus',
)

// --- off-domain query is rejected, not turned into a tool answer -------------
const offDomain = probeToolSearch(catalog, 'zamow pizze z ananasem', 'pl')
assert.equal(offDomain.rejected, true)
assert.equal(offDomain.count, 0)
assert.equal(offDomain.matches.length, 0)
assert.equal(offDomain.cutoff, undefined)
const gitProbe = probeToolSearch(catalog, 'git', 'en')
assert.ok(gitProbe.cutoff)
assert.ok(gitProbe.cutoff.removed.some(item => item.name === 'repo_pack'))
assert.ok(gitProbe.cutoff.removed.every(item => item.score < gitProbe.cutoff!.threshold))
assert.ok(gitProbe.cutoff.removed.every(item => !gitProbe.matches.some(hit => hit.name === item.name)))
assert.ok(gitProbe.cutoff.removed.length + gitProbe.count <= 8)
assert.ok(offDomain.nearestTools.length > 0, 'off-domain result lists nearest catalog tools as hints')

assert.equal(isProbeLang('pl'), true)
assert.equal(isProbeLang('uk'), true)
assert.equal(isProbeLang('xx'), false)

// --- the probe never touches usage learning ----------------------------------
const probeSource = readFileSync(join(consoleRoot, 'src', 'server', 'tool-search-probe.ts'), 'utf8')
assert.ok(!probeSource.includes('usageLearning'), 'probe helper has no usage-learning reference')
assert.ok(!probeSource.includes('usage:'), 'probe does not pass a usage ranking provider')
const serverSource = readServerSource(join(consoleRoot, 'server.ts'))
const routeStart = serverSource.indexOf("app.post('/api/tool-search-probe'")
assert.ok(routeStart >= 0, 'server registers POST /api/tool-search-probe')
const routeEnd = serverSource.indexOf('// R13 audit log', routeStart)
assert.ok(routeEnd > routeStart, 'probe route has an end marker')
const routeSource = serverSource.slice(routeStart, routeEnd)
assert.ok(routeSource.includes('withInMemoryMcpClient'), 'probe reads the live tool catalog')
assert.ok(!routeSource.includes('usageLearning'), 'probe route does not touch usage learning')
assert.ok(!routeSource.includes('recordSearch'), 'probe route does not record a search query')

// --- route registration ------------------------------------------------------
const appSource = readFileSync(join(consoleRoot, 'src', 'App.tsx'), 'utf8')
assert.ok(appSource.includes("id: 'search'"), 'sidebar has the search route')
assert.ok(appSource.includes("labelKey: 'nav.search'"), 'sidebar label uses the catalog key')
assert.ok(appSource.includes('SearchProbeView'), 'App lazy-loads SearchProbeView')
assert.ok(appSource.includes("section === 'search'"), 'App renders SearchProbeView for the route')
assert.ok(readFileSync(join(consoleRoot, 'src', 'types.ts'), 'utf8').includes("| 'search'"), 'NavSection includes search')
assert.ok(readFileSync(join(consoleRoot, 'scripts', 'i18n-widths.mts'), 'utf8').includes("id: 'search'"), 'width proof includes search')
assert.ok(readFileSync(join(consoleRoot, 'scripts', 'axe-scan.mts'), 'utf8').includes("'search'"), 'axe scan includes search')
const base = JSON.parse(readFileSync(join(consoleRoot, 'scripts', 'i18n-base.json'), 'utf8')) as Array<{ key: string }>
for (const key of ['nav.search', 'navShort.search', 'search.title', 'search.offdomain.title', 'search.results.score']) {
  assert.ok(base.some((entry) => entry.key === key), `catalog has ${key}`)
}

// --- real view: initial empty state, result and off-domain state ------------
const dom = new JSDOM('<!doctype html><html lang="en"><body><div id="root"></div></body></html>', {
  url: 'http://127.0.0.1:3000/?view=search&lang=en',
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

const calls: Array<{ url: string; body: unknown; method: string }> = []
const originalFetch = globalThis.fetch
globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
  const body = typeof init?.body === 'string' ? (JSON.parse(init.body) as { query?: string; lang?: string }) : {}
  calls.push({ url: String(input), body, method: init?.method ?? 'GET' })
  const query = body.query ?? ''
  const result: ToolSearchProbeResponse =
    query === 'zamow pizze z ananasem'
      ? {
          ok: true,
          query,
          lang: 'pl',
          count: 0,
          rejected: true,
          matches: [],
          nearestTools: ['tool_search', 'capability_lookup'],
        }
      : {
          ok: true,
          query,
          lang: 'pl',
          count: 1,
          rejected: false,
          cutoff: { threshold: 155.775, removed: [{ name: 'memory_list', score: 32.5 }] },
          matches: [
            {
              name: 'memory_set',
              group: 'memory',
              score: 207.7,
              explanation: {
                score: 207.7,
                actionIntent: 'set',
                actionMatched: true,
                terms: [
                  { term: 'zapisz', field: 'name', points: 6.4, action: true },
                  { term: 'notatke', field: 'name', points: 26.9, action: false },
                ],
                events: [{ kind: 'action_match', op: 'multiply', value: 1.35 }],
              },
            },
          ],
          nearestTools: [],
        }
  return {
    ok: true,
    status: 200,
    text: async () => JSON.stringify(result),
  } as Response
}) as typeof fetch

try {
  const { createRoot } = await import('react-dom/client')
  const { applyLang, loadLang, saveLang } = await import('../src/lib/i18n')
  await loadLang('en')
  saveLang('en')
  applyLang('en')
  const { SearchProbeView } = await import('../src/views/SearchProbeView')
  const root = createRoot(win.document.getElementById('root') as HTMLElement)
  await act(async () => {
    root.render(createElement(SearchProbeView))
  })

  let text = win.document.body.textContent ?? ''
  assert.ok(text.includes('Enter a query and choose a language'), 'initial empty state is visible')
  assert.ok(text.includes('No learning write'), 'probe is marked as no-learning-write')

  const form = win.document.querySelector('form') as HTMLFormElement
  const input = win.document.querySelector('#search-probe-query') as HTMLInputElement
  const langSelect = win.document.querySelector('#search-probe-lang') as HTMLSelectElement
  assert.ok(form && input && langSelect, 'query form controls exist')

  // Empty submit shows a localized validation alert, not a request.
  await act(async () => {
    form.dispatchEvent(new win.Event('submit', { bubbles: true, cancelable: true }))
  })
  assert.ok((win.document.querySelector('[role="alert"]')?.textContent ?? '').includes('Enter a query to check the result.'))
  assert.equal(calls.length, 0, 'empty query does not call the API')

  const setValue = (element: HTMLInputElement | HTMLSelectElement, value: string) => {
    const proto = element.tagName === 'SELECT' ? win.HTMLSelectElement.prototype : win.HTMLInputElement.prototype
    const setter = Object.getOwnPropertyDescriptor(proto, 'value')?.set
    setter?.call(element, value)
    element.dispatchEvent(new win.Event('input', { bubbles: true }))
    element.dispatchEvent(new win.Event('change', { bubbles: true }))
  }

  await act(async () => {
    setValue(langSelect, 'pl')
    setValue(input, 'zapisz notatke w pamieci')
  })
  await act(async () => {
    form.dispatchEvent(new win.Event('submit', { bubbles: true, cancelable: true }))
  })
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 30))
  })
  text = win.document.body.textContent ?? ''
  assert.equal(calls.length, 1, 'found query calls the probe API once')
  assert.equal(calls[0]!.url, '/api/tool-search-probe')
  assert.equal(calls[0]!.method, 'POST')
  assert.deepEqual(calls[0]!.body, { query: 'zapisz notatke w pamieci', lang: 'pl' })
  assert.ok(text.includes('memory_set'), 'top tool name is shown')
  assert.ok(text.includes('207.7 pts'), 'score is shown')
  const filtered = win.document.querySelector('details')
  assert.ok(filtered && !filtered.open)
  assert.ok(filtered.textContent?.includes('155.775'))
  assert.ok(filtered.textContent?.includes('memory_list'))
  assert.ok(filtered.textContent?.includes('32.5 pts'))
  assert.ok(text.includes('Action matches the “save” intent'), 'action-match reason is localized')
  assert.ok(text.includes('Word “zapisz”: tool name (+6.4)'), 'word match reason is localized')
  assert.ok(text.includes('action match bonus (×1.35)'), 'score event reason is localized')
  assert.equal(win.document.querySelector('[role="alert"]'), null)

  await act(async () => {
    setValue(input, 'zamow pizze z ananasem')
  })
  await act(async () => {
    form.dispatchEvent(new win.Event('submit', { bubbles: true, cancelable: true }))
  })
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 30))
  })
  text = win.document.body.textContent ?? ''
  assert.equal(win.document.querySelector('details'), null)
  assert.ok(text.includes('Outside the tool domain'), 'off-domain heading is visible')
  assert.ok(text.includes('This query would be rejected.'), 'off-domain explanation is visible')
  assert.ok(text.includes('tool_search'), 'nearest tools are shown as hints')
  assert.equal(win.document.querySelector('[role="alert"]'), null, 'off-domain state is not an error alert')
  await act(async () => {
    root.unmount()
  })
} finally {
  globalThis.fetch = originalFetch
}

console.log('search-probe-view: real scorer, off-domain, no-learning-write, route, initial/result/off-domain render OK')
