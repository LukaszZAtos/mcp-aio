/**
 * Failure-injection recovery suite.
 *
 * Drives the built server over the real HTTP transport and real proxies and
 * records what a client actually sees when a connection breaks:
 *   1. nginx and Caddy killed in the middle of a live SSE stream
 *   2. the server killed during a long tool call, then restarted
 *   3. an expired one-time SSE ticket
 *   4. a client with a short timeout while the server is still working
 *   5. a slow reader that stops reading the SSE stream
 *   6. a socket break after a write completed and its idempotency record was
 *      persisted; the retry with the same Idempotency-Key must not write twice
 *   7. tools/list retry-safety labels for every tool
 *
 * Every endpoint is on 127.0.0.1. No external network is needed.
 * Run from console/ after `npm run build:server`:
 *   NGINX_BIN=... CADDY_BIN=... npx tsx tests/failure-recovery.test.ts
 */
import assert from 'node:assert/strict'
import { createServer as createHttpServer, type Server } from 'node:http'
import { rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import {
  LEGACY,
  MODERN,
  delay,
  errorMessage,
  startBuiltServer,
  startSlowUpstream,
  withTimeout,
  type BuiltServer,
  type SlowUpstream,
} from './interop/harness.js'
import { startCaddy, startDropAfterResponseProxy, startNginx, type DropProxy, type ProxyRun } from './interop/fault-proxies.js'
import { RETRY_SAFETY_FROZEN_EXCEPTIONS, retrySafetyFor } from '../agent-env-mcp-server/src/lib/tool-surface.js'

const MAX_SUITE_MS = 120_000
const RUN_ID = `${Date.now()}-${Math.random().toString(16).slice(2, 8)}`

interface ScenarioResult {
  name: string
  transport: string
  totalMs: number
  clientSees: {
    error?: string
    status?: number
    errorCode?: string
    responseComplete: boolean
    recognizedFailure: boolean
    detail: string
  }
  retrySafety: string
  retry: { attempted: boolean; ok: boolean; detail: string }
}

const results: ScenarioResult[] = []

function payloadOf(contentType: string, text: string): Record<string, unknown> {
  if (!contentType.includes('text/event-stream')) return JSON.parse(text) as Record<string, unknown>
  const messages = sseMessages(text)
  return messages[messages.length - 1] ?? {}
}

function modernHeaders(token: string, method: string, name?: string): Record<string, string> {
  return {
    'Content-Type': 'application/json',
    Accept: 'application/json, text/event-stream',
    Authorization: `Bearer ${token}`,
    'MCP-Protocol-Version': MODERN,
    'Mcp-Method': method,
    ...(name ? { 'Mcp-Name': name } : {}),
  }
}

function modernBody(method: string, params: Record<string, unknown> = {}): string {
  return JSON.stringify({
    jsonrpc: '2.0',
    id: 1,
    method,
    params: {
      ...params,
      _meta: {
        'io.modelcontextprotocol/protocolVersion': MODERN,
        'io.modelcontextprotocol/clientInfo': { name: 'failure-recovery-suite', version: '1.0.0' },
        'io.modelcontextprotocol/clientCapabilities': {},
      },
    },
  })
}

async function modernRpc(
  base: string,
  token: string,
  method: string,
  params: Record<string, unknown> = {},
  options: { name?: string; signal?: AbortSignal; headers?: Record<string, string> } = {},
): Promise<{ status: number; payload: Record<string, unknown>; text: string }> {
  const res = await fetch(`${base}/mcp?profile=full`, {
    method: 'POST',
    headers: { ...modernHeaders(token, method, options.name), ...(options.headers ?? {}) },
    body: modernBody(method, params),
    ...(options.signal ? { signal: options.signal } : {}),
  })
  const text = await res.text()
  return { status: res.status, payload: payloadOf(res.headers.get('content-type') ?? '', text), text }
}

interface ModernToolResult {
  status: number
  isError: boolean
  text: string
  json: Record<string, any>
  payload: Record<string, unknown>
}

async function callModernTool(
  base: string,
  token: string,
  name: string,
  args: Record<string, unknown>,
  extraHeaders: Record<string, string> = {},
): Promise<ModernToolResult> {
  const res = await modernRpc(base, token, 'tools/call', { name, arguments: args }, { name, headers: extraHeaders })
  const result = (res.payload.result ?? {}) as { isError?: boolean; content?: Array<{ type?: string; text?: string }> }
  const text = (result.content ?? []).map((item) => (item?.type === 'text' ? item.text ?? '' : '')).join('\n')
  let json: Record<string, any> = {}
  try {
    json = JSON.parse(text) as Record<string, any>
  } catch {
    json = {}
  }
  return { status: res.status, isError: Boolean(result.isError), text, json, payload: res.payload }
}

function legacyHeaders(token: string, sid?: string): Record<string, string> {
  return {
    'Content-Type': 'application/json',
    Accept: 'application/json, text/event-stream',
    Authorization: `Bearer ${token}`,
    'MCP-Protocol-Version': LEGACY,
    ...(sid ? { 'Mcp-Session-Id': sid } : {}),
  }
}

async function initializeLegacy(base: string, token: string): Promise<string> {
  const res = await fetch(`${base}/mcp?profile=full`, {
    method: 'POST',
    headers: legacyHeaders(token),
    body: JSON.stringify({
      jsonrpc: '2.0',
      id: 1,
      method: 'initialize',
      params: { protocolVersion: LEGACY, capabilities: {}, clientInfo: { name: 'failure-recovery-suite', version: '1.0.0' } },
    }),
  })
  const text = await res.text()
  if (res.status !== 200) throw new Error(`legacy initialize failed (${res.status}): ${text.slice(0, 300)}`)
  const sid = res.headers.get('mcp-session-id') ?? ''
  if (!/^mcp_[a-f0-9]{32}$/.test(sid)) throw new Error(`legacy initialize minted no session id: ${JSON.stringify(sid)}`)
  return sid
}

interface LegacySseStream {
  res: Response
  reader: ReadableStreamDefaultReader<Uint8Array>
  decoder: TextDecoder
}

async function openLegacySse(
  base: string,
  token: string,
  sid: string,
  id: number,
  tool: string,
  args: Record<string, unknown>,
  signal?: AbortSignal,
): Promise<LegacySseStream> {
  const res = await fetch(`${base}/mcp?profile=full`, {
    method: 'POST',
    headers: legacyHeaders(token, sid),
    body: JSON.stringify({ jsonrpc: '2.0', id, method: 'tools/call', params: { name: tool, arguments: args } }),
    ...(signal ? { signal } : {}),
  })
  if (res.status !== 200) {
    throw new Error(`legacy SSE tool call failed (${res.status}): ${(await res.text()).slice(0, 300)}`)
  }
  if (!(res.headers.get('content-type') ?? '').includes('text/event-stream')) {
    throw new Error(`legacy tool call is not SSE: ${res.headers.get('content-type')}`)
  }
  const reader = res.body?.getReader()
  if (!reader) throw new Error('legacy SSE response has no body')
  return { res, reader, decoder: new TextDecoder() }
}

async function readChunk(stream: LegacySseStream, timeoutMs: number): Promise<string> {
  const { done, value } = await withTimeout(stream.reader.read(), timeoutMs, 'SSE chunk')
  if (done || !value) return ''
  return stream.decoder.decode(value, { stream: true })
}

async function readRest(
  stream: LegacySseStream,
  initial = '',
  timeoutMs = 3000,
): Promise<{ text: string; error: string | null }> {
  let text = initial
  try {
    for (;;) {
      const { done, value } = await withTimeout(stream.reader.read(), timeoutMs, 'SSE stream end')
      if (done) break
      if (value) text += stream.decoder.decode(value, { stream: true })
    }
    text += stream.decoder.decode()
    return { text, error: null }
  } catch (error) {
    text += stream.decoder.decode()
    return { text, error: errorMessage(error) }
  }
}

function sseMessages(text: string): Array<Record<string, any>> {
  const messages: Array<Record<string, any>> = []
  for (const line of text.split(/\r?\n/)) {
    if (!line.startsWith('data:')) continue
    const data = line.slice(5).trim()
    if (!data) continue
    try {
      const parsed = JSON.parse(data) as unknown
      if (parsed && typeof parsed === 'object') messages.push(parsed as Record<string, any>)
    } catch {
      // Priming events and comments carry no JSON payload.
    }
  }
  return messages
}

function hasSseResult(text: string, id: number): boolean {
  const message = sseMessages(text).find((entry) => entry.id === id)
  if (!message || !message.result) return false
  const blocks = (message.result as { content?: Array<{ type?: string; text?: string }> }).content ?? []
  const body = blocks.map((block) => (block?.type === 'text' ? block.text ?? '' : '')).join('\n')
  return body.includes('slow-ok')
}

function record(result: ScenarioResult): void {
  results.push(result)
  const status = result.retry.ok ? 'PASS' : 'FAIL'
  console.log(
    `[failure] ${status} ${result.name} (${result.totalMs} ms) — ${result.clientSees.errorCode ?? result.clientSees.error ?? 'complete'} — ` +
      `retry ${result.retry.ok ? 'safe' : 'unsafe'}: ${result.retry.detail}`,
  )
}

async function scenarioRetrySafety(base: string, token: string): Promise<void> {
  const started = performance.now()
  const tools: Array<{ name: string; description?: string; annotations?: Record<string, unknown> }> = []
  let cursor: string | undefined
  for (;;) {
    const listed = await modernRpc(base, token, 'tools/list', cursor ? { cursor } : {})
    assert.equal(listed.status, 200, 'modern tools/list must answer 200')
    const page = (listed.payload.result ?? {}) as {
      tools?: Array<{ name: string; description?: string; annotations?: Record<string, unknown> }>
      nextCursor?: string
    }
    tools.push(...(page.tools ?? []))
    cursor = page.nextCursor
    if (!cursor) break
  }
  assert.equal(tools.length, 391, `expected the full catalogue of 391 tools, got ${tools.length} tools`)
  const counts: Record<string, number> = { safe_read_only: 0, safe_idempotent: 0, never_retry: 0 }
  const retryText: Record<string, string> = {
    safe_read_only: 'Retry safety: safe_read_only.',
    safe_idempotent: 'Retry safety: safe_idempotent (same arguments have no extra effect).',
    never_retry: 'Retry safety: never_retry (retry only with the same Idempotency-Key).',
  }
  const annotationKeys = ['destructiveHint', 'idempotentHint', 'openWorldHint', 'readOnlyHint']
  for (const tool of tools) {
    const annotations = (tool.annotations ?? {}) as Record<string, unknown>
    const keys = Object.keys(annotations).sort()
    assert.deepEqual(keys, annotationKeys, `${tool.name} must use exactly the four camelCase MCP annotation fields`)
    for (const key of annotationKeys) {
      assert.equal(typeof annotations[key], 'boolean', `${tool.name} annotation ${key} must be boolean`)
    }
    const readOnly = annotations.readOnlyHint === true
    const idempotent = annotations.idempotentHint === true
    assert.equal(readOnly && annotations.destructiveHint === true, false, `${tool.name} cannot be destructive and read-only`)
    const expected = retrySafetyFor(readOnly, idempotent)
    // @ai-sdk/mcp 2.0.120: isRepeatableTool = readOnlyHint === true || idempotentHint === true
    const aiSdkRepeatable = readOnly || idempotent
    assert.equal(aiSdkRepeatable, expected !== 'never_retry', `${tool.name} @ai-sdk retry rule and retrySafetyFor disagree`)
    counts[expected] = (counts[expected] ?? 0) + 1
    const description = String(tool.description ?? '')
    assert.equal(description.split('Retry safety:').length - 1, 1, `tool ${tool.name} must have one Retry safety field`)
    assert.ok(description.includes(retryText[expected]), `tool ${tool.name} must say "${retryText[expected]}"`)
    assert.ok(description.length <= 350, `tool ${tool.name} description grew to ${description.length} chars`)
  }
  assert.deepEqual(counts, { safe_read_only: 182, safe_idempotent: 108, never_retry: 101 })
  for (const [name, annotations] of Object.entries(RETRY_SAFETY_FROZEN_EXCEPTIONS)) {
    const tool = tools.find((entry) => entry.name === name)
    assert.ok(tool, `pinned retry-safety exception ${name} disappeared`)
    assert.deepEqual(tool.annotations, annotations, `${name} annotation pair changed; update the release decision and R423 test together`)
    assert.notEqual(retrySafetyFor(annotations.readOnlyHint, annotations.idempotentHint), 'never_retry')
  }
  for (const name of ['http_request', 'sandbox_exec', 'git_commit', 'pr_create', 'deploy_run']) {
    const tool = tools.find((entry) => entry.name === name)
    assert.ok(tool, `side-effect guard tool ${name} disappeared`)
    assert.ok(String(tool.description ?? '').includes('Retry safety: never_retry'), `${name} has side effects and must stay never_retry`)
  }
  const byName = new Map(tools.map((tool) => [tool.name, tool]))
  const expectedSamples: Record<string, string> = {
    memory_get: 'safe_read_only',
    web_fetch: 'safe_read_only',
    fs_read: 'safe_read_only',
    memory_set: 'safe_idempotent',
    task_add: 'safe_idempotent',
    fs_write: 'safe_idempotent',
    http_request: 'never_retry',
    sandbox_exec: 'never_retry',
    git_commit: 'never_retry',
  }
  for (const [name, label] of Object.entries(expectedSamples)) {
    const description = String(byName.get(name)?.description ?? '')
    assert.ok(description.includes(`Retry safety: ${label}`), `${name} must advertise Retry safety: ${label}`)
  }
  for (const label of ['safe_read_only', 'safe_idempotent', 'never_retry'] as const) {
    assert.ok((counts[label] ?? 0) > 0, `retry class ${label} is empty`)
  }
  record({
    name: 'retry-safety-labels',
    transport: 'modern tools/list',
    totalMs: Math.round(performance.now() - started),
    clientSees: {
      responseComplete: true,
      recognizedFailure: true,
      detail: `every tool description carries Retry safety; counts=${JSON.stringify(counts)}`,
    },
    retrySafety: 'all classes present',
    retry: {
      attempted: false,
      ok: true,
      detail: `read_only=${counts.safe_read_only}, idempotent=${counts.safe_idempotent}, never_retry=${counts.never_retry}`,
    },
  })
}

async function scenarioProxyDrop(
  label: 'nginx' | 'caddy',
  startProxy: (upstreamPort: number) => Promise<ProxyRun>,
  upstreamPort: number,
  server: BuiltServer,
  slow: SlowUpstream,
): Promise<void> {
  const started = performance.now()
  let proxy: ProxyRun | null = null
  let retryProxy: ProxyRun | null = null
  try {
    proxy = await startProxy(upstreamPort)
    const sid = await initializeLegacy(proxy.origin, server.token)
    const id = `proxy-drop-${label}-${RUN_ID}`
    const stream = await openLegacySse(proxy.origin, server.token, sid, 10, 'web_fetch', {
      url: slow.urlFor(1500, id),
    })
    const first = await readChunk(stream, 2500)
    const firstChunkAt = performance.now()
    assert.ok(/^id:\s*\S+/m.test(first), `${label}: first SSE chunk must be the priming event, got ${JSON.stringify(first.slice(0, 120))}`)
    await slow.waitFor(id, (stats) => stats.hits >= 1, 2000, `${label}: slow upstream hit`)
    await proxy.killHard()
    const killedAfterChunkMs = Math.round(performance.now() - firstChunkAt)
    const rest = await readRest(stream, first, 2500)
    assert.equal(hasSseResult(rest.text, 10), false, `${label}: a broken proxy must not deliver the tool result`)
    const clientError = rest.error ?? 'stream ended without a result'
    // The server may finish the call after the client stream is gone; record
    // which happened, because it decides whether an unkeyed write could repeat.
    const upstreamStats = await slow.waitFor(
      id,
      (stats) => stats.aborts >= 1 || stats.completes >= 1,
      2500,
      `${label}: upstream settlement after proxy drop`,
    )
    const upstreamOutcome = upstreamStats.aborts > 0 ? 'upstream aborted' : 'server finished the call after the break'

    // The server session is still alive; a fresh proxy carries the retry.
    retryProxy = await startProxy(upstreamPort)
    const retryStream = await openLegacySse(retryProxy.origin, server.token, sid, 11, 'web_fetch', {
      url: slow.urlFor(30, `${id}-retry`),
    })
    const retried = await readRest(retryStream, '', 2500)
    assert.equal(hasSseResult(retried.text, 11), true, `${label}: read-only retry through a fresh proxy must return slow-ok`)
    record({
      name: `proxy-drop-${label}`,
      transport: `${label} ${proxy.version} + legacy SSE`,
      totalMs: Math.round(performance.now() - started),
      clientSees: {
        error: clientError,
        responseComplete: false,
        recognizedFailure: true,
        detail: `proxy killed ${killedAfterChunkMs} ms after the first SSE chunk; ${upstreamOutcome} (hits=${upstreamStats.hits}, aborts=${upstreamStats.aborts}, completes=${upstreamStats.completes}); result missing`,
      },
      retrySafety: 'safe_read_only',
      retry: { attempted: true, ok: true, detail: 'same session through a fresh proxy returned slow-ok' },
    })
  } finally {
    if (retryProxy) await retryProxy.stop()
    if (proxy) await proxy.stop()
  }
}

async function scenarioTicketExpiry(server: BuiltServer): Promise<void> {
  const started = performance.now()
  const issue = await fetch(`${server.base}/api/events/ticket`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${server.token}` },
  })
  assert.equal(issue.status, 200, 'POST /api/events/ticket must answer 200')
  const ticket = (await issue.json()) as { ticket: string; expiresAt: string; ttlMs: number }
  assert.ok(ticket.ticket && ticket.ttlMs > 0 && ticket.ttlMs <= 1000, `unexpected ticket TTL: ${JSON.stringify(ticket)}`)
  await delay(ticket.ttlMs + 150)
  const expired = await fetch(`${server.base}/api/events?ticket=${encodeURIComponent(ticket.ticket)}`)
  const expiredBody = (await expired.json()) as { error?: string; code?: string; retryable?: boolean; hint?: string }
  assert.equal(expired.status, 401, 'an expired SSE ticket must answer 401')
  assert.equal(expiredBody.code, 'SSE_TICKET_EXPIRED', 'expired ticket must carry SSE_TICKET_EXPIRED')
  assert.equal(expiredBody.retryable, true, 'expired ticket must say retryable')

  const fresh = await fetch(`${server.base}/api/events/ticket`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${server.token}` },
  })
  const freshTicket = (await fresh.json()) as { ticket: string }
  const controller = new AbortController()
  const live = await fetch(`${server.base}/api/events?ticket=${encodeURIComponent(freshTicket.ticket)}`, {
    signal: controller.signal,
  })
  assert.equal(live.status, 200, 'a fresh SSE ticket must open the stream')
  assert.ok((live.headers.get('content-type') ?? '').includes('text/event-stream'))
  const reader = live.body?.getReader()
  assert.ok(reader, 'fresh SSE stream has no body')
  const first = await withTimeout(reader.read(), 1500, 'SSE connected event')
  const firstText = first.value ? new TextDecoder().decode(first.value) : ''
  assert.ok(firstText.includes('"type":"connected"'), `fresh SSE stream did not send connected: ${firstText.slice(0, 120)}`)
  controller.abort()
  record({
    name: 'sse-ticket-expired',
    transport: 'console SSE /api/events',
    totalMs: Math.round(performance.now() - started),
    clientSees: {
      status: expired.status,
      errorCode: expiredBody.code,
      error: expiredBody.error,
      responseComplete: false,
      recognizedFailure: true,
      detail: `ticket TTL ${ticket.ttlMs} ms; expired GET answered 401 ${expiredBody.code}`,
    },
    retrySafety: 'safe_retry_with_new_ticket',
    retry: { attempted: true, ok: true, detail: 'fresh ticket opened SSE and delivered the connected event' },
  })
}

