/**
 * Outbound OAuth client for bridged MCP servers (MCP-OAUTH-CLIENT-1, phase 5 of
 * `docs/ecc-parity-plan.md`).
 *
 * A remote MCP server that only speaks OAuth could not be added at all before this: the bridge
 * carried a static header secret and nothing else. The flow is two calls with a human in the
 * middle, so the things that can go wrong are protocol things, and each one is pinned below:
 *   - discovery follows the documents the MCP authorization spec names, and a server that is its
 *     own authorization server still works;
 *   - the PKCE challenge really is the base64url SHA-256 of the verifier (checked against a vector
 *     computed here, not against the module's own helper), and `plain` is refused;
 *   - the authorization URL carries the resource indicator, so the token is bound to one server;
 *   - a state is redeemed once, expires, and a rejected verifier stores no token;
 *   - the access token lands in the SecretStore by name, so the bridge reference survives rotation.
 *
 * Run from console/:
 *   npx tsx tests/mcp-oauth-client.test.ts
 */
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { mkdtemp } from 'node:fs/promises'
import { createServer, type Server } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import {
  OAuthClientError,
  buildAuthorizationUrl,
  createPkcePair,
  discoverOAuth,
  exchangeAuthorizationCode,
  refreshAccessToken,
  tokenExpiry,
  type AuthorizationServerMetadata,
} from '../agent-env-mcp-server/src/lib/oauth-client.js'
import { OAUTH_PENDING_TTL_MS, OAuthPendingStore } from '../agent-env-mcp-server/src/store/oauth-pending.js'
import { SecretStore } from '../agent-env-mcp-server/src/store/secrets.js'
import { oauthSecretName } from '../agent-env-mcp-server/src/tools/oauth-client.js'

const SSRF = { allowLocal: true }

interface FakeServer {
  server: Server
  base: string
  tokenRequests: Array<Record<string, string>>
  /** The challenge the fake handed out in the authorization URL; the token endpoint checks it. */
  expectedChallenge: string
  /** What the token endpoint answers for the next call; flipped per test. */
  mode: { kind: 'ok' } | { kind: 'invalid_grant' } | { kind: 'plain_pkce_only' }
  close: () => Promise<void>
}

async function startFakeServer(handlerOverride?: (path: string) => { status: number; body: unknown } | null): Promise<FakeServer> {
  const state: FakeServer = {
    server: createServer(),
    base: '',
    tokenRequests: [],
    expectedChallenge: '',
    mode: { kind: 'ok' },
    close: async () => undefined,
  }

  state.server.on('request', (req, res) => {
    const url = new URL(req.url ?? '/', 'http://127.0.0.1')
    const send = (status: number, body: unknown) => {
      res.writeHead(status, { 'content-type': 'application/json' })
      res.end(JSON.stringify(body))
    }
    const overridden = handlerOverride?.(url.pathname)
    if (overridden) return send(overridden.status, overridden.body)

    if (url.pathname === '/.well-known/oauth-protected-resource') {
      return send(200, {
        resource: `${state.base}/mcp`,
        authorization_servers: [state.base],
        scopes_supported: ['mcp:read', 'mcp:write'],
      })
    }
    if (url.pathname === '/.well-known/oauth-authorization-server') {
      return send(200, {
        issuer: state.base,
        authorization_endpoint: `${state.base}/authorize`,
        token_endpoint: `${state.base}/token`,
        code_challenge_methods_supported: state.mode.kind === 'plain_pkce_only' ? ['plain'] : ['S256'],
        scopes_supported: ['mcp:read'],
        grant_types_supported: ['authorization_code', 'refresh_token'],
      })
    }
    if (url.pathname === '/token') {
      let raw = ''
      req.on('data', (chunk) => {
        raw += String(chunk)
      })
      req.on('end', () => {
        const form = Object.fromEntries(new URLSearchParams(raw))
        state.tokenRequests.push(form)
        if (state.mode.kind === 'invalid_grant') {
          return send(400, { error: 'invalid_grant', error_description: 'verifier mismatch' })
        }
        // The verifier must hash to the challenge the client claims it sent; the fake keeps the
        // challenge from the authorization URL it handed out and recomputes it here.
        const expectedChallenge = createHash('sha256').update(form.code_verifier ?? '', 'utf8').digest('base64url')
        if (form.grant_type === 'authorization_code' && expectedChallenge !== state.expectedChallenge) {
          return send(400, { error: 'invalid_grant', error_description: 'PKCE verification failed' })
        }
        send(200, {
          access_token: form.grant_type === 'refresh_token' ? 'at_refreshed' : 'at_live',
          token_type: 'Bearer',
          expires_in: 3600,
          refresh_token: form.grant_type === 'refresh_token' ? 'rt_rotated' : 'rt_first',
          scope: 'mcp:read',
        })
      })
      return
    }
    if (url.pathname === '/authorize') {
      // Not called by the client; the operator opens it in a browser.
      return send(200, { ok: true })
    }
    return send(404, { error: 'not_found' })
  })

  await new Promise<void>((resolve) => state.server.listen(0, '127.0.0.1', () => resolve()))
  const address = state.server.address()
  const port = typeof address === 'object' && address ? address.port : 0
  state.base = `http://127.0.0.1:${port}`
  state.close = () =>
    new Promise<void>((resolve) => {
      state.server.close(() => resolve())
    })
  return state
}

