/* R569: route group moved out of server.ts; registered during app creation. */
import type { Express } from 'express'
import type { AuthenticatedCaller } from '../../../server.js'
import type { Request, Response, RequestHandler, NextFunction } from 'express'

export interface R569Deps {
  app?: Express
  OutcomeStore: any
  __lazy568_1: any
  __lazy568_13: any
  __lazy568b_0: any
  describeError: any
  loadCurrentTriggerManifest: any
  ownerAccessFor: any
  requireAnyScope: any
  requireOperatorRole: any
  requireScope: any
  sendRedactedJson: any
  stores: import('../../../agent-env-mcp-server/src/runtime.js').UnifiedStores
  z: typeof import('zod').z
}

export function register(app: Express, deps: R569Deps): void {
  const {
    OutcomeStore,
    __lazy568_1,
    __lazy568_13,
    __lazy568b_0,
    describeError,
    loadCurrentTriggerManifest,
    ownerAccessFor,
    requireAnyScope,
    requireOperatorRole,
    requireScope,
    sendRedactedJson,
    stores,
    z,
  } = deps

  app.get('/api/skills/triggers', requireAnyScope(['skills:read', 'memory:read']), async (_req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    const manifest = await loadCurrentTriggerManifest()
    sendRedactedJson(res, 200, { ok: true, manifest })
  })

  app.get('/api/skills/effectiveness', requireAnyScope(['skills:read', 'memory:read']), async (req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    const parsedDays = typeof req.query.days === 'string' ? Number.parseInt(req.query.days, 10) : 30
    const days = Number.isFinite(parsedDays) ? Math.max(1, Math.min(parsedDays, 90)) : 30
    const slugFilter = typeof req.query.slug === 'string' ? req.query.slug.trim() : undefined
    const outcomesStore = new OutcomeStore(stores.config.outcomesFile)
    const access = ownerAccessFor(req)
    const [traces, outcomesData] = await Promise.all([
      stores.traces.read({ limit: 5000, access }),
      outcomesStore.all(),
    ])
    const ownedSessionIds = new Set<string>(
      traces.map((trace: any) => trace.sessionId).filter((id: any): id is string => typeof id === 'string' && id.length > 0),
    )
    const { filterOutcomesToOwnedSessions, computeSkillEffectiveness } = await import('../route-helpers-r567.js')
    const outcomes = filterOutcomesToOwnedSessions(outcomesData.records, ownedSessionIds, access.operator === true)
    const report = computeSkillEffectiveness({
      days,
      slugFilter,
      outcomes,
      traces,
    })
    sendRedactedJson(res, 200, { ok: true, ...report })
  })

  app.post('/api/skills/compare-versions', requireAnyScope(['skills:read', 'memory:read']), async (req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    const schema = z.object({
      baselineVersion: z.string().min(1).max(80),
      candidateVersion: z.string().min(1).max(80),
      trials: z
        .array(
          z.object({
            taskId: z.string().min(1).max(120),
            runId: z.string().min(1).max(120),
            version: z.string().min(1).max(80),
            status: z.enum(['pass', 'fail', 'blocked', 'incident']),
            durationMs: z.number().int().min(0).optional(),
            tokens: z.number().int().min(0).optional(),
            costMicroUsd: z.number().int().min(0).optional(),
          }),
        )
        .min(1)
        .max(1000),
    })
    const parsed = schema.safeParse(req.body ?? {})
    if (!parsed.success) {
      sendRedactedJson(res, 400, { ok: false, error: 'invalid-skill-compare-request' })
      return
    }
    const { compareSkillVersions } = await import('../route-helpers-r567.js')
    const result = compareSkillVersions(parsed.data)
    sendRedactedJson(res, result.ok ? 200 : result.statusCode, result)
  })

  app.post('/api/skills/repo-preview', requireAnyScope(['skills:read', 'memory:read']), async (req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    const schema = z.object({
      candidates: z
        .array(
          z.object({
            name: z.string().min(1).max(120),
            slug: z.string().max(120).optional(),
            path: z.string().max(512).optional(),
            description: z.string().max(500).optional(),
            instructions: z.string().min(1).max(200_000),
            revision: z.string().max(120).nullable().optional(),
            sourceUrl: z.string().max(500).nullable().optional(),
          }),
        )
        .min(1)
        .max(50),
    })
    const parsed = schema.safeParse(req.body ?? {})
    if (!parsed.success) {
      sendRedactedJson(res, 400, { ok: false, error: 'invalid-repo-preview-request' })
      return
    }
    const { repoSkillSlug } = await __lazy568b_0()
    const slugs = [...new Set(parsed.data.candidates.map((c: any) => repoSkillSlug(c)))]
    const loaded = await Promise.all(slugs.map((slug) => stores.skills.read(slug, true).catch(() => null)))
    const installedSkills = loaded.filter((item): item is NonNullable<typeof item> => item !== null)
    const report = ((await __lazy568b_0()).evaluateRepoSkillCandidates)({
      candidates: parsed.data.candidates,
      installedSkills,
    })
    sendRedactedJson(res, 200, { ok: true, ...report })
  })

  app.post('/api/skills/repo-apply', requireScope('admin'), requireOperatorRole, async (req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    const schema = z.object({
      candidate: z.object({
        name: z.string().min(1).max(120),
        slug: z.string().max(120).optional(),
        path: z.string().max(512).optional(),
        description: z.string().max(500).optional(),
        instructions: z.string().min(1).max(200_000),
        revision: z.string().max(120).nullable().optional(),
        sourceUrl: z.string().max(500).nullable().optional(),
      }),
      dryRun: z.boolean().optional().default(true),
      approveUpdate: z.boolean().optional().default(false),
      acknowledgeWarnings: z.boolean().optional().default(false),
      source: z.string().max(120).optional(),
    })
    const parsed = schema.safeParse(req.body ?? {})
    if (!parsed.success) {
      sendRedactedJson(res, 400, { ok: false, error: 'invalid-repo-apply-request' })
      return
    }
    const caller = (req as unknown as Request & { caller?: AuthenticatedCaller }).caller
    const result = await ((await __lazy568b_0()).applyRepoSkillCandidate)({
      candidate: parsed.data.candidate,
      skills: stores.skills,
      dryRun: parsed.data.dryRun,
      approveUpdate: parsed.data.approveUpdate,
      acknowledgeWarnings: parsed.data.acknowledgeWarnings,
      author: caller?.label ?? 'operator',
      source: parsed.data.source,
    })
    if (!result.ok) {
      sendRedactedJson(res, result.statusCode, result)
      return
    }
    sendRedactedJson(res, result.dryRun ? 200 : 201, result)
  })

  app.post('/api/skills/repo-preview/fetch', requireScope('admin'), requireOperatorRole, async (req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    const schema = z.object({
      repo: z.string().min(1).max(500),
      ref: z.string().max(200).optional(),
      path: z.string().max(300).optional(),
      secretName: z.string().min(1).max(80).nullable().optional(),
      authScheme: z.enum(['bearer', 'private-token', 'basic-x-access-token']).optional().default('bearer'),
      includeInstructions: z.boolean().optional().default(false),
    })
    const parsed = schema.safeParse(req.body ?? {})
    if (!parsed.success) {
      sendRedactedJson(res, 400, { ok: false, error: 'invalid-repo-preview-fetch-request' })
      return
    }
    try {
      const report = await ((await __lazy568_13()).previewRepoSkills)(parsed.data, stores.config, stores.skills, stores.secrets)
      sendRedactedJson(res, 200, { ok: true, ...report })
    } catch (error: any) {
      sendRedactedJson(res, 400, { ok: false, error: describeError(error) })
    }
  })

  app.get('/api/skills/installed-sources', requireAnyScope(['skills:read', 'memory:read']), async (_req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    const list = await stores.skills.list()
    const items = list.map((skill: any) => ({
      slug: skill.slug,
      name: skill.name,
      latestVersion: skill.latestVersion ?? 'v1',
      source: skill.source,
      sourceUrl: skill.sourceUrl,
      updatedAt: skill.updatedAt,
      hasRepoSource: Boolean(
        (skill.sourceUrl && /^https:\/\//i.test(skill.sourceUrl)) ||
          (skill.source && /^(?:github|gitlab|bitbucket|codeberg|git):/i.test(skill.source)),
      ),
    }))
    sendRedactedJson(res, 200, { ok: true, total: items.length, items })
  })

  app.post('/api/skills/private-repo/check', requireScope('admin'), requireOperatorRole, async (req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    const schema = z.object({
      url: z.string().min(1).max(1000),
      secretName: z.string().min(1).max(80).nullable().optional(),
      authScheme: z.enum(['bearer', 'private-token', 'basic-x-access-token']).optional().default('bearer'),
      fetchPreview: z.boolean().optional().default(false),
    })
    const parsed = schema.safeParse(req.body ?? {})
    if (!parsed.success) {
      sendRedactedJson(res, 400, { ok: false, error: 'invalid-private-repo-check-request' })
      return
    }
    const urlCheck = await ((await __lazy568_1()).validateRepoUrlNoEmbeddedCredentials)(parsed.data.url)
    if (!urlCheck.ok) {
      sendRedactedJson(res, urlCheck.statusCode, urlCheck)
      return
    }
    const secretName = parsed.data.secretName?.trim() || null
    let secretConfigured = false
    if (secretName) {
      const avail = await stores.secrets.availability([secretName])
      secretConfigured = avail.configured.has(secretName.toLowerCase())
    }
    if (!parsed.data.fetchPreview) {
      sendRedactedJson(res, 200, {
        ok: true,
        cleanUrl: urlCheck.cleanUrl,
        hostname: urlCheck.hostname,
        secretName,
        secretConfigured,
        authScheme: parsed.data.authScheme,
      })
      return
    }
    const fetched = await ((await __lazy568_1()).fetchPrivateRepoSkillText)({
      url: urlCheck.cleanUrl,
      secretName,
      authScheme: parsed.data.authScheme,
      secrets: stores.secrets,
      userAgent: `${stores.config.name}/${stores.config.version}`,
    })
    if (!fetched.ok) {
      sendRedactedJson(res, fetched.statusCode, fetched)
      return
    }
    const scan = ((await __lazy568b_0()).scanSkillInstructions)(fetched.content, 'private-repo-candidate')
    sendRedactedJson(res, 200, {
      ok: true,
      url: fetched.url,
      sha256: fetched.sha256,
      bytes: fetched.bytes,
      authUsed: fetched.authUsed,
      secretName: fetched.secretName,
      scan,
    })
  })
}
