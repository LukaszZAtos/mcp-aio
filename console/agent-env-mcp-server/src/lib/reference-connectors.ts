/**
 * Read-only live reference connectors (`web_fetch` `fx:`, `weather:`, `gh-raw:`
 * schemes and `GET /api/web/intel`).
 *
 * Every outbound HTTP call flows through `fetchGuarded` (SSRF pinned, size
 * capped, timeout bounded). Zero external npm dependencies.
 */
import { fetchGuarded, SsrfBlockedError, type SsrfOptions } from './ssrf.js'
import { runWithSsrfLocalTest } from './ssrf-test-hook.js'

export interface ReferenceConnectorOptions {
  timeoutMs: number
  userAgent: string
  allowLocal?: boolean
  transport?: SsrfOptions['transport']
  resolveHost?: SsrfOptions['resolveHost']
}

export type FxRateResult =
  | {
    ok: true
    mode: 'fx_rate'
    base: string
    target: string
    amount: number
    rate: number
    converted: number
    date: string | null
    sourceUrl: string
  }
  | { ok: false; mode: 'fx_rate'; sourceUrl?: string; error: string }

export type WeatherResult =
  | {
    ok: true
    mode: 'weather'
    location: string
    latitude: number
    longitude: number
    timezone: string | null
    sourceUrl: string
    current: {
      temperatureC: number | null
      feelsLikeC: number | null
      humidityPct: number | null
      precipitationMm: number | null
      windKmh: number | null
      weatherCode: number | null
      condition: string
    }
    daily: Array<{
      date: string
      minC: number | null
      maxC: number | null
      precipProbPct: number | null
    }>
  }
  | { ok: false; mode: 'weather'; sourceUrl?: string; error: string }

export type GithubRawResult =
  | {
    ok: true
    mode: 'github_raw'
    repo: string
    ref: string
    path: string
    sourceUrl: string
    bytes: number
    lines: number
    truncated: boolean
    content: string
  }
  | { ok: false; mode: 'github_raw'; sourceUrl?: string; error: string }

const CURRENCY_RE = /^[A-Z]{3}$/
const SAFE_SEGMENT_RE = /^[A-Za-z0-9._-]+$/
const MAX_FX_BYTES = 256 * 1024
const MAX_RAW_BYTES = 512 * 1024
const MAX_RAW_CHARS = 60_000

const WMO_CONDITIONS: Record<number, string> = {
  0: 'Clear sky',
  1: 'Mainly clear',
  2: 'Partly cloudy',
  3: 'Overcast',
  45: 'Fog',
  48: 'Rime fog',
  51: 'Light drizzle',
  53: 'Moderate drizzle',
  55: 'Dense drizzle',
  61: 'Slight rain',
  63: 'Moderate rain',
  65: 'Heavy rain',
  71: 'Slight snow',
  73: 'Moderate snow',
  75: 'Heavy snow',
  80: 'Slight rain showers',
  81: 'Moderate rain showers',
  82: 'Violent rain showers',
  95: 'Thunderstorm',
  96: 'Thunderstorm with hail',
  99: 'Severe thunderstorm with hail',
}

async function guardedGet(url: string, accept: string, maxBytes: number, options: ReferenceConnectorOptions) {
  const timeoutMs = Math.min(Math.max(options.timeoutMs, 500), 8_000)
  const run = () =>
    fetchGuarded(
      url,
      {
        method: 'GET',
        headers: { 'user-agent': options.userAgent, accept },
        timeoutMs,
        maxBytes,
      },
      {
        ...(options.transport ? { transport: options.transport } : {}),
        ...(options.resolveHost ? { resolveHost: options.resolveHost } : {}),
      },
    )
  return options.allowLocal ? await runWithSsrfLocalTest(run) : await run()
}

function formatError(err: unknown): string {
  if (err instanceof SsrfBlockedError) return `SSRF blocked: ${err.message}`
  return err instanceof Error ? err.message : String(err)
}

