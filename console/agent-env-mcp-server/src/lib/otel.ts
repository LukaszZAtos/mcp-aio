import { randomBytes } from 'node:crypto'

import { redactText } from './redact.js'
import { formatSafeError } from './safe-log.js'

/**
 * R8d/R112: optional OpenTelemetry export over OTLP/HTTP JSON.
 *
 * No SDK is needed: one SERVER span per tool call is built from the same
 * TraceStore event that the server already records and sent with fetch. The
 * span follows the OpenTelemetry MCP conventions (mcp.method.name,
 * gen_ai.operation.name, gen_ai.tool.name, rpc.status_code/error.type, the
 * caller's W3C trace/span parent and tracestate) next to the legacy attributes
 * from R8d. A cumulative `mcp.server.operation.duration` histogram goes to the
 * OTLP metrics endpoint derived from the same endpoint setting. When OTel is
 * off the caller passes no config, so no fetch, timer or allocation happens.
 *
 * Attributes carry only names, sizes, status and timing. Tool arguments,
 * results, error messages, URLs, headers and secrets are never exported.
 */
export interface OtelConfig {
  enabled: boolean
  endpoint: string
  serviceName: string
  timeoutMs: number
}

export interface OtelSpanInput {
  traceId?: string
  spanId?: string
  parentSpanId?: string | null
  tracestate?: string | null
  tool: string
  startedAtMs: number
  endedAtMs: number
  durationMs: number
  status: 'ok' | 'error'
  outputBytes: number
  outputChars?: number
  sessionId: string
  agent: string
  /** R223: low-cardinality profile label (gateway, full, ...), never content. */
  profile?: string
  /** R223: short derived token label (tok_<8 hex>), never the raw token id. */
  tokenLabel?: string
  /** R223: measured token usage and estimated cost of this call; no content. */
  usage?: {
    inputTokens: number
    outputTokens: number
    totalTokens: number
    costUsd: number
    measured: boolean
  }
  /** Kept for callers; the message is never exported (no result content). */
  error?: string
}

/** Bucket boundaries from the OpenTelemetry MCP semantic conventions (seconds). */
export const OTEL_DURATION_BUCKETS = [0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2.5, 5, 10, 30, 60, 120, 300] as const
const MCP_METHOD = 'tools/call'
const GEN_AI_OPERATION = 'execute_tool'

export function otelConfigFrom(config: {
  otelEnabled?: boolean
  otelEndpoint?: string
  otelServiceName?: string
  otelTimeoutMs?: number
}): OtelConfig | undefined {
  if (!config.otelEnabled) return undefined
  return {
    enabled: true,
    endpoint: config.otelEndpoint?.trim() || 'http://127.0.0.1:4318/v1/traces',
    serviceName: config.otelServiceName?.trim() || 'mcp-aio',
    timeoutMs: config.otelTimeoutMs && config.otelTimeoutMs > 0 ? config.otelTimeoutMs : 1_000,
  }
}

export function otelTracesUrl(endpoint: string): string {
  const clean = endpoint.trim().replace(/\/+$/, '')
  if (!clean) return 'http://127.0.0.1:4318/v1/traces'
  if (/\/v1\/metrics$/i.test(clean)) return clean.replace(/\/v1\/metrics$/i, '/v1/traces')
  return /\/v1\/traces$/i.test(clean) ? clean : `${clean}/v1/traces`
}

export function otelLogsUrl(endpoint: string): string {
  const clean = endpoint.trim().replace(/\/+$/, '')
  if (!clean) return 'http://127.0.0.1:4318/v1/logs'
  if (/\/v1\/(traces|metrics)$/i.test(clean)) return clean.replace(/\/v1\/(traces|metrics)$/i, '/v1/logs')
  return /\/v1\/logs$/i.test(clean) ? clean : `${clean}/v1/logs`
}

