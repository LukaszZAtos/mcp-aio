/**
 * R608 per-owner limits over real HTTP (no mocks, temporary AGENT_ENV_HOME).
 *
 * Covers the route wiring of the three R608 caps on a real app:
 * 1. External session rows: a named session past the owner cap evicts the
 *    owner's oldest row (soft, default); a second owner's rows stay;
 *    AGENT_ENV_OWNER_LIMITS_HARD=1 answers 429 SESSION_LIMIT instead.
 * 2. Elevations: a multi-token owner hits the per-owner cap; soft mode keeps
 *    the newest grants and drops the owner's oldest; hard mode answers
 *    429 ELEVATION_OWNER_LIMIT; another owner still elevates.
 * 3. GET /api/mcp/sessions and GET /api/mcp/elevations expose the new limits.
 * 4. Gateway cache per-caller cap is visible through the operator endpoint.
 *
 * Run from console/:
 *   npx tsx tests/r608-owner-limits-http.test.ts
 */
import assert from 'node:assert/strict'
import { mkdir, mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { config, type Config } from '../agent-env-mcp-server/src/config.js'

const MODERN = '2026-07-28'
type Json = Record<string, any>

async function startApp(overrides: Partial<Config>): Promise<{
  base: string
  close: () => Promise<void>
  mintAgentToken: (label: string, agentId: string) => Promise<string>
}> {
  const home = await mkdtemp(join(tmpdir(), 'r608-http-'))
  const workspace = join(home, 'workspace')
  await mkdir(workspace, { recursive: true })
  const { createMcpAioApp } = await import('../server.js')
  const appConfig: Config = {
    ...config,
    home,
    workspaceDir: workspace,
    memoryDir: join(home, 'memory'),
    skillsDir: join(home, 'skills'),
    sandboxDir: join(home, 'sandbox'),
    tracesDir: join(home, 'traces'),
    handoversDir: join(home, 'handovers'),
    tokensFile: join(home, 'tokens.json'),
    tasksFile: join(home, 'tasks.json'),
    secretsFile: join(home, 'secrets.json'),
    graphFile: join(home, 'graph.json'),
    embeddingsFile: join(home, 'embeddings.json'),
    policiesFile: join(home, 'policies.json'),
    approvalsFile: join(home, 'approvals.json'),
    workflowsFile: join(home, 'workflows.json'),
    promptsFile: join(home, 'prompts.json'),
    orchestratorFile: join(home, 'orchestrator.json'),
    goalsFile: join(home, 'goals.json'),
    artifactsDir: join(home, 'artifacts'),
    guardConfigFile: join(home, 'context-guard.json'),
    irreversibleGuard: false,
    accessMode: 'write',
    readOnly: false,
    mcpAllowedOrigins: ['https://allowed.example'],
    ssrfAllowLocal: true,
    ...overrides,
  }
  const { app, stores, stopBackground } = await createMcpAioApp(appConfig, { disableScheduler: true })
  const server = app.listen(0, '127.0.0.1')
  await new Promise<void>((done) => server.once('listening', () => done()))
  const address = server.address()
  if (!address || typeof address !== 'object') throw new Error('the app did not bind a port')
  return {
    base: `http://127.0.0.1:${address.port}`,
    // Several tokens of one agent share the owner key used by the elevation cap.
    mintAgentToken: async (label: string, agentId: string) => {
      const created = await stores.tokens.create({ label, role: 'agent', scopes: ['mcp:call'], agentId })
      return created.token
    },
    close: async () => {
      await stopBackground()
      server.closeAllConnections?.()
      await new Promise<void>((done) => server.close(() => done()))
      await rm(home, { recursive: true, force: true })
    },
  }
}

async function claimAdmin(base: string): Promise<string> {
  const claim = await fetch(`${base}/api/auth/claim`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ passcode: 'r608-owner-limits-password' }),
  })
  assert.equal(claim.status, 201, 'auth claim must succeed')
  const { sessionToken } = (await claim.json()) as { sessionToken: string }
  return sessionToken
}

