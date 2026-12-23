import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { once } from 'node:events'

import express from 'express'

import { mimeShim } from '../scripts/mime-shim.mjs'

// The bundle replaces mime and mime-types. Express calls lookup('html') with a
// bare extension in req.accepts, res.type, res.send and res.sendStatus.
const require = createRequire(import.meta.url)
const real = require('mime') as { lookup: (path: string) => string }
const shim = await import(`data:text/javascript,${encodeURIComponent(mimeShim())}`) as {
  default: { lookup: (path: string) => string; extensions: Record<string, string[]>; contentType: (value: string) => string | false }
}
const { lookup, extensions, contentType } = shim.default
for (const ext of Object.keys(extensions)) {
  for (const path of [ext, ext.toUpperCase(), `.${ext}`, `file.${ext}`, `/a.b/file.min.${ext}`, `C:\\dir\\file.${ext}`]) {
    assert.equal(lookup(path), extensions[ext]![0], path)
  }
}
for (const ext of ['html', 'txt', 'json', 'css', 'svg', 'png', 'xml', 'pdf']) assert.equal(lookup(ext), real.lookup(ext), ext)
for (const path of ['', 'unknown', '/dir.html/unknown', 'constructor', '__proto__']) {
  assert.equal(lookup(path), 'application/octet-stream', path)
}
assert.equal(contentType('html'), 'text/html; charset=UTF-8')

// The same Express calls with the replacement in place.
const original = real.lookup
const app = express()
app.get('/page', (req, res) => { if (req.accepts('html')) res.type('html').send('<p>ok</p>'); else res.sendStatus(404) })
real.lookup = lookup
const server = app.listen(0, '127.0.0.1')
try {
  await once(server, 'listening')
  const address = server.address()
  assert.ok(address && typeof address !== 'string')
  const base = `http://127.0.0.1:${address.port}`
  const page = await fetch(`${base}/page`, { headers: { Accept: 'text/html' } })
  assert.equal(page.status, 200)
  assert.match(page.headers.get('content-type') ?? '', /^text\/html/)
  const missing = await fetch(`${base}/page`, { headers: { Accept: 'application/json' } })
  assert.equal(missing.status, 404)
  assert.match(missing.headers.get('content-type') ?? '', /^text\/plain/)
} finally {
  real.lookup = original
  server.close()
}
console.log('mime-shim: ok')
