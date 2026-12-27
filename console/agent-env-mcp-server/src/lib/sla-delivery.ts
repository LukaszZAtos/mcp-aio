/**
 * R529: SLA escalation delivery channels, templates, deduplication, quiet
 * hours and bounded delivery history.
 *
 * Webhook and paging channels are outbound URLs from AGENT_ENV_SLA_ROUTES.
 * Every delivery goes through fetchGuarded (SSRF checks, DNS pinning, no
 * redirects, bounded request/response bodies and a timeout). Templates use
 * `{{name}}` placeholders; unknown keys become empty and all values are
 * redacted and capped. A dedupe key (event + route + task/date + channel)
 * suppresses repeats for 24 hours. Quiet hours suppress webhook deliveries;
 * paging bypasses quiet hours. The state file holds at most 200 delivery
 * records and is written atomically with mode 0600.
 */
import { createHash } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { dirname } from 'node:path'

import { ensureDir, writeFileAtomic } from './fsx.js'
import { withLock } from './lock.js'
import { redactText } from './redact.js'
import { isSlaQuietHour, type SlaChannel, type SlaRoute } from './sla-routing.js'
import { fetchGuarded, SsrfBlockedError, type SsrfOptions } from './ssrf.js'

export const SLA_DELIVERY_MAX_RECORDS = 200
export const SLA_DELIVERY_DEDUPE_TTL_MS = 24 * 60 * 60_000
export const SLA_DELIVERY_TIMEOUT_MS = 5_000
export const SLA_DELIVERY_MAX_REQUEST_BYTES = 16 * 1024
export const SLA_DELIVERY_MAX_RESPONSE_BYTES = 16 * 1024
export const SLA_TEMPLATE_MAX_CHARS = 4_000

export type SlaDeliveryEvent = 'sla_breached' | 'escalated_level2' | 'sla_digest'

export interface SlaTemplateData {
  event: SlaDeliveryEvent
  taskId?: string
  subject?: string
  group?: string
  team?: string
  onCall?: string
  assignee?: string
  level?: number
  target?: string
  secondLevelTarget?: string
  ageMinutes?: number
  targetMinutes?: number
  dueAt?: string
  date?: string
  openRegressions?: number
  breached?: number
  secondLevel?: number
  link?: string
}

export interface SlaDeliveryRecord {
  at: string
  event: SlaDeliveryEvent
  routeKey: string
  type: SlaChannel['type']
  urlHash: string
  dedupeKey: string
  outcome: 'delivered' | 'http_error' | 'suppressed_quiet_hours' | 'duplicate' | 'blocked' | 'network_error' | 'too_large'
  httpStatus: number | null
  error: string | null
  taskId: string | null
  date: string | null
}

interface SlaDeliveryState {
  version: 1
  deliveries: SlaDeliveryRecord[]
  dedupe: Record<string, string>
}

export interface SlaDeliveryServiceOptions {
  timeoutMs?: number
  now?: () => number
  /** Test hook: injected SSRF resolver/transport; production uses real DNS and HTTP(S). */
  ssrf?: SsrfOptions
}

function cleanValue(value: unknown): string {
  if (value === undefined || value === null) return ''
  const text = typeof value === 'string' ? value : typeof value === 'number' || typeof value === 'boolean' ? String(value) : ''
  return redactText(text).replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, 500)
}

/** Replace `{{name}}` placeholders with redacted, bounded values; unknown keys become empty. */
export function renderSlaTemplate(template: string, data: SlaTemplateData): string {
  const text = template.replace(/\{\{\s*([A-Za-z0-9_.-]{1,40})\s*\}\}/g, (_match, key: string) => {
    if (key === 'event') return data.event
    return cleanValue((data as unknown as Record<string, unknown>)[key])
  })
  return redactText(text).slice(0, SLA_TEMPLATE_MAX_CHARS)
}

