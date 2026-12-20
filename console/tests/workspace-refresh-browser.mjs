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
  for (const files of [true, false]) {
    const tab = files ? 'files' : 'snapshots'
    const view = await browser.newPage({ locale: 'pl-PL' })
    view.setDefaultTimeout(8000)
    const hold = Promise.withResolvers()
    const ids = ['first.txt', 'second.txt']
    const snapshots = ids.map(id => ({
      id, label: id, createdAt: updatedAt, counts: {}, envelope: { stateRootHash: 'abc' },
    }))
    const path = id => files ? '/api/workspace/file?path=' + id : '/api/snapshots/' + id
    await view.route('http://localhost/**', async route => {
      const url = new URL(route.request().url())
      if (url.pathname === '/') return route.fulfill({ contentType: 'text/html', body: '<div id="root"></div>' })
      if (url.pathname.endsWith('/restore')) {
        return route.fulfill({ json: { restoredSnapshot: snapshots[1], safetyBackupSnapshot: snapshots[0] } })
      }
      const id = ids.find(key => path(key) === url.pathname + url.search)
      if (id) {
        if (id === ids[0]) await hold.promise
        return route.fulfill({ json: files
          ? { path: id, content: 'preview ' + id, totalChars: 20 }
          : { snapshot: snapshots.find(s => s.id === id) } })
      }
      return route.fulfill({ json: {
        items: [], handovers: [], sources: [], snapshots: files ? [] : snapshots,
        entries: ids.map(path => ({ type: 'file', path, size: 20 })),
      } })
    })
    await view.goto('http://localhost/?tab=' + tab)
    const first = view.waitForRequest('http://localhost' + path(ids[0]))
    await view.addScriptTag({ content: bundle.outputFiles[0].text })
    const select = id => view.getByRole('button').filter({ hasText: id }).first().click()
    if (files) await select(ids[0])
    await first
    await select(ids[1])
    const selected = view.locator(files ? 'pre' : 'h2').filter({ hasText: ids[1] })
    await selected.waitFor()
    const slow = view.waitForResponse('http://localhost' + path(ids[0]))
    hold.resolve()
    await (await slow).finished()
    await view.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))))
    assert(await selected.isVisible(), tab + ' reverted to earlier selection')
    if (!files) {
      const restore = view.waitForRequest(request => request.url().endsWith('/restore'))
      await view.getByRole('button', { name: 'Przywróć punkt kontrolny' }).click()
      assert.equal(new URL((await restore).url()).pathname, path(ids[1]) + '/restore')
    }
    await view.close()
    console.log('PASS delayed response preserves selection in ' + tab)
  }
} finally {
  await browser.close()
}
