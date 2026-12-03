import { isIP } from 'node:net'

import type { Config } from '../config.js'
import { CloudflareError, normalizeDomain, type CloudflareErrorBody } from '../pages/cloudflare.js'
import type { SecretStore } from '../store/secrets.js'

/**
 * Cloudflare DNS, by its own HTTP API. It is the missing half of the Pages
 * custom-domain flow: `pages_domain_add` can name a CNAME to create
 * (`dnsSetup`) but could not create it. The contracts below are read from the
 * public OpenAPI schema:
 *
 *   GET    /zones                               zones-get
 *   GET    /zones/{zone_id}                     zones-zone-details
 *   GET    /zones/{zone_id}/dns_records         dns-records-for-a-zone-list-dns-records
 *   POST   /zones/{zone_id}/dns_records         dns-records-for-a-zone-create-dns-record
 *   DELETE /zones/{zone_id}/dns_records/{id}    dns-records-for-a-zone-delete-dns-record
 *
 * Only the record types whose value is one `content` string are created here.
 * A record with a structured `data` map (SRV, CAA, HTTPS, …) is refused by name
 * rather than sent in a shape Cloudflare would reject.
 */

export const DNS_RECORD_TYPES = ['A', 'AAAA', 'CNAME', 'TXT', 'MX', 'NS', 'PTR'] as const
export type DnsRecordType = (typeof DNS_RECORD_TYPES)[number]

/** Cloudflare's per_page maximum for the zones endpoint. */
const ZONES_PER_PAGE = 50
/** A list that fits a console table and a tool result without paging further. */
const RECORDS_PER_PAGE = 100
const MAX_NAME_LENGTH = 255
const MAX_CONTENT_LENGTH = 2048

export interface DnsZoneView {
  id: string
  name: string
  status: string | null
  type: string | null
  paused: boolean
  plan: string | null
  account: { id: string | null; name: string | null } | null
  nameServers: string[]
  createdAt: string | null
  modifiedAt: string | null
}

export interface DnsZonesResult {
  count: number
  zones: DnsZoneView[]
  hint: string
}

export interface DnsRecordView {
  id: string
  type: string
  name: string
  content: string | null
  proxied: boolean
  proxiable: boolean
  ttl: number | null
  priority: number | null
  comment: string | null
  tags: string[]
  createdAt: string | null
  modifiedAt: string | null
}

export interface DnsRecordsResult {
  zone: { id: string; name: string }
  count: number
  records: DnsRecordView[]
  truncated: boolean
}

export interface ListDnsRecordsInput {
  zone: string
  name?: string
  type?: string
  limit?: number
}

export interface CreateDnsRecordInput {
  zone: string
  type: string
  name: string
  content: string
  ttl?: number
  proxied?: boolean
  priority?: number
  comment?: string
}

export interface CreateDnsRecordResult {
  zone: { id: string; name: string }
  created: true
  record: DnsRecordView
  warning: string | null
}

export interface UpdateDnsRecordInput {
  zone: string
  recordId: string
  type?: string
  name?: string
  content?: string
  ttl?: number
  proxied?: boolean
  priority?: number
  comment?: string
}

export interface UpdateDnsRecordResult {
  zone: { id: string; name: string }
  updated: true
  record: DnsRecordView
  /** The fields that were sent, so the caller sees what the PATCH changed. */
  changed: string[]
  warning: string | null
}

export interface RemoveDnsRecordResult {
  removed: true
  zone: { id: string; name: string }
  recordId: string
  alreadyGone: boolean
}

interface ZoneResponse {
  id?: string
  name?: string
  status?: string
  type?: string
  paused?: boolean
  plan?: { id?: string; name?: string }
  account?: { id?: string; name?: string }
  name_servers?: string[]
  created_on?: string
  modified_on?: string
}

interface RecordResponse {
  id?: string
  type?: string
  name?: string
  content?: string | null
  proxied?: boolean
  proxiable?: boolean
  ttl?: number
  priority?: number
  comment?: string | null
  tags?: string[]
  created_on?: string
  modified_on?: string
  data?: { priority?: number } | null
}

