/**
 * R8c resilience suite.
 *
 * Covers:
 * - per-call time budget: a hanging local upstream ends with TIMEOUT + hint;
 * - circuit breaker per dependency: opens after failures, answers CIRCUIT_OPEN
 *   with a wait hint, half-open probe after the cooldown closes it on success;
 * - safe retry: a read-only tool is retried on 503 and succeeds; a write tool
 *   is not retried automatically;
 * - write idempotency: the same Idempotency-Key returns the first result, a
 *   different argument set on the same key is a conflict;
 * - SSRF guard: private, loopback and link-local addresses are blocked;
 * - metrics: calls, errors, timeouts, retries, circuit opens and idempotent
 *   replays appear in TraceStore analysis and GET /api/mcp/resilience.
 *
 * All network traffic goes to a local fake HTTP server on 127.0.0.1.
 *
 * Run from console/:
 *   npx tsx tests/resilience.test.ts
 */
import assert from 'node:assert/strict'
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http'
import { mkdir, rm } from 'node:fs/promises'
import { join } from 'node:path'

import { config } from '../agent-env-mcp-server/src/config.js'
import type { Config } from '../agent-env-mcp-server/src/config.js'
import { isPrivateOrReservedIp, validateOutboundUrl, SsrfBlockedError } from '../agent-env-mcp-server/src/lib/ssrf.js'

const MODERN = '2026-07-28'

function testConfig(home: string, workspaceDir: string, overrides: Partial<Config> = {}): Config {
  return {
    ...config,
    home,
    workspaceDir,
    memoryDir: join(home, 'memory'),
    skillsDir: join(home, 'skills'),
    sandboxDir: join(home, 'sandbox'),
    tracesDir: join(home, 'traces'),
    handoversDir: join(home, 'handovers'),
    snapshotsDir: join(home, 'snapshots'),
    appsDir: join(home, 'apps'),
    browserDir: join(home, 'browser'),
    sourcesCacheDir: join(home, 'sources-cache'),
    tokensFile: join(home, 'tokens.json'),
    appsFile: join(home, 'apps.json'),
    sourcesFile: join(home, 'sources.json'),
    tasksFile: join(home, 'tasks.json'),
    secretsFile: join(home, 'secrets.json'),
    graphFile: join(home, 'graph.json'),
    embeddingsFile: join(home, 'embeddings.json'),
    policiesFile: join(home, 'policies.json'),
    approvalsFile: join(home, 'approvals.json'),
    reflectionsFile: join(home, 'reflections.json'),
    evalsFile: join(home, 'evals.json'),
    runsFile: join(home, 'runs.json'),
    pagesDeploymentsFile: join(home, 'cloudflare-pages.json'),
    databasesDir: join(home, 'databases'),
    mcpBridgeFile: join(home, 'mcp-bridge.json'),
    automationsFile: join(home, 'automations.json'),
    inferenceProvidersFile: join(home, 'inference-providers.json'),
    inferenceTimeoutMs: 30_000,
    ragIndexFile: join(home, 'rag-index.json'),
    testRunsDir: join(home, 'test-runs'),
    outcomesFile: join(home, 'outcomes', 'outcomes.jsonl'),
    groundedReflectionsFile: join(home, 'reflections', 'grounded.jsonl'),
    promotionsFile: join(home, 'promotions', 'promotions.jsonl'),
    candidatesFile: join(home, 'trajectories', 'candidates.jsonl'),
    goldenTasksDir: join(home, 'golden', 'tasks'),
    goldenRunsFile: join(home, 'golden', 'tasks.jsonl'),
    goldenScheduleFile: join(home, 'golden', 'schedule.json'),
    pricesFile: join(home, 'routing', 'prices.json'),
    routesFile: join(home, 'routing', 'routes.jsonl'),
    receiptsFile: join(home, 'routing', 'receipts.jsonl'),
    budgetsFile: join(home, 'budgets.json'),
    budgetsJournalFile: join(home, 'budgets.jsonl'),
    adviceFile: join(home, 'optimization', 'advice.jsonl'),
    consentsFile: join(home, 'consents', 'consents.jsonl'),
    irreversibleGuard: false,
    accessMode: 'write',
    readOnly: false,
    minRoutingTokens: 1_000,
    routingOverheadUsd: 0.00002,
    workflowsFile: join(home, 'workflows.json'),
    promptsFile: join(home, 'prompts.json'),
    orchestratorFile: join(home, 'orchestrator.json'),
    goalsFile: join(home, 'goals.json'),
    artifactsDir: join(home, 'artifacts'),
    guardConfigFile: join(home, 'context-guard.json'),
    browserSessionTtlMs: 300_000,
    maxBrowserSessions: 3,
    cloudflareApiBase: 'https://api.cloudflare.com/client/v4',
    cloudflareApiToken: '',
    cloudflareAccountId: '',
    cloudflareTimeoutMs: 30_000,
    uiToken: '',
    authMaxFailures: 10,
    authLockMs: 5 * 60_000,
    ssrfAllowLocal: true,
    ...overrides,
  }
}

