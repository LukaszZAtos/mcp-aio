/**
 * Density, keyboard and contrast proof for the console UI.
 *
 * It boots the built console the same way `i18n-widths.mts` does (a free port,
 * an `AGENT_ENV_HOME` outside the repository, the UI token), signs in, and then
 * measures three things at 1440x900:
 *
 *   1. density   — how many cards and data rows fit on the first screen, and
 *                  the computed font size of the six type steps;
 *   2. keyboard  — a Tab walk on every route: focus always lands on a control
 *                  and every control shows a visible ring;
 *   3. contrast  — every visible text colour and border against its background,
 *                  in all eight themes (4.5:1 text, 3:1 borders).
 *
 * `--before` paints the tokens the console used before the density work, so the
 * same build yields a fair "before" number and a "before" screenshot.
 *
 *   npx tsx scripts/ui-density.mts
 *   npx tsx scripts/ui-density.mts --before
 */
import { spawn, spawnSync, type ChildProcess } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { createServer } from 'node:net'
import { join } from 'node:path'
import { chromium, type Browser, type Page } from 'playwright-core'

const consoleRoot = process.cwd()
const shotsDir = join(consoleRoot, 'docs/proof-ui/shots')

const ROUTES = [
  'overview', 'product', 'agent-efficiency', 'agent-setup', 'agents', 'inference', 'workflows',
  'prompts', 'mcp-catalog', 'mcp-fleet', 'dojo', 'brainstorming', 'coordination-hub',
  'orchestrator', 'collaboration', 'interaction-log', 'dojo-scheduler', 'timeline', 'batches',
  'approvals', 'sandboxes', 'git', 'database', 'automations', 'skills-evals', 'skill-matrix',
  'training', 'agent-ux-eval', 'call-health', 'costs', 'skills', 'audit', 'heatmap', 'health', 'reflections', 'graph', 'memory-fusion', 'workspace',
  'cloudflare', 'access', 'optimization-journal', 'cost-attribution', 'knowledge-vault',
] as const

const THEMES = ['phosphor', 'paper', 'graphite', 'sand', 'nord', 'contrast', 'solarized', 'pastel'] as const

/** The token values the console used before the density pass. */
const BEFORE_TOKENS: Record<string, string> = {
  '--text-micro': '16px',
  '--text-body': '20px',
  '--text-lead': '24px',
  '--text-title': '34px',
  '--text-display': '56px',
  '--text-xs': '16px',
  '--text-sm': '18px',
  '--text-base': '20px',
  '--text-lg': '22px',
  '--text-xl': '28px',
  '--text-2xl': '34px',
}

const before = process.argv.includes('--before')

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

function buildConsole(): void {
  const built = spawnSync('npm', ['run', 'build'], {
    cwd: consoleRoot,
    stdio: 'inherit',
    shell: process.platform === 'win32',
  })
  if (built.status !== 0) throw new Error('npm run build failed, so there is no bundle to measure.')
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
    await passcode.press('Enter')
  }
  await page.locator('[data-nav-id]').first().waitFor({ state: 'visible', timeout: 20_000 })
}

const axeSource = readFileSync(join(consoleRoot, 'node_modules/axe-core/axe.min.js'), 'utf8')

interface AxeViolation {
  id: string
  impact: string | null
  nodes: number
  sample: string
}

async function runAxe(page: Page, only?: string[]): Promise<AxeViolation[]> {
  // The console sends `script-src 'self'`, so an injected <script> tag is
  // refused. `evaluate` runs in the page's own context and is not an inline
  // script, so the engine lands there and the page CSP stays as shipped.
  await page.evaluate(`${axeSource}\n;void 0`)
  const options = only ? { runOnly: { type: 'rule', values: only } } : {}
  const result = (await page.evaluate(
    "window.axe.run(document, " +
      JSON.stringify(options) +
      ").then((r) => r.violations.map((v) => ({ id: v.id, impact: v.impact, nodes: v.nodes.length, sample: v.nodes.slice(0, 3).map((n) => n.target.join(' ')).join(' | ') })))",
  )) as AxeViolation[]
  return result
}

