// Run from console with node --import tsx tests/registry-review-browser.mjs and Playwright Chromium installed.
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { AgentCoordinationAndEnvHubStore } from '../agent-env-mcp-server/src/store/agent-coordination-hub.ts'
import { SkillStore } from '../agent-env-mcp-server/src/store/skills.ts'
import assert from 'node:assert/strict'
import { build } from 'esbuild'
import { chromium } from 'playwright-core'

const bundle = await build({
  stdin: {
    contents: `
      import { createRoot } from 'react-dom/client'
      import { AgentCoordinationHubView } from './src/views/AgentCoordinationHubView.tsx'
      const root = createRoot(document.getElementById("root"))
      window.refresh = signal => root.render(<AgentCoordinationHubView refreshSignal={signal} onNavigate={() => {}} />)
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
const dir = await mkdtemp(join(tmpdir(), 'registry-browser-'))
try {
  const store = new AgentCoordinationAndEnvHubStore(join(dir, 'hub.json'))
  const empty = async () => []
  const data = await store.buildOverview({
    skills: { list: empty }, memory: { list: empty }, policies: { listRules: empty },
    orchestrator: { listProjects: empty },
  })
  data.agentPresence = [{ agentId: 'live-worker', mountedSkillSlugs: [] }]
  data.universalRegistry = [await store.registerUniversalSkill({}, {
    slug: 'review-test', name: 'Review test', description: 'Fixture',
    authorAgentId: 'test-author', instructions: 'Fixture instructions',
  })]
  const page = await browser.newPage({ locale: 'pl-PL' })
  page.setDefaultTimeout(15000)
  const errors = []
  page.on('pageerror', err => errors.push(err.message))
  const skills = new SkillStore(join(dir, 'skills'))
  const installFlags = []
  await page.route('http://localhost/**', async route => {
    const path = new URL(route.request().url()).pathname
    if (path === '/') return route.fulfill({ contentType: 'text/html', body: '<div id="root"></div>' })
    if (path.endsWith('/resolve-deps')) {
      const args = route.request().postDataJSON()
      if (args.autoInstallToSkillStore) assert.match(args.expectedPlanId, /^[a-f0-9]{64}$/)
      installFlags.push(args.autoInstallToSkillStore)
      return route.fulfill({ json: await store.resolveUniversalSkillDependencies({ skills }, args) })
    }
    if (path === '/api/coordination-hub') return route.fulfill({ json: data })
    return route.fulfill({ status: 400, json: { error: 'Test failure' } })
  })
  await page.goto('http://localhost/?tab=universal_registry')
  await page.addScriptTag({ content: bundle.outputFiles[0].text })
  const pull = page.getByRole('button', { name: /^(Pull|Pobierz).*DAG/i })
  await pull.waitFor()
  assert.ok(await pull.isDisabled())
  const map = page.getByRole('button', { name: 'Mapa DAG' })
  const install = page.getByRole('button', { name: /Zainstaluj brakujące skille/ })
  await map.click()
  await install.waitFor()
  assert.deepEqual(installFlags, [false])
  assert.deepEqual(await skills.list(), [])
  await install.click()
  await install.waitFor({ state: 'hidden' })
  assert.deepEqual(installFlags, [false, true])
  assert.deepEqual((await skills.list()).map(s => s.slug), ['review-test'])
  await store.registerUniversalSkill({}, {
    slug: 'review-test', name: 'Review test', description: 'Fixture',
    authorAgentId: 'test-author', instructions: 'Fixture instructions', requiresSkills: ['absent-leaf'],
  })
  await map.click()
  await page.getByRole('alert').filter({ hasText: 'absent-leaf' }).waitFor()
  assert.equal(await install.count(), 0)
  assert.deepEqual(installFlags, [false, true, false])
  console.log('PASS dependency preview without writes, explicit install and missing dependency')

  await page.locator('select').filter({ has: page.locator('option[value="live-worker"]') }).selectOption('live-worker')
  const posted = page.waitForRequest('**/universal-registry/pull')
  await pull.click()
  assert.equal((await posted).postDataJSON().targetAgentId, 'live-worker')
  const review = page.waitForRequest('**/universal-registry/verify')
  await page.getByRole('button', { name: /Weryfikacja równoległa|Peer-Verify/ }).click()
  assert.deepEqual((await review).postDataJSON(), {
    slug: 'review-test', expectedVersionId: 'v1', status: 'gold_standard',
  })
  assert.deepEqual(errors, [])
  console.log('PASS hub explicit recipient and revision-bound review')
} finally {
  await browser.close()
  await rm(dir, { recursive: true, force: true })
}
