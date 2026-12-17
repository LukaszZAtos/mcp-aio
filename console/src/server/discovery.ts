/**
 * R101: read-only local discovery probe for the console.
 *
 * `probeDiscovery` asks the local console server (loopback on its own port)
 * for the three public discovery documents with their real Accept headers,
 * then checks the same URLs with `If-None-Match` (304) and an incompatible
 * `Accept: text/html` (406). The answer keeps only whitelisted, length-capped
 * fields: no credentials, no raw headers and no tool names or tool list.
 */
import { AGENT_FEEDBACK_MEDIA_TYPE } from './well-known.js'
import {
  AI_CATALOG_MEDIA_TYPE,
  AI_CATALOG_PATH,
  SERVER_CARD_MEDIA_TYPE,
  SERVER_CARD_PATH,
} from './server-card.js'

export const AGENT_FEEDBACK_PATH = '/.well-known/agent-feedback'
export const BAD_ACCEPT_HEADER = 'text/html'
const MAX_STRING = 300
const MAX_ITEMS = 40

export interface DiscoveryExtensionInfo {
  delivery: string[]
  methods: string[]
}

export interface DiscoveryRemote {
  type: string
  url: string
  supportedProtocolVersions: string[]
  extensionsInfo: Record<string, DiscoveryExtensionInfo>
}

export interface DiscoveryCardFields {
  name: string
  title: string
  version: string
  resourceUrl: string
  websiteUrl: string
  remotes: DiscoveryRemote[]
}

export interface DiscoveryCatalogEntry {
  identifier: string
  type: string
  url: string
}

export interface DiscoveryCatalogFields {
  specVersion: string
  entries: DiscoveryCatalogEntry[]
}

export interface DiscoveryFeedbackFields {
  specVersion: string
  service: string
  endpoint: string
  transport: string
  auth: string
  types: string[]
  maxBytes: number | null
  maxMessageChars: number | null
  rateLimitPerHour: number | null
}

export interface DiscoveryEndpointProbe<T> {
  path: string
  accept: string
  status: number
  contentType: string
  etag: string
  notModifiedStatus: number | null
  badAcceptStatus: number | null
  notModified: boolean
  badAccept: boolean
  parsed: T
}

export interface DiscoveryProbeResult {
  serverCard: DiscoveryEndpointProbe<DiscoveryCardFields>
  aiCatalog: DiscoveryEndpointProbe<DiscoveryCatalogFields>
  agentFeedback: DiscoveryEndpointProbe<DiscoveryFeedbackFields>
}

function recordOf(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null
}

/** Strip control characters, collapse whitespace and cap the length. */
function safeString(value: unknown, max = MAX_STRING): string {
  if (typeof value !== 'string') return ''
  return value
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u001f\u007f]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, max)
}

function safeStrings(value: unknown, maxItems = MAX_ITEMS, maxLength = 120): string[] {
  if (!Array.isArray(value)) return []
  return value
    .slice(0, maxItems)
    .map((item) => safeString(item, maxLength))
    .filter(Boolean)
}

function safeInteger(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 ? Math.floor(value) : null
}

function cleanExtensionsInfo(value: unknown): Record<string, DiscoveryExtensionInfo> {
  const source = recordOf(value)
  const clean: Record<string, DiscoveryExtensionInfo> = {}
  if (!source) return clean
  for (const [rawKey, rawInfo] of Object.entries(source).slice(0, MAX_ITEMS)) {
    const key = safeString(rawKey, 120)
    if (!key) continue
    const info = recordOf(rawInfo)
    clean[key] = {
      delivery: safeStrings(info?.delivery, 20, 80),
      methods: safeStrings(info?.methods, 40, 120),
    }
  }
  return clean
}

function parseCardFields(raw: unknown): DiscoveryCardFields {
  const source = recordOf(raw) ?? {}
  const rawRemotes = Array.isArray(source.remotes) ? source.remotes : []
  const remotes: DiscoveryRemote[] = []
  for (const item of rawRemotes.slice(0, 10)) {
    const remote = recordOf(item)
    if (!remote) continue
    remotes.push({
      type: safeString(remote.type, 80),
      url: safeString(remote.url, 500),
      supportedProtocolVersions: safeStrings(remote.supportedProtocolVersions, 20, 80),
      extensionsInfo: cleanExtensionsInfo(remote.extensionsInfo),
    })
  }
  return {
    name: safeString(source.name, 160),
    title: safeString(source.title, 200),
    version: safeString(source.version, 80),
    resourceUrl: safeString(source.resourceUrl, 500),
    websiteUrl: safeString(source.websiteUrl, 500),
    remotes,
  }
}

