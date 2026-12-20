import assert from 'node:assert/strict'
import { once } from 'node:events'
import { randomUUID } from 'node:crypto'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const home = await mkdtemp(join(tmpdir(), 'task-api-'))
const token = randomUUID()
Object.assign(process.env, {
  HOME: home, AGENT_ENV_HOME: home, AGENT_ENV_WORKSPACE_DIR: home,
  AGENT_ENV_UI_TOKEN: token, AGENT_ENV_SKILL_SYNC: '0', AGENT_ENV_AUTO_UPDATE: '0',
})
try {
  const { config } = await import('../agent-env-mcp-server/src/config.js')
  assert.equal(config.home, home)
  const { createMcpAioApp } = await import('../server.js')
  const { app, stores, stopBackground } = await createMcpAioApp(config, { disableScheduler: true })
  const server = app.listen(0, '127.0.0.1')
  try {
    await once(server, 'listening')
    const address = server.address()
    assert(address && typeof address !== 'string')
    const url = 'http://127.0.0.1:' + address.port + '/api/tasks'
    const write = (body: object, id?: string) => fetch(id ? url + '/' + id : url, {
      method: id ? 'PATCH' : 'POST',
      headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    })
    assert.equal((await write({ title: '  ' })).status, 400)
    const created = await write({ title: 'One revision' })
    assert.equal(created.status, 201)
    const { task } = await created.json()
    const { id, updatedAt: expectedUpdatedAt } = task
    const writes = await Promise.all(['done', 'doing'].map(status => write({ status, expectedUpdatedAt }, id)))
    assert.deepEqual(writes.map(r => r.status).sort(), [200, 409])
    const winner = await writes.find(r => r.ok)!.json()
    assert.notEqual(winner.task.updatedAt, expectedUpdatedAt)
    assert.equal((await writes.find(r => !r.ok)!.json()).code, 'TASK_CONFLICT')
    assert.equal((await write({ title: '   ' }, id)).status, 400)
    assert.equal((await write({ expectedUpdatedAt: 'bad' }, id)).status, 400)
    assert.equal((await stores.tasks.list())[0].updatedAt, winner.task.updatedAt)
    const remove = (revision?: string) => fetch(url + '/' + id +
      (revision === undefined ? '' : '?expectedUpdatedAt=' + encodeURIComponent(revision)), {
      method: 'DELETE', headers: { Authorization: 'Bearer ' + token },
    })
    const stale = await remove(expectedUpdatedAt)
    assert.equal(stale.status, 409)
    assert.equal((await stale.json()).code, 'TASK_CONFLICT')
    assert.equal((await remove('bad')).status, 400)
    assert.equal((await remove('')).status, 400)
    assert.deepEqual((await stores.tasks.list())[0], winner.task)
    assert.equal((await write({ note: 'legacy client' }, id)).status, 200)
    const current = (await stores.tasks.list())[0]
    assert.equal((await remove(current.updatedAt)).status, 200)
    assert.equal((await remove(current.updatedAt)).status, 404)
    const legacy = await (await write({ title: 'Legacy delete' })).json()
    assert.equal((await fetch(url + '/' + legacy.task.id, {
      method: 'DELETE', headers: { Authorization: 'Bearer ' + token },
    })).status, 200)
  } finally {
    server.close()
    await stopBackground()
  }
} finally {
  await rm(home, { recursive: true, force: true })
}
