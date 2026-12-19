import assert from 'node:assert/strict'
import { test } from 'node:test'
import { scenarioCost, stepMatches, type EvalStep, type RawCall } from '../scripts/lib/agent-ux-scenario.mts'

const step: EvalStep = { tool: 'memory_get', args: {}, expect: 'ok' }
const answer: RawCall = {
  status: 200, result: { content: [] }, text: '', json: {},
  isError: false, resultType: null, inputRequests: undefined, errorMessage: null, durationMs: 1,
}

test('verification is charged per response and kept separate from the agent budget', () => {
  assert.deepEqual(scenarioCost(2, 87, ['hello', 'abcde']), {
    calls: 2, tokens: 87, verificationCalls: 2, verificationTokens: 4, totalCalls: 4, totalTokens: 91,
  })
  assert.equal(scenarioCost(3, 10, []).totalTokens, 10)
})

test('HTTP and malformed responses cannot satisfy tool expectations', () => {
  for (const expect of ['ok', 'error', 'input_required'] as const) {
    const expected = { ...step, expect }
    assert.ok(stepMatches(expected, { ...answer, status: 503, isError: true }).length)
    assert.ok(stepMatches(expected, { ...answer, result: {}, isError: expect === 'error' }).length)
  }
  assert.deepEqual(stepMatches({ ...step, expect: 'error' }, { ...answer, isError: true }), [])
  assert.ok(stepMatches({ ...step, expect: 'input_required' }, { ...answer, isError: true, resultType: 'input_required' }).length)
})

test('missing records cannot pass a verification step', () => {
  const expected = { ...step, expectField: 'record', expectContains: 'consent target value' }
  assert.ok(stepMatches(expected, { ...answer, json: { record: null } }).length)
  assert.deepEqual(stepMatches(expected, { ...answer, json: { record: {} }, text: 'consent target value' }), [])
})
