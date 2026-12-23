/**
 * R101: GET /api/discovery live route test.
 *
 * Boots the real console app, signs in with a token that has `traces:read`, and
 * checks that the read-only route probes the local /server-card,
 * /.well-known/ai-catalog.json and /.well-known/agent-feedback documents:
 * status, content type, ETag, matching If-None-Match -> 304 and bad Accept ->
 * 406, plus parsed fields with no secrets and no tool list. Also proves the
 * route refuses callers without the scope.
 *
 * Run from console/:
 *   npx tsx tests/discovery.test.ts
 */
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { mkdir } from 'node:fs/promises'
import { join } from 'node:path'

import { config } from '../agent-env-mcp-server/src/config.js'
import type { Config } from '../agent-env-mcp-server/src/config.js'
import { TOOL_GROUPS } from '../agent-env-mcp-server/src/tools/env.js'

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
    oauthMaxClients: 3,
  }
}

function collectKeys(value: unknown, out: Set<string>): void {
  if (Array.isArray(value)) {
    for (const item of value) collectKeys(item, out)
    return
  }
  if (!value || typeof value !== 'object') return
  for (const [key, child] of Object.entries(value as Record<string, unknown>)) {
    out.add(key)
    collectKeys(child, out)
  }
}

async function main(): Promise<void> {
  const pkg = JSON.parse(await readFile(join(process.cwd(), 'package.json'), 'utf8')) as { version: string }
  const home = join('/tmp', `discovery-route-${Date.now()}-${Math.random().toString(16).slice(2)}`)
  const workspace = join(home, 'workspace')
  await mkdir(workspace, { recursive: true })
  const { createMcpAioApp } = await import('../server.js')
  const { app, stopBackground } = await createMcpAioApp(testConfig(home, workspace), {
    disableScheduler: true,
    allowLocalBridge: false,
    allowLocalInference: false,
  })
  const server = app.listen(0, '127.0.0.1')
  await new Promise<void>((resolve) => server.once('listening', () => resolve()))
  const address = server.address()
  if (!address || typeof address !== 'object') throw new Error('the app did not bind a port')
  const base = `http://127.0.0.1:${address.port}`

  try {
    const claim = await fetch(`${base}/api/auth/claim`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ passcode: 'discovery-route-test-password' }),
    })
    assert.equal(claim.status, 201, 'auth claim must succeed')
    const { sessionToken } = (await claim.json()) as { sessionToken: string }
    const mint = async (label: string, scopes: string[]) => {
      const response = await fetch(`${base}/api/tokens`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${sessionToken}` },
        body: JSON.stringify({ label, role: 'agent', scopes }),
      })
      const body = (await response.json()) as { token?: string; error?: string }
      assert.ok(body.token, `token mint failed for ${label}: ${body.error ?? response.status}`)
      return body.token!
    }
    const token = await mint('discovery-reader', ['mcp:call', 'traces:read'])
    const noScopeToken = await mint('discovery-no-scope', ['mcp:call'])

    const unauth = await fetch(`${base}/api/discovery`)
    assert.equal(unauth.status, 401, 'discovery requires authentication')
    const forbidden = await fetch(`${base}/api/discovery`, {
      headers: { Authorization: `Bearer ${noScopeToken}` },
    })
    assert.equal(forbidden.status, 403, 'discovery requires traces:read')

    const response = await fetch(`${base}/api/discovery`, {
      headers: { Authorization: `Bearer ${token}` },
    })
    assert.equal(response.status, 200, 'GET /api/discovery answers 200')
    assert.match(response.headers.get('content-type') ?? '', /^application\/json; charset=utf-8$/)
    assert.equal(response.headers.get('cache-control'), 'no-store')
    const body = (await response.json()) as any
    assert.equal(body.ok, true)
    assert.ok(Number.isFinite(Date.parse(body.generatedAt)), 'generatedAt is an ISO timestamp')

    const { serverCard, aiCatalog, agentFeedback } = body.endpoints
    assert.equal(serverCard.path, '/server-card')
    assert.equal(serverCard.accept, 'application/mcp-server-card+json')
    assert.equal(serverCard.status, 200)
    assert.equal(serverCard.contentType, 'application/mcp-server-card+json; charset=utf-8')
    assert.ok(serverCard.etag && serverCard.etag.startsWith('"'), 'card has a strong ETag')
    assert.equal(serverCard.notModifiedStatus, 304)
    assert.equal(serverCard.notModified, true, 'matching If-None-Match returns 304')
    assert.equal(serverCard.badAcceptStatus, 406)
    assert.equal(serverCard.badAccept, true, 'bad Accept returns 406')
    assert.equal(serverCard.parsed.name, 'io.github.LukaszZAtos/agent-env')
    assert.equal(serverCard.parsed.version, pkg.version)
    assert.equal(serverCard.parsed.remotes[0].type, 'streamable-http')
    assert.ok(serverCard.parsed.remotes[0].url.endsWith('/mcp'))
    assert.deepEqual(serverCard.parsed.remotes[0].supportedProtocolVersions, ['2026-07-28'])
    const extensionsInfo = serverCard.parsed.remotes[0].extensionsInfo
    for (const id of [
      'io.modelcontextprotocol/tasks',
      'io.modelcontextprotocol/skills',
    ]) {
      assert.ok(id in extensionsInfo, `extensionsInfo includes ${id}`)
    }
    assert.equal(
      'io.modelcontextprotocol/events' in extensionsInfo,
      false,
      'Events extension is off by default and must not be advertised',
    )
    // Round 43: the default stateless MCP surface also omits Events and rejects events/*.
    const modernDiscover = await fetch(`${base}/mcp?profile=gateway`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json, text/event-stream',
        Authorization: `Bearer ${token}`,
        'MCP-Protocol-Version': '2026-07-28',
        'Mcp-Method': 'server/discover',
      },
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 1,
        method: 'server/discover',
        params: {
          _meta: {
            'io.modelcontextprotocol/protocolVersion': '2026-07-28',
            'io.modelcontextprotocol/clientInfo': { name: 'discovery-test', version: '1.0.0' },
            'io.modelcontextprotocol/clientCapabilities': {},
          },
        },
      }),
    })
    assert.equal(modernDiscover.status, 200)
    const discoverJson = (await modernDiscover.json()) as { result?: { capabilities?: { extensions?: Record<string, unknown> } } }
    const discoverExtensions = discoverJson.result?.capabilities?.extensions ?? {}
    assert.ok(discoverExtensions['io.modelcontextprotocol/skills'], 'default discover keeps Skills')
    assert.equal('io.modelcontextprotocol/events' in discoverExtensions, false, 'default discover must not advertise Events')
    const disabledEvents = await fetch(`${base}/mcp?profile=gateway`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json, text/event-stream',
        Authorization: `Bearer ${token}`,
        'MCP-Protocol-Version': '2026-07-28',
        'Mcp-Method': 'events/list',
      },
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 2,
        method: 'events/list',
        params: {
          _meta: {
            'io.modelcontextprotocol/protocolVersion': '2026-07-28',
            'io.modelcontextprotocol/clientInfo': { name: 'discovery-test', version: '1.0.0' },
            'io.modelcontextprotocol/clientCapabilities': {},
          },
        },
      }),
    })
    const disabledEventsJson = (await disabledEvents.json()) as { error?: { code?: number } }
    assert.ok(disabledEventsJson.error, 'events/list must not answer without the opt-in flag')
    assert.equal(disabledEvents.status !== 200 || disabledEventsJson.error.code === -32601, true)

    assert.equal(aiCatalog.path, '/.well-known/ai-catalog.json')
    assert.equal(aiCatalog.accept, 'application/ai-catalog+json')
    assert.equal(aiCatalog.status, 200)
    assert.equal(aiCatalog.contentType, 'application/ai-catalog+json; charset=utf-8')
    assert.ok(aiCatalog.etag)
    assert.equal(aiCatalog.notModified, true)
    assert.equal(aiCatalog.badAccept, true)
    assert.equal(aiCatalog.parsed.specVersion, '0.9')
    assert.equal(aiCatalog.parsed.entries[0].identifier, 'urn:air:github.com:LukaszZAtos/agent-env:mcp')
    assert.equal(aiCatalog.parsed.entries[0].type, 'application/mcp-server-card+json')
    assert.ok(aiCatalog.parsed.entries[0].url.endsWith('/server-card'))

    assert.equal(agentFeedback.path, '/.well-known/agent-feedback')
    assert.equal(agentFeedback.accept, 'application/json')
    assert.equal(agentFeedback.status, 200)
    assert.equal(agentFeedback.contentType, 'application/json; charset=utf-8')
    assert.ok(agentFeedback.etag)
    assert.equal(agentFeedback.notModified, true)
    assert.equal(agentFeedback.badAccept, true)
    assert.equal(agentFeedback.parsed.specVersion, '0.1')
    assert.equal(agentFeedback.parsed.service, 'agent-env')
    assert.ok(agentFeedback.parsed.endpoint.endsWith('/mcp'))
    assert.equal(agentFeedback.parsed.transport, 'streamable-http')
    assert.equal(agentFeedback.parsed.types.length, 7)
    assert.equal(agentFeedback.parsed.maxBytes, 16384)
    assert.equal(agentFeedback.parsed.maxMessageChars, 4000)
    assert.equal(agentFeedback.parsed.rateLimitPerHour, 20)
    assert.equal('tool' in agentFeedback.parsed, false, 'feedback tool name is not exposed')
    assert.equal('tools' in serverCard.parsed, false, 'card parsed fields have no tool list')

    // Directly prove the local discovery endpoints still behave this way.
    const directCard = await fetch(`${base}/server-card`, {
      headers: { Accept: 'application/mcp-server-card+json' },
    })
    const directEtag = directCard.headers.get('etag') ?? ''
    const direct304 = await fetch(`${base}/server-card`, {
      headers: { Accept: 'application/mcp-server-card+json', 'If-None-Match': directEtag },
    })
    assert.equal(direct304.status, 304)
    const direct406 = await fetch(`${base}/server-card`, { headers: { Accept: 'text/html' } })
    assert.equal(direct406.status, 406)

    // No secrets and no tool list in the response.
    const text = JSON.stringify(body)
    for (const secret of [token, sessionToken, noScopeToken, 'aenv_', 'Bearer ', 'Authorization', 'Cookie']) {
      assert.ok(!text.includes(secret), `discovery response must not contain ${secret.slice(0, 10)}`)
    }
    assert.ok(!text.includes('SECRET_TOKEN'), 'no synthetic secret marker')
    const keys = new Set<string>()
    collectKeys(body, keys)
    assert.equal(keys.has('tools'), false, 'response has no tools array')
    assert.equal(keys.has('tool'), false, 'response has no tool field')
    const toolNames = new Set(TOOL_GROUPS.flatMap((group) => group.tools))
    assert.ok(toolNames.size > 100, 'full tool registry is loaded for the leak check')
    for (const toolName of toolNames) {
      assert.ok(!text.includes(toolName), `discovery response must not contain tool name ${toolName}`)
    }

    console.log('discovery: local route probes card/catalog/feedback, ETag/304, 406, scope, no secrets or tool list OK')
  } finally {
    server.close()
    stopBackground?.()
  }
}

await main()
