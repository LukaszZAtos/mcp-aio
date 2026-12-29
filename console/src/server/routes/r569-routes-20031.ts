/* R569: route group moved out of server.ts; registered during app creation. */
import type { Express } from 'express'
import type { AuthenticatedCaller } from '../../../server.js'
import type { Request, Response, RequestHandler, NextFunction } from 'express'
import type { TeamMemoryProposalStatus as TeamMemoryProposalStatus } from '../../../agent-env-mcp-server/src/lib/team-memory-policy.js'
import type { TeamMemoryRole as TeamMemoryRole } from '../../../agent-env-mcp-server/src/lib/team-memory-policy.js'
import type { TaskStatus as TaskStatus } from '../../../agent-env-mcp-server/src/store/tasks.js'

export interface R569Deps {
  app?: Express
  TASK_STATUSES: any
  TaskConflictError: any
  __lazy_5: any
  filterVisibleMemoryRecords: any
  hub: any
  isValidTeamMemoryRole: any
  localizeSeed: any
  requireOperatorRole: any
  requireScope: any
  resolveServerLang: any
  sendRedactedJson: any
  stores: import('../../../agent-env-mcp-server/src/runtime.js').UnifiedStores
  teamMemoryGovernanceStore: any
  z: typeof import('zod').z
}

