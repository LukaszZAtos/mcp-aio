/**
 * R373 federation console captures: the federation panel (upstream list,
 * degraded state, measured context cost and probe panel) in 6 languages,
 * 2 themes and 4 widths, plus audit.json. Run on the built console:
 *
 *   npx tsx scripts/r373-federation-shots.mts
 */
import { spawn, type ChildProcess } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { createServer } from 'node:net'
import { join } from 'node:path'
import { chromium, type Browser, type Page } from 'playwright-core'

const consoleRoot = process.cwd()
const outDir = join(consoleRoot, 'docs/proof/r373-shots')
const LANGS = ['en', 'pl', 'de', 'es', 'fr', 'uk'] as const
const THEMES = ['phosphor', 'paper'] as const
const WIDTHS = [375, 768, 1024, 1440] as const

const PIN = 'a'.repeat(64)
const PENDING = 'b'.repeat(64)

function record(index: number, overrides: Record<string, unknown> = {}) {
  return {
    id: `up_r373${index.toString().padStart(2, '0')}`,
    name: `upstream-${index.toString().padStart(2, '0')}`,
    url: `https://upstream-${index.toString().padStart(2, '0')}.example.net/mcp`,
    transport: 'streamable-http',
    auth: null,
    enabled: true,
    status: 'degraded',
    createdAt: '2026-12-20T09:00:00.000Z',
    updatedAt: '2026-12-20T09:00:00.000Z',
    failure: 'context_budget',
    toolCount: 0,
    catalogTokens: 0,
    driftDetected: false,
    ...overrides,
  }
}

// Deterministic R365 fixture: 10 records x 15 entries; 2 ready with 30 entries
// and 1,860 catalog tokens, 8 degraded with context_budget. Measured R365
// profile costs: gateway 49/600, tool_search 261/4,000, full 1,860/8,000,
// worst case 2,170/10,000. One degraded record also carries a pending digest so
// the approval control is visible.
const FIXTURE = {
  upstreams: [
    record(1, {
      name: 'docs-hub', url: 'https://mcp.deepwiki.com/mcp', status: 'ready',
      toolCount: 15, catalogTokens: 940, pin: PIN, failure: undefined,
    }),
    record(2, {
      name: 'search-hub', url: 'https://mcp.search.example.net/mcp', status: 'ready',
      toolCount: 15, catalogTokens: 920, pin: PIN, failure: undefined,
    }),
    record(3, {
      name: 'deepwiki', url: 'https://mcp.deepwiki.com/mcp', status: 'degraded',
      failure: 'context_budget', pin: PIN, pendingDigest: PENDING, suspect: true, driftDetected: true,
    }),
    ...Array.from({ length: 7 }, (_, i) => record(i + 4)),
  ],
  totals: { toolCount: 30, catalogTokens: 1860 },
  count: 10,
  limit: 10,
  auditDegraded: false,
  contextCost: {
    gateway: { tokens: 49, limit: 600, within: true, records: 2 },
    tool_search: { tokens: 261, limit: 4000, within: true, matches: 2 },
    full: { tokens: 1860, limit: 8000, within: true, readyTools: 30, readyUpstreams: 2 },
    worstCase: { tokens: 2170, limit: 10000, within: true, components: { gateway: 49, tool_search: 261, full: 1860 } },
    readyTools: 30,
    readyUpstreams: 2,
  },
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
    } catch {
      // not up yet
    }
    await new Promise((d) => setTimeout(d, 400))
  }
  throw new Error('server not up')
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
  await page.waitForTimeout(350)
}

