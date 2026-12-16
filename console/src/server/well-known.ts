import { readFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

import { MCP_SCOPES } from '../../agent-env-mcp-server/src/store/tokens.js'

/**
 * Roadmap P9: the metadata a client reads before it talks to `/mcp`.
 *
 * The name and the version come from one place. `src/facts.ts` at the
 * repository root is the file the page, the registry entry and this server
 * quote; `scripts/check-facts.mjs` keeps it equal to `console/package.json`, so
 * the console version is the fallback when the console runs outside the
 * repository (a packed install, a container).
 */
export const MCP_SERVER_NAME = 'agent-env'
export const MCP_REGISTRY_NAME = 'io.github/LukaszZAtos/agent-env-mcp-server'
export const MCP_TRANSPORT = 'streamable-http'
export const MCP_ENDPOINT = '/mcp'
export const MCP_AUTH = 'bearer'

/**
 * Truthful discovery text: there is no OAuth authorization server on this
 * host yet. Operator-issued Bearer tokens (aenv_...) are accepted directly.
 */
export const NO_OAUTH_DETAIL =
  'This server has no OAuth authorization server. It accepts only operator-issued Bearer tokens: create a scoped token in the operator console (POST /api/tokens) and send Authorization: Bearer <token>.'
export const OPERATOR_BEARER_DETAIL =
  'Authentication uses operator-issued Bearer tokens. Create a scoped token in the operator console (POST /api/tokens) and send Authorization: Bearer <token>.'

export function protectedResourceMetadataUrl(baseUrl: string): string {
  return `${baseUrl.replace(/\/+$/, '')}/.well-known/oauth-protected-resource`
}

/** RFC 9728 metadata for /mcp. No authorization server is advertised because none exists. */
export function protectedResourceMetadata(baseUrl: string): Record<string, unknown> {
  const base = baseUrl.replace(/\/+$/, '')
  return {
    resource: `${base}${MCP_ENDPOINT}`,
    resource_name: MCP_SERVER_NAME,
    bearer_methods_supported: ['header'],
    scopes_supported: [...MCP_SCOPES],
    authorization_servers: [],
    oauth_supported: false,
    authentication: 'operator-issued-bearer',
    token_source: OPERATOR_BEARER_DETAIL,
  }
}

/** Answer for /.well-known/oauth-authorization-server when there is no OAuth server. */
export function oauthAuthorizationServerUnsupported(baseUrl: string): Record<string, unknown> {
  return {
    error: 'oauth_not_supported',
    detail: NO_OAUTH_DETAIL,
    resource_metadata: protectedResourceMetadataUrl(baseUrl),
    scopes_supported: [...MCP_SCOPES],
  }
}

const VERSION_PATTERN = /version:\s*'([^']+)'/

/**
 * Read the product version from `src/facts.ts`. The console runs from
 * `console/`, so the file sits one level up; a direct run from the repository
 * root finds it in place. Nothing here is typed by hand.
 */
export function readProductVersion(fallback: string): string {
  const here = dirname(fileURLToPath(import.meta.url))
  const candidates = [
    resolve(process.cwd(), 'src', 'facts.ts'),
    resolve(process.cwd(), '..', 'src', 'facts.ts'),
    resolve(here, '..', '..', '..', 'src', 'facts.ts'),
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
