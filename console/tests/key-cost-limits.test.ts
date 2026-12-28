/**
 * R550 per-key cost limits regression suite.
 *
 * Covers:
 * - budget config accepts calls, tokens and USD limits (default hard cutoff);
 * - 80% warning state on calls and 100% hard cutoff with a clear error;
 * - structured log entry for the cutoff;
 * - state in the console API and in GET /api/observability/tools.
 *
 * Run from console/:
 *   npx tsx tests/key-cost-limits.test.ts
 */
import assert from 'node:assert/strict'
import { spawn, type ChildProcess } from 'node:child_process'
import { mkdtemp, rm } from 'node:fs/promises'
import { createServer as createNetServer } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import {
  buildTokenBudgetSnapshot,
  normalizeTokenBudgetConfig,
} from '../agent-env-mcp-server/src/lib/token-period-budget.js'

type Json = Record<string, any>
const MODERN = '2026-07-28'

// ---- Unit checks: calls dimension, warning at 80%, stop at 100% ----
const parsed = normalizeTokenBudgetConfig({ period: 'day', limitTokens: 1000, limitUsd: 5, limitCalls: 5 })
assert.equal(parsed.ok, true)
if (!parsed.ok) throw new Error('budget parse failed')
assert.equal(parsed.value?.limitCalls, 5)
assert.equal(parsed.value?.limitTokens, 1000)
assert.equal(parsed.value?.limitUsd, 5)
assert.equal(parsed.value?.mode, 'enforce', 'new budgets default to hard enforcement')
assert.equal(parsed.value?.warningPct, 80)

const onlyCalls = normalizeTokenBudgetConfig({ limitCalls: 4 })
assert.equal(onlyCalls.ok, true, 'a calls-only budget is valid')

const counters = { windowStart: new Date().toISOString(), windowEnd: new Date(Date.now() + 86_400_000).toISOString(), tokens: 0, usd: 0 }
const warnSnapshot = buildTokenBudgetSnapshot({
  config: { period: 'day', limitTokens: null, limitUsd: null, limitCalls: 5, warningPct: 80, mode: 'enforce', inputUsdPerMTok: null, outputUsdPerMTok: null },
  counters: { ...counters, calls: 4 },
})
assert.equal(warnSnapshot.state, 'warning', '80% of calls is a warning')
assert.equal(warnSnapshot.usedCallsPct, 80)
assert.equal(warnSnapshot.limitCalls, 5)
assert.equal(warnSnapshot.remainingCalls, 1)
assert.equal(warnSnapshot.blocked, false)

const stopSnapshot = buildTokenBudgetSnapshot({
  config: { period: 'day', limitTokens: null, limitUsd: null, limitCalls: 5, warningPct: 80, mode: 'enforce', inputUsdPerMTok: null, outputUsdPerMTok: null },
  counters: { ...counters, calls: 5 },
})
assert.equal(stopSnapshot.state, 'stop')
assert.equal(stopSnapshot.exceeded, true)
assert.equal(stopSnapshot.exceededBy, 'calls')
assert.equal(stopSnapshot.blocked, true, '100% is a hard cutoff')
assert.match(stopSnapshot.message, /5 \/ 5 calls/)
assert.equal(stopSnapshot.remainingCalls, 0)

