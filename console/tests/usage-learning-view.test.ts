/**
 * Guard for the usage-learning console route (R60).
 *
 * - The generated report module must match `docs/proof-agent-ux/usage-learning.json`.
 * - The live-report helper must classify an empty server state and estimate
 *   wasted tokens from the live counters.
 * - The route must be registered in the sidebar, width proof and axe scan.
 * - The real LearningView must render the localized empty state without an
 *   error when GET /api/usage-learning has no records yet.
 *
 * Run from console/:
 *   npx tsx tests/usage-learning-view.test.ts
 */
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

import { JSDOM } from 'jsdom'
import { act, createElement } from 'react'

import { buildUsageLearningReport, renderUsageLearningModule } from '../scripts/lib/usage-learning-report.mts'
import {
  USAGE_LEARNING_REPORT,
  USAGE_LEARNING_REPORT_GENERATED_AT,
} from '../src/lib/usage-learning-report.ts'
import {
  isUsageLearningEmpty,
  summarizeLiveUsage,
  type UsageLearningApiReport,
  type UsageLearningApiResponse,
} from '../src/lib/usage-learning.ts'

const consoleRoot = process.cwd()
const reportJson = JSON.parse(
  readFileSync(join(consoleRoot, 'docs', 'proof-agent-ux', 'usage-learning.json'), 'utf8'),
) as {
  generatedAt: string
  stream: { queries: number; calls: number; chunks: number; queriesPerChunk: number }
  chunks: Array<{ chunk: number; top1: number; top3: number; mrr: number; top1Hits: number }>
  totals: { top1: number; baselineTop1: number; firstChunkTop1: number; lastChunkTop1: number; growthPct: number }
  controlSets: Array<{
    id: string
    role: string
    before: { top1: number }
    after: { top1: number }
    deltaTop1: number
    dropped: boolean
  }>
  hard: { before: { top1: number }; after: { top1: number }; deltaTop1: number; dropped: boolean }
  noDropOnExisting: boolean
  tokenReport: { retryTokensAvoidedEstimate: number; neverUsedCount: number }
}

const built = buildUsageLearningReport(consoleRoot)
assert.equal(USAGE_LEARNING_REPORT_GENERATED_AT, reportJson.generatedAt)
assert.deepEqual(JSON.parse(JSON.stringify(USAGE_LEARNING_REPORT)), JSON.parse(JSON.stringify(built)))
assert.equal(
  readFileSync(join(consoleRoot, 'src', 'lib', 'usage-learning-report.ts'), 'utf8'),
  renderUsageLearningModule(built),
  'src/lib/usage-learning-report.ts must be the generated output',
)
assert.equal(USAGE_LEARNING_REPORT.chunks.length, 10)
assert.equal(USAGE_LEARNING_REPORT.chunks[0]?.top1, 0.2)
assert.equal(USAGE_LEARNING_REPORT.chunks[9]?.top1, 0.9)
assert.equal(USAGE_LEARNING_REPORT.totals.top1, 0.785)
assert.equal(USAGE_LEARNING_REPORT.totals.baselineTop1, 0)
assert.equal(USAGE_LEARNING_REPORT.totals.firstChunkTop1, 0.2)
assert.equal(USAGE_LEARNING_REPORT.totals.lastChunkTop1, 0.9)
assert.equal(USAGE_LEARNING_REPORT.noDropOnExisting, true)
assert.equal(USAGE_LEARNING_REPORT.controlSets.length, reportJson.controlSets.length)
for (const [index, row] of USAGE_LEARNING_REPORT.controlSets.entries()) {
  const source = reportJson.controlSets[index]!
  assert.equal(row.id, source.id)
  assert.equal(row.beforeTop1, source.before.top1)
  assert.equal(row.afterTop1, source.after.top1)
  assert.equal(row.deltaTop1, source.deltaTop1)
  assert.equal(row.dropped, source.dropped)
  assert.equal(row.dropped, false, `${row.id} shows no drop`)
}
assert.equal(USAGE_LEARNING_REPORT.hard.beforeTop1, reportJson.hard.before.top1)
assert.equal(USAGE_LEARNING_REPORT.hard.afterTop1, reportJson.hard.after.top1)
assert.equal(USAGE_LEARNING_REPORT.hard.dropped, false)
assert.equal(USAGE_LEARNING_REPORT.noDropOnExisting, reportJson.noDropOnExisting)
assert.equal(
  USAGE_LEARNING_REPORT.tokenReport.retryTokensAvoidedEstimate,
  reportJson.tokenReport.retryTokensAvoidedEstimate,
)

// --- live report helper: empty state and token estimate ---------------------
function liveReport(overrides: Partial<UsageLearningApiReport> = {}): UsageLearningApiReport {
  return {
    generatedAt: '2026-12-16T18:00:00.000Z',
    enabled: true,
    rankingEnabled: true,
    file: '/tmp/usage-learning.json',
    config: { rankingWeight: 4, decayHalfLifeMs: 604800000, ttlMs: 2592000000, maxBytes: 262144, pinLimit: 5 },
    totals: { toolsUsed: 0, calls: 0, queries: 0, zeroResultQueries: 0, top1: 0, top3: 0, later: 0, none: 0 },
    topTokenTools: [],
    usage: [],
    zeroHitQueries: [],
    neverUsedTools: [],
    queryClasses: [],
    recentQueries: [],
    ranking: { pinned: [], weight: 4, decayHalfLifeMs: 604800000 },
    ...overrides,
  }
}

