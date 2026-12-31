/**
 * OAuth authorization server end-to-end test.
 *
 * Covers discovery metadata, RFC 7591 registration with a cap, authorization
 * code flow with PKCE S256, operator sign-in and consent, token exchange,
 * scope limits, single-use codes, wrong verifier/redirect/state rejection,
 * revocation via the console token API, and the 401 resource_metadata header.
 *
 * Run from console/:
 *   npx tsx tests/oauth-discovery.test.ts
 */
import assert from 'node:assert/strict'
import { spawn, type ChildProcess } from 'node:child_process'
import { createHash, createHmac, generateKeyPairSync, randomBytes, sign as cryptoSign, type KeyObject } from 'node:crypto'
import { mkdir, readFile, rm, stat, writeFile } from 'node:fs/promises'
import http from 'node:http'
import { join } from 'node:path'

import { config } from '../agent-env-mcp-server/src/config.js'
import type { Config } from '../agent-env-mcp-server/src/config.js'
import { hasScope, MCP_SCOPES, SCOPES } from '../agent-env-mcp-server/src/store/tokens.js'
import { OAuthService } from '../src/server/oauth.js'
import { fetchCimdClient } from '../src/server/oauth-cimd.js'

const MODERN = '2026-07-28'

function testConfig(home: string, workspaceDir: string): Config {
  return {
    ...config,
    home,
    workspaceDir,
    memoryDir: join(home, 'memory'),
    skillsDir: join(home, 'skills'),
    sandboxDir: join(home, 'sandbox'),
    tracesDir: join(home, 'traces'),
    handoversDir: join(home, 'handovers'),
    snapshotsDir: join(home, 'snapshots'),
    appsDir: join(home, 'apps'),
    browserDir: join(home, 'browser'),
    sourcesCacheDir: join(home, 'sources-cache'),
    tokensFile: join(home, 'tokens.json'),
    appsFile: join(home, 'apps.json'),
    sourcesFile: join(home, 'sources.json'),
    tasksFile: join(home, 'tasks.json'),
    secretsFile: join(home, 'secrets.json'),
    graphFile: join(home, 'graph.json'),
    embeddingsFile: join(home, 'embeddings.json'),
    policiesFile: join(home, 'policies.json'),
    approvalsFile: join(home, 'approvals.json'),
    reflectionsFile: join(home, 'reflections.json'),
    evalsFile: join(home, 'evals.json'),
    runsFile: join(home, 'runs.json'),
    pagesDeploymentsFile: join(home, 'cloudflare-pages.json'),
    databasesDir: join(home, 'databases'),
    mcpBridgeFile: join(home, 'mcp-bridge.json'),
    automationsFile: join(home, 'automations.json'),
    inferenceProvidersFile: join(home, 'inference-providers.json'),
    inferenceTimeoutMs: 30_000,
    ragIndexFile: join(home, 'rag-index.json'),
    testRunsDir: join(home, 'test-runs'),
    outcomesFile: join(home, 'outcomes', 'outcomes.jsonl'),
    groundedReflectionsFile: join(home, 'reflections', 'grounded.jsonl'),
    promotionsFile: join(home, 'promotions', 'promotions.jsonl'),
    candidatesFile: join(home, 'trajectories', 'candidates.jsonl'),
    goldenTasksDir: join(home, 'golden', 'tasks'),
    goldenRunsFile: join(home, 'golden', 'tasks.jsonl'),
    goldenScheduleFile: join(home, 'golden', 'schedule.json'),
    pricesFile: join(home, 'routing', 'prices.json'),
    routesFile: join(home, 'routing', 'routes.jsonl'),
    receiptsFile: join(home, 'routing', 'receipts.jsonl'),
    budgetsFile: join(home, 'budgets.json'),
    budgetsJournalFile: join(home, 'budgets.jsonl'),
    adviceFile: join(home, 'optimization', 'advice.jsonl'),
    consentsFile: join(home, 'consents', 'consents.jsonl'),
    irreversibleGuard: false,
    accessMode: 'write',
    readOnly: false,
    minRoutingTokens: 1_000,
    routingOverheadUsd: 0.00002,
    workflowsFile: join(home, 'workflows.json'),
    promptsFile: join(home, 'prompts.json'),
    orchestratorFile: join(home, 'orchestrator.json'),
    goalsFile: join(home, 'goals.json'),
    artifactsDir: join(home, 'artifacts'),
    guardConfigFile: join(home, 'context-guard.json'),
    browserSessionTtlMs: 300_000,
    maxBrowserSessions: 3,
    cloudflareApiBase: 'https://api.cloudflare.com/client/v4',
    cloudflareApiToken: '',
    cloudflareAccountId: '',
    cloudflareTimeoutMs: 30_000,
    uiToken: '',
    authMaxFailures: 10,
    authLockMs: 5 * 60_000,
    oauthMaxClients: 3,
  }
}

function payloadOf(contentType: string, text: string): Record<string, any> {
  if (!contentType.includes('text/event-stream')) return JSON.parse(text) as Record<string, any>
  const data = text
    .split('\n')
    .filter((line) => line.startsWith('data:'))
    .map((line) => line.slice(5).trim())
    .filter(Boolean)
  return JSON.parse(data[data.length - 1] ?? '{}') as Record<string, any>
}

function makePkce(): { verifier: string; challenge: string } {
  const verifier = randomBytes(32).toString('base64url')
  const challenge = createHash('sha256').update(verifier, 'utf8').digest('base64url')
  return { verifier, challenge }
}

function extractRequestId(html: string): string {
  const match = /name="request_id" value="([^"]+)"/.exec(html)
  assert.ok(match?.[1], 'the page must contain a hidden request_id')
  return match[1]!
}

function cookieFrom(res: Response): string {
  const raw = res.headers.get('set-cookie') ?? ''
  const match = /mcp_aio_oauth_session=([^;]+)/.exec(raw)
  assert.ok(match?.[1], 'login must set the OAuth operator session cookie')
  return `mcp_aio_oauth_session=${match[1]}`
}

function oauthRedirectUrl(res: Response): URL {
  assert.ok(res.status === 302 || res.status === 303, `expected a redirect, got ${res.status}`)
  const location = res.headers.get('location')
  assert.ok(location, 'redirect must have a Location header')
  return new URL(location, 'https://client.example')
}

async function rpcToolsList(base: string, token: string, extraHeaders: Record<string, string> = {}) {
  const res = await fetch(`${base}/mcp?profile=gateway`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/json, text/event-stream',
      Authorization: `Bearer ${token}`,
      ...extraHeaders,
      'MCP-Protocol-Version': MODERN,
      'Mcp-Method': 'tools/list',
      'Mcp-Name': 'tools/list',
    },
    body: JSON.stringify({
      jsonrpc: '2.0',
      id: 1,
      method: 'tools/list',
      params: {
        _meta: {
          'io.modelcontextprotocol/protocolVersion': MODERN,
          'io.modelcontextprotocol/clientInfo': { name: 'oauth-flow-test', version: '1.0.0' },
          'io.modelcontextprotocol/clientCapabilities': {},
        },
      },
    }),
  })
  const text = await res.text()
  const payload = payloadOf(res.headers.get('content-type') ?? '', text)
  return { status: res.status, headers: res.headers, payload, text }
}

async function rpcDiscover(base: string, token: string) {
  const res = await fetch(`${base}/mcp?profile=gateway`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/json, text/event-stream',
      Authorization: `Bearer ${token}`,
      'MCP-Protocol-Version': MODERN,
      'Mcp-Method': 'server/discover',
    },
    body: JSON.stringify({
      jsonrpc: '2.0',
      id: 1,
      method: 'server/discover',
      params: {
        _meta: {
          'io.modelcontextprotocol/protocolVersion': MODERN,
          'io.modelcontextprotocol/clientInfo': { name: 'oauth-flow-test', version: '1.0.0' },
          'io.modelcontextprotocol/clientCapabilities': {},
        },
      },
    }),
  })
  const text = await res.text()
  const payload = payloadOf(res.headers.get('content-type') ?? '', text)
  return { status: res.status, payload, text }
}

async function rpcMemorySet(base: string, token: string, key: string) {
  const res = await fetch(`${base}/mcp?profile=gateway`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/json, text/event-stream',
      Authorization: `Bearer ${token}`,
      'MCP-Protocol-Version': MODERN,
      'Mcp-Method': 'tools/call',
      'Mcp-Name': 'tool_dispatch',
      'Mcp-Param-Tool': 'memory_set',
    },
    body: JSON.stringify({
      jsonrpc: '2.0',
      id: 1,
      method: 'tools/call',
      params: {
        name: 'tool_dispatch',
        arguments: { tool: 'memory_set', args: { key, value: 'oauth-check' } },
        _meta: {
          'io.modelcontextprotocol/protocolVersion': MODERN,
          'io.modelcontextprotocol/clientInfo': { name: 'oauth-flow-test', version: '1.0.0' },
          'io.modelcontextprotocol/clientCapabilities': {},
        },
      },
    }),
  })
  const text = await res.text()
  const payload = payloadOf(res.headers.get('content-type') ?? '', text)
  const result = (payload.result ?? {}) as { isError?: boolean; content?: Array<{ text?: string }> }
  return {
    status: res.status,
    isError: Boolean(result.isError),
    text: (result.content ?? []).map((b) => b.text ?? '').join('\n'),
  }
}

async function exchange(base: string, body: Record<string, string>) {
  return fetch(`${base}/token`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams(body).toString(),
    redirect: 'manual',
  })
}

async function main(): Promise<void> {
  const home = join('/tmp', `oauth-server-${Date.now()}`)
  const workspace = join(home, 'workspace')
  await mkdir(workspace, { recursive: true })
  const { createMcpAioApp } = await import('../server.js')
  const { app, stopBackground } = await createMcpAioApp(testConfig(home, workspace), { disableScheduler: true })
  const server = app.listen(0, '127.0.0.1')
  await new Promise<void>((resolve) => server.once('listening', () => resolve()))
  const address = server.address()
  if (!address || typeof address !== 'object') throw new Error('the app did not bind a port')
  const base = `http://127.0.0.1:${address.port}`
  try {
    // Scope registry: metadata, token creation and enforcement share MCP_SCOPES/SCOPES.
    assert.deepEqual([...MCP_SCOPES], ['mcp:call', 'mcp:write', 'admin'])
    for (const scope of MCP_SCOPES) assert.ok((SCOPES as readonly string[]).includes(scope), `${scope} must be in SCOPES`)
    assert.equal(hasScope({ role: 'admin', scopes: ['admin'] }, 'mcp:write'), true)
    assert.equal(hasScope({ role: 'agent', scopes: ['mcp:call'] }, 'mcp:write'), false)

    // (1) Discovery metadata tells the truth about the real OAuth server.
    const prRes = await fetch(`${base}/.well-known/oauth-protected-resource`)
    assert.equal(prRes.status, 200)
    assert.match(prRes.headers.get('content-type') ?? '', /^application\/json; charset=utf-8$/)
    assert.equal(prRes.headers.get('cache-control'), 'public, max-age=300')
    const pr = (await prRes.json()) as Record<string, any>
    assert.equal(pr.resource, `${base}/mcp`)
    assert.equal(pr.resource_name, 'agent-env')
    assert.equal(pr.oauth_supported, true)
    assert.deepEqual(pr.authorization_servers, [base])
    assert.deepEqual(pr.bearer_methods_supported, ['header'])
    assert.deepEqual(pr.scopes_supported, [...MCP_SCOPES])

    const asRes = await fetch(`${base}/.well-known/oauth-authorization-server`)
    assert.equal(asRes.status, 200)
    assert.match(asRes.headers.get('content-type') ?? '', /^application\/json; charset=utf-8$/)
    assert.equal(asRes.headers.get('cache-control'), 'public, max-age=300')
    const as = (await asRes.json()) as Record<string, any>
    assert.equal(as.issuer, base)
    assert.equal(as.authorization_endpoint, `${base}/authorize`)
    assert.equal(as.token_endpoint, `${base}/token`)
    assert.equal(as.registration_endpoint, `${base}/oauth/register`)
    assert.equal(as.client_id_metadata_document_supported, true)
    assert.deepEqual(as.scopes_supported, [...MCP_SCOPES])
    assert.deepEqual(as.code_challenge_methods_supported, ['S256'])
    assert.deepEqual(as.grant_types_supported, ['authorization_code'])
    assert.deepEqual(as.response_types_supported, ['code'])
    assert.deepEqual(as.token_endpoint_auth_methods_supported, ['none'])
    assert.equal(as.oauth_supported, true)
    const proxiedAs = await fetch(`${base}/.well-known/oauth-authorization-server`, {
      headers: { 'X-Forwarded-Proto': 'https', 'X-Forwarded-Host': 'your-server.example' },
    })
    const proxied = (await proxiedAs.json()) as Record<string, any>
    assert.equal(proxied.authorization_endpoint, 'https://your-server.example/authorize')
    assert.equal(proxied.token_endpoint, 'https://your-server.example/token')
    assert.equal(proxied.issuer, 'https://your-server.example')

    // (2) 401 without a token carries resource_metadata and the narrow mcp:call scope.
    const denied = await fetch(`${base}/mcp`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list', params: {} }),
    })
    assert.equal(denied.status, 401)
    const deniedChallenge = denied.headers.get('www-authenticate') ?? ''
    assert.equal(
      deniedChallenge,
      `Bearer resource_metadata="${base}/.well-known/oauth-protected-resource", scope="mcp:call"`,
    )
    const challengeScope = /scope="([^"]+)"/.exec(deniedChallenge)?.[1]
    assert.equal(challengeScope, 'mcp:call')
    const deniedBody = (await denied.json()) as {
      error?: {
        code?: number
        data?: {
          authorizationDenial?: {
            remediation?: { url?: string | null; hint?: string | null }
            next_step?: string
          }
        }
      }
    }
    assert.equal(deniedBody.error?.code, -32001)
    const deniedEnvelope = deniedBody.error?.data?.authorizationDenial
    assert.equal(deniedEnvelope?.remediation?.url, `${base}/.well-known/mcp-setup.json`)
    assert.match(String(deniedEnvelope?.remediation?.hint ?? ''), /OAuth 2\.1/)
    assert.match(String(deniedEnvelope?.next_step ?? ''), /OAuth 2\.1/)

    // The same 401 challenge on the elevation endpoint carries the narrow scope.
    const elevateDenied = await fetch(`${base}/api/mcp/elevate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({}),
    })
    assert.equal(elevateDenied.status, 401)
    assert.equal(
      elevateDenied.headers.get('www-authenticate'),
      `Bearer resource_metadata="${base}/.well-known/oauth-protected-resource", scope="mcp:call"`,
    )

    // (3) RFC 7591 registration: redirect URIs are validated, clients capped at 3.
    const register = async (body: Record<string, unknown>) =>
      fetch(`${base}/oauth/register`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      })
    for (const bad of ['http://client.example/cb', 'https://*.client.example/cb', 'https://client.example/cb#frag']) {
      const res = await register({ client_name: 'bad', redirect_uris: [bad] })
      assert.equal(res.status, 400, `redirect URI must be rejected: ${bad}`)
      assert.equal(((await res.json()) as { error?: string }).error, 'invalid_redirect_uri')
    }
    // R140: application_type is validated when sent and optional for older clients.
    for (const [body, expectedError] of [
      [{ client_name: 'bad-type', redirect_uris: ['https://client.example/cb'], application_type: 'desktop' }, 'invalid_client_metadata'],
      [{ client_name: 'native-https', redirect_uris: ['https://client.example/cb'], application_type: 'native' }, 'invalid_redirect_uri'],
      [{ client_name: 'web-loopback', redirect_uris: ['http://127.0.0.1:8912/cb'], application_type: 'web' }, 'invalid_redirect_uri'],
    ] as Array<[Record<string, unknown>, string]>) {
      const res = await register(body)
      assert.equal(res.status, 400, `application_type must be validated: ${String(body.client_name)}`)
      assert.equal(((await res.json()) as { error?: string }).error, expectedError)
    }
    const redirectUri = 'https://client.example/callback'
    const regRes = await register({
      client_name: 'Discovery Test Client',
      redirect_uris: [redirectUri],
      grant_types: ['authorization_code'],
      response_types: ['code'],
      token_endpoint_auth_method: 'none',
    })
    assert.equal(regRes.status, 201)
    const client = (await regRes.json()) as Record<string, any>
    assert.match(String(client.client_id), /^mcp_/)
    assert.equal(client.token_endpoint_auth_method, 'none')
    assert.equal(client.client_secret, undefined, 'public client must not receive a client_secret')
    assert.equal(client.application_type, undefined, 'older clients without application_type stay accepted')
    assert.deepEqual(client.redirect_uris, [redirectUri])
    assert.deepEqual(client.grant_types, ['authorization_code'])
    assert.deepEqual(client.response_types, ['code'])
    const clientId = String(client.client_id)
    const webReg = await register({ client_name: 'Web Client', redirect_uris: ['https://one.example/cb'], application_type: 'web' })
    assert.equal(webReg.status, 201)
    assert.equal(((await webReg.json()) as { application_type?: string }).application_type, 'web')
    const nativeReg = await register({
      client_name: 'Native Client',
      redirect_uris: ['http://127.0.0.1:8912/cb'],
      application_type: 'native',
    })
    assert.equal(nativeReg.status, 201)
    assert.equal(((await nativeReg.json()) as { application_type?: string }).application_type, 'native')
    const capped = await register({ client_name: 'over-limit', redirect_uris: ['https://three.example/cb'] })
    assert.equal(capped.status, 429, 'client registration must be capped')
    assert.equal(((await capped.json()) as { error?: string }).error, 'too_many_clients')
    assert.equal(capped.headers.get('retry-after'), '3600')

    // Claim the operator passcode for the consent sign-in.
    const passcode = 'oauth-flow-password'
    const claimRes = await fetch(`${base}/api/auth/claim`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ passcode }),
    })
    assert.equal(claimRes.status, 201)
    const adminSession = ((await claimRes.json()) as { sessionToken: string }).sessionToken

    type AuthorizeParams = {
      response_type?: string
      client_id?: string
      redirect_uri?: string
      scope?: string
      state?: string
      code_challenge?: string
      code_challenge_method?: string
      resource?: string
    }
    const authorize = async (params: AuthorizeParams, cookie?: string) => {
      const url = new URL(`${base}/authorize`)
      for (const [key, value] of Object.entries(params)) {
        if (value !== undefined) url.searchParams.set(key, value)
      }
      return fetch(url, { redirect: 'manual', headers: cookie ? { Cookie: cookie } : undefined })
    }
    const baseParams = (pkce: { challenge: string }, updates: AuthorizeParams = {}): AuthorizeParams => ({
      response_type: 'code',
      client_id: clientId,
      redirect_uri: redirectUri,
      scope: 'mcp:call',
      state: 'state-full-flow-1',
      code_challenge: pkce.challenge,
      code_challenge_method: 'S256',
      resource: `${base}/mcp`,
      ...updates,
    })

    // (4) Wrong redirect URI, state, resource, scope and PKCE method are rejected.
    const pkce1 = makePkce()
    const prefixRedirect = await authorize(baseParams(pkce1, { redirect_uri: `${redirectUri}/extra` }))
    assert.equal(prefixRedirect.status, 400, 'redirect_uri must match exactly, no prefix match')
    assert.equal(prefixRedirect.headers.get('location'), null, 'bad redirect_uri must never redirect')
    assert.equal((await authorize(baseParams(pkce1, { state: '' }))).status, 400)
    assert.equal((await authorize(baseParams(pkce1, { state: 'bad state!' }))).status, 400)
    const wrongResource = await authorize(baseParams(pkce1, { resource: 'https://other.example/mcp' }))
    const wrongResourceUrl = oauthRedirectUrl(wrongResource)
    assert.equal(wrongResourceUrl.searchParams.get('error'), 'invalid_target')
    assert.equal(wrongResourceUrl.searchParams.get('state'), 'state-full-flow-1')
    const wrongScope = await authorize(baseParams(pkce1, { scope: 'mcp:call illegal:scope' }))
    assert.equal(oauthRedirectUrl(wrongScope).searchParams.get('error'), 'invalid_scope')
    const plainPkce = await authorize(baseParams(pkce1, { code_challenge_method: 'plain' }))
    assert.equal(oauthRedirectUrl(plainPkce).searchParams.get('error'), 'invalid_request')

    // (5) Full flow: /authorize -> operator login -> consent -> code -> token -> tool call.
    const authPage = await authorize(baseParams(pkce1))
    assert.equal(authPage.status, 200)
    const authHtml = await authPage.text()
    assert.match(authHtml, /Operator sign-in for MCP-AIO/)
    assert.match(authHtml, /Discovery Test Client/)
    assert.match(authHtml, /mcp:call/)
    const requestId1 = extractRequestId(authHtml)

    const badLogin = await fetch(`${base}/oauth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ request_id: requestId1, passcode: 'wrong-password' }).toString(),
      redirect: 'manual',
    })
    assert.equal(badLogin.status, 401)
    assert.match(await badLogin.text(), /Incorrect operator passcode/)

    const login = await fetch(`${base}/oauth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ request_id: requestId1, passcode }).toString(),
      redirect: 'manual',
    })
    assert.equal(login.status, 303)
    const consentLocation = login.headers.get('location') ?? ''
    assert.match(consentLocation, /^\/oauth\/consent\?id=/)
    const cookie = cookieFrom(login)
    assert.match(login.headers.get('set-cookie') ?? '', /HttpOnly/)
    assert.match(login.headers.get('set-cookie') ?? '', /SameSite=Lax/)

    const consentPage = await fetch(`${base}${consentLocation}`, { headers: { Cookie: cookie } })
    assert.equal(consentPage.status, 200)
    const consentHtml = await consentPage.text()
    assert.match(consentHtml, /Signed in as/)
    assert.match(consentHtml, /operator/)
    assert.match(consentHtml, /Discovery Test Client/)
    assert.match(consentHtml, /mcp:call/)
    assert.match(consentHtml, /name="decision" value="approve"/)
    assert.match(consentHtml, /name="decision" value="deny"/)
    assert.ok(!consentHtml.includes('Administrator scope requested'), 'admin must not be added silently')

    const approve = await fetch(`${base}/oauth/consent`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: cookie },
      body: new URLSearchParams({ request_id: extractRequestId(consentHtml), decision: 'approve' }).toString(),
      redirect: 'manual',
    })
    const callback = oauthRedirectUrl(approve)
    assert.equal(`${callback.origin}${callback.pathname}`, redirectUri)
    assert.equal(callback.searchParams.get('state'), 'state-full-flow-1')
    const code1 = callback.searchParams.get('code')
    assert.ok(code1, 'approval must redirect with an authorization code')

    const wrongRedirect = await exchange(base, {
      grant_type: 'authorization_code',
      code: code1!,
      redirect_uri: `${redirectUri}/extra`,
      client_id: clientId,
      code_verifier: pkce1.verifier,
    })
    assert.equal(wrongRedirect.status, 400, 'token exchange must reject an unregistered redirect_uri')
    assert.equal(((await wrongRedirect.json()) as { error?: string }).error, 'invalid_grant')
    // R228/T13: a code bound to this resource is not exchanged for another resource.
    for (const [label, resource] of [
      ['foreign resource', 'https://other.example/mcp'],
      ['empty resource', ''],
    ] as const) {
      const badTarget = await exchange(base, {
        grant_type: 'authorization_code',
        code: code1!,
        redirect_uri: redirectUri,
        client_id: clientId,
        code_verifier: pkce1.verifier,
        resource,
      })
      assert.equal(badTarget.status, 400, `authorization_code ${label} must be 400`)
      assert.equal(((await badTarget.json()) as { error?: string }).error, 'invalid_target')
    }
    const tokenRes = await exchange(base, {
      grant_type: 'authorization_code',
      code: code1!,
      redirect_uri: redirectUri,
      client_id: clientId,
      code_verifier: pkce1.verifier,
      resource: `${base}/mcp`,
    })
    assert.equal(tokenRes.status, 200, `token exchange failed: ${await tokenRes.clone().text()}`)
    assert.equal(tokenRes.headers.get('cache-control'), 'no-store')
    const tokenBody = (await tokenRes.json()) as Record<string, any>
    assert.match(String(tokenBody.access_token), /^aenv_/)
    assert.equal(tokenBody.token_type, 'Bearer')
    assert.equal(tokenBody.scope, 'mcp:call')
    assert.equal(tokenBody.refresh_token, undefined)
    const oauthToken = String(tokenBody.access_token)

    // Tool call works with the OAuth-issued token, and its scope limits remain enforced.
    const listCall = await rpcToolsList(base, oauthToken)
    assert.equal(listCall.status, 200, `tools/list with OAuth token failed: ${listCall.text}`)
    const tools = (listCall.payload.result as { tools?: Array<{ name: string }> } | undefined)?.tools ?? []
    assert.ok(tools.length > 0, 'the token must grant the MCP endpoint')
    const writeDenied = await rpcMemorySet(base, oauthToken, 'oauth-flow/read-only')
    assert.equal(writeDenied.status, 403, 'an mcp:call OAuth token must stay read-only on the gateway profile')
    assert.equal(writeDenied.isError, true)
    assert.match(writeDenied.text, /MCP_SCOPE_ELEVATION_REQUIRED/)

    // The issued token is an ordinary TokenStore record with only the approved scopes.
    const accessRes = await fetch(`${base}/api/access`, { headers: { Authorization: `Bearer ${adminSession}` } })
    assert.equal(accessRes.status, 200)
    const access = (await accessRes.json()) as { tokens: Array<{ id: string; label: string; scopes: string[] }> }
    const issuedRecord = access.tokens.find((record) => record.label === 'oauth:Discovery Test Client')
    assert.ok(issuedRecord, 'the OAuth token must appear in the console token list')
    assert.deepEqual(issuedRecord!.scopes, ['mcp:call'])

    // Code reuse is rejected.
    const replay = await exchange(base, {
      grant_type: 'authorization_code',
      code: code1!,
      redirect_uri: redirectUri,
      client_id: clientId,
      code_verifier: pkce1.verifier,
    })
    assert.equal(replay.status, 400)
    assert.equal(((await replay.json()) as { error?: string }).error, 'invalid_grant')

    // PKCE: a wrong verifier is rejected and the code is consumed.
    const pkce2 = makePkce()
    const page2 = await authorize(baseParams(pkce2, { state: 'state-pkce-2' }), cookie)
    assert.equal(page2.status, 200)
    const consent2 = await page2.text()
    assert.match(consent2, /Signed in as/)
    const approve2 = await fetch(`${base}/oauth/consent`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: cookie },
      body: new URLSearchParams({ request_id: extractRequestId(consent2), decision: 'approve' }).toString(),
      redirect: 'manual',
    })
    const code2 = oauthRedirectUrl(approve2).searchParams.get('code')!
    const wrongVerifier = makePkce().verifier
    const badPkce = await exchange(base, {
      grant_type: 'authorization_code',
      code: code2,
      redirect_uri: redirectUri,
      client_id: clientId,
      code_verifier: wrongVerifier,
    })
    assert.equal(badPkce.status, 400)
    const badPkceBody = (await badPkce.json()) as { error?: string; error_description?: string }
    assert.equal(badPkceBody.error, 'invalid_grant')
    assert.match(String(badPkceBody.error_description), /PKCE/)
    const afterBadPkce = await exchange(base, {
      grant_type: 'authorization_code',
      code: code2,
      redirect_uri: redirectUri,
      client_id: clientId,
      code_verifier: pkce2.verifier,
    })
    assert.equal(afterBadPkce.status, 400, 'the code must be consumed after a failed PKCE attempt')

    // (5b) R140: one screen for the first connection, scope from the 401 challenge, no admin.
    const pkceOne = makePkce()
    const oneScreenPage = await authorize(baseParams(pkceOne, { state: 'state-one-screen-1', scope: challengeScope }))
    assert.equal(oneScreenPage.status, 200)
    const oneScreenHtml = await oneScreenPage.text()
    assert.match(oneScreenHtml, /Operator sign-in for MCP-AIO/)
    assert.match(oneScreenHtml, /Discovery Test Client/)
    assert.ok(oneScreenHtml.includes(redirectUri), 'the one screen shows the redirect URI')
    assert.match(oneScreenHtml, /mcp:call/)
    assert.match(oneScreenHtml, /name="passcode"/)
    assert.match(oneScreenHtml, /name="decision" value="approve"/)
    assert.match(oneScreenHtml, /name="decision" value="deny"/)
    assert.ok(!oneScreenHtml.includes('Administrator scope requested'), 'the challenge scope must not add admin')
    assert.ok(!oneScreenHtml.includes('name="confirm_admin"'), 'no admin checkbox without an admin request')
    const oneScreenRequestId = extractRequestId(oneScreenHtml)
    assert.equal((await fetch(`${base}/oauth/login`)).status, 404, 'login and consent decisions accept POST only')
    assert.equal(
      (await fetch(`${base}/oauth/consent?id=${encodeURIComponent(oneScreenRequestId)}`)).status,
      401,
      'the consent page still requires the operator session cookie',
    )

    const wrongOneScreen = await fetch(`${base}/oauth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ request_id: oneScreenRequestId, passcode: 'wrong-password', decision: 'approve' }).toString(),
      redirect: 'manual',
    })
    assert.equal(wrongOneScreen.status, 401)
    assert.equal(wrongOneScreen.headers.get('location'), null)
    assert.equal(wrongOneScreen.headers.get('set-cookie'), null)
    assert.match(await wrongOneScreen.text(), /Incorrect operator passcode/)

    const oneScreenApprove = await fetch(`${base}/oauth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ request_id: oneScreenRequestId, passcode, decision: 'approve' }).toString(),
      redirect: 'manual',
    })
    assert.equal(oneScreenApprove.status, 302)
    assert.match(oneScreenApprove.headers.get('set-cookie') ?? '', /HttpOnly/)
    assert.match(oneScreenApprove.headers.get('set-cookie') ?? '', /SameSite=Lax/)
    const oneScreenCallback = oauthRedirectUrl(oneScreenApprove)
    assert.equal(oneScreenCallback.searchParams.get('state'), 'state-one-screen-1')
    const oneScreenCode = oneScreenCallback.searchParams.get('code')
    assert.ok(oneScreenCode, 'one-screen approval must redirect with a code')
    const oneScreenTokenRes = await exchange(base, {
      grant_type: 'authorization_code',
      code: oneScreenCode!,
      redirect_uri: redirectUri,
      client_id: clientId,
      code_verifier: pkceOne.verifier,
    })
    assert.equal(oneScreenTokenRes.status, 200)
    const oneScreenToken = (await oneScreenTokenRes.json()) as Record<string, any>
    assert.equal(oneScreenToken.scope, 'mcp:call')

    // One-screen deny returns access_denied and no code.
    const pkceDeny = makePkce()
    const denyPage = await authorize(baseParams(pkceDeny, { state: 'state-one-screen-deny' }))
    const denyRequestId = extractRequestId(await denyPage.text())
    const oneScreenDeny = await fetch(`${base}/oauth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ request_id: denyRequestId, passcode, decision: 'deny' }).toString(),
      redirect: 'manual',
    })
    const oneScreenDenyUrl = oauthRedirectUrl(oneScreenDeny)
    assert.equal(oneScreenDenyUrl.searchParams.get('error'), 'access_denied')
    assert.equal(oneScreenDenyUrl.searchParams.get('state'), 'state-one-screen-deny')
    assert.equal(oneScreenDenyUrl.searchParams.get('code'), null)

    // One-screen admin still needs the explicit checkbox and never auto-approves.
    const pkceAdminOne = makePkce()
    const adminOnePage = await authorize(baseParams(pkceAdminOne, { state: 'state-one-screen-admin', scope: 'mcp:call admin' }))
    const adminOneHtml = await adminOnePage.text()
    assert.match(adminOneHtml, /Administrator scope requested/)
    assert.match(adminOneHtml, /name="confirm_admin"/)
    const adminOneNoConfirm = await fetch(`${base}/oauth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ request_id: extractRequestId(adminOneHtml), passcode, decision: 'approve' }).toString(),
      redirect: 'manual',
    })
    assert.equal(adminOneNoConfirm.status, 400)
    assert.equal(adminOneNoConfirm.headers.get('location'), null)
    assert.match(await adminOneNoConfirm.text(), /explicit confirmation/)

    // (6) Admin is never silent: consent requires the explicit checkbox.
    const pkce3 = makePkce()
    const adminPage = await authorize(baseParams(pkce3, { state: 'state-admin-3', scope: 'mcp:call admin' }), cookie)
    assert.equal(adminPage.status, 200)
    const adminHtml = await adminPage.text()
    assert.match(adminHtml, /Administrator scope requested/)
    assert.match(adminHtml, /name="confirm_admin"/)
    const adminNoConfirm = await fetch(`${base}/oauth/consent`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: cookie },
      body: new URLSearchParams({ request_id: extractRequestId(adminHtml), decision: 'approve' }).toString(),
      redirect: 'manual',
    })
    assert.equal(adminNoConfirm.status, 400)
    assert.match(await adminNoConfirm.text(), /explicit confirmation/)

    // Deny returns access_denied with the original state and no code.
    const deny = await fetch(`${base}/oauth/consent`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: cookie },
      body: new URLSearchParams({ request_id: extractRequestId(adminHtml), decision: 'deny' }).toString(),
      redirect: 'manual',
    })
    const deniedCallback = oauthRedirectUrl(deny)
    assert.equal(deniedCallback.searchParams.get('error'), 'access_denied')
    assert.equal(deniedCallback.searchParams.get('state'), 'state-admin-3')
    assert.equal(deniedCallback.searchParams.get('code'), null)

    // (7) Revoking the token in the console cuts access; 401 keeps resource_metadata.
    const revokeRes = await fetch(`${base}/api/tokens/${issuedRecord!.id}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${adminSession}` },
    })
    assert.equal(revokeRes.status, 200)
    const afterRevoke = await rpcToolsList(base, oauthToken)
    assert.equal(afterRevoke.status, 401)
    assert.equal(
      afterRevoke.headers.get('www-authenticate'),
      `Bearer resource_metadata="${base}/.well-known/oauth-protected-resource", scope="mcp:call"`,
    )
    // (7b) Client ID Metadata Document (CIMD) alongside DCR.
    const cimdServer = await startMetadataServer()
    const cimdEnvKeys = [
      'AGENT_ENV_OAUTH_CIMD_ENABLED',
      'AGENT_ENV_OAUTH_CIMD_ALLOW_HTTP',
      'AGENT_ENV_OAUTH_CIMD_ALLOW_PRIVATE',
      'AGENT_ENV_OAUTH_CIMD_TIMEOUT_MS',
    ]
    const savedCimdEnv = new Map(cimdEnvKeys.map((key) => [key, process.env[key]]))
    const jsonRoute = (body: unknown, contentType = 'application/json') => (_req: http.IncomingMessage, res: http.ServerResponse) => {
      res.statusCode = 200
      res.setHeader('Content-Type', contentType)
      res.end(typeof body === 'string' ? body : JSON.stringify(body))
    }
    try {
      process.env.AGENT_ENV_OAUTH_CIMD_ALLOW_HTTP = '1'
      process.env.AGENT_ENV_OAUTH_CIMD_ALLOW_PRIVATE = '1'
      const cimdRedirect = 'https://cimd.example/callback'
      const cimdUrl = `${cimdServer.base}/client.json`
      cimdServer.routes.set('/client.json', jsonRoute(cimdDocument(cimdUrl)))
      cimdServer.routes.set('/mismatch.json', jsonRoute(cimdDocument(`${cimdServer.base}/other.json`)))
      cimdServer.routes.set('/missing.json', jsonRoute({ client_id: `${cimdServer.base}/missing.json`, redirect_uris: [cimdRedirect] }))
      cimdServer.routes.set('/unsafe-redirect.json', jsonRoute(cimdDocument(`${cimdServer.base}/unsafe-redirect.json`, { redirect_uris: ['http://evil.example/cb'] })))
      cimdServer.routes.set('/large.json', jsonRoute({ ...cimdDocument(`${cimdServer.base}/large.json`), padding: 'x'.repeat(6_000) }))
      cimdServer.routes.set('/html.json', jsonRoute(cimdDocument(`${cimdServer.base}/html.json`), 'text/html'))
      cimdServer.routes.set('/redirect.json', (_req, res) => {
        res.statusCode = 302
        res.setHeader('Location', `${cimdServer.base}/client.json`)
        res.end()
      })
      cimdServer.routes.set('/slow.json', (_req, res) => {
        const timer = setTimeout(() => {
          if (!res.destroyed && !res.writableEnded) {
            res.statusCode = 200
            res.setHeader('Content-Type', 'application/json')
            res.end(JSON.stringify(cimdDocument(`${cimdServer.base}/slow.json`)))
          }
        }, 250)
        timer.unref?.()
      })
      const cimdAuthorize = (clientIdValue: string, overrides: AuthorizeParams = {}, pkce: { challenge: string } = makePkce()) =>
        authorize({
          response_type: 'code',
          client_id: clientIdValue,
          redirect_uri: cimdRedirect,
          scope: 'mcp:call',
          state: `state-cimd-${randomBytes(4).toString('hex')}`,
          code_challenge: pkce.challenge,
          code_challenge_method: 'S256',
          ...overrides,
        })
      const expectCimdError = async (clientIdValue: string, expected: 'invalid_client' | 'invalid_request', overrides: AuthorizeParams = {}) => {
        const res = await cimdAuthorize(clientIdValue, overrides)
        assert.equal(res.status, 400, `CIMD rejection must be 400 for ${clientIdValue}`)
        assert.equal(res.headers.get('location'), null, 'CIMD rejection must never redirect')
        const body = (await res.json()) as { error?: string; error_description?: string }
        assert.equal(body.error, expected)
        assert.ok(!String(body.error_description).includes(cimdServer.base), 'error must not leak fetch details')
        assert.ok(!String(body.error_description).includes('127.0.0.1'), 'error must not leak addresses')
      }
      await expectCimdError(`${cimdServer.base}/mismatch.json`, 'invalid_client')
      await expectCimdError(`${cimdServer.base}/missing.json`, 'invalid_client')
      await expectCimdError(`${cimdServer.base}/unsafe-redirect.json`, 'invalid_client')
      await expectCimdError(`${cimdServer.base}/large.json`, 'invalid_client')
      await expectCimdError(`${cimdServer.base}/html.json`, 'invalid_client')
      await expectCimdError(`${cimdServer.base}/redirect.json`, 'invalid_client')
      const clientHitsBeforeRedirect = cimdServer.hits.get('/client.json') ?? 0
      assert.equal(clientHitsBeforeRedirect, 0, 'a redirect must not be followed')
      process.env.AGENT_ENV_OAUTH_CIMD_TIMEOUT_MS = '80'
      await expectCimdError(`${cimdServer.base}/slow.json`, 'invalid_client')
      delete process.env.AGENT_ENV_OAUTH_CIMD_TIMEOUT_MS
      await expectCimdError(cimdUrl, 'invalid_request', { redirect_uri: 'https://cimd.example/other' })

      // Full CIMD flow: /authorize -> operator login -> consent -> code -> token.
      const pkce = makePkce()
      const authPage = await cimdAuthorize(cimdUrl, { state: 'state-cimd-flow-1' }, pkce)
      assert.equal(authPage.status, 200, `CIMD authorize failed: ${await authPage.clone().text()}`)
      const authHtml = await authPage.text()
      assert.match(authHtml, /Operator sign-in for MCP-AIO/)
      assert.match(authHtml, /CIMD Test Client/)
      const login = await fetch(`${base}/oauth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({ request_id: extractRequestId(authHtml), passcode }).toString(),
        redirect: 'manual',
      })
      assert.equal(login.status, 303)
      const cimdCookie = cookieFrom(login)
      const cimdConsent = await fetch(`${base}${login.headers.get('location') ?? ''}`, { headers: { Cookie: cimdCookie } })
      assert.equal(cimdConsent.status, 200)
      const cimdConsentHtml = await cimdConsent.text()
      assert.match(cimdConsentHtml, /CIMD Test Client/)
      const approve = await fetch(`${base}/oauth/consent`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: cimdCookie },
        body: new URLSearchParams({ request_id: extractRequestId(cimdConsentHtml), decision: 'approve' }).toString(),
        redirect: 'manual',
      })
      const callback = oauthRedirectUrl(approve)
      assert.equal(`${callback.origin}${callback.pathname}`, cimdRedirect)
      assert.equal(callback.searchParams.get('state'), 'state-cimd-flow-1')
      const cimdCode = callback.searchParams.get('code')
      assert.ok(cimdCode, 'CIMD approval must redirect with an authorization code')
      const cimdTokenRes = await exchange(base, {
        grant_type: 'authorization_code',
        code: cimdCode!,
        redirect_uri: cimdRedirect,
        client_id: cimdUrl,
        code_verifier: pkce.verifier,
      })
      assert.equal(cimdTokenRes.status, 200, `CIMD token exchange failed: ${await cimdTokenRes.clone().text()}`)
      const cimdToken = (await cimdTokenRes.json()) as Record<string, any>
      assert.match(String(cimdToken.access_token), /^aenv_/)
      assert.equal(cimdToken.token_type, 'Bearer')
      assert.equal(cimdToken.scope, 'mcp:call')
      const cimdList = await rpcToolsList(base, String(cimdToken.access_token))
      assert.equal(cimdList.status, 200, 'the CIMD-issued token must grant the MCP endpoint')
      const access = (await (await fetch(`${base}/api/access`, { headers: { Authorization: `Bearer ${adminSession}` } })).json()) as {
        tokens: Array<{ label: string; scopes: string[] }>
      }
      assert.ok(access.tokens.some((record) => record.label === 'oauth:CIMD Test Client'), 'CIMD token must appear in the console token list')

      // Kill switch turns CIMD off in discovery and in /authorize while DCR stays.
      process.env.AGENT_ENV_OAUTH_CIMD_ENABLED = '0'
      const disabledAs = (await (await fetch(`${base}/.well-known/oauth-authorization-server`)).json()) as Record<string, unknown>
      assert.equal(disabledAs.client_id_metadata_document_supported, false)
      assert.equal(disabledAs.registration_endpoint, `${base}/oauth/register`)
      await expectCimdError(cimdUrl, 'invalid_client')
      const dcrWhileDisabled = await authorize(baseParams(pkce, { state: 'state-dcr-disabled-check' }))
      assert.equal(dcrWhileDisabled.status, 200, 'DCR must stay available while CIMD is disabled')
      console.log('PASS OAuth CIMD: metadata validation, SSRF/redirect/size/timeout guards, full flow, DCR compatibility, kill switch')
    } finally {
      for (const key of cimdEnvKeys) {
        const value = savedCimdEnv.get(key)
        if (value === undefined) delete process.env[key]
        else process.env[key] = value
      }
      await cimdServer.close()
    }

    // (8) Rate limits on /authorize and /token answer 429 with Retry-After.
    let authorizeLimited = false
    for (let i = 0; i < 80; i += 1) {
      const res = await authorize({})
      if (res.status === 429) {
        assert.ok(Number(res.headers.get('retry-after')) >= 1)
        authorizeLimited = true
        break
      }
    }
    assert.equal(authorizeLimited, true, '/authorize must rate-limit repeated attempts')
    let tokenLimited = false
    for (let i = 0; i < 80; i += 1) {
      const res = await exchange(base, { grant_type: 'authorization_code', code: 'nope', client_id: clientId })
      if (res.status === 429) {
        assert.ok(Number(res.headers.get('retry-after')) >= 1)
        tokenLimited = true
        break
      }
    }
    assert.equal(tokenLimited, true, '/token must rate-limit repeated attempts')
    console.log('PASS OAuth flow: discovery, registration cap, PKCE, consent, token, scope limits, code reuse, revocation, 401 challenge and rate limits')
  } finally {
    await stopBackground()
    server.closeAllConnections?.()
    await new Promise<void>((resolve) => server.close(() => resolve()))
    await rm(home, { recursive: true, force: true })
  }
}

