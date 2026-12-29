/* R569: route group moved out of server.ts; registered during app creation. */
import type { Express } from 'express'
import type { Request, Response, RequestHandler, NextFunction } from 'express'

export interface R569Deps {
  app?: Express
  INSTINCT_ACTION_MAX: any
  INSTINCT_ID_PATTERN: any
  INSTINCT_PROJECT_PATTERN: any
  INSTINCT_SOURCES: any
  INSTINCT_TRIGGER_MAX: any
  describeError: any
  instinctOptIn: any
  instinctOwner: any
  instinctProjectSchema: any
  requireOperatorRole: any
  requireScope: any
  sendRedactedJson: any
  stores: import('../../../agent-env-mcp-server/src/runtime.js').UnifiedStores
  z: typeof import('zod').z
}

export function register(app: Express, deps: R569Deps): void {
  const {
    INSTINCT_ACTION_MAX,
    INSTINCT_ID_PATTERN,
    INSTINCT_PROJECT_PATTERN,
    INSTINCT_SOURCES,
    INSTINCT_TRIGGER_MAX,
    describeError,
    instinctOptIn,
    instinctOwner,
    instinctProjectSchema,
    requireOperatorRole,
    requireScope,
    sendRedactedJson,
    stores,
    z,
  } = deps

  app.get('/api/instincts', requireScope('memory:read'), async (req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    const rawProject = typeof req.query.projectId === 'string' ? req.query.projectId.trim() : ''
    if (rawProject && !INSTINCT_PROJECT_PATTERN.test(rawProject)) {
      sendRedactedJson(res, 400, { error: 'Invalid project id.' })
      return
    }
    const owner = instinctOwner(req)
    const master = instinctOptIn()
    if (!rawProject) {
      sendRedactedJson(res, 200, {
        ok: true,
        enabled: master,
        hooksEnabled: stores.config.instinctHooksEnabled === true,
        instincts: stores.instincts.listAll(owner),
        limits: { maxPerProject: 20, maxGlobal: 100 },
      })
      return
    }
    const review = stores.instincts.review(owner, rawProject)
    sendRedactedJson(res, 200, {
      ok: true,
      enabled: master,
      projectEnabled: master && review.projectEnabled,
      hooksEnabled: stores.config.instinctHooksEnabled === true,
      instincts: review.instincts,
      limits: review.limits,
    })
  })
  app.post('/api/instincts', requireScope('memory:write'), async (req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    const schema = z.object({
      projectId: instinctProjectSchema,
      id: z.string().regex(INSTINCT_ID_PATTERN).optional(),
      trigger: z.string().trim().min(1).max(INSTINCT_TRIGGER_MAX),
      action: z.string().trim().min(1).max(INSTINCT_ACTION_MAX),
      source: z.enum(INSTINCT_SOURCES).optional(),
      evidence: z
        .object({
          successes: z.number().int().min(0).max(1_000_000),
          failures: z.number().int().min(0).max(1_000_000),
        })
        .optional(),
    })
    const parsed = schema.safeParse(req.body)
    if (!parsed.success) {
      sendRedactedJson(res, 400, { error: parsed.error.issues[0]?.message ?? 'Invalid instinct.' })
      return
    }
    if (!instinctOptIn()) {
      sendRedactedJson(res, 403, { error: 'Instincts are disabled. Set AGENT_ENV_INSTINCTS_ENABLED=1 first.' })
      return
    }
    try {
      const owner = instinctOwner(req)
      if (!stores.instincts.isProjectEnabled(owner, parsed.data.projectId)) {
        sendRedactedJson(res, 403, { error: 'Project opt-in is off. Enable the project with explicit user consent first.' })
        return
      }
      const extraSecrets = await stores.secrets.rawValues().catch(() => [] as string[])
      const result = await stores.instincts.save(owner, parsed.data, extraSecrets)
      sendRedactedJson(res, 201, { ok: true, ...result })
    } catch (error: any) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })
  app.post('/api/instincts/toggle', requireScope('admin'), requireOperatorRole, async (req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    const schema = z.object({ projectId: instinctProjectSchema, enabled: z.boolean() })
    const parsed = schema.safeParse(req.body)
    if (!parsed.success) {
      sendRedactedJson(res, 400, { error: parsed.error.issues[0]?.message ?? 'Invalid project opt-in.' })
      return
    }
    if (!instinctOptIn()) {
      sendRedactedJson(res, 403, { error: 'Instincts are disabled. Set AGENT_ENV_INSTINCTS_ENABLED=1 first.' })
      return
    }
    try {
      const result = await stores.instincts.setProjectEnabled(instinctOwner(req), parsed.data.projectId, parsed.data.enabled)
      sendRedactedJson(res, 200, { ok: true, ...result, hooksEnabled: stores.config.instinctHooksEnabled === true })
    } catch (error: any) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })
  app.post('/api/instincts/review', requireScope('memory:read'), async (req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    const schema = z.object({
      projectId: instinctProjectSchema,
      id: z.string().regex(INSTINCT_ID_PATTERN).optional(),
    })
    const parsed = schema.safeParse(req.body)
    if (!parsed.success) {
      sendRedactedJson(res, 400, { error: parsed.error.issues[0]?.message ?? 'Invalid review request.' })
      return
    }
    try {
      const owner = instinctOwner(req)
      const master = instinctOptIn()
      const review = stores.instincts.review(owner, parsed.data.projectId, parsed.data.id)
      sendRedactedJson(res, 200, {
        ok: true,
        ...review,
        enabled: master,
        projectEnabled: master && review.projectEnabled,
        hooksEnabled: stores.config.instinctHooksEnabled === true,
      })
    } catch (error: any) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })
  app.delete('/api/instincts/:id', requireScope('memory:write'), async (req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    const projectId = typeof req.query.projectId === 'string' ? req.query.projectId.trim() : ''
    if (!INSTINCT_PROJECT_PATTERN.test(projectId) || !INSTINCT_ID_PATTERN.test(req.params.id ?? '')) {
      sendRedactedJson(res, 400, { error: 'Invalid project or instinct id.' })
      return
    }
    try {
      const removed = await stores.instincts.delete(instinctOwner(req), projectId, req.params.id!)
      if (!removed) {
        sendRedactedJson(res, 404, { ok: false, removed: false, id: req.params.id })
        return
      }
      sendRedactedJson(res, 200, { ok: true, removed: true, id: req.params.id })
    } catch (error: any) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })
}
