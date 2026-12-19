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
import { spawn } from 'node:child_process'
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http'
import { mkdir, readFile, rm, stat, writeFile } from 'node:fs/promises'
import { join } from 'node:path'

import { config } from '../agent-env-mcp-server/src/config.js'
import type { Config } from '../agent-env-mcp-server/src/config.js'
import { isPrivateOrReservedIp, validateOutboundUrl, SsrfBlockedError, fetchGuarded } from '../agent-env-mcp-server/src/lib/ssrf.js'
import { ResilienceService, resetResilienceService } from '../agent-env-mcp-server/src/lib/resilience.js'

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
    largeHits: number
    streamHits: number
    streamWritten: number
    streamClosed: boolean
  }
  close: () => Promise<void>
}

const FIVE_MIB = 5 * 1024 * 1024

async function startFakeUpstream(): Promise<FakeUpstream> {
  const state = {
    flaky: 0,
    flakyWrite: 0,
    failMode: true,
    createCount: 0,
    okHits: 0,
    largeHits: 0,
    streamHits: 0,
    streamWritten: 0,
    streamClosed: false,
  }
  const server = createServer((req: IncomingMessage, res: ServerResponse) => {
    const url = new URL(req.url ?? '/', 'http://127.0.0.1')
    if (url.pathname === '/ok') {
      state.okHits += 1
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' })
      res.end('<html><head><title>OK</title></head><body>hello resilience</body></html>')
      return
    }
    if (url.pathname === '/at-cap') {
      const body = Buffer.alloc(FIVE_MIB, 0x61)
      res.writeHead(200, { 'content-type': 'text/plain', 'content-length': String(body.length) })
      res.end(body)
      return
    }
    if (url.pathname === '/large') {
      state.largeHits += 1
      const body = Buffer.alloc(FIVE_MIB + 64 * 1024, 0x62)
      res.writeHead(200, { 'content-type': 'text/plain', 'content-length': String(body.length) })
      res.end(body)
      return
    }
    if (url.pathname === '/stream-large') {
      state.streamHits += 1
      state.streamWritten = 0
      state.streamClosed = false
      const total = 16 * 1024 * 1024
      const chunk = Buffer.alloc(64 * 1024, 0x63)
      let sent = 0
      let stopped = false
      let timer: NodeJS.Timeout | undefined
      const stop = (): void => {
        if (stopped) return
        stopped = true
        state.streamClosed = true
        if (timer) clearTimeout(timer)
      }
      res.on('close', stop)
      res.writeHead(200, { 'content-type': 'text/plain' })
      const push = (): void => {
        if (stopped || res.destroyed) return
        const left = total - sent
        if (left <= 0) {
          res.end()
          return
        }
        const part = chunk.length <= left ? chunk : chunk.subarray(0, left)
        sent += part.length
        state.streamWritten = sent
        res.write(part)
        if (sent >= total) {
          res.end()
          return
        }
        timer = setTimeout(push, 5)
      }
      timer = setTimeout(push, 5)
      return
    }
    if (url.pathname === '/redirect') {
      res.writeHead(302, { location: '/ok' })
      res.end()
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

async function testDnsPinning(upstream: FakeUpstream): Promise<void> {
  const port = new URL(upstream.base).port
  const url = `http://rebind.test:${port}/ok`
  let resolveCalls = 0
  let okHits = upstream.state.okHits
  const result = await fetchGuarded(
    url,
    { timeoutMs: 1_500 },
    {
      allowLocal: true,
      resolveHost: async () => {
        resolveCalls += 1
        // A rebinding resolver would return a different (unreachable) answer on
        // the second query. Pinning must make that second query unnecessary.
        return [{ address: resolveCalls === 1 ? '127.0.0.1' : '203.0.113.10', family: 4 }]
      },
    },
  )
  assert.equal(result.response.status, 200)
  assert.ok(result.body.toString('utf8').includes('hello resilience'))
  assert.equal(resolveCalls, 1, 'the validated DNS answer must be reused for the connection (no second lookup)')
  assert.equal(upstream.state.okHits, okHits + 1, 'the request must reach the validated local address')

  // Redirects validate and pin each hop separately.
  let redirectCalls = 0
  const redirected = await fetchGuarded(
    `http://rebind.test:${port}/redirect`,
    { timeoutMs: 1_500 },
    {
      allowLocal: true,
      resolveHost: async () => {
        redirectCalls += 1
        return [{ address: redirectCalls <= 2 ? '127.0.0.1' : '203.0.113.10', family: 4 }]
      },
    },
  )
  assert.equal(redirected.response.status, 200)
  assert.equal(redirected.finalUrl, `http://rebind.test:${port}/ok`)
  assert.equal(redirectCalls, 2, 'each redirect hop resolves once and pins the validated IP')
  console.log('PASS DNS pinning: validated IP is pinned to the connection and a second lookup never happens')
}

async function testResponseCap(upstream: FakeUpstream): Promise<void> {
  const atCap = await fetchGuarded(`${upstream.base}/at-cap`, { timeoutMs: 5_000 }, { allowLocal: true })
  assert.equal(atCap.response.status, 200)
  assert.equal(atCap.body.length, FIVE_MIB, 'a response exactly at the 5 MiB cap must still be read')

  await assert.rejects(
    () => fetchGuarded(`${upstream.base}/large`, { timeoutMs: 5_000 }, { allowLocal: true }),
    (error: unknown) => {
      assert.equal((error as { code?: string })?.code, 'RESPONSE_TOO_LARGE', `expected RESPONSE_TOO_LARGE, got ${String(error)}`)
      assert.match(String((error as Error).message), /5 MiB|5,242,880|cap|limit/i)
      return true
    },
    'a response over 5 MiB must be refused while reading, not returned in full',
  )

  upstream.state.streamWritten = 0
  upstream.state.streamClosed = false
  await assert.rejects(
    () => fetchGuarded(`${upstream.base}/stream-large`, { timeoutMs: 8_000 }, { allowLocal: true }),
    (error: unknown) => {
      assert.equal((error as { code?: string })?.code, 'RESPONSE_TOO_LARGE')
      return true
    },
    'an endless chunked stream must stop at the cap',
  )
  const waitStart = Date.now()
  while (!upstream.state.streamClosed && Date.now() - waitStart < 1_500) {
    await new Promise((resolve) => setTimeout(resolve, 10))
  }
  assert.equal(upstream.state.streamClosed, true, 'the upstream must see the connection close after the cap')
  assert.ok(
    upstream.state.streamWritten <= 6 * 1024 * 1024,
    `streaming must stop near the 5 MiB cap, not send all 16 MiB (server sent ${upstream.state.streamWritten} bytes)`,
  )

  const home = join('/tmp', `resilience-cap-${Date.now()}`)
  const workspace = join(home, 'workspace')
  await mkdir(workspace, { recursive: true })
  const app = await startApp(testConfig(home, workspace, { ssrfAllowLocal: true }))
  try {
    const token = await claimAdmin(app.base, 'resilience-cap-password')
    const call = rpcClient(app.base, token)
    for (const [tool, args] of [
      ['web_fetch', { url: `${upstream.base}/large` }],
      ['http_request', { method: 'GET', url: `${upstream.base}/large` }],
    ] as const) {
      const result = await call(tool, args)
      assert.equal(result.isError, true, `${tool} must return an error for a response over 5 MiB: ${result.text}`)
      assert.equal(result.json.code, 'RESPONSE_TOO_LARGE', `${tool} error code`)
      assert.match(String(result.json.hint ?? ''), /5 MiB|5,242,880|smaller|limit|cap/i, `${tool} hint must name the cap`)
    }
    const ok = await call('web_fetch', { url: `${upstream.base}/ok` })
    assert.equal(ok.isError, false, `a normal pinned fetch must stay green: ${ok.text}`)
    assert.equal(ok.json.status, 200)
  } finally {
    await app.close()
    await rm(home, { recursive: true, force: true })
  }
  console.log(`PASS response cap: ${FIVE_MIB} bytes accepted; oversized ${FIVE_MIB + 64 * 1024} bytes refused; 16 MiB stream stopped at ${upstream.state.streamWritten} bytes; RESPONSE_TOO_LARGE + hint`)
}

function runChild(script: string, args: string[]): Promise<{ code: number | null; signal: NodeJS.Signals | null; stdout: string; stderr: string }> {
  return new Promise((resolve, reject) => {
    const tsxBin = join(process.cwd(), 'node_modules', '.bin', 'tsx')
    const child = spawn(tsxBin, [script, ...args], { cwd: process.cwd(), stdio: ['ignore', 'pipe', 'pipe'] })
    let stdout = ''
    let stderr = ''
    child.stdout.on('data', (chunk) => {
      stdout += String(chunk)
    })
    child.stderr.on('data', (chunk) => {
      stderr += String(chunk)
    })
    child.on('error', reject)
    child.on('exit', (code, signal) => resolve({ code, signal, stdout, stderr }))
  })
}

async function testRestartAfterKill(): Promise<void> {
  const home = join('/tmp', `resilience-restart-kill-${Date.now()}`)
  await mkdir(home, { recursive: true })
  const stateFile = join(home, 'resilience.json')
  const settings = {
    defaultTimeoutMs: 1_000,
    timeoutOverrides: {},
    retryMaxAttempts: 1,
    retryBaseMs: 10,
    circuitFailureThreshold: 2,
    circuitCooldownMs: 1_500,
    idempotencyTtlMs: 60_000,
  }
  try {
    const childScript = join(process.cwd(), 'tests', 'fixtures', 'resilience-restart-child.ts')
    const exit = await runChild(childScript, [home])
    assert.ok(exit.signal === 'SIGKILL' || exit.code === 137, `the child must die abruptly (code: ${exit.code}, signal: ${exit.signal}, stderr: ${exit.stderr})`)
    const rawState = await readFile(stateFile, 'utf8')
    const persisted = JSON.parse(rawState) as {
      breakers: Record<string, { state: string; openUntil: number }>
      idempotency: Record<string, { argsHash: string; createdAt: number }>
    }
    assert.equal(persisted.breakers.web?.state, 'open', 'the open circuit must be on disk before the restart')
    assert.ok(persisted.idempotency['tester:task_add:restart-key-1'], 'the idempotent write result must be on disk')

    // Fresh service = restarted process or a second replica reading the same AGENT_ENV_HOME.
    const restarted = new ResilienceService(settings, stateFile)
    let invocations = 0
    const blocked = await restarted.execute(
      { tool: 'web_fetch', readOnlyHint: true, idempotentHint: true, args: { url: 'http://example.test/' } },
      async () => {
        invocations += 1
        return { content: [{ type: 'text', text: '{"ok":true}' }] }
      },
    )
    assert.equal(blocked.meta.circuitBlocked, true, `the circuit must stay open after restart: ${JSON.stringify(blocked.result)}`)
    assert.ok((blocked.result.content?.[0]?.text ?? '').includes('CIRCUIT_OPEN'))
    assert.equal(invocations, 0, 'an open circuit must not call the upstream after restart')

    const replay = await restarted.execute(
      {
        tool: 'task_add',
        readOnlyHint: false,
        idempotentHint: false,
        idempotencyKey: 'restart-key-1',
        callerId: 'tester',
        args: { title: 'persisted' },
      },
      async () => {
        invocations += 1
        return { content: [{ type: 'text', text: '{"id":999}' }] }
      },
    )
    assert.equal(replay.meta.idempotentReplay, true, 'the same key after restart must replay the stored result')
    assert.ok((replay.result.content?.[0]?.text ?? '').includes('41'))
    assert.equal(invocations, 0, 'the replay after restart must not execute the write again')

    const conflict = await restarted.execute(
      {
        tool: 'task_add',
        readOnlyHint: false,
        idempotentHint: false,
        idempotencyKey: 'restart-key-1',
        callerId: 'tester',
        args: { title: 'different' },
      },
      async () => {
        invocations += 1
        return { content: [{ type: 'text', text: '{"id":1000}' }] }
      },
    )
    assert.equal(conflict.result.isError, true)
    assert.ok((conflict.result.content?.[0]?.text ?? '').includes('IDEMPOTENCY_CONFLICT'))
    assert.equal(invocations, 0)

    // A second replica (another service instance, same file) sees the same entries.
    const replica = new ResilienceService(settings, stateFile)
    const replicaReplay = await replica.execute(
      {
        tool: 'task_add',
        readOnlyHint: false,
        idempotentHint: false,
        idempotencyKey: 'restart-key-1',
        callerId: 'tester',
        args: { title: 'persisted' },
      },
      async () => {
        invocations += 1
        return { content: [{ type: 'text', text: '{"id":1001}' }] }
      },
    )
    assert.equal(replicaReplay.meta.idempotentReplay, true, 'a second replica must replay the stored result')
    assert.ok((replicaReplay.result.content?.[0]?.text ?? '').includes('41'))
    assert.equal(invocations, 0)

    // The open circuit stays open until the cooldown ends, then one probe closes it.
    const openUntil = persisted.breakers.web!.openUntil
    const waitMs = Math.max(0, openUntil - Date.now()) + 80
    await new Promise((resolve) => setTimeout(resolve, waitMs))
    const probe = await restarted.execute(
      { tool: 'web_fetch', readOnlyHint: true, idempotentHint: true, args: { url: 'http://example.test/' } },
      async () => {
        invocations += 1
        return { content: [{ type: 'text', text: '{"ok":true}' }] }
      },
    )
    assert.equal(probe.meta.circuitState, 'half-open', 'the first call after the cooldown is the half-open probe')
    assert.equal(invocations, 1)
    const snapshot = restarted.circuitSnapshot().find((entry) => entry.dependency === 'web')
    assert.equal(snapshot?.state, 'closed', 'a successful probe must close the persisted circuit')

    // Stale entries are cleaned and the file is capped (500 records, 1 MB).
    const current = JSON.parse(await readFile(stateFile, 'utf8')) as {
      version: number
      breakers: Record<string, unknown>
      idempotency: Record<string, { argsHash: string; result: { content: Array<{ type: string; text: string }> }; createdAt: number }>
    }
    current.idempotency['old:task_add:stale'] = {
      argsHash: 'oldhash',
      result: { content: [{ type: 'text', text: '{"id":1}' }] },
      createdAt: Date.now() - 25 * 60 * 60 * 1000,
    }
    const filler = 'x'.repeat(2_200)
    for (let i = 0; i < 540; i += 1) {
      current.idempotency[`filler:task_add:k${i}`] = {
        argsHash: `h${i}`,
        result: { content: [{ type: 'text', text: filler }] },
        createdAt: Date.now() - i * 1000,
      }
    }
    await writeFile(stateFile, JSON.stringify(current))
    const capService = new ResilienceService(settings, stateFile)
    await capService.refreshState()
    assert.ok(!capService.circuitSnapshot().find((entry) => entry.dependency === 'web')?.state.includes('open'))
    const after = await capService.execute(
      {
        tool: 'task_add',
        readOnlyHint: false,
        idempotentHint: false,
        idempotencyKey: 'after-cleanup',
        callerId: 'tester',
        args: { title: 'cap' },
      },
      async () => ({ content: [{ type: 'text', text: '{"id":777}' }] }),
    )
    assert.equal(after.meta.failure, undefined)
    const savedText = await readFile(stateFile, 'utf8')
    const saved = JSON.parse(savedText) as { idempotency: Record<string, unknown> }
    assert.ok(!('old:task_add:stale' in saved.idempotency), 'entries older than the retention ceiling must be removed')
    assert.ok(Object.keys(saved.idempotency).length <= 500, 'the state file must keep at most 500 idempotency entries')
    assert.ok((await stat(stateFile)).size <= 1_000_000, 'the state file must stay under 1 MB')
    console.log('PASS restart persistence: SIGKILL -> open circuit and idempotency replay survive; second replica reads the same file; stale entries pruned and file capped')
  } finally {
    await rm(home, { recursive: true, force: true })
  }
}

async function testAppRestart(upstream: FakeUpstream): Promise<void> {
  upstream.state.failMode = true
  const home = join('/tmp', `resilience-app-restart-${Date.now()}`)
  const workspace = join(home, 'workspace')
  await mkdir(workspace, { recursive: true })
  const overrides: Partial<Config> = {
    toolTimeoutMs: 1_500,
    toolTimeoutOverrides: { web_fetch: 1_200, http_request: 400 },
    retryMaxAttempts: 1,
    retryBaseMs: 20,
    circuitFailureThreshold: 2,
    circuitCooldownMs: 3_000,
    idempotencyTtlMs: 60_000,
  }
  try {
    const beforeCreates = upstream.state.createCount
    const app1 = await startApp(testConfig(home, workspace, overrides), { allowHttp: true })
    let apiToken = ''
    try {
      const sessionToken = await claimAdmin(app1.base, 'resilience-restart-app-password')
      const minted = await fetch(`${app1.base}/api/tokens`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${sessionToken}` },
        body: JSON.stringify({ label: 'resilience-restart-token', role: 'admin', scopes: ['admin'] }),
      })
      assert.equal(minted.status, 201, 'persistent admin API token must be minted')
      apiToken = ((await minted.json()) as { token: string }).token
      const call = rpcClient(app1.base, apiToken)
      const body = JSON.stringify({ name: 'restart-alpha' })
      const first = await call(
        'http_request',
        { method: 'POST', url: `${upstream.base}/create`, body },
        { 'Idempotency-Key': 'app-restart-key-1' },
      )
      assert.equal(first.isError, false, `restart setup write failed: ${first.text}`)
      assert.equal((JSON.parse(String(first.json.body)) as { id: number }).id, beforeCreates + 1)
      assert.equal(upstream.state.createCount, beforeCreates + 1)
      const f1 = await call('web_fetch', { url: `${upstream.base}/fail` })
      assert.equal(f1.json.status, 503)
      const f2 = await call('web_fetch', { url: `${upstream.base}/fail` })
      assert.equal(f2.json.status, 503)
    } finally {
      await app1.close()
    }
    resetResilienceService(home)

    // Restart from the same AGENT_ENV_HOME: a new service loads resilience.json.
    const app2 = await startApp(testConfig(home, workspace, overrides), { allowHttp: true })
    try {
      const token = apiToken
      const call = rpcClient(app2.base, token)
      const stateRes = await fetch(`${app2.base}/api/mcp/resilience`, { headers: { Authorization: `Bearer ${token}` } })
      assert.equal(stateRes.status, 200)
      const state = (await stateRes.json()) as {
        persistent: boolean
        circuits: Array<{ dependency: string; state: string; opens: number }>
        idempotencyEntries: number
      }
      assert.equal(state.persistent, true)
      assert.ok(state.idempotencyEntries >= 1, 'GET /api/mcp/resilience must show persisted idempotency entries after restart')
      const webAfterRestart = state.circuits.find((entry) => entry.dependency === 'web')
      assert.equal(webAfterRestart?.state, 'open', 'GET /api/mcp/resilience must show the open circuit after restart')

      const replay = await call(
        'http_request',
        { method: 'POST', url: `${upstream.base}/create`, body: JSON.stringify({ name: 'restart-alpha' }) },
        { 'Idempotency-Key': 'app-restart-key-1' },
      )
      assert.equal(replay.isError, false, `replay after restart failed: ${replay.text}`)
      assert.equal((JSON.parse(String(replay.json.body)) as { id: number }).id, beforeCreates + 1)
      assert.equal(upstream.state.createCount, beforeCreates + 1, 'replay after restart must not create a second resource')

      const blocked = await call('web_fetch', { url: `${upstream.base}/ok` })
      assert.equal(blocked.isError, true)
      assert.equal(blocked.json.code, 'CIRCUIT_OPEN')

      await new Promise((resolve) => setTimeout(resolve, 3_050))
      upstream.state.failMode = false
      const probe = await call('web_fetch', { url: `${upstream.base}/ok` })
      assert.equal(probe.isError, false, `half-open probe after restart failed: ${probe.text}`)
      assert.equal(probe.json.status, 200)
      const stateRes2 = await fetch(`${app2.base}/api/mcp/resilience`, { headers: { Authorization: `Bearer ${token}` } })
      const state2 = (await stateRes2.json()) as { circuits: Array<{ dependency: string; state: string }> }
      assert.equal(state2.circuits.find((entry) => entry.dependency === 'web')?.state, 'closed')
    } finally {
      await app2.close()
    }
    console.log('PASS app restart: /api/mcp/resilience shows persisted circuit and idempotency after restart; replay does not duplicate')
  } finally {
    upstream.state.failMode = false
    resetResilienceService(home)
    await rm(home, { recursive: true, force: true })
  }
}

async function main(): Promise<void> {
  testSsrfHelper()
  const upstream = await startFakeUpstream()
  try {
    await testSsrfIntegration(upstream)
    await testDnsPinning(upstream)
    await testResponseCap(upstream)
    await testRestartAfterKill()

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
    await testAppRestart(upstream)
  } finally {
    await upstream.close()
  }
  console.log('ALL RESILIENCE TESTS PASSED')
}

await main()
