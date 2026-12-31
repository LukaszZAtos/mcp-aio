/* R569: route group moved out of server.ts; registered during app creation. */
import type { Express } from 'express'
import type { AuthenticatedCaller } from '../../../server.js'
import type { Request, Response, RequestHandler, NextFunction } from 'express'
import { REGRESSION_TRIGGERS as REGRESSION_TRIGGERS } from '../../../agent-env-mcp-server/src/lib/task-trend.js'
import type { TaskQueueInput as TaskQueueInput } from '../../../agent-env-mcp-server/src/store/observability-tasks.js'
import type { SlaMetricsFormat as SlaMetricsFormat } from '../../../agent-env-mcp-server/src/lib/sla-metrics-export.js'

export interface R569Deps {
  app?: Express
  FEEDBACK_MAX_REPORT_BYTES: any
  RECOMMENDATION_CSV_HEADER: any
  RECOMMENDATION_CURSOR_CONTEXT_MESSAGE: any
  RECOMMENDATION_EXPORT_MAX_PAGE_SIZE: any
  TOKEN_BUDGET_DEFAULT_MODE: any
  TOKEN_BUDGET_DEFAULT_WARNING_PCT: any
  TOOL_LEARNING_FEEDBACK_FORMAT: any
  buildFeedbackReadModel: any
  buildOsirisLoopReadModel: any
  buildRecommendationsCsvRows: any
  buildTokenBudgetRows: any
  buildToolObservability: any
  buildToolRecommendations: any
  createHash: any
  describeError: any
  emitTaskOtel: any
  encodeRecommendationCursor: any
  evaluateTaskSlaWatch: any
  exportSlaMetricsAudit: any
  getToolSchemaCatalog: any
  isOsirisLoopEnvelope: any
  listFeedbackReports: any
  listTasksWithTrends: any
  loadSlaMetricsExport: any
  ownerAccessFor: any
  parseAfterMinutes: any
  parseOsirisLoopFeedback: any
  parseRecommendationCursor: any
  parseRecommendationFilterQuery: any
  queueSummaryRows: any
  readRetentionStatus: any
  recommendationFilterContext: any
  recommendationSortKey: any
  renderTaskInvestigationMarkdown: any
  requireOperatorRole: any
  requireScope: any
  sendRedactedJson: any
  slaDelivery: any
  sortTasksByRegression: any
  stores: import('../../../agent-env-mcp-server/src/runtime.js').UnifiedStores
  taskQueueSla: any
  taskRegressionSummary: any
  taskTrendRows: any
  validateFeedbackReport: any
  withTaskAge: any
}

