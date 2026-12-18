/**
 * R94: opt-in webhook delivery for the Events extension (SEP-3415,
 * `io.modelcontextprotocol/events`).
 *
 * Subscriptions live in `$AGENT_ENV_HOME/events/webhooks.json`, written
 * atomically under a lock. A subscription belongs to the token that created
 * it; the operator sees all. Expired subscriptions and subscriptions whose
 * token expired or was revoked are removed. The signing secret is returned
 * once at creation; only its digest/key material is stored.
 *
 * Delivery is signed with Standard Webhooks (`webhook-id`,
 * `webhook-timestamp`, `webhook-signature`), retried with exponential backoff
 * and a per-subscription queue. Every attempt validates the URL and resolves
 * DNS before connecting, rejects private/loopback/link-local/metadata
 * addresses, refuses redirects and bounds request and response sizes.
 */
import { createHash, createHmac, randomBytes } from 'node:crypto'
import { lookup } from 'node:dns/promises'
import http from 'node:http'
import https from 'node:https'
import { BlockList, isIP } from 'node:net'
import { join } from 'node:path'

import { ensureDir, writeFileAtomic } from '../lib/fsx.js'
import { readJsonStateFile } from '../lib/json-store.js'
import { withLock } from '../lib/lock.js'
import { decodeEventCursor, encodeEventCursor, eventArgumentsFilter, type EventAccess, type EventName, type EventRecord, type EventStore } from './events.js'
import type { TokenStore } from './tokens.js'

export const WEBHOOK_SECRET_PREFIX = 'whsec_'
export const WEBHOOK_MAX_BYTES = 256 * 1024
export const WEBHOOK_DEFAULT_TTL_MS = 24 * 3600_000
export const WEBHOOK_DEFAULT_MAX_PER_TOKEN = 5
export const WEBHOOK_DEFAULT_MAX_TOTAL = 50
export const WEBHOOK_DEFAULT_MAX_ATTEMPTS = 5
export const WEBHOOK_DEFAULT_BACKOFF_MS = 500
export const WEBHOOK_DEFAULT_TIMEOUT_MS = 5_000
export const WEBHOOK_DEFAULT_MAX_BODY_BYTES = 16 * 1024
export const WEBHOOK_DEFAULT_MAX_RESPONSE_BYTES = 64 * 1024
export const WEBHOOK_DEFAULT_POLL_MS = 200
export const WEBHOOK_DEFAULT_REPLAY_PER_MINUTE = 10
export const WEBHOOK_DEFAULT_DELIVERIES_MAX_ENTRIES = 500

function isWebhookFile(value: unknown): boolean {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value) &&
    Array.isArray((value as Partial<WebhookFile>).subscriptions)
}

function isDeliveryFile(value: unknown): boolean {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value) &&
    Array.isArray((value as Partial<DeliveryFile>).entries)
}

export class WebhookError extends Error {
  constructor(readonly code: number, message: string, readonly data?: Record<string, unknown>) {
    super(message)
    this.name = 'WebhookError'
  }
}

function envInt(name: string, fallback: number): number {
  const parsed = Number.parseInt(process.env[name] ?? '', 10)
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback
}

export function webhooksEnabled(): boolean {
  return process.env.AGENT_ENV_EVENTS_WEBHOOK_ENABLED === '1'
}

function allowHttp(): boolean {
  return process.env.AGENT_ENV_EVENTS_WEBHOOK_ALLOW_HTTP === '1'
}

function allowPrivate(): boolean {
  return process.env.AGENT_ENV_EVENTS_WEBHOOK_ALLOW_PRIVATE === '1'
}

