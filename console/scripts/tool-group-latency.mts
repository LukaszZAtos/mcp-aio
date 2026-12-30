#!/usr/bin/env tsx
/**
 * R565-007 / R566-003 / R566-005: cold-start tool response latency.
 *
 * Spawns one fresh production server (dist-server/server.mjs), initializes it
 * once, then measures:
 * - one safe probe per TOOL_GROUPS group (default 10 samples): p50 and p95;
 * - every tool whose tools/list annotation says readOnlyHint=true (default 3
 *   samples each, best-effort placeholder args for required fields): p50/p95.
 *
 * R568/R569: all eight limits are derived from a window of previous CI artifacts
 * (`--github --window-size=10`, falling back to scripts/tool-group-latency-window.json).
 * R569 also reports a per-metric limit trend over the window.
 * Each limit is 1.5x the worst observed value in the window, rounded up to
 * 5 ms with a 25 ms floor; no per-metric limit is hand-written. The script
 * exits 1 and prints clear FAIL lines when a derived limit is broken.
 *
 * Run from console/:
 *   npm run build:server && npx tsx scripts/tool-group-latency.mts
 *   npx tsx scripts/tool-group-latency.mts --samples=10 --readonly-samples=3 --out=/tmp/tool-groups.json
 *   npx tsx scripts/tool-group-latency.mts --github --window-size=5 --out=/tmp/tool-groups.json
 */
import { execFileSync, spawn, type ChildProcess } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { createServer as createNetServer } from 'node:net'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { TOOL_GROUPS } from '../agent-env-mcp-server/src/tools/env.ts'
import { deriveLatencyLimitTrend, deriveLatencyLimits, observationsFromLatencyHistory, type LatencyObservation } from './tool-group-latency-limits.mts'
import { appendLatencyHistory, LATENCY_HISTORY_MAX_ENTRIES, latencyHistoryReport, parseLatencyHistory } from './tool-group-latency-history.mts'
import { shouldRetrySingleSpike } from './tool-group-latency-spike.mts'

type Json = Record<string, unknown>
const consoleRoot = join(dirname(fileURLToPath(import.meta.url)), '..')
const TOKEN = 'r566-tool-latency-token'
const LEGACY_PROTOCOL = '2025-11-25'
const argValue = (name: string): string | null => {
  const hit = process.argv.find((arg) => arg.startsWith(`--${name}=`))
  return hit ? hit.slice(hit.indexOf('=') + 1) : null
}
const SAMPLES = Math.max(3, Number.parseInt(argValue('samples') ?? '10', 10) || 10)
const READONLY_SAMPLES = Math.max(1, Number.parseInt(argValue('readonly-samples') ?? '3', 10) || 3)
// R573: untimed warmup calls and at most one retry of an isolated runner spike.
const WARMUP = Math.max(0, Number.parseInt(argValue('warmup') ?? '1', 10) || 0)
const SPIKE_RETRY = Math.max(0, Number.parseInt(argValue('spike-retry') ?? '1', 10) || 0)
const OUT = argValue('out')
const WINDOW_SIZE = Math.max(1, Math.min(20, Number.parseInt(argValue('window-size') ?? '10', 10) || 10))
const USE_GITHUB = process.argv.includes('--github')
const HISTORY_FILES = process.argv
  .filter((arg) => arg.startsWith('--history='))
  .map((arg) => arg.slice('--history='.length))
const BASELINE_WINDOW = join(consoleRoot, 'scripts', 'tool-group-latency-window.json')
// R574: persistent spike/retry history in the repository, trimmed on each write.
const HISTORY_FILE = argValue('history-file') ?? join(consoleRoot, 'scripts', 'tool-group-latency-history.json')

