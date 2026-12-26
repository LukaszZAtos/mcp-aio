import assert from 'node:assert/strict'

import { analyzeTraceAnomalies } from '../agent-env-mcp-server/src/lib/trace-anomaly.js'
import { buildToolObservability, TOOL_OBSERVABILITY_FORMAT } from '../agent-env-mcp-server/src/lib/tool-observability.js'
import type { TraceEvent } from '../agent-env-mcp-server/src/store/traces.js'

const nowMs = Date.parse('2026-12-26T12:00:00.000Z')
const makeEvent = (overrides: Partial<TraceEvent> & { offsetMs: number }): TraceEvent => {
  const { offsetMs, ...rest } = overrides
  return {
    id: `ev_${Math.random().toString(16).slice(2, 10)}`,
    ts: new Date(nowMs - offsetMs).toISOString(),
    sessionId: 'sess_1',
    agent: 'agent-1',
    kind: 'tool',
    tool: 'memory_get',
    status: 'ok',
    durationMs: 100,
    tokenId: 'tok_alpha',
    ...rest,
  }
}

// 1. Healthy baseline produces 0 findings.
const healthyEvents: TraceEvent[] = []
for (let i = 0; i < 30; i += 1) {
  healthyEvents.push(makeEvent({ offsetMs: 30 * 60_000 + i * 60_000, durationMs: 100 }))
}
for (let i = 0; i < 5; i += 1) {
  healthyEvents.push(makeEvent({ offsetMs: 2 * 60_000 + i * 60_000, durationMs: 105 }))
}
const healthy = analyzeTraceAnomalies(healthyEvents, { nowMs })
assert.equal(healthy.status, 'healthy')
assert.equal(healthy.riskScore, 0)
assert.equal(healthy.counts.total, 0)

// 2. Call-rate spike detection.
const spikeEvents: TraceEvent[] = []
// Baseline: 14 calls over 105 min (~0.133/min).
for (let i = 0; i < 14; i += 1) {
  spikeEvents.push(makeEvent({ offsetMs: 25 * 60_000 + i * 6 * 60_000, tokenId: 'tok_spike' }))
}
// Recent: 20 calls over 15 min (~1.333/min -> 10x ratio -> high!).
for (let i = 0; i < 20; i += 1) {
  spikeEvents.push(makeEvent({ offsetMs: 30_000 + i * 30_000, tokenId: 'tok_spike' }))
}
const spikeReport = analyzeTraceAnomalies(spikeEvents, { nowMs })
const spikeFinding = spikeReport.findings.find((f) => f.kind === 'call_rate_spike' && f.subject === 'tok_spike')
assert.ok(spikeFinding)
assert.equal(spikeFinding.severity, 'high')
assert.ok(spikeFinding.metrics.ratio! >= 9.5)

// 3. Error-rate surge & policy-denial probe detection.
const securityEvents: TraceEvent[] = [
  makeEvent({ offsetMs: 10_000, tokenId: 'tok_probe', tool: 'bridge:ext:call', status: 'error', error: 'BRIDGE_POLICY_DENIED: tool not allowed' }),
  makeEvent({ offsetMs: 20_000, tokenId: 'tok_probe', tool: 'bridge:ext:call', status: 'error', error: 'forbidden: missing admin scope' }),
  makeEvent({ offsetMs: 30_000, tokenId: 'tok_probe', tool: 'bridge:ext:call', status: 'error', error: 'output_guardrail_blocked: indirect prompt injection' }),
  makeEvent({ offsetMs: 40_000, tokenId: 'tok_probe', tool: 'bridge:ext:call', status: 'error', error: 'Hard loop guard tripped' }),
  makeEvent({ offsetMs: 50_000, tokenId: 'tok_probe', tool: 'bridge:ext:call', status: 'error', error: 'BRIDGE_POLICY_TOOL_DENIED' }),
  makeEvent({ offsetMs: 60_000, tokenId: 'tok_probe', tool: 'bridge:ext:call', status: 'error', error: 'unauthorized token' }),
]
const secReport = analyzeTraceAnomalies(securityEvents, { nowMs })
assert.equal(secReport.status, 'critical')
assert.ok(secReport.findings.some((f) => f.kind === 'policy_denial_probe' && f.subject === 'tok_probe' && f.severity === 'high'))
assert.ok(secReport.findings.some((f) => f.kind === 'error_rate_surge' && f.subject === 'bridge:ext:call' && f.severity === 'high'))

// 4. Latency regression detection (baseline P95 ~100ms vs recent P95 ~900ms).
const latencyEvents: TraceEvent[] = []
for (let i = 0; i < 10; i += 1) {
  latencyEvents.push(makeEvent({ offsetMs: 40 * 60_000 + i * 60_000, tool: 'rag_search', durationMs: 90 + i * 2 }))
}
for (let i = 0; i < 10; i += 1) {
  latencyEvents.push(makeEvent({ offsetMs: 60_000 + i * 30_000, tool: 'rag_search', durationMs: 850 + i * 10 }))
}
const latReport = analyzeTraceAnomalies(latencyEvents, { nowMs })
const latFinding = latReport.findings.find((f) => f.kind === 'latency_regression' && f.subject === 'rag_search')
assert.ok(latFinding)
assert.equal(latFinding.severity, 'high')
assert.ok(latFinding.metrics.ratio! >= 8)

