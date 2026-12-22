import assert from 'node:assert/strict'
import { probeHttp, registerBrowserTools } from '../agent-env-mcp-server/src/tools/browser.js'
import {
  analyzeBrowserPerformance,
  buildBrowserNetworkPage,
  computeCls,
  redactBrowserText,
  redactBrowserUrl,
  type BrowserConsoleEntry,
  type BrowserNetworkEntry,
  type BrowserPerformanceRaw,
} from '../agent-env-mcp-server/src/browser/diagnostics.js'
import type { Config } from '../agent-env-mcp-server/src/config.js'

const original = globalThis.fetch
const calls: string[] = []
let location = '/final'
try {
  globalThis.fetch = async (input, init) => {
    assert.equal(init?.redirect, 'manual')
    calls.push(String(input))
    return String(input).endsWith('/final')
      ? new Response('ok', { headers: { 'content-type': 'text/html' } })
      : new Response(null, { status: 302, headers: { location } })
  }
  const ok = await probeHttp('https://example.org/start')
  assert.equal(ok.status, 200)
  assert.equal(ok.finalUrl, 'https://example.org/final')
  assert.equal(ok.contentType, 'text/html')
  assert.equal(calls.length, 2)
  location = 'http://192.168.1.1/'
  assert.equal((await probeHttp('https://example.org/start')).status, null)
  assert.equal((await probeHttp(location)).status, null)
  assert.equal(calls.length, 3)
  location = '/loop'
  assert.match((await probeHttp('https://example.org/start')).error ?? '', /five redirects/)
  assert.equal(calls.length, 9)
} finally {
  globalThis.fetch = original
}

// R448 / T173: offline diagnostics tests. No browser process and no network.

assert.equal(
  redactBrowserUrl('https://user:pass@example.com/app?token=supersecret123&sessionid=sess_secret&x=1'),
  'https://[REDACTED]@example.com/app?token=[REDACTED]&sessionid=[REDACTED]&x=1',
)
const redactedText = redactBrowserText('Cookie: sid=abc; theme=dark\nAuthorization: Bearer abcdefghijklmnop1234')
assert.ok(!redactedText.includes('sid=abc'), 'cookie values must be redacted')
assert.ok(!redactedText.includes('abcdefghijklmnop1234'), 'bearer tokens must be redacted')
assert.ok(redactedText.includes('[REDACTED]'))
assert.equal(
  computeCls([
    { startTime: 0, value: 0.05 },
    { startTime: 500, value: 0.06 },
    { startTime: 3000, value: 0.2 },
  ]),
  0.2,
  'CLS uses the largest session window',
)

const slowRaw: BrowserPerformanceRaw = {
  url: 'https://shop.example.com/checkout?token=supersecret123',
  title: 'Checkout token=abc123secret',
  collectedAt: '2026-12-22T10:00:00.000Z',
  viewport: { width: 1280, height: 800 },
  navigation: { ttfbMs: 1200, domContentLoadedMs: 2100, loadEventEndMs: 5200, transferBytes: 42000, decodedBodyBytes: 180000 },
  lcp: [
    {
      startTime: 4200,
      renderTime: 4400,
      size: 640000,
      url: 'https://cdn.example.com/hero.png?token=supersecret123',
      element: {
        tag: 'IMG',
        id: 'hero',
        className: 'hero-img',
        text: 'Hero token=abc123secret',
        selector: 'img#hero',
        width: 1200,
        height: 600,
      },
    },
  ],
  layoutShifts: [
    { startTime: 100, value: 0.2 },
    { startTime: 300, value: 0.15 },
  ],
  longTasks: [
    { startTime: 500, duration: 320, name: 'self' },
    { startTime: 900, duration: 60, name: 'self' },
  ],
  events: [
    { name: 'click', startTime: 1000, duration: 640, interactionId: 1 },
    { name: 'keydown', startTime: 1200, duration: 80, interactionId: 2 },
  ],
  renderBlocking: [
    {
      url: 'https://cdn.example.com/app.css?sessionid=sess_secret',
      initiatorType: 'link',
      startTime: 50,
      duration: 450,
      transferSize: 12000,
    },
  ],
  resourceCount: 42,
  resourceBytes: 850000,
}
const slow = analyzeBrowserPerformance(slowRaw)
assert.equal(slow.metrics.lcp_ms, 4400)
assert.equal(slow.metrics.ttfb_ms, 1200)
assert.equal(slow.metrics.cls, 0.35)
assert.equal(slow.metrics.inp_ms, 640)
assert.equal(slow.metrics.render_blocking_count, 1)
assert.equal(slow.metrics.long_task_count, 2)
assert.equal(slow.ratings.lcp, 'poor')
assert.equal(slow.ratings.inp, 'poor')
assert.equal(slow.ratings.cls, 'poor')
assert.equal(slow.ratings.ttfb, 'needs-improvement')
for (const id of ['lcp', 'cls', 'inp', 'ttfb', 'render-blocking', 'long-tasks', 'largest-element']) {
  const insight = slow.insights.find((item) => item.id === id)
  assert.ok(insight, `missing insight ${id}`)
  assert.ok(insight.fix.length > 20, `insight ${id} has no actionable fix`)
}
assert.ok(slow.insights.length <= 12, 'insights stay bounded')
assert.ok(slow.largest_elements.length <= 5, 'largest elements stay bounded in compact mode')
assert.ok(!JSON.stringify(slow).includes('supersecret123'), 'tokens are redacted from the report')
assert.ok(!JSON.stringify(slow).includes('sess_secret'), 'session ids in URLs are redacted')

