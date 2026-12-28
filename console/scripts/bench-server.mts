#!/usr/bin/env tsx
/**
 * Server speed and memory benchmark (R9).
 *
 * It starts the real console server as a child process with a temporary home
 * and a fresh port, waits until `/mcp` answers `initialize`, then measures:
 *
 * - cold start: spawn -> first successful `initialize` response (median of N runs),
 * - RAM: process RSS after ready and after 100 simple tool calls,
 * - `tools/list` latency for all 7 client profiles,
 * - p50/p95/p99 for a simple `memory_list` call at 1, 10 and 50 concurrent clients:
 *   fixed 300 calls per trial, 600 excluded warm-up calls per level and 45 trials
 *   at 50 clients split across 3 short-lived fresh latency processes (R417b), with
 *   the median of all trials reported. The p95 threshold and the 5% regression
 *   limit apply to that median, never one trial.
 *
 * Results go to `docs/proof-agent-ux/startup.json` and `startup.md`; when
 * `startup-baseline.json` exists the table shows before/after. Thresholds live
 * in `scripts/bench-server-config.json` and fail the run when missed.
 *
 * R289: each gate also writes one small machine-readable timing report (R289 /
 * T77) under `docs/proof-agent-ux/`: `timing-startup-gate.json` for
 * `--startup-gate` and `timing-server-bench.json` for the server benchmark. Each
 * metric lists its samples, min/median/max, spread (max - min), sample standard
 * deviation, limit and the run id. `--report=<path>` overrides the path and
 * `--startup-gate --no-write` still writes the timing report (only the full
 * startup.md/startup.json rewrite is skipped). No threshold changed.
 *
 * Run from `console/`:
 *   npx tsx scripts/bench-server.mts
 *   npx tsx scripts/bench-server.mts --write-baseline
 *   npx tsx scripts/bench-server.mts --runs=1 --calls=20 --no-write
 *   npx tsx scripts/bench-server.mts --startup-gate --no-write
 *   npx tsx scripts/bench-server.mts --startup-gate --no-write --report=/tmp/startup-gate.json
 */
import { spawn } from 'node:child_process'
import { execFileSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { appendFile, mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import { createServer as createNetServer } from 'node:net'
import { cpus, platform, release, totalmem } from 'node:os'
import { dirname, isAbsolute, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

import { renderMemorySection, type MemoryLoadReport } from './memory-report.mts'

import { compareRegression } from './lib/bench-regression.mts'

const consoleRoot = join(dirname(fileURLToPath(import.meta.url)), '..')
const proofDir = join(consoleRoot, 'docs/proof-agent-ux')
const configPath = join(consoleRoot, 'scripts/bench-server-config.json')
const startupGateConfigPath = join(consoleRoot, 'scripts/startup-gate-config.json')
const baselinePath = join(proofDir, 'startup-baseline.json')
const outputJsonPath = join(proofDir, 'startup.json')
const outputMdPath = join(proofDir, 'startup.md')
const memoryLoadJsonPath = join(proofDir, 'memory-load.json')
// R289 / T77: one timing report per gate, written under the existing proof
// directory that CI already uploads as artifacts.
const timingStartupGateReportPath = join(proofDir, 'timing-startup-gate.json')
const timingServerBenchReportPath = join(proofDir, 'timing-server-bench.json')

const PROFILE_IDS = ['gateway', 'minimal', 'coding', 'orchestrator', 'research', 'ops', 'full'] as const
const BENCH_TOOL = 'memory_list'
const BENCH_ARGS = {}
const CONCURRENCY_LEVELS = [1, 10, 50] as const
const LEGACY_PROTOCOL = '2025-11-25'
const TOKEN = 'bench-server-token'
// R12: same V8 memory limits as npm start and the Docker image.
const SERVER_NODE_FLAGS = ['--enable-source-maps', '--max-old-space-size=192', '--max-semi-space-size=4']
// R215: the startup/memory gate takes five fresh processes and reports the
// spread plus RSS after a forced GC. Thresholds in startup-gate-config.json do
// not change and the gate still checks the same metric values without a retry.
const STARTUP_GATE_DEFAULT_RUNS = 31
const COLD_START_WARMUP_RUNS = 1
const RSS100_WARMUP_CALLS = 20
const GC_PRELOAD_PATH = join(dirname(fileURLToPath(import.meta.url)), 'startup-gate-gc-preload.cjs')

interface BenchConfig {
  coldStartRuns: number
  memorySamples: number
  callsPerLevel: number
  trialsPerLevel: number
  latencyProcesses: number
  warmupCalls: number
  toolsListRuns: number
  gcBeforeTrials: boolean
  thresholds: {
    coldStartMs: number
    rssAfterStartMb: number
    rssAfter100CallsMb: number
    callP95Ms: number
    maxP95RegressionPct: number
  }
}

interface StartupGateConfig {
  measuredOn: string
  source: string
  thresholds: {
    coldStartMs: number
    rssAfterStartMb: number
    rssAfter100CallsMb: number
  }
  warnWithinPct: number
}

interface StartupGateCheck {
  metric: string
  actual: number
  limit: number
  ok: boolean
  warning: boolean
}

interface Stats {
  minMs: number
  medianMs: number
  maxMs: number
  p50Ms: number
  p95Ms: number
  p99Ms: number
  meanMs: number
  samples: number
}

interface LatencyReport {
  concurrency: number
  calls: number
  trials: number
  warmupCalls: number
  trialP95Ms: number[]
  p50Ms: number
  p95Ms: number
  p99Ms: number
  meanMs: number
  maxMs: number
}

interface ToolsListReport {
  profile: string
  tools: number
  bytes: number
  ms: number
}

interface MetricSpread {
  samples: number
  values: number[]
  min: number
  median: number
  p95: number
  max: number
  stdev: number
}

interface StartupGateDiagnostics {
  generatedAt: string
  node: string
  platform: string
  release: string
  arch: string
  cpus: number
  samples: number
  metrics: {
    coldStartMs: MetricSpread
    rssAfterStartMb: MetricSpread
    rssAfterStartGcMb: MetricSpread
    rssAfterFirstToolCallMb: MetricSpread
  }
  rssAfter100CallsMb: MetricSpread
}

interface TimingMetricReport {
  metric: string
  unit: string
  samplesUnit?: string
  value: number
  limit: number | null
  ok: boolean | null
  warning?: boolean
  aggregate: string
  samples: number[]
  sampleCount: number
  min: number
  median: number
  p95: number
  max: number
  spread: number
  stdev: number
  note?: string
  baselineP95Ms?: number
}

interface TimingGateReport {
  schemaVersion: number
  gate: 'startup-memory-gate' | 'server-bench'
  generatedAt: string
  runId: string
  runAttempt: number | null
  job: string | null
  workflow: string | null
  commit: string | null
  node: string
  machine: {
    platform: string
    release: string
    arch: string
    cpus: number
    totalMemMb: number
  }
  samplePolicy: string
  thresholdsSource: string
  metrics: TimingMetricReport[]
}

interface BenchRun {
  generatedAt: string
  environment: {
    node: string
    platform: string
    release: string
    arch: string
    cpus: number
    totalMemMb: number
  }
  methodology: {
    command: string
    protocol: string
    profile: string
    tool: string
    arguments: Record<string, unknown>
    coldStart: string
    memory: string
    latency: string
    toolsList: string
    callsPerLevel: number
    trialsPerLevel: number
    latencyProcesses?: number
    warmupCalls: number
    coldStartRuns: number
    coldStartWarmupRuns: number
    memorySamples: number
    toolsListRuns: number
    gcBeforeTrials: boolean
  }
  coldStartMs: number
  coldStartSamplesMs: number[]
  rssAfterStartMb: number
  rssAfterStartSamplesMb?: number[]
  rssAfterStartGcMb?: number
  rssAfterStartGcSamplesMb?: number[]
  rssAfterFirstToolCallMb?: number
  rssAfterFirstToolCallSamplesMb?: number[]
  rssAfter100CallsMb: number
  rssAfter100CallsSamplesMb?: number[]
  rssAfterAllCallsMb: number
  toolsList: ToolsListReport[]
  latency: LatencyReport[]
  memoryLoad?: MemoryLoadReport
  startupGateDiagnostics?: StartupGateDiagnostics
}

interface ThresholdCheck {
  metric: string
  actual: number
  limit: number
  ok: boolean
  /** Why a check could not block, when it reports instead of enforcing. */
  note?: string
}

const defaultConfig: BenchConfig = {
  coldStartRuns: 31,
  memorySamples: 5,
  callsPerLevel: 300,
  trialsPerLevel: 45,
  latencyProcesses: 3,
  warmupCalls: 600,
  toolsListRuns: 3,
  gcBeforeTrials: true,
  thresholds: {
    coldStartMs: 100000,
    rssAfterStartMb: 100000,
    rssAfter100CallsMb: 100000,
    callP95Ms: 100000,
    maxP95RegressionPct: 5,
  },
}

function argValue(name: string): string | null {
  const prefix = `--${name}=`
  const hit = process.argv.find((arg) => arg.startsWith(prefix))
  return hit ? hit.slice(prefix.length) : null
}

function hasFlag(name: string): boolean {
  return process.argv.includes(`--${name}`)
}

function round(value: number, digits = 2): number {
  const factor = 10 ** digits
  return Math.round(value * factor) / factor
}

function percentile(sorted: number[], p: number): number {
  if (sorted.length === 0) return 0
  const index = Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1))
  return sorted[index]!
}

function medianOf(values: number[]): number {
  if (values.length === 0) return 0
  const sorted = [...values].sort((a, b) => a - b)
  const middle = Math.floor(sorted.length / 2)
  return sorted.length % 2 === 1 ? sorted[middle]! : (sorted[middle - 1]! + sorted[middle]!) / 2
}

function stats(samples: number[]): Stats {
  const sorted = [...samples].sort((a, b) => a - b)
  const sum = sorted.reduce((acc, value) => acc + value, 0)
  return {
    minMs: round(sorted[0] ?? 0),
    medianMs: round(percentile(sorted, 50)),
    maxMs: round(sorted[sorted.length - 1] ?? 0),
    p50Ms: round(percentile(sorted, 50)),
    p95Ms: round(percentile(sorted, 95)),
    p99Ms: round(percentile(sorted, 99)),
    meanMs: round(sum / Math.max(sorted.length, 1)),
    samples: sorted.length,
  }
}

function sampleStdDev(samples: number[]): number {
  if (samples.length < 2) return 0
  const mean = samples.reduce((acc, value) => acc + value, 0) / samples.length
  const variance = samples.reduce((acc, value) => acc + (value - mean) ** 2, 0) / (samples.length - 1)
  return Math.sqrt(variance)
}

function spreadOf(samples: number[]): MetricSpread {
  if (samples.length === 0) {
    return { samples: 0, values: [], min: 0, median: 0, p95: 0, max: 0, stdev: 0 }
  }
  const sorted = [...samples].sort((a, b) => a - b)
  return {
    samples: samples.length,
    values: samples.map((value) => round(value)),
    min: round(Math.min(...samples)),
    median: round(medianOf(samples)),
    p95: round(percentile(sorted, 95)),
    max: round(Math.max(...samples)),
    stdev: round(sampleStdDev(samples)),
  }
}

function timingMetricReport(input: {
  metric: string
  unit: string
  samplesUnit?: string
  value: number
  limit: number | null
  ok: boolean | null
  warning?: boolean
  aggregate: string
  samples: number[]
  note?: string
  baselineP95Ms?: number
}): TimingMetricReport {
  const spread = spreadOf(input.samples)
  const report: TimingMetricReport = {
    metric: input.metric,
    unit: input.unit,
    value: round(input.value),
    limit: input.limit,
    ok: input.ok,
    aggregate: input.aggregate,
    samples: spread.values,
    sampleCount: spread.samples,
    min: spread.min,
    median: spread.median,
    p95: spread.p95,
    max: spread.max,
    spread: round(Math.max(0, spread.max - spread.min)),
    stdev: spread.stdev,
  }
  if (input.samplesUnit) report.samplesUnit = input.samplesUnit
  if (input.warning !== undefined) report.warning = input.warning
  if (input.note) report.note = input.note
  if (input.baselineP95Ms !== undefined) report.baselineP95Ms = round(input.baselineP95Ms)
  return report
}

function gateRunId(): string {
  return process.env.GITHUB_RUN_ID ?? 'local'
}

function payloadOf(contentType: string, text: string): Record<string, unknown> {
  if (!contentType.includes('text/event-stream')) return JSON.parse(text) as Record<string, unknown>
  const data = text
    .split('\n')
    .filter((line) => line.startsWith('data:'))
    .map((line) => line.slice(5).trim())
    .filter(Boolean)
  return JSON.parse(data[data.length - 1] ?? '{}') as Record<string, unknown>
}

async function freePort(): Promise<number> {
  const probe = createNetServer()
  await new Promise<void>((resolve, reject) => {
    probe.once('error', reject)
    probe.listen(0, '127.0.0.1', () => resolve())
  })
  const address = probe.address()
  const port = typeof address === 'object' && address ? address.port : 0
  await new Promise<void>((resolve) => probe.close(() => resolve()))
  if (!port) throw new Error('could not find a free local port')
  return port
}

function readRssMb(pid: number): number {
  try {
    if (existsSync(`/proc/${pid}/status`)) {
      const text = execFileSync('cat', [`/proc/${pid}/status`], { encoding: 'utf8' })
      const match = /VmRSS:\s+(\d+)\s+kB/.exec(text)
      if (match) return round(Number(match[1]) / 1024)
    }
  } catch {
    // Fall through to ps.
  }
  try {
    const text = execFileSync('ps', ['-o', 'rss=', '-p', String(pid)], { encoding: 'utf8' }).trim()
    const kb = Number.parseInt(text, 10)
    if (Number.isFinite(kb)) return round(kb / 1024)
  } catch {
    // No RSS source on this platform.
  }
  return 0
}

interface ServerHandle {
  base: string
  childPid: number
  stderr: () => string
  signal: (signal: NodeJS.Signals) => void
  stop: () => Promise<void>
}

interface ServerStartOptions {
  gcDiagnostics?: boolean
  gcReportPath?: string
  startupProfile?: boolean
}

async function startServer(home: string, port: number, options: ServerStartOptions = {}): Promise<ServerHandle> {
  // The production shape: the prebuilt bundle, the same command Docker and
  // `npm start` use. No tsx and no TypeScript transpilation at startup.
  // R215: the gate also loads a small preload that runs GC on SIGUSR2 so the
  // report can show RSS after GC; production start flags stay the same.
  const gcDiagnostics = options.gcDiagnostics === true && process.platform !== 'win32'
  const nodeArgs = gcDiagnostics
    ? [...SERVER_NODE_FLAGS, '--expose-gc', '--require', GC_PRELOAD_PATH, 'dist-server/server.mjs']
    : [...SERVER_NODE_FLAGS, 'dist-server/server.mjs']
  const child = spawn(process.execPath, nodeArgs, {
    cwd: consoleRoot,
    env: {
      ...process.env,
      PORT: String(port),
      NODE_ENV: 'production',
      AGENT_ENV_HOME: home,
      AGENT_ENV_WORKSPACE_DIR: consoleRoot,
      // Background downloads can outlive a sample and race removal of its temporary home.
      AGENT_ENV_AUTO_UPDATE: '0',
      AGENT_ENV_UI_TOKEN: TOKEN,
      AGENT_ENV_OTEL: '',
      AGENT_ENV_OTEL_ENDPOINT: '',
      // The benchmark sends over 900 memory_list calls in seconds with one
      // token. Turn the tools/call rate limiter off so it measures latency and
      // memory instead of RATE_LIMITED refusals.
      AGENT_ENV_TOOLS_RATE_LIMIT_ENABLED: '0',
      ...(options.startupProfile ? { AGENT_ENV_STARTUP_PROFILE: '1' } : {}),
      ...(gcDiagnostics && options.gcReportPath ? { AGENT_ENV_GC_REPORT_PATH: options.gcReportPath } : {}),
    },
    stdio: ['ignore', 'ignore', 'pipe'],
  })
  let errText = ''
  child.stderr?.on('data', (chunk) => {
    errText += String(chunk)
    if (errText.length > 20_000) errText = errText.slice(-20_000)
  })
  child.once('error', (error) => {
    errText += `\nspawn error: ${error.message}`
  })
  return {
    base: `http://127.0.0.1:${port}`,
    childPid: child.pid ?? 0,
    stderr: () => errText,
    signal: (signal) => {
      child.kill(signal)
    },
    stop: async () => {
      if (child.exitCode !== null) return
      await new Promise<void>((resolve) => {
        const timer = setTimeout(() => {
          child.kill('SIGKILL')
          resolve()
        }, 3_000)
        child.once('exit', () => {
          clearTimeout(timer)
          resolve()
        })
        child.kill('SIGTERM')
      })
    },
  }
}

async function rpc(
  base: string,
  profile: string,
  method: string,
  params: Record<string, unknown> = {},
  extraHeaders: Record<string, string> = {},
): Promise<{ status: number; payload: Record<string, unknown>; bytes: number }> {
  const modern = extraHeaders['MCP-Protocol-Version'] === '2026-07-28'
  const response = await fetch(`${base}/mcp?profile=${encodeURIComponent(profile)}`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/json, text/event-stream',
      Authorization: `Bearer ${TOKEN}`,
      ...extraHeaders,
    },
    body: JSON.stringify({
      jsonrpc: '2.0',
      id: 1,
      method,
      params: modern
        ? {
            ...params,
            _meta: {
              'io.modelcontextprotocol/protocolVersion': '2026-07-28',
              'io.modelcontextprotocol/clientInfo': { name: 'bench-server', version: '1.0.0' },
              'io.modelcontextprotocol/clientCapabilities': {},
            },
          }
        : params,
    }),
  })
  const text = await response.text()
  const contentType = response.headers.get('content-type') ?? ''
  return { status: response.status, payload: payloadOf(contentType, text), bytes: Buffer.byteLength(text) }
}

