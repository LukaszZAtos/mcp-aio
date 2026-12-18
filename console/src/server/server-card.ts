/**
 * R82: Server Card (SEP-2127) and AI Catalog documents, plus the small HTTP
 * helpers shared by both discovery routes in `server.ts`.
 *
 * The documents are pure functions of the base URL and the shared identity
 * from `agent-env-mcp-server/src/lib/server-identity.ts`. They carry no
 * credentials, no tool list and no timestamps, so repeated GETs are byte-for-
 * byte stable and can be cached with an ETag.
 */
import { createHash } from 'node:crypto'

import { serverIcons } from '../../agent-env-mcp-server/src/lib/tool-metadata.js'
import {
  AI_CATALOG_ENTRY_IDENTIFIER,
  AI_CATALOG_MEDIA_TYPE,
  AI_CATALOG_PATH,
  AI_CATALOG_PUBLISHER,
  AI_CATALOG_SPEC_VERSION,
  MCP_ENDPOINT,
  MCP_PROTOCOL_ERAS,
  MCP_SETUP_MEDIA_TYPE,
  MCP_SETUP_PATH,
  MCP_SETUP_VERSION,
  MCP_TRANSPORT,
  SERVER_CARD_MEDIA_TYPE,
  SERVER_CARD_NAME,
  SERVER_AUTH_METHODS,
  SERVER_CARD_PATH,
  SERVER_CARD_SCHEMA_URL,
  SERVER_CONNECTION_META_KEY,
  SERVER_DESCRIPTION,
  SERVER_README_URL,
  SERVER_RECOMMENDED_PROFILE,
  SERVER_SETUP_META_KEY,
  SERVER_START_URL,
  SERVER_REPOSITORY,
  SERVER_TITLE,
  SERVER_WEBSITE_URL,
  declaredExtensionsInfo,
} from '../../agent-env-mcp-server/src/lib/server-identity.js'
import { buildSetupRecipe } from '../../agent-env-mcp-server/src/lib/setup-recipe.js'
import type { ServerManifestSignatureFields } from './server-manifest.js'

export {
  AI_CATALOG_MEDIA_TYPE,
  AI_CATALOG_PATH,
  MCP_SETUP_MEDIA_TYPE,
  MCP_SETUP_PATH,
  SERVER_CARD_MEDIA_TYPE,
  SERVER_CARD_PATH,
}

export const DISCOVERY_CACHE_CONTROL = 'public, max-age=3600'

export interface ServerCardOptions {
  baseUrl: string
  version: string
  /** R138: optional signed manifest fields added only when signing is enabled. */
  manifestSignature?: ServerManifestSignatureFields
}

function cleanBaseUrl(baseUrl: string): string {
  return baseUrl.replace(/\/+$/, '')
}

/** R135: facts an agent needs to connect without reading prose first. */
function connectionSection(base: string): Record<string, unknown> {
  return {
    mcpUrl: `${base}${MCP_ENDPOINT}`,
    mcpPath: MCP_ENDPOINT,
    recommendedProfile: SERVER_RECOMMENDED_PROFILE,
    authMethods: [...SERVER_AUTH_METHODS],
    oauth: {
      version: '2.1',
      dcr: true,
      cimd: true,
      protectedResourceMetadata: `${base}/.well-known/oauth-protected-resource`,
    },
    bearer: {
      header: 'Authorization',
      scheme: 'Bearer',
    },
    startUrl: SERVER_START_URL,
    readmeUrl: SERVER_README_URL,
  }
}

export function buildServerCard({ baseUrl, version, manifestSignature }: ServerCardOptions): Record<string, unknown> {
  const base = cleanBaseUrl(baseUrl)
  const resourceUrl = `${base}${MCP_ENDPOINT}`
  return {
    ...(manifestSignature ?? {}),
    $schema: SERVER_CARD_SCHEMA_URL,
    name: SERVER_CARD_NAME,
    title: SERVER_TITLE,
    description: SERVER_DESCRIPTION,
    version,
    websiteUrl: SERVER_WEBSITE_URL,
    repository: { ...SERVER_REPOSITORY },
    _meta: {
      [SERVER_CONNECTION_META_KEY]: connectionSection(base),
      [SERVER_SETUP_META_KEY]: { url: `${base}${MCP_SETUP_PATH}`, version: MCP_SETUP_VERSION },
    },
    resourceUrl,
    icons: serverIcons(),
    remotes: [
      {
        type: MCP_TRANSPORT,
        url: resourceUrl,
        supportedProtocolVersions: [MCP_PROTOCOL_ERAS.modern],
        extensionsInfo: declaredExtensionsInfo(),
      },
    ],
  }
}

