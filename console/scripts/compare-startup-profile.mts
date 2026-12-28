#!/usr/bin/env tsx
/**
 * R558/R559: compare the current cold-start phase profile with a rolling window
 * of previous profiles (default last 5 CI runs).
 *
 * Inputs are reports written by `bench-server.mts --startup-profile --report`:
 * `{ runs, node, totalMedianMs, processCpuMedianMs, phasesMedianMs }`.
 * `--history <file>` (repeatable) or `--previous <file>` compares local files;
 * `--github` reads GITHUB_TOKEN/GITHUB_REPOSITORY/GITHUB_RUN_ID, lists the last
 * `--window-size` (default 5) main-branch `startup-profile-<runId>` artifacts
 * excluding the current run and downloads them.
 *
 * The rolling window reports median and sample standard deviation for total,
 * modules, init and routes; deltas compare the current profile with the window
 * median. Warning thresholds stay 80/25/25/120 ms and print a GitHub warning
 * annotation but exit 0 so the gate result stays separate from the trend.
 *
 * Run from console/:
 *   tsx scripts/compare-startup-profile.mts --current /tmp/now.json --previous /tmp/prev.json
 *   tsx scripts/compare-startup-profile.mts --current now.json --history a.json --history b.json
 *   tsx scripts/compare-startup-profile.mts --github --current "$RUNNER_TEMP/startup-profile.json" --out /tmp/compare.json
 */
