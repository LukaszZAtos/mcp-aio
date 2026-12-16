/**
 * Console view data agreement suite.
 *
 * Boots the real console server on a seeded home and checks that the numbers
 * returned by `GET /api/costs` and `GET /api/skills/gate` (the data behind the
 * "Koszty" and "Skille" views) equal the numbers returned by the MCP tools
 * `usage_report`, `token_savings_report` and `skill_gate_report` on the same
 * data. It also guards that CostsView no longer estimates the last call from
 * output characters and that `/api/costs` reports the same `lastCall` split into
 * input and output tokens as `usage_report`.
 *
 * Run from console/:
 *   npx tsx tests/console-views.test.ts
 */
import assert from 'node:assert/strict'
import { spawn, type ChildProcess } from 'node:child_process'
import { cp, mkdir, readFile, rm } from 'node:fs/promises'
import { createServer } from 'node:net'
import { join } from 'node:path'

import { config } from '../agent-env-mcp-server/src/config.js'
import type { Config } from '../agent-env-mcp-server/src/config.js'
import type { TraceEvent } from '../agent-env-mcp-server/src/store/traces.js'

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

function freePort(): Promise<number> {
  return new Promise((accept, reject) => {
    const probe = createServer()
    probe.once('error', reject)
    probe.listen(0, '127.0.0.1', () => {
      const address = probe.address()
      const port = typeof address === 'object' && address ? address.port : 0
      probe.close(() => accept(port))
    })
  })
}

async function waitForServer(base: string, deadlineMs: number): Promise<void> {
  const stop = Date.now() + deadlineMs
  while (Date.now() < stop) {
    try {
      const answer = await fetch(`${base}/api/auth/status`)
      if (answer.ok) return
    } catch {
      // not up yet
    }
    await new Promise((done) => setTimeout(done, 300))
  }
  throw new Error(`console did not answer on ${base}`)
}

function seedTool(
  sessionId: string,
  tool: string,
  tokens: number,
  profile: string,
  extra: Partial<Omit<TraceEvent, 'id' | 'ts'>> = {},
): Omit<TraceEvent, 'id' | 'ts'> {
  return {
    sessionId,
    agent: 'view-test',
    kind: 'tool',
    tool,
    status: 'ok',
    args: '{}',
    outputChars: Math.max(0, tokens * 4),
    resultTokens: Math.max(0, tokens),
    tokens,
    profile,
    ...extra,
  }
}

function skillRun(skillName: string, runId: string, successful = true): Omit<TraceEvent, 'id' | 'ts'> {
  return {
    sessionId: 'skill-session',
    agent: 'view-test',
    kind: 'tool',
    tool: 'skill_run',
    status: successful ? 'ok' : 'error',
    args: '{}',
    outputChars: 400,
    resultTokens: 100,
    tokens: 100,
    profile: 'full',
    meta: {
      skillName,
      skillSlug: skillName,
      skillRunId: runId,
      calls: 1,
      cancelledByUser: false,
    },
  }
}

type AnyRecord = Record<string, any>

