import { randomBytes } from 'node:crypto'
import type { ServerResponse } from 'node:http'
import { writeLog } from '../../agent-env-mcp-server/src/lib/structured-log.js'

type DashboardRoute = '/api/overview' | '/api/inference/providers'

// Instrument authenticated reads only. Never copy a URL, header or caller ID
// into the journal. A proxy-generated error may never reach this handler.
export function observeDashboardRead(
  res: ServerResponse,
  route: DashboardRoute,
  { started = performance.now(), log = writeLog, slowMs = 5000 } = {},
): () => void {
  const handlerStarted = performance.now()
  const traceId = randomBytes(16).toString('hex')
  res.setHeader('X-MCP-Request-Id', traceId)
  const report = (msg: string, status: string | null, level: 'warning' | 'error' = 'warning') =>
    log({ level, msg, traceId, method: route, status, durationMs: Math.round(performance.now() - started) })
  let warned = false
  const timer = setTimeout(() => {
    warned = true
    report('dashboard_read_pending', null)
  }, Math.max(0, slowMs - (handlerStarted - started)))
  timer.unref()
  res.once('close', () => {
    clearTimeout(timer)
    if (!res.writableFinished) {
      report('dashboard_read_interrupted', res.headersSent ? String(res.statusCode) : null)
    } else if (res.statusCode >= 500) {
      report('dashboard_read_failed', String(res.statusCode), 'error')
    } else if (warned || performance.now() - started >= slowMs) {
      report('dashboard_read_slow', String(res.statusCode))
    }
  })
  // Called after serialization, before headers are sent. Only fixed labels
  // and monotonic durations are exposed to the authenticated caller.
  return () => {
    const prehandler = Math.round(handlerStarted - started)
    const handler = Math.round(performance.now() - handlerStarted)
    res.setHeader('Server-Timing', `prehandler;dur=${prehandler}, handler;dur=${handler}`)
  }
}
