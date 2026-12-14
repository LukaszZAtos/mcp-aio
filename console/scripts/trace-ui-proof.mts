/**
 * Proves the console trace column and trace filter on real activity entries.
 *
 * Starts the built console on a temporary home, makes four MCP calls (two with
 * a valid traceparent, one without, one with a malformed one), then drives the
 * activity table in Chromium: it reads the 32-hex ids from the cells, filters by
 * one id, clears the filter and checks the table at 1024, 1440 and 2560 px.
 * Screenshots and a short report land in docs/proof-trace/.
 *
 *   LD_LIBRARY_PATH=… npx tsx scripts/trace-ui-proof.mts
 */
import { spawn } from 'node:child_process'
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { chromium, type Page } from 'playwright-core'

const consoleRoot = process.cwd()
const proofDir = join(consoleRoot, 'docs', 'proof-trace')
mkdirSync(proofDir, { recursive: true })

const home = mkdtempSync(join(tmpdir(), 'trace-proof-'))
const port = 4800 + Math.floor(Math.random() * 150)
const base = `http://127.0.0.1:${port}`
const passcode = 'trace-proof-pass'
const traceA = '4bf92f3577b34da6a3ce929d0e0e4736'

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

  // A demo home already has an operator passcode, so login comes first.
  const login = await fetch(`${base}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ credential: passcode }),
  })
  const sessionToken =
    login.ok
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
  const tokenRes = await fetch(`${base}/api/tokens`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${sessionToken}` },
    body: JSON.stringify({ label: 'trace-proof', scopes: ['mcp:call', 'traces:read'] }),
  })
  if (!tokenRes.ok) throw new Error(`token failed: ${tokenRes.status}`)
  const { token } = (await tokenRes.json()) as { token: string }

  const call = async (meta: Record<string, unknown>): Promise<void> => {
    const res = await fetch(`${base}/mcp?profile=full`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json, text/event-stream',
        Authorization: `Bearer ${token}`,
        'MCP-Protocol-Version': '2026-07-28',
        'Mcp-Method': 'tools/call',
        'Mcp-Name': 'workflow_list',
        'x-mcp-session-id': 'trace-proof',
      },
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 1,
        method: 'tools/call',
        params: {
          name: 'workflow_list',
          arguments: {},
          _meta: {
            'io.modelcontextprotocol/protocolVersion': '2026-07-28',
            'io.modelcontextprotocol/clientInfo': { name: 'trace-proof', version: '1.0.0' },
            'io.modelcontextprotocol/clientCapabilities': {},
            ...meta,
          },
        },
      }),
    })
    await res.text()
  }

  // Four calls: two under one caller trace, one generated, one malformed.
  await call({ traceparent: `00-${traceA}-00f067aa0ba902b7-01` })
  await call({})
  await call({ traceparent: '00-not-a-trace-id-01' })
  await call({ traceparent: `00-${traceA}-b7ad6b7169203331-01` })

  await new Promise((resolve) => setTimeout(resolve, 400))

  const locale = {
    pl: { header: 'Trace', placeholder: 'Filtruj po traceId' },
    en: { header: 'Trace', placeholder: 'Filter by traceId' },
    de: { header: 'Trace-ID', placeholder: 'Nach Trace-ID filtern' },
  } as const

  browser = await chromium.launch({
    executablePath:
      process.env.UI_PROOF_BROWSER ??
      `${process.env.HOME}/.cache/ms-playwright/chromium_headless_shell-1194/chrome-linux/headless_shell`,
    args: ['--no-sandbox'],
  })

  const signIn = async (page: Page, lang: string): Promise<void> => {
    await page.goto(`${base}/?lang=${lang}&view=reflections`, { waitUntil: 'domcontentloaded' })
    await page.locator('#auth-credential, [data-nav-id]').first().waitFor({ state: 'attached', timeout: 20_000 })
    const credential = page.locator('#auth-credential')
    if ((await credential.count()) > 0) {
      await credential.fill(passcode)
      const confirm = page.locator('#auth-confirm')
      if ((await confirm.count()) > 0) await confirm.fill(passcode)
      await credential.press('Enter')
    }
    await page.locator('[data-nav-id]').first().waitFor({ state: 'visible', timeout: 20_000 })
    await page.locator('[data-nav-id="reflections"]').first().evaluate((el) => (el as HTMLElement).click())
    await page.locator('[data-subtab="traces"]').waitFor({ state: 'visible', timeout: 20_000 })
    await page.locator('[data-subtab="traces"]').click()
    await page.locator('table tbody tr').first().waitFor({ state: 'visible', timeout: 20_000 })
    await page.waitForTimeout(400)
  }

  const traceCells = (page: Page) => page.locator('table tbody tr td:nth-child(4)')
  const rowCount = (page: Page) => page.locator('table tbody tr').count()

  const layout = async (page: Page): Promise<{ pageOverflow: number; tableOverflow: number }> =>
    page.evaluate(() => {
      const doc = document.documentElement
      const wrapper = document.querySelector('table')?.closest('.overflow-x-auto') as HTMLElement | null
      const table = document.querySelector('table') as HTMLTableElement | null
      return {
        pageOverflow: doc.scrollWidth - doc.clientWidth,
        tableOverflow: wrapper ? wrapper.scrollWidth - wrapper.clientWidth : 0,
        wrapper: wrapper?.clientWidth ?? 0,
        table: table?.scrollWidth ?? 0,
        columns: table ? [...table.querySelectorAll('thead th')].map((th) => Math.round(th.getBoundingClientRect().width)) : [],
      }
    })

  const idsByLang: Record<string, string[]> = {}

  for (const lang of ['pl', 'en', 'de'] as const) {
    const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } })
    await signIn(page, lang)

    const header = String(await page.locator('table thead th').nth(3).innerText()).trim()
    const filterInput = page.locator('[data-trace-filter]')
    const placeholder = await filterInput.getAttribute('placeholder')
    const ariaLabel = await filterInput.getAttribute('aria-label')
    check(`aria ${lang}`, ariaLabel === locale[lang].placeholder, `${ariaLabel} / expected ${locale[lang].placeholder}`)
    check(`header ${lang}`, header === locale[lang].header, `${header} / expected ${locale[lang].header}`)
    check(
      `placeholder ${lang}`,
      placeholder === locale[lang].placeholder,
      `${placeholder} / expected ${locale[lang].placeholder}`,
    )

    const cells = await traceCells(page).allInnerTexts()
    const ids = cells.map((text) => text.trim()).filter((text) => /^[0-9a-f]{32}$/.test(text))
    idsByLang[lang] = ids
    check(`${lang} cells`, ids.length >= 4, `${ids.length} rows with a 32-hex id, all cells: ${cells.join(' | ')}`)
    check(`${lang} single length`, new Set(ids.map((id) => id.length)).size <= 1, `lengths ${[...new Set(ids.map((id) => id.length))].join(',')}`)

    await page.screenshot({ path: join(proofDir, `${lang}-1440-list.png`), fullPage: false })

    const before = await rowCount(page)
    const target = ids[0]
    check(`${lang} filter target`, Boolean(target), String(target))
    if (target) {
      // The first trace cell belongs to the newest row.
      await traceCells(page).first().locator('button').first().click()
      await page.waitForTimeout(300)
      const after = await rowCount(page)
      const filteredIds = (await traceCells(page).allInnerTexts()).map((text) => text.trim()).filter(Boolean)
      check(`${lang} filter narrows`, after < before && after >= 1, `${before} -> ${after} rows`)
      check(`${lang} filter keeps one id`, filteredIds.every((id) => id === target), filteredIds.join(' | '))
      const value = await filterInput.inputValue()
      check(`${lang} filter value`, value === target, `${value}`)
      await page.screenshot({ path: join(proofDir, `${lang}-1440-filtered.png`), fullPage: false })

      // The empty-search state offers the clear button; it restores the full list.
      await filterInput.fill('')
      await page.waitForTimeout(300)
      const restored = await rowCount(page)
      check(`${lang} clear restores`, restored === before, `${after} -> ${restored} rows, expected ${before}`)
    }

    const wide = await layout(page)
    check(`${lang} 1440 layout`, wide.pageOverflow <= 1 && wide.tableOverflow <= 1, JSON.stringify(wide))

    if (lang === 'pl') {
      for (const width of [1024, 2560]) {
        await page.setViewportSize({ width, height: 1000 })
        await page.waitForTimeout(400)
        if (width === 1024) {
          const baseline = await page.evaluate(() => {
            const style = document.createElement('style')
            style.id = 'hide-trace-col'
            style.textContent = 'table thead th:nth-child(4), table tbody td:nth-child(4){display:none}'
            document.head.appendChild(style)
            const wrapper = document.querySelector('table')?.closest('.overflow-x-auto') as HTMLElement | null
            const table = document.querySelector('table') as HTMLTableElement | null
            const out = { wrapper: wrapper?.clientWidth ?? 0, table: table?.scrollWidth ?? 0 }
            style.remove()
            return out
          })
          rows.push(`| pl 1024 without trace column | info | ${JSON.stringify(baseline)} |`)
        }
        const measured = await layout(page)
        check(`pl ${width} layout`, measured.pageOverflow <= 1 && measured.tableOverflow <= 1, JSON.stringify(measured))
        await page.screenshot({ path: join(proofDir, `pl-${width}-list.png`), fullPage: false })
      }
    }

    await page.close()
  }

  check('traceA visible', (idsByLang.pl ?? []).includes(traceA), (idsByLang.pl ?? []).join(','))
  const generated = new Set((idsByLang.pl ?? []).filter((id) => id !== traceA))
  check('generated ids differ', generated.size >= 2, [...generated].join(','))

  const report = [
    '# Trace column and filter, checked in the browser',
    '',
    `Home: ${home}`,
    `Calls: traceparent ${traceA}, no traceparent, malformed traceparent, traceparent ${traceA}.`,
    '',
    '| Check | Result | Detail |',
    '| --- | --- | --- |',
    ...rows,
    '',
    failures.length === 0 ? 'All checks passed.' : `${failures.length} checks failed.`,
    '',
  ].join('\n')
  writeFileSync(join(proofDir, 'report.md'), report)

  process.stdout.write(`${report}\n`)
  if (failures.length > 0) process.exitCode = 1
} finally {
  await browser?.close().catch(() => {})
  server.kill()
}
