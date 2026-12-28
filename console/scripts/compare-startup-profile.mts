#!/usr/bin/env tsx
/**
 * R558: compare the current cold-start phase profile with the previous CI run.
 *
 * Inputs are reports written by `bench-server.mts --startup-profile --report`:
 * `{ runs, node, totalMedianMs, processCpuMedianMs, phasesMedianMs }`.
 * `--previous <file>` compares two local files; `--github` reads
 * GITHUB_TOKEN/GITHUB_REPOSITORY/GITHUB_RUN_ID and downloads the newest
 * `startup-profile-<runId>` artifact from another main-branch run.
 *
 * Warning thresholds apply to modules/init/routes/total median deltas;
 * a warning prints a GitHub warning annotation but exits 0 so the gate
 * result stays separate from the trend signal.
 *
 * Run from console/:
 *   tsx scripts/compare-startup-profile.mts --current /tmp/now.json --previous /tmp/prev.json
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

interface CompareResult {
  schemaVersion: 1
  generatedAt: string
  status: 'ok' | 'warn' | 'no-previous'
  currentRun: string | null
  previousRun: string | null
  thresholdsMs: { modules: number; init: number; routes: number; total: number }
  current: { totalMs: number; modulesMs: number; initMs: number; routesMs: number; runs: number; node: string | null }
  previous: { totalMs: number; modulesMs: number; initMs: number; routesMs: number; runs: number | null; node: string | null } | null
  deltasMs: { total: number | null; modules: number | null; init: number | null; routes: number | null }
  warnings: string[]
}

function argValue(name: string): string | null {
  const prefix = `--${name}=`
  const hit = process.argv.find((arg) => arg.startsWith(prefix))
  if (hit) return hit.slice(prefix.length)
  const index = process.argv.indexOf(`--${name}`)
  return index >= 0 && process.argv[index + 1] !== undefined ? process.argv[index + 1]! : null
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
function summarize(report: ProfileReport): CompareResult['current'] {
  const phases = report.phasesMedianMs ?? {}
  return {
    totalMs: numberFrom(report.totalMedianMs),
    modulesMs: numberFrom(phases.modules),
    initMs: numberFrom(phases.init),
    routesMs: numberFrom(phases.routes),
    runs: numberFrom(report.runs),
    node: typeof report.node === 'string' ? report.node : null,
  }
}

async function fetchPreviousFromGitHub(): Promise<{ path: string; run: string } | null> {
  const token = process.env.GITHUB_TOKEN
  const repo = process.env.GITHUB_REPOSITORY
  const currentRun = process.env.GITHUB_RUN_ID
  if (!token || !repo) return null
  const headers: Record<string, string> = {
    Authorization: `Bearer ${token}`,
    Accept: 'application/vnd.github+json',
    'X-GitHub-Api-Version': '2022-11-28',
  }
  const listRes = await fetch(`https://api.github.com/repos/${repo}/actions/artifacts?per_page=100`, { headers })
  if (!listRes.ok) throw new Error(`artifact list failed: HTTP ${listRes.status}`)
  const list = (await listRes.json()) as {
    artifacts?: Array<{ name?: string; expired?: boolean; created_at?: string; archive_download_url?: string; workflow_run?: { id?: number; head_branch?: string } }>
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
  const previous = candidates[0]
  if (!previous?.archive_download_url) return null
  const runLabel = String(previous.workflow_run?.id ?? previous.name!.slice('startup-profile-'.length))
  const zipPath = join(tmpdir(), `startup-profile-previous-${process.pid}.zip`)
  const download = await fetch(previous.archive_download_url, { headers, redirect: 'follow' })
  if (!download.ok) throw new Error(`artifact download failed: HTTP ${download.status}`)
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
  const extracted = join(tmpdir(), `startup-profile-previous-${process.pid}.json`)
  writeFileSync(extracted, content)
  return { path: extracted, run: runLabel }
}

const currentPath = argValue('current')
if (!currentPath) {
  process.stderr.write('USAGE tsx scripts/compare-startup-profile.mts --current <profile.json> [--previous <profile.json> | --github] [--out <compare.json>] [--summary <step-summary.md>] [--warn-modules-ms=80] [--warn-init-ms=25] [--warn-routes-ms=25] [--warn-total-ms=120]\n')
  process.exit(2)
}
const thresholds = {
  modules: Number.parseInt(argValue('warn-modules-ms') ?? '80', 10) || 80,
  init: Number.parseInt(argValue('warn-init-ms') ?? '25', 10) || 25,
  routes: Number.parseInt(argValue('warn-routes-ms') ?? '25', 10) || 25,
  total: Number.parseInt(argValue('warn-total-ms') ?? '120', 10) || 120,
}
const currentReport = readProfile(currentPath)
const current = summarize(currentReport)
let previousPath = argValue('previous')
let previousRun: string | null = previousPath ? 'local' : null
if (!previousPath && hasFlag('github')) {
  const fetched = await fetchPreviousFromGitHub().catch((error) => {
    process.stderr.write(`previous profile unavailable: ${error instanceof Error ? error.message : String(error)}\n`)
    return null
  })
  if (fetched) {
    previousPath = fetched.path
    previousRun = fetched.run
  }
}
const previousReport = previousPath ? readProfile(previousPath) : null
const previous = previousReport ? summarize(previousReport) : null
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
  thresholdsMs: thresholds,
  current,
  previous,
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
      ? `Previous run: \`${previousRun}\` (Node ${previous.node ?? 'unknown'}, ${previous.runs} runs); current: \`${result.currentRun ?? 'local'}\` (Node ${current.node ?? 'unknown'}, ${current.runs} runs).`
      : 'No previous profile artifact found; this run becomes the baseline.',
    '',
    '| Phase | Previous ms | Current ms | Delta ms | Warn over ms |',
    '| --- | ---: | ---: | ---: | ---: |',
    `| total | ${previous?.totalMs ?? '-'} | ${current.totalMs} | ${deltasMs.total ?? '-'} | ${thresholds.total} |`,
    `| modules | ${previous?.modulesMs ?? '-'} | ${current.modulesMs} | ${deltasMs.modules ?? '-'} | ${thresholds.modules} |`,
    `| init | ${previous?.initMs ?? '-'} | ${current.initMs} | ${deltasMs.init ?? '-'} | ${thresholds.init} |`,
    `| routes | ${previous?.routesMs ?? '-'} | ${current.routesMs} | ${deltasMs.routes ?? '-'} | ${thresholds.routes} |`,
    '',
    warnings.length > 0 ? `Warnings: ${warnings.join('; ')}` : `Status: ${result.status}`,
    '',
  ]
  appendFileSync(summaryPath, `${lines.join('\n')}\n`)
}
const line = `STARTUP_PROFILE_COMPARE status=${result.status} previousRun=${previousRun ?? 'none'} currentRun=${result.currentRun ?? 'local'} totalDeltaMs=${deltasMs.total ?? 'n/a'} modulesDeltaMs=${deltasMs.modules ?? 'n/a'} initDeltaMs=${deltasMs.init ?? 'n/a'} routesDeltaMs=${deltasMs.routes ?? 'n/a'} warnings=${warnings.length > 0 ? JSON.stringify(warnings) : 'none'}`
console.log(line)
if (warnings.length > 0) console.log(`::warning title=Startup profile regression::${warnings.join('; ')}`)
