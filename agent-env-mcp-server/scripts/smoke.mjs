#!/usr/bin/env node
/**
 * Starts the built server over stdio, exercises every tool group, the
 * resources, the prompt and the dashboard HTTP API. Exits non-zero on the
 * first category of failure.
 */
import { spawn } from 'node:child_process'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

import { Client } from '@modelcontextprotocol/client'
import { StdioClientTransport } from '@modelcontextprotocol/client/stdio'

const here = fileURLToPath(new URL('..', import.meta.url))
// AGENT_ENV_MCP_BIN points the same suite at an installed package, so a tarball
// install is tested by exactly the checks the repo build is tested by.
const serverEntry = process.env.AGENT_ENV_MCP_BIN ? resolve(process.env.AGENT_ENV_MCP_BIN) : join(here, 'dist', 'index.js')
const failures = []
const notes = []

function check(label, condition, detail) {
  if (condition) {
    notes.push(`ok   ${label}`)
  } else {
    failures.push(`FAIL ${label}${detail ? ` -> ${detail}` : ''}`)
  }
}

const home = await mkdtemp(join(tmpdir(), 'agent-env-smoke-'))
const workspace = join(home, 'project')
const sandbox = join(home, 'sandbox')
const serverLog = []
const adminToken = 'smoke-admin-token'
let uiProcess = null

const client = new Client({ name: 'agent-env-smoke', version: '0.1.0' })
const transport = new StdioClientTransport({
  command: process.execPath,
  args: [serverEntry],
  cwd: dirname(serverEntry),
  stderr: 'pipe',
  env: {
    ...process.env,
    AGENT_ENV_HOME: home,
    AGENT_ENV_WORKSPACE_DIR: workspace,
    AGENT_ENV_SANDBOX_DIR: sandbox,
    AGENT_ENV_ALLOW_UNSAFE_COMMANDS: '',
    AGENT_ENV_AGENT_LABEL: 'smoke',
  },
})
transport.stderr?.on('data', (chunk) => serverLog.push(chunk.toString('utf8')))

async function call(name, args = {}) {
  const result = await client.callTool({ name, arguments: args })
  const text = (result.content ?? [])
    .filter((block) => block.type === 'text')
    .map((block) => block.text)
    .join('\n')
  let json = null
  try {
    json = JSON.parse(text)
  } catch {
    json = null
  }
  return { isError: Boolean(result.isError), text, json }
}

/** Collects a child's stdout and stderr into one growing buffer. */
function collectOutput(proc) {
  const state = { text: '' }
  const append = (chunk) => {
    state.text += chunk.toString('utf8')
  }
  proc.stdout?.on('data', append)
  proc.stderr?.on('data', append)
  return state
}

/** Waits until the collected output matches `pattern`, and returns the match. */
async function waitForMatch(state, pattern, timeoutMs = 20_000) {
  const deadline = Date.now() + timeoutMs
  for (;;) {
    const match = pattern.exec(state.text)
    if (match) return match
    if (Date.now() > deadline) throw new Error(`timed out waiting for ${pattern} in:\n${state.text.trim()}`)
    await new Promise((resolve) => setTimeout(resolve, 100))
  }
}

function stopChild(proc) {
  return new Promise((resolve) => {
    if (proc.exitCode !== null) {
      resolve()
      return
    }
    proc.once('exit', resolve)
    proc.kill('SIGTERM')
  })
}

/** `agent-env-mcp --help | head` closes stdout early; that must not crash. */
async function cliPipeChecks() {
  const proc = spawn(process.execPath, [serverEntry, '--help'], { stdio: ['ignore', 'pipe', 'pipe'] })
  let stderr = ''
  proc.stderr.on('data', (chunk) => {
    stderr += chunk.toString('utf8')
  })
  proc.stdout.once('data', () => proc.stdout.destroy())
  const code = await new Promise((resolve) => proc.once('close', resolve))
  check('a closed stdout pipe does not crash the CLI', code === 0 && !stderr.includes('EPIPE'), `exit ${code}: ${stderr.slice(0, 160)}`)
}

/**
 * The path a new user walks: a home with no tokens at all. Start the console,
 * read the token it prints, and prove it works — without AGENT_ENV_UI_TOKEN.
 */
