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
import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto'
import { lookup } from 'node:dns/promises'
import http from 'node:http'
import https from 'node:https'
import { BlockList, isIP } from 'node:net'
import { join } from 'node:path'

import { byteLimitFromEnv } from '../lib/bounded-read.js'
import { embeddedIpv4Address, isPrivateOrReservedIp } from '../lib/ssrf.js'
import { ensureDir, writeFileAtomic } from '../lib/fsx.js'
import { readJsonStateFile } from '../lib/json-store.js'
import { withLock } from '../lib/lock.js'
import { decodeEventCursor, encodeEventCursor, eventArgumentsFilter, type EventAccess, type EventName, type EventRecord, type EventStore } from './events.js'
import type { TokenStore } from './tokens.js'

export const WEBHOOK_SECRET_PREFIX = 'whsec_'
export const WEBHOOK_MAX_BYTES = 256 * 1024
/** R195: bounded read for the webhook and delivery state files (1 MiB by default, 4x the write limit). */
export const WEBHOOK_STATE_MAX_BYTES_DEFAULT = 4 * WEBHOOK_MAX_BYTES
export const WEBHOOK_DEFAULT_TTL_MS = 24 * 3600_000
export const WEBHOOK_DEFAULT_MAX_PER_TOKEN = 5
export const WEBHOOK_DEFAULT_MAX_TOTAL = 50
/** SEP-3415 webhook retry queue: 5 s, 30 s, 2 min, 5 min after the first try. */
export const WEBHOOK_RETRY_DELAYS_MS = Object.freeze([5_000, 30_000, 120_000, 300_000] as const)
export const WEBHOOK_DEFAULT_MAX_ATTEMPTS = 1 + WEBHOOK_RETRY_DELAYS_MS.length
/** Legacy override base used only when AGENT_ENV_EVENTS_WEBHOOK_BACKOFF_MS is set (tests). */
export const WEBHOOK_DEFAULT_BACKOFF_MS = 500
export const WEBHOOK_DEFAULT_TIMEOUT_MS = 5_000
export const WEBHOOK_DEFAULT_MAX_BODY_BYTES = 16 * 1024
export const WEBHOOK_DEFAULT_MAX_RESPONSE_BYTES = 64 * 1024
export const WEBHOOK_DEFAULT_POLL_MS = 200
export const WEBHOOK_DEFAULT_REPLAY_PER_MINUTE = 10
export const WEBHOOK_DEFAULT_DELIVERIES_MAX_ENTRIES = 500
export const WEBHOOK_REFRESH_BEFORE_RATIO = 0.8
/** R546: bounded durable retry queue and dead-letter store. */
export const WEBHOOK_QUEUE_MAX_PENDING = 500
export const WEBHOOK_QUEUE_MAX_DEAD_LETTERS = 500

function isWebhookFile(value: unknown): boolean {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value) &&
    Array.isArray((value as Partial<WebhookFile>).subscriptions)
}

function isDeliveryFile(value: unknown): boolean {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value) &&
    Array.isArray((value as Partial<DeliveryFile>).entries)
}

function isWebhookQueueFile(value: unknown): boolean {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value) &&
    Array.isArray((value as Partial<WebhookQueueFile>).pending) &&
    Array.isArray((value as Partial<WebhookQueueFile>).deadLetters)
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

function devEnvironment(): boolean {
  return (process.env.NODE_ENV ?? '').trim().toLowerCase() !== 'production'
}

/** R545: trustedOrigins and local test URL switches work only outside production. */
export function webhookTrustedOrigins(raw = process.env.AGENT_ENV_EVENTS_WEBHOOK_TRUSTED_ORIGINS): string[] {
  if (!devEnvironment() || !raw) return []
  const origins: string[] = []
  for (const part of raw.split(',')) {
    const entry = part.trim()
    if (!entry) continue
    try {
      const parsed = new URL(entry)
      if (parsed.origin === entry && (parsed.protocol === 'https:' || parsed.protocol === 'http:')) origins.push(entry)
    } catch {
      // Ignore a malformed origin: it never grants an exception.
    }
  }
  return origins
}

function allowHttp(): boolean {
  return devEnvironment() && process.env.AGENT_ENV_EVENTS_WEBHOOK_ALLOW_HTTP === '1'
}

function allowPrivate(): boolean {
  return devEnvironment() && process.env.AGENT_ENV_EVENTS_WEBHOOK_ALLOW_PRIVATE === '1'
}

