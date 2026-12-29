/**
 * R560 lazy stores: memory fusion, trace prompt optimizer and timeline debugger
 * load on first route use through createLazyServiceProxy.
 *
 * Run from console/:
 *   npx tsx tests/r560-lazy-stores.test.ts
 */
import assert from 'node:assert/strict'
import { spawn, type ChildProcess } from 'node:child_process'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { createServer as createNetServer } from 'node:net'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { resolveGoldenConcurrency, runGoldenTasks } from '../agent-env-mcp-server/src/eval/runner.js'
import { readServerSource } from './server-source.js'

type Json = Record<string, any>
const consoleRoot = join(dirname(fileURLToPath(import.meta.url)), '..')

async function freePort(): Promise<number> {
  return await new Promise((resolve, reject) => {
    const probe = createNetServer()
    probe.once('error', reject)
    probe.listen(0, '127.0.0.1', () => {
      const address = probe.address()
      const port = address && typeof address === 'object' ? address.port : 0
      probe.close(() => resolve(port))
    })
  })
}

// Source guard: the three modules must stay dynamic imports.
const serverSource = readServerSource(join(consoleRoot, 'server.ts'))
for (const [label, file] of [
  ['timeline debugger', 'timeline-debugger'],
  ['memory fusion', 'memory-fusion'],
  ['trace prompt optimizer', 'trace-prompt-optimizer'],
] as const) {
  assert.ok(serverSource.includes(`import('./src/server/${file}.js')`), `${label} is a dynamic import`)
  assert.ok(
    !new RegExp(`import\\s+\\{[^}]*\\}\\s+from\\s+'./src/server/${file}\\.js'`).test(serverSource),
    `${label} has no eager value import`,
  )
}
assert.ok(serverSource.includes("from './src/server/timeline-debugger.js'") === false || serverSource.includes("typeof import('./src/server/timeline-debugger.js')"))
assert.ok(serverSource.includes('createLazyServiceProxy'), 'server uses the lazy service proxy helper')

