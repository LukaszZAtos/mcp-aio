/**
 * Guard for the R109 deliveries console view (`?view=deliveries`).
 *
 * - The route is registered in the sidebar, Ctrl/Cmd+K palette source, width
 *   proof, axe scan, NavSection type and all six language catalogs.
 * - The real DeliveriesView renders summary/byResult, the light delivery table,
 *   filters (query + summary refresh), cursor pagination, loading, empty,
 *   filtered-empty, error/retry, invalid data and disabled states.
 * - Replay opens a dialog (never window.confirm), supports Escape/cancel/focus,
 *   posts events/replay, refreshes the list and shows msg_replay_… + replay:true.
 * - Secrets, URLs, headers and event content never reach the DOM.
 *
 * Run from console/:
 *   npx tsx tests/deliveries-view.test.ts
 */
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

import { JSDOM } from 'jsdom'
import { act, createElement } from 'react'

import { buildPaletteResults, resolvePaletteTarget } from '../src/lib/palette-search.ts'

const consoleRoot = process.cwd()

// --- route registration, palette and i18n catalog coverage -------------------
const appSource = readFileSync(join(consoleRoot, 'src', 'App.tsx'), 'utf8')
assert.ok(appSource.includes("id: 'deliveries'"), 'sidebar has the deliveries route')
assert.ok(appSource.includes("labelKey: 'nav.deliveries'"), 'sidebar label uses the catalog key')
assert.ok(appSource.includes('DeliveriesView'), 'App lazy-loads DeliveriesView')
assert.ok(appSource.includes("section === 'deliveries'"), 'App renders DeliveriesView for the route')
assert.ok(appSource.includes('routes={NAV_ITEMS.map'), 'Ctrl/Cmd+K palette receives all nav routes')
assert.ok(readFileSync(join(consoleRoot, 'src', 'types.ts'), 'utf8').includes("| 'deliveries'"), 'NavSection includes deliveries')
assert.ok(
  readFileSync(join(consoleRoot, 'scripts', 'i18n-widths.mts'), 'utf8').includes("id: 'deliveries'"),
  'width proof includes deliveries',
)
assert.ok(
  readFileSync(join(consoleRoot, 'scripts', 'axe-scan.mts'), 'utf8').includes("'deliveries'"),
  'axe scan includes deliveries',
)
const paletteHit = buildPaletteResults(
  {
    routes: [{ id: 'deliveries', label: 'Event deliveries', short: 'Deliveries' }],
    tools: [],
    calls: [],
  },
  'deliveries',
)
assert.ok(
  paletteHit.options.some((option) => option.kind === 'route' && option.id === 'deliveries'),
  'palette search finds deliveries',
)
assert.deepEqual(resolvePaletteTarget({ kind: 'route', id: 'deliveries' }), { view: 'deliveries' })