const AUDIT_SOURCE = `((scope) => {
  const panel = document.querySelector(scope)
  if (!panel) return { missing: true }
  const vw = window.innerWidth
  const visible = (el) => {
    const r = el.getBoundingClientRect()
    if (r.width < 1 || r.height < 1) return false
    const s = getComputedStyle(el)
    return s.visibility !== 'hidden' && s.display !== 'none' && Number(s.opacity) > 0
  }
  const name = (el) => (el.getAttribute('aria-label') || el.textContent || '').replace(/\\s+/g, ' ').trim().slice(0, 60)
  const pr = panel.getBoundingClientRect()
  const clipped = []
  const ownClip = []
  for (const el of panel.querySelectorAll('*')) {
    if (!visible(el)) continue
    const r = el.getBoundingClientRect()
    const own = Array.from(el.childNodes).some((n) => n.nodeType === 3 && n.textContent && n.textContent.trim().length > 0)
    const ctl = el.matches('button, a[href], input, select, textarea, [role="button"]')
    if (own || ctl) {
      if (r.right > vw + 1 || r.left < -1) clipped.push(name(el) + ' [' + Math.round(r.left) + '..' + Math.round(r.right) + ']')
      const s = getComputedStyle(el)
      if (el.scrollWidth > el.clientWidth + 1 && el.clientWidth > 0 && (s.overflowX === 'hidden' || s.overflow === 'hidden' || s.whiteSpace === 'nowrap')) {
        ownClip.push(name(el) + ' ' + el.scrollWidth + '>' + el.clientWidth)
      }
    }
  }
  const small = []
  for (const el of panel.querySelectorAll('button, a[href], input, select, textarea, [role="button"]')) {
    if (!visible(el)) continue
    const r = el.getBoundingClientRect()
    if (r.height < 32 || r.width < 32) small.push(name(el) + ' ' + Math.round(r.width) + 'x' + Math.round(r.height))
  }
  const codes = Array.from(panel.querySelectorAll('[data-federation-cost] > div')).length
  const rows = Array.from(panel.querySelectorAll('[data-federation-upstreams] li')).length
  const statusText = panel.textContent || ''
  return {
    viewport: vw,
    panelLeft: Math.round(pr.left),
    panelRight: Math.round(pr.right),
    panelWidth: Math.round(pr.width),
    panelHeight: Math.round(pr.height),
    pageScrollWidth: document.documentElement.scrollWidth,
    panelScrollWidth: panel.scrollWidth,
    panelClientWidth: panel.clientWidth,
    clipped: clipped.slice(0, 20),
    ownClip: ownClip.slice(0, 20),
    smallControls: small.slice(0, 20),
    costCards: codes,
    upstreamRows: rows,
    hasDegradedText: statusText.includes('degraded'),
    hasProbePanel: Boolean(panel.querySelector('[data-federation-probe]')),
    theme: document.documentElement.dataset.theme || '',
    themeName: document.documentElement.dataset.themeName || '',
    lang: document.documentElement.lang || '',
  }
})`

interface AuditRecord {
  width: number
  pageScrollWidth: number
  panelWidth: number
  panelHeight: number
  clipped: string[]
  ownClip: string[]
  smallControls: string[]
  axe: string[]
  details: Record<string, unknown>
}

async function audit(page: Page, axeSource: string, scan: Record<string, unknown>, width: number): Promise<AuditRecord> {
  await page.evaluate(`${axeSource}\n;void 0`)
  const violations = (await page.evaluate(
    "window.axe.run(document.querySelector('[data-federation-panel]'), { rules: { 'region': { enabled: false } } }).then((r) => r.violations.map((v) => v.id + 'x' + v.nodes.length))",
  )) as string[]
  return {
    width,
    pageScrollWidth: Number(scan.pageScrollWidth ?? 0),
    panelWidth: Number(scan.panelWidth ?? 0),
    panelHeight: Number(scan.panelHeight ?? 0),
    clipped: (scan.clipped as string[]) ?? [],
    ownClip: (scan.ownClip as string[]) ?? [],
    smallControls: (scan.smallControls as string[]) ?? [],
    axe: violations,
    details: scan,
  }
}