/** A record name may contain underscores (certificate validation does), a zone name may not. */
function assertRecordName(name: string, raw: string): string {
  if (name.length > MAX_NAME_LENGTH) {
    throw new Error(`"${raw}" is longer than ${MAX_NAME_LENGTH} characters, the most a DNS record name can hold.`)
  }
  if (!/^[a-z0-9_](?:[a-z0-9_-]{0,61}[a-z0-9_])?(?:\.[a-z0-9_](?:[a-z0-9_-]{0,61}[a-z0-9_])?)*$/.test(name)) {
    throw new Error(`"${raw}" is not a DNS record name. Pass "@" for the zone apex, a label like "www", or a full name like "www.example.com".`)
  }
  return name
}

/**
 * The shape check that does not need the zone name, so a name like "bad name"
 * is refused before a request is made. The zone containment check happens in
 * `normalizeRecordName` once the zone is known.
 */
export function assertRecordNameShape(raw: string): void {
  const name = raw.trim().toLowerCase().replace(/\.$/, '')
  if (!name || name === '@') return
  if (name.length > MAX_NAME_LENGTH || !/^[a-z0-9_](?:[a-z0-9_-]{0,61}[a-z0-9_])?(?:\.[a-z0-9_](?:[a-z0-9_-]{0,61}[a-z0-9_])?)*$/.test(name)) {
    throw new Error(`"${raw}" is not a DNS record name. Pass "@" for the zone apex, a label like "www", or a full name like "www.example.com".`)
  }
}

/** Turns "@", a label or a full name into the complete name Cloudflare's API expects. */
export function normalizeRecordName(raw: string, zoneName: string): string {
  const trimmed = raw.trim().toLowerCase().replace(/\.$/, '')
  if (!trimmed || trimmed === '@') return assertRecordName(zoneName, raw)
  const name = trimmed.includes('.') ? trimmed : `${trimmed}.${zoneName}`
  if (name !== zoneName && !name.endsWith(`.${zoneName}`)) {
    throw new Error(`"${raw}" is not inside the zone ${zoneName}. Pass "@" for the apex, a label like "www", or a full name that ends in .${zoneName}.`)
  }
  return assertRecordName(name, raw)
}

function hostnameTarget(raw: string, type: string): string {
  const value = raw.trim().replace(/\.$/, '').toLowerCase()
  if (!/^(?=.{1,253}$)([a-z0-9_](?:[a-z0-9_-]{0,61}[a-z0-9_])?\.)+[a-z]{2,63}$/.test(value)) {
    throw new Error(`A ${type} record needs a hostname as its content, e.g. "example.pages.dev"; got "${raw}".`)
  }
  return value
}

/**
 * Validates the shape of one record before any request, so a mistake comes back
 * as a sentence instead of Cloudflare's error code for a record it did not save.
 */
export function recordContent(type: DnsRecordType, raw: string): string {
  const content = raw.trim()
  if (!content) throw new Error(`A ${type} record needs content.`)
  if (content.length > MAX_CONTENT_LENGTH) {
    throw new Error(`The content is longer than ${MAX_CONTENT_LENGTH} characters, the most one DNS record value can hold.`)
  }
  if (type === 'A' && isIP(content) !== 4) throw new Error(`An A record needs an IPv4 address as its content; got "${raw}".`)
  if (type === 'AAAA' && isIP(content) !== 6) throw new Error(`An AAAA record needs an IPv6 address as its content; got "${raw}".`)
  if (type === 'CNAME' || type === 'NS' || type === 'PTR' || type === 'MX') return hostnameTarget(content, type)
  return content
}

function ttlOrThrow(ttl: number): number {
  if (ttl !== 1 && (ttl < 60 || ttl > 86_400)) {
    throw new Error('ttl must be 1 (automatic) or between 60 and 86400 seconds.')
  }
  return ttl
}

function recordIdOrThrow(raw: string): string {
  const id = raw.trim()
  if (!/^[0-9a-f]{32}$/i.test(id) && !/^[A-Za-z0-9_-]{1,64}$/.test(id)) {
    throw new Error(`"${raw}" is not a DNS record id. dns_records lists the ids of the zone.`)
  }
  return id
}

