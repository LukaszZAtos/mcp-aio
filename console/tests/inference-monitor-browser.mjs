// Run from console with node tests/inference-monitor-browser.mjs and Playwright Chromium installed.
import assert from 'node:assert/strict'
import { build } from 'esbuild'
import { chromium } from 'playwright-core'

const bundle = await build({
  stdin: {
    contents: `
      import { createRoot } from 'react-dom/client'
      import { InferenceProvidersView } from './src/views/InferenceProvidersView.tsx'
      createRoot(document.getElementById('root')).render(<InferenceProvidersView refreshSignal={0} />)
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
  const page = await browser.newPage({ locale: 'pl-PL' })
  page.setDefaultTimeout(15000)
  await page.clock.install()
  const pending = Promise.withResolvers()
  let calls = 0
  let reads = 0
  const stale = Promise.withResolvers()
  const provider = {
    id: 'fixture', name: 'Fixture', enabled: true, configured: true, apiFormat: 'openai-compatible',
    models: ['alpha'], defaultModel: 'alpha', isDefault: true, extraHeaders: {},
  }
  const report = {
    totals: { overallAvgTokensPerSec: 0, overallPeakTokensPerSec: 0, totalSamples: 0, overallSuccessRatePct: null },
    endpoints: [], recentSamples: [],
  }
  await page.route('http://localhost/**', async route => {
    const path = new URL(route.request().url()).pathname
    if (path === '/') return route.fulfill({ contentType: 'text/html', body: '<div id="root"></div>' })
    if (path.endsWith('/providers')) return route.fulfill({ json: { providers: [provider], presets: [] } })
    if (path.endsWith('/fixture/test')) {
      return route.fulfill({ json: { result: {
        providerId: provider.id, providerName: provider.name, model: 'alpha', ok: false,
        latencyMs: 34, error: 'Fixture failure', discoveredModelsCount: null,
      } } })
    }
    if (path.endsWith('/latency-monitor')) {
      assert.equal(route.request().method(), 'GET')
      reads++
      if (reads === 2) {
        await stale.promise
        return route.fulfill({ json: { ...report, totals: { ...report.totals, overallP95LatencyMs: 9999 } } })
      }
    }
    if (path.endsWith('/probe')) {
      calls++
      if (calls === 1) await pending.promise
      return route.fulfill({ json: { samples: [], report } })
    }
    return route.fulfill({ json: report })
  })
  await page.goto('http://localhost/')
  await page.addScriptTag({ content: bundle.outputFiles[0].text })
  await page.getByText('Najszybszy endpoint modelu').waitFor()
  assert.equal(await page.getByText('0.0 tok/s', { exact: true }).count(), 0)
  const endpoint = (providerName, enabled, configured, avgTokensPerSec) => ({
    endpointKey: providerName, providerName, enabled, configured, avgTokensPerSec,
    model: 'alpha', samples: [], samplesCount: 1, p95TokensPerSec: avgTokensPerSec,
    successRatePct: avgTokensPerSec ? 100 : 0, avgTtftMs: null,
  })
  report.endpoints = [
    endpoint('Disabled', false, true, 99), endpoint('Removed', false, false, 80),
    endpoint('Unconfigured', true, false, 70), endpoint('Available', true, true, 10),
  ]
  Object.assign(report.totals, {
    totalSamples: 4, endpointsCount: 4, overallSuccessRatePct: 75,
    overallP50LatencyMs: 120, overallP95LatencyMs: 800, overallAvgTokensPerSec: 64.75, overallPeakTokensPerSec: 99,
  })
  const auto = page.getByRole('button', { name: /Auto-monitor/i }).first()
  await auto.click()
  assert.equal(await page.getByText('100%', { exact: true }).count(), 0)
  await page.getByText(/może wiązać się z opłatami/).waitFor()
  await page.evaluate(() => Object.defineProperty(document, 'hidden', { value: true, configurable: true }))
  await page.clock.runFor(10500)
  assert.equal(reads, 1, 'hidden tab must not poll')
  assert.equal(calls, 0)
  await page.evaluate(() => Reflect.deleteProperty(document, 'hidden'))
  const first = page.waitForRequest(/latency-monitor(\/probe)?$/)
  await page.clock.runFor(5100)
  assert.equal((await first).method(), 'GET')
  await page.clock.runFor(10500)
  assert.equal(reads, 2, 'slow monitor refreshes must not overlap')
  assert.equal(calls, 0, 'automatic monitoring must not spend inference tokens')
  const manual = page.waitForRequest('**/probe')
  await page.getByRole('button', { name: 'Sonda Benchmarkowa' }).click()
  assert.equal((await manual).method(), 'POST')
  await page.clock.runFor(10500)
  await auto.click()
  assert.equal(reads, 2, 'the report must not refresh during a pending probe')
  assert.equal(calls, 1)
  pending.resolve()
  await page.getByText(/Brak aktywnych zewnętrznych dostawców/).waitFor()
  assert.equal(calls, 1)
  const late = page.waitForResponse('**/latency-monitor')
  stale.resolve()
  await (await late).finished()
  await page.clock.runFor(6000)
  assert.equal(reads, 2)
  assert.equal(calls, 1)
  console.log('PASS automatic monitoring only reads reports and cannot overwrite a manual probe')
  await page.locator('[title="Available (alpha)"]').waitFor()
  assert.ok(await page.getByText('Disabled', { exact: true }).count() > 0)
  await page.getByText('120 ms', { exact: true }).waitFor()
  await page.getByText('p95: 800 ms', { exact: true }).waitFor()
  assert.equal(await page.getByText('null ms', { exact: true }).count(), 0)
  console.log('PASS inactive providers remain in history but cannot win the speed comparison')
  await page.getByRole('button', { name: 'Testuj', exact: true }).click()
  await page.getByRole('button', { name: 'Testuj', exact: true }).waitFor()
  await page.getByText(/Fixture failure/).first().waitFor()
  console.log('PASS provider test errors survive the automatic list refresh')
  console.log('PASS slow provider probes do not overlap and empty results are explicit')
} finally {
  await browser.close()
}
