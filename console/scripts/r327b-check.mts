/**
 * R327b checks: axe in two themes at two widths, the five follow-up views at
 * 375 px in six languages, and table control sizes. Run on the built console.
 *
 *   npx tsx scripts/r327b-check.mts
 */
import { spawn, type ChildProcess } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, readdirSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { createServer } from 'node:net'
import { join } from 'node:path'
import { chromium, type Browser, type Page } from 'playwright-core'

const consoleRoot = process.cwd()
const AXE_VIEWS = [
  'overview', 'orchestrator', 'approvals', 'skills-evals', 'graph', 'cost-attribution',
  'memory-fusion', 'agent-efficiency', 'mcp-fleet', 'skill-matrix', 'costs',
] as const
const FIVE = ['orchestrator', 'approvals', 'skills-evals', 'graph', 'cost-attribution'] as const
const TABLE_VIEWS = ['approvals', 'agent-efficiency', 'mcp-fleet', 'skill-matrix', 'costs'] as const
const LANGS = ['en', 'pl', 'de', 'es', 'fr', 'uk'] as const
const THEMES = ['phosphor', 'paper'] as const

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
      const a = probe.address()
      probe.close(() => accept(typeof a === 'object' && a ? a.port : 0))
    })
  })
}
async function waitForServer(base: string, deadlineMs: number): Promise<void> {
  const stop = Date.now() + deadlineMs
  while (Date.now() < stop) {
    try {
      if ((await fetch(`${base}/api/auth/status`)).ok) return
    } catch {}
    await new Promise((d) => setTimeout(d, 400))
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
  await page.waitForTimeout(600)
}
interface AuditResult {
  pageScrollWidth: number
  clipped: string[]
  tableControls: string[]
}
async function audit(page: Page): Promise<AuditResult> {
  return (await page.evaluate(`(() => {
    const vw = window.innerWidth
    const name = (el) => (el.getAttribute('aria-label') || el.textContent || '').replace(/\\s+/g, ' ').trim().slice(0, 50)
    const visible = (el) => {
      const r = el.getBoundingClientRect()
      if (r.width < 1 || r.height < 1) return false
      const s = getComputedStyle(el)
      return s.visibility !== 'hidden' && s.display !== 'none' && Number(s.opacity) > 0
    }
    const clipped = []
    for (const el of document.querySelectorAll('main *')) {
      if (!visible(el)) continue
      const r = el.getBoundingClientRect()
      const own = Array.from(el.childNodes).some((n) => n.nodeType === 3 && n.textContent && n.textContent.trim().length > 0)
      const ctl = el.matches('button, a[href], input, select, textarea, [role="button"], [role="tab"]')
      if (!own && !ctl) continue
      if (!(r.right > vw + 1 || (r.left < -1 && !el.closest('aside')))) continue
      let inScroller = false
      for (let p = el.parentElement; p && p !== document.body; p = p.parentElement) {
        const ps = getComputedStyle(p)
        if (ps.overflowX === 'auto' || ps.overflowX === 'scroll') { inScroller = true; break }
      }
      if (!inScroller) clipped.push(name(el))
    }
    const tableControls = []
    for (const t of document.querySelectorAll('table')) {
      for (const el of t.querySelectorAll('button, a[href], input, select, textarea, [role="button"]')) {
        if (!visible(el)) continue
        const r = el.getBoundingClientRect()
        if (r.height < 32 || r.width < 32) tableControls.push(name(el) + ' ' + Math.round(r.width) + 'x' + Math.round(r.height))
      }
    }
    return { pageScrollWidth: document.documentElement.scrollWidth, clipped: clipped.slice(0, 10), tableControls: tableControls.slice(0, 20) }
  })()`)) as AuditResult
}

async function main(): Promise<void> {
  const token = `r327b-check-${Math.random().toString(36).slice(2, 10)}`
  const home = join(tmpdir(), `console-r327b-check-${Date.now()}`)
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
    await page.evaluate(`${axeSource}\n;void 0`)

    // 1. Axe: two themes x two widths on the 11 views.
    const axeFailures: string[] = []
    for (const theme of THEMES) {
      await page.evaluate((name) => {
        document.documentElement.dataset.theme = name
        if (name === 'phosphor') document.documentElement.dataset.phosphor = 'orange'
        try { localStorage.setItem('theme.name', JSON.stringify(name)) } catch {}
      }, theme)
      for (const width of [1440, 375] as const) {
        await page.setViewportSize({ width, height: width === 375 ? 812 : 900 })
        for (const route of AXE_VIEWS) {
          await nav(page, route)
          const violations = (await page.evaluate(
            'window.axe.run(document, {}).then((r) => r.violations.map((v) => ({ id: v.id, nodes: v.nodes.map((n) => ({ target: n.target, html: n.html.slice(0, 200), summary: n.failureSummary })) })))',
          )) as Array<{ id: string; nodes: Array<{ target: unknown; html: string; summary: string }> }>
          if (violations.length > 0) {
            axeFailures.push(`${theme}/${route}@${width}: ${violations.map((v) => `${v.id}x${v.nodes.length}`).join(', ')}`)
            for (const v of violations) for (const n of v.nodes) console.log(`  AXE ${theme}/${route}@${width} ${v.id} ${JSON.stringify(n.target)} ${n.html} :: ${n.summary.replace(/\n/g, ' ')}`)
          }
        }
      }
    }
    console.log(`AXE_2_THEMES_2_WIDTHS ${axeFailures.length === 0 ? `ok 0 violations (${AXE_VIEWS.length} views x 2 themes x 2 widths)` : 'FAIL'}`)
    for (const line of axeFailures) console.log('  ' + line)

    // 2. Five follow-up views at 375 in six languages: no page scroll, no clipped element.
    await page.setViewportSize({ width: 375, height: 812 })
    const langFailures: string[] = []
    for (const lang of LANGS) {
      if (lang !== 'en') {
        await nav(page, 'overview')
        await page.evaluate(() => {
          const el = document.querySelector('button[aria-haspopup="dialog"]')
          if (el instanceof HTMLElement) el.click()
        })
        await page.locator('[role="dialog"]').waitFor({ state: 'visible', timeout: 5000 })
        await page.locator(`[role="dialog"] button[lang="${lang}"]`).first().click()
        await page.keyboard.press('Escape')
        await page.waitForTimeout(300)
      }
      for (const route of FIVE) {
        await nav(page, route)
        const m = await audit(page)
        if (m.pageScrollWidth > 376 || m.clipped.length > 0) langFailures.push(`${lang}/${route}: scroll ${m.pageScrollWidth}/375 clipped=${m.clipped.join(' | ')}`)
      }
    }
    console.log(`FIVE_VIEWS_6_LANGS_375 ${langFailures.length === 0 ? 'ok' : 'FAIL'}`)
    for (const line of langFailures) console.log('  ' + line)

    // 3. Table controls: no control under 32 px in data tables (1440 and 375, English).
    if (langFailures.length >= 0) {
      await nav(page, 'overview')
      await page.evaluate(() => {
        const el = document.querySelector('button[aria-haspopup="dialog"]')
        if (el instanceof HTMLElement) el.click()
      })
      await page.locator('[role="dialog"]').waitFor({ state: 'visible', timeout: 5000 })
      await page.locator('[role="dialog"] button[lang="en"]').first().click()
      await page.keyboard.press('Escape')
      await page.waitForTimeout(300)
    }
    const controlFailures: string[] = []
    for (const width of [1440, 375] as const) {
      await page.setViewportSize({ width, height: width === 375 ? 812 : 900 })
      for (const route of TABLE_VIEWS) {
        await nav(page, route)
        const m = await audit(page)
        if (m.tableControls.length > 0) controlFailures.push(`${route}@${width}: ${m.tableControls.join(' | ')}`)
      }
    }
    console.log(`TABLE_CONTROLS_32 ${controlFailures.length === 0 ? 'ok' : 'FAIL'}`)
    for (const line of controlFailures) console.log('  ' + line)

    if (axeFailures.length > 0 || langFailures.length > 0 || controlFailures.length > 0) process.exitCode = 1
  } finally {
    await browser?.close().catch(() => {})
    if (server && !server.killed) {
      server.kill('SIGTERM')
      await new Promise((d) => setTimeout(d, 800))
      if (!server.killed) server.kill('SIGKILL')
    }
  }
}
void main().catch((e) => {
  console.error(e)
  process.exit(1)
})
