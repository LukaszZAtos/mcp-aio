import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { config } from '../agent-env-mcp-server/src/config.js'
import { SecretStore } from '../agent-env-mcp-server/src/store/secrets.js'
import { InferenceProviderStore } from '../agent-env-mcp-server/src/store/inference.js'
import { createServer } from 'node:http'
import { fetchProviderModels, generateStructuredJsonWithProvider, runInferenceChatTurn, testInferenceProvider } from '../agent-env-mcp-server/src/ai/router.js'
import { apiRequest, ApiRequestError, setMemoryBearerToken } from '../src/lib/api.js'

import { observeDashboardRead } from '../src/server/dashboard-read.js'
import type { LogLine } from '../agent-env-mcp-server/src/lib/structured-log.js'

import { probeDashboard } from '../scripts/dashboard-probe.mjs'

{
  let mode = 'ok'
  let requests = 0
  const server = createServer((req, res) => {
    requests++
    if (mode === 'timeout') return
    if (mode === 'error') {
      res.setHeader('X-MCP-Request-Id', 'privatefixture')
      res.setHeader('Location', '/privatefixture')
      res.writeHead(req.url === '/api/overview' ? 502 : 307)
      return res.end('privatefixture')
    }
    res.setHeader('X-MCP-Request-Id', 'a'.repeat(32))
    res.setHeader('Server-Timing', 'prehandler;dur=2, handler;dur=31, privatefixture;dur=99')
    if (mode === 'invalid') return res.end(req.url === '/api/overview' ? '{}' : '{')
    res.end(JSON.stringify(req.url === '/api/overview' ? { caller: 'privatefixture' } : { providers: [] }))
  })
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve))
  try {
    const addr = server.address()
    assert.ok(addr && typeof addr !== 'string')
    const origin = 'http://127.0.0.1:' + addr.port
    await assert.rejects(probeDashboard('http://example.org', 'privatefixture'))
    await assert.rejects(probeDashboard(origin + '/other', 'privatefixture'))
    await assert.rejects(probeDashboard(origin, ''))
    const rows = await probeDashboard(origin, 'privatefixture')
    for (const row of rows) {
      assert.equal(row.outcome, 'ok')
      assert.equal(row.requestId, 'a'.repeat(32))
      assert.equal(row.prehandlerMs, 2)
      assert.equal(row.handlerMs, 31)
    }
    mode = 'error'
    const failed = await probeDashboard(origin, 'privatefixture')
    assert.deepEqual(failed.map(row => [row.status, row.outcome, row.requestId]), [[502, 'http', null], [307, 'http', null]])
    assert.equal(requests, 4)
    assert.doesNotMatch(JSON.stringify([...rows, ...failed]), /privatefixture/)
    mode = 'invalid'
    assert.ok((await probeDashboard(origin, 'privatefixture')).every(row => row.outcome === 'invalid-body'))
    mode = 'timeout'
    assert.ok((await probeDashboard(origin, 'privatefixture', 50)).every(row => row.outcome === 'timeout'))
    console.log('PASS dashboard probe timing, invalid bodies, redaction, redirects, 502 and timeout')
  } finally {
    server.closeAllConnections()
    await new Promise<void>(resolve => server.close(() => resolve()))
  }
}