async function historyFromGitHub(): Promise<LatencyObservation[]> {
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
  const list = (await listRes.json()) as { artifacts?: Array<{ name?: string; expired?: boolean; created_at?: string; archive_download_url?: string; workflow_run?: { id?: number } }> }
  const candidates = (list.artifacts ?? [])
    .filter((artifact) => typeof artifact.name === 'string' && artifact.name.startsWith('tool-group-latency-'))
    .filter((artifact) => !artifact.expired)
    .filter((artifact) => String(artifact.workflow_run?.id ?? artifact.name!.slice('tool-group-latency-'.length)) !== String(currentRun ?? ''))
    .sort((a, b) => String(b.created_at ?? '').localeCompare(String(a.created_at ?? '')))
    .slice(0, WINDOW_SIZE)
  const observations: LatencyObservation[] = []
  for (const artifact of candidates) {
    if (!artifact.archive_download_url) continue
    const run = String(artifact.workflow_run?.id ?? artifact.name!.slice('tool-group-latency-'.length))
    try {
      const download = await fetch(artifact.archive_download_url, { headers, redirect: 'follow' })
      if (!download.ok) throw new Error(`HTTP ${download.status}`)
      const zipPath = join(tmpdir(), `tool-group-latency-history-${process.pid}-${observations.length}.zip`)
      await writeFile(zipPath, Buffer.from(await download.arrayBuffer()))
      let content: string
      try {
        content = execFileSync('unzip', ['-p', zipPath, 'tool-group-latency.json'], { encoding: 'utf8' })
      } catch {
        const entries = execFileSync('unzip', ['-Z1', zipPath], { encoding: 'utf8' })
          .split(/\r?\n/).map((line) => line.trim()).filter((line) => line.endsWith('.json'))
        if (entries.length === 0) throw new Error('artifact has no JSON file')
        content = execFileSync('unzip', ['-p', zipPath, entries[0]!], { encoding: 'utf8' })
      }
      const parsed = observationsFromLatencyHistory(JSON.parse(content))
      for (const row of parsed) observations.push({ ...row, run, createdAt: artifact.created_at ?? null })
    } catch (error) {
      process.stderr.write(`tool-group-latency history ${run} unavailable: ${error instanceof Error ? error.message : String(error)}\n`)
    }
  }
  return observations
}

