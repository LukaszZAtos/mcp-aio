import assert from 'node:assert/strict'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import {
  PAYLOAD_GROWTH_MIN_BYTES,
  PAYLOAD_GROWTH_MIN_SAMPLES,
  PAYLOAD_GROWTH_RATIO,
  P99_REGRESSION_MIN_MS,
  P99_REGRESSION_MIN_SAMPLES,
  P99_REGRESSION_RATIO,
  TIMEOUT_MIN_CALLS,
  TIMEOUT_MIN_FAILURES,
  TIMEOUT_RATE,
  TOOL_CALL_SPIKE_MIN_CALLS,
  TOOL_CALL_SPIKE_NEW_MIN_CALLS,
  TOOL_CALL_SPIKE_RATIO,
  analyzeTraceAnomalies,
  type TraceAnomalyFinding,
} from '../agent-env-mcp-server/src/lib/trace-anomaly.js'
import {
  TOOL_ALERT_COOLDOWN_MS,
  TOOL_ALERT_MAX_ENTRIES,
  TOOL_ALERT_RETENTION_MS,
  evaluateToolAlertChanges,
} from '../agent-env-mcp-server/src/lib/tool-alert-evaluator.js'
import { EVENT_NAMES, describeEvent, eventArgumentsFilter, type EventRecord } from '../agent-env-mcp-server/src/store/events.js'
import type { TraceEvent } from '../agent-env-mcp-server/src/store/traces.js'

const nowMs = Date.parse('2027-01-01T12:00:00.000Z')
const baselineTs = (index: number): string => new Date(nowMs - 30 * 60_000 - index * 60_000).toISOString()
const recentTs = (index: number): string => new Date(nowMs - 60_000 - index * 1_000).toISOString()

function event(overrides: Partial<TraceEvent> & { ts: string; tool: string }): TraceEvent {
  return {
    id: `ev_${Math.random().toString(16).slice(2, 10)}`,
    sessionId: 'sess_r610',
    agent: 'agent-r610',
    kind: 'tool',
    status: 'ok',
    durationMs: 100,
    tokenId: 'tok_r610',
    ...overrides,
  }
}

function find(findings: TraceAnomalyFinding[], tool: string, kind: string): TraceAnomalyFinding | undefined {
  return findings.find((item) => item.subjectType === 'tool' && item.subject === tool && item.kind === kind)
}

// 1. P99 regression: fires at the threshold, quiet one step below.
const p99Events: TraceEvent[] = []
for (let i = 0; i < P99_REGRESSION_MIN_SAMPLES; i += 1) {
  p99Events.push(event({ ts: baselineTs(i), tool: 'p99_tool', durationMs: 200 }))
  p99Events.push(event({ ts: recentTs(i), tool: 'p99_tool', durationMs: i === 0 ? 600 : 200 }))
}
const p99Below = analyzeTraceAnomalies(p99Events, { nowMs })
assert.equal(find(p99Below.findings, 'p99_tool', 'p99_regression'), undefined, 'P99 below 1000 ms stays quiet')
const p99FireEvents = p99Events.map((item) => (item.ts === recentTs(0) ? { ...item, durationMs: 1000 } : item))
const p99Fire = find(analyzeTraceAnomalies(p99FireEvents, { nowMs }).findings, 'p99_tool', 'p99_regression')
assert.ok(p99Fire, 'P99 1000 ms vs 200 ms baseline fires')
assert.equal(p99Fire.severity, 'high', 'ratio 5 is high')
assert.equal(p99Fire.id, 'p99:p99_tool')
assert.equal(p99Fire.subjectType, 'tool')
assert.equal(p99Fire.metrics.recentP99Ms, 1000)
assert.equal(p99Fire.metrics.baselineP99Ms, 200)
assert.equal(p99Fire.metrics.ratio, 5)
assert.equal(p99Fire.metrics.recentSamples, P99_REGRESSION_MIN_SAMPLES)
assert.equal(p99Fire.metrics.baselineSamples, P99_REGRESSION_MIN_SAMPLES)
const p99Few = p99Events.slice(0, P99_REGRESSION_MIN_SAMPLES * 2 - 2)
assert.equal(
  find(analyzeTraceAnomalies(p99Few.map((item) => (item.ts === recentTs(0) ? { ...item, durationMs: 5000 } : item)), { nowMs }).findings, 'p99_tool', 'p99_regression'),
  undefined,
  'fewer than 20 recent samples stays quiet',
)
assert.ok(P99_REGRESSION_RATIO === 2.5 && P99_REGRESSION_MIN_MS === 1000 && P99_REGRESSION_MIN_SAMPLES === 20)