async function waitForInitialize(base: string, startedAt: number, handle: ServerHandle, timeoutMs = 60_000): Promise<number> {
  const deadline = startedAt + timeoutMs
  let lastError = ''
  while (performance.now() < deadline) {
    try {
      const response = await rpc(base, 'full', 'initialize', {
        protocolVersion: LEGACY_PROTOCOL,
        capabilities: {},
        clientInfo: { name: 'bench-server', version: '1.0.0' },
      })
      const result = (response.payload.result ?? {}) as { protocolVersion?: string; serverInfo?: { name?: string } }
      if (response.status === 200 && result.protocolVersion) {
        return performance.now() - startedAt
      }
      lastError = `status=${response.status} ${JSON.stringify(response.payload).slice(0, 300)}`
    } catch (error) {
      lastError = error instanceof Error ? error.message : String(error)
    }
    await new Promise((resolve) => setTimeout(resolve, 20))
  }
  throw new Error(`initialize did not become ready in ${timeoutMs} ms (${lastError})\n${handle.stderr().slice(-2_000)}`)
}

interface GcReport {
  count: number
  rssBytes: number
  heapUsedBytes: number
  heapTotalBytes: number
  externalBytes: number
  arrayBuffersBytes: number
  at: number
}

async function triggerGc(handle: ServerHandle, reportPath: string): Promise<{ rssMb: number; heapUsedMb: number; externalMb: number }> {
  await rm(reportPath, { force: true })
  handle.signal('SIGUSR2')
  const deadline = performance.now() + 10_000
  let report: GcReport | null = null
  while (performance.now() < deadline) {
    if (existsSync(reportPath)) {
      try {
        const text = await readFile(reportPath, 'utf8')
        if (text.trim()) {
          const parsed = JSON.parse(text) as GcReport
          if (parsed.count >= 1) {
            report = parsed
            break
          }
        }
      } catch {
        // The writer may not have finished the file yet.
      }
    }
    await new Promise((resolve) => setTimeout(resolve, 10))
  }
  await rm(reportPath, { force: true })
  if (!report) throw new Error(`GC report did not appear after SIGUSR2 (${reportPath})`)
  return {
    rssMb: readRssMb(handle.childPid),
    heapUsedMb: round(report.heapUsedBytes / 1024 / 1024),
    externalMb: round(report.externalBytes / 1024 / 1024),
  }
}

async function callTool(base: string, profile: string, tool: string, args: Record<string, unknown>): Promise<number> {
  const started = performance.now()
  const response = await rpc(
    base,
    profile,
    'tools/call',
    { name: tool, arguments: args },
    {
      'MCP-Protocol-Version': '2026-07-28',
      'Mcp-Method': 'tools/call',
      'Mcp-Name': tool,
    },
  )
  const error = response.payload.error as { message?: string } | undefined
  const result = response.payload.result as { isError?: boolean; content?: Array<{ text?: string }> } | undefined
  if (response.status !== 200 || error || result?.isError) {
    throw new Error(
      `${tool} failed: status=${response.status} ${error?.message ?? result?.content?.[0]?.text ?? JSON.stringify(response.payload).slice(0, 200)}`,
    )
  }
  return performance.now() - started
}