function normalizeType(raw: string): DnsRecordType {
  const type = raw.trim().toUpperCase()
  if (!(DNS_RECORD_TYPES as readonly string[]).includes(type)) {
    throw new Error(
      `"${raw}" is not a record type this tool creates. Use one of ${DNS_RECORD_TYPES.join(', ')}; a record with a structured data map (SRV, CAA, HTTPS, …) is created in the Cloudflare dashboard.`,
    )
  }
  return type as DnsRecordType
}

export class CloudflareDns {
  constructor(
    private readonly config: Config,
    private readonly secrets: SecretStore,
  ) {}

  /** The account id is an identifier, not a secret, but it is masked in errors. */
  private accountForMessages = ''

  private async credentials(): Promise<{ token: string; accountId: string }> {
    const token = this.config.cloudflareToken || (await this.secrets.get('cloudflare-api-token')) || ''
    const accountId = this.config.cloudflareAccountId || (await this.secrets.get('cloudflare-account-id')) || ''
    if (!token) {
      throw new Error(
        'No Cloudflare API token. Set AGENT_ENV_CLOUDFLARE_TOKEN, or store one with secret_set {name: "cloudflare-api-token"}. For DNS the token needs the "Zone: Read" and "DNS: Edit" permissions for the account.',
      )
    }
    if (!accountId) {
      throw new Error(
        'No Cloudflare account id. Set AGENT_ENV_CLOUDFLARE_ACCOUNT_ID, or store it with secret_set {name: "cloudflare-account-id"} — it is the hex id in the dashboard URL, dash.cloudflare.com/<account-id>.',
      )
    }
    this.accountForMessages = accountId
    return { token, accountId }
  }

  private async request(
    path: string,
    options: { token: string; method?: string; body?: string },
  ): Promise<unknown> {
    const url = `${this.config.cloudflareApi}${path}`
    const method = options.method ?? 'GET'
    let response: Response
    try {
      response = await fetch(url, {
        method,
        headers: {
          authorization: `Bearer ${options.token}`,
          ...(options.body !== undefined ? { 'content-type': 'application/json' } : {}),
        },
        ...(options.body !== undefined ? { body: options.body } : {}),
        redirect: 'follow',
        signal: AbortSignal.timeout(this.config.pagesTimeoutMs),
      })
    } catch (error) {
      const name = (error as Error).name
      if (name === 'TimeoutError' || name === 'AbortError') {
        throw new Error(`Cloudflare did not answer ${method} ${path} within ${this.config.pagesTimeoutMs} ms.`)
      }
      throw new Error(`Could not reach ${new URL(url).host}: ${(error as Error).message}`)
    }
    const text = await response.text()
    let parsed: CloudflareErrorBody | null = null
    try {
      parsed = JSON.parse(text) as CloudflareErrorBody
    } catch {
      parsed = null
    }
    if (!response.ok || parsed?.success === false) {
      const detail = (parsed?.errors ?? [])
        .map((issue) => `${issue.code ? `${issue.code}: ` : ''}${issue.message ?? ''}`.trim())
        .filter(Boolean)
        .join('; ')
      const fallback = text.replace(/\s+/g, ' ').slice(0, 200) || 'no body'
      const shown = this.accountForMessages ? path.split(this.accountForMessages).join('{account}') : path
      throw new CloudflareError(response.status, `Cloudflare answered ${response.status} for ${method} ${shown}: ${detail || fallback}`)
    }
    return parsed?.result ?? null
  }

  private zoneView(zone: ZoneResponse): DnsZoneView | null {
    if (typeof zone?.id !== 'string' || typeof zone?.name !== 'string') return null
    return {
      id: zone.id,
      name: zone.name,
      status: typeof zone.status === 'string' ? zone.status : null,
      type: typeof zone.type === 'string' ? zone.type : null,
      paused: zone.paused === true,
      plan: typeof zone.plan?.name === 'string' && zone.plan.name ? zone.plan.name : (typeof zone.plan?.id === 'string' ? zone.plan.id : null),
      account: zone.account
        ? {
            id: typeof zone.account.id === 'string' ? zone.account.id : null,
            name: typeof zone.account.name === 'string' ? zone.account.name : null,
          }
        : null,
      nameServers: Array.isArray(zone.name_servers) ? zone.name_servers.filter((entry): entry is string => typeof entry === 'string') : [],
      createdAt: typeof zone.created_on === 'string' ? zone.created_on : null,
      modifiedAt: typeof zone.modified_on === 'string' ? zone.modified_on : null,
    }
  }