const fast = analyzeBrowserPerformance({
  url: 'https://fast.example.com/',
  title: 'Fast',
  collectedAt: '2026-12-22T10:00:00.000Z',
  navigation: { ttfbMs: 120, domContentLoadedMs: 300, loadEventEndMs: 900 },
  lcp: [{ startTime: 1100, renderTime: 1200, size: 100000, element: { tag: 'H1', text: 'Hello', selector: 'h1' } }],
  layoutShifts: [],
  cls: 0,
  longTasks: [],
  events: [{ name: 'click', startTime: 400, duration: 80, interactionId: 1 }],
  renderBlocking: [],
})
assert.deepEqual(fast.ratings, { lcp: 'good', inp: 'good', cls: 'good', ttfb: 'good' })
assert.ok(fast.insights.some((item) => item.id === 'core-web-vitals' && item.fix.length > 0))

const empty = analyzeBrowserPerformance({})
assert.equal(empty.metrics.lcp_ms, null)
assert.equal(empty.metrics.inp_ms, null)
assert.deepEqual(empty.ratings, { lcp: 'unknown', inp: 'unknown', cls: 'unknown', ttfb: 'unknown' })
assert.ok(empty.insights.some((item) => item.id === 'missing-metrics' && item.fix.length > 0))

const requests: BrowserNetworkEntry[] = Array.from({ length: 250 }, (_, index) => ({
  requestId: `req_${index}`,
  method: index % 3 === 0 ? 'POST' : 'GET',
  url: index === 7
    ? 'https://api.example.com/items?token=supersecret123&sessionid=sess_secret'
    : `https://api.example.com/items/${index}`,
  resourceType: index % 5 === 0 ? 'Fetch' : 'Script',
  status: index === 8 ? 500 : index === 9 ? null : 200,
  statusText: index === 8 ? 'Server Error' : 'OK',
  mimeType: 'application/json',
  encodedBytes: 1024 + index,
  durationMs: 10 + index,
  failed: index === 8 || index === 9,
  errorText: index === 9 ? 'net::ERR_FAILED for token=supersecret123' : null,
  startedAt: '2026-12-22T10:00:00.000Z',
}))
const consoleEntries: BrowserConsoleEntry[] = Array.from({ length: 120 }, (_, index) => ({
  id: `c_${index}`,
  level: index % 4 === 0 ? 'error' : 'log',
  text: index === 3 ? 'request failed with cookie: sid=abc; token=supersecret123' : `message ${index}`,
  source: 'console',
  timestamp: '2026-12-22T10:00:00.000Z',
}))

const firstPage = buildBrowserNetworkPage({ kind: 'requests', requests, console: consoleEntries, limit: 50, offset: 0 })
assert.equal(firstPage.kind, 'requests')
assert.equal(firstPage.total, 250)
assert.equal(firstPage.returned, 50)
assert.ok(firstPage.nextCursor, 'a next cursor is present when more rows exist')
assert.equal(firstPage.counts.request_failures, 2)
assert.equal(firstPage.counts.console_errors, 30)
assert.ok(!JSON.stringify(firstPage).includes('supersecret123'), 'request rows and errors are redacted')
assert.ok(!JSON.stringify(firstPage).includes('sess_secret'), 'URL query secrets are redacted')
const secondPage = buildBrowserNetworkPage({ kind: 'requests', requests, console: consoleEntries, limit: 50, offset: 50 })
assert.equal(secondPage.returned, 50)
assert.notEqual(secondPage.requests?.[0]?.id, firstPage.requests?.[0]?.id)
const clamped = buildBrowserNetworkPage({ kind: 'requests', requests, console: consoleEntries, limit: 999, offset: 0 })
assert.equal(clamped.limit, 200)
assert.equal(clamped.returned, 200)
const failedPage = buildBrowserNetworkPage({ kind: 'requests', requests, console: consoleEntries, failedOnly: true, limit: 50, offset: 0 })
assert.equal(failedPage.total, 2)
assert.ok(failedPage.requests?.every((row) => row.failed))
const filteredPage = buildBrowserNetworkPage({ kind: 'requests', requests, console: consoleEntries, filter: 'post', limit: 50, offset: 0 })
assert.ok(filteredPage.total > 0 && filteredPage.requests?.every((row) => row.method === 'POST'))
const consolePage = buildBrowserNetworkPage({ kind: 'console', requests, console: consoleEntries, level: 'error', limit: 10, offset: 0 })
assert.equal(consolePage.kind, 'console')
assert.equal(consolePage.total, 30)
assert.equal(consolePage.returned, 10)
assert.ok(consolePage.console?.every((row) => row.level === 'error'))
assert.ok(!JSON.stringify(consolePage).includes('sid=abc'), 'cookie values in console text are redacted')
const consoleFilter = buildBrowserNetworkPage({ kind: 'console', requests, console: consoleEntries, filter: 'message 119', limit: 10, offset: 0 })
assert.equal(consoleFilter.total, 1)

