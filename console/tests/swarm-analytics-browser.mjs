// Run from console with CHROMIUM_PATH set to the Playwright Chromium executable.
import assert from 'node:assert/strict'
import { build } from 'esbuild'
import { chromium } from 'playwright-core'

const bundle = await build({
  stdin: {
    contents: `
      import { createRoot } from 'react-dom/client'
      import { AutonomousSwarmAnalyticsDashboard as Dashboard } from './src/components/AutonomousSwarmAnalyticsDashboard'
      const root = createRoot(document.getElementById('root'))
      window.showProject = id => root.render(<Dashboard projectId={id} refreshSignal={0} onNavigate={() => {}} />)
      window.showProject('old')
    `,
    loader: 'tsx', resolveDir: process.cwd(),
  },
  bundle: true, jsx: 'automatic', write: false,
  define: { 'process.env.NODE_ENV': '"production"' },
})
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH })
try {
  const page = await browser.newPage({ locale: 'en-US' })
  page.setDefaultTimeout(5000)
  const errors = []
  page.on('pageerror', err => errors.push(err.message))
  await page.route('http://localhost/**', route => route.fulfill({
    contentType: 'text/html', body: '<div id="root"></div>',
  }))
  await page.goto('http://localhost/')
  // Resolve the old request last, even if the client signalled cancellation.
  await page.evaluate(() => {
    window.fetch = url => {
      const id = new URL(url, location.href).searchParams.get('projectId')
      const reply = () => Response.json({ analytics: {
        metricSource: 'simulation',
        summary: { totalNegotiationRoundsCount: id === 'new' ? 0 : 1, swarmThroughputTokensPerSec: 123456 },
        activeTaskThroughputItems: [], throughputTimelineSeries: [], strategyBreakdown: [], agentPerformanceMatrix: [],
      } })
      if (id !== 'old') return Promise.resolve(reply())
      return new Promise(resolve => { window.finishOld = () => resolve(reply()) })
    }
  })
  await page.addScriptTag({ content: bundle.outputFiles[0].text })
  await page.getByText(/123456/).first().waitFor()
  await page.getByRole('button', { name: /Only the selected mission|Tylko wybrana misja/i }).click()
  await page.waitForFunction(() => !!window.finishOld)
  await page.evaluate(() => window.showProject('new'))
  const empty = page.getByRole('status').filter({ hasText: /no data|brak danych/i })
  await empty.waitFor()
  await page.evaluate(async () => {
    window.finishOld()
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))
  })
  assert.ok(await empty.isVisible())
  assert.doesNotMatch(await page.locator('body').innerText(), /123456|9400|42\.4/)
  assert.deepEqual(errors, [])
  console.log('PASS empty project and late response from previous project')
} finally {
  await browser.close()
}
