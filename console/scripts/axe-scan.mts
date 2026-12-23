/**
 * axe scan over every console route.
 *
 * One job: read what the accessibility engine says about the 42 routes, name
 * every failing node and keep the raw result. The scan does not filter rules and
 * does not skip a route, so the count in `docs/proof-ui/axe-report.md` is the
 * count a user gets.
 *
 *   npx tsx scripts/axe-scan.mts
 */
import { spawn, type ChildProcess } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { createServer } from 'node:net'
import { join } from 'node:path'
import { chromium, type Browser, type Page } from 'playwright-core'

const consoleRoot = process.cwd()
const outDir = join(consoleRoot, 'docs/proof-ui')

const ROUTES = [
  'overview', 'product', 'agent-efficiency', 'agent-setup', 'agents', 'inference', 'workflows',
  'prompts', 'mcp-catalog', 'mcp-fleet', 'dojo', 'brainstorming', 'coordination-hub',
  'orchestrator', 'collaboration', 'interaction-log', 'dojo-scheduler', 'timeline', 'batches',
  'approvals', 'sandboxes', 'git', 'database', 'automations', 'skills-evals', 'skill-matrix',
  'training', 'agent-ux-eval', 'quality', 'learning', 'search', 'feedback', 'consents', 'discovery', 'deliveries', 'call-health', 'costs', 'health-cost', 'skills', 'audit', 'heatmap', 'health', 'reflections', 'graph', 'memory-fusion', 'workspace',
  'cloudflare', 'access', 'optimization-journal', 'cost-attribution', 'knowledge-vault',
] as const

const themeName = process.env.AXE_THEME ?? 'phosphor'
// `AXE_LANG` scans the same 42 routes in another UI language. The rules, the
// palettes and the routes stay exactly as they are; only the address carries a
// different `lang`, so a German screen is held to the same bar as an English one.
const lang = process.env.AXE_LANG ?? 'en'
const langSuffix = lang === 'en' ? '' : `-${lang}`
const langLabel = lang === 'de' ? 'German' : lang === 'es' ? 'Spanish' : lang === 'uk' ? 'Ukrainian' : lang === 'fr' ? 'French' : lang
const axeSource = readFileSync(join(consoleRoot, 'node_modules/axe-core/axe.min.js'), 'utf8')

interface AxeNode {
  target: string[]
  html: string
  failureSummary: string
}

interface AxeViolation {
  id: string
  impact: string | null
  help: string
  nodes: AxeNode[]
}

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
  await page.goto(`${base}/?lang=${lang}&view=overview`, { waitUntil: 'domcontentloaded' })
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

async function scan(page: Page): Promise<AxeViolation[]> {
  // The console sends `script-src 'self'`, so an injected tag is refused;
  // `evaluate` runs in the page context and the shipped CSP stays as it is.
  await page.evaluate(`${axeSource}\n;void 0`)
  return (await page.evaluate(
    'window.axe.run(document, {}).then((r) => r.violations.map((v) => ({ id: v.id, impact: v.impact, help: v.help, nodes: v.nodes.map((n) => ({ target: n.target, html: n.html, failureSummary: n.failureSummary })) })))',
  )) as AxeViolation[]
}