// Use real HTTP sockets so a dropped response cannot look like a completed 200.
{
  const events: LogLine[] = []
  const server = createServer((req, res) => {
    const path = req.url?.split('?')[0]
    const timing = observeDashboardRead(res, '/api/overview', {
      started: performance.now() - (path === '/late' ? 6000 : 0),
      slowMs: path === '/slow' ? 5 : 5000,
      log: event => {
        events.push(event)
        if (event.msg === 'dashboard_read_pending') res.end('done')
      },
    })
    if (path === '/late') timing()
    if (path === '/drop') return res.destroy()
    if (path === '/slow') return
    res.statusCode = path === '/fail' ? 502 : 200
    res.end('done')
  })
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve))
  try {
    const addr = server.address()
    assert.ok(addr && typeof addr !== 'string')
    const get = (path: string) => fetch('http://127.0.0.1:' + addr.port + path + '?q=privatefixture', {
      headers: { 'X-MCP-Request-Id': 'privatefixture', Authorization: 'Bearer privatefixture', Connection: 'close' },
    })
    const ok = await get('/ok')
    await ok.text()
    assert.equal(events.length, 0)
    const failure = await get('/fail')
    await failure.text()
    assert.equal(failure.status, 502)
    const id = failure.headers.get('x-mcp-request-id')
    assert.match(id ?? '', /^[a-f0-9]{32}$/)
    assert.notEqual(id, ok.headers.get('x-mcp-request-id'))
    assert.equal(events[0]?.traceId, id)
    await assert.rejects(get('/drop'), TypeError)
    const slow = await get('/slow')
    await slow.text()
    assert.deepEqual(events.map(e => [e.msg, e.status]), [
      ['dashboard_read_failed', '502'],
      ['dashboard_read_interrupted', null],
      ['dashboard_read_pending', null],
      ['dashboard_read_slow', '200'],
    ])
    assert.equal(events[2]?.traceId, events[3]?.traceId)
    const late = await get('/late')
    await late.text()
    assert.match(late.headers.get('server-timing') ?? '', /^prehandler;dur=6[0-9]{3}, handler;dur=[0-9]+$/)
    assert.equal(events.at(-1)?.msg, 'dashboard_read_slow')
    assert.ok((events.at(-1)?.durationMs ?? 0) >= 6000)
    assert.doesNotMatch(JSON.stringify(events), /privatefixture/)
    console.log('PASS dashboard HTTP diagnostics: 502, interrupted, pending and slow reads')
  } finally {
    server.closeAllConnections()
    await new Promise<void>(resolve => server.close(() => resolve()))
  }
}

const originalFetch = globalThis.fetch
try {
  let calls = 0
  globalThis.fetch = async () => ++calls === 1 ? new Response('', { status: 502 }) : Response.json({ ok: true })
  assert.deepEqual(await apiRequest('/api/inference/providers'), { ok: true })
  assert.equal(calls, 2)
  for (const [path, method, status, expected] of [
    ['/api/inference/complete', 'POST', 429, 1],
    ['/api/inference/complete', 'POST', 502, 1],
    ['/api/inference/complete', 'POST', 504, 1],
    ['/api/inference/providers', 'GET', 429, 1],
    ['/api/inference/providers', 'POST', 502, 1],
    ['/api/inference/providers', 'GET', 403, 1],
    ['/api/tools/catalog', 'GET', 502, 3],
  ] as const) {
    calls = 0
    globalThis.fetch = async () => {
      calls++
      return Response.json({ error: 'test' }, { status })
    }
    await assert.rejects(apiRequest(path, { method }), (e: unknown) => e instanceof ApiRequestError && e.status === status)
    assert.equal(calls, expected)
  }
  calls = 0
  globalThis.fetch = async () => {
    calls++
    throw new DOMException('Deadline exceeded', 'TimeoutError')
  }
  await assert.rejects(apiRequest('/api/inference/complete', { method: 'POST' }), { name: 'TimeoutError' })
  assert.equal(calls, 1, 'a timed-out completion might already have been billed')

  for (const path of ['/api/inference/providers', '/api/overview']) {
    calls = 0
    globalThis.fetch = async () => {
      if (++calls === 1) throw new TypeError('connection reset')
      if (calls === 2) return new Response('', { status: 502 })
      return Response.json({ items: ['ready'] })
    }
    const [first, second] = await Promise.all([apiRequest(path), apiRequest(path)])
    assert.equal(calls, 3)
    assert.deepEqual(first, { items: ['ready'] })
    assert.deepEqual(second, first)
    assert.notEqual(first, second)
    await apiRequest(path)
    assert.equal(calls, 4, 'completed reads are never cached')
  }

  calls = 0
  globalThis.fetch = async () => Response.json({ sequence: ++calls })
  setMemoryBearerToken('first')
  const before = apiRequest('/api/overview')
  setMemoryBearerToken('second')
  const after = apiRequest('/api/overview')
  await assert.rejects(before, { name: 'AbortError' })
  assert.deepEqual(await after, { sequence: 2 })
  setMemoryBearerToken(null)

  calls = 0
  globalThis.fetch = async () => {
    calls++
    throw new TypeError('connection reset')
  }
  await assert.rejects(apiRequest('/api/inference/providers', { method: 'POST' }), TypeError)
  assert.equal(calls, 1)
  console.log('PASS dashboard concurrent recovery, session isolation and network failures')
  console.log('PASS provider read recovery, bounded retries, no duplicate writes or completions')
} finally {
  globalThis.fetch = originalFetch
}

