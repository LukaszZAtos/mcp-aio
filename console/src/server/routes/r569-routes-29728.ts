/* R569: route group moved out of server.ts; registered during app creation. */
import type { Express } from 'express'
import type { Request, Response, RequestHandler, NextFunction } from 'express'

export interface R569Deps {
  app?: Express
  requireAdminScope: any
  requireScope: any
  sendRedactedJson: any
  stores: import('../../../agent-env-mcp-server/src/runtime.js').UnifiedStores
  valueReportOutcomes: any
}

export function register(app: Express, deps: R569Deps): void {
  const {
    requireAdminScope,
    requireScope,
    sendRedactedJson,
    stores,
    valueReportOutcomes,
  } = deps

  app.get('/api/operator/value-report', requireScope('traces:read'), requireAdminScope, async (req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    const { buildPeriodValueReport } = await import('../route-helpers-r566.js')
    const parsedDays = typeof req.query.days === 'string' ? Number.parseInt(req.query.days, 10) : 7
    const days = Number.isFinite(parsedDays) ? Math.max(1, Math.min(parsedDays, 90)) : 7
    const [traces, outcomesData, tokensWithBudgets] = await Promise.all([
      stores.traces.read({ limit: 5000 }),
      valueReportOutcomes.all(),
      stores.tokens.listWithBudgets(),
    ])
    sendRedactedJson(
      res,
      200,
      {
        ok: true,
        ...buildPeriodValueReport({
          days,
          traces,
          outcomes: outcomesData.records,
          tokensWithBudgets,
        }),
      },
    )
  })

  app.get('/api/operator/agent-panel', requireScope('traces:read'), requireAdminScope, async (req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    const { buildAgentPanelReport } = await import('../route-helpers-r566.js')
    const parsedDays = typeof req.query.days === 'string' ? Number.parseInt(req.query.days, 10) : 7
    const days = Number.isFinite(parsedDays) ? Math.max(1, Math.min(parsedDays, 90)) : 7
    const [traces, outcomesData, tokensWithBudgets] = await Promise.all([
      stores.traces.read({ limit: 5000 }),
      valueReportOutcomes.all(),
      stores.tokens.listWithBudgets(),
    ])
    sendRedactedJson(
      res,
      200,
      {
        ok: true,
        ...buildAgentPanelReport({
          days,
          traces,
          outcomes: outcomesData.records,
          tokensWithBudgets,
        }),
      },
    )
  })
}