async function runColdStart(runIndex: number, gcDiagnostics = false): Promise<{
  coldStartMs: number
  rssAfterStartMb: number
  rssAfterStartGcMb?: number
  rssAfterStartGcHeapUsedMb?: number
  rssAfterStartGcExternalMb?: number
  rssAfterFirstToolCallMb: number
  toolsList: ToolsListReport[]
  latency: LatencyReport[]
  rssAfter100CallsMb: number
  rssAfterAllCallsMb: number
  server: ServerHandle
  home: string
  gcReportPath: string
}> {
  const home = join('/tmp', `bench-server-${process.pid}-${Date.now()}-${runIndex}`)
  const gcReportPath = join('/tmp', `bench-server-gc-${process.pid}-${Date.now()}-${runIndex}.json`)
  await mkdir(home, { recursive: true })
  const port = await freePort()
  const startedAt = performance.now()
  const handle = await startServer(home, port, { gcDiagnostics, gcReportPath })
  try {
    const coldStartMs = await waitForInitialize(handle.base, startedAt, handle)
    const rssAfterStartMb = readRssMb(handle.childPid)
    let rssAfterStartGcMb: number | undefined
    let rssAfterStartGcHeapUsedMb: number | undefined
    let rssAfterStartGcExternalMb: number | undefined
    if (gcDiagnostics) {
      const gc = await triggerGc(handle, gcReportPath)
      rssAfterStartGcMb = gc.rssMb
      rssAfterStartGcHeapUsedMb = gc.heapUsedMb
      rssAfterStartGcExternalMb = gc.externalMb
    }
    // R13: first call to a tool builds its Zod schema and handler on demand.
    await callTool(handle.base, 'full', BENCH_TOOL, BENCH_ARGS)
    const rssAfterFirstToolCallMb = readRssMb(handle.childPid)
    return {
      coldStartMs,
      rssAfterStartMb,
      rssAfterStartGcMb,
      rssAfterStartGcHeapUsedMb,
      rssAfterStartGcExternalMb,
      rssAfterFirstToolCallMb,
      toolsList: [],
      latency: [],
      rssAfter100CallsMb: 0,
      rssAfterAllCallsMb: 0,
      server: handle,
      home,
      gcReportPath,
    }
  } catch (error) {
    await handle.stop()
    await rm(home, { recursive: true, force: true })
    await rm(gcReportPath, { force: true })
    throw error
  }
}

async function sampleRssAfter100Calls(config: BenchConfig, prefix: string): Promise<number[]> {
  // R366: take the 100-call memory reading in several independent server
  // processes and use the median. Each sample has its own fresh home and port,
  // so one process's heap state cannot move the gate number.
  const samples: number[] = []
  for (let i = 0; i < config.memorySamples; i += 1) {
    const home = join('/tmp', `bench-server-rss-${process.pid}-${Date.now()}-${prefix}-${i}`)
    await mkdir(home, { recursive: true })
    const port = await freePort()
    const handle = await startServer(home, port)
    try {
      await waitForInitialize(handle.base, performance.now(), handle)
      for (let j = 0; j < RSS100_WARMUP_CALLS; j += 1) {
        await callTool(handle.base, 'full', BENCH_TOOL, BENCH_ARGS)
      }
      for (let j = 0; j < 100; j += 1) {
        await callTool(handle.base, 'full', BENCH_TOOL, BENCH_ARGS)
      }
      samples.push(readRssMb(handle.childPid))
    } finally {
      await handle.stop()
      await rm(home, { recursive: true, force: true })
    }
  }
  console.log(
    `RSS100 samples=${samples.length} values=[${samples.map((value) => value.toFixed(1)).join(', ')}] median=${medianOf(samples).toFixed(1)}MB (fresh processes, ${RSS100_WARMUP_CALLS} warm-up calls excluded)`,
  )
  return samples
}

async function measureLoad(
  handle: ServerHandle,
  config: BenchConfig,
  gcReportPath?: string,
  options: { includeLowerLevels?: boolean; trialsAt50?: number } = {},
): Promise<{
  toolsList: ToolsListReport[]
  latencyDetail: Array<{ concurrency: number; warmupCalls: number; trials: Stats[] }>
  rssAfter100CallsMb: number
  rssAfterAllCallsMb: number
}> {
  const includeLowerLevels = options.includeLowerLevels !== false
  const toolsList: ToolsListReport[] = []
  if (includeLowerLevels) for (const profile of PROFILE_IDS) {
    const runs: Array<{ ms: number; tools: number; bytes: number }> = []
    for (let i = 0; i < config.toolsListRuns; i += 1) {
      const started = performance.now()
      const response = await rpc(
        handle.base,
        profile,
        'tools/list',
        {},
        { 'MCP-Protocol-Version': '2026-07-28', 'Mcp-Method': 'tools/list' },
      )
      const ms = performance.now() - started
      const result = (response.payload.result ?? {}) as { tools?: unknown[] }
      if (response.status !== 200 || !Array.isArray(result.tools)) {
        throw new Error(`tools/list ${profile} failed: ${response.status} ${JSON.stringify(response.payload).slice(0, 300)}`)
      }
      runs.push({ ms, tools: result.tools.length, bytes: response.bytes })
    }
    const sorted = [...runs].sort((a, b) => a.ms - b.ms)
    const median = sorted[Math.floor(sorted.length / 2)]!
    toolsList.push({ profile, tools: median.tools, bytes: median.bytes, ms: round(median.ms) })
    console.log(`TOOLS_LIST ${profile.padEnd(12)} tools=${String(median.tools).padStart(3)} bytes=${String(median.bytes).padStart(7)} ms=${median.ms.toFixed(1)}`)
  }

  const runBatch = async (
    concurrency: number,
    callCount: number,
    onSample?: (count: number) => void,
  ): Promise<{ samples: number[]; wallMs: number }> => {
    const samples: number[] = []
    let next = 0
    const worker = async (): Promise<void> => {
      for (;;) {
        const index = next
        next += 1
        if (index >= callCount) return
        samples.push(await callTool(handle.base, 'full', BENCH_TOOL, BENCH_ARGS))
        if (onSample) onSample(samples.length)
      }
    }
    const started = performance.now()
    await Promise.all(Array.from({ length: concurrency }, () => worker()))
    return { samples, wallMs: performance.now() - started }
  }

  const latencyDetail: Array<{ concurrency: number; warmupCalls: number; trials: Stats[] }> = []
  let rssAfter100CallsMb = 0
  const levels = includeLowerLevels ? CONCURRENCY_LEVELS : ([50] as const)
  for (const concurrency of levels) {
    // R366: every concurrent worker must make at least two calls before the
    // measured trials, and the configured warm-up count applies to every level.
    // This keeps connection setup, JIT and lazy schema work out of trial 1.
    const warmupCount = Math.max(config.warmupCalls, concurrency * 2)
    const warmup = await runBatch(concurrency, warmupCount)
    console.log(
      `WARMUP conc=${String(concurrency).padStart(2)} calls=${warmup.samples.length} wall=${warmup.wallMs.toFixed(0)}ms (excluded)`,
    )

    // R371: keep the extra repeats where the gate is judged (50 clients) and
    // use five trials at the lower levels so one gate run stays short.
    const levelTrials =
      concurrency === 50 ? (options.trialsAt50 ?? config.trialsPerLevel) : Math.min(config.trialsPerLevel, 5)
    const trials: Stats[] = []
    for (let trial = 1; trial <= levelTrials; trial += 1) {
      // R371: force GC before every trial, outside the measured window, so GC
      // carried over from the previous trial or warm-up cannot move the tail.
      if (gcReportPath) {
        await triggerGc(handle, gcReportPath)
      }
      let batch: { samples: number[]; wallMs: number }
      try {
        batch = await runBatch(concurrency, config.callsPerLevel, (count) => {
          if (concurrency === 1 && trial === 1 && count === 100) {
            rssAfter100CallsMb = readRssMb(handle.childPid)
          }
        })
      } catch (error) {
        throw new Error(
          `latency conc=${concurrency} trial=${trial}/${levelTrials} failed: ${error instanceof Error ? error.message : String(error)}`,
          { cause: error },
        )
      }
      const summary = stats(batch.samples)
      trials.push(summary)
      console.log(
        `LATENCY_TRIAL conc=${String(concurrency).padStart(2)} trial=${trial}/${levelTrials} calls=${batch.samples.length} p50=${summary.p50Ms.toFixed(1)} p95=${summary.p95Ms.toFixed(1)} p99=${summary.p99Ms.toFixed(1)} max=${summary.maxMs.toFixed(1)} wall=${batch.wallMs.toFixed(0)}ms`,
      )
    }
    if (concurrency === 1 && rssAfter100CallsMb === 0) rssAfter100CallsMb = readRssMb(handle.childPid)
    latencyDetail.push({ concurrency, warmupCalls: warmupCount, trials })
  }
  return {
    toolsList,
    latencyDetail,
    rssAfter100CallsMb,
    rssAfterAllCallsMb: readRssMb(handle.childPid),
  }
}

function formatBeforeAfter(before: number | undefined, after: number, digits = 2): string {
  if (before === undefined) return '—'
  const change = before > 0 ? `${(((after - before) / before) * 100).toFixed(1)}%` : '—'
  return `${before.toFixed(digits)} → ${after.toFixed(digits)} (${change})`
}

function evaluateStartupGate(run: BenchRun, config: StartupGateConfig): StartupGateCheck[] {
  const warnFactor = 1 - config.warnWithinPct / 100
  const entries: Array<{ metric: string; actual: number; limit: number }> = [
    { metric: 'coldStartMs', actual: run.coldStartMs, limit: config.thresholds.coldStartMs },
    { metric: 'rssAfterStartMb', actual: run.rssAfterStartMb, limit: config.thresholds.rssAfterStartMb },
    { metric: 'rssAfter100CallsMb', actual: run.rssAfter100CallsMb, limit: config.thresholds.rssAfter100CallsMb },
  ]
  return entries.map((entry) => {
    const ok = entry.actual <= entry.limit
    return {
      ...entry,
      ok,
      warning: ok && entry.actual >= entry.limit * warnFactor,
    }
  })
}

