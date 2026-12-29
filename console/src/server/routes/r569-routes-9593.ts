/* R569: route group moved out of server.ts; registered during app creation. */
import type { Express } from 'express'
import type { AuthenticatedCaller } from '../../../server.js'
import type { Request, Response, RequestHandler, NextFunction } from 'express'

export interface R569Deps {
  app?: Express
  describeError: any
  loadCurrentTriggerManifest: any
  recordConfigAudit: any
  requireAnyScope: any
  requireOperatorRole: any
  requireScope: any
  sendRedactedJson: any
  skillProvenanceStore: any
  stores: import('../../../agent-env-mcp-server/src/runtime.js').UnifiedStores
  verifySkillManifest: any
  z: typeof import('zod').z
}

export function register(app: Express, deps: R569Deps): void {
  const {
    describeError,
    loadCurrentTriggerManifest,
    recordConfigAudit,
    requireAnyScope,
    requireOperatorRole,
    requireScope,
    sendRedactedJson,
    skillProvenanceStore,
    stores,
    verifySkillManifest,
    z,
  } = deps

  app.get('/api/skills/provenance', requireAnyScope(['skills:read', 'memory:read']), async (_req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    const [trustedKeys, pins, drift] = await Promise.all([
      skillProvenanceStore.listTrustedKeys(),
      skillProvenanceStore.listPins(),
      skillProvenanceStore.checkInstalledDrift(stores.skills),
    ])
    sendRedactedJson(res, 200, { ok: true, trustedKeys, pins, drift })
  })

  app.post('/api/skills/provenance/keys', requireScope('admin'), requireOperatorRole, async (req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    const schema = z.object({
      label: z.string().min(1).max(120),
      publicKeyPem: z.string().min(1).max(4096),
    })
    const parsed = schema.safeParse(req.body ?? {})
    if (!parsed.success) {
      sendRedactedJson(res, 400, { ok: false, error: 'invalid-provenance-key-request' })
      return
    }
    try {
      const caller = (req as unknown as Request & { caller?: AuthenticatedCaller }).caller
      const key = await skillProvenanceStore.addTrustedKey({
        label: parsed.data.label,
        publicKeyPem: parsed.data.publicKeyPem,
        addedBy: caller?.label ?? 'operator',
      })
      await recordConfigAudit(req, {
        category: 'key',
        action: 'create',
        target: `provenance-key/${key.keyId}`,
        before: null,
        after: { id: key.keyId, label: key.label, addedBy: key.addedBy ?? caller?.label ?? 'operator', trusted: true },
      })
      sendRedactedJson(res, 201, { ok: true, key })
    } catch (error: any) {
      sendRedactedJson(res, 400, { ok: false, error: describeError(error) })
    }
  })

  app.delete('/api/skills/provenance/keys/:keyId', requireScope('admin'), requireOperatorRole, async (req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    const beforeKeys = await skillProvenanceStore.listTrustedKeys().catch(() => [])
    const beforeKey = beforeKeys.find((key: any) => key.keyId === req.params.keyId) ?? null
    const revoked = await skillProvenanceStore.revokeTrustedKey(req.params.keyId!)
    if (!revoked) {
      sendRedactedJson(res, 404, { ok: false, error: 'provenance-key-not-found' })
      return
    }
    await recordConfigAudit(req, {
      category: 'key',
      action: 'revoke',
      target: `provenance-key/${revoked.keyId}`,
      before: beforeKey ? { id: beforeKey.keyId, label: beforeKey.label, trusted: true } : null,
      after: { id: revoked.keyId, label: revoked.label, revoked: true },
    })
    sendRedactedJson(res, 200, { ok: true, key: revoked })
  })

  app.post('/api/skills/provenance/verify', requireAnyScope(['skills:read', 'memory:read']), async (req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    const schema = z.object({
      manifest: z.record(z.string(), z.unknown()).nullable().optional(),
      candidate: z.object({
        slug: z.string().max(120).optional(),
        name: z.string().min(1).max(120),
        description: z.string().max(500).nullable().optional(),
        instructions: z.string().min(1).max(200_000),
        version: z.string().max(60).nullable().optional(),
        sourceUrl: z.string().max(500).nullable().optional(),
      }),
    })
    const parsed = schema.safeParse(req.body ?? {})
    if (!parsed.success) {
      sendRedactedJson(res, 400, { ok: false, error: 'invalid-provenance-verify-request' })
      return
    }
    const trustedKeys = await skillProvenanceStore.listTrustedKeys()
    const verification = verifySkillManifest({
      manifest: parsed.data.manifest as Record<string, unknown> | null | undefined,
      candidate: parsed.data.candidate,
      trustedKeys,
    })
    sendRedactedJson(res, 200, { ok: true, verification })
  })

  app.post('/api/skills/provenance/install', requireScope('admin'), requireOperatorRole, async (req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    const schema = z.object({
      manifest: z.record(z.string(), z.unknown()).nullable().optional(),
      candidate: z.object({
        slug: z.string().max(120).optional(),
        name: z.string().min(1).max(120),
        description: z.string().max(500).nullable().optional(),
        instructions: z.string().min(1).max(200_000),
        version: z.string().max(60).nullable().optional(),
        sourceUrl: z.string().max(500).nullable().optional(),
      }),
      dryRun: z.boolean().optional().default(true),
    })
    const parsed = schema.safeParse(req.body ?? {})
    if (!parsed.success) {
      sendRedactedJson(res, 400, { ok: false, error: 'invalid-provenance-install-request' })
      return
    }
    const caller = (req as unknown as Request & { caller?: AuthenticatedCaller }).caller
    const result = await skillProvenanceStore.verifyAndInstallSignedSkill({
      manifest: parsed.data.manifest as Record<string, unknown> | null | undefined,
      candidate: parsed.data.candidate,
      skills: stores.skills,
      author: caller?.label ?? 'operator',
      dryRun: parsed.data.dryRun,
    })
    sendRedactedJson(res, result.statusCode, result)
  })

  app.post('/api/skills/resolve', requireAnyScope(['skills:read', 'memory:read']), async (req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    const schema = z.object({
      task: z.string().min(1).max(1000),
      limit: z.number().int().min(1).max(20).optional(),
    })
    const parsed = schema.safeParse(req.body)
    if (!parsed.success) {
      sendRedactedJson(res, 400, { ok: false, error: 'invalid-skill-resolve-request' })
      return
    }
    const manifest = await loadCurrentTriggerManifest()
    const { resolveSkillTriggers } = await import('../route-helpers-r567.js')
    const resolved = resolveSkillTriggers(parsed.data.task, manifest, { limit: parsed.data.limit })
    sendRedactedJson(res, 200, { ok: true, ...resolved })
  })
}
