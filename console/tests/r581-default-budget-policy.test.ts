/**
 * R581 default per-key budget policy tests.
 *
 * Covers: built-in default policy, custom operator policy, cutoff on new keys,
 * per-key opt-out, global disable, existing keys unchanged, metering meta and
 * console visibility.
 *
 * Run from console/:
 *   npx tsx tests/r581-default-budget-policy.test.ts
 */
import assert from 'node:assert/strict'
import { spawn, type ChildProcess } from 'node:child_process'
import { mkdtemp, rm } from 'node:fs/promises'
import { createServer as createNetServer } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'

import { TokenStore } from '../agent-env-mcp-server/src/store/tokens.js'
import TokenBudgetEditor from '../src/components/TokenBudgetEditor'
import { loadLang, setLang } from '../src/lib/i18n'

type Json = Record<string, any>
const MODERN = '2026-07-28'

// ---- 1. TokenStore unit checks ----
const unitDir = await mkdtemp(join(tmpdir(), 'r581-budget-unit-'))
try {
  const store = new TokenStore(join(unitDir, 'tokens.json'))
  await store.init()
  const builtinInfo = await store.getDefaultBudgetPolicy()
  assert.equal(builtinInfo.source, 'builtin')
  assert.equal(builtinInfo.enabled, true)
  assert.equal(builtinInfo.policy?.mode, 'enforce')
  assert.equal(builtinInfo.policy?.period, 'day')
  assert.equal(builtinInfo.policy?.limitCalls, 1000)

  const first = await store.create({ label: 'default-key', role: 'agent', scopes: ['mcp:call'] })
  assert.equal(first.budget?.limitCalls, 1000, 'new key receives the built-in default budget')
  assert.deepEqual(await store.getBudget(first.record.id), first.budget)

  const optOutNull = await store.create({
    label: 'opt-out-null',
    role: 'agent',
    scopes: ['mcp:call'],
    budget: null,
  })
  assert.equal(optOutNull.budget, null, 'explicit budget:null opts out')
  assert.equal(await store.getBudget(optOutNull.record.id), null)

  const optOutFlag = await store.create({
    label: 'opt-out-flag',
    role: 'agent',
    scopes: ['mcp:call'],
    useDefaultBudget: false,
  })
  assert.equal(optOutFlag.budget, null, 'useDefaultBudget:false opts out')

  const custom = await store.setDefaultBudgetPolicy({
    period: 'day',
    limitCalls: 2,
    limitTokens: 500,
    limitUsd: 1,
    warningPct: 80,
    mode: 'enforce',
  })
  assert.equal(custom.ok, true)
  if (!custom.ok) throw new Error('custom policy save failed')
  assert.equal(custom.policy?.limitCalls, 2)
  assert.equal((await store.getDefaultBudgetPolicy()).source, 'configured')

  const second = await store.create({ label: 'custom-key', role: 'agent', scopes: ['mcp:call'] })
  assert.equal(second.budget?.limitCalls, 2, 'new key receives the configured policy')
  assert.equal((await store.getBudget(first.record.id))?.limitCalls, 1000, 'existing key budget is unchanged')
  assert.equal((await store.getBudget(second.record.id))?.limitCalls, 2)

  const invalid = await store.setDefaultBudgetPolicy({ period: 'day' })
  assert.equal(invalid.ok, false, 'a policy without a limit is rejected')

  const disabled = await store.setDefaultBudgetPolicy({ enabled: false })
  assert.equal(disabled.ok, true)
  if (!disabled.ok) throw new Error('disable failed')
  assert.equal(disabled.policy, null)
  const disabledInfo = await store.getDefaultBudgetPolicy()
  assert.equal(disabledInfo.source, 'disabled')
  assert.equal(disabledInfo.policy, null)
  const third = await store.create({ label: 'disabled-key', role: 'agent', scopes: ['mcp:call'] })
  assert.equal(third.budget, null, 'disabled default policy leaves new keys unbudgeted')
  assert.equal((await store.getBudget(second.record.id))?.limitCalls, 2, 'existing key survives disabling the policy')

  const reset = await store.resetDefaultBudgetPolicy()
  assert.equal(reset.source, 'builtin')
  assert.equal(reset.policy?.limitCalls, 1000)
} finally {
  await rm(unitDir, { recursive: true, force: true }).catch(() => undefined)
}