const blocked = new BlockList()
for (const [network, prefix] of [
  ['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8],
  ['169.254.0.0', 16], ['172.16.0.0', 12], ['192.0.0.0', 24], ['192.0.2.0', 24],
  ['192.168.0.0', 16], ['198.18.0.0', 15], ['198.51.100.0', 24], ['203.0.113.0', 24],
  ['224.0.0.0', 4], ['240.0.0.0', 4], ['255.255.255.255', 32],
] as const) {
  blocked.addSubnet(network, prefix, 'ipv4')
}
for (const [network, prefix] of [
  ['::', 128], ['::1', 128], ['fc00::', 7], ['fe80::', 10], ['ff00::', 8],
  ['2001:db8::', 32], ['64:ff9b::', 96],
] as const) {
  blocked.addSubnet(network, prefix, 'ipv6')
}

export function isPrivateAddress(address: string): boolean {
  const clean = address.replace(/^\[|\]$/g, '').split('%')[0] ?? ''
  const family = isIP(clean)
  if (family === 4) return blocked.check(clean, 'ipv4')
  if (family === 6) {
    const lower = clean.toLowerCase()
    const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/.exec(lower) ?? /^::(\d+\.\d+\.\d+\.\d+)$/.exec(lower)
    if (mapped?.[1]) return blocked.check(mapped[1], 'ipv4')
    const mappedHex = /^::ffff:([0-9a-f]{1,4}):([0-9a-f]{1,4})$/.exec(lower)
    if (mappedHex) {
      const high = Number.parseInt(mappedHex[1]!, 16)
      const low = Number.parseInt(mappedHex[2]!, 16)
      return blocked.check(`${high >> 8}.${high & 255}.${low >> 8}.${low & 255}`, 'ipv4')
    }
    return blocked.check(lower, 'ipv6')
  }
  return true
}

export interface WebhookTarget {
  url: URL
  address: string
  family: 4 | 6
}

const BLOCKED_HOSTNAMES = new Set([
  'localhost',
  'metadata',
  'metadata.google.internal',
  'metadata.goog',
  'instance-data',
  '169.254.169.254',
  'fd00:ec2::254',
])

export async function validateWebhookTarget(raw: string, options?: { allowHttp?: boolean; allowPrivate?: boolean }): Promise<WebhookTarget> {
  let url: URL
  try {
    url = new URL(raw)
  } catch {
    throw new WebhookError(-32602, 'Webhook URL is not a valid URL.', { hint: 'Use an https:// URL of your endpoint.' })
  }
  const httpAllowed = options?.allowHttp ?? allowHttp()
  const privateAllowed = options?.allowPrivate ?? allowPrivate()
  if (url.protocol !== 'https:' && !(httpAllowed && url.protocol === 'http:')) {
    throw new WebhookError(-32602, 'Webhook URL must use https://. Plain http is refused.', { hint: 'Use an https:// URL, or set AGENT_ENV_EVENTS_WEBHOOK_ALLOW_HTTP=1 only for local tests.' })
  }
  if (url.username || url.password) {
    throw new WebhookError(-32602, 'Webhook URL must not contain credentials.', { hint: 'Remove the user and password from the URL.' })
  }
  const host = url.hostname.replace(/^\[|\]$/g, '').toLowerCase()
  if (!host || host.includes('%')) {
    throw new WebhookError(-32602, 'Webhook URL needs a plain host name or IP address.')
  }
  if (!privateAllowed && (BLOCKED_HOSTNAMES.has(host) || host.endsWith('.localhost') || host.endsWith('.local'))) {
    throw new WebhookError(-32602, `Webhook host ${host} is a private or metadata address and is refused.`, { reason: 'private_address' })
  }
  let addresses: Array<{ address: string; family: 4 | 6 }>
  if (isIP(host) === 4) addresses = [{ address: host, family: 4 }]
  else if (isIP(host) === 6) addresses = [{ address: host, family: 6 }]
  else {
    try {
      addresses = (await lookup(host, { all: true, verbatim: true })).map((entry) => ({ address: entry.address, family: entry.family as 4 | 6 }))
    } catch {
      throw new WebhookError(-32602, `Webhook host ${host} did not resolve.`, { reason: 'dns_failure' })
    }
  }
  if (addresses.length === 0) throw new WebhookError(-32602, `Webhook host ${host} did not resolve.`, { reason: 'dns_failure' })
  if (!privateAllowed) {
    for (const entry of addresses) {
      if (isPrivateAddress(entry.address)) {
        throw new WebhookError(-32602, `Webhook URL resolves to a private, loopback, link-local or metadata address (${entry.address}) and is refused.`, { reason: 'private_address' })
      }
    }
  }
  return { url, address: addresses[0]!.address, family: addresses[0]!.family }
}

export function signWebhook(key: Buffer, webhookId: string, timestamp: number, body: string): string {
  const signature = createHmac('sha256', key).update(`${webhookId}.${timestamp}.${body}`).digest('base64')
  return `v1,${signature}`
}

function newSecret(): { secret: string; digest: string; key: Buffer } {
  const nonce = randomBytes(32)
  const key = createHash('sha256').update(nonce).digest()
  return { secret: `${WEBHOOK_SECRET_PREFIX}${key.toString('base64')}`, digest: key.toString('hex'), key }
}

function keyFromDigest(digest: string): Buffer {
  return Buffer.from(digest, 'hex')
}

interface StoredWebhookSubscription {
  id: string
  ownerId: string
  /** True when the owner token is the operator; it sees and receives all events. */
  operator?: boolean
  name: EventName
  url: string
  arguments: Record<string, unknown>
  createdAt: string
  expiresAt: string
  /** R183: null after a no-secrets state import; such a subscription is listed but sends nothing until recreated. */
  secretDigest: string | null
  cursor: string
  lastAttemptAt: string | null
  lastDeliveredAt: string | null
  lastStatus: string | null
  lastError: string | null
}

interface WebhookFile {
  version: 1
  subscriptions: StoredWebhookSubscription[]
}

export interface PublicWebhookSubscription {
  id: string
  name: EventName
  url: string
  arguments: Record<string, unknown>
  createdAt: string
  expiresAt: string
  status: 'active' | 'expired' | 'needs_secret'
  lastAttemptAt: string | null
  lastDeliveredAt: string | null
  lastStatus: string | null
  lastError: string | null
}

export interface WebhookDeliveryRecord {
  id: string
  seq: number
  subscriptionId: string
  ownerId: string
  eventId: string
  eventSeq: number
  webhookId: string
  attempt: number
  replay: boolean
  timestamp: string
  durationMs: number
  outcome: string
  httpStatus: number | null
  error: string | null
}

export type PublicWebhookDeliveryRecord = Omit<WebhookDeliveryRecord, 'ownerId'>

interface DeliveryFile {
  version: 1
  nextSeq: number
  entries: WebhookDeliveryRecord[]
}

function publicDelivery(record: WebhookDeliveryRecord): PublicWebhookDeliveryRecord {
  const { ownerId: _ownerId, ...rest } = record
  return rest
}

interface DeliveryAttemptResult {
  ok: boolean
  status: number | null
  error?: string
  kind?: string
  record: PublicWebhookDeliveryRecord
}

function publicView(sub: StoredWebhookSubscription, now: number): PublicWebhookSubscription {
  return {
    id: sub.id,
    name: sub.name,
    url: sub.url,
    arguments: sub.arguments,
    createdAt: sub.createdAt,
    expiresAt: sub.expiresAt,
    status: Date.parse(sub.expiresAt) <= now ? 'expired' : sub.secretDigest ? 'active' : 'needs_secret',
    lastAttemptAt: sub.lastAttemptAt,
    lastDeliveredAt: sub.lastDeliveredAt,
    lastStatus: sub.lastStatus,
    lastError: sub.lastError,
  }
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolveSleep) => setTimeout(resolveSleep, ms))
}

