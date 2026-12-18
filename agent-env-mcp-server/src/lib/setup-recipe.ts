/**
 * R144: one machine-readable connection recipe shared by the public
 * `GET /.well-known/mcp-setup.json` document and the `agentenv://setup`
 * resource. It is a pure function of the base URL, the product version and
 * the shared identity in `server-identity.ts`: no timestamps, no secrets, no
 * tool list and no host names, so repeated reads are byte-identical.
 *
 * R156: canonical location for both the standalone package (root
 * `agent-env-mcp-server`) and the console mirror, whose `setup-recipe.ts`
 * re-exports this module. The recipe shape is identical in both.
 */
import {
  MCP_ENDPOINT,
  MCP_PROTOCOL_ERAS,
  MCP_TRANSPORT,
  SERVER_CARD_NAME,
  SERVER_RECOMMENDED_PROFILE,
} from './server-identity.js'

export interface SetupRecipeOptions {
  baseUrl: string
  version: string
}

export function buildSetupRecipe({ baseUrl, version }: SetupRecipeOptions): Record<string, unknown> {
  const base = baseUrl.replace(/\/+$/, '')
  const resourceMetadata = `${base}/.well-known/oauth-protected-resource`
  const authorizationServerMetadata = `${base}/.well-known/oauth-authorization-server`
  return {
    version: 1,
    server: {
      name: SERVER_CARD_NAME,
      version,
      endpoint: `${base}${MCP_ENDPOINT}?profile=${SERVER_RECOMMENDED_PROFILE}`,
      transport: MCP_TRANSPORT,
    },
    headers: {
      Accept: 'application/json, text/event-stream',
      'Content-Type': 'application/json',
      'MCP-Protocol-Version': MCP_PROTOCOL_ERAS.modern,
    },
    auth: {
      type: 'oauth2',
      version: '2.1',
      resource_metadata: resourceMetadata,
      protectedResourceMetadata: resourceMetadata,
      authorizationServerMetadata,
      scope: 'mcp:call',
      defaultScope: 'mcp:call',
      scopes: { call: 'mcp:call', write: 'mcp:write' },
      adminByDefault: false,
      bearerHeader: 'Authorization: Bearer <token>',
      fallback:
        'For hosts without OAuth, send Authorization: Bearer <token> with scope mcp:call. Never put a token in a URL or a committed file.',
    },
    profile: {
      recommended: SERVER_RECOMMENDED_PROFILE,
      query: `?profile=${SERVER_RECOMMENDED_PROFILE}`,
      switchHeader: 'X-MCP-Profile',
    },
    resources: {
      setup: 'agentenv://setup',
      manual: 'agentenv://manual',
    },
    next: [
      'Connect to the MCP endpoint with OAuth 2.1: read the protected resource metadata, register with CIMD or DCR, and request scope mcp:call (never admin).',
      'Open the browser consent page and approve the one-screen request; the operator enters the passcode.',
      'Call server/discover or initialize, then read the resource agentenv://setup for the same recipe without network access.',
      'Use profile gateway; if a write call returns 403 insufficient_scope, call POST /api/mcp/elevate.',
      'Run the CLI doctor command to check the host configuration and endpoint.',
    ],
  }
}
