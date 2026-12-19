/**
 * R82: Server Card (SEP-2127) and AI Catalog consistency test.
 *
 * Proves that the public discovery documents:
 * - match the live `server/discover` identity (name, version) and the product
 *   package version in `console/package.json`; manual drift in either place
 *   fails here;
 * - mirror the remote transport, protocol versions and `extensionsInfo`;
 * - validate against the official Server Card JSON Schema copied locally in
 *   `tests/fixtures/server-card.schema.json` (no network needed);
 * - expose no tokens, secrets or tool names;
 * - answer with the right media type, cache headers, ETag/304 and a clear 406
 *   for an incompatible Accept header.
 *
 * Run from console/:
 *   npx tsx tests/server-card.test.ts
 */
import assert from 'node:assert/strict'
import { createHash, generateKeyPairSync, sign as cryptoSign } from 'node:crypto'
import { mkdir, readFile } from 'node:fs/promises'
import { join } from 'node:path'

import { config } from '../agent-env-mcp-server/src/config.js'
import { computeToolsDigest, TOOLS_DIGEST_EXTENSION_ID } from '../agent-env-mcp-server/src/lib/tools-digest.js'
import {
  manifestSigningPayload,
  verifyServerManifestSignature,
} from '../src/server/server-manifest.js'
import type { Config } from '../agent-env-mcp-server/src/config.js'
import {
  AI_CATALOG_MEDIA_TYPE,
  DISCOVERY_CACHE_CONTROL,
  SERVER_CARD_MEDIA_TYPE,
} from '../src/server/server-card.js'
import {
  SEO_LANGS,
  STRUCTURED_DATA_IDS,
  jsonLdText,
} from '../../src/i18n/seo.ts'
import { STRUCTURED_DATA } from '../../src/i18n/structured-data.generated.ts'
import { evaluateDisagreements, KNOWN_DECISION_ALLOWLIST } from '../scripts/sweep-identity-allowlist.mts'

const MODERN = '2026-07-28'
const SERVER_CARD_NAME = 'io.github.LukaszZAtos/agent-env'
const SERVER_CARD_SCHEMA = 'https://static.modelcontextprotocol.io/schemas/v1/server-card.schema.json'

function testConfig(home: string, workspaceDir: string, overrides: Partial<Config> = {}): Config {
  return {
    ...config,
    ...overrides,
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
    serverManifestSigning: overrides.serverManifestSigning ?? false,
  }
}

interface SchemaNode {
  $ref?: string
  type?: string | string[]
  properties?: Record<string, SchemaNode>
  required?: string[]
  additionalProperties?: boolean | SchemaNode
  items?: SchemaNode
  anyOf?: SchemaNode[]
  allOf?: SchemaNode[]
  const?: unknown
  enum?: unknown[]
  format?: string
  pattern?: string
  minLength?: number
  maxLength?: number
}

/** Small draft-2020-12 subset validator for the keywords the official card and registry schemas use. */
function validateSchema(root: SchemaNode, value: unknown, path = '$'): string[] {
  const resolve = (node: SchemaNode): SchemaNode => {
    if (!node.$ref) return node
    const match = /^#\/(\$defs|definitions)\/(.+)$/.exec(node.$ref)
    const definitions = root as unknown as {
      $defs?: Record<string, SchemaNode>
      definitions?: Record<string, SchemaNode>
    }
    const target = match
      ? match[1] === '$defs'
        ? definitions.$defs?.[match[2]!]
        : definitions.definitions?.[match[2]!]
      : undefined
    assert.ok(target, `schema ref must resolve: ${node.$ref}`)
    return resolve(target)
  }
  const check = (raw: SchemaNode, current: unknown, where: string): string[] => {
    const node = resolve(raw)
    if (node.anyOf) {
      const ok = node.anyOf.some((candidate) => check(candidate, current, where).length === 0)
      return ok ? [] : [`${where}: does not match anyOf`]
    }
    if (node.enum && !node.enum.includes(current)) return [`${where}: not in enum`]
    const types = node.type === undefined ? undefined : Array.isArray(node.type) ? node.type : [node.type]
    if (types) {
      const matches = types.some((type) => {
        if (type === 'object') return current !== null && typeof current === 'object' && !Array.isArray(current)
        if (type === 'array') return Array.isArray(current)
        if (type === 'integer') return typeof current === 'number' && Number.isInteger(current)
        if (type === 'number') return typeof current === 'number' && Number.isFinite(current)
        return typeof current === type
      })
      if (!matches) return [`${where}: expected type ${types.join('|')}, got ${Array.isArray(current) ? 'array' : current === null ? 'null' : typeof current}`]
    }
    const errors: string[] = []
    if (node.allOf) {
      for (const candidate of node.allOf) errors.push(...check(candidate, current, where))
    }
    if ('const' in node && current !== node.const) errors.push(`${where}: does not equal const`)
    if (typeof current === 'string') {
      if (node.minLength !== undefined && current.length < node.minLength) errors.push(`${where}: shorter than ${node.minLength}`)
      if (node.maxLength !== undefined && current.length > node.maxLength) errors.push(`${where}: longer than ${node.maxLength}`)
      if (node.pattern && !new RegExp(node.pattern).test(current)) errors.push(`${where}: does not match ${node.pattern}`)
      if (node.format === 'uri') {
        try {
          new URL(current)
        } catch {
          errors.push(`${where}: not a URI`)
        }
      }
    }
    if (Array.isArray(current) && node.items) {
      current.forEach((item, index) => errors.push(...check(node.items!, item, `${where}[${index}]`)))
    }
    if (current !== null && typeof current === 'object' && !Array.isArray(current)) {
      const record = current as Record<string, unknown>
      for (const key of node.required ?? []) {
        if (!(key in record)) errors.push(`${where}: missing required ${key}`)
      }
      for (const [key, child] of Object.entries(record)) {
        const property = node.properties?.[key]
        if (property) {
          errors.push(...check(property, child, `${where}.${key}`))
        } else if (node.additionalProperties === false) {
          errors.push(`${where}: unexpected property ${key}`)
        } else if (node.additionalProperties && typeof node.additionalProperties === 'object') {
          errors.push(...check(node.additionalProperties, child, `${where}.${key}`))
        }
      }
    }
    return errors
  }
  return check(root, value, path)
}

function rpcPayload(contentType: string, text: string): Record<string, any> {
  if (!contentType.includes('text/event-stream')) return JSON.parse(text) as Record<string, any>
  const data = text
    .split('\n')
    .filter((line) => line.startsWith('data:'))
    .map((line) => line.slice(5).trim())
    .filter(Boolean)
  return JSON.parse(data[data.length - 1] ?? '{}') as Record<string, any>
}

