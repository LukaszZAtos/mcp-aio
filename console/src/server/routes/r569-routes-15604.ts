/* R569: route group moved out of server.ts; registered during app creation. */
import type { Express } from 'express'
import type { AuthenticatedCaller } from '../../../server.js'
import type { Request, Response, RequestHandler, NextFunction } from 'express'

export interface R569Deps {
  app?: Express
  TASK_ARCHIVE_TRUST_STORE_FILE: any
  __lazy_0: any
  basename: any
  describeError: any
  dirname: any
  isAbsolute: any
  join: any
  parseRetentionImportCheckpointProgress: any
  performRetentionPrune: any
  performTaskArchiveResign: any
  readFile: any
  readTaskArchiveResignState: any
  readdir: any
  requireOperatorRole: any
  requireScope: any
  sendRedactedJson: any
  stat: any
  stores: import('../../../agent-env-mcp-server/src/runtime.js').UnifiedStores
  syncRetentionScheduleAlarm: any
  writeFileAtomic: any
}

export function register(app: Express, deps: R569Deps): void {
  const {
    TASK_ARCHIVE_TRUST_STORE_FILE,
    __lazy_0,
    basename,
    describeError,
    dirname,
    isAbsolute,
    join,
    parseRetentionImportCheckpointProgress,
    performRetentionPrune,
    performTaskArchiveResign,
    readFile,
    readTaskArchiveResignState,
    readdir,
    requireOperatorRole,
    requireScope,
    sendRedactedJson,
    stat,
    stores,
    syncRetentionScheduleAlarm,
    writeFileAtomic,
  } = deps

  app.get('/api/observability/retention/tasks-archive/trust-store', requireScope('traces:read'), requireOperatorRole, async (_req, res) => {
    try {
      const { loadTaskArchiveTrustStore } = await import('../route-helpers-r566.js')
      const storePath = join(stores.config.home, TASK_ARCHIVE_TRUST_STORE_FILE)
      const loaded = await loadTaskArchiveTrustStore(storePath)
      if (!loaded.ok) { sendRedactedJson(res, 404, { ok: false, code: 'TASK_ARCHIVE_TRUST_STORE_NOT_FOUND', error: 'TASK_ARCHIVE_TRUST_STORE_NOT_FOUND' }); return }
      sendRedactedJson(res, 200, { ok: true, path: storePath, store: loaded.store })
    } catch (error: any) { sendRedactedJson(res, 500, { ok: false, error: describeError(error) }) }
  })
  app.post('/api/observability/retention/tasks-archive/trust-store/auto-rotate', requireScope('traces:read'), requireOperatorRole, async (req, res) => {
    try {
      const { autoRotateTaskArchiveTrustStoreKey } = await import('../route-helpers-r566.js')
      const body = req.body && typeof req.body === 'object' && !Array.isArray(req.body) ? req.body as Record<string, unknown> : {}
      const storePath = join(stores.config.home, TASK_ARCHIVE_TRUST_STORE_FILE)
      let rawStore: unknown
      try { rawStore = JSON.parse(await readFile(storePath, 'utf8')) } catch { sendRedactedJson(res, 404, { ok: false, code: 'TASK_ARCHIVE_TRUST_STORE_NOT_FOUND', error: 'TASK_ARCHIVE_TRUST_STORE_NOT_FOUND' }); return }
      const nowMs = typeof body.nowMs === 'number' && Number.isFinite(body.nowMs) ? body.nowMs : Date.now()
      const result = await autoRotateTaskArchiveTrustStoreKey(rawStore, { nowMs, force: body.force === true, newKeyId: typeof body.newKeyId === 'string' ? body.newKeyId : undefined, newKey: typeof body.newKey === 'string' ? body.newKey : undefined })
      if (!result.ok) { sendRedactedJson(res, 400, { ok: false, code: 'TASK_ARCHIVE_TRUST_STORE_AUTO_ROTATE_FAILED', error: 'TASK_ARCHIVE_TRUST_STORE_AUTO_ROTATE_FAILED', detail: result.error }); return }
      if (result.rotated) await writeFileAtomic(storePath, `${JSON.stringify(result.store, null, 2)}\n`, { mode: 0o600 })
      const caller = (req as unknown as Request & { caller?: AuthenticatedCaller }).caller
      const actor = caller?.label ?? 'operator'
      const actorTokenId = caller?.tokenId ?? null
      let eventId: string | null = null
      if (result.rotated && result.audit) {
        const event = await stores.events.record({ name: 'observability.task-archive.trust-store.auto_rotated', ownerId: null, ts: new Date(nowMs).toISOString(), data: { actor, actorTokenId: actorTokenId ?? 'none', trigger: result.audit.trigger, previousKeyId: result.audit.previousKeyId ?? 'none', activeKeyId: result.audit.activeKeyId ?? 'unknown', rotatedAt: result.audit.rotatedAt ?? 'unknown', nextRotationAt: result.audit.nextRotationAt ?? 'none', schedule: 'trust-store-rotation', source: 'operator' } }).catch(() => null)
        eventId = event?.id ?? null
      }
      sendRedactedJson(res, 200, { ok: true, rotated: result.rotated, activeKeyId: result.activeKeyId, previousKeyId: result.previousKeyId, rotatedAt: result.rotatedAt, nextRotationAt: result.nextRotationAt, check: result.check, store: result.store, audit: result.audit ? { ...result.audit, eventId } : null, eventId })
    } catch (error: any) { sendRedactedJson(res, 500, { ok: false, error: describeError(error) }) }
  })
  app.get('/api/observability/retention/tasks-archive/import-progress', requireScope('traces:read'), requireOperatorRole, async (req, res) => {
    try {
      const checkpointQuery = typeof req.query.checkpoint === 'string' ? req.query.checkpoint.trim() : ''
      const roots = new Set<string>([stores.config.home, dirname(stores.config.home), join(stores.config.home, 'observability-tasks-archive')])
      const checkpoints: Array<{ checkpointPath: string; dirName: string; progress: Record<string, unknown>; checkpoint: Record<string, unknown> }> = []
      const readCheckpoint = async (checkpointPath: string): Promise<void> => {
        try {
          const raw = JSON.parse(await readFile(checkpointPath, 'utf8')) as Record<string, unknown>
          let streamBytes = Number(raw.streamBytes ?? raw.totalBytes ?? 0)
          if ((!Number.isFinite(streamBytes) || streamBytes <= 0) && typeof raw.streamPath === 'string') {
            try { streamBytes = (await stat(raw.streamPath)).size } catch { /* keep zero */ }
          }
          checkpoints.push({ checkpointPath, dirName: basename(dirname(checkpointPath)), checkpoint: raw, progress: parseRetentionImportCheckpointProgress(raw, streamBytes) })
        } catch { /* ignore unreadable checkpoint */ }
      }
      if (checkpointQuery) {
        if (isAbsolute(checkpointQuery) && checkpointQuery.startsWith(stores.config.home)) await readCheckpoint(checkpointQuery)
      } else {
        for (const root of roots) {
          let entries: Array<{ name: string; isDirectory: () => boolean }> = []
          try { entries = await readdir(root, { withFileTypes: true }) } catch { continue }
          for (const entry of entries) {
            if (!entry.isDirectory() || !entry.name.startsWith('.stream-import-resume-')) continue
            await readCheckpoint(join(root, entry.name, 'checkpoint.json'))
          }
        }
      }
      checkpoints.sort((a, b) => String(b.checkpoint.updatedAt ?? '').localeCompare(String(a.checkpoint.updatedAt ?? '')))
      const latest = checkpoints[0] ?? null
      sendRedactedJson(res, 200, { ok: true, count: checkpoints.length, latest: latest ? { ...latest.progress, checkpointPath: latest.checkpointPath, streamPath: latest.checkpoint.streamPath ?? null } : null, progresses: checkpoints.map((entry) => ({ ...entry.progress, checkpointPath: entry.checkpointPath, streamPath: entry.checkpoint.streamPath ?? null })) })
    } catch (error: any) { sendRedactedJson(res, 500, { ok: false, error: describeError(error) }) }
  })

  // R540/R541: rotate the archive signing key; old keys stay in the key ring and
  // anchor history. The current manifest is re-signed immediately with the new
  // key, keeping the old manifest as archive-manifest.previous.json.
  app.post('/api/observability/retention/tasks-archive/rotate-key', requireScope('traces:read'), requireOperatorRole, async (req, res) => {
    try {
      const archiveDir = join(stores.config.home, 'observability-tasks-archive')
      const caller = (req as unknown as Request & { caller?: AuthenticatedCaller }).caller
      const actor = caller?.label ?? 'operator'
      const actorTokenId = caller?.tokenId ?? null
      const rotated = await ((await __lazy_0()).rotateTaskArchiveSigningKey)(archiveDir)
      const at = new Date().toISOString()
      let eventId: string | null = null
      try {
        const event = await stores.events.record({
          name: 'observability.retention.archive.key.rotated',
          ownerId: null,
          ts: at,
          data: {
            actor,
            actorTokenId,
            trigger: 'operator',
            previousKeyId: rotated.previousKeyId ?? 'none',
            activeKeyId: rotated.activeKeyId,
            keyCount: rotated.keys.length,
            anchorUpdated: rotated.anchorUpdated ? 'true' : 'false',
          },
        })
        eventId = typeof event.id === 'string' ? event.id : null
      } catch { /* rotation succeeds even if audit storage fails */ }
      const resignResult = await performTaskArchiveResign({
        actor, actorTokenId, trigger: 'rotation', manual: true, rotationEventId: eventId,
      })
      sendRedactedJson(res, 200, {
        ok: true,
        at,
        actor,
        eventId,
        event: 'observability.retention.archive.key.rotated',
        ...rotated,
        resign: resignResult,
        resigned: resignResult.resigned === true,
        resignEventId: resignResult.eventId ?? null,
      })
    } catch (error: any) {
      if (error instanceof ((await __lazy_0()).TaskArchiveIntegrityError)) {
        sendRedactedJson(res, 409, { ok: false, code: error.code, error: error.code, message: error.message, codes: error.codes, issues: error.issues })
        return
      }
      const code = error instanceof Error && error.message.startsWith('TASK_ARCHIVE_SIGNING_KEY_INVALID') ? error.message.split(':')[0] : null
      sendRedactedJson(res, code ? 409 : 500, { ok: false, ...(code ? { code, error: code } : { error: describeError(error) }) })
    }
  })

  // R541: explicit re-sign task and read-only re-sign status.
  app.get('/api/observability/retention/tasks-archive/resign', requireScope('traces:read'), requireOperatorRole, async (_req, res) => {
    try {
      const state = await readTaskArchiveResignState()
      const archiveDir = join(stores.config.home, 'observability-tasks-archive')
      let anchorPresent = false
      let keyCount = 0
      let activeKeyId: string | null = null
      try {
        const anchorRead = await ((await __lazy_0()).readTaskArchiveAnchorFile)(join(archiveDir, 'task-archive-manifest-anchor.json'))
        const ring = await ((await __lazy_0()).readTaskArchiveKeyRing)(archiveDir)
        anchorPresent = Boolean(anchorRead.anchor)
        keyCount = ring.keys.length
        activeKeyId = ring.keys.find((key: any) => key.validUntil === null)?.keyId ?? null
      } catch { /* archive not initialised */ }
      sendRedactedJson(res, 200, {
        ok: true,
        generatedAt: new Date().toISOString(),
        archiveDir: 'observability-tasks-archive',
        state,
        status: state.status,
        resigned: state.resigned === true,
        skipped: state.skipped ?? null,
        backupFile: state.backupFile ?? null,
        manifestHashBefore: state.manifestHashBefore ?? null,
        manifestHashAfter: state.manifestHashAfter ?? null,
        activeKeyId: activeKeyId ?? state.activeKeyId ?? null,
        signing: { anchorPresent, keyCount, activeKeyId },
        lastEventId: state.lastEventId ?? null,
        auditLink: typeof state.lastEventId === 'string' ? `/api/observability/retention/audit?eventId=${encodeURIComponent(state.lastEventId)}` : null,
      })
    } catch (error: any) {
      sendRedactedJson(res, 500, { ok: false, error: describeError(error) })
    }
  })

  app.post('/api/observability/retention/tasks-archive/resign', requireScope('traces:read'), requireOperatorRole, async (req, res) => {
    try {
      const body = req.body && typeof req.body === 'object' && !Array.isArray(req.body) ? req.body as Record<string, unknown> : {}
      if (body.force !== undefined && typeof body.force !== 'boolean') {
        sendRedactedJson(res, 400, { ok: false, code: 'INVALID_TASK_ARCHIVE_RESIGN_FORCE', error: 'INVALID_TASK_ARCHIVE_RESIGN_FORCE' })
        return
      }
      const caller = (req as unknown as Request & { caller?: AuthenticatedCaller }).caller
      const actor = caller?.label ?? 'operator'
      const actorTokenId = caller?.tokenId ?? null
      const result = await performTaskArchiveResign({
        actor, actorTokenId, trigger: 'operator', manual: true, force: body.force === true,
      })
      await syncRetentionScheduleAlarm(Date.now()).catch(() => null)
      sendRedactedJson(res, 200, result)
    } catch (error: any) {
      if (error instanceof ((await __lazy_0()).TaskArchiveIntegrityError)) {
        sendRedactedJson(res, 409, { ok: false, code: error.code, error: error.code, message: error.message, codes: error.codes, issues: error.issues })
        return
      }
      sendRedactedJson(res, 500, { ok: false, error: describeError(error) })
    }
  })

  // R539: operator-triggered retention prune; dryRun is the default. Automatic
  // schedule runs the same function with trigger='schedule' and an audit entry.
  app.post('/api/observability/retention/prune', requireScope('traces:read'), requireOperatorRole, async (req, res) => {
    try {
      const body = req.body && typeof req.body === 'object' && !Array.isArray(req.body) ? req.body as Record<string, unknown> : {}
      if (body.dryRun !== undefined && typeof body.dryRun !== 'boolean') {
        sendRedactedJson(res, 400, { ok: false, code: 'INVALID_RETENTION_PRUNE_DRY_RUN', error: 'INVALID_RETENTION_PRUNE_DRY_RUN' })
        return
      }
      const dryRun = body.dryRun !== false
      const caller = (req as unknown as Request & { caller?: AuthenticatedCaller }).caller
      const actor = caller?.label ?? 'operator'
      const actorTokenId = caller?.tokenId ?? null
      const result = await performRetentionPrune({ dryRun, actor, actorTokenId, nowMs: Date.now(), trigger: 'operator' })
      sendRedactedJson(res, 200, result)
    } catch (error: any) {
      sendRedactedJson(res, 500, { ok: false, error: describeError(error) })
    }
  })
}
