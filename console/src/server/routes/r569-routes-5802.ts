/* R569: route group moved out of server.ts; registered during app creation. */
import type { Express } from 'express'
import type { AuthenticatedCaller } from '../../../server.js'
import type { Request, Response, RequestHandler, NextFunction } from 'express'

export interface R569Deps {
  app?: Express
  artifactAccessFor: any
  describeError: any
  hub: any
  neutralizeDiscoveryValue: any
  recordConfigAudit: any
  requireAdminScope: any
  requireOperatorRole: any
  requireScope: any
  resetLazyToolCaches: any
  sendConsoleMcpError: any
  sendRedactedJson: any
  stores: import('../../../agent-env-mcp-server/src/runtime.js').UnifiedStores
  withInMemoryMcpClient: any
  z: typeof import('zod').z
}

export function register(app: Express, deps: R569Deps): void {
  const {
    artifactAccessFor,
    describeError,
    hub,
    neutralizeDiscoveryValue,
    recordConfigAudit,
    requireAdminScope,
    requireOperatorRole,
    requireScope,
    resetLazyToolCaches,
    sendConsoleMcpError,
    sendRedactedJson,
    stores,
    withInMemoryMcpClient,
    z,
  } = deps

  app.get('/api/mcp/resources', requireScope('traces:read'), async (req, res) => {
    try {
      const caller = (req as unknown as Request & { caller: AuthenticatedCaller }).caller
      const data = await withInMemoryMcpClient(async (client: any) => {
        const [resList, tmplList] = await Promise.all([
          client.listResources(),
          client.listResourceTemplates().catch(() => ({ resourceTemplates: [] })),
        ])
        return neutralizeDiscoveryValue({
          resources: resList.resources ?? [],
          resourceTemplates: tmplList.resourceTemplates ?? [],
        }, 'mcp/resources')
      }, caller, req)
      sendRedactedJson(res, 200, data)
    } catch (error: any) {
      sendRedactedJson(res, 500, { error: describeError(error) })
    }
  })

  app.post('/api/mcp/resources/read', requireScope('traces:read'), async (req, res) => {
    const schema = z.object({
      uri: z
        .string()
        .min(1)
        .max(500)
        .refine((val: any) => val.startsWith('agentenv://'), 'Obsługiwane są wyłącznie zasoby agentenv://'),
    })
    const parsed = schema.safeParse(req.body)
    if (!parsed.success) {
      sendRedactedJson(res, 400, { error: parsed.error.issues[0]?.message ?? 'Nieprawidłowy URI zasobu MCP.' })
      return
    }
    try {
      const caller = (req as unknown as Request & { caller: AuthenticatedCaller }).caller
      const result = await withInMemoryMcpClient((client: any) => client.readResource({ uri: parsed.data.uri }), caller, req)
      sendRedactedJson(res, 200, { uri: parsed.data.uri, contents: result.contents ?? [] })
    } catch (error: any) {
      sendConsoleMcpError(res, error, 404)
    }
  })

  app.get('/api/mcp/prompts', requireScope('traces:read'), async (req, res) => {
    try {
      const caller = (req as unknown as Request & { caller: AuthenticatedCaller }).caller
      const result = await withInMemoryMcpClient((client: any) => client.listPrompts(), caller, req)
      sendRedactedJson(res, 200, { prompts: neutralizeDiscoveryValue(result.prompts ?? [], 'mcp/prompts') })
    } catch (error: any) {
      sendRedactedJson(res, 500, { error: describeError(error) })
    }
  })

  app.post('/api/mcp/prompts/get', requireScope('traces:read'), async (req, res) => {
    const schema = z.object({
      name: z.string().min(1).max(120),
      arguments: z.record(z.string(), z.string()).optional(),
    })
    const parsed = schema.safeParse(req.body)
    if (!parsed.success) {
      sendRedactedJson(res, 400, { error: 'Podaj nazwę promptu MCP oraz opcjonalne argumenty tekstowe.' })
      return
    }
    try {
      const caller = (req as unknown as Request & { caller: AuthenticatedCaller }).caller
      const result = await withInMemoryMcpClient(
        (client: any) => client.getPrompt({ name: parsed.data.name, arguments: parsed.data.arguments }),
        caller,
        req,
      )
      sendRedactedJson(res, 200, {
        name: parsed.data.name,
        description: result.description ?? null,
        messages: result.messages ?? [],
      })
    } catch (error: any) {
      sendConsoleMcpError(res, error, 400)
    }
  })

  // --- Context Budget Guard (Auto Spill-to-Artifact, Loop Breaker & Read Cache) ---
  app.get('/api/mcp/guards', requireScope('traces:read'), requireAdminScope, async (_req, res) => {
    try {
      const status = await stores.contextGuard.getStatus()
      sendRedactedJson(res, 200, status)
    } catch (error: any) {
      sendRedactedJson(res, 500, { error: describeError(error) })
    }
  })

  app.patch('/api/mcp/guards/config', requireScope('admin'), requireOperatorRole, async (req, res) => {
    const schema = z.object({
      enabled: z.boolean().optional(),
      spillEnabled: z.boolean().optional(),
      maxInlineOutputChars: z.number().int().min(1_000).max(200_000).optional(),
      previewHeadChars: z.number().int().min(200).max(4_000).optional(),
      previewTailChars: z.number().int().min(100).max(2_000).optional(),
      loopBreakerEnabled: z.boolean().optional(),
      loopBreakerThreshold: z.number().int().min(2).max(10).optional(),
      readCacheEnabled: z.boolean().optional(),
      readCacheTtlMs: z.number().int().min(1_000).max(300_000).optional(),
    })
    const parsed = schema.safeParse(req.body ?? {})
    if (!parsed.success) {
      sendRedactedJson(res, 400, { error: parsed.error.issues[0]?.message ?? 'Nieprawidłowa konfiguracja Strażnika Kontekstu.' })
      return
    }
    try {
      const updated = await stores.contextGuard.updateConfig(parsed.data)
      await recordConfigAudit(req, {
        category: 'policy',
        action: 'update',
        target: 'mcp-guards.config',
        before: null,
        after: updated,
      })
      hub.publish('context_guard_updated', { action: 'config_updated' })
      sendRedactedJson(res, 200, { config: updated })
    } catch (error: any) {
      sendRedactedJson(res, 500, { error: describeError(error) })
    }
  })

  app.post('/api/mcp/guards/reset', requireScope('admin'), requireOperatorRole, async (req, res) => {
    const schema = z.object({
      sessionId: z.string().min(1).max(120).optional(),
    })
    const parsed = schema.safeParse(req.body ?? {})
    if (!parsed.success) {
      sendRedactedJson(res, 400, { error: 'Nieprawidłowy identyfikator sesji.' })
      return
    }
    stores.contextGuard.resetSession(parsed.data.sessionId)
    if (!parsed.data.sessionId) resetLazyToolCaches(stores)
    hub.publish('context_guard_updated', { action: 'reset', sessionId: parsed.data.sessionId ?? null })
    const status = await stores.contextGuard.getStatus()
    sendRedactedJson(res, 200, status)
  })

  app.get('/api/artifacts', requireScope('traces:read'), async (req, res) => {
    try {
      const sessionId = typeof req.query.sessionId === 'string' && req.query.sessionId.trim() ? req.query.sessionId.trim() : undefined
      const tool = typeof req.query.tool === 'string' && req.query.tool.trim() ? req.query.tool.trim() : undefined
      const rawLimit = typeof req.query.limit === 'string' ? Number.parseInt(req.query.limit, 10) : 50
      const limit = Number.isFinite(rawLimit) ? Math.min(Math.max(rawLimit, 1), 200) : 50
      const access = artifactAccessFor(req)
      const [artifacts, stats] = await Promise.all([
        stores.artifacts.list({ sessionId, tool, limit, access }),
        stores.artifacts.stats(access),
      ])
      sendRedactedJson(res, 200, { artifacts, stats })
    } catch (error: any) {
      sendRedactedJson(res, 500, { error: describeError(error) })
    }
  })

  app.get('/api/artifacts/:id', requireScope('traces:read'), async (req, res) => {
    try {
      const offsetLine = typeof req.query.offsetLine === 'string' ? Number.parseInt(req.query.offsetLine, 10) : 1
      const limitLines = typeof req.query.limitLines === 'string' ? Number.parseInt(req.query.limitLines, 10) : 120
      const maxChars = typeof req.query.maxChars === 'string' ? Number.parseInt(req.query.maxChars, 10) : 16_000
      const slice = await stores.artifacts.readLines(req.params.id!, {
        offsetLine: Number.isFinite(offsetLine) ? offsetLine : 1,
        limitLines: Number.isFinite(limitLines) ? limitLines : 120,
        maxChars: Number.isFinite(maxChars) ? maxChars : 16_000,
        access: artifactAccessFor(req),
      })
      if (!slice) {
        sendRedactedJson(res, 404, { error: 'Nie znaleziono artefaktu.' })
        return
      }
      sendRedactedJson(res, 200, slice)
    } catch (error: any) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })

  app.post('/api/artifacts/:id/grep', requireScope('traces:read'), async (req, res) => {
    const schema = z.object({
      pattern: z.string().min(1).max(200),
      regex: z.boolean().optional().default(false),
      ignoreCase: z.boolean().optional().default(true),
      contextLines: z.number().int().min(0).max(5).optional().default(1),
      maxMatches: z.number().int().min(1).max(100).optional().default(40),
    })
    const parsed = schema.safeParse(req.body ?? {})
    if (!parsed.success) {
      sendRedactedJson(res, 400, { error: parsed.error.issues[0]?.message ?? 'Podaj wzorzec wyszukiwania (1–200 znaków).' })
      return
    }
    try {
      const result = await stores.artifacts.grep(req.params.id!, { ...parsed.data, access: artifactAccessFor(req) })
      if (!result) {
        sendRedactedJson(res, 404, { error: 'Nie znaleziono artefaktu.' })
        return
      }
      sendRedactedJson(res, 200, result)
    } catch (error: any) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })

  app.delete('/api/artifacts/:id', requireScope('admin'), requireOperatorRole, async (req, res) => {
    try {
      const removed = await stores.artifacts.remove(req.params.id!)
      if (removed) hub.publish('context_guard_updated', { action: 'artifact_deleted', artifactId: req.params.id })
      sendRedactedJson(res, removed ? 200 : 404, { removed })
    } catch (error: any) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })
}