async function scenarioShortTimeout(server: BuiltServer, slow: SlowUpstream): Promise<void> {
  const started = performance.now()
  const id = `short-timeout-${RUN_ID}`
  const timeoutMs = 150
  let clientError = ''
  try {
    const res = await fetch(`${server.base}/mcp?profile=full`, {
      method: 'POST',
      headers: modernHeaders(server.token, 'tools/call', 'web_fetch'),
      body: modernBody('tools/call', { name: 'web_fetch', arguments: { url: slow.urlFor(1500, id) } }),
      signal: AbortSignal.timeout(timeoutMs),
    })
    await res.text()
    throw new Error('the slow call unexpectedly completed before the client timeout')
  } catch (error) {
    clientError = errorMessage(error)
  }
  assert.match(clientError, /TimeoutError|AbortError|aborted|timeout/i, `unexpected client timeout error: ${clientError}`)
  const stats = await slow.waitFor(id, (current) => current.hits >= 1 && current.aborts >= 1, 2000, 'upstream abort after client timeout')
  const retry = await callModernTool(server.base, server.token, 'web_fetch', {
    url: slow.urlFor(30, `${id}-retry`),
  })
  assert.equal(retry.isError, false, `read-only retry failed: ${retry.text.slice(0, 200)}`)
  assert.equal(retry.json.text, 'slow-ok')
  record({
    name: 'client-short-timeout',
    transport: 'modern HTTP JSON + abort',
    totalMs: Math.round(performance.now() - started),
    clientSees: {
      error: clientError,
      responseComplete: false,
      recognizedFailure: true,
      detail: `client aborted after ${timeoutMs} ms; upstream hits=${stats.hits}, aborts=${stats.aborts}; no tool result arrived`,
    },
    retrySafety: 'safe_read_only',
    retry: { attempted: true, ok: true, detail: 'read-only web_fetch retry returned slow-ok' },
  })
}

