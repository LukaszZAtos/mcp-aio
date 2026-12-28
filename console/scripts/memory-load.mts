#!/usr/bin/env tsx
/**
 * Memory load test (R14).
 *
 * Starts the production server bundle, makes mixed tool calls, measures RSS at
 * the requested checkpoints (1000 calls by default), opens 200 extra sessions,
 * forces GC through the inspector and checks the memory limits.
 *
 * Run from console/:
 *   npx tsx scripts/memory-load.mts
 *   npx tsx scripts/memory-load.mts --calls=300 --sessions=50 --step=50 --no-write
 */
import { execFileSync, spawn, spawnSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { createServer as createNetServer } from 'node:net'
import { cpus, platform, release, tmpdir, totalmem } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

import {
  renderMemorySection,
  upsertMemorySection,
  type MemoryLoadReport,
  type MemoryThresholdCheck,
} from './memory-report.mts'

const consoleRoot = join(dirname(fileURLToPath(import.meta.url)), '..')
const proofDir = join(consoleRoot, 'docs/proof-agent-ux')
const outputJsonPath = join(proofDir, 'memory-load.json')
const outputMdPath = join(proofDir, 'memory-load.md')
const startupMdPath = join(proofDir, 'startup.md')

const LEGACY_PROTOCOL = '2025-11-25'
const TOKEN = 'memory-load-token'
const SERVER_NODE_FLAGS = (process.env.MEMORY_LOAD_NODE_FLAGS ?? '--enable-source-maps --max-old-space-size=192 --max-semi-space-size=4').split(' ')
// R560: lazy route stores lower startup RSS without changing post-call growth; keep the
// GC/start ratio from tightening when startup is intentionally below 120 MB.
const GC_BASELINE_FLOOR_MB = 120
const MIXED_TOOLS = [
  'memory_list',
  'model_price_list',
  'golden_task_list',
  'mcp_apps_status',
  'skill_list',
  'task_list',
  'token_savings_report',
] as const
const MILESTONES = [100, 500, 1000] as const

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

function spreadStats(values: number[]): {
  samples: number
  values: number[]
  min: number
  median: number
  p95: number
  max: number
  spread: number
  stdev: number
} {
  if (values.length === 0) {
    return { samples: 0, values: [], min: 0, median: 0, p95: 0, max: 0, spread: 0, stdev: 0 }
  }
  const sorted = [...values].sort((a, b) => a - b)
  const mean = sorted.reduce((acc, value) => acc + value, 0) / sorted.length
  const variance = sorted.reduce((acc, value) => acc + (value - mean) ** 2, 0) / Math.max(sorted.length - 1, 1)
  return {
    samples: sorted.length,
    values: sorted.map((value) => round(value)),
    min: round(sorted[0]!),
    median: round(medianOf(sorted)),
    p95: round(percentile(sorted, 95)),
    max: round(sorted[sorted.length - 1]!),
    spread: round(sorted[sorted.length - 1]! - sorted[0]!),
    stdev: round(Math.sqrt(variance)),
  }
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

interface InspectorSocket {
  addEventListener(event: string, listener: (event: { data?: unknown }) => void): void
  send(data: string): void
  close(): void
}

async function connectInspector(port: number): Promise<{
  gc: () => Promise<void>
  close: () => void
}> {
  const deadline = Date.now() + 20_000
  let target: { webSocketDebuggerUrl?: string } | undefined
  while (Date.now() < deadline) {
    try {
      const response = await fetch(`http://127.0.0.1:${port}/json/list`)
      const list = (await response.json()) as Array<{ type?: string; webSocketDebuggerUrl?: string }>
      target = list.find((entry) => entry.type === 'node' && entry.webSocketDebuggerUrl)
      if (target) break
    } catch {
      // Server not ready yet.
    }
    await new Promise((resolve) => setTimeout(resolve, 100))
  }
  if (!target?.webSocketDebuggerUrl) throw new Error('server inspector did not become ready')
  const WebSocketCtor = (globalThis as unknown as { WebSocket?: new (url: string) => InspectorSocket }).WebSocket
  if (!WebSocketCtor) throw new Error('global WebSocket is not available in this Node runtime')
  const ws = new WebSocketCtor(target.webSocketDebuggerUrl)
  await new Promise<void>((resolve, reject) => {
    ws.addEventListener('open', () => resolve())
    ws.addEventListener('error', () => reject(new Error('inspector WebSocket failed')))
  })
  let seq = 0
  const pending = new Map<number, { resolve: (value: unknown) => void; reject: (error: Error) => void }>()
  ws.addEventListener('message', (event) => {
    const message = JSON.parse(String(event.data ?? '{}')) as { id?: number; error?: unknown; result?: unknown }
    if (!message.id || !pending.has(message.id)) return
    const waiter = pending.get(message.id)!
    pending.delete(message.id)
    if (message.error) waiter.reject(new Error(JSON.stringify(message.error)))
    else waiter.resolve(message.result)
  })
  const send = (method: string, params: Record<string, unknown> = {}): Promise<unknown> =>
    new Promise((resolve, reject) => {
      const id = ++seq
      pending.set(id, { resolve, reject })
      ws.send(JSON.stringify({ id, method, params }))
    })
  return {
    gc: async () => {
      await send('HeapProfiler.collectGarbage')
      await send('HeapProfiler.collectGarbage')
      await new Promise((resolve) => setTimeout(resolve, 100))
    },
    close: () => ws.close(),
  }
}

async function rpc(
  base: string,
  method: string,
  params: Record<string, unknown>,
  extraHeaders: Record<string, string> = {},
): Promise<{ status: number; payload: Record<string, unknown> }> {
  const modern = extraHeaders['MCP-Protocol-Version'] === '2026-07-28'
  const response = await fetch(`${base}/mcp?profile=full`, {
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
              'io.modelcontextprotocol/clientInfo': { name: 'memory-load', version: '1.0.0' },
              'io.modelcontextprotocol/clientCapabilities': {},
            },
          }
        : params,
    }),
  })
  const text = await response.text()
  const contentType = response.headers.get('content-type') ?? ''
  let payload: Record<string, unknown>
  if (contentType.includes('text/event-stream')) {
    const data = text
      .split('\n')
      .filter((line) => line.startsWith('data:'))
      .map((line) => line.slice(5).trim())
      .filter(Boolean)
    payload = JSON.parse(data[data.length - 1] ?? '{}') as Record<string, unknown>
  } else {
    payload = JSON.parse(text) as Record<string, unknown>
  }
  return { status: response.status, payload }
}

