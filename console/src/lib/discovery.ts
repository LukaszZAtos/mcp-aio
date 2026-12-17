/**
 * R101: defensive view model for GET /api/discovery.
 *
 * The endpoint probes the local Server Card, AI Catalog and Agent Feedback
 * discovery documents and returns only whitelisted, length-capped fields.
 * This parser applies the same whitelist again on the client: extra fields,
 * secrets, tool lists and malformed shapes are dropped or become a readable
 * invalid/empty state instead of crashing the view.
 */

export const DISCOVERY_PATH = '/api/discovery'

export const DISCOVERY_EXTENSION_IDS = [
  'io.modelcontextprotocol/tasks',
  'io.modelcontextprotocol/skills',
  'io.modelcontextprotocol/events',
] as const

export type DiscoveryErrorState = 'forbidden' | 'missing' | 'invalid' | 'failed'

export interface DiscoveryProbeView {
  path: string
  accept: string
  status: number
  contentType: string
  etag: string
  notModifiedStatus: number | null
  badAcceptStatus: number | null
  notModified: boolean
  badAccept: boolean
}

export interface DiscoveryExtensionView {
  id: string
  delivery: string[]
  methods: string[]
}

export interface DiscoveryRemoteView {
  type: string
  url: string
  supportedProtocolVersions: string[]
  extensions: DiscoveryExtensionView[]
}

export interface DiscoveryCatalogEntryView {
  identifier: string
  type: string
  url: string
}

export interface DiscoveryFeedbackView {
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

export interface DiscoveryView {
  generatedAt: string | null
  serverInfo: string
  serverTitle: string
  version: string
  resourceUrl: string
  websiteUrl: string
  catalogSpecVersion: string
  catalogEntries: DiscoveryCatalogEntryView[]
  remotes: DiscoveryRemoteView[]
  extensions: DiscoveryExtensionView[]
  feedback: DiscoveryFeedbackView
  feedbackMediaType: string
  probes: {
    serverCard: DiscoveryProbeView
    aiCatalog: DiscoveryProbeView
    agentFeedback: DiscoveryProbeView
  }
}

const MAX_STRING = 500
const MAX_ITEMS = 40

function recordOf(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null
}

function cleanString(value: unknown, max = MAX_STRING): string {
  if (typeof value !== 'string') return ''
  return value
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u001f\u007f]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, max)
}

function cleanStrings(value: unknown, maxItems = MAX_ITEMS, maxLength = 160): string[] | null {
  if (value === undefined) return []
  if (!Array.isArray(value)) return null
  return value
    .slice(0, maxItems)
    .map((item) => cleanString(item, maxLength))
    .filter(Boolean)
}

function cleanInteger(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 ? Math.floor(value) : null
}

function parseProbe(raw: unknown): DiscoveryProbeView | null {
  const source = recordOf(raw)
  if (!source) return null
  const path = cleanString(source.path, 300)
  const accept = cleanString(source.accept, 200)
  const status = cleanInteger(source.status)
  if (!path || !accept || status === null) return null
  const notModifiedStatus = cleanInteger(source.notModifiedStatus)
  const badAcceptStatus = cleanInteger(source.badAcceptStatus)
  return {
    path,
    accept,
    status,
    contentType: cleanString(source.contentType, 300),
    etag: cleanString(source.etag, 300),
    notModifiedStatus,
    badAcceptStatus,
    notModified:
      typeof source.notModified === 'boolean' ? source.notModified : notModifiedStatus === 304,
    badAccept: typeof source.badAccept === 'boolean' ? source.badAccept : badAcceptStatus === 406,
  }
}

function parseExtensionsInfo(raw: unknown): DiscoveryExtensionView[] | null {
  if (raw === undefined) return []
  const source = recordOf(raw)
  if (!source) return null
  const extensions: DiscoveryExtensionView[] = []
  for (const [rawId, rawInfo] of Object.entries(source).slice(0, MAX_ITEMS)) {
    const id = cleanString(rawId, 120)
    if (!id) continue
    const info = recordOf(rawInfo) ?? {}
    const delivery = cleanStrings(info.delivery, 20, 80)
    const methods = cleanStrings(info.methods, 40, 120)
    if (!delivery || !methods) return null
    extensions.push({ id, delivery, methods })
  }
  return extensions
}

interface ParsedCard {
  serverInfo: string
  serverTitle: string
  version: string
  resourceUrl: string
  websiteUrl: string
  remotes: DiscoveryRemoteView[]
  extensions: DiscoveryExtensionView[]
}

function parseCard(raw: unknown): ParsedCard | null {
  const source = recordOf(raw)
  if (!source) return null
  const rawRemotes = source.remotes === undefined ? [] : source.remotes
  if (!Array.isArray(rawRemotes)) return null
  const remotes: DiscoveryRemoteView[] = []
  const seenExtensions = new Set<string>()
  const extensions: DiscoveryExtensionView[] = []
  for (const item of rawRemotes.slice(0, 10)) {
    const remote = recordOf(item)
    if (!remote) return null
    const protocols = cleanStrings(remote.supportedProtocolVersions, 20, 80)
    const remoteExtensions = parseExtensionsInfo(remote.extensionsInfo)
    if (!protocols || !remoteExtensions) return null
    remotes.push({
      type: cleanString(remote.type, 80),
      url: cleanString(remote.url, 500),
      supportedProtocolVersions: protocols,
      extensions: remoteExtensions,
    })
    for (const extension of remoteExtensions) {
      if (seenExtensions.has(extension.id)) continue
      seenExtensions.add(extension.id)
      extensions.push(extension)
    }
  }
  return {
    serverInfo: cleanString(source.name, 160),
    serverTitle: cleanString(source.title, 200),
    version: cleanString(source.version, 80),
    resourceUrl: cleanString(source.resourceUrl, 500),
    websiteUrl: cleanString(source.websiteUrl, 500),
    remotes,
    extensions,
  }
}