export function register(app: Express, deps: R569Deps): void {
  const {
    FEEDBACK_MAX_REPORT_BYTES,
    RECOMMENDATION_CSV_HEADER,
    RECOMMENDATION_CURSOR_CONTEXT_MESSAGE,
    RECOMMENDATION_EXPORT_MAX_PAGE_SIZE,
    TOKEN_BUDGET_DEFAULT_MODE,
    TOKEN_BUDGET_DEFAULT_WARNING_PCT,
    TOOL_LEARNING_FEEDBACK_FORMAT,
    buildFeedbackReadModel,
    buildOsirisLoopReadModel,
    buildRecommendationsCsvRows,
    buildTokenBudgetRows,
    buildToolObservability,
    buildToolRecommendations,
    createHash,
    describeError,
    emitTaskOtel,
    encodeRecommendationCursor,
    evaluateTaskSlaWatch,
    exportSlaMetricsAudit,
    getToolSchemaCatalog,
    isOsirisLoopEnvelope,
    listFeedbackReports,
    listTasksWithTrends,
    loadSlaMetricsExport,
    ownerAccessFor,
    parseAfterMinutes,
    parseOsirisLoopFeedback,
    parseRecommendationCursor,
    parseRecommendationFilterQuery,
    queueSummaryRows,
    readRetentionStatus,
    recommendationFilterContext,
    recommendationSortKey,
    renderTaskInvestigationMarkdown,
    requireOperatorRole,
    requireScope,
    sendRedactedJson,
    slaDelivery,
    sortTasksByRegression,
    stores,
    taskQueueSla,
    taskRegressionSummary,
    taskTrendRows,
    validateFeedbackReport,
    withTaskAge,
  } = deps

  app.get('/api/observability/tools', requireScope('traces:read'), async (req, res) => {
    try {
      const access = ownerAccessFor(req)
      const events = await stores.traces.read({ limit: 5000, access })
      const afterMinutes = parseAfterMinutes(req.query.afterMinutes)
      const report = buildToolObservability(events, {
        windowMinutes: typeof req.query.windowMinutes === 'string' ? Number(req.query.windowMinutes) : undefined,
        afterMinutes,
        name: typeof req.query.name === 'string' ? req.query.name : null,
        group: typeof req.query.group === 'string' ? req.query.group : null,
        sort: typeof req.query.sort === 'string' ? req.query.sort : null,
        order: typeof req.query.order === 'string' ? req.query.order : null,
        limit: typeof req.query.limit === 'string' ? Number(req.query.limit) : undefined,
        offset: typeof req.query.offset === 'string' ? Number(req.query.offset) : undefined,
      })
      const reports = await stores.observabilityFeedback.list(access)
      const nowMs = Date.parse(report.generatedAt)
      const feedback = buildFeedbackReadModel(reports, events, {
        nowMs,
        windowMinutes: report.window.minutes,
        afterMinutes,
      })
      const { tasks: accessibleTasks, trendByTask } = await listTasksWithTrends(access, nowMs, { events, reports })
      const obsCaller = (req as unknown as Request & { caller?: AuthenticatedCaller }).caller
      const obsAdmin = obsCaller?.role === 'admin' || Boolean(obsCaller?.scopes?.includes('admin'))
      let keyCostLimits: Record<string, unknown>
      if (obsAdmin) {
        const rows = await buildTokenBudgetRows()
        const configured = rows.filter((row: any) => row.configured)
        const items = configured.map((row: any) => {
          const snapshot = row.snapshot as Record<string, unknown> | null
          const state = typeof snapshot?.state === 'string' ? snapshot.state : 'ok'
          return {
            ...row,
            state,
            warning: state === 'warning' || state === 'stop',
            hardCutoff: state === 'stop' && snapshot?.blocked === true,
          }
        })
        const defaultPolicyInfo = await stores.tokens.getDefaultBudgetPolicy().catch(() => null)
        keyCostLimits = {
          restricted: false,
          defaultMode: TOKEN_BUDGET_DEFAULT_MODE,
          defaultWarningPct: TOKEN_BUDGET_DEFAULT_WARNING_PCT,
          defaultPolicy: defaultPolicyInfo?.policy ?? null,
          defaultPolicySource: defaultPolicyInfo?.source ?? 'disabled',
          defaultPolicyEnabled: defaultPolicyInfo?.enabled === true,
          items,
          summary: {
            configured: items.length,
            ok: items.filter((item: any) => item.state === 'ok').length,
            warning: items.filter((item: any) => item.state === 'warning').length,
            stopped: items.filter((item: any) => item.state === 'stop').length,
            hardCutoff: items.filter((item: any) => item.hardCutoff).length,
          },
        }
      } else {
        keyCostLimits = {
          restricted: true,
          defaultMode: TOKEN_BUDGET_DEFAULT_MODE,
          defaultWarningPct: TOKEN_BUDGET_DEFAULT_WARNING_PCT,
          items: [],
          summary: { configured: 0, ok: 0, warning: 0, stopped: 0, hardCutoff: 0 },
        }
      }
      const toolGateStatus = await stores.toolDescriptionGate.status().catch(() => null)
      const toolDescriptionGate = toolGateStatus
        ? {
            metadataHashEnabled: toolGateStatus.metadataHashEnabled,
            metadataMigrations: toolGateStatus.metadataMigrations,
            approvedCount: toolGateStatus.approvedCount,
            pendingCount: toolGateStatus.pending.length,
            metadataScan: toolGateStatus.metadataScan,
          }
        : null
      sendRedactedJson(res, 200, {
        ok: true,
        ...report,
        feedback,
        loops: buildOsirisLoopReadModel(reports, nowMs),
        taskTrends: taskTrendRows(accessibleTasks, trendByTask),
        regressionSummary: taskRegressionSummary(accessibleTasks, nowMs),
        keyCostLimits,
        toolDescriptionGate,
      })
    } catch (error: any) {
      sendRedactedJson(res, 500, { ok: false, error: describeError(error) })
    }
  })

  // R520/R521: data-driven recommendations per tool and per group. Built from
  // the R519 read model, the committed tool schema snapshot and feedback.
  // R533/R534/R535: ranked recommendation export. CSV and NDJSON stream page
  // by page with no fixed row cap; page/pageSize return a bounded slice and
  // pageSize > 100 is assembled from multiple 100-row pages. `after` is a
  // snapshot cursor; CSV/NDJSON accept it too.
  app.get('/api/observability/recommendations/export', requireScope('traces:read'), async (req, res) => {
    try {
      const rawFormat = typeof req.query.format === 'string' ? req.query.format.trim().toLowerCase() : 'json'
      if (rawFormat !== 'csv' && rawFormat !== 'json' && rawFormat !== 'ndjson') {
        sendRedactedJson(res, 400, { ok: false, code: 'INVALID_RECOMMENDATION_EXPORT_FORMAT', error: 'INVALID_RECOMMENDATION_EXPORT_FORMAT' })
        return
      }
      const rawPageBeforeCursor = typeof req.query.page === 'string' ? req.query.page.trim() : ''
      const rawAfterBeforeCursor = typeof req.query.after === 'string' ? req.query.after.trim() : ''
      if (/^[1-9]\d*$/.test(rawPageBeforeCursor) && rawAfterBeforeCursor) {
        sendRedactedJson(res, 400, { ok: false, code: 'INVALID_RECOMMENDATION_PAGING', error: 'INVALID_RECOMMENDATION_PAGING' })
        return
      }
      const rawContextPageSize = typeof req.query.pageSize === 'string' ? req.query.pageSize.trim() : ''
      const contextPageSize = /^[1-9]\d*$/.test(rawContextPageSize) && Number(rawContextPageSize) <= RECOMMENDATION_EXPORT_MAX_PAGE_SIZE
        ? Number(rawContextPageSize)
        : 100
      const filterParams = parseRecommendationFilterQuery(req.query as Record<string, unknown>, { limit: contextPageSize, offset: 0 })
      if (!filterParams.ok) {
        sendRedactedJson(res, 400, {
          ok: false,
          code: filterParams.code,
          error: filterParams.code,
          ...(filterParams.code === 'INVALID_RECOMMENDATION_CURSOR_CONTEXT' ? { message: RECOMMENDATION_CURSOR_CONTEXT_MESSAGE } : {}),
        })
        return
      }
      const rawPage = typeof req.query.page === 'string' ? req.query.page.trim() : ''
      const rawPageSize = typeof req.query.pageSize === 'string' ? req.query.pageSize.trim() : ''
      if (rawPage && !/^[1-9]\d*$/.test(rawPage)) {
        sendRedactedJson(res, 400, { ok: false, code: 'INVALID_RECOMMENDATION_PAGE', error: 'INVALID_RECOMMENDATION_PAGE' })
        return
      }
      if (rawPageSize && !/^[1-9]\d*$/.test(rawPageSize)) {
        sendRedactedJson(res, 400, { ok: false, code: 'INVALID_RECOMMENDATION_PAGE_SIZE', error: 'INVALID_RECOMMENDATION_PAGE_SIZE' })
        return
      }
      if (rawPage && filterParams.after) {
        sendRedactedJson(res, 400, { ok: false, code: 'INVALID_RECOMMENDATION_PAGING', error: 'INVALID_RECOMMENDATION_PAGING' })
        return
      }
      const parsedPageSize = rawPageSize ? Number(rawPageSize) : 100
      if (parsedPageSize < 1 || parsedPageSize > RECOMMENDATION_EXPORT_MAX_PAGE_SIZE) {
        sendRedactedJson(res, 400, { ok: false, code: 'INVALID_RECOMMENDATION_PAGE_SIZE', error: 'INVALID_RECOMMENDATION_PAGE_SIZE' })
        return
      }
      const page = rawPage ? Number(rawPage) : (rawPageSize && !filterParams.after ? 1 : null)
      if (page !== null && (!Number.isSafeInteger(page) || page < 1)) {
        sendRedactedJson(res, 400, { ok: false, code: 'INVALID_RECOMMENDATION_PAGE', error: 'INVALID_RECOMMENDATION_PAGE' })
        return
      }
      const pageSize = parsedPageSize
      const access = ownerAccessFor(req)
      const events = await stores.traces.read({ limit: 5000, access })
      const fixedNowMs = Date.now()
      // R536: follow-up cursor pages keep the original snapshot time (asOf) in every nextCursor.
      const parsedAfterCursor = filterParams.after ? parseRecommendationCursor(filterParams.after) : null
      const snapshotMs = parsedAfterCursor && parsedAfterCursor.ok ? parsedAfterCursor.cursor.asOf : fixedNowMs
      const afterMinutes = parseAfterMinutes(req.query.afterMinutes)
      const reports = await stores.observabilityFeedback.list(access)
      const { tasks: accessibleTasks } = await listTasksWithTrends(access, fixedNowMs, { events, reports })
      const baseOptions: Parameters<typeof buildToolRecommendations>[2] = {
        nowMs: fixedNowMs,
        windowMinutes: typeof req.query.windowMinutes === 'string' ? Number(req.query.windowMinutes) : undefined,
        afterMinutes,
        name: filterParams.name,
        group: filterParams.group,
        kind: filterParams.kind,
        dataOnly: filterParams.dataOnly,
        severity: filterParams.severity,
        expand: filterParams.expand,
        cursorLimit: pageSize,
        cursorOffset: 0,
        allowPageSizeChange: filterParams.allowPageSizeChange,
        reports,
        tasks: accessibleTasks,
        osirisCostPerMillionTokensUsd: stores.config.osirisCostPerMillionTokensUsd,
      }
      const catalog = getToolSchemaCatalog()
      type RecommendationRow = ReturnType<typeof buildToolRecommendations>['recommendations'][number]
      type RecommendationReport = ReturnType<typeof buildToolRecommendations>
      const buildChunk = (after: string | null, offset: number, limit: number): RecommendationReport =>
        buildToolRecommendations(events, catalog, { ...(baseOptions as Record<string, unknown>), after, offset, limit: Math.max(1, Math.min(100, limit)) })

      const collectRange = (start: number, count: number): { rows: RecommendationRow[]; total: number; first: RecommendationReport } => {
        const rows: RecommendationRow[] = []
        let offset = start
        let total = 0
        let first: RecommendationReport | null = null
        while (rows.length < count) {
          const chunk = buildChunk(null, offset, count - rows.length)
          if (!first) {
            first = chunk
            total = chunk.paging.total
          }
          rows.push(...chunk.recommendations)
          if (!chunk.paging.hasMore || chunk.paging.nextOffset === null || chunk.paging.nextOffset <= offset || chunk.recommendations.length === 0) break
          offset = chunk.paging.nextOffset
        }
        return { rows: rows.slice(0, count), total, first: first ?? buildChunk(null, start, 1) }
      }

      const collectAfter = (after: string, count: number): { rows: RecommendationRow[]; total: number; consumed: number; first: RecommendationReport; nextCursor: string | null } => {
        const rows: RecommendationRow[] = []
        let token: string | null = after
        let total = 0
        let consumed = 0
        let first: RecommendationReport | null = null
        let nextCursor: string | null = null
        while (token && rows.length < count) {
          const chunk = buildChunk(token, 0, count - rows.length)
          if (!first) {
            first = chunk
            total = chunk.paging.total
            consumed = chunk.paging.offset
          }
          rows.push(...chunk.recommendations)
          nextCursor = chunk.paging.nextCursor
          if (rows.length >= count || !nextCursor || chunk.recommendations.length === 0 || nextCursor === token) break
          token = nextCursor
        }
        return { rows: rows.slice(0, count), total, consumed, first: first ?? buildChunk(after, 0, 1), nextCursor }
      }

      const collectAll = (after: string | null): { rows: RecommendationRow[]; total: number; consumed: number; first: RecommendationReport } => {
        const rows: RecommendationRow[] = []
        let token: string | null = after
        let total = 0
        let consumed = 0
        let first: RecommendationReport | null = null
        while (true) {
          const chunk = buildChunk(token, 0, 100)
          if (!first) {
            first = chunk
            total = chunk.paging.total
            consumed = chunk.paging.offset
          }
          rows.push(...chunk.recommendations)
          const next = chunk.paging.nextCursor
          if (!next || next === token || chunk.recommendations.length === 0) break
          token = next
        }
        return { rows, total, consumed, first: first ?? buildChunk(after, 0, 100) }
      }

      const bounded = page !== null || Boolean(rawPageSize)
      if (bounded) {
        const wantsCursor = page === null && Boolean(filterParams.after)
        const start = page === null ? 0 : (page - 1) * pageSize
        const slice = wantsCursor && filterParams.after
          ? (() => {
              const result = collectAfter(filterParams.after, pageSize)
              const hasMore = result.consumed + result.rows.length < result.total
              const last = result.rows[result.rows.length - 1]
              return {
                rows: result.rows,
                total: result.total,
                consumed: result.consumed,
                first: result.first,
                hasMore,
                nextCursor: hasMore && last ? (() => { const context = recommendationFilterContext(baseOptions); return encodeRecommendationCursor(snapshotMs, recommendationSortKey(last), context.hash, context.limit, context.offset) })() : null,
              }
            })()
          : (() => {
              const result = collectRange(start, pageSize)
              const hasMore = start + result.rows.length < result.total
              const last = result.rows[result.rows.length - 1]
              return {
                rows: result.rows,
                total: result.total,
                consumed: start,
                first: result.first,
                hasMore,
                nextCursor: hasMore && last ? (() => { const context = recommendationFilterContext(baseOptions); return encodeRecommendationCursor(snapshotMs, recommendationSortKey(last), context.hash, context.limit, context.offset) })() : null,
              }
            })()
        const { first, rows, total, consumed, hasMore, nextCursor } = slice
        res.setHeader('X-Total-Count', String(total))
        res.setHeader('X-Returned-Count', String(rows.length))
        res.setHeader('X-Recommendation-Ranking', 'impact,severity,calls')
        res.setHeader('Cache-Control', 'no-store')
        if (page !== null) {
          res.setHeader('X-Page', String(page))
          res.setHeader('X-Page-Size', String(pageSize))
        }
        if (nextCursor) res.setHeader('X-Next-Cursor', nextCursor)
        if (rawFormat === 'ndjson') {
          res.status(200)
            .setHeader('Content-Type', 'application/x-ndjson; charset=utf-8')
            .setHeader('Content-Disposition', `attachment; filename="${page === null ? 'tool-recommendations-cursor' : `tool-recommendations-p${page}`}.ndjson"`)
          const meta = {
            kind: 'meta', format: 'ndjson', ranking: ['impact', 'severity', 'calls'], filters: first.filters,
            total, returned: rows.length, page, pageSize, after: filterParams.after, nextCursor, generatedAt: first.generatedAt,
          }
          res.write(`${JSON.stringify(meta)}\n`)
          for (const rec of rows) res.write(`${JSON.stringify(rec)}\n`)
          res.end()
          return
        }
        if (rawFormat === 'csv') {
          res.status(200)
            .setHeader('Content-Type', 'text/csv; charset=utf-8')
            .setHeader('Content-Disposition', `attachment; filename="${page === null ? 'tool-recommendations-cursor' : `tool-recommendations-p${page}`}.csv"`)
          res.write(RECOMMENDATION_CSV_HEADER)
          res.write(buildRecommendationsCsvRows(rows))
          res.end()
          return
        }
        sendRedactedJson(res, 200, {
          ok: true,
          ...first,
          recommendations: rows,
          paging: {
            limit: pageSize,
            offset: consumed,
            total,
            returned: rows.length,
            hasMore,
            nextOffset: hasMore ? consumed + rows.length : null,
            nextCursor,
            after: filterParams.after,
          },
          export: { format: 'json', page, pageSize, total, returned: rows.length, after: filterParams.after, nextCursor, ranking: ['impact', 'severity', 'calls'] },
        })
        return
      }

      const first = buildChunk(filterParams.after, 0, 100)
      const total = first.paging.total
      const consumed = first.paging.offset
      const returned = Math.max(0, total - consumed)
      res.setHeader('X-Total-Count', String(total))
      res.setHeader('X-Returned-Count', String(returned))
      res.setHeader('X-Recommendation-Ranking', 'impact,severity,calls')
      res.setHeader('Cache-Control', 'no-store')
      if (rawFormat === 'ndjson') {
        res.status(200)
          .setHeader('Content-Type', 'application/x-ndjson; charset=utf-8')
          .setHeader('Content-Disposition', 'attachment; filename="tool-recommendations.ndjson"')
        const meta = {
          kind: 'meta', format: 'ndjson', ranking: ['impact', 'severity', 'calls'], filters: first.filters,
          total, returned, page: null, pageSize: null, after: filterParams.after, nextCursor: null, generatedAt: first.generatedAt,
        }
        res.write(`${JSON.stringify(meta)}\n`)
        let current = first
        let token: string | null = filterParams.after
        while (true) {
          if (res.destroyed) return
          for (const rec of current.recommendations) res.write(`${JSON.stringify(rec)}\n`)
          const next = current.paging.nextCursor
          if (!next || next === token || current.recommendations.length === 0) break
          token = next
          current = buildChunk(next, 0, 100)
        }
        res.end()
        return
      }
      if (rawFormat === 'csv') {
        res.status(200)
          .setHeader('Content-Type', 'text/csv; charset=utf-8')
          .setHeader('Content-Disposition', 'attachment; filename="tool-recommendations.csv"')
        res.write(RECOMMENDATION_CSV_HEADER)
        let current = first
        let token: string | null = filterParams.after
        while (true) {
          if (res.destroyed) return
          if (current.recommendations.length > 0) res.write(buildRecommendationsCsvRows(current.recommendations))
          const next = current.paging.nextCursor
          if (!next || next === token || current.recommendations.length === 0) break
          token = next
          current = buildChunk(next, 0, 100)
        }
        res.end()
        return
      }
      const all = collectAll(filterParams.after)
      sendRedactedJson(res, 200, {
        ok: true,
        ...all.first,
        recommendations: all.rows,
        paging: {
          limit: Math.max(1, total),
          offset: all.consumed,
          total: all.total,
          returned: all.rows.length,
          hasMore: false,
          nextOffset: null,
          nextCursor: null,
          after: filterParams.after,
        },
        export: { format: 'json', page: null, pageSize: null, total: all.total, returned: all.rows.length, after: filterParams.after, nextCursor: null, ranking: ['impact', 'severity', 'calls'] },
      })
    } catch (error: any) {
      sendRedactedJson(res, 500, { ok: false, error: describeError(error) })
    }
  })

  app.get('/api/observability/recommendations', requireScope('traces:read'), async (req, res) => {
    try {
      const access = ownerAccessFor(req)
      const events = await stores.traces.read({ limit: 5000, access })
      const filterParams = parseRecommendationFilterQuery(req.query as Record<string, unknown>, {
        limit: typeof req.query.limit === 'string' ? Number(req.query.limit) : undefined,
        offset: typeof req.query.offset === 'string' ? Number(req.query.offset) : undefined,
      })
      if (!filterParams.ok) {
        sendRedactedJson(res, 400, {
          ok: false,
          code: filterParams.code,
          error: filterParams.code,
          ...(filterParams.code === 'INVALID_RECOMMENDATION_CURSOR_CONTEXT' ? { message: RECOMMENDATION_CURSOR_CONTEXT_MESSAGE } : {}),
        })
        return
      }
      const reports = await stores.observabilityFeedback.list(access)
      const afterMinutes = parseAfterMinutes(req.query.afterMinutes)
      const nowMs = Date.now()
      const { tasks: accessibleTasks, trendByTask } = await listTasksWithTrends(access, nowMs, { events, reports })
      const report = buildToolRecommendations(events, getToolSchemaCatalog(), {
        nowMs,
        windowMinutes: typeof req.query.windowMinutes === 'string' ? Number(req.query.windowMinutes) : undefined,
        afterMinutes,
        name: filterParams.name,
        group: filterParams.group,
        kind: filterParams.kind,
        dataOnly: filterParams.dataOnly,
        severity: filterParams.severity,
        expand: filterParams.expand,
        after: filterParams.after,
        allowPageSizeChange: filterParams.allowPageSizeChange,
        limit: typeof req.query.limit === 'string' ? Number(req.query.limit) : undefined,
        offset: typeof req.query.offset === 'string' ? Number(req.query.offset) : undefined,
        reports,
        tasks: accessibleTasks,
        osirisCostPerMillionTokensUsd: stores.config.osirisCostPerMillionTokensUsd,
      })
      const feedback = buildFeedbackReadModel(reports, events, {
        nowMs,
        windowMinutes: report.window.minutes,
        afterMinutes,
      })
      sendRedactedJson(res, 200, {
        ok: true,
        ...report,
        feedback,
        taskTrends: taskTrendRows(accessibleTasks, trendByTask),
        regressionSummary: taskRegressionSummary(accessibleTasks, nowMs),
      })
    } catch (error: any) {
      sendRedactedJson(res, 500, { ok: false, error: describeError(error) })
    }
  })

  // R520/R521: owner-scoped feedback summary, aggregated insights and the list
  // of saved reports with source, windowMinutes, result, tool, limit and offset.
  app.get('/api/observability/feedback', requireScope('traces:read'), async (req, res) => {
    try {
      const access = ownerAccessFor(req)
      const resultRaw = typeof req.query.result === 'string' ? req.query.result.trim().toLowerCase() : ''
      if (resultRaw && resultRaw !== 'ok' && resultRaw !== 'error') {
        sendRedactedJson(res, 400, { ok: false, code: 'FEEDBACK_FILTER_INVALID', error: 'FEEDBACK_FILTER_INVALID' })
        return
      }
      const nowMs = Date.now()
      const sourceRaw = typeof req.query.source === 'string' ? req.query.source.trim() : ''
      let windowMinutes: number | null = null
      if (typeof req.query.windowMinutes === 'string' && req.query.windowMinutes.trim() !== '') {
        const parsed = Number(req.query.windowMinutes)
        if (Number.isFinite(parsed)) windowMinutes = Math.max(1, Math.min(1440, Math.round(parsed)))
      }
      const allReports = await stores.observabilityFeedback.list(access)
      const scopedReports = sourceRaw
        ? allReports.filter((report: any) => report.source.toLowerCase() === sourceRaw.toLowerCase())
        : allReports
      const events = await stores.traces.read({ limit: 5000, access })
      const afterMinutes = parseAfterMinutes(req.query.afterMinutes)
      const feedback = buildFeedbackReadModel(scopedReports, events, { nowMs, windowMinutes, afterMinutes })
      const list = listFeedbackReports(allReports, {
        nowMs,
        source: sourceRaw || null,
        windowMinutes,
        result: resultRaw || null,
        tool: typeof req.query.tool === 'string' ? req.query.tool : null,
        limit: typeof req.query.limit === 'string' ? Number(req.query.limit) : undefined,
        offset: typeof req.query.offset === 'string' ? Number(req.query.offset) : undefined,
      })
      sendRedactedJson(res, 200, {
        ok: true,
        ...feedback,
        loops: buildOsirisLoopReadModel(scopedReports, nowMs),
        filters: list.filters,
        paging: list.paging,
        reports: list.reports,
      })
    } catch (error: any) {
      sendRedactedJson(res, 500, { ok: false, error: describeError(error) })
    }
  })

  // R520: accept an external observability report (for example from osiris).
  // Same scope and ownership as /api/traces; bounded size and strict validation.
  app.post('/api/observability/feedback', requireScope('traces:read'), async (req, res) => {
    try {
      const declared = Number.parseInt(String(req.headers['content-length'] ?? ''), 10)
      if (Number.isFinite(declared) && declared > FEEDBACK_MAX_REPORT_BYTES) {
        sendRedactedJson(res, 413, {
          ok: false,
          code: 'FEEDBACK_TOO_LARGE',
          error: `Report is ${declared} bytes; limit is ${FEEDBACK_MAX_REPORT_BYTES}.`,
          limitBytes: FEEDBACK_MAX_REPORT_BYTES,
        })
        return
      }
      if (isOsirisLoopEnvelope(req.body)) {
        const loopResult = parseOsirisLoopFeedback(req.body, Date.now())
        if (loopResult.kind === 'error') {
          sendRedactedJson(res, loopResult.status, { ok: false, code: loopResult.code, error: loopResult.message })
          return
        }
        if (!loopResult.accepted) {
          sendRedactedJson(res, 200, loopResult.ack)
          return
        }
        const loopAccess = ownerAccessFor(req)
        const loopOwnerTokenId = loopAccess.operator ? null : (loopAccess.ownerId ?? null)
        await stores.observabilityFeedback.submit(loopResult.report, loopOwnerTokenId, loopResult.nowMs)
        sendRedactedJson(res, 200, loopResult.ack)
        return
      }
      const validation = validateFeedbackReport(req.body)
      if (!validation.ok) {
        sendRedactedJson(res, validation.status, { ok: false, code: validation.code, error: validation.message })
        return
      }
      const access = ownerAccessFor(req)
      const ownerTokenId = access.operator ? null : (access.ownerId ?? null)
      const saved = await stores.observabilityFeedback.submit(validation.report, ownerTokenId)
      const reports = await stores.observabilityFeedback.list(access)
      const events = await stores.traces.read({ limit: 5000, access })
      const feedback = buildFeedbackReadModel(reports, events, { nowMs: Date.now(), windowMinutes: 60 })
      sendRedactedJson(res, 201, {
        ok: true,
        format: TOOL_LEARNING_FEEDBACK_FORMAT,
        accepted: true,
        report: { id: saved.id, source: saved.source, receivedAt: saved.receivedAt, calls: saved.calls.length },
        feedback,
      })
    } catch (error: any) {
      sendRedactedJson(res, 500, { ok: false, error: describeError(error) })
    }
  })

  // R522: recommendation tasks with implementation evidence. Accepting a
  // recommendation creates an owner-scoped task. Resolving it requires a
  // non-empty commit, SHA or description. A token only sees its own tasks;
  // an operator sees every task.
  app.get('/api/observability/tasks', requireScope('traces:read'), async (req, res) => {
    try {
      const access = ownerAccessFor(req)
      const nowMs = Date.now()
      const rawStatus = typeof req.query.status === 'string' ? req.query.status.trim().toLowerCase() : ''
      const statusFilter = ['open', 'accepted', 'resolved', 'verified', 'dismissed'].includes(rawStatus) ? rawStatus : null
      const rawRegressed = typeof req.query.regressed === 'string' ? req.query.regressed.trim().toLowerCase() : ''
      let regressedFilter: boolean | null = null
      if (rawRegressed === '1' || rawRegressed === 'true') regressedFilter = true
      else if (rawRegressed === '0' || rawRegressed === 'false') regressedFilter = false
      const rawVerified = typeof req.query.verified === 'string' ? req.query.verified.trim().toLowerCase() : ''
      const rawTrigger = typeof req.query.trigger === 'string' ? req.query.trigger.trim().toLowerCase() : ''
      const triggerFilter = rawTrigger && (REGRESSION_TRIGGERS as readonly string[]).includes(rawTrigger) ? rawTrigger : null
      let verifiedFilter: boolean | null = null
      if (rawVerified === '1' || rawVerified === 'true') verifiedFilter = true
      else if (rawVerified === '0' || rawVerified === 'false') verifiedFilter = false
      if ((rawStatus && !statusFilter) || (rawRegressed && regressedFilter === null) || (rawVerified && verifiedFilter === null) || (rawTrigger && !triggerFilter)) {
        sendRedactedJson(res, 400, { ok: false, code: 'TASK_FILTER_INVALID', error: 'TASK_FILTER_INVALID' })
        return
      }
      const { tasks: allTasks, trendByTask } = await listTasksWithTrends(access, nowMs)
      const filtered = allTasks.filter((task: any) => {
        if (statusFilter && task.status !== statusFilter) return false
        if (regressedFilter !== null && task.regressed !== regressedFilter) return false
        if (verifiedFilter !== null && task.verified !== verifiedFilter) return false
        if (triggerFilter && (!task.regressed || (task.lastRegression?.trigger ?? '') !== triggerFilter)) return false
        return true
      })
      const rawLimit = typeof req.query.limit === 'string' ? req.query.limit.trim() : '25'
      const rawOffset = typeof req.query.offset === 'string' ? req.query.offset.trim() : '0'
      if (!/^\d+$/.test(rawLimit) || !/^\d+$/.test(rawOffset)) {
        sendRedactedJson(res, 400, { ok: false, code: 'TASK_PAGING_INVALID', error: 'TASK_PAGING_INVALID' })
        return
      }
      const limit = Math.max(1, Math.min(100, Number.parseInt(rawLimit, 10)))
      const offset = Math.max(0, Number.parseInt(rawOffset, 10))
      const regressionOrder = regressedFilter === true || statusFilter === 'open'
      const ordered = regressionOrder ? sortTasksByRegression(filtered) : filtered
      const paged = ordered.slice(offset, offset + limit)
      const nextOffset = offset + paged.length < ordered.length ? offset + paged.length : null
      const byStatus = Object.fromEntries(['open', 'accepted', 'resolved', 'verified', 'dismissed'].map((status) => [status, 0])) as Record<string, number>
      for (const task of allTasks) byStatus[task.status] = (byStatus[task.status] ?? 0) + 1
      sendRedactedJson(res, 200, {
        ok: true,
        generatedAt: new Date(nowMs).toISOString(),
        filters: { status: statusFilter, regressed: regressedFilter, verified: verifiedFilter, trigger: triggerFilter },
        sort: regressionOrder ? 'worst_regression' : 'newest',
        paging: {
          limit,
          offset,
          total: filtered.length,
          returned: paged.length,
          hasMore: nextOffset !== null,
          nextOffset,
        },
        summary: {
          total: allTasks.length,
          ...byStatus,
          regressed: allTasks.filter((task: any) => task.regressed).length,
          verifiedTasks: allTasks.filter((task: any) => task.verified).length,
        },
        regressionSummary: taskRegressionSummary(allTasks, nowMs),
        queue: queueSummaryRows(allTasks, nowMs),
        tasks: paged.map((task: any) => ({
          ...withTaskAge(task, nowMs),
          sla: taskQueueSla(task, nowMs, 60),
          trend: trendByTask.get(task.id) ?? null,
        })),
      })
    } catch (error: any) {
      sendRedactedJson(res, 500, { ok: false, error: describeError(error) })
    }
  })

  // R523: link target for an automatic regression measurement. It returns the
  // task, its full post-evidence trend and the requested window measurement.
  app.get('/api/observability/tasks/:id/trend', requireScope('traces:read'), async (req, res) => {
    try {
      const access = ownerAccessFor(req)
      const nowMs = Date.now()
      const id = String(req.params.id ?? '')
      const { tasks, trendByTask } = await listTasksWithTrends(access, nowMs)
      const task = tasks.find((entry: any) => entry.id === id)
      if (!task) {
        sendRedactedJson(res, 404, { ok: false, code: 'TASK_NOT_FOUND', error: 'TASK_NOT_FOUND' })
        return
      }
      const trend = trendByTask.get(task.id) ?? null
      const requestedMeasurement = typeof req.query.measurement === 'string' ? req.query.measurement : null
      const windows = trend?.windows ?? []
      const measurementWindow = requestedMeasurement
        ? (windows.find((window: any) => window.measurementId === requestedMeasurement) ?? null)
        : (trend?.regressionWindow ?? windows.find((window: any) => window.measurementId === trend?.latestMeasurementId) ?? null)
      sendRedactedJson(res, 200, {
        ok: true,
        taskId: task.id,
        measurementId: measurementWindow?.measurementId ?? requestedMeasurement,
        measurement: measurementWindow,
        trend,
        task: { ...withTaskAge(task, nowMs), sla: taskQueueSla(task, nowMs, 60), trend },
      })
    } catch (error: any) {
      sendRedactedJson(res, 500, { ok: false, error: describeError(error) })
    }
  })

  // R526: one-link investigation bundle with task, measurements, windows,
  // history, proof links and export hashes (JSON or Markdown).
  app.get('/api/observability/tasks/:id/report', requireScope('traces:read'), async (req, res) => {
    try {
      const formatRaw = typeof req.query.format === 'string' ? req.query.format.trim().toLowerCase() : 'json'
      if (formatRaw !== 'json' && formatRaw !== 'md' && formatRaw !== 'markdown') {
        sendRedactedJson(res, 400, { ok: false, code: 'INVALID_REPORT_FORMAT', error: 'INVALID_REPORT_FORMAT' })
        return
      }
      const access = ownerAccessFor(req)
      const nowMs = Date.now()
      const id = String(req.params.id ?? '')
      const { tasks, trendByTask } = await listTasksWithTrends(access, nowMs)
      const task = tasks.find((entry: any) => entry.id === id)
      if (!task) {
        sendRedactedJson(res, 404, { ok: false, code: 'TASK_NOT_FOUND', error: 'TASK_NOT_FOUND' })
        return
      }
      const trend = trendByTask.get(task.id) ?? null
      const windows = trend?.windows ?? []
      const proofLinks: Array<{ label: string; href: string }> = [
        { label: 'Investigation report (JSON)', href: `/api/observability/tasks/${encodeURIComponent(task.id)}/report?format=json` },
        { label: 'Investigation report (Markdown)', href: `/api/observability/tasks/${encodeURIComponent(task.id)}/report?format=md` },
      ]
      for (const window of windows) {
        proofLinks.push({
          label: `Trend measurement ${window.label}`,
          href: `/api/observability/tasks/${encodeURIComponent(task.id)}/trend?measurement=${encodeURIComponent(window.measurementId)}`,
        })
      }
      if (task.lastRegression) proofLinks.push({ label: `Regression ${task.lastRegression.windowLabel ?? ''}`.trim(), href: task.lastRegression.link })
      if (task.lastVerification) proofLinks.push({ label: `Verification ${task.lastVerification.windowLabel}`, href: task.lastVerification.link })
      proofLinks.push({ label: 'Observability export', href: '/api/observability/export?format=json&tasks=1' })
      const base: Record<string, any> = {
        format: 'mcp-aio-task-investigation-v1',
        generatedAt: new Date(nowMs).toISOString(),
        task: { ...withTaskAge(task, nowMs), sla: taskQueueSla(task, nowMs, 60) },
        measurements: windows,
        windows,
        trend,
        history: task.history,
        regressions: task.regressions,
        proofLinks,
        surfacePin: task.acceptedSurfacePin,
        exportHashes: { algorithm: 'sha256' },
      }
      const jsonDigest = createHash('sha256').update(JSON.stringify(base)).digest('hex')
      const preHashReport = { ...base, exportHashes: { algorithm: 'sha256', json: jsonDigest } }
      const markdownDigest = createHash('sha256').update(renderTaskInvestigationMarkdown(preHashReport)).digest('hex')
      const report = {
        ...base,
        exportHashes: { algorithm: 'sha256', json: jsonDigest, markdown: markdownDigest },
      }
      if (formatRaw === 'md' || formatRaw === 'markdown') {
        const markdown = renderTaskInvestigationMarkdown(report)
        res.setHeader('Content-Type', 'text/markdown; charset=utf-8')
        res.setHeader('Content-Disposition', `inline; filename="task-${task.id}-report.md"`)
        res.send(markdown)
        return
      }
      sendRedactedJson(res, 200, { ok: true, ...report })
    } catch (error: any) {
      sendRedactedJson(res, 500, { ok: false, error: describeError(error) })
    }
  })

  // R526: queue controls for open regressions: assignee, acknowledge and snooze.
  app.post('/api/observability/tasks/:id/queue', requireScope('traces:read'), async (req, res) => {
    try {
      const body = req.body && typeof req.body === 'object' && !Array.isArray(req.body) ? (req.body as Record<string, unknown>) : {}
      const input: TaskQueueInput = {}
      if ('assignee' in body) {
        if (body.assignee !== null && typeof body.assignee !== 'string') {
          sendRedactedJson(res, 400, { ok: false, code: 'TASK_QUEUE_INVALID', error: 'TASK_QUEUE_INVALID' })
          return
        }
        input.assignee = body.assignee as string | null
      }
      for (const field of ['team', 'onCall'] as const) {
        if (!(field in body)) continue
        const value = body[field]
        if (value !== null && typeof value !== 'string') {
          sendRedactedJson(res, 400, { ok: false, code: 'TASK_QUEUE_INVALID', error: 'TASK_QUEUE_INVALID' })
          return
        }
        input[field] = value as string | null
      }
      if ('acknowledge' in body) {
        if (typeof body.acknowledge !== 'boolean') {
          sendRedactedJson(res, 400, { ok: false, code: 'TASK_QUEUE_INVALID', error: 'TASK_QUEUE_INVALID' })
          return
        }
        input.acknowledge = body.acknowledge
      }
      if ('snoozeMinutes' in body) {
        const value = body.snoozeMinutes
        if (value !== null && (typeof value !== 'number' || !Number.isFinite(value) || value < 0 || value > 10080)) {
          sendRedactedJson(res, 400, { ok: false, code: 'TASK_QUEUE_INVALID', error: 'TASK_QUEUE_INVALID' })
          return
        }
        input.snoozeMinutes = value as number | null
      }
      if (Object.keys(input).length === 0) {
        sendRedactedJson(res, 400, { ok: false, code: 'TASK_QUEUE_INVALID', error: 'TASK_QUEUE_INVALID' })
        return
      }
      const access = ownerAccessFor(req)
      const nowMs = Date.now()
      const result = await stores.observabilityTasks.queueUpdate(String(req.params.id ?? ''), access, input, nowMs)
      if (!result.ok) {
        const status = result.code === 'TASK_NOT_FOUND' ? 404 : 409
        sendRedactedJson(res, status, { ok: false, code: result.code, error: result.code })
        return
      }
      emitTaskOtel({
        name: 'mcp.observability.task',
        action: result.task.history[result.task.history.length - 1]?.action ?? 'queue',
        status: result.task.status,
        atMs: nowMs,
      }, result.task)
      sendRedactedJson(res, 200, {
        ok: true,
        task: { ...withTaskAge(result.task, nowMs), sla: taskQueueSla(result.task, nowMs, 60) },
        queue: queueSummaryRows(await stores.observabilityTasks.list(access), nowMs),
      })
    } catch (error: any) {
      sendRedactedJson(res, 500, { ok: false, error: describeError(error) })
    }
  })

  // R527/R528: manual trigger for the SLA watch (same code as the automatic timer).
  // The watch mutates every owner's task and emits system events, so it is operator-only.
  app.post('/api/observability/sla/evaluate', requireScope('traces:read'), requireOperatorRole, async (_req, res) => {
    try {
      const result = await evaluateTaskSlaWatch(Date.now())
      if (result.busy === true) {
        sendRedactedJson(res, 409, result)
        return
      }
      sendRedactedJson(res, 200, result)
    } catch (error: any) {
      sendRedactedJson(res, 500, { ok: false, error: describeError(error) })
    }
  })

  // R530: SLA delivery queue preview and manual retry (operator only). The
  // preview never exposes channel URLs or payload bodies, only hashes and
  // redacted error text.
  app.get('/api/observability/sla/queue', requireScope('traces:read'), requireOperatorRole, async (req, res) => {
    try {
      const rawLimit = typeof req.query.limit === 'string' ? req.query.limit.trim() : '50'
      if (!/^\d+$/.test(rawLimit)) {
        sendRedactedJson(res, 400, { ok: false, code: 'INVALID_QUEUE_LIMIT', error: 'INVALID_QUEUE_LIMIT' })
        return
      }
      const limit = Math.max(1, Math.min(200, Number.parseInt(rawLimit, 10)))
      const status = await slaDelivery.queueStatus(limit)
      sendRedactedJson(res, 200, {
        ok: true,
        generatedAt: status.generatedAt,
        counts: status.counts,
        limits: status.limits,
        metrics: status.metrics,
        deadLetterAging: status.deadLetterAging,
        history: status.history,
        paging: { limit, queued: status.queued.length, deadLetters: status.deadLetters.length },
        queued: status.queued.slice(0, limit),
        deadLetters: status.deadLetters.slice(0, limit),
      })
    } catch (error: any) {
      sendRedactedJson(res, 500, { ok: false, error: describeError(error) })
    }
  })

  // R532: SLA queue metrics in Prometheus text or JSON form (operator only).
  app.get('/api/observability/sla/queue/metrics', requireScope('traces:read'), requireOperatorRole, async (req, res) => {
    try {
      const rawFormat = typeof req.query.format === 'string' ? req.query.format.trim().toLowerCase() : 'json'
      const format: SlaMetricsFormat | null =
        rawFormat === 'json' ? 'json'
          : rawFormat === 'prometheus' || rawFormat === 'prom' ? 'prometheus'
            : null
      if (!format) {
        sendRedactedJson(res, 400, { ok: false, code: 'INVALID_SLA_METRICS_FORMAT', error: 'INVALID_SLA_METRICS_FORMAT' })
        return
      }
      const status = await slaDelivery.queueStatus(20)
      const { renderSlaMetricsContent } = await loadSlaMetricsExport()
      const rendered = renderSlaMetricsContent(status, format)
      res.status(200)
        .setHeader('Content-Type', rendered.contentType)
        .setHeader('Cache-Control', 'no-store')
        .send(rendered.content)
    } catch (error: any) {
      sendRedactedJson(res, 500, { ok: false, error: describeError(error) })
    }
  })

  // R532: write a signed metrics export file and append it to the audit chain.
  app.post('/api/observability/sla/queue/metrics/export', requireScope('traces:read'), requireOperatorRole, async (req, res) => {
    try {
      const body = req.body && typeof req.body === 'object' ? req.body as Record<string, unknown> : {}
      const rawFormat = typeof body.format === 'string' ? body.format.trim().toLowerCase() : 'json'
      const format: SlaMetricsFormat | null =
        rawFormat === 'json' ? 'json'
          : rawFormat === 'prometheus' || rawFormat === 'prom' ? 'prometheus'
            : null
      if (!format) {
        sendRedactedJson(res, 400, { ok: false, code: 'INVALID_SLA_METRICS_FORMAT', error: 'INVALID_SLA_METRICS_FORMAT' })
        return
      }
      const result = await exportSlaMetricsAudit(format)
      sendRedactedJson(res, 201, { ok: true, export: result.entry, file: result.file })
    } catch (error: any) {
      sendRedactedJson(res, 500, { ok: false, error: describeError(error) })
    }
  })

  // R535: retention status for long-running operator state files.
  app.get('/api/observability/retention', requireScope('traces:read'), requireOperatorRole, async (req, res) => {
    try {
      const status = await readRetentionStatus()
      sendRedactedJson(res, 200, { ok: true, ...status })
    } catch (error: any) {
      sendRedactedJson(res, 500, { ok: false, error: describeError(error) })
    }
  })
}
