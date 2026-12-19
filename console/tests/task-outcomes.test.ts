import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { evaluateOutcomes } from '../scripts/lib/task-outcomes.mts'

const reply = (data: unknown, isError = false) => ({
  status: 200, payload: { result: { isError, content: [{ type: 'text', text: JSON.stringify(data) }] } },
})

test('unexpected tools are never executed and a success envelope cannot replace state verification', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'outcome-fixture-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  const choices = ['unexpected', 'fs_write', 'fs_edit', 'fs_edit', 'fs_read', 'fs_read']
  let index = -1
  const dispatched: unknown[] = []
  const report = await evaluateOutcomes(dir, async (name, args) => {
    if (name === 'tool_search') {
      index++
      if (index === 5) return { status: 200, payload: {} }
      return reply({ matches: [{ name: choices[index] }] })
    }
    dispatched.push(args.tool)
    if (index === 2) return reply({ error: 'failed' }, true)
    return reply({ content: 'incorrect' })
  })
  assert.deepEqual(dispatched, ['fs_write', 'fs_edit', 'fs_edit', 'fs_read'])
  assert.deepEqual(report.rows.map(row => row.stage), [
    'selection', 'verification', 'dispatch', 'verification', 'verification', 'search',
  ])
  assert.equal(report.completed, 0)
  assert.equal(report.calls, 10)
})
