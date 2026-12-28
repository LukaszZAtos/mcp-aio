/**
 * R551 per-key budget editor and scoped limits regression suite.
 *
 * Covers:
 * - server validation with readable errors for group/model limits;
 * - calls/tokens/USD limits, warning threshold, enforce/log-only mode;
 * - group limit enforcement with a group-scoped error and counter;
 * - model override inheritance from the group/key budget (resolver + store);
 * - every budget change recorded through recordConfigAudit.
 *
 * Run from console/:
 *   npx tsx tests/r551-budget-editor.test.ts
 */
import assert from 'node:assert/strict'
import { spawn, type ChildProcess } from 'node:child_process'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { createServer as createNetServer } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import {
  normalizeTokenBudgetConfig,
  resolveTokenBudgetConfig,
  type TokenBudgetConfig,
} from '../agent-env-mcp-server/src/lib/token-period-budget.js'
import { TokenBudgetStore } from '../agent-env-mcp-server/src/store/token-budgets.js'

type Json = Record<string, any>
const MODERN = '2026-07-28'

// ---- 1. Resolver and scoped counter unit checks ----
{
  const parsed = normalizeTokenBudgetConfig({
    period: 'day',
    limitTokens: 100_000,
    limitCalls: 100,
    warningPct: 80,
    mode: 'enforce',
    groupLimits: { memory: { limitCalls: 1, limitTokens: 5000 } },
    modelLimits: { 'r551-model': { limitCalls: 2 } },
  })
  assert.equal(parsed.ok, true)
  const base = (parsed as { ok: true; value: TokenBudgetConfig }).value
  assert.equal(base.groupLimits?.memory.limitCalls, 1)
  assert.equal(base.modelLimits?.['r551-model'].limitCalls, 2)
  assert.equal(base.modelLimits?.['r551-model'].limitTokens, undefined, 'model override only stores explicit fields')
  const group = resolveTokenBudgetConfig(base, 'group', 'memory')
  assert.ok(group)
  assert.equal(group.limitCalls, 1)
  assert.equal(group.limitTokens, 5000)
  assert.equal(group.limitUsd, base.limitUsd, 'unspecified group limit inherits base')
  assert.equal(group.warningPct, 80)
  const model = resolveTokenBudgetConfig(base, 'model', 'r551-model', group)
  assert.ok(model)
  assert.equal(model.limitCalls, 2, 'model overrides group call limit')
  assert.equal(model.limitTokens, 5000, 'model inherits group token limit')
  assert.equal(model.warningPct, 80, 'model inherits group/key warning threshold')
  const modelInheritsGroup = normalizeTokenBudgetConfig({
    period: 'day',
    limitTokens: 1000,
    mode: 'log-only',
    groupLimits: { memory: { limitCalls: 1, warningPct: 55 } },
    modelLimits: { 'r551-model': { mode: 'enforce' } },
  })
  assert.equal(modelInheritsGroup.ok, true)
  const inherited = resolveTokenBudgetConfig(
    (modelInheritsGroup as { ok: true; value: TokenBudgetConfig }).value,
    'model',
    'r551-model',
    resolveTokenBudgetConfig(
      (modelInheritsGroup as { ok: true; value: TokenBudgetConfig }).value,
      'group',
      'memory',
    ),
  )
  assert.ok(inherited)
  assert.equal(inherited.limitCalls, 1, 'model inherits group call limit')
  assert.equal(inherited.warningPct, 55, 'model inherits group warning threshold')
  assert.equal(inherited.mode, 'enforce', 'model overrides mode')
  assert.equal(inherited.limitTokens, 1000, 'model inherits key token limit')

  const invalidGroup = normalizeTokenBudgetConfig({
    period: 'day',
    limitTokens: 1000,
    groupLimits: { memory: { mode: 'log-only' } },
  })
  assert.equal(invalidGroup.ok, false)
  assert.match(invalidGroup.ok ? '' : invalidGroup.error, /group "memory".*limitTokens, limitUsd or limitCalls/)

  const dir = await mkdtemp(join(tmpdir(), 'r551-budget-unit-'))
  try {
    const store = new TokenBudgetStore(join(dir, 'token-budget-state.json'))
    const scope = { key: 'group:memory', type: 'group' as const, name: 'memory' }
    const enforceParsed = normalizeTokenBudgetConfig({
      period: 'day',
      limitTokens: 1000,
      mode: 'enforce',
      groupLimits: { memory: { limitCalls: 1 } },
    })
    const cfg = (enforceParsed as { ok: true; value: TokenBudgetConfig }).value
    const scopedCfg = resolveTokenBudgetConfig(cfg, 'group', 'memory')!
    const charged = await store.chargeWithAlerts('tok_demo', scopedCfg, { tokens: 10, inputTokens: 5, outputTokens: 5 }, Date.now(), scope)
    assert.equal(charged.snapshot.scopeType, 'group')
    assert.equal(charged.snapshot.scopeName, 'memory')
    assert.equal(charged.snapshot.calls, 1)
    const inspected = await store.inspect('tok_demo', scopedCfg, Date.now(), scope)
    assert.equal(inspected.allowed, false, 'scoped group limit enforces')
    assert.equal(inspected.snapshot.blocked, true)
    assert.equal(inspected.snapshot.scopeType, 'group')
    const baseSnapshot = await store.inspect('tok_demo', cfg)
    assert.equal(baseSnapshot.snapshot.scopeType, undefined)
    assert.equal(baseSnapshot.snapshot.calls, 0, 'group counter is independent from the key counter')
    await store.charge('tok_demo', cfg, { tokens: 10 })
    assert.equal((await store.readCounter('tok_demo'))?.calls, 1)
    assert.equal((await store.readCounter('tok_demo', scope))?.calls, 1)
    await store.clear('tok_demo')
    assert.equal(await store.readCounter('tok_demo'), null)
    assert.equal(await store.readCounter('tok_demo', scope), null, 'clear removes scoped counters too')
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
}

// ---- 2. Real server API and runtime checks ----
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
const home = await mkdtemp(join(tmpdir(), 'r551-budget-'))
const workspace = await mkdtemp(join(tmpdir(), 'r551-budget-ws-'))
const adminToken = 'r551-budget-admin'
const base = `http://127.0.0.1:${port}`
const tsx = process.platform === 'win32' ? 'tsx.cmd' : 'tsx'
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
    body: JSON.stringify({ label: 'r551-budget-key', role: 'agent', scopes: ['mcp:call'] }),
  })
  assert.equal(created.status, 201)
  const tokenId = String(created.body.record.id)
  const agentToken = String(created.body.token)

  async function callMemoryList(extraArgs: Json = {}): Promise<Json> {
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
          arguments: { limit: 1, ...extraArgs },
          _meta: {
            'io.modelcontextprotocol/protocolVersion': MODERN,
            'io.modelcontextprotocol/clientInfo': { name: 'r551-budget-test', version: '1.0.0' },
            'io.modelcontextprotocol/clientCapabilities': {},
          },
        },
      }),
    })
    const text = await res.text()
    return payloadOf(res.headers.get('content-type') ?? '', text) as Json
  }

  function toolBody(payload: Json): Json {
    const text = ((payload.result?.content as Array<{ type?: string; text?: string }> | undefined) ?? [])
      .filter((block) => block.type === 'text')
      .map((block) => block.text ?? '')
      .join('\n')
    try {
      return JSON.parse(text) as Json
    } catch {
      return { text }
    }
  }

  // Readable server validation error for a malformed group limit.
  const invalid = await api<Json>(`/api/token-budgets/${tokenId}`, {
    method: 'PUT',
    body: JSON.stringify({
      budget: {
        period: 'day',
        limitTokens: 1000,
        groupLimits: { memory: { mode: 'log-only' } },
      },
    }),
  })
  assert.equal(invalid.status, 400, 'server rejects a group limit without a limit value')
  assert.match(String(invalid.body.error), /token budget group "memory" must set limitTokens, limitUsd or limitCalls/i)

  // Valid budget: base log-only + group limit + model override.
  const valid = await api<Json>(`/api/token-budgets/${tokenId}`, {
    method: 'PUT',
    body: JSON.stringify({
      budget: {
        period: 'day',
        limitCalls: 100,
        limitTokens: 100_000,
        limitUsd: 5,
        warningPct: 80,
        mode: 'log-only',
        groupLimits: { memory: { limitCalls: 1 } },
        modelLimits: { 'r551-model': { warningPct: 50 } },
      },
    }),
  })
  assert.equal(valid.status, 200, JSON.stringify(valid.body))
  assert.equal(valid.body.budget.mode, 'log-only')
  assert.equal(valid.body.budget.groupLimits.memory.limitCalls, 1)
  assert.equal(valid.body.budget.modelLimits['r551-model'].warningPct, 50)

  // Log-only: two calls are allowed even though the group limit of 1 is crossed.
  const logOnlyFirst = await callMemoryList()
  assert.notEqual(toolBody(logOnlyFirst).code, 'TOKEN_BUDGET_EXCEEDED')
  const logOnlySecond = await callMemoryList()
  const logOnlySecondBody = toolBody(logOnlySecond)
  assert.notEqual(logOnlySecondBody.code, 'TOKEN_BUDGET_EXCEEDED', 'log-only mode never blocks')
  assert.notEqual(logOnlySecond.result?.isError, true, 'log-only second call runs')
  await api<Json>(`/api/tokens/${tokenId}/budget`, { method: 'DELETE' })

  // Enforce: base allows many calls, group "memory" allows only one.
  const enforce = await api<Json>(`/api/token-budgets/${tokenId}`, {
    method: 'PUT',
    body: JSON.stringify({
      budget: {
        period: 'day',
        limitCalls: 50,
        limitTokens: 100_000,
        limitUsd: 5,
        warningPct: 80,
        mode: 'enforce',
        groupLimits: { memory: { limitCalls: 1 } },
        modelLimits: { 'r551-model': { warningPct: 50 } },
      },
    }),
  })
  assert.equal(enforce.status, 200)
  const first = await callMemoryList()
  assert.notEqual(toolBody(first).code, 'TOKEN_BUDGET_EXCEEDED', 'first group call is within the group limit')
  const second = await callMemoryList()
  assert.equal(second.result?.isError, true, 'second group call is refused')
  const secondBody = toolBody(second)
  assert.equal(secondBody.code, 'TOKEN_BUDGET_EXCEEDED')
  assert.match(String(secondBody.message), /group "memory"/, 'error names the group scope')
  const deniedMeta = second.result?._meta?.tokenBudget ?? secondBody.tokenBudget
  assert.equal(deniedMeta?.scopeType, 'group', `denial meta carries group scope: ${JSON.stringify(second)}`)
  assert.equal(deniedMeta?.scopeName, 'memory')

  // Every change goes through recordConfigAudit with before/after scoped limits.
  const audit = await api<Json>(`/api/config-audit?category=limit&target=${encodeURIComponent(tokenId)}&limit=20`)
  assert.equal(audit.status, 200)
  const entries = audit.body.entries as Json[]
  assert.ok(entries.length >= 3, `expected create/update/delete audit rows, got ${entries.length}`)
  assert.ok(entries.some((entry) => entry.after?.groupLimits?.memory?.limitCalls === 1), `group audit row missing: ${JSON.stringify(entries)}`)
  assert.ok(entries.some((entry) => entry.after?.modelLimits?.['r551-model']?.warningPct === 50))
  assert.ok(entries.some((entry) => entry.action === 'delete' && entry.after === null))

  // Editor component wires existing routes, calls/tokens/USD, warning, both modes and scopes.
  const editorSource = await readFile(join(process.cwd(), 'src', 'components', 'TokenBudgetEditor.tsx'), 'utf8')
  assert.ok(editorSource.includes('/api/token-budgets/'))
  assert.ok(editorSource.includes('/budget`'))
  assert.ok(editorSource.includes('log-only'))
  assert.ok(editorSource.includes('limitCalls') && editorSource.includes('limitTokens') && editorSource.includes('limitUsd'))
  assert.ok(editorSource.includes('groupLimits') && editorSource.includes('modelLimits'))
  console.log('PASS R551 budget editor: validation, log-only/enforce, group scope, model inheritance, audit rows')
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
