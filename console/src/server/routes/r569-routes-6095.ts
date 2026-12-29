/* R569: route group moved out of server.ts; registered during app creation. */
import type { Express } from 'express'
import type { AuthenticatedCaller } from '../../../server.js'
import type { Request, Response, RequestHandler, NextFunction } from 'express'
import type { ImprovementCategory as ImprovementCategory } from '../../../agent-env-mcp-server/src/store/continuous-improvement.js'
import type { ImprovementDecision as ImprovementDecision } from '../../../agent-env-mcp-server/src/store/continuous-improvement.js'
import type { Client as Client } from '@modelcontextprotocol/client'

export interface R569Deps {
  app?: Express
  InMemoryTransport: any
  OobApprovalStore: any
  __lazy_2: any
  __lazy_3: any
  approvalsOutOfBandEnabled: any
  buildMcpServerInstance: any
  consentDenial: any
  continuousImprovementDeps: any
  createMcpClient: any
  describeError: any
  hub: any
  newSessionId: any
  notifyToolsListChanged: any
  oobApprovalsFileFor: any
  recordConfigAudit: any
  requireAdminScope: any
  requireOperatorRole: any
  requireScope: any
  sendRedactedJson: any
  stores: import('../../../agent-env-mcp-server/src/runtime.js').UnifiedStores
  z: typeof import('zod').z
}

