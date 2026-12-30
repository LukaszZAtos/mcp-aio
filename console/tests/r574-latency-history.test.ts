/**
 * R574: persistent latency spike/retry history is trimmed and reports the last
 * 10 runs with spike/retry counts; the gate still raises no limits.
 * Run from console/: npx tsx tests/r574-latency-history.test.ts
 */
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import {
  appendLatencyHistory,
  LATENCY_HISTORY_MAX_ENTRIES,
  LATENCY_HISTORY_REPORT_RUNS,
  latencyHistoryReport,
  parseLatencyHistory,
  type LatencyHistoryEntry,
} from '../scripts/tool-group-latency-history.mts'

const entry = (index: number): LatencyHistoryEntry => ({
  run: `run-${index}`,
  generatedAt: `2026-12-29T00:${String(index % 60).padStart(2, '0')}:00Z`,
  environmentP95Ms: 50 + index,
  verdict: 'PASS',
  failedChecks: 0,
  spikes: index % 3,
  retries: index % 2,
})

let history = parseLatencyHistory(null)
assert.equal(history.maxEntries, LATENCY_HISTORY_MAX_ENTRIES)
assert.deepEqual(history.runs, [])
for (let i = 0; i < 60; i += 1) history = appendLatencyHistory(history, entry(i))
assert.equal(history.runs.length, LATENCY_HISTORY_MAX_ENTRIES, 'history is trimmed to max entries')
assert.equal(history.runs[0]?.run, 'run-10', 'oldest entries are dropped first')
assert.equal(history.runs[history.runs.length - 1]?.run, 'run-59')

const report = latencyHistoryReport(history)
assert.equal(report.runs.length, LATENCY_HISTORY_REPORT_RUNS, 'report shows the last 10 runs')
assert.equal(report.runs[0]?.run, 'run-50')
assert.equal(report.runs[report.runs.length - 1]?.run, 'run-59')
const expectedSpikes = report.runs.reduce((sum, row) => sum + row.spikes, 0)
const expectedRetries = report.runs.reduce((sum, row) => sum + row.retries, 0)
assert.equal(report.totalSpikes, expectedSpikes)
assert.equal(report.totalRetries, expectedRetries)
assert.ok(report.summaryLine.includes('runs=10') && report.summaryLine.includes(`stored=${LATENCY_HISTORY_MAX_ENTRIES}`), report.summaryLine)
assert.ok(report.summaryLine.includes(`windowSpikes=${expectedSpikes}`) && report.summaryLine.includes(`windowRetries=${expectedRetries}`), report.summaryLine)
assert.equal(report.lines.length, 10)
assert.ok(report.lines.every((line) => line.includes('spikes=') && line.includes('retries=')), 'each history line has spike/retry counts')

// Repo history file is parsed, trimmed and seeded with the R573 gate runs.
const repoHistory = parseLatencyHistory(JSON.parse(readFileSync(join(import.meta.dirname, '..', 'scripts', 'tool-group-latency-history.json'), 'utf8')))
assert.ok(repoHistory.runs.length >= 3, 'repo history file has seeded runs')
assert.ok(repoHistory.runs.length <= LATENCY_HISTORY_MAX_ENTRIES, 'repo history file is trimmed')
assert.ok(repoHistory.runs.some((row) => row.run === '52617985549' && row.spikes === 6 && row.retries === 6), 'R573 gate run is in history')
assert.ok(repoHistory.runs.every((row) => typeof row.spikes === 'number' && typeof row.retries === 'number'))

const script = readFileSync(join(import.meta.dirname, '..', 'scripts', 'tool-group-latency.mts'), 'utf8')
assert.ok(script.includes('tool-group-latency-history.json') && script.includes('appendLatencyHistory'), 'latency script persists history to the repo file')
assert.ok(script.includes('spikeCount') && script.includes('retryCount'), 'latency script counts spikes and retries')
assert.ok(script.includes('latencyHistoryReport'), 'latency script prints the last-10 report')
const workflow = readFileSync(join(import.meta.dirname, '..', '..', '.github', 'workflows', 'startup-memory-gate.yml'), 'utf8')
assert.ok(!/environmentP95Ms\s*=\s*\d+/.test(workflow), 'gate does not hard-code a raised environment limit')
console.log('PASS R574 latency history: trimmed to 50 entries, last-10 report with spike/retry counts, repo file seeded, no limit raising')