export function defaultSlaTemplate(type: SlaChannel['type'], event: SlaDeliveryEvent): string {
  if (event === 'sla_digest') {
    return '[MCP-AIO][SLA digest] {{date}}: {{openRegressions}} open regression(s), {{breached}} breached, {{secondLevel}} at second level.'
  }
  const kind = type === 'paging' ? '[MCP-AIO][PAGE]' : '[MCP-AIO][SLA]'
  if (event === 'escalated_level2') {
    return `${kind} Level 2 escalation for {{taskId}} ({{subject}}) to {{target}} after {{ageMinutes}} min; second-level target {{secondLevelTarget}}. ${'{{link}}'}`
  }
  return `${kind} SLA breached for {{taskId}} ({{subject}}) after {{ageMinutes}} min (target {{targetMinutes}} min); on-call {{onCall}}, team {{team}}, target {{target}}. {{link}}`
}

export function buildSlaDeliveryPayload(
  channel: SlaChannel,
  event: SlaDeliveryEvent,
  routeKey: string,
  data: SlaTemplateData,
  nowMs: number,
): { text: string; body: string } {
  const template = channel.template || defaultSlaTemplate(channel.type, event)
  const rendered = renderSlaTemplate(template, data)
  const text = rendered || defaultSlaTemplate(channel.type, event).slice(0, 200)
  const safeData: Record<string, string | number | null> = {}
  for (const [key, value] of Object.entries(data).slice(0, 24)) {
    if (key === 'event') continue
    if (typeof value === 'number' && Number.isFinite(value)) safeData[key] = Math.round(value * 100) / 100
    else if (typeof value === 'string') safeData[key] = cleanValue(value)
  }
  const payload = {
    version: 1,
    source: 'mcp-aio',
    channel: channel.type,
    event,
    routeKey,
    sentAt: new Date(nowMs).toISOString(),
    title: channel.type === 'paging' ? `MCP-AIO paging: ${event}` : `MCP-AIO SLA: ${event}`,
    text,
    data: safeData,
  }
  return { text, body: JSON.stringify(payload).slice(0, SLA_DELIVERY_MAX_REQUEST_BYTES) }
}

function urlHash(url: string): string {
  return createHash('sha256').update(url, 'utf8').digest('hex').slice(0, 16)
}

export function slaDedupeKey(event: SlaDeliveryEvent, routeKey: string, data: SlaTemplateData, channel: SlaChannel): string {
  const subject = event === 'sla_digest' ? (data.date ?? 'today') : (data.taskId ?? 'unknown')
  const level = event === 'escalated_level2' ? 'level2' : event === 'sla_breached' ? 'level1' : 'digest'
  return `${event}:${level}:${routeKey}:${subject}:${channel.type}:${urlHash(channel.url)}`
}

export class SlaDeliveryService {
  private readonly timeoutMs: number
  private readonly now: () => number
  private readonly ssrf: SsrfOptions

  constructor(readonly filePath: string, options: SlaDeliveryServiceOptions = {}) {
    this.timeoutMs = Math.max(250, Math.min(30_000, options.timeoutMs ?? SLA_DELIVERY_TIMEOUT_MS))
    this.now = options.now ?? (() => Date.now())
    this.ssrf = options.ssrf ?? {}
  }

  private get lockDir(): string {
    return `${dirname(this.filePath)}/.locks`
  }

  private async loadState(): Promise<SlaDeliveryState> {
    let raw: string
    try {
      raw = await readFile(this.filePath, 'utf8')
    } catch {
      return { version: 1, deliveries: [], dedupe: {} }
    }
    try {
      const parsed = JSON.parse(raw) as { deliveries?: unknown; dedupe?: unknown }
      const deliveries = Array.isArray(parsed.deliveries)
        ? parsed.deliveries.filter((row): row is SlaDeliveryRecord =>
          Boolean(row) && typeof row === 'object' && typeof (row as SlaDeliveryRecord).at === 'string',
        ).slice(-SLA_DELIVERY_MAX_RECORDS)
        : []
      const dedupe: Record<string, string> = {}
      if (parsed.dedupe && typeof parsed.dedupe === 'object' && !Array.isArray(parsed.dedupe)) {
        for (const [key, value] of Object.entries(parsed.dedupe as Record<string, unknown>).slice(0, 500)) {
          if (typeof value === 'string') dedupe[key] = value
        }
      }
      return { version: 1, deliveries, dedupe }
    } catch {
      return { version: 1, deliveries: [], dedupe: {} }
    }
  }