type ChildReplica = {
  base: string
  child: ChildProcess
  kill: () => Promise<void>
}

async function startReplica(home: string, workspace: string, label: string): Promise<ChildReplica> {
  const child = spawn(process.execPath, ['--import', 'tsx', 'tests/oauth-replica-child.ts'], {
    cwd: process.cwd(),
    env: {
      ...process.env,
      AGENT_ENV_HOME: home,
      AGENT_ENV_WORKSPACE_DIR: workspace,
      AGENT_ENV_OAUTH_MAX_CLIENTS: '10',
      AGENT_ENV_UI_TOKEN: '',
      NODE_ENV: 'test',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  })
  let output = ''
  let errors = ''
  const port = await new Promise<number>((resolve, reject) => {
    const timeout = setTimeout(() => reject(new Error(`${label} did not start: ${errors || output}`)), 25_000)
    child.stdout?.on('data', (chunk: Buffer) => {
      output += chunk.toString('utf8')
      const match = /OAUTH_CHILD_READY (\d+)/.exec(output)
      if (match) {
        clearTimeout(timeout)
        resolve(Number(match[1]))
      }
    })
    child.stderr?.on('data', (chunk: Buffer) => {
      errors += chunk.toString('utf8')
    })
    child.once('exit', (code, signal) => {
      if (!/OAUTH_CHILD_READY/.test(output)) {
        clearTimeout(timeout)
        reject(new Error(`${label} exited before ready (${code ?? signal}): ${errors || output}`))
      }
    })
  })
  return {
    base: `http://127.0.0.1:${port}`,
    child,
    kill: async () => {
      if (child.exitCode !== null || child.signalCode !== null) return
      const exited = new Promise<void>((resolve) => child.once('exit', () => resolve()))
      child.kill('SIGKILL')
      await exited
    },
  }
}

async function registerOn(base: string, name: string, redirectUris: string[]) {
  const res = await fetch(`${base}/oauth/register`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ client_name: name, redirect_uris: redirectUris }),
  })
  assert.equal(res.status, 201, `registration failed: ${await res.clone().text()}`)
  return (await res.json()) as { client_id: string }
}

async function claimOn(base: string, passcode: string): Promise<string> {
  const res = await fetch(`${base}/api/auth/claim`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ passcode }),
  })
  assert.equal(res.status, 201, `claim failed: ${await res.clone().text()}`)
  return ((await res.json()) as { sessionToken: string }).sessionToken
}

async function startAuthorize(base: string, params: Record<string, string>, cookie?: string) {
  const url = new URL(`${base}/authorize`)
  for (const [key, value] of Object.entries(params)) url.searchParams.set(key, value)
  return fetch(url, { redirect: 'manual', headers: cookie ? { Cookie: cookie } : undefined })
}

async function runPersistenceSuite(): Promise<void> {
  const root = join('/tmp', `oauth-persist-${Date.now()}-${Math.random().toString(16).slice(2)}`)
  const workspace = join(root, 'workspace')
  await mkdir(workspace, { recursive: true })
  const redirectUri = 'https://persist.example/callback'
  try {
    // ---- Restart: the process dies after login, then again after consent. ----
    const restartHome = join(root, 'restart-home')
    await mkdir(restartHome, { recursive: true })
    const passcode = 'restart-flow-password'
    const pkce = makePkce()
    let replica = await startReplica(restartHome, workspace, 'restart-A')
    let clientId = ''
    let cookie = ''
    let consentLocation = ''
    try {
      const client = await registerOn(replica.base, 'Restart Client', [redirectUri])
      clientId = client.client_id
      await claimOn(replica.base, passcode)
      const auth = await startAuthorize(replica.base, {
        response_type: 'code',
        client_id: clientId,
        redirect_uri: redirectUri,
        scope: 'mcp:call',
        state: 'state-restart-1',
        code_challenge: pkce.challenge,
        code_challenge_method: 'S256',
        resource: `${replica.base}/mcp`,
      })
      assert.equal(auth.status, 200)
      const authHtml = await auth.text()
      const login = await fetch(`${replica.base}/oauth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({ request_id: extractRequestId(authHtml), passcode }).toString(),
        redirect: 'manual',
      })
      assert.equal(login.status, 303)
      cookie = cookieFrom(login)
      consentLocation = login.headers.get('location') ?? ''
      assert.match(consentLocation, /^\/oauth\/consent\?id=/)
      const stateAfterLogin = JSON.parse(await readFile(join(restartHome, 'oauth-state.json'), 'utf8')) as {
        pending: Record<string, unknown>
        sessions: Record<string, unknown>
      }
      assert.equal(Object.keys(stateAfterLogin.pending).length, 1, 'pending request must be on disk after login')
      assert.equal(Object.keys(stateAfterLogin.sessions).length, 1, 'operator session must be on disk after login')
      assert.ok(!JSON.stringify(stateAfterLogin).includes(cookie.split('=')[1]!), 'raw session token must not be stored')
    } finally {
      await replica.kill()
    }

    replica = await startReplica(restartHome, workspace, 'restart-B')
    let code = ''
    try {
      const consent = await fetch(`${replica.base}${consentLocation}`, { headers: { Cookie: cookie } })
      assert.equal(consent.status, 200, `consent page after restart failed: ${await consent.clone().text()}`)
      const consentHtml = await consent.text()
      assert.match(consentHtml, /Signed in as/)
      assert.match(consentHtml, /Restart Client/)
      const approve = await fetch(`${replica.base}/oauth/consent`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: cookie },
        body: new URLSearchParams({ request_id: extractRequestId(consentHtml), decision: 'approve' }).toString(),
        redirect: 'manual',
      })
      const callback = oauthRedirectUrl(approve)
      assert.equal(callback.searchParams.get('state'), 'state-restart-1')
      code = callback.searchParams.get('code') ?? ''
      assert.ok(code, 'approval on the new process must issue a code')
      const stateAfterApprove = JSON.parse(await readFile(join(restartHome, 'oauth-state.json'), 'utf8')) as {
        pending: Record<string, unknown>
        codes: Record<string, unknown>
      }
      assert.equal(Object.keys(stateAfterApprove.pending).length, 0, 'pending request is removed after approval')
      assert.equal(Object.keys(stateAfterApprove.codes).length, 1, 'authorization code is stored on disk')
      assert.ok(!JSON.stringify(stateAfterApprove).includes(code), 'authorization code must be stored hashed, not in clear text')
    } finally {
      await replica.kill()
    }

    replica = await startReplica(restartHome, workspace, 'restart-C')
    try {
      const tokenRes = await exchange(replica.base, {
        grant_type: 'authorization_code',
        code,
        redirect_uri: redirectUri,
        client_id: clientId,
        code_verifier: pkce.verifier,
      })
      assert.equal(tokenRes.status, 200, `token exchange after restart failed: ${await tokenRes.clone().text()}`)
      const tokenBody = (await tokenRes.json()) as { access_token?: string }
      assert.match(String(tokenBody.access_token), /^aenv_/)
      const list = await rpcToolsList(replica.base, String(tokenBody.access_token))
      assert.equal(list.status, 200, 'the token issued after restart must open /mcp')
      const stateAfterToken = JSON.parse(await readFile(join(restartHome, 'oauth-state.json'), 'utf8')) as {
        codes: Record<string, unknown>
      }
      assert.equal(Object.keys(stateAfterToken.codes).length, 0, 'the code is consumed on disk after exchange')
    } finally {
      await replica.kill()
    }

    // ---- Two replicas on the same AGENT_ENV_HOME: shared consent and one code use. ----
    const replicaHome = join(root, 'replica-home')
    await mkdir(replicaHome, { recursive: true })
    const replicaA = await startReplica(replicaHome, workspace, 'replica-A')
    const replicaB = await startReplica(replicaHome, workspace, 'replica-B')
    try {
      const client = await registerOn(replicaA.base, 'Replica Client', [redirectUri])
      const passcode2 = 'replica-flow-password'
      await claimOn(replicaA.base, passcode2)
      const pkce2 = makePkce()
      const auth = await startAuthorize(replicaA.base, {
        response_type: 'code',
        client_id: client.client_id,
        redirect_uri: redirectUri,
        scope: 'mcp:call',
        state: 'state-replica-1',
        code_challenge: pkce2.challenge,
        code_challenge_method: 'S256',
        resource: `${replicaA.base}/mcp`,
      })
      assert.equal(auth.status, 200)
      const login = await fetch(`${replicaA.base}/oauth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({ request_id: extractRequestId(await auth.text()), passcode: passcode2 }).toString(),
        redirect: 'manual',
      })
      assert.equal(login.status, 303)
      const cookie2 = cookieFrom(login)
      const consentLocation2 = login.headers.get('location') ?? ''
      // Consent on replica B must see the pending request and session created by A.
      const consentPageB = await fetch(`${replicaB.base}${consentLocation2}`, { headers: { Cookie: cookie2 } })
      assert.equal(consentPageB.status, 200, `replica B did not see the pending consent: ${await consentPageB.clone().text()}`)
      const consentHtmlB = await consentPageB.text()
      assert.match(consentHtmlB, /Replica Client/)
      const approveB = await fetch(`${replicaB.base}/oauth/consent`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: cookie2 },
        body: new URLSearchParams({ request_id: extractRequestId(consentHtmlB), decision: 'approve' }).toString(),
        redirect: 'manual',
      })
      const code2 = oauthRedirectUrl(approveB).searchParams.get('code') ?? ''
      assert.ok(code2, 'replica B must issue a code')
      // Same code, same instant, two replicas: exactly one succeeds.
      const body = {
        grant_type: 'authorization_code',
        code: code2,
        redirect_uri: redirectUri,
        client_id: client.client_id,
        code_verifier: pkce2.verifier,
      }
      const [first, second] = await Promise.all([exchange(replicaA.base, body), exchange(replicaB.base, body)])
      const statuses = [first.status, second.status].sort((a, b) => a - b)
      assert.deepEqual(statuses, [200, 400], `two replicas must redeem a code only once, got ${statuses.join(',')}`)
      const failed = first.status === 400 ? first : second
      const succeeded = first.status === 200 ? first : second
      assert.equal(((await failed.json()) as { error?: string }).error, 'invalid_grant')
      const tokenBody = (await succeeded.json()) as { access_token?: string }
      assert.match(String(tokenBody.access_token), /^aenv_/)
      const list = await rpcToolsList(replicaA.base, String(tokenBody.access_token))
      assert.equal(list.status, 200, 'the single issued token must open /mcp from either replica')
      const state = JSON.parse(await readFile(join(replicaHome, 'oauth-state.json'), 'utf8')) as {
        codes: Record<string, unknown>
      }
      assert.equal(Object.keys(state.codes).length, 0, 'the shared code is gone after the race')
    } finally {
      await Promise.all([replicaA.kill(), replicaB.kill()])
    }
  } finally {
    await rm(root, { recursive: true, force: true })
  }
}

async function runStateLimitsSuite(): Promise<void> {
  const { OAuthService } = await import('../src/server/oauth.js')
  const home = join('/tmp', `oauth-state-limits-${Date.now()}-${Math.random().toString(16).slice(2)}`)
  await mkdir(home, { recursive: true })
  const stateFile = join(home, 'oauth-state.json')
  let clock = 10_000_000
  const service = new OAuthService({
    home,
    maxClients: 5,
    verifyOperatorCredential: async (credential) => (credential === 'pw' ? { label: 'operator', role: 'admin' } : null),
    issueToken: async () => ({ token: 'aenv_test', record: { expiresAt: null } }),
    now: () => clock,
  })
  try {
    const clientRes = await service.registerClient(
      { client_name: 'Limits Client', redirect_uris: ['https://limits.example/cb'] },
      '10.0.0.1',
    )
    assert.equal(clientRes.status, 201)
    const clientId = String((clientRes.json as { client_id: string }).client_id)
    const pkce = makePkce()
    const query = {
      response_type: 'code',
      client_id: clientId,
      redirect_uri: 'https://limits.example/cb',
      scope: 'mcp:call',
      state: 'state-limits-1',
      code_challenge: pkce.challenge,
      code_challenge_method: 'S256',
      resource: 'https://mcp.example/mcp',
    }
    const begin = await service.beginAuthorization({ query, baseUrl: 'https://mcp.example', clientKey: '10.0.0.1', session: null })
    assert.equal(begin.status, 200)
    const requestId = extractRequestId(begin.html ?? '')
    const login = await service.login({
      body: { request_id: requestId, passcode: 'pw' },
      clientKey: '10.0.0.1',
      baseUrl: 'https://mcp.example',
    })
    assert.equal(login.status, 303)
    const setCookie = login.headers?.['Set-Cookie'] ?? ''
    const sessionToken = /mcp_aio_oauth_session=([^;]+)/.exec(setCookie)?.[1] ?? ''
    assert.ok(sessionToken)
    const session = await service.sessionFromToken(sessionToken)
    assert.ok(session, 'the persisted session must resolve')
    const persisted = await readFile(stateFile, 'utf8')
    assert.ok(!persisted.includes(sessionToken), 'raw session token must not be on disk')
    assert.match(persisted, new RegExp(createHash('sha256').update(sessionToken).digest('hex')))
    assert.equal((await stat(stateFile)).mode & 0o777, 0o600, 'oauth-state.json must be private')

    // Pending request TTL: 10 minutes; session TTL: 15 minutes.
    const consentLocationMatch = /^\/oauth\/consent\?id=(.+)$/.exec(login.location ?? '')
    assert.ok(consentLocationMatch, 'login must redirect to consent')
    const consentId = decodeURIComponent(consentLocationMatch[1]!)
    clock += 10 * 60_000 + 1
    const expired = await service.consentPage({ requestId: consentId, session, clientKey: '10.0.0.1' })
    assert.equal(expired.status, 410, 'an expired pending request must be rejected')
    assert.ok(await service.sessionFromToken(sessionToken), 'the 15 minute session is still valid at 10 minutes')
    // Any next request writes the cleaned state.
    await service.registerClient(null, '10.0.0.2')
    let state = JSON.parse(await readFile(stateFile, 'utf8')) as {
      pending: Record<string, unknown>
      sessions: Record<string, unknown>
    }
    assert.equal(Object.keys(state.pending).length, 0, 'expired pending requests are pruned from disk')
    assert.equal(Object.keys(state.sessions).length, 1)
    clock += 5 * 60_000 + 1
    assert.equal(await service.sessionFromToken(sessionToken), null, 'the session expires after 15 minutes')
    await service.registerClient(null, '10.0.0.3')
    state = JSON.parse(await readFile(stateFile, 'utf8')) as {
      pending: Record<string, unknown>
      sessions: Record<string, unknown>
    }
    assert.equal(Object.keys(state.sessions).length, 0, 'expired sessions are pruned from disk')

    // Code TTL: 60 seconds; expired codes are removed on the exchange attempt.
    const pkce2 = makePkce()
    const begin2 = await service.beginAuthorization({
      query: { ...query, code_challenge: pkce2.challenge, state: 'state-limits-2' },
      baseUrl: 'https://mcp.example',
      clientKey: '10.0.0.4',
      session: null,
    })
    const requestId2 = extractRequestId(begin2.html ?? '')
    const login2 = await service.login({
      body: { request_id: requestId2, passcode: 'pw' },
      clientKey: '10.0.0.4',
      baseUrl: 'https://mcp.example',
    })
    const cookie2 = /mcp_aio_oauth_session=([^;]+)/.exec(login2.headers?.['Set-Cookie'] ?? '')?.[1] ?? ''
    const session2 = await service.sessionFromToken(cookie2)
    assert.ok(session2)
    const approve2 = await service.decideConsent({
      body: { request_id: requestId2, decision: 'approve' },
      session: session2,
      clientKey: '10.0.0.4',
    })
    const code2 = new URL(approve2.location ?? '', 'https://client.example').searchParams.get('code') ?? ''
    assert.ok(code2)
    clock += 61_000
    const expiredCode = await service.exchangeToken({
      body: {
        grant_type: 'authorization_code',
        code: code2,
        redirect_uri: 'https://limits.example/cb',
        client_id: clientId,
        code_verifier: pkce2.verifier,
      },
      clientKey: '10.0.0.4',
    })
    assert.equal(expiredCode.status, 400)
    assert.equal((expiredCode.json as { error?: string }).error, 'invalid_grant')
    const stateAfterExpired = JSON.parse(await readFile(stateFile, 'utf8')) as { codes: Record<string, unknown> }
    assert.equal(Object.keys(stateAfterExpired.codes).length, 0, 'expired code is removed from disk')

    // Size limit: a synthetic oversized state is trimmed under 1 MB and capped per category.
    const future = clock + 60 * 60_000
    const huge = 'x'.repeat(8_000)
    const pendingRecords: Record<string, unknown> = {}
    for (let i = 0; i < 250; i += 1) {
      pendingRecords[`req_${i}`] = {
        id: `req_${i}`,
        clientId,
        redirectUri: 'https://limits.example/cb',
        scopes: ['mcp:call'],
        state: huge,
        resource: 'https://mcp.example/mcp',
        codeChallenge: pkce.challenge,
        codeChallengeMethod: 'S256',
        expiresAt: future,
        sessionHash: null,
      }
    }
    pendingRecords.req_expired = {
      ...(pendingRecords.req_0 as Record<string, unknown>),
      id: 'req_expired',
      expiresAt: clock - 1,
    }
    await writeFile(
      stateFile,
      `${JSON.stringify({ version: 1, updatedAt: new Date(clock).toISOString(), pending: pendingRecords, codes: {}, sessions: {}, rateBuckets: {} })}\n`,
    )
    await service.registerClient(null, '10.9.9.9')
    const trimmedRaw = await readFile(stateFile, 'utf8')
    assert.ok(
      Buffer.byteLength(trimmedRaw, 'utf8') <= 1_000_000,
      `oauth-state.json must be capped at 1 MB, got ${Buffer.byteLength(trimmedRaw, 'utf8')}`,
    )
    const trimmed = JSON.parse(trimmedRaw) as { pending: Record<string, unknown> }
    assert.ok(Object.keys(trimmed.pending).length <= 200, 'pending requests must be capped at 200')
    assert.equal(trimmed.pending.req_expired, undefined, 'expired records must be dropped before the size trim')
  } finally {
    await rm(home, { recursive: true, force: true })
  }
}


type MetadataRoute = (req: http.IncomingMessage, res: http.ServerResponse) => void

async function startMetadataServer(): Promise<{
  base: string
  routes: Map<string, MetadataRoute>
  hits: Map<string, number>
  close: () => Promise<void>
}> {
  const routes = new Map<string, MetadataRoute>()
  const hits = new Map<string, number>()
  const server = http.createServer((req, res) => {
    const path = new URL(req.url ?? '/', 'http://metadata.test').pathname
    hits.set(path, (hits.get(path) ?? 0) + 1)
    const handler = routes.get(path)
    if (handler) handler(req, res)
    else {
      res.statusCode = 404
      res.end('not found')
    }
  })
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject)
    server.listen(0, '127.0.0.1', () => resolve())
  })
  const address = server.address()
  if (!address || typeof address !== 'object') throw new Error('metadata server did not bind a port')
  return {
    base: `http://127.0.0.1:${address.port}`,
    routes,
    hits,
    close: async () => {
      server.closeAllConnections?.()
      await new Promise<void>((resolve) => server.close(() => resolve()))
    },
  }
}

function cimdDocument(clientId: string, overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    client_id: clientId,
    client_name: 'CIMD Test Client',
    redirect_uris: ['https://cimd.example/callback'],
    grant_types: ['authorization_code'],
    response_types: ['code'],
    token_endpoint_auth_method: 'none',
    ...overrides,
  }
}

async function runLoopbackRedirectSuite(): Promise<void> {
  const home = join('/tmp', `oauth-loopback-${Date.now()}-${Math.random().toString(16).slice(2)}`)
  await mkdir(home, { recursive: true })
  const metadata = await startMetadataServer()
  const envKeys = ['AGENT_ENV_OAUTH_CIMD_ENABLED', 'AGENT_ENV_OAUTH_CIMD_ALLOW_HTTP', 'AGENT_ENV_OAUTH_CIMD_ALLOW_PRIVATE']
  const saved = new Map(envKeys.map((key) => [key, process.env[key]]))
  const jsonRoute = (body: unknown): MetadataRoute => (_req, res) => {
    res.statusCode = 200
    res.setHeader('Content-Type', 'application/json')
    res.end(JSON.stringify(body))
  }
  try {
    for (const key of envKeys) delete process.env[key]
    process.env.AGENT_ENV_OAUTH_CIMD_ALLOW_HTTP = '1'
    process.env.AGENT_ENV_OAUTH_CIMD_ALLOW_PRIVATE = '1'
    const service = new OAuthService({
      home,
      maxClients: 20,
      verifyOperatorCredential: async () => ({ label: 'operator', role: 'admin' }),
      issueToken: async () => ({ token: 'aenv_loopback_test', record: { expiresAt: null } }),
    })
    const baseUrl = 'https://mcp.example'
    const clientKey = '127.0.0.1'
    const register = async (redirectUris: string[], applicationType?: 'native' | 'web') => {
      const res = await service.registerClient(
        { client_name: 'Loopback Client', redirect_uris: redirectUris, ...(applicationType ? { application_type: applicationType } : {}) },
        clientKey,
      )
      assert.equal(res.status, 201, `loopback DCR failed: ${JSON.stringify(res.json)}`)
      return String((res.json as { client_id: string }).client_id)
    }
    const begin = (clientId: string, redirectUri: string, state: string) => {
      const pkce = makePkce()
      return {
        pkce,
        result: service.beginAuthorization({
          query: {
            response_type: 'code',
            client_id: clientId,
            redirect_uri: redirectUri,
            scope: 'mcp:call',
            state,
            code_challenge: pkce.challenge,
            code_challenge_method: 'S256',
          },
          baseUrl,
          clientKey,
          session: null,
        }),
      }
    }
    const approve = async (clientId: string, redirectUri: string, state: string) => {
      const { pkce, result } = begin(clientId, redirectUri, state)
      const auth = await result
      assert.equal(auth.status, 200, `loopback authorize failed for ${redirectUri}: ${JSON.stringify(auth.json)}`)
      assert.ok(String(auth.html).includes(redirectUri), `login page must show the exact requested redirect_uri ${redirectUri}`)
      const login = await service.login({
        body: { request_id: extractRequestId(String(auth.html)), passcode: 'op-pass', decision: 'approve' },
        clientKey,
        baseUrl,
      })
      assert.equal(login.status, 302, `loopback approval failed for ${redirectUri}: ${JSON.stringify(login.json)}`)
      const location = String(login.location)
      assert.ok(location.startsWith(redirectUri), `approval must redirect to the exact requested URI ${redirectUri}, got ${location}`)
      const code = new URL(location).searchParams.get('code')
      assert.ok(code, 'loopback approval must issue a code')
      return { code: code!, pkce }
    }
    const exchange = (clientId: string, redirectUri: string, code: string, verifier: string) =>
      service.exchangeToken({
        body: {
          grant_type: 'authorization_code',
          code,
          redirect_uri: redirectUri,
          client_id: clientId,
          code_verifier: verifier,
        },
        clientKey,
        baseUrl,
      })
    const expectAuthorizeRejected = async (clientId: string, redirectUri: string, state: string) => {
      const { result } = begin(clientId, redirectUri, state)
      const res = await result
      assert.equal(res.status, 400, `redirect_uri must be rejected at /authorize: ${redirectUri}`)
    }

    // DCR: registered with a fixed loopback port, request uses an ephemeral port.
    const fixedPortClient = await register(['http://127.0.0.1:41000/callback'], 'native')
    const flow = await approve(fixedPortClient, 'http://127.0.0.1:42000/callback', 'lo-dcr-1')
    const token = await exchange(fixedPortClient, 'http://127.0.0.1:42000/callback', flow.code, flow.pkce.verifier)
    assert.equal(token.status, 200, `loopback DCR token exchange failed: ${JSON.stringify(token.json)}`)
    assert.equal((token.json as { token_type?: string }).token_type, 'Bearer')
    // The code is bound to the exact port from the authorization request.
    const bound = await approve(fixedPortClient, 'http://127.0.0.1:42000/callback', 'lo-dcr-2')
    const wrongPortExchange = await exchange(fixedPortClient, 'http://127.0.0.1:43000/callback', bound.code, bound.pkce.verifier)
    assert.equal(wrongPortExchange.status, 400)
    assert.equal((wrongPortExchange.json as { error?: string }).error, 'invalid_grant')
    const rightPortExchange = await exchange(fixedPortClient, 'http://127.0.0.1:42000/callback', bound.code, bound.pkce.verifier)
    assert.equal(rightPortExchange.status, 200, 'the code must still work on the exact authorized port')

    // DCR: registered localhost without a port, request uses a random port (and the portless form).
    const localhostClient = await register(['http://localhost/callback'], 'native')
    const localhostFlow = await approve(localhostClient, 'http://localhost:43111/callback', 'lo-localhost-1')
    const localhostToken = await exchange(localhostClient, 'http://localhost:43111/callback', localhostFlow.code, localhostFlow.pkce.verifier)
    assert.equal(localhostToken.status, 200, 'localhost loopback with a random port must exchange')
    const portlessFlow = await approve(localhostClient, 'http://localhost/callback', 'lo-localhost-2')
    const portlessToken = await exchange(localhostClient, 'http://localhost/callback', portlessFlow.code, portlessFlow.pkce.verifier)
    assert.equal(portlessToken.status, 200, 'exact portless localhost redirect_uri must keep working')

    // DCR: IPv6 loopback host is compared after normalization; only the port differs.
    const ipv6Client = await register(['http://[0:0:0:0:0:0:0:1]:41000/callback'], 'native')
    const ipv6Flow = await approve(ipv6Client, 'http://[::1]:42000/callback', 'lo-ipv6-1')
    const ipv6Token = await exchange(ipv6Client, 'http://[::1]:42000/callback', ipv6Flow.code, ipv6Flow.pkce.verifier)
    assert.equal(ipv6Token.status, 200, 'IPv6 loopback normalized to ::1 must exchange on another port')

    // DCR: host, path, query and https port must still match exactly.
    await expectAuthorizeRejected(fixedPortClient, 'http://localhost:42000/callback', 'lo-reject-host')
    await expectAuthorizeRejected(fixedPortClient, 'http://127.0.0.1:42000/other', 'lo-reject-path')
    await expectAuthorizeRejected(fixedPortClient, 'http://127.0.0.1:42000/callback?x=1', 'lo-reject-query')
    const pathPairClient = await register(['http://127.0.0.1:41000/a'], 'native')
    await expectAuthorizeRejected(pathPairClient, 'http://127.0.0.1:42000/b', 'lo-reject-ab')
    const queryClient = await register(['http://127.0.0.1:41000/cb?a=1'], 'native')
    await expectAuthorizeRejected(queryClient, 'http://127.0.0.1:42000/cb?a=2', 'lo-reject-query-value')
    const queryFlow = await approve(queryClient, 'http://127.0.0.1:42001/cb?a=1', 'lo-query-ok')
    const queryToken = await exchange(queryClient, 'http://127.0.0.1:42001/cb?a=1', queryFlow.code, queryFlow.pkce.verifier)
    assert.equal(queryToken.status, 200, 'loopback redirect with the same query and another port must work')
    const httpsClient = await register(['https://loop.example/callback'], 'web')
    await expectAuthorizeRejected(httpsClient, 'https://loop.example:444/callback', 'lo-reject-https-port')
    const httpsPortClient = await register(['https://loop.example:444/callback'], 'web')
    await expectAuthorizeRejected(httpsPortClient, 'https://loop.example:445/callback', 'lo-reject-https-other-port')
    const httpsFlow = await approve(httpsClient, 'https://loop.example/callback', 'lo-https-exact')
    const httpsToken = await exchange(httpsClient, 'https://loop.example/callback', httpsFlow.code, httpsFlow.pkce.verifier)
    assert.equal(httpsToken.status, 200, 'exact https redirect_uri must keep working')

    // CIMD: document registers loopback without a port; request uses an ephemeral port.
    const cimdLoopbackUrl = `${metadata.base}/loopback.json`
    metadata.routes.set(
      '/loopback.json',
      jsonRoute(cimdDocument(cimdLoopbackUrl, { redirect_uris: ['http://127.0.0.1/callback'] })),
    )
    const cimdFlow = await approve(cimdLoopbackUrl, 'http://127.0.0.1:43210/callback', 'lo-cimd-1')
    const cimdToken = await exchange(cimdLoopbackUrl, 'http://127.0.0.1:43210/callback', cimdFlow.code, cimdFlow.pkce.verifier)
    assert.equal(cimdToken.status, 200, `CIMD loopback ephemeral port exchange failed: ${JSON.stringify(cimdToken.json)}`)
    const cimdBound = await approve(cimdLoopbackUrl, 'http://127.0.0.1:43210/callback', 'lo-cimd-2')
    const cimdWrongPort = await exchange(cimdLoopbackUrl, 'http://127.0.0.1:43211/callback', cimdBound.code, cimdBound.pkce.verifier)
    assert.equal(cimdWrongPort.status, 400)
    assert.equal((cimdWrongPort.json as { error?: string }).error, 'invalid_grant')
    const cimdLocalhostUrl = `${metadata.base}/loopback-localhost.json`
    metadata.routes.set(
      '/loopback-localhost.json',
      jsonRoute(cimdDocument(cimdLocalhostUrl, { redirect_uris: ['http://localhost/callback'] })),
    )
    const cimdLocalhostFlow = await approve(cimdLocalhostUrl, 'http://localhost:43212/callback', 'lo-cimd-3')
    const cimdLocalhostToken = await exchange(cimdLocalhostUrl, 'http://localhost:43212/callback', cimdLocalhostFlow.code, cimdLocalhostFlow.pkce.verifier)
    assert.equal(cimdLocalhostToken.status, 200, 'CIMD localhost without a port must work with an ephemeral port')
    const cimdBeginWrongHost = begin(cimdLoopbackUrl, 'http://localhost:43210/callback', 'lo-cimd-wrong-host')
    const cimdWrongHost = await cimdBeginWrongHost.result
    assert.equal(cimdWrongHost.status, 400, 'CIMD loopback must not accept another loopback host')
    assert.equal((cimdWrongHost.json as { error?: string }).error, 'invalid_request')

    console.log('PASS OAuth loopback redirect: RFC 8252 any port for http loopback (DCR + CIMD), exact https/host/path/query, code bound to requested port')
  } finally {
    for (const key of envKeys) {
      const value = saved.get(key)
      if (value === undefined) delete process.env[key]
      else process.env[key] = value
    }
    await metadata.close()
    await rm(home, { recursive: true, force: true })
  }
}

