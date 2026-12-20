/**
 * R327b captures: the four follow-up items on the console look pass.
 * Writes docs/proof/r327b-shots/<before|after>/<view>-<width>.png + audit.json.
 *
 *   npx tsx scripts/r327b-look-pass.mts <before|after>
 */
import { spawn, type ChildProcess } from 'node:child_process'
import { existsSync, mkdirSync, readdirSync, writeFileSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { createServer } from 'node:net'
import { join } from 'node:path'
import { chromium, type Browser, type Page } from 'playwright-core'

const consoleRoot = process.cwd()
const label = process.argv[2] === 'after' ? 'after' : 'before'
const outDir = join(consoleRoot, `docs/proof/r327b-shots/${label}`)

const VIEWS = [
  { id: 'overview', route: 'overview', widths: [1440] },
  { id: 'memory-fusion', route: 'memory-fusion', widths: [1440, 375] },
  { id: 'orchestrator', route: 'orchestrator', widths: [375] },
  { id: 'approvals', route: 'approvals', widths: [375, 1440] },
  { id: 'skills-evals', route: 'skills-evals', widths: [375] },
  { id: 'graph', route: 'graph', widths: [375] },
  { id: 'cost-attribution', route: 'cost-attribution', widths: [375] },
  { id: 'agent-efficiency', route: 'agent-efficiency', widths: [1440] },
  { id: 'mcp-fleet', route: 'mcp-fleet', widths: [1440] },
  { id: 'skill-matrix', route: 'skill-matrix', widths: [1440] },
  { id: 'costs', route: 'costs', widths: [1440] },
] as const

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
    await new Promise((d) => setTimeout(d, 500))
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
}

const AUDIT = `(() => {
  const vw = window.innerWidth
  const name = (el) => (el.getAttribute('aria-label') || el.textContent || '').replace(/\\s+/g, ' ').trim().slice(0, 60)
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
  // Node label lengths in the memory fusion D3 SVG.
  const svgTexts = Array.from(document.querySelectorAll('svg text')).map((t) => (t.textContent || '').trim()).filter(Boolean)
  return {
    width: vw,
    pageScrollWidth: document.documentElement.scrollWidth,
    clipped: clipped.slice(0, 20),
    tableControls: tableControls.slice(0, 30),
    svgLabels: svgTexts.slice(0, 60),
  }
})()`

async function main(): Promise<void> {
  mkdirSync(outDir, { recursive: true })
  const token = `r327b-${Math.random().toString(36).slice(2, 10)}`
  const home = join(tmpdir(), `console-r327b-look-${Date.now()}`)
  mkdirSync(home, { recursive: true })
  const port = await freePort()
  const base = `http://127.0.0.1:${port}`
  let server: ChildProcess | null = null
  let browser: Browser | null = null
  const report: Record<string, unknown> = {}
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
      try { localStorage.setItem('theme.name', JSON.stringify('phosphor')) } catch {}
    })
    for (const view of VIEWS) {
      for (const width of view.widths) {
        await page.setViewportSize({ width, height: width <= 375 ? 812 : 900 })
        await page.evaluate((route) => {
          const target = document.querySelector(`[data-nav-id="${route}"]`)
          if (target instanceof HTMLElement) target.click()
        }, view.route)
        await page.waitForTimeout(1400)
        const height = await page.evaluate(() => document.documentElement.scrollHeight)
        for (let y = 0; y < height; y += 700) {
          await page.evaluate((top) => window.scrollTo(0, top), y)
          await page.waitForTimeout(60)
        }
        await page.evaluate(() => window.scrollTo(0, 0))
        await page.waitForTimeout(300)
        await page.screenshot({ path: join(outDir, `${view.id}-${width}.png`), fullPage: true })
        const audit = await page.evaluate(AUDIT)
        report[`${view.id}-${width}`] = audit
        const a = audit as { pageScrollWidth: number; clipped: unknown[]; tableControls: unknown[] }
        process.stdout.write(`${view.id} ${width}: scroll ${a.pageScrollWidth}/${width} clipped=${a.clipped.length} tableControls=${a.tableControls.length}\n`)
      }
    }
  } finally {
    await browser?.close().catch(() => {})
    if (server && !server.killed) {
      server.kill('SIGTERM')
      await new Promise((d) => setTimeout(d, 800))
      if (!server.killed) server.kill('SIGKILL')
    }
  }
  writeFileSync(join(outDir, 'audit.json'), `${JSON.stringify(report, null, 2)}\n`)
}
void main().catch((e) => {
  console.error(e)
  process.exit(1)
})
