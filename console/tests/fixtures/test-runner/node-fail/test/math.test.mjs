import assert from 'node:assert/strict'
import test from 'node:test'

import { add, subtract } from '../math.mjs'

test('adds two numbers', () => {
  assert.equal(add(2, 3), 5)
})

test('subtracts two numbers', () => {
  assert.equal(subtract(5, 2), 3, 'subtract(5, 2) must be 3')
})