async function scenarioSlowReader(server: BuiltServer, slow: SlowUpstream): Promise<void> {
  const started = performance.now()
  const sid = await initializeLegacy(server.base, server.token)

  // A: stop reading while the slow call completes; another client must not wait.
  const id = `slow-reader-${RUN_ID}`
  const stream = await openLegacySse(server.base, server.token, sid, 20, 'web_fetch', {
    url: slow.urlFor(700, id),
  })
  const first = await readChunk(stream, 2500)
  assert.ok(first.includes('id:'), 'slow reader did not receive the priming event')
  const otherStarted = performance.now()
  const other = await modernRpc(server.base, server.token, 'tools/list', {})
  const otherMs = Math.round(performance.now() - otherStarted)
  assert.equal(other.status, 200, 'another client must be served while a slow reader is paused')
  assert.ok(otherMs < 700, `tools/list waited ${otherMs} ms behind the paused reader`)
  await delay(750)
  const completed = await slow.waitFor(id, (stats) => stats.completes >= 1, 2000, 'slow call completion while the reader is paused')
  const rest = await readRest(stream, first, 2500)
  assert.equal(hasSseResult(rest.text, 20), true, 'a reader that resumes must still receive the complete result')

  // B: abandon the stream without reading the result; the server cancels the call.
  const controller = new AbortController()
  const id2 = `${id}-abandoned`
  const stream2 = await openLegacySse(
    server.base,
    server.token,
    sid,
    21,
    'web_fetch',
    { url: slow.urlFor(450, id2) },
    controller.signal,
  )
  const first2 = await readChunk(stream2, 2500)
  assert.ok(first2.includes('id:'), 'abandoned slow reader did not receive the priming event')
  await slow.waitFor(id2, (stats) => stats.hits >= 1, 2000, 'abandoned call hit the upstream')
  await delay(120)
  controller.abort()
  const abandoned = await slow.waitFor(
    id2,
    (stats) => stats.aborts >= 1 || stats.completes >= 1,
    2500,
    'upstream settlement after the slow reader abandons the stream',
  )
  const retry = await callModernTool(server.base, server.token, 'web_fetch', { url: slow.urlFor(30, `${id2}-retry`) })
  assert.equal(retry.isError, false, `retry after abandoned stream failed: ${retry.text.slice(0, 200)}`)
  assert.equal(retry.json.text, 'slow-ok')
  record({
    name: 'slow-reader',
    transport: 'legacy SSE, paused body reader',
    totalMs: Math.round(performance.now() - started),
    clientSees: {
      error: 'paused reader; later abandoned',
      responseComplete: true,
      recognizedFailure: true,
      detail: `paused reader still got the full result after the call completed (upstream completes=${completed.completes}); another tools/list answered in ${otherMs} ms; abandoning the second stream settled upstream (aborts=${abandoned.aborts}, completes=${abandoned.completes})`,
    },
    retrySafety: 'safe_read_only',
    retry: { attempted: true, ok: true, detail: 'read-only retry after abandoned stream returned slow-ok' },
  })
}

