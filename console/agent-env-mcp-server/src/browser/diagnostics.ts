import type { BrowserConsoleEntry, BrowserNetworkEntry } from './cdp.js'
import { redactText } from '../lib/redact.js'
export type { BrowserConsoleEntry, BrowserNetworkEntry } from './cdp.js'
import { paginateItems, pageMeta } from '../lib/tool-results.js'

/**
 * R448 / T173: browser performance and network diagnostics.
 *
 * The page collectors below run inside the existing Chromium CDP session. All
 * analysis, redaction, filtering and pagination is pure so the tools stay
 * bounded and the offline tests can cover every branch without a live browser.
 */

export interface BrowserPerfElement {
  tag?: string
  id?: string
  className?: string
  text?: string
  selector?: string
  width?: number
  height?: number
}

export interface BrowserLcpEntry {
  startTime: number
  renderTime?: number
  size?: number
  url?: string
  element?: BrowserPerfElement | null
}

export interface BrowserLayoutShiftEntry {
  startTime: number
  value: number
}

export interface BrowserLongTaskEntry {
  startTime: number
  duration: number
  name?: string
}

export interface BrowserEventEntry {
  name: string
  startTime: number
  duration: number
  interactionId?: number | null
}

export interface BrowserRenderBlockingEntry {
  url: string
  initiatorType?: string
  startTime: number
  duration: number
  transferSize?: number
}

export interface BrowserPerformanceRaw {
  url: string
  title: string
  collectedAt: string
  viewport?: { width: number; height: number } | null
  navigation: {
    ttfbMs: number | null
    domContentLoadedMs: number | null
    loadEventEndMs: number | null
    transferBytes?: number
    decodedBodyBytes?: number
  } | null
  lcp: BrowserLcpEntry[]
  layoutShifts: BrowserLayoutShiftEntry[]
  cls?: number
  longTasks: BrowserLongTaskEntry[]
  events: BrowserEventEntry[]
  renderBlocking: BrowserRenderBlockingEntry[]
  resourceCount?: number
  resourceBytes?: number
}

export type PerformanceRating = 'good' | 'needs-improvement' | 'poor' | 'unknown'
export type InsightSeverity = 'good' | 'info' | 'warn' | 'critical'

export interface PerformanceInsight {
  id: string
  severity: InsightSeverity
  metric?: string
  title: string
  detail: string
  fix: string
  evidence?: string[]
}

export interface BrowserPerformanceReport {
  url: string
  title: string
  collected_at: string
  viewport: { width: number; height: number } | null
  metrics: {
    lcp_ms: number | null
    inp_ms: number | null
    cls: number | null
    ttfb_ms: number | null
    dom_content_loaded_ms: number | null
    load_ms: number | null
    long_task_count: number
    long_task_blocking_ms: number
    render_blocking_count: number
    resource_count: number
    resource_bytes: number
  }
  ratings: {
    lcp: PerformanceRating
    inp: PerformanceRating
    cls: PerformanceRating
    ttfb: PerformanceRating
  }
  largest_elements: Array<{
    start_ms: number
    size_px: number
    url: string
    element: {
      tag: string
      id: string
      class_name: string
      text: string
      selector: string
      width: number
      height: number
    } | null
  }>
  render_blocking: Array<{
    url: string
    initiator: string
    start_ms: number
    duration_ms: number
    size_bytes: number
  }>
  long_tasks: Array<{ start_ms: number; duration_ms: number; name: string }>
  insights: PerformanceInsight[]
}

