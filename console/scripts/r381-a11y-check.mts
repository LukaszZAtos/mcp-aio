/**
 * R381 console accessibility audit.
 *
 * Runs the full axe engine in all eight themes on the four touched views plus
 * the views earlier proofs covered, stores per-theme and combined audit JSON,
 * writes screenshots of the four touched views, audits every link (name and
 * external new-tab wording) in six languages, exercises table arrow navigation
 * and verifies the Settings dialog focus trap/Escape/focus return.
 *
 * Run on the built console from `console/`:
 *   npx tsx scripts/r381-a11y-check.mts
 */
import { spawn, type ChildProcess } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { createServer } from 'node:net'
import { join } from 'node:path'
import { chromium, type Browser, type Page } from 'playwright-core'

const consoleRoot = process.cwd()
const outDir = join(consoleRoot, 'docs/proof/r381-shots')
const THEMES = ['phosphor', 'paper', 'graphite', 'sand', 'nord', 'contrast', 'solarized', 'pastel'] as const
const LANGS = ['en', 'pl', 'de', 'es', 'fr', 'uk'] as const
const TOUCHED = ['consents', 'deliveries', 'discovery', 'feedback'] as const
const ROUTES = [
  'overview', 'mcp-catalog', 'skills', 'memory-fusion', 'workspace', 'dojo', 'costs', 'consents', 'agent-panel',
  'orchestrator', 'approvals', 'skills-evals', 'graph', 'cost-attribution', 'agent-efficiency', 'mcp-fleet',
  'skill-matrix', 'cloudflare', 'deliveries', 'discovery', 'feedback',
] as const
const NEW_TAB_PHRASE: Record<string, string> = {
  en: 'opens in a new tab',
  pl: 'otwiera się w nowej karcie',
  de: 'öffnet sich in einem neuen Tab',
  es: 'se abre en una pestaña nueva',
  fr: "s'ouvre dans un nouvel onglet",
  uk: 'відкривається в новій вкладці',
}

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
      if (build.startsWith('chromium-')) {
        const candidate = join(cache, build, 'chrome-linux/chrome')
        if (existsSync(candidate)) return candidate
      }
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
      if ((await fetch(`${base}/api/auth/status`)).ok) return
    } catch {
      // Not up yet.
    }
    await new Promise((done) => setTimeout(done, 400))
  }
  throw new Error(`The console did not answer on ${base}.`)
}

async function openWithLogin(page: Page, url: string, token: string): Promise<void> {
  await page.goto(url, { waitUntil: 'domcontentloaded' })
  await page.locator('#auth-credential, [data-nav-id]').first().waitFor({ state: 'attached', timeout: 20_000 }).catch(() => {})
  const passcode = page.locator('#auth-credential')
  if ((await passcode.count()) > 0) {
    await passcode.fill(token)
    await page.locator('button[type="submit"]').first().click()
  }
  await page.locator('[data-nav-id]').first().waitFor({ state: 'attached', timeout: 20_000 })
  await page.waitForTimeout(400)
}

async function goRoute(page: Page, route: string): Promise<void> {
  await page.evaluate((id: string) => {
    const button = document.querySelector(`[data-nav-id="${id}"]`)
    if (button instanceof HTMLElement) button.click()
  }, route)
  await page.waitForTimeout(450)
  if (route === 'mcp-fleet') {
    await page.locator('table tbody tr').first().waitFor({ state: 'visible', timeout: 3000 }).catch(() => {})
    await page.waitForTimeout(150)
  }
}

async function setTheme(page: Page, theme: string): Promise<void> {
  await page.evaluate((next: string) => {
    document.documentElement.dataset.theme = next
    try {
      localStorage.setItem('theme.name', JSON.stringify(next))
    } catch {
      // Private windows can refuse storage; the dataset is what the audit reads.
    }
  }, theme)
  await page.waitForTimeout(250)
}

interface AxeViolation {
  id: string
  impact: string | null
  help: string
  nodes: Array<{ target: string[]; html: string; failureSummary: string }>
}

