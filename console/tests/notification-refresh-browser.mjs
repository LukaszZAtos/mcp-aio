// Run from console with CHROMIUM_PATH set to the Playwright Chromium executable.
import assert from 'node:assert/strict'
import { build } from 'esbuild'
import { chromium } from 'playwright-core'

const bundle = await build({
  stdin: {
    contents: `
      import { createRoot } from 'react-dom/client'
      import { ResourceNotificationToasts } from './src/components/ResourceNotificationToasts'
      const root = createRoot(document.getElementById('root'))
      window.refresh = tick => root.render(<ResourceNotificationToasts refreshTick={tick} />)
      window.refresh(0)
    `,
    loader: 'tsx', resolveDir: process.cwd(),
  },
  bundle: true, jsx: 'automatic', write: false,
  define: { 'process.env.NODE_ENV': '"production"' },
})
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH })
try {
  const page = await browser.newPage({ locale: 'en-US' })
  page.setDefaultTimeout(10000)
  const errors = []
  page.on('pageerror', err => errors.push(err.message))
  await page.route('http://localhost/**', route => route.fulfill({ contentType: 'text/html', body: '<div id="root"></div>' }))
  await page.goto('http://localhost/?lang=en')
  await page.evaluate(() => {
    window.polls = []
    const response = (second, thresholdPct) => Response.json({
      evaluatedAt: new Date(second * 1000).toISOString(),
      config: { thresholdPct, pollingIntervalMs: 60000 },
      notifications: second === 5 ? ['custom:example', 'run:real:token_budget'].map(fingerprint => ({
        id: fingerprint, fingerprint, status: 'active', utilizationPct: 95, thresholdPct, resourceType: 'token_budget',
        agentName: fingerprint, tokensUsed: 950, maxTokenBudget: 1000, tokenUtilizationPct: 95,
        memoryBytesUsed: 0, maxMemoryBytes: 1024, memoryUtilizationPct: 0,
      })) : [],
    })
    window.fetch = async (url, options) => {
      if (options.method === 'PATCH') return Response.json({ report: await response(3, 90).json() })
      return new Promise(resolve => window.polls.push((time, pct) => resolve(response(time, pct))))
    }
  })
  await page.addScriptTag({ content: bundle.outputFiles[0].text })
  const finish = async (index, time, pct) => {
    await page.waitForFunction(i => window.polls.length > i, index)
    await page.evaluate(([i, time, pct]) => window.polls[i](time, pct), [index, time, pct])
  }
  await finish(0, 1, 80)
  await page.getByRole('button', { name: /80%/ }).click()
  await page.evaluate(() => window.refresh(1))
  await page.waitForFunction(() => window.polls.length === 2)
  await page.getByRole('button', { name: '90%', exact: true }).click()
  const current = page.getByText(/90%.*0 active/)
  await current.waitFor()
  await page.evaluate(async () => {
    for (const tick of [2, 3, 4]) {
      window.refresh(tick)
      await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))
    }
  })
  const count = () => page.evaluate(() => window.polls.length)
  assert.equal(await count(), 2, 'refresh bursts must not overlap a slow poll')
  await finish(1, 2, 80)
  await page.waitForFunction(() => window.polls.length >= 3)
  assert.equal(await count(), 3, 'one follow-up poll after a burst')
  assert.ok(await current.isVisible(), 'old poll must not undo the saved threshold')
  await finish(2, 4, 85)
  await page.getByText(/85%.*0 active/).waitFor()
  await page.evaluate(() => window.refresh(5))
  await finish(3, 5, 85)
  await page.getByTitle('Expand the toast notifications').click()
  const simulated = page.getByRole('alert').filter({ hasText: 'custom:example' })
  await simulated.getByText(/Report simulation/).waitFor()
  assert.equal(await simulated.getByRole('button', { name: 'Pause task' }).count(), 0)
  await page.getByRole('alert').filter({ hasText: 'run:real' }).getByRole('button', { name: 'Pause task' }).waitFor()
  assert.deepEqual(errors, [])
  console.log('PASS notification poll coalescing and stale response handling')
} finally {
  await browser.close()
}
