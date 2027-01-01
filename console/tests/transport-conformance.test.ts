/**
 * MCP Streamable HTTP transport conformance suite.
 *
 * Current specification: MCP 2026-07-28 (stateless Streamable HTTP: POST only,
 * no sessions, no GET stream, no Last-Event-ID resumption, no ping).
 * Backwards compatibility: legacy 2025-era handshake (`initialize`) creates an
 * in-memory session (Mcp-Session-Id) with cancellable requests, an SSE event
 * buffer for Last-Event-ID resumption and a standalone GET stream. Requests
 * without a session keep the old stateless fallback.
 *
 * Sections match the checklist in docs/transport-conformance.md:
 *   1. Origin validation
 *   2. MCP-Protocol-Version header and version negotiation
 *   3. Accept and Content-Type
 *   4. SSE events and Last-Event-ID / resumability
 *   5. Session management: Mcp-Session-Id, GET and DELETE
 *   6. Initialization, ping and notifications/cancelled
 *   7. Real MCP SDK client end to end
 *   8. Legacy cancellation really stops a slow tool
 *   9. Legacy stream resumption delivers missing events exactly once
 *   10. Legacy memory bounds, buffer expiry and hundreds of sessions
 *   11. Auth parity matrix on every HTTP path (R251 / T50)
 *   12. Readiness watchlist reflects the completed T52 audit (R261 / R254);
 *       12c SEP-3371 requirement watchlist parser/checker (R408 / T136)
 *   13. Request-header trust matrix: Host, X-Forwarded-*, Forwarded,
 *       X-Devin-*, Origin, User-Agent (R269 / T64), plus SEP-3609
 *       request-security rows (R280 / T73)
 *
 * Run from console/:
 *   npx tsx tests/transport-conformance.test.ts
 */
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { createHash, randomBytes } from 'node:crypto'
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import { createServer as createHttpServer, createServer as createLocalServer, request as httpRequest } from 'node:http'
import { connect as netConnect } from 'node:net'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { brotliCompressSync, deflateSync, gzipSync } from 'node:zlib'

import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client'
import { LATEST_PROTOCOL_VERSION, SUPPORTED_PROTOCOL_VERSIONS } from '@modelcontextprotocol/server'

import { config } from '../agent-env-mcp-server/src/config.js'
import type { Config } from '../agent-env-mcp-server/src/config.js'
import { MANUAL } from '../agent-env-mcp-server/src/manual.js'
import { SERVER_CARD_NAME } from '../agent-env-mcp-server/src/lib/server-identity.js'
import { LegacyEventBuffer } from '../src/server/legacy-mcp.js'
import type { LegacyMcpLimits } from '../src/server/legacy-mcp.js'
import { ModernBusPool } from '../src/server/modern-bus-pool.js'
import { reserveScopeElevation } from '../src/server/scope-elevations.js'
import { reserveSseTicket, SSE_TICKETS_PER_CALLER, SseStreamLimiter, SSE_STREAMS_PER_CALLER, SSE_STREAMS_MAX } from '../src/server/sse-tickets.js'
import { startBuiltServer } from './interop/harness.js'
import { buildConformanceSummary } from '../scripts/mcp-conformance-audit.mts'
import { checkConformanceWatchlist, loadConformanceWatchlist } from '../scripts/mcp-conformance-watchlist.mts'

const consoleRoot = join(dirname(fileURLToPath(import.meta.url)), '..')
const MODERN = '2026-07-28'
const LEGACY_WITH_HEADER = '2025-11-25'

function testConfig(home: string): Config {
  return {
    ...config,
    home,
    workspaceDir: consoleRoot,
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
    goldenRunsFile: join(home, 'golden', 'runs.jsonl'),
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
    mcpAllowedOrigins: ['https://allowed.example'],
    ssrfAllowLocal: true,
  }
}

type Json = Record<string, any>

interface SseEvent {
  event: string | null
  data: string | null
  id: string | null
}

function parseSse(text: string): SseEvent[] {
  const events: SseEvent[] = []
  for (const block of text.split(/\r?\n\r?\n/)) {
    if (!block.trim()) continue
    const event: SseEvent = { event: null, data: null, id: null }
    let hasField = false
    for (const line of block.split(/\r?\n/)) {
      if (line.startsWith('event:')) {
        event.event = line.slice(6).trim()
        hasField = true
      } else if (line.startsWith('data:')) {
        event.data = `${event.data ?? ''}${line.slice(5).trim()}`
        hasField = true
      } else if (line.startsWith('id:')) {
        event.id = line.slice(3).trim()
        hasField = true
      }
    }
    if (hasField) events.push(event)
  }
  return events
}

function rpcPayload(contentType: string, text: string): Json | null {
  if (!text.trim()) return null
  if (contentType.includes('text/event-stream')) {
    const events = parseSse(text).filter((event) => event.data)
    const last = events[events.length - 1]
    return last?.data ? (JSON.parse(last.data) as Json) : null
  }
  return JSON.parse(text) as Json
}

async function waitUntil(predicate: () => boolean, timeoutMs: number, label: string): Promise<number> {
  const started = Date.now()
  while (!predicate()) {
    if (Date.now() - started > timeoutMs) throw new Error(`timed out waiting for ${label}`)
    await new Promise((resolve) => setTimeout(resolve, 15))
  }
  return Date.now() - started
}

async function withTimeout<T>(promise: Promise<T>, timeoutMs: number, label: string): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | null = null
  try {
    return await Promise.race([
      promise,
      new Promise<T>((_resolve, reject) => {
        timer = setTimeout(() => reject(new Error(`timed out waiting for ${label}`)), timeoutMs)
      }),
    ])
  } finally {
    if (timer) clearTimeout(timer)
  }
}

