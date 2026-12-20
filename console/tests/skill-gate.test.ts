/**
 * R10 skill promotion gate suite.
 *
 * Covers:
 * - promotion after five good runs;
 * - no promotion after four good runs;
 * - no promotion when average cost is above the baseline;
 * - automatic rejection after a series of failures;
 * - demotion after promoted metrics fall below thresholds (visible in trace);
 * - the same run id is never counted twice;
 * - cancellation and token budget exceed the successful-run definition.
 *
 * Run from console/:
 *   npx tsx tests/skill-gate.test.ts
 */
import { resolvePromptSkill } from '../agent-env-mcp-server/src/lib/prompt-skill.js'
import assert from 'node:assert/strict'
import { appendFile, mkdir, rm } from 'node:fs/promises'
import { join } from 'node:path'

import { SkillGateService, skillGateThresholdsFromConfig } from '../agent-env-mcp-server/src/store/skill-gate.js'
import { config } from '../agent-env-mcp-server/src/config.js'
import type { Config } from '../agent-env-mcp-server/src/config.js'
import type { TraceEvent } from '../agent-env-mcp-server/src/store/traces.js'

function testConfig(home: string, overrides: Partial<Config> = {}): Config {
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
    ...overrides,
  }
}

type SeedEvent = Omit<TraceEvent, 'id' | 'ts'>

interface CallReply {
  isError: boolean
  text: string
  json: Record<string, any>
  raw: Record<string, any>
}

interface OpenServer {
  stores: Awaited<ReturnType<typeof import('../agent-env-mcp-server/src/runtime.js').createUnifiedStores>>
  call: (name: string, args?: Record<string, unknown>) => Promise<CallReply>
  close: () => Promise<void>
}

function baselineSeed(sessionId: string): SeedEvent[] {
  return [1, 2, 3, 4].map((index) => ({
    sessionId,
    agent: 'skill-gate-test',
    kind: 'tool',
    tool: 'task_list',
    status: 'ok',
    args: JSON.stringify({ index }),
    outputChars: 400,
    resultTokens: 100,
    tokens: 100,
    durationMs: 10,
    profile: 'full',
  }))
}

async function openServer(
  home: string,
  sessionId: string,
  overrides: Partial<Config> = {},
  seed: SeedEvent[] = [],
): Promise<OpenServer> {
  const { createUnifiedStores, buildMcpServerInstance } = await import('../agent-env-mcp-server/src/runtime.js')
  const { Client } = await import('@modelcontextprotocol/client')
  const { InMemoryTransport } = await import('@modelcontextprotocol/server')

  const stores = await createUnifiedStores(testConfig(home, overrides))
  for (const event of seed) stores.traces.record(event)
  await stores.traces.waitForPending()

  const { server } = buildMcpServerInstance(stores, {
    sessionId,
    agent: 'skill-gate-test',
    profile: 'full',
    enforcePolicyGates: false,
  })
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair()
  await server.connect(serverTransport)
  const client = new Client({ name: 'skill-gate-client', version: '1.0.0' })
  await client.connect(clientTransport)

  const call = async (name: string, args: Record<string, unknown> = {}): Promise<CallReply> => {
    const raw = (await client.callTool({ name, arguments: args })) as Record<string, any>
    const text = (raw.content ?? [])
      .filter((c: { type?: string }) => c.type === 'text')
      .map((c: { text?: string }) => c.text ?? '')
      .join('\n')
    let json: Record<string, any> = {}
    try {
      json = JSON.parse(text) as Record<string, any>
    } catch {
      json = {}
    }
    return { isError: Boolean(raw.isError), text, json, raw }
  }

  const close = async (): Promise<void> => {
    await client.close().catch(() => undefined)
    await server.close().catch(() => undefined)
  }

  return { stores, call, close }
}

async function createSkill(server: OpenServer, name: string): Promise<void> {
  const reply = await server.call('skill_create', {
    name,
    description: `Skill ${name}`,
    instructions: `1. Call task_list.\n2. Report the result for ${name}.`,
  })
  assert.equal(reply.isError, false, `skill_create must succeed: ${reply.text}`)
}