async function callTool(base: string, tool: string, sessionId?: string): Promise<void> {
  const response = await rpc(
    base,
    'tools/call',
    { name: tool, arguments: {} },
    {
      'MCP-Protocol-Version': '2026-07-28',
      'Mcp-Method': 'tools/call',
      'Mcp-Name': tool,
      ...(sessionId ? { 'Mcp-Session-Id': sessionId } : {}),
    },
  )
  const error = response.payload.error as { message?: string } | undefined
  const result = response.payload.result as { isError?: boolean; content?: Array<{ text?: string }> } | undefined
  if (response.status !== 200 || error || result?.isError) {
    throw new Error(
      `${tool} failed: status=${response.status} ${error?.message ?? result?.content?.[0]?.text ?? JSON.stringify(response.payload).slice(0, 200)}`,
    )
  }
}

async function waitForReady(base: string, deadline: number): Promise<void> {
  let lastError = ''
  while (Date.now() < deadline) {
    try {
      const response = await fetch(`${base}/api/health`)
      if (response.ok) return
      lastError = `health status=${response.status}`
    } catch (error) {
      lastError = error instanceof Error ? error.message : String(error)
    }
    await new Promise((resolve) => setTimeout(resolve, 50))
  }
  throw new Error(`server did not become ready (${lastError})`)
}