export async function fetchFxRate(rawSpec: string, options: ReferenceConnectorOptions): Promise<FxRateResult> {
  const cleaned = rawSpec.trim().replace(/\s+/g, '/')
  const parts = cleaned.split('/').filter(Boolean)
  let amount = 1
  let base = ''
  let target = ''
  if (parts.length === 2) {
    base = parts[0]!.toUpperCase()
    target = parts[1]!.toUpperCase()
  } else if (parts.length === 3) {
    amount = Number(parts[0])
    base = parts[1]!.toUpperCase()
    target = parts[2]!.toUpperCase()
  } else {
    return { ok: false, mode: 'fx_rate', error: 'Expected fx:<FROM>/<TO> or fx:<AMOUNT>/<FROM>/<TO> (e.g. fx:USD/PLN).' }
  }
  if (!Number.isFinite(amount) || amount <= 0 || !CURRENCY_RE.test(base) || !CURRENCY_RE.test(target)) {
    return { ok: false, mode: 'fx_rate', error: 'Invalid FX amount or 3-letter ISO currency code.' }
  }
  if (base === target) {
    return { ok: true, mode: 'fx_rate', base, target, amount, rate: 1, converted: amount, date: null, sourceUrl: 'local' }
  }
  const url = `https://api.frankfurter.dev/v1/latest?base=${base}&symbols=${target}`
  try {
    const res = await guardedGet(url, 'application/json', MAX_FX_BYTES, options)
    if (res.response.status < 200 || res.response.status >= 300) {
      return { ok: false, mode: 'fx_rate', sourceUrl: res.finalUrl, error: `FX API returned HTTP ${res.response.status}.` }
    }
    const data = JSON.parse(res.body.toString('utf8')) as { date?: string; rates?: Record<string, number> }
    const rate = data.rates?.[target]
    if (typeof rate !== 'number' || !Number.isFinite(rate)) {
      return { ok: false, mode: 'fx_rate', sourceUrl: res.finalUrl, error: `Rate ${base}/${target} not found.` }
    }
    return {
      ok: true,
      mode: 'fx_rate',
      base,
      target,
      amount,
      rate,
      converted: Math.round(amount * rate * 10_000) / 10_000,
      date: typeof data.date === 'string' ? data.date : null,
      sourceUrl: res.finalUrl,
    }
  } catch (err) {
    return { ok: false, mode: 'fx_rate', sourceUrl: url, error: formatError(err) }
  }
}

export async function fetchWeather(rawSpec: string, options: ReferenceConnectorOptions): Promise<WeatherResult> {
  const cleaned = rawSpec.trim()
  if (!cleaned) return { ok: false, mode: 'weather', error: 'Provide a city name or lat,lon coordinates after weather:.' }

  let location = cleaned
  let latitude: number
  let longitude: number
  const coordMatch = /^(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)$/.exec(cleaned)
  if (coordMatch) {
    latitude = Number(coordMatch[1])
    longitude = Number(coordMatch[2])
    if (latitude < -90 || latitude > 90 || longitude < -180 || longitude > 180) {
      return { ok: false, mode: 'weather', error: 'Coordinates out of range (lat -90..90, lon -180..180).' }
    }
    location = `${latitude},${longitude}`
  } else {
    const geoUrl = `https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(cleaned)}&count=1&language=en&format=json`
    try {
      const geoRes = await guardedGet(geoUrl, 'application/json', MAX_FX_BYTES, options)
      if (geoRes.response.status < 200 || geoRes.response.status >= 300) {
        return { ok: false, mode: 'weather', sourceUrl: geoRes.finalUrl, error: `Geocoding API returned HTTP ${geoRes.response.status}.` }
      }
      const geoData = JSON.parse(geoRes.body.toString('utf8')) as {
        results?: Array<{ name?: string; country?: string; latitude?: number; longitude?: number }>
      }
      const first = geoData.results?.[0]
      if (!first || typeof first.latitude !== 'number' || typeof first.longitude !== 'number') {
        return { ok: false, mode: 'weather', sourceUrl: geoRes.finalUrl, error: `Location "${cleaned}" not found.` }
      }
      latitude = first.latitude
      longitude = first.longitude
      location = first.country ? `${first.name}, ${first.country}` : (first.name ?? cleaned)
    } catch (err) {
      return { ok: false, mode: 'weather', sourceUrl: geoUrl, error: formatError(err) }
    }
  }

  const forecastUrl = `https://api.open-meteo.com/v1/forecast?latitude=${latitude}&longitude=${longitude}&current=temperature_2m,relative_humidity_2m,apparent_temperature,precipitation,weather_code,wind_speed_10m&daily=temperature_2m_max,temperature_2m_min,precipitation_probability_max&forecast_days=3&timezone=auto`
  try {
    const res = await guardedGet(forecastUrl, 'application/json', MAX_FX_BYTES, options)
    if (res.response.status < 200 || res.response.status >= 300) {
      return { ok: false, mode: 'weather', sourceUrl: res.finalUrl, error: `Weather API returned HTTP ${res.response.status}.` }
    }
    const data = JSON.parse(res.body.toString('utf8')) as {
      timezone?: string
      current?: Record<string, number>
      daily?: {
        time?: string[]
        temperature_2m_min?: number[]
        temperature_2m_max?: number[]
        precipitation_probability_max?: number[]
      }
    }
    const cur = data.current ?? {}
    const code = typeof cur.weather_code === 'number' ? cur.weather_code : null
    const dailyTimes = data.daily?.time ?? []
    const daily = dailyTimes.slice(0, 3).map((date, idx) => ({
      date,
      minC: typeof data.daily?.temperature_2m_min?.[idx] === 'number' ? data.daily!.temperature_2m_min![idx]! : null,
      maxC: typeof data.daily?.temperature_2m_max?.[idx] === 'number' ? data.daily!.temperature_2m_max![idx]! : null,
      precipProbPct: typeof data.daily?.precipitation_probability_max?.[idx] === 'number'
        ? data.daily!.precipitation_probability_max![idx]!
        : null,
    }))
    return {
      ok: true,
      mode: 'weather',
      location,
      latitude,
      longitude,
      timezone: typeof data.timezone === 'string' ? data.timezone : null,
      sourceUrl: res.finalUrl,
      current: {
        temperatureC: typeof cur.temperature_2m === 'number' ? cur.temperature_2m : null,
        feelsLikeC: typeof cur.apparent_temperature === 'number' ? cur.apparent_temperature : null,
        humidityPct: typeof cur.relative_humidity_2m === 'number' ? cur.relative_humidity_2m : null,
        precipitationMm: typeof cur.precipitation === 'number' ? cur.precipitation : null,
        windKmh: typeof cur.wind_speed_10m === 'number' ? cur.wind_speed_10m : null,
        weatherCode: code,
        condition: code !== null ? (WMO_CONDITIONS[code] ?? `WMO code ${code}`) : 'Unknown',
      },
      daily,
    }
  } catch (err) {
    return { ok: false, mode: 'weather', sourceUrl: forecastUrl, error: formatError(err) }
  }
}

