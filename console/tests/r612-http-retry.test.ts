/**
 * R612: bounded HTTP 429 retry for live-site checks.
 *
 * The live site answers 429 to GitHub Actions runner IPs while a normal
 * browser gets 200. The shared helper scripts/lib/http-retry.mjs retries a
 * rate-limited request with exponential backoff and Retry-After within a
 * bounded number of attempts and budget; every other status is returned as is.
 * These tests use no network: a fake request returns scripted responses.
 *
 * Run from console/:
 *   npx tsx tests/r612-http-retry.test.ts
 */
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { createServer } from 'node:http'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

import {
  HttpRetryError,
  RETRY_DEFAULTS,
  createLimiter,
  fetchWithRetry,
  parseRetryAfter,
  retryDelay,
} from '../../scripts/lib/http-retry.mjs'

const consoleRoot = join(dirname(fileURLToPath(import.meta.url)), '..')
const repoRoot = join(consoleRoot, '..')

type Scripted = [number, string?]

function scripted(...responses: Scripted[]) {
  const calls: string[] = []
  const delays: number[] = []
  const queue = [...responses]
  const request = async (url: string | URL) => {
    calls.push(String(url))
    const next = queue.shift()
    if (!next) throw new Error('test script ran out of responses')
    const [status, retryAfter] = next
    return new Response(null, { status, headers: retryAfter === undefined ? {} : { 'Retry-After': retryAfter } })
  }
  const pause = async (ms: number) => {
    delays.push(ms)
  }
  return { calls, delays, request, pause }
}

// 1. 429 with Retry-After (delta-seconds): the wait is at least the header value.
{
  const s = scripted([429, '7'], [200])
  const response = await fetchWithRetry('https://example.invalid/', {}, {
    request: s.request,
    pause: s.pause,
    baseDelayMs: 1000,
  })
  assert.equal(response.status, 200)
  assert.deepEqual(s.calls.length, 2, 'one retry after 429')
  assert.deepEqual(s.delays, [7000], 'Retry-After seconds is honored over the smaller backoff')
}

// 2. 429 with Retry-After as an HTTP date.
{
  const now = Date.parse('2027-01-02T00:00:00Z')
  const s = scripted([429, 'Sat, 02 Jan 2027 00:00:12 GMT'], [200])
  const response = await fetchWithRetry('https://example.invalid/', {}, {
    request: s.request,
    pause: s.pause,
    now: () => now,
    baseDelayMs: 1000,
  })
  assert.equal(response.status, 200)
  assert.deepEqual(s.delays, [12000], 'Retry-After HTTP date is honored')
  assert.equal(parseRetryAfter('Sat, 02 Jan 2027 00:00:12 GMT', now), 12000)
  assert.equal(parseRetryAfter('bad', now), null)
}

// 3. 429 without Retry-After: exponential backoff, capped at maxDelayMs.
{
  const s = scripted([429], [429], [429], [200])
  const response = await fetchWithRetry('https://example.invalid/', {}, {
    request: s.request,
    pause: s.pause,
    baseDelayMs: 2000,
    maxDelayMs: 5000,
  })
  assert.equal(response.status, 200)
  assert.deepEqual(s.delays, [2000, 4000, 5000], 'backoff doubles and is capped')
  assert.equal(retryDelay(0, null, { baseDelayMs: 2000, maxDelayMs: 5000 }), 2000)
  assert.equal(retryDelay(5, 9000, { baseDelayMs: 2000, maxDelayMs: 5000 }), 9000, 'Retry-After can extend the wait')
  assert.equal(retryDelay(5, null, { baseDelayMs: 2000, maxDelayMs: 5000 }), 5000, 'backoff stops at maxDelayMs')
}

// 4. 200 after two 429 attempts: succeeds on the third request.
{
  const s = scripted([429], [429], [200])
  const response = await fetchWithRetry('https://example.invalid/', {}, {
    request: s.request,
    pause: s.pause,
    baseDelayMs: 1000,
  })
  assert.equal(response.status, 200)
  assert.equal(s.calls.length, 3, 'two retries then success')
  assert.deepEqual(s.delays, [1000, 2000])
}