// Exercise the actual router against a loopback provider, including a timeout
// after the provider has received the complete request.
let status = 400
let error: Record<string, unknown> = {}
const formats: boolean[] = []
const provider = createServer(async (req, res) => {
  let payload = ''
  for await (const chunk of req) payload += chunk
  formats.push('response_format' in JSON.parse(payload))
  if (status === 0) return
  const success = status === 200 || (status === 422 && formats.length === 2)
  res.writeHead(success ? 200 : status, { 'Content-Type': 'application/json' })
  res.end(JSON.stringify(success
    ? { choices: [{ message: { content: '{"ok":true}' } }], usage: { total_tokens: 17 } }
    : { error }))
})
await new Promise<void>(resolve => provider.listen(0, '127.0.0.1', resolve))
try {
  const address = provider.address()
  assert.ok(address && typeof address === 'object')
  const complete = () => runInferenceChatTurn({
    provider: {
      id: 'fixture', name: 'fixture', presetId: null, apiFormat: 'openai-compatible',
      baseUrl: 'http://127.0.0.1:' + address.port + '/v1', defaultModel: 'local', models: [],
      secretName: null, envVarName: null, extraHeaders: {}, enabled: true, builtin: false,
      lastTestedAt: null, lastTestOk: null, lastTestError: null, createdAt: '', updatedAt: '',
    },
    allowLoopback: true, apiKey: 'fixture', systemInstruction: 'test',
    messages: [{ role: 'user', text: 'test' }], jsonMode: true, timeoutMs: status ? 5000 : 1000,
  })
  for (const code of [400, 422, 429, 500, 502, 503, 0]) {
    formats.length = 0
    status = code
    error = { message: 'Unsupported model', param: 'model' }
    await assert.rejects(complete(), code ? new RegExp('HTTP ' + code) : { name: 'TimeoutError' })
    assert.deepEqual(formats, [true], 'unexpected provider replay on status ' + code)
  }
  error = { message: 'response_format is unsupported' }
  for (const code of [429, 503, 400]) {
    status = code
    formats.length = 0
    await assert.rejects(complete(), new RegExp('HTTP ' + code))
    assert.deepEqual(formats, code === 400 ? [true, false] : [true])
  }
  status = 422
  for (error of [
    { message: "'response_format' of type 'json_object' is not supported with this model." },
    { message: 'response_format is not supported by this model' },
    { param: 'response_format', code: 'unsupported_parameter' },
  ]) {
    formats.length = 0
    const answer = await complete()
    assert.equal(answer.usageTokens, 17)
    assert.deepEqual(formats, [true, false])
  }
  console.log('PASS provider POST counts, timeout after receipt and explicit JSON compatibility fallback')
} finally {
  provider.closeAllConnections()
  provider.close()
}

