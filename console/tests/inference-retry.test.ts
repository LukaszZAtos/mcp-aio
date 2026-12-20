import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { runInferenceChatTurn } from '../agent-env-mcp-server/src/ai/router.js'
import { apiRequest, ApiRequestError } from '../src/lib/api.js'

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
