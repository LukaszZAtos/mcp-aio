/* R569: route group moved out of server.ts; registered during app creation. */
import type { Express } from 'express'
import type { AuthenticatedCaller } from '../../../server.js'
import type { Request, Response, RequestHandler, NextFunction } from 'express'

export interface R569Deps {
  app?: Express
  buildRetentionAuditXlsx: any
  configAuditSigningMetadata: any
  createHash: any
  createHmac: any
  describeError: any
  envLogOnlyUntilValue: any
  headerClientRowsInRange: any
  headerCompatibilitySnapshot: any
  headerMethodRowsInRange: any
  headerToolRowsInRange: any
  reconcileGateExpiry: any
  reconcileOldKeyExpiry: any
  recordConfigAudit: any
  redactText: any
  requireAdminScope: any
  requireOperatorRole: any
  requireScope: any
  resolveConfigAuditKeyring: any
  resolveHeaderMismatchRuntime: any
  sendRedactedJson: any
  signConfigAuditBody: any
  stores: import('../../../agent-env-mcp-server/src/runtime.js').UnifiedStores
  z: typeof import('zod').z
}

export function register(app: Express, deps: R569Deps): void {
  const {
    buildRetentionAuditXlsx,
    configAuditSigningMetadata,
    createHash,
    createHmac,
    describeError,
    envLogOnlyUntilValue,
    headerClientRowsInRange,
    headerCompatibilitySnapshot,
    headerMethodRowsInRange,
    headerToolRowsInRange,
    reconcileGateExpiry,
    reconcileOldKeyExpiry,
    recordConfigAudit,
    redactText,
    requireAdminScope,
    requireOperatorRole,
    requireScope,
    resolveConfigAuditKeyring,
    resolveHeaderMismatchRuntime,
    sendRedactedJson,
    signConfigAuditBody,
    stores,
    z,
  } = deps

  app.get('/api/config-audit', requireScope('traces:read'), requireAdminScope, async (req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    await reconcileGateExpiry().catch(() => undefined)
    try {
      const rawLimit = typeof req.query.limit === 'string' ? Number.parseInt(req.query.limit, 10) : 200
      const category = typeof req.query.category === 'string' && req.query.category.trim()
        ? req.query.category.trim() as 'key' | 'policy' | 'flag' | 'limit' | 'trusted_description' | 'other'
        : null
      const parseBound = (raw: unknown): number | null | 'invalid' => {
        if (typeof raw !== 'string' || !raw.trim()) return null
        const trimmed = raw.trim()
        const numeric = /^\d+$/.test(trimmed) ? Number(trimmed) : Number.NaN
        if (Number.isFinite(numeric)) return numeric
        const parsed = Date.parse(trimmed)
        return Number.isFinite(parsed) ? parsed : 'invalid'
      }
      const fromBound = parseBound(req.query.from ?? req.query.since)
      const toBound = parseBound(req.query.to ?? req.query.until)
      if (fromBound === 'invalid' || toBound === 'invalid') {
        sendRedactedJson(res, 400, { ok: false, error: 'invalid-config-audit-time-filter' })
        return
      }
      const actionFilter = typeof req.query.action === 'string' && req.query.action.trim() ? req.query.action.trim() : null
      const filters = {
        category,
        target: typeof req.query.target === 'string' ? req.query.target : null,
        actor: typeof req.query.actor === 'string' ? req.query.actor : null,
        action: actionFilter,
        from: fromBound,
        to: toBound,
      }
      const formatRaw = typeof req.query.format === 'string' ? req.query.format.trim().toLowerCase() : 'json'
      if (formatRaw === 'jsonl' || formatRaw === 'ndjson' || formatRaw === 'csv' || formatRaw === 'xlsx') {
        await reconcileOldKeyExpiry()
        const isCsv = formatRaw === 'csv'
        const isXlsx = formatRaw === 'xlsx'
        const exportLimit = Number.isFinite(rawLimit) ? Math.max(rawLimit, 1) : 100_000
        const csvCell = (value: unknown): string => {
          let normalized = value === null || value === undefined ? '' : typeof value === 'string' ? value : JSON.stringify(value)
          if (typeof normalized !== 'string') normalized = 'null'
          if (/^[=+\-@\t\r]/.test(normalized)) normalized = `'${normalized}`
          return /[",\r\n]/.test(normalized) ? `"${normalized.replace(/"/g, '""')}"` : normalized
        }
        if (isXlsx) {
          const rows: unknown[][] = [
            ['id', 'at', 'actor', 'actorRole', 'category', 'action', 'target', 'before', 'after', 'note'],
          ]
          for await (const entry of stores.configAudit.streamEntries({ limit: exportLimit, ...filters })) {
            rows.push([
              entry.id,
              entry.at,
              entry.actor,
              entry.actorRole ?? '',
              entry.category,
              entry.action,
              redactText(entry.target),
              redactText(JSON.stringify(entry.before ?? null)),
              redactText(JSON.stringify(entry.after ?? null)),
              redactText(entry.note ?? ''),
            ])
          }
          const buffer = buildRetentionAuditXlsx([{ name: 'config-audit', rows }])
          const sig = signConfigAuditBody(buffer, Date.now(), stores.configAuditKeyring.snapshot())
          res.locals.dashboardTiming?.()
          res
            .status(200)
            .setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')
            .setHeader('Content-Disposition', `attachment; filename="config-audit-${new Date().toISOString().slice(0, 10)}.xlsx"`)
            .setHeader('X-Config-Audit-Signature', sig.signature)
            .setHeader('X-Config-Audit-Signature-Algorithm', sig.algorithm)
            .setHeader('X-Config-Audit-Signature-Key-Id', sig.keyId)
            .setHeader('Cache-Control', 'no-store')
            .send(buffer)
          return
        }
        const exportChunks = async function* (): AsyncGenerator<string> {
          if (isCsv) {
            yield 'id,at,actor,actorRole,category,action,target,before,after,note\n'
            for await (const entry of stores.configAudit.streamEntries({ limit: exportLimit, ...filters })) {
              const line = [
                entry.id,
                entry.at,
                entry.actor,
                entry.actorRole ?? '',
                entry.category,
                entry.action,
                entry.target,
                JSON.stringify(entry.before ?? null),
                JSON.stringify(entry.after ?? null),
                entry.note ?? '',
              ].map(csvCell).join(',')
              yield redactText(`${line}\n`)
            }
            return
          }
          for await (const entry of stores.configAudit.streamEntries({ limit: exportLimit, ...filters })) {
            yield redactText(`${JSON.stringify(entry)}\n`)
          }
        }
        const keyring = resolveConfigAuditKeyring(Date.now(), stores.configAuditKeyring.snapshot())
        let signature = 'unsigned'
        if (keyring.active) {
          const hmac = createHmac('sha256', keyring.active.secret)
          for await (const chunk of exportChunks()) hmac.update(chunk, 'utf8')
          signature = `hmac-sha256=${hmac.digest('hex')}`
        }
        res.locals.dashboardTiming?.()
        res
          .status(200)
          .setHeader('Content-Type', isCsv ? 'text/csv; charset=utf-8' : 'application/x-ndjson; charset=utf-8')
          .setHeader(
            'Content-Disposition',
            `attachment; filename="config-audit-${new Date().toISOString().slice(0, 10)}.${isCsv ? 'csv' : 'jsonl'}"`,
          )
          .setHeader('X-Config-Audit-Signature', signature)
          .setHeader('X-Config-Audit-Signature-Algorithm', keyring.active ? 'HMAC-SHA256' : 'none')
          .setHeader('X-Config-Audit-Signature-Key-Id', keyring.active?.id ?? 'none')
          .setHeader('Cache-Control', 'no-store')
        for await (const chunk of exportChunks()) {
          if (res.writableEnded) break
          res.write(chunk)
        }
        res.end()
        return
      }
      const entries = await stores.configAudit.list({
        limit: Number.isFinite(rawLimit) ? rawLimit : 200,
        ...filters,
      })
      const stats = await stores.configAudit.stats()
      sendRedactedJson(res, 200, {
        ok: true,
        entries,
        count: stats.count,
        oldest: stats.oldest,
        newest: stats.newest,
        retentionTtlMs: stats.ttlMs,
        prunedAtStartup: stores.configAudit.lastPrunedCount(),
        stats,
        categories: ['key', 'policy', 'flag', 'limit', 'trusted_description', 'other'],
      })
    } catch (error: any) {
      sendRedactedJson(res, 500, { ok: false, error: describeError(error) })
    }
  })

  app.post('/api/config-audit/prune', requireScope('admin'), requireOperatorRole, async (req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    const schema = z.object({ confirm: z.literal(true) })
    const parsed = schema.safeParse(req.body ?? {})
    if (!parsed.success) {
      sendRedactedJson(res, 400, { ok: false, error: 'confirmation-required' })
      return
    }
    try {
      const beforeStats = await stores.configAudit.stats()
      const result = await stores.configAudit.pruneNow()
      await recordConfigAudit(req, {
        category: 'other',
        action: 'prune',
        target: 'config-audit',
        before: { count: beforeStats.count, expiredCount: beforeStats.expiredCount },
        after: { removed: result.removed, remaining: result.remaining, ttlMs: result.ttlMs },
      })
      const stats = await stores.configAudit.stats()
      sendRedactedJson(res, 200, { ok: true, ...result, stats })
    } catch (error: any) {
      sendRedactedJson(res, 500, { ok: false, error: describeError(error) })
    }
  })

  app.get('/api/mcp/headers/config', requireScope('traces:read'), requireAdminScope, async (_req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    const runtime = await resolveHeaderMismatchRuntime(Date.now())
    if (runtime.invalidEnvUntil) {
      sendRedactedJson(res, 400, {
        ok: false,
        error: 'invalid-log-only-until',
        message: 'AGENT_ENV_MCP_HEADER_MISMATCH_LOG_ONLY_UNTIL must be a valid ISO timestamp.',
      })
      return
    }
    const state = stores.runtimeSettings.getState()
    sendRedactedJson(res, 200, {
      ok: true,
      mode: state.mcpHeaderMismatchMode,
      effectiveMode: runtime.mode,
      envOverride: runtime.envOverride,
      logOnlyUntil: runtime.logOnlyUntil,
      logOnlyWindowActive: runtime.mode === 'log-only' && Boolean(runtime.logOnlyUntil),
      alertThresholdPct: state.mcpHeaderMismatchAlertThresholdPct,
      newClientDiscrepancyThreshold: state.mcpNewClientDiscrepancyThreshold,
      methodAlertThresholds: state.mcpHeaderMethodMismatchThresholds,
      methodMaxMismatchThresholds: state.mcpHeaderMethodMaxMismatchThresholds,
      allowedModes: ['error', 'log-only'],
      updatedAt: state.updatedAt,
      updatedBy: state.updatedBy,
    })
  })

  app.get('/api/mcp/headers/metrics', requireScope('traces:read'), requireAdminScope, async (req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    const runtime = await resolveHeaderMismatchRuntime(Date.now())
    const state = stores.runtimeSettings.getState()
    const formatParam = typeof req.query.format === 'string' ? req.query.format.trim().toLowerCase() : 'json'
    const modeParam = typeof req.query.mode === 'string' ? req.query.mode.trim().toLowerCase() : ''
    const rawTrendMinutes = typeof req.query.trendMinutes === 'string' ? req.query.trendMinutes.trim() : ''
    const trendFormatParam = typeof req.query.trendFormat === 'string' && req.query.trendFormat.trim()
      ? req.query.trendFormat.trim().toLowerCase()
      : 'column'
    if (trendFormatParam !== 'column' && trendFormatParam !== 'rows') {
      sendRedactedJson(res, 400, {
        ok: false,
        error: 'invalid-header-trend-format',
        message: 'trendFormat must be "column" or "rows".',
      })
      return
    }
    let trendMinutes = 60
    if (rawTrendMinutes) {
      const parsed = /^\d+$/.test(rawTrendMinutes) ? Number(rawTrendMinutes) : Number.NaN
      if (!Number.isFinite(parsed) || parsed < 1 || parsed > 1440) {
        sendRedactedJson(res, 400, {
          ok: false,
          error: 'invalid-header-trend-minutes',
          message: 'trendMinutes must be an integer between 1 and 1440.',
        })
        return
      }
      trendMinutes = parsed
    }
    const parseHeaderTimeBound = (raw: unknown): number | null | 'invalid' => {
      if (typeof raw !== 'string' || !raw.trim()) return null
      const trimmed = raw.trim()
      const numeric = /^\d+$/.test(trimmed) ? Number(trimmed) : Number.NaN
      if (Number.isFinite(numeric)) return numeric
      const parsed = Date.parse(trimmed)
      return Number.isFinite(parsed) ? parsed : 'invalid'
    }
    const headerFromBound = parseHeaderTimeBound(req.query.from ?? req.query.since)
    const headerToBound = parseHeaderTimeBound(req.query.to ?? req.query.until)
    if (
      (modeParam === 'methods' || modeParam === 'compliance' || (formatParam === 'csv' && modeParam === '')) &&
      (headerFromBound === 'invalid' ||
        headerToBound === 'invalid' ||
        (typeof headerFromBound === 'number' && typeof headerToBound === 'number' && headerFromBound > headerToBound))
    ) {
      sendRedactedJson(res, 400, {
        ok: false,
        error: 'invalid-header-metrics-time-filter',
        message: 'from and to must be valid timestamps with from not after to.',
      })
      return
    }
    const csvModeRequested = formatParam === 'csv' || modeParam === 'compliance' || modeParam === 'methods'
    if (modeParam && modeParam !== 'compliance' && modeParam !== 'methods' && formatParam === 'csv') {
      sendRedactedJson(res, 400, { ok: false, error: 'invalid-header-metrics-mode', message: 'mode must be "compliance" or "methods".' })
      return
    }
    if (csvModeRequested) {
      const snapshot = headerCompatibilitySnapshot(
        state.mcpHeaderMismatchAlertThresholdPct,
        runtime.mode,
        state.mcpNewClientDiscrepancyThreshold,
        trendMinutes,
        state.mcpHeaderMethodMismatchThresholds,
        state.mcpHeaderMethodMaxMismatchThresholds,
      )
      const csvCell = (value: unknown): string => {
        let text = value === null || value === undefined ? '' : String(value)
        if (/^[=+\-@\t\r]/.test(text)) text = `'${text}`
        return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text
      }
      if (modeParam === 'methods') {
        const trendRows = trendFormatParam === 'rows'
        const rows: string[][] = [
          trendRows
            ? [
                'method', 'requests', 'with_headers', 'headerless', 'mismatches', 'method_mismatches',
                'name_mismatches', 'log_only_allowed', 'rejected', 'mismatch_rate_pct', 'last_seen_at', 'last_mismatch_at',
                'bucket_start', 'trend_requests', 'trend_mismatches',
              ]
            : [
                'method', 'requests', 'with_headers', 'headerless', 'mismatches', 'method_mismatches',
                'name_mismatches', 'log_only_allowed', 'rejected', 'mismatch_rate_pct', 'last_seen_at', 'last_mismatch_at',
                'trend',
              ],
        ]
        const methodRows =
          modeParam === 'methods' && (headerFromBound !== null || headerToBound !== null)
            ? headerMethodRowsInRange(
                typeof headerFromBound === 'number' ? headerFromBound : null,
                typeof headerToBound === 'number' ? headerToBound : null,
              )
            : ((snapshot.byMethod as Array<Record<string, unknown>>) ?? [])
        for (const method of methodRows) {
          const stats = [
            String(method.method ?? ''), String(method.requests ?? 0), String(method.withHeaders ?? 0), String(method.headerless ?? 0),
            String(method.mismatches ?? 0), String(method.methodMismatches ?? 0), String(method.nameMismatches ?? 0),
            String(method.logOnlyAllowed ?? 0), String(method.rejected ?? 0), String(method.mismatchRatePct ?? 0),
            String(method.lastSeenAt ?? ''), String(method.lastMismatchAt ?? ''),
          ]
          const trend = Array.isArray(method.trend) ? (method.trend as Array<Record<string, unknown>>) : []
          if (trendRows) {
            if (trend.length === 0) {
              rows.push([...stats, '', '0', '0'])
            } else {
              for (const bucket of trend) {
                rows.push([
                  ...stats,
                  String(bucket.bucketStart ?? ''),
                  String(bucket.requests ?? 0),
                  String(bucket.mismatches ?? 0),
                ])
              }
            }
          } else {
            rows.push([...stats, JSON.stringify(trend)])
          }
        }
        const csv = rows.map((row) => row.map(csvCell).join(',')).join('\n') + '\n'
        res
          .status(200)
          .setHeader('Content-Type', 'text/csv; charset=utf-8')
          .setHeader('Content-Disposition', `attachment; filename="mcp-header-methods-${new Date().toISOString().slice(0, 10)}.csv"`)
          .setHeader('Cache-Control', 'no-store')
          .send(csv)
        return
      }
      const alert = snapshot.alert as { active?: boolean; thresholdPct?: number }
      const suggestion = snapshot.suggestion as { recommendedMode?: string } | null
      const summary = snapshot as Record<string, unknown>
      const complianceTrendRows = trendFormatParam === 'rows'
      const complianceHeader = [
        'scope', 'key', 'requests', 'with_headers', 'headerless', 'mismatches', 'method_mismatches',
        'name_mismatches', 'log_only_allowed', 'rejected', 'mismatch_rate_pct', 'alert_threshold_pct',
        'alert_active', 'suggestion', 'last_seen_at', 'last_mismatch_at',
      ]
      if (complianceTrendRows) complianceHeader.push('bucket_start', 'trend_requests', 'trend_mismatches')
      const compliancePad = (): string[] => (complianceTrendRows ? ['', '0', '0'] : [])
      const rows: string[][] = [
        complianceHeader,
        [
          'summary', 'all', String(summary.requests ?? 0), String(summary.withHeaders ?? 0), String(summary.headerless ?? 0),
          String(summary.mismatches ?? 0), String(summary.methodMismatches ?? 0), String(summary.nameMismatches ?? 0),
          String(summary.logOnlyAllowed ?? 0), String(summary.rejected ?? 0), String(summary.mismatchRatePct ?? 0),
          String(alert.thresholdPct ?? state.mcpHeaderMismatchAlertThresholdPct), alert.active ? 'true' : 'false',
          suggestion?.recommendedMode ?? '', String(summary.startedAt ?? ''), '', ...compliancePad(),
        ],
      ]
      for (const method of (snapshot.byMethod as Array<Record<string, unknown>>) ?? []) {
        rows.push([
          'method', String(method.method ?? ''), String(method.requests ?? 0), String(method.withHeaders ?? 0), String(method.headerless ?? 0),
          String(method.mismatches ?? 0), String(method.methodMismatches ?? 0), String(method.nameMismatches ?? 0),
          String(method.logOnlyAllowed ?? 0), String(method.rejected ?? 0), String(method.mismatchRatePct ?? 0), '',
          '', '', String(method.lastSeenAt ?? ''), String(method.lastMismatchAt ?? ''), ...compliancePad(),
        ])
      }
      if (complianceTrendRows) {
        const trendMethodRows =
          headerFromBound !== null || headerToBound !== null
            ? headerMethodRowsInRange(
                typeof headerFromBound === 'number' ? headerFromBound : null,
                typeof headerToBound === 'number' ? headerToBound : null,
              )
            : ((snapshot.byMethod as Array<Record<string, unknown>>) ?? [])
        const ratePct = (part: unknown, whole: unknown): string => {
          const wholeNum = Number(whole ?? 0)
          const partNum = Number(part ?? 0)
          return wholeNum > 0 ? String(Math.round((partNum / wholeNum) * 10000) / 100) : '0'
        }
        const pushTrendRows = (
          scope: 'trend' | 'trend_tool' | 'trend_client',
          keyField: 'method' | 'tool' | 'client',
          entries: Array<Record<string, unknown>>,
        ): void => {
          for (const entry of [...entries].sort((a, b) => String(a[keyField] ?? '').localeCompare(String(b[keyField] ?? '')))) {
            const trend = Array.isArray(entry.trend) ? (entry.trend as Array<Record<string, unknown>>) : []
            for (const bucket of [...trend].sort((a, b) => String(a.bucketStart ?? '').localeCompare(String(b.bucketStart ?? '')))) {
              const bucketStart = String(bucket.bucketStart ?? '')
              const requests = Number(bucket.requests ?? 0)
              const mismatches = Number(bucket.mismatches ?? 0)
              rows.push([
                scope, String(entry[keyField] ?? ''), String(requests), '', '', String(mismatches), '', '', '', '',
                ratePct(mismatches, requests), '', '', '', bucketStart, '', bucketStart, String(requests), String(mismatches),
              ])
            }
          }
        }
        pushTrendRows('trend', 'method', trendMethodRows)
        const hasRange = headerFromBound !== null || headerToBound !== null
        const toolTrendEntries = hasRange
          ? headerToolRowsInRange(
              typeof headerFromBound === 'number' ? headerFromBound : null,
              typeof headerToBound === 'number' ? headerToBound : null,
            )
          : ((snapshot.byTool as Array<Record<string, unknown>>) ?? [])
        const clientTrendEntries = hasRange
          ? headerClientRowsInRange(
              typeof headerFromBound === 'number' ? headerFromBound : null,
              typeof headerToBound === 'number' ? headerToBound : null,
            )
          : ((snapshot.clients as Array<Record<string, unknown>>) ?? [])
        pushTrendRows('trend_tool', 'tool', toolTrendEntries)
        pushTrendRows('trend_client', 'client', clientTrendEntries)
        const pushTrendTotals = (
          scope: 'trend_method_total' | 'trend_tool_total' | 'trend_client_total',
          keyField: 'method' | 'tool' | 'client',
          entries: Array<Record<string, unknown>>,
        ): void => {
          for (const entry of [...entries].sort((a, b) => String(a[keyField] ?? '').localeCompare(String(b[keyField] ?? '')))) {
            const trend = Array.isArray(entry.trend) ? (entry.trend as Array<Record<string, unknown>>) : []
            if (trend.length === 0) continue
            const requests = trend.reduce((sum, bucket) => sum + Number(bucket.requests ?? 0), 0)
            const mismatches = trend.reduce((sum, bucket) => sum + Number(bucket.mismatches ?? 0), 0)
            rows.push([
              scope, String(entry[keyField] ?? ''), String(requests), '', '', String(mismatches), '', '', '', '',
              ratePct(mismatches, requests), '', '', '', '', '', '', String(requests), String(mismatches),
            ])
          }
        }
        // R565: method totals sit next to tool and client totals so a CSV
        // consumer can read all-time request and mismatch sums per method.
        pushTrendTotals('trend_method_total', 'method', trendMethodRows)
        pushTrendTotals('trend_tool_total', 'tool', toolTrendEntries)
        pushTrendTotals('trend_client_total', 'client', clientTrendEntries)
      }
      for (const tool of (snapshot.byTool as Array<Record<string, unknown>>) ?? []) {
        rows.push([
          'tool', String(tool.tool ?? ''), String(tool.requests ?? 0), String(tool.withHeaders ?? 0), String(tool.headerless ?? 0),
          String(tool.mismatches ?? 0), String(tool.methodMismatches ?? 0), String(tool.nameMismatches ?? 0),
          String(tool.logOnlyAllowed ?? 0), String(tool.rejected ?? 0), String(tool.mismatchRatePct ?? 0), '',
          '', '', String(tool.lastSeenAt ?? ''), String(tool.lastMismatchAt ?? ''), ...compliancePad(),
        ])
      }
      for (const client of (snapshot.clients as Array<Record<string, unknown>>) ?? []) {
        rows.push([
          'client', String(client.client ?? ''), String(client.requests ?? 0), String(client.withHeaders ?? 0), String(client.headerless ?? 0),
          String(client.mismatches ?? 0), String(client.methodMismatches ?? 0), String(client.nameMismatches ?? 0),
          String(client.logOnlyAllowed ?? 0), String(client.rejected ?? 0), String(client.mismatchRatePct ?? 0), '',
          '', '', String(client.lastSeenAt ?? ''), String(client.lastMismatchAt ?? ''), ...compliancePad(),
        ])
      }
      const csv = rows.map((row) => row.map(csvCell).join(',')).join('\n') + '\n'
      res
        .status(200)
        .setHeader('Content-Type', 'text/csv; charset=utf-8')
        .setHeader('Content-Disposition', `attachment; filename="mcp-header-compliance-${new Date().toISOString().slice(0, 10)}.csv"`)
        .setHeader('Cache-Control', 'no-store')
        .send(csv)
      return
    }
    sendRedactedJson(res, 200, {
      ok: true,
      mode: runtime.mode,
      effectiveMode: runtime.mode,
      logOnlyUntil: runtime.logOnlyUntil,
      ...headerCompatibilitySnapshot(
        state.mcpHeaderMismatchAlertThresholdPct,
        runtime.mode,
        state.mcpNewClientDiscrepancyThreshold,
        trendMinutes,
        state.mcpHeaderMethodMismatchThresholds,
        state.mcpHeaderMethodMaxMismatchThresholds,
      ),
    })
  })

  app.put('/api/mcp/headers/config', requireScope('admin'), requireOperatorRole, async (req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    const schema = z.object({
      mode: z.enum(['error', 'log-only']).optional(),
      logOnlyUntil: z.string().max(64).nullable().optional(),
      alertThresholdPct: z.number().min(0).max(100).optional(),
      newClientDiscrepancyThreshold: z.number().int().min(1).max(1000).optional(),
      methodAlertThresholds: z.record(z.string(), z.number().min(0).max(100).nullable()).optional(),
      methodMaxMismatchThresholds: z.record(z.string(), z.number().int().min(1).max(10_000).nullable()).optional(),
    })
    const parsed = schema.safeParse(req.body ?? {})
    if (
      !parsed.success ||
      (parsed.data.mode === undefined &&
        parsed.data.logOnlyUntil === undefined &&
        parsed.data.alertThresholdPct === undefined &&
        parsed.data.newClientDiscrepancyThreshold === undefined &&
        parsed.data.methodAlertThresholds === undefined &&
        parsed.data.methodMaxMismatchThresholds === undefined)
    ) {
      const thresholdError = !parsed.success && parsed.error.issues.some((issue: any) => issue.path[0] === 'alertThresholdPct')
      const discrepancyError =
        !parsed.success && parsed.error.issues.some((issue: any) => issue.path[0] === 'newClientDiscrepancyThreshold')
      const methodThresholdError =
        !parsed.success && parsed.error.issues.some((issue: any) => issue.path[0] === 'methodAlertThresholds')
      const methodMaxError =
        !parsed.success && parsed.error.issues.some((issue: any) => issue.path[0] === 'methodMaxMismatchThresholds')
      sendRedactedJson(res, 400, {
        ok: false,
        error: methodMaxError
          ? 'invalid-method-max-mismatch-threshold'
          : methodThresholdError
          ? 'invalid-method-alert-threshold'
          : discrepancyError
            ? 'invalid-new-client-discrepancy-threshold'
            : thresholdError
              ? 'invalid-header-alert-threshold'
              : 'invalid-header-mismatch-mode',
        message: methodMaxError
          ? 'methodMaxMismatchThresholds must map MCP method names to integers between 1 and 10000 (or null to remove).'
          : methodThresholdError
          ? 'methodAlertThresholds must map MCP method names to percentages between 0 and 100 (or null to remove).'
          : discrepancyError
            ? 'newClientDiscrepancyThreshold must be an integer between 1 and 1000.'
            : thresholdError
              ? 'alertThresholdPct must be between 0 and 100.'
              : 'mode must be "error" or "log-only".',
      })
      return
    }
    if (envLogOnlyUntilValue() === 'invalid') {
      sendRedactedJson(res, 400, {
        ok: false,
        error: 'invalid-log-only-until',
        message: 'AGENT_ENV_MCP_HEADER_MISMATCH_LOG_ONLY_UNTIL must be a valid ISO timestamp.',
      })
      return
    }
    const caller = (req as unknown as Request & { caller?: AuthenticatedCaller }).caller
    const previousState = stores.runtimeSettings.getState()
    const modeRequested = parsed.data.mode !== undefined || parsed.data.logOnlyUntil !== undefined
    const targetMode = parsed.data.mode ?? previousState.mcpHeaderMismatchMode ?? 'error'
    let nextUntil: string | null = null
    if (!modeRequested) {
      nextUntil = previousState.mcpHeaderMismatchLogOnlyUntil
    } else if (targetMode === 'log-only') {
      if (parsed.data.logOnlyUntil !== undefined) {
        if (parsed.data.logOnlyUntil === null || parsed.data.logOnlyUntil === '') {
          nextUntil = null
        } else {
          const parsedMs = Date.parse(parsed.data.logOnlyUntil)
          if (!Number.isFinite(parsedMs) || parsedMs <= Date.now()) {
            sendRedactedJson(res, 400, {
              ok: false,
              error: 'invalid-log-only-until',
              message: 'logOnlyUntil must be a valid future ISO timestamp.',
            })
            return
          }
          nextUntil = new Date(parsedMs).toISOString()
        }
      } else {
        nextUntil = previousState.mcpHeaderMismatchMode === 'log-only' ? previousState.mcpHeaderMismatchLogOnlyUntil : null
      }
    } else if (parsed.data.logOnlyUntil !== undefined && parsed.data.logOnlyUntil !== null && parsed.data.logOnlyUntil !== '') {
      sendRedactedJson(res, 400, {
        ok: false,
        error: 'invalid-log-only-until',
        message: 'logOnlyUntil requires log-only mode.',
      })
      return
    }
    try {
      let modeResult: {
        mode: 'error' | 'log-only'
        logOnlyUntil: string | null
        updatedAt: string
        updatedBy: string
      } = {
        mode: previousState.mcpHeaderMismatchMode,
        logOnlyUntil: previousState.mcpHeaderMismatchLogOnlyUntil,
        updatedAt: previousState.updatedAt,
        updatedBy: previousState.updatedBy,
      }
      if (modeRequested) {
        const result = await stores.runtimeSettings.setMcpHeaderMismatchMode(
          targetMode,
          caller?.label ?? 'operator',
          nextUntil,
        )
        modeResult = {
          mode: result.mode,
          logOnlyUntil: result.logOnlyUntil,
          updatedAt: result.updatedAt,
          updatedBy: result.updatedBy,
        }
        await recordConfigAudit(req, {
          category: 'flag',
          action: 'update',
          target: 'mcp-headers.mode',
          before: { mode: result.previous, logOnlyUntil: result.previousUntil },
          after: { mode: result.mode, logOnlyUntil: result.logOnlyUntil },
        })
      }
      if (parsed.data.alertThresholdPct !== undefined) {
        const thresholdResult = await stores.runtimeSettings.setMcpHeaderMismatchAlertThreshold(
          parsed.data.alertThresholdPct,
          caller?.label ?? 'operator',
        )
        await recordConfigAudit(req, {
          category: 'flag',
          action: 'update',
          target: 'mcp-headers.alert-threshold',
          before: { alertThresholdPct: thresholdResult.previous },
          after: { alertThresholdPct: thresholdResult.alertThresholdPct },
        })
        if (!modeRequested) {
          modeResult = {
            ...modeResult,
            updatedAt: thresholdResult.updatedAt,
            updatedBy: thresholdResult.updatedBy,
          }
        }
      }
      if (parsed.data.newClientDiscrepancyThreshold !== undefined) {
        const discrepancyResult = await stores.runtimeSettings.setMcpNewClientDiscrepancyThreshold(
          parsed.data.newClientDiscrepancyThreshold,
          caller?.label ?? 'operator',
        )
        await recordConfigAudit(req, {
          category: 'flag',
          action: 'update',
          target: 'mcp-headers.new-client-discrepancy-threshold',
          before: { newClientDiscrepancyThreshold: discrepancyResult.previous },
          after: { newClientDiscrepancyThreshold: discrepancyResult.newClientDiscrepancyThreshold },
        })
        if (!modeRequested && parsed.data.alertThresholdPct === undefined) {
          modeResult = {
            ...modeResult,
            updatedAt: discrepancyResult.updatedAt,
            updatedBy: discrepancyResult.updatedBy,
          }
        }
      }
      if (parsed.data.methodMaxMismatchThresholds !== undefined) {
        const methodMaxResult = await stores.runtimeSettings.setMcpHeaderMethodMaxMismatchThresholds(
          parsed.data.methodMaxMismatchThresholds,
          caller?.label ?? 'operator',
        )
        await recordConfigAudit(req, {
          category: 'flag',
          action: 'update',
          target: 'mcp-headers.method-max-mismatch-threshold',
          before: { methodMaxMismatchThresholds: methodMaxResult.previous },
          after: { methodMaxMismatchThresholds: methodMaxResult.methodMaxMismatchThresholds },
        })
        if (!modeRequested && parsed.data.alertThresholdPct === undefined && parsed.data.newClientDiscrepancyThreshold === undefined && parsed.data.methodAlertThresholds === undefined) {
          modeResult = {
            ...modeResult,
            updatedAt: methodMaxResult.updatedAt,
            updatedBy: methodMaxResult.updatedBy,
          }
        }
      }
      if (parsed.data.methodAlertThresholds !== undefined) {
        const methodThresholdResult = await stores.runtimeSettings.setMcpHeaderMethodMismatchThresholds(
          parsed.data.methodAlertThresholds,
          caller?.label ?? 'operator',
        )
        await recordConfigAudit(req, {
          category: 'flag',
          action: 'update',
          target: 'mcp-headers.method-alert-threshold',
          before: { methodAlertThresholds: methodThresholdResult.previous },
          after: { methodAlertThresholds: methodThresholdResult.methodAlertThresholds },
        })
        if (!modeRequested && parsed.data.alertThresholdPct === undefined && parsed.data.newClientDiscrepancyThreshold === undefined) {
          modeResult = {
            ...modeResult,
            updatedAt: methodThresholdResult.updatedAt,
            updatedBy: methodThresholdResult.updatedBy,
          }
        }
      }
      const runtime = await resolveHeaderMismatchRuntime(Date.now())
      const state = stores.runtimeSettings.getState()
      sendRedactedJson(res, 200, {
        ok: true,
        mode: modeResult.mode,
        effectiveMode: runtime.mode,
        envOverride: runtime.envOverride,
        logOnlyUntil: modeResult.logOnlyUntil,
        logOnlyWindowActive: runtime.mode === 'log-only' && Boolean(modeResult.logOnlyUntil),
        alertThresholdPct: state.mcpHeaderMismatchAlertThresholdPct,
        newClientDiscrepancyThreshold: state.mcpNewClientDiscrepancyThreshold,
        methodAlertThresholds: state.mcpHeaderMethodMismatchThresholds,
        methodMaxMismatchThresholds: state.mcpHeaderMethodMaxMismatchThresholds,
        allowedModes: ['error', 'log-only'],
        updatedAt: modeResult.updatedAt,
        updatedBy: modeResult.updatedBy,
      })
    } catch (error: any) {
      sendRedactedJson(res, 400, { ok: false, error: 'invalid-header-mismatch-mode', message: describeError(error) })
    }
  })

  app.get('/api/config-audit/chain', requireScope('traces:read'), requireAdminScope, async (_req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    try {
      await reconcileGateExpiry().catch(() => undefined)
      sendRedactedJson(res, 200, await stores.configAudit.verifyChain())
    } catch (error: any) {
      sendRedactedJson(res, 500, { ok: false, error: describeError(error) })
    }
  })

  app.get('/api/config-audit/package', requireScope('traces:read'), requireAdminScope, async (_req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    try {
      await reconcileOldKeyExpiry()
      await reconcileGateExpiry().catch(() => undefined)
      const entries = await stores.configAudit.exportEntries({ limit: 100_000 })
      const csvCell = (value: unknown): string => {
        const text = value === null || value === undefined ? '' : typeof value === 'string' ? value : JSON.stringify(value)
        const normalized = typeof text === 'string' ? text : 'null'
        return /[",\r\n]/.test(normalized) ? `"${normalized.replace(/"/g, '""')}"` : normalized
      }
      const jsonlText = entries.map((entry: any) => redactText(`${JSON.stringify(entry)}\n`)).join('')
      const csvLines = ['id,at,actor,actorRole,category,action,target,before,after,note']
      for (const entry of entries) {
        const line = [
          entry.id,
          entry.at,
          entry.actor,
          entry.actorRole ?? '',
          entry.category,
          entry.action,
          entry.target,
          JSON.stringify(entry.before ?? null),
          JSON.stringify(entry.after ?? null),
          entry.note ?? '',
        ]
          .map(csvCell)
          .join(',')
        csvLines.push(redactText(`${line}\n`).replace(/\n$/, ''))
      }
      const csvText = `${csvLines.join('\n')}\n`
      const rows: unknown[][] = [['id', 'at', 'actor', 'actorRole', 'category', 'action', 'target', 'before', 'after', 'note']]
      for (const entry of entries) {
        rows.push([
          entry.id,
          entry.at,
          entry.actor,
          entry.actorRole ?? '',
          entry.category,
          entry.action,
          redactText(entry.target),
          redactText(JSON.stringify(entry.before ?? null)),
          redactText(JSON.stringify(entry.after ?? null)),
          redactText(entry.note ?? ''),
        ])
      }
      const xlsxBuffer = buildRetentionAuditXlsx([{ name: 'config-audit', rows }])
      const sha256 = (body: Buffer | string): string => createHash('sha256').update(body).digest('hex')
      const chain = await stores.configAudit.verifyChain()
      const manifest = {
        version: 1,
        generatedAt: new Date().toISOString(),
        chain,
        files: {
          jsonl: { name: 'config-audit.jsonl', bytes: Buffer.byteLength(jsonlText, 'utf8'), sha256: sha256(jsonlText) },
          csv: { name: 'config-audit.csv', bytes: Buffer.byteLength(csvText, 'utf8'), sha256: sha256(csvText) },
          xlsx: { name: 'config-audit.xlsx', bytes: xlsxBuffer.length, sha256: sha256(xlsxBuffer) },
        },
      }
      const manifestBody = JSON.stringify(manifest)
      const sig = signConfigAuditBody(manifestBody, Date.now(), stores.configAuditKeyring.snapshot())
      sendRedactedJson(res, 200, {
        ok: true,
        manifest,
        signature: sig.signature,
        algorithm: sig.algorithm,
        keyId: sig.keyId,
      })
    } catch (error: any) {
      sendRedactedJson(res, 500, { ok: false, error: describeError(error) })
    }
  })

  app.get('/api/config-audit/signing-keys', requireScope('traces:read'), requireAdminScope, async (_req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    try {
      await reconcileOldKeyExpiry()
      const state = stores.configAuditKeyring.getState()
      sendRedactedJson(res, 200, {
        ok: true,
        ...configAuditSigningMetadata(Date.now(), stores.configAuditKeyring.snapshot()),
        history: state.history,
      })
    } catch (error: any) {
      sendRedactedJson(res, 500, { ok: false, error: describeError(error) })
    }
  })
}