async function firstRunChecks() {
  const freshHome = await mkdtemp(join(tmpdir(), 'agent-env-first-run-'))
  const env = { ...process.env, AGENT_ENV_HOME: freshHome, AGENT_ENV_WORKSPACE_DIR: workspace, AGENT_ENV_SANDBOX_DIR: sandbox }
  delete env.AGENT_ENV_UI_TOKEN

  const start = () =>
    spawn(process.execPath, [serverEntry, '--ui', '--port', '0'], { cwd: dirname(serverEntry), env, stdio: ['ignore', 'pipe', 'pipe'] })

  const first = start()
  const firstOutput = collectOutput(first)
  try {
    const urlMatch = await waitForMatch(firstOutput, /(http:\/\/127\.0\.0\.1:\d+)/)
    const tokenMatch = await waitForMatch(firstOutput, /(aenv_[0-9a-f]{8}_[0-9a-f]{32})/)
    const base = urlMatch[1]
    const token = tokenMatch[1]

    check(
      'first start prints an admin token once',
      /admin\s+created now/.test(firstOutput.text) && /^aenv_[0-9a-f]{8}_[0-9a-f]{32}$/.test(token),
      firstOutput.text.trim().slice(0, 300),
    )

    const meResponse = await fetch(`${base}/api/me`, { headers: { authorization: `Bearer ${token}` } })
    const me = await meResponse.json()
    check('the printed token logs in as admin', meResponse.status === 200 && me.role === 'admin', JSON.stringify(me))

    const overview = await (await fetch(`${base}/api/overview`, { headers: { authorization: `Bearer ${token}` } })).json()
    check(
      'a fresh home reports zero sessions, notes and handovers',
      overview.counts?.memory === 0 && overview.counts?.handovers === 0 && overview.counts?.toolCalls === 0 && overview.counts?.tokens === 1,
      JSON.stringify(overview.counts),
    )

    const stored = await readFile(join(freshHome, 'tokens.json'), 'utf8')
    check('the bootstrap token is stored hashed', !stored.includes(token) && stored.includes('"hash"'), stored.slice(0, 120))

    await stopChild(first)

    const second = start()
    const secondOutput = collectOutput(second)
    try {
      await waitForMatch(secondOutput, /(http:\/\/127\.0\.0\.1:\d+)/)
      await waitForMatch(secondOutput, /already stored/)
      check('a later start never prints a secret again', !/aenv_[0-9a-f]{8}_[0-9a-f]{32}/.test(secondOutput.text), secondOutput.text.trim().slice(0, 300))
    } finally {
      await stopChild(second)
    }
  } finally {
    await stopChild(first)
    await rm(freshHome, { recursive: true, force: true })
  }
}

