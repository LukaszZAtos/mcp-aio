#!/usr/bin/env tsx
/**
 * R565-007: cold-start tool response latency by tool group.
 *
 * Spawns one fresh production server (dist-server/server.mjs), initializes it
 * once, then calls one safe read-only probe tool per TOOL_GROUPS group on that
 * cold process. Every group prints p50 and p95 response time in milliseconds.
 * The probe is selected from the real tools/list schema: no required fields
 * first, names that look read-only preferred, write-like names skipped when
 * possible. Calls with `{}` only; no workspace files are modified by probes.
 *
 * Run from console/:
 *   npm run build:server && npx tsx scripts/tool-group-latency.mts [--samples=10] [--out=/tmp/tool-groups.json]
 */
import { spawn, type ChildProcess } from 'node:child_process'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { createServer as createNetServer } from 'node:net'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { TOOL_GROUPS } from '../agent-env-mcp-server/src/tools/env.ts'

type Json = Record<string, unknown>
const consoleRoot = join(dirname(fileURLToPath(import.meta.url)), '..')
const TOKEN = 'r565-tool-latency-token'
const LEGACY_PROTOCOL = '2025-11-25'
const argValue = (name: string): string | null => {
  const hit = process.argv.find((arg) => arg.startsWith(`--${name}=`))
  return hit ? hit.slice(hit.indexOf('=') + 1) : null
}
const SAMPLES = Math.max(3, Number.parseInt(argValue('samples') ?? '10', 10) || 10)
const OUT = argValue('out')

function round(value: number, digits = 2): number {
  const factor = 10 ** digits
  return Math.round(value * factor) / factor
}
function percentile(sorted: number[], p: number): number {
  if (sorted.length === 0) return 0
  const index = Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1))
  return sorted[index]!
}
async function freePort(): Promise<number> {
  return await new Promise((resolve, reject) => {
    const probe = createNetServer()
    probe.once('error', reject)
    probe.listen(0, '127.0.0.1', () => {
      const address = probe.address()
      probe.close(() => resolve(address && typeof address === 'object' ? address.port : 0))
    })
  })
}
function payloadOf(contentType: string, text: string): Json {
  if (!contentType.includes('text/event-stream')) return JSON.parse(text) as Json
  const data = text.split('\n').filter((line) => line.startsWith('data:')).map((line) => line.slice(5).trim()).filter(Boolean)
  return JSON.parse(data[data.length - 1] ?? '{}') as Json
}

