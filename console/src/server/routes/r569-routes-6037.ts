/* R569: route group moved out of server.ts; registered during app creation. */
import type { Express } from 'express'
import type { Request, Response, RequestHandler, NextFunction } from 'express'
import { readFileSync as readFileSync } from 'node:fs'

export interface R569Deps {
  app?: Express
  collectProductReportWithAlerts: any
  describeError: any
  hub: any
  requireAdminScope: any
  requireOperatorRole: any
  requireScope: any
  sendRedactedJson: any
  shippedAsset: any
  stores: import('../../../agent-env-mcp-server/src/runtime.js').UnifiedStores
}

export function register(app: Express, deps: R569Deps): void {
  const {
    collectProductReportWithAlerts,
    describeError,
    hub,
    requireAdminScope,
    requireOperatorRole,
    requireScope,
    sendRedactedJson,
    shippedAsset,
    stores,
  } = deps

  app.get('/api/product/metrics', requireScope('traces:read'), requireAdminScope, async (req, res) => {
    // The console sends Accept-Language; the notes come back in that language.
    const lang = (req.header('accept-language') ?? '').toLowerCase().startsWith('en') ? 'en' : 'pl'
    try {
      const report = await collectProductReportWithAlerts(lang)
      sendRedactedJson(res, 200, report)
    } catch (error: any) {
      sendRedactedJson(res, 500, { error: describeError(error), code: 'PRODUCT_METRICS_UNAVAILABLE' })
    }
  })

  // The agent UX evaluation is a repo report written by scripts/agent-ux-eval.mts.
  // Read it on every request so the console shows the current numbers after a
  // rerun without rebuilding the bundle.
  app.get('/api/agent-ux/eval', requireScope('traces:read'), (_req, res) => {
    try {
      const file = shippedAsset('docs/proof-agent-ux/eval.json')
      const report = JSON.parse(readFileSync(file, 'utf8')) as unknown
      sendRedactedJson(res, 200, report)
    } catch (error: any) {
      sendRedactedJson(res, 500, { error: describeError(error), code: 'AGENT_UX_EVAL_UNAVAILABLE' })
    }
  })

  app.get('/api/optimization-journal', requireScope('traces:read'), async (req, res) => {
    try {
      const skillSlug = typeof req.query.skillSlug === 'string' && req.query.skillSlug.trim() ? req.query.skillSlug.trim() : undefined
      const rawLimit = typeof req.query.limit === 'string' ? Number.parseInt(req.query.limit, 10) : 50
      const limit = Number.isFinite(rawLimit) ? Math.min(Math.max(rawLimit, 1), 200) : 50
      const optimizations = await stores.optimizationJournal.list({ skillSlug, limit })
      sendRedactedJson(res, 200, { optimizations })
    } catch (error: any) {
      sendRedactedJson(res, 500, { error: describeError(error) })
    }
  })

  app.post('/api/optimization-journal/analyze', requireScope('admin'), requireOperatorRole, async (_req, res) => {
    try {
      const findings = await stores.optimizationJournal.analyzeTracesAndGenerateInsights(stores.traces)
      hub.publish('optimization_journal_updated', { action: 'analyzed', findingsCount: findings.length })
      sendRedactedJson(res, 200, { analyzedAt: new Date().toISOString(), totalFindings: findings.length, findings })
    } catch (error: any) {
      sendRedactedJson(res, 500, { error: describeError(error) })
    }
  })
}
