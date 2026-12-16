/**
 * MCP Streamable HTTP transport conformance suite.
 *
 * Current specification: MCP 2026-07-28 (stateless Streamable HTTP: POST only,
 * no sessions, no GET stream, no Last-Event-ID resumption, no ping).
 * Backwards compatibility: legacy 2025-era handshake (`initialize`) served by
 * the stateless fallback, which still honours the 2025-11-25 rules for
 * MCP-Protocol-Version, Accept, SSE responses and notifications.
 *
 * Sections match the checklist in docs/transport-conformance.md:
 *   1. Origin validation
 *   2. MCP-Protocol-Version header and version negotiation
 *   3. Accept and Content-Type
 *   4. SSE events and Last-Event-ID / resumability
 *   5. Session management: Mcp-Session-Id, GET and DELETE
 *   6. Initialization, ping and notifications/cancelled
 *   7. Real MCP SDK client end to end
 *
 * Run from console/:
 *   npx tsx tests/transport-conformance.test.ts
 */
import assert from 'node:assert/strict'
import { mkdir, rm } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client'
import { LATEST_PROTOCOL_VERSION, SUPPORTED_PROTOCOL_VERSIONS } from '@modelcontextprotocol/server'

import { config } from '../agent-env-mcp-server/src/config.js'
import type { Config } from '../agent-env-mcp-server/src/config.js'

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

async function main(): Promise<void> {
  const home = join('/tmp', `transport-conformance-${Date.now()}`)
  await mkdir(home, { recursive: true })
  const { createMcpAioApp } = await import('../server.js')
  const { app, stopBackground } = await createMcpAioApp(testConfig(home), { disableScheduler: true })
  const server = app.listen(0, '127.0.0.1')
  await new Promise<void>((done) => server.once('listening', () => done()))
  const address = server.address()
  if (!address || typeof address !== 'object') throw new Error('the app did not bind a port')
  const base = `http://127.0.0.1:${address.port}`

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
    // 2. MCP-Protocol-Version header and version negotiation
    // ---------------------------------------------------------------
    await section('2. MCP-Protocol-Version and version negotiation', async () => {
      // Legacy fingerprint: initialize echoes every protocol version the SDK supports.
      for (const version of SUPPORTED_PROTOCOL_VERSIONS) {
        const negotiated = await post(legacyInitialize(version))
        assert.equal(negotiated.status, 200, `initialize ${version} must answer 200`)
        assert.equal(negotiated.payload?.result?.protocolVersion, version, `initialize must echo ${version}`)
        assert.equal(negotiated.payload?.result?.serverInfo?.name, 'mcp-aio')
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
        'mcp-aio',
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
      assert.equal(initialized.headers.get('mcp-session-id'), null, 'stateless server does not mint a session id')

      const withSession = await post(legacyList, {
        headers: { 'MCP-Protocol-Version': LEGACY_WITH_HEADER, 'Mcp-Session-Id': 'client-session-123' },
      })
      assert.equal(withSession.status, 200, 'a client-supplied Mcp-Session-Id is ignored, not rejected')
      assert.equal(withSession.headers.get('mcp-session-id'), null, 'the session id is not echoed in the standard header')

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

      const legacyDelete = await raw('DELETE', {
        headers: { 'MCP-Protocol-Version': LEGACY_WITH_HEADER, 'Mcp-Session-Id': 'client-session-123' },
      })
      assert.equal(legacyDelete.status, 405, 'DELETE: server does not offer session termination (405)')
      assert.equal(legacyDelete.payload?.error?.code, -32000)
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
      assert.equal(initialize.payload?.result?.serverInfo?.name, 'mcp-aio')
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
        assert.equal(client.getServerVersion()?.name, 'mcp-aio', 'the SDK client sees the server identity')
        const listed = await client.listTools()
        assert.equal(listed.tools.length, 3, 'gateway profile lists three tools')
      } finally {
        await client.close().catch(() => undefined)
        await transport.close().catch(() => undefined)
      }
    })

    console.log('TRANSPORT CONFORMANCE SUITE PASSED')
  } finally {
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