  private recordView(record: RecordResponse): DnsRecordView | null {
    if (typeof record?.id !== 'string' || typeof record?.name !== 'string') return null
    const priority = typeof record.priority === 'number' ? record.priority : (typeof record.data?.priority === 'number' ? record.data.priority : null)
    return {
      id: record.id,
      type: typeof record.type === 'string' ? record.type : 'UNKNOWN',
      name: record.name,
      content: typeof record.content === 'string' ? record.content : null,
      proxied: record.proxied === true,
      proxiable: record.proxiable === true,
      ttl: typeof record.ttl === 'number' ? record.ttl : null,
      priority,
      comment: typeof record.comment === 'string' ? record.comment : null,
      tags: Array.isArray(record.tags) ? record.tags.filter((tag): tag is string => typeof tag === 'string') : [],
      createdAt: typeof record.created_on === 'string' ? record.created_on : null,
      modifiedAt: typeof record.modified_on === 'string' ? record.modified_on : null,
    }
  }

  /** `GET /zones` (`zones-get`), filtered to this account, paged by 50. */
  async zones(): Promise<DnsZonesResult> {
    const { token, accountId } = await this.credentials()
    const zones: DnsZoneView[] = []
    for (let page = 1; page <= 100; page += 1) {
      const batch = (await this.request(`/zones?account.id=${encodeURIComponent(accountId)}&page=${page}&per_page=${ZONES_PER_PAGE}&order=name`, { token })) as unknown
      if (!Array.isArray(batch) || batch.length === 0) break
      for (const entry of batch as ZoneResponse[]) {
        const view = this.zoneView(entry)
        if (view) zones.push(view)
      }
      if (batch.length < ZONES_PER_PAGE) break
    }
    return {
      count: zones.length,
      zones,
      hint:
        zones.length === 0
          ? 'No zone on this account, or the token cannot read them. A zone is the domain Cloudflare serves DNS for; add the site in the Cloudflare dashboard first. For a domain that is not a zone here, point its CNAME at the Pages host at the DNS provider instead.'
          : 'Pass a zone name or id to dns_records, dns_record_create and dns_record_delete.',
    }
  }

  /** Accepts a zone id or a zone name and returns both, so every later call has a name for "@" and warnings. */
  private async resolveZone(token: string, accountId: string, reference: string): Promise<{ id: string; name: string }> {
    const raw = reference.trim()
    if (!raw) throw new Error('Name the zone: its domain name (example.com) or its id. dns_zones lists both.')
    if (/^[0-9a-f]{32}$/i.test(raw)) {
      const zone = (await this.request(`/zones/${raw}`, { token })) as ZoneResponse | null
      const view = zone ? this.zoneView(zone) : null
      if (!view) throw new Error(`Cloudflare returned no zone for the id "${raw}". dns_zones lists the zones this token can read.`)
      return { id: view.id, name: view.name }
    }
    const name = normalizeDomain(raw)
    const rows = (await this.request(`/zones?account.id=${encodeURIComponent(accountId)}&name=${encodeURIComponent(name)}&per_page=${ZONES_PER_PAGE}`, { token })) as unknown
    if (!Array.isArray(rows)) throw new Error(`Cloudflare returned no zone list for "${name}". dns_zones lists the zones this token can read.`)
    const match = (rows as ZoneResponse[]).map((row) => this.zoneView(row)).find((zone): zone is DnsZoneView => zone !== null && zone.name === name)
    if (!match) {
      throw new Error(
        `No zone named "${name}" on this Cloudflare account. dns_zones lists the zones the token can read. If the domain's DNS is hosted somewhere else, create the CNAME there — pages_domain_add names the target.`,
      )
    }
    return { id: match.id, name: match.name }
  }