import { execFileSync } from 'node:child_process'
import { readFileSync, writeFileSync, appendFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

interface ProfileReport {
  runs?: number
  node?: string
  totalMedianMs?: number
  processCpuMedianMs?: number
  phasesMedianMs?: Record<string, number>
}

interface ProfileSummary {
  totalMs: number
  modulesMs: number
  initMs: number
  routesMs: number
  runs: number | null
  node: string | null
}

interface WindowEntry extends ProfileSummary {
  run: string
}

interface RollingStats {
  size: number
  count: number
  runs: WindowEntry[]
  mediansMs: { total: number; modules: number; init: number; routes: number }
  stdevMs: { total: number; modules: number; init: number; routes: number }
  minMs: { total: number; modules: number; init: number; routes: number }
  maxMs: { total: number; modules: number; init: number; routes: number }
}

interface CompareResult {
  schemaVersion: 1
  generatedAt: string
  status: 'ok' | 'warn' | 'no-previous'
  currentRun: string | null
  previousRun: string | null
  windowCount: number
  thresholdsMs: { modules: number; init: number; routes: number; total: number }
  current: { totalMs: number; modulesMs: number; initMs: number; routesMs: number; runs: number | null; node: string | null }
  previous: {
    totalMs: number
    modulesMs: number
    initMs: number
    routesMs: number
    runs: number | null
    node: string | null
  } | null
  window: RollingStats | null
  deltasMs: { total: number | null; modules: number | null; init: number | null; routes: number | null }
  warnings: string[]
}

function argValues(name: string): string[] {
  const prefix = `--${name}=`
  const values: string[] = []
  for (let i = 0; i < process.argv.length; i += 1) {
    const arg = process.argv[i]!
    if (arg.startsWith(prefix)) values.push(arg.slice(prefix.length))
    else if (arg === `--${name}` && process.argv[i + 1] !== undefined) {
      values.push(process.argv[i + 1]!)
      i += 1
    }
  }
  return values
}
function argValue(name: string): string | null {
  return argValues(name)[0] ?? null
}
function hasFlag(name: string): boolean {
  return process.argv.includes(`--${name}`)
}
function readProfile(path: string): ProfileReport {
  const parsed = JSON.parse(readFileSync(path, 'utf8')) as ProfileReport
  if (!parsed || typeof parsed !== 'object' || !parsed.phasesMedianMs || typeof parsed.phasesMedianMs !== 'object') {
    throw new Error(`invalid profile report: ${path}`)
  }
  return parsed
}
function numberFrom(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : 0
}
function round1(value: number): number {
  return Math.round(value * 10) / 10
}
function median(values: number[]): number {
  if (values.length === 0) return 0
  const sorted = [...values].sort((a, b) => a - b)
  const mid = Math.floor(sorted.length / 2)
  return sorted.length % 2 === 1 ? sorted[mid]! : (sorted[mid - 1]! + sorted[mid]!) / 2
}
function sampleStdev(values: number[]): number {
  if (values.length < 2) return 0
  const mean = values.reduce((sum, value) => sum + value, 0) / values.length
  const variance = values.reduce((sum, value) => sum + (value - mean) ** 2, 0) / (values.length - 1)
  return Math.sqrt(variance)
}
function summarize(report: ProfileReport): ProfileSummary {
  const phases = report.phasesMedianMs ?? {}
  return {
    totalMs: numberFrom(report.totalMedianMs),
    modulesMs: numberFrom(phases.modules),
    initMs: numberFrom(phases.init),
    routesMs: numberFrom(phases.routes),
    runs: report.runs ?? null,
    node: typeof report.node === 'string' ? report.node : null,
  }
}

async function fetchProfileHistoryFromGitHub(limit: number): Promise<Array<{ path: string; run: string }>> {
  const token = process.env.GITHUB_TOKEN
  const repo = process.env.GITHUB_REPOSITORY
  const currentRun = process.env.GITHUB_RUN_ID
  if (!token || !repo) return []
  const headers: Record<string, string> = {
    Authorization: `Bearer ${token}`,
    Accept: 'application/vnd.github+json',
    'X-GitHub-Api-Version': '2022-11-28',
  }
  const listRes = await fetch(`https://api.github.com/repos/${repo}/actions/artifacts?per_page=100`, { headers })
  if (!listRes.ok) throw new Error(`artifact list failed: HTTP ${listRes.status}`)
  const list = (await listRes.json()) as {
    artifacts?: Array<{
      name?: string
      expired?: boolean
      created_at?: string
      archive_download_url?: string
      workflow_run?: { id?: number; head_branch?: string }
    }>
  }
  const candidates = (list.artifacts ?? [])
    .filter((artifact) => typeof artifact.name === 'string' && artifact.name.startsWith('startup-profile-'))
    .filter((artifact) => !artifact.expired)
    .filter((artifact) => artifact.workflow_run?.head_branch === 'main' || artifact.workflow_run?.head_branch === undefined)
    .filter((artifact) => {
      const runId = String(artifact.workflow_run?.id ?? artifact.name!.slice('startup-profile-'.length))
      return runId !== String(currentRun ?? '')
    })
    .sort((a, b) => String(b.created_at ?? '').localeCompare(String(a.created_at ?? '')))
    .slice(0, limit)
  const out: Array<{ path: string; run: string }> = []
  for (let index = 0; index < candidates.length; index += 1) {
    const artifact = candidates[index]!
    if (!artifact.archive_download_url) continue
    const runLabel = String(artifact.workflow_run?.id ?? artifact.name!.slice('startup-profile-'.length))
    try {
      const zipPath = join(tmpdir(), `startup-profile-previous-${process.pid}-${index}.zip`)
      const download = await fetch(artifact.archive_download_url, { headers, redirect: 'follow' })
      if (!download.ok) throw new Error(`HTTP ${download.status}`)
      writeFileSync(zipPath, Buffer.from(await download.arrayBuffer()))
      let content: string
      try {
        content = execFileSync('unzip', ['-p', zipPath, 'startup-profile.json'], { encoding: 'utf8' })
      } catch {
        const entries = execFileSync('unzip', ['-Z1', zipPath], { encoding: 'utf8' })
          .split(/\r?\n/)
          .map((line) => line.trim())
          .filter((line) => line.endsWith('.json'))
        if (entries.length === 0) throw new Error('previous profile artifact has no JSON file')
        content = execFileSync('unzip', ['-p', zipPath, entries[0]!], { encoding: 'utf8' })
      }
      const extracted = join(tmpdir(), `startup-profile-previous-${process.pid}-${index}.json`)
      writeFileSync(extracted, content)
      out.push({ path: extracted, run: runLabel })
    } catch (error) {
      process.stderr.write(
        `previous profile artifact ${runLabel} unavailable: ${error instanceof Error ? error.message : String(error)}\n`,
      )
    }
  }
  return out
}

const currentPath = argValue('current')
if (!currentPath) {
  process.stderr.write(
    'USAGE tsx scripts/compare-startup-profile.mts --current <profile.json> [--previous <profile.json> | --history <profile.json> ... | --github] [--window-size 5] [--out <compare.json>] [--summary <step-summary.md>] [--warn-modules-ms=80] [--warn-init-ms=25] [--warn-routes-ms=25] [--warn-total-ms=120]\n',
  )
  process.exit(2)
}
const thresholds = {
  modules: Number.parseInt(argValue('warn-modules-ms') ?? '80', 10) || 80,
  init: Number.parseInt(argValue('warn-init-ms') ?? '25', 10) || 25,
  routes: Number.parseInt(argValue('warn-routes-ms') ?? '25', 10) || 25,
  total: Number.parseInt(argValue('warn-total-ms') ?? '120', 10) || 120,
}
const windowSize = Math.max(1, Math.min(20, Number.parseInt(argValue('window-size') ?? '5', 10) || 5))
const currentReport = readProfile(currentPath)
const current = summarize(currentReport)
let history: Array<{ path: string; run: string }> = []
const localHistory = [...argValues('previous'), ...argValues('history')]
if (localHistory.length > 0) {
  history = localHistory.slice(0, windowSize).map((path) => ({ path, run: 'local' }))
} else if (hasFlag('github')) {
  history = await fetchProfileHistoryFromGitHub(windowSize).catch((error) => {
    process.stderr.write(`previous profiles unavailable: ${error instanceof Error ? error.message : String(error)}\n`)
    return []
  })
}
const historyEntries: WindowEntry[] = history.map((item) => ({
  run: item.run,
  ...summarize(readProfile(item.path)),
}))
const previousRun = historyEntries[0]?.run ?? null
let window: RollingStats | null = null
let previous: CompareResult['previous'] = null
if (historyEntries.length > 0) {
  const totals = historyEntries.map((entry) => entry.totalMs)
  const modules = historyEntries.map((entry) => entry.modulesMs)
  const init = historyEntries.map((entry) => entry.initMs)
  const routes = historyEntries.map((entry) => entry.routesMs)
  window = {
    size: windowSize,
    count: historyEntries.length,
    runs: historyEntries,
    mediansMs: {
      total: round1(median(totals)),
      modules: round1(median(modules)),
      init: round1(median(init)),
      routes: round1(median(routes)),
    },
    stdevMs: {
      total: round1(sampleStdev(totals)),
      modules: round1(sampleStdev(modules)),
      init: round1(sampleStdev(init)),
      routes: round1(sampleStdev(routes)),
    },
    minMs: { total: Math.min(...totals), modules: Math.min(...modules), init: Math.min(...init), routes: Math.min(...routes) },
    maxMs: { total: Math.max(...totals), modules: Math.max(...modules), init: Math.max(...init), routes: Math.max(...routes) },
  }
  previous = {
    totalMs: window.mediansMs.total,
    modulesMs: window.mediansMs.modules,
    initMs: window.mediansMs.init,
    routesMs: window.mediansMs.routes,
    runs: historyEntries[0]?.runs ?? null,
    node: historyEntries[0]?.node ?? null,
  }
}
const deltasMs = previous
  ? {
      total: round1(current.totalMs - previous.totalMs),
      modules: round1(current.modulesMs - previous.modulesMs),
      init: round1(current.initMs - previous.initMs),
      routes: round1(current.routesMs - previous.routesMs),
    }
  : { total: null, modules: null, init: null, routes: null }
const warnings: string[] = []
if (previous) {
  if ((deltasMs.modules ?? 0) > thresholds.modules) warnings.push(`modules delta ${deltasMs.modules} ms > ${thresholds.modules} ms`)
  if ((deltasMs.init ?? 0) > thresholds.init) warnings.push(`init delta ${deltasMs.init} ms > ${thresholds.init} ms`)
  if ((deltasMs.routes ?? 0) > thresholds.routes) warnings.push(`routes delta ${deltasMs.routes} ms > ${thresholds.routes} ms`)
  if ((deltasMs.total ?? 0) > thresholds.total) warnings.push(`total delta ${deltasMs.total} ms > ${thresholds.total} ms`)
}
const result: CompareResult = {
  schemaVersion: 1,
  generatedAt: new Date().toISOString(),
  status: previous ? (warnings.length > 0 ? 'warn' : 'ok') : 'no-previous',
  currentRun: process.env.GITHUB_RUN_ID ?? null,
  previousRun,
  windowCount: historyEntries.length,
  thresholdsMs: thresholds,
  current,
  previous,
  window,
  deltasMs,
  warnings,
}
const outPath = argValue('out')
if (outPath) writeFileSync(outPath, `${JSON.stringify(result, null, 2)}\n`)
const summaryPath = argValue('summary')
if (summaryPath) {
  const lines = [
    '### Startup profile comparison',
    '',
    previous
      ? `Previous window: ${historyEntries.length} profila (${previousRun ?? 'local'}, newest; configured window ${windowSize}); current: \`${result.currentRun ?? 'local'}\` (Node ${current.node ?? 'unknown'}, ${current.runs} runs).`
      : 'No previous profile artifact found; this run becomes the baseline.',
    '',
    '| Phase | Window median ms | Stdev ms | Current ms | Delta ms | Warn over ms |',
    '| --- | ---: | ---: | ---: | ---: | ---: |',
    `| total | ${previous?.totalMs ?? '-'} | ${window?.stdevMs.total ?? '-'} | ${current.totalMs} | ${deltasMs.total ?? '-'} | ${thresholds.total} |`,
    `| modules | ${previous?.modulesMs ?? '-'} | ${window?.stdevMs.modules ?? '-'} | ${current.modulesMs} | ${deltasMs.modules ?? '-'} | ${thresholds.modules} |`,
    `| init | ${previous?.initMs ?? '-'} | ${window?.stdevMs.init ?? '-'} | ${current.initMs} | ${deltasMs.init ?? '-'} | ${thresholds.init} |`,
    `| routes | ${previous?.routesMs ?? '-'} | ${window?.stdevMs.routes ?? '-'} | ${current.routesMs} | ${deltasMs.routes ?? '-'} | ${thresholds.routes} |`,
    '',
    warnings.length > 0 ? `Warnings: ${warnings.join('; ')}` : `Status: ${result.status}`,
    '',
  ]
  if (window) {
    lines.push(
      `Window medians (${window.count} profiles): total ${window.mediansMs.total} ms, modules ${window.mediansMs.modules} ms, init ${window.mediansMs.init} ms, routes ${window.mediansMs.routes} ms.`,
      `Window stdev: total ${window.stdevMs.total} ms, modules ${window.stdevMs.modules} ms, init ${window.stdevMs.init} ms, routes ${window.stdevMs.routes} ms.`,
      '',
    )
  }
  appendFileSync(summaryPath, `${lines.join('\n')}\n`)
}
const line = `STARTUP_PROFILE_COMPARE status=${result.status} previousRun=${previousRun ?? 'none'} currentRun=${result.currentRun ?? 'local'} windowCount=${historyEntries.length} totalDeltaMs=${deltasMs.total ?? 'n/a'} modulesDeltaMs=${deltasMs.modules ?? 'n/a'} initDeltaMs=${deltasMs.init ?? 'n/a'} routesDeltaMs=${deltasMs.routes ?? 'n/a'} windowModulesMedianMs=${window?.mediansMs.modules ?? 'n/a'} windowModulesStdevMs=${window?.stdevMs.modules ?? 'n/a'} warnings=${warnings.length > 0 ? JSON.stringify(warnings) : 'none'}`
console.log(line)
if (warnings.length > 0) console.log(`::warning title=Startup profile regression::${warnings.join('; ')}`)
