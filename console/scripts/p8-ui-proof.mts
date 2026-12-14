/**
 * Proves the P8 tool list in the console: the group glyph loads, the title is
 * the main label, the technical name stays readable under it, and the catalogue
 * API returns the same title and icons.
 *
 * Starts the built console on a temporary home and drives the tools view in
 * Chromium at 1440 px in PL, EN and DE. Screenshots and a report land in
 * docs/proof-p8/.
 *
 *   LD_LIBRARY_PATH=… npx tsx scripts/p8-ui-proof.mts
 */
import { spawn } from 'node:child_process'
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { chromium, type Page } from 'playwright-core'

const consoleRoot = process.cwd()
const proofDir = join(consoleRoot, 'docs', 'proof-p8')
mkdirSync(proofDir, { recursive: true })

const home = mkdtempSync(join(tmpdir(), 'p8-ui-proof-'))
const port = 4950 + Math.floor(Math.random() * 150)
const base = `http://127.0.0.1:${port}`
const passcode = 'p8-ui-proof-pass'

const server = spawn(join(consoleRoot, 'node_modules/.bin/tsx'), ['server.ts'], {
  cwd: consoleRoot,
  env: {
    ...process.env,
    NODE_ENV: 'production',
    PORT: String(port),
    AGENT_ENV_HOME: home,
    AGENT_ENV_UI_TOKEN: passcode,
    AGENT_ENV_DEMO: '1',
  },
  stdio: ['ignore', 'pipe', 'pipe'],
})
const serverLog: string[] = []
server.stdout?.on('data', (chunk) => serverLog.push(String(chunk)))
server.stderr?.on('data', (chunk) => serverLog.push(String(chunk)))

const failures: string[] = []
const rows: string[] = []
function check(name: string, ok: boolean, detail = ''): void {
  rows.push(`| ${name} | ${ok ? 'pass' : 'FAIL'} | ${detail} |`)
  if (!ok) failures.push(`${name}: ${detail}`)
}

async function waitForServer(): Promise<void> {
  for (let attempt = 0; attempt < 120; attempt += 1) {
    try {
      const res = await fetch(`${base}/api/health`)
      if (res.ok) return
    } catch {
      // not up yet
    }
    await new Promise((resolve) => setTimeout(resolve, 500))
  }
  throw new Error(`The console did not start.\n${serverLog.join('').slice(-2000)}`)
}

let browser: Awaited<ReturnType<typeof chromium.launch>> | null = null

