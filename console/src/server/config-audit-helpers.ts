// R574: product report alert helper and config audit/expiry helper functions moved out of server-core.ts.
import type { Request } from 'express'
import { join } from 'node:path'
import { envHasConfigAuditKeyring } from '../../agent-env-mcp-server/src/lib/config-audit-signing.js'
import type { collectProductReport } from '../../agent-env-mcp-server/src/product/metrics.js'
import { GroundedReflectionStore } from '../../agent-env-mcp-server/src/store/grounded-reflections.js'
import { OutcomeStore } from '../../agent-env-mcp-server/src/store/outcomes.js'
import { PromotionStore } from '../../agent-env-mcp-server/src/store/promotions.js'
import { ReceiptStore } from '../../agent-env-mcp-server/src/store/routing.js'
import { writeLog as writeStructuredLog } from '../../agent-env-mcp-server/src/lib/structured-log.js'
import type { UnifiedStores } from '../../agent-env-mcp-server/src/runtime.js'

type ConfigAuditCaller = { label?: string | null; role?: string | null }
const __lazyProductMetrics = () => import('../../agent-env-mcp-server/src/product/metrics.js')
const __lazySloAlerts = () => import('../../agent-env-mcp-server/src/product/slo-alerts.js')
const __lazyToolAlerts = () => import('../../agent-env-mcp-server/src/lib/tool-alert-evaluator.js')

export interface R569Deps {
  stores: UnifiedStores
  notifyAlertResourceUpdated: () => Promise<void>
}

export function createConfigAuditHelpers(deps: R569Deps) {
  const { stores, notifyAlertResourceUpdated } = deps

// --- Optimization Journal & Agent Insight Engine ---
// D6: the product view and the product_metrics tool answer from the same module,
// so the screen cannot show a number the files do not hold.
// R223 (G4): one helper for the route, the tool path and the background
// timer: compute the product report and emit aggregated SLO alert changes.
const sloAlertStateFile = join(stores.config.home, 'slo-alert-state.json')
// R610: per-tool anomaly alerts reuse the same 300 s timer and event store.
const toolAlertStateFile = join(stores.config.home, 'tool-alert-state.json')
async function collectProductReportWithAlerts(lang: 'pl' | 'en'): Promise<Awaited<ReturnType<typeof collectProductReport>>> {
  const outcomes = new OutcomeStore(stores.config.outcomesFile)
  const report = await ((await __lazyProductMetrics()).collectProductReport)({
    traces: stores.traces,
    outcomes,
    receipts: new ReceiptStore(stores.config.receiptsFile),
    policies: stores.policies,
    reflections: new GroundedReflectionStore(stores.config.groundedReflectionsFile, outcomes, stores.traces),
    promotions: new PromotionStore(stores.config.promotionsFile),
  }, new Date(), lang)
  const evaluation = await ((await __lazySloAlerts()).evaluateSloAlertChanges)({
    report,
    stateFile: sloAlertStateFile,
    events: stores.events,
  }).catch(() => null)
  if (evaluation?.emitted) await notifyAlertResourceUpdated().catch(() => undefined)
  try {
    const traceEvents = await stores.traces.read({ limit: 5000 })
    const toolEvaluation = await ((await __lazyToolAlerts()).evaluateToolAlertChanges)({
      events: traceEvents,
      stateFile: toolAlertStateFile,
      record: (input) => stores.events.record(input),
    })
    if (toolEvaluation.emitted.length > 0) await notifyAlertResourceUpdated().catch(() => undefined)
  } catch {
    // Tool alerts never block product metrics or the scheduler.
  }
  return report
}


// R550: server configuration audit trail and tool description approval gate.
async function recordConfigAudit(
  req: Request,
  input: {
    category: 'key' | 'policy' | 'flag' | 'limit' | 'trusted_description' | 'other'
    action: string
    target: string
    before: unknown
    after: unknown
    note?: string | null
  },
): Promise<void> {
  const caller = (req as Request & { caller?: ConfigAuditCaller }).caller
  await stores.configAudit
    .record({
      actor: caller?.label ?? 'operator',
      actorRole: caller?.role ?? null,
      category: input.category,
      action: input.action,
      target: input.target,
      before: input.before ?? null,
      after: input.after ?? null,
      note: input.note ?? null,
    })
    .catch(() => undefined)
}

async function reconcileGateExpiry(): Promise<Array<{ subjectKind?: 'tool' | 'resource' | 'prompt' | 'skill'; subject?: string; tool: string; hash: string; description: string; source: string; approvedAt: string; approvedBy: string; expiresAt?: string | null }>> {
  const expired = stores.toolDescriptionGate.takeExpiredEvents(Date.now())
  for (const item of expired) {
    const kind = item.subjectKind ?? 'tool'
    const subject = item.subject ?? item.tool
    await stores.configAudit
      .record({
        actor: 'system:tool-description-expiry',
        actorRole: 'system',
        category: 'trusted_description',
        action: 'expire',
        target: kind !== 'tool' ? `${kind}:${subject}` : subject,
        before: {
          hash: item.hash,
          description: item.description,
          source: item.source,
          subjectKind: kind,
          approvedAt: item.approvedAt,
          approvedBy: item.approvedBy,
          expiresAt: item.expiresAt ?? null,
        },
        after: {
          approved: false,
          pendingKind: 'changed',
          expiresAt: item.expiresAt ?? null,
          expiredAt: new Date().toISOString(),
        },
        note: `approval expired at ${item.expiresAt ?? 'unknown'}`,
      })
      .catch(() => undefined)
  }
  const expiring = stores.toolDescriptionGate.takeExpiringApprovalEvents(Date.now())
  for (const item of expiring) {
    await stores.events
      .record({
        name: 'approval.expiring',
        ownerId: null,
        data: {
          tool: item.tool,
          subject: item.subject,
          subjectKind: item.subjectKind,
          hash: item.hash,
          expiresAt: item.expiresAt,
          msRemaining: item.msRemaining,
        },
      })
      .catch(() => undefined)
  }
  return expired
}

async function reconcileOldKeyExpiry(): Promise<void> {
  if (envHasConfigAuditKeyring()) return
  try {
    const result = await stores.configAuditKeyring.auditOldKeyExpiry(Date.now(), 'system:config-audit-keyring')
    if (!result.expired) return
    await stores.configAudit
      .record({
        actor: 'system:config-audit-keyring',
        actorRole: 'system',
        category: 'key',
        action: 'expire_old_keys',
        target: 'config-audit.signing-key',
        before: {
          activeKeyId: result.activeKeyId,
          oldKeyIds: result.oldKeyIds,
          transitionUntil: result.transitionUntil,
        },
        after: {
          activeKeyId: result.activeKeyId,
          expiredKeyIds: result.oldKeyIds,
          transitionUntil: result.transitionUntil,
          transitionExpired: true,
        },
        note: `old signing keys expired after ${result.transitionUntil}`,
      })
      .catch(() => undefined)
    writeStructuredLog({
      level: 'warning',
      msg: `config audit: old signing keys expired transitionUntil=${result.transitionUntil} active=${result.activeKeyId ?? 'none'} expiredKeys=${result.oldKeyIds.join(',')}`,
      method: 'config-audit',
    })
  } catch {
    // Keyring expiry audit must never block reads or exports.
  }
}

  return { collectProductReportWithAlerts, recordConfigAudit, reconcileGateExpiry, reconcileOldKeyExpiry, sloAlertStateFile }
}
