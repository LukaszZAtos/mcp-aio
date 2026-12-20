// Run from console with node tests/catalog-refresh-browser.mjs and Playwright Chromium installed.
import assert from 'node:assert/strict'
import { build } from 'esbuild'
import { chromium } from 'playwright-core'

const bundle = await build({
  stdin: {
    contents: `
      import { createRoot } from 'react-dom/client'
      import { McpCatalogBridgeView } from './src/views/McpCatalogBridgeView.tsx'
      const root = createRoot(document.getElementById("root"))
      window.refresh = signal => root.render(<McpCatalogBridgeView refreshSignal={signal} onNavigate={() => {}} />)
      window.refresh(0)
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
  const first = Promise.withResolvers()
  let catalogs = 0
  let resources = 0
  const errors = []
  page.on('pageerror', err => errors.push(err.message))
  await page.route('http://localhost/**', async route => {
    const path = new URL(route.request().url()).pathname
    if (path === '/') return route.fulfill({ contentType: 'text/html', body: '<div id="root"></div>' })
    if (path === '/api/tools/catalog') {
      if (++catalogs === 1) {
        await first.promise
        return route.fulfill({ status: 502, json: { error: 'Old catalog failure' } })
      }
      return route.fulfill({ json: { tools: [], groups: [] } })
    }
    if (path === '/api/mcp/resources') {
      if (++resources === 1) return route.fulfill({ status: 502, json: { error: 'Resource failure' } })
      return route.fulfill({ json: { resources: [{ uri: 'test://restored', name: 'Recovered' }] } })
    }
    return route.fulfill({ json: {} })
  })
  await page.goto('http://localhost/?tab=resources')
  await page.addScriptTag({ content: bundle.outputFiles[0].text })
  const alert = page.locator('[data-list-state="error"]')
  await alert.waitFor()
  const fresh = page.waitForResponse('**/tools/catalog')
  await page.evaluate(() => window.refresh(1))
  await fresh
  const stale = page.waitForResponse('**/tools/catalog')
  first.resolve()
  await stale
  await page.waitForFunction(() => performance.getEntriesByName(location.origin + '/api/tools/catalog').length === 2)
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))))
  assert.equal(await alert.count(), 1)
  await alert.getByRole('button').click()
  await page.getByText('test://restored', { exact: true }).waitFor()
  assert.equal(await alert.count(), 0)
  assert.equal(catalogs, 2)
  assert.equal(resources, 2)
  assert.deepEqual(errors, [])
  console.log('PASS independent resource retry and stale catalog failure')
  const registry = Promise.withResolvers()
  let registryReads = 0
  await page.route('**/api/coordination-hub', async route => {
    if (++registryReads === 1) {
      await registry.promise
      return route.fulfill({ status: 502, json: { error: 'Registry unavailable' } })
    }
    return route.fulfill({ json: {
      agentPresence: registryReads === 2 ? [{ agentId: 'live-agent', role: 'worker' }] : [],
      universalRegistry: [{ id: 'one', slug: 'fixture', requiresSkills: [], requiredToolGroups: [] }],
    } })
  })
  await page.goto('http://localhost/')
  await page.addScriptTag({ content: bundle.outputFiles[0].text })
  try {
    await page.locator('[data-list-state="empty"]').first().waitFor()
    assert.equal(registryReads, 1)
  } finally {
    registry.resolve()
  }
  const registryTab = page.getByRole('button', { name: /Universal Registry/ })
  await registryTab.click()
  await alert.waitFor()
  await alert.getByRole('button').click()
  await alert.waitFor({ state: 'hidden' })
  assert.equal(registryReads, 2)
  assert.equal(catalogs, 3)
  assert.deepEqual(errors, [])
  const target = page.locator('#catalog-ureg-target-agent')
  const pull = page.getByRole('button', { name: /Pull \+ DAG/ })
  assert.equal(await target.inputValue(), '')
  assert.ok(await pull.isDisabled())
  await target.selectOption('live-agent')
  const targets = []
  await page.route('**/api/coordination-hub/universal-registry/pull', route => {
    targets.push(route.request().postDataJSON().targetAgentId)
    return route.fulfill({ json: { receipt: { resolvedDependencySlugs: [], receiptSha256: 'fixture' } } })
  })
  await pull.click()
  await page.locator('input#catalog-ureg-target-agent').waitFor()
  assert.deepEqual(targets, ['live-agent'])
  assert.equal(await target.inputValue(), '')
  assert.ok(await pull.isDisabled())
  await target.fill('  manual-agent  ')
  const posted = page.waitForRequest('**/universal-registry/pull')
  await pull.click()
  assert.equal((await posted).postDataJSON().targetAgentId, 'manual-agent')
  assert.deepEqual(errors, [])
  console.log('PASS explicit agent selection, removed agent reset and manual target')
  console.log('PASS slow registry does not block the catalog, isolated registry retry')
} finally {
  await browser.close()
}
