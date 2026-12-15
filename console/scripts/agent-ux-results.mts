#!/usr/bin/env tsx
/**
 * R3 results benchmark: compact vs full response tokens for 11 read/list tools
 * on representative seeded data, plus trace metrics (time, errors, throttling)
 * per tool from the existing trace store. No new infrastructure: the script
 * starts the real app, seeds through real tools/HTTP, calls MCP tools/call, and
 * prints/saves `docs/proof-agent-ux/results.{md,json}`.
 *
 * Run from console/:
 *   npx tsx scripts/agent-ux-results.mts
 */
import { execFileSync } from 'node:child_process'
import { createServer } from 'node:http'
import { mkdir, rm, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

import { config } from '../agent-env-mcp-server/src/config.js'
import type { Config } from '../agent-env-mcp-server/src/config.js'

const consoleRoot = join(dirname(fileURLToPath(import.meta.url)), '..')
const proofDir = join(consoleRoot, 'docs/proof-agent-ux')
const MODERN = '2026-07-28'

function homeConfig(home: string, repoDir: string, githubApi: string): Config {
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
    githubApi,
    githubToken: 'bench-fake-token',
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

function tokens(chars: number): number {
  return Math.ceil(chars / 4)
}

function pct(before: number, after: number): number {
  if (before <= 0) return 0
  return Math.round((1 - after / before) * 1000) / 10
}

interface Measurement {
  tool: string
  calls: number
  compactChars: number
  fullChars: number
  compactTokens: number
  fullTokens: number
  savedTokens: number
  reductionPct: number
  note: string
}

async function main(): Promise<void> {
  const stamp = Date.now()
  const home = join('/tmp', `agent-ux-results-bench-${stamp}`)
  const repoDir = join(home, 'repo')
  await mkdir(repoDir, { recursive: true })
  await mkdir(join(home, 'test-runs'), { recursive: true })

  execFileSync('git', ['init', '-b', 'feature/r3', repoDir], { stdio: 'ignore' })
  execFileSync('git', ['-C', repoDir, 'config', 'user.email', 'bench@example.invalid'])
  execFileSync('git', ['-C', repoDir, 'config', 'user.name', 'Bench'])
  execFileSync('git', ['-C', repoDir, 'remote', 'add', 'origin', 'https://github.com/example/demo.git'])
  await writeFile(join(repoDir, 'README.md'), '# benchmark fixture\n')

  const checkNames = Array.from({ length: 24 }, (_, i) => `ci/check-${String(i + 1).padStart(2, '0')}`)
  const fakeGithub = createServer((req, res) => {
    const url = new URL(req.url ?? '/', 'http://127.0.0.1')
    const path = url.pathname
    res.setHeader('Content-Type', 'application/json')
    const send = (status: number, body: unknown) => {
      res.statusCode = status
      res.end(JSON.stringify(body))
    }
    if (path === '/repos/example/demo/pulls/7') {
      send(200, {
        number: 7,
        html_url: 'https://github.com/example/demo/pull/7',
        title: 'R3 benchmark pull request with a representative title',
        state: 'open',
        merged: false,
        draft: false,
        mergeable: true,
        mergeable_state: 'clean',
        head: { ref: 'feature/r3', sha: 'abc123def4567890' },
        base: { ref: 'main' },
        created_at: '2026-12-01T10:00:00Z',
        updated_at: '2026-12-15T12:30:00Z',
      })
      return
    }
    if (path === '/repos/example/demo/pulls/7/reviews') {
      send(
        200,
        Array.from({ length: 10 }, (_, i) => ({
          user: { login: `reviewer-${i + 1}` },
          state: i < 7 ? 'APPROVED' : 'CHANGES_REQUESTED',
        })),
      )
      return
    }
    if (path === '/repos/example/demo/pulls/7/commits') {
      send(
        200,
        Array.from({ length: 6 }, (_, i) => ({
          sha: `commit-${i + 1}`,
          commit: {
            message: `Representative commit ${i + 1}\n\nLong body line for the benchmark fixture.`,
            author: { date: `2026-12-${String(10 + i).padStart(2, '0')}T10:00:00Z`, name: `Author ${i + 1}` },
          },
        })),
      )
      return
    }
    if (path === '/repos/example/demo/commits/abc123def4567890/check-runs') {
      send(200, {
        check_runs: checkNames.map((name, i) => ({
          name,
          status: 'completed',
          conclusion: i % 5 === 0 ? 'failure' : 'success',
          details_url: `https://github.com/example/demo/actions/runs/${1000 + i}`,
          html_url: `https://github.com/example/demo/actions/runs/${1000 + i}`,
        })),
      })
      return
    }
    if (path === '/repos/example/demo/commits/abc123def4567890/status') {
      send(200, {
        statuses: Array.from({ length: 8 }, (_, i) => ({
          context: `legacy/status-${i + 1}`,
          state: i === 0 ? 'failure' : 'success',
          target_url: `https://ci.example.invalid/build/${i + 1}`,
        })),
      })
      return
    }
    send(404, { message: `not found: ${path}` })
  })
  const fakePort = await new Promise<number>((resolve, reject) => {
    fakeGithub.once('error', reject)
    fakeGithub.listen(0, '127.0.0.1', () => {
      const addr = fakeGithub.address()
      if (addr && typeof addr === 'object') resolve(addr.port)
      else reject(new Error('fake GitHub did not bind'))
    })
  })
  const fakeApi = `http://127.0.0.1:${fakePort}`

  const { createMcpAioApp } = await import('../server.js')
  const { app, stopBackground } = await createMcpAioApp(homeConfig(home, repoDir, fakeApi), { disableScheduler: true })
  const server = app.listen(0, '127.0.0.1')
  await new Promise<void>((done) => server.once('listening', () => done()))
  const address = server.address()
  if (!address || typeof address !== 'object') throw new Error('the app did not bind a port')
  const base = `http://127.0.0.1:${address.port}`

  try {
    const claim = await fetch(`${base}/api/auth/claim`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ passcode: 'agent-ux-results-bench-password' }),
    })
    const { sessionToken } = (await claim.json()) as { sessionToken: string }
    const minted = await fetch(`${base}/api/tokens`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${sessionToken}` },
      body: JSON.stringify({
        label: 'agent-ux-results-bench',
        role: 'admin',
        scopes: ['mcp:call', 'memory:read', 'memory:write', 'traces:read', 'agents:write'],
      }),
    })
    const mintedBody = (await minted.json()) as { token?: string; error?: string }
    if (!mintedBody.token) throw new Error(`token mint failed: ${mintedBody.error}`)
    const token = mintedBody.token

    let rpcId = 0
    const call = async (
      name: string,
      args: Record<string, unknown>,
      opts: { modern?: boolean } = {},
    ): Promise<{ isError: boolean; text: string; json: Record<string, any>; result: Record<string, any> }> => {
      const modern = opts.modern !== false
      const headers: Record<string, string> = {
        'Content-Type': 'application/json',
        Accept: 'application/json, text/event-stream',
        Authorization: `Bearer ${token}`,
      }
      const params: Record<string, unknown> = { name, arguments: args }
      if (modern) {
        headers['MCP-Protocol-Version'] = MODERN
        headers['Mcp-Method'] = 'tools/call'
        headers['Mcp-Name'] = name
        if (typeof args.group === 'string') headers['Mcp-Param-Group'] = args.group
        params._meta = {
          'io.modelcontextprotocol/protocolVersion': MODERN,
          'io.modelcontextprotocol/clientInfo': { name: 'agent-ux-results-bench', version: '1.0.0' },
          'io.modelcontextprotocol/clientCapabilities': {},
        }
      }
      const response = await fetch(`${base}/mcp?profile=full`, {
        method: 'POST',
        headers,
        body: JSON.stringify({ jsonrpc: '2.0', id: ++rpcId, method: 'tools/call', params }),
      })
      const raw = await response.text()
      const payload = payloadOf(response.headers.get('content-type') ?? '', raw)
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
      return { isError: Boolean(result.isError), text, json, result }
    }

    const seedCall = async (name: string, args: Record<string, unknown>): Promise<void> => {
      const res = await call(name, args)
      if (res.isError) throw new Error(`seed ${name} failed: ${res.text.slice(0, 400)}`)
    }

    // Seed representative data through the real tools.
    for (let i = 0; i < 20; i += 1) {
      await seedCall('memory_set', {
        key: `bench/note-${String(i + 1).padStart(2, '0')}`,
        value: `Representative memory note ${i + 1}. ${'Detailed architecture context. '.repeat(24)}`,
        tags: ['benchmark', 'architecture', `topic-${i % 4}`],
      })
    }
    for (let i = 0; i < 20; i += 1) {
      await seedCall('task_add', {
        title: `Benchmark task ${i + 1}: validate compact results for a read tool`,
        note: `Task note ${i + 1}. ${'Context and acceptance details. '.repeat(8)}`,
        status: i % 3 === 0 ? 'doing' : 'todo',
      })
    }
    for (let i = 0; i < 12; i += 1) {
      await seedCall('goal_create', {
        title: `Benchmark goal ${i + 1}`,
        objective: `Keep response tokens low while preserving decisions. ${'Detailed objective text. '.repeat(12)}`,
        priority: i % 2 === 0 ? 'high' : 'medium',
        tags: ['benchmark', 'r3', `goal-${i % 3}`],
        criteria: Array.from({ length: 4 }, (_, c) => ({
          title: `Criterion ${c + 1} for goal ${i + 1}`,
          kind: 'manual',
          target: `bench/criterion-${i}-${c}`,
        })),
      })
    }
    for (let i = 0; i < 6; i += 1) {
      await seedCall('agent_create', {
        name: `bench-agent-${i + 1}`,
        role: `Benchmark reviewer ${i + 1}`,
        description: 'Representative agent registered for the results benchmark.',
        allowedGroups: ['memory', 'tasks'],
        maxTasksPerDay: 20,
      })
    }
    for (let i = 0; i < 20; i += 1) {
      await seedCall('outcome_record', {
        source: 'benchmark',
        kind: 'review',
        outcome: i % 4 === 0 ? 'failed' : 'success',
        project: 'console',
        note: `Benchmark outcome ${i + 1} with evidence and a representative note.`,
        evidence: {
          summary: `Evidence ${i + 1}: ${'details '.repeat(20)}`,
          url: `https://example.invalid/runs/${i + 1}`,
          files: [`src/file-${i}.ts`, `tests/file-${i}.test.ts`],
        },
      })
    }
    await writeFile(
      join(home, 'test-runs', 'last.json'),
      JSON.stringify({
        version: 1,
        runId: 'bench-run-001',
        at: new Date().toISOString(),
        cwd: repoDir,
        runner: 'vitest',
        ok: false,
        timedOut: false,
        exitCode: 1,
        summary: { total: 120, passed: 108, failed: 12, skipped: 0 },
        failures: Array.from({ length: 12 }, (_, i) => ({
          test: `suite ${i + 1} > rejects invalid input for case ${i + 1}`,
          file: `tests/suite-${i + 1}.test.ts`,
          line: 20 + i,
          message: `Expected compact output ${i + 1}. ${'Stack detail line. '.repeat(10)}`,
        })),
        outputTail: 'FAIL tests output tail\n'.repeat(80),
      }),
    )

    // Orchestrator project and peer reviews through the existing HTTP API.
    const post = async (path: string, body: unknown): Promise<Record<string, any>> => {
      const res = await fetch(`${base}${path}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${sessionToken}` },
        body: JSON.stringify(body),
      })
      const json = (await res.json()) as Record<string, any>
      if (!res.ok) throw new Error(`POST ${path} failed: ${JSON.stringify(json).slice(0, 300)}`)
      return json
    }
    const projectBody = await post('/api/orchestrator/projects', {
      name: 'R3 results benchmark project',
      goal: 'Measure compact and full payloads for orchestrator_list_task_plans.',
      status: 'active',
    })
    const projectId = String(projectBody.project?.id ?? '')
    for (let i = 0; i < 8; i += 1) {
      await post(`/api/orchestrator/projects/${projectId}/peer-reviews`, {
        authorAgentId: `bench-agent-${(i % 6) + 1}`,
        authorAgentName: `Bench Agent ${(i % 6) + 1}`,
        authorRole: 'reviewer',
        planTitle: `Benchmark task plan ${i + 1}`,
        planSummary: `Representative plan summary ${i + 1}. ${'Plan detail text. '.repeat(14)}`,
        proposedSteps: Array.from({ length: 4 }, (_, s) => ({
          stepNumber: s + 1,
          action: `Execute benchmark step ${s + 1} for plan ${i + 1}`,
          toolName: 'memory_list',
          targetPath: `src/bench/plan-${i + 1}/step-${s + 1}.ts`,
          expectedOutcome: 'Compact rows validated against the full payload.',
        })),
        targetPaths: [`src/bench/plan-${i + 1}/a.ts`, `src/bench/plan-${i + 1}/b.ts`],
        requiredToolGroups: ['memory', 'files'],
      })
    }

    const pairs: Array<{
      tool: string
      args: Record<string, unknown>
      note: string
    }> = [
      { tool: 'tool_search', args: { query: 'memory note list', limit: 10 }, note: '10 matches' },
      { tool: 'memory_list', args: { prefix: 'bench/', limit: 20 }, note: '20 notes' },
      { tool: 'memory_search', args: { query: 'Representative', limit: 20 }, note: '20 hits' },
      { tool: 'task_list', args: { limit: 20 }, note: '20 tasks' },
      { tool: 'goal_list', args: { limit: 12 }, note: '12 goals' },
      { tool: 'agent_list', args: { limit: 6 }, note: '6 agents' },
      {
        tool: 'orchestrator_list_task_plans',
        args: { projectId, limit: 8 },
        note: '8 task plans',
      },
      { tool: 'test_failures', args: { limit: 12 }, note: '12 failures' },
      { tool: 'outcome_query', args: { limit: 20, includeTrend: false }, note: '20 outcomes' },
      { tool: 'pr_status', args: { number: 7 }, note: 'one PR' },
      { tool: 'pr_checks', args: { number: 7, limit: 30 }, note: '32 checks' },
    ]

    const measurements: Measurement[] = []
    for (const pair of pairs) {
      const full = await call(pair.tool, { ...pair.args, detail: 'full' })
      const compact = await call(pair.tool, { ...pair.args, detail: 'compact' })
      if (full.isError) throw new Error(`${pair.tool} full failed: ${full.text.slice(0, 400)}`)
      if (compact.isError) throw new Error(`${pair.tool} compact failed: ${compact.text.slice(0, 400)}`)
      const compactChars = compact.text.length
      const fullChars = full.text.length
      const compactTokens = tokens(compactChars)
      const fullTokens = tokens(fullChars)
      measurements.push({
        tool: pair.tool,
        calls: 1,
        compactChars,
        fullChars,
        compactTokens,
        fullTokens,
        savedTokens: Math.max(0, fullTokens - compactTokens),
        reductionPct: pct(fullChars, compactChars),
        note: pair.note,
      })
    }

    // Trace metrics from the existing store via /api/traces.
    const traceRes = await fetch(`${base}/api/traces?limit=1000`, {
      headers: { Authorization: `Bearer ${token}` },
    })
    const traceBody = (await traceRes.json()) as {
      events?: Array<{ tool?: string; status?: string; durationMs?: number; error?: string }>
      analysis?: {
        tools?: Array<{ tool: string; calls: number; errors: number; errorRate: number; p50Ms: number; p95Ms: number; tokens: number }>
      }
    }
    const events = traceBody.events ?? []
    const throttleEvents = new Map<string, number>()
    for (const event of events) {
      if (!event.tool || event.status !== 'error') continue
      if (/rate.?limit|throttl|429|too many requests/i.test(event.error ?? '')) {
        throttleEvents.set(event.tool, (throttleEvents.get(event.tool) ?? 0) + 1)
      }
    }
    const traceTools = (traceBody.analysis?.tools ?? []).sort((a, b) => b.calls - a.calls)
    const traceRows = traceTools.filter((row) => pairs.some((p) => p.tool === row.tool))

    const totalCompact = measurements.reduce((sum, m) => sum + m.compactTokens, 0)
    const totalFull = measurements.reduce((sum, m) => sum + m.fullTokens, 0)
    const totalSaving = totalFull - totalCompact
    const totalReduction = pct(totalFull, totalCompact)

    const payload = {
      generatedAt: new Date().toISOString(),
      version: config.version,
      method: {
        tokenEstimate: 'ceil(UTF-8 text chars / 4)',
        detailDefault: 'compact',
        detailFull: 'full',
        data: 'seeded representative fixtures through real MCP tools/HTTP; PR tools use a local fake GitHub API and real git repo',
      },
      totals: {
        tools: measurements.length,
        compactTokens: totalCompact,
        fullTokens: totalFull,
        savedTokens: totalSaving,
        reductionPct: totalReduction,
      },
      tools: measurements,
      trace: {
        window: 'session of this benchmark run',
        source: 'existing TraceStore analysis via GET /api/traces',
        totals: traceBody.analysis?.tools
          ? {
              calls: traceTools.reduce((sum, row) => sum + row.calls, 0),
              errors: traceTools.reduce((sum, row) => sum + row.errors, 0),
              throttled: [...throttleEvents.values()].reduce((sum, n) => sum + n, 0),
            }
          : null,
        perTool: traceRows.map((row) => ({
          tool: row.tool,
          calls: row.calls,
          errors: row.errors,
          errorRate: row.errorRate,
          p50Ms: row.p50Ms,
          p95Ms: row.p95Ms,
          tokens: row.tokens,
          throttled: throttleEvents.get(row.tool) ?? 0,
        })),
      },
    }

    const md = [
      '# R3 results and errors proof',
      '',
      `Generated: ${payload.generatedAt} · version ${config.version}`,
      '',
      'Token estimate: `ceil(chars / 4)`. Each tool was called twice on the same seeded data: once with the default `detail: "compact"` and once with `detail: "full"`.',
      '',
      '## Token reduction (compact default vs full)',
      '',
      '| Tool | Fixture | Compact chars | Full chars | Compact tokens | Full tokens | Saved tokens | Reduction |',
      '| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: |',
      ...measurements.map(
        (m) =>
          `| \`${m.tool}\` | ${m.note} | ${m.compactChars} | ${m.fullChars} | ${m.compactTokens} | ${m.fullTokens} | ${m.savedTokens} | ${m.reductionPct.toFixed(1)}% |`,
      ),
      `| **Total (all measured tools)** | — | — | — | **${totalCompact}** | **${totalFull}** | **${totalSaving}** | **${totalReduction.toFixed(1)}%** |`,
      '',
      'Full payloads remain available with `detail: "full"`; compact is the default and keeps stable ids plus the decision fields (name/title/status). List tools also accept `cursor` and `limit` and return a top-level `nextCursor` (`null` on the last page) plus one shared `pagination` object; legacy `offset` and `limit` calls still work.',
      '',
      '## Trace metrics from the existing trace store',
      '',
      'Source: existing `TraceStore` analysis via `GET /api/traces` after the benchmark calls. Duration is in milliseconds; throttling counts error events whose message mentions rate limit/throttling/429.',
      '',
      '| Tool | Calls | Errors | Error rate | p50 ms | p95 ms | Throttled | Trace tokens |',
      '| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |',
      ...traceRows.map(
        (row) =>
          `| \`${row.tool}\` | ${row.calls} | ${row.errors} | ${(row.errorRate * 100).toFixed(1)}% | ${row.p50Ms} | ${row.p95Ms} | ${throttleEvents.get(row.tool) ?? 0} | ${row.tokens} |`,
      ),
      '',
      '## Notes',
      '',
      '- No tool side effects changed for irreversible actions; the irreversible guard and MRTR confirmation path are untouched.',
      '- Errors keep existing codes and now carry a `hint` with a repair step; validation errors name the field, type and allowed values.',
      '- Elicitation returns an `input_required` form for one missing read parameter (`memory_get.key`, `fs_read.path`, `goal_get.goalId`, `handover_read.id`, `skill_read.name`); clients without the capability get the old error with a hint.',
      '',
    ].join('\n')

    await mkdir(proofDir, { recursive: true })
    await writeFile(join(proofDir, 'results.json'), `${JSON.stringify(payload, null, 2)}\n`)
    await writeFile(join(proofDir, 'results.md'), md)

    console.log(
      `PASS results benchmark: ${measurements.length} measured tools, compact=${totalCompact} tokens, full=${totalFull} tokens, saved=${totalSaving} (${totalReduction.toFixed(1)}%)`,
    )
    for (const m of measurements) {
      console.log(
        `  ${m.tool}: ${m.fullTokens} -> ${m.compactTokens} tokens (${m.reductionPct.toFixed(1)}%)`,
      )
    }
  } finally {
    await stopBackground()
    server.closeAllConnections?.()
    await new Promise<void>((done) => server.close(() => done()))
    fakeGithub.closeAllConnections?.()
    await new Promise<void>((done) => fakeGithub.close(() => done()))
    await rm(home, { recursive: true, force: true })
  }
}

main().catch((error) => {
  console.error(error)
  process.exit(1)
})