export class WebhookService {
  readonly filePath: string
  readonly deliveriesPath: string
  private timer: NodeJS.Timeout | null = null
  private stopped = false
  private readonly queues = new Map<string, Promise<void>>()
  private readonly running = new Set<Promise<void>>()
  private readonly replayWindows = new Map<string, { start: number; count: number }>()

  constructor(private readonly events: EventStore, private readonly tokens: TokenStore) {
    this.filePath = join(events.dir, 'webhooks.json')
    this.deliveriesPath = join(events.dir, 'webhook-deliveries.json')
  }

  private get lockDir(): string {
    return this.events.lockDir
  }

  private get now(): number {
    return this.events.now()
  }

  private async readFile(): Promise<WebhookFile> {
    const read = await readJsonStateFile(this.filePath, { store: 'webhooks', validate: isWebhookFile })
    if (!read.ok) throw read.error
    if (read.missing) return { version: 1, subscriptions: [] }
    const parsed = read.value as WebhookFile
    const subscriptions = parsed.subscriptions
      .filter((item): item is StoredWebhookSubscription => {
        if (!item || typeof item !== 'object') return false
        const sub = item as Partial<StoredWebhookSubscription>
        const digestOk = sub.secretDigest === undefined || sub.secretDigest === null || typeof sub.secretDigest === 'string'
        return typeof sub.id === 'string' && typeof sub.ownerId === 'string' &&
          typeof sub.name === 'string' && typeof sub.url === 'string' &&
          typeof sub.createdAt === 'string' && typeof sub.expiresAt === 'string' &&
          digestOk && typeof sub.cursor === 'string'
      })
      .map((sub) => ({
        ...sub,
        secretDigest: typeof sub.secretDigest === 'string' && sub.secretDigest.length > 0 ? sub.secretDigest : null,
      }))
    return { version: 1, subscriptions }
  }

  private async writeFile(file: WebhookFile): Promise<void> {
    await ensureDir(this.events.dir)
    const encoded = `${JSON.stringify(file)}\n`
    if (Buffer.byteLength(encoded, 'utf8') > WEBHOOK_MAX_BYTES) {
      throw new WebhookError(-32000, 'Webhook subscription store is full (size limit reached).', { hint: 'Remove unused subscriptions with events/unsubscribe.' })
    }
    await writeFileAtomic(this.filePath, encoded)
  }

  /** Removes expired subscriptions and subscriptions of inactive tokens. */
  private async prune(file: WebhookFile, removed?: Array<{ sub: StoredWebhookSubscription; reason: 'expired' | 'deleted' }>): Promise<WebhookFile> {
    let activeTokens: Set<string> | null = null
    try {
      const tokens = await this.tokens.list()
      activeTokens = new Set(tokens.filter((token) => token.active).map((token) => token.id))
    } catch {
      activeTokens = null
    }
    const now = this.now
    const kept: StoredWebhookSubscription[] = []
    for (const sub of file.subscriptions) {
      if (Date.parse(sub.expiresAt) <= now) {
        removed?.push({ sub, reason: 'expired' })
        continue
      }
      if (activeTokens && !activeTokens.has(sub.ownerId)) {
        removed?.push({ sub, reason: 'deleted' })
        continue
      }
      kept.push(sub)
    }
    return { ...file, subscriptions: kept }
  }

  private announce(removed: Array<{ sub: StoredWebhookSubscription; reason: 'expired' | 'deleted' }>): void {
    for (const { sub, reason } of removed) {
      this.events.emitListChanged(sub.ownerId, { reason, subscriptionId: sub.id, name: sub.name })
    }
  }

  async cleanup(): Promise<void> {
    const removed: Array<{ sub: StoredWebhookSubscription; reason: 'expired' | 'deleted' }> = []
    await withLock(this.lockDir, 'webhooks', async () => {
      const file = await this.readFile()
      const next = await this.prune(file, removed)
      if (next.subscriptions.length !== file.subscriptions.length) await this.writeFile(next)
    })
    this.announce(removed)
  }

  private async readDeliveries(): Promise<DeliveryFile> {
    const read = await readJsonStateFile(this.deliveriesPath, { store: 'webhook-deliveries', validate: isDeliveryFile })
    if (!read.ok) throw read.error
    if (read.missing) return { version: 1, nextSeq: 1, entries: [] }
    const parsed = read.value as DeliveryFile
    const entries = parsed.entries.filter((entry): entry is WebhookDeliveryRecord => {
      if (!entry || typeof entry !== 'object') return false
      const item = entry as Partial<WebhookDeliveryRecord>
      return typeof item.id === 'string' && typeof item.seq === 'number' &&
        typeof item.subscriptionId === 'string' && typeof item.ownerId === 'string' &&
        typeof item.webhookId === 'string' && typeof item.outcome === 'string' &&
        typeof item.timestamp === 'string'
    })
    const nextFromEntries = entries.reduce((max, entry) => Math.max(max, entry.seq + 1), 1)
    const nextSeq = typeof parsed.nextSeq === 'number' && Number.isFinite(parsed.nextSeq)
      ? Math.max(parsed.nextSeq, nextFromEntries)
      : nextFromEntries
    return { version: 1, nextSeq, entries: entries.sort((a, b) => a.seq - b.seq) }
  }

  private pruneDeliveries(file: DeliveryFile, now: number): DeliveryFile {
    const maxEntries = this.events.maxEntries
    let entries = file.entries.filter((entry) => {
      const ts = Date.parse(entry.timestamp)
      return Number.isFinite(ts) && ts >= now - this.events.ttlMs
    })
    if (entries.length > maxEntries) entries = entries.slice(entries.length - maxEntries)
    return { ...file, entries }
  }

