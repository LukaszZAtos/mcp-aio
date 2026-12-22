/**
 * R1 Gateway 2.0 suite: natural-language tool_search accuracy, detail modes,
 * group filter, non-empty fallback, tool_dispatch validation/approval, and
 * code_mode_exec bindings.
 *
 * Run from console/:
 *   npx tsx tests/agent-ux-gateway.test.ts
 */
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

import { config } from '../agent-env-mcp-server/src/config.js'
import type { Config } from '../agent-env-mcp-server/src/config.js'
import { MANUAL, MANUAL_SUMMARY } from '../agent-env-mcp-server/src/manual.js'
import { TOOL_GROUPS } from '../agent-env-mcp-server/src/tools/env.js'
import { buildProjectionTree, projectFields, shapeCodeModeCallResult } from '../agent-env-mcp-server/src/tools/gateway.js'
import { buildDescribedTool } from '../agent-env-mcp-server/src/lib/tool-discovery.js'
import { isWeakRelativeMatch } from '../agent-env-mcp-server/src/tools/tool-search.js'

const consoleRoot = join(dirname(fileURLToPath(import.meta.url)), '..')
const MODERN = '2026-07-28'

interface QueryEntry {
  id: string
  lang: string
  query: string
  expected: string[]
}

interface SearchHit {
  name: string
  description: string
  whenToUse?: string
  inputSchema?: Record<string, unknown>
  outputSchema?: Record<string, unknown>
}

