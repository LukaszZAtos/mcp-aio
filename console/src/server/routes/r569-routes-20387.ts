/* R569: route group moved out of server.ts; registered during app creation. */
import type { Express } from 'express'
import type { AuthenticatedCaller } from '../../../server.js'
import type { Request, Response, RequestHandler, NextFunction } from 'express'
import type { GOAL_STATUSES as GOAL_STATUSES } from '../../../agent-env-mcp-server/src/store/goals.js'
import {
  localizedToolPreview,
  toolLanguageCatalogSummary,
  toolLanguageSamples,
  TOOL_LANGUAGE_LANGUAGES,
} from '../../../agent-env-mcp-server/src/lib/tool-language.js'
import { matchAcceptLanguage } from '../../../agent-env-mcp-server/src/lib/user-language.js'

export interface R569Deps {
  app?: Express
  MCP_CLIENT_PROFILES: any
  MCP_PROFILE_IDS: any
  PathError: any
  SCOPES: any
  __lazy568_12: any
  __lazy568b_1: any
  __lazy_4: any
  basename: any
  describeError: any
  getOAuthService: any
  goalVerifyDeps: any
  hub: any
  localizeSeed: any
  readTextFile: any
  recordConfigAudit: any
  requestBaseUrl: any
  requireOperatorRole: any
  requireScope: any
  resolveInsideReal: any
  resolveServerLang: any
  sendRedactedJson: any
  skillSync: any
  stores: import('../../../agent-env-mcp-server/src/runtime.js').UnifiedStores
  walk: any
  workspaceProbe: any
  z: typeof import('zod').z
}

