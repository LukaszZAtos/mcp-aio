/**
 * R327 console look pass: capture main views at four widths in the default
 * theme (Phosphor, the Retro terminal look) and collect visible layout flaws.
 *
 *   npx tsx scripts/r327-look-pass.mts <before|after>
 */
import { spawn, type ChildProcess } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { createServer } from 'node:net'
import { join } from 'node:path'
import { chromium, type Browser, type Page } from 'playwright-core'

const consoleRoot = process.cwd()
const label = process.argv[2] === 'after' ? 'after' : 'before'
const outDir = join(consoleRoot, `docs/proof/r327-shots/${label}`)

const VIEWS = [
  { id: 'overview', route: 'overview' },
  { id: 'tools', route: 'mcp-catalog' },
  { id: 'skills', route: 'skills' },
  { id: 'memory', route: 'memory-fusion' },
  { id: 'goals', route: 'workspace' },
  { id: 'runs', route: 'dojo' },
  { id: 'costs', route: 'costs' },
  { id: 'consent', route: 'consents' },
  { id: 'settings', route: 'overview', modal: true },
  { id: 'agent-panel', route: 'agent-panel' },
] as const

const WIDTHS = [375, 768, 1024, 1440] as const

function findChromium(): string {
  const named = process.env.UI_PROOF_BROWSER ?? process.env.AGENT_ENV_BROWSER
  if (named && existsSync(named)) return named
  const cache = process.env.PLAYWRIGHT_BROWSERS_PATH ?? join(homedir(), '.cache/ms-playwright')
  if (existsSync(cache)) {
    const builds = readdirSync(cache).sort().reverse()
    for (const build of builds.filter((name) => name.startsWith('chromium_headless_shell-'))) {
      const candidate = join(cache, build, 'chrome-linux/headless_shell')
      if (existsSync(candidate)) return candidate
    }
    for (const build of builds.filter((name) => name.startsWith('chromium-'))) {
      const candidate = join(cache, build, 'chrome-linux/chrome')
      if (existsSync(candidate)) return candidate
    }
  }
  throw new Error('No Chromium found. Set UI_PROOF_BROWSER to a browser binary.')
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
      const answer = await fetch(`${base}/api/auth/status`)
      if (answer.ok) return
    } catch {
      // Not up yet.
    }
    await new Promise((done) => setTimeout(done, 500))
  }
  throw new Error(`The console did not answer on ${base}.`)
}

async function signIn(page: Page, base: string, token: string) {
  await page.goto(`${base}/?lang=en&view=overview`, { waitUntil: 'domcontentloaded' })
  await page
    .locator('#auth-credential, [data-nav-id]')
    .first()
    .waitFor({ state: 'attached', timeout: 20_000 })
    .catch(() => {})
  const passcode = page.locator('#auth-credential')
  if ((await passcode.count()) > 0) {
    await passcode.fill(token)
    const confirm = page.locator('#auth-confirm')
    if ((await confirm.count()) > 0) await confirm.fill(token)
    const submit = page.locator('button[type="submit"]').first()
    if ((await submit.count()) > 0) await submit.click()
    else await passcode.press('Enter')
  }
  await page.locator('[data-nav-id]').first().waitFor({ state: 'attached', timeout: 20_000 })
}

interface Finding {
  kind: string
  detail: string
}

const AUDIT_SCRIPT = `(() => {
  const out = { width: window.innerWidth, pageScrollWidth: document.documentElement.scrollWidth, clipped: [], overflow: [], tiny: [], breakAll: [], headers: [] };
  const visible = (el) => {
    const r = el.getBoundingClientRect();
    if (r.width < 1 || r.height < 1) return false;
    const s = getComputedStyle(el);
    return s.visibility !== 'hidden' && s.display !== 'none' && Number(s.opacity) > 0;
  };
  const name = (el) => {
    const t = (el.getAttribute('aria-label') || el.textContent || '').replace(/\\s+/g, ' ').trim().slice(0, 80);
    return el.tagName.toLowerCase() + (el.className && typeof el.className === 'string' ? '.' + el.className.split(/\\s+/).slice(0, 4).join('.') : '') + ' "' + t + '"';
  };
  const vw = window.innerWidth;
  for (const el of document.querySelectorAll('body *')) {
    if (!visible(el)) continue;
    const s = getComputedStyle(el);
    const r = el.getBoundingClientRect();
    const ownText = Array.from(el.childNodes).some((n) => n.nodeType === 3 && n.textContent && n.textContent.trim().length > 0);
    if (ownText && (r.right > vw + 1 || (r.left < -1 && !el.closest('aside')))) {
      out.overflow.push({ el: name(el), left: Math.round(r.left), right: Math.round(r.right), vw });
    }
    if (ownText && el.scrollWidth > el.clientWidth + 1 && el.clientWidth > 0 && (s.overflowX === 'hidden' || s.overflow === 'hidden' || s.whiteSpace === 'nowrap')) {
      out.clipped.push({ el: name(el), clientWidth: el.clientWidth, scrollWidth: el.scrollWidth });
    }
    if (ownText && (s.overflowWrap === 'anywhere' || s.wordBreak === 'break-all')) {
      out.breakAll.push({ el: name(el), wrap: s.overflowWrap, wordBreak: s.wordBreak });
    }
    if (el.matches('button, a[href], input, select, textarea, [role="button"], [role="tab"], [role="radio"]')) {
      if ((r.height < 30 || r.width < 30) && pricey(el)) out.tiny.push({ el: name(el), w: Math.round(r.width), h: Math.round(r.height) });
    }
  }
  function pricey(el) {
    if (el.closest('table') || el.closest('pre') || el.closest('svg')) return false;
    return true;
  }
  for (const h of document.querySelectorAll('h1, h2')) {
    const t = (h.textContent || '').replace(/\\s+/g, ' ').trim();
    if (t) out.headers.push({ tag: h.tagName, text: t.slice(0, 100) });
  }
  return out;
})()`