async function runAxe(page: Page): Promise<AxeViolation[]> {
  return (await page.evaluate(
    'window.axe.run(document, {}).then((r) => r.violations.map((v) => ({ id: v.id, impact: v.impact, help: v.help, nodes: v.nodes.map((n) => ({ target: n.target, html: n.html, failureSummary: n.failureSummary })) })))',
  )) as AxeViolation[]
}

interface LinkFinding {
  route: string
  href: string
  text: string
  ariaLabel: string | null
  target: string | null
  external: boolean
  hasVisibleText: boolean
  hasAriaLabel: boolean
  saysNewTab: boolean
}

async function auditLinks(page: Page, route: string, phrase: string): Promise<LinkFinding[]> {
  return (await page.evaluate(`((phrase) => {
    const out = []
    for (const el of document.querySelectorAll('a[href]')) {
      const html = el
      if (html.getClientRects().length === 0) continue
      const href = html.getAttribute('href') || ''
      const text = (html.innerText || '').replace(/\\s+/g, ' ').trim()
      const ariaLabel = html.getAttribute('aria-label')
      let external = false
      try {
        const url = new URL(href, location.href)
        external = url.origin !== location.origin
      } catch {
        external = false
      }
      if (html.getAttribute('target') === '_blank' && /^https?:/i.test(href)) external = true
      const name = (ariaLabel || text || '').toLowerCase()
      out.push({
        href,
        text: text.slice(0, 180),
        ariaLabel: ariaLabel ? ariaLabel.slice(0, 220) : null,
        target: html.getAttribute('target'),
        external,
        hasVisibleText: text.length > 0,
        hasAriaLabel: Boolean(ariaLabel && ariaLabel.trim().length > 0),
        saysNewTab: !external ? true : name.includes(phrase.toLowerCase()),
      })
    }
    return out
  })(${JSON.stringify(phrase)})`) as LinkFinding[]).map((item) => ({ ...item, route }))
}

async function auditTableKeyboard(page: Page): Promise<{ tables: number; rows: number; movedDown: boolean; movedUp: boolean; focusedRow: number | null }> {
  const info = (await page.evaluate(() => {
    const tables = Array.from(document.querySelectorAll('table'))
    const table = tables.find((item) => Array.from(item.tBodies).some((body) => Array.from(body.rows).some((row) => row.getClientRects().length > 0)))
    if (!table) return null
    const rows = Array.from(table.tBodies).flatMap((body) => Array.from(body.rows)).filter((row) => row.getClientRects().length > 0)
    if (rows.length === 0) return null
    rows[0]!.focus()
    return { tables: tables.length, rows: rows.length }
  })) as { tables: number; rows: number } | null
  if (!info) return { tables: 0, rows: 0, movedDown: false, movedUp: false, focusedRow: null }
  const rowIndex = () =>
    page.evaluate(() => {
      const active = document.activeElement
      if (!(active instanceof HTMLTableRowElement)) return null
      const table = active.closest('table')
      if (!table) return null
      const rows = Array.from(table.tBodies).flatMap((body) => Array.from(body.rows)).filter((row) => row.getClientRects().length > 0)
      return rows.indexOf(active)
    })
  await page.keyboard.press('ArrowDown')
  const down = await rowIndex()
  await page.keyboard.press('ArrowUp')
  const up = await rowIndex()
  const expectedDown = info.rows > 1 ? 1 : 0
  const expectedUp = 0
  return { ...info, movedDown: down === expectedDown, movedUp: up === expectedUp, focusedRow: up }
}