export function otelMetricsUrl(endpoint: string): string {
  const clean = endpoint.trim().replace(/\/+$/, '')
  if (!clean) return 'http://127.0.0.1:4318/v1/metrics'
  if (/\/v1\/traces$/i.test(clean)) return clean.replace(/\/v1\/traces$/i, '/v1/metrics')
  return /\/v1\/metrics$/i.test(clean) ? clean : `${clean}/v1/metrics`
}

function validTraceId(value: string | undefined): string | undefined {
  return value && /^[0-9a-f]{32}$/.test(value) && !/^0+$/.test(value) ? value : undefined
}

function validSpanId(value: string | undefined | null): string | undefined {
  return value && /^[0-9a-f]{16}$/.test(value) && !/^0+$/.test(value) ? value : undefined
}

function validTraceState(value: string | null | undefined): string | undefined {
  if (typeof value !== 'string' || !value || value.length > 512) return undefined
  return /^[\x20-\x7e]+$/.test(value) ? value : undefined
}

function hexId(bytes: number, fallback?: string): string {
  const valid = bytes === 16 ? validTraceId(fallback) : validSpanId(fallback)
  return valid ?? randomBytes(bytes).toString('hex')
}

function attr(key: string, value: string | number | boolean): Record<string, unknown> {
  if (typeof value === 'string') return { key, value: { stringValue: value } }
  if (typeof value === 'boolean') return { key, value: { boolValue: value } }
  return { key, value: { intValue: String(Math.round(value)) } }
}

function attrDouble(key: string, value: number): Record<string, unknown> {
  return { key, value: { doubleValue: Number.isFinite(value) ? value : 0 } }
}

function resourceAttributes(config: OtelConfig): Array<Record<string, unknown>> {
  return [
    attr('service.name', config.serviceName),
    attr('telemetry.sdk.name', 'mcp-aio-fetch'),
    attr('telemetry.sdk.language', 'nodejs'),
  ]
}

function rpcStatus(status: 'ok' | 'error'): string {
  // The local TraceStore records ok/error only. Map ok to OK and an error to
  // the JSON-RPC internal-error code; error.type carries the low-cardinality
  // tool error class for isError results.
  return status === 'error' ? '-32603' : 'OK'
}

function standardAttributes(input: OtelSpanInput): Array<[string, string]> {
  const code = rpcStatus(input.status)
  const attributes: Array<[string, string]> = [
    ['mcp.method.name', MCP_METHOD],
    ['gen_ai.operation.name', GEN_AI_OPERATION],
    ['gen_ai.tool.name', input.tool],
    ['mcp.session.id', input.sessionId],
    ['rpc.status_code', code],
    ['rpc.response.status_code', code],
  ]
  if (input.status === 'error') attributes.push(['error.type', 'tool_error'])
  return attributes
}

