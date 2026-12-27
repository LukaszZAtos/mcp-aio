/**
 * Tools for the outbound OAuth flow (MCP-OAUTH-CLIENT-1, phase 5 of `docs/ecc-parity-plan.md`).
 *
 * Two calls, because the operator is in the middle: `mcp_oauth_begin` discovers the endpoints,
 * makes the PKCE pair and hands back one URL to open; `mcp_oauth_complete` takes the code from the
 * redirect and stores the token in the SecretStore under a name the bridge can reference. The
 * bridge never sees a raw token: it gets a secret name, so rotation does not need a reinstall.
 *
 * What this deliberately does not do: run its own browser or catch the redirect. A tool call that
 * opened a socket and waited for a human is a hang in an agent loop; the operator (or the console
 * UI) owns the redirect, and the state file is what lets the two calls meet.
 */
import type { McpServer } from '@modelcontextprotocol/server'
import { z } from 'zod'

import type { AgentContext } from '../lib/context.js'
import {
  buildAuthorizationUrl,
  createPkcePair,
  discoverOAuth,
  exchangeAuthorizationCode,
  tokenExpiry,
  type SsrfOptions,
} from '../lib/oauth-client.js'
import { describeError, fail, okJson } from '../lib/result.js'
import type { OAuthPendingStore } from '../store/oauth-pending.js'
import type { SecretStore } from '../store/secrets.js'

export interface OAuthClientDeps {
  pending: OAuthPendingStore
  secrets?: SecretStore
  /** Test-only: let the local fake authorization server through the SSRF guard. */
  ssrf?: SsrfOptions
  context?: Pick<AgentContext, 'agent'>
}

const DEFAULT_REDIRECT = 'http://127.0.0.1:8765/oauth/callback'

/**
 * SecretStore names allow lowercase letters, digits, '.', '_' and '-', so a host (or an IPv6
 * literal) has to be folded into something valid: `oauth-` prefix plus a sanitized server name.
 */
export function oauthSecretName(serverName: string): string {
  const slug = serverName
    .toLowerCase()
    .replace(/[^a-z0-9._-]+/g, '-')
    .replace(/^[^a-z0-9]+/, '')
    .replace(/-+/g, '-')
    .slice(0, 60)
  return `oauth-${slug || 'server'}`
}

