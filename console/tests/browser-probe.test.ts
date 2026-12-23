import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { readFileSync } from 'node:fs'
import { JSDOM } from 'jsdom'
import { probeHttp, registerBrowserTools } from '../agent-env-mcp-server/src/tools/browser.js'
import { runHttpContractVerification } from '../agent-env-mcp-server/src/tools/verification.js'
import { runWithSsrfLocalTest } from '../agent-env-mcp-server/src/lib/ssrf-test-hook.js'
import {
  ariaSnapshotExpression,
  finalizeAriaSnapshot,
  type RawAriaSnapshot,
} from '../agent-env-mcp-server/src/browser/accessibility.js'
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

// Production transport path: with platform fetch restored, probeHttp and
// runHttpContractVerification use fetchGuarded (redirects + SSRF checks +
// pinned DNS). The test-only local SSRF context lets them reach a local server.
{
  const server = createServer((req, res) => {
    if (req.url === '/redirect') {
      res.writeHead(302, { location: '/ok' })
      res.end()
      return
    }
    res.writeHead(200, { 'content-type': 'text/html' })
    res.end('contract-ok')
  })
  await new Promise<void>((resolveListen) => server.listen(0, '127.0.0.1', resolveListen))
  try {
    const port = (server.address() as AddressInfo).port
    const probe = await runWithSsrfLocalTest(() => probeHttp(`http://127.0.0.1:${port}/redirect`))
    assert.equal(probe.status, 200)
    assert.equal(probe.finalUrl, `http://127.0.0.1:${port}/ok`)
    assert.equal(probe.contentType, 'text/html')
    const contract = await runWithSsrfLocalTest(() => runHttpContractVerification({
      url: `http://127.0.0.1:${port}/redirect`,
      expectedStatus: 200,
      containsText: 'contract-ok',
    }))
    assert.equal(contract.ok, true)
    assert.equal(contract.finalUrl, `http://127.0.0.1:${port}/ok`)
  } finally {
    await new Promise<void>((resolveClose) => server.close(() => resolveClose()))
  }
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

// R455 / T180: aria snapshot mode. The same fixture page used by the proof is
// evaluated in jsdom, then the pure finalizer checks the node cap, maxChars and
// honest truncation notes. Actionable refs are the same data-mcp-ref values
// that browser_click and browser_type resolve.
const ariaFixture = readFileSync(new URL('./fixtures/r455-aria-fixture.html', import.meta.url), 'utf8')
const ariaDom = new JSDOM(ariaFixture, { url: 'https://fixture.example.test/checkout', runScripts: 'dangerously' })
const evalAria = (options: { selector?: string; maxNodes?: number } = {}): RawAriaSnapshot =>
  ariaDom.window.eval(ariaSnapshotExpression(options)) as RawAriaSnapshot
const rawAria = evalAria({ maxNodes: 200 })
assert.equal(rawAria.url, 'https://fixture.example.test/checkout')
assert.equal(rawAria.title, 'R455 accessibility fixture')
assert.equal(rawAria.totalNodes, rawAria.nodes.length, 'the fixture fits under the default node cap')
const ariaActions = rawAria.nodes.filter((node) => node.ref !== null)
assert.ok(ariaActions.length >= 8, 'the fixture has actionable nodes with refs')
for (const action of ariaActions) {
  assert.match(action.ref ?? '', /^@e\d+$/, `${action.role} has a stable @eN ref`)
  assert.ok(action.role && action.state && typeof action.depth === 'number')
  const domNode = ariaDom.window.document.querySelector(`[data-mcp-ref="${action.ref}"]`)
  assert.ok(domNode, `existing click/type lookup finds ref ${action.ref}`)
}
const ariaHeading = rawAria.nodes.find((node) => node.role === 'heading' && node.name === 'Checkout accessibility fixture')
assert.ok(ariaHeading, 'heading role and name are present')
assert.equal(ariaHeading.ref, null, 'non-actionable nodes have no ref')
assert.equal(ariaHeading.state.level, 1)
const ariaMain = rawAria.nodes.find((node) => node.role === 'main')
assert.ok(ariaMain)
assert.equal(ariaMain.name, 'Checkout')
const ariaEmail = rawAria.nodes.find((node) => node.role === 'textbox' && node.name === 'Email address')
assert.ok(ariaEmail && ariaEmail.ref, 'labelled email input is actionable')
assert.equal(ariaEmail.state.required, true)
assert.equal(ariaEmail.state.disabled, false)
const ariaSave = rawAria.nodes.find((node) => node.role === 'button' && node.name === 'Save draft')
assert.ok(ariaSave && ariaSave.ref, 'disabled button still has a ref')
assert.equal(ariaSave.state.disabled, true)
const ariaSubmit = rawAria.nodes.find((node) => node.role === 'button' && node.name === 'Place order')
assert.ok(ariaSubmit && ariaSubmit.ref, 'aria-label is used as the accessible name')
assert.equal(ariaSubmit.state.disabled, false)
const ariaAgree = rawAria.nodes.find((node) => node.role === 'checkbox' && node.name === 'Accept the terms')
assert.ok(ariaAgree && ariaAgree.ref)
assert.equal(ariaAgree.state.checked, false)
const ariaPlan = rawAria.nodes.find((node) => node.role === 'combobox' && node.name === 'Plan')
assert.ok(ariaPlan && ariaPlan.ref)
const ariaTab = rawAria.nodes.find((node) => node.role === 'tab' && node.name === 'Overview')
assert.ok(ariaTab && ariaTab.ref)
assert.equal(ariaTab.state.selected, true)
const ariaPolicy = rawAria.nodes.find((node) => node.role === 'link' && node.name === 'Read the delivery policy')
assert.ok(ariaPolicy && ariaPolicy.ref)
assert.equal(rawAria.nodes.some((node) => /Hidden action|Aria hidden action/.test(node.name)), false, 'hidden nodes are excluded')
assert.equal(rawAria.nodes.some((node) => node.role === 'list' || node.role === 'listitem'), true, 'list semantics are included')

const ariaScoped = evalAria({ selector: 'section[aria-label="Order summary"]', maxNodes: 200 })
assert.ok(ariaScoped.nodes.length > 0)
assert.equal(ariaScoped.nodes.some((node) => node.role === 'button'), false, 'selector scopes the tree')
assert.equal(ariaDom.window.document.querySelectorAll('[data-mcp-ref]').length, 0, 'scoped aria scan clears old refs')

const baseFinalizeArgs = {
  raw: rawAria,
  sessionId: 'bs_test',
  width: 1280,
  height: 800,
  preset: 'desktop' as const,
  canGoBack: false,
  canGoForward: false,
}
const fullAria = finalizeAriaSnapshot({ ...baseFinalizeArgs, maxChars: 8000, maxNodes: 200 })
assert.equal(fullAria.mode, 'aria')
assert.equal(fullAria.truncated, false)
assert.equal(fullAria.truncation, null)
assert.equal(fullAria.aria.returnedNodes, rawAria.totalNodes)
assert.equal(fullAria.aria.totalNodes, rawAria.totalNodes)
assert.equal(fullAria.aria.nodeCap, 200)
assert.equal(fullAria.aria.maxChars, 8000)

const nodeCappedAria = finalizeAriaSnapshot({ ...baseFinalizeArgs, maxChars: 8000, maxNodes: 5 })
assert.equal(nodeCappedAria.aria.returnedNodes, 5)
assert.equal(nodeCappedAria.truncated, true)
assert.equal(nodeCappedAria.truncation?.reason, 'node_cap')
assert.match(nodeCappedAria.truncation?.note ?? '', /node cap of 5 reached/)
assert.match(nodeCappedAria.truncation?.note ?? '', new RegExp(`${rawAria.totalNodes - 5} of ${rawAria.totalNodes} accessibility nodes omitted`))
assert.equal(nodeCappedAria.aria.totalNodes, rawAria.totalNodes)

const charCappedAria = finalizeAriaSnapshot({ ...baseFinalizeArgs, maxChars: 1200, maxNodes: 200 })
assert.equal(charCappedAria.truncated, true, 'maxChars truncation is never silent')
assert.equal(charCappedAria.truncation?.reason, 'max_chars')
assert.match(charCappedAria.truncation?.note ?? '', /maxChars limit of 1200 reached/)
assert.ok(charCappedAria.aria.returnedNodes < rawAria.totalNodes)
assert.ok(JSON.stringify(charCappedAria).length <= 1200, 'maxChars bounds the serialized aria result')

const bothCappedAria = finalizeAriaSnapshot({ ...baseFinalizeArgs, maxChars: 800, maxNodes: 5 })
assert.equal(bothCappedAria.truncated, true)
assert.equal(bothCappedAria.truncation?.reason, 'node_cap_and_max_chars')
assert.match(bothCappedAria.truncation?.note ?? '', /node cap of 5 reached and maxChars limit of 800 reached/)
assert.ok(JSON.stringify(bothCappedAria).length <= 800)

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
  inspect: async () => ({
    sessionId: 'bs_test',
    url: 'https://fixture.example.test/checkout',
    title: 'R455 accessibility fixture',
    text: 'Visible text from the default text mode',
    markdown: '# R455 accessibility fixture',
    truncated: false,
    width: 1280,
    height: 800,
    preset: 'desktop',
    scrollY: 0,
    scrollHeight: 800,
    canGoBack: false,
    canGoForward: false,
    consoleCount: 0,
    errorCount: 0,
    networkCount: 0,
    failedNetworkCount: 0,
    interactiveElements: [],
  }),
  inspectAria: async (_sessionId: string, options: { selector?: string; maxChars?: number; maxNodes?: number }) => {
    inspectAriaArgs = options
    return fullAria
  },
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
let inspectAriaArgs: { selector?: string; maxChars?: number; maxNodes?: number } | null = null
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

const inspectTool = capturedWithSessions.find((item) => item.name === 'browser_inspect')
assert.ok(inspectTool, 'browser_inspect must be registered')
assert.deepEqual(inspectTool.config.annotations, {
  readOnlyHint: true,
  destructiveHint: false,
  idempotentHint: true,
  openWorldHint: false,
})
assert.match(inspectTool.config.description ?? '', /mode: "aria"/)
assert.match(inspectTool.config.description ?? '', /vision model/i)
assert.match(inspectTool.config.description ?? '', /raw visible text/i)
const inspectFields = Object.keys(inspectTool.config.inputSchema?.shape ?? {})
assert.ok(inspectFields.includes('mode') && inspectFields.includes('maxNodes') && inspectFields.includes('maxChars'))
const ariaModeResult = await inspectTool.handler({ sessionId: 'bs_test', mode: 'aria', selector: 'main', maxChars: 5000, maxNodes: 12 })
assert.equal(Boolean(ariaModeResult.isError), false)
assert.deepEqual(inspectAriaArgs, { selector: 'main', maxChars: 5000, maxNodes: 12 })
const ariaModePayload = JSON.parse(ariaModeResult.content[0]?.text ?? '{}') as {
  mode?: string
  truncated?: boolean
  aria?: { returnedNodes?: number; nodes?: Array<{ role?: string; ref?: string }> }
}
assert.equal(ariaModePayload.mode, 'aria')
assert.equal(ariaModePayload.truncated, false)
assert.ok((ariaModePayload.aria?.nodes ?? []).some((node) => node.role === 'button' && /^@e\d+$/.test(node.ref ?? '')))
const textModeResult = await inspectTool.handler({ sessionId: 'bs_test' })
assert.equal(Boolean(textModeResult.isError), false)
const textModePayload = JSON.parse(textModeResult.content[0]?.text ?? '{}') as { mode?: string; text?: string }
assert.equal(textModePayload.mode, undefined, 'default text mode keeps its existing response shape')
assert.equal(textModePayload.text, 'Visible text from the default text mode')
assert.deepEqual(inspectAriaArgs, { selector: 'main', maxChars: 5000, maxNodes: 12 }, 'text mode does not call inspectAria')

console.log('PASS browser diagnostics: probe, redaction, vitals analysis, network pagination, aria snapshot, tool registration and artifact spill')
