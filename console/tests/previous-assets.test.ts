import assert from 'node:assert/strict'
import { once } from 'node:events'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import express from 'express'
import { previousAssets } from '../src/server/previous-assets.js'

const home = await mkdtemp(join(tmpdir(), 'chunks-'))
const sha = 'a'.repeat(40)
const old = join(home, 'versions', sha, 'console', 'dist', 'assets')
const current = join(home, 'current')
const chunk = 'AgentCollaborationView-BnzbvnPc.js'
const app = express()
app.use('/assets', express.static(current))
app.use('/assets', previousAssets(home, sha))
app.use('/invalid', previousAssets(home, '../versions/' + sha))
app.get('*', (_, res) => res.send('<html>SPA</html>'))
const server = app.listen(0, '127.0.0.1')
try {
  await once(server, 'listening')
  const addr = server.address()
  assert(addr && typeof addr !== 'string')
  const base = 'http://127.0.0.1:' + addr.port
  await mkdir(old, { recursive: true })
  await mkdir(current)
  await writeFile(join(old, chunk), 'previous')
  await writeFile(join(old, 'internal.js'), 'private')
  await writeFile(join(old, 'theme-abcd_123.css'), 'body{}')
  const response = await fetch(base + '/assets/' + chunk + '?v=1')
  assert.match(response.headers.get('content-type') ?? '', /javascript/)
  assert.equal(await response.text(), 'previous')
  assert.equal((await fetch(base + '/assets/theme-abcd_123.css', { method: 'HEAD' })).status, 200)
  for (const path of ['/assets/internal.js', '/invalid/' + chunk, '/assets/missing-12345678.js', '/assets/' + chunk + '.map']) {
    const absent = await fetch(base + path)
    assert.equal(absent.status, 404)
    assert.equal(absent.headers.get('cache-control'), 'no-store')
  }
  await writeFile(join(current, chunk), 'latest')
  assert.equal(await (await fetch(base + '/assets/' + chunk)).text(), 'latest')
  assert.equal(await (await fetch(base + '/collaboration')).text(), '<html>SPA</html>')
} finally {
  server.close()
  await rm(home, { recursive: true, force: true })
}
