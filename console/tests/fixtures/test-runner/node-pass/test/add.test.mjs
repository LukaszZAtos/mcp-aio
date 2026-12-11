import assert from 'node:assert/strict'
import test from 'node:test'

import { add, double } from '../add.mjs'

test('adds two numbers', () => {
  assert.equal(add(2, 3), 5)
})

test('doubles through add', () => {
  assert.equal(double(4), 8)
})
