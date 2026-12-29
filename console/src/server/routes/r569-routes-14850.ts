/* R569: route group moved out of server.ts; registered during app creation. */
import type { Express } from 'express'
import type { AuthenticatedCaller } from '../../../server.js'
import type { Request, Response, RequestHandler, NextFunction } from 'express'

export interface R569Deps {
  app?: Express
  RETENTION_PRUNE_ALARM_STATE_FILE: any
  RETENTION_STATE_LIMIT_FIELDS: any
  RETENTION_STATE_NAMES: any
  buildRetentionScheduleAlarm: any
  defaultSlaTemplate: any
  describeError: any
  getRetentionScheduleConfig: any
  join: any
  readRetentionAlarmState: any
  readRetentionPruneScheduleState: any
  readRetentionScheduleHistory: any
  requireOperatorRole: any
  requireScope: any
  retentionMergeStateLimits: any
  retentionPolicyPreview: any
  retentionPruneScheduleStatus: any
  retentionScheduleAlarmFingerprint: any
  retentionScheduleConfigView: any
  retentionScheduleDiff: any
  retentionSchedulePreviewHash: any
  sendRedactedJson: any
  slaDelivery: any
  stores: import('../../../agent-env-mcp-server/src/runtime.js').UnifiedStores
  syncRetentionScheduleAlarm: any
  validateRetentionSchedulePatch: any
  writeFileAtomic: any
}

