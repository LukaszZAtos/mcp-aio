#!/usr/bin/env node
/**
 * Starts the built server over stdio and exercises every tool group, the
 * resources and the prompt. Exits non-zero on the first category of failure.
 */
import { mkdtemp, rm } from 'node:fs/promises'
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

try {
  await client.connect(transport)

  const { tools } = await client.listTools()
  const names = tools.map((tool) => tool.name)
  check('tools listed', names.length >= 19, `got ${names.length}: ${names.join(', ')}`)
  for (const expected of ['memory_set', 'skill_create', 'fs_write', 'sandbox_exec', 'env_overview']) {
    check(`tool ${expected} present`, names.includes(expected))
  }

  const overview = await call('env_overview')
  check('env_overview works', !overview.isError && overview.json?.roots?.workspace === workspace, overview.text.slice(0, 200))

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
  check('briefing prompt mentions memory, skills and rules', promptText.includes('release-checklist') && promptText.includes('Working rules'), promptText.slice(0, 300))
} catch (error) {
  failures.push(`FAIL harness threw: ${error instanceof Error ? (error.stack ?? error.message) : String(error)}`)
} finally {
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