  private prune(state: SlaDeliveryState, nowMs: number): void {
    state.deliveries = state.deliveries.slice(-SLA_DELIVERY_MAX_RECORDS)
    for (const [key, at] of Object.entries(state.dedupe)) {
      const seen = Date.parse(at)
      if (!Number.isFinite(seen) || nowMs - seen > SLA_DELIVERY_DEDUPE_TTL_MS) delete state.dedupe[key]
    }
  }

  async history(): Promise<SlaDeliveryRecord[]> {
    const state = await this.loadState()
    this.prune(state, this.now())
    return state.deliveries
  }

  /**
   * Deliver one escalation event to every channel of one route. Returns the
   * records appended to history (including suppressed and duplicate records,
   * so the console can show why nothing left the host).
   */
  async deliver(
    routeKey: string,
    route: SlaRoute,
    event: SlaDeliveryEvent,
    data: SlaTemplateData,
    nowMs: number = this.now(),
  ): Promise<SlaDeliveryRecord[]> {
    if (route.channels.length === 0) return []
    await ensureDir(dirname(this.filePath))
    return withLock(this.lockDir, 'sla-delivery', async () => {
      const state = await this.loadState()
      this.prune(state, nowMs)
      const records: SlaDeliveryRecord[] = []
      for (const channel of route.channels) {
        const dedupeKey = slaDedupeKey(event, routeKey, data, channel)
        const hash = urlHash(channel.url)
        if (state.dedupe[dedupeKey]) {
          records.push({
            at: new Date(nowMs).toISOString(), event, routeKey, type: channel.type, urlHash: hash, dedupeKey,
            outcome: 'duplicate', httpStatus: null, error: null, taskId: data.taskId ?? null, date: data.date ?? null,
          })
          continue
        }
        if (channel.type === 'webhook' && isSlaQuietHour(route.quietHours, nowMs)) {
          state.dedupe[dedupeKey] = new Date(nowMs).toISOString()
          records.push({
            at: new Date(nowMs).toISOString(), event, routeKey, type: channel.type, urlHash: hash, dedupeKey,
            outcome: 'suppressed_quiet_hours', httpStatus: null, error: null, taskId: data.taskId ?? null, date: data.date ?? null,
          })
          continue
        }
        const { body } = buildSlaDeliveryPayload(channel, event, routeKey, data, nowMs)
        let record: SlaDeliveryRecord
        try {
          const result = await fetchGuarded(channel.url, {
            method: 'POST',
            headers: { 'content-type': 'application/json', 'user-agent': 'mcp-aio-sla/1' },
            body,
            timeoutMs: this.timeoutMs,
            maxRedirects: 0,
            maxBytes: SLA_DELIVERY_MAX_RESPONSE_BYTES,
          }, this.ssrf)
          const ok = result.response.status >= 200 && result.response.status < 300
          record = {
            at: new Date(nowMs).toISOString(), event, routeKey, type: channel.type, urlHash: hash, dedupeKey,
            outcome: ok ? 'delivered' : 'http_error', httpStatus: result.response.status,
            error: ok ? null : redactText(`HTTP ${result.response.status}`).slice(0, 240),
            taskId: data.taskId ?? null, date: data.date ?? null,
          }
        } catch (error) {
          const code = error instanceof Error ? (error as Error & { code?: string }).code : undefined
          const outcome: SlaDeliveryRecord['outcome'] =
            error instanceof SsrfBlockedError || code === 'SSRF_BLOCKED' ? 'blocked'
              : code === 'RESPONSE_TOO_LARGE' ? 'too_large'
                : 'network_error'
          record = {
            at: new Date(nowMs).toISOString(), event, routeKey, type: channel.type, urlHash: hash, dedupeKey,
            outcome, httpStatus: null,
            error: redactText(error instanceof Error ? error.message : String(error)).replace(/[\u0000-\u001f\u007f]/g, ' ').slice(0, 240),
            taskId: data.taskId ?? null, date: data.date ?? null,
          }
        }
        if (record.outcome === 'delivered' || record.outcome === 'http_error' || record.outcome === 'too_large') {
          state.dedupe[dedupeKey] = new Date(nowMs).toISOString()
        }
        records.push(record)
      }
      state.deliveries.push(...records)
      this.prune(state, nowMs)
      await writeFileAtomic(this.filePath, `${JSON.stringify(state)}\n`, { mode: 0o600 })
      return records
    })
  }
}
