/**
 * One JSON line per event on stderr (roadmap P7). stderr is the channel the
 * 2026-07-28 revision keeps for logs outside the protocol (SEP-2577); on HTTP
 * the same lines can be shipped to an OpenTelemetry collector.
 *
 * The line carries `ts`, `level`, `msg`, `traceId`, `method`, `tool`,
 * `durationMs` and `status`. Arguments never reach it, and every string is
 * passed through the shared redactor, so a token or a secret cannot leak.
 */
import { redactText } from './redact.js'
import { LOG_LEVELS, type RequestLogLevel } from './trace-context.js'
import { currentMcpHeaderFields, currentMeteringAttribution, currentToolGateMetering } from './request-storage.js'

const RANK: Record<RequestLogLevel, number> = {
  debug: 0,
  info: 1,
  notice: 2,
  warning: 3,
  error: 4,
  critical: 5,
  alert: 6,
  emergency: 7,
}

function threshold(): number {
  const raw = (process.env.AGENT_ENV_LOG_LEVEL ?? '').trim().toLowerCase()
  return raw in RANK ? RANK[raw as RequestLogLevel] : RANK.info
}

export interface LogLine {
  level: RequestLogLevel
  msg: string
  traceId?: string | null
  method?: string | null
  tool?: string | null
  durationMs?: number | null
  status?: string | null
}

/** Remove the console token when one is configured, then the usual patterns. */
function sanitize(text: string): string {
  let out = redactText(text)
  const uiToken = process.env.AGENT_ENV_UI_TOKEN
  if (uiToken && uiToken.length >= 6) out = out.split(uiToken).join('[REDACTED]')
  return out.replace(/[\r\n]+/g, ' ').slice(0, 2000)
}

/** True when a line at this level passes `AGENT_ENV_LOG_LEVEL` (default info). */
export function logEnabled(level: RequestLogLevel): boolean {
  return RANK[level] >= threshold()
}

/** Write one structured line. Never throws, so logging cannot fail a request. */
export function writeLog(line: LogLine): void {
  if (!logEnabled(line.level)) return
  const toolGate = currentToolGateMetering()
  const metering = currentMeteringAttribution()
  const record = {
    ts: new Date().toISOString(),
    level: line.level,
    msg: sanitize(line.msg),
    traceId: line.traceId ?? null,
    method: line.method ?? null,
    tool: line.tool ?? null,
    durationMs: typeof line.durationMs === 'number' ? line.durationMs : null,
    status: line.status ?? null,
    ...currentMcpHeaderFields(),
    ...(toolGate ? { toolDescriptionGate: toolGate } : {}),
    ...(metering
      ? {
          mcpMeteringMethod: metering.method,
          mcpMeteringName: metering.name,
          mcpMeteringSource: metering.source,
          mcpHeaderMismatch: metering.mismatch,
        }
      : {}),
  }
  try {
    process.stderr.write(`${redactText(JSON.stringify(record))}\n`)
  } catch {
    // A closed stderr must not break the call.
  }
}

export { LOG_LEVELS }
