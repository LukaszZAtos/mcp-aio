// R528: real-browser E2E for the Call health panel (task queue actions, SLA
// and escalation state, recommendation effectiveness and exports) in all six
// console languages. Run after `npm run build` with CHROMIUM_PATH set or a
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
const TOKEN = 'r528-call-health-e2e-token'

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
  await page.goto(`${base}/?lang=${lang}&view=call-health`, { waitUntil: 'domcontentloaded' })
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

function seedTask() {
  const now = Date.now()
  const old = new Date(now - 180 * 60_000).toISOString()
  const created = new Date(now - 2 * 24 * 60 * 60_000).toISOString()
  return {
    version: 1,
    tasks: [{
      id: 'otk_r528_e2e',
      ownerTokenId: null,
      recommendationId: 'high_error_rate:r528_e2e_tool',
      kind: 'high_error_rate',
      severity: 'high',
      subjectType: 'tool',
      subject: 'r528_e2e_tool',
      group: 'other',
      reason: 'R528 call health browser fixture',
      numbers: { errors: 2, calls: 4 },
      action: 'Fix r528_e2e_tool',
      status: 'open',
      createdAt: created,
      updatedAt: old,
      acceptedAt: created,
      resolvedAt: new Date(now - 3 * 24 * 60 * 60_000).toISOString(),
      dismissedAt: null,
      evidence: { commit: 'r528e2e', recordedAt: new Date(now - 3 * 24 * 60 * 60_000).toISOString() },
      windowMinutes: 60,
      afterMinutes: 60,
      history: [],
      regressions: [],
      regressed: true,
      regressionCount: 1,
      regressedAt: old,
      lastRegression: {
        at: old,
        actor: 'system:effect-watch',
        reason: 'REGRESSED',
        fromStatus: 'resolved',
        measurementId: 'm-r528-e2e',
        link: '/api/observability/tasks/otk_r528_e2e/report',
        trigger: 'error_rate',
        triggers: ['error_rate'],
        windowLabel: '1x',
        windowStatus: 'WORSE',
        calls: 4,
        errors: 2,
        detail: 'R528 call health browser fixture regression',
      },
      verified: false,
      verifiedAt: null,
      assignee: 'alice',
      team: 'platform',
      onCall: 'pager-primary',
      acknowledged: false,
      snoozedUntil: null,
      slaBreachedAt: old,
      escalationLevel: 2,
      escalationTarget: 'plat-oncall',
      secondLevelTarget: 'plat-lead',
      secondEscalatedAt: new Date(now - 60 * 60_000).toISOString(),
      lastReminderAt: null,
    }],
  }
}

