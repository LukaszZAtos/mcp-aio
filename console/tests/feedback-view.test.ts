/**
 * Guard for the R85 feedback console route (`?view=feedback`).
 *
 * - The defensive parser reads a full GET /api/feedback page, shortens long
 *   messages, skips malformed rows and keeps only safe display fields.
 * - Bad bodies return null and API failures map to readable view states.
 * - The route is registered in the sidebar, palette source, width proof, axe
 *   scan and six-language catalog.
 * - The real FeedbackView renders the full list with counts, cursor paging,
 *   empty state, disabled/403 state, missing endpoint and invalid data without
 *   crashing or showing raw feedback.jsonl secrets.
 *
 * Run from console/:
 *   npx tsx tests/feedback-view.test.ts
 */
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

import { JSDOM } from 'jsdom'
import { act, createElement } from 'react'

import {
  FEEDBACK_TYPES,
  classifyFeedbackError,
  feedbackRequestPath,
  parseFeedbackPage,
  shortenFeedbackMessage,
} from '../src/lib/feedback.ts'

const consoleRoot = process.cwd()

// --- pure parser: full, bad rows, counts, cursor, shortening -----------------
const longMessage = `${'Long feedback message '.repeat(20)}SECRET_TAIL`
const full = parseFeedbackPage({
  ok: true,
  generatedAt: '2026-12-17T10:00:00.000Z',
  items: [
    {
      id: 'fb-1',
      ts: '2026-12-17T09:55:00.000Z',
      type: 'bug',
      message: longMessage,
      tool: 'tool_search',
      agent: 'agent-secret-value',
      sessionId: 'session-secret-value',
      extraSecret: 'TOP_SECRET_VALUE',
    },
    { id: 'fb-2', ts: '2026-12-17T09:50:00.000Z', type: 'missing_capability', message: '  No   image tool  ' },
    { id: 'bad-ts', ts: 'not-a-date', type: 'bug', message: 'skip me' },
    { id: 'bad-type', ts: '2026-12-17T09:40:00.000Z', type: 'made_up', message: 'skip me too' },
    { id: '', ts: '2026-12-17T09:30:00.000Z', type: 'other', message: 'no id' },
    'not-an-object',
  ],
  total: 12,
  limit: 50,
  nextCursor: 'cursor-2',
  counts: {
    byType: { bug: 7, missing_capability: 3, other: 2, unknown: 99, performance: -4 },
    byTool: { tool_search: 8, unspecified: 4, memory_get: 2, bad: -1 },
  },
})
assert.ok(full, 'full page parses')
assert.equal(full.generatedAt, '2026-12-17T10:00:00.000Z')
assert.equal(full.total, 12)
assert.equal(full.limit, 50)
assert.equal(full.nextCursor, 'cursor-2')
assert.equal(full.items.length, 2)
assert.equal(full.skippedItems, 4)
assert.equal(full.items[0]?.id, 'fb-1')
assert.equal(full.items[0]?.type, 'bug')
assert.equal(full.items[0]?.tool, 'tool_search')
assert.ok(longMessage.startsWith(full.items[0]!.message.replace(/…$/, '')), 'shortened message keeps the start')
assert.ok(full.items[0]!.message.endsWith('…'), 'shortened message ends with an ellipsis')
assert.equal(full.items[0]!.message.length, 240)
assert.ok(!full.items[0]!.message.includes('SECRET_TAIL'), 'long tail is cut')
assert.equal(full.items[1]?.message, 'No image tool', 'message whitespace is collapsed')
assert.equal(full.items[1]?.tool, null, 'missing tool is null')
assert.deepEqual(full.countsByType, {
  missing_capability: 3,
  bug: 7,
  unclear_documentation: 0,
  unexpected_response: 0,
  unhelpful_error: 0,
  performance: 0,
  other: 2,
})
assert.deepEqual(full.byTool, [
  { tool: 'tool_search', count: 8 },
  { tool: 'unspecified', count: 4 },
  { tool: 'memory_get', count: 2 },
])
assert.ok(!JSON.stringify(full).includes('agent-secret-value'), 'agent is not kept')
assert.ok(!JSON.stringify(full).includes('session-secret-value'), 'session is not kept')
assert.ok(!JSON.stringify(full).includes('TOP_SECRET_VALUE'), 'raw extra fields are not kept')

assert.equal(shortenFeedbackMessage('  a\n\nb  '), 'a b')
assert.equal(shortenFeedbackMessage('a'.repeat(300), 20), `${'a'.repeat(19)}…`)