async function scenarioServerRestart(server: BuiltServer, slow: SlowUpstream): Promise<void> {
  const started = performance.now()
  const { home, port, token } = server
  let restarted: BuiltServer | null = null
  try {
    const sid = await initializeLegacy(server.base, token)
    const id = `server-restart-${RUN_ID}`
    const stream = await openLegacySse(server.base, token, sid, 30, 'web_fetch', {
      url: slow.urlFor(1800, id),
    })
    const first = await readChunk(stream, 2500)
    assert.ok(first.includes('id:'), 'restart scenario did not receive the priming event')
    await slow.waitFor(id, (stats) => stats.hits >= 1, 2000, 'call in flight before server restart')
    await server.killHard()
    const rest = await readRest(stream, first, 2500)
    assert.equal(hasSseResult(rest.text, 30), false, 'a killed server must not deliver the tool result')
    const clientError = rest.error ?? 'stream ended without a result'
    await slow.waitFor(id, (stats) => stats.aborts >= 1, 2000, 'upstream abort after server kill')

    restarted = await startBuiltServer({ home, port, token })
    const oldSession = await fetch(`${restarted.base}/mcp?profile=full`, {
      method: 'POST',
      headers: legacyHeaders(token, sid),
      body: JSON.stringify({ jsonrpc: '2.0', id: 31, method: 'tools/list', params: {} }),
    })
    const oldBody = (await oldSession.json()) as {
      error?: { code?: number; message?: string; data?: { code?: string; retryable?: boolean; recovery?: string } }
    }
    assert.equal(oldSession.status, 404, 'old legacy session after restart must answer 404')
    assert.equal(oldBody.error?.code, -32001, 'session-expired JSON-RPC code must be -32001')
    assert.equal(oldBody.error?.data?.code, 'SESSION_EXPIRED', 'old session must carry SESSION_EXPIRED')
    assert.equal(oldBody.error?.data?.retryable, true, 'SESSION_EXPIRED must say retryable')
    assert.equal(oldBody.error?.data?.recovery, 'initialize', 'SESSION_EXPIRED must name initialize as recovery')
    assert.match(String(oldBody.error?.message ?? ''), /Session expired.*initialize/i)
    const modernAfterRestart = await modernRpc(restarted.base, token, 'tools/list', {})
    assert.equal(modernAfterRestart.status, 200, 'modern stateless tools/list must work after restart')
    const sid2 = await initializeLegacy(restarted.base, token)
    assert.notEqual(sid2, sid, 'a new initialize must mint a fresh session')
    const retryStream = await openLegacySse(restarted.base, token, sid2, 32, 'web_fetch', {
      url: slow.urlFor(30, `${id}-retry`),
    })
    const retried = await readRest(retryStream, '', 2500)
    assert.equal(hasSseResult(retried.text, 32), true, 'retry in a new session after restart must return slow-ok')
    record({
      name: 'server-restart-mid-call',
      transport: 'killed server + legacy SSE + modern stateless',
      totalMs: Math.round(performance.now() - started),
      clientSees: {
        error: clientError,
        status: oldSession.status,
        errorCode: oldBody.error?.data?.code,
        responseComplete: false,
        recognizedFailure: true,
        detail: `in-flight SSE broke with error; old session answers 404 -32001 SESSION_EXPIRED (recovery=initialize); modern tools/list works without a session`,
      },
      retrySafety: 'safe_read_only',
      retry: { attempted: true, ok: true, detail: 'new legacy initialize + read-only retry returned slow-ok' },
    })
  } finally {
    if (restarted) await restarted.stop()
    await server.stop()
    await rm(home, { recursive: true, force: true }).catch(() => undefined)
  }
}

