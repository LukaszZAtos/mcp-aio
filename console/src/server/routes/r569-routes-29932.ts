/* R569: route group moved out of server.ts; registered during app creation. */
import type { Express } from 'express'
import type { Request, Response, RequestHandler, NextFunction } from 'express'
import type { CostForecastBudgetInput as CostForecastBudgetInput } from '../../../agent-env-mcp-server/src/lib/cost-forecast.js'

export interface R569Deps {
  app?: Express
  analyzeTraceAnomalies: any
  bridgePolicyStore: any
  describeError: any
  inspectToolOutput: any
  outputGuardrailStore: any
  recordConfigAudit: any
  requireAdminScope: any
  requireOperatorRole: any
  requireScope: any
  sendRedactedJson: any
  skillProvenanceStore: any
  stores: import('../../../agent-env-mcp-server/src/runtime.js').UnifiedStores
  teamMemoryGovernanceStore: any
  tokenLoopGuard: any
  toolHookStore: any
  z: typeof import('zod').z
}

export function register(app: Express, deps: R569Deps): void {
  const {
    analyzeTraceAnomalies,
    bridgePolicyStore,
    describeError,
    inspectToolOutput,
    outputGuardrailStore,
    recordConfigAudit,
    requireAdminScope,
    requireOperatorRole,
    requireScope,
    sendRedactedJson,
    skillProvenanceStore,
    stores,
    teamMemoryGovernanceStore,
    tokenLoopGuard,
    toolHookStore,
    z,
  } = deps

  app.get('/api/operator/loop-guard', requireScope('traces:read'), requireAdminScope, async (_req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    sendRedactedJson(res, 200, { ok: true, ...(await tokenLoopGuard.snapshot()) })
  })

  app.get('/api/operator/loop-guard/:tokenId', requireScope('traces:read'), requireAdminScope, async (req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    const status = await tokenLoopGuard.getStatus(req.params.tokenId!)
    sendRedactedJson(res, 200, { ok: true, status })
  })

  app.put('/api/operator/loop-guard/:tokenId', requireScope('admin'), requireOperatorRole, async (req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    const schema = z.object({
      enabled: z.boolean().optional(),
      windowMs: z.number().int().min(1000).max(3_600_000).optional(),
      maxIdenticalCallsInWindow: z.number().int().min(1).max(500).optional(),
      maxConsecutiveErrors: z.number().int().min(1).max(200).optional(),
      cooldownMs: z.number().int().min(1000).max(3_600_000).optional(),
    })
    const parsed = schema.safeParse(req.body ?? {})
    if (!parsed.success) {
      sendRedactedJson(res, 400, { ok: false, error: 'invalid-loop-guard-policy' })
      return
    }
    const beforePolicy = await tokenLoopGuard.getPolicy(req.params.tokenId!).catch(() => null)
    const policy = await tokenLoopGuard.setPolicy(req.params.tokenId!, parsed.data)
    await recordConfigAudit(req, {
      category: 'policy',
      action: 'update',
      target: `loop-guard:${req.params.tokenId!}`,
      before: beforePolicy,
      after: policy,
    })
    sendRedactedJson(res, 200, { ok: true, policy })
  })

  app.post('/api/operator/loop-guard/:tokenId/evaluate', requireScope('admin'), requireOperatorRole, async (req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    const schema = z.object({
      tool: z.string().min(1).max(160),
      args: z.unknown().optional(),
      recordOutcome: z.enum(['ok', 'error']).optional(),
    })
    const parsed = schema.safeParse(req.body ?? {})
    if (!parsed.success) {
      sendRedactedJson(res, 400, { ok: false, error: 'invalid-loop-guard-evaluate-request' })
      return
    }
    const decision =
      parsed.data.recordOutcome !== undefined
        ? await tokenLoopGuard.recordCallResult({
            tokenId: req.params.tokenId!,
            tool: parsed.data.tool,
            args: parsed.data.args,
            ok: parsed.data.recordOutcome === 'ok',
          })
        : await tokenLoopGuard.checkBeforeCall({
            tokenId: req.params.tokenId!,
            tool: parsed.data.tool,
            args: parsed.data.args,
            dryRun: true,
          })
    sendRedactedJson(res, 200, { ok: true, decision })
  })

  app.get('/api/operator/output-guardrail', requireScope('traces:read'), requireAdminScope, async (_req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    sendRedactedJson(res, 200, { ok: true, ...(await outputGuardrailStore.snapshot()) })
  })

  app.put('/api/operator/output-guardrail', requireScope('admin'), requireOperatorRole, async (req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    const schema = z.object({
      enabled: z.boolean().optional(),
      mode: z.enum(['observe', 'sanitize', 'block']).optional(),
      blockOnSeverity: z.enum(['high', 'medium']).optional(),
      redactSecrets: z.boolean().optional(),
      redactPii: z.boolean().optional(),
      neutralizeBeacons: z.boolean().optional(),
      neutralizeInjections: z.boolean().optional(),
      wrapUntrustedOutput: z.boolean().optional(),
      maxScanChars: z.number().int().min(1000).max(1_000_000).optional(),
    })
    const parsed = schema.safeParse(req.body ?? {})
    if (!parsed.success) {
      sendRedactedJson(res, 400, { ok: false, error: 'invalid-output-guardrail-policy' })
      return
    }
    const beforeGuardrail = await outputGuardrailStore.getPolicy().catch(() => null)
    const policy = await outputGuardrailStore.updatePolicy(parsed.data)
    await recordConfigAudit(req, {
      category: 'policy',
      action: 'update',
      target: 'output-guardrail.config',
      before: beforeGuardrail,
      after: policy,
    })
    sendRedactedJson(res, 200, { ok: true, policy })
  })

  app.post('/api/operator/output-guardrail/inspect', requireScope('admin'), requireOperatorRole, async (req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    const schema = z.object({
      text: z.string().max(250_000),
      sourceName: z.string().max(160).optional(),
      mode: z.enum(['observe', 'sanitize', 'block']).optional(),
      blockOnSeverity: z.enum(['high', 'medium']).optional(),
      wrapUntrustedOutput: z.boolean().optional(),
    })
    const parsed = schema.safeParse(req.body ?? {})
    if (!parsed.success) {
      sendRedactedJson(res, 400, { ok: false, error: 'invalid-output-guardrail-inspect-request' })
      return
    }
    const basePolicy = await outputGuardrailStore.getPolicy()
    const policy = {
      ...basePolicy,
      ...(parsed.data.mode ? { mode: parsed.data.mode } : {}),
      ...(parsed.data.blockOnSeverity ? { blockOnSeverity: parsed.data.blockOnSeverity } : {}),
      ...(parsed.data.wrapUntrustedOutput !== undefined
        ? { wrapUntrustedOutput: parsed.data.wrapUntrustedOutput }
        : {}),
    }
    const extraSecrets = await stores.secrets.rawValues().catch(() => [])
    const result = inspectToolOutput({
      text: parsed.data.text,
      sourceName: parsed.data.sourceName?.trim() || 'operator-inspect',
      policy,
      extraSecrets,
    })
    sendRedactedJson(res, 200, { ok: true, result })
  })

  app.get('/api/operator/anomalies', requireScope('traces:read'), requireAdminScope, async (req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    const numParam = (raw: unknown, fallback: number, min: number, max: number): number => {
      if (typeof raw !== 'string' || !raw.trim()) return fallback
      const n = Number(raw)
      if (!Number.isFinite(n)) return fallback
      return Math.max(min, Math.min(max, Math.round(n)))
    }
    const recentMinutes = numParam(req.query.recentMinutes, 15, 1, 1440)
    const baselineMinutes = numParam(req.query.baselineMinutes, 105, 5, 10080)
    const limit = numParam(req.query.limit, 2000, 50, 5000)
    const tokenId = typeof req.query.tokenId === 'string' && req.query.tokenId.trim() ? req.query.tokenId.trim() : null
    const tool = typeof req.query.tool === 'string' && req.query.tool.trim() ? req.query.tool.trim() : null
    const events = await stores.traces.read({ limit })
    const report = analyzeTraceAnomalies(events, {
      recentWindowMs: recentMinutes * 60_000,
      baselineWindowMs: baselineMinutes * 60_000,
      tokenId,
      tool,
    })
    sendRedactedJson(res, 200, { ok: true, report })
  })

  app.get('/api/operator/gateway-cache', requireScope('traces:read'), requireAdminScope, async (_req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    sendRedactedJson(res, 200, { ok: true, ...(await stores.gatewayCache.snapshot()) })
  })

  app.put('/api/operator/gateway-cache', requireScope('admin'), requireOperatorRole, async (req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    const schema = z.object({
      enabled: z.boolean().optional(),
      defaultTtlMs: z.number().int().min(1000).max(3_600_000).optional(),
      maxEntries: z.number().int().min(10).max(10_000).optional(),
      maxEntriesPerCaller: z.number().int().min(1).max(10_000).optional(),
      maxEntryBytes: z.number().int().min(1024).max(2_097_152).optional(),
      toolTtlOverrides: z.record(z.string().min(1).max(160), z.number().int().min(0).max(3_600_000)).optional(),
    })
    const parsed = schema.safeParse(req.body ?? {})
    if (!parsed.success) {
      sendRedactedJson(res, 400, { ok: false, error: 'invalid-gateway-cache-policy' })
      return
    }
    const policy = await stores.gatewayCache.updatePolicy(parsed.data)
    sendRedactedJson(res, 200, { ok: true, policy })
  })

  app.post('/api/operator/gateway-cache/purge', requireScope('admin'), requireOperatorRole, async (req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    const schema = z.object({
      domain: z.string().max(80).nullable().optional(),
      callerIdentity: z.string().max(160).nullable().optional(),
    })
    const parsed = schema.safeParse(req.body ?? {})
    if (!parsed.success) {
      sendRedactedJson(res, 400, { ok: false, error: 'invalid-gateway-cache-purge-request' })
      return
    }
    const removed = stores.gatewayCache.purge({
      domain: parsed.data.domain ?? null,
      callerIdentity: parsed.data.callerIdentity ?? null,
    })
    sendRedactedJson(res, 200, { ok: true, removed })
  })

  app.get('/api/operator/security-posture', requireScope('traces:read'), requireAdminScope, async (_req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    const [
      bridgeList,
      outputGuardrail,
      loopGuardSnap,
      trustedKeys,
      drift,
      memGovSnap,
      recentTraces,
      gatewayCachePolicy,
    ] = await Promise.all([
      stores.bridge.list(),
      stores.outputGuardrailStore.getPolicy(),
      stores.tokenLoopGuard.snapshot(),
      skillProvenanceStore.listTrustedKeys(),
      skillProvenanceStore.checkInstalledDrift(stores.skills),
      teamMemoryGovernanceStore.snapshot(),
      stores.traces.read({ limit: 1000 }),
      stores.gatewayCache.getPolicy(),
    ])
    const bridgedServers = await Promise.all(
      bridgeList.map(async (srv: any) => {
        const policy = await bridgePolicyStore.getPolicy(srv.id)
        return {
          id: srv.id,
          name: srv.name,
          enabled: srv.enabled,
          exposeNativeTools: Boolean(srv.exposeNativeTools),
          pinStatus: srv.pinStatus ?? null,
          policy: {
            allowedTools: policy.allowedTools,
            allowedEgressFields: policy.allowedEgressFields,
            maxCallsPerWindow: policy.maxCallsPerWindow,
          },
        }
      }),
    )
    const traceAnomalies = analyzeTraceAnomalies(recentTraces)
    const { evaluateSecurityPosture } = await import('../route-helpers-r566.js')
    const report = evaluateSecurityPosture({
      bridgedServers,
      outputGuardrail,
      loopGuard: {
        trackedTokens: loopGuardSnap.trackedTokens,
        trippedTokens: loopGuardSnap.trippedTokens,
      },
      skillProvenance: {
        trustedKeyCount: trustedKeys.filter((k: any) => !k.revokedAt).length,
        drift,
      },
      memoryGovernance: {
        rules: memGovSnap.rules,
        pendingProposals: memGovSnap.counts.pending,
      },
      traceAnomalies,
      gatewayCache: {
        enabled: gatewayCachePolicy.enabled,
        maxEntries: gatewayCachePolicy.maxEntries,
      },
    })
    sendRedactedJson(res, 200, { ok: true, report })
  })

  app.post('/api/operator/policy-simulate', requireScope('traces:read'), requireAdminScope, requireOperatorRole, async (req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    const schema = z.object({
      allowedTools: z.array(z.string().min(1).max(160)).max(500).nullable().optional(),
      deniedTools: z.array(z.string().min(1).max(160)).max(500).optional(),
      readOnlyOnly: z.boolean().optional(),
      maxCallsPerTokenWindow: z
        .object({
          maxCalls: z.number().int().min(1).max(10_000),
          windowMs: z.number().int().min(1000).max(86_400_000),
        })
        .nullable()
        .optional(),
      loopGuard: z
        .object({
          windowMs: z.number().int().min(1000).max(3_600_000),
          maxIdenticalCallsInWindow: z.number().int().min(1).max(500),
          maxConsecutiveErrors: z.number().int().min(1).max(200),
        })
        .nullable()
        .optional(),
      maxOutputChars: z.number().int().min(100).max(2_000_000).nullable().optional(),
      tokenId: z.string().min(1).max(160).nullable().optional(),
      limit: z.number().int().min(50).max(5000).optional().default(2000),
    })
    const parsed = schema.safeParse(req.body ?? {})
    if (!parsed.success) {
      sendRedactedJson(res, 400, { ok: false, error: 'invalid-policy-simulate-request' })
      return
    }
    const { limit, ...candidate } = parsed.data
    const events = await stores.traces.read({ limit })
    const { simulatePolicyImpact } = await import('../route-helpers-r566.js')
    const report = simulatePolicyImpact(events, candidate)
    sendRedactedJson(res, 200, { ok: true, report })
  })

  app.get('/api/operator/cost-forecast', requireScope('traces:read'), requireAdminScope, async (req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    const numParam = (raw: unknown, fallback: number, min: number, max: number): number => {
      if (typeof raw !== 'string' || !raw.trim()) return fallback
      const n = Number(raw)
      if (!Number.isFinite(n)) return fallback
      return Math.max(min, Math.min(max, n))
    }
    const lookbackMinutes = Math.round(numParam(req.query.lookbackMinutes, 60, 5, 1440))
    const limit = Math.round(numParam(req.query.limit, 2000, 50, 5000))
    const defaultUsdPerMillionTokens = numParam(req.query.usdPerMillionTokens, 3.0, 0.01, 500)
    const [events, rows] = await Promise.all([
      stores.traces.read({ limit }),
      stores.tokens.listWithBudgets(),
    ])
    const budgets: CostForecastBudgetInput[] = []
    for (const row of rows) {
      if (!row.budget) continue
      try {
        const snapshot = (await stores.tokenBudgets.inspect(row.record.id, row.budget)).snapshot
        budgets.push({
          tokenId: row.record.id,
          label: row.record.label,
          profile: row.record.mcpProfile ?? null,
          period: snapshot.period,
          mode: snapshot.mode,
          limitTokens: snapshot.limitTokens,
          limitUsd: snapshot.limitUsd,
          usedTokens: snapshot.usedTokens,
          usedUsd: snapshot.usedUsd,
          warningPct: snapshot.warningPct,
          windowStartMs: Date.parse(snapshot.windowStart),
          windowEndMs: Date.parse(snapshot.windowEnd),
        })
      } catch {
        // Skip unreadable counter records without failing the whole forecast.
      }
    }
    const { buildCostForecastReport } = await import('../route-helpers-r567.js')
    const report = buildCostForecastReport({
      events,
      budgets,
      lookbackMinutes,
      defaultUsdPerMillionTokens,
    })
    sendRedactedJson(res, 200, { ok: true, report })
  })

  app.post('/api/operator/loop-guard/:tokenId/reset', requireScope('admin'), requireOperatorRole, async (req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    const status = await tokenLoopGuard.resetToken(req.params.tokenId!)
    await recordConfigAudit(req, {
      category: 'other',
      action: 'reset',
      target: `loop-guard:${req.params.tokenId!}`,
      before: null,
      after: { resetAt: new Date().toISOString(), policy: status.policy ?? null },
    })
    sendRedactedJson(res, 200, { ok: true, status })
  })

  app.get('/api/hooks', requireScope('memory:read'), async (_req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    const rules = await toolHookStore.list()
    sendRedactedJson(res, 200, { ok: true, count: rules.length, rules })
  })

  app.put('/api/hooks', requireScope('admin'), requireOperatorRole, async (req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    const schema = z.object({
      id: z.string().min(1).max(80).optional(),
      name: z.string().min(1).max(120),
      phase: z.enum(['pre_tool_call', 'post_tool_call']),
      enabled: z.boolean().optional(),
      when: z.object({
        tool: z.string().max(80).optional(),
        group: z.string().max(60).optional(),
        argPattern: z.string().max(120).optional(),
      }),
      action: z.enum(['observe', 'block']),
      reason: z.string().min(1).max(240),
    })
    const parsed = schema.safeParse(req.body)
    if (!parsed.success) {
      sendRedactedJson(res, 400, { ok: false, error: 'invalid-hook-rule' })
      return
    }
    try {
      const beforeRules = await toolHookStore.list().catch(() => [])
      const beforeRule = parsed.data.id ? beforeRules.find((rule: any) => rule.id === parsed.data.id) ?? null : null
      const rule = await toolHookStore.upsert(parsed.data)
      await recordConfigAudit(req, {
        category: 'policy',
        action: beforeRule ? 'update' : 'create',
        target: `hook:${rule.id}`,
        before: beforeRule,
        after: rule,
      })
      sendRedactedJson(res, 200, { ok: true, rule })
    } catch (error: any) {
      sendRedactedJson(res, 400, { ok: false, error: describeError(error) })
    }
  })

  app.delete('/api/hooks/:id', requireScope('admin'), requireOperatorRole, async (req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    const beforeRules = await toolHookStore.list().catch(() => [])
    const beforeRule = beforeRules.find((rule: any) => rule.id === req.params.id) ?? null
    const removed = await toolHookStore.remove(req.params.id!)
    if (removed) {
      await recordConfigAudit(req, {
        category: 'policy',
        action: 'delete',
        target: `hook:${req.params.id!}`,
        before: beforeRule,
        after: null,
      })
    }
    sendRedactedJson(res, removed ? 200 : 404, { ok: removed, removed })
  })
}
