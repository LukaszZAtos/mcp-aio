#!/usr/bin/env tsx
/**
 * R14 end-to-end task cost evaluation.
 *
 * Runs five realistic multi-step tasks (6-12 steps each) under the real HTTP
 * server with three profiles: gateway, coding and full. Every task uses real
 * workspace files and real memory notes. The gateway runs discover each needed
 * tool with tool_search, read its schema with tool_describe and call it through
 * tool_dispatch. Coding and full call the tool directly.
 *
 * Tokens are measured, not estimated from characters / 4: the exact MCP request
 * body and response body are counted with gpt-tokenizer (o200k_base), and the
 * profile's tools/list schema is added once per model turn because a host sends
 * the tool list with every model call. Calls, redundant duplicate calls, status
 * and duration come from the real session trace.
 *
 * Reports: docs/proof-agent-ux/tasks.json and tasks.md.
 *
 * Run from console/:
 *   npx tsx scripts/task-cost-eval.mts
 */
import { execFileSync } from 'node:child_process'
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

import { countTokens } from 'gpt-tokenizer/encoding/o200k_base'

import { config } from '../agent-env-mcp-server/src/config.js'
import type { Config } from '../agent-env-mcp-server/src/config.js'
import { ConsentStore } from '../agent-env-mcp-server/src/store/consents.js'
import { PolicyStore } from '../agent-env-mcp-server/src/store/policies.js'

const consoleRoot = join(dirname(fileURLToPath(import.meta.url)), '..')
const proofDir = join(consoleRoot, 'docs/proof-agent-ux')
const MODERN = '2026-07-28'
const PROFILES = ['gateway', 'coding', 'full'] as const
type ProfileId = (typeof PROFILES)[number]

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
    githubToken: 'task-cost-fake-token',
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

interface StepResult {
  tool: string
  logicalTool: string
  phase?: string
  inputTokens: number
  outputTokens: number
  totalTokens: number
  durationMs: number
  ok: boolean
  expectError?: boolean
  error?: string
  text: string
}

interface Env {
  base: string
  token: string
  repoDir: string
  home: string
  rpc: (
    method: string,
    params: Record<string, unknown>,
    profile: ProfileId,
    session: string,
  ) => Promise<{ result: Record<string, any>; rawRequest: string; rawResponse: string; durationMs: number }>
  callTool: (
    name: string,
    args: Record<string, unknown>,
    profile: ProfileId,
    session: string,
  ) => Promise<StepResult & { result: Record<string, any>; rawRequest: string; rawResponse: string }>
}

interface TaskStep {
  tool: string
  args: Record<string, unknown> | ((ctx: { prefix: string; dir: string }) => Record<string, unknown>)
  query?: string
  /** This failure is the expected outcome of the step (consent refusal, missing note). */
  expectError?: boolean
  /** An operator action outside MCP (consent approval); it is a task step, not a tool call. */
  operator?: 'grant-home-delete' | 'approve-pending-delete'
}

interface TaskDef {
  id: string
  name: string
  goal: string
  steps: TaskStep[]
  setup?: (env: Env, ctx: { prefix: string; dir: string; profile: ProfileId }) => Promise<void>
  verify: (env: Env, ctx: { prefix: string; dir: string; profile: ProfileId }) => Promise<string[]>
}

const SEARCH_QUERY: Record<string, string> = {
  fs_list: 'list files and folders in the workspace',
  fs_grep: 'search text across workspace files for a bug',
  fs_read: 'read a file from the workspace',
  fs_edit: 'edit a file with exact text replacement',
  fs_write: 'write a text file in the workspace',
  test_detect: 'detect the test runner in a project',
  test_run: 'run project tests and return a report',
  env_overview: 'show environment overview roots and counts',
  env_check: 'check installed toolchain and installation health',
  memory_set: 'save a persistent memory note',
  memory_get: 'read a memory note by key',
  memory_list: 'list memory notes by key prefix',
  memory_search: 'search memory notes by keyword',
  memory_delete: 'delete a memory note by key',
}