async function scenarioIdempotencyDrop(
  server: BuiltServer,
  writeUpstream: { origin: string; creates: () => number; close: () => Promise<void> },
): Promise<void> {
  const started = performance.now()
  const { home, port, token } = server
  let restarted: BuiltServer | null = null
  let drop: DropProxy | null = null
  try {
    const policy = await fetch(`${server.base}/api/policies/pol_http_mutating`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({
        toolPattern: 'http_request',
        riskLevel: 'low',
        action: 'allow',
        description: 'Failure recovery suite: local write upstream is allowed.',
        matchCondition: 'http_mutating',
      }),
    })
    if (policy.status !== 200) throw new Error(`policy update failed (${policy.status}): ${(await policy.text()).slice(0, 300)}`)

    drop = await startDropAfterResponseProxy(port)
    const idempotencyKey = `failure-idem-${RUN_ID}`
    const body = JSON.stringify({ name: `alpha-${RUN_ID}` })
    const args = { method: 'POST', url: `${writeUpstream.origin}/create`, body }
    let clientError = ''
    try {
      const res = await fetch(`${drop.origin}/mcp?profile=full`, {
        method: 'POST',
        headers: { ...modernHeaders(token, 'tools/call', 'http_request'), 'Idempotency-Key': idempotencyKey },
        body: modernBody('tools/call', { name: 'http_request', arguments: args }),
      })
      await res.text()
      throw new Error('the drop proxy unexpectedly delivered a response')
    } catch (error) {
      clientError = errorMessage(error)
    }
    assert.ok(drop.drops() >= 1, 'drop proxy did not see a complete server response')
    assert.equal(writeUpstream.creates(), 1, 'the write must have executed exactly once before the break')
    assert.match(clientError, /fetch failed|socket|ECONNRESET|terminated|closed/i, `unexpected client error: ${clientError}`)

    await delay(80)
    await server.killHard()
    restarted = await startBuiltServer({ home, port, token })
    const replay = await callModernTool(restarted.base, token, 'http_request', args, {
      'Idempotency-Key': idempotencyKey,
    })
    assert.equal(replay.isError, false, `replay after break and restart failed: ${replay.text.slice(0, 300)}`)
    assert.equal(replay.json.status, 201)
    const original = JSON.parse(String(replay.json.body)) as { id: number; name: string }
    assert.equal(original.id, 1, 'replay must return the original write result')
    assert.equal(original.name, `alpha-${RUN_ID}`)
    assert.equal(writeUpstream.creates(), 1, 'replay after break must not issue a second write upstream')

    const conflict = await callModernTool(
      restarted.base,
      token,
      'http_request',
      { method: 'POST', url: `${writeUpstream.origin}/create`, body: JSON.stringify({ name: 'different' }) },
      { 'Idempotency-Key': idempotencyKey },
    )
    assert.equal(conflict.isError, true, 'same key with different arguments must be rejected')
    assert.match(conflict.text, /IDEMPOTENCY_CONFLICT/)
    assert.equal(writeUpstream.creates(), 1, 'a conflicted key must not write upstream')

    record({
      name: 'idempotency-drop-after-commit',
      transport: 'modern HTTP + connection dropped after server response',
      totalMs: Math.round(performance.now() - started),
      clientSees: {
        error: clientError,
        responseComplete: false,
        recognizedFailure: true,
        detail: 'server completed POST /create (id=1) and persisted the idempotency result; client received no response bytes; key replay after restart returned id=1 and created nothing',
      },
      retrySafety: 'never_retry (same Idempotency-Key only)',
      retry: { attempted: true, ok: true, detail: `upstream creates=${writeUpstream.creates()} after replay; IDEMPOTENCY_CONFLICT rejected different args` },
    })
  } finally {
    if (restarted) await restarted.stop()
    if (drop) await drop.close()
    await server.stop()
    await rm(home, { recursive: true, force: true }).catch(() => undefined)
  }
}