async function runCimdSuite(): Promise<void> {
  const home = join('/tmp', `oauth-cimd-${Date.now()}-${Math.random().toString(16).slice(2)}`)
  await mkdir(home, { recursive: true })
  const metadata = await startMetadataServer()
  const envKeys = [
    'AGENT_ENV_OAUTH_CIMD_ENABLED',
    'AGENT_ENV_OAUTH_CIMD_ALLOW_HTTP',
    'AGENT_ENV_OAUTH_CIMD_ALLOW_PRIVATE',
    'AGENT_ENV_OAUTH_CIMD_TIMEOUT_MS',
    'AGENT_ENV_OAUTH_CIMD_MAX_BYTES',
    'AGENT_ENV_OAUTH_CIMD_CACHE_TTL_MS',
    'AGENT_ENV_OAUTH_CIMD_CACHE_MAX_ENTRIES',
  ]
  const saved = new Map(envKeys.map((key) => [key, process.env[key]]))
  const jsonRoute = (body: unknown, contentType = 'application/json', headers: Record<string, string> = {}): MetadataRoute => (_req, res) => {
    res.statusCode = 200
    res.setHeader('Content-Type', contentType)
    for (const [name, value] of Object.entries(headers)) res.setHeader(name, value)
    res.end(typeof body === 'string' ? body : JSON.stringify(body))
  }
  try {
    for (const key of envKeys) delete process.env[key]
    const redirect = 'https://cimd.example/callback'
    const validUrl = `${metadata.base}/valid.json`
    const cimdEc = generateKeyPairSync('ec', { namedCurve: 'P-256' })
    const cimdJwk = { ...(cimdEc.publicKey.export({ format: 'jwk' }) as Record<string, unknown>), kid: 'cimd-ec-1', use: 'sig', alg: 'ES256' }
    metadata.routes.set('/valid.json', jsonRoute(cimdDocument(validUrl)))
    metadata.routes.set('/mismatch.json', jsonRoute(cimdDocument(`${metadata.base}/different.json`)))
    metadata.routes.set('/missing.json', jsonRoute({ client_id: `${metadata.base}/missing.json`, redirect_uris: [redirect] }))
    metadata.routes.set('/unsafe-redirect.json', jsonRoute(cimdDocument(`${metadata.base}/unsafe-redirect.json`, { redirect_uris: ['http://evil.example/cb'] })))
    metadata.routes.set('/bad-grant.json', jsonRoute(cimdDocument(`${metadata.base}/bad-grant.json`, { grant_types: ['client_credentials'] })))
    metadata.routes.set('/bad-response.json', jsonRoute(cimdDocument(`${metadata.base}/bad-response.json`, { response_types: ['token'] })))
    metadata.routes.set('/bad-auth.json', jsonRoute(cimdDocument(`${metadata.base}/bad-auth.json`, { token_endpoint_auth_method: 'client_secret_basic' })))
    metadata.routes.set('/secret.json', jsonRoute(cimdDocument(`${metadata.base}/secret.json`, { client_secret: 's3cret' })))
    metadata.routes.set('/large.json', jsonRoute({ ...cimdDocument(`${metadata.base}/large.json`), padding: 'x'.repeat(6_000) }))
    metadata.routes.set('/html.json', jsonRoute(cimdDocument(`${metadata.base}/html.json`), 'text/html'))
    metadata.routes.set('/redirect.json', (_req, res) => {
      res.statusCode = 302
      res.setHeader('Location', validUrl)
      res.end()
    })
    metadata.routes.set('/slow.json', (_req, res) => {
      const timer = setTimeout(() => {
        if (!res.destroyed && !res.writableEnded) {
          res.statusCode = 200
          res.setHeader('Content-Type', 'application/json')
          res.end(JSON.stringify(cimdDocument(`${metadata.base}/slow.json`)))
        }
      }, 300)
      timer.unref?.()
    })
    metadata.routes.set('/a.json', jsonRoute(cimdDocument(`${metadata.base}/a.json`)))
    metadata.routes.set('/b.json', jsonRoute(cimdDocument(`${metadata.base}/b.json`)))
    // R166: HTTP cache headers on CIMD responses.
    metadata.routes.set('/no-store.json', jsonRoute(cimdDocument(`${metadata.base}/no-store.json`), 'application/json', { 'Cache-Control': 'no-store' }))
    metadata.routes.set('/no-cache.json', jsonRoute(cimdDocument(`${metadata.base}/no-cache.json`), 'application/json', { 'Cache-Control': 'no-cache' }))
    metadata.routes.set('/max-age-60.json', jsonRoute(cimdDocument(`${metadata.base}/max-age-60.json`), 'application/json', { 'Cache-Control': 'max-age=60' }))
    metadata.routes.set('/max-age-long.json', jsonRoute(cimdDocument(`${metadata.base}/max-age-long.json`), 'application/json', { 'Cache-Control': 'public, max-age=3600' }))
    metadata.routes.set('/expires-past.json', jsonRoute(cimdDocument(`${metadata.base}/expires-past.json`), 'application/json', { Expires: 'Thu, 01 Jan 1970 00:00:00 GMT' }))
    metadata.routes.set('/expires-soon.json', jsonRoute(cimdDocument(`${metadata.base}/expires-soon.json`), 'application/json', { Expires: new Date(1_700_000_000_000 + 30_000).toUTCString() }))
    metadata.routes.set('/bad-cache.json', jsonRoute(cimdDocument(`${metadata.base}/bad-cache.json`), 'application/json', { 'Cache-Control': 'max-age=oops', Expires: 'not-a-date' }))
    metadata.routes.set('/unknown-cache.json', jsonRoute(cimdDocument(`${metadata.base}/unknown-cache.json`), 'application/json', { 'Cache-Control': 'stale-while-revalidate=60' }))
    // R166: CIMD documents with private_key_jwt (inline jwks and jwks_uri).
    metadata.routes.set('/jwks.json', jsonRoute({ keys: [cimdJwk] }))
    metadata.routes.set('/jwks-large.json', jsonRoute({ keys: [cimdJwk], padding: 'x'.repeat(6_000) }))
    metadata.routes.set('/jwks-html.json', jsonRoute('<html>not json</html>', 'text/html'))
    metadata.routes.set('/jwks-redirect.json', (_req, res) => {
      res.statusCode = 302
      res.setHeader('Location', `${metadata.base}/jwks.json`)
      res.end()
    })
    const pkjwtDoc = (path: string, overrides: Record<string, unknown> = {}) =>
      cimdDocument(`${metadata.base}${path}`, { token_endpoint_auth_method: 'private_key_jwt', ...overrides })
    metadata.routes.set('/pkjwt-inline.json', jsonRoute(pkjwtDoc('/pkjwt-inline.json', { jwks: { keys: [cimdJwk] } })))
    metadata.routes.set('/pkjwt-uri.json', jsonRoute(pkjwtDoc('/pkjwt-uri.json', { jwks_uri: `${metadata.base}/jwks.json` })))
    metadata.routes.set('/pkjwt-no-jwks.json', jsonRoute(pkjwtDoc('/pkjwt-no-jwks.json')))
    metadata.routes.set('/pkjwt-ssrf.json', jsonRoute(pkjwtDoc('/pkjwt-ssrf.json', { jwks_uri: 'http://169.254.169.254/latest/meta-data/jwks.json' })))
    metadata.routes.set('/pkjwt-redirect.json', jsonRoute(pkjwtDoc('/pkjwt-redirect.json', { jwks_uri: `${metadata.base}/jwks-redirect.json` })))
    metadata.routes.set('/pkjwt-large.json', jsonRoute(pkjwtDoc('/pkjwt-large.json', { jwks_uri: `${metadata.base}/jwks-large.json` })))
    metadata.routes.set('/pkjwt-html.json', jsonRoute(pkjwtDoc('/pkjwt-html.json', { jwks_uri: `${metadata.base}/jwks-html.json` })))
    metadata.routes.set('/pkjwt-bad-jwks.json', jsonRoute(pkjwtDoc('/pkjwt-bad-jwks.json', { jwks: { keys: [{ kty: 'oct', k: 'secret' }] } })))
    metadata.routes.set('/pkjwt-secret-jwk.json', jsonRoute(pkjwtDoc('/pkjwt-secret-jwk.json', { jwks: { keys: [{ ...cimdJwk, d: 'private-material' }] } })))
    metadata.routes.set('/pkjwt-both-jwks.json', jsonRoute(pkjwtDoc('/pkjwt-both-jwks.json', { jwks: { keys: [cimdJwk] }, jwks_uri: `${metadata.base}/jwks.json` })))
    metadata.routes.set('/both-jwks-public.json', jsonRoute(cimdDocument(`${metadata.base}/both-jwks-public.json`, { jwks: { keys: [cimdJwk] }, jwks_uri: `${metadata.base}/jwks.json` })))
    metadata.routes.set('/secret-expires.json', jsonRoute(cimdDocument(`${metadata.base}/secret-expires.json`, { client_secret_expires_at: 1_700_000_000 })))

    // R277 (T69): SEP-3149 plural auth-method transition (singular absent unless set).
    const pluralDoc = (path: string, overrides: Record<string, unknown>) =>
      cimdDocument(`${metadata.base}${path}`, { token_endpoint_auth_method: undefined, ...overrides })
    metadata.routes.set('/plural-chatgpt.json', jsonRoute(cimdDocument(`${metadata.base}/plural-chatgpt.json`, {
      token_endpoint_auth_method: 'private_key_jwt',
      token_endpoint_auth_methods_supported: ['none', 'private_key_jwt'],
      jwks_uri: `${metadata.base}/jwks.json`,
    })))
    metadata.routes.set('/plural-pkjwt-uri.json', jsonRoute(pluralDoc('/plural-pkjwt-uri.json', {
      token_endpoint_auth_methods_supported: ['private_key_jwt'],
      jwks_uri: `${metadata.base}/jwks.json`,
    })))
    metadata.routes.set('/plural-pkjwt-inline.json', jsonRoute(pluralDoc('/plural-pkjwt-inline.json', {
      token_endpoint_auth_methods_supported: ['private_key_jwt'],
      jwks: { keys: [cimdJwk] },
    })))
    metadata.routes.set('/plural-none.json', jsonRoute(pluralDoc('/plural-none.json', {
      token_endpoint_auth_methods_supported: ['none'],
    })))
    metadata.routes.set('/plural-none-and-pkjwt-no-keys.json', jsonRoute(pluralDoc('/plural-none-and-pkjwt-no-keys.json', {
      token_endpoint_auth_methods_supported: ['none', 'private_key_jwt'],
    })))
    metadata.routes.set('/singular-none-in-array.json', jsonRoute(cimdDocument(`${metadata.base}/singular-none-in-array.json`, {
      token_endpoint_auth_method: 'none',
      token_endpoint_auth_methods_supported: ['none', 'private_key_jwt'],
      jwks: { keys: [cimdJwk] },
    })))
    metadata.routes.set('/plural-pkjwt-no-jwks.json', jsonRoute(pluralDoc('/plural-pkjwt-no-jwks.json', {
      token_endpoint_auth_methods_supported: ['private_key_jwt'],
    })))
    const badPluralRoutes: Record<string, Record<string, unknown>> = {
      '/plural-inconsistent.json': {
        token_endpoint_auth_method: 'private_key_jwt',
        token_endpoint_auth_methods_supported: ['none'],
        jwks: { keys: [cimdJwk] },
      },
      '/plural-inconsistent-none.json': {
        token_endpoint_auth_method: 'none',
        token_endpoint_auth_methods_supported: ['private_key_jwt'],
        jwks: { keys: [cimdJwk] },
      },
      '/plural-empty.json': { token_endpoint_auth_methods_supported: [] },
      '/plural-not-array.json': { token_endpoint_auth_methods_supported: 'none' },
      '/plural-bad-value.json': { token_endpoint_auth_methods_supported: ['none', 42] },
      '/plural-shared-secret.json': { token_endpoint_auth_methods_supported: ['client_secret_basic', 'client_secret_post'] },
      '/plural-shared-secret-singular.json': { token_endpoint_auth_method: 'client_secret_post' },
      '/plural-unknown-method.json': { token_endpoint_auth_methods_supported: ['none', 'client_secret_basic'] },
    }
    for (const [path, overrides] of Object.entries(badPluralRoutes)) {
      metadata.routes.set(path, jsonRoute(pluralDoc(path, overrides)))
    }

    // R260: CIMD draft-03 software_statement restrictions and public-key checks.
    const softwareKey = generateKeyPairSync('rsa', { modulusLength: 2048 })
    const softwareJwt = (claims: Record<string, unknown> = {}) =>
      signJwt('RS256', softwareKey.privateKey, { kid: 'sw-conf-1' }, {
        iss: 'https://software.example',
        software_id: 'sw-conf-1',
        client_name: 'CIMD Test Client',
        ...claims,
      })
    const softwareDoc = (path: string, statement: unknown, overrides: Record<string, unknown> = {}) =>
      cimdDocument(`${metadata.base}${path}`, { software_statement: statement, ...overrides })
    metadata.routes.set('/software-valid.json', jsonRoute(softwareDoc('/software-valid.json', softwareJwt({
      client_id: `${metadata.base}/software-valid.json`,
      token_endpoint_auth_methods_supported: ['none'],
      grant_types: ['authorization_code'],
      response_types: ['code'],
      redirect_uris: [redirect],
      jwks: { keys: [cimdJwk] },
    }))))
    metadata.routes.set('/software-array-valid.json', jsonRoute(softwareDoc('/software-array-valid.json', softwareJwt({
      token_endpoint_auth_methods_supported: ['none'],
    }))))
    metadata.routes.set('/pkjwt-software-valid.json', jsonRoute(pkjwtDoc('/pkjwt-software-valid.json', {
      jwks_uri: `${metadata.base}/jwks.json`,
      software_statement: softwareJwt({
        client_id: `${metadata.base}/pkjwt-software-valid.json`,
        token_endpoint_auth_methods_supported: ['private_key_jwt'],
        jwks_uri: `${metadata.base}/jwks.json`,
      }),
    })))
    const badSoftwareRoutes: Record<string, unknown> = {
      '/software-bad-jwt.json': 'not-a-jwt',
      '/software-none-alg.json': `${b64urlJson({ alg: 'none', typ: 'JWT' })}.${b64urlJson({ iss: 'https://software.example' })}.c2ln`,
      '/software-bad-header.json': `${b64urlJson({ alg: 'RS256', typ: 'JWT' })}.${b64urlJson({ iss: 'https://software.example' })}.not*base64`,
      '/software-malformed-payload.json': `${b64urlJson({ alg: 'RS256', typ: 'JWT' })}.not-json.c2ln`,
      '/software-missing-iss.json': softwareJwt({ iss: undefined }),
      '/software-bad-client.json': softwareJwt({ client_id: `${metadata.base}/other.json` }),
      '/software-bad-name.json': softwareJwt({ client_name: 42 }),
      '/software-bad-redirect.json': softwareJwt({ redirect_uris: ['http://evil.example/cb'] }),
      '/software-bad-grant.json': softwareJwt({ grant_types: ['client_credentials'] }),
      '/software-bad-response.json': softwareJwt({ response_types: ['token'] }),
      '/software-bad-auth.json': softwareJwt({ token_endpoint_auth_method: 'client_secret_basic' }),
      '/software-bad-auths.json': softwareJwt({ token_endpoint_auth_methods_supported: ['client_secret_post'] }),
      '/software-inconsistent-auth.json': softwareJwt({ token_endpoint_auth_method: 'private_key_jwt', token_endpoint_auth_methods_supported: ['none'] }),
      '/software-conflict-auth.json': softwareJwt({ token_endpoint_auth_method: 'private_key_jwt' }),
      '/software-secret.json': softwareJwt({ client_secret: 's3cret' }),
      '/software-secret-expiry.json': softwareJwt({ client_secret_expires_at: 1_700_000_000 }),
      '/software-both-jwks.json': softwareJwt({ jwks: { keys: [cimdJwk] }, jwks_uri: `${metadata.base}/jwks.json` }),
      '/software-private-jwk.json': softwareJwt({ jwks: { keys: [{ ...cimdJwk, d: 'private-material' }] } }),
      '/software-bad-jwks.json': softwareJwt({ jwks: { keys: [{ kty: 'oct', k: 'secret' }] } }),
    }
    for (const [path, statement] of Object.entries(badSoftwareRoutes)) {
      metadata.routes.set(path, jsonRoute(softwareDoc(path, statement)))
    }

    // HTTPS-only by default; plain http needs the test switch.
    await assert.rejects(fetchCimdClient(validUrl), (error: any) => error?.code === 'invalid_client')
    process.env.AGENT_ENV_OAUTH_CIMD_ALLOW_HTTP = '1'
    // Loopback/private is refused without the private test switch.
    await assert.rejects(fetchCimdClient(validUrl), (error: any) => error?.code === 'invalid_client')
    await assert.rejects(
      fetchCimdClient('https://169.254.169.254/latest/meta-data'),
      (error: any) => error?.code === 'invalid_client',
    )
    process.env.AGENT_ENV_OAUTH_CIMD_ALLOW_PRIVATE = '1'
    const valid = await fetchCimdClient(validUrl)
    assert.equal(valid.client_id, validUrl)
    assert.equal(valid.client_name, 'CIMD Test Client')
    assert.deepEqual(valid.redirect_uris, [redirect])
    assert.equal(valid.token_endpoint_auth_method, 'none')
    assert.equal(valid.jwks, undefined)
    const inlineJwks = await fetchCimdClient(`${metadata.base}/pkjwt-inline.json`)
    assert.equal(inlineJwks.token_endpoint_auth_method, 'private_key_jwt')
    assert.deepEqual(inlineJwks.jwks?.keys.map((key) => key.kid), ['cimd-ec-1'])
    const uriJwks = await fetchCimdClient(`${metadata.base}/pkjwt-uri.json`)
    assert.equal(uriJwks.token_endpoint_auth_method, 'private_key_jwt')
    assert.deepEqual(uriJwks.jwks?.keys.map((key) => key.kid), ['cimd-ec-1'])
    assert.equal(uriJwks.jwks?.keys.some((key) => 'd' in key), false)
    const chatgptDoc = await fetchCimdClient(`${metadata.base}/plural-chatgpt.json`)
    assert.equal(chatgptDoc.token_endpoint_auth_method, 'private_key_jwt', 'ChatGPT-shaped document must honor the singular preference')
    assert.deepEqual(chatgptDoc.jwks?.keys.map((key) => key.kid), ['cimd-ec-1'])
    const pluralPkjwtUri = await fetchCimdClient(`${metadata.base}/plural-pkjwt-uri.json`)
    assert.equal(pluralPkjwtUri.token_endpoint_auth_method, 'private_key_jwt', 'plural-only private_key_jwt with jwks_uri must be accepted')
    assert.deepEqual(pluralPkjwtUri.jwks?.keys.map((key) => key.kid), ['cimd-ec-1'])
    const pluralPkjwtInline = await fetchCimdClient(`${metadata.base}/plural-pkjwt-inline.json`)
    assert.equal(pluralPkjwtInline.token_endpoint_auth_method, 'private_key_jwt', 'plural-only private_key_jwt with inline jwks must be accepted')
    assert.deepEqual(pluralPkjwtInline.jwks?.keys.map((key) => key.kid), ['cimd-ec-1'])
    const pluralNone = await fetchCimdClient(`${metadata.base}/plural-none.json`)
    assert.equal(pluralNone.token_endpoint_auth_method, 'none', 'plural-only none must be accepted')
    assert.equal(pluralNone.jwks, undefined)
    const pluralNoneAndPkjwt = await fetchCimdClient(`${metadata.base}/plural-none-and-pkjwt-no-keys.json`)
    assert.equal(pluralNoneAndPkjwt.token_endpoint_auth_method, 'none', 'none is chosen first when both methods are offered')
    const singularNoneInArray = await fetchCimdClient(`${metadata.base}/singular-none-in-array.json`)
    assert.equal(singularNoneInArray.token_endpoint_auth_method, 'none', 'a singular preference in the array must win')
    assert.equal(singularNoneInArray.jwks, undefined)
    await assert.rejects(
      fetchCimdClient(`${metadata.base}/plural-pkjwt-no-jwks.json`),
      (error: any) => error?.code === 'invalid_client' && /requires jwks or jwks_uri/.test(String(error?.message ?? '')),
      'plural-only private_key_jwt without keys must be rejected',
    )
    for (const bad of Object.keys(badPluralRoutes)) {
      await assert.rejects(
        fetchCimdClient(`${metadata.base}${bad}`),
        (error: any) => error?.code === 'invalid_client',
        `CIMD must reject plural auth method case ${bad}`,
      )
    }
    const softwareValid = await fetchCimdClient(`${metadata.base}/software-valid.json`)
    assert.equal(softwareValid.client_id, `${metadata.base}/software-valid.json`)
    assert.equal(softwareValid.token_endpoint_auth_method, 'none')
    assert.equal('software_statement' in softwareValid, false, 'validated software_statement must not leak into the client shape')
    const softwareArrayValid = await fetchCimdClient(`${metadata.base}/software-array-valid.json`)
    assert.equal(softwareArrayValid.token_endpoint_auth_method, 'none')
    const pkjwtSoftwareValid = await fetchCimdClient(`${metadata.base}/pkjwt-software-valid.json`)
    assert.equal(pkjwtSoftwareValid.token_endpoint_auth_method, 'private_key_jwt')
    assert.deepEqual(pkjwtSoftwareValid.jwks?.keys.map((key) => key.kid), ['cimd-ec-1'])
    for (const badPkjwt of ['/pkjwt-no-jwks.json', '/pkjwt-bad-jwks.json', '/pkjwt-secret-jwk.json', '/pkjwt-both-jwks.json', '/pkjwt-ssrf.json', '/pkjwt-redirect.json', '/pkjwt-large.json', '/pkjwt-html.json']) {
      await assert.rejects(
        fetchCimdClient(`${metadata.base}${badPkjwt}`),
        (error: any) => error?.code === 'invalid_client',
        `CIMD private_key_jwt must reject ${badPkjwt}`,
      )
    }

    await assert.rejects(
      fetchCimdClient(`${metadata.base}/pkjwt-both-jwks.json`),
      (error: any) => error?.code === 'invalid_client' && /both jwks and jwks_uri/.test(String(error?.message ?? '')),
      'CIMD must reject jwks and jwks_uri together with a readable error',
    )
    for (const bad of ['/mismatch.json', '/missing.json', '/unsafe-redirect.json', '/bad-grant.json', '/bad-response.json', '/bad-auth.json', '/secret.json', '/secret-expires.json', '/both-jwks-public.json', '/large.json', '/html.json', '/redirect.json']) {
      await assert.rejects(fetchCimdClient(`${metadata.base}${bad}`), (error: any) => error?.code === 'invalid_client', `CIMD must reject ${bad}`)
    }
    for (const bad of Object.keys(badSoftwareRoutes)) {
      await assert.rejects(
        fetchCimdClient(`${metadata.base}${bad}`),
        (error: any) => error?.code === 'invalid_client' && /software_statement/.test(String(error?.message ?? '')),
        `CIMD must reject ${bad}`,
      )
    }
    await assert.rejects(
      fetchCimdClient(`${metadata.base}/slow.json`, { timeoutMs: 80 }),
      (error: any) => error?.code === 'invalid_client',
      'CIMD must time out',
    )
    await assert.rejects(
      fetchCimdClient(`${metadata.base}/missing.json`, { allowHttp: true, allowPrivate: false }),
      (error: any) => error?.code === 'invalid_client',
    )

    // Cache with TTL, LRU entry cap, disabled switch and DCR compatibility.
    let clock = 1_700_000_000_000
    const service = new OAuthService({
      home,
      maxClients: 5,
      now: () => clock,
      verifyOperatorCredential: async () => ({ label: 'operator', role: 'admin' }),
      issueToken: async () => ({ token: 'aenv_cimd_test', record: { expiresAt: null } }),
    })
    process.env.AGENT_ENV_OAUTH_CIMD_CACHE_TTL_MS = '1000'
    process.env.AGENT_ENV_OAUTH_CIMD_CACHE_MAX_ENTRIES = '10'
    const authorizeService = (clientIdValue: string, state: string, redirectUri = redirect) => {
      const pkce = makePkce()
      return service.beginAuthorization({
        query: {
          response_type: 'code',
          client_id: clientIdValue,
          redirect_uri: redirectUri,
          scope: 'mcp:call',
          state,
          code_challenge: pkce.challenge,
          code_challenge_method: 'S256',
        },
        baseUrl: 'https://mcp.example',
        clientKey: '127.0.0.1',
        session: null,
      })
    }
    const validHits = metadata.hits.get('/valid.json') ?? 0
    assert.equal((await authorizeService(validUrl, 'cache-1')).status, 200)
    assert.equal(metadata.hits.get('/valid.json'), validHits + 1, 'first CIMD request fetches the document')
    assert.equal((await authorizeService(validUrl, 'cache-2')).status, 200)
    assert.equal(metadata.hits.get('/valid.json'), validHits + 1, 'a cache hit must not fetch again')
    clock += 1001
    assert.equal((await authorizeService(validUrl, 'cache-3')).status, 200)
    assert.equal(metadata.hits.get('/valid.json'), validHits + 2, 'an expired cache entry must be refreshed')

    // R166: HTTP cache headers shorten the operator TTL and no-store/no-cache are never cached.
    const hitsOf = (path: string) => metadata.hits.get(path) ?? 0
    process.env.AGENT_ENV_OAUTH_CIMD_CACHE_TTL_MS = '300000'
    for (const path of ['/no-store.json', '/no-cache.json', '/bad-cache.json', '/expires-past.json']) {
      const before = hitsOf(path)
      const tag = path.replace(/[^a-z0-9]/gi, '')
      assert.equal((await authorizeService(`${metadata.base}${path}`, `hdr-${tag}-1`)).status, 200)
      assert.equal((await authorizeService(`${metadata.base}${path}`, `hdr-${tag}-2`)).status, 200)
      assert.equal(hitsOf(path), before + 2, `${path} must not be cached`)
    }
    const expiresBefore = hitsOf('/expires-soon.json')
    assert.equal((await authorizeService(`${metadata.base}/expires-soon.json`, 'exp-soon-1')).status, 200)
    assert.equal((await authorizeService(`${metadata.base}/expires-soon.json`, 'exp-soon-2')).status, 200)
    assert.equal(hitsOf('/expires-soon.json'), expiresBefore + 1, 'Expires in the future is cached within the policy TTL')
    clock += 29_100
    assert.equal((await authorizeService(`${metadata.base}/expires-soon.json`, 'exp-soon-3')).status, 200)
    assert.equal(hitsOf('/expires-soon.json'), expiresBefore + 2, 'an Expires header shorter than the policy expires the entry')
    const maxAgeBefore = hitsOf('/max-age-60.json')
    assert.equal((await authorizeService(`${metadata.base}/max-age-60.json`, 'ma-1')).status, 200)
    assert.equal((await authorizeService(`${metadata.base}/max-age-60.json`, 'ma-2')).status, 200)
    assert.equal(hitsOf('/max-age-60.json'), maxAgeBefore + 1, 'max-age=60 is cached on a second request')
    clock += 59_000
    assert.equal((await authorizeService(`${metadata.base}/max-age-60.json`, 'ma-3')).status, 200)
    assert.equal(hitsOf('/max-age-60.json'), maxAgeBefore + 1, 'max-age=60 is still cached before 60 s')
    clock += 1_001
    assert.equal((await authorizeService(`${metadata.base}/max-age-60.json`, 'ma-4')).status, 200)
    assert.equal(hitsOf('/max-age-60.json'), maxAgeBefore + 2, 'max-age=60 expires after 60 s')
    // The operator policy TTL stays the hard maximum even with a longer max-age or unknown directives.
    process.env.AGENT_ENV_OAUTH_CIMD_CACHE_TTL_MS = '1000'
    for (const path of ['/max-age-long.json', '/unknown-cache.json']) {
      const before = hitsOf(path)
      const tag = path.replace(/[^a-z0-9]/gi, '')
      assert.equal((await authorizeService(`${metadata.base}${path}`, `pol-${tag}-1`)).status, 200)
      assert.equal((await authorizeService(`${metadata.base}${path}`, `pol-${tag}-2`)).status, 200)
      assert.equal(hitsOf(path), before + 1, `${path} should use the cached entry within the policy TTL`)
      clock += 1_001
      assert.equal((await authorizeService(`${metadata.base}${path}`, `pol-${tag}-3`)).status, 200)
      assert.equal(hitsOf(path), before + 2, `${path} must expire at the policy TTL`)
    }
    process.env.AGENT_ENV_OAUTH_CIMD_CACHE_TTL_MS = '300000'

    // R166: a CIMD client with private_key_jwt authenticates authorization_code via client_assertion.
    const pkjwtUrl = `${metadata.base}/pkjwt-uri.json`
    const pkceJwt = makePkce()
    const jwtBegin = await service.beginAuthorization({
      query: {
        response_type: 'code',
        client_id: pkjwtUrl,
        redirect_uri: redirect,
        scope: 'mcp:call',
        state: 'cimd-pkjwt-1',
        code_challenge: pkceJwt.challenge,
        code_challenge_method: 'S256',
      },
      baseUrl: 'https://mcp.example',
      clientKey: '127.0.0.1',
      session: null,
    })
    assert.equal(jwtBegin.status, 200, `private_key_jwt CIMD authorize failed: ${JSON.stringify(jwtBegin.json)}`)
    const jwtApproved = await service.login({
      body: { request_id: extractRequestId(jwtBegin.html ?? ''), passcode: 'op-pass', decision: 'approve' },
      clientKey: '127.0.0.1',
      baseUrl: 'https://mcp.example',
    })
    assert.equal(jwtApproved.status, 302, 'private_key_jwt CIMD approval must redirect with a code')
    const jwtCode = new URL(String(jwtApproved.location)).searchParams.get('code')
    assert.ok(jwtCode, 'private_key_jwt CIMD approval must issue a code')
    const assertionType = 'urn:ietf:params:oauth:client-assertion-type:jwt-bearer'
    const nowSec = Math.floor(clock / 1000)
    const assertion = signJwt('ES256', cimdEc.privateKey, { kid: 'cimd-ec-1' }, {
      iss: pkjwtUrl,
      sub: pkjwtUrl,
      aud: 'https://mcp.example',
      jti: `cimd-jti-${randomBytes(6).toString('hex')}`,
      iat: nowSec,
      exp: nowSec + 300,
    })
    const jwtExchange = await service.exchangeToken({
      body: {
        grant_type: 'authorization_code',
        code: jwtCode!,
        redirect_uri: redirect,
        client_id: pkjwtUrl,
        code_verifier: pkceJwt.verifier,
        client_assertion_type: assertionType,
        client_assertion: assertion,
      },
      clientKey: '127.0.0.1',
      baseUrl: 'https://mcp.example',
    })
    assert.equal(jwtExchange.status, 200, `private_key_jwt CIMD token exchange failed: ${JSON.stringify(jwtExchange.json)}`)
    assert.equal((jwtExchange.json as { token_type?: string }).token_type, 'Bearer')
    const missingAssertion = await service.exchangeToken({
      body: {
        grant_type: 'authorization_code',
        code: 'code_missing_assertion',
        redirect_uri: redirect,
        client_id: pkjwtUrl,
        code_verifier: pkceJwt.verifier,
      },
      clientKey: '127.0.0.1',
      baseUrl: 'https://mcp.example',
    })
    assert.equal(missingAssertion.status, 401)
    assert.equal((missingAssertion.json as { error?: string }).error, 'invalid_client')
    const otherEc = generateKeyPairSync('ec', { namedCurve: 'P-256' })
    const wrongKey = signJwt('ES256', otherEc.privateKey, { kid: 'cimd-ec-1' }, {
      iss: pkjwtUrl,
      sub: pkjwtUrl,
      aud: 'https://mcp.example',
      jti: `cimd-jti-${randomBytes(6).toString('hex')}`,
      iat: nowSec,
      exp: nowSec + 300,
    })
    const wrongKeyRes = await service.exchangeToken({
      body: {
        grant_type: 'authorization_code',
        code: 'code_wrong_key',
        redirect_uri: redirect,
        client_id: pkjwtUrl,
        code_verifier: pkceJwt.verifier,
        client_assertion_type: assertionType,
        client_assertion: wrongKey,
      },
      clientKey: '127.0.0.1',
      baseUrl: 'https://mcp.example',
    })
    assert.equal(wrongKeyRes.status, 401)
    assert.equal((wrongKeyRes.json as { error?: string }).error, 'invalid_client')

    process.env.AGENT_ENV_OAUTH_CIMD_CACHE_MAX_ENTRIES = '1'
    clock += 1_000
    assert.equal((await authorizeService(`${metadata.base}/a.json`, 'cap-1')).status, 200)
    assert.equal((await authorizeService(`${metadata.base}/b.json`, 'cap-2')).status, 200)
    assert.equal((await authorizeService(`${metadata.base}/a.json`, 'cap-3')).status, 200)
    assert.equal(metadata.hits.get('/a.json'), 2, 'the entry cap must evict the oldest CIMD client')

    process.env.AGENT_ENV_OAUTH_CIMD_ENABLED = '0'
    const disabled = await authorizeService(validUrl, 'disabled-1')
    assert.equal(disabled.status, 400)
    assert.equal((disabled.json as { error?: string }).error, 'invalid_client')
    assert.equal(service.authorizationServerMetadata('https://mcp.example').client_id_metadata_document_supported, false)
    const registered = await service.registerClient({ client_name: 'DCR Still Works', redirect_uris: [redirect] }, '10.0.0.99')
    assert.equal(registered.status, 201)
    const dcrId = String((registered.json as { client_id?: string }).client_id)
    const dcrBegin = await authorizeService(dcrId, 'dcr-1')
    assert.equal(dcrBegin.status, 200, 'DCR must still authorize while CIMD is disabled')
    assert.match(dcrBegin.html ?? '', /DCR Still Works/)
    delete process.env.AGENT_ENV_OAUTH_CIMD_ENABLED
    assert.equal(service.authorizationServerMetadata('https://mcp.example').client_id_metadata_document_supported, true)
    const rejected = await authorizeService(`${metadata.base}/mismatch.json`, 'error-shape')
    assert.equal(rejected.status, 400)
    const rejectedBody = rejected.json as { error?: string; error_description?: string }
    assert.equal(rejectedBody.error, 'invalid_client')
    assert.ok(!String(rejectedBody.error_description).includes('127.0.0.1'))
    assert.ok(!String(rejectedBody.error_description).includes('mismatch'))
  } finally {
    for (const key of envKeys) {
      const value = saved.get(key)
      if (value === undefined) delete process.env[key]
      else process.env[key] = value
    }
    await metadata.close()
    await rm(home, { recursive: true, force: true })
  }
}

function b64urlJson(value: unknown): string {
  return Buffer.from(JSON.stringify(value), 'utf8').toString('base64url')
}

function signJwt(
  alg: 'RS256' | 'ES256' | 'HS256' | 'none',
  key: KeyObject | string,
  header: Record<string, unknown>,
  payload: Record<string, unknown>,
): string {
  const signingInput = `${b64urlJson({ ...header, alg, typ: 'JWT' })}.${b64urlJson(payload)}`
  const data = Buffer.from(signingInput, 'utf8')
  let signature: Buffer
  if (alg === 'RS256') signature = cryptoSign('RSA-SHA256', data, key as KeyObject)
  else if (alg === 'ES256') signature = cryptoSign('sha256', data, { key: key as KeyObject, dsaEncoding: 'ieee-p1363' })
  else if (alg === 'HS256') signature = createHmac('sha256', key as string).update(data).digest()
  else signature = Buffer.alloc(0)
  return `${signingInput}.${signature.toString('base64url')}`
}

