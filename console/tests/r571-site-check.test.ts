/**
 * R571: check-site-build.mjs verifies font content-type: font/woff2 and
 * latin-ext CSS rules. Uses a local HTTP fixture server (no network).
 * Run from console/: npx tsx tests/r571-site-check.test.ts
 */
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { createServer } from 'node:http'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const consoleRoot = join(dirname(fileURLToPath(import.meta.url)), '..')
const repoRoot = join(consoleRoot, '..')
const script = join(repoRoot, 'scripts', 'check-site-build.mjs')
const fonts = ['jetbrains-mono-latin-ext.woff2', 'jost-latin-ext.woff2', 'source-serif-4-latin-ext.woff2']

type Mode = 'ok' | 'bad-content-type' | 'missing-css' | 'missing-preload'

function htmlFor(mode: Mode, lang: string): string {
  const rules = fonts.map((font) => {
    if (mode === 'missing-css' && font.startsWith('jost')) return ''
    return `@font-face{font-family:"Test";src:url(/fonts/${font}) format("woff2");unicode-range:U+100-2BA,U+2BD-2C5}`
  }).join('')
  const preload = mode === 'missing-preload' ? '' : '<link rel="preload" href="/fonts/jost-latin.woff2" as="font" type="font/woff2" crossorigin />'
  return `<!doctype html><html lang="${lang}"><head><meta name="mcp-aio-build" content="testbuild">${preload}<style>${rules}</style></head><body><script type="module" src="/assets/index-test.js"></script></body></html>`
}

async function withServer(mode: Mode, run: (base: string) => Promise<void>) {
  const server = createServer((req, res) => {
    const url = new URL(req.url ?? '/', 'http://127.0.0.1')
    if (url.pathname === '/' || url.pathname === '/index.html') {
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' })
      const lang = url.searchParams.get('lang') ?? 'en'
      res.end(htmlFor(mode, lang))
      return
    }
    if (url.pathname === '/assets/index-test.js') {
      res.writeHead(200, { 'content-type': 'text/javascript' })
      res.end('console.log("fixture")')
      return
    }
    const fontName = url.pathname.slice('/fonts/'.length)
    if (url.pathname === '/fonts/jost-latin.woff2') {
      res.writeHead(200, { 'content-type': 'font/woff2' })
      res.end(Buffer.from('wOF2preloadfixture'))
      return
    }
    if (url.pathname.startsWith('/fonts/') && fonts.includes(fontName)) {
      const contentType = mode === 'bad-content-type' && fontName.startsWith('jost') ? 'application/octet-stream' : 'font/woff2'
      res.writeHead(200, { 'content-type': contentType })
      res.end(Buffer.from('wOF2fixture'))
      return
    }
    res.writeHead(404)
    res.end('missing')
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()))
  const address = server.address()
  const port = typeof address === 'object' && address ? address.port : 0
  try {
    await run(`http://127.0.0.1:${port}/`)
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()))
  }
}

function check(base: string): Promise<{ status: number | null; output: string }> {
  return new Promise((resolve) => {
    const child = spawn(process.execPath, [script, '--expected', 'testbuild'], {
      cwd: repoRoot,
      env: { ...process.env, SITE_URL: base, SITE_LIVE_WAIT_MS: '0' },
    })
    let output = ''
    child.stdout?.on('data', (chunk) => { output += String(chunk) })
    child.stderr?.on('data', (chunk) => { output += String(chunk) })
    child.on('close', (status) => resolve({ status, output }))
  })
}

await withServer('ok', async (base) => {
  const result = await check(base)
  assert.equal(result.status, 0, result.output)
  assert.ok(result.output.includes('latin-ext CSS:    3 @font-face rules'), result.output)
  assert.ok(result.output.includes('content-type=font/woff2'), result.output)
  assert.ok(result.output.includes('site build check: PASS'), result.output)
  assert.ok(result.output.includes('preload font:     /fonts/jost-latin.woff2 HTTP 200 content-type=font/woff2'), result.output)
  assert.ok(result.output.includes('language pages:   en=testbuild pl=testbuild de=testbuild es=testbuild fr=testbuild uk=testbuild'), result.output)
})

await withServer('bad-content-type', async (base) => {
  const result = await check(base)
  assert.equal(result.status, 1, result.output)
  assert.ok(result.output.includes('expected font/woff2'), result.output)
})

await withServer('missing-css', async (base) => {
  const result = await check(base)
  assert.equal(result.status, 1, result.output)
  assert.ok(result.output.includes('latin-ext CSS missing'), result.output)
})

await withServer('missing-preload', async (base) => {
  const result = await check(base)
  assert.equal(result.status, 1, result.output)
  assert.ok(result.output.includes('missing a preload font link'), result.output)
})

console.log('PASS R571/R572 check-site-build: font content-type, latin-ext CSS rules, six language pages and preload font verified; wrong content-type, missing CSS and missing preload rejected')
