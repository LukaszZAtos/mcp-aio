/**
 * R574: mock-live integration test for the site-version `proof-and-live` job.
 * It runs the same two checks in sequence: proof freshness in a temp git repo
 * and check-site-build.mjs against a local HTTP server. It proves PASS and
 * rejects a mismatched build id, a 404 language page and a wrong <html lang>.
 * Run from console/: npx tsx tests/r574-site-version-mock-live.test.ts
 */
import assert from 'node:assert/strict'
import { execFileSync, spawn, spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

type Mode = 'ok' | 'mismatch-build-id' | 'missing-language-page' | 'wrong-html-lang'

const consoleRoot = join(dirname(fileURLToPath(import.meta.url)), '..')
const repoRoot = join(consoleRoot, '..')
const siteScript = join(repoRoot, 'scripts', 'check-site-build.mjs')
const proofScript = join(consoleRoot, 'scripts', 'check-proof-freshness.mjs')
const fonts = ['jetbrains-mono-latin-ext.woff2', 'jost-latin-ext.woff2', 'source-serif-4-latin-ext.woff2']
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
  const rules = fonts.map((font) => `@font-face{font-family:"Test";src:url(/fonts/${font}) format("woff2");unicode-range:U+100-2BA,U+2BD-2C5}`).join('')
  const build = mode === 'mismatch-build-id' ? 'otherbuild' : 'testbuild'
  const htmlLang = mode === 'wrong-html-lang' && lang === 'fr' ? 'en' : lang
  return `<!doctype html><html lang="${htmlLang}"><head><meta name="mcp-aio-build" content="${build}"><title>${TITLES[lang]}</title><meta name="description" content="${DESCRIPTIONS[lang]}"><link rel="preload" href="/fonts/jost-latin.woff2" as="font" type="font/woff2" crossorigin /><link rel="modulepreload" crossorigin href="/assets/mod-a-1234abcd.js"><link rel="modulepreload" href="/assets/mod-b-5678efgh.js"><style>${rules}</style></head><body><script type="module" src="/assets/index-test.js"></script></body></html>`
}

function makeProofRepo(): { root: string; cleanup: () => void } {
  const root = mkdtempSync(join(tmpdir(), 'r574-site-version-proof-'))
  const git = (args: string[]) => execFileSync('git', ['-C', root, ...args], { encoding: 'utf8' }).trim()
  git(['init', '-q', '-b', 'main'])
  git(['config', 'user.email', 'r574@example.invalid'])
  git(['config', 'user.name', 'R574'])
  mkdirSync(join(root, 'console/src'), { recursive: true })
  mkdirSync(join(root, 'console/docs/proof'), { recursive: true })
  writeFileSync(join(root, 'console/src/app.ts'), 'export const a = 1\n')
  writeFileSync(join(root, 'console/docs/proof/R574-audit.md'), '# R574\n\nCI run: success\nDeploy: succeeded\n')
  git(['add', '.'])
  git(['commit', '-q', '-m', 'feat(R574): mock-live fixture'])
  return { root, cleanup: () => rmSync(root, { recursive: true, force: true }) }
}

function runProof(root: string) {
  return spawnSync(process.execPath, [proofScript, '--root', root], { encoding: 'utf8' })
}

function runSiteCheck(base: string): Promise<{ status: number | null; output: string }> {
  return new Promise((resolve) => {
    const child = spawn(process.execPath, [siteScript, '--expected', 'testbuild'], {
      cwd: repoRoot,
      env: { ...process.env, SITE_URL: base, SITE_LIVE_WAIT_MS: '0' },
    })
    let output = ''
    child.stdout?.on('data', (chunk) => { output += String(chunk) })
    child.stderr?.on('data', (chunk) => { output += String(chunk) })
    child.on('close', (status) => resolve({ status, output }))
  })
}

async function withMockSite(mode: Mode, run: (base: string) => Promise<void>) {
  const server = createServer((req, res) => {
    const url = new URL(req.url ?? '/', 'http://127.0.0.1')
    if (url.pathname === '/' || url.pathname === '/index.html') {
      const lang = url.searchParams.get('lang') ?? 'en'
      if (mode === 'missing-language-page' && lang === 'de') {
        res.writeHead(404, { 'content-type': 'text/html', 'cache-control': 'no-store' })
        res.end('missing')
        return
      }
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'public, max-age=0, s-maxage=60' })
      res.end(htmlFor(mode, lang))
      return
    }
    if (url.pathname === '/assets/index-test.js') {
      res.writeHead(200, { 'content-type': 'text/javascript', 'cache-control': 'public, max-age=31536000, immutable' })
      res.end('console.log("fixture")')
      return
    }
    if (url.pathname === '/assets/mod-a-1234abcd.js' || url.pathname === '/assets/mod-b-5678efgh.js') {
      res.writeHead(200, { 'content-type': 'text/javascript', 'cache-control': 'public, max-age=31536000, immutable' })
      res.end('export const fixture = 1')
      return
    }
    if (url.pathname === '/fonts/jost-latin.woff2' || (url.pathname.startsWith('/fonts/') && fonts.includes(url.pathname.slice('/fonts/'.length)))) {
      res.writeHead(200, { 'content-type': 'font/woff2', 'cache-control': 'public, max-age=31536000, immutable' })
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

const proofRepo = makeProofRepo()
try {
  // Step 1 of proof-and-live: proof freshness passes on a clean fixture.
  const proof = runProof(proofRepo.root)
  assert.equal(proof.status, 0, proof.stderr || proof.stdout)
  assert.ok(proof.stdout.includes('PASS proof freshness: R574-audit.md'), proof.stdout)

  // Step 2 of proof-and-live: live build check on the mock site.
  await withMockSite('ok', async (base) => {
    const result = await runSiteCheck(base)
    assert.equal(result.status, 0, result.output)
    assert.ok(result.output.includes('site build check: PASS'), result.output)
  })

  await withMockSite('mismatch-build-id', async (base) => {
    const result = await runSiteCheck(base)
    assert.equal(result.status, 1, 'mismatched build id must fail proof-and-live')
    assert.ok(result.output.includes('does not match main build'), result.output)
  })

  await withMockSite('missing-language-page', async (base) => {
    const result = await runSiteCheck(base)
    assert.equal(result.status, 1, '404 language page must fail proof-and-live')
    assert.ok(result.output.includes('answered HTTP 404'), result.output)
  })

  await withMockSite('wrong-html-lang', async (base) => {
    const result = await runSiteCheck(base)
    assert.equal(result.status, 1, 'wrong <html lang> must fail proof-and-live')
    assert.ok(result.output.includes('<html lang="en">') && result.output.includes('expected "fr"'), result.output)
  })

  console.log('PASS R574 site-version mock-live: proof-and-live passes on mock site; mismatched build id, 404 language page and wrong <html lang> all rejected')
} finally {
  proofRepo.cleanup()
}
