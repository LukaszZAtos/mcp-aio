/**
 * R553 budget scope history samples, sparkline and once-per-period scope alerts.
 *
 * Covers:
 * - sampled scope counters over time (calls/tokens/USD series);
 * - ScopeUsageSparkline static rendering from those samples;
 * - scope threshold alert fires once per period and only at/above warningPct,
 *   with one structured log line carrying scope, percent and limit;
 * - GET /api/token-budgets exposes samples on scoped snapshots.
 *
 * Run from console/:
 *   npx tsx tests/r553-budget-history-alerts.test.ts
 */
import assert from 'node:assert/strict'
import { spawn, type ChildProcess } from 'node:child_process'
import { mkdtemp, rm } from 'node:fs/promises'
import { createServer as createNetServer } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'

import { resolveTokenBudgetConfig, type TokenBudgetConfig } from '../agent-env-mcp-server/src/lib/token-period-budget.js'
import { normalizeTokenBudgetConfig } from '../agent-env-mcp-server/src/lib/token-period-budget.js'
import { TokenBudgetStore } from '../agent-env-mcp-server/src/store/token-budgets.js'
import ScopeUsageSparkline from '../src/components/ScopeUsageSparkline.js'
import { loadLang, setLang } from '../src/lib/i18n.js'

type Json = Record<string, any>
const MODERN = '2026-07-28'

// ---- 1. Store unit: sample series and once-only alert flags ----
const previousInterval = process.env.AGENT_ENV_TOKEN_BUDGET_SAMPLE_INTERVAL_MS
{
  const dir = await mkdtemp(join(tmpdir(), 'r553-budget-unit-'))
  process.env.AGENT_ENV_TOKEN_BUDGET_SAMPLE_INTERVAL_MS = '1000'
  try {
    const store = new TokenBudgetStore(join(dir, 'token-budget-state.json'))
    const parsed = normalizeTokenBudgetConfig({
      period: 'day',
      limitCalls: 100,
      limitTokens: 100_000,
      warningPct: 50,
      mode: 'enforce',
      groupLimits: { memory: { limitCalls: 4 } },
    })
    assert.equal(parsed.ok, true)
    const base = (parsed as { ok: true; value: TokenBudgetConfig }).value
    const groupConfig = resolveTokenBudgetConfig(base, 'group', 'memory')!
    const scope = { key: 'group:memory', type: 'group' as const, name: 'memory' }
    const t0 = Date.parse('2026-12-28T00:00:00.000Z')
    const first = await store.chargeWithAlerts('tok_series', groupConfig, { tokens: 10, inputTokens: 5, outputTokens: 5 }, t0, scope)
    assert.equal(first.alerts.warning, false, 'below warning threshold: no warning')
    assert.equal(first.alerts.exceeded, false)
    const second = await store.chargeWithAlerts('tok_series', groupConfig, { tokens: 10, inputTokens: 5, outputTokens: 5 }, t0 + 1000, scope)
    assert.equal(second.alerts.warning, true, '50% crossing fires one warning alert')
    assert.equal(second.snapshot.usedPct, 50)
    const third = await store.chargeWithAlerts('tok_series', groupConfig, { tokens: 10, inputTokens: 5, outputTokens: 5 }, t0 + 2000, scope)
    assert.equal(third.alerts.warning, false, 'same period above threshold does not repeat the warning alert')
    assert.equal(third.alerts.exceeded, false)
    const samples = await store.readSamples('tok_series', scope)
    assert.equal(samples.length, 3, 'three sampled points in time')
    assert.deepEqual(samples.map((sample) => sample.calls), [1, 2, 3], 'calls series increases per sample')
    assert.deepEqual(samples.map((sample) => sample.tokens), [10, 20, 30], 'tokens series increases per sample')
    assert.equal(samples[1]?.at, new Date(t0 + 1000).toISOString())
    assert.deepEqual(await store.readSamples('tok_series'), [], 'base counter has separate empty series')

    await loadLang('en')
    setLang('en')
    const markup = renderToStaticMarkup(
      React.createElement(ScopeUsageSparkline, {
        scopeType: 'group',
        scopeName: 'memory',
        samples,
        limitCalls: 4,
      }),
    )
    assert.ok(markup.includes('data-usage-sparkline="group:memory"'), 'sparkline data attribute rendered')
    assert.ok(markup.includes('data-sample-count="3"'), 'sample count rendered')
    assert.equal((markup.match(/<rect/g) ?? []).length, 3, 'one bar per sample')
    assert.ok(markup.includes('calls'), 'sparkline summary names the metric')
    assert.ok(markup.includes('75%'), 'sparkline summary shows percent of limit')
  } finally {
    if (previousInterval === undefined) delete process.env.AGENT_ENV_TOKEN_BUDGET_SAMPLE_INTERVAL_MS
    else process.env.AGENT_ENV_TOKEN_BUDGET_SAMPLE_INTERVAL_MS = previousInterval
    await rm(dir, { recursive: true, force: true })
  }
}

// ---- 2. Real server: one scope alert log at 50%, none below, samples in API ----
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

function payloadOf(contentType: string, text: string): Json {
  if (!contentType.includes('text/event-stream')) return JSON.parse(text) as Json
  const data = text
    .split('\n')
    .filter((line) => line.startsWith('data:'))
    .map((line) => line.slice(5).trim())
    .filter(Boolean)
  return JSON.parse(data[data.length - 1] ?? '{}') as Json
}

