import assert from 'node:assert/strict'

import {
  isLikelyReadOnlyTool,
  matchesToolGlob,
  simulatePolicyImpact,
} from '../agent-env-mcp-server/src/lib/policy-simulator.js'
import type { TraceEvent } from '../agent-env-mcp-server/src/store/traces.js'

const baseMs = Date.parse('2026-12-27T12:00:00.000Z')
const ev = (idx: number, overrides: Partial<TraceEvent>): TraceEvent => ({
  id: `ev_${idx}`,
  ts: new Date(baseMs + idx * 1000).toISOString(),
  sessionId: 'sess_1',
  agent: 'agent-1',
  kind: 'tool',
  tool: 'memory_get',
  status: 'ok',
  durationMs: 25,
  tokenId: 'tok_1',
  outputChars: 120,
  ...overrides,
})

// 1. Glob matching & read-only classification helpers.
assert.equal(matchesToolGlob('memory_get', 'memory_*'), true)
assert.equal(matchesToolGlob('fs_read', 'memory_*'), false)
assert.equal(matchesToolGlob('bridge:srv:read', '*:read'), true)
assert.equal(matchesToolGlob('memory_delete', '*_delete'), true)
assert.equal(isLikelyReadOnlyTool('fs_read'), true)
assert.equal(isLikelyReadOnlyTool('fs_write'), false)
assert.equal(isLikelyReadOnlyTool('custom_query', new Set(['custom_query'])), true)

// 2. Empty/clean replay -> safe_to_enforce.
const clean = simulatePolicyImpact([ev(1, { tool: 'memory_get' }), ev(2, { tool: 'fs_read' })], {
  allowedTools: ['memory_*', 'fs_*'],
  readOnlyOnly: true,
})
assert.equal(clean.format, 'mcp-aio-policy-simulation-v1')
assert.equal(clean.readinessVerdict, 'safe_to_enforce')
assert.equal(clean.totals.wouldBlock, 0)
assert.equal(clean.totals.wouldAllow, 2)

// 3. deniedTools takes precedence over allowedTools globs + readOnlyOnly enforcement.
const mixed = simulatePolicyImpact(
  [
    ev(1, { tool: 'memory_get' }),
    ev(2, { tool: 'memory_delete', args: '{"key":"secret=TOP_SECRET_VALUE"}' }),
    ev(3, { tool: 'fs_write' }),
    ev(4, { tool: 'bash_exec' }),
  ],
  {
    allowedTools: ['memory_*', 'fs_*'],
    deniedTools: ['memory_delete'],
    readOnlyOnly: true,
  },
)
assert.equal(mixed.readinessVerdict, 'high_disruption')
assert.equal(mixed.totals.wouldAllow, 1)
assert.equal(mixed.totals.wouldBlock, 3)
assert.equal(mixed.byReason.denied_tool, 1)
assert.equal(mixed.byReason.read_only_violation, 1)
assert.equal(mixed.byReason.not_in_allowlist, 1)
// Ensure raw args secrets never appear in sampleBlockedCalls!
assert.equal(JSON.stringify(mixed.sampleBlockedCalls).includes('TOP_SECRET_VALUE'), false)

// 4. Sliding-window rate limit + identical-call loop + consecutive-error loop.
const burstEvents: TraceEvent[] = [
  ev(1, { tool: 'fs_read', args: '{"p":"a"}', status: 'ok' }),
  ev(2, { tool: 'fs_read', args: '{"p":"a"}', status: 'ok' }),
  ev(3, { tool: 'fs_read', args: '{"p":"a"}', status: 'ok' }),
]
const loopReport = simulatePolicyImpact(burstEvents, {
  loopGuard: { windowMs: 60_000, maxIdenticalCallsInWindow: 2, maxConsecutiveErrors: 5 },
})
assert.equal(loopReport.byReason.identical_call_loop, 1)

const rateReport = simulatePolicyImpact(burstEvents, {
  maxCallsPerTokenWindow: { maxCalls: 2, windowMs: 60_000 },
})
assert.equal(rateReport.byReason.rate_limit_exceeded, 1)

const errEvents: TraceEvent[] = [
  ev(1, { tool: 'fs_read', args: '{"p":"1"}', status: 'error' }),
  ev(2, { tool: 'fs_read', args: '{"p":"2"}', status: 'error' }),
  ev(3, { tool: 'fs_read', args: '{"p":"3"}', status: 'ok' }),
]
const errLoopReport = simulatePolicyImpact(errEvents, {
  loopGuard: { windowMs: 60_000, maxIdenticalCallsInWindow: 10, maxConsecutiveErrors: 2 },
})
assert.equal(errLoopReport.byReason.consecutive_error_loop, 1)

// 5. Output size cap counts as warning without inflating wouldBlock.
const sizeReport = simulatePolicyImpact(
  [ev(1, { tool: 'fs_read', outputChars: 5000 }), ev(2, { tool: 'fs_read', outputChars: 100 })],
  { maxOutputChars: 1000 },
)
assert.equal(sizeReport.totals.wouldBlock, 0)
assert.equal(sizeReport.totals.wouldWarn, 1)
assert.equal(sizeReport.totals.wouldAllow, 1)
assert.equal(sizeReport.byReason.output_size_exceeded, 1)
assert.equal(sizeReport.readinessVerdict, 'safe_to_enforce')

console.log('PASS policy-simulator tests (clean replay, deny precedence, readOnlyOnly, rate limit, identical/error loops, output warning, no arg leakage)')