const port = await freePort()
const home = await mkdtemp(join(tmpdir(), 'r560-lazy-'))
const workspace = await mkdtemp(join(tmpdir(), 'r560-lazy-ws-'))
const adminToken = 'r560-lazy-admin'
const base = `http://127.0.0.1:${port}`
const tsx = process.platform === 'win32' ? 'tsx.cmd' : 'tsx'
let server: ChildProcess | null = null
try {
  server = spawn(join(consoleRoot, 'node_modules', '.bin', tsx), ['server.ts'], {
    cwd: consoleRoot,
    env: {
      ...process.env,
      NODE_ENV: 'production',
      PORT: String(port),
      AGENT_ENV_HOME: home,
      AGENT_ENV_WORKSPACE_DIR: workspace,
      AGENT_ENV_UI_TOKEN: adminToken,
      AGENT_ENV_BIND_HOST: '127.0.0.1',
      AGENT_ENV_AUTO_UPDATE: '0',
      AGENT_ENV_DEMO: '',
      AGENT_ENV_SKILL_SYNC: '0',
      AGENT_ENV_EXTENDED_VERIFY: '1',
      AGENT_ENV_EXTENDED_WORKFLOWS: '1',
      AGENT_ENV_EXTENDED_BROWSER: '1',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  })
  const deadline = Date.now() + 60_000
  while (Date.now() < deadline) {
    try {
      if ((await fetch(`${base}/api/health`)).ok) break
    } catch {
      // not ready
    }
    await new Promise((resolve) => setTimeout(resolve, 200))
  }
  const call = async (path: string, init: RequestInit = {}): Promise<{ status: number; body: Json }> => {
    const res = await fetch(`${base}${path}`, {
      ...init,
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}`, ...(init.headers ?? {}) },
    })
    const text = await res.text()
    let body: Json = {}
    try {
      body = JSON.parse(text) as Json
    } catch {
      body = { text }
    }
    return { status: res.status, body }
  }

  // R562: safe auto-update facade and consolidated route verification/workflows are lazy.
  const update = await call('/api/system/auto-update')
  assert.equal(update.status, 200, JSON.stringify(update.body))
  assert.equal(update.body.enabled, false, 'auto-update config is available without loading the manager')
  assert.ok(update.body.storage && typeof update.body.storage === 'object', 'auto-update snapshot loaded lazily')

  const catalog = await call('/api/workflows/catalog')
  assert.equal(catalog.status, 200, JSON.stringify(catalog.body))
  assert.ok(Number(catalog.body.totalDomains) > 0, 'workflow catalog loaded through consolidated routes')
  assert.ok(Array.isArray(catalog.body.catalog) && catalog.body.catalog.length > 0)

  const browserBaselines = await call('/api/browser/baselines')
  assert.equal(browserBaselines.status, 200, JSON.stringify(browserBaselines.body))
  assert.ok(Array.isArray(browserBaselines.body.baselines), 'browser helpers loaded lazily from consolidated browser routes')

  const httpVerify = await call('/api/verification/http', {
    method: 'POST',
    body: JSON.stringify({ url: `${base}/api/health`, expectedStatus: 200, maxLatencyMs: 5000 }),
  })
  assert.equal(httpVerify.status, 400, JSON.stringify(httpVerify.body))
  assert.match(String(httpVerify.body.error), /loopback/, 'HTTP verification function ran after lazy import (loopback URL refused)')

  const agentHealth = await call('/api/agents/health')
  assert.equal(agentHealth.status, 200, JSON.stringify(agentHealth.body))
  assert.ok(agentHealth.body && typeof agentHealth.body === 'object', 'agent health report loaded lazily')
  const heatmap = await call('/api/analytics/performance-heatmap')
  assert.equal(heatmap.status, 200, JSON.stringify(heatmap.body))
  assert.ok(heatmap.body && typeof heatmap.body === 'object', 'performance heatmap report loaded lazily')
  const graph = await call('/api/graph')
  assert.equal(graph.status, 200, JSON.stringify(graph.body))
  assert.ok(graph.body && typeof graph.body === 'object', 'graph snapshot loaded lazily')
  const graphSearch = await call('/api/graph/search', { method: 'POST', body: JSON.stringify({ query: 'memory', limit: 5 }) })
  assert.equal(graphSearch.status, 200, JSON.stringify(graphSearch.body))
  assert.ok(graphSearch.body && typeof graphSearch.body === 'object', 'graph search loaded lazily')

  const semantic = await call('/api/skills/semantic-search', { method: 'POST', body: JSON.stringify({ query: 'memory search', limit: 3 }) })
  assert.equal(semantic.status, 200, JSON.stringify(semantic.body))
  assert.ok(semantic.body && typeof semantic.body === 'object', 'skill semantic search loaded lazily')
  const slaMetrics = await fetch(`${base}/api/observability/sla/queue/metrics?format=json`, {
    headers: { Authorization: `Bearer ${adminToken}` },
  })
  assert.notEqual(slaMetrics.status, 500, 'SLA metrics export rendering loaded lazily')
  await slaMetrics.text()

  const serverSource = readServerSource(join(process.cwd(), 'server.ts'))
  const r566Helpers = await readFile(join(process.cwd(), 'src', 'server', 'route-helpers-r566.ts'), 'utf8')
  assert.ok(serverSource.includes("import('./src/server/route-helpers-r566.js')"), 'R566 coalesced lazy helper chunk import present')
  assert.ok(r566Helpers.includes("export { AutoUpdateManager } from './auto-update.js'"), 'barrel re-exports auto-update')
  assert.ok(r566Helpers.includes("export { registerConsolidatedRoutes } from './consolidated-routes.js'"), 'barrel re-exports consolidated routes')
  assert.ok(r566Helpers.includes("'../../agent-env-mcp-server/src/lib/security-posture.js'"), 'barrel re-exports security posture')
  assert.ok(r566Helpers.includes("'../../agent-env-mcp-server/src/lib/mcp-catalog.js'"), 'barrel re-exports MCP catalog helpers')
  assert.ok(!/import \{ AutoUpdateManager/.test(serverSource), 'auto-update manager is type-only imported')
  assert.ok(!/^import \{ registerConsolidatedRoutes \}/m.test(serverSource), 'consolidated routes are not statically imported')
  const consolidatedSource = await readFile(join(process.cwd(), 'src', 'server', 'consolidated-routes.ts'), 'utf8')
  assert.ok(consolidatedSource.includes("import('../../agent-env-mcp-server/src/tools/verification.js')"), 'verification helper dynamic import present')
  assert.ok(consolidatedSource.includes("import('../../agent-env-mcp-server/src/lib/professional-workflows.js')"), 'workflow catalog dynamic import present')
  assert.ok(consolidatedSource.includes("import('./consolidated-browser-routes.js')"), 'browser routes dynamic import present')
  assert.ok(!/from '.*tools\/verification\.js'/.test(consolidatedSource), 'verification is type-only/static-free')
  const autoUpdateSource = await readFile(join(process.cwd(), 'src', 'server', 'auto-update.ts'), 'utf8')
  assert.ok(autoUpdateSource.includes("import('./auto-update-watchdog.js')"), 'watchdog fragments dynamic import present')
  const watchdogSource = await readFile(join(process.cwd(), 'src', 'server', 'auto-update-watchdog.ts'), 'utf8')
  assert.ok(watchdogSource.includes('probeServingBuild') && watchdogSource.includes('defaultPostSwitchWatch'))
  assert.ok(/import\('[^']*agent-env-mcp-server\/src\/browser\/engine\.js'\)/.test(serverSource), 'browser info helper dynamic import present')
  assert.ok(r566Helpers.includes("export { buildAgentHealthReport } from './agent-health.js'"), 'barrel re-exports agent health')
  assert.ok(r566Helpers.includes("export { buildPerformanceHeatmapReport } from './performance-heatmap.js'"), 'barrel re-exports performance heatmap')
  assert.ok(r566Helpers.includes("export { buildGraphSnapshot, searchMemoryGraph } from './graph-search.js'"), 'barrel re-exports graph search')
  assert.ok(r566Helpers.includes("export { semanticSearchSkills, reindexAllSkillVectors } from './skill-semantic.js'"), 'barrel re-exports skill semantic')
  assert.ok(r566Helpers.includes("'../../agent-env-mcp-server/src/lib/sla-metrics-export.js'"), 'barrel re-exports SLA metrics export helpers')
  assert.ok(!/^import \{ reindexAllSkillVectors/m.test(serverSource), 'skill semantic is not statically imported')
  assert.ok(!/^import \{ buildSlaMetricsExport/m.test(serverSource), 'SLA metrics export helpers are not statically imported')
  assert.ok(!/^import \{ buildAgentHealthReport \}/m.test(serverSource), 'agent health is not statically imported')
  assert.ok(!/^import \{ buildGraphSnapshot/m.test(serverSource), 'graph search is not statically imported')
  assert.ok(!/^import \{ buildPerformanceHeatmapReport \}/m.test(serverSource), 'performance heatmap is not statically imported')
  assert.ok(!/^import \{ browserInfo \}/m.test(serverSource), 'browser info is not statically imported')
  const latencySource = await readFile(join(consoleRoot, 'scripts', 'tool-group-latency.mts'), 'utf8')
  assert.ok(latencySource.includes('TOOL_GROUPS'), 'tool latency script covers every tool group')
  assert.ok(latencySource.includes('p50Ms=') && latencySource.includes('p95Ms='), 'tool latency script reports p50 and p95')
  assert.ok(latencySource.includes('TOOL_GROUP_LATENCY_SUMMARY'), 'tool latency script prints a summary line')
  assert.ok(latencySource.includes('deriveLatencyLimits') && latencySource.includes('limitsSource'), 'R568 derives limits from the CI window')
  assert.ok(latencySource.includes('tool-group-latency-window.json') && latencySource.includes('--github'), 'R568 reads recent CI artifacts with a committed fallback window')
  assert.ok(latencySource.includes('TOOL_GROUP_LATENCY_LIMITS'), 'R568 prints the limit source and window')
  assert.ok(!/evaluationP95Ms:\s*700|auditP95Ms:\s*300|deployStatusP95Ms:\s*1500/.test(latencySource), 'R568 removed hand-written per-metric limits')
  assert.ok(latencySource.includes("name: 'auditP95Ms'") && latencySource.includes("name: 'environmentP95Ms'") && latencySource.includes("name: 'evalCompareP95Ms'") && latencySource.includes("name: 'deployStatusP95Ms'"), 'R568 thresholds are checked in the verdict')
  assert.ok(latencySource.includes('TOOL_READONLY_LATENCY') && latencySource.includes('readOnlyHint === true'), 'R566 measures every read-only tool')
  assert.ok(latencySource.includes('TOOL_GROUP_LATENCY threshold=') && latencySource.includes("'PASS' : 'FAIL'") && latencySource.includes('TOOL_GROUP_LATENCY_VERDICT'), 'R566 prints clear threshold failures and verdict')
  const gateWorkflow = await readFile(join(consoleRoot, '..', '.github', 'workflows', 'startup-memory-gate.yml'), 'utf8')
  assert.ok(gateWorkflow.includes('scripts/tool-group-latency.mts'), 'startup gate runs tool group latency measurement')
  assert.ok(gateWorkflow.includes('tool-group-latency-${{ github.run_id }}') && gateWorkflow.includes('tool-group-latency.json'), 'startup gate uploads tool group latency artifact')
  assert.ok(gateWorkflow.includes('TOOL_GROUP_LATENCY'), 'gate summary captures tool group latency lines')
  assert.ok(gateWorkflow.includes('coldstart-profile.mts --runs=3') && gateWorkflow.includes('STARTUP_COMPILE_RAW') && gateWorkflow.includes('STARTUP_COMPILE_COMPARE'), 'R568 gate measures raw and cached compile phases and records the difference')
  assert.ok(gateWorkflow.includes('STARTUP_COMPILE_RAW') && gateWorkflow.includes('limitMs=220'), 'R568 raw compile has its own 220 ms target')
  assert.ok(gateWorkflow.includes('serverLimit = 700000') && gateWorkflow.includes('STARTUP_SERVER_MJS') && gateWorkflow.includes('STARTUP_COLD_CACHE_COST'), 'R569 gate checks server.mjs against its separate 700000-byte limit and reports cold-cache cost')
  assert.ok(gateWorkflow.includes('--window-size=10'), 'R569 latency gate reads a 10-run window')
  const runnerSource = await readFile(join(consoleRoot, 'agent-env-mcp-server', 'src', 'eval', 'runner.ts'), 'utf8')
  assert.ok(runnerSource.includes('GOLDEN_CONCURRENCY_DEFAULT = 8') && runnerSource.includes('resolveGoldenConcurrency(options.concurrency)') && runnerSource.includes('Promise.all('), 'golden tasks run with configurable bounded parallel pool (default 8)')
  assert.ok(runnerSource.includes('results[current] = await runOne'), 'golden results keep selected task order')
  const evalToolSource = await readFile(join(consoleRoot, 'agent-env-mcp-server', 'src', 'tools', 'evaluation.ts'), 'utf8')
  assert.ok(evalToolSource.includes('concurrency: z.number().int().min(1).max(64).optional()'), 'eval_run schema accepts concurrency')
  assert.ok(evalToolSource.includes('timeoutMs: z.number().int().min(100).max(600000).optional()'), 'R567 eval_run schema accepts per-task timeoutMs')
  assert.ok(runnerSource.includes('GOLDEN_SLOW_TASK_THRESHOLD_MS = 500') && runnerSource.includes('slowTasks') && runnerSource.includes('slowestTasks'), 'R567 golden runner reports slow tasks')
  const savedConcurrency = process.env.AGENT_ENV_GOLDEN_CONCURRENCY
  delete process.env.AGENT_ENV_GOLDEN_CONCURRENCY
  assert.equal(resolveGoldenConcurrency(), 8, 'default golden concurrency is 8')
  assert.equal(resolveGoldenConcurrency(4), 4)
  assert.equal(resolveGoldenConcurrency(999), 64)
  assert.equal(resolveGoldenConcurrency(0), 1)
  process.env.AGENT_ENV_GOLDEN_CONCURRENCY = '3'
  assert.equal(resolveGoldenConcurrency(), 3, 'env configures golden concurrency')
  if (savedConcurrency === undefined) delete process.env.AGENT_ENV_GOLDEN_CONCURRENCY
  else process.env.AGENT_ENV_GOLDEN_CONCURRENCY = savedConcurrency
  const sleepTasks = [0, 1, 2, 3].map((i) => ({
    version: 1 as const,
    id: `sleep-${i}`,
    prompt: 'sleep probe',
    command: `node -e "setTimeout(() => {}, 90)"`,
    expectExitCode: 0,
    timeoutMs: 10_000,
    scope: {},
  }))
  const startedParallel = Date.now()
  const parallel = await runGoldenTasks(sleepTasks, { concurrency: 4 })
  const parallelMs = Date.now() - startedParallel
  assert.deepEqual(parallel.results.map((row) => row.id), ['sleep-0', 'sleep-1', 'sleep-2', 'sleep-3'], 'parallel golden results keep task order')
  assert.ok(parallel.passed === 4, 'parallel golden run passes all probes')
  const startedSerial = Date.now()
  const serial = await runGoldenTasks(sleepTasks, { concurrency: 1 })
  const serialMs = Date.now() - startedSerial
  assert.ok(serial.passed === 4 && parallel.passed === 4)
  assert.ok(parallelMs < serialMs, `parallel golden run (${parallelMs} ms) must be faster than serial (${serialMs} ms)`)
  assert.ok(serialMs >= 250, 'serial golden run still waits for each task')
  const timeoutTasks = [0, 1].map((i) => ({
    version: 1 as const,
    id: `timeout-${i}`,
    prompt: 'timeout probe',
    command: 'node -e "setTimeout(() => {}, 900)"',
    expectExitCode: 0,
    timeoutMs: 10_000,
    scope: {},
  }))
  const defaultTimeoutRun = await runGoldenTasks([timeoutTasks[0]!], { concurrency: 1 })
  assert.equal(defaultTimeoutRun.passed, 1, 'default task timeout is kept when timeoutMs is omitted')
  const overridden = await runGoldenTasks([{ ...timeoutTasks[0]!, command: 'node -e "setTimeout(() => {}, 500)"' }], { concurrency: 1, timeoutMs: 100, slowThresholdMs: 50 })
  assert.equal(overridden.passed, 0, 'R567 timeoutMs override times out a slow task')
  assert.match(overridden.results[0]!.detail, /timeout after 100 ms/)
  assert.equal(overridden.slowestTasks.length, 1)
  const slowRun = await runGoldenTasks(timeoutTasks, { concurrency: 2, slowThresholdMs: 500 })
  assert.equal(slowRun.passed, 2)
  assert.equal(slowRun.slowTasks.length, 2, 'R567 slowTasks lists tasks over the threshold')
  assert.deepEqual(slowRun.slowTasks.map((row) => row.id).sort(), ['timeout-0', 'timeout-1'])
  assert.ok(slowRun.slowestTasks.length >= 2)
  assert.equal(slowRun.slowThresholdMs, 500)
  const autoConfig = await readFile(join(process.cwd(), 'src', 'server', 'auto-update-config.ts'), 'utf8')
  assert.ok(autoConfig.includes('readAutoUpdateConfig'))
  console.log('PASS R562/R563/R564/R565/R566 lazy modules: coalesced route-helper chunk, auto-update facade, browser helpers, report helpers, tool-group latency thresholds derived from the CI window, read-only tool probes, configurable golden concurrency, timeout override, slow-task report and CI compile gate verified')
} finally {
  if (server && server.exitCode === null) {
    await new Promise<void>((done) => {
      const timer = setTimeout(() => {
        server!.kill('SIGKILL')
        done()
      }, 5000)
      server!.once('exit', () => {
        clearTimeout(timer)
        done()
      })
      server!.kill('SIGTERM')
    })
  }
  await rm(home, { recursive: true, force: true })
  await rm(workspace, { recursive: true, force: true })
}
