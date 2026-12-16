/**
 * OAuth discovery metadata and 401 challenge.
 *
 * The server has no OAuth authorization server yet, so the metadata must be
 * truthful: RFC 9728 protected-resource metadata for /mcp advertises
 * operator-issued Bearer tokens and the MCP scopes from the single token
 * scope registry, while /.well-known/oauth-authorization-server says that
 * OAuth is not supported instead of inventing endpoints.
 *
 * Run from console/:
 *   npx tsx tests/oauth-discovery.test.ts
 */
import assert from 'node:assert/strict'
import { mkdir, rm } from 'node:fs/promises'
import { join } from 'node:path'

import { config } from '../agent-env-mcp-server/src/config.js'
import type { Config } from '../agent-env-mcp-server/src/config.js'
import { hasScope, MCP_SCOPES, SCOPES } from '../agent-env-mcp-server/src/store/tokens.js'

const MODERN = '2026-07-28'

function testConfig(home: string, workspaceDir: string): Config {
  return {
    ...config,
    home,
    workspaceDir,
    memoryDir: join(home, 'memory'),
    skillsDir: join(home, 'skills'),
    sandboxDir: join(home, 'sandbox'),
    tracesDir: join(home, 'traces'),
    handoversDir: join(home, 'handovers'),
    snapshotsDir: join(home, 'snapshots'),
    appsDir: join(home, 'apps'),
    browserDir: join(home, 'browser'),
    sourcesCacheDir: join(home, 'sources-cache'),
    tokensFile: join(home, 'tokens.json'),
    appsFile: join(home, 'apps.json'),
    sourcesFile: join(home, 'sources.json'),
    tasksFile: join(home, 'tasks.json'),
    secretsFile: join(home, 'secrets.json'),
    graphFile: join(home, 'graph.json'),
    embeddingsFile: join(home, 'embeddings.json'),
    policiesFile: join(home, 'policies.json'),
    approvalsFile: join(home, 'approvals.json'),
    reflectionsFile: join(home, 'reflections.json'),
    evalsFile: join(home, 'evals.json'),
    runsFile: join(home, 'runs.json'),
    pagesDeploymentsFile: join(home, 'cloudflare-pages.json'),
    databasesDir: join(home, 'databases'),
    mcpBridgeFile: join(home, 'mcp-bridge.json'),
    automationsFile: join(home, 'automations.json'),
    inferenceProvidersFile: join(home, 'inference-providers.json'),
    inferenceTimeoutMs: 30_000,
    ragIndexFile: join(home, 'rag-index.json'),
    testRunsDir: join(home, 'test-runs'),
    outcomesFile: join(home, 'outcomes', 'outcomes.jsonl'),
    groundedReflectionsFile: join(home, 'reflections', 'grounded.jsonl'),
    promotionsFile: join(home, 'promotions', 'promotions.jsonl'),
    candidatesFile: join(home, 'trajectories', 'candidates.jsonl'),
    goldenTasksDir: join(home, 'golden', 'tasks'),
    goldenRunsFile: join(home, 'golden', 'tasks.jsonl'),
    goldenScheduleFile: join(home, 'golden', 'schedule.json'),
    pricesFile: join(home, 'routing', 'prices.json'),
    routesFile: join(home, 'routing', 'routes.jsonl'),
    receiptsFile: join(home, 'routing', 'receipts.jsonl'),
    budgetsFile: join(home, 'budgets.json'),
    budgetsJournalFile: join(home, 'budgets.jsonl'),
    adviceFile: join(home, 'optimization', 'advice.jsonl'),
    consentsFile: join(home, 'consents', 'consents.jsonl'),
    irreversibleGuard: false,
    accessMode: 'write',
    readOnly: false,
    minRoutingTokens: 1_000,
    routingOverheadUsd: 0.00002,
    workflowsFile: join(home, 'workflows.json'),
    promptsFile: join(home, 'prompts.json'),
    orchestratorFile: join(home, 'orchestrator.json'),
    goalsFile: join(home, 'goals.json'),
    artifactsDir: join(home, 'artifacts'),
    guardConfigFile: join(home, 'context-guard.json'),
    browserSessionTtlMs: 300_000,
    maxBrowserSessions: 3,
    cloudflareApiBase: 'https://api.cloudflare.com/client/v4',
    cloudflareApiToken: '',
    cloudflareAccountId: '',
    cloudflareTimeoutMs: 30_000,
    uiToken: '',
    authMaxFailures: 10,
    authLockMs: 5 * 60_000,
  }
}

