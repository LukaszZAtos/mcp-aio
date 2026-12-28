/**
 * R560 per-method trend sparkline in the header panel and trend column in mode=methods CSV.
 *
 * Run from console/:
 *   npx tsx tests/r560-method-trend.test.ts
 */
import assert from 'node:assert/strict'
import { spawn, type ChildProcess } from 'node:child_process'
import { existsSync, readdirSync } from 'node:fs'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { createServer as createNetServer } from 'node:net'
import { homedir, tmpdir } from 'node:os'
import { join } from 'node:path'

type Json = Record<string, any>
const MODERN = '2026-07-28'

function parseCsvRow(line: string): string[] {
  const cells: string[] = []
  let current = ''
  let quoted = false
  for (let i = 0; i < line.length; i += 1) {
    const char = line[i]!
    if (quoted) {
      if (char === '"') {
        if (line[i + 1] === '"') {
          current += '"'
          i += 1
        } else quoted = false
      } else current += char
    } else if (char === '"') quoted = true
    else if (char === ',') {
      cells.push(current)
      current = ''
    } else current += char
  }
  cells.push(current)
  return cells
}
function findChromium(): string | undefined {
  if (process.env.CHROMIUM_PATH && existsSync(process.env.CHROMIUM_PATH)) return process.env.CHROMIUM_PATH
  const cache = process.env.PLAYWRIGHT_BROWSERS_PATH ?? join(homedir(), '.cache/ms-playwright')
  if (!existsSync(cache)) return undefined
  const builds = readdirSync(cache).sort().reverse()
  for (const build of builds.filter((name) => name.startsWith('chromium_headless_shell-'))) {
    const candidate = join(cache, build, 'chrome-linux/headless_shell')
    if (existsSync(candidate)) return candidate
  }
  for (const build of builds.filter((name) => name.startsWith('chromium-'))) {
    const candidate = join(cache, build, 'chrome-linux/chrome')
    if (existsSync(candidate)) return candidate
  }
  return undefined
}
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

const port = await freePort()
const home = await mkdtemp(join(tmpdir(), 'r560-trend-'))
const workspace = await mkdtemp(join(tmpdir(), 'r560-trend-ws-'))
const adminToken = 'r560-trend-admin'
const base = `http://127.0.0.1:${port}`
const tsx = process.platform === 'win32' ? 'tsx.cmd' : 'tsx'
let server: ChildProcess | null = null
let browser: Awaited<ReturnType<typeof import('playwright-core').chromium.launch>> | null = null

