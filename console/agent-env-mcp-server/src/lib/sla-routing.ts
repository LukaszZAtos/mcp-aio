import { redactText } from './redact.js'

export type SlaChannelType = 'webhook' | 'paging'

export interface SlaChannel {
  type: SlaChannelType
  url: string
  template?: string
}

export interface SlaQuietHours {
  /** UTC hour 0-23 when quiet hours start (inclusive). */
  startUtc: number
  /** UTC hour 0-23 when quiet hours end (exclusive). */
  endUtc: number
}

export interface SlaRoute {
  level1: string
  level2: string
  /** R529: outbound channels for escalation messages (webhook, paging). */
  channels: SlaChannel[]
  /** R529: webhook deliveries are suppressed inside these UTC hours; paging still fires. */
  quietHours: SlaQuietHours | null
}

export type SlaRouteMap = Record<string, SlaRoute>

export interface SlaRouteResolution {
  level1: string
  level2: string
  routedBy: 'team' | 'on-call' | 'default' | 'fallback'
  routeKey: string | null
}

const MAX_ROUTE_ENTRIES = 50
const MAX_LABEL_CHARS = 80
const MAX_CHANNELS = 5
const MAX_URL_CHARS = 1000
const MAX_TEMPLATE_CHARS = 500

function cleanLabel(value: unknown): string {
  if (typeof value !== 'string') return ''
  return redactText(value).replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, MAX_LABEL_CHARS)
}

function cleanHour(value: unknown): number | null {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0 && value <= 23 ? value : null
}

function parseQuietHours(raw: unknown): SlaQuietHours | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null
  const value = raw as Record<string, unknown>
  const startUtc = cleanHour(value.startUtc)
  const endUtc = cleanHour(value.endUtc)
  if (startUtc === null || endUtc === null || startUtc === endUtc) return null
  return { startUtc, endUtc }
}

function parseChannel(raw: unknown): SlaChannel | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null
  const value = raw as Record<string, unknown>
  if (value.type !== 'webhook' && value.type !== 'paging') return null
  if (typeof value.url !== 'string') return null
  const text = value.url.trim()
  if (!text || text.length > MAX_URL_CHARS) return null
  let parsed: URL
  try {
    parsed = new URL(text)
  } catch {
    return null
  }
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return null
  if (parsed.username || parsed.password) return null
  const template = typeof value.template === 'string'
    ? redactText(value.template).replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, MAX_TEMPLATE_CHARS)
    : ''
  return { type: value.type, url: text, ...(template ? { template } : {}) }
}

/**
 * R528/R529: parse AGENT_ENV_SLA_ROUTES. Accepted shape:
 *   {
 *     "platform": {
 *       "level1": "platform-oncall", "level2": "platform-lead",
 *       "channels": [{"type":"webhook","url":"https://...","template":"..."}],
 *       "quietHours": {"startUtc": 22, "endUtc": 6}
 *     }
 *   }
 * A string value is shorthand for the level-1 target. The "default" key is
 * the fallback route when neither team nor on-call matches. Channels are
 * capped, URLs validated, credentials refused and templates redacted/capped.
 */
export function parseSlaRoutes(raw: string | undefined): SlaRouteMap {
  const text = raw?.trim()
  if (!text) return {}
  let parsed: unknown
  try {
    parsed = JSON.parse(text)
  } catch {
    return {}
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {}
  const out: SlaRouteMap = {}
  for (const [rawKey, rawValue] of Object.entries(parsed as Record<string, unknown>).slice(0, MAX_ROUTE_ENTRIES)) {
    const key = cleanLabel(rawKey)
    if (!key) continue
    if (typeof rawValue === 'string') {
      const level1 = cleanLabel(rawValue)
      if (level1) out[key] = { level1, level2: 'sla-lead', channels: [], quietHours: null }
      continue
    }
    if (!rawValue || typeof rawValue !== 'object' || Array.isArray(rawValue)) continue
    const value = rawValue as Record<string, unknown>
    const level1 = cleanLabel(value.level1)
    const level2 = cleanLabel(value.level2) || 'sla-lead'
    if (!level1) continue
    const channels = Array.isArray(value.channels)
      ? value.channels.map(parseChannel).filter((channel): channel is SlaChannel => channel !== null).slice(0, MAX_CHANNELS)
      : []
    out[key] = { level1, level2, channels, quietHours: parseQuietHours(value.quietHours) }
  }
  return out
}

/** Pick the first route that matches the task team, then on-call, then default. */
export function resolveSlaRoute(
  task: { team?: string | null; onCall?: string | null; assignee?: string | null },
  routes: SlaRouteMap = {},
): SlaRouteResolution {
  const team = cleanLabel(task.team)
  const onCall = cleanLabel(task.onCall)
  const assignee = cleanLabel(task.assignee)
  let route: SlaRoute | undefined
  let routedBy: SlaRouteResolution['routedBy'] = 'fallback'
  let routeKey: string | null = null
  if (team && routes[team]) {
    route = routes[team]
    routedBy = 'team'
    routeKey = team
  } else if (onCall && routes[onCall]) {
    route = routes[onCall]
    routedBy = 'on-call'
    routeKey = onCall
  } else if (routes.default) {
    route = routes.default
    routedBy = 'default'
    routeKey = 'default'
  }
  return {
    level1: route?.level1 || onCall || team || assignee || 'oncall',
    level2: route?.level2 || 'sla-lead',
    routedBy,
    routeKey,
  }
}

/** Route entry for a resolved task: the matching key, or null for fallback. */
export function slaRouteFor(
  task: { team?: string | null; onCall?: string | null; assignee?: string | null },
  routes: SlaRouteMap,
): SlaRoute | null {
  const resolution = resolveSlaRoute(task, routes)
  if (resolution.routeKey) return routes[resolution.routeKey] ?? null
  return null
}

/** True when the UTC hour falls inside quiet hours; supports windows across midnight. */
export function isSlaQuietHour(quietHours: SlaQuietHours | null, nowMs: number): boolean {
  if (!quietHours) return false
  const hour = new Date(nowMs).getUTCHours()
  if (quietHours.startUtc < quietHours.endUtc) return hour >= quietHours.startUtc && hour < quietHours.endUtc
  return hour >= quietHours.startUtc || hour < quietHours.endUtc
}
