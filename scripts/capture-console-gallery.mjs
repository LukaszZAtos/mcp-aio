/*
  Refreshes the real console captures shown by the #console gallery.

  It builds the local console client once, starts console/server.ts on a free
  loopback port in demo mode, signs in with a one-time token, and captures
  every combination of 8 themes and 3 routes in all six console languages
  (pl, en, de, es, fr, uk) at 1440x900 with deviceScaleFactor 2 (2880x1800
  PNG). That is 144 captures and 288 WebP files at 640 and 1280 pixels.

  Every capture checks the rendered console DOM: the html lang, the localized
  navigation, route heading and table headers must match the console locale
  catalogue for that language. A missing locale, a missing translation or a
  failed capture stops the script with a non-zero exit code before the old
  manifest or image folder is replaced. There is no fallback to Polish.

  The script writes:
  - public/images/gallery/<sha256-prefix>/<lang>-<theme>-<route>-<width>.webp
  - src/console-gallery.generated.json (canonical manifest with all entries)
  - src/console-gallery-data/gallery-<lang>.json (lazy per-language slice)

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
const LANGUAGE_DATA_DIR = join(ROOT, 'src', 'console-gallery-data')

const LANGS = ['pl', 'en', 'de', 'es', 'fr', 'uk']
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
  de: {
    phosphor: 'Retro-Terminal',
    paper: 'Papier',
    graphite: 'Graphit',
    sand: 'Sand',
    nord: 'Nord',
    contrast: 'Hoher Kontrast',
    solarized: 'Solarized',
    pastel: 'Pastell',
  },
  es: {
    phosphor: 'Terminal retro',
    paper: 'Papel',
    graphite: 'Grafito',
    sand: 'Arena',
    nord: 'Nord',
    contrast: 'Alto contraste',
    solarized: 'Solarized',
    pastel: 'Pastel',
  },
  fr: {
    phosphor: 'Terminal rétro',
    paper: 'Papier',
    graphite: 'Graphite',
    sand: 'Sable',
    nord: 'Nord',
    contrast: 'Contraste élevé',
    solarized: 'Solarized',
    pastel: 'Pastel',
  },
  uk: {
    phosphor: 'Ретро-термінал',
    paper: 'Папір',
    graphite: 'Графіт',
    sand: 'Пісок',
    nord: 'Nord',
    contrast: 'Високий контраст',
    solarized: 'Solarized',
    pastel: 'Пастель',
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
  de: {
    overview: 'die Übersicht mit Kennzahlenkarten, der Werkzeugtabelle nach Gruppen und der MCP-Client-Konfiguration',
    costs: 'die Kostenansicht mit Token-Budgets, der Tabelle der teuersten Werkzeuge und der Kostenverteilung nach Profil',
    audit: 'die Protokollansicht mit Aufruf-Filtern und einer Tabelle der Werkzeugaufrufe mit Zeit, Sitzung und Ergebnis',
  },
  es: {
    overview: 'la vista Resumen con tarjetas de recuento, la tabla de herramientas por grupo y el panel de configuración del cliente MCP',
    costs: 'la vista Costes con presupuestos de tokens, la tabla de herramientas más caras y el coste por perfil',
    audit: 'la vista Registro con filtros de llamadas y una tabla de llamadas a herramientas con hora, sesión y resultado',
  },
  fr: {
    overview: 'la vue Vue d’ensemble avec les cartes de compteurs, le tableau des outils par groupe et le panneau de configuration du client MCP',
    costs: 'la vue Coûts avec les budgets de tokens, le tableau des outils les plus coûteux et le coût par profil',
    audit: 'la vue Journal avec les filtres d’appels et un tableau des appels d’outils avec heure, session et résultat',
  },
  uk: {
    overview: 'вигляд «Огляд» з картками показників, таблицею інструментів за групами та панеллю налаштування клієнта MCP',
    costs: 'вигляд «Витрати» з бюджетами токенів, таблицею найдорожчих інструментів і розподілом витрат за профілем',
    audit: 'вигляд «Журнал» з фільтрами викликів і таблицею викликів інструментів із часом, сесією та результатом',
  },
}

const altText = (lang, theme, route, version) => {
  const themeName = THEME_NAMES[lang][theme]
  const description = ROUTE_ALT[lang][route]
  const captureLang = lang.toUpperCase()
  if (lang === 'pl') return `Zrzut konsoli MCP-AIO w motywie ${themeName}: ${description}. Wersja ${version}, język zrzutu ${captureLang}.`
  if (lang === 'en') return `Screenshot of the MCP-AIO console in the ${themeName} theme: ${description}. Version ${version}, capture language ${captureLang}.`
  if (lang === 'de') return `Screenshot der MCP-AIO-Konsole im Theme ${themeName}: ${description}. Version ${version}, Sprache der Aufnahme ${captureLang}.`
  if (lang === 'es') return `Captura de la consola MCP-AIO con el tema ${themeName}: ${description}. Versión ${version}, idioma de captura ${captureLang}.`
  if (lang === 'fr') return `Capture de la console MCP-AIO avec le thème ${themeName} : ${description}. Version ${version}, langue de capture ${captureLang}.`
  if (lang === 'uk') return `Знімок консолі MCP-AIO у темі ${themeName}: ${description}. Версія ${version}, мова знімка ${captureLang}.`
  throw new Error(`No alt template for language ${lang}`)
}

const NAV_KEYS = ['navShort.overview', 'navShort.costs', 'navShort.audit']
const ROUTE_UI = {
  overview: {
    heading: 'tools.groups.title',
    columns: ['tools.groups.column.group', 'tools.groups.column.count', 'tools.groups.column.tools'],
  },
  costs: {
    heading: 'costs.title',
    columns: [
      'costs.table.tool',
      'costs.table.calls',
      'costs.table.tokens',
      'costs.table.resultTokens',
      'costs.table.share',
    ],
  },
  audit: {
    heading: 'audit.title',
    columns: [
      'audit.table.time',
      'audit.table.tool',
      'audit.table.session',
      'audit.table.duration',
      'audit.table.result',
    ],
  },
}
const UI_CATALOG_KEYS = [
  ...NAV_KEYS,
  ...Object.values(ROUTE_UI).flatMap((route) => [route.heading, ...route.columns]),
]
const THEME_NAME_KEYS = THEMES.map((id) => `theme.${id}.name`)
const REQUIRED_CATALOG_KEYS = [...UI_CATALOG_KEYS, ...THEME_NAME_KEYS]

const sha256 = (data) => createHash('sha256').update(data).digest('hex')
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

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
  for (const key of REQUIRED_CATALOG_KEYS) {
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
  const pkg = JSON.parse(await readFile(join(CONSOLE_ROOT, 'package.json'), 'utf8'))
  const version = pkg.version
  const themeSource = await readFile(join(CONSOLE_ROOT, 'src', 'lib', 'theme.ts'), 'utf8')
  const missingThemes = THEMES.filter((id) => !themeSource.includes(`'${id}'`))
  if (missingThemes.length) throw new Error(`console/src/lib/theme.ts is missing: ${missingThemes.join(', ')}`)

  /* Read every locale catalogue before starting Chromium. A language without a
     catalogue, or with a missing navigation/heading/table key, is a hard error. */
  const catalogs = {}
  for (const lang of LANGS) catalogs[lang] = await readConsoleCatalog(lang)
  for (const lang of LANGS) {
    if (lang === 'pl') continue
    for (const key of UI_CATALOG_KEYS) {
      if (catalogs[lang][key] === catalogs.pl[key]) {
        throw new Error(`console locale ${lang} still uses the Polish text for ${key}: ${catalogs[lang][key]}`)
      }
    }
  }
  if (LANGS.length !== 6) throw new Error(`expected six capture languages, got ${LANGS.length}`)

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

    const capturedAt = new Date().toISOString()
    const shots = []
    const pngOutputs = new Map()

    for (const lang of LANGS) {
      const catalog = catalogs[lang]
      await page.goto(`${base}/?lang=${lang}&view=overview`, { waitUntil: 'domcontentloaded' })
      await page.locator('#auth-credential, [data-nav-id]').first().waitFor({ state: 'attached', timeout: 20_000 }).catch(() => {})
      const passcode = page.locator('#auth-credential')
      if ((await passcode.count()) > 0) {
        await passcode.fill(token)
        const confirm = page.locator('#auth-confirm')
        if ((await confirm.count()) > 0) await confirm.fill(token)
        await passcode.press('Enter')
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

      const navInfo = await page.evaluate(() => ({
        lang: document.documentElement.lang,
        labels: Object.fromEntries(
          [...document.querySelectorAll('[data-nav-id]')]
            .slice(0, 40)
            .map((el) => [el.getAttribute('data-nav-id'), el.textContent?.trim() ?? '']),
        ),
      }))
      if (navInfo.lang !== lang) throw new Error(`${lang}: console language is ${navInfo.lang}`)
      for (const key of NAV_KEYS) {
        const id = key.split('.').at(-1)
        if (navInfo.labels[id] !== catalog[key]) {
          throw new Error(`${lang}: navigation ${id} is "${navInfo.labels[id]}", expected "${catalog[key]}"`)
        }
      }

      const langStart = shots.length
      for (const theme of THEMES) {
        const themeLabel = catalog[`theme.${theme}.name`]
        await page.locator('aside button[aria-haspopup="dialog"]').first().click()
        const dialog = page.locator('[role="dialog"]')
        await dialog.waitFor({ state: 'visible', timeout: 5000 })
        const themeRadios = dialog.locator('[role="radiogroup"] button[role="radio"]:not([lang])')
        const radioCount = await themeRadios.count()
        let selectedTheme = false
        for (let i = 0; i < radioCount; i++) {
          const label = (await themeRadios.nth(i).locator('span').first().textContent())?.trim()
          if (label === themeLabel) {
            await themeRadios.nth(i).click()
            selectedTheme = true
            break
          }
        }
        if (!selectedTheme) throw new Error(`${lang}/${theme}: theme option "${themeLabel}" is not in the console settings`)
        await page.keyboard.press('Escape')
        await page.waitForFunction((id) => document.documentElement.dataset.theme === id, theme, { timeout: 5000 })
        const themeButtonText = await page.locator('aside button[aria-haspopup="dialog"]').first().textContent()
        if (!themeButtonText?.includes(themeLabel)) {
          throw new Error(`${lang}/${theme}: sidebar shows the wrong theme label: ${themeButtonText}`)
        }

        for (const route of ROUTES) {
          const ui = ROUTE_UI[route]
          const expectedHeading = catalog[ui.heading]
          const expectedColumns = ui.columns.map((key) => catalog[key])
          await page.locator(`[data-nav-id="${route}"]`).first().click()
          await page.waitForFunction(
            ({ id, language, heading, columns }) => {
              if (document.documentElement.lang !== language) return false
              if (!document.querySelector(`[data-nav-id="${id}"][aria-current="page"]`)) return false
              const main = document.querySelector('main')
              if (!main) return false
              const text = main.textContent || ''
              if (!text.includes(heading)) return false
              const headers = [...document.querySelectorAll('main table thead th')].map((el) => el.textContent || '')
              if (!columns.every((column) => headers.some((header) => header.includes(column)))) return false
              return [...document.querySelectorAll('main table tbody tr')].some((row) => row.querySelectorAll('td').length > 0)
            },
            { id: route, language: lang, heading: expectedHeading, columns: expectedColumns },
            { timeout: 30_000 },
          )
          await page.waitForTimeout(350)
          await page.evaluate(() => document.fonts.ready)
          await page.evaluate(() => {
            if (document.activeElement instanceof HTMLElement) document.activeElement.blur()
          })
          await page.mouse.move(VIEWPORT.width - 20, 20)

          const info = await page.evaluate(() => {
            const main = document.querySelector('main')
            const headers = [...document.querySelectorAll('main table thead th')].map((el) => (el.textContent || '').trim())
            return {
              lang: document.documentElement.lang,
              theme: document.documentElement.dataset.theme,
              themeButton: document.querySelector('aside button[aria-haspopup="dialog"]')?.textContent?.trim() ?? '',
              authVisible: Boolean(document.querySelector('#auth-credential')),
              view: new URL(location.href).searchParams.get('view'),
              text: main?.textContent ?? '',
              visibleText: main?.innerText ?? '',
              headers,
            }
          })
          if (info.lang !== lang) throw new Error(`${lang}/${theme}/${route}: console language is ${info.lang}`)
          if (info.theme !== theme) throw new Error(`${lang}/${theme}/${route}: console theme is ${info.theme}`)
          if (!info.themeButton.includes(themeLabel)) {
            throw new Error(`${lang}/${theme}/${route}: sidebar theme label is "${info.themeButton}", expected "${themeLabel}"`)
          }
          if (info.authVisible) throw new Error(`${lang}/${theme}/${route}: capture landed on the login screen`)
          if (route !== 'overview' && info.view !== route) throw new Error(`${lang}/${theme}/${route}: url view is ${info.view}`)
          if (!info.text.includes(expectedHeading)) {
            throw new Error(`${lang}/${theme}/${route}: rendered page lacks "${expectedHeading}"`)
          }
          for (const column of expectedColumns) {
            if (!info.headers.some((header) => header.includes(column))) {
              throw new Error(`${lang}/${theme}/${route}: rendered table lacks "${column}"`)
            }
          }
          if (lang !== 'pl' && /[ąćęłńśźż]/i.test(info.visibleText)) {
            throw new Error(`${lang}/${theme}/${route}: rendered page contains Polish text`)
          }

          const png = await page.screenshot({ type: 'png', animations: 'disabled', caret: 'hide' })
          const meta = await sharp(png).metadata()
          if (meta.width !== 2880 || meta.height !== 1800) {
            throw new Error(`${lang}/${theme}/${route}: screenshot is ${meta.width}x${meta.height}, expected 2880x1800`)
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
            const file = `${lang}-${theme}-${route}-${width}.webp`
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

          shots.push({
            id: `${lang}-${theme}-${route}`,
            lang,
            theme,
            route,
            version,
            width: 2880,
            height: 1800,
            widths: WIDTHS,
            folder,
            files,
            outputs,
            sha256: hash,
            capturedAt,
            heading: expectedHeading,
            alt: altText(lang, theme, route, version),
          })
          console.log(
            `capture-console-gallery: ${lang}/${theme}/${route} — ${WIDTHS.map((w) => `${w}w ${Math.round(outputs[w].bytes / 1024)} kB`).join(', ')}`,
          )
        }
      }
      const langCount = shots.length - langStart
      if (langCount !== THEMES.length * ROUTES.length) {
        throw new Error(`${lang}: captured ${langCount} shots, expected ${THEMES.length * ROUTES.length}`)
      }
      console.log(`capture-console-gallery: ${lang.toUpperCase()} done (${langCount} shots)`)
    }

    if (errors.length) throw new Error(`console page errors during capture:\n${errors.join('\n')}`)
    const expectedTotal = LANGS.length * THEMES.length * ROUTES.length
    if (shots.length !== expectedTotal) throw new Error(`captured ${shots.length} shots, expected ${expectedTotal}`)
    const unique = new Set(shots.map((shot) => shot.sha256))
    if (unique.size !== shots.length) throw new Error('two gallery shots produced identical pixels')
    for (const lang of LANGS) {
      const forLang = shots.filter((shot) => shot.lang === lang)
      if (forLang.length !== THEMES.length * ROUTES.length) throw new Error(`${lang}: missing shots before write`)
    }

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
      langs: LANGS,
      viewport: { ...VIEWPORT, deviceScaleFactor: DEVICE_SCALE },
      themes: THEMES,
      routes: ROUTES,
      shots,
    }
    await writeFile(MANIFEST_FILE, `${JSON.stringify(manifest, null, 2)}\n`)

    await rm(LANGUAGE_DATA_DIR, { recursive: true, force: true })
    await mkdir(LANGUAGE_DATA_DIR, { recursive: true })
    for (const lang of LANGS) {
      const slice = {
        generatedBy: manifest.generatedBy,
        capturedAt,
        version,
        lang,
        viewport: manifest.viewport,
        themes: THEMES,
        routes: ROUTES,
        shots: shots.filter((shot) => shot.lang === lang),
      }
      await writeFile(join(LANGUAGE_DATA_DIR, `gallery-${lang}.json`), `${JSON.stringify(slice, null, 2)}\n`)
    }

    let totalBytes = 0
    const langBytes = {}
    for (const lang of LANGS) {
      let bytes = 0
      for (const shot of shots.filter((item) => item.lang === lang)) {
        for (const width of WIDTHS) bytes += shot.outputs[String(width)].bytes
      }
      langBytes[lang] = bytes
      totalBytes += bytes
    }
    const folders = await readdir(PUBLIC_GALLERY)
    let writtenBytes = 0
    for (const folder of folders) {
      for (const name of await readdir(join(PUBLIC_GALLERY, folder))) {
        writtenBytes += (await stat(join(PUBLIC_GALLERY, folder, name))).size
      }
    }
    if (writtenBytes !== totalBytes) throw new Error(`wrote ${writtenBytes} bytes, expected ${totalBytes}`)
    console.log(
      `capture-console-gallery: wrote ${shots.length} shots, ${WIDTHS.length * shots.length} WebP files (${Math.round(totalBytes / 1024)} kB) and ${MANIFEST_FILE.replace(`${ROOT}/`, '')}`,
    )
    console.log(
      `capture-console-gallery: per language kB — ${LANGS.map((lang) => `${lang.toUpperCase()} ${Math.round(langBytes[lang] / 1024)}`).join(', ')}`,
    )
    for (const lang of LANGS) {
      const sliceFile = join('src', 'console-gallery-data', `gallery-${lang}.json`)
      console.log(`capture-console-gallery: ${sliceFile}`)
    }
  } finally {
    if (browser) await browser.close().catch(() => {})
    await stopServer(server)
    await rm(home, { recursive: true, force: true }).catch(() => {})
  }
}

main().catch((error) => {
  console.error(`capture-console-gallery: ${error instanceof Error ? error.message : String(error)}`)
  process.exit(1)
})
