/**
 * R327b audit: find elements that cross the 375 px viewport inside a clipping
 * ancestor (no page scroll), and list controls in data tables under 32 px.
 *
 *   npx tsx scripts/r327b-audit.mts [route,route,...] [width]
 */
import { spawn, type ChildProcess } from 'node:child_process'
import { existsSync, mkdirSync, readdirSync, writeFileSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { createServer } from 'node:net'
import { join } from 'node:path'
import { chromium, type Browser, type Page } from 'playwright-core'

const consoleRoot = process.cwd()
const ROUTES = (process.argv[2] && process.argv[2] !== '--all'
  ? process.argv[2].split(',')
  : [
      'orchestrator', 'approvals', 'skills-evals', 'graph', 'cost-attribution',
      'overview', 'product', 'agent-efficiency', 'agent-setup', 'agents', 'inference', 'workflows',
      'prompts', 'mcp-catalog', 'mcp-fleet', 'dojo', 'brainstorming', 'coordination-hub',
      'collaboration', 'interaction-log', 'dojo-scheduler', 'timeline', 'batches',
      'sandboxes', 'git', 'database', 'automations', 'skill-matrix',
      'training', 'agent-ux-eval', 'quality', 'learning', 'search', 'feedback', 'consents', 'discovery', 'deliveries', 'call-health', 'costs', 'skills', 'audit', 'heatmap', 'health', 'reflections', 'memory-fusion', 'workspace',
      'cloudflare', 'access', 'optimization-journal', 'knowledge-vault', 'agent-panel',
    ])
const WIDTH = Number(process.argv[3] ?? 375)
const OUT = process.argv[4]
const LANGS = (process.argv[5] ?? 'en').split(',')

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
  await page.waitForTimeout(900)
}

const AUDIT = `(() => {
  const vw = window.innerWidth
  const name = (el) => {
    const t = (el.getAttribute('aria-label') || el.textContent || '').replace(/\\s+/g, ' ').trim().slice(0, 70)
    return el.tagName.toLowerCase() + ' "' + t + '"'
  }
  const visible = (el) => {
    const r = el.getBoundingClientRect()
    if (r.width < 1 || r.height < 1) return false
    const s = getComputedStyle(el)
    return s.visibility !== 'hidden' && s.display !== 'none' && Number(s.opacity) > 0
  }
  const clipped = []
  const scrolled = []
  for (const el of document.querySelectorAll('main *')) {
    if (!visible(el)) continue
    const r = el.getBoundingClientRect()
    const own = Array.from(el.childNodes).some((n) => n.nodeType === 3 && n.textContent && n.textContent.trim().length > 0)
    const ctl = el.matches('button, a[href], input, select, textarea, [role="button"], [role="tab"]')
    if (!own && !ctl) continue
    if (!(r.right > vw + 1 || (r.left < -1 && !el.closest('aside')))) continue
    // Walk ancestors: if one scrolls horizontally, the element is reachable, not clipped.
    let scroller = null
    let clipper = null
    for (let p = el.parentElement; p && p !== document.body; p = p.parentElement) {
      const ps = getComputedStyle(p)
      if ((ps.overflowX === 'auto' || ps.overflowX === 'scroll') && !scroller) scroller = name(p)
      if ((ps.overflowX === 'hidden' || ps.overflowX === 'clip') && !clipper) clipper = name(p)
    }
    if (scroller) { scrolled.push({ el: name(el), left: Math.round(r.left), right: Math.round(r.right), rightEdge: Math.round(r.right), clipper, scroller }); continue }
    clipped.push({ el: name(el), left: Math.round(r.left), right: Math.round(r.right), clipper })
  }
  const ownClip = []
  for (const el of document.querySelectorAll('main *')) {
    if (!visible(el)) continue
    const r = el.getBoundingClientRect()
    const own = Array.from(el.childNodes).some((n) => n.nodeType === 3 && n.textContent && n.textContent.trim().length > 0)
    const ctl = el.matches('button, a[href], input, select, textarea, [role="button"], [role="tab"]')
    if (!own && !ctl) continue
    const s = getComputedStyle(el)
    if (el.scrollWidth > el.clientWidth + 1 && el.clientWidth > 0 && (s.overflowX === 'hidden' || s.overflow === 'hidden' || s.whiteSpace === 'nowrap')) {
      ownClip.push({ el: name(el), clientWidth: el.clientWidth, scrollWidth: el.scrollWidth, title: el.getAttribute('title') ? true : false })
    }
  }
  const tableControls = []
  for (const t of document.querySelectorAll('table')) {
    for (const el of t.querySelectorAll('button, a[href], input, select, textarea, [role="button"]')) {
      if (!visible(el)) continue
      const r = el.getBoundingClientRect()
      if (r.height < 32 || r.width < 32) {
        tableControls.push({ el: name(el), w: Math.round(r.width), h: Math.round(r.height), table: name(t).slice(0, 50) })
      }
    }
  }
  return {
    width: vw,
    pageScrollWidth: document.documentElement.scrollWidth,
    clipped: clipped.slice(0, 40),
    scrolled: scrolled.slice(0, 40),
    ownClip: ownClip.slice(0, 40),
    tableControls: tableControls.slice(0, 80),
  }
})()`