async function runIdjagSuite(): Promise<void> {
  const home = join('/tmp', `oauth-idjag-${Date.now()}-${Math.random().toString(16).slice(2)}`)
  const workspace = join(home, 'workspace')
  await mkdir(workspace, { recursive: true })
  const metadata = await startMetadataServer()
  const envKeys = [
    'AGENT_ENV_OAUTH_CIMD_ENABLED',
    'AGENT_ENV_OAUTH_CIMD_ALLOW_HTTP',
    'AGENT_ENV_OAUTH_CIMD_ALLOW_PRIVATE',
    'AGENT_ENV_OAUTH_IDJAG_ENABLED',
    'AGENT_ENV_OAUTH_IDJAG_ISSUERS',
    'AGENT_ENV_OAUTH_IDJAG_AUDIENCE',
    'AGENT_ENV_OAUTH_IDJAG_JWKS_URL',
    'AGENT_ENV_OAUTH_IDJAG_CLOCK_SKEW_SECONDS',
    'AGENT_ENV_OAUTH_IDJAG_TOKEN_TTL_SECONDS',
    'AGENT_ENV_OAUTH_IDJAG_CACHE_TTL_MS',
    'AGENT_ENV_OAUTH_IDJAG_CACHE_MAX_ENTRIES',
    'AGENT_ENV_OAUTH_IDJAG_TIMEOUT_MS',
    'AGENT_ENV_OAUTH_IDJAG_MAX_BYTES',
    'AGENT_ENV_OAUTH_IDJAG_ALLOW_HTTP',
    'AGENT_ENV_OAUTH_IDJAG_ALLOW_PRIVATE',
  ]
  const saved = new Map(envKeys.map((key) => [key, process.env[key]]))
  const { createMcpAioApp } = await import('../server.js')
  const { app, stopBackground } = await createMcpAioApp(testConfig(home, workspace), { disableScheduler: true })
  const server = app.listen(0, '127.0.0.1')
  await new Promise<void>((resolve) => server.once('listening', () => resolve()))
  const address = server.address()
  if (!address || typeof address !== 'object') throw new Error('the app did not bind a port')
  const base = `http://127.0.0.1:${address.port}`
  const signedTokens: string[] = []
  try {
    for (const key of envKeys) delete process.env[key]
    const issuer = 'https://idp.example'
    const passcode = 'idjag-suite-passcode'
    const adminSession = await claimOn(base, passcode)
    const client = await registerOn(base, 'ID-JAG Test Client', ['https://idjag.example/cb'])
    const clientId = client.client_id
    const rsa = generateKeyPairSync('rsa', { modulusLength: 2048 })
    const ec = generateKeyPairSync('ec', { namedCurve: 'P-256' })
    const otherRsa = generateKeyPairSync('rsa', { modulusLength: 2048 })
    const rsaJwk = { ...(rsa.publicKey.export({ format: 'jwk' }) as Record<string, unknown>), kid: 'rsa-1', use: 'sig', alg: 'RS256' }
    const ecJwk = { ...(ec.publicKey.export({ format: 'jwk' }) as Record<string, unknown>), kid: 'ec-1', use: 'sig', alg: 'ES256' }
    metadata.routes.set('/jwks.json', (_req, res) => {
      res.statusCode = 200
      res.setHeader('Content-Type', 'application/json')
      res.end(JSON.stringify({ keys: [rsaJwk, ecJwk] }))
    })
    metadata.routes.set('/jwks-cache.json', (_req, res) => {
      res.statusCode = 200
      res.setHeader('Content-Type', 'application/json')
      res.end(JSON.stringify({ keys: [rsaJwk, ecJwk] }))
    })
    metadata.routes.set('/jwks-expire.json', (_req, res) => {
      res.statusCode = 200
      res.setHeader('Content-Type', 'application/json')
      res.end(JSON.stringify({ keys: [rsaJwk, ecJwk] }))
    })
    metadata.routes.set('/redirect-jwks', (_req, res) => {
      res.statusCode = 302
      res.setHeader('Location', `${metadata.base}/jwks.json`)
      res.end()
    })
    metadata.routes.set('/cimd.json', (_req, res) => {
      res.statusCode = 200
      res.setHeader('Content-Type', 'application/json')
      res.end(
        JSON.stringify({
          client_id: `${metadata.base}/cimd.json`,
          client_name: 'CIMD Beside ID-JAG',
          redirect_uris: ['https://cimd.example/cb'],
          grant_types: ['authorization_code'],
          response_types: ['code'],
          token_endpoint_auth_method: 'none',
        }),
      )
    })
    const nowSec = () => Math.floor(Date.now() / 1000)
    const makeToken = (
      alg: 'RS256' | 'ES256' | 'HS256' | 'none',
      key: KeyObject | string,
      overrides: Record<string, unknown> = {},
      headerOverrides: Record<string, unknown> = {},
    ): { token: string; payload: Record<string, unknown> } => {
      const payload: Record<string, unknown> = {
        iss: issuer,
        sub: 'user-123',
        aud: base,
        jti: `jti-${randomBytes(6).toString('hex')}`,
        iat: nowSec(),
        exp: nowSec() + 300,
        scope: 'mcp:call',
        ...overrides,
      }
      const kid = alg === 'ES256' ? 'ec-1' : 'rsa-1'
      const token = signJwt(alg, key, { kid, ...headerOverrides }, payload)
      signedTokens.push(token)
      return { token, payload }
    }
    const exchangeIdjag = async (
      token: string,
      overrides: Record<string, string> = {},
      mode: 'exchange' | 'jwt-bearer' = 'exchange',
    ) => {
      const body: Record<string, string> =
        mode === 'exchange'
          ? {
              grant_type: 'urn:ietf:params:oauth:grant-type:token-exchange',
              subject_token: token,
              subject_token_type: 'urn:ietf:params:oauth:token-type:id-jag',
              client_id: clientId,
              ...overrides,
            }
          : {
              grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
              assertion: token,
              client_id: clientId,
              ...overrides,
            }
      return exchange(base, body)
    }
    const expectError = async (res: Response, expected: string, label: string) => {
      assert.equal(res.status, 400, `${label} must be 400`)
      const body = (await res.json()) as { error?: string; error_description?: string }
      assert.equal(body.error, expected, `${label} error code`)
      assert.ok(!String(body.error_description).includes('127.0.0.1'), `${label} must not leak addresses`)
      assert.ok(!String(body.error_description).includes('idp.example'), `${label} must not leak issuer`)
    }

    // Disabled by default: the old metadata and unsupported_grant_type behaviour stay.
    const disabledMeta = (await (await fetch(`${base}/.well-known/oauth-authorization-server`)).json()) as Record<string, any>
    assert.deepEqual(disabledMeta.grant_types_supported, ['authorization_code'])
    assert.equal(disabledMeta.authorization_grant_profiles_supported, undefined)
    const disabledToken = makeToken('RS256', rsa.privateKey)
    await expectError(await exchangeIdjag(disabledToken.token), 'unsupported_grant_type', 'ID-JAG disabled')

    process.env.AGENT_ENV_OAUTH_IDJAG_ENABLED = '1'
    process.env.AGENT_ENV_OAUTH_IDJAG_ISSUERS = issuer
    process.env.AGENT_ENV_OAUTH_IDJAG_JWKS_URL = `${metadata.base}/jwks.json`
    const enabledMeta = (await (await fetch(`${base}/.well-known/oauth-authorization-server`)).json()) as Record<string, any>
    assert.equal(enabledMeta.client_id_metadata_document_supported, true, 'CIMD metadata stays enabled beside ID-JAG')
    assert.ok(enabledMeta.grant_types_supported.includes('urn:ietf:params:oauth:grant-type:token-exchange'))
    assert.ok(enabledMeta.grant_types_supported.includes('urn:ietf:params:oauth:grant-type:jwt-bearer'))
    assert.deepEqual(enabledMeta.authorization_grant_profiles_supported, ['urn:ietf:params:oauth:grant-profile:id-jag'])

    // SSRF defaults: HTTPS-only and no private/loopback fetch until the test switches are on.
    const hitsJwks = () => metadata.hits.get('/jwks.json') ?? 0
    const hitsBeforeFetchTests = hitsJwks()
    await expectError(await exchangeIdjag(makeToken('RS256', rsa.privateKey).token), 'invalid_grant', 'HTTP JWKS refused')
    process.env.AGENT_ENV_OAUTH_IDJAG_ALLOW_HTTP = '1'
    await expectError(await exchangeIdjag(makeToken('RS256', rsa.privateKey).token), 'invalid_grant', 'loopback JWKS refused')
    assert.equal(hitsJwks(), hitsBeforeFetchTests, 'blocked JWKS requests must not reach the server')
    process.env.AGENT_ENV_OAUTH_IDJAG_ALLOW_PRIVATE = '1'
    for (const blockedUrl of [
      'http://169.254.169.254/latest/meta-data/',
      'http://metadata.google.internal/latest/meta-data/',
      'http://169.254.169.253/jwks.json',
    ]) {
      process.env.AGENT_ENV_OAUTH_IDJAG_JWKS_URL = blockedUrl
      await expectError(await exchangeIdjag(makeToken('RS256', rsa.privateKey).token), 'invalid_grant', `SSRF blocked: ${blockedUrl}`)
    }
    process.env.AGENT_ENV_OAUTH_IDJAG_JWKS_URL = `${metadata.base}/redirect-jwks`
    const hitsBeforeRedirect = hitsJwks()
    await expectError(await exchangeIdjag(makeToken('RS256', rsa.privateKey).token), 'invalid_grant', 'JWKS redirect refused')
    assert.equal(hitsJwks(), hitsBeforeRedirect, 'a JWKS redirect must not be followed')
    assert.equal(metadata.hits.get('/redirect-jwks'), 1, 'the redirect endpoint was requested once')
    process.env.AGENT_ENV_OAUTH_IDJAG_JWKS_URL = `${metadata.base}/jwks.json`

    // Valid RS256 ID-JAG: full exchange, narrow scope, token list, tool call, revoke.
    const happy = makeToken('RS256', rsa.privateKey, { scope: 'mcp:call mcp:write console:memory:read' })
    const happyRes = await exchangeIdjag(happy.token, { scope: 'mcp:call' })
    assert.equal(happyRes.status, 200, `valid ID-JAG failed: ${await happyRes.clone().text()}`)
    assert.equal(happyRes.headers.get('cache-control'), 'no-store')
    const happyBody = (await happyRes.json()) as Record<string, any>
    assert.match(String(happyBody.access_token), /^aenv_/)
    assert.equal(happyBody.token_type, 'Bearer')
    assert.equal(happyBody.issued_token_type, 'urn:ietf:params:oauth:token-type:access_token')
    assert.equal(happyBody.scope, 'mcp:call')
    assert.ok(Number(happyBody.expires_in) > 0 && Number(happyBody.expires_in) <= 300)
    const listCall = await rpcToolsList(base, String(happyBody.access_token))
    assert.equal(listCall.status, 200, `tools/list with ID-JAG token failed: ${listCall.text}`)
    const writeDenied = await rpcMemorySet(base, String(happyBody.access_token), 'idjag/read-only')
    assert.equal(writeDenied.status, 403, 'requested scope must narrow the mapped scope')
    const accessRes = await fetch(`${base}/api/access`, { headers: { Authorization: `Bearer ${adminSession}` } })
    assert.equal(accessRes.status, 200)
    const access = (await accessRes.json()) as { tokens: Array<{ id: string; label: string; scopes: string[]; expiresAt: string | null }> }
    const issuedRecord = access.tokens.find((record) => record.label === 'idjag:ID-JAG Test Client')
    assert.ok(issuedRecord, 'the ID-JAG token must appear in the console token list')
    assert.deepEqual(issuedRecord!.scopes, ['mcp:call'])
    assert.ok(issuedRecord!.expiresAt, 'the ID-JAG token must carry the policy/exp TTL')
    assert.ok(Date.parse(issuedRecord!.expiresAt!) <= (happy.payload.exp as number) * 1000, 'token TTL must not exceed exp')

    // Replay is refused (same jti) and the token still revokes through the console API.
    await expectError(await exchangeIdjag(happy.token, { scope: 'mcp:call' }), 'invalid_grant', 'replayed jti')
    const revokeRes = await fetch(`${base}/api/tokens/${issuedRecord!.id}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${adminSession}` },
    })
    assert.equal(revokeRes.status, 200)
    assert.equal((await rpcToolsList(base, String(happyBody.access_token))).status, 401, 'revoked ID-JAG token must stop working')

    // ES256 works; console:* and console:<scope> map to existing console scopes; scope never widens.
    const es256 = makeToken('ES256', ec.privateKey, { scope: 'mcp:call mcp:write' })
    const esRes = await exchangeIdjag(es256.token, { scope: 'mcp:call mcp:write' })
    assert.equal(esRes.status, 200, `ES256 ID-JAG failed: ${await esRes.clone().text()}`)
    assert.equal(((await esRes.json()) as { scope?: string }).scope, 'mcp:call mcp:write')
    const esJwtBearer = makeToken('ES256', ec.privateKey, { scope: 'mcp:call' })
    const jwtBearerRes = await exchangeIdjag(esJwtBearer.token, {}, 'jwt-bearer')
    assert.equal(jwtBearerRes.status, 200, 'the profile jwt-bearer form must work as advertised')
    const consoleWildcard = makeToken('RS256', rsa.privateKey, { scope: 'console:*' })
    const consoleRes = await exchangeIdjag(consoleWildcard.token, { scope: 'memory:read' })
    assert.equal(consoleRes.status, 200)
    assert.equal(((await consoleRes.json()) as { scope?: string }).scope, 'memory:read')
    const consolePrefixed = makeToken('RS256', rsa.privateKey, { scope: 'console:traces:read mcp:call' })
    const prefixedRes = await exchangeIdjag(consolePrefixed.token, { scope: 'traces:read' })
    assert.equal(prefixedRes.status, 200)
    assert.equal(((await prefixedRes.json()) as { scope?: string }).scope, 'traces:read')
    await expectError(await exchangeIdjag(makeToken('RS256', rsa.privateKey, { scope: 'mcp:call' }).token, { scope: 'mcp:write' }), 'invalid_grant', 'scope wider than grant')
    await expectError(await exchangeIdjag(makeToken('RS256', rsa.privateKey, { scope: 'mcp:call' }).token, { scope: 'mcp:call admin' }), 'invalid_request', 'admin scope not allowed')

    // Claim checks: unknown iss, bad aud, expired, nbf/iat in future, unknown claim scope.
    await expectError(await exchangeIdjag(makeToken('RS256', rsa.privateKey, { iss: 'https://evil.example' }).token), 'invalid_grant', 'unknown issuer')
    await expectError(await exchangeIdjag(makeToken('RS256', rsa.privateKey, { aud: 'https://other.example' }).token), 'invalid_grant', 'bad audience')
    await expectError(
      await exchangeIdjag(makeToken('RS256', rsa.privateKey, { aud: base, resource: 'https://other.example/mcp' }).token),
      'invalid_grant',
      'resource claim for another resource',
    )
    await expectError(
      await exchangeIdjag(makeToken('RS256', rsa.privateKey).token, { resource: 'https://other.example/mcp' }),
      'invalid_request',
      'request resource for another resource',
    )
    const foreignAssertion = makeToken('RS256', rsa.privateKey, {
      aud: 'https://other.example',
      resource: 'https://other.example/mcp',
    })
    assert.equal(
      (await rpcToolsList(base, foreignAssertion.token)).status,
      401,
      'an ID-JAG assertion for another audience is never accepted as a bearer access token',
    )
    assert.equal(
      (await rpcToolsList(base, makeToken('RS256', rsa.privateKey).token)).status,
      401,
      'an unexchanged ID-JAG assertion is not an access token',
    )
    await expectError(await exchangeIdjag(makeToken('RS256', rsa.privateKey, { exp: nowSec() - 120 }).token), 'invalid_grant', 'expired')
    await expectError(await exchangeIdjag(makeToken('RS256', rsa.privateKey, { nbf: nowSec() + 300 }).token), 'invalid_grant', 'nbf in future')
    await expectError(await exchangeIdjag(makeToken('RS256', rsa.privateKey, { iat: nowSec() + 300 }).token), 'invalid_grant', 'iat in future')
    await expectError(await exchangeIdjag(makeToken('RS256', rsa.privateKey, { scope: 'mcp:call bogus:scope' }).token), 'invalid_grant', 'unknown scope claim')
    await expectError(await exchangeIdjag(makeToken('RS256', rsa.privateKey, { jti: '' }).token), 'invalid_grant', 'missing jti')
    await expectError(await exchangeIdjag(makeToken('RS256', rsa.privateKey, { sub: '' }).token), 'invalid_grant', 'missing sub')

    // Signature and algorithm checks: wrong key, none, HS256.
    await expectError(await exchangeIdjag(makeToken('RS256', otherRsa.privateKey).token), 'invalid_grant', 'bad signature')
    await expectError(await exchangeIdjag(makeToken('none', '', {}, { kid: 'rsa-1' }).token), 'invalid_grant', 'alg none')
    await expectError(await exchangeIdjag(makeToken('HS256', 'shared-secret', {}, { kid: 'rsa-1' }).token), 'invalid_grant', 'alg HS256')

    // Request and client errors stay generic.
    const validForRequest = makeToken('RS256', rsa.privateKey)
    await expectError(
      await exchange(base, {
        grant_type: 'urn:ietf:params:oauth:grant-type:token-exchange',
        subject_token: validForRequest.token,
        subject_token_type: 'urn:ietf:params:oauth:token-type:id_token',
        client_id: clientId,
      }),
      'invalid_request',
      'wrong subject_token_type',
    )
    await expectError(await exchangeIdjag(validForRequest.token, { client_id: 'mcp_unknown' }), 'invalid_client', 'unknown client')
    await expectError(await exchange(base, { grant_type: 'urn:ietf:params:oauth:grant-type:token-exchange', subject_token: validForRequest.token, subject_token_type: 'urn:ietf:params:oauth:token-type:id-jag' }), 'invalid_client', 'missing client')

    // Policy TTL: server cap and exp; both bounded by the JWT exp.
    process.env.AGENT_ENV_OAUTH_IDJAG_TOKEN_TTL_SECONDS = '5'
    const shortTtl = makeToken('RS256', rsa.privateKey, { exp: nowSec() + 300 })
    const shortTtlRes = await exchangeIdjag(shortTtl.token)
    assert.equal(shortTtlRes.status, 200)
    const shortTtlBody = (await shortTtlRes.json()) as { expires_in?: number }
    assert.ok(Number(shortTtlBody.expires_in) > 0 && Number(shortTtlBody.expires_in) <= 5, 'server TTL policy must cap the token')
    process.env.AGENT_ENV_OAUTH_IDJAG_TOKEN_TTL_SECONDS = '3600'
    const nearExp = makeToken('RS256', rsa.privateKey, { exp: nowSec() + 4 })
    const nearExpRes = await exchangeIdjag(nearExp.token)
    assert.equal(nearExpRes.status, 200)
    assert.ok(Number(((await nearExpRes.json()) as { expires_in?: number }).expires_in) <= 4, 'token TTL must not exceed exp')
    delete process.env.AGENT_ENV_OAUTH_IDJAG_TOKEN_TTL_SECONDS

    // JWKS cache: hit within TTL, refresh after TTL (fresh URL so the cache starts empty).
    process.env.AGENT_ENV_OAUTH_IDJAG_JWKS_URL = `${metadata.base}/jwks-cache.json`
    process.env.AGENT_ENV_OAUTH_IDJAG_CACHE_TTL_MS = '60000'
    const cacheHits = () => metadata.hits.get('/jwks-cache.json') ?? 0
    assert.equal((await exchangeIdjag(makeToken('RS256', rsa.privateKey).token)).status, 200)
    assert.equal(cacheHits(), 1, 'first valid exchange fetches JWKS')
    assert.equal((await exchangeIdjag(makeToken('RS256', rsa.privateKey).token)).status, 200)
    assert.equal(cacheHits(), 1, 'a cache hit must not fetch JWKS again')
    process.env.AGENT_ENV_OAUTH_IDJAG_CACHE_TTL_MS = '1'
    process.env.AGENT_ENV_OAUTH_IDJAG_JWKS_URL = `${metadata.base}/jwks-expire.json`
    const expireHits = () => metadata.hits.get('/jwks-expire.json') ?? 0
    assert.equal((await exchangeIdjag(makeToken('RS256', rsa.privateKey).token)).status, 200)
    assert.equal(expireHits(), 1, 'a new JWKS URL starts with a fetch')
    await new Promise((resolve) => setTimeout(resolve, 15))
    assert.equal((await exchangeIdjag(makeToken('RS256', rsa.privateKey).token)).status, 200)
    assert.equal(expireHits(), 2, 'expired JWKS cache must be refreshed')
    delete process.env.AGENT_ENV_OAUTH_IDJAG_CACHE_TTL_MS
    process.env.AGENT_ENV_OAUTH_IDJAG_JWKS_URL = `${metadata.base}/jwks.json`

    // Disabled IdP switch: token exchange becomes unknown again, metadata stops advertising it.
    process.env.AGENT_ENV_OAUTH_IDJAG_ENABLED = '0'
    await expectError(await exchangeIdjag(makeToken('RS256', rsa.privateKey).token), 'unsupported_grant_type', 'ID-JAG switched off')
    const offMeta = (await (await fetch(`${base}/.well-known/oauth-authorization-server`)).json()) as Record<string, any>
    assert.deepEqual(offMeta.grant_types_supported, ['authorization_code'])
    assert.equal(offMeta.authorization_grant_profiles_supported, undefined)
    process.env.AGENT_ENV_OAUTH_IDJAG_ENABLED = '1'

    // DCR and CIMD still work while ID-JAG is enabled.
    const secondClient = await registerOn(base, 'DCR Beside ID-JAG', ['https://dcr.example/cb'])
    assert.match(secondClient.client_id, /^mcp_/)
    process.env.AGENT_ENV_OAUTH_CIMD_ALLOW_HTTP = '1'
    process.env.AGENT_ENV_OAUTH_CIMD_ALLOW_PRIVATE = '1'
    const cimdPkce = makePkce()
    const cimdUrl = new URL(`${base}/authorize`)
    cimdUrl.searchParams.set('response_type', 'code')
    cimdUrl.searchParams.set('client_id', `${metadata.base}/cimd.json`)
    cimdUrl.searchParams.set('redirect_uri', 'https://cimd.example/cb')
    cimdUrl.searchParams.set('scope', 'mcp:call')
    cimdUrl.searchParams.set('state', 'state-idjag-cimd')
    cimdUrl.searchParams.set('code_challenge', cimdPkce.challenge)
    cimdUrl.searchParams.set('code_challenge_method', 'S256')
    const cimdRes = await fetch(cimdUrl)
    assert.equal(cimdRes.status, 200, `CIMD authorize beside ID-JAG failed: ${await cimdRes.clone().text()}`)
    assert.match(await cimdRes.text(), /CIMD Beside ID-JAG/)

    // Audit: one trace event per exchange, hashed jti, no token, signature or secret.
    const tracePath = join(home, 'traces', 'events.jsonl')
    const traceText = await readFile(tracePath, 'utf8')
    const events = traceText
      .split('\n')
      .filter(Boolean)
      .map((line) => JSON.parse(line) as Record<string, any>)
      .filter((event) => event.tool === 'oauth_idjag')
    assert.ok(events.some((event) => event.meta?.result === 'ok' && event.meta?.iss === issuer && event.meta?.sub === 'user-123'), 'successful exchange must be audited')
    assert.ok(events.some((event) => event.meta?.result === 'rejected' && event.meta?.reason === 'replay'), 'rejected exchange must be audited')
    const okEvent = events.find((event) => event.meta?.result === 'ok' && event.meta?.scopes?.includes('mcp:call'))!
    assert.match(String(okEvent.meta.jti), /^[0-9a-f]{16}$/, 'audit stores a short jti hash')
    assert.ok(okEvent.meta.jti !== happy.payload.jti, 'audit must not store the raw jti')
    assert.ok(!traceText.includes(String(happy.payload.jti)), 'raw jti must not appear in the trace')
    assert.ok(!traceText.includes('subject_token'), 'request body must not appear in the trace')
    assert.ok(!traceText.includes(String(happyBody.access_token)), 'issued access token must not appear in the trace')
    for (const token of signedTokens) assert.ok(!traceText.includes(token), 'signed ID-JAG must not appear in the trace')
    assert.ok(!traceText.includes('shared-secret'), 'HMAC secret must not appear in the trace')
  } finally {
    for (const key of envKeys) {
      const value = saved.get(key)
      if (value === undefined) delete process.env[key]
      else process.env[key] = value
    }
    await stopBackground?.()
    server.closeAllConnections?.()
    await new Promise<void>((resolve) => server.close(() => resolve()))
    await metadata.close()
    await rm(home, { recursive: true, force: true })
  }
}