export function register(app: Express, deps: R569Deps): void {
  const {
    InMemoryTransport,
    OobApprovalStore,
    __lazy_2,
    __lazy_3,
    approvalsOutOfBandEnabled,
    buildMcpServerInstance,
    consentDenial,
    continuousImprovementDeps,
    createMcpClient,
    describeError,
    hub,
    newSessionId,
    notifyToolsListChanged,
    oobApprovalsFileFor,
    recordConfigAudit,
    requireAdminScope,
    requireOperatorRole,
    requireScope,
    sendRedactedJson,
    stores,
    z,
  } = deps

  app.get('/api/continuous-improvement/report', requireScope('admin'), async (_req, res) => {
    try {
      const deps = continuousImprovementDeps()
      const report = await ((await __lazy_3()).collectKpiReport)(deps)
      sendRedactedJson(res, 200, {
        ...report,
        markdown: ((await __lazy_2()).renderContinuousImprovementReport)(report),
        experiments: await stores.continuousImprovement.list({ limit: 100 }),
      })
    } catch (error: any) {
      sendRedactedJson(res, 500, { error: describeError(error), code: 'CONTINUOUS_IMPROVEMENT_REPORT_UNAVAILABLE' })
    }
  })

  app.get('/api/continuous-improvement/experiments', requireScope('admin'), async (req, res) => {
    try {
      const rawCategory = typeof req.query.category === 'string' ? req.query.category.trim() : ''
      const rawStatus = typeof req.query.status === 'string' ? req.query.status.trim() : ''
      if (rawCategory && !(((await __lazy_2()).IMPROVEMENT_CATEGORIES) as readonly string[]).includes(rawCategory)) {
        sendRedactedJson(res, 400, { error: `Unknown category: ${rawCategory}` })
        return
      }
      if (rawStatus && !(((await __lazy_2()).IMPROVEMENT_DECISIONS) as readonly string[]).includes(rawStatus)) {
        sendRedactedJson(res, 400, { error: `Unknown status: ${rawStatus}` })
        return
      }
      const rawLimit = typeof req.query.limit === 'string' ? Number.parseInt(req.query.limit, 10) : 50
      const limit = Number.isFinite(rawLimit) ? Math.min(Math.max(rawLimit, 1), 500) : 50
      const experiments = await stores.continuousImprovement.list({
        ...(rawCategory ? { category: rawCategory as ImprovementCategory } : {}),
        ...(rawStatus ? { status: rawStatus as ImprovementDecision } : {}),
        limit,
      })
      sendRedactedJson(res, 200, { count: experiments.length, experiments })
    } catch (error: any) {
      sendRedactedJson(res, 500, { error: describeError(error) })
    }
  })

  app.post('/api/continuous-improvement/cycle', requireScope('admin'), requireOperatorRole, async (req, res) => {
    try {
      const parsed = z.object({ limit: z.number().int().min(1).max(3).optional() }).safeParse(req.body ?? {})
      if (!parsed.success) {
        sendRedactedJson(res, 400, { error: parsed.error.issues.map((issue: any) => issue.message).join('; ') })
        return
      }
      const input = await ((await __lazy_3()).collectCycleInput)(continuousImprovementDeps())
      const result = ((await __lazy_2()).buildCycleProposals)(input, parsed.data.limit ?? 3)
      sendRedactedJson(res, 200, { ok: true, ...result })
    } catch (error: any) {
      sendRedactedJson(res, 500, { error: describeError(error), code: 'CONTINUOUS_IMPROVEMENT_CYCLE_UNAVAILABLE' })
    }
  })

  // --- Agent Pattern Analyzer & Macro-Tools ---
  app.get('/api/pattern-analyzer', requireScope('traces:read'), requireAdminScope, async (_req, res) => {
    try {
      const report = await stores.patternAnalyzer.analyze(stores.traces, stores.runs)
      sendRedactedJson(res, 200, report)
    } catch (error: any) {
      sendRedactedJson(res, 500, { error: describeError(error) })
    }
  })

  app.post('/api/pattern-analyzer/macros', requireScope('admin'), requireOperatorRole, async (req, res) => {
    const schema = z.object({
      patternId: z.string().max(80).nullable().optional(),
      macroName: z.string().trim().min(3).max(80).optional(),
      name: z.string().trim().min(3).max(80).optional(),
      title: z.string().trim().min(2).max(160).optional(),
      description: z.string().trim().min(4).max(800).optional(),
      sequence: z.array(z.string().trim().min(1).max(80)).min(2).max(10).optional(),
      steps: z
        .array(
          z.object({
            stepIndex: z.number().int().min(1).max(10),
            toolName: z.string().trim().min(1).max(80),
            argsTemplate: z.record(z.string(), z.unknown()).default({}),
            description: z.string().max(300).default(''),
          }),
        )
        .min(2)
        .max(10)
        .optional(),
      parameters: z
        .array(
          z.object({
            name: z.string().trim().min(1).max(60),
            type: z.enum(['string', 'number', 'boolean']),
            required: z.boolean().default(false),
            description: z.string().max(240).default(''),
            defaultValue: z.union([z.string(), z.number(), z.boolean()]).optional(),
          }),
        )
        .max(12)
        .optional(),
      latencyBeforeMs: z.number().int().min(50).max(120_000).optional(),
      latencyAfterMs: z.number().int().min(10).max(120_000).optional(),
      tokenSavingsPerCall: z.number().int().min(10).max(50_000).optional(),
    })
    const parsed = schema.safeParse(req.body)
    if (!parsed.success) {
      sendRedactedJson(res, 400, { error: parsed.error.issues[0]?.message ?? 'Nieprawidłowa specyfikacja Macro-Toola.' })
      return
    }
    try {
      const caller = (req as unknown as Request & { caller: AuthenticatedCaller }).caller
      let resolvedMacroName = parsed.data.macroName ?? parsed.data.name
      let resolvedTitle = parsed.data.title
      let resolvedDescription = parsed.data.description
      let resolvedSequence = parsed.data.sequence
      let resolvedSteps = parsed.data.steps
      let resolvedParams = parsed.data.parameters
      let resolvedLatBefore = parsed.data.latencyBeforeMs
      let resolvedLatAfter = parsed.data.latencyAfterMs
      let resolvedTokenSavings = parsed.data.tokenSavingsPerCall

      if (parsed.data.patternId && (!resolvedSteps || !resolvedSequence)) {
        const report = await stores.patternAnalyzer.analyze(stores.traces, stores.runs)
        const pattern = report.patterns.find((p: any) => p.id === parsed.data.patternId)
        if (!pattern) {
          sendRedactedJson(res, 404, { error: `Nie znaleziono wzorca sekwencji "${parsed.data.patternId}".` })
          return
        }
        resolvedMacroName = resolvedMacroName ?? pattern.proposedMacro.macroName
        resolvedTitle = resolvedTitle ?? pattern.proposedMacro.title
        resolvedDescription = resolvedDescription ?? pattern.proposedMacro.description
        resolvedSequence = resolvedSequence ?? pattern.sequence
        resolvedSteps = resolvedSteps ?? pattern.proposedMacro.steps
        resolvedParams = resolvedParams ?? pattern.proposedMacro.parameters
        resolvedLatBefore = resolvedLatBefore ?? pattern.avgSequentialLatencyMs
        resolvedLatAfter = resolvedLatAfter ?? pattern.estimatedMacroLatencyMs
        resolvedTokenSavings = resolvedTokenSavings ?? pattern.estimatedTokenSavingsPerCall
      }

      if (!resolvedMacroName || !resolvedTitle || !resolvedDescription || !resolvedSequence || !resolvedSteps) {
        sendRedactedJson(res, 400, { error: 'Podaj patternId lub pełną specyfikację Macro-Toola (macroName, title, sequence, steps).' })
        return
      }

      const macro = await stores.patternAnalyzer.promoteMacroTool(
        {
          patternId: parsed.data.patternId,
          macroName: resolvedMacroName,
          title: resolvedTitle,
          description: resolvedDescription,
          sequence: resolvedSequence,
          steps: resolvedSteps,
          parameters: resolvedParams,
          latencyBeforeMs: resolvedLatBefore,
          latencyAfterMs: resolvedLatAfter,
          tokenSavingsPerCall: resolvedTokenSavings,
          author: caller.label,
        },
        {
          workflows: stores.workflows,
          optimizationJournal: stores.optimizationJournal,
        },
      )
      hub.publish('optimization_journal_updated', {
        action: 'macro_promoted',
        macroId: macro.id,
        macroName: macro.macroName,
      })
      notifyToolsListChanged()
      sendRedactedJson(res, 201, { macro })
    } catch (error: any) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })

  app.post('/api/pattern-analyzer/macros/:id/execute', requireScope('admin'), requireOperatorRole, async (req, res) => {
    const schema = z.object({
      args: z.record(z.string(), z.unknown()).optional().default({}),
      sessionId: z.string().max(120).optional(),
    })
    const parsed = schema.safeParse(req.body ?? {})
    if (!parsed.success) {
      sendRedactedJson(res, 400, { error: 'Nieprawidłowe argumenty wywołania Macro-Toola.' })
      return
    }
    const caller = (req as unknown as Request & { caller: AuthenticatedCaller }).caller
    const sessionId = parsed.data.sessionId?.trim() || `macro_${newSessionId()}`
    let client: Client | null = null
    let closeServer: (() => Promise<void>) | null = null
    try {
      const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair()
      const { server } = buildMcpServerInstance(stores, {
        sessionId,
        agent: `macro:${caller.label}`,
        enforcePolicyGates: true,
        onApprovalRequired: (approvalId: any, tool: any, reason: any) => {
          hub.publish('approval_updated', { approvalId, tool, status: 'pending', reason })
        },
      })
      await server.connect(serverTransport)
      closeServer = () => server.close()
      client = await createMcpClient({ name: 'macro-tool-executor', version: stores.config.version })
      await client!.connect(clientTransport)

      const outcome = await stores.patternAnalyzer.executeMacroTool(
        req.params.id!,
        parsed.data.args,
        async (toolName: any, toolArgs: any) => {
          const result = await client!.callTool({
            name: toolName,
            arguments: toolArgs,
          })
          const text = Array.isArray(result.content)
            ? result.content.map((c) => (typeof c === 'object' && c && 'text' in c ? String(c.text) : '')).join('\n')
            : ''
          return {
            isError: Boolean(result.isError),
            output: text,
          }
        },
      )
      sendRedactedJson(res, 200, { outcome })
    } catch (error: any) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    } finally {
      await client?.close().catch(() => undefined)
      await closeServer?.().catch(() => undefined)
    }
  })

  app.delete('/api/pattern-analyzer/macros/:id', requireScope('admin'), requireOperatorRole, async (req, res) => {
    try {
      const removed = await stores.patternAnalyzer.deleteMacro(req.params.id!)
      if (removed) notifyToolsListChanged()
      sendRedactedJson(res, removed ? 200 : 404, { removed })
    } catch (error: any) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })

  // --- Executive FinOps ROI & Purchase Justification Ledger + Cross-Agent Semantic Tool Cache ---
  app.get('/api/roi/business-case', requireScope('traces:read'), requireAdminScope, async (_req, res) => {
    try {
      const report = await stores.roiEngine.buildBusinessCaseReport({
        traces: stores.traces,
        runs: stores.runs,
        artifacts: stores.artifacts,
        optimizationJournal: stores.optimizationJournal,
        patternAnalyzer: stores.patternAnalyzer,
        goals: stores.goals,
      })
      sendRedactedJson(res, 200, report)
    } catch (error: any) {
      sendRedactedJson(res, 500, { error: describeError(error) })
    }
  })

  app.patch('/api/roi/config', requireScope('admin'), requireOperatorRole, async (req, res) => {
    const schema = z.object({
      teamSizeSeats: z.number().int().min(1).max(500).optional(),
      engineerHourlyRateUsd: z.number().int().min(15).max(500).optional(),
      monthlyLicenseCostUsd: z.number().int().min(10).max(50_000).optional(),
      blendedTokenCostPer1MUsd: z.number().min(0.2).max(100).optional(),
      cacheTtlSeconds: z.number().int().min(30).max(86_400).optional(),
      semanticMatchThreshold: z.number().min(0.4).max(1).optional(),
    })
    const parsed = schema.safeParse(req.body ?? {})
    if (!parsed.success) {
      sendRedactedJson(res, 400, { error: parsed.error.issues[0]?.message ?? 'Nieprawidłowe parametry finansowe ROI.' })
      return
    }
    try {
      await stores.roiEngine.updateConfig(parsed.data)
      await recordConfigAudit(req, {
        category: 'limit',
        action: 'update',
        target: 'roi.config',
        before: null,
        after: parsed.data,
      })
      const report = await stores.roiEngine.buildBusinessCaseReport({
        traces: stores.traces,
        runs: stores.runs,
        artifacts: stores.artifacts,
        optimizationJournal: stores.optimizationJournal,
        patternAnalyzer: stores.patternAnalyzer,
        goals: stores.goals,
      })
      sendRedactedJson(res, 200, report)
    } catch (error: any) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })

  app.post('/api/roi/cache/store', requireScope('admin'), requireOperatorRole, async (req, res) => {
    const schema = z.object({
      toolName: z.string().trim().min(1).max(80),
      args: z.record(z.string(), z.unknown()).optional().default({}),
      output: z.string().min(1).max(16_000),
      producerAgent: z.string().max(64).optional(),
      sessionId: z.string().max(120).optional(),
      estimatedLatencyMs: z.number().int().min(10).max(120_000).optional(),
      ttlSeconds: z.number().int().min(30).max(86_400).optional(),
      tags: z.array(z.string().max(40)).max(8).optional(),
    })
    const parsed = schema.safeParse(req.body ?? {})
    if (!parsed.success) {
      sendRedactedJson(res, 400, { error: parsed.error.issues[0]?.message ?? 'Nieprawidłowe dane wpisu cache.' })
      return
    }
    try {
      const caller = (req as unknown as Request & { caller: AuthenticatedCaller }).caller
      const entry = await stores.roiEngine.storeCacheEntry({
        ...parsed.data,
        producerAgent: parsed.data.producerAgent ?? caller.label,
      })
      sendRedactedJson(res, 201, { entry })
    } catch (error: any) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })

  app.post('/api/roi/cache/lookup', requireScope('traces:read'), async (req, res) => {
    const schema = z.object({
      toolName: z.string().trim().min(1).max(80),
      args: z.record(z.string(), z.unknown()).optional().default({}),
      intentQuery: z.string().max(300).optional(),
      consumerAgent: z.string().max(64).optional(),
      allowSemanticMatch: z.boolean().optional().default(true),
    })
    const parsed = schema.safeParse(req.body ?? {})
    if (!parsed.success) {
      sendRedactedJson(res, 400, { error: parsed.error.issues[0]?.message ?? 'Nieprawidłowe parametry zapytania cache.' })
      return
    }
    try {
      const caller = (req as unknown as Request & { caller: AuthenticatedCaller }).caller
      const lookup = await stores.roiEngine.lookupCache({
        ...parsed.data,
        consumerAgent: parsed.data.consumerAgent ?? caller.label,
      })
      sendRedactedJson(res, 200, lookup)
    } catch (error: any) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })

  app.delete('/api/roi/cache', requireScope('admin'), requireOperatorRole, async (req, res) => {
    const id = typeof req.query.id === 'string' ? req.query.id : undefined
    const toolName = typeof req.query.toolName === 'string' ? req.query.toolName : undefined
    const tag = typeof req.query.tag === 'string' ? req.query.tag : undefined
    try {
      const result = await stores.roiEngine.invalidateCache({ id, toolName, tag })
      sendRedactedJson(res, 200, result)
    } catch (error: any) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })

  app.post('/api/roi/budget-guard', requireScope('traces:read'), async (req, res) => {
    const schema = z.object({
      taskDescription: z.string().trim().min(3).max(1000),
      plannedTools: z.array(z.string().max(80)).max(20).optional(),
      estimatedSteps: z.number().int().min(1).max(30).optional(),
      maxBudgetUsd: z.number().min(0.001).max(50).optional(),
      currentProfile: z.string().max(40).optional(),
    })
    const parsed = schema.safeParse(req.body ?? {})
    if (!parsed.success) {
      sendRedactedJson(res, 400, { error: parsed.error.issues[0]?.message ?? 'Nieprawidłowe parametry pre-flight budget guard.' })
      return
    }
    try {
      const evaluation = await stores.roiEngine.evaluateBudgetGuard(parsed.data, stores.patternAnalyzer)
      sendRedactedJson(res, 200, evaluation)
    } catch (error: any) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })

  // --- R114: Out-of-band approvals (SEP-2848) ---
  // R123: read-only fields `enabled` and `statusCounts` let the console show the
  // disabled state and per-status counts without changing the list/filter behavior.
  app.get('/api/consents/oob', requireScope('traces:read'), requireAdminScope, async (req, res) => {
    try {
      const store = new OobApprovalStore(oobApprovalsFileFor(stores.config.consentsFile))
      const status = typeof req.query.status === 'string' ? req.query.status : undefined
      const includeInactive = req.query.all === '1' || req.query.all === 'true'
      const allApprovals = await store.list({ includeInactive: true })
      const statusCounts = { pending: 0, approved: 0, rejected: 0, expired: 0, consumed: 0 }
      for (const item of allApprovals) {
        if (item.status in statusCounts) (statusCounts as Record<string, number>)[item.status] += 1
      }
      const approvals = status
        ? allApprovals.filter((item: any) => item.status === status)
        : includeInactive
          ? allApprovals
          : allApprovals.filter((item: any) => item.status === 'pending')
      sendRedactedJson(res, 200, {
        ok: true,
        enabled: approvalsOutOfBandEnabled(stores.config),
        approvals,
        statusCounts,
      })
    } catch (error: any) {
      sendRedactedJson(res, 500, { ok: false, error: describeError(error) })
    }
  })

  app.post('/api/consents/oob/:id/decide', requireScope('admin'), requireOperatorRole, async (req, res) => {
    const schema = z.object({
      decision: z.enum(['approved', 'rejected']),
      note: z.string().max(500).optional(),
    })
    const parsed = schema.safeParse(req.body)
    if (!parsed.success) {
      sendRedactedJson(res, 400, { error: 'invalid_arguments', code: 'INVALID_ARGUMENTS' })
      return
    }
    try {
      const store = new OobApprovalStore(oobApprovalsFileFor(stores.config.consentsFile), {
        onEvent: async (event: any) => {
          await stores.events.record(event).catch(() => undefined)
        },
      })
      const caller = (req as unknown as Request & { caller?: AuthenticatedCaller }).caller
      const result = await store.decide(req.params.id!, parsed.data.decision, caller?.label ?? 'operator', parsed.data.note ?? null)
      if (!result.ok) {
        const status = result.reason === 'not_found' ? 404 : result.reason === 'expired' ? 409 : 409
        const code = result.reason === 'not_found' ? 'APPROVAL_NOT_FOUND' : result.reason === 'expired' ? 'CONSENT_EXPIRED' : 'CONSENT_ALREADY_DECIDED'
        sendRedactedJson(res, status, {
          ok: false,
          code,
          reason: result.reason,
          approval: result.record,
          denial: consentDenial({
            reason: result.reason === 'expired' ? 'expired' : result.reason === 'not_found' ? 'approval_not_found' : 'consent_rejected',
            actionId: result.record?.action ?? 'unknown',
            paramsDigest: result.record?.digest ?? '',
            requestId: result.record?.id ?? null,
            status: result.record?.status === 'expired' ? 'expired' : undefined,
            requestable: true,
            retryable: false,
            approvable: false,
          }),
        })
        return
      }
      hub.publish('approval_updated', { approvalId: result.record.id, status: result.record.status })
      sendRedactedJson(res, 200, { ok: true, approval: result.record })
    } catch (error: any) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })
}
