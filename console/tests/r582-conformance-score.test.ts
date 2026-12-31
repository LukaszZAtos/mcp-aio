/**
 * R582 deterministic A-F MCP conformance score tests.
 *
 * Run from console/:
 *   npx tsx tests/r582-conformance-score.test.ts
 */
import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

import {
  CONFORMANCE_BASELINE_PENALTIES,
  CONFORMANCE_GRADE_THRESHOLDS,
  CONFORMANCE_SCORE_WEIGHTS,
  ConformanceScoreError,
  PINNED_CONFORMANCE_SUITE_VERSION,
  PINNED_CONFORMANCE_SUMMARY_SHA256,
  gradeForConformanceScore,
  loadPinnedConformanceScore,
  scoreConformanceSummary,
} from '../agent-env-mcp-server/src/lib/conformance-score.js'

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..')
const summary = JSON.parse(
  readFileSync(join(repoRoot, 'console', 'docs', 'mcp-conformance-summary.json'), 'utf8'),
)

// ---- 1. Named weights, thresholds and penalties are in code ----
assert.deepEqual(CONFORMANCE_SCORE_WEIGHTS, { server2026: 50, server2025: 25, authorization: 15, baselineIntegrity: 10 })
assert.deepEqual(
  CONFORMANCE_GRADE_THRESHOLDS.map((item) => [item.grade, item.minScore]),
  [
    ['A', 95],
    ['B', 85],
    ['C', 70],
    ['D', 60],
    ['F', 0],
  ],
)
assert.deepEqual(CONFORMANCE_BASELINE_PENALTIES, { unexpected: 25, stale: 15 })
assert.equal(gradeForConformanceScore(100), 'A')
assert.equal(gradeForConformanceScore(95), 'A')
assert.equal(gradeForConformanceScore(94.9), 'B')
assert.equal(gradeForConformanceScore(85), 'B')
assert.equal(gradeForConformanceScore(84.9), 'C')
assert.equal(gradeForConformanceScore(70), 'C')
assert.equal(gradeForConformanceScore(69.9), 'D')
assert.equal(gradeForConformanceScore(60), 'D')
assert.equal(gradeForConformanceScore(59.9), 'F')

// ---- 2. Pinned summary scores deterministically and exposes gaps ----
const result = loadPinnedConformanceScore(join(repoRoot, 'console', 'docs', 'mcp-conformance-summary.json'))
assert.equal(PINNED_CONFORMANCE_SUITE_VERSION, '0.2.0')
assert.equal(PINNED_CONFORMANCE_SUMMARY_SHA256, '4c126d3c362016696bd933ff32fdb40c3061c93f4576d503282cd69028d8e1b6')
assert.equal(result.pin.pinned, true)
assert.equal(result.pin.suiteVersion, '0.2.0')
assert.equal(result.pin.summarySha256, PINNED_CONFORMANCE_SUMMARY_SHA256)
assert.equal(result.grade, 'A')
assert.equal(result.score, 99.7)
assert.equal(result.maxScore, 100)
assert.equal(result.components.length, 4)
assert.deepEqual(
  result.components.map((component) => [component.id, component.weight, component.points]),
  [
    ['server2026', 50, 49.7],
    ['server2025', 25, 25],
    ['authorization', 15, 15],
    ['baselineIntegrity', 10, 10],
  ],
)
assert.equal(result.server['2026-07-28'].passed, 192)
assert.equal(result.server['2026-07-28'].failures, 1)
assert.equal(result.server['2025-11-25'].passed, 82)
assert.equal(result.authorization['2026-07-28'].passed, 2)
assert.equal(result.authorization['2025-11-25'].passed, 2)
assert.deepEqual(result.baseline.matchedEntries, [
  'tasks-required-task-error:sep-2663-server-returns-missing-capability-when-required',
])
assert.deepEqual(result.notMeasured, ['optional-extensions'])
assert.ok(result.gaps.length >= 2)
for (const gap of result.gaps) {
  assert.ok(gap.requirement.length > 0)
  assert.ok(gap.action.length > 0)
  assert.ok(gap.codeLocation.path.length > 0)
  assert.ok(gap.codeLocation.note.length > 0)
  assert.ok(existsSync(join(repoRoot, gap.codeLocation.path)), `code location exists: ${gap.codeLocation.path}`)
}
const expectedGap = result.gaps.find((gap) => gap.category === 'expected-baseline')
assert.ok(expectedGap)
assert.equal(expectedGap.severity, 'minor')
assert.equal(expectedGap.affectsScore, true)
assert.match(expectedGap.requirement, /SEP-2663/)
const notMeasuredGap = result.gaps.find((gap) => gap.category === 'not-measured')
assert.ok(notMeasuredGap)
assert.equal(notMeasuredGap.affectsScore, false)
assert.match(notMeasuredGap.codeLocation.path, /mcp-conformance-extensions\.md$/)