const URL_PARAM_SECRET = /([?&](?:access_token|token|auth|authorization|api[_-]?key|apikey|key|secret|password|passwd|sig|signature|credential|x-amz-signature|private_token|id_token|refresh_token|session|sessionid|session_id|jwt|code|csrf|xsrf|csrftoken|x-csrf-token|cookie)=)([^&#\s"'\\]+)/gi
const COOKIE_LINE = /\b((?:set-)?cookie\s*[:=]\s*)([^\n\r]+)/gi
const KEY_VALUE_SECRET = /\b((?:access_token|token|auth|authorization|api[_-]?key|apikey|secret|password|passwd|credential|sessionid|session_id|jwt|cookie)\s*[:=]\s*)([^\s&;,"'\\]+)/gi

/** Redact tokens, query credentials and cookie values from a URL. */
export function redactBrowserUrl(url: string): string {
  if (!url) return url
  return redactText(url)
    // Keep the legacy browser-diagnostics shape expected by its callers.
    .replace(/\/\/[^/\s@:]+(?::\*\*\*)?@/g, '//[REDACTED]@')
    .replace(URL_PARAM_SECRET, '$1[REDACTED]')
    .replace(KEY_VALUE_SECRET, '$1[REDACTED]')
    .replace(COOKIE_LINE, '$1[REDACTED]')
}

/** Redact tokens, query credentials, cookie values and secrets from page text. */
export function redactBrowserText(text: string): string {
  if (!text) return text
  return redactText(text)
    .replace(URL_PARAM_SECRET, '$1[REDACTED]')
    .replace(KEY_VALUE_SECRET, '$1[REDACTED]')
    .replace(COOKIE_LINE, '$1[REDACTED]')
}

function cap(text: string, max: number): string {
  const clean = text.replace(/\s+/g, ' ').trim()
  return clean.length <= max ? clean : `${clean.slice(0, Math.max(1, max - 1))}…`
}

function round(value: number, digits = 0): number {
  const factor = 10 ** digits
  return Math.round(value * factor) / factor
}

function numeric(value: unknown, fallback = 0): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback
}

function stringOf(value: unknown): string {
  return typeof value === 'string' ? value : ''
}

function normalizeRaw(input: unknown): BrowserPerformanceRaw {
  const raw = (input && typeof input === 'object' ? input : {}) as Record<string, unknown>
  const nav = (raw.navigation && typeof raw.navigation === 'object' ? raw.navigation : null) as
    | Record<string, unknown>
    | null
  const array = <T>(value: unknown): T[] => (Array.isArray(value) ? (value as T[]) : [])
  return {
    url: stringOf(raw.url),
    title: stringOf(raw.title),
    collectedAt: stringOf(raw.collectedAt) || new Date(0).toISOString(),
    viewport:
      raw.viewport && typeof raw.viewport === 'object'
        ? {
            width: numeric((raw.viewport as Record<string, unknown>).width),
            height: numeric((raw.viewport as Record<string, unknown>).height),
          }
        : null,
    navigation: nav
      ? {
          ttfbMs: typeof nav.ttfbMs === 'number' ? nav.ttfbMs : null,
          domContentLoadedMs: typeof nav.domContentLoadedMs === 'number' ? nav.domContentLoadedMs : null,
          loadEventEndMs: typeof nav.loadEventEndMs === 'number' ? nav.loadEventEndMs : null,
          transferBytes: numeric(nav.transferBytes),
          decodedBodyBytes: numeric(nav.decodedBodyBytes),
        }
      : null,
    lcp: array<BrowserLcpEntry>(raw.lcp),
    layoutShifts: array<BrowserLayoutShiftEntry>(raw.layoutShifts),
    ...(typeof raw.cls === 'number' ? { cls: raw.cls } : {}),
    longTasks: array<BrowserLongTaskEntry>(raw.longTasks),
    events: array<BrowserEventEntry>(raw.events),
    renderBlocking: array<BrowserRenderBlockingEntry>(raw.renderBlocking),
    resourceCount: numeric(raw.resourceCount),
    resourceBytes: numeric(raw.resourceBytes),
  }
}

/** CLS as the largest session window (1 s gap, 5 s max window). */
export function computeCls(shifts: BrowserLayoutShiftEntry[]): number {
  const ordered = [...shifts]
    .filter((shift) => Number.isFinite(shift.startTime) && Number.isFinite(shift.value) && shift.value > 0)
    .sort((a, b) => a.startTime - b.startTime)
  let max = 0
  let windowStart = -1
  let windowPrev = -1
  let windowValue = 0
  for (const shift of ordered) {
    if (windowStart < 0 || shift.startTime - windowPrev > 1000 || shift.startTime - windowStart > 5000) {
      windowStart = shift.startTime
      windowPrev = shift.startTime
      windowValue = shift.value
    } else {
      windowPrev = shift.startTime
      windowValue += shift.value
    }
    if (windowValue > max) max = windowValue
  }
  return round(Math.min(1, max), 4)
}

/** Approximate INP: 98th percentile of interaction durations (max duration per interaction id). */
export function computeInp(events: BrowserEventEntry[]): number | null {
  if (!events.length) return null
  const byInteraction = new Map<string, number>()
  for (const event of events) {
    const duration = numeric(event.duration)
    if (duration <= 0) continue
    const key =
      typeof event.interactionId === 'number' && event.interactionId > 0
        ? `i:${event.interactionId}`
        : `e:${event.name}:${event.startTime}`
    byInteraction.set(key, Math.max(byInteraction.get(key) ?? 0, duration))
  }
  const durations = [...byInteraction.values()].sort((a, b) => a - b)
  if (!durations.length) return null
  const index = Math.max(0, Math.ceil(0.98 * durations.length) - 1)
  return round(durations[index] ?? 0)
}

export function rateLcp(ms: number | null): PerformanceRating {
  if (ms === null) return 'unknown'
  return ms <= 2500 ? 'good' : ms <= 4000 ? 'needs-improvement' : 'poor'
}

export function rateInp(ms: number | null): PerformanceRating {
  if (ms === null) return 'unknown'
  return ms <= 200 ? 'good' : ms <= 500 ? 'needs-improvement' : 'poor'
}

export function rateCls(cls: number | null): PerformanceRating {
  if (cls === null) return 'unknown'
  return cls <= 0.1 ? 'good' : cls <= 0.25 ? 'needs-improvement' : 'poor'
}

export function rateTtfb(ms: number | null): PerformanceRating {
  if (ms === null) return 'unknown'
  return ms <= 800 ? 'good' : ms <= 1800 ? 'needs-improvement' : 'poor'
}

function describeElement(element: BrowserPerfElement | null | undefined): string {
  if (!element) return 'unknown element'
  const tag = cap(stringOf(element.tag).toLowerCase() || 'element', 30)
  const id = cap(stringOf(element.id), 40)
  const text = cap(redactBrowserText(stringOf(element.text)), 80)
  const selector = cap(stringOf(element.selector), 120)
  const parts = [tag, id ? `#${id}` : '', text ? `"${text}"` : '', selector ? `(${selector})` : ''].filter(Boolean)
  return cap(parts.join(' '), 220)
}

/**
 * Turn the raw page measurements into a bounded report with actionable
 * insights. Every insight names what to fix. The full raw trace is not in the
 * report: the tool stores it in the artifact store and returns its id.
 */
export function analyzeBrowserPerformance(
  input: unknown,
  options?: { detail?: 'compact' | 'full' },
): BrowserPerformanceReport {
  const raw = normalizeRaw(input)
  const detail = options?.detail === 'full' ? 'full' : 'compact'
  const entryLimit = detail === 'full' ? 10 : 5
  const lcpEntries = [...raw.lcp].sort((a, b) => numeric(a.startTime) - numeric(b.startTime))
  const lastLcp = lcpEntries.at(-1) ?? null
  const lcpMs =
    lastLcp !== null
      ? round(Math.max(0, numeric(lastLcp.renderTime, numeric(lastLcp.startTime))))
      : raw.navigation?.loadEventEndMs != null
        ? null
        : null
  const clsFromShifts = raw.layoutShifts.length ? computeCls(raw.layoutShifts) : null
  const cls = clsFromShifts !== null ? clsFromShifts : typeof raw.cls === 'number' ? round(raw.cls, 4) : null
  const inpMs = computeInp(raw.events)
  const ttfbMs = raw.navigation?.ttfbMs != null ? round(Math.max(0, raw.navigation.ttfbMs)) : null
  const longTasks = [...raw.longTasks]
    .filter((task) => Number.isFinite(numeric(task.duration)))
    .sort((a, b) => numeric(b.duration) - numeric(a.duration))
  const longTaskBlockingMs = round(longTasks.reduce((sum, task) => sum + Math.max(0, numeric(task.duration) - 50), 0))
  const renderBlocking = [...raw.renderBlocking].sort((a, b) => numeric(b.duration) - numeric(a.duration))

  const ratings = {
    lcp: rateLcp(lcpMs),
    inp: rateInp(inpMs),
    cls: rateCls(cls),
    ttfb: rateTtfb(ttfbMs),
  }

  const largestElements = [...lcpEntries]
    .sort((a, b) => numeric(b.size) - numeric(a.size))
    .slice(0, entryLimit)
    .map((entry) => ({
      start_ms: round(numeric(entry.startTime)),
      size_px: round(numeric(entry.size)),
      url: cap(redactBrowserUrl(stringOf(entry.url)), 300),
      element: entry.element
        ? {
            tag: cap(stringOf(entry.element.tag).toLowerCase(), 40),
            id: cap(stringOf(entry.element.id), 80),
            class_name: cap(stringOf(entry.element.className), 160),
            text: cap(redactBrowserText(stringOf(entry.element.text)), 160),
            selector: cap(stringOf(entry.element.selector), 200),
            width: round(numeric(entry.element.width)),
            height: round(numeric(entry.element.height)),
          }
        : null,
    }))

  const insights: PerformanceInsight[] = []
  const addInsight = (insight: PerformanceInsight) => {
    if (insights.length < 12) insights.push(insight)
  }

  if (lcpMs !== null && lcpMs > 2500) {
    const elementText = describeElement(lastLcp?.element)
    const imageUrl = cap(redactBrowserUrl(stringOf(lastLcp?.url)), 240)
    addInsight({
      id: 'lcp',
      severity: lcpMs > 4000 ? 'critical' : 'warn',
      metric: 'LCP',
      title: `Largest Contentful Paint is ${lcpMs} ms (${ratings.lcp})`,
      detail: `The largest element loaded at ${lcpMs} ms against the 2500 ms good limit: ${elementText}${imageUrl ? ` from ${imageUrl}` : ''}.`,
      fix: /img|image|picture|video/i.test(stringOf(lastLcp?.element?.tag)) || imageUrl
        ? 'Preload the LCP image with fetchpriority="high", serve it compressed at rendered size, and do not lazy-load above-the-fold images.'
        : 'Reduce server render time, inline critical CSS for first paint, and defer or remove scripts and styles that block the main thread before the largest element paints.',
      evidence: [
        `largest element: ${elementText}`,
        ...(imageUrl ? [`resource: ${imageUrl}`] : []),
        ...(ttfbMs !== null ? [`TTFB: ${ttfbMs} ms`] : []),
      ],
    })
  }

  if (cls !== null && cls > 0.1) {
    const worstShift = [...raw.layoutShifts].sort((a, b) => numeric(b.value) - numeric(a.value))[0]
    addInsight({
      id: 'cls',
      severity: cls > 0.25 ? 'critical' : 'warn',
      metric: 'CLS',
      title: `Cumulative Layout Shift is ${cls} (${ratings.cls})`,
      detail: `Layout moved by ${cls} against the 0.1 good limit across ${raw.layoutShifts.length} shift(s)${worstShift ? `; the largest single shift was ${round(numeric(worstShift.value), 4)}` : ''}.`,
      fix: 'Set width/height or aspect-ratio on images, videos and iframes, reserve space for ads and dynamic content, and animate only transform and opacity.',
      evidence: raw.layoutShifts
        .slice(-5)
        .map((shift) => `shift at ${round(numeric(shift.startTime))} ms: ${round(numeric(shift.value), 4)}`),
    })
  }

  if (inpMs !== null && inpMs > 200) {
    addInsight({
      id: 'inp',
      severity: inpMs > 500 ? 'critical' : 'warn',
      metric: 'INP',
      title: `Interaction latency is about ${inpMs} ms (${ratings.inp})`,
      detail: `The 98th percentile of ${raw.events.length} event timing sample(s) is ${inpMs} ms against the 200 ms good limit.`,
      fix: 'Break long event handlers into smaller tasks, yield to the main thread with scheduler.yield or setTimeout, defer non-critical JavaScript and remove unused third-party scripts.',
      evidence: raw.events
        .slice()
        .sort((a, b) => numeric(b.duration) - numeric(a.duration))
        .slice(0, 5)
        .map((event) => `${cap(stringOf(event.name) || 'event', 40)}: ${round(numeric(event.duration))} ms`),
    })
  }

  if (ttfbMs !== null && ttfbMs > 800) {
    addInsight({
      id: 'ttfb',
      severity: ttfbMs > 1800 ? 'critical' : 'warn',
      metric: 'TTFB',
      title: `Time to First Byte is ${ttfbMs} ms (${ratings.ttfb})`,
      detail: `The server answered in ${ttfbMs} ms against the 800 ms good limit.`,
      fix: 'Cache the HTML at the edge or CDN, remove redirects, and speed up server rendering and slow database queries before the first byte.',
      evidence: [
        `TTFB: ${ttfbMs} ms`,
        ...(raw.navigation?.domContentLoadedMs != null
          ? [`DOMContentLoaded: ${round(raw.navigation.domContentLoadedMs)} ms`]
          : []),
      ],
    })
  }

  if (renderBlocking.length > 0) {
    addInsight({
      id: 'render-blocking',
      severity: renderBlocking.length >= 3 ? 'critical' : 'warn',
      title: `${renderBlocking.length} render-blocking resource(s) delay first paint`,
      detail: `Stylesheets and scripts blocked rendering${renderBlocking[0] ? `; the slowest took ${round(numeric(renderBlocking[0].duration))} ms` : ''}.`,
      fix: 'Inline critical CSS, load non-critical styles with media or print, and add async or defer to scripts in the document head.',
      evidence: renderBlocking.slice(0, 5).map((resource) => {
        const url = cap(redactBrowserUrl(stringOf(resource.url)), 220)
        return `${url} (${round(numeric(resource.duration))} ms, ${round(numeric(resource.transferSize))} bytes)`
      }),
    })
  }

  if (longTasks.length > 0) {
    const maxTask = round(numeric(longTasks[0]?.duration))
    addInsight({
      id: 'long-tasks',
      severity: maxTask >= 250 || longTaskBlockingMs >= 500 ? 'critical' : 'warn',
      title: `${longTasks.length} long task(s) blocked the main thread`,
      detail: `The longest task took ${maxTask} ms; tasks over 50 ms add up to ${longTaskBlockingMs} ms of blocking time.`,
      fix: 'Split large scripts and JSON parsing, move work to a Web Worker, defer non-critical third-party code and yield between chunks of work.',
      evidence: longTasks
        .slice(0, 5)
        .map((task) => `${round(numeric(task.duration))} ms at ${round(numeric(task.startTime))} ms${task.name ? ` (${cap(stringOf(task.name), 60)})` : ''}`),
    })
  }

  if (lastLcp) {
    const elementText = describeElement(lastLcp.element)
    const imageUrl = cap(redactBrowserUrl(stringOf(lastLcp.url)), 240)
    addInsight({
      id: 'largest-element',
      severity: 'info',
      metric: 'LCP',
      title: 'Largest content element recorded',
      detail: `The largest element was ${elementText}${imageUrl ? ` from ${imageUrl}` : ''} at ${lcpMs ?? round(numeric(lastLcp.startTime))} ms.`,
      fix: 'Keep this element fast: preload it if it is an image, reserve its dimensions, and avoid lazy-loading or shifting it during load.',
      evidence: [
        `size: ${round(numeric(lastLcp.size))} px`,
        ...(lastLcp.element?.width || lastLcp.element?.height
          ? [`box: ${round(numeric(lastLcp.element?.width))}x${round(numeric(lastLcp.element?.height))}`]
          : []),
      ],
    })
  }

  const hasProblem = insights.some((insight) => insight.severity === 'warn' || insight.severity === 'critical')
  if (!hasProblem && (lcpMs !== null || inpMs !== null || cls !== null || ttfbMs !== null)) {
    addInsight({
      id: 'core-web-vitals',
      severity: 'good',
      title: 'Core Web Vitals are in the good range',
      detail: `Measured LCP ${lcpMs ?? 'n/a'} ms, INP ${inpMs ?? 'n/a'} ms, CLS ${cls ?? 'n/a'} and TTFB ${ttfbMs ?? 'n/a'} ms.`,
      fix: 'No fix is needed now; re-run after deploys and compare against the saved raw trace artifact.',
    })
  }
  if (lcpMs === null && cls === null && inpMs === null && ttfbMs === null) {
    addInsight({
      id: 'missing-metrics',
      severity: 'warn',
      title: 'No page performance metrics were captured',
      detail: 'The session has no navigation timing, LCP, CLS or interaction entries yet.',
      fix: 'Call browser_performance with reload=true on the attached session, or start a fresh session with browser_session_start so the observers capture metrics from the first load.',
    })
  }

  const cappedInsights = insights.slice(0, 12).map((insight) => ({
    ...insight,
    title: cap(insight.title, 180),
    detail: cap(insight.detail, 500),
    fix: cap(insight.fix, 400),
    ...(insight.evidence ? { evidence: insight.evidence.slice(0, 5).map((line) => cap(line, 300)) } : {}),
  }))

  return {
    url: cap(redactBrowserUrl(raw.url), 500),
    title: cap(redactBrowserText(raw.title), 200),
    collected_at: raw.collectedAt,
    viewport: raw.viewport ?? null,
    metrics: {
      lcp_ms: lcpMs,
      inp_ms: inpMs,
      cls,
      ttfb_ms: ttfbMs,
      dom_content_loaded_ms:
        raw.navigation?.domContentLoadedMs != null ? round(Math.max(0, raw.navigation.domContentLoadedMs)) : null,
      load_ms: raw.navigation?.loadEventEndMs != null ? round(Math.max(0, raw.navigation.loadEventEndMs)) : null,
      long_task_count: raw.longTasks.length,
      long_task_blocking_ms: longTaskBlockingMs,
      render_blocking_count: raw.renderBlocking.length,
      resource_count: round(numeric(raw.resourceCount)),
      resource_bytes: round(numeric(raw.resourceBytes)),
    },
    ratings,
    largest_elements: largestElements,
    render_blocking: renderBlocking.slice(0, entryLimit).map((resource) => ({
      url: cap(redactBrowserUrl(stringOf(resource.url)), 300),
      initiator: cap(stringOf(resource.initiatorType), 40),
      start_ms: round(numeric(resource.startTime)),
      duration_ms: round(numeric(resource.duration)),
      size_bytes: round(numeric(resource.transferSize)),
    })),
    long_tasks: longTasks.slice(0, entryLimit).map((task) => ({
      start_ms: round(numeric(task.startTime)),
      duration_ms: round(numeric(task.duration)),
      name: cap(stringOf(task.name), 80),
    })),
    insights: cappedInsights,
  }
}

export interface BrowserNetworkRow {
  id: string
  method: string
  url: string
  type: string
  status: number | null
  status_text: string | null
  mime_type: string | null
  size_bytes: number
  duration_ms: number | null
  failed: boolean
  error: string | null
  started_at: string
}

export interface BrowserConsoleRow {
  id: string
  level: string
  source: string
  text: string
  timestamp: string
}

export function toBrowserNetworkRow(entry: BrowserNetworkEntry): BrowserNetworkRow {
  return {
    id: cap(stringOf(entry.requestId), 80),
    method: cap(stringOf(entry.method).toUpperCase() || 'GET', 16),
    url: cap(redactBrowserUrl(stringOf(entry.url)), 500),
    type: cap(stringOf(entry.resourceType) || 'Other', 40),
    status: typeof entry.status === 'number' ? entry.status : null,
    status_text: entry.statusText ? cap(redactBrowserText(entry.statusText), 80) : null,
    mime_type: entry.mimeType ? cap(entry.mimeType, 80) : null,
    size_bytes: round(Math.max(0, numeric(entry.encodedBytes))),
    duration_ms: entry.durationMs != null ? round(Math.max(0, numeric(entry.durationMs))) : null,
    failed: Boolean(entry.failed || (entry.status !== null && entry.status >= 400)),
    error: entry.errorText ? cap(redactBrowserText(entry.errorText), 200) : null,
    started_at: stringOf(entry.startedAt),
  }
}

export function toBrowserConsoleRow(entry: BrowserConsoleEntry): BrowserConsoleRow {
  return {
    id: cap(stringOf(entry.id), 80),
    level: cap(stringOf(entry.level) || 'log', 16),
    source: cap(stringOf(entry.source) || 'browser', 80),
    text: cap(redactBrowserText(stringOf(entry.text)), 600),
    timestamp: stringOf(entry.timestamp),
  }
}

export interface BrowserNetworkPageInput {
  kind: 'requests' | 'console'
  requests: BrowserNetworkEntry[]
  console: BrowserConsoleEntry[]
  filter?: string
  level?: string
  failedOnly?: boolean
  limit: number
  offset: number
}

export interface BrowserNetworkPageResult {
  kind: 'requests' | 'console'
  counts: {
    requests: number
    request_failures: number
    console: number
    console_errors: number
  }
  filters: { filter: string | null; level: string; failedOnly: boolean }
  total: number
  limit: number
  offset: number
  returned: number
  nextCursor: string | null
  pagination: Record<string, unknown>
  requests?: BrowserNetworkRow[]
  console?: BrowserConsoleRow[]
}

/** Filter, redact and paginate one kind of browser diagnostics. Never unbounded. */
export function buildBrowserNetworkPage(input: BrowserNetworkPageInput): BrowserNetworkPageResult {
  const kind = input.kind === 'console' ? 'console' : 'requests'
  const filter = (input.filter ?? '').trim()
  const needle = filter.toLowerCase()
  const level = (input.level ?? 'all').toLowerCase()
  const failedOnly = Boolean(input.failedOnly)
  const limit = Math.max(1, Math.min(200, Math.floor(input.limit)))
  const offset = Math.max(0, Math.floor(input.offset))
  const counts = {
    requests: input.requests.length,
    request_failures: input.requests.filter((entry) => entry.failed || (entry.status !== null && entry.status >= 400)).length,
    console: input.console.length,
    console_errors: input.console.filter((entry) => entry.level === 'error').length,
  }
  const window = { offset, limit }

  if (kind === 'requests') {
    const filtered = input.requests
      .map(toBrowserNetworkRow)
      .filter((row) => !failedOnly || row.failed)
      .filter((row) => {
        if (!needle) return true
        return [row.method, row.url, row.type, String(row.status ?? ''), row.status_text ?? '', row.error ?? '']
          .join(' ')
          .toLowerCase()
          .includes(needle)
      })
    const page = paginateItems(filtered, window)
    return {
      kind,
      counts,
      filters: { filter: filter || null, level, failedOnly },
      total: page.total,
      limit: page.limit,
      offset: page.offset,
      returned: page.returned,
      nextCursor: page.nextCursor,
      pagination: (pageMeta(page).pagination as Record<string, unknown>) ?? {},
      requests: page.items,
    }
  }

  const filtered = input.console
    .map(toBrowserConsoleRow)
    .filter((row) => level === 'all' || row.level === level)
    .filter((row) => {
      if (!needle) return true
      return [row.level, row.source, row.text, row.timestamp].join(' ').toLowerCase().includes(needle)
    })
  const page = paginateItems(filtered, window)
  return {
    kind,
    counts,
    filters: { filter: filter || null, level, failedOnly },
    total: page.total,
    limit: page.limit,
    offset: page.offset,
    returned: page.returned,
    nextCursor: page.nextCursor,
    pagination: (pageMeta(page).pagination as Record<string, unknown>) ?? {},
    console: page.items,
  }
}

/**
 * Installed with Page.addScriptToEvaluateOnNewDocument before the first
 * navigation, so observers see LCP, shifts and events from the first load.
 */
export const BROWSER_PERF_INIT_SCRIPT = `(() => {
  if (window.__mcpVitals) return;
  const store = { lcp: [], shifts: [], cls: 0, longTasks: [], events: [], renderBlocking: [], resourceCount: 0, resourceBytes: 0, startedAt: Date.now() };
  window.__mcpVitals = store;
  const MAX = 200;
  const push = (arr, item) => { arr.push(item); if (arr.length > MAX) arr.splice(0, arr.length - MAX); };
  const describe = (el) => {
    if (!el || el.nodeType !== 1) return null;
    const rect = el.getBoundingClientRect ? el.getBoundingClientRect() : { width: 0, height: 0 };
    const text = (el.innerText || el.textContent || '').replace(/\\s+/g, ' ').trim().slice(0, 160);
    const id = el.id ? '#' + el.id : '';
    const cls = el.className && typeof el.className === 'string' ? '.' + el.className.trim().split(/\\s+/).slice(0, 3).join('.') : '';
    return {
      tag: el.tagName ? el.tagName.toLowerCase() : 'element',
      id: el.id || '',
      className: typeof el.className === 'string' ? el.className.slice(0, 120) : '',
      text,
      selector: (el.tagName ? el.tagName.toLowerCase() : 'element') + id + cls,
      width: Math.round(rect.width || 0),
      height: Math.round(rect.height || 0),
    };
  };
  const observe = (type, opts, handle) => {
    try {
      const obs = new PerformanceObserver((list) => { for (const entry of list.getEntries()) handle(entry); });
      obs.observe(Object.assign({ type, buffered: true }, opts || {}));
    } catch (_) {}
  };
  observe('largest-contentful-paint', {}, (entry) => {
    push(store.lcp, {
      startTime: Math.round(entry.startTime),
      renderTime: Math.round(entry.renderTime || entry.loadTime || entry.startTime),
      size: Math.round(entry.size || 0),
      url: entry.url || '',
      element: describe(entry.element),
    });
  });
  observe('layout-shift', {}, (entry) => {
    if (entry.hadRecentInput) return;
    push(store.shifts, { startTime: Math.round(entry.startTime), value: Number(entry.value) || 0 });
    store.cls = Math.min(1, store.cls + (Number(entry.value) || 0));
  });
  observe('longtask', {}, (entry) => {
    push(store.longTasks, { startTime: Math.round(entry.startTime), duration: Math.round(entry.duration), name: entry.name || '' });
  });
  observe('event', { durationThreshold: 16 }, (entry) => {
    if (!entry.name) return;
    push(store.events, {
      name: entry.name,
      startTime: Math.round(entry.startTime),
      duration: Math.round(entry.duration),
      interactionId: typeof entry.interactionId === 'number' ? entry.interactionId : null,
    });
  });
  observe('resource', {}, (entry) => {
    store.resourceCount += 1;
    store.resourceBytes += Number(entry.transferSize) || 0;
    if (entry.renderBlockingStatus === 'blocking') {
      push(store.renderBlocking, {
        url: entry.name || '',
        initiatorType: entry.initiatorType || '',
        startTime: Math.round(entry.startTime),
        duration: Math.round(entry.duration),
        transferSize: Math.round(Number(entry.transferSize) || 0),
      });
    }
  });
})();`

/**
 * Runs in the page during browser_performance. If a session predates the init
 * script it collects a short buffered sample with one-shot observers.
 */
export const BROWSER_PERF_COLLECT_EXPRESSION = `(async () => {
  const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  let store = window.__mcpVitals;
  if (!store) {
    store = { lcp: [], shifts: [], cls: 0, longTasks: [], events: [], renderBlocking: [], resourceCount: 0, resourceBytes: 0 };
    const push = (arr, item) => { arr.push(item); if (arr.length > 200) arr.splice(0, arr.length - 200); };
    const describe = (el) => {
      if (!el || el.nodeType !== 1) return null;
      const rect = el.getBoundingClientRect ? el.getBoundingClientRect() : { width: 0, height: 0 };
      const text = (el.innerText || el.textContent || '').replace(/\\s+/g, ' ').trim().slice(0, 160);
      const id = el.id ? '#' + el.id : '';
      const cls = el.className && typeof el.className === 'string' ? '.' + el.className.trim().split(/\\s+/).slice(0, 3).join('.') : '';
      return { tag: el.tagName ? el.tagName.toLowerCase() : 'element', id: el.id || '', className: typeof el.className === 'string' ? el.className.slice(0, 120) : '', text, selector: (el.tagName ? el.tagName.toLowerCase() : 'element') + id + cls, width: Math.round(rect.width || 0), height: Math.round(rect.height || 0) };
    };
    const observe = (type, opts, handle) => {
      try {
        const obs = new PerformanceObserver((list) => { for (const entry of list.getEntries()) handle(entry); });
        obs.observe(Object.assign({ type, buffered: true }, opts || {}));
        setTimeout(() => { try { obs.disconnect(); } catch (_) {} }, 200);
      } catch (_) {}
    };
    observe('largest-contentful-paint', {}, (entry) => push(store.lcp, { startTime: Math.round(entry.startTime), renderTime: Math.round(entry.renderTime || entry.loadTime || entry.startTime), size: Math.round(entry.size || 0), url: entry.url || '', element: describe(entry.element) }));
    observe('layout-shift', {}, (entry) => { if (entry.hadRecentInput) return; push(store.shifts, { startTime: Math.round(entry.startTime), value: Number(entry.value) || 0 }); store.cls = Math.min(1, store.cls + (Number(entry.value) || 0)); });
    observe('longtask', {}, (entry) => push(store.longTasks, { startTime: Math.round(entry.startTime), duration: Math.round(entry.duration), name: entry.name || '' }));
    observe('event', { durationThreshold: 16 }, (entry) => { if (!entry.name) return; push(store.events, { name: entry.name, startTime: Math.round(entry.startTime), duration: Math.round(entry.duration), interactionId: typeof entry.interactionId === 'number' ? entry.interactionId : null }); });
    observe('resource', {}, (entry) => { store.resourceCount += 1; store.resourceBytes += Number(entry.transferSize) || 0; if (entry.renderBlockingStatus === 'blocking') push(store.renderBlocking, { url: entry.name || '', initiatorType: entry.initiatorType || '', startTime: Math.round(entry.startTime), duration: Math.round(entry.duration), transferSize: Math.round(Number(entry.transferSize) || 0) }); });
    await sleep(160);
  }
  const nav = performance.getEntriesByType('navigation')[0];
  return JSON.stringify({
    url: location.href,
    title: document.title,
    collectedAt: new Date().toISOString(),
    viewport: { width: window.innerWidth, height: window.innerHeight },
    navigation: nav ? {
      ttfbMs: Math.max(0, Math.round(nav.responseStart - nav.startTime)),
      domContentLoadedMs: Math.round(nav.domContentLoadedEventEnd),
      loadEventEndMs: nav.loadEventEnd > 0 ? Math.round(nav.loadEventEnd) : null,
      transferBytes: Math.round(nav.transferSize || 0),
      decodedBodyBytes: Math.round(nav.decodedBodySize || 0),
    } : null,
    lcp: store.lcp.slice(-20),
    layoutShifts: store.shifts.slice(-200),
    cls: store.cls,
    longTasks: store.longTasks.slice(-100),
    events: store.events.slice(-100),
    renderBlocking: store.renderBlocking.slice(-50),
    resourceCount: Math.round(store.resourceCount || 0),
    resourceBytes: Math.round(store.resourceBytes || 0),
  });
})()`
