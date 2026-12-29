/* R569: route group moved out of server.ts; registered during app creation. */
import type { Express } from 'express'
import type { Request, Response, RequestHandler, NextFunction } from 'express'

export interface R569Deps {
  app?: Express
  __lazy_0: any
  describeError: any
  join: any
  parseRetentionTimeValue: any
  requireOperatorRole: any
  requireScope: any
  sendRedactedJson: any
  stores: import('../../../agent-env-mcp-server/src/runtime.js').UnifiedStores
}

export function register(app: Express, deps: R569Deps): void {
  const {
    __lazy_0,
    describeError,
    join,
    parseRetentionTimeValue,
    requireOperatorRole,
    requireScope,
    sendRedactedJson,
    stores,
  } = deps

  app.get('/api/observability/retention/tasks-archive', requireScope('traces:read'), requireOperatorRole, async (req, res) => {
    try {
      const fromParsed = parseRetentionTimeValue(req.query.from)
      const toParsed = parseRetentionTimeValue(req.query.to)
      const rawOwner = typeof req.query.owner === 'string' ? req.query.owner.trim() : ''
      const rawLimit = typeof req.query.limit === 'string' ? req.query.limit.trim() : ''
      const rawOffset = typeof req.query.offset === 'string' ? req.query.offset.trim() : ''
      if (!fromParsed.ok || !toParsed.ok || rawOwner.length > 120 || (fromParsed.ms !== null && toParsed.ms !== null && fromParsed.ms > toParsed.ms)) {
        sendRedactedJson(res, 400, { ok: false, code: 'INVALID_TASK_ARCHIVE_RANGE', error: 'INVALID_TASK_ARCHIVE_RANGE' })
        return
      }
      if ((rawLimit && !/^[1-9]\d*$/.test(rawLimit)) || (rawOffset && !/^\d+$/.test(rawOffset))) {
        sendRedactedJson(res, 400, { ok: false, code: 'INVALID_TASK_ARCHIVE_PAGING', error: 'INVALID_TASK_ARCHIVE_PAGING' })
        return
      }
      const limit = rawLimit ? Number(rawLimit) : 100
      const offset = rawOffset ? Number(rawOffset) : 0
      if (limit < 1 || limit > 500 || !Number.isSafeInteger(offset) || offset < 0) {
        sendRedactedJson(res, 400, { ok: false, code: 'INVALID_TASK_ARCHIVE_PAGING', error: 'INVALID_TASK_ARCHIVE_PAGING' })
        return
      }
      const archiveDir = join(stores.config.home, 'observability-tasks-archive')
      const result = await ((await __lazy_0()).readTaskArchiveEntries)(archiveDir, {
        fromMs: fromParsed.ms,
        toMs: toParsed.ms,
        ownerTokenId: rawOwner || null,
        limit,
        offset,
      })
      sendRedactedJson(res, 200, {
        ok: true,
        generatedAt: new Date().toISOString(),
        dir: 'observability-tasks-archive',
        filters: {
          from: fromParsed.ms === null ? null : new Date(fromParsed.ms).toISOString(),
          to: toParsed.ms === null ? null : new Date(toParsed.ms).toISOString(),
          owner: rawOwner || null,
        },
        matched: result.matched,
        filesScanned: result.filesScanned,
        skippedInvalid: result.skippedInvalid,
        entries: result.entries,
        paging: {
          limit,
          offset,
          total: result.total,
          returned: result.entries.length,
          hasMore: offset + result.entries.length < result.total,
          nextOffset: offset + result.entries.length < result.total ? offset + result.entries.length : null,
        },
      })
    } catch (error: any) {
      if (error instanceof ((await __lazy_0()).TaskArchiveIntegrityError)) {
        sendRedactedJson(res, 409, { ok: false, code: error.code, error: error.code, message: error.message, codes: error.codes, issues: error.issues })
        return
      }
      sendRedactedJson(res, 500, { ok: false, error: describeError(error) })
    }
  })

  // R537: restore archived tasks matching time/owner filters into the active store.
  app.post('/api/observability/retention/tasks-archive/restore', requireScope('traces:read'), requireOperatorRole, async (req, res) => {
    try {
      const body = req.body && typeof req.body === 'object' && !Array.isArray(req.body) ? req.body as Record<string, unknown> : {}
      if (body.dryRun !== undefined && typeof body.dryRun !== 'boolean') {
        sendRedactedJson(res, 400, { ok: false, code: 'INVALID_TASK_ARCHIVE_DRY_RUN', error: 'INVALID_TASK_ARCHIVE_DRY_RUN' })
        return
      }
      if (body.refreshUpdatedAt !== undefined && typeof body.refreshUpdatedAt !== 'boolean') {
        sendRedactedJson(res, 400, { ok: false, code: 'INVALID_TASK_ARCHIVE_REFRESH', error: 'INVALID_TASK_ARCHIVE_REFRESH' })
        return
      }
      const fromParsed = parseRetentionTimeValue(body.from)
      const toParsed = parseRetentionTimeValue(body.to)
      const rawOwner = body.owner === undefined || body.owner === null ? '' : typeof body.owner === 'string' ? body.owner.trim() : null
      if (!fromParsed.ok || !toParsed.ok || rawOwner === null || rawOwner.length > 120 || (fromParsed.ms !== null && toParsed.ms !== null && fromParsed.ms > toParsed.ms)) {
        sendRedactedJson(res, 400, { ok: false, code: 'INVALID_TASK_ARCHIVE_RANGE', error: 'INVALID_TASK_ARCHIVE_RANGE' })
        return
      }
      const dryRun = body.dryRun !== false
      const refreshUpdatedAt = body.refreshUpdatedAt === true
      const nowMs = Date.now()
      const archiveDir = join(stores.config.home, 'observability-tasks-archive')
      const result = await ((await __lazy_0()).readTaskArchiveEntries)(archiveDir, {
        fromMs: fromParsed.ms,
        toMs: toParsed.ms,
        ownerTokenId: rawOwner || null,
        limit: 500,
        offset: 0,
      })
      const restored = await stores.observabilityTasks.restoreArchived(result.entries.map((entry: any) => entry.task), {
        dryRun,
        refreshUpdatedAt,
        nowMs,
      })
      sendRedactedJson(res, 200, {
        ok: true,
        refreshUpdatedAt,
        generatedAt: new Date(nowMs).toISOString(),
        filters: {
          from: fromParsed.ms === null ? null : new Date(fromParsed.ms).toISOString(),
          to: toParsed.ms === null ? null : new Date(toParsed.ms).toISOString(),
          owner: rawOwner || null,
        },
        matched: result.matched,
        filesScanned: result.filesScanned,
        skippedArchiveInvalid: result.skippedInvalid,
        ...restored,
      })
    } catch (error: any) {
      if (error instanceof ((await __lazy_0()).TaskArchiveIntegrityError)) {
        sendRedactedJson(res, 409, { ok: false, code: error.code, error: error.code, message: error.message, codes: error.codes, issues: error.issues })
        return
      }
      sendRedactedJson(res, 500, { ok: false, error: describeError(error) })
    }
  })
}
