/**
 * R2 tool-surface guard.
 *
 * Reads the real `tools/list` from `/mcp?profile=full` and enforces:
 * - every tool has a 120-350 char description with When to use, Returns and
 *   Side effects sections and names an alternative tool;
 * - every tool has at most 8 top-level parameters (excess fields live in
 *   `options`, while legacy flat arguments still work);
 * - every one of the 27 name-similar pairs is documented and names its sibling
 *   in both descriptions, and any deprecated alias is marked in its description;
 * - annotations are complete and every tool has a title;
 * - at least 40 tools declare an outputSchema (the original 20 + R2's 20).
 *
 * Failures list the tool names that must be fixed, not only a count.
 *
 * Run from console/:
 *   npx tsx tests/tool-surface.test.ts
 */
import assert from 'node:assert/strict'
import { mkdir, rm } from 'node:fs/promises'
import { join } from 'node:path'

import { config } from '../agent-env-mcp-server/src/config.js'
import type { Config } from '../agent-env-mcp-server/src/config.js'
import {
  DEPRECATED_ALIASES,
  DUPLICATE_PAIR_DECISIONS,
  MAX_DESCRIPTION_CHARS,
  MAX_TOP_LEVEL_PARAMS,
  MIN_DESCRIPTION_CHARS,
  SURFACE_OUTPUT_TOOLS,
} from '../agent-env-mcp-server/src/lib/tool-surface.js'
import { STRUCTURED_TOOLS } from '../agent-env-mcp-server/src/lib/output-schemas.js'

const MODERN = '2026-07-28'
const MIN_TOOL_COUNT = 364
const MIN_OUTPUT_SCHEMAS = 40
const ANNOTATION_KEYS = ['readOnlyHint', 'destructiveHint', 'idempotentHint', 'openWorldHint'] as const

interface ListedTool {
  name: string
  title?: string
  description?: string
  inputSchema?: { properties?: Record<string, unknown>; required?: string[] }
  outputSchema?: Record<string, unknown>
  annotations?: Record<string, unknown>
}

