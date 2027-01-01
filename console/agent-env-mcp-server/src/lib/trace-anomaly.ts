/**
 * Semantic trace anomaly and security-probe detection engine.
 * Analyzes recent tool-call traces against a sliding baseline window for:
 * - call-rate spikes per token or agent,
 * - error-rate surges per tool or token,
 * - repeated permission/policy denial probes,
 * - P95 latency regressions per tool.
 * Pure ASCII English, zero external dependencies.
 */
import type { TraceEvent } from '../store/traces.js'

/** Shared P95 regression thresholds; the task effect-watch reuses the same values. */
export const LATENCY_REGRESSION_MIN_SAMPLES = 5
export const LATENCY_REGRESSION_MIN_MS = 500
export const LATENCY_REGRESSION_RATIO = 2.5

/** R610: per-tool alert thresholds. */
export const P99_REGRESSION_RATIO = 2.5
export const P99_REGRESSION_MIN_MS = 1000
export const P99_REGRESSION_MIN_SAMPLES = 20
export const PAYLOAD_GROWTH_RATIO = 2.0
export const PAYLOAD_GROWTH_MIN_BYTES = 16_384
export const PAYLOAD_GROWTH_MIN_SAMPLES = 10
export const TIMEOUT_MIN_FAILURES = 3
export const TIMEOUT_RATE = 0.2
export const TIMEOUT_MIN_CALLS = 5
export const TOOL_CALL_SPIKE_RATIO = 3.0
export const TOOL_CALL_SPIKE_MIN_CALLS = 30
export const TOOL_CALL_SPIKE_NEW_MIN_CALLS = 60

export type TraceAnomalyKind =
  | 'call_rate_spike'
  | 'error_rate_surge'
  | 'policy_denial_probe'
  | 'latency_regression'
  | 'p99_regression'
  | 'payload_growth'
  | 'timeout_surge'
  | 'tool_call_spike'

export type TraceAnomalySeverity = 'high' | 'medium' | 'low'

export interface TraceAnomalyFinding {
  id: string
  kind: TraceAnomalyKind
  severity: TraceAnomalySeverity
  subjectType: 'token' | 'tool'
  subject: string
  score: number
  summary: string
  metrics: Record<string, number>
  remediation: string
}

export interface TraceAnomalyOptions {
  nowMs?: number
  recentWindowMs?: number
  baselineWindowMs?: number
  spikeRatio?: number
  minSpikeCalls?: number
  errorRateThreshold?: number
  minErrors?: number
  minDenials?: number
  latencyRegressionRatio?: number
  minLatencyMs?: number
  tokenId?: string | null
  tool?: string | null
}

export interface TraceAnomalyReport {
  format: 'mcp-aio-trace-anomalies-v1'
  generatedAt: string
  status: 'healthy' | 'elevated' | 'critical'
  riskScore: number
  windows: {
    recentWindowMs: number
    baselineWindowMs: number
    recentEvents: number
    baselineEvents: number
  }
  counts: {
    total: number
    high: number
    medium: number
    low: number
  }
  findings: TraceAnomalyFinding[]
}

const DEFAULT_RECENT_WINDOW_MS = 15 * 60_000
const DEFAULT_BASELINE_WINDOW_MS = 105 * 60_000
const DENIAL_ERROR_RE =
  /(?:^|[^a-z0-9])(?:denied|forbidden|unauthorized|blocked|loop guard|bridge_policy|output_guardrail|approval required|scope|not allowed)(?:$|[^a-z0-9])/i
const TIMEOUT_ERROR_RE = /timeout|timed out|ETIMEDOUT|deadline exceeded/i

const SEVERITY_ORDER: Readonly<Record<TraceAnomalySeverity, number>> = {
  high: 0,
  medium: 1,
  low: 2,
}

function round2(value: number): number {
  return Math.round(value * 100) / 100
}

function percentile(values: number[], fraction: number): number {
  if (values.length === 0) return 0
  const sorted = [...values].sort((a, b) => a - b)
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.ceil(sorted.length * fraction) - 1))
  return sorted[idx]!
}

