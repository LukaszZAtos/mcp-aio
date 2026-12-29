/* R569: route group moved out of server.ts; registered during app creation. */
import type { Express } from 'express'
import type { Request, Response, RequestHandler, NextFunction } from 'express'

export interface R569Deps {
  app?: Express
  getAuditDegraded: any
  UPSTREAM_LIMIT: any
  UpstreamError: any
  measureFederationContextCost: any
  publicUpstreamRecord: any
  readyUsage: any
  recordUpstreamAudit: any
  requireOperatorRole: any
  requireScope: any
  sendRedactedJson: any
  sendUpstreamError: any
  stores: import('../../../agent-env-mcp-server/src/runtime.js').UnifiedStores
}

export function register(app: Express, deps: R569Deps): void {
  const {
    getAuditDegraded,
    UPSTREAM_LIMIT,
    UpstreamError,
    measureFederationContextCost,
    publicUpstreamRecord,
    readyUsage,
    recordUpstreamAudit,
    requireOperatorRole,
    requireScope,
    sendRedactedJson,
    sendUpstreamError,
    stores,
  } = deps

  app.post('/upstream', requireScope('admin'), requireOperatorRole, async (req, res) => {
    try {
      const result = await stores.upstreams.upsert(req.body)
      const upstream = publicUpstreamRecord(result.record)
      const auditDegraded = await recordUpstreamAudit(req, result.action, result.record)
      sendRedactedJson(res, result.created ? 201 : 200, {
        upstream,
        created: result.created,
        action: result.action,
        auditDegraded,
      })
    } catch (error: any) {
      sendUpstreamError(res, error)
    }
  })

  app.post('/upstream/:id/probe', requireScope('admin'), requireOperatorRole, async (req, res) => {
    try {
      const body = req.body ?? {}
      if (typeof body !== 'object' || Array.isArray(body) ||
          Object.keys(body).some(key => key !== 'approveDigest') ||
          (body.approveDigest !== undefined && typeof body.approveDigest !== 'string')) {
        throw new UpstreamError('UPSTREAM_INVALID_BODY', 'Invalid probe options.')
      }
      const upstream = await stores.upstreams.probe(req.params.id!, body.approveDigest)
      const action = body.approveDigest === undefined ? 'probe' : 'approveDigest'
      const auditDegraded = await recordUpstreamAudit(req, action, upstream)
      sendRedactedJson(res, 200, { upstream, auditDegraded })
    } catch (error: any) {
      sendUpstreamError(res, error)
    }
  })

  app.post('/upstream/:id/suspect', requireScope('admin'), requireOperatorRole, async (req, res) => {
    try {
      const upstream = await stores.upstreams.markSuspect(req.params.id!)
      const auditDegraded = await recordUpstreamAudit(req, 'suspect', upstream)
      sendRedactedJson(res, 200, { upstream, auditDegraded })
    } catch (error: any) {
      sendUpstreamError(res, error)
    }
  })

  app.post('/upstream/:id/quarantine', requireScope('admin'), requireOperatorRole, async (req, res) => {
    try {
      const upstream = await stores.upstreams.markSuspect(req.params.id!)
      const auditDegraded = await recordUpstreamAudit(req, 'quarantine', upstream)
      sendRedactedJson(res, 200, { upstream, auditDegraded })
    } catch (error: any) {
      sendUpstreamError(res, error)
    }
  })

  app.post('/upstream/:id/approve', requireScope('admin'), requireOperatorRole, async (req, res) => {
    try {
      const upstream = await stores.upstreams.approveSuspect(req.params.id!)
      const auditDegraded = await recordUpstreamAudit(req, 'approve', upstream)
      sendRedactedJson(res, 200, { upstream, auditDegraded })
    } catch (error: any) {
      sendUpstreamError(res, error)
    }
  })

  app.post('/upstream/:id/pin', requireScope('admin'), requireOperatorRole, async (req, res) => {
    try {
      const upstream = await stores.upstreams.pin(req.params.id!)
      const auditDegraded = await recordUpstreamAudit(req, 'pin', upstream, upstream.pin ?? null)
      sendRedactedJson(res, 200, { upstream, auditDegraded })
    } catch (error: any) {
      sendUpstreamError(res, error)
    }
  })

  app.get('/upstream', requireScope('admin'), async (_req, res) => {
    try {
      const upstreams = await stores.upstreams.publicCatalog()
      let contextCost = null
      try {
        contextCost = await measureFederationContextCost({ records: upstreams })
      } catch {
        contextCost = null
      }
      sendRedactedJson(res, 200, {
        upstreams,
        totals: readyUsage(upstreams),
        count: upstreams.length,
        limit: UPSTREAM_LIMIT,
        auditDegraded: getAuditDegraded(),
        contextCost,
      })
    } catch (error: any) {
      sendUpstreamError(res, error)
    }
  })

  app.delete('/upstream/:id', requireScope('admin'), requireOperatorRole, async (req, res) => {
    try {
      const previous = await stores.upstreams.get(req.params.id!)
      const outcome = await stores.upstreams.remove(req.params.id!)
      const degraded = previous ? await recordUpstreamAudit(req, 'delete', previous) : getAuditDegraded()
      sendRedactedJson(res, 200, { ...outcome, auditDegraded: degraded })
    } catch (error: any) {
      sendUpstreamError(res, error)
    }
  })
}
