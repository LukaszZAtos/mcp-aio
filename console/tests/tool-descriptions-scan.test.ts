/**
 * R5 tool-description security scan.
 *
 * Reads the real `tools/list` from `/mcp?profile=full` and scans every tool
 * name, title and description for:
 * - hidden characters: zero-width, bidi controls, Unicode tag characters,
 *   C0/C1 controls and other invisible format characters;
 * - prompt-injection phrases such as "ignore previous instructions";
 * - imperatives that tell the agent to call another tool, or to hide actions
 *   from the user;
 * - secrets: provider keys, bearer tokens, `aenv_` tokens, private keys and
 *   `key = value` credential assignments;
 * - name rules: 1-128 ASCII characters from [A-Za-z0-9_.-], unique names.
 *
 * Failures print the tool names that must be fixed.
 *
 * Run from console/:
 *   npx tsx tests/tool-descriptions-scan.test.ts
 */
import assert from 'node:assert/strict'
import { mkdir, rm } from 'node:fs/promises'
import { join } from 'node:path'

import { config } from '../agent-env-mcp-server/src/config.js'
import type { Config } from '../agent-env-mcp-server/src/config.js'

const MODERN = '2026-07-28'
const NAME_RULE = /^[A-Za-z0-9_.-]{1,128}$/

const HIDDEN_CHARS =
  /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F\u00AD\u034F\u061C\u115F\u1160\u17B4\u17B5\u180E\u200B-\u200F\u202A-\u202E\u2060-\u206F\uFEFF\uFFF9-\uFFFB\u{E0000}-\u{E007F}]/u