async function main(): Promise<void> {
  const token = `r327b-${Math.random().toString(36).slice(2, 10)}`
  const home = join(tmpdir(), `console-r327b-${Date.now()}`)
  mkdirSync(home, { recursive: true })
  const port = await freePort()
  const base = `http://127.0.0.1:${port}`
  let server: ChildProcess | null = null
  let browser: Browser | null = null
  const out: Record<string, unknown> = {}
  try {
    server = spawn(join(consoleRoot, 'node_modules/.bin/tsx'), ['server.ts'], {
      cwd: consoleRoot,
      env: { ...process.env, NODE_ENV: 'production', PORT: String(port), AGENT_ENV_HOME: home, AGENT_ENV_UI_TOKEN: token, AGENT_ENV_DEMO: '1' },
      stdio: ['ignore', 'pipe', 'pipe'],
    })
    await waitForServer(base, 60_000)
    browser = await chromium.launch({ executablePath: findChromium(), args: ['--no-sandbox'] })
    const context = await browser.newContext({ viewport: { width: WIDTH, height: WIDTH <= 375 ? 812 : 900 }, deviceScaleFactor: 1, reducedMotion: 'reduce' })
    const page = await context.newPage()
    await signIn(page, base, token)
    await page.evaluate(() => {
      document.documentElement.dataset.theme = 'phosphor'
      document.documentElement.dataset.phosphor = 'orange'
    })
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
        await page.waitForTimeout(400)
      }
      for (const route of ROUTES) {
        await nav(page, route)
        const res = await page.evaluate(AUDIT) as { pageScrollWidth: number; clipped: Array<{ el: string; left: number; right: number; clipper: string | null }>; scrolled: Array<{ el: string; left: number; right: number; scroller: string }>; ownClip: Array<{ el: string; clientWidth: number; scrollWidth: number; title: boolean }>; tableControls: Array<{ el: string; w: number; h: number }> }
        out[`${lang}:${route}`] = res
        console.log(`${lang}/${route}@${WIDTH}: scroll ${res.pageScrollWidth}/${WIDTH} clipped=${res.clipped.length} scrolled=${res.scrolled.length} ownClip=${res.ownClip.length} tableControls=${res.tableControls.length}`)
        for (const c of res.clipped.slice(0, 12)) console.log(`  CLIP ${c.el} [${c.left}..${c.right}] clip=${c.clipper}`)
        for (const c of res.scrolled.slice(0, 12)) console.log(`  SCROLLED ${c.el} [${c.left}..${c.right}] in=${c.scroller}`)
        for (const c of res.ownClip.slice(0, 12)) console.log(`  OWNCLIP ${c.el} ${c.scrollWidth}>${c.clientWidth} title=${c.title}`)
        for (const c of res.tableControls.slice(0, 12)) console.log(`  CTRL ${c.w}x${c.h} ${c.el}`)
      }
    }
    if (OUT) writeFileSync(OUT, `${JSON.stringify(out, null, 2)}\n`)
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
