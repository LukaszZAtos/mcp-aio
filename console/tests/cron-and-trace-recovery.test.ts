import assert from 'node:assert/strict'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { computeNextRunIso, matchesCronExpression, validateCronExpression } from '../agent-env-mcp-server/src/store/automations.js'
import { TraceStore } from '../agent-env-mcp-server/src/store/traces.js'

// A schedule further away than two weeks used to get no next run at all.
const next = (cronExpr: string, from: Date) => computeNextRunIso({ cronExpr, enabled: true, intervalMinutes: 60 }, from.getTime())
assert.equal(next('0 0 1 * *', new Date(2026, 0, 2)), new Date(2026, 1, 1).toISOString())
assert.equal(next('0 12 29 2 *', new Date(2025, 2, 1)), new Date(2028, 1, 29, 12).toISOString())
assert.equal(next('5-20/5,45 * * * *', new Date(2026, 0, 1, 10, 5, 59)), new Date(2026, 0, 1, 10, 10).toISOString())
assert.equal(next('*/15 * * * *', new Date(2026, 0, 1, 10, 0)), new Date(2026, 0, 1, 10, 15).toISOString())
assert.ok(matchesCronExpression('0 12 * * 7', new Date(2026, 0, 4, 12)), '7 is Sunday')
for (const field of ['60', '*/0', '5,,6', '10-2', '1/2/3']) {
  assert.throws(() => validateCronExpression(`${field} * * * *`), /cron/, field)
}
assert.throws(() => validateCronExpression('0 0 31 2 *'), /calendar date/)
assert.equal(next('0 0 31 2 *', new Date()), null, 'a stored impossible schedule never runs')

// Valid JSON that is not an event must not break reads.
const dir = await mkdtemp(join(tmpdir(), 'trace-lines-'))
try {
  const event = { id: 'a', sessionId: 's', agent: 'x', kind: 'tool', status: 'ok', ts: new Date().toISOString() }
  await writeFile(join(dir, 'events.jsonl'), `null\n[]\n7\n{}\n{"id":"only"}\n{"torn\n${JSON.stringify(event)}\n`)
  const store = new TraceStore(dir)
  assert.deepEqual((await store.read()).map((item) => item.id), ['a'])
  assert.deepEqual(await store.read({ access: { ownerId: 'other' } }), [])
  await store.summary()
} finally {
  await rm(dir, { recursive: true, force: true, maxRetries: 5 })
}
console.log('cron-and-trace-recovery: ok')
