#!/usr/bin/env tsx
/**
 * R221 / G7 frozen blind set and first-run measurement.
 *
 * Reads the frozen set in scripts/agent-ux-r221-blind-queries.json, verifies
 * its SHA-256 before any measurement, then:
 *   1. evaluates the 72 search queries with the existing control harness
 *      (lib/agent-ux-control.mts on the checked tools/list snapshot), and
 *   2. runs the 10 task-chain scenarios end-to-end against the real server
 *      through the same JSON-RPC path as agent-ux-eval.mts and checks every
 *      step and final verify step.
 *
 * The set is frozen before its first run and is never used for tuning. The
 * first run is stored as `firstRun` and kept on any later rerun (for example
 * after a runner fix); the set itself is not edited after the first result.
 *
 * Run from console/:
 *   npx tsx scripts/agent-ux-r221-blind.mts
 */
import { execFileSync } from 'node:child_process'
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

import { config } from '../agent-env-mcp-server/src/config.js'
import type { Config } from '../agent-env-mcp-server/src/config.js'
import {
  loadControlQueries,
  runControlEvaluation,
  verifyControlFileChecksum,
  type ControlMetrics,
} from './lib/agent-ux-control.mts'
import { loadSnapshotCatalog } from './lib/agent-ux-scale.mts'

const consoleRoot = join(dirname(fileURLToPath(import.meta.url)), '..')
const proofDir = join(consoleRoot, 'docs/proof-agent-ux')
const snapshotPath = join(proofDir, 'tools-snapshot.json')
const setPath = join(consoleRoot, 'scripts/agent-ux-r221-blind-queries.json')
const proofJsonPath = join(proofDir, 'r221-blind.json')
const proofMdPath = join(proofDir, 'r221-blind.md')
const MODERN = '2026-07-28'

interface TaskStep {
  tool: string
  args: Record<string, unknown>
  expect: 'ok' | 'error'
  expectField?: string
  expectContains?: string
}

interface BlindTask {
  id: string
  lang: string
  profile: string
  difficulty: string
  goal: string
  steps: TaskStep[]
  verify?: TaskStep[]
}

interface BlindFile {
  version: number
  note?: string
  method?: Record<string, unknown>
  origins?: Record<string, string>
  queries: Array<Record<string, any>>
  tasks: BlindTask[]
}