  private async recordDelivery(input: Omit<WebhookDeliveryRecord, 'id' | 'seq'>): Promise<PublicWebhookDeliveryRecord> {
    await ensureDir(this.events.dir)
    const record = await withLock(this.lockDir, 'webhook-deliveries', async () => {
      const file = this.pruneDeliveries(await this.readDeliveries(), this.now)
      const entry: WebhookDeliveryRecord = {
        ...input,
        id: '',
        seq: file.nextSeq,
        error: input.error ? input.error.slice(0, 200) : null,
      }
      entry.id = `wdel_${entry.seq.toString(36)}_${randomBytes(4).toString('hex')}`
      const next = this.pruneDeliveries({ ...file, nextSeq: file.nextSeq + 1, entries: [...file.entries, entry] }, this.now)
      await writeFileAtomic(this.deliveriesPath, `${JSON.stringify(next)}\n`)
      return entry
    })
    return publicDelivery(record)
  }

  async listDeliveries(query: {
    access: EventAccess
    subscriptionId?: string
    cursor?: string | null
    limit?: number
    /** Outcome filter; `result` is the older alias. */
    outcome?: string
    result?: string
  }): Promise<{
    deliveries: PublicWebhookDeliveryRecord[]
    summary: { attempts: number; delivered: number; failed: number; byResult: Record<string, number> }
    cursor: string
    hasMore: boolean
    truncated: boolean
  }> {
    if (!webhooksEnabled()) {
      throw new WebhookError(-32000, 'Webhook delivery is disabled. Set AGENT_ENV_EVENTS_WEBHOOK_ENABLED=1 to enable events/deliveries.', {
        hint: 'Set AGENT_ENV_EVENTS_WEBHOOK_ENABLED=1, or use events/poll or events/stream.',
      })
    }
    const subscriptions = await this.readFile()
    let subscriptionFilter: string | undefined = query.subscriptionId
    if (query.subscriptionId !== undefined) {
      const sub = subscriptions.subscriptions.find((item) => item.id === query.subscriptionId)
      if (sub) {
        if (!query.access.operator && sub.ownerId !== query.access.ownerId) {
          throw new WebhookError(-32602, `Unknown webhook subscription "${query.subscriptionId}".`, {
            hint: 'Call events/subscriptions to list subscriptions visible to this token.',
          })
        }
      } else {
        // A removed subscription keeps its delivery log until the log TTL.
        const retained = this.pruneDeliveries(await this.readDeliveries(), this.now).entries
          .filter((entry) => entry.subscriptionId === query.subscriptionId)
        if (retained.length === 0 || (!query.access.operator && !retained.every((entry) => entry.ownerId === query.access.ownerId))) {
          throw new WebhookError(-32602, `Unknown webhook subscription "${query.subscriptionId}".`, {
            hint: 'Call events/subscriptions to list subscriptions visible to this token.',
          })
        }
      }
      subscriptionFilter = query.subscriptionId
    }
    let fromSeq = 0
    if (query.cursor !== undefined && query.cursor !== null) {
      const decoded = decodeEventCursor(query.cursor)
      if (decoded === null) {
        throw new WebhookError(-32602, 'Invalid events/deliveries cursor. Omit it to start from the oldest retained attempt.')
      }
      fromSeq = decoded
    }
    const limit = Math.min(Math.max(query.limit ?? 50, 1), 100)
    const resultFilter = (query.outcome ?? query.result)?.trim()
    const matches = (entry: WebhookDeliveryRecord): boolean => {
      if (entry.seq <= fromSeq) return false
      if (subscriptionFilter && entry.subscriptionId !== subscriptionFilter) return false
      if (!query.access.operator && entry.ownerId !== query.access.ownerId) return false
      if (resultFilter) {
        if (resultFilter === 'delivered' && entry.outcome !== 'delivered') return false
        else if (resultFilter === 'failed' && entry.outcome === 'delivered') return false
        else if (resultFilter !== 'delivered' && resultFilter !== 'failed' && entry.outcome !== resultFilter) return false
      }
      return true
    }
    const file = this.pruneDeliveries(await this.readDeliveries(), this.now)
    const latestSeq = file.nextSeq - 1
    const oldestSeq = file.entries.length > 0 ? file.entries[0]!.seq : latestSeq + 1
    const matching = file.entries.filter(matches)
    const byResult: Record<string, number> = {}
    let delivered = 0
    let failed = 0
    for (const entry of matching) {
      byResult[entry.outcome] = (byResult[entry.outcome] ?? 0) + 1
      if (entry.outcome === 'delivered') delivered += 1
      else failed += 1
    }
    const summary = { attempts: matching.length, delivered, failed, byResult }
    const page = matching.slice(0, limit)
    const hasMore = matching.length > limit
    const lastSeq = page.length > 0 ? page[page.length - 1]!.seq : latestSeq
    return {
      deliveries: page.map(publicDelivery),
      summary,
      cursor: encodeEventCursor(hasMore ? lastSeq : Math.max(lastSeq, fromSeq)),
      hasMore,
      truncated: file.entries.length > 0 && fromSeq > 0 && fromSeq < oldestSeq - 1,
    }
  }