async function recordRun(
  server: OpenServer,
  skillName: string,
  runId: string,
  options: { status?: 'ok' | 'error'; tokens?: number; calls?: number; cancelledByUser?: boolean } = {},
): Promise<void> {
  const reply = await server.call('trace_record', {
    tool: 'skill_run',
    status: options.status ?? 'ok',
    skillName,
    runId,
    calls: options.calls ?? 1,
    tokens: options.tokens ?? 100,
    durationMs: 25,
    ...(options.cancelledByUser ? { cancelledByUser: true } : {}),
  })
  assert.equal(reply.isError, false, `trace_record must succeed: ${reply.text}`)
}

async function gateReport(server: OpenServer, args: Record<string, unknown> = {}): Promise<Record<string, any>> {
  const reply = await server.call('skill_gate_report', args)
  assert.equal(reply.isError, false, `skill_gate_report must succeed: ${reply.text}`)
  return reply.json
}

function itemFor(report: Record<string, any>, skillName: string): Record<string, any> | undefined {
  for (const key of ['candidates', 'promoted', 'demoted', 'rejected']) {
    const found = (report[key] as Array<Record<string, any>>).find(
      (item) => item.skill === skillName || item.slug === skillName,
    )
    if (found) return found
  }
  return undefined
}

async function main(): Promise<void> {
  const root = join('/tmp', `skill-gate-${Date.now()}-${Math.random().toString(16).slice(2)}`)
  await mkdir(root, { recursive: true })
  try {
    // Two instances can update the same registry from MCP and the console.
    {
      const home = join(root, 'concurrent')
      const server = await openServer(home, 'concurrent')
      try {
        await createSkill(server, 'parallel')
        const { skillGate, traces, skills } = server.stores
        const other = new SkillGateService(skillGate.filePath, traces, skills, skillGateThresholdsFromConfig(testConfig(home)))
        const promotions: string[] = []
        for (const gate of [skillGate, other]) gate.setEventHandler(event => { promotions.push(event.data.slug) })
        const events = Array.from({ length: 5 }, (_, i) => ({
          id: 'run-' + i, ts: new Date().toISOString(), status: 'ok' as const, resultTokens: 1,
          meta: { skillSlug: 'parallel', skillRunId: 'parallel-' + i, skillVersion: 'v1', calls: 1 },
        }))
        const results = await Promise.all(events.flatMap(event => [
          skillGate.observeTraceEvent(event), other.observeTraceEvent(event),
        ]))
        assert.equal(results.filter(result => result?.applied).length, 5)
        assert.equal(results.filter(result => result?.duplicate).length, 5)
        const report = await skillGate.report()
        assert.equal(report.promoted.find(item => item.slug === 'parallel')?.runs.total, 5)
        assert.deepEqual(promotions, ['parallel'])
        // A torn final write must not absorb the next committed snapshot.
        await appendFile(skillGate.filePath, '{"slug":"partial"')
        await other.observeTraceEvent({
          ...events[0], id: 'after-crash', meta: { ...events[0].meta, skillRunId: 'after-crash' },
        })
        const recovered = await skillGate.report()
        assert.equal(recovered.skippedLines, 1)
        assert.equal(recovered.promoted.find(item => item.slug === 'parallel')?.runs.total, 6)
        // Do not resurrect an earlier approval when the latest snapshot is malformed.
        await appendFile(skillGate.filePath, JSON.stringify({
          skill: 'parallel', slug: 'parallel', registeredAt: events[0].ts, status: 'demoted',
        }) + '\n')
        const damaged = await other.report()
        assert.equal(damaged.skippedLines, 2)
        assert.equal(damaged.counts.promoted, 0)
      } finally {
        await server.close()
      }
    }

    // A report replays stored traces. A damaged latest record must not let
    // old successes publish the same skill again, including after repair.
    {
      const home = join(root, 'damaged-replay')
      const sessionId = 'damaged-replay'
      const server = await openServer(home, sessionId, {}, baselineSeed(sessionId))
      try {
        await createSkill(server, 'recover-me')
        await createSkill(server, 'unaffected')
        for (let i = 0; i < 5; i++) await recordRun(server, 'recover-me', 'old-' + i)
        const { skillGate } = server.stores
        const original = (await skillGate.report()).promoted.find(item => item.slug === 'recover-me')
        assert.ok(original)
        await appendFile(skillGate.filePath, JSON.stringify({
          slug: original.slug, skill: original.skill, registeredAt: original.registeredAt, status: 'demoted',
        }) + '\n')
        for (let i = 0; i < 2; i++) {
          const report = await skillGate.report()
          assert.equal(report.counts.promoted, 0)
          assert.equal(report.sync.ingestedRuns, 0)
          assert.deepEqual(report.damagedSkillSlugs, [original.slug])
          assert.ok(report.candidates.some(item => item.slug === 'unaffected'))
        }
        assert.deepEqual((await gateReport(server, { skill: 'unaffected' })).damagedSkillSlugs, [])
        assert.deepEqual((await gateReport(server, { skill: original.slug })).damagedSkillSlugs, [original.slug])
        await skillGate.registerCandidate(original.skill, original.slug)
        const repaired = await skillGate.report()
        assert.deepEqual(repaired.damagedSkillSlugs, [])
        assert.equal(repaired.candidates.find(item => item.slug === original.slug)?.runs.total, 0)
        await recordRun(server, 'recover-me', 'new-1')
        assert.equal((await skillGate.report()).candidates.find(item => item.slug === original.slug)?.runs.total, 1)
      } finally {
        await server.close()
      }
    }

    // A separate writer can save a revision without calling registerCandidate
    // (for example a reflection patch, or a crash between the two writes).
    {
      const server = await openServer(join(root, 'revision-recovery'), 'revision-recovery')
      try {
        const { skills, skillGate } = server.stores
        const slug = 'revision-recovery'
        await createSkill(server, slug)
        await recordRun(server, slug, 'initial')
        const first = (await skillGate.report()).candidates.find(item => item.slug === slug)!
        const legacy = { ...first, skillVersion: undefined, skillUpdatedAt: undefined }
        await appendFile(skillGate.filePath, JSON.stringify(legacy) + '\n')
        const pinned = (await skillGate.report()).candidates.find(item => item.slug === slug)!
        assert.equal(pinned.skillVersion, 'v1')
        assert.equal(pinned.runs.successful, 1)
        assert.equal(pinned.registeredAt, first.registeredAt)

        const update = (instructions: string) => skills.save({
          name: slug, description: 'Revision recovery', instructions, overwrite: true,
        })
        await update('Second procedure')
        const reset = (await skillGate.report()).candidates.find(item => item.slug === slug)!
        assert.equal(reset.skillVersion, 'v2')
        assert.equal(reset.runs.total, 0)
        await recordRun(server, slug, 'second')
        await update('Third procedure')
        const event = {
          id: 'third', ts: new Date().toISOString(), status: 'ok' as const, resultTokens: 1,
          meta: { skillSlug: slug, skillVersion: 'v3', calls: 1 },
        }
        const observed = await skillGate.observeTraceEvent(event)
        assert.equal(observed?.entry.skillVersion, 'v3')
        assert.equal(observed?.entry.runs.total, 1)
        const late = await skillGate.observeTraceEvent({
          ...event, id: 'late', meta: { ...event.meta, skillVersion: 'v2' },
        })
        assert.equal(late, null)
        assert.equal((await skillGate.report()).candidates.find(item => item.slug === slug)?.runs.total, 1)
      } finally {
        await server.close()
      }
    }

    // 1. Promotion after five good runs, with all checks passing and a trace transition.
    {
      const home = join(root, 'promote')
      const sessionId = 'gate-promote'
      const server = await openServer(home, sessionId, {}, baselineSeed(sessionId))
      try {
        await createSkill(server, 'five-good')
        const prompt = 'five-good'
        const match = (options = {}) => resolvePromptSkill(server.stores, { prompt, ...options })
        assert.equal(await match(), null)
        const initial = await gateReport(server, { skill: 'five-good' })
        const candidate = itemFor(initial, 'five-good')
        assert.ok(candidate, 'new skill must appear as a candidate')
        assert.equal(candidate.status, 'candidate')
        assert.equal(candidate.baseline.averageCostTokens, 100, 'baseline must come from earlier trace calls')
        assert.ok(candidate.missing.some((m: string) => m.includes('minimum_successful_runs')))

        for (let i = 1; i <= 5; i += 1) await recordRun(server, 'five-good', `good-${i}`)

        const report = await gateReport(server, { skill: 'five-good' })
        const promoted = itemFor(report, 'five-good')
        assert.ok(promoted, 'promoted skill must be listed')
        assert.equal(promoted.status, 'promoted')
        assert.equal((await match())?.slug, 'five-good')
        const optimize = async (options = {}) => {
          const result = await server.call('trace_optimize_prompt', { prompt, ...options })
          assert.equal(result.isError, false, result.text)
          return result.json
        }
        assert.equal((await optimize()).recommendedSkillSlug, 'five-good')
        for (const prompt of ['Bez użycia five-good', 'Skip the five-good skill', 'What does five-good do?',
          'Should I use five-good?', 'Did you run five-good?', 'Co oznacza „użyj five-good”?']) {
          assert.equal(await match({ prompt }), null)
          const excluded = await optimize({ prompt })
          assert.equal(excluded.recommendedSkillSlug, null)
          assert.doesNotMatch(excluded.optimizedPrompt, /RECOMMENDED SKILL/)
        }
        assert.equal((await optimize({ prompt: 'Run five-good without saving output' })).recommendedSkillSlug, 'five-good')
        const disabled = await optimize({ autoSelectSkill: false })
        assert.equal(disabled.recommendedSkillSlug, null)
        assert.doesNotMatch(disabled.optimizedPrompt, /RECOMMENDED SKILL/)
        assert.equal((await optimize({ skillSlug: prompt, skillVersion: 'v1oops' })).recommendedSkillVersion, null)
        assert.equal((await optimize({ skillSlug: prompt, skillVersion: '1', autoSelectSkill: false })).recommendedSkillVersion, 'v1')
        assert.equal(await match({ autoSelectSkill: false }), null)
        assert.equal(await match({ skillSlug: 'five-good', skillVersion: 'v1oops' }), null)
        assert.equal((await match({ autoSelectSkill: false, skillSlug: 'five-good', skillVersion: '1' }))?.version, 'v1')
        assert.equal(report.counts.promoted, 1)
        assert.equal(promoted.runs.successful, 5)
        assert.equal(promoted.runs.unsuccessful, 0)
        assert.equal(promoted.runs.averageCostTokens, 100)
        assert.equal(promoted.runs.averageDurationMs, 25)
        assert.equal(promoted.checks.every((check: { ok: boolean }) => check.ok), true)
        assert.deepEqual(promoted.missing, [])
        assert.ok(promoted.promotedAt, 'promotedAt must be set')

        await server.stores.traces.waitForPending()
        const transitions = await server.stores.traces.read({ tool: 'skill_gate', limit: 20 })
        const promotedEvent = transitions.find((event) => event.meta?.skillGateAction === 'promoted')
        assert.ok(promotedEvent, 'promotion must be visible in trace')
        assert.equal(promotedEvent.meta?.skillSlug, 'five-good')
        assert.equal(promotedEvent.meta?.successfulRuns, 5)

        const changed = await server.call('skill_create', {
          name: 'five-good', description: 'Updated', instructions: 'Check the new procedure.', overwrite: true,
        })
        assert.equal(changed.isError, false)
        server.stores.traces.record({
          sessionId, agent: 'skill-gate-test', kind: 'tool', tool: 'skill_run', status: 'ok', resultTokens: 100,
          meta: { skillSlug: 'five-good', skillRunId: 'late-v1', skillVersion: 'v1', calls: 1 },
        })
        await server.stores.traces.waitForPending()
        const reset = itemFor(await gateReport(server), 'five-good')!
        assert.equal(reset.skillVersion, 'v2')
        assert.equal(reset.status, 'candidate')
        assert.equal(reset.runs.total, 0)
        await recordRun(server, 'five-good', 'fresh-v2')
        await server.stores.skillGate.registerCandidate('five-good')
        assert.equal(itemFor(await gateReport(server), 'five-good')!.runs.successful, 1)
      } finally {
        await server.close()
      }
    }

    // 2. Four good runs are not enough.
    {
      const home = join(root, 'four')
      const sessionId = 'gate-four'
      const server = await openServer(home, sessionId, {}, baselineSeed(sessionId))
      try {
        await createSkill(server, 'four-good')
        for (let i = 1; i <= 4; i += 1) await recordRun(server, 'four-good', `run-${i}`)
        const report = await gateReport(server, { skill: 'four-good' })
        const item = itemFor(report, 'four-good')
        assert.ok(item)
        assert.equal(item.status, 'candidate')
        assert.equal(item.runs.successful, 4)
        assert.equal(item.checks.find((c: { name: string }) => c.name === 'minimum_successful_runs')?.ok, false)
        assert.ok(item.missing.some((m: string) => m.includes('1 more successful run')))
        assert.equal(report.counts.promoted, 0)
      } finally {
        await server.close()
      }
    }

    // 3. High average cost blocks promotion even with five good runs.
    {
      const home = join(root, 'cost')
      const sessionId = 'gate-cost'
      const server = await openServer(home, sessionId, {}, baselineSeed(sessionId))
      try {
        await createSkill(server, 'expensive')
        for (let i = 1; i <= 5; i += 1) await recordRun(server, 'expensive', `cost-${i}`, { tokens: 500 })
        const report = await gateReport(server, { skill: 'expensive' })
        const item = itemFor(report, 'expensive')
        assert.ok(item)
        assert.equal(item.status, 'candidate')
        assert.equal(item.runs.successful, 5)
        assert.equal(item.runs.averageCostTokens, 500)
        assert.equal(item.averageCostLimitTokens, 100)
        assert.equal(item.checks.find((c: { name: string }) => c.name === 'average_cost')?.ok, false)
        assert.ok(item.missing.some((m: string) => m.includes('average_cost')))
      } finally {
        await server.close()
      }
    }

    // 4. Three consecutive failures reject the candidate automatically and write the trace.
    {
      const home = join(root, 'reject')
      const sessionId = 'gate-reject'
      const server = await openServer(home, sessionId, {}, baselineSeed(sessionId))
      try {
        await createSkill(server, 'failing')
        for (let i = 1; i <= 3; i += 1) {
          await recordRun(server, 'failing', `bad-${i}`, { status: 'error' })
        }
        const report = await gateReport(server, { skill: 'failing' })
        const item = itemFor(report, 'failing')
        assert.ok(item)
        assert.equal(item.status, 'rejected')
        assert.equal(item.runs.successful, 0)
        assert.equal(item.runs.unsuccessful, 3)
        assert.equal(item.runs.consecutiveFailures, 3)
        assert.equal(item.statusReason, 'consecutive_failures')
        assert.equal(report.counts.rejected, 1)

        await server.stores.traces.waitForPending()
        const transitions = await server.stores.traces.read({ tool: 'skill_gate', limit: 20 })
        const rejected = transitions.find(
          (event) => event.meta?.skillGateAction === 'rejected' && event.meta?.skillSlug === 'failing',
        )
        assert.ok(rejected, 'rejection must be visible in trace')
      } finally {
        await server.close()
      }
    }

    // 5. A promoted skill is demoted when successive runs drop below the thresholds.
    {
      const home = join(root, 'demote')
      const sessionId = 'gate-demote'
      const server = await openServer(home, sessionId, {}, baselineSeed(sessionId))
      try {
        await createSkill(server, 'drop')
        for (let i = 1; i <= 5; i += 1) await recordRun(server, 'drop', `ok-${i}`)
        const promotedReport = await gateReport(server, { skill: 'drop' })
        assert.equal(itemFor(promotedReport, 'drop')?.status, 'promoted')

        await recordRun(server, 'drop', 'fail-1', { status: 'error' })
        await recordRun(server, 'drop', 'fail-2', { status: 'error' })

        const report = await gateReport(server, { skill: 'drop' })
        const item = itemFor(report, 'drop')
        assert.ok(item)
        assert.equal(item.status, 'demoted')
        assert.equal(item.statusReason, 'metrics_below_threshold')
        assert.ok(item.demotedAt, 'demotedAt must be set')
        assert.equal(report.counts.demoted, 1)
        assert.equal(report.counts.promoted, 0)

        await server.stores.traces.waitForPending()
        const transitions = await server.stores.traces.read({ tool: 'skill_gate', limit: 20 })
        const demoted = transitions.find(
          (event) => event.meta?.skillGateAction === 'demoted' && event.meta?.skillSlug === 'drop',
        )
        assert.ok(demoted, 'demotion must be visible in trace')
        assert.equal(demoted.meta?.successfulRuns, 5)
        assert.equal(demoted.meta?.unsuccessfulRuns, 2)
      } finally {
        await server.close()
      }
    }

    // 6. The same run id is counted once, repeated calls and repeated reports included.
    {
      const home = join(root, 'dedupe')
      const sessionId = 'gate-dedupe'
      const server = await openServer(home, sessionId, {}, baselineSeed(sessionId))
      try {
        await createSkill(server, 'once-only')
        for (let i = 0; i < 5; i += 1) await recordRun(server, 'once-only', 'same-run')
        const first = await gateReport(server, { skill: 'once-only' })
        const second = await gateReport(server, { skill: 'once-only' })
        for (const report of [first, second]) {
          const item = itemFor(report, 'once-only')
          assert.ok(item)
          assert.equal(item.status, 'candidate')
          assert.equal(item.runs.total, 1, 'same run id must count once')
          assert.equal(item.runs.successful, 1)
          assert.ok(item.missing.some((m: string) => m.includes('4 more successful run')))
        }
        assert.ok(second.sync.duplicateRuns >= 1, 'report must report skipped duplicate runs')
      } finally {
        await server.close()
      }
    }

    // Legacy session failures require complete evidence before changing the displayed reason.
    {
      const server = await openServer(join(root, 'legacy'), 'legacy', {}, baselineSeed('legacy'))
      try {
        await createSkill(server, 'legacy')
        for (const sessionId of ['clean', 'broken', 'partial', 'explicit']) {
          const base = { sessionId, agent: 'skill-gate-test' }
          const traces = server.stores.traces
          traces.record({ ...base, kind: 'session-start', status: 'ok' })
          traces.record({ ...base, kind: 'tool', tool: 'read', status: sessionId === 'broken' ? 'error' : 'ok' })
          traces.record({ ...base, kind: 'session-end', status: 'error', meta: {
            skillSlug: 'legacy', skillRunId: sessionId, calls: sessionId === 'partial' ? 2 : 1,
            ...(sessionId === 'explicit' ? { failedTool: true } : {}),
          } })
        }
        await server.stores.traces.waitForPending()
        for (let replay = 0; replay < 2; replay++) {
          const item = itemFor(await gateReport(server, { skill: 'legacy' }), 'legacy')!
          assert.equal(item.runs.unsuccessful, 4)
          assert.equal(item.recent.length, 4)
          for (const run of item.recent) {
            assert.deepEqual(run.reasons, [run.runId === 'clean' ? 'run_error' : 'tool_error'])
          }
        }
      } finally {
        await server.close()
      }
    }

    {
      // 7. Cancellation and an over-budget result make a run unsuccessful.
      const home = join(root, 'definition')
      const sessionId = 'gate-definition'
      const server = await openServer(home, sessionId, {}, baselineSeed(sessionId))
      try {
        await createSkill(server, 'definitions')
        await recordRun(server, 'definitions', 'cancelled', { cancelledByUser: true })
        // A trace event marked by the R9 budget stop is not a successful run.
        server.stores.traces.record({
          sessionId,
          agent: 'skill-gate-test',
          kind: 'tool',
          tool: 'skill_run',
          status: 'ok',
          resultTokens: 100,
          tokens: 100,
          meta: {
            skillSlug: 'definitions',
            skillName: 'definitions',
            skillRunId: 'over-budget',
            calls: 1,
            budgetStop: true,
          },
        })
        await server.stores.traces.waitForPending()
        const report = await gateReport(server, { skill: 'definitions' })
        const item = itemFor(report, 'definitions')
        assert.ok(item)
        assert.equal(item.runs.total, 2)
        assert.equal(item.runs.successful, 0)
        assert.equal(item.runs.unsuccessful, 2)
        assert.equal(item.runs.cancelledByUser, 1)
        assert.equal(item.runs.outOfBudget, 1)
        const reasons = item.recent.flatMap((run: { reasons: string[] }) => run.reasons)
        assert.ok(reasons.includes('user_cancelled'), 'cancelled run must fail the definition')
        assert.ok(reasons.includes('token_budget_exceeded'), 'over-budget run must fail the definition')
      } finally {
        await server.close()
      }
    }

    console.log(
      'skill gate tests passed: promote after 5, hold at 4, high cost hold, reject after failures, demote after drop, no double count, run definition',
    )
  } finally {
    await rm(root, { recursive: true, force: true }).catch(() => undefined)
  }
}

main().catch((error) => {
  console.error(error)
  process.exit(1)
})
