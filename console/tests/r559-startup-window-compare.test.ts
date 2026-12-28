/**
 * R559 rolling window startup profile comparison: median and stdev of last N profiles,
 * unchanged warning thresholds, JSON + workflow summary.
 *
 * Run from console/:
 *   npx tsx tests/r559-startup-window-compare.test.ts
 */
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

type Json = Record<string, any>
const consoleRoot = join(dirname(fileURLToPath(import.meta.url)), '..')
const repoRoot = join(consoleRoot, '..')
const tsx = process.platform === 'win32' ? 'tsx.cmd' : 'tsx'
const tsxBin = join(consoleRoot, 'node_modules', '.bin', tsx)

function runCompare(args: string[]): { status: number | null; stdout: string; stderr: string } {
  const result = spawnSync(tsxBin, ['scripts/compare-startup-profile.mts', ...args], {
    cwd: consoleRoot,
    env: { ...process.env },
    encoding: 'utf8',
  })
  return { status: result.status, stdout: result.stdout ?? '', stderr: result.stderr ?? '' }
}
function profile(total: number, modules: number, init: number, routes: number): Json {
  return {
    schemaVersion: 1,
    runs: 3,
    node: 'v22.24.0',
    totalMedianMs: total,
    processCpuMedianMs: 700,
    phasesMedianMs: { modules, init, routes, listen: 8 },
  }
}