export function register(app: Express, deps: R569Deps): void {
  const {
    RETENTION_PRUNE_ALARM_STATE_FILE,
    RETENTION_STATE_LIMIT_FIELDS,
    RETENTION_STATE_NAMES,
    buildRetentionScheduleAlarm,
    defaultSlaTemplate,
    describeError,
    getRetentionScheduleConfig,
    join,
    readRetentionAlarmState,
    readRetentionPruneScheduleState,
    readRetentionScheduleHistory,
    requireOperatorRole,
    requireScope,
    retentionMergeStateLimits,
    retentionPolicyPreview,
    retentionPruneScheduleStatus,
    retentionScheduleAlarmFingerprint,
    retentionScheduleConfigView,
    retentionScheduleDiff,
    retentionSchedulePreviewHash,
    sendRedactedJson,
    slaDelivery,
    stores,
    syncRetentionScheduleAlarm,
    validateRetentionSchedulePatch,
    writeFileAtomic,
  } = deps

  app.get('/api/observability/retention/schedule', requireScope('traces:read'), requireOperatorRole, async (_req, res) => {
    try {
      await syncRetentionScheduleAlarm(Date.now()).catch(() => null)
      const schedule = await retentionPruneScheduleStatus()
      sendRedactedJson(res, 200, {
        ok: true,
        config: retentionScheduleConfigView(getRetentionScheduleConfig()),
        schedule,
        alarm: schedule.alarm,
        history: await readRetentionScheduleHistory(),
      })
    } catch (error: any) {
      sendRedactedJson(res, 500, { ok: false, error: describeError(error) })
    }
  })
  app.get('/api/observability/retention/schedule/history', requireScope('traces:read'), requireOperatorRole, async (_req, res) => {
    try {
      const history = await readRetentionScheduleHistory(50)
      sendRedactedJson(res, 200, { ok: true, history })
    } catch (error: any) {
      sendRedactedJson(res, 500, { ok: false, error: describeError(error) })
    }
  })
  // R543: approval history with operator comments.
  app.get('/api/observability/retention/schedule/approvals', requireScope('traces:read'), requireOperatorRole, async (_req, res) => {
    try {
      const history = await readRetentionScheduleHistory(100)
      const approvals = history.map((entry: any) => ({
        eventId: entry.eventId, name: entry.name, at: entry.ts, ts: entry.ts,
        actor: entry.actor, actorTokenId: entry.actorTokenId,
        comment: entry.comment ?? null, changed: entry.changed, trigger: entry.trigger,
        approved: entry.name === 'observability.retention.schedule.bulk_approved' || entry.name === 'observability.retention.schedule.updated' || entry.name === 'observability.retention.schedule.restored',
        restorable: entry.restorable, before: entry.before, after: entry.after,
      }))
      sendRedactedJson(res, 200, { ok: true, approvals, history })
    } catch (error: any) {
      sendRedactedJson(res, 500, { ok: false, error: describeError(error) })
    }
  })
  // R543: differential merge of per-state limits (null deletes a field).
  app.post('/api/observability/retention/schedule/state-limits/merge', requireScope('traces:read'), requireOperatorRole, async (req, res) => {
    try {
      const body = req.body && typeof req.body === 'object' && !Array.isArray(req.body) ? req.body as Record<string, unknown> : null
      if (!body || body.stateLimits === undefined) {
        sendRedactedJson(res, 400, { ok: false, code: 'INVALID_RETENTION_SCHEDULE_STATE_LIMITS', error: 'INVALID_RETENTION_SCHEDULE_STATE_LIMITS' })
        return
      }
      const current = getRetentionScheduleConfig()
      const patch = body.changes && typeof body.changes === 'object' && !Array.isArray(body.changes) ? body.changes as Record<string, unknown> : body
      const mergeMode = patch.stateLimitsMerge ?? patch.mergeStateLimits ?? 'merge'
      const merged = retentionMergeStateLimits(current.stateLimits, patch.stateLimits, mergeMode)
      if (!merged.ok) {
        sendRedactedJson(res, 400, { ok: false, code: merged.code, error: merged.code })
        return
      }
      const before = JSON.stringify(current.stateLimits)
      const after = JSON.stringify(merged.stateLimits)
      const perStateDelta: Record<string, unknown> = {}
      for (const state of RETENTION_STATE_NAMES) {
        const a = current.stateLimits[state] ?? {}; const b = merged.stateLimits[state] ?? {}
        const changedFields: Record<string, unknown> = {}
        for (const field of RETENTION_STATE_LIMIT_FIELDS) {
          if (JSON.stringify((a as Record<string, unknown>)[field] ?? null) !== JSON.stringify((b as Record<string, unknown>)[field] ?? null)) changedFields[field] = { before: (a as Record<string, unknown>)[field] ?? null, after: (b as Record<string, unknown>)[field] ?? null }
        }
        if (Object.keys(changedFields).length > 0) perStateDelta[state] = changedFields
      }
      sendRedactedJson(res, 200, {
        ok: true, merge: true, stateLimits: merged.stateLimits, delta: perStateDelta,
        changed: before !== after, current: current.stateLimits, effectiveLimits: retentionPolicyPreview({ ...current, stateLimits: merged.stateLimits }),
      })
    } catch (error: any) {
      sendRedactedJson(res, 500, { ok: false, error: describeError(error) })
    }
  })
  // R542: alarm deliveries, retries and level-2 escalation.
  app.get('/api/observability/retention/schedule/alarm/deliveries', requireScope('traces:read'), requireOperatorRole, async (_req, res) => {
    try {
      const history = (await slaDelivery.history()).filter((record: any) => record.event === 'retention_schedule_alarm' || record.event === 'retention_schedule_alarm_level2' || record.event === 'retention_schedule_alarm_level3').slice(-100).reverse()
      const queue = await slaDelivery.queueStatus(200)
      const isAlarm = (job: { event: string }): boolean => job.event === 'retention_schedule_alarm' || job.event === 'retention_schedule_alarm_level2' || job.event === 'retention_schedule_alarm_level3'
      const queued = queue.queued.filter(isAlarm)
      const deadLetters = queue.deadLetters.filter(isAlarm)
      const actions = queue.history.filter((entry: any) => entry.event === 'retention_schedule_alarm' || entry.event === 'retention_schedule_alarm_level2' || entry.event === 'retention_schedule_alarm_level3')
      const alarmState = await readRetentionAlarmState()
      sendRedactedJson(res, 200, {
        ok: true,
        generatedAt: new Date().toISOString(),
        deliveries: history,
        queued,
        deadLetters,
        actions,
        counts: { deliveries: history.length, queued: queued.length, deadLetters: deadLetters.length, retries: queue.metrics.manualRetries, attempts: queue.metrics.attempts, delivered: queue.metrics.delivered, deadLettered: queue.metrics.deadLettered },
        metrics: queue.metrics,
        limits: queue.limits,
        alarm: {
          active: alarmState.active === true,
          fingerprint: typeof alarmState.fingerprint === 'string' ? alarmState.fingerprint : null,
          notifiedAt: typeof alarmState.notifiedAt === 'string' ? alarmState.notifiedAt : null,
          level2Notified: alarmState.level2Notified === true,
          level2At: typeof alarmState.level2At === 'string' ? alarmState.level2At : null,
          level2EventId: typeof alarmState.level2EventId === 'string' ? alarmState.level2EventId : null,
          level2Deliveries: typeof alarmState.level2Deliveries === 'number' ? alarmState.level2Deliveries : 0,
          level3Notified: alarmState.level3Notified === true,
          level3At: typeof alarmState.level3At === 'string' ? alarmState.level3At : null,
          level3EventId: typeof alarmState.level3EventId === 'string' ? alarmState.level3EventId : null,
          level3Deliveries: typeof alarmState.level3Deliveries === 'number' ? alarmState.level3Deliveries : 0,
          escalationLevel: alarmState.level3Notified === true ? 3 : alarmState.level2Notified === true ? 2 : alarmState.notifiedAt ? 1 : 0,
        },
      })
    } catch (error: any) {
      sendRedactedJson(res, 500, { ok: false, error: describeError(error) })
    }
  })
  app.get('/api/observability/retention/schedule/alarm', requireScope('traces:read'), requireOperatorRole, async (_req, res) => {
    try {
      await syncRetentionScheduleAlarm(Date.now()).catch(() => null)
      const schedule = await retentionPruneScheduleStatus()
      const queue = await slaDelivery.queueStatus(100)
      const isAlarm = (job: { event: string }): boolean => job.event === 'retention_schedule_alarm' || job.event === 'retention_schedule_alarm_level2' || job.event === 'retention_schedule_alarm_level3'
      sendRedactedJson(res, 200, {
        ok: true,
        alarm: schedule.alarm,
        config: retentionScheduleConfigView(getRetentionScheduleConfig()),
        deliveries: (await slaDelivery.history()).filter((record: any) => record.event === 'retention_schedule_alarm' || record.event === 'retention_schedule_alarm_level2' || record.event === 'retention_schedule_alarm_level3').slice(-50).reverse(),
        queued: queue.queued.filter(isAlarm),
        deadLetters: queue.deadLetters.filter(isAlarm),
      })
    } catch (error: any) {
      sendRedactedJson(res, 500, { ok: false, error: describeError(error) })
    }
  })
  app.post('/api/observability/retention/schedule/alarm/escalate', requireScope('traces:read'), requireOperatorRole, async (req, res) => {
    try {
      const caller = (req as unknown as Request & { caller?: AuthenticatedCaller }).caller
      const actor = caller?.label ?? 'operator'
      const actorTokenId = caller?.tokenId ?? null
      const body = req.body && typeof req.body === 'object' && !Array.isArray(req.body) ? req.body as Record<string, unknown> : {}
      const requestedLevel = body.level === 3 || body.level === '3' || body.forceLevel3 === true ? 3 : 2
      const result = await syncRetentionScheduleAlarm(Date.now(), { forceLevel2: requestedLevel >= 2, ...(requestedLevel === 3 ? { forceLevel3: true } : {}), level: requestedLevel, actor, actorTokenId })
      if (result.active !== true) {
        sendRedactedJson(res, 409, { ok: false, code: 'RETENTION_SCHEDULE_ALARM_NOT_ACTIVE', error: 'RETENTION_SCHEDULE_ALARM_NOT_ACTIVE' })
        return
      }
      const schedule = await retentionPruneScheduleStatus()
      sendRedactedJson(res, 200, { ok: true, ...result, alarm: schedule.alarm })
    } catch (error: any) {
      sendRedactedJson(res, 500, { ok: false, error: describeError(error) })
    }
  })
  // R544: operator alarm acknowledgement (audited, no duplicate ack for the same fingerprint).
  app.post('/api/observability/retention/schedule/alarm/ack', requireScope('traces:read'), requireOperatorRole, async (req, res) => {
    try {
      const caller = (req as unknown as Request & { caller?: AuthenticatedCaller }).caller
      const actor = caller?.label ?? 'operator'
      const actorTokenId = caller?.tokenId ?? null
      const body = req.body && typeof req.body === 'object' && !Array.isArray(req.body) ? req.body as Record<string, unknown> : {}
      const noteRaw = body.note ?? body.comment
      if (noteRaw !== undefined && (typeof noteRaw !== 'string' || noteRaw.length > 300 || /[\u0000-\u001f\u007f]/.test(noteRaw))) {
        sendRedactedJson(res, 400, { ok: false, code: 'INVALID_RETENTION_SCHEDULE_ACK_NOTE', error: 'INVALID_RETENTION_SCHEDULE_ACK_NOTE' })
        return
      }
      const note = typeof noteRaw === 'string' ? noteRaw.trim() : ''
      const nowMs = Date.now()
      const config = getRetentionScheduleConfig()
      const persisted = await readRetentionPruneScheduleState()
      const alarm = buildRetentionScheduleAlarm(persisted, config, nowMs)
      if (alarm.active !== true) {
        sendRedactedJson(res, 409, { ok: false, code: 'RETENTION_SCHEDULE_ALARM_NOT_ACTIVE', error: 'RETENTION_SCHEDULE_ALARM_NOT_ACTIVE' })
        return
      }
      const fingerprint = retentionScheduleAlarmFingerprint(alarm)
      const previous = await readRetentionAlarmState()
      if (previous.active === true && previous.acknowledged === true && previous.ackFingerprint === fingerprint) {
        sendRedactedJson(res, 409, { ok: false, code: 'RETENTION_SCHEDULE_ALARM_ALREADY_ACKNOWLEDGED', error: 'RETENTION_SCHEDULE_ALARM_ALREADY_ACKNOWLEDGED', acknowledgedAt: previous.ackedAt ?? null, acknowledgedBy: previous.ackedBy ?? null })
        return
      }
      const at = new Date(nowMs).toISOString()
      const escalationLevel = previous.level3Notified === true && previous.level3Fingerprint === fingerprint ? 3 : previous.level2Notified === true && previous.level2Fingerprint === fingerprint ? 2 : previous.notifiedAt ? 1 : 0
      let eventId: string | null = null
      try {
        const event = await stores.events.record({
          name: 'observability.retention.schedule.alarm.acked', ownerId: null, ts: at,
          data: { actor, actorTokenId: actorTokenId ?? 'none', trigger: 'operator', fingerprint: fingerprint ?? 'none', escalationLevel, level3Notified: previous.level3Notified === true ? 'true' : 'false', note: note.slice(0, 200), codes: (Array.isArray(alarm.codes) ? alarm.codes as string[] : []).join(',') },
        })
        eventId = typeof event.id === 'string' ? event.id : null
      } catch { /* ack succeeds even if audit storage fails */ }
      const nextState: Record<string, unknown> = {
        ...previous, version: 1, active: true, fingerprint,
        acknowledged: true, ackFingerprint: fingerprint, ackedAt: at, ackedBy: actor, ackedByTokenId: actorTokenId, ackNote: note || null, ackedEventId: eventId,
        escalationLevel,
      }
      await writeFileAtomic(join(stores.config.home, RETENTION_PRUNE_ALARM_STATE_FILE), `${JSON.stringify(nextState, null, 2)}\n`, { mode: 0o600 }).catch(() => undefined)
      const schedule = await retentionPruneScheduleStatus()
      sendRedactedJson(res, 200, { ok: true, acknowledged: true, acknowledgedAt: at, acknowledgedBy: actor, acknowledgedByTokenId: actorTokenId, note: note || null, escalationLevel, fingerprint, eventId, event: 'observability.retention.schedule.alarm.acked', alarm: schedule.alarm, schedule })
    } catch (error: any) {
      sendRedactedJson(res, 500, { ok: false, error: describeError(error) })
    }
  })
  app.post('/api/observability/retention/schedule/alarm/retry/:id', requireScope('traces:read'), requireOperatorRole, async (req, res) => {
    try {
      const id = typeof req.params.id === 'string' ? req.params.id.trim() : ''
      if (!id || !/^[A-Za-z0-9_.:-]{1,200}$/.test(id)) {
        sendRedactedJson(res, 400, { ok: false, code: 'INVALID_DELIVERY_JOB_ID', error: 'INVALID_DELIVERY_JOB_ID' })
        return
      }
      const result = await slaDelivery.retry(id)
      if (!result.ok) {
        sendRedactedJson(res, 404, { ok: false, code: result.code, error: result.code })
        return
      }
      sendRedactedJson(res, 200, { ok: true, id, record: result.record, job: result.job, queue: { counts: result.queue.counts } })
    } catch (error: any) {
      sendRedactedJson(res, 500, { ok: false, error: describeError(error) })
    }
  })
  app.post('/api/observability/retention/schedule/alarm/retry', requireScope('traces:read'), requireOperatorRole, async (req, res) => {
    try {
      const body = req.body && typeof req.body === 'object' && !Array.isArray(req.body) ? req.body as Record<string, unknown> : {}
      const queue = await slaDelivery.queueStatus(200)
      const isAlarm = (job: { event: string }): boolean => job.event === 'retention_schedule_alarm' || job.event === 'retention_schedule_alarm_level2' || job.event === 'retention_schedule_alarm_level3'
      const ids = typeof body.id === 'string' && body.id.trim()
        ? [body.id.trim()]
        : [...queue.deadLetters.filter(isAlarm), ...queue.queued.filter(isAlarm)].slice(0, 10).map((job) => job.id)
      const retried: Array<Record<string, unknown>> = []
      for (const id of ids) {
        if (!/^[A-Za-z0-9_.:-]{1,200}$/.test(id)) continue
        const result = await slaDelivery.retry(id)
        retried.push(result.ok ? { id, ok: true, outcome: result.record.outcome, jobStatus: result.job.status, attempts: result.job.attempts } : { id, ok: false, code: result.code })
      }
      sendRedactedJson(res, 200, { ok: true, requested: ids.length, retried })
    } catch (error: any) {
      sendRedactedJson(res, 500, { ok: false, error: describeError(error) })
    }
  })
  app.get('/api/observability/retention/schedule/alarm/templates', requireScope('traces:read'), requireOperatorRole, async (_req, res) => {
    try {
      const config = getRetentionScheduleConfig()
      sendRedactedJson(res, 200, {
        ok: true,
        templates: {
          webhook: config.alarmChannelTemplates.webhook || null,
          paging: config.alarmChannelTemplates.paging || null,
          defaultWebhook: defaultSlaTemplate('webhook', 'retention_schedule_alarm'),
          defaultPaging: defaultSlaTemplate('paging', 'retention_schedule_alarm'),
          defaultWebhookLevel2: defaultSlaTemplate('webhook', 'retention_schedule_alarm_level2'),
          defaultPagingLevel2: defaultSlaTemplate('paging', 'retention_schedule_alarm_level2'),
          defaultWebhookLevel3: defaultSlaTemplate('webhook', 'retention_schedule_alarm_level3'),
          defaultPagingLevel3: defaultSlaTemplate('paging', 'retention_schedule_alarm_level3'),
          rules: config.alarmTemplateRules,
        },
        quietWindows: config.alarmQuietWindows,
        escalationWindows: config.alarmEscalationWindows,
        level3Intervals: config.alarmLevel3Intervals,
        placeholders: ['alarmCodes', 'codes', 'alarmReasons', 'reasons', 'level', 'severity', 'lastStatus', 'lastRunAt', 'thresholdIntervals', 'missedIntervals', 'escalationIntervals', 'auditLink', 'link', 'fingerprint'],
      })
    } catch (error: any) {
      sendRedactedJson(res, 500, { ok: false, error: describeError(error) })
    }
  })
  // R542: schedule diff preview and bulk approval (multiple changes applied atomically).
  app.post('/api/observability/retention/schedule/preview', requireScope('traces:read'), requireOperatorRole, async (req, res) => {
    try {
      const body = req.body && typeof req.body === 'object' && !Array.isArray(req.body) ? req.body as Record<string, unknown> : null
      if (!body) {
        sendRedactedJson(res, 400, { ok: false, code: 'INVALID_RETENTION_SCHEDULE_PAYLOAD', error: 'INVALID_RETENTION_SCHEDULE_PAYLOAD' })
        return
      }
      const current = getRetentionScheduleConfig()
      const patch = body.changes && typeof body.changes === 'object' && !Array.isArray(body.changes) ? body.changes as Record<string, unknown> : body
      const validated = validateRetentionSchedulePatch(current, patch)
      if (!validated.ok) {
        sendRedactedJson(res, 400, { ok: false, code: validated.code, error: validated.error, ...(validated.conflicts ? { conflicts: validated.conflicts } : {}) })
        return
      }
      const diff = retentionScheduleDiff(current, validated.next, validated.changed)
      sendRedactedJson(res, 200, {
        ok: true, preview: true, saved: false, changed: validated.changed, changes: diff, diff,
        previewHash: retentionSchedulePreviewHash(current, validated.next), requiresApproval: true,
        current: retentionScheduleConfigView(current), next: retentionScheduleConfigView(validated.next),
        windows: validated.next.windows, stateLimits: validated.next.stateLimits,
        effectiveLimits: retentionPolicyPreview(validated.next),
      })
    } catch (error: any) {
      sendRedactedJson(res, 500, { ok: false, error: describeError(error) })
    }
  })
}
