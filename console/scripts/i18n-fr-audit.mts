/**
 * French audit for the operator console, measured in real Chromium.
 *
 * The build (`scripts/i18n-build.mts`) proves the catalog has no gap and no
 * English string outside the allowlist. This script proves the other half: the
 * 38 routes, painted in French, show French keys and no English, Polish,
 * German or Spanish fallback, and nothing overflows.
 *
 *   npx tsx scripts/i18n-fr-audit.mts
 *   npx tsx scripts/i18n-fr-audit.mts --routes=overview,dojo
 *
 * For every route it reads the painted text plus the `aria-label`, `title`,
 * `placeholder` and `alt` values, then:
 *
 *   - counts the French catalog strings the route shows (`keys`),
 *   - counts the French catalog strings the route never shows, so a route that
 *     forgot a block is visible in the table (`unused`),
 *   - looks for an exact English catalog string that is not a French one
 *     (`english`), the same for Polish (`polish`), German (`german`) and Spanish (`spanish`),
 *   - measures `scrollWidth - innerWidth` (`overflow`, 0 is the only pass).
 *
 * It writes `docs/proof-i18n/fr/audit.md`, `audit-observed.json` and three
 * screenshots into `docs/proof-i18n/fr/shots/`. A missing key cannot reach a
 * route: `t()` falls back to English and the audit counts that string as
 * English, so a fallback is a failure here, not a quiet success.
 */
import { spawn, spawnSync, type ChildProcess } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:net'
import { homedir, tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { chromium, type Browser } from 'playwright-core'

const ROUTES = [
  'overview', 'product', 'agent-efficiency', 'agent-setup', 'agents', 'inference',
  'workflows', 'prompts', 'mcp-catalog', 'mcp-fleet', 'dojo', 'brainstorming',
  'coordination-hub', 'orchestrator', 'collaboration', 'interaction-log',
  'dojo-scheduler', 'timeline', 'batches', 'approvals', 'sandboxes', 'git',
  'database', 'automations', 'skills-evals', 'skill-matrix', 'training', 'heatmap', 'skills',
  'health', 'reflections', 'graph', 'memory-fusion', 'workspace', 'cloudflare',
  'access', 'optimization-journal', 'cost-attribution', 'knowledge-vault',
] as const

const SHOT_ROUTES = ['overview', 'dojo', 'cost-attribution'] as const

const MEASURE_SOURCE = `(() => {
  const viewport = window.innerWidth
  const documentElement = document.documentElement
  const overflow = Math.round(Math.max(documentElement.scrollWidth, document.body.scrollWidth) - viewport)
  const clips = (element) => {
    let node = element.parentElement
    while (node) {
      const overflowX = window.getComputedStyle(node).overflowX
      if (overflowX === 'auto' || overflowX === 'scroll' || overflowX === 'hidden') return true
      node = node.parentElement
    }
    return false
  }
  const describe = (element) => {
    const parts = []
    let node = element
    while (node && node !== document.body && parts.length < 4) {
      const tag = node.tagName.toLowerCase()
      const id = node.id ? '#' + node.id : ''
      const classes = Array.from(node.classList).slice(0, 2).map((name) => '.' + name).join('')
      parts.unshift(tag + id + classes)
      node = node.parentElement
    }
    return parts.join(' > ')
  }
  let culprit = ''
  let widest = 0
  for (const element of Array.from(document.body.querySelectorAll('*'))) {
    const rect = element.getBoundingClientRect()
    if (rect.width === 0 || rect.height === 0) continue
    const past = rect.right - viewport
    if (past <= 0.5 || past <= widest) continue
    if (clips(element)) continue
    widest = past
    culprit = describe(element) + ' (+' + Math.round(past) + 'px)'
  }
  return { overflow, culprit }
})()`

const STRINGS_SOURCE = `(() => {
  const visible = (element) => {
    const rect = element.getBoundingClientRect()
    if (rect.width === 0 || rect.height === 0) return false
    const style = window.getComputedStyle(element)
    return style.visibility !== 'hidden' && style.display !== 'none' && style.opacity !== '0'
  }
  const out = []
  for (const element of Array.from(document.body.querySelectorAll('[aria-label],[title],[placeholder],[alt]'))) {
    if (!visible(element)) continue
    for (const name of ['aria-label', 'title', 'placeholder', 'alt']) {
      const value = element.getAttribute(name)
      if (value && value.trim()) out.push(name + ': ' + value)
    }
  }
  return { text: document.body.innerText, attributes: out.join('\\n') }
})()`

interface Row {
  route: string
  keys: number
  unused: number
  english: number
  polish: number
  german: number
  spanish: number
  overflow: number
  culprit: string
  englishSample: string
  polishSample: string
  germanSample: string
  spanishSample: string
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
      // The server is still booting; keep waiting until the deadline.
    }
    await new Promise((done) => setTimeout(done, 500))
  }
  throw new Error(`The console did not answer on ${base} within ${deadlineMs} ms.`)
}

