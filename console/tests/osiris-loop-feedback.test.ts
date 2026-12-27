/**
 * R547: osiris-lite loop feedback contract.
 *
 * Covers the envelope (`osiris.mcp-aio.loop-feedback/v1`), the ack
 * (`osiris.mcp-aio.loop-ack/v1`), the explicit bad-schema error, the rejected
 * ack, the unchanged old report format and the read-only loop read model.
 *
 * Run from console/:
 *   npx tsx tests/osiris-loop-feedback.test.ts
 */
import assert from 'node:assert/strict'

import {
  buildOsirisLoopReadModel,
  isOsirisLoopEnvelope,
  OSIRIS_LOOP_ACK_SCHEMA,
  OSIRIS_LOOP_FEEDBACK_SCHEMA,
  OSIRIS_LOOP_READ_MODEL_FORMAT,
  parseOsirisLoopFeedback,
  sanitizeStoredLoop,
} from '../agent-env-mcp-server/src/lib/osiris-loop.js'
import { validateFeedbackReport } from '../agent-env-mcp-server/src/lib/tool-learning.js'

const nowIso = '2026-12-27T16:40:01.000Z'
const NOW = Date.parse(nowIso)

function envelope(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    schema: OSIRIS_LOOP_FEEDBACK_SCHEMA,
    source: 'osiris-lite',
    generated_at: '2026-12-27T16:40:00.000Z',
    summary: { call_count: 1, ok_count: 1, error_count: 0, error_codes: {} },
    calls: [
      {
        tool: 'tools/list',
        duration_ms: 42,
        result: 'OK',
        error: null,
        response_bytes: 512,
        timestamp: '2026-12-27T16:40:00.000Z',
      },
    ],
    loop: {
      loop_id: 'osiris-r547-contract',
      round: 'R547',
      task_id: 'r547-contract',
      workspace_id: 'default',
      started_at: '2026-12-27T16:39:58.000Z',
      finished_at: '2026-12-27T16:40:00.000Z',
      duration_ms: 2000,
      status: 'DEGRADED',
      cost_usd: null,
      cost_status: 'not_measured',
      errors: [{ code: 'MCP_AIO_TOOL_ERROR', phase: 'tool_call', count: 1, fatal: false }],
      paths: [
        { name: 'tools_list', status: 'PASS', evidence: 'src/test.ts' },
        { name: 'gateway_scan', status: 'FAIL', evidence: 'src/test.ts' },
      ],
    },
    ...overrides,
  }
}

// 1. Valid envelope: accepted ack, decision retry, next action, limits, errors.
const valid = parseOsirisLoopFeedback(envelope(), NOW)
assert.equal(valid.kind, 'ack')
assert.equal(valid.accepted, true)
if (valid.kind === 'ack' && valid.accepted) {
  assert.equal(valid.ack.schema, OSIRIS_LOOP_ACK_SCHEMA)
  assert.equal(valid.ack.loop_id, 'osiris-r547-contract')
  assert.equal(valid.ack.received_at, nowIso)
  assert.equal(valid.ack.status, 'accepted')
  assert.equal(valid.ack.decision, 'retry')
  assert.equal(valid.ack.next_actions.length, 1)
  assert.equal(valid.ack.next_actions[0]!.action, 'retry_failed_path')
  assert.ok(valid.ack.next_actions[0]!.reason.includes('gateway_scan'))
  assert.equal(valid.ack.limits.max_cost_usd, null)
  assert.equal(valid.ack.limits.max_duration_ms, 600_000)
  assert.equal(valid.ack.errors.length, 1)
  assert.equal(valid.ack.errors[0]!.code, 'MCP_AIO_TOOL_ERROR')
  assert.equal(valid.report.source, 'osiris-lite')
  assert.equal(valid.report.calls.length, 1)
  assert.equal(valid.report.calls[0]!.result, 'ok')
  assert.equal(valid.report.calls[0]!.durationMs, 42)
  assert.equal(valid.report.loop.decision, 'retry')
  assert.equal(valid.report.loop.received_at, nowIso)
  assert.equal(valid.nowMs, NOW)
  const stored = sanitizeStoredLoop(valid.report.loop)
  assert.ok(stored)
  assert.equal(stored!.loop_id, 'osiris-r547-contract')
}

