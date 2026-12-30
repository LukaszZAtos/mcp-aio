/* R569: route group moved out of server.ts; registered during app creation. */
import type { Express } from 'express'
import { join } from 'node:path'
import type { AuthenticatedCaller } from '../../../server.js'
import type { Request, Response, RequestHandler, NextFunction } from 'express'
import type { SafeDelivery as SafeDelivery } from '../event-deliveries.js'
import type { GraphEntityKind as GraphEntityKind } from '../../../agent-env-mcp-server/src/store/graph.js'
import type { GraphRelation as GraphRelation } from '../../../agent-env-mcp-server/src/store/graph.js'

export interface R569Deps {
  app?: Express
  ALL_AUTO_MILESTONES: any
  ReflectionTargetChanged: any
  __lazy_5: any
  artifactAccessFor: any
  auditCsv: any
  buildAudit: any
  createHash: any
  describeError: any
  eventNameResolver: any
  hub: any
  localizeSeed: any
  ownerAccessFor: any
  parseAuditQuery: any
  recordConfigAudit: any
  redactText: any
  requireOperatorRole: any
  requireScope: any
  resolveServerLang: any
  sendRedactedJson: any
  st: any
  stores: import('../../../agent-env-mcp-server/src/runtime.js').UnifiedStores
  webhooksEnabled: any
  z: typeof import('zod').z
}