const emptyReport = liveReport({ neverUsedTools: ['memory_get', 'task_list'] })
assert.equal(isUsageLearningEmpty(emptyReport), true)
const emptySummary = summarizeLiveUsage(emptyReport)
assert.equal(emptySummary.isEmpty, true)
assert.equal(emptySummary.wastedTokensEstimate, 0)
assert.deepEqual(emptySummary.topTools, [])

const populated = liveReport({
  totals: { toolsUsed: 2, calls: 12, queries: 10, zeroResultQueries: 2, top1: 6, top3: 3, later: 1, none: 0 },
  usage: [
    { tool: 'memory_get', calls: 2, errors: 0, resultTokens: 200, avgResultTokens: 100, lastUsed: '2026-12-16T17:00:00.000Z', weight: 2 },
    { tool: 'tool_search', calls: 10, errors: 0, resultTokens: 1200, avgResultTokens: 120, lastUsed: '2026-12-16T17:01:00.000Z', weight: 10 },
  ],
  zeroHitQueries: [
    { query: 'unknown thing', ts: '2026-12-16T17:00:00.000Z' },
    { query: 'other thing', ts: '2026-12-16T16:00:00.000Z' },
  ],
  neverUsedTools: Array.from({ length: 15 }, (_, index) => `tool_${index}`),
})
assert.equal(isUsageLearningEmpty(populated), false)
const populatedSummary = summarizeLiveUsage(populated)
assert.equal(populatedSummary.isEmpty, false)
assert.equal(populatedSummary.topTools[0]?.tool, 'tool_search')
assert.equal(populatedSummary.wastedTokensEstimate, (10 - 6) * 120)
assert.equal(populatedSummary.missedTop1Queries, 4)
assert.equal(populatedSummary.avgSearchTokens, 120)
assert.equal(populatedSummary.zeroHitCount, 2)
assert.equal(populatedSummary.zeroHitQueries.length, 2)
assert.equal(populatedSummary.neverUsedCount, 15)
assert.equal(populatedSummary.neverUsedSample.length, 12)

// --- route registration -----------------------------------------------------
const appSource = readFileSync(join(consoleRoot, 'src', 'App.tsx'), 'utf8')
assert.ok(appSource.includes("id: 'learning'"), 'sidebar has the learning route')
assert.ok(appSource.includes("labelKey: 'nav.learning'"), 'sidebar label uses the catalog key')
assert.ok(appSource.includes('LearningView'), 'App lazy-loads LearningView')
assert.ok(appSource.includes("section === 'learning'"), 'App renders LearningView for the route')
assert.ok(readFileSync(join(consoleRoot, 'src', 'types.ts'), 'utf8').includes("| 'learning'"), 'NavSection includes learning')
assert.ok(readFileSync(join(consoleRoot, 'scripts', 'i18n-widths.mts'), 'utf8').includes("id: 'learning'"), 'width proof includes learning')
assert.ok(readFileSync(join(consoleRoot, 'scripts', 'axe-scan.mts'), 'utf8').includes("'learning'"), 'axe scan includes learning')
const base = JSON.parse(readFileSync(join(consoleRoot, 'scripts', 'i18n-base.json'), 'utf8')) as Array<{ key: string }>
assert.ok(base.some((entry) => entry.key === 'nav.learning'), 'catalog has nav.learning')
assert.ok(base.some((entry) => entry.key === 'navShort.learning'), 'catalog has navShort.learning')

// --- real view: empty state renders as a message, not an error --------------
const dom = new JSDOM('<!doctype html><html lang="en"><body><div id="root"></div></body></html>', {
  url: 'http://127.0.0.1:3000/?view=learning&lang=en',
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

const fetchCalls: string[] = []
const originalFetch = globalThis.fetch
globalThis.fetch = (async (input: string | URL | Request) => {
  fetchCalls.push(String(input))
  const body: UsageLearningApiResponse = { ok: true, ...emptyReport }
  return {
    ok: true,
    status: 200,
    text: async () => JSON.stringify(body),
  } as Response
}) as typeof fetch

try {
  const { createRoot } = await import('react-dom/client')
  const { applyLang, saveLang } = await import('../src/lib/i18n')
  saveLang('en')
  applyLang('en')
  const { LearningView } = await import('../src/views/LearningView')
  const root = createRoot(win.document.getElementById('root') as HTMLElement)
  await act(async () => {
    root.render(createElement(LearningView, { refreshSignal: 0 }))
  })
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 30))
  })
  const text = win.document.body.textContent ?? ''
  assert.ok(fetchCalls.some((url) => url.includes('/api/usage-learning')), 'view reads GET /api/usage-learning')
  assert.ok(text.includes('No saved usage learning data yet'), 'empty state title is visible')
  assert.ok(text.includes('usage-learning.json'), 'empty state explains where the state lives')
  assert.ok(text.includes('npx tsx scripts/usage-learning-sim.mts'), 'empty state gives the simulation command')
  assert.ok(text.includes('Learning on'), 'read-only switch shows the server state')
  assert.equal(win.document.querySelector('[role="switch"]')?.getAttribute('aria-checked'), 'true')
  assert.equal(win.document.querySelector('[role="alert"]'), null, 'empty state is not an error')
  await act(async () => {
    root.unmount()
  })
} finally {
  globalThis.fetch = originalFetch
}

console.log('usage-learning-view: report matches usage-learning.json, empty state and route checks OK')
