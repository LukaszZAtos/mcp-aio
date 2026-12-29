/* R569: route group moved out of server.ts; registered during app creation. */
import type { Express } from 'express'
import type { AuthenticatedCaller } from '../../../server.js'
import type { Request, Response, RequestHandler, NextFunction } from 'express'
import type { ObservabilityTask as ObservabilityTask } from '../../../agent-env-mcp-server/src/store/observability-tasks.js'
import type { TaskTrend as TaskTrend } from '../../../agent-env-mcp-server/src/lib/task-trend.js'
import type { ToolObservabilityCsvFeedback as ToolObservabilityCsvFeedback } from '../../../agent-env-mcp-server/src/lib/tool-learning.js'

interface RetentionAuditAnnotation { id: string; eventId: string; note: string; actor: string; actorTokenId: string | null; createdAt: string; updatedAt: string; updatedBy: string; updatedByTokenId: string | null }
export interface R569Deps {
  app?: Express
  __lazy_1: any
  buildEffectsExport: any
  buildFeedbackReadModel: any
  buildFeedbackSummary: any
  buildOsirisFeedbackReadModel: any
  buildOsirisTaskLoop: any
  buildRecommendationEffectivenessTimeline: any
  buildSlaDigest: any
  buildToolObservabilityCsv: any
  collectObservabilityRows: any
  collectRecommendationsForExport: any
  currentTaskSurfacePin: any
  describeError: any
  emitTaskOtel: any
  findRecommendationById: any
  join: any
  listTasksWithTrends: any
  loadSlaMetricsExport: any
  ownerAccessFor: any
  parseAfterMinutes: any
  parseRetentionTimeValue: any
  queueSummaryRows: any
  randomBytes: any
  randomUUID: any
  readEffectivenessAlertHistory: any
  readOsirisStallHistory: any
  readOsirisStallHistoryMeta: any
  readRetentionAuditAnnotations: any
  readRetentionAuditShareLinks: any
  readRetentionAuditViews: any
  readRetentionStatus: any
  readSlaDigestHistory: any
  readSlaMetricsChainState: any
  readTextFile: any
  renderRecommendationEffectivenessCsv: any
  renderRecommendationEffectivenessMarkdown: any
  renderSlaDigestMarkdown: any
  requireOperatorRole: any
  requireScope: any
  retentionAuditAnomaliesFromEvents: any
  retentionAuditShareToken: any
  retentionAuditViewPayload: any
  retentionPolicyPreview: any
  sendRedactedJson: any
  slaDelivery: any
  slaMetricsExportsDir: any
  stores: import('../../../agent-env-mcp-server/src/runtime.js').UnifiedStores
  taskAgeMinutes: any
  taskQueueSla: any
  taskRegressionRows: any
  taskRegressionSummary: any
  taskSummaryRows: any
  taskTrendRows: any
  taskVerifiedRows: any
  verifyRetentionAuditShareToken: any
  withTaskAge: any
  writeRetentionAuditAnnotations: any
  writeRetentionAuditShareLinks: any
  writeRetentionAuditViews: any
}

