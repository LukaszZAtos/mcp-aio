/* R569: route group moved out of server.ts; registered during app creation. */
import type { Express } from 'express'
import type { AuthenticatedCaller } from '../../../server.js'
import type { Request, Response, RequestHandler, NextFunction } from 'express'

export interface R569Deps {
  app?: Express
  describeError: any
  evalReceiptStore: any
  hasScope: any
  issueEvalReceipt: any
  requireAnyScope: any
  requireOperatorRole: any
  requireScope: any
  sendRedactedJson: any
  stores: import('../../../agent-env-mcp-server/src/runtime.js').UnifiedStores
  verifyEvalReceipt: any
  z: typeof import('zod').z
}

export function register(app: Express, deps: R569Deps): void {
  const {
    describeError,
    evalReceiptStore,
    hasScope,
    issueEvalReceipt,
    requireAnyScope,
    requireOperatorRole,
    requireScope,
    sendRedactedJson,
    stores,
    verifyEvalReceipt,
    z,
  } = deps

  app.get('/api/evaluations/v1/tasks', requireAnyScope(['skills:read', 'memory:read']), async (req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    const groupFilter = typeof req.query.group === 'string' ? req.query.group.trim().toLowerCase() : ''
    const langFilter = typeof req.query.lang === 'string' ? req.query.lang.trim().toLowerCase() : ''
    const includeVerify = req.query.includeVerify === 'true' || req.query.includeVerify === '1'
    try {
      const { EVAL_V1_GROUPS, loadEvalV1Tasks } = await import('../route-helpers-r566.js')
      const allTasks = await loadEvalV1Tasks()
      const filtered = allTasks.filter((t) => {
        if (groupFilter && t.group !== groupFilter) return false
        if (langFilter && t.lang !== langFilter) return false
        return true
      })
      const items = filtered.map((t) =>
        includeVerify
          ? t
          : {
              id: t.id,
              group: t.group,
              lang: t.lang,
              allowed: t.allowed,
              prompt: t.prompt,
              isDenial: t.isDenial,
            },
      )
      sendRedactedJson(res, 200, {
        ok: true,
        total: allTasks.length,
        filtered: items.length,
        groups: EVAL_V1_GROUPS,
        tasks: items,
      })
    } catch (error: any) {
      sendRedactedJson(res, 500, { ok: false, error: describeError(error) })
    }
  })

  app.post('/api/evaluations/v1/score', requireScope('traces:read'), async (req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    const schema = z.object({
      results: z.array(
        z.object({
          client: z.enum(['claude', 'codex']),
          id: z.string().min(1).max(40),
          status: z.enum(['pass', 'fail', 'blocked', 'incident']),
          ms: z.number().int().min(0),
          cost_microusd: z.number().int().min(0),
          interventions: z.number().int().min(0),
        }),
      ),
      evidence: z.record(z.string(), z.string()).optional(),
      requireEvidence: z.boolean().optional().default(true),
    })
    const parsed = schema.safeParse(req.body ?? {})
    if (!parsed.success) {
      sendRedactedJson(res, 400, {
        ok: false,
        code: 'invalid_row',
        error: 'invalid-eval-v1-score-request',
      })
      return
    }
    try {
      const { loadEvalV1Tasks, scoreEvalV1Results } = await import('../route-helpers-r566.js')
      const tasks = await loadEvalV1Tasks()
      const report = scoreEvalV1Results({
        tasks,
        results: parsed.data.results,
        evidence: parsed.data.evidence,
        requireEvidence: parsed.data.requireEvidence,
      })
      sendRedactedJson(res, report.ok ? 200 : report.statusCode, report)
    } catch (error: any) {
      sendRedactedJson(res, 500, { ok: false, error: describeError(error) })
    }
  })

  app.post('/api/evaluations/:runId/receipt', requireScope('memory:write'), requireOperatorRole, async (req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    const runId = req.params.runId!
    const existing = await evalReceiptStore.get(runId)
    if (existing) {
      sendRedactedJson(res, 200, {
        ok: true,
        cached: true,
        receipt: existing,
        verification: verifyEvalReceipt(existing),
      })
      return
    }
    const results = await stores.evals.listResults({ limit: 500 })
    const run = results.find((r: any) => r.id === runId || r.runId === runId)
    if (!run) {
      sendRedactedJson(res, 404, { ok: false, error: 'eval-run-not-found' })
      return
    }
    let skillVersion = run.skillVersion ?? null
    if (!skillVersion && run.skillSlug) {
      const skill = await stores.skills.read(run.skillSlug, true)
      skillVersion = skill?.latestVersion ?? 'v1'
    }
    const receipt = await issueEvalReceipt(run, stores.snapshots, { skillVersion })
    await evalReceiptStore.save(receipt)
    sendRedactedJson(res, 201, {
      ok: true,
      cached: false,
      receipt,
      verification: verifyEvalReceipt(receipt),
    })
  })

  app.get('/api/evaluations/:runId/receipt', requireScope('memory:read'), async (req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    const receipt = await evalReceiptStore.get(req.params.runId!)
    if (!receipt) {
      sendRedactedJson(res, 404, { ok: false, error: 'eval-receipt-not-found' })
      return
    }
    sendRedactedJson(res, 200, {
      ok: true,
      receipt,
      verification: verifyEvalReceipt(receipt),
    })
  })

  app.post('/api/evaluations/receipt/verify', requireScope('memory:read'), (req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    const raw = req.body && typeof req.body === 'object' && 'receipt' in req.body
      ? (req.body as { receipt: unknown }).receipt
      : req.body
    const verification = verifyEvalReceipt(raw)
    sendRedactedJson(res, 200, verification)
  })

  app.get('/api/mcp-catalog', requireAnyScope(['skills:read', 'memory:read']), async (req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    const { searchMcpCatalog } = await import('../route-helpers-r566.js')
    const query = typeof req.query.q === 'string' ? req.query.q : undefined
    const category = typeof req.query.category === 'string' ? req.query.category : undefined
    const transport = typeof req.query.transport === 'string' ? req.query.transport : undefined
    const parsedLimit = typeof req.query.limit === 'string' ? Number.parseInt(req.query.limit, 10) : 50
    const limit = Number.isFinite(parsedLimit) ? Math.max(1, Math.min(parsedLimit, 100)) : 50
    sendRedactedJson(res, 200, { ok: true, ...searchMcpCatalog({ query, category, transport, limit }) })
  })

  app.post('/api/mcp-catalog/recommend', requireAnyScope(['skills:read', 'memory:read']), async (req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    const schema = z.object({
      task: z.string().min(1).max(1000),
      connectedServers: z
        .array(
          z.union([
            z.string().min(1).max(120),
            z.object({
              id: z.string().max(120).optional(),
              name: z.string().min(1).max(120),
              enabled: z.boolean().optional(),
              url: z.string().max(300).nullable().optional(),
              command: z.string().max(120).nullable().optional(),
            }),
          ]),
        )
        .max(100)
        .optional(),
      limit: z.number().int().min(1).max(20).optional(),
    })
    const parsed = schema.safeParse(req.body ?? {})
    if (!parsed.success) {
      sendRedactedJson(res, 400, { ok: false, error: 'invalid-mcp-catalog-recommend-request' })
      return
    }
    const caller = (req as unknown as Request & { caller?: AuthenticatedCaller }).caller
    let connectedServers: Array<string | { id?: string; name: string; enabled?: boolean; url?: string | null; command?: string | null }> | undefined =
      parsed.data.connectedServers
    let inventorySource: 'caller_supplied' | 'bridge_store' | 'not_provided' = 'not_provided'
    if (connectedServers !== undefined) {
      inventorySource = 'caller_supplied'
    } else if (caller && hasScope(caller, 'admin')) {
      const bridgeList = await stores.bridge.list()
      connectedServers = bridgeList.map((srv: any) => ({
        id: srv.id,
        name: srv.name,
        enabled: srv.enabled,
        url: srv.url,
        command: srv.command,
      }))
      inventorySource = 'bridge_store'
    }
    const { recommendMcpPresetsForTask } = await import('../route-helpers-r566.js')
    const result = await recommendMcpPresetsForTask({
      task: parsed.data.task,
      connectedServers,
      inventorySource,
      secrets: stores.secrets,
      limit: parsed.data.limit,
    })
    sendRedactedJson(res, 200, { ok: true, ...result })
  })

  app.get('/api/mcp-catalog/:presetId', requireAnyScope(['skills:read', 'memory:read']), async (req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    const { getMcpPreset, inspectPresetSecrets } = await import('../route-helpers-r566.js')
    const preset = getMcpPreset(req.params.presetId!)
    if (!preset) {
      sendRedactedJson(res, 404, { ok: false, error: 'mcp-preset-not-found' })
      return
    }
    const secretStatus = await inspectPresetSecrets(preset, stores.secrets)
    sendRedactedJson(res, 200, { ok: true, preset, secretStatus })
  })

  app.post('/api/mcp-catalog/:presetId/install', requireScope('admin'), requireOperatorRole, async (req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    const schema = z.object({
      name: z.string().min(1).max(80).optional(),
      urlOverride: z.string().url().max(300).optional(),
      secretOverrides: z.record(z.string(), z.string()).optional(),
      argValues: z.record(z.string(), z.string().min(1).max(500)).optional(),
      dryRun: z.boolean().optional().default(true),
      enabled: z.boolean().optional().default(false),
    })
    const parsed = schema.safeParse(req.body ?? {})
    if (!parsed.success) {
      sendRedactedJson(res, 400, { ok: false, error: 'invalid-mcp-preset-install-request' })
      return
    }
    const { prepareOrInstallPreset } = await import('../route-helpers-r566.js')
    const result = await prepareOrInstallPreset({
      presetId: req.params.presetId!,
      ...parsed.data,
      secrets: stores.secrets,
      bridge: stores.bridge,
    })
    if (!result.ok) {
      sendRedactedJson(res, result.statusCode, result)
      return
    }
    sendRedactedJson(res, result.dryRun ? 200 : 201, result)
  })
}
