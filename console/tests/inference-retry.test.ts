import assert from 'node:assert/strict'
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
