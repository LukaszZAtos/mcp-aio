/** Two independent MCP workers contend for one revision. Only the disposable winner is killed. */
import assert from 'node:assert/strict'
import { mkdtemp, mkdir, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { Client } from '@modelcontextprotocol/client'
import { StdioClientTransport } from '@modelcontextprotocol/client/stdio'

const bundle = fileURLToPath(new URL('../dist-server/stdio.mjs', import.meta.url))
const home = await mkdtemp(join(tmpdir(), 'aio-handoff-'))
const workspace = join(home, 'workspace')
const clients: Client[] = []

async function worker(name: string) {
  const transport = new StdioClientTransport({
    command: process.execPath, args: [bundle], cwd: workspace, stderr: 'ignore',
    env: { PATH: process.env.PATH ?? '', HOME: home, AGENT_ENV_HOME: home,
      AGENT_ENV_WORKSPACE_DIR: workspace, AGENT_ENV_LABEL: name,
      AGENT_ENV_PROFILE: 'gateway', AGENT_ENV_SKILL_SYNC: '0' },
  })
  const client = new Client({ name, version: '1.0.0' })
  clients.push(client)
  const closed = new Promise<void>(resolve => { client.onclose = resolve })
  await client.connect(transport)
  async function call(tool: string, args: Record<string, unknown>, conflict = false) {
    const reply = await client.callTool({ name: 'tool_dispatch', arguments: { tool, args } })
    const block = reply.content.find(item => item.type === 'text')
    assert(block?.type === 'text')
    if (reply.isError) {
      assert.match(block.text, /TASK_CONFLICT/)
      if (!conflict) throw new Error('Unexpected conflict for ' + name)
      return null
    }
    assert.notEqual(reply.resultType, 'input_required')
    return JSON.parse(block.text)
  }
  return { name, transport, call, closed }
}

try {
  await mkdir(workspace)
  const first = await worker('worker-a')
  const second = await worker('worker-b')
  const workers = [first, second]
  const deadline = new Date(Date.now() + 600_000).toISOString()
  const { task } = await first.call('task_add', { title: 'Verify release', note: deadline })
  const { id } = task
  const snapshots = await Promise.all(workers.map(w => w.call('task_list', { detail: 'full' })))
  assert.equal((await second.call('handover_list', {})).handovers.length, 0)
  await first.call('handover_save', { title: 'Review', summary: id, next: ['Claim task'] })
  assert.equal((await second.call('handover_list', {})).handovers[0].summary, id)
  const claims = await Promise.all(workers.map((w, index) => {
    const revision = snapshots[index].tasks[0].updatedAt
    assert.equal(revision, task.updatedAt)
    return w.call('task_update', { id, expectedUpdatedAt: revision, status: 'doing',
      note: JSON.stringify({ owner: w.name, deadline }) }, true)
  }))
  assert.equal(claims.filter(Boolean).length, 1)
  const index = claims.findIndex(Boolean)
  const owner = workers[index]
  const other = workers[1 - index]
  const claim = claims[index].task
  assert.equal(JSON.parse(claim.note).owner, owner.name)
  const path = 'result.txt'
  await owner.call('fs_write', { path, content: 'verified\n' })
  const pid = owner.transport.pid
  assert(pid && pid > 1)
  process.kill(pid, 'SIGKILL')
  const timer = setTimeout(() => { throw new Error('Worker did not exit') }, 15_000)
  try { await owner.closed } finally { clearTimeout(timer) }
  // Supervisor observed a dead worker. No timeout or missing heartbeat authorizes takeover.
  const current = (await other.call('task_list', { detail: 'full' })).tasks[0]
  assert.equal(current.updatedAt, claim.updatedAt)
  const { task: takeover } = await other.call('task_update', { id, expectedUpdatedAt: current.updatedAt,
    note: JSON.stringify({ owner: other.name, previous: owner.name, deadline, path }) })
  assert.equal(await readFile(join(workspace, path), 'utf8'), 'verified\n')
  const reviewer = await worker('reviewer')
  const pending = (await reviewer.call('task_list', { detail: 'full' })).tasks[0]
  assert.deepEqual(pending, takeover)
  const handoff = JSON.parse(pending.note)
  assert.deepEqual(handoff, { owner: other.name, previous: owner.name, deadline, path })
  assert.equal((await reviewer.call('fs_read', { path: handoff.path })).content, 'verified\n')
  const decision = { id, expectedUpdatedAt: pending.updatedAt, status: 'done',
    note: JSON.stringify({ ...handoff, reviewer: reviewer.name, decision: 'accepted', evidence: 'result.txt verified' }) }
  const accepted = await reviewer.call('task_update', decision)
  assert.equal(await reviewer.call('task_update', decision, true), null)
  assert.equal(await other.call('task_remove', { id, expectedUpdatedAt: pending.updatedAt }, true), null)
  const final = (await other.call('task_list', { detail: 'full' })).tasks
  assert.equal(final.length, 1)
  assert.deepEqual(final[0], accepted.task)
  assert.equal(final[0].status, 'done')
  assert.equal(final[0].note, decision.note)
  console.log(JSON.stringify({ claims: 2, winners: 1, takeovers: 1, accepted: 1, duplicateRejected: true, staleDeleteRejected: true }))
} finally {
  await Promise.allSettled(clients.map(client => client.close()))
  await rm(home, { recursive: true, force: true })
}