function payloadOf(contentType: string, text: string): Record<string, unknown> {
  if (!contentType.includes('text/event-stream')) return JSON.parse(text) as Record<string, unknown>
  const data = text
    .split('\n')
    .filter((line) => line.startsWith('data:'))
    .map((line) => line.slice(5).trim())
    .filter(Boolean)
  return JSON.parse(data[data.length - 1] ?? '{}') as Record<string, unknown>
}

function resultText(payload: Record<string, unknown>): string {
  const result = (payload.result ?? {}) as { content?: Array<{ type?: string; text?: string }> }
  return (result.content ?? []).map((item) => (item?.type === 'text' ? item.text ?? '' : '')).join('\n')
}

interface StartedApp {
  base: string
  close: () => Promise<void>
}

async function startApp(appConfig: Config, options: { allowHttp?: boolean } = {}): Promise<StartedApp> {
  const { createMcpAioApp } = await import('../server.js')
  const { app, stores, stopBackground } = await createMcpAioApp(appConfig, { disableScheduler: true })
  if (options.allowHttp) {
    // The local fake upstream stands in for an external API; this test rule
    // removes the operator approval step from the write tests.
    await stores.policies.upsertRule({
      id: 'pol_http_mutating',
      toolPattern: 'http_request',
      riskLevel: 'low',
      action: 'allow',
      description: 'Resilience test: the local fake HTTP upstream is allowed.',
      matchCondition: 'http_mutating',
    })
  }
  const server = app.listen(0, '127.0.0.1')
  await new Promise<void>((done) => server.once('listening', () => done()))
  const address = server.address()
  if (!address || typeof address !== 'object') throw new Error('the app did not bind a port')
  return {
    base: `http://127.0.0.1:${address.port}`,
    close: async () => {
      await stopBackground()
      server.closeAllConnections?.()
      await new Promise<void>((done) => server.close(() => done()))
    },
  }
}

async function claimAdmin(base: string, passcode: string): Promise<string> {
  const claim = await fetch(`${base}/api/auth/claim`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ passcode }),
  })
  assert.equal(claim.status, 201, 'auth claim must succeed')
  const { sessionToken } = (await claim.json()) as { sessionToken: string }
  return sessionToken
}

function rpcClient(base: string, token: string, profile = 'full') {
  return async (
    toolName: string,
    args: Record<string, unknown>,
    extraHeaders: Record<string, string> = {},
  ): Promise<{ status: number; isError: boolean; text: string; json: Record<string, any> }> => {
    const response = await fetch(`${base}/mcp?profile=${profile}`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json, text/event-stream',
        Authorization: `Bearer ${token}`,
        'MCP-Protocol-Version': MODERN,
        'Mcp-Method': 'tools/call',
        'Mcp-Name': toolName,
        ...extraHeaders,
      },
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 1,
        method: 'tools/call',
        params: {
          name: toolName,
          arguments: args,
          _meta: {
            'io.modelcontextprotocol/protocolVersion': MODERN,
            'io.modelcontextprotocol/clientInfo': { name: 'resilience-test', version: '1.0.0' },
            'io.modelcontextprotocol/clientCapabilities': {},
          },
        },
      }),
    })
    const text = await response.text()
    const payload = payloadOf(response.headers.get('content-type') ?? '', text)
    const result = (payload.result ?? {}) as { isError?: boolean; content?: Array<{ type?: string; text?: string }> }
    const out = (result.content ?? []).map((item) => (item?.type === 'text' ? item.text ?? '' : '')).join('\n')
    let json: Record<string, any> = {}
    try {
      json = JSON.parse(out) as Record<string, any>
    } catch {
      json = {}
    }
    return { status: response.status, isError: Boolean(result.isError), text: out, json }
  }
}

interface FakeUpstream {
  server: Server
  base: string
  state: {
    flaky: number
    flakyWrite: number
    failMode: boolean
    createCount: number
    okHits: number
  }
  close: () => Promise<void>
}

