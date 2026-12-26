import assert from 'node:assert/strict'
import { assertCompleteRecallCorpus } from '../scripts/lib/memory-recall-gate.mts'

assert.doesNotThrow(() => assertCompleteRecallCorpus(8193, 8193))
assert.throws(() => assertCompleteRecallCorpus(8193, 8192), /retained 8192 of 8193/)
assert.throws(() => assertCompleteRecallCorpus(0, 0), /Incomplete recall corpus/)