async function mintToken(base: string, adminToken: string, label: string, scopes: string[]): Promise<string> {
  const res = await fetch(`${base}/api/tokens`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
    body: JSON.stringify({ label, role: 'agent', scopes }),
  })
  assert.equal(res.status, 201, `token mint failed: ${await res.clone().text()}`)
  const body = (await res.json()) as { token: string }
  return body.token
}

async function rpc(base: string, token: string, method: string, sessionId?: string, legacy = false): Promise<{ status: number; headers: Headers; body: Json }> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    Accept: 'application/json, text/event-stream',
    Authorization: `Bearer ${token}`,
    ...(legacy ? {} : { 'MCP-Protocol-Version': MODERN, 'Mcp-Method': method }),
    ...(sessionId ? { 'X-MCP-Session-Id': sessionId } : {}),
  }
  const res = await fetch(`${base}/mcp?profile=minimal`, {
    method: 'POST',
    headers,
    body: JSON.stringify({
      jsonrpc: '2.0',
      id: 1,
      method,
      params: legacy
        ? {}
        : {
            _meta: {
              'io.modelcontextprotocol/protocolVersion': MODERN,
              'io.modelcontextprotocol/clientInfo': { name: 'r608-test', version: '1.0.0' },
              'io.modelcontextprotocol/clientCapabilities': {},
            },
          },
    }),
  })
  const text = await res.text()
  let body: Json = {}
  try {
    body = JSON.parse(text) as Json
  } catch {
    const line = text.split('\n').filter((item) => item.startsWith('data:')).pop() ?? ''
    body = line ? (JSON.parse(line.slice(5).trim()) as Json) : {}
  }
  return { status: res.status, headers: res.headers, body }
}

async function adminGet(base: string, adminToken: string, path: string): Promise<Json> {
  const res = await fetch(`${base}${path}`, { headers: { Authorization: `Bearer ${adminToken}` } })
  assert.equal(res.status, 200, `${path} must answer 200`)
  return (await res.json()) as Json
}

// ---- 1. Sessions: soft eviction, other owner untouched, hard refusal ----
{
  const app = await startApp({ ownerSessionLimit: 2, ownerLimitsHard: false })
  try {
    const admin = await claimAdmin(app.base)
    const tokenA = await mintToken(app.base, admin, 'r608-owner-a', ['mcp:call', 'traces:read'])
    const tokenB = await mintToken(app.base, admin, 'r608-owner-b', ['mcp:call', 'traces:read'])
    // Owner A: two named sessions, then a third -> the oldest row goes.
    for (const sid of ['r608-a1', 'r608-a2']) {
      const res = await rpc(app.base, tokenA, 'tools/list', sid)
      assert.equal(res.status, 200, `session ${sid} must be accepted`)
    }
    const b1 = await rpc(app.base, tokenB, 'tools/list', 'r608-b1')
    assert.equal(b1.status, 200)
    const a3 = await rpc(app.base, tokenA, 'tools/list', 'r608-a3')
    assert.equal(a3.status, 200, 'soft mode accepts the third session of owner A')
    const sessions = await adminGet(app.base, admin, '/api/mcp/sessions')
    const ids = (sessions.sessions as Array<{ sessionId: string }>).map((row) => row.sessionId)
    assert.ok(!ids.includes('r608-a1'), 'soft mode drops the oldest row of owner A')
    assert.ok(ids.includes('r608-a2'), 'the newer row of owner A stays')
    assert.ok(ids.includes('r608-a3'), 'the new row of owner A is recorded')
    assert.ok(ids.includes('r608-b1'), 'owner B keeps its row')
    const limits = sessions.summary.ownerLimits
    assert.equal(limits.limitPerOwner, 2)
    assert.equal(limits.globalLimit, config.externalMcpSessionsMax)
    assert.equal(limits.hard, false)
    assert.equal(limits.sessionTtlMs, config.ownerSessionTtlMs)

    // A real 2025-era initialize mints a server session id (mcp_<32 hex>) that
    // is recorded in the same external session table, under the same owner cap.
    const init = await fetch(`${app.base}/mcp?profile=minimal`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json, text/event-stream',
        Authorization: `Bearer ${tokenA}`,
      },
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 1,
        method: 'initialize',
        params: {
          protocolVersion: '2025-11-25',
          capabilities: {},
          clientInfo: { name: 'r608-legacy', version: '1.0.0' },
        },
      }),
    })
    assert.equal(init.status, 200, 'legacy initialize must succeed')
    const mintedSid = init.headers.get('mcp-session-id') ?? ''
    assert.match(mintedSid, /^mcp_[a-f0-9]{32}$/, 'legacy initialize mints a server session id')
    await init.text()
    const afterInit = await adminGet(app.base, admin, '/api/mcp/sessions')
    const afterIds = (afterInit.sessions as Array<{ sessionId: string }>).map((row) => row.sessionId)
    assert.ok(afterIds.includes(mintedSid), 'the legacy session row is recorded in the external session table')
    assert.ok(!afterIds.includes('r608-a2'), 'the oldest named row of owner A is evicted when the legacy session is the third')
    assert.ok(afterIds.includes('r608-b1'), 'owner B still keeps its row')
  } finally {
    await app.close()
  }
}