// Same input gives the exact same JSON (no clock, no randomness).
const direct = scoreConformanceSummary(summary, {
  summarySha256: PINNED_CONFORMANCE_SUMMARY_SHA256,
  summaryPath: 'console/docs/mcp-conformance-summary.json',
})
assert.equal(JSON.stringify(direct), JSON.stringify(result))
assert.equal(scoreConformanceSummary(summary, { summarySha256: PINNED_CONFORMANCE_SUMMARY_SHA256 }).score, 99.7)

// ---- 3. Validation rejects wrong schema, pin and counts ----
function throwsCode(fn: () => unknown, code: string): void {
  assert.throws(fn, (error: unknown) => {
    assert.ok(error instanceof ConformanceScoreError)
    assert.equal((error as ConformanceScoreError).code, code)
    return true
  })
}
throwsCode(() => scoreConformanceSummary(summary, { summarySha256: '0'.repeat(64) }), 'pin-sha256-mismatch')
throwsCode(() => scoreConformanceSummary({ ...summary, suiteVersion: '9.9.9' }), 'pin-suite-version-mismatch')
throwsCode(() => scoreConformanceSummary({ ...summary, schemaVersion: 2 }), 'unknown-schema')
throwsCode(
  () =>
    scoreConformanceSummary({
      ...summary,
      server: {
        ...summary.server,
        '2026-07-28': { ...summary.server['2026-07-28'], totalChecks: 999 },
      },
    }),
  'wrong-check-counts',
)
throwsCode(
  () =>
    scoreConformanceSummary({
      ...summary,
      baseline: { ...summary.baseline, matchedEntries: [...summary.baseline.matchedEntries, summary.baseline.matchedEntries[0]] },
    }),
  'duplicate-entry',
)
throwsCode(
  () =>
    scoreConformanceSummary({
      ...summary,
      baseline: { ...summary.baseline, unexpected: [summary.baseline.matchedEntries[0]] },
    }),
  'duplicate-entry',
)

// ---- 4. Baseline penalties change the grade deterministically ----
const withUnexpected = scoreConformanceSummary({
  ...summary,
  baseline: { ...summary.baseline, unexpected: ['tools-call:broken-example'], matched: 1 },
})
assert.equal(withUnexpected.components.find((component) => component.id === 'baselineIntegrity')?.scorePct, 75)
assert.equal(withUnexpected.score, 97.2)
assert.ok(withUnexpected.gaps.some((gap) => gap.category === 'regression' && gap.checkId === 'tools-call:broken-example'))
const withStale = scoreConformanceSummary({
  ...summary,
  baseline: { ...summary.baseline, stale: ['prompts-get:stale-example'] },
})
assert.equal(withStale.components.find((component) => component.id === 'baselineIntegrity')?.scorePct, 85)
assert.equal(withStale.score, 98.2)

// ---- 5. Missing revisions are not measured, not a fake A ----
const missingRevision = { ...summary, server: { ...summary.server } }
delete missingRevision.server['2025-11-25']
const missingResult = scoreConformanceSummary(missingRevision)
assert.ok(missingResult.notMeasured.includes('server:2025-11-25'))
assert.equal(missingResult.components.find((component) => component.id === 'server2025')?.measured, false)
assert.notEqual(missingResult.grade, 'A')
assert.ok(missingResult.gaps.some((gap) => gap.category === 'not-measured' && gap.revision === '2025-11-25'))

// ---- 6. No new CI job / workflow change is needed for this score ----
const workflows = ['ci.yml', 'site-version.yml']
for (const workflow of workflows) {
  const text = readFileSync(join(repoRoot, '.github', 'workflows', workflow), 'utf8')
  assert.equal(/conformance-score|mcp-conformance-score/.test(text), false, `${workflow} stays unchanged (D15 open)`)
}

console.log('R582 conformance score tests: PASS')