async function main(): Promise<void> {
  mkdirSync(outDir, { recursive: true })
  const token = `r373-${Math.random().toString(36).slice(2, 10)}`
  const home = join(tmpdir(), `console-r373-${Date.now()}`)
  mkdirSync(home, { recursive: true })
  const port = await freePort()
  const base = `http://127.0.0.1:${port}`
  const axeSource = readFileSync(join(consoleRoot, 'node_modules/axe-core/axe.min.js'), 'utf8')
  let server: ChildProcess | null = null
  let browser: Browser | null = null
  const report: Record<string, AuditRecord> = {}
  const failures: string[] = []
  const captures: string[] = []
  let defaultTheme = ''
  let defaultThemeName = ''
  let defaultThemeDescription = ''
  let defaultThemeStorage = ''
  try {
    server = spawn(join(consoleRoot, 'node_modules/.bin/tsx'), ['server.ts'], {
      cwd: consoleRoot,
      env: { ...process.env, NODE_ENV: 'production', PORT: String(port), AGENT_ENV_HOME: home, AGENT_ENV_UI_TOKEN: token, AGENT_ENV_DEMO: '1' },
      stdio: ['ignore', 'pipe', 'pipe'],
    })
    await waitForServer(base, 60_000)
    browser = await chromium.launch({ executablePath: findChromium(), args: ['--no-sandbox'] })

    for (const theme of THEMES) {
      const context = await browser.newContext({
        viewport: { width: 1440, height: 900 },
        deviceScaleFactor: 1,
        reducedMotion: 'reduce',
        colorScheme: 'dark',
      })
      if (theme !== 'phosphor') {
        await context.addInitScript((value) => {
          try {
            localStorage.setItem('theme.name', value)
          } catch {
            // no storage
          }
        }, theme)
      }
      const page = await context.newPage()
      await page.route((url) => new URL(url).pathname === '/upstream', async (route) => {
        await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(FIXTURE) })
      })
      await openWithLogin(page, `${base}/?lang=en&view=mcp-fleet`, token)
      if (theme === 'phosphor') {
        defaultTheme = await page.evaluate(() => document.documentElement.dataset.theme || '')
        defaultThemeName = await page.evaluate(() => document.documentElement.dataset.themeName || '')
        defaultThemeDescription = readFileSync(join(consoleRoot, 'src/lib/locales/en.ts'), 'utf8').match(/'theme\.phosphor\.description':\s*'([^']+)'/)?.[1] ?? ''
        defaultThemeStorage = await page.evaluate(() => localStorage.getItem('theme.name') ?? '(none)')
      }

      for (const lang of LANGS) {
        await openWithLogin(page, `${base}/?lang=${lang}&view=mcp-fleet`, token)
        await page.locator('[data-federation-panel]').waitFor({ state: 'visible', timeout: 20_000 })
        await page.locator('[data-federation-cost]').waitFor({ state: 'visible', timeout: 20_000 })
        await page.waitForTimeout(450)

        for (const width of WIDTHS) {
          await page.setViewportSize({ width, height: width <= 375 ? 812 : 900 })
          await page.waitForTimeout(220)
          const scan = (await page.evaluate(`${AUDIT_SOURCE}('[data-federation-panel]')`)) as Record<string, unknown>
          const key = `federation-${lang}-${theme}-${width}`
          const file = join(outDir, `${key}.png`)
          await page.locator('[data-federation-panel]').screenshot({ path: file })
          captures.push(`${key}.png`)
          const row = await audit(page, axeSource, scan, width)
          report[key] = row
          const details = row.details
          process.stdout.write(
            `shot ${key}: ${row.panelWidth}x${row.panelHeight} theme=${String(details.theme)} lang=${String(details.lang)} rows=${String(details.upstreamRows)} cards=${String(details.costCards)} clipped=${row.clipped.length} ownClip=${row.ownClip.length} small=${row.smallControls.length} axe=${row.axe.length} scroll=${row.pageScrollWidth}/${width}\n`,
          )
          if (details.missing) failures.push(`${key}: panel missing`)
          if (details.theme !== theme) failures.push(`${key}: theme ${String(details.theme)} != ${theme}`)
          if (details.lang !== lang) failures.push(`${key}: lang ${String(details.lang)} != ${lang}`)
          if (Number(details.upstreamRows ?? 0) !== 10) failures.push(`${key}: upstream rows ${String(details.upstreamRows)} != 10`)
          if (Number(details.costCards ?? 0) !== 4) failures.push(`${key}: cost cards ${String(details.costCards)} != 4`)
          if (!details.hasDegradedText) failures.push(`${key}: no degraded state`)
          if (!details.hasProbePanel) failures.push(`${key}: no probe panel`)
          if (row.pageScrollWidth > width) failures.push(`${key}: page scroll ${row.pageScrollWidth} > ${width}`)
          if (Number(details.panelScrollWidth) > Number(details.panelClientWidth) + 1) failures.push(`${key}: panel scroll ${String(details.panelScrollWidth)} > ${String(details.panelClientWidth)}`)
          if (Number(details.panelRight) > width + 1 || Number(details.panelLeft) < -1) failures.push(`${key}: panel crosses viewport ${String(details.panelLeft)}..${String(details.panelRight)} of ${width}`)
          if (row.clipped.length) failures.push(`${key}: clipped ${row.clipped.join(' | ')}`)
          if (row.ownClip.length) failures.push(`${key}: ownClip ${row.ownClip.join(' | ')}`)
          if (row.smallControls.length) failures.push(`${key}: small controls ${row.smallControls.join(' | ')}`)
          if (row.axe.length) failures.push(`${key}: axe ${row.axe.join(',')}`)
        }
      }
      await context.close()
    }
  } finally {
    await browser?.close().catch(() => {})
    if (server && !server.killed) {
      server.kill('SIGTERM')
      await new Promise((d) => setTimeout(d, 800))
      if (!server.killed) server.kill('SIGKILL')
    }
  }
  if (defaultTheme !== 'phosphor') failures.push(`default theme ${defaultTheme || '(empty)'} != phosphor`)
  const themeSource = readFileSync(join(consoleRoot, 'src/lib/theme.ts'), 'utf8')
  if (!themeSource.includes("DEFAULT_THEME: ThemeId = 'phosphor'")) failures.push('DEFAULT_THEME is not phosphor')
  if (!defaultThemeDescription.toLowerCase().includes('retro terminal')) failures.push(`default theme description is ${defaultThemeDescription}`)
  if (captures.length !== 48) failures.push(`captures ${captures.length} != 48`)
  const auditData = {
    generatedAt: new Date().toISOString(),
    script: 'console/scripts/r373-federation-shots.mts',
    chromium: browser?.version() ?? '',
    fixture: 'R365 10 records x 15 entries; 2 ready (30 entries, 1,860 tokens); 8 degraded context_budget; cost 49/600, 261/4,000, 1,860/8,000, 2,170/10,000',
    defaultTheme,
    defaultThemeName,
    defaultThemeDescription,
    defaultThemeStorage,
    languages: [...LANGS],
    themes: [...THEMES],
    widths: [...WIDTHS],
    captureCount: captures.length,
    captures,
    failures,
    report,
  }
  writeFileSync(join(outDir, 'audit.json'), `${JSON.stringify(auditData, null, 2)}\n`)
  process.stdout.write(failures.length === 0
    ? `R373_SHOTS ok: ${captures.length} captures, default theme ${defaultTheme} (${defaultThemeName}), 0 failures\n`
    : `R373_SHOTS FAIL: ${captures.length} captures\n${failures.join('\n')}\n`)
  if (failures.length > 0) process.exitCode = 1
}
void main().catch((e) => {
  console.error(e)
  process.exit(1)
})