// Tool registration, annotations, schema limit, artifact spill and the no-session error.
interface CapturedTool {
  name: string
  config: { description?: string; annotations?: Record<string, unknown>; inputSchema?: { shape?: Record<string, unknown> } }
  handler: (args: Record<string, unknown>) => Promise<{ isError?: boolean; content: Array<{ text: string }> }>
}
const captured: CapturedTool[] = []
const fakeServer = {
  registerTool(name: string, config: CapturedTool['config'], handler: CapturedTool['handler']) {
    captured.push({ name, config, handler })
  },
} as never
registerBrowserTools(fakeServer, {} as Config, undefined)
for (const name of ['browser_performance', 'browser_network']) {
  const tool = captured.find((item) => item.name === name)
  assert.ok(tool, `tool ${name} must be registered`)
  assert.deepEqual(tool.config.annotations, {
    readOnlyHint: true,
    destructiveHint: false,
    idempotentHint: true,
    openWorldHint: false,
  })
  const fields = Object.keys(tool.config.inputSchema?.shape ?? {})
  assert.ok(fields.length > 0 && fields.length <= 8, `${name} must have 8 or fewer top-level fields`)
  const missingSession = await tool.handler({})
  assert.equal(missingSession.isError, true)
  assert.match(missingSession.content[0]?.text ?? '', /No browser session is attached/)
}

let spooled = ''
const fakeArtifacts = {
  async spill(input: { content: string }) {
    spooled = input.content
    return {
      artifact: {
        id: 'art_0123456789abcdef',
        totalBytes: Buffer.byteLength(input.content),
        totalLines: input.content.split('\n').length,
        sha256: 'a'.repeat(64),
      },
      deduplicated: false,
    }
  },
} as never
const fakeSessions = {
  listSessions: () => [{ id: 'bs_test' }],
  collectPerformance: async () => slowRaw,
  getSessionDiagnostics: async () => ({
    sessionId: 'bs_test',
    url: slowRaw.url,
    title: slowRaw.title,
    consoleLogs: consoleEntries,
    networkLogs: requests,
    historyUrls: ['https://shop.example.com/checkout?token=supersecret123'],
  }),
} as never
const capturedWithSessions: CapturedTool[] = []
registerBrowserTools(
  {
    registerTool(name: string, config: CapturedTool['config'], handler: CapturedTool['handler']) {
      capturedWithSessions.push({ name, config, handler })
    },
  } as never,
  { maxOutputChars: 60_000 } as Config,
  fakeSessions,
  { artifacts: fakeArtifacts, context: { sessionId: 'mcp_session', agent: 'tester', ownerId: null } },
)
const performanceTool = capturedWithSessions.find((item) => item.name === 'browser_performance')
assert.ok(performanceTool)
const performanceResult = await performanceTool.handler({ reload: false, waitMs: 800, detail: 'compact' })
assert.equal(Boolean(performanceResult.isError), false)
const performancePayload = JSON.parse(performanceResult.content[0]?.text ?? '{}') as {
  sessionId?: string
  metrics?: { lcp_ms?: number }
  raw_trace?: { saved?: boolean; artifact_id?: string }
  insights?: Array<{ fix?: string }>
}
assert.equal(performancePayload.sessionId, 'bs_test')
assert.equal(performancePayload.metrics?.lcp_ms, 4400)
assert.equal(performancePayload.raw_trace?.saved, true)
assert.equal(performancePayload.raw_trace?.artifact_id, 'art_0123456789abcdef')
assert.ok((performancePayload.insights ?? []).every((insight) => (insight.fix ?? '').length > 0))
assert.ok(spooled.length > 0 && !spooled.includes('supersecret123'), 'raw trace artifact is redacted')
assert.doesNotThrow(() => JSON.parse(spooled), 'redacted raw trace stays valid JSON')

const networkTool = capturedWithSessions.find((item) => item.name === 'browser_network')
assert.ok(networkTool)
const networkResult = await networkTool.handler({ kind: 'requests', level: 'all', failedOnly: false, limit: 10 })
assert.equal(Boolean(networkResult.isError), false)
const networkPayload = JSON.parse(networkResult.content[0]?.text ?? '{}') as {
  sessionId?: string
  total?: number
  returned?: number
  requests?: Array<{ url?: string }>
  history?: string[]
}
assert.equal(networkPayload.sessionId, 'bs_test')
assert.equal(networkPayload.total, 250)
assert.equal(networkPayload.returned, 10)
assert.ok(!JSON.stringify(networkPayload).includes('supersecret123'), 'tool output is redacted')
assert.ok((networkPayload.history ?? []).every((url) => !url.includes('supersecret123')))

console.log('PASS browser diagnostics: probe, redaction, vitals analysis, network pagination, tool registration and artifact spill')