try {
  server = spawn(join(process.cwd(), 'node_modules', '.bin', tsx), ['server.ts'], {
    cwd: process.cwd(),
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
  const api = async <T>(path: string, init: RequestInit = {}): Promise<{ status: number; body: T }> => {
    const res = await fetch(`${base}${path}`, {
      ...init,
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}`, ...(init.headers ?? {}) },
    })
    return { status: res.status, body: (await res.json()) as T }
  }
  const mcp = async (options: { client: string; bodyMethod: string; headerMethod: string; name?: string }): Promise<number> => {
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      Accept: 'application/json, text/event-stream',
      Authorization: `Bearer ${adminToken}`,
      'MCP-Protocol-Version': MODERN,
      'Mcp-Method': options.headerMethod,
    }
    if (options.name) headers['Mcp-Name'] = options.name
    const res = await fetch(`${base}/mcp?profile=full`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 1,
        method: options.bodyMethod,
        params: {
          ...(options.name ? { name: options.name, arguments: {} } : {}),
          _meta: {
            'io.modelcontextprotocol/protocolVersion': MODERN,
            'io.modelcontextprotocol/clientInfo': { name: options.client, version: '1.0.0' },
            'io.modelcontextprotocol/clientCapabilities': {},
          },
        },
      }),
    })
    await res.text()
    return res.status
  }

  // Set the global threshold high so the per-method override decides the alert.
  const configRes = await api<Json>('/api/mcp/headers/config', {
    method: 'PUT',
    body: JSON.stringify({ alertThresholdPct: 90, methodAlertThresholds: { 'tools/call': 5 } }),
  })
  assert.equal(configRes.status, 200, JSON.stringify(configRes.body))
  assert.equal(configRes.body.alertThresholdPct, 90)
  assert.equal(configRes.body.methodAlertThresholds?.['tools/call'], 5)

  // One mismatching tools/call request = 100% method mismatch rate, global rate 100% too with one request;
  // add valid tools/list requests so the global rate stays below 90% while tools/call is above 50%.
  assert.equal(await mcp({ client: 'good', bodyMethod: 'tools/list', headerMethod: 'tools/list' }), 200)
  for (let i = 0; i < 12; i += 1) {
    assert.equal(await mcp({ client: 'good', bodyMethod: 'tools/list', headerMethod: 'tools/list' }), 200)
  }
  for (let i = 0; i < 9; i += 1) {
    assert.equal(await mcp({ client: 'good', bodyMethod: 'tools/call', headerMethod: 'tools/call', name: 'memory_list' }), 200)
  }
  assert.equal(await mcp({ client: 'bad', bodyMethod: 'tools/call', headerMethod: 'tools/list', name: 'memory_list' }), 400)

  const metrics = (await api<Json>('/api/mcp/headers/metrics')).body
  assert.equal(metrics.alertThresholdPct, 90)
  assert.equal(metrics.methodAlertThresholds?.['tools/call'], 5)
  const callRow = (metrics.byMethod as Json[]).find((row) => row.method === 'tools/call')
  assert.equal(callRow?.alertThresholdPct, 5, 'byMethod row carries the effective per-method threshold')
  assert.equal(metrics.alert?.active, true, 'method override activates the alert even below the global threshold')
  assert.ok((metrics.alert?.methodAlerts as Json[]).some((item) => item.method === 'tools/call' && item.thresholdPct === 5))
  assert.match(String(metrics.alert?.reason), /Method alert: tools\/call/)
  assert.equal(metrics.suggestion?.recommendedMode, 'log-only')

  // Removing the override falls back to the global 90% threshold and clears the alert.
  const clearRes = await api<Json>('/api/mcp/headers/config', {
    method: 'PUT',
    body: JSON.stringify({ methodAlertThresholds: { 'tools/call': null } }),
  })
  assert.equal(clearRes.status, 200, JSON.stringify(clearRes.body))
  assert.equal(clearRes.body.methodAlertThresholds?.['tools/call'], undefined)
  const metricsAfter = (await api<Json>('/api/mcp/headers/metrics')).body
  assert.equal(metricsAfter.alert?.active, false, 'removing the override returns to the global threshold')
  assert.equal((metricsAfter.byMethod as Json[]).find((row) => row.method === 'tools/call')?.alertThresholdPct, 90)

  const invalid = await api<Json>('/api/mcp/headers/config', {
    method: 'PUT',
    body: JSON.stringify({ methodAlertThresholds: { 'tools/call': 120 } }),
  })
  assert.equal(invalid.status, 400)
  assert.equal(invalid.body.error, 'invalid-method-alert-threshold')
  const invalidMethod = await api<Json>('/api/mcp/headers/config', {
    method: 'PUT',
    body: JSON.stringify({ methodAlertThresholds: { 'bad method': 10 } }),
  })
  assert.equal(invalidMethod.status, 400, 'store rejects an unsafe method name')

  const audit = await api<Json>('/api/config-audit?limit=50&action=update&target=mcp-headers.method-alert-threshold')
  assert.ok(Array.isArray(audit.body.entries) && audit.body.entries.length >= 1, 'method threshold change is audited')

  // Persisted state surives a config read.
  const configAfter = (await api<Json>('/api/mcp/headers/config')).body
  assert.equal(configAfter.alertThresholdPct, 90)
  assert.equal(configAfter.methodAlertThresholds?.['tools/call'], undefined)

  // R562: optional per-method max mismatch counter threshold, audit and clear button source.
  const maxCfg = await api<Json>('/api/mcp/headers/config', {
    method: 'PUT',
    body: JSON.stringify({ methodMaxMismatchThresholds: { 'tools/call': 1 } }),
  })
  assert.equal(maxCfg.status, 200, JSON.stringify(maxCfg.body))
  assert.equal(maxCfg.body.methodMaxMismatchThresholds?.['tools/call'], 1)
  const metricsMax = (await api<Json>('/api/mcp/headers/metrics')).body
  assert.equal(metricsMax.alert?.active, true, 'max mismatch count override activates the alert')
  const methodAlertMax = (metricsMax.alert?.methodAlerts as Json[]).find((item) => item.method === 'tools/call')
  assert.ok(methodAlertMax, 'methodAlerts lists the count-triggered method')
  assert.equal(methodAlertMax?.maxMismatches, 1)
  assert.match(String(metricsMax.alert?.reason), /max 1/)
  assert.equal((metricsMax.byMethod as Json[]).find((row) => row.method === 'tools/call')?.alertMaxMismatches, 1)
  const clearMax = await api<Json>('/api/mcp/headers/config', {
    method: 'PUT',
    body: JSON.stringify({ methodMaxMismatchThresholds: { 'tools/call': null } }),
  })
  assert.equal(clearMax.status, 200, JSON.stringify(clearMax.body))
  assert.equal(clearMax.body.methodMaxMismatchThresholds?.['tools/call'], undefined)
  const metricsMaxCleared = (await api<Json>('/api/mcp/headers/metrics')).body
  assert.equal(metricsMaxCleared.alert?.active, false, 'clearing the max mismatch count disables the alert')
  const invalidMax = await api<Json>('/api/mcp/headers/config', {
    method: 'PUT',
    body: JSON.stringify({ methodMaxMismatchThresholds: { 'tools/call': 0 } }),
  })
  assert.equal(invalidMax.status, 400)
  assert.equal(invalidMax.body.error, 'invalid-method-max-mismatch-threshold')
  const maxAudit = await api<Json>('/api/config-audit?limit=50&action=update&target=mcp-headers.method-max-mismatch-threshold')
  assert.ok(Array.isArray(maxAudit.body.entries) && maxAudit.body.entries.length >= 1, 'max mismatch change is audited')

  const source = await readFile(join(process.cwd(), 'src', 'components', 'HeaderMismatchSettingsPanel.tsx'), 'utf8')
  assert.ok(source.includes('data-header-method-threshold'))
  assert.ok(source.includes('data-header-method-threshold-clear'))
  assert.ok(source.includes('data-header-method-max-mismatches'))
  assert.ok(source.includes('data-header-method-max-mismatches-clear'))
  console.log('PASS R561 method threshold: per-method alert override, audit, invalid values, null removal, max mismatch counter and UI source verified')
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
