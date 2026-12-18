/**
 * MCP Apps suite (extension io.modelcontextprotocol/ui, 2026-01-26).
 *
 * Checks:
 * - a host that does not declare MCP Apps gets the same three read tools
 *   without `_meta.ui`, and each tool returns normal text + structuredContent;
 * - a host that declares `io.modelcontextprotocol/ui` with
 *   `text/html;profile=mcp-app` gets `_meta.ui.resourceUri` on those tools;
 * - the three `ui://` resources answer `resources/read` with the MCP Apps
 *   MIME type, a self-contained HTML document, CSP-friendly markup and
 *   `prefers-reduced-motion`;
 * - a missing `path` on `mcp_apps_diff` uses the R3 elicitation path
 *   (`input_required`) for a client with elicitation, and INVALID_ARGUMENTS
 *   otherwise;
 * - AGENT_ENV_MCP_APPS=off is a server-side kill switch.
 *
 * Run from console/:
 *   npx tsx tests/mcp-apps.test.ts
 */
import assert from 'node:assert/strict'
import { mkdir, rm } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

import { config } from '../agent-env-mcp-server/src/config.js'
import type { Config } from '../agent-env-mcp-server/src/config.js'
import {
  MCP_APPS_EXTENSION_ID,
  MCP_APPS_MIME_TYPE,
  MCP_APPS_RESOURCES,
} from '../agent-env-mcp-server/src/mcp-apps/spec.js'
import {
  ElicitationUrlError,
  URL_ELICITATION_KEY,
  completeUrlElicitation,
  completeUrlElicitationOnRetry,
  registerUrlElicitation,
  urlElicitation,
  urlElicitationIdFor,
  validateElicitationUrl,
} from '../agent-env-mcp-server/src/lib/elicitation.js'

const consoleRoot = join(dirname(fileURLToPath(import.meta.url)), '..')
const MODERN = '2026-07-28'
const UI_CAPABILITIES = {
  extensions: {
    [MCP_APPS_EXTENSION_ID]: { mimeTypes: [MCP_APPS_MIME_TYPE] },
  },
}

const EXPECTED_TOOL_URIS: Record<string, string> = {
  mcp_apps_status: MCP_APPS_RESOURCES.serverStatus,
  mcp_apps_diff: MCP_APPS_RESOURCES.diff,
  mcp_apps_budget: MCP_APPS_RESOURCES.budget,
}

function homeConfig(home: string): Config {
  return {
    ...config,
    home,
    workspaceDir: consoleRoot,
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
    goldenRunsFile: join(home, 'golden', 'runs.jsonl'),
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
  }
}

function payloadOf(contentType: string, text: string): Record<string, unknown> {
  if (!contentType.includes('text/event-stream')) return JSON.parse(text) as Record<string, unknown>
  const data = text
    .split('\n')
    .filter((line) => line.startsWith('data:'))
    .map((line) => line.slice(5).trim())
    .filter(Boolean)
  return JSON.parse(data[data.length - 1] ?? '{}') as Record<string, unknown>
}

interface ToolDefinition {
  name: string
  description?: string
  outputSchema?: Record<string, unknown>
  _meta?: { ui?: { resourceUri?: string; visibility?: string[] } }
}

