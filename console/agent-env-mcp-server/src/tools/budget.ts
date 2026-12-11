import type { McpServer } from '@modelcontextprotocol/server'
import { z } from 'zod'

import type { Config } from '../config.js'
import { describeError, fail, okJson } from '../lib/result.js'
import { forecastTask, guardCall, projectedState } from '../budget/guard.js'
import { BudgetStore, receiptsFor, statusOf, type BudgetScope } from '../store/budgets.js'
import { PriceStore, ReceiptStore } from '../store/routing.js'
import type { OutcomeStore } from '../store/outcomes.js'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

export interface BudgetDeps {
  config: Config
  outcomes: OutcomeStore
}

function budgetPaths(config: Config): {
  budgets: BudgetStore
  receipts: ReceiptStore
  prices: PriceStore
} {
  const seedFile = join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'routing', 'prices.json')
  return {
    budgets: new BudgetStore(config.budgetsFile, config.budgetsJournalFile),
    receipts: new ReceiptStore(config.receiptsFile),
    prices: new PriceStore(config.pricesFile, seedFile),
  }
}

const scopeSchema = z.enum(['task', 'agent', 'run', 'project'])

export function registerBudgetTools(server: McpServer, deps: BudgetDeps): void {
  const { config, outcomes } = deps

  server.registerTool(
    'budget_set',
    {
      title: 'Set the budget envelope for a task or an agent',
      description:
        'Write one envelope in `$AGENT_ENV_HOME/budgets.json` (`AGENT_ENV_BUDGETS_FILE`): a USD limit, a token limit, the share at which the route degrades to the cheaper tier (default 80%) and the share at which the hard stop refuses work (default 100%). The envelope is keyed by scope and reference: `task:<taskId>`, `agent:<agent>`, `run:<taskId>` or `project:<taskClass>`. Every change is one line in `budgets.jsonl`. Spend is the sum of the C6 receipts that name the same task or agent, so a restart reads the same numbers.',
      inputSchema: z.object({
        scope: scopeSchema.default('task'),
        ref: z.string().min(1).max(120),
        limitUsd: z.number().min(0).max(1_000_000).optional(),
        limitTokens: z.number().int().min(1).max(1_000_000_000).optional(),
        degradeAtPct: z.number().min(1).max(100).default(80),
        hardStopPct: z.number().min(1).max(200).default(100),
        note: z.string().max(300).optional(),
      }),
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    async (args) => {
      try {
        const { budgets } = budgetPaths(config)
        const envelope = await budgets.set({
          scope: args.scope,
          ref: args.ref,
          ...(args.limitUsd === undefined ? {} : { limitUsd: args.limitUsd }),
          ...(args.limitTokens === undefined ? {} : { limitTokens: args.limitTokens }),
          degradeAtPct: args.degradeAtPct,
          hardStopPct: args.hardStopPct,
          ...(args.note === undefined ? {} : { note: args.note }),
        })
        const event = await budgets.appendEvent({
          type: 'set',
          envelopeId: envelope.id,
          taskId: envelope.scope === 'task' || envelope.scope === 'run' ? envelope.ref : null,
          agent: envelope.scope === 'agent' ? envelope.ref : null,
          spendUsd: null,
          limitUsd: envelope.limitUsd,
          estimateUsd: null,
          reason: `set ${envelope.id}: $${envelope.limitUsd}, ${envelope.limitTokens} tokens, degrade at ${envelope.degradeAtPct}%, stop at ${envelope.hardStopPct}%`,
          ledgerId: null,
        })
        return okJson({ ok: true, envelope, event, file: budgets.filePath, journal: budgets.journalPath })
      } catch (error) {
        return fail(describeError(error))
      }
    },
  )

  server.registerTool(
    'budget_status',
    {
      title: 'Show one envelope with its spend and state',
      description:
        'Read the envelope and compute its use from the receipts: calls, USD spent, tokens spent, used percent, what is left, and the state `ok`, `degrade` (at or past `degradeAtPct`) or `stop` (at or past `hardStopPct`). Works after a restart because both the envelope and the receipts are files. A scope without a reference lists every envelope of that scope.',
      inputSchema: z.object({
        scope: scopeSchema.optional(),
        ref: z.string().max(120).optional(),
        taskId: z.string().max(120).optional(),
        agent: z.string().max(120).optional(),
      }),
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    async (args) => {
      try {
        const { budgets, receipts } = budgetPaths(config)
        const catalog = await budgets.read()
        const all = await receipts.all()
        const wanted = [
          ...(args.scope && args.ref ? [`${args.scope}:${args.ref}`] : []),
          ...(args.taskId ? [`task:${args.taskId}`, `run:${args.taskId}`] : []),
          ...(args.agent ? [`agent:${args.agent}`] : []),
        ]
        const envelopes = Object.values(catalog.envelopes).filter((envelope) => {
          if (wanted.length > 0) return wanted.includes(envelope.id)
          if (args.scope) return envelope.scope === args.scope
          return true
        })
        const statuses = envelopes.map((envelope) => statusOf(envelope, all))
        const journal = await budgets.events(10)
        return okJson({
          ok: true,
          envelopes: statuses,
          total: statuses.length,
          journal: { total: journal.total, skippedLines: journal.skippedLines, recent: journal.events },
          files: { envelope: budgets.filePath, journal: budgets.journalPath },
        })
      } catch (error) {
        return fail(describeError(error))
      }
    },
  )

  server.registerTool(
    'budget_forecast',
    {
      title: 'Forecast the cost of a task before it starts',
      description:
        'Estimate a task from what happened: the median cost and token count of the C6 receipts for this task class, times the number of steps. With no receipt yet it uses one call at the baseline price and says `no_history`. Compares the estimate with every matching envelope (task, agent, run, project) and returns `fits: false` with an `over_budget` warning when the forecast crosses a limit, so the operator sees the problem before any work starts. A task class with history over the degrade share also carries the `degrade` warning.',
      inputSchema: z.object({
        taskClass: z.string().min(1).max(80),
        steps: z.number().int().min(1).max(200).default(3),
        taskId: z.string().max(120).optional(),
        agent: z.string().max(120).optional(),
        tokensIn: z.number().int().min(0).max(10_000_000).default(1_000),
        tokensOut: z.number().int().min(0).max(10_000_000).default(500),
      }),
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    async (args) => {
      try {
        const { budgets, receipts, prices } = budgetPaths(config)
        const [catalog, all, priceCatalog] = await Promise.all([budgets.read(), receipts.all(), prices.read()])
        const baselinePrice = priceCatalog.models[priceCatalog.baselineModel] ?? null
        const fallbackCostPerCallUsd = baselinePrice
          ? PriceStore.cost(baselinePrice, args.tokensIn, args.tokensOut)
          : 0
        const envelopes = Object.values(catalog.envelopes).filter((envelope) => {
          if (envelope.scope === 'agent') return args.agent ? envelope.ref === args.agent : false
          if (envelope.scope === 'project') return envelope.ref === args.taskClass
          return args.taskId ? envelope.ref === args.taskId : false
        })
        const forecast = forecastTask({
          taskClass: args.taskClass,
          steps: args.steps,
          receipts: all,
          envelopes,
          fallbackCostPerCallUsd,
          fallbackTokensPerCall: args.tokensIn + args.tokensOut,
        })
        return okJson({
          ok: true,
          ...forecast,
          envelopes: envelopes.map((envelope) => statusOf(envelope, all)),
          perCall: { tokensIn: args.tokensIn, tokensOut: args.tokensOut },
          files: { envelope: budgets.filePath },
        })
      } catch (error) {
        return fail(describeError(error))
      }
    },
  )

  server.registerTool(
    'budget_check',
    {
      title: 'Refuse a call that would pass the budget stop',
      description:
        'The gate before work: with a task id and an agent, every matching envelope is read and the estimate (given, or forecast from history) is added to the spend. When the sum passes the hard stop of any envelope the call is refused with `isError: true` and the reason `budget_exceeded`, an outcome ledger entry `source: "budget"`, `kind: "budget_refusal"`, outcome `failed` records that no work started, and `budgets.jsonl` gets a `refusal` event. Between `degradeAtPct` and the stop the call is allowed with `policy: "degrade"`; `model_route` with the same budget then picks the cheapest tier.',
      inputSchema: z.object({
        taskId: z.string().min(1).max(120),
        agent: z.string().max(120).optional(),
        taskClass: z.string().max(80).optional(),
        steps: z.number().int().min(1).max(200).default(1),
        estimatedCostUsd: z.number().min(0).max(1_000_000).optional(),
        estimatedTokens: z.number().int().min(0).max(1_000_000_000).optional(),
        tokensIn: z.number().int().min(0).max(10_000_000).default(1_000),
        tokensOut: z.number().int().min(0).max(10_000_000).default(500),
      }),
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
    },
    async (args) => {
      try {
        const { budgets, receipts, prices } = budgetPaths(config)
        const [catalog, all, priceCatalog] = await Promise.all([budgets.read(), receipts.all(), prices.read()])
        const baselinePrice = priceCatalog.models[priceCatalog.baselineModel] ?? null
        const envelopes = Object.values(catalog.envelopes).filter((envelope) => {
          if (envelope.scope === 'agent') return args.agent ? envelope.ref === args.agent : false
          if (envelope.scope === 'project') return args.taskClass ? envelope.ref === args.taskClass : false
          return envelope.ref === args.taskId
        })
        const statuses = envelopes.map((envelope) => statusOf(envelope, all))
        let estimateUsd = args.estimatedCostUsd ?? 0
        let estimateTokens = args.estimatedTokens ?? args.tokensIn + args.tokensOut
        let forecast: ReturnType<typeof forecastTask> | null = null
        if (args.estimatedCostUsd === undefined && args.taskClass) {
          forecast = forecastTask({
            taskClass: args.taskClass,
            steps: args.steps,
            receipts: all,
            envelopes,
            fallbackCostPerCallUsd: baselinePrice ? PriceStore.cost(baselinePrice, args.tokensIn, args.tokensOut) : 0,
            fallbackTokensPerCall: args.tokensIn + args.tokensOut,
          })
          estimateUsd = forecast.estimatedCostUsd
          estimateTokens = forecast.estimatedTokens
        }
        const decision = guardCall({
          statuses,
          estimateUsd,
          estimateTokens,
          taskId: args.taskId,
          agent: args.agent ?? null,
        })

        if (!decision.allowed) {
          const ledger = outcomes.append({
            source: 'budget',
            kind: 'budget_refusal',
            outcome: 'failed',
            taskId: args.taskId,
            ...(args.agent ? { agent: args.agent } : {}),
            evidence: {
              reason: decision.reason ?? 'budget_exceeded',
              limits: statuses.map((status) => ({
                id: status.envelope.id,
                limitUsd: status.envelope.limitUsd,
                limitTokens: status.envelope.limitTokens,
                hardStopPct: status.envelope.hardStopPct,
              })),
              spendUsd: statuses.reduce((max, status) => Math.max(max, status.spendUsd), 0),
              estimateUsd,
              projectedUsd: decision.projectedUsd,
              projectedTokens: decision.projectedTokens,
              workStarted: false,
            },
          })
          await outcomes.waitForPending()
          const event = await budgets.appendEvent({
            type: 'refusal',
            envelopeId: decision.envelopeId,
            taskId: args.taskId,
            agent: args.agent ?? null,
            spendUsd: decision.projectedUsd === null ? null : decision.projectedUsd - estimateUsd,
            limitUsd: statuses[0]?.envelope.limitUsd ?? null,
            estimateUsd,
            reason: decision.reason ?? 'budget_exceeded',
            ledgerId: ledger.id,
          })
          return fail(decision.reason ?? 'budget_exceeded', `The call was not started. Raise the envelope with budget_set or lower the estimate. Ledger entry ${ledger.id}.`)
        }

        if (decision.policy === 'degrade') {
          await budgets.appendEvent({
            type: 'degrade',
            envelopeId: decision.envelopeId,
            taskId: args.taskId,
            agent: args.agent ?? null,
            spendUsd: statuses.reduce((max, status) => Math.max(max, status.spendUsd), 0),
            limitUsd: statuses[0]?.envelope.limitUsd ?? null,
            estimateUsd,
            reason: decision.reason ?? 'budget_degrade',
            ledgerId: null,
          })
        }

        return okJson({
          ok: true,
          allowed: true,
          policy: decision.policy,
          reason: decision.reason,
          taskId: args.taskId,
          agent: args.agent ?? null,
          estimateUsd,
          estimateTokens,
          projectedUsd: decision.projectedUsd,
          projectedTokens: decision.projectedTokens,
          envelopes: statuses,
          forecast,
          files: { envelope: budgets.filePath, journal: budgets.journalPath },
        })
      } catch (error) {
        return fail(describeError(error))
      }
    },
  )

  server.registerTool(
    'budget_report',
    {
      title: 'Settle a budget: spend, state and the refusals',
      description:
        'The report after the run: per envelope the spend in USD and tokens, the used percent, what is left, calls, per-model split, the state, and how many refusals the journal holds. The numbers come from the C6 receipts and the budget journal on disk, so a restart shows the same totals; a torn journal line is counted in `skippedLines`.',
      inputSchema: z.object({
        scope: scopeSchema.optional(),
        ref: z.string().max(120).optional(),
        taskId: z.string().max(120).optional(),
        agent: z.string().max(120).optional(),
        limit: z.number().int().min(1).max(50).default(10),
      }),
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    async (args) => {
      try {
        const { budgets, receipts } = budgetPaths(config)
        const [catalog, all, journal] = await Promise.all([budgets.read(), receipts.all(), budgets.events(args.limit)])
        const wanted = [
          ...(args.scope && args.ref ? [`${args.scope}:${args.ref}`] : []),
          ...(args.taskId ? [`task:${args.taskId}`, `run:${args.taskId}`] : []),
          ...(args.agent ? [`agent:${args.agent}`] : []),
        ]
        const envelopes = Object.values(catalog.envelopes).filter((envelope) => {
          if (wanted.length > 0) return wanted.includes(envelope.id)
          if (args.scope) return envelope.scope === args.scope
          return true
        })
        const rows = envelopes.map((envelope) => {
          const status = statusOf(envelope, all)
          const matched = receiptsFor(envelope, all)
          const byModel = new Map<string, { calls: number; costUsd: number }>()
          for (const receipt of matched) {
            const entry = byModel.get(receipt.model) ?? { calls: 0, costUsd: 0 }
            entry.calls += 1
            entry.costUsd += receipt.costUsd
            byModel.set(receipt.model, entry)
          }
          const costs = matched.map((receipt) => receipt.costUsd).sort((a, b) => a - b)
          const nextCost = costs.length > 0 ? costs[Math.floor(costs.length / 2)]! : 0
          const tokenSamples = matched
            .map((receipt) => receipt.tokensIn + receipt.tokensOut)
            .sort((a, b) => a - b)
          const nextTokens = tokenSamples.length > 0 ? tokenSamples[Math.floor(tokenSamples.length / 2)]! : 0
          return {
            ...status,
            usedTokenPct: envelope.limitTokens > 0 ? (status.spendTokens / envelope.limitTokens) * 100 : null,
            // What the next call of the usual size would do to this envelope.
            nextCallState: projectedState(
              envelope,
              status.spendUsd,
              status.spendTokens,
              nextCost,
              nextTokens,
            ),
            nextCallCostUsd: nextCost,
            perModel: [...byModel.entries()].map(([model, value]) => ({ model, ...value })),
            refusals: journal.events.filter((event) => event.type === 'refusal' && event.envelopeId === envelope.id).length,
          }
        })
        const allRefusals = journal.events.filter((event) => event.type === 'refusal').length
        return okJson({
          ok: true,
          envelopes: rows,
          totalSpendUsd: rows.reduce((sum, row) => sum + row.spendUsd, 0),
          refusals: allRefusals,
          journal: { total: journal.total, skippedLines: journal.skippedLines, recent: journal.events },
          files: { envelope: budgets.filePath, journal: budgets.journalPath },
        })
      } catch (error) {
        return fail(describeError(error))
      }
    },
  )
}

export type { BudgetScope }