// A clean OK loop answers continue without next actions; ERROR and fatal stop.
const okLoop = parseOsirisLoopFeedback(
  envelope({
    loop: {
      ...(envelope().loop as Record<string, unknown>),
      loop_id: 'osiris-r547-ok',
      status: 'OK',
      errors: [],
      paths: [{ name: 'tools_list', status: 'PASS', evidence: 'src/test.ts' }],
    },
  }),
  NOW,
)
assert.equal(okLoop.kind, 'ack')
if (okLoop.kind === 'ack' && okLoop.accepted) {
  assert.equal(okLoop.ack.decision, 'continue')
  assert.deepEqual(okLoop.ack.next_actions, [])
  assert.deepEqual(okLoop.ack.errors, [])
}
const errorLoop = parseOsirisLoopFeedback(
  envelope({
    loop: {
      ...(envelope().loop as Record<string, unknown>),
      loop_id: 'osiris-r547-error',
      status: 'ERROR',
      errors: [{ code: 'BOOM', phase: 'run', count: 1, fatal: true }],
    },
  }),
  NOW,
)
assert.equal(errorLoop.kind, 'ack')
if (errorLoop.kind === 'ack' && errorLoop.accepted) {
  assert.equal(errorLoop.ack.decision, 'stop')
  assert.equal(errorLoop.ack.next_actions[0]!.action, 'stop_loop')
}

// 2. Bad schema version is an explicit 400 error, also when schema is missing.
for (const badSchema of ['osiris.mcp-aio.loop-feedback/v2', 'v1', '', 7, undefined]) {
  const body = envelope({ schema: badSchema })
  if (badSchema === undefined) delete body.schema
  const result = parseOsirisLoopFeedback(body, NOW)
  assert.equal(result.kind, 'error', `schema ${String(badSchema)} must fail explicitly`)
  if (result.kind === 'error') {
    assert.equal(result.status, 400)
    assert.equal(result.code, 'OSIRIS_LOOP_SCHEMA_UNSUPPORTED')
    assert.ok(result.message.includes(OSIRIS_LOOP_FEEDBACK_SCHEMA))
  }
}
assert.equal(isOsirisLoopEnvelope(envelope()), true)
assert.equal(isOsirisLoopEnvelope({ loop: {} }), true)
assert.equal(isOsirisLoopEnvelope({ source: 'osiris', calls: [] }), false)
assert.equal(isOsirisLoopEnvelope({ schema: OSIRIS_LOOP_FEEDBACK_SCHEMA }), true)

// 3. Old report format works unchanged and never enters the loop path.
const oldReport = {
  source: 'osiris',
  calls: [{ tool: 'fs_read', time: '2026-12-27T16:40:00.000Z', result: 'ok', durationMs: 12 }],
}
assert.equal(isOsirisLoopEnvelope(oldReport), false)
const oldChecked = validateFeedbackReport(oldReport)
assert.equal(oldChecked.ok, true)
if (oldChecked.ok) {
  assert.equal(oldChecked.report.source, 'osiris')
  assert.equal(oldChecked.report.calls[0]!.result, 'ok')
}

