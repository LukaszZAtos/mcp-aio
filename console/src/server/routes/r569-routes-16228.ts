/* R569: route group moved out of server.ts; registered during app creation. */
import type { Express } from 'express'
import type { Request, Response, RequestHandler, NextFunction } from 'express'

type RetentionAuditGroup = 'actor' | 'trigger' | 'token'
export interface R569Deps {
  app?: Express
  buildRetentionAuditXlsx: any
  compareRetentionAuditNewer: any
  describeError: any
  encodeRetentionAuditCursor: any
  parseRetentionAuditCursor: any
  parseRetentionTimeValue: any
  requireOperatorRole: any
  requireScope: any
  retentionAuditChangesByActor: any
  retentionAuditFilterContext: any
  retentionAuditPeriodsTrendSheet: any
  retentionAuditTrendSheet: any
  sendRedactedJson: any
  stores: import('../../../agent-env-mcp-server/src/runtime.js').UnifiedStores
}

export function register(app: Express, deps: R569Deps): void {
  const {
    buildRetentionAuditXlsx,
    compareRetentionAuditNewer,
    describeError,
    encodeRetentionAuditCursor,
    parseRetentionAuditCursor,
    parseRetentionTimeValue,
    requireOperatorRole,
    requireScope,
    retentionAuditChangesByActor,
    retentionAuditFilterContext,
    retentionAuditPeriodsTrendSheet,
    retentionAuditTrendSheet,
    sendRedactedJson,
    stores,
  } = deps

  app.get('/api/observability/retention/audit', requireScope('traces:read'), requireOperatorRole, async (req, res) => {
    try {
      const fromParsed = parseRetentionTimeValue(req.query.from)
      const toParsed = parseRetentionTimeValue(req.query.to)
      const rawActor = typeof req.query.actor === 'string' ? req.query.actor.trim() : ''
      const rawDryRun = typeof req.query.dryRun === 'string' ? req.query.dryRun.trim().toLowerCase() : ''
      const rawPage = typeof req.query.page === 'string' ? req.query.page.trim() : ''
      const rawLimit = typeof req.query.limit === 'string' ? req.query.limit.trim() : ''
      const rawBefore = typeof req.query.before === 'string' ? req.query.before.trim() : ''
      const rawAfter = typeof req.query.after === 'string' ? req.query.after.trim() : ''
      const rawFormat = typeof req.query.format === 'string' ? req.query.format.trim().toLowerCase() : ''
      const rawEventId = typeof req.query.eventId === 'string' ? req.query.eventId.trim() : ''
      const rawTrigger = typeof req.query.trigger === 'string' ? req.query.trigger.trim().toLowerCase() : ''
      const rawSummaryRaw = typeof req.query.summary === 'string' ? req.query.summary.trim().toLowerCase()
        : typeof req.query.groupBy === 'string' ? req.query.groupBy.trim().toLowerCase()
          : typeof req.query.group === 'string' ? req.query.group.trim().toLowerCase()
            : typeof req.query.compareGroup === 'string' ? req.query.compareGroup.trim().toLowerCase()
              : typeof req.query.aggregate === 'string' ? req.query.aggregate.trim().toLowerCase() : ''
      const rawActorTokenId = typeof req.query.actorTokenId === 'string' ? req.query.actorTokenId.trim()
        : typeof req.query.actorToken === 'string' ? req.query.actorToken.trim() : ''
      const rawCompare = typeof req.query.compare === 'string' ? req.query.compare.trim().toLowerCase() : ''
      const firstQueryString = (...keys: string[]): string => {
        for (const key of keys) {
          if (typeof req.query[key] === 'string' && String(req.query[key]).trim()) return String(req.query[key]).trim()
        }
        return ''
      }
      const rawCompareFrom = firstQueryString('compareFrom', 'from2', 'period2From', 'secondFrom')
      const rawCompareTo = firstQueryString('compareTo', 'to2', 'period2To', 'secondTo')
      const rawPeriodsQuery = Array.isArray(req.query.periods) ? req.query.periods.map((entry) => String(entry)).join(';') : typeof req.query.periods === 'string' ? req.query.periods.trim() : ''
      type ParsedAuditPeriod = { label: string; fromMs: number; toMs: number; fromIso: string; toIso: string }
      let parsedPeriods: ParsedAuditPeriod[] | null = null
      let periodsInvalid = false
      if (rawPeriodsQuery) {
        try {
          const entries: Array<Record<string, unknown>> = []
          if (rawPeriodsQuery.startsWith('[')) {
            const json = JSON.parse(rawPeriodsQuery) as unknown
            if (!Array.isArray(json)) throw new Error('INVALID_RETENTION_AUDIT_PERIODS')
            for (const entry of json) entries.push(entry && typeof entry === 'object' && !Array.isArray(entry) ? entry as Record<string, unknown> : { from: entry })
          } else {
            for (const part of rawPeriodsQuery.split(/[;,]/).map((item) => item.trim()).filter(Boolean)) {
              const [rangePart, labelPart] = part.split('|')
              const range = rangePart!.includes('..') ? rangePart!.split('..') : rangePart!.includes('~') ? rangePart!.split('~') : rangePart!.split(':')
              entries.push({ from: range[0], to: range[1], ...(labelPart ? { label: labelPart.trim() } : {}) })
            }
          }
          if (entries.length === 0 || entries.length > 24) throw new Error('count')
          const parsed: ParsedAuditPeriod[] = []
          for (let index = 0; index < entries.length; index += 1) {
            const entry = entries[index]!
            const from = parseRetentionTimeValue(typeof entry.from === 'string' || typeof entry.from === 'number' ? String(entry.from) : undefined)
            const to = parseRetentionTimeValue(typeof entry.to === 'string' || typeof entry.to === 'number' ? String(entry.to) : undefined)
            if (!from.ok || !to.ok || from.ms === null || to.ms === null || from.ms > to.ms) throw new Error('range')
            const rawLabel = typeof entry.label === 'string' ? entry.label.trim() : ''
            const label = rawLabel.slice(0, 80) || `Period ${index + 1}`
            parsed.push({ label, fromMs: from.ms, toMs: to.ms, fromIso: new Date(from.ms).toISOString(), toIso: new Date(to.ms).toISOString() })
          }
          parsedPeriods = parsed
        } catch { periodsInvalid = true }
      }
      const compareFlagInvalid = rawCompare !== '' && !['1', 'true', 'yes', 'on', 'periods', 'actor', 'actor-periods', 'compare', 'trigger', 'token'].includes(rawCompare)
      const compareRequested = periodsInvalid || compareFlagInvalid || rawCompare !== '' || rawCompareFrom !== '' || rawCompareTo !== '' || parsedPeriods !== null
      const compareFromParsed = parseRetentionTimeValue(rawCompareFrom || undefined)
      const compareToParsed = parseRetentionTimeValue(rawCompareTo || undefined)
      if (compareFlagInvalid) {
        sendRedactedJson(res, 400, { ok: false, code: 'INVALID_RETENTION_AUDIT_COMPARE', error: 'INVALID_RETENTION_AUDIT_COMPARE' })
        return
      }
      if (periodsInvalid) {
        sendRedactedJson(res, 400, { ok: false, code: 'INVALID_RETENTION_AUDIT_PERIODS', error: 'INVALID_RETENTION_AUDIT_PERIODS' })
        return
      }
      if (!compareFromParsed.ok || !compareToParsed.ok) {
        sendRedactedJson(res, 400, { ok: false, code: 'INVALID_RETENTION_AUDIT_COMPARE_RANGE', error: 'INVALID_RETENTION_AUDIT_COMPARE_RANGE' })
        return
      }
      if (rawActorTokenId.length > 200 || /[\u0000-\u001f\u007f]/.test(rawActorTokenId)) {
        sendRedactedJson(res, 400, { ok: false, code: 'INVALID_RETENTION_AUDIT_ACTOR_TOKEN_ID', error: 'INVALID_RETENTION_AUDIT_ACTOR_TOKEN_ID' })
        return
      }
      const actorTokenIdFilter = rawActorTokenId || null
      if (rawTrigger && rawTrigger !== 'operator' && rawTrigger !== 'schedule' && rawTrigger !== 'all') {
        sendRedactedJson(res, 400, { ok: false, code: 'INVALID_RETENTION_AUDIT_TRIGGER', error: 'INVALID_RETENTION_AUDIT_TRIGGER' })
        return
      }
      const compareGroupFlag = typeof req.query.compare === 'string' && ['trigger', 'token'].includes(req.query.compare.trim().toLowerCase())
        ? req.query.compare.trim().toLowerCase() as RetentionAuditGroup : null
      const rawGroupExplicit = firstQueryString('groupBy', 'group', 'compareGroup').toLowerCase()
      if (rawGroupExplicit && !['actor', 'trigger', 'token'].includes(rawGroupExplicit)) {
        sendRedactedJson(res, 400, { ok: false, code: 'INVALID_RETENTION_AUDIT_GROUP', error: 'INVALID_RETENTION_AUDIT_GROUP' })
        return
      }
      if (rawSummaryRaw && !['actor', 'trigger', 'token', 'none'].includes(rawSummaryRaw)) {
        sendRedactedJson(res, 400, { ok: false, code: 'INVALID_RETENTION_AUDIT_SUMMARY', error: 'INVALID_RETENTION_AUDIT_SUMMARY' })
        return
      }
      const compareGroup: RetentionAuditGroup = (rawGroupExplicit || compareGroupFlag || 'actor') as RetentionAuditGroup
      const summaryMode: 'actor' | 'trigger' | 'token' | null = rawSummaryRaw && rawSummaryRaw !== 'none' ? rawSummaryRaw as 'actor' | 'trigger' | 'token' : null
      const triggerFilter: 'operator' | 'schedule' | null = rawTrigger === 'operator' || rawTrigger === 'schedule' ? rawTrigger : null
      const summaryByActor = summaryMode === 'actor' || (compareRequested && compareGroup === 'actor')
      const groupedRequested = Boolean(summaryMode) || compareRequested
      if ((groupedRequested) && rawFormat && !['csv', 'json', 'xlsx'].includes(rawFormat)) {
        sendRedactedJson(res, 400, { ok: false, code: 'INVALID_RETENTION_AUDIT_FORMAT', error: 'INVALID_RETENTION_AUDIT_FORMAT' })
        return
      }
      if (compareRequested && compareGroup === 'actor' && !summaryMode && rawFormat === 'json' && ['1', 'true', 'yes', 'on'].includes(rawCompare)) {
        sendRedactedJson(res, 400, { ok: false, code: 'INVALID_RETENTION_AUDIT_FORMAT', error: 'INVALID_RETENTION_AUDIT_FORMAT' })
        return
      }
      if (rawFormat && rawFormat !== 'csv' && rawFormat !== 'json' && rawFormat !== 'ndjson' && rawFormat !== 'xlsx') {
        sendRedactedJson(res, 400, { ok: false, code: 'INVALID_RETENTION_AUDIT_FORMAT', error: 'INVALID_RETENTION_AUDIT_FORMAT' })
        return
      }
      if (compareRequested) {
        const rangeInvalid = !fromParsed.ok || !toParsed.ok || fromParsed.ms === null || toParsed.ms === null ||
          fromParsed.ms > toParsed.ms || (!parsedPeriods && (compareFromParsed.ms === null || compareToParsed.ms === null || compareFromParsed.ms > compareToParsed.ms))
        if (rangeInvalid) {
          sendRedactedJson(res, 400, { ok: false, code: 'INVALID_RETENTION_AUDIT_COMPARE_RANGE', error: 'INVALID_RETENTION_AUDIT_COMPARE_RANGE' })
          return
        }
        if (rawBefore || rawAfter) {
          sendRedactedJson(res, 400, { ok: false, code: 'INVALID_RETENTION_AUDIT_COMPARE_RANGE', error: 'INVALID_RETENTION_AUDIT_COMPARE_RANGE' })
          return
        }
      }
      if (rawEventId && !/^[A-Za-z0-9_.:-]{1,200}$/.test(rawEventId)) {
        sendRedactedJson(res, 400, { ok: false, code: 'INVALID_RETENTION_AUDIT_EVENT_ID', error: 'INVALID_RETENTION_AUDIT_EVENT_ID' })
        return
      }
      const eventIdFilter = rawEventId || null
      const countQuerySpecs: Array<{ key: string; min: string; max: string }> = [
        { key: 'total', min: 'minCount', max: 'maxCount' },
        { key: 'droppedEntries', min: 'minDroppedEntries', max: 'maxDroppedEntries' },
        { key: 'droppedFiles', min: 'minDroppedFiles', max: 'maxDroppedFiles' },
        { key: 'droppedAlerts', min: 'minDroppedAlerts', max: 'maxDroppedAlerts' },
        { key: 'droppedDeliveries', min: 'minDroppedDeliveries', max: 'maxDroppedDeliveries' },
        { key: 'droppedRuns', min: 'minDroppedRuns', max: 'maxDroppedRuns' },
        { key: 'droppedTasks', min: 'minDroppedTasks', max: 'maxDroppedTasks' },
        { key: 'archivedTasks', min: 'minArchivedTasks', max: 'maxArchivedTasks' },
        { key: 'archiveRotations', min: 'minArchiveRotations', max: 'maxArchiveRotations' },
        { key: 'archiveRotatedFiles', min: 'minArchiveRotatedFiles', max: 'maxArchiveRotatedFiles' },
        { key: 'orphanFiles', min: 'minOrphanFiles', max: 'maxOrphanFiles' },
      ]
      const countRanges: Record<string, { min: number | null; max: number | null }> = {}
      for (const spec of countQuerySpecs) {
        const rawMin = typeof req.query[spec.min] === 'string' ? String(req.query[spec.min]).trim() : ''
        const rawMax = typeof req.query[spec.max] === 'string' ? String(req.query[spec.max]).trim() : ''
        const parseCount = (raw: string): number | null | 'invalid' => {
          if (!raw) return null
          if (!/^(0|[1-9]\d{0,8})$/.test(raw)) return 'invalid'
          const value = Number(raw)
          return Number.isSafeInteger(value) && value >= 0 ? value : 'invalid'
        }
        const min = parseCount(rawMin)
        const max = parseCount(rawMax)
        if (min === 'invalid' || max === 'invalid' || (min !== null && max !== null && min > max)) {
          sendRedactedJson(res, 400, { ok: false, code: 'INVALID_RETENTION_AUDIT_COUNT_RANGE', error: 'INVALID_RETENTION_AUDIT_COUNT_RANGE' })
          return
        }
        if (min !== null || max !== null) countRanges[spec.key] = { min, max }
      }
      const totalCountRange = countRanges.total ?? { min: null, max: null }
      const namedCountRanges: Record<string, { min: number | null; max: number | null }> = {}
      for (const key of Object.keys(countRanges)) {
        if (key === 'total') continue
        namedCountRanges[key] = countRanges[key]!
      }
      if (!fromParsed.ok || !toParsed.ok || rawActor.length > 120 || (fromParsed.ms !== null && toParsed.ms !== null && fromParsed.ms > toParsed.ms)) {
        sendRedactedJson(res, 400, { ok: false, code: 'INVALID_RETENTION_AUDIT_RANGE', error: 'INVALID_RETENTION_AUDIT_RANGE' })
        return
      }
      if (rawDryRun && rawDryRun !== 'true' && rawDryRun !== 'false' && rawDryRun !== '1' && rawDryRun !== '0') {
        sendRedactedJson(res, 400, { ok: false, code: 'INVALID_RETENTION_AUDIT_DRY_RUN', error: 'INVALID_RETENTION_AUDIT_DRY_RUN' })
        return
      }
      const dryRunFilter = rawDryRun === 'true' || rawDryRun === '1' ? true : rawDryRun === 'false' || rawDryRun === '0' ? false : null
      if (rawBefore && rawAfter) {
        sendRedactedJson(res, 400, { ok: false, code: 'INVALID_RETENTION_AUDIT_PAGING', error: 'INVALID_RETENTION_AUDIT_PAGING' })
        return
      }
      if ((rawBefore || rawAfter) && rawPage) {
        sendRedactedJson(res, 400, { ok: false, code: 'INVALID_RETENTION_AUDIT_PAGING', error: 'INVALID_RETENTION_AUDIT_PAGING' })
        return
      }
      if ((rawPage && !/^[1-9]\d*$/.test(rawPage)) || (rawLimit && !/^[1-9]\d*$/.test(rawLimit))) {
        sendRedactedJson(res, 400, { ok: false, code: 'INVALID_RETENTION_AUDIT_PAGING', error: 'INVALID_RETENTION_AUDIT_PAGING' })
        return
      }
      const page = rawPage ? Number(rawPage) : 1
      const limit = rawLimit ? Number(rawLimit) : 20
      if (!Number.isSafeInteger(page) || page < 1 || !Number.isSafeInteger(limit) || limit < 1 || limit > 100) {
        sendRedactedJson(res, 400, { ok: false, code: 'INVALID_RETENTION_AUDIT_PAGING', error: 'INVALID_RETENTION_AUDIT_PAGING' })
        return
      }
      const filterContext = retentionAuditFilterContext({
        fromMs: fromParsed.ms,
        toMs: toParsed.ms,
        actor: rawActor || null,
        dryRun: dryRunFilter,
        eventId: eventIdFilter,
        trigger: triggerFilter,
        actorTokenId: actorTokenIdFilter,
        countFilters: countRanges,
      })
      let cursorDirection: 'before' | 'after' | null = null
      let cursorAnchor: { ts: string; seq: number; id: string } | null = null
      if (rawBefore || rawAfter) {
        cursorDirection = rawBefore ? 'before' : 'after'
        const parsedCursor = parseRetentionAuditCursor(rawBefore || rawAfter)
        if (!parsedCursor.ok) {
          sendRedactedJson(res, 400, { ok: false, code: 'INVALID_RETENTION_AUDIT_CURSOR', error: 'INVALID_RETENTION_AUDIT_CURSOR', detail: parsedCursor.error })
          return
        }
        if (parsedCursor.cursor.filtersHash !== filterContext.hash) {
          sendRedactedJson(res, 400, {
            ok: false,
            code: 'INVALID_RETENTION_AUDIT_CURSOR_CONTEXT',
            error: 'INVALID_RETENTION_AUDIT_CURSOR_CONTEXT',
            message: 'Retention audit cursor filters do not match this request. Reuse the same filters or start again without before/after.',
          })
          return
        }
        cursorAnchor = parsedCursor.cursor.anchor
      }
      const fallbackPeriodBFrom = parsedPeriods && parsedPeriods.length > 1 ? parsedPeriods[1]!.fromMs : parsedPeriods && parsedPeriods.length === 1 ? parsedPeriods[0]!.fromMs : Number(compareFromParsed.ms)
      const fallbackPeriodBTo = parsedPeriods && parsedPeriods.length > 1 ? parsedPeriods[1]!.toMs : parsedPeriods && parsedPeriods.length === 1 ? parsedPeriods[0]!.toMs : Number(compareToParsed.ms)
      const compareFromMs = compareRequested ? fallbackPeriodBFrom : null
      const compareToMs = compareRequested ? fallbackPeriodBTo : null
      const multiPeriods: ParsedAuditPeriod[] = parsedPeriods ?? (compareRequested ? [
        { label: 'Period A', fromMs: Number(fromParsed.ms), toMs: Number(toParsed.ms), fromIso: new Date(Number(fromParsed.ms)).toISOString(), toIso: new Date(Number(toParsed.ms)).toISOString() },
        { label: 'Period B', fromMs: Number(compareFromMs), toMs: Number(compareToMs), fromIso: new Date(Number(compareFromMs)).toISOString(), toIso: new Date(Number(compareToMs)).toISOString() },
      ] : [])
      const sinceStartMs = compareRequested
        ? Math.min(...multiPeriods.map((period) => period.fromMs), parsedPeriods ? Number.POSITIVE_INFINITY : Number(fromParsed.ms))
        : fromParsed.ms
      const sinceIso = sinceStartMs === null || sinceStartMs === undefined ? '1970-01-01T00:00:00.000Z' : new Date(Number(sinceStartMs)).toISOString()
      const collected: Array<Record<string, unknown>> = []
      let scanCursor: string | undefined
      for (let pass = 0; pass < 20; pass += 1) {
        const eventPage = await stores.events.list({
          access: { operator: true },
          name: 'observability.retention.pruned',
          since: sinceIso,
          cursor: pass === 0 ? undefined : scanCursor,
          limit: 100,
        })
        for (const event of eventPage.events) {
          const data = event.data
          const actor = typeof data.actor === 'string' ? data.actor : 'operator'
          const eventDryRun = data.dryRun === true
          const tsMs = Date.parse(event.ts)
          const eventTrigger = typeof data.trigger === 'string' ? data.trigger : 'operator'
          if (rawActor && actor !== rawActor) continue
          const eventActorTokenId = typeof data.actorTokenId === 'string' && data.actorTokenId.trim() ? data.actorTokenId.trim() : null
          if (actorTokenIdFilter && eventActorTokenId !== actorTokenIdFilter) continue
          if (dryRunFilter !== null && eventDryRun !== dryRunFilter) continue
          if (eventIdFilter && event.id !== eventIdFilter) continue
          if (triggerFilter && eventTrigger !== triggerFilter) continue
          let inPeriodA = false
          let inPeriodB = false
          const periodIndexes: number[] = []
          if (compareRequested) {
            if (!Number.isFinite(tsMs)) continue
            multiPeriods.forEach((period, index) => { if (tsMs >= period.fromMs && tsMs <= period.toMs) periodIndexes.push(index) })
            inPeriodA = tsMs >= Number(fromParsed.ms) && tsMs <= Number(toParsed.ms)
            inPeriodB = tsMs >= Number(compareFromMs) && tsMs <= Number(compareToMs)
            if (periodIndexes.length === 0) continue
          } else if (toParsed.ms !== null && (!Number.isFinite(tsMs) || tsMs > toParsed.ms)) continue
          const counts: Record<string, number> = {
            droppedEntries: Number(data.droppedEntries ?? 0),
            droppedFiles: Number(data.droppedFiles ?? 0),
            droppedAlerts: Number(data.droppedAlerts ?? 0),
            droppedDeliveries: Number(data.droppedDeliveries ?? 0),
            droppedRuns: Number(data.droppedRuns ?? 0),
            droppedTasks: Number(data.droppedTasks ?? 0),
            archivedTasks: Number(data.archivedTasks ?? 0),
            archiveRotations: Number(data.archiveRotations ?? 0),
            archiveRotatedFiles: Number(data.archiveRotatedFiles ?? 0),
            orphanFiles: Number(data.orphanFiles ?? 0),
          }
          let countMismatch = false
          for (const [key, range] of Object.entries(countRanges)) {
            const value = key === 'total' ? Object.values(counts).reduce((sum, item) => sum + item, 0) : counts[key] ?? 0
            if (range.min !== null && value < range.min) countMismatch = true
            if (range.max !== null && value > range.max) countMismatch = true
          }
          if (countMismatch) continue
          collected.push({
            id: event.id,
            seq: event.seq,
            ts: event.ts,
            name: event.name,
            actor,
            actorTokenId: typeof data.actorTokenId === 'string' ? data.actorTokenId : null,
            dryRun: eventDryRun,
            changedStates: typeof data.changedStates === 'string' && data.changedStates !== 'none' ? data.changedStates.split(',') : [],
            counts,
            errorStates: typeof data.errorStates === 'string' && data.errorStates !== 'none' ? data.errorStates.split(',') : [],
            trigger: typeof data.trigger === 'string' ? data.trigger : 'operator',
            archive: {
              signed: data.archiveSigned === 'true',
              manifestHash: typeof data.archiveManifestHash === 'string' && data.archiveManifestHash !== 'none' ? data.archiveManifestHash : null,
              keyId: typeof data.archiveKeyId === 'string' && data.archiveKeyId !== 'none' ? data.archiveKeyId : null,
              errorCodes: typeof data.archiveErrorCodes === 'string' && data.archiveErrorCodes !== 'none' ? data.archiveErrorCodes.split(',') : [],
            },
            description: event.description,
            ...(compareRequested ? { inPeriodA, inPeriodB, inPeriods: periodIndexes.map((index) => multiPeriods[index]!.label), periodIndexes } : {}),
          })
        }
        if (!eventPage.hasMore || !eventPage.cursor || eventPage.cursor === scanCursor) break
        scanCursor = eventPage.cursor
      }
      const anchorOf = (row: Record<string, unknown>): { ts: string; seq: number; id: string } => ({
        ts: String(row.ts ?? ''),
        seq: Number(row.seq ?? 0),
        id: String(row.id ?? ''),
      })
      collected.sort((a, b) => compareRetentionAuditNewer(anchorOf(b), anchorOf(a)))
      const total = collected.length
      const filtersPayload = {
        from: fromParsed.ms === null ? null : new Date(fromParsed.ms).toISOString(),
        to: toParsed.ms === null ? null : new Date(toParsed.ms).toISOString(),
        actor: rawActor || null,
        dryRun: dryRunFilter,
        eventId: eventIdFilter,
        minCount: totalCountRange.min,
        maxCount: totalCountRange.max,
        countFilters: namedCountRanges,
        trigger: triggerFilter,
        actorTokenId: actorTokenIdFilter,
        summary: summaryMode ?? (compareRequested ? compareGroup : null),
        ...(compareRequested ? {
          compare: `${compareGroup}-periods`,
          compareGroup,
          compareFrom: new Date(Number(compareFromMs)).toISOString(),
          compareTo: new Date(Number(compareToMs)).toISOString(),
          ...(parsedPeriods ? { periods: parsedPeriods } : {}),
        } : {}),
      }
      const generatedAt = new Date().toISOString()
      const stamp = generatedAt.slice(0, 10)
      const csvCell = (value: unknown): string => {
        const text = value === null || value === undefined ? '' : String(value)
        return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text
      }
      const countKeysAudit = ['droppedEntries', 'droppedFiles', 'droppedAlerts', 'droppedDeliveries', 'droppedRuns', 'droppedTasks', 'archivedTasks', 'archiveRotations', 'archiveRotatedFiles', 'orphanFiles']
      const compareJsonRows: Array<Record<string, unknown>> = []
      const changesByActorAudit = retentionAuditChangesByActor(collected, compareRequested)
      if (compareRequested) {
        type PeriodRow = {
          group: string
          groupKey: string
          actorTokenIds: Set<string>
          runs: number
          changed: number
          errors: number
          dryRuns: number
          applyRuns: number
          changedStates: number
          errorStates: number
          counts: Record<string, number>
          lastRunAt: string
          lastEventId: string
        }
        const countKeys = countKeysAudit
        const emptyRow = (group: string): PeriodRow => ({
          group, groupKey: group, actorTokenIds: new Set<string>(), runs: 0, changed: 0, errors: 0, dryRuns: 0, applyRuns: 0, changedStates: 0, errorStates: 0,
          counts: Object.fromEntries(countKeys.map((key) => [key, 0])), lastRunAt: '', lastEventId: '',
        })
        const addEvent = (row: PeriodRow, event: Record<string, unknown>): void => {
          const changedStates = Array.isArray(event.changedStates) ? event.changedStates as string[] : []
          const errorStates = Array.isArray(event.errorStates) ? event.errorStates as string[] : []
          const counts = (event.counts ?? {}) as Record<string, number>
          row.runs += 1
          if (changedStates.length > 0 || countKeys.some((key) => (counts[key] ?? 0) > 0)) row.changed += 1
          if (errorStates.length > 0) row.errors += 1
          if (event.dryRun === true) row.dryRuns += 1
          else row.applyRuns += 1
          row.changedStates += changedStates.length
          row.errorStates += errorStates.length
          for (const key of countKeys) row.counts[key] = (row.counts[key] ?? 0) + (counts[key] ?? 0)
          if (typeof event.actorTokenId === 'string' && event.actorTokenId) row.actorTokenIds.add(event.actorTokenId)
          const ts = String(event.ts ?? '')
          if (!row.lastRunAt || ts > row.lastRunAt) {
            row.lastRunAt = ts
            row.lastEventId = String(event.id ?? '')
          }
        }
        const groupOf = (event: Record<string, unknown>): string => {
          if (compareGroup === 'trigger') return String(event.trigger ?? 'operator')
          if (compareGroup === 'token') return typeof event.actorTokenId === 'string' && event.actorTokenId ? event.actorTokenId : 'anonymous'
          return String(event.actor ?? 'operator')
        }
        const periodA = new Map<string, PeriodRow>()
        const periodB = new Map<string, PeriodRow>()
        const periodMaps: Array<Map<string, PeriodRow>> = multiPeriods.map(() => new Map())
        for (const event of collected) {
          const groupName = groupOf(event)
          const indexes = Array.isArray(event.periodIndexes) ? event.periodIndexes as number[] : []
          for (const index of indexes) {
            let map = periodMaps[index]
            if (!map) { map = new Map(); periodMaps[index] = map }
            let row = map.get(groupName)
            if (!row) { row = emptyRow(groupName); map.set(groupName, row) }
            addEvent(row, event)
          }
          if (event.inPeriodA === true) {
            let row = periodA.get(groupName)
            if (!row) { row = emptyRow(groupName); periodA.set(groupName, row) }
            addEvent(row, event)
          }
          if (event.inPeriodB === true) {
            let row = periodB.get(groupName)
            if (!row) { row = emptyRow(groupName); periodB.set(groupName, row) }
            addEvent(row, event)
          }
        }
        const groupNames = [...new Set([...periodA.keys(), ...periodB.keys(), ...periodMaps.flatMap((map) => [...map.keys()])])].sort((a, b) => {
          const ra = periodA.get(a)?.runs ?? 0
          const rb = periodA.get(b)?.runs ?? 0
          return rb - ra || a.localeCompare(b)
        })
        const metricKeys = ['runs', 'changed', 'errors', 'dryRuns', 'applyRuns', 'changedStates', 'errorStates', ...countKeys] as const
        const periodObject = (row: PeriodRow): Record<string, unknown> => ({
          runs: row.runs, changed: row.changed, errors: row.errors, dryRuns: row.dryRuns, applyRuns: row.applyRuns,
          changedStates: row.changedStates, errorStates: row.errorStates, ...row.counts,
          lastRunAt: row.lastRunAt || null, lastEventId: row.lastEventId || null,
        })
        const fromIso = new Date(Number(fromParsed.ms)).toISOString()
        const toIso = new Date(Number(toParsed.ms)).toISOString()
        const compareFromIso = new Date(Number(compareFromMs)).toISOString()
        const compareToIso = new Date(Number(compareToMs)).toISOString()
        const groupedLabel = compareGroup === 'actor' ? 'actor' : compareGroup
        const header = `${groupedLabel},actorTokenIds,periodA_from,periodA_to,periodB_from,periodB_to,periodA_runs,periodA_changed,periodA_errors,periodA_dryRuns,periodA_applyRuns,periodA_droppedEntries,periodB_runs,periodB_changed,periodB_errors,periodB_dryRuns,periodB_applyRuns,periodB_droppedEntries,delta_runs,delta_changed,delta_errors,delta_dryRuns,delta_applyRuns,delta_droppedEntries,periodA_lastRunAt,periodA_lastEventId,periodB_lastRunAt,periodB_lastEventId`
        for (const groupName of groupNames) {
          const a = periodA.get(groupName) ?? emptyRow(groupName)
          const b = periodB.get(groupName) ?? emptyRow(groupName)
          const tokens = [...new Set([...a.actorTokenIds, ...b.actorTokenIds])].sort().join(';')
          const metricOf = (row: PeriodRow, key: string): number => (key in row ? Number((row as unknown as Record<string, unknown>)[key] ?? 0) : Number(row.counts[key] ?? 0))
          const changes = metricKeys.filter((key) => metricOf(b, key) !== metricOf(a, key)).map((key) => ({ field: key, before: metricOf(a, key), after: metricOf(b, key), delta: metricOf(b, key) - metricOf(a, key) }))
          const periods = multiPeriods.map((period, index) => {
            const row = periodMaps[index]?.get(groupName) ?? emptyRow(groupName)
            return { label: period.label, from: period.fromIso, to: period.toIso, ...periodObject(row) }
          })
          const firstPeriod = periods[0] ?? periodObject(a)
          const lastPeriod = periods[periods.length - 1] ?? periodObject(b)
          const multiDelta: Record<string, number> = {}
          for (const key of metricKeys) multiDelta[key] = Math.round((Number((lastPeriod as Record<string, unknown>)[key] ?? 0) - Number((firstPeriod as Record<string, unknown>)[key] ?? 0)) * 100) / 100
          compareJsonRows.push({
            group: groupName,
            [groupedLabel]: groupName,
            actorTokenIds: tokens ? tokens.split(';') : [],
            periodA: periodObject(a),
            periodB: periodObject(b),
            periods,
            delta: multiDelta,
            changes,
          })
        }
        if (rawFormat === 'json') {
          res.setHeader('Content-Disposition', `attachment; filename="retention-audit-compare-${stamp}.json"`)
          sendRedactedJson(res, 200, {
            ok: true,
            format: 'json',
            mode: 'compare',
            groupBy: compareGroup,
            generatedAt,
            event: 'observability.retention.pruned',
            filters: filtersPayload,
            periods: { from: fromIso, to: toIso, compareFrom: compareFromIso, compareTo: compareToIso },
            periodList: multiPeriods.map((period) => ({ label: period.label, from: period.fromIso, to: period.toIso })),
            multiPeriod: parsedPeriods !== null,
            total: collected.length,
            rows: compareJsonRows,
            changesByActor: changesByActorAudit,
            events: collected,
          })
          return
        }
        if (rawFormat === 'xlsx') {
          const comparisonSheet: unknown[][] = [[header]]
          const groupChangesSheet: unknown[][] = [['group', 'groupBy', 'actorTokenIds', 'field', 'periodA', 'periodB', 'delta']]
          for (const row of compareJsonRows) {
            const a = row.periodA as Record<string, unknown>
            const b = row.periodB as Record<string, unknown>
            const d = row.delta as Record<string, number>
            const tokens = (row.actorTokenIds as string[]).join(';')
            comparisonSheet.push([
              row.group, tokens, fromIso, toIso, compareFromIso, compareToIso,
              a.runs, a.changed, a.errors, a.dryRuns, a.applyRuns, a.droppedEntries,
              b.runs, b.changed, b.errors, b.dryRuns, b.applyRuns, b.droppedEntries,
              d.runs, d.changed, d.errors, d.dryRuns, d.applyRuns, d.droppedEntries,
              a.lastRunAt ?? '', a.lastEventId ?? '', b.lastRunAt ?? '', b.lastEventId ?? '',
            ])
            for (const change of row.changes as Array<Record<string, unknown>>) {
              groupChangesSheet.push([row.group, compareGroup, tokens, change.field, change.before, change.after, change.delta])
            }
          }
          const actorSheet: unknown[][] = [['actor', 'actorTokenIds', 'runs', 'changed', 'errors', 'droppedEntries', 'periodA_runs', 'periodA_changed', 'periodA_errors', 'periodB_runs', 'periodB_changed', 'periodB_errors', 'delta_runs', 'delta_changed', 'delta_errors']]
          for (const row of changesByActorAudit) {
            const pa = row.periodA as Record<string, unknown>
            const pb = row.periodB as Record<string, unknown>
            const dl = row.delta as Record<string, unknown>
            actorSheet.push([row.actor, (row.actorTokenIds as string[]).join(';'), row.runs, row.changed, row.errors, row.droppedEntries, pa.runs, pa.changed, pa.errors, pb.runs, pb.changed, pb.errors, dl.runs, dl.changed, dl.errors])
          }
          const eventsSheet: unknown[][] = [['id', 'ts', 'actor', 'actorTokenId', 'trigger', 'dryRun', 'periodA', 'periodB', 'changedStates', 'droppedEntries', 'droppedFiles', 'droppedAlerts', 'droppedDeliveries', 'droppedRuns', 'droppedTasks', 'archivedTasks', 'archiveRotations', 'archiveRotatedFiles', 'orphanFiles', 'errorStates']]
          for (const event of collected) {
            const counts = (event.counts ?? {}) as Record<string, number>
            eventsSheet.push([event.id, event.ts, event.actor, event.actorTokenId ?? '', event.trigger, event.dryRun === true, event.inPeriodA === true, event.inPeriodB === true, Array.isArray(event.changedStates) ? (event.changedStates as string[]).join(';') : '', ...countKeys.map((key) => counts[key] ?? 0), Array.isArray(event.errorStates) ? (event.errorStates as string[]).join(';') : ''])
          }
          const periodsSheet: unknown[][] = [['period', 'from', 'to', 'group', 'runs', 'changed', 'errors', 'dryRuns', 'applyRuns', 'changedStates', 'errorStates', 'droppedEntries']]
          for (const row of compareJsonRows) {
            for (const period of row.periods as Array<Record<string, unknown>>) {
              periodsSheet.push([period.label, period.from, period.to, row.group, period.runs, period.changed, period.errors, period.dryRuns, period.applyRuns, period.changedStates, period.errorStates, period.droppedEntries])
            }
          }
          const compareTrendSheet = retentionAuditPeriodsTrendSheet(compareJsonRows, multiPeriods.map((period) => period.label))
          const workbook = buildRetentionAuditXlsx([
            { name: 'Comparison', rows: [[`Retention audit compare (${compareGroup})`, `Period A ${fromIso}..${toIso}`, ...(parsedPeriods ? [`${multiPeriods.length} periods`] : [`Period B ${compareFromIso}..${compareToIso}`])], [], ...comparisonSheet] },
            { name: 'Periods', rows: periodsSheet },
            compareTrendSheet,
            { name: 'Changes by Group', rows: groupChangesSheet },
            { name: 'Changes by Actor', rows: actorSheet },
            { name: 'Events', rows: eventsSheet },
          ])
          res.status(200)
            .setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')
            .setHeader('Content-Disposition', `attachment; filename="retention-audit-compare-${stamp}.xlsx"`)
            .setHeader('Cache-Control', 'no-store')
            .send(workbook)
          return
        }
        const csvHeader = parsedPeriods ? `${header},periods_json` : header
        const rows = compareJsonRows.map((row) => {
          const a = row.periodA as Record<string, unknown>
          const b = row.periodB as Record<string, unknown>
          const d = row.delta as Record<string, number>
          const tokens = (row.actorTokenIds as string[]).join(';')
          const base = [
            row.group, tokens, fromIso, toIso, compareFromIso, compareToIso,
            a.runs, a.changed, a.errors, a.dryRuns, a.applyRuns, a.droppedEntries,
            b.runs, b.changed, b.errors, b.dryRuns, b.applyRuns, b.droppedEntries,
            d.runs, d.changed, d.errors, d.dryRuns, d.applyRuns, d.droppedEntries,
            a.lastRunAt ?? '', a.lastEventId ?? '', b.lastRunAt ?? '', b.lastEventId ?? '',
          ]
          if (parsedPeriods) base.push(JSON.stringify(row.periods))
          return base.map(csvCell).join(',')
        })
        res.status(200)
          .setHeader('Content-Type', 'text/csv; charset=utf-8')
          .setHeader('Content-Disposition', `attachment; filename="retention-audit-compare-${stamp}.csv"`)
          .setHeader('Cache-Control', 'no-store')
          .send(`${[csvHeader, ...rows].join('\r\n')}\r\n`)
        return
      }
      if (summaryMode) {
        const byGroup = new Map<string, {
          group: string
          actor: string
          runs: number
          changed: number
          errors: number
          dryRuns: number
          applyRuns: number
          changedStates: number
          errorStates: number
          counts: Record<string, number>
          lastRunAt: string
          lastEventId: string
        }>()
        const countKeys = countKeysAudit
        for (const event of collected) {
          const groupName = summaryMode === 'trigger' ? String(event.trigger ?? 'operator')
            : summaryMode === 'token' ? (typeof event.actorTokenId === 'string' && event.actorTokenId ? event.actorTokenId : 'anonymous')
              : String(event.actor ?? 'operator')
          let row = byGroup.get(groupName)
          if (!row) {
            row = {
              group: groupName, actor: groupName, runs: 0, changed: 0, errors: 0, dryRuns: 0, applyRuns: 0, changedStates: 0, errorStates: 0,
              counts: Object.fromEntries(countKeys.map((key) => [key, 0])), lastRunAt: '', lastEventId: '',
            }
            byGroup.set(groupName, row)
          }
          const changedStates = Array.isArray(event.changedStates) ? event.changedStates as string[] : []
          const errorStates = Array.isArray(event.errorStates) ? event.errorStates as string[] : []
          const counts = (event.counts ?? {}) as Record<string, number>
          row.runs += 1
          if (changedStates.length > 0 || countKeys.some((key) => (counts[key] ?? 0) > 0)) row.changed += 1
          if (errorStates.length > 0) row.errors += 1
          if (event.dryRun === true) row.dryRuns += 1
          else row.applyRuns += 1
          row.changedStates += changedStates.length
          row.errorStates += errorStates.length
          for (const key of countKeys) row.counts[key] = (row.counts[key] ?? 0) + (counts[key] ?? 0)
          const ts = String(event.ts ?? '')
          if (!row.lastRunAt || ts > row.lastRunAt) {
            row.lastRunAt = ts
            row.lastEventId = String(event.id ?? '')
          }
        }
        const groupRows = [...byGroup.values()].sort((a, b) => b.runs - a.runs || a.group.localeCompare(b.group))
        const label = summaryMode === 'actor' ? 'actor' : summaryMode
        if (rawFormat === 'json') {
          res.setHeader('Content-Disposition', `attachment; filename="retention-audit-${label}-${stamp}.json"`)
          sendRedactedJson(res, 200, {
            ok: true, format: 'json', mode: 'summary', groupBy: summaryMode, generatedAt, event: 'observability.retention.pruned', filters: filtersPayload,
            total: collected.length,
            rows: groupRows.map((row) => ({
              group: row.group, actor: row.actor, runs: row.runs, changed: row.changed, errors: row.errors, dryRuns: row.dryRuns, applyRuns: row.applyRuns,
              changedStates: row.changedStates, errorStates: row.errorStates, ...row.counts, lastRunAt: row.lastRunAt || null, lastEventId: row.lastEventId || null,
              changes: Object.entries(row.counts).filter(([, value]) => value > 0).map(([field, value]) => ({ field, value })),
            })),
            changesByActor: changesByActorAudit,
            events: collected,
          })
          return
        }
        if (rawFormat === 'xlsx') {
          const header = `${label},runs,changed,errors,dryRuns,applyRuns,changedStates,errorStates,droppedEntries,droppedFiles,droppedAlerts,droppedDeliveries,droppedRuns,droppedTasks,archivedTasks,archiveRotations,archiveRotatedFiles,orphanFiles,lastRunAt,lastEventId`
          const sheetRows: unknown[][] = [[header]]
          for (const row of groupRows) sheetRows.push([row.group, row.runs, row.changed, row.errors, row.dryRuns, row.applyRuns, row.changedStates, row.errorStates, ...countKeys.map((key) => row.counts[key] ?? 0), row.lastRunAt, row.lastEventId])
          const actorSheet: unknown[][] = [['actor', 'actorTokenIds', 'runs', 'changed', 'errors', 'droppedEntries']]
          for (const row of changesByActorAudit) actorSheet.push([row.actor, (row.actorTokenIds as string[]).join(';'), row.runs, row.changed, row.errors, row.droppedEntries])
          const workbook = buildRetentionAuditXlsx([
            { name: `Summary by ${label}`, rows: sheetRows },
            retentionAuditTrendSheet([...collected].sort((a, b) => String(a.ts ?? '').localeCompare(String(b.ts ?? '')))),
            { name: 'Changes by Actor', rows: actorSheet },
          ])
          res.status(200)
            .setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')
            .setHeader('Content-Disposition', `attachment; filename="retention-audit-${label}-${stamp}.xlsx"`)
            .setHeader('Cache-Control', 'no-store')
            .send(workbook)
          return
        }
        const header = `${label},runs,changed,errors,dryRuns,applyRuns,changedStates,errorStates,droppedEntries,droppedFiles,droppedAlerts,droppedDeliveries,droppedRuns,droppedTasks,archivedTasks,archiveRotations,archiveRotatedFiles,orphanFiles,lastRunAt,lastEventId`
        const rows = groupRows.map((row) => [
          row.group, row.runs, row.changed, row.errors, row.dryRuns, row.applyRuns, row.changedStates, row.errorStates,
          ...countKeys.map((key) => row.counts[key] ?? 0),
          row.lastRunAt, row.lastEventId,
        ].map(csvCell).join(','))
        res.status(200)
          .setHeader('Content-Type', 'text/csv; charset=utf-8')
          .setHeader('Content-Disposition', `attachment; filename="retention-audit-${label}s-${stamp}.csv"`)
          .setHeader('Cache-Control', 'no-store')
          .send(`${[header, ...rows].join('\r\n')}\r\n`)
        return
      }
      if (rawFormat) {
        if (rawFormat === 'ndjson') {
          const lines = collected.map((event) => JSON.stringify(event))
          res.status(200)
            .setHeader('Content-Type', 'application/x-ndjson; charset=utf-8')
            .setHeader('Content-Disposition', `attachment; filename="retention-audit-${stamp}.ndjson"`)
            .setHeader('Cache-Control', 'no-store')
            .send(lines.length > 0 ? `${lines.join('\n')}\n` : '')
          return
        }
        if (rawFormat === 'csv') {
          const header = 'id,ts,actor,actorTokenId,dryRun,changedStates,droppedEntries,droppedFiles,droppedAlerts,droppedDeliveries,droppedRuns,droppedTasks,archivedTasks,archiveRotations,archiveRotatedFiles,orphanFiles,errorStates,description'
          const rows = collected.map((event) => {
            const counts = (event.counts ?? {}) as Record<string, number>
            return [
              event.id,
              event.ts,
              event.actor,
              event.actorTokenId ?? '',
              event.dryRun === true ? 'true' : 'false',
              Array.isArray(event.changedStates) ? event.changedStates.join(';') : '',
              counts.droppedEntries ?? 0,
              counts.droppedFiles ?? 0,
              counts.droppedAlerts ?? 0,
              counts.droppedDeliveries ?? 0,
              counts.droppedRuns ?? 0,
              counts.droppedTasks ?? 0,
              counts.archivedTasks ?? 0,
              counts.archiveRotations ?? 0,
              counts.archiveRotatedFiles ?? 0,
              counts.orphanFiles ?? 0,
              Array.isArray(event.errorStates) ? event.errorStates.join(';') : '',
              event.description ?? '',
            ].map(csvCell).join(',')
          })
          res.status(200)
            .setHeader('Content-Type', 'text/csv; charset=utf-8')
            .setHeader('Content-Disposition', `attachment; filename="retention-audit-${stamp}.csv"`)
            .setHeader('Cache-Control', 'no-store')
            .send(`${[header, ...rows].join('\r\n')}\r\n`)
          return
        }
        if (rawFormat === 'xlsx') {
          const eventsSheet: unknown[][] = [['id', 'ts', 'actor', 'actorTokenId', 'trigger', 'dryRun', 'changedStates', 'droppedEntries', 'droppedFiles', 'droppedAlerts', 'droppedDeliveries', 'droppedRuns', 'droppedTasks', 'archivedTasks', 'archiveRotations', 'archiveRotatedFiles', 'orphanFiles', 'errorStates', 'description']]
          for (const event of collected) {
            const counts = (event.counts ?? {}) as Record<string, number>
            eventsSheet.push([event.id, event.ts, event.actor, event.actorTokenId ?? '', event.trigger, event.dryRun === true, Array.isArray(event.changedStates) ? (event.changedStates as string[]).join(';') : '', ...countKeysAudit.map((key) => counts[key] ?? 0), Array.isArray(event.errorStates) ? (event.errorStates as string[]).join(';') : '', event.description ?? ''])
          }
          const actorSheet: unknown[][] = [['actor', 'actorTokenIds', 'runs', 'changed', 'errors', 'droppedEntries']]
          for (const row of changesByActorAudit) actorSheet.push([row.actor, (row.actorTokenIds as string[]).join(';'), row.runs, row.changed, row.errors, row.droppedEntries])
          const workbook = buildRetentionAuditXlsx([
            { name: 'Audit Events', rows: eventsSheet },
            retentionAuditTrendSheet([...collected].sort((a, b) => String(a.ts ?? '').localeCompare(String(b.ts ?? '')))),
            { name: 'Changes by Actor', rows: actorSheet },
            { name: 'Changes', rows: [['field', 'value'], ...changesByActorAudit.map((row: any) => [row.actor, JSON.stringify(row)])] },
          ])
          res.status(200)
            .setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')
            .setHeader('Content-Disposition', `attachment; filename="retention-audit-${stamp}.xlsx"`)
            .setHeader('Cache-Control', 'no-store')
            .send(workbook)
          return
        }
        res.setHeader('Content-Disposition', `attachment; filename="retention-audit-${stamp}.json"`)
        sendRedactedJson(res, 200, {
          ok: true,
          format: 'json',
          generatedAt,
          event: 'observability.retention.pruned',
          filters: filtersPayload,
          total,
          count: total,
          changesByActor: changesByActorAudit,
          events: collected,
          pagination: {
            mode: 'export',
            direction: null,
            page: 1,
            limit: total,
            total,
            pages: 1,
            returned: total,
            hasMore: false,
            hasPrevious: false,
            nextCursor: null,
            prevCursor: null,
          },
        })
        return
      }
      let slice: Array<Record<string, unknown>>
      let sliceStart = 0
      let hasMore = false
      let hasPrevious = false
      if (cursorAnchor && cursorDirection) {
        const anchor = cursorAnchor
        const eligible = cursorDirection === 'before'
          ? collected.filter((event) => compareRetentionAuditNewer(anchorOf(event), anchor) < 0)
          : collected.filter((event) => compareRetentionAuditNewer(anchorOf(event), anchor) > 0)
        slice = cursorDirection === 'before' ? eligible.slice(0, limit) : eligible.slice(-limit)
        if (slice.length > 0) {
          sliceStart = Math.max(0, collected.indexOf(slice[0]!))
          const firstAnchor = anchorOf(slice[0]!)
          const lastAnchor = anchorOf(slice[slice.length - 1]!)
          hasMore = collected.some((event) => compareRetentionAuditNewer(lastAnchor, anchorOf(event)) > 0)
          hasPrevious = collected.some((event) => compareRetentionAuditNewer(anchorOf(event), firstAnchor) > 0)
        }
      } else {
        sliceStart = (page - 1) * limit
        slice = collected.slice(sliceStart, sliceStart + limit)
        hasMore = sliceStart + slice.length < total
        hasPrevious = page > 1
      }
      const pages = Math.max(1, Math.ceil(total / limit))
      const currentPage = cursorAnchor ? Math.floor(sliceStart / limit) + 1 : page
      const nextCursor = slice.length > 0 && hasMore
        ? encodeRetentionAuditCursor(filterContext.hash, anchorOf(slice[slice.length - 1]!))
        : null
      const prevCursor = slice.length > 0 && hasPrevious
        ? encodeRetentionAuditCursor(filterContext.hash, anchorOf(slice[0]!))
        : null
      sendRedactedJson(res, 200, {
        ok: true,
        generatedAt,
        event: 'observability.retention.pruned',
        filters: filtersPayload,
        events: slice,
        pagination: {
          mode: cursorAnchor ? 'cursor' : 'page',
          direction: cursorDirection,
          page: currentPage,
          limit,
          total,
          pages,
          returned: slice.length,
          hasMore,
          hasPrevious,
          nextCursor,
          prevCursor,
        },
      })
    } catch (error: any) {
      sendRedactedJson(res, 500, { ok: false, error: describeError(error) })
    }
  })
}
