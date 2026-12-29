/* R569: route group moved out of server.ts; registered during app creation. */
import type { Express } from 'express'
import type { AuthenticatedCaller } from '../../../server.js'
import type { Request, Response, RequestHandler, NextFunction } from 'express'

export interface R569Deps {
  app?: Express
  describeError: any
  loadModelBenchmarkModule: any
  modelBenchmarkStore: any
  requireAnyScope: any
  requireOperatorRole: any
  requireScope: any
  sendRedactedJson: any
  z: typeof import('zod').z
}

export function register(app: Express, deps: R569Deps): void {
  const {
    describeError,
    loadModelBenchmarkModule,
    modelBenchmarkStore,
    requireAnyScope,
    requireOperatorRole,
    requireScope,
    sendRedactedJson,
    z,
  } = deps

  app.get('/api/benchmarks/models', requireAnyScope(['skills:read', 'memory:read']), async (req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    const month = typeof req.query.month === 'string' ? req.query.month.trim() : null
    const suiteId = typeof req.query.suiteId === 'string' ? req.query.suiteId.trim() : null
    const minTasksRaw = typeof req.query.minTasks === 'string' ? Number(req.query.minTasks) : 1
    const minTasks = Number.isFinite(minTasksRaw) ? Math.max(1, Math.round(minTasksRaw)) : 1
    const report = await modelBenchmarkStore.buildLeaderboard({ month, suiteId, minTasks })
    if (req.query.format === 'markdown') {
      res.setHeader('Content-Type', 'text/markdown; charset=utf-8')
      const { renderLeaderboardMarkdown } = await loadModelBenchmarkModule()
      res.status(200).send(renderLeaderboardMarkdown(report))
      return
    }
    sendRedactedJson(res, 200, { ok: true, report })
  })

  app.post('/api/benchmarks/models/runs', requireScope('admin'), requireOperatorRole, async (req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    const schema = z.object({
      month: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/),
      suiteId: z.string().min(1).max(120),
      suiteDigestSha256: z.string().regex(/^[a-f0-9]{16,64}$/i),
      modelId: z.string().min(1).max(120),
      provider: z.string().min(1).max(80),
      taskCount: z.number().int().min(1).max(100_000),
      passedCount: z.number().int().min(0).max(100_000),
      medianLatencyMs: z.number().finite().min(0).max(3_600_000),
      p95LatencyMs: z.number().finite().min(0).max(3_600_000),
      totalInputTokens: z.number().finite().min(0),
      totalOutputTokens: z.number().finite().min(0),
      totalCostUsd: z.number().finite().min(0),
      notes: z.string().max(1000).nullable().optional(),
    })
    const parsed = schema.safeParse(req.body ?? {})
    if (!parsed.success) {
      sendRedactedJson(res, 400, { ok: false, error: 'invalid-model-benchmark-run' })
      return
    }
    try {
      const caller = (req as unknown as Request & { caller?: AuthenticatedCaller }).caller
      const run = await modelBenchmarkStore.recordRun({
        ...parsed.data,
        recordedBy: caller?.label ?? 'operator',
      })
      sendRedactedJson(res, 201, { ok: true, run })
    } catch (error: any) {
      sendRedactedJson(res, 400, { ok: false, error: describeError(error) })
    }
  })
}