{
  const app = await startApp({ ownerSessionLimit: 2, ownerLimitsHard: true })
  try {
    const admin = await claimAdmin(app.base)
    const tokenA = await mintToken(app.base, admin, 'r608-owner-a-hard', ['mcp:call'])
    const tokenB = await mintToken(app.base, admin, 'r608-owner-b-hard', ['mcp:call'])
    assert.equal((await rpc(app.base, tokenA, 'tools/list', 'r608-h1')).status, 200)
    assert.equal((await rpc(app.base, tokenA, 'tools/list', 'r608-h2')).status, 200)
    const refused = await rpc(app.base, tokenA, 'tools/list', 'r608-h3')
    assert.equal(refused.status, 429, 'hard mode answers 429 at the owner cap')
    assert.equal(refused.body?.error?.data?.code, 'SESSION_LIMIT')
    assert.equal(refused.body?.error?.data?.limitSessionsPerOwner, 2)
    assert.ok(Number(refused.headers.get('retry-after')) >= 1, '429 carries Retry-After')
    const other = await rpc(app.base, tokenB, 'tools/list', 'r608-hb')
    assert.equal(other.status, 200, 'another owner is not blocked')
    const sessions = await adminGet(app.base, admin, '/api/mcp/sessions')
    const ids = (sessions.sessions as Array<{ sessionId: string }>).map((row) => row.sessionId)
    assert.ok(ids.includes('r608-h1') && ids.includes('r608-h2'), 'hard refusal evicts no row')
    assert.ok(!ids.includes('r608-h3'), 'the refused row is not recorded')
    assert.equal(sessions.summary.ownerLimits.hard, true)
  } finally {
    await app.close()
  }
}

// ---- 2. Elevations: soft eviction, other owner untouched, hard refusal ----
{
  const app = await startApp({ ownerElevationLimit: 2, ownerLimitsHard: false })
  try {
    const admin = await claimAdmin(app.base)
    const tokenA1 = await app.mintAgentToken('r608-elev-a1', 'agent_r608_a')
    const tokenA2 = await app.mintAgentToken('r608-elev-a2', 'agent_r608_a')
    const tokenA3 = await app.mintAgentToken('r608-elev-a3', 'agent_r608_a')
    const tokenB = await mintToken(app.base, admin, 'r608-elev-b', ['mcp:call'])
    const elevate = (token: string) =>
      fetch(`${app.base}/api/mcp/elevate`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ ttlSeconds: 900 }),
      })
    assert.equal((await elevate(tokenA1)).status, 200)
    await new Promise((resolve) => setTimeout(resolve, 15))
    assert.equal((await elevate(tokenA2)).status, 200)
    await new Promise((resolve) => setTimeout(resolve, 15))
    assert.equal((await elevate(tokenB)).status, 200)
    const third = await elevate(tokenA3)
    assert.equal(third.status, 200, 'soft owner cap accepts the third grant')
    const list = await adminGet(app.base, admin, '/api/mcp/elevations')
    assert.equal(list.ownerLimits.limitPerOwner, 2)
    assert.equal(list.ownerLimits.hard, false)
    const labels = (list.active as Array<{ label: string }>).map((row) => row.label)
    assert.ok(!labels.includes('r608-elev-a1'), 'soft mode drops the oldest grant of owner A')
    assert.ok(labels.includes('r608-elev-a2') && labels.includes('r608-elev-a3'), 'the newer grants of owner A stay')
    assert.ok(labels.includes('r608-elev-b'), 'owner B keeps its grant')
    const aRow = (list.ownerLimits.activeByOwner as Array<{ ownerKey: string; active: number }>).find((row) => row.ownerKey === 'agent_r608_a')
    assert.equal(aRow?.active, 2, 'owner A holds exactly the cap')
  } finally {
    await app.close()
  }
}

