/**
 * R352 checks and captures: palette, deep link and empty state in six
 * languages, plus axe on each state. Writes docs/proof/r352-shots/*.png and
 * audit.json. Run on the built console.
 *
 *   npx tsx scripts/r352-check.mts
 */
import { spawn, type ChildProcess } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { createServer } from 'node:net'
import { join } from 'node:path'
import { chromium, type Browser, type Page } from 'playwright-core'

const consoleRoot = process.cwd()
const outDir = join(consoleRoot, 'docs/proof/r352-shots')
const LANGS = ['en', 'pl', 'de', 'es', 'fr', 'uk'] as const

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
  await page.waitForTimeout(500)
}
async function switchLang(page: Page, lang: string): Promise<void> {
  await page.evaluate(() => {
    const el = document.querySelector('button[aria-haspopup="dialog"]')
    if (el instanceof HTMLElement) el.click()
  })
  await page.locator('[role="dialog"]').waitFor({ state: 'visible', timeout: 5000 })
  await page.locator(`[role="dialog"] button[lang="${lang}"]`).first().click()
  await page.keyboard.press('Escape')
  await page.waitForTimeout(350)
}

interface Audit {
  width: number
  pageScrollWidth: number
  smallControls: string[]
  axe: string[]
  details: Record<string, unknown>
}

async function audit(page: Page, axeSource: string, details: Record<string, unknown>, scope: string): Promise<Audit> {
  await page.evaluate(`${axeSource}\n;void 0`)
  const violations = (await page.evaluate(
    'window.axe.run(document, {}).then((r) => r.violations.map((v) => v.id + "x" + v.nodes.length))',
  )) as string[]
  const base = (await page.evaluate(`((scope) => {
    const vw = window.innerWidth
    const name = (el) => (el.getAttribute('aria-label') || el.textContent || '').replace(/\\s+/g, ' ').trim().slice(0, 40)
    const visible = (el) => {
      const r = el.getBoundingClientRect()
      if (r.width < 1 || r.height < 1) return false
      const s = getComputedStyle(el)
      return s.visibility !== 'hidden' && s.display !== 'none' && Number(s.opacity) > 0
    }
    const controlSelector = 'button, a[href], input, select, textarea, [role="button"], [role="option"]'
    const controls = new Set()
    for (const root of document.querySelectorAll(scope)) {
      if (root.matches(controlSelector)) controls.add(root)
      for (const el of root.querySelectorAll(controlSelector)) controls.add(el)
    }
    const small = []
    for (const el of controls) {
      if (!visible(el)) continue
      const r = el.getBoundingClientRect()
      if (r.height < 32 || r.width < 32) small.push(name(el) + ' ' + Math.round(r.width) + 'x' + Math.round(r.height))
    }
    return { width: vw, pageScrollWidth: document.documentElement.scrollWidth, smallControls: small.slice(0, 20) }
  })(${JSON.stringify(scope)})`)) as { width: number; pageScrollWidth: number; smallControls: string[] }
  return { ...base, axe: violations, details }
}

async function checkRouteSearch(page: Page, base: string, token: string) {
  await openWithLogin(page, base + '/?lang=en&view=overview&q=before&extra=omit#private', token)
  await page.context().grantPermissions(['clipboard-read', 'clipboard-write'])
  const box = page.locator('header input[type=search]')
  await box.fill('latest filter')
  await page.locator('[data-copy-link=route]').evaluate((el: HTMLElement) => el.click())
  const copied = new URL(await page.evaluate(() => navigator.clipboard.readText()))
  await page.evaluate(() => {
    history.pushState(null, '', '?view=overview&q=temporary')
  })
  await box.fill('transient')
  await page.goBack()
  await page.waitForTimeout(450)
  const restored = new URL(page.url()).searchParams.get('q')
  const visible = await box.inputValue()
  await box.fill('wrong route')
  await page.locator('[data-nav-id="mcp-catalog"]').first().evaluate((el: HTMLElement) => el.click())
  await page.waitForTimeout(450)
  const next = new URL(page.url()).searchParams
  if (copied.searchParams.get('q') !== 'latest filter' || copied.searchParams.has('extra') || copied.hash ||
      restored !== visible || next.get('view') !== 'mcp-catalog' || next.has('q')) {
    throw new Error(JSON.stringify({ copied: copied.search, hash: copied.hash, restored, visible, next: next.toString() }))
  }
}

