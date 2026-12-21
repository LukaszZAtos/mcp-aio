/**
 * R3 results and errors suite: compact fields by default, detail=full,
 * cursor pagination without duplicates or gaps, hints on validation errors,
 * and form elicitation for one missing read parameter.
 *
 * Run from console/:
 *   npx tsx tests/agent-ux-results.test.ts
 */
import assert from 'node:assert/strict'
import { mkdir, rm } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

import { config } from '../agent-env-mcp-server/src/config.js'
import type { Config } from '../agent-env-mcp-server/src/config.js'

const consoleRoot = join(dirname(fileURLToPath(import.meta.url)), '..')
const MODERN = '2026-07-28'

function homeConfig(home: string): Config {
  return {
    ...config,
    home,
    workspaceDir: consoleRoot,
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
    goldenRunsFile: join(home, 'golden', 'runs.jsonl'),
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

function payloadOf(contentType: string, text: string): Record<string, unknown> {
  if (!contentType.includes('text/event-stream')) return JSON.parse(text) as Record<string, unknown>
  const data = text
    .split('\n')
    .filter((line) => line.startsWith('data:'))
    .map((line) => line.slice(5).trim())
    .filter(Boolean)
  return JSON.parse(data[data.length - 1] ?? '{}') as Record<string, unknown>
}

async function main(): Promise<void> {
  const home = join('/tmp', `agent-ux-results-test-${Date.now()}`)
  await mkdir(home, { recursive: true })
  const { createMcpAioApp } = await import('../server.js')
  const { app, stopBackground } = await createMcpAioApp(homeConfig(home), { disableScheduler: true })
  const server = app.listen(0, '127.0.0.1')
  await new Promise<void>((done) => server.once('listening', () => done()))
  const address = server.address()
  if (!address || typeof address !== 'object') throw new Error('the app did not bind a port')
  const base = `http://127.0.0.1:${address.port}`

  try {
    const claim = await fetch(`${base}/api/auth/claim`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ passcode: 'agent-ux-results-password' }),
    })
    assert.equal(claim.status, 201, 'auth claim must succeed')
    const { sessionToken } = (await claim.json()) as { sessionToken: string }
    const minted = await fetch(`${base}/api/tokens`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${sessionToken}` },
      body: JSON.stringify({
        label: 'agent-ux-results-test',
        role: 'admin',
        scopes: ['mcp:call', 'memory:read', 'memory:write', 'traces:read'],
      }),
    })
    const mintedBody = (await minted.json()) as { token?: string; error?: string }
    assert.ok(mintedBody.token, `token mint failed: ${mintedBody.error ?? minted.status}`)
    const token = mintedBody.token!

    interface CallResult {
      status: number
      result: Record<string, any>
      json: Record<string, any>
      text: string
    }

    const call = async (
      name: string,
      args: Record<string, unknown>,
      options: {
        capabilities?: Record<string, unknown>
        modern?: boolean
      } = {},
    ): Promise<CallResult> => {
      const modern = options.modern !== false
      const params: Record<string, unknown> = { name, arguments: args }
      if (modern) {
        params._meta = {
          'io.modelcontextprotocol/protocolVersion': MODERN,
          'io.modelcontextprotocol/clientInfo': { name: 'agent-ux-results-test', version: '1.0.0' },
          'io.modelcontextprotocol/clientCapabilities': options.capabilities ?? {},
        }
      }
      const headers: Record<string, string> = {
        'Content-Type': 'application/json',
        Accept: 'application/json, text/event-stream',
        Authorization: `Bearer ${token}`,
      }
      if (modern) {
        headers['MCP-Protocol-Version'] = MODERN
        headers['Mcp-Method'] = 'tools/call'
        headers['Mcp-Name'] = name
        if (typeof args.group === 'string') headers['Mcp-Param-Group'] = args.group
        if (typeof args.tool === 'string') headers['Mcp-Param-Tool'] = args.tool
      }
      const response = await fetch(`${base}/mcp?profile=full`, {
        method: 'POST',
        headers,
        body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params }),
      })
      const textBody = await response.text()
      const payload = payloadOf(response.headers.get('content-type') ?? '', textBody)
      const result = (payload.result ?? {}) as Record<string, any>
      const text = ((result.content as Array<{ type?: string; text?: string }> | undefined) ?? [])
        .map((item) => (item?.type === 'text' ? item.text ?? '' : ''))
        .join('\n')
      let json: Record<string, any> = {}
      try {
        json = JSON.parse(text) as Record<string, any>
      } catch {
        json = {}
      }
      return { status: response.status, result, json, text }
    }

    for (let i = 0; i < 5; i += 1) {
      const seeded = await call('memory_set', {
        key: `r3/note-${i}`,
        value: `Representative note ${i} with a long body ${'x'.repeat(120)}`,
        tags: ['r3', 'bench'],
      })
      assert.equal(seeded.result.isError, undefined, `memory_set ${i} failed: ${seeded.text}`)
    }

    // 1. Compact list rows by default; full rows with detail="full".
    const compact = await call('memory_list', { prefix: 'r3/', limit: 2 })
    assert.equal(compact.result.isError, undefined, compact.text)
    assert.equal(compact.json.detail, 'compact')
    assert.equal(compact.json.items.length, 2)
    assert.deepEqual(Object.keys(compact.json.items[0]).sort(), ['id', 'key', 'title'])
    assert.equal(compact.json.nextCursor === null, false)
    assert.equal(compact.json.pagination.nextCursor, compact.json.nextCursor)
    assert.equal(compact.json.total, 5)

    const full = await call('memory_list', { prefix: 'r3/', limit: 2, detail: 'full' })
    assert.equal(full.result.isError, undefined, full.text)
    assert.equal(full.json.detail, 'full')
    assert.deepEqual(Object.keys(full.json.items[0]).sort(), ['chars', 'id', 'key', 'supersededBy', 'tags', 'title', 'updatedAt'])

    // 2. Pagination walks the whole list without duplicates or gaps.
    const seen: string[] = []
    let cursor: string | null = null
    for (let guard = 0; guard < 20; guard += 1) {
      const page = await call('memory_list', {
        prefix: 'r3/',
        limit: 2,
        ...(cursor ? { cursor } : {}),
      })
      assert.equal(page.result.isError, undefined, page.text)
      for (const item of page.json.items) seen.push(item.key)
      cursor = page.json.nextCursor
      assert.equal(page.json.pagination.nextCursor, cursor)
      if (!cursor) break
    }
    assert.equal(cursor, null, 'last page must carry nextCursor: null')
    assert.deepEqual([...seen].sort(), ['r3/note-0', 'r3/note-1', 'r3/note-2', 'r3/note-3', 'r3/note-4'])
    assert.equal(new Set(seen).size, seen.length, 'pagination must not duplicate items')

    // Legacy offset and limit still work.
    const legacy = await call('memory_list', { prefix: 'r3/', offset: 1, limit: 2 })
    assert.equal(legacy.result.isError, undefined, legacy.text)
    assert.equal(legacy.json.items.length, 2)
    assert.equal(legacy.json.items[0].key, seen[1])

    // memory_search has compact hits too.
    const compactSearch = await call('memory_search', { query: 'Representative', limit: 2 })
    assert.equal(compactSearch.result.isError, undefined, compactSearch.text)
    assert.equal(compactSearch.json.detail, 'compact')
    assert.deepEqual(Object.keys(compactSearch.json.hits[0]).sort(), ['id', 'key', 'score', 'stale', 'staleHint', 'supersededBy', 'title'])
    const fullSearch = await call('memory_search', { query: 'Representative', limit: 1, detail: 'full' })
    assert.ok(typeof fullSearch.json.hits[0].excerpt === 'string')
    assert.ok(Array.isArray(fullSearch.json.hits[0].tags))

    // tool_search has one compact hit shape: name and description; whenToUse only adds a real condition.
    const toolSearch = await call('tool_search', { query: 'memory note', limit: 3 })
    assert.equal(toolSearch.result.isError, undefined, toolSearch.text)
    assert.deepEqual(
      Object.keys(toolSearch.json).filter((key) => key !== '_untrustedContent').sort(),
      ['count', 'matches', 'missing', 'nearestCategory', 'query'],
    )
    assert.ok(toolSearch.json.matches.length > 0 && toolSearch.json.matches.length <= 3)
    assert.deepEqual(Object.keys(toolSearch.json.matches[0]).sort(), ['description', 'name'])
    assert.equal(toolSearch.json.matches[0].whenToUse, undefined)
    assert.equal(toolSearch.json.matches[0].inputSchema, undefined)
    assert.equal(toolSearch.json.missing, null)
    assert.equal(toolSearch.json.nearestCategory, null)
    const described = await call('tool_describe', { tools: [toolSearch.json.matches[0].name] })
    assert.equal(described.result.isError, undefined, described.text)
    assert.equal(described.json.count, 1)
    assert.ok(described.json.tools[0].inputSchema)
    assert.equal(described.json.tools[0].exampleCall.tool, toolSearch.json.matches[0].name)

    // Task list compact rows and pagination.
    for (let i = 0; i < 3; i += 1) {
      const added = await call('task_add', { title: `R3 task ${i}`, note: 'long note '.repeat(20) })
      assert.equal(added.result.isError, undefined, added.text)
    }
    const tasks = await call('task_list', { limit: 2 })
    assert.equal(tasks.result.isError, undefined, tasks.text)
    assert.deepEqual(Object.keys(tasks.json.tasks[0]).sort(), ['id', 'status', 'title'])
    const tasksFull = await call('task_list', { limit: 1, detail: 'full' })
    assert.ok(typeof tasksFull.json.tasks[0].note === 'string')

    // 3. Every validation error carries a hint.
    const missing = await call('memory_get', {})
    assert.equal(missing.result.isError, true, 'client without elicitation gets the old error')
    assert.equal(missing.json.code, 'INVALID_ARGUMENTS')
    assert.ok(typeof missing.json.hint === 'string' && missing.json.hint.length > 10, 'missing field hint')
    assert.notEqual(missing.result.resultType, 'input_required', 'no input_required without elicitation capability')
    assert.equal(missing.result.inputRequests, undefined)

    const badType = await call('task_list', { limit: 'many' })
    assert.equal(badType.result.isError, true)
    assert.equal(badType.json.code, 'INVALID_ARGUMENTS')
    assert.ok(typeof badType.json.hint === 'string' && badType.json.hint.length > 10, 'type hint')

    const unknownGroup = await call('tool_search', { query: 'memory', group: 'not-a-group' })
    assert.equal(unknownGroup.result.isError, true)
    assert.ok(typeof unknownGroup.json.code === 'string' && unknownGroup.json.code.length > 0)
    assert.ok(typeof unknownGroup.json.hint === 'string' && unknownGroup.json.hint.includes('group'))

    const unknownNote = await call('memory_get', { key: 'r3/does-not-exist' })
    assert.equal(unknownNote.result.isError, true)
    assert.match(String(unknownNote.json.message), /not found/i)
    assert.ok(typeof unknownNote.json.hint === 'string' && unknownNote.json.hint.length > 10, 'unknown id hint')

    // 4. Form elicitation asks for the one missing read parameter.
    for (const [tool, field, seededValue] of [
      ['memory_get', 'key', 'r3/note-0'],
      ['goal_get', 'goalId', 'goal_example'],
      ['fs_read', 'path', 'README.md'],
      ['handover_read', 'id', 'handover_example'],
      ['skill_read', 'name', 'skill_example'],
    ] as const) {
      const asked = await call(
        tool,
        {},
        { capabilities: { elicitation: {} } },
      )
      assert.equal(asked.status, 200, `${tool} elicitation status`)
      assert.equal(asked.result.resultType, 'input_required', `${tool} must ask for ${field}`)
      assert.equal(asked.result.structuredContent, undefined)
      const request = asked.result.inputRequests?.[field] as
        | { method?: string; params?: { message?: string; requestedSchema?: { properties?: Record<string, unknown> } } }
        | undefined
      assert.ok(request, `${tool} must embed one form under "${field}"`)
      assert.equal(request.method, 'elicitation/create')
      assert.ok(request.params?.requestedSchema?.properties?.[field], `${tool} schema must request ${field}`)
      assert.match(String(request.params?.message), new RegExp(field))
      assert.ok(typeof asked.result.requestState === 'string' && asked.result.requestState.length > 20)
      assert.ok(seededValue.length > 0)
    }

    // Same call without the capability keeps the old error with a hint.
    const noCap = await call('memory_get', {})
    assert.equal(noCap.result.isError, true)
    assert.equal(noCap.json.code, 'INVALID_ARGUMENTS')
    assert.ok(typeof noCap.json.hint === 'string')

    // Legacy (2025) client never gets an elicitation request.
    const legacyCall = await call('memory_get', {}, { modern: false })
    assert.notEqual(legacyCall.result.resultType, 'input_required')
    assert.equal(legacyCall.result.inputRequests, undefined)
    assert.equal(legacyCall.result.isError, true)
    assert.equal(legacyCall.json.code, 'INVALID_ARGUMENTS')
    assert.ok(typeof legacyCall.json.hint === 'string')

    console.log('ALL AGENT UX RESULTS TESTS PASSED')
  } finally {
    await stopBackground()
    server.closeAllConnections?.()
    await new Promise<void>((done) => server.close(() => done()))
    await rm(home, { recursive: true, force: true })
  }
}

main().catch((error) => {
  console.error(error)
  process.exit(1)
})