export function register(app: Express, deps: R569Deps): void {
  const {
    MCP_CLIENT_PROFILES,
    MCP_PROFILE_IDS,
    PathError,
    SCOPES,
    __lazy568_12,
    __lazy568b_1,
    __lazy_4,
    basename,
    describeError,
    getOAuthService,
    goalVerifyDeps,
    hub,
    localizeSeed,
    readTextFile,
    recordConfigAudit,
    requestBaseUrl,
    requireOperatorRole,
    requireScope,
    resolveInsideReal,
    resolveServerLang,
    sendRedactedJson,
    skillSync,
    stores,
    walk,
    workspaceProbe,
    z,
  } = deps

  app.get('/api/goals', requireScope('traces:read'), requireOperatorRole, async (req, res) => {
    try {
      const statusRaw = typeof req.query.status === 'string' ? req.query.status : undefined
      const status =
        statusRaw && (((await __lazy_4()).GOAL_STATUSES) as readonly string[]).includes(statusRaw)
          ? (statusRaw as (typeof GOAL_STATUSES)[number])
          : undefined
      const [items, counts] = await Promise.all([stores.goals.list({ status, limit: 100 }), stores.goals.counts()])
      const lang = resolveServerLang(req.query.lang, req.header('accept-language'))
      sendRedactedJson(res, 200, localizeSeed({ items, counts }, lang))
    } catch (error: any) {
      sendRedactedJson(res, 500, { error: describeError(error) })
    }
  })

  app.post('/api/goals', requireScope('admin'), requireOperatorRole, async (req, res) => {
    const schema = z.object({
      title: z.string().min(2).max(160),
      objective: z.string().min(4).max(4000),
      priority: z.enum(((await __lazy_4()).GOAL_PRIORITIES)).default('medium'),
      tags: z.array(z.string().min(1).max(40)).max(20).optional().default([]),
      criteria: z
        .array(
          z.object({
            title: z.string().min(1).max(240),
            kind: z.enum(((await __lazy_4()).GOAL_CRITERION_KINDS)).default('manual'),
            target: z.string().max(300).nullable().optional(),
            expectedText: z.string().max(300).nullable().optional(),
          }),
        )
        .max(30)
        .optional()
        .default([]),
      linkedTaskIds: z.array(z.string().min(1).max(80)).max(50).optional().default([]),
      linkedMemoryKeys: z.array(z.string().min(1).max(200)).max(50).optional().default([]),
      linkedSkillSlugs: z.array(z.string().min(1).max(120)).max(30).optional().default([]),
      createTasksFromCriteria: z.boolean().optional().default(false),
    })
    const parsed = schema.safeParse(req.body)
    if (!parsed.success) {
      sendRedactedJson(res, 400, { error: 'Nieprawidłowa definicja celu lub kryteriów.' })
      return
    }
    try {
      const caller = (req as unknown as Request & { caller: AuthenticatedCaller }).caller
      const linkedTaskIds = [...parsed.data.linkedTaskIds]
      if (parsed.data.createTasksFromCriteria && parsed.data.criteria.length > 0) {
        for (const crit of parsed.data.criteria.slice(0, 15)) {
          const task = await stores.tasks.add({
            title: `[Cel: ${parsed.data.title.slice(0, 40)}] ${crit.title}`,
            note: crit.target ? `Kryterium ${crit.kind}: ${crit.target}` : `Kryterium ${crit.kind}`,
            agent: caller.label,
          })
          linkedTaskIds.push(task.id)
        }
      }
      const goal = await stores.goals.create({
        title: parsed.data.title,
        objective: parsed.data.objective,
        priority: parsed.data.priority,
        tags: parsed.data.tags,
        criteria: parsed.data.criteria,
        linkedTaskIds,
        linkedMemoryKeys: parsed.data.linkedMemoryKeys,
        linkedSkillSlugs: parsed.data.linkedSkillSlugs,
        ownerAgent: caller.label,
      })
      hub.publish('goals_updated', { action: 'created', goalId: goal.id })
      sendRedactedJson(res, 201, { goal })
    } catch (error: any) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })

  app.get('/api/goals/:id', requireScope('traces:read'), requireOperatorRole, async (req, res) => {
    const goal = await stores.goals.get(req.params.id!)
    if (!goal) {
      sendRedactedJson(res, 404, { error: 'Nie znaleziono celu.' })
      return
    }
    sendRedactedJson(res, 200, { goal })
  })

  app.patch('/api/goals/:id', requireScope('admin'), requireOperatorRole, async (req, res) => {
    const schema = z.object({
      title: z.string().min(2).max(160).optional(),
      objective: z.string().min(4).max(4000).optional(),
      status: z.enum(((await __lazy_4()).GOAL_STATUSES)).optional(),
      priority: z.enum(((await __lazy_4()).GOAL_PRIORITIES)).optional(),
      tags: z.array(z.string().min(1).max(40)).max(20).optional(),
      nextAction: z.string().max(500).nullable().optional(),
      addCriteria: z
        .array(
          z.object({
            title: z.string().min(1).max(240),
            kind: z.enum(((await __lazy_4()).GOAL_CRITERION_KINDS)).default('manual'),
            target: z.string().max(300).nullable().optional(),
            expectedText: z.string().max(300).nullable().optional(),
          }),
        )
        .max(20)
        .optional(),
      updateCriterion: z
        .object({
          criterionId: z.string().min(1).max(80),
          status: z.enum(['pending', 'passed', 'failed']).optional(),
          evidence: z.string().max(600).nullable().optional(),
          title: z.string().min(1).max(240).optional(),
        })
        .optional(),
      linkTaskIds: z.array(z.string().min(1).max(80)).max(30).optional(),
      linkMemoryKeys: z.array(z.string().min(1).max(200)).max(30).optional(),
      linkSkillSlugs: z.array(z.string().min(1).max(120)).max(20).optional(),
    })
    const parsed = schema.safeParse(req.body)
    if (!parsed.success) {
      sendRedactedJson(res, 400, { error: 'Nieprawidłowa aktualizacja celu.' })
      return
    }
    try {
      const updated = await stores.goals.update(req.params.id!, parsed.data)
      if (!updated) {
        sendRedactedJson(res, 404, { error: 'Nie znaleziono celu.' })
        return
      }
      hub.publish('goals_updated', { action: 'updated', goalId: updated.id, progressPct: updated.progressPct })
      sendRedactedJson(res, 200, { goal: updated })
    } catch (error: any) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })

  app.post('/api/goals/:id/verify', requireScope('admin'), requireOperatorRole, async (req, res) => {
    try {
      const caller = (req as unknown as Request & { caller: AuthenticatedCaller }).caller
      const result = await stores.goals.verify(req.params.id!, goalVerifyDeps, caller.label)
      hub.publish('goals_updated', {
        action: result.newlyAchieved ? 'achieved' : 'verified',
        goalId: result.goal.id,
        progressPct: result.progressPct,
      })
      sendRedactedJson(res, 200, result)
    } catch (error: any) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })

  app.post('/api/goals/:id/checkpoints', requireScope('admin'), requireOperatorRole, async (req, res) => {
    const schema = z.object({
      kind: z.enum(['progress', 'decision', 'blocker']).default('progress'),
      summary: z.string().min(2).max(2000),
      nextStep: z.string().max(500).nullable().optional(),
      status: z.enum(((await __lazy_4()).GOAL_STATUSES)).optional(),
    })
    const parsed = schema.safeParse(req.body)
    if (!parsed.success) {
      sendRedactedJson(res, 400, { error: 'Podaj treść wpisu postępu (min. 2 znaki).' })
      return
    }
    try {
      const caller = (req as unknown as Request & { caller: AuthenticatedCaller }).caller
      const goal = await stores.goals.logCheckpoint(req.params.id!, {
        kind: parsed.data.kind,
        summary: parsed.data.summary,
        nextStep: parsed.data.nextStep ?? null,
        status: parsed.data.status,
        agent: caller.label,
      })
      if (!goal) {
        sendRedactedJson(res, 404, { error: 'Nie znaleziono celu.' })
        return
      }
      hub.publish('goals_updated', { action: 'checkpoint', goalId: goal.id })
      sendRedactedJson(res, 201, { goal })
    } catch (error: any) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })

  app.get('/api/goals/:id/brief', requireScope('traces:read'), requireOperatorRole, async (req, res) => {
    try {
      const verifyFirst = req.query.verify !== '0' && req.query.verify !== 'false'
      const brief = await stores.goals.buildResumeBrief(req.params.id!, goalVerifyDeps, {
        verifyFirst,
        actor: 'rest-brief',
      })
      sendRedactedJson(res, 200, brief)
    } catch (error: any) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })

  app.delete('/api/goals/:id', requireScope('admin'), requireOperatorRole, async (req, res) => {
    const removed = await stores.goals.remove(req.params.id!)
    if (removed) hub.publish('goals_updated', { action: 'deleted', goalId: req.params.id })
    sendRedactedJson(res, removed ? 200 : 404, { removed })
  })

  // --- Workspace Explorer & Sources ---
  app.get('/api/workspace/diagnostics', requireScope('memory:read'), async (req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    const { resolveAllowedProjectPath } = await import('../route-helpers-r566.js')
    const expected = req.query.revision
    if (expected !== undefined && (typeof expected !== 'string' || !/^[a-f0-9]{40}$/i.test(expected))) {
      sendRedactedJson(res, 400, { error: 'invalid-revision' })
      return
    }
    const projectId = typeof req.query.projectId === 'string' ? req.query.projectId.trim() : ''
    let targetDir = stores.config.workspaceDir
    let logFn = () => stores.git.log(1)
    if (projectId) {
      const resolved = await resolveAllowedProjectPath(stores.config, projectId)
      if (!resolved) {
        sendRedactedJson(res, 404, { error: 'project_not_allowed' })
        return
      }
      targetDir = resolved
      const { GitService } = await import('../../../agent-env-mcp-server/src/git/service.js')
      const git = new GitService({ ...stores.config, workspaceDir: resolved })
      logFn = () => git.log(1)
    }
    const result = await workspaceProbe(targetDir, logFn, expected)
    sendRedactedJson(res, 200, result)
  })

  app.get('/api/workspace/projects', requireScope('memory:read'), async (_req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    const { listAllowedProjects } = await import('../route-helpers-r566.js')
    const result = await listAllowedProjects(stores.config)
    sendRedactedJson(res, 200, result)
  })

  app.get('/api/workspace/binding', requireScope('memory:read'), async (req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    const expected = req.query.revision
    if (expected !== undefined && (typeof expected !== 'string' || !/^[a-f0-9]{40}$/i.test(expected))) {
      sendRedactedJson(res, 400, { error: 'invalid-revision' })
      return
    }
    const projectId = typeof req.query.projectId === 'string' && req.query.projectId.trim()
      ? req.query.projectId.trim()
      : undefined
    const client = typeof req.query.client === 'string' && req.query.client.trim()
      ? req.query.client.trim().slice(0, 80)
      : undefined
    const requiredScopes = typeof req.query.requiredScopes === 'string' && req.query.requiredScopes.trim()
      ? req.query.requiredScopes.split(',').map((s) => s.trim()).filter(Boolean).slice(0, 12)
      : undefined
    const { diagnoseProjectBinding } = await import('../route-helpers-r566.js')
    const caller = (req as unknown as Request & { caller?: AuthenticatedCaller }).caller
    const result = await diagnoseProjectBinding({
      config: stores.config,
      caller: {
        tokenId: caller?.tokenId ?? `role:${caller?.role ?? 'unknown'}`,
        label: caller?.label ?? 'unknown',
        role: caller?.role ?? 'agent',
        scopes: caller?.scopes ?? [],
        mcpProfile: caller?.mcpProfile ?? null,
      },
      projectId,
      expectedRevision: expected,
      client,
      requiredScopes,
    })
    sendRedactedJson(res, 200, result)
  })

  app.post('/api/workspace/binding/verify', requireScope('memory:read'), async (req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    const schema = z.object({
      projectId: z.string().min(1).max(64),
      expectedRevision: z.string().regex(/^[a-f0-9]{40}$/i).optional(),
      bindingToken: z.string().min(16).max(128).optional(),
    })
    const parsed = schema.safeParse(req.body)
    if (!parsed.success) {
      sendRedactedJson(res, 400, { ok: false, error: 'invalid-binding-request' })
      return
    }
    const { verifyWriteBinding } = await import('../route-helpers-r566.js')
    const caller = (req as unknown as Request & { caller?: AuthenticatedCaller }).caller
    const result = await verifyWriteBinding({
      config: stores.config,
      caller: {
        tokenId: caller?.tokenId ?? `role:${caller?.role ?? 'unknown'}`,
        label: caller?.label ?? 'unknown',
        role: caller?.role ?? 'agent',
        scopes: caller?.scopes ?? [],
        mcpProfile: caller?.mcpProfile ?? null,
      },
      projectId: parsed.data.projectId,
      expectedRevision: parsed.data.expectedRevision,
      bindingToken: parsed.data.bindingToken,
    })
    const status = result.ok ? 200 : result.reason === 'missing_write_scope' ? 403 : 409
    sendRedactedJson(res, status, result)
  })

  app.get('/api/workspace/files', requireScope('memory:read'), async (_req, res) => {
    const entries = await walk(stores.config.workspaceDir, { limit: 250, depth: 3 })
    const filtered = entries.filter(
      (e: any) =>
        !e.path.startsWith('node_modules') &&
        !e.path.startsWith('.git') &&
        !e.path.startsWith('.agent-env/secrets') &&
        !e.path.startsWith('dist'),
    )
    sendRedactedJson(res, 200, { root: stores.config.workspaceDir, entries: filtered })
  })

  app.get('/api/workspace/file', requireScope('memory:read'), async (req, res) => {
    const relPath = typeof req.query.path === 'string' ? req.query.path.trim() : ''
    if (!relPath) {
      sendRedactedJson(res, 400, { error: 'Podaj ścieżkę względną pliku.' })
      return
    }
    if (relPath.includes('secrets.json') || relPath.startsWith('.env')) {
      sendRedactedJson(res, 403, { error: 'Odczyt plików z sekretami przez eksplorator jest zablokowany.' })
      return
    }
    try {
      const fullPath = await resolveInsideReal(stores.config.workspaceDir, relPath)
      const canonicalName = basename(fullPath)
      if (canonicalName.includes('secrets.json') || canonicalName.startsWith('.env')) {
        sendRedactedJson(res, 403, { error: 'Odczyt plików z sekretami przez eksplorator jest zablokowany.' })
        return
      }
      const content = await readTextFile(fullPath)
      if (content === null) {
        sendRedactedJson(res, 404, { error: 'Plik nie istnieje lub nie jest plikiem tekstowym.' })
        return
      }
      const truncated = content.length > 40_000
      sendRedactedJson(res, 200, {
        path: relPath,
        content: truncated ? content.slice(0, 40_000) : content,
        truncated,
        totalChars: content.length,
      })
    } catch (error: any) {
      if (error instanceof PathError) {
        sendRedactedJson(res, 403, { error: error.message })
        return
      }
      sendRedactedJson(res, 500, { error: describeError(error) })
    }
  })

  app.get('/api/sources', requireScope('memory:read'), async (_req, res) => {
    await skillSync.hydrate()
    const [sources, catalogInfo] = await Promise.all([
      stores.sources.list(),
      stores.sources.catalogInfo(),
    ])
    const { catalogSchedule } = await __lazy568b_1()
    sendRedactedJson(res, 200, {
      sources: sources.map((s: any) => ({
        ...s,
        cachedCount: catalogInfo.get(s.id)?.count ?? null,
        cachedAt: catalogInfo.get(s.id)?.fetchedAt ?? null,
        schedule: catalogSchedule(s, stores.config.skillSyncEnabled),
      })),
      skillSync: skillSync.status(),
    })
  })

  app.post('/api/sources/:id/browse', requireScope('memory:read'), async (req, res) => {
    try {
      const source = await stores.sources.get(req.params.id!)
      if (!source) {
        sendRedactedJson(res, 404, { error: 'Nie znaleziono źródła katalogu.' })
        return
      }
      const query = typeof req.body?.query === 'string' ? req.body.query.trim().toLowerCase() : ''
      const refresh = Boolean(req.body?.refresh)
      const result = await ((await __lazy568b_1()).loadCatalog)({
        source,
        store: stores.sources,
        config: stores.config,
        ...(query ? { query } : {}),
        refresh,
      })
      const entries = result.catalog.entries
      const skills = query && source.kind !== 'skills-sh'
        ? entries.filter((s: any) => s.name.toLowerCase().includes(query) || s.description.toLowerCase().includes(query))
        : entries
      sendRedactedJson(res, 200, {
        source: (await stores.sources.get(source.id)) ?? source,
        fromCache: result.fromCache,
        refreshFailed: result.refreshFailed,
        ...(!query || (source.kind !== 'mcp' && source.kind !== 'skills-sh')
          ? { cachedCount: entries.length } : {}),
        fetchedAt: result.catalog.fetchedAt,
        skills: skills.slice(0, 80),
      })
    } catch (error: any) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })

  app.post('/api/sources/:id/import', requireScope('admin'), requireOperatorRole, async (req, res) => {
    const schema = z.object({
      name: z.string().min(1).max(120),
      path: z.string().max(512).optional(),
      query: z.string().max(200).optional(),
      overwrite: z.boolean().default(false),
    })
    const parsed = schema.safeParse(req.body)
    if (!parsed.success) {
      sendRedactedJson(res, 400, { error: 'Podaj nazwę skilla do zaimportowania.' })
      return
    }
    try {
      const caller = (req as unknown as Request & { caller: AuthenticatedCaller }).caller
      const source = await stores.sources.get(req.params.id!)
      if (!source) {
        sendRedactedJson(res, 404, { error: 'Nie znaleziono źródła.' })
        return
      }
      const { imported } = await ((await __lazy568_12()).importFromSource)({
        source,
        sources: stores.sources,
        skills: stores.skills,
        config: stores.config,
        name: parsed.data.name,
        path: parsed.data.path,
        query: source.kind === 'skills-sh' ? parsed.data.query : undefined,
        agent: caller.label,
        overwrite: parsed.data.overwrite,
        onInstalled: (name: any, slug: any) => stores.skillGate.registerCandidate(name, slug),
      })
      sendRedactedJson(res, 201, { imported })
    } catch (error: any) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })

  // --- Access Tokens & Encrypted Secrets ---
  // R588: SEP-2792 console preview — detected language choice and how an agent sees a tool.
  app.get('/api/tool-language', requireScope('memory:read'), async (req, res) => {
    const queryLang = typeof req.query.lang === 'string' ? req.query.lang.trim() : ''
    const requested = queryLang || (req.header('accept-language') ?? 'en')
    const lang = matchAcceptLanguage(requested).lang
    const samples = toolLanguageSamples(lang)
    const requestedTool = typeof req.query.tool === 'string' ? req.query.tool.trim() : ''
    const tool = (requestedTool ? localizedToolPreview(requestedTool, lang) : null) ?? samples[0] ?? null
    sendRedactedJson(res, 200, {
      languages: TOOL_LANGUAGE_LANGUAGES,
      lang,
      requested,
      summary: toolLanguageCatalogSummary(),
      tools: samples,
      tool,
    })
  })

  app.get('/api/access', requireScope('memory:read'), async (req, res) => {
    const [tokens, secrets, apps, defaultBudgetPolicy] = await Promise.all([
      stores.tokens.list(),
      stores.secrets.list(),
      stores.apps.list(),
      stores.tokens.getDefaultBudgetPolicy(),
    ])
    const publicBaseUrl = requestBaseUrl(req)
    sendRedactedJson(res, 200, {
      tokens,
      secrets,
      scopes: SCOPES,
      apps,
      // R586: compact policy summary so the Access view can explain which
      // budget a new key receives. Policy history stays admin-only in config-audit.
      defaultBudgetPolicy: {
        policy: defaultBudgetPolicy.policy,
        source: defaultBudgetPolicy.source,
        enabled: defaultBudgetPolicy.enabled,
      },
      mcpProfiles: MCP_CLIENT_PROFILES.map((p: any) => ({
        id: p.id,
        name: p.name,
        groups: p.groups,
      })),
      mcpHttpBaseUrl: `${publicBaseUrl.replace(/\/+$/, '')}/mcp`,
    })
  })

  app.post('/api/tokens', requireScope('admin'), requireOperatorRole, async (req, res) => {
    const schema = z.object({
      label: z.string().min(1).max(80),
      role: z.enum(['admin', 'agent']).default('agent'),
      scopes: z.array(z.enum(SCOPES)).optional(),
      mcpProfile: z.enum(MCP_PROFILE_IDS).nullable().optional(),
      mcpAllowedGroups: z.array(z.string().min(1).max(40)).max(32).nullable().optional(),
      defaultSessionId: z.string().max(64).nullable().optional(),
      expiresInDays: z.number().int().min(1).max(3650).nullable().optional(),
      budget: z.unknown().optional(),
      // R581: false opts this new key out of the default budget policy.
      useDefaultBudget: z.boolean().optional(),
    })
    const parsed = schema.safeParse(req.body)
    if (!parsed.success) {
      sendRedactedJson(res, 400, { error: parsed.error.issues[0]?.message ?? 'Nieprawidłowe parametry tokenu.' })
      return
    }
    try {
      const created = await stores.tokens.create({
        ...parsed.data,
        defaultSessionId: parsed.data.defaultSessionId?.trim() || null,
        ...(parsed.data.budget !== undefined ? { budget: parsed.data.budget } : {}),
        ...(parsed.data.useDefaultBudget !== undefined ? { useDefaultBudget: parsed.data.useDefaultBudget } : {}),
      })
      await recordConfigAudit(req, {
        category: 'key',
        action: 'create',
        target: created.record.id,
        before: null,
        after: {
          id: created.record.id,
          label: created.record.label,
          role: created.record.role,
          scopes: created.record.scopes,
          active: created.record.active,
          budget: created.budget,
        },
      })
      // Plaintext token returned ONCE directly without redaction of the newly minted token string
      res.status(201).setHeader('Cache-Control', 'no-store').json({
        record: created.record,
        token: created.token,
        budget: created.budget,
      })
    } catch (error: any) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })

  app.delete('/api/tokens/:id', requireScope('admin'), requireOperatorRole, async (req, res) => {
    const beforeToken = (await stores.tokens.list()).find((token: any) => token.id === req.params.id!) ?? null
    const revoked = await stores.tokens.revoke(req.params.id!)
    if (!revoked) {
      sendRedactedJson(res, 404, { error: 'Nie znaleziono tokenu.' })
      return
    }
    await (await getOAuthService()).revokeByAccessTokenId(req.params.id!).catch(() => null)
    await recordConfigAudit(req, {
      category: 'key',
      action: 'revoke',
      target: req.params.id!,
      before: beforeToken
        ? { id: beforeToken.id, label: beforeToken.label, role: beforeToken.role, scopes: beforeToken.scopes, active: true }
        : null,
      after: { id: revoked.id, label: revoked.label, role: revoked.role, scopes: revoked.scopes, active: false },
    })
    sendRedactedJson(res, 200, { token: revoked })
  })

  app.post('/api/secrets', requireScope('admin'), requireOperatorRole, async (req, res) => {
    const schema = z.object({
      name: z.string().min(1).max(80),
      value: z.string().min(1).max(16_000),
      description: z.string().max(300).optional(),
      overwrite: z.boolean().default(true),
    })
    const parsed = schema.safeParse(req.body)
    if (!parsed.success) {
      sendRedactedJson(res, 400, { error: parsed.error.issues[0]?.message ?? 'Nieprawidłowy sekret.' })
      return
    }
    try {
      const caller = (req as unknown as Request & { caller: AuthenticatedCaller }).caller
      const result = await stores.secrets.set({
        name: parsed.data.name,
        value: parsed.data.value,
        description: parsed.data.description,
        overwrite: parsed.data.overwrite,
        agent: caller.label,
      })
      sendRedactedJson(res, result.status === 'created' ? 201 : 200, {
        status: result.status,
        meta: result.secret,
      })
    } catch (error: any) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })

  app.delete('/api/secrets/:name', requireScope('admin'), requireOperatorRole, async (req, res) => {
    const removed = await stores.secrets.remove(req.params.name!)
    sendRedactedJson(res, removed ? 200 : 404, { removed })
  })
}