try {
  await waitForServer()

  const login = await fetch(`${base}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ credential: passcode }),
  })
  const sessionToken = login.ok
    ? ((await login.json()) as { sessionToken: string }).sessionToken
    : await (async () => {
        const claim = await fetch(`${base}/api/auth/claim`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ passcode }),
        })
        if (!claim.ok) throw new Error(`login and claim failed: ${login.status}/${claim.status}`)
        return ((await claim.json()) as { sessionToken: string }).sessionToken
      })()

  // The catalogue is the source of truth the UI reads: keep it for comparison.
  const catalogRes = await fetch(`${base}/api/tools/catalog`, {
    headers: { Authorization: `Bearer ${sessionToken}` },
  })
  const catalog = (await catalogRes.json()) as {
    tools: Array<{ name: string; title: string; group?: string; icons?: Array<{ src: string; mimeType?: string; sizes?: string[] }> }>
  }
  const byName = new Map(catalog.tools.map((tool) => [tool.name, tool]))
  check('catalog 200', catalogRes.status === 200, `status ${catalogRes.status}`)
  check('catalog tools', catalog.tools.length >= 300, `${catalog.tools.length} tools`)
  check(
    'catalog icons',
    catalog.tools.every((tool) => (tool.icons ?? []).length === 3),
    `${catalog.tools.filter((tool) => (tool.icons ?? []).length === 3).length}/${catalog.tools.length} tools carry three icons`,
  )
  check(
    'catalog titles',
    catalog.tools.every((tool) => tool.title && tool.title !== tool.name),
    'every title differs from the technical name',
  )

  browser = await chromium.launch({
    executablePath:
      process.env.UI_PROOF_BROWSER ??
      `${process.env.HOME}/.cache/ms-playwright/chromium_headless_shell-1194/chrome-linux/headless_shell`,
    args: ['--no-sandbox'],
  })

  const openTools = async (page: Page, lang: string): Promise<void> => {
    await page.goto(`${base}/?lang=${lang}&view=mcp-catalog`, { waitUntil: 'domcontentloaded' })
    await page.locator('#auth-credential, [data-nav-id]').first().waitFor({ state: 'attached', timeout: 20_000 })
    const credential = page.locator('#auth-credential')
    if ((await credential.count()) > 0) {
      await credential.fill(passcode)
      const confirm = page.locator('#auth-confirm')
      if ((await confirm.count()) > 0) await confirm.fill(passcode)
      await credential.press('Enter')
    }
    await page.locator('[data-nav-id]').first().waitFor({ state: 'visible', timeout: 20_000 })
    await page.locator('[data-nav-id="mcp-catalog"]').first().evaluate((el) => (el as HTMLElement).click())
    await page.locator('[data-tool-row]').first().waitFor({ state: 'visible', timeout: 20_000 })
    await page.waitForTimeout(600)
  }

  for (const lang of ['pl', 'en', 'de'] as const) {
    const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } })
    await openTools(page, lang)

    const rowCount = await page.locator('[data-tool-row]').count()
    check(`${lang} rows`, rowCount > 20, `${rowCount} rows rendered`)

    const sample = await page.evaluate(() => {
      const row = document.querySelector('[data-tool-row]') as HTMLElement | null
      if (!row) return null
      const image = row.querySelector('img') as HTMLImageElement | null
      const spans = [...row.querySelectorAll('span')]
      return {
        name: row.getAttribute('data-tool-row'),
        label: row.getAttribute('data-tool-title'),
        visible: row.innerText.replace(/\s+/g, ' ').trim().slice(0, 120),
        imageSrc: image?.getAttribute('src') ?? null,
        imageLoaded: Boolean(image && image.complete && image.naturalWidth > 0),
        imageAlt: image?.getAttribute('alt') ?? null,
      }
    })
    check(`${lang} row sample`, Boolean(sample), JSON.stringify(sample))
    if (sample?.name) {
      const expected = byName.get(sample.name!)
      check(`${lang} title label`, Boolean(expected) && sample.label === expected!.title, `${sample.label} / ${expected?.title ?? 'missing'}`)
      check(`${lang} title is not the name`, sample.label !== sample.name, `${sample.label} vs ${sample.name}`)
      check(
        `${lang} name under the title`,
        sample.visible.includes(sample.name!),
        sample.visible,
      )
      check(`${lang} icon path`, Boolean(sample.imageSrc?.startsWith('/icons/')), String(sample.imageSrc))
      check(`${lang} icon loads`, sample.imageLoaded === true, `naturalWidth > 0: ${sample.imageLoaded}`)
      check(`${lang} icon decorative`, sample.imageAlt === '', `alt "${sample.imageAlt}"`)
    }

    await page.screenshot({ path: join(proofDir, `${lang}-1440-tools.png`), fullPage: false })

    const inspector = await page.evaluate(() => {
      const heading = document.querySelector('h3')
      return heading ? heading.textContent?.trim() ?? null : null
    })
    check(`${lang} inspector heading`, inspector !== null, String(inspector))
    await page.close()
  }

  writeFileSync(
    join(proofDir, 'report.md'),
    [
      '# P8: group icons and titles in the console tool list',
      '',
      `Run on ${new Date().toISOString()} against the built console on a temporary home.`,
      '',
      '| Check | Result | Detail |',
      '| --- | --- | --- |',
      ...rows,
      '',
      failures.length === 0 ? 'All checks passed.' : `FAILURES:\n${failures.map((item) => `- ${item}`).join('\n')}`,
      '',
    ].join('\n'),
    'utf8',
  )
  process.stdout.write(`${rows.join('\n')}\n\n`)
  process.stdout.write(failures.length === 0 ? 'All checks passed.\n' : `${failures.length} checks failed.\n`)
  if (failures.length > 0) process.exitCode = 1
} finally {
  await browser?.close().catch(() => undefined)
  server.kill('SIGTERM')
}