export function register(app: Express, deps: R569Deps): void {
  const {
    TASK_STATUSES,
    TaskConflictError,
    __lazy_5,
    filterVisibleMemoryRecords,
    hub,
    isValidTeamMemoryRole,
    localizeSeed,
    requireOperatorRole,
    requireScope,
    resolveServerLang,
    sendRedactedJson,
    stores,
    teamMemoryGovernanceStore,
    z,
  } = deps

  app.get('/api/memory/governance', requireScope('memory:read'), async (req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    const rawStatus = typeof req.query.status === 'string' ? req.query.status.trim() : ''
    const validStatus: TeamMemoryProposalStatus | undefined =
      rawStatus === 'pending' || rawStatus === 'approved' || rawStatus === 'rejected' || rawStatus === 'auto_approved'
        ? rawStatus
        : undefined
    const caller = (req as unknown as Request & { caller?: AuthenticatedCaller }).caller
    const isAdmin = caller?.scopes?.includes('admin') ?? false
    const canWrite = caller?.scopes?.includes('memory:write') ?? false
    const effectiveRole: TeamMemoryRole = isAdmin ? 'admin' : canWrite ? 'contributor' : 'viewer'
    const snap = await teamMemoryGovernanceStore.snapshot(validStatus, effectiveRole)
    sendRedactedJson(res, 200, { ok: true, role: effectiveRole, ...snap })
  })

  app.put('/api/memory/governance/rules', requireScope('admin'), requireOperatorRole, async (req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    const roleEnum = z.enum(['viewer', 'contributor', 'maintainer', 'admin'])
    const schema = z.object({
      rules: z
        .array(
          z.object({
            prefix: z.string().min(1).max(120),
            visibility: z.enum(['public', 'team', 'restricted']),
            readableRoles: z.array(roleEnum).min(1),
            writableRoles: z.array(roleEnum),
            requireReviewForRoles: z.array(roleEnum),
            reviewerRoles: z.array(roleEnum).min(1),
            allowSelfApproval: z.boolean().default(false),
          }),
        )
        .min(1)
        .max(50),
    })
    const parsed = schema.safeParse(req.body ?? {})
    if (!parsed.success) {
      sendRedactedJson(res, 400, { ok: false, error: 'invalid-memory-governance-rules' })
      return
    }
    const rules = await teamMemoryGovernanceStore.setRules(parsed.data.rules)
    sendRedactedJson(res, 200, { ok: true, rules })
  })

  app.get('/api/memory/governance/visible', requireScope('memory:read'), async (req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    const caller = (req as unknown as Request & { caller?: AuthenticatedCaller }).caller
    const isAdmin = caller?.scopes?.includes('admin') ?? false
    const canWrite = caller?.scopes?.includes('memory:write') ?? false
    const requestedRole = typeof req.query.role === 'string' ? req.query.role.trim() : ''
    const effectiveRole: TeamMemoryRole =
      isAdmin && isValidTeamMemoryRole(requestedRole)
        ? (requestedRole as TeamMemoryRole)
        : isAdmin
          ? 'admin'
          : canWrite
            ? 'contributor'
            : 'viewer'
    const [rules, records] = await Promise.all([
      teamMemoryGovernanceStore.getRules(),
      stores.memory.list(),
    ])
    const items = filterVisibleMemoryRecords(records, effectiveRole, rules)
    sendRedactedJson(res, 200, { ok: true, role: effectiveRole, total: items.length, items })
  })

  app.post('/api/memory/governance/proposals', requireScope('memory:write'), async (req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    const schema = z.object({
      key: z.string().min(1).max(200),
      value: z.string().min(1).max(100_000),
      tags: z.array(z.string().min(1).max(40)).max(20).optional(),
      reason: z.string().max(1000).optional(),
      authorRole: z.enum(['viewer', 'contributor', 'maintainer', 'admin']).optional(),
      applyIfDirect: z.boolean().optional().default(true),
    })
    const parsed = schema.safeParse(req.body ?? {})
    if (!parsed.success) {
      sendRedactedJson(res, 400, { ok: false, error: 'invalid-memory-proposal-request' })
      return
    }
    const caller = (req as unknown as Request & { caller?: AuthenticatedCaller }).caller
    const isAdmin = caller?.scopes?.includes('admin') ?? false
    const authorRole: TeamMemoryRole = isAdmin
      ? (parsed.data.authorRole ?? 'admin')
      : parsed.data.authorRole === 'viewer'
        ? 'viewer'
        : 'contributor'
    const result = await teamMemoryGovernanceStore.proposeChange({
      key: parsed.data.key,
      value: parsed.data.value,
      tags: parsed.data.tags,
      author: caller?.label ?? 'agent',
      authorRole,
      reason: parsed.data.reason,
      memoryStore: stores.memory,
      applyIfDirect: parsed.data.applyIfDirect,
    })
    sendRedactedJson(res, result.statusCode, result)
  })

  app.post('/api/memory/governance/proposals/:id/review', requireScope('admin'), requireOperatorRole, async (req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    const schema = z.object({
      decision: z.enum(['approve', 'reject']),
      comment: z.string().max(1000).optional(),
    })
    const parsed = schema.safeParse(req.body ?? {})
    if (!parsed.success) {
      sendRedactedJson(res, 400, { ok: false, error: 'invalid-memory-review-request' })
      return
    }
    const caller = (req as unknown as Request & { caller?: AuthenticatedCaller }).caller
    const result = await teamMemoryGovernanceStore.reviewProposal({
      proposalId: req.params.id!,
      reviewer: caller?.label ?? 'operator',
      reviewerRole: 'admin',
      decision: parsed.data.decision,
      comment: parsed.data.comment,
      memoryStore: stores.memory,
    })
    sendRedactedJson(res, result.statusCode, result)
  })

  // --- Memory CRUD ---
  app.get('/api/memory', requireScope('memory:read'), async (req, res) => {
    const q = typeof req.query.q === 'string' ? req.query.q.trim() : ''
    const lang = resolveServerLang(req.query.lang, req.header('accept-language'))
    const caller = (req as unknown as Request & { caller?: AuthenticatedCaller }).caller
    const isAdmin = caller?.scopes?.includes('admin') ?? false
    const canWrite = caller?.scopes?.includes('memory:write') ?? false
    const effectiveRole: TeamMemoryRole = isAdmin ? 'admin' : canWrite ? 'contributor' : 'viewer'
    const rules = await teamMemoryGovernanceStore.getRules()
    if (q) {
      const search = await stores.memory.search({ query: q, limit: 50, offset: 0 })
      const full = await Promise.all(search.hits.map((h: any) => stores.memory.get(h.key)))
      const visible = filterVisibleMemoryRecords(full.filter((record): record is NonNullable<typeof record> => Boolean(record)), effectiveRole, rules)
      sendRedactedJson(res, 200, localizeSeed({ items: visible }, lang))
      return
    }
    const items = filterVisibleMemoryRecords(await stores.memory.list(), effectiveRole, rules)
    sendRedactedJson(res, 200, localizeSeed({ items }, lang))
  })

  app.post('/api/memory', requireScope('admin'), requireOperatorRole, async (req, res) => {
    const schema = z.object({
      key: z.string().min(1).max(200),
      value: z.string().min(1).max(100_000),
      tags: z.array(z.string().min(1).max(40)).max(20).optional(),
      mode: z.enum(['overwrite', 'append']).default('overwrite'),
    })
    const parsed = schema.safeParse(req.body)
    if (!parsed.success) {
      sendRedactedJson(res, 400, { error: parsed.error.issues[0]?.message ?? 'Nieprawidłowa notatka pamięci.' })
      return
    }
    const caller = (req as unknown as Request & { caller: AuthenticatedCaller }).caller
    const record = await stores.memory.set(parsed.data.key, parsed.data.value, parsed.data.tags, parsed.data.mode, {
      author: caller.label,
    })
    if (((await __lazy_5()).isGeminiConfigured)()) {
      void ((await __lazy_5()).indexEntityEmbedding)(stores, {
        kind: 'memory',
        id: record.key,
        title: record.key,
        excerpt: record.value.slice(0, 200),
        text: `${record.key}\n${record.tags.join(', ')}\n${record.value}`,
      }).catch(() => undefined)
    }
    const tabHeader = typeof req.headers['x-mcp-tab-id'] === 'string' ? req.headers['x-mcp-tab-id'] : 'tab_primary_console'
    const syncOutcome = await stores.coordinationHub
      .recordAgentStateSyncEvent(
        {
          policies: stores.policies,
          skills: stores.skills,
          memory: stores.memory,
        },
        {
          domain: 'shared_memory',
          action: 'memory_key_upserted',
          entityKey: record.key,
          summary: `Zaktualizowano klucz współdzielonej pamięci MCP "${record.key}" (tryb: ${parsed.data.mode}) — natychmiastowa propagacja do wszystkich otwartych kart i sesji agentów.`,
          originTabId: tabHeader,
          originActor: caller.label,
          payload: {
            key: record.key,
            tags: record.tags,
            mode: parsed.data.mode,
          },
        },
      )
      .catch(() => null)
    if (syncOutcome) {
      hub.publish('agent_state_sync', {
        event: syncOutcome.event,
        monotonicRevision: syncOutcome.statusReport.monotonicRevision,
        stateVectorSha256: syncOutcome.statusReport.stateVectorSha256,
      })
    }
    sendRedactedJson(res, 201, { record, stateSyncEvent: syncOutcome?.event ?? null })
  })

  app.delete('/api/memory', requireScope('admin'), requireOperatorRole, async (req, res) => {
    const key = typeof req.query.key === 'string' ? req.query.key : ''
    if (!key) {
      sendRedactedJson(res, 400, { error: 'Brak klucza notatki.' })
      return
    }
    const deleted = await stores.memory.delete(key)
    if (deleted) {
      const tabHeader = typeof req.headers['x-mcp-tab-id'] === 'string' ? req.headers['x-mcp-tab-id'] : 'tab_primary_console'
      const caller = (req as unknown as Request & { caller?: AuthenticatedCaller }).caller
      const syncOutcome = await stores.coordinationHub
        .recordAgentStateSyncEvent(
          {
            policies: stores.policies,
            skills: stores.skills,
            memory: stores.memory,
          },
          {
            domain: 'shared_memory',
            action: 'memory_key_deleted',
            entityKey: key,
            summary: `Usunięto klucz współdzielonej pamięci MCP "${key}" i rozgłoszono zmianę do aktywnych sesji.`,
            originTabId: tabHeader,
            originActor: caller?.label ?? 'operator',
            payload: { key, deleted: true },
          },
        )
        .catch(() => null)
      if (syncOutcome) {
        hub.publish('agent_state_sync', {
          event: syncOutcome.event,
          monotonicRevision: syncOutcome.statusReport.monotonicRevision,
          stateVectorSha256: syncOutcome.statusReport.stateVectorSha256,
        })
      }
    }
    sendRedactedJson(res, deleted ? 200 : 404, { deleted })
  })

  // --- Tasks & Handovers ---
  app.get('/api/tasks', requireScope('traces:read'), async (req, res) => {
    const query = z.object({
      jobFilter: z.enum(['all', 'active', 'expired', 'working', 'input_required', 'failed', 'completed', 'cancelled']).default('all'),
      jobQuery: z.string().trim().max(120).default(''),
      jobOffset: z.coerce.number().int().min(0).max(Number.MAX_SAFE_INTEGER).default(0),
      jobLimit: z.coerce.number().int().min(1).max(100).default(50),
    }).safeParse(req.query)
    if (!query.success) {
      res.status(400).json({ error: query.error.issues[0]?.message })
      return
    }
    const { jobFilter, jobOffset, jobLimit, jobQuery } = query.data
    const caller = (req as unknown as Request & { caller: AuthenticatedCaller }).caller
    const [items, counts, handovers] = await Promise.all([
      stores.tasks.list({ limit: 200 }),
      stores.tasks.counts(),
      stores.handovers.list(50),
    ])
    // Roadmap P5: the durable task records the Tasks extension writes, on the
    // same response as the workspace board so the queue panel reads one URL.
    // R173: a non-admin token sees only its own tasks; the operator sees all.
    const ownerTokenId = caller.role === 'admin' ? null : caller.tokenId ?? ''
    const queue = await stores.taskJobs.page(Date.now(), jobOffset, jobLimit, jobFilter, jobQuery, ownerTokenId)
    const lang = resolveServerLang(req.query.lang, req.header('accept-language'))
    sendRedactedJson(
      res,
      200,
      localizeSeed(
        {
          items,
          counts,
          handovers,
          taskJobs: queue.items,
          taskDiagnostics: queue.diagnostics,
          taskSummary: queue.counts,
          taskPage: queue.page,
        },
        lang,
      ),
    )
  })

  app.post('/api/tasks', requireScope('admin'), requireOperatorRole, async (req, res) => {
    const schema = z.object({
      title: z.string().trim().min(1).max(240),
      note: z.string().max(2000).optional(),
      status: z.enum(TASK_STATUSES).default('todo'),
    })
    const parsed = schema.safeParse(req.body)
    if (!parsed.success) {
      sendRedactedJson(res, 400, { error: 'Nieprawidłowe zadanie.' })
      return
    }
    const caller = (req as unknown as Request & { caller: AuthenticatedCaller }).caller
    const task = await stores.tasks.add({
      title: parsed.data.title,
      note: parsed.data.note,
      status: parsed.data.status as TaskStatus,
      agent: caller.label,
    })
    sendRedactedJson(res, 201, { task })
  })

  app.patch('/api/tasks/:id', requireScope('admin'), requireOperatorRole, async (req, res) => {
    const schema = z.object({
      status: z.enum(TASK_STATUSES).optional(),
      expectedUpdatedAt: z.string().datetime().optional(),
      title: z.string().trim().min(1).max(240).optional(),
      note: z.string().max(2000).optional(),
    })
    const parsed = schema.safeParse(req.body)
    if (!parsed.success) {
      sendRedactedJson(res, 400, { error: 'Nieprawidłowa aktualizacja zadania.' })
      return
    }
    const caller = (req as unknown as Request & { caller: AuthenticatedCaller }).caller
    let updated
    try {
      updated = await stores.tasks.update(req.params.id!, { ...parsed.data, agent: caller.label })
    } catch (error: any) {
      if (!(error instanceof TaskConflictError)) throw error
      sendRedactedJson(res, 409, { code: 'TASK_CONFLICT', error: error.message })
      return
    }
    if (!updated) {
      sendRedactedJson(res, 404, { error: 'Nie znaleziono zadania.' })
      return
    }
    sendRedactedJson(res, 200, { task: updated.task, before: updated.before })
  })

  app.delete('/api/tasks/:id', requireScope('admin'), requireOperatorRole, async (req, res) => {
    const revision = z.string().datetime().optional().safeParse(req.query.expectedUpdatedAt)
    if (!revision.success) {
      sendRedactedJson(res, 400, { error: 'Nieprawidłowa aktualizacja zadania.' })
      return
    }
    try {
      const removed = await stores.tasks.remove(req.params.id!, revision.data)
      sendRedactedJson(res, removed ? 200 : 404, { removed })
    } catch (error: any) {
      if (!(error instanceof TaskConflictError)) throw error
      sendRedactedJson(res, 409, { code: 'TASK_CONFLICT', error: error.message })
    }
  })
}