export function buildOtelPayload(input: OtelSpanInput, config: OtelConfig): Record<string, any> {
  const traceId = hexId(16, input.traceId)
  const spanId = hexId(8, input.spanId)
  const parentSpanId = validSpanId(input.parentSpanId)
  const traceState = validTraceState(input.tracestate)
  const startMs = Math.max(0, Math.floor(input.startedAtMs))
  const endMs = Math.max(startMs, Math.floor(input.endedAtMs))
  const attributes = [
    ...standardAttributes(input).map(([key, value]) => attr(key, value)),
    // Legacy R8d attributes stay for existing dashboards.
    attr('tool.name', input.tool),
    attr('mcp.tool.name', input.tool),
    attr('mcp.tool.status', input.status),
    attr('mcp.tool.duration_ms', Math.max(0, Math.round(input.durationMs))),
    attr('mcp.tool.output_bytes', Math.max(0, Math.round(input.outputBytes))),
    attr('mcp.session_id', input.sessionId),
    attr('mcp.agent', input.agent),
  ]
  if (input.outputChars !== undefined) attributes.push(attr('mcp.tool.output_chars', Math.round(input.outputChars)))
  if (input.status === 'error') attributes.push(attr('mcp.tool.error', 'tool_error'))
  // R223: usage and cost labels stay low-cardinality; never prompts, arguments or secrets.
  if (input.profile) attributes.push(attr('mcp.profile', input.profile))
  if (input.tokenLabel) attributes.push(attr('token.label', input.tokenLabel))
  if (input.usage) {
    attributes.push(attr('gen_ai.usage.input_tokens', Math.max(0, Math.round(input.usage.inputTokens))))
    attributes.push(attr('gen_ai.usage.output_tokens', Math.max(0, Math.round(input.usage.outputTokens))))
    attributes.push(attrDouble('mcp.cost.usd_estimated', Math.max(0, input.usage.costUsd)))
  }
  return {
    resourceSpans: [
      {
        resource: { attributes: resourceAttributes(config) },
        scopeSpans: [
          {
            scope: { name: 'mcp-aio', version: '0.1' },
            spans: [
              {
                traceId,
                spanId,
                ...(parentSpanId ? { parentSpanId } : {}),
                ...(traceState ? { traceState } : {}),
                name: `${MCP_METHOD} ${input.tool}`,
                kind: 2,
                startTimeUnixNano: `${BigInt(startMs) * 1_000_000n}`,
                endTimeUnixNano: `${BigInt(endMs) * 1_000_000n}`,
                attributes,
                status: { code: input.status === 'error' ? 2 : 1 },
              },
            ],
          },
        ],
      },
    ],
  }
}

interface MetricPoint {
  attributes: Array<[string, string]>
  count: number
  sumSeconds: number
  minSeconds: number
  maxSeconds: number
  bucketCounts: number[]
  startMs: number
}

interface UsagePoint {
  attributes: Array<[string, string]>
  count: number
  sumTokens: number
  sumInputTokens: number
  sumOutputTokens: number
  sumCostUsd: number
  startMs: number
}

interface BudgetPoint {
  attributes: Array<[string, string]>
  usedPct: number
  startMs: number
  updatedMs: number
}

const metricStates = new Map<string, Map<string, MetricPoint>>()
const usageStates = new Map<string, Map<string, UsagePoint>>()
const budgetStates = new Map<string, Map<string, BudgetPoint>>()

/** Test helper: clear the cumulative histogram, usage and budget state. */
export function resetOtelMetrics(): void {
  metricStates.clear()
  usageStates.clear()
  budgetStates.clear()
}

function stateKey(config: OtelConfig): string {
  return `${otelMetricsUrl(config.endpoint)}|${config.serviceName}`
}

function usageStateFor(config: OtelConfig): Map<string, UsagePoint> {
  const key = stateKey(config)
  let state = usageStates.get(key)
  if (!state) {
    state = new Map()
    usageStates.set(key, state)
  }
  return state
}

function budgetStateFor(config: OtelConfig): Map<string, BudgetPoint> {
  const key = stateKey(config)
  let state = budgetStates.get(key)
  if (!state) {
    state = new Map()
    budgetStates.set(key, state)
  }
  return state
}

function metricStateFor(config: OtelConfig): Map<string, MetricPoint> {
  const key = `${otelMetricsUrl(config.endpoint)}|${config.serviceName}`
  let state = metricStates.get(key)
  if (!state) {
    state = new Map()
    metricStates.set(key, state)
  }
  return state
}

/**
 * Record this call in the cumulative `mcp.server.operation.duration` histogram
 * and return an OTLP metrics payload. Count gives call volume; points with
 * `error.type` give errors; sum/buckets give duration, all with the same
 * method/tool/status dimensions as the span (without session ids).
 */