export function register(app: Express, deps: R569Deps): void {
  const {
    ALL_AUTO_MILESTONES,
    ReflectionTargetChanged,
    __lazy_5,
    artifactAccessFor,
    auditCsv,
    buildAudit,
    createHash,
    describeError,
    eventNameResolver,
    hub,
    localizeSeed,
    ownerAccessFor,
    parseAuditQuery,
    recordConfigAudit,
    redactText,
    requireOperatorRole,
    requireScope,
    resolveServerLang,
    sendRedactedJson,
    st,
    stores,
    webhooksEnabled,
    z,
  } = deps

  app.get('/api/events/subscriptions', requireScope('traces:read'), async (req, res) => {
    try {
      if (!webhooksEnabled()) {
        sendRedactedJson(res, 200, {
          ok: true,
          enabled: false,
          generatedAt: new Date().toISOString(),
          subscriptions: [],
        })
        return
      }
      // R186 (L6): a non-admin token sees only its own subscriptions; the
      // operator session (role admin) keeps the full view, the same rule as
      // the MCP events/subscriptions handler.
      const caller = (req as unknown as Request & { caller: AuthenticatedCaller }).caller
      const access = { ownerId: caller.tokenId ?? null, operator: caller.role === 'admin' }
      const { sanitizeSubscription } = await import('../route-helpers-r567.js')
      const subscriptions = await stores.webhooks.list(access)
      sendRedactedJson(res, 200, {
        ok: true,
        enabled: true,
        generatedAt: new Date().toISOString(),
        subscriptions: subscriptions
          .map((subscription: any) => sanitizeSubscription(subscription))
          .filter((subscription: any): subscription is NonNullable<typeof subscription> => subscription !== null),
      })
    } catch (error: any) {
      const { classifyDeliveryListError } = await import('../route-helpers-r567.js')
      const mapped = classifyDeliveryListError(error)
      sendRedactedJson(res, mapped.status, { ok: false, error: mapped.code })
    }
  })

  app.get('/api/events/deliveries', requireScope('traces:read'), async (req, res) => {
    try {
      const { parseDeliveriesQuery, emptySummary, emptyQueue, sanitizeDeliveries, sanitizeSummary, sanitizeQueue } = await import('../route-helpers-r567.js')
      const parsed = parseDeliveriesQuery(req.query as Record<string, unknown>)
      if (!parsed.ok) {
        sendRedactedJson(res, 400, { ok: false, error: 'invalid_request' })
        return
      }
      const generatedAt = new Date().toISOString()
      if (!webhooksEnabled()) {
        sendRedactedJson(res, 200, {
          ok: true,
          enabled: false,
          generatedAt,
          deliveries: [],
          summary: emptySummary(),
          cursor: null,
          hasMore: false,
          truncated: false,
          queue: emptyQueue(),
          limit: parsed.query.limit,
          filters: {
            outcome: parsed.query.outcome ?? null,
            subscriptionId: parsed.query.subscriptionId ?? null,
          },
        })
        return
      }
      // R186 (L6): the delivery page, summary, cursor and hasMore are computed
      // on the caller's visible rows; event names resolve with the same scope.
      const caller = (req as unknown as Request & { caller: AuthenticatedCaller }).caller
      const access = { ownerId: caller.tokenId ?? null, operator: caller.role === 'admin' }
      const page = await stores.webhooks.listDeliveries({ access, ...parsed.query })
      const rawRows = page.deliveries as unknown as Array<Record<string, unknown>>
      const eventNameFor = await eventNameResolver(rawRows, access)
      sendRedactedJson(res, 200, {
        ok: true,
        enabled: true,
        generatedAt,
        deliveries: sanitizeDeliveries(rawRows, eventNameFor),
        summary: sanitizeSummary(page.summary),
        cursor: page.cursor,
        hasMore: page.hasMore,
        truncated: page.truncated,
        queue: sanitizeQueue(page.queue),
        limit: parsed.query.limit,
        filters: {
          outcome: parsed.query.outcome ?? null,
          subscriptionId: parsed.query.subscriptionId ?? null,
        },
      })
    } catch (error: any) {
      const { classifyDeliveryListError } = await import('../route-helpers-r567.js')
      const mapped = classifyDeliveryListError(error)
      sendRedactedJson(res, mapped.status, { ok: false, error: mapped.code })
    }
  })

  app.post('/api/events/replay', requireScope('admin'), requireOperatorRole, async (req, res) => {
    try {
      const { parseReplayBody, sanitizeDeliveries } = await import('../route-helpers-r567.js')
      const parsed = parseReplayBody(req.body)
      if (!parsed.ok) {
        sendRedactedJson(res, 400, { ok: false, error: 'invalid_request' })
        return
      }
      if (!webhooksEnabled()) {
        sendRedactedJson(res, 503, { ok: false, error: 'webhooks_disabled' })
        return
      }
      const result = await stores.webhooks.replay({ access: { operator: true }, ...parsed.body })
      const rawRows = result.deliveries as unknown as Array<Record<string, unknown>>
      // Replay is admin-only, so event names resolve with the operator view.
      const eventNameFor = await eventNameResolver(rawRows, { ownerId: null, operator: true })
      const deliveries: SafeDelivery[] = sanitizeDeliveries(rawRows, eventNameFor)
      sendRedactedJson(res, 200, {
        ok: true,
        enabled: true,
        generatedAt: new Date().toISOString(),
        subscriptionId: parsed.body.subscriptionId,
        replayed: result.replayed,
        delivered: result.delivered,
        failed: result.failed,
        deliveries,
      })
    } catch (error: any) {
      const { classifyReplayError } = await import('../route-helpers-r567.js')
      const mapped = classifyReplayError(error)
      sendRedactedJson(res, mapped.status, { ok: false, error: mapped.code })
    }
  })

  // R13 audit log: the real tool calls from the trace store with time, tool,
  // group, profile, session and result filters, keyset cursor paging (50 by
  // default), and a CSV export that applies the same filters and redaction.
  app.get('/api/audit', requireScope('traces:read'), async (req, res) => {
    try {
      const parsed = parseAuditQuery(req.query as Record<string, unknown>)
      if (!parsed.ok) {
        sendRedactedJson(res, 400, { ok: false, error: parsed.error })
        return
      }
      const [events, extraSecrets] = await Promise.all([
        stores.traces.read({ limit: 5000, access: ownerAccessFor(req) }),
        stores.secrets.rawValues().catch(() => [] as string[]),
      ])
      const page = buildAudit(events, parsed.query, { extraSecrets, cursor: parsed.cursor })
      sendRedactedJson(res, 200, {
        ok: true,
        generatedAt: new Date().toISOString(),
        range: { preset: parsed.query.range, from: new Date(parsed.query.fromMs).toISOString(), to: new Date(parsed.query.toMs).toISOString() },
        limit: parsed.query.limit,
        filters: {
          tool: parsed.query.tool ?? null,
          group: parsed.query.group ?? null,
          profile: parsed.query.profile ?? null,
          session: parsed.query.session ?? null,
          result: parsed.query.result ?? null,
        },
        ...page,
      })
    } catch (error: any) {
      sendRedactedJson(res, 500, { ok: false, error: describeError(error) })
    }
  })

  app.get('/api/audit/export.csv', requireScope('traces:read'), async (req, res) => {
    try {
      const parsed = parseAuditQuery(req.query as Record<string, unknown>)
      if (!parsed.ok) {
        res.status(400).json({ ok: false, error: parsed.error })
        return
      }
      const [events, extraSecrets] = await Promise.all([
        stores.traces.read({ limit: 5000, access: ownerAccessFor(req) }),
        stores.secrets.rawValues().catch(() => [] as string[]),
      ])
      const page = buildAudit(events, { ...parsed.query, limit: 5000 }, { extraSecrets, cursor: null })
      const csv = redactText(auditCsv(page.items), extraSecrets)
      const stamp = new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-')
      res
        .status(200)
        .setHeader('Content-Type', 'text/csv; charset=utf-8')
        .setHeader('Content-Disposition', `attachment; filename="audit-${stamp}.csv"`)
        .setHeader('Cache-Control', 'no-store')
        .send(csv)
    } catch (error: any) {
      res.status(500).json({ ok: false, error: describeError(error) })
    }
  })

  // R571: osiris_report regressions CSV export for the audit view. Reads only
  // the osiris-lite proof directory under the console home, never an arbitrary
  // path, and validates minZeroRegressionPct before calling the shared report
  // builder (same output as MCP osiris_report format=regressions-csv).
  app.get('/api/audit/osiris-regressions.csv', requireScope('traces:read'), async (req, res) => {
    try {
      const rawPct = typeof req.query.minZeroRegressionPct === 'string' ? req.query.minZeroRegressionPct.trim() : ''
      let minZeroRegressionPct: number | undefined
      if (rawPct) {
        if (!/^\d+(?:\.\d+)?$/.test(rawPct)) {
          res.status(400).json({ ok: false, error: 'minZeroRegressionPct must be a number between 0 and 100000.' })
          return
        }
        const parsedPct = Number(rawPct)
        if (!Number.isFinite(parsedPct) || parsedPct < 0 || parsedPct > 100000) {
          res.status(400).json({ ok: false, error: 'minZeroRegressionPct must be a number between 0 and 100000.' })
          return
        }
        minZeroRegressionPct = parsedPct
      }
      const { runOsirisReport } = await import('../../../agent-env-mcp-server/src/tools/audit.js')
      const report = await runOsirisReport({
        path: join(stores.config.home, 'osiris-lite'),
        format: 'regressions-csv',
        ...(minZeroRegressionPct !== undefined ? { minZeroRegressionPct } : {}),
      })
      const text = report.content.map((part) => part.text).join('\n')
      if (report.isError) {
        res.status(404).json({ ok: false, error: text })
        return
      }
      res
        .status(200)
        .setHeader('Content-Type', 'text/csv; charset=utf-8')
        .setHeader('Content-Disposition', 'attachment; filename="osiris-regressions.csv"')
        .setHeader('Cache-Control', 'no-store')
        .send(text)
    } catch (error: any) {
      res.status(500).json({ ok: false, error: describeError(error) })
    }
  })

  // R576: saved osiris-lite R139 round input material for the Audit view.
  // The tool writes osiris-round-input.json under the console home; this route
  // only reads and re-validates that file, never an arbitrary path.
  app.get('/api/audit/osiris-round-results', requireScope('traces:read'), async (_req, res) => {
    try {
      const { readOsirisRoundInput } = await import('../../../agent-env-mcp-server/src/lib/osiris-round-results.js')
      const saved = await readOsirisRoundInput(stores.config.home)
      if (!saved.available) {
        sendRedactedJson(res, 200, { ok: true, available: false, reason: saved.reason })
        return
      }
      sendRedactedJson(res, 200, { ok: true, available: true, ...saved.material })
    } catch (error: any) {
      sendRedactedJson(res, 500, { ok: false, error: describeError(error) })
    }
  })

  // R577: saved next-round brief generated from osiris-lite R139 results.
  app.get('/api/audit/osiris-round-brief', requireScope('traces:read'), async (_req, res) => {
    try {
      const { readOsirisRoundBrief } = await import('../../../agent-env-mcp-server/src/lib/osiris-round-results.js')
      const saved = await readOsirisRoundBrief(stores.config.home)
      if (!saved.available) {
        sendRedactedJson(res, 200, { ok: true, available: false, reason: saved.reason })
        return
      }
      sendRedactedJson(res, 200, { ok: true, available: true, ...saved.brief })
    } catch (error: any) {
      sendRedactedJson(res, 500, { ok: false, error: describeError(error) })
    }
  })

  // R578: saved next-round brief history and round-to-round comparison.
  app.get('/api/audit/osiris-round-brief-history', requireScope('traces:read'), async (_req, res) => {
    try {
      const { readOsirisRoundBriefHistory } = await import('../../../agent-env-mcp-server/src/lib/osiris-round-results.js')
      const saved = await readOsirisRoundBriefHistory(stores.config.home)
      if (!saved.available) {
        sendRedactedJson(res, 200, { ok: true, available: false, reason: saved.reason })
        return
      }
      sendRedactedJson(res, 200, { ok: true, available: true, ...saved.history })
    } catch (error: any) {
      sendRedactedJson(res, 500, { ok: false, error: describeError(error) })
    }
  })

  app.get('/api/traces/:id', requireScope('traces:read'), async (req, res, next) => {
    const targetId = req.params.id?.trim()
    if (targetId === 'prompt-optimizer') {
      next()
      return
    }
    if (!targetId) {
      sendRedactedJson(res, 400, { error: 'Brak identyfikatora śladu.' })
      return
    }
    const events = await stores.traces.read({ limit: 2000, access: ownerAccessFor(req) })
    const event = events.find((e: any) => e.id === targetId) ?? null
    if (!event) {
      sendRedactedJson(res, 404, { error: `Nie znaleziono śladu ${targetId}.` })
      return
    }
    const sessionArtifacts = await stores.artifacts.list({ sessionId: event.sessionId, limit: 50, access: artifactAccessFor(req) })
    sendRedactedJson(res, 200, { event, sessionArtifacts })
  })

  app.get('/api/agents/health', requireScope('traces:read'), async (req, res) => {
    try {
      const agent = typeof req.query.agent === 'string' && req.query.agent.trim() ? req.query.agent.trim() : undefined
      const rawDays = Number.parseInt(String(req.query.days ?? '30'), 10)
      const days = Number.isFinite(rawDays) ? Math.min(Math.max(rawDays, 7), 90) : 30
      const { buildAgentHealthReport } = await import('../route-helpers-r566.js')
      const report = await buildAgentHealthReport(stores, { agent, days, access: ownerAccessFor(req) })
      sendRedactedJson(res, 200, report)
    } catch (error: any) {
      sendRedactedJson(res, 500, { error: describeError(error) })
    }
  })

  app.get('/api/analytics/performance-heatmap', requireScope('traces:read'), async (req, res) => {
    try {
      const rawDays = Number.parseInt(String(req.query.days ?? '30'), 10)
      const days = Number.isFinite(rawDays) ? Math.min(Math.max(rawDays, 1), 90) : 30
      const skill = typeof req.query.skill === 'string' && req.query.skill.trim() ? req.query.skill.trim() : null
      const { buildPerformanceHeatmapReport } = await import('../route-helpers-r566.js')
      const report = await buildPerformanceHeatmapReport(stores, { days, skill, access: ownerAccessFor(req) })
      sendRedactedJson(res, 200, report)
    } catch (error: any) {
      sendRedactedJson(res, 500, { error: describeError(error) })
    }
  })

  // --- Cryptographically Signed Auto-Snapshots (Ed25519 + SHA-256) ---
  app.get('/api/snapshots', requireScope('memory:read'), async (req, res) => {
    try {
      const limitRaw = Number.parseInt(String(req.query.limit ?? '50'), 10)
      const limit = Number.isFinite(limitRaw) ? Math.max(1, Math.min(limitRaw, 200)) : 50
      const [config, keyInfo, snapshots] = await Promise.all([
        stores.snapshots.getConfig(),
        stores.snapshots.getPublicKeyInfo(),
        stores.snapshots.list(limit),
      ])
      sendRedactedJson(res, 200, { config, keyInfo, snapshots })
    } catch (error: any) {
      sendRedactedJson(res, 500, { error: describeError(error) })
    }
  })

  app.put('/api/snapshots/config', requireScope('admin'), requireOperatorRole, async (req, res) => {
    const schema = z.object({
      enabled: z.boolean().optional(),
      triggers: z
        .array(z.enum(['dojo_run_succeeded', 'eval_suite_passed', 'skill_evolved', 'collab_resolved']))
        .max(10)
        .optional(),
      maxRetained: z.number().int().min(5).max(200).optional(),
      dedupeIdenticalState: z.boolean().optional(),
    })
    const parsed = schema.safeParse(req.body)
    if (!parsed.success) {
      sendRedactedJson(res, 400, { error: parsed.error.issues[0]?.message ?? 'Nieprawidłowa konfiguracja Auto-Snapshot.' })
      return
    }
    try {
      const beforeSnapshots = await stores.snapshots.getConfig().catch(() => null)
      const config = await stores.snapshots.updateConfig({
        ...parsed.data,
        triggers: parsed.data.triggers
          ? parsed.data.triggers.filter((t: any) => ALL_AUTO_MILESTONES.includes(t))
          : undefined,
      })
      await recordConfigAudit(req, {
        category: 'policy',
        action: 'update',
        target: 'snapshots.config',
        before: beforeSnapshots,
        after: config,
      })
      sendRedactedJson(res, 200, { config })
    } catch (error: any) {
      sendRedactedJson(res, 500, { error: describeError(error) })
    }
  })

  app.post('/api/snapshots', requireScope('admin'), requireOperatorRole, async (req, res) => {
    const schema = z.object({
      label: z.string().trim().min(2, 'Podaj nazwę punktu kontrolnego (min. 2 znaki).').max(200),
    })
    const parsed = schema.safeParse(req.body)
    if (!parsed.success) {
      sendRedactedJson(res, 400, { error: parsed.error.issues[0]?.message ?? 'Nieprawidłowa etykieta snapshotu.' })
      return
    }
    try {
      const caller = (req as unknown as Request & { caller: AuthenticatedCaller }).caller
      const created = await stores.snapshots.createCheckpoint(
        { memory: stores.memory, graph: stores.graph, skills: stores.skills },
        {
          label: parsed.data.label,
          milestone: 'manual_checkpoint',
          triggeredBy: caller.label,
          force: true,
        },
      )
      hub.publish('snapshot_created', {
        snapshotId: created.snapshot.id,
        milestone: 'manual_checkpoint',
        stateRootHash: created.snapshot.envelope.stateRootHash,
      })
      sendRedactedJson(res, 201, created)
    } catch (error: any) {
      sendRedactedJson(res, 500, { error: describeError(error) })
    }
  })

  app.get('/api/snapshots/:id', requireScope('memory:read'), async (req, res) => {
    try {
      const snapshot = await stores.snapshots.get(req.params.id!)
      if (!snapshot) {
        sendRedactedJson(res, 404, { error: `Nie znaleziono snapshotu "${req.params.id}".` })
        return
      }
      const [verification, diff] = await Promise.all([
        stores.snapshots.verifySnapshot(snapshot.id),
        stores.snapshots.diffWithWorkspace(snapshot.id, {
          memory: stores.memory,
          graph: stores.graph,
          skills: stores.skills,
        }),
      ])
      sendRedactedJson(res, 200, { snapshot, verification, diff })
    } catch (error: any) {
      sendRedactedJson(res, 500, { error: describeError(error) })
    }
  })

  app.post('/api/snapshots/:id/verify', requireScope('memory:read'), async (req, res) => {
    try {
      const verification = await stores.snapshots.verifySnapshot(req.params.id!)
      if (!verification) {
        sendRedactedJson(res, 404, { error: `Nie znaleziono snapshotu "${req.params.id}".` })
        return
      }
      const diff = await stores.snapshots.diffWithWorkspace(req.params.id!, {
        memory: stores.memory,
        graph: stores.graph,
        skills: stores.skills,
      })
      sendRedactedJson(res, 200, { verification, diff })
    } catch (error: any) {
      sendRedactedJson(res, 500, { error: describeError(error) })
    }
  })

  app.post('/api/snapshots/:id/restore', requireScope('admin'), requireOperatorRole, async (req, res) => {
    try {
      const caller = (req as unknown as Request & { caller: AuthenticatedCaller }).caller
      const result = await stores.snapshots.restoreSnapshot(
        req.params.id!,
        { memory: stores.memory, graph: stores.graph, skills: stores.skills },
        caller.label,
      )
      hub.publish('snapshot_created', {
        snapshotId: result.safetyBackupSnapshot.id,
        restoredSnapshotId: result.restoredSnapshot.id,
        milestone: 'pre_restore_safety',
      })
      sendRedactedJson(res, 200, result)
    } catch (error: any) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })

  app.delete('/api/snapshots/:id', requireScope('admin'), requireOperatorRole, async (req, res) => {
    try {
      const deleted = await stores.snapshots.delete(req.params.id!)
      sendRedactedJson(res, deleted ? 200 : 404, { deleted })
    } catch (error: any) {
      sendRedactedJson(res, 500, { error: describeError(error) })
    }
  })

  app.get('/api/reflections', requireScope('traces:read'), requireOperatorRole, async (req, res) => {
    const sessionId = typeof req.query.sessionId === 'string' && req.query.sessionId ? req.query.sessionId : undefined
    const reports = await stores.reflections.list(sessionId)
    const lang = resolveServerLang(req.query.lang, req.header('accept-language'))
    sendRedactedJson(res, 200, localizeSeed({ reports }, lang))
  })

  app.post('/api/reflections/generate', requireScope('admin'), requireOperatorRole, async (req, res) => {
    const schema = z.object({
      sessionId: z.string().min(1).max(120),
      providerId: z.string().max(80).nullable().optional(),
      model: z.string().max(160).nullable().optional(),
      mode: z.enum(['auto', 'deterministic']).optional(),
    })
    const parsed = schema.safeParse(req.body)
    if (!parsed.success) {
      sendRedactedJson(res, 400, { error: 'Wskaż identyfikator sesji do analizy refleksyjnej.' })
      return
    }
    try {
      const report = await ((await __lazy_5()).generateSessionReflectionWithGemini)(stores, parsed.data.sessionId, {
        providerId: parsed.data.providerId,
        model: parsed.data.model,
        mode: parsed.data.mode,
        lang: resolveServerLang(req.query.lang, req.header('accept-language')),
      })
      hub.publish('reflection_created', { reportId: report.id, sessionId: report.sessionId })
      sendRedactedJson(res, 201, { report })
    } catch (error: any) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })

  app.post('/api/reflections/:id/proposals/:proposalId/decide', requireScope('admin'), requireOperatorRole, async (req, res) => {
    const schema = z.object({ decision: z.enum(['apply', 'reject']) })
    const parsed = schema.safeParse(req.body)
    if (!parsed.success) {
      sendRedactedJson(res, 400, { error: 'Wymagana decyzja: apply lub reject.' })
      return
    }
    try {
      const caller = (req as unknown as Request & { caller: AuthenticatedCaller }).caller
      const result = await stores.reflections.decideProposal(
        req.params.id!, req.params.proposalId!, parsed.data.decision === 'apply' ? 'applied' : 'rejected',
        async (report: any, proposal: any, prepare: any) => {
          const prior = proposal.preparedWrite
          const author = prior?.author ?? caller.label
          const digest = (record: unknown) => createHash('sha256').update(JSON.stringify(record)).digest('hex')
          const writeId = digest([report.id, proposal.id])
          if (prior && proposal.kind === 'memory_rule' &&
              (await stores.memory.get(prior.targetId))?.lastReflectionWrite === writeId) {
            return { targetId: prior.targetId, versionId: prior.versionId, author }
          }
          if (proposal.kind === 'skill_patch') {
            const existingSkill = await stores.skills.read(proposal.targetName)
            const saved = await stores.skills.save({
              name: existingSkill?.name ?? proposal.targetName,
              description: proposal.proposedDescription ?? existingSkill?.description ?? proposal.title,
              instructions: proposal.proposedContent,
              overwrite: true,
              author,
              reason: `Zastosowano wnioski z refleksji ${report.id}: ${proposal.title}`,
              reflectionId: report.id,
              reflectionWriteId: writeId,
              recovery: prior,
              prepareWrite: (write: any) => prepare({ ...write, author }),
            })
            return { targetId: saved.record.slug, versionId: saved.version.versionId, author }
          }
          const mem = await stores.memory.set(
            proposal.targetName,
            proposal.proposedContent,
            proposal.tags ?? ['reflection', 'lesson-learned'],
            'overwrite',
            {
              author, sessionId: report.sessionId,
              reflection: {
                id: writeId,
                recovering: !!prior,
                prepare: (targetId: any, previous: any) => prepare({
                  targetId, versionId: 'memory', author, before: digest(previous), contentHash: writeId,
                }),
              },
            },
          )
          return { targetId: mem.key, versionId: 'memory', author }
        },
        async (report: any, proposal: any, receipt: any) => {
          const skill = proposal.kind === 'skill_patch'
          if (skill) {
            await stores.skillGate.registerCandidate(proposal.targetName, receipt.targetId)
          }
          await stores.graph.addEdge({
            fromKind: 'reflection',
            fromId: report.id,
            toKind: skill ? 'skill' : 'memory',
            toId: receipt.targetId,
            relation: skill ? 'improves_skill' : 'evidences_finding',
            note: skill ? `Utworzono wersję ${receipt.versionId}` : proposal.title,
            author: receipt.author,
          })
        },
      )
      if (result.kind === 'missing_report') {
        sendRedactedJson(res, 404, { error: 'Nie znaleziono raportu refleksji.' })
        return
      }
      if (result.kind === 'missing_proposal') {
        sendRedactedJson(res, 404, { error: 'Nie znaleziono propozycji w raporcie.' })
        return
      }
      if (result.kind === 'conflict') {
        const lang = resolveServerLang(req.query.lang, req.header('accept-language'))
        sendRedactedJson(res, 409, { code: 'PROPOSAL_ALREADY_DECIDED', error: st(lang, 'reflections.decisionConflict') })
        return
      }
      const { report, proposal } = result
      if (proposal.status === 'rejected') {
        sendRedactedJson(res, 200, { report })
        return
      }
      if (result.kind === 'committed') {
        await stores.snapshots
          .createCheckpoint(
            { memory: stores.memory, graph: stores.graph, skills: stores.skills },
            {
              label: `Ewolucja z refleksji: ${proposal.title}`,
              milestone: 'skill_evolved',
              triggeredBy: caller.label,
              sessionId: report.sessionId,
              skillSlug: proposal.kind === 'skill_patch' ? proposal.targetName : null,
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
      }
      sendRedactedJson(res, 200, { report, appliedVersionId: proposal.appliedVersionId })
    } catch (error: any) {
      if (error instanceof ReflectionTargetChanged) {
        const lang = resolveServerLang(req.query.lang, req.header('accept-language'))
        sendRedactedJson(res, 409, { code: 'REFLECTION_TARGET_CHANGED', error: st(lang, 'reflections.targetChanged') })
        return
      }
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })

  // --- Knowledge Graph & Memory ---
  app.get('/api/graph', requireScope('memory:read'), async (_req, res) => {
    const { buildGraphSnapshot } = await import('../route-helpers-r566.js')
    const snapshot = await buildGraphSnapshot(stores)
    sendRedactedJson(res, 200, snapshot)
  })

  app.post('/api/graph/edges', requireScope('admin'), requireOperatorRole, async (req, res) => {
    const schema = z.object({
      fromKind: z.enum(['memory', 'skill', 'task', 'trace', 'session', 'handover', 'reflection', 'eval', 'run']),
      fromId: z.string().min(1).max(200),
      toKind: z.enum(['memory', 'skill', 'task', 'trace', 'session', 'handover', 'reflection', 'eval', 'run']),
      toId: z.string().min(1).max(200),
      relation: z.enum([
        'derived_from_trace',
        'validates_skill',
        'improves_skill',
        'relates_to',
        'blocks_task',
        'produced_by_run',
        'evidences_finding',
        'authored_in_session',
      ]),
      note: z.string().max(400).optional(),
    })
    const parsed = schema.safeParse(req.body)
    if (!parsed.success) {
      sendRedactedJson(res, 400, { error: 'Nieprawidłowa definicja krawędzi grafu.' })
      return
    }
    const caller = (req as unknown as Request & { caller: AuthenticatedCaller }).caller
    const edge = await stores.graph.addEdge({
      fromKind: parsed.data.fromKind as GraphEntityKind,
      fromId: parsed.data.fromId,
      toKind: parsed.data.toKind as GraphEntityKind,
      toId: parsed.data.toId,
      relation: parsed.data.relation as GraphRelation,
      note: parsed.data.note,
      author: caller.label,
    })
    sendRedactedJson(res, 201, { edge })
  })

  app.delete('/api/graph/edges/:id', requireScope('admin'), requireOperatorRole, async (req, res) => {
    const removed = await stores.graph.removeEdge(req.params.id!)
    sendRedactedJson(res, removed ? 200 : 404, { removed })
  })

  app.post('/api/graph/search', requireScope('memory:read'), async (req, res) => {
    const schema = z.object({
      query: z.string().min(1).max(300),
      kinds: z
        .array(z.enum(['memory', 'skill', 'task', 'trace', 'session', 'handover', 'reflection', 'eval', 'run']))
        .max(9)
        .optional(),
      limit: z.number().int().min(1).max(100).optional(),
    })
    const parsed = schema.safeParse(req.body)
    if (!parsed.success) {
      sendRedactedJson(res, 400, { error: 'Podaj frazę zapytania.' })
      return
    }
    const { searchMemoryGraph } = await import('../route-helpers-r566.js')
    const [fullText, lexicalMem, semantic] = await Promise.all([
      searchMemoryGraph(stores, {
        query: parsed.data.query,
        kinds: parsed.data.kinds as GraphEntityKind[] | undefined,
        limit: parsed.data.limit ?? 40,
      }),
      stores.memory.search({ query: parsed.data.query, limit: 12, offset: 0 }),
      ((await __lazy_5()).querySemanticEmbeddings)(stores, parsed.data.query, 8).catch(() => ({ usedEmbeddings: false, hits: [] })),
    ])
    sendRedactedJson(res, 200, {
      ...fullText,
      lexicalHits: lexicalMem.hits,
      semanticUsed: semantic.usedEmbeddings,
      semanticHits: semantic.hits,
    })
  })
}