  /** `GET /zones/{zone_id}/dns_records`, newest Cloudflare page size 100, optionally filtered. */
  async records(input: ListDnsRecordsInput): Promise<DnsRecordsResult> {
    const { token, accountId } = await this.credentials()
    const zone = await this.resolveZone(token, accountId, input.zone)
    const limit = Math.min(500, Math.max(1, input.limit ?? 200))
    const filter = new URLSearchParams({ page: '1', per_page: String(Math.min(RECORDS_PER_PAGE, limit)) })
    if (input.name?.trim()) filter.set('name', normalizeRecordName(input.name, zone.name))
    if (input.type?.trim()) filter.set('type', input.type.trim().toUpperCase())
    const rows = (await this.request(`/zones/${zone.id}/dns_records?${filter.toString()}`, { token })) as unknown
    const records = Array.isArray(rows)
      ? (rows as RecordResponse[]).map((row) => this.recordView(row)).filter((record): record is DnsRecordView => record !== null)
      : []
    return { zone, count: records.length, records: records.slice(0, limit), truncated: records.length > limit }
  }

  /** `POST /zones/{zone_id}/dns_records` (`dns-records-for-a-zone-create-dns-record`). */
  async create(input: CreateDnsRecordInput): Promise<CreateDnsRecordResult> {
    // Everything that does not need the zone is checked first: a bad value must
    // not cause a single HTTP request, let alone a write.
    const type = normalizeType(input.type)
    assertRecordNameShape(input.name)
    const content = recordContent(type, input.content)
    const ttl = ttlOrThrow(input.ttl ?? 1)
    if (input.proxied === true && !['A', 'AAAA', 'CNAME'].includes(type)) {
      throw new Error(`Only A, AAAA and CNAME records can be proxied by Cloudflare; a ${type} record cannot. Leave proxied unset.`)
    }
    if (type === 'MX' && input.priority === undefined) {
      throw new Error('An MX record needs priority (0-65535); lower is preferred.')
    }
    if (input.priority !== undefined && (input.priority < 0 || input.priority > 65_535)) {
      throw new Error('priority must be between 0 and 65535.')
    }

    const { token, accountId } = await this.credentials()
    const zone = await this.resolveZone(token, accountId, input.zone)
    const name = normalizeRecordName(input.name, zone.name)
    const body: Record<string, unknown> = { type, name, content, ttl }
    if (input.proxied !== undefined) body.proxied = input.proxied
    if (input.priority !== undefined) body.priority = input.priority
    if (input.comment?.trim()) body.comment = input.comment.trim().slice(0, 100)
    const created = (await this.request(`/zones/${zone.id}/dns_records`, { token, method: 'POST', body: JSON.stringify(body) })) as RecordResponse | null
    const record = created ? this.recordView(created) : null
    if (!record) throw new Error('Cloudflare accepted the record but returned no body for it, so the result cannot be reported. Retry dns_record_create.')
    const pagesTarget = type === 'CNAME' && content.endsWith('.pages.dev')
    return {
      zone,
      created: true,
      record,
      warning: pagesTarget
        ? `A Pages custom domain becomes active once its certificate is issued; read pages_domains {project} until it reports active.`
        : null,
    }
  }

