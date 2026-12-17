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
import { readFile } from 'node:fs/promises'
import http from 'node:http'
import https from 'node:https'
import { BlockList, isIP } from 'node:net'
import { join } from 'node:path'

import { ensureDir, writeFileAtomic } from '../lib/fsx.js'
import { withLock } from '../lib/lock.js'
import { eventArgumentsFilter, type EventAccess, type EventName, type EventRecord, type EventStore } from './events.js'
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
  secretDigest: string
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
  status: 'active' | 'expired'
  lastAttemptAt: string | null
  lastDeliveredAt: string | null
  lastStatus: string | null
  lastError: string | null
}

function publicView(sub: StoredWebhookSubscription, now: number): PublicWebhookSubscription {
  return {
    id: sub.id,
    name: sub.name,
    url: sub.url,
    arguments: sub.arguments,
    createdAt: sub.createdAt,
    expiresAt: sub.expiresAt,
    status: Date.parse(sub.expiresAt) <= now ? 'expired' : 'active',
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
  private timer: NodeJS.Timeout | null = null
  private stopped = false
  private readonly busy = new Set<string>()
  private readonly running = new Set<Promise<void>>()

  constructor(private readonly events: EventStore, private readonly tokens: TokenStore) {
    this.filePath = join(events.dir, 'webhooks.json')
  }

  private get lockDir(): string {
    return this.events.lockDir
  }

  private get now(): number {
    return this.events.now()
  }

  private async readFile(): Promise<WebhookFile> {
    try {
      const parsed = JSON.parse(await readFile(this.filePath, 'utf8')) as Partial<WebhookFile>
      const subscriptions = Array.isArray(parsed.subscriptions)
        ? parsed.subscriptions.filter((item): item is StoredWebhookSubscription => {
            if (!item || typeof item !== 'object') return false
            const sub = item as Partial<StoredWebhookSubscription>
            return typeof sub.id === 'string' && typeof sub.ownerId === 'string' &&
              typeof sub.name === 'string' && typeof sub.url === 'string' &&
              typeof sub.createdAt === 'string' && typeof sub.expiresAt === 'string' &&
              typeof sub.secretDigest === 'string' && typeof sub.cursor === 'string'
          })
        : []
      return { version: 1, subscriptions }
    } catch {
      return { version: 1, subscriptions: [] }
    }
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
  private async prune(file: WebhookFile): Promise<WebhookFile> {
    let activeTokens: Set<string> | null = null
    try {
      const tokens = await this.tokens.list()
      activeTokens = new Set(tokens.filter((token) => token.active).map((token) => token.id))
    } catch {
      activeTokens = null
    }
    const now = this.now
    return {
      ...file,
      subscriptions: file.subscriptions.filter((sub) => {
        if (Date.parse(sub.expiresAt) <= now) return false
        if (activeTokens && !activeTokens.has(sub.ownerId)) return false
        return true
      }),
    }
  }

  async cleanup(): Promise<void> {
    await withLock(this.lockDir, 'webhooks', async () => {
      const file = await this.readFile()
      const next = await this.prune(file)
      if (next.subscriptions.length !== file.subscriptions.length) await this.writeFile(next)
    })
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
    const created = await withLock(this.lockDir, 'webhooks', async () => {
      const file = await this.prune(await this.readFile())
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
    return withLock(this.lockDir, 'webhooks', async () => {
      const file = await this.prune(await this.readFile())
      const index = file.subscriptions.findIndex((sub) => sub.id === id)
      if (index < 0) return false
      const sub = file.subscriptions[index]!
      if (!access.operator && sub.ownerId !== access.ownerId) {
        throw new WebhookError(-32602, `Unknown webhook subscription "${id}".`, { hint: 'Call events/subscriptions to list subscriptions visible to this token.' })
      }
      file.subscriptions.splice(index, 1)
      await this.writeFile(file)
      return true
    })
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

  private async post(rawUrl: string, body: string, extraHeaders: Record<string, string>): Promise<{ ok: boolean; status: number | null; error?: string }> {
    const maxBodyBytes = envInt('AGENT_ENV_EVENTS_WEBHOOK_MAX_BODY_BYTES', WEBHOOK_DEFAULT_MAX_BODY_BYTES)
    if (Buffer.byteLength(body, 'utf8') > maxBodyBytes) return { ok: false, status: null, error: 'request body too large' }
    let target: WebhookTarget
    try {
      target = await validateWebhookTarget(rawUrl)
    } catch (error) {
      return { ok: false, status: null, error: error instanceof Error ? error.message : 'invalid URL' }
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
      const finish = (result: { ok: boolean; status: number | null; error?: string }): void => {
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
            finish({ ok: false, status, error: 'redirect refused' })
            return
          }
          let bytes = 0
          response.on('data', (chunk: Buffer) => {
            bytes += chunk.length
            if (bytes > maxResponseBytes) {
              request.destroy()
              finish({ ok: false, status, error: 'response body too large' })
            }
          })
          response.on('end', () => {
            if (status >= 200 && status < 300) finish({ ok: true, status })
            else finish({ ok: false, status, error: `HTTP ${status}` })
          })
          response.on('error', (error) => finish({ ok: false, status, error: error.message }))
        },
      )
      const timer = setTimeout(() => {
        request.destroy()
        finish({ ok: false, status: null, error: 'timeout' })
      }, timeoutMs)
      request.on('error', (error) => {
        clearTimeout(timer)
        finish({ ok: false, status: null, error: error.message })
      })
      request.on('close', () => clearTimeout(timer))
      request.end(body)
    })
  }

  private async deliverOnce(sub: StoredWebhookSubscription, event: EventRecord, attempt: number): Promise<{ ok: boolean; status: number | null; error?: string }> {
    const webhookId = `msg_${sub.id}_${event.seq}`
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
    return this.post(sub.url, body, {
      'webhook-id': webhookId,
      'webhook-timestamp': String(timestamp),
      'webhook-signature': signature,
      'webhook-attempt': String(attempt),
    })
  }

  private async updateSubscription(id: string, patch: Partial<StoredWebhookSubscription>): Promise<boolean> {
    return withLock(this.lockDir, 'webhooks', async () => {
      const file = await this.prune(await this.readFile())
      const index = file.subscriptions.findIndex((sub) => sub.id === id)
      if (index < 0) return false
      file.subscriptions[index] = { ...file.subscriptions[index]!, ...patch }
      await this.writeFile(file)
      return true
    })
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
      let result: { ok: boolean; status: number | null; error?: string } = { ok: false, status: null, error: 'not attempted' }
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
      if (this.busy.has(sub.id) || Date.parse(sub.expiresAt) <= now) continue
      this.busy.add(sub.id)
      const task = this.processSubscription(sub)
        .catch(() => undefined)
        .finally(() => {
          this.busy.delete(sub.id)
          this.running.delete(task)
        })
      this.running.add(task)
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
    await Promise.allSettled([...this.running])
  }
}