// Counts fallback from the visible page when the counts object is missing.
const fallback = parseFeedbackPage({
  ok: true,
  items: [
    { id: '1', ts: '2026-12-17T09:00:00.000Z', type: 'bug', message: 'x', tool: 'task_list' },
    { id: '2', ts: '2026-12-17T08:00:00.000Z', type: 'bug', message: 'y' },
  ],
})
assert.ok(fallback)
assert.equal(fallback.countsByType.bug, 2)
assert.deepEqual(fallback.byTool, [
  { tool: 'task_list', count: 1 },
  { tool: 'unspecified', count: 1 },
])
assert.equal(fallback.total, 2)
assert.equal(fallback.limit, 50)
assert.equal(fallback.nextCursor, null)
assert.equal(fallback.generatedAt, null)
assert.equal(fallback.skippedItems, 0)

// Defensive empty/bad responses.
const empty = parseFeedbackPage({ ok: true, items: [], total: 0, counts: { byType: {}, byTool: {} } })
assert.ok(empty)
assert.equal(empty.items.length, 0)
assert.equal(empty.total, 0)
assert.equal(parseFeedbackPage(null), null)
assert.equal(parseFeedbackPage('nope'), null)
assert.equal(parseFeedbackPage([]), null)
assert.equal(parseFeedbackPage({ ok: true }), null)
assert.equal(parseFeedbackPage({ ok: true, items: 'nope' }), null)
assert.equal(parseFeedbackPage({ ok: false, items: [] }), null)

assert.equal(feedbackRequestPath(), '/api/feedback?limit=50')
assert.equal(feedbackRequestPath('cursor-2'), '/api/feedback?limit=50&cursor=cursor-2')
assert.equal(classifyFeedbackError({ status: 401 }), 'forbidden')
assert.equal(classifyFeedbackError({ status: 403 }), 'forbidden')
assert.equal(classifyFeedbackError({ status: 404 }), 'missing')
assert.equal(classifyFeedbackError({ status: 405 }), 'missing')
assert.equal(classifyFeedbackError({ status: 400 }), 'invalid')
assert.equal(classifyFeedbackError({ status: 500 }), 'failed')
assert.equal(classifyFeedbackError(new Error('network')), 'failed')

// --- route registration and catalog coverage --------------------------------
const appSource = readFileSync(join(consoleRoot, 'src', 'App.tsx'), 'utf8')
assert.ok(appSource.includes("id: 'feedback'"), 'sidebar has the feedback route')
assert.ok(appSource.includes("labelKey: 'nav.feedback'"), 'sidebar label uses the catalog key')
assert.ok(appSource.includes('FeedbackView'), 'App lazy-loads FeedbackView')
assert.ok(appSource.includes("section === 'feedback'"), 'App renders FeedbackView for the route')
assert.ok(readFileSync(join(consoleRoot, 'src', 'types.ts'), 'utf8').includes("| 'feedback'"), 'NavSection includes feedback')
assert.ok(readFileSync(join(consoleRoot, 'scripts', 'i18n-widths.mts'), 'utf8').includes("id: 'feedback'"), 'width proof includes feedback')
assert.ok(readFileSync(join(consoleRoot, 'scripts', 'axe-scan.mts'), 'utf8').includes("'feedback'"), 'axe scan includes feedback')
const base = JSON.parse(readFileSync(join(consoleRoot, 'scripts', 'i18n-base.json'), 'utf8')) as Array<{ key: string }>
const baseKeys = new Set(base.map((entry) => entry.key))
const feedbackKeys = [
  'nav.feedback',
  'navShort.feedback',
  'feedback.title',
  'feedback.badge',
  'feedback.subtitle',
  'feedback.loading',
  'feedback.refresh',
  'feedback.note',
  'feedback.summary.title',
  'feedback.summary.totalLabel',
  'feedback.summary.shownLabel',
  'feedback.summary.generatedLabel',
  'feedback.summary.unknown',
  'feedback.summary.shown',
  'feedback.counts.byType',
  'feedback.counts.byTool',
  'feedback.counts.toolsNone',
  'feedback.counts.unspecified',
  'feedback.list.title',
  ...FEEDBACK_TYPES.map((type) => `feedback.type.${type}`),
  'feedback.item.tool',
  'feedback.item.noTool',
  'feedback.more',
  'feedback.more.loading',
  'feedback.more.failed',
  'feedback.empty.title',
  'feedback.empty.help',
  'feedback.error.forbidden.title',
  'feedback.error.forbidden.help',
  'feedback.error.missing.title',
  'feedback.error.missing.help',
  'feedback.error.invalid.title',
  'feedback.error.invalid.help',
  'feedback.error.failed.title',
  'feedback.error.failed.help',
  'feedback.error.retry',
]
for (const key of feedbackKeys) assert.ok(baseKeys.has(key), `base catalog has ${key}`)
const { CATALOGS } = await import('../src/lib/i18n.ts')
for (const lang of ['pl', 'en', 'de', 'es', 'fr', 'uk'] as const) {
  for (const key of feedbackKeys) {
    const text = (CATALOGS[lang] as Record<string, string>)[key]
    assert.ok(text && text.trim(), `${lang} catalog has ${key}`)
  }
}
for (const type of FEEDBACK_TYPES) {
  assert.ok(baseKeys.has(`feedback.type.${type}`), `catalog has type ${type}`)
}

