import type { McpServer } from '@modelcontextprotocol/server'
import { z } from 'zod'

import type { Config } from '../config.js'
import type { AgentContext } from '../lib/context.js'
import { describeError, okJson } from '../lib/result.js'
import { collectProductReport, type ProductSources } from '../product/metrics.js'
import { evaluateSloAlertChanges } from '../product/slo-alerts.js'
import type { EventStore } from '../store/events.js'
import type { OutcomeStore } from '../store/outcomes.js'
import { ReceiptStore } from '../store/routing.js'

export interface ProductToolDeps {
  config: Config
  context?: AgentContext
  outcomes: OutcomeStore
  sources: Omit<ProductSources, 'receipts'> & { receipts?: ReceiptStore }
  /** R223: when present, SLO alert changes are emitted as aggregated Events. */
  events?: EventStore
  sloAlertStateFile?: string
  onAlertEvent?: () => void | Promise<void>
}

/**
 * One tool, one source. It reads the same files the rest of the console reads
 * and answers both windows in one call, so the view, the tool and the runbook
 * cannot disagree.
 */
export function registerProductTools(server: McpServer, deps: ProductToolDeps): void {
  const { config, context, outcomes } = deps

  server.registerTool(
    'product_metrics',
    {
      title: 'Product metrics, SLO and alerts from the stored data',
      description:
        'Count the five product metrics from the data that already exists — the trace log, the outcome ledger (C1), the C6 cost receipts, the approval gate and the learning stores (C2, C3) — for the last 7 and 30 days, with the SLO table and one alert per breached target. Nothing is typed in by hand: TTFS is the gap between the first record and the first successful run, autonomy is the share of successes whose session asked for no approval, cost per task is the median of successful receipts (with the saving measured against the receipt baseline), approval time is the median request-to-decision time, and learning quality is the share of accepted promotions that name evidence. Alerts carry stable codes SLO_<METRIC>_<WARNING|CRITICAL>. A store that cannot be read refuses with PRODUCT_METRICS_UNAVAILABLE and `workPerformed: false` in the ledger.',
      inputSchema: z.object({
        window: z
          .union([z.literal(7), z.literal(30), z.literal('both')])
          .optional()
          .default('both')
          .describe('Which window to return: 7, 30 or both (default)'),
      }),
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    async (args) => {
      const chosen = args.window ?? 'both'
      try {
        const receipts = deps.sources.receipts ?? new ReceiptStore(config.receiptsFile)
        const report = await collectProductReport({ ...deps.sources, receipts })
        if (deps.events) {
          const evaluation = await evaluateSloAlertChanges({
            report,
            stateFile: deps.sloAlertStateFile ?? `${config.home}/slo-alert-state.json`,
            events: deps.events,
          }).catch(() => null)
          if (evaluation?.emitted) await Promise.resolve(deps.onAlertEvent?.()).catch(() => undefined)
        }
        const windows = chosen === 'both' ? report.windows : report.windows.filter((window) => window.days === chosen)
        return okJson({
          ok: true,
          generatedAt: report.generatedAt,
          version: report.version,
          window: chosen,
          windows,
          slo: report.slo,
          alerts: windows.flatMap((window) => window.alerts.map((alert) => ({ ...alert, days: window.days }))),
          sources: report.sources,
          firstRecordAt: report.firstRecordAt,
          windowIndependent: report.windowIndependent,
          deferred: report.deferred,
        })
      } catch (error) {
        const message = describeError(error)
        // A refusal is not a failed measurement: say so in the ledger.
        await outcomes
          .record({
            source: 'product',
            kind: 'product_metrics_refused',
            outcome: 'failed',
            sessionId: context?.sessionId,
            agent: context?.agent,
            evidence: { code: 'PRODUCT_METRICS_UNAVAILABLE', message, workPerformed: false },
          })
          .catch(() => undefined)
        return {
          isError: true,
          content: [
            {
              type: 'text' as const,
              text: `PRODUCT_METRICS_UNAVAILABLE: ${message}. Nothing was counted, and no metric was reported as a success.`,
            },
          ],
        }
      }
    },
  )
}
