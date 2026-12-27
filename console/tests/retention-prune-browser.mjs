// R537/R538: real-browser E2E for the operator retention cleanup flow:
// dry-run preview -> confirmation -> real prune, plus prune audit history,
// orphan/audit report downloads and six-language switching. Run after `npm run build`.
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { existsSync, readdirSync } from 'node:fs'
import { mkdir, mkdtemp, readFile, rm, utimes, writeFile } from 'node:fs/promises'
import { homedir, tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createServer } from 'node:net'
import { chromium } from 'playwright-core'
import { gunzipSync } from 'node:zlib'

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
  const archiveFiles = (await readdirSync(archiveDir)).filter((name) => name.endsWith('.jsonl.gz'))
  assert.equal(archiveFiles.length, 1, 'real prune writes one gzip archive segment')
  assert.ok(existsSync(join(archiveDir, 'archive-manifest.json')), 'real prune writes the archive manifest')
  const manifest = JSON.parse(await readFile(join(archiveDir, 'archive-manifest.json'), 'utf8'))
  assert.equal(manifest.version, 1)
  assert.equal(manifest.segments.length, 1)
  assert.equal(manifest.totals.files, 1)
  assert.match(manifest.segments[0].sha256, /^[a-f0-9]{64}$/)
  const archivedLines = gunzipSync(await readFile(join(archiveDir, archiveFiles[0]))).toString('utf8').trim().split('\n').map((line) => JSON.parse(line))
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

  // R539: seed enough audit events for three pages (5 per page) and verify
  // before/after cursor navigation in both directions with consistent pages.
  for (let index = 0; index < 10; index += 1) {
    const seeded = await fetch(`${base}/api/observability/retention/prune`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${TOKEN}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ dryRun: true }),
    })
    assert.equal(seeded.status, 200, `seeded audit event ${index + 1}`)
  }
  await page.locator('[data-retention-audit-action="apply"]').click()
  await page.waitForFunction(() => document.querySelectorAll('[data-retention-audit-row]').length === 5, null, { timeout: 20_000 })
  const auditPageIds = () => page.locator('[data-retention-audit-row]').evaluateAll((rows) => rows.map((row) => row.getAttribute('data-retention-audit-row')))
  const auditPagingText = async () => (await page.locator('[data-retention-audit-paging]').textContent()) ?? ''
  const page1Ids = await auditPageIds()
  assert.equal(page1Ids.length, 5, 'audit page 1 has five rows')
  assert.match(await auditPagingText(), /3/, 'audit history reports three pages for at least 12 events')
  await page.locator('[data-retention-audit-nav="next"]').click()
  await page.waitForFunction((previousFirst) => {
    const rows = [...document.querySelectorAll('[data-retention-audit-row]')]
    return rows.length === 5 && rows[0]?.getAttribute('data-retention-audit-row') !== previousFirst
  }, page1Ids[0], { timeout: 20_000 })
  const page2Ids = await auditPageIds()
  assert.equal(new Set([...page1Ids, ...page2Ids]).size, 10, 'audit page 2 is disjoint from page 1')
  await page.locator('[data-retention-audit-nav="next"]').click()
  await page.waitForFunction((previousFirst) => {
    const rows = [...document.querySelectorAll('[data-retention-audit-row]')]
    return rows.length > 0 && rows.length < 5 && rows.every((row) => row.getAttribute('data-retention-audit-row') !== previousFirst)
  }, page2Ids[0], { timeout: 20_000 })
  const page3Ids = await auditPageIds()
  assert.ok(page3Ids.length >= 2 && page3Ids.length < 5, 'audit page 3 holds the remaining rows')
  assert.equal(new Set([...page1Ids, ...page2Ids, ...page3Ids]).size, page1Ids.length + page2Ids.length + page3Ids.length, 'audit pages do not overlap')
  await page.locator('[data-retention-audit-nav="prev"]').click()
  await page.waitForFunction((expectedFirst) => {
    const rows = [...document.querySelectorAll('[data-retention-audit-row]')]
    return rows.length === 5 && rows[0]?.getAttribute('data-retention-audit-row') === expectedFirst
  }, page2Ids[0], { timeout: 20_000 })
  assert.deepEqual(await auditPageIds(), page2Ids, 'prev from page 3 returns page 2')
  await page.locator('[data-retention-audit-nav="prev"]').click()
  await page.waitForFunction((expectedFirst) => {
    const rows = [...document.querySelectorAll('[data-retention-audit-row]')]
    return rows.length === 5 && rows[0]?.getAttribute('data-retention-audit-row') === expectedFirst
  }, page1Ids[0], { timeout: 20_000 })
  assert.deepEqual(await auditPageIds(), page1Ids, 'prev from page 2 returns page 1')

  // R538: audit export buttons download authenticated CSV and JSON from the panel.
  const auditCsvButton = page.locator('[data-retention-audit-export="csv"]').first()
  const auditJsonButton = page.locator('[data-retention-audit-export="json"]').first()
  await auditCsvButton.waitFor({ state: 'visible' })
  const [auditCsvDownload] = await Promise.all([page.waitForEvent('download'), auditCsvButton.click()])
  assert.match(auditCsvDownload.suggestedFilename(), /^retention-audit-\d{4}-\d{2}-\d{2}\.csv$/)
  const auditCsvDownloaded = await readFile(await auditCsvDownload.path(), 'utf8')
  assert.ok(auditCsvDownloaded.startsWith('id,ts,actor,actorTokenId,dryRun,changedStates,'), 'audit CSV has readable columns')
  assert.ok(auditCsvDownloaded.trim().split('\r\n').length >= 3, 'audit CSV lists dry-run and applied events')
  const [auditJsonDownload] = await Promise.all([page.waitForEvent('download'), auditJsonButton.click()])
  assert.match(auditJsonDownload.suggestedFilename(), /^retention-audit-\d{4}-\d{2}-\d{2}\.json$/)
  const auditJsonDownloaded = JSON.parse(await readFile(await auditJsonDownload.path(), 'utf8'))
  assert.equal(auditJsonDownloaded.format, 'json')
  assert.ok(auditJsonDownloaded.events.length >= 2, 'audit JSON lists both prune events')
  // R539: NDJSON export and eventId/count filters in the panel.
  const auditNdjsonButton = page.locator('[data-retention-audit-export="ndjson"]').first()
  await auditNdjsonButton.waitFor({ state: 'visible' })
  const [auditNdjsonDownload] = await Promise.all([page.waitForEvent('download'), auditNdjsonButton.click()])
  assert.match(auditNdjsonDownload.suggestedFilename(), /^retention-audit-\d{4}-\d{2}-\d{2}\.ndjson$/)
  const auditNdjsonText = await readFile(await auditNdjsonDownload.path(), 'utf8')
  const auditNdjsonRows = auditNdjsonText.trim().split('\n').map((line) => JSON.parse(line))
  assert.ok(auditNdjsonRows.length >= 12, 'audit NDJSON lists all seeded events')
  const auditFirstEventId = String(auditNdjsonRows[0].id)
  await page.locator('[data-retention-audit-filter="eventId"]').fill(auditFirstEventId)
  await page.locator('[data-retention-audit-action="apply"]').click()
  await page.waitForFunction((eventId) => {
    const rows = [...document.querySelectorAll('[data-retention-audit-row]')]
    return rows.length === 1 && rows[0]?.getAttribute('data-retention-audit-row') === eventId
  }, auditFirstEventId, { timeout: 20_000 })
  await page.locator('[data-retention-audit-filter="minCount"]').fill('0')
  await page.locator('[data-retention-audit-action="reset"]').click()
  await page.waitForFunction(() => document.querySelectorAll('[data-retention-audit-row]').length === 5, null, { timeout: 20_000 })

  // R540: edit schedule config, save, confirm manual run-now, trigger filter and actor-summary CSV.
  await page.locator('[data-retention-schedule-field="intervalMinutes"]').fill('120')
  await page.locator('[data-retention-schedule-field="orphanMaxAgeHours"]').fill('12')
  await page.locator('[data-retention-schedule-action="save"]').click()
  await page.locator('[data-retention-schedule-message]').waitFor({ state: 'visible', timeout: 20_000 })
  assert.equal(await page.locator('[data-retention-schedule-field="intervalMinutes"]').inputValue(), '120')
  await page.locator('[data-retention-schedule-action="run-now"]').click()
  await page.locator('[data-retention-schedule-run-confirm]').waitFor({ state: 'visible', timeout: 10_000 })
  await page.locator('[data-retention-schedule-action="run-now-confirm"]').click()
  await page.waitForFunction(() => {
    const text = document.querySelector('[data-retention-schedule-message]')?.textContent ?? ''
    return text.length > 0 && !document.querySelector('[data-retention-schedule-run-confirm]')
  }, null, { timeout: 20_000 })
  await page.locator('[data-retention-audit-filter="trigger"]').selectOption('operator')
  await page.locator('[data-retention-audit-action="apply"]').click()
  await page.waitForFunction(() => document.querySelectorAll('[data-retention-audit-row]').length === 5, null, { timeout: 20_000 })
  const actorSummaryButton = page.locator('[data-retention-audit-export="actor-summary"]').first()
  await actorSummaryButton.waitFor({ state: 'visible' })
  const [actorSummaryDownload] = await Promise.all([page.waitForEvent('download'), actorSummaryButton.click()])
  assert.match(actorSummaryDownload.suggestedFilename(), /^retention-audit-actors-\d{4}-\d{2}-\d{2}\.csv$/)
  const actorSummaryText = await readFile(await actorSummaryDownload.path(), 'utf8')
  assert.ok(actorSummaryText.startsWith('actor,runs,changed,errors,dryRuns,applyRuns,'), 'actor summary CSV has counters per actor')
  // R541: alarm threshold field, schedule history restore with confirmation, per-actor period comparison CSV.
  await page.locator('[data-retention-schedule-field="alarmAfterIntervals"]').fill('3')
  await page.locator('[data-retention-schedule-action="save"]').click()
  await page.waitForFunction(() => (document.querySelector('[data-retention-schedule-message]')?.textContent ?? '').length > 0, null, { timeout: 20_000 })
  const restoreButtons = page.locator('[data-retention-schedule-history-restore]')
  await restoreButtons.first().waitFor({ state: 'visible', timeout: 20_000 })
  await restoreButtons.first().click()
  await page.locator('[data-retention-schedule-restore-confirm]').waitFor({ state: 'visible', timeout: 10_000 })
  await page.locator('[data-retention-schedule-action="restore-confirm"]').click()
  await page.waitForFunction(() => {
    const row = document.querySelector('[data-retention-schedule-history-row]')
    return row?.getAttribute('data-retention-schedule-history-event') === 'observability.retention.schedule.restored'
  }, null, { timeout: 20_000 })
  await page.locator('[data-retention-audit-filter="from"]').fill('2000-01-01T00:00:00Z')
  await page.locator('[data-retention-audit-filter="to"]').fill('2100-01-01T00:00:00Z')
  await page.locator('[data-retention-audit-filter="compareFrom"]').fill('2000-01-01T00:00:00Z')
  await page.locator('[data-retention-audit-filter="compareTo"]').fill('2100-01-01T00:00:00Z')
  const compareButton = page.locator('[data-retention-audit-export="actor-compare"]').first()
  await compareButton.waitFor({ state: 'visible' })
  const [compareDownload] = await Promise.all([page.waitForEvent('download'), compareButton.click()])
  assert.match(compareDownload.suggestedFilename(), /^retention-audit-compare-\d{4}-\d{2}-\d{2}\.csv$/)
  const compareText = await readFile(await compareDownload.path(), 'utf8')
  assert.ok(compareText.startsWith('actor,actorTokenIds,periodA_from,periodA_to,periodB_from,periodB_to,periodA_runs,'), 'comparison CSV has period A/B columns per actor')
  await page.locator('[data-retention-audit-action="reset"]').click()
  await page.waitForFunction(() => document.querySelectorAll('[data-retention-audit-row]').length === 5, null, { timeout: 20_000 })

  // R542: escalation/templates fields, diff preview + bulk approval, alarm deliveries, audit grouping/XLSX/JSON and saved views.
  await page.locator('[data-retention-schedule-field="alarmEscalationIntervals"]').fill('1')
  await page.locator('[data-retention-schedule-field="alarmWebhookTemplate"]').fill('E2E-WEBHOOK {{level}} {{alarmCodes}}')
  await page.locator('[data-retention-schedule-field="alarmPagingTemplate"]').fill('E2E-PAGE {{level}} {{alarmReasons}}')
  await page.locator('[data-retention-schedule-field="stateLimits"]').fill('{"chain":{"maxEntries":9},"exports":{"maxFiles":3}}')
  await page.locator('[data-retention-schedule-action="preview"]').click()
  await page.locator('[data-retention-schedule-diff]').waitFor({ state: 'visible', timeout: 20_000 })
  const diffText = (await page.locator('[data-retention-schedule-diff]').textContent()) ?? ''
  assert.ok(diffText.includes('stateLimits'), 'preview diff lists state limits')
  assert.ok(diffText.includes('alarmEscalationIntervals'), 'preview diff lists escalation interval')
  await page.locator('[data-retention-schedule-action="bulk-approve"]').click()
  await page.locator('[data-retention-schedule-action="bulk-approve-confirm"]').click()
  await page.waitForFunction(() => !document.querySelector('[data-retention-schedule-diff]') && (document.querySelector('[data-retention-schedule-message]')?.textContent ?? '').length > 0, null, { timeout: 20_000 })
  await page.locator('[data-retention-alarm-deliveries]').waitFor({ state: 'visible' })
  await page.locator('[data-retention-alarm-refresh]').click()
  await page.locator('[data-retention-audit-group="trigger"]').click()
  const compareXlsxButton = page.locator('[data-retention-audit-export="compare-xlsx"]').first()
  await compareXlsxButton.waitFor({ state: 'visible' })
  await page.locator('[data-retention-audit-filter="from"]').fill('2000-01-01T00:00:00Z')
  await page.locator('[data-retention-audit-filter="to"]').fill('2100-01-01T00:00:00Z')
  await page.locator('[data-retention-audit-filter="compareFrom"]').fill('2000-01-01T00:00:00Z')
  await page.locator('[data-retention-audit-filter="compareTo"]').fill('2100-01-01T00:00:00Z')
  const [compareXlsxDownload] = await Promise.all([page.waitForEvent('download'), compareXlsxButton.click()])
  assert.match(compareXlsxDownload.suggestedFilename(), /^retention-audit-compare-\d{4}-\d{2}-\d{2}\.xlsx$/)
  const compareXlsxBytes = await readFile(await compareXlsxDownload.path())
  assert.equal(compareXlsxBytes.subarray(0, 2).toString('latin1'), 'PK', 'compare XLSX download is a zip workbook')
  const compareJsonButton = page.locator('[data-retention-audit-export="compare-json"]').first()
  const [compareJsonDownload] = await Promise.all([page.waitForEvent('download'), compareJsonButton.click()])
  assert.match(compareJsonDownload.suggestedFilename(), /^retention-audit-compare-\d{4}-\d{2}-\d{2}\.json$/)
  const compareJsonData = JSON.parse(await readFile(await compareJsonDownload.path(), 'utf8'))
  assert.equal(compareJsonData.groupBy, 'trigger')
  assert.ok(Array.isArray(compareJsonData.changesByActor))
  const xlsxButton = page.locator('[data-retention-audit-export="xlsx"]').first()
  const [xlsxDownload] = await Promise.all([page.waitForEvent('download'), xlsxButton.click()])
  assert.match(xlsxDownload.suggestedFilename(), /^retention-audit-(trigger|actor|token)s?-.*\.xlsx$/)
  assert.equal((await readFile(await xlsxDownload.path())).subarray(0, 2).toString('latin1'), 'PK')
  await page.locator('[data-retention-audit-view-name]').fill('R542 E2E trigger view')
  await page.locator('[data-retention-audit-view-save]').click()
  const viewApply = page.locator('[data-retention-audit-view-apply]').first()
  await viewApply.waitFor({ state: 'visible', timeout: 20_000 })
  assert.ok(((await page.locator('[data-retention-audit-views]').textContent()) ?? '').includes('R542 E2E trigger view'))
  await viewApply.click()
  await page.locator('[data-retention-audit-action="reset"]').click()
  await page.waitForFunction(() => document.querySelectorAll('[data-retention-audit-row]').length === 5, null, { timeout: 20_000 })
  const viewDelete = page.locator('[data-retention-audit-view-delete]').first()
  await viewDelete.click()
  await page.waitForFunction(() => !((document.querySelector('[data-retention-audit-views]')?.textContent) ?? '').includes('R542 E2E trigger view'), null, { timeout: 20_000 })

  // R538: switch through all six languages and check key retention texts.
  const expectedTexts = {
    en: {
      pruneDryRun: 'Preview cleanup (dry-run)',
      auditTitle: 'Cleanup audit history',
      auditExportCsv: 'Export audit (CSV)',
      auditExportJson: 'Export audit (JSON)',
      orphansDownloadCsv: 'Download orphan report (CSV)',
      orphansDownloadJson: 'Download orphan report (JSON)',
    },
    pl: {
      pruneDryRun: 'Podgląd czyszczenia (dry-run)',
      auditTitle: 'Historia audytu czyszczenia',
      auditExportCsv: 'Eksport audytu (CSV)',
      auditExportJson: 'Eksport audytu (JSON)',
      orphansDownloadCsv: 'Pobierz raport osieroconych plików (CSV)',
      orphansDownloadJson: 'Pobierz raport osieroconych plików (JSON)',
    },
    de: {
      pruneDryRun: 'Bereinigung prüfen (Dry-Run)',
      auditTitle: 'Bereinigungs-Auditverlauf',
      auditExportCsv: 'Audit exportieren (CSV)',
      auditExportJson: 'Audit exportieren (JSON)',
      orphansDownloadCsv: 'Bericht verwaister Dateien herunterladen (CSV)',
      orphansDownloadJson: 'Bericht verwaister Dateien herunterladen (JSON)',
    },
    es: {
      pruneDryRun: 'Vista previa de limpieza (dry-run)',
      auditTitle: 'Historial de auditoría de limpieza',
      auditExportCsv: 'Exportar auditoría (CSV)',
      auditExportJson: 'Exportar auditoría (JSON)',
      orphansDownloadCsv: 'Descargar informe de archivos huérfanos (CSV)',
      orphansDownloadJson: 'Descargar informe de archivos huérfanos (JSON)',
    },
    fr: {
      pruneDryRun: 'Aperçu du nettoyage (dry-run)',
      auditTitle: 'Historique d’audit du nettoyage',
      auditExportCsv: 'Exporter l’audit (CSV)',
      auditExportJson: 'Exporter l’audit (JSON)',
      orphansDownloadCsv: 'Télécharger le rapport des fichiers orphelins (CSV)',
      orphansDownloadJson: 'Télécharger le rapport des fichiers orphelins (JSON)',
    },
    uk: {
      pruneDryRun: 'Попередній перегляд очищення (dry-run)',
      auditTitle: 'Історія аудиту очищення',
      auditExportCsv: 'Експорт аудиту (CSV)',
      auditExportJson: 'Експорт аудиту (JSON)',
      orphansDownloadCsv: 'Завантажити звіт про осиротілі файли (CSV)',
      orphansDownloadJson: 'Завантажити звіт про осиротілі файли (JSON)',
    },
  }
  const languageTrigger = page.locator('[data-language-switch]').first()
  for (const language of ['pl', 'de', 'es', 'fr', 'uk', 'en']) {
    await languageTrigger.waitFor({ state: 'visible' })
    await languageTrigger.click()
    const option = page.locator(`[data-lang-option="${language}"]`).first()
    await option.waitFor({ state: 'visible' })
    await option.click()
    await page.keyboard.press('Escape')
    await page.locator('[data-lang-option]').first().waitFor({ state: 'hidden', timeout: 10_000 }).catch(() => undefined)
    const expected = expectedTexts[language]
    await page.waitForFunction(
      (text) => document.querySelector('[data-retention-prune="dry-run"]')?.textContent?.trim() === text,
      expected.pruneDryRun,
      { timeout: 10_000 },
    )
    assert.equal((await page.locator('[data-retention-prune="dry-run"]').first().textContent())?.trim(), expected.pruneDryRun, `${language} prune button`)
    assert.ok((await page.locator('[data-retention-audit]').first().textContent())?.includes(expected.auditTitle), `${language} audit title`)
    assert.equal((await page.locator('[data-retention-audit-export="csv"]').first().textContent())?.trim(), expected.auditExportCsv, `${language} audit CSV button`)
    assert.equal((await page.locator('[data-retention-audit-export="json"]').first().textContent())?.trim(), expected.auditExportJson, `${language} audit JSON button`)
    assert.equal((await page.locator('[data-retention-orphans-download="csv"]').first().textContent())?.trim(), expected.orphansDownloadCsv, `${language} orphan CSV link`)
    assert.equal((await page.locator('[data-retention-orphans-download="json"]').first().textContent())?.trim(), expected.orphansDownloadJson, `${language} orphan JSON link`)
  }
  assert.deepEqual(pageErrors, [], 'the retention panel raises no page errors')
  console.log('PASS retention-prune browser E2E (dry-run -> confirm -> real prune, orphan/audit reports, schedule edit/run-now, trigger filter/actor CSV, 6-language switch, cleanup)')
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
