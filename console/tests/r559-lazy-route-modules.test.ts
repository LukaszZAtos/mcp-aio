/**
 * R559 lazy route modules: efficiency hub, batch runner, collaboration runner and
 * training session store still work through their first-use proxies.
 *
 * Run from console/:
 *   npx tsx tests/r559-lazy-route-modules.test.ts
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

// Source guard: the four modules must stay dynamic imports, not eager static imports.
const runtimeSource = await readFile(join(consoleRoot, 'agent-env-mcp-server/src/runtime.ts'), 'utf8')
assert.ok(runtimeSource.includes("import('./store/agent-efficiency-hub.js')"), 'efficiency hub is a dynamic import')
assert.ok(!/import\s+\{[^}]*AgentEfficiencyHubStore[^}]*\}\s+from/.test(runtimeSource), 'efficiency hub has no eager value import')
const serverSource = readServerSource(join(consoleRoot, 'server.ts'))
for (const [label, file] of [
  ['batch runner', 'batch-runner'],
  ['collab runner', 'collab-runner'],
  ['training sessions', 'training-sessions'],
] as const) {
  assert.ok(serverSource.includes(`import('./src/server/${file}.js')`), `${label} is a dynamic import`)
  assert.ok(!new RegExp(`import\\s+\\{[^}]*\\}\\s+from\\s+'./src/server/${file}\\.js'`).test(serverSource), `${label} has no eager value import`)
}
assert.ok(runtimeSource.includes('createLazyServiceProxy'), 'lazy service proxy helper is present')
assert.ok(serverSource.includes('createLazyServiceProxy'), 'server uses the lazy service proxy helper')

const port = await freePort()
const home = await mkdtemp(join(tmpdir(), 'r559-lazy-'))
const workspace = await mkdtemp(join(tmpdir(), 'r559-lazy-ws-'))
const adminToken = 'r559-lazy-admin'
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

  // Efficiency hub: getOverviewReport was synchronous before R559, now awaited through the proxy.
  const efficiency = await call('/api/agent-efficiency')
  assert.equal(efficiency.status, 200, JSON.stringify(efficiency.body))
  assert.ok(efficiency.body.summary && efficiency.body.generatedAt, 'efficiency hub overview returns report data')
  assert.ok(Array.isArray(efficiency.body.auditPillars), 'efficiency hub report includes audit pillars')

  // Batch manager: list + getActiveBatchesCount (sync method before R559).
  const batches = await call('/api/batches')
  assert.equal(batches.status, 200, JSON.stringify(batches.body))
  assert.ok(Array.isArray(batches.body.batches), 'batches list returns array')
  const governor = await call('/api/batches/resource-governor')
  assert.equal(governor.status, 200, JSON.stringify(governor.body))
  assert.ok(governor.body.governor, 'resource governor uses active batch count')

  // Training sessions store: buildOverview through the proxy.
  const training = await call('/api/training/sessions')
  assert.equal(training.status, 200, JSON.stringify(training.body))
  assert.ok(training.body && typeof training.body === 'object', 'training sessions overview returns object')

  // Collaboration runner: cancel for unknown id loads the manager and answers cleanly.
  const collab = await call('/api/collaborations/r559-missing/cancel', { method: 'POST', body: JSON.stringify({}) })
  assert.notEqual(collab.status, 500, JSON.stringify(collab.body))

  // R558 coordination hub lazy proxy remains callable.
  const hub = await call('/api/coordination-hub')
  assert.equal(hub.status, 200, JSON.stringify(hub.body))

  console.log('PASS R559 lazy route modules: source guards and first-use responses for efficiency hub, batch, training, collab and coordination hub verified')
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