async function dashboardChecks() {
  uiProcess = spawn(process.execPath, [serverEntry, '--ui', '--port', '0'], {
    cwd: dirname(serverEntry),
    env: {
      ...process.env,
      AGENT_ENV_HOME: home,
      AGENT_ENV_WORKSPACE_DIR: workspace,
      AGENT_ENV_SANDBOX_DIR: sandbox,
      AGENT_ENV_UI_TOKEN: adminToken,
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  })
  const uiOutput = collectOutput(uiProcess)
  const base = (await waitForMatch(uiOutput, /(http:\/\/127\.0\.0\.1:\d+)/))[1]
  const adminHeaders = { authorization: `Bearer ${adminToken}`, 'content-type': 'application/json' }

  const page = await fetch(`${base}/`)
  const pageHtml = await page.text()
  check('dashboard serves the console page', page.status === 200 && pageHtml.includes('agent-env console'), `status ${page.status}`)

  const unauthorised = await fetch(`${base}/api/overview`)
  check('dashboard API rejects a request without a token', unauthorised.status === 401, `status ${unauthorised.status}`)

  const overviewResponse = await fetch(`${base}/api/overview`, { headers: adminHeaders })
  const overview = await overviewResponse.json()
  check(
    'dashboard overview counts the session data',
    overviewResponse.status === 200 && overview.counts?.memory >= 1 && overview.counts?.toolCalls >= 1,
    JSON.stringify(overview.counts ?? overview),
  )

  const mintedResponse = await fetch(`${base}/api/tokens`, {
    method: 'POST',
    headers: adminHeaders,
    body: JSON.stringify({ label: 'smoke-ui', scopes: ['traces:write', 'handovers:write'], expiresInDays: 7 }),
  })
  const minted = await mintedResponse.json()
  check(
    'dashboard mints an agent token',
    mintedResponse.status === 201 && /^aenv_[0-9a-f]{8}_[0-9a-f]{32}$/.test(minted.token ?? ''),
    JSON.stringify(minted).slice(0, 200),
  )

  const agentHeaders = { authorization: `Bearer ${minted.token}`, 'content-type': 'application/json' }
  const postedTrace = await fetch(`${base}/api/traces`, {
    method: 'POST',
    headers: agentHeaders,
    body: JSON.stringify({ sessionId: 's_dashboard', name: 'ui-check', status: 'ok', durationMs: 12 }),
  })
  check('agent token can post a trace', postedTrace.status === 201, `status ${postedTrace.status}`)

  const forbidden = await fetch(`${base}/api/tokens`, { headers: agentHeaders })
  check('agent token cannot manage tokens', forbidden.status === 403, `status ${forbidden.status}`)

  const postedHandover = await fetch(`${base}/api/handovers`, {
    method: 'POST',
    headers: agentHeaders,
    body: JSON.stringify({ sessionId: 's_dashboard', title: 'Dashboard handover', summary: 'posted over http', done: ['trace'], next: ['review'] }),
  })
  check('agent token can write a handover', postedHandover.status === 201, `status ${postedHandover.status}`)

  const analysisResponse = await fetch(`${base}/api/analysis`, { headers: adminHeaders })
  const analysis = await analysisResponse.json()
  check(
    'analysis aggregates the recorded calls and explains them',
    analysisResponse.status === 200 && analysis.totals?.calls >= 1 && Array.isArray(analysis.insights) && analysis.insights.length > 0,
    JSON.stringify(analysis.totals ?? analysis).slice(0, 200),
  )
  check('analysis reports handover coverage', analysis.handovers?.covered >= 1, JSON.stringify(analysis.handovers))

  const handoversResponse = await fetch(`${base}/api/handovers`, { headers: adminHeaders })
  const handovers = await handoversResponse.json()
  check('handovers are listed over http', handoversResponse.status === 200 && handovers.count >= 1, JSON.stringify(handovers).slice(0, 200))

  const memoryResponse = await fetch(`${base}/api/memory`, { headers: adminHeaders })
  const memoryList = await memoryResponse.json()
  check('memory is listed over http', memoryResponse.status === 200 && memoryList.count >= 1, JSON.stringify(memoryList).slice(0, 200))

  const health = await fetch(`${base}/api/health`)
  check('dashboard health endpoint answers without a token', health.status === 200)
}

try {
  await client.connect(transport)

  const { tools } = await client.listTools()
  const names = tools.map((tool) => tool.name)
  check('tools listed', names.length >= 28, `got ${names.length}: ${names.join(', ')}`)
  for (const expected of [
    'memory_set',
    'skill_create',
    'fs_write',
    'sandbox_exec',
    'trace_record',
    'trace_query',
    'trace_analyze',
    'handover_save',
    'handover_list',
    'handover_read',
    'token_create',
    'token_list',
    'token_revoke',
    'env_overview',
  ]) {
    check(`tool ${expected} present`, names.includes(expected))
  }

  const overview = await call('env_overview')
  check('env_overview works', !overview.isError && overview.json?.roots?.workspace === workspace, overview.text.slice(0, 200))
  check(
    'env_overview reports the session record',
    overview.json?.traces?.sessions >= 1 && overview.json?.handovers?.count === 0,
    JSON.stringify(overview.json?.traces ?? {}),
  )

  const saved = await call('memory_set', { key: 'project/stack', value: 'Bun + Vite + Hono; tests with vitest.', tags: ['project'] })
  check('memory_set', !saved.isError && saved.json?.key === 'project/stack', saved.text.slice(0, 200))

  const got = await call('memory_get', { key: 'project/stack' })
  check('memory_get returns the note', !got.isError && got.json?.value?.includes('vitest'), got.text.slice(0, 200))

  const appended = await call('memory_set', { key: 'project/stack', value: 'Deployed on Workers.', mode: 'append', tags: ['project'] })
  check('memory_set append keeps the old value', appended.json?.chars > 30, appended.text.slice(0, 200))

  const found = await call('memory_search', { query: 'workers' })
  check('memory_search finds it by value', !found.isError && found.json?.total === 1, found.text.slice(0, 200))

  const byTag = await call('memory_list', { tags: ['project'] })
  check('memory_list filters by tag', !byTag.isError && byTag.json?.total === 1, byTag.text.slice(0, 200))

  const missing = await call('memory_get', { key: 'does/not/exist' })
  check('memory_get on a missing key is an error with a hint', missing.isError && missing.text.includes('Error:'), missing.text.slice(0, 200))

  const skill = await call('skill_create', {
    name: 'release-checklist',
    description: 'How to cut and verify a release.',
    instructions: '# Release\n\n1. Run the tests.\n2. Tag the build.',
    files: { 'templates/notes.md': 'release notes template' },
  })
  check('skill_create', !skill.isError && skill.json?.status === 'created', skill.text.slice(0, 250))

  const skillList = await call('skill_list')
  check('skill_list', !skillList.isError && skillList.json?.count === 1, skillList.text.slice(0, 200))

  const read = await call('skill_read', { name: 'release-checklist' })
  check(
    'skill_read returns instructions and files',
    !read.isError && read.json?.instructions?.includes('Run the tests') && read.json?.files?.includes('templates/notes.md'),
    read.text.slice(0, 250),
  )

  const written = await call('fs_write', { path: 'notes/todo.md', content: 'alpha\nbeta\nGAMMA\n' })
  check('fs_write creates parent dirs', !written.isError && written.json?.bytes > 0, written.text.slice(0, 200))

  const fileRead = await call('fs_read', { path: 'notes/todo.md' })
  check('fs_read shows numbered lines', !fileRead.isError && fileRead.text.includes('3  GAMMA'), fileRead.text.slice(0, 200))

  const edited = await call('fs_edit', { path: 'notes/todo.md', find: 'beta', replace: 'beta (done)' })
  check('fs_edit replaces text', !edited.isError && edited.json?.replaced === 1, edited.text.slice(0, 200))

  const missed = await call('fs_edit', { path: 'notes/todo.md', find: 'nothing-like-this', replace: 'x' })
  check('fs_edit reports a missing anchor', missed.isError, missed.text.slice(0, 160))

  const grep = await call('fs_grep', { pattern: 'GAMMA' })
  check('fs_grep finds a line', !grep.isError && grep.json?.count === 1 && grep.json?.matches?.[0]?.line === 3, grep.text.slice(0, 200))

  const listed = await call('fs_list', { path: '.', depth: 3 })
  check('fs_list lists the tree', !listed.isError && listed.json?.count >= 2, listed.text.slice(0, 200))

  const escape = await call('fs_read', { path: '../../etc/passwd' })
  check('path escape is refused', escape.isError && escape.text.toLowerCase().includes('escapes'), escape.text.slice(0, 200))

  const exec = await call('sandbox_exec', { command: 'echo hello-from-sandbox && pwd' })
  check(
    'sandbox_exec runs and uses the sandbox as cwd',
    !exec.isError && exec.json?.exit_code === 0 && exec.json?.stdout?.includes('hello-from-sandbox') && exec.json?.cwd === sandbox,
    exec.text.slice(0, 300),
  )

  const failing = await call('sandbox_exec', { command: 'exit 7' })
  check('sandbox_exec reports exit codes', failing.json?.exit_code === 7, failing.text.slice(0, 200))

  const inWorkspace = await call('sandbox_exec', { command: 'ls', workdir: 'workspace' })
  check('sandbox_exec can run in the workspace', !inWorkspace.isError && inWorkspace.json?.stdout?.includes('notes'), inWorkspace.text.slice(0, 200))

  const blocked = await call('sandbox_exec', { command: 'sudo rm -rf /' })
  check('destructive commands are refused', blocked.isError && blocked.text.includes('Refusing'), blocked.text.slice(0, 200))

  const info = await call('sandbox_info')
  check('sandbox_info', !info.isError && info.json?.sandbox === sandbox, info.text.slice(0, 200))

  // --- traces ---
  const recordedStep = await call('trace_record', { name: 'smoke/external-step', status: 'ok', duration_ms: 42, note: 'recorded by the harness' })
  check('trace_record accepts a step', !recordedStep.isError && recordedStep.json?.recorded === true, recordedStep.text.slice(0, 200))

  const traced = await call('trace_query', { tool: 'memory_set' })
  check(
    'trace_query finds the calls the server recorded itself',
    !traced.isError && traced.json?.count >= 2 && traced.json?.events?.[0]?.tool === 'memory_set',
    traced.text.slice(0, 250),
  )

  const stepEvents = await call('trace_query', { kind: 'custom', limit: 5 })
  check('trace_query filters by kind', !stepEvents.isError && stepEvents.json?.count >= 1, stepEvents.text.slice(0, 200))

  const analysisTool = await call('trace_analyze', { limit: 500 })
  check(
    'trace_analyze aggregates the window',
    !analysisTool.isError &&
      analysisTool.json?.totals?.calls >= 10 &&
      analysisTool.json?.tools?.length >= 3 &&
      Array.isArray(analysisTool.json?.insights) &&
      analysisTool.json?.insights.length >= 3,
    JSON.stringify(analysisTool.json?.totals ?? analysisTool.text).slice(0, 250),
  )

  // --- handovers ---
  const handover = await call('handover_save', {
    title: 'Smoke run',
    summary: 'The harness exercised every tool group.',
    done: ['memory', 'files'],
    next: ['review the dashboard'],
    artifacts: ['scripts/smoke.mjs'],
  })
  check('handover_save creates one', !handover.isError && handover.json?.status === 'created', handover.text.slice(0, 250))

  const handoverAppend = await call('handover_save', {
    title: 'Smoke run',
    summary: 'Second pass appended.',
    next: ['ship it'],
    mode: 'append',
  })
  check(
    'handover_save append merges lists and summary',
    !handoverAppend.isError && handoverAppend.json?.status === 'updated' && handoverAppend.json?.counts?.next === 2,
    handoverAppend.text.slice(0, 250),
  )

  const handoverList = await call('handover_list')
  check('handover_list returns it', !handoverList.isError && handoverList.json?.count === 1, handoverList.text.slice(0, 200))

  const handoverRead = await call('handover_read', { id: handover.json?.id })
  check(
    'handover_read returns the merged handover',
    !handoverRead.isError && handoverRead.json?.done?.includes('memory') && handoverRead.json?.summary?.includes('Second pass'),
    handoverRead.text.slice(0, 250),
  )

  const handoverMissing = await call('handover_read', { id: 'nope' })
  check('handover_read on a miss is an error with a hint', handoverMissing.isError && handoverMissing.text.includes('Known handovers'), handoverMissing.text.slice(0, 200))

  // --- tokens ---
  const createdToken = await call('token_create', { label: 'smoke-bot', scopes: ['traces:read'] })
  check(
    'token_create returns a scoped secret once',
    !createdToken.isError && /^aenv_[0-9a-f]{8}_[0-9a-f]{32}$/.test(createdToken.json?.token ?? '') && createdToken.json?.scopes?.includes('traces:read'),
    createdToken.text.slice(0, 200),
  )

  const tokenList = await call('token_list')
  const tokenListText = tokenList.text
  check(
    'token_list never returns the secret or the hash',
    !tokenList.isError && tokenList.json?.count >= 1 && !tokenListText.includes(createdToken.json?.token ?? 'x') && !tokenListText.includes('"hash"'),
    tokenListText.slice(0, 200),
  )

  const revoked = await call('token_revoke', { id: createdToken.json?.id })
  check('token_revoke disables the token', !revoked.isError && revoked.json?.revoked === true, revoked.text.slice(0, 200))

  const revokedList = await call('token_list')
  check('revoked tokens are shown as inactive', revokedList.json?.active === 0, revokedList.text.slice(0, 200))

  const { resources } = await client.listResources()
  const uris = resources.map((resource) => resource.uri)
  check('resources listed', uris.includes('agentenv://manual') && uris.some((uri) => uri.startsWith('agentenv://memory/')), uris.join(', '))

  const manual = await client.readResource({ uri: 'agentenv://manual' })
  check('manual resource readable', manual.contents.some((part) => String(part.text ?? '').includes('# agent-env manual')))

  const memoryResource = await client.readResource({ uri: `agentenv://memory/${encodeURIComponent('project/stack')}` })
  check('memory resource readable', memoryResource.contents.some((part) => String(part.text ?? '').includes('vitest')))

  const skillResource = await client.readResource({ uri: 'agentenv://skills/release-checklist' })
  check('skill resource readable', skillResource.contents.some((part) => String(part.text ?? '').includes('Run the tests')))

  const prompt = await client.getPrompt({ name: 'briefing', arguments: { goal: 'ship a release', focus: 'release' } })
  const promptText = prompt.messages.map((message) => (message.content?.type === 'text' ? message.content.text : '')).join('\n')
  check(
    'briefing prompt mentions skills, handovers and rules',
    promptText.includes('release-checklist') && promptText.includes('## Handovers') && promptText.includes('Working rules'),
    promptText.slice(0, 300),
  )

  await cliPipeChecks()
  await firstRunChecks()
  await dashboardChecks()
} catch (error) {
  failures.push(`FAIL harness threw: ${error instanceof Error ? (error.stack ?? error.message) : String(error)}`)
} finally {
  if (uiProcess) {
    uiProcess.kill('SIGTERM')
  }
  try {
    await client.close()
  } catch {
    /* already closed */
  }
  await rm(home, { recursive: true, force: true })
}

for (const line of notes) console.log(line)
for (const line of failures) console.log(line)
console.log(`\n${notes.length} passed, ${failures.length} failed`)

if (failures.length > 0) {
  if (serverLog.length > 0) {
    console.log('\n--- server stderr ---')
    console.log(serverLog.join('').trim())
  }
  process.exit(1)
}