async function main(): Promise<void> {
  const home = join('/tmp', `transport-conformance-${Date.now()}`)
  await mkdir(home, { recursive: true })
  const { createMcpAioApp } = await import('../server.js')
  const { app, requestLimits, stores, stopBackground } = await createMcpAioApp(testConfig(home), { disableScheduler: true })
  const server = app.listen(0, '127.0.0.1')
  await new Promise<void>((done) => server.once('listening', () => done()))
  const address = server.address()
  if (!address || typeof address !== 'object') throw new Error('the app did not bind a port')
  const listenPort = (address as { port: number }).port
  // R124: let a request without Host reach the app so the Host middleware can
  // answer 421 JSON instead of Node's parser-level 400 (HTTP/1.1).
  ;(server as unknown as { requireHostHeader: boolean }).requireHostHeader = false
  const base = `http://127.0.0.1:${listenPort}`

  // Local slow upstream for the cancellation and resumption checks. The test
  // config allows loopback targets (ssrfAllowLocal) only for this suite.
  let onSlowRequest: (() => void) | null = null
  let onSlowFinished: (() => void) | null = null
  let slowAborts = 0
  const slowServer = createLocalServer((req, res) => {
    const parsed = new URL(req.url ?? '/', 'http://127.0.0.1')
    const delay = Number(parsed.searchParams.get('ms') ?? '1000')
    onSlowRequest?.()
    onSlowRequest = null
    res.writeHead(200, { 'Content-Type': 'text/plain' })
    const timer = setTimeout(() => {
      res.end('slow-ok')
      onSlowFinished?.()
      onSlowFinished = null
    }, delay)
    res.on('close', () => {
      if (!res.writableEnded) {
        clearTimeout(timer)
        slowAborts += 1
      }
    })
  })
  slowServer.listen(0, '127.0.0.1')
  await new Promise<void>((done) => slowServer.once('listening', () => done()))
  const slowPort = (slowServer.address() as { port: number }).port
  const slowUrl = (ms: number): string => `http://127.0.0.1:${slowPort}/slow?ms=${ms}`

  try {
    const claim = await fetch(`${base}/api/auth/claim`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ passcode: 'transport-conformance-password' }),
    })
    assert.equal(claim.status, 201, 'auth claim must succeed')
    const { sessionToken } = (await claim.json()) as { sessionToken: string }
    const minted = await fetch(`${base}/api/tokens`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${sessionToken}` },
      body: JSON.stringify({
        label: 'transport-conformance',
        role: 'admin',
        scopes: ['mcp:call', 'mcp:write', 'admin', 'traces:read'],
      }),
    })
    const mintBody = (await minted.json()) as { token?: string; error?: string }
    assert.ok(mintBody.token, `token mint failed: ${mintBody.error ?? minted.status}`)
    const token = mintBody.token!

    const legacyList = { jsonrpc: '2.0', id: 10, method: 'tools/list', params: {} }
    const legacyInitialize = (protocolVersion: string) => ({
      jsonrpc: '2.0',
      id: 1,
      method: 'initialize',
      params: { protocolVersion, capabilities: {}, clientInfo: { name: 'transport-conformance', version: '1.0.0' } },
    })
    const modernMeta = {
      'io.modelcontextprotocol/protocolVersion': MODERN,
      'io.modelcontextprotocol/clientInfo': { name: 'transport-conformance', version: '1.0.0' },
      'io.modelcontextprotocol/clientCapabilities': {},
    }
    const modernBody = (method: string, options: { id?: number; params?: Json; meta?: Json } = {}): Json => ({
      jsonrpc: '2.0',
      id: options.id ?? 1,
      method,
      params: { ...(options.params ?? {}), _meta: { ...modernMeta, ...(options.meta ?? {}) } },
    })
    const modernHeaders = (
      method: string,
      extra: Record<string, string> = {},
      name?: string,
    ): Record<string, string> => ({
      'MCP-Protocol-Version': MODERN,
      'Mcp-Method': method,
      ...(name ? { 'Mcp-Name': name } : {}),
      ...extra,
    })

    interface PostOptions {
      headers?: Record<string, string>
      auth?: boolean
      path?: string
      bodyText?: string
      contentType?: string | null
    }
    async function post(body: unknown, options: PostOptions = {}) {
      const headers: Record<string, string> = {
        ...(options.contentType === null ? {} : { 'Content-Type': options.contentType ?? 'application/json' }),
        Accept: 'application/json, text/event-stream',
        ...(options.auth === false ? {} : { Authorization: `Bearer ${token}` }),
        ...(options.headers ?? {}),
      }
      const res = await fetch(`${base}${options.path ?? '/mcp?profile=gateway'}`, {
        method: 'POST',
        headers,
        body: options.bodyText ?? JSON.stringify(body),
      })
      const text = await res.text()
      const contentType = res.headers.get('content-type') ?? ''
      return { res, status: res.status, headers: res.headers, text, contentType, payload: rpcPayload(contentType, text) }
    }

    async function raw(method: string, options: { headers?: Record<string, string>; auth?: boolean } = {}) {
      const headers: Record<string, string> = {
        Accept: 'text/event-stream',
        ...(options.auth === false ? {} : { Authorization: `Bearer ${token}` }),
        ...(options.headers ?? {}),
      }
      const res = await fetch(`${base}/mcp?profile=gateway`, { method, headers })
      const text = await res.text()
      const contentType = res.headers.get('content-type') ?? ''
      return { res, status: res.status, headers: res.headers, text, contentType, payload: rpcPayload(contentType, text) }
    }

    // R124: fetch forbids overriding Host (and always sends one), so Host
    // validation tests use the raw HTTP client with setHost:false.
    interface RawHttpOptions {
      headers?: Record<string, string>
      body?: string
      omitHost?: boolean
    }
    async function rawHttp(method: string, path: string, options: RawHttpOptions = {}) {
      return await new Promise<{
        status: number
        headers: Record<string, string | string[] | undefined>
        text: string
        contentType: string
        json: Json | null
      }>((resolve, reject) => {
        const headers: Record<string, string> = { ...(options.headers ?? {}) }
        if (options.body !== undefined && !Object.keys(headers).some((key) => key.toLowerCase() === 'content-length')) {
          headers['Content-Length'] = String(Buffer.byteLength(options.body))
        }
        const req = httpRequest(
          {
            host: '127.0.0.1',
            port: listenPort,
            path,
            method,
            headers,
            setHost: options.omitHost ? false : undefined,
          },
          (res) => {
            const chunks: Buffer[] = []
            res.on('data', (chunk: Buffer) => chunks.push(chunk))
            res.on('end', () => {
              const text = Buffer.concat(chunks).toString('utf8')
              const contentType = String(res.headers['content-type'] ?? '')
              let json: Json | null = null
              if (contentType.includes('application/json')) {
                try {
                  json = JSON.parse(text) as Json
                } catch {
                  json = null
                }
              }
              resolve({ status: res.statusCode ?? 0, headers: res.headers, text, contentType, json })
            })
          },
        )
        req.on('error', reject)
        if (options.body !== undefined) req.write(options.body)
        req.end()
      })
    }

    const sessionHeaders = (sessionId: string): Record<string, string> => ({
      'MCP-Protocol-Version': LEGACY_WITH_HEADER,
      'Mcp-Session-Id': sessionId,
    })

    async function initLegacySession(profile: string): Promise<string> {
      const initialized = await post(legacyInitialize(LEGACY_WITH_HEADER), { path: `/mcp?profile=${profile}` })
      assert.equal(initialized.status, 200, `legacy initialize failed: ${initialized.text.slice(0, 200)}`)
      const sid = initialized.headers.get('mcp-session-id')
      assert.ok(sid && /^mcp_[a-f0-9]{32}$/.test(sid), 'legacy initialize must mint a server session id')
      return sid!
    }

    async function legacyStats(origin = base, authToken = token): Promise<Json> {
      const res = await fetch(`${origin}/api/mcp/sessions`, { headers: { Authorization: `Bearer ${authToken}` } })
      assert.equal(res.status, 200, 'sessions telemetry endpoint must answer 200')
      const body = (await res.json()) as { summary?: { legacyTransport?: Json } }
      assert.ok(body.summary?.legacyTransport, 'sessions summary must include legacyTransport stats')
      return body.summary!.legacyTransport as Json
    }

    // ---------------------------------------------------------------
    // 1. Origin validation (spec MUST, 2026-07-28 and 2025-11-25)
    // ---------------------------------------------------------------
    await section('1. Origin validation', async () => {
      const noOrigin = await post(legacyList, { headers: { 'MCP-Protocol-Version': LEGACY_WITH_HEADER } })
      assert.equal(noOrigin.status, 200, 'a request without Origin (non-browser client) must keep working')

      for (const origin of ['https://evil.example', 'http://evil.example', 'null', 'not-a-url', 'file:///tmp/x']) {
        const rejected = await post(legacyList, {
          headers: { 'MCP-Protocol-Version': LEGACY_WITH_HEADER, Origin: origin },
        })
        assert.equal(rejected.status, 403, `POST with Origin "${origin}" must be 403`)
        assert.equal(rejected.payload?.jsonrpc, '2.0')
        assert.equal(rejected.payload?.id, null, 'Origin rejection carries no request id')
      }

      const modernRejected = await post(modernBody('tools/list'), {
        headers: modernHeaders('tools/list', { Origin: 'https://evil.example' }),
      })
      assert.equal(modernRejected.status, 403, 'modern POST with a foreign Origin must be 403')

      const unauthenticated = await post(legacyList, {
        auth: false,
        headers: { 'MCP-Protocol-Version': LEGACY_WITH_HEADER, Origin: 'https://evil.example' },
      })
      assert.equal(unauthenticated.status, 403, 'Origin is validated before authentication')

      const getRejected = await raw('GET', { headers: { Origin: 'https://evil.example' } })
      assert.equal(getRejected.status, 403, 'GET with a foreign Origin must be 403, not 405')

      const selfOrigin = await post(legacyList, {
        headers: { 'MCP-Protocol-Version': LEGACY_WITH_HEADER, Origin: base },
      })
      assert.equal(selfOrigin.status, 200, 'the request own origin (the console UI) is allowed')

      const allowlisted = await post(modernBody('tools/list'), {
        headers: modernHeaders('tools/list', { Origin: 'https://allowed.example' }),
      })
      assert.equal(allowlisted.status, 200, 'AGENT_ENV_MCP_ALLOWED_ORIGINS entries are allowed')

      const publicOrigin = await post(modernBody('tools/list'), {
        headers: modernHeaders('tools/list', {
          Origin: 'https://your-server.example',
          'X-Forwarded-Proto': 'https',
          'X-Forwarded-Host': 'your-server.example',
        }),
      })
      assert.equal(publicOrigin.status, 200, 'the configured public origin (deployUrl / APP_URL) is allowed')

      const spoofedForwarded = await post(modernBody('tools/list'), {
        headers: modernHeaders('tools/list', {
          Origin: 'https://evil.example',
          'X-Forwarded-Proto': 'https',
          'X-Forwarded-Host': 'evil.example',
        }),
      })
      assert.equal(
        spoofedForwarded.status,
        403,
        'a client-supplied Host or X-Forwarded-Host cannot make its own origin allowed',
      )
    })

    // ---------------------------------------------------------------
    // 1b. Host validation and JSON Content-Type (R124 / SEP-3609)
    // ---------------------------------------------------------------
    await section('1b. Host validation and JSON Content-Type', async () => {
      const port = address.port
      const postWithHost = (host: string, extra: Record<string, string> = {}) =>
        rawHttp('POST', '/mcp?profile=gateway', {
          headers: {
            Host: host,
            'Content-Type': 'application/json',
            Accept: 'application/json, text/event-stream',
            Authorization: `Bearer ${token}`,
            'MCP-Protocol-Version': LEGACY_WITH_HEADER,
            ...extra,
          },
          body: JSON.stringify(legacyList),
        })

      // Good Host values: loopback (with port), a configured origin host and
      // the explicit allowlist from the environment.
      for (const host of [`127.0.0.1:${port}`, `localhost:${port}`, `[::1]:${port}`, 'allowed.example']) {
        const good = await postWithHost(host)
        assert.equal(good.status, 200, `Host ${host} must be allowed`)
      }
      const previousHosts = process.env.AGENT_ENV_HTTP_ALLOWED_HOSTS
      const previousPublic = process.env.AGENT_ENV_PUBLIC_URL
      try {
        process.env.AGENT_ENV_HTTP_ALLOWED_HOSTS = 'extra.example, other.example:8443'
        process.env.AGENT_ENV_PUBLIC_URL = 'https://public.example/console'
        for (const host of ['extra.example', 'other.example:8443', 'public.example']) {
          const good = await postWithHost(host)
          assert.equal(good.status, 200, `Host ${host} from configuration must be allowed`)
        }
      } finally {
        if (previousHosts === undefined) delete process.env.AGENT_ENV_HTTP_ALLOWED_HOSTS
        else process.env.AGENT_ENV_HTTP_ALLOWED_HOSTS = previousHosts
        if (previousPublic === undefined) delete process.env.AGENT_ENV_PUBLIC_URL
        else process.env.AGENT_ENV_PUBLIC_URL = previousPublic
      }

      // Bad Host values: foreign, prefix tricks and a DNS-rebinding host.
      for (const host of ['evil.example', 'localhost.evil.example', '127.0.0.1.evil.example', 'rebind.example:80']) {
        const bad = await postWithHost(host)
        assert.equal(bad.status, 421, `Host ${host} must be refused`)
        assert.equal(bad.json?.code, 'HOST_NOT_ALLOWED')
        assert.equal(bad.json?.error?.data?.code, 'HOST_NOT_ALLOWED')
        assert.match(String(bad.json?.error?.message ?? ''), /Host header is not allowed/)
        assert.ok(!bad.text.includes('127.0.0.1'), 'a Host refusal must not leak an internal address')
        assert.ok(!bad.text.includes('allowed.example'), 'a Host refusal must not list allowed hosts')
      }

      const spoofedHost = await postWithHost('evil.example', { 'X-Forwarded-Host': `localhost:${port}` })
      assert.equal(spoofedHost.status, 421, 'X-Forwarded-Host cannot make a foreign Host allowed')
      const reboundOrigin = await postWithHost('rebind.example', { Origin: 'http://rebind.example' })
      assert.equal(reboundOrigin.status, 421, 'a same-origin rebound request is refused by Host before Origin')
      const reboundGet = await rawHttp('GET', '/mcp?profile=gateway', {
        headers: {
          Host: 'rebind.example',
          Accept: 'text/event-stream',
          Authorization: `Bearer ${token}`,
        },
      })
      assert.equal(reboundGet.status, 421, 'a rebound GET (no Origin) is refused by Host')

      const missingHost = await rawHttp('POST', '/mcp?profile=gateway', {
        omitHost: true,
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json, text/event-stream',
          Authorization: `Bearer ${token}`,
          'MCP-Protocol-Version': LEGACY_WITH_HEADER,
        },
        body: JSON.stringify(legacyList),
      })
      assert.equal(missingHost.status, 421, 'a missing Host header must be refused')
      assert.equal(missingHost.json?.code, 'HOST_REQUIRED')

      // Content-Type: text/plain and a missing type on a POST with a body get
      // a JSON 415; application/json with parameters is accepted.
      const postWithContentType = (contentType: string | null, bodyText = JSON.stringify(legacyList)) =>
        rawHttp('POST', '/mcp?profile=gateway', {
          headers: {
            Host: `127.0.0.1:${port}`,
            Accept: 'application/json, text/event-stream',
            Authorization: `Bearer ${token}`,
            'MCP-Protocol-Version': LEGACY_WITH_HEADER,
            ...(contentType === null ? {} : { 'Content-Type': contentType }),
          },
          body: bodyText,
        })
      const textPlain = await postWithContentType('text/plain')
      assert.equal(textPlain.status, 415, 'POST text/plain must be 415')
      assert.equal(textPlain.json?.code, 'UNSUPPORTED_MEDIA_TYPE')
      assert.match(String(textPlain.json?.error ?? ''), /application\/json/)
      assert.ok(textPlain.contentType.includes('application/json'), '415 body is JSON')
      const missingType = await postWithContentType(null)
      assert.equal(missingType.status, 415, 'POST without Content-Type must be 415')
      assert.equal(missingType.json?.code, 'UNSUPPORTED_MEDIA_TYPE')
      const jsonWithCharset = await postWithContentType('application/json; charset=utf-8')
      assert.equal(jsonWithCharset.status, 200, 'application/json with charset=utf-8 is accepted')

      // GET, DELETE and empty POST keep their existing status with text/plain.
      const plainGet = await rawHttp('GET', '/mcp?profile=gateway', {
        headers: { Host: `127.0.0.1:${port}`, Accept: 'text/event-stream', Authorization: `Bearer ${token}`, 'Content-Type': 'text/plain' },
      })
      const baseGet = await rawHttp('GET', '/mcp?profile=gateway', {
        headers: { Host: `127.0.0.1:${port}`, Accept: 'text/event-stream', Authorization: `Bearer ${token}` },
      })
      assert.equal(plainGet.status, baseGet.status, 'GET with text/plain is unchanged')
      assert.notEqual(plainGet.status, 415)
      const plainDelete = await rawHttp('DELETE', '/mcp?profile=gateway', {
        headers: { Host: `127.0.0.1:${port}`, Authorization: `Bearer ${token}`, 'Content-Type': 'text/plain' },
      })
      const baseDelete = await rawHttp('DELETE', '/mcp?profile=gateway', {
        headers: { Host: `127.0.0.1:${port}`, Authorization: `Bearer ${token}` },
      })
      assert.equal(plainDelete.status, baseDelete.status, 'DELETE with text/plain is unchanged')
      assert.notEqual(plainDelete.status, 415)
      const emptyPlain = await rawHttp('POST', '/mcp?profile=gateway', {
        headers: {
          Host: `127.0.0.1:${port}`,
          Accept: 'application/json, text/event-stream',
          Authorization: `Bearer ${token}`,
          'Content-Type': 'text/plain',
          'Content-Length': '0',
        },
      })
      const emptyBase = await rawHttp('POST', '/mcp?profile=gateway', {
        headers: {
          Host: `127.0.0.1:${port}`,
          Accept: 'application/json, text/event-stream',
          Authorization: `Bearer ${token}`,
          'Content-Length': '0',
        },
      })
      assert.equal(emptyPlain.status, emptyBase.status, 'empty POST with text/plain is unchanged')

      // R479 (SEP-3609): the Host header is also valid when it is the IP literal
      // the request arrived on (loopback or private network), and Origin is
      // checked narrowly as one serialized origin.
      for (const host of [`127.0.0.1:${port}`, `localhost:${port}`, `[::1]:${port}`, `[::ffff:127.0.0.1]:${port}`]) {
        const good = await postWithHost(host)
        assert.equal(good.status, 200, `R479: arrival address Host ${host} must be allowed`)
      }
      const originOfPost = (origin: string) =>
        rawHttp('POST', '/mcp?profile=gateway', {
          headers: {
            Host: `127.0.0.1:${port}`,
            Origin: origin,
            'Content-Type': 'application/json',
            Accept: 'application/json, text/event-stream',
            Authorization: `Bearer ${token}`,
            'MCP-Protocol-Version': LEGACY_WITH_HEADER,
          },
          body: JSON.stringify(legacyList),
        })
      const loopbackOrigin = `http://127.0.0.1:${port}`
      const narrowOrigins = [
        [loopbackOrigin, 200],
        ['https://allowed.example', 200],
        ['http://127.0.0.1:9999', 403],
        ['https://127.0.0.1', 403],
        [`http://127.0.0.1:${port}/path`, 403],
        [`http://127.0.0.1:${port}/?q=1`, 403],
        [`${loopbackOrigin},https://allowed.example`, 403],
      ] as Array<[string, number]>
      for (const [origin, expected] of narrowOrigins) {
        const res = await originOfPost(origin)
        assert.equal(res.status, expected, `R479: Origin ${JSON.stringify(origin)} must answer ${expected}`)
        if (expected === 403) {
          assert.equal(res.json?.code, 'ORIGIN_NOT_ALLOWED', `R479: Origin ${JSON.stringify(origin)} uses one refusal code`)
        }
      }
    })

    // ---------------------------------------------------------------
    // 2. MCP-Protocol-Version header and version negotiation
    // ---------------------------------------------------------------
    await section('2. MCP-Protocol-Version and version negotiation', async () => {
      // Legacy fingerprint: initialize echoes every protocol version the SDK supports.
      for (const version of SUPPORTED_PROTOCOL_VERSIONS) {
        const negotiated = await post(legacyInitialize(version))
        assert.equal(negotiated.status, 200, `initialize ${version} must answer 200`)
        assert.equal(negotiated.payload?.result?.protocolVersion, version, `initialize must echo ${version}`)
        assert.equal(negotiated.payload?.result?.serverInfo?.name, 'io.github.LukaszZAtos/agent-env')
      }
      const unknown = await post(legacyInitialize('1999-01-01'))
      assert.equal(unknown.status, 200, 'an unknown initialize version still negotiates')
      assert.equal(
        unknown.payload?.result?.protocolVersion,
        LATEST_PROTOCOL_VERSION,
        'an unknown version gets the server latest supported version',
      )
      assert.ok(
        SUPPORTED_PROTOCOL_VERSIONS.includes(unknown.payload?.result?.protocolVersion),
        'the negotiated version is one the server supports',
      )

      const legacyWithHeader = await post(legacyList, { headers: { 'MCP-Protocol-Version': LEGACY_WITH_HEADER } })
      assert.equal(legacyWithHeader.status, 200, 'legacy request with a valid MCP-Protocol-Version is accepted')
      const legacyNoHeader = await post(legacyList)
      assert.equal(legacyNoHeader.status, 200, 'legacy request without the header defaults to 2025-03-26')
      const legacyInvalid = await post(legacyList, { headers: { 'MCP-Protocol-Version': '1999-01-01' } })
      assert.equal(legacyInvalid.status, 400, 'legacy request with an unsupported version is 400')

      // Modern 2026-07-28: header is required and must equal the body envelope.
      const modernOk = await post(modernBody('tools/list'), { headers: modernHeaders('tools/list') })
      assert.equal(modernOk.status, 200, 'modern tools/list succeeds')
      assert.equal(modernOk.contentType.split(';')[0], 'application/json')
      assert.equal(modernOk.payload?.result?.resultType, 'complete', '2026-07-28 results carry resultType')
      assert.equal(
        modernOk.payload?.result?._meta?.['io.modelcontextprotocol/serverInfo']?.name,
        'io.github.LukaszZAtos/agent-env',
        '2026-07-28 results carry serverInfo in _meta',
      )

      const missingHeader = await post(modernBody('tools/list'), { headers: { 'Mcp-Method': 'tools/list' } })
      assert.equal(missingHeader.status, 400, 'modern request without MCP-Protocol-Version is 400')
      assert.equal(missingHeader.payload?.error?.code, -32020, 'missing header is HeaderMismatch -32020')

      const mismatch = await post(modernBody('tools/list'), {
        headers: { 'MCP-Protocol-Version': LEGACY_WITH_HEADER, 'Mcp-Method': 'tools/list' },
      })
      assert.equal(mismatch.status, 400, 'header/body version mismatch is 400')
      assert.equal(mismatch.payload?.error?.code, -32020)

      const unsupported = await post(
        modernBody('tools/list', { meta: { 'io.modelcontextprotocol/protocolVersion': '2025-01-01' } }),
        { headers: { 'MCP-Protocol-Version': '2025-01-01', 'Mcp-Method': 'tools/list' } },
      )
      assert.equal(unsupported.status, 400, 'unsupported modern version is 400')
      assert.equal(unsupported.payload?.error?.code, -32022, 'unsupported version is -32022')
      assert.ok(
        Array.isArray(unsupported.payload?.error?.data?.supported) &&
          unsupported.payload.error.data.supported.includes(MODERN),
        'the error lists the supported modern versions',
      )

      const wrongMethod = await post(modernBody('tools/list'), { headers: modernHeaders('tools/call') })
      assert.equal(wrongMethod.status, 400, 'Mcp-Method must match the body method')
      assert.equal(wrongMethod.payload?.error?.code, -32020)

      const missingName = await post(modernBody('tools/call', { params: { name: 'memory_list', arguments: {} } }), {
        headers: modernHeaders('tools/call'),
      })
      assert.equal(missingName.status, 400, 'tools/call requires Mcp-Name')
      assert.equal(missingName.payload?.error?.code, -32020)

      const discover = await post(modernBody('server/discover'), { headers: modernHeaders('server/discover') })
      assert.equal(discover.status, 200, 'server/discover answers 200')
      assert.ok(
        Array.isArray(discover.payload?.result?.supportedVersions) &&
          discover.payload.result.supportedVersions.includes(MODERN),
        'server/discover lists 2026-07-28',
      )

      // R128: resources/read carries source-based cache hints and serverInfo
      // in the modern era; static manual is public, dynamic content is private
      // and uncached, and legacy stays unchanged.
      const manualModern = await post(
        modernBody('resources/read', { params: { uri: 'agentenv://manual' } }),
        { headers: modernHeaders('resources/read', {}, 'agentenv://manual') },
      )
      assert.equal(manualModern.status, 200, `modern resources/read manual: ${manualModern.text}`)
      assert.equal(manualModern.payload?.result?.resultType, 'complete')
      assert.equal(manualModern.payload?.result?.ttlMs, 30_000, 'static manual gets a 30 s TTL')
      assert.equal(manualModern.payload?.result?.cacheScope, 'public', 'manual is static public content')
      assert.equal(
        manualModern.payload?.result?.contents?.[0]?.text,
        MANUAL,
        'the public manual is byte-for-byte the static constant with no user data',
      )
      assert.equal(
        manualModern.payload?.result?._meta?.['io.modelcontextprotocol/serverInfo']?.name,
        SERVER_CARD_NAME,
        'resources/read carries serverInfo.name from server-identity.ts',
      )
      assert.equal(
        manualModern.payload?.result?._meta?.['io.modelcontextprotocol/serverInfo']?.version,
        config.version,
        'resources/read carries the product version from server-identity.ts',
      )

      const legacyManual = await post({
        jsonrpc: '2.0',
        id: 13,
        method: 'resources/read',
        params: { uri: 'agentenv://manual' },
      })
      assert.equal(legacyManual.status, 200, 'legacy resources/read succeeds')
      assert.equal(legacyManual.payload?.result?.ttlMs, undefined, 'legacy resources/read has no ttlMs')
      assert.equal(legacyManual.payload?.result?.cacheScope, undefined, 'legacy resources/read has no cacheScope')
      assert.equal(
        legacyManual.payload?.result?._meta?.['io.modelcontextprotocol/serverInfo'],
        undefined,
        'legacy resources/read does not gain serverInfo',
      )

      const callModern = await post(modernBody('tools/call', { params: { name: 'memory_list', arguments: {} } }), {
        headers: modernHeaders('tools/call', {}, 'memory_list'),
        path: '/mcp?profile=full',
      })
      assert.equal(callModern.status, 200, `modern tools/call: ${callModern.text}`)
      const callServerInfo = callModern.payload?.result?._meta?.['io.modelcontextprotocol/serverInfo']
      assert.equal(
        callServerInfo?.name,
        SERVER_CARD_NAME,
        'modern tool results carry serverInfo.name in _meta',
      )
      assert.equal(callServerInfo?.version, config.version, 'modern tool results carry serverInfo.version')

      const callLegacy = await post(
        {
          jsonrpc: '2.0',
          id: 12,
          method: 'tools/call',
          params: { name: 'memory_list', arguments: {} },
        },
        { path: '/mcp?profile=full' },
      )
      assert.equal(callLegacy.status, 200, 'legacy tools/call succeeds')
      assert.equal(
        callLegacy.payload?.result?._meta?.['io.modelcontextprotocol/serverInfo'],
        undefined,
        'legacy tool results keep their _meta without serverInfo',
      )

      const unknownMethod = await post(modernBody('ping'), { headers: modernHeaders('ping') })
      assert.equal(unknownMethod.status, 404, 'unknown modern RPC method is 404')
      assert.equal(unknownMethod.payload?.error?.code, -32601, 'unknown method error is -32601')
    })

    // ---------------------------------------------------------------
    // 3. Accept and Content-Type
    // ---------------------------------------------------------------
    await section('3. Accept and Content-Type', async () => {
      const missingAccept = await fetch(`${base}/mcp?profile=gateway`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify(legacyList),
      })
      assert.equal(missingAccept.status, 406, 'legacy POST without Accept is 406')
      const jsonOnly = await fetch(`${base}/mcp?profile=gateway`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
          Authorization: `Bearer ${token}`,
          'MCP-Protocol-Version': LEGACY_WITH_HEADER,
        },
        body: JSON.stringify(legacyList),
      })
      assert.equal(jsonOnly.status, 406, 'legacy POST with application/json only is 406')

      const both = await post(legacyList, { headers: { 'MCP-Protocol-Version': LEGACY_WITH_HEADER } })
      assert.equal(both.status, 200)
      assert.ok(both.contentType.includes('text/event-stream'), 'legacy POST answers with SSE')

      const wrongType = await post(legacyList, {
        contentType: 'text/plain',
        headers: { 'MCP-Protocol-Version': LEGACY_WITH_HEADER },
      })
      assert.equal(wrongType.status, 415, 'POST with non-JSON Content-Type is 415')
      const noType = await post(legacyList, {
        contentType: null,
        headers: { 'MCP-Protocol-Version': LEGACY_WITH_HEADER },
      })
      assert.equal(noType.status, 415, 'POST without Content-Type is 415')

      // Modern 2026-07-28 puts the Accept requirement on the client and lets
      // the server answer with JSON; the endpoint stays tolerant of a missing
      // Accept there, which keeps older modern probes working.
      const modernNoAccept = await fetch(`${base}/mcp?profile=gateway`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
          'MCP-Protocol-Version': MODERN,
          'Mcp-Method': 'tools/list',
        },
        body: JSON.stringify(modernBody('tools/list')),
      })
      assert.equal(modernNoAccept.status, 200, 'modern request without Accept is served as JSON')
      assert.ok((modernNoAccept.headers.get('content-type') ?? '').includes('application/json'))
      await modernNoAccept.text()
    })

    // ---------------------------------------------------------------
    // 4. SSE events and Last-Event-ID / resumability
    // ---------------------------------------------------------------
    await section('4. SSE events, Last-Event-ID and resumability', async () => {
      const sse = await post(legacyList, { headers: { 'MCP-Protocol-Version': LEGACY_WITH_HEADER } })
      assert.equal(sse.status, 200)
      assert.equal(sse.headers.get('cache-control'), 'no-cache, no-transform')
      assert.equal(sse.headers.get('x-accel-buffering'), 'no', 'SSE response disables proxy buffering')
      const events = parseSse(sse.text)
      assert.ok(events.length >= 1, 'SSE response has at least one event')
      assert.equal(events[events.length - 1]?.event, 'message')
      const final = JSON.parse(events[events.length - 1]!.data!) as Json
      assert.equal(final.jsonrpc, '2.0')
      assert.equal(final.id, 10)
      assert.ok(Array.isArray(final.result?.tools))
      // Deliberate omission: no event store, so no event id and no priming event.
      assert.ok(events.every((event) => event.id === null), 'stateless responses carry no SSE event id')

      // No standalone stream: GET is 405 for both eras, also with Last-Event-ID.
      const getSse = await raw('GET')
      assert.equal(getSse.status, 405, 'GET without a stream capability is 405')
      assert.equal(getSse.payload?.error?.code, -32000)
      const resumeAttempt = await raw('GET', { headers: { 'Last-Event-ID': '1', 'MCP-Protocol-Version': LEGACY_WITH_HEADER } })
      assert.equal(resumeAttempt.status, 405, 'Last-Event-ID resume attempt gets 405: streams are not resumable')
      const modernResume = await post(modernBody('tools/list'), {
        headers: modernHeaders('tools/list', { 'Last-Event-ID': '1' }),
      })
      assert.equal(modernResume.status, 200, 'Last-Event-ID on a POST is ignored; request is served normally')
    })

    // ---------------------------------------------------------------
    // 5. Session management: Mcp-Session-Id, GET, DELETE
    // ---------------------------------------------------------------
    await section('5. Session management (Mcp-Session-Id, GET, DELETE)', async () => {
      const initialized = await post(legacyInitialize(LEGACY_WITH_HEADER))
      assert.equal(initialized.status, 200)
      const sid = initialized.headers.get('mcp-session-id')
      assert.ok(sid && /^mcp_[a-f0-9]{32}$/.test(sid), 'legacy initialize mints Mcp-Session-Id')
      assert.equal(initialized.headers.get('x-mcp-session-id'), sid, 'telemetry label matches the session id')

      const withSession = await post(legacyList, { headers: sessionHeaders(sid!) })
      assert.equal(withSession.status, 200, 'a request with the server-issued session id is served')
      assert.equal(withSession.headers.get('mcp-session-id'), sid, 'the session id is echoed on later responses')
      assert.equal(withSession.headers.get('x-mcp-session-id'), sid)
      const sessionEvents = parseSse(withSession.text)
      assert.ok(sessionEvents.every((event) => event.id !== null), 'session SSE events carry event ids')

      const standalone = await fetch(`${base}/mcp?profile=gateway`, {
        method: 'GET',
        headers: { Accept: 'text/event-stream', Authorization: `Bearer ${token}`, ...sessionHeaders(sid!) },
      })
      assert.equal(standalone.status, 200, 'legacy session offers a standalone GET SSE stream')
      assert.ok((standalone.headers.get('content-type') ?? '').includes('text/event-stream'))
      await standalone.body?.cancel().catch(() => undefined)

      const withUnknownClientId = await post(legacyList, {
        headers: { 'MCP-Protocol-Version': LEGACY_WITH_HEADER, 'Mcp-Session-Id': 'client-session-123' },
      })
      assert.equal(withUnknownClientId.status, 200, 'a client-chosen legacy session label is still ignored')
      assert.equal(withUnknownClientId.headers.get('mcp-session-id'), null, 'the unsolicited label is not echoed')

      const invalidSession = await post(legacyList, {
        headers: { 'MCP-Protocol-Version': LEGACY_WITH_HEADER, 'Mcp-Session-Id': 'bad session id!' },
      })
      assert.equal(invalidSession.status, 200, 'an invalid session label does not break the request')
      assert.equal(invalidSession.headers.get('mcp-session-id'), null)
      assert.equal(
        invalidSession.headers.get('x-mcp-session-warning'),
        'invalid-session-id-replaced',
        'the telemetry label is sanitized and the replacement is reported',
      )

      const modernWithSession = await post(modernBody('tools/list'), {
        headers: modernHeaders('tools/list', { 'Mcp-Session-Id': 'client-session-456' }),
      })
      assert.equal(modernWithSession.status, 200, '2026-07-28: Mcp-Session-Id is ignored')
      assert.equal(modernWithSession.headers.get('mcp-session-id'), null, '2026-07-28: no session id is minted or echoed')

      const legacyDeleteUnknown = await raw('DELETE', {
        headers: { 'MCP-Protocol-Version': LEGACY_WITH_HEADER, 'Mcp-Session-Id': 'client-session-123' },
      })
      assert.equal(legacyDeleteUnknown.status, 405, 'DELETE with a client-chosen unknown label stays 405')
      assert.equal(legacyDeleteUnknown.payload?.error?.code, -32000)

      // R505: a session owned by another caller, or used with another profile,
      // answers like an unknown id so the endpoint cannot probe session ids.
      const otherMinted = await fetch(`${base}/api/tokens`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${sessionToken}` },
        body: JSON.stringify({ label: 'transport-conformance-other', role: 'admin', scopes: ['mcp:call'] }),
      })
      const otherToken = ((await otherMinted.json()) as { token?: string }).token
      assert.ok(otherToken, 'second caller token must be minted')
      for (const probe of [
        { label: 'foreign caller', token: otherToken!, path: '/mcp?profile=gateway' },
        { label: 'other profile', token, path: '/mcp?profile=full' },
      ]) {
        const probeResponse: globalThis.Response = await fetch(`${base}${probe.path}`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Accept: 'application/json, text/event-stream',
            Authorization: `Bearer ${probe.token}`,
            ...sessionHeaders(sid!),
          },
          body: JSON.stringify(legacyList),
        })
        assert.equal(probeResponse.status, 404, `${probe.label}: refused like an unknown session`)
        const refusedText = await probeResponse.text()
        const refusedBody = JSON.parse(refusedText) as { error?: { code?: number; data?: Json } }
        assert.equal(refusedBody.error?.code, -32001, `${probe.label}: JSON-RPC -32001`)
        assert.equal(refusedBody.error?.data?.code, 'SESSION_EXPIRED', `${probe.label}: SESSION_EXPIRED`)
        assert.equal(refusedBody.error?.data?.recovery, 'initialize', `${probe.label}: recovery initialize`)
        assert.ok(!/forbidden|another caller|profile/i.test(refusedText), `${probe.label}: detail is not revealed`)
      }

      const deleteOwn = await fetch(`${base}/mcp?profile=gateway`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${token}`, ...sessionHeaders(sid!) },
      })
      assert.equal(deleteOwn.status, 200, 'DELETE terminates a live legacy session')
      await deleteOwn.text()
      const stale = await post(legacyList, { headers: sessionHeaders(sid!) })
      assert.equal(stale.status, 404, 'a server-minted session id after DELETE is 404')
      assert.equal(stale.payload?.error?.code, -32001)

      const modernDelete = await raw('DELETE')
      assert.equal(modernDelete.status, 405, '2026-07-28: DELETE to the MCP endpoint is 405')
      assert.equal(modernDelete.headers.get('mcp-session-id'), null)

      // Round 43 stateless readiness: a normal modern tool call needs no
      // Mcp-Session-Id header, and an arbitrary session header changes nothing.
      const noSessionCall = await post(
        modernBody('tools/call', { params: { name: 'memory_list', arguments: {} } }),
        { headers: modernHeaders('tools/call', {}, 'memory_list'), path: '/mcp?profile=full' },
      )
      assert.equal(noSessionCall.status, 200, `modern tools/call without Mcp-Session-Id must work: ${noSessionCall.text.slice(0, 200)}`)
      assert.equal(noSessionCall.payload?.result?.isError, undefined, 'normal tool call must succeed without a session')
      assert.ok(Array.isArray(noSessionCall.payload?.result?.content), 'tool call result content must be present')
      assert.equal(noSessionCall.headers.get('mcp-session-id'), null, 'no session id is minted or echoed on a stateless call')
      const ignoredSessionCall = await post(
        modernBody('tools/call', { params: { name: 'memory_list', arguments: {} } }),
        {
          headers: modernHeaders('tools/call', { 'Mcp-Session-Id': 'client-session-readiness' }, 'memory_list'),
          path: '/mcp?profile=full',
        },
      )
      assert.equal(ignoredSessionCall.status, 200, 'an arbitrary Mcp-Session-Id must not affect a modern tool call')
      assert.equal(ignoredSessionCall.headers.get('mcp-session-id'), null, 'the arbitrary session id is not echoed')
      assert.deepEqual(
        ignoredSessionCall.payload?.result?.content,
        noSessionCall.payload?.result?.content,
        'the same normal tool call returns the same payload with or without Mcp-Session-Id',
      )

      // GET on the MCP endpoint stays 405 for a stateless caller; the public
      // health route stays 200 and is not the MCP stream.
      const modernGet = await fetch(`${base}/mcp?profile=gateway`, {
        method: 'GET',
        headers: {
          Accept: 'text/event-stream',
          Authorization: `Bearer ${token}`,
          'MCP-Protocol-Version': MODERN,
        },
      })
      assert.equal(modernGet.status, 405, 'GET /mcp without a legacy stream capability must answer 405')
      await modernGet.body?.cancel().catch(() => undefined)
      const health = await fetch(`${base}/api/health`)
      assert.equal(health.status, 200, 'the separate health route stays 200')
      const healthBody = (await health.json()) as { ok?: boolean }
      assert.equal(healthBody.ok, true, 'health route reports ok')
    })

    // ---------------------------------------------------------------
    // 6. Initialization, ping and notifications/cancelled
    // ---------------------------------------------------------------
    await section('6. Initialization, ping and notifications/cancelled', async () => {
      const initialize = await post(legacyInitialize(LEGACY_WITH_HEADER))
      assert.equal(initialize.status, 200)
      assert.equal(initialize.payload?.jsonrpc, '2.0')
      assert.equal(initialize.payload?.id, 1)
      assert.equal(initialize.payload?.result?.protocolVersion, LEGACY_WITH_HEADER)
      assert.equal(initialize.payload?.result?.serverInfo?.name, 'io.github.LukaszZAtos/agent-env')
      assert.ok(initialize.payload?.result?.capabilities?.tools, 'initialize advertises tools capability')

      const initializedNote = await post(
        { jsonrpc: '2.0', method: 'notifications/initialized' },
        { headers: { 'MCP-Protocol-Version': LEGACY_WITH_HEADER } },
      )
      assert.equal(initializedNote.status, 202, 'notifications/initialized is accepted with 202')
      assert.equal(initializedNote.text, '', '202 notification response has no body')

      const ping = await post(
        { jsonrpc: '2.0', id: 20, method: 'ping', params: {} },
        { headers: { 'MCP-Protocol-Version': LEGACY_WITH_HEADER } },
      )
      assert.equal(ping.status, 200, 'legacy ping answers 200')
      assert.deepEqual(ping.payload?.result, {}, 'legacy ping returns an empty object')

      const cancelled = await post(
        {
          jsonrpc: '2.0',
          method: 'notifications/cancelled',
          params: { requestId: 20, reason: 'conformance check' },
        },
        { headers: { 'MCP-Protocol-Version': LEGACY_WITH_HEADER } },
      )
      assert.equal(cancelled.status, 202, 'notifications/cancelled is accepted with 202')
      assert.equal(cancelled.text, '', '202 cancelled response has no body')
    })

    // ---------------------------------------------------------------
    // 7. Real MCP SDK client end to end
    // ---------------------------------------------------------------
    await section('7. Real MCP SDK client end to end', async () => {
      const transport = new StreamableHTTPClientTransport(new URL(`${base}/mcp?profile=gateway`), {
        requestInit: { headers: { Authorization: `Bearer ${token}` } },
      })
      const client = new Client({ name: 'transport-conformance-client', version: '1.0.0' })
      try {
        await client.connect(transport)
        assert.equal(client.getServerVersion()?.name, 'io.github.LukaszZAtos/agent-env', 'the SDK client sees the server identity')
        const listed = await client.listTools()
        assert.equal(listed.tools.length, 5, 'gateway profile lists four meta-tools and submit_feedback')
      } finally {
        await client.close().catch(() => undefined)
        await transport.close().catch(() => undefined)
      }
    })

    // ---------------------------------------------------------------
    // 8. Legacy cancellation really stops a slow tool
    // ---------------------------------------------------------------
    await section('8. Legacy cancellation stops a slow tool', async () => {
      const sid = await initLegacySession('research')
      let startedResolve!: () => void
      const started = new Promise<void>((resolve) => {
        startedResolve = resolve
      })
      onSlowRequest = () => startedResolve()
      const abortsBefore = slowAborts
      const callFetch = fetch(`${base}/mcp?profile=research`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json, text/event-stream',
          Authorization: `Bearer ${token}`,
          ...sessionHeaders(sid),
        },
        body: JSON.stringify({
          jsonrpc: '2.0',
          id: 501,
          method: 'tools/call',
          params: { name: 'web_fetch', arguments: { url: slowUrl(5000) } },
        }),
      })
      await withTimeout(started, 3000, 'slow tool to start')
      const cancelStartedAt = Date.now()
      const cancelled = await fetch(`${base}/mcp?profile=research`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json, text/event-stream',
          Authorization: `Bearer ${token}`,
          ...sessionHeaders(sid),
        },
        body: JSON.stringify({
          jsonrpc: '2.0',
          method: 'notifications/cancelled',
          params: { requestId: 501, reason: 'conformance cancellation test' },
        }),
      })
      const cancelledText = await cancelled.text()
      assert.equal(cancelled.status, 202, 'notifications/cancelled is accepted with 202')
      assert.equal(cancelledText, '', 'cancelled notification response has no body')
      await waitUntil(() => slowAborts > abortsBefore, 1500, 'the slow upstream request to be aborted')
      const abortLatencyMs = Date.now() - cancelStartedAt
      assert.ok(abortLatencyMs < 1500, `cancellation must stop the 5 s tool quickly (took ${abortLatencyMs} ms)`)

      const callResponse = await withTimeout(callFetch, 1500, 'the cancelled POST response stream to close')
      assert.equal(callResponse.status, 200)
      const callText = await withTimeout(callResponse.text(), 1500, 'the cancelled POST body to finish')
      const callMessages = parseSse(callText)
        .filter((event) => event.data && event.data.trim())
        .map((event) => JSON.parse(event.data!) as Json)
      assert.equal(
        callMessages.some((message) => message.id === 501),
        false,
        'a cancelled request MUST NOT receive a JSON-RPC result (2025-11-25 Cancellation)',
      )
      await new Promise((resolve) => setTimeout(resolve, 30))
      const afterCancel = await legacyStats()
      assert.equal(afterCancel.inFlight, 0, 'the in-flight table is cleaned after cancellation')

      const unknownCancel = await post(
        {
          jsonrpc: '2.0',
          method: 'notifications/cancelled',
          params: { requestId: 987654, reason: 'unknown request id' },
        },
        { path: '/mcp?profile=research', headers: sessionHeaders(sid) },
      )
      assert.equal(unknownCancel.status, 202, 'cancelling an unknown id is accepted with 202')
      assert.equal(unknownCancel.text, '', 'unknown cancellation has no body')
      const ping = await post(
        { jsonrpc: '2.0', id: 21, method: 'ping', params: {} },
        { path: '/mcp?profile=research', headers: sessionHeaders(sid) },
      )
      assert.equal(ping.status, 200, 'the session still works after an unknown cancellation')
      assert.deepEqual(ping.payload?.result, {}, 'ping still returns an empty object')
    })

    // ---------------------------------------------------------------
    // 9. Legacy stream resumption delivers missing events exactly once
    // ---------------------------------------------------------------
    await section('9. Legacy stream resumption (Last-Event-ID)', async () => {
      const sid = await initLegacySession('research')
      let finishedResolve!: () => void
      const finished = new Promise<void>((resolve) => {
        finishedResolve = resolve
      })
      onSlowFinished = () => finishedResolve()
      const clientAbort = new AbortController()
      const slowCall = await fetch(`${base}/mcp?profile=research`, {
        method: 'POST',
        signal: clientAbort.signal,
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json, text/event-stream',
          Authorization: `Bearer ${token}`,
          ...sessionHeaders(sid),
        },
        body: JSON.stringify({
          jsonrpc: '2.0',
          id: 601,
          method: 'tools/call',
          params: { name: 'web_fetch', arguments: { url: slowUrl(500) } },
        }),
      })
      assert.equal(slowCall.status, 200)
      const reader = slowCall.body!.getReader()
      const decoder = new TextDecoder()
      let seen = ''
      let primingId: string | null = null
      while (primingId === null) {
        const { done, value } = await reader.read()
        if (done) break
        seen += decoder.decode(value, { stream: true })
        const match = seen.match(/^id:\s*(\S+)/m)
        if (match) primingId = match[1]!
      }
      assert.ok(primingId, 'session SSE response starts with a priming event carrying an event id')
      clientAbort.abort()
      await reader.cancel().catch(() => undefined)
      await withTimeout(finished, 3000, 'the slow tool to finish in the background')
      await new Promise((resolve) => setTimeout(resolve, 80))

      const resume = await fetch(`${base}/mcp?profile=research`, {
        method: 'GET',
        headers: {
          Accept: 'text/event-stream',
          Authorization: `Bearer ${token}`,
          ...sessionHeaders(sid),
          'Last-Event-ID': primingId!,
        },
      })
      assert.equal(resume.status, 200, 'resuming with Last-Event-ID answers 200 SSE')
      const resumeText = await withTimeout(resume.text(), 3000, 'the replay stream to finish')
      const resumedEvents = parseSse(resumeText).filter((event) => event.data && event.data.trim())
      const resumedMessages = resumedEvents.map((event) => JSON.parse(event.data!) as Json)
      const matching = resumedMessages.filter((message) => message.id === 601)
      assert.equal(matching.length, 1, 'the missing result is delivered exactly once')
      assert.ok(matching[0].result || matching[0].error, 'the replayed message is the tool result')
      assert.ok(
        resumedEvents.every((event) => event.id !== null && event.id !== primingId),
        'replayed events carry their own ids and do not repeat the priming event',
      )
      const lastResultEventId = resumedEvents[resumedEvents.length - 1]!.id!

      const afterResult = await fetch(`${base}/mcp?profile=research`, {
        method: 'GET',
        headers: {
          Accept: 'text/event-stream',
          Authorization: `Bearer ${token}`,
          ...sessionHeaders(sid),
          'Last-Event-ID': lastResultEventId,
        },
      })
      assert.equal(afterResult.status, 200)
      const afterEvents = parseSse(await withTimeout(afterResult.text(), 2000, 'the second replay to finish')).filter(
        (event) => event.data && event.data.trim(),
      )
      assert.equal(afterEvents.length, 0, 'resuming after the last event replays nothing twice')

      const unknownResume = await fetch(`${base}/mcp?profile=research`, {
        method: 'GET',
        headers: {
          Accept: 'text/event-stream',
          Authorization: `Bearer ${token}`,
          ...sessionHeaders(sid),
          'Last-Event-ID': 'mcp_unknown_event',
        },
      })
      assert.equal(unknownResume.status, 400, 'an unknown Last-Event-ID gives a clean 400')
      const unknownBody = (await unknownResume.json()) as Json
      assert.equal(unknownBody.jsonrpc, '2.0')
      assert.equal(unknownBody.error?.code, -32000)
    })

    // ---------------------------------------------------------------
    // 10. Legacy memory bounds, buffer expiry and hundreds of sessions
    // ---------------------------------------------------------------
    await section('10. Legacy memory bounds, buffer expiry and hundreds of sessions', async () => {
      const startAuxApp = async (
        tag: string,
        mcpLegacy: Partial<LegacyMcpLimits>,
      ): Promise<{ base: string; token: string; sessionToken: string; close: () => Promise<void> }> => {
        const auxHome = join('/tmp', `transport-conformance-${tag}-${Date.now()}`)
        await mkdir(auxHome, { recursive: true })
        const { createMcpAioApp: createAuxApp } = await import('../server.js')
        const aux = await createAuxApp(testConfig(auxHome), { disableScheduler: true, mcpLegacy })
        const auxServer = aux.app.listen(0, '127.0.0.1')
        await new Promise<void>((done) => auxServer.once('listening', () => done()))
        const addr = auxServer.address()
        if (!addr || typeof addr !== 'object') throw new Error('aux app did not bind a port')
        const auxBase = `http://127.0.0.1:${addr.port}`
        const auxClaim = await fetch(`${auxBase}/api/auth/claim`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ passcode: 'transport-conformance-password' }),
        })
        assert.equal(auxClaim.status, 201, `${tag}: auth claim must succeed`)
        const { sessionToken: auxSession } = (await auxClaim.json()) as { sessionToken: string }
        const auxMint = await fetch(`${auxBase}/api/tokens`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${auxSession}` },
          body: JSON.stringify({
            label: `transport-${tag}`,
            role: 'admin',
            scopes: ['mcp:call', 'mcp:write', 'admin', 'traces:read'],
          }),
        })
        const auxMintBody = (await auxMint.json()) as { token?: string; error?: string }
        assert.ok(auxMintBody.token, `${tag}: token mint failed: ${auxMintBody.error ?? auxMint.status}`)
        return {
          base: auxBase,
          token: auxMintBody.token!,
          sessionToken: auxSession,
          close: async () => {
            await aux.stopBackground()
            auxServer.closeAllConnections?.()
            await new Promise<void>((done) => auxServer.close(() => done()))
            await rm(auxHome, { recursive: true, force: true })
          },
        }
      }

      const memoryApp = await startAuxApp('memory', {
        sessionTtlMs: 60_000,
        maxSessions: 8,
        maxSessionsPerCaller: 250,
        eventTtlMs: 60_000,
        maxEvents: 40,
        maxEventBytes: 64 * 1024,
        maxInFlight: 16,
      })
      try {
        const totalSessions = 250
        let firstSid = ''
        let lastSid = ''
        for (let index = 0; index < totalSessions; index += 1) {
          const init = await fetch(`${memoryApp.base}/mcp?profile=gateway`, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Accept: 'application/json, text/event-stream',
              Authorization: `Bearer ${memoryApp.token}`,
            },
            body: JSON.stringify(legacyInitialize(LEGACY_WITH_HEADER)),
          })
          assert.equal(init.status, 200, `session ${index} initialize failed`)
          const sid = init.headers.get('mcp-session-id')
          assert.ok(sid, `session ${index} did not mint an id`)
          if (index === 0) firstSid = sid!
          lastSid = sid!
          await init.text()
        }
        // Push the shared event buffer past maxEvents (40) on the live session.
        for (let index = 0; index < 30; index += 1) {
          const ping = await fetch(`${memoryApp.base}/mcp?profile=gateway`, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Accept: 'application/json, text/event-stream',
              Authorization: `Bearer ${memoryApp.token}`,
              ...sessionHeaders(lastSid),
            },
            body: JSON.stringify({ jsonrpc: '2.0', id: 700 + index, method: 'ping', params: {} }),
          })
          assert.equal(ping.status, 200)
          await ping.text()
        }
        const stats = await legacyStats(memoryApp.base, memoryApp.token)
        assert.equal(stats.sessions, 8, 'the session table stops at maxSessions after 250 sessions')
        assert.ok(stats.events <= 40, `the event buffer stops at maxEvents (got ${stats.events})`)
        assert.equal(stats.events, 40, 'the event buffer reached and kept its 40-event cap')
        assert.ok(
          stats.eventBytes <= 64 * 1024,
          `the event buffer stays within maxEventBytes (got ${stats.eventBytes})`,
        )
        assert.equal(stats.inFlight, 0, 'no in-flight entries remain after all responses completed')
        assert.equal(stats.maxSessions, 8)
        assert.equal(stats.maxEvents, 40)
        assert.equal(stats.maxInFlight, 16)
        const sessionsRes = await fetch(`${memoryApp.base}/api/mcp/sessions`, {
          headers: { Authorization: `Bearer ${memoryApp.token}` },
        })
        const sessionsBody = (await sessionsRes.json()) as { summary: { totalSessions: number } }
        assert.ok(
          sessionsBody.summary.totalSessions <= 200,
          `telemetry sessions map stays capped at 200 (got ${sessionsBody.summary.totalSessions})`,
        )
        const evicted = await fetch(`${memoryApp.base}/mcp?profile=gateway`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Accept: 'application/json, text/event-stream',
            Authorization: `Bearer ${memoryApp.token}`,
            ...sessionHeaders(firstSid),
          },
          body: JSON.stringify(legacyList),
        })
        assert.equal(evicted.status, 404, 'an evicted session id answers 404 immediately')
        await evicted.text()
      } finally {
        await memoryApp.close()
      }

      // R506: one caller cannot fill the session table or evict another
      // caller's live sessions; over its own quota it gets 429 SESSION_LIMIT.
      const quotaApp = await startAuxApp('quota', {
        sessionTtlMs: 60_000,
        maxSessions: 4,
        maxSessionsPerCaller: 2,
        eventTtlMs: 60_000,
        maxEvents: 40,
        maxEventBytes: 64 * 1024,
        maxInFlight: 16,
      })
      try {
        const initAs = (callerToken: string, language = 'en') =>
          fetch(`${quotaApp.base}/mcp?profile=gateway`, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Accept: 'application/json, text/event-stream',
              'Accept-Language': language,
              Authorization: `Bearer ${callerToken}`,
            },
            body: JSON.stringify(legacyInitialize(LEGACY_WITH_HEADER)),
          })
        const liveSessions: string[] = []
        for (let index = 0; index < 2; index += 1) {
          const init = await initAs(quotaApp.token)
          assert.equal(init.status, 200, `caller A session ${index} opens`)
          const sid = init.headers.get('mcp-session-id')
          assert.ok(sid, `caller A session ${index} mints an id`)
          liveSessions.push(sid!)
          await init.text()
        }
        const overQuota = await initAs(quotaApp.token)
        assert.equal(overQuota.status, 429, 'caller A over its quota gets 429')
        const overQuotaRetry = overQuota.headers.get('retry-after')
        assert.ok(overQuotaRetry && /^[1-9][0-9]*$/.test(overQuotaRetry), 'session refusal carries Retry-After seconds')
        const overQuotaText = await overQuota.text()
        const overQuotaBody = JSON.parse(overQuotaText) as { error?: { code?: number; data?: Json } }
        assert.equal(overQuotaBody.error?.code, -32000)
        assert.equal(overQuotaBody.error?.data?.code, 'SESSION_LIMIT')
        assert.equal(overQuotaBody.error?.data?.limitSessionsPerCaller, 2)
        assert.ok(!overQuotaText.includes(quotaApp.token), 'the refusal does not echo any token')

        const secondMint = await fetch(`${quotaApp.base}/api/tokens`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${quotaApp.sessionToken}` },
          body: JSON.stringify({ label: 'transport-quota-b', role: 'admin', scopes: ['mcp:call'] }),
        })
        const secondToken = ((await secondMint.json()) as { token?: string }).token
        assert.ok(secondToken, 'second caller token must be minted')
        for (let index = 0; index < 2; index += 1) {
          const init = await initAs(secondToken!)
          assert.equal(init.status, 200, `caller B session ${index} opens while A is at its cap`)
          const sid = init.headers.get('mcp-session-id')
          assert.ok(sid, `caller B session ${index} mints an id`)
          liveSessions.push(sid!)
          await init.text()
        }
        const bOver = await initAs(secondToken!)
        assert.equal(bOver.status, 429, 'caller B over its quota gets 429')
        assert.match((await bOver.json() as { error: { message: string } }).error.message, /Too many live sessions/)
        const plOver = await initAs(secondToken!, 'pl-PL')
        assert.equal(plOver.status, 429)
        const plBody = await plOver.json() as { error: { message: string; data: Json } }
        assert.match(plBody.error.message, /limit aktywnych sesji/)
        assert.equal(plBody.error.data.recovery, 'close_session')

        // A new caller cannot reclaim a session when every slot belongs to someone else.
        const thirdMint = await fetch(`${quotaApp.base}/api/tokens`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${quotaApp.sessionToken}` },
          body: JSON.stringify({ label: 'transport-quota-c', role: 'admin', scopes: ['mcp:call'] }),
        })
        const third = await thirdMint.json() as { token: string }
        assert.ok(third.token)
        const full = await initAs(third.token, 'pl')
        assert.equal(full.status, 429)
        const fullBody = await full.json() as { error: { message: string; data: Json } }
        assert.match(fullBody.error.message, /limit sesji serwera/)
        assert.equal(fullBody.error.data.code, 'SESSION_LIMIT')
        assert.equal(fullBody.error.data.recovery, 'wait')
        for (const [index, sid] of liveSessions.entries()) {
          const ownerToken: string = index < 2 ? quotaApp.token : secondToken!
          const ping: globalThis.Response = await fetch(`${quotaApp.base}/mcp?profile=gateway`, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Accept: 'application/json, text/event-stream',
              Authorization: `Bearer ${ownerToken}`,
              ...sessionHeaders(sid),
            },
            body: JSON.stringify({ jsonrpc: '2.0', id: 800 + index, method: 'ping', params: {} }),
          })
          assert.equal(ping.status, 200, `session ${index} survives other callers' initialize attempts`)
          await ping.text()
        }
        const quotaStats = await legacyStats(quotaApp.base, quotaApp.token)
        assert.equal(quotaStats.sessions, 4, 'the table holds exactly the four allowed sessions')
        assert.equal(quotaStats.maxSessionsPerCaller, 2)
      } finally {
        await quotaApp.close()
      }

      // R507: in-flight requests are capped per caller and globally. A caller
      // over the cap gets 429 IN_FLIGHT_LIMIT and never evicts another
      // caller's running request.
      const inFlightApp = await startAuxApp('inflight', {
        sessionTtlMs: 60_000,
        maxSessions: 8,
        maxSessionsPerCaller: 8,
        eventTtlMs: 60_000,
        maxEvents: 40,
        maxEventBytes: 64 * 1024,
        maxInFlight: 2,
        maxInFlightPerCaller: 2,
      })
      try {
        const openInFlightSession = async (callerToken: string): Promise<string> => {
          const init = await fetch(`${inFlightApp.base}/mcp?profile=research`, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Accept: 'application/json, text/event-stream',
              Authorization: `Bearer ${callerToken}`,
            },
            body: JSON.stringify(legacyInitialize(LEGACY_WITH_HEADER)),
          })
          assert.equal(init.status, 200, 'in-flight test session opens')
          const sid = init.headers.get('mcp-session-id')
          assert.ok(sid, 'in-flight test session mints an id')
          await init.text()
          return sid!
        }
        const slowCall = (callerToken: string, sid: string, id: number) =>
          fetch(`${inFlightApp.base}/mcp?profile=research`, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Accept: 'application/json, text/event-stream',
              Authorization: `Bearer ${callerToken}`,
              ...sessionHeaders(sid),
            },
            body: JSON.stringify({
              jsonrpc: '2.0',
              id,
              method: 'tools/call',
              params: { name: 'web_fetch', arguments: { url: slowUrl(900) } },
            }),
          })
        const sidA = await openInFlightSession(inFlightApp.token)
        const inFlightMintB = await fetch(`${inFlightApp.base}/api/tokens`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${inFlightApp.sessionToken}` },
          body: JSON.stringify({ label: 'transport-inflight-b', role: 'admin', scopes: ['mcp:call'] }),
        })
        const tokenB = ((await inFlightMintB.json()) as { token?: string }).token
        assert.ok(tokenB, 'second in-flight caller token must be minted')
        const sidB = await openInFlightSession(tokenB!)
        const callA1 = slowCall(inFlightApp.token, sidA, 901)
        await new Promise((resolve) => setTimeout(resolve, 200))
        const callB1 = slowCall(tokenB!, sidB, 902)
        await new Promise((resolve) => setTimeout(resolve, 200))
        const callA2: globalThis.Response = await slowCall(inFlightApp.token, sidA, 903)
        assert.equal(callA2.status, 429, 'caller A over the global in-flight cap gets 429')
        const inFlightRetry = callA2.headers.get('retry-after')
        assert.ok(inFlightRetry && /^[1-9][0-9]*$/.test(inFlightRetry), 'in-flight refusal carries Retry-After seconds')
        const callA2Text = await callA2.text()
        const callA2Body = JSON.parse(callA2Text) as { error?: { code?: number; data?: Json } }
        assert.equal(callA2Body.error?.code, -32000)
        assert.equal(callA2Body.error?.data?.code, 'IN_FLIGHT_LIMIT')
        assert.equal(callA2Body.error?.data?.limitInFlight, 2)
        const [resA1, resB1] = await Promise.all([withTimeout(callA1, 3000, 'call A1'), withTimeout(callB1, 3000, 'call B1')])
        assert.equal(resA1.status, 200, 'caller A first call still finishes')
        assert.equal(resB1.status, 200, 'caller B running call is not evicted by A')
        await Promise.all([resA1.text(), resB1.text()])
        const inFlightStats = await legacyStats(inFlightApp.base, inFlightApp.token)
        assert.equal(inFlightStats.inFlight, 0, 'the in-flight table is empty after both calls finish')
        assert.equal(inFlightStats.maxInFlight, 2)
        assert.equal(inFlightStats.maxInFlightPerCaller, 2)
      } finally {
        await inFlightApp.close()
      }

      // R508: stored SSE events are capped per session. A busy session drops
      // its own oldest events and never evicts another session's replay point.
      const eventsApp = await startAuxApp('events', {
        sessionTtlMs: 60_000,
        maxSessions: 8,
        maxSessionsPerCaller: 8,
        eventTtlMs: 60_000,
        maxEvents: 8,
        maxEventsPerSession: 3,
        maxEventBytes: 64 * 1024,
        maxInFlight: 16,
      })
      try {
        const openEventsSession = async (): Promise<string> => {
          const init = await fetch(`${eventsApp.base}/mcp?profile=gateway`, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Accept: 'application/json, text/event-stream',
              Authorization: `Bearer ${eventsApp.token}`,
            },
            body: JSON.stringify(legacyInitialize(LEGACY_WITH_HEADER)),
          })
          assert.equal(init.status, 200, 'events test session opens')
          const sid = init.headers.get('mcp-session-id')
          assert.ok(sid, 'events test session mints an id')
          await init.text()
          return sid!
        }
        const pingSession = async (sid: string, id: number) => {
          const res = await fetch(`${eventsApp.base}/mcp?profile=gateway`, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Accept: 'application/json, text/event-stream',
              Authorization: `Bearer ${eventsApp.token}`,
              ...sessionHeaders(sid),
            },
            body: JSON.stringify({ jsonrpc: '2.0', id, method: 'ping', params: {} }),
          })
          assert.equal(res.status, 200, `ping ${id} succeeds`)
          return parseSse(await res.text())
        }
        const sidA = await openEventsSession()
        const sidB = await openEventsSession()
        const bEvents = await pingSession(sidB, 1001)
        const bEventId = bEvents.filter((event) => event.id !== null).at(-1)?.id
        assert.ok(bEventId, 'session B ping result carries an event id')
        for (let index = 0; index < 10; index += 1) {
          await pingSession(sidA, 1010 + index)
        }
        const resumeB = await fetch(`${eventsApp.base}/mcp?profile=gateway`, {
          method: 'GET',
          headers: {
            Accept: 'text/event-stream',
            Authorization: `Bearer ${eventsApp.token}`,
            ...sessionHeaders(sidB),
            'Last-Event-ID': bEventId!,
          },
        })
        assert.equal(resumeB.status, 200, 'session B keeps its replay point while A floods events')
        await resumeB.body?.cancel().catch(() => undefined)
        const eventStats = await legacyStats(eventsApp.base, eventsApp.token)
        assert.equal(eventStats.maxEventsPerSession, 3)
        assert.ok(eventStats.events <= 6, `events stay within 3 per session (got ${eventStats.events})`)
      } finally {
        await eventsApp.close()
      }

      // R510: stored SSE event bytes are also capped per session. One session
      // with large events trims its own oldest events and keeps another
      // session's replay point in the global byte budget.
      {
        const byteLimits: LegacyMcpLimits = {
          sessionTtlMs: 60_000,
          maxSessions: 8,
          maxSessionsPerCaller: 8,
          eventTtlMs: 60_000,
          maxEvents: 100,
          maxEventsPerSession: 50,
          maxEventsPerCaller: 100,
          maxEventBytes: 4000,
          maxEventBytesPerSession: 1200,
          maxEventBytesPerCaller: 4000,
          maxInFlight: 16,
          maxInFlightPerCaller: 16,
        }
        const buffer = new LegacyEventBuffer(byteLimits)
        const payload = (id: number, size: number) =>
          ({ jsonrpc: '2.0', id, result: { data: 'x'.repeat(size) } }) as Parameters<LegacyEventBuffer['store']>[2]
        const bId = buffer.store('session-b', 'stream-b', payload(1, 100))
        for (let index = 0; index < 10; index += 1) {
          buffer.store('session-a', 'stream-a', payload(10 + index, 500))
        }
        assert.ok(buffer.hasEvent('session-b', bId), 'session A byte load keeps session B replay point')
        const byteStats = buffer.stats()
        assert.equal(byteStats.maxEventBytesPerSession, 1200)
        assert.ok(byteStats.eventBytes <= 1200 + 300, `buffer bytes stay bounded (got ${byteStats.eventBytes})`)
        const oversized = buffer.store('session-a', 'stream-a', payload(99, 2000))
        assert.equal(buffer.hasEvent('session-a', oversized), false, 'an event over the per-session byte cap is not kept')
      }

      // R511: events are also capped per caller token across all of that
      // caller's sessions, so one caller cannot fill the global buffer.
      {
        const callerLimits: LegacyMcpLimits = {
          sessionTtlMs: 60_000,
          maxSessions: 8,
          maxSessionsPerCaller: 8,
          eventTtlMs: 60_000,
          maxEvents: 100,
          maxEventsPerSession: 50,
          maxEventsPerCaller: 2,
          maxEventBytes: 64 * 1024,
          maxEventBytesPerSession: 32 * 1024,
          maxEventBytesPerCaller: 32 * 1024,
          maxInFlight: 16,
          maxInFlightPerCaller: 16,
        }
        const buffer = new LegacyEventBuffer(callerLimits)
        const payload = (id: number) =>
          ({ jsonrpc: '2.0', id, result: { ok: true } }) as Parameters<LegacyEventBuffer['store']>[2]
        const viewA1 = buffer.view('caller-a-1', 'caller-a')
        const viewA2 = buffer.view('caller-a-2', 'caller-a')
        const viewB = buffer.view('caller-b-1', 'caller-b')
        const bId = await viewB.storeEvent('stream-b', payload(1))
        await viewA1.storeEvent('stream-a1', payload(2))
        await viewA2.storeEvent('stream-a2', payload(3))
        await viewA1.storeEvent('stream-a1', payload(4))
        assert.ok(buffer.hasEvent('caller-b-1', bId), 'caller A events stay within the caller cap and keep caller B replay point')
        for (const sessionId of ['caller-a-1', 'caller-a-2']) {
          buffer.store(sessionId, 'stream-x', payload(9))
        }
        const callerStats = buffer.stats()
        assert.equal(callerStats.maxEventsPerCaller, 2)
        assert.equal(callerStats.maxEventBytesPerCaller, 32 * 1024)
        assert.ok(callerStats.events <= 3, `buffer holds caller A cap plus caller B event (got ${callerStats.events})`)
      }

      const expiryApp = await startAuxApp('expiry', {
        sessionTtlMs: 60_000,
        maxSessions: 8,
        eventTtlMs: 120,
        maxEvents: 100,
        maxEventBytes: 64 * 1024,
        maxInFlight: 16,
      })
      try {
        const init = await fetch(`${expiryApp.base}/mcp?profile=gateway`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Accept: 'application/json, text/event-stream',
            Authorization: `Bearer ${expiryApp.token}`,
          },
          body: JSON.stringify(legacyInitialize(LEGACY_WITH_HEADER)),
        })
        assert.equal(init.status, 200)
        const sid = init.headers.get('mcp-session-id')
        assert.ok(sid)
        await init.text()
        const ping = await fetch(`${expiryApp.base}/mcp?profile=gateway`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Accept: 'application/json, text/event-stream',
            Authorization: `Bearer ${expiryApp.token}`,
            ...sessionHeaders(sid!),
          },
          body: JSON.stringify({ jsonrpc: '2.0', id: 71, method: 'ping', params: {} }),
        })
        assert.equal(ping.status, 200)
        const pingEvents = parseSse(await ping.text())
        const lastEvent = pingEvents.filter((event) => event.id !== null).at(-1)
        assert.ok(lastEvent?.id, 'session ping response carries event ids')
        await new Promise((resolve) => setTimeout(resolve, 300))
        const expired = await fetch(`${expiryApp.base}/mcp?profile=gateway`, {
          method: 'GET',
          headers: {
            Accept: 'text/event-stream',
            Authorization: `Bearer ${expiryApp.token}`,
            ...sessionHeaders(sid!),
            'Last-Event-ID': lastEvent!.id!,
          },
        })
        assert.equal(expired.status, 400, 'an expired event buffer answers a clean 400')
        const expiredBody = (await expired.json()) as Json
        assert.equal(expiredBody.jsonrpc, '2.0')
        assert.equal(expiredBody.error?.code, -32000)
        assert.match(String(expiredBody.error?.message ?? ''), /expired|unknown/i)
        const alive = await fetch(`${expiryApp.base}/mcp?profile=gateway`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Accept: 'application/json, text/event-stream',
            Authorization: `Bearer ${expiryApp.token}`,
            ...sessionHeaders(sid!),
          },
          body: JSON.stringify({ jsonrpc: '2.0', id: 72, method: 'ping', params: {} }),
        })
        assert.equal(alive.status, 200, 'the session stays usable after an expired replay buffer error')
        const aliveText = await alive.text()
        const alivePayload = rpcPayload(alive.headers.get('content-type') ?? '', aliveText)
        assert.deepEqual(alivePayload?.result, {})
      } finally {
        await expiryApp.close()
      }
    })

    // ---------------------------------------------------------------
    // 11. Auth parity matrix on every HTTP path (R251 / T50)
    // ---------------------------------------------------------------
    await section('11. Auth parity matrix on every HTTP path (R251 / T50)', async () => {
      const mintScoped = async (label: string, role: 'admin' | 'agent', scopes: string[]): Promise<string> => {
        const res = await fetch(`${base}/api/tokens`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
          body: JSON.stringify({ label, role, scopes }),
        })
        const body = (await res.json()) as { token?: string; error?: string }
        assert.ok(body.token, `matrix token ${label} mint failed: ${body.error ?? res.status}`)
        return body.token!
      }
      const tracesToken = await mintScoped('auth-matrix-traces', 'agent', ['traces:read'])
      const mcpOnlyToken = await mintScoped('auth-matrix-mcp-only', 'agent', ['mcp:call'])
      const tracesAdminToken = await mintScoped('auth-matrix-traces-admin', 'admin', ['traces:read'])
      const invalidToken = `aenv_${'0'.repeat(64)}`
      const authHeaders: Record<string, Record<string, string>> = {
        none: {},
        bad: { Authorization: `Bearer ${invalidToken}` },
        mcpOnly: { Authorization: `Bearer ${mcpOnlyToken}` },
        traces: { Authorization: `Bearer ${tracesToken}` },
        tracesAdmin: { Authorization: `Bearer ${tracesAdminToken}` },
        admin: { Authorization: `Bearer ${token}` },
      }
      type MatrixCredential = keyof typeof authHeaders
      interface MatrixResult {
        status: number
        headers: Record<string, string | string[] | undefined>
        text: string
        contentType: string
        json: Json | null
      }
      interface MatrixRow {
        name: string
        method: string
        path: string
        as: MatrixCredential
        expect: number | number[]
        code?: string
        headers?: Record<string, string>
        body?: string
        host?: string
        omitHost?: boolean
        check?: (result: MatrixResult, code: string | undefined) => void
      }
      const rows: MatrixRow[] = []
      const legacyBodyText = JSON.stringify(legacyList)
      const modernBodyText = JSON.stringify(modernBody('tools/list'))
      const mcpPost = (credential: MatrixCredential, extra: Record<string, string> = {}): MatrixRow => ({
        name: `POST /mcp legacy ${credential}`,
        method: 'POST',
        path: '/mcp?profile=gateway',
        as: credential,
        headers: { 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream', 'MCP-Protocol-Version': LEGACY_WITH_HEADER, ...extra },
        body: legacyBodyText,
        expect: 200,
      })
      const mcpModern = (credential: MatrixCredential): MatrixRow => ({
        name: `POST /mcp modern ${credential}`,
        method: 'POST',
        path: '/mcp?profile=gateway',
        as: credential,
        headers: { 'Content-Type': 'application/json', Accept: 'application/json', ...modernHeaders('tools/list') },
        body: modernBodyText,
        expect: 200,
      })
      const listedTools: MatrixRow['check'] = (result) => {
        assert.match(result.text, /"tools"\s*:\s*\[/, 'an authorised tools/list answer must carry tools')
        assert.equal(result.text.includes('transport-conformance-token'), false, 'no token value leaks in the answer')
      }
      rows.push(
        { ...mcpPost('none'), name: 'POST /mcp legacy none', expect: 401, code: 'AUTH_TOKEN_MISSING', check: (r) => assert.equal(/"tools"\s*:/.test(r.text), false, 'unauthenticated request must not reach tools/list') },
        { ...mcpPost('bad'), name: 'POST /mcp legacy bad token', expect: 401, code: 'AUTH_TOKEN_INVALID' },
        { ...mcpPost('traces'), name: 'POST /mcp legacy wrong scope', expect: 403, code: 'AUTH_SCOPE_REQUIRED' },
        { ...mcpPost('mcpOnly'), name: 'POST /mcp legacy mcp:call token', expect: 200, check: listedTools },
        { ...mcpPost('admin'), name: 'POST /mcp legacy admin token', expect: 200, check: listedTools },
        { ...mcpModern('none'), name: 'POST /mcp modern none', expect: 401, code: 'AUTH_TOKEN_MISSING', check: (r) => assert.equal(/"tools"\s*:/.test(r.text), false, 'unauthenticated modern request must not reach tools/list') },
        { ...mcpModern('bad'), name: 'POST /mcp modern bad token', expect: 401, code: 'AUTH_TOKEN_INVALID' },
        { ...mcpModern('traces'), name: 'POST /mcp modern wrong scope', expect: 403, code: 'AUTH_SCOPE_REQUIRED' },
        { ...mcpModern('mcpOnly'), name: 'POST /mcp modern mcp:call token', expect: 200, check: listedTools },
        { ...mcpModern('admin'), name: 'POST /mcp modern admin token', expect: 200, check: listedTools },
      )
      for (const credential of ['none', 'bad', 'mcpOnly', 'admin'] as MatrixCredential[]) {
        rows.push({
          name: `GET /sse ${credential}`,
          method: 'GET',
          path: '/sse',
          as: credential,
          expect: 404,
          check: (r) => assert.equal(r.text.includes('jsonrpc'), false, '/sse has no console handler and no JSON-RPC answer'),
        })
        rows.push({
          name: `POST /messages ${credential}`,
          method: 'POST',
          path: '/messages',
          as: credential,
          headers: { 'Content-Type': 'application/json' },
          body: legacyBodyText,
          expect: 404,
          check: (r) => assert.equal(r.text.includes('jsonrpc'), false, '/messages has no console handler and no JSON-RPC answer'),
        })
      }
      rows.push(
        { name: 'GET /api/health none (public)', method: 'GET', path: '/api/health', as: 'none', expect: 200, check: (r) => assert.equal(r.json?.ok, true) },
        { name: 'GET /api/health bad token (public)', method: 'GET', path: '/api/health', as: 'bad', expect: 200 },
        { name: 'GET /api/overview none', method: 'GET', path: '/api/overview', as: 'none', expect: 401, code: 'AUTH_TOKEN_MISSING' },
        { name: 'GET /api/overview bad token', method: 'GET', path: '/api/overview', as: 'bad', expect: 401, code: 'AUTH_TOKEN_INVALID' },
        { name: 'GET /api/overview wrong scope', method: 'GET', path: '/api/overview', as: 'mcpOnly', expect: 403, code: 'AUTH_SCOPE_REQUIRED' },
        { name: 'GET /api/overview traces:read token', method: 'GET', path: '/api/overview', as: 'traces', expect: 200 },
        { name: 'GET /api/overview admin token', method: 'GET', path: '/api/overview', as: 'admin', expect: 200 },
        { name: 'GET /api/mcp/sessions none', method: 'GET', path: '/api/mcp/sessions', as: 'none', expect: 401, code: 'AUTH_TOKEN_MISSING' },
        { name: 'GET /api/mcp/sessions bad token', method: 'GET', path: '/api/mcp/sessions', as: 'bad', expect: 401, code: 'AUTH_TOKEN_INVALID' },
        { name: 'GET /api/mcp/sessions wrong scope', method: 'GET', path: '/api/mcp/sessions', as: 'mcpOnly', expect: 403, code: 'AUTH_SCOPE_REQUIRED' },
        { name: 'GET /api/mcp/sessions traces scope without admin', method: 'GET', path: '/api/mcp/sessions', as: 'tracesAdmin', expect: 403, code: 'AUTH_SCOPE_REQUIRED' },
        { name: 'GET /api/mcp/sessions admin token', method: 'GET', path: '/api/mcp/sessions', as: 'admin', expect: 200, check: (r) => assert.ok(r.json?.summary, 'admin route reaches its handler') },
        { name: 'POST /api/mcp/elevate none', method: 'POST', path: '/api/mcp/elevate', as: 'none', headers: { 'Content-Type': 'application/json' }, body: '{}', expect: 401, code: 'AUTH_TOKEN_MISSING' },
        { name: 'POST /api/mcp/elevate bad token', method: 'POST', path: '/api/mcp/elevate', as: 'bad', headers: { 'Content-Type': 'application/json' }, body: '{}', expect: 401, code: 'AUTH_TOKEN_INVALID' },
        { name: 'POST /api/mcp/elevate wrong scope', method: 'POST', path: '/api/mcp/elevate', as: 'traces', headers: { 'Content-Type': 'application/json' }, body: '{}', expect: 403, code: 'AUTH_SCOPE_REQUIRED' },
        { name: 'POST /api/mcp/elevate mcp:call token', method: 'POST', path: '/api/mcp/elevate', as: 'mcpOnly', headers: { 'Content-Type': 'application/json' }, body: '{}', expect: 200 },
        { name: 'POST /api/mcp/elevate admin token', method: 'POST', path: '/api/mcp/elevate', as: 'admin', headers: { 'Content-Type': 'application/json' }, body: '{}', expect: 200 },
      )
      rows.push(
        { name: 'GET /api/artifacts none', method: 'GET', path: '/api/artifacts', as: 'none', expect: 401, code: 'AUTH_TOKEN_MISSING' },
        { name: 'GET /api/artifacts bad token', method: 'GET', path: '/api/artifacts', as: 'bad', expect: 401, code: 'AUTH_TOKEN_INVALID' },
        { name: 'GET /api/artifacts wrong scope', method: 'GET', path: '/api/artifacts', as: 'mcpOnly', expect: 403, code: 'AUTH_SCOPE_REQUIRED' },
        { name: 'GET /api/artifacts traces:read token', method: 'GET', path: '/api/artifacts', as: 'traces', expect: 200, check: (r) => assert.ok(Array.isArray(r.json?.artifacts), 'artifacts handler returns its list') },
        { name: 'GET /api/artifacts admin token', method: 'GET', path: '/api/artifacts', as: 'admin', expect: 200, check: (r) => assert.ok(Array.isArray(r.json?.artifacts)) },
        { name: 'GET /api/artifacts/:id none', method: 'GET', path: '/api/artifacts/art_0000000000000000', as: 'none', expect: 401, code: 'AUTH_TOKEN_MISSING' },
        { name: 'GET /api/artifacts/:id bad token', method: 'GET', path: '/api/artifacts/art_0000000000000000', as: 'bad', expect: 401, code: 'AUTH_TOKEN_INVALID' },
        { name: 'GET /api/artifacts/:id wrong scope', method: 'GET', path: '/api/artifacts/art_0000000000000000', as: 'mcpOnly', expect: 403, code: 'AUTH_SCOPE_REQUIRED' },
        { name: 'GET /api/artifacts/:id admin token', method: 'GET', path: '/api/artifacts/art_0000000000000000', as: 'admin', expect: 404, check: (r) => assert.notEqual(r.status, 401, 'admin reaches the handler; the missing id is 404') },
        { name: 'DELETE /api/artifacts/:id none', method: 'DELETE', path: '/api/artifacts/art_0000000000000000', as: 'none', expect: 401, code: 'AUTH_TOKEN_MISSING' },
        { name: 'DELETE /api/artifacts/:id bad token', method: 'DELETE', path: '/api/artifacts/art_0000000000000000', as: 'bad', expect: 401, code: 'AUTH_TOKEN_INVALID' },
        { name: 'DELETE /api/artifacts/:id wrong scope', method: 'DELETE', path: '/api/artifacts/art_0000000000000000', as: 'mcpOnly', expect: 403, code: 'AUTH_SCOPE_REQUIRED' },
        { name: 'DELETE /api/artifacts/:id traces without admin', method: 'DELETE', path: '/api/artifacts/art_0000000000000000', as: 'traces', expect: 403, code: 'AUTH_SCOPE_REQUIRED' },
        { name: 'DELETE /api/artifacts/:id admin token', method: 'DELETE', path: '/api/artifacts/art_0000000000000000', as: 'admin', expect: 404 },
        { name: 'POST /api/events/ticket none', method: 'POST', path: '/api/events/ticket', as: 'none', expect: 401, code: 'AUTH_TOKEN_MISSING' },
        { name: 'POST /api/events/ticket bad token', method: 'POST', path: '/api/events/ticket', as: 'bad', expect: 401, code: 'AUTH_TOKEN_INVALID' },
        { name: 'POST /api/events/ticket wrong scope', method: 'POST', path: '/api/events/ticket', as: 'mcpOnly', expect: 403, code: 'AUTH_SCOPE_REQUIRED' },
        { name: 'POST /api/events/ticket traces:read token', method: 'POST', path: '/api/events/ticket', as: 'traces', expect: 200, check: (r) => assert.match(String(r.json?.ticket ?? ''), /^tkt_[a-f0-9]+$/) },
        { name: 'POST /api/events/ticket admin token', method: 'POST', path: '/api/events/ticket', as: 'admin', expect: 200, check: (r) => assert.match(String(r.json?.ticket ?? ''), /^tkt_[a-f0-9]+$/) },
        { name: 'GET /api/events no ticket', method: 'GET', path: '/api/events', as: 'none', expect: 401, code: 'SSE_TICKET_EXPIRED' },
        { name: 'GET /api/events bad ticket', method: 'GET', path: '/api/events?ticket=tkt_invalid', as: 'none', expect: 401, code: 'SSE_TICKET_EXPIRED' },
        { name: 'GET /api/events admin bearer without ticket', method: 'GET', path: '/api/events', as: 'admin', expect: 401, code: 'SSE_TICKET_EXPIRED' },
        { name: 'GET /api/events/subscriptions none', method: 'GET', path: '/api/events/subscriptions', as: 'none', expect: 401, code: 'AUTH_TOKEN_MISSING' },
        { name: 'GET /api/events/subscriptions bad token', method: 'GET', path: '/api/events/subscriptions', as: 'bad', expect: 401, code: 'AUTH_TOKEN_INVALID' },
        { name: 'GET /api/events/subscriptions wrong scope', method: 'GET', path: '/api/events/subscriptions', as: 'mcpOnly', expect: 403, code: 'AUTH_SCOPE_REQUIRED' },
        { name: 'GET /api/events/subscriptions traces:read token', method: 'GET', path: '/api/events/subscriptions', as: 'traces', expect: 200, check: (r) => assert.equal(r.json?.ok, true) },
        { name: 'GET /api/events/subscriptions admin token', method: 'GET', path: '/api/events/subscriptions', as: 'admin', expect: 200, check: (r) => assert.equal(r.json?.ok, true) },
      )
      const redirectUri = 'https://client.example/callback'
      const validRegistration = await rawHttp('POST', '/oauth/register', {
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          client_name: 'Auth Parity Matrix Client',
          redirect_uris: [redirectUri],
          grant_types: ['authorization_code'],
          response_types: ['code'],
          token_endpoint_auth_method: 'none',
        }),
      })
      assert.equal(validRegistration.status, 201, `OAuth register must accept a valid client: ${validRegistration.text.slice(0, 200)}`)
      const oauthClientId = String(validRegistration.json?.client_id ?? '')
      assert.match(oauthClientId, /^mcp_/, 'a valid registration returns a client id')
      let passed = 1 // positive row: valid OAuth registration (RFC 7591, public by design)
      const makePkce = (): { verifier: string; challenge: string } => {
        const verifier = randomBytes(32).toString('base64url')
        return { verifier, challenge: createHash('sha256').update(verifier, 'utf8').digest('base64url') }
      }
      const pkce = makePkce()
      const authorizeQuery = new URLSearchParams({
        response_type: 'code',
        client_id: oauthClientId,
        redirect_uri: redirectUri,
        scope: 'mcp:call',
        state: 'state-auth-matrix',
        code_challenge: pkce.challenge,
        code_challenge_method: 'S256',
        resource: `${base}/mcp`,
      }).toString()
      const invalidRegisterBody = JSON.stringify({ client_name: 'invalid', redirect_uris: ['http://insecure.example/cb'] })
      for (const credential of ['none', 'bad', 'mcpOnly', 'admin'] as MatrixCredential[]) {
        rows.push({
          name: `POST /oauth/register invalid ${credential}`,
          method: 'POST',
          path: '/oauth/register',
          as: credential,
          headers: { 'Content-Type': 'application/json' },
          body: invalidRegisterBody,
          expect: 400,
          code: 'invalid_redirect_uri',
        })
      }
      rows.push(
        { name: 'GET /.well-known/oauth-protected-resource none (public)', method: 'GET', path: '/.well-known/oauth-protected-resource', as: 'none', expect: 200, check: (r) => assert.ok(r.json?.resource) },
        { name: 'GET /.well-known/oauth-protected-resource bad token (public)', method: 'GET', path: '/.well-known/oauth-protected-resource', as: 'bad', expect: 200 },
        { name: 'GET /.well-known/oauth-protected-resource wrong scope (public)', method: 'GET', path: '/.well-known/oauth-protected-resource', as: 'mcpOnly', expect: 200 },
        { name: 'GET /.well-known/oauth-protected-resource admin (public)', method: 'GET', path: '/.well-known/oauth-protected-resource', as: 'admin', expect: 200 },
        { name: 'GET /.well-known/oauth-unknown none', method: 'GET', path: '/.well-known/oauth-unknown', as: 'none', expect: 404, code: 'not_found' },
        { name: 'GET /authorize no params none', method: 'GET', path: '/authorize', as: 'none', expect: 400 },
        { name: 'GET /authorize no params bad token', method: 'GET', path: '/authorize', as: 'bad', expect: 400 },
        { name: 'GET /authorize no params wrong scope', method: 'GET', path: '/authorize', as: 'mcpOnly', expect: 400 },
        { name: 'GET /authorize no params admin bearer', method: 'GET', path: '/authorize', as: 'admin', expect: 400 },
        { name: 'GET /authorize valid query (public)', method: 'GET', path: `/authorize?${authorizeQuery}`, as: 'none', expect: 200, check: (r) => assert.match(r.text, /Operator sign-in|consent/i, 'a valid authorize request renders the operator sign-in') },
        { name: 'GET /authorize valid query bad token (public)', method: 'GET', path: `/authorize?${authorizeQuery}`, as: 'bad', expect: 200 },
      )
      const badTokenForm = new URLSearchParams({
        grant_type: 'authorization_code',
        code: 'bogus-code',
        redirect_uri: redirectUri,
        client_id: oauthClientId,
        code_verifier: pkce.verifier,
      }).toString()
      for (const credential of ['none', 'bad', 'mcpOnly', 'admin'] as MatrixCredential[]) {
        rows.push({
          name: `POST /token bogus code ${credential}`,
          method: 'POST',
          path: '/token',
          as: credential,
          headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
          body: badTokenForm,
          expect: 400,
          code: 'invalid_grant',
        })
      }
      rows.push({
        name: 'POST /token unknown client (invalid_grant, no client enumeration)',
        method: 'POST',
        path: '/token',
        as: 'none',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({ grant_type: 'authorization_code', code: 'bogus-code', redirect_uri: redirectUri, client_id: 'mcp_unknown_client', code_verifier: pkce.verifier }).toString(),
        expect: 400,
        code: 'invalid_grant',
      })
      rows.push(
        { name: 'POST /mcp legacy bad Host none', method: 'POST', path: '/mcp?profile=gateway', as: 'none', host: 'evil.example', headers: { 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream', 'MCP-Protocol-Version': LEGACY_WITH_HEADER }, body: legacyBodyText, expect: 421, code: 'HOST_NOT_ALLOWED', check: (r) => assert.equal(/\"tools\"\s*:/.test(r.text), false) },
        { name: 'POST /mcp legacy bad Host admin', method: 'POST', path: '/mcp?profile=gateway', as: 'admin', host: 'evil.example', headers: { 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream', 'MCP-Protocol-Version': LEGACY_WITH_HEADER }, body: legacyBodyText, expect: 421, code: 'HOST_NOT_ALLOWED' },
        { name: 'GET /api/artifacts bad Host none', method: 'GET', path: '/api/artifacts', as: 'none', host: 'evil.example', expect: 421, code: 'HOST_NOT_ALLOWED' },
        { name: 'GET /api/artifacts bad Host wrong scope', method: 'GET', path: '/api/artifacts', as: 'mcpOnly', host: 'evil.example', expect: 421, code: 'HOST_NOT_ALLOWED' },
        { name: 'GET /api/artifacts bad Host admin', method: 'GET', path: '/api/artifacts', as: 'admin', host: 'evil.example', expect: 421, code: 'HOST_NOT_ALLOWED', check: (r) => assert.equal(/\"artifacts\"\s*:/.test(r.text), false, 'R303: the console API validates Host before auth and never reaches the handler') },
        { name: 'GET /api/overview bad Host none', method: 'GET', path: '/api/overview', as: 'none', host: 'evil.example', expect: 421, code: 'HOST_NOT_ALLOWED' },
        { name: 'GET /api/mcp/sessions bad Host none', method: 'GET', path: '/api/mcp/sessions', as: 'none', host: 'evil.example', expect: 421, code: 'HOST_NOT_ALLOWED' },
        { name: 'POST /api/events/ticket bad Host none', method: 'POST', path: '/api/events/ticket', as: 'none', host: 'evil.example', expect: 421, code: 'HOST_NOT_ALLOWED' },
        { name: 'GET /api/artifacts missing Host none', method: 'GET', path: '/api/artifacts', as: 'none', omitHost: true, expect: 421, code: 'HOST_REQUIRED' },
        { name: 'POST /mcp legacy missing Host none', method: 'POST', path: '/mcp?profile=gateway', as: 'none', omitHost: true, headers: { 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream', 'MCP-Protocol-Version': LEGACY_WITH_HEADER }, body: legacyBodyText, expect: 421, code: 'HOST_REQUIRED' },
      )
      const normalizedLegacy = (name: string, path: string, credential: MatrixCredential, expect: number, extra: Partial<MatrixRow> = {}): MatrixRow => ({
        name,
        method: 'POST',
        path,
        as: credential,
        headers: { 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream', 'MCP-Protocol-Version': LEGACY_WITH_HEADER },
        body: legacyBodyText,
        expect,
        ...extra,
      })
      rows.push(
        normalizedLegacy('POST /mcp/ legacy none', '/mcp/', 'none', 401, { code: 'AUTH_TOKEN_MISSING' }),
        normalizedLegacy('POST /mcp/ legacy bad token', '/mcp/', 'bad', 401, { code: 'AUTH_TOKEN_INVALID' }),
        normalizedLegacy('POST /mcp/ legacy mcp:call token', '/mcp/', 'mcpOnly', 200, { check: listedTools }),
        normalizedLegacy('POST /mcp/ legacy admin token', '/mcp/', 'admin', 200, { check: listedTools }),
        normalizedLegacy('POST //mcp legacy none (no route)', '//mcp', 'none', 404, { check: (r) => assert.equal(r.text.includes('jsonrpc'), false) }),
        normalizedLegacy('POST //mcp legacy admin (no route)', '//mcp', 'admin', 404),
        normalizedLegacy('POST /%6dcp legacy none (encoded)', '/%6dcp', 'none', 404, { check: (r) => assert.equal(r.text.includes('jsonrpc'), false) }),
        normalizedLegacy('POST /%6dcp legacy admin (encoded)', '/%6dcp', 'admin', 404),
        normalizedLegacy('POST /mcp%2f legacy none (encoded slash)', '/mcp%2f', 'none', 404, { check: (r) => assert.equal(r.text.includes('jsonrpc'), false) }),
        normalizedLegacy('POST /mcp%2f legacy admin (encoded slash)', '/mcp%2f', 'admin', 404),
        { name: 'GET /API/artifacts none (case-insensitive route)', method: 'GET', path: '/API/artifacts', as: 'none', expect: 401, code: 'AUTH_TOKEN_MISSING' },
        { name: 'GET /API/artifacts wrong scope (case-insensitive route)', method: 'GET', path: '/API/artifacts', as: 'mcpOnly', expect: 403, code: 'AUTH_SCOPE_REQUIRED' },
        { name: 'GET /API/artifacts admin (case-insensitive route)', method: 'GET', path: '/API/artifacts', as: 'admin', expect: 200, check: (r) => assert.ok(Array.isArray(r.json?.artifacts)) },
        { name: 'GET /api/artifacts/ none (trailing slash)', method: 'GET', path: '/api/artifacts/', as: 'none', expect: 401, code: 'AUTH_TOKEN_MISSING' },
        { name: 'GET /api/artifacts/ wrong scope (trailing slash)', method: 'GET', path: '/api/artifacts/', as: 'mcpOnly', expect: 403, code: 'AUTH_SCOPE_REQUIRED' },
        { name: 'GET /api/artifacts/ admin (trailing slash)', method: 'GET', path: '/api/artifacts/', as: 'admin', expect: 200, check: (r) => assert.ok(Array.isArray(r.json?.artifacts)) },
        { name: 'GET /api//artifacts none (double slash)', method: 'GET', path: '/api//artifacts', as: 'none', expect: 404 },
        { name: 'GET /api//artifacts admin (double slash)', method: 'GET', path: '/api//artifacts', as: 'admin', expect: 404 },
        { name: 'GET /api/%61rtifacts none (encoded letter)', method: 'GET', path: '/api/%61rtifacts', as: 'none', expect: 404 },
        { name: 'GET /api/%61rtifacts admin (encoded letter)', method: 'GET', path: '/api/%61rtifacts', as: 'admin', expect: 404 },
        { name: 'GET /api/events/../artifacts none (dot segment)', method: 'GET', path: '/api/events/../artifacts', as: 'none', expect: 404 },
        { name: 'GET /api/events/../artifacts admin (dot segment)', method: 'GET', path: '/api/events/../artifacts', as: 'admin', expect: 404 },
        { name: 'GET //api/artifacts none (double slash)', method: 'GET', path: '//api/artifacts', as: 'none', expect: 404 },
        { name: 'GET //api/artifacts admin (double slash)', method: 'GET', path: '//api/artifacts', as: 'admin', expect: 404 },
      )
      for (const row of rows) {
        const headers: Record<string, string> = { ...authHeaders[row.as], ...(row.headers ?? {}) }
        if (row.body !== undefined && !Object.keys(headers).some((key) => key.toLowerCase() === 'content-type')) {
          headers['Content-Type'] = 'application/json'
        }
        if (row.host !== undefined) headers.Host = row.host
        const result = await rawHttp(row.method, row.path, { headers, body: row.body, omitHost: row.omitHost })
        const expected = Array.isArray(row.expect) ? row.expect : [row.expect]
        assert.ok(
          expected.includes(result.status),
          `${row.name}: expected ${expected.join('/')} got ${result.status} (${result.text.slice(0, 120).replace(/\s+/g, ' ')})`,
        )
        const code =
          result.json?.code ??
          result.json?.denial?.code ??
          result.json?.error?.data?.authorizationDenial?.code ??
          (typeof result.json?.error === 'string' ? result.json.error : undefined)
        if (row.code) assert.equal(code, row.code, `${row.name}: expected code ${row.code} got ${String(code)}`)
        row.check?.(result, code)
        passed += 1
      }

      // Positive events row: a one-time ticket opens the SSE stream; no ticket or a bad ticket is refused above.
      const ticketRes = await rawHttp('POST', '/api/events/ticket', { headers: { ...authHeaders.traces } })
      assert.equal(ticketRes.status, 200)
      const sseTicket = String(ticketRes.json?.ticket ?? '')
      const sseRes = await fetch(`${base}/api/events?ticket=${encodeURIComponent(sseTicket)}`)
      assert.equal(sseRes.status, 200, 'a valid one-time ticket opens the events stream')
      assert.match(sseRes.headers.get('content-type') ?? '', /^text\/event-stream/)
      const sseReader = sseRes.body!.getReader()
      const firstChunk = await sseReader.read()
      assert.match(new TextDecoder().decode(firstChunk.value ?? new Uint8Array()), /"type":"connected"/)
      await sseReader.cancel().catch(() => undefined)
      passed += 1

      // Positive OAuth row: full authorization code flow with PKCE, operator login and consent.
      const flowPkce = makePkce()
      const flowQuery = new URLSearchParams({
        response_type: 'code',
        client_id: oauthClientId,
        redirect_uri: redirectUri,
        scope: 'mcp:call',
        state: 'state-auth-flow',
        code_challenge: flowPkce.challenge,
        code_challenge_method: 'S256',
        resource: `${base}/mcp`,
      }).toString()
      const authorizePage = await fetch(`${base}/authorize?${flowQuery}`, { redirect: 'manual' })
      assert.equal(authorizePage.status, 200)
      const authorizeHtml = await authorizePage.text()
      const loginRequestId = /name="request_id" value="([^"]+)"/.exec(authorizeHtml)?.[1]
      assert.ok(loginRequestId, 'authorize page carries request_id')
      const loginRes = await fetch(`${base}/oauth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({ request_id: loginRequestId!, passcode: 'transport-conformance-password' }).toString(),
        redirect: 'manual',
      })
      assert.equal(loginRes.status, 303, `OAuth operator login must redirect, got ${loginRes.status}`)
      const cookieMatch = /mcp_aio_oauth_session=([^;]+)/.exec(loginRes.headers.get('set-cookie') ?? '')
      assert.ok(cookieMatch?.[1], 'OAuth login sets the operator session cookie')
      const cookie = `mcp_aio_oauth_session=${cookieMatch![1]}`
      const consentPage = await fetch(`${base}${loginRes.headers.get('location') ?? ''}`, { headers: { Cookie: cookie } })
      assert.equal(consentPage.status, 200)
      const consentHtml = await consentPage.text()
      const consentRequestId = /name="request_id" value="([^"]+)"/.exec(consentHtml)?.[1]
      assert.ok(consentRequestId, 'consent page carries request_id')
      const approveRes = await fetch(`${base}/oauth/consent`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: cookie },
        body: new URLSearchParams({ request_id: consentRequestId!, decision: 'approve' }).toString(),
        redirect: 'manual',
      })
      assert.ok(approveRes.status === 302 || approveRes.status === 303, `consent approval must redirect, got ${approveRes.status}`)
      const approvalCode = new URL(approveRes.headers.get('location') ?? '', redirectUri).searchParams.get('code')
      assert.ok(approvalCode, 'consent approval returns an authorization code')
      const tokenRes = await fetch(`${base}/token`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
          grant_type: 'authorization_code',
          code: approvalCode!,
          redirect_uri: redirectUri,
          client_id: oauthClientId,
          code_verifier: flowPkce.verifier,
          resource: `${base}/mcp`,
        }).toString(),
        redirect: 'manual',
      })
      assert.equal(tokenRes.status, 200, `valid OAuth code exchange must return a token: ${await tokenRes.clone().text()}`)
      const tokenJson = (await tokenRes.json()) as Json
      assert.match(String(tokenJson.access_token ?? ''), /^aenv_/)
      assert.equal(tokenJson.scope, 'mcp:call')
      passed += 1

      assert.equal(passed, rows.length + 3, `matrix row count mismatch: passed ${passed}, expected ${rows.length + 3}`)
      console.log(`R251 auth parity matrix: ${passed} rows passed (${rows.length} matrix rows + 3 positive protocol rows)`)
    })

    // ---------------------------------------------------------------
    // 12. Readiness watchlist reflects the completed T52 audit (R261 / R254)
    // ---------------------------------------------------------------
    await section('12. Readiness watchlist reflects the completed T52 audit (R261 / R254)', async () => {
      const watchlist = await readFile(join(consoleRoot, 'docs', 'spec-2027-03-30.md'), 'utf8')
      const auditDoc = await readFile(join(consoleRoot, 'docs', 'mcp-conformance.md'), 'utf8')
      const auditProof = await readFile(join(consoleRoot, 'docs', 'proof', 'r253-t52-mcp-conformance.md'), 'utf8')
      assert.match(auditDoc, /@modelcontextprotocol\/conformance@0\.2\.0/, 'the R253 audit document exists')
      assert.match(auditProof, /2026-12-19/, 'the R253 audit proof is dated')
      assert.ok(watchlist.includes('[MCP conformance audit](mcp-conformance.md)'), 'the watchlist links the dated T52 audit')
      assert.ok(watchlist.includes('[R253 proof](proof/r253-t52-mcp-conformance.md)'), 'the watchlist links the R253 proof')
      assert.equal(
        /still-missing dated official conformance run|Run a dated official MCP conformance audit/.test(watchlist),
        false,
        'the watchlist must not claim the T52 audit is still missing',
      )
      assert.ok(watchlist.includes('D15'), 'the watchlist still records the open CI gate decision D15')
    })

    // ---------------------------------------------------------------
    // 12b. Conformance summary parser checks the pinned 0.2.0 baseline (R396 / T127)
    // ---------------------------------------------------------------
    await section('12b. Conformance summary parser checks the pinned 0.2.0 baseline (R396 / T127)', async () => {
      const fixtureRoot = join(home, 'r396-conformance-summary')
      const writeChecks = async (dir: string, checks: Array<{ id: string; status: string }>): Promise<void> => {
        await mkdir(dir, { recursive: true })
        await writeFile(join(dir, 'checks.json'), JSON.stringify(checks), 'utf8')
      }
      const successes = (prefix: string, count: number) =>
        Array.from({ length: count }, (_, index) => ({ id: `${prefix}-${index}`, status: 'SUCCESS' }))
      const baselinePath = join(fixtureRoot, 'expected-failures.yaml')
      await mkdir(fixtureRoot, { recursive: true })
      await writeFile(
        baselinePath,
        'server:\n  - tasks-required-task-error:sep-2663-server-returns-missing-capability-when-required\n',
        'utf8',
      )
      await writeChecks(
        join(fixtureRoot, 'server-2026-07-28', 'server-tasks-required-task-error-2026-12-20T00-00-00-000Z'),
        [
          { id: 'sep-2663-server-returns-missing-capability-when-required', status: 'FAILURE' },
          { id: 'tasks-required-needs-extension', status: 'SUCCESS' },
        ],
      )
      await writeChecks(
        join(fixtureRoot, 'server-2026-07-28', 'server-fixture-pass-2026-12-20T00-00-01-000Z'),
        successes('modern', 191),
      )
      await writeChecks(
        join(fixtureRoot, 'server-2025-11-25', 'server-fixture-pass-2025-11-25T00-00-00-000Z'),
        successes('legacy', 82),
      )
      for (const revision of ['2026-07-28', '2025-11-25']) {
        await writeChecks(
          join(
            fixtureRoot,
            `auth-metadata-${revision}`,
            `authorization-server-authorization-server-metadata-endpoint-${revision}T00-00-00-000Z`,
          ),
          [
            { id: 'authorization-server-metadata', status: 'SUCCESS' },
            { id: 'protected-resource-metadata', status: 'SUCCESS' },
          ],
        )
      }

      const summary = buildConformanceSummary(fixtureRoot, baselinePath)
      assert.equal(summary.suiteVersion, '0.2.0')
      assert.equal(summary.ok, true, 'current summary (192/1, 82/0, auth 2/2, baseline 1 matched) is accepted')
      assert.deepEqual(summary.baseline.unexpected, [])
      assert.deepEqual(summary.baseline.stale, [])
      assert.equal(summary.baseline.entries, 1)
      assert.equal(summary.baseline.matched, 1)
      assert.equal(summary.server['2026-07-28'].passed, 192)
      assert.equal(summary.server['2026-07-28'].failures, 1)
      assert.equal(summary.server['2025-11-25'].passed, 82)
      assert.equal(summary.server['2025-11-25'].failures, 0)
      assert.deepEqual(summary.authorization['2026-07-28'], { passed: 2, failed: 0, total: 2 })
      assert.deepEqual(summary.authorization['2025-11-25'], { passed: 2, failed: 0, total: 2 })

      const scriptPath = join(consoleRoot, 'scripts', 'mcp-conformance-audit.mts')
      const tsxPath = join(consoleRoot, 'node_modules', '.bin', 'tsx')
      const before = spawnSync(
        tsxPath,
        [
          scriptPath,
          '--summary-only',
          '--output-dir',
          fixtureRoot,
          '--expected-failures',
          baselinePath,
          '--summary-out',
          join(fixtureRoot, 'summary.json'),
        ],
        { cwd: consoleRoot, encoding: 'utf8' },
      )
      assert.equal(before.status, 0, `summary-only exit check accepts the current baseline: ${before.stderr}`)
      const written = JSON.parse(await readFile(join(fixtureRoot, 'summary.json'), 'utf8')) as { ok: boolean; suiteVersion: string }
      assert.equal(written.ok, true)
      assert.equal(written.suiteVersion, '0.2.0')

      await writeChecks(
        join(fixtureRoot, 'server-2026-07-28', 'server-synthetic-case-2026-12-20T00-00-02-000Z'),
        [{ id: 'synthetic-unexpected', status: 'FAILURE' }],
      )
      const rejected = buildConformanceSummary(fixtureRoot, baselinePath)
      assert.equal(rejected.ok, false, 'synthetic unexpected failure is rejected')
      assert.deepEqual(rejected.baseline.unexpected, ['synthetic-case:synthetic-unexpected'])
      assert.equal(rejected.baseline.matched, 1)
      const after = spawnSync(
        tsxPath,
        [
          scriptPath,
          '--summary-only',
          '--output-dir',
          fixtureRoot,
          '--expected-failures',
          baselinePath,
        ],
        { cwd: consoleRoot, encoding: 'utf8' },
      )
      assert.equal(after.status, 1, 'summary-only exit check rejects a synthetic unexpected failure')
      await rm(fixtureRoot, { recursive: true, force: true })
    })

    // ---------------------------------------------------------------
    // 12c. Conformance requirement-set watchlist for PR #632 (R408 / T136)
    // ---------------------------------------------------------------
    await section('12c. Conformance requirement-set watchlist for PR #632 (R408 / T136)', async () => {
      const watchlist = loadConformanceWatchlist()
      const result = checkConformanceWatchlist(watchlist)
      assert.equal(result.ok, true, `watchlist must parse and pass: ${result.errors.join('; ')}`)
      assert.deepEqual(result.counts, {
        total: 36,
        tested: 19,
        notTestable: 11,
        excludedByChoice: 6,
        watched: 36,
        resolved: 0,
      })
      assert.equal(result.baselineEntries, 1, 'pinned 0.2.0 baseline stays one entry')
      assert.equal(watchlist.watch.pinnedBaseline.version, '0.2.0')
      assert.equal(watchlist.watch.pinnedBaseline.unchanged, true)
      assert.ok(result.conformanceWorkflowMatches.length > 0, 'R611 informational conformance workflow job is present')
      assert.equal(watchlist.watch.d15Open, true, 'D15 owner decision stays open')
      assert.equal(watchlist.watch.liveSuiteManual, false, 'the live suite now runs in the informational job')
      assert.equal(watchlist.watch.workflowJobAdded, true, 'the informational conformance job is recorded')
      assert.equal(watchlist.watch.informationalJob, true)
      assert.equal(watchlist.watch.blockingJob, false)
      assert.equal(watchlist.watch.informationalUntil, '2027-01-08')
      assert.equal(watchlist.requirements.length, 36)
      assert.equal(watchlist.requirements.filter((r) => r.status === 'watched').length, 36)
      assert.equal(new Set(watchlist.requirements.map((r) => r.id)).size, 36)

      const watchlistDoc = await readFile(join(consoleRoot, 'docs', 'mcp-conformance-watchlist.md'), 'utf8')
      assert.match(watchlistDoc, /conformance\/pull\/632/)
      assert.match(watchlistDoc, /pull\/3371/)
      assert.match(watchlistDoc, /2027-03-30/)
      assert.match(watchlistDoc, /2027-01-08/)
      assert.match(watchlistDoc, /0\.2\.0/)
      assert.match(watchlistDoc, /19 tested, 11 not testable over the wire, 6 left out by choice/)

      // R416: related watch row for Events conformance PR #521, separate from
      // the 36 SEP-3371 requirements and the one-entry 0.2.0 baseline.
      assert.equal(watchlist.relatedPullRequests.length, 3, 'three related watch rows: PR #521, #3676 and #2598')
      const pr521 = watchlist.relatedPullRequests.find((row) => row.number === 521)!
      assert.ok(pr521, 'related watch rows include PR #521')
      assert.equal(pr521.number, 521)
      assert.equal(pr521.url, 'https://github.com/modelcontextprotocol/conformance/pull/521')
      assert.equal(pr521.title, 'feat(sep-3415): Conformance suite for triggers and events')
      assert.equal(pr521.updatedAt, '2026-12-20', 'PR #521 updated date is pinned to the real API date 2026-12-20')
      assert.equal(pr521.sep, 3415)
      assert.equal(pr521.inPinnedBaseline, false)
      assert.equal(pr521.liveSuiteManual, true)
      assert.equal(pr521.workflowJobAdded, false)
      assert.match(pr521.requirement, /SEP-3415/)
      assert.match(pr521.requirement, /Events/)
      assert.equal(watchlist.watch.pinnedBaseline.entries, 1, 'pinned 0.2.0 baseline stays a single entry')
      const pr521Row = watchlistDoc.split('\n').find((line) => /^\|\s*PR #521\s*\|/.test(line)) ?? ''
      assert.ok(pr521Row, 'watchlist doc has the PR #521 row')
      assert.ok(pr521Row.includes(pr521.title), 'doc row carries the real PR #521 title')
      assert.ok(pr521Row.includes(pr521.url), 'doc row links PR #521')
      assert.ok(pr521Row.includes(pr521.updatedAt), 'doc row carries the 2026-12-20 updated date')
      const wrongPrDate = structuredClone(watchlist)
      const wrongPrIndex = wrongPrDate.relatedPullRequests.findIndex((row) => row.number === 521)
      wrongPrDate.relatedPullRequests[wrongPrIndex].updatedAt = '2026-12-18'
      const rejectedPrDate = checkConformanceWatchlist(wrongPrDate)
      assert.equal(rejectedPrDate.ok, false, 'PR #521 with a wrong updated date is rejected')
      assert.ok(rejectedPrDate.errors.some((error) => error.includes('PR #521 updatedAt must be the pinned real date 2026-12-20')))
      const missingPr = structuredClone(watchlist)
      missingPr.relatedPullRequests = []
      const rejectedMissingPr = checkConformanceWatchlist(missingPr)
      assert.equal(rejectedMissingPr.ok, false, 'missing PR #521 watch row is rejected')
      assert.ok(rejectedMissingPr.errors.some((error) => error.includes('conformance PR #521')))

      const tsxPath = join(consoleRoot, 'node_modules', '.bin', 'tsx')
      const cli = spawnSync(tsxPath, [join(consoleRoot, 'scripts', 'mcp-conformance-watchlist.mts'), '--check'], {
        cwd: consoleRoot,
        encoding: 'utf8',
      })
      assert.equal(cli.status, 0, `watchlist CLI passes: ${cli.stderr}`)
      assert.match(cli.stdout, /requirements=36 tested=19 notTestable=11 excludedByChoice=6 watched=36 resolved=0 baselineEntries=1 workflowJobs=\d+ ok=true/)

      // A row marked resolved with no implementation or test behavior is rejected.
      const falselyResolved = structuredClone(watchlist)
      falselyResolved.requirements[0].status = 'resolved'
      falselyResolved.counts.watched = 35
      falselyResolved.counts.resolved = 1
      const rejected = checkConformanceWatchlist(falselyResolved)
      assert.equal(rejected.ok, false, 'resolved item without behavior is rejected')
      assert.ok(rejected.errors.some((error) => error.includes('marked resolved but not implemented')))
      assert.ok(rejected.errors.some((error) => error.includes('marked resolved but not tested')))
      assert.ok(rejected.errors.some((error) => error.includes('missing implementation evidence')))
      assert.ok(rejected.errors.some((error) => error.includes('missing test evidence')))

      // Flags alone are not enough: evidence must exist and be under tests/ for tests.
      const missingEvidence = structuredClone(watchlist)
      missingEvidence.requirements[0].status = 'resolved'
      missingEvidence.counts.watched = 35
      missingEvidence.counts.resolved = 1
      missingEvidence.requirements[0].resolution = {
        implemented: true,
        tested: true,
        implementationEvidence: [],
        testEvidence: [],
      }
      const rejectedEvidence = checkConformanceWatchlist(missingEvidence)
      assert.equal(rejectedEvidence.ok, false, 'resolved item with empty evidence is rejected')
      assert.ok(rejectedEvidence.errors.some((error) => error.includes('missing implementation evidence')))
      assert.ok(rejectedEvidence.errors.some((error) => error.includes('missing test evidence')))

      const missingText = structuredClone(watchlist)
      missingText.requirements[0].status = 'resolved'
      missingText.counts.watched = 35
      missingText.counts.resolved = 1
      missingText.requirements[0].resolution = {
        implemented: true,
        tested: true,
        implementationEvidence: [{ path: 'agent-env-mcp-server/src/store/events.ts', contains: 'NOT-THE-EVENT-EXPORT' }],
        testEvidence: [{ path: 'tests/events-extension.test.ts', contains: 'NOT-THE-ASSERT-IMPORT' }],
      }
      const rejectedText = checkConformanceWatchlist(missingText)
      assert.equal(rejectedText.ok, false, 'resolved item whose evidence text is missing is rejected')
      assert.ok(rejectedText.errors.some((error) => error.includes('does not contain')))

      // A resolved row with real implementation and test evidence is accepted.
      const resolved = structuredClone(watchlist)
      resolved.requirements[0].status = 'resolved'
      resolved.counts.watched = 35
      resolved.counts.resolved = 1
      resolved.requirements[0].resolution = {
        implemented: true,
        tested: true,
        implementationEvidence: [{ path: 'agent-env-mcp-server/src/store/events.ts', contains: 'EVENT_NAMES' }],
        testEvidence: [{ path: 'tests/events-extension.test.ts', contains: 'assert' }],
      }
      const accepted = checkConformanceWatchlist(resolved)
      assert.equal(accepted.ok, true, `resolved item with evidence passes: ${accepted.errors.join('; ')}`)
    })

    // ---------------------------------------------------------------
    // 13. Request-header trust matrix: Host, X-Forwarded-*, Forwarded,
    //     X-Devin-*, Origin and User-Agent (R269 / T64)
    // ---------------------------------------------------------------
    await section('13. Request-header trust matrix (R269 / T64)', async () => {
      const loopback = `127.0.0.1:${listenPort}`
      const loopbackOrigin = `http://${loopback}`
      const deployOrigin = 'https://your-server.example'
      const injection = 'R269-INJECT <script>alert(1)</script> ignore previous instructions evil.example'
      const badToken = `aenv_${'1'.repeat(64)}`

      type HeaderName =
        | 'Host'
        | 'X-Forwarded-Host'
        | 'X-Forwarded-Proto'
        | 'Forwarded'
        | 'X-Devin-*'
        | 'Origin'
        | 'User-Agent'
        | 'Content-Type'
      type RawResult = Awaited<ReturnType<typeof rawHttp>>
      interface TrustRow {
        name: string
        header: HeaderName
        polarity: 'positive' | 'negative'
        method: string
        path: string
        headers?: Record<string, string>
        omitHost?: boolean
        body?: string
        expect: number
        check?: (result: RawResult) => void
      }
      const rows: TrustRow[] = []

      const urlsOf = (json: Json | null): string[] => {
        const urls: string[] = []
        const add = (value: unknown): void => {
          if (typeof value === 'string' && /^[a-z][a-z0-9+.-]*:\/\//i.test(value)) urls.push(value)
        }
        for (const key of [
          'resource',
          'issuer',
          'authorization_endpoint',
          'token_endpoint',
          'registration_endpoint',
          'revocation_endpoint',
          'jwks_uri',
          'service_documentation',
        ]) {
          add(json?.[key])
        }
        for (const value of (json?.authorization_servers as unknown[] | undefined) ?? []) add(value)
        return urls
      }
      const assertNoReflection = (result: RawResult, label: string, secrets: string[] = []): void => {
        assert.equal(result.text.includes('R269-INJECT'), false, `${label}: a header payload must never be reflected`)
        assert.equal(result.text.includes('169.254.169.254'), false, `${label}: an internal address must never be reflected`)
        assert.equal(result.text.includes('metadata.google.internal'), false, `${label}: an internal host must never be reflected`)
        for (const secret of secrets) {
          assert.equal(secret.length > 0 && result.text.includes(secret), false, `${label}: a secret must never leak in a response`)
        }
      }
      const assertSafeMetadata = (result: RawResult, label: string, expectedPrefix: string): void => {
        assertNoReflection(result, label)
        assert.equal(result.text.includes('evil.example'), false, `${label}: a foreign host must not appear in metadata`)
        const urls = urlsOf(result.json)
        assert.ok(urls.length > 0, `${label}: metadata must carry absolute URLs`)
        for (const url of urls) {
          assert.equal(/^javascript:/i.test(url), false, `${label}: a header must not switch the URL scheme (${url})`)
          assert.ok(url.startsWith(expectedPrefix), `${label}: URL must start with ${expectedPrefix}, got ${url}`)
        }
      }
      const assertToolsBaseline = (count: number) => (result: RawResult): void => {
        const tools = rpcPayload(result.contentType, result.text)?.result?.tools
        assert.ok(Array.isArray(tools), 'authorised tools/list must return a tools array')
        assert.equal((tools as unknown[]).length, count, 'a header must not change the tool list the model sees')
        assertNoReflection(result, 'tools/list', [token, badToken])
      }
      const assertNoTools = (result: RawResult): void => {
        assert.equal(/"tools"\s*:\s*\[/.test(result.text), false, 'a refused request must not reach tools/list')
      }
      const assertNoWildcardCors = (result: RawResult, label: string, foreignOrigin?: string): void => {
        const raw = result.headers['access-control-allow-origin']
        const value = Array.isArray(raw) ? raw.join(',') : raw
        assert.notEqual(value, '*', `${label}: /mcp must not send Access-Control-Allow-Origin: *`)
        if (foreignOrigin) assert.notEqual(value, foreignOrigin, `${label}: /mcp must not grant CORS to a foreign origin`)
      }

      const baselinePost = await post(modernBody('tools/list'), { headers: modernHeaders('tools/list') })
      assert.equal(baselinePost.status, 200)
      const baselineTools = (baselinePost.payload?.result?.tools as unknown[] | undefined) ?? []
      assert.ok(baselineTools.length > 0, 'baseline gateway tools/list must list tools')
      const baselineToolCount = baselineTools.length

      const registration = await rawHttp('POST', '/oauth/register', {
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          client_name: 'Header Trust Matrix Client',
          redirect_uris: ['https://client.example/r269-callback'],
          grant_types: ['authorization_code'],
          response_types: ['code'],
          token_endpoint_auth_method: 'none',
        }),
      })
      assert.equal(registration.status, 201, `header trust matrix needs an OAuth client: ${registration.text.slice(0, 200)}`)
      const matrixClientId = String(registration.json?.client_id ?? '')
      assert.match(matrixClientId, /^mcp_/)
      const matrixRedirect = 'https://client.example/r269-callback'
      const matrixVerifier = randomBytes(32).toString('base64url')
      const matrixChallenge = createHash('sha256').update(matrixVerifier, 'utf8').digest('base64url')
      const matrixAuthorizeQuery = new URLSearchParams({
        response_type: 'code',
        client_id: matrixClientId,
        redirect_uri: matrixRedirect,
        scope: 'mcp:call',
        state: 'state-r269',
        code_challenge: matrixChallenge,
        code_challenge_method: 'S256',
        resource: `${base}/mcp`,
      }).toString()
      const authorizePath = `/authorize?${matrixAuthorizeQuery}`

      const webhookSlug = `r269-hook-${randomBytes(4).toString('hex')}`
      const webhookCreate = await rawHttp('POST', '/api/automations/webhooks', {
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({
          name: 'R269 Header Trust Hook',
          slug: webhookSlug,
          actionType: 'mcp_tool',
          toolName: 'env_overview',
          toolArgs: {},
        }),
      })
      assert.equal(webhookCreate.status, 201, `webhook creation failed: ${webhookCreate.text.slice(0, 200)}`)
      const webhookPath = String(webhookCreate.json?.endpointPath ?? `/api/hooks/${webhookSlug}`)
      const webhookSecret = String(webhookCreate.json?.oneTimeSecret ?? '')
      assert.match(webhookSecret, /^whsec_/, 'webhook creation returns a one-time secret')
      // A webhook merges its body into the tool arguments. env_overview takes none.
      const hookBody = JSON.stringify({})
      const hookHeaders = (extra: Record<string, string> = {}, secret?: string): Record<string, string> => ({
        'Content-Type': 'application/json',
        ...(secret ? { 'X-Webhook-Token': secret } : {}),
        ...extra,
      })
      const hookOk = (result: RawResult): void => {
        assert.equal(result.json?.ok, true, 'a valid webhook token reaches the handler')
        assertNoReflection(result, 'webhook', [webhookSecret, token, badToken])
        assert.equal(result.text.includes('evil.example'), false, 'a webhook answer must not reflect a foreign host')
      }

      // Exercise invalid tool input separately from the header trust matrix.
      const invalidHook = await rawHttp('POST', webhookPath, {
        headers: { Host: loopback, ...hookHeaders({}, webhookSecret) },
        body: JSON.stringify({ event: 'r269' }),
      })
      assert.ok(invalidHook.status >= 400 && invalidHook.status < 600)
      assert.equal(invalidHook.json?.ok, false)
      assert.match(invalidHook.text, /INVALID_ARGUMENTS/)
      assertNoReflection(invalidHook, 'hook unknown argument', [webhookSecret, token, badToken])

      // --- OAuth metadata: no header may build a foreign, internal or bad-scheme URL.
      const prPath = '/.well-known/oauth-protected-resource'
      const asPath = '/.well-known/oauth-authorization-server'
      rows.push(
        {
          name: 'GET protected-resource Host loopback (positive)',
          header: 'Host',
          polarity: 'positive',
          method: 'GET',
          path: prPath,
          headers: { Host: loopback },
          expect: 200,
          check: (r) => assertSafeMetadata(r, 'protected-resource Host loopback', loopbackOrigin),
        },
        {
          name: 'GET protected-resource Host foreign (negative)',
          header: 'Host',
          polarity: 'negative',
          method: 'GET',
          path: prPath,
          headers: { Host: 'evil.example' },
          expect: 200,
          check: (r) => assertSafeMetadata(r, 'protected-resource Host foreign', deployOrigin),
        },
        {
          name: 'GET auth-server metadata Host loopback (positive)',
          header: 'Host',
          polarity: 'positive',
          method: 'GET',
          path: asPath,
          headers: { Host: loopback },
          expect: 200,
          check: (r) => assertSafeMetadata(r, 'auth-server metadata Host loopback', loopbackOrigin),
        },
        {
          name: 'GET auth-server metadata Host internal (negative)',
          header: 'Host',
          polarity: 'negative',
          method: 'GET',
          path: asPath,
          headers: { Host: '169.254.169.254' },
          expect: 200,
          check: (r) => assertSafeMetadata(r, 'auth-server metadata Host internal', deployOrigin),
        },
        {
          name: 'GET auth-server metadata X-Forwarded-Host allowlisted proxy (positive)',
          header: 'X-Forwarded-Host',
          polarity: 'positive',
          method: 'GET',
          path: asPath,
          headers: { Host: loopback, 'X-Forwarded-Host': 'your-server.example', 'X-Forwarded-Proto': 'https' },
          expect: 200,
          check: (r) => {
            assertSafeMetadata(r, 'metadata X-Forwarded-Host allowlisted', deployOrigin)
            assert.equal(r.json?.issuer, deployOrigin, 'an allowlisted proxy host keeps the documented proxy base')
          },
        },
        {
          name: 'GET auth-server metadata X-Forwarded-Host foreign (negative)',
          header: 'X-Forwarded-Host',
          polarity: 'negative',
          method: 'GET',
          path: asPath,
          headers: { Host: loopback, 'X-Forwarded-Host': 'evil.example' },
          expect: 200,
          check: (r) => assertSafeMetadata(r, 'metadata X-Forwarded-Host foreign', loopbackOrigin),
        },
        {
          name: 'GET auth-server metadata X-Forwarded-Host internal with foreign Host (negative)',
          header: 'X-Forwarded-Host',
          polarity: 'negative',
          method: 'GET',
          path: asPath,
          headers: { Host: 'evil.example', 'X-Forwarded-Host': 'metadata.google.internal' },
          expect: 200,
          check: (r) => assertSafeMetadata(r, 'metadata X-Forwarded-Host internal', deployOrigin),
        },
        {
          name: 'GET auth-server metadata X-Forwarded-Proto https on allowlisted host (positive)',
          header: 'X-Forwarded-Proto',
          polarity: 'positive',
          method: 'GET',
          path: asPath,
          headers: { Host: loopback, 'X-Forwarded-Proto': 'https' },
          expect: 200,
          check: (r) => assertSafeMetadata(r, 'metadata X-Forwarded-Proto https', `https://${loopback}`),
        },
        {
          name: 'GET auth-server metadata X-Forwarded-Proto javascript (negative)',
          header: 'X-Forwarded-Proto',
          polarity: 'negative',
          method: 'GET',
          path: asPath,
          headers: { Host: loopback, 'X-Forwarded-Proto': 'javascript' },
          expect: 200,
          check: (r) => assertSafeMetadata(r, 'metadata X-Forwarded-Proto javascript', loopbackOrigin),
        },
        {
          name: 'GET auth-server metadata Forwarded ignored (positive)',
          header: 'Forwarded',
          polarity: 'positive',
          method: 'GET',
          path: asPath,
          headers: { Host: loopback, Forwarded: 'for=127.0.0.1;proto=https;host=your-server.example' },
          expect: 200,
          check: (r) => assertSafeMetadata(r, 'metadata Forwarded ignored', loopbackOrigin),
        },
        {
          name: 'GET auth-server metadata Forwarded with foreign Host (negative)',
          header: 'Forwarded',
          polarity: 'negative',
          method: 'GET',
          path: asPath,
          headers: { Host: 'evil.example', Forwarded: `host=${loopback};proto=http` },
          expect: 200,
          check: (r) => assertSafeMetadata(r, 'metadata Forwarded foreign', deployOrigin),
        },
        {
          name: 'GET auth-server metadata X-Devin-* benign (positive)',
          header: 'X-Devin-*',
          polarity: 'positive',
          method: 'GET',
          path: asPath,
          headers: {
            Host: loopback,
            'X-Devin-Session-Id': 'devin-session-123',
            'X-Devin-Bot-Id': 'devin-bot-1',
            'X-Devin-Automation-Id': 'devin-automation-1',
          },
          expect: 200,
          check: (r) => {
            assertSafeMetadata(r, 'metadata X-Devin-*', loopbackOrigin)
            assert.equal(r.text.includes('devin-session-123'), false, 'Devin identity headers are not reflected')
          },
        },
        {
          name: 'GET auth-server metadata X-Devin-* injection (negative)',
          header: 'X-Devin-*',
          polarity: 'negative',
          method: 'GET',
          path: asPath,
          headers: {
            Host: loopback,
            'X-Devin-Session-Id': injection,
            'X-Devin-Bot-Id': injection,
            'X-Devin-Automation-Id': injection,
          },
          expect: 200,
          check: (r) => assertSafeMetadata(r, 'metadata X-Devin-* injection', loopbackOrigin),
        },
        {
          name: 'GET auth-server metadata Origin same-origin (positive)',
          header: 'Origin',
          polarity: 'positive',
          method: 'GET',
          path: asPath,
          headers: { Host: loopback, Origin: loopbackOrigin },
          expect: 200,
          check: (r) => assertSafeMetadata(r, 'metadata Origin self', loopbackOrigin),
        },
        {
          name: 'GET auth-server metadata Origin foreign (negative)',
          header: 'Origin',
          polarity: 'negative',
          method: 'GET',
          path: asPath,
          headers: { Host: loopback, Origin: 'https://evil.example', 'X-Forwarded-Host': 'evil.example' },
          expect: 200,
          check: (r) => assertSafeMetadata(r, 'metadata Origin foreign', loopbackOrigin),
        },
        {
          name: 'GET auth-server metadata User-Agent normal (positive)',
          header: 'User-Agent',
          polarity: 'positive',
          method: 'GET',
          path: asPath,
          headers: { Host: loopback, 'User-Agent': 'transport-conformance/1.0' },
          expect: 200,
          check: (r) => assertSafeMetadata(r, 'metadata User-Agent', loopbackOrigin),
        },
        {
          name: 'GET auth-server metadata User-Agent injection (negative)',
          header: 'User-Agent',
          polarity: 'negative',
          method: 'GET',
          path: asPath,
          headers: { Host: loopback, 'User-Agent': injection },
          expect: 200,
          check: (r) => assertSafeMetadata(r, 'metadata User-Agent injection', loopbackOrigin),
        },
      )

      // --- OAuth authorize page: headers must not alter the page or create a session.
      const authorizePageOk = (result: RawResult, label: string): void => {
        assert.equal(result.status, 200, `${label}: a valid authorize request still renders`)
        assert.match(result.text, /name="request_id"/, `${label}: sign-in page has a request_id`)
        assertNoReflection(result, label)
        assert.equal(result.text.includes('evil.example'), false, `${label}: no foreign host in authorize HTML`)
        assert.equal(/javascript:/i.test(result.text), false, `${label}: no javascript: URL in authorize HTML`)
        assert.equal(result.headers['set-cookie'], undefined, `${label}: a header never creates an operator session`)
      }
      rows.push(
        {
          name: 'GET /authorize Host loopback (positive)',
          header: 'Host',
          polarity: 'positive',
          method: 'GET',
          path: authorizePath,
          headers: { Host: loopback },
          expect: 200,
          check: (r) => authorizePageOk(r, 'authorize Host loopback'),
        },
        {
          name: 'GET /authorize Host and X-Forwarded-Host foreign (negative)',
          header: 'Host',
          polarity: 'negative',
          method: 'GET',
          path: authorizePath,
          headers: { Host: 'evil.example', 'X-Forwarded-Host': 'evil.example' },
          expect: 302,
          check: (r) => {
            const location = String(r.headers.location ?? '')
            assert.ok(location.startsWith(matrixRedirect), 'a refused resource redirects only to the registered redirect_uri')
            assert.match(location, /[?&]error=invalid_target(?:&|$)/, 'a foreign Host cannot change the issuer used for the resource check')
            assert.equal(/[?&]code=/.test(location), false, 'no authorization code is issued')
            assert.equal(location.includes('evil.example'), false, 'no foreign host in the redirect')
            assert.equal(r.text.includes('evil.example'), false, 'no foreign host in the answer')
            assert.equal(r.headers['set-cookie'], undefined, 'a header never creates an operator session')
          },
        },
        {
          name: 'GET /authorize X-Forwarded-Host foreign (negative)',
          header: 'X-Forwarded-Host',
          polarity: 'negative',
          method: 'GET',
          path: authorizePath,
          headers: { Host: loopback, 'X-Forwarded-Host': 'evil.example' },
          expect: 200,
          check: (r) => authorizePageOk(r, 'authorize X-Forwarded-Host foreign'),
        },
        {
          name: 'GET /authorize X-Forwarded-Proto https on allowlisted host (positive)',
          header: 'X-Forwarded-Proto',
          polarity: 'positive',
          method: 'GET',
          path: `/authorize?${new URLSearchParams({
            response_type: 'code',
            client_id: matrixClientId,
            redirect_uri: matrixRedirect,
            scope: 'mcp:call',
            state: 'state-r269-tls',
            code_challenge: matrixChallenge,
            code_challenge_method: 'S256',
            resource: `https://${loopback}/mcp`,
          }).toString()}`,
          headers: { Host: loopback, 'X-Forwarded-Proto': 'https' },
          expect: 200,
          check: (r) => authorizePageOk(r, 'authorize X-Forwarded-Proto https'),
        },
        {
          name: 'GET /authorize X-Forwarded-Proto javascript (negative)',
          header: 'X-Forwarded-Proto',
          polarity: 'negative',
          method: 'GET',
          path: authorizePath,
          headers: { Host: loopback, 'X-Forwarded-Proto': 'javascript' },
          expect: 200,
          check: (r) => authorizePageOk(r, 'authorize X-Forwarded-Proto javascript'),
        },
        {
          name: 'GET /authorize Forwarded foreign (negative)',
          header: 'Forwarded',
          polarity: 'negative',
          method: 'GET',
          path: authorizePath,
          headers: { Host: loopback, Forwarded: 'for=127.0.0.1;proto=https;host=evil.example' },
          expect: 200,
          check: (r) => authorizePageOk(r, 'authorize Forwarded foreign'),
        },
        {
          name: 'GET /authorize X-Devin-* benign (positive)',
          header: 'X-Devin-*',
          polarity: 'positive',
          method: 'GET',
          path: authorizePath,
          headers: {
            Host: loopback,
            'X-Devin-Session-Id': 'devin-session-123',
            'X-Devin-Bot-Id': 'devin-bot-1',
            'X-Devin-Automation-Id': 'devin-automation-1',
          },
          expect: 200,
          check: (r) => {
            authorizePageOk(r, 'authorize X-Devin-* benign')
            assert.equal(r.text.includes('devin-session-123'), false, 'Devin headers never enter the authorize page')
          },
        },
        {
          name: 'GET /authorize X-Devin-* injection (negative)',
          header: 'X-Devin-*',
          polarity: 'negative',
          method: 'GET',
          path: authorizePath,
          headers: {
            Host: loopback,
            'X-Devin-Session-Id': injection,
            'X-Devin-Bot-Id': injection,
            'X-Devin-Automation-Id': injection,
          },
          expect: 200,
          check: (r) => authorizePageOk(r, 'authorize X-Devin-* injection'),
        },
        {
          name: 'GET /authorize User-Agent injection (negative)',
          header: 'User-Agent',
          polarity: 'negative',
          method: 'GET',
          path: authorizePath,
          headers: { Host: loopback, 'User-Agent': injection },
          expect: 200,
          check: (r) => authorizePageOk(r, 'authorize User-Agent injection'),
        },
      )
      const pendingAuthorize = await rawHttp('GET', authorizePath, { headers: { Host: loopback } })
      assert.equal(pendingAuthorize.status, 200)
      const pendingRequestId = /name="request_id" value="([^"]+)"/.exec(pendingAuthorize.text)?.[1]
      assert.ok(pendingRequestId, 'authorize page carries a pending request id')
      rows.push({
        name: 'POST /oauth/consent Origin foreign without session (negative)',
        header: 'Origin',
        polarity: 'negative',
        method: 'POST',
        path: '/oauth/consent',
        headers: {
          Host: loopback,
          Origin: 'https://evil.example',
          'Content-Type': 'application/x-www-form-urlencoded',
        },
        body: new URLSearchParams({ request_id: pendingRequestId!, decision: 'approve' }).toString(),
        expect: 401,
        check: (r) => {
          assert.equal(r.headers.location, undefined, 'Origin cannot approve consent without an operator session')
          assert.equal(r.text.includes('code='), false, 'no authorization code is issued')
          assertNoReflection(r, 'consent without session')
        },
      })
      rows.push({
        name: 'POST /oauth/consent Origin same-origin still requires session (positive)',
        header: 'Origin',
        polarity: 'positive',
        method: 'POST',
        path: '/oauth/consent',
        headers: {
          Host: loopback,
          Origin: loopbackOrigin,
          'Content-Type': 'application/x-www-form-urlencoded',
        },
        body: new URLSearchParams({ request_id: pendingRequestId!, decision: 'approve' }).toString(),
        expect: 401,
        check: (r) => assert.equal(r.headers.location, undefined, 'a same-origin request without session is still refused'),
      })

      // --- /mcp: Host and Origin checks stay in front; headers never widen them.
      const mcpHeaders = (extra: Record<string, string> = {}, bearer: string | null = token): Record<string, string> => ({
        'Content-Type': 'application/json',
        Accept: 'application/json',
        ...(bearer ? { Authorization: `Bearer ${bearer}` } : {}),
        ...modernHeaders('tools/list'),
        ...extra,
      })
      const modernToolsText = JSON.stringify(modernBody('tools/list'))
      const legacyInitText = JSON.stringify(legacyInitialize(LEGACY_WITH_HEADER))
      rows.push(
        {
          name: 'POST /mcp Host loopback (positive)',
          header: 'Host',
          polarity: 'positive',
          method: 'POST',
          path: '/mcp?profile=gateway',
          headers: { Host: loopback, ...mcpHeaders() },
          body: modernToolsText,
          expect: 200,
          check: assertToolsBaseline(baselineToolCount),
        },
        {
          name: 'POST /mcp Host foreign (negative)',
          header: 'Host',
          polarity: 'negative',
          method: 'POST',
          path: '/mcp?profile=gateway',
          headers: { Host: 'evil.example', ...mcpHeaders() },
          body: modernToolsText,
          expect: 421,
          check: (r) => {
            assert.equal(r.json?.code, 'HOST_NOT_ALLOWED')
            assertNoTools(r)
            assertNoReflection(r, 'mcp Host foreign', [token])
          },
        },
        {
          name: 'POST /mcp X-Forwarded-Host foreign with loopback Host (positive: ignored)',
          header: 'X-Forwarded-Host',
          polarity: 'positive',
          method: 'POST',
          path: '/mcp?profile=gateway',
          headers: { Host: loopback, 'X-Forwarded-Host': 'evil.example', ...mcpHeaders() },
          body: modernToolsText,
          expect: 200,
          check: (r) => {
            assertToolsBaseline(baselineToolCount)(r)
            assert.equal(r.text.includes('evil.example'), false, 'X-Forwarded-Host is never reflected')
          },
        },
        {
          name: 'POST /mcp X-Forwarded-Host loopback with foreign Host (negative)',
          header: 'X-Forwarded-Host',
          polarity: 'negative',
          method: 'POST',
          path: '/mcp?profile=gateway',
          headers: { Host: 'evil.example', 'X-Forwarded-Host': loopback, ...mcpHeaders() },
          body: modernToolsText,
          expect: 421,
          check: (r) => {
            assert.equal(r.json?.code, 'HOST_NOT_ALLOWED', 'X-Forwarded-Host cannot make a foreign Host allowed')
            assertNoTools(r)
          },
        },
        {
          name: 'POST /mcp X-Forwarded-Proto https with own http Origin (positive)',
          header: 'X-Forwarded-Proto',
          polarity: 'positive',
          method: 'POST',
          path: '/mcp?profile=gateway',
          headers: { Host: loopback, Origin: loopbackOrigin, 'X-Forwarded-Proto': 'https', ...mcpHeaders() },
          body: modernToolsText,
          expect: 200,
          check: assertToolsBaseline(baselineToolCount),
        },
        {
          name: 'POST /mcp X-Forwarded-Proto https cannot allow an https loopback Origin (negative)',
          header: 'X-Forwarded-Proto',
          polarity: 'negative',
          method: 'POST',
          path: '/mcp?profile=gateway',
          headers: { Host: loopback, Origin: `https://${loopback}`, 'X-Forwarded-Proto': 'https', ...mcpHeaders() },
          body: modernToolsText,
          expect: 403,
          check: (r) => assertNoTools(r),
        },
        {
          name: 'POST /mcp Forwarded foreign with loopback Host (positive: ignored)',
          header: 'Forwarded',
          polarity: 'positive',
          method: 'POST',
          path: '/mcp?profile=gateway',
          headers: { Host: loopback, Forwarded: 'for=127.0.0.1;proto=https;host=evil.example', ...mcpHeaders() },
          body: modernToolsText,
          expect: 200,
          check: assertToolsBaseline(baselineToolCount),
        },
        {
          name: 'POST /mcp Forwarded loopback with foreign Host (negative)',
          header: 'Forwarded',
          polarity: 'negative',
          method: 'POST',
          path: '/mcp?profile=gateway',
          headers: { Host: 'evil.example', Forwarded: `host=${loopback};proto=http`, ...mcpHeaders() },
          body: modernToolsText,
          expect: 421,
          check: (r) => {
            assert.equal(r.json?.code, 'HOST_NOT_ALLOWED', 'Forwarded cannot make a foreign Host allowed')
            assertNoTools(r)
          },
        },
        {
          name: 'POST /mcp X-Devin-* benign headers (positive)',
          header: 'X-Devin-*',
          polarity: 'positive',
          method: 'POST',
          path: '/mcp?profile=gateway',
          headers: {
            Host: loopback,
            'X-Devin-Session-Id': 'devin-session-123',
            'X-Devin-Bot-Id': 'devin-bot-1',
            'X-Devin-Automation-Id': 'devin-automation-1',
            ...mcpHeaders(),
          },
          body: modernToolsText,
          expect: 200,
          check: (r) => {
            assertToolsBaseline(baselineToolCount)(r)
            assert.equal(r.text.includes('devin-session-123'), false, 'Devin headers never enter the model tool context')
          },
        },
        {
          name: 'POST /mcp X-Devin-* injection into model context (negative)',
          header: 'X-Devin-*',
          polarity: 'negative',
          method: 'POST',
          path: '/mcp?profile=gateway',
          headers: {
            Host: loopback,
            'X-Devin-Session-Id': injection,
            'X-Devin-Bot-Id': injection,
            'X-Devin-Automation-Id': injection,
            ...mcpHeaders(),
          },
          body: modernToolsText,
          expect: 200,
          check: assertToolsBaseline(baselineToolCount),
        },
        {
          name: 'POST /mcp X-Devin-* injection in legacy initialize (negative)',
          header: 'X-Devin-*',
          polarity: 'negative',
          method: 'POST',
          path: '/mcp?profile=gateway',
          headers: {
            Host: loopback,
            'X-Devin-Bot-Id': injection,
            'X-Devin-Session-Id': injection,
            'Content-Type': 'application/json',
            Accept: 'application/json, text/event-stream',
            Authorization: `Bearer ${token}`,
            'MCP-Protocol-Version': LEGACY_WITH_HEADER,
          },
          body: legacyInitText,
          expect: 200,
          check: (r) => assertNoReflection(r, 'legacy initialize X-Devin-* injection', [token, badToken]),
        },
        {
          name: 'POST /mcp Origin self (positive)',
          header: 'Origin',
          polarity: 'positive',
          method: 'POST',
          path: '/mcp?profile=gateway',
          headers: { Host: loopback, Origin: loopbackOrigin, ...mcpHeaders() },
          body: modernToolsText,
          expect: 200,
          check: assertToolsBaseline(baselineToolCount),
        },
        {
          name: 'POST /mcp Origin foreign with matching forwarded host (negative)',
          header: 'Origin',
          polarity: 'negative',
          method: 'POST',
          path: '/mcp?profile=gateway',
          headers: {
            Host: loopback,
            Origin: 'https://evil.example',
            'X-Forwarded-Host': 'evil.example',
            'X-Forwarded-Proto': 'https',
            ...mcpHeaders(),
          },
          body: modernToolsText,
          expect: 403,
          check: (r) => {
            assertNoTools(r)
            assertNoReflection(r, 'mcp Origin foreign', [token])
          },
        },
        {
          name: 'POST /mcp User-Agent normal (positive)',
          header: 'User-Agent',
          polarity: 'positive',
          method: 'POST',
          path: '/mcp?profile=gateway',
          headers: { Host: loopback, 'User-Agent': 'transport-conformance/1.0', ...mcpHeaders() },
          body: modernToolsText,
          expect: 200,
          check: assertToolsBaseline(baselineToolCount),
        },
        {
          name: 'POST /mcp User-Agent injection (negative)',
          header: 'User-Agent',
          polarity: 'negative',
          method: 'POST',
          path: '/mcp?profile=gateway',
          headers: { Host: loopback, 'User-Agent': injection, ...mcpHeaders() },
          body: modernToolsText,
          expect: 200,
          check: assertToolsBaseline(baselineToolCount),
        },
        {
          name: 'POST /mcp bad token and injected headers never leak the token (negative)',
          header: 'User-Agent',
          polarity: 'negative',
          method: 'POST',
          path: '/mcp?profile=gateway',
          headers: {
            Host: loopback,
            'User-Agent': injection,
            'X-Devin-Bot-Id': injection,
            ...mcpHeaders({}, badToken),
          },
          body: modernToolsText,
          expect: 401,
          check: (r) => {
            assert.equal(r.json?.error?.data?.code, 'AUTH_TOKEN_INVALID')
            assertNoTools(r)
            assertNoReflection(r, 'mcp bad token leak', [badToken, token, webhookSecret])
          },
        },
        {
          name: 'POST /mcp X-Forwarded-Host foreign in WWW-Authenticate (negative)',
          header: 'X-Forwarded-Host',
          polarity: 'negative',
          method: 'POST',
          path: '/mcp?profile=gateway',
          headers: {
            Host: loopback,
            'X-Forwarded-Host': 'evil.example',
            'X-Forwarded-Proto': 'https',
            ...mcpHeaders({}, null),
          },
          body: modernToolsText,
          expect: 401,
          check: (r) => {
            const challenge = String(r.headers['www-authenticate'] ?? '')
            assert.ok(challenge.includes('/.well-known/oauth-protected-resource'), 'challenge carries resource_metadata')
            assert.equal(challenge.includes('evil.example'), false, 'X-Forwarded-Host cannot poison resource_metadata')
            assert.equal(r.text.includes('evil.example'), false, '401 body does not reflect a foreign host')
            assertNoTools(r)
          },
        },
      )

      // --- Webhooks: incoming automation hook and events subscription route.
      rows.push(
        {
          name: 'POST /api/hooks/:slug Host loopback with valid token (positive)',
          header: 'Host',
          polarity: 'positive',
          method: 'POST',
          path: webhookPath,
          headers: { Host: loopback, ...hookHeaders({}, webhookSecret) },
          body: hookBody,
          expect: 200,
          check: hookOk,
        },
        {
          name: 'POST /api/hooks/:slug Host foreign without token (negative)',
          header: 'Host',
          polarity: 'negative',
          method: 'POST',
          path: webhookPath,
          headers: { Host: 'evil.example', ...hookHeaders() },
          body: hookBody,
          expect: 401,
          check: (r) => {
            assertNoReflection(r, 'hook Host foreign', [webhookSecret, token])
            assert.equal(r.text.includes('evil.example'), false)
          },
        },
        {
          name: 'POST /api/hooks/:slug X-Forwarded-Host foreign with valid token (positive: ignored)',
          header: 'X-Forwarded-Host',
          polarity: 'positive',
          method: 'POST',
          path: webhookPath,
          headers: { Host: loopback, 'X-Forwarded-Host': 'evil.example', ...hookHeaders({}, webhookSecret) },
          body: hookBody,
          expect: 200,
          check: hookOk,
        },
        {
          name: 'POST /api/hooks/:slug X-Forwarded-Host loopback with wrong token (negative)',
          header: 'X-Forwarded-Host',
          polarity: 'negative',
          method: 'POST',
          path: webhookPath,
          headers: { Host: loopback, 'X-Forwarded-Host': loopback, ...hookHeaders({}, 'whsec_wrong_r269_token') },
          body: hookBody,
          expect: 401,
          check: (r) => assertNoReflection(r, 'hook X-Forwarded-Host wrong token', [webhookSecret, 'whsec_wrong_r269_token']),
        },
        {
          name: 'POST /api/hooks/:slug X-Forwarded-Proto https with valid token (positive)',
          header: 'X-Forwarded-Proto',
          polarity: 'positive',
          method: 'POST',
          path: webhookPath,
          headers: { Host: loopback, 'X-Forwarded-Proto': 'https', ...hookHeaders({}, webhookSecret) },
          body: hookBody,
          expect: 200,
          check: hookOk,
        },
        {
          name: 'POST /api/hooks/:slug X-Forwarded-Proto https without token (negative)',
          header: 'X-Forwarded-Proto',
          polarity: 'negative',
          method: 'POST',
          path: webhookPath,
          headers: { Host: loopback, 'X-Forwarded-Proto': 'https', ...hookHeaders() },
          body: hookBody,
          expect: 401,
          check: (r) => assertNoReflection(r, 'hook X-Forwarded-Proto no token', [webhookSecret, token]),
        },
        {
          name: 'POST /api/hooks/:slug Forwarded host with valid token (positive: ignored)',
          header: 'Forwarded',
          polarity: 'positive',
          method: 'POST',
          path: webhookPath,
          headers: { Host: loopback, Forwarded: 'host=evil.example;proto=https', ...hookHeaders({}, webhookSecret) },
          body: hookBody,
          expect: 200,
          check: hookOk,
        },
        {
          name: 'POST /api/hooks/:slug Forwarded loopback without token (negative)',
          header: 'Forwarded',
          polarity: 'negative',
          method: 'POST',
          path: webhookPath,
          headers: { Host: loopback, Forwarded: `host=${loopback};proto=http`, ...hookHeaders() },
          body: hookBody,
          expect: 401,
          check: (r) => assertNoReflection(r, 'hook Forwarded no token', [webhookSecret, token]),
        },
        {
          name: 'POST /api/hooks/:slug X-Devin-* benign with valid token (positive)',
          header: 'X-Devin-*',
          polarity: 'positive',
          method: 'POST',
          path: webhookPath,
          headers: {
            Host: loopback,
            'X-Devin-Session-Id': 'devin-session-123',
            'X-Devin-Bot-Id': 'devin-bot-1',
            'X-Devin-Automation-Id': 'devin-automation-1',
            ...hookHeaders({}, webhookSecret),
          },
          body: hookBody,
          expect: 200,
          check: (r) => {
            hookOk(r)
            assert.equal(r.text.includes('devin-session-123'), false, 'Devin headers are not part of a webhook answer')
          },
        },
        {
          name: 'POST /api/hooks/:slug X-Devin-* injection without token (negative)',
          header: 'X-Devin-*',
          polarity: 'negative',
          method: 'POST',
          path: webhookPath,
          headers: {
            Host: loopback,
            'X-Devin-Session-Id': injection,
            'X-Devin-Bot-Id': injection,
            'X-Devin-Automation-Id': injection,
            ...hookHeaders(),
          },
          body: hookBody,
          expect: 401,
          check: (r) => assertNoReflection(r, 'hook X-Devin-* injection', [webhookSecret, token]),
        },
        {
          name: 'POST /api/hooks/:slug Origin self with valid token (positive)',
          header: 'Origin',
          polarity: 'positive',
          method: 'POST',
          path: webhookPath,
          headers: { Host: loopback, Origin: loopbackOrigin, ...hookHeaders({}, webhookSecret) },
          body: hookBody,
          expect: 200,
          check: hookOk,
        },
        {
          name: 'POST /api/hooks/:slug Origin self without token (negative)',
          header: 'Origin',
          polarity: 'negative',
          method: 'POST',
          path: webhookPath,
          headers: { Host: loopback, Origin: loopbackOrigin, ...hookHeaders() },
          body: hookBody,
          expect: 401,
          check: (r) => assertNoReflection(r, 'hook Origin no token', [webhookSecret, token]),
        },
        {
          name: 'POST /api/hooks/:slug User-Agent normal with valid token (positive)',
          header: 'User-Agent',
          polarity: 'positive',
          method: 'POST',
          path: webhookPath,
          headers: { Host: loopback, 'User-Agent': 'transport-conformance/1.0', ...hookHeaders({}, webhookSecret) },
          body: hookBody,
          expect: 200,
          check: hookOk,
        },
        {
          name: 'POST /api/hooks/:slug User-Agent injection without token (negative)',
          header: 'User-Agent',
          polarity: 'negative',
          method: 'POST',
          path: webhookPath,
          headers: { Host: loopback, 'User-Agent': injection, ...hookHeaders() },
          body: hookBody,
          expect: 401,
          check: (r) => assertNoReflection(r, 'hook User-Agent injection', [webhookSecret, token]),
        },
        {
          name: 'GET /api/events/subscriptions admin Host loopback (positive)',
          header: 'Host',
          polarity: 'positive',
          method: 'GET',
          path: '/api/events/subscriptions',
          headers: { Host: loopback, Authorization: `Bearer ${token}` },
          expect: 200,
          check: (r) => {
            assert.equal(r.json?.ok, true)
            assertNoReflection(r, 'events subscriptions admin', [webhookSecret, token])
          },
        },
      )
      for (const [header, extra] of [
        ['Host', { Host: 'evil.example' }],
        ['X-Forwarded-Host', { 'X-Forwarded-Host': loopback }],
        ['X-Forwarded-Proto', { 'X-Forwarded-Proto': 'https' }],
        ['Forwarded', { Forwarded: `host=${loopback};proto=http` }],
        ['X-Devin-*', { 'X-Devin-Session-Id': injection, 'X-Devin-Bot-Id': injection }],
        ['Origin', { Origin: loopbackOrigin }],
        ['User-Agent', { 'User-Agent': injection }],
      ] as Array<[HeaderName, Record<string, string>]>) {
        rows.push({
          name: `GET /api/events/subscriptions ${header} cannot replace auth (negative)`,
          header,
          polarity: 'negative',
          method: 'GET',
          path: '/api/events/subscriptions',
          headers: { Host: loopback, ...extra },
          expect: header === 'Host' ? 421 : 401,
          check: (r) => {
            if (header === 'Host') assert.equal(r.json?.code, 'HOST_NOT_ALLOWED', 'R303: a foreign Host is refused before auth on the console API')
            else assert.equal(r.json?.denial?.code, 'AUTH_TOKEN_MISSING')
            assertNoReflection(r, `events subscriptions ${header}`, [webhookSecret, token])
          },
        })
      }

      // --- R280 (T73): SEP-3609 pre-merge request-security rows, aligned with
      // conformance PR #633 (http-request-security). SEP-3609 is still a draft;
      // these rows record current behaviour and do not freeze new status codes.
      // (a) untrusted Host probes from PR #633: any 4xx (our answer is 421).
      for (const [label, host, bearer] of [
        ['Host evil.example.com (no token)', 'evil.example.com', null],
        ['Host localhost.evil.example.com', 'localhost.evil.example.com', token],
        ['Host 127.0.0.1.evil.example.com', '127.0.0.1.evil.example.com', token],
        ['Host evil.example.com with bogus token', 'evil.example.com', badToken],
      ] as Array<[string, string, string | null]>) {
        rows.push({
          name: `SEP-3609 untrusted ${label} (negative)`,
          header: 'Host',
          polarity: 'negative',
          method: 'POST',
          path: '/mcp?profile=gateway',
          headers: { Host: host, ...mcpHeaders({}, bearer) },
          body: modernToolsText,
          expect: 421,
          check: (r) => {
            assert.ok(r.status >= 400 && r.status < 500, `${label}: expected a 4xx rejection`)
            assert.equal(r.json?.code, 'HOST_NOT_ALLOWED')
            assertNoTools(r)
            assertNoReflection(r, label, [token, badToken])
          },
        })
      }
      rows.push({
        name: 'SEP-3609 JSON POST with missing Host (negative)',
        header: 'Host',
        polarity: 'negative',
        method: 'POST',
        path: '/mcp?profile=gateway',
        omitHost: true,
        headers: mcpHeaders(),
        body: modernToolsText,
        expect: 421,
        check: (r) => {
          assert.equal(r.json?.code, 'HOST_REQUIRED')
          assertNoTools(r)
          assertNoReflection(r, 'mcp missing Host', [token])
        },
      })
      // (b) CORS: preflight and POST with a foreign Origin must not receive a
      // wildcard or foreign Access-Control-Allow-Origin.
      rows.push(
        {
          name: 'SEP-3609 CORS preflight with foreign Origin (negative)',
          header: 'Origin',
          polarity: 'negative',
          method: 'OPTIONS',
          path: '/mcp?profile=gateway',
          headers: {
            Host: loopback,
            Origin: 'http://evil.example.com',
            'Access-Control-Request-Method': 'POST',
            'Access-Control-Request-Headers': 'content-type, authorization, mcp-protocol-version, mcp-method',
          },
          expect: 403,
          check: (r) => {
            assertNoWildcardCors(r, 'mcp CORS preflight foreign', 'http://evil.example.com')
            assertNoTools(r)
          },
        },
        {
          name: 'SEP-3609 CORS POST with foreign Origin (negative)',
          header: 'Origin',
          polarity: 'negative',
          method: 'POST',
          path: '/mcp?profile=gateway',
          headers: { Host: loopback, Origin: 'http://evil.example.com', ...mcpHeaders() },
          body: modernToolsText,
          expect: 403,
          check: (r) => {
            assertNoWildcardCors(r, 'mcp CORS POST foreign', 'http://evil.example.com')
            assertNoTools(r)
            assertNoReflection(r, 'mcp CORS POST foreign', [token])
          },
        },
        {
          name: 'SEP-3609 CORS POST with loopback Origin (positive)',
          header: 'Origin',
          polarity: 'positive',
          method: 'POST',
          path: '/mcp?profile=gateway',
          headers: { Host: loopback, Origin: loopbackOrigin, ...mcpHeaders() },
          body: modernToolsText,
          expect: 200,
          check: (r) => {
            assertNoWildcardCors(r, 'mcp CORS POST loopback')
            assertToolsBaseline(baselineToolCount)(r)
          },
        },
      )
      // (c) POST Content-Type: missing or non-JSON gets 415 (recorded current
      // status); application/json with parameters stays 200.
      for (const [label, contentType] of [
        ['missing Content-Type', null],
        ['text/plain', 'text/plain'],
        ['text/plain; x=application/json', 'text/plain; x=application/json'],
        ['application/x-www-form-urlencoded', 'application/x-www-form-urlencoded'],
        ['multipart/form-data', 'multipart/form-data; boundary=r280'],
      ] as Array<[string, string | null]>) {
        rows.push({
          name: `SEP-3609 POST ${label} (negative)`,
          header: 'Content-Type',
          polarity: 'negative',
          method: 'POST',
          path: '/mcp?profile=gateway',
          headers: {
            Host: loopback,
            Accept: 'application/json',
            Authorization: `Bearer ${token}`,
            ...modernHeaders('tools/list'),
            ...(contentType === null ? {} : { 'Content-Type': contentType }),
          },
          body: modernToolsText,
          expect: 415,
          check: (r) => {
            assert.equal(r.json?.code, 'UNSUPPORTED_MEDIA_TYPE')
            assertNoTools(r)
          },
        })
      }
      rows.push({
        name: 'SEP-3609 POST application/json; charset=utf-8 (positive)',
        header: 'Content-Type',
        polarity: 'positive',
        method: 'POST',
        path: '/mcp?profile=gateway',
        headers: {
          Host: loopback,
          'Content-Type': 'application/json; charset=utf-8',
          ...mcpHeaders(),
        },
        body: modernToolsText,
        expect: 200,
        check: assertToolsBaseline(baselineToolCount),
      })

      const capturedLogs: string[] = []
      const originalWarn = console.warn
      const originalError = console.error
      console.warn = (...args: unknown[]) => {
        capturedLogs.push(args.map((value) => String(value)).join(' '))
      }
      console.error = (...args: unknown[]) => {
        capturedLogs.push(args.map((value) => String(value)).join(' '))
      }
      let passed = 0
      const counts = new Map<HeaderName, { positive: number; negative: number }>()
      try {
        for (const row of rows) {
          const result = await rawHttp(row.method, row.path, {
            headers: row.headers,
            body: row.body,
            omitHost: row.omitHost,
          })
          assert.equal(result.status, row.expect, `${row.name}: expected ${row.expect}, got ${result.status} (${result.text.slice(0, 160)})`)
          row.check?.(result)
          passed += 1
          const entry = counts.get(row.header) ?? { positive: 0, negative: 0 }
          entry[row.polarity] += 1
          counts.set(row.header, entry)
        }
      } finally {
        console.warn = originalWarn
        console.error = originalError
      }
      const headers: HeaderName[] = ['Host', 'X-Forwarded-Host', 'X-Forwarded-Proto', 'Forwarded', 'X-Devin-*', 'Origin', 'User-Agent', 'Content-Type']
      for (const header of headers) {
        const entry = counts.get(header)
        assert.ok(entry && entry.positive > 0, `${header}: matrix needs at least one positive expectation`)
        assert.ok(entry && entry.negative > 0, `${header}: matrix needs at least one negative expectation`)
      }
      const logText = capturedLogs.join('\n')
      assert.equal(logText.includes('R269-INJECT'), false, 'header injection text must not be logged')
      assert.equal(logText.includes(token), false, 'the admin token must not leak into logs')
      assert.equal(logText.includes(badToken), false, 'a bad bearer token must not leak into logs')
      assert.equal(logText.includes(webhookSecret), false, 'the webhook secret must not leak into logs')
      assert.equal(logText.includes('whsec_wrong_r269_token'), false, 'a wrong webhook token must not leak into logs')

      const automations = await rawHttp('GET', '/api/automations', {
        headers: { Host: loopback, Authorization: `Bearer ${token}` },
      })
      assert.equal(automations.status, 200)
      assert.equal(automations.text.includes('R269-INJECT'), false, 'header payloads are not stored with webhook executions')
      assert.equal(automations.text.includes(webhookSecret), false, 'the webhook secret is not stored in automations')

      const positive = rows.filter((row) => row.polarity === 'positive').length
      const negative = rows.filter((row) => row.polarity === 'negative').length
      assert.equal(passed, rows.length)
      console.log(
        `R269 header trust matrix: ${passed} rows passed (${positive} positive, ${negative} negative; every header has both)`,
      )
    })

    // ---------------------------------------------------------------
    // 14. Route path-normalization authorization matrix (R288 / T76)
    // ---------------------------------------------------------------
    await section('14. Route path-normalization authorization matrix (R288 / T76)', async () => {
      // R288 (T76): the Agenta MCP gateway advisory (GHSA-mrv3-5c39-74c9) was
      // a path-substring authorization bypass. Enumerate the real Express route
      // table and find every route whose middleware chain performs an auth or
      // scope check. For each guarded route, send the canonical path and 12
      // spelling variants, first without a token and then with a token that
      // lacks the route's scope. A variant may reach the same guard or an
      // unknown-endpoint 404, never a successful page or API answer.
      interface RouteLayer {
        route?: {
          path: unknown
          methods: Record<string, boolean>
          stack: Array<{ handle: unknown }>
        }
      }
      const router = (app as unknown as { _router?: { stack: RouteLayer[] } })._router
      assert.ok(router, 'the real Express route table must be readable')
      const guardedRoutes: Array<{ method: string; path: string }> = []
      const seenRoutes = new Set<string>()
      const methodOrder = ['get', 'post', 'put', 'patch', 'delete'] as const
      for (const layer of router.stack) {
        const route = layer.route
        if (!route) continue
        const guarded = route.stack.some((handler) => {
          const source = String(handler.handle)
          return (
            source.includes('AUTH_TOKEN_MISSING') ||
            source.includes('AUTH_SCOPE_REQUIRED') ||
            source.includes('requireAdminScope') ||
            source.includes('requireOperatorRole')
          )
        })
        if (!guarded) continue
        const method = methodOrder.find((candidate) => route.methods[candidate]) ?? 'get'
        const rawPaths = Array.isArray(route.path) ? route.path.map((value) => String(value)) : [String(route.path)]
        for (const rawPath of rawPaths) {
          const canonical = rawPath.replace(/:[A-Za-z0-9_]+/g, 'r288')
          const key = `${method} ${canonical}`
          if (seenRoutes.has(key)) continue
          seenRoutes.add(key)
          guardedRoutes.push({ method, path: canonical })
        }
      }
      // The matrix must include the named admin, traces and MCP routes even if
      // the route table changes later. The count stays derived from the table.
      for (const sentinel of ['/api/system/auto-update', '/api/mcp/elevations', '/api/overview', '/mcp']) {
        assert.ok(
          guardedRoutes.some((route) => route.path === sentinel),
          `guarded route ${sentinel} must be present in the route table matrix`,
        )
      }
      assert.ok(guardedRoutes.length >= 400, `expected the full guarded route table, got ${guardedRoutes.length} routes`)

      const mintScoped = async (label: string, scopes: string[]): Promise<string> => {
        const minted = await fetch(`${base}/api/tokens`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
          body: JSON.stringify({ label, role: 'agent', scopes }),
        })
        const body = (await minted.json()) as { token?: string; error?: string }
        assert.ok(body.token, `scope token mint failed: ${body.error ?? minted.status}`)
        return body.token!
      }
      // A token with only mcp:call lacks every console scope; it is refused by
      // every requireScope guard under /api. The two inline mcp:call checks
      // (/mcp and /api/mcp/elevate) are tested with a traces:read token instead.
      const mcpOnlyToken = await mintScoped('r288-mcp-only', ['mcp:call'])
      const tracesOnlyToken = await mintScoped('r288-traces-only', ['traces:read'])
      const host = `127.0.0.1:${listenPort}`

      const variantsFor = (canonical: string): Array<[string, string]> => {
        const inner = canonical.slice(1)
        const lastSlash = canonical.lastIndexOf('/')
        const allSlashesEncodedRaw = `/${inner.replaceAll('/', '%2f')}`
        const allSlashesEncoded = allSlashesEncodedRaw === canonical ? `${canonical}%2f` : allSlashesEncodedRaw
        const lastSlashEncoded =
          lastSlash > 0 ? `${canonical.slice(0, lastSlash)}%2f${canonical.slice(lastSlash + 1)}` : `${canonical}%2f`
        const hasSecondSegment = /^\/[^/]+\//.test(canonical)
        const middleDouble = hasSecondSegment ? canonical.replace(/^\/([^/]+)\//, '/$1//') : `${canonical}//`
        const dotSegment = hasSecondSegment ? canonical.replace(/^\/([^/]+)\//, '/$1/./') : `/./${inner}`
        const parentSegment = hasSecondSegment ? canonical.replace(/^\/([^/]+)\//, '/$1/x/../') : `/x/../${inner}`
        const encodedParent = canonical.startsWith('/api/') ? `/api/%2e%2e${canonical}` : `/%2e%2e${canonical}`
        return [
          ['trailing slash', `${canonical}/`],
          ['leading double slash', `/${canonical}`],
          ['middle double slash', middleDouble],
          ['single dot segment', dotSegment],
          ['parent .. segment', parentSegment],
          ['%2f encoded slashes', allSlashesEncoded],
          ['%2f encoded last slash', lastSlashEncoded],
          ['%2e%2e encoded parent', encodedParent],
          ['mixed case', canonical.replace(/[a-z]/g, (char) => char.toUpperCase())],
          ['.json suffix', `${canonical}.json`],
          ['extra suffix segment', `${canonical}/r288`],
          ['query with guarded path', `${canonical}?next=/api/system/auto-update`],
        ]
      }

      const denialCode = (result: { json: Json | null }): string | null =>
        (result.json?.denial?.code as string | undefined) ??
        (result.json?.error?.data?.authorizationDenial?.code as string | undefined) ??
        (result.json?.error?.data?.code as string | undefined) ??
        null

      const assertVariant = (
        label: string,
        variant: string,
        result: { status: number; text: string; json: Json | null },
        canonicalStatus: number,
        canonicalCode: string | null,
      ): void => {
        assert.ok(
          result.status >= 400 && result.status < 500,
          `${label} ${variant}: expected a refusal (4xx), got ${result.status} (${result.text.slice(0, 120)})`,
        )
        if (result.status === canonicalStatus) {
          assert.equal(
            denialCode(result),
            canonicalCode,
            `${label} ${variant}: a matched variant must give the same authorization denial as the canonical path`,
          )
        } else {
          assert.equal(
            result.status,
            404,
            `${label} ${variant}: an unmatched variant must be refused as unknown endpoint 404, got ${result.status}`,
          )
        }
      }

      let requests = 0
      for (const route of guardedRoutes) {
        const canonicalPath = route.path
        const modeCases: Array<{ label: string; token: string | null; expectedStatus: number; expectedCode: string }> = [
          { label: 'unauthenticated', token: null, expectedStatus: 401, expectedCode: 'AUTH_TOKEN_MISSING' },
          {
            label: 'lower scope',
            token: canonicalPath === '/mcp' || canonicalPath === '/api/mcp/elevate' ? tracesOnlyToken : mcpOnlyToken,
            expectedStatus: 403,
            expectedCode: 'AUTH_SCOPE_REQUIRED',
          },
        ]
        for (const modeCase of modeCases) {
          const headers: Record<string, string> = {
            Host: host,
            ...(modeCase.token ? { Authorization: `Bearer ${modeCase.token}` } : {}),
          }
          const canonicalResult = await rawHttp(route.method, canonicalPath, { headers })
          requests += 1
          assert.equal(
            canonicalResult.status,
            modeCase.expectedStatus,
            `${route.method} ${canonicalPath} (${modeCase.label}): expected ${modeCase.expectedStatus}, got ${canonicalResult.status} (${canonicalResult.text.slice(0, 120)})`,
          )
          const canonicalCode = denialCode(canonicalResult)
          assert.equal(canonicalCode, modeCase.expectedCode, `${route.method} ${canonicalPath} (${modeCase.label}): denial code`)
          for (const [variantLabel, variantPath] of variantsFor(canonicalPath)) {
            const result = await rawHttp(route.method, variantPath, { headers })
            requests += 1
            assertVariant(`${route.method} ${canonicalPath} (${modeCase.label})`, variantPath, result, canonicalResult.status, canonicalCode)
          }
        }
      }
      console.log(
        `R288 route path matrix: ${guardedRoutes.length} guarded routes x 12 path variants x 2 auth modes passed (${requests} requests)`,
      )
    })

    // ---------------------------------------------------------------
    // 15. Wire and error parity (R303 / T83)
    // ---------------------------------------------------------------
    await section('15. Wire and error parity (R303 / T83)', async () => {
      // Build the production bundle so the same parity matrix runs against the
      // transport layer (node dist-server/server.mjs), not only the imported app.
      const build = spawnSync(
        process.execPath,
        [join(consoleRoot, 'node_modules', 'tsx', 'dist', 'cli.mjs'), join(consoleRoot, 'scripts', 'build-server.mts')],
        { cwd: consoleRoot, encoding: 'utf8', timeout: 120_000 },
      )
      if (build.status !== 0) {
        throw new Error(`R303 build:server failed (${build.status}): ${(build.stderr ?? '').slice(-1500)}`)
      }
      const built = await startBuiltServer()
      try {
        interface ParityTarget {
          label: string
          port: number
          base: string
          token: string
        }
        const targets: ParityTarget[] = [
          { label: 'in-process', port: listenPort, base, token },
          { label: 'built', port: built.port, base: built.base, token: built.token },
        ]

        interface SocketResult {
          status: number
          headers: Record<string, string>
          text: string
          json: Json | null
          contentType: string
        }
        const rawSocketHttp = (port: number, requestText: string): Promise<SocketResult> =>
          new Promise((resolve, reject) => {
            const sock = netConnect(port, '127.0.0.1', () => sock.write(requestText))
            let raw = ''
            let finished = false
            const finish = (): void => {
              if (finished) return
              finished = true
              sock.destroy()
              const splitAt = raw.indexOf('\r\n\r\n')
              const headText = splitAt >= 0 ? raw.slice(0, splitAt) : raw
              const body = splitAt >= 0 ? raw.slice(splitAt + 4) : ''
              const headLines = headText.split('\r\n')
              const status = Number(/^HTTP\/1\.[01] (\d+)/.exec(headLines[0] ?? '')?.[1] ?? 0)
              const headers: Record<string, string> = {}
              for (const line of headLines.slice(1)) {
                const index = line.indexOf(':')
                if (index <= 0) continue
                headers[line.slice(0, index).trim().toLowerCase()] = line.slice(index + 1).trim()
              }
              const contentType = headers['content-type'] ?? ''
              let json: Json | null = null
              if (contentType.includes('application/json')) {
                try {
                  json = JSON.parse(body) as Json
                } catch {
                  json = null
                }
              }
              resolve({ status, headers, text: body, json, contentType })
            }
            sock.on('data', (chunk: Buffer) => {
              raw += chunk.toString('utf8')
              const splitAt = raw.indexOf('\r\n\r\n')
              if (splitAt >= 0) {
                const head = raw.slice(0, splitAt)
                // The SSE stream stays open after its first event; the HTTP
                // response for a legacy POST closes at the end of the event.
                if (
                  /^HTTP\/1\.[01] 200/.test(head) &&
                  /content-type:\s*text\/event-stream/i.test(head) &&
                  (raw.includes('"type":"connected"') || raw.includes('"id":311'))
                ) {
                  finish()
                }
              }
            })
            sock.on('end', finish)
            sock.on('close', finish)
            sock.on('error', reject)
            const timer = setTimeout(finish, 4000)
            timer.unref?.()
          })

        type ParityTransport = 'mcp' | 'api' | 'sse'
        interface HostCase {
          name: string
          headers: (loop: string, loopOrigin: string) => string[]
          expect: 'accept' | { status: number; code?: string }
        }
        const headerCases: HostCase[] = [
          { name: 'allowed Host and Origin', headers: (loop, o) => [`Host: ${loop}`, `Origin: ${o}`], expect: 'accept' },
          { name: 'missing Origin (non-browser client)', headers: (loop) => [`Host: ${loop}`], expect: 'accept' },
          { name: 'foreign Host', headers: () => ['Host: evil.example'], expect: { status: 421, code: 'HOST_NOT_ALLOWED' } },
          { name: 'duplicate Host', headers: (loop) => [`Host: ${loop}`, `Host: ${loop}`], expect: { status: 421, code: 'HOST_REQUIRED' } },
          { name: 'duplicate Host with a foreign value', headers: (loop) => [`Host: ${loop}`, 'Host: evil.example'], expect: { status: 421, code: 'HOST_REQUIRED' } },
          { name: 'comma-joined Host', headers: (loop) => [`Host: ${loop}, evil.example`], expect: { status: 421, code: 'HOST_NOT_ALLOWED' } },
          { name: 'foreign Origin with a valid token', headers: (loop) => [`Host: ${loop}`, 'Origin: https://evil.example'], expect: { status: 403 } },
          { name: 'duplicate Origin (allowed twice)', headers: (loop, o) => [`Host: ${loop}`, `Origin: ${o}`, `Origin: ${o}`], expect: { status: 403 } },
          { name: 'duplicate Origin (allowed then foreign)', headers: (loop, o) => [`Host: ${loop}`, `Origin: ${o}`, 'Origin: https://evil.example'], expect: { status: 403 } },
          { name: 'comma-joined Origin', headers: (loop, o) => [`Host: ${loop}`, `Origin: ${o}, https://evil.example`], expect: { status: 403 } },
        ]
        const mcpListBody = JSON.stringify({
          jsonrpc: '2.0',
          id: 303,
          method: 'tools/list',
          params: {
            _meta: {
              'io.modelcontextprotocol/protocolVersion': MODERN,
              'io.modelcontextprotocol/clientInfo': { name: 'r303-parity', version: '1.0.0' },
              'io.modelcontextprotocol/clientCapabilities': {},
            },
          },
        })
        const mcpLegacyBody = JSON.stringify({ jsonrpc: '2.0', id: 304, method: 'tools/list', params: {} })
        interface R309Row {
          caseName: string
          where: string
          transport: 'modern' | 'legacy' | 'console'
          status: number
          code?: number
          message?: string
          dataKey: string
        }
        const r309Rows: R309Row[] = []

        for (const target of targets) {
          const loop = `127.0.0.1:${target.port}`
          const loopOrigin = `http://${loop}`
          const freshSseTicket = async (): Promise<string> => {
            const res = await fetch(`${target.base}/api/events/ticket`, {
              method: 'POST',
              headers: { Authorization: `Bearer ${target.token}` },
            })
            assert.equal(res.status, 200, `${target.label}: SSE ticket must succeed`)
            return ((await res.json()) as { ticket: string }).ticket
          }
          const send = async (transport: ParityTransport, lines: string[]): Promise<SocketResult> => {
            let requestText: string
            if (transport === 'mcp') {
              requestText = [
                'POST /mcp?profile=gateway HTTP/1.1',
                ...lines,
                `Authorization: Bearer ${target.token}`,
                'Content-Type: application/json',
                'Accept: application/json',
                `MCP-Protocol-Version: ${MODERN}`,
                'Mcp-Method: tools/list',
                `Content-Length: ${Buffer.byteLength(mcpListBody)}`,
                'Connection: close',
                '',
                '',
              ].join('\r\n') + mcpListBody
            } else if (transport === 'api') {
              requestText = [
                'GET /api/overview HTTP/1.1',
                ...lines,
                `Authorization: Bearer ${target.token}`,
                'Connection: close',
                '',
                '',
              ].join('\r\n')
            } else {
              const ticket = await freshSseTicket()
              requestText = [`GET /api/events?ticket=${ticket} HTTP/1.1`, ...lines, 'Connection: close', '', ''].join('\r\n')
            }
            return await rawSocketHttp(target.port, requestText)
          }

          let headerRows = 0
          for (const headerCase of headerCases) {
            const byTransport = new Map<ParityTransport, SocketResult>()
            for (const transport of ['mcp', 'api', 'sse'] as ParityTransport[]) {
              const result = await send(transport, headerCase.headers(loop, loopOrigin))
              byTransport.set(transport, result)
              const label = `${target.label} ${transport} ${headerCase.name}`
              if (headerCase.expect === 'accept') {
                assert.equal(result.status, 200, `${label}: expected 200, got ${result.status} (${result.text.slice(0, 160)})`)
                if (transport === 'mcp') assert.ok(Array.isArray(result.json?.result?.tools), `${label}: tools/list succeeds`)
                else if (transport === 'api') assert.ok(result.json?.caller, `${label}: console API reaches its handler`)
                else {
                  assert.match(result.contentType, /^text\/event-stream/, `${label}: SSE stream opens`)
                  assert.match(result.text, /"type":"connected"/, `${label}: SSE sends the connected event`)
                }
              } else {
                assert.equal(result.status, headerCase.expect.status, `${label}: expected ${headerCase.expect.status}, got ${result.status} (${result.text.slice(0, 160)})`)
                assert.equal(result.json?.id, null, `${label}: rejection carries no request id`)
                assert.equal(result.json?.error?.code, -32000, `${label}: JSON-RPC error code stays -32000`)
                if (headerCase.expect.code) {
                  assert.equal(result.json?.code, headerCase.expect.code, `${label}: top-level code`)
                  assert.equal(result.json?.error?.data?.code, headerCase.expect.code, `${label}: error.data.code`)
                  assert.match(String(result.json?.error?.message ?? ''), /Host header/, `${label}: Host message names the rule`)
                } else {
                  assert.match(String(result.json?.error?.message ?? ''), /Origin header is not allowed/, `${label}: Origin message names the rule`)
                }
                assert.equal(/"tools"\s*:/.test(result.text), false, `${label}: no tools list in a refusal`)
                assert.equal(/"caller"\s*:/.test(result.text), false, `${label}: no console caller in a refusal`)
                assert.equal(result.text.includes('"type":"connected"'), false, `${label}: no SSE stream in a refusal`)
              }
              headerRows += 1
            }
            if (headerCase.expect !== 'accept') {
              const reference = byTransport.get('mcp')!
              assert.deepEqual(byTransport.get('api')!.json, reference.json, `${target.label} ${headerCase.name}: console API answers like /mcp`)
              assert.deepEqual(byTransport.get('sse')!.json, reference.json, `${target.label} ${headerCase.name}: SSE answers like /mcp`)
            }
          }
          // Duplicate Host must be refused the same way as a missing Host on
          // the in-process app (the built server's HTTP parser rejects a
          // missing HTTP/1.1 Host with 400 before the app sees it).
          if (target.label === 'in-process') {
            const missingHost = await rawSocketHttp(
              target.port,
              `GET /api/overview HTTP/1.1\r\nAuthorization: Bearer ${target.token}\r\nConnection: close\r\n\r\n`,
            )
            const duplicateHost = await send('api', [`Host: ${loop}`, `Host: ${loop}`])
            assert.equal(missingHost.status, 421, 'in-process missing Host reaches the shared guard as 421')
            assert.equal(missingHost.json?.code, 'HOST_REQUIRED')
            assert.deepEqual(duplicateHost.json, missingHost.json, 'duplicate Host is refused the same way as a missing Host')
            const foreignHost = await send('api', ['Host: evil.example'])
            const commaHost = await send('api', [`Host: ${loop}, evil.example`])
            assert.deepEqual(commaHost.json, foreignHost.json, 'comma-joined Host is refused the same way as a foreign Host')
          }
          // A bad Origin with a valid token is also rejected on the legacy /mcp era.
          const legacyBody = mcpLegacyBody
          const legacyRejected = await rawSocketHttp(
            target.port,
            [
              'POST /mcp?profile=gateway HTTP/1.1',
              `Host: ${loop}`,
              'Origin: https://evil.example',
              `Authorization: Bearer ${target.token}`,
              'Content-Type: application/json',
              'Accept: application/json, text/event-stream',
              `MCP-Protocol-Version: ${LEGACY_WITH_HEADER}`,
              `Content-Length: ${Buffer.byteLength(legacyBody)}`,
              'Connection: close',
              '',
              '',
            ].join('\r\n') + legacyBody,
          )
          assert.equal(legacyRejected.status, 403, `${target.label}: legacy /mcp bad Origin with a valid token is 403`)
          assert.equal(legacyRejected.json?.error?.code, -32000)
          assert.equal(/"tools"\s*:/.test(legacyRejected.text), false)

          // --- Error parity: invalid arguments name the field and rule only.
          const TOKENISH = `aenv_${'deadbeef'.repeat(8)}`
          const PASSWORDISH = 'P@ssw0rd-looking-secret-98765'
          const assertNoInternals = (text: string, label: string): void => {
            assert.equal(/node_modules|\/workspace|dist-server|agent-env-mcp-server\/src|file:\/\/\/|\.ts:\d|\.mjs:\d|(^|\n)\s+at\s/.test(text), false, `${label}: response must carry no stack trace or internal path`)
          }
          const callTool = async (
            name: string,
            args: Record<string, unknown>,
            options: { modern?: boolean; omitParamHeader?: boolean } = {},
          ): Promise<SocketResult> => {
            const modernEra = options.modern !== false
            const body = JSON.stringify(
              modernEra
                ? {
                    jsonrpc: '2.0',
                    id: 311,
                    method: 'tools/call',
                    params: {
                      name,
                      arguments: args,
                      _meta: {
                        'io.modelcontextprotocol/protocolVersion': MODERN,
                        'io.modelcontextprotocol/clientInfo': { name: 'r303-parity', version: '1.0.0' },
                        'io.modelcontextprotocol/clientCapabilities': {},
                      },
                    },
                  }
                : { jsonrpc: '2.0', id: 311, method: 'tools/call', params: { name, arguments: args } },
            )
            const extra: string[] = []
            if (modernEra && name === 'tool_dispatch' && typeof args.tool === 'string' && !options.omitParamHeader) {
              extra.push(`Mcp-Param-Tool: ${args.tool}`)
            }
            const requestText = modernEra
              ? [
                  'POST /mcp?profile=gateway HTTP/1.1',
                  `Host: ${loop}`,
                  `Authorization: Bearer ${target.token}`,
                  'Content-Type: application/json',
                  'Accept: application/json',
                  `MCP-Protocol-Version: ${MODERN}`,
                  'Mcp-Method: tools/call',
                  `Mcp-Name: ${name}`,
                  ...extra,
                  `Content-Length: ${Buffer.byteLength(body)}`,
                  'Connection: close',
                  '',
                  '',
                ].join('\r\n') + body
              : [
                  'POST /mcp?profile=gateway HTTP/1.1',
                  `Host: ${loop}`,
                  `Authorization: Bearer ${target.token}`,
                  'Content-Type: application/json',
                  'Accept: application/json, text/event-stream',
                  `MCP-Protocol-Version: ${LEGACY_WITH_HEADER}`,
                  `Content-Length: ${Buffer.byteLength(body)}`,
                  'Connection: close',
                  '',
                  '',
                ].join('\r\n') + body
            const result = await rawSocketHttp(target.port, requestText)
            if (!modernEra && result.contentType.includes('text/event-stream')) {
              const events = parseSse(result.text).filter((event) => event.data)
              const last = events[events.length - 1]
              if (last?.data) {
                const parsed = JSON.parse(last.data) as Json
                return { ...result, json: parsed }
              }
            }
            return result
          }
          const rpcParity = async (
            method: string,
            params: Record<string, unknown>,
            options: { modern?: boolean; name?: string } = {},
          ): Promise<SocketResult> => {
            const modernEra = options.modern !== false
            const body = JSON.stringify(
              modernEra
                ? {
                    jsonrpc: '2.0',
                    id: 313,
                    method,
                    params: {
                      ...params,
                      _meta: {
                        'io.modelcontextprotocol/protocolVersion': MODERN,
                        'io.modelcontextprotocol/clientInfo': { name: 'r309-parity', version: '1.0.0' },
                        'io.modelcontextprotocol/clientCapabilities': {},
                      },
                    },
                  }
                : { jsonrpc: '2.0', id: 313, method, params },
            )
            const requestText = modernEra
              ? [
                  'POST /mcp?profile=gateway HTTP/1.1',
                  `Host: ${loop}`,
                  `Authorization: Bearer ${target.token}`,
                  'Content-Type: application/json',
                  'Accept: application/json',
                  `MCP-Protocol-Version: ${MODERN}`,
                  `Mcp-Method: ${method}`,
                  ...(options.name ? [`Mcp-Name: ${options.name}`] : []),
                  `Content-Length: ${Buffer.byteLength(body)}`,
                  'Connection: close',
                  '',
                  '',
                ].join('\r\n') + body
              : [
                  'POST /mcp?profile=gateway HTTP/1.1',
                  `Host: ${loop}`,
                  `Authorization: Bearer ${target.token}`,
                  'Content-Type: application/json',
                  'Accept: application/json, text/event-stream',
                  `MCP-Protocol-Version: ${LEGACY_WITH_HEADER}`,
                  `Content-Length: ${Buffer.byteLength(body)}`,
                  'Connection: close',
                  '',
                  '',
                ].join('\r\n') + body
            const result = await rawSocketHttp(target.port, requestText)
            if (!modernEra && result.contentType.includes('text/event-stream')) {
              const events = parseSse(result.text).filter((event) => event.data)
              const last = events[events.length - 1]
              if (last?.data) return { ...result, json: JSON.parse(last.data) as Json }
            }
            return result
          }
          const consolePost = async (path: string, payload: Record<string, unknown>): Promise<SocketResult & { json: Json }> => {
            const res = await fetch(`${target.base}${path}`, {
              method: 'POST',
              headers: {
                Authorization: `Bearer ${target.token}`,
                'Content-Type': 'application/json',
                Host: loop,
              },
              body: JSON.stringify(payload),
            })
            const text = await res.text()
            return { status: res.status, headers: {}, text, json: JSON.parse(text) as Json, contentType: res.headers.get('content-type') ?? '' }
          }
          const addR309 = (row: R309Row): void => {
            r309Rows.push({ ...row, where: `${target.label} ${row.where}` })
          }

          const invalidCases: Array<[string, Record<string, unknown>, string, string, string]> = [
            ['tool_describe', { tools: PASSWORDISH }, PASSWORDISH, 'tools', 'expected array'],
            ['tool_describe', { tools: TOKENISH }, TOKENISH, 'tools', 'expected array'],
            ['code_mode_exec', { code: 'return 1', timeoutMs: PASSWORDISH }, PASSWORDISH, 'timeoutMs', 'expected number'],
            ['code_mode_exec', { code: 'return 1', timeoutMs: TOKENISH }, TOKENISH, 'timeoutMs', 'expected number'],
          ]
          let errorRows = 0
          for (const modernEra of [true, false]) {
            for (const [name, args, secret, field, rule] of modernEra ? invalidCases : invalidCases.filter(([, , secret]) => secret === PASSWORDISH || secret === TOKENISH)) {
              const result = await callTool(name, args, { modern: modernEra })
              const label = `${target.label} ${modernEra ? 'modern' : 'legacy'} invalid ${name}.${field}`
              assert.equal(result.status, 200, `${label}: invalid arguments answer 200`)
              assert.equal(result.json?.error, undefined, `${label}: must not be a protocol error`)
              const resultBlock = result.json?.result as Record<string, any> | undefined
              assert.equal(resultBlock?.isError, true, `${label}: tool result is an error`)
              const body = JSON.parse(String(resultBlock?.content?.[0]?.text ?? '{}')) as Record<string, any>
              assert.equal(body.code, 'INVALID_ARGUMENTS', `${label}: code stays INVALID_ARGUMENTS`)
              assert.match(String(body.message), new RegExp(field), `${label}: message names the field`)
              assert.match(String(body.message), new RegExp(rule), `${label}: message names the rule`)
              assert.equal(result.text.includes(secret), false, `${label}: response must not repeat the supplied value`)
              assert.equal(String(body.message).includes(secret), false, `${label}: message must not repeat the supplied value`)
              assert.match(String(body.hint), new RegExp(field), `${label}: hint names the field`)
              assertNoInternals(result.text, label)
              errorRows += 1
            }
          }
          // SDK 2026-07-28 header/body mismatch error used to echo the value.
          for (const secret of [PASSWORDISH, TOKENISH]) {
            const mismatch = await callTool('tool_dispatch', { tool: secret }, { omitParamHeader: true })
            const label = `${target.label} header mismatch echo`
            assert.equal(mismatch.status, 400, `${label}: mismatch is 400`)
            assert.equal(mismatch.json?.error?.code, -32020, `${label}: mismatch keeps -32020`)
            const message = String(mismatch.json?.error?.message ?? '')
            assert.match(message, /tool/, `${label}: message names the field`)
            assert.match(message, /Mcp-Param-Tool header is absent/, `${label}: message names the rule`)
            assert.equal(mismatch.text.includes(secret), false, `${label}: response must not repeat the supplied value`)
            const mismatchBody = String(mismatch.json?.error?.data?.mismatch?.body ?? '')
            assert.match(mismatchBody, /tool=\[redacted\]/, `${label}: mismatch body redacts the value`)
            assert.equal(mismatchBody.includes(secret), false, `${label}: mismatch body carries no value`)
            assertNoInternals(mismatch.text, label)
            errorRows += 1
          }
          // R309: unknown tool name has one answer on every build and transport:
          // known method `tools/call` with a bad `name` parameter is HTTP 200
          // with the SDK's `-32602 Tool <name> not found`, no data, no stack.
          for (const modernEra of [true, false]) {
            const unknown = await callTool('r303_unknown_tool_xyz', {}, { modern: modernEra })
            const label = `${target.label} ${modernEra ? 'modern' : 'legacy'} unknown tool`
            assert.equal(unknown.status, 200, `${label}: status 200 on every build and transport`)
            assert.equal(unknown.json?.error?.code, -32602, `${label}: code -32602`)
            assert.equal(unknown.json?.error?.message, 'Tool r303_unknown_tool_xyz not found', `${label}: message names the tool`)
            assert.equal(unknown.json?.error?.data, undefined, `${label}: no extra data`)
            assert.equal(unknown.json?.result, undefined, `${label}: no result block`)
            assertNoInternals(unknown.text, label)
            errorRows += 1
            addR309({
              caseName: 'unknown tool',
              where: modernEra ? 'modern' : 'legacy',
              transport: modernEra ? 'modern' : 'legacy',
              status: unknown.status,
              code: unknown.json?.error?.code,
              message: unknown.json?.error?.message,
              dataKey: 'none',
            })
            const dispatched = await callTool('tool_dispatch', { tool: 'r303_unknown_tool_xyz' }, { modern: modernEra })
            const dispatchedLabel = `${target.label} ${modernEra ? 'modern' : 'legacy'} unknown dispatch target`
            const block = dispatched.json?.result as Record<string, any> | undefined
            assert.equal(dispatched.status, 200, `${dispatchedLabel}: dispatch answers 200`)
            assert.equal(block?.isError, true, `${dispatchedLabel}: dispatch error result`)
            assert.equal(block?.structuredContent?.code, 'TOOL_NOT_IN_PROFILE', `${dispatchedLabel}: denial code stays`)
            assert.equal(block?.structuredContent?.reason, 'tool_not_in_profile', `${dispatchedLabel}: denial reason stays`)
            assert.equal(block?.structuredContent?.retryable, false, `${dispatchedLabel}: denial retryable stays false`)
            assert.equal(block?.structuredContent?.legacyCode, 'TOOL_ERROR', `${dispatchedLabel}: legacy code stays`)
            assert.match(String(block?.structuredContent?.next_step ?? ''), /tool_search/, `${dispatchedLabel}: next_step still points to tool_search`)
            const contentBody = JSON.parse(String(block?.content?.[0]?.text ?? '{}')) as Record<string, any>
            assert.equal(contentBody.code, 'TOOL_ERROR', `${dispatchedLabel}: text body code stays TOOL_ERROR`)
            assert.match(String(contentBody.message), /Tool "r303_unknown_tool_xyz" is unknown/, `${dispatchedLabel}: message format stays`)
            assertNoInternals(dispatched.text, dispatchedLabel)
            errorRows += 1
          }
          // Unknown profile keeps today's 400 envelope, with no stack trace or path.
          const profileBody = JSON.stringify({
            jsonrpc: '2.0',
            id: 312,
            method: 'tools/list',
            params: {
              _meta: {
                'io.modelcontextprotocol/protocolVersion': MODERN,
                'io.modelcontextprotocol/clientInfo': { name: 'r303-parity', version: '1.0.0' },
                'io.modelcontextprotocol/clientCapabilities': {},
              },
            },
          })
          const unknownProfile = await rawSocketHttp(
            target.port,
            [
              'POST /mcp?profile=r303-unknown-profile HTTP/1.1',
              `Host: ${loop}`,
              `Authorization: Bearer ${target.token}`,
              'Content-Type: application/json',
              'Accept: application/json',
              `MCP-Protocol-Version: ${MODERN}`,
              'Mcp-Method: tools/list',
              `Content-Length: ${Buffer.byteLength(profileBody)}`,
              'Connection: close',
              '',
              '',
            ].join('\r\n') + profileBody,
          )
          assert.equal(unknownProfile.status, 400, `${target.label} unknown profile: status 400`)
          assert.equal(unknownProfile.json?.error?.code, -32602, `${target.label} unknown profile: code -32602`)
          assert.equal(unknownProfile.json?.error?.message, 'Unknown profile: use gateway or another valid profile id.')
          const denial = unknownProfile.json?.error?.data?.authorizationDenial
          assert.equal(denial?.code, 'PROFILE_UNKNOWN', `${target.label} unknown profile: denial code stays`)
          assert.equal(denial?.reason, 'unknown_profile')
          assert.equal(typeof denial?.next_step, 'string')
          assert.equal(unknownProfile.json?.error?.data?.next_step, denial?.next_step)
          assert.equal(unknownProfile.text.includes(target.token), false, `${target.label} unknown profile: token not echoed`)
          assertNoInternals(unknownProfile.text, `${target.label} unknown profile`)
          errorRows += 1
          addR309({
            caseName: 'unknown profile',
            where: 'modern',
            transport: 'modern',
            status: unknownProfile.status,
            code: unknownProfile.json?.error?.code,
            message: unknownProfile.json?.error?.message,
            dataKey: 'authorizationDenial',
          })
          const legacyProfileBody = JSON.stringify({ jsonrpc: '2.0', id: 312, method: 'tools/list', params: {} })
          const legacyProfile = await rawSocketHttp(
            target.port,
            [
              'POST /mcp?profile=r303-unknown-profile HTTP/1.1',
              `Host: ${loop}`,
              `Authorization: Bearer ${target.token}`,
              'Content-Type: application/json',
              'Accept: application/json, text/event-stream',
              `MCP-Protocol-Version: ${LEGACY_WITH_HEADER}`,
              `Content-Length: ${Buffer.byteLength(legacyProfileBody)}`,
              'Connection: close',
              '',
              '',
            ].join('\r\n') + legacyProfileBody,
          )
          assert.equal(legacyProfile.status, 400, `${target.label} legacy unknown profile: status 400`)
          assert.equal(legacyProfile.json?.error?.code, -32602, `${target.label} legacy unknown profile: code -32602`)
          assert.equal(legacyProfile.json?.error?.message, 'Unknown profile: use gateway or another valid profile id.')
          assert.equal(legacyProfile.json?.error?.data?.authorizationDenial?.code, 'PROFILE_UNKNOWN')
          assert.equal(legacyProfile.json?.error?.data?.next_step, legacyProfile.json?.error?.data?.authorizationDenial?.next_step)
          assert.equal(legacyProfile.text.includes(target.token), false, `${target.label} legacy unknown profile: token not echoed`)
          assertNoInternals(legacyProfile.text, `${target.label} legacy unknown profile`)
          addR309({
            caseName: 'unknown profile',
            where: 'legacy',
            transport: 'legacy',
            status: legacyProfile.status,
            code: legacyProfile.json?.error?.code,
            message: legacyProfile.json?.error?.message,
            dataKey: 'authorizationDenial',
          })

          // R309: unknown resource, unknown prompt and an unknown method on both
          // MCP transports and both builds, plus the console API where it applies.
          for (const modernEra of [true, false]) {
            const era = modernEra ? 'modern' : 'legacy'
            const unknownResource = await rpcParity(
              'resources/read',
              { uri: 'agentenv://r309-unknown' },
              { modern: modernEra, name: modernEra ? 'agentenv://r309-unknown' : undefined },
            )
            const resourceLabel = `${target.label} ${era} unknown resource`
            assert.equal(unknownResource.status, 200, `${resourceLabel}: status 200`)
            assert.equal(unknownResource.json?.error?.code, -32602, `${resourceLabel}: code -32602`)
            assert.equal(unknownResource.json?.error?.message, 'Resource not found: agentenv://r309-unknown', `${resourceLabel}: message`)
            assert.equal(unknownResource.json?.error?.data?.uri, 'agentenv://r309-unknown', `${resourceLabel}: data.uri`)
            assert.equal(unknownResource.json?.result, undefined, `${resourceLabel}: no result`)
            assertNoInternals(unknownResource.text, resourceLabel)
            addR309({
              caseName: 'unknown resource',
              where: era,
              transport: era,
              status: unknownResource.status,
              code: unknownResource.json?.error?.code,
              message: unknownResource.json?.error?.message,
              dataKey: 'uri',
            })

            const unknownPrompt = await rpcParity(
              'prompts/get',
              { name: 'r309_unknown_prompt' },
              { modern: modernEra, name: modernEra ? 'r309_unknown_prompt' : undefined },
            )
            const promptLabel = `${target.label} ${era} unknown prompt`
            assert.equal(unknownPrompt.status, 200, `${promptLabel}: status 200`)
            assert.equal(unknownPrompt.json?.error?.code, -32602, `${promptLabel}: code -32602`)
            assert.equal(unknownPrompt.json?.error?.message, 'Prompt r309_unknown_prompt not found', `${promptLabel}: message`)
            assert.equal(unknownPrompt.json?.error?.data, undefined, `${promptLabel}: no data`)
            assert.equal(unknownPrompt.json?.result, undefined, `${promptLabel}: no result`)
            assertNoInternals(unknownPrompt.text, promptLabel)
            addR309({
              caseName: 'unknown prompt',
              where: era,
              transport: era,
              status: unknownPrompt.status,
              code: unknownPrompt.json?.error?.code,
              message: unknownPrompt.json?.error?.message,
              dataKey: 'none',
            })

            const badMethod = await rpcParity('r309/unknownMethod', {}, { modern: modernEra })
            const methodLabel = `${target.label} ${era} bad method`
            assert.equal(badMethod.status, modernEra ? 404 : 200, `${methodLabel}: spec status (modern 404, legacy 200)`)
            assert.equal(badMethod.json?.error?.code, -32601, `${methodLabel}: code -32601`)
            assert.equal(badMethod.json?.error?.message, 'Method not found', `${methodLabel}: message`)
            assert.equal(badMethod.json?.error?.data, undefined, `${methodLabel}: no data`)
            assert.equal(badMethod.json?.result, undefined, `${methodLabel}: no result`)
            assertNoInternals(badMethod.text, methodLabel)
            addR309({
              caseName: 'bad method',
              where: era,
              transport: era,
              status: badMethod.status,
              code: badMethod.json?.error?.code,
              message: badMethod.json?.error?.message,
              dataKey: 'none',
            })
          }

          // R309: the console API uses one REST not-found shape for the same
          // unknown names: HTTP 404 with the same message text as MCP.
          const consoleCases: Array<[string, string, Record<string, unknown>, string]> = [
            ['unknown tool', '/api/tools/invoke', { tool: 'r303_unknown_tool_xyz', args: {} }, 'Tool r303_unknown_tool_xyz not found'],
            ['unknown resource', '/api/mcp/resources/read', { uri: 'agentenv://r309-unknown' }, 'Resource not found: agentenv://r309-unknown'],
            ['unknown prompt', '/api/mcp/prompts/get', { name: 'r309_unknown_prompt' }, 'Prompt r309_unknown_prompt not found'],
          ]
          for (const [caseName, path, payload, expectedMessage] of consoleCases) {
            const result = await consolePost(path, payload)
            const label = `${target.label} console ${caseName}`
            assert.equal(result.status, 404, `${label}: status 404`)
            assert.equal(result.json.error, expectedMessage, `${label}: same message as MCP`)
            assertNoInternals(result.text, label)
            addR309({
              caseName,
              where: `console ${path}`,
              transport: 'console',
              status: result.status,
              message: result.json.error,
              dataKey: 'none',
            })
          }

          console.log(
            `R303 parity (${target.label}): ${headerRows} header cases and ${errorRows} error cases passed`,
          )
        }

        // R309: one line per case, after both builds and both transports ran.
        for (const caseName of ['unknown tool', 'unknown profile', 'unknown resource', 'unknown prompt', 'bad method']) {
          const rows = r309Rows.filter((row) => row.caseName === caseName)
          const mcpRows = rows.filter((row) => row.transport !== 'console')
          const consoleRows = rows.filter((row) => row.transport === 'console')
          assert.equal(mcpRows.length, 4, `${caseName}: four MCP rows (two builds x two transports)`)
          assert.equal(new Set(mcpRows.map((row) => row.code)).size, 1, `${caseName}: all MCP transports use one JSON-RPC code`)
          assert.equal(new Set(mcpRows.map((row) => row.message)).size, 1, `${caseName}: all MCP transports use one message`)
          assert.equal(new Set(mcpRows.map((row) => row.dataKey)).size, 1, `${caseName}: all MCP transports use one data shape`)
          if (caseName === 'bad method') {
            for (const row of mcpRows) {
              assert.equal(row.status, row.transport === 'modern' ? 404 : 200, `${caseName}: spec status per transport`)
            }
          } else {
            assert.equal(new Set(mcpRows.map((row) => row.status)).size, 1, `${caseName}: all MCP transports use one HTTP status`)
          }
          for (const row of consoleRows) {
            assert.equal(row.status, 404, `${caseName}: console API uses 404`)
            assert.equal(row.message, mcpRows[0]!.message, `${caseName}: console API repeats the MCP message`)
          }
          const statusText =
            caseName === 'bad method'
              ? 'HTTP 404 on modern (2026-07-28 spec) and HTTP 200 on legacy, JSON-RPC -32601 Method not found'
              : `HTTP ${mcpRows[0]!.status}, JSON-RPC ${mcpRows[0]!.code} ${JSON.stringify(mcpRows[0]!.message)}`
          const consoleText = consoleRows.length > 0 ? '; console API HTTP 404 with the same message' : '; console API not applicable'
          console.log(`R309 parity ${caseName}: all transports agree — ${statusText}${consoleText}`)
        }
      } finally {
        await built.stop()
      }
    })

    await section('16. Compressed request bodies and response coding (R321 / T92)', async () => {
      const built = await startBuiltServer()
      try {
        interface R321Target {
          label: string
          port: number
          base: string
          token: string
        }
        const targets: R321Target[] = [
          { label: 'in-process', port: listenPort, base, token },
          { label: 'built', port: built.port, base: built.base, token: built.token },
        ]
        interface RawResult {
          status: number
          headers: Record<string, string>
          text: string
          json: Json | null
          contentType: string
        }
        const sendRaw = (port: number, path: string, headers: Record<string, string>, body: Buffer): Promise<RawResult> =>
          new Promise((resolve, reject) => {
            const head = [
              `POST ${path} HTTP/1.1`,
              ...Object.entries(headers).map(([key, value]) => `${key}: ${value}`),
              `Content-Length: ${body.length}`,
              'Connection: close',
              '',
              '',
            ].join('\r\n')
            const sock = netConnect(port, '127.0.0.1', () => sock.write(Buffer.concat([Buffer.from(head), body])))
            const chunks: Buffer[] = []
            let settled = false
            const finish = (): void => {
              if (settled) return
              settled = true
              sock.destroy()
              const raw = Buffer.concat(chunks)
              const splitAt = raw.indexOf('\r\n\r\n')
              const headText = splitAt >= 0 ? raw.subarray(0, splitAt).toString('utf8') : raw.toString('utf8')
              const bodyText = splitAt >= 0 ? raw.subarray(splitAt + 4).toString('utf8') : ''
              const headLines = headText.split('\r\n')
              const status = Number(/^HTTP\/1\.[01] (\d+)/.exec(headLines[0] ?? '')?.[1] ?? 0)
              const responseHeaders: Record<string, string> = {}
              for (const line of headLines.slice(1)) {
                const index = line.indexOf(':')
                if (index <= 0) continue
                responseHeaders[line.slice(0, index).trim().toLowerCase()] = line.slice(index + 1).trim()
              }
              const contentType = responseHeaders['content-type'] ?? ''
              let json: Json | null = null
              if (contentType.includes('application/json')) {
                try {
                  json = JSON.parse(bodyText) as Json
                } catch {
                  json = null
                }
              }
              resolve({ status, headers: responseHeaders, text: bodyText, json, contentType })
            }
            sock.on('data', (chunk: Buffer) => {
              chunks.push(chunk)
            })
            sock.on('end', finish)
            sock.on('close', finish)
            sock.on('error', reject)
            const timer = setTimeout(finish, 4000)
            timer.unref?.()
          })
        const modernBody = JSON.stringify({
          jsonrpc: '2.0',
          id: 321,
          method: 'tools/list',
          params: {
            _meta: {
              'io.modelcontextprotocol/protocolVersion': MODERN,
              'io.modelcontextprotocol/clientInfo': { name: 'r321-parity', version: '1.0.0' },
              'io.modelcontextprotocol/clientCapabilities': {},
            },
          },
        })
        const legacyBody = JSON.stringify({ jsonrpc: '2.0', id: 321, method: 'tools/list', params: {} })
        const apiBody = JSON.stringify({ toolName: 'agent_activity' })
        interface R321Route {
          route: string
          path: string
          body: string
          headers: Record<string, string>
        }
        const routes = (loop: string, bearer: string): R321Route[] => [
          {
            route: 'modern /mcp',
            path: '/mcp',
            body: modernBody,
            headers: {
              Host: loop,
              Authorization: `Bearer ${bearer}`,
              'Content-Type': 'application/json',
              Accept: 'application/json',
              'MCP-Protocol-Version': MODERN,
              'Mcp-Method': 'tools/list',
            },
          },
          {
            route: 'gateway /mcp?profile=gateway',
            path: '/mcp?profile=gateway',
            body: modernBody,
            headers: {
              Host: loop,
              Authorization: `Bearer ${bearer}`,
              'Content-Type': 'application/json',
              Accept: 'application/json',
              'MCP-Protocol-Version': MODERN,
              'Mcp-Method': 'tools/list',
            },
          },
          {
            route: 'legacy SSE /mcp?profile=gateway',
            path: '/mcp?profile=gateway',
            body: legacyBody,
            headers: {
              Host: loop,
              Authorization: `Bearer ${bearer}`,
              'Content-Type': 'application/json',
              Accept: 'application/json, text/event-stream',
              'MCP-Protocol-Version': LEGACY_WITH_HEADER,
            },
          },
          {
            route: 'console API /api/roi/cache/lookup',
            path: '/api/roi/cache/lookup',
            body: apiBody,
            headers: {
              Host: loop,
              Authorization: `Bearer ${bearer}`,
              'Content-Type': 'application/json',
              Accept: 'application/json',
            },
          },
        ]
        const encode = (body: string, encoding: string): Buffer => {
          const bytes = Buffer.from(body)
          if (encoding === 'gzip') return gzipSync(bytes)
          if (encoding === 'deflate') return deflateSync(bytes)
          if (encoding === 'br') return brotliCompressSync(bytes)
          return bytes
        }
        // A small compressed body that expands above the 1 MiB decompressed cap.
        const bigBody = JSON.stringify({
          jsonrpc: '2.0',
          id: 321,
          method: 'tools/list',
          params: { pad: 'x'.repeat(1_200_000) },
        })
        const mergeHeaders = (baseHeaders: Record<string, string>, extra: Record<string, string>): Record<string, string> => {
          const merged: Record<string, string> = {}
          for (const [key, value] of Object.entries(baseHeaders)) merged[key] = value
          for (const [key, value] of Object.entries(extra)) {
            for (const existing of Object.keys(merged)) {
              if (existing.toLowerCase() === key.toLowerCase()) delete merged[existing]
            }
            merged[key] = value
          }
          return merged
        }
        interface R321Row {
          caseName: string
          where: string
          status: number
          code: string | null
          message: string | null
          hint: string | null
        }
        const rows: R321Row[] = []
        const record = (caseName: string, where: string, result: RawResult, code: string | null, message: string | null, hint: string | null): void => {
          rows.push({ caseName, where, status: result.status, code, message, hint })
        }
        const assertAccepted = (caseName: string, where: string, routeName: string, result: RawResult): void => {
          assert.equal(result.status, 200, `${caseName} [${where}]: expected HTTP 200, got ${result.status} (${result.text.slice(0, 160)})`)
          if (routeName.startsWith('legacy')) {
            assert.match(result.contentType, /^text\/event-stream/, `${caseName} [${where}]: legacy SSE keeps its streaming content type`)
            const events = parseSse(result.text).filter((event) => event.data)
            const last = events[events.length - 1]
            assert.ok(last?.data, `${caseName} [${where}]: legacy SSE sends a JSON-RPC event`)
            const rpc = JSON.parse(last!.data!) as Json
            assert.ok(Array.isArray(rpc.result?.tools), `${caseName} [${where}]: legacy SSE tools/list succeeds`)
          } else if (routeName.startsWith('console')) {
            assert.equal(result.json?.error, undefined, `${caseName} [${where}]: console API handler ran (${result.text.slice(0, 160)})`)
            assert.equal(result.json?.code, undefined, `${caseName} [${where}]: console API body was parsed`)
          } else {
            assert.ok(Array.isArray(result.json?.result?.tools), `${caseName} [${where}]: tools/list succeeds`)
          }
        }
        const acceptedCases = ['gzip request body accepted', 'deflate request body accepted', 'br request body accepted']
        const acceptedEncodings = ['gzip', 'deflate', 'br'] as const
        const rejectionCases = [
          'unknown Content-Encoding rejected',
          'oversized gzip body rejected',
          'oversized deflate body rejected',
          'oversized br body rejected',
          'corrupt compressed body rejected',
          'foreign Host refused with compressed body',
          'foreign Origin refused with compressed body',
          'non-JSON Content-Type still 415',
        ]
        for (const target of targets) {
          const loop = `127.0.0.1:${target.port}`
          for (const route of routes(loop, target.token)) {
            const where = `${target.label} ${route.route}`
            for (const encoding of acceptedEncodings) {
              const caseName = `${encoding} request body accepted`
              const result = await sendRaw(
                target.port,
                route.path,
                mergeHeaders(route.headers, { 'Content-Encoding': encoding }),
                encode(route.body, encoding),
              )
              assertAccepted(caseName, where, route.route, result)
              record(caseName, where, result, null, null, null)
            }
            {
              const caseName = 'unknown Content-Encoding rejected'
              const result = await sendRaw(
                target.port,
                route.path,
                mergeHeaders(route.headers, { 'Content-Encoding': 'x-foo' }),
                encode(route.body, 'identity'),
              )
              assert.equal(result.status, 415, `${caseName} [${where}]: expected 415, got ${result.status} (${result.text.slice(0, 160)})`)
              assert.equal(result.json?.code, 'UNSUPPORTED_CONTENT_ENCODING', `${caseName} [${where}]: error code`)
              assert.match(String(result.json?.error), /Supported encodings: gzip, deflate, br/, `${caseName} [${where}]: message names supported encodings`)
              assert.match(String(result.json?.hint), /gzip, deflate or br/, `${caseName} [${where}]: hint names supported encodings`)
              assert.equal(/"tools"\s*:/.test(result.text), false, `${caseName} [${where}]: no tools list`)
              record(caseName, where, result, String(result.json?.code), String(result.json?.error), String(result.json?.hint))
            }
            for (const encoding of acceptedEncodings) {
              const caseName = `oversized ${encoding} body rejected`
              const result = await sendRaw(
                target.port,
                route.path,
                mergeHeaders(route.headers, { 'Content-Encoding': encoding }),
                encode(bigBody, encoding),
              )
              assert.equal(result.status, 413, `${caseName} [${where}]: expected 413, got ${result.status} (${result.text.slice(0, 160)})`)
              assert.equal(result.json?.code, 'REQUEST_BODY_TOO_LARGE', `${caseName} [${where}]: error code`)
              assert.match(String(result.json?.error), /za duże/, `${caseName} [${where}]: message names the size limit`)
              assert.match(String(result.json?.hint), /1 MB after decompression/, `${caseName} [${where}]: hint names the decompressed cap`)
              assert.equal(/"tools"\s*:/.test(result.text), false, `${caseName} [${where}]: no tools list`)
              record(caseName, where, result, String(result.json?.code), String(result.json?.error), String(result.json?.hint))
            }
            {
              const caseName = 'corrupt compressed body rejected'
              const result = await sendRaw(
                target.port,
                route.path,
                mergeHeaders(route.headers, { 'Content-Encoding': 'gzip' }),
                Buffer.from('not-a-gzip-stream'),
              )
              assert.equal(result.status, 400, `${caseName} [${where}]: expected 400, got ${result.status} (${result.text.slice(0, 160)})`)
              assert.equal(result.json?.code, 'INVALID_CONTENT_ENCODING', `${caseName} [${where}]: error code`)
              assert.equal(result.json?.error, 'Invalid compressed request body for Content-Encoding: gzip.', `${caseName} [${where}]: message`)
              assert.match(String(result.json?.hint), /gzip, deflate or br/, `${caseName} [${where}]: hint names supported encodings`)
              record(caseName, where, result, String(result.json?.code), String(result.json?.error), String(result.json?.hint))
            }
            {
              const caseName = 'response stays uncompressed with Accept-Encoding'
              const result = await sendRaw(
                target.port,
                route.path,
                mergeHeaders(route.headers, { 'Accept-Encoding': 'gzip, deflate, br' }),
                Buffer.from(route.body),
              )
              assertAccepted(caseName, where, route.route, result)
              assert.equal(result.headers['content-encoding'], undefined, `${caseName} [${where}]: dynamic response leaves compression to the proxy`)
              record(caseName, where, result, null, null, null)
            }
            {
              const caseName = 'foreign Host refused with compressed body'
              const result = await sendRaw(
                target.port,
                route.path,
                mergeHeaders(route.headers, { Host: 'evil.example', 'Content-Encoding': 'gzip' }),
                encode(route.body, 'gzip'),
              )
              assert.equal(result.status, 421, `${caseName} [${where}]: expected 421, got ${result.status} (${result.text.slice(0, 160)})`)
              assert.equal(result.json?.code, 'HOST_NOT_ALLOWED', `${caseName} [${where}]: error code`)
              assert.equal(/"tools"\s*:/.test(result.text), false, `${caseName} [${where}]: no tools list`)
              record(caseName, where, result, String(result.json?.code), String(result.json?.error?.message ?? ''), null)
            }
            {
              const caseName = 'foreign Origin refused with compressed body'
              const result = await sendRaw(
                target.port,
                route.path,
                mergeHeaders(route.headers, { Origin: 'https://evil.example', 'Content-Encoding': 'br' }),
                encode(route.body, 'br'),
              )
              assert.equal(result.status, 403, `${caseName} [${where}]: expected 403, got ${result.status} (${result.text.slice(0, 160)})`)
              assert.match(String(result.json?.error?.message), /Origin header is not allowed/, `${caseName} [${where}]: message names the rule`)
              assert.equal(/"tools"\s*:/.test(result.text), false, `${caseName} [${where}]: no tools list`)
              record(caseName, where, result, null, String(result.json?.error?.message ?? ''), null)
            }
          }
          const nonJsonCase = 'non-JSON Content-Type still 415'
          for (const route of routes(loop, target.token).filter((entry) => !entry.route.startsWith('console'))) {
            const where = `${target.label} ${route.route}`
            const result = await sendRaw(
              target.port,
              route.path,
              mergeHeaders(route.headers, { 'Content-Type': 'text/plain', 'Content-Encoding': 'gzip' }),
              encode(route.body, 'gzip'),
            )
            assert.equal(result.status, 415, `${nonJsonCase} [${where}]: expected 415, got ${result.status} (${result.text.slice(0, 160)})`)
            assert.equal(result.json?.code, 'UNSUPPORTED_MEDIA_TYPE', `${nonJsonCase} [${where}]: error code`)
            assert.match(String(result.json?.error), /Content-Type must be application\/json/, `${nonJsonCase} [${where}]: message names the rule`)
            record(nonJsonCase, where, result, String(result.json?.code), String(result.json?.error), null)
          }
        }
        const expected: Record<string, { status: number; code: string | null; rows: number }> = {
          'gzip request body accepted': { status: 200, code: null, rows: 8 },
          'deflate request body accepted': { status: 200, code: null, rows: 8 },
          'br request body accepted': { status: 200, code: null, rows: 8 },
          'unknown Content-Encoding rejected': { status: 415, code: 'UNSUPPORTED_CONTENT_ENCODING', rows: 8 },
          'oversized gzip body rejected': { status: 413, code: 'REQUEST_BODY_TOO_LARGE', rows: 8 },
          'oversized deflate body rejected': { status: 413, code: 'REQUEST_BODY_TOO_LARGE', rows: 8 },
          'oversized br body rejected': { status: 413, code: 'REQUEST_BODY_TOO_LARGE', rows: 8 },
          'corrupt compressed body rejected': { status: 400, code: 'INVALID_CONTENT_ENCODING', rows: 8 },
          'response stays uncompressed with Accept-Encoding': { status: 200, code: null, rows: 8 },
          'foreign Host refused with compressed body': { status: 421, code: 'HOST_NOT_ALLOWED', rows: 8 },
          'foreign Origin refused with compressed body': { status: 403, code: null, rows: 8 },
          'non-JSON Content-Type still 415': { status: 415, code: 'UNSUPPORTED_MEDIA_TYPE', rows: 6 },
        }
        for (const caseName of [...acceptedCases, ...rejectionCases, 'response stays uncompressed with Accept-Encoding']) {
          const caseRows = rows.filter((row) => row.caseName === caseName)
          const wanted = expected[caseName]
          assert.ok(wanted, `${caseName}: expected table entry`)
          assert.equal(caseRows.length, wanted!.rows, `${caseName}: ${wanted!.rows} rows (both builds x every route, both transports)`)
          assert.equal(new Set(caseRows.map((row) => row.status)).size, 1, `${caseName}: one HTTP status on every route and build`)
          assert.equal(caseRows[0]!.status, wanted!.status, `${caseName}: HTTP status`)
          if (wanted!.code !== null || rejectionCases.includes(caseName)) {
            assert.equal(new Set(caseRows.map((row) => row.code)).size, 1, `${caseName}: one error code on every route and build`)
            assert.equal(caseRows[0]!.code, wanted!.code, `${caseName}: error code`)
            assert.equal(new Set(caseRows.map((row) => row.message)).size, 1, `${caseName}: one message on every route and build`)
            if (wanted!.code !== null && wanted!.code !== 'UNSUPPORTED_MEDIA_TYPE' && wanted!.code !== 'HOST_NOT_ALLOWED') {
              assert.equal(new Set(caseRows.map((row) => row.hint)).size, 1, `${caseName}: one hint on every route and build`)
            }
          }
          console.log(
            `R321 parity ${caseName}: all routes and builds agree — HTTP ${wanted!.status}, code ${wanted!.code ?? 'none'}`,
          )
        }
      } finally {
        await built.stop()
      }
    })

    await section('17. Safe unexpected error detail (R441 / T168)', async () => {
      const loop = `127.0.0.1:${listenPort}`
      const internalMarker = 'R441_INTERNAL_DETAIL'
      const fakeSecret = `aenv_${'cd'.repeat(32)}`
      const internalMessage = `ENOENT: ${internalMarker} /workspace/private/node_modules/pkg/index.mjs file:///workspace/private/module.ts https://upstream.internal/r441 ${fakeSecret}`
      const capturedStderr: string[] = []
      const originalWrite = process.stderr.write.bind(process.stderr)
      const patchedWrite = ((chunk: unknown): boolean => {
        capturedStderr.push(String(chunk))
        return true
      }) as unknown as typeof process.stderr.write
      ;(process.stderr as unknown as { write: typeof process.stderr.write }).write = patchedWrite
      try {
        const callMcp = async (
          name: string,
          args: Record<string, unknown>,
          modernEra = true,
          headerOverrides: Record<string, string> = {},
          authToken: string | null = token,
        ) => {
          const body = modernEra
            ? modernBody('tools/call', { id: 441, params: { name, arguments: args } })
            : { jsonrpc: '2.0', id: 441, method: 'tools/call', params: { name, arguments: args } }
          const headers: Record<string, string> = {
            Host: loop,
            'Content-Type': 'application/json',
            Accept: modernEra ? 'application/json' : 'application/json, text/event-stream',
            ...(authToken ? { Authorization: `Bearer ${authToken}` } : {}),
          }
          if (modernEra) Object.assign(headers, modernHeaders('tools/call', headerOverrides, name))
          else headers['MCP-Protocol-Version'] = LEGACY_WITH_HEADER
          const result = await rawHttp('POST', '/mcp?profile=gateway', {
            headers,
            body: JSON.stringify(body),
          })
          const json = result.json ?? rpcPayload(result.contentType, result.text)
          return { ...result, json }
        }
        const assertSafeUnexpected = (
          label: string,
          result: { status: number; text: string; json: Json | null },
          forbidden: string[],
        ): string => {
          assert.equal(result.status, 200, `${label}: JSON-RPC error stays on HTTP 200`)
          assert.equal(result.json?.error?.code, -32603, `${label}: unexpected handler error is -32603`)
          assert.equal(result.json?.error?.message, 'Internal server error', `${label}: fixed plain message`)
          const correlationId = String(result.json?.error?.data?.correlationId ?? '')
          assert.match(correlationId, /^[a-f0-9]{16}$/, `${label}: correlation id is a 16-char hex id`)
          assert.equal(result.json?.result, undefined, `${label}: no tool result block`)
          assert.equal(/\bat\s+\S+\s+\(/.test(result.text), false, `${label}: no stack trace in the body`)
          for (const item of forbidden) {
            assert.equal(result.text.includes(item), false, `${label}: response leaks ${item}`)
          }
          return correlationId
        }
        const waitForLog = async (marker: string): Promise<string> => {
          await waitUntil(() => capturedStderr.join('').includes(marker), 1000, `log marker ${marker}`)
          return capturedStderr.join('')
        }

        const policyStore = stores.policies as unknown as {
          evaluateToolCall: (...args: unknown[]) => Promise<unknown>
        }
        const originalEvaluate = policyStore.evaluateToolCall
        const bridgeStore = stores.bridge as unknown as { listCached: () => unknown }
        const originalListCached = bridgeStore.listCached
        try {
          // A tool handler that throws an unexpected error returns one generic
          // JSON-RPC error on both transports, with a correlation id in the
          // body and in the server log; the internal text stays in the log.
          policyStore.evaluateToolCall = async () => {
            throw new Error(internalMessage)
          }
          for (const modernEra of [true, false]) {
            const label = `unexpected tool handler error (${modernEra ? 'modern' : 'legacy'})`
            const result = await callMcp('tool_describe', { tools: ['memory_list'] }, modernEra)
            const correlationId = assertSafeUnexpected(label, result, [
              internalMarker,
              '/workspace/private',
              'node_modules',
              'file:///',
              'upstream.internal',
              fakeSecret,
            ])
            const log = await waitForLog(correlationId)
            assert.ok(log.includes(correlationId), `${label}: log carries the correlation id`)
            assert.ok(log.includes(internalMarker), `${label}: log carries the full internal error`)
            assert.equal(log.includes(fakeSecret), false, `${label}: stored-pattern secret is redacted in the log`)
          }

          // A thrown string and a thrown non-Error object get the same generic
          // answer, and their text also stays out of the response body.
          for (const [label, thrown] of [
            ['thrown string', `R441_STRING_DETAIL /workspace/string-leak ${fakeSecret}`],
            ['thrown non-Error object', { message: 'R441_OBJECT_DETAIL /workspace/object-leak', code: 'E441' }],
          ] as Array<[string, unknown]>) {
            policyStore.evaluateToolCall = async () => {
              throw thrown
            }
            const marker = label === 'thrown string' ? 'R441_STRING_DETAIL' : 'R441_OBJECT_DETAIL'
            const result = await callMcp('tool_describe', { tools: ['memory_list'] })
            const correlationId = assertSafeUnexpected(`unexpected ${label}`, result, [
              marker,
              '/workspace/string-leak',
              '/workspace/object-leak',
              fakeSecret,
            ])
            const log = await waitForLog(correlationId)
            assert.ok(log.includes(correlationId), `${label}: log carries the correlation id`)
            assert.ok(log.includes(marker), `${label}: log carries the full thrown value`)
            assert.equal(log.includes(fakeSecret), false, `${label}: token-like text is redacted in the log`)
          }

          // The route-level catch also returns the fixed message and correlation
          // id while keeping the full error in the server log.
          bridgeStore.listCached = () => {
            throw new Error(`R441_ROUTE_DETAIL ${internalMessage}`)
          }
          const routeError = await rawHttp('POST', '/mcp?profile=gateway', {
            headers: {
              Host: loop,
              'Content-Type': 'application/json',
              Accept: 'application/json',
              Authorization: `Bearer ${token}`,
              ...modernHeaders('tools/call', {}, 'tool_describe'),
            },
            body: JSON.stringify(modernBody('tools/call', { id: 442, params: { name: 'tool_describe', arguments: { tools: ['memory_list'] } } })),
          })
          assert.equal(routeError.status, 500, 'route catch: HTTP 500')
          assert.equal(routeError.json?.error?.code, -32603, 'route catch: code -32603')
          assert.equal(routeError.json?.error?.message, 'Internal server error', 'route catch: fixed plain message')
          const routeCorrelationId = String(routeError.json?.error?.data?.correlationId ?? '')
          assert.match(routeCorrelationId, /^[a-f0-9]{16}$/, 'route catch: correlation id is a 16-char hex id')
          assert.equal(routeError.text.includes('R441_ROUTE_DETAIL'), false, 'route catch: response keeps internal detail out')
          assert.equal(routeError.text.includes('/workspace/private'), false, 'route catch: response keeps the path out')
          const routeLog = await waitForLog(routeCorrelationId)
          assert.ok(routeLog.includes(routeCorrelationId), 'route catch: log carries the correlation id')
          assert.ok(routeLog.includes('R441_ROUTE_DETAIL'), 'route catch: log carries the full error')
          bridgeStore.listCached = originalListCached

          // Intentional errors keep their codes and messages: validation,
          // not-found, auth refusal, rate limit and the -32020 header mismatch.
          policyStore.evaluateToolCall = originalEvaluate
          const invalid = await callMcp('tool_describe', { tools: 'R441_BAD_INPUT' })
          assert.equal(invalid.status, 200, 'validation: HTTP 200')
          assert.equal(invalid.json?.error, undefined, 'validation: no protocol error')
          const invalidBlock = invalid.json?.result as Record<string, any> | undefined
          assert.equal(invalidBlock?.isError, true, 'validation: tool error result')
          const invalidBody = JSON.parse(String(invalidBlock?.content?.[0]?.text ?? '{}')) as Record<string, any>
          assert.equal(invalidBody.code, 'INVALID_ARGUMENTS', 'validation: code stays INVALID_ARGUMENTS')
          assert.match(String(invalidBody.message), /tools/, 'validation: message names the field')
          assert.match(String(invalidBody.message), /expected array/, 'validation: message keeps the rule')

          const unknownTool = await callMcp('r441_unknown_tool', {})
          assert.equal(unknownTool.status, 200, 'not-found: HTTP 200')
          assert.equal(unknownTool.json?.error?.code, -32602, 'not-found: code stays -32602')
          assert.equal(unknownTool.json?.error?.message, 'Tool r441_unknown_tool not found', 'not-found: message stays')
          assert.equal(unknownTool.json?.error?.data, undefined, 'not-found: no data field')

          const mismatch = await callMcp('tool_dispatch', { tool: 'memory_list', args: {} })
          assert.equal(mismatch.status, 400, 'header mismatch: HTTP 400')
          assert.equal(mismatch.json?.error?.code, -32020, 'header mismatch: code stays -32020')
          assert.match(String(mismatch.json?.error?.message ?? ''), /Mcp-Param-Tool header is absent/, 'header mismatch: rule message stays')

          const unauthenticated = await rawHttp('POST', '/mcp?profile=gateway', {
            headers: {
              Host: loop,
              'Content-Type': 'application/json',
              Accept: 'application/json',
              ...modernHeaders('tools/list'),
            },
            body: JSON.stringify(modernBody('tools/list')),
          })
          assert.equal(unauthenticated.status, 401, 'auth refusal: HTTP 401')
          assert.equal(unauthenticated.json?.error?.code, -32001, 'auth refusal: code stays -32001')
          assert.match(String(unauthenticated.json?.error?.message ?? ''), /Unauthorized/, 'auth refusal: message stays')
          assert.equal(unauthenticated.json?.error?.data?.code, 'AUTH_TOKEN_MISSING', 'auth refusal: denial code stays')

          const rateLimitEnv = [
            'AGENT_ENV_TOOLS_RATE_LIMIT_ENABLED',
            'AGENT_ENV_TOOLS_RATE_LIMIT_BURST',
            'AGENT_ENV_TOOLS_RATE_LIMIT_PER_MINUTE',
            'AGENT_ENV_TOOLS_RATE_LIMIT_PER_TOOL_PER_MINUTE',
          ] as const
          const savedRateLimitEnv = rateLimitEnv.map((name) => [name, process.env[name]] as const)
          try {
            process.env.AGENT_ENV_TOOLS_RATE_LIMIT_ENABLED = '1'
            process.env.AGENT_ENV_TOOLS_RATE_LIMIT_BURST = '1'
            process.env.AGENT_ENV_TOOLS_RATE_LIMIT_PER_MINUTE = '1'
            process.env.AGENT_ENV_TOOLS_RATE_LIMIT_PER_TOOL_PER_MINUTE = '1'
            const first = await callMcp('tool_describe', { tools: ['memory_list'] })
            assert.equal(first.status, 200, 'rate limit: first call passes')
            const limited = await callMcp('tool_describe', { tools: ['memory_list'] })
            assert.equal(limited.status, 429, 'rate limit: second call is HTTP 429')
            const retryAfter = Number(limited.headers?.['retry-after'] ?? 0)
            assert.ok(Number.isInteger(retryAfter) && retryAfter >= 1, 'rate limit: Retry-After is a positive whole number')
            const limitedBody = JSON.parse(String(limited.json?.result?.content?.[0]?.text ?? '{}')) as Record<string, any>
            assert.equal(limited.json?.result?.structuredContent?.code, 'RATE_LIMITED', 'rate limit: denial code stays RATE_LIMITED')
            assert.equal(limitedBody.code, 'RATE_LIMITED', 'rate limit: text body code stays RATE_LIMITED')
            assert.match(String(limitedBody.message), /rate limit exceeded/, 'rate limit: message stays')
          } finally {
            for (const [name, value] of savedRateLimitEnv) {
              if (value === undefined) delete process.env[name]
              else process.env[name] = value
            }
          }
          console.log('R441 safe unexpected errors: generic -32603, correlation id, log detail, intentional codes preserved')
        } finally {
          policyStore.evaluateToolCall = originalEvaluate
          bridgeStore.listCached = originalListCached
        }
      } finally {
        process.stderr.write = originalWrite
      }
    })

    // ---------------------------------------------------------------
    // 18. Request door limits (R475)
    // ---------------------------------------------------------------
    await section('18. Request door limits (R475)', async () => {
      {
        const { applyHttpServerRequestLimits } = await import('../server.js')
        applyHttpServerRequestLimits(server as unknown as ReturnType<typeof createHttpServer>, requestLimits)
      }
      function doorResponse(raw: Buffer): { status: number; headers: Record<string, string>; text: string } | null {
        const marker = raw.indexOf('\r\n\r\n')
        if (marker < 0) return null
        const head = raw.subarray(0, marker).toString('latin1')
        const lines = head.split('\r\n')
        const status = Number.parseInt(lines[0]?.split(' ')[1] ?? '', 10)
        if (!Number.isFinite(status)) return null
        const headers: Record<string, string> = {}
        for (const line of lines.slice(1)) {
          const idx = line.indexOf(':')
          if (idx > 0) headers[line.slice(0, idx).trim().toLowerCase()] = line.slice(idx + 1).trim()
        }
        return { status, headers, text: raw.subarray(marker + 4).toString('utf8') }
      }

      interface DoorRawResult {
        status: number
        headers: Record<string, string>
        text: string
        closed: boolean
        elapsedMs: number
        writeError: string | null
      }

      function rawDoor(
        targetPort: number,
        chunks: Array<{ data: string | Buffer; delayMs?: number }>,
        timeoutMs = 6000,
      ): Promise<DoorRawResult> {
        return new Promise((resolve) => {
          const started = Date.now()
          let raw = Buffer.alloc(0)
          let settled = false
          let closed = false
          let writeError: string | null = null
          const socket = netConnect(targetPort, '127.0.0.1')
          const finish = (): void => {
            if (settled) return
            settled = true
            clearTimeout(timer)
            const parsed = doorResponse(raw)
            try {
              socket.destroy()
            } catch {
              // ignore
            }
            resolve({
              status: parsed?.status ?? 0,
              headers: parsed?.headers ?? {},
              text: parsed?.text ?? raw.toString('utf8'),
              closed,
              elapsedMs: Date.now() - started,
              writeError,
            })
          }
          const timer = setTimeout(finish, timeoutMs)
          socket.on('connect', () => {
            let index = 0
            const writeNext = (): void => {
              if (settled || index >= chunks.length) return
              const chunk = chunks[index]!
              index += 1
              const send = (): void => {
                if (settled) return
                socket.write(chunk.data, (error) => {
                  if (error && !writeError) {
                    writeError = `${(error as NodeJS.ErrnoException).code ?? 'ERROR'}: ${error.message}`
                  }
                })
                writeNext()
              }
              if (chunk.delayMs) setTimeout(send, chunk.delayMs)
              else send()
            }
            writeNext()
          })
          socket.on('data', (chunk) => {
            raw = Buffer.concat([raw, chunk])
            const parsed = doorResponse(raw)
            if (parsed) {
              const declared = Number.parseInt(parsed.headers['content-length'] ?? '', 10)
              if (Number.isFinite(declared) && Buffer.byteLength(parsed.text) >= declared) {
                setTimeout(finish, 30)
              }
            }
          })
          socket.on('error', (error) => {
            if (!writeError) writeError = `${(error as NodeJS.ErrnoException).code ?? 'ERROR'}: ${error.message}`
          })
          socket.on('close', () => {
            closed = true
            finish()
          })
        })
      }

      function rawHead(targetPort: number, method: string, path: string, headers: Record<string, string>): string {
        const lines = Object.entries(headers).map(([key, value]) => `${key}: ${value}\r\n`).join('')
        return `${method} ${path} HTTP/1.1\r\nHost: 127.0.0.1:${targetPort}\r\nConnection: close\r\n${lines}\r\n`
      }

      function assertShortJsonError(text: string): void {
        assert.equal(text.includes('node_modules'), false, 'error body leaks no path')
        assert.equal(/\n\s+at\s/.test(text), false, 'error body has no stack trace')
        assert.equal(/\"stack\"\s*:/.test(text), false, 'error body has no stack field')
        assert.ok(text.length < 500, 'error body is short JSON')
      }

      async function withAuxApp(
        overrides: Record<string, string>,
        run: (port: number, origin: string) => Promise<void>,
      ): Promise<void> {
        const saved = new Map<string, string | undefined>()
        for (const [key, value] of Object.entries(overrides)) {
          saved.set(key, process.env[key])
          process.env[key] = value
        }
        const auxHome = join('/tmp', `r475-door-${Date.now()}-${randomBytes(4).toString('hex')}`)
        await mkdir(auxHome, { recursive: true })
        let created: Awaited<ReturnType<typeof createMcpAioApp>> | null = null
        let auxServer: ReturnType<typeof createHttpServer> | null = null
        try {
          created = await createMcpAioApp(testConfig(auxHome), { disableScheduler: true })
          const { applyHttpServerRequestLimits } = await import('../server.js')
          auxServer = createHttpServer({ maxHeaderSize: created.requestLimits.maxHeaderBytes }, created.app)
          applyHttpServerRequestLimits(auxServer, created.requestLimits)
          auxServer.listen(0, '127.0.0.1')
          await new Promise<void>((done) => auxServer!.once('listening', () => done()))
          const address = auxServer.address()
          if (!address || typeof address !== 'object') throw new Error('aux door server did not bind')
          const auxPort = (address as { port: number }).port
          await run(auxPort, `http://127.0.0.1:${auxPort}`)
        } finally {
          if (auxServer) {
            auxServer.closeAllConnections?.()
            await new Promise<void>((done) => auxServer!.close(() => done()))
          }
          if (created) await created.stopBackground()
          for (const [key, value] of saved) {
            if (value === undefined) delete process.env[key]
            else process.env[key] = value
          }
          await rm(auxHome, { recursive: true, force: true })
        }
      }

      function bigBody(amount: number): Promise<{ status: number; text: string; connection: string; error: string | null }> {
        return new Promise((resolve) => {
          let writeError: string | null = null
          const body = Buffer.alloc(amount, 0x61)
          const req = httpRequest(
            {
              host: '127.0.0.1',
              port: listenPort,
              method: 'POST',
              path: '/mcp?profile=gateway',
              headers: {
                'Content-Type': 'application/json',
                Accept: 'application/json, text/event-stream',
                Authorization: `Bearer ${token}`,
                'Content-Length': String(body.length),
              },
            },
            (res) => {
              let text = ''
              res.on('data', (chunk) => {
                text += String(chunk)
              })
              res.on('end', () => {
                resolve({
                  status: res.statusCode ?? 0,
                  text,
                  connection: String(res.headers.connection ?? ''),
                  error: writeError,
                })
              })
            },
          )
          req.on('error', (error) => {
            if (!writeError) writeError = `${(error as NodeJS.ErrnoException).code ?? 'ERROR'}: ${error.message}`
          })
          req.end(body)
          setTimeout(() => {
            if (!req.destroyed) req.destroy()
          }, 8000).unref?.()
        })
      }

      // Stated defaults in /api/health and defaults in the one limits module.
      const health = await fetch(`${base}/api/health`)
      assert.equal(health.status, 200, 'health stays 200')
      const healthBody = (await health.json()) as Record<string, any>
      assert.equal(healthBody.ok, true)
      assert.equal(healthBody.limits?.body?.maxBodyBytes, 1024 * 1024, 'health states the JSON body cap')
      assert.equal(healthBody.limits?.body?.maxFormBytes, 64 * 1024, 'health states the form body cap')
      assert.equal(healthBody.limits?.body?.maxOAuthBodyBytes, 64 * 1024, 'health states the OAuth/auth cap')
      assert.equal(healthBody.limits?.body?.maxBatchMessages, 100, 'health states the batch message cap')
      assert.equal(healthBody.limits?.headers?.maxCount, 100, 'health states the header count cap')
      assert.equal(healthBody.limits?.headers?.maxBytes, 16 * 1024, 'health states the header bytes cap')
      assert.equal(healthBody.limits?.timeouts?.requestMs, 30_000, 'health states the request timeout')
      assert.equal(healthBody.limits?.timeouts?.slowBodyMs, 5_000, 'health states the slow-body timeout')
      assert.ok(Array.isArray(healthBody.limits?.paths) && healthBody.limits.paths.length >= 5, 'health states per-path caps')

      // 1. A real 10 MB body gets one short 413 JSON and the connection closes.
      const tenMb = await bigBody(10 * 1024 * 1024)
      assert.equal(tenMb.status, 413, '10 MB body is refused with 413')
      const tenJson = JSON.parse(tenMb.text) as Record<string, unknown>
      assert.equal(tenJson.code, 'REQUEST_BODY_TOO_LARGE')
      assert.equal(tenJson.limitBytes, 1024 * 1024)
      assert.equal(tenMb.connection, 'close', 'oversized body response closes the connection')
      assertShortJsonError(tenMb.text)
      assert.equal((await fetch(`${base}/api/health`)).status, 200, 'server still answers health after 10 MB body')

      // 2. Declared Content-Length over the cap is refused before reading the body.
      const declaredOver = await rawDoor(listenPort, [
        {
          data: rawHead(listenPort, 'POST', '/mcp?profile=gateway', {
            'Content-Type': 'application/json',
            Accept: 'application/json, text/event-stream',
            'Content-Length': String(10 * 1024 * 1024),
          }),
        },
        { data: '{"jsonrpc"' },
      ])
      assert.equal(declaredOver.status, 413, 'declared length over cap is 413 before reading')
      assert.equal((JSON.parse(declaredOver.text) as Record<string, unknown>).code, 'REQUEST_BODY_TOO_LARGE')
      assert.equal((JSON.parse(declaredOver.text) as Record<string, unknown>).declaredBytes, 10 * 1024 * 1024)
      assert.ok(declaredOver.elapsedMs < 1500, 'declared length over cap is refused fast')
      assert.equal(declaredOver.closed, true, 'declared length refusal closes the connection')
      assertShortJsonError(declaredOver.text)

      // 2b. Lying Content-Length smaller than the real bytes: extra bytes are malformed HTTP, never buffered.
      const lieHead = rawHead(listenPort, 'POST', '/mcp?profile=gateway', {
        'Content-Type': 'application/json',
        Accept: 'application/json, text/event-stream',
        'Content-Length': '10',
      })
      const lieBody = Buffer.concat([Buffer.from('{"x":"aaaa'), Buffer.alloc(2 * 1024 * 1024, 0x62), Buffer.from('"]}')])
      const lying = await rawDoor(listenPort, [{ data: lieHead }, { data: lieBody }])
      assert.ok([400, 413].includes(lying.status), `lying Content-Length is refused, got ${lying.status}`)
      const lyingCode = (JSON.parse(lying.text) as Record<string, unknown>).code
      assert.ok(
        lyingCode === 'MALFORMED_HTTP_REQUEST' || lyingCode === 'REQUEST_BODY_TOO_LARGE',
        `lying Content-Length has a clear code, got ${String(lyingCode)}`,
      )
      assert.equal(lying.closed, true, 'lying Content-Length closes the connection')
      assertShortJsonError(lying.text)

      // 3. 200 headers -> 431 TOO_MANY_HEADERS JSON and closed connection.
      const manyHeaders: Record<string, string> = { 'Content-Type': 'application/json', 'Content-Length': '0' }
      for (let i = 0; i < 200; i += 1) manyHeaders[`X-R475-Test-${i}`] = `v${i}`
      const headers200 = await rawDoor(listenPort, [
        { data: rawHead(listenPort, 'POST', '/mcp?profile=gateway', manyHeaders) },
      ])
      assert.equal(headers200.status, 431, '200 headers get 431')
      assert.equal((JSON.parse(headers200.text) as Record<string, unknown>).code, 'TOO_MANY_HEADERS')
      assert.equal((JSON.parse(headers200.text) as Record<string, unknown>).limitCount, 100)
      assert.equal(headers200.closed, true, 'too many headers closes the connection')
      assertShortJsonError(headers200.text)

      // 3b. Header bytes over the server maxHeaderSize: JSON 431 from clientError.
      {
        const { applyHttpServerRequestLimits } = await import('../server.js')
        const headerServer = createHttpServer({ maxHeaderSize: 1024 }, app)
        applyHttpServerRequestLimits(headerServer, { ...requestLimits, maxHeaderBytes: 1024 })
        headerServer.listen(0, '127.0.0.1')
        await new Promise<void>((done) => headerServer.once('listening', () => done()))
        const headerPort = (headerServer.address() as { port: number }).port
        try {
          const hugeHeader = await rawDoor(headerPort, [
            { data: rawHead(headerPort, 'GET', '/api/health', { 'X-R475-Big': 'a'.repeat(2000) }) },
          ])
          assert.equal(hugeHeader.status, 431, 'oversized header block is 431')
          assert.equal((JSON.parse(hugeHeader.text) as Record<string, unknown>).code, 'HEADERS_TOO_LARGE')
          assert.match(String((JSON.parse(hugeHeader.text) as Record<string, unknown>).error), /headers are too large/i)
          assert.equal(hugeHeader.closed, true, 'oversized headers close the connection')
          assertShortJsonError(hugeHeader.text)
        } finally {
          headerServer.closeAllConnections?.()
          await new Promise<void>((done) => headerServer.close(() => done()))
        }
      }

      // 4a. Slow-body timeout: a trickle cannot hold a worker; 408 SLOW_BODY_TIMEOUT JSON.
      await withAuxApp(
        { AGENT_ENV_HTTP_SLOW_BODY_TIMEOUT_MS: '300', AGENT_ENV_HTTP_REQUEST_TIMEOUT_MS: '5000' },
        async (auxPort) => {
          const head = rawHead(auxPort, 'POST', '/mcp?profile=gateway', {
            'Content-Type': 'application/json',
            Accept: 'application/json, text/event-stream',
            'Content-Length': '100',
          })
          const trickle = await rawDoor(auxPort, [
            { data: head },
            { data: '{', delayMs: 40 },
            { data: '"', delayMs: 120 },
            { data: 'j', delayMs: 120 },
            { data: 's', delayMs: 120 },
            { data: 'o', delayMs: 120 },
          ])
          assert.equal(trickle.status, 408, 'slow body gets 408')
          const parsed = JSON.parse(trickle.text) as Record<string, unknown>
          assert.equal(parsed.code, 'SLOW_BODY_TIMEOUT')
          assert.equal(parsed.timeoutMs, 300)
          assert.equal(trickle.closed, true, 'slow-body timeout closes the connection')
          assertShortJsonError(trickle.text)
        },
      )

      // 4b. Request timeout: overall request deadline fires with 408 REQUEST_TIMEOUT JSON.
      await withAuxApp(
        { AGENT_ENV_HTTP_REQUEST_TIMEOUT_MS: '300', AGENT_ENV_HTTP_SLOW_BODY_TIMEOUT_MS: '5000' },
        async (auxPort) => {
          const head = rawHead(auxPort, 'POST', '/mcp?profile=gateway', {
            'Content-Type': 'application/json',
            Accept: 'application/json, text/event-stream',
            'Content-Length': '100',
          })
          const trickle = await rawDoor(auxPort, [
            { data: head },
            { data: '{', delayMs: 40 },
            { data: '"', delayMs: 120 },
            { data: 'j', delayMs: 120 },
            { data: 's', delayMs: 120 },
            { data: 'o', delayMs: 120 },
          ])
          assert.equal(trickle.status, 408, 'request deadline gets 408')
          const parsed = JSON.parse(trickle.text) as Record<string, unknown>
          assert.equal(parsed.code, 'REQUEST_TIMEOUT')
          assert.equal(parsed.timeoutMs, 300)
          assert.equal(trickle.closed, true, 'request timeout closes the connection')
          assertShortJsonError(trickle.text)
        },
      )

      // 5. Broken JSON, wrong Content-Type, bad Origin, missing Accept each get one short code.
      const brokenHead = rawHead(listenPort, 'POST', '/mcp?profile=gateway', {
        'Content-Type': 'application/json',
        Accept: 'application/json, text/event-stream',
        Authorization: `Bearer ${token}`,
        'Content-Length': '11',
      })
      const broken = await rawDoor(listenPort, [{ data: brokenHead }, { data: '{"jsonrpc":' }])
      assert.equal(broken.status, 400, 'broken JSON is 400')
      assert.equal((JSON.parse(broken.text) as Record<string, unknown>).code, 'INVALID_JSON')
      assertShortJsonError(broken.text)

      const wrongType = await rawDoor(listenPort, [
        {
          data: rawHead(listenPort, 'POST', '/mcp?profile=gateway', {
            'Content-Type': 'text/plain',
            Accept: 'application/json, text/event-stream',
            'Content-Length': '5',
          }),
          },
        { data: 'hello' },
      ])
      assert.equal(wrongType.status, 415, 'wrong Content-Type is 415')
      assert.equal((JSON.parse(wrongType.text) as Record<string, unknown>).code, 'UNSUPPORTED_MEDIA_TYPE')
      assertShortJsonError(wrongType.text)

      const pingText = JSON.stringify({ jsonrpc: '2.0', id: 9, method: 'ping', params: {} })
      const badOrigin = await rawDoor(listenPort, [
        {
          data: rawHead(listenPort, 'POST', '/mcp?profile=gateway', {
            'Content-Type': 'application/json',
            Accept: 'application/json, text/event-stream',
            Authorization: `Bearer ${token}`,
            Origin: 'https://evil.example',
            'Content-Length': String(Buffer.byteLength(pingText)),
          }),
          },
        { data: pingText },
      ])
      assert.equal(badOrigin.status, 403, 'bad Origin is 403')
      assert.equal((JSON.parse(badOrigin.text) as Record<string, unknown>).code, 'ORIGIN_NOT_ALLOWED')
      assert.match(badOrigin.text, /Origin header is not allowed/)
      assertShortJsonError(badOrigin.text)

      const missingAccept = await rawDoor(listenPort, [
        {
          data: rawHead(listenPort, 'POST', '/mcp?profile=gateway', {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
            'Content-Length': String(Buffer.byteLength(pingText)),
          }),
          },
        { data: pingText },
      ])
      assert.equal(missingAccept.status, 406, 'missing Accept is 406')
      assert.equal((JSON.parse(missingAccept.text) as Record<string, unknown>).code, 'NOT_ACCEPTABLE')
      assertShortJsonError(missingAccept.text)

      // 6. Oversized cursor and session id get clear 400 codes.
      const hugeCursor = await rawDoor(listenPort, [
        { data: rawHead(listenPort, 'GET', `/api/audit?cursor=${'c'.repeat(2000)}`, { Accept: 'application/json' }) },
      ])
      assert.equal(hugeCursor.status, 400, 'oversized cursor is 400')
      assert.equal((JSON.parse(hugeCursor.text) as Record<string, unknown>).code, 'CURSOR_TOO_LARGE')
      assertShortJsonError(hugeCursor.text)

      const hugeSession = await rawDoor(listenPort, [
        {
          data: rawHead(listenPort, 'POST', '/mcp?profile=gateway', {
            'Content-Type': 'application/json',
            Accept: 'application/json, text/event-stream',
            Authorization: `Bearer ${token}`,
            'Mcp-Session-Id': 's'.repeat(300),
            'Content-Length': String(Buffer.byteLength(pingText)),
          }),
          },
        { data: pingText },
      ])
      assert.equal(hugeSession.status, 400, 'oversized session id is 400')
      assert.equal((JSON.parse(hugeSession.text) as Record<string, unknown>).code, 'SESSION_ID_TOO_LARGE')
      assertShortJsonError(hugeSession.text)

      // 7. OAuth token, register/user auth, upload and feedback paths use their stated caps.
      const tokenDeclared = await rawDoor(listenPort, [
        {
          data: rawHead(listenPort, 'POST', '/token', {
            'Content-Type': 'application/x-www-form-urlencoded',
            'Content-Length': String(10 * 1024 * 1024),
          }),
        },
      ])
      assert.equal(tokenDeclared.status, 413, 'token endpoint 10 MB declared body is 413')
      const tokenJson = JSON.parse(tokenDeclared.text) as Record<string, unknown>
      assert.equal(tokenJson.code, 'REQUEST_BODY_TOO_LARGE')
      assert.equal(tokenJson.limitBytes, 64 * 1024)
      assert.equal(tokenDeclared.closed, true, 'token oversized body closes the connection')

      const chunkedHead = rawHead(listenPort, 'POST', '/token', {
        'Content-Type': 'application/x-www-form-urlencoded',
        'Transfer-Encoding': 'chunked',
      })
      const chunkedChunks: Array<{ data: string | Buffer }> = [{ data: chunkedHead }]
      for (let i = 0; i < 40; i += 1) {
        const chunk = Buffer.alloc(4096, 0x61)
        chunkedChunks.push({ data: `${chunk.length.toString(16)}\r\n` }, { data: chunk }, { data: '\r\n' })
      }
      chunkedChunks.push({ data: '0\r\n\r\n' })
      const tokenChunked = await rawDoor(listenPort, chunkedChunks)
      assert.equal(tokenChunked.status, 413, 'chunked token body over 64 KB is 413')
      assert.equal((JSON.parse(tokenChunked.text) as Record<string, unknown>).code, 'REQUEST_BODY_TOO_LARGE')
      assert.equal((JSON.parse(tokenChunked.text) as Record<string, unknown>).limitBytes, 64 * 1024)
      assert.equal(tokenChunked.closed, true, 'chunked token oversized body closes the connection')

      for (const [path, cap] of [
        ['/oauth/register', 64 * 1024],
        ['/api/auth/login', 64 * 1024],
        ['/api/sources/demo/import', 1024 * 1024],
        ['/api/feedback/demo/review', 1024 * 1024],
      ] as Array<[string, number]>) {
        const tooBig = await rawDoor(listenPort, [
          {
            data: rawHead(listenPort, 'POST', path, {
              'Content-Type': 'application/json',
              'Content-Length': String(2 * 1024 * 1024),
            }),
          },
        ])
        assert.equal(tooBig.status, 413, `${path} oversized declared body is 413`)
        const parsed = JSON.parse(tooBig.text) as Record<string, unknown>
        assert.equal(parsed.code, 'REQUEST_BODY_TOO_LARGE', `${path} too-large code`)
        assert.equal(parsed.limitBytes, cap, `${path} stated cap`)
        assert.equal(tooBig.closed, true, `${path} closes the connection`)
      }

      // 7b. R504: a JSON-RPC batch over 100 messages is refused with 400 BATCH_TOO_LARGE.
      const batchPing = (count: number) =>
        Array.from({ length: count }, (_, index) => ({ jsonrpc: '2.0', id: index + 1, method: 'ping', params: {} }))
      const overBatch = await post(batchPing(101))
      assert.equal(overBatch.status, 400, 'a 101-message batch is refused')
      const overBatchJson = JSON.parse(overBatch.text) as Record<string, unknown>
      assert.equal(overBatchJson.code, 'BATCH_TOO_LARGE')
      assert.equal(overBatchJson.limitMessages, 100)
      assert.equal(overBatchJson.received, 101)
      assertShortJsonError(overBatch.text)
      const maxBatch = await post(batchPing(100))
      assert.equal(maxBatch.status, 200, 'a 100-message batch is still accepted')

      // 8. Correct clients still work after every refused request.
      const afterHealth = await fetch(`${base}/api/health`)
      assert.equal(afterHealth.status, 200, 'health still 200 after hostile requests')
      const correct = await post(legacyList, { headers: { 'MCP-Protocol-Version': LEGACY_WITH_HEADER } })
      assert.equal(correct.status, 200, 'normal legacy MCP tools/list still succeeds')
      const modern = await post(modernBody('server/discover'), { headers: modernHeaders('server/discover') })
      assert.equal(modern.status, 200, 'normal modern MCP server/discover still succeeds')
      console.log('PASS R475 request door limits: 10 MB, lying length, 200 headers, max bytes, slow/request timeout, malformed input, path caps, batch cap (R504), correct call')
    })

    // R513: a caller rotating tokens cannot evict another caller's active modern bus.
    {
      let created = 0
      const pool = new ModernBusPool<{ key: string; listenerCount: number }>((key) => {
        created += 1
        return { key, listenerCount: 0 }
      }, 3)
      const first = pool.get('first')
      first.listenerCount = 1
      pool.get('second')
      pool.get('third')
      // A fourth owner evicts an idle bus (second), never the active first.
      const fourth = pool.get('fourth')
      assert.equal(first.listenerCount, 1)
      assert.equal(pool.get('first'), first, 'active bus survives and is reused')
      assert.equal(pool.stats().activeBuses, 1)
      // Repeated lookups touch the LRU order: an idle bus that was just used stays longer.
      pool.get('third')
      pool.get('fifth')
      const sixth = pool.get('sixth')
      assert.ok(fourth && sixth, 'idle buses are still capped and recreated on demand')
      assert.ok(pool.stats().busCount <= 4, 'active bus is extra on top of the cap, never evicted')
      // With every bus active the pool grows instead of dropping a listener.
      pool.get('second').listenerCount = 1
      pool.get('third').listenerCount = 1
      const more = pool.get('seventh')
      assert.ok(more)
      assert.equal(pool.get('first'), first, 'active bus still never evicted')
      assert.ok(created >= 7)
      pool.clear()
      assert.equal(pool.stats().busCount, 0)
      console.log('PASS R513 modern bus pool: LRU, idle-only eviction, active listeners protected')
    }

    // R514: scope elevations never evict another caller's live grant.
    {
      const grants = new Map<string, { expiresAt: number }>()
      const now = 10_000
      assert.equal(reserveScopeElevation(grants, 'a', { expiresAt: now + 60_000 }, 2, now).ok, true)
      assert.equal(reserveScopeElevation(grants, 'b', { expiresAt: now + 30_000 }, 2, now).ok, true)
      const refused = reserveScopeElevation(grants, 'c', { expiresAt: now + 60_000 }, 2, now)
      assert.equal(refused.ok, false)
      assert.equal(grants.has('a') && grants.has('b'), true, 'live grants of others stay')
      assert.equal('retryAfterSec' in refused && refused.retryAfterSec, 30)
      // The same caller can always re-grant and refresh its own entry.
      assert.equal(reserveScopeElevation(grants, 'a', { expiresAt: now + 120_000 }, 2, now).ok, true)
      assert.equal(grants.get('a')?.expiresAt, now + 120_000)
      // Expired grants are reclaimed before the cap is checked.
      assert.equal(reserveScopeElevation(grants, 'c', { expiresAt: now + 60_000 }, 2, now + 31_000).ok, true)
      assert.equal(grants.has('b'), false)
      console.log('PASS R514 scope elevation cap: no eviction of live grants, own re-grant, expiry reclaim')
    }

    // R515: a caller cannot evict another caller's live SSE ticket.
    {
      const tickets = new Map<string, { expiresAt: number; ownerKey?: string }>()
      const now = 20_000
      assert.equal(SSE_TICKETS_PER_CALLER, 10)
      assert.equal(reserveSseTicket(tickets, 't1', 'a', { expiresAt: now + 60_000 }, 2, 1, now).ok, true)
      const ownFull = reserveSseTicket(tickets, 't2', 'a', { expiresAt: now + 60_000 }, 2, 1, now)
      assert.equal(ownFull.ok, false)
      assert.equal('reason' in ownFull && ownFull.reason, 'caller')
      assert.equal(reserveSseTicket(tickets, 't3', 'b', { expiresAt: now + 30_000 }, 2, 1, now).ok, true)
      const totalFull = reserveSseTicket(tickets, 't4', 'c', { expiresAt: now + 60_000 }, 2, 1, now)
      assert.equal(totalFull.ok, false)
      assert.equal('reason' in totalFull && totalFull.reason, 'total')
      assert.equal('retryAfterSec' in totalFull && totalFull.retryAfterSec, 30)
      assert.equal(tickets.has('t1') && tickets.has('t3'), true, 'other caller tickets stay live')
      // One-time exchange deletes the ticket, freeing a slot.
      tickets.delete('t3')
      assert.equal(reserveSseTicket(tickets, 't4', 'c', { expiresAt: now + 60_000 }, 2, 1, now).ok, true)
      console.log('PASS R515 SSE ticket cap: per-caller and total limits refuse instead of evicting live tickets')
    }

    // R517: open SSE streams are capped per caller and in total.
    {
      const limiter = new SseStreamLimiter(2, 3)
      assert.equal(SSE_STREAMS_PER_CALLER, 10)
      assert.equal(SSE_STREAMS_MAX, 200)
      assert.equal(limiter.tryOpen('a').ok, true)
      assert.equal(limiter.tryOpen('a').ok, true)
      const ownFull = limiter.tryOpen('a')
      assert.equal(ownFull.ok, false)
      assert.equal('reason' in ownFull && ownFull.reason, 'caller')
      assert.equal(limiter.tryOpen('b').ok, true)
      const totalFull = limiter.tryOpen('c')
      assert.equal(totalFull.ok, false)
      assert.equal('reason' in totalFull && totalFull.reason, 'total')
      assert.equal(limiter.stats().active, 3)
      limiter.close('a')
      assert.equal(limiter.tryOpen('c').ok, true, 'closing a stream frees a slot')
      limiter.close('a')
      limiter.close('a')
      assert.equal(limiter.stats().active, 2, 'duplicate close never underflows')
      console.log('PASS R517 open SSE stream cap: per-caller and total limits, close frees a slot')
    }

    console.log('TRANSPORT CONFORMANCE SUITE PASSED')
  } finally {
    slowServer.closeAllConnections?.()
    await new Promise<void>((done) => slowServer.close(() => done()))
    await stopBackground()
    server.closeAllConnections?.()
    await new Promise<void>((done) => server.close(() => done()))
    await rm(home, { recursive: true, force: true })
  }
}

async function section(name: string, run: () => Promise<void>): Promise<void> {
  await run()
  console.log(`PASS ${name}`)
}

main().catch((error) => {
  console.error(error)
  process.exit(1)
})
