/**
 * R283: post-R276 regression smoke for workspace, sandbox and document path handling.
 *
 * Exercises normal paths end to end on a clean temporary workspace, plus the
 * client-root symlink decision and plain `..` refusals. It is an internal
 * script (not an MCP tool and not a test suite; suite count stays 88).
 *
 * Run from console/:
 *   npx tsx scripts/r283-post-r276-smoke.mts
 */
import assert from 'node:assert/strict'
import { mkdir, readFile, rm, symlink, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'

import { config } from '../agent-env-mcp-server/src/config.js'
import type { Config } from '../agent-env-mcp-server/src/config.js'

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
    skillGateFile: join(home, 'skills', '.gate', 'skill-gate.jsonl'),
    skillMinSuccessfulRuns: 5,
    skillMinSuccessRatePct: 90,
    skillMinConfidenceUpperPct: 80,
    skillMaxCostRatioPct: 100,
    skillCandidateMaxAgeHours: 168,
    skillMaxConsecutiveFailures: 3,
    skillDemoteAfterBadRuns: 2,
    skillBaselineCostTokens: 1200,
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
    ssrfAllowLocal: true,
    tokenBudgetPerCall: 25_000,
    tokenBudgetPerSession: 2_000_000,
    tokenBudgetWarningPct: 80,
    tokenBudgetHardStopPct: 100,
  }
}

async function callClient(
  client: { callTool: (input: { name: string; arguments: Record<string, unknown> }) => Promise<unknown> },
  name: string,
  args: Record<string, unknown>,
): Promise<{ isError: boolean; text: string; json: Record<string, any> }> {
  const raw = (await client.callTool({ name, arguments: args })) as {
    isError?: boolean
    content?: Array<{ type?: string; text?: string }>
    structuredContent?: Record<string, unknown>
  }
  const text = (raw.content ?? [])
    .filter((c) => c.type === 'text')
    .map((c) => c.text ?? '')
    .join('\n')
  let json: Record<string, any> = raw.structuredContent ?? {}
  if (!json || Object.keys(json).length === 0) {
    try {
      json = JSON.parse(text) as Record<string, any>
    } catch {
      json = {}
    }
  }
  return { isError: Boolean(raw.isError), text, json }
}

async function callOk(
  client: { callTool: (input: { name: string; arguments: Record<string, unknown> }) => Promise<unknown> },
  name: string,
  args: Record<string, unknown>,
): Promise<{ isError: boolean; text: string; json: Record<string, any> }> {
  const reply = await callClient(client, name, args)
  assert.equal(reply.isError, false, `${name} must succeed: ${reply.text}`)
  return reply
}

async function waitFor(check: () => boolean, timeoutMs = 4000): Promise<void> {
  const started = Date.now()
  while (Date.now() - started < timeoutMs) {
    if (check()) return
    await new Promise((resolve) => setTimeout(resolve, 25))
  }
  throw new Error('Timed out waiting for client roots')
}

