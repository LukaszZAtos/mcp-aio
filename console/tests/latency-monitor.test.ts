import assert from 'node:assert/strict'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import type { UnifiedStores } from '../agent-env-mcp-server/src/runtime.js'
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