async function auditSettingsKeyboard(page: Page): Promise<Record<string, unknown>> {
  await goRoute(page, 'overview')
  const opener = page.locator('button[aria-haspopup="dialog"]').first()
  await opener.focus()
  await opener.click()
  await page.waitForTimeout(250)
  const open = (await page.evaluate(() => {
    const dialog = document.querySelector('[role="dialog"][aria-modal="true"]')
    if (!dialog) return null
    return { hasDialog: true, focusInside: dialog.contains(document.activeElement) }
  })) as { hasDialog: boolean; focusInside: boolean } | null
  let tabStayedInside = true
  for (let i = 0; i < 24; i += 1) {
    await page.keyboard.press('Tab')
    const inside = await page.evaluate(() => {
      const dialog = document.querySelector('[role="dialog"][aria-modal="true"]')
      return Boolean(dialog && dialog.contains(document.activeElement))
    })
    if (!inside) {
      tabStayedInside = false
      break
    }
  }
  await page.keyboard.press('Shift+Tab')
  const shiftTabInside = await page.evaluate(() => {
    const dialog = document.querySelector('[role="dialog"][aria-modal="true"]')
    return Boolean(dialog && dialog.contains(document.activeElement))
  })
  await page.keyboard.press('Escape')
  await page.waitForTimeout(200)
  const closed = await page.evaluate(() => {
    const dialog = document.querySelector('[role="dialog"][aria-modal="true"]')
    const active = document.activeElement
    return {
      dialogClosed: !dialog,
      focusReturned: active instanceof HTMLElement && active.getAttribute('aria-haspopup') === 'dialog',
      activeLabel: active instanceof HTMLElement ? active.getAttribute('title') || active.textContent || '' : '',
    }
  })
  return { open, tabStayedInside, shiftTabInside, ...closed }
}