// R529 A3: every provider fetch refuses HTTP redirects, so a validated public
// host cannot bounce the request to a loopback or metadata target.
{
  let redirectHits = 0
  const redirectTarget = createServer((_req, res) => {
    redirectHits++
    res.writeHead(200, { 'Content-Type': 'application/json' })
    res.end('{}')
  })
  await new Promise<void>(resolve => redirectTarget.listen(0, '127.0.0.1', resolve))
  const targetAddress = redirectTarget.address()
  assert.ok(targetAddress && typeof targetAddress === 'object')
  const redirector = createServer((_req, res) => {
    res.writeHead(302, { Location: `http://127.0.0.1:${targetAddress.port}/v1/models` })
    res.end()
  })
  await new Promise<void>(resolve => redirector.listen(0, '127.0.0.1', resolve))
  const redirectAddress = redirector.address()
  assert.ok(redirectAddress && typeof redirectAddress === 'object')
  const baseUrl = `http://127.0.0.1:${redirectAddress.port}/v1`
  const redirectHome = await mkdtemp(join(tmpdir(), 'inference-redirect-'))
  try {
    for (const apiFormat of ['openai-compatible', 'anthropic'] as const) {
      await assert.rejects(
        runInferenceChatTurn({
          provider: {
            id: 'redirect', name: 'redirect', presetId: null, apiFormat,
            baseUrl, defaultModel: 'local', models: [], secretName: null, envVarName: null,
            extraHeaders: {}, enabled: true, builtin: false,
            lastTestedAt: null, lastTestOk: null, lastTestError: null, createdAt: '', updatedAt: '',
          },
          allowLoopback: true, apiKey: 'fixture', systemInstruction: 'test',
          messages: [{ role: 'user', text: 'test' }], timeoutMs: 5000,
        }),
        (error: unknown) => /redirect/i.test(String((error as { cause?: { message?: string } })?.cause?.message ?? error)),
      )
    }
    const secrets = new SecretStore(join(redirectHome, 'secrets.json'))
    await secrets.init()
    await secrets.set({ name: 'redirect-key', value: 'fixture' })
    const store = new InferenceProviderStore(
      { ...config, home: redirectHome, inferenceProvidersFile: join(redirectHome, 'providers.json') },
      secrets,
      { allowLoopback: true },
    )
    await store.init()
    const { id } = await store.add({
      name: 'Redirect', baseUrl, apiFormat: 'openai-compatible', defaultModel: 'local', secretName: 'redirect-key',
    })
    await assert.rejects(fetchProviderModels(store, id, 5000), (error: unknown) => /redirect/i.test(String((error as { cause?: { message?: string } })?.cause?.message ?? error)))
    assert.equal(redirectHits, 0, 'the redirect target must never receive a request')
    console.log('PASS provider chat, structured and model-discovery fetches refuse redirects')
  } finally {
    await rm(redirectHome, { recursive: true, force: true })
    redirector.closeAllConnections()
    redirector.close()
    redirectTarget.closeAllConnections()
    redirectTarget.close()
  }
}

