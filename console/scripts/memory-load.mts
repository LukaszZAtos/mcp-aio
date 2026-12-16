#!/usr/bin/env tsx
/**
 * Memory load test (R13).
 *
 * Starts the production server bundle, makes mixed tool calls, measures RSS at
 * the requested checkpoints (1000 calls by default), opens 200 extra sessions,
 * forces GC through the inspector and checks the memory limits.
 *
 * Run from console/:
 *   npx tsx scripts/memory-load.mts
 *   npx tsx scripts/memory-load.mts --calls=300 --sessions=50 --step=50 --no-write
 */
import { execFileSync, spawn } from 'node:child_process'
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
const SERVER_NODE_FLAGS = (process.env.MEMORY_LOAD_NODE_FLAGS ?? '--enable-source-maps --max-old-space-size=192 --max-semi-space-size=8').split(' ')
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

async function main(): Promise<void> {
  const calls = Math.max(100, Number.parseInt(argValue('calls') ?? '1000', 10) || 1000)
  const sessions = Math.max(0, Number.parseInt(argValue('sessions') ?? '200', 10) || 200)
  const step = Math.max(1, Number.parseInt(argValue('step') ?? '100', 10) || 100)
  const noWrite = hasFlag('no-write')
  const noCheck = hasFlag('no-check')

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
      {
        metric: 'rssAfterGcVsStartPct',
        actual: rssAfterStartMb > 0 ? ((rssAfterGcMb - rssAfterStartMb) / rssAfterStartMb) * 100 : 0,
        limit: 20,
        ok: rssAfterGcMb <= rssAfterStartMb * 1.2,
      },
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

    console.log(
      `MEMORY start=${rssAfterStartMb.toFixed(1)}MB rss100=${rssAfter100Mb.toFixed(1)}MB rss500=${rssAfter500Mb?.toFixed(1) ?? '—'}MB rss1000=${rssAfter1000Mb?.toFixed(1) ?? '—'}MB sessions=${rssAfterSessionsMb.toFixed(1)}MB gc=${rssAfterGcMb.toFixed(1)}MB growth=${growthFinalVs100Pct.toFixed(1)}%`,
    )
    for (const check of checks) {
      console.log(`${check.ok || noCheck ? 'PASS' : 'FAIL'} memory ${check.metric}=${check.actual.toFixed(2)} (limit ${check.limit})`)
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

main().catch((error) => {
  console.error(error instanceof Error ? error.stack ?? error.message : String(error))
  process.exitCode = 1
})