  async subscribe(input: {
    access: EventAccess
    name: EventName
    url: string
    arguments?: Record<string, unknown>
    ttlMs?: number
    verify?: boolean
  }): Promise<{ subscription: PublicWebhookSubscription; secret: string }> {
    if (!webhooksEnabled()) {
      throw new WebhookError(-32000, 'Webhook delivery is disabled. Set AGENT_ENV_EVENTS_WEBHOOK_ENABLED=1 to enable events/subscribe.', {
        hint: 'Set AGENT_ENV_EVENTS_WEBHOOK_ENABLED=1, or use events/poll or events/stream.',
      })
    }
    if (!input.access.ownerId) {
      throw new WebhookError(-32000, 'Webhook subscriptions need a token-owned caller.', { hint: 'Call events/subscribe with an API token.' })
    }
    const args = { ...(input.arguments ?? {}) }
    if (input.name === 'file.changed') {
      const path = typeof args.path === 'string' ? args.path.trim() : ''
      const scope = typeof args.scope === 'string' && args.scope.trim() !== '' ? args.scope.trim() : 'workspace'
      if (!path || path.startsWith('/') || path.split(/[\\/]/).includes('..')) {
        throw new WebhookError(-32602, 'file.changed webhook needs arguments.path: a relative path without "..".', { hint: 'Pass arguments: { path, scope } with scope "workspace" or "sandbox".' })
      }
      if (scope !== 'workspace' && scope !== 'sandbox') {
        throw new WebhookError(-32602, 'file.changed arguments.scope must be "workspace" or "sandbox".')
      }
      args.path = path
      args.scope = scope
    }
    const target = await validateWebhookTarget(input.url)
    const ttlMs = Math.min(Math.max(input.ttlMs ?? envInt('AGENT_ENV_EVENTS_WEBHOOK_TTL_MS', WEBHOOK_DEFAULT_TTL_MS), 100), 7 * 24 * 3600_000)
    const expiresAt = new Date(this.now + ttlMs).toISOString()
    const { secret, digest, key } = newSecret()
    if (input.verify) {
      await this.sendChallenge(target.url.toString(), key)
    }
    const removed: Array<{ sub: StoredWebhookSubscription; reason: 'expired' | 'deleted' }> = []
    const created = await withLock(this.lockDir, 'webhooks', async () => {
      const file = await this.prune(await this.readFile(), removed)
      const maxPerToken = envInt('AGENT_ENV_EVENTS_WEBHOOK_MAX_PER_TOKEN', WEBHOOK_DEFAULT_MAX_PER_TOKEN)
      const maxTotal = envInt('AGENT_ENV_EVENTS_WEBHOOK_MAX_TOTAL', WEBHOOK_DEFAULT_MAX_TOTAL)
      const owned = file.subscriptions.filter((sub) => sub.ownerId === input.access.ownerId).length
      if (owned >= maxPerToken) {
        throw new WebhookError(-32000, `Too many webhook subscriptions for this token (limit ${maxPerToken}).`, { limit: maxPerToken, reason: 'token', hint: 'Remove one with events/unsubscribe.' })
      }
      if (file.subscriptions.length >= maxTotal) {
        throw new WebhookError(-32000, `Too many webhook subscriptions on this server (limit ${maxTotal}).`, { limit: maxTotal, reason: 'total', hint: 'Remove one with events/unsubscribe.' })
      }
      const cursor = await this.events.latestCursor()
      const sub: StoredWebhookSubscription = {
        id: `wsub_${randomBytes(8).toString('hex')}`,
        ownerId: input.access.ownerId as string,
        operator: Boolean(input.access.operator),
        name: input.name,
        url: target.url.toString(),
        arguments: args,
        createdAt: new Date(this.now).toISOString(),
        expiresAt,
        secretDigest: digest,
        cursor,
        lastAttemptAt: null,
        lastDeliveredAt: null,
        lastStatus: null,
        lastError: null,
      }
      const next: WebhookFile = { ...file, subscriptions: [...file.subscriptions, sub] }
      await this.writeFile(next)
      return sub
    })
    this.announce(removed)
    this.events.emitListChanged(created.ownerId, { reason: 'created', subscriptionId: created.id, name: created.name })
    this.kick()
    return { subscription: publicView(created, this.now), secret }
  }

  async list(access: EventAccess): Promise<PublicWebhookSubscription[]> {
    if (!webhooksEnabled()) {
      throw new WebhookError(-32000, 'Webhook delivery is disabled. Set AGENT_ENV_EVENTS_WEBHOOK_ENABLED=1 to enable events/subscriptions.', {
        hint: 'Set AGENT_ENV_EVENTS_WEBHOOK_ENABLED=1, or use events/poll or events/stream.',
      })
    }
    await this.cleanup()
    const file = await this.readFile()
    const now = this.now
    return file.subscriptions
      .filter((sub) => access.operator || (Boolean(access.ownerId) && sub.ownerId === access.ownerId))
      .map((sub) => publicView(sub, now))
  }

  async unsubscribe(access: EventAccess, id: string): Promise<boolean> {
    if (!webhooksEnabled()) {
      throw new WebhookError(-32000, 'Webhook delivery is disabled. Set AGENT_ENV_EVENTS_WEBHOOK_ENABLED=1 to enable events/unsubscribe.', {
        hint: 'Set AGENT_ENV_EVENTS_WEBHOOK_ENABLED=1, or use events/poll or events/stream.',
      })
    }
    let removedSub: StoredWebhookSubscription | null = null
    const removedPruned: Array<{ sub: StoredWebhookSubscription; reason: 'expired' | 'deleted' }> = []
    const removed = await withLock(this.lockDir, 'webhooks', async () => {
      const file = await this.prune(await this.readFile(), removedPruned)
      const index = file.subscriptions.findIndex((sub) => sub.id === id)
      if (index < 0) return false
      const sub = file.subscriptions[index]!
      if (!access.operator && sub.ownerId !== access.ownerId) {
        throw new WebhookError(-32602, `Unknown webhook subscription "${id}".`, { hint: 'Call events/subscriptions to list subscriptions visible to this token.' })
      }
      removedSub = sub
      file.subscriptions.splice(index, 1)
      await this.writeFile(file)
      return true
    })
    this.announce(removedPruned)
    if (removed && removedSub) {
      const sub = removedSub as StoredWebhookSubscription
      this.events.emitListChanged(sub.ownerId, { reason: 'deleted', subscriptionId: sub.id, name: sub.name })
    }
    return removed
  }