async function runDpopSuite(): Promise<void> {
  const home = join('/tmp', `oauth-dpop-${Date.now()}-${Math.random().toString(16).slice(2)}`)
  const workspace = join(home, 'workspace')
  await mkdir(workspace, { recursive: true })
  const metadata = await startMetadataServer()
  const envKeys = [
    'AGENT_ENV_OAUTH_CIMD_ENABLED',
    'AGENT_ENV_OAUTH_CIMD_ALLOW_HTTP',
    'AGENT_ENV_OAUTH_CIMD_ALLOW_PRIVATE',
    'AGENT_ENV_OAUTH_IDJAG_ENABLED',
    'AGENT_ENV_OAUTH_IDJAG_ISSUERS',
    'AGENT_ENV_OAUTH_IDJAG_JWKS_URL',
    'AGENT_ENV_OAUTH_IDJAG_ALLOW_HTTP',
    'AGENT_ENV_OAUTH_IDJAG_ALLOW_PRIVATE',
    'AGENT_ENV_OAUTH_DPOP_ENABLED',
    'AGENT_ENV_OAUTH_DPOP_REQUIRED',
    'AGENT_ENV_OAUTH_DPOP_PROOF_MAX_AGE_SECONDS',
    'AGENT_ENV_OAUTH_DPOP_CLOCK_SKEW_SECONDS',
    'AGENT_ENV_OAUTH_DPOP_JTI_TTL_SECONDS',
    'AGENT_ENV_OAUTH_DPOP_MAX_JWK_BYTES',
    'AGENT_ENV_OAUTH_REFRESH_ENABLED',
    'AGENT_ENV_OAUTH_CLIENT_CREDENTIALS_ENABLED',
  ]
  const saved = new Map(envKeys.map((key) => [key, process.env[key]]))
  const { createMcpAioApp } = await import('../server.js')
  const { app, stopBackground } = await createMcpAioApp(testConfig(home, workspace), { disableScheduler: true })
  const server = app.listen(0, '127.0.0.1')
  await new Promise<void>((resolve) => server.once('listening', () => resolve()))
  const address = server.address()
  if (!address || typeof address !== 'object') throw new Error('the app did not bind a port')
  const base = `http://127.0.0.1:${address.port}`
  const signedIdjags: string[] = []
  const proofs: string[] = []
  const issuedTokens: string[] = []
  let replicaA: ChildReplica | null = null
  let replicaB: ChildReplica | null = null
  try {
    for (const key of envKeys) delete process.env[key]
    const issuer = 'https://idp.example'
    const passcode = 'dpop-suite-passcode'
    const adminSession = await claimOn(base, passcode)
    const client = await registerOn(base, 'DPoP Test Client', ['https://dpop.example/cb'])
    const clientId = client.client_id
    const idpRsa = generateKeyPairSync('rsa', { modulusLength: 2048 })
    const idpJwk = { ...(idpRsa.publicKey.export({ format: 'jwk' }) as Record<string, unknown>), kid: 'idp-1', use: 'sig', alg: 'RS256' }
    metadata.routes.set('/jwks.json', (_req, res) => {
      res.statusCode = 200
      res.setHeader('Content-Type', 'application/json')
      res.end(JSON.stringify({ keys: [idpJwk] }))
    })
    metadata.routes.set('/cimd.json', (_req, res) => {
      res.statusCode = 200
      res.setHeader('Content-Type', 'application/json')
      res.end(
        JSON.stringify({
          client_id: `${metadata.base}/cimd.json`,
          client_name: 'CIMD Beside DPoP',
          redirect_uris: ['https://cimd.example/cb'],
          grant_types: ['authorization_code'],
          response_types: ['code'],
          token_endpoint_auth_method: 'none',
        }),
      )
    })
    process.env.AGENT_ENV_OAUTH_IDJAG_ENABLED = '1'
    process.env.AGENT_ENV_OAUTH_IDJAG_ISSUERS = issuer
    process.env.AGENT_ENV_OAUTH_IDJAG_JWKS_URL = `${metadata.base}/jwks.json`
    process.env.AGENT_ENV_OAUTH_IDJAG_ALLOW_HTTP = '1'
    process.env.AGENT_ENV_OAUTH_IDJAG_ALLOW_PRIVATE = '1'

    const nowSec = () => Math.floor(Date.now() / 1000)
    const makeIdjag = (scope = 'mcp:call') => {
      const payload: Record<string, unknown> = {
        iss: issuer,
        sub: 'dpop-user',
        aud: base,
        jti: `idjag-${randomBytes(6).toString('hex')}`,
        iat: nowSec(),
        exp: nowSec() + 300,
        scope,
      }
      const token = signJwt('RS256', idpRsa.privateKey, { kid: 'idp-1' }, payload)
      signedIdjags.push(token)
      return token
    }
    const exchangeIdjag = async (token: string, proof?: string, overrides: Record<string, string> = {}) => {
      const body = new URLSearchParams({
        grant_type: 'urn:ietf:params:oauth:grant-type:token-exchange',
        subject_token: token,
        subject_token_type: 'urn:ietf:params:oauth:token-type:id-jag',
        client_id: clientId,
        ...overrides,
      }).toString()
      return fetch(`${base}/token`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded',
          ...(proof !== undefined ? { DPoP: proof } : {}),
        },
        body,
        redirect: 'manual',
      })
    }

    const dpopKey = generateKeyPairSync('ec', { namedCurve: 'P-256' })
    const dpopJwk = dpopKey.publicKey.export({ format: 'jwk' }) as Record<string, unknown>
    const otherKey = generateKeyPairSync('ec', { namedCurve: 'P-256' })
    const otherJwk = otherKey.publicKey.export({ format: 'jwk' }) as Record<string, unknown>
    const thumbprint = (jwk: Record<string, unknown>): string => {
      const canonical = JSON.stringify({ crv: jwk.crv, kty: jwk.kty, x: jwk.x, y: jwk.y })
      return createHash('sha256').update(canonical, 'utf8').digest('base64url')
    }
    const expectedJkt = thumbprint(dpopJwk)
    const makeProof = (options: {
      key?: KeyObject | string
      jwk?: Record<string, unknown>
      alg?: 'ES256' | 'RS256' | 'HS256' | 'none'
      typ?: string
      method?: string
      url?: string
      accessToken?: string
      iat?: number
      jti?: string
      headerOverrides?: Record<string, unknown>
      payloadOverrides?: Record<string, unknown>
    } = {}): string => {
      const alg = options.alg ?? 'ES256'
      const header = {
        typ: options.typ ?? 'dpop+jwt',
        alg,
        jwk: options.jwk ?? dpopJwk,
        ...options.headerOverrides,
      }
      const payload: Record<string, unknown> = {
        jti: options.jti ?? `dpop-${randomBytes(6).toString('hex')}`,
        htm: options.method ?? 'POST',
        htu: options.url ?? `${base}/token`,
        iat: options.iat ?? nowSec(),
        ...(options.accessToken
          ? { ath: createHash('sha256').update(options.accessToken, 'utf8').digest('base64url') }
          : {}),
        ...options.payloadOverrides,
      }
      const signingInput = `${b64urlJson(header)}.${b64urlJson(payload)}`
      const data = Buffer.from(signingInput, 'utf8')
      let signature: Buffer
      if (alg === 'ES256') signature = cryptoSign('sha256', data, { key: options.key ?? dpopKey.privateKey, dsaEncoding: 'ieee-p1363' } as any)
      else if (alg === 'RS256') signature = cryptoSign('RSA-SHA256', data, (options.key ?? idpRsa.privateKey) as KeyObject)
      else if (alg === 'HS256') signature = createHmac('sha256', 'shared-secret').update(data).digest()
      else signature = Buffer.alloc(0)
      const proof = `${signingInput}.${signature.toString('base64url')}`
      proofs.push(proof)
      return proof
    }
    const expectTokenDpopError = async (res: Response, label: string) => {
      assert.equal(res.status, 400, `${label} must be 400`)
      const body = (await res.json()) as { error?: string; error_description?: string }
      assert.equal(body.error, 'invalid_dpop_proof', `${label} error code`)
      assert.ok(!String(body.error_description).includes('127.0.0.1'), `${label} must not leak addresses`)
      assert.ok(!String(body.error_description).includes('dpop-'), `${label} must not leak proof details`)
    }
    const expectResourceDpopError = async (
      res: Response | { status: number; headers: Headers; payload: Record<string, any>; text: string },
      expected: 'invalid_token' | 'invalid_dpop_proof',
      label: string,
    ) => {
      assert.equal(res.status, 401, `${label} must be 401`)
      const challenge = res.headers.get('www-authenticate') ?? ''
      assert.ok(challenge.startsWith('DPoP '), `${label} must send a DPoP challenge: ${challenge}`)
      assert.ok(challenge.includes(`error="${expected}"`), `${label} challenge must carry ${expected}: ${challenge}`)
      const body = 'payload' in res ? res.payload : ((await res.json()) as Record<string, any>)
      const code = body.dpopError ?? body.error?.data?.dpopError
      assert.equal(code, expected, `${label} body error code`)
      assert.ok(!/aenv_[A-Za-z0-9_-]{20,}/.test(JSON.stringify(body)), `${label} must not echo the access token`)
    }
    const rpcProof = (token: string, method: string, url: string, options: Parameters<typeof makeProof>[0] = {}) =>
      makeProof({ ...options, method, url, accessToken: token })

    // Disabled by default: no metadata, DPoP header ignored, ordinary Bearer token.
    const disabledMeta = (await (await fetch(`${base}/.well-known/oauth-authorization-server`)).json()) as Record<string, any>
    assert.equal(disabledMeta.dpop_signing_alg_values_supported, undefined)
    const disabledRes = await exchangeIdjag(makeIdjag(), makeProof({ url: `${base}/token` }))
    assert.equal(disabledRes.status, 200, `disabled DPoP exchange failed: ${await disabledRes.clone().text()}`)
    const disabledBody = (await disabledRes.json()) as Record<string, any>
    issuedTokens.push(String(disabledBody.access_token))
    assert.equal(disabledBody.token_type, 'Bearer', 'DPoP switch off must ignore the proof header')
    assert.equal((await rpcToolsList(base, String(disabledBody.access_token))).status, 200, 'Bearer token must work without DPoP when off')

    // Enabled: metadata advertises the algorithms; DPoP is optional unless REQUIRED=1 and Bearer stays the default.
    process.env.AGENT_ENV_OAUTH_DPOP_ENABLED = '1'
    const enabledMeta = (await (await fetch(`${base}/.well-known/oauth-authorization-server`)).json()) as Record<string, any>
    assert.deepEqual(enabledMeta.dpop_signing_alg_values_supported, ['ES256', 'RS256', 'PS256', 'EdDSA'])
    const bearerRes = await exchangeIdjag(makeIdjag())
    assert.equal(bearerRes.status, 200)
    const bearerBody = (await bearerRes.json()) as Record<string, any>
    issuedTokens.push(String(bearerBody.access_token))
    assert.equal(bearerBody.token_type, 'Bearer')
    assert.equal((await rpcToolsList(base, String(bearerBody.access_token))).status, 200, 'Bearer without DPoP must still work when DPoP is optional')

    // Full ID-JAG + DPoP ES256 flow: bound token fails without proof, works with a fresh proof.
    const boundRes = await exchangeIdjag(makeIdjag(), makeProof({ url: `${base}/token` }))
    assert.equal(boundRes.status, 200, `DPoP exchange failed: ${await boundRes.clone().text()}`)
    const boundBody = (await boundRes.json()) as Record<string, any>
    const boundToken = String(boundBody.access_token)
    issuedTokens.push(boundToken)
    assert.equal(boundBody.token_type, 'DPoP')
    assert.match(boundToken, /^aenv_/)
    await expectResourceDpopError(await rpcToolsList(base, boundToken), 'invalid_dpop_proof', 'MCP without DPoP proof')
    const okProof = rpcProof(boundToken, 'POST', `${base}/mcp`)
    const okCall = await rpcToolsList(base, boundToken, { DPoP: okProof })
    assert.equal(okCall.status, 200, `tools/list with DPoP failed: ${okCall.text}`)
    assert.ok(Array.isArray((okCall.payload.result as any)?.tools), 'tools/list with DPoP must return tools')

    // Replay of the same proof jti is refused at the resource.
    await expectResourceDpopError(await rpcToolsList(base, boundToken, { DPoP: okProof }), 'invalid_dpop_proof', 'replayed resource jti')

    // Bad signature, algorithms, method, URL, ath, expiry and foreign key.
    await expectResourceDpopError(
      await rpcToolsList(base, boundToken, { DPoP: rpcProof(boundToken, 'POST', `${base}/mcp`, { key: otherKey.privateKey }) }),
      'invalid_dpop_proof',
      'bad proof signature',
    )
    await expectResourceDpopError(
      await rpcToolsList(base, boundToken, { DPoP: rpcProof(boundToken, 'POST', `${base}/mcp`, { alg: 'HS256' }) }),
      'invalid_dpop_proof',
      'HS256 proof',
    )
    await expectResourceDpopError(
      await rpcToolsList(base, boundToken, { DPoP: rpcProof(boundToken, 'POST', `${base}/mcp`, { alg: 'none' }) }),
      'invalid_dpop_proof',
      'none proof',
    )
    await expectResourceDpopError(
      await rpcToolsList(base, boundToken, { DPoP: rpcProof(boundToken, 'GET', `${base}/mcp`) }),
      'invalid_dpop_proof',
      'wrong htm',
    )
    await expectResourceDpopError(
      await rpcToolsList(base, boundToken, { DPoP: rpcProof(boundToken, 'POST', `${base}/other`) }),
      'invalid_dpop_proof',
      'wrong htu',
    )
    await expectResourceDpopError(
      await rpcToolsList(base, boundToken, {
        DPoP: rpcProof(boundToken, 'POST', `${base}/mcp`, { payloadOverrides: { ath: 'AAAA' } }),
      }),
      'invalid_dpop_proof',
      'wrong ath',
    )
    await expectResourceDpopError(
      await rpcToolsList(base, boundToken, {
        DPoP: rpcProof(boundToken, 'POST', `${base}/mcp`, { iat: nowSec() - 900 }),
      }),
      'invalid_dpop_proof',
      'expired proof',
    )
    await expectResourceDpopError(
      await rpcToolsList(base, boundToken, {
        DPoP: rpcProof(boundToken, 'POST', `${base}/mcp`, { iat: nowSec() + 900 }),
      }),
      'invalid_dpop_proof',
      'future-dated proof',
    )
    await expectResourceDpopError(
      await rpcToolsList(base, boundToken, {
        DPoP: rpcProof(boundToken, 'POST', `${base}/mcp`, { key: otherKey.privateKey, jwk: otherJwk }),
      }),
      'invalid_token',
      'foreign key',
    )

    // Console API enforcement uses the same proof check with htm/htu of the API request.
    const consoleRes = await exchangeIdjag(makeIdjag('console:memory:read'), makeProof({ url: `${base}/token` }))
    assert.equal(consoleRes.status, 200, `console DPoP exchange failed: ${await consoleRes.clone().text()}`)
    const consoleBody = (await consoleRes.json()) as Record<string, any>
    const consoleToken = String(consoleBody.access_token)
    issuedTokens.push(consoleToken)
    assert.equal(consoleBody.token_type, 'DPoP')
    const noProofApi = await fetch(`${base}/api/access`, { headers: { Authorization: `Bearer ${consoleToken}` } })
    await expectResourceDpopError(noProofApi, 'invalid_dpop_proof', 'console API without DPoP proof')
    const badMethodApi = await fetch(`${base}/api/access`, {
      method: 'GET',
      headers: { Authorization: `Bearer ${consoleToken}`, DPoP: rpcProof(consoleToken, 'POST', `${base}/api/access`) },
    })
    await expectResourceDpopError(badMethodApi, 'invalid_dpop_proof', 'console API wrong htm')
    const apiOk = await fetch(`${base}/api/access`, {
      headers: { Authorization: `Bearer ${consoleToken}`, DPoP: rpcProof(consoleToken, 'GET', `${base}/api/access`) },
    })
    assert.equal(apiOk.status, 200, `console API with DPoP failed: ${await apiOk.clone().text()}`)

    // Token endpoint proof validation rejects bad typ/alg/signature/htm/htu/iat and replayed jti.
    await expectTokenDpopError(await exchangeIdjag(makeIdjag(), makeProof({ typ: 'JWT' })), 'token typ')
    await expectTokenDpopError(await exchangeIdjag(makeIdjag(), makeProof({ alg: 'HS256' })), 'token HS256')
    await expectTokenDpopError(await exchangeIdjag(makeIdjag(), makeProof({ alg: 'none' })), 'token none')
    await expectTokenDpopError(await exchangeIdjag(makeIdjag(), makeProof({ key: otherKey.privateKey })), 'token bad signature')
    await expectTokenDpopError(await exchangeIdjag(makeIdjag(), makeProof({ method: 'GET' })), 'token wrong htm')
    await expectTokenDpopError(await exchangeIdjag(makeIdjag(), makeProof({ url: `${base}/other` })), 'token wrong htu')
    await expectTokenDpopError(await exchangeIdjag(makeIdjag(), makeProof({ iat: nowSec() - 900 })), 'token expired proof')
    const replayProof = makeProof()
    const firstReplay = await exchangeIdjag(makeIdjag(), replayProof)
    assert.equal(firstReplay.status, 200)
    const firstReplayBody = (await firstReplay.json()) as Record<string, any>
    issuedTokens.push(String(firstReplayBody.access_token))
    await expectTokenDpopError(await exchangeIdjag(makeIdjag(), replayProof), 'token replayed jti')

    // REQUIRED=1 rejects an exchange without proof; a valid proof still works.
    process.env.AGENT_ENV_OAUTH_DPOP_REQUIRED = '1'
    await expectTokenDpopError(await exchangeIdjag(makeIdjag()), 'required missing proof')
    assert.equal((await exchangeIdjag(makeIdjag(), makeProof())).status, 200, 'DPoP proof works when required')
    process.env.AGENT_ENV_OAUTH_DPOP_REQUIRED = '0'

    // DCR and CIMD still work while DPoP is enabled.
    const dcr = await registerOn(base, 'DCR Beside DPoP', ['https://dcr.example/cb'])
    assert.match(dcr.client_id, /^mcp_/)
    process.env.AGENT_ENV_OAUTH_CIMD_ALLOW_HTTP = '1'
    process.env.AGENT_ENV_OAUTH_CIMD_ALLOW_PRIVATE = '1'
    const cimdPkce = makePkce()
    const cimdUrl = new URL(`${base}/authorize`)
    cimdUrl.searchParams.set('response_type', 'code')
    cimdUrl.searchParams.set('client_id', `${metadata.base}/cimd.json`)
    cimdUrl.searchParams.set('redirect_uri', 'https://cimd.example/cb')
    cimdUrl.searchParams.set('scope', 'mcp:call')
    cimdUrl.searchParams.set('state', 'state-dpop-cimd')
    cimdUrl.searchParams.set('code_challenge', cimdPkce.challenge)
    cimdUrl.searchParams.set('code_challenge_method', 'S256')
    const cimdRes = await fetch(cimdUrl)
    assert.equal(cimdRes.status, 200, `CIMD authorize beside DPoP failed: ${await cimdRes.clone().text()}`)

    // R145 L7: RFC 9207 iss in metadata and every verified authorization redirect.
    const issMeta = (await (await fetch(`${base}/.well-known/oauth-authorization-server`)).json()) as Record<string, any>
    assert.equal(issMeta.issuer, base)
    assert.equal(issMeta.authorization_response_iss_parameter_supported, true)
    const dpopRedirect = 'https://dpop.example/cb'
    const authParams = (pkce: { challenge: string }, overrides: Record<string, string> = {}) => ({
      response_type: 'code',
      client_id: clientId,
      redirect_uri: dpopRedirect,
      scope: 'mcp:call',
      state: `state-r145-${randomBytes(4).toString('hex')}`,
      code_challenge: pkce.challenge,
      code_challenge_method: 'S256',
      resource: `${base}/mcp`,
      ...overrides,
    })
    for (const [label, overrides, expectedError] of [
      ['invalid_request', { code_challenge_method: 'plain' }, 'invalid_request'],
      ['invalid_scope', { scope: 'mcp:call nope' }, 'invalid_scope'],
      ['invalid_target', { resource: 'https://wrong.example/mcp' }, 'invalid_target'],
    ] as Array<[string, Record<string, string>, string]>) {
      const errorRes = await startAuthorize(base, authParams(makePkce(), overrides))
      const errorUrl = oauthRedirectUrl(errorRes)
      assert.equal(errorUrl.searchParams.get('error'), expectedError, `${label} redirect error`)
      assert.equal(errorUrl.searchParams.get('iss'), base, `${label} redirect iss must equal the issuer`)
      assert.ok(!errorUrl.searchParams.get('iss')!.endsWith('/'), `${label} iss must have no trailing slash`)
    }
    const badRedirectRes = await startAuthorize(
      base,
      authParams(makePkce(), { redirect_uri: 'https://dpop.example/other' }),
    )
    assert.equal(badRedirectRes.status, 400, 'unverified redirect_uri must render an error page')
    assert.equal(badRedirectRes.headers.get('location'), null, 'unverified redirect_uri must not redirect')
    assert.ok(!(await badRedirectRes.text()).includes(`iss=${base}`), 'error page must not contain iss')
    const proxiedIssMetaRes = await fetch(`${base}/.well-known/oauth-authorization-server`, {
      headers: { 'X-Forwarded-Proto': 'https', 'X-Forwarded-Host': 'your-server.example' },
    })
    const proxiedIssMeta = (await proxiedIssMetaRes.json()) as Record<string, any>
    assert.equal(proxiedIssMeta.issuer, 'https://your-server.example')
    assert.equal(proxiedIssMeta.authorization_response_iss_parameter_supported, true)
    const proxiedErrorRes = await fetch(
      `${base}/authorize?${new URLSearchParams(authParams(makePkce(), { scope: 'mcp:call nope' })).toString()}`,
      { redirect: 'manual', headers: { 'X-Forwarded-Proto': 'https', 'X-Forwarded-Host': 'your-server.example' } },
    )
    const proxiedErrorUrl = oauthRedirectUrl(proxiedErrorRes)
    assert.equal(proxiedErrorUrl.searchParams.get('iss'), proxiedIssMeta.issuer, 'iss behind a proxy must match the proxied issuer')

    // R145 L1: DPoP for authorization_code, refresh_token and client_credentials.
    process.env.AGENT_ENV_OAUTH_REFRESH_ENABLED = '1'
    process.env.AGENT_ENV_OAUTH_CLIENT_CREDENTIALS_ENABLED = '1'
    const dpopSecret = `dpop-secret-${randomBytes(12).toString('hex')}`
    const machineKey = generateKeyPairSync('ec', { namedCurve: 'P-256' })
    const machineJwk = {
      ...(machineKey.publicKey.export({ format: 'jwk' }) as Record<string, unknown>),
      kid: 'dpop-machine-1',
      use: 'sig',
      alg: 'ES256',
    }
    const clientsFile = join(home, 'oauth-clients.json')
    const clientsDoc = JSON.parse(await readFile(clientsFile, 'utf8')) as { clients: Array<Record<string, unknown>> }
    clientsDoc.clients.push(
      {
        client_id: 'svc_dpop_secret',
        client_name: 'DPoP Secret Client',
        token_endpoint_auth_method: 'client_secret_basic',
        client_secret_hash: createHash('sha256').update(dpopSecret, 'utf8').digest('hex'),
        scopes: ['mcp:call'],
        enabled: true,
      },
      {
        client_id: 'svc_dpop_jwt',
        client_name: 'DPoP JWT Client',
        token_endpoint_auth_method: 'private_key_jwt',
        scopes: ['mcp:call'],
        enabled: true,
        jwks: { keys: [machineJwk] },
      },
    )
    await writeFile(clientsFile, `${JSON.stringify(clientsDoc, null, 2)}\n`, { mode: 0o600 })
    const machineAssertion = (jti: string) =>
      signJwt('ES256', machineKey.privateKey, { kid: 'dpop-machine-1' }, {
        iss: 'svc_dpop_jwt',
        sub: 'svc_dpop_jwt',
        aud: base,
        jti,
        iat: nowSec(),
        exp: nowSec() + 300,
      })
    const sensitiveValues: string[] = [dpopSecret]
    const tokenRequest = async (
      body: Record<string, string>,
      proof?: string,
      headersExtra: Record<string, string> = {},
    ) => {
      const res = await fetch(`${base}/token`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded',
          ...(proof !== undefined ? { DPoP: proof } : {}),
          ...headersExtra,
        },
        body: new URLSearchParams(body).toString(),
        redirect: 'manual',
      })
      const text = await res.text()
      let json: Record<string, any> = {}
      try {
        json = JSON.parse(text) as Record<string, any>
      } catch {
        // Keep raw text for leak assertions.
      }
      return { res, text, json }
    }
    const authorizeFlow = async (
      label: string,
      opts: { deny?: boolean } = {},
    ): Promise<{ pkce: { verifier: string; challenge: string }; state: string; authHtml: string; redirect: URL }> => {
      const pkce = makePkce()
      const state = `state-r145-flow-${label}`
      const auth = await startAuthorize(base, authParams(pkce, { state }))
      assert.equal(auth.status, 200, `${label}: authorize page`)
      const authHtml = await auth.text()
      assert.ok(!authHtml.includes(`iss=${base}`), `${label}: iss must not appear in HTML`)
      const login = await fetch(`${base}/oauth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({ request_id: extractRequestId(authHtml), passcode }).toString(),
        redirect: 'manual',
      })
      assert.equal(login.status, 303, `${label}: login`)
      const cookie = cookieFrom(login)
      const consentRes = await fetch(`${base}${login.headers.get('location') ?? ''}`, { headers: { Cookie: cookie } })
      assert.equal(consentRes.status, 200, `${label}: consent page`)
      const consentHtml = await consentRes.text()
      assert.ok(!consentHtml.includes(`iss=${base}`), `${label}: iss must not appear in consent HTML`)
      const decision = await fetch(`${base}/oauth/consent`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: cookie },
        body: new URLSearchParams({
          request_id: extractRequestId(consentHtml),
          decision: opts.deny ? 'deny' : 'approve',
        }).toString(),
        redirect: 'manual',
      })
      return { pkce, state, authHtml, redirect: oauthRedirectUrl(decision) }
    }
    const authCodeBody = (code: string, pkce: { verifier: string }) => ({
      grant_type: 'authorization_code',
      code,
      redirect_uri: dpopRedirect,
      client_id: clientId,
      code_verifier: pkce.verifier,
    })

    const deniedFlow = await authorizeFlow('deny', { deny: true })
    assert.equal(deniedFlow.redirect.searchParams.get('error'), 'access_denied')
    assert.equal(deniedFlow.redirect.searchParams.get('iss'), base, 'access_denied redirect must carry iss')
    assert.equal(deniedFlow.redirect.searchParams.get('state'), deniedFlow.state)
    const flow1 = await authorizeFlow('one')
    assert.equal(flow1.redirect.searchParams.get('iss'), base, 'success redirect must carry iss')
    assert.equal(flow1.redirect.searchParams.get('state'), flow1.state)
    const code1 = String(flow1.redirect.searchParams.get('code') ?? '')
    assert.ok(code1)

    // Bad proof (wrong htu), then a valid proof on the same still-unused code.
    const wrongHtu = await tokenRequest(authCodeBody(code1, flow1.pkce), makeProof({ url: `${base}/token?x=1` }))
    assert.equal(wrongHtu.res.status, 400, `wrong htu must be rejected: ${wrongHtu.text}`)
    assert.equal(wrongHtu.json.error, 'invalid_dpop_proof')
    assert.equal(wrongHtu.json.error_description, 'The DPoP proof is invalid, expired or already used.')
    assert.ok(!wrongHtu.text.includes('eyJ'), 'proof details must not leak')
    const authCodeProof = makeProof({ url: `${base}/token` })
    const codeDpop = await tokenRequest(authCodeBody(code1, flow1.pkce), authCodeProof)
    assert.equal(codeDpop.res.status, 200, `authorization_code DPoP failed: ${codeDpop.text}`)
    assert.equal(codeDpop.json.token_type, 'DPoP')
    assert.equal(codeDpop.json.cnf, undefined, 'token response must not expose cnf')
    const codeAccess1 = String(codeDpop.json.access_token)
    const codeRefresh1 = String(codeDpop.json.refresh_token ?? '')
    assert.match(codeAccess1, /^aenv_/)
    assert.match(codeRefresh1, /^rt_/)
    issuedTokens.push(codeAccess1, codeRefresh1)
    assert.equal((await rpcToolsList(base, codeAccess1, { DPoP: rpcProof(codeAccess1, 'POST', `${base}/mcp`) })).status, 200, 'authorization_code DPoP token works on /mcp')
    await expectResourceDpopError(
      await rpcToolsList(base, codeAccess1, { DPoP: makeProof({ method: 'POST', url: `${base}/mcp` }) }),
      'invalid_dpop_proof',
      'bound token proof without ath',
    )

    // Replay jti is shared across grants: the same proof on a fresh code is refused.
    const flow2 = await authorizeFlow('two')
    const code2 = String(flow2.redirect.searchParams.get('code') ?? '')
    const replayAtToken = await tokenRequest(authCodeBody(code2, flow2.pkce), authCodeProof)
    assert.equal(replayAtToken.res.status, 400)
    assert.equal(replayAtToken.json.error, 'invalid_dpop_proof')
    const code2Dpop = await tokenRequest(authCodeBody(code2, flow2.pkce), makeProof({ url: `${base}/token` }))
    assert.equal(code2Dpop.res.status, 200, `fresh proof after replay failed: ${code2Dpop.text}`)
    assert.equal(code2Dpop.json.token_type, 'DPoP')
    const codeAccess2 = String(code2Dpop.json.access_token)
    issuedTokens.push(codeAccess2)

    // Refresh is bound to jkt: no key change, no missing proof, no replay, rotation keeps jkt.
    const refreshWrongKey = await tokenRequest(
      { grant_type: 'refresh_token', refresh_token: codeRefresh1, client_id: clientId, resource: `${base}/mcp` },
      makeProof({ key: otherKey.privateKey, jwk: otherJwk }),
    )
    assert.equal(refreshWrongKey.res.status, 400)
    assert.equal(refreshWrongKey.json.error, 'invalid_dpop_proof')
    const refreshNoProof = await tokenRequest({
      grant_type: 'refresh_token',
      refresh_token: codeRefresh1,
      client_id: clientId,
      resource: `${base}/mcp`,
    })
    assert.equal(refreshNoProof.res.status, 400, 'bound refresh token must require a proof')
    assert.equal(refreshNoProof.json.error, 'invalid_dpop_proof')
    const refreshProof = makeProof({ url: `${base}/token` })
    const refreshOk = await tokenRequest(
      { grant_type: 'refresh_token', refresh_token: codeRefresh1, client_id: clientId, resource: `${base}/mcp` },
      refreshProof,
    )
    assert.equal(refreshOk.res.status, 200, `refresh DPoP failed: ${refreshOk.text}`)
    assert.equal(refreshOk.json.token_type, 'DPoP')
    assert.equal(refreshOk.json.cnf, undefined)
    const codeAccess3 = String(refreshOk.json.access_token)
    const codeRefresh2 = String(refreshOk.json.refresh_token ?? '')
    issuedTokens.push(codeAccess3, codeRefresh2)
    const refreshReplay = await tokenRequest(
      { grant_type: 'refresh_token', refresh_token: codeRefresh2, client_id: clientId, resource: `${base}/mcp` },
      refreshProof,
    )
    assert.equal(refreshReplay.res.status, 400, 'replayed proof on refresh must be refused')
    assert.equal(refreshReplay.json.error, 'invalid_dpop_proof')
    const refreshOk2 = await tokenRequest(
      { grant_type: 'refresh_token', refresh_token: codeRefresh2, client_id: clientId, resource: `${base}/mcp` },
      makeProof({ url: `${base}/token` }),
    )
    assert.equal(refreshOk2.res.status, 200, 'replay must not consume the active refresh token')
    assert.equal(refreshOk2.json.token_type, 'DPoP')
    const codeAccess4 = String(refreshOk2.json.access_token)
    issuedTokens.push(codeAccess4)
    assert.equal((await rpcToolsList(base, codeAccess4, { DPoP: rpcProof(codeAccess4, 'POST', `${base}/mcp`) })).status, 200)

    // Without proof, optional DPoP on authorization_code and refresh stays Bearer.
    const flow3 = await authorizeFlow('three')
    const code3 = String(flow3.redirect.searchParams.get('code') ?? '')
    const bearerCode = await tokenRequest(authCodeBody(code3, flow3.pkce))
    assert.equal(bearerCode.res.status, 200, `optional Bearer authorization_code failed: ${bearerCode.text}`)
    assert.equal(bearerCode.json.token_type, 'Bearer')
    const bearerAccess = String(bearerCode.json.access_token)
    const bearerRefresh = String(bearerCode.json.refresh_token ?? '')
    issuedTokens.push(bearerAccess, bearerRefresh)
    const bearerRefreshRes = await tokenRequest({
      grant_type: 'refresh_token',
      refresh_token: bearerRefresh,
      client_id: clientId,
      resource: `${base}/mcp`,
    })
    assert.equal(bearerRefreshRes.res.status, 200, `optional Bearer refresh failed: ${bearerRefreshRes.text}`)
    assert.equal(bearerRefreshRes.json.token_type, 'Bearer')
    issuedTokens.push(String(bearerRefreshRes.json.access_token), String(bearerRefreshRes.json.refresh_token ?? ''))

    // client_credentials with client secret: Bearer optional, DPoP with proof, bad htu and replay.
    const basicAuth = { Authorization: `Basic ${Buffer.from(`svc_dpop_secret:${dpopSecret}`, 'utf8').toString('base64')}` }
    const ccBearer = await tokenRequest({ grant_type: 'client_credentials', resource: `${base}/mcp` }, undefined, basicAuth)
    assert.equal(ccBearer.res.status, 200, `optional Bearer client_credentials failed: ${ccBearer.text}`)
    assert.equal(ccBearer.json.token_type, 'Bearer')
    issuedTokens.push(String(ccBearer.json.access_token))
    const ccBadHtu = await tokenRequest(
      { grant_type: 'client_credentials', resource: `${base}/mcp` },
      makeProof({ url: `${base}/token?x=1` }),
      basicAuth,
    )
    assert.equal(ccBadHtu.res.status, 400)
    assert.equal(ccBadHtu.json.error, 'invalid_dpop_proof')
    const ccProof = makeProof({ url: `${base}/token` })
    const ccDpop = await tokenRequest({ grant_type: 'client_credentials', resource: `${base}/mcp` }, ccProof, basicAuth)
    assert.equal(ccDpop.res.status, 200, `client_credentials DPoP failed: ${ccDpop.text}`)
    assert.equal(ccDpop.json.token_type, 'DPoP')
    assert.equal(ccDpop.json.cnf, undefined)
    const ccAccess = String(ccDpop.json.access_token)
    issuedTokens.push(ccAccess)
    assert.equal((await rpcToolsList(base, ccAccess, { DPoP: rpcProof(ccAccess, 'POST', `${base}/mcp`) })).status, 200)
    const ccReplay = await tokenRequest({ grant_type: 'client_credentials', resource: `${base}/mcp` }, ccProof, basicAuth)
    assert.equal(ccReplay.res.status, 400)
    assert.equal(ccReplay.json.error, 'invalid_dpop_proof')

    // client_credentials with private_key_jwt also binds through DPoP.
    const jwtAssertion = machineAssertion(`dpop-client-${randomBytes(6).toString('hex')}`)
    sensitiveValues.push(jwtAssertion)
    const ccJwt = await tokenRequest(
      {
        grant_type: 'client_credentials',
        resource: `${base}/mcp`,
        client_assertion_type: 'urn:ietf:params:oauth:client-assertion-type:jwt-bearer',
        client_assertion: jwtAssertion,
        client_id: 'svc_dpop_jwt',
      },
      makeProof({ url: `${base}/token` }),
    )
    assert.equal(ccJwt.res.status, 200, `private_key_jwt DPoP failed: ${ccJwt.text}`)
    assert.equal(ccJwt.json.token_type, 'DPoP')
    const ccJwtAccess = String(ccJwt.json.access_token)
    issuedTokens.push(ccJwtAccess)
    assert.equal((await rpcToolsList(base, ccJwtAccess, { DPoP: rpcProof(ccJwtAccess, 'POST', `${base}/mcp`) })).status, 200)

    // REQUIRED=1 rejects a missing proof on every grant.
    process.env.AGENT_ENV_OAUTH_DPOP_REQUIRED = '1'
    const ccRequired = await tokenRequest({ grant_type: 'client_credentials', resource: `${base}/mcp` }, undefined, basicAuth)
    assert.equal(ccRequired.res.status, 400)
    assert.equal(ccRequired.json.error, 'invalid_dpop_proof')
    const flow4 = await authorizeFlow('four')
    const code4 = String(flow4.redirect.searchParams.get('code') ?? '')
    const codeRequired = await tokenRequest(authCodeBody(code4, flow4.pkce))
    assert.equal(codeRequired.res.status, 400)
    assert.equal(codeRequired.json.error, 'invalid_dpop_proof')
    const codeRequiredProof = await tokenRequest(authCodeBody(code4, flow4.pkce), makeProof({ url: `${base}/token` }))
    assert.equal(codeRequiredProof.res.status, 200, `proof must work when REQUIRED=1: ${codeRequiredProof.text}`)
    assert.equal(codeRequiredProof.json.token_type, 'DPoP')
    const requiredRefresh = String(codeRequiredProof.json.refresh_token ?? '')
    issuedTokens.push(String(codeRequiredProof.json.access_token), requiredRefresh)
    const refreshRequired = await tokenRequest({
      grant_type: 'refresh_token',
      refresh_token: requiredRefresh,
      client_id: clientId,
      resource: `${base}/mcp`,
    })
    assert.equal(refreshRequired.res.status, 400)
    assert.equal(refreshRequired.json.error, 'invalid_dpop_proof')
    process.env.AGENT_ENV_OAUTH_DPOP_REQUIRED = '0'

    // Two replicas share oauth-state.json: a jti used on one is replay on the other.
    replicaA = await startReplica(home, workspace, 'dpop-replica-A')
    replicaB = await startReplica(home, workspace, 'dpop-replica-B')
    const replicaProof = makeProof({ url: `${replicaA.base}/token` })
    // htu is bound to the public base of each replica, so use A's proof on A and a fresh B proof on B.
    const replicaFirst = await fetch(`${replicaA.base}/token`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', DPoP: replicaProof, ...basicAuth },
      body: new URLSearchParams({ grant_type: 'client_credentials', resource: `${replicaA.base}/mcp` }).toString(),
    })
    assert.equal(replicaFirst.status, 200, `replica A DPoP failed: ${await replicaFirst.clone().text()}`)
    const replicaFirstBody = (await replicaFirst.json()) as Record<string, any>
    assert.equal(replicaFirstBody.token_type, 'DPoP')
    issuedTokens.push(String(replicaFirstBody.access_token))
    const replayOnA = await fetch(`${replicaA.base}/token`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', DPoP: replicaProof, ...basicAuth },
      body: new URLSearchParams({ grant_type: 'client_credentials', resource: `${replicaA.base}/mcp` }).toString(),
    })
    assert.equal(replayOnA.status, 400, 'same proof jti on the same replica must be refused')
    assert.equal(((await replayOnA.json()) as Record<string, any>).error, 'invalid_dpop_proof')
    // Cross-replica: a proof consumed on A, re-signed for B's htu with the same jti, is still a replay.
    const crossProof = makeProof({ url: `${replicaB.base}/token`, jti: (JSON.parse(Buffer.from(replicaProof.split('.')[1]!, 'base64url').toString('utf8')) as { jti: string }).jti })
    const crossReplay = await fetch(`${replicaB.base}/token`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', DPoP: crossProof, ...basicAuth },
      body: new URLSearchParams({ grant_type: 'client_credentials', resource: `${replicaB.base}/mcp` }).toString(),
    })
    assert.equal(crossReplay.status, 400, 'same jti on the second replica must be refused')
    assert.equal(((await crossReplay.json()) as Record<string, any>).error, 'invalid_dpop_proof')

    // Revocation of a DPoP-bound token keeps working.
    const accessRes = await fetch(`${base}/api/access`, { headers: { Authorization: `Bearer ${adminSession}` } })
    assert.equal(accessRes.status, 200)
    const access = (await accessRes.json()) as { tokens: Array<{ id: string; label: string; prefix: string; dpopJkt?: string | null }> }
    const boundRecord = access.tokens.find((record) => record.label === 'idjag:DPoP Test Client' && boundToken.startsWith(record.prefix))
    assert.ok(boundRecord, 'DPoP-bound token must be listed')
    assert.equal(boundRecord!.dpopJkt, expectedJkt, 'DPoP-bound token must be listed with its jkt binding')
    const revoke = await fetch(`${base}/api/tokens/${boundRecord!.id}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${adminSession}` },
    })
    assert.equal(revoke.status, 200)
    assert.equal(
      (await rpcToolsList(base, boundToken, { DPoP: rpcProof(boundToken, 'POST', `${base}/mcp`) })).status,
      401,
      'revoked DPoP-bound token must stop working',
    )

    // Audit: oauth_dpop has a short jkt hash, result and reason; no tokens, proofs or secrets.
    const tracePath = join(home, 'traces', 'events.jsonl')
    const traceText = await readFile(tracePath, 'utf8')
    const events = traceText
      .split('\n')
      .filter(Boolean)
      .map((line) => JSON.parse(line) as Record<string, any>)
      .filter((event) => event.tool === 'oauth_dpop')
    const okEvent = events.find((event) => event.meta?.result === 'ok' && event.meta?.reason === 'issued' && event.meta?.jkt === createHash('sha256').update(expectedJkt, 'utf8').digest('hex').slice(0, 16))
    assert.ok(okEvent, 'successful DPoP issuance must be audited with a short jkt hash')
    assert.ok(events.some((event) => event.meta?.result === 'ok' && event.meta?.reason === 'verified'), 'resource verification must be audited')
    assert.ok(events.some((event) => event.meta?.result === 'rejected' && event.meta?.reason === 'replay'), 'replay must be audited')
    assert.ok(events.every((event) => !event.meta?.jkt || /^[0-9a-f]{16}$/.test(String(event.meta.jkt))), 'audit jkt must be a short hash')
    assert.ok(!traceText.includes(expectedJkt), 'raw jkt must not appear in the trace')
    for (const token of issuedTokens) assert.ok(!traceText.includes(token), 'issued access tokens must not appear in the trace')
    for (const token of signedIdjags) assert.ok(!traceText.includes(token), 'ID-JAG tokens must not appear in the trace')
    for (const proof of proofs) assert.ok(!traceText.includes(proof), 'DPoP proofs must not appear in the trace')
    assert.ok(!traceText.includes('shared-secret'), 'HMAC secret must not appear in the trace')
    assert.ok(!traceText.includes('idjag-'), 'raw ID-JAG jti must not appear in the trace')
    for (const secret of sensitiveValues) {
      assert.ok(!traceText.includes(secret), 'client secrets and assertions must not appear in the trace')
    }
    const stateText = await readFile(join(home, 'oauth-state.json'), 'utf8')
    for (const token of issuedTokens) assert.ok(!stateText.includes(token), 'raw tokens must not appear in oauth-state.json')
    for (const proof of proofs) assert.ok(!stateText.includes(proof), 'DPoP proofs must not appear in oauth-state.json')
    for (const secret of sensitiveValues) assert.ok(!stateText.includes(secret), 'client secrets must not appear in oauth-state.json')
    const refreshState = JSON.parse(stateText) as { refreshTokens: Record<string, any> }
    const boundRefreshRecords = Object.values(refreshState.refreshTokens).filter((record) => record.dpopJkt === expectedJkt)
    assert.ok(boundRefreshRecords.length > 0, 'refresh records must keep the DPoP jkt binding')
  } finally {
    for (const key of envKeys) {
      const value = saved.get(key)
      if (value === undefined) delete process.env[key]
      else process.env[key] = value
    }
    await replicaA?.kill().catch(() => null)
    await replicaB?.kill().catch(() => null)
    await stopBackground?.()
    server.closeAllConnections?.()
    await new Promise<void>((resolve) => server.close(() => resolve()))
    await metadata.close()
    await rm(home, { recursive: true, force: true })
  }
}

async function runAuthExtensionSuite(): Promise<void> {
  // R267 / T61: DPoP opt-in evidence and WIF/unknown assertion rejection (no silent fallback).
  const home = join('/tmp', `oauth-auth-ext-${Date.now()}-${Math.random().toString(16).slice(2)}`)
  const workspace = join(home, 'workspace')
  await mkdir(workspace, { recursive: true })
  const envKeys = [
    'AGENT_ENV_OAUTH_DPOP_ENABLED',
    'AGENT_ENV_OAUTH_DPOP_REQUIRED',
    'AGENT_ENV_OAUTH_IDJAG_ENABLED',
    'AGENT_ENV_OAUTH_IDJAG_ISSUERS',
    'AGENT_ENV_OAUTH_REFRESH_ENABLED',
    'AGENT_ENV_OAUTH_CLIENT_CREDENTIALS_ENABLED',
  ]
  const saved = new Map(envKeys.map((key) => [key, process.env[key]]))
  const { createMcpAioApp } = await import('../server.js')
  const { app, stopBackground } = await createMcpAioApp(testConfig(home, workspace), { disableScheduler: true })
  const server = app.listen(0, '127.0.0.1')
  await new Promise<void>((resolve) => server.once('listening', () => resolve()))
  const address = server.address()
  if (!address || typeof address !== 'object') throw new Error('the app did not bind a port')
  const base = `http://127.0.0.1:${address.port}`
  try {
    for (const key of envKeys) delete process.env[key]
    const passcode = 'auth-ext-suite-passcode'
    const adminSession = await claimOn(base, passcode)
    const redirectUri = 'https://ext.example/cb'
    const client = await registerOn(base, 'Auth Extension Evidence Client', [redirectUri])
    const clientId = client.client_id
    const metadata = async () =>
      (await (await fetch(`${base}/.well-known/oauth-authorization-server`)).json()) as Record<string, any>
    const tokenReq = async (body: Record<string, string>, headers: Record<string, string> = {}) => {
      const res = await fetch(`${base}/token`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded', ...headers },
        body: new URLSearchParams(body).toString(),
      })
      const text = await res.text()
      let json: Record<string, any> = {}
      try {
        json = JSON.parse(text) as Record<string, any>
      } catch {
        // Keep raw text for leak assertions.
      }
      return { res, text, json }
    }
    const tokenCount = async (): Promise<number> => {
      const res = await fetch(`${base}/api/access`, { headers: { Authorization: `Bearer ${adminSession}` } })
      assert.equal(res.status, 200)
      return ((await res.json()) as { tokens: unknown[] }).tokens.length
    }
    const authorizeCode = async (label: string): Promise<{ code: string; verifier: string }> => {
      const pkce = makePkce()
      const auth = await startAuthorize(base, {
        response_type: 'code',
        client_id: clientId,
        redirect_uri: redirectUri,
        scope: 'mcp:call',
        state: `state-ext-${label}`,
        code_challenge: pkce.challenge,
        code_challenge_method: 'S256',
        resource: `${base}/mcp`,
      })
      assert.equal(auth.status, 200, `${label}: authorize page`)
      const authHtml = await auth.text()
      const login = await fetch(`${base}/oauth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({ request_id: extractRequestId(authHtml), passcode, decision: 'approve' }).toString(),
        redirect: 'manual',
      })
      const callback = oauthRedirectUrl(login)
      const code = callback.searchParams.get('code')
      assert.ok(code, `${label}: approval must redirect with a code`)
      return { code: code!, verifier: pkce.verifier }
    }
    const authCodeBody = (flow: { code: string; verifier: string }) => ({
      grant_type: 'authorization_code',
      code: flow.code,
      redirect_uri: redirectUri,
      client_id: clientId,
      code_verifier: flow.verifier,
      resource: `${base}/mcp`,
    })

    // Default config: DPoP and ID-JAG/WIF stay off and the default grants do not change.
    const defaultMeta = await metadata()
    assert.equal(defaultMeta.dpop_signing_alg_values_supported, undefined, 'DPoP must stay off by default')
    assert.deepEqual(defaultMeta.grant_types_supported, ['authorization_code'], 'default grants must stay authorization_code only')
    assert.equal(defaultMeta.authorization_grant_profiles_supported, undefined, 'no grant profile by default')
    const idjagDisabled = await tokenReq({
      grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
      client_id: clientId,
      assertion: 'x.y.z',
      resource: `${base}/mcp`,
    })
    assert.equal(idjagDisabled.res.status, 400)
    assert.equal(idjagDisabled.json.error, 'unsupported_grant_type', 'WIF jwt-bearer is not accepted while disabled')
    assert.equal(idjagDisabled.json.access_token, undefined)

    // DPoP opt-in: metadata advertises asymmetric algorithms, but a proof stays optional unless required.
    process.env.AGENT_ENV_OAUTH_DPOP_ENABLED = '1'
    const dpopMeta = await metadata()
    assert.deepEqual(dpopMeta.dpop_signing_alg_values_supported, ['ES256', 'RS256', 'PS256', 'EdDSA'])
    assert.deepEqual(dpopMeta.grant_types_supported, ['authorization_code'], 'DPoP opt-in must not enable other grants')
    const bearerFlow = await authorizeCode('dpop-optional')
    const bearerToken = await tokenReq(authCodeBody(bearerFlow))
    assert.equal(bearerToken.res.status, 200, `authorization_code without DPoP must still work: ${bearerToken.text}`)
    assert.equal(bearerToken.json.token_type, 'Bearer', 'DPoP stays optional without a proof')
    const badProofFlow = await authorizeCode('dpop-bad-proof')
    const beforeBadProof = await tokenCount()
    const badProof = await tokenReq(authCodeBody(badProofFlow), { DPoP: 'not-a-dpop-proof' })
    assert.equal(badProof.res.status, 400, 'malformed DPoP proof must be rejected')
    assert.equal(badProof.json.error, 'invalid_dpop_proof')
    assert.equal(badProof.json.access_token, undefined)
    assert.equal(await tokenCount(), beforeBadProof, 'a rejected DPoP request must not issue a token')

    // ID-JAG / EMA enabled: advertised as ID-JAG only; WIF and unknown assertions are rejected, never downgraded.
    process.env.AGENT_ENV_OAUTH_IDJAG_ENABLED = '1'
    process.env.AGENT_ENV_OAUTH_IDJAG_ISSUERS = 'https://idp.example'
    const extMeta = await metadata()
    assert.ok(extMeta.grant_types_supported.includes('urn:ietf:params:oauth:grant-type:token-exchange'))
    assert.ok(extMeta.grant_types_supported.includes('urn:ietf:params:oauth:grant-type:jwt-bearer'))
    assert.deepEqual(extMeta.authorization_grant_profiles_supported, ['urn:ietf:params:oauth:grant-profile:id-jag'])
    const extMetaText = JSON.stringify(extMeta).toLowerCase()
    assert.ok(!extMetaText.includes('workload'), 'WIF must not be advertised')
    assert.ok(!extMetaText.includes('wif'), 'WIF must not be advertised')
    assert.ok(!extMetaText.includes('token-type:jwt'), 'workload assertion type must not be advertised')

    const nowSec = () => Math.floor(Date.now() / 1000)
    const rsa = generateKeyPairSync('rsa', { modulusLength: 2048 })
    const idjagLike = signJwt('RS256', rsa.privateKey, { kid: 'idjag-1' }, {
      iss: 'https://idp.example',
      sub: 'user-1',
      aud: base,
      jti: `idjag-${randomBytes(6).toString('hex')}`,
      iat: nowSec(),
      exp: nowSec() + 300,
      scope: 'mcp:call',
    })
    const wifShaped = signJwt('RS256', rsa.privateKey, { kid: 'wif-1' }, {
      iss: 'https://workload.example',
      sub: 'spiffe://workload.example/agent',
      aud: base,
      jti: `wif-${randomBytes(6).toString('hex')}`,
      iat: nowSec(),
      exp: nowSec() + 300,
      scope: 'mcp:call',
    })
    const beforeRejections = await tokenCount()
    const rejections: Array<[string, Record<string, string>, string]> = [
      [
        'WIF-shaped subject_token_type on token-exchange',
        {
          grant_type: 'urn:ietf:params:oauth:grant-type:token-exchange',
          client_id: clientId,
          subject_token: idjagLike,
          subject_token_type: 'urn:ietf:params:oauth:token-type:jwt',
          resource: `${base}/mcp`,
        },
        'invalid_request',
      ],
      [
        'unknown subject_token_type',
        {
          grant_type: 'urn:ietf:params:oauth:grant-type:token-exchange',
          client_id: clientId,
          subject_token: idjagLike,
          subject_token_type: 'urn:example:assertion-type',
          resource: `${base}/mcp`,
        },
        'invalid_request',
      ],
      [
        'unknown requested_token_type',
        {
          grant_type: 'urn:ietf:params:oauth:grant-type:token-exchange',
          client_id: clientId,
          subject_token: idjagLike,
          subject_token_type: 'urn:ietf:params:oauth:token-type:id-jag',
          requested_token_type: 'urn:example:token-type',
          resource: `${base}/mcp`,
        },
        'invalid_request',
      ],
      [
        'missing subject_token_type',
        {
          grant_type: 'urn:ietf:params:oauth:grant-type:token-exchange',
          client_id: clientId,
          subject_token: idjagLike,
          resource: `${base}/mcp`,
        },
        'invalid_request',
      ],
      [
        'WIF assertion with unknown issuer on jwt-bearer',
        {
          grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
          client_id: clientId,
          assertion: wifShaped,
          resource: `${base}/mcp`,
        },
        'invalid_grant',
      ],
      [
        'malformed assertion on jwt-bearer',
        {
          grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
          client_id: clientId,
          assertion: 'not-a-jwt',
          resource: `${base}/mcp`,
        },
        'invalid_grant',
      ],
      [
        'missing assertion on jwt-bearer',
        {
          grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
          client_id: clientId,
          resource: `${base}/mcp`,
        },
        'invalid_request',
      ],
      [
        'unknown grant_type',
        {
          grant_type: 'urn:example:grant-type',
          client_id: clientId,
          resource: `${base}/mcp`,
        },
        'unsupported_grant_type',
      ],
    ]
    for (const [label, body, expectedError] of rejections) {
      const result = await tokenReq(body)
      assert.equal(result.res.status, 400, `${label}: status (${result.text})`)
      assert.equal(result.json.error, expectedError, `${label}: error code`)
      assert.equal(result.json.access_token, undefined, `${label}: must not issue a token`)
      assert.ok(!result.text.includes('aenv_'), `${label}: response must not carry a token`)
    }
    assert.equal(await tokenCount(), beforeRejections, 'rejected WIF/unknown assertions must not issue tokens')
    console.log('PASS OAuth auth extensions: DPoP stays opt-in and WIF/unknown assertions are rejected without fallback')
  } finally {
    for (const key of envKeys) {
      const value = saved.get(key)
      if (value === undefined) delete process.env[key]
      else process.env[key] = value
    }
    await stopBackground?.()
    server.closeAllConnections?.()
    await new Promise<void>((resolve) => server.close(() => resolve()))
    await rm(home, { recursive: true, force: true })
  }
}

async function runLifecycleSuite(): Promise<void> {
  const home = join('/tmp', `oauth-lifecycle-${Date.now()}-${Math.random().toString(16).slice(2)}`)
  const workspace = join(home, 'workspace')
  await mkdir(workspace, { recursive: true })
  const envKeys = [
    'AGENT_ENV_OAUTH_ACCESS_TOKEN_TTL_SECONDS',
    'AGENT_ENV_OAUTH_REFRESH_ENABLED',
    'AGENT_ENV_OAUTH_REFRESH_TOKEN_TTL_SECONDS',
    'AGENT_ENV_OAUTH_CIMD_ENABLED',
    'AGENT_ENV_OAUTH_IDJAG_ENABLED',
    'AGENT_ENV_OAUTH_DPOP_ENABLED',
    'AGENT_ENV_OAUTH_DPOP_REQUIRED',
  ]
  const saved = new Map(envKeys.map((key) => [key, process.env[key]]))
  const { createMcpAioApp } = await import('../server.js')
  const { app, stopBackground } = await createMcpAioApp(testConfig(home, workspace), { disableScheduler: true })
  const server = app.listen(0, '127.0.0.1')
  await new Promise<void>((resolve) => server.once('listening', () => resolve()))
  const address = server.address()
  if (!address || typeof address !== 'object') throw new Error('the app did not bind a port')
  const base = `http://127.0.0.1:${address.port}`
  let replicaA: ChildReplica | null = null
  let replicaB: ChildReplica | null = null
  try {
    for (const key of envKeys) delete process.env[key]

    const tokenReq = async (body: Record<string, string>) => {
      const res = await exchange(base, body)
      const text = await res.text()
      let json: Record<string, any> = {}
      try {
        json = JSON.parse(text) as Record<string, any>
      } catch {
        // Keep the raw text for leak assertions.
      }
      return { res, text, json }
    }
    const postRevoke = async (body: Record<string, string>) => fetch(`${base}/oauth/revoke`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams(body).toString(),
      redirect: 'manual',
    })

    // (1) Defaults: refresh is off, TTL and revocation metadata are present.
    const metaRes = await fetch(`${base}/.well-known/oauth-authorization-server`)
    const meta = (await metaRes.json()) as Record<string, any>
    assert.equal(meta.revocation_endpoint, `${base}/oauth/revoke`)
    assert.deepEqual(meta.grant_types_supported, ['authorization_code'])

    const adminSession = await claimOn(base, 'lifecycle-passcode')
    const redirectUri = 'https://lifecycle.example/callback'
    const clientA = (await registerOn(base, 'Lifecycle Client A', [redirectUri])).client_id
    const clientB = (await registerOn(base, 'Lifecycle Client B', [redirectUri])).client_id
    const flow = async (clientId: string, scope = 'mcp:call') => {
      const pkce = makePkce()
      const auth = await startAuthorize(base, {
        response_type: 'code',
        client_id: clientId,
        redirect_uri: redirectUri,
        scope,
        state: `state-lifecycle-${randomBytes(4).toString('hex')}`,
        code_challenge: pkce.challenge,
        code_challenge_method: 'S256',
        resource: `${base}/mcp`,
      })
      assert.equal(auth.status, 200)
      const login = await fetch(`${base}/oauth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({ request_id: extractRequestId(await auth.text()), passcode: 'lifecycle-passcode' }).toString(),
        redirect: 'manual',
      })
      assert.equal(login.status, 303)
      const cookie = cookieFrom(login)
      const consent = await fetch(`${base}${login.headers.get('location') ?? ''}`, { headers: { Cookie: cookie } })
      assert.equal(consent.status, 200)
      const approve = await fetch(`${base}/oauth/consent`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: cookie },
        body: new URLSearchParams({ request_id: extractRequestId(await consent.text()), decision: 'approve' }).toString(),
        redirect: 'manual',
      })
      const code = oauthRedirectUrl(approve).searchParams.get('code') ?? ''
      assert.ok(code)
      const token = await tokenReq({
        grant_type: 'authorization_code',
        code,
        redirect_uri: redirectUri,
        client_id: clientId,
        code_verifier: pkce.verifier,
      })
      assert.equal(token.res.status, 200, `authorization_code exchange failed: ${token.text}`)
      return token
    }

    const defaultFlow = await flow(clientA)
    assert.match(String(defaultFlow.json.access_token), /^aenv_/)
    assert.equal(defaultFlow.json.refresh_token, undefined, 'refresh must stay off by default')
    assert.ok(
      Number(defaultFlow.json.expires_in) >= 3_598 && Number(defaultFlow.json.expires_in) <= 3_600,
      'authorization_code tokens must default to a 3600 s TTL',
    )
    const disabledRefresh = await tokenReq({
      grant_type: 'refresh_token',
      refresh_token: `rt_${randomBytes(12).toString('base64url')}`,
      client_id: clientA,
    })
    assert.equal(disabledRefresh.res.status, 400)
    assert.equal(disabledRefresh.json.error, 'unsupported_grant_type')

    // (2) Access token TTL rejects expired OAuth tokens while operator tokens are unchanged.
    process.env.AGENT_ENV_OAUTH_ACCESS_TOKEN_TTL_SECONDS = '2'
    const ttlFlow = await flow(clientA)
    const ttlAccess = String(ttlFlow.json.access_token)
    assert.ok(Number(ttlFlow.json.expires_in) >= 0 && Number(ttlFlow.json.expires_in) <= 2)
    assert.equal((await rpcToolsList(base, ttlAccess)).status, 200)
    const operatorRes = await fetch(`${base}/api/tokens`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminSession}` },
      body: JSON.stringify({ label: 'TTL Operator Token', scopes: ['mcp:call'] }),
    })
    assert.equal(operatorRes.status, 201)
    const operatorToken = String(((await operatorRes.json()) as { token?: string }).token)
    await new Promise((resolve) => setTimeout(resolve, 2_200))
    assert.equal((await rpcToolsList(base, ttlAccess)).status, 401, 'OAuth token must expire after its TTL')
    assert.equal((await rpcToolsList(base, operatorToken)).status, 200, 'operator token must not expire by OAuth TTL')
    delete process.env.AGENT_ENV_OAUTH_ACCESS_TOKEN_TTL_SECONDS

    // (3) Refresh grant: opt-in metadata, rotation, binding and family replay revocation.
    process.env.AGENT_ENV_OAUTH_REFRESH_ENABLED = '1'
    const metaRefresh = (await (await fetch(`${base}/.well-known/oauth-authorization-server`)).json()) as Record<string, any>
    assert.deepEqual(metaRefresh.grant_types_supported, ['authorization_code', 'refresh_token'])
    assert.equal(metaRefresh.revocation_endpoint, `${base}/oauth/revoke`)

    const refreshFlow = await flow(clientA)
    const access1 = String(refreshFlow.json.access_token)
    const refresh1 = String(refreshFlow.json.refresh_token)
    assert.match(refresh1, /^rt_/)
    assert.ok(refresh1.length >= 32, 'refresh token must be high entropy')
    assert.ok(Number(refreshFlow.json.expires_in) > 0)
    const stateText = await readFile(join(home, 'oauth-state.json'), 'utf8')
    const state = JSON.parse(stateText) as { refreshTokens: Record<string, any> }
    const hash1 = createHash('sha256').update(refresh1, 'utf8').digest('hex')
    assert.ok(state.refreshTokens[hash1], 'only the sha256 hash of the refresh token may be the state key')
    assert.equal(state.refreshTokens[hash1].clientId, clientA)
    assert.equal(state.refreshTokens[hash1].resource, `${base}/mcp`)
    assert.deepEqual(state.refreshTokens[hash1].scopes, ['mcp:call'])
    assert.ok(!stateText.includes(refresh1), 'raw refresh token must not be stored')
    assert.ok(!stateText.includes(access1), 'raw access token must not be stored')

    const rotated1 = await tokenReq({
      grant_type: 'refresh_token',
      refresh_token: refresh1,
      client_id: clientA,
      resource: `${base}/mcp`,
    })
    assert.equal(rotated1.res.status, 200, `refresh failed: ${rotated1.text}`)
    const access2 = String(rotated1.json.access_token)
    const refresh2 = String(rotated1.json.refresh_token)
    assert.match(access2, /^aenv_/)
    assert.match(refresh2, /^rt_/)
    assert.notEqual(access2, access1)
    assert.notEqual(refresh2, refresh1)
    assert.equal(rotated1.json.scope, 'mcp:call')
    assert.ok(Number(rotated1.json.expires_in) > 0)
    assert.equal((await rpcToolsList(base, access2)).status, 200)

    const wrongClient = await tokenReq({ grant_type: 'refresh_token', refresh_token: refresh2, client_id: clientB })
    assert.equal(wrongClient.res.status, 400)
    assert.equal(wrongClient.json.error, 'invalid_grant')
    const wrongResource = await tokenReq({
      grant_type: 'refresh_token',
      refresh_token: refresh2,
      client_id: clientA,
      resource: 'https://other.example/mcp',
    })
    assert.equal(wrongResource.res.status, 400)
    assert.equal(wrongResource.json.error, 'invalid_target')
    const emptyResource = await tokenReq({
      grant_type: 'refresh_token',
      refresh_token: refresh2,
      client_id: clientA,
      resource: '',
    })
    assert.equal(emptyResource.res.status, 400, 'a malformed resource must be invalid_target, not ignored')
    assert.equal(emptyResource.json.error, 'invalid_target')
    const wrongScope = await tokenReq({
      grant_type: 'refresh_token',
      refresh_token: refresh2,
      client_id: clientA,
      resource: `${base}/mcp`,
      scope: 'mcp:write',
    })
    assert.equal(wrongScope.res.status, 400)
    assert.equal(wrongScope.json.error, 'invalid_scope')
    const missingClient = await tokenReq({ grant_type: 'refresh_token', refresh_token: refresh2 })
    assert.equal(missingClient.res.status, 400)
    assert.equal(missingClient.json.error, 'invalid_request')

    const rotated2 = await tokenReq({
      grant_type: 'refresh_token',
      refresh_token: refresh2,
      client_id: clientA,
      resource: `${base}/mcp`,
    })
    assert.equal(rotated2.res.status, 200, 'binding rejections must not consume the active refresh token')
    const access3 = String(rotated2.json.access_token)
    const refresh3 = String(rotated2.json.refresh_token)

    const replay = await tokenReq({
      grant_type: 'refresh_token',
      refresh_token: refresh1,
      client_id: clientA,
      resource: `${base}/mcp`,
    })
    assert.equal(replay.res.status, 400)
    assert.equal(replay.json.error, 'invalid_grant')
    const afterReplay = await tokenReq({
      grant_type: 'refresh_token',
      refresh_token: refresh3,
      client_id: clientA,
      resource: `${base}/mcp`,
    })
    assert.equal(afterReplay.res.status, 400, 'replaying an old refresh token must revoke the whole family')
    assert.equal(afterReplay.json.error, 'invalid_grant')
    assert.equal((await rpcToolsList(base, access3)).status, 401, 'family revocation must revoke rotated access tokens')
    for (const response of [wrongClient, wrongResource, wrongScope, replay, afterReplay]) {
      for (const secret of [refresh1, refresh2, refresh3, access1, access2, access3]) {
        assert.ok(!response.text.includes(secret), 'token values must not leak in OAuth errors')
      }
    }

    // (4) RFC 7009 revocation: refresh, access token, unknown token and client binding.
    const revokeFlow = await flow(clientA)
    const revokeAccess = String(revokeFlow.json.access_token)
    const revokeRefresh = String(revokeFlow.json.refresh_token)
    const wrongRevokeClient = await postRevoke({ token: revokeRefresh, client_id: clientB })
    assert.equal(wrongRevokeClient.status, 200, 'revocation is always 200 even for a mismatched client')
    assert.equal((await rpcToolsList(base, revokeAccess)).status, 200, 'mismatched client must not revoke the token')
    const unknownRevoke = await postRevoke({ token: `rt_${randomBytes(12).toString('base64url')}`, client_id: clientA })
    assert.equal(unknownRevoke.status, 200, 'unknown token must return 200')
    const missingRevoke = await postRevoke({ client_id: clientA })
    assert.equal(missingRevoke.status, 400)
    assert.equal(((await missingRevoke.json()) as { error?: string }).error, 'invalid_request')
    const revokeRefreshRes = await postRevoke({ token: revokeRefresh, client_id: clientA })
    assert.equal(revokeRefreshRes.status, 200)
    assert.equal(revokeRefreshRes.headers.get('cache-control'), 'no-store')
    const revokedRefreshUse = await tokenReq({ grant_type: 'refresh_token', refresh_token: revokeRefresh, client_id: clientA })
    assert.equal(revokedRefreshUse.res.status, 400)
    assert.equal(revokedRefreshUse.json.error, 'invalid_grant')
    assert.equal((await rpcToolsList(base, revokeAccess)).status, 401, 'revoking refresh must revoke access tokens in the family')
    assert.ok(!revokedRefreshUse.text.includes(revokeRefresh))
    assert.ok(!revokedRefreshUse.text.includes(revokeAccess))

    const accessRevokeFlow = await flow(clientA)
    const accessRevokeAccess = String(accessRevokeFlow.json.access_token)
    const accessRevokeRefresh = String(accessRevokeFlow.json.refresh_token)
    const wrongAccessRevoke = await postRevoke({ token: accessRevokeAccess, client_id: clientB })
    assert.equal(wrongAccessRevoke.status, 200)
    assert.equal((await rpcToolsList(base, accessRevokeAccess)).status, 200, 'mismatched client must not revoke an access token')
    const accessRevokeRes = await postRevoke({ token: accessRevokeAccess, client_id: clientA })
    assert.equal(accessRevokeRes.status, 200)
    assert.equal((await rpcToolsList(base, accessRevokeAccess)).status, 401, 'RFC 7009 must revoke access tokens')
    const afterAccessRevoke = await tokenReq({
      grant_type: 'refresh_token',
      refresh_token: accessRevokeRefresh,
      client_id: clientA,
    })
    assert.equal(afterAccessRevoke.res.status, 400, 'revoking access token must revoke its refresh family')

    // TokenStore revocation and console logout also invalidate refresh families.
    const storeFlow = await flow(clientA)
    const storeAccess = String(storeFlow.json.access_token)
    const storeRefresh = String(storeFlow.json.refresh_token)
    const accessList = await fetch(`${base}/api/access`, { headers: { Authorization: `Bearer ${adminSession}` } })
    assert.equal(accessList.status, 200)
    const tokens = ((await accessList.json()) as { tokens: Array<{ id: string; prefix: string }> }).tokens
    const storeRecord = tokens.find((record) => storeAccess.startsWith(record.prefix))
    assert.ok(storeRecord, 'OAuth access token must be listed in TokenStore')
    const deleteRes = await fetch(`${base}/api/tokens/${storeRecord!.id}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${adminSession}` },
    })
    assert.equal(deleteRes.status, 200)
    assert.equal((await rpcToolsList(base, storeAccess)).status, 401)
    const afterStoreRevoke = await tokenReq({ grant_type: 'refresh_token', refresh_token: storeRefresh, client_id: clientA })
    assert.equal(afterStoreRevoke.res.status, 400, 'TokenStore revoke must invalidate the refresh family')

    const logoutFlow = await flow(clientA)
    const logoutAccess = String(logoutFlow.json.access_token)
    const logoutRefresh = String(logoutFlow.json.refresh_token)
    const loginRes = await fetch(`${base}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ credential: logoutAccess }),
    })
    assert.equal(loginRes.status, 200)
    const consoleSession = String(((await loginRes.json()) as { sessionToken?: string }).sessionToken)
    const logoutRes = await fetch(`${base}/api/auth/logout`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${consoleSession}` },
    })
    assert.equal(logoutRes.status, 200)
    const afterLogout = await tokenReq({ grant_type: 'refresh_token', refresh_token: logoutRefresh, client_id: clientA })
    assert.equal(afterLogout.res.status, 400, 'console logout must invalidate the refresh family')

    // Audit/trace must not contain refresh or access tokens.
    const tracePath = join(home, 'traces', 'events.jsonl')
    let traceText = ''
    try {
      traceText = await readFile(tracePath, 'utf8')
    } catch {
      traceText = ''
    }
    for (const secret of [refresh1, refresh2, refresh3, access1, access2, access3, revokeRefresh, storeRefresh, logoutRefresh]) {
      assert.ok(!traceText.includes(secret), 'token values must not appear in audit traces')
    }
    await stopBackground()
    server.closeAllConnections?.()
    await new Promise<void>((resolve) => server.close(() => resolve()))

    // (5) Two replica processes on one AGENT_ENV_HOME: cross-replica rotation, replay and race.
    const replicaHome = join(home, 'replica-home')
    await mkdir(replicaHome, { recursive: true })
    replicaA = await startReplica(replicaHome, workspace, 'lifecycle-replica-A')
    replicaB = await startReplica(replicaHome, workspace, 'lifecycle-replica-B')
    const replicaRedirect = 'https://lifecycle-replica.example/callback'
    const replicaClient = (await registerOn(replicaA.base, 'Lifecycle Replica Client', [replicaRedirect])).client_id
    await claimOn(replicaA.base, 'lifecycle-replica-passcode')
    const replicaFlow = async (stateLabel: string) => {
      const pkce = makePkce()
      const auth = await startAuthorize(replicaA!.base, {
        response_type: 'code',
        client_id: replicaClient,
        redirect_uri: replicaRedirect,
        scope: 'mcp:call',
        state: `state-lifecycle-replica-${stateLabel}`,
        code_challenge: pkce.challenge,
        code_challenge_method: 'S256',
        resource: `${replicaA!.base}/mcp`,
      })
      assert.equal(auth.status, 200)
      const login = await fetch(`${replicaA!.base}/oauth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({ request_id: extractRequestId(await auth.text()), passcode: 'lifecycle-replica-passcode' }).toString(),
        redirect: 'manual',
      })
      assert.equal(login.status, 303)
      const cookie = cookieFrom(login)
      const consentRes = await fetch(`${replicaA!.base}${login.headers.get('location') ?? ''}`, { headers: { Cookie: cookie } })
      assert.equal(consentRes.status, 200)
      const approve = await fetch(`${replicaA!.base}/oauth/consent`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: cookie },
        body: new URLSearchParams({ request_id: extractRequestId(await consentRes.text()), decision: 'approve' }).toString(),
        redirect: 'manual',
      })
      const code = oauthRedirectUrl(approve).searchParams.get('code') ?? ''
      const tokenRes = await exchange(replicaA!.base, {
        grant_type: 'authorization_code',
        code,
        redirect_uri: replicaRedirect,
        client_id: replicaClient,
        code_verifier: pkce.verifier,
      })
      assert.equal(tokenRes.status, 200)
      const body = (await tokenRes.json()) as Record<string, any>
      return { access: String(body.access_token), refresh: String(body.refresh_token) }
    }
    const refreshOn = async (replica: ChildReplica, refresh: string) => {
      const res = await exchange(replica.base, {
        grant_type: 'refresh_token',
        refresh_token: refresh,
        client_id: replicaClient,
        resource: `${replicaA!.base}/mcp`,
      })
      const text = await res.text()
      let json: Record<string, any> = {}
      try {
        json = JSON.parse(text) as Record<string, any>
      } catch {
        // Keep raw text for leak checks.
      }
      return { res, text, json }
    }

    const cross = await replicaFlow('cross')
    const crossRefresh = await refreshOn(replicaB, cross.refresh)
    assert.equal(crossRefresh.res.status, 200, `cross-replica refresh failed: ${crossRefresh.text}`)
    const crossAccess2 = String(crossRefresh.json.access_token)
    const crossRefresh2 = String(crossRefresh.json.refresh_token)
    assert.notEqual(crossRefresh2, cross.refresh)
    assert.equal((await rpcToolsList(replicaB.base, crossAccess2)).status, 200)
    const crossReplay = await refreshOn(replicaA, cross.refresh)
    assert.equal(crossReplay.res.status, 400)
    assert.equal(crossReplay.json.error, 'invalid_grant')
    const crossAfterReplay = await refreshOn(replicaB, crossRefresh2)
    assert.equal(crossAfterReplay.res.status, 400, 'replay detected on one replica must revoke the family for both')
    assert.equal((await rpcToolsList(replicaB.base, crossAccess2)).status, 401)
    for (const response of [crossReplay, crossAfterReplay]) {
      for (const secret of [cross.access, cross.refresh, crossAccess2, crossRefresh2]) {
        assert.ok(!response.text.includes(secret), 'replica errors must not leak tokens')
      }
    }

    const race = await replicaFlow('race')
    const [raceA, raceB] = await Promise.all([refreshOn(replicaA, race.refresh), refreshOn(replicaB, race.refresh)])
    assert.deepEqual([raceA.res.status, raceB.res.status].sort(), [200, 400], 'one concurrent refresh must rotate and the other must be rejected')
    const raceSuccess = raceA.res.status === 200 ? raceA : raceB
    const raceFailure = raceA.res.status === 400 ? raceA : raceB
    assert.equal(raceFailure.json.error, 'invalid_grant')
    const raceRefresh2 = String(raceSuccess.json.refresh_token)
    const raceAccess2 = String(raceSuccess.json.access_token)
    const raceAfter = await refreshOn(replicaB, raceRefresh2)
    assert.equal(raceAfter.res.status, 400, 'concurrent replay must revoke the rotated family too')
    assert.equal((await rpcToolsList(replicaA.base, raceAccess2)).status, 401)

    console.log('PASS OAuth token lifecycle: access TTL, opt-in refresh rotation/replay, client/resource/scope binding, RFC 7009 revoke, console logout, two replicas')
  } finally {
    for (const key of envKeys) {
      const value = saved.get(key)
      if (value === undefined) delete process.env[key]
      else process.env[key] = value
    }
    await replicaA?.kill().catch(() => null)
    await replicaB?.kill().catch(() => null)
    await stopBackground().catch(() => null)
    server.closeAllConnections?.()
    await new Promise<void>((resolve) => server.close(() => resolve())).catch(() => null)
    await rm(home, { recursive: true, force: true })
  }
}

async function runClientCredentialsSuite(): Promise<void> {
  const home = join('/tmp', `oauth-cc-${Date.now()}-${Math.random().toString(16).slice(2)}`)
  const workspace = join(home, 'workspace')
  await mkdir(workspace, { recursive: true })
  const envKeys = [
    'AGENT_ENV_OAUTH_CLIENT_CREDENTIALS_ENABLED',
    'AGENT_ENV_OAUTH_ACCESS_TOKEN_TTL_SECONDS',
    'AGENT_ENV_OAUTH_CIMD_ENABLED',
    'AGENT_ENV_OAUTH_IDJAG_ENABLED',
    'AGENT_ENV_OAUTH_DPOP_ENABLED',
    'AGENT_ENV_OAUTH_DPOP_REQUIRED',
    'AGENT_ENV_OAUTH_REFRESH_ENABLED',
  ]
  const saved = new Map(envKeys.map((key) => [key, process.env[key]]))
  const { createMcpAioApp } = await import('../server.js')
  const { app, stopBackground } = await createMcpAioApp(testConfig(home, workspace), { disableScheduler: true })
  const server = app.listen(0, '127.0.0.1')
  await new Promise<void>((resolve) => server.once('listening', () => resolve()))
  const address = server.address()
  if (!address || typeof address !== 'object') throw new Error('the app did not bind a port')
  const base = `http://127.0.0.1:${address.port}`
  let replicaA: ChildReplica | null = null
  let replicaB: ChildReplica | null = null
  try {
    for (const key of envKeys) delete process.env[key]

    const hashOf = (value: string) => createHash('sha256').update(value, 'utf8').digest('hex')
    const secretBasic = `basic-${randomBytes(12).toString('hex')}`
    const secretPost = `post-${randomBytes(12).toString('hex')}`
    const secretDefault = `default-${randomBytes(12).toString('hex')}`
    const secretDisabled = `disabled-${randomBytes(12).toString('hex')}`
    const secretAdmin = `admin-${randomBytes(12).toString('hex')}`
    const ecKey = generateKeyPairSync('ec', { namedCurve: 'P-256' })
    const ecJwk = {
      ...(ecKey.publicKey.export({ format: 'jwk' }) as Record<string, unknown>),
      kid: 'cc-ec-1',
      use: 'sig',
      alg: 'ES256',
    }
    const rsaKey = generateKeyPairSync('rsa', { modulusLength: 2048 })
    const rsaJwk = {
      ...(rsaKey.publicKey.export({ format: 'jwk' }) as Record<string, unknown>),
      kid: 'cc-rsa-1',
      use: 'sig',
      alg: 'RS256',
    }
    const otherEcKey = generateKeyPairSync('ec', { namedCurve: 'P-256' })
    const clientRecords = [
      {
        client_id: 'svc_basic',
        client_name: 'CI Basic Client',
        token_endpoint_auth_method: 'client_secret_basic',
        client_secret_hash: hashOf(secretBasic),
        scopes: ['mcp:call'],
        enabled: true,
        resource: `${base}/mcp`,
      },
      {
        client_id: 'svc_post',
        client_name: 'CI Post Client',
        token_endpoint_auth_method: 'client_secret_post',
        client_secret_hash: hashOf(secretPost),
        scopes: ['mcp:call', 'mcp:write'],
        enabled: true,
      },
      {
        client_id: 'svc_default',
        client_secret_hash: hashOf(secretDefault),
        enabled: true,
      },
      {
        client_id: 'svc_disabled',
        client_name: 'Disabled Machine Client',
        token_endpoint_auth_method: 'client_secret_post',
        client_secret_hash: hashOf(secretDisabled),
        scopes: ['mcp:call'],
        enabled: false,
      },
      {
        client_id: 'svc_admin',
        client_name: 'Explicit Admin Client',
        token_endpoint_auth_method: 'client_secret_post',
        client_secret_hash: hashOf(secretAdmin),
        scopes: ['mcp:call', 'admin'],
        enabled: true,
      },
      {
        client_id: 'svc_ec',
        client_name: 'EC JWT Client',
        token_endpoint_auth_method: 'private_key_jwt',
        scopes: ['mcp:call'],
        enabled: true,
        jwks: { keys: [ecJwk] },
      },
      {
        client_id: 'svc_rsa',
        client_name: 'RSA JWT Client',
        token_endpoint_auth_method: 'private_key_jwt',
        scopes: ['mcp:call'],
        enabled: true,
        jwks: { keys: [rsaJwk] },
      },
    ]
    await writeFile(
      join(home, 'oauth-clients.json'),
      `${JSON.stringify({ schemaVersion: 1, version: 1, clients: clientRecords }, null, 2)}\n`,
      { mode: 0o600 },
    )

    const ccReq = async (
      urlBase: string,
      body: Record<string, string>,
      opts: { basic?: { id: string; secret: string } } = {},
    ) => {
      const headers: Record<string, string> = { 'Content-Type': 'application/x-www-form-urlencoded' }
      if (opts.basic) {
        headers.Authorization = `Basic ${Buffer.from(`${opts.basic.id}:${opts.basic.secret}`, 'utf8').toString('base64')}`
      }
      const res = await fetch(`${urlBase}/token`, {
        method: 'POST',
        headers,
        body: new URLSearchParams(body).toString(),
      })
      const text = await res.text()
      let json: Record<string, any> = {}
      try {
        json = JSON.parse(text) as Record<string, any>
      } catch {
        // Keep raw text for leak assertions.
      }
      return { res, text, json }
    }
    const errorResponses: Array<{ text: string }> = []
    const expectError = async (
      promise: Promise<{ res: Response; text: string; json: Record<string, any> }>,
      status: number,
      error: string,
    ) => {
      const out = await promise
      assert.equal(out.res.status, status, `expected ${status} ${error}, got ${out.res.status}: ${out.text}`)
      assert.equal(out.json.error, error)
      errorResponses.push({ text: out.text })
      return out
    }

    // (1) Flag off: metadata and /token stay unchanged.
    const offMeta = (await (await fetch(`${base}/.well-known/oauth-authorization-server`)).json()) as Record<string, any>
    assert.equal(offMeta.revocation_endpoint, `${base}/oauth/revoke`)
    assert.deepEqual(offMeta.grant_types_supported, ['authorization_code'])
    assert.deepEqual(offMeta.token_endpoint_auth_methods_supported, ['none'])
    assert.equal(
      'token_endpoint_auth_signing_alg_values_supported' in offMeta,
      false,
      'R185: no signing algorithm list while the grant is off',
    )
    const offCard = (await (await fetch(`${base}/server-card`)).json()) as Record<string, any>
    assert.equal(
      'io.modelcontextprotocol/oauth-client-credentials' in offCard.remotes[0].extensionsInfo,
      false,
      'R185: server card must not advertise client_credentials while the grant is off',
    )
    await expectError(
      ccReq(base, { grant_type: 'client_credentials', resource: `${base}/mcp` }, { basic: { id: 'svc_basic', secret: secretBasic } }),
      400,
      'unsupported_grant_type',
    )

    // (2) Flag on: metadata advertises client_credentials and all auth methods.
    process.env.AGENT_ENV_OAUTH_CLIENT_CREDENTIALS_ENABLED = '1'
    const onMeta = (await (await fetch(`${base}/.well-known/oauth-authorization-server`)).json()) as Record<string, any>
    assert.deepEqual(onMeta.grant_types_supported, ['authorization_code', 'client_credentials'])
    assert.deepEqual(onMeta.token_endpoint_auth_methods_supported, [
      'none',
      'client_secret_basic',
      'client_secret_post',
      'private_key_jwt',
    ])
    assert.deepEqual(
      onMeta.token_endpoint_auth_signing_alg_values_supported,
      ['ES256', 'RS256'],
      'R185: metadata must list exactly the private_key_jwt signing algorithms',
    )

    // (3) client_secret_basic success: scoped token, TTL, no refresh token, usable on /mcp.
    const basicToken = await ccReq(
      base,
      { grant_type: 'client_credentials', resource: `${base}/mcp` },
      { basic: { id: 'svc_basic', secret: secretBasic } },
    )
    assert.equal(basicToken.res.status, 200, `basic client_credentials failed: ${basicToken.text}`)
    assert.equal(basicToken.res.headers.get('cache-control'), 'no-store')
    assert.equal(basicToken.json.token_type, 'Bearer')
    assert.match(String(basicToken.json.access_token), /^aenv_/)
    assert.equal(basicToken.json.scope, 'mcp:call')
    assert.equal(basicToken.json.refresh_token, undefined)
    assert.ok(Number(basicToken.json.expires_in) > 0 && Number(basicToken.json.expires_in) <= 3_600)
    const basicAccess = String(basicToken.json.access_token)
    assert.equal((await rpcToolsList(base, basicAccess)).status, 200, 'client_credentials token must open /mcp')

    // R185: while the grant is on, server/discover and the Server Card advertise
    // the oauth-client-credentials extension with an empty capability object.
    const enabledDiscover = await rpcDiscover(base, basicAccess)
    assert.equal(enabledDiscover.status, 200, 'server/discover must answer for a client_credentials token')
    const enabledExtensions = enabledDiscover.payload.result?.capabilities?.extensions as Record<string, any>
    assert.deepEqual(enabledExtensions?.['io.modelcontextprotocol/oauth-client-credentials'], {})
    const enabledCard = (await (await fetch(`${base}/server-card`)).json()) as Record<string, any>
    assert.deepEqual(
      enabledCard.remotes[0].extensionsInfo,
      enabledExtensions,
      'R185: enabled Server Card extensionsInfo must equal server/discover',
    )
    assert.deepEqual(enabledCard.remotes[0].extensionsInfo['io.modelcontextprotocol/oauth-client-credentials'], {})

    const adminSession = await claimOn(base, 'cc-flow-passcode')
    const accessList = await fetch(`${base}/api/access`, { headers: { Authorization: `Bearer ${adminSession}` } })
    assert.equal(accessList.status, 200)
    const accessTokens = ((await accessList.json()) as { tokens: Array<{ id: string; label: string; prefix: string; scopes: string[] }> }).tokens
    const basicRecord = accessTokens.find((record) => basicAccess.startsWith(record.prefix))
    assert.ok(basicRecord, 'client_credentials token must be an ordinary TokenStore record')
    assert.equal(basicRecord!.label, 'client_credentials:svc_basic')
    assert.deepEqual(basicRecord!.scopes, ['mcp:call'])

    // (4) client_secret_post, scope narrowing and default narrow scope.
    const postToken = await ccReq(base, {
      grant_type: 'client_credentials',
      client_id: 'svc_post',
      client_secret: secretPost,
      resource: `${base}/mcp`,
      scope: 'mcp:call',
    })
    assert.equal(postToken.res.status, 200, `post client_credentials failed: ${postToken.text}`)
    assert.equal(postToken.json.scope, 'mcp:call', 'requested scope must narrow the client scopes')
    await expectError(
      ccReq(base, {
        grant_type: 'client_credentials',
        client_id: 'svc_post',
        client_secret: secretPost,
        resource: `${base}/mcp`,
        scope: 'admin',
      }),
      400,
      'invalid_scope',
    )
    const defaultToken = await ccReq(base, {
      grant_type: 'client_credentials',
      client_id: 'svc_default',
      client_secret: secretDefault,
      resource: `${base}/mcp`,
    })
    assert.equal(defaultToken.res.status, 200, `default client failed: ${defaultToken.text}`)
    assert.equal(defaultToken.json.scope, 'mcp:call', 'missing scopes must default to the narrow mcp:call scope')
    await expectError(
      ccReq(base, {
        grant_type: 'client_credentials',
        client_id: 'svc_default',
        client_secret: secretDefault,
        resource: `${base}/mcp`,
        scope: 'admin',
      }),
      400,
      'invalid_scope',
    )
    const explicitAdmin = await ccReq(base, {
      grant_type: 'client_credentials',
      client_id: 'svc_admin',
      client_secret: secretAdmin,
      resource: `${base}/mcp`,
      scope: 'admin',
    })
    assert.equal(explicitAdmin.res.status, 200, 'admin must work only for an entry that explicitly lists it')
    assert.equal(explicitAdmin.json.scope, 'admin')

    // (5) Wrong secret, disabled client, unknown client, missing auth and wrong resource.
    const wrongBasic = await expectError(
      ccReq(base, { grant_type: 'client_credentials', resource: `${base}/mcp` }, { basic: { id: 'svc_basic', secret: 'wrong-secret' } }),
      401,
      'invalid_client',
    )
    assert.match(String(wrongBasic.json.error_description), /client authentication failed/i)
    await expectError(
      ccReq(base, {
        grant_type: 'client_credentials',
        client_id: 'svc_post',
        client_secret: 'wrong-secret',
        resource: `${base}/mcp`,
      }),
      401,
      'invalid_client',
    )
    await expectError(
      ccReq(base, {
        grant_type: 'client_credentials',
        client_id: 'svc_disabled',
        client_secret: secretDisabled,
        resource: `${base}/mcp`,
      }),
      401,
      'invalid_client',
    )
    await expectError(
      ccReq(base, {
        grant_type: 'client_credentials',
        client_id: 'svc_missing',
        client_secret: 'whatever',
        resource: `${base}/mcp`,
      }),
      401,
      'invalid_client',
    )
    await expectError(ccReq(base, { grant_type: 'client_credentials' }), 401, 'invalid_client')
    await expectError(
      ccReq(
        base,
        { grant_type: 'client_credentials', resource: 'https://wrong.example/mcp' },
        { basic: { id: 'svc_basic', secret: secretBasic } },
      ),
      400,
      'invalid_target',
    )
    await expectError(
      ccReq(
        base,
        { grant_type: 'client_credentials', resource: `${base}/mcp/other` },
        { basic: { id: 'svc_basic', secret: secretBasic } },
      ),
      400,
      'invalid_target',
    )
    await expectError(
      ccReq(
        base,
        { grant_type: 'client_credentials', resource: '' },
        { basic: { id: 'svc_basic', secret: secretBasic } },
      ),
      400,
      'invalid_target',
    )

    // (6) TTL from AGENT_ENV_OAUTH_ACCESS_TOKEN_TTL_SECONDS applies to client_credentials tokens.
    process.env.AGENT_ENV_OAUTH_ACCESS_TOKEN_TTL_SECONDS = '2'
    const ttlToken = await ccReq(
      base,
      { grant_type: 'client_credentials', resource: `${base}/mcp` },
      { basic: { id: 'svc_basic', secret: secretBasic } },
    )
    assert.equal(ttlToken.res.status, 200)
    assert.ok(Number(ttlToken.json.expires_in) >= 0 && Number(ttlToken.json.expires_in) <= 2)
    const ttlAccess = String(ttlToken.json.access_token)
    assert.equal((await rpcToolsList(base, ttlAccess)).status, 200)
    await new Promise((resolve) => setTimeout(resolve, 2_200))
    assert.equal((await rpcToolsList(base, ttlAccess)).status, 401, 'client_credentials token must expire after TTL')
    delete process.env.AGENT_ENV_OAUTH_ACCESS_TOKEN_TTL_SECONDS

    // (7) private_key_jwt: ES256, RS256, replay, wrong aud/iss/exp/alg/key.
    const assertionType = 'urn:ietf:params:oauth:client-assertion-type:jwt-bearer'
    const nowSec = () => Math.floor(Date.now() / 1000)
    const makeAssertion = (
      alg: 'ES256' | 'RS256' | 'none',
      key: KeyObject | string,
      kid: string,
      clientId: string,
      overrides: Record<string, unknown> = {},
    ) =>
      signJwt(alg, key, { kid }, {
        iss: clientId,
        sub: clientId,
        aud: base,
        jti: `jti-${randomBytes(8).toString('hex')}`,
        iat: nowSec(),
        exp: nowSec() + 300,
        ...overrides,
      })
    const ecAssertion = makeAssertion('ES256', ecKey.privateKey, 'cc-ec-1', 'svc_ec')
    const ecToken = await ccReq(base, {
      grant_type: 'client_credentials',
      client_id: 'svc_ec',
      client_assertion_type: assertionType,
      client_assertion: ecAssertion,
      resource: `${base}/mcp`,
    })
    assert.equal(ecToken.res.status, 200, `ES256 private_key_jwt failed: ${ecToken.text}`)
    assert.equal(ecToken.json.scope, 'mcp:call')
    assert.equal((await rpcToolsList(base, String(ecToken.json.access_token))).status, 200)
    await expectError(
      ccReq(base, {
        grant_type: 'client_credentials',
        client_id: 'svc_ec',
        client_assertion_type: assertionType,
        client_assertion: ecAssertion,
        resource: `${base}/mcp`,
      }),
      401,
      'invalid_client',
    )
    const rsaAssertion = makeAssertion('RS256', rsaKey.privateKey, 'cc-rsa-1', 'svc_rsa')
    const rsaToken = await ccReq(base, {
      grant_type: 'client_credentials',
      client_assertion_type: assertionType,
      client_assertion: rsaAssertion,
      resource: `${base}/mcp`,
    })
    assert.equal(rsaToken.res.status, 200, `RS256 private_key_jwt without client_id failed: ${rsaToken.text}`)
    assert.equal(rsaToken.json.scope, 'mcp:call')
    assert.equal(rsaToken.json.refresh_token, undefined)
    const badAssertions = [
      makeAssertion('ES256', ecKey.privateKey, 'cc-ec-1', 'svc_ec', { aud: 'https://wrong.example' }),
      makeAssertion('ES256', ecKey.privateKey, 'cc-ec-1', 'svc_ec', { iss: 'svc_other' }),
      makeAssertion('ES256', ecKey.privateKey, 'cc-ec-1', 'svc_ec', { sub: 'svc_other' }),
      makeAssertion('ES256', ecKey.privateKey, 'cc-ec-1', 'svc_ec', { exp: nowSec() - 10 }),
      makeAssertion('none', '', 'cc-ec-1', 'svc_ec'),
      makeAssertion('ES256', otherEcKey.privateKey, 'cc-ec-1', 'svc_ec'),
    ]
    for (const assertion of badAssertions) {
      await expectError(
        ccReq(base, {
          grant_type: 'client_credentials',
          client_id: 'svc_ec',
          client_assertion_type: assertionType,
          client_assertion: assertion,
          resource: `${base}/mcp`,
        }),
        401,
        'invalid_client',
      )
    }

    // (8) Revocation through /oauth/revoke and through the console TokenStore API.
    const revokeFlowToken = await ccReq(base, {
      grant_type: 'client_credentials',
      client_id: 'svc_post',
      client_secret: secretPost,
      resource: `${base}/mcp`,
    })
    assert.equal(revokeFlowToken.res.status, 200)
    const revokeAccess = String(revokeFlowToken.json.access_token)
    const revokeRes = await fetch(`${base}/oauth/revoke`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ token: revokeAccess, client_id: 'svc_post', client_secret: secretPost }).toString(),
    })
    assert.equal(revokeRes.status, 200)
    assert.equal((await rpcToolsList(base, revokeAccess)).status, 401, '/oauth/revoke must revoke a client_credentials token')
    const consoleToken = await ccReq(base, {
      grant_type: 'client_credentials',
      client_id: 'svc_post',
      client_secret: secretPost,
      resource: `${base}/mcp`,
    })
    assert.equal(consoleToken.res.status, 200)
    const consoleAccess = String(consoleToken.json.access_token)
    const refreshedList = await fetch(`${base}/api/access`, { headers: { Authorization: `Bearer ${adminSession}` } })
    assert.equal(refreshedList.status, 200)
    const records = ((await refreshedList.json()) as { tokens: Array<{ id: string; prefix: string }> }).tokens
    const consoleRecord = records.find((record) => consoleAccess.startsWith(record.prefix))
    assert.ok(consoleRecord, 'client_credentials token must appear in the console token list')
    const consoleDelete = await fetch(`${base}/api/tokens/${consoleRecord!.id}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${adminSession}` },
    })
    assert.equal(consoleDelete.status, 200)
    assert.equal((await rpcToolsList(base, consoleAccess)).status, 401, 'console revocation must revoke a client_credentials token')

    // R176 (L6): /oauth/revoke authenticates confidential clients, binds an
    // access token to its issuing client and is rate-limited.
    const postRevokeForm = async (body: Record<string, string>, headers: Record<string, string> = {}) =>
      fetch(`${base}/oauth/revoke`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded', ...headers },
        body: new URLSearchParams(body).toString(),
      })
    const basicAuthHeader = (id: string, secret: string) =>
      `Basic ${Buffer.from(`${id}:${secret}`, 'utf8').toString('base64')}`
    const issueForSvcPost = async () => {
      const issued = await ccReq(base, {
        grant_type: 'client_credentials',
        client_id: 'svc_post',
        client_secret: secretPost,
        resource: `${base}/mcp`,
      })
      assert.equal(issued.res.status, 200, `R176 svc_post issue failed: ${issued.text}`)
      return String(issued.json.access_token)
    }
    const r176TokenA = await issueForSvcPost()
    const r176BasicRes = await ccReq(
      base,
      { grant_type: 'client_credentials', resource: `${base}/mcp` },
      { basic: { id: 'svc_basic', secret: secretBasic } },
    )
    assert.equal(r176BasicRes.res.status, 200, `R176 svc_basic issue failed: ${r176BasicRes.text}`)
    const r176TokenB = String(r176BasicRes.json.access_token)

    // Confidential clients: missing or wrong secret, missing or foreign assertion.
    const missingSecret = await postRevokeForm({ token: r176TokenA, client_id: 'svc_post' })
    assert.equal(missingSecret.status, 401, 'client_secret_post without client_secret must get 401')
    assert.equal(((await missingSecret.json()) as { error?: string }).error, 'invalid_client')
    const wrongSecret = await postRevokeForm({ token: r176TokenA, client_id: 'svc_post', client_secret: 'wrong-secret' })
    assert.equal(wrongSecret.status, 401, 'client_secret_post with a wrong secret must get 401')
    assert.equal(((await wrongSecret.json()) as { error?: string }).error, 'invalid_client')
    const wrongBasicRevoke = await postRevokeForm(
      { token: r176TokenB, client_id: 'svc_basic' },
      { Authorization: basicAuthHeader('svc_basic', 'wrong-secret') },
    )
    assert.equal(wrongBasicRevoke.status, 401, 'client_secret_basic with a wrong secret must get 401')
    const missingAssertion = await postRevokeForm({ token: r176TokenA, client_id: 'svc_ec' })
    assert.equal(missingAssertion.status, 401, 'private_key_jwt without an assertion must get 401')
    assert.equal(((await missingAssertion.json()) as { error?: string }).error, 'invalid_client')
    const foreignAssertion = signJwt('ES256', ecKey.privateKey, { kid: 'cc-ec-1' }, {
      iss: 'svc_rsa',
      sub: 'svc_rsa',
      aud: base,
      jti: `r176-foreign-${randomBytes(8).toString('hex')}`,
      iat: nowSec(),
      exp: nowSec() + 300,
    })
    const foreignAssertionRes = await postRevokeForm({
      token: r176TokenA,
      client_id: 'svc_rsa',
      client_assertion_type: assertionType,
      client_assertion: foreignAssertion,
    })
    assert.equal(foreignAssertionRes.status, 401, 'private_key_jwt signed by another client must get 401')
    assert.equal(((await foreignAssertionRes.json()) as { error?: string }).error, 'invalid_client')
    assert.equal((await rpcToolsList(base, r176TokenA)).status, 200, 'failed client auth must not revoke the token')

    // Client A cannot revoke B's access token; each client can revoke its own.
    const crossRevoke = await postRevokeForm({ token: r176TokenB, client_id: 'svc_post', client_secret: secretPost })
    assert.equal(crossRevoke.status, 200, 'a foreign access token still answers 200 without effect')
    assert.equal((await rpcToolsList(base, r176TokenB)).status, 200, 'client A must not revoke client B access token')
    const ownRevoke = await postRevokeForm({ token: r176TokenA, client_id: 'svc_post', client_secret: secretPost })
    assert.equal(ownRevoke.status, 200)
    assert.equal((await rpcToolsList(base, r176TokenA)).status, 401, 'client A revoking its own token must stop it')
    const ownBasicRevoke = await postRevokeForm(
      { token: r176TokenB, client_id: 'svc_basic' },
      { Authorization: basicAuthHeader('svc_basic', secretBasic) },
    )
    assert.equal(ownBasicRevoke.status, 200)
    assert.equal((await rpcToolsList(base, r176TokenB)).status, 401, 'client_secret_basic may revoke its own token')

    // private_key_jwt can revoke its own token with a fresh assertion.
    const issueAssertion = signJwt('ES256', ecKey.privateKey, { kid: 'cc-ec-1' }, {
      iss: 'svc_ec',
      sub: 'svc_ec',
      aud: base,
      jti: `r176-issue-${randomBytes(8).toString('hex')}`,
      iat: nowSec(),
      exp: nowSec() + 300,
    })
    const jwtTokenRes = await ccReq(base, {
      grant_type: 'client_credentials',
      client_id: 'svc_ec',
      client_assertion_type: assertionType,
      client_assertion: issueAssertion,
      resource: `${base}/mcp`,
    })
    assert.equal(jwtTokenRes.res.status, 200, `R176 svc_ec issue failed: ${jwtTokenRes.text}`)
    const jwtToken = String(jwtTokenRes.json.access_token)
    const revokeAssertion = signJwt('ES256', ecKey.privateKey, { kid: 'cc-ec-1' }, {
      iss: 'svc_ec',
      sub: 'svc_ec',
      aud: base,
      jti: `r176-revoke-${randomBytes(8).toString('hex')}`,
      iat: nowSec(),
      exp: nowSec() + 300,
    })
    const ownJwtRevoke = await postRevokeForm({
      token: jwtToken,
      client_id: 'svc_ec',
      client_assertion_type: assertionType,
      client_assertion: revokeAssertion,
    })
    assert.equal(ownJwtRevoke.status, 200, 'private_key_jwt may revoke its own token')
    assert.equal((await rpcToolsList(base, jwtToken)).status, 401)

    // Rate limit on /oauth/revoke: 429 with Retry-After once the bucket is full.
    let limited: Response | null = null
    for (let attempt = 0; attempt < 70 && !limited; attempt += 1) {
      const res = await postRevokeForm({
        token: `aenv_${randomBytes(8).toString('hex')}`,
        client_id: 'svc_post',
        client_secret: secretPost,
      })
      if (res.status === 429) limited = res
      else assert.equal(res.status, 200, `revoke attempt ${attempt} must answer 200 until the limit`)
    }
    assert.ok(limited, 'the revoke endpoint must rate-limit after 60 requests')
    assert.ok(Number(limited!.headers.get('retry-after')) >= 1, '429 must carry Retry-After')
    assert.equal(((await limited!.json()) as { error?: string }).error, 'rate_limited')

    // (9) No secrets or tokens in errors, clients file, state or trace; audit has the 16-char hash.
    const allSecrets = [secretBasic, secretPost, secretDefault, secretDisabled, secretAdmin]
    const allAssertions = [ecAssertion, rsaAssertion, ...badAssertions]
    const allIssuedTokens = [basicAccess, String(postToken.json.access_token), String(defaultToken.json.access_token), String(explicitAdmin.json.access_token), String(ecToken.json.access_token), String(rsaToken.json.access_token), revokeAccess, consoleAccess]
    for (const response of errorResponses) {
      for (const secret of [...allSecrets, ...allAssertions, ...allIssuedTokens]) {
        assert.ok(!response.text.includes(secret), 'client authentication errors must not leak secrets, assertions or tokens')
      }
    }
    const clientsText = await readFile(join(home, 'oauth-clients.json'), 'utf8')
    for (const secret of allSecrets) assert.ok(!clientsText.includes(secret), 'oauth-clients.json must not keep raw secrets')
    const stateText = await readFile(join(home, 'oauth-state.json'), 'utf8')
    for (const assertion of allAssertions) assert.ok(!stateText.includes(assertion), 'oauth-state.json must not keep raw assertions')
    for (const secret of allSecrets) assert.ok(!stateText.includes(secret), 'oauth-state.json must not keep raw secrets')
    const tracePath = join(home, 'traces', 'events.jsonl')
    const traceText = await readFile(tracePath, 'utf8')
    const ccEvents = traceText
      .split('\n')
      .filter(Boolean)
      .map((line) => JSON.parse(line) as Record<string, any>)
      .filter((event) => event.tool === 'oauth_client_credentials')
    assert.ok(ccEvents.length > 0, 'client credentials attempts must be audited')
    const okEvent = ccEvents.find(
      (event) =>
        event.meta?.result === 'ok' &&
        event.meta?.reason === 'issued' &&
        event.meta?.clientIdHash === hashOf('svc_basic').slice(0, 16) &&
        event.meta?.method === 'client_secret_basic' &&
        Array.isArray(event.meta?.scopes) &&
        event.meta.scopes.includes('mcp:call'),
    )
    assert.ok(okEvent, 'successful issuance must be audited with a short client id hash')
    assert.ok(
      ccEvents.some((event) => event.meta?.result === 'rejected' && event.meta?.reason === 'replay'),
      'JWT replay must be audited',
    )
    assert.ok(
      ccEvents.every((event) => !event.meta?.clientIdHash || /^[0-9a-f]{16}$/.test(String(event.meta.clientIdHash))),
      'client id audit hash must be 16 hex chars',
    )
    for (const event of ccEvents) {
      const metaText = JSON.stringify(event.meta ?? {})
      for (const clientId of ['svc_basic', 'svc_post', 'svc_default', 'svc_disabled', 'svc_admin', 'svc_ec', 'svc_rsa']) {
        assert.ok(!metaText.includes(clientId), 'audit must use the client id hash, not the raw id')
      }
    }
    for (const secret of [...allSecrets, ...allAssertions, ...allIssuedTokens]) {
      assert.ok(!traceText.includes(secret), 'audit traces must not contain secrets, assertions or tokens')
    }

    // (9b) R185: flag off again removes the algorithm list and the extension from
    // metadata, server/discover and the Server Card (same running app).
    delete process.env.AGENT_ENV_OAUTH_CLIENT_CREDENTIALS_ENABLED
    const offAgainMeta = (await (await fetch(`${base}/.well-known/oauth-authorization-server`)).json()) as Record<string, any>
    assert.equal('token_endpoint_auth_signing_alg_values_supported' in offAgainMeta, false)
    assert.deepEqual(offAgainMeta.grant_types_supported, ['authorization_code'])
    assert.deepEqual(offAgainMeta.token_endpoint_auth_methods_supported, ['none'])
    const offAgainDiscover = await rpcDiscover(base, basicAccess)
    assert.equal(offAgainDiscover.status, 200)
    const offAgainExtensions = offAgainDiscover.payload.result?.capabilities?.extensions as Record<string, any>
    assert.equal(
      'io.modelcontextprotocol/oauth-client-credentials' in offAgainExtensions,
      false,
      'R185: server/discover must not advertise the extension while the grant is off',
    )
    const offAgainCard = (await (await fetch(`${base}/server-card`)).json()) as Record<string, any>
    assert.equal(
      'io.modelcontextprotocol/oauth-client-credentials' in offAgainCard.remotes[0].extensionsInfo,
      false,
      'R185: disabled Server Card must not advertise the extension',
    )
    assert.deepEqual(offAgainCard.remotes[0].extensionsInfo, offAgainExtensions)
    // The replica step below starts fresh processes with this env, so turn the
    // grant back on for them.
    process.env.AGENT_ENV_OAUTH_CLIENT_CREDENTIALS_ENABLED = '1'

    await stopBackground()
    server.closeAllConnections?.()
    await new Promise<void>((resolve) => server.close(() => resolve()))

    // (10) Two replica processes on one AGENT_ENV_HOME: issuance, revocation and JWT replay lock.
    const replicaHome = join(home, 'replica-home')
    await mkdir(replicaHome, { recursive: true })
    const replicaSecret = `replica-${randomBytes(12).toString('hex')}`
    const replicaEcKey = generateKeyPairSync('ec', { namedCurve: 'P-256' })
    const replicaJwk = {
      ...(replicaEcKey.publicKey.export({ format: 'jwk' }) as Record<string, unknown>),
      kid: 'replica-ec-1',
      use: 'sig',
      alg: 'ES256',
    }
    await writeFile(
      join(replicaHome, 'oauth-clients.json'),
      `${JSON.stringify({
        schemaVersion: 1,
        version: 1,
        clients: [
          {
            client_id: 'svc_replica_secret',
            client_name: 'Replica Secret Client',
            token_endpoint_auth_method: 'client_secret_basic',
            client_secret_hash: hashOf(replicaSecret),
            scopes: ['mcp:call'],
            enabled: true,
          },
          {
            client_id: 'svc_replica_jwt',
            client_name: 'Replica JWT Client',
            token_endpoint_auth_method: 'private_key_jwt',
            scopes: ['mcp:call'],
            enabled: true,
            jwks: { keys: [replicaJwk] },
          },
        ],
      }, null, 2)}\n`,
      { mode: 0o600 },
    )
    replicaA = await startReplica(replicaHome, workspace, 'cc-replica-A')
    replicaB = await startReplica(replicaHome, workspace, 'cc-replica-B')
    const issuedA = await ccReq(
      replicaA.base,
      { grant_type: 'client_credentials', resource: `${replicaA.base}/mcp` },
      { basic: { id: 'svc_replica_secret', secret: replicaSecret } },
    )
    assert.equal(issuedA.res.status, 200, `replica issuance failed: ${issuedA.text}`)
    const replicaAccess = String(issuedA.json.access_token)
    assert.equal((await rpcToolsList(replicaA.base, replicaAccess)).status, 200)
    assert.equal((await rpcToolsList(replicaB.base, replicaAccess)).status, 200, 'token issued by one replica must work on the other')
    const replicaRevoke = await fetch(`${replicaB.base}/oauth/revoke`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
        Authorization: `Basic ${Buffer.from(`svc_replica_secret:${replicaSecret}`, 'utf8').toString('base64')}`,
      },
      body: new URLSearchParams({ token: replicaAccess, client_id: 'svc_replica_secret' }).toString(),
    })
    assert.equal(replicaRevoke.status, 200)
    assert.equal((await rpcToolsList(replicaB.base, replicaAccess)).status, 401)
    assert.equal((await rpcToolsList(replicaA.base, replicaAccess)).status, 401, 'revocation on one replica must apply to the other')

    const raceJti = `race-jti-${randomBytes(8).toString('hex')}`
    const raceAssertion = signJwt('ES256', replicaEcKey.privateKey, { kid: 'replica-ec-1' }, {
      iss: 'svc_replica_jwt',
      sub: 'svc_replica_jwt',
      aud: [replicaA.base, replicaB.base],
      jti: raceJti,
      iat: nowSec(),
      exp: nowSec() + 300,
    })
    const raceBody = {
      grant_type: 'client_credentials',
      client_assertion_type: assertionType,
      client_assertion: raceAssertion,
    }
    const [raceA, raceB] = await Promise.all([ccReq(replicaA.base, raceBody), ccReq(replicaB.base, raceBody)])
    assert.deepEqual(
      [raceA.res.status, raceB.res.status].sort(),
      [200, 401],
      'one concurrent private_key_jwt assertion must succeed and the other must be rejected',
    )
    const raceSuccess = raceA.res.status === 200 ? raceA : raceB
    const raceFailure = raceA.res.status === 401 ? raceA : raceB
    assert.equal(raceFailure.json.error, 'invalid_client')
    const raceAccess = String(raceSuccess.json.access_token)
    assert.equal((await rpcToolsList(replicaB.base, raceAccess)).status, 200)
    const raceReplay = await ccReq(replicaA.base, raceBody)
    assert.equal(raceReplay.res.status, 401, 'a used client assertion jti must stay single-use across replicas')
    assert.equal(raceReplay.json.error, 'invalid_client')
    assert.ok(!raceFailure.text.includes(raceAssertion), 'replica errors must not leak the assertion')
    assert.ok(!raceReplay.text.includes(raceAssertion), 'replica replay errors must not leak the assertion')

    console.log('PASS OAuth client_credentials: opt-in flag, basic/post/private_key_jwt, scopes, resource, TTL, revoke, two replicas, no secret leak')
  } finally {
    for (const key of envKeys) {
      const value = saved.get(key)
      if (value === undefined) delete process.env[key]
      else process.env[key] = value
    }
    await replicaA?.kill().catch(() => null)
    await replicaB?.kill().catch(() => null)
    await stopBackground().catch(() => null)
    server.closeAllConnections?.()
    await new Promise<void>((resolve) => server.close(() => resolve())).catch(() => null)
    await rm(home, { recursive: true, force: true })
  }
}

