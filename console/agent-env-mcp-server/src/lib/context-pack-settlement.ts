/**
 * R600: per-source budget settlement for a built context pack.
 *
 * The numbers come from the builder's own allocation fields: each source's
 * allocatedTokens is its section budgetTokens, usedTokens is the tokens of the
 * included item lines and returnedTokens is the unused part of that budget.
 * Package header tokens are package overhead, not a source; total.allocatedTokens
 * is the full hard limit so sources + header + any unallocated section budget
 * equals limitTokens.
 */
import type {
  BuiltContextPack,
  ContextPackSectionId,
  ContextPackSectionInfo,
} from './context-pack.js'

export interface ContextPackBudgetRow {
  id: ContextPackSectionId
  priority: number
  candidates: number
  included: number
  clipped: number
  allocatedTokens: number
  usedTokens: number
  returnedTokens: number
  budgetSharePct: number
  demand: number
}

export interface ContextPackBudgetSettlement {
  limitTokens: number
  rows: ContextPackBudgetRow[]
  total: {
    allocatedTokens: number
    sourceAllocatedTokens: number
    headerTokens: number
    unallocatedTokens: number
    usedTokens: number
    returnedTokens: number
  }
}

function settlementRow(section: ContextPackSectionInfo): ContextPackBudgetRow {
  const allocatedTokens = Math.max(0, Math.round(section.budgetTokens))
  const usedTokens = Math.max(0, Math.round(section.tokens))
  return {
    id: section.id,
    priority: section.priority,
    candidates: section.candidates,
    included: section.included,
    clipped: section.clipped,
    allocatedTokens,
    usedTokens,
    returnedTokens: Math.max(0, allocatedTokens - usedTokens),
    budgetSharePct: section.budgetSharePct,
    demand: section.demand,
  }
}

export function contextPackBudgetSettlement(built: BuiltContextPack): ContextPackBudgetSettlement {
  const rows = built.sections.map(settlementRow)
  const sourceAllocatedTokens = rows.reduce((sum, row) => sum + row.allocatedTokens, 0)
  const headerTokens = Math.max(0, Math.round(built.allocation.headerTokens))
  const limitTokens = Math.max(0, Math.round(built.limitTokens))
  const unallocatedTokens = Math.max(0, limitTokens - headerTokens - sourceAllocatedTokens)
  return {
    limitTokens,
    rows,
    total: {
      allocatedTokens: limitTokens,
      sourceAllocatedTokens,
      headerTokens,
      unallocatedTokens,
      usedTokens: Math.max(0, Math.round(built.usedTokens)),
      returnedTokens: Math.max(0, Math.round(built.remainingTokens)),
    },
  }
}