{
  const app = await startApp({ ownerElevationLimit: 2, ownerLimitsHard: true })
  try {
    const admin = await claimAdmin(app.base)
    const tokenA1 = await app.mintAgentToken('r608-elev-hard-a1', 'agent_r608_hard_a')
    const tokenA2 = await app.mintAgentToken('r608-elev-hard-a2', 'agent_r608_hard_a')
    const tokenA3 = await app.mintAgentToken('r608-elev-hard-a3', 'agent_r608_hard_a')
    const tokenB = await mintToken(app.base, admin, 'r608-elev-hard-b', ['mcp:call'])
    const elevate = (token: string) =>
      fetch(`${app.base}/api/mcp/elevate`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ ttlSeconds: 900 }),
      })
    assert.equal((await elevate(tokenA1)).status, 200)
    assert.equal((await elevate(tokenA2)).status, 200)
    const refused = await elevate(tokenA3)
    assert.equal(refused.status, 429, 'hard mode answers 429 at the owner cap')
    const refusedBody = (await refused.json()) as Json
    assert.equal(refusedBody.code, 'ELEVATION_OWNER_LIMIT')
    assert.equal(refusedBody.limit, 2)
    assert.ok(Number(refused.headers.get('retry-after')) >= 1)
    assert.equal((await elevate(tokenB)).status, 200, 'another owner still elevates')
    const list = await adminGet(app.base, admin, '/api/mcp/elevations')
    assert.equal(list.ownerLimits.hard, true)
    const labels = (list.active as Array<{ label: string }>).map((row) => row.label)
    assert.ok(labels.includes('r608-elev-hard-a1') && labels.includes('r608-elev-hard-a2'), 'hard refusal evicts no grant')
    assert.ok(!labels.includes('r608-elev-hard-a3'))
  } finally {
    await app.close()
  }
}

// ---- 3. Gateway cache per-caller cap through the operator API ----
{
  const app = await startApp({ ownerCacheLimit: 7 })
  try {
    const admin = await claimAdmin(app.base)
    const snap = await adminGet(app.base, admin, '/api/operator/gateway-cache')
    assert.equal(snap.policy.maxEntriesPerCaller, 7, 'operator snapshot shows the per-caller cap')
    assert.equal(snap.policy.maxEntries, 500, 'the global cap stays 500')
    const put = await fetch(`${app.base}/api/operator/gateway-cache`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${admin}` },
      body: JSON.stringify({ maxEntriesPerCaller: 12 }),
    })
    assert.equal(put.status, 200)
    const putBody = (await put.json()) as Json
    assert.equal(putBody.policy.maxEntriesPerCaller, 12)
    assert.equal(putBody.policy.maxEntries, 500)
    const bad = await fetch(`${app.base}/api/operator/gateway-cache`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${admin}` },
      body: JSON.stringify({ maxEntriesPerCaller: 0 }),
    })
    assert.equal(bad.status, 400, 'zero is rejected by the schema')
    const badBody = (await bad.json()) as Json
    assert.equal(badBody.error, 'invalid-gateway-cache-policy')
  } finally {
    await app.close()
  }
}

console.log(
  'PASS R608 owner limits HTTP (sessions soft/hard 429 SESSION_LIMIT, owner isolated, elevations soft/hard 429 ELEVATION_OWNER_LIMIT, owner isolated, owner limits in /api/mcp/sessions and /api/mcp/elevations, gateway cache per-caller cap via operator API)',
)
