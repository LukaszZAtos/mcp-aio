/* R569: route group moved out of server.ts; registered during app creation. */
import type { Express } from 'express'
import type { AuthenticatedCaller } from '../../../server.js'
import type { Request, Response, RequestHandler, NextFunction } from 'express'
import { randomUUID as randomUUID } from 'node:crypto'

interface RetentionAuditView { id: string; name: string; ownerId: string; ownerTokenId: string | null; shared: boolean; sharedWith?: string[]; filters: Record<string, unknown>; createdAt: string; updatedAt: string; updatedBy: string; updatedByTokenId: string | null }
export interface R569Deps {
  app?: Express
  RETENTION_AUDIT_VIEWS_MAX: any
  describeError: any
  readRetentionAuditViews: any
  requireOperatorRole: any
  requireScope: any
  retentionAuditViewAccess: any
  retentionAuditViewPayload: any
  sendRedactedJson: any
  stores: import('../../../agent-env-mcp-server/src/runtime.js').UnifiedStores
  writeRetentionAuditViews: any
}

export function register(app: Express, deps: R569Deps): void {
  const {
    RETENTION_AUDIT_VIEWS_MAX,
    describeError,
    readRetentionAuditViews,
    requireOperatorRole,
    requireScope,
    retentionAuditViewAccess,
    retentionAuditViewPayload,
    sendRedactedJson,
    stores,
    writeRetentionAuditViews,
  } = deps

  app.get('/api/observability/retention/audit/views', requireScope('traces:read'), requireOperatorRole, async (req, res) => {
    try {
      const caller = (req as unknown as Request & { caller?: AuthenticatedCaller }).caller
      const tokenId = caller?.tokenId ?? `actor:${caller?.label ?? 'operator'}`
      const data = await readRetentionAuditViews()
      const views = data.views.filter((view: any) => retentionAuditViewAccess(view, tokenId).visible).map((view: any) => { const access = retentionAuditViewAccess(view, tokenId); return { ...view, shared: view.shared === true, ownerTokenId: view.ownerTokenId ?? null, readOnly: access.readOnly, canEdit: access.canEdit, canShare: access.canShare } })
      sendRedactedJson(res, 200, { ok: true, version: 1, count: views.length, maxViews: RETENTION_AUDIT_VIEWS_MAX, views, sharedOnly: false })
    } catch (error: any) {
      sendRedactedJson(res, 500, { ok: false, error: describeError(error) })
    }
  })
  app.post('/api/observability/retention/audit/views', requireScope('traces:read'), requireOperatorRole, async (req, res) => {
    try {
      const body = req.body && typeof req.body === 'object' && !Array.isArray(req.body) ? req.body as Record<string, unknown> : null
      if (!body) {
        sendRedactedJson(res, 400, { ok: false, code: 'INVALID_RETENTION_AUDIT_VIEW_PAYLOAD', error: 'INVALID_RETENTION_AUDIT_VIEW_PAYLOAD' })
        return
      }
      const rawName = typeof body.name === 'string' ? body.name.trim() : ''
      if (!rawName || rawName.length > 80 || /[\u0000-\u001f\u007f]/.test(rawName)) {
        sendRedactedJson(res, 400, { ok: false, code: 'INVALID_RETENTION_AUDIT_VIEW_NAME', error: 'INVALID_RETENTION_AUDIT_VIEW_NAME' })
        return
      }
      const payloadSource = body.filters && typeof body.filters === 'object' && !Array.isArray(body.filters) ? { ...body.filters as Record<string, unknown>, ...body } : body
      const payload = retentionAuditViewPayload(payloadSource)
      if (!payload.ok) {
        sendRedactedJson(res, 400, { ok: false, code: payload.code, error: payload.code })
        return
      }
      const data = await readRetentionAuditViews()
      const caller = (req as unknown as Request & { caller?: AuthenticatedCaller }).caller
      const actor = caller?.label ?? 'operator'
      const actorTokenId = caller?.tokenId ?? null
      const at = new Date().toISOString()
      const requestedId = typeof body.id === 'string' ? body.id.trim() : ''
      if (requestedId && !/^[A-Za-z0-9_.:-]{1,80}$/.test(requestedId)) {
        sendRedactedJson(res, 400, { ok: false, code: 'INVALID_RETENTION_AUDIT_VIEW_PAYLOAD', error: 'INVALID_RETENTION_AUDIT_VIEW_PAYLOAD' })
        return
      }
      const rawSharedWith = Array.isArray(body.sharedWith) ? body.sharedWith.filter((entry): entry is string => typeof entry === 'string' && entry.trim().length > 0 && entry.length <= 200).map((entry) => entry.trim()) : body.sharedWith === null ? null : undefined
      if (body.sharedWith !== undefined && rawSharedWith === undefined) {
        sendRedactedJson(res, 400, { ok: false, code: 'INVALID_RETENTION_AUDIT_VIEW_SHARE', error: 'INVALID_RETENTION_AUDIT_VIEW_SHARE' })
        return
      }
      const existingIndex = requestedId ? data.views.findIndex((view: any) => view.id === requestedId) : data.views.findIndex((view: any) => view.name.toLowerCase() === rawName.toLowerCase())
      let saved: RetentionAuditView
      let sharedChanged = false
      if (existingIndex >= 0) {
        const previous = data.views[existingIndex]!
        if (previous.shared === true && previous.ownerTokenId && actorTokenId && previous.ownerTokenId !== actorTokenId) {
          sendRedactedJson(res, 409, { ok: false, code: 'RETENTION_AUDIT_VIEW_READ_ONLY', error: 'RETENTION_AUDIT_VIEW_READ_ONLY' })
          return
        }
        const shared = body.shared === undefined ? previous.shared === true : body.shared === true
        sharedChanged = shared !== (previous.shared === true) || JSON.stringify(rawSharedWith ?? previous.sharedWith ?? null) !== JSON.stringify(previous.sharedWith ?? null)
        saved = { ...payload.view, id: previous.id, name: rawName, createdAt: previous.createdAt, createdBy: previous.createdBy, updatedAt: at, updatedBy: actor, actorTokenId, ownerTokenId: previous.ownerTokenId ?? previous.actorTokenId ?? actorTokenId ?? `actor:${actor}`, shared, sharedWith: rawSharedWith === undefined ? previous.sharedWith ?? null : rawSharedWith, sharedAt: shared ? (sharedChanged ? at : previous.sharedAt ?? at) : null, sharedBy: shared ? (sharedChanged ? actor : previous.sharedBy ?? actor) : null } as RetentionAuditView
        data.views[existingIndex] = saved
      } else {
        if (data.views.length >= RETENTION_AUDIT_VIEWS_MAX) {
          sendRedactedJson(res, 400, { ok: false, code: 'RETENTION_AUDIT_VIEW_LIMIT', error: 'RETENTION_AUDIT_VIEW_LIMIT', maxViews: RETENTION_AUDIT_VIEWS_MAX })
          return
        }
        const shared = body.shared === true
        sharedChanged = shared
        saved = { ...payload.view, id: `view-${randomUUID().replace(/-/g, '').slice(0, 12)}`, name: rawName, createdAt: at, createdBy: actor, actorTokenId, ownerTokenId: actorTokenId ?? `actor:${actor}`, shared, sharedWith: rawSharedWith ?? null, sharedAt: shared ? at : null, sharedBy: shared ? actor : null } as RetentionAuditView
        data.views.push(saved)
      }
      await writeRetentionAuditViews(data)
      await stores.events.record({
        name: 'observability.retention.audit.view.saved', ownerId: null, ts: at,
        data: { actor, actorTokenId: actorTokenId ?? 'none', viewId: saved.id, name: saved.name, shared: saved.shared === true ? 'true' : 'false', filters: JSON.stringify(payload.view) },
      }).catch(() => null)
      if (sharedChanged) {
        await stores.events.record({
          name: 'observability.retention.audit.view.shared', ownerId: null, ts: at,
          data: { actor, actorTokenId: actorTokenId ?? 'none', viewId: saved.id, name: saved.name, ownerTokenId: saved.ownerTokenId ?? 'none', shared: saved.shared === true ? 'true' : 'false', sharedWith: (saved.sharedWith ?? []).join(',') || 'all', readonly: 'true' },
        }).catch(() => null)
      }
      sendRedactedJson(res, existingIndex >= 0 ? 200 : 201, { ok: true, created: existingIndex < 0, updated: existingIndex >= 0, view: saved, views: data.views })
    } catch (error: any) {
      sendRedactedJson(res, 500, { ok: false, error: describeError(error) })
    }
  })
  app.put('/api/observability/retention/audit/views/:id', requireScope('traces:read'), requireOperatorRole, async (req, res) => {
    try {
      const id = typeof req.params.id === 'string' ? req.params.id.trim() : ''
      const body = req.body && typeof req.body === 'object' && !Array.isArray(req.body) ? req.body as Record<string, unknown> : null
      if (!id || !/^[A-Za-z0-9_.:-]{1,80}$/.test(id)) {
        sendRedactedJson(res, 400, { ok: false, code: 'INVALID_RETENTION_AUDIT_VIEW_PAYLOAD', error: 'INVALID_RETENTION_AUDIT_VIEW_PAYLOAD' })
        return
      }
      if (!body) {
        sendRedactedJson(res, 400, { ok: false, code: 'INVALID_RETENTION_AUDIT_VIEW_PAYLOAD', error: 'INVALID_RETENTION_AUDIT_VIEW_PAYLOAD' })
        return
      }
      const data = await readRetentionAuditViews()
      const index = data.views.findIndex((view: any) => view.id === id)
      if (index < 0) {
        sendRedactedJson(res, 404, { ok: false, code: 'RETENTION_AUDIT_VIEW_NOT_FOUND', error: 'RETENTION_AUDIT_VIEW_NOT_FOUND' })
        return
      }
      const previous = data.views[index]!
      const putCaller = (req as unknown as Request & { caller?: AuthenticatedCaller }).caller
      if (previous.shared === true && previous.ownerTokenId && putCaller?.tokenId && previous.ownerTokenId !== putCaller.tokenId) {
        sendRedactedJson(res, 409, { ok: false, code: 'RETENTION_AUDIT_VIEW_READ_ONLY', error: 'RETENTION_AUDIT_VIEW_READ_ONLY', message: 'Shared views are read-only for other operators.' })
        return
      }
      const rawName = body.name === undefined ? previous.name : typeof body.name === 'string' ? body.name.trim() : ''
      if (!rawName || rawName.length > 80 || /[\u0000-\u001f\u007f]/.test(rawName)) {
        sendRedactedJson(res, 400, { ok: false, code: 'INVALID_RETENTION_AUDIT_VIEW_NAME', error: 'INVALID_RETENTION_AUDIT_VIEW_NAME' })
        return
      }
      if (data.views.some((view: any, idx: any) => idx !== index && view.name.toLowerCase() === rawName.toLowerCase())) {
        sendRedactedJson(res, 409, { ok: false, code: 'RETENTION_AUDIT_VIEW_NAME_CONFLICT', error: 'RETENTION_AUDIT_VIEW_NAME_CONFLICT' })
        return
      }
      const mergedSource = body.filters && typeof body.filters === 'object' && !Array.isArray(body.filters) ? { ...body.filters as Record<string, unknown>, ...body } : { ...previous, ...body }
      const payload = retentionAuditViewPayload(mergedSource)
      if (!payload.ok) {
        sendRedactedJson(res, 400, { ok: false, code: payload.code, error: payload.code })
        return
      }
      const caller = (req as unknown as Request & { caller?: AuthenticatedCaller }).caller
      const actor = caller?.label ?? 'operator'
      const at = new Date().toISOString()
      const saved = { ...payload.view, id, name: rawName, createdAt: previous.createdAt, createdBy: previous.createdBy, updatedAt: at, updatedBy: actor, actorTokenId: caller?.tokenId ?? previous.actorTokenId, ownerTokenId: previous.ownerTokenId ?? previous.actorTokenId ?? null, shared: previous.shared === true, sharedWith: previous.sharedWith ?? null, sharedAt: previous.sharedAt ?? null, sharedBy: previous.sharedBy ?? null } as RetentionAuditView
      data.views[index] = saved
      await writeRetentionAuditViews(data)
      sendRedactedJson(res, 200, { ok: true, updated: true, view: saved, views: data.views })
    } catch (error: any) {
      sendRedactedJson(res, 500, { ok: false, error: describeError(error) })
    }
  })
  // R543: share a saved view with other operators as read-only, with audit.
  app.post('/api/observability/retention/audit/views/:id/share', requireScope('traces:read'), requireOperatorRole, async (req, res) => {
    try {
      const id = typeof req.params.id === 'string' ? req.params.id.trim() : ''
      const body = req.body && typeof req.body === 'object' && !Array.isArray(req.body) ? req.body as Record<string, unknown> : {}
      if (!id || !/^[A-Za-z0-9_.:-]{1,80}$/.test(id)) {
        sendRedactedJson(res, 400, { ok: false, code: 'INVALID_RETENTION_AUDIT_VIEW_PAYLOAD', error: 'INVALID_RETENTION_AUDIT_VIEW_PAYLOAD' })
        return
      }
      const data = await readRetentionAuditViews()
      const index = data.views.findIndex((view: any) => view.id === id)
      if (index < 0) {
        sendRedactedJson(res, 404, { ok: false, code: 'RETENTION_AUDIT_VIEW_NOT_FOUND', error: 'RETENTION_AUDIT_VIEW_NOT_FOUND' })
        return
      }
      const caller = (req as unknown as Request & { caller?: AuthenticatedCaller }).caller
      const actor = caller?.label ?? 'operator'
      const actorTokenId = caller?.tokenId ?? null
      const previous = data.views[index]!
      const ownerTokenId = previous.ownerTokenId ?? previous.actorTokenId ?? actorTokenId ?? `actor:${actor}`
      if (ownerTokenId && actorTokenId && ownerTokenId !== actorTokenId) {
        sendRedactedJson(res, 403, { ok: false, code: 'RETENTION_AUDIT_VIEW_NOT_OWNER', error: 'RETENTION_AUDIT_VIEW_NOT_OWNER' })
        return
      }
      const shared = body.shared === undefined ? true : body.shared === true
      let sharedWith: string[] | null = previous.sharedWith ?? null
      if (body.sharedWith !== undefined) {
        if (body.sharedWith === null) sharedWith = null
        else if (Array.isArray(body.sharedWith) && body.sharedWith.every((entry) => typeof entry === 'string' && entry.trim().length > 0 && entry.length <= 200)) sharedWith = body.sharedWith.map((entry) => (entry as string).trim())
        else {
          sendRedactedJson(res, 400, { ok: false, code: 'INVALID_RETENTION_AUDIT_VIEW_SHARE', error: 'INVALID_RETENTION_AUDIT_VIEW_SHARE' })
          return
        }
      }
      const at = new Date().toISOString()
      const saved: RetentionAuditView = { ...previous, shared, sharedWith, sharedAt: shared ? at : null, sharedBy: shared ? actor : null, ownerTokenId }
      data.views[index] = saved
      await writeRetentionAuditViews(data)
      const event = await stores.events.record({
        name: 'observability.retention.audit.view.shared', ownerId: null, ts: at,
        data: { actor, actorTokenId: actorTokenId ?? 'none', viewId: id, name: saved.name, ownerTokenId: ownerTokenId ?? 'none', shared: shared ? 'true' : 'false', sharedWith: sharedWith && sharedWith.length > 0 ? sharedWith.join(',') : 'all', readonly: 'true' },
      }).catch(() => null)
      sendRedactedJson(res, 200, { ok: true, shared: true, readonly: true, view: { ...saved, readOnly: false, canEdit: true }, eventId: event?.id ?? null, audit: { event: 'observability.retention.audit.view.shared', eventId: event?.id ?? null }, views: data.views })
    } catch (error: any) {
      sendRedactedJson(res, 500, { ok: false, error: describeError(error) })
    }
  })
  app.delete('/api/observability/retention/audit/views/:id', requireScope('traces:read'), requireOperatorRole, async (req, res) => {
    try {
      const id = typeof req.params.id === 'string' ? req.params.id.trim() : ''
      const data = await readRetentionAuditViews()
      const index = data.views.findIndex((view: any) => view.id === id)
      if (index < 0) {
        sendRedactedJson(res, 404, { ok: false, code: 'RETENTION_AUDIT_VIEW_NOT_FOUND', error: 'RETENTION_AUDIT_VIEW_NOT_FOUND' })
        return
      }
      const delCaller = (req as unknown as Request & { caller?: AuthenticatedCaller }).caller
      const targetView = data.views[index]!
      if (targetView.shared === true && targetView.ownerTokenId && delCaller?.tokenId && targetView.ownerTokenId !== delCaller.tokenId) {
        sendRedactedJson(res, 409, { ok: false, code: 'RETENTION_AUDIT_VIEW_READ_ONLY', error: 'RETENTION_AUDIT_VIEW_READ_ONLY', message: 'Shared views are read-only for other operators.' })
        return
      }
      const [removed] = data.views.splice(index, 1)
      await writeRetentionAuditViews(data)
      const caller = (req as unknown as Request & { caller?: AuthenticatedCaller }).caller
      await stores.events.record({
        name: 'observability.retention.audit.view.deleted', ownerId: null, ts: new Date().toISOString(),
        data: { actor: caller?.label ?? 'operator', actorTokenId: caller?.tokenId ?? 'none', viewId: id, name: removed?.name ?? '' },
      }).catch(() => null)
      sendRedactedJson(res, 200, { ok: true, deleted: true, id, views: data.views })
    } catch (error: any) {
      sendRedactedJson(res, 500, { ok: false, error: describeError(error) })
    }
  })
}