// --- real view renders all states ------------------------------------------
const dom = new JSDOM('<!doctype html><html lang="en"><body><div id="root"></div></body></html>', {
  url: 'http://127.0.0.1:3000/?view=feedback&lang=en',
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

type FetchMode = { kind: 'body'; body: unknown } | { kind: 'fail'; status: number }

let fetchMode: FetchMode = { kind: 'body', body: {} }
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
  let body = fetchMode.body
  if (url.includes('cursor=cursor-2')) {
    body = {
      ok: true,
      generatedAt: '2026-12-17T10:00:00.000Z',
      items: [
        {
          id: 'fb-3',
          ts: '2026-12-17T09:30:00.000Z',
          type: 'performance',
          message: 'Second page feedback',
          tool: 'memory_get',
        },
      ],
      total: 12,
      limit: 50,
      nextCursor: null,
      counts: { byType: { bug: 7 }, byTool: { tool_search: 8 } },
    }
  }
  return {
    ok: true,
    status: 200,
    text: async () => JSON.stringify(body),
  } as Response
}) as typeof fetch

const mounted: Array<{ unmount: () => void }> = []
try {
  const { createRoot } = await import('react-dom/client')
  const { applyLang, saveLang } = await import('../src/lib/i18n.ts')
  saveLang('en')
  applyLang('en')
  const { FeedbackView } = await import('../src/views/FeedbackView.tsx')

  async function mount() {
    const container = win.document.createElement('div')
    win.document.body.appendChild(container)
    const root = createRoot(container)
    mounted.push(root)
    await act(async () => {
      root.render(createElement(FeedbackView))
      await new Promise((resolve) => setTimeout(resolve, 40))
    })
    return { root, container }
  }

  fetchMode = {
    kind: 'body',
    body: {
      ok: true,
      generatedAt: '2026-12-17T10:00:00.000Z',
      items: [
        {
          id: 'fb-1',
          ts: '2026-12-17T09:55:00.000Z',
          type: 'bug',
          message: longMessage,
          tool: 'tool_search',
          agent: 'agent-secret-value',
          sessionId: 'session-secret-value',
        },
        {
          id: 'fb-2',
          ts: '2026-12-17T09:50:00.000Z',
          type: 'missing_capability',
          message: 'No image tool',
        },
      ],
      total: 12,
      limit: 50,
      nextCursor: 'cursor-2',
      counts: { byType: { bug: 7, missing_capability: 3 }, byTool: { tool_search: 8, unspecified: 4 } },
    },
  }
  const fullMount = await mount()
  let text = fullMount.container.textContent ?? ''
  assert.ok(text.includes('Agent feedback'), 'title is visible')
  assert.ok(text.includes('Feedback summary'), 'summary heading is visible')
  assert.ok(text.includes('Bug'), 'type label bug is visible')
  assert.ok(text.includes('Missing capability'), 'type label missing capability is visible')
  assert.ok(text.includes('Tool: tool_search'), 'tool name is visible')
  assert.ok(text.includes('No tool'), 'missing tool gets the localized label')
  assert.ok(text.includes('No image tool'), 'short message is visible')
  assert.ok(text.includes('…'), 'long message is shortened')
  assert.ok(!text.includes('SECRET_TAIL'), 'shortened message does not show the raw tail')
  assert.ok(!text.includes('agent-secret-value'), 'agent value is never shown')
  assert.ok(!text.includes('session-secret-value'), 'session value is never shown')
  assert.ok(calls[0] === '/api/feedback?limit=50', 'first request uses the API path and limit')
  assert.equal(fullMount.container.querySelector('[role="alert"]'), null, 'full state has no error alert')

  const moreButton = Array.from(fullMount.container.querySelectorAll('button')).find((button) =>
    (button.textContent ?? '').includes('Show more'),
  )
  assert.ok(moreButton, 'show more button is visible when nextCursor is set')
  await act(async () => {
    moreButton.dispatchEvent(new win.MouseEvent('click', { bubbles: true }))
    await new Promise((resolve) => setTimeout(resolve, 40))
  })
  text = fullMount.container.textContent ?? ''
  assert.ok(calls[1]?.includes('/api/feedback?limit=50&cursor=cursor-2'), 'cursor is sent on show more')
  assert.ok(text.includes('Second page feedback'), 'next page feedback is appended')
  assert.ok(text.includes('Performance'), 'next page type label is visible')
  assert.ok(text.includes('Tool: tool_search'), 'earlier items stay on screen after paging')
  const moreAfter = Array.from(fullMount.container.querySelectorAll('button')).find((button) =>
    (button.textContent ?? '').includes('Show more'),
  )
  assert.equal(moreAfter, undefined, 'show more disappears when nextCursor is null')
  await act(async () => fullMount.root.unmount())

  // Empty list.
  calls.length = 0
  fetchMode = {
    kind: 'body',
    body: { ok: true, generatedAt: '2026-12-17T10:00:00.000Z', items: [], total: 0, limit: 50, nextCursor: null, counts: { byType: {}, byTool: {} } },
  }
  const emptyMount = await mount()
  text = emptyMount.container.textContent ?? ''
  assert.ok(text.includes('No feedback yet'), 'empty state title is visible')
  assert.ok(text.includes('Agents have not sent any feedback'), 'empty state help is visible')
  assert.equal(emptyMount.container.querySelector('[role="alert"]'), null, 'empty state is not an error alert')
  await act(async () => emptyMount.root.unmount())

  // Disabled/403 state.
  calls.length = 0
  fetchMode = { kind: 'fail', status: 403 }
  const forbiddenMount = await mount()
  text = forbiddenMount.container.textContent ?? ''
  assert.ok(text.includes('Feedback access is not available'), '403 title is visible')
  assert.ok(text.includes('Feedback is disabled for this token'), '403 help explains disabled or missing scope')
  assert.ok(forbiddenMount.container.querySelector('[role="alert"]'), '403 is an error alert')
  const retry = Array.from(forbiddenMount.container.querySelectorAll('button')).find((button) =>
    (button.textContent ?? '').includes('Try again'),
  )
  assert.ok(retry, '403 state offers retry')
  await act(async () => forbiddenMount.root.unmount())

  // Missing endpoint.
  fetchMode = { kind: 'fail', status: 404 }
  const missingMount = await mount()
  text = missingMount.container.textContent ?? ''
  assert.ok(text.includes('Feedback endpoint is missing'), '404 title is visible')
  assert.ok(text.includes('does not provide GET /api/feedback'), '404 help is visible')
  await act(async () => missingMount.root.unmount())

  // Bad data.
  fetchMode = { kind: 'body', body: { ok: true, items: 'broken' } }
  const invalidMount = await mount()
  text = invalidMount.container.textContent ?? ''
  assert.ok(text.includes('Feedback data cannot be read'), 'invalid data title is visible')
  assert.ok(text.includes('cannot be read safely'), 'invalid data help is visible')
  await act(async () => invalidMount.root.unmount())

  // Retry after 403 loads the real page once access is back.
  fetchMode = { kind: 'fail', status: 403 }
  const retryMount = await mount()
  const retryButton = Array.from(retryMount.container.querySelectorAll('button')).find((button) =>
    (button.textContent ?? '').includes('Try again'),
  )
  assert.ok(retryButton, 'retry button is present for the retry check')
  fetchMode = {
    kind: 'body',
    body: { ok: true, items: [{ id: 'ok', ts: '2026-12-17T09:00:00.000Z', type: 'bug', message: 'Recovered', tool: 'task_list' }], total: 1, limit: 50, nextCursor: null, counts: { byType: { bug: 1 }, byTool: { task_list: 1 } } },
  }
  await act(async () => {
    retryButton.dispatchEvent(new win.MouseEvent('click', { bubbles: true }))
    await new Promise((resolve) => setTimeout(resolve, 40))
  })
  text = retryMount.container.textContent ?? ''
  assert.ok(text.includes('Recovered'), 'retry loads the feedback list')
  assert.equal(retryMount.container.querySelector('[role="alert"]'), null, 'retry clears the error alert')
  await act(async () => retryMount.root.unmount())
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

console.log('feedback-view: parser, defensive states, cursor paging, route and i18n catalog OK')
