import type { McpServer } from '@modelcontextprotocol/server'
import { z } from 'zod'

import type { Config } from '../config.js'
import { describeError, fail, okJson } from '../lib/result.js'
import {
  decideRoute,
  goldenMeasurements,
  mergeMeasurements,
  QUALITY_TOLERANCE,
  receiptMeasurements,
  SAVING_TARGET_PCT,
  summarizeSavings,
} from '../routing/router.js'
import { PriceStore, ReceiptStore, RouteStore } from '../store/routing.js'
import { BudgetStore, statusOf } from '../store/budgets.js'
import { projectedState } from '../budget/guard.js'
import type { GoldenRunStore } from '../store/golden.js'
import type { OutcomeStore } from '../store/outcomes.js'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

export interface RoutingDeps {
  config: Config
  goldenRuns: GoldenRunStore
  outcomes: OutcomeStore
}

function routingPaths(config: Config): {
  prices: PriceStore
  routes: RouteStore
  receipts: ReceiptStore
} {
  const seedFile = join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'routing', 'prices.json')
  return {
    prices: new PriceStore(config.pricesFile, seedFile),
    routes: new RouteStore(config.routesFile),
    receipts: new ReceiptStore(config.receiptsFile),
  }
}

export function registerRoutingTools(server: McpServer, deps: RoutingDeps): void {
  const { config, goldenRuns, outcomes } = deps

  server.registerTool(
    'model_price_list',
    {
      title: 'Show the model price list the receipts are costed with',
      description:
        'Read `$AGENT_ENV_HOME/routing/prices.json` (the shipped three sample tiers are copied there on first read). Each model has an input and an output price per one million tokens, an optional tier and a note; the catalog names the baseline model the saving is measured against. Also shows what 1,000 input and 500 output tokens cost on each model.',
      inputSchema: z.object({}),
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    async () => {
      try {
        const { prices } = routingPaths(config)
        const catalog = await prices.read()
        return okJson({
          ...catalog,
          costFor1000In500Out: Object.fromEntries(
            Object.entries(catalog.models).map(([model, price]) => [model, PriceStore.cost(price, 1_000, 500)]),
          ),
          file: prices.filePath,
        })
      } catch (error) {
        return fail(describeError(error))
      }
    },
  )

  server.registerTool(
    'model_price_save',
    {
      title: 'Set the unit price of one model',
      description:
        'Write or replace one entry in `routing/prices.json`: input and output USD per one million tokens, an optional tier and note, and `baseline: true` to make this model the one the saving is measured against. A receipt for a model without a price is refused, so cost is never zero and never "unknown".',
      inputSchema: z.object({
        model: z.string().min(1).max(120),
        inputPerMTok: z.number().min(0).max(10_000),
        outputPerMTok: z.number().min(0).max(10_000),
        tier: z.string().max(40).optional(),
        note: z.string().max(300).optional(),
        baseline: z.boolean().default(false),
      }),
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    async (args) => {
      try {
        const { prices } = routingPaths(config)
        const catalog = await prices.saveModel(args)
        return okJson({ ok: true, ...catalog, file: prices.filePath })
      } catch (error) {
        return fail(describeError(error))
      }
    },
  )

  server.registerTool(
    'model_route',
    {
      title: 'Pick a model from measured cost and measured success',
      description:
        'Decide with data, not feel: golden runs from `eval_run` name a model in their scope, receipts name a model, a task class and a verdict. The router takes the best measured pass rate, keeps every model within 3 points of it, and picks the cheapest of those. A cheaper model that falls more than 3 points behind is excluded with `regression_excluded`. No measurement at all gives the baseline model and `no_data_fallback`. `ab: true` sends 10% of the calls (a stable bucket per task class and sequence) to the cheapest model and marks the arm. Returns `routeId`, `reason`, the alternatives with their numbers, the estimated cost against the baseline and `savingPct`.',
      inputSchema: z.object({
        taskClass: z.string().min(1).max(80),
        tokensIn: z.number().int().min(0).max(10_000_000).default(1_000),
        tokensOut: z.number().int().min(0).max(10_000_000).default(500),
        qualityFloorPct: z.number().min(0).max(100).optional(),
        ab: z.boolean().default(false),
        sequence: z.number().int().min(0).max(1_000_000).optional(),
        budgetTaskId: z.string().max(120).optional(),
        budgetAgent: z.string().max(120).optional(),
      }),
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: false,
        openWorldHint: false,
      },
    },
    async (args) => {
      try {
        const { prices, routes, receipts } = routingPaths(config)
        const catalog = await prices.read()
        const [golden, existingRoutes, storedReceipts] = await Promise.all([
          goldenRuns.list({ limit: 200 }),
          routes.list(1),
          receipts.all(),
        ])
        const measurements = mergeMeasurements(
          goldenMeasurements(golden.runs, args.taskClass),
          receiptMeasurements(storedReceipts, args.taskClass),
        )
        // The budget policy reuses the C6 decision: past the degrade share the
        // cheapest priced model is chosen, so no second mechanism is needed.
        let preferCheapest = false
        let budgetNote: string | undefined
        const budgetStatuses: Array<{
          id: string
          state: string
          usedPct: number | null
          limitUsd: number
        }> = []
        if (args.budgetTaskId || args.budgetAgent) {
          const budgets = new BudgetStore(config.budgetsFile, config.budgetsJournalFile)
          const catalog = await budgets.read()
          const matching = Object.values(catalog.envelopes).filter((envelope) => {
            if (envelope.scope === 'agent') return args.budgetAgent ? envelope.ref === args.budgetAgent : false
            return args.budgetTaskId ? envelope.ref === args.budgetTaskId : false
          })
          const classReceipts = storedReceipts.filter((receipt) => receipt.taskClass === args.taskClass)
          const nextCost = classReceipts.length > 0 ? classReceipts[classReceipts.length - 1]!.costUsd : 0
          const nextTokens =
            classReceipts.length > 0
              ? classReceipts[classReceipts.length - 1]!.tokensIn + classReceipts[classReceipts.length - 1]!.tokensOut
              : 0
          for (const envelope of matching) {
            const status = statusOf(envelope, storedReceipts)
            const state = projectedState(envelope, status.spendUsd, status.spendTokens, nextCost, nextTokens)
            budgetStatuses.push({
              id: envelope.id,
              state,
              usedPct: status.usedPct,
              limitUsd: envelope.limitUsd,
            })
            if (state !== 'ok') {
              preferCheapest = true
              budgetNote = `${envelope.id} is at ${(status.usedPct ?? 0).toFixed(2)}% of $${envelope.limitUsd} and the next call would reach ${state}`
            }
          }
        }
        const decision = decideRoute(
          catalog,
          measurements,
          {
            taskClass: args.taskClass,
            tokensIn: args.tokensIn,
            tokensOut: args.tokensOut,
            ...(args.qualityFloorPct === undefined ? {} : { qualityFloorPct: args.qualityFloorPct }),
            ab: args.ab,
            sequence: args.sequence ?? existingRoutes.total,
            preferCheapest,
            ...(budgetNote ? { budgetNote } : {}),
          },
          { goldenRuns: golden.total, receipts: storedReceipts.length },
        )
        // C8: a task below the token threshold is not worth a routing decision,
        // so the baseline model is used and the answer says why.
        const tokens = args.tokensIn + args.tokensOut
        const routingDisabled = tokens < config.minRoutingTokens
        if (routingDisabled) {
          decision.model = catalog.baselineModel || decision.model
          decision.tier = catalog.models[decision.model]?.tier ?? null
          decision.fallback = true
          decision.reason = `routing_disabled: short_task — ${tokens} tokens is below the ${config.minRoutingTokens} token threshold, so the baseline model ${decision.model} is used and the routing overhead is skipped`
          for (const alternative of decision.alternatives) {
            alternative.chosen = alternative.model === decision.model
            alternative.note = alternative.model === decision.model ? `chosen: ${decision.reason}` : alternative.note
          }
        }

        const saved = await routes.append({
          taskClass: args.taskClass,
          model: decision.model,
          tier: decision.tier,
          reason: decision.reason,
          fallback: decision.fallback,
          qualityFloorPct: args.qualityFloorPct ?? null,
          ab: decision.ab,
          alternatives: decision.alternatives,
          evidence: decision.evidence,
          estimatedCostUsd: decision.estimatedCostUsd,
          baselineCostUsd: decision.baselineCostUsd,
          savingPct: decision.savingPct,
        })
        return okJson({
          ok: decision.model.length > 0,
          routeId: saved.id,
          at: saved.at,
          ...decision,
          tolerance: QUALITY_TOLERANCE,
          routing: routingDisabled ? 'disabled' : 'enabled',
          budget: budgetStatuses,
          file: routes.filePath,
        })
      } catch (error) {
        return fail(describeError(error))
      }
    },
  )

  server.registerTool(
    'route_receipt',
    {
      title: 'Write the receipt for one finished call',
      description:
        'Cost one call from the price list: model, tokens in and out, unit prices, cost in USD, the same tokens at the baseline price, the saving in percent, duration, the verdict, the route id and its reason, and the outcome ledger entry the call wrote (`source: "model"`). A model without a price is refused (`unknown_model`) instead of costing zero. The receipt is one line in `$AGENT_ENV_HOME/routing/receipts.jsonl`; a torn line is counted in `skippedLines`. When the chosen model is cheaper and its measured pass rate is more than 3 points below the baseline model, the receipt carries `regression: { blocked: true, reason }` and `model_route` will not pick it again.',
      inputSchema: z.object({
        routeId: z.string().max(80).optional(),
        taskClass: z.string().min(1).max(80),
        model: z.string().min(1).max(120),
        taskId: z.string().max(120).optional(),
        agent: z.string().max(120).optional(),
        tokensIn: z.number().int().min(0).max(10_000_000),
        tokensOut: z.number().int().min(0).max(10_000_000),
        durationMs: z.number().int().min(0).max(86_400_000).default(0),
        outcome: z.enum(['success', 'failed', 'unknown']).default('success'),
        runId: z.string().max(120).optional(),
      }),
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: false,
        openWorldHint: false,
      },
    },
    async (args) => {
      try {
        const { prices, routes, receipts } = routingPaths(config)
        const catalog = await prices.read()
        const price = catalog.models[args.model]
        if (!price) {
          return fail(
            `unknown_model: ${args.model} has no price in ${prices.filePath}; add it with model_price_save before costing a call`,
            `Add a price: model_price_save { "model": "${args.model}", "inputPerMTok": 3, "outputPerMTok": 15, "tier": "standard" }. Price file: ${prices.filePath}. Models with prices: model_price_list.`,
          )
        }
        const baselinePrice = catalog.models[catalog.baselineModel] ?? null
        const route = args.routeId ? await routes.get(args.routeId) : null

        const [golden, stored] = await Promise.all([goldenRuns.list({ limit: 200 }), receipts.all()])
        const measurements = mergeMeasurements(
          goldenMeasurements(golden.runs, args.taskClass),
          receiptMeasurements(stored, args.taskClass),
        )
        const chosen = measurements.find((entry) => entry.model === args.model)?.passRate ?? null
        const baselineModel = catalog.baselineModel
        const baselinePassRate = measurements.find((entry) => entry.model === baselineModel)?.passRate ?? null
        const costUsd = PriceStore.cost(price, args.tokensIn, args.tokensOut)
        const baselineCostUsd = baselinePrice ? PriceStore.cost(baselinePrice, args.tokensIn, args.tokensOut) : costUsd
        const cheaper = baselineCostUsd > 0 && costUsd < baselineCostUsd
        const regression =
          cheaper && chosen !== null && baselinePassRate !== null && chosen < baselinePassRate - QUALITY_TOLERANCE
            ? {
                blocked: true,
                reason: `regression: ${args.model} measured ${(chosen * 100).toFixed(2)}% against ${baselineModel} at ${(baselinePassRate * 100).toFixed(2)}%, more than the ${QUALITY_TOLERANCE * 100} point limit; the router goes back to ${baselineModel}`,
                modelPassRate: chosen,
                baselinePassRate,
                limit: QUALITY_TOLERANCE,
              }
            : null

        const ledger = outcomes.append({
          source: 'model',
          kind: 'model_call',
          outcome: args.outcome,
          evidence: {
            model: args.model,
            routeId: args.routeId,
            taskClass: args.taskClass,
            tokensIn: args.tokensIn,
            tokensOut: args.tokensOut,
            costUsd,
            baselineCostUsd,
            ...(args.taskId ? { taskId: args.taskId } : {}),
            ...(args.agent ? { agent: args.agent } : {}),
            ...(args.runId ? { runId: args.runId } : {}),
          },
        })
        await outcomes.waitForPending()

        const saved = await receipts.append({
          routeId: args.routeId ?? null,
          taskClass: args.taskClass,
          model: args.model,
          taskId: args.taskId ?? null,
          agent: args.agent ?? null,
          tokensIn: args.tokensIn,
          tokensOut: args.tokensOut,
          price,
          baselineModel,
          baselinePrice,
          durationMs: args.durationMs,
          outcome: args.outcome,
          regression,
          ledgerId: ledger.id,
        })
        return okJson({
          ok: true,
          receipt: saved.receipt,
          stored: saved.stored,
          ...(saved.error ? { storeError: saved.error } : {}),
          routeReason: route?.reason ?? 'no route id given; the receipt stands alone',
          file: receipts.filePath,
          ledgerFile: outcomes.filePath,
        })
      } catch (error) {
        return fail(describeError(error))
      }
    },
  )

  server.registerTool(
    'route_report',
    {
      title: 'Measure the saving the router really made',
      description:
        'Sum the receipts: calls, cost in USD, the same tokens at the baseline price, the saving in USD and percent, and whether it reaches the 20% target — the answer says "below the target" when it does. Shows cost and pass rate per model, the number of receipts that recorded a regression, the A/B result (control and treatment calls, pass rates, two-proportion z, and the verdict `significant`, `no_effect` or `no_effect_yet`), the recent receipts and decisions, and the `skippedLines` of both files. Read from disk, so it answers after a restart.',
      inputSchema: z.object({
        taskClass: z.string().max(80).optional(),
        limit: z.number().int().min(1).max(50).default(10),
      }),
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    async (args) => {
      try {
        const { prices, routes, receipts } = routingPaths(config)
        const [catalog, routeList, allReceipts, receiptMeta] = await Promise.all([
          prices.read(),
          routes.list(500),
          receipts.all(),
          receipts.list({ limit: 1 }),
        ])
        const summary = summarizeSavings(
          args.taskClass ? allReceipts.filter((receipt) => receipt.taskClass === args.taskClass) : allReceipts,
          routeList.routes,
          args.taskClass,
        )
        // Compact views only: a full decision carries its alternatives and the
        // report would grow past the inline budget after a few dozen calls.
        const recentReceipts = (
          args.taskClass ? allReceipts.filter((receipt) => receipt.taskClass === args.taskClass) : allReceipts
        )
          .slice(-args.limit)
          .reverse()
          .map((receipt) => ({
            id: receipt.id,
            at: receipt.at,
            model: receipt.model,
            taskClass: receipt.taskClass,
            tokensIn: receipt.tokensIn,
            tokensOut: receipt.tokensOut,
            costUsd: receipt.costUsd,
            baselineCostUsd: receipt.baselineCostUsd,
            savingPct: receipt.savingPct,
            durationMs: receipt.durationMs,
            outcome: receipt.outcome,
            routeId: receipt.routeId,
            ledgerId: receipt.ledgerId,
            regression: receipt.regression,
          }))
        const recentDecisions = routeList.routes.slice(0, args.limit).map((route) => ({
          id: route.id,
          at: route.at,
          taskClass: route.taskClass,
          model: route.model,
          reason: route.reason,
          fallback: route.fallback,
          arm: route.ab.arm,
          estimatedCostUsd: route.estimatedCostUsd,
          baselineCostUsd: route.baselineCostUsd,
          savingPct: route.savingPct,
        }))
        return okJson({
          ok: true,
          baselineModel: catalog.baselineModel,
          ...summary,
          targetPct: SAVING_TARGET_PCT,
          decisions: { total: routeList.total, recent: recentDecisions },
          recentReceipts,
          skippedLines: {
            receipts: receiptMeta.skippedLines,
            routes: routeList.skippedLines,
          },
          files: {
            receipts: receipts.filePath,
            routes: routes.filePath,
            prices: prices.filePath,
          },
        })
      } catch (error) {
        return fail(describeError(error))
      }
    },
  )
}
