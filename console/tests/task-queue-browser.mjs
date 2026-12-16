// Run from console with node tests/task-queue-browser.mjs and Playwright Chromium installed.
import assert from 'node:assert/strict'
import { build } from 'esbuild'
import { chromium } from 'playwright-core'

const bundle = await build({
  stdin: {
    contents: `
      import { createRoot } from 'react-dom/client'
      import { TaskQueuePanel } from './src/components/TaskQueuePanel.tsx'
      createRoot(document.getElementById('root')).render(<TaskQueuePanel refreshSignal={0} />)
    `,
    loader: 'tsx',
    resolveDir: process.cwd(),
  },
  bundle: true,
  jsx: 'automatic',
  write: false,
  define: { 'process.env.NODE_ENV': '"production"' },
})

const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH })
try {
  const page = await browser.newPage()
  const stalledCancel = Promise.withResolvers()
  let cancellations = 0
  const pending = Promise.withResolvers()
  await page.clock.install()
  await page.route('http://localhost/**', async route => {
    const url = new URL(route.request().url())
    if (url.pathname === '/') return route.fulfill({ contentType: 'text/html', body: '<div id="root"></div>' })
    if (url.pathname.endsWith('/cancel')) {
      cancellations++
      if (cancellations === 2) await stalledCancel.promise
      return route.fulfill({ status: 409, json: { error: 'Conflict' } })
    }
    if (url.pathname !== '/api/tasks') return route.abort()
    const query = url.searchParams.get('jobQuery')
    if (query === 'slow') await pending.promise
    const filter = url.searchParams.get('jobFilter')
    const status = filter === 'all' ? 'working' : filter
    const now = new Date().toISOString()
    const task = { tool: filter + '-job', taskId: 'demo', status, createdAt: now, lastUpdatedAt: now }
    await route.fulfill({ json: { taskJobs: query ? [] : [task], taskSummary: { active: 1 } } })
  })
  await page.goto('http://localhost/')
  await page.evaluate(() => localStorage.setItem('console.lang', 'en'))
  await page.addScriptTag({ content: bundle.outputFiles[0].text })
  await page.getByText('all-job').waitFor()
  // Simulate visibility changes without depending on headless window focus.
  const visibility = hidden => page.evaluate(value => {
    Object.defineProperty(document, 'hidden', { configurable: true, value })
    document.dispatchEvent(new Event('visibilitychange'))
  }, hidden)
  await page.evaluate(() => {
    const fetch = window.fetch
    window.queueReads = 0
    window.fetch = (...args) => {
      if (String(args[0]).startsWith('/api/tasks?')) window.queueReads++
      return fetch(...args)
    }
  })
  await visibility(true)
  await page.clock.fastForward(10_000)
  assert.equal(await page.evaluate(() => window.queueReads), 0)
  const resumed = page.waitForResponse(/jobFilter=all/)
  await visibility(false)
  await resumed
  for (const name of ['completed', 'cancelled', 'working']) {
    await page.getByRole('button', { name, exact: true }).click()
    await page.getByText(name + '-job').waitFor()
    assert.equal(await page.locator('tbody button').count(), name === 'working' ? 1 : 0)
  }
  await page.locator('tbody button').click()
  await page.getByRole('alert').filter({ hasText: 'Could not cancel' }).waitFor()
  const cancelStarted = page.waitForRequest(/demo\/cancel$/)
  await page.locator('tbody button').click()
  await cancelStarted
  assert.equal(await page.locator('tbody button').isDisabled(), true)
  await page.clock.fastForward(16_000)
  await page.getByRole('alert').filter({ hasText: 'Cancellation was not confirmed' }).waitFor()
  await page.locator('tbody button:enabled').waitFor()
  assert.equal(cancellations, 2)
  stalledCancel.resolve()
  const request = page.waitForRequest(/jobQuery=slow/)
  await page.getByRole('searchbox').fill('slow')
  await request
  assert.equal(await page.locator('tbody button').count(), 0)
  await page.clock.fastForward(16_000)
  await page.getByText(/Could not load the tasks/).waitFor()
  pending.resolve()
  await page.evaluate(() => window.dispatchEvent(new Event('online')))
  await page.getByText('No tasks match these criteria.').waitFor()
  console.log('Task queue browser checks passed')
} finally {
  await browser.close()
}