function renderMarkdown(run: BenchRun, baseline: BenchRun | null, checks: ThresholdCheck[], memorySection: string | null): string {
  const lines: string[] = []
  lines.push('# Server speed and memory benchmark (before and after)', '')
  lines.push(
    `Generated ${run.generatedAt} by \`npx tsx scripts/bench-server.mts\` on Node ${run.environment.node} (${run.environment.platform} ${run.environment.arch}, ${run.environment.cpus} CPUs).`,
  )
  lines.push(
    `Cold start is spawn of the real server process through the first successful \`initialize\` response on \`/mcp\`. Memory is the child process RSS from \`/proc/<pid>/status\` (or \`ps\`). Latency is the client round trip for \`memory_list({})\` through \`/mcp\` on the full profile, after ${run.methodology.warmupCalls} warm-up calls per concurrency level (excluded). The 50-client level runs ${run.methodology.trialsPerLevel} trials of ${run.methodology.callsPerLevel} calls split across ${run.methodology.latencyProcesses ?? 1} fresh processes, and 1 and 10 clients run ${Math.min(run.methodology.trialsPerLevel, 5)} trials in the first process; percentiles use nearest rank per trial and the reported p50/p95/p99 are the median across trials. The p95 threshold and the 5% regression limit apply to the median p95 at 50 clients, never a single trial.`,
    '',
  )
  lines.push('Previous report, kept beside this one: [`startup-r12.md`](startup-r12.md) (R12, before lazy schemas); [`startup-r10.md`](startup-r10.md) (R10).', '')
  lines.push('## Summary', '')
  lines.push('| Metric | Before | After | Threshold | Result |')
  lines.push('| --- | ---: | ---: | ---: | --- |')
  const beforeMap = new Map((baseline?.latency ?? []).map((row) => [row.concurrency, row]))
  const coldCheck = checks.find((check) => check.metric === 'coldStartMs')
  const rssStartCheck = checks.find((check) => check.metric === 'rssAfterStartMb')
  const rssFirstCheck = checks.find((check) => check.metric === 'rssAfterFirstToolCallMb')
  const rss100Check = checks.find((check) => check.metric === 'rssAfter100CallsMb')
  const p95Check = checks.find((check) => check.metric === 'callP95Ms')
  const row = (label: string, before: number | undefined, after: number, check: ThresholdCheck | undefined): void => {
    lines.push(
      `| ${label} | ${before === undefined ? '—' : before.toFixed(2)} | ${after.toFixed(2)} | ${check ? `≤ ${check.limit}` : '—'} | ${check ? (check.ok ? 'PASS' : 'FAIL') : '—'} |`,
    )
  }
  row('Cold start median (ms)', baseline?.coldStartMs, run.coldStartMs, coldCheck)
  row('RSS after start (MB)', baseline?.rssAfterStartMb, run.rssAfterStartMb, rssStartCheck)
  row('RSS after first tools/call (MB)', baseline?.rssAfterFirstToolCallMb, run.rssAfterFirstToolCallMb ?? 0, rssFirstCheck)
  row('RSS after 100 calls (MB)', baseline?.rssAfter100CallsMb, run.rssAfter100CallsMb, rss100Check)
  row(`Call p95 at 50 clients, median of ${run.methodology.trialsPerLevel} trials (ms)`, baseline ? beforeMap.get(50)?.p95Ms : undefined, run.latency.find((entry) => entry.concurrency === 50)?.p95Ms ?? 0, p95Check)
  lines.push('')
  const regressionCheck = checks.find((check) => check.metric === 'callP95RegressionPct')
  const regressionText = regressionCheck
    ? regressionCheck.ok
      ? regressionCheck.note && regressionCheck.note.startsWith('reported only')
        ? `The p95 regression limit of ${regressionCheck.limit}% at 50 clients was measured at ${regressionCheck.actual}% and not enforced: ${regressionCheck.note}`
        : `The p95 regression limit of ${regressionCheck.limit}% at 50 clients passed (${regressionCheck.actual}%).`
      : `The p95 regression limit of ${regressionCheck.limit}% at 50 clients FAILED (${regressionCheck.actual}%).`
    : 'The p95 regression limit was not checked.'
  lines.push(
    `R14 targets: RSS after start ≤ 190 MB was ${run.rssAfterStartMb <= 190 ? 'met' : `missed locally (${run.rssAfterStartMb.toFixed(1)} MB; Node ${run.environment.node} alone uses about 130 MB RSS in this environment)`}; cold start ≤ 850 ms was ${run.coldStartMs <= 850 ? 'met' : `missed locally (${run.coldStartMs.toFixed(1)} ms)`}. ${regressionText}`,
    '',
  )
  lines.push('## Startup memory and time breakdown (R14)')
  lines.push('')
  lines.push('Measured on Node v24.22.1 (linux x64, 4 CPUs) with `AGENT_ENV_STARTUP_DIAGNOSTICS=1` and `/proc/<pid>/status` RSS (median of runs). The before column is commit `5b3a15e` built and measured the same way with `--max-old-space-size=192 --max-semi-space-size=8`; the after column uses `--max-old-space-size=192 --max-semi-space-size=4`.')
  lines.push('')
  lines.push('### Time (ms)')
  lines.push('')
  lines.push('| Phase | Before R14 (ms) | After R14 (ms) | How measured |')
  lines.push('| --- | ---: | ---: | --- |')
  lines.push('| Node boot + import/evaluate ESM modules | 612.8 | 348.6 | `performance.now()` at the server module body, after dependencies evaluate |')
  lines.push('| App setup: stores, seed, routes, listen | 318.7 | 191.8 | `listening` timestamp minus modules-loaded (old demo git init 97.6 ms is deferred; stores ~167 ms) |')
  lines.push('| First `initialize` request | 100.9 | 58.7 | client round trip; before parses the catalogue and registers 376 entries, after reads metadata only |')
  lines.push('| Spawn/HTTP overhead and run variance | ~66 | ~0 (±15) | benchmark cold start minus the diagnostic phases; the two are separate 3-run medians |')
  lines.push('| **Cold start median (benchmark)** | **1098.79** | **586.78** | spawn → first successful `initialize` response, median of 3 runs |')
  lines.push('| First `tools/list` (deferred catalogue work) | — | ~90.0 | benchmark full-profile `tools/list` median (gzip decode + parse + 376 light registrations, plus the lazy R15 r50k_base tokenizer load on first use) |')
  lines.push('')
  lines.push('### Memory after start (MB RSS)')
  lines.push('')
  lines.push('| Category | MB | How measured |')
  lines.push('| --- | ---: | --- |')
  lines.push('| Node v24.22.1 empty process | 130.0 | RSS of an empty `node` process (median 128-131 MB) |')
  lines.push('| HTTP + MCP SDK + Express/Zod runtime floor | 28.0 | RSS of a bare HTTP/MCP server with 0-1 tool (158 MB median, range 153-163) minus the empty process |')
  lines.push('| Server modules, stores and routes before `initialize` | 27.0 | diagnostic listening RSS 185.0 MB minus the 158 MB floor; includes ASCII bundle source 3.0 MB + Zod chunk 0.5 MB, V8 code/bytecode and ~60 stores |')
  lines.push('| Legacy `initialize` session (metadata only) | 3.9 | benchmark RSS after initialize 188.9 MB minus diagnostic listening 185.0 MB |')
  lines.push('| Tool catalogue after `initialize` | 0.0 | deferred: 76 KB base64 gzip blob + 8 KB metadata index in the bundle; first `tools/list` takes ~90 ms (catalogue plus the lazy R15 r50k_base tokenizer); first `tools/call` adds about 10.9 MB (bench 199.8 MB) |')
  lines.push('| Locale tables at start | 0.0 | six gzip files (1.1 MB total) in `dist-server/locales/`, one loaded on first use of a language |')
  lines.push('| `@google/genai` and MCP client chunks | 0.0 | lazy chunks 0.67 MB and about 0.9 MB, imported only when inference or an external MCP client runs |')
  lines.push('| **RSS after initialize (diagnostic / benchmark median)** | **185.0 / 188.89** | diagnostic listening median 185.0 MB / `bench-server.mts` median (samples 193.28, 188.89, 178.44) |')
  lines.push('')
  lines.push('## Startup and memory gate (CI)')
  lines.push('')
  lines.push('The `Server startup and memory gate` workflow (`.github/workflows/startup-memory-gate.yml`) runs the same benchmark on every push to `main` and on `workflow_dispatch`: `npx tsx scripts/bench-server.mts --startup-gate --no-write`. The thresholds are fixed numbers in `scripts/startup-gate-config.json`, not percentages of the current measurement. They come from the measurement on 16 December 2026 (commit `38ae8a3`, R14), with about 15% headroom above the median of three runs:')
  lines.push('')
  lines.push('| Gate metric | Threshold (fixed number) | 16 December 2026 median | Headroom |')
  lines.push('| --- | ---: | ---: | ---: |')
  lines.push('| Cold start, median of 31 fresh processes | 950 ms | 586.78 ms (R14); 627.97-824.77 ms CI commits; 551.17 ms local 2026-12-28 | ~15% over worst CI median |')
  lines.push('| RSS after `initialize`, median of 3 fresh processes | 218 MB | 188.89 MB | ~15% |')
  lines.push('| RSS after 100 `memory_list` calls, after 20 warm-up calls | 270 MB | 234.35 MB | ~15% |')
  lines.push('')
  lines.push('Method: cold start and RSS after start use the median of three fresh processes; p95 uses 20 excluded warm-up calls per concurrency level and the median of three trials of 300 calls. RSS after 100 calls is sampled after the 20 warm-up calls and the first 100 calls of the 1-client trial. A gate value within 10% below its threshold prints `WARN startup-gate <metric>=<number> (limit <limit>) within 10% of threshold` and a GitHub warning, and still passes; a value above the threshold prints `FAIL startup-gate <metric>=<number> (limit <limit>)` and fails the job. The job runs gate-integrity, so a rerun of a failed run cannot turn green; fix the first failure in a new commit. The p95 threshold and the 5% regression limit in `scripts/bench-server-config.json` are unchanged and are not part of this gate config.')
  lines.push('')
  lines.push('Reproduce locally from `console/`:')
  lines.push('')
  lines.push('```bash')
  lines.push('npm ci')
  lines.push('npm run build:server')
  lines.push('npx tsx scripts/bench-server.mts --startup-gate --no-write')
  lines.push('```')
  lines.push('')
  if (memorySection) lines.push(memorySection)

  lines.push('## What changed', '')
  lines.push('- R14: the startup memory and time cuts keep the same `tools/list` surface and digest. The production bundle is written as pure ASCII so V8 keeps the source string one byte wide instead of two (about 12 MB RSS). The six locale catalogues are gzip files in `dist-server/locales/` loaded only when a language is first requested (about 22 MB RSS). The 376-tool catalogue is packed as a 76 KB base64 gzip blob plus a small metadata index; legacy `initialize` answers from the metadata and parses/registers the catalogue only on the first `tools/list` or `tools/call`. `@google/genai` and `@modelcontextprotocol/client` load in lazy chunks only when inference or an external MCP client runs. `createDemoGitService` is deferred until the first `/api/git/*` call (about 80 ms). The build replaces the two duplicate `iconv-lite` tables and `mime-db` with small UTF-8/MIME shims, and the production young generation flag is `--max-semi-space-size=4` instead of 8 (about 8 MB RSS).')
  lines.push('- R13: tool schemas are lazy. At build time `scripts/generate-tool-catalog.mts` captures the exact `tools/list` definitions for both protocol eras (name, title, description, annotations, icons, `_meta` and input/output JSON Schemas) and embeds them in `dist-server/server.mjs`. At startup the server registers lightweight list entries only; the first `tools/call` of a tool evaluates that tool\'s registration, builds its Zod schema and handler once, and caches them. Concurrent first calls share the one build; an unknown tool fails without building anything; profiles, read-only mode, `tool_dispatch` and legacy sessions keep working. Dynamic macros, bridge tools and changed healed docstrings fall back to the full registration path. `tools/list` is byte-for-byte the same surface: all 7 profile hashes match `tools-snapshot.json` and the tools digest is unchanged.')
  lines.push('- R12: production starts with `--max-old-space-size=192 --max-semi-space-size=8` (`npm start`, Docker `CMD` and both benchmarks), which caps the young and old V8 heap. Without the cap, 1000 mixed calls grow RSS from about 400 to 595 MB (+50%); with it the final measured run grew 294 to 320 MB (+8.7%, see the table above), and after GC it returned to 283 MB (start 264 MB). The cap costs about 5% sequential time (6.2-6.4 s to 6.6 s for 1000 mixed calls); raise the limit if latency matters more than memory.')
  lines.push('- R12: a `tools/call` registers only the requested tool on its fresh SDK server (the full catalog template stays cached for tools/list and other methods). This removes ~370 tool registrations from every call path: p95 at 50 clients drops from 524 ms to 247 ms in the final run (about 250-325 ms across runs), and RSS after 100 calls is about 336 MB in this benchmark.')
  lines.push('- R12: `TraceStore` keeps a bounded parsed-event cache (`AGENT_ENV_TRACE_CACHE_MAX_EVENTS`, `AGENT_ENV_TRACE_CACHE_MAX_BYTES`, `AGENT_ENV_TRACE_CACHE_TTL_MS`), so token budget checks and reports do not re-read and re-parse the whole trace file on every call.')
  lines.push('- R12: every in-memory map has a cap and an `AGENT_ENV_*` override: ContextGuard sessions/read cache/failures/events, external MCP sessions, memory sessions, SSE tickets, auth failure keys, scope elevations and the elevation log. ContextGuard adds per-session and total cache byte limits with LRU eviction.')
  lines.push('- `npm run build` runs the client build and `build:server`; esbuild bundles the server into `dist-server/server.mjs` with linked source maps. `npm run dev` stays `tsx server.ts`.')
  lines.push('- The Docker runtime keeps only `package.json`, `dist/` and `dist-server/` and starts with the same flags as `npm start`.')
  lines.push('')
  lines.push('## `tools/list` per profile (median of runs)', '')
  lines.push('| Profile | Tools | JSON bytes | Before (ms) | After (ms) | Change |')
  lines.push('| --- | ---: | ---: | ---: | ---: | ---: |')
  const beforeTools = new Map((baseline?.toolsList ?? []).map((row) => [row.profile, row]))
  for (const row of run.toolsList) {
    const before = beforeTools.get(row.profile)
    const change = before && before.ms > 0 ? `${(((row.ms - before.ms) / before.ms) * 100).toFixed(1)}%` : '—'
    lines.push(
      `| \`${row.profile}\` | ${row.tools} | ${row.bytes} | ${before ? before.ms.toFixed(2) : '—'} | ${row.ms.toFixed(2)} | ${change} |`,
    )
  }
  lines.push('')

  lines.push('## Simple call latency by concurrency', '')
  lines.push('| Clients | Calls/trial | Trials | p50 before → after (ms) | p95 before → after (ms) | p99 before → after (ms) |')
  lines.push('| ---: | ---: | ---: | --- | --- | --- |')
  for (const row of run.latency) {
    const before = beforeMap.get(row.concurrency)
    lines.push(
      `| ${row.concurrency} | ${row.calls} | ${row.trials} | ${formatBeforeAfter(before?.p50Ms, row.p50Ms)} | ${formatBeforeAfter(before?.p95Ms, row.p95Ms)} | ${formatBeforeAfter(before?.p99Ms, row.p99Ms)} |`,
    )
  }
  lines.push('')

  lines.push('## Method', '')
  lines.push(`- Server: \`node ${SERVER_NODE_FLAGS.join(' ')} dist-server/server.mjs\` (the production bundle) with a temporary \`AGENT_ENV_HOME\`, \`NODE_ENV=production\` and \`AGENT_ENV_UI_TOKEN\`; OTel off.`)
  lines.push(`- Cold start: ${run.methodology.coldStartRuns} fresh processes; ready when \`initialize\` returns protocolVersion \`${LEGACY_PROTOCOL}\`. Samples: ${run.coldStartSamplesMs.map((value) => value.toFixed(1)).join(', ')} ms.`)
  lines.push(`- Memory: RSS after initialize (median of ${run.methodology.coldStartRuns} cold runs${run.rssAfterStartSamplesMb ? `: ${run.rssAfterStartSamplesMb.map((value) => value.toFixed(1)).join(', ')} MB` : ''}), after the first tools/call (lazy build; ${run.rssAfterFirstToolCallSamplesMb ? run.rssAfterFirstToolCallSamplesMb.map((value) => value.toFixed(1)).join(', ') + ' MB' : '—'}), after the first 100 calls of the 1-client trial, and after all batches.`)
  lines.push(`- \`tools/list\`: all 7 profiles on \`/mcp\`, ${run.methodology.toolsListRuns} runs per profile, median.`)
  lines.push(`- Calls: \`${BENCH_TOOL}\` with \`${JSON.stringify(BENCH_ARGS)}\` on the \`${run.methodology.profile}\` profile, ${run.methodology.warmupCalls} warm-up calls per concurrency level excluded, then ${run.methodology.trialsPerLevel} trials of ${run.methodology.callsPerLevel} calls at 50 clients across ${run.methodology.latencyProcesses ?? 1} fresh latency server processes (${Math.min(run.methodology.trialsPerLevel, 5)} trials at 1 and 10 clients in the first process). Reported p50/p95/p99 and mean/max are the median of the trial values.`)
  lines.push('- Thresholds are in `scripts/bench-server-config.json`; the p95 threshold and the regression limit apply to the median p95 across trials. CI runs the same script (`npm run bench:server`).')
  lines.push('')
  return `${lines.join('\n')}\n`
}

