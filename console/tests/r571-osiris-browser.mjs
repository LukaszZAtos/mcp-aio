// R571: real-browser E2E for the Audit view osiris-lite regression CSV export.
// Covers client-side minZeroRegressionPct validation, file download, CSV header,
// zero-base rows and server validation/filtering. Run after `npm run build`.
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { existsSync, readdirSync } from 'node:fs'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { homedir, tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createServer } from 'node:net'
import { chromium } from 'playwright-core'

const consoleRoot = dirname(dirname(fileURLToPath(import.meta.url)))
const LANGS = ['en', 'pl', 'de', 'es', 'fr', 'uk']
const TOKEN = 'r571-osiris-e2e-token'
const HEADER = 'metric,previousRound,currentRound,before,after,delta,deltaPct,zeroBase,growthFromZeroPct,direction'
const ZERO_ROW = 'read5,30,31,0,2,2,,true,200,higher-is-worse'

function freePort() {
  return new Promise((resolve, reject) => {
    const probe = createServer()
    probe.once('error', reject)
    probe.listen(0, '127.0.0.1', () => {
      const address = probe.address()
      const port = typeof address === 'object' && address ? address.port : 0
      probe.close(() => resolve(port))
    })
  })
}

function findChromium() {
  if (process.env.CHROMIUM_PATH && existsSync(process.env.CHROMIUM_PATH)) return process.env.CHROMIUM_PATH
  const cache = process.env.PLAYWRIGHT_BROWSERS_PATH ?? join(homedir(), '.cache/ms-playwright')
  if (!existsSync(cache)) return undefined
  const builds = readdirSync(cache).sort().reverse()
  for (const build of builds.filter((name) => name.startsWith('chromium_headless_shell-'))) {
    const candidate = join(cache, build, 'chrome-linux/headless_shell')
    if (existsSync(candidate)) return candidate
  }
  for (const build of builds.filter((name) => name.startsWith('chromium-'))) {
    const candidate = join(cache, build, 'chrome-linux/chrome')
    if (existsSync(candidate)) return candidate
  }
  return undefined
}

async function waitForServer(base, deadlineMs) {
  const stop = Date.now() + deadlineMs
  let last = 'no answer'
  while (Date.now() < stop) {
    try {
      const answer = await fetch(`${base}/api/auth/status`)
      if (answer.ok) return
      last = `HTTP ${answer.status}`
    } catch (error) {
      last = error instanceof Error ? error.message : String(error)
    }
    await new Promise((done) => setTimeout(done, 250))
  }
  throw new Error(`The console did not answer on ${base} within ${deadlineMs} ms (${last}).`)
}

async function signInToAudit(page, base, lang) {
  await page.goto(`${base}/?lang=${lang}&view=audit`, { waitUntil: 'domcontentloaded' })
  const passcode = page.locator('#auth-credential')
  const navigation = page.locator('[data-nav-id]')
  await page.locator('#auth-credential, [data-nav-id]').first().waitFor({ state: 'visible', timeout: 20_000 })
  if ((await passcode.count()) > 0) {
    await passcode.fill(TOKEN)
    const confirm = page.locator('#auth-confirm')
    if ((await confirm.count()) > 0) await confirm.fill(TOKEN)
    await passcode.press('Enter')
  }
  await navigation.first().waitFor({ state: 'visible', timeout: 20_000 })
  const audit = page.locator('[data-nav-id="audit"]').first()
  await audit.waitFor({ state: 'attached', timeout: 20_000 })
  await audit.evaluate((element) => element.click())
  await page.locator('[data-osiris-regressions-input]').waitFor({ state: 'visible', timeout: 20_000 })
}

