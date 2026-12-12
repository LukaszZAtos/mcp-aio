import type { McpServer } from '@modelcontextprotocol/server'
import { z } from 'zod'

import type { Config } from '../config.js'
import { describeError, fail, okJson } from '../lib/result.js'
import { advise, OVERHEAD_LIMIT_PCT, type Advice } from '../optimization/advice.js'
import { AdviceStore } from '../store/advice.js'
import { BudgetStore, statusOf } from '../store/budgets.js'
import { PriceStore, ReceiptStore, type PriceCatalog } from '../store/routing.js'
import type { OutcomeStore } from '../store/outcomes.js'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

export interface OptimizationDeps {
  config: Config
  outcomes: OutcomeStore
}

export function readPrices(config: Config): PriceStore {
  const seedFile = join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'routing', 'prices.json')
  return new PriceStore(config.pricesFile, seedFile)
}

export interface BudgetContext {
  id: string
  state: 'ok' | 'degrade' | 'stop'
  remainingUsd: number
}

/** The strictest envelope that matches this task or agent, if any. */
export async function budgetContext(
  config: Config,
  taskId: string | undefined,
  agent: string | undefined,
): Promise<BudgetContext | null> {
  if (!taskId && !agent) return null
  const budgets = new BudgetStore(config.budgetsFile, config.budgetsJournalFile)
  const receipts = new ReceiptStore(config.receiptsFile)
  const [catalog, all] = await Promise.all([budgets.read(), receipts.all()])
  const envelopes = Object.values(catalog.envelopes).filter((envelope) => {
    if (envelope.scope === 'agent') return agent ? envelope.ref === agent : false
    return taskId ? envelope.ref === taskId : false
  })
  if (envelopes.length === 0) return null
  let worst: BudgetContext | null = null
  for (const envelope of envelopes) {
    const status = statusOf(envelope, all)
    const rank = status.state === 'stop' ? 2 : status.state === 'degrade' ? 1 : 0
    const currentRank = worst === null ? -1 : worst.state === 'stop' ? 2 : worst.state === 'degrade' ? 1 : 0
    if (rank > currentRank) {
      worst = { id: envelope.id, state: status.state, remainingUsd: status.remainingUsd }
    }
  }
  return worst
}

export function registerOptimizationTools(server: McpServer, deps: OptimizationDeps): void {
  const { config, outcomes } = deps

  server.registerTool(
    'optimization_advice',
    {
      title: 'Say whether optimizing this task is worth the overhead',
      description:
        'A decision with numbers, from the C6 receipts, the C6 price list and the C7 envelopes. It answers `optimize` or `do_not_optimize` and names the code: `short_task` (fewer tokens than the routing threshold), `overhead_above_limit` (the routing decision costs 3% or more of the task), `high_variance` (the cost of this class swings more than 100% around its mean), `no_data` (no receipt yet), `budget_exhausted` (the envelope is at its hard stop) or `no_saving`; `worth_it` and `budget_degrade` are the two that say yes. The response carries the task cost, the cheapest cost, the expected saving, the overhead share, the variation and the budget left, so the number behind the verdict is visible. A `do_not_optimize` is written to the C1 ledger as `source: "optimization"`, `kind: "optimization_skip"`, outcome `success` with `workPerformed: false` — a skipped optimization is not a failure — and to `$AGENT_ENV_HOME/optimization/advice.jsonl` (`AGENT_ENV_ADVICE_FILE`).',
      inputSchema: z.object({
        taskClass: z.string().min(1).max(80),
        tokensIn: z.number().int().min(0).max(10_000_000).default(1_000),
        tokensOut: z.number().int().min(0).max(10_000_000).default(500),
        taskId: z.string().max(120).optional(),
        agent: z.string().max(120).optional(),
        minRoutingTokens: z.number().int().min(0).max(10_000_000).optional(),
      }),
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
    },
    async (args) => {
      const startedAt = Date.now()
      try {
        const prices = readPrices(config)
        const receipts = new ReceiptStore(config.receiptsFile)
        const adviceStore = new AdviceStore(config.adviceFile)
        const [catalog, all, budget] = await Promise.all([
          prices.read(),
          receipts.all(),
          budgetContext(config, args.taskId, args.agent),
        ])
        const advice: Advice = advise({
          taskClass: args.taskClass,
          tokensIn: args.tokensIn,
          tokensOut: args.tokensOut,
          receipts: all,
          prices: catalog as PriceCatalog,
          minRoutingTokens: args.minRoutingTokens ?? config.minRoutingTokens,
          overheadUsd: config.routingOverheadUsd,
          budget,
        })
        const durationMs = Date.now() - startedAt
        const ledger = outcomes.append({
          source: 'optimization',
          kind: advice.decision === 'do_not_optimize' ? 'optimization_skip' : 'optimization_choice',
          outcome: 'success',
          ...(args.taskId ? { taskId: args.taskId } : {}),
          ...(args.agent ? { agent: args.agent } : {}),
          evidence: {
            decision: advice.decision,
            code: advice.code,
            reason: advice.reason,
            taskClass: advice.taskClass,
            workPerformed: false,
            skippedOptimization: advice.decision === 'do_not_optimize',
            durationMs,
            ...advice.numbers,
          },
        })
        await outcomes.waitForPending()
        const record = await adviceStore.append({ advice, durationMs, ledgerId: ledger.id })
        return okJson({
          ok: true,
          ...advice,
          adviceId: record.id,
          ledgerId: ledger.id,
          overheadLimitPct: OVERHEAD_LIMIT_PCT,
          applied: advice.decision === 'optimize' ? 'router may pick the cheaper tier' : 'router keeps the baseline and skips the optimization',
          files: { advice: adviceStore.filePath, ledger: outcomes.filePath },
        })
      } catch (error) {
        return fail(describeError(error))
      }
    },
  )

  server.registerTool(
    'optimization_advice_history',
    {
      title: 'Read the past optimization decisions',
      description:
        'List the stored advice from `$AGENT_ENV_HOME/optimization/advice.jsonl`: decision, code, reason, the numbers behind it, the ledger entry and when. Filter by decision or task class; a torn line is counted in `skippedLines`. Read from disk, so a restart shows the same verdicts.',
      inputSchema: z.object({
        decision: z.enum(['optimize', 'do_not_optimize']).optional(),
        taskClass: z.string().max(80).optional(),
        limit: z.number().int().min(1).max(100).default(20),
      }),
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    async (args) => {
      try {
        const store = new AdviceStore(config.adviceFile)
        const listed = await store.list({
          ...(args.decision ? { decision: args.decision } : {}),
          ...(args.taskClass ? { taskClass: args.taskClass } : {}),
          limit: args.limit,
        })
        return okJson({
          ok: true,
          ...listed,
          skipped: listed.records.filter((record) => record.advice.decision === 'do_not_optimize').length,
        })
      } catch (error) {
        return fail(describeError(error))
      }
    },
  )
}