async function runStartupProfile(): Promise<void> {
  const runs = Math.max(1, Number.parseInt(argValue('runs') ?? '3', 10) || 3)
  const samples: Array<{ totalMs: number; phasesMs: Record<string, number>; processCpuMs?: number }> = []
  for (let index = 0; index < runs; index += 1) {
    const home = join('/tmp', `bench-profile-${process.pid}-${Date.now()}-${index}`)
    await mkdir(home, { recursive: true })
    const port = await freePort()
    const handle = await startServer(home, port, { startupProfile: true })
    try {
      const startedAt = performance.now()
      await waitForInitialize(handle.base, startedAt, handle)
      let profileLine: string | null = null
      for (let attempt = 0; attempt < 40; attempt += 1) {
        profileLine =
          handle
            .stderr()
            .split('\n')
            .find((line) => line.includes('"msg":"console_startup_profile"')) ?? null
        if (profileLine) break
        await new Promise((resolve) => setTimeout(resolve, 25))
      }
      if (!profileLine) throw new Error(`no console_startup_profile line in stderr: ${handle.stderr().slice(-300)}`)
      const record = JSON.parse(profileLine) as {
        durationMs?: number
        processCpuMs?: number
        phasesMs?: Record<string, number>
      }
      const sample = {
        totalMs: Math.round(Number(record.durationMs) || 0),
        processCpuMs: typeof record.processCpuMs === 'number' ? record.processCpuMs : undefined,
        phasesMs: record.phasesMs ?? {},
      }
      samples.push(sample)
      console.log(
        `STARTUP_PROFILE run=${index + 1}/${runs} totalMs=${sample.totalMs} cpuMs=${sample.processCpuMs ?? 'n/a'} phases=${JSON.stringify(sample.phasesMs)}`,
      )
    } finally {
      await handle.stop()
      await rm(home, { recursive: true, force: true })
    }
  }
  const phaseNames = [...new Set(samples.flatMap((sample) => Object.keys(sample.phasesMs)))]
  const median = (values: number[]): number => {
    if (values.length === 0) return 0
    const sorted = [...values].sort((a, b) => a - b)
    const mid = Math.floor(sorted.length / 2)
    return sorted.length % 2 === 1 ? sorted[mid]! : Math.round((sorted[mid - 1]! + sorted[mid]!) / 2)
  }
  const phasesMedian: Record<string, number> = {}
  const phasesMin: Record<string, number> = {}
  const phasesMax: Record<string, number> = {}
  for (const phase of phaseNames) {
    const values = samples.map((sample) => Number(sample.phasesMs[phase] ?? 0))
    phasesMedian[phase] = median(values)
    phasesMin[phase] = Math.min(...values)
    phasesMax[phase] = Math.max(...values)
  }
  const totalValues = samples.map((sample) => sample.totalMs)
  const totalMedian = median(totalValues)
  const cpuMedian = median(samples.map((sample) => Number(sample.processCpuMs ?? 0)))
  const summary = {
    schemaVersion: 1,
    generatedAt: new Date().toISOString(),
    runs: samples.length,
    node: process.version,
    platform: platform(),
    totalMedianMs: totalMedian,
    totalMinMs: Math.min(...totalValues),
    totalMaxMs: Math.max(...totalValues),
    processCpuMedianMs: cpuMedian,
    phasesMedianMs: phasesMedian,
    phasesMinMs: phasesMin,
    phasesMaxMs: phasesMax,
  }
  const reportPath = argValue('report')
  if (reportPath) await writeFile(reportPath, `${JSON.stringify(summary, null, 2)}\n`, 'utf8')
  console.log(`STARTUP_PROFILE_MEDIAN ${JSON.stringify(summary)}`)
}

