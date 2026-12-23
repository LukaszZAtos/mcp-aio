/**
 * Stage 26 tests: live FX (`fx:`), weather (`weather:`), and GitHub raw file
 * (`gh-raw:`) connectors dispatched through `research-feeds.ts`.
 *
 * Run from console/:
 *   npx tsx tests/reference-connectors.test.ts
 */
import assert from 'node:assert/strict'

import {
  fetchFxRate,
  fetchGithubRawFile,
  fetchWeather,
  type ReferenceConnectorOptions,
} from '../agent-env-mcp-server/src/lib/reference-connectors.js'
import { fetchWebIntel, isWebIntelTarget } from '../agent-env-mcp-server/src/lib/research-feeds.js'

type Responder = (url: URL) => { status: number; body: string }

function mockOpts(responder: Responder): ReferenceConnectorOptions {
  return {
    timeoutMs: 5_000,
    userAgent: 'mcp-aio-test/1.0',
    resolveHost: async () => [{ address: '93.184.216.34', family: 4 }],
    transport: async (url) => {
      const res = responder(url)
      const headers: Record<string, string> = { 'content-type': 'application/json' }
      return {
        status: res.status,
        statusText: res.status >= 200 && res.status < 300 ? 'OK' : 'Error',
        headers,
        body: Buffer.from(res.body, 'utf8'),
      }
    },
  }
}

async function run(): Promise<void> {
  assert.equal(isWebIntelTarget('fx:USD/PLN'), true)
  assert.equal(isWebIntelTarget('weather:Warsaw'), true)
  assert.equal(isWebIntelTarget('gh-raw:LukaszZAtos/mcp-aio/main/README.md'), true)

  // 1. FX
  const fx = await fetchFxRate(
    '250/EUR/USD',
    mockOpts(() => ({ status: 200, body: JSON.stringify({ date: '2026-12-23', rates: { USD: 1.08 } }) })),
  )
  assert.equal(fx.ok, true)
  if (fx.ok) {
    assert.equal(fx.converted, 270)
    assert.equal(fx.base, 'EUR')
    assert.equal(fx.target, 'USD')
  }
  assert.equal((await fetchFxRate('INVALID', mockOpts(() => ({ status: 200, body: '{}' })))).ok, false)

  // 2. Weather (2-step city geocode + forecast, and direct coords)
  const wCity = await fetchWebIntel(
    'weather:Warsaw',
    mockOpts((url) => {
      if (url.hostname.includes('geocoding-api')) {
        return { status: 200, body: JSON.stringify({ results: [{ name: 'Warsaw', country: 'Poland', latitude: 52.23, longitude: 21.01 }] }) }
      }
      return {
        status: 200,
        body: JSON.stringify({
          timezone: 'Europe/Warsaw',
          current: { temperature_2m: 2.5, apparent_temperature: -1, relative_humidity_2m: 80, precipitation: 0, wind_speed_10m: 12, weather_code: 2 },
          daily: { time: ['2026-12-23'], temperature_2m_min: [-2], temperature_2m_max: [4], precipitation_probability_max: [10] },
        }),
      }
    }),
  )
  assert.equal(wCity.ok, true)
  assert.equal(wCity.mode, 'weather')
  if (wCity.ok && wCity.mode === 'weather') {
    assert.equal(wCity.location, 'Warsaw, Poland')
    assert.equal(wCity.current.condition, 'Partly cloudy')
  }

  const wNotFound = await fetchWeather('NoSuchCityXYZ', mockOpts(() => ({ status: 200, body: JSON.stringify({}) })))
  assert.equal(wNotFound.ok, false)

  // 3. GitHub raw file + traversal guard
  const rawOk = await fetchGithubRawFile(
    'LukaszZAtos/mcp-aio/main/README.md',
    mockOpts(() => ({ status: 200, body: '# MCP-AIO\nHello\n' })),
  )
  assert.equal(rawOk.ok, true)
  if (rawOk.ok) {
    assert.equal(rawOk.repo, 'LukaszZAtos/mcp-aio')
    assert.equal(rawOk.lines, 3)
  }

  const rawTrav = await fetchGithubRawFile('a/b/main/../secret', mockOpts(() => ({ status: 200, body: '' })))
  assert.equal(rawTrav.ok, false)

  console.log('PASS reference-connectors tests (FX, weather geocode/forecast, gh-raw, traversal guard)')
}

await run()
