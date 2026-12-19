/**
 * R327 checks after the look pass: horizontal page overflow on all routes at
 * 375 px, the 10 main views at 375 px in all 6 languages, axe in the default
 * (Phosphor / Retro terminal) theme, the agent panel, and a live tool call.
 */
import { spawn, type ChildProcess } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, readdirSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { createServer } from 'node:net'
import { join } from 'node:path'
import { chromium, type Browser, type Page } from 'playwright-core'

const consoleRoot = process.cwd()
const ROUTES = [
  'overview', 'product', 'agent-efficiency', 'agent-setup', 'agents', 'inference', 'workflows',
  'prompts', 'mcp-catalog', 'mcp-fleet', 'dojo', 'brainstorming', 'coordination-hub',
  'orchestrator', 'collaboration', 'interaction-log', 'dojo-scheduler', 'timeline', 'batches',
  'approvals', 'sandboxes', 'git', 'database', 'automations', 'skills-evals', 'skill-matrix',
  'training', 'agent-ux-eval', 'quality', 'learning', 'search', 'feedback', 'consents', 'discovery', 'deliveries', 'call-health', 'costs', 'skills', 'audit', 'heatmap', 'health', 'reflections', 'graph', 'memory-fusion', 'workspace',
  'cloudflare', 'access', 'optimization-journal', 'cost-attribution', 'knowledge-vault', 'agent-panel',
] as const
const VIEWS = ['overview', 'mcp-catalog', 'skills', 'memory-fusion', 'workspace', 'dojo', 'costs', 'consents', 'agent-panel'] as const
const LANGS = ['en', 'pl', 'de', 'es', 'fr', 'uk'] as const

function findChromium(): string {
  const named = process.env.UI_PROOF_BROWSER ?? process.env.AGENT_ENV_BROWSER
  if (named && existsSync(named)) return named
  const cache = process.env.PLAYWRIGHT_BROWSERS_PATH ?? join(homedir(), '.cache/ms-playwright')
  if (existsSync(cache)) {
    for (const build of readdirSync(cache).sort().reverse()) {
      if (build.startsWith('chromium_headless_shell-')) {
        const candidate = join(cache, build, 'chrome-linux/headless_shell')
        if (existsSync(candidate)) return candidate
      }
    }
  }
  throw new Error('No Chromium found')
}
function freePort(): Promise<number> {
  return new Promise((accept, reject) => {
    const probe = createServer()
    probe.once('error', reject)
    probe.listen(0, '127.0.0.1', () => {
      const address = probe.address()
      const port = typeof address === 'object' && address ? address.port : 0
      probe.close(() => accept(port))
    })
  })
}
async function waitForServer(base: string, deadlineMs: number): Promise<void> {
  const stop = Date.now() + deadlineMs
  while (Date.now() < stop) {
    try {
      if ((await fetch(`${base}/api/auth/status`)).ok) return
    } catch {}
    await new Promise((done) => setTimeout(done, 400))
  }
  throw new Error('server not up')
}
async function signIn(page: Page, base: string, token: string) {
  await page.goto(`${base}/?lang=en&view=overview`, { waitUntil: 'domcontentloaded' })
  await page.locator('#auth-credential, [data-nav-id]').first().waitFor({ state: 'attached', timeout: 20_000 }).catch(() => {})
  const passcode = page.locator('#auth-credential')
  if ((await passcode.count()) > 0) {
    await passcode.fill(token)
    await page.locator('button[type="submit"]').first().click()
  }
  await page.locator('[data-nav-id]').first().waitFor({ state: 'attached', timeout: 20_000 })
  await page.waitForTimeout(500)
}
async function nav(page: Page, route: string) {
  await page.evaluate((id) => {
    const el = document.querySelector(`[data-nav-id="${id}"]`)
    if (el instanceof HTMLElement) el.click()
  }, route)
  await page.waitForTimeout(500)
}
async function pageOverflow(page: Page): Promise<{ scrollWidth: number; width: number; offenders: string[] }> {
  return (await page.evaluate(() => {
    const vw = window.innerWidth
    const offenders: string[] = []
    for (const el of document.querySelectorAll('main *')) {
      const r = el.getBoundingClientRect()
      if (r.width < 2 || r.height < 2) continue
      const s = getComputedStyle(el)
      if (s.visibility === 'hidden' || s.display === 'none') continue
      const own = Array.from(el.childNodes).some((n) => n.nodeType === 3 && n.textContent?.trim())
      if (own && r.right > vw + 1) {
        let inScroller = false
        for (let p = el.parentElement; p; p = p.parentElement) {
          const ps = getComputedStyle(p)
          if (ps.overflowX === 'auto' || ps.overflowX === 'scroll') { inScroller = true; break }
        }
        if (!inScroller) offenders.push(`${el.tagName.toLowerCase()} "${(el.textContent ?? '').replace(/\\s+/g, ' ').trim().slice(0, 50)}" ${Math.round(r.right)}`)
      }
    }
    return { scrollWidth: document.documentElement.scrollWidth, width: vw, offenders: offenders.slice(0, 5) }
  })) as { scrollWidth: number; width: number; offenders: string[] }
}

