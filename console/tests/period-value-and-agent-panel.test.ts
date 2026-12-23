import assert from 'node:assert/strict'

import {
  buildAgentPanelReport,
  buildPeriodValueReport,
} from '../agent-env-mcp-server/src/lib/period-value-report.js'
import type { OutcomeRecord } from '../agent-env-mcp-server/src/store/outcomes.js'
import type { TokenPublicRecord } from '../agent-env-mcp-server/src/store/tokens.js'
import type { TraceEvent } from '../agent-env-mcp-server/src/store/traces.js'

const nowMs = Date.parse('2026-12-23T18:00:00.000Z')
const recent = '2026-12-22T12:00:00.000Z'
const old = '2026-12-01T12:00:00.000Z'

const makeToken = (id: string, label: string, revokedAt: string | null = null): TokenPublicRecord => ({
  id,
  label,
  role: 'agent',
  scopes: ['memory:read'],
  mcpProfile: 'coding',
  mcpAllowedGroups: null,
  defaultSessionId: null,
  agentId: null,
  prefix: 'aenv_secret_prefix',
  createdAt: old,
  expiresAt: null,
  lastUsedAt: recent,
  uses: 5,
  revokedAt,
  dpopJkt: null,
  expired: false,
  active: !revokedAt,
})

const tokensWithBudgets = [
  {
    record: makeToken('tok_over', 'codex'),
    budget: {
      period: 'week' as const,
      limitTokens: 1000,
      limitUsd: 1,
      warningPct: 80,
      mode: 'report' as const,
      inputUsdPerMTok: 2,
      outputUsdPerMTok: 4,
    },
  },
  {
    record: makeToken('tok_ok', 'claude'),
    budget: null,
  },
  {
    record: makeToken('tok_rev', 'old-agent', recent),
    budget: null,
  },
]

const traces: TraceEvent[] = [
  { id: '1', ts: recent, sessionId: 's1', agent: 'codex', kind: 'tool', tool: 'fs_read', status: 'ok', durationMs: 100, tokens: 1200, tokensMeasured: true, tokenId: 'tok_over' },
  { id: '2', ts: recent, sessionId: 's1', agent: 'codex', kind: 'tool', tool: 'fs_read', status: 'error', durationMs: 300, tokens: 200, tokenId: 'tok_over' },
  { id: '3', ts: recent, sessionId: 's2', agent: 'claude', kind: 'tool', tool: 'git_log', status: 'ok', durationMs: 200, tokens: 100, tokensMeasured: true, tokenId: 'tok_ok' },
  // Outside 7-day window — MUST be ignored.
  { id: '4', ts: old, sessionId: 's0', agent: 'claude', kind: 'tool', tool: 'old_tool', status: 'error', durationMs: 9999, tokens: 99999, tokenId: 'tok_ok' },
]

const outcomes: OutcomeRecord[] = [
  { version: 1, id: 'o1', at: recent, source: 'test', kind: 'test_run', outcome: 'success', evidence: {} },
  { version: 1, id: 'o2', at: recent, source: 'test', kind: 'test_run', outcome: 'failed', evidence: {} },
  { version: 1, id: 'o3', at: old, source: 'test', kind: 'test_run', outcome: 'success', evidence: {} },
]

// 1. Period value report excludes out-of-window events and computes 5 core metrics.
const value = buildPeriodValueReport({ days: 7, nowMs, traces, outcomes, tokensWithBudgets })
assert.equal(value.metrics.totalCalls, 3)
assert.equal(value.metrics.okCalls, 2)
assert.equal(value.metrics.errorCalls, 1)
assert.equal(value.metrics.successRatePct, 66.67)
assert.equal(value.metrics.p50DurationMs, 200)
assert.equal(value.metrics.p95DurationMs, 300)
assert.equal(value.metrics.outcomes.total, 2)
assert.equal(value.metrics.outcomes.success, 1)
assert.equal(value.metrics.outcomes.verifiedRatePct, 50)
assert.equal(value.metrics.tokens.total, 1500)
assert.equal(value.metrics.tokens.measuredCount, 2)
assert.equal(value.metrics.tokens.estimatedCount, 1)
assert.ok(value.metrics.estimatedCostUsd > 0)
assert.equal(value.metrics.costPerVerifiedOutcomeUsd, value.metrics.estimatedCostUsd)
assert.equal(value.topTools[0]?.tool, 'fs_read')
assert.equal(value.topFailures[0]?.tool, 'fs_read')
assert.ok(value.recommendations.some((r) => r.includes('exceeded configured period budget')))

// 2. Agent panel detects over_budget, healthy, revoked, and leaks zero token prefixes.
const panel = buildAgentPanelReport({ days: 7, nowMs, traces, outcomes, tokensWithBudgets })
assert.equal(panel.summary.totalAgents, 3)
assert.equal(panel.summary.overBudget, 1)
assert.equal(panel.summary.healthy, 1)
assert.equal(panel.summary.revoked, 1)
const codex = panel.agents.find((a) => a.tokenId === 'tok_over')!
assert.equal(codex.status, 'over_budget')
assert.equal(codex.budget?.overBudget, true)
assert.equal(JSON.stringify(panel).includes('aenv_secret_prefix'), false)

// 3. A daily budget compares only today's usage, never the whole report window.
const dayTokens = [
  {
    record: makeToken('tok_day', 'daily-agent'),
    budget: {
      period: 'day' as const,
      limitTokens: 1000,
      limitUsd: null,
      warningPct: 80,
      mode: 'report' as const,
      inputUsdPerMTok: null,
      outputUsdPerMTok: null,
    },
  },
]
const dayTraces: TraceEvent[] = [
  { id: 'd1', ts: '2026-12-22T12:00:00.000Z', sessionId: 's1', agent: 'daily-agent', kind: 'tool', tool: 'fs_read', status: 'ok', tokens: 800, tokenId: 'tok_day' },
  { id: 'd2', ts: '2026-12-23T10:00:00.000Z', sessionId: 's1', agent: 'daily-agent', kind: 'tool', tool: 'fs_read', status: 'ok', tokens: 700, tokenId: 'tok_day' },
]
const dayPanel = buildAgentPanelReport({ days: 7, nowMs, traces: dayTraces, outcomes: [], tokensWithBudgets: dayTokens })
const daily = dayPanel.agents.find((a) => a.tokenId === 'tok_day')!
assert.equal(dayPanel.summary.overBudget, 0)
assert.equal(daily.status, 'healthy')
assert.equal(daily.budget?.overBudget, false)
assert.equal(daily.budget?.tokenUtilizationPct, 70)
assert.equal(daily.activity.tokens, 1500)

console.log('PASS period-value-and-agent-panel tests (windowing, 5 metrics, budget status, zero prefix leak, per-period budget)')