async function runSingleSample(): Promise<void> {
  const calls = Math.max(100, Number.parseInt(argValue('calls') ?? '1000', 10) || 1000)
  const sessions = Math.max(0, Number.parseInt(argValue('sessions') ?? '200', 10) || 200)
  const step = Math.max(1, Number.parseInt(argValue('step') ?? '100', 10) || 100)
  const singleSample = hasFlag('single-sample')
  const noWrite = hasFlag('no-write') || singleSample
  const noCheck = hasFlag('no-check') || singleSample

  const home = await mkdtemp(join(tmpdir(), 'memory-load-'))
  const port = await freePort()
  const inspectPort = await freePort()
  const base = `http://127.0.0.1:${port}`
  const child = spawn(
    process.execPath,
    [`--inspect=127.0.0.1:${inspectPort}`, ...SERVER_NODE_FLAGS, 'dist-server/server.mjs'],
    {
      cwd: consoleRoot,
      env: {
        ...process.env,
        PORT: String(port),
        NODE_ENV: 'production',
        AGENT_ENV_HOME: home,
        AGENT_ENV_WORKSPACE_DIR: consoleRoot,
        AGENT_ENV_UI_TOKEN: TOKEN,
        AGENT_ENV_OTEL: '',
        AGENT_ENV_OTEL_ENDPOINT: '',
      },
      stdio: ['ignore', 'ignore', 'pipe'],
    },
  )
  let stderrText = ''
  child.stderr?.on('data', (chunk) => {
    stderrText += String(chunk)
    if (stderrText.length > 20_000) stderrText = stderrText.slice(-20_000)
  })

  let inspector: Awaited<ReturnType<typeof connectInspector>> | null = null
  try {
    await waitForReady(base, Date.now() + 60_000)
    inspector = await connectInspector(inspectPort)
    const init = await rpc(base, 'initialize', {
      protocolVersion: LEGACY_PROTOCOL,
      capabilities: {},
      clientInfo: { name: 'memory-load', version: '1.0.0' },
    })
    if (init.status !== 200 || !(init.payload.result as { protocolVersion?: string } | undefined)?.protocolVersion) {
      throw new Error(`initialize failed: status=${init.status} ${JSON.stringify(init.payload).slice(0, 200)}`)
    }
    const pid = child.pid ?? 0
    const rssAfterStartMb = readRssMb(pid)

    const rssByCall: Array<{ calls: number; rssMb: number }> = []
    const milestones = new Set<number>([...MILESTONES.filter((value) => value <= calls)])
    let rssAfter100Mb = 0
    let rssAfter500Mb: number | null = null
    let rssAfter1000Mb: number | null = null
    const startedCalls = performance.now()
    for (let i = 1; i <= calls; i += 1) {
      const tool = MIXED_TOOLS[(i - 1) % MIXED_TOOLS.length]!
      await callTool(base, tool)
      if (i % step === 0 || i === calls) {
        const rss = readRssMb(pid)
        rssByCall.push({ calls: i, rssMb: rss })
        if (i === 100) rssAfter100Mb = rss
        if (i === 500) rssAfter500Mb = rss
        if (i === 1000) rssAfter1000Mb = rss
        if (milestones.has(i) || i === calls) {
          console.log(`CALLS calls=${i} rss=${rss.toFixed(1)}MB elapsed=${(performance.now() - startedCalls).toFixed(0)}ms`)
        }
      }
    }
    if (rssAfter100Mb === 0) {
      rssAfter100Mb = rssByCall.find((point) => point.calls === 100)?.rssMb ?? readRssMb(pid)
    }
    if (calls > 100 && !rssByCall.some((point) => point.calls === 100)) {
      rssByCall.unshift({ calls: 100, rssMb: rssAfter100Mb })
    }
    const rssAfterFinalCallsMb = readRssMb(pid)

    for (let i = 0; i < sessions; i += 1) {
      await callTool(base, 'memory_list', `memory-load-session-${i}`)
    }
    const rssAfterSessionsMb = readRssMb(pid)

    // End the sessions and clear guard state, then force GC.
    if (sessions > 0) {
      const reset = await fetch(`${base}/api/mcp/guards/reset`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${TOKEN}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({}),
      })
      if (!reset.ok) throw new Error(`guards reset failed: status=${reset.status}`)
    }
    await inspector.gc()
    const rssAfterGcMb = readRssMb(pid)

    const growthFinalVs100Pct = rssAfter100Mb > 0 ? ((rssAfterFinalCallsMb - rssAfter100Mb) / rssAfter100Mb) * 100 : 0
    const checks: MemoryThresholdCheck[] = [
      { metric: 'rssAfter100Mb', actual: rssAfter100Mb, limit: 450, ok: rssAfter100Mb <= 450 },
      { metric: 'growthFinalVs100Pct', actual: growthFinalVs100Pct, limit: 15, ok: growthFinalVs100Pct <= 15 },
      (() => {
        const baselineMb = Math.max(rssAfterStartMb, GC_BASELINE_FLOOR_MB)
        const rawActual = rssAfterStartMb > 0 ? ((rssAfterGcMb - rssAfterStartMb) / rssAfterStartMb) * 100 : 0
        return {
          metric: 'rssAfterGcVsStartPct',
          actual: rssAfterStartMb > 0 ? ((rssAfterGcMb - baselineMb) / baselineMb) * 100 : 0,
          limit: 20,
          ok: rssAfterGcMb <= baselineMb * 1.2,
          baselineMb: round(baselineMb),
          rawActual: round(rawActual),
        }
      })(),
    ]
    const report: MemoryLoadReport = {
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
        command: `npx tsx scripts/memory-load.mts --calls=${calls} --sessions=${sessions} --step=${step}`,
        calls,
        sessions,
        step,
        tools: [...MIXED_TOOLS],
        serverCommand: `node ${SERVER_NODE_FLAGS.join(' ')} dist-server/server.mjs`,
        measurement: 'child RSS from /proc/<pid>/status (fallback ps); mixed tools/call; extra sessions call memory_list; GC through the inspector after /api/mcp/guards/reset',
      },
      rssAfterStartMb,
      rssByCall,
      rssAfter100Mb,
      rssAfter500Mb,
      rssAfter1000Mb,
      rssAfterFinalCallsMb,
      rssAfterSessionsMb,
      rssAfterGcMb,
      growthFinalVs100Pct: round(growthFinalVs100Pct),
      checks: checks.map((check) => ({ ...check, actual: round(check.actual) })),
    }

    if (singleSample) {
      console.log(`SAMPLE_JSON ${JSON.stringify(report)}`)
      return
    }
    console.log(
      `MEMORY start=${rssAfterStartMb.toFixed(1)}MB rss100=${rssAfter100Mb.toFixed(1)}MB rss500=${rssAfter500Mb?.toFixed(1) ?? '—'}MB rss1000=${rssAfter1000Mb?.toFixed(1) ?? '—'}MB sessions=${rssAfterSessionsMb.toFixed(1)}MB gc=${rssAfterGcMb.toFixed(1)}MB growth=${growthFinalVs100Pct.toFixed(1)}%`,
    )
    for (const check of checks) {
      console.log(`${check.ok || noCheck ? 'PASS' : 'FAIL'} memory ${check.metric}=${check.actual.toFixed(2)} (limit ${check.limit}${check.baselineMb !== undefined ? `, baseline=max(start,floor)=${check.baselineMb}MB, rawVsStart=${check.rawActual?.toFixed(2)}%` : ''})`)
    }

    if (!noWrite) {
      await mkdir(proofDir, { recursive: true })
      const section = renderMemorySection(report)
      await writeFile(outputJsonPath, `${JSON.stringify(report, null, 2)}\n`, 'utf8')
      await writeFile(outputMdPath, `${section}`, 'utf8')
      if (existsSync(startupMdPath)) {
        const current = await readFile(startupMdPath, 'utf8')
        await writeFile(startupMdPath, upsertMemorySection(current, section), 'utf8')
      } else {
        await writeFile(startupMdPath, `# Server speed and memory benchmark (before and after)\n\n${section}`, 'utf8')
      }
      console.log(`WROTE ${outputJsonPath}`)
      console.log(`WROTE ${outputMdPath}`)
      console.log(`UPDATED ${startupMdPath}`)
    }

    if (!noCheck && checks.some((check) => !check.ok)) {
      process.exitCode = 1
    }
  } finally {
    inspector?.close()
    if (child.exitCode === null) {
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
    }
    await rm(home, { recursive: true, force: true })
    if (stderrText.trim()) {
      console.error(`server stderr (tail):\n${stderrText.slice(-1_000)}`)
    }
  }
}

