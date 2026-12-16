/*
  Refreshes the real console captures shown by the #console gallery.

  It builds the local console client, starts console/server.ts on a free
  loopback port in demo mode, signs in with a one-time token, and captures
  every combination of 8 themes and 3 routes in the Polish console UI at
  1440x900 with deviceScaleFactor 2 (2880x1800 PNG).

  The script writes WebP steps at 640 and 1280 px into content-addressed
  folders under public/images/gallery/<sha256-prefix>/ and regenerates
  src/console-gallery.generated.json, which the site imports as its manifest.
  Paths contain the checksum of the source capture, so a changed screenshot
  cannot be hidden behind a cached URL.

  Requirements: root and console dependencies installed, plus Chromium. Point
  UI_PROOF_BROWSER at a browser binary, or keep one in the Playwright cache
  (~/.cache/ms-playwright). Run from the repository root:

    node scripts/capture-console-gallery.mjs
*/
import { spawn, spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, readdirSync } from 'node:fs'
import { mkdir, readFile, readdir, rm, stat, writeFile } from 'node:fs/promises'
import { createServer } from 'node:net'
import { homedir, tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { createRequire } from 'node:module'
import sharp from 'sharp'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const CONSOLE_ROOT = join(ROOT, 'console')
const PUBLIC_GALLERY = join(ROOT, 'public', 'images', 'gallery')
const MANIFEST_FILE = join(ROOT, 'src', 'console-gallery.generated.json')

const CAPTURE_LANG = 'pl'
const VIEWPORT = { width: 1440, height: 900 }
const DEVICE_SCALE = 2
const WIDTHS = [640, 1280]
const WEBP_QUALITY = 45

const THEMES = ['phosphor', 'paper', 'graphite', 'sand', 'nord', 'contrast', 'solarized', 'pastel']
const ROUTES = ['overview', 'costs', 'audit']

const THEME_NAMES = {
  pl: {
    phosphor: 'Retro terminal',
    paper: 'Papier',
    graphite: 'Grafit',
    sand: 'Piasek',
    nord: 'Nord',
    contrast: 'Wysoki kontrast',
    solarized: 'Solarized',
    pastel: 'Pastel',
  },
  en: {
    phosphor: 'Retro terminal',
    paper: 'Paper',
    graphite: 'Graphite',
    sand: 'Sand',
    nord: 'Nord',
    contrast: 'High contrast',
    solarized: 'Solarized',
    pastel: 'Pastel',
  },
}

const ROUTE_ALT = {
  pl: {
    overview: 'widok Przeglądu z kartami liczników, tabelą narzędzi według grup i panelem konfiguracji klienta MCP',
    costs: 'widok Kosztów z budżetami tokenów, tabelą najdroższych narzędzi i podziałem kosztów według profilu',
    audit: 'widok Dziennika z filtrami wywołań i tabelą wywołań narzędzi z czasem, sesją i wynikiem',
  },
  en: {
    overview: 'the Overview view with counter cards, the tool table by group and the MCP client configuration panel',
    costs: 'the Costs view with token budgets, the most expensive tools table and cost by profile',
    audit: 'the Audit log view with call filters and a table of tool calls with time, session and result',
  },
}

const altText = (lang, theme, route, version) => {
  const themeName = THEME_NAMES[lang][theme]
  const description = ROUTE_ALT[lang][route]
  const captureLang = CAPTURE_LANG.toUpperCase()
  if (lang === 'pl') {
    return `Zrzut konsoli MCP-AIO w motywie ${themeName}: ${description}. Wersja ${version}, język zrzutu ${captureLang}.`
  }
  return `Screenshot of the MCP-AIO console in the ${themeName} theme: ${description}. Version ${version}, capture language ${captureLang}.`
}

const sha256 = (data) => createHash('sha256').update(data).digest('hex')
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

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
  const pkg = JSON.parse(await readFile(join(CONSOLE_ROOT, 'package.json'), 'utf8'))
  const version = pkg.version
  const themeSource = await readFile(join(CONSOLE_ROOT, 'src', 'lib', 'theme.ts'), 'utf8')
  const missingThemes = THEMES.filter((id) => !themeSource.includes(`'${id}'`))
  if (missingThemes.length) throw new Error(`console/src/lib/theme.ts is missing: ${missingThemes.join(', ')}`)

  if (!process.env.GALLERY_SKIP_BUILD) {
    console.log('capture-console-gallery: building the console client')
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

  const token = `gallery-${Math.random().toString(36).slice(2, 10)}`
  const home = join(tmpdir(), `console-gallery-${Date.now()}`)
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
    console.log(`capture-console-gallery: console ${version} on ${base}`)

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

    await page.goto(`${base}/?lang=${CAPTURE_LANG}&view=overview`, { waitUntil: 'domcontentloaded' })
    await page.locator('#auth-credential, [data-nav-id]').first().waitFor({ state: 'attached', timeout: 20_000 }).catch(() => {})
    const passcode = page.locator('#auth-credential')
    if ((await passcode.count()) > 0) {
      await passcode.fill(token)
      const confirm = page.locator('#auth-confirm')
      if ((await confirm.count()) > 0) await confirm.fill(token)
      await passcode.press('Enter')
    }
    await page.locator('[data-nav-id]').first().waitFor({ state: 'visible', timeout: 30_000 })
    await page.waitForFunction((lang) => document.documentElement.lang === lang, CAPTURE_LANG, { timeout: 15_000 }).catch(() => {})

    const capturedAt = new Date().toISOString()
    const shots = []

    for (const theme of THEMES) {
      await page.evaluate(
        ({ id, lang }) => {
          const root = document.documentElement
          root.dataset.theme = id
          root.style.colorScheme = ['paper', 'sand', 'solarized', 'pastel'].includes(id) ? 'light' : 'dark'
          try {
            localStorage.setItem('theme.name', id)
            localStorage.setItem('lang', lang)
          } catch {
            /* Storage can be blocked in a private window. */
          }
        },
        { id: theme, lang: CAPTURE_LANG },
      )

      for (const route of ROUTES) {
        await page.locator(`[data-nav-id="${route}"]`).first().click()
        await page.waitForFunction(
          ({ id, lang }) => {
            const active = document.querySelector(`[data-nav-id="${id}"][aria-current="page"]`)
            const heading = document.querySelector('h1')
            return Boolean(active && heading && heading.textContent?.trim()) && document.documentElement.lang === lang
          },
          { id: route, lang: CAPTURE_LANG },
          { timeout: 20_000 },
        )
        /* Wait for the view's data to render, not just its heading: a loading
           skeleton has no table rows, so this keeps the first shot complete. */
        await page.waitForFunction(() => document.querySelectorAll('main table tbody tr').length > 0, null, {
          timeout: 20_000,
        })
        await page.waitForTimeout(700)
        await page.evaluate(() => document.fonts.ready)
        await page.evaluate((themeId) => {
          const root = document.documentElement
          if (root.dataset.theme !== themeId) root.dataset.theme = themeId
          if (document.activeElement instanceof HTMLElement) document.activeElement.blur()
        }, theme)
        await page.mouse.move(VIEWPORT.width - 20, 20)

        const info = await page.evaluate(() => ({
          lang: document.documentElement.lang,
          theme: document.documentElement.dataset.theme,
          authVisible: Boolean(document.querySelector('#auth-credential')),
          heading: document.querySelector('h1')?.textContent?.trim() ?? '',
          view: new URL(location.href).searchParams.get('view'),
        }))
        if (info.lang !== CAPTURE_LANG) throw new Error(`${theme}/${route}: console language is ${info.lang}`)
        if (info.theme !== theme) throw new Error(`${theme}/${route}: console theme is ${info.theme}`)
        if (info.authVisible) throw new Error(`${theme}/${route}: capture landed on the login screen`)
        if (route !== 'overview' && info.view !== route) throw new Error(`${theme}/${route}: url view is ${info.view}`)

        const png = await page.screenshot({ type: 'png', animations: 'disabled', caret: 'hide' })
        const meta = await sharp(png).metadata()
        if (meta.width !== 2880 || meta.height !== 1800) {
          throw new Error(`${theme}/${route}: screenshot is ${meta.width}x${meta.height}, expected 2880x1800`)
        }
        const hash = sha256(png)
        const folder = hash.slice(0, 12)
        const files = {}
        const outputs = {}
        for (const width of WIDTHS) {
          const converted = await sharp(png)
            .resize({ width, withoutEnlargement: true })
            .webp({ quality: WEBP_QUALITY, effort: 6, smartSubsample: true })
            .toBuffer({ resolveWithObject: true })
          const file = `${theme}-${route}-${width}.webp`
          files[width] = `/images/gallery/${folder}/${file}`
          outputs[width] = {
            file,
            bytes: converted.data.length,
            sha256: sha256(converted.data),
            width: converted.info.width,
            height: converted.info.height,
          }
          pngOutputs.set(files[width].slice(1), converted.data)
        }

        const id = `${theme}-${route}`
        shots.push({
          id,
          theme,
          route,
          lang: CAPTURE_LANG,
          version,
          width: 2880,
          height: 1800,
          widths: WIDTHS,
          folder,
          files,
          outputs,
          sha256: hash,
          capturedAt,
          heading: info.heading,
          alt: {
            pl: altText('pl', theme, route, version),
            en: altText('en', theme, route, version),
          },
        })
        console.log(
          `capture-console-gallery: ${id} — ${WIDTHS.map((w) => `${w}w ${Math.round(outputs[w].bytes / 1024)} kB`).join(', ')}`,
        )
      }
    }

    if (errors.length) throw new Error(`console page errors during capture:\n${errors.join('\n')}`)
    const unique = new Set(shots.map((shot) => shot.sha256))
    if (unique.size !== shots.length) throw new Error('two gallery shots produced identical pixels')

    await rm(PUBLIC_GALLERY, { recursive: true, force: true })
    for (const [relativePath, data] of pngOutputs) {
      const target = join(ROOT, 'public', relativePath)
      await mkdir(dirname(target), { recursive: true })
      await writeFile(target, data)
    }

    const manifest = {
      generatedBy: 'scripts/capture-console-gallery.mjs',
      capturedAt,
      version,
      lang: CAPTURE_LANG,
      viewport: { ...VIEWPORT, deviceScaleFactor: DEVICE_SCALE },
      themes: THEMES,
      routes: ROUTES,
      shots,
    }
    await writeFile(MANIFEST_FILE, `${JSON.stringify(manifest, null, 2)}\n`)

    const folders = await readdir(PUBLIC_GALLERY)
    let bytes = 0
    for (const folder of folders) {
      for (const name of await readdir(join(PUBLIC_GALLERY, folder))) {
        bytes += (await stat(join(PUBLIC_GALLERY, folder, name))).size
      }
    }
    console.log(
      `capture-console-gallery: wrote ${shots.length} shots, ${WIDTHS.length * shots.length} WebP files (${Math.round(bytes / 1024)} kB) and ${MANIFEST_FILE.replace(`${ROOT}/`, '')}`,
    )
  } finally {
    if (browser) await browser.close().catch(() => {})
    await stopServer(server)
    await rm(home, { recursive: true, force: true }).catch(() => {})
  }
}

const pngOutputs = new Map()

main().catch((error) => {
  console.error(`capture-console-gallery: ${error instanceof Error ? error.message : String(error)}`)
  process.exit(1)
})