function homeConfig(home: string, repoDir: string): Config {
  return {
    ...config,
    home,
    workspaceDir: repoDir,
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
    irreversibleGuard: true,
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
    githubApi: 'http://127.0.0.1:9',
    githubToken: 'r221-blind-fake-token',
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

interface RawCall {
  text: string
  json: Record<string, any>
  isError: boolean
}

function stepProblems(step: TaskStep, call: RawCall): string[] {
  const problems: string[] = []
  if (step.expect === 'ok') {
    if (call.isError) problems.push(`expected ok, got error: ${call.json?.message ?? call.text.slice(0, 120)}`)
  } else if (!call.isError) {
    problems.push('expected error, got ok')
  }
  if (step.expectField && call.json[step.expectField] === undefined) {
    problems.push(`missing field ${step.expectField}`)
  }
  if (step.expectContains && !call.text.includes(step.expectContains)) {
    problems.push(`missing text: ${step.expectContains}`)
  }
  return problems
}

function metricsBlock(metrics: ControlMetrics): string[] {
  return [
    `Queries: ${metrics.total} | top-1: ${metrics.top1.toFixed(3)} (${Math.round(metrics.top1 * metrics.total)}/${metrics.total}) | top-3: ${metrics.top3.toFixed(3)} | MRR: ${metrics.mrr.toFixed(3)} | no-tool: ${metrics.noToolCorrect}/${metrics.noToolTotal} | misses: ${metrics.misses.length}`,
    '',
    '| Bucket | Queries | Top-1 | Top-3 | MRR |',
    '| --- | ---: | ---: | ---: | ---: |',
    ...Object.entries(metrics.byLang).map(
      ([name, b]) => `| lang ${name} | ${b.total} | ${b.top1.toFixed(3)} | ${b.top3.toFixed(3)} | ${b.mrr.toFixed(3)} |`,
    ),
    ...Object.entries(metrics.byKind).map(
      ([name, b]) => `| kind ${name} | ${b.total} | ${b.top1.toFixed(3)} | ${b.top3.toFixed(3)} | ${b.mrr.toFixed(3)} |`,
    ),
    ...Object.entries(metrics.byTag)
      .filter(([name]) => name.startsWith('difficulty:') || name.startsWith('profile:'))
      .map(
        ([name, b]) => `| tag ${name} | ${b.total} | ${b.top1.toFixed(3)} | ${b.top3.toFixed(3)} | ${b.mrr.toFixed(3)} |`,
      ),
    '',
  ]
}

async function main(): Promise<void> {
  const expectedSha = (await readFile(`${setPath}.sha256`, 'utf8')).trim()
  await verifyControlFileChecksum(setPath, expectedSha)
  const file = (await loadControlQueries(setPath)) as unknown as BlindFile
  const catalog = await loadSnapshotCatalog(snapshotPath)
  const report = runControlEvaluation(catalog, file as any)
  const metrics = report.metrics

  const stamp = Date.now()
  const home = join('/tmp', `agent-r221-blind-${stamp}`)
  const repoDir = join(home, 'repo')
  await mkdir(repoDir, { recursive: true })
  execFileSync('git', ['init', '-b', 'feature/r221', repoDir], { stdio: 'ignore' })
  execFileSync('git', ['-C', repoDir, 'config', 'user.email', 'r221@example.invalid'])
  execFileSync('git', ['-C', repoDir, 'config', 'user.name', 'R221 Blind'])
  await writeFile(join(repoDir, 'README.md'), '# r221 blind fixture\n')

  const { createMcpAioApp } = await import('../server.js')
  const { app, stopBackground } = await createMcpAioApp(homeConfig(home, repoDir), { disableScheduler: true })
  const server = app.listen(0, '127.0.0.1')
  await new Promise<void>((done) => server.once('listening', () => done()))
  const address = server.address()
  if (!address || typeof address !== 'object') throw new Error('the app did not bind a port')
  const base = `http://127.0.0.1:${address.port}`

  try {
    const claim = await fetch(`${base}/api/auth/claim`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ passcode: 'r221-blind-password' }),
    })
    if (!claim.ok) throw new Error(`auth claim failed: ${claim.status}`)
    const { sessionToken } = (await claim.json()) as { sessionToken: string }
    const minted = await fetch(`${base}/api/tokens`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${sessionToken}` },
      body: JSON.stringify({ label: 'r221-blind', role: 'admin', scopes: ['mcp:call', 'memory:read', 'memory:write'] }),
    })
    const mintedBody = (await minted.json()) as { token?: string; error?: string }
    if (!mintedBody.token) throw new Error(`token mint failed: ${mintedBody.error}`)
    const token = mintedBody.token

    const callRaw = async (name: string, args: Record<string, unknown>): Promise<RawCall> => {
      const response = await fetch(`${base}/mcp?profile=full`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json, text/event-stream',
          Authorization: `Bearer ${token}`,
          'MCP-Protocol-Version': MODERN,
          'Mcp-Method': 'tools/call',
          'Mcp-Name': name,
        },
        body: JSON.stringify({
          jsonrpc: '2.0',
          id: 1,
          method: 'tools/call',
          params: {
            name,
            arguments: args,
            _meta: {
              'io.modelcontextprotocol/protocolVersion': MODERN,
              'io.modelcontextprotocol/clientInfo': { name: 'r221-blind', version: '1.0.0' },
              'io.modelcontextprotocol/clientCapabilities': {},
            },
          },
        }),
      })
      const textBody = await response.text()
      const payload = payloadOf(response.headers.get('content-type') ?? '', textBody) as Record<string, any>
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
      return { text, json, isError: Boolean(result.isError || payload.error) }
    }

    const taskResults: Array<Record<string, any>> = []
    for (const task of file.tasks) {
      const problems: string[] = []
      let stepsPassed = 0
      const rows: Array<Record<string, any>> = []
      for (const step of task.steps) {
        const call = await callRaw(step.tool, step.args)
        const issues = stepProblems(step, call)
        if (issues.length === 0) stepsPassed += 1
        else problems.push(`${step.tool}: ${issues.join('; ')}`)
        rows.push({ tool: step.tool, ok: issues.length === 0, issues })
      }
      let verifyPassed = 0
      for (const step of task.verify ?? []) {
        const call = await callRaw(step.tool, step.args)
        const issues = stepProblems(step, call)
        if (issues.length === 0) verifyPassed += 1
        else problems.push(`verify ${step.tool}: ${issues.join('; ')}`)
      }
      taskResults.push({
        id: task.id,
        lang: task.lang,
        profile: task.profile,
        difficulty: task.difficulty,
        goal: task.goal,
        steps: task.steps.length,
        verifySteps: (task.verify ?? []).length,
        stepsPassed,
        verifyPassed,
        pass: problems.length === 0,
        problems,
        rows,
      })
    }
    const passed = taskResults.filter((row) => row.pass).length
    const taskSummary = {
      total: taskResults.length,
      passed,
      successRate: Math.round((passed / Math.max(taskResults.length, 1)) * 10000) / 10000,
      stepsTotal: taskResults.reduce((sum, row) => sum + row.steps + row.verifySteps, 0),
      stepsPassed: taskResults.reduce((sum, row) => sum + row.stepsPassed + row.verifyPassed, 0),
    }

    let firstRun: Record<string, any> | null = null
    try {
      const previous = JSON.parse(await readFile(proofJsonPath, 'utf8')) as { firstRun?: Record<string, any> }
      firstRun = previous.firstRun ?? null
    } catch {
      firstRun = null
    }
    const current = {
      generatedAt: new Date().toISOString(),
      sha256: expectedSha,
      metrics,
      taskSummary,
      tasks: taskResults,
    }
    if (!firstRun) firstRun = current
    const output = {
      version: 1,
      role: 'blind-set',
      source: 'scripts/agent-ux-r221-blind-queries.json',
      sha256: expectedSha,
      frozenAt: '2026-12-18',
      note: file.note,
      method: file.method,
      firstRun,
      metrics,
      taskSummary,
      tasks: taskResults,
    }
    await mkdir(proofDir, { recursive: true })
    await writeFile(proofJsonPath, `${JSON.stringify(output, null, 2)}\n`)

    const md = [
      '# R221 / G7 frozen blind set — first run',
      '',
      `Source: \`scripts/agent-ux-r221-blind-queries.json\` (SHA-256 \`${expectedSha}\`).`,
      '',
      '## First run (blind baseline)',
      '',
      ...metricsBlock(metrics),
      `Task scenarios: ${passed}/${taskResults.length} passed (task success ${taskSummary.successRate.toFixed(3)}); steps ${taskSummary.stepsPassed}/${taskSummary.stepsTotal}.`,
      '',
      '| Task | Lang | Profile | Difficulty | Steps ok | Verify ok | Pass | Problems |',
      '| --- | --- | --- | --- | ---: | ---: | --- | --- |',
      ...taskResults.map(
        (row) =>
          `| ${row.id} | ${row.lang} | ${row.profile} | ${row.difficulty} | ${row.stepsPassed}/${row.steps} | ${row.verifyPassed}/${row.verifySteps} | ${row.pass ? 'yes' : 'no'} | ${row.problems.length > 0 ? row.problems.join('; ').replace(/\|/g, '\\|') : '—'} |`,
      ),
      '',
      '## First-run search misses',
      '',
      '| ID | Lang | Kind | Query | Expected | Rank | Predicted |',
      '| --- | --- | --- | --- | --- | ---: | --- |',
      ...(metrics.misses.length === 0
        ? ['| — | — | — | no misses | — | — | — |']
        : metrics.misses.map(
            (miss) =>
              `| ${miss.id} | ${miss.lang} | ${miss.kind} | ${miss.query.replace(/\|/g, '\\|')} | ${miss.expected.join(', ')} | ${miss.rank ?? '—'} | ${miss.predicted.slice(0, 3).join(', ')} |`,
          )),
      '',
    ]
    await writeFile(proofMdPath, `${md.join('\n')}\n`)

    console.log(
      `R221 BLIND: queries=${metrics.total} top1=${metrics.top1.toFixed(3)} top3=${metrics.top3.toFixed(3)} mrr=${metrics.mrr.toFixed(3)} noTool=${metrics.noToolCorrect}/${metrics.noToolTotal} misses=${metrics.misses.length}`,
    )
    console.log(
      `R221 TASKS: passed=${passed}/${taskResults.length} success=${taskSummary.successRate.toFixed(3)} steps=${taskSummary.stepsPassed}/${taskSummary.stepsTotal}`,
    )
    for (const row of taskResults) {
      console.log(`TASK ${row.id} [${row.pass ? 'PASS' : 'FAIL'}]: steps=${row.stepsPassed}/${row.steps} verify=${row.verifyPassed}/${row.verifySteps}${row.problems.length ? ` problems=${row.problems.join('; ')}` : ''}`)
    }
  } finally {
    await stopBackground()
    await new Promise<void>((done) => server.close(() => done()))
    await rm(home, { recursive: true, force: true })
  }
}

main().catch((error) => {
  console.error(error)
  process.exit(1)
})