async function startFakeUpstream(): Promise<FakeUpstream> {
  const state = { flaky: 0, flakyWrite: 0, failMode: true, createCount: 0, okHits: 0 }
  const server = createServer((req: IncomingMessage, res: ServerResponse) => {
    const url = new URL(req.url ?? '/', 'http://127.0.0.1')
    if (url.pathname === '/ok') {
      state.okHits += 1
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' })
      res.end('<html><head><title>OK</title></head><body>hello resilience</body></html>')
      return
    }
    if (url.pathname === '/hang') {
      // Never answer; the client time budget must stop the wait.
      return
    }
    if (url.pathname === '/fail') {
      if (state.failMode) {
        res.writeHead(503, { 'content-type': 'text/plain' })
        res.end('upstream unavailable')
        return
      }
      res.writeHead(200, { 'content-type': 'text/plain' })
      res.end('recovered')
      return
    }
    if (url.pathname === '/flaky') {
      state.flaky += 1
      if (state.flaky === 1) {
        res.writeHead(503, { 'content-type': 'text/plain' })
        res.end('try again')
        return
      }
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' })
      res.end('<html><head><title>Flaky OK</title></head><body>second attempt</body></html>')
      return
    }
    if (url.pathname === '/flaky-write') {
      state.flakyWrite += 1
      if (state.flakyWrite === 1) {
        res.writeHead(500, { 'content-type': 'text/plain' })
        res.end('write failed once')
        return
      }
      res.writeHead(200, { 'content-type': 'text/plain' })
      res.end('write second attempt should never happen')
      return
    }
    if (url.pathname === '/create') {
      let body = ''
      req.on('data', (chunk) => {
        body += String(chunk)
      })
      req.on('end', () => {
        state.createCount += 1
        const parsed = JSON.parse(body || '{}') as { name?: string }
        res.writeHead(201, { 'content-type': 'application/json' })
        res.end(JSON.stringify({ id: state.createCount, name: parsed.name ?? null }))
      })
      return
    }
    res.writeHead(404, { 'content-type': 'text/plain' })
    res.end('not found')
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()))
  const address = server.address()
  if (!address || typeof address !== 'object') throw new Error('fake upstream did not bind a port')
  return {
    server,
    base: `http://127.0.0.1:${address.port}`,
    state,
    close: async () => {
      server.closeAllConnections?.()
      await new Promise<void>((resolve) => server.close(() => resolve()))
    },
  }
}

function testSsrfHelper(): void {
  const blocked = [
    '127.0.0.1',
    '10.0.0.5',
    '172.16.1.1',
    '192.168.1.1',
    '169.254.169.254',
    '100.64.0.1',
    '0.0.0.0',
    '224.0.0.1',
    '::1',
    '::',
    'fc00::1',
    'fd12:3456::1',
    'fe80::1',
    'ff02::1',
    '::ffff:127.0.0.1',
  ]
  for (const ip of blocked) assert.equal(isPrivateOrReservedIp(ip), true, `${ip} must be blocked`)
  assert.equal(isPrivateOrReservedIp('93.184.216.34'), false, 'public IPv4 must be allowed')
  assert.equal(isPrivateOrReservedIp('2606:2800:220:1:248:1893:25c8:1946'), false, 'public IPv6 must be allowed')
  console.log('PASS SSRF address classifier: private, loopback, link-local and metadata ranges blocked')
}

async function testSsrfIntegration(upstream: FakeUpstream): Promise<void> {
  for (const url of [
    upstream.base.replace('127.0.0.1', '127.0.0.1'),
    'http://169.254.169.254/latest/meta-data/',
    'http://10.0.0.1/admin',
    'http://[::1]/',
    'http://[fe80::1]/',
  ]) {
    await assert.rejects(() => validateOutboundUrl(url), (error: unknown) => error instanceof SsrfBlockedError && error.code === 'SSRF_BLOCKED', `URL must be blocked: ${url}`)
  }
  // localhost hostname is blocked unless the test switch is on.
  await assert.rejects(() => validateOutboundUrl('http://localhost/'), SsrfBlockedError)
  const home = join('/tmp', `resilience-ssrf-${Date.now()}`)
  const workspace = join(home, 'workspace')
  await mkdir(workspace, { recursive: true })
  const app = await startApp(testConfig(home, workspace, { ssrfAllowLocal: false }))
  try {
    const token = await claimAdmin(app.base, 'resilience-ssrf-password')
    const call = rpcClient(app.base, token)
    const before = upstream.state.okHits
    const blockedWeb = await call('web_fetch', { url: `${upstream.base}/ok` })
    assert.equal(blockedWeb.isError, true, `web_fetch to loopback must be blocked: ${blockedWeb.text}`)
    assert.equal(blockedWeb.json.code, 'SSRF_BLOCKED')
    assert.match(String(blockedWeb.json.hint ?? ''), /public|loopback|SSRF/i)
    const blockedHttp = await call('http_request', { method: 'GET', url: `${upstream.base}/ok` })
    assert.equal(blockedHttp.isError, true, 'http_request to loopback must be blocked')
    assert.equal(blockedHttp.json.code, 'SSRF_BLOCKED')
    assert.equal(upstream.state.okHits, before, 'a blocked request must never reach the upstream')
  } finally {
    await app.close()
    await rm(home, { recursive: true, force: true })
  }
  console.log('PASS SSRF integration: web_fetch and http_request refuse private targets with hint')
}