  /**
   * `PATCH /zones/{zone_id}/dns_records/{dns_record_id}`
   * (`dns-records-for-a-zone-patch-dns-record`). Only the fields that were
   * asked for are sent, so an untouched TTL or proxy flag keeps its value. The
   * type, name and content rules are the same as `create`; when the type is
   * being changed without a new content, the existing value is validated
   * against the new type rather than sent blind.
   */
  async update(input: UpdateDnsRecordInput): Promise<UpdateDnsRecordResult> {
    // Id, type, name shape, TTL, priority, the proxy flag and — when the type
    // is given — the content are checked before a single request, so a typo
    // never reaches Cloudflare.
    const id = recordIdOrThrow(input.recordId)
    const requestedType = input.type !== undefined ? normalizeType(input.type) : undefined
    if (input.name !== undefined) assertRecordNameShape(input.name)
    const requestedTtl = input.ttl !== undefined ? ttlOrThrow(input.ttl) : undefined
    if (input.priority !== undefined && (input.priority < 0 || input.priority > 65_535)) {
      throw new Error('priority must be between 0 and 65535.')
    }
    if (requestedType !== undefined && input.content !== undefined) recordContent(requestedType, input.content)
    if (requestedType !== undefined && input.proxied === true && !['A', 'AAAA', 'CNAME'].includes(requestedType)) {
      throw new Error(`Only A, AAAA and CNAME records can be proxied by Cloudflare; a ${requestedType} record cannot. Leave proxied unset.`)
    }
    if (requestedType === 'MX' && input.priority === undefined) {
      throw new Error('Changing a record to MX needs priority (0-65535); lower is preferred.')
    }
    const hasChange = (['type', 'name', 'content', 'ttl', 'proxied', 'priority', 'comment'] as const).some((field) => input[field] !== undefined)
    if (!hasChange) {
      throw new Error('Nothing to update: pass at least one of type, name, content, ttl, proxied, priority or comment.')
    }

    const { token, accountId } = await this.credentials()
    const zone = await this.resolveZone(token, accountId, input.zone)
    const requestedName = input.name !== undefined ? normalizeRecordName(input.name, zone.name) : undefined

    const existingRaw = (await this.request(`/zones/${zone.id}/dns_records/${encodeURIComponent(id)}`, { token })) as RecordResponse | null
    const existing = existingRaw ? this.recordView(existingRaw) : null
    if (!existing) {
      throw new Error(`Cloudflare returned no record for the id "${id}" in ${zone.name}. dns_records lists the ids of the zone.`)
    }

    let type: DnsRecordType
    if (requestedType !== undefined) type = requestedType
    else if ((DNS_RECORD_TYPES as readonly string[]).includes(existing.type)) type = existing.type as DnsRecordType
    else {
      throw new Error(
        `"${existing.name}" is a ${existing.type} record, and this tool edits ${DNS_RECORD_TYPES.join(', ')}. Pass type with one of them (and its content), or edit that record in the Cloudflare dashboard.`,
      )
    }

    const name = requestedName ?? existing.name
    const content = recordContent(type, input.content !== undefined ? input.content : (existing.content ?? ''))
    if (input.proxied === true && !['A', 'AAAA', 'CNAME'].includes(type)) {
      throw new Error(`Only A, AAAA and CNAME records can be proxied by Cloudflare; a ${type} record cannot. Leave proxied unset.`)
    }
    const body: Record<string, unknown> = {}
    const changed: string[] = []
    if (input.type !== undefined) {
      body.type = type
      changed.push('type')
    }
    if (input.name !== undefined) {
      body.name = name
      changed.push('name')
    }
    if (input.content !== undefined) {
      body.content = content
      changed.push('content')
    }
    if (input.ttl !== undefined) {
      body.ttl = requestedTtl
      changed.push('ttl')
    }
    if (input.proxied !== undefined) {
      body.proxied = input.proxied
      changed.push('proxied')
    }
    if (input.priority !== undefined) {
      body.priority = input.priority
      changed.push('priority')
    }
    if (input.comment !== undefined) {
      body.comment = input.comment.trim().slice(0, 100)
      changed.push('comment')
    }
    const updated = (await this.request(`/zones/${zone.id}/dns_records/${encodeURIComponent(id)}`, {
      token,
      method: 'PATCH',
      body: JSON.stringify(body),
    })) as RecordResponse | null
    const record = updated ? this.recordView(updated) : null
    if (!record) throw new Error('Cloudflare accepted the change but returned no record for it, so the result cannot be reported. Read it back with dns_records.')
    return {
      zone,
      updated: true,
      record,
      changed,
      warning:
        record.type === 'CNAME' && (record.content ?? '').endsWith('.pages.dev')
          ? 'A Pages custom domain becomes active once its certificate is issued; read pages_domains {project} until it reports active.'
          : null,
    }
  }

  /** `DELETE /zones/{zone_id}/dns_records/{dns_record_id}` (`…-delete-dns-record`). */
  async remove(zoneReference: string, recordId: string, confirm: boolean): Promise<RemoveDnsRecordResult> {
    if (!confirm) throw new Error('Pass confirm: true to delete the DNS record; whatever it points at stops resolving.')
    const id = recordIdOrThrow(recordId)
    const { token, accountId } = await this.credentials()
    const zone = await this.resolveZone(token, accountId, zoneReference)
    let alreadyGone = false
    try {
      await this.request(`/zones/${zone.id}/dns_records/${encodeURIComponent(id)}`, { token, method: 'DELETE' })
    } catch (error) {
      if (error instanceof CloudflareError && error.status === 404) alreadyGone = true
      else throw error
    }
    return { removed: true, zone, recordId: id, alreadyGone }
  }
}