const viewSource = readFileSync(join(consoleRoot, 'src', 'views', 'DeliveriesView.tsx'), 'utf8')
assert.ok(!viewSource.includes('window.confirm'), 'replay never uses window.confirm')
assert.ok(!/(?<!Replay)\bconfirm\s*\(/.test(viewSource), 'replay never calls confirm()')
assert.ok(viewSource.includes('role="dialog"'), 'replay uses a dialog')
assert.ok(viewSource.includes('aria-modal="true"'), 'dialog is modal')

const base = JSON.parse(readFileSync(join(consoleRoot, 'scripts', 'i18n-base.json'), 'utf8')) as Array<{
  key: string
  pl: string
  en: string
}>
const baseKeys = new Set(base.map((entry) => entry.key))
const deliveryKeys = base.filter((entry) => entry.key.startsWith('deliveries.')).map((entry) => entry.key)
assert.ok(deliveryKeys.length >= 80, 'base catalog holds the deliveries keys')
for (const key of ['nav.deliveries', 'navShort.deliveries', ...deliveryKeys]) {
  assert.ok(baseKeys.has(key), `base catalog has ${key}`)
}
// Every __t('…') key in the view exists in the base catalog.
for (const match of viewSource.matchAll(/__t\(\s*'([^']+)'/g)) {
  assert.ok(baseKeys.has(match[1]!), `view key ${match[1]} exists in the base catalog`)
}
for (const match of viewSource.matchAll(/'((?:deliveries|nav|navShort)\.[a-zA-Z0-9_.]+)'/g)) {
  assert.ok(baseKeys.has(match[1]!), `referenced key ${match[1]} exists in the base catalog`)
}
const { CATALOGS, loadLang } = await import('../src/lib/i18n.ts')
for (const lang of ['pl', 'en', 'de', 'es', 'fr', 'uk'] as const) await loadLang(lang)
for (const lang of ['pl', 'en', 'de', 'es', 'fr', 'uk'] as const) {
  for (const key of ['nav.deliveries', 'navShort.deliveries', ...deliveryKeys]) {
    const text = (CATALOGS[lang] as Record<string, string>)[key]
    assert.ok(text && text.trim(), `${lang} catalog has ${key}`)
  }
}

// --- real view renders all states -------------------------------------------
const dom = new JSDOM('<!doctype html><html lang="en"><body><div id="root"></div></body></html>', {
  url: 'http://127.0.0.1:3000/?view=deliveries&lang=en',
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
  'HTMLSelectElement',
  'HTMLButtonElement',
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
let confirmCalls = 0
win.confirm = () => {
  confirmCalls += 1
  return true
}

const generatedAt = '2026-12-17T12:00:00.000Z'
const secretRow = {
  url: 'https://hook.example/SECRET_URL',
  secret: 'WEBHOOK_SECRET',
  headers: { Authorization: 'Bearer HEADER_SECRET' },
  content: 'EVENT_BODY_SECRET',
  error: 'https://hook.example/error?token=HEADER_SECRET',
  ownerId: 'owner-secret',
}
const rowDelivered = {
  id: 'wdel_1_abc',
  seq: 1,
  subscriptionId: 'wsub_test',
  eventName: 'feedback.created',
  eventId: 'evt_1',
  eventSeq: 1,
  webhookId: 'msg_wsub_test_1',
  attempt: 1,
  replay: false,
  timestamp: '2026-12-17T11:59:00.000Z',
  durationMs: 12,
  outcome: 'delivered',
  httpStatus: 200,
  ...secretRow,
}
const rowFailed = {
  id: 'wdel_2_def',
  seq: 2,
  subscriptionId: 'wsub_test',
  eventName: 'feedback.created',
  eventId: 'evt_2',
  eventSeq: 2,
  webhookId: 'msg_wsub_test_2',
  attempt: 2,
  replay: false,
  timestamp: '2026-12-17T11:58:00.000Z',
  durationMs: 500,
  outcome: 'http_error',
  httpStatus: 500,
  ...secretRow,
}
const rowReplay = {
  id: 'wdel_4_new',
  seq: 4,
  subscriptionId: 'wsub_test',
  eventName: 'feedback.created',
  eventId: 'evt_4',
  eventSeq: 4,
  webhookId: 'msg_replay_wsub_test_3_deadbeef',
  attempt: 1,
  replay: true,
  timestamp: '2026-12-17T12:01:00.000Z',
  durationMs: 18,
  outcome: 'delivered',
  httpStatus: 200,
}
const summaryMain = {
  attempts: 3,
  delivered: 1,
  failed: 2,
  byResult: { delivered: 1, http_error: 1, timeout: 1 },
}
const mainPage = (overrides: Record<string, unknown> = {}) => ({
  ok: true,
  enabled: true,
  generatedAt,
  deliveries: [rowDelivered, rowFailed],
  summary: summaryMain,
  cursor: 'cursor_page_2',
  hasMore: true,
  truncated: false,
  limit: 50,
  ...overrides,
})
const failedPage = (overrides: Record<string, unknown> = {}) => ({
  ok: true,
  enabled: true,
  generatedAt,
  deliveries: [{ ...rowFailed, outcome: 'timeout', httpStatus: null }],
  summary: { attempts: 2, delivered: 0, failed: 2, byResult: { timeout: 2 } },
  cursor: null,
  hasMore: false,
  truncated: false,
  limit: 50,
  ...overrides,
})
const subscriptionsBody = {
  ok: true,
  enabled: true,
  subscriptions: [
    { id: 'wsub_test', name: 'feedback.created', status: 'active', expiresAt: '2026-12-18T12:00:00.000Z' },
    { id: 'wsub_second', name: 'tool.called', status: 'active', expiresAt: '2026-12-18T12:00:00.000Z' },
  ],
}

type MockResult = { status?: number; body?: unknown; throw?: boolean; delayMs?: number; deferred?: Promise<MockResult> }
interface Call {
  path: string
  method: string
  body: unknown
}
type Handler = (url: URL, init: RequestInit | undefined) => MockResult | Promise<MockResult>
let handler: Handler = () => ({ body: mainPage() })
const calls: Call[] = []
let replayPosts: Array<{ subscriptionId?: string; webhookId?: string }> = []
const originalFetch = globalThis.fetch
globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
  const url = new URL(String(input), 'http://127.0.0.1:3000')
  calls.push({
    path: `${url.pathname}${url.search}`,
    method: init?.method ?? 'GET',
    body: init?.body ? JSON.parse(String(init.body)) : undefined,
  })
  let result = await handler(url, init)
  if (result.deferred) result = await result.deferred
  if (result.delayMs) await new Promise((resolve) => setTimeout(resolve, result.delayMs))
  if (result.throw) {
    const error = new Error('request failed') as Error & { status?: number }
    if (result.status) error.status = result.status
    throw error
  }
  const status = result.status ?? 200
  return {
    ok: status >= 200 && status < 300,
    status,
    text: async () => JSON.stringify(result.body ?? {}),
  } as Response
}) as typeof fetch

const mounted: Array<{ unmount: () => void }> = []
try {
  const { createRoot } = await import('react-dom/client')
  const { applyLang, loadLang, saveLang } = await import('../src/lib/i18n.ts')
  await loadLang('en')
  saveLang('en')
  applyLang('en')
  const { DeliveriesView } = await import('../src/views/DeliveriesView.tsx')

  function resetUrl(search = '?view=deliveries&lang=en') {
    win.history.replaceState(null, '', `/${search}`)
  }

  async function mount(waitMs = 40) {
    const container = win.document.createElement('div')
    win.document.body.appendChild(container)
    const root = createRoot(container)
    mounted.push(root)
    await act(async () => {
      root.render(createElement(DeliveriesView))
      if (waitMs > 0) await new Promise((resolve) => setTimeout(resolve, waitMs))
    })
    return { root, container }
  }

  function findButton(container: HTMLElement, label: string): HTMLButtonElement | undefined {
    return Array.from(container.querySelectorAll('button')).find((button) =>
      (button.textContent ?? '').includes(label),
    )
  }
  function findButtonExact(container: HTMLElement, label: string): HTMLButtonElement | undefined {
    return Array.from(container.querySelectorAll('button')).find(
      (button) => (button.textContent ?? '').trim() === label,
    )
  }
  function setSelect(select: HTMLSelectElement, value: string) {
    const setter = Object.getOwnPropertyDescriptor(win.HTMLSelectElement.prototype, 'value')!.set!
    setter.call(select, value)
    select.dispatchEvent(new win.Event('change', { bubbles: true }))
  }
  function setInput(input: HTMLInputElement, value: string) {
    const setter = Object.getOwnPropertyDescriptor(win.HTMLInputElement.prototype, 'value')!.set!
    setter.call(input, value)
    input.dispatchEvent(new win.Event('input', { bubbles: true }))
  }
  function click(element: Element) {
    element.dispatchEvent(new win.MouseEvent('click', { bubbles: true }))
  }
  function lastDeliveryCall(): URL {
    const found = [...calls].reverse().find((call) => call.path.startsWith('/api/events/deliveries'))
    assert.ok(found, 'a deliveries request was made')
    return new URL(found.path, 'http://127.0.0.1:3000')
  }
  const defaultHandler: Handler = (url) => {
    if (url.pathname === '/api/events/subscriptions') return { body: subscriptionsBody }
    if (url.pathname === '/api/events/replay') return { status: 500, body: { ok: false, error: 'unexpected_replay' } }
    const outcome = url.searchParams.get('outcome')
    if (outcome === 'failed') return { body: failedPage() }
    if (url.searchParams.get('cursor') === 'cursor_page_2') {
      return {
        body: mainPage({
          deliveries: [
            {
              id: 'wdel_3_ghi',
              seq: 3,
              subscriptionId: 'wsub_second',
              eventName: '',
              eventId: 'evt_3',
              webhookId: '',
              attempt: null,
              replay: false,
              timestamp: '2026-12-17T11:57:00.000Z',
              durationMs: null,
              outcome: 'delivered',
              httpStatus: null,
            },
          ],
          cursor: null,
          hasMore: false,
        }),
      }
    }
    return { body: mainPage() }
  }

  // 1) Full view: calls, summary, byResult, table semantics, privacy, live region.
  resetUrl()
  calls.length = 0
  replayPosts = []
  handler = defaultHandler
  const full = await mount()
  let text = full.container.textContent ?? ''
  assert.ok(text.includes('Event deliveries'), 'title is visible')
  assert.ok(text.includes('webhook log · manual replay'), 'badge is visible')
  assert.equal(full.container.querySelectorAll('[aria-live]').length, 1, 'single aria-live region')
  const live = full.container.querySelector('[aria-live]') as HTMLElement
  assert.ok((live.textContent ?? '').includes('Showing 2 of 3 attempts.'), 'live region describes shown/total')
  assert.ok(text.includes('Attempts') && text.includes('Delivered') && text.includes('Failed'), 'summary labels are visible')
  assert.ok(text.includes('Outcome breakdown (byResult)'), 'byResult section is visible')
  assert.ok(text.includes('http_error') && text.includes('timeout'), 'byResult outcomes are visible')
  const summaryValues = Array.from(full.container.querySelectorAll('dl dd')).map((node) => (node.textContent ?? '').trim())
  assert.deepEqual(summaryValues.slice(0, 3), ['3', '1', '2'], 'summary shows attempts, delivered, failed')
  assert.ok(text.includes('Loaded 2 of 3 attempts; subscriptions: 2.'), 'loaded line shows shown/total/subscriptions')
  const table = full.container.querySelector('table')
  assert.ok(table, 'delivery table is present')
  const caption = table!.querySelector('caption')
  assert.ok(caption && (caption.textContent ?? '').includes('Webhook deliveries:'), 'table has a screen-reader caption')
  assert.equal(table!.querySelectorAll('thead th[scope="col"]').length, 6, 'six column headers use scope=col')
  assert.equal(table!.querySelectorAll('tbody tr').length, 2, 'two delivery rows are visible')
  for (const expected of ['wdel_1_abc', 'wdel_2_def', 'msg_wsub_test_1', 'wsub_test', 'feedback.created', 'evt_1', 'http_error']) {
    assert.ok(text.includes(expected), `row field ${expected} is visible`)
  }
  for (const secret of [
    'SECRET_URL',
    'WEBHOOK_SECRET',
    'HEADER_SECRET',
    'EVENT_BODY_SECRET',
    'owner-secret',
    'Authorization',
    'https://hook.example',
    'EVENT_BODY',
  ]) {
    assert.ok(!text.includes(secret), `DOM never contains ${secret}`)
    assert.ok(!full.container.innerHTML.includes(secret), `HTML never contains ${secret}`)
  }
  assert.equal(full.container.querySelector('input[name="outcomeExact"]'), null, 'exact input hidden in all mode')
  const outcomeSelect = full.container.querySelector('#deliveries-filter-outcome') as HTMLSelectElement
  const subscriptionSelect = full.container.querySelector('#deliveries-filter-subscription') as HTMLSelectElement
  const limitSelect = full.container.querySelector('#deliveries-filter-limit') as HTMLSelectElement
  assert.equal(outcomeSelect.value, 'all')
  assert.equal(subscriptionSelect.value, '')
  assert.equal(limitSelect.value, '50')
  assert.ok(Array.from(subscriptionSelect.options).some((option) => option.textContent === 'feedback.created (wsub_test)'))
  assert.deepEqual(
    Array.from(limitSelect.options).map((option) => option.value),
    ['10', '25', '50', '100'],
  )
  for (const id of ['deliveries-filter-outcome', 'deliveries-filter-subscription', 'deliveries-filter-limit']) {
    const input = full.container.querySelector(`#${id}`)
    assert.ok(input && full.container.querySelector(`label[for="${id}"]`), `label exists for ${id}`)
  }
  assert.equal(calls.filter((call) => call.path === '/api/events/deliveries?limit=50').length, 1, 'initial list query')
  assert.ok(calls.some((call) => call.path === '/api/events/subscriptions'), 'subscriptions query')

  // Replay dialog: focus, description, Escape, cancel and no window.confirm.
  const replayButtons = Array.from(full.container.querySelectorAll('tbody button')).filter(
    (button) => (button.textContent ?? '').trim() === 'Replay',
  )
  assert.equal(replayButtons.length, 2, 'replay button per delivery row')
  const firstReplay = replayButtons[0] as HTMLButtonElement
  await act(async () => {
    click(firstReplay)
    await new Promise((resolve) => setTimeout(resolve, 15))
  })
  assert.equal(confirmCalls, 0, 'no window.confirm call')
  let dialog = full.container.querySelector('[role="dialog"]') as HTMLElement | null
  assert.ok(dialog, 'replay opens a dialog')
  assert.equal(dialog!.getAttribute('aria-modal'), 'true')
  text = dialog!.textContent ?? ''
  assert.ok(text.includes('Confirm manual replay'), 'dialog title is visible')
  assert.ok(text.includes('feedback.created') && text.includes('for subscription feedback.created'), 'dialog names event and subscription')
  assert.ok(text.includes('replay: true'), 'dialog explains replay: true')
  assert.ok(text.includes('msg_wsub_test_1'), 'dialog shows the webhook id')
  const confirmButton = dialog!.querySelector('button[aria-busy]') as HTMLButtonElement | null
  assert.ok(confirmButton && (confirmButton.textContent ?? '').includes('Replay now'), 'dialog confirm button is present')
  await new Promise((resolve) => setTimeout(resolve, 30))
  assert.equal(win.document.activeElement, confirmButton, 'dialog focuses the confirm button')
  await act(async () => {
    dialog!.dispatchEvent(new win.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    await new Promise((resolve) => setTimeout(resolve, 15))
  })
  assert.equal(full.container.querySelector('[role="dialog"]'), null, 'Escape closes the dialog')
  assert.equal(win.document.activeElement, firstReplay, 'focus returns to the replay trigger after Escape')

  await act(async () => {
    click(firstReplay)
    await new Promise((resolve) => setTimeout(resolve, 15))
  })
  dialog = full.container.querySelector('[role="dialog"]') as HTMLElement | null
  assert.ok(dialog)
  const cancelButton = findButtonExact(dialog!, 'Cancel')!
  await act(async () => {
    click(cancelButton)
    await new Promise((resolve) => setTimeout(resolve, 15))
  })
  assert.equal(full.container.querySelector('[role="dialog"]'), null, 'Cancel closes the dialog')
  assert.equal(win.document.activeElement, firstReplay, 'focus returns to the trigger after Cancel')

  // Cursor pagination: Load more appends rows, keeps summary, updates live.
  const loadMore = findButton(full.container, 'Load more')
  assert.ok(loadMore, 'Load more button is present')
  await act(async () => {
    click(loadMore!)
    await new Promise((resolve) => setTimeout(resolve, 40))
  })
  const moreCall = lastDeliveryCall()
  assert.equal(moreCall.searchParams.get('cursor'), 'cursor_page_2', 'Load more passes the cursor')
  assert.equal(moreCall.searchParams.get('limit'), '50', 'Load more keeps the limit')
  text = full.container.textContent ?? ''
  assert.equal(full.container.querySelectorAll('tbody tr').length, 3, 'third row is appended')
  assert.ok(text.includes('wdel_3_ghi'), 'second page row is visible')
  assert.ok(text.includes('unknown event type'), 'missing event type fallback is visible')
  assert.ok(text.includes('no webhook-id'), 'missing webhook-id fallback is visible')
  const noWebhookButton = Array.from(full.container.querySelectorAll('tbody button')).find(
    (button) => (button.textContent ?? '').trim() === 'Replay' && (button as HTMLButtonElement).disabled,
  )
  assert.ok(noWebhookButton, 'replay is disabled for a row without webhook-id')
  assert.equal(full.container.querySelector('tbody tr:nth-child(2) button')!.hasAttribute('aria-label'), true, 'replay has aria-label')
  assert.equal(findButton(full.container, 'Load more'), undefined, 'Load more disappears without a next cursor')
  assert.ok(text.includes('Loaded 3 of 3 attempts'), 'loaded line updated after append')
  assert.ok((full.container.querySelector('[aria-live]')!.textContent ?? '').includes('Showing 3 of 3 attempts.'), 'live region updated')
  assert.equal((full.container.querySelector('dl dd')!.textContent ?? '').trim(), '3', 'summary stays the filtered total')
  await act(async () => full.root.unmount())

  // 2) Filters: exact/outcome, subscription, limit, URL and summary changes.
  resetUrl()
  calls.length = 0
  handler = (url) => {
    if (url.pathname === '/api/events/subscriptions') return { body: subscriptionsBody }
    const outcome = url.searchParams.get('outcome')
    if (outcome === 'failed') return { body: failedPage() }
    if (outcome === 'timeout') return { body: failedPage() }
    return { body: mainPage() }
  }
  const filtered = await mount()
  const outcome = filtered.container.querySelector('#deliveries-filter-outcome') as HTMLSelectElement
  await act(async () => {
    setSelect(outcome, 'failed')
    await new Promise((resolve) => setTimeout(resolve, 40))
  })
  assert.ok(win.location.search.includes('outcome=failed'), 'URL records outcome=failed')
  assert.equal(lastDeliveryCall().searchParams.get('outcome'), 'failed', 'request uses outcome=failed')
  text = filtered.container.textContent ?? ''
  assert.ok(text.includes('wdel_2_def'), 'failed row is visible')
  assert.ok(!text.includes('wdel_1_abc'), 'delivered row is hidden by filter')
  assert.ok(text.includes('timeout'), 'failed page outcome is visible')
  assert.equal((filtered.container.querySelector('dl dd')!.textContent ?? '').trim(), '2', 'summary updated for filtered set')
  const summaryCards = Array.from(filtered.container.querySelectorAll('dl dd')).map((node) => (node.textContent ?? '').trim())
  assert.deepEqual(summaryCards, ['2', '0', '2'], 'filtered summary shows attempts/delivered/failed')

  // Exact outcome filter.
  await act(async () => {
    setSelect(outcome, 'exact')
    await new Promise((resolve) => setTimeout(resolve, 30))
  })
  const exactInput = filtered.container.querySelector('#deliveries-filter-outcome-exact') as HTMLInputElement
  assert.ok(exactInput, 'exact outcome input appears')
  assert.ok(filtered.container.querySelector('label[for="deliveries-filter-outcome-exact"]'), 'exact input has label')
  await act(async () => {
    setInput(exactInput, 'timeout')
    await new Promise((resolve) => setTimeout(resolve, 40))
  })
  assert.ok(win.location.search.includes('outcome=timeout'), 'URL records exact outcome')
  assert.equal(lastDeliveryCall().searchParams.get('outcome'), 'timeout', 'request uses exact outcome')
  assert.equal(
    (filtered.container.querySelector('#deliveries-filter-outcome-exact') as HTMLInputElement).value,
    'timeout',
    'exact input keeps its value',
  )

  // Subscription and limit filters.
  const subscription = filtered.container.querySelector('#deliveries-filter-subscription') as HTMLSelectElement
  const limit = filtered.container.querySelector('#deliveries-filter-limit') as HTMLSelectElement
  await act(async () => {
    setSelect(subscription, 'wsub_test')
    await new Promise((resolve) => setTimeout(resolve, 40))
  })
  assert.ok(win.location.search.includes('subscriptionId=wsub_test'), 'URL records subscription')
  assert.equal(lastDeliveryCall().searchParams.get('subscriptionId'), 'wsub_test')
  await act(async () => {
    setSelect(limit, '25')
    await new Promise((resolve) => setTimeout(resolve, 40))
  })
  assert.ok(win.location.search.includes('limit=25'), 'URL records limit')
  assert.equal(lastDeliveryCall().searchParams.get('limit'), '25')
  const clearButtons = Array.from(filtered.container.querySelectorAll('button')).filter(
    (button) => (button.textContent ?? '').includes('Clear filters'),
  )
  assert.ok(clearButtons.length >= 1, 'Clear filters appears when filters are active')
  await act(async () => {
    click(clearButtons[0]!)
    await new Promise((resolve) => setTimeout(resolve, 40))
  })
  assert.ok(!win.location.search.includes('outcome='))
  assert.ok(!win.location.search.includes('subscriptionId='))
  assert.equal(lastDeliveryCall().searchParams.get('limit'), '50', 'clearing resets the default limit')
  assert.equal((filtered.container.querySelector('#deliveries-filter-outcome') as HTMLSelectElement).value, 'all')
  await act(async () => full.root.unmount())

  // Filtered-empty state with Clear filters.
  resetUrl()
  handler = (url) => {
    if (url.pathname === '/api/events/subscriptions') return { body: subscriptionsBody }
    if (url.searchParams.get('outcome') === 'failed') {
      return {
        body: mainPage({
          deliveries: [],
          summary: { attempts: 0, delivered: 0, failed: 0, byResult: {} },
          cursor: null,
          hasMore: false,
        }),
      }
    }
    return { body: mainPage() }
  }
  const filteredEmpty = await mount()
  await act(async () => {
    setSelect(filteredEmpty.container.querySelector('#deliveries-filter-outcome') as HTMLSelectElement, 'failed')
    await new Promise((resolve) => setTimeout(resolve, 40))
  })
  text = filteredEmpty.container.textContent ?? ''
  assert.ok(text.includes('No deliveries match these filters'), 'filtered-empty title is visible')
  assert.ok(text.includes('Clear filters'), 'filtered-empty offers clearing filters')
  // Summary byResult empty fallback.
  assert.ok(text.includes('No outcomes match this filter.'), 'byResult empty notice is visible')
  const clearEmpty = Array.from(filteredEmpty.container.querySelectorAll('button')).find(
    (button) => (button.textContent ?? '').includes('Clear filters'),
  )!
  await act(async () => {
    click(clearEmpty)
    await new Promise((resolve) => setTimeout(resolve, 40))
  })
  assert.ok((filteredEmpty.container.textContent ?? '').includes('wdel_1_abc'), 'clearing filters loads the unfiltered list')
  await act(async () => filteredEmpty.root.unmount())

  // Empty (no filters) state.
  resetUrl()
  handler = (url) => {
    if (url.pathname === '/api/events/subscriptions') return { body: { ok: true, enabled: true, subscriptions: [] } }
    return {
      body: {
        ok: true,
        enabled: true,
        generatedAt,
        deliveries: [],
        summary: { attempts: 0, delivered: 0, failed: 0, byResult: {} },
        cursor: null,
        hasMore: false,
        truncated: false,
        limit: 50,
      },
    }
  }
  const emptyState = await mount()
  text = emptyState.container.textContent ?? ''
  assert.ok(text.includes('No webhook deliveries'), 'empty title is visible')
  assert.ok(text.includes('When a subscription sends an event'), 'empty help is visible')
  assert.equal(emptyState.container.querySelector('table'), null, 'empty state hides the table')
  await act(async () => emptyState.root.unmount())

  // Disabled state and retry.
  resetUrl()
  calls.length = 0
  let disabled = true
  handler = (url) => {
    if (url.pathname === '/api/events/subscriptions') {
      return { body: { ok: true, enabled: !disabled, subscriptions: disabled ? [] : subscriptionsBody.subscriptions } }
    }
    if (disabled) {
      return {
        body: {
          ok: true,
          enabled: false,
          generatedAt,
          deliveries: [],
          summary: { attempts: 0, delivered: 0, failed: 0, byResult: {} },
          cursor: null,
          hasMore: false,
          truncated: false,
          limit: 50,
        },
      }
    }
    return { body: mainPage() }
  }
  const disabledMount = await mount()
  text = disabledMount.container.textContent ?? ''
  assert.ok(text.includes('Webhooks are disabled'), 'disabled title is visible')
  assert.ok(text.includes('AGENT_ENV_EVENTS_WEBHOOK_ENABLED=0'), 'disabled state that shows the env explanation')
  assert.ok(text.includes('AGENT_ENV_EVENTS_WEBHOOK_ENABLED=1'), 'disabled state explains how to enable')
  assert.equal(disabledMount.container.querySelector('#deliveries-filters-heading'), null, 'filters hidden when disabled')
  assert.equal(disabledMount.container.querySelector('table'), null, 'table hidden when disabled')
  const retryDisabled = findButton(disabledMount.container, 'Try again')
  assert.ok(retryDisabled, 'disabled state offers retry')
  disabled = false
  await act(async () => {
    click(retryDisabled!)
    await new Promise((resolve) => setTimeout(resolve, 40))
  })
  assert.ok((disabledMount.container.textContent ?? '').includes('wdel_1_abc'), 'retry loads the enabled view')
  assert.equal(disabledMount.container.querySelector('#deliveries-disabled-heading'), null, 'disabled panel disappears')
  await act(async () => disabledMount.root.unmount())

  // Loading state while the delivery request is in flight.
  resetUrl()
  let resolveList!: (value: MockResult) => void
  const pendingList = new Promise<MockResult>((resolve) => {
    resolveList = resolve
  })
  handler = (url) => {
    if (url.pathname === '/api/events/subscriptions') return { body: subscriptionsBody }
    return { deferred: pendingList }
  }
  const loadingMount = await mount(0)
  assert.ok((loadingMount.container.textContent ?? '').includes('Loading deliveries…'), 'loading state is visible')
  assert.ok(loadingMount.container.querySelector('[role="status"]'), 'loading state has status role')
  await act(async () => {
    resolveList({ body: mainPage() })
    await new Promise((resolve) => setTimeout(resolve, 40))
  })
  assert.ok((loadingMount.container.textContent ?? '').includes('wdel_1_abc'), 'loading resolves into the table')
  await act(async () => loadingMount.root.unmount())

  // Error states and retry.
  resetUrl()
  handler = () => ({ throw: true, status: 500 })
  const errorMount = await mount()
  text = errorMount.container.textContent ?? ''
  assert.ok(text.includes('Could not load deliveries'), '500 error title is visible')
  assert.ok(errorMount.container.querySelector('[role="alert"]'), 'error is an alert')
  const retryError = findButton(errorMount.container, 'Try again')
  assert.ok(retryError, 'error offers retry')
  handler = defaultHandler
  await act(async () => {
    click(retryError!)
    await new Promise((resolve) => setTimeout(resolve, 40))
  })
  text = errorMount.container.textContent ?? ''
  assert.ok(text.includes('wdel_1_abc'), 'retry loads the delivery list')
  assert.equal(errorMount.container.querySelector('[role="alert"]'), null, 'retry clears the alert')
  await act(async () => errorMount.root.unmount())

  handler = () => ({ throw: true, status: 403 })
  const forbiddenMount = await mount()
  text = forbiddenMount.container.textContent ?? ''
  assert.ok(text.includes('Delivery log access is not available'), '403 title is visible')
  assert.ok(text.includes('traces:read'), '403 help names the required scope')
  await act(async () => forbiddenMount.root.unmount())

  handler = () => ({ throw: true, status: 404 })
  const missingMount = await mount()
  text = missingMount.container.textContent ?? ''
  assert.ok(text.includes('The /api/events/deliveries endpoint is missing'), '404 title is visible')
  assert.ok(text.includes('GET /api/events/deliveries'), '404 help names the endpoint')
  await act(async () => missingMount.root.unmount())

  handler = (url) => {
    if (url.pathname === '/api/events/subscriptions') return { body: subscriptionsBody }
    return { body: { ok: true, enabled: true, deliveries: 'broken', summary: 'broken' } }
  }
  const invalidMount = await mount()
  text = invalidMount.container.textContent ?? ''
  assert.ok(text.includes('Delivery data cannot be read'), 'invalid data title is visible')
  assert.ok(text.includes('invalid shape or cursor'), 'invalid data help is visible')
  assert.ok(findButton(invalidMount.container, 'Try again'), 'invalid data offers retry')
  await act(async () => invalidMount.root.unmount())

  // 3) Replay success: POST body, refresh, notice msg_replay_… + replay:true, live region.
  resetUrl()
  calls.length = 0
  replayPosts = []
  let replayed = false
  let replayMode: 'ok' | 'rate' | 'disabled' = 'ok'
  handler = (url, init) => {
    if (url.pathname === '/api/events/subscriptions') return { body: subscriptionsBody }
    if (url.pathname === '/api/events/replay') {
      replayPosts.push(JSON.parse(String(init?.body)))
      if (replayMode === 'rate') return { status: 429, body: { ok: false, error: 'replay_rate_limited' } }
      if (replayMode === 'disabled') return { status: 503, body: { ok: false, error: 'webhooks_disabled' } }
      replayed = true
      return {
        body: {
          ok: true,
          subscriptionId: 'wsub_test',
          replayed: 1,
          delivered: 1,
          failed: 0,
          deliveries: [rowReplay],
        },
      }
    }
    if (replayed) {
      return {
        body: mainPage({
          deliveries: [rowReplay, rowDelivered, rowFailed],
          summary: { attempts: 4, delivered: 2, failed: 2, byResult: { delivered: 2, http_error: 1, timeout: 1 } },
          cursor: null,
          hasMore: false,
        }),
      }
    }
    return { body: mainPage() }
  }
  const replayMount = await mount()
  const replayTrigger = Array.from(replayMount.container.querySelectorAll('tbody button')).find(
    (button) => (button.textContent ?? '').trim() === 'Replay',
  ) as HTMLButtonElement
  await act(async () => {
    click(replayTrigger)
    await new Promise((resolve) => setTimeout(resolve, 15))
  })
  let replayDialog = replayMount.container.querySelector('[role="dialog"]') as HTMLElement
  const confirmReplay = replayDialog.querySelector('button[aria-busy]') as HTMLButtonElement
  await act(async () => {
    click(confirmReplay)
    await new Promise((resolve) => setTimeout(resolve, 60))
  })
  assert.equal(confirmCalls, 0, 'replay never uses window.confirm')
  const replayCall = calls.find((call) => call.path === '/api/events/replay')
  assert.ok(replayCall, 'replay POST was sent')
  assert.equal(replayCall!.method, 'POST')
  assert.deepEqual(replayCall!.body, { subscriptionId: 'wsub_test', webhookId: 'msg_wsub_test_1' })
  assert.equal(replayPosts.length, 1)
  assert.equal(replayMount.container.querySelector('[role="dialog"]'), null, 'dialog closes after success')
  text = replayMount.container.textContent ?? ''
  assert.ok(text.includes('Replay complete'), 'success notice title is visible')
  assert.ok(text.includes('msg_replay_wsub_test_3_deadbeef'), 'success notice shows the new webhook-id')
  assert.ok(text.includes('(replay: true)'), 'success notice includes replay: true')
  assert.ok(text.includes('replay attempt · replay: true'), 'refreshed row marks replay: true')
  assert.ok(text.includes('wdel_4_new'), 'refreshed list includes the new replay row')
  assert.ok(text.includes('Loaded 3 of 4 attempts'), 'list was refreshed after replay')
  const liveAfterReplay = replayMount.container.querySelector('[aria-live]')!.textContent ?? ''
  assert.ok(liveAfterReplay.includes('msg_replay_wsub_test_3_deadbeef'), 'live region announces the new webhook id')
  assert.ok(liveAfterReplay.includes('Replay complete'), 'live region announces replay success')
  assert.ok(calls.some((call) => call.path === '/api/events/deliveries?limit=50'), 'list refreshed after replay')
  const freshSummary = Array.from(replayMount.container.querySelectorAll('dl dd')).map((node) => (node.textContent ?? '').trim())
  assert.deepEqual(freshSummary.slice(0, 3), ['4', '2', '2'], 'summary refreshed after replay')
  assert.equal(
    win.document.activeElement,
    replayMount.container.querySelector('#deliveries-replay-notice-heading'),
    'focus moves to the replay success notice',
  )

  // Replay error mapping stays in the dialog and is readable.
  replayMode = 'rate'
  const failedTrigger = Array.from(replayMount.container.querySelectorAll('tbody button')).filter(
    (button) => (button.textContent ?? '').trim() === 'Replay',
  )[1] as HTMLButtonElement
  await act(async () => {
    click(failedTrigger)
    await new Promise((resolve) => setTimeout(resolve, 15))
  })
  replayDialog = replayMount.container.querySelector('[role="dialog"]') as HTMLElement
  await act(async () => {
    click(replayDialog.querySelector('button[aria-busy]') as HTMLButtonElement)
    await new Promise((resolve) => setTimeout(resolve, 40))
  })
  replayDialog = replayMount.container.querySelector('[role="dialog"]') as HTMLElement
  assert.ok(replayDialog, 'dialog stays open on replay error')
  assert.ok((replayDialog.textContent ?? '').includes('Manual replay rate limit exceeded'), 'rate limit error is readable')
  assert.ok(replayDialog.querySelector('[role="alert"]'), 'replay error is announced as an alert')
  await act(async () => {
    click(findButtonExact(replayDialog, 'Cancel')!)
    await new Promise((resolve) => setTimeout(resolve, 15))
  })

  replayMode = 'disabled'
  await act(async () => {
    click(failedTrigger)
    await new Promise((resolve) => setTimeout(resolve, 15))
  })
  replayDialog = replayMount.container.querySelector('[role="dialog"]') as HTMLElement
  await act(async () => {
    click(replayDialog.querySelector('button[aria-busy]') as HTMLButtonElement)
    await new Promise((resolve) => setTimeout(resolve, 40))
  })
  assert.ok(
    (replayMount.container.querySelector('[role="dialog"]')!.textContent ?? '').includes('AGENT_ENV_EVENTS_WEBHOOK_ENABLED=1'),
    'disabled replay error explains the env switch',
  )
  await act(async () => {
    click(findButtonExact(replayMount.container.querySelector('[role="dialog"]') as HTMLElement, 'Cancel')!)
    await new Promise((resolve) => setTimeout(resolve, 15))
  })
  await act(async () => replayMount.root.unmount())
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

console.log(
  'deliveries-view: route, i18n, summary, table, privacy, filters, pagination, loading, empty, error/retry, disabled, replay dialog/refresh/errors OK',
)