  private async sendChallenge(rawUrl: string, key: Buffer): Promise<void> {
    const challenge = randomBytes(16).toString('base64url')
    const body = JSON.stringify({ type: 'webhook.verification', challenge })
    const webhookId = `msg_verify_${randomBytes(6).toString('hex')}`
    const timestamp = Math.floor(this.now / 1000)
    const result = await this.post(rawUrl, body, {
      'webhook-id': webhookId,
      'webhook-timestamp': String(timestamp),
      'webhook-signature': signWebhook(key, webhookId, timestamp, body),
    })
    if (!result.ok) {
      throw new WebhookError(-32000, `Webhook endpoint verification failed: ${result.error ?? `HTTP ${result.status}`}.`, {
        hint: 'Make the endpoint answer 2xx to a POST with type "webhook.verification", then create the subscription with verify: true.',
      })
    }
  }

  private async post(rawUrl: string, body: string, extraHeaders: Record<string, string>): Promise<{ ok: boolean; status: number | null; error?: string; kind?: string }> {
    const maxBodyBytes = envInt('AGENT_ENV_EVENTS_WEBHOOK_MAX_BODY_BYTES', WEBHOOK_DEFAULT_MAX_BODY_BYTES)
    if (Buffer.byteLength(body, 'utf8') > maxBodyBytes) return { ok: false, status: null, error: 'request body too large', kind: 'request_too_large' }
    let target: WebhookTarget
    try {
      target = await validateWebhookTarget(rawUrl)
    } catch (error) {
      return { ok: false, status: null, error: error instanceof Error ? error.message : 'invalid URL', kind: 'ssrf_blocked' }
    }
    const timeoutMs = envInt('AGENT_ENV_EVENTS_WEBHOOK_TIMEOUT_MS', WEBHOOK_DEFAULT_TIMEOUT_MS)
    const maxResponseBytes = envInt('AGENT_ENV_EVENTS_WEBHOOK_MAX_RESPONSE_BYTES', WEBHOOK_DEFAULT_MAX_RESPONSE_BYTES)
    const headers: Record<string, string> = {
      'content-type': 'application/json',
      'content-length': String(Buffer.byteLength(body, 'utf8')),
      'user-agent': 'mcp-aio-events-webhook/1',
      ...extraHeaders,
    }
    return new Promise((resolvePost) => {
      let settled = false
      const finish = (result: { ok: boolean; status: number | null; error?: string; kind?: string }): void => {
        if (settled) return
        settled = true
        resolvePost(result)
      }
      const mod = target.url.protocol === 'https:' ? https : http
      const request = mod.request(
        {
          protocol: target.url.protocol,
          hostname: target.url.hostname.replace(/^\[|\]$/g, ''),
          port: target.url.port ? Number(target.url.port) : undefined,
          path: `${target.url.pathname}${target.url.search}`,
          method: 'POST',
          headers,
          servername: target.url.protocol === 'https:' ? target.url.hostname.replace(/^\[|\]$/g, '') : undefined,
          // Pin the connection to the address validated and checked above.
          lookup: ((_hostname: string, _options: unknown, callback: (err: NodeJS.ErrnoException | null, address: string, family: number) => void) => {
            callback(null, target.address, target.family)
          }) as never,
        },
        (response) => {
          const status = response.statusCode ?? 0
          if (status >= 300 && status < 400) {
            response.resume()
            request.destroy()
            finish({ ok: false, status, error: 'redirect refused', kind: 'redirect_refused' })
            return
          }
          let bytes = 0
          response.on('data', (chunk: Buffer) => {
            bytes += chunk.length
            if (bytes > maxResponseBytes) {
              request.destroy()
              finish({ ok: false, status, error: 'response body too large', kind: 'response_too_large' })
            }
          })
          response.on('end', () => {
            if (status >= 200 && status < 300) finish({ ok: true, status, kind: 'delivered' })
            else finish({ ok: false, status, error: `HTTP ${status}`, kind: 'http_error' })
          })
          response.on('error', (error) => finish({ ok: false, status, error: error.message, kind: 'network_error' }))
        },
      )
      const timer = setTimeout(() => {
        request.destroy()
        finish({ ok: false, status: null, error: 'timeout', kind: 'timeout' })
      }, timeoutMs)
      request.on('error', (error) => {
        clearTimeout(timer)
        finish({ ok: false, status: null, error: error.message, kind: 'network_error' })
      })
      request.on('close', () => clearTimeout(timer))
      request.end(body)
    })
  }

  private async deliverOnce(sub: StoredWebhookSubscription, event: EventRecord, attempt: number, replay = false): Promise<DeliveryAttemptResult> {
    if (!sub.secretDigest) {
      throw new WebhookError(-32602, `Webhook subscription "${sub.id}" has no signing secret; create a new subscription with events/subscribe.`, {
        hint: 'Call events/subscribe to get a new secret, then events/unsubscribe the old subscription.',
      })
    }
    const webhookId = replay
      ? `msg_replay_${sub.id}_${event.seq}_${randomBytes(4).toString('hex')}`
      : `msg_${sub.id}_${event.seq}`
    const timestamp = Math.floor(this.now / 1000)
    const payload = {
      id: event.id,
      type: event.name,
      timestamp: event.ts,
      description: event.description,
      data: event.data,
      cursor: Buffer.from(JSON.stringify({ v: 1, seq: event.seq }), 'utf8').toString('base64url'),
      subscriptionId: sub.id,
    }
    const body = JSON.stringify(payload)
    const signature = signWebhook(keyFromDigest(sub.secretDigest), webhookId, timestamp, body)
    const startedAt = new Date(this.now).toISOString()
    const started = Date.now()
    const result = await this.post(sub.url, body, {
      'webhook-id': webhookId,
      'webhook-timestamp': String(timestamp),
      'webhook-signature': signature,
      'webhook-attempt': String(attempt),
    })
    const record = await this.recordDelivery({
      subscriptionId: sub.id,
      ownerId: sub.ownerId,
      eventId: event.id,
      eventSeq: event.seq,
      webhookId,
      attempt,
      replay,
      timestamp: startedAt,
      durationMs: Math.max(0, Date.now() - started),
      outcome: result.ok ? 'delivered' : (result.kind ?? 'network_error'),
      httpStatus: result.status,
      error: result.ok ? null : (result.error ?? `HTTP ${result.status}`),
    })
    return { ...result, record }
  }