const work = await mkdtemp(join(tmpdir(), 'r559-window-'))
try {
  const a = join(work, 'a.json')
  const b = join(work, 'b.json')
  const c = join(work, 'c.json')
  const current = join(work, 'current.json')
  const outPath = join(work, 'compare.json')
  const summaryPath = join(work, 'summary.md')
  await writeFile(a, JSON.stringify(profile(700, 590, 37, 27)))
  await writeFile(b, JSON.stringify(profile(660, 550, 30, 25)))
  await writeFile(c, JSON.stringify(profile(640, 540, 28, 24)))
  await writeFile(current, JSON.stringify(profile(630, 530, 26, 24)))

  // 1. Window of three: median + sample stdev, deltas against the window median.
  const ok = runCompare([
    '--current', current, '--history', a, '--history', b, '--history', c,
    '--window-size', '5', '--out', outPath, '--summary', summaryPath,
  ])
  assert.equal(ok.status, 0, `${ok.stdout} ${ok.stderr}`)
  assert.match(ok.stdout, /^STARTUP_PROFILE_COMPARE status=ok /)
  assert.match(ok.stdout, /windowCount=3/)
  assert.match(ok.stdout, /totalDeltaMs=-30/)
  assert.match(ok.stdout, /modulesDeltaMs=-20/)
  assert.match(ok.stdout, /initDeltaMs=-4/)
  assert.match(ok.stdout, /routesDeltaMs=-1/)
  assert.match(ok.stdout, /windowModulesMedianMs=550/)
  assert.match(ok.stdout, /windowModulesStdevMs=26\.5/)
  assert.match(ok.stdout, /warnings=none/)
  const result = JSON.parse(await readFile(outPath, 'utf8')) as Json
  assert.equal(result.status, 'ok')
  assert.equal(result.windowCount, 3)
  assert.equal(result.window.size, 5)
  assert.equal(result.window.count, 3)
  assert.deepEqual(result.window.mediansMs, { total: 660, modules: 550, init: 30, routes: 25 })
  assert.deepEqual(result.window.stdevMs, { total: 30.6, modules: 26.5, init: 4.7, routes: 1.5 })
  assert.deepEqual(result.window.minMs, { total: 640, modules: 540, init: 28, routes: 24 })
  assert.deepEqual(result.window.maxMs, { total: 700, modules: 590, init: 37, routes: 27 })
  assert.equal(result.window.runs.length, 3)
  assert.equal(result.previous.modulesMs, 550)
  assert.deepEqual(result.deltasMs, { total: -30, modules: -20, init: -4, routes: -1 })
  const summary = await readFile(summaryPath, 'utf8')
  assert.match(summary, /Previous window: 3 profila/)
  assert.match(summary, /\| modules \| 550 \| 26\.5 \| 530 \| -20 \| 80 \|/)
  assert.match(summary, /Window medians \(3 profiles\): total 660 ms, modules 550 ms, init 30 ms, routes 25 ms\./)
  assert.match(summary, /Window stdev: total 30\.6 ms, modules 26\.5 ms, init 4\.7 ms, routes 1\.5 ms\./)

  // 2. Window size caps how many history profiles are used.
  const capped = runCompare([
    '--current', current, '--history', a, '--history', b, '--history', c,
    '--window-size', '2', '--out', outPath,
  ])
  assert.equal(capped.status, 0, `${capped.stdout} ${capped.stderr}`)
  assert.match(capped.stdout, /windowCount=2/)
  const cappedJson = JSON.parse(await readFile(outPath, 'utf8')) as Json
  assert.equal(cappedJson.window.count, 2)
  assert.deepEqual(cappedJson.window.mediansMs, { total: 680, modules: 570, init: 33.5, routes: 26 })
  assert.equal(cappedJson.window.stdevMs.total, 28.3)
  assert.equal(cappedJson.window.stdevMs.modules, 28.3)

  // 3. Warning thresholds stay 80/25/25/120 ms against the rolling median.
  const slower = join(work, 'slower.json')
  await writeFile(slower, JSON.stringify(profile(900, 700, 70, 60)))
  const warn = runCompare([
    '--current', slower, '--history', a, '--history', b, '--history', c,
    '--out', outPath, '--summary', summaryPath,
  ])
  assert.equal(warn.status, 0, 'warnings do not fail the gate step')
  assert.match(warn.stdout, /^STARTUP_PROFILE_COMPARE status=warn /)
  assert.match(warn.stdout, /modulesDeltaMs=150/)
  assert.match(warn.stdout, /::warning title=Startup profile regression::/)
  const warnJson = JSON.parse(await readFile(outPath, 'utf8')) as Json
  assert.equal(warnJson.status, 'warn')
  assert.ok(warnJson.warnings.some((line: string) => line.includes('modules delta 150 ms > 80 ms')))
  assert.ok(warnJson.warnings.some((line: string) => line.includes('init delta 40 ms > 25 ms')))
  assert.ok(warnJson.warnings.some((line: string) => line.includes('routes delta 35 ms > 25 ms')))
  assert.ok(warnJson.warnings.some((line: string) => line.includes('total delta 240 ms > 120 ms')))
  assert.match(await readFile(summaryPath, 'utf8'), /Warnings:/)

  // 4. --previous stays a one-profile window (backward compatible).
  const previous = runCompare(['--current', current, '--previous', a, '--out', outPath])
  assert.equal(previous.status, 0, previous.stdout)
  assert.match(previous.stdout, /windowCount=1/)
  const previousJson = JSON.parse(await readFile(outPath, 'utf8')) as Json
  assert.equal(previousJson.window.count, 1)
  assert.equal(previousJson.window.stdevMs.modules, 0)
  assert.equal(previousJson.deltasMs.modules, -60)

  // 5. Workflow uses the rolling window and uploads both profile and comparison JSON.
  const workflow = await readFile(join(repoRoot, '.github/workflows/startup-memory-gate.yml'), 'utf8')
  assert.match(workflow, /--window-size=5/)
  assert.match(workflow, /startup-profile-compare\.json/)
  assert.match(workflow, /--summary "\$GITHUB_STEP_SUMMARY"/)

  console.log('PASS R559 startup window compare: rolling median/stdev, window size, unchanged thresholds, JSON/summary and workflow wiring verified')
} finally {
  await rm(work, { recursive: true, force: true })
}