// 2. Payload growth: fires at the threshold, quiet one byte below.
const payloadEvents = (recentBytes: number): TraceEvent[] => {
  const list: TraceEvent[] = []
  for (let i = 0; i < PAYLOAD_GROWTH_MIN_SAMPLES; i += 1) {
    list.push(event({ ts: baselineTs(i), tool: 'payload_tool', outputBytes: 1000 }))
    list.push(event({ ts: recentTs(i), tool: 'payload_tool', outputBytes: recentBytes }))
  }
  return list
}
const payloadFire = find(
  analyzeTraceAnomalies(payloadEvents(PAYLOAD_GROWTH_MIN_BYTES), { nowMs }).findings,
  'payload_tool',
  'payload_growth',
)
assert.ok(payloadFire, 'payload 16384 B vs 1000 B baseline fires')
assert.equal(payloadFire.severity, 'high', 'ratio above 4 is high')
assert.equal(payloadFire.id, 'payload:payload_tool')
assert.equal(payloadFire.metrics.recentAvgPayloadBytes, PAYLOAD_GROWTH_MIN_BYTES)
assert.equal(payloadFire.metrics.baselineAvgPayloadBytes, 1000)
assert.equal(payloadFire.metrics.recentSamples, PAYLOAD_GROWTH_MIN_SAMPLES)
assert.equal(payloadFire.metrics.baselineSamples, PAYLOAD_GROWTH_MIN_SAMPLES)
const payloadQuiet = find(
  analyzeTraceAnomalies(payloadEvents(PAYLOAD_GROWTH_MIN_BYTES - 1), { nowMs }).findings,
  'payload_tool',
  'payload_growth',
)
assert.equal(payloadQuiet, undefined, 'payload 16383 B stays quiet')
const payloadZeroBaseline = payloadEvents(PAYLOAD_GROWTH_MIN_BYTES).map((item) => (item.ts < '2027-01-01T11:45:00.000Z' ? { ...item, outputBytes: 0 } : item))
assert.equal(
  find(analyzeTraceAnomalies(payloadZeroBaseline, { nowMs }).findings, 'payload_tool', 'payload_growth'),
  undefined,
  'zero baseline average stays quiet',
)
assert.ok(PAYLOAD_GROWTH_RATIO === 2.0 && PAYLOAD_GROWTH_MIN_BYTES === 16_384 && PAYLOAD_GROWTH_MIN_SAMPLES === 10)

// 3. Timeout surge: fires at 3/5 timeouts, quiet at 2/5, ignores non-timeout errors.
const timeoutEvents = (timeouts: number, calls: number, errorText = 'request timed out'): TraceEvent[] => {
  const list: TraceEvent[] = []
  for (let i = 0; i < calls; i += 1) {
    list.push(
      event({
        ts: recentTs(i),
        tool: 'timeout_tool',
        status: i < timeouts ? 'error' : 'ok',
        error: i < timeouts ? errorText : undefined,
      }),
    )
  }
  return list
}
const timeoutFire = find(analyzeTraceAnomalies(timeoutEvents(TIMEOUT_MIN_FAILURES, 10), { nowMs }).findings, 'timeout_tool', 'timeout_surge')
assert.ok(timeoutFire, '3 timeouts out of 10 calls fires')
assert.equal(timeoutFire.severity, 'medium', 'rate 0.3 with 3 failures is medium')
assert.equal(timeoutFire.id, 'timeout:timeout_tool')
assert.equal(timeoutFire.metrics.recentTimeouts, TIMEOUT_MIN_FAILURES)
assert.equal(timeoutFire.metrics.recentCalls, 10)
assert.equal(timeoutFire.metrics.timeoutRate, 0.3)
const timeoutBoundary = find(analyzeTraceAnomalies(timeoutEvents(3, 15), { nowMs }).findings, 'timeout_tool', 'timeout_surge')
assert.ok(timeoutBoundary, 'rate exactly 0.2 fires')
assert.equal(timeoutBoundary.metrics.timeoutRate, 0.2)
assert.equal(find(analyzeTraceAnomalies(timeoutEvents(3, 16), { nowMs }).findings, 'timeout_tool', 'timeout_surge'), undefined, 'rate 0.1875 stays quiet')
assert.equal(find(analyzeTraceAnomalies(timeoutEvents(TIMEOUT_MIN_FAILURES - 1, 10), { nowMs }).findings, 'timeout_tool', 'timeout_surge'), undefined, '2 timeouts stays quiet')
assert.equal(find(analyzeTraceAnomalies(timeoutEvents(4, 4), { nowMs }).findings, 'timeout_tool', 'timeout_surge'), undefined, 'fewer than 5 calls stays quiet')
assert.equal(find(analyzeTraceAnomalies(timeoutEvents(TIMEOUT_MIN_FAILURES, TIMEOUT_MIN_CALLS, 'ENOENT'), { nowMs }).findings, 'timeout_tool', 'timeout_surge'), undefined, 'non-timeout errors do not count')
assert.ok(TIMEOUT_MIN_FAILURES === 3 && TIMEOUT_RATE === 0.2 && TIMEOUT_MIN_CALLS === 5)
const timeoutHigh = find(analyzeTraceAnomalies(timeoutEvents(10, 10), { nowMs }).findings, 'timeout_tool', 'timeout_surge')
assert.ok(timeoutHigh && timeoutHigh.severity === 'high', '10 timeouts is high')
const timeoutRateHigh = find(analyzeTraceAnomalies(timeoutEvents(3, 5), { nowMs }).findings, 'timeout_tool', 'timeout_surge')
assert.ok(timeoutRateHigh && timeoutRateHigh.severity === 'high', 'rate 0.6 is high')