// ---- Real server checks ----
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
const home = await mkdtemp(join(tmpdir(), 'r550-limits-'))
const workspace = await mkdtemp(join(tmpdir(), 'r550-limits-ws-'))
const adminToken = 'r550-limits-admin'
const base = `http://127.0.0.1:${port}`
const tsx = process.platform === 'win32' ? 'tsx.cmd' : 'tsx'
const stderrLines: string[] = []
let server: ChildProcess | null = null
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
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  })
  server.stderr?.on('data', (chunk: Buffer) => stderrLines.push(chunk.toString('utf8')))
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
    body: JSON.stringify({ label: 'r550-limited-agent', role: 'agent', scopes: ['mcp:call'] }),
  })
  assert.equal(created.status, 201)
  const tokenId = String(created.body.record.id)
  const agentToken = String(created.body.token)

  const budget = await api<Json>(`/api/tokens/${tokenId}/budget`, {
    method: 'PUT',
    body: JSON.stringify({ period: 'day', limitCalls: 5, limitTokens: 1_000_000, limitUsd: 100, warningPct: 80 }),
  })
  assert.equal(budget.status, 200)
  assert.equal(budget.body.budget.limitCalls, 5)
  assert.equal(budget.body.budget.mode, 'enforce')

  async function callTool(method: 'memory_list'): Promise<{ status: number; retryAfter: string | null; result: Json; text: string }> {
    const res = await fetch(`${base}/mcp?profile=full&session=r550-limits-${Date.now()}-${Math.random()}`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json, text/event-stream',
        Authorization: `Bearer ${agentToken}`,
        'MCP-Protocol-Version': MODERN,
        'Mcp-Method': 'tools/call',
        'Mcp-Name': method,
      },
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 1,
        method: 'tools/call',
        params: {
          name: method,
          arguments: {},
          _meta: {
            'io.modelcontextprotocol/protocolVersion': MODERN,
            'io.modelcontextprotocol/clientInfo': { name: 'r550-limits-test', version: '1.0.0' },
            'io.modelcontextprotocol/clientCapabilities': {},
          },
        },
      }),
    })
    const text = await res.text()
    const payload = payloadOf(res.headers.get('content-type') ?? '', text)
    const result = (payload.result ?? {}) as Json
    const contentText = ((result.content as Array<{ text?: string }> | undefined) ?? [])
      .map((block) => block.text ?? '')
      .join('\n')
    return { status: res.status, retryAfter: res.headers.get('retry-after'), result, text: contentText }
  }

  // Four calls reach 80% of 5 and show the warning state.
  let lastCall: Awaited<ReturnType<typeof callTool>> | null = null
  for (let i = 1; i <= 4; i += 1) {
    lastCall = await callTool('memory_list')
    assert.equal(lastCall.status, 200, `call ${i} must run: ${lastCall.text}`)
    assert.equal(lastCall.result.isError, undefined, `call ${i} must not be an error`)
  }
  const warnMeta = lastCall!.result._meta?.tokenBudget as Json
  assert.equal(warnMeta.state, 'warning', '4 of 5 calls is an 80% warning')
  assert.equal(warnMeta.calls, 4)
  assert.equal(warnMeta.limitCalls, 5)
  assert.equal(warnMeta.usedCallsPct, 80)
  assert.equal(warnMeta.blocked, false)

  // The fifth call runs and crosses 100%; the sixth is cut off hard.
  const fifth = await callTool('memory_list')
  assert.equal(fifth.status, 200)
  assert.equal((fifth.result._meta?.tokenBudget as Json).state, 'stop')
  const sixth = await callTool('memory_list')
  assert.equal(sixth.status, 429, 'hard cutoff returns HTTP 429 with Retry-After')
  assert.ok(Number(sixth.retryAfter) >= 1, 'Retry-After is present')
  assert.equal(sixth.result.isError, true)
  assert.equal(sixth.result.structuredContent?.code, 'TOKEN_BUDGET_EXCEEDED')
  assert.equal(sixth.result._meta?.tokenBudget?.state, 'stop')
  assert.equal(sixth.result._meta?.tokenBudget?.exceededBy, 'calls')
  assert.equal(sixth.result._meta?.tokenBudget?.blocked, true)
  assert.match(sixth.text, /5 \/ 5 calls/, 'error names the calls limit')
  assert.match(sixth.text, /hard cutoff at 100%/, 'error explains the hard cutoff')
  assert.match(sixth.text, /was not run/i, 'error says the tool did not run')

  // The structured log has the cutoff line with calls/tokens/USD state.
  let logFound = false
  for (let attempt = 0; attempt < 40; attempt += 1) {
    const log = stderrLines.join('')
    if (log.includes('tools/call token budget:') && log.includes('exceededBy=calls') && log.includes('calls=5/5')) {
      logFound = true
      break
    }
    await new Promise((resolve) => setTimeout(resolve, 50))
  }
  assert.ok(logFound, `structured log must contain the cutoff entry; got: ${stderrLines.join('').slice(-800)}`)

  // State is visible in GET /api/observability/tools.
  const observability = await api<Json>('/api/observability/tools?windowMinutes=60')
  assert.equal(observability.status, 200)
  const keyLimits = observability.body.keyCostLimits as Json
  assert.equal(keyLimits.restricted, false)
  assert.equal(keyLimits.defaultMode, 'enforce')
  const row = (keyLimits.items as Json[]).find((item) => item.tokenId === tokenId)
  assert.ok(row, 'configured token appears in keyCostLimits')
  assert.equal(row.state, 'stop')
  assert.equal(row.hardCutoff, true)
  assert.equal(row.warning, true)
  assert.equal(row.snapshot.limitCalls, 5)
  assert.equal(row.snapshot.calls, 5)
  assert.ok((keyLimits.summary as Json).stopped >= 1)
  assert.ok((keyLimits.summary as Json).hardCutoff >= 1)

  console.log(`PASS key cost limits: warning=80% calls=5/5 hardCutoff=429 observability=stopped`)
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
  await rm(home, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 })
  await rm(workspace, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 })
}
