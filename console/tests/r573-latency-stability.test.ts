/**
 * R573: warmup and single-spike retry keep environmentP95Ms deterministic
 * without raising limits. Run from console/: npx tsx tests/r573-latency-stability.test.ts
 */
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { shouldRetrySingleSpike } from '../scripts/tool-group-latency-spike.mts'

const normal = [12, 15, 14, 13, 201.4, 16, 17, 14, 15, 13]
assert.equal(shouldRetrySingleSpike(normal, 140), true, 'one isolated spike above the limit is retried when all other samples are normal')
assert.equal(shouldRetrySingleSpike([12, 15, 14, 13, 80, 16, 17, 14, 15, 13], 140), false, 'no retry when every sample is already within the limit')
assert.equal(shouldRetrySingleSpike([12, 15, 14, 13, 201, 190, 17, 14, 15, 13], 140), false, 'no retry when two samples are over the limit')
assert.equal(shouldRetrySingleSpike([160, 170, 180, 190, 165, 175, 185, 195], 140), false, 'no retry when the remaining samples are also slow')
assert.equal(shouldRetrySingleSpike([1, 2, 3, 500], 140), false, 'fewer than five samples never trigger a retry')

const script = readFileSync(join(import.meta.dirname, '..', 'scripts', 'tool-group-latency.mts'), 'utf8')
assert.ok(script.includes("argValue('warmup')") && script.includes("argValue('spike-retry')"), 'script exposes warmup and spike-retry flags')
assert.ok(script.includes('WARMUP') && script.includes('shouldRetrySingleSpike'), 'script warms up and uses single-spike retry')
assert.ok(script.includes('TOOL_GROUP_LATENCY_RETRY'), 'retry is visible in the gate log')
const workflow = readFileSync(join(import.meta.dirname, '..', '..', '.github', 'workflows', 'startup-memory-gate.yml'), 'utf8')
assert.ok(workflow.includes('--samples=25 --warmup=2 --spike-retry=1 --readonly-samples=5'), 'gate uses more samples, warmup and one spike retry')
assert.ok(!/environmentP95Ms\s*=\s*\d+/.test(workflow), 'gate does not hard-code a raised environment limit')
console.log('PASS R573 latency stability: warmup=2 samples=25 spike-retry=1 and single-spike guard verified')
