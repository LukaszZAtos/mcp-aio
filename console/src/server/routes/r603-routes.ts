/* R603: SEP-3676 / SEP-2598 vote readiness endpoint, computed from the real tool catalogue. */
import type { Express } from 'express'

import {
  buildSepVotingReadiness,
  loadToolCatalogVotingInventory,
  type SepVotingReadinessReport,
} from '../../../agent-env-mcp-server/src/lib/sep-voting-readiness.js'

export interface R603Deps {
  describeError: any
  requireScope: any
  sendRedactedJson: any
  buildReport?: () => SepVotingReadinessReport
}

export function register(app: Express, deps: R603Deps): void {
  const { describeError, requireScope, sendRedactedJson, buildReport } = deps
  const report = buildReport ?? (() => buildSepVotingReadiness(loadToolCatalogVotingInventory()))

  app.get('/api/sep/readiness', requireScope('traces:read'), async (_req, res) => {
    try {
      sendRedactedJson(res, 200, report())
    } catch (error: any) {
      sendRedactedJson(res, 500, { ok: false, error: describeError(error) })
    }
  })
}