// 4. Per-tool call spike: fires at 3x rate with 30 calls, quiet below, and new tools need 60.
const spikeEvents = (recentCalls: number, baselineCalls: number): TraceEvent[] => {
  const list: TraceEvent[] = []
  for (let i = 0; i < baselineCalls; i += 1) {
    list.push(event({ ts: new Date(nowMs - 30 * 60_000 - i * 240_000).toISOString(), tool: 'spike_tool', durationMs: 50 }))
  }
  for (let i = 0; i < recentCalls; i += 1) {
    list.push(event({ ts: new Date(nowMs - 60_000 - i * 10_000).toISOString(), tool: 'spike_tool', durationMs: 50 }))
  }
  return list
}
const spikeFire = find(analyzeTraceAnomalies(spikeEvents(TOOL_CALL_SPIKE_MIN_CALLS, 10), { nowMs }).findings, 'spike_tool', 'tool_call_spike')
assert.ok(spikeFire, '30 recent calls with baseline traffic fires')
assert.equal(spikeFire.severity, 'high', 'ratio above 6 is high')
assert.equal(spikeFire.id, 'toolspike:spike_tool')
assert.equal(spikeFire.metrics.recentCalls, TOOL_CALL_SPIKE_MIN_CALLS)
assert.equal(spikeFire.metrics.baselineCalls, 10)
assert.ok(spikeFire.metrics.ratio >= TOOL_CALL_SPIKE_RATIO)
assert.equal(find(analyzeTraceAnomalies(spikeEvents(TOOL_CALL_SPIKE_MIN_CALLS - 1, 10), { nowMs }).findings, 'spike_tool', 'tool_call_spike'), undefined, '29 recent calls stays quiet')
assert.equal(find(analyzeTraceAnomalies(spikeEvents(TOOL_CALL_SPIKE_NEW_MIN_CALLS - 1, 0), { nowMs }).findings, 'spike_tool', 'tool_call_spike'), undefined, 'zero baseline needs 60 calls')
const newToolFire = find(analyzeTraceAnomalies(spikeEvents(TOOL_CALL_SPIKE_NEW_MIN_CALLS, 0), { nowMs }).findings, 'spike_tool', 'tool_call_spike')
assert.ok(newToolFire, 'zero baseline with 60 calls fires')
assert.equal(newToolFire.metrics.baselineCalls, 0)
assert.ok(TOOL_CALL_SPIKE_RATIO === 3.0 && TOOL_CALL_SPIKE_MIN_CALLS === 30 && TOOL_CALL_SPIKE_NEW_MIN_CALLS === 60)