async function runOAuthConformanceSuite(): Promise<void> {
  const home = join('/tmp', `oauth-conformance-${Date.now()}-${Math.random().toString(16).slice(2)}`)
  const workspace = join(home, 'workspace')
  await mkdir(workspace, { recursive: true })
  const metadata = await startMetadataServer()
  const envKeys = [
    'AGENT_ENV_OAUTH_CIMD_ENABLED',
    'AGENT_ENV_OAUTH_CIMD_ALLOW_HTTP',
    'AGENT_ENV_OAUTH_CIMD_ALLOW_PRIVATE',
    'AGENT_ENV_OAUTH_REFRESH_ENABLED',
    'AGENT_ENV_OAUTH_CLIENT_CREDENTIALS_ENABLED',
    'AGENT_ENV_OAUTH_IDJAG_ENABLED',
    'AGENT_ENV_OAUTH_IDJAG_ISSUERS',
    'AGENT_ENV_OAUTH_IDJAG_AUDIENCE',
    'AGENT_ENV_OAUTH_IDJAG_JWKS_URL',
    'AGENT_ENV_OAUTH_IDJAG_ALLOW_HTTP',
    'AGENT_ENV_OAUTH_IDJAG_ALLOW_PRIVATE',
  ]
  const saved = new Map(envKeys.map((key) => [key, process.env[key]]))
  const { createMcpAioApp } = await import('../server.js')
  const { app, stopBackground } = await createMcpAioApp(
    { ...testConfig(home, workspace), oauthMaxClients: 20 },
    { disableScheduler: true },
  )
  const server = app.listen(0, '127.0.0.1')
  await new Promise<void>((resolve) => server.once('listening', () => resolve()))
  const address = server.address()
  if (!address || typeof address !== 'object') throw new Error('the app did not bind a port')
  const base = `http://127.0.0.1:${address.port}`
  try {
    for (const key of envKeys) delete process.env[key]
    process.env.AGENT_ENV_OAUTH_CIMD_ALLOW_HTTP = '1'
    process.env.AGENT_ENV_OAUTH_CIMD_ALLOW_PRIVATE = '1'
    process.env.AGENT_ENV_OAUTH_REFRESH_ENABLED = '1'
    process.env.AGENT_ENV_OAUTH_CLIENT_CREDENTIALS_ENABLED = '1'
    process.env.AGENT_ENV_OAUTH_IDJAG_ENABLED = '1'
    process.env.AGENT_ENV_OAUTH_IDJAG_ISSUERS = 'https://idp.example'
    process.env.AGENT_ENV_OAUTH_IDJAG_JWKS_URL = `${metadata.base}/jwks.json`
    process.env.AGENT_ENV_OAUTH_IDJAG_ALLOW_HTTP = '1'
    process.env.AGENT_ENV_OAUTH_IDJAG_ALLOW_PRIVATE = '1'

    const passcode = 'conformance-suite-passcode'
    await claimOn(base, passcode)
    const redirectUri = 'https://conformance.example/cb'
    const clientId = (await registerOn(base, 'Conformance Client', [redirectUri])).client_id
    const hashOf = (value: string) => createHash('sha256').update(value, 'utf8').digest('hex')
    const nowSec = () => Math.floor(Date.now() / 1000)
    const jsonRoute = (body: unknown): MetadataRoute => (_req, res) => {
      res.statusCode = 200
      res.setHeader('Content-Type', 'application/json')
      res.end(JSON.stringify(body))
    }
    const tokenRequest = async (body: Record<string, string>, headers: Record<string, string> = {}) => {
      const res = await fetch(`${base}/token`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded', ...headers },
        body: new URLSearchParams(body).toString(),
        redirect: 'manual',
      })
      const text = await res.text()
      let json: Record<string, any> = {}
      try {
        json = JSON.parse(text) as Record<string, any>
      } catch {
        // Keep raw text for diagnostics.
      }
      return { res, json, text }
    }
    const approveAuthHtml = async (authHtml: string, decision: 'approve' | 'deny' = 'approve') => {
      const login = await fetch(`${base}/oauth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({ request_id: extractRequestId(authHtml), passcode }).toString(),
        redirect: 'manual',
      })
      assert.equal(login.status, 303, 'operator login must redirect to consent')
      const cookie = cookieFrom(login)
      const consentRes = await fetch(`${base}${login.headers.get('location') ?? ''}`, { headers: { Cookie: cookie } })
      assert.equal(consentRes.status, 200, 'consent page must render')
      const consentHtml = await consentRes.text()
      const decisionRes = await fetch(`${base}/oauth/consent`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: cookie },
        body: new URLSearchParams({ request_id: extractRequestId(consentHtml), decision }).toString(),
        redirect: 'manual',
      })
      return { redirect: oauthRedirectUrl(decisionRes), consentHtml }
    }
    const codeFlow = async (
      opts: { resource?: string; clientId?: string; redirectUri?: string; state?: string; scope?: string } = {},
    ) => {
      const pkce = makePkce()
      const state = opts.state ?? `state-conf-${randomBytes(4).toString('hex')}`
      const params: Record<string, string> = {
        response_type: 'code',
        client_id: opts.clientId ?? clientId,
        redirect_uri: opts.redirectUri ?? redirectUri,
        scope: opts.scope ?? 'mcp:call',
        state,
        code_challenge: pkce.challenge,
        code_challenge_method: 'S256',
      }
      if (opts.resource !== undefined) params.resource = opts.resource
      const auth = await startAuthorize(base, params)
      assert.equal(auth.status, 200, `authorize failed: ${await auth.clone().text()}`)
      const authHtml = await auth.text()
      const approved = await approveAuthHtml(authHtml)
      const code = approved.redirect.searchParams.get('code')
      assert.ok(code, 'approval must redirect with an authorization code')
      return {
        code: code!,
        pkce,
        state,
        redirect: approved.redirect,
        redirectUri: opts.redirectUri ?? redirectUri,
        clientId: opts.clientId ?? clientId,
      }
    }

    // ---- RFC 9207: authorization response iss (server emission + client validation matrix). ----
    type IssValidation = 'ok' | 'missing_iss' | 'issuer_mismatch' | 'multiple_iss'
    const validateAuthorizationIssuer = (location: string, expectedIssuer: string): IssValidation => {
      let url: URL
      try {
        url = new URL(location, 'https://client.example')
      } catch {
        return 'missing_iss'
      }
      const values = url.searchParams.getAll('iss')
      if (values.length === 0) return 'missing_iss'
      if (values.length > 1) return 'multiple_iss'
      return values[0] === expectedIssuer ? 'ok' : 'issuer_mismatch'
    }
    const responseWith = (entries: Array<[string, string]>, path = '/cb') => {
      const url = new URL(`https://client.example${path}`)
      for (const [key, value] of entries) url.searchParams.append(key, value)
      return url.toString()
    }
    // Positive and negative validation cases on synthetic authorization responses.
    assert.equal(validateAuthorizationIssuer(responseWith([['code', 'c'], ['state', 's'], ['iss', base]]), base), 'ok')
    assert.equal(
      validateAuthorizationIssuer(responseWith([['code', 'c'], ['state', 's'], ['iss', 'https://evil.example']]), base),
      'issuer_mismatch',
      'wrong iss must be rejected',
    )
    assert.equal(
      validateAuthorizationIssuer(responseWith([['code', 'c'], ['state', 's']]), base),
      'missing_iss',
      'missing iss must be rejected when the AS advertises iss support',
    )
    assert.equal(
      validateAuthorizationIssuer(responseWith([['code', 'c'], ['state', 's'], ['iss', base], ['iss', 'https://evil.example']]), base),
      'multiple_iss',
      'mixed iss values must be rejected',
    )
    assert.equal(
      validateAuthorizationIssuer(responseWith([['error', 'access_denied'], ['state', 's'], ['iss', base], ['iss', base]]), base),
      'multiple_iss',
      'duplicate iss values must be rejected even when both match',
    )

    const issMeta = (await (await fetch(`${base}/.well-known/oauth-authorization-server`)).json()) as Record<string, any>
    assert.equal(issMeta.issuer, base)
    assert.equal(issMeta.authorization_response_iss_parameter_supported, true)
    assert.equal(issMeta.client_id_metadata_document_supported, true)
    assert.equal(issMeta.registration_endpoint, `${base}/oauth/register`, 'DCR stays advertised as the compatibility fallback')

    const errorPkce = makePkce()
    const errorParams = (overrides: Record<string, string> = {}) => ({
      response_type: 'code',
      client_id: clientId,
      redirect_uri: redirectUri,
      scope: 'mcp:call',
      state: `state-conf-${randomBytes(4).toString('hex')}`,
      code_challenge: errorPkce.challenge,
      code_challenge_method: 'S256',
      resource: `${base}/mcp`,
      ...overrides,
    })
    for (const [label, overrides, expectedError] of [
      ['invalid_request', { code_challenge_method: 'plain' }, 'invalid_request'],
      ['invalid_scope', { scope: 'mcp:call illegal:scope' }, 'invalid_scope'],
      ['invalid_target', { resource: 'https://other.example/mcp' }, 'invalid_target'],
      ['unsupported_response_type', { response_type: 'token' }, 'unsupported_response_type'],
    ] as Array<[string, Record<string, string>, string]>) {
      const res = await startAuthorize(base, errorParams(overrides))
      const url = oauthRedirectUrl(res)
      assert.equal(url.searchParams.get('error'), expectedError, `${label}: error code`)
      assert.equal(url.searchParams.getAll('iss').length, 1, `${label}: redirect must carry exactly one iss`)
      assert.equal(url.searchParams.get('iss'), base, `${label}: iss must equal the issuer metadata`)
      assert.equal(validateAuthorizationIssuer(url.toString(), base), 'ok', `${label}: client validator accepts`)
      assert.equal(
        validateAuthorizationIssuer(url.toString(), 'https://other.example'),
        'issuer_mismatch',
        `${label}: client validator rejects a different expected issuer`,
      )
    }
    const badRedirect = await startAuthorize(base, errorParams({ redirect_uri: 'https://unverified.example/cb' }))
    assert.equal(badRedirect.status, 400, 'unverified redirect_uri must render an error page')
    assert.equal(badRedirect.headers.get('location'), null)
    assert.ok(!(await badRedirect.text()).includes(`iss=${base}`), 'error page must not contain iss')
    const badState = await startAuthorize(base, errorParams({ state: 'bad state!' }))
    assert.equal(badState.status, 400, 'malformed state must render an error page without redirecting')
    assert.equal(badState.headers.get('location'), null)
    assert.ok(!(await badState.text()).includes(`iss=${base}`), 'state error page must not contain iss')

    const normalPkce = makePkce()
    const normalState = `state-conf-success-${randomBytes(4).toString('hex')}`
    const normalAuth = await startAuthorize(base, {
      response_type: 'code',
      client_id: clientId,
      redirect_uri: redirectUri,
      scope: 'mcp:call',
      state: normalState,
      code_challenge: normalPkce.challenge,
      code_challenge_method: 'S256',
      resource: `${base}/mcp`,
    })
    assert.equal(normalAuth.status, 200)
    const normalAuthHtml = await normalAuth.text()
    assert.ok(!normalAuthHtml.includes(`iss=${base}`), 'iss must not appear in login HTML')
    const normalApproved = await approveAuthHtml(normalAuthHtml)
    assert.ok(!normalApproved.consentHtml.includes(`iss=${base}`), 'iss must not appear in consent HTML')
    assert.equal(normalApproved.redirect.searchParams.get('state'), normalState)
    assert.ok(normalApproved.redirect.searchParams.get('code'), 'success redirect must carry code')
    assert.equal(normalApproved.redirect.searchParams.getAll('iss').length, 1, 'success redirect must carry one iss')
    assert.equal(normalApproved.redirect.searchParams.get('iss'), base)
    assert.equal(validateAuthorizationIssuer(normalApproved.redirect.toString(), base), 'ok')

    const deniedPkce = makePkce()
    const deniedState = `state-conf-deny-${randomBytes(4).toString('hex')}`
    const deniedAuth = await startAuthorize(base, {
      response_type: 'code',
      client_id: clientId,
      redirect_uri: redirectUri,
      scope: 'mcp:call',
      state: deniedState,
      code_challenge: deniedPkce.challenge,
      code_challenge_method: 'S256',
      resource: `${base}/mcp`,
    })
    assert.equal(deniedAuth.status, 200)
    const deniedApproved = await approveAuthHtml(await deniedAuth.text(), 'deny')
    assert.equal(deniedApproved.redirect.searchParams.get('error'), 'access_denied')
    assert.equal(deniedApproved.redirect.searchParams.get('state'), deniedState)
    assert.equal(deniedApproved.redirect.searchParams.getAll('iss').length, 1, 'error redirect must carry one iss')
    assert.equal(deniedApproved.redirect.searchParams.get('iss'), base)
    assert.equal(validateAuthorizationIssuer(deniedApproved.redirect.toString(), base), 'ok')

    // Incoming iss parameters in the authorization request are ignored; the server emits its own.
    const incomingPkce = makePkce()
    const incomingUrl = new URL(`${base}/authorize`)
    for (const [key, value] of Object.entries({
      response_type: 'code',
      client_id: clientId,
      redirect_uri: redirectUri,
      scope: 'mcp:call',
      state: `state-conf-incoming-${randomBytes(4).toString('hex')}`,
      code_challenge: incomingPkce.challenge,
      code_challenge_method: 'S256',
      resource: `${base}/mcp`,
    })) {
      incomingUrl.searchParams.set(key, value)
    }
    incomingUrl.searchParams.append('iss', 'https://evil.example')
    incomingUrl.searchParams.append('iss', base)
    const incomingAuth = await fetch(incomingUrl, { redirect: 'manual' })
    assert.equal(incomingAuth.status, 200)
    const incomingHtml = await incomingAuth.text()
    assert.ok(!incomingHtml.includes('iss='), 'incoming iss must not reach the login HTML')
    const incomingApproved = await approveAuthHtml(incomingHtml)
    assert.equal(incomingApproved.redirect.searchParams.getAll('iss').length, 1, 'reflected iss must not duplicate the server iss')
    assert.equal(incomingApproved.redirect.searchParams.get('iss'), base)

    // A registered redirect URI that already carries iss parameters is overwritten, not appended.
    const dupRedirect = `https://conformance.example/cb?iss=${encodeURIComponent('https://evil.example')}&iss=${encodeURIComponent('https://evil2.example')}`
    const dupClient = await registerOn(base, 'Duplicate Iss Redirect Client', [dupRedirect])
    const dupPkce = makePkce()
    const dupState = `state-conf-dup-${randomBytes(4).toString('hex')}`
    const dupBaseParams = {
      response_type: 'code',
      client_id: dupClient.client_id,
      redirect_uri: dupRedirect,
      scope: 'mcp:call',
      state: dupState,
      code_challenge: dupPkce.challenge,
      code_challenge_method: 'S256',
      resource: `${base}/mcp`,
    }
    const dupErrorRes = await startAuthorize(base, { ...dupBaseParams, scope: 'mcp:call illegal:scope' })
    const dupErrorUrl = oauthRedirectUrl(dupErrorRes)
    assert.equal(dupErrorUrl.searchParams.get('error'), 'invalid_scope')
    assert.equal(dupErrorUrl.searchParams.getAll('iss').length, 1, 'error redirect with preexisting iss must carry one iss')
    assert.equal(dupErrorUrl.searchParams.get('iss'), base)
    const dupAuthRes = await startAuthorize(base, dupBaseParams)
    assert.equal(dupAuthRes.status, 200)
    const dupApproved = await approveAuthHtml(await dupAuthRes.text())
    assert.equal(dupApproved.redirect.searchParams.get('state'), dupState)
    assert.ok(dupApproved.redirect.searchParams.get('code'))
    assert.equal(dupApproved.redirect.searchParams.getAll('iss').length, 1, 'success redirect with preexisting iss must carry one iss')
    assert.equal(dupApproved.redirect.searchParams.get('iss'), base)
    assert.equal(validateAuthorizationIssuer(dupApproved.redirect.toString(), base), 'ok')

    // ---- RFC 8707: resource/audience on authorization, code, refresh, client_credentials and ID-JAG ----
    const validResource = `${base}/mcp`
    const foreignResource = 'https://other.example/mcp'
    const authValid = await codeFlow({ resource: validResource })
    assert.equal(authValid.redirect.searchParams.get('iss'), base)
    assert.equal(authValid.redirect.searchParams.getAll('iss').length, 1)
    for (const [label, resource] of [
      ['foreign resource', foreignResource],
      ['empty resource', ''],
    ] as const) {
      const bad = await tokenRequest({
        grant_type: 'authorization_code',
        code: authValid.code,
        redirect_uri: authValid.redirectUri,
        client_id: authValid.clientId,
        code_verifier: authValid.pkce.verifier,
        resource,
      })
      assert.equal(bad.res.status, 400, `authorization_code ${label} must be 400`)
      assert.equal(bad.json.error, 'invalid_target', `authorization_code ${label} error code`)
    }
    const codeOk = await tokenRequest({
      grant_type: 'authorization_code',
      code: authValid.code,
      redirect_uri: authValid.redirectUri,
      client_id: authValid.clientId,
      code_verifier: authValid.pkce.verifier,
      resource: validResource,
    })
    assert.equal(codeOk.res.status, 200, `authorization_code valid resource failed: ${codeOk.text}`)
    assert.ok(String(codeOk.json.refresh_token ?? ''), 'refresh token expected while refresh is enabled')

    const codeMissingAuth = await codeFlow()
    const codeMissingAuthExchange = await tokenRequest({
      grant_type: 'authorization_code',
      code: codeMissingAuth.code,
      redirect_uri: codeMissingAuth.redirectUri,
      client_id: codeMissingAuth.clientId,
      code_verifier: codeMissingAuth.pkce.verifier,
      resource: validResource,
    })
    assert.equal(codeMissingAuthExchange.res.status, 200, 'missing resource at /authorize must default to <base>/mcp')

    const codeMissingRequest = await codeFlow({ resource: validResource })
    const codeMissingRequestExchange = await tokenRequest({
      grant_type: 'authorization_code',
      code: codeMissingRequest.code,
      redirect_uri: codeMissingRequest.redirectUri,
      client_id: codeMissingRequest.clientId,
      code_verifier: codeMissingRequest.pkce.verifier,
    })
    assert.equal(codeMissingRequestExchange.res.status, 200, 'missing resource at /token must use the code-bound resource')

    // Refresh: wrong/empty resource rejected without consuming the family; missing uses the bound resource.
    let refreshToken = String(codeOk.json.refresh_token)
    for (const [label, resource] of [
      ['foreign resource', foreignResource],
      ['empty resource', ''],
    ] as const) {
      const badRefresh = await tokenRequest({
        grant_type: 'refresh_token',
        refresh_token: refreshToken,
        client_id: authValid.clientId,
        resource,
      })
      assert.equal(badRefresh.res.status, 400, `refresh ${label} must be 400`)
      assert.equal(badRefresh.json.error, 'invalid_target', `refresh ${label} error code`)
    }
    const refreshValid = await tokenRequest({
      grant_type: 'refresh_token',
      refresh_token: refreshToken,
      client_id: authValid.clientId,
      resource: validResource,
    })
    assert.equal(refreshValid.res.status, 200, `refresh valid resource failed: ${refreshValid.text}`)
    refreshToken = String(refreshValid.json.refresh_token)
    assert.ok(refreshToken, 'refresh rotation must return a new refresh token')
    const refreshMissing = await tokenRequest({
      grant_type: 'refresh_token',
      refresh_token: refreshToken,
      client_id: authValid.clientId,
    })
    assert.equal(refreshMissing.res.status, 200, `refresh missing resource failed: ${refreshMissing.text}`)
    refreshToken = String(refreshMissing.json.refresh_token)
    const refreshAfterRotation = await tokenRequest({
      grant_type: 'refresh_token',
      refresh_token: refreshToken,
      client_id: authValid.clientId,
      resource: validResource,
    })
    assert.equal(refreshAfterRotation.res.status, 200, 'rotated refresh token must keep the resource binding')

    // Client credentials: valid/missing accepted; wrong/empty and wrong client binding rejected.
    const ccSecret = `cc-conf-${randomBytes(12).toString('hex')}`
    const ccBoundSecret = `cc-bound-${randomBytes(12).toString('hex')}`
    const clientsFile = join(home, 'oauth-clients.json')
    const clientsDoc = JSON.parse(await readFile(clientsFile, 'utf8')) as {
      schemaVersion: number
      version: number
      clients: Array<Record<string, unknown>>
    }
    clientsDoc.clients.push(
      {
        client_id: 'svc_conf',
        client_name: 'Conformance CC Client',
        token_endpoint_auth_method: 'client_secret_basic',
        client_secret_hash: hashOf(ccSecret),
        scopes: ['mcp:call'],
        enabled: true,
      },
      {
        client_id: 'svc_conf_other',
        client_name: 'Conformance Bound CC Client',
        token_endpoint_auth_method: 'client_secret_basic',
        client_secret_hash: hashOf(ccBoundSecret),
        scopes: ['mcp:call'],
        enabled: true,
        resource: foreignResource,
      },
    )
    await writeFile(clientsFile, `${JSON.stringify(clientsDoc, null, 2)}\n`, { mode: 0o600 })
    const ccBasic = { Authorization: `Basic ${Buffer.from(`svc_conf:${ccSecret}`, 'utf8').toString('base64')}` }
    const ccOtherBasic = { Authorization: `Basic ${Buffer.from(`svc_conf_other:${ccBoundSecret}`, 'utf8').toString('base64')}` }
    for (const [label, resource] of [
      ['valid resource', validResource],
      ['missing resource', undefined],
    ] as const) {
      const body: Record<string, string> = { grant_type: 'client_credentials' }
      if (resource !== undefined) body.resource = resource
      const res = await tokenRequest(body, ccBasic)
      assert.equal(res.res.status, 200, `client_credentials ${label} failed: ${res.text}`)
      assert.match(String(res.json.access_token), /^aenv_/)
    }
    for (const [label, resource] of [
      ['foreign resource', foreignResource],
      ['empty resource', ''],
    ] as const) {
      const res = await tokenRequest({ grant_type: 'client_credentials', resource }, ccBasic)
      assert.equal(res.res.status, 400, `client_credentials ${label} must be 400`)
      assert.equal(res.json.error, 'invalid_target', `client_credentials ${label} error code`)
    }
    const ccBound = await tokenRequest({ grant_type: 'client_credentials' }, ccOtherBasic)
    assert.equal(ccBound.res.status, 400, 'client_credentials with a foreign bound client resource must be 400')
    assert.equal(ccBound.json.error, 'invalid_target')

    // ID-JAG / EMA: aud and optional resource claim/request are checked on every path.
    const idpRsa = generateKeyPairSync('rsa', { modulusLength: 2048 })
    const idpJwk = {
      ...(idpRsa.publicKey.export({ format: 'jwk' }) as Record<string, unknown>),
      kid: 'conf-idp-1',
      use: 'sig',
      alg: 'RS256',
    }
    metadata.routes.set('/jwks.json', jsonRoute({ keys: [idpJwk] }))
    const makeIdjag = (overrides: Record<string, unknown> = {}) =>
      signJwt('RS256', idpRsa.privateKey, { kid: 'conf-idp-1' }, {
        iss: 'https://idp.example',
        sub: 'conf-user',
        aud: base,
        jti: `conf-jti-${randomBytes(6).toString('hex')}`,
        iat: nowSec(),
        exp: nowSec() + 300,
        scope: 'mcp:call',
        ...overrides,
      })
    const exchangeIdjag = async (token: string, overrides: Record<string, string> = {}, profile: 'token-exchange' | 'jwt-bearer' = 'token-exchange') => {
      const body: Record<string, string> =
        profile === 'jwt-bearer'
          ? {
              grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
              assertion: token,
              client_id: clientId,
            }
          : {
              grant_type: 'urn:ietf:params:oauth:grant-type:token-exchange',
              subject_token: token,
              subject_token_type: 'urn:ietf:params:oauth:token-type:id-jag',
              client_id: clientId,
            }
      return tokenRequest({ ...body, ...overrides })
    }
    for (const [label, token, overrides, profile] of [
      ['missing resource claim and request', makeIdjag(), {}, 'token-exchange'],
      ['valid claim and request resource', makeIdjag({ resource: validResource }), { resource: validResource }, 'token-exchange'],
      ['valid request resource without claim', makeIdjag(), { resource: validResource }, 'token-exchange'],
      ['jwt-bearer with missing resource', makeIdjag(), {}, 'jwt-bearer'],
    ] as Array<[string, string, Record<string, string>, 'token-exchange' | 'jwt-bearer']>) {
      const res = await exchangeIdjag(token, overrides, profile)
      assert.equal(res.res.status, 200, `ID-JAG ${label} failed: ${res.text}`)
      assert.match(String(res.json.access_token), /^aenv_/)
    }
    for (const [label, token, overrides, expectedError] of [
      ['wrong aud', makeIdjag({ aud: 'https://other.example' }), {}, 'invalid_grant'],
      ['missing aud', makeIdjag({ aud: undefined }), {}, 'invalid_grant'],
      ['foreign resource claim', makeIdjag({ resource: foreignResource }), {}, 'invalid_grant'],
      ['foreign request resource', makeIdjag(), { resource: foreignResource }, 'invalid_request'],
      ['empty request resource', makeIdjag(), { resource: '' }, 'invalid_request'],
    ] as Array<[string, string, Record<string, string>, string]>) {
      const res = await exchangeIdjag(token, overrides)
      assert.equal(res.res.status, 400, `ID-JAG ${label} must be 400`)
      assert.equal(res.json.error, expectedError, `ID-JAG ${label} error code`)
    }
    assert.equal(
      (await rpcToolsList(base, makeIdjag())).status,
      401,
      'an ID-JAG assertion for this audience must not work as a bearer token without exchange',
    )

    // ---- CIMD-first with DCR as compatibility fallback (DCR is deprecated in MCP 2026-07-28). ----
    const cimdRedirect = 'https://cimd.example/callback'
    const cimdUrl = `${metadata.base}/cimd-conf.json`
    metadata.routes.set(
      '/cimd-conf.json',
      jsonRoute(cimdDocument(cimdUrl, { client_name: 'CIMD Conformance Client', redirect_uris: [cimdRedirect] })),
    )
    const cimdFlow = await codeFlow({ clientId: cimdUrl, redirectUri: cimdRedirect })
    assert.equal(cimdFlow.redirect.searchParams.getAll('iss').length, 1, 'CIMD success redirect must carry one iss')
    assert.equal(cimdFlow.redirect.searchParams.get('iss'), base)
    const cimdToken = await tokenRequest({
      grant_type: 'authorization_code',
      code: cimdFlow.code,
      redirect_uri: cimdFlow.redirectUri,
      client_id: cimdFlow.clientId,
      code_verifier: cimdFlow.pkce.verifier,
      resource: validResource,
    })
    assert.equal(cimdToken.res.status, 200, `CIMD token exchange failed: ${cimdToken.text}`)
    const afterCimdClients = JSON.parse(await readFile(clientsFile, 'utf8')) as { clients: Array<{ client_id: string }> }
    assert.equal(
      afterCimdClients.clients.some((client) => client.client_id === cimdUrl),
      false,
      'a CIMD client must be resolved from its metadata document, not stored as a DCR client',
    )

    const dcrFlow = await codeFlow({ clientId: (await registerOn(base, 'DCR Conformance Client', ['https://dcr.example/cb'])).client_id, redirectUri: 'https://dcr.example/cb' })
    assert.equal(dcrFlow.redirect.searchParams.getAll('iss').length, 1)
    const missingCimdUrl = `${metadata.base}/missing-cimd-conf.json`
    const missingPkce = makePkce()
    const missingCimd = await startAuthorize(base, {
      response_type: 'code',
      client_id: missingCimdUrl,
      redirect_uri: cimdRedirect,
      scope: 'mcp:call',
      state: 'state-conf-cimd-missing',
      code_challenge: missingPkce.challenge,
      code_challenge_method: 'S256',
      resource: validResource,
    })
    assert.equal(missingCimd.status, 400, 'invalid CIMD metadata must be rejected')
    assert.equal(missingCimd.headers.get('location'), null, 'invalid CIMD must never redirect')
    assert.equal(((await missingCimd.json()) as { error?: string }).error, 'invalid_client')

    process.env.AGENT_ENV_OAUTH_CIMD_ENABLED = '0'
    const disabledMeta = (await (await fetch(`${base}/.well-known/oauth-authorization-server`)).json()) as Record<string, any>
    assert.equal(disabledMeta.client_id_metadata_document_supported, false)
    assert.equal(disabledMeta.registration_endpoint, `${base}/oauth/register`, 'DCR stays available when CIMD is off')
    const disabledPkce = makePkce()
    const cimdDisabled = await startAuthorize(base, {
      response_type: 'code',
      client_id: cimdUrl,
      redirect_uri: cimdRedirect,
      scope: 'mcp:call',
      state: 'state-conf-cimd-disabled',
      code_challenge: disabledPkce.challenge,
      code_challenge_method: 'S256',
      resource: validResource,
    })
    assert.equal(cimdDisabled.status, 400, 'CIMD must be rejected while its kill switch is off')
    assert.equal(cimdDisabled.headers.get('location'), null)
    assert.equal(((await cimdDisabled.json()) as { error?: string }).error, 'invalid_client')
    const dcrFallbackFlow = await codeFlow({ clientId: (await registerOn(base, 'DCR Fallback Client', ['https://dcr-fallback.example/cb'])).client_id, redirectUri: 'https://dcr-fallback.example/cb' })
    assert.ok(dcrFallbackFlow.code, 'DCR must still issue a code while CIMD is disabled')
    process.env.AGENT_ENV_OAUTH_CIMD_ENABLED = '1'

    // ---- R422 / T150: negative PKCE authorization request checks (conformance PR #641). ----
    const rejectedPkce = async (
      label: string,
      overrides: Record<string, string | null>,
      state: string,
    ) => {
      const pkce = makePkce()
      const params: Record<string, string> = {
        response_type: 'code',
        client_id: clientId,
        redirect_uri: redirectUri,
        scope: 'mcp:call',
        state,
        resource: validResource,
        code_challenge: pkce.challenge,
        code_challenge_method: 'S256',
      }
      for (const [key, value] of Object.entries(overrides)) {
        if (value === null) delete params[key]
        else params[key] = value
      }
      const res = await startAuthorize(base, params)
      assert.equal(res.status, 302, `${label}: authorization error must redirect`)
      assert.match(String(res.headers.get('cache-control') ?? ''), /no-store/, `${label}: error redirect is no-store`)
      const url = oauthRedirectUrl(res)
      const target = new URL(redirectUri)
      assert.equal(
        `${url.origin}${url.pathname}`,
        `${target.origin}${target.pathname}`,
        `${label}: redirect target must match the registered redirect URI`,
      )
      assert.equal(url.searchParams.get('error'), 'invalid_request', `${label}: error code`)
      assert.equal(url.searchParams.get('code'), null, `${label}: no authorization code`)
      const description = url.searchParams.get('error_description') ?? ''
      const errorUri = url.searchParams.get('error_uri') ?? ''
      assert.ok(description.length > 0 || errorUri.length > 0, `${label}: error_description or error_uri is required`)
      assert.equal(url.searchParams.get('state'), state, `${label}: state must be preserved`)
      assert.deepEqual(url.searchParams.getAll('iss'), [base], `${label}: exactly one iss equal to the issuer`)
      return url
    }
    const missingChallengeUrl = await rejectedPkce(
      'missing code_challenge',
      { code_challenge: null },
      'state-pkce-missing-challenge',
    )
    assert.match(
      missingChallengeUrl.searchParams.get('error_description') ?? '',
      /code_challenge/,
      'missing code_challenge error names the requirement',
    )
    await rejectedPkce('missing code_challenge_method', { code_challenge_method: null }, 'state-pkce-missing-method')
    await rejectedPkce(
      'unsupported code_challenge_method',
      { code_challenge_method: 'x-conformance-unsupported' },
      'state-pkce-unsupported-method',
    )
    await rejectedPkce('plain code_challenge_method', { code_challenge_method: 'plain' }, 'state-pkce-plain-method')
    await rejectedPkce('short code_challenge value', { code_challenge: 'too-short' }, 'state-pkce-short-challenge')
    // Positive control: a valid S256 request still reaches the operator sign-in page.
    const validPkce = makePkce()
    const validAuthorize = await startAuthorize(base, {
      response_type: 'code',
      client_id: clientId,
      redirect_uri: redirectUri,
      scope: 'mcp:call',
      state: 'state-pkce-valid-control',
      resource: validResource,
      code_challenge: validPkce.challenge,
      code_challenge_method: 'S256',
    })
    assert.equal(validAuthorize.status, 200, 'valid PKCE S256 request must reach the login page')
    assert.match(await validAuthorize.text(), /Operator sign-in for MCP-AIO/)

    console.log('PASS OAuth 2026-07-28 conformance: RFC 9207 iss matrix, RFC 8707 audience on all token paths, CIMD-first and DCR fallback')
  } finally {
    for (const key of envKeys) {
      const value = saved.get(key)
      if (value === undefined) delete process.env[key]
      else process.env[key] = value
    }
    await stopBackground().catch(() => null)
    server.closeAllConnections?.()
    await new Promise<void>((resolve) => server.close(() => resolve())).catch(() => null)
    await metadata.close()
    await rm(home, { recursive: true, force: true })
  }
}

