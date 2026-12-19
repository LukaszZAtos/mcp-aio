import assert from 'node:assert/strict'
import { probeHttp } from '../agent-env-mcp-server/src/tools/browser.js'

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
