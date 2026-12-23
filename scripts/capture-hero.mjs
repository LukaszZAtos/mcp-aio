/*
  Refreshes the six localized hero captures from the real console.

  It builds the local console client once (unless HERO_SKIP_BUILD=1), starts
  console/server.ts on a free loopback port in demo mode, signs in with a
  one-time token, opens ?lang=<lang>&view=overview in the default phosphor
  theme and captures all six languages (en, pl, de, es, fr, uk) at 1440x900
  with deviceScaleFactor 2 (2880x1800 PNG).

  Every capture checks the rendered overview DOM: html lang, navigation label,
  route heading, group table headers and rows, total tools and group counts
  from /api/overview against src/facts.ts, the phosphor theme and the absence
  of Polish diacritics outside Polish. A failure stops the run before any old
  file is replaced; there is no fallback to Polish.

  Output:
  - public/images/hero/console-overview-<lang>.png  (six 2880x1800 sources)
  - src/hero.generated.json                         (language, route, viewport,
    theme, checksum, bytes and the commit the shot came from)

  The capture refuses uncommitted console UI changes so the recorded commit
  identifies the UI in the pixels. scripts/check-screenshots.mjs checks the
  manifest against the page language, the file on disk and the last console UI
  change.

  Requirements: root and console dependencies installed, plus Chromium. Point
  UI_PROOF_BROWSER at a browser binary, or keep one in the Playwright cache.
  Run from the repository root:

    node scripts/capture-hero.mjs
*/
import { execFileSync, spawn, spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, readdirSync } from 'node:fs'
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import { createServer } from 'node:net'
import { homedir, tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { createRequire } from 'node:module'
import sharp from 'sharp'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const CONSOLE_ROOT = join(ROOT, 'console')
const HERO_DIR = join(ROOT, 'public', 'images', 'hero')
const MANIFEST_FILE = join(ROOT, 'src', 'hero.generated.json')

const LANGS = ['en', 'pl', 'de', 'es', 'fr', 'uk']
const VIEWPORT = { width: 1440, height: 900 }
const DEVICE_SCALE = 2
const CAPTURE_WIDTH = 2880
const CAPTURE_HEIGHT = 1800
const THEME = 'phosphor'
const ROUTE = 'overview'

const REQUIRED_KEYS = [
  'navShort.overview',
  'tools.groups.title',
  'tools.groups.column.group',
  'tools.groups.column.count',
  'tools.groups.column.tools',
  'theme.phosphor.name',
]

const sha256 = (data) => createHash('sha256').update(data).digest('hex')
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
const CONSOLE_UI_PATHS = ['console/src', ':(exclude)console/src/server', 'console/index.html']

function git(args) {
  return execFileSync('git', args, { cwd: ROOT, encoding: 'utf8' }).trim()
}

function unescapeCatalogString(value) {
  return value
    .replace(/\\(['"\\])/g, '$1')
    .replace(/\\n/g, '\n')
    .replace(/\\t/g, '\t')
    .replace(/\\u([0-9a-fA-F]{4})/g, (_, hex) => String.fromCharCode(Number.parseInt(hex, 16)))
}

async function readConsoleCatalog(lang) {
  const file = join(CONSOLE_ROOT, 'src', 'lib', 'locales', `${lang}.ts`)
  if (!existsSync(file)) throw new Error(`console locale catalogue is missing for ${lang}: ${file}`)
  const source = await readFile(file, 'utf8')
  const entries = new Map()
  for (const match of source.matchAll(/^\s*'((?:\\.|[^'\\])+)':\s*'((?:\\.|[^'\\])*)',?\s*$/gm)) {
    entries.set(unescapeCatalogString(match[1]), unescapeCatalogString(match[2]))
  }
  const catalog = {}
  for (const key of REQUIRED_KEYS) {
    const value = entries.get(key)
    if (!value?.trim()) throw new Error(`console locale ${lang} has no translation for ${key}`)
    catalog[key] = value
  }
  return catalog
}

function findChromium() {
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

function freePort() {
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

async function waitForServer(base) {
  const deadline = Date.now() + 60_000
  while (Date.now() < deadline) {
    try {
      const answer = await fetch(`${base}/api/auth/status`)
      if (answer.ok) return
    } catch {
      // Not up yet.
    }
    await sleep(400)
  }
  throw new Error(`The console did not answer on ${base}.`)
}

async function stopServer(server) {
  if (!server || server.exitCode !== null) return
  await new Promise((resolve) => {
    const timer = setTimeout(() => {
      server.kill('SIGKILL')
      resolve()
    }, 5000)
    server.once('exit', () => {
      clearTimeout(timer)
      resolve()
    })
    server.kill('SIGTERM')
  })
}

async function main() {
  const commit = git(['rev-parse', 'HEAD'])
  if (!/^[0-9a-f]{40}$/.test(commit)) {
    throw new Error(`cannot read HEAD commit for the screenshot manifest: ${commit}`)
  }
  const dirtyUi = git(['status', '--porcelain', '--', ...CONSOLE_UI_PATHS])
  if (dirtyUi && !process.env.HERO_ALLOW_DIRTY) {
    throw new Error(`console UI has uncommitted changes; commit them before capture so the manifest commit identifies the UI shown: ${dirtyUi.split('\n')[0]}`)
  }
  const consoleUiCommit = git(['log', '-1', '--format=%H', '--', ...CONSOLE_UI_PATHS])
  const pkg = JSON.parse(await readFile(join(CONSOLE_ROOT, 'package.json'), 'utf8'))
  const version = pkg.version
  const factsSource = await readFile(join(ROOT, 'src', 'facts.ts'), 'utf8')
  const tools = Number(factsSource.match(/\btools:\s*(\d+)/)?.[1])
  const groups = Number(factsSource.match(/\bgroups:\s*(\d+)/)?.[1])
  if (!Number.isInteger(tools) || !Number.isInteger(groups)) {
    throw new Error('cannot read tools and groups from src/facts.ts')
  }

  const catalogs = {}
  for (const lang of LANGS) catalogs[lang] = await readConsoleCatalog(lang)
  /* Theme names such as "Phosphor" are intentionally the same in several
     languages; the route and table labels must be translated. */
  const UI_KEYS = REQUIRED_KEYS.filter((key) => key !== 'theme.phosphor.name')
  for (const lang of LANGS) {
    if (lang === 'pl') continue
    for (const key of UI_KEYS) {
      if (catalogs[lang][key] === catalogs.pl[key]) {
        throw new Error(`console locale ${lang} still uses the Polish text for ${key}: ${catalogs[lang][key]}`)
      }
    }
  }

  if (!process.env.HERO_SKIP_BUILD) {
    console.log('capture-hero: building the console client')
    const built = spawnSync('npm', ['run', 'build:client'], { cwd: CONSOLE_ROOT, stdio: 'inherit' })
    if (built.status !== 0) throw new Error('console client build failed')
  }
  if (!existsSync(join(CONSOLE_ROOT, 'dist', 'index.html'))) {
    throw new Error('console/dist/index.html is missing; run npm run build:client in console/')
  }

  const requireFromConsole = createRequire(join(CONSOLE_ROOT, 'package.json'))
  const playwrightEntry = requireFromConsole.resolve('playwright-core')
  const playwright = await import(pathToFileURL(playwrightEntry).href)
  const chromium = playwright.chromium ?? playwright.default?.chromium
  if (!chromium) throw new Error('playwright-core did not expose chromium')

  const token = `hero-${Math.random().toString(36).slice(2, 10)}`
  const home = join(tmpdir(), `console-hero-${Date.now()}`)
  await mkdir(home, { recursive: true })
  const port = await freePort()
  const base = `http://127.0.0.1:${port}`

  let server = null
  let browser = null
  try {
    server = spawn(join(CONSOLE_ROOT, 'node_modules/.bin/tsx'), ['server.ts'], {
      cwd: CONSOLE_ROOT,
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
    server.stderr.on('data', (chunk) => process.stderr.write(`[console] ${chunk}`))
    await waitForServer(base)

    const overviewRes = await fetch(`${base}/api/overview`, { headers: { Authorization: `Bearer ${token}` } })
    if (!overviewRes.ok) throw new Error(`GET /api/overview failed: HTTP ${overviewRes.status}`)
    const overview = await overviewRes.json()
    if (!Array.isArray(overview.toolGroups)) throw new Error('overview has no toolGroups array')
    const uniqueTools = new Set(overview.toolGroups.flatMap((group) => group.tools ?? [])).size
    if (uniqueTools !== tools) {
      throw new Error(`overview has ${uniqueTools} distinct tools, src/facts.ts says ${tools}`)
    }
    if (overview.toolGroups.length !== groups) {
      throw new Error(`overview has ${overview.toolGroups.length} groups, src/facts.ts says ${groups}`)
    }
    /* The overview KPI reports the unique registry count; three tools sit in
       two groups, so the 53 groups hold 400 entries for 397 distinct tools. */
    const overviewEntries = overview.totalTools
    if (!Number.isInteger(overviewEntries) || overviewEntries < tools) {
      throw new Error(`overview entry count is ${overviewEntries}, expected at least ${tools}`)
    }
    console.log(
      `capture-hero: console ${version}, ${tools} distinct tools in ${groups} groups (${overviewEntries} group entries) on ${base}`,
    )

    browser = await chromium.launch({
      executablePath: findChromium(),
      args: ['--no-sandbox', '--disable-gpu'],
    })
    const context = await browser.newContext({
      viewport: VIEWPORT,
      deviceScaleFactor: DEVICE_SCALE,
      reducedMotion: 'reduce',
      locale: 'pl-PL',
    })
    const page = await context.newPage()
    const errors = []
    page.on('pageerror', (error) => errors.push(`pageerror: ${error.message}`))

    async function selectPhosphor(themeLabel) {
      await page.locator('aside button[aria-haspopup="dialog"]').first().click()
      const dialog = page.locator('[role="dialog"]')
      await dialog.waitFor({ state: 'visible', timeout: 5000 })
      const themeRadios = dialog.locator('[role="radiogroup"] button[role="radio"]:not([lang])')
      const radioCount = await themeRadios.count()
      let selected = false
      for (let i = 0; i < radioCount; i++) {
        const label = (await themeRadios.nth(i).locator('span').first().textContent())?.trim()
        if (label === themeLabel) {
          await themeRadios.nth(i).click()
          selected = true
          break
        }
      }
      if (!selected) throw new Error(`theme option "${themeLabel}" is not in the console settings`)
      await page.keyboard.press('Escape')
      await page.waitForFunction((id) => document.documentElement.dataset.theme === id, THEME, { timeout: 5000 })
    }

    const captures = []
    for (const lang of LANGS) {
      const catalog = catalogs[lang]
      const heading = catalog['tools.groups.title']
      const columns = [
        catalog['tools.groups.column.group'],
        catalog['tools.groups.column.count'],
        catalog['tools.groups.column.tools'],
      ]
      await page.goto(`${base}/?lang=${lang}&view=${ROUTE}`, { waitUntil: 'domcontentloaded' })
      await page.locator('#auth-credential, [data-nav-id]').first().waitFor({ state: 'attached', timeout: 20_000 }).catch(() => {})
      const passcode = page.locator('#auth-credential')
      if ((await passcode.count()) > 0) {
        await page.waitForTimeout(300)
        await passcode.fill(token)
        const confirm = page.locator('#auth-confirm')
        if ((await confirm.count()) > 0) await confirm.fill(token)
        await page.locator('main form button[type="submit"]').click()
      }
      await page.locator('[data-nav-id]').first().waitFor({ state: 'visible', timeout: 30_000 })
      await page.waitForFunction((expected) => document.documentElement.lang === expected, lang, { timeout: 15_000 })
      await page.evaluate((expected) => {
        try {
          localStorage.setItem('console.lang', expected)
        } catch {
          /* Storage can be blocked in a private window. */
        }
      }, lang)

      const overviewNav = page.locator('[data-nav-id="overview"]').first()
      if ((await overviewNav.getAttribute('aria-current')) !== 'page') await overviewNav.click()
      await page.waitForFunction(
        ({ id, language, heading, columns, entriesCount, groupsCount }) => {
          if (document.documentElement.lang !== language) return false
          if (!document.querySelector(`[data-nav-id="${id}"][aria-current="page"]`)) return false
          const main = document.querySelector('main')
          if (!main) return false
          const text = main.textContent || ''
          if (!text.includes(heading)) return false
          if (!text.includes(String(entriesCount)) || !text.includes(String(groupsCount))) return false
          const headers = [...document.querySelectorAll('main table thead th')].map((el) => el.textContent || '')
          if (!columns.every((column) => headers.some((header) => header.includes(column)))) return false
          return [...document.querySelectorAll('main table tbody tr')].some((row) => row.querySelectorAll('td').length > 0)
        },
        {
          id: 'overview',
          language: lang,
          heading,
          columns,
          entriesCount: overviewEntries,
          groupsCount: groups,
        },
        { timeout: 30_000 },
      )
      await selectPhosphor(catalog['theme.phosphor.name'])
      const themeButtonText = await page.locator('aside button[aria-haspopup="dialog"]').first().textContent()
      if (!themeButtonText?.includes(catalog['theme.phosphor.name'])) {
        throw new Error(`${lang}: sidebar shows the wrong theme label: ${themeButtonText}`)
      }

      const info = await page.evaluate((expectedLang) => {
        const nav = document.querySelector('[data-nav-id="overview"]')
        const main = document.querySelector('main')
        return {
          lang: document.documentElement.lang,
          theme: document.documentElement.dataset.theme,
          navLabel: nav?.textContent?.trim() ?? '',
          mainText: main?.textContent ?? '',
          bodyText: document.body.textContent ?? '',
          expectedLang,
        }
      }, lang)
      if (info.lang !== lang) throw new Error(`${lang}: console language is ${info.lang}`)
      if (info.theme !== THEME) throw new Error(`${lang}: theme is ${info.theme}`)
      if (info.navLabel !== catalog['navShort.overview']) {
        throw new Error(`${lang}: navigation overview is "${info.navLabel}", expected "${catalog['navShort.overview']}"`)
      }
      if (lang !== 'pl' && /[ąćęłńśźż]/i.test(info.bodyText)) {
        throw new Error(`${lang}: rendered console contains Polish diacritics`)
      }

      await page.evaluate(() => window.scrollTo(0, 0))
      await page.evaluate(() => document.fonts.ready)
      await page.waitForTimeout(450)
      const png = await page.screenshot({ type: 'png', animations: 'disabled', caret: 'hide' })
      const meta = await sharp(png).metadata()
      if (meta.width !== CAPTURE_WIDTH || meta.height !== CAPTURE_HEIGHT) {
        throw new Error(`${lang}: screenshot is ${meta.width}x${meta.height}, expected ${CAPTURE_WIDTH}x${CAPTURE_HEIGHT}`)
      }
      const hash = sha256(png)
      const file = `console-overview-${lang}.png`
      captures.push({ lang, file, png, sha256: hash, bytes: png.length })
      console.log(`capture-hero: ${lang} — ${file}, ${Math.round(png.length / 1024)} kB, ${meta.width}x${meta.height}`)
    }
    if (errors.length) throw new Error(`page errors during capture: ${errors.join('; ')}`)
    const uniqueHashes = new Set(captures.map((shot) => shot.sha256))
    if (uniqueHashes.size !== LANGS.length) {
      throw new Error(`two hero captures are identical; each language must have its own capture (${uniqueHashes.size}/${LANGS.length})`)
    }

    await mkdir(HERO_DIR, { recursive: true })
    for (const shot of captures) await writeFile(join(HERO_DIR, shot.file), shot.png)
    const viewport = { ...VIEWPORT, deviceScaleFactor: DEVICE_SCALE }
    const manifest = {
      generatedBy: 'scripts/capture-hero.mjs',
      capturedAt: new Date().toISOString(),
      commit,
      consoleUiCommit,
      version,
      toolCount: tools,
      groupCount: groups,
      overviewEntryCount: overviewEntries,
      viewport,
      theme: THEME,
      route: ROUTE,
      langs: LANGS,
      shots: captures.map((shot) => ({
        lang: shot.lang,
        file: shot.file,
        path: `public/images/hero/${shot.file}`,
        route: ROUTE,
        viewport,
        theme: THEME,
        commit,
        bytes: shot.bytes,
        sha256: shot.sha256,
        width: CAPTURE_WIDTH,
        height: CAPTURE_HEIGHT,
      })),
    }
    await writeFile(MANIFEST_FILE, `${JSON.stringify(manifest, null, 2)}\n`)
    console.log(
      `capture-hero: wrote ${captures.length} localized captures to public/images/hero and ${MANIFEST_FILE.replace(`${ROOT}/`, '')} (${LANGS.join(', ')}, ${tools} distinct tools in ${groups} groups, v${version}, commit ${commit.slice(0, 12)})`,
    )
  } finally {
    if (browser) await browser.close().catch(() => {})
    await stopServer(server)
    await rm(home, { recursive: true, force: true }).catch(() => {})
  }
}

main().catch((error) => {
  console.error(`capture-hero: ${error instanceof Error ? error.message : String(error)}`)
  process.exit(1)
})
