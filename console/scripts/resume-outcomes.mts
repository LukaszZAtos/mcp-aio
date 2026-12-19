/** End-to-end restart test. Each phase starts a fresh stdio server on the same disposable home. */
import assert from 'node:assert/strict'
import { mkdtemp, mkdir, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { Client } from '@modelcontextprotocol/client'
import { StdioClientTransport } from '@modelcontextprotocol/client/stdio'

const bundle = fileURLToPath(new URL('../dist-server/stdio.mjs', import.meta.url))
const home = await mkdtemp(join(tmpdir(), 'aio-resume-'))
const workspace = join(home, 'workspace')
const path = 'release.md'
const before = '# Release\n'
const after = before + 'Verified\n'
const file = join(workspace, path)
const title = 'Verify the release note'
let calls = 0
let edits = 0
let updates = 0

type Call = (tool: string, args?: Record<string, unknown>) => Promise<Record<string, any>>

async function phase(label: string, run: (call: Call) => Promise<void>) {
  const transport = new StdioClientTransport({
    command: process.execPath, args: [bundle], cwd: workspace,
    env: { PATH: process.env.PATH ?? '', HOME: home, AGENT_ENV_HOME: home,
      AGENT_ENV_WORKSPACE_DIR: workspace, AGENT_ENV_LABEL: label,
      AGENT_ENV_PROFILE: 'gateway', AGENT_ENV_SKILL_SYNC: '0' },
    stderr: 'ignore',
  })
  const client = new Client({ name: label, version: '1.0.0' })
  try {
    await client.connect(transport)
    await run(async (tool, args = {}) => {
      calls++
      if (tool === 'fs_edit') edits++
      if (tool === "task_update") updates++
      const result = await client.callTool({ name: 'tool_dispatch', arguments: { tool, args } })
      assert.ok(!result.isError && result.resultType !== 'input_required', label + ' failed: ' + tool)
      const block = result.content.find(item => item.type === 'text')
      assert.ok(block?.type === 'text', 'missing text for ' + tool)
      return JSON.parse(block.text)
    })
  } finally {
    await client.close()
  }
}

async function resume(call: Call, stopAfterEdit: boolean) {
  const { tasks } = await call('task_list', { detail: 'full' })
  const { handovers } = await call('handover_list')
  assert.equal(tasks.length, 1)
  assert.equal(handovers.length, 1)
  const task = tasks[0]
  assert.equal(task.title, title)
  assert.equal(handovers[0].summary, task.id)
  assert.deepEqual(handovers[0].artifacts, [path])
  const content = (await call('fs_read', { path })).content
  if (task.status === 'done') {
    assert.equal(content, after)
    return
  }
  assert.equal(task.status, 'doing')
  if (content === before) {
    // Reapplying this edit would insert a second verification line.
    await call('fs_edit', { path, oldText: before, newText: after })
    if (stopAfterEdit) return
  }
  assert.equal((await call('fs_read', { path })).content, after, 'unexpected contents, refusing completion')
  await call('task_update', { id: task.id, status: 'done' })
}

try {
  await mkdir(workspace)
  await phase('planner', async call => {
    const { task } = await call('task_add', { title, status: 'doing' })
    await call('fs_write', { path, content: before })
    await call('handover_save', { title, summary: task.id, next: ['Verify release once'], artifacts: [path] })
  })
  assert.equal(await readFile(file, 'utf8'), before)
  await phase('editor', call => resume(call, true))
  assert.equal(await readFile(file, 'utf8'), after)
  await phase('finisher', call => resume(call, false))
  await phase('reviewer', async call => {
    const { tasks } = await call('task_list')
    assert.equal(tasks.length, 1)
    assert.equal(tasks[0].status, 'done')
    await resume(call, false)
  })
  assert.equal(await readFile(file, 'utf8'), after)
  assert.equal(edits, 1)
  assert.equal(updates, 1)
  console.log(JSON.stringify({ phases: 4, restarts: 3, calls, edits, updates, verified: true }))
} finally {
  await rm(home, { recursive: true, force: true })
}
