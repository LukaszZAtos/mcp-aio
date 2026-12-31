/* R569: route group moved out of server.ts; registered during app creation. */
import type { Express } from 'express'
import type { AuthenticatedCaller } from '../../../server.js'
import type { Request, Response, RequestHandler, NextFunction } from 'express'
import type { PrometheusBudgetSample as PrometheusBudgetSample } from '../../../agent-env-mcp-server/src/lib/prometheus-metrics.js'
import {
  buildHeaderMeteringReport,
  HEADER_METERING_DEFAULT_LIMIT,
  HEADER_METERING_EXPORT_VERSION,
  HEADER_METERING_MAX_LIMIT,
  renderHeaderMeteringCsv,
  resolveHeaderMeteringAttribution,
} from '../../../agent-env-mcp-server/src/lib/header-metering.js'

export interface R569Deps {
  app?: Express
  TOOL_GROUPS: any
  buildTokenBudgetRows: any
  buildUsageBudget: any
  computeBudgetHistoryForecast: any
  headerCompatibilitySnapshot: any
  headerMethodRowsInRange: any
  describeError: any
  hasScope: any
  ownerAccessFor: any
  reconcileGateExpiry: any
  renderPrometheusMetrics: any
  requireAdminScope: any
  requireScope: any
  resolveHeaderMismatchRuntime: any
  resolveTokenBudgetConfig: any
  sendRedactedJson: any
  shortTokenLabel: any
  stores: import('../../../agent-env-mcp-server/src/runtime.js').UnifiedStores
  summarizeBudgetRange: any
  tokenBudgetFromConfig: any
  tokenBudgetWindow: any
  tokenBudgetsPayload: any
}

