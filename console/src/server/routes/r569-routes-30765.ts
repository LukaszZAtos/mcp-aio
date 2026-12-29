/* R569: route group moved out of server.ts; registered during app creation. */
import type { Express } from 'express'
import type { Request, Response, RequestHandler, NextFunction } from 'express'

export interface R569Deps {
  app?: Express
  describeError: any
  requireScope: any
  resumableRunStore: any
  sendRedactedJson: any
  z: typeof import('zod').z
}

export function register(app: Express, deps: R569Deps): void {
  const {
    describeError,
    requireScope,
    resumableRunStore,
    sendRedactedJson,
    z,
  } = deps

  app.get('/api/runs/resumable', requireScope('memory:read'), async (req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    const parsedLimit = typeof req.query.limit === 'string' ? Number.parseInt(req.query.limit, 10) : 50
    const limit = Number.isFinite(parsedLimit) ? Math.max(1, Math.min(parsedLimit, 200)) : 50
    const runs = await resumableRunStore.list(limit)
    sendRedactedJson(res, 200, { ok: true, count: runs.length, runs })
  })

  app.post('/api/runs/resumable', requireScope('memory:write'), async (req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    const schema = z.object({
      title: z.string().min(1).max(160),
      projectId: z.string().max(80).optional().nullable(),
      costBudgetMicroUsd: z.number().int().min(0).optional().nullable(),
      steps: z
        .array(
          z.object({
            id: z.string().min(1).max(60),
            title: z.string().min(1).max(160),
            domain: z.enum(['repo', 'test', 'file', 'browser', 'service']),
            required: z.boolean().optional(),
          }),
        )
        .min(1)
        .max(30),
    })
    const parsed = schema.safeParse(req.body)
    if (!parsed.success) {
      sendRedactedJson(res, 400, { ok: false, error: 'invalid-resumable-run-request' })
      return
    }
    try {
      const run = await resumableRunStore.create(parsed.data)
      sendRedactedJson(res, 201, { ok: true, run })
    } catch (error: any) {
      sendRedactedJson(res, 400, { ok: false, error: describeError(error) })
    }
  })

  app.post('/api/runs/resumable/:runId/checkpoint', requireScope('memory:write'), async (req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    const schema = z.object({
      stepId: z.string().min(1).max(60),
      status: z.enum(['not_run', 'running', 'passed', 'failed', 'skipped']),
      evidence: z.string().max(500).optional().nullable(),
      costDeltaMicroUsd: z.number().int().min(0).optional(),
      attemptKey: z.string().max(120).optional().nullable(),
    })
    const parsed = schema.safeParse(req.body)
    if (!parsed.success) {
      sendRedactedJson(res, 400, { ok: false, error: 'invalid-checkpoint-request' })
      return
    }
    try {
      const result = await resumableRunStore.checkpointStep({
        runId: req.params.runId!,
        ...parsed.data,
      })
      if (!result) {
        sendRedactedJson(res, 404, { ok: false, error: 'resumable-run-not-found' })
        return
      }
      sendRedactedJson(res, 200, { ok: true, ...result })
    } catch (error: any) {
      sendRedactedJson(res, 404, { ok: false, error: describeError(error) })
    }
  })

  app.get('/api/runs/resumable/:runId/resume', requireScope('memory:read'), async (req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    const plan = await resumableRunStore.getResumePlan(req.params.runId!)
    if (!plan) {
      sendRedactedJson(res, 404, { ok: false, error: 'resumable-run-not-found' })
      return
    }
    sendRedactedJson(res, 200, { ok: true, ...plan })
  })
}