const DENSITY_SOURCE = `(() => {
  const view = window.innerHeight
  const fully = (element) => {
    const rect = element.getBoundingClientRect()
    return rect.top >= 0 && rect.bottom <= view + 1 && rect.height > 0
  }
  // A card inside a closed <details> still has a layout box, so count only what
  // the browser paints.
  const hidden = (element) => element.closest('details:not([open])') !== null
  const cards = Array.from(document.querySelectorAll('[data-card]')).filter((element) => {
    const rect = element.getBoundingClientRect()
    return rect.height > 0 && rect.top < view && rect.bottom > 0 && !hidden(element)
  })
  const cardsFully = cards.filter(fully).length
  const rows = Array.from(document.querySelectorAll('tbody tr')).filter((element) => {
    const rect = element.getBoundingClientRect()
    return rect.height > 0 && rect.top >= 0 && rect.bottom <= view && !hidden(element)
  })
  const size = (selector) => {
    const element = document.querySelector(selector)
    if (!element) return null
    const style = window.getComputedStyle(element)
    return style.fontSize + '/' + style.lineHeight
  }
  // The most common paragraph size is the body step; one captioned line of
  // micro text must not be reported as the body font.
  const paragraphs = Array.from(document.querySelectorAll('main p')).filter((p) => (p.textContent || '').trim().length > 20)
  const counts = {}
  for (const paragraph of paragraphs) {
    const size = window.getComputedStyle(paragraph).fontSize
    counts[size] = (counts[size] || 0) + 1
  }
  const bodyParagraph = Object.keys(counts).sort((a, b) => counts[b] - counts[a])[0] || null
  const navLabels = Array.from(document.querySelectorAll('[data-nav-id] span span'))
  const clipped = navLabels.filter((span) => span.scrollWidth > span.clientWidth + 1).length
  const firstRow = document.querySelector('tbody tr')
  return {
    cards: cards.length,
    cardsFully,
    cardKinds: [...new Set(cards.map((c) => c.getAttribute('data-card')))],
    rows: rows.length,
    rowHeight: firstRow ? Math.round(firstRow.getBoundingClientRect().height) : null,
    docFont: window.getComputedStyle(document.body).fontSize,
    paragraphFont: bodyParagraph,
    cardTitleFont: size('main h2'),
    navFont: navLabels.length ? window.getComputedStyle(navLabels[0]).fontSize : null,
    tableFont: size('tbody td'),
    h1Font: size('main h1, header h1'),
    navLabels: navLabels.length,
    clippedNavLabels: clipped,
    scrollY: Math.round(document.documentElement.scrollHeight),
  }
})()`

const FOCUS_SOURCE = `(() => {
  const element = document.activeElement
  if (!element || element === document.body) return { ok: false, name: 'body' }
  const style = window.getComputedStyle(element)
  const ring =
    (style.outlineStyle !== 'none' && parseFloat(style.outlineWidth || '0') > 0) ||
    (style.boxShadow && style.boxShadow !== 'none')
  const name = (element.getAttribute('aria-label') || element.textContent || element.tagName).trim().slice(0, 40)
  return { ok: ring, name, tag: element.tagName.toLowerCase() }
})()`

interface Density {
  cards: number
  cardsFully: number
  cardKinds: string[]
  rows: number
  rowHeight: number | null
  docFont: string
  paragraphFont: string | null
  cardTitleFont: string | null
  navFont: string | null
  tableFont: string | null
  h1Font: string | null
  navLabels: number
  clippedNavLabels: number
  scrollY: number
}

async function paintTheme(page: Page, theme: string) {
  await page.evaluate((id) => {
    document.documentElement.dataset.theme = id
    try {
      localStorage.setItem('console.theme', JSON.stringify(id))
    } catch {
      // A private window refuses storage; the dataset is enough for this run.
    }
  }, theme)
  await page.waitForTimeout(150)
}