export function register(app: Express, deps: R569Deps): void {
  const {
    TOOL_GROUPS,
    buildTokenBudgetRows,
    buildUsageBudget,
    computeBudgetHistoryForecast,
    headerCompatibilitySnapshot,
    headerMethodRowsInRange,
    describeError,
    hasScope,
    ownerAccessFor,
    reconcileGateExpiry,
    renderPrometheusMetrics,
    requireAdminScope,
    requireScope,
    resolveHeaderMismatchRuntime,
    resolveTokenBudgetConfig,
    sendRedactedJson,
    shortTokenLabel,
    stores,
    summarizeBudgetRange,
    tokenBudgetFromConfig,
    tokenBudgetWindow,
    tokenBudgetsPayload,
  } = deps

  app.get('/api/costs', requireScope('traces:read'), async (req, res) => {
    try {
      const access = ownerAccessFor(req)
      const requestedSession =
        typeof req.query.sessionId === 'string' && req.query.sessionId.trim()
          ? req.query.sessionId.trim()
          : undefined
      const recent = await stores.traces.read({ limit: 2000, access })
      const latestTool = recent.find((event: any) => event.kind === 'tool' && event.meta?.dispatched !== true)
      let sessionId = requestedSession ?? latestTool?.sessionId ?? null
      if (requestedSession && !access.operator && !recent.some((event: any) => event.sessionId === requestedSession)) {
        const ownSessionEvents = await stores.traces.read({ sessionId: requestedSession, limit: 1, access })
        if (ownSessionEvents.length === 0) sessionId = null
      }
      const budget = tokenBudgetFromConfig(stores.config)
      const usageBudget = sessionId ? await buildUsageBudget(stores.traces, stores.config, sessionId, access) : null
      const lastCall = usageBudget?.lastCall ?? null
      const session = usageBudget
        ? {
            limitTokens: usageBudget.limitTokens,
            usedTokens: usageBudget.usedTokens,
            remainingTokens: usageBudget.remainingTokens,
            usedPct: usageBudget.usedPct,
            warningAtPct: usageBudget.warningAtPct,
            hardStopAtPct: usageBudget.hardStopAtPct,
            warningAtTokens: usageBudget.warningAtTokens,
            hardStopAtTokens: usageBudget.hardStopAtTokens,
            state: usageBudget.state,
            sessionId,
            calls: usageBudget.sessionCalls,
            resultTokens: usageBudget.sessionResultTokens,
            lastAt: lastCall?.ts ?? null,
          }
        : null
      // R199: admin gets the per-token breakdown (and may filter with ?tokenId=
      // or ?tokenId=unattributed); an ordinary token stays on its own totals.
      const rawTokenFilter = typeof req.query.tokenId === 'string' ? req.query.tokenId.trim() : ''
      const tokenIdFilter = access.operator && rawTokenFilter ? rawTokenFilter : undefined
      let report = await stores.traces.tokenSavingsReport({
        limit: 50,
        access,
        ...(tokenIdFilter ? { tokenId: tokenIdFilter } : {}),
      })
      if (access.operator && report.byToken.some((row: any) => row.tokenId !== null)) {
        try {
          const labels = new Map((await stores.tokens.list()).map((token: any) => [token.id, token.label]))
          report = {
            ...report,
            byToken: report.byToken.map((row: any) =>
              row.tokenId === null ? row : { ...row, label: labels.get(row.tokenId) ?? null },
            ),
          }
        } catch {
          // Token store unavailable: keep tokenId-only rows.
        }
      }
      const caller = (req as unknown as Request & { caller?: AuthenticatedCaller }).caller
      const canSeeTokenBudgets = Boolean(access.operator && caller && hasScope(caller, 'admin'))
      const tokenBudgets = canSeeTokenBudgets ? await tokenBudgetsPayload(await buildTokenBudgetRows()) : undefined
      sendRedactedJson(res, 200, {
        ok: true,
        generatedAt: report.generatedAt,
        budget,
        session,
        lastCall,
        report,
        ...(tokenBudgets ? { tokenBudgets } : {}),
      })
    } catch (error: any) {
      sendRedactedJson(res, 500, { ok: false, error: describeError(error) })
    }
  })

  // R583: SEP-2243 header-keyed metering and bounded export (CSV/JSON).
  // Attribution comes from Mcp-Method/Mcp-Name, with the JSON-RPC body as the
  // fallback for legacy clients; header/body mismatches stay a separate count.
  const headerMeteringHandler = async (req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store')
    try {
      const access = ownerAccessFor(req)
      const rawFormat = typeof req.query.format === 'string' ? req.query.format.trim().toLowerCase() : 'json'
      if (rawFormat !== 'json' && rawFormat !== 'csv') {
        sendRedactedJson(res, 400, {
          ok: false,
          code: 'INVALID_METERING_FORMAT',
          error: 'format must be json or csv.',
        })
        return
      }
      const methodFilter = typeof req.query.method === 'string' && req.query.method.trim()
        ? req.query.method.trim().slice(0, 120)
        : null
      const rawName = typeof req.query.name === 'string' && req.query.name.trim()
        ? req.query.name.trim()
        : typeof req.query.tool === 'string' && req.query.tool.trim()
          ? req.query.tool.trim()
          : null
      const nameFilter = rawName ? rawName.slice(0, 200) : null
      const rawTokenId = typeof req.query.tokenId === 'string' && req.query.tokenId.trim()
        ? req.query.tokenId.trim()
        : typeof req.query.keyId === 'string' && req.query.keyId.trim()
          ? req.query.keyId.trim()
          : null
      const keyFilter = access.operator && rawTokenId ? rawTokenId.slice(0, 120) : null
      const parseTimeBound = (raw: unknown): number | null | 'invalid' => {
        if (typeof raw !== 'string' || !raw.trim()) return null
        const trimmed = raw.trim()
        const numeric = /^\d+$/.test(trimmed) ? Number(trimmed) : Number.NaN
        if (Number.isFinite(numeric)) return numeric
        const parsed = Date.parse(trimmed)
        return Number.isFinite(parsed) ? parsed : 'invalid'
      }
      const fromMs = parseTimeBound(req.query.from ?? req.query.since)
      const toMs = parseTimeBound(req.query.to ?? req.query.until)
      if (
        fromMs === 'invalid' ||
        toMs === 'invalid' ||
        (typeof fromMs === 'number' && typeof toMs === 'number' && fromMs > toMs)
      ) {
        sendRedactedJson(res, 400, {
          ok: false,
          code: 'INVALID_METERING_TIME_FILTER',
          error: 'from and to must be valid timestamps with from not after to.',
        })
        return
      }
      let limit = HEADER_METERING_DEFAULT_LIMIT
      if (typeof req.query.limit === 'string' && req.query.limit.trim()) {
        const parsed = /^\d+$/.test(req.query.limit.trim()) ? Number(req.query.limit.trim()) : Number.NaN
        if (!Number.isFinite(parsed) || parsed < 1) {
          sendRedactedJson(res, 400, {
            ok: false,
            code: 'INVALID_METERING_LIMIT',
            error: `limit must be an integer between 1 and ${HEADER_METERING_MAX_LIMIT}.`,
          })
          return
        }
        limit = Math.min(HEADER_METERING_MAX_LIMIT, parsed)
      }
      const events = await stores.traces.read({ limit: 20000, access })
      let rejectedHeaderMismatches = 0
      try {
        const snapshot = headerCompatibilitySnapshot(5, 'error', 3, 60, {}, {}) as Record<string, unknown>
        rejectedHeaderMismatches = Math.max(0, Number(snapshot?.rejected) || 0)
      } catch {
        rejectedHeaderMismatches = 0
      }
      const report = buildHeaderMeteringReport(events as any[], {
        method: methodFilter,
        name: nameFilter,
        keyId: keyFilter,
        fromMs: typeof fromMs === 'number' ? fromMs : null,
        toMs: typeof toMs === 'number' ? toMs : null,
        limit,
        rejectedHeaderMismatches,
      })
      res.setHeader('X-MCP-AIO-Export-Version', String(HEADER_METERING_EXPORT_VERSION))
      res.setHeader('X-MCP-AIO-Row-Limit', String(report.paging.limit))
      res.setHeader('X-MCP-AIO-Rows-Truncated', report.paging.truncated ? 'true' : 'false')
      if (rawFormat === 'csv') {
        res
          .status(200)
          .setHeader('Content-Type', 'text/csv; charset=utf-8')
          .setHeader(
            'Content-Disposition',
            `attachment; filename="mcp-metering-headers-${new Date().toISOString().slice(0, 10)}.csv"`,
          )
          .send(renderHeaderMeteringCsv(report))
        return
      }
      sendRedactedJson(res, 200, { ok: true, ...report })
    } catch (error: any) {
      sendRedactedJson(res, 500, { ok: false, error: describeError(error) })
    }
  }
  app.get('/api/metering/headers', requireScope('traces:read'), headerMeteringHandler)
  app.get('/api/mcp/headers/metering', requireScope('traces:read'), headerMeteringHandler)

  // R590: admin-only Costs overview of SEP-2243 header metering.
  // Reads per-method/per-name usage plus all-method compatibility counters,
  // returns compact period-filtered buckets, top tools by calls/cost and the
  // mismatch/missing-header policy with audit examples. Non-admin callers get
  // 403 from requireAdminScope, and the Costs panel hides itself on 403.
  app.get('/api/metering/headers/overview', requireScope('traces:read'), requireAdminScope, async (req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store')
    const parseBound = (raw: unknown): number | null | 'invalid' => {
      if (typeof raw !== 'string' || !raw.trim()) return null
      const trimmed = raw.trim()
      if (/^\d+$/.test(trimmed)) return Number(trimmed)
      const parsed = Date.parse(trimmed)
      return Number.isFinite(parsed) ? parsed : 'invalid'
    }
    try {
      const access = ownerAccessFor(req)
      const rawPeriod = typeof req.query.period === 'string' ? req.query.period.trim().toLowerCase() : ''
      const periodKey = rawPeriod || 'all'
      const periodDurationsMs: Record<string, number> = {
        '24h': 24 * 60 * 60 * 1000,
        '7d': 7 * 24 * 60 * 60 * 1000,
        '30d': 30 * 24 * 60 * 60 * 1000,
        all: 0,
      }
      if (!(periodKey in periodDurationsMs)) {
        sendRedactedJson(res, 400, {
          ok: false,
          code: 'INVALID_METERING_PERIOD',
          error: 'period must be 24h, 7d, 30d or all.',
        })
        return
      }
      const parsedFrom = parseBound(req.query.from ?? req.query.since)
      const parsedTo = parseBound(req.query.to ?? req.query.until)
      if (
        parsedFrom === 'invalid' ||
        parsedTo === 'invalid' ||
        (typeof parsedFrom === 'number' && typeof parsedTo === 'number' && parsedFrom > parsedTo)
      ) {
        sendRedactedJson(res, 400, {
          ok: false,
          code: 'INVALID_METERING_TIME_FILTER',
          error: 'from and to must be valid timestamps with from not after to.',
        })
        return
      }
      const nowMs = Date.now()
      const fromMs =
        typeof parsedFrom === 'number'
          ? parsedFrom
          : periodDurationsMs[periodKey]! > 0
            ? nowMs - periodDurationsMs[periodKey]!
            : null
      const toMs = typeof parsedTo === 'number' ? parsedTo : null
      const methodFilter = typeof req.query.method === 'string' && req.query.method.trim()
        ? req.query.method.trim().slice(0, 120)
        : null
      const rawName = typeof req.query.name === 'string' && req.query.name.trim()
        ? req.query.name.trim()
        : typeof req.query.tool === 'string' && req.query.tool.trim()
          ? req.query.tool.trim()
          : null
      const nameFilter = rawName ? rawName.slice(0, 200) : null
      const rawTokenId = typeof req.query.tokenId === 'string' && req.query.tokenId.trim()
        ? req.query.tokenId.trim()
        : typeof req.query.keyId === 'string' && req.query.keyId.trim()
          ? req.query.keyId.trim()
          : null
      const keyFilter = access.operator && rawTokenId ? rawTokenId.slice(0, 120) : null
      const runtime = await resolveHeaderMismatchRuntime(nowMs)
      const state = stores.runtimeSettings.getState() as any
      const snapshot = headerCompatibilitySnapshot(
        state.mcpHeaderMismatchAlertThresholdPct ?? 5,
        runtime.mode,
        state.mcpNewClientDiscrepancyThreshold ?? 3,
        60,
        state.mcpHeaderMethodMismatchThresholds ?? {},
        state.mcpHeaderMethodMaxMismatchThresholds ?? {},
      ) as Record<string, any>
      const hasRange = fromMs !== null || toMs !== null
      const compatRows: Array<Record<string, any>> = hasRange
        ? ((headerMethodRowsInRange(fromMs, toMs) as Array<Record<string, any>>) ?? [])
        : ((snapshot.byMethod as Array<Record<string, any>>) ?? [])
      const sumCompat = hasRange
        ? compatRows.reduce(
            (acc, row) => {
              acc.requests += Math.max(0, Number(row.requests) || 0)
              acc.withHeaders += Math.max(0, Number(row.withHeaders) || 0)
              acc.headerless += Math.max(0, Number(row.headerless) || 0)
              acc.mismatches += Math.max(0, Number(row.mismatches) || 0)
              acc.methodMismatches += Math.max(0, Number(row.methodMismatches) || 0)
              acc.nameMismatches += Math.max(0, Number(row.nameMismatches) || 0)
              acc.logOnlyAllowed += Math.max(0, Number(row.logOnlyAllowed) || 0)
              acc.rejected += Math.max(0, Number(row.rejected) || 0)
              return acc
            },
            {
              requests: 0,
              withHeaders: 0,
              headerless: 0,
              mismatches: 0,
              methodMismatches: 0,
              nameMismatches: 0,
              logOnlyAllowed: 0,
              rejected: 0,
            },
          )
        : {
            requests: Math.max(0, Number(snapshot.requests) || 0),
            withHeaders: Math.max(0, Number(snapshot.withHeaders) || 0),
            headerless: Math.max(0, Number(snapshot.headerless) || 0),
            mismatches: Math.max(0, Number(snapshot.mismatches) || 0),
            methodMismatches: Math.max(0, Number(snapshot.methodMismatches) || 0),
            nameMismatches: Math.max(0, Number(snapshot.nameMismatches) || 0),
            logOnlyAllowed: Math.max(0, Number(snapshot.logOnlyAllowed) || 0),
            rejected: Math.max(0, Number(snapshot.rejected) || 0),
          }
      const events = await stores.traces.read({ limit: 20000, access })
      const report = buildHeaderMeteringReport(events as any[], {
        method: methodFilter,
        name: nameFilter,
        keyId: keyFilter,
        fromMs,
        toMs,
        limit: 200,
        rejectedHeaderMismatches: sumCompat.rejected,
        nowMs,
      })
      const bucketNames = ['tools/call', 'tools/list', 'resources/read', 'other'] as const
      const bucketMap = new Map<
        string,
        {
          bucket: string
          requests: number
          calls: number
          errors: number
          tokens: number
          costUsd: number
          missingHeaders: number
          mismatches: number
          rejected: number
          methods: Array<{ method: string; requests: number; missingHeaders: number; mismatches: number; rejected: number }>
        }
      >()
      for (const bucket of bucketNames) {
        bucketMap.set(bucket, {
          bucket,
          requests: 0,
          calls: 0,
          errors: 0,
          tokens: 0,
          costUsd: 0,
          missingHeaders: 0,
          mismatches: 0,
          rejected: 0,
          methods: [],
        })
      }
      for (const row of compatRows) {
        const method = String(row.method || 'unknown')
        const group = (bucketNames as readonly string[]).includes(method) ? method : 'other'
        const bucket = bucketMap.get(group)!
        const requests = Math.max(0, Number(row.requests) || 0)
        const missingHeaders = Math.max(0, Number(row.headerless) || 0)
        const mismatches = Math.max(0, Number(row.mismatches) || 0)
        const rejected = Math.max(0, Number(row.rejected) || 0)
        bucket.requests += requests
        bucket.calls += requests
        bucket.missingHeaders += missingHeaders
        bucket.mismatches += mismatches
        bucket.rejected += rejected
        bucket.methods.push({ method, requests, missingHeaders, mismatches, rejected })
      }
      for (const row of report.byMethod) {
        const group = (bucketNames as readonly string[]).includes(row.method) ? row.method : 'other'
        const bucket = bucketMap.get(group)
        if (!bucket) continue
        bucket.errors += row.errors
        bucket.tokens += row.tokens
        bucket.costUsd = Number((bucket.costUsd + row.costUsd).toFixed(6))
      }
      const methodBreakdown = bucketNames.map((name) => {
        const bucket = bucketMap.get(name)!
        return { ...bucket, methods: [...bucket.methods].sort((a, b) => b.requests - a.requests || a.method.localeCompare(b.method)) }
      })
      const toolRows = report.byName
        .filter((row): row is typeof row & { name: string } => typeof row.name === 'string' && row.name.length > 0)
        .map((row) => ({
          name: row.name,
          calls: row.calls,
          errors: row.errors,
          tokens: row.tokens,
          costUsd: row.costUsd,
          missingHeaders: row.missingHeaders,
          mismatches: row.mismatches,
        }))
      const topByCalls = [...toolRows]
        .sort((a, b) => b.calls - a.calls || b.costUsd - a.costUsd || a.name.localeCompare(b.name))
        .slice(0, 10)
      const topByCost = [...toolRows]
        .sort((a, b) => b.costUsd - a.costUsd || b.calls - a.calls || a.name.localeCompare(b.name))
        .slice(0, 10)
      const auditExamples: Array<Record<string, unknown>> = []
      for (const event of events as any[]) {
        if (event.kind !== 'tool' || event.meta?.dispatched === true) continue
        const tsMs = Date.parse(event.ts)
        if (fromMs !== null && (!Number.isFinite(tsMs) || tsMs < fromMs)) continue
        if (toMs !== null && (!Number.isFinite(tsMs) || tsMs > toMs)) continue
        const attribution = resolveHeaderMeteringAttribution(event)
        if (methodFilter && attribution.method !== methodFilter) continue
        if (nameFilter && (attribution.name ?? '') !== nameFilter) continue
        if (keyFilter && attribution.keyId !== keyFilter) continue
        if (attribution.source !== 'body-fallback' && !attribution.mismatch) continue
        auditExamples.push({
          eventId: event.id ?? null,
          ts: event.ts,
          state: attribution.mismatch ? 'mismatch' : 'missing-header',
          method: attribution.method,
          name: attribution.name,
          tool: event.tool ?? null,
          keyId: attribution.keyId,
          auditLink: '/?view=audit',
        })
      }
      auditExamples.sort((a, b) => String(b.ts ?? '').localeCompare(String(a.ts ?? '')))
      const examples = auditExamples.slice(0, 10)
      const policy = {
        mode: runtime.mode,
        baseMode: runtime.baseMode,
        logOnlyUntil: runtime.logOnlyUntil,
        blocking: runtime.mode !== 'log-only',
        requests: sumCompat.requests,
        withHeaders: sumCompat.withHeaders,
        missingHeaders: sumCompat.headerless,
        missingHeaderPct: sumCompat.requests > 0 ? Math.round((sumCompat.headerless / sumCompat.requests) * 10000) / 100 : 0,
        mismatches: sumCompat.mismatches,
        mismatchPct: sumCompat.requests > 0 ? Math.round((sumCompat.mismatches / sumCompat.requests) * 10000) / 100 : 0,
        methodMismatches: sumCompat.methodMismatches,
        nameMismatches: sumCompat.nameMismatches,
        logOnlyAllowed: sumCompat.logOnlyAllowed,
        rejected: sumCompat.rejected,
        tracedMismatches: report.summary.mismatch.traced,
        missingHeaderCalls: report.summary.missingHeaders,
        auditLink: '/?view=audit',
        errorCountUnchanged: report.summary.errors,
      }
      res.setHeader('X-MCP-AIO-Export-Version', String(HEADER_METERING_EXPORT_VERSION))
      sendRedactedJson(res, 200, {
        ok: true,
        ...report,
        admin: true,
        period: {
          key: periodKey,
          from: fromMs === null ? null : new Date(fromMs).toISOString(),
          to: toMs === null ? null : new Date(toMs).toISOString(),
        },
        policy,
        methodBreakdown,
        topTools: { byCalls: topByCalls, byCost: topByCost },
        auditExamples: examples,
        auditLink: '/?view=audit',
        compatibilityMethods: compatRows,
      })
    } catch (error: any) {
      sendRedactedJson(res, 500, { ok: false, error: describeError(error) })
    }
  })

  // R223 (G4): admin-only operator alerts read: recent budget/SLO alert events
  // plus per-token budgets with the current-rate forecast in each snapshot.
  // Non-admin callers get 403 from requireScope('admin').
  app.get('/api/operator-alerts', requireScope('admin'), async (_req, res) => {
    try {
      await reconcileGateExpiry().catch(() => undefined)
      const page = await stores.events.list({
        access: { operator: true },
        since: new Date(Date.now() - 7 * 24 * 60 * 60 * 1000).toISOString(),
        limit: 50,
        filter: (event: any) =>
          event.name === 'budget.warning' ||
          event.name === 'budget.exceeded' ||
          event.name === 'budget.forecast_trend' ||
          event.name === 'approval.expiring' ||
          event.name === 'slo.warning' ||
          event.name === 'slo.critical',
      })
      sendRedactedJson(res, 200, {
        ok: true,
        generatedAt: new Date().toISOString(),
        tokenBudgets: await tokenBudgetsPayload(await buildTokenBudgetRows()),
        alerts: page.events,
      })
    } catch (error: any) {
      sendRedactedJson(res, 500, { ok: false, error: describeError(error) })
    }
  })

  // R230 (R31 T21): Prometheus text exposition 0.0.4. Admin-protected like the
  // other operator routes (Bearer admin token, operator session or UI token):
  // the console often sits behind a TLS reverse proxy or container, so a
  // loopback-IP check would either trust every forwarded client or block a
  // real scrape. Call counters, errors, duration, tokens and cost come from
  // the in-process series filled by the tool tracing; the budget gauge is
  // computed at scrape time from the existing per-token budgets. Labels carry
  // names and numbers only (profile, catalog tool group, tool name, status,
  // budget state/period, short token label) — never arguments, prompts,
  // results, raw token ids or secrets.
  app.get('/metrics', requireScope('admin'), async (_req, res) => {
    try {
      const budgets: PrometheusBudgetSample[] = []
      for (const row of await stores.tokens.listWithBudgets()) {
        if (!row.budget) continue
        try {
          const snapshot = (await stores.tokenBudgets.inspect(row.record.id, row.budget)).snapshot
          budgets.push({
            tokenLabel: shortTokenLabel(row.record.id),
            profile: row.record.mcpProfile ?? 'default',
            period: row.budget.period,
            state: snapshot.state,
            usedPct: snapshot.usedPct,
          })
        } catch {
          // A broken counter file must not fail the whole scrape.
        }
      }
      res
        .status(200)
        .setHeader('Content-Type', 'text/plain; version=0.0.4; charset=utf-8')
        .setHeader('Cache-Control', 'no-store')
        .send(Buffer.from(renderPrometheusMetrics(budgets), 'utf8'))
    } catch {
      res
        .status(500)
        .setHeader('Content-Type', 'text/plain; charset=utf-8')
        .setHeader('Cache-Control', 'no-store')
        .send('# metrics render failed\n')
    }
  })

  // R210: admin-only per-token budget read and configuration endpoints. Budget
  // config lives on the token record in tokens.json; counters live in the
  // locked token-budget-state.json file.
  app.get('/api/token-budgets', requireScope('traces:read'), requireAdminScope, async (req, res) => {
    try {
      const format = typeof req.query.format === 'string' ? req.query.format.trim().toLowerCase() : 'json'
      if (format === 'csv') {
        const modeParam = typeof req.query.mode === 'string' ? req.query.mode.trim().toLowerCase() : ''
        const comparisonMode =
          modeParam === 'comparison' || req.query.compare === '1' || req.query.compare === 'true'
        const formulaSafeCell = (value: unknown): string => {
          let text = value === null || value === undefined ? '' : String(value)
          if (/^[=+\-@\t\r]/.test(text)) text = `'${text}`
          return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text
        }
        if (modeParam === 'forecast-history') {
          const rawScopeType = typeof req.query.scopeType === 'string' ? req.query.scopeType.trim().toLowerCase() : ''
          const scopeTypeFilter = rawScopeType === 'scope' ? '' : rawScopeType
          const scopeNameFilter = typeof req.query.scopeName === 'string' ? req.query.scopeName.trim() : ''
          if (!['', 'key', 'group', 'model', 'tool'].includes(scopeTypeFilter)) {
            sendRedactedJson(res, 400, { ok: false, error: 'invalid-budget-history-scope' })
            return
          }
          const parseForecastBound = (raw: unknown): number | null | 'invalid' => {
            if (typeof raw !== 'string' || !raw.trim()) return null
            const trimmed = raw.trim()
            const numeric = /^\d+$/.test(trimmed) ? Number(trimmed) : Number.NaN
            if (Number.isFinite(numeric)) return numeric
            const parsed = Date.parse(trimmed)
            return Number.isFinite(parsed) ? parsed : 'invalid'
          }
          const rawPreset = typeof req.query.preset === 'string' ? req.query.preset.trim().toLowerCase() : ''
          const presetDurationsMs: Record<string, number> = {
            '1h': 60 * 60 * 1000,
            '24h': 24 * 60 * 60 * 1000,
            '7d': 7 * 24 * 60 * 60 * 1000,
            '30d': 30 * 24 * 60 * 60 * 1000,
          }
          if (rawPreset && !(rawPreset in presetDurationsMs)) {
            sendRedactedJson(res, 400, { ok: false, error: 'invalid-budget-history-time-preset' })
            return
          }
          const parsedFrom = parseForecastBound(req.query.from ?? req.query.since)
          const parsedTo = parseForecastBound(req.query.to ?? req.query.until)
          if (parsedFrom === 'invalid' || parsedTo === 'invalid') {
            sendRedactedJson(res, 400, { ok: false, error: 'invalid-budget-history-time-filter' })
            return
          }
          let forecastFrom: number | null = parsedFrom
          let forecastTo: number | null = parsedTo
          if (rawPreset) {
            const nowMs = Date.now()
            if (forecastFrom === null) forecastFrom = nowMs - presetDurationsMs[rawPreset]!
            if (forecastTo === null) forecastTo = nowMs
          }
          if (
            typeof forecastFrom === 'number' &&
            typeof forecastTo === 'number' &&
            forecastFrom > forecastTo
          ) {
            sendRedactedJson(res, 400, { ok: false, error: 'invalid-budget-history-time-filter' })
            return
          }
          const rows: string[][] = [
            [
              'token_id', 'token_label', 'scope_type', 'scope_name', 'at', 'period_start', 'forecast_threshold_pct',
              'current_calls', 'current_tokens', 'current_usd', 'rate_calls_per_hour', 'rate_tokens_per_hour',
              'rate_usd_per_hour', 'eta_at', 'projected_calls', 'projected_tokens', 'projected_usd', 'projected_pct',
              'forecast_status', 'trend_alert',
            ],
          ]
          const tokensWithBudgets = await stores.tokens.listWithBudgets()
          for (const row of tokensWithBudgets) {
            if (!row.budget) continue
            const label = row.record.label ?? row.record.id
            const scopesForToken: Array<{ type: 'key' | 'group' | 'model' | 'tool'; name: string; config: typeof row.budget; ref?: { key: string; type: 'group' | 'model' | 'tool'; name: string } }> = []
            if (scopeTypeFilter === '' || scopeTypeFilter === 'key') {
              if (!scopeNameFilter || scopeNameFilter === label || scopeNameFilter === row.record.id) {
                scopesForToken.push({ type: 'key', name: label, config: row.budget })
              }
            }
            const appendScopes = (type: 'group' | 'model' | 'tool', map: Record<string, unknown> | undefined, parent?: typeof row.budget): void => {
              if (!map) return
              for (const name of Object.keys(map)) {
                if (scopeTypeFilter !== '' && scopeTypeFilter !== type) continue
                if (scopeNameFilter && scopeNameFilter !== name) continue
                const scoped = resolveTokenBudgetConfig(row.budget!, type, name, parent ?? row.budget)
                if (scoped) scopesForToken.push({ type, name, config: scoped, ref: { key: `${type}:${name}`, type, name } })
              }
            }
            appendScopes('group', row.budget.groupLimits)
            appendScopes('model', row.budget.modelLimits)
            for (const name of Object.keys(row.budget.toolLimits ?? {})) {
              if (scopeTypeFilter !== '' && scopeTypeFilter !== 'tool') continue
              if (scopeNameFilter && scopeNameFilter !== name) continue
              const groupName = TOOL_GROUPS.find((entry: any) => entry.tools.includes(name))?.group
              const groupConfig = groupName ? resolveTokenBudgetConfig(row.budget, 'group', groupName) : null
              const scoped = resolveTokenBudgetConfig(row.budget, 'tool', name, groupConfig ?? row.budget)
              if (scoped) scopesForToken.push({ type: 'tool', name, config: scoped, ref: { key: `tool:${name}`, type: 'tool', name } })
            }
            for (const scope of scopesForToken) {
              const history = await stores.tokenBudgets.readHistory(row.record.id, scope.ref).catch(() => [])
              const ordered = [...history].filter((sample) => Number.isFinite(Date.parse(sample.at))).sort((a, b) => a.at.localeCompare(b.at))
              const threshold = scope.config.forecastThresholdPct ?? 80
              for (let index = 0; index < ordered.length; index += 1) {
                const sample = ordered[index]!
                const atMs = Date.parse(sample.at)
                if (typeof forecastFrom === 'number' && atMs < forecastFrom) continue
                if (typeof forecastTo === 'number' && atMs > forecastTo) continue
                const windowEnd = tokenBudgetWindow(scope.config.period, atMs).windowEnd
                const forecast = computeBudgetHistoryForecast(
                  ordered.slice(0, index + 1).map((point) => ({ at: point.at, periodStart: point.periodStart, calls: point.calls, tokens: point.tokens, usd: point.usd, deltaCalls: point.deltaCalls, deltaTokens: point.deltaTokens, deltaUsd: point.deltaUsd })),
                  {
                    nowMs: atMs,
                    limitCalls: scope.config.limitCalls ?? null,
                    limitTokens: scope.config.limitTokens,
                    limitUsd: scope.config.limitUsd,
                    warningPct: threshold,
                    windowEnd,
                  },
                )
                rows.push([
                  row.record.id, label, scope.type, scope.name, sample.at, sample.periodStart ?? windowEnd, String(threshold),
                  String(sample.calls), String(sample.tokens), String(sample.usd),
                  String(forecast.ratePerHour?.calls ?? ''), String(forecast.ratePerHour?.tokens ?? ''), String(forecast.ratePerHour?.usd ?? ''),
                  forecast.etaAt ?? '', String(forecast.projected.calls), String(forecast.projected.tokens), String(forecast.projected.usd),
                  forecast.projectedPct === null ? '' : String(forecast.projectedPct), forecast.status,
                  forecast.sufficientData && (forecast.status === 'warning' || forecast.status === 'critical') ? 'yes' : 'no',
                ])
              }
            }
          }
          const csv = rows.map((row) => row.map(formulaSafeCell).join(',')).join('\n') + '\n'
          res.locals.dashboardTiming?.()
          res
            .status(200)
            .setHeader('Content-Type', 'text/csv; charset=utf-8')
            .setHeader('Content-Disposition', `attachment; filename="token-budget-forecast-history-${new Date().toISOString().slice(0, 10)}.csv"`)
            .setHeader('Cache-Control', 'no-store')
            .send(csv)
          return
        }
        if (modeParam === 'forecast') {
          const rawScopeType = typeof req.query.scopeType === 'string' ? req.query.scopeType.trim().toLowerCase() : ''
          const scopeTypeFilter = rawScopeType === 'scope' ? '' : rawScopeType
          const scopeNameFilter = typeof req.query.scopeName === 'string' ? req.query.scopeName.trim() : ''
          if (!['', 'key', 'group', 'model', 'tool'].includes(scopeTypeFilter)) {
            sendRedactedJson(res, 400, { ok: false, error: 'invalid-budget-history-scope' })
            return
          }
          const rows: string[][] = [
            [
              'token_id', 'token_label', 'scope_type', 'scope_name', 'forecast_threshold_pct', 'forecast_status',
              'sufficient_data', 'limit_kind', 'limit', 'current_calls', 'current_tokens', 'current_usd',
              'projected_calls', 'projected_tokens', 'projected_usd', 'projected_pct', 'eta_at', 'window_end',
              'rate_calls_per_hour', 'rate_tokens_per_hour', 'rate_usd_per_hour', 'trend_alert',
            ],
          ]
          const tokensWithBudgets = await stores.tokens.listWithBudgets()
          for (const row of tokensWithBudgets) {
            if (!row.budget) continue
            const label = row.record.label ?? row.record.id
            const scopesForToken: Array<{ type: 'key' | 'group' | 'model' | 'tool'; name: string; config: typeof row.budget; ref?: { key: string; type: 'group' | 'model' | 'tool'; name: string } }> = []
            if (scopeTypeFilter === '' || scopeTypeFilter === 'key') {
              if (!scopeNameFilter || scopeNameFilter === label || scopeNameFilter === row.record.id) {
                scopesForToken.push({ type: 'key', name: label, config: row.budget })
              }
            }
            const appendScopes = (type: 'group' | 'model' | 'tool', map: Record<string, unknown> | undefined, parent?: typeof row.budget): void => {
              if (!map) return
              for (const name of Object.keys(map)) {
                if (scopeTypeFilter !== '' && scopeTypeFilter !== type) continue
                if (scopeNameFilter && scopeNameFilter !== name) continue
                const scoped = resolveTokenBudgetConfig(row.budget!, type, name, parent ?? row.budget)
                if (!scoped) continue
                scopesForToken.push({ type, name, config: scoped, ref: { key: `${type}:${name}`, type, name } })
              }
            }
            appendScopes('group', row.budget.groupLimits)
            appendScopes('model', row.budget.modelLimits)
            for (const name of Object.keys(row.budget.toolLimits ?? {})) {
              if (scopeTypeFilter !== '' && scopeTypeFilter !== 'tool') continue
              if (scopeNameFilter && scopeNameFilter !== name) continue
              const groupName = TOOL_GROUPS.find((entry: any) => entry.tools.includes(name))?.group
              const groupConfig = groupName ? resolveTokenBudgetConfig(row.budget, 'group', groupName) : null
              const scoped = resolveTokenBudgetConfig(row.budget, 'tool', name, groupConfig ?? row.budget)
              if (scoped) scopesForToken.push({ type: 'tool', name, config: scoped, ref: { key: `tool:${name}`, type: 'tool', name } })
            }
            for (const scope of scopesForToken) {
              const history = await stores.tokenBudgets.readHistory(row.record.id, scope.ref).catch(() => [])
              let windowEnd: string | null = null
              try {
                const inspected = await stores.tokenBudgets.inspect(row.record.id, scope.config, Date.now(), scope.ref)
                windowEnd = inspected.snapshot.windowEnd
              } catch {
                windowEnd = null
              }
              const threshold = scope.config.forecastThresholdPct ?? 80
              const forecast = computeBudgetHistoryForecast(history, {
                limitCalls: scope.config.limitCalls ?? null,
                limitTokens: scope.config.limitTokens,
                limitUsd: scope.config.limitUsd,
                warningPct: threshold,
                windowEnd,
              })
              rows.push([
                row.record.id, label, scope.type, scope.name, String(threshold), forecast.status,
                forecast.sufficientData ? 'true' : 'false', forecast.limitKind ?? '', forecast.limit === null ? '' : String(forecast.limit),
                String(forecast.current.calls), String(forecast.current.tokens), String(forecast.current.usd),
                String(forecast.projected.calls), String(forecast.projected.tokens), String(forecast.projected.usd),
                forecast.projectedPct === null ? '' : String(forecast.projectedPct), forecast.etaAt ?? '', forecast.windowEnd ?? '',
                String(forecast.ratePerHour?.calls ?? ''), String(forecast.ratePerHour?.tokens ?? ''), String(forecast.ratePerHour?.usd ?? ''),
                forecast.sufficientData && (forecast.status === 'warning' || forecast.status === 'critical') ? 'yes' : 'no',
              ])
            }
          }
          const forecastCsv = rows.map((row) => row.map(formulaSafeCell).join(',')).join('\n') + '\n'
          res.locals.dashboardTiming?.()
          res
            .status(200)
            .setHeader('Content-Type', 'text/csv; charset=utf-8')
            .setHeader('Content-Disposition', `attachment; filename="token-budget-forecast-${new Date().toISOString().slice(0, 10)}.csv"`)
            .setHeader('Cache-Control', 'no-store')
            .send(forecastCsv)
          return
        }
        if (comparisonMode) {
          const boundParam = (names: string[]): number | 'invalid' | null => {
            let raw: unknown = undefined
            for (const name of names) {
              if (req.query[name] !== undefined) {
                raw = req.query[name]
                break
              }
            }
            if (typeof raw !== 'string' || !raw.trim()) return null
            const trimmed = raw.trim()
            const numeric = /^\d+$/.test(trimmed) ? Number(trimmed) : Number.NaN
            if (Number.isFinite(numeric)) return numeric
            const parsed = Date.parse(trimmed)
            return Number.isFinite(parsed) ? parsed : 'invalid'
          }
          const aFrom = boundParam(['aFrom', 'periodAFrom'])
          const aTo = boundParam(['aTo', 'periodATo'])
          const bFrom = boundParam(['bFrom', 'periodBFrom'])
          const bTo = boundParam(['bTo', 'periodBTo'])
          if (
            typeof aFrom !== 'number' ||
            typeof aTo !== 'number' ||
            typeof bFrom !== 'number' ||
            typeof bTo !== 'number' ||
            aTo < aFrom ||
            bTo < bFrom
          ) {
            sendRedactedJson(res, 400, {
              ok: false,
              error: 'invalid-budget-comparison-period',
              message: 'aFrom, aTo, bFrom, bTo must be valid timestamps with each start not after its end.',
            })
            return
          }
          const rawScopeType = typeof req.query.scopeType === 'string' ? req.query.scopeType.trim().toLowerCase() : ''
          const scopeType = rawScopeType === 'scope' ? '' : rawScopeType
          const scopeName = typeof req.query.scopeName === 'string' ? req.query.scopeName.trim() : ''
          if (!['', 'key', 'group', 'model', 'tool'].includes(scopeType)) {
            sendRedactedJson(res, 400, { ok: false, error: 'invalid-budget-history-scope' })
            return
          }
          const comparisonRows: string[][] = [
            [
              'token_id',
              'token_label',
              'scope_type',
              'scope_name',
              'period',
              'from',
              'to',
              'calls',
              'tokens',
              'usd',
              'delta_calls',
              'delta_tokens',
              'delta_usd',
            ],
          ]
          const tokensWithBudgets = await stores.tokens.listWithBudgets()
          for (const row of tokensWithBudgets) {
            const label = row.record.label ?? row.record.id
            const scopesForToken: Array<{ type: 'key' | 'group' | 'model' | 'tool'; name: string; ref?: { key: string; type: 'group' | 'model' | 'tool'; name: string } }> = []
            if (scopeType === '' || scopeType === 'key') {
              if (!scopeName || scopeName === label || scopeName === row.record.id) {
                scopesForToken.push({ type: 'key', name: label })
              }
            }
            if (row.budget) {
              const appendScopes = (type: 'group' | 'model' | 'tool', map: Record<string, unknown> | undefined): void => {
                if (!map) return
                for (const name of Object.keys(map)) {
                  if ((scopeType === '' || scopeType === type) && (!scopeName || scopeName === name)) {
                    scopesForToken.push({ type, name, ref: { key: `${type}:${name}`, type, name } })
                  }
                }
              }
              appendScopes('group', row.budget.groupLimits)
              appendScopes('model', row.budget.modelLimits)
              appendScopes('tool', row.budget.toolLimits)
            }
            for (const scope of scopesForToken) {
              const history = await stores.tokenBudgets.readHistory(row.record.id, scope.ref).catch(() => [])
              const periodA = summarizeBudgetRange(history, aFrom, aTo)
              const periodB = summarizeBudgetRange(history, bFrom, bTo)
              for (const [period, fromMs, toMs, summary] of [
                ['A', aFrom, aTo, periodA],
                ['B', bFrom, bTo, periodB],
              ] as const) {
                comparisonRows.push([
                  row.record.id,
                  label,
                  scope.type,
                  scope.name,
                  period,
                  new Date(fromMs).toISOString(),
                  new Date(toMs).toISOString(),
                  String(summary.calls),
                  String(summary.tokens),
                  String(summary.usd),
                  String(summary.calls),
                  String(summary.tokens),
                  String(summary.usd),
                ])
              }
            }
          }
          const comparisonCsv = comparisonRows.map((row) => row.map(formulaSafeCell).join(',')).join('\n') + '\n'
          res.locals.dashboardTiming?.()
          res
            .status(200)
            .setHeader('Content-Type', 'text/csv; charset=utf-8')
            .setHeader(
              'Content-Disposition',
              `attachment; filename="token-budget-comparison-${new Date().toISOString().slice(0, 10)}.csv"`,
            )
            .setHeader('Cache-Control', 'no-store')
            .send(comparisonCsv)
          return
        }
        const rawScopeType = typeof req.query.scopeType === 'string' ? req.query.scopeType.trim().toLowerCase() : ''
        const scopeType = rawScopeType === 'scope' ? '' : rawScopeType
        const scopeName = typeof req.query.scopeName === 'string' ? req.query.scopeName.trim() : ''
        const allowedScopeTypes = ['', 'key', 'group', 'model', 'tool']
        if (!allowedScopeTypes.includes(scopeType)) {
          sendRedactedJson(res, 400, { ok: false, error: 'invalid-budget-history-scope' })
          return
        }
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
          sendRedactedJson(res, 400, { ok: false, error: 'invalid-budget-history-time-filter' })
          return
        }
        const formulaSafe = (value: unknown): string => {
          let text = value === null || value === undefined ? '' : String(value)
          if (/^[=+\-@\t\r]/.test(text)) text = `'${text}`
          return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text
        }
        const rowsOut: string[][] = [
          [
            'token_id',
            'token_label',
            'scope_type',
            'scope_name',
            'period_start',
            'at',
            'calls',
            'tokens',
            'usd',
            'delta_calls',
            'delta_tokens',
            'delta_usd',
          ],
        ]
        const inRange = (at: string): boolean => {
          const atMs = Date.parse(at)
          if (!Number.isFinite(atMs)) return false
          if (fromBound !== null && atMs < fromBound) return false
          if (toBound !== null && atMs > toBound) return false
          return true
        }
        const scopes: Array<{ type: 'key' | 'group' | 'model' | 'tool'; name: string; ref?: { key: string; type: 'group' | 'model' | 'tool'; name: string } }> = []
        const tokensWithBudgets = await stores.tokens.listWithBudgets()
        for (const row of tokensWithBudgets) {
          const label = row.record.label ?? row.record.id
          if (scopeType === '' || scopeType === 'key') {
            if (!scopeName || scopeName === label || scopeName === row.record.id) {
              scopes.push({ type: 'key', name: label })
            }
          }
          if (!row.budget) continue
          const appendScopes = (type: 'group' | 'model' | 'tool', map: Record<string, unknown> | undefined): void => {
            if (!map) return
            for (const name of Object.keys(map)) {
              if ((scopeType === '' || scopeType === type) && (!scopeName || scopeName === name)) {
                scopes.push({ type, name, ref: { key: `${type}:${name}`, type, name } })
              }
            }
          }
          appendScopes('group', row.budget.groupLimits)
          appendScopes('model', row.budget.modelLimits)
          appendScopes('tool', row.budget.toolLimits)
        }
        const collected: Array<{ tokenId: string; label: string; sample: Awaited<ReturnType<typeof stores.tokenBudgets.readHistory>>[number]; scopeType: string; scopeName: string }> = []
        for (const row of tokensWithBudgets) {
          const label = row.record.label ?? row.record.id
          const scopesForToken: Array<{ type: 'key' | 'group' | 'model' | 'tool'; name: string; ref?: { key: string; type: 'group' | 'model' | 'tool'; name: string } }> = []
          if (scopeType === '' || scopeType === 'key') {
            if (!scopeName || scopeName === label || scopeName === row.record.id) {
              scopesForToken.push({ type: 'key', name: label })
            }
          }
          if (row.budget) {
            const appendScopes = (type: 'group' | 'model' | 'tool', map: Record<string, unknown> | undefined): void => {
              if (!map) return
              for (const name of Object.keys(map)) {
                if ((scopeType === '' || scopeType === type) && (!scopeName || scopeName === name)) {
                  scopesForToken.push({ type, name, ref: { key: `${type}:${name}`, type, name } })
                }
              }
            }
            appendScopes('group', row.budget.groupLimits)
            appendScopes('model', row.budget.modelLimits)
            appendScopes('tool', row.budget.toolLimits)
          }
          for (const scope of scopesForToken) {
            const history = await stores.tokenBudgets.readHistory(row.record.id, scope.ref).catch(() => [])
            for (const sample of history) {
              if (!inRange(sample.at)) continue
              collected.push({
                tokenId: row.record.id,
                label,
                sample,
                scopeType: scope.type,
                scopeName: scope.name,
              })
            }
          }
        }
        collected.sort((a, b) => a.sample.at.localeCompare(b.sample.at) || a.tokenId.localeCompare(b.tokenId) || `${a.scopeType}:${a.scopeName}`.localeCompare(`${b.scopeType}:${b.scopeName}`))
        for (const entry of collected) {
          rowsOut.push([
            entry.tokenId,
            entry.label,
            entry.scopeType,
            entry.scopeName,
            entry.sample.periodStart,
            entry.sample.at,
            String(entry.sample.calls),
            String(entry.sample.tokens),
            String(entry.sample.usd),
            String(entry.sample.deltaCalls),
            String(entry.sample.deltaTokens),
            String(entry.sample.deltaUsd),
          ])
        }
        const csv = rowsOut.map((row) => row.map(formulaSafe).join(',')).join('\n') + '\n'
        res.locals.dashboardTiming?.()
        res
          .status(200)
          .setHeader('Content-Type', 'text/csv; charset=utf-8')
          .setHeader(
            'Content-Disposition',
            `attachment; filename="token-budget-history-${new Date().toISOString().slice(0, 10)}.csv"`,
          )
          .setHeader('Cache-Control', 'no-store')
          .send(csv)
        return
      }
      sendRedactedJson(res, 200, { ok: true, ...(await tokenBudgetsPayload(await buildTokenBudgetRows())) })
    } catch (error: any) {
      sendRedactedJson(res, 500, { ok: false, error: describeError(error) })
    }
  })
}