// 5. Filters still apply to the new tool rules.
const mixed = [...p99FireEvents, ...payloadEvents(PAYLOAD_GROWTH_MIN_BYTES)]
const onlyPayload = analyzeTraceAnomalies(mixed, { nowMs, tool: 'payload_tool' })
assert.ok(onlyPayload.findings.every((item) => item.subject === 'payload_tool'), 'tool filter keeps only that tool')
assert.equal(find(onlyPayload.findings, 'p99_tool', 'p99_regression'), undefined)
const wrongToken = analyzeTraceAnomalies(p99FireEvents, { nowMs, tokenId: 'tok_other' })
assert.equal(find(wrongToken.findings, 'p99_tool', 'p99_regression'), undefined, 'token filter excludes other tokens')
const rightToken = analyzeTraceAnomalies(p99FireEvents, { nowMs, tokenId: 'tok_r610' })
assert.ok(find(rightToken.findings, 'p99_tool', 'p99_regression'), 'token filter keeps the matching token')

// 6. Events catalog, filter and description for tool.alert / tool.alert.resolved.
assert.ok((EVENT_NAMES as readonly string[]).includes('tool.alert'), 'EVENT_NAMES has tool.alert')
assert.ok((EVENT_NAMES as readonly string[]).includes('tool.alert.resolved'), 'EVENT_NAMES has tool.alert.resolved')
const catalogSource = await readFile(new URL('../agent-env-mcp-server/src/lib/events-extension.ts', import.meta.url), 'utf8')
assert.ok(catalogSource.includes("name: 'tool.alert',"), 'events/list catalog has tool.alert')
assert.ok(catalogSource.includes("name: 'tool.alert.resolved',"), 'events/list catalog has tool.alert.resolved')
const alertEntry = catalogSource.slice(catalogSource.indexOf("name: 'tool.alert',"), catalogSource.indexOf("name: 'tool.alert.resolved',"))
assert.ok(alertEntry.includes("required: ['tool', 'rule', 'severity', 'windowMinutes', 'firedAt']"), 'tool.alert payload required fields')
assert.ok(alertEntry.includes("enum: ['high', 'medium', 'low']"), 'tool.alert severity filter and payload enum')
assert.ok(alertEntry.includes("webhookDeliveryEnabled() ? ['poll', 'stream', 'webhook'] : ['poll', 'stream']"), 'tool.alert delivery modes')
const resolvedEntry = catalogSource.slice(catalogSource.indexOf("name: 'tool.alert.resolved',"), catalogSource.indexOf("name: 'tool.alert.resolved',") + 1800)
assert.ok(resolvedEntry.includes("required: ['tool', 'rule', 'since', 'resolvedAt']"), 'tool.alert.resolved payload required fields')
const alertRecord = {
  id: 'evt_1',
  seq: 1,
  name: 'tool.alert',
  ts: new Date(nowMs).toISOString(),
  ownerId: null,
  data: { tool: 'p99_tool', rule: 'p99_regression', severity: 'high', windowMinutes: 15 },
  description: '',
} as unknown as EventRecord
assert.equal(eventArgumentsFilter('tool.alert', { tool: 'p99_tool' })(alertRecord), true)
assert.equal(eventArgumentsFilter('tool.alert', { tool: 'other' })(alertRecord), false)
assert.equal(eventArgumentsFilter('tool.alert', { rule: 'p99_regression' })(alertRecord), true)
assert.equal(eventArgumentsFilter('tool.alert', { rule: 'payload_growth' })(alertRecord), false)
assert.equal(eventArgumentsFilter('tool.alert', { severity: 'high' })(alertRecord), true)
assert.equal(eventArgumentsFilter('tool.alert', { severity: 'low' })(alertRecord), false)
assert.equal(eventArgumentsFilter('tool.alert', {})(alertRecord), true)
assert.match(describeEvent('tool.alert', alertRecord.data), /Tool p99_tool p99_regression \(high\) in the last 15 min\./)
assert.match(
  describeEvent('tool.alert.resolved', { tool: 'p99_tool', rule: 'p99_regression', since: 's', resolvedAt: 'r' }),
  /Tool p99_tool p99_regression resolved\./,
)

