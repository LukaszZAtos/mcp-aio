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
} finally {
  await browser.close()
}
