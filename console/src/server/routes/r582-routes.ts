/* R582: deterministic MCP conformance score endpoint (reads the pinned summary only). */
import type { Express } from 'express'

import { loadPinnedConformanceScore } from '../../../agent-env-mcp-server/src/lib/conformance-score.js'

export interface R582Deps {
  app?: Express
  describeError: any
  requireScope: any
  sendRedactedJson: any
}

export function register(app: Express, deps: R582Deps): void {
  const { describeError, requireScope, sendRedactedJson } = deps

  app.get('/api/conformance/score', requireScope('traces:read'), async (_req, res) => {
    try {
      const result = loadPinnedConformanceScore()
      sendRedactedJson(res, 200, { ...result, ok: true })
    } catch (error: any) {
      sendRedactedJson(res, 500, { ok: false, error: describeError(error) })
    }
  })
}
