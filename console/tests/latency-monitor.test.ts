import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import type { UnifiedStores } from '../agent-env-mcp-server/src/runtime.js'
import { localizeServerErrorPayload } from '../src/server/error-i18n.js'
import { InferenceLatencyMonitorStore } from '../src/server/latency-monitor.js'

test('latency reports distinguish measured TTFT from missing and legacy estimates', async () => {
  const home = await mkdtemp(join(tmpdir(), 'latency-report-'))
  try {
    const store = new InferenceLatencyMonitorStore({
      config: { home }, inference: { list: async () => ({ providers: [] }) },
    } as unknown as UnifiedStores)
    const input = {
      providerId: 'p', providerName: 'Local', apiFormat: 'openai-compatible', model: 'm',
      durationMs: 1000, completionTokens: 25, status: 'ok', source: 'active_probe',
    } as const
    await writeFile(join(home, 'inference-latency.json'), JSON.stringify({ version: 1, samples: [{
      ...input, id: 'legacy', ts: '2026-01-01T00:00:00Z', endpointKey: 'p::m',
      latencyMs: 1000, ttftMs: 280, tokensPerSec: 29.1,
    }] }))
    const before = (await store.getMonitorReport()).endpoints[0]!
    assert.equal(before.avgTtftMs, null)
    assert.equal(before.avgTokensPerSec, 25)
    assert.equal((await store.recordSample(input)).ttftMs, null)
    for (const ttftMs of [-1, NaN, 1100]) assert.equal((await store.recordSample({ ...input, ttftMs })).ttftMs, null)
    await store.recordSample({ ...input, ttftMs: 0 })
    await store.recordSample({ ...input, ttftMs: 100 })
    await store.recordSample({ ...input, status: 'error', ttftMs: 200 })
    const after = (await store.getMonitorReport()).endpoints[0]!
    assert.equal(after.avgTtftMs, 50)
    assert.equal(after.avgTokensPerSec, 25)
    assert.equal(after.samples.find(s => s.id === 'legacy')?.ttftMs, null)
    assert.equal((await store.recordSample({ ...input, durationMs: 4 })).latencyMs, 4)
  } finally {
    await rm(home, { recursive: true, force: true })
  }
})

test('latency and throughput use nearest ranks and keep removed providers historical', async () => {
  const home = await mkdtemp(join(tmpdir(), 'latency-ranks-'))
  try {
    const store = new InferenceLatencyMonitorStore({
      config: { home }, inference: { list: async () => ({ providers: [] }) },
    } as unknown as UnifiedStores)
    assert.equal((await store.getMonitorReport()).totals.overallSuccessRatePct, null)
    const samples = Array.from({ length: 20 }, (_, i) => ({
      id: 'rank-' + i, ts: new Date(i * 1000).toISOString(), endpointKey: 'removed::m',
      providerId: 'removed', model: 'm', status: 'ok', source: 'active_probe',
      ttftMs: null, ttftMeasured: false, latencyMs: (i + 1) * 100, tokensPerSec: i + 1,
    }))
    await writeFile(join(home, 'inference-latency.json'), JSON.stringify({ version: 1, samples }))
    const { endpoints, totals } = await store.getMonitorReport()
    const ep = endpoints[0]!
    assert.deepEqual([ep.p50LatencyMs, ep.p95LatencyMs], [1000, 1900])
    assert.deepEqual([totals.overallP50LatencyMs, totals.overallP95LatencyMs], [1000, 1900])
    assert.deepEqual([ep.p50TokensPerSec, ep.p95TokensPerSec], [10, 19])
    assert.equal(ep.configured, false)
    assert.equal(ep.enabled, false)
    assert.equal((await store.getMonitorReport(5)).endpoints[0]!.p50LatencyMs, 1800)
  } finally {
    await rm(home, { recursive: true, force: true })
  }
})

test('overlapping benchmark requests share model calls only within one provider revision', async () => {
  const home = await mkdtemp(join(tmpdir(), 'latency-overlap-'))
  const calls: string[] = []
  const server = createServer(async (req, res) => {
    let body = ''
    for await (const chunk of req) body += chunk
    const { model } = JSON.parse(body)
    calls.push(model)
    res.setHeader('content-type', 'application/json')
    res.end(JSON.stringify({ choices: [{ message: { content: 'OK' } }] }))
  })
  try {
    await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve))
    const addr = server.address()
    assert.ok(addr && typeof addr !== 'string')
    const provider = {
      id: 'local', name: 'Local', updatedAt: 'one', configured: true, enabled: true, builtin: false,
      apiFormat: 'openai-compatible', baseUrl: `http://127.0.0.1:${addr.port}/v1`,
      defaultModel: 'first', models: ['first', 'second'], extraHeaders: {},
    }
    const store = new InferenceLatencyMonitorStore({
      config: { home, inferenceTimeoutMs: 3000 },
      inference: {
        allowLoopback: true,
        list: async () => ({ providers: [{ ...provider }] }),
        resolveActiveProvider: async () => ({ provider: { ...provider }, apiKey: 'fixture' }),
      },
    } as unknown as UnifiedStores)
    assert.deepEqual(await store.runEndpointProbe({ providerId: '' }), [])
    assert.deepEqual(await store.runEndpointProbe({ model: ' ' }), [])
    const [all, duplicate, specific] = await Promise.all([
      store.runEndpointProbe(), store.runEndpointProbe(),
      store.runEndpointProbe({ providerId: 'local', model: ' second ' }),
    ])
    assert.deepEqual(calls, ['first', 'second'])
    assert.ok(all.every(s => s.status === 'ok'))
    assert.deepEqual(duplicate, all)
    assert.deepEqual(specific, [all[1]])
    assert.equal((await store.getMonitorReport()).totals.totalSamples, 2)
    const later = await store.runEndpointProbe({ model: 'first' })
    assert.notEqual(later[0]!.id, all[0]!.id)
    assert.equal(calls.length, 3)
    const stale = store.runEndpointProbe({ model: 'first' })
    provider.updatedAt = 'two'
    const fresh = store.runEndpointProbe({ model: 'first' })
    const skipped = (await stale)[0]!
    assert.equal(skipped.status, 'error')
    assert.deepEqual(localizeServerErrorPayload({ samples: [{ errorExcerpt: skipped.errorExcerpt }] }, 'pl'), {
      samples: [{ errorExcerpt: 'Konfiguracja dostawcy zmieniła się przed rozpoczęciem sondy.' }],
    })
    assert.equal((await fresh)[0]!.status, 'ok')
    assert.equal(calls.length, 4)
    provider.models = ['first', ' first ']
    assert.equal((await store.runEndpointProbe()).length, 1)
    assert.equal(calls.length, 5)
  } finally {
    server.close()
    await rm(home, { recursive: true, force: true })
  }
})