function testConfig(home: string): Config {
  return {
    ...config,
    home,
    workspaceDir: process.cwd(),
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
  const home = join('/tmp', `tool-surface-test-${Date.now()}`)
  await mkdir(home, { recursive: true })
  const { createMcpAioApp } = await import('../server.js')
  const { app, stopBackground } = await createMcpAioApp(testConfig(home), { disableScheduler: true })
  const server = app.listen(0, '127.0.0.1')
  await new Promise<void>((done) => server.once('listening', () => done()))
  const address = server.address()
  if (!address || typeof address !== 'object') throw new Error('the app did not bind a port')
  const base = `http://127.0.0.1:${address.port}`

  try {
    const claim = await fetch(`${base}/api/auth/claim`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ passcode: 'tool-surface-test-password' }),
    })
    assert.equal(claim.status, 201, 'auth claim must succeed')
    const { sessionToken } = (await claim.json()) as { sessionToken: string }
    const minted = await fetch(`${base}/api/tokens`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${sessionToken}` },
      body: JSON.stringify({ label: 'tool-surface-test', role: 'admin', scopes: ['mcp:call', 'memory:read', 'memory:write'] }),
    })
    const mintedBody = (await minted.json()) as { token?: string; error?: string }
    assert.ok(mintedBody.token, `token mint failed: ${mintedBody.error ?? minted.status}`)
    const token = mintedBody.token

    const rpc = async (
      method: string,
      params: Record<string, unknown> = {},
      toolName?: string,
    ): Promise<{ status: number; payload: Record<string, unknown> }> => {
      const response = await fetch(`${base}/mcp?profile=full`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json, text/event-stream',
          Authorization: `Bearer ${token}`,
          'MCP-Protocol-Version': MODERN,
          'Mcp-Method': method,
          ...(toolName ? { 'Mcp-Name': toolName } : {}),
        },
        body: JSON.stringify({
          jsonrpc: '2.0',
          id: 1,
          method,
          params: {
            ...params,
            _meta: {
              'io.modelcontextprotocol/protocolVersion': MODERN,
              'io.modelcontextprotocol/clientInfo': { name: 'tool-surface-test', version: '1.0.0' },
              'io.modelcontextprotocol/clientCapabilities': {},
            },
          },
        }),
      })
      const text = await response.text()
      return { status: response.status, payload: payloadOf(response.headers.get('content-type') ?? '', text) }
    }

    // 1. Read the whole full-profile tool list.
    const tools: ListedTool[] = []
    let cursor: string | undefined
    do {
      const listed = await rpc('tools/list', cursor ? { cursor } : {})
      assert.equal(listed.status, 200, 'tools/list must answer HTTP 200')
      const result = (listed.payload.result ?? {}) as { tools?: ListedTool[]; nextCursor?: string }
      tools.push(...(result.tools ?? []))
      cursor = result.nextCursor
    } while (cursor)
    assert.ok(tools.length >= MIN_TOOL_COUNT, `full profile must list at least ${MIN_TOOL_COUNT} tools, got ${tools.length}`)
    const byName = new Map(tools.map((tool) => [tool.name, tool]))

    // 2. Description pattern and length.
    const badDescription: string[] = []
    const badSections: string[] = []
    for (const tool of tools) {
      const description = tool.description ?? ''
      if (description.length < MIN_DESCRIPTION_CHARS || description.length > MAX_DESCRIPTION_CHARS) {
        badDescription.push(`${tool.name} (${description.length})`)
      }
      const hasWhen = /When to use: .+\./.test(description)
      const hasReturns = /Returns: .+\./.test(description)
      const hasSideEffects = /Side effects: .+\./.test(description)
      const namesAlternative = /(?:not other tasks|not this tool|use [a-z0-9_]+)/.test(description)
      if (!hasWhen || !hasReturns || !hasSideEffects || !namesAlternative) {
        badSections.push(tool.name)
      }
    }
    assert.deepEqual(
      badDescription,
      [],
      `description length must be ${MIN_DESCRIPTION_CHARS}-${MAX_DESCRIPTION_CHARS} chars for every tool; fix: ${badDescription.join(', ')}`,
    )
    assert.deepEqual(
      badSections,
      [],
      `description must have When to use / Returns / Side effects and name an alternative tool; fix: ${badSections.join(', ')}`,
    )

    // 3. Top-level parameter limit.
    const overLimit: string[] = []
    for (const tool of tools) {
      const count = Object.keys(tool.inputSchema?.properties ?? {}).length
      if (count > MAX_TOP_LEVEL_PARAMS) overLimit.push(`${tool.name} (${count})`)
    }
    assert.deepEqual(
      overLimit,
      [],
      `tools above ${MAX_TOP_LEVEL_PARAMS} top-level parameters; fold the excess into options: ${overLimit.join(', ')}`,
    )

    // 4. Duplicate pairs must be resolved with an explicit decision and each
    // description must name its sibling so the agent can tell them apart.
    assert.equal(DUPLICATE_PAIR_DECISIONS.length, 27, 'all 27 R0 duplicate pairs must have a decision')
    const unresolvedPairs: string[] = []
    for (const pair of DUPLICATE_PAIR_DECISIONS) {
      const a = byName.get(pair.a)
      const b = byName.get(pair.b)
      if (!a || !b || !pair.difference.trim() || !a.description?.includes(pair.b) || !b.description?.includes(pair.a)) {
        unresolvedPairs.push(`${pair.a} vs ${pair.b}`)
      }
    }
    assert.deepEqual(
      unresolvedPairs,
      [],
      `duplicate pairs need a documented difference and sibling names in both descriptions: ${unresolvedPairs.join(', ')}`,
    )

    // 5. Compatibility aliases, if any, must announce themselves as deprecated.
    const badAliases: string[] = []
    for (const [alias, info] of Object.entries(DEPRECATED_ALIASES)) {
      const tool = byName.get(alias)
      const canonical = byName.get(info.canonical)
      if (
        !tool ||
        !canonical ||
        !/deprecated alias/i.test(tool.description ?? '') ||
        !(tool.description ?? '').includes(info.canonical)
      ) {
        badAliases.push(alias)
      }
    }
    assert.deepEqual(badAliases, [], `deprecated aliases must say "deprecated alias" and name the canonical tool: ${badAliases.join(', ')}`)

    // 6. Annotations and titles.
    const missingAnnotations: string[] = []
    const missingTitles: string[] = []
    for (const tool of tools) {
      const annotations = tool.annotations ?? {}
      if (ANNOTATION_KEYS.some((key) => typeof annotations[key] !== 'boolean')) missingAnnotations.push(tool.name)
      if (typeof tool.title !== 'string' || tool.title.trim().length === 0) missingTitles.push(tool.name)
    }
    assert.deepEqual(
      missingAnnotations,
      [],
      `tools must carry all four boolean annotations; fix: ${missingAnnotations.join(', ')}`,
    )
    assert.deepEqual(missingTitles, [], `tools without a title; fix: ${missingTitles.join(', ')}`)

    // 7. At least 40 output schemas: the original 20 plus the R2 top-20 tools.
    const withOutputSchema = tools.filter((tool) => tool.outputSchema).map((tool) => tool.name)
    assert.ok(
      withOutputSchema.length >= MIN_OUTPUT_SCHEMAS,
      `expected at least ${MIN_OUTPUT_SCHEMAS} tools with outputSchema, got ${withOutputSchema.length}`,
    )
    const requiredOutputTools = [...STRUCTURED_TOOLS, ...SURFACE_OUTPUT_TOOLS]
    const missingOutput = requiredOutputTools.filter((name) => !withOutputSchema.includes(name))
    assert.deepEqual(missingOutput, [], `tools missing the required outputSchema: ${missingOutput.join(', ')}`)

    // 8. Folded parameters keep both forms: new `options` and legacy flat args.
    const nested = await rpc(
      'tools/call',
      {
        name: 'outcome_record',
        arguments: {
          outcome: 'success',
          options: { source: 'manual', kind: 'r2-surface-nested', note: 'nested options call' },
        },
      },
      'outcome_record',
    )
    assert.equal(nested.status, 200, 'nested options call must answer HTTP 200')
    const nestedResult = ((nested.payload.result ?? {}) as { isError?: boolean; structuredContent?: Record<string, unknown> })
    assert.equal(Boolean(nestedResult.isError), false, `nested options call failed: ${JSON.stringify(nested.payload).slice(0, 300)}`)
    const nestedRecord = nestedResult.structuredContent?.record as { kind?: string; source?: string } | undefined
    assert.equal(nestedRecord?.kind, 'r2-surface-nested', 'options fields must reach the handler')
    assert.equal(nestedRecord?.source, 'manual', 'options fields must keep their defaults when lifted')

    const flat = await rpc(
      'tools/call',
      { name: 'outcome_record', arguments: { outcome: 'success', source: 'manual', kind: 'r2-surface-flat' } },
      'outcome_record',
    )
    assert.equal(flat.status, 200, 'legacy flat call must answer HTTP 200')
    const flatResult = ((flat.payload.result ?? {}) as { isError?: boolean; structuredContent?: Record<string, unknown> })
    assert.equal(Boolean(flatResult.isError), false, `legacy flat call failed: ${JSON.stringify(flat.payload).slice(0, 300)}`)
    const flatRecord = flatResult.structuredContent?.record as { kind?: string } | undefined
    assert.equal(flatRecord?.kind, 'r2-surface-flat', 'legacy flat fields must still work')

    console.log(
      `PASS tool surface: tools=${tools.length} descriptions=${MIN_DESCRIPTION_CHARS}-${MAX_DESCRIPTION_CHARS} chars maxParams=${MAX_TOP_LEVEL_PARAMS} outputSchemas=${withOutputSchema.length} duplicatePairs=${DUPLICATE_PAIR_DECISIONS.length}`,
    )
  } finally {
    await stopBackground()
    server.closeAllConnections?.()
    await new Promise<void>((done) => server.close(() => done()))
    await rm(home, { recursive: true, force: true })
  }
}

await main()
