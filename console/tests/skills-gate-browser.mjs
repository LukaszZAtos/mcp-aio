// Run from console with node tests/skills-gate-browser.mjs and Playwright Chromium installed.
import assert from 'node:assert/strict'
import { build } from 'esbuild'
import { chromium } from 'playwright-core'

const bundle = await build({
  stdin: {
    contents: `
      import { createRoot } from 'react-dom/client'
      import { SkillsGateView } from './src/views/SkillsGateView.tsx'
      createRoot(document.getElementById('root')).render(<SkillsGateView refreshSignal={0} />)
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
  page.setDefaultTimeout(5000)
  const release = Promise.withResolvers()
  let reads = 0
  let catalogs = 0
  const report = {
    counts: { total: 4, candidate: 1, promoted: 1, demoted: 1, rejected: 1 },
    candidates: [{ skill: 'A', slug: 'A' }],
    promoted: [{ skill: 'B', slug: 'B' }],
    demoted: [{ skill: 'C', slug: 'C' }],
    rejected: [{ skill: 'D', slug: 'D' }],
    damagedSkillSlugs: ['broken'],
  }
  await page.route('http://localhost/**', async route => {
    const path = new URL(route.request().url()).pathname
    assert.equal(route.request().method(), 'GET')
    if (path === '/') return route.fulfill({ contentType: 'text/html', body: '<div id="root"></div>' })
    if (path === '/api/skills/gate') {
      const current = ++reads
      if (current === 2) await release.promise
      return route.fulfill({ json: { report } })
    }
    assert.equal(path, '/api/skills')
    const current = ++catalogs
    if (current === 4) return route.fulfill({ status: 403, json: { error: 'Forbidden' } })
    const slugs = ['A', 'B', 'C', 'D', 'broken', current >= 3 ? 'new-install' : 'old-install']
    return route.fulfill({ json: { skills: slugs.map(slug => ({ slug })) } })
  })
  await page.goto('http://localhost/')
  await page.addScriptTag({ content: bundle.outputFiles[0].text })
  const rows = page.locator('tbody tr td:first-child')
  await rows.first().waitFor()
  assert.deepEqual(await rows.allTextContents(), ['A', 'B', 'C', 'D'])
  await page.locator('thead th').nth(1).getByRole('button').click()
  assert.deepEqual(await rows.allTextContents(), ['D', 'C', 'B', 'A'])
  const refresh = page.getByRole('button', { name: 'Odśwież', exact: true })
  const started = page.waitForRequest('**/skills/gate')
  await refresh.click()
  await started
  await refresh.click()
  await refresh.click()
  assert.equal(reads, 2)
  release.resolve()
  await page.getByText('new-install', { exact: true }).waitFor({ state: 'attached' })
  assert.equal(reads, 3)
  assert.equal(catalogs, 3)
  assert.equal(await page.getByText('old-install', { exact: true }).count(), 0)
  assert.equal(await page.getByText('broken', { exact: true }).count(), 1)
  await refresh.click()
  await page.getByText('new-install', { exact: true }).waitFor({ state: 'detached' })
  assert.deepEqual(await rows.allTextContents(), ['D', 'C', 'B', 'A'])
  console.log('PASS gate status order, queued refresh, damaged registry and limited catalog access')
} finally {
  await browser.close()
}