const home = await mkdtemp(join(tmpdir(), 'r528-call-health-'))
const port = await freePort()
const base = `http://127.0.0.1:${port}`
let server = null
let browser = null
let log = ''
try {
  await mkdir(home, { recursive: true })
  await writeFile(join(home, 'observability-tasks.json'), `${JSON.stringify(seedTask())}\n`)
  const r532AlertAt = new Date(Date.now() - 2 * 60 * 60_000).toISOString()
  await writeFile(join(home, 'osiris-stall-alerts.json'), `${JSON.stringify({
    version: 1,
    keys: {},
    tasks: {},
    alerts: [
      { at: r532AlertAt, date: r532AlertAt.slice(0, 10), taskId: 'otk_r528_e2e', status: 'accepted', kind: 'osiris_query', subject: 'osiris_query', alertKind: 'initial', level: 1, ageMinutes: 1500, thresholdMinutes: 1440, routeKey: 'platform', queued: 1, outcomes: ['blocked'] },
      { at: r532AlertAt, date: r532AlertAt.slice(0, 10), taskId: 'otk_r528_e2e', status: 'accepted', kind: 'osiris_query', subject: 'osiris_query', alertKind: 'level2', level: 2, ageMinutes: 1500, thresholdMinutes: 1440, level2Minutes: 60, routeKey: 'platform', queued: 1, outcomes: ['blocked'] },
    ],
  })}\n`)
  const r530Old = new Date(Date.now() - 30 * 60_000).toISOString()
  const r530DeadJob = {
    id: 'sla_r530_dead',
    createdAt: r530Old,
    event: 'sla_breached',
    routeKey: 'platform',
    type: 'webhook',
    urlHash: '0000000000000000',
    dedupeKey: 'sla_breached:level1:platform:otk_r528_e2e:webhook:0000000000000000',
    status: 'dead_letter',
    attempts: 5,
    maxAttempts: 5,
    nextAttemptAt: r530Old,
    lastAttemptAt: r530Old,
    lastHttpStatus: null,
    lastOutcome: 'blocked',
    lastError: 'blocked private target',
    taskId: 'otk_r528_e2e',
    date: null,
    url: 'http://127.0.0.1:9/dead',
    body: '{}',
    deadLetteredAt: r530Old,
  }
  await writeFile(join(home, 'sla-deliveries.json'), `${JSON.stringify({ version: 1, deliveries: [], dedupe: {}, queue: [], deadLetters: [r530DeadJob] })}\n`)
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
      AGENT_ENV_SLA_ROUTES: JSON.stringify({
        platform: { level1: 'plat-oncall', level2: 'plat-lead' },
        default: { level1: 'default-oncall', level2: 'default-lead' },
      }),
      AGENT_ENV_SLA_SECOND_LEVEL_MINUTES: '30',
      AGENT_ENV_SLA_DIGEST_HOUR_UTC: '0',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  })
  const capture = (chunk) => { log = (log + String(chunk)).slice(-4000) }
  server.stdout?.on('data', capture)
  server.stderr?.on('data', capture)
  await waitForServer(base, 60_000)

  const executablePath = findChromium()
  browser = await chromium.launch({ executablePath })
  const latencyLimits = await fetch(`${base}/api/observability/tool-group-latency-limits`, {
    headers: { Authorization: `Bearer ${TOKEN}` },
  })
  assert.equal(latencyLimits.status, 200, 'R570 latency limits endpoint answers 200')
  const latencyLimitsBody = await latencyLimits.json()
  assert.equal(latencyLimitsBody.schemaVersion, 1, 'R570 latency limits schema version')
  assert.ok(latencyLimitsBody.observations >= 10, 'R570 latency limits uses at least 10 observations')
  assert.equal(Object.keys(latencyLimitsBody.limits).length, 8, 'R570 latency limits has 8 metrics')
  assert.equal(Object.keys(latencyLimitsBody.trend).length, 8, 'R570 latency limits trend has 8 metrics')
  const expectedEvaluation = latencyLimitsBody.trend.evaluationP95Ms
  assert.ok(expectedEvaluation && typeof expectedEvaluation.firstLimitMs === 'number' && typeof expectedEvaluation.lastLimitMs === 'number', 'R570 evaluation trend has limits')
  assert.ok(['up', 'down', 'flat'].includes(expectedEvaluation.direction), 'R570 trend direction is valid')
  console.log(`PASS Call health latency limits API: observations=${latencyLimitsBody.observations} limits=${Object.keys(latencyLimitsBody.limits).length}`)

  const seedExport = await fetch(`${base}/api/observability/sla/queue/metrics/export`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${TOKEN}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ format: 'json' }),
  })
  assert.equal(seedExport.status, 201, 'R533 seed signed SLA metrics export')
  for (const lang of LANGS) {
    const context = await browser.newContext({ viewport: { width: 1440, height: 950 }, reducedMotion: 'reduce', locale: lang })
    const page = await context.newPage()
    page.setDefaultTimeout(20_000)
    const errors = []
    page.on('pageerror', (error) => errors.push(error.message))
    await signIn(page, base, lang)
    const latencyPanel = page.locator('[data-latency-limits-panel]').first()
    await latencyPanel.waitFor({ state: 'visible', timeout: 20_000 })
    assert.equal(Number(await latencyPanel.getAttribute('data-latency-observations')), latencyLimitsBody.observations, `${lang}: latency panel shows API observations`)
    const latencyHeading = latencyPanel.locator('#latency-limits-heading').first()
    assert.ok((await latencyHeading.innerText()).trim().length > 0, `${lang}: latency panel heading is localized`)
    assert.equal((await latencyPanel.locator('[data-latency-limit-row]').count()), 8, `${lang}: latency panel renders 8 metric rows`)
    const evalRow = latencyPanel.locator('[data-latency-limit-row="evaluationP95Ms"]').first()
    assert.equal(Number(await evalRow.getAttribute('data-first-limit')), expectedEvaluation.firstLimitMs, `${lang}: panel first limit matches API`)
    assert.equal(Number(await evalRow.getAttribute('data-last-limit')), expectedEvaluation.lastLimitMs, `${lang}: panel last limit matches API`)
    assert.equal(await evalRow.getAttribute('data-direction'), expectedEvaluation.direction, `${lang}: panel direction matches API`)
    const browserLimits = await page.evaluate(async (token) => {
      const response = await fetch('/api/observability/tool-group-latency-limits', {
        headers: { Authorization: `Bearer ${token}` },
      })
      return { status: response.status, body: await response.json() }
    }, TOKEN)
    assert.equal(browserLimits.status, 200, `${lang}: browser fetch of latency limits endpoint succeeds`)
    assert.equal(browserLimits.body.trend.evaluationP95Ms.lastLimitMs, expectedEvaluation.lastLimitMs, `${lang}: browser endpoint matches rendered panel`)

    const actions = page.locator('[data-queue-actions]').first()
    await actions.waitFor({ state: 'visible' })
    assert.equal(await actions.locator('button').count(), 5, `${lang}: queue exposes all five actions`)
    const sla = page.locator('[data-queue-sla]').first()
    await sla.waitFor({ state: 'visible' })
    assert.equal(await sla.getAttribute('data-sla-state'), 'breached', `${lang}: SLA is breached`)
    assert.ok((await sla.innerText()).includes('180'), `${lang}: SLA shows the regression age`)
    const owner = page.locator('[data-queue-owner]').first()
    const ownerText = await owner.innerText()
    for (const value of ['alice', 'platform', 'pager-primary']) {
      assert.ok(ownerText.includes(value), `${lang}: owner label shows ${value}`)
    }
    const escalation = page.locator('[data-queue-escalation="2"]').first()
    await escalation.waitFor({ state: 'visible' })
    assert.ok((await escalation.innerText()).includes('plat-lead'), `${lang}: second-level target is visible`)

    const effectiveness = page.locator('[data-effectiveness]').first()
    await effectiveness.waitFor({ state: 'visible' })
    assert.equal(await page.locator('[data-effectiveness-alert="inactive"]').first().count(), 1, `${lang}: alert state is rendered`)
    const kind = page.locator('[data-effectiveness-kind="high_error_rate"]').first()
    await kind.waitFor({ state: 'visible' })
    assert.ok((await kind.innerText()).includes('high_error_rate'), `${lang}: per-kind row is visible`)
    assert.equal(await page.locator('[data-effectiveness-export="csv"]').first().getAttribute('href'), '/api/observability/recommendations/effectiveness?days=14&format=csv')
    assert.equal(await page.locator('[data-effectiveness-export="md"]').first().getAttribute('href'), '/api/observability/recommendations/effectiveness?days=14&format=md')
    const osiris = page.locator('[data-osiris]').first()
    await osiris.waitFor({ state: 'visible' })
    assert.ok((await osiris.innerText()).length > 0, `${lang}: osiris-lite loop panel is rendered`)
    const osirisLoop = page.locator('[data-osiris-loop]').first()
    await osirisLoop.waitFor({ state: 'visible' })
    assert.equal(await osirisLoop.getAttribute('data-osiris-loop-rate'), '0', `${lang}: osiris task loop metric is rendered`)
    const osirisStalled = page.locator('[data-osiris-stalled]').first()
    await osirisStalled.waitFor({ state: 'visible' })
    assert.equal(await osirisStalled.getAttribute('data-osiris-stalled'), '0', `${lang}: osiris stalled count is rendered`)
    const stallHistory = page.locator('[data-osiris-stall-history]').first()
    await stallHistory.waitFor({ state: 'visible' })
    assert.ok((await stallHistory.locator('[data-osiris-stall-history-row]').count()) >= 2, `${lang}: stall alert history rows are rendered`)
    const queuePanel = page.locator('[data-sla-queue]').first()
    await queuePanel.waitFor({ state: 'visible' })
    const slaChain = page.locator('[data-sla-chain-status="ok"]').first()
    await slaChain.waitFor({ state: 'visible' })
    assert.ok((await slaChain.innerText()).length > 0, `${lang}: SLA audit chain status is rendered`)
    const slaExportRow = page.locator('[data-sla-export-row]').first()
    await slaExportRow.waitFor({ state: 'visible' })
    const slaExportVerified = page.locator('[data-sla-export-verified="ok"]').first()
    await slaExportVerified.waitFor({ state: 'visible' })
    const slaExportDownload = page.locator('[data-sla-export-download]').first()
    assert.match(String(await slaExportDownload.getAttribute('href')), /\/api\/observability\/sla\/queue\/metrics\/exports\/slaexp_[a-f0-9]{16}\/download$/, `${lang}: signed export download link is rendered`)
    const recGroups = page.locator('[data-rec-groups]').first()
    await recGroups.waitFor({ state: 'visible' })
    const recNeverUsed = page.locator('[data-rec-never-used-count]').first()
    await recNeverUsed.waitFor({ state: 'visible' })
    const recToggle = page.locator('[data-rec-never-used-toggle]').first()
    await recToggle.waitFor({ state: 'visible' })
    await recToggle.click()
    const recCsv = page.locator('[data-rec-export="csv"]').first()
    assert.match(String(await recCsv.getAttribute('href')), /\/api\/observability\/recommendations\/export\?.*format=csv/, `${lang}: recommendation CSV export link is rendered`)
    const recJson = page.locator('[data-rec-export="json"]').first()
    assert.match(String(await recJson.getAttribute('href')), /\/api\/observability\/recommendations\/export\?.*format=json/, `${lang}: recommendation JSON export link is rendered`)
    const recNdjson = page.locator('[data-rec-export="ndjson"]').first()
    assert.match(String(await recNdjson.getAttribute('href')), /\/api\/observability\/recommendations\/export\?.*format=ndjson/, `${lang}: recommendation NDJSON export link is rendered`)
    const recGroup = page.locator('[data-rec-group]').first()
    await recGroup.waitFor({ state: 'visible' })
    const recGroupName = String(await recGroup.getAttribute('data-rec-group'))
    await recGroup.click()
    const recGroupClear = page.locator('[data-rec-group-clear]').first()
    await recGroupClear.waitFor({ state: 'visible' })
    assert.match(String(await page.locator('[data-rec-group]').first().getAttribute('data-rec-group-active')), /true/, `${lang}: clicked summary group is active`)
    assert.ok(String(await page.locator('[data-rec-export="ndjson"]').first().getAttribute('href')).includes(`group=${encodeURIComponent(recGroupName)}`), `${lang}: group filter is carried to export links`)
    await recGroupClear.click()
    await page.waitForFunction(() => !document.querySelector('[data-rec-group-clear]'), null, { timeout: 5000 })
    const deadLetter = page.locator('[data-sla-dead-letter="sla_r530_dead"]').first()
    await deadLetter.waitFor({ state: 'visible' })
    await page.locator('[data-sla-retry="sla_r530_dead"]').first().click()
    const retryMessage = page.locator('[data-sla-queue-retry-message]').first()
    await retryMessage.waitFor({ state: 'visible' })
    assert.ok((await retryMessage.innerText()).includes('blocked'), `${lang}: manual retry reports the outcome`)
    await deadLetter.waitFor({ state: 'visible' })
    await page.locator('[data-sla-metrics]').first().waitFor({ state: 'visible' })
    await page.locator('[data-sla-aging]').first().waitFor({ state: 'visible' })
    const slaHistory = page.locator('[data-sla-history]').first()
    await slaHistory.waitFor({ state: 'visible' })
    assert.ok((await slaHistory.locator('[data-sla-history-row]').count()) > 0, `${lang}: queue history rows are rendered`)
    const requeueAll = page.locator('[data-sla-requeue-all]').first()
    await requeueAll.waitFor({ state: 'visible' })
    await requeueAll.click()
    const requeueConfirm = page.locator('[data-sla-requeue-confirm]').first()
    await requeueConfirm.waitFor({ state: 'visible' })
    assert.equal(await page.locator('[data-sla-requeue-cancel]').first().count(), 1, `${lang}: bulk requeue has one confirm step with cancel`)
    await requeueConfirm.click()
    const requeueMessage = page.locator('[data-sla-requeue-message]').first()
    await requeueMessage.waitFor({ state: 'visible' })
    assert.ok((await requeueMessage.innerText()).length > 0, `${lang}: bulk requeue reports the result`)
    const taskNumber = page.locator('[data-task-number]').first()
    await taskNumber.waitFor({ state: 'visible' })
    assert.equal((await taskNumber.innerText()).trim(), '1', `${lang}: task rows are numbered`)
    const tasksPaging = page.locator('[data-tasks-paging]').first()
    await tasksPaging.waitFor({ state: 'visible' })
    assert.deepEqual(errors, [], `${lang}: no page errors`)
    await context.close()
    console.log(`PASS Call health queue, SLA and effectiveness in ${lang}`)
  }

  const csv = await fetch(`${base}/api/observability/recommendations/effectiveness?days=14&format=csv`, {
    headers: { Authorization: `Bearer ${TOKEN}` },
  })
  assert.equal(csv.status, 200)
  assert.match(csv.headers.get('content-type') ?? '', /^text\/csv/)
  assert.ok((await csv.text()).includes('kind,high_error_rate,'), 'CSV export includes the seeded kind')
  const md = await fetch(`${base}/api/observability/recommendations/effectiveness?days=14&format=md`, {
    headers: { Authorization: `Bearer ${TOKEN}` },
  })
  assert.equal(md.status, 200)
  assert.match(md.headers.get('content-type') ?? '', /^text\/markdown/)
  assert.ok((await md.text()).includes('| high_error_rate |'), 'Markdown export includes the seeded kind')
  console.log('PASS Call health queue, SLA, effectiveness and R570 latency limits panel in all six languages')
} catch (error) {
  process.stderr.write(`Call health browser log:\n${log.replaceAll(TOKEN, '[redacted]')}\n`)
  throw error
} finally {
  await browser?.close().catch(() => undefined)
  if (server?.pid && server.exitCode === null) server.kill()
  await rm(home, { recursive: true, force: true }).catch(() => undefined)
}