async function main(): Promise<void> {
  const root = join('/tmp', `r283-smoke-${Date.now()}-${Math.random().toString(16).slice(2)}`)
  const home = join(root, 'home')
  const workspace = join(root, 'workspace')
  const outside = join(root, 'outside')
  const allowedRoot = join(root, 'allowed-root')
  const clientRootLink = join(root, 'client-root-link')
  const sandboxDir = join(home, 'sandbox')
  await mkdir(workspace, { recursive: true })
  await mkdir(outside, { recursive: true })
  await mkdir(allowedRoot, { recursive: true })
  await mkdir(sandboxDir, { recursive: true })
  const OUTSIDE_SECRET = 'R283_OUTSIDE_SECRET_91bc'
  await writeFile(join(outside, 'secret.txt'), `${OUTSIDE_SECRET}\nnever leak this`)
  await writeFile(join(allowedRoot, 'root-note.txt'), 'client root symlink content')
  await symlink(allowedRoot, clientRootLink)

  const { createUnifiedStores, buildMcpServerInstance } = await import('../agent-env-mcp-server/src/runtime.js')
  const { Client } = await import('@modelcontextprotocol/client')
  const { InMemoryTransport } = await import('@modelcontextprotocol/server')
  const cfg = testConfig(home, workspace)
  const stores = await createUnifiedStores(cfg)
  const { server } = buildMcpServerInstance(stores, {
    sessionId: 'r283-smoke',
    agent: 'r283-smoke',
    profile: 'full',
    enforcePolicyGates: false,
  })
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair()
  await server.connect(serverTransport)
  const client = new Client({ name: 'r283-smoke-client', version: '1.0.0' })
  await client.connect(clientTransport)

  // Separate session for the client-root symlink case.
  const rootsHome = join(root, 'roots-home')
  await mkdir(rootsHome, { recursive: true })
  const rootsCfg = testConfig(rootsHome, join(rootsHome, 'workspace'))
  await mkdir(rootsCfg.workspaceDir, { recursive: true })
  const rootsStores = await createUnifiedStores(rootsCfg)
  const { server: rootsServer } = buildMcpServerInstance(rootsStores, {
    sessionId: 'r283-smoke-roots',
    agent: 'r283-smoke',
    profile: 'full',
    enforcePolicyGates: false,
  })
  const [rootsClientTransport, rootsServerTransport] = InMemoryTransport.createLinkedPair()
  await rootsServer.connect(rootsServerTransport)
  let rootsCalls = 0
  const rootsClient = new Client(
    { name: 'r283-smoke-roots-client', version: '1.0.0' },
    { capabilities: { roots: { listChanged: true } } },
  )
  rootsClient.setRequestHandler('roots/list', async () => {
    rootsCalls += 1
    return { roots: [{ uri: pathToFileURL(clientRootLink).href }] }
  })
  await rootsClient.connect(rootsClientTransport)

  try {
    // 1. Workspace file lifecycle: create (fs_write), read, edit, list, grep, delete.
    await callOk(client, 'fs_write', { path: 'life.txt', content: 'alpha line\nbeta line\n' })
    const read1 = await callOk(client, 'fs_read', { path: 'life.txt' })
    assert.equal(read1.json.content, 'alpha line\nbeta line\n')
    const edit = await callOk(client, 'fs_edit', { path: 'life.txt', oldText: 'beta', newText: 'gamma' })
    assert.equal(edit.json.replacements, 1)
    const read2 = await callOk(client, 'fs_read', { path: 'life.txt' })
    assert.equal(read2.json.content, 'alpha line\ngamma line\n')
    const listRoot = await callOk(client, 'fs_list', { path: '.' })
    assert.ok(
      (listRoot.json.entries as Array<{ path: string }>).some((entry) => entry.path === 'life.txt'),
      'fs_list must show the created file',
    )
    const grep = await callOk(client, 'fs_grep', { pattern: 'gamma', path: '.' })
    assert.equal(grep.json.count, 1, `fs_grep must find the edited line: ${grep.text}`)
    assert.equal(grep.json.matches[0].path, 'life.txt')
    await callOk(client, 'fs_delete', { path: 'life.txt' })
    const gone = await callClient(client, 'fs_read', { path: 'life.txt' })
    assert.equal(gone.isError, true, 'deleted file must be gone')

    // 2. Nested directories.
    await callOk(client, 'fs_write', { path: 'nested/deep/note.txt', content: 'nested content\nneedle-in-nested\n' })
    assert.equal((await callOk(client, 'fs_read', { path: 'nested/deep/note.txt' })).json.content, 'nested content\nneedle-in-nested\n')
    const nestedList = await callOk(client, 'fs_list', { path: 'nested', depth: 4 })
    const nestedPaths = (nestedList.json.entries as Array<{ path: string }>).map((entry) => entry.path)
    assert.ok(nestedPaths.includes('deep'), `fs_list nested must show deep: ${nestedPaths.join(',')}`)
    assert.ok(nestedPaths.includes('deep/note.txt'), `fs_list nested must show the file: ${nestedPaths.join(',')}`)
    await callOk(client, 'fs_edit', { path: 'nested/deep/note.txt', oldText: 'nested content', newText: 'edited nested' })
    assert.equal((await callOk(client, 'fs_read', { path: 'nested/deep/note.txt' })).json.content, 'edited nested\nneedle-in-nested\n')
    const nestedGrep = await callOk(client, 'fs_grep', { pattern: 'needle-in-nested', path: 'nested' })
    assert.equal(nestedGrep.json.count, 1, nestedGrep.text)
    await callOk(client, 'fs_delete', { path: 'nested', recursive: true })
    assert.equal((await callClient(client, 'fs_read', { path: 'nested/deep/note.txt' })).isError, true)

    // 3. Plain `..` escapes are refused with no outside content.
    const escapeRead = await callClient(client, 'fs_read', { path: '../outside/secret.txt' })
    assert.equal(escapeRead.isError, true, '.. read escape must be refused')
    assert.equal(escapeRead.text.includes(OUTSIDE_SECRET), false, '.. read refusal must not leak content')
    const escapeWrite = await callClient(client, 'fs_write', { path: '../outside/pwn.txt', content: 'pwn' })
    assert.equal(escapeWrite.isError, true, '.. write escape must be refused')
    await assert.rejects(() => readFile(join(outside, 'pwn.txt'), 'utf8'), 'escape write must not create a file outside')
    const escapeSandbox = await callClient(client, 'fs_read', { path: '../outside/secret.txt', scope: 'sandbox' })
    assert.equal(escapeSandbox.isError, true, 'sandbox .. escape must be refused')
    assert.equal(escapeSandbox.text.includes(OUTSIDE_SECRET), false)

    // 4. Relative path from a sandbox cwd.
    await callOk(client, 'fs_write', { path: 'work/sub/cwd-note.txt', content: 'sandbox-cwd-marker 42\n', scope: 'sandbox' })
    const sandboxRead = await callOk(client, 'fs_read', { path: 'work/sub/cwd-note.txt', scope: 'sandbox' })
    assert.equal(sandboxRead.json.content, 'sandbox-cwd-marker 42\n')
    const exec = await callOk(client, 'sandbox_exec', {
      command: 'cat cwd-note.txt',
      cwd: 'work/sub',
      scope: 'sandbox',
    })
    assert.match(exec.text, /sandbox-cwd-marker 42/, `sandbox_exec cwd must read the relative file: ${exec.text}`)

    // 5. Document read and write (write by fs_write, convert by doc_to_markdown).
    await callOk(client, 'fs_write', {
      path: 'docs/page.html',
      content: '<html><body><h1>R283 Title</h1><p>Document body text.</p></body></html>',
    })
    const doc = await callOk(client, 'doc_to_markdown', { path: 'docs/page.html' })
    assert.match(doc.json.markdown, /R283 Title/)
    assert.match(doc.json.markdown, /Document body text\./)

    // 6. Goal file read and write: write the target with fs_write, then verify the goal.
    await callOk(client, 'fs_write', { path: 'nested/goal.txt', content: 'goal target R283-OK\n' })
    const goal = await stores.goals.create({
      title: 'R283 smoke goal',
      objective: 'A normal workspace file passes a file_exists criterion.',
      criteria: [{ title: 'goal file', kind: 'file_exists', target: 'nested/goal.txt', expectedText: 'R283-OK' }],
    })
    const verification = await stores.goals.verify(goal.id, {
      config: cfg,
      memory: stores.memory,
      skills: stores.skills,
      tasks: stores.tasks,
      evals: stores.evals,
    })
    const criterion = verification.goal.criteria[0]!
    assert.equal(criterion.status, 'passed', `goal criterion must pass: ${criterion.evidence ?? ''}`)
    assert.equal(verification.passedCount, 1)
    assert.match(String(criterion.evidence ?? ''), /exists .*contains the required pattern/i)

    // 7. RAG path reads a normal workspace file (offline).
    await callOk(client, 'fs_write', { path: 'rag/rag-note.txt', content: 'R283-RAG-MARKER unique sentence for indexing.\n' })
    const indexed = await stores.rag.indexWorkspace({ path: 'rag/rag-note.txt', collection: 'workspace' })
    assert.equal(indexed.indexedFiles, 1, JSON.stringify(indexed))
    assert.equal(indexed.totalChunksAdded, 1)
    const search = await stores.rag.search({ query: 'R283-RAG-MARKER', collection: 'workspace' })
    assert.ok(search.hits.length >= 1, 'RAG search must find the indexed file')
    assert.match(search.hits[0]!.excerpt, /R283-RAG-MARKER/)

    // 8. SandboxStore round trip.
    await stores.sandboxes.init()
    const sbx = await stores.sandboxes.create({ name: 'r283 smoke' })
    await stores.sandboxes.writeFileInSandbox(sbx.id, 'round/trip.txt', 'sandbox-store-content')
    const sbxRead = await stores.sandboxes.readFileInSandbox(sbx.id, 'round/trip.txt')
    assert.equal(sbxRead.content, 'sandbox-store-content')
    const listed = await stores.sandboxes.listFiles(sbx.id)
    assert.ok(listed.some((entry) => entry.path === 'round/trip.txt'), JSON.stringify(listed))

    // 9. Client root that is itself a symlink to an allowed directory is allowed.
    await waitFor(() => rootsCalls >= 1)
    await new Promise((resolve) => setTimeout(resolve, 100))
    const rootLinkRead = await callOk(rootsClient, 'fs_read', { path: join(clientRootLink, 'root-note.txt') })
    assert.equal(rootLinkRead.json.content, 'client root symlink content')
    const rootLinkList = await callOk(rootsClient, 'fs_list', { path: clientRootLink })
    assert.ok(
      (rootLinkList.json.entries as Array<{ path: string }>).some((entry) => entry.path === 'root-note.txt'),
      `client root symlink list must show the file: ${rootLinkList.text}`,
    )

    console.log(
      'PASS R283 smoke: workspace lifecycle, nested dirs, .. refusals, sandbox cwd, document, goal, RAG, SandboxStore, symlink client root',
    )
  } finally {
    await client.close().catch(() => undefined)
    await server.close().catch(() => undefined)
    await rootsClient.close().catch(() => undefined)
    await rootsServer.close().catch(() => undefined)
    await rm(root, { recursive: true, force: true }).catch(() => undefined)
  }
}

await main()