// ---- 2. Real server HTTP checks ----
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
const home = await mkdtemp(join(tmpdir(), 'r581-budget-http-'))
const workspace = await mkdtemp(join(tmpdir(), 'r581-budget-ws-'))
const adminToken = 'r581-budget-admin'
const base = `http://127.0.0.1:${port}`
let server: ChildProcess | null = null
try {
  server = spawn(join(process.cwd(), 'node_modules', '.bin', process.platform === 'win32' ? 'tsx.cmd' : 'tsx'), ['server.ts'], {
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

  const rpc = async (token: string, name: string): Promise<{ status: number; retryAfter: string | null; payload: Json; text: string }> => {
    const res = await fetch(`${base}/mcp?profile=full`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json, text/event-stream',
        Authorization: `Bearer ${token}`,
        'MCP-Protocol-Version': MODERN,
        'Mcp-Method': 'tools/call',
        'Mcp-Name': name,
      },
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 1,
        method: 'tools/call',
        params: {
          name,
          arguments: name === 'memory_list' ? { limit: 1 } : {},
          _meta: {
            'io.modelcontextprotocol/protocolVersion': MODERN,
            'io.modelcontextprotocol/clientInfo': { name: 'r581-budget-test', version: '1.0.0' },
            'io.modelcontextprotocol/clientCapabilities': {},
          },
        },
      }),
    })
    const bodyText = await res.text()
    const payload = payloadOf(res.headers.get('content-type') ?? '', bodyText)
    const resultText = ((payload.result?.content as Array<{ type?: string; text?: string }> | undefined) ?? [])
      .filter((block) => block.type === 'text')
      .map((block) => block.text ?? '')
      .join('\n')
    return { status: res.status, retryAfter: res.headers.get('retry-after'), payload, text: resultText }
  }

  // Built-in default visible through the admin API.
  const initialDefaults = await api<Json>('/api/token-budgets/defaults')
  assert.equal(initialDefaults.status, 200)
  assert.equal(initialDefaults.body.source, 'builtin')
  assert.equal(initialDefaults.body.policy?.limitCalls, 1000)
  assert.equal(initialDefaults.body.policy?.mode, 'enforce')

  // Existing key before the policy change keeps the built-in ceiling forever.
  const oldKey = await api<Json>('/api/tokens', {
    method: 'POST',
    body: JSON.stringify({ label: 'r581-old-key', role: 'agent', scopes: ['mcp:call'] }),
  })
  assert.equal(oldKey.status, 201)
  assert.equal(oldKey.body.budget?.limitCalls, 1000)
  const oldId = String(oldKey.body.record.id)
  const oldToken = String(oldKey.body.token)

  const configured = await api<Json>('/api/token-budgets/defaults', {
    method: 'PUT',
    body: JSON.stringify({
      policy: { period: 'day', limitCalls: 2, limitTokens: 100_000, limitUsd: 5, warningPct: 80, mode: 'enforce' },
    }),
  })
  assert.equal(configured.status, 200, JSON.stringify(configured.body))
  assert.equal(configured.body.source, 'configured')
  assert.equal(configured.body.policy.limitCalls, 2)

  const tokenBudgets = await api<Json>('/api/token-budgets')
  assert.equal(tokenBudgets.status, 200)
  assert.equal(tokenBudgets.body.defaultPolicy?.limitCalls, 2)
  assert.equal(tokenBudgets.body.defaultPolicySource, 'configured')
  const oldRow = (tokenBudgets.body.items as Json[]).find((row) => row.tokenId === oldId)
  assert.equal(oldRow?.budget?.limitCalls, 1000, 'existing key budget is not retroactively changed')

  const observability = await api<Json>('/api/observability/tools?windowMinutes=60')
  assert.equal(observability.status, 200)
  assert.equal(observability.body.keyCostLimits.defaultPolicy?.limitCalls, 2, 'default policy is visible in metering API')

  // New key gets the configured default; first calls below the cutoff succeed.
  const newKey = await api<Json>('/api/tokens', {
    method: 'POST',
    body: JSON.stringify({ label: 'r581-new-key', role: 'agent', scopes: ['mcp:call'] }),
  })
  assert.equal(newKey.status, 201)
  assert.equal(newKey.body.budget?.limitCalls, 2)
  const newToken = String(newKey.body.token)

  const first = await rpc(newToken, 'memory_list')
  assert.equal(first.status, 200, first.text)
  const firstMeta = first.payload.result?._meta?.tokenBudget as Json | undefined
  assert.equal(firstMeta?.limitCalls, 2)
  assert.equal(firstMeta?.calls, 1)
  assert.equal(firstMeta?.blocked, false)

  const second = await rpc(newToken, 'memory_list')
  assert.equal(second.status, 200, 'second call is still within the limit')
  const secondMeta = second.payload.result?._meta?.tokenBudget as Json | undefined
  assert.equal(secondMeta?.calls, 2)
  assert.equal(secondMeta?.state, 'stop')

  const third = await rpc(newToken, 'memory_list')
  assert.equal(third.status, 429, 'third call hits the hard cutoff')
  assert.ok(Number(third.retryAfter) >= 1, 'Retry-After is present')
  assert.match(third.text, /TOKEN_BUDGET_EXCEEDED/)
  assert.equal(third.payload.result?._meta?.tokenBudget?.blocked, true)

  // Per-key opt-out bypasses the default policy.
  const optOut = await api<Json>('/api/tokens', {
    method: 'POST',
    body: JSON.stringify({ label: 'r581-opt-out', role: 'agent', scopes: ['mcp:call'], useDefaultBudget: false }),
  })
  assert.equal(optOut.status, 201)
  assert.equal(optOut.body.budget, null)
  const optOutCall = await rpc(String(optOut.body.token), 'memory_list')
  assert.equal(optOutCall.status, 200)
  assert.equal(optOutCall.payload.result?._meta?.tokenBudget, undefined, 'opted-out key gets no budget meta')

  // Global disable leaves subsequent keys unbudgeted.
  const disabled = await api<Json>('/api/token-budgets/defaults', {
    method: 'PUT',
    body: JSON.stringify({ enabled: false }),
  })
  assert.equal(disabled.status, 200)
  assert.equal(disabled.body.enabled, false)
  assert.equal(disabled.body.policy, null)
  assert.equal(disabled.body.source, 'disabled')
  const afterDisable = await api<Json>('/api/token-budgets/defaults')
  assert.equal(afterDisable.body.policy, null)
  const noPolicyKey = await api<Json>('/api/tokens', {
    method: 'POST',
    body: JSON.stringify({ label: 'r581-no-policy', role: 'agent', scopes: ['mcp:call'] }),
  })
  assert.equal(noPolicyKey.body.budget, null)
  const noPolicyCall = await rpc(String(noPolicyKey.body.token), 'memory_list')
  assert.equal(noPolicyCall.status, 200)
  assert.equal(noPolicyCall.payload.result?._meta?.tokenBudget, undefined)

  // Existing old key still reports its original budget after disable.
  const oldCall = await rpc(oldToken, 'memory_list')
  assert.equal(oldCall.status, 200)
  assert.equal(oldCall.payload.result?._meta?.tokenBudget?.limitCalls, 1000)

  // ---- 3. Console visibility: default policy panel renders ----
  await loadLang('en')
  setLang('en')
  const markup = renderToStaticMarkup(
    React.createElement(TokenBudgetEditor as any, {
      items: [],
      defaultMode: 'enforce',
      defaultWarningPct: 80,
      defaultPolicy: {
        period: 'day',
        limitTokens: 100_000,
        limitUsd: 5,
        limitCalls: 2,
        warningPct: 80,
        mode: 'enforce',
      },
      defaultPolicySource: 'configured',
      onSaved: () => undefined,
    }),
  )
  assert.ok(markup.includes('data-default-budget-policy'), 'default budget panel renders in the console')
  assert.ok(markup.includes('data-default-budget-source="configured"'), 'policy source is shown')
  assert.ok(markup.includes('data-default-budget-enabled="true"'), 'policy enabled state is shown')
  assert.ok(markup.includes('Default key budget'), 'localized title is shown')
  assert.ok(markup.includes('data-default-budget-save'), 'save control is shown')
  assert.ok(markup.includes('data-default-budget-disable'), 'disable control is shown')

  console.log('PASS R581 default budget policy: builtin/custom cutoff, opt-out, global disable, existing keys unchanged, metering and console panel')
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
  await rm(home, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }).catch(() => undefined)
  await rm(workspace, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }).catch(() => undefined)
}
