// R529: real-browser E2E for the Sources panel diff after a skill sync in all
// six console languages. The effectiveness export view stays covered in all six
// languages by tests/call-health-browser.mjs. Run after `npm run build` with CHROMIUM_PATH set or a
// Playwright Chromium installed in the shared cache.
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { existsSync, readdirSync } from 'node:fs'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { homedir, tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createServer } from 'node:net'
import { chromium } from 'playwright-core'

const consoleRoot = dirname(dirname(fileURLToPath(import.meta.url)))
const LANGS = ['en', 'pl', 'de', 'es', 'fr', 'uk']
const TOKEN = 'r529-sources-diff-e2e-token'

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

async function signIn(page, base, lang) {
  await page.goto(`${base}/?lang=${lang}`, { waitUntil: 'domcontentloaded' })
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
  const workspaceNav = page.locator('[data-nav-id="workspace"]').first()
  await workspaceNav.waitFor({ state: 'attached', timeout: 20_000 })
  await workspaceNav.evaluate((element) => element.click())
  const sourcesTabLabels = {
    en: 'Skill catalogues', pl: 'Katalogi Skilli', de: 'Skill-Kataloge',
    es: 'Catálogos de habilidades', fr: 'Catalogues de compétences', uk: 'Каталоги навичок',
  }
  const sourcesTab = page.locator('button').filter({ hasText: sourcesTabLabels[lang] }).first()
  await sourcesTab.waitFor({ state: 'visible', timeout: 20_000 })
  await sourcesTab.click()
}


const home = await mkdtemp(join(tmpdir(), 'r529-sources-diff-'))
const port = await freePort()
const base = `http://127.0.0.1:${port}`
let server = null
let browser = null
let log = ''
try {
  await mkdir(home, { recursive: true })
  const now = new Date().toISOString()
  await writeFile(join(home, 'sources.json'), JSON.stringify({
    version: 1,
    sources: [{
      id: 'r529-source', kind: 'url', label: 'R529 Catalog', target: 'https://example.test/catalog',
      path: '', ref: 'main', builtin: false, lastSyncAt: now, lastError: null,
    }],
  }, null, 2))
  await writeFile(join(home, 'skill-sync-state.json'), JSON.stringify({
    version: 1,
    runs: [{
      id: 'sync_r529_e2e', trigger: 'manual', startedAt: now, finishedAt: now, durationMs: 120,
      fetched: 1, skipped: 0, errors: 0, entries: 3,
      sources: [{
        id: 'r529-source', label: 'R529 Catalog', kind: 'url', status: 'ok', entries: 3,
        diff: {
          baseline: false, added: 1, removed: 1, changed: 1,
          addedSkills: ['new-skill'], removedSkills: ['old-skill'], changedSkills: ['tuned-skill'],
        },
      }],
      diff: { added: 1, removed: 1, changed: 1 },
    }],
    backoffs: {},
  }, null, 2))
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
  const capture = (chunk) => { log += String(chunk) }
  server.stdout?.on('data', capture)
  server.stderr?.on('data', capture)
  await waitForServer(base, 60_000)

  const executablePath = findChromium()
  browser = await chromium.launch({ executablePath })
  for (const lang of LANGS) {
    const context = await browser.newContext({ viewport: { width: 1440, height: 950 }, reducedMotion: 'reduce', locale: lang })
    const page = await context.newPage()
    page.setDefaultTimeout(20_000)
    const errors = []
    page.on('pageerror', (error) => errors.push(error.message))
    await signIn(page, base, lang)

    const diff = page.locator('[data-skill-sync-diff="changed"]').first()
    await diff.waitFor({ state: 'visible' })
    assert.equal(await diff.getAttribute('data-diff-added'), '1', `${lang}: added count is rendered`)
    assert.equal(await diff.getAttribute('data-diff-removed'), '1', `${lang}: removed count is rendered`)
    assert.equal(await diff.getAttribute('data-diff-changed'), '1', `${lang}: changed count is rendered`)
    const text = await diff.innerText()
    for (const marker of ['+new-skill', '-old-skill', '~tuned-skill']) {
      assert.ok(text.includes(marker), `${lang}: diff names include ${marker}`)
    }
    const panel = page.locator('[data-skill-sync-diff]').first()
    assert.ok((await panel.innerText()).length > 0, `${lang}: sync panel has copy`)
    assert.ok((await page.locator('body').innerText()).includes('R529 Catalog'), `${lang}: source list renders the seeded source`)
    assert.deepEqual(errors, [], `${lang}: no page errors`)
    await context.close()
    console.log(`PASS Sources sync diff in ${lang}`)
  }
  console.log('PASS Sources sync diff in all six languages')
} catch (error) {
  process.stderr.write(`Sources diff browser log:\n${log.replaceAll(TOKEN, '[redacted]')}\n`)
  throw error
} finally {
  await browser?.close().catch(() => undefined)
  if (server?.pid && server.exitCode === null) server.kill()
  await rm(home, { recursive: true, force: true }).catch(() => undefined)
}