export function buildMcpSetup({ baseUrl, version }: { baseUrl: string; version: string }): Record<string, unknown> {
  return buildSetupRecipe({ baseUrl, version })
}

export interface AiCatalogOptions extends ServerCardOptions {}

/**
 * R151: AI Catalog v0.9 entry with publisher, version, card digest and an
 * optional Trust Manifest. The digest covers the exact bytes `/server-card`
 * sends (JSON.stringify of the same card object), not the request-dependent
 * `_meta` of the catalog itself. Without R138 signing there is no
 * `trustManifests` field at all; a client must verify the signature before
 * treating the manifest as trusted.
 */
export function buildAiCatalog({ baseUrl, version, manifestSignature }: AiCatalogOptions): Record<string, unknown> {
  const base = cleanBaseUrl(baseUrl)
  const card = buildServerCard({ baseUrl: base, version, manifestSignature })
  const cardBytes = JSON.stringify(card)
  const digest = `sha256:${createHash('sha256').update(cardBytes, 'utf8').digest('hex')}`
  const subject = {
    identifier: AI_CATALOG_ENTRY_IDENTIFIER,
    type: SERVER_CARD_MEDIA_TYPE,
    version,
    digest,
  }
  const trustManifest = manifestSignature
    ? {
        contributor: { ...AI_CATALOG_PUBLISHER },
        subject,
        manifestFormat: manifestSignature.manifestFormat,
        toolsDigest: manifestSignature.toolsDigest,
        ...(manifestSignature.surface ? { surface: manifestSignature.surface } : {}),
        signature: manifestSignature.signature,
        keyId: manifestSignature.keyId,
        algorithm: manifestSignature.algorithm,
        publicKeyPem: manifestSignature.publicKeyPem,
        publicKeyFingerprint: manifestSignature.publicKeyFingerprint,
      }
    : undefined
  return {
    specVersion: AI_CATALOG_SPEC_VERSION,
    _meta: {
      [SERVER_CONNECTION_META_KEY]: connectionSection(base),
    },
    entries: [
      {
        identifier: AI_CATALOG_ENTRY_IDENTIFIER,
        type: SERVER_CARD_MEDIA_TYPE,
        url: `${base}${SERVER_CARD_PATH}`,
        displayName: SERVER_TITLE,
        description: SERVER_DESCRIPTION,
        version,
        publisher: { ...AI_CATALOG_PUBLISHER },
        digest,
        ...(trustManifest ? { trustManifests: [trustManifest] } : {}),
      },
    ],
  }
}

/**
 * True when an Accept header allows `expected`.
 *
 * Missing Accept means any type. Wildcard ranges, the exact card
 * type and plain `application/json` are accepted: the response always carries
 * the card's own media type, and a browser or a simple JSON client can still
 * read it. Anything else (for example `Accept: text/html`) gets a clear 406.
 */
export function acceptsMediaType(header: string | undefined, expected: string): boolean {
  if (!header || !header.trim()) return true
  const expectedType = expected.split('/')[0]?.toLowerCase() ?? ''
  for (const part of header.split(',')) {
    const [rawRange, ...rawParams] = part.trim().split(';')
    const range = rawRange?.trim().toLowerCase()
    if (!range) continue
    let quality = 1
    for (const param of rawParams) {
      const match = /^\s*q\s*=\s*([0-9.]+)\s*$/i.exec(param)
      if (match) {
        const parsed = Number.parseFloat(match[1] ?? '')
        if (Number.isFinite(parsed)) quality = parsed
      }
    }
    if (quality <= 0) continue
    if (range === '*/*' || range === `${expectedType}/*` || range === expected.toLowerCase()) return true
    if (range === 'application/json') return true
  }
  return false
}

/** Strong entity tag over the exact serialized body. */
export function etagFor(serialized: string): string {
  return `"${createHash('sha256').update(serialized).digest('base64url')}"`
}

/** RFC 9110 weak comparison used for If-None-Match on GET/HEAD. */
export function ifNoneMatchMatches(header: string | undefined, etag: string): boolean {
  if (!header) return false
  const strip = (value: string): string => value.trim().replace(/^W\//i, '')
  const wanted = strip(etag)
  for (const candidate of header.split(',')) {
    const value = strip(candidate)
    if (value === '*') return true
    if (value === wanted) return true
  }
  return false
}
