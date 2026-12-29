/* R569: route group moved out of server.ts; registered during app creation. */
import type { Express } from 'express'
import type { AuthenticatedCaller } from '../../../server.js'
import type { Request, Response, RequestHandler, NextFunction } from 'express'
import type { previewSkillUpdateDiff as previewSkillUpdateDiff } from '../../../agent-env-mcp-server/src/lib/unified-catalog.js'

export interface R569Deps {
  app?: Express
  AGENT_ID_PATTERNS: any
  __lazy568_2: any
  __lazy_5: any
  describeError: any
  hub: any
  localizeSeed: any
  marketplaceDeps: any
  ownerAccessFor: any
  readTextFile: any
  requireAnyScope: any
  requireOperatorRole: any
  requireScope: any
  resolveInsideReal: any
  resolveServerLang: any
  runner: any
  sendRedactedJson: any
  stores: import('../../../agent-env-mcp-server/src/runtime.js').UnifiedStores
  z: typeof import('zod').z
}

export function register(app: Express, deps: R569Deps): void {
  const {
    AGENT_ID_PATTERNS,
    __lazy568_2,
    __lazy_5,
    describeError,
    hub,
    localizeSeed,
    marketplaceDeps,
    ownerAccessFor,
    readTextFile,
    requireAnyScope,
    requireOperatorRole,
    requireScope,
    resolveInsideReal,
    resolveServerLang,
    runner,
    sendRedactedJson,
    stores,
    z,
  } = deps

  app.get('/api/skills/marketplace', requireAnyScope(['skills:read', 'memory:read']), async (_req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    try {
      const { listMarketplace, publicMarketplaceEntry } = await import('../route-helpers-r567.js')
      const catalog = await listMarketplace(marketplaceDeps())
      sendRedactedJson(res, 200, {
        ok: true,
        entries: catalog.entries.map((entry) => publicMarketplaceEntry(entry)),
        sources: catalog.sources,
        counts: catalog.counts,
        scoreMax: catalog.scoreMax,
      })
    } catch (error: any) {
      sendRedactedJson(res, 500, { ok: false, error: describeError(error) })
    }
  })

  app.get('/api/skills/marketplace/entry/:id', requireAnyScope(['skills:read', 'memory:read']), async (req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    try {
      const { listMarketplace, publicMarketplaceEntry } = await import('../route-helpers-r567.js')
      const catalog = await listMarketplace(marketplaceDeps())
      const id = decodeURIComponent(req.params.id ?? '')
      const entry = catalog.entries.find((item) => item.id === id || item.slug === id)
      if (!entry) {
        sendRedactedJson(res, 404, { ok: false, error: 'marketplace-entry-not-found' })
        return
      }
      sendRedactedJson(res, 200, { ok: true, entry: publicMarketplaceEntry(entry, true) })
    } catch (error: any) {
      sendRedactedJson(res, 500, { ok: false, error: describeError(error) })
    }
  })

  app.post('/api/skills/marketplace/install', requireScope('admin'), requireOperatorRole, async (req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    const schema = z.object({ id: z.string().min(1).max(300) })
    const parsed = schema.safeParse(req.body ?? {})
    if (!parsed.success) {
      sendRedactedJson(res, 400, { ok: false, error: 'invalid-marketplace-install-request' })
      return
    }
    const caller = (req as unknown as Request & { caller?: AuthenticatedCaller }).caller
    const { installMarketplaceEntry, MarketplaceError } = await import('../route-helpers-r567.js')
    try {
      const result = await installMarketplaceEntry({
        id: parsed.data.id,
        ...marketplaceDeps(),
        author: caller?.label ?? 'operator',
      })
      sendRedactedJson(res, result.created ? 201 : 200, result)
    } catch (error: any) {
      if (error instanceof MarketplaceError) {
        sendRedactedJson(res, error.statusCode, { ok: false, error: error.message })
        return
      }
      sendRedactedJson(res, 400, { ok: false, error: describeError(error) })
    }
  })

  app.post('/api/skills/marketplace/uninstall', requireScope('admin'), requireOperatorRole, async (req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    const schema = z.object({ slug: z.string().min(1).max(200) })
    const parsed = schema.safeParse(req.body ?? {})
    if (!parsed.success) {
      sendRedactedJson(res, 400, { ok: false, error: 'invalid-marketplace-uninstall-request' })
      return
    }
    const { uninstallMarketplaceEntry, MarketplaceError } = await import('../route-helpers-r567.js')
    try {
      const result = await uninstallMarketplaceEntry({ slug: parsed.data.slug, skills: stores.skills })
      sendRedactedJson(res, 200, result)
    } catch (error: any) {
      if (error instanceof MarketplaceError) {
        sendRedactedJson(res, error.statusCode, { ok: false, error: error.message })
        return
      }
      sendRedactedJson(res, 400, { ok: false, error: describeError(error) })
    }
  })

  app.post('/api/skills/marketplace/sources', requireScope('admin'), requireOperatorRole, async (req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    const { addMarketplaceSource, MarketplaceError } = await import('../route-helpers-r567.js')
    try {
      const result = await addMarketplaceSource({
        sources: stores.sources,
        kind: req.body?.kind,
        label: req.body?.label,
        target: req.body?.target,
        path: req.body?.path,
        ref: req.body?.ref,
      })
      sendRedactedJson(res, 201, result)
    } catch (error: any) {
      if (error instanceof MarketplaceError) {
        sendRedactedJson(res, error.statusCode, { ok: false, error: error.message })
        return
      }
      sendRedactedJson(res, 400, { ok: false, error: describeError(error) })
    }
  })

  app.delete('/api/skills/marketplace/sources/:id', requireScope('admin'), requireOperatorRole, async (req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    try {
      const removed = await stores.sources.remove(req.params.id!)
      if (!removed) {
        sendRedactedJson(res, 404, { ok: false, error: 'marketplace-source-not-found' })
        return
      }
      sendRedactedJson(res, 200, { ok: true, id: req.params.id!, removed: true })
    } catch (error: any) {
      sendRedactedJson(res, 400, { ok: false, error: describeError(error) })
    }
  })

  app.get('/api/skills/:slug', requireScope('memory:read'), async (req, res) => {
    const [skill, versions, suites, results] = await Promise.all([
      stores.skills.read(req.params.slug!),
      stores.skills.listVersions(req.params.slug!),
      stores.evals.listSuites(req.params.slug!),
      stores.evals.listResults({ skillSlug: req.params.slug!, limit: 30 }),
    ])
    if (!skill) {
      sendRedactedJson(res, 404, { error: `Nie znaleziono skilla "${req.params.slug}".` })
      return
    }
    sendRedactedJson(res, 200, { skill, versions, suites, results })
  })

  app.post('/api/skills', requireScope('admin'), requireOperatorRole, async (req, res) => {
    const schema = z.object({
      name: z.string().min(1).max(80),
      description: z.string().min(1).max(500),
      instructions: z.string().min(1).max(200_000),
      reason: z.string().max(300).optional(),
      overwrite: z.boolean().default(true),
    })
    const parsed = schema.safeParse(req.body)
    if (!parsed.success) {
      sendRedactedJson(res, 400, { error: parsed.error.issues[0]?.message ?? 'Nieprawidłowe dane skilla.' })
      return
    }
    try {
      const caller = (req as unknown as Request & { caller: AuthenticatedCaller }).caller
      const saved = await stores.skills.save({
        ...parsed.data,
        author: caller.label,
      })
      await stores.skillGate.registerCandidate(saved.record.name, saved.record.slug)
      if (((await __lazy_5()).isGeminiConfigured)()) {
        void ((await __lazy_5()).indexEntityEmbedding)(stores, {
          kind: 'skill',
          id: saved.record.slug,
          title: saved.record.name,
          excerpt: saved.record.description,
          text: `${saved.record.name}\n${saved.record.description}\n${saved.record.instructions}`,
        }).catch(() => undefined)
      }
      const tabHeader = typeof req.headers['x-mcp-tab-id'] === 'string' ? req.headers['x-mcp-tab-id'] : 'tab_skills_studio'
      const syncOutcome = await stores.coordinationHub
        .recordAgentStateSyncEvent(
          {
            policies: stores.policies,
            skills: stores.skills,
            memory: stores.memory,
          },
          {
            domain: 'skill',
            action: saved.created ? 'skill_added' : 'skill_updated',
            entityKey: saved.record.slug,
            summary: `${saved.created ? 'Dodano nowy skill' : 'Zaktualizowano skill'} "${saved.record.name}" (${saved.record.slug}@${saved.record.latestVersion ?? 'v1'}) i zsynchronizowano z aktywnymi sesjami agentów.`,
            originTabId: tabHeader,
            originActor: caller.label,
            payload: {
              slug: saved.record.slug,
              name: saved.record.name,
              version: saved.record.latestVersion ?? 'v1',
              created: saved.created,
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
      sendRedactedJson(res, saved.created ? 201 : 200, {
        ...saved,
        stateSyncEvent: syncOutcome?.event ?? null,
      })
    } catch (error: any) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })

  app.delete('/api/skills/:slug', requireScope('admin'), requireOperatorRole, async (req, res) => {
    const deleted = await stores.skills.delete(req.params.slug!)
    if (!deleted) {
      sendRedactedJson(res, 404, { error: 'Skill nie istnieje.' })
      return
    }
    const tabHeader = typeof req.headers['x-mcp-tab-id'] === 'string' ? req.headers['x-mcp-tab-id'] : 'tab_skills_studio'
    const caller = (req as unknown as Request & { caller?: AuthenticatedCaller }).caller
    const syncOutcome = await stores.coordinationHub
      .recordAgentStateSyncEvent(
        {
          policies: stores.policies,
          skills: stores.skills,
          memory: stores.memory,
        },
        {
          domain: 'skill',
          action: 'skill_deleted',
          entityKey: req.params.slug!,
          summary: `Usunięto skill "${req.params.slug!}" z katalogu i wycofano go z aktywnych sesji agentów.`,
          originTabId: tabHeader,
          originActor: caller?.label ?? 'operator',
          payload: { slug: req.params.slug!, deleted: true },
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
    sendRedactedJson(res, 200, { deleted: true, stateSyncEvent: syncOutcome?.event ?? null })
  })

  app.get('/api/skills/:slug/diff', requireScope('memory:read'), async (req, res) => {
    const fromV = typeof req.query.from === 'string' ? req.query.from : 'v1'
    const toV = typeof req.query.to === 'string' ? req.query.to : 'v2'
    const diff = await stores.skills.diffVersions(req.params.slug!, fromV, toV)
    if (!diff) {
      sendRedactedJson(res, 404, { error: 'Nie znaleziono wskazanych wersji skilla do porównania.' })
      return
    }
    sendRedactedJson(res, 200, { diff })
  })

  app.post('/api/skills/:slug/rollback', requireScope('admin'), requireOperatorRole, async (req, res) => {
    const schema = z.object({ targetVersion: z.string().min(1).max(20) })
    const parsed = schema.safeParse(req.body)
    if (!parsed.success) {
      sendRedactedJson(res, 400, { error: 'Wskaż docelową wersję (np. v1).' })
      return
    }
    try {
      const caller = (req as unknown as Request & { caller: AuthenticatedCaller }).caller
      const result = await stores.skills.rollback(req.params.slug!, parsed.data.targetVersion, caller.label)
      await stores.skillGate.registerCandidate(result.record.name, result.record.slug)
      sendRedactedJson(res, 200, result)
    } catch (error: any) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })

  app.get('/api/skills/:slug/offline-bundle', requireAnyScope(['skills:read', 'memory:read']), async (req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    const skill = await stores.skills.read(req.params.slug!, true)
    if (!skill) {
      sendRedactedJson(res, 404, { ok: false, error: 'skill-not-found' })
      return
    }
    const { buildOfflineSkillBundle } = await import('../route-helpers-r567.js')
    const bundle = await buildOfflineSkillBundle(skill, async (relPath) => {
      const full = await resolveInsideReal(skill.dir, relPath)
      return readTextFile(full)
    })
    sendRedactedJson(res, 200, { ok: true, bundle })
  })

  app.post('/api/skills/offline-bundle/verify', requireAnyScope(['skills:read', 'memory:read']), async (req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    const rawBody = req.body && typeof req.body === 'object' && 'bundle' in req.body
      ? (req.body as { bundle: unknown }).bundle
      : req.body
    const { verifyOfflineSkillBundle } = await import('../route-helpers-r567.js')
    const verification = verifyOfflineSkillBundle(rawBody)
    let existingVersion: string | null = null
    let diffPreview: ReturnType<typeof previewSkillUpdateDiff> | null = null
    if (verification.bundle) {
      const existing = await stores.skills.read(verification.bundle.slug, true)
      if (existing) {
        existingVersion = existing.latestVersion ?? 'v1'
        diffPreview = ((await __lazy568_2()).previewSkillUpdateDiff)(existing.instructions, verification.bundle.instructions)
      }
    }
    sendRedactedJson(res, 200, {
      ok: verification.ok,
      errors: verification.errors,
      warnings: verification.warnings,
      secretFindingsCount: verification.secretFindingsCount,
      computedBundleSha256: verification.computedBundleSha256,
      existingVersion,
      diffPreview,
    })
  })

  app.post('/api/skills/offline-bundle/import', requireScope('admin'), requireOperatorRole, async (req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    const schema = z.object({
      bundle: z.unknown(),
      dryRun: z.boolean().optional().default(true),
      reason: z.string().max(240).optional(),
    })
    const parsed = schema.safeParse(req.body)
    if (!parsed.success) {
      sendRedactedJson(res, 400, { ok: false, error: 'invalid-bundle-import-request' })
      return
    }
    const { verifyOfflineSkillBundle } = await import('../route-helpers-r567.js')
    const verification = verifyOfflineSkillBundle(parsed.data.bundle)
    if (!verification.ok || !verification.bundle) {
      sendRedactedJson(res, 400, {
        ok: false,
        errors: verification.errors,
        warnings: verification.warnings,
        secretFindingsCount: verification.secretFindingsCount,
      })
      return
    }
    const bundle = verification.bundle
    const existing = await stores.skills.read(bundle.slug, true)
    const diffPreview = ((await __lazy568_2()).previewSkillUpdateDiff)(existing?.instructions ?? '', bundle.instructions)
    if (parsed.data.dryRun !== false) {
      sendRedactedJson(res, 200, {
        ok: true,
        dryRun: true,
        wouldCreate: !existing,
        existingVersion: existing?.latestVersion ?? null,
        diffPreview,
        warnings: verification.warnings,
        secretFindingsCount: 0,
      })
      return
    }
    const caller = (req as unknown as Request & { caller: AuthenticatedCaller }).caller
    const saved = await stores.skills.save(
      {
        name: bundle.name,
        description: bundle.description,
        instructions: bundle.instructions,
        files: bundle.files,
        overwrite: Boolean(existing),
        author: caller.label,
        source: `offline-bundle:${bundle.canonicalVersionKey}`,
        reason: parsed.data.reason ?? `Offline bundle import (${bundle.versionId})`,
      },
      bundle.slug,
    )
    await stores.skillGate.registerCandidate(saved.record.name, saved.record.slug)
    sendRedactedJson(res, 201, {
      ok: true,
      dryRun: false,
      created: saved.created,
      record: saved.record,
      version: saved.version,
      previousVersion: existing?.latestVersion ?? null,
      rollbackHint: `POST /api/skills/${bundle.slug}/rollback`,
    })
  })

  // --- Eval Suites & Benchmarks ---
  app.get('/api/evals', requireScope('memory:read'), async (req, res) => {
    const skillSlug = typeof req.query.skillSlug === 'string' ? req.query.skillSlug : undefined
    const [suites, results] = await Promise.all([
      stores.evals.listSuites(skillSlug),
      stores.evals.listResults({ skillSlug, limit: 60 }),
    ])
    const lang = resolveServerLang(req.query.lang, req.header('accept-language'))
    sendRedactedJson(res, 200, localizeSeed({ suites, results }, lang))
  })

  app.post('/api/evals/suites', requireScope('admin'), requireOperatorRole, async (req, res) => {
    const schema = z.object({
      id: z.string().max(80).optional(),
      name: z.string().min(2).max(120),
      description: z.string().min(2).max(500),
      targetSkillSlug: z.string().max(120).nullable().optional(),
      prompt: z.string().min(5).max(10_000),
      allowedToolGroups: z.array(z.string().max(40)).optional(),
      maxSteps: z.number().int().min(1).max(20).optional(),
      timeoutMs: z.number().int().min(5_000).max(180_000).optional(),
      assertions: z
        .array(
          z.object({
            kind: z.enum(['tool_called', 'no_tool_errors', 'output_contains', 'output_not_contains', 'file_exists', 'max_tokens']),
            target: z.string().max(300),
            description: z.string().min(2).max(300),
          }),
        )
        .min(1),
    })
    const parsed = schema.safeParse(req.body)
    if (!parsed.success) {
      sendRedactedJson(res, 400, { error: parsed.error.issues[0]?.message ?? 'Nieprawidłowa definicja zestawu testowego.' })
      return
    }
    const suite = await stores.evals.saveSuite(parsed.data)
    if (suite.targetSkillSlug) {
      await stores.graph.addEdge({
        fromKind: 'eval',
        fromId: suite.id,
        toKind: 'skill',
        toId: suite.targetSkillSlug,
        relation: 'validates_skill',
        author: 'operator',
      })
    }
    sendRedactedJson(res, 201, { suite })
  })

  app.delete('/api/evals/suites/:id', requireScope('admin'), requireOperatorRole, async (req, res) => {
    const deleted = await stores.evals.deleteSuite(req.params.id!)
    sendRedactedJson(res, deleted ? 200 : 404, { deleted })
  })

  app.post('/api/evals/suites/:id/run', requireScope('admin'), requireOperatorRole, async (req, res) => {
    const schema = z.object({
      trainingId: z.string().trim().min(1).max(100).optional(),
      skillVersion: z.string().max(20).optional(),
      idempotencyKey: z.string().max(120).optional(),
    })
    const parsed = schema.safeParse(req.body ?? {})
    if (!parsed.success) {
      sendRedactedJson(res, 400, { error: 'Nieprawidłowe parametry oceny.' })
      return
    }
    const suite = await stores.evals.getSuite(req.params.id!)
    if (!suite) {
      sendRedactedJson(res, 404, { error: 'Nie znaleziono zestawu ewaluacyjnego.' })
      return
    }
    try {
      const { trainingId, idempotencyKey } = parsed.data
      const training = trainingId ? await stores.teamSkillMatrix.pendingTraining(trainingId) : null
      const skillVersion = parsed.data.skillVersion ?? training?.assignedVersion ?? null
      if (trainingId && (!training || !skillVersion || training.assignedVersion !== skillVersion ||
          training.skillSlug !== suite.targetSkillSlug || !suite.assertions.length ||
          (await stores.skills.read(training.skillSlug, true))?.latestVersion !== skillVersion)) {
        sendRedactedJson(res, 409, { error: 'Wymagane są aktywne szkolenie, zgodna wersja umiejętności i odpowiedni zestaw testów.' })
        return
      }
      const evalLang = resolveServerLang(req.query.lang, req.header('accept-language'))
      const started = await runner.startRun({
        idempotencyKey,
        trainingAssignmentId: trainingId,
        accountingAgentId: training && AGENT_ID_PATTERNS.agent.test(training.agentId) ? training.agentId : undefined,
        lang: evalLang,
        title: `Benchmark: ${suite.name} (${skillVersion ?? 'latest'})`,
        prompt: suite.prompt,
        skillSlug: suite.targetSkillSlug,
        skillVersion,
        evalSuiteId: suite.id,
        allowedToolGroups: suite.allowedToolGroups,
        maxSteps: suite.maxSteps,
        maxDurationMs: suite.timeoutMs,
      })

      if (!started.created) {
        sendRedactedJson(res, 202, { run: started.run, suite })
        return
      }
      // Wait asynchronously and persist evaluation assertions when the run finishes
      void runner
        .waitForCompletion(started.run.id, suite.timeoutMs + 15_000)
        .then(async (completedRun: any) => {
          const evalRecord = await ((await __lazy_5()).evaluateRunAgainstSuite)(stores, suite, completedRun, evalLang)
          hub.publish('eval_completed', { evalId: evalRecord.id, suiteId: suite.id, passed: evalRecord.passed })
        })
        .catch(() => undefined)

      sendRedactedJson(res, 202, { run: started.run, suite })
    } catch (error: any) {
      sendRedactedJson(res, 500, { error: describeError(error) })
    }
  })

  // --- Traces, Context Budget & Reflections ---
  app.get('/api/traces', requireScope('traces:read'), async (req, res) => {
    const access = ownerAccessFor(req)
    const sessionId = typeof req.query.sessionId === 'string' && req.query.sessionId ? req.query.sessionId : undefined
    const tool = typeof req.query.tool === 'string' && req.query.tool ? req.query.tool : undefined
    const status = req.query.status === 'ok' || req.query.status === 'error' ? req.query.status : undefined
    // Roadmap P7: one trace id spans a whole request, so the console can show
    // every activity entry under it and filter on it.
    const traceId =
      typeof req.query.traceId === 'string' && /^[0-9a-f]{32}$/i.test(req.query.traceId)
        ? req.query.traceId.toLowerCase()
        : undefined
    const limit = Number.parseInt(String(req.query.limit ?? '200'), 10) || 200

    const [events, handoverList] = await Promise.all([
      stores.traces.read({ sessionId, tool, status, traceId, limit, access }),
      stores.handovers.list(500),
    ])
    const analysis = await stores.traces.analyze(
      { sessionId, tool, status, traceId, limit: 1000, access },
      new Set(handoverList.map((h: any) => h.sessionId)),
    )
    sendRedactedJson(res, 200, { events, analysis })
  })
}