export function buildOtelMetricsPayload(input: OtelSpanInput, config: OtelConfig): Record<string, any> {
  const state = metricStateFor(config)
  // Metrics carry method, operation, tool and status dimensions only; session
  // ids stay on the span, as in the OpenTelemetry MCP instrumentation.
  const attributes = standardAttributes(input).filter(([key]) => key !== 'mcp.session.id')
  const pointKey = JSON.stringify(attributes)
  const durationSeconds = Math.max(0, input.durationMs) / 1000
  const startMs = Math.max(0, Math.floor(input.startedAtMs))
  const endMs = Math.max(startMs, Math.floor(input.endedAtMs))
  let point = state.get(pointKey)
  if (!point) {
    point = {
      attributes,
      count: 0,
      sumSeconds: 0,
      minSeconds: Number.POSITIVE_INFINITY,
      maxSeconds: 0,
      bucketCounts: new Array(OTEL_DURATION_BUCKETS.length + 1).fill(0),
      startMs,
    }
    state.set(pointKey, point)
  }
  point.count += 1
  point.sumSeconds += durationSeconds
  point.minSeconds = Math.min(point.minSeconds, durationSeconds)
  point.maxSeconds = Math.max(point.maxSeconds, durationSeconds)
  let bucket = OTEL_DURATION_BUCKETS.findIndex((bound) => durationSeconds <= bound)
  if (bucket < 0) bucket = OTEL_DURATION_BUCKETS.length
  point.bucketCounts[bucket]! += 1
  const nowNano = `${BigInt(endMs) * 1_000_000n}`
  const dataPoints = [...state.values()]
    .sort((a, b) => JSON.stringify(a.attributes).localeCompare(JSON.stringify(b.attributes)))
    .map((item) => ({
      attributes: item.attributes.map(([key, value]) => attr(key, value)),
      startTimeUnixNano: `${BigInt(item.startMs) * 1_000_000n}`,
      timeUnixNano: nowNano,
      count: String(item.count),
      sum: item.sumSeconds,
      min: item.minSeconds,
      max: item.maxSeconds,
      bucketCounts: item.bucketCounts.map((count) => String(count)),
      explicitBounds: [...OTEL_DURATION_BUCKETS],
    }))
  const metrics: Array<Record<string, any>> = [
    {
      name: 'mcp.server.operation.duration',
      description:
        'MCP request or notification duration as observed on the receiver from the time it was received until the result or ack is sent.',
      unit: 's',
      histogram: {
        aggregationTemporality: 2,
        dataPoints,
      },
    },
  ]
  // R223: token and estimated-cost counters per tool, profile and short token
  // label. Attributes carry names and numbers only; arguments, content,
  // prompts and secrets never enter a metric.
  if (input.usage) {
    const usage = input.usage
    const usageAttributes: Array<[string, string]> = [
      ['gen_ai.tool.name', input.tool],
      ['mcp.profile', input.profile ?? 'unknown'],
      ['token.label', input.tokenLabel ?? 'operator'],
    ]
    const usageState = usageStateFor(config)
    const usageKey = JSON.stringify(usageAttributes)
    let usagePoint = usageState.get(usageKey)
    if (!usagePoint) {
      usagePoint = {
        attributes: usageAttributes,
        count: 0,
        sumTokens: 0,
        sumInputTokens: 0,
        sumOutputTokens: 0,
        sumCostUsd: 0,
        startMs,
      }
      usageState.set(usageKey, usagePoint)
    }
    usagePoint.count += 1
    usagePoint.sumTokens += Math.max(0, usage.totalTokens)
    usagePoint.sumInputTokens += Math.max(0, usage.inputTokens)
    usagePoint.sumOutputTokens += Math.max(0, usage.outputTokens)
    usagePoint.sumCostUsd += Math.max(0, usage.costUsd)
    const usagePoints = [...usageState.values()]
      .sort((a, b) => JSON.stringify(a.attributes).localeCompare(JSON.stringify(b.attributes)))
      .map((item) => ({
        attributes: item.attributes.map(([key, value]) => attr(key, value)),
        startTimeUnixNano: `${BigInt(item.startMs) * 1_000_000n}`,
        timeUnixNano: nowNano,
        asInt: String(Math.round(item.sumTokens)),
        isMonotonic: true,
        aggregationTemporality: 2,
      }))
    const costPoints = [...usageState.values()]
      .sort((a, b) => JSON.stringify(a.attributes).localeCompare(JSON.stringify(b.attributes)))
      .map((item) => ({
        attributes: item.attributes.map(([key, value]) => attr(key, value)),
        startTimeUnixNano: `${BigInt(item.startMs) * 1_000_000n}`,
        timeUnixNano: nowNano,
        asDouble: item.sumCostUsd,
        isMonotonic: true,
        aggregationTemporality: 2,
      }))
    metrics.push(
      {
        name: 'mcp.tokens.used',
        description: 'Measured or estimated model-visible tokens used by tool calls, per tool, profile and short token label.',
        unit: '{token}',
        sum: { aggregationTemporality: 2, isMonotonic: true, dataPoints: usagePoints },
      },
      {
        name: 'mcp.cost.usd',
        description: 'Estimated USD cost of token usage from the shipped pricing catalog, per tool, profile and short token label.',
        unit: 'USD',
        sum: { aggregationTemporality: 2, isMonotonic: true, dataPoints: costPoints },
      },
    )
  }
  return {
    resourceMetrics: [
      {
        resource: { attributes: resourceAttributes(config) },
        scopeMetrics: [
          {
            scope: { name: 'mcp-aio', version: '0.1' },
            metrics,
          },
        ],
      },
    ],
  }
}

