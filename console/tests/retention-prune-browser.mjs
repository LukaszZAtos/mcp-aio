// R537: real-browser E2E for the operator retention cleanup flow:
// dry-run preview -> confirmation -> real prune, plus prune audit history,
// orphan report downloads and state cleanup. Run after `npm run build`.
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { existsSync, readdirSync } from 'node:fs'
import { mkdir, mkdtemp, readFile, rm, utimes, writeFile } from 'node:fs/promises'
import { homedir, tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createServer } from 'node:net'
import { chromium } from 'playwright-core'

const consoleRoot = dirname(dirname(fileURLToPath(import.meta.url)))
const TOKEN = 'r537-retention-e2e-token'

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

async function signIn(page, base) {
  await page.goto(`${base}/?lang=en&view=call-health`, { waitUntil: 'domcontentloaded' })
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
  const callHealth = page.locator('[data-nav-id="call-health"]').first()
  await callHealth.waitFor({ state: 'attached', timeout: 20_000 })
  await callHealth.evaluate((element) => element.click())
}

function seedTasks() {
  const now = Date.now()
  const oldIso = new Date(now - 200 * 24 * 60 * 60_000).toISOString()
  const freshIso = new Date(now - 60_000).toISOString()
  const base = {
    ownerTokenId: null,
    recommendationId: 'high_error_rate:r537_tool',
    kind: 'high_error_rate',
    severity: 'high',
    subjectType: 'tool',
    subject: 'r537_tool',
    group: 'other',
    reason: 'R537 retention browser fixture',
    numbers: { errors: 2, calls: 4 },
    action: 'Fix r537_tool',
    status: 'resolved',
    createdAt: oldIso,
    updatedAt: oldIso,
    acceptedAt: oldIso,
    resolvedAt: oldIso,
    dismissedAt: null,
    evidence: { commit: 'r537e2e', recordedAt: oldIso },
    windowMinutes: 60,
    afterMinutes: 60,
    history: [],
    regressions: [],
  }
  return {
    version: 1,
    tasks: [
      { ...base, id: 'otk_r537_old', recommendationId: 'high_error_rate:r537_old', subject: 'r537_old' },
      { ...base, id: 'otk_r537_fresh', status: 'open', recommendationId: 'high_error_rate:r537_fresh', subject: 'r537_fresh', createdAt: freshIso, updatedAt: freshIso, acceptedAt: null, resolvedAt: null, evidence: undefined },
    ],
  }
}