  private async updateSubscription(id: string, patch: Partial<StoredWebhookSubscription>): Promise<boolean> {
    const removed: Array<{ sub: StoredWebhookSubscription; reason: 'expired' | 'deleted' }> = []
    const updated = await withLock(this.lockDir, 'webhooks', async () => {
      const file = await this.prune(await this.readFile(), removed)
      const index = file.subscriptions.findIndex((sub) => sub.id === id)
      if (index < 0) return false
      file.subscriptions[index] = { ...file.subscriptions[index]!, ...patch }
      await this.writeFile(file)
      return true
    })
    this.announce(removed)
    return updated
  }

  private filterFor(sub: StoredWebhookSubscription): (event: EventRecord) => boolean {
    if (sub.name === 'file.changed') {
      const path = typeof sub.arguments.path === 'string' ? sub.arguments.path : ''
      const scope = typeof sub.arguments.scope === 'string' ? sub.arguments.scope : 'workspace'
      return (event) => event.data.path === path && event.data.scope === scope
    }
    return eventArgumentsFilter(sub.name, sub.arguments)
  }

  private async processSubscription(sub: StoredWebhookSubscription): Promise<void> {
    if (!sub.secretDigest) return
    const maxAttempts = envInt('AGENT_ENV_EVENTS_WEBHOOK_MAX_ATTEMPTS', WEBHOOK_DEFAULT_MAX_ATTEMPTS)
    const baseBackoff = envInt('AGENT_ENV_EVENTS_WEBHOOK_BACKOFF_MS', WEBHOOK_DEFAULT_BACKOFF_MS)
    const page = await this.events.list({
      access: sub.operator ? { operator: true } : { ownerId: sub.ownerId },
      name: sub.name,
      cursor: sub.cursor,
      limit: 10,
      filter: this.filterFor(sub),
    })
    for (const event of page.events) {
      if (this.stopped) return
      let result: DeliveryAttemptResult = { ok: false, status: null, error: 'not attempted', kind: 'network_error', record: { id: '', seq: 0, subscriptionId: sub.id, eventId: event.id, eventSeq: event.seq, webhookId: '', attempt: 0, replay: false, timestamp: '', durationMs: 0, outcome: 'network_error', httpStatus: null, error: null } }
      let attempts = 0
      for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
        attempts = attempt
        result = await this.deliverOnce(sub, event, attempt)
        const at = new Date(this.now).toISOString()
        if (result.ok) {
          await this.updateSubscription(sub.id, {
            cursor: Buffer.from(JSON.stringify({ v: 1, seq: event.seq }), 'utf8').toString('base64url'),
            lastAttemptAt: at,
            lastDeliveredAt: at,
            lastStatus: 'delivered',
            lastError: null,
          })
          break
        }
        if (attempt < maxAttempts) {
          const delay = Math.min(baseBackoff * 2 ** (attempt - 1), 10_000)
          if (this.stopped) return
          await sleep(delay)
        } else {
          await this.updateSubscription(sub.id, {
            cursor: Buffer.from(JSON.stringify({ v: 1, seq: event.seq }), 'utf8').toString('base64url'),
            lastAttemptAt: at,
            lastStatus: 'failed',
            lastError: result.error ?? `HTTP ${result.status}`,
          })
        }
      }
      if (!result.ok && attempts >= maxAttempts) continue
      if (this.stopped) return
    }
  }

  private enqueue<T>(subscriptionId: string, task: () => Promise<T>): Promise<T> {
    const previous = this.queues.get(subscriptionId) ?? Promise.resolve()
    const run = previous.catch(() => undefined).then(task)
    const tail = run.then(() => undefined, () => undefined)
    this.queues.set(subscriptionId, tail)
    tail.finally(() => {
      if (this.queues.get(subscriptionId) === tail) this.queues.delete(subscriptionId)
    })
    return run
  }

  private replayLimit(): number {
    return envInt('AGENT_ENV_EVENTS_WEBHOOK_REPLAY_PER_MINUTE', WEBHOOK_DEFAULT_REPLAY_PER_MINUTE)
  }

  private takeReplayBudget(ownerKey: string, count: number): void {
    if (count <= 0) return
    const max = this.replayLimit()
    const now = Date.now()
    const current = this.replayWindows.get(ownerKey)
    const window = current && now - current.start < 60_000 ? current : { start: now, count: 0 }
    if (window.count + count > max) {
      this.replayWindows.set(ownerKey, window)
      throw new WebhookError(-32000, `Webhook replay rate limit exceeded (${max} events per minute).`, {
        limit: max,
        hint: 'Wait for the window to reset or replay fewer events per call.',
      })
    }
    window.count += count
    this.replayWindows.set(ownerKey, window)
  }

  async replay(input: {
    access: EventAccess
    subscriptionId: string
    webhookId?: string
    cursor?: string
    limit?: number
  }): Promise<{ subscriptionId: string; replayed: number; delivered: number; failed: number; deliveries: PublicWebhookDeliveryRecord[] }> {
    if (!webhooksEnabled()) {
      throw new WebhookError(-32000, 'Webhook delivery is disabled. Set AGENT_ENV_EVENTS_WEBHOOK_ENABLED=1 to enable events/replay.', {
        hint: 'Set AGENT_ENV_EVENTS_WEBHOOK_ENABLED=1, or use events/poll or events/stream.',
      })
    }
    const file = await this.readFile()
    const sub = file.subscriptions.find((item) => item.id === input.subscriptionId)
    if (!sub || (!input.access.operator && sub.ownerId !== input.access.ownerId)) {
      throw new WebhookError(-32602, `Unknown webhook subscription "${input.subscriptionId}".`, {
        hint: 'Call events/subscriptions to list subscriptions visible to this token.',
      })
    }
    if (Date.parse(sub.expiresAt) <= this.now) {
      throw new WebhookError(-32602, `Webhook subscription "${input.subscriptionId}" has expired.`, {
        hint: 'Create a new subscription with events/subscribe.',
      })
    }
    if (!sub.secretDigest) {
      throw new WebhookError(-32602, `Webhook subscription "${input.subscriptionId}" has no signing secret; create a new subscription with events/subscribe.`, {
        hint: 'Call events/subscribe to get a new secret, then events/unsubscribe the old subscription.',
      })
    }
    const access: EventAccess = sub.operator ? { operator: true } : { ownerId: sub.ownerId }
    const targets: EventRecord[] = []
    if (input.webhookId !== undefined && input.webhookId !== '') {
      const deliveries = this.pruneDeliveries(await this.readDeliveries(), this.now)
      const original = deliveries.entries.find((entry) => entry.subscriptionId === sub.id && entry.webhookId === input.webhookId)
      if (!original) {
        throw new WebhookError(-32602, `Unknown webhook-id "${input.webhookId}" for this subscription.`, {
          hint: 'Pass a webhook-id from events/deliveries, or use cursor.',
        })
      }
      const page = await this.events.list({ access, cursor: encodeEventCursor(original.eventSeq - 1), limit: 1 })
      const event = page.events.find((item) => item.seq === original.eventSeq)
      if (!event) {
        throw new WebhookError(-32602, `Event ${original.eventId} is no longer in the retained buffer.`, {
          hint: 'Replay only events that are still in the event buffer.',
        })
      }
      targets.push(event)
    } else if (input.cursor !== undefined && input.cursor !== '') {
      if (decodeEventCursor(input.cursor) === null) {
        throw new WebhookError(-32602, 'Invalid events/replay cursor. Pass a cursor from events/poll or events/stream.')
      }
      const limit = Math.min(Math.max(input.limit ?? 10, 1), 10)
      const page = await this.events.list({
        access,
        name: sub.name,
        cursor: input.cursor,
        limit,
        filter: this.filterFor(sub),
      })
      targets.push(...page.events)
    } else {
      throw new WebhookError(-32602, 'events/replay needs webhookId or cursor.', {
        hint: 'Pass webhookId from events/deliveries, or cursor from events/poll or events/stream.',
      })
    }
    this.takeReplayBudget(sub.ownerId, targets.length)
    const maxAttempts = envInt('AGENT_ENV_EVENTS_WEBHOOK_MAX_ATTEMPTS', WEBHOOK_DEFAULT_MAX_ATTEMPTS)
    const baseBackoff = envInt('AGENT_ENV_EVENTS_WEBHOOK_BACKOFF_MS', WEBHOOK_DEFAULT_BACKOFF_MS)
    const records: PublicWebhookDeliveryRecord[] = []
    await this.enqueue(sub.id, async () => {
      for (const event of targets) {
        if (this.stopped) return
        for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
          const result = await this.deliverOnce(sub, event, attempt, true)
          records.push(result.record)
          if (result.ok) break
          if (attempt < maxAttempts) {
            const delay = Math.min(baseBackoff * 2 ** (attempt - 1), 10_000)
            if (this.stopped) return
            await sleep(delay)
          }
        }
      }
    })
    const delivered = records.filter((record) => record.outcome === 'delivered').length
    return {
      subscriptionId: sub.id,
      replayed: targets.length,
      delivered,
      failed: records.filter((record) => record.outcome !== 'delivered').length,
      deliveries: records,
    }
  }

  private kick(): void {
    if (this.stopped) return
    void this.tick().catch(() => undefined)
  }

  private async tick(): Promise<void> {
    if (this.stopped || !webhooksEnabled()) return
    try {
      await this.cleanup()
    } catch {
      return
    }
    const file = await this.readFile()
    const now = this.now
    for (const sub of file.subscriptions) {
      if (this.queues.has(sub.id) || Date.parse(sub.expiresAt) <= now || !sub.secretDigest) continue
      const task = this.enqueue(sub.id, () => this.processSubscription(sub))
        .catch(() => undefined)
        .then(() => undefined)
      this.running.add(task)
      void task.finally(() => {
        this.running.delete(task)
      })
    }
  }

  start(): void {
    if (this.timer) return
    this.stopped = false
    const loop = (): void => {
      if (this.stopped) return
      void this.tick().catch(() => undefined)
      const pollMs = Math.min(Math.max(envInt('AGENT_ENV_EVENTS_WEBHOOK_POLL_MS', WEBHOOK_DEFAULT_POLL_MS), 20), 5_000)
      this.timer = setTimeout(loop, pollMs)
      this.timer.unref?.()
    }
    loop()
  }

  async stop(): Promise<void> {
    this.stopped = true
    if (this.timer) {
      clearTimeout(this.timer)
      this.timer = null
    }
    await Promise.allSettled([...this.running, ...this.queues.values()])
  }
}