async function startWriteUpstream(): Promise<{ origin: string; creates: () => number; close: () => Promise<void> }> {
  let creates = 0
  const server: Server = createHttpServer((req, res) => {
    const url = new URL(req.url ?? '/', 'http://127.0.0.1')
    if (req.method !== 'POST' || url.pathname !== '/create') {
      res.writeHead(404, { 'Content-Type': 'text/plain' })
      res.end('not found')
      return
    }
    let body = ''
    req.on('data', (chunk) => {
      body += String(chunk)
    })
    req.on('end', () => {
      creates += 1
      const parsed = JSON.parse(body || '{}') as { name?: string }
      setTimeout(() => {
        res.writeHead(201, { 'Content-Type': 'application/json' })
        res.end(JSON.stringify({ id: creates, name: parsed.name ?? null }))
      }, 120)
    })
  })
  server.listen(0, '127.0.0.1')
  await new Promise<void>((resolve) => server.once('listening', () => resolve()))
  const address = server.address()
  if (!address || typeof address !== 'object') throw new Error('write upstream did not bind a port')
  return {
    origin: `http://127.0.0.1:${address.port}`,
    creates: () => creates,
    close: async () => {
      server.closeAllConnections?.()
      await new Promise<void>((resolve) => server.close(() => resolve()))
    },
  }
}