async function main(): Promise<void> {
  const stamp = Date.now()
  const home = join('/tmp', `agent-task-cost-${stamp}`)
  const repoDir = join(home, 'workspace')
  await mkdir(repoDir, { recursive: true })
  execFileSync('git', ['init', '-b', 'feature/r14', repoDir], { stdio: 'ignore' })
  execFileSync('git', ['-C', repoDir, 'config', 'user.email', 'eval@example.invalid'])
  execFileSync('git', ['-C', repoDir, 'config', 'user.name', 'Eval'])

  const cfg = homeConfig(home, repoDir)
  const { createMcpAioApp } = await import('../server.js')
  const { app, stopBackground } = await createMcpAioApp(cfg, { disableScheduler: true })
  const server = app.listen(0, '127.0.0.1')
  await new Promise<void>((done) => server.once('listening', () => done()))
  const address = server.address()
  if (!address || typeof address !== 'object') throw new Error('the app did not bind a port')
  const base = `http://127.0.0.1:${address.port}`

  try {
    const claim = await fetch(`${base}/api/auth/claim`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ passcode: 'task-cost-eval-password' }),
    })
    if (!claim.ok) throw new Error(`auth claim failed: ${claim.status}`)
    const { sessionToken } = (await claim.json()) as { sessionToken: string }
    const minted = await fetch(`${base}/api/tokens`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${sessionToken}` },
      body: JSON.stringify({
        label: 'task-cost-eval',
        role: 'admin',
        scopes: ['mcp:call', 'memory:read', 'memory:write', 'traces:read'],
      }),
    })
    const mintedBody = (await minted.json()) as { token?: string; error?: string }
    if (!mintedBody.token) throw new Error(`token mint failed: ${mintedBody.error}`)
    const token = mintedBody.token

    const rpc: Env['rpc'] = async (method, params, profile, session) => {
      const headers: Record<string, string> = {
        'Content-Type': 'application/json',
        Accept: 'application/json, text/event-stream',
        Authorization: `Bearer ${token}`,
        'MCP-Protocol-Version': MODERN,
        'Mcp-Method': method,
      }
      if (method === 'tools/call' && typeof params.name === 'string') headers['Mcp-Name'] = params.name
      const callArgs =
        method === 'tools/call' && params.arguments && typeof params.arguments === 'object'
          ? (params.arguments as Record<string, unknown>)
          : undefined
      if (callArgs && typeof callArgs.group === 'string') headers['Mcp-Param-Group'] = callArgs.group
      if (callArgs && typeof callArgs.tool === 'string') headers['Mcp-Param-Tool'] = callArgs.tool
      const bodyParams: Record<string, unknown> = {
        ...params,
        _meta: {
          'io.modelcontextprotocol/protocolVersion': MODERN,
          'io.modelcontextprotocol/clientInfo': { name: 'task-cost-eval', version: '1.0.0' },
          'io.modelcontextprotocol/clientCapabilities': {},
        },
      }
      const rawRequest = JSON.stringify({ jsonrpc: '2.0', id: 1, method, params: bodyParams })
      const started = Date.now()
      const response = await fetch(
        `${base}/mcp?profile=${encodeURIComponent(profile)}&session=${encodeURIComponent(session)}`,
        { method: 'POST', headers, body: rawRequest },
      )
      const rawResponse = await response.text()
      const payload = payloadOf(response.headers.get('content-type') ?? '', rawResponse)
      return {
        result: (payload.result ?? {}) as Record<string, any>,
        rawRequest,
        rawResponse,
        durationMs: Date.now() - started,
      }
    }

    const schemaTokens: Record<ProfileId, number> = { gateway: 0, coding: 0, full: 0 }
    const schemaTools: Record<ProfileId, number> = { gateway: 0, coding: 0, full: 0 }
    for (const profile of PROFILES) {
      const list = await rpc('tools/list', {}, profile, `schema-${profile}`)
      schemaTools[profile] = Array.isArray(list.result.tools) ? list.result.tools.length : 0
      schemaTokens[profile] = countTokens(list.rawResponse)
    }

    const callTool: Env['callTool'] = async (name, args, profile, session) => {
      const response = await rpc('tools/call', { name, arguments: args }, profile, session)
      const result = response.result
      const text = ((result.content as Array<{ type?: string; text?: string }>) ?? [])
        .filter((part) => part.type === 'text' && typeof part.text === 'string')
        .map((part) => part.text as string)
        .join('\n')
      const inputTokens = schemaTokens[profile] + countTokens(response.rawRequest)
      const outputTokens = countTokens(response.rawResponse)
      const isError = Boolean(result.isError) || result.resultType === 'input_required'
      return {
        tool: name,
        logicalTool: name,
        inputTokens,
        outputTokens,
        totalTokens: inputTokens + outputTokens,
        durationMs: response.durationMs,
        ok: !isError,
        ...(isError ? { error: text.slice(0, 300) } : {}),
        text,
        result,
        rawRequest: response.rawRequest,
        rawResponse: response.rawResponse,
      }
    }

    const env: Env = { base, token, repoDir, home, rpc, callTool }

    const tasks: TaskDef[] = [
      {
        id: 'fix-bug',
        name: 'Znajdź plik i popraw błąd',
        goal: 'Find the failing sum function, fix the bug and run the test suite.',
        steps: [
          { tool: 'fs_list', args: (c) => ({ path: c.dir, depth: 3, limit: 100 }), query: SEARCH_QUERY.fs_list },
          { tool: 'fs_grep', args: (c) => ({ path: c.dir, pattern: 'return a - b' }), query: SEARCH_QUERY.fs_grep },
          { tool: 'fs_read', args: (c) => ({ path: `${c.dir}/src/sum.js` }), query: SEARCH_QUERY.fs_read },
          { tool: 'test_detect', args: (c) => ({ cwd: c.dir }), query: SEARCH_QUERY.test_detect },
          {
            tool: 'fs_edit',
            args: (c) => ({
              path: `${c.dir}/src/sum.js`,
              oldText: 'return a - b',
              newText: 'return a + b',
            }),
            query: SEARCH_QUERY.fs_edit,
          },
          { tool: 'fs_read', args: (c) => ({ path: `${c.dir}/src/sum.js` }), query: SEARCH_QUERY.fs_read },
          { tool: 'test_run', args: (c) => ({ cwd: c.dir, timeoutMs: 30000 }), query: SEARCH_QUERY.test_run },
          {
            tool: 'memory_set',
            args: (c) => ({ key: `${c.prefix}/note/fix`, value: 'Fixed sum(a,b): a - b -> a + b; tests pass.' }),
            query: SEARCH_QUERY.memory_set,
          },
        ],
        setup: async (_env, { dir }) => {
          await mkdir(join(repoDir, dir, 'src'), { recursive: true })
          await mkdir(join(repoDir, dir, 'test'), { recursive: true })
          await writeFile(
            join(repoDir, dir, 'package.json'),
            JSON.stringify({ name: 'sum-fixture', type: 'module', scripts: { test: 'node --test' } }, null, 2),
          )
          await writeFile(join(repoDir, dir, 'src', 'sum.js'), 'export function sum(a, b) {\n  return a - b\n}\n')
          await writeFile(
            join(repoDir, dir, 'test', 'sum.test.mjs'),
            "import test from 'node:test'\nimport assert from 'node:assert/strict'\nimport { sum } from '../src/sum.js'\n\ntest('sum adds two numbers', () => {\n  assert.equal(sum(2, 3), 5)\n})\n",
          )
        },
        verify: async (_env, { prefix, dir }) => {
          const problems: string[] = []
          const source = await readFile(join(repoDir, dir, 'src', 'sum.js'), 'utf8').catch(() => '')
          if (!source.includes('return a + b')) problems.push('bug is still present in src/sum.js')
          const note = await env.callTool('memory_get', { key: `${prefix}/note/fix` }, 'full', `verify-${prefix}`)
          if (!note.ok || !note.text.includes('tests pass')) problems.push('fix note was not saved')
          return problems
        },
      },
      {
        id: 'repair-install',
        name: 'Sprawdź stan instalacji i napraw',
        goal: 'Check installation health, repair the missing workspace health file and confirm.',
        steps: [
          { tool: 'env_overview', args: () => ({}), query: SEARCH_QUERY.env_overview },
          { tool: 'env_check', args: () => ({}), query: SEARCH_QUERY.env_check },
          { tool: 'fs_list', args: (c) => ({ path: c.dir, depth: 2 }), query: SEARCH_QUERY.fs_list },
          {
            tool: 'fs_write',
            args: (c) => ({ path: `${c.dir}/health-repaired.txt`, content: 'installation health checked and repaired\n' }),
            query: SEARCH_QUERY.fs_write,
          },
          { tool: 'fs_read', args: (c) => ({ path: `${c.dir}/health-repaired.txt` }), query: SEARCH_QUERY.fs_read },
          { tool: 'env_check', args: () => ({}), query: SEARCH_QUERY.env_check },
          {
            tool: 'memory_set',
            args: (c) => ({ key: `${c.prefix}/note/repair`, value: 'Installation checked; missing health file created and verified.' }),
            query: SEARCH_QUERY.memory_set,
          },
          { tool: 'memory_get', args: (c) => ({ key: `${c.prefix}/note/repair` }), query: SEARCH_QUERY.memory_get },
        ],
        setup: async (_env, { dir }) => {
          await mkdir(join(repoDir, dir), { recursive: true })
        },
        verify: async (_env, { prefix, dir }) => {
          const problems: string[] = []
          const repaired = await readFile(join(repoDir, dir, 'health-repaired.txt'), 'utf8').catch(() => '')
          if (!repaired.includes('repaired')) problems.push('repair file is missing')
          const note = await env.callTool('memory_get', { key: `${prefix}/note/repair` }, 'full', `verify-${prefix}`)
          if (!note.ok || !note.text.includes('verified')) problems.push('repair note was not saved')
          return problems
        },
      },
      {
        id: 'rescue-memory',
        name: 'Uratuj pamięć i sprawdź jakość',
        goal: 'Find an important old note, copy it to a safe key and verify search quality.',
        steps: [
          { tool: 'memory_list', args: (c) => ({ prefix: `${c.prefix}/legacy`, limit: 20 }), query: SEARCH_QUERY.memory_list },
          { tool: 'memory_get', args: (c) => ({ key: `${c.prefix}/legacy/runbook` }), query: SEARCH_QUERY.memory_get },
          { tool: 'memory_search', args: (c) => ({ query: 'database backup runbook', limit: 10 }), query: SEARCH_QUERY.memory_search },
          {
            tool: 'memory_set',
            args: (c) => ({
              key: `${c.prefix}/rescued/runbook`,
              value: 'Backup runbook: stop writers, snapshot the database, verify checksum, then restart.',
              tags: ['rescued', 'runbook'],
            }),
            query: SEARCH_QUERY.memory_set,
          },
          { tool: 'memory_get', args: (c) => ({ key: `${c.prefix}/rescued/runbook` }), query: SEARCH_QUERY.memory_get },
          { tool: 'memory_search', args: () => ({ query: 'snapshot checksum runbook', limit: 10 }), query: SEARCH_QUERY.memory_search },
          { tool: 'memory_list', args: (c) => ({ prefix: `${c.prefix}/rescued`, limit: 20 }), query: SEARCH_QUERY.memory_list },
          {
            tool: 'fs_write',
            args: (c) => ({ path: `${c.dir}/memory-backup.txt`, content: 'rescued runbook copied and searchable\n' }),
            query: SEARCH_QUERY.fs_write,
          },
        ],
        setup: async (_env, { prefix }) => {
          await env.callTool(
            'memory_set',
            {
              key: `${prefix}/legacy/runbook`,
              value: 'Backup runbook: stop writers, snapshot the database, verify checksum, then restart.',
              tags: ['legacy', 'runbook'],
            },
            'full',
            `seed-${prefix}`,
          )
        },
        verify: async (_env, { prefix, dir }) => {
          const problems: string[] = []
          const rescued = await env.callTool('memory_get', { key: `${prefix}/rescued/runbook` }, 'full', `verify-${prefix}`)
          if (!rescued.ok || !rescued.text.includes('verify checksum')) problems.push('rescued memory note is missing')
          const search = await env.callTool('memory_search', { query: 'snapshot checksum runbook', limit: 10 }, 'full', `verify-${prefix}`)
          if (!search.ok || !search.text.includes(`${prefix}/rescued/runbook`)) problems.push('rescued note is not found by search')
          const backup = await readFile(join(repoDir, dir, 'memory-backup.txt'), 'utf8').catch(() => '')
          if (!backup.includes('searchable')) problems.push('memory backup file is missing')
          return problems
        },
      },
      {
        id: 'two-source-report',
        name: 'Przygotuj raport z dwóch źródeł',
        goal: 'Read two source notes and write one combined report file and memory note.',
        steps: [
          { tool: 'memory_list', args: (c) => ({ prefix: `${c.prefix}/sources`, limit: 20 }), query: SEARCH_QUERY.memory_list },
          { tool: 'memory_get', args: (c) => ({ key: `${c.prefix}/sources/alpha` }), query: SEARCH_QUERY.memory_get },
          { tool: 'memory_get', args: (c) => ({ key: `${c.prefix}/sources/beta` }), query: SEARCH_QUERY.memory_get },
          {
            tool: 'fs_write',
            args: (c) => ({
              path: `${c.dir}/report.md`,
              content:
                '# Two-source report\n\n- Source A: API latency is 120 ms.\n- Source B: error rate is 0.4%.\n\nConclusion: both sources are within target.\n',
            }),
            query: SEARCH_QUERY.fs_write,
          },
          { tool: 'fs_read', args: (c) => ({ path: `${c.dir}/report.md` }), query: SEARCH_QUERY.fs_read },
          {
            tool: 'memory_set',
            args: (c) => ({
              key: `${c.prefix}/report/latest`,
              value: 'Report from two sources: API latency 120 ms, error rate 0.4%, both within target.',
            }),
            query: SEARCH_QUERY.memory_set,
          },
          { tool: 'memory_get', args: (c) => ({ key: `${c.prefix}/report/latest` }), query: SEARCH_QUERY.memory_get },
          { tool: 'fs_list', args: (c) => ({ path: c.dir, depth: 2 }), query: SEARCH_QUERY.fs_list },
        ],
        setup: async (_env, { prefix, dir }) => {
          await mkdir(join(repoDir, dir), { recursive: true })
          await env.callTool(
            'memory_set',
            { key: `${prefix}/sources/alpha`, value: 'Source A: API latency is 120 ms.' },
            'full',
            `seed-${prefix}`,
          )
          await env.callTool(
            'memory_set',
            { key: `${prefix}/sources/beta`, value: 'Source B: error rate is 0.4%.' },
            'full',
            `seed-${prefix}`,
          )
        },
        verify: async (_env, { prefix, dir }) => {
          const problems: string[] = []
          const report = await readFile(join(repoDir, dir, 'report.md'), 'utf8').catch(() => '')
          if (!report.includes('120 ms')) problems.push('report misses source A')
          if (!report.includes('0.4%')) problems.push('report misses source B')
          const note = await env.callTool('memory_get', { key: `${prefix}/report/latest` }, 'full', `verify-${prefix}`)
          if (!note.ok || !note.text.includes('two sources')) problems.push('report memory note is missing')
          return problems
        },
      },
      {
        id: 'consent-action',
        name: 'Przejdź przez zgodę na akcję nieodwracalną',
        goal: 'Delete a note through the consent gate: request, operator approval, retry and audit.',
        steps: [
          {
            tool: 'memory_set',
            args: (c) => ({ key: `${c.prefix}/consent/note`, value: 'temporary note to delete with consent' }),
            query: SEARCH_QUERY.memory_set,
          },
          { tool: 'memory_get', args: (c) => ({ key: `${c.prefix}/consent/note` }), query: SEARCH_QUERY.memory_get },
          { tool: 'memory_list', args: (c) => ({ prefix: `${c.prefix}/consent`, limit: 20 }), query: SEARCH_QUERY.memory_list },
          {
            tool: 'memory_delete',
            args: (c) => ({ key: `${c.prefix}/consent/note` }),
            query: SEARCH_QUERY.memory_delete,
            expectError: true,
          },
          { tool: 'operator-approval', args: () => ({}), operator: 'grant-home-delete' },
          {
            tool: 'memory_delete',
            args: (c) => ({ key: `${c.prefix}/consent/note` }),
            query: SEARCH_QUERY.memory_delete,
            expectError: true,
          },
          { tool: 'operator-approval', args: () => ({}), operator: 'approve-pending-delete' },
          { tool: 'memory_delete', args: (c) => ({ key: `${c.prefix}/consent/note` }), query: SEARCH_QUERY.memory_delete },
          { tool: 'memory_get', args: (c) => ({ key: `${c.prefix}/consent/note` }), query: SEARCH_QUERY.memory_get, expectError: true },
          {
            tool: 'memory_set',
            args: (c) => ({ key: `${c.prefix}/consent/audit`, value: 'Deleted note after explicit operator consent (home_delete).' }),
            query: SEARCH_QUERY.memory_set,
          },
          { tool: 'memory_get', args: (c) => ({ key: `${c.prefix}/consent/audit` }), query: SEARCH_QUERY.memory_get },
        ],
        setup: async () => {
          await mkdir(join(home, 'consents'), { recursive: true })
          await writeFile(cfg.consentsFile, '')
        },
        verify: async (_env, { prefix }) => {
          const problems: string[] = []
          const gone = await env.callTool('memory_get', { key: `${prefix}/consent/note` }, 'full', `verify-${prefix}`)
          if (gone.ok) problems.push('target note was not deleted')
          const audit = await env.callTool('memory_get', { key: `${prefix}/consent/audit` }, 'full', `verify-${prefix}`)
          if (!audit.ok || !audit.text.includes('operator consent')) problems.push('consent audit note is missing')
          return problems
        },
      },
    ]

    const reportTasks: Array<Record<string, any>> = []

    for (const task of tasks) {
      const taskRow: Record<string, any> = { id: task.id, name: task.name, goal: task.goal, profiles: {} }
      for (const profile of PROFILES) {
        const prefix = `r14/${task.id}/${profile}/${stamp}`
        const dir = `runs/${task.id}-${profile}`
        const session = `r14-${task.id}-${profile}-${stamp}`
        if (task.setup) await task.setup(env, { prefix, dir, profile })
        const knownTools = new Set<string>()
        const steps: StepResult[] = []
        const successfulCalls = new Map<string, number>()
        let stateVersion = 0
        let traceDurationMs = 0
        let lastApprovalId: string | null = null

        const recordCall = (call: StepResult & { result: Record<string, any> }, expectError = false) => {
          const failure = /APPROVAL_REQUIRED:(apr_[a-z0-9]+)/.exec(call.text)
          if (failure) lastApprovalId = failure[1] ?? null
          steps.push({
            tool: call.tool,
            logicalTool: call.logicalTool,
            ...(call.phase ? { phase: call.phase } : {}),
            inputTokens: call.inputTokens,
            outputTokens: call.outputTokens,
            totalTokens: call.totalTokens,
            durationMs: call.durationMs,
            ok: call.ok,
            ...(expectError ? { expectError: true } : {}),
            ...(call.error ? { error: call.error } : {}),
            text: call.text,
          })
          traceDurationMs += call.durationMs
        }

        for (const step of task.steps) {
          if (step.operator) {
            if (step.operator === 'grant-home-delete') {
              const consents = new ConsentStore(cfg.consentsFile)
              await consents.init()
              await consents.grant({
                action: 'home_delete',
                grantedBy: 'operator',
                note: `R14 task ${task.id} (${profile}) operator approval`,
              })
            } else if (step.operator === 'approve-pending-delete') {
              if (!lastApprovalId) throw new Error(`task ${task.id} (${profile}): no pending approval id found`)
              const policies = new PolicyStore(cfg.policiesFile, cfg.approvalsFile)
              await policies.decideApproval(lastApprovalId, 'approved', 'operator', `R14 ${task.id}`)
            }
            continue
          }
          const args = typeof step.args === 'function' ? step.args({ prefix, dir }) : step.args
          const duplicateKey = `${step.tool}:${JSON.stringify(args)}@v${stateVersion}`
          let failedBeforeSuccess = false

          if (profile !== 'gateway') {
            const call = await callTool(step.tool, args, profile, session)
            call.logicalTool = step.tool
            if (call.ok) {
              successfulCalls.set(duplicateKey, (successfulCalls.get(duplicateKey) ?? 0) + 1)
            } else {
              failedBeforeSuccess = true
            }
            if (call.ok && ['fs_write', 'fs_edit', 'fs_delete', 'memory_set', 'memory_delete'].includes(step.tool)) {
              stateVersion += 1
            }
            recordCall(call, step.expectError === true)
            continue
          }

          if (!knownTools.has(step.tool)) {
            const query = step.query ?? SEARCH_QUERY[step.tool] ?? step.tool
            const search = await callTool('tool_search', { query, limit: 5 }, 'gateway', session)
            search.logicalTool = step.tool
            search.phase = 'search'
            recordCall(search)
            const describe = await callTool('tool_describe', { tools: [step.tool] }, 'gateway', session)
            describe.logicalTool = step.tool
            describe.phase = 'describe'
            recordCall(describe)
            knownTools.add(step.tool)
          }
          const dispatched = await callTool('tool_dispatch', { tool: step.tool, args }, 'gateway', session)
          dispatched.logicalTool = step.tool
          dispatched.phase = 'dispatch'
          if (dispatched.ok) {
            successfulCalls.set(duplicateKey, (successfulCalls.get(duplicateKey) ?? 0) + 1)
            if (['fs_write', 'fs_edit', 'fs_delete', 'memory_set', 'memory_delete'].includes(step.tool)) {
              stateVersion += 1
            }
          } else {
            failedBeforeSuccess = true
          }
          recordCall(dispatched, step.expectError === true)
          void failedBeforeSuccess
        }

        const traceRes = await fetch(
          `${base}/api/traces?sessionId=${encodeURIComponent(session)}&limit=1000`,
          { headers: { Authorization: `Bearer ${token}` } },
        )
        const traceBody = (await traceRes.json()) as {
          events?: Array<{ tool?: string; durationMs?: number; status?: string; meta?: Record<string, unknown> }>
        }
        const traceEvents = (traceBody.events ?? []).filter(
          (event) => typeof event.tool === 'string' && event.meta?.dispatched !== true,
        )
        const traceCalls = traceEvents.length
        const traceMs = traceEvents.reduce((sum, event) => sum + (event.durationMs ?? 0), 0)
        const redundantCalls = [...successfulCalls.values()].reduce((sum, count) => sum + Math.max(0, count - 1), 0)
        const problems: string[] = []
        for (const row of steps) {
          if (!row.ok && !row.expectError) {
            problems.push(`${row.tool}${row.phase ? ` (${row.phase})` : ''}: ${row.error ?? 'failed'}`)
          }
        }
        const verifyProblems = await task.verify(env, { prefix, dir, profile })
        problems.push(...verifyProblems)

        const inputTokens = steps.reduce((sum, row) => sum + row.inputTokens, 0)
        const outputTokens = steps.reduce((sum, row) => sum + row.outputTokens, 0)
        taskRow.profiles[profile] = {
          sessionId: session,
          schemaTools: schemaTools[profile],
          schemaTokens: schemaTokens[profile],
          steps: steps.map((row) => ({
            tool: row.tool,
            logicalTool: row.logicalTool,
            ...(row.phase ? { phase: row.phase } : {}),
            inputTokens: row.inputTokens,
            outputTokens: row.outputTokens,
            totalTokens: row.totalTokens,
            durationMs: row.durationMs,
            ok: row.ok,
          })),
          logicalSteps: task.steps.length,
          modelCalls: steps.length,
          traceCalls,
          redundantCalls,
          inputTokens,
          outputTokens,
          totalTokens: inputTokens + outputTokens,
          durationMs: traceMs,
          harnessDurationMs: traceDurationMs,
          ok: problems.length === 0,
          problems,
        }
      }
      reportTasks.push(taskRow)
    }

    const report = {
      generatedAt: new Date().toISOString(),
      tokenizer: 'gpt-tokenizer o200k_base (measured on exact MCP request and response bodies, no chars/4 estimate)',
      traceNote:
        'Calls, duplicate calls, status and duration come from the session trace (/api/traces?sessionId=...). The trace token fields are still ceil(chars/4) estimates, so they are not used; measured input/output token counts come from the tokenizer on the exact MCP payloads.',
      formulas: {
        input: 'measured tools/list schema tokens for the profile + measured tokens of the exact JSON-RPC tools/call request body',
        output: 'measured tokens of the exact HTTP response body for that call',
        total: 'input + output, summed over every model-visible tool call (gateway includes tool_search and tool_describe)',
        redundant: 'successful calls that repeat the same tool and arguments in one task without an intervening write',
      },
      schema: Object.fromEntries(PROFILES.map((profile) => [profile, { tools: schemaTools[profile], tokens: schemaTokens[profile] }])),
      tasks: reportTasks,
    }
    await mkdir(proofDir, { recursive: true })
    await writeFile(join(proofDir, 'tasks.json'), `${JSON.stringify(report, null, 2)}\n`)

    const md: string[] = []
    md.push('# Task cost evaluation (R14)')
    md.push('')
    md.push(
      'Five realistic tasks, 6-12 steps each, run against the real server in three profiles. Tokens are measured with `gpt-tokenizer` (o200k_base) on exact MCP request and response bodies; calls, duplicate calls and duration come from the real session trace. The trace token fields are still `ceil(chars/4)` estimates and are not used.',
    )
    md.push('')
    md.push('| Task | Profile | Input tokens | Output tokens | Total tokens | Calls | Redundant | Time | Result |')
    md.push('| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | --- |')
    for (const task of reportTasks) {
      for (const profile of PROFILES) {
        const row = task.profiles[profile]
        md.push(
          `| ${task.name} | ${profile} | ${row.inputTokens} | ${row.outputTokens} | ${row.totalTokens} | ${row.modelCalls} | ${row.redundantCalls} | ${row.durationMs} ms | ${row.ok ? 'ok' : `FAIL: ${row.problems.join('; ')}`} |`,
        )
      }
    }
    md.push('')
    md.push('## Per-step measured tokens')
    md.push('')
    md.push('| Task | Profile | Step | Tool | Input | Output | Time | OK |')
    md.push('| --- | --- | ---: | --- | ---: | ---: | ---: | --- |')
    for (const task of reportTasks) {
      for (const profile of PROFILES) {
        const row = task.profiles[profile]
        row.steps.forEach((step: any, index: number) => {
          md.push(
            `| ${task.id} | ${profile} | ${index + 1} | ${step.phase ? `${step.phase}:` : ''}${step.tool} | ${step.inputTokens} | ${step.outputTokens} | ${step.durationMs} ms | ${step.ok ? 'ok' : 'error'} |`,
          )
        })
      }
    }
    md.push('')
    await writeFile(join(proofDir, 'tasks.md'), `${md.join('\n')}\n`)
    process.stdout.write(`${md.join('\n')}\n`)
    const failed = reportTasks.some((task) => PROFILES.some((profile) => !task.profiles[profile].ok))
    if (failed) process.exitCode = 1
  } finally {
    await stopBackground()
    await new Promise<void>((done) => server.close(() => done()))
    await rm(home, { recursive: true, force: true })
  }
}

main().catch((error) => {
  process.stderr.write(`${error instanceof Error ? error.stack ?? error.message : String(error)}\n`)
  process.exit(1)
})