// Exercise the installed Gemini SDK without sending credentials or traffic off host.
const gemini = {
  provider: {
    id: 'fixture', name: 'fixture', presetId: null, apiFormat: 'gemini' as const,
    baseUrl: 'https://example.invalid', defaultModel: 'gemini-fixture', models: [],
    secretName: null, envVarName: null, extraHeaders: {}, enabled: true, builtin: false,
    lastTestedAt: null, lastTestOk: null, lastTestError: null, createdAt: '', updatedAt: '',
  },
  apiKey: 'fixture', systemInstruction: 'test',
}
for (const structured of [false, true]) {
  const request = (signal?: AbortSignal, timeoutMs = 5000) => structured
    ? generateStructuredJsonWithProvider({
      ...gemini, signal, timeoutMs, prompt: 'test', geminiResponseSchema: { type: 'OBJECT' },
    })
    : runInferenceChatTurn({
      ...gemini, signal, timeoutMs, messages: [{ role: 'user', text: 'test' }],
    })
  const controller = new AbortController()
  let calls = 0
  try {
    globalThis.fetch = async (_, options) => {
      calls++
      const signal = options?.signal
      assert.ok(signal, 'Gemini transport must receive the request deadline')
      if (calls === 1) controller.abort()
      return new Promise<Response>((_, reject) => {
        const timer = setTimeout(() => reject(new Error('Gemini ignored cancellation')), 2000)
        const abort = () => { clearTimeout(timer); reject(signal.reason) }
        if (signal.aborted) abort()
        else signal.addEventListener('abort', abort, { once: true })
      })
    }
    await assert.rejects(request(controller.signal), { name: 'AbortError' })
    assert.equal(calls, 1)
    await assert.rejects(request(controller.signal), { name: 'AbortError' })
    assert.equal(calls, 1, 'already cancelled requests must not reach Gemini')
    await assert.rejects(request(undefined, 150), { name: 'TimeoutError' })
    assert.equal(calls, 2, 'a timeout must not replay a completion')
    for (const status of [429, 503]) {
      calls = 0
      globalThis.fetch = async () => {
        calls++
        return Response.json({ error: { code: status, message: 'unavailable' } }, { status })
      }
      await assert.rejects(request(), { status })
      assert.equal(calls, 1)
    }
    const content = { role: 'model', parts: [{ text: '{"ok":true}' }] }
    globalThis.fetch = async () => Response.json({
      candidates: [{ content }],
      usageMetadata: { totalTokenCount: 17, promptTokenCount: 12, candidatesTokenCount: 5 },
    })
    const answer = await request()
    assert.deepEqual(answer, structured ? { ok: true } : { text: '{"ok":true}', toolCalls: [], usageTokens: 17, promptTokens: 12, completionTokens: 5, geminiRawContent: content })
  } finally {
    globalThis.fetch = originalFetch
  }
}
console.log('PASS Gemini chat and structured JSON respect cancellation and timeout without replay')

