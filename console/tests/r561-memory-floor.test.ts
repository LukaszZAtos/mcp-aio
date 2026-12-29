/**
 * R561 memory gate stability: GC/start ratio keeps the 20% limit and uses the
 * 120 MB baseline floor with a clear gate log line (baseline and raw ratio).
 *
 * Run from console/:
 *   npx tsx tests/r561-memory-floor.test.ts
 */
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'

const source = await readFile(join(process.cwd(), 'scripts', 'memory-load.mts'), 'utf8')
assert.ok(source.includes('const GC_BASELINE_FLOOR_MB = 120'))
assert.ok(source.includes('baselineMb: round(baselineMb)'))
assert.ok(source.includes("ok: rssAfterGcMb <= baselineMb * 1.2"), 'numeric 20% limit kept')
assert.ok(source.includes('baseline=max(start,floor)'), 'gate log names the baseline')
assert.ok(source.includes('MEMORY_TREND metric=rssAfterGcVsStartPct'), 'gate log includes memory indicator trend')
assert.ok(source.includes('MEMORY_TREND_DECISION accepted='), 'gate summary marks whether the memory trend is accepted')
assert.ok(source.includes('rawVsStart='), 'gate log reports the raw ratio next to the floored one')
const reportSource = await readFile(join(process.cwd(), 'scripts', 'memory-report.mts'), 'utf8')
assert.ok(reportSource.includes('baselineMb?: number'))
assert.ok(reportSource.includes('rawActual?: number'))

const tsx = process.platform === 'win32' ? 'tsx.cmd' : 'tsx'
const run = spawnSync(
  join(process.cwd(), 'node_modules', '.bin', tsx),
  ['scripts/memory-load.mts', '--calls=100', '--sessions=10', '--step=50', '--no-write', '--samples=1'],
  { cwd: process.cwd(), encoding: 'utf8', timeout: 180_000 },
)
assert.equal(run.status, 0, `memory-load samples=1 failed:\n${run.stdout}\n${run.stderr}`)
assert.match(
  run.stdout,
  /PASS memory rssAfterGcVsStartPct=-?[0-9.]+ \(limit 20, baseline=max\(start,floor\)=[0-9.]+MB, rawVsStart=[0-9.]+%\)/,
  'gate log shows the 20% limit, 120 MB baseline floor and raw ratio',
)
assert.match(
  run.stdout,
  /MEMORY_TREND metric=rssAfterGcVsStartPct samples=1 first=-?[0-9.]+ last=-?[0-9.]+ direction=(up|down|flat) values=-?[0-9.,]+ rawValues=-?[0-9.,]+ rawDirection=(up|down|flat) baselineFloorMb=120/,
  'gate log shows the per-sample memory indicator trend',
)
assert.match(
  run.stdout,
  /MEMORY_TREND_DECISION accepted=true status=PASS metric=rssAfterGcVsStartPct flooredPct=-?[0-9.]+ rawPct=-?[0-9.]+ flooredDirection=(up|down|flat) rawDirection=(up|down|flat) limit=20 baselineFloorMb=120 reason=floored-check-pass/,
  'gate summary marks the memory trend as accepted',
)
assert.match(
  run.stdout,
  /MEMORY_TREND_SUMMARY accepted=true status=PASS flooredPct=-?[0-9.]+ rawPct=-?[0-9.]+ limit=20 floorMb=120 direction=(up|down|flat) rawDirection=(up|down|flat)/,
  'gate summary has a compact memory trend decision line',
)
const workflow = await readFile(join(process.cwd(), '..', '.github', 'workflows', 'startup-memory-gate.yml'), 'utf8')
assert.ok(workflow.includes('scripts/memory-load.mts --calls=300 --sessions=50 --step=50 --no-write --json'), 'startup gate runs memory trend measurement')
assert.ok(workflow.includes('tee -a "$RUNNER_TEMP/startup-gate.log"'), 'memory trend output goes to the gate log')
assert.ok(workflow.includes("MEMORY_TREND"), 'gate summary grep includes MEMORY_TREND lines')
assert.ok(workflow.includes('MEMORY_TREND_DECISION') || workflow.includes('MEMORY_TREND|'), 'gate summary captures the memory trend decision line')
assert.ok(source.includes('MEMORY_TREND_SUMMARY accepted='), 'memory-load emits the compact gate summary line')
console.log('PASS R561 memory floor: 120 MB GC baseline floor, unchanged limits and clear gate log verified')