interface ParsedCatalog {
  specVersion: string
  entries: DiscoveryCatalogEntryView[]
}

function parseCatalog(raw: unknown): ParsedCatalog | null {
  const source = recordOf(raw)
  if (!source) return null
  const rawEntries = source.entries === undefined ? [] : source.entries
  if (!Array.isArray(rawEntries)) return null
  const entries: DiscoveryCatalogEntryView[] = []
  for (const item of rawEntries.slice(0, 20)) {
    const entry = recordOf(item)
    if (!entry) return null
    entries.push({
      identifier: cleanString(entry.identifier, 300),
      type: cleanString(entry.type, 160),
      url: cleanString(entry.url, 500),
    })
  }
  return { specVersion: cleanString(source.specVersion, 80), entries }
}

function parseFeedback(raw: unknown): DiscoveryFeedbackView | null {
  const source = recordOf(raw)
  if (!source) return null
  const types = cleanStrings(source.types, 20, 80)
  if (!types) return null
  const rateLimit = recordOf(source.rateLimit)
  return {
    specVersion: cleanString(source.specVersion ?? source.spec_version, 80),
    service: cleanString(source.service, 120),
    endpoint: cleanString(source.endpoint, 500),
    transport: cleanString(source.transport, 80),
    auth: cleanString(source.auth, 80),
    types,
    maxBytes: cleanInteger(source.maxBytes),
    maxMessageChars: cleanInteger(source.maxMessageChars),
    rateLimitPerHour: cleanInteger(source.rateLimitPerHour ?? rateLimit?.per_hour),
  }
}

/** Parse GET /api/discovery; returns null for missing or malformed response sections. */
export function parseDiscovery(raw: unknown): DiscoveryView | null {
  const source = recordOf(raw)
  if (!source || source.ok !== true) return null
  const endpoints = recordOf(source.endpoints)
  if (!endpoints) return null
  const cardProbe = parseProbe(endpoints.serverCard)
  const catalogProbe = parseProbe(endpoints.aiCatalog)
  const feedbackProbe = parseProbe(endpoints.agentFeedback)
  if (!cardProbe || !catalogProbe || !feedbackProbe) return null
  const cardRaw = recordOf(endpoints.serverCard)?.parsed
  const catalogRaw = recordOf(endpoints.aiCatalog)?.parsed
  const feedbackRaw = recordOf(endpoints.agentFeedback)?.parsed
  if (!recordOf(cardRaw) || !recordOf(catalogRaw) || !recordOf(feedbackRaw)) return null
  const card = parseCard(cardRaw)
  const catalog = parseCatalog(catalogRaw)
  const feedback = parseFeedback(feedbackRaw)
  if (!card || !catalog || !feedback) return null
  const generatedAt =
    typeof source.generatedAt === 'string' && Number.isFinite(Date.parse(source.generatedAt))
      ? new Date(source.generatedAt).toISOString()
      : null
  const feedbackMediaType = feedbackProbe.accept || feedbackProbe.contentType
  return {
    generatedAt,
    serverInfo: card.serverInfo,
    serverTitle: card.serverTitle,
    version: card.version,
    resourceUrl: card.resourceUrl,
    websiteUrl: card.websiteUrl,
    catalogSpecVersion: catalog.specVersion,
    catalogEntries: catalog.entries,
    remotes: card.remotes,
    extensions: card.extensions,
    feedback,
    feedbackMediaType,
    probes: {
      serverCard: cardProbe,
      aiCatalog: catalogProbe,
      agentFeedback: feedbackProbe,
    },
  }
}

/** True when the response is structurally valid but has no discovery fields. */
export function isDiscoveryEmpty(view: DiscoveryView): boolean {
  return (
    !view.serverInfo &&
    !view.serverTitle &&
    !view.version &&
    !view.resourceUrl &&
    !view.catalogSpecVersion &&
    view.catalogEntries.length === 0 &&
    view.remotes.length === 0 &&
    view.extensions.length === 0 &&
    !view.feedback.specVersion &&
    !view.feedback.service
  )
}

/** Map a failed API call to the readable view state. */
export function classifyDiscoveryError(caught: unknown): DiscoveryErrorState {
  const status =
    caught && typeof caught === 'object' && 'status' in caught
      ? Number((caught as { status?: unknown }).status)
      : NaN
  if (status === 401 || status === 403) return 'forbidden'
  if (status === 404 || status === 405) return 'missing'
  if (status === 400 || status === 422) return 'invalid'
  return 'failed'
}

/** Sanitized raw JSON for the expandable block and its copy action. */
export function discoveryRawJson(view: DiscoveryView): string {
  return JSON.stringify(
    {
      generatedAt: view.generatedAt,
      serverInfo: view.serverInfo,
      serverTitle: view.serverTitle,
      version: view.version,
      resourceUrl: view.resourceUrl,
      websiteUrl: view.websiteUrl,
      catalogSpecVersion: view.catalogSpecVersion,
      catalogEntries: view.catalogEntries,
      remotes: view.remotes.map((remote) => ({
        type: remote.type,
        url: remote.url,
        supportedProtocolVersions: remote.supportedProtocolVersions,
        extensionsInfo: Object.fromEntries(
          remote.extensions.map((extension) => [
            extension.id,
            { delivery: extension.delivery, methods: extension.methods },
          ]),
        ),
      })),
      extensions: view.extensions,
      feedback: view.feedback,
      probes: view.probes,
    },
    null,
    2,
  )
}
