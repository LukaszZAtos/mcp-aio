/* R569: route group moved out of server.ts; registered during app creation. */
import type { Express } from 'express'
import type { Request, Response, RequestHandler, NextFunction } from 'express'

export interface R569Deps {
  app?: Express
  describeError: any
  fleetCoordinatorStore: any
  requireAdminScope: any
  requireOperatorRole: any
  requireScope: any
  sendRedactedJson: any
  z: typeof import('zod').z
}

export function register(app: Express, deps: R569Deps): void {
  const {
    describeError,
    fleetCoordinatorStore,
    requireAdminScope,
    requireOperatorRole,
    requireScope,
    sendRedactedJson,
    z,
  } = deps

  app.get('/api/fleet/coordinator', requireScope('traces:read'), requireAdminScope, async (_req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    sendRedactedJson(res, 200, { ok: true, ...(await fleetCoordinatorStore.snapshot()) })
  })

  app.post('/api/fleet/coordinator/machines', requireScope('admin'), requireOperatorRole, async (req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    const schema = z.object({
      machineId: z.string().min(1).max(80),
      hostname: z.string().min(1).max(160),
      capabilities: z.array(z.string().min(1).max(60)).max(32).optional(),
      maxConcurrent: z.number().int().min(1).max(64).optional(),
      heartbeatTimeoutMs: z.number().int().min(1000).max(600_000).optional(),
    })
    const parsed = schema.safeParse(req.body ?? {})
    if (!parsed.success) {
      sendRedactedJson(res, 400, { ok: false, error: 'invalid-fleet-machine-request' })
      return
    }
    const machine = await fleetCoordinatorStore.registerMachine(parsed.data)
    sendRedactedJson(res, 201, { ok: true, machine })
  })

  app.post('/api/fleet/coordinator/machines/:machineId/heartbeat', requireScope('admin'), requireOperatorRole, async (req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    const schema = z.object({
      load: z.number().finite().min(0).max(1000).nullable().optional(),
    })
    const parsed = schema.safeParse(req.body ?? {})
    if (!parsed.success) {
      sendRedactedJson(res, 400, { ok: false, error: 'invalid-fleet-heartbeat-request' })
      return
    }
    const machine = await fleetCoordinatorStore.heartbeat({
      machineId: req.params.machineId!,
      load: parsed.data.load,
    })
    if (!machine) {
      sendRedactedJson(res, 404, { ok: false, error: 'fleet-machine-not-found' })
      return
    }
    sendRedactedJson(res, 200, { ok: true, machine })
  })

  app.post('/api/fleet/coordinator/tasks', requireScope('admin'), requireOperatorRole, async (req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    const schema = z.object({
      id: z.string().min(1).max(80).optional(),
      title: z.string().min(1).max(200),
      paths: z.array(z.string().min(1).max(240)).min(1).max(50),
      requiredCapabilities: z.array(z.string().min(1).max(60)).max(16).optional(),
      priority: z.number().int().min(-100).max(100).optional(),
      maxAttempts: z.number().int().min(1).max(20).optional(),
    })
    const parsed = schema.safeParse(req.body ?? {})
    if (!parsed.success) {
      sendRedactedJson(res, 400, { ok: false, error: 'invalid-fleet-task-request' })
      return
    }
    try {
      const task = await fleetCoordinatorStore.enqueueTask(parsed.data)
      sendRedactedJson(res, 201, { ok: true, task })
    } catch (error: any) {
      sendRedactedJson(res, 400, { ok: false, error: describeError(error) })
    }
  })

  app.post('/api/fleet/coordinator/tasks/claim', requireScope('admin'), requireOperatorRole, async (req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    const schema = z.object({
      machineId: z.string().min(1).max(80),
      leaseTtlMs: z.number().int().min(5000).max(3_600_000).optional(),
    })
    const parsed = schema.safeParse(req.body ?? {})
    if (!parsed.success) {
      sendRedactedJson(res, 400, { ok: false, error: 'invalid-fleet-claim-request' })
      return
    }
    const result = await fleetCoordinatorStore.claimNextTask(parsed.data)
    sendRedactedJson(res, result.statusCode, result)
  })

  app.post('/api/fleet/coordinator/tasks/:taskId/complete', requireScope('admin'), requireOperatorRole, async (req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    const schema = z.object({
      machineId: z.string().min(1).max(80),
      status: z.enum(['completed', 'failed']),
      summary: z.string().max(1000).optional(),
    })
    const parsed = schema.safeParse(req.body ?? {})
    if (!parsed.success) {
      sendRedactedJson(res, 400, { ok: false, error: 'invalid-fleet-complete-request' })
      return
    }
    const result = await fleetCoordinatorStore.completeTask({
      taskId: req.params.taskId!,
      ...parsed.data,
    })
    sendRedactedJson(res, result.statusCode, result)
  })
}
