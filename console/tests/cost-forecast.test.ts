import assert from 'node:assert/strict'

import {
  buildCostForecastReport,
  type CostForecastBudgetInput,
} from '../agent-env-mcp-server/src/lib/cost-forecast.js'
import type { TraceEvent } from '../agent-env-mcp-server/src/store/traces.js'

const nowMs = Date.parse('2026-12-27T12:00:00.000Z')
const makeEv = (offsetMin: number, tokenId: string, tool: string, tokens: number): TraceEvent => ({
  id: `ev_${offsetMin}_${tokenId}_${tool}`,
  ts: new Date(nowMs - offsetMin * 60_000).toISOString(),
  sessionId: 'sess_1',
  agent: 'agent-1',
  kind: 'tool',
  tool,
  status: 'ok',
  durationMs: 40,
  tokenId,
  tokens,
})

const budgets: CostForecastBudgetInput[] = [
  {
    tokenId: 'tok_exceeded',
    label: 'Exceeded Bot',
    profile: 'coding',
    period: 'day',
    mode: 'enforce',
    limitTokens: 10_000,
    limitUsd: 1,
    usedTokens: 12_000,
    usedUsd: 0.036,
    warningPct: 80,
    windowStartMs: nowMs - 12 * 3_600_000,
    windowEndMs: nowMs + 12 * 3_600_000,
  },
  {
    tokenId: 'tok_critical',
    label: 'Runaway Full',
    profile: 'full',
    period: 'day',
    mode: 'report',
    limitTokens: 100_000,
    limitUsd: 5,
    usedTokens: 50_000,
    usedUsd: 0.15,
    warningPct: 80,
    windowStartMs: nowMs - 6 * 3_600_000,
    windowEndMs: nowMs + 10 * 3_600_000,
  },
  {
    tokenId: 'tok_warning',
    label: 'Warm Agent',
    profile: 'coding',
    period: 'day',
    mode: 'enforce',
    limitTokens: 50_000,
    limitUsd: 5,
    usedTokens: 12_000,
    usedUsd: 0.036,
    warningPct: 80,
    windowStartMs: nowMs - 6 * 3_600_000,
    windowEndMs: nowMs + 10 * 3_600_000,
  },
  {
    tokenId: 'tok_idle',
    label: 'Idle Agent',
    profile: 'gateway',
    period: 'day',
    mode: 'report',
    limitTokens: 100_000,
    limitUsd: 5,
    usedTokens: 1_000,
    usedUsd: 0.003,
    warningPct: 80,
    windowStartMs: nowMs - 6 * 3_600_000,
    windowEndMs: nowMs + 10 * 3_600_000,
  },
]

const events: TraceEvent[] = [
  // tok_critical: 30,000 tokens in last 60m -> 30,000/h -> 1.67h to limit (CRITICAL!)
  makeEv(10, 'tok_critical', 'rag_search', 20_000),
  makeEv(30, 'tok_critical', 'rag_search', 10_000),
  // tok_warning: 3,000 tokens in last 60m -> projected 12k + 30k = 42k = 84% (WARNING!)
  makeEv(15, 'tok_warning', 'fs_read', 3_000),
  // Older event outside 60m window must be ignored.
  makeEv(90, 'tok_idle', 'memory_get', 50_000),
]

const report = buildCostForecastReport({
  events,
  budgets,
  nowMs,
  lookbackMinutes: 60,
  defaultUsdPerMillionTokens: 3.0,
})

assert.equal(report.format, 'mcp-aio-cost-forecast-v1')
assert.equal(report.fleet.recentCalls, 3)
assert.equal(report.fleet.recentTokens, 33_000)
assert.equal(report.fleet.exceededCount, 1)
assert.equal(report.fleet.criticalCount, 1)
assert.equal(report.fleet.warningCount, 1)
assert.equal(report.fleet.healthyCount, 1)

// Sorted by risk severity.
assert.deepEqual(
  report.tokens.map((t) => t.tokenId),
  ['tok_exceeded', 'tok_critical', 'tok_warning', 'tok_idle'],
)
const critical = report.tokens.find((t) => t.tokenId === 'tok_critical')!
assert.equal(critical.exhaustionRisk, 'critical')
assert.equal(critical.burnTokensPerHour, 30_000)
assert.equal(critical.hoursUntilTokenLimitExhausted, 1.67)

const idle = report.tokens.find((t) => t.tokenId === 'tok_idle')!
assert.equal(idle.exhaustionRisk, 'healthy')
assert.equal(idle.hoursUntilTokenLimitExhausted, null)

// Dominant tool cost driver & recommendations.
assert.equal(report.topCostDrivers[0]?.tool, 'rag_search')
assert.ok(report.topCostDrivers[0]!.sharePct > 90)
assert.ok(report.recommendations.some((r) => r.code === 'budget_enforce_recommended'))
assert.ok(report.recommendations.some((r) => r.code === 'profile_rightsize_gateway'))
assert.ok(report.recommendations.some((r) => r.code === 'dominant_tool_cost_driver'))

console.log('PASS cost-forecast tests (exceeded/critical/warning/healthy trajectories, zero-burn idle, topCostDrivers, recommendations)')