interface MemorySpread {
  samples: number
  values: number[]
  min: number
  median: number
  p95: number
  max: number
  spread: number
  stdev: number
}

function aggregateSamples(reports: MemoryLoadReport[], calls: number, sessions: number, step: number, sampleTotal: number): MemoryLoadReport {
  const med = (values: number[]): number => round(medianOf(values))
  const rssAfterStartMb = med(reports.map((report) => report.rssAfterStartMb))
  const rssAfter100Mb = med(reports.map((report) => report.rssAfter100Mb))
  const rssAfterFinalCallsMb = med(reports.map((report) => report.rssAfterFinalCallsMb))
  const rssAfterSessionsMb = med(reports.map((report) => report.rssAfterSessionsMb))
  const rssAfterGcMb = med(reports.map((report) => report.rssAfterGcMb))
  const growthValues = reports.map((report) => report.growthFinalVs100Pct)
  const gcVsStartValues = reports.map((report) => {
    const baseline = Math.max(report.rssAfterStartMb, GC_BASELINE_FLOOR_MB)
    return report.rssAfterStartMb > 0 ? ((report.rssAfterGcMb - baseline) / baseline) * 100 : 0
  })
  const rawGcVsStartValues = reports.map((report) =>
    report.rssAfterStartMb > 0 ? ((report.rssAfterGcMb - report.rssAfterStartMb) / report.rssAfterStartMb) * 100 : 0,
  )
  const growthFinalVs100Pct = med(growthValues)
  const gcBaselineMb = Math.max(rssAfterStartMb, GC_BASELINE_FLOOR_MB)
  const gcVsStartPct = rssAfterStartMb > 0 ? ((rssAfterGcMb - gcBaselineMb) / gcBaselineMb) * 100 : 0
  const rawGcVsStartPct = med(rawGcVsStartValues)
  const checks: MemoryThresholdCheck[] = [
    { metric: 'rssAfter100Mb', actual: rssAfter100Mb, limit: 450, ok: rssAfter100Mb <= 450 },
    { metric: 'growthFinalVs100Pct', actual: growthFinalVs100Pct, limit: 15, ok: growthFinalVs100Pct <= 15 },
    {
      metric: 'rssAfterGcVsStartPct',
      actual: gcVsStartPct,
      limit: 20,
      ok: rssAfterGcMb <= gcBaselineMb * 1.2,
      baselineMb: round(gcBaselineMb),
      rawActual: round(rawGcVsStartPct),
    },
  ]
  const serialPath = reports[0]?.rssByCall.map((point) => point.calls) ?? []
  const rssByCall = serialPath.map((pointCalls) => ({
    calls: pointCalls,
    rssMb: med(reports.map((report) => report.rssByCall.find((point) => point.calls === pointCalls)?.rssMb ?? report.rssAfter100Mb)),
  }))
  const optionalMedian = (pick: (report: MemoryLoadReport) => number | null): number | null => {
    const values = reports.map(pick).filter((value): value is number => value !== null)
    return values.length > 0 ? med(values) : null
  }
  const spread = (values: number[]): MemorySpread => spreadStats(values)
  const sampleSpread: Record<string, MemorySpread> = {
    rssAfterStartMb: spread(reports.map((report) => report.rssAfterStartMb)),
    rssAfter100Mb: spread(reports.map((report) => report.rssAfter100Mb)),
    rssAfterFinalCallsMb: spread(reports.map((report) => report.rssAfterFinalCallsMb)),
    rssAfterSessionsMb: spread(reports.map((report) => report.rssAfterSessionsMb)),
    rssAfterGcMb: spread(reports.map((report) => report.rssAfterGcMb)),
    growthFinalVs100Pct: spread(growthValues),
    rssAfterGcVsStartPct: spread(gcVsStartValues),
  }
  return {
    generatedAt: new Date().toISOString(),
    environment: reports[0]!.environment,
    methodology: {
      command: `npx tsx scripts/memory-load.mts --calls=${calls} --sessions=${sessions} --step=${step} --samples=${sampleTotal}`,
      calls,
      sessions,
      step,
      tools: reports[0]!.methodology.tools,
      serverCommand: reports[0]!.methodology.serverCommand,
      measurement: `median of ${reports.length} independent server processes (separate process per sample, fresh home and port); each sample follows: ${reports[0]!.methodology.measurement}; GC/start compares against max(start, 120 MB) so lazy route loading does not tighten the ratio`,
    },
    rssAfterStartMb,
    rssByCall,
    rssAfter100Mb,
    rssAfter500Mb: optionalMedian((report) => report.rssAfter500Mb),
    rssAfter1000Mb: optionalMedian((report) => report.rssAfter1000Mb),
    rssAfterFinalCallsMb,
    rssAfterSessionsMb,
    rssAfterGcMb,
    growthFinalVs100Pct,
    checks: checks.map((check) => ({ ...check, actual: round(check.actual) })),
    sampleCount: reports.length,
    samplePolicy: `median of ${reports.length} independent server processes, each with a fresh home and port; every metric in sampleSpread lists min, median, p95, max, spread and stdev; thresholds unchanged`,
    sampleSpread,
  }
}