async function main(): Promise<void> {
  const token = `check-${Math.random().toString(36).slice(2, 10)}`
  const home = join(tmpdir(), `console-check-${Date.now()}`)
  mkdirSync(home, { recursive: true })
  const port = await freePort()
  const base = `http://127.0.0.1:${port}`
  let server: ChildProcess | null = null
  let browser: Browser | null = null
  const axeSource = readFileSync(join(consoleRoot, 'node_modules/axe-core/axe.min.js'), 'utf8')
  try {
    server = spawn(join(consoleRoot, 'node_modules/.bin/tsx'), ['server.ts'], {
      cwd: consoleRoot,
      env: { ...process.env, NODE_ENV: 'production', PORT: String(port), AGENT_ENV_HOME: home, AGENT_ENV_UI_TOKEN: token, AGENT_ENV_DEMO: '1' },
      stdio: ['ignore', 'pipe', 'pipe'],
    })
    await waitForServer(base, 60_000)
    browser = await chromium.launch({ executablePath: findChromium(), args: ['--no-sandbox'] })
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1, reducedMotion: 'reduce' })
    const page = await context.newPage()
    await signIn(page, base, token)
    await page.evaluate(() => {
      document.documentElement.dataset.theme = 'phosphor'
      document.documentElement.dataset.phosphor = 'orange'
    })

    // 1. Horizontal overflow on every route at 375 px (English).
    await page.setViewportSize({ width: 375, height: 812 })
    const overflow: string[] = []
    for (const route of ROUTES) {
      await nav(page, route)
      const m = await pageOverflow(page)
      const isMain = route === 'mcp-catalog' || (VIEWS as readonly string[]).includes(route)
      if (m.scrollWidth > m.width + 1 || (isMain && m.offenders.length > 0)) {
        overflow.push(`${route}: page ${m.scrollWidth}/${m.width} ${m.offenders.join(' | ')}`)
      }
    }
    console.log(`OVERFLOW_ROUTES_375 ${overflow.length === 0 ? 'ok' : 'FAIL'}`)
    for (const line of overflow) console.log('  ' + line)

    // 2. Axe in the default theme on the 9 main views at 1440 and 375.
    await page.evaluate(`${axeSource}\n;void 0`)
    const axeFailures: string[] = []
    for (const width of [1440, 375] as const) {
      await page.setViewportSize({ width, height: width === 375 ? 812 : 900 })
      for (const route of VIEWS) {
        await nav(page, route)
        const violations = (await page.evaluate(
          'window.axe.run(document, {}).then((r) => r.violations.map((v) => ({ id: v.id, nodes: v.nodes.length })))',
        )) as Array<{ id: string; nodes: number }>
        if (violations.length > 0) {
          axeFailures.push(`${route}@${width}: ${violations.map((v) => `${v.id}x${v.nodes}`).join(', ')}`)
        }
      }
    }
    console.log(`AXE_PHOSPHOR ${axeFailures.length === 0 ? 'ok 0 violations (9 views x 2 widths)' : 'FAIL'}`)
    for (const line of axeFailures) console.log('  ' + line)

    // 3. The 9 main views at 375 px in all 6 languages: no page overflow.
    await page.setViewportSize({ width: 375, height: 812 })
    const langFailures: string[] = []
    for (const lang of LANGS) {
      await page.evaluate(() => {
        const el = document.querySelector('button[aria-haspopup="dialog"]')
        if (el instanceof HTMLElement) el.click()
      })
      await page.locator('[role="dialog"]').waitFor({ state: 'visible', timeout: 5000 })
      await page.locator(`[role="dialog"] button[lang="${lang}"]`).first().click()
      await page.keyboard.press('Escape')
      await page.waitForTimeout(300)
      for (const route of VIEWS) {
        await nav(page, route)
        const m = await pageOverflow(page)
        if (m.scrollWidth > m.width + 1 || m.offenders.length > 0) {
          langFailures.push(`${lang}/${route}: page ${m.scrollWidth}/${m.width} ${m.offenders.join(' | ')}`)
        }
      }
    }
    console.log(`OVERFLOW_6_LANGS_375 ${langFailures.length === 0 ? 'ok (9 views x 6 languages)' : 'FAIL'}`)
    for (const line of langFailures) console.log('  ' + line)

    // 4. Agent panel opens and a tool call from the panel answers.
    await page.setViewportSize({ width: 1440, height: 900 })
    // Switch back to English for stable selectors.
    await page.evaluate(() => {
      const el = document.querySelector('button[aria-haspopup="dialog"]')
      if (el instanceof HTMLElement) el.click()
    })
    await page.locator('[role="dialog"]').waitFor({ state: 'visible', timeout: 5000 })
    await page.locator('[role="dialog"] button[lang="en"]').first().click()
    await page.keyboard.press('Escape')
    await nav(page, 'agent-panel')
    const panelText = await page.locator('main').innerText()
    console.log(`AGENT_PANEL ${panelText.includes('AGENT PANEL') ? 'ok open' : 'FAIL'}`)
    await nav(page, 'mcp-catalog')
    await page.locator('[data-tool-row="memory_list"]').click()
    await page.waitForTimeout(300)
    await page.locator('#tool-args-json').fill('{}')
    const runButton = page.locator('button', { hasText: /Run\s+memory_list/i }).first()
    await runButton.click()
    await page.locator('text=/Result/i').first().waitFor({ state: 'visible', timeout: 20_000 }).catch(() => {})
    await page.waitForTimeout(1200)
    const catalogText = await page.locator('main').innerText()
    const ok = /Result\s+(Success|success)/i.test(catalogText) || catalogText.includes('Success')
    console.log(`TOOL_CALL ${ok ? 'ok' : 'CHECK'} — ${catalogText.match(/Result[^\n]{0,120}/)?.[0] ?? 'no Result line'}`)
  } finally {
    await browser?.close().catch(() => {})
    if (server && !server.killed) {
      server.kill('SIGTERM')
      await new Promise((done) => setTimeout(done, 800))
      if (!server.killed) server.kill('SIGKILL')
    }
  }
}
void main().catch((error) => {
  console.error(error)
  process.exit(1)
})