function parseCatalogFields(raw: unknown): DiscoveryCatalogFields {
  const source = recordOf(raw) ?? {}
  const rawEntries = Array.isArray(source.entries) ? source.entries : []
  const entries: DiscoveryCatalogEntry[] = []
  for (const item of rawEntries.slice(0, 20)) {
    const entry = recordOf(item)
    if (!entry) continue
    entries.push({
      identifier: safeString(entry.identifier, 300),
      type: safeString(entry.type, 160),
      url: safeString(entry.url, 500),
    })
  }
  return { specVersion: safeString(source.specVersion, 80), entries }
}

function parseFeedbackFields(raw: unknown): DiscoveryFeedbackFields {
  const source = recordOf(raw) ?? {}
  const rateLimit = recordOf(source.rateLimit ?? source.rate_limit)
  const maxBytes = safeInteger(source.max_bytes ?? source.maxBytes)
  const maxMessageChars = safeInteger(source.max_message_chars ?? source.maxMessageChars)
  const rateLimitPerHour = safeInteger(rateLimit?.per_hour ?? source.rateLimitPerHour)
  return {
    specVersion: safeString(source.spec_version ?? source.specVersion, 80),
    service: safeString(source.service, 120),
    endpoint: safeString(source.endpoint, 500),
    transport: safeString(source.transport, 80),
    auth: safeString(source.auth, 80),
    types: safeStrings(source.types, 20, 80),
    maxBytes,
    maxMessageChars,
    rateLimitPerHour,
  }
}

async function getJson(
  url: string,
  headers: Record<string, string>,
): Promise<{ status: number; contentType: string; etag: string }> {
  const response = await fetch(url, {
    headers: { ...headers, 'Cache-Control': 'no-cache' },
    redirect: 'error',
    signal: AbortSignal.timeout(5000),
  })
  const contentType = safeString(response.headers.get('content-type'), 200)
  const etag = safeString(response.headers.get('etag'), 200)
  const text = await response.text()
  if (response.status === 200) {
    try {
      JSON.parse(text)
    } catch {
      throw new Error('discovery_invalid_json')
    }
  }
  return { status: response.status, contentType, etag }
}

async function getDocument(url: string, headers: Record<string, string>): Promise<unknown> {
  const response = await fetch(url, {
    headers: { ...headers, 'Cache-Control': 'no-cache' },
    redirect: 'error',
    signal: AbortSignal.timeout(5000),
  })
  if (response.status !== 200) {
    throw new Error('discovery_probe_failed')
  }
  return JSON.parse(await response.text()) as unknown
}

async function probeEndpoint<T>(
  base: string,
  path: string,
  accept: string,
  parse: (raw: unknown) => T,
): Promise<DiscoveryEndpointProbe<T>> {
  const url = `${base}${path}`
  const normal = await getJson(url, { Accept: accept })
  const parsed = parse(await getDocument(url, { Accept: accept }))
  let notModifiedStatus: number | null = null
  if (normal.status === 200 && normal.etag) {
    const revalidated = await getJson(url, { Accept: accept, 'If-None-Match': normal.etag })
    notModifiedStatus = revalidated.status
  }
  const badAccept = await getJson(url, { Accept: BAD_ACCEPT_HEADER })
  return {
    path,
    accept,
    status: normal.status,
    contentType: normal.contentType,
    etag: normal.etag,
    notModifiedStatus,
    badAcceptStatus: badAccept.status,
    notModified: notModifiedStatus === 304,
    badAccept: badAccept.status === 406,
    parsed,
  }
}

/** Loopback origin for the Express request socket; the probe never leaves the host. */
export function localDiscoveryBaseUrl(req: { socket?: { localPort?: number } }): string {
  const port = req.socket?.localPort
  if (!port || !Number.isInteger(port) || port <= 0) {
    throw new Error('discovery_local_port_unavailable')
  }
  return `http://127.0.0.1:${port}`
}

export async function probeDiscovery(base: string): Promise<DiscoveryProbeResult> {
  const cleanBase = base.replace(/\/+$/, '')
  const [serverCard, aiCatalog, agentFeedback] = await Promise.all([
    probeEndpoint(cleanBase, SERVER_CARD_PATH, SERVER_CARD_MEDIA_TYPE, parseCardFields),
    probeEndpoint(cleanBase, AI_CATALOG_PATH, AI_CATALOG_MEDIA_TYPE, parseCatalogFields),
    probeEndpoint(cleanBase, AGENT_FEEDBACK_PATH, AGENT_FEEDBACK_MEDIA_TYPE, parseFeedbackFields),
  ])
  return { serverCard, aiCatalog, agentFeedback }
}