const home = await mkdtemp(join(tmpdir(), 'r537-retention-'))
const port = await freePort()
const base = `http://127.0.0.1:${port}`
const orphanId = 'slaexp_aaaaaaaaaaaaaaaa'
const orphanPath = join(home, 'sla-metrics-exports', `${orphanId}.json`)
const tasksPath = join(home, 'observability-tasks.json')
let server = null
let browser = null
let log = ''
try {
  await mkdir(join(home, 'sla-metrics-exports'), { recursive: true })
  await writeFile(orphanPath, JSON.stringify({ marker: 'r537-orphan' }))
  const oldOrphanAt = new Date(Date.now() - 48 * 60 * 60_000)
  await utimes(orphanPath, oldOrphanAt, oldOrphanAt)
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
      AGENT_ENV_SLA_DIGEST_HOUR_UTC: '0',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  })
  const capture = (chunk) => { log = (log + String(chunk)).slice(-4000) }
  server.stdout?.on('data', capture)
  server.stderr?.on('data', capture)
  await waitForServer(base, 60_000)
  // Let the startup SLA watch pass the empty task store before seeding the task
  // fixture; otherwise that watch prunes the old task before the UI dry-run.
  await new Promise((done) => setTimeout(done, 1500))
  await writeFile(tasksPath, `${JSON.stringify(seedTasks())}\n`)

  const executablePath = findChromium()
  browser = await chromium.launch({ executablePath })
  const context = await browser.newContext({ viewport: { width: 1440, height: 1100 }, reducedMotion: 'reduce', locale: 'en' })
  const page = await context.newPage()
  page.setDefaultTimeout(20_000)
  const pageErrors = []
  page.on('pageerror', (error) => pageErrors.push(error.message))
  await signIn(page, base)

  const dryRunButton = page.locator('[data-retention-prune="dry-run"]').first()
  await dryRunButton.waitFor({ state: 'visible' })
  const csvLink = page.locator('[data-retention-orphans-download="csv"]').first()
  const jsonLink = page.locator('[data-retention-orphans-download="json"]').first()
  assert.equal(await csvLink.getAttribute('href'), '/api/observability/retention/orphans?format=csv')
  assert.equal(await jsonLink.getAttribute('href'), '/api/observability/retention/orphans?format=json')

  const csvResponse = await fetch(`${base}/api/observability/retention/orphans?format=csv`, { headers: { Authorization: `Bearer ${TOKEN}` } })
  assert.equal(csvResponse.status, 200)
  assert.match(String(csvResponse.headers.get('content-type')), /text\/csv/)
  assert.match(String(csvResponse.headers.get('content-disposition')), /attachment; filename="retention-orphans-/)
  const csvText = await csvResponse.text()
  assert.ok(csvText.startsWith('file,sizeBytes,mtimeAt,ageHours,olderThanOrphanMaxAge\r\n'))
  assert.ok(csvText.includes(orphanId), 'CSV report lists the orphan file')
  const jsonResponse = await fetch(`${base}/api/observability/retention/orphans?format=json`, { headers: { Authorization: `Bearer ${TOKEN}` } })
  assert.equal(jsonResponse.status, 200)
  const jsonReport = await jsonResponse.json()
  assert.ok(jsonReport.orphans.some((row) => row.id === orphanId), 'JSON report lists the orphan file')
  // The panel links must download with the in-memory bearer token, not a bare 401 URL.
  const [csvDownload] = await Promise.all([page.waitForEvent('download'), csvLink.click()])
  assert.match(csvDownload.suggestedFilename(), /^retention-orphans-.*\.csv$/)
  const csvDownloaded = await readFile(await csvDownload.path(), 'utf8')
  assert.ok(csvDownloaded.includes(orphanId), 'downloaded CSV from the panel lists the orphan file')
  const [jsonDownload] = await Promise.all([page.waitForEvent('download'), jsonLink.click()])
  assert.match(jsonDownload.suggestedFilename(), /^retention-orphans-.*\.json$/)
  const jsonDownloaded = JSON.parse(await readFile(await jsonDownload.path(), 'utf8'))
  assert.ok(jsonDownloaded.orphans.some((row) => row.id === orphanId), 'downloaded JSON from the panel lists the orphan file')

  // Dry-run: preview appears, confirm button appears, but disk state is untouched.
  await dryRunButton.click()
  const confirmButton = page.locator('[data-retention-prune="confirm"]').first()
  await confirmButton.waitFor({ state: 'visible' })
  await page.locator('[data-retention-prune-message]').first().waitFor({ state: 'visible' })
  const beforeTasks = JSON.parse(await readFile(tasksPath, 'utf8'))
  assert.ok(beforeTasks.tasks.some((task) => task.id === 'otk_r537_old'), 'dry-run keeps the old task')
  assert.ok(existsSync(orphanPath), 'dry-run keeps the orphan file')
  assert.equal(existsSync(join(home, 'observability-tasks-archive')), false, 'dry-run writes no archive')

  // Confirm: real prune drops and archives the old task, removes the orphan file.
  await confirmButton.click()
  await confirmButton.waitFor({ state: 'detached', timeout: 20_000 })
  await page.waitForFunction(() => {
    const node = document.querySelector('[data-retention-prune-message]')
    return Boolean(node && node.textContent && node.textContent.trim().length > 0)
  })
  const afterTasks = JSON.parse(await readFile(tasksPath, 'utf8'))
  assert.equal(afterTasks.tasks.some((task) => task.id === 'otk_r537_old'), false, 'real prune drops the old task')
  assert.ok(afterTasks.tasks.some((task) => task.id === 'otk_r537_fresh'), 'real prune keeps the fresh task')
  assert.equal(existsSync(orphanPath), false, 'real prune removes the orphan file')
  const archiveDir = join(home, 'observability-tasks-archive')
  const archiveFiles = (await readdirSync(archiveDir)).filter((name) => name.endsWith('.jsonl'))
  assert.equal(archiveFiles.length, 1, 'real prune writes one archive segment')
  const archivedLines = (await readFile(join(archiveDir, archiveFiles[0]), 'utf8')).trim().split('\n').map((line) => JSON.parse(line))
  assert.ok(archivedLines.some((task) => task.id === 'otk_r537_old'), 'old task is archived before deletion')

  // Audit history shows both dry-run and applied events; the mode filter narrows them.
  await page.waitForFunction(() => document.querySelectorAll('[data-retention-audit-row]').length >= 2, null, { timeout: 20_000 })
  const rowModes = await page.locator('[data-retention-audit-row]').evaluateAll((rows) => rows.map((row) => row.getAttribute('data-retention-audit-dry-run')))
  assert.ok(rowModes.includes('true'), 'audit history includes the dry-run event')
  assert.ok(rowModes.includes('false'), 'audit history includes the applied event')
  await page.locator('[data-retention-audit-filter="dryRun"]').selectOption('false')
  await page.locator('[data-retention-audit-action="apply"]').click()
  await page.waitForFunction(() => {
    const rows = [...document.querySelectorAll('[data-retention-audit-row]')]
    return rows.length === 1 && rows[0]?.getAttribute('data-retention-audit-dry-run') === 'false'
  }, null, { timeout: 20_000 })
  await page.locator('[data-retention-audit-action="reset"]').click()
  await page.waitForFunction(() => document.querySelectorAll('[data-retention-audit-row]').length >= 2, null, { timeout: 20_000 })
  assert.deepEqual(pageErrors, [], 'the retention panel raises no page errors')
  console.log('PASS retention-prune browser E2E (dry-run -> confirm -> real prune, orphan reports, audit history, cleanup)')
} catch (error) {
  console.error('retention-prune browser E2E failed:', error)
  if (log) console.error('--- server log tail ---\n' + log)
  process.exitCode = 1
} finally {
  await browser?.close().catch(() => undefined)
  if (server) {
    server.kill('SIGTERM')
    await new Promise((done) => { server.once('exit', done); setTimeout(() => { server.kill('SIGKILL'); done() }, 3000) })
  }
  await rm(home, { recursive: true, force: true })
  assert.equal(existsSync(home), false, 'temporary retention state is removed after the test')
}