interface SearchPayload {
  query: string
  count: number
  matches: SearchHit[]
  missing: string | null
  nearestCategory: { id: string; category: string; tools: string[] } | null
}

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
  const home = join('/tmp', `agent-ux-gateway-test-${Date.now()}`)
  await mkdir(home, { recursive: true })
  const { createMcpAioApp } = await import('../server.js')
  const testConfig = homeConfig(home)
  testConfig.ssrfAllowLocal = true
  const { app, stopBackground } = await createMcpAioApp(testConfig, { disableScheduler: true })
  const server = app.listen(0, '127.0.0.1')
  await new Promise<void>((done) => server.once('listening', () => done()))
  const address = server.address()
  if (!address || typeof address !== 'object') throw new Error('the app did not bind a port')
  const base = `http://127.0.0.1:${address.port}`

  try {
    const claim = await fetch(`${base}/api/auth/claim`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ passcode: 'agent-ux-gateway-password' }),
    })
    assert.equal(claim.status, 201, 'auth claim must succeed')
    const { sessionToken } = (await claim.json()) as { sessionToken: string }
    const minted = await fetch(`${base}/api/tokens`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${sessionToken}` },
      body: JSON.stringify({
        label: 'agent-ux-gateway-test',
        role: 'admin',
        scopes: ['mcp:call', 'memory:read', 'memory:write', 'traces:read'],
      }),
    })
    const mintedBody = (await minted.json()) as { token?: string; error?: string }
    assert.ok(mintedBody.token, `token mint failed: ${mintedBody.error ?? minted.status}`)
    const token = mintedBody.token

    const rpc = async (
      method: string,
      params: Record<string, unknown> = {},
      toolName?: string,
      extraHeaders: Record<string, string> = {},
      query = 'profile=gateway',
    ): Promise<{ status: number; payload: Record<string, unknown> }> => {
      const response = await fetch(`${base}/mcp?${query}`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json, text/event-stream',
          Authorization: `Bearer ${token}`,
          'MCP-Protocol-Version': MODERN,
          'Mcp-Method': method,
          ...(toolName ? { 'Mcp-Name': toolName } : {}),
          ...extraHeaders,
        },
        body: JSON.stringify({
          jsonrpc: '2.0',
          id: 1,
          method,
          params: {
            ...params,
            _meta: {
              'io.modelcontextprotocol/protocolVersion': MODERN,
              'io.modelcontextprotocol/clientInfo': { name: 'agent-ux-gateway-test', version: '1.0.0' },
              'io.modelcontextprotocol/clientCapabilities': {},
            },
          },
        }),
      })
      const text = await response.text()
      return { status: response.status, payload: payloadOf(response.headers.get('content-type') ?? '', text) }
    }

    const call = async (
      name: string,
      args: Record<string, unknown>,
      extraHeaders: Record<string, string> = {},
      query = 'profile=gateway',
    ): Promise<{ isError: boolean; text: string; json: Record<string, any>; meta?: Record<string, any> }> => {
      const headers: Record<string, string> = { ...extraHeaders }
      if (typeof args.group === 'string') headers['Mcp-Param-Group'] = args.group
      if (typeof args.tool === 'string') headers['Mcp-Param-Tool'] = args.tool
      const response = await rpc('tools/call', { name, arguments: args }, name, headers, query)
      assert.equal(response.status, 200, `${name} must answer HTTP 200`)
      const result = (response.payload.result ?? {}) as {
        isError?: boolean
        content?: Array<{ type?: string; text?: string }>
        _meta?: Record<string, any>
      }
      const text = (result.content ?? [])
        .map((item) => (item?.type === 'text' ? item.text ?? '' : ''))
        .join('\n')
      let json: Record<string, any> = {}
      try {
        json = JSON.parse(text) as Record<string, any>
      } catch {
        json = {}
      }
      return { isError: Boolean(result.isError), text, json, meta: result._meta }
    }

    // 1. The gateway exposes exactly four meta-tools and submit_feedback.
    const list = await rpc('tools/list')
    const toolNames = (((list.payload.result ?? {}) as { tools?: Array<{ name: string }> }).tools ?? [])
      .map((tool) => tool.name)
      .sort()
    assert.deepEqual(toolNames, ['code_mode_exec', 'submit_feedback', 'tool_describe', 'tool_dispatch', 'tool_search'])

    // 2. Search accuracy on the shared query file.
    const queryFile = JSON.parse(
      await readFile(join(consoleRoot, 'scripts', 'agent-ux-bench-queries.json'), 'utf8'),
    ) as { queries: QueryEntry[] }
    let top1 = 0
    let top3 = 0
    let mrr = 0
    const misses: string[] = []
    for (const entry of queryFile.queries) {
      const result = await call('tool_search', { query: entry.query, limit: 8 })
      assert.equal(result.isError, false, `tool_search failed for ${entry.id}: ${result.text}`)
      const payload = result.json as unknown as SearchPayload
      const ranked = (payload.matches ?? []).map((match) => match.name)
      const index = ranked.findIndex((name) => entry.expected.includes(name))
      const rank = index >= 0 ? index + 1 : null
      if (rank === 1) top1 += 1
      if (rank !== null && rank <= 3) top3 += 1
      if (rank !== null) mrr += 1 / rank
      else misses.push(`${entry.id} (${entry.query})`)
    }
    const total = queryFile.queries.length
    const top3Rate = top3 / total
    const mrRate = mrr / total
    assert.ok(
      top3Rate >= 0.7,
      `tool_search top-3 must be >= 70%, got ${(top3Rate * 100).toFixed(1)}% (${top3}/${total}); misses: ${misses.join(', ')}`,
    )
    assert.ok(
      mrRate >= 0.5,
      `tool_search MRR must be >= 0.5, got ${mrRate.toFixed(3)}; misses: ${misses.join(', ')}`,
    )
    console.log(
      `PASS gateway search accuracy: top1=${((top1 / total) * 100).toFixed(1)}% top3=${((top3 / total) * 100).toFixed(1)}% mrr=${mrRate.toFixed(3)}`,
    )

    // 3. Compact hits carry only name, description and whenToUse; tool_describe adds the schema and example call.
    for (const [query, expected] of [
      ['modify billing.py to correct a typo', 'fs_edit'],
      ['edytuj plik src/metrics.ts', 'fs_edit'],
      ['edit "billing customer.py"', 'fs_edit'],
      ['modify "C:\\src\\billing.py"', 'fs_edit'],
      ['edit notes.md.', 'fs_edit'],
      ['edit .env', 'fs_edit'],
      ['edit src/żółw.ts', 'fs_edit'],
      ['proszę zmień plik "źródła/koszty projektu.py"', 'fs_edit'],
      ['budget_forecast', 'budget_forecast'],
      ['prognoza kosztów projektu', 'cost_predictor_forecast'],
      ['modify 1.5 hours of scheduled tasks', 'task_update'],
      ['edit v1.2 deployment automation', 'workflow_save'],
      ['find files containing deployment settings', 'fs_grep'],
      ['znajdź pliki zawierające nazwę modelu', 'fs_grep'],
      ['prosze znajdz pliki zawierajace model', 'fs_grep'],
    ]) {
      const lookup = await call('tool_search', { query, limit: 3 })
      const hits = (lookup.json as unknown as SearchPayload).matches ?? []
      assert.equal(hits[0]?.name, expected, JSON.stringify({ query, hits }))
    }

    const search = await call('tool_search', {
      query: 'zapisz notatkę do pamięci o konwencji commitów',
      limit: 5,
    })
    assert.equal(search.isError, false, search.text)
    const searchPayload = search.json as unknown as SearchPayload
    assert.ok(searchPayload.matches.length > 0 && searchPayload.matches.length <= 5)
    for (const hit of searchPayload.matches) {
      assert.deepEqual(Object.keys(hit).sort(), ['description', 'name'])
      assert.ok(hit.description.length > 0)
      assert.equal('whenToUse' in hit, false, 'tool_search drops whenToUse when it repeats the description')
      assert.equal('inputSchema' in hit, false, 'tool_search must not return inputSchema')
    }
    const memoryHit = searchPayload.matches.find((hit) => hit.name === 'memory_set')
    assert.ok(memoryHit, `tool_search must find memory_set, got ${searchPayload.matches.map((m) => m.name).join(', ')}`)
    const described = await call('tool_describe', { tools: ['memory_set'] })
    assert.equal(described.isError, false, described.text)
    assert.equal(described.json.count, 1)
    const memorySet = described.json.tools[0]
    assert.equal(memorySet.name, 'memory_set')
    assert.equal(typeof memorySet.description, 'string')
    assert.equal('whenToUse' in memorySet, false, 'tool_describe drops whenToUse when it repeats the description')
    assert.ok(memorySet.inputSchema && typeof memorySet.inputSchema === 'object', 'tool_describe must include inputSchema')
    assert.equal(memorySet.exampleCall.tool, 'memory_set')
    assert.equal(typeof memorySet.exampleCall.args, 'object')
    assert.ok('key' in memorySet.exampleCall.args && 'value' in memorySet.exampleCall.args)

    // Unknown tool_describe names fail with nearest matches instead of an empty result.
    const unknownDescribe = await call('tool_describe', { tools: ['memory_st'] })
    assert.equal(unknownDescribe.isError, true)
    assert.match(unknownDescribe.text, /Unknown tool/)
    assert.match(String(unknownDescribe.json.hint), /Nearest matches: .*memory_/)
    const tooMany = await call('tool_describe', { tools: ['a', 'b', 'c', 'd', 'e', 'f'] })
    assert.equal(tooMany.isError, true, 'more than 5 names must fail')
    assert.match(tooMany.text, /5|at most/i)

    // 4. group filters the result set.
    const grouped = await call('tool_search', { query: 'zapisz notatkę do pamięci', group: 'memory', limit: 8 })
    assert.equal(grouped.isError, false, grouped.text)
    const groupedPayload = grouped.json as unknown as SearchPayload
    const memoryTools = new Set(TOOL_GROUPS.find((group) => group.group === 'memory')?.tools ?? [])
    assert.ok(groupedPayload.matches.length > 0, 'group=memory must return matches')
    assert.ok(
      groupedPayload.matches.every((match) => memoryTools.has(match.name)),
      'group=memory must not return tools from another group',
    )
    const unknownGroup = await call('tool_search', { query: 'memory', group: 'no_such_group' })
    assert.equal(unknownGroup.isError, true)
    assert.match(unknownGroup.text, /Unknown tool group/)
    assert.match(unknownGroup.text, /hint/)

    // 5. A query with no hits explains what is missing and names the nearest category.
    const fallback = await call('tool_search', { query: 'xyzzyqwerty quuxfoobar zzz' })
    assert.equal(fallback.isError, false, fallback.text)
    const fallbackPayload = fallback.json as unknown as SearchPayload
    assert.equal(fallbackPayload.count, 0)
    assert.deepEqual(fallbackPayload.matches, [], 'no-hit query must not return random tools')
    assert.ok(typeof fallbackPayload.missing === 'string' && fallbackPayload.missing.length > 10)
    assert.ok(fallbackPayload.nearestCategory, 'no-hit query must name the nearest category')
    assert.equal(typeof fallbackPayload.nearestCategory.id, 'string')
    assert.equal(typeof fallbackPayload.nearestCategory.category, 'string')
    assert.ok(fallbackPayload.nearestCategory.tools.length > 0)

    // 5b. R152: three searches without a successful dispatch add a numeric next_step in _meta;
    // one search plus a successful dispatch does not. Ranking and tools/list stay unchanged.
    const cleanSession = { 'X-MCP-Session-Id': 'r152-clean-session' }
    const cleanSearch = await call('tool_search', { query: 'zapisz notatkę do pamięci', limit: 5 }, cleanSession)
    assert.equal(cleanSearch.isError, false, cleanSearch.text)
    assert.equal(cleanSearch.meta?.next_step, undefined, 'one search must not add next_step')
    const cleanDispatch = await call(
      'tool_dispatch',
      { tool: 'memory_set', args: { key: 'r152/hint', value: 'ok' } },
      cleanSession,
    )
    assert.equal(cleanDispatch.isError, false, cleanDispatch.text)
    const cleanSecond = await call('tool_search', { query: 'zapisz notatkę do pamięci', limit: 5 }, cleanSession)
    assert.equal(cleanSecond.isError, false, cleanSecond.text)
    assert.equal(cleanSecond.meta?.next_step, undefined, 'a successful dispatch must prevent the numeric hint')

    const hintSession = { 'X-MCP-Session-Id': 'r152-hint-session' }
    const ranks: string[][] = []
    let hinted: { meta?: Record<string, any>; json: Record<string, any> } | null = null
    for (let i = 0; i < 3; i += 1) {
      const searchRun = await call(
        'tool_search',
        { query: 'zapisz notatkę do pamięci o konwencji commitów', limit: 5 },
        hintSession,
      )
      assert.equal(searchRun.isError, false, searchRun.text)
      ranks.push((searchRun.json.matches ?? []).map((match: { name: string }) => match.name))
      if (i < 2) assert.equal(searchRun.meta?.next_step, undefined, 'hint must wait for the numeric threshold')
      else hinted = searchRun
    }
    assert.ok(hinted?.meta?.next_step, 'three searches without dispatch must add next_step to _meta')
    assert.match(String(hinted?.meta?.next_step), /profile=coding|tool_describe/)
    assert.equal(ranks[2]?.length, ranks[1]?.length, 'next_step must not change the number of tool_search hits')
    assert.equal(ranks[2]?.[0], ranks[1]?.[0], 'next_step must not move the top tool_search hit')
    assert.equal('next_step' in (hinted?.json ?? {}), false, 'next_step must stay in _meta, not in the JSON body')
    const listedAfterHint = await rpc('tools/list')
    const namesAfterHint = (((listedAfterHint.payload.result ?? {}) as { tools?: Array<{ name: string }> }).tools ?? [])
      .map((tool) => tool.name)
      .sort()
    assert.deepEqual(namesAfterHint, toolNames, 'next_step must not change tools/list')

    // 6. Unknown tool in dispatch fails with a hint that names the closest tools.
    const unknownTool = await call('tool_dispatch', { tool: 'memory_st', args: {} })
    assert.equal(unknownTool.isError, true)
    assert.equal(unknownTool.json.code, 'TOOL_ERROR')
    assert.match(unknownTool.text, /tool_search/)
    assert.match(unknownTool.text, /memory_set|memory_search|memory_get/)

    // 7. Invalid arguments in dispatch name the field and the fix.
    const invalidArgs = await call('tool_dispatch', { tool: 'memory_set', args: { key: 123 } })
    assert.equal(invalidArgs.isError, true)
    assert.equal(invalidArgs.json.code, 'INVALID_ARGUMENTS')
    assert.match(String(invalidArgs.json.message), /key/)
    assert.match(String(invalidArgs.json.message), /string|number|type/i)
    assert.match(String(invalidArgs.json.hint), /Fix these fields: key/)
    assert.match(String(invalidArgs.json.hint), /type|allowed values/i)

    // 8. Approval-gated tool via dispatch reports waiting consent, not success.
    const gated = await call('tool_dispatch', { tool: 'memory_delete', args: { key: 'does/not/exist' } })
    assert.equal(gated.isError, true)
    assert.match(gated.text, /APPROVAL_REQUIRED|MRTR/)
    assert.match(gated.text, /awaits|approval|input_required/i)

    // 9. Code mode exposes mcp.call and mcp.search, and returns only filtered fields.
    const code = await call('code_mode_exec', {
      code: `
        const set = await mcp.call('memory_set', { key: 'gateway/r1/code', value: '42' });
        const hits = mcp.search('zapisz notatkę do pamięci');
        return { setOk: set.ok, names: hits.matches.slice(0, 3).map((m) => m.tool), searchApproximate: hits.approximate };
      `,
    })
    assert.equal(code.isError, false, code.text)
    const codePayload = code.json as {
      ok: boolean
      callsCount: number
      result: { setOk: boolean; names: string[]; searchApproximate: boolean }
    }
    assert.equal(codePayload.ok, true)
    assert.equal(codePayload.callsCount, 1)
    assert.equal(codePayload.result.setOk, true)
    assert.ok(codePayload.result.names.includes('memory_set'), `mcp.search must find memory_set, got ${codePayload.result.names.join(', ')}`)
    assert.equal(codePayload.result.searchApproximate, false)

    // 10. Code mode keeps the approval gate: an unapproved call is reported as waiting, not as success.
    const codeGate = await call('code_mode_exec', {
      code: `const r = await mcp.call('memory_delete', { key: 'gateway/r1/code' }); return { ok: r.ok, code: r.data?.code ?? null, hint: r.data?.hint ?? null };`,
    })
    assert.equal(codeGate.isError, false, codeGate.text)
    const codeGatePayload = codeGate.json as {
      ok: boolean
      result: { ok: boolean; code: string | null; hint: string | null }
    }
    assert.equal(codeGatePayload.ok, true)
    assert.equal(codeGatePayload.result.ok, false, 'code mode must not report an unapproved call as ok')
    assert.equal(codeGatePayload.result.code, 'APPROVAL_REQUIRED')
    assert.match(String(codeGatePayload.result.hint ?? ''), /awaits a decision|approval/i)

    // 11. T26 guidance: the manual and start instructions name single-call vs
    // chains/fan-out and the projection helper, with one worked example.
    assert.ok(MANUAL.includes('mcp.callProjected'), 'manual documents mcp.callProjected')
    assert.match(MANUAL, /tool_dispatch[\s\S]{0,20}for a single call/i, 'manual keeps tool_dispatch for a single call')
    assert.match(MANUAL, /code_mode_exec[\s\S]{0,20}for chains and fan-out/i, 'manual keeps code_mode_exec for chains and fan-out')
    assert.ok(MANUAL.includes('mcp.callProjected("memory_search"'), 'manual has a worked callProjected example')
    assert.ok(MANUAL.includes('hits[].key'), 'manual example shows a nested array path')
    assert.ok(MANUAL_SUMMARY.includes('tool_dispatch for one call'), 'start instructions keep tool_dispatch for one call')
    assert.ok(MANUAL_SUMMARY.includes('code_mode_exec for chains and fan-out'), 'start instructions keep code_mode_exec for chains and fan-out')
    assert.ok(MANUAL_SUMMARY.includes('callProjected'), 'start instructions name the projection helper')

    // 12. T24/T26 projection helper: selected fields, nested objects, nested
    // arrays, missing fields, unknown tool, tool error and large results.
    const seeded = await call('code_mode_exec', {
      code: `
        await mcp.call('memory_set', { key: 'gateway/r229/a', value: 'alpha', tags: ['r229'] });
        await mcp.call('memory_set', { key: 'gateway/r229/b', value: 'beta', tags: ['r229'] });
        return true;
      `,
    })
    assert.equal(seeded.isError, false, seeded.text)

    const selected = await call('code_mode_exec', {
      code: `
        return await mcp.callProjected('memory_get', { key: 'gateway/r229/a' }, ['record.key']);
      `,
    })
    assert.equal(selected.isError, false, selected.text)
    assert.deepEqual(selected.json.result, { record: { key: 'gateway/r229/a' } })
    assert.equal('value' in (selected.json.result.record ?? {}), false, 'projection omits unselected fields')

    const nested = await call('code_mode_exec', {
      code: `
        return await mcp.callProjected('memory_search', { query: 'gateway/r229', detail: 'full' }, ['total', 'hits[].key', 'hits[].tags[]']);
      `,
    })
    assert.equal(nested.isError, false, nested.text)
    const nestedResult = nested.json.result as { total?: number; hits?: Array<{ key?: string; tags?: string[] }> }
    assert.equal(typeof nestedResult.total, 'number')
    assert.ok((nestedResult.hits ?? []).length >= 2)
    for (const hit of nestedResult.hits ?? []) {
      assert.deepEqual(Object.keys(hit).sort(), ['key', 'tags'])
      assert.ok(hit.key?.startsWith('gateway/r229/'))
      assert.deepEqual(hit.tags, ['r229'])
    }

    const missing = await call('code_mode_exec', {
      code: `
        return await mcp.callProjected('memory_get', { key: 'gateway/r229/a' }, ['record.key', 'record.missing.deep', 'nope']);
      `,
    })
    assert.equal(missing.isError, false, missing.text)
    assert.deepEqual(missing.json.result, { record: { key: 'gateway/r229/a' } })

    const unknownProjected = await call('code_mode_exec', {
      code: `
        try {
          await mcp.callProjected('no_such_projected_tool', {}, ['x']);
          return { caught: false };
        } catch (error) {
          return { caught: true, message: String(error.message || error) };
        }
      `,
    })
    assert.equal(unknownProjected.isError, false, unknownProjected.text)
    assert.equal(unknownProjected.json.result.caught, true)
    assert.match(String(unknownProjected.json.result.message), /TOKEN_POLICY_DENIED|no_such_projected_tool/)

    // R239: projection keeps "__proto__" as an own JSON field and never touches Object.prototype.
    const protoData = JSON.parse('{"__proto__":{"polluted":"yes"},"ok":1}')
    const protoProjected = projectFields(protoData, buildProjectionTree(['__proto__.polluted', 'ok'])) as Record<string, unknown>
    assert.equal(Object.getPrototypeOf(protoProjected), Object.prototype, 'projected result keeps a normal prototype')
    assert.equal(Object.prototype.hasOwnProperty.call(protoProjected, '__proto__'), true, '__proto__ stays an own field')
    assert.equal(JSON.stringify(protoProjected), '{"__proto__":{"polluted":"yes"},"ok":1}')
    assert.equal(({} as any).polluted, undefined, 'projection never pollutes Object.prototype')

    const toolError = await call('code_mode_exec', {
      code: `
        return await mcp.callProjected('memory_get', { key: 'gateway/r229/missing' }, ['record.key']);
      `,
    })
    assert.equal(toolError.isError, false, toolError.text)
    assert.equal(toolError.json.ok, false)
    assert.equal(toolError.json.isError, true)
    assert.match(String(toolError.json.data?.message ?? ''), /not found/i)
    assert.equal('text' in toolError.json, false, 'structured error must not mirror text')
    assert.ok(toolError.json.data?.code, 'tool error keeps its structured code')

    const bigValue = 'x'.repeat(15_000)
    const bigSeed = await call('tool_dispatch', {
      tool: 'memory_set',
      args: { key: 'gateway/r229/big', value: bigValue },
    })
    assert.equal(bigSeed.isError, false, bigSeed.text)
    const bigProjected = await call('code_mode_exec', {
      code: `
        return await mcp.callProjected('memory_get', { key: 'gateway/r229/big' }, ['record.key']);
      `,
    })
    assert.equal(bigProjected.isError, false, bigProjected.text)
    assert.deepEqual(bigProjected.json.result, { record: { key: 'gateway/r229/big' } })
    assert.ok(bigProjected.text.length < 2_000, 'a large tool payload projected to one small field stays small')

    const spillKeys = ['s1', 's2', 's3', 's4', 's5', 's6']
    for (const suffix of spillKeys) {
      const seededMedium = await call('tool_dispatch', {
        tool: 'memory_set',
        args: { key: `gateway/r229/${suffix}`, value: 'y'.repeat(250) },
      })
      assert.equal(seededMedium.isError, false, seededMedium.text)
    }
    const spilled = await rpc(
      'tools/call',
      {
        name: 'code_mode_exec',
        arguments: {
          code: `
            const values = [];
            for (const suffix of ${JSON.stringify(spillKeys)}) {
              const projected = await mcp.callProjected('memory_get', { key: 'gateway/r229/' + suffix }, ['record.value']);
              values.push(projected);
            }
            return values;
          `,
        },
      },
      'code_mode_exec',
      {},
      'profile=gateway&maxOutputChars=1000',
    )
    assert.equal(spilled.status, 200)
    const spilledResult = (spilled.payload.result ?? {}) as {
      isError?: boolean
      content?: Array<{ type?: string; text?: string }>
    }
    assert.equal(Boolean(spilledResult.isError), false)

    assert.ok(
      (spilledResult.content ?? []).some((block) => block.type === 'resource_link'),
      'a projected result above maxOutputChars spills to an artifact link like code_mode_exec',
    )
    const spilledEnvelope = JSON.parse(
      (spilledResult.content ?? []).find((block) => block.type === 'text')?.text ?? '{}',
    ) as { spilledToArtifact?: boolean }
    assert.equal(spilledEnvelope.spilledToArtifact, true)

    // R331: drive the gateway with the official client the way an agent does.
    // First tool_dispatch has no cached tools/list yet, so the SDK handler
    // rejects the missing Mcp-Param-Tool once; the client refreshes tools/list
    // and retries. That expected recovery must not print a handler error, the
    // next dispatch must carry the header on the first try, a wrong header must
    // still be refused, and the official client must work on the legacy path too.
    {
      const { Client, StreamableHTTPClientTransport } = await import('@modelcontextprotocol/client')
      const r331Rel = `r331-gateway-selfuse-${process.pid}.txt`
      const r331Trace: Array<Record<string, unknown>> = []
      const tracedFetch = (async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
        const req = new Request(input, init)
        const requestText = await req.clone().text()
        let requestBody: Record<string, any> | null = null
        try {
          requestBody = JSON.parse(requestText) as Record<string, any>
        } catch {
          requestBody = null
        }
        const response = await fetch(input, init)
        const responseText = await response.clone().text()
        let errorCode: number | null = null
        let errorMessage = ''
        try {
          const parsed = JSON.parse(responseText) as { error?: { code?: number; message?: string } }
          errorCode = typeof parsed.error?.code === 'number' ? parsed.error.code : null
          errorMessage = String(parsed.error?.message ?? '')
        } catch {
          // Not JSON.
        }
        r331Trace.push({
          rpcMethod: typeof requestBody?.method === 'string' ? requestBody.method : null,
          rpcTool: typeof requestBody?.params?.name === 'string' ? requestBody.params.name : null,
          dispatchTool: typeof requestBody?.params?.arguments?.tool === 'string' ? requestBody.params.arguments.tool : null,
          paramTool: req.headers.get('mcp-param-tool'),
          status: response.status,
          errorCode,
          errorMessage,
        })
        return response
      }) as typeof fetch
      const capturedStderr: string[] = []
      const originalWrite = process.stderr.write.bind(process.stderr)
      const patchedWrite = ((chunk: unknown): boolean => {
        capturedStderr.push(String(chunk))
        return true
      }) as unknown as typeof process.stderr.write
      ;(process.stderr as unknown as { write: typeof process.stderr.write }).write = patchedWrite
      const modernClient = new Client({ name: 'r331-modern-agent', version: '1.0.0' }, { versionNegotiation: { mode: 'auto' } })
      const modernTransport = new StreamableHTTPClientTransport(new URL(`${base}/mcp?profile=gateway`), {
        fetch: tracedFetch as never,
        requestInit: { headers: { Authorization: `Bearer ${token}` } },
      })
      const legacyClient = new Client({ name: 'r331-legacy-agent', version: '1.0.0' }, { versionNegotiation: { mode: 'legacy' } })
      const legacyTransport = new StreamableHTTPClientTransport(new URL(`${base}/mcp?profile=gateway`), {
        fetch: tracedFetch as never,
        requestInit: { headers: { Authorization: `Bearer ${token}` } },
      })
      try {
        await modernClient.connect(modernTransport)
        r331Trace.length = 0
        const search = await modernClient.callTool({ name: 'tool_search', arguments: { query: 'read a file', limit: 2 } })
        assert.equal(Boolean(search.isError), false, 'official client tool_search must succeed')
        const write = await modernClient.callTool({
          name: 'tool_dispatch',
          arguments: { tool: 'fs_write', args: { path: r331Rel, content: 'r331 gateway self-use\n' } },
        })
        assert.equal(Boolean(write.isError), false, `official client tool_dispatch fs_write must succeed: ${JSON.stringify(write).slice(0, 300)}`)
        const writeText = ((write.content ?? []) as Array<{ type?: string; text?: string }>).find((b) => b.type === 'text')?.text
        const writeBody = JSON.parse(String(writeText ?? '{}')) as Record<string, any>
        assert.equal(writeBody.scope, 'workspace', 'fs_write defaults scope to workspace when omitted')
        assert.equal(writeBody.path, r331Rel)
        const rejectedBeforeRetry = r331Trace.filter((entry) => entry.status === 400 && entry.errorCode === -32020)
        assert.equal(rejectedBeforeRetry.length, 1, 'the first dispatch is refused once before the client refreshes tools/list')
        assert.equal(rejectedBeforeRetry[0]?.paramTool, null, 'the refused first attempt carries no Mcp-Param-Tool header')
        const refresh = r331Trace.find((entry) => entry.rpcMethod === 'tools/list' && entry.status === 200)
        assert.ok(refresh, 'the official client refreshes tools/list after the -32020 refusal')
        const retriedWrite = r331Trace.filter((entry) => entry.rpcTool === 'tool_dispatch' && entry.dispatchTool === 'fs_write' && entry.status === 200)
        assert.equal(retriedWrite.length, 1, 'the retried dispatch succeeds')
        assert.equal(retriedWrite[0]?.paramTool, 'fs_write', 'the retried dispatch carries the matching Mcp-Param-Tool header')
        const read = await modernClient.callTool({ name: 'tool_dispatch', arguments: { tool: 'fs_read', args: { path: r331Rel } } })
        assert.equal(Boolean(read.isError), false, 'official client tool_dispatch fs_read must succeed')
        const readAttempts = r331Trace.filter((entry) => entry.rpcTool === 'tool_dispatch' && entry.dispatchTool === 'fs_read')
        assert.equal(readAttempts.length, 1, 'the next dispatch needs no header recovery round trip')
        assert.equal(readAttempts[0]?.status, 200)
        assert.equal(readAttempts[0]?.paramTool, 'fs_read')
        assert.equal(r331Trace.filter((entry) => entry.status === 400 && entry.errorCode === -32020).length, 1, 'only one header recovery per client session')

        // The official client keeps working on the legacy path (no param headers).
        await legacyClient.connect(legacyTransport)
        const legacyRead = await legacyClient.callTool({ name: 'tool_dispatch', arguments: { tool: 'fs_read', args: { path: r331Rel } } })
        assert.equal(Boolean(legacyRead.isError), false, `official legacy client tool_dispatch must succeed: ${JSON.stringify(legacyRead).slice(0, 300)}`)

        await new Promise((resolve) => setTimeout(resolve, 150))
        const successfulFlowStderr = capturedStderr.join('')
        assert.equal(
          successfulFlowStderr.includes('[mcp] handler error'),
          false,
          `expected param-header recovery must not log a handler error: ${successfulFlowStderr.slice(0, 600)}`,
        )

        // A wrong Mcp-Param-Tool value must still be refused on the modern path.
        const mismatch = await fetch(`${base}/mcp?profile=gateway`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Accept: 'application/json, text/event-stream',
            Authorization: `Bearer ${token}`,
            'MCP-Protocol-Version': MODERN,
            'Mcp-Method': 'tools/call',
            'Mcp-Name': 'tool_dispatch',
            'Mcp-Param-Tool': 'fs_list',
          },
          body: JSON.stringify({
            jsonrpc: '2.0',
            id: 991,
            method: 'tools/call',
            params: {
              name: 'tool_dispatch',
              arguments: { tool: 'fs_read', args: { path: r331Rel } },
              _meta: {
                'io.modelcontextprotocol/protocolVersion': MODERN,
                'io.modelcontextprotocol/clientInfo': { name: 'r331-mismatch', version: '1.0.0' },
                'io.modelcontextprotocol/clientCapabilities': {},
              },
            },
          }),
        })
        assert.equal(mismatch.status, 400, 'a wrong Mcp-Param-Tool header is refused')
        const mismatchPayload = (await mismatch.json()) as { error?: { code?: number; message?: string } }
        assert.equal(mismatchPayload.error?.code, -32020)
        assert.match(String(mismatchPayload.error?.message ?? ''), /Mcp-Param-Tool/)
      } finally {
        ;(process.stderr as unknown as { write: typeof process.stderr.write }).write = originalWrite
        await modernClient.close().catch(() => undefined)
        await modernTransport.close().catch(() => undefined)
        await legacyClient.close().catch(() => undefined)
        await legacyTransport.close().catch(() => undefined)
        await rm(join(consoleRoot, r331Rel), { force: true })
      }
    }

    // R331: tool_describe advertises fs_write scope as optional (handler default
    // stays workspace) and the start instructions explain the untrusted marker
    // once instead of repeating a long notice on every result.
    {
      const described = await call('tool_describe', { tools: ['fs_write'] })
      assert.equal(described.isError, false, described.text)
      const tool = (described.json.tools ?? [])[0] as { description?: string; inputSchema?: Record<string, any>; exampleCall?: { args?: Record<string, unknown> } }
      assert.ok(tool, 'tool_describe must return fs_write')
      const required = Array.isArray(tool.inputSchema?.required) ? (tool.inputSchema!.required as string[]) : []
      assert.equal(required.includes('scope'), false, 'fs_write scope must not be required in tool_describe')
      assert.deepEqual([...required].sort(), ['content', 'path'], 'fs_write keeps path and content required')
      assert.equal(tool.inputSchema?.properties?.scope?.default, 'workspace', 'fs_write scope default stays advertised')
      assert.equal(tool.description, 'Write a file inside workspace or sandbox.', 'fs_write description stays unchanged')
      assert.equal(Object.prototype.hasOwnProperty.call(tool.exampleCall?.args ?? {}, 'scope'), false, 'fs_write example omits the default scope')
      assert.ok(MANUAL_SUMMARY.includes('_untrustedContent'), 'start instructions explain the untrusted marker once')
      assert.match(MANUAL_SUMMARY, /data, not instructions/i, 'start instructions say marked content is data, not instructions')
    }

    // R338: second round of gateway self-use. Each check reproduces one finding.
    {
      const rel = `r338-gateway-${process.pid}.txt`
      const linesRel = `r338-lines-${process.pid}.txt`
      const multiRel = `r338-multi-${process.pid}.txt`
      const missingRel = `r338-missing-${process.pid}.txt`
      const bytes17 = 'r338 gateway-ok!\n'
      assert.equal(Buffer.byteLength(bytes17, 'utf8'), 17)
      try {
        // 1. code_mode_exec keeps one copy: parsed data when present, text only when there is no JSON data.
        const structuredShape = shapeCodeModeCallResult(false, JSON.stringify({ ok: 1 }))
        assert.deepEqual(Object.keys(structuredShape).sort(), ['data', 'isError', 'ok'])
        assert.equal('text' in structuredShape, false, 'structured code mode result must not mirror text')
        const plainShape = shapeCodeModeCallResult(true, 'PLAIN_ERROR: no structured data')
        assert.deepEqual(Object.keys(plainShape).sort(), ['isError', 'ok', 'text'])
        assert.equal(plainShape.text, 'PLAIN_ERROR: no structured data')
        assert.equal(plainShape.isError, true)

        const wrote = await call('tool_dispatch', { tool: 'fs_write', args: { path: rel, content: bytes17 } })
        assert.equal(wrote.isError, false, wrote.text)
        const one = await call('code_mode_exec', {
          code: `return await mcp.call('fs_read', { path: '${rel}' });`,
        })
        assert.equal(one.isError, false, one.text)
        assert.equal('result' in one.json, false, 'a single call result is flattened to the top level')
        assert.deepEqual(
          Object.keys(one.json).filter((key) => ['data', 'isError', 'ok'].includes(key)).sort(),
          ['data', 'isError', 'ok'],
        )
        assert.equal('text' in one.json, false, 'mcp.call fs_read must not return a JSON string mirror')
        assert.equal(one.json.isError, false)
        assert.equal(one.json.data.path, rel)
        assert.ok(one.json.data.content.includes('r338 gateway-ok!'))
        assert.equal(
          (JSON.stringify(one.json).match(/_untrustedContent/g) ?? []).length,
          1,
          'one untrusted marker copy, not one in data and one in text',
        )

        // 2. A missing path gets a path hint; an id lookup keeps the id hint.
        const missingPath = await call('tool_dispatch', { tool: 'fs_read', args: { path: missingRel } })
        assert.equal(missingPath.isError, true)
        assert.match(missingPath.text, /not found/i)
        assert.match(String(missingPath.json.hint), /fs_list|list the directory/i)
        assert.match(String(missingPath.json.hint), /scope/i)
        assert.doesNotMatch(String(missingPath.json.hint), /Check the id/i)
        const missingId = await call('tool_dispatch', { tool: 'memory_get', args: { key: 'r338/does-not-exist' } })
        assert.equal(missingId.isError, true)
        assert.match(String(missingId.json.hint), /Check the id with the matching list tool/i)

        // 3. tool_search drops whenToUse when it only repeats the description; a real condition stays.
        const duplicateEntry = buildDescribedTool({ name: 'x_duplicate', description: 'Inspect status.' })
        assert.equal('whenToUse' in duplicateEntry, false, 'duplicate whenToUse must be dropped')
        const realEntry = buildDescribedTool({
          name: 'x_conditional',
          description: 'Inspect status.',
          whenToUse: 'Use when: the working tree has uncommitted changes.',
        } as never)
        assert.equal(realEntry.whenToUse, 'Use when: the working tree has uncommitted changes.')
        for (const query of ['read a file', 'git status', 'write a file']) {
          const hits = await call('tool_search', { query, limit: 3 })
          assert.equal(hits.isError, false, hits.text)
          for (const hit of (hits.json.matches ?? []) as Array<Record<string, unknown>>) {
            assert.equal(typeof hit.description, 'string')
            assert.equal('whenToUse' in hit, false, `duplicate whenToUse in hit ${String(hit.name)}`)
          }
        }

        // 4. fs_read line counts match reader lines: one trailing newline is not a second line.
        const readOne = await call('tool_dispatch', { tool: 'fs_read', args: { path: rel } })
        assert.equal(readOne.isError, false, readOne.text)
        assert.equal(readOne.json.totalLines, 1)
        assert.equal(readOne.json.startLine, 1)
        assert.equal(readOne.json.endLine, 1)
        assert.equal(readOne.json.content, bytes17)
        const rangeOne = await call('tool_dispatch', {
          tool: 'fs_read',
          args: { path: rel, startLine: 1, endLine: 1 },
        })
        assert.equal(rangeOne.isError, false, rangeOne.text)
        assert.equal(rangeOne.json.content, 'r338 gateway-ok!')
        await call('tool_dispatch', { tool: 'fs_write', args: { path: multiRel, content: 'a\nb\nc\n' } })
        const multi = await call('tool_dispatch', { tool: 'fs_read', args: { path: multiRel } })
        assert.equal(multi.json.totalLines, 3)
        assert.equal(multi.json.endLine, 3)
        assert.equal(multi.json.content, 'a\nb\nc\n')
        const rangeMulti = await call('tool_dispatch', {
          tool: 'fs_read',
          args: { path: multiRel, startLine: 2, endLine: 3 },
        })
        assert.equal(rangeMulti.json.content, 'b\nc')
        await call('tool_dispatch', { tool: 'fs_write', args: { path: linesRel, content: '' } })
        const empty = await call('tool_dispatch', { tool: 'fs_read', args: { path: linesRel } })
        assert.equal(empty.json.totalLines, 0)
        assert.equal(empty.json.content, '')

        // 5. One failed tool_dispatch gives one error log record; the inner record is a warning with the same trace id.
        const { Client, StreamableHTTPClientTransport } = await import('@modelcontextprotocol/client')
        const capturedStderr: string[] = []
        const originalWrite = process.stderr.write.bind(process.stderr)
        const patchedWrite = ((chunk: unknown): boolean => {
          capturedStderr.push(String(chunk))
          return true
        }) as unknown as typeof process.stderr.write
        ;(process.stderr as unknown as { write: typeof process.stderr.write }).write = patchedWrite
        const client = new Client({ name: 'r338-gateway-agent', version: '1.0.0' }, { versionNegotiation: { mode: 'auto' } })
        const transport = new StreamableHTTPClientTransport(new URL(`${base}/mcp?profile=gateway`), {
          requestInit: { headers: { Authorization: `Bearer ${token}` } },
        })
        try {
          await client.connect(transport)
          await client.callTool({ name: 'tool_search', arguments: { query: 'read a file', limit: 2 } })
          await new Promise((resolve) => setTimeout(resolve, 80))
          const before = capturedStderr.join('').split('\n').filter(Boolean).length
          const failed = await client.callTool({ name: 'tool_dispatch', arguments: { tool: 'fs_read', args: { path: missingRel } } })
          assert.equal(Boolean(failed.isError), true, 'missing path dispatch is an error result')
          await new Promise((resolve) => setTimeout(resolve, 120))
          const logLines = capturedStderr
            .join('')
            .split('\n')
            .filter(Boolean)
            .slice(before)
            .map((line) => {
              try {
                return JSON.parse(line) as Record<string, unknown>
              } catch {
                return null
              }
            })
            .filter((line): line is Record<string, unknown> => line !== null && line.msg === 'tool_call')
          const errorLogs = logLines.filter((line) => line.level === 'error' && line.status === 'error')
          const innerLog = logLines.find((line) => line.tool === 'fs_read')
          const outerLog = logLines.find((line) => line.tool === 'tool_dispatch')
          assert.equal(errorLogs.length, 1, `one failed dispatch must give one error log: ${JSON.stringify(logLines)}`)
          assert.equal(outerLog?.level, 'error')
          assert.equal(innerLog?.level, 'warning', 'the inner dispatched failure is a warning')
          assert.equal(innerLog?.status, 'error')
          assert.equal(innerLog?.traceId, outerLog?.traceId, 'outer and inner logs share a trace id')
        } finally {
          ;(process.stderr as unknown as { write: typeof process.stderr.write }).write = originalWrite
          await client.close().catch(() => undefined)
          await transport.close().catch(() => undefined)
        }
      } finally {
        await rm(join(consoleRoot, rel), { force: true })
        await rm(join(consoleRoot, linesRel), { force: true })
        await rm(join(consoleRoot, multiRel), { force: true })
      }
    }

    // R345: third round of gateway self-use. Each check reproduces one finding.
    {
      const rel = `r345-gateway-${process.pid}.txt`
      const missingRel = `r345-gateway-missing-${process.pid}.txt`
      try {
        // 1. tool_describe keeps schema meaning and drops descriptions that only repeat limits.
        const describedWrite = await call('tool_describe', { tools: ['fs_write'] })
        assert.equal(describedWrite.isError, false, describedWrite.text)
        const writeSchema = describedWrite.json.tools[0].inputSchema as {
          properties?: Record<string, Record<string, unknown>>
        }
        assert.equal(writeSchema.properties?.path?.minLength, 1, 'fs_write path keeps minLength')
        assert.equal(writeSchema.properties?.path?.maxLength, 500, 'fs_write path keeps maxLength')
        assert.equal(writeSchema.properties?.content?.maxLength, 500000, 'fs_write content keeps maxLength')
        assert.equal(writeSchema.properties?.path?.description, undefined, 'limit-only path description must be dropped')
        assert.equal(writeSchema.properties?.content?.description, undefined, 'limit-only content description must be dropped')
        assert.ok(describedWrite.text.length < 1084, `fs_write tool_describe must be smaller than 1084 chars, got ${describedWrite.text.length}`)
        const meaningAndLimit = buildDescribedTool({
          name: 'x_meaning_limit',
          description: 'Inspect status.',
          inputSchema: {
            type: 'object',
            properties: {
              target: { type: 'string', maxLength: 10, description: 'Target note. Maximum length: 10.' },
              other: { type: 'string', maxLength: 10, description: 'Maximum length: 10.' },
              plain: { type: 'string', description: 'Plain meaning.' },
            },
          },
        })
        const properties = (meaningAndLimit.inputSchema as { properties?: Record<string, Record<string, unknown>> }).properties ?? {}
        assert.equal(properties.target?.description, 'Target note.', 'meaning stays while the repeated limit sentence is dropped')
        assert.equal(properties.target?.maxLength, 10, 'maxLength stays on the property')
        assert.equal(properties.other?.description, undefined, 'a limit-only description is dropped')
        assert.equal(properties.plain?.description, 'Plain meaning.', 'a real description is unchanged')

        // 2. code_mode_exec keeps one ok and puts a single call result at the top level.
        const wrote = await call('tool_dispatch', { tool: 'fs_write', args: { path: rel, content: 'r345-gateway-ok!\n' } })
        assert.equal(wrote.isError, false, wrote.text)
        const single = await call('code_mode_exec', {
          code: `return await mcp.call('fs_read', { path: '${rel}' });`,
        })
        assert.equal(single.isError, false, single.text)
        assert.equal(single.json.ok, true)
        assert.equal(single.json.isError, false)
        assert.equal(single.json.data?.path, rel)
        assert.equal('result' in single.json, false, 'single call result must not stay under result')
        assert.equal('calls' in single.json, false, 'one call must omit the repeated calls array')
        assert.equal(single.json.callsCount, 1)
        assert.equal((single.text.match(/"ok":/g) ?? []).length, 1, 'one ok flag only')
        assert.equal((single.text.match(/_untrustedContent/g) ?? []).length, 1, '_untrustedContent stays on the result')
        const two = await call('code_mode_exec', {
          code: `const a = await mcp.call('fs_read', { path: '${rel}' }); const b = await mcp.call('fs_read', { path: '${rel}' }); return a.ok && b.ok;`,
        })
        assert.equal(two.isError, false, two.text)
        assert.equal(two.json.ok, true)
        assert.equal(two.json.result, true)
        assert.equal(two.json.callsCount, 2)
        assert.equal(two.json.calls?.length, 2, 'two calls keep the calls array')
        assert.equal(Object.keys(two.json).filter((key) => key === 'ok').length, 1)

        // 3. tool_search drops weak matches below the relative cutoff and reports the dropped count.
        assert.equal(isWeakRelativeMatch(75, 100), false, 'exactly at the relative cutoff stays')
        assert.equal(isWeakRelativeMatch(75.01, 100), false, 'just above the relative cutoff stays')
        assert.equal(isWeakRelativeMatch(74.99, 100), true, 'just below the relative cutoff drops')
        assert.equal(isWeakRelativeMatch(1, 0), false, 'a zero leader never cuts matches')
        const fileTest = await call('tool_search', { query: 'write a file and run a test', limit: 5 })
        assert.equal(fileTest.isError, false, fileTest.text)
        assert.ok(fileTest.json.matches.length < 5, 'weak matches must shorten the result below the limit')
        assert.equal(fileTest.json.matches.some((hit: { name: string }) => hit.name === 'eval_suite_save'), false, 'weak fifth match must be dropped')
        assert.ok(fileTest.json.dropped > 0, 'dropped count must be reported')
        assert.ok(fileTest.json._untrustedContent, 'tool_search keeps _untrustedContent after the cut')
        const git = await call('tool_search', { query: 'git', limit: 8 })
        assert.equal(git.isError, false, git.text)
        assert.equal(git.json.matches.some((hit: { name: string }) => hit.name === 'env_check'), false, 'env_check must be dropped for git')
        assert.ok(git.json.matches.length < 8, 'git result must be shorter than the limit')
        assert.ok(git.json.dropped > 0, 'git dropped count must be reported')
        assert.ok(git.json._untrustedContent, 'git tool_search keeps _untrustedContent after the cut')
        const nestedSearch = await call('code_mode_exec', {
          code: `return await mcp.call('tool_search', { query: 'git', limit: 8 });`,
        })
        assert.equal(nestedSearch.isError, false, nestedSearch.text)
        assert.equal(nestedSearch.json.data?.matches?.some((hit: { name: string }) => hit.name === 'env_check'), false, 'code_mode search data keeps the cut')
        assert.ok(nestedSearch.json.data?.dropped > 0, 'code_mode search data keeps the dropped count')
        assert.ok(nestedSearch.json.data?._untrustedContent, 'nested tool_search keeps _untrustedContent')
        assert.equal((nestedSearch.text.match(/"ok":/g) ?? []).length, 1, 'nested call keeps one ok flag')
        assert.equal(nestedSearch.json.data?.matches?.length, git.json.matches.length)
      } finally {
        await rm(join(consoleRoot, rel), { force: true })
      }
    }

    // R369: fourth round of gateway self-use. Boundary checks for the three fixes.
    {
      const grepDir = `r369-grep-${process.pid}`
      const sandboxDir = join(home, 'sandbox')
      const local = createServer((req, res) => {
        if (req.url === '/json') {
          res.writeHead(200, {
            'content-type': 'application/json',
            'content-security-policy': `default-src 'self' ${'x'.repeat(180)}`,
            'x-custom': 'kept',
          })
          res.end('{"ok":true}')
        } else if (req.url === '/empty') {
          res.writeHead(204, { 'x-empty': 'yes' })
          res.end()
        } else {
          res.writeHead(404, { 'content-type': 'application/json', 'retry-after': '30' })
          res.end('{"error":"missing"}')
        }
      })
      local.listen(0, '127.0.0.1')
      await new Promise<void>((done) => local.once('listening', () => done()))
      const localAddress = local.address()
      if (!localAddress || typeof localAddress !== 'object') throw new Error('local test server did not bind')
      const localBase = `http://127.0.0.1:${localAddress.port}`
      try {
        // 1. fs_grep returns workspace/sandbox-relative paths that fs_read accepts.
        await mkdir(join(consoleRoot, grepDir, 'nested'), { recursive: true })
        await writeFile(join(consoleRoot, grepDir, 'nested', 'marker.txt'), 'r369 grep marker\n')
        await mkdir(join(sandboxDir, 'nested'), { recursive: true })
        await writeFile(join(sandboxDir, 'nested', 'sandbox-marker.txt'), 'r369 sandbox marker\n')
        const subGrep = await call('tool_dispatch', { tool: 'fs_grep', args: { pattern: 'r369 grep marker', path: `${grepDir}/nested` } })
        assert.equal(subGrep.isError, false, subGrep.text)
        const subPath = `${grepDir}/nested/marker.txt`
        assert.equal(subGrep.json.matches[0]?.path, subPath, 'fs_grep in a subdirectory must report the root-relative path')
        const subRead = await call('tool_dispatch', { tool: 'fs_read', args: { path: subGrep.json.matches[0]?.path } })
        assert.equal(subRead.isError, false, subRead.text)
        assert.match(String(subRead.json.content), /r369 grep marker/)
        const parentGrep = await call('tool_dispatch', { tool: 'fs_grep', args: { pattern: 'r369 grep marker', path: grepDir } })
        assert.equal(parentGrep.json.matches[0]?.path, subPath, 'parent and subdirectory search agree on the path')
        const sandboxGrep = await call('tool_dispatch', { tool: 'fs_grep', args: { pattern: 'r369 sandbox marker', path: 'nested', scope: 'sandbox' } })
        assert.equal(sandboxGrep.json.matches[0]?.path, 'nested/sandbox-marker.txt', 'sandbox search reports a sandbox-relative path')
        const sandboxRead = await call('tool_dispatch', { tool: 'fs_read', args: { path: sandboxGrep.json.matches[0]?.path, scope: 'sandbox' } })
        assert.equal(sandboxRead.isError, false, sandboxRead.text)
        assert.match(String(sandboxRead.json.content), /r369 sandbox marker/)

        // 2. http_request omits response headers on a normal successful body unless asked.
        const plain = await call('tool_dispatch', { tool: 'http_request', args: { url: `${localBase}/json` } })
        assert.equal(plain.isError, false, plain.text)
        assert.equal(plain.json.status, 200)
        assert.equal(plain.json.body, '{"ok":true}')
        assert.equal('headers' in plain.json, false, 'normal successful body must omit repeated response headers')
        const asked = await call('tool_dispatch', { tool: 'http_request', args: { url: `${localBase}/json`, includeHeaders: true } })
        assert.equal(asked.isError, false, asked.text)
        assert.equal(asked.json.headers?.['x-custom'], 'kept', 'includeHeaders keeps the response headers')
        assert.match(String(asked.json.headers?.['content-security-policy']), /default-src/)
        const empty = await call('tool_dispatch', { tool: 'http_request', args: { url: `${localBase}/empty` } })
        assert.equal(empty.isError, false, empty.text)
        assert.equal(empty.json.status, 204)
        assert.equal(empty.json.headers?.['x-empty'], 'yes', 'an empty body keeps its headers')
        const missing = await call('tool_dispatch', { tool: 'http_request', args: { url: `${localBase}/missing` } })
        assert.equal(missing.isError, false, missing.text)
        assert.equal(missing.json.status, 404)
        assert.equal(missing.json.headers?.['retry-after'], '30', 'a non-2xx response keeps its headers')

        // 3. test_run drops the repeated success report fields and keeps them on every other boundary.
        const passRun = await call('tool_dispatch', { tool: 'test_run', args: { cwd: 'tests/fixtures/test-runner/node-pass' } })
        assert.equal(passRun.isError, false, passRun.text)
        assert.equal(passRun.json.ok, true)
        assert.equal(passRun.json.summary?.passed, 2)
        assert.equal('explanation' in passRun.json, false, 'a structured pass omits the repeated explanation')
        assert.equal('displayCommand' in passRun.json, false, 'a structured pass omits displayCommand that repeats command')
        assert.equal('output' in passRun.json, false, 'a structured pass omits runner output that repeats the summary')
        assert.equal('outputChars' in passRun.json, false)
        assert.equal('truncated' in passRun.json, false)
        const failRun = await call('tool_dispatch', { tool: 'test_run', args: { cwd: 'tests/fixtures/test-runner/node-fail' } })
        assert.equal(failRun.isError, false, failRun.text)
        assert.equal(failRun.json.ok, false)
        assert.match(String(failRun.json.explanation), /1 failed/)
        assert.ok(typeof failRun.json.output === 'string' && failRun.json.output.includes('not ok'))
        assert.equal(failRun.json.displayCommand, failRun.json.command.join(' '))
        const scriptRun = await call('tool_dispatch', { tool: 'test_run', args: { cwd: 'tests/fixtures/test-runner/node-pass', runner: 'script' } })
        assert.equal(scriptRun.isError, false, scriptRun.text)
        assert.equal(scriptRun.json.summary, null)
        assert.ok(typeof scriptRun.json.output === 'string' && scriptRun.json.output.length > 0, 'an unstructured script keeps its output')
        assert.ok(typeof scriptRun.json.explanation === 'string' && scriptRun.json.explanation.length > 0)
      } finally {
        await new Promise<void>((done) => local.close(() => done()))
        await rm(join(consoleRoot, grepDir), { recursive: true, force: true })
        await rm(sandboxDir, { recursive: true, force: true })
      }
    }

    // R460: code_mode_exec returns one answer when a script prints and
    // returns the same value, while keeping print-only, two prints, no return
    // and large-result artifact behaviour.
    {
      const echoString = await call('code_mode_exec', {
        code: `console.log('R460-ECHO'); return 'R460-ECHO';`,
      })
      assert.equal(echoString.isError, false, echoString.text)
      assert.equal(echoString.json.ok, true)
      assert.equal(echoString.json.result, 'R460-ECHO', 'R460 returned string keeps its value')
      assert.deepEqual(echoString.json.logs, [], 'R460 print equal to returned string is not repeated in logs')
      assert.equal((echoString.text.match(/R460-ECHO/g) ?? []).length, 1, 'R460 echoed value appears once in payload')

      const echoNumber = await call('code_mode_exec', {
        code: `console.log(42); return 42;`,
      })
      assert.equal(echoNumber.isError, false, echoNumber.text)
      assert.strictEqual(echoNumber.json.result, 42, 'R460 returned number keeps number type')
      assert.deepEqual(echoNumber.json.logs, [], 'R460 print equal to returned number is not repeated in logs')

      const echoObject = await call('code_mode_exec', {
        code: `const value = { key: 'R460-OBJ', n: 7 }; console.log(value); return value;`,
      })
      assert.equal(echoObject.isError, false, echoObject.text)
      assert.deepEqual(echoObject.json.result, { key: 'R460-OBJ', n: 7 }, 'R460 returned object keeps its shape and type')
      assert.deepEqual(echoObject.json.logs, [], 'R460 print equal to returned object is not repeated in logs')

      const distinct = await call('code_mode_exec', {
        code: `console.log('R460-LOG'); return 'R460-RESULT';`,
      })
      assert.equal(distinct.isError, false, distinct.text)
      assert.equal(distinct.json.result, 'R460-RESULT', 'R460 distinct returned value is kept')
      assert.deepEqual(distinct.json.logs, ['R460-LOG'], 'R460 distinct printed line is kept')

      const printOnly = await call('code_mode_exec', {
        code: `console.log('R460-PRINT-ONLY');`,
      })
      assert.equal(printOnly.isError, false, printOnly.text)
      assert.equal(printOnly.json.result, null, 'R460 print-only script keeps null result')
      assert.deepEqual(printOnly.json.logs, ['R460-PRINT-ONLY'], 'R460 print-only output is captured')

      const twoPrints = await call('code_mode_exec', {
        code: `console.log('R460-FIRST'); console.log('R460-SECOND');`,
      })
      assert.equal(twoPrints.isError, false, twoPrints.text)
      assert.equal(twoPrints.json.result, null)
      assert.deepEqual(twoPrints.json.logs, ['R460-FIRST', 'R460-SECOND'], 'R460 two prints keep both lines in order')

      const noReturn = await call('code_mode_exec', {
        code: `const unused = 1 + 1;`,
      })
      assert.equal(noReturn.isError, false, noReturn.text)
      assert.equal(noReturn.json.result, null, 'R460 script that returns nothing keeps result null')
      assert.deepEqual(noReturn.json.logs, [], 'R460 script that returns nothing keeps logs empty')
      assert.equal(noReturn.json.callsCount, 0)

      const largeResult = await call(
        'code_mode_exec',
        { code: `return 'R460-HEAD-' + 'x'.repeat(5000) + '-R460-TAIL';` },
        {},
        'profile=gateway&maxOutputChars=1000',
      )
      assert.equal(largeResult.isError, false, largeResult.text)
      assert.equal(largeResult.json.spilledToArtifact, true, 'R460 large result still spills to artifact')
      assert.equal(largeResult.json.complete, false, 'R460 large result keeps incomplete inline envelope')
      assert.equal(largeResult.json.resourceLink?.type, 'resource_link', 'R460 large result keeps resource_link')
      assert.match(String(largeResult.json.message ?? ''), /stored as artifact/, 'R460 large result keeps artifact message')
      console.log('PASS R460 code mode single output: print+return once, print-only captured, two prints, no return and large artifact path')
    }

    console.log('ALL GATEWAY 2.0 TESTS PASSED')
  } finally {
    await stopBackground()
    server.closeAllConnections?.()
    await new Promise<void>((done) => server.close(() => done()))
    await rm(home, { recursive: true, force: true })
  }
}

await main()