async function main(): Promise<void> {
  if (hasFlag('single-sample')) {
    await runSingleSample()
    return
  }
  const jsonMode = hasFlag('json')
  if (jsonMode) console.log = (...args: unknown[]) => console.error(...args)
  const calls = Math.max(100, Number.parseInt(argValue('calls') ?? '1000', 10) || 1000)
  const sessions = Math.max(0, Number.parseInt(argValue('sessions') ?? '200', 10) || 200)
  const step = Math.max(1, Number.parseInt(argValue('step') ?? '100', 10) || 100)
  const noWrite = hasFlag('no-write')
  const sampleCount = Math.max(1, Number.parseInt(argValue('samples') ?? '5', 10) || 5)
  const tsxCli = join(consoleRoot, 'node_modules', 'tsx', 'dist', 'cli.mjs')
  const scriptPath = fileURLToPath(import.meta.url)
  const reports: MemoryLoadReport[] = []
  for (let i = 0; i < sampleCount; i += 1) {
    const child = spawnSync(
      process.execPath,
      [tsxCli, scriptPath, '--single-sample', `--calls=${calls}`, `--sessions=${sessions}`, `--step=${step}`],
      { cwd: consoleRoot, env: process.env, encoding: 'utf8', maxBuffer: 32 * 1024 * 1024 },
    )
    if (child.status !== 0) {
      throw new Error(
        `memory sample ${i + 1}/${sampleCount} failed with status ${child.status}: ${child.stderr?.slice(-2_000) ?? ''}`,
      )
    }
    const marker = (child.stdout ?? '').split('\n').find((line) => line.startsWith('SAMPLE_JSON '))
    if (!marker) throw new Error(`memory sample ${i + 1}/${sampleCount} produced no SAMPLE_JSON line`)
    const report = JSON.parse(marker.slice('SAMPLE_JSON '.length)) as MemoryLoadReport
    reports.push(report)
    console.log(
      `MEMORY_SAMPLE run=${i + 1}/${sampleCount} start=${report.rssAfterStartMb.toFixed(1)}MB rss100=${report.rssAfter100Mb.toFixed(1)}MB gc=${report.rssAfterGcMb.toFixed(1)}MB growth=${report.growthFinalVs100Pct.toFixed(1)}% gcVsStart=${(((report.rssAfterGcMb - report.rssAfterStartMb) / report.rssAfterStartMb) * 100).toFixed(2)}%`,
    )
  }
  const report = aggregateSamples(reports, calls, sessions, step, sampleCount)
  console.log(
    `MEMORY samples=${report.sampleCount} start=${report.rssAfterStartMb.toFixed(1)}MB rss100=${report.rssAfter100Mb.toFixed(1)}MB rss500=${report.rssAfter500Mb?.toFixed(1) ?? '—'}MB rss1000=${report.rssAfter1000Mb?.toFixed(1) ?? '—'}MB sessions=${report.rssAfterSessionsMb.toFixed(1)}MB gc=${report.rssAfterGcMb.toFixed(1)}MB growth=${report.growthFinalVs100Pct.toFixed(1)}%`,
  )
  for (const [metric, spread] of Object.entries(report.sampleSpread ?? {})) {
    console.log(
      `MEMORY_SPREAD metric=${metric} samples=${spread.samples} min=${spread.min} median=${spread.median} p95=${spread.p95} max=${spread.max} spread=${spread.spread} stdev=${spread.stdev}`,
    )
  }
  {
    const values = reports.map((item) => {
      const baseline = Math.max(item.rssAfterStartMb, GC_BASELINE_FLOOR_MB)
      return item.rssAfterStartMb > 0 ? ((item.rssAfterGcMb - baseline) / baseline) * 100 : 0
    })
    const rawValues = reports.map((item) =>
      item.rssAfterStartMb > 0 ? ((item.rssAfterGcMb - item.rssAfterStartMb) / item.rssAfterStartMb) * 100 : 0,
    )
    const first = values[0] ?? 0
    const last = values[values.length - 1] ?? 0
    const direction = last - first > 0.05 ? 'up' : last - first < -0.05 ? 'down' : 'flat'
    const rawFirst = rawValues[0] ?? 0
    const rawLast = rawValues[rawValues.length - 1] ?? 0
    const rawDirection = rawLast - rawFirst > 0.05 ? 'up' : rawLast - rawFirst < -0.05 ? 'down' : 'flat'
    console.log(
      `MEMORY_TREND metric=rssAfterGcVsStartPct samples=${values.length} first=${round(first)} last=${round(last)} direction=${direction} values=${values.map((value) => round(value)).join(',')} rawValues=${rawValues.map((value) => round(value)).join(',')} rawDirection=${rawDirection} baselineFloorMb=${GC_BASELINE_FLOOR_MB}`,
    )
    const gcCheck = report.checks.find((check) => check.metric === 'rssAfterGcVsStartPct')
    const accepted = Boolean(gcCheck?.ok)
    console.log(
      `MEMORY_TREND_DECISION accepted=${accepted} status=${accepted ? 'PASS' : 'FAIL'} metric=rssAfterGcVsStartPct flooredPct=${round(gcCheck?.actual ?? 0)} rawPct=${round(gcCheck?.rawActual ?? rawLast)} flooredDirection=${direction} rawDirection=${rawDirection} limit=20 baselineFloorMb=${GC_BASELINE_FLOOR_MB} reason=${accepted ? 'floored-check-pass' : 'memory-check-failed'}`,
    )
    // R565: compact one-line decision for the gate job summary.
    console.log(
      `MEMORY_TREND_SUMMARY accepted=${accepted} status=${accepted ? 'PASS' : 'FAIL'} flooredPct=${round(gcCheck?.actual ?? 0)} rawPct=${round(gcCheck?.rawActual ?? rawLast)} limit=20 floorMb=${GC_BASELINE_FLOOR_MB} direction=${direction} rawDirection=${rawDirection}`,
    )
  }
  for (const check of report.checks) {
    console.log(`${check.ok ? 'PASS' : 'FAIL'} memory ${check.metric}=${check.actual.toFixed(2)} (limit ${check.limit}${check.baselineMb !== undefined ? `, baseline=max(start,floor)=${check.baselineMb}MB, rawVsStart=${check.rawActual?.toFixed(2)}%` : ''})`)
  }
  if (!noWrite) {
    await mkdir(proofDir, { recursive: true })
    const section = renderMemorySection(report)
    await writeFile(outputJsonPath, `${JSON.stringify(report, null, 2)}\n`, 'utf8')
    await writeFile(outputMdPath, `${section}`, 'utf8')
    if (existsSync(startupMdPath)) {
      const current = await readFile(startupMdPath, 'utf8')
      await writeFile(startupMdPath, upsertMemorySection(current, section), 'utf8')
    } else {
      await writeFile(startupMdPath, `# Server speed and memory benchmark (before and after)\n\n${section}`, 'utf8')
    }
    console.log(`WROTE ${outputJsonPath}`)
    console.log(`WROTE ${outputMdPath}`)
    console.log(`UPDATED ${startupMdPath}`)
  }
  if (jsonMode) process.stdout.write(`${JSON.stringify(report)}\n`)
  if (report.checks.some((check) => !check.ok)) process.exitCode = 1
}

main().catch((error) => {
  console.error(error instanceof Error ? error.stack ?? error.message : String(error))
  process.exitCode = 1
})