// 7. Evaluator: cooldown, escalation, resolution and independent tools.
const temp = await mkdtemp(join(tmpdir(), 'r610-tool-alerts-'))
try {
  const stateFile = join(temp, 'tool-alert-state.json')
  const recorded: Array<{ name: string; ownerId: string | null; data: Record<string, unknown> }> = []
  const record = async (input: { name: string; ownerId: string | null; data: Record<string, unknown> }): Promise<EventRecord> => {
    recorded.push(input)
    return { id: `evt_${recorded.length}`, seq: recorded.length, name: input.name, ts: new Date(nowMs).toISOString(), ownerId: input.ownerId, data: input.data, description: '' } as unknown as EventRecord
  }
  const run = (events: TraceEvent[], atMs: number) =>
    evaluateToolAlertChanges({ events, stateFile, record: record as never, nowMs: atMs })

  const first = await run(p99FireEvents, nowMs)
  assert.equal(first.fired.length, 1, 'first run fires one tool.alert')
  assert.equal(first.resolved.length, 0)
  assert.equal(first.fired[0].name, 'tool.alert')
  assert.equal(first.fired[0].ownerId, null, 'tool alerts are shared system events')
  assert.equal(first.fired[0].data.tool, 'p99_tool')
  assert.equal(first.fired[0].data.rule, 'p99_regression')
  assert.equal(first.fired[0].data.severity, 'high')
  assert.equal(first.fired[0].data.windowMinutes, 15)
  assert.equal(first.fired[0].data.threshold, P99_REGRESSION_RATIO)
  assert.deepEqual(first.fired[0].data.recent, { p99Ms: 1000, samples: 20 })
  assert.deepEqual(first.fired[0].data.baseline, { p99Ms: 200, samples: 20 })
  assert.equal(first.emitted.length, 1)
  assert.equal(first.state.entries['p99_tool:p99_regression'].active, true)
  const saved = JSON.parse(await readFile(stateFile, 'utf8'))
  assert.equal(saved.version, 1)
  assert.equal(saved.entries['p99_tool:p99_regression'].lastSeverity, 'high')

  const second = await run(p99FireEvents, nowMs + 60_000)
  assert.equal(second.fired.length, 0, 'same finding inside the cooldown emits nothing')
  assert.equal(second.emitted.length, 0)

  // Another tool does not block this one.
  const otherEvents = payloadEvents(PAYLOAD_GROWTH_MIN_BYTES).map((item) => ({ ...item, tool: 'other_tool' }))
  const otherRun = await run([...p99FireEvents, ...otherEvents], nowMs + 120_000)
  assert.equal(otherRun.fired.length, 1, 'a different tool fires independently')
  assert.equal(otherRun.fired[0].data.tool, 'other_tool')
  assert.equal(otherRun.fired[0].data.rule, 'payload_growth')
  assert.equal(otherRun.fired[0].data.threshold, PAYLOAD_GROWTH_RATIO)
  assert.deepEqual(otherRun.fired[0].data.recent, { avgPayloadBytes: PAYLOAD_GROWTH_MIN_BYTES, samples: 10 })

  // Finding disappears -> one tool.alert.resolved, then nothing on repeat.
  const resolvedRun = await run([], nowMs + 180_000)
  assert.equal(resolvedRun.fired.length, 0)
  assert.equal(resolvedRun.resolved.length, 2, 'both active rules resolve once')
  assert.ok(resolvedRun.resolved.every((item) => item.name === 'tool.alert.resolved'))
  assert.ok(resolvedRun.resolved.every((item) => item.ownerId === null))
  assert.ok(resolvedRun.resolved.some((item) => item.data.tool === 'p99_tool' && item.data.rule === 'p99_regression' && typeof item.data.since === 'string'))
  const resolvedAgain = await run([], nowMs + 240_000)
  assert.equal(resolvedAgain.resolved.length, 0, 'resolved events do not repeat')
  assert.equal(resolvedAgain.state.entries['p99_tool:p99_regression'].active, false)

  // Re-fire after cooldown and severity escalation fire immediately.
  const mediumEvents = p99FireEvents.map((item) => (item.ts === recentTs(0) ? { ...item, durationMs: 600 } : item))
  const mediumRun = await run(mediumEvents, nowMs + 300_000)
  assert.equal(mediumRun.fired.length, 0, 'P99 600 ms stays quiet')
  const mediumState = JSON.parse(await readFile(stateFile, 'utf8'))
  mediumState.entries['p99_tool:p99_regression'] = {
    tool: 'p99_tool',
    rule: 'p99_regression',
    lastFiredAt: new Date(nowMs).toISOString(),
    lastSeverity: 'medium',
    active: true,
    since: new Date(nowMs).toISOString(),
  }
  await writeFile(stateFile, JSON.stringify(mediumState, null, 2))
  const escalated = await run(p99FireEvents, nowMs + 360_000)
  assert.equal(escalated.fired.length, 1, 'severity escalation fires before the cooldown')
  assert.equal(escalated.fired[0].data.severity, 'high')

  const cooldownMs = TOOL_ALERT_COOLDOWN_MS.p99_regression
  // Fresh events around the later clock keep the same finding active.
  const shiftedEvents = (atMs: number): TraceEvent[] => [
    ...Array.from({ length: P99_REGRESSION_MIN_SAMPLES }, (_, i) => event({ ts: new Date(atMs - 30 * 60_000 - i * 60_000).toISOString(), tool: 'p99_tool', durationMs: 200 })),
    ...Array.from({ length: P99_REGRESSION_MIN_SAMPLES }, (_, i) => event({ ts: new Date(atMs - 60_000 - i * 1_000).toISOString(), tool: 'p99_tool', durationMs: i === 0 ? 1000 : 200 })),
  ]
  const stillQuiet = await run(shiftedEvents(nowMs + 360_000 + cooldownMs - 60_000), nowMs + 360_000 + cooldownMs - 60_000)
  assert.equal(stillQuiet.fired.length, 0, 'inside cooldown after firing emits nothing')
  const afterCooldown = await run(shiftedEvents(nowMs + 360_000 + cooldownMs), nowMs + 360_000 + cooldownMs)
  assert.equal(afterCooldown.fired.length, 1, 'after the cooldown the finding fires again')

  // Old inactive entries are pruned; the state stays bounded.
  const old = new Date(nowMs - TOOL_ALERT_RETENTION_MS - 60_000).toISOString()
  const pruneState = {
    version: 1,
    entries: {
      'old_tool:timeout_surge': { tool: 'old_tool', rule: 'timeout_surge', lastFiredAt: old, lastSeverity: 'medium', active: false, since: old },
      'p99_tool:p99_regression': { tool: 'p99_tool', rule: 'p99_regression', lastFiredAt: new Date(nowMs).toISOString(), lastSeverity: 'high', active: true, since: new Date(nowMs).toISOString() },
    },
    updatedAt: new Date(nowMs).toISOString(),
  }
  await writeFile(stateFile, JSON.stringify(pruneState, null, 2))
  const pruned = await run(p99FireEvents, nowMs + 10 * 60_000)
  assert.equal(pruned.state.entries['old_tool:timeout_surge'], undefined, 'inactive entry older than 7 days is pruned')
  assert.ok(pruned.state.entries['p99_tool:p99_regression'], 'active entry is kept')

  const many: Record<string, unknown> = {}
  for (let i = 0; i < TOOL_ALERT_MAX_ENTRIES + 25; i += 1) {
    many[`tool_${i}:payload_growth`] = {
      tool: `tool_${i}`,
      rule: 'payload_growth',
      lastFiredAt: new Date(nowMs - i * 1000).toISOString(),
      lastSeverity: 'medium',
      active: false,
      since: new Date(nowMs - i * 1000).toISOString(),
    }
  }
  await writeFile(stateFile, JSON.stringify({ version: 1, entries: many, updatedAt: new Date(nowMs).toISOString() }, null, 2))
  const bounded = await run([], nowMs + 1_000)
  assert.equal(Object.keys(bounded.state.entries).length, TOOL_ALERT_MAX_ENTRIES, 'state keeps at most 2000 entries')

  // A damaged state file starts fresh and does not block evaluation.
  await writeFile(stateFile, '{not json')
  const recovered = await run(p99FireEvents, nowMs + 2_000)
  assert.equal(recovered.fired.length, 1, 'damaged state starts a fresh comparison')
} finally {
  await rm(temp, { recursive: true, force: true })
}

// 8. The scheduler hook reads trace events and records through the existing event store.
const helpers = await readFile(new URL('../src/server/config-audit-helpers.ts', import.meta.url), 'utf8')
assert.ok(helpers.includes('tool-alert-evaluator.js'), 'the timer helper imports the tool alert evaluator')
assert.ok(helpers.includes("'tool-alert-state.json'"), 'the evaluator state lives next to the SLO alert state')
assert.ok(helpers.includes('stores.traces.read({ limit: 5000 })'), 'the evaluator reads trace events')
assert.ok(helpers.includes('stores.events.record(input)'), 'the evaluator records through the event store')
assert.ok(helpers.includes('toolEvaluation.emitted.length > 0'), 'emitted tool alerts notify the resource listener')

console.log(
  'PASS R610 tool alerts: p99_regression, payload_growth, timeout_surge and tool_call_spike fire at their thresholds and stay quiet below, filters hold, tool.alert/tool.alert.resolved catalog and filters work, evaluator dedupes in cooldown, escalates, resolves once, prunes to 2000 entries',
)
