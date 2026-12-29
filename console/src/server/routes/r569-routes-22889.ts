/* R569: route group moved out of server.ts; registered during app creation. */
import type { Express } from 'express'
import type { AuthenticatedCaller } from '../../../server.js'
import type { Request, Response, RequestHandler, NextFunction } from 'express'

export interface R569Deps {
  app?: Express
  describeError: any
  hub: any
  requireAdminScope: any
  requireOperatorRole: any
  requireScope: any
  runCronJobNow: any
  sendRedactedJson: any
  stores: import('../../../agent-env-mcp-server/src/runtime.js').UnifiedStores
  z: typeof import('zod').z
}

export function register(app: Express, deps: R569Deps): void {
  const {
    describeError,
    hub,
    requireAdminScope,
    requireOperatorRole,
    requireScope,
    runCronJobNow,
    sendRedactedJson,
    stores,
    z,
  } = deps

  app.get('/api/automations', requireScope('traces:read'), requireAdminScope, async (_req, res) => {
    const all = await stores.automations.listAll()
    sendRedactedJson(res, 200, {
      ...all,
      webhooks: all.webhooks.map(({ secretHash: _omit, ...pub }: any) => pub),
    })
  })

  app.post('/api/automations/cron', requireScope('admin'), requireOperatorRole, async (req, res) => {
    const schema = z.object({
      name: z.string().min(1).max(100),
      intervalMinutes: z.number().int().min(1).max(10_080).default(60),
      cronExpr: z.string().max(60).optional().nullable(),
      actionType: z.enum(['agent_run', 'mcp_tool']).default('mcp_tool'),
      prompt: z.string().max(4000).optional().nullable(),
      toolName: z.string().max(120).optional().nullable(),
      toolArgs: z.record(z.string(), z.unknown()).default({}),
      allowedToolGroups: z.array(z.string()).optional(),
      enabled: z.boolean().default(true),
    })
    const parsed = schema.safeParse(req.body)
    if (!parsed.success) {
      sendRedactedJson(res, 400, { error: parsed.error.issues[0]?.message ?? 'Nieprawidłowe dane zadania cron.' })
      return
    }
    try {
      const caller = (req as unknown as Request & { caller: AuthenticatedCaller }).caller
      const job = await stores.automations.createCronJob({ ...parsed.data, author: caller.label })
      hub.publish('automation_triggered', { action: 'cron_created', sourceId: job.id })
      sendRedactedJson(res, 201, { job })
    } catch (error: any) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })

  app.patch('/api/automations/cron/:id', requireScope('admin'), requireOperatorRole, async (req, res) => {
    const schema = z.object({ enabled: z.boolean() })
    const parsed = schema.safeParse(req.body)
    if (!parsed.success) {
      sendRedactedJson(res, 400, { error: 'Podaj wartość boolean "enabled".' })
      return
    }
    try {
      const job = await stores.automations.toggleCronJob(req.params.id!, parsed.data.enabled)
      hub.publish('automation_triggered', { action: 'cron_toggled', sourceId: job.id })
      sendRedactedJson(res, 200, { job })
    } catch (error: any) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })

  app.post('/api/automations/cron/:id/run', requireScope('admin'), requireOperatorRole, async (req, res) => {
    const job = await stores.automations.getCronJob(req.params.id!)
    if (!job) {
      sendRedactedJson(res, 404, { error: 'Nie znaleziono zadania cron.' })
      return
    }
    const result = await runCronJobNow(job)
    sendRedactedJson(res, 200, result)
  })

  app.delete('/api/automations/cron/:id', requireScope('admin'), requireOperatorRole, async (req, res) => {
    try {
      const outcome = await stores.automations.deleteCronJob(req.params.id!)
      hub.publish('automation_triggered', { action: 'cron_deleted', sourceId: outcome.id })
      sendRedactedJson(res, 200, outcome)
    } catch (error: any) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })

  app.post('/api/automations/webhooks', requireScope('admin'), requireOperatorRole, async (req, res) => {
    const schema = z.object({
      name: z.string().min(1).max(100),
      slug: z.string().min(2).max(49),
      actionType: z.enum(['agent_run', 'mcp_tool']).default('mcp_tool'),
      promptTemplate: z.string().max(4000).optional().nullable(),
      toolName: z.string().max(120).optional().nullable(),
      toolArgs: z.record(z.string(), z.unknown()).default({}),
      allowedToolGroups: z.array(z.string()).optional(),
    })
    const parsed = schema.safeParse(req.body)
    if (!parsed.success) {
      sendRedactedJson(res, 400, { error: parsed.error.issues[0]?.message ?? 'Nieprawidłowe dane webhooka.' })
      return
    }
    try {
      const caller = (req as unknown as Request & { caller: AuthenticatedCaller }).caller
      const created = await stores.automations.createWebhook({ ...parsed.data, author: caller.label })
      hub.publish('automation_triggered', { action: 'webhook_created', sourceId: created.webhook.id })
      const { secretHash: _omit, ...publicWebhook } = created.webhook
      res.status(201).setHeader('Cache-Control', 'no-store').json({
        webhook: publicWebhook,
        endpointPath: `/api/hooks/${created.webhook.slug}`,
        oneTimeSecret: created.secret,
      })
    } catch (error: any) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })

  app.delete('/api/automations/webhooks/:id', requireScope('admin'), requireOperatorRole, async (req, res) => {
    try {
      const outcome = await stores.automations.deleteWebhook(req.params.id!)
      hub.publish('automation_triggered', { action: 'webhook_deleted', sourceId: outcome.id })
      sendRedactedJson(res, 200, outcome)
    } catch (error: any) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })
}