async function main(): Promise<void> {
  const jsonMode = hasFlag('json')
  if (jsonMode) {
    // Keep stdout as one strict JSON document; human progress goes to stderr.
    console.log = (...args: unknown[]) => console.error(...args)
  }
  if (hasFlag('startup-profile')) {
    await runStartupProfile()
    return
  }
  if (!existsSync(configPath)) {
    throw new Error(`missing ${configPath}`)
  }
  const fileConfig = JSON.parse(await readFile(configPath, 'utf8')) as Partial<BenchConfig>
  const config: BenchConfig = {
    ...defaultConfig,
    ...fileConfig,
    thresholds: { ...defaultConfig.thresholds, ...(fileConfig.thresholds ?? {}) },
  }
  const runsOverride = argValue('runs')
  const callsOverride = argValue('calls')
  if (runsOverride) config.coldStartRuns = Math.max(1, Number.parseInt(runsOverride, 10) || 1)
  if (callsOverride) config.callsPerLevel = Math.max(1, Number.parseInt(callsOverride, 10) || 1)
  const writeBaseline = hasFlag('write-baseline')
  const noWrite = hasFlag('no-write')
  const startupGate = hasFlag('startup-gate')
  if (startupGate && !runsOverride) {
    config.coldStartRuns = Math.max(config.coldStartRuns, STARTUP_GATE_DEFAULT_RUNS)
  }
  let gateConfig: StartupGateConfig | null = null
  if (startupGate) {
    if (!existsSync(startupGateConfigPath)) throw new Error(`missing ${startupGateConfigPath}`)
    gateConfig = JSON.parse(await readFile(startupGateConfigPath, 'utf8')) as StartupGateConfig
    if (config.coldStartRuns < 3) {
      throw new Error('--startup-gate needs at least 3 cold start runs (median of 3 fresh processes)')
    }
    if (config.warmupCalls < 1) {
      throw new Error('--startup-gate needs at least 1 warm-up call per concurrency level')
    }
    if (config.trialsPerLevel < 3) {
      throw new Error('--startup-gate needs at least 3 latency trials (median of 3)')
    }
    if (config.callsPerLevel < 100) {
      throw new Error('--startup-gate needs at least 100 calls per trial to sample RSS after 100 calls')
    }
  }

  const coldSamples: number[] = []
  const rssStartSamples: number[] = []
  const rssStartGcSamples: number[] = []
  const rssFirstToolCallSamples: number[] = []
  const rssStartGcHeapSamples: number[] = []
  const rssStartGcExternalSamples: number[] = []
  let first: Awaited<ReturnType<typeof runColdStart>> | null = null
  let load: {
    toolsList: ToolsListReport[]
    latency: LatencyReport[]
    rssAfter100CallsMb: number
    rssAfterAllCallsMb: number
  } | null = null
  try {
    for (let w = 0; w < COLD_START_WARMUP_RUNS; w += 1) {
      const warm = await runColdStart(1000 + w, startupGate)
      await warm.server.stop()
      await rm(warm.home, { recursive: true, force: true })
      console.log(
        `COLD_WARMUP run=${w + 1}/${COLD_START_WARMUP_RUNS} ms=${warm.coldStartMs.toFixed(1)} (excluded)`,
      )
    }
    for (let i = 0; i < config.coldStartRuns; i += 1) {
      const started = await runColdStart(i, startupGate)
      coldSamples.push(started.coldStartMs)
      rssStartSamples.push(started.rssAfterStartMb)
      rssFirstToolCallSamples.push(started.rssAfterFirstToolCallMb)
      if (started.rssAfterStartGcMb !== undefined) rssStartGcSamples.push(started.rssAfterStartGcMb)
      if (started.rssAfterStartGcHeapUsedMb !== undefined) rssStartGcHeapSamples.push(started.rssAfterStartGcHeapUsedMb)
      if (started.rssAfterStartGcExternalMb !== undefined) rssStartGcExternalSamples.push(started.rssAfterStartGcExternalMb)
      if (!first) first = started
      else {
        await started.server.stop()
        await rm(started.home, { recursive: true, force: true })
      }
      const gcPart =
        started.rssAfterStartGcMb !== undefined
          ? ` rssGc=${started.rssAfterStartGcMb.toFixed(1)}MB heapUsedGc=${(started.rssAfterStartGcHeapUsedMb ?? 0).toFixed(1)}MB externalGc=${(started.rssAfterStartGcExternalMb ?? 0).toFixed(1)}MB`
          : ''
      console.log(`COLD run=${i + 1}/${config.coldStartRuns} ms=${started.coldStartMs.toFixed(1)} rss=${started.rssAfterStartMb.toFixed(1)}MB${gcPart}`)
    }
    if (!first) throw new Error('no cold start run finished')
    if (startupGate) {
      // The startup gate does not judge call latency; skip the latency series
      // so the gate finishes faster and measured jobs do not run in parallel.
      load = {
        toolsList: [],
        latency: [],
        rssAfter100CallsMb: 0,
        rssAfterAllCallsMb: readRssMb(first.server.childPid),
      }
    } else {
      // R371: cold start stays on the pure production flags (no GC preload).
      // R417b: the latency series uses several short-lived fresh processes with
      // --expose-gc so each trial can force gc() outside the measured window and
      // no single process accumulates heap state across all 45 trials.
      await first.server.stop()
      await rm(first.home, { recursive: true, force: true })
      first = null
      const processCount = Math.min(Math.max(1, config.latencyProcesses ?? 1), config.trialsPerLevel)
      const baseTrials = Math.floor(config.trialsPerLevel / processCount)
      const extraTrials = config.trialsPerLevel % processCount
      const latencyDetail: Array<{ concurrency: number; warmupCalls: number; trials: Stats[] }> = []
      let toolsList: ToolsListReport[] = []
      let rssAfter100CallsMb = 0
      let rssAfterAllCallsMb = 0
      for (let processIndex = 0; processIndex < processCount; processIndex += 1) {
        const trialsAt50 = baseTrials + (processIndex < extraTrials ? 1 : 0)
        const latHome = join('/tmp', `bench-server-lat-${process.pid}-${Date.now()}-${processIndex}`)
        const latGcReport = join('/tmp', `bench-server-lat-gc-${process.pid}-${Date.now()}-${processIndex}.json`)
        await mkdir(latHome, { recursive: true })
        const latPort = await freePort()
        const latHandle = await startServer(latHome, latPort, { gcDiagnostics: true, gcReportPath: latGcReport })
        try {
          await waitForInitialize(latHandle.base, performance.now(), latHandle)
          console.log(
            `LATENCY_PROCESS process=${processIndex + 1}/${processCount} trialsAt50=${trialsAt50} lowerLevels=${processIndex === 0}`,
          )
          const part = await measureLoad(latHandle, config, latGcReport, {
            includeLowerLevels: processIndex === 0,
            trialsAt50,
          })
          if (processIndex === 0) {
            toolsList = part.toolsList
            rssAfter100CallsMb = part.rssAfter100CallsMb
          }
          rssAfterAllCallsMb = Math.max(rssAfterAllCallsMb, part.rssAfterAllCallsMb)
          for (const detail of part.latencyDetail) {
            const existing = latencyDetail.find((entry) => entry.concurrency === detail.concurrency)
            if (existing) existing.trials.push(...detail.trials)
            else latencyDetail.push({ ...detail, trials: [...detail.trials] })
          }
        } finally {
          await latHandle.stop()
          await rm(latHome, { recursive: true, force: true })
          await rm(latGcReport, { force: true })
        }
      }
      const latency: LatencyReport[] = latencyDetail
        .slice()
        .sort((a, b) => a.concurrency - b.concurrency)
        .map((detail) => {
          const medianMetric = (pick: (summary: Stats) => number): number =>
            round(medianOf(detail.trials.map(pick)))
          const row: LatencyReport = {
            concurrency: detail.concurrency,
            calls: config.callsPerLevel,
            trials: detail.trials.length,
            warmupCalls: detail.warmupCalls,
            trialP95Ms: detail.trials.map((trial) => trial.p95Ms),
            p50Ms: medianMetric((trial) => trial.p50Ms),
            p95Ms: medianMetric((trial) => trial.p95Ms),
            p99Ms: medianMetric((trial) => trial.p99Ms),
            meanMs: medianMetric((trial) => trial.meanMs),
            maxMs: medianMetric((trial) => trial.maxMs),
          }
          console.log(
            `LATENCY conc=${String(row.concurrency).padStart(2)} calls=${config.callsPerLevel}/trial trials=${row.trials}${row.concurrency === 50 && processCount > 1 ? ` processes=${processCount}` : ''} median p50=${row.p50Ms.toFixed(1)} p95=${row.p95Ms.toFixed(1)} p99=${row.p99Ms.toFixed(1)} max=${row.maxMs.toFixed(1)} (p95 trials: ${row.trialP95Ms.join(', ')} ms)`,
          )
          return row
        })
      load = { toolsList, latency, rssAfter100CallsMb, rssAfterAllCallsMb }
    }
  } finally {
    if (first) {
      await first.server.stop()
      await rm(first.home, { recursive: true, force: true })
    }
  }
  if (!load) throw new Error('load measurements did not run')
  const rss100Samples = await sampleRssAfter100Calls(config, startupGate ? 'gate' : 'bench')

  const coldStats = stats(coldSamples)
  const run: BenchRun = {
    generatedAt: new Date().toISOString(),
    environment: {
      node: process.version,
      platform: platform(),
      release: release(),
      arch: process.arch,
      cpus: cpus().length,
      totalMemMb: Math.round(totalmem() / 1024 / 1024),
    },
    methodology: {
      command: 'npx tsx scripts/bench-server.mts',
      protocol: LEGACY_PROTOCOL,
      profile: 'full',
      tool: BENCH_TOOL,
      arguments: BENCH_ARGS,
      coldStart: `${COLD_START_WARMUP_RUNS} excluded warm-up process, then ${config.coldStartRuns} fresh child processes from spawn to first successful initialize response; median`,

      memory: 'child process RSS from /proc/<pid>/status (fallback ps); after initialize, after the first tools/call, after the first 100 calls, after all calls',
      latency: `at least ${config.warmupCalls} warm-up calls per concurrency level (and at least two per concurrent client) excluded; ${config.trialsPerLevel} trials of ${config.callsPerLevel} calls at 50 clients split across ${config.latencyProcesses ?? 1} fresh latency server processes and ${Math.min(config.trialsPerLevel, 5)} at 1 and 10 clients in the first process; explicit server gc() before each trial outside the measured window; nearest-rank p50/p95/p99 per trial and median across trials; thresholds apply to the median p95 at 50 clients`,
      toolsList: `${config.toolsListRuns} runs per profile, median`,
      callsPerLevel: config.callsPerLevel,
      trialsPerLevel: config.trialsPerLevel,
      latencyProcesses: config.latencyProcesses ?? 1,
      warmupCalls: config.warmupCalls,
      coldStartRuns: config.coldStartRuns,
      coldStartWarmupRuns: COLD_START_WARMUP_RUNS,
      memorySamples: config.memorySamples,
      toolsListRuns: config.toolsListRuns,
      gcBeforeTrials: config.gcBeforeTrials !== false,
    },
    coldStartMs: coldStats.medianMs,
    coldStartSamplesMs: coldSamples.map((value) => round(value)),
    rssAfterStartMb: round(percentile([...rssStartSamples].sort((a, b) => a - b), 50)),
    rssAfterStartSamplesMb: rssStartSamples.map((value) => round(value)),
    rssAfterFirstToolCallMb: round(
      percentile([...rssFirstToolCallSamples].sort((a, b) => a - b), 50),
    ),
    rssAfterFirstToolCallSamplesMb: rssFirstToolCallSamples.map((value) => round(value)),
    rssAfter100CallsMb: round(medianOf(rss100Samples)),
    rssAfter100CallsSamplesMb: rss100Samples.map((value) => round(value)),
    rssAfterAllCallsMb: load.rssAfterAllCallsMb,
    toolsList: load.toolsList,
    latency: load.latency,
  }

  if (startupGate) {
    const diagnostics: StartupGateDiagnostics = {
      generatedAt: run.generatedAt,
      node: run.environment.node,
      platform: run.environment.platform,
      release: run.environment.release,
      arch: run.environment.arch,
      cpus: run.environment.cpus,
      samples: config.coldStartRuns,
      metrics: {
        coldStartMs: spreadOf(coldSamples),
        rssAfterStartMb: spreadOf(rssStartSamples),
        rssAfterStartGcMb: spreadOf(rssStartGcSamples),
        rssAfterFirstToolCallMb: spreadOf(rssFirstToolCallSamples),
      },
      rssAfter100CallsMb: spreadOf(rss100Samples),
    }
    run.startupGateDiagnostics = diagnostics
    run.rssAfterStartGcMb = diagnostics.metrics.rssAfterStartGcMb.median
    run.rssAfterStartGcSamplesMb = diagnostics.metrics.rssAfterStartGcMb.values
  }

  const p95At50 = load.latency.find((entry) => entry.concurrency === 50)?.p95Ms ?? 0
  const checks: ThresholdCheck[] = [
    { metric: 'coldStartMs', actual: run.coldStartMs, limit: config.thresholds.coldStartMs, ok: run.coldStartMs <= config.thresholds.coldStartMs },
    { metric: 'rssAfterStartMb', actual: run.rssAfterStartMb, limit: config.thresholds.rssAfterStartMb, ok: run.rssAfterStartMb <= config.thresholds.rssAfterStartMb },
    { metric: 'rssAfterFirstToolCallMb', actual: run.rssAfterFirstToolCallMb ?? 0, limit: config.thresholds.rssAfter100CallsMb, ok: (run.rssAfterFirstToolCallMb ?? 0) <= config.thresholds.rssAfter100CallsMb },
    { metric: 'rssAfter100CallsMb', actual: run.rssAfter100CallsMb, limit: config.thresholds.rssAfter100CallsMb, ok: run.rssAfter100CallsMb <= config.thresholds.rssAfter100CallsMb },
  ]
  if (!startupGate) {
    checks.push({ metric: 'callP95Ms', actual: p95At50, limit: config.thresholds.callP95Ms, ok: p95At50 <= config.thresholds.callP95Ms })
  }

  let baseline: BenchRun | null = null
  if (existsSync(baselinePath)) {
    baseline = JSON.parse(await readFile(baselinePath, 'utf8')) as BenchRun
  }
  const baselineP95At50 = baseline?.latency.find((entry) => entry.concurrency === 50)?.p95Ms
  // The regression check only blocks when the baseline was measured the same way
  // on the same kind of machine; otherwise the percentage is printed and recorded
  // with the reason it cannot block (see scripts/lib/bench-regression.mts).
  const regression = !startupGate && baselineP95At50 && baselineP95At50 > 0
    ? compareRegression({
        currentP95Ms: p95At50,
        baselineP95Ms: baselineP95At50,
        limitPct: config.thresholds.maxP95RegressionPct,
        currentEnvironment: {
          node: process.version,
          platform: run.environment.platform,
          release: run.environment.release,
          arch: run.environment.arch,
          cpus: run.environment.cpus,
          totalMemMb: run.environment.totalMemMb,
        },
        baselineEnvironment: baseline?.environment,
        currentMethodology: {
          callsPerLevel: config.callsPerLevel,
          trialsPerLevel: config.trialsPerLevel,
          latencyProcesses: config.latencyProcesses ?? 1,
          warmupCalls: config.warmupCalls,
        },
        baselineMethodology: {
          callsPerLevel: baseline?.methodology.callsPerLevel,
          trialsPerLevel: baseline?.methodology.trialsPerLevel,
          latencyProcesses: baseline?.methodology.latencyProcesses,
          warmupCalls: baseline?.methodology.warmupCalls,
        },
      })
    : null
  if (regression) {
    checks.push({
      metric: 'callP95RegressionPct',
      actual: regression.actualPct,
      limit: config.thresholds.maxP95RegressionPct,
      ok: regression.ok,
      note: regression.note,
    })
  }

  const gateChecks = gateConfig ? evaluateStartupGate(run, gateConfig) : []

  // R289 / T77: one small machine-readable report per gate with the samples,
  // min/median/max, spread, limit and run id for every measured number.
  const p95TrialsAt50 = load.latency.find((entry) => entry.concurrency === 50)?.trialP95Ms ?? []
  const timingMetrics: TimingMetricReport[] = []
  if (startupGate && gateConfig) {
    const gateCheck = (metric: string) => gateChecks.find((check) => check.metric === metric)
    const gated = (metric: string, samples: number[], aggregate: string, note?: string): TimingMetricReport => {
      const check = gateCheck(metric)
      const actual = metric === 'coldStartMs' ? run.coldStartMs : metric === 'rssAfterStartMb' ? run.rssAfterStartMb : run.rssAfter100CallsMb
      return timingMetricReport({
        metric,
        unit: metric === 'coldStartMs' ? 'ms' : 'MB',
        value: actual,
        limit: check?.limit ?? null,
        ok: check?.ok ?? null,
        warning: check?.warning,
        aggregate,
        samples,
        note,
      })
    }
    timingMetrics.push(
      gated('coldStartMs', coldSamples, `median of ${config.coldStartRuns} fresh processes`),
      gated('rssAfterStartMb', rssStartSamples, `median of ${config.coldStartRuns} fresh processes after initialize`),
      gated(
        'rssAfter100CallsMb',
        rss100Samples,
        `median of ${config.memorySamples} fresh processes after ${RSS100_WARMUP_CALLS} warm-up calls and 100 memory_list calls`,
      ),
    )
    if (run.rssAfterStartGcMb !== undefined) {
      timingMetrics.push(
        timingMetricReport({
          metric: 'rssAfterStartGcMb',
          unit: 'MB',
          value: run.rssAfterStartGcMb,
          limit: null,
          ok: null,
          aggregate: `median of ${config.coldStartRuns} fresh processes after forced GC`,
          samples: rssStartGcSamples,
          note: 'diagnostic only; no gate threshold',
        }),
      )
    }
    timingMetrics.push(
      timingMetricReport({
        metric: 'rssAfterFirstToolCallMb',
        unit: 'MB',
        value: run.rssAfterFirstToolCallMb ?? 0,
        limit: null,
        ok: null,
        aggregate: `median of ${config.coldStartRuns} fresh processes after the first tools/call`,
        samples: rssFirstToolCallSamples,
        note: 'diagnostic only; no gate threshold',
      }),
    )
  } else {
    const benchCheck = (metric: string) => checks.find((check) => check.metric === metric)
    const benchMetric = (
      metric: string,
      unit: string,
      value: number,
      samples: number[],
      aggregate: string,
      extra: { samplesUnit?: string; note?: string; baselineP95Ms?: number; limit?: number } = {},
    ): TimingMetricReport => {
      const check = benchCheck(metric)
      return timingMetricReport({
        metric,
        unit,
        value,
        limit: check?.limit ?? extra.limit ?? null,
        ok: check?.ok ?? null,
        aggregate,
        samples,
        samplesUnit: extra.samplesUnit,
        note: extra.note,
        baselineP95Ms: extra.baselineP95Ms,
      })
    }
    timingMetrics.push(
      benchMetric('coldStartMs', 'ms', run.coldStartMs, coldSamples, `median of ${config.coldStartRuns} fresh processes`),
      benchMetric('rssAfterStartMb', 'MB', run.rssAfterStartMb, rssStartSamples, `median of ${config.coldStartRuns} fresh processes after initialize`),
      benchMetric(
        'rssAfterFirstToolCallMb',
        'MB',
        run.rssAfterFirstToolCallMb ?? 0,
        rssFirstToolCallSamples,
        `median of ${config.coldStartRuns} fresh processes after the first tools/call`,
        { note: 'uses the rssAfter100CallsMb limit' },
      ),
      benchMetric(
        'rssAfter100CallsMb',
        'MB',
        run.rssAfter100CallsMb,
        rss100Samples,
        `median of ${config.memorySamples} fresh processes after ${RSS100_WARMUP_CALLS} warm-up calls and 100 memory_list calls`,
      ),
      benchMetric(
        'callP95Ms',
        'ms',
        p95At50,
        p95TrialsAt50,
        `median of ${config.trialsPerLevel} trial p95 values at 50 clients (${config.latencyProcesses ?? 1} fresh processes)`,
        { note: `at least ${config.warmupCalls} warm-up calls per level (and at least two per concurrent client) excluded; each trial is ${config.callsPerLevel} calls; nearest-rank p95 per trial; each latency process is short-lived and fresh` },
      ),
    )
    const regressionCheck = benchCheck('callP95RegressionPct')
    if (regressionCheck && baselineP95At50) {
      timingMetrics.push(
        timingMetricReport({
          metric: 'callP95RegressionPct',
          unit: '%',
          samplesUnit: 'ms',
          value: regressionCheck.actual,
          limit: regressionCheck.limit,
          ok: regressionCheck.ok,
          aggregate: 'percent change of the median p95 at 50 clients from startup-baseline.json; samples are trial p95 values in ms',
          samples: p95TrialsAt50,
          baselineP95Ms: baselineP95At50,
          note: regressionCheck.note ?? `limit ${regressionCheck.limit}% above baseline p95 ${baselineP95At50} ms`,
        }),
      )
    }
  }
  const timingReport: TimingGateReport = {
    schemaVersion: 1,
    gate: startupGate ? 'startup-memory-gate' : 'server-bench',
    generatedAt: run.generatedAt,
    runId: gateRunId(),
    runAttempt: process.env.GITHUB_RUN_ATTEMPT ? Number.parseInt(process.env.GITHUB_RUN_ATTEMPT, 10) : null,
    job: process.env.GITHUB_JOB ?? null,
    workflow: process.env.GITHUB_WORKFLOW ?? null,
    commit: process.env.GITHUB_SHA ?? null,
    node: run.environment.node,
    machine: {
      platform: run.environment.platform,
      release: run.environment.release,
      arch: run.environment.arch,
      cpus: run.environment.cpus,
      totalMemMb: run.environment.totalMemMb,
    },
    samplePolicy: startupGate
      ? `coldStartMs and rssAfterStartMb: ${COLD_START_WARMUP_RUNS} excluded warm-up process, then median of ${config.coldStartRuns} fresh processes; rssAfter100CallsMb: median of ${config.memorySamples} fresh processes after ${RSS100_WARMUP_CALLS} warm-up calls and 100 memory_list calls; RSS after GC and after the first tools/call: diagnostic only. No threshold changed.`
      : `coldStartMs: ${COLD_START_WARMUP_RUNS} excluded warm-up process, then median of ${config.coldStartRuns} fresh processes with production flags; the latency series uses ${config.latencyProcesses ?? 1} fresh short-lived processes with --expose-gc; rssAfterStartMb and rssAfterFirstToolCallMb: median of those runs; rssAfter100CallsMb: median of ${config.memorySamples} fresh processes after ${RSS100_WARMUP_CALLS} warm-up calls and 100 memory_list calls; call p95: at least ${config.warmupCalls} warm-up calls per concurrency level (and at least two per concurrent client) excluded, explicit server gc() before each trial outside the measured window, ${config.trialsPerLevel} trials of ${config.callsPerLevel} calls at 50 clients split across ${config.latencyProcesses ?? 1} fresh processes (${Math.min(config.trialsPerLevel, 5)} at 1 and 10 clients in the first process), nearest-rank p95 per trial, median of all ${config.trialsPerLevel} trials at 50 clients; callP95RegressionPct compares that median with startup-baseline.json. No threshold changed.`,
    thresholdsSource: startupGate
      ? 'scripts/startup-gate-config.json'
      : 'scripts/bench-server-config.json (regression baseline: docs/proof-agent-ux/startup-baseline.json)',
    metrics: timingMetrics,
  }
  const reportOverride = argValue('report')
  const timingReportPath = reportOverride
    ? isAbsolute(reportOverride)
      ? reportOverride
      : resolve(consoleRoot, reportOverride)
    : startupGate
      ? timingStartupGateReportPath
      : timingServerBenchReportPath
  const timingMetricLines = timingReport.metrics.map(
    (metric) =>
      `TIMING_METRIC gate=${timingReport.gate} metric=${metric.metric} samples=${metric.sampleCount} min=${metric.min} median=${metric.median} p95=${metric.p95} max=${metric.max} spread=${metric.spread} stdev=${metric.stdev} value=${metric.value}${metric.samplesUnit ? ` samplesUnit=${metric.samplesUnit}` : ''} limit=${metric.limit ?? 'none'} ok=${metric.ok === null ? 'diagnostic' : metric.ok ? 'PASS' : 'FAIL'} runId=${timingReport.runId}`,
  )
  for (const line of timingMetricLines) console.log(line)
  const timingReportLine = `TIMING_REPORT gate=${timingReport.gate} runId=${timingReport.runId} path=${timingReportPath}`
  if (startupGate || !noWrite || reportOverride !== null) {
    await mkdir(dirname(timingReportPath), { recursive: true })
    await writeFile(timingReportPath, `${JSON.stringify(timingReport, null, 2)}\n`, 'utf8')
    console.log(timingReportLine)
  }
  // R289: write the spread lines straight to the job summary so a red run
  // shows its samples without a workflow change. In GitHub Actions
  // GITHUB_STEP_SUMMARY is set; outside CI this does nothing.
  const summaryFile = process.env.GITHUB_STEP_SUMMARY
  if (summaryFile) {
    const timingRunLabel = startupGate ? 'Server startup and memory gate' : 'Server speed and memory'
    const machine = timingReport.machine
    const section = [
      `### ${timingRunLabel} timing spread (run ${timingReport.runId})`,
      `- Node: \`${timingReport.node}\`, commit: \`${timingReport.commit ?? 'local'}\`, job: \`${timingReport.job ?? 'local'}\`, machine: ${machine.platform} ${machine.release} ${machine.arch}, ${machine.cpus} CPUs, ${machine.totalMemMb} MB`,
      '```',
      ...timingMetricLines,
      timingReportLine,
      '```',
      '',
    ].join('\n')
    await appendFile(summaryFile, section, 'utf8')
    console.log(`TIMING_SUMMARY file=${summaryFile} gate=${timingReport.gate} runId=${timingReport.runId}`)
  }

  console.log(
    `BENCH cold=${run.coldStartMs.toFixed(1)}ms rssStart=${run.rssAfterStartMb.toFixed(1)}MB rssFirst=${(run.rssAfterFirstToolCallMb ?? 0).toFixed(1)}MB rss100=${run.rssAfter100CallsMb.toFixed(1)}MB rssAll=${run.rssAfterAllCallsMb.toFixed(1)}MB median_p95@50=${p95At50.toFixed(1)}ms (median of ${config.trialsPerLevel} trials across ${config.latencyProcesses ?? 1} fresh processes, ${config.callsPerLevel} calls each, at least ${config.warmupCalls} warm-up calls/level excluded)`,
  )
  for (const check of checks) {
    const scope = check.metric === 'callP95Ms' || check.metric === 'callP95RegressionPct' ? ` [median of ${config.trialsPerLevel} trials]` : ''
    const note = check.note ? ` — ${check.note}` : ''
    console.log(`${check.ok ? 'PASS' : 'FAIL'} threshold ${check.metric}=${check.actual} (limit ${check.limit})${scope}${note}`)
    if (check.metric === 'callP95RegressionPct' && check.note && process.env.GITHUB_ACTIONS === 'true') {
      console.log(`::warning title=Regression limit not enforced::${check.note}`)
    }
  }

  if (gateConfig) {
    if (run.startupGateDiagnostics) {
      const diagnostics = run.startupGateDiagnostics
      console.log(
        `STARTUP_GATE_NODE version=${diagnostics.node} platform=${diagnostics.platform} arch=${diagnostics.arch} cpus=${diagnostics.cpus} samples=${diagnostics.samples}`,
      )
      for (const [name, metric] of Object.entries(diagnostics.metrics)) {
        console.log(
          `STARTUP_GATE_STATS ${name} samples=${metric.samples} min=${metric.min} median=${metric.median} max=${metric.max} stdev=${metric.stdev} values=[${metric.values.join(', ')}]`,
        )
      }
      const rss100 = diagnostics.rssAfter100CallsMb
      console.log(
        `STARTUP_GATE_STATS rssAfter100CallsMb samples=${rss100.samples} min=${rss100.min} median=${rss100.median} max=${rss100.max} stdev=${rss100.stdev} values=[${rss100.values.join(', ')}]`,
      )
      const gcMetric = diagnostics.metrics.rssAfterStartGcMb
      console.log(
        `STARTUP_GATE_RSS_AFTER_GC samples=${gcMetric.samples} min=${gcMetric.min} median=${gcMetric.median} max=${gcMetric.max} stdev=${gcMetric.stdev} heapUsedMedian=${round(medianOf(rssStartGcHeapSamples))} externalMedian=${round(medianOf(rssStartGcExternalSamples))}`,
      )
    }
    for (const check of gateChecks) {
      const base = `${check.metric}=${check.actual.toFixed(2)} (limit ${check.limit})`
      if (!check.ok) {
        console.log(`FAIL startup-gate ${base}`)
      } else if (check.warning) {
        const line = `WARN startup-gate ${base} within ${gateConfig.warnWithinPct}% of threshold`
        console.log(line)
        if (process.env.GITHUB_ACTIONS === 'true') {
          console.log(`::warning title=Startup gate near threshold::${line}`)
        }
      } else {
        console.log(`PASS startup-gate ${base}`)
      }
    }
  }

  const memoryReport = existsSync(memoryLoadJsonPath)
    ? (JSON.parse(await readFile(memoryLoadJsonPath, 'utf8')) as MemoryLoadReport)
    : null
  if (memoryReport) run.memoryLoad = memoryReport

  if (!noWrite) {
    await mkdir(proofDir, { recursive: true })
    const markdown = renderMarkdown(run, baseline, checks, memoryReport ? renderMemorySection(memoryReport) : null)
    await writeFile(outputJsonPath, `${JSON.stringify({ ...run, thresholds: config.thresholds, checks }, null, 2)}\n`, 'utf8')
    await writeFile(outputMdPath, markdown, 'utf8')
    if (writeBaseline) {
      await writeFile(baselinePath, `${JSON.stringify(run, null, 2)}\n`, 'utf8')
      console.log(`WROTE baseline ${baselinePath}`)
    }
    console.log(`WROTE ${outputJsonPath}`)
    console.log(`WROTE ${outputMdPath}`)
  }

  if (jsonMode) {
    const payload = {
      schemaVersion: timingReport.schemaVersion,
      gate: timingReport.gate,
      generatedAt: timingReport.generatedAt,
      runId: timingReport.runId,
      node: timingReport.node,
      machine: timingReport.machine,
      samplePolicy: timingReport.samplePolicy,
      thresholdsSource: timingReport.thresholdsSource,
      metrics: timingReport.metrics,
      checks: [...checks, ...gateChecks],
    }
    process.stdout.write(`${JSON.stringify(payload)}\n`)
  }
  if (checks.some((check) => !check.ok) || gateChecks.some((check) => !check.ok)) {
    process.exitCode = 1
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.stack ?? error.message : String(error))
  process.exitCode = 1
})