export interface OtelBudgetStateInput {
  state: 'ok' | 'warning' | 'stop'
  period: string
  usedPct: number
  profile: string
  tokenLabel: string
  atMs?: number
}

/** R223: gauge payload for the current per-token budget state; no content. */
export function buildOtelBudgetMetricsPayload(input: OtelBudgetStateInput, config: OtelConfig): Record<string, any> {
  const atMs = Math.max(0, Math.floor(input.atMs ?? Date.now()))
  const attributes: Array<[string, string]> = [
    ['budget.state', input.state],
    ['budget.period', input.period],
    ['mcp.profile', input.profile],
    ['token.label', input.tokenLabel],
  ]
  const state = budgetStateFor(config)
  const key = JSON.stringify(attributes)
  let point = state.get(key)
  if (!point) {
    point = { attributes, usedPct: 0, startMs: atMs, updatedMs: atMs }
    state.set(key, point)
  }
  point.usedPct = Number.isFinite(input.usedPct) ? input.usedPct : 0
  point.updatedMs = atMs
  const dataPoints = [...state.values()]
    .sort((a, b) => JSON.stringify(a.attributes).localeCompare(JSON.stringify(b.attributes)))
    .map((item) => ({
      attributes: item.attributes.map(([key, value]) => attr(key, value)),
      startTimeUnixNano: `${BigInt(item.startMs) * 1_000_000n}`,
      timeUnixNano: `${BigInt(item.updatedMs) * 1_000_000n}`,
      asDouble: item.usedPct,
    }))
  return {
    resourceMetrics: [
      {
        resource: { attributes: resourceAttributes(config) },
        scopeMetrics: [
          {
            scope: { name: 'mcp-aio', version: '0.1' },
            metrics: [
              {
                name: 'mcp.budget.state',
                description: 'Current per-token period budget state (ok, warning, stop) with used percent as the gauge value.',
                unit: '1',
                gauge: { dataPoints },
              },
            ],
          },
        ],
      },
    ],
  }
}

export async function emitOtelBudgetState(input: OtelBudgetStateInput, config: OtelConfig): Promise<void> {
  if (!config.enabled) return
  const payload = buildOtelBudgetMetricsPayload(input, config)
  await postOtlp(otelMetricsUrl(config.endpoint), payload, config)
}

function safeOtlpEndpoint(url: string): string {
  try {
    const parsed = new URL(url)
    return redactText(`${parsed.protocol}//${parsed.host}${parsed.pathname}`)
  } catch {
    return redactText(url.split('?')[0] ?? '')
  }
}

