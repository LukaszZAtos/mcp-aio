/* R569: route group moved out of server.ts; registered during app creation. */
import { join } from 'node:path'
import type { Express } from 'express'
import { readSurfacePin } from '../../../agent-env-mcp-server/src/lib/surface-pin.js'
import type { AuthenticatedCaller } from '../../../server.js'
import type { Request, Response, RequestHandler, NextFunction } from 'express'

export interface R569Deps {
  app?: Express
  TOOL_GROUPS: any
  __lazy_5: any
  getActiveSseClients: any
  approvedVersion: any
  collabRunner: any
  collabStore: any
  describeError: any
  dojoSchedulerService: any
  hub: any
  loadSkillSemantic: any
  loadTimelineDebugger: any
  localizeSeed: any
  ownerAccessFor: any
  patchApprovalExpiryHandler: any
  reconcileGateExpiry: any
  recordConfigAudit: any
  requireAdminScope: any
  requireOperatorRole: any
  requireScope: any
  resolveServerLang: any
  runner: any
  sendRedactedJson: any
  stores: import('../../../agent-env-mcp-server/src/runtime.js').UnifiedStores
  z: typeof import('zod').z
}

export function register(app: Express, deps: R569Deps): void {
  const {
    TOOL_GROUPS,
    __lazy_5,
    getActiveSseClients,
    approvedVersion,
    collabRunner,
    collabStore,
    describeError,
    dojoSchedulerService,
    hub,
    loadSkillSemantic,
    loadTimelineDebugger,
    localizeSeed,
    ownerAccessFor,
    patchApprovalExpiryHandler,
    reconcileGateExpiry,
    recordConfigAudit,
    requireAdminScope,
    requireOperatorRole,
    requireScope,
    resolveServerLang,
    runner,
    sendRedactedJson,
    stores,
    z,
  } = deps

  app.get('/api/tool-description-gate', requireScope('traces:read'), requireAdminScope, async (_req: any, res: any) => {
    res.setHeader('Cache-Control', 'no-store')
    try {
      await reconcileGateExpiry().catch(() => undefined)
      const status = await stores.toolDescriptionGate.status()
      const pin = await readSurfacePin(join(process.cwd(), 'surface-pin.json')).catch(() => null)
      sendRedactedJson(res, 200, {
        ...status,
        surfacePin: {
          configured: Boolean(pin),
          ok: Boolean(pin && /^[0-9a-f]{64}$/i.test(pin.toolDescriptionsDigest)),
          digest: pin?.toolDescriptionsDigest ?? null,
          toolCount: pin?.toolCount ?? null,
          checkedAt: new Date().toISOString(),
        },
      })
    } catch (error) {
      sendRedactedJson(res, 500, { ok: false, error: describeError(error) })
    }
  })

  app.patch('/api/tool-description-gate/approved/expiry', requireScope('admin'), requireOperatorRole, patchApprovalExpiryHandler)
  app.patch('/api/tool-description-gate/expiry', requireScope('admin'), requireOperatorRole, patchApprovalExpiryHandler)

  app.post('/api/tool-description-gate/restore-batch', requireScope('admin'), requireOperatorRole, async (req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    const schema = z.object({
      items: z.array(z.object({
        tool: z.string().min(1).max(300),
        kind: z.enum(['tool', 'resource', 'prompt', 'skill']).optional(),
      })).min(1).max(500).optional(),
      filter: z.enum(['expiringSoon']).optional(),
      days: z.number().int().min(1).max(3650).optional(),
      note: z.string().max(500).nullable().optional(),
    }).refine((value: any) => value.items !== undefined || value.filter !== undefined, {
      message: 'Provide items or filter.',
    })
    const parsed = schema.safeParse(req.body ?? {})
    if (!parsed.success) {
      const badDays = parsed.error.issues.some((issue: any) => issue.path[0] === 'days')
      sendRedactedJson(res, 400, {
        ok: false,
        error: badDays ? 'invalid-expiry-window-days' : 'invalid-tool-description-restore-batch-request',
      })
      return
    }
    await reconcileGateExpiry().catch(() => undefined)
    const caller = (req as unknown as Request & { caller?: AuthenticatedCaller }).caller
    const requestedItems: Array<{ tool: string; kind?: 'tool' | 'resource' | 'prompt' | 'skill' }> = [...(parsed.data.items ?? [])]
    if (parsed.data.filter === 'expiringSoon') {
      const days = parsed.data.days ?? 7
      const horizon = Date.now() + days * 24 * 60 * 60 * 1000
      const currentStatus = await stores.toolDescriptionGate.status()
      for (const pendingItem of currentStatus.pending) {
        if (!pendingItem.expiresAt) continue
        const expiresMs = Date.parse(pendingItem.expiresAt)
        if (!Number.isFinite(expiresMs) || expiresMs > horizon) continue
        const kind = pendingItem.subjectKind ?? 'tool'
        if (requestedItems.some((entry) => entry.tool === pendingItem.tool && (entry.kind ?? kind) === kind)) continue
        requestedItems.push({ tool: pendingItem.tool, kind })
      }
    }
    const restored: Array<{ tool: string; kind: 'tool' | 'resource' | 'prompt' | 'skill'; hash: string }> = []
    const failed: Array<{ tool: string; kind: 'tool' | 'resource' | 'prompt' | 'skill' | null; error: string }> = []
    for (const item of requestedItems) {
      const result = await stores.toolDescriptionGate.restore(
        item.tool,
        caller?.label ?? 'operator',
        parsed.data.note ?? null,
        item.kind,
      )
      if (!result.ok || !result.approved) {
        failed.push({ tool: item.tool, kind: item.kind ?? null, error: result.error ?? 'restore-failed' })
        continue
      }
      const kind = result.approved.subjectKind ?? item.kind ?? 'tool'
      const pending = result.restoredFromPending
      restored.push({ tool: item.tool, kind, hash: result.approved.hash })
      await recordConfigAudit(req, {
        category: 'trusted_description',
        action: 'restore',
        target: kind !== 'tool' ? `${kind}:${item.tool}` : item.tool,
        before: pending
          ? {
              pendingKind: pending.kind,
              hash: pending.hash,
              previousHash: pending.previousHash,
              description: pending.description,
              previousDescription: pending.previousDescription,
              subjectKind: kind,
            }
          : null,
        after: {
          approved: true,
          hash: result.approved.hash,
          description: result.approved.description,
          source: 'restore',
          subjectKind: kind,
          expiresAt: result.approved.expiresAt ?? null,
          batch: true,
        },
        note: parsed.data.note ?? null,
      })
    }
    await recordConfigAudit(req, {
      category: 'trusted_description',
      action: 'restore_batch',
      target: 'tool-description-gate.pending',
      before: {
        selectedCount: requestedItems.length,
        items: requestedItems,
        ...(parsed.data.filter ? { filter: parsed.data.filter, days: parsed.data.days ?? 7 } : {}),
      },
      after: { restoredCount: restored.length, failedCount: failed.length, restored, failed },
      note: parsed.data.note ?? null,
    })
    sendRedactedJson(res, 200, {
      ok: true,
      restoredCount: restored.length,
      failedCount: failed.length,
      restored,
      failed,
      status: await stores.toolDescriptionGate.status(),
    })
  })

  app.post('/api/tool-description-gate/restore', requireScope('admin'), requireOperatorRole, async (req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    const schema = z.object({
      tool: z.string().min(1).max(300),
      kind: z.enum(['tool', 'resource', 'prompt', 'skill']).optional(),
      note: z.string().max(500).nullable().optional(),
    })
    const parsed = schema.safeParse(req.body ?? {})
    if (!parsed.success) {
      sendRedactedJson(res, 400, { ok: false, error: 'invalid-tool-description-restore-request' })
      return
    }
    await reconcileGateExpiry().catch(() => undefined)
    const caller = (req as unknown as Request & { caller?: AuthenticatedCaller }).caller
    const result = await stores.toolDescriptionGate.restore(
      parsed.data.tool,
      caller?.label ?? 'operator',
      parsed.data.note ?? null,
      parsed.data.kind,
    )
    if (!result.ok) {
      sendRedactedJson(res, 404, { ok: false, error: result.error })
      return
    }
    const kind = result.approved?.subjectKind ?? parsed.data.kind ?? 'tool'
    const pending = result.restoredFromPending
    await recordConfigAudit(req, {
      category: 'trusted_description',
      action: 'restore',
      target: kind !== 'tool' ? `${kind}:${parsed.data.tool}` : parsed.data.tool,
      before: pending
        ? {
            pendingKind: pending.kind,
            hash: pending.hash,
            previousHash: pending.previousHash,
            description: pending.description,
            previousDescription: pending.previousDescription,
            subjectKind: kind,
          }
        : null,
      after: {
        approved: true,
        hash: result.approved?.hash,
        description: result.approved?.description,
        source: 'restore',
        subjectKind: kind,
        expiresAt: result.approved?.expiresAt ?? null,
      },
      note: parsed.data.note ?? null,
    })
    sendRedactedJson(res, 200, {
      ok: true,
      tool: parsed.data.tool,
      kind,
      approved: result.approved,
      status: await stores.toolDescriptionGate.status(),
    })
  })

  app.post('/api/tool-description-gate/approve-all', requireScope('admin'), requireOperatorRole, async (req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    const schema = z.object({
      kind: z.enum(['tool', 'resource', 'prompt', 'skill']).optional(),
      note: z.string().max(500).nullable().optional(),
      confirm: z.boolean().optional(),
    })
    const parsed = schema.safeParse(req.body ?? {})
    if (!parsed.success) {
      sendRedactedJson(res, 400, { ok: false, error: 'invalid-tool-description-approve-all-request' })
      return
    }
    const caller = (req as unknown as Request & { caller?: AuthenticatedCaller }).caller
    const beforeStatus = await stores.toolDescriptionGate.status()
    const matchingBefore = beforeStatus.pending.filter(
      (item: any) => !parsed.data.kind || (item.subjectKind ?? 'tool') === parsed.data.kind,
    ).length
    const result = await stores.toolDescriptionGate.approveAll(
      caller?.label ?? 'operator',
      parsed.data.kind,
      parsed.data.note ?? null,
      parsed.data.confirm === true,
    )
    const afterStatus = await stores.toolDescriptionGate.status()
    await recordConfigAudit(req, {
      category: 'trusted_description',
      action: 'approve_all',
      target: 'tool-description-gate.pending',
      before: { pendingCount: matchingBefore, kind: parsed.data.kind ?? 'all' },
      after: {
        approvedCount: result.approvedCount,
        pendingBefore: result.pendingBefore,
        filters: { kind: parsed.data.kind ?? 'all' },
        types: result.approved.map((item: any) => ({
          kind: item.subjectKind ?? 'tool',
          subject: item.subject ?? item.tool,
          hash: item.hash,
        })),
      },
      note: parsed.data.note ?? null,
    })
    sendRedactedJson(res, 200, {
      ok: true,
      approvedCount: result.approvedCount,
      kind: parsed.data.kind ?? null,
      filters: { kind: parsed.data.kind ?? 'all' },
      approved: result.approved,
      status: afterStatus,
    })
  })

  app.post('/api/tool-description-gate/reject', requireScope('admin'), requireOperatorRole, async (req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    const schema = z.object({
      tool: z.string().min(1).max(300),
      kind: z.enum(['tool', 'resource', 'prompt', 'skill']).optional(),
      note: z.string().max(500).nullable().optional(),
    })
    const parsed = schema.safeParse(req.body ?? {})
    if (!parsed.success) {
      sendRedactedJson(res, 400, { ok: false, error: 'invalid-tool-description-rejection-request' })
      return
    }
    const caller = (req as unknown as Request & { caller?: AuthenticatedCaller }).caller
    const statusBefore = await stores.toolDescriptionGate.status()
    const before = statusBefore.pending.find((item: any) =>
      (item.subject ?? item.tool) === parsed.data.tool && (!parsed.data.kind || (item.subjectKind ?? 'tool') === parsed.data.kind),
    ) ?? null
    const result = await stores.toolDescriptionGate.reject(
      parsed.data.tool,
      caller?.label ?? 'operator',
      parsed.data.note ?? null,
      parsed.data.kind,
    )
    if (!result.ok) {
      sendRedactedJson(res, 404, { ok: false, error: result.error })
      return
    }
    await recordConfigAudit(req, {
      category: 'trusted_description',
      action: 'reject',
      target: parsed.data.kind && parsed.data.kind !== 'tool' ? `${parsed.data.kind}:${parsed.data.tool}` : parsed.data.tool,
      before: before ? { hash: before.hash, previousHash: before.previousHash, description: before.description, kind: before.kind, subjectKind: before.subjectKind ?? 'tool' } : null,
      after: null,
      note: parsed.data.note ?? null,
    })
    sendRedactedJson(res, 200, { ok: true, tool: parsed.data.tool, kind: parsed.data.kind ?? 'tool', status: await stores.toolDescriptionGate.status() })
  })

  app.put('/api/tool-description-gate/config', requireScope('admin'), requireOperatorRole, async (req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    const schema = z.object({
      mode: z.enum(['enforce', 'log-only']).optional(),
      pendingTtlMs: z.number().int().min(1000).max(31_536_000_000).optional(),
      defaultExpiryDays: z.number().int().min(1).max(3650).nullable().optional(),
      expiryTemplates: z.array(z.number().int().min(1).max(3650)).min(1).max(12).optional(),
      expiryNoticeHours: z.number().int().min(1).max(8760).optional(),
    }).refine(
      (value: any) =>
        value.mode !== undefined ||
        value.pendingTtlMs !== undefined ||
        value.defaultExpiryDays !== undefined ||
        value.expiryTemplates !== undefined ||
        value.expiryNoticeHours !== undefined,
      { message: 'Provide a gate configuration field.' },
    )
    const parsed = schema.safeParse(req.body ?? {})
    if (!parsed.success) {
      sendRedactedJson(res, 400, { ok: false, error: 'invalid-tool-description-guard-config' })
      return
    }
    const caller = (req as unknown as Request & { caller?: AuthenticatedCaller }).caller
    await reconcileGateExpiry().catch(() => undefined)
    const before = await stores.toolDescriptionGate.status()
    if (parsed.data.mode !== undefined) {
      await stores.toolDescriptionGate.setMode(parsed.data.mode, caller?.label ?? 'operator')
    }
    let pruned = 0
    if (parsed.data.pendingTtlMs !== undefined) {
      const ttlResult = await stores.toolDescriptionGate.setPendingTtlMs(parsed.data.pendingTtlMs, caller?.label ?? 'operator')
      pruned = ttlResult.pruned
    }
    const expiryPolicyRequested =
      parsed.data.defaultExpiryDays !== undefined ||
      parsed.data.expiryTemplates !== undefined ||
      parsed.data.expiryNoticeHours !== undefined
    if (expiryPolicyRequested) {
      try {
        await stores.toolDescriptionGate.setExpiryPolicy(
          {
            ...(parsed.data.defaultExpiryDays !== undefined ? { defaultExpiryDays: parsed.data.defaultExpiryDays } : {}),
            ...(parsed.data.expiryTemplates !== undefined ? { expiryTemplates: parsed.data.expiryTemplates } : {}),
            ...(parsed.data.expiryNoticeHours !== undefined ? { expiryNoticeHours: parsed.data.expiryNoticeHours } : {}),
          },
          caller?.label ?? 'operator',
        )
      } catch (error: any) {
        sendRedactedJson(res, 400, { ok: false, error: 'invalid-tool-description-guard-config', message: describeError(error) })
        return
      }
    }
    const after = await stores.toolDescriptionGate.status()
    if (parsed.data.mode !== undefined) {
      await recordConfigAudit(req, {
        category: 'flag',
        action: 'update',
        target: 'tool-description-gate.mode',
        before: { mode: before.mode, effectiveMode: before.effectiveMode },
        after: { mode: after.mode, effectiveMode: after.effectiveMode },
      })
    }
    if (parsed.data.pendingTtlMs !== undefined) {
      await recordConfigAudit(req, {
        category: 'flag',
        action: 'update',
        target: 'tool-description-gate.pendingTtlMs',
        before: { pendingTtlMs: before.pendingTtlMs },
        after: { pendingTtlMs: after.pendingTtlMs },
      })
    }
    if (expiryPolicyRequested) {
      await recordConfigAudit(req, {
        category: 'flag',
        action: 'update',
        target: 'tool-description-gate.expiry-policy',
        before: {
          defaultExpiryDays: before.defaultExpiryDays,
          expiryTemplates: before.expiryTemplates,
          expiryNoticeLeadMs: before.expiryNoticeLeadMs,
        },
        after: {
          defaultExpiryDays: after.defaultExpiryDays,
          expiryTemplates: after.expiryTemplates,
          expiryNoticeLeadMs: after.expiryNoticeLeadMs,
        },
      })
    }
    sendRedactedJson(res, 200, {
      ok: true,
      mode: after.mode,
      effectiveMode: after.effectiveMode,
      pendingTtlMs: after.pendingTtlMs,
      defaultExpiryDays: after.defaultExpiryDays,
      expiryTemplates: after.expiryTemplates,
      expiryNoticeLeadMs: after.expiryNoticeLeadMs,
      pruned,
      status: after,
    })
  })

  // --- Policies & Approval Gates ---
  app.get('/api/policies', requireScope('traces:read'), requireAdminScope, async (req, res) => {
    const status = typeof req.query.status === 'string' ? (req.query.status as 'pending' | 'approved' | 'rejected' | 'expired') : undefined
    const [rules, approvals] = await Promise.all([
      stores.policies.listRules(),
      stores.policies.listApprovals(status ? { status } : undefined),
    ])
    const lang = resolveServerLang(req.query.lang, req.header('accept-language'))
    sendRedactedJson(res, 200, localizeSeed({ rules, approvals }, lang))
  })

  app.put('/api/policies/:id', requireScope('admin'), requireOperatorRole, async (req, res) => {
    const schema = z.object({
      toolPattern: z.string().min(1).max(300),
      riskLevel: z.enum(['low', 'medium', 'high']),
      action: z.enum(['allow', 'require_approval', 'deny']),
      description: z.string().min(3).max(400),
      matchCondition: z.enum(['always', 'http_mutating', 'workspace_write', 'git_mutating']).optional(),
    })
    const parsed = schema.safeParse(req.body)
    if (!parsed.success) {
      sendRedactedJson(res, 400, { error: parsed.error.issues[0]?.message ?? 'Nieprawidłowa reguła polityki.' })
      return
    }
    const beforeRule = (await stores.policies.listRules()).find((rule: any) => rule.id === req.params.id!) ?? null
    const updated = await stores.policies.upsertRule({
      id: req.params.id!,
      ...parsed.data,
    })
    await recordConfigAudit(req, {
      category: 'policy',
      action: beforeRule ? 'update' : 'create',
      target: updated.id,
      before: beforeRule,
      after: updated,
    })
    const complianceReport = await stores.complianceBrainstorming
      .runComplianceScan(
        {
          policies: stores.policies,
          orchestrator: stores.orchestrator,
          runs: stores.runs,
          skills: stores.skills,
          tasks: stores.tasks,
        },
        'policy_change',
      )
      .catch(() => null)
    if (complianceReport) {
      hub.publish('compliance_auditor_updated', {
        action: 'policy_change_scanned',
        ruleId: updated.id,
        complianceScorePct: complianceReport.complianceScorePct,
        totalOpenCount: complianceReport.totalOpenCount,
      })
    }
    const tabHeader = typeof req.headers['x-mcp-tab-id'] === 'string' ? req.headers['x-mcp-tab-id'] : 'tab_approvals_auditor'
    const caller = (req as unknown as Request & { caller?: AuthenticatedCaller }).caller
    const syncOutcome = await stores.coordinationHub
      .recordAgentStateSyncEvent(
        {
          policies: stores.policies,
          skills: stores.skills,
          memory: stores.memory,
        },
        {
          domain: 'policy',
          action: 'policy_rule_updated',
          entityKey: updated.id,
          summary: `Zmodyfikowano regułę polityki "${updated.id}" (${updated.action}, ryzyko: ${updated.riskLevel}) dla wzorca "${updated.toolPattern}".`,
          originTabId: tabHeader,
          originActor: caller?.label ?? 'operator',
          payload: {
            ruleId: updated.id,
            action: updated.action,
            riskLevel: updated.riskLevel,
            toolPattern: updated.toolPattern,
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
    sendRedactedJson(res, 200, { rule: updated, stateSyncEvent: syncOutcome?.event ?? null })
  })

  app.post('/api/approvals/:id/decide', requireScope('admin'), requireOperatorRole, async (req, res) => {
    const schema = z.object({
      decision: z.enum(['approved', 'rejected']),
      note: z.string().max(500).optional(),
    })
    const parsed = schema.safeParse(req.body)
    if (!parsed.success) {
      sendRedactedJson(res, 400, { error: 'Podaj decyzję (approved lub rejected).' })
      return
    }
    try {
      const caller = (req as unknown as Request & { caller: AuthenticatedCaller }).caller
      const record = await stores.policies.decideApproval(
        req.params.id!,
        parsed.data.decision,
        caller.label,
        parsed.data.note,
      )
      if (!record) {
        sendRedactedJson(res, 404, { error: 'Nie znaleziono wniosku o zatwierdzenie.' })
        return
      }
      runner.notifyApprovalDecided(record.id, parsed.data.decision, parsed.data.note ?? null)
      await collabRunner.notifyApprovalDecided(record.id, parsed.data.decision, parsed.data.note ?? null)
      hub.publish('approval_updated', { approvalId: record.id, status: record.status, runId: record.runId })
      sendRedactedJson(res, 200, { approval: record })
    } catch (error: any) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })

  app.post('/api/policies/simulate', requireScope('traces:read'), async (req, res) => {
    const schema = z.object({
      draftRules: z
        .array(
          z.object({
            id: z.string().trim().min(1).max(80),
            toolPattern: z.string().trim().min(1).max(300),
            riskLevel: z.enum(['low', 'medium', 'high']),
            action: z.enum(['allow', 'require_approval', 'deny']),
            description: z.string().trim().min(3).max(400),
            matchCondition: z.enum(['always', 'http_mutating', 'workspace_write', 'git_mutating']).optional(),
          }),
        )
        .max(40)
        .optional(),
      scenarios: z
        .array(
          z.object({
            label: z.string().max(140).optional(),
            tool: z.string().trim().min(1).max(120),
            args: z.record(z.string(), z.unknown()).optional(),
          }),
        )
        .min(1)
        .max(30),
    })
    const parsed = schema.safeParse(req.body)
    if (!parsed.success) {
      sendRedactedJson(res, 400, { error: parsed.error.issues[0]?.message ?? 'Nieprawidłowe dane symulacji polityki.' })
      return
    }
    try {
      const recentTraces = await stores.traces.read({ limit: 350, access: ownerAccessFor(req) })
      const simulation = await stores.policies.simulateWhatIf({
        draftRules: parsed.data.draftRules,
        scenarios: parsed.data.scenarios,
        historicalTraces: recentTraces.filter((t: any) => t.kind === 'tool'),
      })
      sendRedactedJson(res, 200, simulation)
    } catch (error: any) {
      sendRedactedJson(res, 500, { error: describeError(error) })
    }
  })

  // --- Skills, Versions, Diffs, Rollback, Semantic Vector Search & Evals ---
  app.get('/api/skills', requireScope('memory:read'), async (req, res) => {
    const skills = await stores.skills.list()
    const lang = resolveServerLang(req.query.lang, req.header('accept-language'))
    if (req.query.view === 'dojo') {
      const { promoted } = await stores.skillGate.report()
      const catalog = skills.map((skill: any) => ({ ...skill, approvedVersion: approvedVersion(skill, promoted) }))
      sendRedactedJson(res, 200, localizeSeed({ skills: catalog }, lang))
      return
    }
    sendRedactedJson(res, 200, localizeSeed({ skills }, lang))
  })

  app.post('/api/skills/semantic-search', requireScope('memory:read'), async (req, res) => {
    const schema = z.object({
      query: z.string().trim().min(2, 'Opisz intencję wyszukiwania (min. 2 znaki).').max(600),
      limit: z.number().int().min(1).max(25).optional(),
      minSimilarity: z.number().min(0).max(1).optional(),
    })
    const parsed = schema.safeParse(req.body)
    if (!parsed.success) {
      sendRedactedJson(res, 400, { error: parsed.error.issues[0]?.message ?? 'Nieprawidłowe zapytanie semantyczne.' })
      return
    }
    try {
      const { semanticSearchSkills } = await loadSkillSemantic()
      const result = await semanticSearchSkills(stores, parsed.data)
      sendRedactedJson(res, 200, result)
    } catch (error: any) {
      sendRedactedJson(res, 500, { error: describeError(error) })
    }
  })

  app.post('/api/skills/reindex-vectors', requireScope('admin'), requireOperatorRole, async (_req, res) => {
    try {
      const { reindexAllSkillVectors } = await loadSkillSemantic()
      const result = await reindexAllSkillVectors(stores)
      sendRedactedJson(res, 200, result)
    } catch (error: any) {
      sendRedactedJson(res, 500, { error: describeError(error) })
    }
  })

  app.get('/api/skills/pruning', requireScope('memory:read'), async (_req, res) => {
    try {
      const report = await stores.skillPruning.analyze(stores.skills)
      sendRedactedJson(res, 200, report)
    } catch (error: any) {
      sendRedactedJson(res, 500, { error: describeError(error) })
    }
  })

  // R10 skills view: the skill_gate_report payload unchanged, plus an `ok`
  // marker for the console API. No field is added to the MCP tool response.
  app.get('/api/skills/gate', requireScope('traces:read'), async (_req, res) => {
    try {
      const report = await stores.skillGate.report()
      sendRedactedJson(res, 200, { ok: true, report })
    } catch (error: any) {
      sendRedactedJson(res, 500, { ok: false, error: describeError(error) })
    }
  })

  app.post('/api/skills/pruning/consolidate', requireScope('admin'), requireOperatorRole, async (req, res) => {
    const schema = z.object({
      clusterId: z.string().max(80).optional(),
      targetName: z.string().trim().min(2).max(120),
      targetDescription: z.string().trim().min(4).max(500),
      targetInstructions: z.string().trim().min(10).max(60_000),
      memberSlugs: z.array(z.string().trim().min(1).max(120)).min(1).max(20),
      pruneMemberInstructions: z.boolean().optional().default(true),
    })
    const parsed = schema.safeParse(req.body)
    if (!parsed.success) {
      sendRedactedJson(res, 400, { error: parsed.error.issues[0]?.message ?? 'Nieprawidłowe parametry konsolidacji skilli.' })
      return
    }
    try {
      const caller = (req as unknown as Request & { caller: AuthenticatedCaller }).caller
      const outcome = await stores.skillPruning.consolidate(stores.skills, stores.optimizationJournal, {
        ...parsed.data,
        author: caller.label,
      })
      hub.publish('optimization_journal_updated', {
        action: 'skill_pruned',
        sharedSkillSlug: outcome.sharedSkill.slug,
        totalSavedTokens: outcome.totalSavedTokens,
      })
      sendRedactedJson(res, 201, outcome)
    } catch (error: any) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })

  // --- Agent Profiler (Real-Time Redundancy & Skill Refactoring) ---
  app.get('/api/profiler/report', requireScope('traces:read'), async (req, res) => {
    const runId = typeof req.query.runId === 'string' && req.query.runId.trim() ? req.query.runId.trim() : null
    const sessionId = typeof req.query.sessionId === 'string' && req.query.sessionId.trim() ? req.query.sessionId.trim() : null
    const limitRaw = typeof req.query.limitRuns === 'string' ? Number.parseInt(req.query.limitRuns, 10) : 80
    const limitRuns = Number.isFinite(limitRaw) ? Math.max(10, Math.min(limitRaw, 200)) : 80
    try {
      const { analyzeAgentExecutionPatterns } = await import('../../../agent-env-mcp-server/src/lib/profiler.js')
      const report = await analyzeAgentExecutionPatterns(
        { traces: stores.traces, runs: stores.runs, skills: stores.skills },
        { runId, sessionId, limitRuns, access: ownerAccessFor(req) },
      )
      sendRedactedJson(res, 200, report)
    } catch (error: any) {
      sendRedactedJson(res, 500, { error: describeError(error) })
    }
  })

  app.post('/api/profiler/apply', requireScope('admin'), requireOperatorRole, async (req, res) => {
    const schema = z.object({
      kind: z.enum(['extract_skill', 'refactor_skill', 'cache_memory_rule', 'retry_guard']),
      targetName: z.string().trim().min(1).max(160),
      title: z.string().trim().min(2).max(200),
      rationale: z.string().trim().min(2).max(1200),
      proposedDescription: z.string().max(400).optional(),
      proposedContent: z.string().trim().min(5).max(100_000),
      sourcePatternId: z.string().max(80).optional(),
      affectedRunIds: z.array(z.string().max(80)).max(20).optional(),
    })
    const parsed = schema.safeParse(req.body)
    if (!parsed.success) {
      sendRedactedJson(res, 400, { error: parsed.error.issues[0]?.message ?? 'Nieprawidłowe dane propozycji optymalizacji.' })
      return
    }
    try {
      const caller = (req as unknown as Request & { caller: AuthenticatedCaller }).caller
      const { applyProfilerSuggestion } = await import('../../../agent-env-mcp-server/src/lib/profiler.js')
      const result = await applyProfilerSuggestion(
        { skills: stores.skills, memory: stores.memory, graph: stores.graph },
        parsed.data,
        caller.label,
      )
      if (result.appliedKind === 'skill' && ((await __lazy_5()).isGeminiConfigured)()) {
        const savedSkill = await stores.skills.read(result.target)
        if (savedSkill) {
          void ((await __lazy_5()).indexEntityEmbedding)(stores, {
            kind: 'skill',
            id: savedSkill.slug,
            title: savedSkill.name,
            excerpt: savedSkill.description,
            text: `${savedSkill.name}\n${savedSkill.description}\n${savedSkill.instructions}`,
          }).catch(() => undefined)
        }
      }
      hub.publish('profiler_updated', {
        appliedKind: result.appliedKind,
        target: result.target,
        versionId: result.versionId,
      })
      await stores.snapshots
        .createCheckpoint(
          { memory: stores.memory, graph: stores.graph, skills: stores.skills },
          {
            label: `Optymalizacja Profilera: ${parsed.data.title}`,
            milestone: 'skill_evolved',
            triggeredBy: caller.label,
            skillSlug: result.appliedKind === 'skill' ? result.target : null,
          },
        )
        .then((snap: any) => {
          if (snap.created) {
            hub.publish('snapshot_created', {
              snapshotId: snap.snapshot.id,
              milestone: 'skill_evolved',
              stateRootHash: snap.snapshot.envelope.stateRootHash,
            })
          }
        })
        .catch(() => undefined)
      sendRedactedJson(res, result.created ? 201 : 200, result)
    } catch (error: any) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })

  app.post('/api/profiler/estimate-cost', requireScope('traces:read'), async (req, res) => {
    const schema = z.object({
      prompt: z.string().trim().min(4, 'Opisz proponowane zadanie (min. 4 znaki).').max(15_000),
      skillSlug: z.string().max(120).nullable().optional(),
      allowedToolGroups: z.array(z.string().max(40)).max(25).optional(),
      maxSteps: z.number().int().min(1).max(30).optional(),
      maxTokenBudget: z.number().int().min(1000).max(250_000).optional(),
      model: z.string().max(120).nullable().optional(),
    })
    const parsed = schema.safeParse(req.body)
    if (!parsed.success) {
      sendRedactedJson(res, 400, { error: parsed.error.issues[0]?.message ?? 'Nieprawidłowe dane estymacji kosztów.' })
      return
    }
    try {
      const requestedGroups = parsed.data.allowedToolGroups ?? ['environment', 'files', 'memory', 'skills', 'graph', 'tasks']
      const toolSchemaCount = TOOL_GROUPS.filter((g: any) => requestedGroups.includes(g.group)).reduce(
        (sum: any, g: any) => sum + g.tools.length,
        0,
      )
      const { estimateTaskCost } = await import('../../../agent-env-mcp-server/src/lib/profiler.js')
      const estimate = await estimateTaskCost(
        { runs: stores.runs, traces: stores.traces, skills: stores.skills },
        {
          ...parsed.data,
          toolSchemaCount: toolSchemaCount || undefined,
        },
        ownerAccessFor(req),
      )
      sendRedactedJson(res, 200, estimate)
    } catch (error: any) {
      sendRedactedJson(res, 500, { error: describeError(error) })
    }
  })

  // --- Agent Timeline Debugger ---
  app.get('/api/timeline/sessions', requireScope('traces:read'), async (req, res) => {
    const limitRaw = typeof req.query.limit === 'string' ? Number.parseInt(req.query.limit, 10) : 40
    const limit = Number.isFinite(limitRaw) ? Math.max(1, Math.min(limitRaw, 100)) : 40
    try {
      const { listTimelineSessions } = await loadTimelineDebugger()
      const sessions = await listTimelineSessions(stores, limit, ownerAccessFor(req))
      sendRedactedJson(res, 200, { sessions })
    } catch (error: any) {
      sendRedactedJson(res, 500, { error: describeError(error) })
    }
  })

  app.get('/api/timeline/sessions/:id', requireScope('traces:read'), async (req, res) => {
    try {
      const { buildAgentTimelineDetail } = await loadTimelineDebugger()
      const detail = await buildAgentTimelineDetail(stores, req.params.id!, ownerAccessFor(req))
      if (!detail) {
        sendRedactedJson(res, 404, { error: `Nie znaleziono sesji ani przebiegu "${req.params.id}".` })
        return
      }
      sendRedactedJson(res, 200, detail)
    } catch (error: any) {
      sendRedactedJson(res, 500, { error: describeError(error) })
    }
  })

  // --- Real-Time Dual-Agent Collaboration ---
  app.get('/api/collaborations', requireScope('traces:read'), requireOperatorRole, async (_req, res) => {
    const sessions = await collabStore.list(50)
    sendRedactedJson(res, 200, { sessions })
  })

  app.get('/api/collaborations/:id', requireScope('traces:read'), requireOperatorRole, async (req, res) => {
    const session = await collabStore.get(req.params.id!)
    if (!session) {
      sendRedactedJson(res, 404, { error: `Nie znaleziono sesji współpracy "${req.params.id}".` })
      return
    }
    const approvals = await stores.policies.listApprovals({ sessionId: session.sessionId })
    sendRedactedJson(res, 200, { session, approvals })
  })

  app.post('/api/collaborations', requireScope('admin'), requireOperatorRole, async (req, res) => {
    const agentSpecSchema = z.object({
      name: z.string().trim().min(2).max(60),
      role: z.string().trim().min(2).max(100),
      personaPrompt: z.string().trim().min(5).max(2000),
      skillSlug: z.string().max(120).nullable().default(null),
      providerId: z.string().max(120).nullable().default(null),
      model: z.string().max(120).nullable().default(null),
    })
    const schema = z.object({
      title: z.string().trim().min(3).max(180),
      problemPrompt: z.string().trim().min(6).max(12_000),
      agentAlpha: agentSpecSchema,
      agentBeta: agentSpecSchema,
      allowedToolGroups: z.array(z.string().max(40)).max(25).optional(),
      maxRounds: z.number().int().min(1).max(8).default(2),
      maxTokenBudget: z.number().int().min(2000).max(200_000).default(36_000),
    })
    const parsed = schema.safeParse(req.body)
    if (!parsed.success) {
      sendRedactedJson(res, 400, { error: parsed.error.issues[0]?.message ?? 'Nieprawidłowa konfiguracja sesji współpracy.' })
      return
    }
    try {
      const caller = (req as unknown as Request & { caller: AuthenticatedCaller }).caller
      const session = await collabRunner.startCollaboration({
        ...parsed.data,
        createdBy: caller.label,
      })
      sendRedactedJson(res, 201, { session })
    } catch (error: any) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })

  app.post('/api/collaborations/:id/message', requireScope('admin'), requireOperatorRole, async (req, res) => {
    const schema = z.object({
      message: z.string().trim().min(2).max(2000),
    })
    const parsed = schema.safeParse(req.body)
    if (!parsed.success) {
      sendRedactedJson(res, 400, { error: 'Wpisz wiadomość dla współpracujących agentów (min. 2 znaki).' })
      return
    }
    try {
      const caller = (req as unknown as Request & { caller: AuthenticatedCaller }).caller
      const session = await collabStore.enqueueOperatorMessage(req.params.id!, parsed.data.message, caller.label)
      await stores.interactionLogs.record({
        collaborationId: session.id,
        sessionId: session.sessionId,
        round: session.currentRound || 1,
        turnIndex: session.turns.at(-1)?.index ?? null,
        fromAgent: caller.label,
        toAgent: `${session.agentAlpha.name} & ${session.agentBeta.name}`,
        speakerRole: 'operator',
        kind: 'operator_note',
        content: parsed.data.message,
        source: 'collab_runner',
      })
      hub.publish('collab_updated', { collabId: session.id, operatorNote: true })
      hub.publish('interaction_log_updated', { collaborationId: session.id })
      sendRedactedJson(res, 200, { session })
    } catch (error: any) {
      sendRedactedJson(res, 404, { error: describeError(error) })
    }
  })

  app.post('/api/collaborations/:id/cancel', requireScope('admin'), requireOperatorRole, async (req, res) => {
    try {
      const session = await collabRunner.requestCancel(req.params.id!)
      sendRedactedJson(res, 200, { session })
    } catch (error: any) {
      sendRedactedJson(res, 404, { error: describeError(error) })
    }
  })

  // --- Agent Interaction Log (Multi-Agent Dialogue & Task Partitioning Audit) ---
  app.get('/api/interaction-logs', requireScope('traces:read'), requireOperatorRole, async (req, res) => {
    try {
      const collaborationId =
        typeof req.query.collaborationId === 'string' && req.query.collaborationId.trim()
          ? req.query.collaborationId.trim()
          : undefined
      const projectId =
        typeof req.query.projectId === 'string' && req.query.projectId.trim()
          ? req.query.projectId.trim()
          : undefined
      const speaker =
        typeof req.query.speaker === 'string' && req.query.speaker.trim() ? req.query.speaker.trim() : undefined
      const kind = typeof req.query.kind === 'string' && req.query.kind.trim() ? req.query.kind.trim() : undefined
      const search = typeof req.query.q === 'string' && req.query.q.trim() ? req.query.q.trim() : undefined
      const limitRaw = typeof req.query.limit === 'string' ? Number.parseInt(req.query.limit, 10) : 200
      const limit = Number.isFinite(limitRaw) ? Math.max(1, Math.min(limitRaw, 500)) : 200

      const result = await stores.interactionLogs.query({
        collaborations: collabStore,
        orchestrator: stores.orchestrator,
        collaborationId,
        projectId,
        speaker,
        kind,
        search,
        limit,
      })
      sendRedactedJson(res, 200, result)
    } catch (error: any) {
      sendRedactedJson(res, 500, { error: describeError(error) })
    }
  })

  // --- Dojo Task Scheduler Service (Persistent Cron / Offline Orchestrator Execution) ---
  app.get('/api/dojo-scheduler/tasks', requireScope('traces:read'), requireOperatorRole, async (req, res) => {
    try {
      const projectId =
        typeof req.query.projectId === 'string' && req.query.projectId.trim()
          ? req.query.projectId.trim()
          : undefined
      const [all, projects, skills, inferenceState] = await Promise.all([
        stores.dojoScheduler.listAll(projectId),
        stores.orchestrator.listProjects(),
        stores.skills.list(),
        stores.inference.list(),
      ])
      sendRedactedJson(res, 200, {
        tasks: all.tasks,
        executions: all.executions,
        schedulerLoopActive: dojoSchedulerService.isLoopActive(),
        activeUiClients: getActiveSseClients(),
        orchestratorProjects: projects.map((p: any) => ({
          id: p.id,
          name: p.name,
          status: p.status,
          workstreams: p.workstreams.map((w: any) => ({ id: w.id, agentId: w.agentId, agentName: w.agentName })),
        })),
        skills: skills.map((s: any) => ({ slug: s.slug, name: s.name })),
        providers: inferenceState.providers.map((p: any) => ({ id: p.id, name: p.name, defaultModel: p.defaultModel })),
      })
    } catch (error: any) {
      sendRedactedJson(res, 500, { error: describeError(error) })
    }
  })

  app.post('/api/dojo-scheduler/tasks', requireScope('admin'), requireOperatorRole, async (req, res) => {
    const schema = z.object({
      name: z.string().trim().min(2).max(120),
      description: z.string().max(500).optional().nullable(),
      cronExpr: z.string().max(60).optional().nullable(),
      intervalMinutes: z.number().int().min(1).max(10_080).default(30),
      enabled: z.boolean().default(true),
      prompt: z.string().trim().min(6).max(8000),
      skillSlug: z.string().max(120).optional().nullable(),
      allowedToolGroups: z.array(z.string().max(40)).max(25).optional(),
      maxSteps: z.number().int().min(2).max(30).default(8),
      maxTokenBudget: z.number().int().min(1000).max(150_000).default(24_000),
      providerId: z.string().max(120).optional().nullable(),
      model: z.string().max(120).optional().nullable(),
      projectId: z.string().max(80).optional().nullable(),
      workstreamId: z.string().max(80).optional().nullable(),
      priority: z.enum(['critical', 'high', 'normal', 'low']).default('normal'),
      catchUpMissedRuns: z.boolean().default(true),
      nextRunAtOverride: z.string().optional().nullable(),
    })
    const parsed = schema.safeParse(req.body ?? {})
    if (!parsed.success) {
      sendRedactedJson(res, 400, { error: parsed.error.issues[0]?.message ?? 'Nieprawidłowa definicja harmonogramu Dojo.' })
      return
    }
    try {
      if (parsed.data.projectId) {
        const proj = await stores.orchestrator.getProject(parsed.data.projectId)
        if (!proj) {
          sendRedactedJson(res, 404, { error: `Nie znaleziono projektu orkiestratora "${parsed.data.projectId}".` })
          return
        }
      }
      const caller = (req as unknown as Request & { caller: AuthenticatedCaller }).caller
      const task = await stores.dojoScheduler.createTask({
        ...parsed.data,
        registeredByAgent: caller.label,
      })
      hub.publish('dojo_schedule_updated', { action: 'task_created', taskId: task.id })
      sendRedactedJson(res, 201, { task })
    } catch (error: any) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })

  app.patch('/api/dojo-scheduler/tasks/:id', requireScope('admin'), requireOperatorRole, async (req, res) => {
    const schema = z.object({
      enabled: z.boolean().optional(),
      cronExpr: z.string().max(60).optional().nullable(),
      intervalMinutes: z.number().int().min(1).max(10_080).optional(),
      priority: z.enum(['critical', 'high', 'normal', 'low']).optional(),
      projectId: z.string().max(80).optional().nullable(),
      workstreamId: z.string().max(80).optional().nullable(),
      prompt: z.string().min(6).max(8000).optional(),
    })
    const parsed = schema.safeParse(req.body ?? {})
    if (!parsed.success) {
      sendRedactedJson(res, 400, { error: parsed.error.issues[0]?.message ?? 'Nieprawidłowa aktualizacja harmonogramu Dojo.' })
      return
    }
    try {
      const task = await stores.dojoScheduler.updateTask(req.params.id!, parsed.data)
      hub.publish('dojo_schedule_updated', { action: 'task_updated', taskId: task.id })
      sendRedactedJson(res, 200, { task })
    } catch (error: any) {
      sendRedactedJson(res, 404, { error: describeError(error) })
    }
  })

  app.post('/api/dojo-scheduler/tasks/:id/trigger', requireScope('admin'), requireOperatorRole, async (req, res) => {
    try {
      const outcome = await dojoSchedulerService.triggerTaskNow(req.params.id!, 'manual_ui')
      sendRedactedJson(res, 200, outcome)
    } catch (error: any) {
      sendRedactedJson(res, 404, { error: describeError(error) })
    }
  })

  app.post('/api/dojo-scheduler/tick', requireScope('admin'), requireOperatorRole, async (_req, res) => {
    try {
      const outcome = await dojoSchedulerService.tickDueTasks(Date.now(), 'cron_tick')
      sendRedactedJson(res, 200, outcome)
    } catch (error: any) {
      sendRedactedJson(res, 500, { error: describeError(error) })
    }
  })

  app.delete('/api/dojo-scheduler/tasks/:id', requireScope('admin'), requireOperatorRole, async (req, res) => {
    try {
      const outcome = await stores.dojoScheduler.deleteTask(req.params.id!)
      hub.publish('dojo_schedule_updated', { action: 'task_deleted', taskId: outcome.id })
      sendRedactedJson(res, 200, outcome)
    } catch (error: any) {
      sendRedactedJson(res, 404, { error: describeError(error) })
    }
  })

  // ============================================================================
  // Interactive Skill Builder (Live Sandbox Tool Parameter Validation)
  // ============================================================================
  app.get('/api/skills/skill-builder', requireScope('traces:read'), async (_req, res) => {
    try {
      const overview = await stores.coordinationHub.getSkillBuilderOverviewReport({
        sandboxes: stores.sandboxes,
      })
      sendRedactedJson(res, 200, { overview })
    } catch (error: any) {
      sendRedactedJson(res, 500, { error: describeError(error) })
    }
  })

  app.post('/api/skills/skill-builder/validate-sandbox', requireScope('admin'), requireOperatorRole, async (req, res) => {
    const paramSchema = z.object({
      name: z.string().min(1).max(80),
      type: z.enum(['string', 'number', 'boolean', 'path_in_sandbox', 'json_object', 'enum']),
      required: z.boolean(),
      description: z.string().max(300),
      defaultValue: z.string().max(300).optional(),
      enumValues: z.array(z.string().max(120)).optional(),
      minNumber: z.number().optional(),
      maxNumber: z.number().optional(),
      patternRegex: z.string().max(200).optional(),
      disallowPathTraversal: z.boolean().optional(),
      disallowShellMetachars: z.boolean().optional(),
    })
    const schema = z.object({
      templateId: z.string().max(120).optional(),
      skillSlug: z.string().min(1).max(120),
      skillTitle: z.string().min(1).max(160),
      toolName: z.string().min(1).max(120),
      sandboxId: z.string().max(120).optional(),
      executionMode: z.enum(['js-vm', 'program-args', 'guarded-shell']).optional(),
      parameters: z.array(paramSchema).optional(),
      testArgs: z.record(z.string(), z.unknown()).optional(),
      runNegativeSecurityProbe: z.boolean().optional(),
      commitVerifiedSkill: z.boolean().optional(),
    })
    const parsed = schema.safeParse(req.body ?? {})
    if (!parsed.success) {
      sendRedactedJson(res, 400, {
        error: parsed.error.issues[0]?.message ?? 'Nieprawidłowe parametry walidacji Skill Buildera w piaskownicy.',
      })
      return
    }
    try {
      const validation = await stores.coordinationHub.validateAndTestSkillInLiveSandbox(
        {
          sandboxes: stores.sandboxes,
          skills: stores.skills,
        },
        {
          templateId: parsed.data.templateId,
          skillSlug: parsed.data.skillSlug,
          skillTitle: parsed.data.skillTitle,
          toolName: parsed.data.toolName,
          sandboxId: parsed.data.sandboxId,
          executionMode: parsed.data.executionMode,
          parameters: parsed.data.parameters,
          testArgs: parsed.data.testArgs ?? {},
          runNegativeSecurityProbe: parsed.data.runNegativeSecurityProbe,
          commitVerifiedSkill: parsed.data.commitVerifiedSkill,
        },
      )
      hub.publish('agent_state_sync', {
        action: 'skill_builder_validated',
        sessionId: validation.sessionId,
        skillSlug: validation.skillSlug,
        status: validation.status,
        committedToSkillStore: validation.committedToSkillStore,
      })
      const overview = await stores.coordinationHub.getSkillBuilderOverviewReport({
        sandboxes: stores.sandboxes,
      })
      sendRedactedJson(res, 200, { validation, overview })
    } catch (error: any) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })
}