function p95(values: number[]): number {
  return percentile(values, 0.95)
}

function p99(values: number[]): number {
  return percentile(values, 0.99)
}

function payloadBytesOf(event: TraceEvent): number {
  if (typeof event.outputBytes === 'number' && Number.isFinite(event.outputBytes) && event.outputBytes >= 0) {
    return Math.round(event.outputBytes)
  }
  if (typeof event.outputChars === 'number' && Number.isFinite(event.outputChars) && event.outputChars >= 0) {
    return Math.round(event.outputChars)
  }
  if (typeof event.resultTokens === 'number' && Number.isFinite(event.resultTokens) && event.resultTokens >= 0) {
    return Math.round(event.resultTokens * 4)
  }
  return 0
}

function average(values: number[]): number {
  if (values.length === 0) return 0
  return values.reduce((sum, value) => sum + value, 0) / values.length
}

function timeoutText(event: TraceEvent): string {
  if (event.error && event.error.trim()) return event.error
  const failure = event.meta?.failure
  return typeof failure === 'string' ? failure : ''
}

function subjectKeyForEvent(event: TraceEvent): string {
  return event.tokenId && event.tokenId.trim() ? event.tokenId.trim() : `agent:${event.agent || 'unknown'}`
}

export function analyzeTraceAnomalies(
  events: readonly TraceEvent[],
  options: TraceAnomalyOptions = {},
): TraceAnomalyReport {
  const nowMs = options.nowMs ?? Date.now()
  const recentWindowMs = Math.max(60_000, Math.round(options.recentWindowMs ?? DEFAULT_RECENT_WINDOW_MS))
  const baselineWindowMs = Math.max(60_000, Math.round(options.baselineWindowMs ?? DEFAULT_BASELINE_WINDOW_MS))
  const spikeRatio = Math.max(1.5, options.spikeRatio ?? 3.0)
  const minSpikeCalls = Math.max(3, Math.round(options.minSpikeCalls ?? 15))
  const errorRateThreshold = Math.max(0.1, Math.min(1, options.errorRateThreshold ?? 0.4))
  const minErrors = Math.max(2, Math.round(options.minErrors ?? 5))
  const minDenials = Math.max(2, Math.round(options.minDenials ?? 3))
  const latencyRegressionRatio = Math.max(1.5, options.latencyRegressionRatio ?? LATENCY_REGRESSION_RATIO)
  const minLatencyMs = Math.max(50, options.minLatencyMs ?? LATENCY_REGRESSION_MIN_MS)
  const tokenFilter = options.tokenId?.trim() || null
  const toolFilter = options.tool?.trim() || null

  const recentStartMs = nowMs - recentWindowMs
  const baselineStartMs = recentStartMs - baselineWindowMs
  const recentMinutes = recentWindowMs / 60_000
  const baselineMinutes = baselineWindowMs / 60_000

  const recentEvents: TraceEvent[] = []
  const baselineEvents: TraceEvent[] = []

  for (const event of events) {
    if (event.kind !== 'tool') continue
    if (tokenFilter && event.tokenId !== tokenFilter) continue
    if (toolFilter && event.tool !== toolFilter) continue
    const tsMs = Date.parse(event.ts)
    if (!Number.isFinite(tsMs) || tsMs > nowMs) continue
    if (tsMs > recentStartMs) {
      recentEvents.push(event)
    } else if (tsMs > baselineStartMs) {
      baselineEvents.push(event)
    }
  }

  const findings: TraceAnomalyFinding[] = []

  // Aggregate recent and baseline counts.
  const recentBySubject = new Map<string, number>()
  const baselineBySubject = new Map<string, number>()
  const recentErrorsBySubject = new Map<string, { total: number; errors: number }>()
  const recentDenialsBySubject = new Map<string, number>()
  const recentByTool = new Map<string, { total: number; errors: number; durations: number[]; payloads: number[]; timeouts: number }>()
  const baselineByTool = new Map<string, { total: number; durations: number[]; payloads: number[] }>()

  for (const event of baselineEvents) {
    const subj = subjectKeyForEvent(event)
    baselineBySubject.set(subj, (baselineBySubject.get(subj) ?? 0) + 1)
    if (event.tool) {
      const toolAgg = baselineByTool.get(event.tool) ?? { total: 0, durations: [], payloads: [] }
      toolAgg.total += 1
      toolAgg.payloads.push(payloadBytesOf(event))
      if (typeof event.durationMs === 'number' && Number.isFinite(event.durationMs) && event.durationMs >= 0) {
        toolAgg.durations.push(event.durationMs)
      }
      baselineByTool.set(event.tool, toolAgg)
    }
  }

  for (const event of recentEvents) {
    const subj = subjectKeyForEvent(event)
    recentBySubject.set(subj, (recentBySubject.get(subj) ?? 0) + 1)

    const subjErr = recentErrorsBySubject.get(subj) ?? { total: 0, errors: 0 }
    subjErr.total += 1
    if (event.status === 'error') {
      subjErr.errors += 1
      if (DENIAL_ERROR_RE.test(event.error ?? '')) {
        recentDenialsBySubject.set(subj, (recentDenialsBySubject.get(subj) ?? 0) + 1)
      }
    }
    recentErrorsBySubject.set(subj, subjErr)

    if (event.tool) {
      const toolAgg = recentByTool.get(event.tool) ?? { total: 0, errors: 0, durations: [], payloads: [], timeouts: 0 }
      toolAgg.total += 1
      if (event.status === 'error') toolAgg.errors += 1
      if (event.status === 'error' && TIMEOUT_ERROR_RE.test(timeoutText(event))) toolAgg.timeouts += 1
      toolAgg.payloads.push(payloadBytesOf(event))
      if (typeof event.durationMs === 'number' && Number.isFinite(event.durationMs) && event.durationMs >= 0) {
        toolAgg.durations.push(event.durationMs)
      }
      recentByTool.set(event.tool, toolAgg)
    }
  }

  // 1. Call-rate spikes per token/agent.
  for (const [subject, recentCalls] of recentBySubject.entries()) {
    if (recentCalls < minSpikeCalls) continue
    const baselineCalls = baselineBySubject.get(subject) ?? 0
    const recentRate = recentCalls / recentMinutes
    const baselineRate = baselineCalls / baselineMinutes
    if (baselineCalls > 0) {
      const ratio = recentRate / baselineRate
      if (ratio < spikeRatio) continue
      const severity: TraceAnomalySeverity = ratio >= 6 || recentCalls >= minSpikeCalls * 4 ? 'high' : 'medium'
      findings.push({
        id: `spike:${subject}`,
        kind: 'call_rate_spike',
        severity,
        subjectType: 'token',
        subject,
        score: Math.min(100, Math.round(ratio * 15)),
        summary: `Call rate spiked ${round2(ratio)}x vs baseline (${recentCalls} calls in ${round2(recentMinutes)} min).`,
        metrics: {
          recentCalls,
          baselineCalls,
          recentRatePerMin: round2(recentRate),
          baselineRatePerMin: round2(baselineRate),
          ratio: round2(ratio),
        },
        remediation: 'Inspect recent tool invocations for runaway loops and verify TokenLoopGuard limits.',
      })
    } else if (recentCalls >= minSpikeCalls * 2) {
      const severity: TraceAnomalySeverity = recentCalls >= minSpikeCalls * 4 ? 'high' : 'medium'
      findings.push({
        id: `burst:${subject}`,
        kind: 'call_rate_spike',
        severity,
        subjectType: 'token',
        subject,
        score: Math.min(100, Math.round((recentCalls / minSpikeCalls) * 20)),
        summary: `New call burst detected with zero baseline traffic (${recentCalls} calls in ${round2(recentMinutes)} min).`,
        metrics: {
          recentCalls,
          baselineCalls: 0,
          recentRatePerMin: round2(recentRate),
          baselineRatePerMin: 0,
        },
        remediation: 'Verify that this token or agent started intentionally and apply a rate or loop policy if unexpected.',
      })
    }
  }

  // 2. Error-rate surges per tool and per token.
  for (const [tool, agg] of recentByTool.entries()) {
    if (agg.errors < minErrors) continue
    const errorRate = agg.errors / agg.total
    if (errorRate < errorRateThreshold) continue
    const severity: TraceAnomalySeverity = errorRate >= 0.75 || agg.errors >= 15 ? 'high' : 'medium'
    findings.push({
      id: `err-tool:${tool}`,
      kind: 'error_rate_surge',
      severity,
      subjectType: 'tool',
      subject: tool,
      score: Math.min(100, Math.round(errorRate * 80 + Math.min(20, agg.errors))),
      summary: `Tool error rate reached ${round2(errorRate * 100)}% (${agg.errors}/${agg.total} recent calls).`,
      metrics: {
        recentCalls: agg.total,
        recentErrors: agg.errors,
        errorRate: round2(errorRate),
      },
      remediation: 'Check tool diagnostics, upstream bridge health, and recent schema or credential changes.',
    })
  }
  for (const [subject, agg] of recentErrorsBySubject.entries()) {
    if (agg.errors < minErrors) continue
    const errorRate = agg.errors / agg.total
    if (errorRate < errorRateThreshold) continue
    const severity: TraceAnomalySeverity = errorRate >= 0.75 || agg.errors >= 15 ? 'high' : 'medium'
    findings.push({
      id: `err-token:${subject}`,
      kind: 'error_rate_surge',
      severity,
      subjectType: 'token',
      subject,
      score: Math.min(100, Math.round(errorRate * 80 + Math.min(20, agg.errors))),
      summary: `Caller error rate reached ${round2(errorRate * 100)}% (${agg.errors}/${agg.total} recent calls).`,
      metrics: {
        recentCalls: agg.total,
        recentErrors: agg.errors,
        errorRate: round2(errorRate),
      },
      remediation: 'Review caller arguments, token scopes, and consecutive-error loop guard thresholds.',
    })
  }

  // 3. Repeated permission / policy denial probes.
  for (const [subject, denials] of recentDenialsBySubject.entries()) {
    if (denials < minDenials) continue
    const severity: TraceAnomalySeverity = denials >= 6 ? 'high' : 'medium'
    findings.push({
      id: `denial:${subject}`,
      kind: 'policy_denial_probe',
      severity,
      subjectType: 'token',
      subject,
      score: Math.min(100, denials * 14),
      summary: `Detected ${denials} permission, bridge-policy, or output-guardrail denial(s) in the recent window.`,
      metrics: {
        denialCount: denials,
        recentWindowMinutes: round2(recentMinutes),
      },
      remediation: 'Audit caller activity for unauthorized probing; rotate or revoke the token if unexpected.',
    })
  }

  // 4. P95 latency regressions per tool.
  for (const [tool, agg] of recentByTool.entries()) {
    const base = baselineByTool.get(tool)
    const baseDurations = base?.durations
    if (!baseDurations || agg.durations.length < LATENCY_REGRESSION_MIN_SAMPLES || baseDurations.length < LATENCY_REGRESSION_MIN_SAMPLES) continue
    const recentP95 = p95(agg.durations)
    const baselineP95 = p95(baseDurations)
    if (recentP95 < minLatencyMs || baselineP95 <= 0) continue
    const ratio = recentP95 / baselineP95
    if (ratio < latencyRegressionRatio) continue
    const severity: TraceAnomalySeverity = ratio >= 5 ? 'high' : 'medium'
    findings.push({
      id: `latency:${tool}`,
      kind: 'latency_regression',
      severity,
      subjectType: 'tool',
      subject: tool,
      score: Math.min(100, Math.round(ratio * 18)),
      summary: `P95 latency regressed ${round2(ratio)}x (${round2(recentP95)}ms vs ${round2(baselineP95)}ms baseline).`,
      metrics: {
        recentP95Ms: round2(recentP95),
        baselineP95Ms: round2(baselineP95),
        ratio: round2(ratio),
        recentSamples: agg.durations.length,
        baselineSamples: baseDurations.length,
      },
      remediation: 'Check upstream latency, bridge circuit health, or oversized tool payloads.',
    })
  }

  // 5. R610: P99 latency regressions per tool (higher sample floor than P95).
  for (const [tool, agg] of recentByTool.entries()) {
    const baseDurations = baselineByTool.get(tool)?.durations
    if (!baseDurations || agg.durations.length < P99_REGRESSION_MIN_SAMPLES || baseDurations.length < P99_REGRESSION_MIN_SAMPLES) continue
    const recentP99 = p99(agg.durations)
    const baselineP99 = p99(baseDurations)
    if (recentP99 < P99_REGRESSION_MIN_MS || baselineP99 <= 0) continue
    const ratio = recentP99 / baselineP99
    if (ratio < P99_REGRESSION_RATIO) continue
    const severity: TraceAnomalySeverity = ratio >= 5 ? 'high' : 'medium'
    findings.push({
      id: `p99:${tool}`,
      kind: 'p99_regression',
      severity,
      subjectType: 'tool',
      subject: tool,
      score: Math.min(100, Math.round(ratio * 18)),
      summary: `P99 latency regressed ${round2(ratio)}x (${round2(recentP99)}ms vs ${round2(baselineP99)}ms baseline).`,
      metrics: {
        recentP99Ms: round2(recentP99),
        baselineP99Ms: round2(baselineP99),
        ratio: round2(ratio),
        recentSamples: agg.durations.length,
        baselineSamples: baseDurations.length,
      },
      remediation: 'Inspect the slowest tail calls for this tool, upstream timeouts or large payloads.',
    })
  }

  // 6. R610: payload growth per tool.
  for (const [tool, agg] of recentByTool.entries()) {
    const base = baselineByTool.get(tool)
    if (!base || agg.payloads.length < PAYLOAD_GROWTH_MIN_SAMPLES || base.payloads.length < PAYLOAD_GROWTH_MIN_SAMPLES) continue
    const recentAvg = average(agg.payloads)
    const baselineAvg = average(base.payloads)
    if (baselineAvg <= 0 || recentAvg < PAYLOAD_GROWTH_MIN_BYTES) continue
    const ratio = recentAvg / baselineAvg
    if (ratio < PAYLOAD_GROWTH_RATIO) continue
    const severity: TraceAnomalySeverity = ratio >= 4 ? 'high' : 'medium'
    findings.push({
      id: `payload:${tool}`,
      kind: 'payload_growth',
      severity,
      subjectType: 'tool',
      subject: tool,
      score: Math.min(100, Math.round(ratio * 20)),
      summary: `Average payload grew ${round2(ratio)}x (${Math.round(recentAvg)} B vs ${Math.round(baselineAvg)} B baseline).`,
      metrics: {
        recentAvgPayloadBytes: round2(recentAvg),
        baselineAvgPayloadBytes: round2(baselineAvg),
        ratio: round2(ratio),
        recentSamples: agg.payloads.length,
        baselineSamples: base.payloads.length,
      },
      remediation: 'Check the tool output size and add pagination or a result limit.',
    })
  }

  // 7. R610: timeout surge per tool.
  for (const [tool, agg] of recentByTool.entries()) {
    if (agg.total < TIMEOUT_MIN_CALLS || agg.timeouts < TIMEOUT_MIN_FAILURES) continue
    const timeoutRate = agg.timeouts / agg.total
    if (timeoutRate < TIMEOUT_RATE) continue
    const severity: TraceAnomalySeverity = agg.timeouts >= 10 || timeoutRate >= 0.5 ? 'high' : 'medium'
    findings.push({
      id: `timeout:${tool}`,
      kind: 'timeout_surge',
      severity,
      subjectType: 'tool',
      subject: tool,
      score: Math.min(100, Math.round(timeoutRate * 80 + Math.min(20, agg.timeouts))),
      summary: `Tool timeouts reached ${round2(timeoutRate * 100)}% (${agg.timeouts}/${agg.total} recent calls).`,
      metrics: {
        recentTimeouts: agg.timeouts,
        recentCalls: agg.total,
        timeoutRate: round2(timeoutRate),
      },
      remediation: 'Check upstream latency, bridge timeouts and the tool deadline configuration.',
    })
  }

  // 8. R610: per-tool call spike.
  for (const [tool, agg] of recentByTool.entries()) {
    const baselineCalls = baselineByTool.get(tool)?.total ?? 0
    const recentCalls = agg.total
    const recentRate = recentCalls / recentMinutes
    const baselineRate = baselineCalls / baselineMinutes
    if (baselineCalls > 0 && recentCalls >= TOOL_CALL_SPIKE_MIN_CALLS) {
      const ratio = recentRate / baselineRate
      if (ratio < TOOL_CALL_SPIKE_RATIO) continue
      const severity: TraceAnomalySeverity = ratio >= 6 || recentCalls >= 120 ? 'high' : 'medium'
      findings.push({
        id: `toolspike:${tool}`,
        kind: 'tool_call_spike',
        severity,
        subjectType: 'tool',
        subject: tool,
        score: Math.min(100, Math.round(ratio * 15)),
        summary: `Tool call rate spiked ${round2(ratio)}x vs baseline (${recentCalls} calls in ${round2(recentMinutes)} min).`,
        metrics: {
          recentCalls,
          baselineCalls,
          recentRatePerMin: round2(recentRate),
          baselineRatePerMin: round2(baselineRate),
          ratio: round2(ratio),
        },
        remediation: 'Inspect callers of this tool for loops or a runaway workflow.',
      })
    } else if (baselineCalls === 0 && recentCalls >= TOOL_CALL_SPIKE_NEW_MIN_CALLS) {
      const severity: TraceAnomalySeverity = recentCalls >= 120 ? 'high' : 'medium'
      findings.push({
        id: `toolspike:${tool}`,
        kind: 'tool_call_spike',
        severity,
        subjectType: 'tool',
        subject: tool,
        score: Math.min(100, Math.round((recentCalls / TOOL_CALL_SPIKE_MIN_CALLS) * 20)),
        summary: `New tool burst with zero baseline traffic (${recentCalls} calls in ${round2(recentMinutes)} min).`,
        metrics: {
          recentCalls,
          baselineCalls: 0,
          recentRatePerMin: round2(recentRate),
          baselineRatePerMin: 0,
        },
        remediation: 'Verify that this tool started intentionally and check loop limits for the caller.',
      })
    }
  }

  findings.sort((a, b) => {
    const sevDiff = SEVERITY_ORDER[a.severity] - SEVERITY_ORDER[b.severity]
    if (sevDiff !== 0) return sevDiff
    if (b.score !== a.score) return b.score - a.score
    return a.subject.localeCompare(b.subject)
  })

  const high = findings.filter((f) => f.severity === 'high').length
  const medium = findings.filter((f) => f.severity === 'medium').length
  const low = findings.filter((f) => f.severity === 'low').length
  const riskScore = Math.min(100, high * 35 + medium * 15 + low * 5)
  const status: TraceAnomalyReport['status'] =
    riskScore >= 60 || high >= 2 ? 'critical' : riskScore >= 15 ? 'elevated' : 'healthy'

  return {
    format: 'mcp-aio-trace-anomalies-v1',
    generatedAt: new Date(nowMs).toISOString(),
    status,
    riskScore,
    windows: {
      recentWindowMs,
      baselineWindowMs,
      recentEvents: recentEvents.length,
      baselineEvents: baselineEvents.length,
    },
    counts: {
      total: findings.length,
      high,
      medium,
      low,
    },
    findings,
  }
}
