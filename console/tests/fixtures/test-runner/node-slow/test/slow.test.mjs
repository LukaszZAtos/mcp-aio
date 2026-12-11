import assert from 'node:assert/strict'
import test from 'node:test'

// Long enough that a short timeout must kill the runner.
test('waits longer than the caller allows', async () => {
  await new Promise((resolve) => setTimeout(resolve, 2000))
  assert.ok(true)
})