export function register(app: Express, deps: R569Deps): void {
  const {
    __lazy_1,
    buildEffectsExport,
    buildFeedbackReadModel,
    buildFeedbackSummary,
    buildOsirisFeedbackReadModel,
    buildOsirisTaskLoop,
    buildRecommendationEffectivenessTimeline,
    buildSlaDigest,
    buildToolObservabilityCsv,
    collectObservabilityRows,
    collectRecommendationsForExport,
    currentTaskSurfacePin,
    describeError,
    emitTaskOtel,
    findRecommendationById,
    join,
    listTasksWithTrends,
    loadSlaMetricsExport,
    ownerAccessFor,
    parseAfterMinutes,
    parseRetentionTimeValue,
    queueSummaryRows,
    randomBytes,
    randomUUID,
    readEffectivenessAlertHistory,
    readOsirisStallHistory,
    readOsirisStallHistoryMeta,
    readRetentionAuditAnnotations,
    readRetentionAuditShareLinks,
    readRetentionAuditViews,
    readRetentionStatus,
    readSlaDigestHistory,
    readSlaMetricsChainState,
    readTextFile,
    renderRecommendationEffectivenessCsv,
    renderRecommendationEffectivenessMarkdown,
    renderSlaDigestMarkdown,
    requireOperatorRole,
    requireScope,
    retentionAuditAnomaliesFromEvents,
    retentionAuditShareToken,
    retentionAuditViewPayload,
    retentionPolicyPreview,
    sendRedactedJson,
    slaDelivery,
    slaMetricsExportsDir,
    stores,
    taskAgeMinutes,
    taskQueueSla,
    taskRegressionRows,
    taskRegressionSummary,
    taskSummaryRows,
    taskTrendRows,
    taskVerifiedRows,
    verifyRetentionAuditShareToken,
    withTaskAge,
    writeRetentionAuditAnnotations,
    writeRetentionAuditShareLinks,
    writeRetentionAuditViews,
  } = deps

  app.get('/api/observability/retention/audit/annotations', requireScope('traces:read'), requireOperatorRole, async (req, res) => {
    try {
      const eventId = typeof req.query.eventId === 'string' ? req.query.eventId.trim() : ''
      const data = await readRetentionAuditAnnotations()
      const annotations = eventId ? data.annotations.filter((entry: any) => entry.eventId === eventId) : data.annotations
      sendRedactedJson(res, 200, { ok: true, count: annotations.length, annotations })
    } catch (error: any) { sendRedactedJson(res, 500, { ok: false, error: describeError(error) }) }
  })
  app.post('/api/observability/retention/audit/annotations', requireScope('traces:read'), requireOperatorRole, async (req, res) => {
    try {
      const body = req.body && typeof req.body === 'object' && !Array.isArray(req.body) ? req.body as Record<string, unknown> : null
      const eventId = typeof body?.eventId === 'string' ? body.eventId.trim() : ''
      const note = typeof body?.note === 'string' ? body.note.trim() : ''
      if (!body || !/^[A-Za-z0-9_.:-]{1,200}$/.test(eventId) || !note || note.length > 1000 || /[\u0000-\u001f\u007f]/.test(note)) {
        sendRedactedJson(res, 400, { ok: false, code: 'INVALID_RETENTION_AUDIT_ANNOTATION', error: 'INVALID_RETENTION_AUDIT_ANNOTATION' })
        return
      }
      const caller = (req as unknown as Request & { caller?: AuthenticatedCaller }).caller
      const actor = caller?.label ?? 'operator'
      const actorTokenId = caller?.tokenId ?? null
      const at = new Date().toISOString()
      const data = await readRetentionAuditAnnotations()
      if (data.annotations.length >= 500) {
        sendRedactedJson(res, 400, { ok: false, code: 'RETENTION_AUDIT_ANNOTATION_LIMIT', error: 'RETENTION_AUDIT_ANNOTATION_LIMIT', max: 500 })
        return
      }
      const annotation: RetentionAuditAnnotation = { id: `ann-${randomUUID().replace(/-/g, '').slice(0, 12)}`, eventId, note, actor, actorTokenId, createdAt: at, updatedAt: at, updatedBy: actor, updatedByTokenId: actorTokenId }
      data.annotations.push(annotation)
      await writeRetentionAuditAnnotations(data)
      const event = await stores.events.record({ name: 'observability.retention.audit.annotation.created', ownerId: null, ts: at, data: { actor, actorTokenId: actorTokenId ?? 'none', trigger: 'operator', annotationId: annotation.id, eventId, note: note.slice(0, 200) } }).catch(() => null)
      sendRedactedJson(res, 201, { ok: true, created: true, annotation, eventId: event?.id ?? null })
    } catch (error: any) { sendRedactedJson(res, 500, { ok: false, error: describeError(error) }) }
  })
  app.put('/api/observability/retention/audit/annotations/:id', requireScope('traces:read'), requireOperatorRole, async (req, res) => {
    try {
      const id = typeof req.params.id === 'string' ? req.params.id.trim() : ''
      const body = req.body && typeof req.body === 'object' && !Array.isArray(req.body) ? req.body as Record<string, unknown> : null
      const note = typeof body?.note === 'string' ? body.note.trim() : ''
      if (!id || !/^[A-Za-z0-9_.:-]{1,80}$/.test(id)) { sendRedactedJson(res, 400, { ok: false, code: 'INVALID_RETENTION_AUDIT_ANNOTATION_ID', error: 'INVALID_RETENTION_AUDIT_ANNOTATION_ID' }); return }
      if (!note || note.length > 1000 || /[\u0000-\u001f\u007f]/.test(note)) {
        sendRedactedJson(res, 400, { ok: false, code: 'INVALID_RETENTION_AUDIT_ANNOTATION', error: 'INVALID_RETENTION_AUDIT_ANNOTATION' })
        return
      }
      const data = await readRetentionAuditAnnotations()
      const index = data.annotations.findIndex((entry: any) => entry.id === id)
      if (index < 0) { sendRedactedJson(res, 404, { ok: false, code: 'RETENTION_AUDIT_ANNOTATION_NOT_FOUND', error: 'RETENTION_AUDIT_ANNOTATION_NOT_FOUND' }); return }
      const caller = (req as unknown as Request & { caller?: AuthenticatedCaller }).caller
      const actor = caller?.label ?? 'operator'
      const actorTokenId = caller?.tokenId ?? null
      const at = new Date().toISOString()
      const previous = data.annotations[index]!
      const annotation: RetentionAuditAnnotation = { ...previous, note, updatedAt: at, updatedBy: actor, updatedByTokenId: actorTokenId }
      data.annotations[index] = annotation
      await writeRetentionAuditAnnotations(data)
      const event = await stores.events.record({ name: 'observability.retention.audit.annotation.updated', ownerId: null, ts: at, data: { actor, actorTokenId: actorTokenId ?? 'none', trigger: 'operator', annotationId: id, eventId: annotation.eventId, note: note.slice(0, 200) } }).catch(() => null)
      sendRedactedJson(res, 200, { ok: true, updated: true, annotation, eventId: event?.id ?? null })
    } catch (error: any) { sendRedactedJson(res, 500, { ok: false, error: describeError(error) }) }
  })
  app.delete('/api/observability/retention/audit/annotations/:id', requireScope('traces:read'), requireOperatorRole, async (req, res) => {
    try {
      const id = typeof req.params.id === 'string' ? req.params.id.trim() : ''
      const data = await readRetentionAuditAnnotations()
      const index = data.annotations.findIndex((entry: any) => entry.id === id)
      if (index < 0) { sendRedactedJson(res, 404, { ok: false, code: 'RETENTION_AUDIT_ANNOTATION_NOT_FOUND', error: 'RETENTION_AUDIT_ANNOTATION_NOT_FOUND' }); return }
      const [removed] = data.annotations.splice(index, 1)
      await writeRetentionAuditAnnotations(data)
      const caller = (req as unknown as Request & { caller?: AuthenticatedCaller }).caller
      const actor = caller?.label ?? 'operator'
      const actorTokenId = caller?.tokenId ?? null
      const event = await stores.events.record({ name: 'observability.retention.audit.annotation.deleted', ownerId: null, ts: new Date().toISOString(), data: { actor, actorTokenId: actorTokenId ?? 'none', trigger: 'operator', annotationId: id, eventId: removed?.eventId ?? 'unknown' } }).catch(() => null)
      sendRedactedJson(res, 200, { ok: true, deleted: true, id, eventId: event?.id ?? null })
    } catch (error: any) { sendRedactedJson(res, 500, { ok: false, error: describeError(error) }) }
  })
  app.get('/api/observability/retention/audit/anomalies', requireScope('traces:read'), requireOperatorRole, async (req, res) => {
    try {
      const toParsed = parseRetentionTimeValue(req.query.to)
      const fromParsed = parseRetentionTimeValue(req.query.from)
      const nowMs = Date.now()
      const toMs = toParsed.ok && toParsed.ms !== null ? toParsed.ms : nowMs
      const windowHoursRaw = typeof req.query.windowHours === 'string' ? Number(req.query.windowHours) : 24
      const windowHours = Number.isFinite(windowHoursRaw) && windowHoursRaw > 0 && windowHoursRaw <= 168 ? Math.trunc(windowHoursRaw) : 24
      const fromMs = fromParsed.ok && fromParsed.ms !== null ? fromParsed.ms : toMs - windowHours * 3_600_000
      const minRaw = typeof req.query.minCount === 'string' ? Number(req.query.minCount) : 3
      const minCount = Number.isFinite(minRaw) && minRaw >= 1 && minRaw <= 1000 ? Math.trunc(minRaw) : 3
      const actorFilter = typeof req.query.actor === 'string' && req.query.actor.trim() ? req.query.actor.trim() : null
      const events: Array<{ ts: string; data: Record<string, unknown> }> = []
      let cursor: string | undefined
      for (let pass = 0; pass < 20; pass += 1) {
        const page = await stores.events.list({ access: { operator: true }, name: 'observability.retention.pruned', since: new Date(Math.min(fromMs, toMs - windowHours * 3_600_000)).toISOString(), cursor: pass === 0 ? undefined : cursor, limit: 100 })
        for (const event of page.events) events.push({ ts: event.ts, data: event.data })
        cursor = page.hasMore ? page.cursor : undefined
        if (!cursor) break
      }
      const result = retentionAuditAnomaliesFromEvents(events, { fromMs, toMs, actorFilter, windowHours, minCount })
      sendRedactedJson(res, 200, { ...result, eventsScanned: events.length, minCount, actor: actorFilter })
    } catch (error: any) { sendRedactedJson(res, 500, { ok: false, error: describeError(error) }) }
  })
  app.post('/api/observability/retention/audit/views/:id/share-link', requireScope('traces:read'), requireOperatorRole, async (req, res) => {
    try {
      const id = typeof req.params.id === 'string' ? req.params.id.trim() : ''
      const body = req.body && typeof req.body === 'object' && !Array.isArray(req.body) ? req.body as Record<string, unknown> : {}
      const data = await readRetentionAuditViews()
      const index = data.views.findIndex((view: any) => view.id === id)
      if (index < 0) { sendRedactedJson(res, 404, { ok: false, code: 'RETENTION_AUDIT_VIEW_NOT_FOUND', error: 'RETENTION_AUDIT_VIEW_NOT_FOUND' }); return }
      const caller = (req as unknown as Request & { caller?: AuthenticatedCaller }).caller
      const actor = caller?.label ?? 'operator'
      const actorTokenId = caller?.tokenId ?? null
      const view = data.views[index]!
      const ownerTokenId = view.ownerTokenId ?? view.actorTokenId ?? actorTokenId ?? `actor:${actor}`
      if (ownerTokenId && actorTokenId && ownerTokenId !== actorTokenId) {
        sendRedactedJson(res, 403, { ok: false, code: 'RETENTION_AUDIT_VIEW_NOT_OWNER', error: 'RETENTION_AUDIT_VIEW_NOT_OWNER' })
        return
      }
      if (view.shared !== true) {
        const at = new Date().toISOString()
        data.views[index] = { ...view, shared: true, sharedWith: view.sharedWith ?? null, sharedAt: at, sharedBy: actor, ownerTokenId }
        await writeRetentionAuditViews(data)
      }
      const ttlRaw = body.ttlSeconds ?? body.expiresInSeconds ?? (typeof body.expiresInMinutes === 'number' ? body.expiresInMinutes * 60 : undefined)
      let expiresMs: number
      if (typeof body.expiresAt === 'string' && body.expiresAt.trim()) {
        const parsed = Date.parse(body.expiresAt)
        if (!Number.isFinite(parsed)) { sendRedactedJson(res, 400, { ok: false, code: 'INVALID_RETENTION_AUDIT_SHARE_TTL', error: 'INVALID_RETENTION_AUDIT_SHARE_TTL' }); return }
        expiresMs = parsed
      } else {
        const ttlSeconds = ttlRaw === undefined ? 3600 : typeof ttlRaw === 'number' && Number.isFinite(ttlRaw) ? Math.trunc(ttlRaw) : -1
        if (ttlSeconds < 60 || ttlSeconds > 7 * 86_400) { sendRedactedJson(res, 400, { ok: false, code: 'INVALID_RETENTION_AUDIT_SHARE_TTL', error: 'INVALID_RETENTION_AUDIT_SHARE_TTL' }); return }
        expiresMs = Date.now() + ttlSeconds * 1000
      }
      if (expiresMs <= Date.now()) { sendRedactedJson(res, 400, { ok: false, code: 'INVALID_RETENTION_AUDIT_SHARE_TTL', error: 'INVALID_RETENTION_AUDIT_SHARE_TTL' }); return }
      const expiresAt = new Date(expiresMs).toISOString()
      const nonce = randomBytes(12).toString('hex')
      const token = retentionAuditShareToken({ v: 1, viewId: id, exp: expiresMs, iat: Date.now(), nonce, by: actor })
      const links = await readRetentionAuditShareLinks()
      links.links.push({ token, viewId: id, user: actor, userTokenId: actorTokenId, createdAt: new Date().toISOString(), expiresAt, revoked: false })
      await writeRetentionAuditShareLinks(links)
      const event = await stores.events.record({ name: 'observability.retention.audit.view.link_created', ownerId: null, ts: new Date().toISOString(), data: { actor, actorTokenId: actorTokenId ?? 'none', trigger: 'operator', viewId: id, name: data.views[index]!.name, expiresAt, readonly: 'true' } }).catch(() => null)
      const url = `/api/observability/retention/audit/shared/${token}`
      sendRedactedJson(res, 201, { ok: true, readonly: true, viewId: id, token, shareToken: token, url, link: url, expiresAt, ttlSeconds: Math.round((expiresMs - Date.now()) / 1000), view: { ...data.views[index]!, readOnly: true, canEdit: false }, eventId: event?.id ?? null, event: 'observability.retention.audit.view.link_created' })
    } catch (error: any) { sendRedactedJson(res, 500, { ok: false, error: describeError(error) }) }
  })
  app.get('/api/observability/retention/audit/shared/:token', async (req, res) => {
    try {
      const token = typeof req.params.token === 'string' ? req.params.token.trim() : ''
      const verified = verifyRetentionAuditShareToken(token)
      if (!verified.ok) { sendRedactedJson(res, 403, { ok: false, code: verified.code, error: verified.code }); return }
      const expiresMs = Number(verified.payload.exp)
      const links = await readRetentionAuditShareLinks()
      const link = links.links.find((entry: any) => entry.token === token)
      if (link?.revoked === true) { sendRedactedJson(res, 410, { ok: false, code: 'RETENTION_AUDIT_SHARE_LINK_REVOKED', error: 'RETENTION_AUDIT_SHARE_LINK_REVOKED' }); return }
      if (!Number.isFinite(expiresMs) || expiresMs <= Date.now()) {
        sendRedactedJson(res, 410, { ok: false, code: 'RETENTION_AUDIT_SHARE_LINK_EXPIRED', error: 'RETENTION_AUDIT_SHARE_LINK_EXPIRED', expiresAt: Number.isFinite(expiresMs) ? new Date(expiresMs).toISOString() : null })
        return
      }
      const viewId = String(verified.payload.viewId)
      const data = await readRetentionAuditViews()
      const view = data.views.find((entry: any) => entry.id === viewId)
      if (!view) { sendRedactedJson(res, 404, { ok: false, code: 'RETENTION_AUDIT_VIEW_NOT_FOUND', error: 'RETENTION_AUDIT_VIEW_NOT_FOUND' }); return }
      if (view.shared !== true) { sendRedactedJson(res, 403, { ok: false, code: 'RETENTION_AUDIT_SHARE_LINK_REVOKED', error: 'RETENTION_AUDIT_SHARE_LINK_REVOKED' }); return }
      sendRedactedJson(res, 200, { ok: true, readonly: true, readOnly: true, viewId, expiresAt: new Date(expiresMs).toISOString(), view: { ...view, readOnly: true, canEdit: false }, filters: retentionAuditViewPayload(view as unknown as Record<string, unknown>) })
    } catch (error: any) { sendRedactedJson(res, 500, { ok: false, error: describeError(error) }) }
  })
  app.delete('/api/observability/retention/audit/share-links/:token', requireScope('traces:read'), requireOperatorRole, async (req, res) => {
    try {
      const token = typeof req.params.token === 'string' ? req.params.token.trim() : ''
      const links = await readRetentionAuditShareLinks()
      const link = links.links.find((entry: any) => entry.token === token)
      if (!link) { sendRedactedJson(res, 404, { ok: false, code: 'RETENTION_AUDIT_SHARE_LINK_NOT_FOUND', error: 'RETENTION_AUDIT_SHARE_LINK_NOT_FOUND' }); return }
      link.revoked = true
      await writeRetentionAuditShareLinks(links)
      sendRedactedJson(res, 200, { ok: true, revoked: true, token, viewId: link.viewId })
    } catch (error: any) { sendRedactedJson(res, 500, { ok: false, error: describeError(error) }) }
  })

  // R537: downloadable orphan-export report in CSV or JSON form (operator only).
  app.get('/api/observability/retention/orphans', requireScope('traces:read'), requireOperatorRole, async (req, res) => {
    try {
      const rawFormat = typeof req.query.format === 'string' ? req.query.format.trim().toLowerCase() : 'json'
      if (rawFormat !== 'csv' && rawFormat !== 'json') {
        sendRedactedJson(res, 400, { ok: false, code: 'INVALID_RETENTION_ORPHAN_FORMAT', error: 'INVALID_RETENTION_ORPHAN_FORMAT' })
        return
      }
      const status = await readRetentionStatus()
      const exports = status.exports as { orphanFiles?: number; orphanBytes?: number; orphans?: Array<Record<string, unknown>> }
      const orphans = Array.isArray(exports?.orphans) ? exports.orphans : []
      const generatedAt = new Date().toISOString()
      const stamp = generatedAt.slice(0, 10)
      if (rawFormat === 'csv') {
        const cell = (value: unknown): string => {
          const text = value === null || value === undefined ? '' : String(value)
          return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text
        }
        const rows = [
          'file,sizeBytes,mtimeAt,ageHours,olderThanOrphanMaxAge',
          ...orphans.map((row) => [
            cell(row.id),
            cell(row.sizeBytes ?? 0),
            cell(row.mtimeAt ?? ''),
            cell(typeof row.ageMs === 'number' ? (row.ageMs / 3_600_000).toFixed(2) : ''),
            cell(row.olderThanOrphanMaxAge === true ? 'true' : 'false'),
          ].join(',')),
        ]
        res.status(200)
          .setHeader('Content-Type', 'text/csv; charset=utf-8')
          .setHeader('Content-Disposition', `attachment; filename="retention-orphans-${stamp}.csv"`)
          .setHeader('Cache-Control', 'no-store')
          .send(`${rows.join('\r\n')}\r\n`)
        return
      }
      res.setHeader('Content-Disposition', `attachment; filename="retention-orphans-${stamp}.json"`)
      sendRedactedJson(res, 200, {
        ok: true,
        format: 'json',
        generatedAt,
        dir: 'sla-metrics-exports',
        count: orphans.length,
        orphanBytes: Number(exports?.orphanBytes ?? 0),
        orphans,
      })
    } catch (error: any) {
      sendRedactedJson(res, 500, { ok: false, error: describeError(error) })
    }
  })

  // R533: SLA export history with audit-chain preview (operator only).
  app.get('/api/observability/sla/queue/metrics/exports', requireScope('traces:read'), requireOperatorRole, async (req, res) => {
    try {
      const rawLimit = typeof req.query.limit === 'string' ? req.query.limit.trim() : ''
      if (rawLimit && !/^[1-9]\d*$/.test(rawLimit)) {
        sendRedactedJson(res, 400, { ok: false, code: 'INVALID_SLA_EXPORT_LIMIT', error: 'INVALID_SLA_EXPORT_LIMIT' })
        return
      }
      const parsedLimit = rawLimit ? Number(rawLimit) : 20
      if (parsedLimit < 1 || parsedLimit > 100) {
        sendRedactedJson(res, 400, { ok: false, code: 'INVALID_SLA_EXPORT_LIMIT', error: 'INVALID_SLA_EXPORT_LIMIT' })
        return
      }
      const limit = parsedLimit
      const chainState = await readSlaMetricsChainState()
      const entries = chainState.entries
      const { verifySlaMetricsChain, verifySlaMetricsExport } = await loadSlaMetricsExport()
      const verifiedChain = verifySlaMetricsChain(entries)
      const chain = chainState.error
        ? {
            ...verifiedChain,
            ok: false,
            checked: entries.length,
            brokenAt: typeof entries[0]?.index === 'number' ? entries[0].index as number : null,
            reason: chainState.error,
            trimmedStart: chainState.trimmedStart,
            firstIndex: chainState.firstIndex,
            lastEntryHash: typeof entries[entries.length - 1]?.entryHash === 'string' ? entries[entries.length - 1].entryHash as string : null,
          }
        : { ...verifiedChain, trimmedStart: verifiedChain.trimmedStart || chainState.trimmedStart, firstIndex: chainState.firstIndex ?? verifiedChain.firstIndex }
      const latest = entries.slice(-limit).reverse()
      const rows = []
      for (const entry of latest) {
        const id = typeof entry.id === 'string' ? entry.id : ''
        const safeId = /^slaexp_[a-f0-9]{16}$/.test(id)
        const file = typeof entry.file === 'string' && entry.file === `sla-metrics-exports/${id}.json` ? entry.file : null
        let verification: ReturnType<typeof verifySlaMetricsExport> = {
          ok: false, contentValid: false, signatureValid: false, chainEntryValid: false, reason: 'file_missing',
        }
        if (safeId && file) {
          try {
            const raw = await readTextFile(join(slaMetricsExportsDir, `${id}.json`))
            if (!raw) throw new Error('missing')
            verification = verifySlaMetricsExport(JSON.parse(raw))
          } catch {
            verification = { ok: false, contentValid: false, signatureValid: false, chainEntryValid: false, reason: 'file_unreadable' }
          }
        } else if (!safeId) {
          verification = { ok: false, contentValid: false, signatureValid: false, chainEntryValid: false, reason: 'invalid_id' }
        }
        rows.push({
          ...entry,
          downloadUrl: safeId ? `/api/observability/sla/queue/metrics/exports/${id}/download` : null,
          verification,
        })
      }
      sendRedactedJson(res, 200, {
        ok: true,
        chainFile: 'sla-metrics-audit-chain.json',
        generatedAt: new Date().toISOString(),
        totalEntries: entries.length,
        limit,
        chain,
        chainState: {
          trimmedStart: chainState.trimmedStart || chain.trimmedStart,
          firstIndex: chainState.firstIndex ?? chain.firstIndex,
          trimmedAt: chainState.trimmedAt,
        },
        retention: await readRetentionStatus(),
        exports: rows,
      })
    } catch (error: any) {
      sendRedactedJson(res, 500, { ok: false, error: describeError(error) })
    }
  })

  // R534: full audit chain export for offline verification (operator only).
  app.get('/api/observability/sla/queue/metrics/exports/chain', requireScope('traces:read'), requireOperatorRole, async (req, res) => {
    try {
      const format = typeof req.query.format === 'string' ? req.query.format.trim().toLowerCase() : 'json'
      if (format !== 'json' && format !== 'ndjson') {
        sendRedactedJson(res, 400, { ok: false, code: 'INVALID_SLA_CHAIN_FORMAT', error: 'INVALID_SLA_CHAIN_FORMAT' })
        return
      }
      const chainState = await readSlaMetricsChainState()
      const entries = chainState.entries
      const { verifySlaMetricsChain } = await loadSlaMetricsExport()
      const verifiedChain = verifySlaMetricsChain(entries)
      const chain = chainState.error
        ? {
            ...verifiedChain,
            ok: false,
            checked: entries.length,
            brokenAt: typeof entries[0]?.index === 'number' ? entries[0].index as number : null,
            reason: chainState.error,
            trimmedStart: chainState.trimmedStart,
            firstIndex: chainState.firstIndex,
            lastEntryHash: typeof entries[entries.length - 1]?.entryHash === 'string' ? entries[entries.length - 1].entryHash as string : null,
          }
        : { ...verifiedChain, trimmedStart: verifiedChain.trimmedStart || chainState.trimmedStart, firstIndex: chainState.firstIndex ?? verifiedChain.firstIndex }
      const chainMeta = {
        chainFile: 'sla-metrics-audit-chain.json',
        generatedAt: new Date().toISOString(),
        totalEntries: entries.length,
        chain,
        chainState: {
          trimmedStart: chainState.trimmedStart || chain.trimmedStart,
          firstIndex: chainState.firstIndex ?? chain.firstIndex,
          trimmedAt: chainState.trimmedAt,
        },
      }
      res.setHeader('X-Total-Count', String(entries.length))
      res.setHeader('X-Chain-Trimmed', String(chainMeta.chainState.trimmedStart))
      res.setHeader('Cache-Control', 'no-store')
      if (format === 'ndjson') {
        res.status(200)
          .setHeader('Content-Type', 'application/x-ndjson; charset=utf-8')
          .setHeader('Content-Disposition', 'attachment; filename="sla-metrics-audit-chain.ndjson"')
        const writeLine = async (value: unknown): Promise<boolean> => {
          if (res.destroyed) return false
          if (res.write(`${JSON.stringify(value)}\n`)) return true
          await new Promise<void>((resolve) => res.once('drain', resolve))
          return !res.destroyed
        }
        if (!(await writeLine({ kind: 'meta', format: 'ndjson', ...chainMeta }))) return
        for (const entry of entries) {
          if (!(await writeLine(entry))) return
        }
        res.end()
        return
      }
      sendRedactedJson(res, 200, {
        ok: true,
        format: 'json',
        ...chainMeta,
        entries,
      })
    } catch (error: any) {
      sendRedactedJson(res, 500, { ok: false, error: describeError(error) })
    }
  })

  // R533: download one signed SLA export file for offline verification (operator only).
  app.get('/api/observability/sla/queue/metrics/exports/:id/download', requireScope('traces:read'), requireOperatorRole, async (req, res) => {
    try {
      const id = typeof req.params.id === 'string' ? req.params.id : ''
      if (!/^slaexp_[a-f0-9]{16}$/.test(id)) {
        sendRedactedJson(res, 400, { ok: false, code: 'INVALID_SLA_EXPORT_ID', error: 'INVALID_SLA_EXPORT_ID' })
        return
      }
      let raw: string
      try {
        const loaded = await readTextFile(join(slaMetricsExportsDir, `${id}.json`))
        if (!loaded) throw new Error('missing')
        raw = loaded
      } catch {
        sendRedactedJson(res, 404, { ok: false, code: 'SLA_EXPORT_NOT_FOUND', error: 'SLA_EXPORT_NOT_FOUND' })
        return
      }
      res.status(200)
        .setHeader('Content-Type', 'application/json; charset=utf-8')
        .setHeader('Content-Disposition', `attachment; filename="${id}.json"`)
        .setHeader('Cache-Control', 'no-store')
        .send(raw.endsWith('\n') ? raw : `${raw}\n`)
    } catch (error: any) {
      sendRedactedJson(res, 500, { ok: false, error: describeError(error) })
    }
  })

  // R531: bulk requeue of dead letters needs one explicit confirmation flag.
  app.post('/api/observability/sla/queue/requeue', requireScope('traces:read'), requireOperatorRole, async (req, res) => {
    try {
      const body = req.body && typeof req.body === 'object' ? req.body as Record<string, unknown> : {}
      if (body.confirm !== true) {
        sendRedactedJson(res, 400, { ok: false, code: 'CONFIRMATION_REQUIRED', error: 'CONFIRMATION_REQUIRED' })
        return
      }
      let ids: string[] | undefined
      if (body.ids !== undefined) {
        if (!Array.isArray(body.ids) || body.ids.length === 0 || body.ids.length > 50 ||
          body.ids.some((id) => typeof id !== 'string' || !/^[A-Za-z0-9_-]{6,120}$/.test(id.trim()))) {
          sendRedactedJson(res, 400, { ok: false, code: 'INVALID_REQUEUE_IDS', error: 'INVALID_REQUEUE_IDS' })
          return
        }
        ids = body.ids.map((id) => (id as string).trim())
      }
      let limit: number | undefined
      if (body.limit !== undefined) {
        if (typeof body.limit !== 'number' || !Number.isInteger(body.limit) || body.limit < 1 || body.limit > 200) {
          sendRedactedJson(res, 400, { ok: false, code: 'INVALID_REQUEUE_LIMIT', error: 'INVALID_REQUEUE_LIMIT' })
          return
        }
        limit = body.limit
      }
      const result = await slaDelivery.bulkRequeue({ confirm: true, ids, limit })
      if (!result.ok) {
        sendRedactedJson(res, 400, { ok: false, code: result.code, error: result.code })
        return
      }
      sendRedactedJson(res, 200, result)
    } catch (error: any) {
      sendRedactedJson(res, 500, { ok: false, error: describeError(error) })
    }
  })

  app.post('/api/observability/sla/queue/:id/retry', requireScope('traces:read'), requireOperatorRole, async (req, res) => {
    try {
      const id = String(req.params.id ?? '').trim()
      if (!/^[A-Za-z0-9_-]{6,120}$/.test(id)) {
        sendRedactedJson(res, 400, { ok: false, code: 'INVALID_DELIVERY_JOB_ID', error: 'INVALID_DELIVERY_JOB_ID' })
        return
      }
      const result = await slaDelivery.retry(id)
      if (!result.ok) {
        const status = result.code === 'DELIVERY_JOB_NOT_FOUND' ? 404 : 409
        sendRedactedJson(res, status, { ok: false, code: result.code, error: result.code })
        return
      }
      sendRedactedJson(res, 200, result)
    } catch (error: any) {
      sendRedactedJson(res, 500, { ok: false, error: describeError(error) })
    }
  })

  // R529: SLA channel delivery history with strict paging and outcome filter.
  app.get('/api/observability/sla/deliveries', requireScope('traces:read'), requireOperatorRole, async (req, res) => {
    try {
      const rawLimit = typeof req.query.limit === 'string' ? req.query.limit.trim() : '50'
      if (!/^\d+$/.test(rawLimit)) {
        sendRedactedJson(res, 400, { ok: false, code: 'INVALID_DELIVERY_LIMIT', error: 'INVALID_DELIVERY_LIMIT' })
        return
      }
      const limit = Math.max(1, Math.min(200, Number.parseInt(rawLimit, 10)))
      const rawOutcome = typeof req.query.outcome === 'string' ? req.query.outcome.trim().toLowerCase() : ''
      const outcomes = ['delivered', 'http_error', 'suppressed_quiet_hours', 'duplicate', 'blocked', 'network_error', 'too_large', 'queue_full'] as const
      if (rawOutcome && !(outcomes as readonly string[]).includes(rawOutcome)) {
        sendRedactedJson(res, 400, { ok: false, code: 'INVALID_DELIVERY_OUTCOME', error: 'INVALID_DELIVERY_OUTCOME' })
        return
      }
      const all = await slaDelivery.history()
      const filtered = rawOutcome ? all.filter((row: any) => row.outcome === rawOutcome) : all
      const deliveries = filtered.slice(-limit).reverse()
      sendRedactedJson(res, 200, { ok: true, filters: { outcome: rawOutcome || null, limit }, total: filtered.length, deliveries })
    } catch (error: any) {
      sendRedactedJson(res, 500, { ok: false, error: describeError(error) })
    }
  })

  // R529: sent SLA digest history with Markdown export of any stored or current digest.
  app.get('/api/observability/sla/digests', requireScope('traces:read'), requireOperatorRole, async (req, res) => {
    try {
      const rawLimit = typeof req.query.limit === 'string' ? req.query.limit.trim() : '30'
      if (!/^\d+$/.test(rawLimit)) {
        sendRedactedJson(res, 400, { ok: false, code: 'INVALID_DIGEST_LIMIT', error: 'INVALID_DIGEST_LIMIT' })
        return
      }
      const limit = Math.max(1, Math.min(60, Number.parseInt(rawLimit, 10)))
      const history = (await readSlaDigestHistory()).slice(-limit).reverse()
      sendRedactedJson(res, 200, {
        ok: true,
        paging: { limit, total: history.length },
        digests: history.map((entry: any) => ({
          date: entry.digest.date,
          generatedAt: entry.digest.generatedAt,
          sentAt: entry.sentAt,
          deliveries: entry.deliveries,
          openRegressions: entry.digest.openRegressions,
          breached: entry.digest.breached,
          secondLevel: entry.digest.secondLevel,
          markdownUrl: `/api/observability/sla/digests/${entry.digest.date}?format=md`,
        })),
      })
    } catch (error: any) {
      sendRedactedJson(res, 500, { ok: false, error: describeError(error) })
    }
  })

  app.get('/api/observability/sla/digests/latest', requireScope('traces:read'), requireOperatorRole, async (req, res) => {
    try {
      const rawFormat = typeof req.query.format === 'string' ? req.query.format.trim().toLowerCase() : 'json'
      if (rawFormat !== 'json' && rawFormat !== 'md') {
        sendRedactedJson(res, 400, { ok: false, code: 'INVALID_DIGEST_FORMAT', error: 'INVALID_DIGEST_FORMAT' })
        return
      }
      const history = await readSlaDigestHistory()
      let digest = history.length > 0 ? history[history.length - 1]!.digest : null
      if (!digest) {
        const tasks = await stores.observabilityTasks.list()
        digest = buildSlaDigest(tasks, { nowMs: Date.now(), targetMinutes: 60, routes: stores.config.slaRoutes })
      }
      if (rawFormat === 'md') {
        res.status(200)
          .setHeader('Content-Type', 'text/markdown; charset=utf-8')
          .setHeader('Content-Disposition', `inline; filename="sla-digest-${digest.date}.md"`)
          .setHeader('Cache-Control', 'no-store')
          .send(renderSlaDigestMarkdown(digest))
        return
      }
      sendRedactedJson(res, 200, { ok: true, digest })
    } catch (error: any) {
      sendRedactedJson(res, 500, { ok: false, error: describeError(error) })
    }
  })

  app.get('/api/observability/sla/digests/:date', requireScope('traces:read'), requireOperatorRole, async (req, res) => {
    try {
      const date = String(req.params.date ?? '')
      if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !Number.isFinite(Date.parse(`${date}T00:00:00Z`))) {
        sendRedactedJson(res, 400, { ok: false, code: 'INVALID_DIGEST_DATE', error: 'INVALID_DIGEST_DATE' })
        return
      }
      const rawFormat = typeof req.query.format === 'string' ? req.query.format.trim().toLowerCase() : 'json'
      if (rawFormat !== 'json' && rawFormat !== 'md') {
        sendRedactedJson(res, 400, { ok: false, code: 'INVALID_DIGEST_FORMAT', error: 'INVALID_DIGEST_FORMAT' })
        return
      }
      const entry = (await readSlaDigestHistory()).find((row: any) => row.digest.date === date) ?? null
      if (!entry) {
        sendRedactedJson(res, 404, { ok: false, code: 'DIGEST_NOT_FOUND', error: 'DIGEST_NOT_FOUND' })
        return
      }
      if (rawFormat === 'md') {
        res.status(200)
          .setHeader('Content-Type', 'text/markdown; charset=utf-8')
          .setHeader('Content-Disposition', `inline; filename="sla-digest-${date}.md"`)
          .setHeader('Cache-Control', 'no-store')
          .send(renderSlaDigestMarkdown(entry.digest))
        return
      }
      sendRedactedJson(res, 200, { ok: true, sentAt: entry.sentAt, deliveries: entry.deliveries, digest: entry.digest })
    } catch (error: any) {
      sendRedactedJson(res, 500, { ok: false, error: describeError(error) })
    }
  })

  // R529: history of observability.effectiveness.decline alerts (operator only).
  app.get('/api/observability/effectiveness/alerts', requireScope('traces:read'), requireOperatorRole, async (req, res) => {
    try {
      const rawLimit = typeof req.query.limit === 'string' ? req.query.limit.trim() : '20'
      if (!/^\d+$/.test(rawLimit)) {
        sendRedactedJson(res, 400, { ok: false, code: 'INVALID_ALERT_LIMIT', error: 'INVALID_ALERT_LIMIT' })
        return
      }
      const limit = Math.max(1, Math.min(50, Number.parseInt(rawLimit, 10)))
      const all = await readEffectivenessAlertHistory()
      const alerts = all.slice(-limit).reverse()
      sendRedactedJson(res, 200, { ok: true, paging: { limit, total: all.length }, alerts })
    } catch (error: any) {
      sendRedactedJson(res, 500, { ok: false, error: describeError(error) })
    }
  })

  // R529: osiris-lite feedback loop: usage, errors, tokens, cost and MCP
  // development recommendations from calls to osiris_* tools.
  app.get('/api/observability/osiris', requireScope('traces:read'), async (req, res) => {
    try {
      const rawWindow = typeof req.query.windowMinutes === 'string' ? req.query.windowMinutes.trim() : '1440'
      if (!/^\d+$/.test(rawWindow)) {
        sendRedactedJson(res, 400, { ok: false, code: 'INVALID_OSIRIS_WINDOW', error: 'INVALID_OSIRIS_WINDOW' })
        return
      }
      const windowMinutes = Math.max(1, Math.min(43_200, Number.parseInt(rawWindow, 10)))
      const access = ownerAccessFor(req)
      const nowMs = Date.now()
      const events = await stores.traces.read({ limit: 5000, access })
      const reports = await stores.observabilityFeedback.list(access)
      const model = buildOsirisFeedbackReadModel(events, reports, {
        nowMs,
        windowMinutes,
        costPerMillionTokensUsd: stores.config.osirisCostPerMillionTokensUsd,
      })
      const loop = buildOsirisTaskLoop(await stores.observabilityTasks.list(access), { nowMs, stallMs: stores.config.osirisStallMs })
      const stallHistory = await readOsirisStallHistory(20)
      const stallHistoryMeta = await readOsirisStallHistoryMeta()
      sendRedactedJson(res, 200, { ok: true, ...model, loop, stallHistory, stallHistoryTrimmed: stallHistoryMeta.trimmedStart, stallHistoryTrimmedAt: stallHistoryMeta.trimmedAt, retentionPolicy: retentionPolicyPreview() })
    } catch (error: any) {
      sendRedactedJson(res, 500, { ok: false, error: describeError(error) })
    }
  })

  // R527/R528: aggregate recommendation effectiveness by day, kind and cohort,
  // with JSON, CSV and Markdown export plus the sustained-decline alert.
  app.get('/api/observability/recommendations/effectiveness', requireScope('traces:read'), async (req, res) => {
    try {
      const access = ownerAccessFor(req)
      const nowMs = Date.now()
      const rawDays = typeof req.query.days === 'string' ? req.query.days.trim() : '30'
      if (!/^\d+$/.test(rawDays)) {
        sendRedactedJson(res, 400, { ok: false, code: 'INVALID_EFFECTIVENESS_DAYS', error: 'INVALID_EFFECTIVENESS_DAYS' })
        return
      }
      const parsedDays = Number.parseInt(rawDays, 10)
      const days = Number.isFinite(parsedDays) ? Math.max(1, Math.min(365, parsedDays)) : 30
      const format = typeof req.query.format === 'string' ? req.query.format.trim().toLowerCase() : 'json'
      if (format !== 'json' && format !== 'csv' && format !== 'md') {
        sendRedactedJson(res, 400, { ok: false, code: 'INVALID_EFFECTIVENESS_FORMAT', error: 'INVALID_EFFECTIVENESS_FORMAT' })
        return
      }
      const { tasks } = await listTasksWithTrends(access, nowMs)
      const timeline = buildRecommendationEffectivenessTimeline(tasks, { nowMs, days })
      if (format === 'csv') {
        res.status(200)
          .setHeader('Content-Type', 'text/csv; charset=utf-8')
          .setHeader('Content-Disposition', 'inline; filename="recommendation-effectiveness.csv"')
          .setHeader('Cache-Control', 'no-store')
          .send(renderRecommendationEffectivenessCsv(timeline))
        return
      }
      if (format === 'md') {
        res.status(200)
          .setHeader('Content-Type', 'text/markdown; charset=utf-8')
          .setHeader('Content-Disposition', 'inline; filename="recommendation-effectiveness.md"')
          .setHeader('Cache-Control', 'no-store')
          .send(renderRecommendationEffectivenessMarkdown(timeline))
        return
      }
      sendRedactedJson(res, 200, { ok: true, ...timeline })
    } catch (error: any) {
      sendRedactedJson(res, 500, { ok: false, error: describeError(error) })
    }
  })

  app.post('/api/observability/recommendations/:id/accept', requireScope('traces:read'), async (req, res) => {
    try {
      const access = ownerAccessFor(req)
      const id = String(req.params.id ?? '')
      const events = await stores.traces.read({ limit: 5000, access })
      const reports = await stores.observabilityFeedback.list(access)
      const nowMs = Date.now()
      const { tasks } = await listTasksWithTrends(access, nowMs, { events, reports })
      const recommendation = findRecommendationById(id, events, reports, {
        nowMs,
        tasks,
        windowMinutes: typeof req.query.windowMinutes === 'string' ? Number(req.query.windowMinutes) : undefined,
        afterMinutes: parseAfterMinutes(req.query.afterMinutes),
      })
      if (!recommendation) {
        sendRedactedJson(res, 404, { ok: false, code: 'RECOMMENDATION_NOT_FOUND', error: 'RECOMMENDATION_NOT_FOUND' })
        return
      }
      const ownerTokenId = access.operator ? null : (access.ownerId ?? null)
      const surfacePin = await currentTaskSurfacePin(nowMs)
      const task = await stores.observabilityTasks.accept(
        {
          recommendationId: recommendation.id,
          kind: recommendation.kind,
          severity: recommendation.severity,
          subjectType: recommendation.subjectType,
          subject: recommendation.subject,
          group: recommendation.group,
          reason: recommendation.reason,
          numbers: recommendation.numbers,
          action: recommendation.action,
          windowMinutes: recommendation.effect.windowMinutes,
          afterMinutes: recommendation.effect.afterMinutes,
          surfacePin,
        },
        ownerTokenId,
        nowMs,
      )
      emitTaskOtel({
        name: 'mcp.observability.task',
        action: 'accepted',
        status: task.status,
        effectStatus: recommendation.effect.status,
        surfaceDigest: surfacePin?.toolDescriptionsDigest,
        atMs: nowMs,
      }, task)
      sendRedactedJson(res, 201, { ok: true, task: withTaskAge(task, nowMs), recommendation })
    } catch (error: any) {
      sendRedactedJson(res, 500, { ok: false, error: describeError(error) })
    }
  })

  app.post('/api/observability/recommendations/:id/resolve', requireScope('traces:read'), async (req, res) => {
    try {
      const access = ownerAccessFor(req)
      const id = String(req.params.id ?? '')
      const validation = ((await __lazy_1()).validateTaskEvidence)(req.body)
      if (!validation.ok) {
        sendRedactedJson(res, 400, { ok: false, code: validation.code, error: validation.message })
        return
      }
      const result = await stores.observabilityTasks.resolve(id, access, validation.evidence)
      if (!result.ok) {
        const status = result.code === 'TASK_NOT_FOUND' ? 404 : 409
        sendRedactedJson(res, status, { ok: false, code: result.code, error: result.code })
        return
      }
      const nowMs = Date.now()
      emitTaskOtel({
        name: 'mcp.observability.task',
        action: 'resolved',
        status: result.task.status,
        surfaceDigest: result.task.acceptedSurfacePin?.toolDescriptionsDigest,
        atMs: nowMs,
      }, result.task)
      sendRedactedJson(res, 200, { ok: true, task: { ...withTaskAge(result.task, nowMs), sla: taskQueueSla(result.task, nowMs, 60) } })
    } catch (error: any) {
      sendRedactedJson(res, 500, { ok: false, error: describeError(error) })
    }
  })

  app.post('/api/observability/recommendations/:id/dismiss', requireScope('traces:read'), async (req, res) => {
    try {
      const access = ownerAccessFor(req)
      const id = String(req.params.id ?? '')
      const events = await stores.traces.read({ limit: 5000, access })
      const reports = await stores.observabilityFeedback.list(access)
      const nowMs = Date.now()
      const { tasks } = await listTasksWithTrends(access, nowMs, { events, reports })
      const recommendation = findRecommendationById(id, events, reports, {
        nowMs,
        tasks,
        windowMinutes: typeof req.query.windowMinutes === 'string' ? Number(req.query.windowMinutes) : undefined,
        afterMinutes: parseAfterMinutes(req.query.afterMinutes),
      })
      if (!recommendation) {
        sendRedactedJson(res, 404, { ok: false, code: 'RECOMMENDATION_NOT_FOUND', error: 'RECOMMENDATION_NOT_FOUND' })
        return
      }
      const result = await stores.observabilityTasks.dismiss(
        {
          recommendationId: recommendation.id,
          kind: recommendation.kind,
          severity: recommendation.severity,
          subjectType: recommendation.subjectType,
          subject: recommendation.subject,
          group: recommendation.group,
          reason: recommendation.reason,
          numbers: recommendation.numbers,
          action: recommendation.action,
        },
        access,
      )
      if (!result.ok) {
        const status = result.code === 'TASK_NOT_FOUND' ? 404 : 409
        sendRedactedJson(res, status, { ok: false, code: result.code, error: result.code })
        return
      }
      sendRedactedJson(res, 200, { ok: true, task: withTaskAge(result.task) })
    } catch (error: any) {
      sendRedactedJson(res, 500, { ok: false, error: describeError(error) })
    }
  })

  // R520: export the R519 read model as JSON or CSV with the same filters and
  // owner scope. Default export window is the full filtered set (limit 500,
  // max 5000); R519 paging stays 1-100.
  app.get('/api/observability/export', requireScope('traces:read'), async (req, res) => {
    try {
      const formatRaw = typeof req.query.format === 'string' ? req.query.format.trim().toLowerCase() : 'json'
      if (formatRaw !== 'json' && formatRaw !== 'csv') {
        sendRedactedJson(res, 400, { ok: false, code: 'INVALID_EXPORT_FORMAT', error: 'INVALID_EXPORT_FORMAT' })
        return
      }
      const access = ownerAccessFor(req)
      const events = await stores.traces.read({ limit: 5000, access })
      const afterMinutes = parseAfterMinutes(req.query.afterMinutes)
      const { report, rows } = collectObservabilityRows(events, {
        windowMinutes: typeof req.query.windowMinutes === 'string' ? Number(req.query.windowMinutes) : undefined,
        afterMinutes,
        name: typeof req.query.name === 'string' ? req.query.name : null,
        group: typeof req.query.group === 'string' ? req.query.group : null,
        sort: typeof req.query.sort === 'string' ? req.query.sort : null,
        order: typeof req.query.order === 'string' ? req.query.order : null,
      })
      const parsedLimit = Number.parseInt(String(req.query.limit ?? '500'), 10)
      const parsedOffset = Number.parseInt(String(req.query.offset ?? '0'), 10)
      const limit = Number.isFinite(parsedLimit) ? Math.max(1, Math.min(5000, parsedLimit)) : 500
      const offset = Number.isFinite(parsedOffset) ? Math.max(0, parsedOffset) : 0
      const total = rows.length
      const paged = rows.slice(offset, offset + limit)
      const nextOffset = offset + paged.length < total ? offset + paged.length : null
      const exported = {
        ...report,
        tools: paged,
        paging: {
          limit,
          offset,
          total,
          returned: paged.length,
          hasMore: nextOffset !== null,
          nextOffset,
        },
      }
      const feedbackRequested = req.query.feedback === '1' || req.query.feedback === 'true'
      const tasksRequested = req.query.tasks === '1' || req.query.tasks === 'true'
      const exportNowMs = Date.parse(exported.generatedAt)
      const exportsEnabled = feedbackRequested || tasksRequested
      const reports = exportsEnabled ? await stores.observabilityFeedback.list(access) : []
      const feedbackDetails = exportsEnabled
        ? buildFeedbackReadModel(reports, events, {
            nowMs: exportNowMs,
            windowMinutes: exported.window.minutes,
            afterMinutes,
          })
        : null
      const feedback = feedbackRequested ? feedbackDetails : null
      const tasksWithTrends = exportsEnabled
        ? await listTasksWithTrends(access, exportNowMs, { events, reports })
        : { tasks: [] as ObservabilityTask[], trendByTask: new Map<string, TaskTrend | null>() }
      const allTasks = tasksWithTrends.tasks
      const allRecommendations = exportsEnabled
        ? collectRecommendationsForExport(events, reports, {
            nowMs: exportNowMs,
            windowMinutes: exported.window.minutes,
            afterMinutes,
            name: typeof req.query.name === 'string' ? req.query.name : null,
            group: typeof req.query.group === 'string' ? req.query.group : null,
            expand: typeof req.query.expand === 'string' ? req.query.expand : null,
            tasks: allTasks,
          })
        : []
      const effects = exportsEnabled
        ? buildEffectsExport(allRecommendations, feedbackDetails, paged, exported.window.minutes, exported.effectWindow.afterMinutes)
        : null
      const taskSummary = taskSummaryRows(allTasks)
      const regressions = tasksRequested ? taskRegressionRows(allTasks) : []
      const verifiedRows = tasksRequested ? taskVerifiedRows(allTasks) : []
      const regressionSummary = taskRegressionSummary(allTasks, exportNowMs)
      if (formatRaw === 'csv') {
        const csvExtras: ToolObservabilityCsvFeedback = {}
        if (feedback) {
          csvExtras.sources = feedback.sources
          csvExtras.topErrorTools = feedback.topErrorTools
          csvExtras.topErrorMessages = feedback.topErrorMessages
          csvExtras.feedbackOnlyErrorTools = feedback.feedbackOnlyErrorTools
        }
        if (effects) csvExtras.effects = effects.csv
        if (tasksRequested) {
          csvExtras.taskSummary = taskSummary
          csvExtras.tasks = allTasks.map((task: any) => ({
            id: task.id,
            recommendationId: task.recommendationId,
            kind: task.kind,
            subject: task.subject,
            status: task.status,
            createdAt: task.createdAt,
            updatedAt: task.updatedAt,
            ageMinutes: taskAgeMinutes(task, exportNowMs),
            evidenceCommit: task.evidence?.commit ?? '',
            evidenceSha: task.evidence?.sha ?? '',
            evidenceDescription: task.evidence?.description ?? '',
            verified: task.verified,
          }))
          csvExtras.regressions = regressions.map((row: any) => ({
            taskId: String(row.taskId ?? ''),
            recommendationId: String(row.recommendationId ?? ''),
            subject: String(row.subject ?? ''),
            reason: String(row.reason ?? 'REGRESSED'),
            at: String(row.at ?? ''),
            actor: String(row.actor ?? ''),
            measurementId: String(row.measurementId ?? ''),
            trigger: String(row.trigger ?? 'error_rate'),
            triggers: Array.isArray(row.triggers) ? row.triggers.join(',') : String(row.trigger ?? 'error_rate'),
            surfaceDigest: String((row.surfacePin as Record<string, unknown> | null)?.toolDescriptionsDigest ?? ''),
            surfaceChanged: typeof row.surfaceChangedSinceAccept === 'boolean' ? row.surfaceChangedSinceAccept : '',
            windowLabel: String(row.windowLabel ?? ''),
            windowStatus: String(row.windowStatus ?? ''),
            calls: typeof row.calls === 'number' ? row.calls : 0,
            errors: typeof row.errors === 'number' ? row.errors : 0,
            patternErrors: typeof row.patternErrors === 'number' ? row.patternErrors : '',
            patternRecurrence: row.patternRecurrence === true,
            link: String(row.link ?? ''),
            detail: String(row.detail ?? ''),
            fromStatus: String(row.fromStatus ?? ''),
          }))
          const summary = regressionSummary as Record<string, any>
          const oldest = summary.oldest as Record<string, any> | null
          const worst = summary.worst as Record<string, any> | null
          csvExtras.regressionSummary = {
            open: typeof summary.open === 'number' ? summary.open : 0,
            verified: typeof summary.verified === 'number' ? summary.verified : 0,
            fromResolved: typeof summary.fromResolved === 'number' ? summary.fromResolved : 0,
            oldestTaskId: String(oldest?.taskId ?? ''),
            oldestSubject: String(oldest?.subject ?? ''),
            oldestAt: String(oldest?.regressedAt ?? ''),
            worstTaskId: String(worst?.taskId ?? ''),
            worstSubject: String(worst?.subject ?? ''),
            worstErrorRate: typeof worst?.errorRate === 'number' ? worst.errorRate : 0,
            worstErrors: typeof worst?.errors === 'number' ? worst.errors : 0,
            worstCalls: typeof worst?.calls === 'number' ? worst.calls : 0,
            triggerCounts: summary.triggerCounts as Record<string, number>,
            queue: queueSummaryRows(allTasks, exportNowMs),
          }
          csvExtras.verified = verifiedRows.map((row: any) => ({
            taskId: String(row.taskId ?? ''),
            recommendationId: String(row.recommendationId ?? ''),
            subject: String(row.subject ?? ''),
            kind: String(row.kind ?? ''),
            verifiedAt: String(row.verifiedAt ?? ''),
            measurementId: String(row.measurementId ?? ''),
            link: String(row.link ?? ''),
            windowLabel: String(row.windowLabel ?? '4x'),
            calls: typeof row.calls === 'number' ? row.calls : 0,
            errors: typeof row.errors === 'number' ? row.errors : 0,
            baselineCalls: typeof row.baselineCalls === 'number' ? row.baselineCalls : 0,
            baselineErrors: typeof row.baselineErrors === 'number' ? row.baselineErrors : 0,
            reductionPct: typeof row.reductionPct === 'number' ? row.reductionPct : 0,
          }))
        }
        res.status(200)
          .setHeader('Content-Type', 'text/csv; charset=utf-8')
          .setHeader('Cache-Control', 'no-store')
          .setHeader('Content-Disposition', 'attachment; filename="tool-observability.csv"')
          .send(buildToolObservabilityCsv(exported, Object.keys(csvExtras).length > 0 ? csvExtras : undefined))
        return
      }
      const exportStallHistoryMeta = await readOsirisStallHistoryMeta()
      const payload: Record<string, unknown> = {
        ok: true,
        exportFormat: 'json',
        ...exported,
        feedback: feedback ?? buildFeedbackSummary(reports, exportNowMs),
        stallThresholdMinutes: Math.max(1, Math.round(stores.config.osirisStallMs / 60000)),
        stallHistory: await readOsirisStallHistory(100),
        stallHistoryTrimmed: exportStallHistoryMeta.trimmedStart,
        stallHistoryTrimmedAt: exportStallHistoryMeta.trimmedAt,
      }
      if (effects) payload.effects = { window: effects.window, summary: effects.summary, recommendations: effects.recommendations, patterns: effects.patterns, tools: effects.tools }
      if (tasksRequested) {
        payload.tasks = allTasks.map((task: any) => ({
          ...withTaskAge(task, exportNowMs),
          sla: taskQueueSla(task, exportNowMs, 60),
          trend: tasksWithTrends.trendByTask.get(task.id) ?? null,
        }))
        payload.taskSummary = taskSummary
        payload.regressions = regressions
        payload.taskTrends = taskTrendRows(allTasks, tasksWithTrends.trendByTask)
        payload.verified = verifiedRows
        payload.verifiedCount = verifiedRows.length
        payload.regressionSummary = regressionSummary
        payload.queue = queueSummaryRows(allTasks, exportNowMs)
        payload.recommendationEffectiveness = buildRecommendationEffectivenessTimeline(allTasks, { nowMs: exportNowMs, days: 30 })
      }
      sendRedactedJson(res, 200, payload)
    } catch (error: any) {
      sendRedactedJson(res, 500, { ok: false, error: describeError(error) })
    }
  })
}
