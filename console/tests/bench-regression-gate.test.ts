// The call-p95 regression check may only block a run when the baseline was
// measured the same way on the same kind of machine. These cases pin the
// decision, including the two independent reasons the checked-in baseline
// cannot vouch for a CI run (another machine, another load methodology).
import assert from 'node:assert/strict'
import { test } from 'node:test'

import {
  compareRegression,
  type BenchEnvironment,
  type BenchMethodology,
  type RegressionInput,
} from '../scripts/lib/bench-regression.mts'

const runnerEnvironment: BenchEnvironment = {
  node: 'v22.24.0',
  platform: 'linux',
  release: '7.0.0-1024-azure',
  arch: 'x64',
  cpus: 4,
  totalMemMb: 15983,
}

const runnerMethodology: BenchMethodology = {
  callsPerLevel: 300,
  trialsPerLevel: 45,
  latencyProcesses: 3,
  warmupCalls: 600,
}

const baselineEnvironment: BenchEnvironment = {
  node: 'v24.22.1',
  platform: 'linux',
  release: '4.19.0-gvisor',
  arch: 'x64',
  cpus: 4,
  totalMemMb: 8192,
}

// The committed console/docs/proof-agent-ux/startup-baseline.json records only
// callsPerLevel; the trial, process and warm-up counts arrived later.
const baselineMethodology: BenchMethodology = { callsPerLevel: 100 }

const input = (overrides: Partial<RegressionInput> = {}): RegressionInput => ({
  currentP95Ms: 190.72,
  baselineP95Ms: 247.21,
  limitPct: 5,
  currentEnvironment: runnerEnvironment,
  baselineEnvironment: runnerEnvironment,
  currentMethodology: runnerMethodology,
  baselineMethodology: runnerMethodology,
  ...overrides,
})

test('a comparable run within the limit passes and reports the percentage', () => {
  const verdict = compareRegression(input({ currentP95Ms: 200 }))
  assert.equal(verdict.comparable, true)
  assert.equal(verdict.ok, true)
  assert.equal(verdict.actualPct, -19.1)
  assert.equal(verdict.allowedP95Ms, 259.57)
  assert.deepEqual(verdict.reasons, [])
  assert.match(verdict.note, /limit 5% above baseline p95 247\.21 ms \(allowed median p95 <= 259\.57 ms\)/)
  assert.doesNotMatch(verdict.note, /reported only/)
})

test('a comparable run above the limit fails, so the check still blocks', () => {
  const verdict = compareRegression(input({ currentP95Ms: 266.11 }))
  assert.equal(verdict.comparable, true)
  assert.equal(verdict.ok, false)
  assert.equal(verdict.actualPct, 7.65)
  assert.match(verdict.note, /limit 5% above baseline p95 247\.21 ms/)
})

test('a run exactly at the allowed ceiling still passes', () => {
  assert.equal(compareRegression(input({ currentP95Ms: 259.57 })).ok, true)
  assert.equal(compareRegression(input({ currentP95Ms: 259.58 })).ok, false)
})

test('the committed baseline cannot block a CI run measured on another machine', () => {
  const verdict = compareRegression(
    input({
      currentP95Ms: 266.11,
      baselineEnvironment,
      baselineMethodology,
    }),
  )
  assert.equal(verdict.comparable, false)
  assert.equal(verdict.ok, true)
  // The failure from run 51783661099 (job 160088685673): +7.65% on unchanged
  // server code. It is reported, not enforced.
  assert.equal(verdict.actualPct, 7.65)
  assert.ok(verdict.reasons.some((reason) => reason.startsWith('kernel differs')))
  assert.ok(verdict.reasons.some((reason) => reason.startsWith('memory differs')))
  assert.ok(verdict.reasons.some((reason) => reason.startsWith('Node major differs')))
  assert.ok(verdict.reasons.some((reason) => reason.startsWith('calls per level differs')))
  assert.match(verdict.note, /^reported only, the limit is not enforced:/)
  assert.match(verdict.note, /Regenerate the baseline on this image with `npx tsx scripts\/bench-server\.mts --write-baseline`/)
  assert.match(verdict.note, /Absolute thresholds still block\./)
})

test('a methodology mismatch alone is enough to report instead of enforce', () => {
  const verdict = compareRegression(input({ currentP95Ms: 266.11, baselineMethodology }))
  assert.equal(verdict.comparable, false)
  assert.equal(verdict.ok, true)
  assert.deepEqual(verdict.reasons, [
    'calls per level differs (baseline 100, this run 300)',
    'the baseline records no trial count',
    'the baseline records no process count',
    'the baseline records no warm-up calls',
  ])
})

test('an environment field the baseline does not record can never vouch for a run', () => {
  const partial: BenchEnvironment = { ...runnerEnvironment }
  delete partial.totalMemMb
  const verdict = compareRegression(input({ currentP95Ms: 266.11, baselineEnvironment: partial }))
  assert.equal(verdict.comparable, false)
  assert.equal(verdict.ok, true)
  assert.ok(verdict.reasons.includes('the baseline records no memory'))
})

test('a missing Node version, platform or methodology is a mismatch, not a pass', () => {
  for (const baselineEnvironment of [{}, { node: undefined }, undefined]) {
    const verdict = compareRegression(input({ currentP95Ms: 266.11, baselineEnvironment }))
    assert.equal(verdict.comparable, false)
    assert.equal(verdict.ok, true)
    assert.ok(verdict.reasons.length >= 6, `expected every unrecorded field to be named, got ${verdict.reasons.join('; ')}`)
  }
  const noMethodology = compareRegression(input({ currentP95Ms: 266.11, baselineMethodology: undefined }))
  assert.equal(noMethodology.comparable, false)
  assert.equal(noMethodology.ok, true)
  assert.ok(noMethodology.reasons.includes('the baseline records no calls per level'))
})

test('the comparison survives a zero baseline instead of dividing by zero', () => {
  const verdict = compareRegression(input({ baselineP95Ms: 0, currentP95Ms: 190 }))
  assert.equal(verdict.actualPct, 0)
  assert.equal(verdict.allowedP95Ms, 0)
  assert.equal(verdict.ok, false)
})

test('Node major differs only when the major digit differs', () => {
  const sameMajor = compareRegression(input({ baselineEnvironment: { ...runnerEnvironment, node: 'v22.11.0' } }))
  assert.equal(sameMajor.comparable, true)
  const otherMajor = compareRegression(input({ baselineEnvironment: { ...runnerEnvironment, node: 'v20.11.0' } }))
  assert.equal(otherMajor.comparable, false)
  assert.ok(otherMajor.reasons.some((reason) => reason.startsWith('Node major differs (baseline v20.11.0, this run v22.24.0)')))
})
