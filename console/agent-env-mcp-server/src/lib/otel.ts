import { randomBytes } from 'node:crypto'

/**
 * R8d: optional OpenTelemetry export over OTLP/HTTP JSON.
 *
 * No SDK is needed: one span per tool call is built from the same TraceStore
 * event that the server already records and sent with fetch. When OTel is off
 * the caller passes no config, so no fetch, timer or allocation happens.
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
  tool: string
  startedAtMs: number
  endedAtMs: number
  durationMs: number
  status: 'ok' | 'error'
  outputBytes: number
  outputChars?: number
  sessionId: string
  agent: string
  error?: string
}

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
  return /\/v1\/traces$/i.test(clean) ? clean : `${clean}/v1/traces`
}

function hexId(bytes: number, fallback?: string): string {
  if (fallback && /^[0-9a-f]{32}$/i.test(fallback) && bytes === 16) return fallback.toLowerCase()
  return randomBytes(bytes).toString('hex')
}

function attr(key: string, value: string | number | boolean): Record<string, unknown> {
  if (typeof value === 'string') return { key, value: { stringValue: value } }
  if (typeof value === 'boolean') return { key, value: { boolValue: value } }
  return { key, value: { intValue: String(value) } }
}

export function buildOtelPayload(input: OtelSpanInput, config: OtelConfig): Record<string, unknown> {
  const traceId = hexId(16, input.traceId)
  const spanId = hexId(8, input.spanId)
  const startMs = Math.max(0, Math.floor(input.startedAtMs))
  const endMs = Math.max(startMs, Math.floor(input.endedAtMs))
  const attributes = [
    attr('tool.name', input.tool),
    attr('mcp.tool.name', input.tool),
    attr('mcp.tool.status', input.status),
    attr('mcp.tool.duration_ms', Math.max(0, Math.round(input.durationMs))),
    attr('mcp.tool.output_bytes', Math.max(0, Math.round(input.outputBytes))),
    attr('mcp.session_id', input.sessionId),
    attr('mcp.agent', input.agent),
  ]
  if (input.outputChars !== undefined) attributes.push(attr('mcp.tool.output_chars', Math.round(input.outputChars)))
  if (input.error) attributes.push(attr('mcp.tool.error', input.error.slice(0, 500)))
  return {
    resourceSpans: [
      {
        resource: {
          attributes: [
            attr('service.name', config.serviceName),
            attr('telemetry.sdk.name', 'mcp-aio-fetch'),
            attr('telemetry.sdk.language', 'nodejs'),
          ],
        },
        scopeSpans: [
          {
            scope: { name: 'mcp-aio', version: '0.1' },
            spans: [
              {
                traceId,
                spanId,
                name: `tools/call ${input.tool}`,
                kind: 2,
                startTimeUnixNano: `${BigInt(startMs) * 1_000_000n}`,
                endTimeUnixNano: `${BigInt(endMs) * 1_000_000n}`,
                attributes,
                status: {
                  code: input.status === 'error' ? 2 : 1,
                  ...(input.error ? { message: input.error.slice(0, 500) } : {}),
                },
              },
            ],
          },
        ],
      },
    ],
  }
}

export async function emitOtelSpan(input: OtelSpanInput, config: OtelConfig): Promise<void> {
  if (!config.enabled) return
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), config.timeoutMs)
  timer.unref?.()
  try {
    await fetch(otelTracesUrl(config.endpoint), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(buildOtelPayload(input, config)),
      signal: controller.signal,
    })
  } catch (error) {
    // OTel is an observability side channel: a failed export must never break a
    // tool call. Keep one concise warning on stderr.
    process.stderr.write(
      `[agent-env-mcp] OTLP export failed (${otelTracesUrl(config.endpoint)}): ${
        error instanceof Error ? error.message : String(error)
      }\n`,
    )
  } finally {
    clearTimeout(timer)
  }
}
