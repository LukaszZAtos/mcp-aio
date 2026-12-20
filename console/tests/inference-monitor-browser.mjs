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
  const provider = {
    id: 'fixture', name: 'Fixture', enabled: true, configured: true, apiFormat: 'openai-compatible',
    models: ['alpha'], defaultModel: 'alpha', isDefault: true, extraHeaders: {},
  }
  const report = {
    totals: { overallAvgTokensPerSec: 0, overallPeakTokensPerSec: 0, totalSamples: 0, overallSuccessRatePct: 100 },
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
    if (path.endsWith('/probe')) {
      calls++
      if (calls === 1) await pending.promise
      return route.fulfill({ json: { samples: [], report } })
    }
    return route.fulfill({ json: report })
  })
  await page.goto('http://localhost/')
  await page.addScriptTag({ content: bundle.outputFiles[0].text })
  const auto = page.getByRole('button', { name: /Auto-monitor/i }).first()
  await auto.click()
  assert.equal(await page.getByText('100%', { exact: true }).count(), 0)
  const first = page.waitForRequest('**/probe')
  await page.clock.runFor(5100)
  await first
  await page.clock.runFor(10500)
  await auto.click()
  assert.equal(calls, 1)
  pending.resolve()
  await page.getByRole('button', { name: 'Sonda Benchmarkowa' }).click()
  await page.getByText(/Brak aktywnych zewnętrznych dostawców/).waitFor()
  assert.equal(calls, 2)
  await page.getByRole('button', { name: 'Testuj', exact: true }).click()
  await page.getByRole('button', { name: 'Testuj', exact: true }).waitFor()
  await page.getByText(/Fixture failure/).first().waitFor()
  console.log('PASS provider test errors survive the automatic list refresh')
  console.log('PASS slow provider probes do not overlap and empty results are explicit')
} finally {
  await browser.close()
}