export async function fetchGithubRawFile(
  rawSpec: string,
  options: ReferenceConnectorOptions,
): Promise<GithubRawResult> {
  const parts = rawSpec.trim().replace(/^\/+/, '').split('/')
  if (parts.length < 4) {
    return { ok: false, mode: 'github_raw', error: 'Expected gh-raw:<owner>/<repo>/<ref>/<path>.' }
  }
  const owner = parts[0]!
  const repo = parts[1]!
  const ref = parts[2]!
  const pathSegments = parts.slice(3)
  if (!SAFE_SEGMENT_RE.test(owner) || !SAFE_SEGMENT_RE.test(repo) || !SAFE_SEGMENT_RE.test(ref)) {
    return { ok: false, mode: 'github_raw', error: 'Invalid owner, repository, or ref name.' }
  }
  if (pathSegments.some((seg) => !seg || seg === '.' || seg === '..')) {
    return { ok: false, mode: 'github_raw', error: 'Path traversal or empty segment is not allowed in gh-raw:.' }
  }
  const encodedPath = pathSegments.map((s) => encodeURIComponent(s)).join('/')
  const relPath = pathSegments.join('/')
  const url = `https://raw.githubusercontent.com/${owner}/${repo}/${ref}/${encodedPath}`
  try {
    const res = await guardedGet(url, 'text/plain, */*;q=0.5', MAX_RAW_BYTES, options)
    if (res.response.status < 200 || res.response.status >= 300) {
      return { ok: false, mode: 'github_raw', sourceUrl: res.finalUrl, error: `GitHub raw returned HTTP ${res.response.status}.` }
    }
    const text = res.body.toString('utf8')
    const truncated = text.length > MAX_RAW_CHARS
    const content = truncated ? text.slice(0, MAX_RAW_CHARS) : text
    return {
      ok: true,
      mode: 'github_raw',
      repo: `${owner}/${repo}`,
      ref,
      path: relPath,
      sourceUrl: res.finalUrl,
      bytes: res.body.byteLength,
      lines: text ? text.split(/\r?\n/).length : 0,
      truncated,
      content,
    }
  } catch (err) {
    return { ok: false, mode: 'github_raw', sourceUrl: url, error: formatError(err) }
  }
}