/**
 * R268 / T63: redirect URI and consent/error page injection audit (Sylius lesson).
 * Every unsafe scheme, control character, quote, backslash or userinfo in a
 * redirect URI must be rejected on both DCR and CIMD paths. Every stored
 * client name, operator label and scope text that reaches a consent, login or
 * error page must be HTML-escaped and must never run as script.
 */
async function runInjectionAuditSuite(): Promise<void> {
  const home = join('/tmp', `oauth-injection-${Date.now()}-${Math.random().toString(16).slice(2)}`)
  await mkdir(home, { recursive: true })
  const metadata = await startMetadataServer()
  const envKeys = [
    'AGENT_ENV_OAUTH_CIMD_ENABLED',
    'AGENT_ENV_OAUTH_CIMD_ALLOW_HTTP',
    'AGENT_ENV_OAUTH_CIMD_ALLOW_PRIVATE',
    'AGENT_ENV_OAUTH_CIMD_TIMEOUT_MS',
    'AGENT_ENV_OAUTH_CIMD_MAX_BYTES',
    'AGENT_ENV_OAUTH_CIMD_CACHE_TTL_MS',
    'AGENT_ENV_OAUTH_CIMD_CACHE_MAX_ENTRIES',
  ]
  const saved = new Map(envKeys.map((key) => [key, process.env[key]]))
  const jsonRoute = (body: unknown): MetadataRoute => (_req, res) => {
    res.statusCode = 200
    res.setHeader('Content-Type', 'application/json')
    res.end(JSON.stringify(body))
  }
  try {
    for (const key of envKeys) delete process.env[key]
    process.env.AGENT_ENV_OAUTH_CIMD_ALLOW_HTTP = '1'
    process.env.AGENT_ENV_OAUTH_CIMD_ALLOW_PRIVATE = '1'
    const operatorLabel = '<img src=x onerror=alert(1)>'
    const service = new OAuthService({
      home,
      maxClients: 20,
      verifyOperatorCredential: async () => ({ label: operatorLabel, role: 'admin' }),
      issueToken: async () => ({ token: 'aenv_injection_test', record: { expiresAt: null } }),
    })
    const badRedirects: Array<[string, string]> = [
      ['javascript scheme', 'javascript:alert(1)'],
      ['javascript scheme with mixed case', 'JaVaScRiPt:alert(1)'],
      ['data scheme', 'data:text/html,<script>alert(1)</script>'],
      ['vbscript scheme', 'vbscript:msgbox(1)'],
      ['NUL control character', 'https://client.example/cb\u0000x'],
      ['BEL control character', 'https://client.example/cb\u0007x'],
      ['DEL control character', 'https://client.example/cb\u007fx'],
      ['CR control character', 'https://client.example/cb\rx'],
      ['LF control character', 'https://client.example/cb\nx'],
      ['TAB control character', 'https://client.example/cb\tx'],
      ['double quote', 'https://client.example/cb"x'],
      ['single quote', "https://client.example/cb'x"],
      ['backslash', 'https://client.example\\cb'],
      ['angle brackets', 'https://client.example/cb<script>'],
      ['userinfo with password', 'https://user:pass@client.example/cb'],
      ['userinfo with user only', 'https://user@client.example/cb'],
    ]
    const authorize = (clientIdValue: string, overrides: Record<string, string> = {}) => {
      const pkce = makePkce()
      return service.beginAuthorization({
        query: {
          response_type: 'code',
          client_id: clientIdValue,
          redirect_uri: 'https://client.example/cb',
          scope: 'mcp:call',
          state: `state-inj-${randomBytes(4).toString('hex')}`,
          code_challenge: pkce.challenge,
          code_challenge_method: 'S256',
          ...overrides,
        },
        baseUrl: 'https://mcp.example',
        clientKey: '127.0.0.1',
        session: null,
      })
    }

    // DCR redirect URI matrix: every listed scheme or character is rejected.
    let registerKey = 0
    for (const [label, uri] of badRedirects) {
      const res = await service.registerClient({ client_name: 'Bad Redirect Client', redirect_uris: [uri] }, `10.0.0.${++registerKey}`)
      assert.equal(res.status, 400, `DCR must reject redirect URI with ${label}: ${JSON.stringify(uri)}`)
      assert.equal(
        (res.json as { error?: string }).error,
        'invalid_redirect_uri',
        `DCR must return invalid_redirect_uri for ${label}`,
      )
    }
    // Valid redirect URIs keep working: HTTPS, loopback with port, query and percent-encoding.
    for (const uri of [
      'https://client.example/cb',
      'http://127.0.0.1:8080/cb',
      'http://localhost/cb?x=1',
      'https://client.example/cb%22x',
      'https://[::1]:9000/cb',
    ]) {
      const res = await service.registerClient({ client_name: 'Good Redirect Client', redirect_uris: [uri] }, `10.0.0.${++registerKey}`)
      assert.equal(res.status, 201, `DCR must accept valid redirect URI ${uri}: ${JSON.stringify(res.json)}`)
    }

    // CIMD redirect URI matrix: the same cases fail with invalid_client and never redirect.
    for (const [index, [label, uri]] of badRedirects.entries()) {
      const path = `/bad-redirect-${index}.json`
      metadata.routes.set(path, jsonRoute(cimdDocument(`${metadata.base}${path}`, { redirect_uris: [uri] })))
      await assert.rejects(
        fetchCimdClient(`${metadata.base}${path}`),
        (error: any) => error?.code === 'invalid_client',
        `CIMD must reject redirect URI with ${label}: ${JSON.stringify(uri)}`,
      )
    }
    const badCimdAuthorize = await authorize(`${metadata.base}/bad-redirect-0.json`, {
      redirect_uri: 'javascript:alert(1)',
    })
    assert.equal(badCimdAuthorize.status, 400, 'CIMD authorize must reject a javascript redirect URI')
    assert.equal(badCimdAuthorize.location, undefined, 'CIMD rejection must never redirect')
    assert.equal((badCimdAuthorize.json as { error?: string }).error, 'invalid_client')
    const validCimdPath = '/valid-redirect.json'
    metadata.routes.set(validCimdPath, jsonRoute(cimdDocument(`${metadata.base}${validCimdPath}`, {
      redirect_uris: ['https://cimd.example/callback', 'http://127.0.0.1:7777/cb?x=1'],
    })))
    const validCimd = await fetchCimdClient(`${metadata.base}${validCimdPath}`)
    assert.deepEqual(validCimd.redirect_uris, ['https://cimd.example/callback', 'http://127.0.0.1:7777/cb?x=1'])

    // DCR client_name that breaks HTML is stored, then escaped on login and consent pages.
    const dcrHtmlName = "</strong><script>alert('dcr')</script>"
    const dcrReg = await service.registerClient(
      { client_name: dcrHtmlName, redirect_uris: ['https://client.example/cb'] },
      `10.0.0.${++registerKey}`,
    )
    assert.equal(dcrReg.status, 201, `DCR must accept a client with an HTML-breaking name: ${JSON.stringify(dcrReg.json)}`)
    const dcrClientId = String((dcrReg.json as { client_id: string }).client_id)
    const dcrBegin = await authorize(dcrClientId)
    assert.equal(dcrBegin.status, 200, `DCR authorize with HTML-breaking client_name failed: ${JSON.stringify(dcrBegin.json)}`)
    const dcrLoginHtml = String(dcrBegin.html ?? '')
    assert.ok(!/<script/i.test(dcrLoginHtml), 'login page must not contain a raw script tag')
    assert.ok(!dcrLoginHtml.includes('</strong><script'), 'login page must not contain the raw stored client name')
    assert.ok(
      dcrLoginHtml.includes('&lt;/strong&gt;&lt;script&gt;alert(&#39;dcr&#39;)&lt;/script&gt;'),
      'login page must show the escaped DCR client name',
    )
    const dcrRequestId = extractRequestId(dcrLoginHtml)
    const dcrLogin = await service.login({
      body: { request_id: dcrRequestId, passcode: 'op-pass' },
      clientKey: '127.0.0.1',
      baseUrl: 'https://mcp.example',
    })
    assert.equal(dcrLogin.status, 303)
    const dcrToken = /mcp_aio_oauth_session=([^;]+)/.exec(String(dcrLogin.headers?.['Set-Cookie'] ?? ''))?.[1]
    assert.ok(dcrToken, 'login must set the operator session cookie')
    const dcrConsent = await service.consentPage({
      requestId: dcrRequestId,
      session: { token: dcrToken!, label: 'operator' },
      clientKey: '127.0.0.1',
    })
    assert.equal(dcrConsent.status, 200, `consent page failed: ${JSON.stringify(dcrConsent.json)}`)
    const dcrConsentHtml = String(dcrConsent.html ?? '')
    assert.ok(!/<script/i.test(dcrConsentHtml), 'consent page must not contain a raw script tag')
    assert.ok(!/<img/i.test(dcrConsentHtml), 'consent page must not contain a raw img tag')
    assert.ok(dcrConsentHtml.includes('&lt;/strong&gt;&lt;script&gt;'), 'consent page must show the escaped DCR client name')
    assert.ok(dcrConsentHtml.includes('&lt;img src=x onerror=alert(1)&gt;'), 'consent page must show the escaped operator label')

    // CIMD client_name that breaks HTML is escaped on login and consent pages.
    const cimdHtmlName = '"><img src=x onerror="alert(1)"><script>alert(2)</script>'
    const cimdHtmlPath = '/html-name.json'
    metadata.routes.set(cimdHtmlPath, jsonRoute(cimdDocument(`${metadata.base}${cimdHtmlPath}`, { client_name: cimdHtmlName })))
    const cimdBegin = await authorize(`${metadata.base}${cimdHtmlPath}`, {
      redirect_uri: 'https://cimd.example/callback',
    })
    assert.equal(cimdBegin.status, 200, `CIMD authorize with HTML-breaking client_name failed: ${JSON.stringify(cimdBegin.json)}`)
    const cimdLoginHtml = String(cimdBegin.html ?? '')
    assert.ok(!/<script/i.test(cimdLoginHtml), 'CIMD login page must not contain a raw script tag')
    assert.ok(!/<img/i.test(cimdLoginHtml), 'CIMD login page must not contain a raw img tag')
    assert.ok(cimdLoginHtml.includes('&lt;img src=x onerror=&quot;alert(1)&quot;&gt;'), 'CIMD login page must show the escaped client name')
    const cimdRequestId = extractRequestId(cimdLoginHtml)
    const cimdLogin = await service.login({
      body: { request_id: cimdRequestId, passcode: 'op-pass' },
      clientKey: '127.0.0.1',
      baseUrl: 'https://mcp.example',
    })
    assert.equal(cimdLogin.status, 303)
    const cimdToken = /mcp_aio_oauth_session=([^;]+)/.exec(String(cimdLogin.headers?.['Set-Cookie'] ?? ''))?.[1]
    assert.ok(cimdToken, 'CIMD login must set the operator session cookie')
    const cimdConsent = await service.consentPage({
      requestId: cimdRequestId,
      session: { token: cimdToken!, label: 'operator' },
      clientKey: '127.0.0.1',
    })
    assert.equal(cimdConsent.status, 200)
    const cimdConsentHtml = String(cimdConsent.html ?? '')
    assert.ok(!/<script/i.test(cimdConsentHtml), 'CIMD consent page must not contain a raw script tag')
    assert.ok(!/<img/i.test(cimdConsentHtml), 'CIMD consent page must not contain a raw img tag')
    assert.ok(cimdConsentHtml.includes('&lt;img src=x onerror=&quot;alert(1)&quot;&gt;'), 'CIMD consent page must show the escaped client name')

    // Scope text that breaks HTML cannot become a scope name or reach a page unescaped.
    for (const [label, scope] of [
      ['script tag', 'mcp:call <script>alert(1)</script>'],
      ['attribute break', 'mcp:call " onmouseover="alert(1)'],
      ['quote and backslash', "mcp:call '\\<b>"],
    ] as const) {
      const pkce = makePkce()
      const res = await service.beginAuthorization({
        query: {
          response_type: 'code',
          client_id: dcrClientId,
          redirect_uri: 'https://client.example/cb',
          scope,
          state: 'state-scope-injection',
          code_challenge: pkce.challenge,
          code_challenge_method: 'S256',
        },
        baseUrl: 'https://mcp.example',
        clientKey: '127.0.0.1',
        session: null,
      })
      assert.equal(res.status, 302, `bad scope (${label}) must redirect with invalid_scope`)
      const location = String(res.location ?? '')
      assert.ok(!location.includes('<script'), `bad scope location must not contain a raw script tag (${label})`)
      const callback = new URL(location)
      assert.equal(callback.searchParams.get('error'), 'invalid_scope')
      assert.equal(callback.searchParams.get('state'), 'state-scope-injection')
      const description = String(callback.searchParams.get('error_description') ?? '')
      assert.ok(!description.includes('<script'), 'scope error text must not echo the rejected scope')
      assert.ok(!description.includes('onmouseover'), 'scope error text must not echo the rejected scope')
      assert.match(description, /Supported scopes are: mcp:call mcp:write admin\./)
    }

    // Error pages: request values such as state, redirect_uri and client_id never echo raw.
    const stateError = await authorize(dcrClientId, { state: '<script>alert(1)</script>' })
    assert.equal(stateError.status, 400)
    assert.equal(stateError.location, undefined)
    const stateErrorHtml = String(stateError.html ?? '')
    assert.ok(!/<script/i.test(stateErrorHtml), 'state error page must not contain a raw script tag')
    assert.ok(!stateErrorHtml.includes('alert(1)'), 'state error page must not reflect the rejected state')
    const redirectError = await authorize(dcrClientId, { redirect_uri: 'javascript:alert(1)' })
    assert.equal(redirectError.status, 400, 'authorize must reject an unregistered javascript redirect URI')
    assert.equal(redirectError.location, undefined, 'authorize rejection must never redirect')
    const redirectErrorHtml = String(redirectError.html ?? '')
    assert.ok(!/<script/i.test(redirectErrorHtml), 'redirect error page must not contain a raw script tag')
    assert.ok(!redirectErrorHtml.includes('javascript:'), 'redirect error page must not echo the rejected redirect URI')
    const clientError = await authorize('<script>alert(1)</script>')
    assert.equal(clientError.status, 400)
    assert.equal(clientError.location, undefined)
    const clientErrorHtml = String(clientError.html ?? '')
    assert.ok(!/<script/i.test(clientErrorHtml), 'client error page must not contain a raw script tag')
    assert.ok(!clientErrorHtml.includes('alert(1)'), 'client error page must not reflect the unknown client_id')

    console.log('PASS OAuth injection audit: redirect schemes/chars rejected on DCR and CIMD, client_name/scope/error HTML escaped')
  } finally {
    for (const key of envKeys) {
      const value = saved.get(key)
      if (value === undefined) delete process.env[key]
      else process.env[key] = value
    }
    await metadata.close()
    await rm(home, { recursive: true, force: true })
  }
}

await main()
await runLoopbackRedirectSuite()
await runPersistenceSuite()
await runStateLimitsSuite()
await runCimdSuite()
await runIdjagSuite()
await runDpopSuite()
await runAuthExtensionSuite()
await runLifecycleSuite()
await runClientCredentialsSuite()
await runInjectionAuditSuite()
await runOAuthConformanceSuite()
console.log('PASS OAuth persistence: process restart, two replicas, single-use race, TTL cleanup, state caps and size limit')
