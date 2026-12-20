// Run from console with node tests/workspace-refresh-browser.mjs and Playwright Chromium installed.
import assert from 'node:assert/strict'
import { build } from 'esbuild'
import { chromium } from 'playwright-core'

const bundle = await build({
  stdin: {
    contents: `
      import { createRoot } from 'react-dom/client'
      import { WorkspaceTasksView } from './src/views/WorkspaceTasksView.tsx'
      createRoot(document.getElementById('root')).render(<WorkspaceTasksView refreshSignal={0} />)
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
  page.setDefaultTimeout(10000)
  const release = Promise.withResolvers()
  let reads = 0
  const updatedAt = '2026-01-01T10:00:00.000Z'
  await page.route('http://localhost/**', async route => {
    const url = new URL(route.request().url())
    if (url.pathname === '/') return route.fulfill({ contentType: 'text/html', body: '<div id="root"></div>' })
    if (url.pathname === '/api/tasks/demo') {
      assert.equal(route.request().method(), 'DELETE')
      assert.equal(url.searchParams.get('expectedUpdatedAt'), updatedAt)
      return route.fulfill({ status: 409, json: { error: 'Conflict' } })
    }
    if (url.pathname === '/api/tasks' && !url.search) {
      const read = ++reads
      if (read === 2) {
        await release.promise
      }
      const task = {
        id: 'demo', title: read < 3 ? 'Original' : 'Accepted', status: 'todo',
        createdAt: updatedAt, updatedAt: read < 3 ? updatedAt : '2026-01-01T10:01:00.000Z',
      }
      return route.fulfill({ json: { items: [task], handovers: [] } })
    }
    return route.fulfill({ json: { items: [], entries: [], sources: [], snapshots: [], taskJobs: [] } })
  })
  await page.goto('http://localhost/?tab=tasks')
  await page.addScriptTag({ content: bundle.outputFiles[0].text })
  const button = name => page.getByRole('button', { name, exact: true }).first()
  await button('Usuń zadanie Original').waitFor()
  const pending = page.waitForRequest('http://localhost/api/tasks')
  await button('Odśwież').click()
  await pending
  await button('Usuń zadanie Original').click()
  const current = button('Usuń zadanie Accepted')
  await current.waitFor()
  const delivered = page.waitForResponse('http://localhost/api/tasks')
  release.resolve()
  await (await delivered).finished()
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))))
  assert(await current.isVisible())
  assert(await page.getByText(/Zadanie zostało zmienione/).first().isVisible())
  console.log('PASS delayed workspace refresh preserves newer task and conflict notice')
} finally {
  await browser.close()
}
