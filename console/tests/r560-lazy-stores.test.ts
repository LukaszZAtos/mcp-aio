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

  // Memory fusion store lazy init + buildOverview.
  const fusion = await call('/api/memory-fusion/graph')
  assert.equal(fusion.status, 200, JSON.stringify(fusion.body))
  assert.ok(fusion.body && typeof fusion.body === 'object', 'memory fusion graph returns an object')

  // Trace prompt optimizer lazy init + buildReport.
  const optimizer = await call('/api/traces/prompt-optimizer')
  assert.equal(optimizer.status, 200, JSON.stringify(optimizer.body))
  assert.ok(optimizer.body && typeof optimizer.body === 'object', 'prompt optimizer returns a report')

  // Timeline debugger module functions + DojoReplayStore proxy.
  const sessions = await call('/api/timeline/sessions')
  assert.equal(sessions.status, 200, JSON.stringify(sessions.body))
  assert.ok(Array.isArray(sessions.body.sessions), 'timeline sessions list is an array')
  const detailMissing = await call('/api/timeline/sessions/r560-missing')
  assert.equal(detailMissing.status, 404, 'timeline detail for unknown session is 404')
  const replays = await call('/api/timeline/replays')
  assert.equal(replays.status, 200, JSON.stringify(replays.body))
  assert.ok(Array.isArray(replays.body.forks), 'dojo replay store lists forks')
  const sessionReplays = await call('/api/timeline/sessions/r560-missing/replays')
  assert.equal(sessionReplays.status, 200, JSON.stringify(sessionReplays.body))
  assert.ok(Array.isArray(sessionReplays.body.forks), 'session replays use timeline detail and replay store')

  console.log('PASS R560 lazy stores: source guards and first-use memory fusion, prompt optimizer and timeline routes verified')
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
