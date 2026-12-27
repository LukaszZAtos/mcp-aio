// R527: real-browser E2E for the Hermes install section and the three R526
// charts on the root site in all six languages. Run after the root site is
// served (SITE_URL, default http://127.0.0.1:8788) with CHROMIUM_PATH set.
import assert from 'node:assert/strict'
import { chromium } from 'playwright-core'

const SITE_URL = (process.env.SITE_URL || 'http://127.0.0.1:8788').replace(/\/$/, '')
const LANGS = ['en', 'pl', 'de', 'es', 'fr', 'uk']
const LATENCY_VALUES = ['5.1', '8.8', '36.1', '51.0', '166.1', '200.5']

const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined })
try {
  const page = await browser.newPage({
    locale: 'en-US',
    viewport: { width: 1440, height: 900 },
    reducedMotion: 'reduce',
  })
  page.setDefaultTimeout(20_000)
  const errors = []
  page.on('pageerror', (error) => errors.push(error.message))

  for (const lang of LANGS) {
    const response = await page.goto(`${SITE_URL}/?lang=${lang}`, { waitUntil: 'domcontentloaded' })
    assert.equal(response?.status(), 200, `${lang}: site answers 200`)
    assert.equal(await page.locator('html').getAttribute('lang'), lang, `${lang}: document language`)

    // The install and speed sections are deferred until they approach the
    // viewport; wait for the page to mount, then scroll their placeholders in.
    await page.waitForSelector('#install', { state: 'attached' })
    await page.evaluate(() => document.getElementById('install')?.scrollIntoView())
    const hermes = page.locator(`[data-hermes-install][data-hermes-lang="${lang}"]`)
    await hermes.waitFor({ state: 'visible' })
    await hermes.scrollIntoViewIfNeeded()
    assert.equal(await hermes.getAttribute('data-hermes-shot'), `console-overview-${lang}.png`, `${lang}: Hermes uses the localized screenshot`)
    assert.ok((await hermes.locator('[data-hermes-step]').count()) >= 3, `${lang}: Hermes renders all install steps`)
    assert.ok((await hermes.locator('[data-hermes-note]').innerText()).trim().length > 0, `${lang}: Hermes note is translated`)
    const codeBlocks = await hermes.locator('pre').allInnerTexts()
    assert.ok(codeBlocks.some((text) => text.includes('hermes') || text.includes('mcp-aio')), `${lang}: Hermes config and command are visible`)
    const image = hermes.locator('[data-hermes-screenshot] img').first()
    await image.scrollIntoViewIfNeeded()
    await image.waitFor({ state: 'visible' })
    await page.waitForFunction(
      (node) => node instanceof HTMLImageElement && node.complete && node.naturalWidth > 0,
      await image.elementHandle(),
    )

    await page.waitForSelector('#speed', { state: 'attached' })
    await page.evaluate(() => document.getElementById('speed')?.scrollIntoView())
    const charts = page.locator('[data-round526-charts]')
    await charts.waitFor({ state: 'visible' })
    await charts.scrollIntoViewIfNeeded()
    for (const id of ['groups', 'latency', 'effect']) {
      assert.equal(await charts.locator(`[data-r526-chart="${id}"]`).count(), 1, `${lang}: ${id} chart is rendered once`)
    }
    assert.equal(await charts.locator('[data-r526-group]').count(), 10, `${lang}: top ten tool groups render`)
    assert.equal(await charts.locator('[data-r526-latency]').count(), 3, `${lang}: three concurrency rows render`)
    const latencyText = await charts.locator('[data-r526-chart="latency"]').innerText()
    for (const value of LATENCY_VALUES) {
      assert.ok(latencyText.includes(value), `${lang}: latency chart shows ${value} ms`)
    }
    const effectText = await charts.locator('[data-r526-chart="effect"]').innerText()
    assert.ok(effectText.includes('66.7%'), `${lang}: baseline recommendation effect is shown`)
    assert.ok(effectText.includes('0.0%'), `${lang}: post-4x recommendation effect is shown`)
    const labels = await charts.locator('[role="img"]').evaluateAll((nodes) => nodes.map((node) => node.getAttribute('aria-label') ?? ''))
    assert.equal(labels.length, 3, `${lang}: three charts expose accessible labels`)
    assert.ok(labels.every((label) => label.trim().length > 0), `${lang}: chart aria-labels carry localized copy`)
    assert.ok((await charts.locator('[data-r526-source]').innerText()).trim().length > 0, `${lang}: chart source note is localized`)
    await page.waitForFunction(() => {
      const bar = document.querySelector('[data-r526-chart="groups"] [style*="transform"]')
      return bar instanceof HTMLElement && bar.style.transform === 'scaleX(1)'
    })
    assert.deepEqual(errors, [], `${lang}: no page errors`)
    console.log(`PASS site Hermes section and three charts in ${lang}`)
  }
  console.log('PASS real-browser Hermes section and R526 charts in all six languages')
} finally {
  await browser.close()
}