const port = await freePort()
const home = await mkdtemp(join(tmpdir(), 'r565-tool-latency-'))
const workspace = await mkdtemp(join(tmpdir(), 'r565-tool-latency-ws-'))
const base = `http://127.0.0.1:${port}`
const token = TOKEN
let child: ChildProcess | null = null
let errText = ''
try {
  child = spawn(process.execPath, ['--enable-source-maps', '--max-old-space-size=192', '--max-semi-space-size=4', 'dist-server/server.mjs'], {
    cwd: consoleRoot,
    env: {
      ...process.env,
      PORT: String(port),
      NODE_ENV: 'production',
      AGENT_ENV_HOME: home,
      AGENT_ENV_WORKSPACE_DIR: workspace,
      AGENT_ENV_AUTO_UPDATE: '0',
      AGENT_ENV_UI_TOKEN: TOKEN,
      AGENT_ENV_OTEL: '',
      AGENT_ENV_OTEL_ENDPOINT: '',
      AGENT_ENV_TOOLS_RATE_LIMIT_ENABLED: '0',
      AGENT_ENV_SKILL_SYNC: '0',
    },
    stdio: ['ignore', 'ignore', 'pipe'],
  })
  child.stderr?.on('data', (chunk) => { errText += String(chunk); if (errText.length > 20_000) errText = errText.slice(-20_000) })

  const rpc = async (method: string, params: Json = {}): Promise<{ status: number; payload: Json; ms: number }> => {
    const started = performance.now()
    const response = await fetch(`${base}/mcp?profile=full`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json, text/event-stream',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
    })
    const text = await response.text()
    return { status: response.status, payload: payloadOf(response.headers.get('content-type') ?? '', text), ms: performance.now() - started }
  }

  const deadline = Date.now() + 60_000
  let ready = false
  while (Date.now() < deadline) {
    try {
      const init = await rpc('initialize', {
        protocolVersion: LEGACY_PROTOCOL,
        capabilities: {},
        clientInfo: { name: 'r565-tool-latency', version: '1.0.0' },
      })
      if (init.status === 200 && (init.payload.result as Json | undefined)?.protocolVersion) { ready = true; break }
    } catch {
      // server not ready yet
    }
    await new Promise((resolve) => setTimeout(resolve, 25))
  }
  if (!ready) throw new Error(`server did not become ready:\n${errText.slice(-2_000)}`)

  const listed = await rpc('tools/list', {})
  const tools = (((listed.payload.result as Json | undefined)?.tools as Json[] | undefined) ?? [])
  const schemaByTool = new Map<string, Json>()
  for (const tool of tools) schemaByTool.set(String(tool.name ?? ''), tool)

  const callTool = async (name: string, args: Json = {}): Promise<{ ok: boolean; ms: number; error?: string }> => {
    const response = await rpc('tools/call', { name, arguments: args })
    const error = response.payload.error as { message?: string } | undefined
    const result = response.payload.result as { isError?: boolean; content?: Array<{ text?: string }> } | undefined
    const ok = response.status === 200 && !error && !result?.isError
    return { ok, ms: response.ms, error: ok ? undefined : (error?.message ?? result?.content?.[0]?.text ?? `status=${response.status}`).slice(0, 160) }
  }

  const writeLike = /(^|_)(create|delete|remove|update|set|add|save|write|run|exec|execute|install|uninstall|apply|clear|drop|reset|import|deploy|rollback|restore|start|stop|restart|kill|cancel|send|post|put|patch|sync|pull|push|merge|commit|checkout|build|test|navigate|click|type|evaluate|reindex|ingest|consolidate|propose|toggle|move|rename|archive|promote|ack|result)_?/i
  const readLike = /(list|get|status|overview|report|summary|search|health|context|info|lookup|read|find|inspect|preview|metric|audit|verify|policy|budget|count|describe|neighbors|versions|history|capabilities|whoami|show|plan)/i
  // Explicit valid probe arguments for groups whose read tools need a field.
  // All probes stay local and read-only except feedback (one redacted entry in
  // the temporary home) and agent_self (not-found response, still timed).
  const PROBE_OVERRIDES: Record<string, { tool: string; args: Json }> = {
    discovery: { tool: 'capability_lookup', args: { query: 'memory list' } },
    sources: { tool: 'source_list', args: {} },
    instincts: { tool: 'instinct_list', args: { projectId: 'r565-probe' } },
    graph: { tool: 'knowledge_context', args: { query: 'memory' } },
    feedback: { tool: 'submit_feedback', args: { type: 'missing_capability', message: 'R565 latency probe' } },
    agent_self: { tool: 'agent_inbox', args: { agentId: 'r565-probe' } },
    http: { tool: 'http_request', args: { url: `${base}/api/health` } },
    web: { tool: 'web_fetch', args: { url: `${base}/api/health` } },
    gateway: { tool: 'tool_describe', args: { tools: ['memory_list'] } },
  }
  const groupReports: Array<{ group: string; tool: string; samples: number; p50Ms: number; p95Ms: number; maxMs: number; ok: boolean; probeError?: string }> = []
  for (const entry of TOOL_GROUPS) {
    const override = PROBE_OVERRIDES[entry.group]
    if (override && schemaByTool.has(override.tool)) {
      const first = await callTool(override.tool, override.args)
      const samples: number[] = [first.ms]
      let ok = first.ok
      let probeError = first.error
      for (let i = 1; i < SAMPLES; i += 1) {
        const res = await callTool(override.tool, override.args)
        samples.push(res.ms)
        if (!res.ok) { ok = false; probeError = res.error }
      }
      const sorted = [...samples].sort((a, b) => a - b)
      groupReports.push({
        group: entry.group,
        tool: override.tool,
        samples: sorted.length,
        p50Ms: round(percentile(sorted, 50)),
        p95Ms: round(percentile(sorted, 95)),
        maxMs: round(Math.max(...sorted)),
        ok,
        ...(probeError ? { probeError } : {}),
      })
      continue
    }
    const candidates = [...entry.tools]
      .filter((name) => schemaByTool.has(name))
      .sort((a, b) => {
        const required = (name: string): number => ((schemaByTool.get(name)?.inputSchema as Json | undefined)?.required as unknown[] | undefined)?.length ?? 0
        return required(a) - required(b) || Number(writeLike.test(b)) - Number(writeLike.test(a)) || Number(readLike.test(b)) - Number(readLike.test(a)) || a.localeCompare(b)
      })
    let chosen: string | null = null
    let probeError: string | undefined
    let firstSample: number | null = null
    for (const candidate of candidates.slice(0, 6)) {
      const attempt = await callTool(candidate)
      if (attempt.ok) { chosen = candidate; firstSample = attempt.ms; break }
      probeError = attempt.error
    }
    if (!chosen) {
      const fallback = candidates[0] ?? entry.tools[0] ?? entry.group
      // Still measure the error response time so every group has p50/p95.
      const samples: number[] = []
      for (let i = 0; i < SAMPLES; i += 1) {
        const res = await callTool(fallback)
        samples.push(res.ms)
        probeError = res.error ?? probeError
      }
      const sorted = [...samples].sort((a, b) => a - b)
      groupReports.push({ group: entry.group, tool: fallback, samples: sorted.length, p50Ms: round(percentile(sorted, 50)), p95Ms: round(percentile(sorted, 95)), maxMs: round(Math.max(...sorted)), ok: false, ...(probeError ? { probeError } : {}) })
      continue
    }
    const samples = firstSample !== null ? [firstSample] : []
    for (let i = 1; i < SAMPLES; i += 1) {
      const res = await callTool(chosen)
      if (res.ok) samples.push(res.ms)
    }
    const sorted = [...samples].sort((a, b) => a - b)
    groupReports.push({
      group: entry.group,
      tool: chosen,
      samples: sorted.length,
      p50Ms: round(percentile(sorted, 50)),
      p95Ms: round(percentile(sorted, 95)),
      maxMs: round(Math.max(...sorted)),
      ok: sorted.length === SAMPLES,
    })
  }
  groupReports.sort((a, b) => b.p95Ms - a.p95Ms || b.p50Ms - a.p50Ms)
  for (const row of groupReports) {
    console.log(`TOOL_GROUP_LATENCY group=${row.group} tool=${row.tool} samples=${row.samples} p50Ms=${row.p50Ms} p95Ms=${row.p95Ms} maxMs=${row.maxMs} ok=${row.ok}${row.probeError ? ` probeNote=${JSON.stringify(row.probeError)}` : ''}`)
  }
  const slowest = groupReports[0]
  console.log(`TOOL_GROUP_LATENCY_SUMMARY groups=${groupReports.length} probesOk=${groupReports.filter((row) => row.ok).length} samplesPerGroup=${SAMPLES} slowestGroup=${slowest?.group ?? 'none'} slowestTool=${slowest?.tool ?? 'none'} slowestP50Ms=${slowest?.p50Ms ?? 0} slowestP95Ms=${slowest?.p95Ms ?? 0}`)
  if (OUT) {
    await writeFile(OUT, `${JSON.stringify({ schemaVersion: 1, generatedAt: new Date().toISOString(), samplesPerGroup: SAMPLES, groups: groupReports }, null, 2)}\n`, 'utf8')
    console.log(`WROTE ${OUT}`)
  }
} finally {
  if (child && child.exitCode === null) {
    await new Promise<void>((resolve) => {
      const timer = setTimeout(() => { child?.kill('SIGKILL'); resolve() }, 3_000)
      child?.once('exit', () => { clearTimeout(timer); resolve() })
      child?.kill('SIGTERM')
    })
  }
  await rm(home, { recursive: true, force: true })
  await rm(workspace, { recursive: true, force: true })
}
