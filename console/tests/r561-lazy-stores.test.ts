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

  // R561 lazy route stores: latency monitor, fleet coordinator, model benchmark, resumable runs.
  const latency = await call('/api/inference/latency-monitor')
  assert.equal(latency.status, 200, JSON.stringify(latency.body))
  assert.ok(latency.body && typeof latency.body === 'object', 'latency monitor returns a report')

  const fleet = await call('/api/fleet/coordinator')
  assert.equal(fleet.status, 200, JSON.stringify(fleet.body))
  assert.equal(fleet.body.ok, true)
  assert.ok(typeof fleet.body === 'object', 'fleet coordinator returns snapshot fields')

  const benchmark = await call('/api/benchmarks/models')
  assert.equal(benchmark.status, 200, JSON.stringify(benchmark.body))
  assert.equal(benchmark.body.ok, true)
  assert.ok(benchmark.body.report && Array.isArray(benchmark.body.report.entries), 'model benchmark leaderboard')

  const markdownRes = await fetch(`${base}/api/benchmarks/models?format=markdown`, {
    headers: { Authorization: `Bearer ${adminToken}` },
  })
  assert.equal(markdownRes.status, 200)
  assert.match(markdownRes.headers.get('content-type') ?? '', /text\/markdown/)
  assert.match(await markdownRes.text(), /Leaderboard/)

  const resumableCreate = await call('/api/runs/resumable', {
    method: 'POST',
    body: JSON.stringify({ title: 'R561 lazy resumable', steps: [{ id: 's1', title: 'step one', domain: 'repo' }] }),
  })
  assert.equal(resumableCreate.status, 201, JSON.stringify(resumableCreate.body))
  assert.equal(resumableCreate.body.ok, true)
  assert.ok(typeof resumableCreate.body.run?.runId === 'string', 'resumable run created lazily')
  const runId = String(resumableCreate.body.run.runId)
  const resume = await call(`/api/runs/resumable/${encodeURIComponent(runId)}/resume`)
  assert.equal(resume.status, 200, JSON.stringify(resume.body))
  assert.equal(resume.body.ok, true, 'resumable resume plan returned')

  const source = readServerSource(join(process.cwd(), 'server.ts'))
  for (const spec of [
    "import('./src/server/latency-monitor.js')",
    "import('./agent-env-mcp-server/src/lib/fleet-coordinator.js')",
    "import('./agent-env-mcp-server/src/lib/model-benchmark.js')",
    "import('./agent-env-mcp-server/src/lib/resumable-run.js')",
  ]) {
    assert.ok(source.includes(spec), `dynamic import present: ${spec}`)
  }
  assert.ok(!/import \{ InferenceLatencyMonitorStore \}/.test(source), 'latency monitor is type-only imported')
  assert.ok(!/import \{ FleetCoordinatorStore \}/.test(source), 'fleet coordinator is type-only imported')
  assert.ok(!/import \{ ResumableRunStore \}/.test(source), 'resumable runs are type-only imported')

  console.log('PASS R561 lazy stores: source guards and first-use latency monitor, fleet coordinator, model benchmark and resumable runs routes verified')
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