const port = await freePort()
const home = await mkdtemp(join(tmpdir(), 'r553-budget-'))
const workspace = await mkdtemp(join(tmpdir(), 'r553-budget-ws-'))
const adminToken = 'r553-budget-admin'
const base = `http://127.0.0.1:${port}`
const tsx = process.platform === 'win32' ? 'tsx.cmd' : 'tsx'
let server: ChildProcess | null = null
const stderr: string[] = []
try {
  server = spawn(join(process.cwd(), 'node_modules', '.bin', tsx), ['server.ts'], {
    cwd: process.cwd(),
    env: {
      ...process.env,
      NODE_ENV: 'test',
      PORT: String(port),
      AGENT_ENV_HOME: home,
      AGENT_ENV_WORKSPACE_DIR: workspace,
      AGENT_ENV_UI_TOKEN: adminToken,
      AGENT_ENV_DEMO: '',
      AGENT_ENV_SKILL_SYNC: '0',
      AGENT_ENV_TOKEN_BUDGET_SAMPLE_INTERVAL_MS: '1000',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  })
  server.stderr?.on('data', (chunk: Buffer) => stderr.push(chunk.toString('utf8')))
  const deadline = Date.now() + 60_000
  let up = false
  while (Date.now() < deadline) {
    try {
      const res = await fetch(`${base}/api/health`)
      if (res.ok) {
        up = true
        break
      }
    } catch {
      // not ready
    }
    await new Promise((resolve) => setTimeout(resolve, 200))
  }
  assert.ok(up, 'server did not start')

  const api = async <T>(path: string, init: RequestInit = {}): Promise<{ status: number; body: T }> => {
    const res = await fetch(`${base}${path}`, {
      ...init,
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}`, ...(init.headers ?? {}) },
    })
    return { status: res.status, body: (await res.json()) as T }
  }

  const created = await api<Json>('/api/tokens', {
    method: 'POST',
    body: JSON.stringify({ label: 'r553-budget-key', role: 'agent', scopes: ['mcp:call'] }),
  })
  assert.equal(created.status, 201)
  const tokenId = String(created.body.record.id)
  const agentToken = String(created.body.token)

  const budget = await api<Json>(`/api/token-budgets/${tokenId}`, {
    method: 'PUT',
    body: JSON.stringify({
      budget: {
        period: 'day',
        limitCalls: 100,
        limitTokens: 100_000,
        warningPct: 50,
        mode: 'enforce',
        groupLimits: { memory: { limitCalls: 4 } },
      },
    }),
  })
  assert.equal(budget.status, 200, JSON.stringify(budget.body))

  async function callMemoryList(): Promise<Json> {
    const res = await fetch(`${base}/mcp?profile=full`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json, text/event-stream',
        Authorization: `Bearer ${agentToken}`,
        'MCP-Protocol-Version': MODERN,
        'Mcp-Method': 'tools/call',
        'Mcp-Name': 'memory_list',
      },
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 1,
        method: 'tools/call',
        params: {
          name: 'memory_list',
          arguments: { limit: 1 },
          _meta: {
            'io.modelcontextprotocol/protocolVersion': MODERN,
            'io.modelcontextprotocol/clientInfo': { name: 'r553-history-test', version: '1.0.0' },
            'io.modelcontextprotocol/clientCapabilities': {},
          },
        },
      }),
    })
    const text = await res.text()
    return payloadOf(res.headers.get('content-type') ?? '', text) as Json
  }

  const call1 = await callMemoryList()
  const call2 = await callMemoryList()
  const call3 = await callMemoryList()
  assert.notEqual(call1.result?.isError, true)
  assert.notEqual(call2.result?.isError, true)
  assert.notEqual(call3.result?.isError, true)

  let scopeAlertLines: string[] = []
  for (let attempt = 0; attempt < 40; attempt += 1) {
    scopeAlertLines = stderr
      .join('')
      .split('\n')
      .filter((line) => line.includes('tools/call token budget scope alert') && line.includes('scope=group:memory'))
    if (scopeAlertLines.length >= 1) break
    await new Promise((resolve) => setTimeout(resolve, 50))
  }
  assert.equal(scopeAlertLines.length, 1, `one scope alert log at 50%, not at 25% or repeated at 75%: ${scopeAlertLines.join('\n')}`)
  assert.ok(scopeAlertLines[0]!.includes('threshold=warning'), 'alert line names warning threshold')
  assert.ok(scopeAlertLines[0]!.includes('scope=group:memory'), 'alert line names scope')
  assert.ok(scopeAlertLines[0]!.includes('pct=50'), 'alert line carries percentage')
  assert.ok(scopeAlertLines[0]!.includes('limit=4'), 'alert line carries limit')
  assert.equal(
    stderr.join('').split('\n').filter((line) => line.includes('token budget scope alert')).length,
    1,
    'no other scope alert line is emitted below or after the threshold',
  )

  const rows = await api<Json>('/api/token-budgets')
  const row = (rows.body.items as Json[]).find((item) => item.tokenId === tokenId)
  assert.ok(row)
  const groupScope = (row.scopedSnapshots as Json[]).find((item) => item.scopeType === 'group' && item.scopeName === 'memory')
  assert.ok(groupScope, 'group scoped snapshot exists')
  assert.equal(groupScope.snapshot?.calls, 3)
  assert.ok(Array.isArray(groupScope.samples) && groupScope.samples.length >= 1, 'scoped samples exposed through existing route')
  assert.ok(
    groupScope.samples[groupScope.samples.length - 1].calls >= 1 &&
      groupScope.samples[groupScope.samples.length - 1].calls <= groupScope.snapshot.calls,
    'last sample is in the current usage series',
  )
  assert.ok(Array.isArray(row.samples), 'base row also carries samples array')
  console.log('PASS R553 budget history: sampled series, sparkline markup, one scope alert at 50% with scope/pct/limit and no below-threshold alert')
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
