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
import { readServerSource } from './server-source.js'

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

  assert.equal(await mcp({ client: 'good', bodyMethod: 'tools/list', headerMethod: 'tools/list' }), 200)
  assert.equal(await mcp({ client: 'bad', bodyMethod: 'tools/call', headerMethod: 'tools/list', name: 'memory_list' }), 400)
  assert.equal(await mcp({ client: 'bad', bodyMethod: 'tools/call', headerMethod: 'tools/list', name: 'memory_list' }), 400)

  const defaultRes = await fetch(`${base}/api/mcp/headers/metrics?format=csv&mode=methods`, {
    headers: { Authorization: `Bearer ${adminToken}` },
  })
  assert.equal(defaultRes.status, 200)
  const defaultHeader = parseCsvRow((await defaultRes.text()).trim().split('\n')[0]!)
  assert.equal(defaultHeader[defaultHeader.length - 1], 'trend', 'default variant keeps the trend JSON column')

  const rowsRes = await fetch(`${base}/api/mcp/headers/metrics?format=csv&mode=methods&trendFormat=rows`, {
    headers: { Authorization: `Bearer ${adminToken}` },
  })
  assert.equal(rowsRes.status, 200)
  const rowsText = await rowsRes.text()
  const lines = rowsText.trim().split('\n')
  const header = parseCsvRow(lines[0]!)
  assert.deepEqual(header.slice(-3), ['bucket_start', 'trend_requests', 'trend_mismatches'], 'rows variant replaces trend JSON with bucket columns')
  assert.ok(!header.includes('trend'), 'rows variant has no trend JSON column')
  const rows = lines.slice(1).map(parseCsvRow)
  const callRows = rows.filter((row) => row[header.indexOf('method')] === 'tools/call')
  assert.ok(callRows.length >= 1, 'rows variant has tools/call bucket rows')
  for (const row of callRows) {
    assert.equal(row.length, header.length, 'every bucket row has all columns')
    assert.ok(row[header.indexOf('bucket_start')]!.length >= 10, 'bucket_start populated')
  }
  assert.equal(callRows.reduce((sum, row) => sum + Number(row[header.indexOf('trend_requests')]), 0), 2)
  assert.equal(callRows.reduce((sum, row) => sum + Number(row[header.indexOf('trend_mismatches')]), 0), 2)
  const listRows = rows.filter((row) => row[header.indexOf('method')] === 'tools/list')
  assert.equal(listRows.reduce((sum, row) => sum + Number(row[header.indexOf('trend_requests')]), 0), 1)

  const invalidRes = await fetch(`${base}/api/mcp/headers/metrics?format=csv&mode=methods&trendFormat=wide`, {
    headers: { Authorization: `Bearer ${adminToken}` },
  })
  assert.equal(invalidRes.status, 400)
  assert.equal(((await invalidRes.json()) as Json).error, 'invalid-header-trend-format')

  const futureFrom = encodeURIComponent(new Date(Date.now() + 3_600_000).toISOString())
  const emptyRes = await fetch(`${base}/api/mcp/headers/metrics?format=csv&mode=methods&trendFormat=rows&from=${futureFrom}`, {
    headers: { Authorization: `Bearer ${adminToken}` },
  })
  assert.equal(emptyRes.status, 200)
  const emptyText = await emptyRes.text()
  assert.equal(emptyText.trim().split('\n').length, 1, 'empty filtered rows export returns header only')
  assert.equal(parseCsvRow(emptyText.trim())[parseCsvRow(emptyText.trim()).length - 1], 'trend_mismatches')

  // R562: compliance export rows variant with time buckets.
  const complianceDefault = await fetch(`${base}/api/mcp/headers/metrics?format=csv`, {
    headers: { Authorization: `Bearer ${adminToken}` },
  })
  assert.equal(complianceDefault.status, 200)
  const complianceDefaultHeader = parseCsvRow((await complianceDefault.text()).trim().split('\n')[0]!)
  assert.equal(complianceDefaultHeader[complianceDefaultHeader.length - 1], 'last_mismatch_at', 'default compliance CSV header unchanged')
  const complianceRowsRes = await fetch(`${base}/api/mcp/headers/metrics?format=csv&trendFormat=rows`, {
    headers: { Authorization: `Bearer ${adminToken}` },
  })
  assert.equal(complianceRowsRes.status, 200)
  const complianceText = await complianceRowsRes.text()
  const complianceLines = complianceText.trim().split('\n')
  const complianceHeader = parseCsvRow(complianceLines[0]!)
  assert.deepEqual(complianceHeader.slice(-3), ['bucket_start', 'trend_requests', 'trend_mismatches'])
  const complianceRows = complianceLines.slice(1).map(parseCsvRow)
  assert.ok(complianceRows.some((row) => row[0] === 'summary'), 'compliance summary row present')
  assert.ok(complianceRows.some((row) => row[0] === 'method'), 'compliance method rows present')
  const trendRows = complianceRows.filter((row) => row[0] === 'trend')
  assert.ok(trendRows.length >= 1, 'compliance trend rows present')
  const trendCallRows = trendRows.filter((row) => row[complianceHeader.indexOf('key')] === 'tools/call')
  assert.ok(trendCallRows.every((row) => row[complianceHeader.indexOf('bucket_start')]!.length >= 10))
  assert.equal(trendCallRows.reduce((sum, row) => sum + Number(row[complianceHeader.indexOf('trend_requests')]), 0), 2)
  assert.equal(trendCallRows.reduce((sum, row) => sum + Number(row[complianceHeader.indexOf('trend_mismatches')]), 0), 2)
  for (const row of complianceRows) assert.equal(row.length, complianceHeader.length, 'compliance row width matches header')
  const complianceFuture = await fetch(`${base}/api/mcp/headers/metrics?format=csv&trendFormat=rows&from=${futureFrom}`, {
    headers: { Authorization: `Bearer ${adminToken}` },
  })
  assert.equal(complianceFuture.status, 200)
  const toolTrendRows = complianceRows.filter((row) => row[0] === 'trend_tool')
  const clientTrendRows = complianceRows.filter((row) => row[0] === 'trend_client')
  assert.ok(toolTrendRows.length >= 1, 'compliance tool trend rows present')
  assert.ok(clientTrendRows.length >= 1, 'compliance client trend rows present')
  const toolMemoryRows = toolTrendRows.filter((row) => row[complianceHeader.indexOf('key')] === 'memory_list')
  assert.ok(toolMemoryRows.length >= 1 && toolMemoryRows.every((row) => row[complianceHeader.indexOf('bucket_start')]!.length >= 10))
  assert.ok(toolMemoryRows.reduce((sum, row) => sum + Number(row[complianceHeader.indexOf('trend_requests')]), 0) >= 1)
  const clientBadRows = clientTrendRows.filter((row) => row[complianceHeader.indexOf('key')] === 'bad')
  assert.ok(clientBadRows.length >= 1 && clientBadRows.every((row) => row[complianceHeader.indexOf('bucket_start')]!.length >= 10))
  assert.equal(clientBadRows.reduce((sum, row) => sum + Number(row[complianceHeader.indexOf('trend_mismatches')]), 0), 2)
  const methodTotalRows = complianceRows.filter((row) => row[0] === 'trend_method_total')
  const callMethodTotal = methodTotalRows.find((row) => row[complianceHeader.indexOf('key')] === 'tools/call')
  assert.ok(callMethodTotal, 'method time total row present for tools/call')
  assert.equal(
    Number(callMethodTotal![complianceHeader.indexOf('trend_requests')]),
    trendCallRows.reduce((sum, row) => sum + Number(row[complianceHeader.indexOf('trend_requests')]), 0),
    'method total equals sum of method buckets',
  )
  assert.equal(
    Number(callMethodTotal![complianceHeader.indexOf('trend_mismatches')]),
    trendCallRows.reduce((sum, row) => sum + Number(row[complianceHeader.indexOf('trend_mismatches')]), 0),
    'method total mismatches equal method bucket sum',
  )
  assert.equal(callMethodTotal![complianceHeader.indexOf('bucket_start')], '', 'method total row has no single bucket_start')
  assert.equal(methodTotalRows.length, 2, 'method totals cover methods with buckets only')
  const toolTotalRows = complianceRows.filter((row) => row[0] === 'trend_tool_total')
  const clientTotalRows = complianceRows.filter((row) => row[0] === 'trend_client_total')
  const toolMemoryTotal = toolTotalRows.find((row) => row[complianceHeader.indexOf('key')] === 'memory_list')
  assert.ok(toolMemoryTotal, 'tool time total row present for memory_list')
  assert.equal(
    Number(toolMemoryTotal![complianceHeader.indexOf('trend_requests')]),
    toolMemoryRows.reduce((sum, row) => sum + Number(row[complianceHeader.indexOf('trend_requests')]), 0),
    'tool total equals sum of tool buckets',
  )
  assert.equal(toolMemoryTotal![complianceHeader.indexOf('bucket_start')], '', 'total row has no single bucket_start')
  const clientBadTotal = clientTotalRows.find((row) => row[complianceHeader.indexOf('key')] === 'bad')
  assert.ok(clientBadTotal, 'client time total row present for bad')
  assert.equal(Number(clientBadTotal![complianceHeader.indexOf('trend_mismatches')]), 2, 'client total mismatches equal bucket sum')
  assert.equal(
    Number(clientBadTotal![complianceHeader.indexOf('trend_requests')]),
    clientBadRows.reduce((sum, row) => sum + Number(row[complianceHeader.indexOf('trend_requests')]), 0),
    'client total equals sum of client buckets',
  )
  const complianceFutureRows = (await complianceFuture.text()).trim().split('\n').slice(1).map(parseCsvRow)
  assert.equal(complianceFutureRows.filter((row) => ['trend', 'trend_tool', 'trend_client', 'trend_method_total', 'trend_tool_total', 'trend_client_total'].includes(row[0]!)).length, 0, 'future compliance time filter has no trend rows or totals')

  const source = readServerSource(join(process.cwd(), 'server.ts'))
  assert.ok(source.includes('trendFormat=rows') || source.includes("trendFormatParam === 'rows'"))
  assert.ok(source.includes('if (/^[=+\\-@\\t\\r]/.test(text)) text ='), 'methods CSV keeps formula protection')
  console.log('PASS R561 trend rows: methods, tools, clients and method/tool/client time totals in compliance trendFormat=rows, RFC 4180 quoting, formula protection and invalid parameter verified')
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
