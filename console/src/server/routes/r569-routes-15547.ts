/* R569: route group moved out of server.ts; registered during app creation. */
import type { Express } from 'express'
import type { AuthenticatedCaller } from '../../../server.js'
import type { Request, Response, RequestHandler, NextFunction } from 'express'

export interface R569Deps {
  app?: Express
  describeError: any
  executeRetentionPruneRun: any
  handleRetentionScheduleRestore: any
  readRetentionScheduleHistory: any
  requireOperatorRole: any
  requireScope: any
  retentionPruneScheduleStatus: any
  sendRedactedJson: any
}

export function register(app: Express, deps: R569Deps): void {
  const {
    describeError,
    executeRetentionPruneRun,
    handleRetentionScheduleRestore,
    readRetentionScheduleHistory,
    requireOperatorRole,
    requireScope,
    retentionPruneScheduleStatus,
    sendRedactedJson,
  } = deps

  app.post('/api/observability/retention/schedule/restore', requireScope('traces:read'), requireOperatorRole, handleRetentionScheduleRestore)
  app.post('/api/observability/retention/schedule/history/restore', requireScope('traces:read'), requireOperatorRole, handleRetentionScheduleRestore)

  // R540: manual schedule run with confirmation; uses the schedule's dry-run/orphan settings.
  app.post('/api/observability/retention/schedule/run', requireScope('traces:read'), requireOperatorRole, async (req, res) => {
    try {
      const body = req.body && typeof req.body === 'object' && !Array.isArray(req.body) ? req.body as Record<string, unknown> : {}
      if (body.confirm !== true) {
        sendRedactedJson(res, 400, { ok: false, code: 'RETENTION_SCHEDULE_RUN_CONFIRM_REQUIRED', error: 'RETENTION_SCHEDULE_RUN_CONFIRM_REQUIRED' })
        return
      }
      if (body.dryRun !== undefined && typeof body.dryRun !== 'boolean') {
        sendRedactedJson(res, 400, { ok: false, code: 'INVALID_RETENTION_PRUNE_DRY_RUN', error: 'INVALID_RETENTION_PRUNE_DRY_RUN' })
        return
      }
      if ((body.simulateError !== undefined && typeof body.simulateError !== 'boolean') ||
        (body.forceError !== undefined && typeof body.forceError !== 'boolean') ||
        (body.simulateFailure !== undefined && typeof body.simulateFailure !== 'boolean') ||
        (body.fail !== undefined && typeof body.fail !== 'boolean')) {
        sendRedactedJson(res, 400, { ok: false, code: 'INVALID_RETENTION_SCHEDULE_SIMULATE_ERROR', error: 'INVALID_RETENTION_SCHEDULE_SIMULATE_ERROR' })
        return
      }
      const simulateError = body.simulateError === true || body.forceError === true || body.simulateFailure === true || body.fail === true
      const caller = (req as unknown as Request & { caller?: AuthenticatedCaller }).caller
      const actor = caller?.label ?? 'operator'
      const actorTokenId = caller?.tokenId ?? null
      const result = await executeRetentionPruneRun({
        actor,
        actorTokenId,
        trigger: 'operator',
        manual: true,
        simulateError,
        ...(body.dryRun !== undefined ? { dryRunOverride: body.dryRun as boolean } : {}),
      })
      sendRedactedJson(res, 200, {
        ...result,
        schedule: await retentionPruneScheduleStatus(),
        history: await readRetentionScheduleHistory(),
      })
    } catch (error: any) {
      sendRedactedJson(res, 500, { ok: false, error: describeError(error) })
    }
  })
}
