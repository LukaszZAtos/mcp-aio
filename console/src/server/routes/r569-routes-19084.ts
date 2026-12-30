/* R569: route group moved out of server.ts; registered during app creation. */
import type { Express } from 'express'
import type { Request, Response, RequestHandler, NextFunction } from 'express'
import { FEEDBACK_REVIEW_STATUSES as FEEDBACK_REVIEW_STATUSES } from '../../../agent-env-mcp-server/src/store/feedback.js'
import type { FeedbackReviewStatus as FeedbackReviewStatus } from '../../../agent-env-mcp-server/src/store/feedback.js'

export interface R569Deps {
  app?: Express
  TOOL_GROUPS: any
  applyTokenBudget: any
  describeError: any
  isProbeLang: any
  localDiscoveryBaseUrl: any
  markFeedbackEntryForRead: any
  parseFeedbackQuery: any
  probeDiscovery: any
  recordConfigAudit: any
  requireAdminScope: any
  requireOperatorRole: any
  requireScope: any
  sendRedactedJson: any
  stores: import('../../../agent-env-mcp-server/src/runtime.js').UnifiedStores
  withInMemoryMcpClient: any
  z: typeof import('zod').z
}

export function register(app: Express, deps: R569Deps): void {
  const {
    TOOL_GROUPS,
    applyTokenBudget,
    describeError,
    isProbeLang,
    localDiscoveryBaseUrl,
    markFeedbackEntryForRead,
    parseFeedbackQuery,
    probeDiscovery,
    recordConfigAudit,
    requireAdminScope,
    requireOperatorRole,
    requireScope,
    sendRedactedJson,
    stores,
    withInMemoryMcpClient,
    z,
  } = deps

  // R581: default budget policy applied to new keys. Absence of a stored policy
  // means the built-in hard-cutoff cap; PUT {enabled:false} disables it.
  app.get('/api/token-budgets/defaults', requireScope('admin'), requireOperatorRole, async (_req, res) => {
    try {
      const info = await stores.tokens.getDefaultBudgetPolicy()
      sendRedactedJson(res, 200, { ok: true, ...info })
    } catch (error: any) {
      sendRedactedJson(res, 500, { ok: false, error: describeError(error) })
    }
  })
  app.put('/api/token-budgets/defaults', requireScope('admin'), requireOperatorRole, async (req, res) => {
    try {
      const body = (req.body ?? {}) as Record<string, unknown>
      let raw: unknown = body
      if (body && typeof body === 'object' && !Array.isArray(body)) {
        if ('policy' in body) raw = body.policy
        else if ('defaultPolicy' in body) raw = body.defaultPolicy
        else if ('budget' in body) raw = body.budget
        else if (body.enabled === false) raw = null
      }
      const before = await stores.tokens.getDefaultBudgetPolicy()
      const result = await stores.tokens.setDefaultBudgetPolicy(raw)
      if (!result.ok) {
        sendRedactedJson(res, 400, { ok: false, error: result.error })
        return
      }
      const after = await stores.tokens.getDefaultBudgetPolicy()
      await recordConfigAudit(req, {
        category: 'limit',
        action: result.policy === null ? 'delete' : 'update',
        target: 'token-budgets.defaults',
        before: { policy: before.policy, source: before.source },
        after: { policy: result.policy, source: result.source },
      })
      sendRedactedJson(res, 200, { ok: true, ...after })
    } catch (error: any) {
      sendRedactedJson(res, 400, { ok: false, error: describeError(error) })
    }
  })
  app.delete('/api/token-budgets/defaults', requireScope('admin'), requireOperatorRole, async (req, res) => {
    try {
      const before = await stores.tokens.getDefaultBudgetPolicy()
      const after = await stores.tokens.resetDefaultBudgetPolicy()
      await recordConfigAudit(req, {
        category: 'limit',
        action: 'update',
        target: 'token-budgets.defaults',
        before: { policy: before.policy, source: before.source },
        after: { policy: after.policy, source: after.source },
      })
      sendRedactedJson(res, 200, { ok: true, ...after })
    } catch (error: any) {
      sendRedactedJson(res, 500, { ok: false, error: describeError(error) })
    }
  })

  app.put('/api/token-budgets/:tokenId', requireScope('admin'), requireOperatorRole, async (req, res) => {
    await applyTokenBudget(req, res, req.params.tokenId!)
  })
  app.put('/api/tokens/:id/budget', requireScope('admin'), requireOperatorRole, async (req, res) => {
    await applyTokenBudget(req, res, req.params.id!)
  })
  app.delete('/api/tokens/:id/budget', requireScope('admin'), requireOperatorRole, async (req, res) => {
    const beforeBudget = await stores.tokens.getBudget(req.params.id!).catch(() => null)
    const updated = await stores.tokens.setBudget(req.params.id!, null)
    if (updated === null) {
      sendRedactedJson(res, 404, { ok: false, error: 'Nie znaleziono tokenu.' })
      return
    }
    await stores.tokenBudgets.clear(req.params.id!).catch(() => undefined)
    await recordConfigAudit(req, {
      category: 'limit',
      action: 'delete',
      target: req.params.id!,
      before: beforeBudget,
      after: null,
    })
    sendRedactedJson(res, 200, { ok: true, tokenId: req.params.id!, budget: null, snapshot: null })
  })

  // R54: local usage learning report, same data as usage_learning_report.
  // Read-only; the store lives in AGENT_ENV_HOME and nothing leaves the machine.
  app.get('/api/usage-learning', requireScope('traces:read'), requireAdminScope, async (req, res) => {
    try {
      const rawLimit = typeof req.query.limit === 'string' ? Number.parseInt(req.query.limit, 10) : 10
      const limit = Number.isFinite(rawLimit) ? Math.min(Math.max(rawLimit, 1), 50) : 10
      const catalogTools: string[] = [...new Set<string>(TOOL_GROUPS.flatMap((group: any) => group.tools as string[]))]
      const report = stores.usageLearning.report({ limit, catalogTools })
      sendRedactedJson(res, 200, { ok: true, ...report })
    } catch (error: any) {
      sendRedactedJson(res, 500, { ok: false, error: describeError(error) })
    }
  })

  // R65 search probe: ranks the same catalog with the same `searchToolCatalog`
  // scorer as `tool_search`, read-only. No usage provider is passed and the
  // usage-learning store is never touched, so the probe cannot change learning.
  app.post('/api/tool-search-probe', requireScope('traces:read'), async (req, res) => {
    try {
      const schema = z.object({
        query: z.string().trim().min(1).max(400),
        lang: z.string().optional(),
      })
      const parsed = schema.safeParse(req.body)
      if (!parsed.success || (parsed.data.lang !== undefined && !isProbeLang(parsed.data.lang))) {
        sendRedactedJson(res, 400, { ok: false, error: 'invalid_request' })
        return
      }
      const lang = parsed.data.lang === undefined ? 'en' : parsed.data.lang
      const toolGroupByName = new Map<string, string>()
      for (const entry of TOOL_GROUPS) {
        for (const toolName of entry.tools) {
          if (!toolGroupByName.has(toolName)) toolGroupByName.set(toolName, entry.group)
        }
      }
      const { buildProbeCatalog, probeToolSearch } = await import('../route-helpers-r566.js')
      const result = await withInMemoryMcpClient(async (client: any) => {
        const { tools } = await client.listTools()
        return probeToolSearch(buildProbeCatalog(tools, toolGroupByName), parsed.data.query, lang as Parameters<typeof probeToolSearch>[2])
      })
      sendRedactedJson(res, 200, { ok: true, ...result })
    } catch (error: any) {
      sendRedactedJson(res, 500, { ok: false, error: describeError(error) })
    }
  })

  // R78: local agent feedback entries from feedback.jsonl with type/tool/range
  // filters, counters per type and per tool, and keyset cursor paging.
  app.get('/api/feedback', requireScope('traces:read'), requireOperatorRole, async (req, res) => {
    try {
      const parsed = parseFeedbackQuery(req.query as Record<string, unknown>)
      if (!parsed.ok) {
        sendRedactedJson(res, 400, { ok: false, error: parsed.error })
        return
      }
      const page = await stores.feedback.query({ ...parsed.query, cursor: parsed.cursor })
      const items = page.items.map((entry: any) =>
        markFeedbackEntryForRead(entry),
      )
      sendRedactedJson(res, 200, {
        ok: true,
        generatedAt: new Date().toISOString(),
        ...page,
        items,
        range: { preset: parsed.query.range ?? 'all', ...page.range },
        limit: parsed.query.limit ?? 50,
        filters: {
          type: parsed.query.type ?? null,
          tool: parsed.query.tool ?? null,
          status: parsed.query.reviewStatus ?? null,
        },
      })
    } catch (error: any) {
      sendRedactedJson(res, 500, { ok: false, error: describeError(error) })
    }
  })

  // R110: operator review/quarantine transition for one feedback entry.
  app.post('/api/feedback/:id/review', requireScope('traces:write'), (req, res, next) => requireOperatorRole(req, res, next), async (req, res) => {
    try {
      const body = (req.body ?? {}) as Record<string, unknown>
      const requested = body.status ?? body.reviewStatus
      if (typeof requested !== 'string' || !(FEEDBACK_REVIEW_STATUSES as readonly string[]).includes(requested)) {
        sendRedactedJson(res, 400, { ok: false, error: 'Invalid feedback review status (expected new, reviewed or quarantined).' })
        return
      }
      const caller = (req as unknown as Request & { caller?: { tokenId?: string; label?: string; name?: string } }).caller
      const reviewedBy =
        typeof body.reviewedBy === 'string' && body.reviewedBy.trim()
          ? body.reviewedBy.trim()
          : caller?.tokenId ?? caller?.label ?? caller?.name ?? 'operator'
      const updated = await stores.feedback.setReviewStatus(req.params.id, requested as FeedbackReviewStatus, { reviewedBy })
      if (!updated) {
        sendRedactedJson(res, 404, { ok: false, error: 'Feedback entry not found.' })
        return
      }
      sendRedactedJson(res, 200, { ok: true, item: markFeedbackEntryForRead(updated) })
    } catch (error: any) {
      sendRedactedJson(res, 500, { ok: false, error: describeError(error) })
    }
  })

  // R101: read-only local discovery probe. Asks the loopback server for the
  // Server Card, AI Catalog and Agent Feedback documents with their proper
  // Accept headers, then proves ETag/304 and bad-Accept/406 behaviour. The
  // response keeps only whitelisted fields: no secrets and no tool list.
  app.get('/api/discovery', requireScope('traces:read'), async (req, res) => {
    try {
      const result = await probeDiscovery(localDiscoveryBaseUrl(req))
      sendRedactedJson(res, 200, {
        ok: true,
        generatedAt: new Date().toISOString(),
        endpoints: result,
      })
    } catch (error: any) {
      sendRedactedJson(res, 500, { ok: false, error: describeError(error) })
    }
  })
}
