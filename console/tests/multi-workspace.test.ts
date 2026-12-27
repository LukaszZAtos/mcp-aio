import assert from 'node:assert/strict'
import { mkdtemp, readFile, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { delimiter, join, resolve } from 'node:path'

import { config as baseConfig } from '../agent-env-mcp-server/src/config.js'
import { findUnknownArgument } from '../agent-env-mcp-server/src/lib/strict-arguments.js'
import { parseExtraWorkspaceRoots, resolveWorkspaceRoots, resolveWorkspaceTarget } from '../agent-env-mcp-server/src/lib/workspace-roots.js'
import { buildMcpServerInstance, createUnifiedStores } from '../agent-env-mcp-server/src/runtime.js'

async function callTool(
  server: unknown,
  name: string,
  args: Record<string, unknown>,
) {
  const registered = (server as {
    _registeredTools: Record<string, { handler: (a: Record<string, unknown>, extra: unknown) => Promise<{ isError?: boolean; content: Array<{ text: string }> }> }>
  })._registeredTools
  const entry = registered?.[name]
  assert.ok(entry, `tool ${name} should be registered`)
  const res = await entry.handler(args, {})
  const text = res.content.map((c) => c.text).join('\n')
  return { isError: Boolean(res.isError), text }
}

async function main() {
  const root = await mkdtemp(join(tmpdir(), 'mcp-aio-multi-ws-'))
  const wsA = join(root, 'wsA')
  const wsB = join(root, 'wsB')
  const outside = join(root, 'outside')
  const home = join(root, 'home')

  try {
    const { mkdir } = await import('node:fs/promises')
    await Promise.all([mkdir(wsA, { recursive: true }), mkdir(wsB, { recursive: true }), mkdir(outside, { recursive: true }), mkdir(home, { recursive: true })])

    await writeFile(join(wsA, 'alpha.txt'), 'hello from wsA\n', 'utf8')
    await writeFile(join(wsB, 'beta.md'), '# Beta Doc\nmulti-workspace-sentinel-987\n', 'utf8')
    await writeFile(join(wsB, 'service.ts'), 'export function betaMultiRootFn() { return 42 }\n', 'utf8')
    await writeFile(join(outside, 'secret.txt'), 'do not read\n', 'utf8')

    // 1. parseExtraWorkspaceRoots
    const parsed = parseExtraWorkspaceRoots(`${wsB}, ${wsB} ${delimiter} ${outside}`)
    assert.deepEqual(parsed, [wsB, outside])

    const cfg = {
      ...baseConfig,
      home,
      workspaceDir: wsA,
      extraWorkspaceRoots: [wsB],
      sandboxDir: join(home, 'sandbox'),
      memoryDir: join(home, 'memory'),
      skillsDir: join(home, 'skills'),
      tracesDir: join(home, 'traces'),
      handoversDir: join(home, 'handovers'),
      snapshotsDir: join(home, 'snapshots'),
      appsDir: join(home, 'apps'),
      browserDir: join(home, 'browser'),
      sourcesCacheDir: join(home, 'sources-cache'),
      databasesDir: join(home, 'databases'),
      artifactsDir: join(home, 'artifacts'),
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
      pagesDeploymentsFile: join(home, 'pages.json'),
      mcpBridgeFile: join(home, 'bridge.json'),
      automationsFile: join(home, 'automations.json'),
      inferenceProvidersFile: join(home, 'inference.json'),
      ragIndexFile: join(home, 'rag-index.json'),
      testRunsDir: join(home, 'test-runs'),
      outcomesFile: join(home, 'outcomes', 'outcomes.jsonl'),
      promptHistoryFile: join(home, 'prompt-history.jsonl'),
      contextOptimizerFile: join(home, 'context-optimizer.json'),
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
      paidToolsFile: join(home, 'paid-tools.json'),
      paidConsentsFile: join(home, 'paid', 'consents.jsonl'),
      paidReceiptsFile: join(home, 'paid', 'receipts.jsonl'),
      untrustedKeyFile: join(home, 'untrusted.key'),
      workflowsFile: join(home, 'workflows.json'),
      promptsFile: join(home, 'prompts.json'),
      orchestratorFile: join(home, 'orchestrator.json'),
      collaborationsFile: join(home, 'collaborations.json'),
      interactionLogsFile: join(home, 'interaction-logs.json'),
      dojoSchedulesFile: join(home, 'dojo-schedules.json'),
      goalsFile: join(home, 'goals.json'),
      guardConfigFile: join(home, 'context-guard.json'),
      deployHistoryFile: join(home, 'deployments.jsonl'),
      skillGateFile: join(home, 'skills', '.gate', 'skill-gate.jsonl'),
      usageLearningFile: join(home, 'usage-learning.json'),
    }

    // 2. Helper functions
    assert.deepEqual(resolveWorkspaceRoots(cfg, 'sandbox'), [cfg.sandboxDir])
    assert.deepEqual(resolveWorkspaceRoots(cfg, 'workspace'), [wsA, wsB])
    const resolvedB = await resolveWorkspaceTarget(cfg, 'workspace', join(wsB, 'beta.md'))
    assert.equal(resolvedB.root, wsB)
    await assert.rejects(() => resolveWorkspaceTarget(cfg, 'workspace', join(outside, 'secret.txt')))
    await assert.rejects(() => resolveWorkspaceTarget(cfg, 'workspace', '../outside/secret.txt'))

    // 3. Real MCP tool invocations
    const nested = join(wsA, 'container', 'nested')
    await mkdir(nested, { recursive: true })
    await writeFile(join(nested, 'keep.txt'), 'protected')
    cfg.extraWorkspaceRoots.push(nested)
    const stores = await createUnifiedStores(cfg)
    const { server } = buildMcpServerInstance(stores, {
      sessionId: 'multi-ws-test-session',
      agent: 'test',
      enforcePolicyGates: false,
    })

    const overview = await callTool(server, 'env_overview', {})
    assert.equal(overview.isError, false, overview.text)
    const overviewJson = JSON.parse(overview.text)
    assert.deepEqual(overviewJson.roots.extraWorkspaceRoots, [wsB, nested])

    const fsReadB = await callTool(server, 'fs_read', { path: join(wsB, 'beta.md') })
    assert.equal(fsReadB.isError, false, fsReadB.text)
    assert.match(fsReadB.text, /multi-workspace-sentinel-987/)

    const fsReadOutside = await callTool(server, 'fs_read', { path: join(outside, 'secret.txt') })
    assert.equal(fsReadOutside.isError, true)

    const fsReadTraversal = await callTool(server, 'fs_read', { path: '../outside/secret.txt' })
    assert.equal(fsReadTraversal.isError, true)

    const docB = await callTool(server, 'doc_to_markdown', { path: join(wsB, 'beta.md') })
    assert.equal(docB.isError, false, docB.text)
    assert.match(docB.text, /multi-workspace-sentinel-987/)

    const symB = await callTool(server, 'symbol_search', { query: 'betaMultiRootFn', path: wsB })
    assert.equal(symB.isError, false, symB.text)
    assert.match(symB.text, /betaMultiRootFn/)

    // A hit from B must never turn into an edit in A, even with identical contents.
    const shared = 'export function sharedName() { return 1 }'
    for (const dir of [wsA, wsB]) await writeFile(join(dir, 'shared.ts'), shared)
    const grep = await callTool(server, 'fs_grep', { scope: 'workspace', path: wsB, pattern: 'sharedName', limit: 10 })
    assert.equal(grep.isError, false, grep.text)
    const hit = JSON.parse(grep.text).matches[0].path
    assert.equal(resolve(hit), join(wsB, 'shared.ts'))
    for (const path of [wsB, join(wsB, 'shared.ts')]) {
      const symbols = await callTool(server, 'symbol_search', { scope: 'workspace', path, query: 'sharedName', limit: 10, language: 'auto' })
      assert.equal(symbols.isError, false, symbols.text)
      assert.equal(resolve(JSON.parse(symbols.text).matches[0].file), join(wsB, 'shared.ts'))
    }
    const edit = await callTool(server, 'fs_edit', { scope: 'workspace', path: hit, oldText: 'return 1', newText: 'return 2' })
    assert.equal(edit.isError, false, edit.text)
    assert.equal(await readFile(join(wsA, 'shared.ts'), 'utf8'), shared)
    assert.equal(await readFile(join(wsB, 'shared.ts'), 'utf8'), shared.replace('return 1', 'return 2'))
    // Replacement text is literal: `$&`, `$$`, `$1` and `$`` must not expand.
    const specialPath = join(wsB, 'special.ts')
    await writeFile(specialPath, 'alpha\n', 'utf8')
    const literalReplacement = "beta $& $$ $1 $` $'"
    const specialEdit = await callTool(server, 'fs_edit', {
      scope: 'workspace', path: specialPath, oldText: 'alpha', newText: literalReplacement,
    })
    assert.equal(specialEdit.isError, false, specialEdit.text)
    assert.equal(await readFile(specialPath, 'utf8'), `${literalReplacement}\n`)
    const primary = await callTool(server, 'fs_grep', { scope: 'workspace', path: '.', pattern: 'sharedName', limit: 10 })
    assert.equal(JSON.parse(primary.text).matches[0].path, 'shared.ts')
    const extraArg = await callTool(server, 'fs_read', { scope: 'workspace', path: 'shared.ts', unexpectedField: true })
    assert.equal(extraArg.isError, true, 'undeclared arguments must be rejected')
    assert.match(extraArg.text, /unexpectedField/)
    const unionSchema = {
      anyOf: [
        { type: 'object', properties: { a: { type: 'string' } }, additionalProperties: false },
        { type: 'object', properties: { b: { type: 'number' } }, additionalProperties: false },
      ],
    }
    assert.equal(findUnknownArgument({ a: 'ok' }, unionSchema), null)
    assert.equal(findUnknownArgument({ b: 2 }, unionSchema), null)
    assert.equal(findUnknownArgument({ a: 'ok', extra: true }, unionSchema), 'extra')
    const nestedSchema = {
      type: 'object',
      properties: {
        items: { type: 'array', prefixItems: [{ type: 'object', properties: { id: { type: 'string' } }, additionalProperties: false }] },
      },
      additionalProperties: false,
    }
    assert.equal(findUnknownArgument({ items: [{ id: 'x', bad: true }] }, nestedSchema), 'items.0.bad')
    const unsafeRegex = await callTool(server, 'fs_grep', { scope: 'workspace', pattern: '^(a+)+$', regex: true })
    assert.equal(unsafeRegex.isError, true)
    assert.match(unsafeRegex.text, /ReDoS/)
    for (const unsafePattern of ['a*a*a*a*a*a*b', '.*.*.*.*.*X', 'a{1,1000}a{1,1000}a{1,1000}b', '\\w*[a-z]*\\w*[a-z]*b', '\\d*[0-9]*\\d*b', '(a)*(?:a)*b', 'a?a?a?a?a?a?a?a?a?a?a?a?a?a?a?a?a?a?a?a?a?a?a?a?a?a?a?a?a?b', '(a?){20}b']) {
      const repeated = await callTool(server, 'fs_grep', { scope: 'workspace', pattern: unsafePattern, regex: true })
      assert.equal(repeated.isError, true, `fs_grep must refuse ${unsafePattern}`)
      assert.match(repeated.text, /ReDoS/)
    }
    for (const safePattern of ['\\s*\\w+', 'mcp-[0-9]+', 'foo.*bar.*baz']) {
      const allowed = await callTool(server, 'fs_grep', { scope: 'workspace', pattern: safePattern, regex: true })
      assert.equal(allowed.isError, false, `fs_grep must allow ${safePattern}: ${allowed.text}`)
    }

    // A rejected relative path must not be retried in another project.
    if (process.platform !== 'win32') {
      await symlink(outside, join(wsA, 'blocked'))
      await mkdir(join(wsB, 'blocked'))
      const denied = await callTool(server, 'fs_write', { path: 'blocked/file', content: 'unexpected' })
      assert.equal(denied.isError, true)
      await assert.rejects(readFile(join(wsB, 'blocked/file')), { code: 'ENOENT' })
    }

    for (const path of [nested, 'container', wsA, wsB]) {
      const removal = await callTool(server, 'fs_delete', { scope: 'workspace', path, recursive: true })
      assert.equal(removal.isError, true, path)
      assert.equal(await readFile(join(nested, 'keep.txt'), 'utf8'), 'protected')
    }
    await writeFile(join(wsB, 'ordinary.txt'), 'remove')
    const removal = await callTool(server, 'fs_delete', { scope: 'workspace', path: join(wsB, 'ordinary.txt'), recursive: false })
    assert.equal(removal.isError, false, removal.text)
    await assert.rejects(readFile(join(wsB, 'ordinary.txt')), { code: 'ENOENT' })

    const ragB = await callTool(server, 'rag_index_workspace', { path: wsB, collection: 'wsb' })
    assert.equal(ragB.isError, false, ragB.text)
    const ragSearch = await callTool(server, 'rag_search', { query: 'multi-workspace-sentinel-987', collection: 'wsb' })
    assert.equal(ragSearch.isError, false, ragSearch.text)
    assert.match(ragSearch.text, /multi-workspace-sentinel-987/)

    // Team-memory role scoping applies to live MCP memory reads too.
    await stores.memory.set('public/role-read', 'public role sentinel', [])
    await stores.memory.set('security/role-read', 'security role sentinel', [])
    const viewer = buildMcpServerInstance(stores, {
      sessionId: 'role-viewer', agent: 'test', teamMemoryRole: 'viewer', enforcePolicyGates: false,
    }).server
    const viewerGet = await callTool(viewer, 'memory_get', { key: 'security/role-read' })
    assert.equal(viewerGet.isError, true)
    assert.match(viewerGet.text, /not readable for role/)
    const viewerPublic = await callTool(viewer, 'memory_get', { key: 'public/role-read' })
    assert.equal(viewerPublic.isError, false, viewerPublic.text)
    const viewerList = await callTool(viewer, 'memory_list', { limit: 100, detail: 'full' })
    assert.equal(viewerList.isError, false, viewerList.text)
    const viewerKeys = JSON.parse(viewerList.text).items.map((item: { key: string }) => item.key) as string[]
    assert.equal(viewerKeys.includes('public/role-read'), true)
    assert.equal(viewerKeys.includes('security/role-read'), false)
    const viewerSearch = await callTool(viewer, 'memory_search', { query: 'role sentinel', limit: 100 })
    assert.equal(viewerSearch.isError, false, viewerSearch.text)
    const viewerHits = JSON.parse(viewerSearch.text).hits.map((hit: { key: string }) => hit.key) as string[]
    assert.equal(viewerHits.includes('public/role-read'), true)
    assert.equal(viewerHits.includes('security/role-read'), false)
    const admin = buildMcpServerInstance(stores, {
      sessionId: 'role-admin', agent: 'test', teamMemoryRole: 'admin', enforcePolicyGates: false,
    }).server
    const adminSecret = await callTool(admin, 'memory_get', { key: 'security/role-read' })
    assert.equal(adminSecret.isError, false, adminSecret.text)

    console.log('PASS multi-workspace tests')
  } finally {
    await rm(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 })
  }
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