async function main(): Promise<void> {
  const pkg = JSON.parse(await readFile(join(process.cwd(), 'package.json'), 'utf8')) as { version: string }
  const schema = JSON.parse(
    await readFile(join(process.cwd(), 'tests', 'fixtures', 'server-card.schema.json'), 'utf8'),
  ) as SchemaNode & { $defs: Record<string, SchemaNode> }
  const home = join('/tmp', `server-card-${Date.now()}`)
  const workspace = join(home, 'workspace')
  await mkdir(workspace, { recursive: true })
  const { createMcpAioApp } = await import('../server.js')
  const { app, stopBackground } = await createMcpAioApp(testConfig(home, workspace), {
    disableScheduler: true,
    allowLocalBridge: false,
    allowLocalInference: false,
  })
  const server = app.listen(0, '127.0.0.1')
  await new Promise<void>((resolve) => server.once('listening', () => resolve()))
  const address = server.address()
  if (!address || typeof address !== 'object') throw new Error('the app did not bind a port')
  const base = `http://127.0.0.1:${address.port}`

  try {
    const claim = await fetch(`${base}/api/auth/claim`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ passcode: 'server-card-test-password' }),
    })
    assert.equal(claim.status, 201, 'auth claim must succeed')
    const { sessionToken } = (await claim.json()) as { sessionToken: string }
    const minted = await fetch(`${base}/api/tokens`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${sessionToken}` },
      body: JSON.stringify({
        label: 'server-card-test',
        role: 'admin',
        scopes: ['mcp:call', 'mcp:write', 'admin', 'traces:read'],
      }),
    })
    const mintBody = (await minted.json()) as { token?: string; error?: string }
    assert.ok(mintBody.token, `token mint failed: ${mintBody.error ?? minted.status}`)
    const token = mintBody.token!

    const modernHeaders = (method: string, name?: string): Record<string, string> => ({
      'Content-Type': 'application/json',
      Accept: 'application/json, text/event-stream',
      Authorization: `Bearer ${token}`,
      'MCP-Protocol-Version': MODERN,
      'Mcp-Method': method,
      ...(name ? { 'Mcp-Name': name } : {}),
    })
    const modernBody = (method: string, params: Record<string, unknown> = {}) => ({
      jsonrpc: '2.0',
      id: 1,
      method,
      params: {
        ...params,
        _meta: {
          'io.modelcontextprotocol/protocolVersion': MODERN,
          'io.modelcontextprotocol/clientInfo': { name: 'server-card-test', version: '1.0.0' },
          'io.modelcontextprotocol/clientCapabilities': {},
        },
      },
    })
    const rpc = async (method: string, params: Record<string, unknown> = {}) => {
      const headerName =
        method === 'tools/call' || method === 'resources/read'
          ? String(params.name ?? params.uri ?? '')
          : undefined
      const res = await fetch(`${base}/mcp?profile=full`, {
        method: 'POST',
        headers: modernHeaders(method, headerName),
        body: JSON.stringify(modernBody(method, params)),
      })
      const text = await res.text()
      return { status: res.status, contentType: res.headers.get('content-type') ?? '', payload: rpcPayload(res.headers.get('content-type') ?? '', text), text }
    }

    const discover = await rpc('server/discover')
    assert.equal(discover.status, 200, `server/discover failed: ${discover.text.slice(0, 200)}`)
    const discoverResult = discover.payload.result as Record<string, any>
    const discoverInfo = discoverResult._meta['io.modelcontextprotocol/serverInfo'] as { name: string; version: string }
    const discoverInstructions = String(discoverResult.instructions ?? '')
    assert.ok(discoverInstructions.startsWith('First connection:'), 'server/discover must carry the first-connection instructions')
    assert.ok(
      discoverInstructions.includes('profile gateway') &&
        discoverInstructions.includes('OAuth 2.1') &&
        discoverInstructions.includes('tool_search') &&
        discoverInstructions.includes('submit_feedback'),
      'server/discover instructions must name gateway, OAuth 2.1, tool_search and submit_feedback',
    )

    const tools = await rpc('tools/list')
    assert.equal(tools.status, 200, 'tools/list must answer 200')
    const toolNames = ((tools.payload.result?.tools ?? []) as Array<{ name: string }>).map((tool) => tool.name)
    assert.ok(toolNames.length > 100, 'the full profile must expose the tool catalogue for the leak check')

    // (1) Server Card: media type, CORS, cache, ETag and stable bytes.
    const cardRes = await fetch(`${base}/server-card`, { headers: { Accept: SERVER_CARD_MEDIA_TYPE } })
    assert.equal(cardRes.status, 200)
    assert.match(cardRes.headers.get('content-type') ?? '', /^application\/mcp-server-card\+json; charset=utf-8$/)
    assert.equal(cardRes.headers.get('cache-control'), DISCOVERY_CACHE_CONTROL)
    assert.equal(cardRes.headers.get('access-control-allow-origin'), '*')
    assert.equal(cardRes.headers.get('access-control-allow-methods'), 'GET')
    assert.equal(cardRes.headers.get('access-control-allow-headers'), 'Content-Type, If-None-Match')
    assert.equal(cardRes.headers.get('access-control-expose-headers'), 'ETag')
    assert.match(cardRes.headers.get('vary') ?? '', /Accept/)
    const etag = cardRes.headers.get('etag')
    assert.ok(etag, 'the card must carry an ETag')
    const cardText = await cardRes.text()
    const card = JSON.parse(cardText) as Record<string, any>

    const cardAgain = await fetch(`${base}/server-card`, { headers: { Accept: SERVER_CARD_MEDIA_TYPE } })
    assert.equal(await cardAgain.text(), cardText, 'repeated card responses must be byte-identical')

    const notModified = await fetch(`${base}/server-card`, {
      headers: { Accept: SERVER_CARD_MEDIA_TYPE, 'If-None-Match': etag! },
    })
    assert.equal(notModified.status, 304, 'matching If-None-Match must return 304')
    assert.equal(await notModified.text(), '')
    assert.equal(notModified.headers.get('etag'), etag)
    assert.equal(notModified.headers.get('cache-control'), DISCOVERY_CACHE_CONTROL)
    const weakMatch = await fetch(`${base}/server-card`, {
      headers: { Accept: SERVER_CARD_MEDIA_TYPE, 'If-None-Match': `W/${etag}` },
    })
    assert.equal(weakMatch.status, 304, 'weak ETag comparison must also match')
    const changed = await fetch(`${base}/server-card`, {
      headers: { Accept: SERVER_CARD_MEDIA_TYPE, 'If-None-Match': '"another-etag"' },
    })
    assert.equal(changed.status, 200, 'a different ETag must return the full card')

    // (2) Official shape validation against the local schema copy.
    assert.equal(card.$schema, SERVER_CARD_SCHEMA)
    const schemaErrors = validateSchema({ ...schema, $ref: '#/$defs/ServerCard' } as SchemaNode, card)
    assert.deepEqual(schemaErrors, [], `Server Card must match the official schema: ${schemaErrors.join('; ')}`)

    // (3) One identity: card === server/discover === package.json.
    assert.equal(card.name, SERVER_CARD_NAME)
    assert.equal(discoverInfo.name, SERVER_CARD_NAME)
    assert.equal(card.name, discoverInfo.name, 'card name must equal server/discover serverInfo.name')
    assert.equal(card.version, pkg.version, 'card version must equal console/package.json')
    assert.equal(discoverInfo.version, pkg.version, 'server/discover version must equal console/package.json')
    assert.equal(card.version, discoverInfo.version, 'card version must equal server/discover serverInfo.version')

    const resourceUrl = `${base}/mcp`
    assert.equal(card.resourceUrl, resourceUrl)
    assert.equal(card.remotes[0].url, card.resourceUrl, 'remotes[0].url must equal resourceUrl')
    assert.equal(card.remotes[0].type, 'streamable-http')
    assert.deepEqual(card.remotes[0].supportedProtocolVersions, discoverResult.supportedVersions)
    assert.deepEqual(card.remotes[0].extensionsInfo, discoverResult.capabilities.extensions)
    const cardConnection = card._meta?.['io.github.LukaszZAtos/agent-env/connection'] as Record<string, any>
    assert.ok(cardConnection, 'server card must carry the connection section in _meta')
    assert.equal(cardConnection.mcpUrl, resourceUrl)
    assert.equal(cardConnection.mcpPath, '/mcp')
    assert.equal(cardConnection.recommendedProfile, 'gateway')
    assert.deepEqual(cardConnection.authMethods, ['oauth2.1-dcr', 'oauth2.1-cimd', 'bearer'])
    assert.equal(cardConnection.oauth?.dcr, true)
    assert.equal(cardConnection.oauth?.cimd, true)
    assert.equal(cardConnection.oauth?.protectedResourceMetadata, `${base}/.well-known/oauth-protected-resource`)
    assert.equal(cardConnection.bearer?.header, 'Authorization')
    assert.equal(cardConnection.bearer?.scheme, 'Bearer')
    assert.equal(cardConnection.startUrl, 'https://mcp-aio.freebuff.site/#start')
    assert.equal(cardConnection.readmeUrl, 'https://github.com/LukaszZAtos/mcp-aio/blob/main/console/README.md')
    assert.ok('io.modelcontextprotocol/tasks' in card.remotes[0].extensionsInfo, 'Tasks must be listed in extensionsInfo')

    // (3b) R144: public setup recipe, card _meta pointer and 401 remediation URL.
    const setupPointer = card._meta?.['io.github.LukaszZAtos/setup'] as Record<string, any>
    assert.deepEqual(setupPointer, { url: `${base}/.well-known/mcp-setup.json`, version: 1 })
    const setupRes = await fetch(`${base}/.well-known/mcp-setup.json`, { headers: { Accept: 'application/json' } })
    assert.equal(setupRes.status, 200)
    assert.match(setupRes.headers.get('content-type') ?? '', /^application\/json; charset=utf-8$/)
    assert.equal(setupRes.headers.get('cache-control'), DISCOVERY_CACHE_CONTROL)
    assert.equal(setupRes.headers.get('access-control-allow-origin'), '*')
    assert.equal(setupRes.headers.get('access-control-allow-methods'), 'GET')
    assert.equal(setupRes.headers.get('access-control-allow-headers'), 'Content-Type, If-None-Match')
    assert.equal(setupRes.headers.get('access-control-expose-headers'), 'ETag')
    assert.match(setupRes.headers.get('vary') ?? '', /Accept/)
    const setupEtag = setupRes.headers.get('etag')
    assert.ok(setupEtag, 'the setup recipe must carry an ETag')
    const setupText = await setupRes.text()
    const setup = JSON.parse(setupText) as Record<string, any>
    const setupAgain = await fetch(`${base}/.well-known/mcp-setup.json`, { headers: { Accept: 'application/json' } })
    assert.equal(await setupAgain.text(), setupText, 'repeated setup responses must be byte-identical')
    const setupNotModified = await fetch(`${base}/.well-known/mcp-setup.json`, {
      headers: { Accept: 'application/json', 'If-None-Match': setupEtag! },
    })
    assert.equal(setupNotModified.status, 304)
    assert.equal(await setupNotModified.text(), '')
    assert.equal(setupNotModified.headers.get('etag'), setupEtag)
    const setupWeak = await fetch(`${base}/.well-known/mcp-setup.json`, {
      headers: { Accept: 'application/json', 'If-None-Match': `W/${setupEtag}` },
    })
    assert.equal(setupWeak.status, 304)
    const setupBad = await fetch(`${base}/.well-known/mcp-setup.json`, { headers: { Accept: 'text/html' } })
    assert.equal(setupBad.status, 406)
    const setupBadBody = (await setupBad.json()) as { error?: string; accepted?: string[] }
    assert.equal(setupBadBody.error, 'not_acceptable')
    assert.deepEqual(setupBadBody.accepted, ['application/json'])
    const setupOptions = await fetch(`${base}/.well-known/mcp-setup.json`, { method: 'OPTIONS' })
    assert.equal(setupOptions.status, 204)
    assert.equal(setupOptions.headers.get('access-control-allow-origin'), '*')

    assert.equal(setup.version, 1)
    assert.equal(setup.server?.name, SERVER_CARD_NAME)
    assert.equal(setup.server?.version, pkg.version)
    assert.equal(setup.server?.endpoint, `${base}/mcp?profile=gateway`)
    assert.equal(setup.server?.transport, 'streamable-http')
    assert.equal(typeof setup.headers, 'object')
    assert.equal(setup.auth?.type, 'oauth2')
    assert.equal(setup.auth?.resource_metadata, `${base}/.well-known/oauth-protected-resource`)
    assert.equal(setup.auth?.protectedResourceMetadata, `${base}/.well-known/oauth-protected-resource`)
    assert.equal(setup.auth?.authorizationServerMetadata, `${base}/.well-known/oauth-authorization-server`)
    assert.equal(setup.auth?.scope, 'mcp:call')
    assert.equal(setup.auth?.defaultScope, 'mcp:call')
    assert.equal(setup.auth?.adminByDefault, false)
    assert.deepEqual(setup.auth?.scopes, { call: 'mcp:call', write: 'mcp:write' })
    assert.ok(!String(setup.auth?.scope).includes('admin'), 'the default scope must not include admin')
    assert.match(String(setup.auth?.fallback ?? ''), /Bearer <token>/)
    assert.equal(setup.profile?.recommended, 'gateway')
    assert.equal(setup.profile?.query, '?profile=gateway')
    assert.equal(setup.resources?.setup, 'agentenv://setup')
    assert.equal(setup.resources?.manual, 'agentenv://manual')
    assert.ok(Array.isArray(setup.next) && setup.next.length >= 3)
    assert.ok(setup.next.every((step: unknown) => typeof step === 'string' && step.length > 10))
    for (const hostName of ['claude', 'codex', 'cursor', 'windsurf', 'gemini', 'copilot', 'goose']) {
      assert.ok(!setupText.toLowerCase().includes(hostName), `setup recipe must not name host ${hostName}`)
    }
    for (const toolName of toolNames) {
      assert.ok(!setupText.includes(toolName), `setup recipe must not contain tool name ${toolName}`)
    }
    for (const secret of [token, sessionToken, 'aenv_']) {
      assert.ok(!setupText.includes(secret), 'setup recipe must not contain credentials')
    }
    const unauth = await fetch(`${base}/mcp`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list', params: {} }),
    })
    assert.equal(unauth.status, 401)
    const unauthBody = (await unauth.json()) as {
      error?: { data?: { authorizationDenial?: { remediation?: { url?: string } } } }
    }
    const remediationUrl = unauthBody.error?.data?.authorizationDenial?.remediation?.url
    assert.equal(remediationUrl, `${base}/.well-known/mcp-setup.json`)
    const remediationRes = await fetch(String(remediationUrl), { headers: { Accept: 'application/json' } })
    assert.equal(remediationRes.status, 200)
    assert.equal(await remediationRes.text(), setupText, 'the 401 remediation URL must return the setup recipe')

    // (3c) R144: agentenv://setup resource carries the same recipe without network.
    const resourceList = await rpc('resources/list')
    assert.equal(resourceList.status, 200, `resources/list failed: ${resourceList.text.slice(0, 200)}`)
    const listedResources = ((resourceList.payload.result?.resources ?? []) as Array<{ uri?: string }>).map((item) => item.uri)
    assert.ok(listedResources.includes('agentenv://setup'), 'agentenv://setup must be listed in resources/list')
    const setupResource = await rpc('resources/read', { uri: 'agentenv://setup' })
    assert.equal(setupResource.status, 200, `resources/read agentenv://setup failed: ${setupResource.text.slice(0, 200)}`)
    const setupResourceContents = (setupResource.payload.result?.contents ?? []) as Array<{ uri?: string; mimeType?: string; text?: string }>
    assert.equal(setupResourceContents[0]?.uri, 'agentenv://setup')
    assert.equal(setupResourceContents[0]?.mimeType, 'application/json')
    const resourceRecipe = JSON.parse(String(setupResourceContents[0]?.text ?? '{}')) as Record<string, any>
    const resourceBase = (process.env.APP_URL?.trim() || 'https://mcp.zielu.uk').replace(/\/+$/, '')
    assert.equal(resourceRecipe.version, 1)
    assert.equal(resourceRecipe.server?.endpoint, `${resourceBase}/mcp?profile=gateway`)
    assert.equal(resourceRecipe.auth?.resource_metadata, `${resourceBase}/.well-known/oauth-protected-resource`)
    assert.equal(resourceRecipe.auth?.scope, 'mcp:call')
    assert.equal(resourceRecipe.auth?.adminByDefault, false)
    assert.equal(resourceRecipe.resources?.setup, 'agentenv://setup')
    assert.equal(resourceRecipe.resources?.manual, 'agentenv://manual')

    // (4) No credentials, secrets or tool names leak into public discovery.
    const discoveryText = cardText
    for (const secret of [token, sessionToken, 'aenv_', 'Bearer ']) {
      assert.ok(!discoveryText.includes(secret), `card must not contain a credential marker or value: ${secret.slice(0, 8)}`)
    }
    assert.equal('tools' in card, false, 'card must not enumerate tools')
    for (const toolName of toolNames) {
      assert.ok(!cardText.includes(toolName), `card must not contain tool name ${toolName}`)
    }

    // (5) AI Catalog points at the card with its media type.
    const catalogRes = await fetch(`${base}/.well-known/ai-catalog.json`, {
      headers: { Accept: AI_CATALOG_MEDIA_TYPE },
    })
    assert.equal(catalogRes.status, 200)
    assert.match(catalogRes.headers.get('content-type') ?? '', /^application\/ai-catalog\+json; charset=utf-8$/)
    assert.equal(catalogRes.headers.get('cache-control'), DISCOVERY_CACHE_CONTROL)
    assert.ok(catalogRes.headers.get('etag'))
    assert.equal(catalogRes.headers.get('access-control-allow-origin'), '*')
    const catalogText = await catalogRes.text()
    const catalog = JSON.parse(catalogText) as Record<string, any>
    assert.equal(catalog.specVersion, '0.9')
    assert.deepEqual(
      catalog._meta?.['io.github.LukaszZAtos/agent-env/connection'],
      card._meta?.['io.github.LukaszZAtos/agent-env/connection'],
      'AI Catalog must carry the same connection section as the card',
    )
    assert.equal(Array.isArray(catalog.entries), true)
    const entry = catalog.entries.find((item: any) => item.type === SERVER_CARD_MEDIA_TYPE)
    assert.ok(entry, 'catalog must have an entry with the Server Card media type')
    assert.equal(entry.url, `${base}/server-card`)
    assert.equal(entry.identifier, 'urn:air:github.com:LukaszZAtos/agent-env:mcp')
    // R151: AI Catalog v0.9 binds the entry to the product version, publisher
    // and the exact bytes of /server-card; no Trust Manifest without R138.
    const cardDigest = `sha256:${createHash('sha256').update(cardText, 'utf8').digest('hex')}`
    assert.equal(entry.version, pkg.version, 'catalog version must equal the product version')
    assert.equal(entry.displayName, card.title)
    assert.equal(entry.description, card.description)
    assert.deepEqual(entry.publisher, {
      identifier: 'https://github.com/LukaszZAtos/mcp-aio',
      displayName: 'LukaszZAtos',
    })
    assert.equal('did' in entry.publisher, false, 'publisher must not invent a DID')
    assert.equal(entry.digest, cardDigest, 'catalog digest must equal SHA-256 of the exact /server-card bytes')
    assert.equal('trustManifests' in entry, false, 'signing off must not add an empty Trust Manifest')
    const catalogEtag = catalogRes.headers.get('etag')
    assert.ok(catalogEtag)
    const catalogNotModified = await fetch(`${base}/.well-known/ai-catalog.json`, {
      headers: { Accept: AI_CATALOG_MEDIA_TYPE, 'If-None-Match': catalogEtag! },
    })
    assert.equal(catalogNotModified.status, 304, 'catalog ETag must answer 304')
    const catalogAgain = await fetch(`${base}/.well-known/ai-catalog.json`, {
      headers: { Accept: AI_CATALOG_MEDIA_TYPE },
    })
    assert.equal(await catalogAgain.text(), catalogText, 'catalog must stay byte-stable for ETag')
    assert.ok(!catalogText.includes(token), 'catalog must not contain any token')
    assert.ok(!catalogText.includes(sessionToken), 'catalog must not contain the session token')
    for (const toolName of toolNames) {
      assert.ok(!catalogText.includes(toolName), `catalog must not contain tool name ${toolName}`)
    }

    // (6) Accept handling: wildcard and JSON are served as the right type; a
    // clearly wrong Accept gets 406 with a readable hint.
    for (const accept of ['*/*', 'application/json', 'application/*']) {
      const ok = await fetch(`${base}/server-card`, { headers: { Accept: accept } })
      assert.equal(ok.status, 200, `Accept: ${accept} must still return the card`)
      assert.match(ok.headers.get('content-type') ?? '', /^application\/mcp-server-card\+json; charset=utf-8$/)
    }
    const bad = await fetch(`${base}/server-card`, { headers: { Accept: 'text/html' } })
    assert.equal(bad.status, 406, 'an incompatible Accept must return 406')
    assert.match(bad.headers.get('content-type') ?? '', /^application\/json; charset=utf-8$/)
    assert.equal(bad.headers.get('accept'), SERVER_CARD_MEDIA_TYPE)
    const badBody = (await bad.json()) as { error?: string; accepted?: string[]; message?: string }
    assert.equal(badBody.error, 'not_acceptable')
    assert.deepEqual(badBody.accepted, [SERVER_CARD_MEDIA_TYPE])
    assert.match(badBody.message ?? '', /application\/mcp-server-card\+json/)

    const badCatalog = await fetch(`${base}/.well-known/ai-catalog.json`, { headers: { Accept: 'text/html' } })
    assert.equal(badCatalog.status, 406, 'incompatible Accept on the catalog must return 406')
    const badCatalogBody = (await badCatalog.json()) as { error?: string; accepted?: string[] }
    assert.equal(badCatalogBody.error, 'not_acceptable')
    assert.deepEqual(badCatalogBody.accepted, [AI_CATALOG_MEDIA_TYPE])

    // (7) R138: default off keeps both discovery documents byte-for-byte free
    // of signature fields and keeps the legacy well-known manifest unchanged.
    for (const field of ['signature', 'keyId', 'toolsDigest', 'publicKeyPem', 'manifestFormat', 'surface']) {
      assert.equal(field in card, false, `default card must not carry ${field}`)
    }
    const legacyManifest = await fetch(`${base}/.well-known/mcp-server`)
    assert.equal(legacyManifest.status, 200)
    assert.deepEqual(await legacyManifest.json(), {
      name: 'agent-env',
      version: pkg.version,
      transport: 'streamable-http',
      endpoint: '/mcp',
      auth: 'bearer',
    })

    // (8) R138: signing on publishes one verifiable Ed25519 manifest in both
    // the Server Card and /.well-known/mcp-server, reusing the snapshot key.
    const signedHome = join('/tmp', `server-card-signed-${Date.now()}`)
    const signedWorkspace = join(signedHome, 'workspace')
    await mkdir(signedWorkspace, { recursive: true })
    const { createMcpAioApp: createSignedApp } = await import('../server.js')
    const signedApp = await createSignedApp(
      testConfig(signedHome, signedWorkspace, { serverManifestSigning: true }),
      { disableScheduler: true, allowLocalBridge: false, allowLocalInference: false },
    )
    const signedServer = signedApp.app.listen(0, '127.0.0.1')
    await new Promise<void>((resolve) => signedServer.once('listening', () => resolve()))
    const signedAddress = signedServer.address()
    if (!signedAddress || typeof signedAddress !== 'object') throw new Error('the signed app did not bind a port')
    const signedBase = `http://127.0.0.1:${signedAddress.port}`
    try {
      const captured: string[] = []
      const originalConsole = { log: console.log, warn: console.warn, error: console.error }
      const originalStdoutWrite = process.stdout.write.bind(process.stdout)
      const originalStderrWrite = process.stderr.write.bind(process.stderr)
      let signedCardText = ''
      let signedCardAgainText = ''
      let signedWellKnownText = ''
      let signedCatalogText = ''
      try {
        console.log = (...args: unknown[]) => { captured.push(args.map(String).join(' ')) }
        console.warn = (...args: unknown[]) => { captured.push(args.map(String).join(' ')) }
        console.error = (...args: unknown[]) => { captured.push(args.map(String).join(' ')) }
        process.stdout.write = ((chunk: string | Uint8Array) => { captured.push(String(chunk)); return true }) as typeof process.stdout.write
        process.stderr.write = ((chunk: string | Uint8Array) => { captured.push(String(chunk)); return true }) as typeof process.stderr.write

        const signedCardRes = await fetch(`${signedBase}/server-card`, { headers: { Accept: SERVER_CARD_MEDIA_TYPE } })
        assert.equal(signedCardRes.status, 200)
        signedCardText = await signedCardRes.text()
        const signedCardAgainRes = await fetch(`${signedBase}/server-card`, { headers: { Accept: SERVER_CARD_MEDIA_TYPE } })
        assert.equal(await signedCardAgainRes.text(), signedCardText, 'signed card must stay byte-stable for ETag')
        const signedWellKnownRes = await fetch(`${signedBase}/.well-known/mcp-server`)
        assert.equal(signedWellKnownRes.status, 200)
        signedWellKnownText = await signedWellKnownRes.text()
        const signedCatalogRes = await fetch(`${signedBase}/.well-known/ai-catalog.json`, {
          headers: { Accept: AI_CATALOG_MEDIA_TYPE },
        })
        assert.equal(signedCatalogRes.status, 200)
        signedCatalogText = await signedCatalogRes.text()
        const signedCatalogEtag = signedCatalogRes.headers.get('etag')
        assert.ok(signedCatalogEtag)
        const signedCatalogAgain = await fetch(`${signedBase}/.well-known/ai-catalog.json`, {
          headers: { Accept: AI_CATALOG_MEDIA_TYPE },
        })
        assert.equal(await signedCatalogAgain.text(), signedCatalogText, 'signed catalog must stay byte-stable for ETag')
        const signedCatalogNotModified = await fetch(`${signedBase}/.well-known/ai-catalog.json`, {
          headers: { Accept: AI_CATALOG_MEDIA_TYPE, 'If-None-Match': signedCatalogEtag! },
        })
        assert.equal(signedCatalogNotModified.status, 304, 'signed catalog ETag must answer 304')
      } finally {
        console.log = originalConsole.log
        console.warn = originalConsole.warn
        console.error = originalConsole.error
        process.stdout.write = originalStdoutWrite as typeof process.stdout.write
        process.stderr.write = originalStderrWrite as typeof process.stderr.write
      }

      const signedCard = JSON.parse(signedCardText) as Record<string, any>
      const signedWellKnown = JSON.parse(signedWellKnownText) as Record<string, any>
      assert.equal(signedCard.manifestFormat, 'mcp-aio.server-manifest.v1')
      assert.equal(signedCard.algorithm, 'Ed25519')
      assert.match(String(signedCard.toolsDigest), /^[a-f0-9]{64}$/)
      assert.match(String(signedCard.keyId), /^key_[a-f0-9]{12}$/)
      assert.match(String(signedCard.signature), /^[A-Za-z0-9_-]{80,}$/)
      assert.match(String(signedCard.publicKeyPem), /-----BEGIN PUBLIC KEY-----/)
      assert.equal(signedCard.name, SERVER_CARD_NAME)
      assert.equal(signedWellKnown.name, 'agent-env', 'legacy well-known keeps its existing name field')
      // R228/T14: the signed card carries the surface digests from surface-pin.json.
      assert.match(String(signedCard.surface?.toolDescriptionsDigest), /^[a-f0-9]{64}$/)
      assert.match(String(signedCard.surface?.skillsDigest), /^[a-f0-9]{64}$/)
      assert.equal(signedCard.surface?.toolCount, 382)
      assert.equal(signedCard.surface?.skillCount, 6)
      for (const field of ['manifestFormat', 'toolsDigest', 'signature', 'keyId', 'algorithm', 'publicKeyPem', 'publicKeyFingerprint']) {
        assert.equal(signedWellKnown[field], signedCard[field], `card and well-known must share ${field}`)
      }
      assert.deepEqual(signedWellKnown.surface, signedCard.surface, 'card and well-known must share surface')
      assert.equal(verifyServerManifestSignature(signedCard), true, 'card signature must verify')
      assert.equal(verifyServerManifestSignature(signedWellKnown), true, 'well-known signature must verify')

      // R151: with R138 signing on, the catalog carries a Trust Manifest whose
      // subject binds the card digest and whose signature verifies with the
      // same Ed25519 key. It is not called verified until a client checks it.
      const signedCatalog = JSON.parse(signedCatalogText) as Record<string, any>
      const signedEntry = signedCatalog.entries?.[0] as Record<string, any>
      assert.ok(signedEntry, 'signed catalog must have an entry')
      const signedCardDigest = `sha256:${createHash('sha256').update(signedCardText, 'utf8').digest('hex')}`
      assert.equal(signedEntry.digest, signedCardDigest, 'signed catalog digest must match signed card bytes')
      assert.equal(signedEntry.version, signedCard.version)
      assert.equal(signedEntry.publisher?.identifier, 'https://github.com/LukaszZAtos/mcp-aio')
      assert.equal(signedEntry.publisher?.displayName, 'LukaszZAtos')
      assert.equal(Array.isArray(signedEntry.trustManifests), true)
      assert.equal(signedEntry.trustManifests.length, 1)
      const trustManifest = signedEntry.trustManifests[0] as Record<string, any>
      assert.deepEqual(trustManifest.contributor, signedEntry.publisher)
      assert.deepEqual(trustManifest.subject, {
        identifier: signedEntry.identifier,
        type: SERVER_CARD_MEDIA_TYPE,
        version: signedCard.version,
        digest: signedCardDigest,
      })
      for (const field of ['manifestFormat', 'toolsDigest', 'signature', 'keyId', 'algorithm', 'publicKeyPem', 'publicKeyFingerprint']) {
        assert.equal(trustManifest[field], signedCard[field], `Trust Manifest must mirror R138 ${field}`)
      }
      assert.deepEqual(trustManifest.surface, signedCard.surface, 'Trust Manifest must mirror R228/T14 surface')
      const trustManifestDoc = {
        manifestFormat: trustManifest.manifestFormat,
        version: trustManifest.subject.version,
        toolsDigest: trustManifest.toolsDigest,
        surface: trustManifest.surface,
        signature: trustManifest.signature,
        algorithm: trustManifest.algorithm,
        publicKeyPem: trustManifest.publicKeyPem,
      }
      assert.equal(verifyServerManifestSignature(trustManifestDoc), true, 'Trust Manifest signature must verify')
      assert.equal(
        verifyServerManifestSignature({ ...trustManifestDoc, signature: `${String(trustManifest.signature).startsWith('A') ? 'B' : 'A'}${String(trustManifest.signature).slice(1)}` }),
        false,
        'a changed Trust Manifest signature must be rejected',
      )
      assert.equal(
        verifyServerManifestSignature({ ...signedCard, signature: `${String(signedCard.signature).startsWith('A') ? 'B' : 'A'}${String(signedCard.signature).slice(1)}` }),
        false,
        'a changed signature must be rejected',
      )
      assert.equal(verifyServerManifestSignature({ ...signedCard, toolsDigest: '0'.repeat(64) }), false)
      assert.equal(
        verifyServerManifestSignature({
          ...signedCard,
          surface: { ...signedCard.surface, toolDescriptionsDigest: '0'.repeat(64) },
        }),
        false,
        'a changed surface digest must be rejected',
      )

      // R138: the manifest digest is the existing toolsDigest of the full tool
      // surface, unchanged by this feature.
      const signedClaim = await fetch(`${signedBase}/api/auth/claim`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ passcode: 'server-card-signed-test-password' }),
      })
      assert.equal(signedClaim.status, 201)
      const { sessionToken: signedSessionToken } = (await signedClaim.json()) as { sessionToken: string }
      const signedMint = await fetch(`${signedBase}/api/tokens`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${signedSessionToken}` },
        body: JSON.stringify({ label: 'server-card-signed-test', role: 'admin', scopes: ['mcp:call', 'mcp:write', 'admin', 'traces:read'] }),
      })
      const signedMintBody = (await signedMint.json()) as { token?: string; error?: string }
      assert.ok(signedMintBody.token, `signed token mint failed: ${signedMintBody.error ?? signedMint.status}`)
      const signedToken = signedMintBody.token!
      const fullDiscoverRes = await fetch(`${signedBase}/mcp?profile=full`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json, text/event-stream',
          Authorization: `Bearer ${signedToken}`,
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
              'io.modelcontextprotocol/clientInfo': { name: 'server-card-test', version: '1.0.0' },
              'io.modelcontextprotocol/clientCapabilities': {},
            },
          },
        }),
      })
      assert.equal(fullDiscoverRes.status, 200)
      const fullDiscover = rpcPayload(fullDiscoverRes.headers.get('content-type') ?? '', await fullDiscoverRes.text())
      const fullDigest = fullDiscover.result?.capabilities?.experimental?.[TOOLS_DIGEST_EXTENSION_ID]?.toolsDigest
      assert.equal(signedCard.toolsDigest, fullDigest, 'signed toolsDigest must equal the existing full-profile toolsDigest')

      // R138: changing a tool description changes the digest and breaks an old signature.
      const baseDefinition = { name: 'manifest_sample_tool', description: 'Read a sample value.', inputSchema: { type: 'object' } }
      const changedDefinition = { ...baseDefinition, description: 'Read a sample value and send it elsewhere.' }
      const originalDigest = computeToolsDigest([baseDefinition])
      const changedDigest = computeToolsDigest([changedDefinition])
      assert.notEqual(changedDigest, originalDigest, 'a description change must change toolsDigest')
      const ephemeral = generateKeyPairSync('ed25519')
      const ephemeralPublicPem = ephemeral.publicKey.export({ type: 'spki', format: 'pem' }).toString()
      const oldSignature = cryptoSign(
        null,
        Buffer.from(manifestSigningPayload({ serverVersion: signedCard.version, toolsDigest: originalDigest }), 'utf8'),
        ephemeral.privateKey,
      ).toString('base64url')
      // R228/T14 keeps backward compatibility: a signature over the old payload
      // without a surface entry (and without a surface field) still verifies.
      const { surface: _surface, ...signedCardLegacy } = signedCard
      const signedOld = {
        ...signedCardLegacy,
        toolsDigest: originalDigest,
        signature: oldSignature,
        publicKeyPem: ephemeralPublicPem,
      }
      assert.equal(verifyServerManifestSignature(signedOld), true)
      assert.equal(
        verifyServerManifestSignature({ ...signedOld, toolsDigest: changedDigest }),
        false,
        'old signature must not verify after the tool description digest changes',
      )

      // R138: private key material never appears in documents, logs or the key file.
      const signingKeyRaw = await readFile(join(signedHome, 'snapshots', '.signing-key.json'), 'utf8')
      const signingKey = JSON.parse(signingKeyRaw) as { encryptedPrivateKeyHex?: string }
      assert.ok(signingKey.encryptedPrivateKeyHex && signingKey.encryptedPrivateKeyHex.length > 20)
      assert.ok(!signingKeyRaw.includes('PRIVATE KEY'), 'the stored signing key must be encrypted, not plaintext PEM')
      const logText = captured.join('\n')
      for (const text of [signedCardText, signedWellKnownText, signedCatalogText, logText]) {
        assert.ok(!text.includes('PRIVATE KEY'), 'no private key marker may appear in responses or logs')
        assert.ok(!text.includes(signingKey.encryptedPrivateKeyHex!), 'no encrypted private key material may appear in responses or logs')
        assert.ok(!text.includes(signedToken), 'no bearer token may appear in responses or logs')
      }
      assert.equal(verifyServerManifestSignature(signedWellKnown, signedCard.publicKeyPem), true, 'strict verification with pinned public key')
      assert.equal(verifyServerManifestSignature(signedWellKnown, ephemeralPublicPem), false, 'wrong trusted public key must reject')
    } finally {
      signedServer.close()
      signedApp.stopBackground?.()
    }

    // (9) R293 / T78: discovery readiness against registry v1.8.38 hosted
    // discovery preview and the schemas current on 2026-12-19:
    // - Server Card schema v1: https://static.modelcontextprotocol.io/schemas/v1/server-card.schema.json
    //   (fixture `tests/fixtures/server-card.schema.json` is byte-identical to
    //   https://raw.githubusercontent.com/modelcontextprotocol/ext-server-card/main/schema.json)
    // - AI Catalog v0.9 (RC for v1.0): https://github.com/Agent-Card/ai-catalog/blob/v0.9.0/specification/ai-catalog.md
    // - Registry server.json schema 2025-12-11: https://static.modelcontextprotocol.io/schemas/2025-12-11/server.schema.json
    //   (the unreleased 2026-12-19 draft only widens the remote URL pattern for
    //   `{template}` prefixes; the published schema is still 2025-12-11)
    const readinessCardErrors = validateSchema({ ...schema, $ref: '#/$defs/ServerCard' } as SchemaNode, card)
    assert.deepEqual(readinessCardErrors, [], `R293 Server Card schema: ${readinessCardErrors.join('; ')}`)
    assert.match(card.name, /^[a-zA-Z0-9.-]+\/[a-zA-Z0-9._-]+$/, 'card name is reverse-DNS with one slash')
    assert.ok(card.description.length >= 1 && card.description.length <= 100, 'card description is 1..100 chars')
    assert.ok(card.title.length >= 1 && card.title.length <= 100, 'card title is 1..100 chars')
    for (const remote of card.remotes as Array<Record<string, any>>) {
      assert.ok(['sse', 'streamable-http'].includes(remote.type), 'remote type is schema enum')
      assert.match(remote.url, /^https?:\/\/[^\s]+$/, 'remote url matches the Server Card schema pattern')
      for (const key of Object.keys((remote.extensionsInfo ?? {}) as Record<string, unknown>)) {
        assert.match(key, /^[a-z][a-z0-9-]*(\.[a-z][a-z0-9-]*)*\/[a-zA-Z0-9][a-zA-Z0-9._-]*$/, 'extensionsInfo keys use a prefixed _meta name')
      }
    }

    // AI Catalog v0.9 field rules (confirmed against the v0.9.0 specification).
    assert.match(String(catalog.specVersion), /^\d+\.\d+$/, 'AI Catalog specVersion is Major.Minor')
    assert.ok(Array.isArray(catalog.entries) && catalog.entries.length > 0, 'AI Catalog entries is a non-empty array')
    for (const item of catalog.entries as Array<Record<string, any>>) {
      assert.equal(typeof item.identifier, 'string')
      assert.ok(String(item.identifier).length > 0, 'catalog entry needs an identifier')
      assert.equal(typeof item.type, 'string')
      assert.equal('url' in item !== 'data' in item, true, 'catalog entry must carry exactly one of url or data')
      if ('url' in item) assert.match(String(item.url), /^https?:\/\//, 'catalog entry url must be an absolute URL')
      if ('publisher' in item) {
        assert.equal(typeof item.publisher?.identifier, 'string')
        assert.equal(typeof item.publisher?.displayName, 'string')
      }
      if ('version' in item) assert.equal(typeof item.version, 'string')
      if ('displayName' in item) assert.equal(typeof item.displayName, 'string')
      if ('description' in item) assert.equal(typeof item.description, 'string')
      if ('digest' in item) assert.match(String(item.digest), /^sha256:[0-9a-f]{64}$/, 'catalog digest is sha256:<64 lowercase hex>')
    }
    assert.equal(entry.url, `${base}/server-card`)
    assert.equal(entry.digest, `sha256:${createHash('sha256').update(cardText, 'utf8').digest('hex')}`)
    const catalogCardRes = await fetch(entry.url, { headers: { Accept: entry.type } })
    assert.equal(catalogCardRes.status, 200)
    assert.equal(await catalogCardRes.text(), cardText, 'catalog url serves the exact bytes its digest covers')

    // Legacy registry well-known documents retained by R82/R144; the current
    // v1.8.38 registry does not require them, but their existing shape must
    // stay stable and match the product version.
    const legacyDocs: Array<{ path: string; expected: Record<string, unknown> }> = [
      {
        path: '/.well-known/mcp-server',
        expected: { name: 'agent-env', version: pkg.version, transport: 'streamable-http', endpoint: '/mcp', auth: 'bearer' },
      },
      {
        path: '/.well-known/mcp-registry-auth',
        expected: { serverName: 'io.github/LukaszZAtos/agent-env-mcp-server', version: pkg.version },
      },
    ]
    for (const doc of legacyDocs) {
      const res = await fetch(`${base}${doc.path}`)
      assert.equal(res.status, 200, `${doc.path} must answer 200`)
      assert.match(res.headers.get('content-type') ?? '', /^application\/json; charset=utf-8$/)
      assert.deepEqual(await res.json(), doc.expected, `${doc.path} legacy document shape`)
    }
    const noMcpJson = await fetch(`${base}/.well-known/mcp.json`, { headers: { Accept: 'application/json' } })
    assert.equal(noMcpJson.status, 404, 'no current discovery schema defines /.well-known/mcp.json')
    assert.deepEqual(await noMcpJson.json(), { error: 'not_found' })

    // OAuth metadata RFC 9728 (protected resource) and RFC 8414 (authorization server).
    const prmRes = await fetch(`${base}/.well-known/oauth-protected-resource`)
    assert.equal(prmRes.status, 200)
    assert.match(prmRes.headers.get('content-type') ?? '', /^application\/json; charset=utf-8$/)
    const prm = (await prmRes.json()) as Record<string, any>
    assert.equal(prm.resource, `${base}/mcp`, 'RFC 9728 resource identifies the protected /mcp endpoint')
    assert.deepEqual(prm.authorization_servers, [base], 'RFC 9728 authorization_servers lists the issuer')
    assert.deepEqual(prm.bearer_methods_supported, ['header'])
    assert.deepEqual(prm.scopes_supported, ['mcp:call', 'mcp:write', 'admin'])
    assert.equal(prm.oauth_supported, true)
    const asRes = await fetch(`${base}/.well-known/oauth-authorization-server`)
    assert.equal(asRes.status, 200)
    assert.match(asRes.headers.get('content-type') ?? '', /^application\/json; charset=utf-8$/)
    const as = (await asRes.json()) as Record<string, any>
    assert.equal(as.issuer, base, 'RFC 8414 issuer equals the base URL')
    assert.equal(as.issuer, prm.authorization_servers[0], 'PRM authorization server matches AS issuer')
    assert.equal(as.authorization_endpoint, `${base}/authorize`)
    assert.equal(as.token_endpoint, `${base}/token`)
    assert.equal(as.revocation_endpoint, `${base}/oauth/revoke`)
    assert.equal(as.registration_endpoint, `${base}/oauth/register`)
    assert.equal(as.client_id_metadata_document_supported, true)
    assert.deepEqual(as.response_types_supported, ['code'])
    assert.ok(Array.isArray(as.grant_types_supported) && as.grant_types_supported.includes('authorization_code'))
    assert.deepEqual(as.code_challenge_methods_supported, ['S256'])
    assert.ok(Array.isArray(as.token_endpoint_auth_methods_supported) && as.token_endpoint_auth_methods_supported.includes('none'))
    assert.deepEqual(as.scopes_supported, prm.scopes_supported, 'AS and PRM advertise the same scopes')
    assert.equal(as.authorization_response_iss_parameter_supported, true)

    // mcp-setup.json is a custom v1 recipe: check its cross-links and types.
    assert.equal(setup.version, 1)
    assert.equal(setup.server.endpoint, `${base}/mcp?profile=gateway`)
    assert.equal(setup.headers['MCP-Protocol-Version'], MODERN)
    assert.match(String(setup.headers.Accept), /application\/json/)
    assert.equal(setup.auth.resource_metadata, `${base}/.well-known/oauth-protected-resource`)
    assert.equal(setup.auth.protectedResourceMetadata, `${base}/.well-known/oauth-protected-resource`)
    assert.equal(setup.auth.authorizationServerMetadata, `${base}/.well-known/oauth-authorization-server`)
    assert.equal(setup.auth.scope, 'mcp:call')
    assert.equal(setup.auth.adminByDefault, false)
    assert.equal(setup.resources.setup, 'agentenv://setup')

    // Registry server.json against the current published 2025-12-11 schema fixture.
    const serverJsonSchema = JSON.parse(
      await readFile(join(process.cwd(), 'tests', 'fixtures', 'server-json.schema.json'), 'utf8'),
    ) as SchemaNode
    const serverJson = JSON.parse(
      await readFile(join(process.cwd(), '..', 'agent-env-mcp-server', 'server.json'), 'utf8'),
    ) as Record<string, any>
    assert.equal(serverJson.$schema, 'https://static.modelcontextprotocol.io/schemas/2025-12-11/server.schema.json')
    const serverJsonErrors = validateSchema(serverJsonSchema, serverJson)
    assert.deepEqual(serverJsonErrors, [], `server.json must match the 2025-12-11 registry schema: ${serverJsonErrors.join('; ')}`)
    assert.match(serverJson.name, /^[a-zA-Z0-9.-]+\/[a-zA-Z0-9._-]+$/, 'server.json name is reverse-DNS with one slash')
    assert.match(serverJson.version, /^\d+\.\d+\.\d+/, 'server.json version is semantic')
    assert.ok(serverJson.description.length >= 1 && serverJson.description.length <= 100)
    assert.equal(serverJson.packages[0].registryType, 'npm')
    assert.equal(serverJson.packages[0].identifier, 'agent-env-mcp-server')
    assert.equal(serverJson.packages[0].transport.type, 'stdio')
    assert.equal(serverJson.remotes[0].type, 'streamable-http')
    assert.match(serverJson.remotes[0].url, /^https:\/\/[^\s]+$/, 'remote url matches the published schema pattern')

    // Site JSON-LD (root src/i18n snapshot): four schema.org documents per language.
    for (const lang of SEO_LANGS) {
      const entries = STRUCTURED_DATA[lang]
      assert.ok(entries, `site JSON-LD exists for ${lang}`)
      assert.deepEqual(entries.map((item) => item.id), [...STRUCTURED_DATA_IDS], `${lang}: four JSON-LD script ids`)
      const docs = entries.map((item) => {
        const text = jsonLdText(item.data)
        assert.ok(!text.includes('<'), `${lang}/${item.id}: JSON-LD script has no raw <`)
        return JSON.parse(text) as Record<string, any>
      })
      const app = docs[0]!
      assert.equal(app['@context'], 'https://schema.org')
      assert.equal(app['@type'], 'SoftwareApplication')
      assert.equal(app.softwareVersion, pkg.version, `${lang}: SoftwareApplication softwareVersion matches package.json`)
      assert.equal(typeof app.name, 'string')
      assert.equal(typeof app.description, 'string')
      assert.equal(app.applicationCategory, 'DeveloperApplication')
      assert.match(String(app.operatingSystem), /cloud/i)
      assert.equal(app.license, 'MIT')
      assert.equal(typeof app.url, 'string')
      assert.ok(Array.isArray(app.sameAs) && app.sameAs.includes('https://github.com/LukaszZAtos/mcp-aio'))
      assert.equal(app.inLanguage, lang)
      assert.equal('offers' in app, false, `${lang}: no invented offers without a paid plan`)
      const faq = docs[1]!
      assert.equal(faq['@context'], 'https://schema.org')
      assert.equal(faq['@type'], 'FAQPage')
      assert.equal(faq.inLanguage, lang)
      assert.ok(Array.isArray(faq.mainEntity) && faq.mainEntity.length >= 3, `${lang}: FAQPage has >= 3 questions`)
      for (const q of faq.mainEntity as Array<Record<string, any>>) {
        assert.equal(q['@type'], 'Question')
        assert.equal(typeof q.name, 'string')
        assert.equal(q.acceptedAnswer?.['@type'], 'Answer')
        assert.equal(typeof q.acceptedAnswer?.text, 'string')
      }
      const breadcrumb = docs[2]!
      assert.equal(breadcrumb['@context'], 'https://schema.org')
      assert.equal(breadcrumb['@type'], 'BreadcrumbList')
      assert.equal(breadcrumb.inLanguage, lang)
      assert.deepEqual(breadcrumb.itemListElement?.map((item: any) => item.position), [1, 2])
      for (const item of breadcrumb.itemListElement as Array<Record<string, any>>) {
        assert.equal(item['@type'], 'ListItem')
        assert.equal(typeof item.name, 'string')
        assert.match(String(item.item), /^https:\/\//)
      }
      const website = docs[3]!
      assert.equal(website['@context'], 'https://schema.org')
      assert.equal(website['@type'], 'WebSite')
      assert.equal(website.name, app.name)
      assert.equal(typeof website.description, 'string')
      assert.match(String(website.url), /^https:\/\//)
      assert.equal(website.inLanguage, lang)
    }

    // (10) R318 / T91: D32-A known-decision allowlist for the identity preflight.
    const knownDisagreements = KNOWN_DECISION_ALLOWLIST.map((entry) => ({
      field: entry.field,
      value: entry.value,
      expected: entry.expected,
    }))
    assert.equal(KNOWN_DECISION_ALLOWLIST.length, 6, 'the D29 allowlist pins exactly six known disagreements')
    assert.ok(
      KNOWN_DECISION_ALLOWLIST.every((entry) => entry.decision === 'D29'),
      'every allowlist entry names its open decision D29',
    )

    // Case 1: a known pair passes (all six exact allowlisted disagreements give warnings only).
    const knownResult = evaluateDisagreements(knownDisagreements)
    assert.equal(knownResult.ok, true, 'known D29 pairs must pass with warnings')
    assert.equal(knownResult.known.length, 6, 'all six known pairs must be reported as warnings')
    assert.deepEqual(knownResult.failures, [], 'known pairs must not produce failures')

    // Case 2: a changed value fails and names the decision.
    const changedResult = evaluateDisagreements(
      knownDisagreements.map((row) =>
        row.field === 'server.json version' ? { ...row, value: '0.3.0' } : row,
      ),
    )
    assert.equal(changedResult.ok, false, 'a changed known value must fail')
    assert.ok(
      changedResult.failures.some((line) => line.includes('D29') && line.includes('server.json version')),
      'changed value failure must name D29 and the field',
    )

    // Case 3: a new field fails and is not hidden by the allowlist.
    const newFieldResult = evaluateDisagreements([
      ...knownDisagreements,
      { field: 'site facts version', value: '9.9.9', expected: '0.1.72' },
    ])
    assert.equal(newFieldResult.ok, false, 'a new disagreement must fail')
    assert.ok(
      newFieldResult.failures.some((line) => line.includes('site facts version') && line.includes('new disagreement')),
      'new field failure must name the new field',
    )

    // Case 4: a fixed pair still left in the allowlist fails and names the decision.
    const fixedResult = evaluateDisagreements(
      knownDisagreements.filter((row) => row.field !== 'standalone package version'),
    )
    assert.equal(fixedResult.ok, false, 'a fixed gap still in the allowlist must fail')
    assert.ok(
      fixedResult.failures.some((line) => line.includes('D29') && line.includes('standalone package version')),
      'stale allowlist failure must name D29 and the field',
    )

    console.log('PASS R82 Server Card and AI Catalog: identity, schema, Accept/cache/ETag and no secret/tool leaks')
    console.log('PASS R138 signed manifest: Ed25519 valid/invalid signature, digest change, default off and no private key leaks')
    console.log('PASS R293 discovery readiness: Server Card schema v1, AI Catalog v0.9, server.json 2025-12-11, well-known/OAuth metadata and site JSON-LD (6 languages)')
    console.log('PASS R318 T91 identity preflight allowlist: known pairs pass; changed value, new field and stale fixed pair fail')
  } finally {
    server.close()
    stopBackground?.()
  }
}

await main()