async function main(): Promise<void> {
  const root = join('/tmp', `console-views-${Date.now()}-${Math.random().toString(16).slice(2)}`)
  const home = join(root, 'home')
  const consoleHome = join(root, 'console-home')
  await mkdir(home, { recursive: true })
  const token = `views-${Math.random().toString(36).slice(2, 10)}`
  let server: ChildProcess | null = null
  let client: AnyRecord | null = null
  let mcp: AnyRecord | null = null
  try {
    const { createUnifiedStores, buildMcpServerInstance } = await import('../agent-env-mcp-server/src/runtime.js')
    const { Client } = await import('@modelcontextprotocol/client')
    const { InMemoryTransport } = await import('@modelcontextprotocol/server')

    const stores = await createUnifiedStores(testConfig(home))
    await stores.skills.save({
      name: 'release-check',
      description: 'Release check',
      instructions: '1. Call task_list.',
      overwrite: true,
      author: 'view-test',
    })
    await stores.skills.save({
      name: 'draft-skill',
      description: 'Draft skill',
      instructions: '1. Call task_list.',
      overwrite: true,
      author: 'view-test',
    })
    await stores.skillGate.registerCandidate('release-check', 'release-check')
    await stores.skillGate.registerCandidate('draft-skill', 'draft-skill')
    for (let i = 1; i <= 5; i += 1) stores.traces.record(skillRun('release-check', `release-${i}`))
    stores.traces.record(skillRun('draft-skill', 'draft-1'))
    stores.traces.record(skillRun('draft-skill', 'draft-2'))

    // Full and gateway data with five dispatch samples so the overhead is measured.
    stores.traces.record(seedTool('full-1', 'memory_list', 420, 'full'))
    stores.traces.record(seedTool('full-1', 'task_list', 280, 'full'))
    stores.traces.record(seedTool('full-2', 'fs_read', 520, 'full'))
    stores.traces.record(seedTool('gw-1', 'tool_search', 90, 'gateway'))
    stores.traces.record(seedTool('gw-1', 'tool_dispatch', 180, 'gateway'))
    stores.traces.record(seedTool('gw-1', 'memory_list', 140, 'gateway', { meta: { dispatched: true } }))
    for (const [tool, session] of [
      ['task_list', 'gw-1'],
      ['fs_list', 'gw-1'],
      ['memory_get', 'gw-1'],
      ['fs_read', 'gw-1'],
    ] as const) {
      stores.traces.record(seedTool(session, tool, 0, 'gateway', { meta: { dispatched: true } }))
    }
    // Settle gate transitions before copying, so both sides see the same trace.
    await stores.skillGate.report()
    await stores.traces.waitForPending()
    // Latest non-dispatched call of the current session: 300 total, 120 output.
    const lastCallSeed = stores.traces.record({
      ...seedTool('view-session', 'fs_read', 300, 'full'),
      args: '{"path":"README.md"}',
      resultTokens: 120,
      outputChars: 480,
    })
    await stores.traces.waitForPending()
    await cp(home, consoleHome, { recursive: true })
    const expectedLast = {
      tool: 'fs_read',
      ts: lastCallSeed.ts,
      inputTokens: 180,
      outputTokens: 120,
      totalTokens: 300,
      resultTokens: 120,
      measured: false,
      source: 'estimated',
      tokenizer: null,
      tokenizerEncoding: null,
      tokenizerVersion: null,
      measurementReason: 'trace event has no tokenizer measurement; used ceil(chars/4) estimate',
    }

    const [{ server: mcpServer }, port] = await Promise.all([
      (async () => {
        const built = buildMcpServerInstance(stores, {
          sessionId: 'tool-check-session',
          agent: 'view-test',
          profile: 'full',
          enforcePolicyGates: false,
        })
        const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair()
        await built.server.connect(serverTransport)
        const mcpClient = new Client({ name: 'console-views-test', version: '1.0.0' })
        await mcpClient.connect(clientTransport)
        client = mcpClient
        mcp = built.server
        return built
      })(),
      freePort(),
    ])
    assert.ok(mcpServer)
    const callTool = async (name: string, args: Record<string, unknown> = {}): Promise<AnyRecord> => {
      const raw = (await client!.callTool({ name, arguments: args })) as AnyRecord
      const text = ((raw as any).content ?? [])
        .filter((block: { type?: string }) => block.type === 'text')
        .map((block: { text?: string }) => block.text ?? '')
        .join('\n')
      return JSON.parse(text) as AnyRecord
    }

    const base = `http://127.0.0.1:${port}`
    const tsx = process.platform === 'win32' ? 'tsx.cmd' : 'tsx'
    server = spawn(join(process.cwd(), 'node_modules', '.bin', tsx), ['server.ts'], {
      cwd: process.cwd(),
      env: {
        ...process.env,
        NODE_ENV: 'production',
        PORT: String(port),
        AGENT_ENV_HOME: consoleHome,
        AGENT_ENV_UI_TOKEN: token,
        AGENT_ENV_DEMO: '',
      },
      stdio: ['ignore', 'pipe', 'pipe'],
    })
    const log: string[] = []
    server.stdout?.on('data', (chunk) => log.push(String(chunk)))
    server.stderr?.on('data', (chunk) => log.push(String(chunk)))
    await waitForServer(base, 60_000)

    const getJson = async (path: string): Promise<AnyRecord> => {
      const response = await fetch(`${base}${path}`, { headers: { Authorization: `Bearer ${token}` } })
      const text = await response.text()
      assert.equal(response.status, 200, `${path} must answer 200; body: ${text}`)
      return JSON.parse(text) as AnyRecord
    }

    // --- Koszty: /api/costs against usage_report and token_savings_report ---
    const costs = await getJson('/api/costs')
    const savings = await callTool('token_savings_report', { limit: 50 })
    const usage = await callTool('usage_report', { sessionId: 'view-session' })

    assert.deepEqual(costs.lastCall, {
      ...expectedLast,
      limitTokens: 25_000,
      usedTokens: 120,
      remainingTokens: 24_880,
      usedPct: 0.5,
      warningAtPct: 80,
      hardStopAtPct: 100,
      warningAtTokens: 20_000,
      hardStopAtTokens: 25_000,
      state: 'ok',
    })
    const usageLast = usage.tokenBudget.lastCall
    for (const key of Object.keys(expectedLast) as Array<keyof typeof expectedLast>) {
      assert.deepEqual(costs.lastCall[key], expectedLast[key], `lastCall.${key} matches usage_report expectation`)
      assert.deepEqual(usageLast[key], expectedLast[key], `usage_report lastCall.${key} matches /api/costs`)
    }
    assert.equal(costs.lastCall.usedTokens, usageLast.usedTokens)
    assert.equal(costs.lastCall.limitTokens, usageLast.limitTokens)
    assert.equal(costs.lastCall.state, usageLast.state)
    assert.equal(costs.session.sessionId, usage.tokenBudget.sessionId)
    assert.equal(costs.session.usedTokens, usage.tokenBudget.usedTokens)
    assert.equal(costs.session.usedPct, usage.tokenBudget.usedPct)
    assert.equal(costs.session.state, usage.tokenBudget.state)

    assert.deepEqual(costs.report.topTools, savings.topTools, 'topTools match token_savings_report')
    assert.deepEqual(costs.report.topProfiles, savings.topProfiles, 'topProfiles match token_savings_report')
    assert.deepEqual(costs.report.gatewaySavings, savings.gatewaySavings, 'gatewaySavings match token_savings_report')
    assert.deepEqual(costs.report.recommendation, savings.recommendation, 'recommendation matches token_savings_report')
    assert.equal(costs.report.gatewaySavings.dispatchSamples, 5)
    assert.equal(costs.report.gatewaySavings.dispatchMeasured, true)
    assert.equal(costs.report.gatewaySavings.gatewayMetaOverheadPerCall, 26)

    const costsSource = await readFile(join(process.cwd(), 'src', 'views', 'CostsView.tsx'), 'utf8')
    assert.equal(costsSource.includes('Math.ceil'), false, 'CostsView must not estimate tokens with Math.ceil')
    assert.equal(costsSource.includes('outputChars'), false, 'CostsView must not read outputChars from the trace')
    assert.equal(costsSource.includes('resultTokens ?? '), false, 'CostsView must not fall back to another field')

    // --- Skille: /api/skills/gate against skill_gate_report ---
    const skills = await getJson('/api/skills/gate')
    const gateTool = await callTool('skill_gate_report', {})
    const gateReport = skills.report
    assert.equal(gateReport.ok === undefined, true, 'endpoint wraps the report, it does not mutate it')
    assert.deepEqual(gateReport.counts, gateTool.counts, 'skill counts match skill_gate_report')
    assert.deepEqual(gateReport.thresholds, gateTool.thresholds, 'thresholds match skill_gate_report')
    const flatten = (report: AnyRecord): AnyRecord[] => [
      ...report.candidates,
      ...report.promoted,
      ...report.demoted,
      ...report.rejected,
    ]
    const fromApi = flatten(gateReport)
    const fromTool = flatten(gateTool)
    assert.equal(fromApi.length, fromTool.length, 'same number of skills in both answers')
    for (const item of fromTool) {
      const other = fromApi.find((entry) => entry.slug === item.slug || entry.skill === item.skill)
      assert.ok(other, `skill ${item.skill} is present in /api/skills/gate`)
      assert.equal(other.status, item.status, `${item.skill}: status`)
      assert.equal(other.runs.successful, item.runs.successful, `${item.skill}: successful runs`)
      assert.equal(other.runs.total, item.runs.total, `${item.skill}: total runs`)
      assert.equal(other.runs.unsuccessful, item.runs.unsuccessful, `${item.skill}: unsuccessful runs`)
      assert.equal(other.runs.averageCostTokens, item.runs.averageCostTokens, `${item.skill}: average cost`)
      assert.equal(other.averageCostLimitTokens, item.averageCostLimitTokens, `${item.skill}: cost limit`)
      assert.equal(other.successRatePct, item.successRatePct, `${item.skill}: success rate`)
      assert.equal(other.confidenceUpperBoundPct, item.confidenceUpperBoundPct, `${item.skill}: upper bound`)
      assert.deepEqual(other.missing, item.missing, `${item.skill}: missing conditions`)
      assert.ok(Math.abs(other.ageHours - item.ageHours) < 0.1, `${item.skill}: age is the same`)
    }
    const promoted = fromApi.find((item) => item.skill === 'release-check')
    assert.equal(promoted?.status, 'promoted', 'five good runs promote the skill')
    const draft = fromApi.find((item) => item.skill === 'draft-skill')
    assert.equal(draft?.status, 'candidate', 'two good runs keep the skill a candidate')
    assert.ok((draft?.missing.length ?? 0) > 0, 'candidate lists the missing conditions')

    // --- SkillsView uses only the endpoint fields for its table ---
    const skillsSource = await readFile(join(process.cwd(), 'src', 'views', 'SkillsGateView.tsx'), 'utf8')
    for (const field of ['skill', 'status', 'runs', 'successRatePct', 'confidenceUpperBoundPct', 'averageCostTokens', 'averageCostLimitTokens', 'ageHours', 'missing']) {
      assert.ok(skillsSource.includes(field), `SkillsGateView reads ${field}`)
    }
    assert.equal(skillsSource.includes('/api/skills/gate'), true)
    assert.equal(skillsSource.includes('/promote'), false, 'the view has no promotion endpoint')
    assert.equal(skillsSource.includes("method: 'POST'"), false, 'the view sends no write request')

    console.log('console views tests passed: costs and skills numbers match the MCP tools')
  } finally {
    const closeHandle = async (handle: AnyRecord | null): Promise<void> => {
      if (!handle) return
      await Promise.resolve(handle.close()).catch(() => undefined)
    }
    await closeHandle(client as unknown as AnyRecord | null)
    await closeHandle(mcp as unknown as AnyRecord | null)
    if (server) {
      server.kill('SIGTERM')
      await new Promise((done) => setTimeout(done, 300))
    }
    await rm(root, { recursive: true, force: true }).catch(() => undefined)
  }
}

main().catch((error) => {
  console.error(error)
  process.exit(1)
})