async function postOtlp(url: string, payload: Record<string, unknown>, config: OtelConfig): Promise<void> {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), config.timeoutMs)
  timer.unref?.()
  try {
    await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      signal: controller.signal,
    })
  } catch (error) {
    // OTel is an observability side channel: a failed export must never break a
    // tool call. Keep one concise warning on stderr (R206 L5: endpoint without
    // query/userinfo and error class/code only, never the raw message).
    process.stderr.write(
      `[agent-env-mcp] OTLP export failed (${safeOtlpEndpoint(url)}): ${formatSafeError(error)}\n`,
    )
  } finally {
    clearTimeout(timer)
  }
}

export interface OtelObservabilityEventInput {
  /** OTel log event name: task lifecycle, effect outcome or regression. */
  name: 'mcp.observability.task' | 'mcp.observability.effect' | 'mcp.observability.regression'
  action: string
  taskId: string
  ownerLabel?: string
  status?: string
  verdict?: string
  effectStatus?: string
  trigger?: string
  windowLabel?: string
  surfaceDigest?: string
  surfaceChanged?: boolean
  calls?: number
  errors?: number
  atMs?: number
}

export function buildOtelObservabilityEventPayload(
  input: OtelObservabilityEventInput,
  config: OtelConfig,
): Record<string, any> {
  const atMs = Math.max(0, Math.floor(input.atMs ?? Date.now()))
  const attributes: Array<Record<string, unknown>> = [
    attr('event.name', input.name),
    attr('mcp.observability.action', input.action),
    attr('mcp.task.id', input.taskId),
    attr('token.label', input.ownerLabel ?? 'operator'),
  ]
  for (const key of ['status', 'verdict', 'effectStatus', 'trigger', 'windowLabel', 'surfaceDigest'] as const) {
    const value = input[key]
    if (value) attributes.push(attr(`mcp.observability.${key.replace(/[A-Z]/g, (m) => `_${m.toLowerCase()}`)}`, value))
  }
  if (typeof input.surfaceChanged === 'boolean') attributes.push(attr('mcp.observability.surface_changed', input.surfaceChanged))
  if (typeof input.calls === 'number') attributes.push(attr('mcp.observability.calls', input.calls))
  if (typeof input.errors === 'number') attributes.push(attr('mcp.observability.errors', input.errors))
  const summary = `${input.name} ${input.action} task=${input.taskId}${input.status ? ` status=${input.status}` : ''}${input.effectStatus ? ` effect=${input.effectStatus}` : ''}${input.trigger ? ` trigger=${input.trigger}` : ''}`
  const timeUnixNano = `${BigInt(atMs) * 1_000_000n}`
  return {
    resourceLogs: [
      {
        resource: { attributes: resourceAttributes(config) },
        scopeLogs: [
          {
            scope: { name: 'mcp-aio-observability', version: '0.1' },
            logRecords: [
              {
                timeUnixNano,
                observedTimeUnixNano: timeUnixNano,
                severityNumber: 9,
                severityText: 'INFO',
                body: { stringValue: redactText(summary).slice(0, 240) },
                attributes,
              },
            ],
          },
        ],
      },
    ],
  }
}

export async function emitOtelObservabilityEvent(
  input: OtelObservabilityEventInput,
  config: OtelConfig,
): Promise<void> {
  if (!config.enabled) return
  await postOtlp(otelLogsUrl(config.endpoint), buildOtelObservabilityEventPayload(input, config), config)
}

export async function emitOtelSpan(input: OtelSpanInput, config: OtelConfig): Promise<void> {
  if (!config.enabled) return
  const tracePayload = buildOtelPayload(input, config)
  const metricsPayload = buildOtelMetricsPayload(input, config)
  await Promise.all([
    postOtlp(otelTracesUrl(config.endpoint), tracePayload, config),
    postOtlp(otelMetricsUrl(config.endpoint), metricsPayload, config),
  ])
}
