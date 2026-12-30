// R574: token budget helper rows/payload moved out of server-core.ts.
import { computeBudgetHistoryForecast } from '../lib/budget-history.js'
import { TOOL_GROUPS } from '../../agent-env-mcp-server/src/tools/env.js'
import { TOKEN_BUDGET_DEFAULT_MODE, TOKEN_BUDGET_DEFAULT_WARNING_PCT, forecastTokenBudget, resolveTokenBudgetConfig } from '../../agent-env-mcp-server/src/lib/token-period-budget.js'
import type { UnifiedStores } from '../../agent-env-mcp-server/src/runtime.js'

export interface R569Deps {
  stores: UnifiedStores
}

export function createTokenBudgetHelpers(deps: R569Deps) {
  const { stores } = deps

// R210: admin-only per-token period budget rows for the costs panel and the
// token-budget API. A non-admin caller never sees budget config, usage or the
// remaining amount, including for its own token.
async function buildTokenBudgetRows(): Promise<Array<Record<string, unknown>>> {
  const rows = await stores.tokens.listWithBudgets()
  const out: Array<Record<string, unknown>> = []
  for (const row of rows) {
    let snapshot = null
    if (row.budget) {
      try {
        snapshot = (await stores.tokenBudgets.inspect(row.record.id, row.budget)).snapshot
      } catch {
        snapshot = null
      }
    }
    const scopedSnapshots: Array<Record<string, unknown>> = []
    if (row.budget) {
      const pushScoped = async (
        scopeType: 'group' | 'model' | 'tool',
        name: string,
        parent?: typeof row.budget,
      ): Promise<void> => {
        const scopedConfig = resolveTokenBudgetConfig(row.budget!, scopeType, name, parent ?? row.budget)
        if (!scopedConfig) return
        const scope = { key: `${scopeType}:${name}`, type: scopeType, name }
        const scopedHistory = await stores.tokenBudgets.readHistory(row.record.id, scope).catch(() => [])
        try {
          const inspected = await stores.tokenBudgets.inspect(row.record.id, scopedConfig, Date.now(), scope)
          scopedSnapshots.push({
            scopeType,
            scopeName: name,
            scopeKey: scope.key,
            enabled: true,
            config: scopedConfig,
            snapshot: inspected.snapshot,
            samples: await stores.tokenBudgets.readSamples(row.record.id, scope).catch(() => []),
            history: scopedHistory,
            historyForecast: computeBudgetHistoryForecast(scopedHistory, {
              limitCalls: scopedConfig.limitCalls ?? null,
              limitTokens: scopedConfig.limitTokens,
              limitUsd: scopedConfig.limitUsd,
              warningPct: scopedConfig.forecastThresholdPct ?? 80,
              windowEnd: inspected.snapshot.windowEnd,
            }),
          })
        } catch {
          scopedSnapshots.push({
            scopeType,
            scopeName: name,
            scopeKey: scope.key,
            enabled: true,
            config: scopedConfig,
            snapshot: null,
            samples: await stores.tokenBudgets.readSamples(row.record.id, scope).catch(() => []),
            history: scopedHistory,
            historyForecast: computeBudgetHistoryForecast(scopedHistory, {
              limitCalls: scopedConfig.limitCalls ?? null,
              limitTokens: scopedConfig.limitTokens,
              limitUsd: scopedConfig.limitUsd,
              warningPct: scopedConfig.forecastThresholdPct ?? 80,
              windowEnd: null,
            }),
          })
        }
      }
      for (const name of Object.keys(row.budget.groupLimits ?? {})) {
        await pushScoped('group', name)
      }
      for (const name of Object.keys(row.budget.modelLimits ?? {})) {
        await pushScoped('model', name)
      }
      for (const name of Object.keys(row.budget.toolLimits ?? {})) {
        const groupName = TOOL_GROUPS.find((entry) => entry.tools.includes(name))?.group
        const groupConfig = groupName ? resolveTokenBudgetConfig(row.budget, 'group', groupName) : null
        await pushScoped('tool', name, groupConfig ?? row.budget)
      }
    }
    const baseHistory = await stores.tokenBudgets.readHistory(row.record.id).catch(() => [])
    out.push({
      tokenId: row.record.id,
      label: row.record.label,
      role: row.record.role,
      active: row.record.active,
      configured: row.budget !== null,
      budget: row.budget,
      snapshot,
      scopedSnapshots,
      samples: await stores.tokenBudgets.readSamples(row.record.id).catch(() => []),
      history: baseHistory,
      historyForecast: row.budget
        ? computeBudgetHistoryForecast(baseHistory, {
            limitCalls: row.budget.limitCalls ?? null,
            limitTokens: row.budget.limitTokens,
            limitUsd: row.budget.limitUsd,
            warningPct: row.budget.forecastThresholdPct ?? 80,
            windowEnd: snapshot?.windowEnd ?? null,
          })
        : null,
      forecast: snapshot ? forecastTokenBudget(snapshot) : null,
    })
  }
  return out
}

async function tokenBudgetsPayload(items: Array<Record<string, unknown>>) {
  const defaultPolicy = await stores.tokens.getDefaultBudgetPolicy().catch(() => null)
  return {
    defaultMode: TOKEN_BUDGET_DEFAULT_MODE,
    defaultWarningPct: TOKEN_BUDGET_DEFAULT_WARNING_PCT,
    defaultPolicy: defaultPolicy?.policy ?? null,
    defaultPolicySource: defaultPolicy?.source ?? 'disabled',
    defaultPolicyEnabled: defaultPolicy?.enabled === true,
    defaultPolicyBuiltin: defaultPolicy?.builtin ?? null,
    items,
  }
}

  return { buildTokenBudgetRows, tokenBudgetsPayload }
}