async function main(): Promise<void> {
  mkdirSync(outDir, { recursive: true })
  const token = `r381-a11y-${Math.random().toString(36).slice(2, 10)}`
  const home = join(tmpdir(), `console-r381-a11y-${Date.now()}`)
  mkdirSync(home, { recursive: true })
  const port = await freePort()
  const base = `http://127.0.0.1:${port}`
  const axeSource = readFileSync(join(consoleRoot, 'node_modules/axe-core/axe.min.js'), 'utf8')
  let server: ChildProcess | null = null
  let browser: Browser | null = null
  const failures: string[] = []
  const perTheme: Record<string, { theme: string; violations: Record<string, AxeViolation[]>; nodes: number }> = {}
  const linkFindings: LinkFinding[] = []
  const linkLanguages: Record<string, LinkFinding[]> = {}
  const keyboard: { tables: Record<string, unknown>; settings: Record<string, unknown> | null } = { tables: {}, settings: null }
  const screenshots: string[] = []

  try {
    server = spawn(join(consoleRoot, 'node_modules/.bin/tsx'), ['server.ts'], {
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
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1, reducedMotion: 'reduce' })
    const page = await context.newPage()
    await openWithLogin(page, `${base}/?lang=en&view=overview`, token)
    await page.evaluate(`${axeSource}\n;void 0`)

    for (const theme of THEMES) {
      await setTheme(page, theme)
      const violationsByRoute: Record<string, AxeViolation[]> = {}
      let themeNodes = 0
      for (const route of ROUTES) {
        await goRoute(page, route)
        const violations = await runAxe(page)
        violationsByRoute[route] = violations
        themeNodes += violations.reduce((sum, item) => sum + item.nodes.length, 0)
        if (violations.length > 0) {
          failures.push(`axe ${theme}/${route}: ${violations.map((v) => `${v.id}x${v.nodes.length}`).join(', ')}`)
        }
        if (theme === 'phosphor') {
          const found = await auditLinks(page, route, NEW_TAB_PHRASE.en!)
          linkFindings.push(...found)
          for (const link of found) {
            if (!link.hasVisibleText && !link.hasAriaLabel) failures.push(`link ${route} has no visible text or aria-label: ${link.href}`)
            if (link.external && !link.saysNewTab) failures.push(`external link ${route} does not say it opens a new tab: ${link.href} (${link.ariaLabel || link.text})`)
          }
          await page.waitForFunction(
            () => Array.from(document.querySelectorAll('table tbody tr')).some((row) => row.getClientRects().length > 0),
            undefined,
            { timeout: 2000 },
          ).catch(() => {})
          await page.waitForTimeout(120)
          keyboard.tables[route] = await auditTableKeyboard(page)
        }
        if ((TOUCHED as readonly string[]).includes(route)) {
          const name = `shot-${theme}-${route}.png`
          await page.screenshot({ path: join(outDir, name) })
          screenshots.push(name)
        }
        process.stdout.write(`${theme} ${route}: ${violations.reduce((sum, v) => sum + v.nodes.length, 0)} axe nodes\n`)
      }
      perTheme[theme] = { theme, violations: violationsByRoute, nodes: themeNodes }
      writeFileSync(join(outDir, `axe-${theme}.json`), `${JSON.stringify(perTheme[theme], null, 2)}\n`)
    }

    // External-link wording in all six languages on the two routes with external links.
    for (const lang of LANGS) {
      await openWithLogin(page, `${base}/?lang=${lang}&view=skills`, token)
      const phrase = NEW_TAB_PHRASE[lang]!
      const found: LinkFinding[] = []
      for (const route of ['skills', 'cloudflare'] as const) {
        await goRoute(page, route)
        const routeLinks = await auditLinks(page, route, phrase)
        found.push(...routeLinks)
        for (const link of routeLinks) {
          if (!link.hasVisibleText && !link.hasAriaLabel) failures.push(`link ${lang}/${route} has no visible text or aria-label: ${link.href}`)
          if (link.external && !link.saysNewTab) failures.push(`external link ${lang}/${route} does not say it opens a new tab: ${link.href} (${link.ariaLabel || link.text})`)
        }
      }
      linkLanguages[lang] = found
    }

    // Settings dialog keyboard: focus enters, Tab stays trapped, Escape closes and returns focus.
    await openWithLogin(page, `${base}/?lang=en&view=overview`, token)
    keyboard.settings = await auditSettingsKeyboard(page)
    await page.screenshot({ path: join(outDir, 'shot-phosphor-settings-focus.png') })
    screenshots.push('shot-phosphor-settings-focus.png')
    for (const [route, result] of Object.entries(keyboard.tables)) {
      const item = result as { tables: number; rows: number; movedDown: boolean; movedUp: boolean }
      if (item.rows > 0 && (!item.movedDown || !item.movedUp)) {
        failures.push(`table arrows ${route}: rows=${item.rows} down=${item.movedDown} up=${item.movedUp}`)
      }
    }
    const settings = keyboard.settings as Record<string, unknown>
    const settingsOpen = settings.open as { hasDialog: boolean; focusInside: boolean } | null
    if (!settingsOpen?.hasDialog || !settingsOpen.focusInside) failures.push('settings dialog did not take focus')
    if (!settings.tabStayedInside || !settings.shiftTabInside) failures.push('settings dialog Tab trap failed')
    if (!settings.dialogClosed || !settings.focusReturned) failures.push('settings dialog Escape/focus return failed')

    for (const theme of THEMES) {
      const entry = perTheme[theme]!
      if (entry.nodes > 0) {
        process.stdout.write(`theme ${theme}: FAIL ${entry.nodes} nodes\n`)
      } else {
        process.stdout.write(`theme ${theme}: PASS 0 nodes\n`)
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

  const summary = {
    generatedAt: new Date().toISOString(),
    routes: ROUTES,
    touchedViews: TOUCHED,
    themes: Object.fromEntries(THEMES.map((theme) => [theme, perTheme[theme]?.nodes ?? 0])),
    perTheme: Object.fromEntries(THEMES.map((theme) => [theme, `axe-${theme}.json`])),
    screenshots,
    linkFindings,
    linkLanguages,
    keyboard,
    failures,
  }
  writeFileSync(join(outDir, 'audit.json'), `${JSON.stringify(summary, null, 2)}\n`)
  process.stdout.write(
    failures.length === 0
      ? `R381_A11Y ok: ${ROUTES.length} routes x ${THEMES.length} themes, ${linkFindings.length} link checks, ${screenshots.length} screenshots\n`
      : `R381_A11Y FAIL:\n${failures.join('\n')}\n`,
  )
  if (failures.length > 0) process.exitCode = 1
}

await main()