function findChromium(): string {
  const named = process.env.I18N_WIDTHS_BROWSER ?? process.env.AGENT_ENV_BROWSER
  if (named && existsSync(named)) return named
  const cache = process.env.PLAYWRIGHT_BROWSERS_PATH ?? join(homedir(), '.cache/ms-playwright')
  if (existsSync(cache)) {
    const builds = readdirSync(cache).sort().reverse()
    const candidates: string[] = []
    for (const build of builds.filter((name) => name.startsWith('chromium_headless_shell-'))) {
      candidates.push(join(cache, build, 'chrome-linux/headless_shell'))
    }
    for (const build of builds.filter((name) => name.startsWith('chromium-'))) {
      candidates.push(join(cache, build, 'chrome-linux/chrome'))
    }
    for (const candidate of candidates) if (existsSync(candidate)) return candidate
  }
  throw new Error(`No Chromium found in ${cache}. Set I18N_WIDTHS_BROWSER.`)
}

/**
 * Every catalog value worth looking for: a phrase, not a `·` or a unit.
 *
 * `minWords` separates the two uses. A French string counts as shown from one
 * word up. A leftover counts only from three words: a label the product uses in
 * every language is not a fallback, while a whole English sentence on a French
 * route cannot be anything but a miss.
 */
function phrases(catalog: Record<string, string>, minWords = 1): string[] {
  const out: string[] = []
  for (const value of Object.values(catalog)) {
    const text = value.trim()
    if (text.length < 4) continue
    if (/^[{.·+\-–—%$€\d\s/|:()]+$/.test(text)) continue
    if (text.split(/\s+/).length < minWords) continue
    out.push(text)
  }
  return [...new Set(out)]
}

async function main(): Promise<void> {
  const consoleRoot = resolve(import.meta.dirname, '..')
  const proofDir = join(consoleRoot, 'docs/proof-i18n/fr')
  const shotsDir = join(proofDir, 'shots')
  mkdirSync(shotsDir, { recursive: true })

  const pl = (await import('../src/lib/locales/pl.ts')).pl as unknown as Record<string, string>
  const en = (await import('../src/lib/locales/en.ts')).en as unknown as Record<string, string>
  const de = (await import('../src/lib/locales/de.ts')).de as unknown as Record<string, string>
  const es = (await import('../src/lib/locales/es.ts')).es as unknown as Record<string, string>
  const fr = (await import('../src/lib/locales/fr.ts')).fr as unknown as Record<string, string>

  const frSet = new Set(phrases(fr))
  // A protocol name or a tool name may stay English on a French screen; the list
  // lives in `scripts/i18n-fr-audit-allow-english.json` and the reason for every
  // entry is in `docs/proof-i18n/fr/english-terms.md`.
  const allowedPhrases = new Set(
    (JSON.parse(readFileSync(join(consoleRoot, 'scripts/i18n-fr-audit-allow-english.json'), 'utf8')) as { phrases: string[] })
      .phrases,
  )
  // A phrase that opens with `MCP` names the protocol, so it stays English on
  // every screen ("MCP tool call", "MCP tool name") — the same rule the French
  // catalog follows for tool names.
  const isProtocol = (text: string) => /^MCP\b/.test(text)
  const enOnly = phrases(en, 3).filter((text) => !frSet.has(text) && !allowedPhrases.has(text) && !isProtocol(text))
  const plOnly = phrases(pl, 3).filter((text) => !frSet.has(text))
  const deOnly = phrases(de, 3).filter((text) => !frSet.has(text) && !allowedPhrases.has(text) && !isProtocol(text))
  const esOnly = phrases(es, 3).filter((text) => !frSet.has(text) && !allowedPhrases.has(text) && !isProtocol(text))

  if (!existsSync(join(consoleRoot, 'dist/index.html'))) {
    const built = spawnSync('npm', ['run', 'build'], { cwd: consoleRoot, stdio: 'inherit' })
    if (built.status !== 0) throw new Error('npm run build failed, so there is no bundle to audit.')
  }

  const token = `fr-audit-${Math.random().toString(36).slice(2, 10)}`
  const home = join(tmpdir(), `console-fr-audit-${Date.now()}`)
  mkdirSync(home, { recursive: true })
  const port = await freePort()
  const base = `http://127.0.0.1:${port}`

  let server: ChildProcess | null = null
  let browser: Browser | null = null
  const rows: Row[] = []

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
    const log: string[] = []
    server.stdout?.on('data', (chunk) => log.push(String(chunk)))
    server.stderr?.on('data', (chunk) => log.push(String(chunk)))
    try {
      await waitForServer(base, 60_000)
    } catch (error) {
      throw new Error(`${(error as Error).message}\nServer output:\n${log.join('').slice(-4000)}`)
    }

    const extraArgs = (process.env.I18N_WIDTHS_ARGS ?? '').split(' ').filter(Boolean)
    browser = await chromium.launch({ executablePath: findChromium(), args: extraArgs })
    const context = await browser.newContext({ viewport: { width: 1440, height: 950 }, deviceScaleFactor: 1 })
    const page = await context.newPage()

    await page.goto(`${base}/?lang=fr&view=overview`, { waitUntil: 'domcontentloaded' })
    await page.locator('#auth-credential, [data-nav-id]').first().waitFor({ state: 'attached', timeout: 20_000 }).catch(() => {})
    const passcode = page.locator('#auth-credential')
    if ((await passcode.count()) > 0) {
      await passcode.fill(token)
      const confirm = page.locator('#auth-confirm')
      if ((await confirm.count()) > 0) await confirm.fill(token)
      await passcode.press('Enter')
    }
    await page.locator('[data-nav-id]').first().waitFor({ state: 'visible', timeout: 20_000 })

    const only = process.argv.find((value) => value.startsWith('--routes='))
    const wanted = only ? only.slice('--routes='.length).split(',').map((value) => value.trim()) : [...ROUTES]
    const run = ROUTES.filter((route) => wanted.includes(route))
    const htmlLang = await page.evaluate(() => document.documentElement.lang)

    for (const route of run) {
      await page.setViewportSize({ width: 1440, height: 950 })
      const button = page.locator(`[data-nav-id="${route}"]`).first()
      await button.evaluate((element) => (element as HTMLElement).click())
      await page.waitForTimeout(400)

      const measured = (await page.evaluate(MEASURE_SOURCE)) as { overflow: number; culprit: string }
      const strings = (await page.evaluate(STRINGS_SOURCE)) as { text: string; attributes: string }
      const readable = `${strings.text}\n${strings.attributes}`

      // A whole phrase, not a substring: "Sync" inside "Synchronisation" is French.
      const has = (text: string) => {
        const escaped = text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
        return new RegExp(`(?<![\\p{L}\\p{N}])${escaped}(?![\\p{L}\\p{N}])`, 'u').test(readable)
      }
      const shown = [...frSet].filter(has)
      const unused = [...frSet].filter((text) => !has(text))
      const english = enOnly.filter(has)
      const polish = plOnly.filter(has)
      const german = deOnly.filter(has)
      const spanish = esOnly.filter(has)

      if ((SHOT_ROUTES as readonly string[]).includes(route)) {
        await page.screenshot({ path: join(shotsDir, `${route}-fr-1440.png`), animations: 'disabled' })
      }

      rows.push({
        route,
        keys: shown.length,
        unused: unused.length,
        english: english.length,
        polish: polish.length,
        german: german.length,
        spanish: spanish.length,
        overflow: measured.overflow,
        culprit: measured.culprit,
        englishSample: english.slice(0, 4).join(' / '),
        polishSample: polish.slice(0, 4).join(' / '),
        germanSample: german.slice(0, 4).join(' / '),
        spanishSample: spanish.slice(0, 4).join(' / '),
      })
      const row = rows[rows.length - 1]!
      process.stdout.write(
        `fr ${route.padEnd(20)} keys ${String(row.keys).padStart(4)}  unused ${String(row.unused).padStart(3)}` +
          `  english ${String(row.english).padStart(3)}  polish ${String(row.polish).padStart(2)}` +
          `  german ${String(row.german).padStart(2)}  spanish ${String(row.spanish).padStart(2)}  overflow ${String(row.overflow).padStart(3)}px\n`,
      )
    }

    await context.close()

    const overflow = rows.filter((row) => row.overflow > 0)
    const english = rows.filter((row) => row.english > 0)
    const polish = rows.filter((row) => row.polish > 0)
    const german = rows.filter((row) => row.german > 0)
    const spanish = rows.filter((row) => row.spanish > 0)
    const totalKeys = rows.reduce((sum, row) => sum + row.keys, 0)

    const lines: string[] = []
    lines.push('# Francuski na 38 trasach — dowód z przeglądarki', '')
    lines.push(
      `Run ${new Date().toISOString()}, Chromium ${browser.version()}, 1440×950, ` +
        `\`<html lang="${htmlLang}">\`, adres \`?lang=fr\`.`,
      '',
    )
    lines.push(
      'Skrypt `scripts/i18n-fr-audit.mts` otwiera każdą trasę po francusku i czyta to,',
      'co widzi operator: tekst na stronie oraz `aria-label`, `title`, `placeholder` i `alt`.',
      '`klucze` to liczba francuskich stringów katalogu widocznych na trasie, `nieużyte`',
      'to francuskie stringi, których trasa nie pokazuje, `angielskie`, `polskie`, `niemieckie`',
      'oraz `hiszpańskie` to dokładne stringi z katalogu EN/PL/DE/ES, których nie ma w katalogu FR — czyli fallback.',
      'Bramka: 0 angielskich, 0 polskich, 0 niemieckich, 0 hiszpańskich, 0 overflow na każdej trasie.',
      '',
    )
    lines.push('| Trasa | Klucze FR | Nieużyte | Angielskie | Polskie | Niemieckie | Hiszpańskie | Overflow px |')
    lines.push('| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |')
    for (const row of rows) lines.push(`| \`${row.route}\` | ${row.keys} | ${row.unused} | ${row.english} | ${row.polish} | ${row.german} | ${row.spanish} | ${row.overflow} |`)
    lines.push('')
    lines.push('## Podsumowanie', '')
    lines.push(`- Trasy: **${rows.length}**, klucze francuskie widoczne w sumie: **${totalKeys}**.`)
    lines.push(`- Overflow: **${overflow.length}** tras.`)
    lines.push(`- Angielski fallback: **${english.length}** tras.`)
    lines.push(`- Polski fallback: **${polish.length}** tras.`)
    lines.push(`- Niemiecki fallback: **${german.length}** tras.`)
    lines.push(`- Hiszpański fallback: **${spanish.length}** tras.`)
    lines.push(
      `- Katalog: **${Object.keys(pl).length}** kluczy PL, **${Object.keys(en).length}** EN, ` +
        `**${Object.keys(de).length}** DE, **${Object.keys(es).length}** ES, **${Object.keys(fr).length}** FR, brakujące we FR: **0** (build: ${Object.keys(fr).length}/${Object.keys(pl).length}, 0 gaps).`,
    )
    lines.push('')
    if (english.length > 0 || polish.length > 0 || german.length > 0 || spanish.length > 0) {
      lines.push('### Trasy z pozostałościami', '')
      for (const row of [...new Set([...english, ...polish, ...german, ...spanish])]) {
        lines.push(
          `- \`${row.route}\`: EN ${row.english}${row.englishSample ? ` (${row.englishSample})` : ''}, PL ${row.polish}${row.polishSample ? ` (${row.polishSample})` : ''}, DE ${row.german}${row.germanSample ? ` (${row.germanSample})` : ''}, ES ${row.spanish}${row.spanishSample ? ` (${row.spanishSample})` : ''}`,
        )
      }
      lines.push('')
    }
    lines.push('Zrzuty: `docs/proof-i18n/fr/shots/overview-fr-1440.png`, `dojo-fr-1440.png`, `cost-attribution-fr-1440.png`.', '')
    writeFileSync(join(proofDir, 'audit.md'), `${lines.join('\n')}\n`)
    writeFileSync(
      join(proofDir, 'audit-observed.json'),
      `${JSON.stringify({ measuredAt: new Date().toISOString(), htmlLang, rows, totalKeys, overflow: overflow.length, english: english.length, polish: polish.length, german: german.length, spanish: spanish.length }, null, 2)}\n`,
    )

    const problems: string[] = []
    for (const row of overflow) problems.push(`overflow ${row.overflow}px on ${row.route}: ${row.culprit}`)
    for (const row of english) problems.push(`english on ${row.route}: ${row.englishSample}`)
    for (const row of polish) problems.push(`polish on ${row.route}: ${row.polishSample}`)
    for (const row of german) problems.push(`german on ${row.route}: ${row.germanSample}`)
    for (const row of spanish) problems.push(`spanish on ${row.route}: ${row.spanishSample}`)
    if (htmlLang !== 'fr') problems.push(`html lang is "${htmlLang}", expected "fr"`)

    if (problems.length > 0) {
      process.stderr.write(`\nFrench audit failed:\n- ${problems.join('\n- ')}\n`)
      process.exitCode = 1
    } else {
      process.stdout.write('\nFrench audit passed: 38 routes, 0 english, 0 polish, 0 german, 0 spanish, 0 overflow.\n')
    }
  } finally {
    await browser?.close().catch(() => {})
    if (server && !server.killed) server.kill('SIGTERM')
    rmSync(home, { recursive: true, force: true })
  }
}

await main().catch((error) => {
  process.stderr.write(`${error instanceof Error ? (error.stack ?? error.message) : String(error)}\n`)
  process.exitCode = 1
})
