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
import { createHash, randomBytes } from 'node:crypto'
import { mkdir, rm } from 'node:fs/promises'
import { join } from 'node:path'

import { config } from '../agent-env-mcp-server/src/config.js'
import type { Config } from '../agent-env-mcp-server/src/config.js'
import { hasScope, MCP_SCOPES, SCOPES } from '../agent-env-mcp-server/src/store/tokens.js'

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

async function rpcToolsList(base: string, token: string) {
  const res = await fetch(`${base}/mcp?profile=gateway`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/json, text/event-stream',
      Authorization: `Bearer ${token}`,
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
    assert.deepEqual(as.scopes_supported, [...MCP_SCOPES])
    assert.deepEqual(as.code_challenge_methods_supported, ['S256'])
    assert.deepEqual(as.grant_types_supported, ['authorization_code'])
    assert.deepEqual(as.response_types_supported, ['code'])
    assert.deepEqual(as.token_endpoint_auth_methods_supported, ['none'])
    assert.equal(as.oauth_supported, true)
    const proxiedAs = await fetch(`${base}/.well-known/oauth-authorization-server`, {
      headers: { 'X-Forwarded-Proto': 'https', 'X-Forwarded-Host': 'mcp.zielu.uk' },
    })
    const proxied = (await proxiedAs.json()) as Record<string, any>
    assert.equal(proxied.authorization_endpoint, 'https://mcp.zielu.uk/authorize')
    assert.equal(proxied.token_endpoint, 'https://mcp.zielu.uk/token')
    assert.equal(proxied.issuer, 'https://mcp.zielu.uk')

    // (2) 401 without a token still carries resource_metadata.
    const denied = await fetch(`${base}/mcp`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list', params: {} }),
    })
    assert.equal(denied.status, 401)
    assert.equal(
      denied.headers.get('www-authenticate'),
      `Bearer resource_metadata="${base}/.well-known/oauth-protected-resource"`,
    )
    assert.equal(((await denied.json()) as { error?: { code?: number } }).error?.code, -32001)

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
    assert.deepEqual(client.redirect_uris, [redirectUri])
    assert.deepEqual(client.grant_types, ['authorization_code'])
    assert.deepEqual(client.response_types, ['code'])
    const clientId = String(client.client_id)
    assert.equal((await register({ client_name: 'filler1', redirect_uris: ['https://one.example/cb'] })).status, 201)
    assert.equal((await register({ client_name: 'filler2', redirect_uris: ['https://two.example/cb'] })).status, 201)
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
    const tokenRes = await exchange(base, {
      grant_type: 'authorization_code',
      code: code1!,
      redirect_uri: redirectUri,
      client_id: clientId,
      code_verifier: pkce1.verifier,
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
      `Bearer resource_metadata="${base}/.well-known/oauth-protected-resource"`,
    )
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

await main()