async function main(): Promise<void> {
  mkdirSync(outDir, { recursive: true })
  const token = `look-${Math.random().toString(36).slice(2, 10)}`
  const home = join(tmpdir(), `console-look-${Date.now()}`)
  mkdirSync(home, { recursive: true })
  const port = await freePort()
  const base = `http://127.0.0.1:${port}`
  let server: ChildProcess | null = null
  let browser: Browser | null = null
  const report: Record<string, unknown> = {}

  try {
    const tsx = process.platform === 'win32' ? 'tsx.cmd' : 'tsx'
    server = spawn(join(consoleRoot, 'node_modules/.bin', tsx), ['server.ts'], {
      cwd: consoleRoot,
      env: {
        ...process.env,
        NODE_ENV: 'production',
        PORT: String(port),
        AGENT_ENV_HOME: home,
        AGENT_ENV_UI_TOKEN: token,
        AGENT_ENV_DEMO: '1',
      },
      stdio: ['ignore', 'pipe', 'pipe'],
    })
    await waitForServer(base, 60_000)
    browser = await chromium.launch({ executablePath: findChromium(), args: ['--no-sandbox'] })
    const context = await browser.newContext({
      viewport: { width: 1440, height: 900 },
      deviceScaleFactor: 1,
      reducedMotion: 'reduce',
    })
    const page = await context.newPage()

    for (const view of VIEWS) {
      for (const width of WIDTHS) {
        await page.setViewportSize({ width, height: width <= 375 ? 812 : 900 })
        await signIn(page, base, token)
        await page.evaluate((route) => {
          document.documentElement.dataset.theme = 'phosphor'
          document.documentElement.dataset.phosphor = 'orange'
          try { localStorage.setItem('theme.name', JSON.stringify('phosphor')) } catch {}
          const target = document.querySelector('[data-nav-id="' + route + '"]')
          if (target instanceof HTMLElement) target.click()
        }, view.route)
        if (view.route === 'overview') {
          await page.locator('[data-card="metric"]').first().waitFor({ state: 'attached', timeout: 15_000 }).catch(() => {})
        }
        await page.waitForTimeout(1100)
        if ('modal' in view && view.modal) {
          await page.evaluate(() => {
            const el = document.querySelector('button[aria-haspopup="dialog"]')
            if (el instanceof HTMLElement) el.click()
          })
          await page.locator('[role="dialog"]').waitFor({ state: 'visible', timeout: 5000 }).catch(() => {})
          await page.waitForTimeout(400)
        }
        // Scroll through once so lazy content and animations settle, then top.
        const height = await page.evaluate(() => document.documentElement.scrollHeight)
        for (let y = 0; y < height; y += 700) {
          await page.evaluate((top) => window.scrollTo(0, top), y)
          await page.waitForTimeout(60)
        }
        await page.evaluate(() => window.scrollTo(0, 0))
        await page.waitForTimeout(250)

        const shot = join(outDir, `${view.id}-${width}.png`)
        await page.screenshot({ path: shot, fullPage: !(('modal' in view && view.modal)) })
        const audit = await page.evaluate(AUDIT_SCRIPT)
        report[`${view.id}-${width}`] = audit
        const a = audit as { pageScrollWidth: number; width: number; clipped: unknown[]; overflow: unknown[]; tiny: unknown[]; breakAll: unknown[] }
        process.stdout.write(
          `${view.id} ${width}: scroll ${a.pageScrollWidth}/${a.width} clipped=${a.clipped.length} overflow=${a.overflow.length} tiny=${a.tiny.length} breakAll=${a.breakAll.length}\n`,
        )
      }
      if ('modal' in view && view.modal) {
        await page.keyboard.press('Escape').catch(() => {})
      }
    }
  } finally {
    await browser?.close().catch(() => {})
    if (server && !server.killed) {
      server.kill('SIGTERM')
      await new Promise((done) => setTimeout(done, 800))
      if (!server.killed) server.kill('SIGKILL')
    }
  }
  writeFileSync(join(outDir, 'audit.json'), `${JSON.stringify(report, null, 2)}\n`)
}

void main().catch((error) => {
  console.error(error)
  process.exit(1)
})
