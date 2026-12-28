/**
 * R563: browser route helpers split from consolidated routes so the browser
 * chunk loads only when extended browser features are enabled.
 */
import type { Express, RequestHandler, Response } from 'express'
import { z } from 'zod'

import type { UnifiedStores } from '../../agent-env-mcp-server/src/runtime.js'
import { describeError } from '../../agent-env-mcp-server/src/lib/result.js'
import type { Scope } from '../../agent-env-mcp-server/src/store/tokens.js'

interface ConsolidatedBrowserRouteDeps {
  stores: UnifiedStores
  requireScope: (scope: Scope) => RequestHandler
  requireOperatorRole: RequestHandler
  sendRedactedJson: (res: Response, status: number, payload: unknown) => void
}

export function registerConsolidatedBrowserRoutes(app: Express, deps: ConsolidatedBrowserRouteDeps): void {
  const { stores, requireScope, requireOperatorRole, sendRedactedJson } = deps

  app.get('/api/browser/baselines', requireScope('traces:read'), async (_req, res) => {
    try {
      const baselines = await stores.browserSessions.listVisualBaselines()
      sendRedactedJson(res, 200, { count: baselines.length, baselines })
    } catch (error) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })

  app.post('/api/browser/sessions/:id/visual-baseline', requireScope('admin'), requireOperatorRole, async (req, res) => {
    const schema = z.object({ name: z.string().trim().min(1).max(80) })
    const parsed = schema.safeParse(req.body ?? {})
    if (!parsed.success) {
      sendRedactedJson(res, 400, { error: 'A baseline name (name) is required.' })
      return
    }
    try {
      const baseline = await stores.browserSessions.saveVisualBaseline(req.params.id!, parsed.data)
      sendRedactedJson(res, 201, { baseline })
    } catch (error) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })

  app.post('/api/browser/sessions/:id/visual-diff', requireScope('admin'), requireOperatorRole, async (req, res) => {
    const schema = z.object({
      name: z.string().trim().min(1).max(80),
      maxDiffPercent: z.number().min(0).max(100).default(1.0),
      pixelTolerance: z.number().int().min(0).max(128).default(14),
      includeImages: z.boolean().default(true),
    })
    const parsed = schema.safeParse(req.body ?? {})
    if (!parsed.success) {
      sendRedactedJson(res, 400, { error: 'Provide a valid baseline name and diff parameters.' })
      return
    }
    try {
      const report = await stores.browserSessions.diffAgainstBaseline(req.params.id!, parsed.data)
      sendRedactedJson(res, 200, { report })
    } catch (error) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })

  app.delete('/api/browser/baselines/:name', requireScope('admin'), requireOperatorRole, async (req, res) => {
    try {
      const outcome = await stores.browserSessions.deleteVisualBaseline(req.params.name!)
      sendRedactedJson(res, outcome.deleted ? 200 : 404, outcome)
    } catch (error) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })

  app.get('/api/browser/sessions/:id/devtools', requireScope('traces:read'), async (req, res) => {
    try {
      const consoleLevel = typeof req.query.consoleLevel === 'string' ? req.query.consoleLevel : 'all'
      const networkFilter = typeof req.query.networkFilter === 'string' ? req.query.networkFilter : undefined
      const failedOnly = req.query.failedOnly === 'true' || req.query.failedOnly === '1'
      const limitRaw = Number(req.query.limit ?? 100)
      const limit = Number.isFinite(limitRaw) ? Math.max(1, Math.min(limitRaw, 200)) : 100
      const devtools = await stores.browserSessions.getDevToolsSnapshot(req.params.id!, {
        consoleLevel,
        networkFilter,
        failedOnly,
        limit,
      })
      sendRedactedJson(res, 200, devtools)
    } catch (error) {
      sendRedactedJson(res, 404, { error: describeError(error) })
    }
  })

}