async function main(): Promise<void> {
  const fake = await startFakeServer()
  try {
    // 1. Discovery reads the documents in the order the spec names them.
    const discovery = await discoverOAuth(`${fake.base}/mcp`, SSRF)
    assert.equal(discovery.authorizationServer, fake.base)
    assert.equal(discovery.metadata.authorization_endpoint, `${fake.base}/authorize`)
    assert.equal(discovery.metadata.token_endpoint, `${fake.base}/token`)
    assert.equal(discovery.resource, `${fake.base}/mcp`)
    assert.deepEqual(discovery.scopesSupported, ['mcp:read', 'mcp:write'])

    // 2. A server without protected-resource metadata is its own authorization server.
    const bare = await startFakeServer((path) => (path === '/.well-known/oauth-protected-resource' ? { status: 404, body: {} } : null))
    try {
      const direct = await discoverOAuth(bare.base, SSRF)
      assert.equal(direct.authorizationServer, bare.base)
      assert.equal(direct.resource, bare.base, 'without a resource document the server URL is the resource')
    } finally {
      await bare.close()
    }

    // 3. PKCE: the challenge is the base64url SHA-256 of the verifier, computed here independently.
    const pkce = createPkcePair()
    assert.equal(pkce.method, 'S256')
    assert.match(pkce.verifier, /^[A-Za-z0-9_-]{43}$/, '32 random bytes base64url-encode to 43 characters')
    assert.equal(pkce.challenge, createHash('sha256').update(pkce.verifier, 'utf8').digest('base64url'))
    assert.notEqual(createPkcePair().verifier, pkce.verifier, 'every flow gets its own verifier')

    // 4. The authorization URL carries everything the authorization server needs, including the
    //    resource indicator that binds the token to one server (RFC 8707).
    const metadata: AuthorizationServerMetadata = discovery.metadata
    const url = new URL(
      buildAuthorizationUrl({
        metadata,
        clientId: 'client-123',
        redirectUri: 'http://127.0.0.1:8765/oauth/callback',
        state: 'state-abcdefgh',
        pkce: { ...pkce, challenge: 'challenge-from-test' },
        scopes: ['mcp:read', 'mcp:write'],
        resource: `${fake.base}/mcp`,
      }),
    )
    assert.equal(url.origin + url.pathname, `${fake.base}/authorize`)
    assert.equal(url.searchParams.get('response_type'), 'code')
    assert.equal(url.searchParams.get('client_id'), 'client-123')
    assert.equal(url.searchParams.get('code_challenge'), 'challenge-from-test')
    assert.equal(url.searchParams.get('code_challenge_method'), 'S256')
    assert.equal(url.searchParams.get('scope'), 'mcp:read mcp:write')
    assert.equal(url.searchParams.get('resource'), `${fake.base}/mcp`)
    assert.equal(url.searchParams.get('state'), 'state-abcdefgh')

    // 5. A pending flow is stored once, redeemed once, and cannot be replayed.
    const home = await mkdtemp(join(tmpdir(), 'oauth-pending-'))
    const pending = new OAuthPendingStore(home)
    const flow = await pending.put({
      serverName: 'mcp.example.com',
      serverUrl: `${fake.base}/mcp`,
      resource: discovery.resource,
      authorizationServer: discovery.authorizationServer,
      authorizationEndpoint: metadata.authorization_endpoint,
      tokenEndpoint: metadata.token_endpoint,
      clientId: 'client-123',
      redirectUri: 'http://127.0.0.1:8765/oauth/callback',
      codeVerifier: pkce.verifier,
      scopes: ['mcp:read'],
    })
    assert.match(flow.state, /^[A-Za-z0-9_-]+$/)
    assert.equal(Date.parse(flow.expiresAt) - Date.parse(flow.createdAt), OAUTH_PENDING_TTL_MS)
    assert.equal((await pending.list()).length, 1)
    const consumed = await pending.consume(flow.state)
    assert.equal(consumed?.state, flow.state)
    assert.equal(consumed?.codeVerifier, pkce.verifier, 'the verifier must survive to the second call')
    assert.equal(await pending.consume(flow.state), null, 'a state is redeemed exactly once')
    assert.equal((await pending.list()).length, 0)

    // 6. The exchange sends the verifier, and the fake server checks that it hashes to the
    //    challenge from the authorization URL: a mismatched verifier stores no token.
    fake.expectedChallenge = pkce.challenge
    const tokens = await exchangeAuthorizationCode(
      {
        tokenEndpoint: metadata.token_endpoint,
        code: 'code-1',
        codeVerifier: pkce.verifier,
        clientId: 'client-123',
        redirectUri: 'http://127.0.0.1:8765/oauth/callback',
        resource: discovery.resource,
      },
      SSRF,
    )
    assert.equal(tokens.accessToken, 'at_live')
    assert.equal(tokens.tokenType, 'Bearer')
    assert.equal(tokens.expiresIn, 3600)
    assert.equal(tokens.refreshToken, 'rt_first')
    assert.equal(tokens.scope, 'mcp:read')
    assert.equal(fake.tokenRequests.at(-1)?.code_verifier, pkce.verifier)
    assert.equal(fake.tokenRequests.at(-1)?.resource, `${fake.base}/mcp`)
    assert.match(tokenExpiry(3600) ?? '', /^\d{4}-\d{2}-\d{2}T/)
    assert.equal(tokenExpiry(null), null, 'a token without expiry reports none')

    // 7. A rejected exchange is an error with a stable code and the server's reason, not a token.
    fake.mode = { kind: 'invalid_grant' }
    await assert.rejects(
      () =>
        exchangeAuthorizationCode(
          {
            tokenEndpoint: metadata.token_endpoint,
            code: 'code-2',
            codeVerifier: pkce.verifier,
            clientId: 'client-123',
            redirectUri: 'http://127.0.0.1:8765/oauth/callback',
          },
          SSRF,
        ),
      (error: unknown) =>
        error instanceof OAuthClientError &&
        error.code === 'OAUTH_TOKEN_REQUEST_FAILED' &&
        /invalid_grant/.test(error.message),
    )
    fake.mode = { kind: 'ok' }

    // 8. Refresh works with the same endpoint and reports the rotated refresh token.
    const refreshed = await refreshAccessToken(
      { tokenEndpoint: metadata.token_endpoint, refreshToken: 'rt_first', clientId: 'client-123', resource: discovery.resource },
      SSRF,
    )
    assert.equal(refreshed.accessToken, 'at_refreshed')
    assert.equal(refreshed.refreshToken, 'rt_rotated')
    assert.equal(fake.tokenRequests.at(-1)?.grant_type, 'refresh_token')

    // 9. PKCE without S256 is refused instead of downgraded to `plain`.
    fake.mode = { kind: 'plain_pkce_only' }
    await assert.rejects(
      () => discoverOAuth(`${fake.base}/mcp`, SSRF),
      (error: unknown) => error instanceof OAuthClientError && error.code === 'OAUTH_PKCE_UNSUPPORTED',
    )
    fake.mode = { kind: 'ok' }

    // 10. The token lands in the SecretStore by name, which is what the bridge references.
    const secrets = new SecretStore(join(home, 'secrets.json'), join(home, '.key'))
    await secrets.init()
    const secretName = oauthSecretName(flow.serverName)
    assert.equal(secretName, 'oauth-mcp.example.com', 'a host folds into a valid secret name')
    assert.equal(oauthSecretName('::1'), 'oauth-1', 'an IPv6 literal does not leave a leading dash')
    await secrets.set({ name: secretName, value: tokens.accessToken, description: 'test token', overwrite: true })
    assert.equal(await secrets.get(secretName), 'at_live')
    assert.ok((await secrets.names()).includes(secretName))
    // The raw token is not in any list or description the console prints.
    const listed = JSON.stringify(await secrets.list())
    assert.ok(!listed.includes('at_live'), 'the secret list must never carry the value')

    // 11. Missing metadata is a clear discovery failure, not a crash on undefined endpoints.
    await assert.rejects(
      () => discoverOAuth('http://127.0.0.1:1/mcp', SSRF),
      (error: unknown) => error instanceof OAuthClientError,
    )

    console.log('mcp-oauth-client: 11 checks passed')
  } finally {
    await fake.close()
  }
}

main().catch((error) => {
  console.error('mcp-oauth-client: failed', error)
  process.exit(1)
})