async function main(): Promise<void> {
  testSsrfHelper()
  const upstream = await startFakeUpstream()
  try {
    await testSsrfIntegration(upstream)

    const home = join('/tmp', `resilience-main-${Date.now()}`)
    const workspace = join(home, 'workspace')
    await mkdir(workspace, { recursive: true })
    const app = await startApp(
      testConfig(home, workspace, {
        toolTimeoutMs: 1_500,
        toolTimeoutOverrides: { web_fetch: 1_200, http_request: 250 },
        retryMaxAttempts: 3,
        retryBaseMs: 25,
        circuitFailureThreshold: 2,
        circuitCooldownMs: 400,
        idempotencyTtlMs: 60_000,
      }),
      { allowHttp: true },
    )
    try {
      const token = await claimAdmin(app.base, 'resilience-main-password')
      const call = rpcClient(app.base, token)

      // 1. Safe retry: web_fetch is read-only, so one 503 is retried and succeeds.
      const flaky = await call('web_fetch', { url: `${upstream.base}/flaky` })
      assert.equal(flaky.isError, false, `web_fetch retry must succeed: ${flaky.text}`)
      assert.equal(flaky.json.status, 200)
      assert.ok(flaky.text.includes('second attempt'))
      assert.equal(upstream.state.flaky, 2, 'the read-only tool must be attempted twice')
      console.log('PASS retry: read-only web_fetch retried 503 and returned the second answer')

      // 2. No retry for a write without idempotency: http_request POST is called once.
      const writeFail = await call('http_request', {
        method: 'POST',
        url: `${upstream.base}/flaky-write`,
        body: 'x=1',
      })
      assert.equal(writeFail.isError, false, `write failure should be a normal HTTP result: ${writeFail.text}`)
      assert.equal(writeFail.json.status, 500)
      assert.equal(upstream.state.flakyWrite, 1, 'a write tool must not be retried automatically')
      console.log('PASS no-retry write: http_request POST hit the upstream once on HTTP 500')

      // 3. Idempotency: same key and args return the first result; different args conflict.
      const createBody = JSON.stringify({ name: 'alpha' })
      const first = await call(
        'http_request',
        { method: 'POST', url: `${upstream.base}/create`, body: createBody },
        { 'Idempotency-Key': 'create-alpha-1' },
      )
      assert.equal(first.isError, false, `create call failed: ${first.text}`)
      assert.equal(first.json.status, 201)
      const firstInner = JSON.parse(String(first.json.body)) as { id: number; name: string }
      assert.equal(firstInner.id, 1)
      assert.equal(upstream.state.createCount, 1)

      const replay = await call(
        'http_request',
        { method: 'POST', url: `${upstream.base}/create`, body: createBody },
        { 'Idempotency-Key': 'create-alpha-1' },
      )
      assert.equal(replay.isError, false)
      assert.equal(replay.json.status, 201)
      const replayInner = JSON.parse(String(replay.json.body)) as { id: number; name: string }
      assert.equal(replayInner.id, firstInner.id, 'replay must return the first result')
      assert.equal(upstream.state.createCount, 1, 'replay must not create a second resource')

      const conflict = await call(
        'http_request',
        { method: 'POST', url: `${upstream.base}/create`, body: JSON.stringify({ name: 'beta' }) },
        { 'Idempotency-Key': 'create-alpha-1' },
      )
      assert.equal(conflict.isError, true, `same key with other args must conflict: ${conflict.text}`)
      assert.equal(conflict.json.code, 'IDEMPOTENCY_CONFLICT')
      assert.equal(upstream.state.createCount, 1)

      const fresh = await call(
        'http_request',
        { method: 'POST', url: `${upstream.base}/create`, body: JSON.stringify({ name: 'beta' }) },
        { 'Idempotency-Key': 'create-beta-2' },
      )
      assert.equal(fresh.isError, false)
      assert.equal((JSON.parse(String(fresh.json.body)) as { id: number }).id, 2)
      assert.equal(upstream.state.createCount, 2)
      console.log('PASS idempotency: duplicate key replayed one result, different args conflicted')

      // 4. Circuit breaker for the "web" dependency: two failed calls open it.
      const fail1 = await call('web_fetch', { url: `${upstream.base}/fail` })
      assert.equal(fail1.json.status, 503)
      const fail2 = await call('web_fetch', { url: `${upstream.base}/fail` })
      assert.equal(fail2.json.status, 503)
      const blocked = await call('web_fetch', { url: `${upstream.base}/fail` })
      assert.equal(blocked.isError, true, `open circuit must refuse the call: ${blocked.text}`)
      assert.equal(blocked.json.code, 'CIRCUIT_OPEN')
      assert.match(String(blocked.json.hint ?? ''), /Wait|breaker|half-open/i)

      // After the cooldown the single half-open probe succeeds and closes the circuit.
      await new Promise((resolve) => setTimeout(resolve, 500))
      upstream.state.failMode = false
      const probe = await call('web_fetch', { url: `${upstream.base}/fail` })
      assert.equal(probe.isError, false, `half-open probe must pass: ${probe.text}`)
      assert.equal(probe.json.status, 200)
      const afterClose = await call('web_fetch', { url: `${upstream.base}/ok` })
      assert.equal(afterClose.isError, false)
      assert.equal(afterClose.json.status, 200)
      console.log('PASS circuit breaker: opened with CIRCUIT_OPEN + hint, half-open probe closed it')

      // 5. Time budget: a hanging upstream returns TIMEOUT + hint quickly.
      const started = Date.now()
      const timedOut = await call('http_request', { method: 'GET', url: `${upstream.base}/hang` })
      const elapsed = Date.now() - started
      assert.equal(timedOut.isError, true, `hanging call must time out: ${timedOut.text}`)
      assert.equal(timedOut.json.code, 'TIMEOUT')
      assert.match(String(timedOut.json.hint ?? ''), /timeout|budget/i)
      assert.ok(elapsed < 1_500, `timeout must stop near the 250 ms override, took ${elapsed} ms`)
      console.log(`PASS timeout: hanging http_request stopped with TIMEOUT in ${elapsed} ms`)

      // 6. Metrics are visible through TraceStore analysis and the resilience API.
      const metricsRes = await fetch(`${app.base}/api/mcp/resilience`, { headers: { Authorization: `Bearer ${token}` } })
      assert.equal(metricsRes.status, 200)
      const metrics = (await metricsRes.json()) as {
        ok: boolean
        circuits: Array<{ dependency: string; state: string; opens: number }>
        totals: { calls: number; errors: number; timeouts: number; retries: number; circuitOpens: number; idempotentReplays: number }
        tools: Array<{ tool: string; calls: number; errors: number; timeouts: number; retries: number; circuitOpens: number; idempotentReplays: number }>
      }
      assert.equal(metrics.ok, true)
      assert.equal(metrics.totals.timeouts, 1, 'TraceStore must count one timeout')
      assert.ok(metrics.totals.retries >= 1, 'TraceStore must count the safe retry')
      assert.ok(metrics.totals.circuitOpens >= 1, 'TraceStore must count a circuit opening')
      assert.ok(metrics.totals.idempotentReplays >= 1, 'TraceStore must count the idempotent replay')
      assert.ok(metrics.totals.calls >= 8)
      assert.ok(metrics.totals.errors >= 4)
      const webTool = metrics.tools.find((entry) => entry.tool === 'web_fetch')
      assert.ok(webTool && webTool.circuitOpens >= 1 && webTool.errors >= 2, 'per-tool web_fetch metrics must show circuit opens')
      const httpTool = metrics.tools.find((entry) => entry.tool === 'http_request')
      assert.ok(httpTool && httpTool.timeouts >= 1 && httpTool.idempotentReplays >= 1, 'per-tool http_request metrics must show timeout and replay')
      const webCircuit = metrics.circuits.find((entry) => entry.dependency === 'web')
      assert.ok(webCircuit && webCircuit.state === 'closed' && webCircuit.opens >= 1, 'web circuit must be closed after the probe')
      console.log('PASS metrics: TraceStore and /api/mcp/resilience show calls, errors, timeouts, retries, circuit opens, replays')
    } finally {
      await app.close()
      await rm(home, { recursive: true, force: true })
    }
  } finally {
    await upstream.close()
  }
  console.log('ALL RESILIENCE TESTS PASSED')
}

await main()
