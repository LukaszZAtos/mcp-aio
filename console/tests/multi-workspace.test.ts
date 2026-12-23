import assert from 'node:assert/strict'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { config as baseConfig } from '../agent-env-mcp-server/src/config.js'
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
    const parsed = parseExtraWorkspaceRoots(`${wsB}, ${wsB} : ${outside}`)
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
    const stores = await createUnifiedStores(cfg)
    const { server } = buildMcpServerInstance(stores, {
      sessionId: 'multi-ws-test-session',
      agent: 'test',
      enforcePolicyGates: false,
    })

    const overview = await callTool(server, 'env_overview', {})
    assert.equal(overview.isError, false, overview.text)
    const overviewJson = JSON.parse(overview.text)
    assert.deepEqual(overviewJson.roots.extraWorkspaceRoots, [wsB])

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

    const ragB = await callTool(server, 'rag_index_workspace', { path: wsB, collection: 'wsb' })
    assert.equal(ragB.isError, false, ragB.text)
    const ragSearch = await callTool(server, 'rag_search', { query: 'multi-workspace-sentinel-987', collection: 'wsb' })
    assert.equal(ragSearch.isError, false, ragSearch.text)
    assert.match(ragSearch.text, /multi-workspace-sentinel-987/)

    console.log('PASS multi-workspace tests')
  } finally {
    await rm(root, { recursive: true, force: true })
  }
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
