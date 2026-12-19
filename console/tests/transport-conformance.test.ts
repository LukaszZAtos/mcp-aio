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
 *   12. Readiness watchlist reflects the completed T52 audit (R261 / R254)
 *
 * Run from console/:
 *   npx tsx tests/transport-conformance.test.ts
 */
import assert from 'node:assert/strict'
import { createHash, randomBytes } from 'node:crypto'
import { mkdir, readFile, rm } from 'node:fs/promises'
import { createServer as createLocalServer, request as httpRequest } from 'node:http'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client'
import { LATEST_PROTOCOL_VERSION, SUPPORTED_PROTOCOL_VERSIONS } from '@modelcontextprotocol/server'

import { config } from '../agent-env-mcp-server/src/config.js'
import type { Config } from '../agent-env-mcp-server/src/config.js'
import { MANUAL } from '../agent-env-mcp-server/src/manual.js'
import { SERVER_CARD_NAME } from '../agent-env-mcp-server/src/lib/server-identity.js'
import type { LegacyMcpLimits } from '../src/server/legacy-mcp.js'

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
  const { app, stopBackground } = await createMcpAioApp(testConfig(home), { disableScheduler: true })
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
          Origin: 'https://mcp.zielu.uk',
          'X-Forwarded-Proto': 'https',
          'X-Forwarded-Host': 'mcp.zielu.uk',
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
      ): Promise<{ base: string; token: string; close: () => Promise<void> }> => {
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
        { name: 'GET /api/artifacts bad Host none', method: 'GET', path: '/api/artifacts', as: 'none', host: 'evil.example', expect: 401, code: 'AUTH_TOKEN_MISSING' },
        { name: 'GET /api/artifacts bad Host wrong scope', method: 'GET', path: '/api/artifacts', as: 'mcpOnly', host: 'evil.example', expect: 403, code: 'AUTH_SCOPE_REQUIRED' },
        { name: 'GET /api/artifacts bad Host admin', method: 'GET', path: '/api/artifacts', as: 'admin', host: 'evil.example', expect: 200, check: (r) => assert.ok(Array.isArray(r.json?.artifacts), 'Host is checked on /mcp; API routes rely on bearer auth and still require it') },
        { name: 'GET /api/overview bad Host none', method: 'GET', path: '/api/overview', as: 'none', host: 'evil.example', expect: 401, code: 'AUTH_TOKEN_MISSING' },
        { name: 'GET /api/mcp/sessions bad Host none', method: 'GET', path: '/api/mcp/sessions', as: 'none', host: 'evil.example', expect: 401, code: 'AUTH_TOKEN_MISSING' },
        { name: 'POST /api/events/ticket bad Host none', method: 'POST', path: '/api/events/ticket', as: 'none', host: 'evil.example', expect: 401, code: 'AUTH_TOKEN_MISSING' },
        { name: 'GET /api/artifacts missing Host none', method: 'GET', path: '/api/artifacts', as: 'none', omitHost: true, expect: 401, code: 'AUTH_TOKEN_MISSING' },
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
