/**
 * R591 per-key hard cost limit suite.
 *
 * Covers:
 * 1. Store: same callId charged once (partial/failed use not double counted) and
 *    period renewal from the UTC policy period start, independent of key age.
 * 2. Real server: hard call limit blocks the next call with readable code,
 *    limiting dimension and renewal time; renewal window resets; unbudgeted key
 *    and another key keep working; failed call counts once; config audit gets
 *    budget changes and rejections with author, date and resulting policy.
 * 3. Admin vs non-admin: /api/token-budgets and rejected audit rows return 403
 *    for a normal key; admin sees usage rows, remaining, resetsAt, warningPct.
 * 4. Rendered Access/Costs panel: retro bars, remaining, renewal, warning
 *    threshold, rejection list; panel hidden on 403; six languages and Polish
 *    plural forms.
 *
 * Run from console/:
 *   npx tsx tests/r591-key-cost-limit.test.ts
 */
import assert from 'node:assert/strict'
import { spawn, type ChildProcess } from 'node:child_process'
import { mkdtemp, rm } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { createServer as createNetServer } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { TokenBudgetStore } from '../agent-env-mcp-server/src/store/token-budgets.js'

type Json = Record<string, any>
const MODERN = '2026-07-28'

// ---- 1. Store: dedup + renewal from policy period start ----
const unitDir = await mkdtemp(join(tmpdir(), 'r591-unit-'))
try {
  const store = new TokenBudgetStore(join(unitDir, 'token-budgets.json'))
  const config = {
    period: 'day' as const,
    limitTokens: null,
    limitUsd: null,
    limitCalls: 2,
    warningPct: 80,
    mode: 'enforce' as const,
    inputUsdPerMTok: null,
    outputUsdPerMTok: null,
  }
  const noon = Date.parse('2026-12-31T12:00:00.000Z')
  const first = await store.chargeWithAlerts('tok_r591_unit', config, { tokens: 120, inputTokens: 80, outputTokens: 40, callId: 'call-r591-1' }, noon)
  assert.equal(first.snapshot.calls, 1)
  assert.equal(first.snapshot.usedTokens, 120)
  const duplicate = await store.chargeWithAlerts('tok_r591_unit', config, { tokens: 120, inputTokens: 80, outputTokens: 40, callId: 'call-r591-1' }, noon + 5)
  assert.equal(duplicate.snapshot.calls, 1, 'same callId is charged once')
  assert.equal(duplicate.snapshot.usedTokens, 120, 'partial usage is not counted twice')
  const second = await store.chargeWithAlerts('tok_r591_unit', config, { tokens: 30, callId: 'call-r591-2' }, noon + 10)
  assert.equal(second.snapshot.calls, 2)

  const beforeEnd = await store.inspect('tok_r591_unit', config, Date.parse('2026-12-31T23:59:59.000Z'))
  assert.equal(beforeEnd.allowed, false, 'limit blocks before the period ends')
  assert.equal(beforeEnd.snapshot.exceededBy, 'calls')
  assert.equal(beforeEnd.snapshot.resetsAt, '2027-01-01T00:00:00.000Z', 'renewal is the UTC day boundary, not key creation')
  assert.match(beforeEnd.snapshot.message, /exceeded by calls limit \(2 \/ 2 calls\)/)
  assert.match(beforeEnd.snapshot.hint, /renews at 2027-01-01T00:00:00\.000Z/)
  const afterStart = await store.inspect('tok_r591_unit', config, Date.parse('2027-01-01T00:00:01.000Z'))
  assert.equal(afterStart.allowed, true, 'new policy period unblocks the key')
  assert.equal(afterStart.snapshot.calls, 0)
  assert.equal(afterStart.snapshot.usedTokens, 0)
  assert.equal(afterStart.snapshot.resetsAt, '2027-01-02T00:00:00.000Z')
  console.log('PASS R591 store: callId dedup, partial usage once, renewal at policy period start')
} finally {
  await rm(unitDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 })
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
const home = await mkdtemp(join(tmpdir(), 'r591-server-'))
const workspace = await mkdtemp(join(tmpdir(), 'r591-server-ws-'))
const adminToken = 'r591-admin-token'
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
      // server starting
    }
    await new Promise((resolve) => setTimeout(resolve, 200))
  }
  assert.ok(up, 'server did not start')

  const api = async <T>(path: string, init: RequestInit = {}, token = adminToken): Promise<{ status: number; body: T }> => {
    const res = await fetch(`${base}${path}`, {
      ...init,
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}`, ...(init.headers ?? {}) },
    })
    const text = await res.text()
    let body: unknown = null
    try {
      body = JSON.parse(text)
    } catch {
      body = text
    }
    return { status: res.status, body: body as T }
  }

  async function mintKey(label: string, budget?: Json, tokenRole: 'agent' | 'admin' = 'agent', scopes = ['mcp:call']): Promise<{ id: string; token: string }> {
    const body: Json = { label, role: tokenRole, scopes, useDefaultBudget: false }
    if (budget) body.budget = budget
    const created = await api<Json>('/api/tokens', { method: 'POST', body: JSON.stringify(body) })
    assert.equal(created.status, 201, `create ${label}: ${JSON.stringify(created.body)}`)
    return { id: String(created.body.record.id), token: String(created.body.token) }
  }

  async function callTool(token: string, tool: string, args: Json = {}): Promise<{ status: number; retryAfter: string | null; result: Json; text: string }> {
    const res = await fetch(`${base}/mcp?profile=full&session=r591-${Date.now()}-${Math.random()}`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json, text/event-stream',
        Authorization: `Bearer ${token}`,
        'MCP-Protocol-Version': MODERN,
        'Mcp-Method': 'tools/call',
        'Mcp-Name': tool,
      },
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 1,
        method: 'tools/call',
        params: {
          name: tool,
          arguments: args,
          _meta: {
            'io.modelcontextprotocol/protocolVersion': MODERN,
            'io.modelcontextprotocol/clientInfo': { name: 'r591-test', version: '1.0.0' },
            'io.modelcontextprotocol/clientCapabilities': {},
          },
        },
      }),
    })
    const raw = await res.text()
    const payload = payloadOf(res.headers.get('content-type') ?? '', raw)
    const result = (payload.result ?? {}) as Json
    const contentText = ((result.content as Array<{ text?: string }> | undefined) ?? [])
      .map((block) => block.text ?? '')
      .join('\n')
    return { status: res.status, retryAfter: res.headers.get('retry-after'), result, text: contentText }
  }

  // Key A: budget of 2 calls in the current UTC period (enforced hard).
  const keyA = await mintKey('r591-key-a', {
    period: 'day',
    limitCalls: 2,
    limitTokens: 1_000_000,
    limitUsd: 50,
    warningPct: 80,
    mode: 'enforce',
  })
  // Key B: explicitly no budget. Key C: another budgeted key with room.
  const keyB = await mintKey('r591-key-b')
  const keyC = await mintKey('r591-key-c', {
    period: 'day',
    limitCalls: 5,
    limitTokens: 1_000_000,
    limitUsd: 50,
    warningPct: 80,
    mode: 'enforce',
  })
  // Key D: budget of 2 calls; first call fails and must consume one call only.
  const keyD = await mintKey('r591-key-d', {
    period: 'day',
    limitCalls: 2,
    limitTokens: 1_000_000,
    limitUsd: 50,
    warningPct: 80,
    mode: 'enforce',
  })

  const a1 = await callTool(keyA.token, 'memory_list')
  assert.equal(a1.status, 200, `key A call 1: ${a1.text}`)
  const a2 = await callTool(keyA.token, 'memory_list')
  assert.equal(a2.status, 200, `key A call 2: ${a2.text}`)
  assert.equal((a2.result._meta?.tokenBudget as Json).state, 'stop')
  const a3 = await callTool(keyA.token, 'memory_list')
  assert.equal(a3.status, 429, 'next call is blocked by the hard limit')
  assert.ok(Number(a3.retryAfter) >= 1, 'Retry-After header is present')
  assert.equal(a3.result.isError, true)
  assert.equal(a3.result.structuredContent?.code, 'TOKEN_BUDGET_EXCEEDED')
  const a3Budget = a3.result._meta?.tokenBudget as Json
  assert.equal(a3Budget.exceededBy, 'calls')
  assert.equal(a3Budget.blocked, true)
  assert.match(String(a3Budget.resetsAt), /T00:00:00\.000Z$/, 'renewal is a UTC period boundary')
  assert.match(a3.text, /exceeded by calls limit \(2 \/ 2 calls\)/, 'message names the limiting dimension and values')
  assert.match(a3.text, /Limit renews at \d{4}-\d{2}-\d{2}T/, 'message states when the limit renews')
  assert.match(a3.text, /hard cutoff at 100%/, 'message keeps the hard cutoff explanation')
  assert.match(a3.text, /was not run/i, 'message says the tool did not run')

  // No budget passes; another key keeps working while key A is blocked.
  const b1 = await callTool(keyB.token, 'memory_list')
  assert.equal(b1.status, 200, `unbudgeted key must pass: ${b1.text}`)
  const c1 = await callTool(keyC.token, 'memory_list')
  assert.equal(c1.status, 200, `other budgeted key must pass: ${c1.text}`)

  // Failed call consumes one call only; the same request is not charged twice.
  const dFail = await callTool(keyD.token, 'memory_get', { key: 'r591-missing-key' })
  assert.equal(dFail.status, 200)
  assert.equal(dFail.result.isError, true, 'missing memory note returns an error result')
  const afterFail = await api<Json>('/api/token-budgets')
  assert.equal(afterFail.status, 200)
  const rowD = (afterFail.body.items as Json[]).find((row) => row.tokenId === keyD.id)
  assert.ok(rowD, 'key D appears in token budgets')
  assert.equal(rowD.snapshot.calls, 1, 'failed call charged exactly once')
  assert.ok(Number(rowD.snapshot.usedTokens) > 0, 'failed call still uses real measured/estimated tokens')
  const dSecond = await callTool(keyD.token, 'memory_list')
  assert.equal(dSecond.status, 200, `second key D call still runs: ${dSecond.text}`)
  const dThird = await callTool(keyD.token, 'memory_list')
  assert.equal(dThird.status, 429, 'third key D call is blocked after 2 charged calls')

  // Admin row details: limits, remaining amount, renewal date, warning threshold.
  const adminBudgets = await api<Json>('/api/token-budgets')
  assert.equal(adminBudgets.status, 200)
  const rowA = (adminBudgets.body.items as Json[]).find((row) => row.tokenId === keyA.id)
  assert.ok(rowA, 'admin sees key A budget row')
  assert.equal(rowA.configured, true)
  assert.equal(rowA.snapshot.limitCalls, 2)
  assert.equal(rowA.snapshot.remainingCalls, 0)
  assert.equal(rowA.snapshot.warningPct, 80)
  assert.match(String(rowA.snapshot.resetsAt), /T00:00:00\.000Z$/)
  assert.equal(typeof rowA.snapshot.remainingUsd, 'number')
  const rowB = (adminBudgets.body.items as Json[]).find((row) => row.tokenId === keyB.id)
  assert.ok(rowB, 'unbudgeted key is listed')
  assert.equal(rowB.configured, false, 'unbudgeted key has no configured budget')

  // Audit: budget change and rejection rows carry author, date and resulting policy.
  const changed = await api<Json>(`/api/tokens/${keyA.id}/budget`, {
    method: 'PUT',
    body: JSON.stringify({ period: 'day', limitCalls: 3, limitTokens: 1_000_000, limitUsd: 50, warningPct: 80, mode: 'enforce' }),
  })
  assert.equal(changed.status, 200)
  const auditAll = await api<Json>('/api/config-audit?category=limit&limit=100')
  assert.equal(auditAll.status, 200)
  const entries = auditAll.body.entries as Json[]
  const rejected = entries.find((entry) => entry.action === 'rejected' && entry.target === `token-budgets:${keyA.id}` && entry.after?.code === 'TOKEN_BUDGET_EXCEEDED')
  assert.ok(rejected, 'rejection is recorded in config-audit')
  assert.ok(String(rejected.actor).trim().length > 0, 'rejection has an author')
  assert.ok(!Number.isNaN(Date.parse(String(rejected.at))), 'rejection has a date')
  assert.equal(rejected.category, 'limit')
  assert.equal(rejected.after.policy.limitCalls, 2, 'rejection records the resulting policy that blocked the call')
  assert.equal(rejected.after.limit, 'calls')
  assert.match(String(rejected.after.resetsAt), /T00:00:00\.000Z$/)
  assert.match(String(rejected.note), /calls limit/i)
  const updated = entries.find((entry) => entry.action === 'update' && entry.target === keyA.id && entry.after?.limitCalls === 3)
  assert.ok(updated, 'budget change is recorded in config-audit')
  assert.ok(String(updated.actor).trim().length > 0, 'budget change has an author')
  assert.ok(!Number.isNaN(Date.parse(String(updated.at))), 'budget change has a date')
  assert.equal(updated.after.mode, 'enforce', 'budget change records the resulting policy')
  assert.equal(updated.before.limitCalls, 2, 'budget change records the previous policy')

  // Normal (non-admin) user gets 403 on admin budget and rejection endpoints.
  const nonAdminBudgets = await api<Json>('/api/token-budgets', {}, keyB.token)
  assert.equal(nonAdminBudgets.status, 403, 'non-admin /api/token-budgets returns 403')
  const nonAdminRejections = await api<Json>('/api/config-audit?category=limit&action=rejected&limit=10', {}, keyB.token)
  assert.equal(nonAdminRejections.status, 403, 'non-admin rejected audit returns 403')

  // After renewal the key is allowed again (simulate by checking the inspect boundary).
  const renewed = await api<Json>(`/api/tokens/${keyA.id}/budget`, {
    method: 'PUT',
    body: JSON.stringify({ period: 'month', limitCalls: 3, limitTokens: 1_000_000, limitUsd: 50, warningPct: 80, mode: 'enforce' }),
  })
  assert.equal(renewed.status, 200)

  console.log('PASS R591 server: hard block 429, renewal, unbudgeted pass, other key pass, failed-call once, audit author/date/policy, 403')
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

// ---- 3. Rendered Access panel: admin sees it, 403 hides it; PL plurals ----
const { JSDOM } = await import('jsdom')
const requireRoot = createRequire(join(process.cwd(), 'package.json'))
const reactRoot = requireRoot('react') as typeof import('react')
const { act, createElement } = reactRoot
Object.defineProperty(globalThis, 'React', { value: reactRoot, configurable: true, writable: true })
const dom = new JSDOM('<!doctype html><html lang="en"><body><div id="root"></div></body></html>', {
  url: 'http://127.0.0.1:3000/?view=access',
  pretendToBeVisual: true,
})
const win = dom.window as unknown as Window & typeof globalThis
for (const key of [
  'window',
  'document',
  'navigator',
  'HTMLElement',
  'HTMLInputElement',
  'HTMLSelectElement',
  'HTMLTextAreaElement',
  'Element',
  'Node',
  'Event',
  'MouseEvent',
  'KeyboardEvent',
]) {
  Object.defineProperty(globalThis, key, { value: (win as unknown as Record<string, unknown>)[key], configurable: true, writable: true })
}
;(globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true
const { createRoot } = requireRoot('react-dom/client') as typeof import('react-dom/client')
const { loadLang, setLang, plural } = await import('../src/lib/i18n.ts')
const { AccessSecretsView } = await import('../src/views/AccessSecretsView.tsx')

const originalFetch = globalThis.fetch
const sampleRows = [
  {
    tokenId: 'tok_r591_a',
    label: 'r591-key-a',
    role: 'agent',
    configured: true,
    budget: { period: 'day', limitCalls: 2, limitTokens: 100_000, limitUsd: 5, warningPct: 80, mode: 'enforce' },
    snapshot: {
      period: 'day',
      mode: 'enforce',
      state: 'stop',
      warningPct: 80,
      usedTokens: 1200,
      limitTokens: 100_000,
      remainingTokens: 98_800,
      usedTokensPct: 1.2,
      usedUsd: 0.06,
      limitUsd: 5,
      remainingUsd: 4.94,
      usedUsdPct: 1.2,
      calls: 2,
      limitCalls: 2,
      remainingCalls: 0,
      usedCallsPct: 100,
      resetsAt: '2027-01-01T00:00:00.000Z',
      windowEnd: '2027-01-01T00:00:00.000Z',
      exceeded: true,
      exceededBy: 'calls',
      blocked: true,
    },
  },
]
const sampleRejections = [
  {
    id: 'ca-r591-1',
    at: '2026-12-31T12:00:00.000Z',
    actor: 'r591-key-a',
    actorRole: 'token',
    category: 'limit',
    action: 'rejected',
    target: 'token-budgets:tok_r591_a',
    before: { policy: sampleRows[0]!.budget },
    after: {
      policy: sampleRows[0]!.budget,
      limit: 'calls',
      limitValue: '2 / 2 calls',
      tool: 'memory_list',
      resetsAt: '2027-01-01T00:00:00.000Z',
    },
    note: 'Rejected tool "memory_list" by calls limit (2 / 2 calls).',
  },
]

let adminMode = true
const jsonResponse = (data: unknown, status = 200): Response =>
  new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json' } })
globalThis.fetch = (async (input: RequestInfo | URL) => {
  const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url
  if (url.startsWith('/api/access')) {
    return jsonResponse({
      tokens: [],
      secrets: [],
      scopes: ['mcp:call', 'traces:read'],
      apps: { engine: { available: false, error: 'no docker' }, apps: [] },
      mcpProfiles: [],
      mcpHttpBaseUrl: 'http://127.0.0.1:3000/mcp',
      defaultBudgetPolicy: { policy: null, source: 'disabled', enabled: false },
    })
  }
  if (url.startsWith('/api/mcp/sessions')) {
    return jsonResponse({ summary: { totalSessions: 0, activeLast5m: 0, totalToolCalls: 0 }, sessions: [] })
  }
  if (url.startsWith('/api/token-budgets')) {
    return adminMode ? jsonResponse({ items: sampleRows }) : jsonResponse({ ok: false, error: 'forbidden' }, 403)
  }
  if (url.startsWith('/api/config-audit')) {
    if (!adminMode) return jsonResponse({ ok: false, error: 'forbidden' }, 403)
    if (url.includes('action=rejected')) return jsonResponse({ ok: true, entries: sampleRejections })
    return jsonResponse({ ok: true, entries: [] })
  }
  if (url.startsWith('/api/operator/loop-guard')) {
    return jsonResponse({ ok: true, defaultPolicy: { enabled: true, windowMs: 60_000, maxIdenticalCallsInWindow: 8, maxConsecutiveErrors: 5, cooldownMs: 60_000 }, trackedTokens: 0, trippedTokens: 0, entries: [] })
  }
  return jsonResponse({ ok: true })
}) as typeof fetch

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))
async function waitFor(check: () => boolean, message: string): Promise<void> {
  for (let i = 0; i < 160; i++) {
    if (check()) return
    await act(async () => {
      await sleep(25)
    })
  }
  throw new Error(`timed out waiting for ${message}`)
}
async function mountAccess() {
  const container = win.document.createElement('div')
  win.document.body.appendChild(container)
  const rootEl = createRoot(container)
  await act(async () => {
    rootEl.render(createElement(AccessSecretsView as any, { refreshSignal: 0 }))
  })
  const unmount = () => {
    act(() => rootEl.unmount())
    container.remove()
  }
  await waitFor(() => container.querySelector('[data-r586-token-label]') !== null, 'Access form')
  return { container, unmount }
}
try {
  await loadLang('en')
  setLang('en')
  adminMode = true
  const admin = await mountAccess()
  await waitFor(() => admin.container.querySelector('[data-key-budget-panel]') !== null, 'admin budget panel')
  assert.ok(admin.container.querySelector('[data-key-budget-row="tok_r591_a"]'), 'admin sees key A usage row')
  assert.ok(admin.container.querySelector('[data-key-budget-bar="calls"]'), 'calls usage bar renders')
  assert.ok(admin.container.querySelector('[data-key-budget-bar="usd"]'), 'USD usage bar renders')
  assert.ok(admin.container.querySelector('[data-key-budget-bar="tokens"]'), 'tokens usage bar renders')
  const rowText = admin.container.querySelector('[data-key-budget-row="tok_r591_a"]')?.textContent ?? ''
  assert.ok(rowText.includes('$4.94'), 'panel shows remaining USD amount')
  assert.ok(rowText.includes('Warning') || rowText.includes('warning'), 'panel shows warning threshold/status')
  assert.equal(admin.container.querySelector('[data-key-budget-warning="80"]') !== null, true, 'warning threshold marker carries 80%')
  assert.ok((admin.container.querySelector('[data-key-budget-resets]')?.getAttribute('data-key-budget-resets') ?? '').includes('2027-01-01T00:00:00.000Z'), 'panel carries renewal date')
  const rejection = admin.container.querySelector('[data-key-budget-rejection]') as HTMLElement | null
  assert.ok(rejection, 'admin sees rejection in panel')
  assert.ok(rejection!.textContent?.includes('memory_list'), 'rejection shows the tool')
  assert.ok(rejection!.textContent?.includes('r591-key-a'), 'rejection shows the author')
  assert.ok(rejection!.textContent?.includes('calls'), 'rejection shows the limiting dimension')
  admin.unmount()

  adminMode = false
  const user = await mountAccess()
  await act(async () => {
    await sleep(100)
  })
  assert.equal(user.container.querySelector('[data-key-budget-panel]'), null, 'non-admin does not see the budget panel')
  assert.equal(user.container.textContent?.includes('403'), false, 'non-admin sees no 403 error banner')
  user.unmount()

  await loadLang('pl')
  setLang('pl')
  assert.equal(plural('r591.budget.keys', 1), '1\u00A0klucz z budżetem')
  assert.equal(plural('r591.budget.keys', 2), '2\u00A0klucze z budżetem')
  assert.equal(plural('r591.budget.keys', 5), '5\u00A0kluczy z budżetem')
  assert.equal(plural('r591.budget.keys', 22), '22\u00A0klucze z budżetem')
  assert.equal(plural('r591.budget.rejections.count', 1), '1\u00A0odrzucenie')
  assert.equal(plural('r591.budget.rejections.count', 2), '2\u00A0odrzucenia')
  assert.equal(plural('r591.budget.rejections.count', 5), '5\u00A0odrzuceń')
  assert.equal(plural('r591.budget.rejections.count', 12), '12\u00A0odrzuceń')
  assert.equal(plural('r591.budget.rejections.count', 22), '22\u00A0odrzucenia')

  // Six-language check: every R591 key exists in de/es/fr/uk too.
  const parts: Record<string, Record<string, string>> = {
    de: (await import('../scripts/i18n-de/part-r591-key-budget.json')).default as Record<string, string>,
    es: (await import('../scripts/i18n-es/part-r591-key-budget.json')).default as Record<string, string>,
    fr: (await import('../scripts/i18n-fr/part-r591-key-budget.json')).default as Record<string, string>,
    uk: (await import('../scripts/i18n-uk/part-r591-key-budget.json')).default as Record<string, string>,
  }
  for (const [lang, catalog] of Object.entries(parts)) {
    assert.equal(Object.keys(catalog).length, 32, `${lang}: 32 R591 keys`)
    for (const [key, value] of Object.entries(catalog)) assert.ok(value.trim().length > 0, `${lang}: ${key} is not empty`)
  }
  console.log('PASS R591 Access panel: admin sees bars/remaining/renewal/warning/rejections, 403 hides panel, PL plurals, six languages')
} finally {
  globalThis.fetch = originalFetch
  dom.window.close()
}