// 5. Exhaustion: a lasting 429 fails after maxAttempts with a readable error.
{
  const s = scripted([429], [429], [429], [429], [429], [429], [429])
  await assert.rejects(
    fetchWithRetry('https://example.invalid/page', {}, {
      request: s.request,
      pause: s.pause,
      maxAttempts: 6,
      baseDelayMs: 1000,
      totalBudgetMs: 60000,
    }),
    (error: unknown) => {
      assert.ok(error instanceof HttpRetryError, 'exhaustion throws HttpRetryError')
      assert.equal(error.status, 429)
      assert.equal(error.attempts, 6)
      assert.match(error.message, /answered HTTP 429 after 6 attempt/)
      return true
    },
  )
  assert.equal(s.calls.length, 6, 'exactly maxAttempts requests')
  assert.equal(s.delays.length, 5, 'no wait after the last attempt')
}

// 6. 404 and other non-429 statuses are not retried.
{
  for (const status of [404, 403, 500, 503]) {
    const s = scripted([status])
    const response = await fetchWithRetry('https://example.invalid/', {}, {
      request: s.request,
      pause: s.pause,
    })
    assert.equal(response.status, status)
    assert.equal(s.calls.length, 1, `${status} is asked once`)
    assert.deepEqual(s.delays, [], `${status} is not retried`)
  }
}

// 7. Retry-After above the single-wait limit fails at once, not after sleeping.
{
  const s = scripted([429, '9999'], [200])
  await assert.rejects(
    fetchWithRetry('https://example.invalid/', {}, {
      request: s.request,
      pause: s.pause,
      maxRetryAfterMs: 120000,
    }),
    /Retry-After .* above the 120 s limit/,
  )
  assert.equal(s.calls.length, 1, 'no request after an over-budget Retry-After')
  assert.deepEqual(s.delays, [])
}

// 8. The total budget stops a long retry chain before it sleeps past it.
{
  const s = scripted([429, '50'], [429, '50'], [429, '50'], [200])
  await assert.rejects(
    fetchWithRetry('https://example.invalid/', {}, {
      request: s.request,
      pause: s.pause,
      baseDelayMs: 50000,
      maxDelayMs: 50000,
      totalBudgetMs: 100000,
    }),
    /exceeds the remaining retry budget/,
  )
  assert.deepEqual(s.delays, [50000, 50000], 'it stops when the next wait no longer fits')
}

// 8b. Optional network-error retry (used by fetch-fonts.mjs): a connection
//     error is retried like a 429 and still fails after maxAttempts.
{
  let calls = 0
  const delays: number[] = []
  const request = async () => {
    calls += 1
    if (calls < 3) throw new Error('connect ETIMEDOUT')
    return new Response('ok', { status: 200 })
  }
  const response = await fetchWithRetry('https://example.invalid/font.woff2', {}, {
    request,
    pause: async (ms: number) => { delays.push(ms) },
    retryNetworkErrors: true,
    maxAttempts: 4,
    baseDelayMs: 1000,
  })
  assert.equal(response.status, 200)
  assert.equal(calls, 3)
  assert.deepEqual(delays, [1000, 2000], 'a connection error backs off like a 429')

  const always = scripted()
  let failing = 0
  await assert.rejects(
    fetchWithRetry('https://example.invalid/font.woff2', {}, {
      request: async () => {
        failing += 1
        throw new Error('connect ETIMEDOUT')
      },
      pause: always.pause,
      retryNetworkErrors: true,
      maxAttempts: 3,
      baseDelayMs: 1000,
    }),
    /failed after 3 attempt\(s\): connect ETIMEDOUT/,
  )
  assert.equal(failing, 3)
}

