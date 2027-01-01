/* R604: public site performance audit (real live measurements, before / after). */
import type { Express } from 'express'

import type { PerformanceAuditReport } from '../../lib/r604-performance.js'
import { PERFORMANCE_AUDIT_DATA } from '../r604-performance.data.js'

export interface R604Deps {
  describeError: any
  requireScope: any
  sendRedactedJson: any
  buildReport?: () => PerformanceAuditReport
}

export function register(app: Express, deps: R604Deps): void {
  const { describeError, requireScope, sendRedactedJson } = deps
  const report = deps.buildReport ?? (() => ({ ...(PERFORMANCE_AUDIT_DATA as PerformanceAuditReport), ok: true }))

  app.get('/api/performance/audit', requireScope('traces:read'), async (_req, res) => {
    try {
      sendRedactedJson(res, 200, report())
    } catch (error: any) {
      sendRedactedJson(res, 500, { ok: false, error: describeError(error) })
    }
  })
}
