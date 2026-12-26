import { redactText } from './redact.js'

export interface SlaRoute {
  level1: string
  level2: string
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

function cleanLabel(value: unknown): string {
  if (typeof value !== 'string') return ''
  return redactText(value).replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, MAX_LABEL_CHARS)
}

/**
 * R528: parse AGENT_ENV_SLA_ROUTES. Accepted shape:
 *   { "platform": { "level1": "platform-oncall", "level2": "platform-lead" } }
 * A string value is shorthand for the level-1 target. The "default" key is
 * the fallback route when neither team nor on-call matches.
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
      if (level1) out[key] = { level1, level2: 'sla-lead' }
      continue
    }
    if (!rawValue || typeof rawValue !== 'object' || Array.isArray(rawValue)) continue
    const value = rawValue as Record<string, unknown>
    const level1 = cleanLabel(value.level1)
    const level2 = cleanLabel(value.level2) || 'sla-lead'
    if (level1) out[key] = { level1, level2 }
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