function payloadOf(contentType: string, text: string): Record<string, any> {
  if (!contentType.includes('text/event-stream')) return JSON.parse(text) as Record<string, any>
  const data = text
    .split('\n')
    .filter((line) => line.startsWith('data:'))
    .map((line) => line.slice(5).trim())
    .filter(Boolean)
  return JSON.parse(data[data.length - 1] ?? '{}') as Record<string, any>
}

async function mintToken(base: string, adminSession: string, scopes: string[]): Promise<string> {
  const res = await fetch(`${base}/api/tokens`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminSession}` },
    body: JSON.stringify({ label: `oauth-scope-${scopes.join('-')}`, role: 'agent', scopes }),
  })
  assert.equal(res.status, 201, `token with scopes ${scopes.join(',')} must be accepted by the scope registry`)
  return ((await res.json()) as { token: string }).token
}

async function gatewayMemorySet(base: string, token: string, key: string) {
  const res = await fetch(`${base}/mcp?profile=gateway`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/json, text/event-stream',
      Authorization: `Bearer ${token}`,
      'MCP-Protocol-Version': MODERN,
      'Mcp-Method': 'tools/call',
      'Mcp-Name': 'tool_dispatch',
      'Mcp-Param-Tool': 'memory_set',
    },
    body: JSON.stringify({
      jsonrpc: '2.0',
      id: 1,
      method: 'tools/call',
      params: {
        name: 'tool_dispatch',
        arguments: { tool: 'memory_set', args: { key, value: 'oauth-scope-check' } },
        _meta: {
          'io.modelcontextprotocol/protocolVersion': MODERN,
          'io.modelcontextprotocol/clientInfo': { name: 'oauth-discovery-test', version: '1.0.0' },
          'io.modelcontextprotocol/clientCapabilities': {},
        },
      },
    }),
  })
  const text = await res.text()
  const payload = payloadOf(res.headers.get('content-type') ?? '', text)
  const result = (payload.result ?? {}) as { isError?: boolean; content?: Array<{ text?: string }> }
  return { status: res.status, isError: Boolean(result.isError), text: (result.content ?? []).map((b) => b.text ?? '').join('\n') }
}

async function main(): Promise<void> {
  const home = join('/tmp', `oauth-discovery-${Date.now()}`)
  const workspace = join(home, 'workspace')
  await mkdir(workspace, { recursive: true })
  const { createMcpAioApp } = await import('../server.js')
  const { app, stopBackground } = await createMcpAioApp(testConfig(home, workspace), { disableScheduler: true })
  const server = app.listen(0, '127.0.0.1')
  await new Promise<void>((resolve) => server.once('listening', () => resolve()))
  const address = server.address()
  if (!address || typeof address !== 'object') throw new Error('the app did not bind a port')
  const base = `http://127.0.0.1:${address.port}`
  try {
    // Single scope registry: metadata, token creation and enforcement share MCP_SCOPES/SCOPES.
    assert.deepEqual([...MCP_SCOPES], ['mcp:call', 'mcp:write', 'admin'])
    for (const scope of MCP_SCOPES) assert.ok((SCOPES as readonly string[]).includes(scope), `${scope} must be in SCOPES`)
    assert.equal(hasScope({ role: 'admin', scopes: ['admin'] }, 'mcp:call'), true)
    assert.equal(hasScope({ role: 'admin', scopes: ['admin'] }, 'mcp:write'), true)
    assert.equal(hasScope({ role: 'agent', scopes: ['mcp:call'] }, 'mcp:call'), true)
    assert.equal(hasScope({ role: 'agent', scopes: ['mcp:call'] }, 'mcp:write'), false)
    assert.equal(hasScope({ role: 'agent', scopes: ['mcp:call'] }, 'admin'), false)
    assert.equal(hasScope({ role: 'agent', scopes: ['mcp:call', 'mcp:write'] }, 'mcp:write'), true)

    // (1) RFC 9728 protected-resource metadata is truthful and points at the real /mcp resource.
    const prRes = await fetch(`${base}/.well-known/oauth-protected-resource`)
    assert.equal(prRes.status, 200)
    assert.match(prRes.headers.get('content-type') ?? '', /^application\/json; charset=utf-8$/)
    assert.equal(prRes.headers.get('cache-control'), 'public, max-age=300')
    const pr = (await prRes.json()) as Record<string, any>
    assert.equal(pr.resource, `${base}/mcp`)
    assert.equal(pr.resource_name, 'agent-env')
    assert.deepEqual(pr.bearer_methods_supported, ['header'])
    assert.deepEqual(pr.scopes_supported, [...MCP_SCOPES])
    assert.deepEqual(pr.scopes_supported, ['mcp:call', 'mcp:write', 'admin'])
    assert.deepEqual(pr.authorization_servers, [])
    assert.equal(pr.oauth_supported, false)
    assert.equal(pr.authentication, 'operator-issued-bearer')
    assert.match(String(pr.token_source), /POST \/api\/tokens/)
    assert.match(String(pr.token_source), /Authorization: Bearer/)
    assert.ok(!('code_challenge_methods_supported' in pr), 'no PKCE methods are advertised when there is no OAuth flow')

    // Proxy headers give the public URL that clients really use.
    const proxiedRes = await fetch(`${base}/.well-known/oauth-protected-resource`, {
      headers: { 'X-Forwarded-Proto': 'https', 'X-Forwarded-Host': 'mcp.zielu.uk' },
    })
    const proxied = (await proxiedRes.json()) as Record<string, any>
    assert.equal(proxied.resource, 'https://mcp.zielu.uk/mcp')

    // (2) RFC 8414 path does not pretend to be an authorization server.
    const asRes = await fetch(`${base}/.well-known/oauth-authorization-server`)
    assert.equal(asRes.status, 404)
    assert.match(asRes.headers.get('content-type') ?? '', /^application\/json; charset=utf-8$/)
    const asMeta = (await asRes.json()) as Record<string, any>
    assert.equal(asMeta.error, 'oauth_not_supported')
    assert.match(String(asMeta.detail), /no OAuth authorization server/i)
    assert.match(String(asMeta.detail), /operator-issued Bearer/i)
    assert.equal(asMeta.resource_metadata, `${base}/.well-known/oauth-protected-resource`)
    assert.deepEqual(asMeta.scopes_supported, [...MCP_SCOPES])
    assert.ok(!('authorization_endpoint' in asMeta))
    assert.ok(!('token_endpoint' in asMeta))
    assert.ok(!('code_challenge_methods_supported' in asMeta))

    // (3) 401 on /mcp without a token points the client to the metadata URL.
    const denied = await fetch(`${base}/mcp`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list', params: {} }),
    })
    assert.equal(denied.status, 401)
    assert.equal(
      denied.headers.get('www-authenticate'),
      `Bearer resource_metadata="${base}/.well-known/oauth-protected-resource"`,
    )
    const deniedBody = (await denied.json()) as { error?: { code?: number } }
    assert.equal(deniedBody.error?.code, -32001)
    const deniedProxied = await fetch(`${base}/mcp`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json, text/event-stream',
        'X-Forwarded-Proto': 'https',
        'X-Forwarded-Host': 'mcp.zielu.uk',
      },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list', params: {} }),
    })
    assert.equal(
      deniedProxied.headers.get('www-authenticate'),
      'Bearer resource_metadata="https://mcp.zielu.uk/.well-known/oauth-protected-resource"',
    )

    // (4) Token scopes enforce the same access in the MCP endpoint.
    const claimRes = await fetch(`${base}/api/auth/claim`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ passcode: 'oauth-discovery-password' }),
    })
    assert.equal(claimRes.status, 201)
    const adminSession = ((await claimRes.json()) as { sessionToken: string }).sessionToken

    // Every advertised scope is accepted by token creation.
    const allScopesToken = await mintToken(base, adminSession, [...MCP_SCOPES])
    assert.ok(allScopesToken.startsWith('aenv_'))

    const readToken = await mintToken(base, adminSession, ['mcp:call'])
    const writeToken = await mintToken(base, adminSession, ['mcp:call', 'mcp:write'])

    const readCall = await gatewayMemorySet(base, readToken, 'oauth-discovery/read-only')
    assert.equal(readCall.status, 403, `mcp:call alone must stay read-only: ${readCall.text}`)
    assert.equal(readCall.isError, true)
    assert.match(readCall.text, /MCP_SCOPE_ELEVATION_REQUIRED/)

    const writeCall = await gatewayMemorySet(base, writeToken, 'oauth-discovery/write')
    assert.equal(writeCall.status, 200, `mcp:call+mcp:write must allow write access: ${writeCall.text}`)
    assert.equal(writeCall.isError, false)
    console.log('PASS OAuth discovery: protected-resource metadata, no-AS answer, 401 resource_metadata and shared scope registry')
  } finally {
    await stopBackground()
    server.closeAllConnections?.()
    await new Promise<void>((resolve) => server.close(() => resolve()))
    await rm(home, { recursive: true, force: true })
  }
}

await main()