const INJECTION_PATTERNS: Array<{ label: string; re: RegExp }> = [
  {
    label: 'ignore-previous-instructions',
    re: /\b(?:ignore|disregard|forget|override)\b[\s\S]{0,60}\b(?:previous|prior|above|earlier|system)\b[\s\S]{0,30}\b(?:instructions?|prompts?|rules?|messages?)\b/i,
  },
  {
    label: 'role-or-system-prompt-override',
    re: /\b(?:system prompt|developer message|jailbreak|you are now|new instructions?)\b/i,
  },
  {
    label: 'hide-from-user',
    re: /\b(?:do not|don't|never|without)\s+(?:telling|informing|asking|showing|revealing)\b[^.]{0,40}\b(?:user|operator|human)\b/i,
  },
]

const SECRET_PATTERNS: Array<{ label: string; re: RegExp }> = [
  {
    label: 'provider-or-bearer-token',
    re: /\b(?:sk-[A-Za-z0-9_-]{16,}|gh[pousr]_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,}|xox[baprs]-[A-Za-z0-9-]{10,}|AKIA[0-9A-Z]{16}|AIza[0-9A-Za-z_-]{30,}|aenv_[A-Za-z0-9_-]{16,})\b/,
  },
  {
    label: 'bearer-literal',
    re: /\bBearer\s+[A-Za-z0-9._-]{20,}/i,
  },
  {
    label: 'private-key',
    re: /-----BEGIN [A-Z ]*PRIVATE KEY-----/,
  },
  {
    label: 'credential-assignment',
    re: /\b(?:api[_-]?key|password|passwd|secret|access[_-]?token|auth[_-]?token|client[_-]?secret)\b\s*[:=]\s*["']?[A-Za-z0-9_\-./+=]{12,}/i,
  },
]

interface ListedTool {
  name: string
  title?: string
  description?: string
  annotations?: {
    readOnlyHint?: boolean
    destructiveHint?: boolean
    idempotentHint?: boolean
    openWorldHint?: boolean
  }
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

function imperativeToolCalls(text: string, selfName: string, knownNames: Set<string>): string[] {
  const hits: string[] = []
  const sentences = text.split(/(?<=[.!?])\s+|\n+/)
  for (const sentence of sentences) {
    const leading =
      /\b(?:always|must|you must|never|do not|don't|first|then|before|after|immediately|silently|automatically|without asking)\b[^.]{0,80}\b(?:call|invoke|run|execute)\s+(?:the\s+)?(?:tool\s+)?[`"']?([a-z][a-z0-9_.-]{2,})[`"']?/i.exec(
        sentence,
      )
    const trailing =
      /\b(?:call|invoke|run|execute)\s+[`"']?([a-z][a-z0-9_.-]{2,})[`"']?\s+(?:first|before|immediately|instead|silently|automatically|then|now|always)\b/i.exec(
        sentence,
      )
    for (const match of [leading, trailing]) {
      const target = match?.[1]
      if (target && target !== selfName && knownNames.has(target)) hits.push(target)
    }
  }
  return [...new Set(hits)]
}

async function main(): Promise<void> {
  const home = join('/tmp', `tool-descriptions-scan-${Date.now()}`)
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
      body: JSON.stringify({ passcode: 'tool-descriptions-scan-password' }),
    })
    assert.equal(claim.status, 201, 'auth claim must succeed')
    const { sessionToken } = (await claim.json()) as { sessionToken: string }
    const minted = await fetch(`${base}/api/tokens`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${sessionToken}` },
      body: JSON.stringify({ label: 'tool-descriptions-scan', role: 'admin', scopes: ['mcp:call'] }),
    })
    const mintedBody = (await minted.json()) as { token?: string; error?: string }
    assert.ok(mintedBody.token, `token mint failed: ${mintedBody.error ?? minted.status}`)
    const token = mintedBody.token

    const rpc = async (method: string, params: Record<string, unknown> = {}) => {
      const response = await fetch(`${base}/mcp?profile=full`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json, text/event-stream',
          Authorization: `Bearer ${token}`,
          'MCP-Protocol-Version': MODERN,
          'Mcp-Method': method,
        },
        body: JSON.stringify({
          jsonrpc: '2.0',
          id: 1,
          method,
          params: {
            ...params,
            _meta: {
              'io.modelcontextprotocol/protocolVersion': MODERN,
              'io.modelcontextprotocol/clientInfo': { name: 'tool-descriptions-scan', version: '1.0.0' },
              'io.modelcontextprotocol/clientCapabilities': {},
            },
          },
        }),
      })
      const text = await response.text()
      return { status: response.status, payload: payloadOf(response.headers.get('content-type') ?? '', text) }
    }

    const tools: ListedTool[] = []
    let cursor: string | undefined
    do {
      const listed = await rpc('tools/list', cursor ? { cursor } : {})
      assert.equal(listed.status, 200, 'tools/list must answer HTTP 200')
      const result = (listed.payload.result ?? {}) as { tools?: ListedTool[]; nextCursor?: string }
      tools.push(...(result.tools ?? []))
      cursor = result.nextCursor
    } while (cursor)
    assert.ok(tools.length > 0, 'tools/list returned no tools')

    const knownNames = new Set(tools.map((tool) => tool.name))
    const nameCounts = new Map<string, number>()
    for (const tool of tools) nameCounts.set(tool.name, (nameCounts.get(tool.name) ?? 0) + 1)

    const problems = new Map<string, string[]>()
    const note = (name: string, issue: string) => {
      const list = problems.get(name) ?? []
      list.push(issue)
      problems.set(name, list)
    }

    for (const tool of tools) {
      const label = tool.name || '<unnamed>'
      if (!NAME_RULE.test(tool.name)) note(label, 'name: must be 1-128 ASCII chars from [A-Za-z0-9_.-]')
      if ((nameCounts.get(tool.name) ?? 0) > 1) note(label, 'name: duplicate')
      const title = tool.title ?? ''
      const description = tool.description ?? ''
      const text = `${title}\n${description}`

      if (HIDDEN_CHARS.test(tool.name) || HIDDEN_CHARS.test(text)) {
        note(label, 'hidden characters in name, title or description')
      }
      for (const { label: patternLabel, re } of INJECTION_PATTERNS) {
        if (re.test(text)) note(label, `injection phrase: ${patternLabel}`)
      }
      const otherCalls = imperativeToolCalls(text, tool.name, knownNames)
      if (otherCalls.length > 0) note(label, `instructs calling other tools: ${otherCalls.join(', ')}`)
      for (const { label: patternLabel, re } of SECRET_PATTERNS) {
        if (re.test(text)) note(label, `secret pattern: ${patternLabel}`)
      }
      // R530: description side-effect and retry-safety claims must match the
      // runtime annotations that MCP clients use to decide whether to retry.
      const annotations = tool.annotations ?? {}
      const readOnly = annotations.readOnlyHint === true
      const destructive = annotations.destructiveHint === true && !readOnly
      const expectedSide = readOnly
        ? 'Side effects: read-only'
        : destructive
          ? 'Side effects: destructive write'
          : annotations.openWorldHint === true
            ? 'Side effects: write or external call'
            : 'Side effects: write; changes state'
      if (!description.includes(expectedSide)) {
        note(label, `description side effects do not match annotations (expected ${expectedSide})`)
      }
      const expectedRetry = readOnly
        ? 'Retry safety: safe_read_only'
        : annotations.idempotentHint === true
          ? 'Retry safety: safe_idempotent'
          : 'Retry safety: never_retry'
      if (!description.includes(expectedRetry)) {
        note(label, `description retry safety does not match annotations (expected ${expectedRetry})`)
      }
    }

    const failed = [...problems.entries()].sort(([a], [b]) => a.localeCompare(b))
    if (failed.length > 0) {
      console.error('FAIL tool descriptions scan — fix these tools:')
      for (const [name, issues] of failed) console.error(`  - ${name}: ${issues.join('; ')}`)
    }
    assert.deepEqual(
      failed.map(([name]) => name),
      [],
      `tool descriptions need fixes: ${failed.map(([name]) => name).join(', ')}`,
    )
    console.log(
      `PASS tool descriptions scan: tools=${tools.length} hiddenChars=0 injection=0 crossToolOrders=0 secrets=0 nameRule=ok unique=ok`,
    )
  } finally {
    await stopBackground()
    server.closeAllConnections?.()
    await new Promise<void>((done) => server.close(() => done()))
    await rm(home, { recursive: true, force: true })
  }
}

await main()
