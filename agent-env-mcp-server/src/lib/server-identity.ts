/**
 * R82: one identity source for the Server Card, the AI Catalog and the live
 * MCP server (`server/discover` and `initialize`).
 *
 * The card is read before a client connects, so any value typed by hand in one
 * place could drift from the runtime. `name`, `version`, the endpoint, the
 * protocol revisions and the advertised extensions all come from here. The
 * product version comes from `src/facts.ts` (or the build-time package
 * version); `check:facts` keeps that file equal to `console/package.json`, and
 * `tests/server-card.test.ts` compares the live card and `server/discover`
 * with the package version.
 *
 * R156: canonical location shared by the standalone package and the console
 * mirror (`console/agent-env-mcp-server/src/lib/server-identity.ts` re-exports
 * this module), so both build the same setup recipe and card identity.
 */
import { readFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

export const SERVER_CARD_SCHEMA_URL = 'https://static.modelcontextprotocol.io/schemas/v1/server-card.schema.json'
export const SERVER_CARD_NAME = 'io.github.LukaszZAtos/agent-env'
export const SERVER_INFO_META_KEY = 'io.modelcontextprotocol/serverInfo'
export const SERVER_TITLE = 'MCP-AIO agent-env'
export const SERVER_DESCRIPTION = 'Remote MCP server for memory, skills, sandbox, browser, Docker hosting and handovers.'
export const SERVER_WEBSITE_URL = 'https://github.com/LukaszZAtos/mcp-aio'
/** R135: where a person or an agent reads the connection steps. */
export const SERVER_START_URL = 'https://mcp-aio.freebuff.site/#start'
export const SERVER_README_URL = 'https://github.com/LukaszZAtos/mcp-aio/blob/main/console/README.md'
export const SERVER_CONNECTION_META_KEY = 'io.github.LukaszZAtos/agent-env/connection'
export const SERVER_RECOMMENDED_PROFILE = 'gateway'
export const SERVER_AUTH_METHODS = ['oauth2.1-dcr', 'oauth2.1-cimd', 'bearer'] as const
export const SERVER_REPOSITORY = {
  source: 'github',
  url: 'https://github.com/LukaszZAtos/mcp-aio',
  subfolder: 'agent-env-mcp-server',
} as const

/** Legacy well-known registry metadata keeps its short display name. */
export const MCP_SERVER_NAME = 'agent-env'
export const MCP_REGISTRY_NAME = 'io.github/LukaszZAtos/agent-env-mcp-server'
export const MCP_TRANSPORT = 'streamable-http'
export const MCP_ENDPOINT = '/mcp'
export const MCP_AUTH = 'bearer'

export const SERVER_CARD_PATH = '/server-card'
export const AI_CATALOG_PATH = '/.well-known/ai-catalog.json'
/** R144: public machine-readable connection recipe. */
export const MCP_SETUP_PATH = '/.well-known/mcp-setup.json'
export const MCP_SETUP_MEDIA_TYPE = 'application/json'
export const MCP_SETUP_VERSION = 1
export const SERVER_SETUP_META_KEY = 'io.github.LukaszZAtos/setup'
export const SERVER_CARD_MEDIA_TYPE = 'application/mcp-server-card+json'
export const AI_CATALOG_MEDIA_TYPE = 'application/ai-catalog+json'
/** Current AI Catalog release candidate (v0.9, the format published by Agent-Card). */
export const AI_CATALOG_SPEC_VERSION = '0.9'
export const AI_CATALOG_HOST = 'github.com'
export const AI_CATALOG_ENTRY_IDENTIFIER = 'urn:air:github.com:LukaszZAtos/agent-env:mcp'
/** R151: publisher identity without a made-up DID; the repository is the stable address. */
export const AI_CATALOG_PUBLISHER = {
  identifier: `https://${AI_CATALOG_HOST}/LukaszZAtos/mcp-aio`,
  displayName: 'LukaszZAtos',
} as const

/**
 * Protocol revisions `/mcp` serves. `server/discover` lists only the modern
 * revision by design; the 2025-era revisions are negotiated with `initialize`.
 * The Server Card remote mirrors the modern `supportedVersions` from
 * `server/discover`; the full table stays here for the console.
 */
export const MCP_PROTOCOL_ERAS = {
  modern: '2026-07-28',
  legacy: ['2025-11-25', '2025-06-18', '2025-03-26', '2024-11-05'],
} as const

export const TASKS_EXTENSION_ID = 'io.modelcontextprotocol/tasks'
export const SKILLS_EXTENSION_ID = 'io.modelcontextprotocol/skills'
export const EVENTS_EXTENSION_ID = 'io.modelcontextprotocol/events'
export const OAUTH_CLIENT_CREDENTIALS_EXTENSION_ID = 'io.modelcontextprotocol/oauth-client-credentials'

/**
 * Extensions the live server advertises in `server/discover` and the card
 * describes in `remotes[].extensionsInfo`. Tasks, Skills and Events (R89)
 * are live now; OAuth Client Credentials (R185) is advertised only while the
 * `client_credentials` grant is enabled.
 */
export const DECLARED_EXTENSIONS = [
  TASKS_EXTENSION_ID,
  SKILLS_EXTENSION_ID,
  EVENTS_EXTENSION_ID,
  OAUTH_CLIENT_CREDENTIALS_EXTENSION_ID,
] as const

/** R185: same truth table as envFlag(AGENT_ENV_OAUTH_CLIENT_CREDENTIALS_ENABLED, false). */
export function oauthClientCredentialsEnabled(): boolean {
  const raw = (process.env.AGENT_ENV_OAUTH_CLIENT_CREDENTIALS_ENABLED ?? '').trim().toLowerCase()
  return ['1', 'true', 'on', 'yes'].includes(raw)
}

export function eventsExtensionEnabled(): boolean {
  const raw = (process.env.AGENT_ENV_EVENTS_ENABLED ?? '').trim().toLowerCase()
  return ['1', 'true', 'on', 'yes'].includes(raw)
}

export function webhookDeliveryEnabled(): boolean {
  return process.env.AGENT_ENV_EVENTS_WEBHOOK_ENABLED === '1'
}

export function eventsCapability(): { delivery: string[]; methods: string[] } {
  const delivery = ['poll', 'stream', ...(webhookDeliveryEnabled() ? ['webhook'] : [])]
  const methods = [
    'events/list',
    'events/poll',
    'events/stream',
    ...(webhookDeliveryEnabled() ? ['events/subscribe', 'events/unsubscribe', 'events/subscriptions', 'events/deliveries', 'events/replay'] : []),
  ]
  return { delivery, methods }
}

export const EVENTS_CAPABILITY = eventsCapability()

export function declaredExtensionsInfo(): Record<string, Record<string, unknown>> {
  return Object.fromEntries(
    DECLARED_EXTENSIONS.filter((id) => {
      if (id === OAUTH_CLIENT_CREDENTIALS_EXTENSION_ID) return oauthClientCredentialsEnabled()
      if (id === EVENTS_EXTENSION_ID) return eventsExtensionEnabled()
      return true
    }).map((id) => [
      id,
      id === EVENTS_EXTENSION_ID
        ? eventsCapability()
        : id === SKILLS_EXTENSION_ID
          ? { directoryRead: true }
          : {},
    ]),
  )
}

/** The `io.modelcontextprotocol/serverInfo` value used on modern results. */
export function serverInfoMeta(version: string): { name: string; version: string } {
  return { name: SERVER_CARD_NAME, version }
}

/**
 * R128: merge `serverInfo` into a result's `_meta` without replacing the keys
 * other layers wrote there (R114 `authorizationDenial`, R63 `next_likely`).
 */
export function attachServerInfoMeta<T extends { _meta?: Record<string, unknown> }>(
  result: T,
  serverInfo: { name: string; version: string },
): T {
  if (!result || typeof result !== 'object') return result
  const existing =
    result._meta && typeof result._meta === 'object' && !Array.isArray(result._meta)
      ? (result._meta as Record<string, unknown>)
      : {}
  return {
    ...result,
    _meta: {
      ...existing,
      [SERVER_INFO_META_KEY]: existing[SERVER_INFO_META_KEY] ?? serverInfo,
    },
  }
}

declare const __BUILD_PRODUCT_VERSION__: string | undefined

const VERSION_PATTERN = /version:\s*'([^']+)'/

/**
 * Read the product version from `src/facts.ts`. The console runs from
 * `console/`, so the file sits one level up; a direct run from the repository
 * root finds it in place. Nothing here is typed by hand.
 */
export function readProductVersion(fallback: string): string {
  if (typeof __BUILD_PRODUCT_VERSION__ === 'string' && __BUILD_PRODUCT_VERSION__) return __BUILD_PRODUCT_VERSION__
  const here = dirname(fileURLToPath(import.meta.url))
  const candidates = [
    resolve(process.cwd(), 'src', 'facts.ts'),
    resolve(process.cwd(), '..', 'src', 'facts.ts'),
    resolve(here, '..', '..', '..', '..', 'src', 'facts.ts'),
    join(process.cwd(), 'src', 'facts.ts'),
  ]
  for (const path of candidates) {
    try {
      const match = VERSION_PATTERN.exec(readFileSync(path, 'utf8'))
      if (match?.[1]) return match[1]
    } catch {
      // The next candidate may exist; the fallback is always there.
    }
  }
  return fallback
}