async function main(): Promise<void> {
  mkdirSync(outDir, { recursive: true })
  const token = `r352-${Math.random().toString(36).slice(2, 10)}`
  const home = join(tmpdir(), `console-r352-${Date.now()}`)
  mkdirSync(home, { recursive: true })
  const port = await freePort()
  const base = `http://127.0.0.1:${port}`
  const axeSource = readFileSync(join(consoleRoot, 'node_modules/axe-core/axe.min.js'), 'utf8')
  let server: ChildProcess | null = null
  let browser: Browser | null = null
  const report: Record<string, Audit> = {}
  const failures: string[] = []
  try {
    server = spawn(join(consoleRoot, 'node_modules/.bin/tsx'), ['server.ts'], {
      cwd: consoleRoot,
      env: { ...process.env, NODE_ENV: 'production', PORT: String(port), AGENT_ENV_HOME: home, AGENT_ENV_UI_TOKEN: token, AGENT_ENV_DEMO: '1' },
      stdio: ['ignore', 'pipe', 'pipe'],
    })
    await waitForServer(base, 60_000)
    browser = await chromium.launch({ executablePath: findChromium(), args: ['--no-sandbox'] })
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1, reducedMotion: 'reduce' })
    const page = await context.newPage()

    await checkRouteSearch(page, base, token)

    // Pick a real tool from the demo catalog for the deep link.
    await openWithLogin(page, `${base}/?lang=en&view=mcp-catalog`, token)
    await page.locator('[data-tool-row]').first().waitFor({ state: 'attached', timeout: 20_000 })
    const toolName = await page.locator('[data-tool-row]').first().getAttribute('data-tool-row')
    if (!toolName) throw new Error('no tool in the demo catalog')
    process.stdout.write(`deep link tool: ${toolName}\n`)

    for (const lang of LANGS) {
      // 1. Palette: open with Ctrl+K, type a word that hits tool descriptions.
      await openWithLogin(page, `${base}/?lang=${lang}&view=overview`, token)
      await page.waitForTimeout(900)
      await page.keyboard.press('Control+k')
      const input = page.locator('[role="combobox"]')
      await input.waitFor({ state: 'visible', timeout: 5000 })
      await input.fill('memory')
      await page.waitForTimeout(500)
      const activeDesc = await input.getAttribute('aria-activedescendant')
      const optionCount = await page.locator('[role="option"]').count()
      await page.screenshot({ path: join(outDir, `palette-${lang}.png`), fullPage: false })
      const paletteAudit = await audit(page, axeSource, { toolName, optionCount, activeDesc, lang }, '[role="dialog"]')
      report[`palette-${lang}`] = paletteAudit
      process.stdout.write(
        `palette ${lang}: options=${optionCount} active=${activeDesc ? 'yes' : 'no'} axe=${paletteAudit.axe.length} small=${paletteAudit.smallControls.length} scroll=${paletteAudit.pageScrollWidth}/\n`,
      )
      if (optionCount === 0) failures.push(`palette ${lang}: no options`)
      if (!activeDesc) failures.push(`palette ${lang}: no aria-activedescendant`)
      if (paletteAudit.axe.length) failures.push(`palette ${lang}: axe ${paletteAudit.axe.join(',')}`)
      if (paletteAudit.smallControls.length) failures.push(`palette ${lang}: small ${paletteAudit.smallControls.join(' | ')}`)
      await page.keyboard.press('Escape')
      await page.waitForTimeout(200)

      // 2. Deep link pasted into a fresh load opens the named tool.
      const deepUrl = `${base}/?lang=${lang}&view=mcp-catalog&tool=${encodeURIComponent(toolName)}`
      await openWithLogin(page, deepUrl, token)
      await page.locator(`[data-tool-detail="${toolName}"]`).waitFor({ state: 'visible', timeout: 20_000 })
      await page.waitForTimeout(500)
      const copyButton = await page.locator('[data-copy-link="tool"]').count()
      await page.screenshot({ path: join(outDir, `deep-link-${lang}.png`), fullPage: false })
      const deepAudit = await audit(page, axeSource, {
        toolName,
        url: page.url(),
        detail: await page.locator(`[data-tool-detail="${toolName}"]`).count(),
        copyButton,
        lang,
      }, 'header [data-copy-link], [data-copy-link="tool"], main select')
      report[`deep-link-${lang}`] = deepAudit
      process.stdout.write(
        `deep-link ${lang}: detail=${deepAudit.details.detail} copy=${copyButton} axe=${deepAudit.axe.length} small=${deepAudit.smallControls.length}\n`,
      )
      if (copyButton === 0) failures.push(`deep-link ${lang}: no copy-link button`)
      if (deepAudit.axe.length) failures.push(`deep-link ${lang}: axe ${deepAudit.axe.join(',')}`)
      if (deepAudit.smallControls.length) failures.push(`deep-link ${lang}: small ${deepAudit.smallControls.join(' | ')}`)
      if (deepAudit.pageScrollWidth > 1440) failures.push(`deep-link ${lang}: page scroll ${deepAudit.pageScrollWidth}`)

      // 3. Empty list state: an unknown group filter leaves the list empty.
      const emptyUrl = `${base}/?lang=${lang}&view=mcp-catalog&group=__r352_no_such_group__`
      await openWithLogin(page, emptyUrl, token)
      const emptyBox = page.locator('[data-list-state="empty"]')
      await emptyBox.waitFor({ state: 'visible', timeout: 20_000 })
      await page.waitForTimeout(400)
      const emptyText = (await emptyBox.textContent())?.replace(/\s+/g, ' ').trim() ?? ''
      const emptyButton = emptyBox.locator('button').first()
      const buttonBox = await emptyButton.boundingBox()
      await page.screenshot({ path: join(outDir, `empty-${lang}.png`), fullPage: false })
      const emptyAudit = await audit(page, axeSource, {
        text: emptyText,
        buttonHeight: buttonBox ? Math.round(buttonBox.height) : 0,
        lang,
      }, '[data-list-state]')
      report[`empty-${lang}`] = emptyAudit
      process.stdout.write(
        `empty ${lang}: buttonH=${buttonBox ? Math.round(buttonBox.height) : 0} axe=${emptyAudit.axe.length} small=${emptyAudit.smallControls.length}\n`,
      )
      if (!emptyText) failures.push(`empty ${lang}: no sentence`)
      if (!buttonBox || buttonBox.height < 32) failures.push(`empty ${lang}: action under 32 px`)
      if (emptyAudit.axe.length) failures.push(`empty ${lang}: axe ${emptyAudit.axe.join(',')}`)
      if (emptyAudit.smallControls.length) failures.push(`empty ${lang}: small ${emptyAudit.smallControls.join(' | ')}`)
    }
  } finally {
    await browser?.close().catch(() => {})
    if (server && !server.killed) {
      server.kill('SIGTERM')
      await new Promise((d) => setTimeout(d, 800))
      if (!server.killed) server.kill('SIGKILL')
    }
  }
  writeFileSync(join(outDir, 'audit.json'), `${JSON.stringify({ failures, report }, null, 2)}\n`)
  process.stdout.write(failures.length === 0 ? 'R352_CHECK ok\n' : `R352_CHECK FAIL\n${failures.join('\n')}\n`)
  if (failures.length > 0) process.exitCode = 1
}
void main().catch((e) => {
  console.error(e)
  process.exit(1)
})