function retryDelayMs(attempt: number): number {
  const raw = process.env.AGENT_ENV_EVENTS_WEBHOOK_RETRY_DELAYS_MS
  if (raw) {
    const parsed = raw.split(',').map((part) => Number.parseInt(part.trim(), 10))
    if (parsed.length > 0 && parsed.every((value) => Number.isFinite(value) && value >= 0)) {
      return parsed[Math.min(attempt - 1, parsed.length - 1)] ?? 0
    }
  }
  if (process.env.AGENT_ENV_EVENTS_WEBHOOK_BACKOFF_MS) {
    const base = envInt('AGENT_ENV_EVENTS_WEBHOOK_BACKOFF_MS', WEBHOOK_DEFAULT_BACKOFF_MS)
    return Math.min(base * 2 ** (attempt - 1), 10_000)
  }
  return WEBHOOK_RETRY_DELAYS_MS[Math.min(attempt - 1, WEBHOOK_RETRY_DELAYS_MS.length - 1)] ?? 300_000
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
  return isPrivateOrReservedIp(address)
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

const METADATA_ONLY_HOSTNAMES = new Set(['metadata', 'metadata.google.internal', 'metadata.goog', 'instance-data'])
const METADATA_ONLY_ADDRESSES = new Set(['169.254.169.254', '169.254.170.2', '100.100.100.200', 'fd00:ec2::254'])

function isAlwaysBlockedWebhookAddress(address: string): boolean {
  const clean = address.replace(/^\[|\]$/g, '').split('%')[0]?.toLowerCase() ?? ''
  if (METADATA_ONLY_ADDRESSES.has(clean)) return true
  const embedded = embeddedIpv4Address(clean)
  if (embedded && (METADATA_ONLY_ADDRESSES.has(embedded) || /^169\.254\./.test(embedded))) return true
  return /^fe[89ab][0-9a-f]?:/.test(clean)
}

export async function validateWebhookTarget(raw: string, options?: { allowHttp?: boolean; allowPrivate?: boolean; trustedOrigins?: readonly string[] }): Promise<WebhookTarget> {
  let url: URL
  try {
    url = new URL(raw)
  } catch {
    throw new WebhookError(-32602, 'Webhook URL is not a valid URL.', { hint: 'Use an https:// URL of your endpoint.' })
  }
  const trusted = (options?.trustedOrigins ?? webhookTrustedOrigins()).includes(url.origin)
  const httpAllowed = trusted || (options?.allowHttp ?? allowHttp())
  const privateAllowed = trusted || (options?.allowPrivate ?? allowPrivate())
  if (url.protocol !== 'https:' && !(httpAllowed && url.protocol === 'http:')) {
    throw new WebhookError(-32602, 'Webhook URL must use https://. Plain http is refused.', { hint: 'Use an https:// URL, or set AGENT_ENV_EVENTS_WEBHOOK_ALLOW_HTTP=1 only for local tests (ignored in production).' })
  }
  if (url.username || url.password) {
    throw new WebhookError(-32602, 'Webhook URL must not contain credentials.', { hint: 'Remove the user and password from the URL.' })
  }
  const host = url.hostname.replace(/^\[|\]$/g, '').toLowerCase()
  if (!host || host.includes('%')) {
    throw new WebhookError(-32602, 'Webhook URL needs a plain host name or IP address.')
  }
  if (METADATA_ONLY_HOSTNAMES.has(host) || host === '169.254.169.254' || host === 'fd00:ec2::254') {
    throw new WebhookError(-32602, `Webhook host ${host} is a metadata address and is refused.`, { reason: 'private_address' })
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
  for (const entry of addresses) {
    if (isAlwaysBlockedWebhookAddress(entry.address)) {
      throw new WebhookError(-32602, `Webhook URL resolves to a metadata or link-local address (${entry.address}) and is refused.`, { reason: 'private_address' })
    }
    if (!privateAllowed && isPrivateAddress(entry.address)) {
      throw new WebhookError(-32602, `Webhook URL resolves to a private, loopback, link-local or metadata address (${entry.address}) and is refused.`, { reason: 'private_address' })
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

/** Draft ChatGPT secret: `whsec_` + standard base64 of a 24-64 byte key. */
function parseDraftSecret(secret: string): Buffer {
  const fail = (): WebhookError => new WebhookError(-32602, 'Webhook delivery.secret must be "whsec_" followed by base64 of a 24-64 byte signing key.', {
    reason: 'invalid_secret',
  })
  if (!secret.startsWith(WEBHOOK_SECRET_PREFIX)) throw fail()
  const encoded = secret.slice(WEBHOOK_SECRET_PREFIX.length)
  if (!/^[A-Za-z0-9+/]+={0,2}$/.test(encoded) || encoded.length % 4 !== 0) throw fail()
  const key = Buffer.from(encoded, 'base64')
  if (key.length < 24 || key.length > 64 || key.toString('base64') !== encoded) throw fail()
  return key
}

function canonicalJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(',')}]`
  if (value && typeof value === 'object') {
    const obj = value as Record<string, unknown>
    return `{${Object.keys(obj).sort().map((key) => `${JSON.stringify(key)}:${canonicalJson(obj[key])}`).join(',')}}`
  }
  return JSON.stringify(value) ?? 'null'
}

function draftSubscriptionId(ownerId: string, name: EventName, args: Record<string, unknown>, url: string): string {
  const digest = createHash('sha256').update(canonicalJson({ ownerId, name, arguments: args, url })).digest('hex')
  return `wsub_${digest.slice(0, 32)}`
}

interface StoredWebhookSubscription {
  id: string
  ownerId: string
  /** True when the owner token is the operator; it sees and receives all events. */
  operator?: boolean
  name: EventName
  url: string
  arguments: Record<string, unknown>
  protocol: 'legacy' | 'draft'
  createdAt: string
  expiresAt: string
  refreshBefore: string
  truncated: boolean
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
  protocol: 'legacy' | 'draft'
  createdAt: string
  expiresAt: string
  refreshBefore: string
  truncated: boolean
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

export interface WebhookQueueEntry {
  id: string
  seq: number
  subscriptionId: string
  ownerId: string
  eventId: string
  eventSeq: number
  webhookId: string
  attempts: number
  createdAt: string
  nextAttemptAt: string
  lastAttemptAt: string | null
  lastOutcome: string | null
  lastHttpStatus: number | null
  lastDurationMs: number | null
  lastError: string | null
}

/** Light queue view: no owner id and no error text that could carry a URL. */
export type PublicWebhookQueueEntry = Omit<WebhookQueueEntry, 'ownerId' | 'lastError'>

export interface WebhookDeadLetterEntry extends WebhookQueueEntry {
  deadLetteredAt: string
  reason: string
}

export type PublicWebhookDeadLetterEntry = Omit<WebhookDeadLetterEntry, 'ownerId' | 'lastError'>

interface WebhookQueueFile {
  version: 1
  nextSeq: number
  pending: WebhookQueueEntry[]
  deadLetters: WebhookDeadLetterEntry[]
}

export interface WebhookQueueView {
  pending: PublicWebhookQueueEntry[]
  deadLetters: PublicWebhookDeadLetterEntry[]
  counts: { pending: number; due: number; deadLetters: number }
}

function publicQueueEntry(entry: WebhookQueueEntry): PublicWebhookQueueEntry {
  const { ownerId: _ownerId, lastError: _lastError, ...rest } = entry
  return rest
}

function publicDeadLetter(entry: WebhookDeadLetterEntry): PublicWebhookDeadLetterEntry {
  const { ownerId: _ownerId, lastError: _lastError, ...rest } = entry
  return rest
}

function publicView(sub: StoredWebhookSubscription, now: number): PublicWebhookSubscription {
  return {
    id: sub.id,
    name: sub.name,
    url: sub.url,
    arguments: sub.arguments,
    protocol: sub.protocol,
    createdAt: sub.createdAt,
    expiresAt: sub.expiresAt,
    refreshBefore: sub.refreshBefore,
    truncated: sub.truncated,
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

export function formatWebhookBodyForUrl(
  rawUrl: string,
  payload: Record<string, unknown>,
  event: Pick<EventRecord, 'name' | 'description'>,
): string {
  try {
    const parsed = new URL(rawUrl)
    const host = parsed.hostname.toLowerCase()
    if (host === 'hooks.slack.com') {
      return JSON.stringify({
        text: `[MCP-AIO] ${event.name}: ${event.description}`.slice(0, 3000),
      })
    }
    if ((host === 'discord.com' || host === 'discordapp.com') && parsed.pathname.startsWith('/api/webhooks/')) {
      return JSON.stringify({
        content: `[MCP-AIO] **${event.name}**: ${event.description}`.slice(0, 1900),
      })
    }
    if (host === 'api.telegram.org' && /^\/bot[^/]+\/sendMessage$/i.test(parsed.pathname)) {
      const chatId = parsed.searchParams.get('chat_id') ?? ''
      return JSON.stringify({
        chat_id: chatId,
        text: `[MCP-AIO] ${event.name}: ${event.description}`.slice(0, 4000),
        disable_web_page_preview: true,
      })
    }
    if (host.endsWith('.webhook.office.com') || host.endsWith('.logic.azure.com')) {
      return JSON.stringify({
        '@type': 'MessageCard',
        '@context': 'http://schema.org/extensions',
        summary: `MCP-AIO ${event.name}`,
        title: `MCP-AIO: ${event.name}`,
        text: event.description.slice(0, 3000),
      })
    }
    if (host === 'chat.googleapis.com' && parsed.pathname.includes('/messages')) {
      return JSON.stringify({
        text: `[MCP-AIO] ${event.name}: ${event.description}`.slice(0, 4000),
      })
    }
    if (host === 'events.pagerduty.com' && parsed.pathname === '/v2/enqueue') {
      const routingKey = parsed.searchParams.get('routing_key') ?? ''
      return JSON.stringify({
        routing_key: routingKey,
        event_action: 'trigger',
        payload: {
          summary: `[MCP-AIO] ${event.name}: ${event.description}`.slice(0, 1024),
          source: 'mcp-aio',
          severity: 'warning',
        },
      })
    }
    if (host === 'ntfy.sh' && parsed.pathname.length > 1) {
      const topic = parsed.pathname.replace(/^\/+/, '').split('/')[0] ?? ''
      return JSON.stringify({
        topic,
        title: `MCP-AIO: ${event.name}`.slice(0, 200),
        message: event.description.slice(0, 4000),
        tags: ['robot'],
      })
    }
  } catch {
    // Fall through to standard JSON payload.
  }
  return JSON.stringify(payload)
}

export class WebhookService {
  readonly filePath: string
  readonly deliveriesPath: string
  readonly queuePath: string
  private timer: NodeJS.Timeout | null = null
  private stopped = false
  private poll: Promise<void> | null = null
  private pollRequested = false
  private readonly queues = new Map<string, Promise<void>>()
  private readonly running = new Set<Promise<void>>()
  private readonly replayWindows = new Map<string, { start: number; count: number }>()

  constructor(private readonly events: EventStore, private readonly tokens: TokenStore) {
    this.filePath = join(events.dir, 'webhooks.json')
    this.deliveriesPath = join(events.dir, 'webhook-deliveries.json')
    this.queuePath = join(events.dir, 'webhook-queue.json')
  }

  private get lockDir(): string {
    return this.events.lockDir
  }

  private get now(): number {
    return this.events.now()
  }

  private async readFile(): Promise<WebhookFile> {
    const read = await readJsonStateFile(this.filePath, {
      store: 'webhooks',
      validate: isWebhookFile,
      maxBytes: byteLimitFromEnv('AGENT_ENV_WEBHOOK_STATE_MAX_BYTES', WEBHOOK_STATE_MAX_BYTES_DEFAULT),
    })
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
      .map((sub): StoredWebhookSubscription => ({
        ...sub,
        arguments: sub.arguments && typeof sub.arguments === 'object' && !Array.isArray(sub.arguments) ? sub.arguments : {},
        protocol: sub.protocol === 'draft' ? 'draft' : 'legacy',
        refreshBefore: typeof sub.refreshBefore === 'string' ? sub.refreshBefore : sub.expiresAt,
        truncated: Boolean(sub.truncated),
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
    if (removed.length > 0) await this.dropPendingFor(removed.map((item) => item.sub.id))
    this.announce(removed)
  }

  /** R546: queued retries of a removed, expired or revoked subscription are dropped. */
  private async dropPendingFor(subscriptionIds: string[]): Promise<void> {
    if (subscriptionIds.length === 0) return
    const ids = new Set(subscriptionIds)
    const file = await this.readQueue().catch(() => null)
    if (!file || !file.pending.some((entry) => ids.has(entry.subscriptionId))) return
    await this.updateQueue((queue) => {
      queue.pending = queue.pending.filter((entry) => !ids.has(entry.subscriptionId))
    })
  }

  private async readDeliveries(): Promise<DeliveryFile> {
    const read = await readJsonStateFile(this.deliveriesPath, {
      store: 'webhook-deliveries',
      validate: isDeliveryFile,
      maxBytes: byteLimitFromEnv('AGENT_ENV_WEBHOOK_STATE_MAX_BYTES', WEBHOOK_STATE_MAX_BYTES_DEFAULT),
    })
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

  private async readQueue(): Promise<WebhookQueueFile> {
    const read = await readJsonStateFile(this.queuePath, {
      store: 'webhook-queue',
      validate: isWebhookQueueFile,
      maxBytes: byteLimitFromEnv('AGENT_ENV_WEBHOOK_STATE_MAX_BYTES', WEBHOOK_STATE_MAX_BYTES_DEFAULT),
    })
    if (!read.ok) throw read.error
    if (read.missing) return { version: 1, nextSeq: 1, pending: [], deadLetters: [] }
    const parsed = read.value as WebhookQueueFile
    const validBase = (entry: unknown): entry is WebhookQueueEntry => {
      if (!entry || typeof entry !== 'object') return false
      const item = entry as Partial<WebhookQueueEntry>
      return typeof item.id === 'string' && typeof item.seq === 'number' &&
        typeof item.subscriptionId === 'string' && typeof item.ownerId === 'string' &&
        typeof item.eventId === 'string' && typeof item.eventSeq === 'number' &&
        typeof item.webhookId === 'string' && typeof item.attempts === 'number' &&
        typeof item.createdAt === 'string' && typeof item.nextAttemptAt === 'string'
    }
    const pending = parsed.pending.filter(validBase).map((entry) => ({
      ...entry,
      lastAttemptAt: typeof entry.lastAttemptAt === 'string' ? entry.lastAttemptAt : null,
      lastOutcome: typeof entry.lastOutcome === 'string' ? entry.lastOutcome : null,
      lastHttpStatus: typeof entry.lastHttpStatus === 'number' ? entry.lastHttpStatus : null,
      lastDurationMs: typeof entry.lastDurationMs === 'number' ? entry.lastDurationMs : null,
      lastError: typeof entry.lastError === 'string' ? entry.lastError.slice(0, 200) : null,
    }))
    const deadLetters = parsed.deadLetters.filter((entry): entry is WebhookDeadLetterEntry =>
      validBase(entry) && typeof (entry as Partial<WebhookDeadLetterEntry>).deadLetteredAt === 'string' &&
      typeof (entry as Partial<WebhookDeadLetterEntry>).reason === 'string',
    ).map((entry) => ({
      ...entry,
      lastAttemptAt: typeof entry.lastAttemptAt === 'string' ? entry.lastAttemptAt : null,
      lastOutcome: typeof entry.lastOutcome === 'string' ? entry.lastOutcome : null,
      lastHttpStatus: typeof entry.lastHttpStatus === 'number' ? entry.lastHttpStatus : null,
      lastDurationMs: typeof entry.lastDurationMs === 'number' ? entry.lastDurationMs : null,
      lastError: typeof entry.lastError === 'string' ? entry.lastError.slice(0, 200) : null,
    }))
    const nextFromEntries = [...pending, ...deadLetters].reduce((max, entry) => Math.max(max, entry.seq + 1), 1)
    const nextSeq = typeof parsed.nextSeq === 'number' && Number.isFinite(parsed.nextSeq)
      ? Math.max(parsed.nextSeq, nextFromEntries)
      : nextFromEntries
    return { version: 1, nextSeq, pending: pending.sort((a, b) => a.seq - b.seq), deadLetters }
  }

  private pruneQueue(file: WebhookQueueFile): WebhookQueueFile {
    const pending = file.pending.length > WEBHOOK_QUEUE_MAX_PENDING
      ? file.pending.slice(file.pending.length - WEBHOOK_QUEUE_MAX_PENDING)
      : file.pending
    const deadLetters = file.deadLetters.length > WEBHOOK_QUEUE_MAX_DEAD_LETTERS
      ? file.deadLetters.slice(file.deadLetters.length - WEBHOOK_QUEUE_MAX_DEAD_LETTERS)
      : file.deadLetters
    return { ...file, pending, deadLetters }
  }

  private async updateQueue<T>(mutate: (file: WebhookQueueFile) => T | Promise<T>): Promise<T> {
    await ensureDir(this.events.dir)
    return withLock(this.lockDir, 'webhook-queue', async () => {
      const file = this.pruneQueue(await this.readQueue())
      const result = await mutate(file)
      const next = this.pruneQueue(file)
      await writeFileAtomic(this.queuePath, `${JSON.stringify(next)}\n`)
      return result
    })
  }

  private async queueView(access: EventAccess, subscriptionId: string | undefined, now: number): Promise<WebhookQueueView> {
    const file = this.pruneQueue(await this.readQueue())
    const visible = (entry: WebhookQueueEntry): boolean =>
      (access.operator || (Boolean(access.ownerId) && entry.ownerId === access.ownerId)) &&
      (!subscriptionId || entry.subscriptionId === subscriptionId)
    const pending = file.pending.filter(visible)
    const deadLetters = file.deadLetters.filter(visible)
    return {
      pending: pending.slice(0, 100).map(publicQueueEntry),
      deadLetters: deadLetters.slice(0, 100).map(publicDeadLetter),
      counts: {
        pending: pending.length,
        due: pending.filter((entry) => Date.parse(entry.nextAttemptAt) <= now).length,
        deadLetters: deadLetters.length,
      },
    }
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
    /** R546: durable retry queue and dead letters, filtered like deliveries. */
    queue: WebhookQueueView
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
    const queue = await this.queueView(query.access, subscriptionFilter, this.now)
    return {
      deliveries: page.map(publicDelivery),
      summary,
      cursor: encodeEventCursor(hasMore ? lastSeq : Math.max(lastSeq, fromSeq)),
      hasMore,
      truncated: file.entries.length > 0 && fromSeq > 0 && fromSeq < oldestSeq - 1,
      queue,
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
    const args = this.normalizeArguments(input.name, input.arguments)
    const target = await validateWebhookTarget(input.url)
    const ttlMs = Math.min(Math.max(input.ttlMs ?? envInt('AGENT_ENV_EVENTS_WEBHOOK_TTL_MS', WEBHOOK_DEFAULT_TTL_MS), 100), 7 * 24 * 3600_000)
    const expiresAt = new Date(this.now + ttlMs).toISOString()
    const refreshBefore = new Date(this.now + Math.floor(ttlMs * WEBHOOK_REFRESH_BEFORE_RATIO)).toISOString()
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
        protocol: 'legacy',
        createdAt: new Date(this.now).toISOString(),
        expiresAt,
        refreshBefore,
        truncated: false,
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

  /** Draft ChatGPT/OpenAI Events contract: client-supplied secret, deterministic ID, callback verification. */
  async subscribeDraft(input: {
    access: EventAccess
    name: EventName
    url: string
    secret: string
    arguments?: Record<string, unknown>
    cursor?: string | null
    ttlMs?: number
  }): Promise<{ id: string; refreshBefore: string; cursor: string; truncated: boolean }> {
    if (!webhooksEnabled()) {
      throw new WebhookError(-32000, 'Webhook delivery is disabled. Set AGENT_ENV_EVENTS_WEBHOOK_ENABLED=1 to enable events/subscribe.', {
        hint: 'Set AGENT_ENV_EVENTS_WEBHOOK_ENABLED=1, or use events/poll or events/stream.',
      })
    }
    if (!input.access.ownerId) {
      throw new WebhookError(-32000, 'Webhook subscriptions need a token-owned caller.', { hint: 'Call events/subscribe with an API token.' })
    }
    const ownerId = input.access.ownerId
    const args = this.normalizeArguments(input.name, input.arguments)
    const key = parseDraftSecret(input.secret)
    const target = await validateWebhookTarget(input.url)
    const url = target.url.toString()
    const id = draftSubscriptionId(ownerId, input.name, args, url)
    if (typeof input.cursor === 'string' && decodeEventCursor(input.cursor) === null) {
      throw new WebhookError(-32602, 'Invalid events/subscribe cursor. Pass a cursor returned by this server.')
    }
    const existingFile = await this.readFile()
    const existing = existingFile.subscriptions.find((sub) => sub.id === id && sub.ownerId === ownerId)
    const requestedCursor = typeof input.cursor === 'string' ? input.cursor : undefined
    const chosenCursor = requestedCursor ?? existing?.cursor ?? await this.events.latestCursor()
    const page = await this.events.list({
      access: input.access,
      name: input.name,
      cursor: chosenCursor,
      limit: 1,
      filter: this.filterForArgs(input.name, args),
    })
    const truncated = page.truncated
    await this.sendDraftChallenge(url, key, id)
    const ttlMs = Math.min(Math.max(input.ttlMs ?? envInt('AGENT_ENV_EVENTS_WEBHOOK_TTL_MS', WEBHOOK_DEFAULT_TTL_MS), 100), 7 * 24 * 3600_000)
    const expiresAt = new Date(this.now + ttlMs).toISOString()
    const refreshBefore = new Date(this.now + Math.floor(ttlMs * WEBHOOK_REFRESH_BEFORE_RATIO)).toISOString()
    const digest = key.toString('hex')
    const removed: Array<{ sub: StoredWebhookSubscription; reason: 'expired' | 'deleted' }> = []
    let created = false
    await withLock(this.lockDir, 'webhooks', async () => {
      const file = await this.prune(await this.readFile(), removed)
      const index = file.subscriptions.findIndex((sub) => sub.id === id)
      if (index >= 0) {
        const current = file.subscriptions[index]!
        if (current.ownerId !== ownerId) {
          throw new WebhookError(-32602, 'Unknown webhook subscription.', { hint: 'Call events/subscriptions to list subscriptions visible to this token.' })
        }
        file.subscriptions[index] = {
          ...current,
          name: input.name,
          url,
          arguments: args,
          protocol: 'draft',
          expiresAt,
          refreshBefore,
          truncated,
          secretDigest: digest,
          cursor: chosenCursor,
        }
        await this.writeFile(file)
        return
      }
      const maxPerToken = envInt('AGENT_ENV_EVENTS_WEBHOOK_MAX_PER_TOKEN', WEBHOOK_DEFAULT_MAX_PER_TOKEN)
      const maxTotal = envInt('AGENT_ENV_EVENTS_WEBHOOK_MAX_TOTAL', WEBHOOK_DEFAULT_MAX_TOTAL)
      const owned = file.subscriptions.filter((sub) => sub.ownerId === ownerId).length
      if (owned >= maxPerToken) {
        throw new WebhookError(-32000, `Too many webhook subscriptions for this token (limit ${maxPerToken}).`, { limit: maxPerToken, reason: 'token', hint: 'Remove one with events/unsubscribe.' })
      }
      if (file.subscriptions.length >= maxTotal) {
        throw new WebhookError(-32000, `Too many webhook subscriptions on this server (limit ${maxTotal}).`, { limit: maxTotal, reason: 'total', hint: 'Remove one with events/unsubscribe.' })
      }
      const sub: StoredWebhookSubscription = {
        id,
        ownerId,
        operator: Boolean(input.access.operator),
        name: input.name,
        url,
        arguments: args,
        protocol: 'draft',
        createdAt: new Date(this.now).toISOString(),
        expiresAt,
        refreshBefore,
        truncated,
        secretDigest: digest,
        cursor: chosenCursor,
        lastAttemptAt: null,
        lastDeliveredAt: null,
        lastStatus: null,
        lastError: null,
      }
      const next: WebhookFile = { ...file, subscriptions: [...file.subscriptions, sub] }
      await this.writeFile(next)
      created = true
    })
    this.announce(removed)
    if (created) this.events.emitListChanged(ownerId, { reason: 'created', subscriptionId: id, name: input.name })
    this.kick()
    return { id, refreshBefore, cursor: chosenCursor, truncated }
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
      await this.dropPendingFor([sub.id])
      this.events.emitListChanged(sub.ownerId, { reason: 'deleted', subscriptionId: sub.id, name: sub.name })
    }
    return removed
  }

  /** Draft unsubscribe by selector: owner-scoped deterministic ID, idempotent (missing = false). */
  async unsubscribeBySelector(access: EventAccess, input: {
    name: EventName
    arguments?: Record<string, unknown>
    url: string
  }): Promise<{ removed: boolean; id?: string }> {
    if (!webhooksEnabled()) {
      throw new WebhookError(-32000, 'Webhook delivery is disabled. Set AGENT_ENV_EVENTS_WEBHOOK_ENABLED=1 to enable events/unsubscribe.', {
        hint: 'Set AGENT_ENV_EVENTS_WEBHOOK_ENABLED=1, or use events/poll or events/stream.',
      })
    }
    if (!access.ownerId) return { removed: false }
    const ownerId = access.ownerId
    const args = this.normalizeArguments(input.name, input.arguments)
    let url: string
    try {
      url = new URL(input.url).toString()
    } catch {
      throw new WebhookError(-32602, 'Webhook URL is not a valid URL.', { hint: 'Use the callback URL from events/subscribe.' })
    }
    const id = draftSubscriptionId(ownerId, input.name, args, url)
    let removedSub: StoredWebhookSubscription | null = null
    const removedPruned: Array<{ sub: StoredWebhookSubscription; reason: 'expired' | 'deleted' }> = []
    const removed = await withLock(this.lockDir, 'webhooks', async () => {
      const file = await this.prune(await this.readFile(), removedPruned)
      const index = file.subscriptions.findIndex((sub) => sub.id === id && sub.ownerId === ownerId)
      if (index < 0) return false
      const sub = file.subscriptions[index]!
      removedSub = sub
      file.subscriptions.splice(index, 1)
      await this.writeFile(file)
      return true
    })
    this.announce(removedPruned)
    if (removed && removedSub) {
      const sub = removedSub as StoredWebhookSubscription
      await this.dropPendingFor([sub.id])
      this.events.emitListChanged(sub.ownerId, { reason: 'deleted', subscriptionId: sub.id, name: sub.name })
      return { removed: true, id: sub.id }
    }
    return { removed: false }
  }

  private draftCallbackError(reason: string): WebhookError {
    return new WebhookError(-32015, `CallbackEndpointError: webhook callback verification failed (${reason}).`, { reason })
  }

  /** Draft callback verification: POST verification challenge, require 2xx and a constant-time challenge echo. */
  private async sendDraftChallenge(rawUrl: string, key: Buffer, subscriptionId: string): Promise<void> {
    const challenge = randomBytes(24).toString('base64url')
    const body = JSON.stringify({ type: 'verification', challenge })
    const webhookId = `msg_verification_${randomBytes(6).toString('hex')}`
    const timestamp = Math.floor(this.now / 1000)
    const result = await this.post(rawUrl, body, {
      'webhook-id': webhookId,
      'webhook-timestamp': String(timestamp),
      'webhook-signature': signWebhook(key, webhookId, timestamp, body),
      'X-MCP-Subscription-Id': subscriptionId,
    })
    if (!result.ok) {
      throw this.draftCallbackError(result.kind === 'timeout' ? 'timeout' : 'challenge_failed')
    }
    let echoed: unknown
    try {
      const parsed = JSON.parse(result.body ?? '') as Record<string, unknown>
      echoed = parsed && typeof parsed === 'object' ? parsed.challenge : undefined
    } catch {
      echoed = undefined
    }
    if (typeof echoed !== 'string') throw this.draftCallbackError('challenge_failed')
    const expectedBytes = Buffer.from(challenge, 'utf8')
    const actualBytes = Buffer.from(echoed, 'utf8')
    if (expectedBytes.length !== actualBytes.length || !timingSafeEqual(expectedBytes, actualBytes)) {
      throw this.draftCallbackError('challenge_failed')
    }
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

  private async post(rawUrl: string, body: string, extraHeaders: Record<string, string>): Promise<{ ok: boolean; status: number | null; error?: string; kind?: string; body?: string }> {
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
      const finish = (result: { ok: boolean; status: number | null; error?: string; kind?: string; body?: string }): void => {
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
          const chunks: Buffer[] = []
          response.on('data', (chunk: Buffer) => {
            bytes += chunk.length
            if (bytes > maxResponseBytes) {
              request.destroy()
              finish({ ok: false, status, error: 'response body too large', kind: 'response_too_large' })
              return
            }
            chunks.push(chunk)
          })
          response.on('end', () => {
            const responseBody = Buffer.concat(chunks).toString('utf8')
            if (status >= 200 && status < 300) finish({ ok: true, status, kind: 'delivered', body: responseBody })
            else finish({ ok: false, status, error: `HTTP ${status}`, kind: 'http_error', body: responseBody })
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
    const digest = sub.secretDigest
    const draft = sub.protocol === 'draft'
    const webhookId = draft
      ? event.id
      : (replay
        ? `msg_replay_${sub.id}_${event.seq}_${randomBytes(4).toString('hex')}`
        : `msg_${sub.id}_${event.seq}`)
    const timestamp = Math.floor(this.now / 1000)
    const cursor = encodeEventCursor(event.seq)
    const payload = draft
      ? {
          eventId: event.id,
          name: event.name,
          timestamp: event.ts,
          data: event.data,
          cursor,
        }
      : {
          id: event.id,
          type: event.name,
          timestamp: event.ts,
          description: event.description,
          data: event.data,
          cursor,
          subscriptionId: sub.id,
        }
    const body = formatWebhookBodyForUrl(sub.url, payload, event)
    const signature = signWebhook(keyFromDigest(digest), webhookId, timestamp, body)
    const startedAt = new Date(this.now).toISOString()
    const started = Date.now()
    const result = await this.post(sub.url, body, {
      'webhook-id': webhookId,
      'webhook-timestamp': String(timestamp),
      'webhook-signature': signature,
      'webhook-attempt': String(attempt),
      ...(draft ? { 'X-MCP-Subscription-Id': sub.id } : {}),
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

  private normalizeArguments(name: EventName, raw?: Record<string, unknown>): Record<string, unknown> {
    const args = { ...(raw ?? {}) }
    if (name === 'file.changed') {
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
    return args
  }

  private filterForArgs(name: EventName, args: Record<string, unknown>): (event: EventRecord) => boolean {
    if (name === 'file.changed') {
      const path = typeof args.path === 'string' ? args.path : ''
      const scope = typeof args.scope === 'string' ? args.scope : 'workspace'
      return (event) => event.data.path === path && event.data.scope === scope
    }
    return eventArgumentsFilter(name, args)
  }

  private filterFor(sub: StoredWebhookSubscription): (event: EventRecord) => boolean {
    return this.filterForArgs(sub.name, sub.arguments)
  }

  private async enqueuePending(sub: StoredWebhookSubscription, event: EventRecord): Promise<WebhookQueueEntry | null> {
    return this.updateQueue((file) => {
      const existing = file.pending.find((entry) => entry.subscriptionId === sub.id && entry.eventSeq === event.seq)
      if (existing) return existing
      // A dead-lettered event is never retried automatically; advance past it
      // if a crash happened between dead-lettering and cursor persistence.
      if (file.deadLetters.some((entry) => entry.subscriptionId === sub.id && entry.eventSeq === event.seq)) return null
      const at = new Date(this.now).toISOString()
      const entry: WebhookQueueEntry = {
        id: `wq_${file.nextSeq.toString(36)}_${randomBytes(4).toString('hex')}`,
        seq: file.nextSeq,
        subscriptionId: sub.id,
        ownerId: sub.ownerId,
        eventId: event.id,
        eventSeq: event.seq,
        webhookId: `msg_${sub.id}_${event.seq}`,
        attempts: 0,
        createdAt: at,
        nextAttemptAt: at,
        lastAttemptAt: null,
        lastOutcome: null,
        lastHttpStatus: null,
        lastDurationMs: null,
        lastError: null,
      }
      file.nextSeq += 1
      file.pending.push(entry)
      return entry
    })
  }

  /** One durable attempt for a queued event; returns retry while another attempt is scheduled. */
  private async processPending(sub: StoredWebhookSubscription, pending: WebhookQueueEntry): Promise<'retry' | 'done'> {
    const access: EventAccess = sub.operator ? { operator: true } : { ownerId: sub.ownerId }
    const page = await this.events.list({ access, cursor: encodeEventCursor(pending.eventSeq - 1), limit: 1 })
    const event = page.events.find((item) => item.seq === pending.eventSeq)
    const at = new Date(this.now).toISOString()
    if (!event) {
      const reason = 'event is no longer retained'
      await this.updateQueue((file) => {
        file.pending = file.pending.filter((entry) => entry.id !== pending.id)
        file.deadLetters.push({
          ...pending, attempts: pending.attempts, lastAttemptAt: at, lastOutcome: 'event_gone',
          lastHttpStatus: null, lastDurationMs: null, lastError: reason, deadLetteredAt: at, reason: 'event_gone',
        })
      })
      await this.updateSubscription(sub.id, {
        cursor: encodeEventCursor(pending.eventSeq), lastAttemptAt: at, lastStatus: 'failed', lastError: reason,
      })
      return 'done'
    }
    const maxAttempts = envInt('AGENT_ENV_EVENTS_WEBHOOK_MAX_ATTEMPTS', WEBHOOK_DEFAULT_MAX_ATTEMPTS)
    const attempt = pending.attempts + 1
    const result = await this.deliverOnce(sub, event, attempt)
    const atAfter = new Date(this.now).toISOString()
    const lastError = result.ok ? null : (result.error ?? `HTTP ${result.status}`)
    if (result.ok) {
      await this.updateQueue((file) => {
        file.pending = file.pending.filter((entry) => entry.id !== pending.id)
      })
      await this.updateSubscription(sub.id, {
        cursor: encodeEventCursor(event.seq),
        lastAttemptAt: atAfter,
        lastDeliveredAt: atAfter,
        lastStatus: 'delivered',
        lastError: null,
      })
      return 'done'
    }
    if (attempt >= maxAttempts) {
      await this.updateQueue((file) => {
        file.pending = file.pending.filter((entry) => entry.id !== pending.id)
        file.deadLetters.push({
          ...pending,
          attempts: attempt,
          lastAttemptAt: atAfter,
          lastOutcome: result.record.outcome,
          lastHttpStatus: result.record.httpStatus,
          lastDurationMs: result.record.durationMs,
          lastError,
          deadLetteredAt: atAfter,
          reason: 'max_attempts',
        })
      })
      await this.updateSubscription(sub.id, {
        cursor: encodeEventCursor(event.seq),
        lastAttemptAt: atAfter,
        lastStatus: 'failed',
        lastError,
      })
      return 'done'
    }
    const nextAttemptAt = new Date(this.now + retryDelayMs(attempt)).toISOString()
    await this.updateQueue((file) => {
      const target = file.pending.find((entry) => entry.id === pending.id)
      if (!target) return
      target.attempts = attempt
      target.lastAttemptAt = atAfter
      target.lastOutcome = result.record.outcome
      target.lastHttpStatus = result.record.httpStatus
      target.lastDurationMs = result.record.durationMs
      target.lastError = lastError ? lastError.slice(0, 200) : null
      target.nextAttemptAt = nextAttemptAt
    })
    return 'retry'
  }

  private async processSubscription(sub: StoredWebhookSubscription): Promise<void> {
    if (!sub.secretDigest) return
    const access: EventAccess = sub.operator ? { operator: true } : { ownerId: sub.ownerId }
    let cursor = sub.cursor
    for (;;) {
      if (this.stopped) return
      const queue = await this.readQueue()
      const pending = queue.pending
        .filter((entry) => entry.subscriptionId === sub.id)
        .sort((a, b) => a.seq - b.seq)[0]
      if (pending) {
        if (Date.parse(pending.nextAttemptAt) > this.now) return
        const outcome = await this.processPending(sub, pending)
        if (outcome === 'retry') return
        cursor = encodeEventCursor(pending.eventSeq)
        continue
      }
      const page = await this.events.list({
        access,
        name: sub.name,
        cursor,
        limit: 1,
        filter: this.filterFor(sub),
      })
      const event = page.events[0]
      if (!event) return
      const queued = await this.enqueuePending(sub, event)
      if (!queued) {
        cursor = encodeEventCursor(event.seq)
        await this.updateSubscription(sub.id, {
          cursor, lastAttemptAt: new Date(this.now).toISOString(),
        })
        continue
      }
      // The next loop iteration owns the first durable attempt.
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
    const records: PublicWebhookDeliveryRecord[] = []
    await this.enqueue(sub.id, async () => {
      for (const event of targets) {
        if (this.stopped) return
        for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
          const result = await this.deliverOnce(sub, event, attempt, true)
          records.push(result.record)
          if (result.ok) break
          if (attempt < maxAttempts) {
            const delay = retryDelayMs(attempt)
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

  private kick(periodic = false): void {
    if (this.stopped) return
    // A slow cleanup must not build up overlapping polls waiting for the
    // same file lock. Explicit notifications still schedule a follow-up.
    if (this.poll) {
      if (!periodic) this.pollRequested = true
      return
    }
    this.poll = this.tick().catch(() => undefined).finally(() => {
      this.poll = null
      if (this.pollRequested) {
        this.pollRequested = false
        this.kick()
      }
    })
  }

  private async tick(): Promise<void> {
    if (this.stopped || !webhooksEnabled()) return
    try {
      await this.cleanup()
    } catch {
      return
    }
    if (this.stopped) return
    const file = await this.readFile()
    if (this.stopped) return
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
      this.kick(true)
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
    this.pollRequested = false
    await this.poll
    await Promise.allSettled([...this.running, ...this.queues.values()])
  }
}
