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

type Mode = 'ok' | 'bad-content-type' | 'missing-css' | 'missing-preload' | 'bad-modulepreload' | 'english-leftover' | 'bad-cache-header' | 'bad-asset-cache' | 'bad-preload-content-type' | 'bad-shared-cache-header'

const TITLES: Record<string, string> = {
  en: 'Test site: the most complete working environment for an MCP agent',
  pl: 'Test: najpełniejsze środowisko pracy dla agenta MCP',
  de: 'Test: die vollständigste Arbeitsumgebung für einen MCP-Agenten',
  es: 'Test: el entorno de trabajo más completo para un agente MCP',
  fr: 'Test : l’environnement de travail le plus complet pour un agent MCP',
  uk: 'Test: найповніше робоче середовище для агента MCP',
}
const DESCRIPTIONS: Record<string, string> = {
  en: 'One MCP server with tools in 53 groups, console routes and translation keys.',
  pl: 'Jeden serwer MCP z narzędziami w 53 grupach, trasami konsoli i kluczami tłumaczeń.',
  de: 'Ein MCP-Server mit Werkzeugen in 53 Gruppen, Konsolenrouten und Übersetzungsschlüsseln.',
  es: 'Un servidor MCP con herramientas en 53 grupos, rutas de consola y claves de traducción.',
  fr: 'Un serveur MCP avec des outils dans 53 groupes, des routes de console et des clés de traduction.',
  uk: 'Один сервер MCP з інструментами в 53 групах, маршрутами консолі та ключами перекладу.',
}
function htmlFor(mode: Mode, lang: string): string {
  const rules = fonts.map((font) => {
    if (mode === 'missing-css' && font.startsWith('jost')) return ''
    return `@font-face{font-family:"Test";src:url(/fonts/${font}) format("woff2");unicode-range:U+100-2BA,U+2BD-2C5}`
  }).join('')
  const preload = mode === 'missing-preload' ? '' : '<link rel="preload" href="/fonts/jost-latin.woff2" as="font" type="font/woff2" crossorigin />'
  const extraPreloads = '<link rel="preload" href="/assets/style-1234abcd.css" as="style"><link rel="preload" href="/assets/hero-1234abcd.png" as="image"><link rel="preload" as="image" type="image/avif" imagesrcset="/images/hero-1234abcd-640.avif 640w, /images/hero-1234abcd-960.avif 960w" imagesizes="100vw">'
  const modulepreload = '<link rel="modulepreload" crossorigin href="/assets/mod-a-1234abcd.js"><link rel="modulepreload" href="/assets/mod-b-5678efgh.js">'
  const title = mode === 'english-leftover' && lang === 'pl' ? TITLES.en : TITLES[lang]!
  return `<!doctype html><html lang="${lang}"><head><meta name="mcp-aio-build" content="testbuild"><title>${title}</title><meta name="description" content="${DESCRIPTIONS[lang]}">${preload}${extraPreloads}${modulepreload}<style>${rules}</style></head><body><script type="module" src="/assets/index-test.js"></script></body></html>`
}

