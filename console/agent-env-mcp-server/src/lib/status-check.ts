/**
 * Read-only live cloud & developer service status checker (`web_fetch` `status:`
 * scheme and `GET /api/web/intel?target=status:...`).
 *
 * Uses official Atlassian Statuspage v2 JSON summaries via `fetchGuarded`
 * (SSRF pinned, 1 MiB cap, ≤ 6 s timeout). Zero external npm dependencies.
 */
import { fetchGuarded, SsrfBlockedError, type SsrfOptions } from './ssrf.js'
import { runWithSsrfLocalTest } from './ssrf-test-hook.js'

export interface StatusCheckOptions {
  timeoutMs: number
  userAgent: string
  allowLocal?: boolean
  transport?: SsrfOptions['transport']
  resolveHost?: SsrfOptions['resolveHost']
}

export interface DegradedComponent {
  name: string
  status: string
}

export interface ActiveIncident {
  name: string
  status: string
  impact: string
  updatedAt: string | null
  shortlink: string | null
}

export interface ServiceStatusSuccess {
  ok: true
  mode: 'service_status'
  service: string
  sourceUrl: string
  pageName: string | null
  indicator: string
  description: string | null
  updatedAt: string | null
  degradedComponents: DegradedComponent[]
  activeIncidents: ActiveIncident[]
}

export interface ServiceStatusFailure {
  ok: false
  mode: 'service_status'
  sourceUrl?: string
  error: string
}

export type ServiceStatusResult = ServiceStatusSuccess | ServiceStatusFailure

export const STATUSPAGE_ALIASES: Record<string, string> = {
  github: 'https://www.githubstatus.com/api/v2/summary.json',
  cloudflare: 'https://www.cloudflarestatus.com/api/v2/summary.json',
  openai: 'https://status.openai.com/api/v2/summary.json',
  anthropic: 'https://status.anthropic.com/api/v2/summary.json',
  vercel: 'https://www.vercel-status.com/api/v2/summary.json',
  npm: 'https://status.npmjs.org/api/v2/summary.json',
  discord: 'https://discordstatus.com/api/v2/summary.json',
  linear: 'https://linearstatus.com/api/v2/summary.json',
  supabase: 'https://status.supabase.com/api/v2/summary.json',
  datadog: 'https://status.datadoghq.com/api/v2/summary.json',
  netlify: 'https://www.netlifystatus.com/api/v2/summary.json',
  sentry: 'https://status.sentry.io/api/v2/summary.json',
}

const MAX_STATUS_BYTES = 1 * 1024 * 1024

function resolveStatusUrl(raw: string): { service: string; url: string } | null {
  const cleaned = raw.trim()
  if (!cleaned) return null
  const lower = cleaned.toLowerCase()
  if (STATUSPAGE_ALIASES[lower]) {
    return { service: lower, url: STATUSPAGE_ALIASES[lower]! }
  }
  if (/^https?:\/\//i.test(cleaned)) {
    try {
      const u = new URL(cleaned)
      if (u.protocol !== 'http:' && u.protocol !== 'https:') return null
      if (!u.pathname.endsWith('.json')) {
        u.pathname = `${u.pathname.replace(/\/+$/, '')}/api/v2/summary.json`
      }
      return { service: u.hostname, url: u.toString() }
    } catch {
      return null
    }
  }
  return null
}

export async function checkServiceStatus(
  rawTarget: string,
  options: StatusCheckOptions,
): Promise<ServiceStatusResult> {
  const resolved = resolveStatusUrl(rawTarget)
  if (!resolved) {
    return {
      ok: false,
      mode: 'service_status',
      error: `Unknown status service "${rawTarget.trim()}". Use a known alias (${Object.keys(STATUSPAGE_ALIASES).join(', ')}) or an https:// Statuspage URL.`,
    }
  }

  try {
    const timeoutMs = Math.min(Math.max(options.timeoutMs, 500), 6_000)
    const run = () =>
      fetchGuarded(
        resolved.url,
        {
          method: 'GET',
          headers: {
            'user-agent': options.userAgent,
            accept: 'application/json',
          },
          timeoutMs,
          maxBytes: MAX_STATUS_BYTES,
        },
        {
          ...(options.transport ? { transport: options.transport } : {}),
          ...(options.resolveHost ? { resolveHost: options.resolveHost } : {}),
        },
      )
    const res = options.allowLocal ? await runWithSsrfLocalTest(run) : await run()
    if (res.response.status < 200 || res.response.status >= 300) {
      return {
        ok: false,
        mode: 'service_status',
        sourceUrl: res.finalUrl,
        error: `Status endpoint returned HTTP ${res.response.status}.`,
      }
    }
    const data = JSON.parse(res.body.toString('utf8')) as {
      page?: { name?: string; updated_at?: string }
      status?: { indicator?: string; description?: string }
      components?: Array<{ name?: string; status?: string }>
      incidents?: Array<{ name?: string; status?: string; impact?: string; updated_at?: string; shortlink?: string }>
    }

    const degradedComponents: DegradedComponent[] = (data.components ?? [])
      .filter((c) => typeof c.name === 'string' && typeof c.status === 'string' && c.status !== 'operational')
      .map((c) => ({ name: c.name!, status: c.status! }))
      .slice(0, 25)

    const activeIncidents: ActiveIncident[] = (data.incidents ?? [])
      .filter((i) => typeof i.name === 'string')
      .map((i) => ({
        name: i.name!,
        status: typeof i.status === 'string' ? i.status : 'unknown',
        impact: typeof i.impact === 'string' ? i.impact : 'none',
        updatedAt: typeof i.updated_at === 'string' ? i.updated_at : null,
        shortlink: typeof i.shortlink === 'string' ? i.shortlink : null,
      }))
      .slice(0, 15)

    return {
      ok: true,
      mode: 'service_status',
      service: resolved.service,
      sourceUrl: res.finalUrl,
      pageName: typeof data.page?.name === 'string' ? data.page.name : null,
      indicator: typeof data.status?.indicator === 'string' ? data.status.indicator : 'unknown',
      description: typeof data.status?.description === 'string' ? data.status.description : null,
      updatedAt: typeof data.page?.updated_at === 'string' ? data.page.updated_at : null,
      degradedComponents,
      activeIncidents,
    }
  } catch (err) {
    const msg = err instanceof SsrfBlockedError ? `SSRF blocked: ${err.message}` : (err instanceof Error ? err.message : String(err))
    return { ok: false, mode: 'service_status', sourceUrl: resolved.url, error: msg }
  }
}