async function main(): Promise<void> {
  const suiteStarted = performance.now()
  const slow = await startSlowUpstream()
  try {
    // One server for proxy, ticket, timeout, slow-reader and tools/list checks.
    const mainServer = await startBuiltServer({ env: { AGENT_ENV_SSE_TICKET_TTL_MS: '200' } })
    try {
      await scenarioRetrySafety(mainServer.base, mainServer.token)
      const upstreamPort = Number(new URL(mainServer.base).port)
      await scenarioProxyDrop('nginx', startNginx, upstreamPort, mainServer, slow)
      await scenarioProxyDrop('caddy', startCaddy, upstreamPort, mainServer, slow)
      await scenarioTicketExpiry(mainServer)
      await scenarioShortTimeout(mainServer, slow)
      await scenarioSlowReader(mainServer, slow)
    } finally {
      await mainServer.stop()
    }

    // A fresh server restarts in the middle of a long call.
    const restartServer = await startBuiltServer()
    await scenarioServerRestart(restartServer, slow)

    // A write completes, the response is dropped, then the server restarts.
    const writeServer = await startBuiltServer()
    const writeUpstream = await startWriteUpstream()
    try {
      await scenarioIdempotencyDrop(writeServer, writeUpstream)
    } finally {
      await writeUpstream.close()
    }
  } finally {
    await slow.close()
  }

  const totalMs = Math.round(performance.now() - suiteStarted)
  const outPath = process.env.FAILURE_RECOVERY_RESULTS_OUT?.trim() || join(tmpdir(), 'mcp-failure-recovery-results.json')
  await writeFile(
    outPath,
    `${JSON.stringify({ date: new Date().toISOString(), node: process.version, totalMs, results }, null, 2)}\n`,
    'utf8',
  )
  if (totalMs > MAX_SUITE_MS) throw new Error(`failure-recovery suite took ${totalMs} ms (limit ${MAX_SUITE_MS} ms)`)
  if (results.some((result) => !result.retry.ok)) throw new Error('one or more failure-recovery retries failed')
  console.log(`[failure] all ${results.length} scenarios passed in ${totalMs} ms (limit ${MAX_SUITE_MS} ms); report: ${outPath}`)
}

main().catch((error) => {
  console.error(`[failure] FAILED: ${errorMessage(error)}`)
  process.exitCode = 1
})