export function registerOAuthClientTools(server: McpServer, deps: OAuthClientDeps): void {
  const { pending, secrets, ssrf, context } = deps

  server.registerTool(
    'mcp_oauth_begin',
    {
      title: 'Start the OAuth flow for a bridged MCP server',
      description:
        'Discover the OAuth endpoints of a remote MCP server (protected resource metadata, then authorization server metadata), create a PKCE S256 pair and return one authorization URL to open, plus the state that ties the callback to this flow. Nothing is stored in the bridge yet. The pending flow expires in ten minutes and a state can be redeemed once.',
      inputSchema: z.object({
        serverUrl: z.string().url().max(600).describe('The remote MCP endpoint, for example https://mcp.example.com/mcp'),
        clientId: z.string().min(1).max(200).describe('OAuth client id registered with the authorization server (a public client when no secret is used)'),
        serverName: z.string().min(2).max(80).optional().describe('Bridge server name to remember with this flow; defaults to the URL host'),
        redirectUri: z.string().url().max(600).optional().describe(`Where the authorization server sends the code back (default ${DEFAULT_REDIRECT})`),
        scopes: z.array(z.string().max(120)).max(20).optional().describe('Scopes to ask for; defaults to what the server advertises'),
        state: z.string().min(8).max(200).optional().describe('Pre-generated state, when the caller wants to keep it itself'),
      }),
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: true },
    },
    async (args) => {
      try {
        const discovery = await discoverOAuth(args.serverUrl, ssrf ?? {})
        const pkce = createPkcePair()
        const redirectUri = args.redirectUri ?? DEFAULT_REDIRECT
        const scopes = args.scopes && args.scopes.length > 0 ? args.scopes : discovery.scopesSupported
        const flow = await pending.put({
          ...(args.state ? { state: args.state } : {}),
          serverName: args.serverName ?? new URL(args.serverUrl).host,
          serverUrl: args.serverUrl,
          resource: discovery.resource,
          authorizationServer: discovery.authorizationServer,
          authorizationEndpoint: discovery.metadata.authorization_endpoint,
          tokenEndpoint: discovery.metadata.token_endpoint,
          clientId: args.clientId,
          redirectUri,
          codeVerifier: pkce.verifier,
          scopes,
        })
        const authorizationUrl = buildAuthorizationUrl({
          metadata: discovery.metadata,
          clientId: args.clientId,
          redirectUri,
          state: flow.state,
          pkce,
          scopes,
          resource: discovery.resource,
        })
        return okJson({
          serverUrl: args.serverUrl,
          serverName: flow.serverName,
          resource: discovery.resource,
          authorizationServer: discovery.authorizationServer,
          authorizationUrl,
          state: flow.state,
          redirectUri,
          scopes,
          expiresAt: flow.expiresAt,
          next: 'open authorizationUrl, approve, then call mcp_oauth_complete with the code and this state',
        })
      } catch (error) {
        return fail(describeError(error))
      }
    },
  )

  server.registerTool(
    'mcp_oauth_complete',
    {
      title: 'Finish the OAuth flow and store the token as a secret',
      description:
        'Redeem the authorization code exactly once with the PKCE verifier kept for that state, then write the access token into the SecretStore (default name `oauth-<server>`) so the bridge can reference it instead of holding a raw token. Returns the secret name, the expiry and whether a refresh token came back; a replayed state, an expired flow or a rejected verifier is a plain error, never a silent success.',
      inputSchema: z.object({
        state: z.string().min(8).max(200).describe('State returned by mcp_oauth_begin'),
        code: z.string().min(1).max(4000).describe('The authorization code from the redirect'),
        secretName: z
          .string()
          .min(2)
          .max(100)
          .optional()
          .describe('SecretStore name to write; defaults to `oauth:<server>`'),
        clientSecret: z.string().max(400).optional().describe('Only for confidential clients; a public client must omit it'),
      }),
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: true },
    },
    async (args) => {
      try {
        const flow = await pending.consume(args.state)
        if (!flow) {
          return fail('no pending OAuth flow for that state: it expired (ten minutes), was already redeemed, or never started here')
        }
        if (!secrets) return fail('the OAuth flow needs a SecretStore to keep the token, and none is wired into this server')

        let tokens
        try {
          tokens = await exchangeAuthorizationCode(
            {
              tokenEndpoint: flow.tokenEndpoint,
              code: args.code,
              codeVerifier: flow.codeVerifier,
              clientId: flow.clientId,
              redirectUri: flow.redirectUri,
              ...(args.clientSecret ? { clientSecret: args.clientSecret } : {}),
              resource: flow.resource,
            },
            ssrf ?? {},
          )
        } catch (error) {
          // The token is not stored on a rejected exchange, and the consumed state cannot be
          // replayed: the operator starts a new flow, which is the correct recovery.
          return fail(`${describeError(error)} — start a new flow with mcp_oauth_begin`)
        }

        const secretName = args.secretName ?? oauthSecretName(flow.serverName)
        await secrets.set({
          name: secretName,
          value: tokens.accessToken,
          description: `OAuth access token for the MCP server ${flow.serverUrl} (${flow.authorizationServer})`,
          overwrite: true,
          ...(context?.agent ? { agent: context.agent } : {}),
        })

        return okJson({
          stored: true,
          secretName,
          serverName: flow.serverName,
          resource: flow.resource,
          tokenType: tokens.tokenType,
          scope: tokens.scope,
          expiresAt: tokenExpiry(tokens.expiresIn),
          hasRefreshToken: Boolean(tokens.refreshToken),
          next: `add or update the bridge entry for ${flow.serverUrl} with header ${secretName}, then call mcp_bridge_sync`,
        })
      } catch (error) {
        return fail(describeError(error))
      }
    },
  )
}