// 4. Valid schema with invalid content answers a rejected ack (HTTP 200).
const rejected = parseOsirisLoopFeedback(
  envelope({
    summary: { call_count: 2, ok_count: 1, error_count: 0, error_codes: {} },
  }),
  NOW,
)
assert.equal(rejected.kind, 'ack')
assert.equal(rejected.accepted, false)
if (rejected.kind === 'ack' && !rejected.accepted) {
  assert.equal(rejected.ack.schema, OSIRIS_LOOP_ACK_SCHEMA)
  assert.equal(rejected.ack.loop_id, 'osiris-r547-contract')
  assert.equal(rejected.ack.status, 'rejected')
  assert.equal(rejected.ack.decision, 'stop')
  assert.deepEqual(rejected.ack.next_actions, [])
  assert.ok(rejected.ack.errors.length >= 1)
  assert.equal(rejected.ack.errors[0]!.code, 'OSIRIS_LOOP_INVALID')
  assert.ok(rejected.ack.errors[0]!.message.includes('call_count'))
  assert.equal(rejected.ack.limits.max_duration_ms, 600_000)
}
const badCost = parseOsirisLoopFeedback(
  envelope({
    loop: {
      ...(envelope().loop as Record<string, unknown>),
      loop_id: 'osiris-r547-badcost',
      cost_status: 'measured',
      cost_usd: null,
    },
  }),
  NOW,
)
assert.equal(badCost.kind, 'ack')
assert.equal(badCost.accepted, false)
if (badCost.kind === 'ack' && !badCost.accepted) {
  assert.equal(badCost.ack.status, 'rejected')
  assert.ok(badCost.ack.errors.some((error) => error.message.includes('cost_usd')))
}
// Without any valid loop_id there is no ack to build: explicit 400.
const noLoopId = parseOsirisLoopFeedback(
  envelope({ loop: { ...(envelope().loop as Record<string, unknown>), loop_id: '' } }),
  NOW,
)
assert.equal(noLoopId.kind, 'error')
if (noLoopId.kind === 'error') {
  assert.equal(noLoopId.status, 400)
  assert.equal(noLoopId.code, 'OSIRIS_LOOP_INVALID')
}
// A bad call shape is also rejected, not dropped silently.
const badCall = parseOsirisLoopFeedback(
  envelope({
    calls: [
      {
        tool: 'tools/list',
        duration_ms: 42,
        result: 'OK',
        error: 'not-null-on-ok',
        response_bytes: 512,
        timestamp: '2026-12-27T16:40:00.000Z',
      },
    ],
  }),
  NOW,
)
assert.equal(badCall.kind, 'ack')
assert.equal(badCall.accepted, false)

// 5. Read model: summary and rows from stored loops, owner-scoped input.
const measured = parseOsirisLoopFeedback(
  envelope({
    loop: {
      ...(envelope().loop as Record<string, unknown>),
      loop_id: 'osiris-r547-measured',
      status: 'OK',
      cost_status: 'measured',
      cost_usd: 0.5,
      errors: [],
      paths: [{ name: 'tools_list', status: 'PASS', evidence: 'src/test.ts' }],
    },
  }),
  NOW + 1000,
)
assert.equal(measured.kind, 'ack')
assert.equal(measured.accepted, true)
const reports = [
  ...(valid.kind === 'ack' && valid.accepted ? [{ loop: valid.report.loop }] : []),
  ...(measured.kind === 'ack' && measured.accepted ? [{ loop: measured.report.loop }] : []),
  { loop: sanitizeStoredLoop(okLoop.kind === 'ack' && okLoop.accepted ? okLoop.report.loop : null) },
]
const model = buildOsirisLoopReadModel(reports, NOW + 2000)
assert.equal(model.format, OSIRIS_LOOP_READ_MODEL_FORMAT)
assert.equal(model.readOnly, true)
assert.equal(model.summary.loops, 3)
assert.equal(model.summary.byStatus.DEGRADED, 1)
assert.equal(model.summary.byStatus.OK, 2)
assert.equal(model.summary.byStatus.ERROR, 0)
assert.equal(model.summary.byDecision.retry, 1)
assert.equal(model.summary.byDecision.continue, 2)
assert.equal(model.summary.durationMs.total, 6000)
assert.equal(model.summary.durationMs.avg, 2000)
assert.equal(model.summary.costUsd.status, 'measured')
assert.equal(model.summary.costUsd.total, 0.5)
assert.equal(model.summary.costUsd.measuredLoops, 1)
assert.equal(model.summary.costUsd.notMeasuredLoops, 2)
assert.equal(model.summary.errorCount, 1)
assert.equal(model.summary.failedPaths, 1)
assert.deepEqual(model.summary.rounds, ['R547'])
assert.equal(model.loops[0]!.loopId, 'osiris-r547-measured')
assert.equal(model.loops[0]!.costUsd, 0.5)
assert.equal(model.loops.length, 3)
const empty = buildOsirisLoopReadModel([], NOW)
assert.equal(empty.summary.loops, 0)
assert.equal(empty.summary.costUsd.total, null)
assert.equal(empty.summary.costUsd.status, 'not_measured')
assert.deepEqual(empty.loops, [])

console.log('ALL OSIRIS LOOP FEEDBACK TESTS PASSED')
