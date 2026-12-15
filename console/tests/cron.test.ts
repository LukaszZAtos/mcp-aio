import assert from 'node:assert/strict'
import test from 'node:test'
import { computeNextRunIso, matchesCronExpression, validateCronExpression } from '../agent-env-mcp-server/src/store/automations.js'

test('cron validates fields and finds distant dates', () => {
  const next = (cronExpr: string, from: Date) =>
    computeNextRunIso({ cronExpr, enabled: true, intervalMinutes: 60 }, from.getTime())
  assert.equal(next('0 0 1 * *', new Date(2026, 0, 2)), new Date(2026, 1, 1).toISOString())
  assert.equal(next('0 12 29 2 *', new Date(2025, 2, 1)), new Date(2028, 1, 29, 12).toISOString())
  assert.equal(next('5-20/5,45 * * * *', new Date(2026, 0, 1, 10, 5, 59)), new Date(2026, 0, 1, 10, 10).toISOString())
  assert.ok(matchesCronExpression('0 12 * * 7', new Date(2026, 0, 4, 12)))
  for (const field of ['60', '*/0', '5,,6', '10-2', '1/2/3']) {
    assert.throws(() => validateCronExpression(field + ' * * * *'))
  }
  assert.throws(() => validateCronExpression('0 0 31 2 *'))
})