const home = await mkdtemp(join(tmpdir(), 'r571-osiris-'))
const port = await freePort()
const base = `http://127.0.0.1:${port}`
let server = null
let browser = null
let log = ''
try {
  const proof = join(home, 'osiris-lite', 'docs', 'proof')
  await mkdir(proof, { recursive: true })
  await writeFile(join(proof, 'R30-bench.json'), JSON.stringify({ round: 'R30', read5: 0, read50: 20, longestLoopGapMs: 100 }))
  await writeFile(join(proof, 'R31-bench.json'), JSON.stringify({ round: 'R31', read5: 2, read50: 30, longestLoopGapMs: 150 }))
  const tsx = process.platform === 'win32' ? 'tsx.cmd' : 'tsx'
  server = spawn(join(consoleRoot, 'node_modules', '.bin', tsx), ['server.ts'], {
    cwd: consoleRoot,
    env: {
      ...process.env,
      NODE_ENV: 'production',
      PORT: String(port),
      AGENT_ENV_HOME: home,
      AGENT_ENV_BIND_HOST: '127.0.0.1',
      AGENT_ENV_AUTO_UPDATE: '0',
      AGENT_ENV_SKILL_SYNC: '0',
      AGENT_ENV_DEMO: '',
      AGENT_ENV_UI_TOKEN: TOKEN,
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  })
  const capture = (chunk) => { log = (log + String(chunk)).slice(-4000) }
  server.stdout?.on('data', capture)
  server.stderr?.on('data', capture)
  await waitForServer(base, 60_000)

  // Server-side validation and filtering contract.
  const authHeaders = { Authorization: `Bearer ${TOKEN}` }
  for (const bad of ['abc', '-1', '100001', '1e3']) {
    const response = await fetch(`${base}/api/audit/osiris-regressions.csv?minZeroRegressionPct=${encodeURIComponent(bad)}`, { headers: authHeaders })
    assert.equal(response.status, 400, `server rejects minZeroRegressionPct=${bad}`)
  }
  const filteredResponse = await fetch(`${base}/api/audit/osiris-regressions.csv?minZeroRegressionPct=250`, { headers: authHeaders })
  assert.equal(filteredResponse.status, 200, 'server filters regressions at 250 percent')
  const filteredText = await filteredResponse.text()
  assert.ok(filteredText.startsWith(`${HEADER}\r\n`), 'filtered CSV header')
  assert.ok(!filteredText.includes('read5,'), 'zero-base read5 growth 200 is below 250 and filtered out')

  const executablePath = findChromium()
  browser = await chromium.launch({ executablePath })
  for (const lang of LANGS) {
    const context = await browser.newContext({ viewport: { width: 1440, height: 1000 }, reducedMotion: 'reduce', locale: lang, acceptDownloads: true })
    const page = await context.newPage()
    await signInToAudit(page, base, lang)
    const input = page.locator('[data-osiris-regressions-input]').first()
    const button = page.locator('[data-osiris-regressions-export]').first()
    for (const bad of ['-5', '100001', 'abc']) {
      await input.fill(bad)
      const error = page.locator('[data-osiris-regressions-error]').first()
      await error.waitFor({ state: 'visible', timeout: 5000 })
      assert.ok((await error.textContent())?.trim().length, `${lang}: invalid minZeroRegressionPct error text`)
      assert.equal(await input.getAttribute('aria-invalid'), 'true', `${lang}: invalid input marked aria-invalid for ${bad}`)
      assert.equal(await button.isDisabled(), true, `${lang}: export disabled for ${bad}`)
    }
    await input.fill('150')
    assert.equal(await page.locator('[data-osiris-regressions-error]').count(), 0, `${lang}: valid 150 clears validation error`)
    assert.equal(await input.getAttribute('aria-invalid'), 'false', `${lang}: valid input aria-invalid=false`)
    assert.equal(await button.isDisabled(), false, `${lang}: export enabled for 150`)
    const [download] = await Promise.all([page.waitForEvent('download'), button.click()])
    assert.equal(download.suggestedFilename(), 'osiris-regressions.csv', `${lang}: download filename`)
    const csv = await readFile(await download.path(), 'utf8')
    assert.ok(csv.startsWith(`${HEADER}\r\n`), `${lang}: downloaded CSV header`)
    assert.ok(csv.includes(ZERO_ROW), `${lang}: downloaded CSV includes zero-base read5 row with growth 200`)
    await page.locator('[data-osiris-regressions-status]').first().waitFor({ state: 'visible', timeout: 5000 })
    await context.close()
  }
  console.log('PASS Audit osiris-lite regression CSV: minZeroRegressionPct validation, file download, header, zero-base rows and server filter in six languages')
} catch (error) {
  console.error(log)
  throw error
} finally {
  if (browser) await browser.close()
  if (server) {
    server.kill('SIGTERM')
    await new Promise((done) => setTimeout(done, 500))
    server.kill('SIGKILL')
  }
  await rm(home, { recursive: true, force: true })
}
