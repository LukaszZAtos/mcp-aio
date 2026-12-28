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
const serverSource = await readFile(join(consoleRoot, 'server.ts'), 'utf8')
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

  const serverSource = await readFile(join(process.cwd(), 'server.ts'), 'utf8')
  assert.ok(serverSource.includes("import('./src/server/auto-update.js')"), 'auto-update dynamic import present')
  assert.ok(serverSource.includes("import('./src/server/consolidated-routes.js')"), 'consolidated routes dynamic import present')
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
  assert.ok(serverSource.includes("import('./agent-env-mcp-server/src/browser/engine.js')"), 'browser info helper dynamic import present')
  assert.ok(serverSource.includes("import('./src/server/agent-health.js')"), 'agent health helper dynamic import present')
  assert.ok(serverSource.includes("import('./src/server/performance-heatmap.js')"), 'performance heatmap helper dynamic import present')
  assert.ok(serverSource.includes("import('./src/server/graph-search.js')"), 'graph search helper dynamic import present')
  assert.ok(serverSource.includes("import('./src/server/skill-semantic.js')"), 'skill semantic helper dynamic import present')
  assert.ok(serverSource.includes("import('./agent-env-mcp-server/src/lib/sla-metrics-export.js')"), 'SLA metrics export helpers dynamic import present')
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
  const runnerSource = await readFile(join(consoleRoot, 'agent-env-mcp-server', 'src', 'eval', 'runner.ts'), 'utf8')
  assert.ok(runnerSource.includes('const concurrency = Math.min(8') && runnerSource.includes('Promise.all('), 'golden tasks run with a bounded parallel pool')
  assert.ok(runnerSource.includes('results[current] = await runOne'), 'golden results keep selected task order')
  const autoConfig = await readFile(join(process.cwd(), 'src', 'server', 'auto-update-config.ts'), 'utf8')
  assert.ok(autoConfig.includes('readAutoUpdateConfig'))
  console.log('PASS R562/R563/R564/R565 lazy modules: auto-update facade, watchdog fragments, browser helpers, graph/search, health reports, skill semantic and SLA metrics export helper lazy loads plus R565 tool-group latency script and parallel golden runner verified')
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