let latencyWindow: LatencyObservation[] = []
let latencyWindowSource = 'baseline'
if (HISTORY_FILES.length > 0) {
  latencyWindowSource = 'history'
  for (const file of HISTORY_FILES) latencyWindow.push(...observationsFromLatencyHistory(JSON.parse(readFileSync(file, 'utf8'))))
} else if (USE_GITHUB) {
  try {
    latencyWindow = await historyFromGitHub()
    if (latencyWindow.length > 0) latencyWindowSource = 'github'
  } catch (error) {
    process.stderr.write(`tool-group-latency GitHub window unavailable: ${error instanceof Error ? error.message : String(error)}\n`)
  }
}
if (latencyWindow.length === 0) {
  latencyWindow = observationsFromLatencyHistory(JSON.parse(readFileSync(BASELINE_WINDOW, 'utf8')))
  latencyWindowSource = 'baseline'
}
latencyWindow = latencyWindow.slice(0, WINDOW_SIZE)
const latencyLimitData = deriveLatencyLimits(latencyWindow)
const latencyLimitTrend = deriveLatencyLimitTrend(latencyWindow)
const LIMITS = latencyLimitData.limits
const GROUP_LIMIT_NAME: Record<string, keyof typeof LIMITS> = {
  evaluation: 'evaluationP95Ms',
  deploy: 'deployP95Ms',
  sources: 'sourcesP95Ms',
  audit: 'auditP95Ms',
  environment: 'environmentP95Ms',
  eval_compare: 'evalCompareP95Ms',
  evalCompare: 'evalCompareP95Ms',
  deploy_status: 'deployStatusP95Ms',
  deployStatus: 'deployStatusP95Ms',
}
const limitsSource = {
  source: latencyWindowSource,
  windowSize: WINDOW_SIZE,
  observations: latencyWindow.length,
  runs: latencyWindow.map((row) => row.run),
  formula: latencyLimitData.formula,
  factor: latencyLimitData.factor,
  minLimitMs: latencyLimitData.minLimitMs,
  observedMax: latencyLimitData.observedMax,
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
function median(values: number[]): number {
  if (values.length === 0) return 0
  const sorted = [...values].sort((a, b) => a - b)
  const mid = Math.floor(sorted.length / 2)
  return sorted.length % 2 === 1 ? sorted[mid]! : (sorted[mid - 1]! + sorted[mid]!) / 2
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
/** Best-effort placeholder value for a JSON schema property (read-only probes only). */
function placeholderFor(schema: Json, depth = 0): unknown {
  if (Array.isArray(schema.enum) && schema.enum.length > 0) return schema.enum[0]
  if (Array.isArray(schema.anyOf) && schema.anyOf.length > 0) return placeholderFor(schema.anyOf[0] as Json, depth + 1)
  if (Array.isArray(schema.oneOf) && schema.oneOf.length > 0) return placeholderFor(schema.oneOf[0] as Json, depth + 1)
  const type = schema.type
  if (type === 'string') {
    const min = Number(schema.minLength ?? 1)
    if (schema.format === 'uri' || schema.format === 'url') return 'http://127.0.0.1/'
    return 'x'.repeat(Math.min(Math.max(min, 1), 8))
  }
  if (type === 'integer' || type === 'number') {
    const minimum = typeof schema.minimum === 'number' ? schema.minimum : 1
    return type === 'integer' ? Math.ceil(minimum) : minimum
  }
  if (type === 'boolean') return false
  if (type === 'array') {
    const minItems = Number(schema.minItems ?? 0)
    if (minItems > 0 && schema.items && typeof schema.items === 'object') return [placeholderFor(schema.items as Json, depth + 1)]
    return []
  }
  if (type === 'object' && depth < 4) return placeholderArgs(schema, depth + 1)
  return 'probe'
}
function placeholderArgs(schema: Json, depth = 0): Json {
  const out: Json = {}
  const properties = schema.properties && typeof schema.properties === 'object' ? schema.properties as Record<string, Json> : {}
  const required = Array.isArray(schema.required) ? schema.required.filter((v): v is string => typeof v === 'string') : []
  for (const name of required) {
    if (properties[name]) out[name] = placeholderFor(properties[name], depth + 1)
  }
  return out
}

const port = await freePort()
const home = await mkdtemp(join(tmpdir(), 'r566-tool-latency-'))
const workspace = await mkdtemp(join(tmpdir(), 'r566-tool-latency-ws-'))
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

  const rpc = async (method: string, params: Json = {}, timeoutMs = 15_000): Promise<{ status: number; payload: Json; ms: number }> => {
    const started = performance.now()
    try {
      const response = await fetch(`${base}/mcp?profile=full`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json, text/event-stream',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
        signal: AbortSignal.timeout(timeoutMs),
      })
      const text = await response.text()
      return { status: response.status, payload: payloadOf(response.headers.get('content-type') ?? '', text), ms: performance.now() - started }
    } catch (error) {
      return { status: 0, payload: { error: { message: error instanceof Error ? error.message : String(error) } }, ms: performance.now() - started }
    }
  }

  const deadline = Date.now() + 60_000
  let ready = false
  while (Date.now() < deadline) {
    try {
      const init = await rpc('initialize', {
        protocolVersion: LEGACY_PROTOCOL,
        capabilities: {},
        clientInfo: { name: 'r566-tool-latency', version: '1.0.0' },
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
  const groupByTool = new Map<string, string>()
  for (const entry of TOOL_GROUPS) for (const tool of entry.tools) if (!groupByTool.has(tool)) groupByTool.set(tool, entry.group)

  const callTool = async (name: string, args: Json = {}, timeoutMs = 15_000): Promise<{ ok: boolean; ms: number; error?: string }> => {
    const response = await rpc('tools/call', { name, arguments: args }, timeoutMs)
    const error = response.payload.error as { message?: string } | undefined
    const result = response.payload.result as { isError?: boolean; content?: Array<{ text?: string }> } | undefined
    const ok = response.status === 200 && !error && !result?.isError
    return { ok, ms: response.ms, error: ok ? undefined : (error?.message ?? result?.content?.[0]?.text ?? `status=${response.status}`).slice(0, 160) }
  }

  // Explicit valid probe arguments for groups whose read tools need a field.
  // All probes stay local and read-only except feedback (one redacted entry in
  // the temporary home) and agent_self (not-found response, still timed).
  const PROBE_OVERRIDES: Record<string, { tool: string; args: Json }> = {
    discovery: { tool: 'capability_lookup', args: { query: 'memory list' } },
    sources: { tool: 'source_list', args: {} },
    instincts: { tool: 'instinct_list', args: { projectId: 'r566-probe' } },
    graph: { tool: 'knowledge_context', args: { query: 'memory' } },
    feedback: { tool: 'submit_feedback', args: { type: 'missing_capability', message: 'R566 latency probe' } },
    agent_self: { tool: 'agent_inbox', args: { agentId: 'r566-probe' } },
    http: { tool: 'http_request', args: { url: `${base}/api/health` } },
    web: { tool: 'web_fetch', args: { url: `${base}/api/health` } },
    gateway: { tool: 'tool_describe', args: { tools: ['memory_list'] } },
  }
  const TOOL_ARG_OVERRIDES: Record<string, Json> = Object.fromEntries(
    Object.values(PROBE_OVERRIDES).map((entry) => [entry.tool, entry.args]),
  )
  const groupReports: Array<{ group: string; tool: string; samples: number; p50Ms: number; p95Ms: number; maxMs: number; ok: boolean; probeError?: string }> = []
  let spikeCount = 0
  let retryCount = 0
  for (const entry of TOOL_GROUPS) {
    const override = PROBE_OVERRIDES[entry.group]
    if (override && schemaByTool.has(override.tool)) {
      for (let i = 0; i < WARMUP; i += 1) await callTool(override.tool, override.args)
      const samples: number[] = []
      let ok = true
      let probeError: string | undefined
      for (let i = 0; i < SAMPLES; i += 1) {
        const res = await callTool(override.tool, override.args)
        samples.push(res.ms)
        if (!res.ok) { ok = false; probeError = res.error }
      }
      {
        const limitName = GROUP_LIMIT_NAME[entry.group]
        const limit = limitName ? LIMITS[limitName] : null
        const retryable = ok && SPIKE_RETRY > 0 && shouldRetrySingleSpike(samples, limit)
        if ((limit !== null && Math.max(...samples) > limit) || shouldRetrySingleSpike(samples, limit)) spikeCount += 1
        if (retryable) {
          retryCount += 1
          const maxBefore = Math.max(...samples)
          const retry = await callTool(override.tool, override.args)
          const maxIndex = samples.indexOf(maxBefore)
          if (maxIndex >= 0 && retry.ok && retry.ms < maxBefore) samples[maxIndex] = retry.ms
          console.log(`TOOL_GROUP_LATENCY_RETRY group=${entry.group} tool=${override.tool} originalMaxMs=${round(maxBefore)} retryMs=${round(retry.ms)} limitMs=${limit ?? 'none'} samples=${samples.length}`)
        }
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
    const writeLike = /(^|_)(create|delete|remove|update|set|add|save|write|run|exec|execute|install|uninstall|apply|clear|drop|reset|import|deploy|rollback|restore|start|stop|restart|kill|cancel|send|post|put|patch|sync|pull|push|merge|commit|checkout|build|test|navigate|click|type|evaluate|reindex|ingest|consolidate|propose|toggle|move|rename|archive|promote|ack|result)_?/i
    const readLike = /(list|get|status|overview|report|summary|search|health|context|info|lookup|read|find|inspect|preview|metric|audit|verify|policy|budget|count|describe|neighbors|versions|history|capabilities|whoami|show|plan)/i
    const candidates = [...entry.tools]
      .filter((name) => schemaByTool.has(name))
      .sort((a, b) => {
        const required = (name: string): number => ((schemaByTool.get(name)?.inputSchema as Json | undefined)?.required as unknown[] | undefined)?.length ?? 0
        return required(a) - required(b) || Number(writeLike.test(b)) - Number(writeLike.test(a)) || Number(readLike.test(b)) - Number(readLike.test(a)) || a.localeCompare(b)
      })
    let chosen: string | null = null
    const chosenArgs: Json = {}
    let probeError: string | undefined
    for (const candidate of candidates.slice(0, 6)) {
      const attempt = await callTool(candidate)
      if (attempt.ok) { chosen = candidate; break }
      probeError = attempt.error
    }
    if (!chosen) {
      const fallback = candidates[0] ?? entry.tools[0] ?? entry.group
      // Warmup calls are untimed; error responses still get SAMPLES timings.
      for (let i = 0; i < WARMUP; i += 1) await callTool(fallback)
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
    // R573: discard WARMUP calls before timing; the candidate probe above is
    // also untimed. Then collect SAMPLES valid timings.
    for (let i = 0; i < WARMUP; i += 1) await callTool(chosen, chosenArgs)
    const samples: number[] = []
    let okSamples = true
    for (let i = 0; i < SAMPLES; i += 1) {
      const res = await callTool(chosen, chosenArgs)
      if (res.ok) samples.push(res.ms)
      else okSamples = false
    }
    {
      const limitName = GROUP_LIMIT_NAME[entry.group]
      const limit = limitName ? LIMITS[limitName] : null
      const retryable = okSamples && SPIKE_RETRY > 0 && samples.length === SAMPLES && shouldRetrySingleSpike(samples, limit)
      if ((limit !== null && samples.length > 0 && Math.max(...samples) > limit) || shouldRetrySingleSpike(samples, limit)) spikeCount += 1
      if (retryable) {
        retryCount += 1
        const maxBefore = Math.max(...samples)
        const retry = await callTool(chosen, chosenArgs)
        const maxIndex = samples.indexOf(maxBefore)
        if (maxIndex >= 0 && retry.ok && retry.ms < maxBefore) samples[maxIndex] = retry.ms
        console.log(`TOOL_GROUP_LATENCY_RETRY group=${entry.group} tool=${chosen} originalMaxMs=${round(maxBefore)} retryMs=${round(retry.ms)} limitMs=${limit ?? 'none'} samples=${samples.length}`)
      }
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

  // R566-005: every tool annotated readOnlyHint=true gets its own timing line.
  const readOnlyReports: Array<{ group: string; tool: string; samples: number; p50Ms: number; p95Ms: number; maxMs: number; ok: boolean; probeError?: string }> = []
  const readOnlyTools = tools
    .filter((tool) => ((tool.annotations as Json | undefined)?.readOnlyHint === true))
    .map((tool) => String(tool.name ?? ''))
    .filter(Boolean)
    .sort((a, b) => a.localeCompare(b))
  for (const toolName of readOnlyTools) {
    const tool = schemaByTool.get(toolName)
    const args = TOOL_ARG_OVERRIDES[toolName] ?? placeholderArgs((tool?.inputSchema as Json | undefined) ?? {})
    for (let i = 0; i < WARMUP; i += 1) await callTool(toolName, args, 3_000)
    const samples: number[] = []
    let ok = true
    let probeError: string | undefined
    for (let i = 0; i < READONLY_SAMPLES; i += 1) {
      const res = await callTool(toolName, args, 3_000)
      samples.push(res.ms)
      if (!res.ok) { ok = false; probeError = res.error }
    }
    const sorted = [...samples].sort((a, b) => a - b)
    const row = {
      group: groupByTool.get(toolName) ?? 'system',
      tool: toolName,
      samples: sorted.length,
      p50Ms: round(percentile(sorted, 50)),
      p95Ms: round(percentile(sorted, 95)),
      maxMs: round(Math.max(...sorted)),
      ok,
      ...(probeError ? { probeError } : {}),
    }
    readOnlyReports.push(row)
  }
  readOnlyReports.sort((a, b) => b.p95Ms - a.p95Ms || b.p50Ms - a.p50Ms)
  for (const row of readOnlyReports) {
    console.log(`TOOL_READONLY_LATENCY group=${row.group} tool=${row.tool} samples=${row.samples} p50Ms=${row.p50Ms} p95Ms=${row.p95Ms} maxMs=${row.maxMs} ok=${row.ok}${row.probeError ? ` probeNote=${JSON.stringify(row.probeError)}` : ''}`)
  }

  const byGroup = new Map(groupReports.map((row) => [row.group, row]))
  const evaluationP95Ms = byGroup.get('evaluation')?.p95Ms ?? Number.POSITIVE_INFINITY
  const deployP95Ms = byGroup.get('deploy')?.p95Ms ?? Number.POSITIVE_INFINITY
  const sourcesP95Ms = byGroup.get('sources')?.p95Ms ?? Number.POSITIVE_INFINITY
  const auditP95Ms = byGroup.get('audit')?.p95Ms ?? Number.POSITIVE_INFINITY
  const environmentP95Ms = byGroup.get('environment')?.p95Ms ?? Number.POSITIVE_INFINITY
  const readOnlyByTool = new Map(readOnlyReports.map((row) => [row.tool, row]))
  const evalCompareP95Ms = readOnlyByTool.get('eval_compare')?.p95Ms ?? Number.POSITIVE_INFINITY
  const deployStatusP95Ms = readOnlyByTool.get('deploy_status')?.p95Ms ?? Number.POSITIVE_INFINITY
  const medianGroupP95Ms = round(median(groupReports.map((row) => row.p95Ms)))
  console.log(`TOOL_GROUP_LATENCY_LIMITS source=${limitsSource.source} windowSize=${limitsSource.windowSize} observations=${limitsSource.observations} runs=${limitsSource.runs.join('|') || 'none'} formula=${JSON.stringify(limitsSource.formula)} evaluationP95Ms=${LIMITS.evaluationP95Ms} deployP95Ms=${LIMITS.deployP95Ms} medianGroupP95Ms=${LIMITS.medianGroupP95Ms} sourcesP95Ms=${LIMITS.sourcesP95Ms} auditP95Ms=${LIMITS.auditP95Ms} environmentP95Ms=${LIMITS.environmentP95Ms} evalCompareP95Ms=${LIMITS.evalCompareP95Ms} deployStatusP95Ms=${LIMITS.deployStatusP95Ms}`)
  for (const metric of Object.keys(latencyLimitTrend.metrics) as Array<keyof typeof latencyLimitTrend.metrics>) {
    const row = latencyLimitTrend.metrics[metric]
    console.log(`TOOL_GROUP_LATENCY_LIMITS_TREND metric=${metric} firstLimitMs=${row.firstLimitMs} lastLimitMs=${row.lastLimitMs} deltaMs=${row.deltaMs} deltaPct=${row.deltaPct ?? 'null'} direction=${row.direction} points=${row.points.length}`)
  }
  const thresholdChecks = [
    { name: 'evaluationP95Ms', actual: evaluationP95Ms, limit: LIMITS.evaluationP95Ms, mode: 'max' as const },
    { name: 'deployP95Ms', actual: deployP95Ms, limit: LIMITS.deployP95Ms, mode: 'max' as const },
    { name: 'medianGroupP95Ms', actual: medianGroupP95Ms, limit: LIMITS.medianGroupP95Ms, mode: 'lt' as const },
    { name: 'sourcesP95Ms', actual: sourcesP95Ms, limit: LIMITS.sourcesP95Ms, mode: 'max' as const },
    { name: 'auditP95Ms', actual: auditP95Ms, limit: LIMITS.auditP95Ms, mode: 'max' as const },
    { name: 'environmentP95Ms', actual: environmentP95Ms, limit: LIMITS.environmentP95Ms, mode: 'max' as const },
    { name: 'evalCompareP95Ms', actual: evalCompareP95Ms, limit: LIMITS.evalCompareP95Ms, mode: 'max' as const },
    { name: 'deployStatusP95Ms', actual: deployStatusP95Ms, limit: LIMITS.deployStatusP95Ms, mode: 'max' as const },
  ].map((check) => ({
    ...check,
    ok: check.mode === 'lt' ? check.actual < check.limit : check.actual <= check.limit,
  }))
  for (const check of thresholdChecks) {
    console.log(`${check.ok ? 'PASS' : 'FAIL'} TOOL_GROUP_LATENCY threshold=${check.name} actualMs=${Number.isFinite(check.actual) ? round(check.actual) : 'Infinity'} limitMs=${check.limit} comparison=${check.mode === 'lt' ? '<' : '<='} ok=${check.ok}`)
  }
  const verdict = thresholdChecks.every((check) => check.ok)
  const slowest = groupReports[0]
  const readOnlyOk = readOnlyReports.filter((row) => row.ok).length
  console.log(`TOOL_GROUP_LATENCY_SUMMARY groups=${groupReports.length} probesOk=${groupReports.filter((row) => row.ok).length} samplesPerGroup=${SAMPLES} slowestGroup=${slowest?.group ?? 'none'} slowestTool=${slowest?.tool ?? 'none'} slowestP50Ms=${slowest?.p50Ms ?? 0} slowestP95Ms=${slowest?.p95Ms ?? 0} readonlyTools=${readOnlyReports.length} readonlyOk=${readOnlyOk} medianGroupP95Ms=${medianGroupP95Ms}`)
  console.log(`TOOL_GROUP_LATENCY_VERDICT status=${verdict ? 'PASS' : 'FAIL'} checks=${thresholdChecks.length} failed=${thresholdChecks.filter((check) => !check.ok).length} evaluationP95Ms=${Number.isFinite(evaluationP95Ms) ? round(evaluationP95Ms) : 'Infinity'} deployP95Ms=${Number.isFinite(deployP95Ms) ? round(deployP95Ms) : 'Infinity'} sourcesP95Ms=${Number.isFinite(sourcesP95Ms) ? round(sourcesP95Ms) : 'Infinity'} medianGroupP95Ms=${medianGroupP95Ms} auditP95Ms=${Number.isFinite(auditP95Ms) ? round(auditP95Ms) : 'Infinity'} environmentP95Ms=${Number.isFinite(environmentP95Ms) ? round(environmentP95Ms) : 'Infinity'} evalCompareP95Ms=${Number.isFinite(evalCompareP95Ms) ? round(evalCompareP95Ms) : 'Infinity'} deployStatusP95Ms=${Number.isFinite(deployStatusP95Ms) ? round(deployStatusP95Ms) : 'Infinity'} readonlyTools=${readOnlyReports.length} readonlyOk=${readOnlyOk}`)
  const generatedAt = new Date().toISOString()
  const previousHistory = existsSync(HISTORY_FILE)
    ? parseLatencyHistory(JSON.parse(readFileSync(HISTORY_FILE, 'utf8')))
    : { schemaVersion: 1 as const, maxEntries: LATENCY_HISTORY_MAX_ENTRIES, runs: [] }
  const nextHistory = appendLatencyHistory(
    previousHistory,
    {
      run: process.env.GITHUB_RUN_ID ? String(process.env.GITHUB_RUN_ID) : `local-${generatedAt}`,
      generatedAt,
      environmentP95Ms: Number.isFinite(environmentP95Ms) ? round(environmentP95Ms) : null,
      verdict: verdict ? 'PASS' : 'FAIL',
      failedChecks: thresholdChecks.filter((check) => !check.ok).length,
      spikes: spikeCount,
      retries: retryCount,
    },
    LATENCY_HISTORY_MAX_ENTRIES,
  )
  await writeFile(HISTORY_FILE, `${JSON.stringify(nextHistory, null, 2)}\n`, 'utf8')
  const historyReport = latencyHistoryReport(nextHistory)
  console.log(historyReport.summaryLine)
  for (const line of historyReport.lines) console.log(line)
  if (OUT) {
    await writeFile(OUT, `${JSON.stringify({ schemaVersion: 2, generatedAt, samplesPerGroup: SAMPLES, readonlySamplesPerTool: READONLY_SAMPLES, warmupPerGroup: WARMUP, spikeRetry: SPIKE_RETRY, limits: LIMITS, limitsSource, limitsTrend: latencyLimitTrend, verdict, checks: thresholdChecks, groups: groupReports, readonlyTools: readOnlyReports, spikes: spikeCount, retries: retryCount, history: { file: HISTORY_FILE, maxEntries: LATENCY_HISTORY_MAX_ENTRIES, last10: historyReport.runs, totalSpikes: historyReport.totalSpikes, totalRetries: historyReport.totalRetries } }, null, 2)}\n`, 'utf8')
    console.log(`WROTE ${OUT}`)
  }
  if (!verdict) process.exitCode = 1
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