async function withServer(mode: Mode, run: (base: string) => Promise<void>) {
  const server = createServer((req, res) => {
    const url = new URL(req.url ?? '/', 'http://127.0.0.1')
    if (url.pathname === '/' || url.pathname === '/index.html') {
      const cacheControl = mode === 'bad-cache-header' ? 'public, max-age=3600' : mode === 'bad-shared-cache-header' ? 'public, max-age=0, s-maxage=31536000' : 'public, max-age=0, s-maxage=60'
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': cacheControl })
      const lang = url.searchParams.get('lang') ?? 'en'
      res.end(htmlFor(mode, lang))
      return
    }
    const assetCache = mode === 'bad-asset-cache' && url.pathname === '/assets/mod-a-1234abcd.js' ? 'public, max-age=600' : 'public, max-age=31536000, immutable'
    if (url.pathname === '/assets/index-test.js') {
      res.writeHead(200, { 'content-type': 'text/javascript', 'cache-control': 'public, max-age=31536000, immutable' })
      res.end('console.log("fixture")')
      return
    }
    if (url.pathname === '/assets/mod-a-1234abcd.js' || url.pathname === '/assets/mod-b-5678efgh.js') {
      const contentType = mode === 'bad-modulepreload' && url.pathname === '/assets/mod-b-5678efgh.js' ? 'text/html' : 'text/javascript'
      res.writeHead(200, { 'content-type': contentType, 'cache-control': assetCache })
      res.end('export const fixture = 1')
      return
    }
    if (url.pathname === '/assets/style-1234abcd.css') {
      const contentType = mode === 'bad-preload-content-type' ? 'text/javascript' : 'text/css'
      res.writeHead(200, { 'content-type': contentType, 'cache-control': 'public, max-age=31536000, immutable' })
      res.end('body{color:#111}')
      return
    }
    if (url.pathname === '/assets/hero-1234abcd.png') {
      res.writeHead(200, { 'content-type': 'image/png', 'cache-control': 'public, max-age=31536000, immutable' })
      res.end(Buffer.from([0x89, 0x50, 0x4e, 0x47]))
      return
    }
    if (url.pathname === '/images/hero-1234abcd-640.avif' || url.pathname === '/images/hero-1234abcd-960.avif') {
      res.writeHead(200, { 'content-type': 'image/avif', 'cache-control': 'public, max-age=31536000, immutable' })
      res.end(Buffer.from('avif-fixture'))
      return
    }
    const fontName = url.pathname.slice('/fonts/'.length)
    if (url.pathname === '/fonts/jost-latin.woff2') {
      res.writeHead(200, { 'content-type': 'font/woff2', 'cache-control': 'public, max-age=31536000, immutable' })
      res.end(Buffer.from('wOF2preloadfixture'))
      return
    }
    if (url.pathname.startsWith('/fonts/') && fonts.includes(fontName)) {
      const contentType = mode === 'bad-content-type' && fontName.startsWith('jost') ? 'application/octet-stream' : 'font/woff2'
      res.writeHead(200, { 'content-type': contentType, 'cache-control': 'public, max-age=31536000, immutable' })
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
  assert.ok(result.output.includes('modulepreloads:   2 JavaScript link(s) HTTP 200 content-type=text/javascript verified'), result.output)
  assert.ok(result.output.includes('preload assets:  6 preload/modulepreload asset link(s) HTTP 200 content-type verified'), result.output)
  assert.ok(result.output.includes('cache headers:   HTML max-age=0/no-cache verified; hashed /assets immutable long max-age verified'), result.output)
  assert.ok(result.output.includes('localized meta:'), result.output)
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

await withServer('bad-modulepreload', async (base) => {
  const result = await check(base)
  assert.equal(result.status, 1, result.output)
  assert.ok(result.output.includes('expected text/javascript'), result.output)
})

await withServer('english-leftover', async (base) => {
  const result = await check(base)
  assert.equal(result.status, 1, result.output)
  assert.ok(result.output.includes('title is still English'), result.output)
})

await withServer('bad-cache-header', async (base) => {
  const result = await check(base)
  assert.equal(result.status, 1, result.output)
  assert.ok(result.output.includes('has a long cache-control'), result.output)
})

await withServer('bad-asset-cache', async (base) => {
  const result = await check(base)
  assert.equal(result.status, 1, result.output)
  assert.ok(result.output.includes('hashed asset') && result.output.includes('immutable'), result.output)
})

await withServer('bad-shared-cache-header', async (base) => {
  const result = await check(base)
  assert.equal(result.status, 1, result.output)
  assert.ok(result.output.includes('has a long cache-control'), result.output)
})

await withServer('bad-preload-content-type', async (base) => {
  const result = await check(base)
  assert.equal(result.status, 1, result.output)
  assert.ok(result.output.includes('css asset') && result.output.includes('expected text/css'), result.output)
})

console.log('PASS R571/R572/R573/R574 check-site-build: font content-type, latin-ext CSS, six language pages, preload font, all preload/modulepreload assets, cache headers and localized meta verified; wrong content-type, missing CSS/preload, bad modulepreload, bad cache headers, bad preload content-type and English leftovers rejected')