// Resolve the race deterministically by editing the provider after dispatch, before the reply.
const home = await mkdtemp(join(tmpdir(), 'inference-revision-'))
try {
  const secrets = new SecretStore(join(home, 'secrets.json'))
  await secrets.init()
  await secrets.set({ name: 'probe-key', value: 'fixture' })
  const store = new InferenceProviderStore(
    { ...config, home, inferenceProvidersFile: join(home, 'providers.json') }, secrets, { allowLoopback: true },
  )
  await store.init()
  const { id } = await store.add({
    name: 'Test', baseUrl: 'http://127.0.0.1:8080/v1', apiFormat: 'openai-compatible',
    defaultModel: 'first', secretName: 'probe-key',
  })
  const previousEnv = process.env.TEST_BATCH_PROVIDER_API_KEY
  try {
    process.env.TEST_BATCH_PROVIDER_API_KEY = 'test-env-placeholder'
    const second = await store.add({
      name: 'Shared credential', baseUrl: 'http://127.0.0.1:8081/v1', apiFormat: 'openai-compatible',
      defaultModel: 'second', secretName: 'PROBE-KEY', envVarName: 'TEST_BATCH_PROVIDER_API_KEY',
    })
    await secrets.set({ name: 'unrelated', value: 'test-unrelated-placeholder' })
    const availability = secrets.availability.bind(secrets)
    const get = secrets.get.bind(secrets)
    let batches = 0
    secrets.availability = async names => {
      batches++
      assert.deepEqual([...new Set(names)], ['probe-key'])
      return availability(names)
    }
    secrets.get = async () => { throw new Error('individual lookup during batch listing') }
    const admin = await store.listForAdmin()
    assert.equal(batches, 1)
    assert.deepEqual(admin.availableSecrets, ['probe-key', 'unrelated'])
    assert.equal(admin.providers.filter(p => p.credentialSource === 'secret_store').length, 2)
    assert.ok(!JSON.stringify(admin).includes('test-unrelated-placeholder'))
    assert.ok(!JSON.stringify(admin).includes('test-env-placeholder'))
    assert.ok(!JSON.stringify(admin).includes('"fixture"'))
    await secrets.remove('probe-key')
    const afterRemoval = await store.list()
    assert.equal(batches, 2)
    assert.ok(!('availableSecrets' in afterRemoval))
    assert.ok(!JSON.stringify(afterRemoval).includes('unrelated'))
    assert.equal(afterRemoval.providers.find(p => p.id === id)?.credentialSource, 'missing')
    assert.equal(afterRemoval.providers.find(p => p.id === second.id)?.credentialSource, 'env')
    await secrets.set({ name: 'probe-key', value: '   ' })
    assert.equal((await store.list()).providers.find(p => p.id === id)?.configured, false)
    await secrets.set({ name: 'probe-key', value: 'fixture', overwrite: true })
    assert.equal((await store.list()).providers.find(p => p.id === id)?.configured, true)
    secrets.get = get
    secrets.availability = availability
    console.log('PASS one provider credential snapshot, case folding, env fallback and immediate rotation')
  } finally {
    if (previousEnv === undefined) delete process.env.TEST_BATCH_PROVIDER_API_KEY
    else process.env.TEST_BATCH_PROVIDER_API_KEY = previousEnv
  }
  const models = () => Response.json({ data: [{ id: 'discovered' }] })
  const success = () => Response.json({ choices: [{ message: { content: 'OK' } }] })
  globalThis.fetch = async (_, options) => options?.method === 'GET' ? models() : success()
  assert.equal((await testInferenceProvider(store, id)).ok, true)
  assert.equal((await store.get(id))?.lastTestOk, true)
  await fetchProviderModels(store, id)
  assert.equal((await store.get(id))?.lastTestOk, true, 'model discovery preserves the connection test')
  const renamed = await store.update(id, { name: 'New label', secretName: 'probe-key' })
  assert.equal(renamed.lastTestOk, true)
  const rotated = await store.update(id, { secretName: 'probe-key', credentialsChanged: true })
  assert.equal(rotated.lastTestOk, null)
  assert.equal((await testInferenceProvider(store, id)).ok, true)
  const edited = await store.update(id, { defaultModel: 'second' })
  assert.equal(edited.lastTestOk, null, 'a successful test belongs to its tested model')
  for (const status of [200, 503]) {
    let calls = 0
    globalThis.fetch = async (_, options) => {
      if (options?.method === 'GET') return models()
      calls++
      await store.update(id, { defaultModel: 'new-' + status, models: ['latest'] })
      return status === 200 ? success() : new Response('unavailable', { status })
    }
    const result = await testInferenceProvider(store, id)
    assert.equal(result.ok, false)
    assert.match(result.error ?? '', /changed/i)
    assert.equal(calls, 1)
    const current = await store.get(id)
    assert.equal(current?.lastTestedAt, null)
    assert.equal(current?.lastTestError, null)
    assert.deepEqual(current?.models, ['new-' + status, 'latest'])
  }
  globalThis.fetch = async () => {
    await store.update(id, { defaultModel: 'final', models: ['current'] })
    return models()
  }
  await assert.rejects(fetchProviderModels(store, id), /changed/i)
  let posts = 0
  globalThis.fetch = async (_, options) => {
    if (options?.method === 'POST') posts++
    await store.update(id, { enabled: false })
    return models()
  }
  assert.equal((await testInferenceProvider(store, id)).ok, false)
  assert.equal(posts, 0, 'disabling a provider during discovery stops the ping')
  assert.deepEqual((await store.get(id))?.models, ['final', 'current'])
  console.log('PASS provider edits invalidate prior tests and reject late discovery, success and failure')
} finally {
  globalThis.fetch = originalFetch
  await rm(home, { recursive: true, force: true })
}
