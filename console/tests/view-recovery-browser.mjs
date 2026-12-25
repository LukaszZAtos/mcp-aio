// Run after build:client with CHROMIUM_PATH set to the Playwright Chromium executable.
import assert from 'node:assert/strict'
import { resolve } from 'node:path'
import { chromium } from 'playwright-core'

const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH })
try {
  const page = await browser.newPage({ locale: 'en-US', viewport: { width: 1440, height: 900 } })
  page.setDefaultTimeout(10000)
  const errors = []
  page.on('pageerror', error => errors.push(error.message))
  // A wait whose sibling step throws is never awaited, and a closed page then
  // rejects it after the test body is gone: Node turns that into an uncaught
  // exception and the run reports `page.waitForResponse: Target page, context
  // or browser has been closed` instead of the real failure. Every wait that is
  // raced against another step is registered here, and each block settles the
  // leftovers in a `finally` before the browser closes.
  const pendingWaits = new Set()
  function tracked(wait) {
    const guarded = wait.then(() => {}, () => {})
    pendingWaits.add(guarded)
    guarded.then(() => pendingWaits.delete(guarded))
    return wait
  }
  async function settleWaits() {
    await Promise.allSettled([...pendingWaits])
    pendingWaits.clear()
  }
  const responses = {
    '/api/auth/status': { configured: true, envTokenConfigured: true },
    '/api/auth/login': { sessionToken: 'test', role: 'admin', label: 'Test', scopes: [] },
    '/api/overview': { counts: {} },
    '/api/resource-notifications/poll': {}, // An incomplete poll must not take down navigation.
    '/api/interaction-logs': {
      entries: [], collaborations: [], projects: [],
      summary: { totalMatched: 0, totalTokens: 0, uniqueCollaborationsCount: 0, sharedMemoryKeys: [], agentBreakdown: [], partitionPaths: [] },
    },
    '/api/collaborations': { sessions: [] },
    '/api/skills': { skills: [] },
    '/api/tools/catalog': { groups: [], tools: [] },
    '/api/inference/providers': { providers: [] },
  }
  let requests = 0
  let polls = 0
  let documents = 0
  await page.route('**/*', route => {
    const url = new URL(route.request().url())
    if (url.origin !== 'https://console.test') return route.abort()
    const path = url.pathname
    if (path === '/api/resource-notifications/poll') polls++
    if (route.request().isNavigationRequest()) documents++
    if (path.startsWith('/api/')) return route.fulfill({ json: responses[path] ?? {} })
    if (/^\/assets\/AgentCollaborationView-.*\.js$/.test(path) && ++requests === 1) {
      return route.fulfill({ status: 502, body: 'Bad Gateway' })
    }
    if (path === '/') return route.fulfill({ path: resolve('dist/index.html') })
    if (/^\/assets\/[\w.-]+$/.test(path)) return route.fulfill({ path: resolve('dist', path.slice(1)) })
    return route.fulfill({ status: 404 })
  })
  async function login() {
    await page.locator('#auth-credential').fill('fixture')
    await page.locator('#auth-credential').press('Enter')
  }
  await page.goto('https://console.test/?view=collaboration&lang=en')
  await login()
  const reload = page.getByRole('button', { name: 'Reload page' })
  await reload.waitFor()
  await page.locator('[data-nav-id="interaction-log"]').click()
  await page.getByRole('heading', { name: /Agent interaction log —/i }).waitFor()
  await reload.waitFor({ state: 'hidden' })
  await page.locator('[data-nav-id="collaboration"]').click()
  assert.equal(documents, 1)
  assert.ok(polls > 0)
  await reload.click()
  await login()
  await page.getByRole('heading', { name: /Live agent collaboration/i }).waitFor()
  assert.equal(requests, 2)
  assert.equal(documents, 2)
  assert.deepEqual(errors, [])
  console.log('PASS collaboration 502, navigation and explicit reload')
  // Settings accepts older servers and distinguishes access denial from a gateway failure.
  let updateResponse
  const settingsDelay = Promise.withResolvers()
  await page.route('**/api/system/auto-update', async route => {
    const response = updateResponse
    if (response.json?.state?.currentSha) await settingsDelay.promise
    await route.fulfill(response)
  })
  const settings = page.locator('button[title="Console settings"]').first()
  const dialog = page.getByRole('dialog')
  const update = { enabled: true, intervalHours: 1, branch: 'main', state: { lastResult: 'idle' } }
  for (const [status, expected] of [
    ['low', 'Low disk space'], ['critical', 'Critically low disk space'],
    ['unknown', 'Measurement unavailable'], ['ok', '50 GB'], ['legacy', 'abcdef123456'],
    [403, 'Viewing update status requires administrator permission.'],
    [502, 'Could not read the update status.'],
  ]) {
    const availableBytes = { low: 4e9, critical: 0, ok: 50e9 }[status] ?? null
    updateResponse = typeof status === 'number'
      ? { status, json: { error: status === 403 ? 'Denied' : 'admin upstream unavailable' } }
      : { json: { ...update, storage: status === 'legacy' ? undefined : { status, availableBytes, totalBytes: 100e9 } } }
    if (status === 'legacy') {
      updateResponse.json.state = { currentSha: 'abcdef123456' }
      await page.evaluate(() => {
        // React focuses the close button on mount, before passive effects run.
        window.staleStorage = null
        function checkFirstFocus(event) {
          const modal = event.target.closest('[role=dialog]')
          if (!modal) return
          window.staleStorage = modal.textContent.includes('Free space on the MCP disk')
          document.removeEventListener('focusin', checkFirstFocus)
        }
        document.addEventListener('focusin', checkFirstFocus)
      })
    }
    await settings.click()
    if (status === 'legacy') {
      await dialog.getByText('Checking update status…').waitFor()
      assert.equal(await page.evaluate(() => window.staleStorage), false)
      settingsDelay.resolve()
    }
    await dialog.getByText(expected, { exact: false }).first().waitFor()
    if (status === 'low') assert.match(await dialog.innerText(), /4 GB · 4%/)
    if (status === 'critical') assert.match(await dialog.innerText(), /0 MB · 0%/)
    if (status === 'legacy' || typeof status === 'number') assert.doesNotMatch(await dialog.innerText(), /Free space on the MCP disk/)
    await page.keyboard.press('Escape')
    await dialog.waitFor({ state: 'hidden' })
  }
  assert.deepEqual(errors, [])
  console.log('PASS disk capacity, old console responses and 403 vs 502')
  // Only an explicit choice of a compatible suite may start a training run.
  const assignment = {
    id: 'training-1', skillSlug: 'rotation', assignedVersion: 'v3', agentName: 'QA',
    assignedAt: '2026-01-01T00:00:00Z', status: 'in_progress', addedToolGroups: [],
  }
  responses['/api/skill-matrix'] = {
    summary: {}, agents: [], requirements: [], knowledgeGaps: [],
    skillsCatalog: [{ slug: 'rotation', name: 'Rotation', latestVersion: 'v3', requiredToolGroups: [] }],
    recentTrainings: [
      assignment,
      { ...assignment, id: 'old', assignedVersion: 'v2' },
      { ...assignment, id: 'done', status: 'completed', evaluationId: 'ev-1', dojoRunId: 'past-run' },
    ],
  }
  const suite = { id: 'suite-1', name: 'Rotation check', targetSkillSlug: 'rotation', assertions: [{}] }
  responses['/api/evals'] = { suites: [
    suite,
    { ...suite, id: 'other', name: 'Other skill', targetSkillSlug: 'other' },
    { ...suite, id: 'empty', name: 'Empty suite', assertions: [] },
  ] }
  const runs = []
  await page.route('**/api/evals/suites/*/run*', route => {
    runs.push([route.request().method(), new URL(route.request().url()).pathname, route.request().postDataJSON()])
    return route.fulfill({ status: 202, json: { run: { id: 'run-proof-1' } } })
  })
  await page.locator('[data-nav-id="skill-matrix"]').click()
  const verify = page.getByRole('button', { name: /Verify in the benchmarks/ })
  await verify.waitFor()
  assert.equal(await verify.count(), 1)
  await page.getByRole('button', { name: /Open the run in Dojo · past-run/ }).waitFor()
  await verify.click()
  const run = page.getByRole('button', { name: /Run · Rotation check/ })
  await run.waitFor()
  assert.equal(await page.getByRole('button', { name: /Other skill|Empty suite/ }).count(), 0)
  assert.deepEqual(runs, [])
  await run.click()
  await page.getByRole('button', { name: /Open the run in Dojo · run-proof-1/ }).waitFor()
  assert.deepEqual(runs, [['POST', '/api/evals/suites/suite-1/run', { trainingId: 'training-1', skillVersion: 'v3' }]])
  assert.deepEqual(errors, [])
  console.log('PASS explicit training verification with matching suite and pinned version')
  // Malformed suggestion responses must not take down Dojo or overwrite its draft.
  responses['/api/runs'] = { runs: [] }
  responses['/api/dojo/templates'] = { templates: [] }
  for (const name of ['auto-scale', 'personas', 'compare']) {
    await page.route('https://console.test/api/dojo/' + name, route => route.fulfill({ status: 204 }))
  }
  // A cascade can involve different tools. Its length is not the number
  // of times the last tool failed. Historical incidents may sort first.
  responses['/api/dojo/health-guardian'] = {
    config: { repeatErrorThreshold: 2, loopSignatureWindow: 6, retryStepLimitBonus: 1, retryTokenBudgetMultiplier: 1 },
    activeStuckCount: 2, activeIncidentIds: ['current', 'other'],
    incidents: [
      { id: 'old', runId: 'run-old', runStatus: 'failed' },
      { id: 'current', runId: 'run-current', patternKind: 'consecutive_error_loop',
        repeatingErrorCount: 3, errorSignature: 'env_check :: TIMEOUT' },
      { id: 'other', runId: 'run-other' },
    ],
  }
  await page.goto('https://console.test/?view=dojo&lang=en')
  await login()
  const analysisError = page.getByText('The task description could not be analysed in the Skill Suggestion Engine.')
  await analysisError.waitFor()
  await page.getByText('Agent Health Guardian — Active incidents (2) · Run run-current', { exact: true }).waitFor()
  await page.getByText('Errors in sequence (3) · Last error in sequence — env_check :: TIMEOUT', { exact: true }).waitFor()
  console.log('PASS Guardian separates active incidents, sequence length and last error')
  responses['/api/dojo/skill-suggestions'] = {
    recommendedDojoPatch: { combinedSuccessRateLiftPct: 5 },
    detectedTaskDomains: [], alreadyUtilizedMcpTools: [],
    suggestedMcpTools: [{
      toolName: 'env_check', toolGroup: 'env', sourceSkillSlug: 'check', sourceSkillSemver: '1.0.0',
      whySuggested: 'Test', estimatedSuccessRateLiftPct: 5, relevanceScorePct: 80,
      historicalSuccessRatePct: 90, avgTokensSaved: 10,
    }],
  }
  await page.getByRole('button', { name: 'Analyse the task description', exact: true }).click()
  const apply = page.getByRole('button', { name: /Apply the recommended pack/ })
  await apply.waitFor()
  assert.equal(await analysisError.count(), 0)
  responses['/api/dojo/skill-suggestions/apply'] = { receipt: { augmentedPrompt: 'invalid draft' } }
  responses['/api/agents'] = { agents: [] }
  await page.getByRole('button', { name: 'New scenario in the Poligon' }).click()
  const draft = page.getByLabel('Task input instruction', { exact: true })
  await draft.fill('Keep this draft')
  await apply.click()
  await page.getByText('The suggestion from the Universal Registry could not be applied.').waitFor()
  assert.equal(await draft.inputValue(), 'Keep this draft')
  await apply.waitFor()
  assert.deepEqual(errors, [])
  console.log('PASS Dojo survives incomplete analysis and apply responses')
  // Delay the first selection until the second response has rendered.
  const { tsImport } = await import('tsx/esm/api')
  const { DojoComparisonService } = await tsImport('../agent-env-mcp-server/src/store/dojo-comparison-guardian.ts', import.meta.url)
  const service = new DojoComparisonService()
  const snapshots = { listForComparison: async () => [] }
  const baseline = await service.compareRuns(snapshots)
  const a = baseline.runA.id
  const b = baseline.runB.id
  const delayed = Promise.withResolvers()
  const firstUrl = 'https://console.test/api/dojo/compare?' + new URLSearchParams({ runAId: b, runBId: b })
  const secondUrl = 'https://console.test/api/dojo/compare?' + new URLSearchParams({ runAId: b, runBId: a })
  const selections = []
  await page.route('https://console.test/api/dojo/compare*', async route => {
    const query = new URL(route.request().url()).searchParams
    const input = Object.fromEntries(query.entries())
    if (input.runAId) selections.push(route.request().url())
    const report = await service.compareRuns(snapshots, undefined, input)
    if (route.request().url() === firstUrl) await delayed.promise
    await route.fulfill({ json: report })
  })
  await page.getByRole('button', { name: 'Run comparison A/B' }).click()
  const slotA = page.locator('#dojo-compare-run-a')
  const slotB = page.locator('#dojo-compare-run-b')
  let delivered
  try {
    await Promise.all([tracked(page.waitForRequest(firstUrl)), slotA.selectOption(b)])
    const [latest] = await Promise.all([tracked(page.waitForResponse(secondUrl)), slotB.selectOption(a)])
    assert.equal(await latest.finished(), null)
    await page.waitForFunction(id => document.querySelector('#dojo-compare-run-b')?.value === id, a)
    delivered = tracked(page.waitForResponse(firstUrl))
  } finally {
    delayed.resolve()
    await settleWaits()
  }
  assert.ok(delivered, 'the delayed first comparison response was never awaited')
  assert.equal(await (await delivered).finished(), null)
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))))
  assert.deepEqual(selections, [firstUrl, secondUrl])
  assert.equal(await slotA.inputValue(), b)
  assert.equal(await slotB.inputValue(), a)
  assert.deepEqual(errors, [])
  console.log('PASS Dojo retains the latest pair when comparison responses arrive out of order')
  // The dashboard and provider editor must recover together without reloading.
  // A partial telemetry response must not crash the recovered editor.
  responses['/api/inference/latency-monitor'] = {}
  const attempts = new Map()
  let failures = 2
  for (const path of ['/api/overview', '/api/inference/providers']) {
    attempts.set(path, 0)
    await page.route('https://console.test' + path, route => {
      assert.equal(route.request().method(), 'GET')
      const count = attempts.get(path) + 1
      attempts.set(path, count)
      if (count <= failures) return route.fulfill({ status: 502, body: 'Bad Gateway' })
      return route.fulfill({ json: responses[path] })
    })
  }
  const before = documents
  await page.goto('https://console.test/?view=inference&lang=en')
  await login()
  const emptyList = page.getByText('No rows yet. Refresh to load the data.', { exact: true })
  await emptyList.waitFor()
  assert.deepEqual([...attempts.values()], [3, 3])
  assert.equal(documents, before + 1)
  assert.deepEqual(errors, [])
  console.log('PASS overview and inference providers after two consecutive 502 responses each')
  // A persistent overview outage must not block recovery of the provider editor.
  failures = 3
  attempts.set('/api/overview', 0)
  attempts.set('/api/inference/providers', 0)
  await page.reload()
  await login()
  const retry = page.getByRole('alert').getByRole('button', { name: 'Retry' })
  await retry.waitFor()
  assert.equal(await emptyList.count(), 0)
  assert.equal(attempts.get('/api/inference/providers'), 3)
  await retry.click()
  await emptyList.waitFor()
  assert.equal(attempts.get('/api/inference/providers'), 4)
  assert.equal(attempts.get('/api/overview'), 3)
  assert.equal(documents, before + 2)
  assert.deepEqual(errors, [])
  console.log('PASS provider outage shows retry instead of an empty list')
  // The chosen language can differ from the active one during a catalog outage.
  await page.evaluate(() => localStorage.setItem('console.lang', 'en'))
  let catalogs = 0
  await page.route('**/assets/en-*.js', route => {
    if (++catalogs === 1) return route.fulfill({ status: 502, body: 'Bad Gateway' })
    return route.fallback()
  })
  try {
    for (const lang of ['pl', 'en']) {
      const status = tracked(page.waitForRequest('https://console.test/api/auth/status'))
      await page.goto('https://console.test/?view=inference')
      await page.locator('#auth-credential').waitFor()
      assert.equal(await page.locator('html').getAttribute('lang'), lang)
      assert.equal((await status).headers()['accept-language'], lang)
      assert.equal(await page.evaluate(() => localStorage.getItem('console.lang')), 'en')
    }
  } finally {
    await settleWaits()
  }
  assert.equal(catalogs, 2)
  assert.deepEqual(errors, [])
  console.log('PASS API language follows fallback and recovery after catalog 502')
} finally {
  await browser.close()
}
