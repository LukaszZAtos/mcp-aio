/**
 * R568: tool-group latency limits come from a window of CI observations.
 * Run from console/: npx tsx tests/tool-latency-auto-limits.test.ts
 */
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { deriveLatencyLimits, observationsFromLatencyHistory } from '../scripts/tool-group-latency-limits.mts'

const base = {
  evaluationP95Ms: 100,
  deployP95Ms: 20,
  medianGroupP95Ms: 10,
  sourcesP95Ms: 5,
  auditP95Ms: 30,
  environmentP95Ms: 20,
  evalCompareP95Ms: 10,
  deployStatusP95Ms: 100,
}
const artifact = {
  checks: [
    { name: 'evaluationP95Ms', actual: base.evaluationP95Ms },
    { name: 'deployP95Ms', actual: base.deployP95Ms },
    { name: 'medianGroupP95Ms', actual: base.medianGroupP95Ms },
    { name: 'sourcesP95Ms', actual: base.sourcesP95Ms },
    { name: 'auditP95Ms', actual: base.auditP95Ms },
    { name: 'environmentP95Ms', actual: base.environmentP95Ms },
    { name: 'evalCompareP95Ms', actual: base.evalCompareP95Ms },
    { name: 'deployStatusP95Ms', actual: base.deployStatusP95Ms },
  ],
}
const observations = observationsFromLatencyHistory(artifact)
assert.equal(observations.length, 1)
assert.equal(observations[0]!.values.evaluationP95Ms, 100)
const first = deriveLatencyLimits(observations)
assert.deepEqual(first.limits, {
  evaluationP95Ms: 150,
  deployP95Ms: 30,
  medianGroupP95Ms: 25,
  sourcesP95Ms: 25,
  auditP95Ms: 45,
  environmentP95Ms: 30,
  evalCompareP95Ms: 25,
  deployStatusP95Ms: 150,
})
assert.equal(first.observedMax.evaluationP95Ms, 100)
assert.match(first.formula, /ceil5\(max\(observed\)/)

const larger = deriveLatencyLimits([
  ...observations,
  { run: 'next', values: { ...base, evaluationP95Ms: 200, deployStatusP95Ms: 300 } },
])
assert.equal(larger.limits.evaluationP95Ms, 300, 'the limit follows the new window maximum')
assert.equal(larger.limits.deployStatusP95Ms, 450)
assert.equal(larger.limits.deployP95Ms, 30)

assert.throws(
  () => deriveLatencyLimits([{ run: 'empty', values: {} }]),
  /no history for evaluationP95Ms/,
)

const script = readFileSync(join(import.meta.dirname, '..', 'scripts', 'tool-group-latency.mts'), 'utf8')
assert.ok(script.includes('--github') && script.includes('tool-group-latency-window.json'), 'script loads the CI window or committed fallback')
assert.ok(script.includes('deriveLatencyLimits') && script.includes('limitsSource'), 'script derives limits and records the source')
assert.ok(!/evaluationP95Ms:\s*700|deployP95Ms:\s*450|auditP95Ms:\s*300/.test(script), 'script no longer contains hand-written per-metric limits')
const baseline = JSON.parse(readFileSync(join(import.meta.dirname, '..', 'scripts', 'tool-group-latency-window.json'), 'utf8')) as { observations?: unknown[] }
assert.ok(Array.isArray(baseline.observations) && baseline.observations.length >= 3, 'committed fallback window has recent observations')
console.log(`PASS R568 auto limits: derived=${JSON.stringify(larger.limits)} source window observations=${baseline.observations!.length}`)