// 9. The limiter keeps parallel requests under the cap.
{
  const limit = createLimiter(2)
  let active = 0
  let peak = 0
  const task = async () => {
    active += 1
    peak = Math.max(peak, active)
    await new Promise((resolve) => setTimeout(resolve, 10))
    active -= 1
  }
  await Promise.all(Array.from({ length: 8 }, () => limit(task)))
  assert.equal(peak, 2, 'at most two requests at once')
  assert.equal(RETRY_DEFAULTS.maxConcurrent, 2)
}

// 10. End to end: check-site-build.mjs passes when the live page answers 429
//     twice and then the normal fixture; a lasting 429 fails with a clear line.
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
const htmlFor = (lang: string) => {
  const rules = fonts.map((font) => `@font-face{font-family:"Test";src:url(/fonts/${font}) format("woff2");unicode-range:U+100-2BA,U+2BD-2C5}`).join('')
  return `<!doctype html><html lang="${lang}"><head><meta name="mcp-aio-build" content="testbuild"><title>${TITLES[lang]}</title><meta name="description" content="${DESCRIPTIONS[lang]}"><link rel="preload" href="/fonts/jost-latin.woff2" as="font" type="font/woff2" crossorigin /><link rel="modulepreload" crossorigin href="/assets/mod-a-1234abcd.js"><link rel="modulepreload" href="/assets/mod-b-5678efgh.js"><style>${rules}</style></head><body><script type="module" src="/assets/index-test.js"></script></body></html>`
}

async function withLiveServer(mode: 'two-429-then-ok' | 'always-429', run: (base: string) => Promise<void>) {
  let pageHits = 0
  const server = createServer((req, res) => {
    const url = new URL(req.url ?? '/', 'http://127.0.0.1')
    if (url.pathname === '/' || url.pathname === '/index.html') {
      pageHits += 1
      if (mode === 'always-429' || pageHits <= 2) {
        res.writeHead(429, { 'retry-after': '0', 'content-type': 'text/plain' })
        res.end('rate limited')
        return
      }
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'public, max-age=0, s-maxage=60' })
      res.end(htmlFor(url.searchParams.get('lang') ?? 'en'))
      return
    }
    if (url.pathname === '/assets/index-test.js' || url.pathname === '/assets/mod-a-1234abcd.js' || url.pathname === '/assets/mod-b-5678efgh.js') {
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

function check(base: string): Promise<{ status: number | null; output: string }> {
  return new Promise((resolve) => {
    const child = spawn(process.execPath, [join(repoRoot, 'scripts', 'check-site-build.mjs'), '--expected', 'testbuild'], {
      cwd: repoRoot,
      env: {
        ...process.env,
        SITE_URL: base,
        SITE_LIVE_WAIT_MS: '0',
        // Keep the local test fast; the real defaults are in scripts/lib/http-retry.mjs.
        LIVE_RETRY_BASE_DELAY_MS: '1',
      },
    })
    let output = ''
    child.stdout?.on('data', (chunk) => { output += String(chunk) })
    child.stderr?.on('data', (chunk) => { output += String(chunk) })
    child.on('close', (status) => resolve({ status, output }))
  })
}

await withLiveServer('two-429-then-ok', async (base) => {
  const result = await check(base)
  assert.equal(result.status, 0, result.output)
  assert.ok(result.output.includes('site build check: PASS'), result.output)
  assert.ok(result.output.includes('HTTP 429'), 'the retry is logged')
})

await withLiveServer('always-429', async (base) => {
  const result = await check(base)
  assert.equal(result.status, 1, 'a lasting 429 still fails the job')
  assert.ok(result.output.includes('HTTP 429'), result.output)
  assert.match(result.output, /site build check: FAIL: .*HTTP 429/, result.output)
})

console.log(
  'PASS R612 HTTP retry: Retry-After seconds and date honored, backoff without header, 200 after two retries, exhaustion throws after maxAttempts, 404/403/500/503 are not retried, over-budget Retry-After and total budget fail fast, network-error retry for fetch-fonts works, the limiter caps concurrency, check-site-build passes after two 429s and fails on a lasting 429',
)