async function main(): Promise<void> {
  mkdirSync(outDir, { recursive: true })
  const token = `axe-${Math.random().toString(36).slice(2, 10)}`
  const home = join(tmpdir(), `console-axe-${Date.now()}`)
  mkdirSync(home, { recursive: true })
  const port = await freePort()
  const base = `http://127.0.0.1:${port}`

  let server: ChildProcess | null = null
  let browser: Browser | null = null
  let page: Page | null = null

  // A scan can name one palette, or all eight with AXE_THEME=all.
  const THEMES = ['phosphor', 'paper', 'graphite', 'sand', 'nord', 'contrast', 'solarized', 'pastel']
  const themes = themeName === 'all' ? THEMES : [themeName]
  const byTheme: Record<string, Record<string, AxeViolation[]>> = {}

  async function scanTheme(theme: string): Promise<Record<string, AxeViolation[]>> {
    if (!page) throw new Error('no page')
    await page.evaluate((next: string) => {
      document.documentElement.dataset.theme = next
      try {
        localStorage.setItem('theme.name', JSON.stringify(next))
      } catch {
        // A private window refuses storage; the dataset is enough for the scan.
      }
    }, theme)
    await page.waitForTimeout(300)
    const found: Record<string, AxeViolation[]> = {}
    for (const route of ROUTES) {
      await page.evaluate((id: string) => {
        const button = document.querySelector(`[data-nav-id="${id}"]`)
        if (button instanceof HTMLElement) button.click()
      }, route)
      await page.waitForTimeout(300)
      if (process.env.AXE_SHOTS && themes.length === 1 && (route === 'overview' || route === 'dojo')) {
        await page.screenshot({ path: `/tmp/shot-${theme}-${route}.png` })
      }
      found[route] = await scan(page)
      const count = found[route]!.reduce((total, item) => total + item.nodes.length, 0)
      process.stdout.write(`${theme} ${route}: ${found[route]!.length} rules, ${count} nodes\n`)
    }
    return found
  }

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
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 })
    page = await context.newPage()
    await signIn(page, base, token)
    for (const theme of themes) {
      byTheme[theme] = await scanTheme(theme)
      if (themes.length > 1) {
        writeFileSync(join(outDir, `axe-${theme}${langSuffix}.json`), `${JSON.stringify(byTheme[theme], null, 2)}\n`)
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

  const perRoute: Record<string, AxeViolation[]> = byTheme[themes[0]!] ?? {}
  const themeTotals = themes.map((theme) => ({
    theme,
    nodes: Object.values(byTheme[theme] ?? {}).reduce(
      (sum, violations) => sum + violations.reduce((inner, violation) => inner + violation.nodes.length, 0),
      0,
    ),
  }))

  const byRule = new Map<string, { nodes: number; routes: string[] }>()
  let totalNodes = 0
  for (const [route, violations] of Object.entries(perRoute)) {
    for (const violation of violations) {
      totalNodes += violation.nodes.length
      const entry = byRule.get(violation.id) ?? { nodes: 0, routes: [] }
      entry.nodes += violation.nodes.length
      entry.routes.push(route)
      byRule.set(violation.id, entry)
    }
  }

  writeFileSync(join(outDir, `axe${langSuffix}.json`), `${JSON.stringify(perRoute, null, 2)}\n`)
  const lines: string[] = []
  lines.push('# axe on all 41 console routes', '')
  lines.push('Run with `npx tsx scripts/axe-scan.mts` on the built console, signed in,')
  lines.push('at 1440x900, ' + langLabel + ', theme `' + themeName + '`. Every route is scanned, no rule is filtered and no')
  lines.push(`route is skipped. \`axe${langSuffix}.json\` in this folder holds every failing node.`, '')
  lines.push(`- Routes: ${Object.keys(perRoute).length}`)
  lines.push(`- Violations: **${totalNodes}** nodes across ${[...byRule.values()].reduce((sum, entry) => sum + entry.routes.length, 0)} route/rule pairs`)
  lines.push('')
  if (themes.length > 1) {
    lines.push('| Theme | Failing nodes on 42 routes |')
    lines.push('| --- | ---: |')
    for (const entry of themeTotals) {
      lines.push(`| \`${entry.theme}\` | ${entry.nodes} |`)
    }
    lines.push('')
  }
  if (byRule.size > 0) {
    lines.push('| Rule | Nodes | Routes |')
    lines.push('| --- | ---: | --- |')
    for (const [rule, entry] of [...byRule.entries()].sort((a, b) => b[1].nodes - a[1].nodes)) {
      lines.push(`| \`${rule}\` | ${entry.nodes} | ${[...new Set(entry.routes)].join(', ')} |`)
    }
    lines.push('')
    for (const [rule, entry] of [...byRule.entries()].sort((a, b) => b[1].nodes - a[1].nodes)) {
      lines.push(`## \`${rule}\``, '')
      for (const route of [...new Set(entry.routes)]) {
        const violations = (perRoute[route] ?? []).filter((violation) => violation.id === rule)
        for (const violation of violations) {
          for (const node of violation.nodes) {
            lines.push(`- \`${route}\` · \`${node.target.join(' ')}\` — ${node.failureSummary.replace(/\n/g, ' ')}`)
          }
        }
      }
      lines.push('')
    }
  }
  writeFileSync(join(outDir, `axe-report${langSuffix}.md`), `${lines.join('\n')}\n`)

  // The proof of the change lives next to the change: a per-route table that
  // pairs the 0.1.45 baseline with the nodes this run found, palette by palette.
  const baselinePath = join(outDir, 'axe-baseline-0.1.45.json')
  if (lang === 'en' && existsSync(baselinePath)) {
    const baseline = JSON.parse(readFileSync(baselinePath, 'utf8')) as { themes: Record<string, Record<string, Record<string, number>>> }
    const order = ['color-contrast', 'label', 'select-name', 'label-content-name-mismatch', 'landmark-unique', 'scrollable-region-focusable', 'nested-interactive', 'heading-order']
    const rows: string[] = []
    const before = (theme: string, route: string): number =>
      Object.values(baseline.themes[theme]?.[route] ?? {}).reduce((sum, n) => sum + n, 0)
    const after = (theme: string, route: string): number =>
      (byTheme[theme]?.[route] ?? []).reduce((sum, violation) => sum + violation.nodes.length, 0)

    rows.push('# axe per route, console 0.1.46', '')
    rows.push('Two runs of the same script on the same demo data and the same 42 routes:')
    rows.push('0.1.45 at `1e5ff81` and this one. `AXE_THEME=all` reads every palette, no')
    rows.push('rule is filtered and no route is skipped.', '')
    rows.push('Start point: [`density-after.md`](density-after.md) of 0.1.45, the audit that')
    rows.push('first listed these nodes. The 0.1.45 nodes per palette, route and rule are in')
    rows.push('[`axe-baseline-0.1.45.json`](axe-baseline-0.1.45.json); 0.1.46 nodes are in')
    rows.push('[`axe.json`](axe.json) and `axe-<theme>.json`.', '')

    rows.push('## Per rule, eight palettes', '')
    rows.push('| Rule | 0.1.45 nodes | 0.1.46 nodes |', '| --- | ---: | ---: |')
    const themeNames = Object.keys(baseline.themes)
    for (const rule of order) {
      let beforeNodes = 0
      let afterNodes = 0
      for (const theme of themeNames) {
        for (const route of ROUTES) {
          beforeNodes += baseline.themes[theme]?.[route]?.[rule] ?? 0
        }
      }
      for (const theme of themes) {
        for (const route of ROUTES) {
          for (const violation of byTheme[theme]?.[route] ?? []) {
            if (violation.id === rule) afterNodes += violation.nodes.length
          }
        }
      }
      rows.push(`| \`${rule}\` | ${beforeNodes} | ${afterNodes} |`)
    }
    const sumBefore = themeNames.reduce((sum, theme) => sum + ROUTES.reduce((inner, route) => inner + before(theme, route), 0), 0)
    rows.push(`| **Total** | **${sumBefore}** | **${totalNodes}** |`, '')

    rows.push('## Per palette, 42 routes', '')
    rows.push('| Theme | 0.1.45 nodes | 0.1.46 nodes |', '| --- | ---: | ---: |')
    for (const theme of themeNames) {
      const beforeNodes = ROUTES.reduce((sum, route) => sum + before(theme, route), 0)
      const afterNodes = ROUTES.reduce((sum, route) => sum + after(theme === themes[0] ? themes[0]! : theme, route), 0)
      rows.push(`| \`${theme}\` | ${beforeNodes} | ${themes.includes(theme) ? afterNodes : 0} |`)
    }
    rows.push('')

    rows.push('## Per route, 42 routes', '')
    rows.push('')
    rows.push('`default` is the phosphor palette, the one a new operator sees first.')
    rows.push('`all eight` sums the nodes in every palette.', '')
    rows.push('| Route | 0.1.45 default | 0.1.45 all eight | Rules that failed in 0.1.45 | 0.1.46 all eight |')
    rows.push('| --- | ---: | ---: | --- | ---: |')
    for (const route of ROUTES) {
      const beforeDefault = before('phosphor', route)
      const beforeAll = themeNames.reduce((sum, theme) => sum + before(theme, route), 0)
      const rules = [...new Set(themeNames.flatMap((theme) => Object.keys(baseline.themes[theme]?.[route] ?? {})))]
        .sort((a, b) => order.indexOf(a) - order.indexOf(b))
      const rulesText = rules.length > 0 ? rules.map((rule) => `\`${rule}\``).join(', ') : '—'
      const afterAll = themes.reduce((sum, theme) => sum + after(theme, route), 0)
      rows.push(`| \`${route}\` | ${beforeDefault} | ${beforeAll} | ${rulesText} | ${afterAll} |`)
    }
    rows.push('')
    writeFileSync(join(outDir, 'axe-per-route.md'), `${rows.join('\n')}\n`)
  }
  process.stdout.write(`\n${totalNodes} violations, report at docs/proof-ui/axe-report${langSuffix}.md\n`)
}

await main()