async function main(): Promise<void> {
  const home = join('/tmp', `mcp-apps-test-${Date.now()}`)
  await mkdir(home, { recursive: true })
  const { createMcpAioApp } = await import('../server.js')
  const { app, stopBackground } = await createMcpAioApp(homeConfig(home), { disableScheduler: true })
  const server = app.listen(0, '127.0.0.1')
  await new Promise<void>((done) => server.once('listening', () => done()))
  const address = server.address()
  if (!address || typeof address !== 'object') throw new Error('the app did not bind a port')
  const base = `http://127.0.0.1:${address.port}`

  try {
    const claim = await fetch(`${base}/api/auth/claim`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ passcode: 'mcp-apps-test-password' }),
    })
    assert.equal(claim.status, 201, 'auth claim must succeed')
    const { sessionToken } = (await claim.json()) as { sessionToken: string }
    const minted = await fetch(`${base}/api/tokens`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${sessionToken}` },
      body: JSON.stringify({
        label: 'mcp-apps-test',
        role: 'admin',
        scopes: ['mcp:call', 'memory:read', 'memory:write', 'traces:read'],
      }),
    })
    const mintedBody = (await minted.json()) as { token?: string; error?: string }
    assert.ok(mintedBody.token, `token mint failed: ${mintedBody.error ?? minted.status}`)
    const token = mintedBody.token!

    const rpc = async (
      method: string,
      params: Record<string, unknown>,
      options: { capabilities?: Record<string, unknown>; toolName?: string } = {},
    ): Promise<{ status: number; result: Record<string, any>; payload: Record<string, any> }> => {
      const response = await fetch(`${base}/mcp?profile=full`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json, text/event-stream',
          Authorization: `Bearer ${token}`,
          'MCP-Protocol-Version': MODERN,
          'Mcp-Method': method,
          ...(options.toolName ? { 'Mcp-Name': options.toolName } : {}),
        },
        body: JSON.stringify({
          jsonrpc: '2.0',
          id: 1,
          method,
          params: {
            ...params,
            _meta: {
              'io.modelcontextprotocol/protocolVersion': MODERN,
              'io.modelcontextprotocol/clientInfo': { name: 'mcp-apps-test', version: '1.0.0' },
              'io.modelcontextprotocol/clientCapabilities': options.capabilities ?? {},
            },
          },
        }),
      })
      const text = await response.text()
      const payload = payloadOf(response.headers.get('content-type') ?? '', text) as Record<string, any>
      return { status: response.status, result: (payload.result ?? {}) as Record<string, any>, payload }
    }

    const callTool = (
      name: string,
      args: Record<string, unknown>,
      capabilities: Record<string, unknown> = {},
    ) => rpc('tools/call', { name, arguments: args }, { capabilities, toolName: name })

    // 1. Fallback: no MCP Apps capability -> normal tools, no `_meta.ui`.
    const plainList = await rpc('tools/list', {}, { capabilities: {} })
    assert.equal(plainList.status, 200, 'tools/list without MCP Apps must answer 200')
    const plainTools = (plainList.result.tools ?? []) as ToolDefinition[]
    for (const [name, uri] of Object.entries(EXPECTED_TOOL_URIS)) {
      const tool = plainTools.find((entry) => entry.name === name)
      assert.ok(tool, `${name} must be listed without MCP Apps`)
      assert.ok(tool.outputSchema, `${name} must declare outputSchema`)
      assert.equal(tool._meta?.ui?.resourceUri, undefined, `${name} must not advertise _meta.ui to a host without MCP Apps`)
      assert.ok(!uri.startsWith('') || uri.length > 0)
    }
    let uiMetaCount = 0
    for (const tool of plainTools) if (tool._meta?.ui?.resourceUri) uiMetaCount += 1
    assert.equal(uiMetaCount, 0, 'no tool may carry _meta.ui without the MCP Apps capability')

    // 2. Declared MCP Apps capability -> `_meta.ui.resourceUri` on the three tools.
    const appsList = await rpc('tools/list', {}, { capabilities: UI_CAPABILITIES })
    assert.equal(appsList.status, 200, 'tools/list with MCP Apps must answer 200')
    const appsTools = (appsList.result.tools ?? []) as ToolDefinition[]
    for (const [name, uri] of Object.entries(EXPECTED_TOOL_URIS)) {
      const tool = appsTools.find((entry) => entry.name === name)
      assert.ok(tool, `${name} must be listed with MCP Apps`)
      assert.equal(tool._meta?.ui?.resourceUri, uri, `${name} must carry _meta.ui.resourceUri=${uri}`)
      assert.ok(Array.isArray(tool._meta?.ui?.visibility) && tool._meta!.ui!.visibility!.includes('model'))
      assert.ok(tool._meta!.ui!.visibility!.includes('app'))
    }

    // 3. The three tools work without the UI and return text + structuredContent.
    for (const capabilities of [{}, UI_CAPABILITIES]) {
      const status = await callTool('mcp_apps_status', {}, capabilities)
      assert.equal(status.status, 200)
      assert.equal(status.result.isError, undefined, `mcp_apps_status failed: ${JSON.stringify(status.result)}`)
      assert.ok(status.result.structuredContent, 'mcp_apps_status must return structuredContent without a UI')
      assert.equal(typeof status.result.structuredContent.tools?.total, 'number')
      assert.ok(status.result.structuredContent.tools.total >= 367)
      assert.ok(status.result.structuredContent.tools.profiles.length >= 7)
      assert.ok(status.result.structuredContent.server.version)
      const statusText = status.result.content?.[0]?.text
      assert.deepEqual(JSON.parse(statusText), status.result.structuredContent, 'text and structuredContent must agree')

      const diff = await callTool('mcp_apps_diff', { path: 'README.md' }, capabilities)
      assert.equal(diff.status, 200)
      assert.equal(diff.result.isError, undefined, `mcp_apps_diff failed: ${JSON.stringify(diff.result)}`)
      assert.equal(typeof diff.result.structuredContent.diff, 'string')
      assert.ok(Array.isArray(diff.result.structuredContent.hunks))
      assert.equal(typeof diff.result.structuredContent.stats?.files, 'number')

      const budget = await callTool('mcp_apps_budget', {}, capabilities)
      assert.equal(budget.status, 200)
      assert.equal(budget.result.isError, undefined, `mcp_apps_budget failed: ${JSON.stringify(budget.result)}`)
      assert.ok(Array.isArray(budget.result.structuredContent.envelopes))
      assert.equal(typeof budget.result.structuredContent.totals?.spendUsd, 'number')
    }

    // 4. UI resources: discovery and read with the MCP Apps MIME type.
    const resourcesList = await rpc('resources/list', {}, { capabilities: UI_CAPABILITIES })
    assert.equal(resourcesList.status, 200)
    const listedResources = (resourcesList.result.resources ?? []) as Array<{ uri: string; mimeType?: string }>
    for (const uri of Object.values(EXPECTED_TOOL_URIS)) {
      const listed = listedResources.find((entry) => entry.uri === uri)
      assert.ok(listed, `${uri} must be in resources/list`)
      assert.equal(listed.mimeType, MCP_APPS_MIME_TYPE)
    }
    for (const [uri, extraCheck] of [
      [MCP_APPS_RESOURCES.serverStatus, 'Last eval'],
      [MCP_APPS_RESOURCES.diff, 'Unified diff'],
      [MCP_APPS_RESOURCES.budget, 'Budget envelopes'],
    ] as const) {
      const read = await rpc('resources/read', { uri }, { capabilities: UI_CAPABILITIES, toolName: uri })
      assert.equal(read.status, 200, `resources/read ${uri} must answer 200`)
      const content = read.result.contents?.[0] as
        | { uri?: string; mimeType?: string; text?: string; _meta?: { ui?: { prefersBorder?: boolean } } }
        | undefined
      assert.ok(content, `${uri} must return one content item`)
      assert.equal(content.uri, uri)
      assert.equal(content.mimeType, MCP_APPS_MIME_TYPE, `${uri} must use the MCP Apps MIME type`)
      assert.equal(content._meta?.ui?.prefersBorder, true, `${uri} must carry _meta.ui.prefersBorder`)
      const html = content.text ?? ''
      assert.ok(html.startsWith('<!DOCTYPE html>'), `${uri} must be an HTML5 document`)
      assert.ok(html.includes('<meta http-equiv="Content-Security-Policy"'), `${uri} must carry its own CSP meta tag`)
      assert.ok(html.includes('prefers-reduced-motion'), `${uri} must respect prefers-reduced-motion`)
      assert.ok(html.includes('ui/initialize'), `${uri} must initialize with the host over postMessage`)
      assert.ok(html.includes('ui/notifications/initialized'), `${uri} must send the initialized notification`)
      assert.ok(html.includes('ui/notifications/tool-result'), `${uri} must render the tool result notification`)
      assert.ok(html.includes(extraCheck), `${uri} must contain its view content`)
      assert.ok(!/https?:\/\//i.test(html), `${uri} must not load external resources`)
    }

    // 5. Missing read parameter uses the R3 elicitation path, not a new one.
    const elicited = await callTool('mcp_apps_diff', {}, { elicitation: {} })
    assert.equal(elicited.status, 200)
    assert.equal(elicited.result.resultType, 'input_required', 'missing path must ask with input_required')
    const request = elicited.result.inputRequests?.path as
      | { method?: string; params?: { message?: string; requestedSchema?: { properties?: Record<string, unknown> } } }
      | undefined
    assert.ok(request, 'input_required must embed one form under "path"')
    assert.equal(request.method, 'elicitation/create')
    assert.ok(request.params?.requestedSchema?.properties?.path)
    assert.ok(typeof elicited.result.requestState === 'string' && elicited.result.requestState.length > 20)

    const noElicit = await callTool('mcp_apps_diff', {}, {})
    assert.equal(noElicit.result.isError, true, 'a client without elicitation keeps the validation error')
    const noElicitBody = JSON.parse(noElicit.result.content?.[0]?.text ?? '{}')
    assert.equal(noElicitBody.code, 'INVALID_ARGUMENTS')
    assert.ok(typeof noElicitBody.hint === 'string' && noElicitBody.hint.includes('path'))

    // R150: form mode needs form capability; URL-only or an explicit form
    // declaration follow the capability object rules.
    for (const [label, capabilities] of [
      ['form-only', { elicitation: { form: {} } }],
      ['form-and-url', { elicitation: { form: {}, url: {} } }],
    ] as const) {
      const formAsk = await callTool('mcp_apps_diff', {}, capabilities)
      assert.equal(formAsk.result.resultType, 'input_required', `${label} client must still get form elicitation`)
      assert.ok(formAsk.result.inputRequests?.path, `${label} client must get the path form`)
    }
    const urlOnly = await callTool('mcp_apps_diff', {}, { elicitation: { url: {} } })
    assert.equal(urlOnly.result.isError, true, 'a URL-only client must not be asked for a form field')
    assert.notEqual(urlOnly.result.resultType, 'input_required')
    const urlOnlyBody = JSON.parse(urlOnly.result.content?.[0]?.text ?? '{}')
    assert.equal(urlOnlyBody.code, 'INVALID_ARGUMENTS')

    // R150: URL elicitation hard validation and result shape.
    const notHttps = validateElicitationUrl('http://pay.example/checkout')
    assert.equal(notHttps.ok, false)
    if (!notHttps.ok) assert.equal(notHttps.reason, 'not_https')
    const withCredentials = validateElicitationUrl('https://user:pass@pay.example/checkout')
    assert.equal(withCredentials.ok, false)
    if (!withCredentials.ok) assert.equal(withCredentials.reason, 'credentials')
    for (const badUrl of [
      'https://pay.example/checkout?token=secret-value-123',
      'https://pay.example/checkout?api_key=abc',
      'https://pay.example/checkout#access_token=secret-value-123',
      'https://pay.example/checkout#sk-live-1234567890abcdef',
    ]) {
      const rejected = validateElicitationUrl(badUrl)
      assert.equal(rejected.ok, false, `URL with sensitive data must be rejected: ${badUrl}`)
      if (!rejected.ok) assert.equal(rejected.reason, 'sensitive_data')
    }
    assert.equal(validateElicitationUrl('https://pay.example/checkout/session-safe', { allowedHosts: [] }).ok, true)
    const allowed = validateElicitationUrl('https://pay.example/checkout/session-safe', { allowedHosts: ['pay.example'] })
    assert.equal(allowed.ok, true, 'allowlisted host must pass')
    const blockedHost = validateElicitationUrl('https://evil.example/checkout', { allowedHosts: ['pay.example'] })
    assert.equal(blockedHost.ok, false)
    if (!blockedHost.ok) assert.equal(blockedHost.reason, 'host_not_allowed')
    const safeUrl = 'https://pay.example/checkout/session-safe'
    const built = urlElicitation({
      message: 'Open the HTTPS payment page.',
      url: safeUrl,
      requestState: 'signed-state-value',
      structuredContent: { code: 'PAYMENT_REQUIRED', payment_required: { autoPay: false } },
      meta: { paid: { autoPay: false } },
    }) as Record<string, any>
    assert.equal(built.resultType, 'input_required')
    const builtRequest = built.inputRequests?.[URL_ELICITATION_KEY]
    assert.equal(builtRequest?.method, 'elicitation/create')
    assert.equal(builtRequest?.params?.mode, 'url')
    assert.equal(builtRequest?.params?.url, safeUrl)
    assert.equal(builtRequest?.params?.message, 'Open the HTTPS payment page.')
    const expectedElicitationId = urlElicitationIdFor('signed-state-value')
    assert.equal(builtRequest?.params?.elicitationId, expectedElicitationId)
    assert.equal(built.requestState, 'signed-state-value')
    assert.equal(built.structuredContent?.payment_required?.autoPay, false)
    assert.equal(built._meta?.paid?.autoPay, false)
    assert.throws(
      () => urlElicitation({ message: 'Open', url: 'https://user:pass@pay.example/pay', requestState: 's' }),
      (error: unknown) => error instanceof ElicitationUrlError && !String(error.message).includes('user:pass'),
      'unsafe URL must throw a clear error without echoing credentials',
    )

    // R158: notifications/elicitation/complete once per URL elicitation
    // (accepted, rejected, timeout), never for a client without URL mode.
    const notice = (id: string) => ({
      method: 'notifications/elicitation/complete',
      params: { elicitationId: id },
    })
    const fakeContext = (
      capabilities: Record<string, unknown>,
      action?: 'accept' | 'decline' | 'cancel',
      elicitationId?: string,
    ) =>
      ({
        mcpReq: {
          envelope: {
            'io.modelcontextprotocol/protocolVersion': MODERN,
            'io.modelcontextprotocol/clientCapabilities': capabilities,
          },
          ...(action ? { inputResponses: { [URL_ELICITATION_KEY]: { action } } } : {}),
          requestState: () => ({ eid: elicitationId }),
        },
      }) as never
    const seenNotifications: unknown[] = []
    const sender = async (id: string): Promise<void> => {
      seenNotifications.push(notice(id))
    }

    // No URL capability: not tracked and no notification on retry.
    assert.equal(
      registerUrlElicitation({
        elicitationId: 'el_no_url_support',
        ctx: fakeContext({ elicitation: { form: {} } }),
        sender,
      }),
      false,
    )
    assert.equal(
      await completeUrlElicitationOnRetry({
        ctx: fakeContext({ elicitation: { form: {} } }, 'accept', 'el_no_url_support'),
        sender,
      }),
      false,
    )
    assert.equal(seenNotifications.length, 0, 'form-only client must not get URL completion')

    // Accepted answer sends exactly one notification and only the id.
    const acceptedId = 'el_r158_accepted'
    assert.equal(
      registerUrlElicitation({ elicitationId: acceptedId, ctx: fakeContext({ elicitation: { url: {} } }), sender }),
      true,
    )
    assert.equal(
      await completeUrlElicitationOnRetry({
        ctx: fakeContext({ elicitation: { url: {} } }, 'accept', acceptedId),
        sender,
      }),
      true,
    )
    assert.equal(
      await completeUrlElicitationOnRetry({
        ctx: fakeContext({ elicitation: { url: {} } }, 'accept', acceptedId),
        sender,
      }),
      false,
      'a second answer must not send a second completion',
    )

    // Declined and cancelled answers also complete the elicitation once.
    for (const action of ['decline', 'cancel'] as const) {
      const rejectedId = `el_r158_${action}`
      registerUrlElicitation({ elicitationId: rejectedId, ctx: fakeContext({ elicitation: { url: {} } }), sender })
      assert.equal(
        await completeUrlElicitationOnRetry({
          ctx: fakeContext({ elicitation: { url: {} } }, action, rejectedId),
          sender,
        }),
        true,
      )
      assert.equal(
        await completeUrlElicitation({ elicitationId: rejectedId, outcome: 'timeout', sender }),
        false,
        `${action} completion must win over the timeout`,
      )
    }

    // Timeout sends the same notification once when the state expires.
    const timeoutId = 'el_r158_timeout'
    registerUrlElicitation({
      elicitationId: timeoutId,
      ctx: fakeContext({ elicitation: { url: {} } }),
      expiresAt: Date.now() + 20,
      sender,
    })
    await new Promise((resolve) => setTimeout(resolve, 80))
    assert.equal(
      await completeUrlElicitation({ elicitationId: timeoutId, outcome: 'accepted', sender }),
      false,
      'a timed-out elicitation must not complete twice',
    )
    assert.deepEqual(seenNotifications, [
      notice(acceptedId),
      notice('el_r158_decline'),
      notice('el_r158_cancel'),
      notice(timeoutId),
    ])
    const serializedNotices = JSON.stringify(seenNotifications)
    assert.equal(serializedNotices.includes('pay.example'), false, 'completion must not carry the URL')
    assert.equal(serializedNotices.includes('signed-state-value'), false, 'completion must not carry requestState')

    // 6. Server-side kill switch keeps every host text-only.
    process.env.AGENT_ENV_MCP_APPS = 'off'
    try {
      const offList = await rpc('tools/list', {}, { capabilities: UI_CAPABILITIES })
      const offTools = (offList.result.tools ?? []) as ToolDefinition[]
      assert.ok(offTools.some((tool) => tool.name === 'mcp_apps_status'), 'tools stay registered when disabled')
      assert.equal(
        offTools.filter((tool) => tool._meta?.ui?.resourceUri).length,
        0,
        'AGENT_ENV_MCP_APPS=off must strip every _meta.ui',
      )
    } finally {
      delete process.env.AGENT_ENV_MCP_APPS
    }

    console.log('ALL MCP APPS TESTS PASSED')
  } finally {
    await stopBackground()
    server.closeAllConnections?.()
    await new Promise<void>((done) => server.close(() => done()))
    await rm(home, { recursive: true, force: true })
  }
}

main().catch((error) => {
  console.error(error)
  process.exit(1)
})
