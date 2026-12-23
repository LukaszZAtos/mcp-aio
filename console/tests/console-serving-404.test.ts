import assert from 'node:assert/strict'
import { once } from 'node:events'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { config as baseConfig } from '../agent-env-mcp-server/src/config.js'
import { createMcpAioApp, serveConsoleClient } from '../server.js'

const tempRoot = await mkdtemp(join(tmpdir(), 'console-serving-404-'))
const home = join(tempRoot, 'home')
const workspace = join(tempRoot, 'workspace')
const dist = join(tempRoot, 'dist')

await mkdir(home, { recursive: true })
await mkdir(workspace, { recursive: true })
await mkdir(join(dist, 'assets'), { recursive: true })
await writeFile(join(dist, 'index.html'), '<!doctype html><html><head><title>Console</title></head><body>ok</body></html>', 'utf8')
await writeFile(join(dist, 'assets', 'main.js'), 'export const ok = true\n', 'utf8')

const { app, stopBackground } = await createMcpAioApp(
  {
    ...baseConfig,
    home,
    workspaceDir: workspace,
    sandboxDir: join(tempRoot, 'sandbox'),
  },
  { disableScheduler: true, allowLocalBridge: false, allowLocalInference: false },
)
serveConsoleClient(app, dist)

const server = app.listen(0, '127.0.0.1')
try {
  await once(server, 'listening')
  const addr = server.address()
  assert(addr && typeof addr !== 'string')
  const base = `http://127.0.0.1:${addr.port}`

  // Unknown /mcp/* subpaths return 404 with no-store (GET and POST).
  for (const method of ['GET', 'POST'] as const) {
    const res = await fetch(`${base}/mcp/anything`, { method, headers: { Accept: 'text/html' } })
    assert.equal(res.status, 404, `${method} /mcp/anything should be 404`)
    assert.equal(res.headers.get('cache-control'), 'no-store')
  }

  // Unknown /api/* routes still return 404.
  const apiRes = await fetch(`${base}/api/nonexistent`)
  assert.equal(apiRes.status, 404)

  // Missing assets under /assets return 404 with no-store.
  const missingAsset = await fetch(`${base}/assets/missing-12345678.js`, { headers: { Accept: 'text/html' } })
  assert.equal(missingAsset.status, 404)
  assert.equal(missingAsset.headers.get('cache-control'), 'no-store')

  // Missing extension-bearing paths outside /assets return 404 even for Accept: text/html.
  for (const path of ['/missing-file.txt', '/foo/bar.json']) {
    const res = await fetch(`${base}${path}`, { headers: { Accept: 'text/html' } })
    assert.equal(res.status, 404, `GET ${path} should be 404`)
    assert.equal(res.headers.get('cache-control'), 'no-store')
  }

  // Non-HTML request to extensionless SPA route returns 404 with no-store.
  const jsonSpa = await fetch(`${base}/collaboration`, { headers: { Accept: 'application/json' } })
  assert.equal(jsonSpa.status, 404)
  assert.equal(jsonSpa.headers.get('cache-control'), 'no-store')

  // HTML request to extensionless SPA route returns 200 with index.html and Vary: Accept.
  const htmlSpa = await fetch(`${base}/collaboration`, { headers: { Accept: 'text/html' } })
  assert.equal(htmlSpa.status, 200)
  assert.match(await htmlSpa.text(), /<title>Console<\/title>/)
  assert.match(htmlSpa.headers.get('vary') ?? '', /accept/i)

  // Existing static asset still returns 200.
  const okAsset = await fetch(`${base}/assets/main.js`)
  assert.equal(okAsset.status, 200)
  assert.match(await okAsset.text(), /export const ok = true/)

  console.log('PASS console-serving-404 tests (/mcp/*, /api/*, missing assets/files, non-HTML vs HTML SPA fallback)')
} finally {
  server.close()
  await stopBackground()
  await rm(tempRoot, { recursive: true, force: true })
}