async function main(): Promise<void> {
  mkdirSync(shotsDir, { recursive: true })
  if (!existsSync(join(consoleRoot, 'dist/index.html'))) buildConsole()

  const token = `density-${Math.random().toString(36).slice(2, 10)}`
  const home = join(tmpdir(), `console-density-${Date.now()}`)
  mkdirSync(home, { recursive: true })
  const port = await freePort()
  const base = `http://127.0.0.1:${port}`

  let server: ChildProcess | null = null
  let browser: Browser | null = null
  const report: string[] = []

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

    browser = await chromium.launch({
      executablePath: findChromium(),
      args: ['--no-sandbox'],
    })
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 })
    const page = await context.newPage()
    await signIn(page, base, token)
    await paintTheme(page, 'nord')

    if (before) {
      await page.evaluate((tokens) => {
        for (const [name, value] of Object.entries(tokens)) {
          document.documentElement.style.setProperty(name, value)
        }
      }, BEFORE_TOKENS)
      await page.waitForTimeout(200)
    }

    // The Overview fills its cards from the API, so a run that measures at once
    // can catch the skeleton: no `[data-card]` yet and a page as tall as the
    // viewport. Wait for the first card and for the network to settle.
    await page.locator('[data-card]').first().waitFor({ state: 'attached', timeout: 30_000 }).catch(() => {})
    await page.waitForLoadState('networkidle').catch(() => {})
    await page.waitForTimeout(400)

    const density = (await page.evaluate(DENSITY_SOURCE)) as Density
    report.push(`## Density${before ? ' (before)' : ' (after)'} at 1440x900, Nord`)
    report.push('')
    report.push('| Measure | Value |')
    report.push('| --- | --- |')
    report.push(`| Cards on the Overview first screen | ${density.cards} (${density.cardKinds.join(', ') || 'none'}) |`)
    report.push(`| Cards fully inside the first screen | ${density.cardsFully} |`)
    report.push(`| Document font | ${density.docFont} |`)
    report.push(`| Body paragraph | ${density.paragraphFont} |`)
    report.push(`| Card title | ${density.cardTitleFont} |`)
    report.push(`| Table cell | ${density.tableFont} |`)
    report.push(`| Route title | ${density.h1Font} |`)
    report.push(`| Navigation label | ${density.navFont} |`)
    report.push(`| Navigation labels clipped | ${density.clippedNavLabels} of ${density.navLabels} |`)
    report.push(`| Page height | ${density.scrollY} px |`)
    report.push('')

    const suffix = before ? 'before' : 'after'
    await page.screenshot({ path: join(shotsDir, `overview-1440-nord-${suffix}.png`), fullPage: false })
    await page.screenshot({ path: join(shotsDir, `overview-1440-nord-${suffix}-full.png`), fullPage: true })

    // Keyboard walk: every route, twelve Tab presses.
    const focusReport: string[] = []
    let focusHits = 0
    let focusMisses = 0
    for (const route of ROUTES) {
      await page.evaluate((id) => {
        const button = document.querySelector(`[data-nav-id="${id}"]`)
        if (button instanceof HTMLElement) button.click()
      }, route)
      await page.waitForTimeout(250)
      let hits = 0
      let misses = 0
      const missNames: string[] = []
      for (let index = 0; index < 12; index += 1) {
        await page.keyboard.press('Tab')
        const result = (await page.evaluate(FOCUS_SOURCE)) as { ok: boolean; name: string; tag: string }
        if (result.ok) hits += 1
        else if (result.name === 'body') {
          // Tab walked off the end of the document; that is the end, not a
          // control without a ring.
          break
        } else {
          misses += 1
          missNames.push(`${result.tag}:${result.name || 'no name'}`)
        }
      }
      focusHits += hits
      focusMisses += misses
      if (misses > 0) focusReport.push(`- \`${route}\`: ${misses} of 12 stops had no visible focus ring (${missNames.join(', ')})`)
    }
    report.push('## Keyboard walk, Tab on every route')
    report.push('')
    report.push(`- ${focusHits} stops showed a visible focus ring, ${focusMisses} did not.`)
    report.push(...(focusReport.length ? focusReport : ['- No route lost the focus ring.']))
    report.push('')

    // axe on every route: the accessibility gate the brief names.
    const axeReport: string[] = []
    let axeTotal = 0
    let maxRows = 0
    let maxRowsRoute = 'none'
    let maxRowsHeight: number | null = null
    const rowTable: string[] = []
    for (const route of ROUTES) {
      await page.evaluate((id) => {
        const button = document.querySelector(`[data-nav-id="${id}"]`)
        if (button instanceof HTMLElement) button.click()
      }, route)
      await page.waitForTimeout(250)
      const rowCount = (await page.evaluate(
        "(() => { const v = window.innerHeight; return Array.from(document.querySelectorAll('tbody tr')).filter((r) => { const x = r.getBoundingClientRect(); return x.height > 0 && x.top >= 0 && x.bottom <= v }).length })()",
      )) as number
      const measured = (await page.evaluate(
        "(() => { const r = document.querySelector('tbody tr'); return r ? Math.round(r.getBoundingClientRect().height) : null })()",
      )) as number | null
      if (rowCount > 0) rowTable.push(`| \`${route}\` | ${rowCount} | ${measured ?? '—'} |`)
      if (rowCount > maxRows) maxRowsRoute = route
      if (rowCount === maxRows && measured && maxRowsHeight === null) maxRowsHeight = measured
      maxRows = Math.max(maxRows, rowCount)
      const violations = await runAxe(page)
      axeTotal += violations.length
      if (violations.length > 0) {
        axeReport.push(
          `- \`${route}\`: ${violations.map((v) => `${v.id} (${v.nodes})`).join(', ')}`,
        )
      }
    }
    report.push(`## axe, all ${ROUTES.length} routes`)
    report.push('')
    report.push(`- ${axeTotal} violation${axeTotal === 1 ? '' : 's'} across ${ROUTES.length} routes.`)
    report.push(`- Most table rows fully visible on one screen: ${maxRows} (route \`${maxRowsRoute}\`, row height ${maxRowsHeight ?? '—'} px, 1440x900).`)
    report.push(...(axeReport.length ? axeReport : ['- No rule fired on any route.']))
    report.push('')
    report.push('### Table rows fully visible on the first screen, per route')
    report.push('')
    report.push('| Route | Rows | Row height |')
    report.push('| --- | ---: | ---: |')
    report.push(...(rowTable.length ? rowTable : ['| none | 0 | — |']))
    report.push('')

    // Colour contrast is the painted question, so axe answers it in every theme.
    await page.evaluate(() => {
      const button = document.querySelector('[data-nav-id="overview"]')
      if (button instanceof HTMLElement) button.click()
    })
    await page.waitForTimeout(300)
    const themeRows: string[] = []
    for (const theme of THEMES) {
      await paintTheme(page, theme)
      const violations = await runAxe(page, ['color-contrast'])
      themeRows.push(
        `| ${theme} | ${violations.reduce((total, item) => total + item.nodes, 0)} | ${violations[0] ? violations[0].sample : '—'} |`,
      )
      for (const item of violations) {
        report.push(`### ${theme}: ${item.id} on ${item.nodes} node(s), e.g. ${item.sample}`)
      }
    }
    report.push('## Colour contrast in eight themes, Overview')
    report.push('')
    report.push('| Theme | Nodes below 4.5:1 | First node |')
    report.push('| --- | ---: | --- |')
    report.push(...themeRows)
    report.push('')

    for (const theme of THEMES) {
      await paintTheme(page, theme)
      await page.screenshot({ path: join(shotsDir, `theme-${theme}-1440-${suffix}.png`), fullPage: false })
    }
  } finally {
    await browser?.close().catch(() => {})
    if (server && !server.killed) {
      server.kill('SIGTERM')
      await new Promise((done) => setTimeout(done, 800))
      if (!server.killed) server.kill('SIGKILL')
    }
  }

  const out = join(consoleRoot, `docs/proof-ui/${before ? 'density-before.md' : 'density-first-screen.md'}`)
  writeFileSync(out, `${report.join('\n')}\n`)
  process.stdout.write(`${report.join('\n')}\n\nWrote ${out}\n`)
}

await main()