// 5. Filter isolation by tokenId and tool.
const filtered = analyzeTraceAnomalies([...securityEvents, ...latencyEvents], {
  nowMs,
  tool: 'rag_search',
})
assert.ok(filtered.findings.every((f) => f.subject === 'rag_search'))

// 6. R519 tool behaviour read model: paging, filters, payload sizes, trend and
// per-tool alert from the existing trace-anomaly engine.
const obsEvents: TraceEvent[] = []
for (let i = 0; i < 5; i += 1) {
  obsEvents.push(makeEvent({ offsetMs: 90 * 60_000 + i * 60_000, tool: 'memory_get', durationMs: 100, outputBytes: 200 }))
}
for (let i = 0; i < 10; i += 1) {
  obsEvents.push(makeEvent({ offsetMs: 5 * 60_000 + i * 30_000, tool: 'memory_get', durationMs: 80, outputBytes: 300 }))
}
for (let i = 0; i < 6; i += 1) {
  obsEvents.push(
    makeEvent({
      offsetMs: 3 * 60_000 + i * 20_000,
      tool: 'fs_read',
      status: i < 5 ? 'error' : 'ok',
      durationMs: 100 + i * 100,
      outputBytes: 2000,
    }),
  )
}
obsEvents.push(makeEvent({ offsetMs: 2 * 60_000, tool: 'fs_list', status: 'ok', durationMs: 40, outputChars: 400 }))

const obs = buildToolObservability(obsEvents, { nowMs, windowMinutes: 60 })
assert.equal(obs.format, TOOL_OBSERVABILITY_FORMAT)
assert.deepEqual(obs.tools.map((row) => row.tool), ['memory_get', 'fs_read', 'fs_list'], 'default sort is calls desc')
const memoryRow = obs.tools.find((row) => row.tool === 'memory_get')!
assert.equal(memoryRow.group, 'memory')
assert.equal(memoryRow.calls, 10)
assert.equal(memoryRow.errors, 0)
assert.equal(memoryRow.p50Ms, 80)
assert.equal(memoryRow.p95Ms, 80)
assert.equal(memoryRow.p99Ms, 80)
assert.equal(memoryRow.avgPayloadBytes, 300)
assert.equal(memoryRow.maxPayloadBytes, 300)
assert.equal(memoryRow.trend.previousCalls, 5)
assert.equal(memoryRow.trend.callsDeltaPct, 100)
assert.ok(memoryRow.lastCallAt.length > 0)
const fsReadRow = obs.tools.find((row) => row.tool === 'fs_read')!
assert.equal(fsReadRow.group, 'files')
assert.equal(fsReadRow.errors, 5)
assert.equal(fsReadRow.errorRate, 0.833)
assert.equal(fsReadRow.avgPayloadBytes, 2000)
assert.equal(fsReadRow.maxPayloadBytes, 2000)
assert.equal(fsReadRow.alerts.length, 1, 'fs_read carries its per-tool anomaly alert')
assert.equal(fsReadRow.alerts[0]!.kind, 'error_rate_surge')
assert.equal(fsReadRow.alerts[0]!.severity, 'high')
assert.ok(obs.alerts.some((alert) => alert.subject === 'fs_read' && alert.subjectType === 'tool'))
assert.equal(fsReadRow.trend.previousCalls, 0, 'no baseline call in the previous window')
assert.equal(fsReadRow.trend.callsDeltaPct, null)
const fsListRow = obs.tools.find((row) => row.tool === 'fs_list')!
assert.equal(fsListRow.avgPayloadBytes, 400, 'outputChars is the payload fallback')
assert.equal(obs.summary.tools, 3)
assert.equal(obs.summary.calls, 17)
assert.equal(obs.summary.errors, 5)
assert.equal(obs.summary.highAlerts, 1)

const pagedObs = buildToolObservability(obsEvents, { nowMs, windowMinutes: 60, limit: 1, offset: 1 })
assert.equal(pagedObs.paging.total, 3)
assert.equal(pagedObs.paging.returned, 1)
assert.equal(pagedObs.paging.hasMore, true)
assert.equal(pagedObs.paging.nextOffset, 2)
assert.equal(pagedObs.tools[0]!.tool, 'fs_read')

const byName = buildToolObservability(obsEvents, { nowMs, windowMinutes: 60, name: 'FS_' })
assert.deepEqual(byName.tools.map((row) => row.tool).sort(), ['fs_list', 'fs_read'])
const byGroup = buildToolObservability(obsEvents, { nowMs, windowMinutes: 60, group: 'files' })
assert.deepEqual(byGroup.tools.map((row) => row.tool).sort(), ['fs_list', 'fs_read'])
assert.equal(byGroup.alerts.length, 1)
const byMemory = buildToolObservability(obsEvents, { nowMs, windowMinutes: 60, group: 'memory' })
assert.deepEqual(byMemory.tools.map((row) => row.tool), ['memory_get'])
assert.equal(byMemory.alerts.length, 0)
const byErrors = buildToolObservability(obsEvents, { nowMs, windowMinutes: 60, sort: 'errors', order: 'desc' })
assert.equal(byErrors.tools[0]!.tool, 'fs_read')

console.log('PASS trace-anomaly tests (healthy baseline, call-rate spike, error surge, policy denial probe, P95 latency regression, filters, R519 tool read model)')
