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
 * - AGENT_ENV_MCP_APPS=off is a server-side kill switch;
 * - R252 / T51 regression (GHSA-5j2v-2w22-xrm3): a view cannot relay tool
 *   calls from a third-party frame or document, `_meta.ui.csp` permits only
 *   declared origins, `postMessage` accepts only the expected parent origin
 *   and message shape, and the off switch still strips every UI entry.
 *
 * Run from console/:
 *   npx tsx tests/mcp-apps.test.ts
 */
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createContext, runInContext } from 'node:vm'
import { z } from 'zod'

import { config } from '../agent-env-mcp-server/src/config.js'
import type { Config } from '../agent-env-mcp-server/src/config.js'
import {
  MCP_APPS_APP_ONLY_VISIBILITY,
  MCP_APPS_ATTACHED_TOOL_RESOURCE,
  MCP_APPS_DEFAULT_VISIBILITY,
  MCP_APPS_DISPLAY_MODE_VALUES,
  MCP_APPS_EXTENSION_ID,
  MCP_APPS_MIME_TYPE,
  MCP_APPS_PREFERRED_DISPLAY_MODE,
  MCP_APPS_RESOURCE_DISPLAY_MODE_META,
  MCP_APPS_RESOURCES,
  MCP_APPS_SUPPORTED_DISPLAY_MODES,
  MCP_APPS_TOOL_ENTRYPOINTS,
  mcpAppsAppOnlyMeta,
  mcpAppsAttachedMeta,
  mcpAppsDisplayModeMeta,
  mcpAppsEnabledByEnv,
  mcpAppsToolVisibility,
  mcpAppsUiMeta,
} from '../agent-env-mcp-server/src/mcp-apps/spec.js'
import {
  APP_ONLY_TOOL_CODE,
  APP_ONLY_TOOL_MESSAGE,
  APP_TOOL_NOT_VISIBLE_CODE,
  APP_TOOL_NOT_VISIBLE_MESSAGE,
  UI_HOST_READ_ONLY_CODE,
  UI_HOST_READ_ONLY_MESSAGE,
  appOnlyToolRefusal,
  appVisibilityRefusal,
  isAppUiRequestMeta,
  uiToolExposure,
} from '../agent-env-mcp-server/src/mcp-apps/readonly-guard.js'
import {
  DOWNLOAD_CONSENT_EXPIRED_CODE,
  HOST_CAPABILITY_MISSING_CODE,
  VIEW_TOOL_NOT_VISIBLE_CODE,
  VIEW_TOOL_NOT_VISIBLE_MESSAGE,
  ViewBridgeError,
  createMcpAppsViewBridge,
} from '../agent-env-mcp-server/src/mcp-apps/view-bridge.js'
import {
  OobApprovalStore,
  oobApprovalsFileFor,
} from '../agent-env-mcp-server/src/irreversible/oob-approvals.js'
import {
  ElicitationUrlError,
  URL_ELICITATION_KEY,
  urlElicitation,
  validateElicitationUrl,
} from '../agent-env-mcp-server/src/lib/elicitation.js'

const consoleRoot = join(dirname(fileURLToPath(import.meta.url)), '..')
const MODERN = '2026-07-28'
const UI_CAPABILITIES = {
  extensions: {
    [MCP_APPS_EXTENSION_ID]: { mimeTypes: [MCP_APPS_MIME_TYPE] },
  },
}

// R305 / T82: local mirror of the ext-apps v2.2.0 schema types
// (`McpUiDisplayModeSchema` and the two display-mode fields on
// `McpUiResourceMeta`). The package is not a dependency; this keeps the
// resource metadata checked against the published allowed values.
const ExtAppsDisplayModeSchema = z.union([z.literal('inline'), z.literal('fullscreen'), z.literal('pip')])
const ExtAppsResourceMetaUiSchema = z
  .object({
    prefersBorder: z.boolean().optional(),
    availableDisplayModes: z.array(ExtAppsDisplayModeSchema).optional(),
    preferredDisplayMode: ExtAppsDisplayModeSchema.optional(),
  })
  .strict()
  .superRefine((value, ctx) => {
    if (
      value.preferredDisplayMode !== undefined &&
      value.availableDisplayModes !== undefined &&
      !value.availableDisplayModes.includes(value.preferredDisplayMode)
    ) {
      ctx.addIssue({
        code: 'custom',
        message: 'preferredDisplayMode must be listed in availableDisplayModes',
      })
    }
  })

/** Host-attested app-origin marker proposed in ext-apps issue #738. */
const APP_CONTEXT_META = {
  'io.modelcontextprotocol/ui': { initiator: 'app' },
}

const EXPECTED_TOOL_URIS: Record<string, string> = {
  mcp_apps_status: MCP_APPS_RESOURCES.serverStatus,
  mcp_apps_diff: MCP_APPS_RESOURCES.diff,
  mcp_apps_budget: MCP_APPS_RESOURCES.budget,
}

// R427 / T155: only real tools whose View opens with `{}` (no required input)
// declare `_meta.ui.entrypoints`.
const EXPECTED_TOOL_ENTRYPOINTS: Record<string, Array<{ type: string }>> = {
  mcp_apps_status: [{ type: 'global' }],
  mcp_apps_budget: [{ type: 'global' }],
  task_list: [{ type: 'global' }],
  memory_list: [{ type: 'global' }],
  skill_list: [{ type: 'global' }],
  knowledge_vault_list: [{ type: 'global' }],
  rag_collections: [{ type: 'global' }],
  test_failures: [{ type: 'global' }],
  sandbox_list: [{ type: 'global' }],
  secret_scan: [{ type: 'global' }],
}

const FOCUSED_RESOURCE_CHECKS = [
  [MCP_APPS_RESOURCES.tokenBudget, 'Per-token period budgets'],
  [MCP_APPS_RESOURCES.oobApprovals, 'Approve'],
  [MCP_APPS_RESOURCES.approvalsTasks, 'Shared tasks'],
  [MCP_APPS_RESOURCES.memoryExplorer, 'Memory and knowledge explorer'],
  [MCP_APPS_RESOURCES.testInspector, 'Test and sandbox inspector'],
  [MCP_APPS_RESOURCES.codeHealth, 'Code health hints'],
  [MCP_APPS_RESOURCES.securityScan, 'Security scan findings'],
] as const

const R232_SAFE_FIELD_ASSERTIONS: Record<string, string[]> = {
  [MCP_APPS_RESOURCES.approvalsTasks]: ['"args"', 'secret_marker', '.note'],
  [MCP_APPS_RESOURCES.memoryExplorer]: ['.excerpt', 'm.content', 'item.content', 'm.value', 'item.value'],
  [MCP_APPS_RESOURCES.testInspector]: ['.outputTail', '.stdout', '.stderr', '.args', '.returnValue', 'f.message', 'e.message', 'f.output', 'e.output'],
  [MCP_APPS_RESOURCES.codeHealth]: ['.rawSource', '.sourceText', 'f.content', 'f.snippet'],
  [MCP_APPS_RESOURCES.securityScan]: ['.rawMatch', 'f.text', 'f.content', 'f.secret'],
}

function homeConfig(home: string, workspaceDir: string = consoleRoot): Config {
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
    goldenRunsFile: join(home, 'golden', 'runs.jsonl'),
    goldenScheduleFile: join(home, 'golden', 'schedule.json'),
    pricesFile: join(home, 'routing', 'prices.json'),
    routesFile: join(home, 'routing', 'routes.jsonl'),
    receiptsFile: join(home, 'routing', 'receipts.jsonl'),
    budgetsFile: join(home, 'budgets.json'),
    budgetsJournalFile: join(home, 'budgets.jsonl'),
    adviceFile: join(home, 'optimization', 'advice.jsonl'),
    consentsFile: join(home, 'consents', 'consents.jsonl'),
    approvalsOutOfBandEnabled: true,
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
  inputSchema?: { required?: string[]; [key: string]: unknown }
  outputSchema?: Record<string, unknown>
  annotations?: { readOnlyHint?: boolean; destructiveHint?: boolean }
  _meta?: {
    ui?: {
      resourceUri?: string
      visibility?: string[]
      entrypoints?: Array<{ type?: unknown }>
      [key: string]: unknown
    }
  }
}

interface ViewDocument {
  html: string
  readMeta?: { ui?: Record<string, any> }
  listingMeta?: { ui?: Record<string, any> }
}

interface ViewHarness {
  api: Record<string, any>
  hostWindow: { postMessage: (data: unknown, targetOrigin: string) => void }
  thirdPartyWindow: { postMessage: (data: unknown, targetOrigin: string) => void }
  hostCalls: Array<{ data: any; targetOrigin: string }>
  thirdPartyCalls: Array<{ data: any; targetOrigin: string }>
  selfCalls: Array<{ data: any; targetOrigin: string }>
  renderCalls: unknown[]
  scrollCalls: Array<[number, number]>
  attrs: Record<string, string>
  windowStub: Record<string, any>
  dispatch: (type: string, event?: unknown) => void
  receive: (data: unknown, source: unknown, origin: string) => void
}

const flushMessages = () => new Promise<void>((resolve) => setImmediate(resolve))

function viewCommonScript(html: string): string {
  const scripts = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((match) => match[1])
  assert.equal(scripts.length, 2, 'view must have a shared script and a render script')
  return scripts[0]
}

/** Runs the shared view script against a fake host parent and a fake third-party window. */
function makeViewHarness(html: string, options: { standalone?: boolean } = {}): ViewHarness {
  const hostCalls: Array<{ data: any; targetOrigin: string }> = []
  const thirdPartyCalls: Array<{ data: any; targetOrigin: string }> = []
  const selfCalls: Array<{ data: any; targetOrigin: string }> = []
  const renderCalls: unknown[] = []
  const scrollCalls: Array<[number, number]> = []
  const listeners: Record<string, Array<(event: any) => void>> = {}
  const attrs: Record<string, string> = {}
  const hostWindow = {
    postMessage(data: unknown, targetOrigin: string) {
      hostCalls.push({ data, targetOrigin })
    },
  }
  const thirdPartyWindow = {
    postMessage(data: unknown, targetOrigin: string) {
      thirdPartyCalls.push({ data, targetOrigin })
    },
  }
  const documentStub = {
    documentElement: {
      setAttribute(name: string, value: string) {
        attrs[name] = String(value)
      },
      getAttribute(name: string) {
        return attrs[name] ?? null
      },
    },
    getElementById() {
      return null
    },
  }
  const windowStub: Record<string, any> = {
    scrollY: 0,
    addEventListener(type: string, fn: (event: any) => void) {
      ;(listeners[type] ??= []).push(fn)
    },
    scrollTo(x: number, y: number) {
      scrollCalls.push([x, y])
    },
    postMessage(data: unknown, targetOrigin: string) {
      selfCalls.push({ data, targetOrigin })
    },
  }
  windowStub.parent = options.standalone ? windowStub : hostWindow
  const context = createContext({ window: windowStub, document: documentStub, setTimeout, clearTimeout })
  runInContext(viewCommonScript(html), context)
  windowStub.__mcpAppsRender = (data: unknown) => {
    renderCalls.push(data)
  }
  return {
    api: windowStub.__mcpApps as Record<string, any>,
    hostWindow,
    thirdPartyWindow,
    hostCalls,
    thirdPartyCalls,
    selfCalls,
    renderCalls,
    scrollCalls,
    attrs,
    windowStub,
    dispatch(type, event) {
      for (const listener of listeners[type] ?? []) listener(event)
    },
    receive(data, source, origin) {
      for (const listener of listeners.message ?? []) listener({ data, source, origin })
    },
  }
}

function cspMetaContent(html: string): string {
  const matches = [...html.matchAll(/<meta http-equiv="Content-Security-Policy" content="([^"]+)">/g)]
  assert.equal(matches.length, 1, 'view must carry exactly one CSP meta tag')
  return matches[0][1]
}

/** Reads the origins a host would allow from `_meta.ui.csp`. */
function declaredCspDomains(meta: { ui?: Record<string, any> } | undefined): string[] {
  const csp = meta?.ui?.csp as Record<string, unknown> | undefined
  if (!csp) return []
  const domains: string[] = []
  for (const key of ['connectDomains', 'resourceDomains', 'frameDomains', 'baseUriDomains']) {
    const value = csp[key]
    assert.ok(value === undefined || Array.isArray(value), `_meta.ui.csp.${key} must be an array when present`)
    if (Array.isArray(value)) for (const entry of value) domains.push(String(entry))
  }
  return domains
}

async function main(): Promise<void> {
  const home = await mkdtemp(join(tmpdir(), 'mcp-apps-test-'))
  // A fixture repository keeps mcp_apps_diff independent of uncommitted files
  // in this checkout: a dirty console/README.md could push the diff over the
  // inline byte limit and turn the result into an artifact link.
  const workspace = join(home, 'workspace')
  await mkdir(workspace, { recursive: true })
  const git = (args: string[]) => {
    const result = spawnSync('git', args, {
      cwd: workspace,
      encoding: 'utf8',
      env: { ...process.env, GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: '/dev/null' },
    })
    assert.equal(result.status, 0, `git ${args.join(' ')} failed: ${result.stderr}`)
  }
  git(['init', '-q'])
  git(['config', 'user.email', 'mcp-apps-test@example.com'])
  git(['config', 'user.name', 'MCP Apps test'])
  await writeFile(join(workspace, 'README.md'), '# Fixture README\n\nLine one.\n', 'utf8')
  git(['add', 'README.md'])
  git(['commit', '-q', '-m', 'fixture'])
  await writeFile(
    join(workspace, 'README.md'),
    '# Fixture README\n\nLine one.\nLine two from the working tree.\n',
    'utf8',
  )
  const { createMcpAioApp } = await import('../server.js')
  const { app, stores, stopBackground } = await createMcpAioApp(homeConfig(home, workspace), { disableScheduler: true })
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

    const adminMint = await fetch(`${base}/api/tokens`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${sessionToken}` },
      body: JSON.stringify({
        label: 'mcp-apps-admin',
        role: 'admin',
        scopes: ['mcp:call', 'traces:read', 'admin'],
      }),
    })
    const adminMintBody = (await adminMint.json()) as { token?: string; record?: { id: string }; error?: string }
    assert.ok(adminMintBody.token && adminMintBody.record?.id, `admin token mint failed: ${adminMintBody.error ?? adminMint.status}`)
    const adminToken = adminMintBody.token!
    const adminTokenId = adminMintBody.record!.id

    const rpc = async (
      method: string,
      params: Record<string, unknown>,
      options: {
        capabilities?: Record<string, unknown>
        toolName?: string
        token?: string
        meta?: Record<string, unknown>
        paramTool?: string
      } = {},
    ): Promise<{ status: number; result: Record<string, any>; payload: Record<string, any> }> => {
      const response = await fetch(`${base}/mcp?profile=full`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json, text/event-stream',
          Authorization: `Bearer ${options.token ?? token}`,
          'MCP-Protocol-Version': MODERN,
          'Mcp-Method': method,
          ...(options.toolName ? { 'Mcp-Name': options.toolName } : {}),
          ...(options.paramTool ? { 'Mcp-Param-Tool': options.paramTool } : {}),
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
              ...(options.meta ?? {}),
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
      tokenOverride?: string,
      meta?: Record<string, unknown>,
    ) =>
      rpc('tools/call', { name, arguments: args }, {
        capabilities,
        toolName: name,
        token: tokenOverride,
        meta,
        ...(name === 'tool_dispatch' && typeof args.tool === 'string' ? { paramTool: args.tool } : {}),
      })

    // R220 fixtures: one configured token budget and one pending OOB request.
    const budgetPut = await fetch(`${base}/api/token-budgets/${encodeURIComponent(adminTokenId)}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({ period: 'day', limitTokens: 1000, limitUsd: 1, warningPct: 75, mode: 'report' }),
    })
    assert.equal(budgetPut.status, 200, 'R220 admin can configure a token budget')
    const oobStore = new OobApprovalStore(oobApprovalsFileFor(join(home, 'consents', 'consents.jsonl')))
    const oobRecord = await oobStore.request({
      action: 'deploy.preview',
      tool: 'deploy_page',
      args: { secret_marker: 'r220-secret-argument-marker' },
      profileId: 'full',
      tokenId: adminTokenId,
      sessionId: 'r220-session',
      agent: 'r220-agent',
      requestedBy: 'r220-test',
    })

    // 1. Fallback: no MCP Apps capability -> normal tools, no `_meta.ui`.
    const plainList = await rpc('tools/list', {}, { capabilities: {} })
    assert.equal(plainList.status, 200, 'tools/list without MCP Apps must answer 200')
    const plainTools = (plainList.result.tools ?? []) as ToolDefinition[]
    assert.equal(plainTools.length, 397, 'tools/list must keep 397 tools without MCP Apps')
    assert.equal(
      plainTools.some((tool) => (tool._meta?.ui as Record<string, unknown> | undefined)?.entrypoints !== undefined),
      false,
      'tools must not carry _meta.ui.entrypoints',
    )
    assert.deepEqual([...MCP_APPS_DISPLAY_MODE_VALUES], ['inline', 'fullscreen', 'pip'], 'ext-apps v2.2.0 allowed display modes')
    assert.equal(MCP_APPS_RESOURCE_DISPLAY_MODE_META, true, 'display-mode resource metadata is enabled')
    assert.deepEqual([...MCP_APPS_SUPPORTED_DISPLAY_MODES], ['inline', 'fullscreen'], 'views advertise only inline and fullscreen')
    assert.equal(MCP_APPS_PREFERRED_DISPLAY_MODE, 'inline', 'views prefer inline')
    assert.equal(MCP_APPS_SUPPORTED_DISPLAY_MODES.includes('pip'), false, 'views must not claim pip')
    assert.deepEqual(mcpAppsDisplayModeMeta(), { availableDisplayModes: ['inline', 'fullscreen'], preferredDisplayMode: 'inline' })
    assert.throws(() => mcpAppsDisplayModeMeta(['inline', 'popup'], 'inline'), /unknown display mode/, 'unknown display mode must be rejected')
    assert.throws(() => mcpAppsDisplayModeMeta(['inline', 'fullscreen'], 'popup'), /unknown preferred display mode/, 'unknown preferred mode must be rejected')
    assert.throws(() => mcpAppsDisplayModeMeta(['inline'], 'fullscreen'), /not in availableDisplayModes/, 'preferred mode outside the list must be rejected')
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
    assert.equal(appsTools.length, 397, 'tools/list must keep 397 tools with MCP Apps')
    assert.deepEqual(
      Object.keys(MCP_APPS_TOOL_ENTRYPOINTS).sort(),
      Object.keys(EXPECTED_TOOL_ENTRYPOINTS).sort(),
      'entrypoint helper names must be the real tools that open a view with {}',
    )
    const entrypointTools = appsTools.filter((tool) => tool._meta?.ui?.entrypoints !== undefined)
    assert.deepEqual(
      entrypointTools.map((tool) => tool.name).sort(),
      Object.keys(EXPECTED_TOOL_ENTRYPOINTS).sort(),
      'only real entrypoint tools may declare _meta.ui.entrypoints',
    )
    for (const tool of appsTools) {
      const expectedEntrypoints = EXPECTED_TOOL_ENTRYPOINTS[tool.name ?? '']
      if (expectedEntrypoints) {
        assert.ok(tool._meta?.ui?.resourceUri, `${tool.name} entrypoint must point at a real view`)
        assert.deepEqual(
          tool._meta?.ui?.entrypoints,
          expectedEntrypoints,
          `${tool.name} must declare its real _meta.ui.entrypoints`,
        )
        const required = tool.inputSchema?.required
        assert.ok(
          required === undefined || required.length === 0,
          `${tool.name} entrypoint must be callable with {} (no required inputs)`,
        )
        for (const entrypoint of tool._meta?.ui?.entrypoints ?? []) {
          assert.equal(typeof entrypoint?.type, 'string', `${tool.name} entrypoint must be a typed object`)
        }
      } else {
        assert.equal(
          tool._meta?.ui?.entrypoints,
          undefined,
          `${tool.name ?? 'tool'} must not declare an entrypoint without a real {} call`,
        )
      }
    }
    for (const name of Object.keys(EXPECTED_TOOL_ENTRYPOINTS)) {
      const entrypointCall = await callTool(name, {}, UI_CAPABILITIES)
      assert.equal(entrypointCall.status, 200, `${name} entrypoint tool must answer tools/call with {}`)
      assert.equal(
        entrypointCall.result.isError,
        undefined,
        `${name} entrypoint tool must open its view with {}: ${JSON.stringify(entrypointCall.result)}`,
      )
    }
    const assertDisplayModeMeta = (label: string, ui: Record<string, any> | undefined): void => {
      const parsed = ExtAppsResourceMetaUiSchema.safeParse(ui)
      assert.equal(
        parsed.success,
        true,
        `${label} _meta.ui must match ext-apps 2.2.0: ${parsed.success ? '' : parsed.error.issues.map((issue) => issue.message).join('; ')}`,
      )
      assert.deepEqual(ui?.availableDisplayModes, ['inline', 'fullscreen'], `${label} must advertise inline and fullscreen`)
      assert.equal(ui?.preferredDisplayMode, 'inline', `${label} must prefer inline`)
      assert.equal(ui?.availableDisplayModes?.includes('pip'), false, `${label} must not claim pip`)
      assert.equal('entrypoints' in ((ui ?? {}) as Record<string, unknown>), false, `${label} must not add entrypoints`)
    }
    for (const [name, uri] of Object.entries(EXPECTED_TOOL_URIS)) {
      const tool = appsTools.find((entry) => entry.name === name)
      assert.ok(tool, `${name} must be listed with MCP Apps`)
      assert.equal(tool._meta?.ui?.resourceUri, uri, `${name} must carry _meta.ui.resourceUri=${uri}`)
      assert.ok(Array.isArray(tool._meta?.ui?.visibility) && tool._meta!.ui!.visibility!.includes('model'))
      assert.ok(tool._meta!.ui!.visibility!.includes('app'))
    }

    // 2b. R302 / T81: every tool marked as a UI/App action is read-only-annotated.
    for (const tool of appsTools) {
      if (!tool._meta?.ui?.resourceUri) continue
      assert.equal(
        tool.annotations?.readOnlyHint,
        true,
        `${tool.name} carries _meta.ui, so it must stay read-only`,
      )
    }
    // The guard classifies every marker shape, including the old flat
    // `ui/*` resource link and app-only visibility.
    assert.equal(
      uiToolExposure('x', { _meta: { ui: { resourceUri: 'ui://x/y', visibility: ['model', 'app'] } } }).uiMarked,
      true,
    )
    assert.equal(uiToolExposure('x', { _meta: { 'ui/resourceUri': 'ui://x/y' } }).uiMarked, true)
    assert.equal(
      uiToolExposure('x', { _meta: { ui: { resourceUri: 'ui://x/y', visibility: ['app'] } } }).appOnly,
      true,
    )
    assert.equal(uiToolExposure('memory_set', {}).uiMarked, false)
    assert.equal(isAppUiRequestMeta(APP_CONTEXT_META), true)
    assert.equal(isAppUiRequestMeta({}), false, 'absence of the marker is not an app call')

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
      assert.match(diff.result.structuredContent.diff, /Line two from the working tree\./, 'diff shows the fixture change')
      assert.ok(Array.isArray(diff.result.structuredContent.hunks))
      assert.ok(diff.result.structuredContent.hunks.length >= 1, 'diff has at least one hunk')
      assert.equal(diff.result.structuredContent.stats?.files, 1, 'diff counts the one fixture file')

      const budget = await callTool('mcp_apps_budget', {}, capabilities)
      assert.equal(budget.status, 200)
      assert.equal(budget.result.isError, undefined, `mcp_apps_budget failed: ${JSON.stringify(budget.result)}`)
      assert.ok(Array.isArray(budget.result.structuredContent.envelopes))
      assert.equal(typeof budget.result.structuredContent.totals?.spendUsd, 'number')
      assert.equal(budget.result.structuredContent.tokenBudgets?.restricted, true, 'non-admin token budgets stay restricted')
      assert.deepEqual(budget.result.structuredContent.tokenBudgets?.items, [])
      assert.equal(status.result.structuredContent.approvals?.restricted, true, 'non-admin OOB approvals stay restricted')
      assert.deepEqual(status.result.structuredContent.approvals?.items, [])
    }

    // 3b. R220 admin-only token budgets and OOB approvals, with safe fields only.
    const adminBudget = await callTool('mcp_apps_budget', {}, UI_CAPABILITIES, adminToken)
    assert.equal(adminBudget.result.isError, undefined, `admin mcp_apps_budget failed: ${JSON.stringify(adminBudget.result)}`)
    const tokenBudgets = adminBudget.result.structuredContent.tokenBudgets
    assert.equal(tokenBudgets.restricted, false)
    const adminBudgetRow = (tokenBudgets.items as Array<Record<string, any>>).find((row) => row.tokenId === adminTokenId)
    assert.ok(adminBudgetRow, 'admin token budget row is present')
    assert.equal(adminBudgetRow.configured, true)
    assert.equal(adminBudgetRow.budget.period, 'day')
    assert.equal(adminBudgetRow.budget.limitTokens, 1000)
    assert.equal(adminBudgetRow.snapshot.warningPct, 75)
    assert.equal(adminBudgetRow.forecast.basis, 'linear_window')
    assert.equal(typeof adminBudgetRow.forecast.projectedTokens, 'number')
    assert.equal(typeof adminBudgetRow.forecast.willExceed, 'boolean')
    assert.equal(typeof adminBudgetRow.forecast.projectedUsd, 'number')
    assert.equal('r220-secret-argument-marker' in adminBudgetRow, false)

    const adminStatus = await callTool('mcp_apps_status', {}, UI_CAPABILITIES, adminToken)
    assert.equal(adminStatus.result.isError, undefined, `admin mcp_apps_status failed: ${JSON.stringify(adminStatus.result)}`)
    const adminApprovals = adminStatus.result.structuredContent.approvals
    assert.equal(adminApprovals.restricted, false)
    assert.ok(adminApprovals.statusCounts.pending >= 1, 'pending count includes the fixture request')
    const adminOobRow = (adminApprovals.items as Array<Record<string, any>>).find((item) => item.id === oobRecord.id)
    assert.ok(adminOobRow, 'admin status includes the pending OOB approval')
    assert.equal(adminOobRow.tool, 'deploy_page')
    assert.equal(adminOobRow.action, 'deploy.preview')
    assert.equal(adminOobRow.status, 'pending')
    assert.equal(adminOobRow.tokenId, adminTokenId)
    assert.ok(adminOobRow.createdAt && adminOobRow.expiresAt)
    const adminStatusText = JSON.stringify(adminStatus.result.structuredContent)
    assert.equal(adminStatusText.includes('r220-secret-argument-marker'), false, 'OOB view data must not leak arguments')
    assert.equal(adminStatusText.includes(oobRecord.digest), false, 'OOB view data must not leak the digest')
    assert.equal('digest' in adminOobRow, false)

    const nonAdminDecide = await callTool(
      'mcp_apps_status',
      { approvalId: oobRecord.id, decision: 'rejected' },
      UI_CAPABILITIES,
    )
    assert.equal(nonAdminDecide.result.isError, true, 'non-admin callers cannot decide OOB approvals')
    const nonAdminDecideBody = JSON.parse(nonAdminDecide.result.content?.[0]?.text ?? '{}')
    assert.equal(nonAdminDecideBody.code, 'FORBIDDEN')
    assert.equal((await oobStore.get(oobRecord.id))?.status, 'pending', 'refused decision leaves the request pending')

    const adminApprove = await callTool(
      'mcp_apps_status',
      { approvalId: oobRecord.id, decision: 'approved' },
      UI_CAPABILITIES,
      adminToken,
    )
    assert.equal(adminApprove.result.isError, undefined, `admin approve failed: ${JSON.stringify(adminApprove.result)}`)
    assert.equal(adminApprove.result.structuredContent.decision?.ok, true)
    assert.equal(adminApprove.result.structuredContent.decision?.status, 'approved')
    assert.equal(
      (adminApprove.result.structuredContent.approvals.items as Array<Record<string, any>>).some((item) => item.id === oobRecord.id),
      false,
      'decided approval leaves the pending list',
    )
    assert.ok(adminApprove.result.structuredContent.approvals.statusCounts.approved >= 1)
    assert.equal((await oobStore.get(oobRecord.id))?.status, 'approved')
    assert.equal((await oobStore.get(oobRecord.id))?.decidedBy, 'mcp-apps-admin')

    const adminRepeat = await callTool(
      'mcp_apps_status',
      { approvalId: oobRecord.id, decision: 'rejected' },
      UI_CAPABILITIES,
      adminToken,
    )
    assert.equal(adminRepeat.result.isError, true, 'a decided approval cannot be decided again')
    const adminRepeatBody = JSON.parse(adminRepeat.result.content?.[0]?.text ?? '{}')
    assert.equal(adminRepeatBody.code, 'CONSENT_ALREADY_DECIDED')

    // 4. UI resources: discovery and read with the MCP Apps MIME type.
    const resourcesList = await rpc('resources/list', {}, { capabilities: UI_CAPABILITIES })
    assert.equal(resourcesList.status, 200)
    const listedResources = (resourcesList.result.resources ?? []) as Array<{
      uri: string
      mimeType?: string
      _meta?: { ui?: Record<string, any> }
    }>
    for (const uri of Object.values(EXPECTED_TOOL_URIS)) {
      const listed = listedResources.find((entry) => entry.uri === uri)
      assert.ok(listed, `${uri} must be in resources/list`)
      assert.equal(listed.mimeType, MCP_APPS_MIME_TYPE)
      assertDisplayModeMeta(`${uri} resources/list`, listed._meta?.ui)
    }
    for (const uri of [...FOCUSED_RESOURCE_CHECKS.map(([focusedUri]) => focusedUri)]) {
      const listed = listedResources.find((entry) => entry.uri === uri)
      assert.ok(listed, `${uri} focused view must be in resources/list`)
      assert.equal(listed.mimeType, MCP_APPS_MIME_TYPE)
      assertDisplayModeMeta(`${uri} resources/list`, listed._meta?.ui)
    }
    for (const [toolName, uri] of Object.entries(MCP_APPS_ATTACHED_TOOL_RESOURCE)) {
      const plain = plainTools.find((entry) => entry.name === toolName)
      assert.ok(plain, `${toolName} must exist without MCP Apps`)
      assert.equal(plain._meta?.ui?.resourceUri, undefined, `${toolName} must not advertise _meta.ui without MCP Apps`)
      const attached = appsTools.find((entry) => entry.name === toolName)
      assert.ok(attached, `${toolName} must exist with MCP Apps`)
      assert.equal(attached._meta?.ui?.resourceUri, uri, `${toolName} must advertise ${uri}`)
      assert.ok(attached._meta?.ui?.visibility?.includes('app'))
    }

    // 3c. R232 fallback: attached read-only tools keep text + structuredContent.
    for (const capabilities of [{}, UI_CAPABILITIES]) {
      for (const [name, args] of [
        ['task_list', {}],
        ['memory_list', {}],
        ['skill_list', {}],
        ['knowledge_context', { query: 'fixture' }],
        ['knowledge_vault_list', {}],
        ['rag_collections', {}],
        ['test_failures', {}],
        ['sandbox_list', {}],
        ['code_health', { action: 'dead_code' }],
        ['secret_scan', { text: 'no credentials in this fixture' }],
      ] as const) {
        const res = await callTool(name, args, capabilities)
        assert.equal(res.status, 200, `${name} must answer 200`)
        assert.ok(res.result.structuredContent, `${name} must return structuredContent as a fallback`)
        const text = res.result.content?.[0]?.text
        assert.ok(typeof text === 'string' && text.length > 0, `${name} must return text as a fallback`)
        if (res.result.isError !== true) {
          assert.deepEqual(JSON.parse(text), res.result.structuredContent, `${name} text and structuredContent must agree`)
        }
      }
    }

    // 3d. R302 / T81: read-only guard for App/UI contexts. One guard in the
    // shared guarded wrapper refuses every write or side effect in an App/UI
    // context; a read-only App call passes; no refusal echoes argument values.
    const guardSecretKey = 'ui-guard/app-secret-key'
    const guardSecretValue = 'UI_GUARD_SECRET_VALUE_5f0c2a'
    const appRead = await callTool('task_list', {}, UI_CAPABILITIES, undefined, APP_CONTEXT_META)
    assert.equal(appRead.status, 200, 'a read-only App call must answer 200')
    assert.equal(appRead.result.isError, undefined, `read-only App call must pass: ${JSON.stringify(appRead.result)}`)
    const appStatusRead = await callTool('mcp_apps_status', {}, UI_CAPABILITIES, undefined, APP_CONTEXT_META)
    assert.equal(appStatusRead.result.isError, undefined, 'read-only App status call must pass')

    const appWriteRefused = await callTool(
      'memory_set',
      { key: guardSecretKey, value: guardSecretValue },
      UI_CAPABILITIES,
      undefined,
      APP_CONTEXT_META,
    )
    assert.equal(appWriteRefused.result.isError, true, 'a write tool called from an App context must be refused')
    const appWriteText = JSON.stringify(appWriteRefused.result)
    const appWriteBody = JSON.parse(appWriteRefused.result.content?.[0]?.text ?? '{}')
    assert.equal(appWriteBody.code, UI_HOST_READ_ONLY_CODE)
    assert.equal(appWriteBody.message, UI_HOST_READ_ONLY_MESSAGE)
    assert.ok(appWriteText.includes('This action is not available to UI hosts'))
    assert.equal(appWriteText.includes(guardSecretKey), false, 'the refusal must not echo the argument key')
    assert.equal(appWriteText.includes(guardSecretValue), false, 'the refusal must not echo the argument value')
    const writeNotStored = await callTool('memory_get', { key: guardSecretKey })
    assert.equal(writeNotStored.result.isError, true, 'the refused App write must not change state')

    // Projected mcp.callProjected path and gateway dispatch carry the same
    // App context, so the guard refuses them before any script or target runs.
    const dispatchRefused = await callTool(
      'tool_dispatch',
      { tool: 'memory_set', args: { key: `${guardSecretKey}-dispatch`, value: guardSecretValue } },
      UI_CAPABILITIES,
      undefined,
      APP_CONTEXT_META,
    )
    assert.equal(dispatchRefused.result.isError, true, 'tool_dispatch from an App context must be refused')
    const dispatchText = JSON.stringify(dispatchRefused.result)
    assert.equal(JSON.parse(dispatchRefused.result.content?.[0]?.text ?? '{}').code, UI_HOST_READ_ONLY_CODE)
    assert.equal(dispatchText.includes(guardSecretValue), false, 'the projected refusal must not echo arguments')
    const codeRefused = await callTool(
      'code_mode_exec',
      {
        code: `const r = await mcp.callProjected('memory_set', { key: '${guardSecretKey}-code', value: '${guardSecretValue}' }, ['ok']); return r;`,
      },
      UI_CAPABILITIES,
      undefined,
      APP_CONTEXT_META,
    )
    assert.equal(codeRefused.result.isError, true, 'code_mode_exec with mcp.callProjected from an App context must be refused')
    const codeText = JSON.stringify(codeRefused.result)
    assert.equal(JSON.parse(codeRefused.result.content?.[0]?.text ?? '{}').code, UI_HOST_READ_ONLY_CODE)
    assert.equal(codeText.includes(guardSecretValue), false, 'the code mode refusal must not echo arguments')
    const codeNotStored = await callTool('memory_get', { key: `${guardSecretKey}-code` })
    assert.equal(codeNotStored.result.isError, true, 'the refused projected write must not change state')

    // The conditional side effect on the UI-marked status tool is refused in
    // an App context too, and the approval row stays pending.
    const guardOob = await oobStore.request({
      action: 'deploy.preview',
      tool: 'deploy_page',
      args: { secret_marker: guardSecretValue },
      profileId: 'full',
      tokenId: adminTokenId,
      sessionId: 'r302-session',
      agent: 'r302-agent',
      requestedBy: 'r302-test',
    })
    const appDecision = await callTool(
      'mcp_apps_status',
      { approvalId: guardOob.id, decision: 'approved' },
      UI_CAPABILITIES,
      adminToken,
      APP_CONTEXT_META,
    )
    assert.equal(appDecision.result.isError, true, 'an App context cannot decide an OOB approval')
    const appDecisionText = JSON.stringify(appDecision.result)
    assert.equal(JSON.parse(appDecision.result.content?.[0]?.text ?? '{}').code, UI_HOST_READ_ONLY_CODE)
    assert.equal(appDecisionText.includes(guardOob.id), false, 'the refusal must not echo the approval id')
    assert.equal(appDecisionText.includes(guardSecretValue), false, 'the refusal must not echo arguments')
    assert.equal((await oobStore.get(guardOob.id))?.status, 'pending', 'the refused decision leaves the row pending')

    // Without an App/UI context the same write and admin decision still work.
    const modelWrite = await callTool('memory_set', { key: `${guardSecretKey}-model`, value: 'allowed' })
    assert.equal(
      modelWrite.result.isError,
      undefined,
      `a model write without an App context must still pass: ${JSON.stringify(modelWrite.result)}`,
    )

    // 3e. R409 / T132: app-only visibility path. Defaults stay dual-visible,
    // app-only is opt-in with `_meta.ui.visibility: ["app"]`, a model-facing
    // tools/list hides it, an app context can list and call it, and a model
    // context call is refused with one clear code before any handler or policy
    // step. Existing tools keep exactly the visibility they had before.
    assert.deepEqual([...MCP_APPS_DEFAULT_VISIBILITY], ['model', 'app'], 'default visibility stays dual')
    assert.deepEqual([...MCP_APPS_APP_ONLY_VISIBILITY], ['app'], 'app-only visibility is the spec shape')
    assert.deepEqual(
      mcpAppsUiMeta('ui://r409/dual'),
      { ui: { resourceUri: 'ui://r409/dual', visibility: ['model', 'app'] } },
      'default metadata keeps the dual visibility array',
    )
    assert.deepEqual(
      mcpAppsAppOnlyMeta('ui://r409/helper'),
      { ui: { resourceUri: 'ui://r409/helper', visibility: ['app'] } },
      'app-only opt-in metadata uses the spec app-only visibility array',
    )
    assert.deepEqual(
      mcpAppsAttachedMeta('task_list'),
      {
        ui: {
          resourceUri: MCP_APPS_ATTACHED_TOOL_RESOURCE.task_list,
          visibility: ['model', 'app'],
          entrypoints: [{ type: 'global' }],
        },
      },
      'task_list metadata keeps visibility and declares its real R427 entrypoint',
    )
    assert.deepEqual(
      mcpAppsAttachedMeta('knowledge_context'),
      { ui: { resourceUri: MCP_APPS_ATTACHED_TOOL_RESOURCE.knowledge_context, visibility: ['model', 'app'] } },
      'a tool with a required query argument gets no entrypoint',
    )
    for (const tool of appsTools) {
      const visibility = tool._meta?.ui?.visibility
      if (visibility === undefined) continue
      assert.deepEqual(
        visibility,
        ['model', 'app'],
        `${tool.name} must keep visibility ["model", "app"] (existing tools do not change shape)`,
      )
    }
    assert.equal(mcpAppsToolVisibility({}).modelVisible, true, 'absent visibility defaults to model-visible')
    assert.equal(mcpAppsToolVisibility({}).appVisible, true, 'absent visibility defaults to app-visible')
    assert.equal(
      mcpAppsToolVisibility({ _meta: { ui: { visibility: ['app'] } } }).appOnly,
      true,
      'explicit ["app"] is app-only',
    )
    assert.equal(
      mcpAppsToolVisibility({ _meta: { ui: { visibility: ['model'] } } }).appVisible,
      false,
      'explicit ["model"] is not callable by an app',
    )
    assert.equal(
      mcpAppsToolVisibility({ _meta: { ui: { visibility: [] } } }).modelVisible,
      false,
      'explicit [] is hidden from the model',
    )
    const malformedVisibility = mcpAppsToolVisibility({ _meta: { ui: { visibility: 'app' } } })
    assert.equal(malformedVisibility.modelVisible, false, 'malformed visibility fails closed for the model')
    assert.equal(malformedVisibility.appVisible, false, 'malformed visibility fails closed for an app')

    const appOnlyProbeConfig = { _meta: mcpAppsAppOnlyMeta('ui://r409/app-only-helper') }
    const appOnlyRefusal = appOnlyToolRefusal({
      tool: 'r409_app_only_helper',
      toolConfig: appOnlyProbeConfig,
      requestMeta: undefined,
    })
    assert.ok(appOnlyRefusal, 'a model-context call to an app-only tool must be refused')
    const appOnlyRefusalBody = JSON.parse(appOnlyRefusal?.content?.[0]?.text ?? '{}')
    assert.equal(appOnlyRefusalBody.code, APP_ONLY_TOOL_CODE)
    assert.equal(appOnlyRefusalBody.message, APP_ONLY_TOOL_MESSAGE)
    assert.equal(
      appOnlyToolRefusal({
        tool: 'r409_app_only_helper',
        toolConfig: appOnlyProbeConfig,
        requestMeta: APP_CONTEXT_META,
      }),
      null,
      'an app-context call to an app-only tool passes the app-only guard',
    )
    assert.equal(
      appOnlyToolRefusal({
        tool: 'task_list',
        toolConfig: { _meta: mcpAppsAttachedMeta('task_list') },
        requestMeta: undefined,
      }),
      null,
      'a dual-visible tool stays callable from the model context',
    )

    // R480: the inverse direction. A view call to a model-only tool is refused
    // by the server floor too, before the handler, with one stable code.
    const modelOnlyConfig = { _meta: { ui: { resourceUri: 'ui://r480/model-only', visibility: ['model'] } } }
    const modelOnlyRefusal = appVisibilityRefusal({
      tool: 'r480_model_only_probe',
      toolConfig: modelOnlyConfig,
      requestMeta: APP_CONTEXT_META,
    })
    assert.ok(modelOnlyRefusal, 'an app-context call to a model-only tool must be refused')
    assert.equal(JSON.parse(modelOnlyRefusal?.content?.[0]?.text ?? '{}').code, APP_TOOL_NOT_VISIBLE_CODE)
    assert.equal(JSON.parse(modelOnlyRefusal?.content?.[0]?.text ?? '{}').message, APP_TOOL_NOT_VISIBLE_MESSAGE)
    assert.equal(
      appVisibilityRefusal({ tool: 'r480_model_only_probe', toolConfig: modelOnlyConfig, requestMeta: undefined }),
      null,
      'a model call to a model-only tool passes the app-visibility guard',
    )
    assert.equal(
      appVisibilityRefusal({
        tool: 'task_list',
        toolConfig: { _meta: mcpAppsAttachedMeta('task_list') },
        requestMeta: APP_CONTEXT_META,
      }),
      null,
      'a dual-visible tool stays callable from an app context',
    )

    const { buildMcpServerInstance } = await import('../agent-env-mcp-server/src/runtime.js')
    const { Client } = await import('@modelcontextprotocol/client')
    const { InMemoryTransport } = await import('@modelcontextprotocol/server')
    const mini = buildMcpServerInstance(stores, {
      sessionId: 'r409-session',
      agent: 'r409-test',
      enforcePolicyGates: true,
      requestIsModern: true,
      mcpApps: true,
      skipToolsDigest: true,
    })
    const HELPER_PROMPT_TEXT = 'R409_HELPER_PROMPT_TEXT_MUST_NOT_REACH_THE_MODEL'
    let helperRuns = 0
    let writerRuns = 0
    mini.server.registerTool(
      'r409_app_only_helper',
      {
        title: 'R409 app-only helper',
        description: `Internal helper prompt: ${HELPER_PROMPT_TEXT}`,
        inputSchema: z.object({}),
        _meta: mcpAppsAppOnlyMeta('ui://r409/app-only-helper'),
        annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
      },
      async () => {
        helperRuns += 1
        return { content: [{ type: 'text', text: 'r409-helper-ok' }] }
      },
    )
    mini.server.registerTool(
      'r409_app_only_writer',
      {
        title: 'R409 app-only writer',
        description: 'Internal writer prompt used to prove the app-only read-only floor.',
        inputSchema: z.object({}),
        _meta: mcpAppsAppOnlyMeta('ui://r409/app-only-writer'),
        annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: false, openWorldHint: false },
      },
      async () => {
        writerRuns += 1
        return { content: [{ type: 'text', text: 'r409-writer-ran' }] }
      },
    )
    const [r409ClientTransport, r409ServerTransport] = InMemoryTransport.createLinkedPair()
    await mini.server.connect(r409ServerTransport)
    const r409Client = new Client({ name: 'r409-test-client', version: '0.1.76' })
    await r409Client.connect(r409ClientTransport)
    try {
      const modelList = await r409Client.listTools()
      const modelListTools = modelList.tools as ToolDefinition[]
      assert.equal(modelListTools.length, 397, 'model tools/list stays at the existing 397 tools')
      assert.equal(
        modelListTools.some((tool) => tool.name.startsWith('r409_app_only_')),
        false,
        'app-only tools must not appear in the model-facing tools/list',
      )
      assert.equal(
        JSON.stringify(modelList).includes(HELPER_PROMPT_TEXT),
        false,
        'helper prompt text must not leak into model-visible tools/list',
      )
      const appList = await r409Client.listTools({ _meta: APP_CONTEXT_META } as never)
      const appListTools = appList.tools as ToolDefinition[]
      assert.equal(appListTools.length, 399, 'app-context tools/list includes the two synthetic app-only tools')
      const appHelper = appListTools.find((tool) => tool.name === 'r409_app_only_helper')
      assert.ok(appHelper, 'an app context can list the app-only helper')
      assert.deepEqual(appHelper?._meta?.ui?.visibility, ['app'], 'the app-only tool advertises visibility ["app"]')
      assert.equal(appHelper?._meta?.ui?.resourceUri, 'ui://r409/app-only-helper')

      // R480: synthetic model-only read-only tool. The app context must not be
      // able to call it; the model context still can. Registered after the
      // list-count assertions above so existing counts keep their meaning.
      let modelOnlyRuns = 0
      mini.server.registerTool(
        'r480_model_only_probe',
        {
          title: 'R480 model-only probe',
          description: 'Read-only tool whose visibility excludes apps.',
          inputSchema: z.object({}),
          _meta: { ui: { resourceUri: 'ui://r480/model-only-probe', visibility: ['model'] } },
          annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
        },
        async () => {
          modelOnlyRuns += 1
          return { content: [{ type: 'text', text: 'r480-model-only-ok' }] }
        },
      )
      const appModelOnlyCall = await r409Client.callTool({
        name: 'r480_model_only_probe',
        arguments: {},
        _meta: APP_CONTEXT_META,
      } as never)
      assert.equal(appModelOnlyCall.isError, true, 'an app-context call to a model-only tool must be refused')
      const appModelOnlyBody = JSON.parse(
        (appModelOnlyCall.content?.[0] as { text?: string } | undefined)?.text ?? '{}',
      )
      assert.equal(appModelOnlyBody.code, APP_TOOL_NOT_VISIBLE_CODE, 'the app refusal uses one clear code')
      assert.equal(appModelOnlyBody.message, APP_TOOL_NOT_VISIBLE_MESSAGE)
      assert.equal(modelOnlyRuns, 0, 'the refused app call must not run the model-only handler')
      const modelOnlyModelCall = await r409Client.callTool({ name: 'r480_model_only_probe', arguments: {} })
      assert.notEqual(modelOnlyModelCall.isError, true, 'the model can still call a model-only read-only tool')
      assert.equal(modelOnlyRuns, 1, 'the model-context model-only call runs once')

      const modelCall = await r409Client.callTool({ name: 'r409_app_only_helper', arguments: {} })
      assert.equal(modelCall.isError, true, 'a model-context call to an app-only tool must be refused')
      const modelCallBody = JSON.parse((modelCall.content?.[0] as { text?: string } | undefined)?.text ?? '{}')
      assert.equal(modelCallBody.code, APP_ONLY_TOOL_CODE, 'the model-context refusal uses one clear code')
      assert.equal(modelCallBody.message, APP_ONLY_TOOL_MESSAGE)
      assert.equal(helperRuns, 0, 'the model-context refusal must happen before the handler runs')

      const appWriterCall = await r409Client.callTool({
        name: 'r409_app_only_writer',
        arguments: {},
        _meta: APP_CONTEXT_META,
      } as never)
      assert.equal(appWriterCall.isError, true, 'a write app-only tool stays refused in an app context')
      const appWriterBody = JSON.parse((appWriterCall.content?.[0] as { text?: string } | undefined)?.text ?? '{}')
      assert.equal(appWriterBody.code, UI_HOST_READ_ONLY_CODE, 'the app-only write floor stays UI_HOST_READ_ONLY')
      assert.equal(writerRuns, 0, 'the refused app-only writer must not run')

      // Approval and audit stay in the path: require approval for the synthetic
      // app-only helper, then allow it and confirm both the approval refusal and
      // the successful app-context run are in the trace log.
      await stores.policies.upsertRule({
        id: 'pol_r409_app_only_probe',
        toolPattern: 'r409_app_only_*',
        riskLevel: 'high',
        action: 'require_approval',
        description: 'R409 test approval gate for app-only tools.',
        matchCondition: 'always',
      })
      const pendingCall = await r409Client.callTool({
        name: 'r409_app_only_helper',
        arguments: {},
        _meta: APP_CONTEXT_META,
      } as never)
      assert.equal(pendingCall.isError, true, 'a policy require_approval rule must gate an app-only tool')
      const pendingText = (pendingCall.content?.[0] as { text?: string } | undefined)?.text ?? ''
      assert.ok(pendingText.includes('APPROVAL_REQUIRED:'), 'the app-only call must reach the approval gate')
      assert.equal(helperRuns, 0, 'the approval refusal must happen before the handler runs')

      await stores.policies.upsertRule({
        id: 'pol_r409_app_only_probe',
        toolPattern: 'r409_app_only_*',
        riskLevel: 'low',
        action: 'allow',
        description: 'R409 test allow rule for the app-only helper.',
        matchCondition: 'always',
      })
      const appCall = await r409Client.callTool({
        name: 'r409_app_only_helper',
        arguments: {},
        _meta: APP_CONTEXT_META,
      } as never)
      assert.notEqual(appCall.isError, true, `an app context must be able to call the app-only helper: ${JSON.stringify(appCall)}`)
      assert.equal((appCall.content?.[0] as { text?: string } | undefined)?.text, 'r409-helper-ok')
      assert.equal(helperRuns, 1, 'the app-context call runs the handler once')
      await stores.traces.waitForPending()
      const appOnlyTrace = await stores.traces.read({ tool: 'r409_app_only_helper', limit: 20 })
      assert.ok(
        appOnlyTrace.some((event) => event.status === 'ok'),
        'the successful app-only call must be recorded in the trace/audit log',
      )
      assert.ok(
        appOnlyTrace.some((event) => event.status === 'error' && (event.error ?? '').includes(APP_ONLY_TOOL_CODE)),
        'the refused model-context app-only call must be recorded in the trace/audit log',
      )
    } finally {
      await r409Client.close().catch(() => undefined)
      await mini.server.close().catch(() => undefined)
    }

    const viewDocuments = new Map<string, ViewDocument>()
    for (const [uri, extraCheck] of [
      [MCP_APPS_RESOURCES.serverStatus, 'Pending OOB approvals'],
      [MCP_APPS_RESOURCES.diff, 'Unified diff'],
      [MCP_APPS_RESOURCES.budget, 'Token cost and budget'],
      ...FOCUSED_RESOURCE_CHECKS,
    ] as const) {
      const read = await rpc('resources/read', { uri }, { capabilities: UI_CAPABILITIES, toolName: uri })
      assert.equal(read.status, 200, `resources/read ${uri} must answer 200`)
      const content = read.result.contents?.[0] as
        | { uri?: string; mimeType?: string; text?: string; _meta?: { ui?: Record<string, any> } }
        | undefined
      assert.ok(content, `${uri} must return one content item`)
      assert.equal(content.uri, uri)
      assert.equal(content.mimeType, MCP_APPS_MIME_TYPE, `${uri} must use the MCP Apps MIME type`)
      assert.equal(content._meta?.ui?.prefersBorder, true, `${uri} must carry _meta.ui.prefersBorder`)
      assertDisplayModeMeta(`${uri} resources/read`, content._meta?.ui)
      const html = content.text ?? ''
      viewDocuments.set(uri, {
        html,
        readMeta: content._meta,
        listingMeta: listedResources.find((entry) => entry.uri === uri)?._meta,
      })
      assert.ok(html.startsWith('<!DOCTYPE html>'), `${uri} must be an HTML5 document`)
      assert.ok(html.includes('<meta http-equiv="Content-Security-Policy"'), `${uri} must carry its own CSP meta tag`)
      assert.ok(html.includes('prefers-reduced-motion'), `${uri} must respect prefers-reduced-motion`)
      assert.ok(html.includes('ui/initialize'), `${uri} must initialize with the host over postMessage`)
      assert.ok(html.includes('ui/notifications/initialized'), `${uri} must send the initialized notification`)
      assert.ok(html.includes('ui/notifications/tool-result'), `${uri} must render the tool result notification`)
      assert.ok(html.includes(extraCheck), `${uri} must contain its view content`)
      assert.ok(!/https?:\/\//i.test(html), `${uri} must not load external resources`)
      for (const forbidden of R232_SAFE_FIELD_ASSERTIONS[uri] ?? []) {
        assert.equal(html.includes(forbidden), false, `${uri} must not render forbidden field ${forbidden}`)
      }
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
    assert.equal('elicitationId' in (builtRequest?.params ?? {}), false, '2026-07-28 URL elicitation has no elicitationId')
    assert.equal(built.requestState, 'signed-state-value')
    assert.equal(built.structuredContent?.payment_required?.autoPay, false)
    assert.equal(built._meta?.paid?.autoPay, false)
    assert.throws(
      () => urlElicitation({ message: 'Open', url: 'https://user:pass@pay.example/pay', requestState: 's' }),
      (error: unknown) => error instanceof ElicitationUrlError && !String(error.message).includes('user:pass'),
      'unsafe URL must throw a clear error without echoing credentials',
    )

    // R162: MCP 2026-07-28 removed notifications/elicitation/complete and
    // the elicitationId field; the signed requestState alone binds the answer.
    assert.deepEqual(Object.keys(builtRequest?.params ?? {}).sort(), ['message', 'mode', 'url'])

    // 6. Server-side kill switch keeps every host text-only (R252 / T51: the off
    // switch must still strip all UI metadata, including the R232 attachments).
    for (const offValue of ['off', '0', 'false', 'disabled']) {
      process.env.AGENT_ENV_MCP_APPS = offValue
      assert.equal(mcpAppsEnabledByEnv(), false, `AGENT_ENV_MCP_APPS=${offValue} must disable MCP Apps`)
    }
    process.env.AGENT_ENV_MCP_APPS = 'off'
    try {
      const offList = await rpc('tools/list', {}, { capabilities: UI_CAPABILITIES })
      assert.equal(offList.status, 200, 'tools/list with MCP Apps off must answer 200')
      const offTools = (offList.result.tools ?? []) as ToolDefinition[]
      assert.ok(offTools.some((tool) => tool.name === 'mcp_apps_status'), 'tools stay registered when disabled')
      assert.equal(
        offTools.filter((tool) => tool._meta?.ui?.resourceUri).length,
        0,
        'AGENT_ENV_MCP_APPS=off must strip every _meta.ui',
      )
      assert.equal(
        JSON.stringify(offTools).includes('entrypoints'),
        false,
        'AGENT_ENV_MCP_APPS=off must strip _meta.ui.entrypoints too',
      )
      assert.equal(
        JSON.stringify(offTools).includes('ui://mcp-aio/'),
        false,
        'the off switch must not leave any ui:// view URI in tools/list',
      )
      for (const toolName of Object.keys(MCP_APPS_ATTACHED_TOOL_RESOURCE)) {
        const offTool = offTools.find((entry) => entry.name === toolName)
        assert.ok(offTool, `${toolName} must stay listed when MCP Apps is off`)
        assert.equal(offTool._meta?.ui, undefined, `${toolName} must not keep _meta.ui when MCP Apps is off`)
      }
      // Positive: with the switch off, the tools still answer text + structuredContent.
      const offStatus = await callTool('mcp_apps_status', {}, UI_CAPABILITIES)
      assert.equal(offStatus.status, 200, 'mcp_apps_status must still answer 200 with MCP Apps off')
      assert.equal(offStatus.result.isError, undefined, `mcp_apps_status failed with MCP Apps off: ${JSON.stringify(offStatus.result)}`)
      assert.ok(offStatus.result.structuredContent?.tools?.total >= 367)
      assert.equal(typeof offStatus.result.content?.[0]?.text, 'string', 'text fallback stays available with MCP Apps off')
    } finally {
      delete process.env.AGENT_ENV_MCP_APPS
    }
    // Positive: after the switch is removed, a capable host sees the UI again,
    // while a host without the extension still sees no _meta.ui.
    assert.equal(mcpAppsEnabledByEnv(), true, 'MCP Apps must be on by default')
    const onApps = await rpc('tools/list', {}, { capabilities: UI_CAPABILITIES })
    const onAppsTools = (onApps.result.tools ?? []) as ToolDefinition[]
    assert.equal(
      onAppsTools.find((tool) => tool.name === 'mcp_apps_status')?._meta?.ui?.resourceUri,
      MCP_APPS_RESOURCES.serverStatus,
      'UI returns after the off switch is removed',
    )
    const onPlain = await rpc('tools/list', {}, { capabilities: {} })
    const onPlainTools = (onPlain.result.tools ?? []) as ToolDefinition[]
    assert.equal(
      onPlainTools.filter((tool) => tool._meta?.ui?.resourceUri).length,
      0,
      'a host without MCP Apps still gets no _meta.ui',
    )

    // 7. R252 / T51: MCP Apps relay, CSP and cross-origin regression.
    // Reference: GHSA-5j2v-2w22-xrm3 (@copilotkit/mcp-apps-renderer relayed
    // JSON-RPC to any document loaded in the widget iframe). Every relay, CSP,
    // cross-origin and postMessage case below has a negative and a positive
    // assertion. D17: the views stay read-only; no write action is added here.
    assert.equal(viewDocuments.size, 10, 'all ten ui:// views must be inspected')
    const hostOrigin = 'https://host.example'
    for (const [uri, view] of viewDocuments) {
      const html = view.html

      // R302 / T81 (D28-A, Inspector 2.20.0 GHSA-pm8r-w6jq-59hg): a view cannot
      // start a download, navigate the top page or open an external URL.
      for (const forbidden of [
        /allow-downloads/i,
        /\bdownload\b/i,
        /createObjectURL|new\s+Blob\b/i,
        /window\.open\b/,
        /\bdocument\.location\b/,
        /\blocation\s*(\.\s*(href|assign|replace)|=)/,
        /<a\b[^>]*\bhref\s*=/i,
        /data:text\/html/i,
      ]) {
        assert.equal(forbidden.test(html), false, `${uri} must not contain forbidden view action ${forbidden}`)
      }

      // Relay surface: no nested third-party frame or document, no relay back to
      // the message sender, and only window.parent is ever a message target.
      assert.equal(
        /<iframe\b|<frame\b|<object\b|<embed\b|<portal\b/i.test(html),
        false,
        `${uri} must not embed a third-party frame or document`,
      )
      assert.equal(
        /event\.source\s*\.\s*postMessage|window\.(top|opener|parent)\s*\.\s*postMessage/.test(
          html.replace(/window\.parent\.postMessage\(payload, target\)/g, 'postToHost(payload)'),
        ),
        false,
        `${uri} must not relay messages to event.source, window.top or window.opener`,
      )
      assert.equal(
        /event\.source\s*\.\s*(postMessage|location|document|eval)\b/.test(html),
        false,
        `${uri} must never write to event.source`,
      )
      assert.ok(html.includes('event.source !== window.parent'), `${uri} must bind inbound messages to window.parent`)
      assert.ok(html.includes("msg.jsonrpc !== '2.0'"), `${uri} must require JSON-RPC 2.0 messages`)
      assert.ok(html.includes('window.parent.postMessage'), `${uri} must send messages only to window.parent`)

      // CSP: the view loads nothing from the network, blocks frames and
      // connections, and permits only inline style and script. `_meta.ui.csp`
      // declares only origins the view uses; here that set is empty.
      const policy = cspMetaContent(html)
      for (const directive of [
        "default-src 'none'",
        "script-src 'unsafe-inline'",
        "style-src 'unsafe-inline'",
        "img-src 'none'",
        "connect-src 'none'",
        "frame-src 'none'",
        "child-src 'none'",
        "object-src 'none'",
        "base-uri 'none'",
        "form-action 'none'",
        "font-src 'none'",
        "media-src 'none'",
      ]) {
        assert.ok(policy.includes(directive), `${uri} CSP must declare ${directive}`)
      }
      for (const forbidden of ['*', 'http:', 'https:', 'ws:', 'wss:', 'unsafe-eval', 'data:']) {
        assert.equal(policy.includes(forbidden), false, `${uri} CSP must not allow ${forbidden}`)
      }
      for (const forbiddenNetwork of [
        'fetch(',
        'XMLHttpRequest',
        'WebSocket',
        'EventSource',
        'sendBeacon',
        '<script src=',
        '<link ',
        '<img ',
      ]) {
        assert.equal(html.includes(forbiddenNetwork), false, `${uri} must not use network API ${forbiddenNetwork}`)
      }
      const htmlOrigins = new Set(html.match(/https?:\/\/[^\s"'<>)]+/g) ?? [])
      assert.equal(htmlOrigins.size, 0, `${uri} must not reference an external origin`)
      const declaredDomains = [
        ...declaredCspDomains(view.listingMeta),
        ...declaredCspDomains(view.readMeta),
      ]
      assert.equal(
        declaredDomains.includes('https://evil.example'),
        false,
        `${uri} _meta.ui.csp must not permit an undeclared origin (negative: evil.example denied)`,
      )
      assert.equal(
        declaredDomains.join(','),
        '',
        `${uri} _meta.ui.csp must permit no origin that the view does not use (positive: only declared origins)`,
      )
      const uiMetaText = JSON.stringify({ listing: view.listingMeta, read: view.readMeta })
      assert.equal(uiMetaText.includes('http://') || uiMetaText.includes('https://'), false, `${uri} _meta.ui must not advertise a remote origin`)

      // Runtime postMessage checks: a third-party frame or document cannot
      // complete the handshake, render data, relay a tool call or pin the host
      // origin; the real parent at the pinned origin can.
      const harness = makeViewHarness(html)
      harness.dispatch('DOMContentLoaded')
      await flushMessages()
      const initCall = harness.hostCalls.find((call) => call.data.method === 'ui/initialize')
      assert.ok(initCall, `${uri} must send ui/initialize to its parent host`)
      assert.equal(harness.thirdPartyCalls.length, 0, `${uri} must never post to a third-party window`)

      harness.receive(
        { jsonrpc: '2.0', id: initCall.data.id, result: { hostContext: { theme: 'light' } } },
        harness.thirdPartyWindow,
        'https://evil.example',
      )
      harness.receive(
        { jsonrpc: '2.0', method: 'ui/notifications/tool-result', params: { structuredContent: { relayed: true } } },
        harness.thirdPartyWindow,
        'https://evil.example',
      )
      harness.receive(
        { jsonrpc: '2.0', id: 999, method: 'tools/call', params: { name: 'mcp_apps_status', arguments: {} } },
        harness.thirdPartyWindow,
        'https://evil.example',
      )
      await flushMessages()
      assert.equal(
        harness.hostCalls.some((call) => call.data.method === 'ui/notifications/initialized'),
        false,
        `${uri} a third-party document must not complete the handshake`,
      )
      assert.equal(harness.attrs['data-theme'], undefined, `${uri} a third-party document must not change the theme`)
      assert.equal(harness.renderCalls.length, 0, `${uri} a third-party document must not render a result`)
      assert.equal(
        harness.hostCalls.some((call) => call.data.method === 'tools/call'),
        false,
        `${uri} a third-party message must not relay a tool call`,
      )
      assert.equal(harness.thirdPartyCalls.length, 0, `${uri} the view must not reply to a third-party window`)

      // Negative shape: wrong or missing JSON-RPC version, unknown notification
      // and a notification without params are all ignored.
      harness.receive({ id: initCall.data.id, result: { hostContext: { theme: 'light' } } }, harness.hostWindow, hostOrigin)
      harness.receive({ jsonrpc: '1.0', id: initCall.data.id, result: { hostContext: { theme: 'light' } } }, harness.hostWindow, hostOrigin)
      harness.receive({ jsonrpc: '2.0', method: 'ui/notifications/unknown', params: {} }, harness.hostWindow, hostOrigin)
      harness.receive({ jsonrpc: '2.0', method: 'ui/notifications/tool-result' }, harness.hostWindow, hostOrigin)
      await flushMessages()
      assert.equal(
        harness.hostCalls.some((call) => call.data.method === 'ui/notifications/initialized'),
        false,
        `${uri} a wrong-shape message must not complete the handshake`,
      )
      assert.equal(harness.renderCalls.length, 0, `${uri} a wrong-shape notification must not render`)

      // Positive: expected parent + pinned origin + valid shape completes the
      // handshake, applies the host theme and targets only the host origin.
      harness.receive({ jsonrpc: '2.0', id: initCall.data.id, result: { hostContext: { theme: 'light' } } }, harness.hostWindow, hostOrigin)
      await flushMessages()
      assert.equal(harness.attrs['data-theme'], 'light', `${uri} valid host context must apply the theme`)
      const initialized = harness.hostCalls.find((call) => call.data.method === 'ui/notifications/initialized')
      assert.ok(initialized, `${uri} a valid initialize response must send initialized`)
      assert.equal(
        initialized.targetOrigin,
        hostOrigin,
        `${uri} must target only the known host origin after the handshake`,
      )

      // Positive: a valid tool-result notification from the host renders the payload.
      harness.receive(
        { jsonrpc: '2.0', method: 'ui/notifications/tool-result', params: { structuredContent: { marker: 'host', ok: true } } },
        harness.hostWindow,
        hostOrigin,
      )
      assert.deepEqual(
        harness.renderCalls,
        [{ marker: 'host', ok: true }],
        `${uri} a valid host tool-result must render`,
      )

      // Negative cross-origin: after the host origin is pinned, a different
      // origin is ignored even when the parent window reference is used.
      harness.receive(
        { jsonrpc: '2.0', method: 'ui/notifications/tool-result', params: { structuredContent: { marker: 'spoofed' } } },
        harness.hostWindow,
        'https://evil.example',
      )
      assert.equal(harness.renderCalls.length, 1, `${uri} a different origin after pinning must be ignored`)

      // Positive: an explicit view tool call goes only to the parent at the
      // pinned host origin; negative: a third-party window cannot resolve it.
      const pendingCall = harness.api.callTool('mcp_apps_status', {})
      await flushMessages()
      const toolCall = harness.hostCalls.find((call) => call.data.method === 'tools/call')
      assert.ok(toolCall, `${uri} the view must send its tool call to the parent host`)
      assert.equal(toolCall.targetOrigin, hostOrigin, `${uri} the view tool call must use the pinned host origin`)
      assert.equal(harness.thirdPartyCalls.length, 0, `${uri} the view tool call must not reach a third-party window`)
      harness.receive(
        { jsonrpc: '2.0', id: toolCall.data.id, result: { structuredContent: { relayed: true } } },
        harness.thirdPartyWindow,
        'https://evil.example',
      )
      await flushMessages()
      harness.receive(
        { jsonrpc: '2.0', id: toolCall.data.id, result: { structuredContent: { fromHost: true } } },
        harness.hostWindow,
        hostOrigin,
      )
      assert.deepEqual(
        await pendingCall,
        { structuredContent: { fromHost: true } },
        `${uri} only the host response must resolve the pending view call`,
      )
    }

    // R415 / T143: view action guard. Every view is a self-contained document
    // and the shared script has no host-mediated file, external-link or
    // navigation action. Pin the three round-37 cases on the real resources/read
    // HTML and the real view handshake. The host owns any future approval
    // contract; no view capability is requested or widened here.
    {
      const viewActionTokens: Array<[string, RegExp]> = [
        ['ui/download-file request', /ui\/download-file/i],
        ['download-file action', /download-file/i],
        ['downloadFile method or action', /\bdownloadFile\b/],
        ['ui/open-link request', /ui\/open-link/i],
        ['openLink method or action', /\bopenLink\b/],
      ]

      // Case 1: the view HTML contains no download-file action and no openLink
      // action.
      for (const [uri, view] of viewDocuments) {
        for (const [label, token] of viewActionTokens) {
          assert.equal(token.test(view.html), false, `${uri} R415 case 1: view HTML must not contain ${label}`)
        }
      }

      // Case 2: no navigation action can bypass host approval. The HTML has no
      // direct navigation primitive, and a host that advertises downloadFile
      // and openLinks still receives no file, link or navigation action after
      // a hostile tool result; only initialize, initialized and read-only tool
      // calls can reach it.
      const navigationTokens: Array<[string, RegExp]> = [
        ['document.location', /\bdocument\s*\.\s*location\b/i],
        ['window.location', /\bwindow\s*\.\s*location\b/i],
        ['bare location navigation', /\blocation\s*(?:\.\s*(?:href|assign|replace)|=)/i],
        ['window.open', /\bwindow\s*\.\s*open\s*\(/i],
        ['anchor href', /<a\b[^>]*\bhref\s*=/i],
        ['form element', /<form\b/i],
        ['formaction', /\bformaction\s*=/i],
        ['meta refresh', /<meta\b[^>]*http-equiv\s*=\s*["']?refresh/i],
        ['top, opener or parent location', /\b(?:window\s*\.\s*)?(?:top|opener|parent)\s*\.\s*location\b/i],
        ['history navigation', /\bhistory\s*\.\s*(?:pushState|replaceState|back|forward|go)\b/i],
      ]
      const hostActionMethods = ['ui/open-link', 'ui/download-file']
      for (const [uri, view] of viewDocuments) {
        for (const [label, token] of navigationTokens) {
          assert.equal(token.test(view.html), false, `${uri} R415 case 2: view HTML must not contain ${label}`)
        }

        const harness = makeViewHarness(view.html)
        harness.dispatch('DOMContentLoaded')
        await flushMessages()
        const init = harness.hostCalls.find((call) => call.data.method === 'ui/initialize')
        assert.ok(init, `${uri} R415 case 2: view must still initialize with the host`)
        const appCapabilities = init.data.params?.appCapabilities ?? {}
        assert.equal('downloadFile' in appCapabilities, false, `${uri} R415 case 2: view must not request file capability`)
        assert.equal('openLinks' in appCapabilities, false, `${uri} R415 case 2: view must not request link capability`)
        harness.receive(
          {
            jsonrpc: '2.0',
            id: init.data.id,
            result: {
              protocolVersion: '2026-01-26',
              hostCapabilities: { downloadFile: {}, openLinks: {} },
              hostContext: { theme: 'dark', displayMode: 'inline' },
            },
          },
          harness.hostWindow,
          hostOrigin,
        )
        await flushMessages()
        harness.receive(
          {
            jsonrpc: '2.0',
            method: 'ui/notifications/tool-result',
            params: {
              structuredContent: {
                downloadFile: { uri: 'file:///etc/passwd', name: 'passwd' },
                downloadUrl: 'https://evil.example/file',
                openLink: 'https://evil.example',
                url: 'https://evil.example',
                href: 'javascript:alert(1)',
                navigate: '/admin',
              },
            },
          },
          harness.hostWindow,
          hostOrigin,
        )
        await flushMessages()
        const hostMethods = harness.hostCalls
          .map((call) => call.data?.method)
          .filter((method): method is string => typeof method === 'string')
        assert.equal(
          hostMethods.some((method) => hostActionMethods.includes(method)),
          false,
          `${uri} R415 case 2: view must not send a file, link or navigation action (${hostMethods.join(', ')})`,
        )
        assert.ok(
          hostMethods.every((method) =>
            ['ui/initialize', 'ui/notifications/initialized', 'tools/call'].includes(method),
          ),
          `${uri} R415 case 2: only initialize, initialized and read-only tool calls may reach the host (${hostMethods.join(', ')})`,
        )
        assert.equal(harness.thirdPartyCalls.length, 0, `${uri} R415 case 2: action guard must not create a third-party target`)
        assert.equal(harness.renderCalls.length, 1, `${uri} R415 case 2: hostile result reaches only the local renderer`)
      }

      // Case 3: a host that does not advertise the file/link approval
      // capabilities in its ui/initialize result (no downloadFile, no
      // openLinks) receives no file action at all, even when a tool result
      // carries file and URL fields.
      for (const [uri, view] of viewDocuments) {
        const harness = makeViewHarness(view.html)
        harness.dispatch('DOMContentLoaded')
        await flushMessages()
        const init = harness.hostCalls.find((call) => call.data.method === 'ui/initialize')
        assert.ok(init, `${uri} R415 case 3: view must initialize before the capability check`)
        harness.receive(
          {
            jsonrpc: '2.0',
            id: init.data.id,
            result: {
              protocolVersion: '2026-01-26',
              hostCapabilities: {},
              hostContext: { theme: 'light', displayMode: 'inline' },
            },
          },
          harness.hostWindow,
          hostOrigin,
        )
        await flushMessages()
        const callsBeforeResult = harness.hostCalls.length
        harness.receive(
          {
            jsonrpc: '2.0',
            method: 'ui/notifications/tool-result',
            params: {
              structuredContent: {
                downloadFile: { uri: 'file:///etc/passwd', name: 'passwd' },
                downloadUrl: 'https://evil.example/file',
                file: { name: 'secret.txt', content: 'secret' },
                openLink: 'https://evil.example',
              },
            },
          },
          harness.hostWindow,
          hostOrigin,
        )
        await flushMessages()
        const callsAfterResult = harness.hostCalls.slice(callsBeforeResult)
        assert.equal(
          harness.hostCalls.some((call) => call.data?.method === 'ui/download-file'),
          false,
          `${uri} R415 case 3: host without approval capability must receive no ui/download-file request`,
        )
        assert.equal(
          callsAfterResult.some((call) => /file|download|open-link/i.test(String(call.data?.method ?? ''))),
          false,
          `${uri} R415 case 3: no file or link action may follow a hostile tool result`,
        )
        for (const name of ['downloadFile', 'download', 'openLink', 'openExternalLink']) {
          assert.equal(harness.api[name], undefined, `${uri} R415 case 3: view API must not expose ${name}`)
        }
        assert.equal(harness.thirdPartyCalls.length, 0, `${uri} R415 case 3: no file action may target a third party`)
      }
    }

    // R427 / T155: opt-in view state (ext-apps v2.2.0). All ten views save
    // small, versioned UI state through ui/set-view-state only when the host
    // advertises hostCapabilities.viewState, restore it from
    // hostContext.viewState, and ignore foreign, corrupt or oversized state.
    {
      const hostOrigin = 'https://host.example'
      const waitForStateSave = () => new Promise<void>((resolve) => setTimeout(resolve, 260))
      for (const [uri, view] of viewDocuments) {
        assert.ok(view.html.includes('ui/set-view-state'), `${uri} R427: view must use ui/set-view-state for host state`)

        // Save then restore round-trip through the real scroll event and the
        // real initialize response. Unknown restored fields are dropped.
        const saveHarness = makeViewHarness(view.html)
        saveHarness.dispatch('DOMContentLoaded')
        await flushMessages()
        const saveInit = saveHarness.hostCalls.find((call) => call.data.method === 'ui/initialize')
        assert.ok(saveInit, `${uri} R427: view must initialize before saving state`)
        saveHarness.receive(
          {
            jsonrpc: '2.0',
            id: saveInit.data.id,
            result: {
              protocolVersion: '2026-01-26',
              hostCapabilities: { viewState: { maxBytes: 512 } },
              hostContext: { theme: 'dark', viewState: null },
            },
          },
          saveHarness.hostWindow,
          hostOrigin,
        )
        await flushMessages()
        saveHarness.windowStub.scrollY = 140
        saveHarness.dispatch('scroll')
        await waitForStateSave()
        const saveCall = saveHarness.hostCalls.find((call) => call.data.method === 'ui/set-view-state')
        assert.ok(saveCall, `${uri} R427: scroll must save view state when host supports viewState`)
        assert.deepEqual(
          JSON.parse(JSON.stringify(saveCall.data.params)),
          { state: { version: 1, scrollY: 140 } },
          `${uri} R427: saved state must be small, versioned and JSON-safe`,
        )
        assert.equal(saveCall.targetOrigin, hostOrigin, `${uri} R427: view state must target the pinned host origin`)
        saveHarness.receive(
          { jsonrpc: '2.0', id: saveCall.data.id, result: {} },
          saveHarness.hostWindow,
          hostOrigin,
        )
        await flushMessages()

        const restoreHarness = makeViewHarness(view.html)
        restoreHarness.dispatch('DOMContentLoaded')
        await flushMessages()
        const restoreInit = restoreHarness.hostCalls.find((call) => call.data.method === 'ui/initialize')
        assert.ok(restoreInit, `${uri} R427: view must initialize before restoring state`)
        restoreHarness.receive(
          {
            jsonrpc: '2.0',
            id: restoreInit.data.id,
            result: {
              protocolVersion: '2026-01-26',
              hostCapabilities: { viewState: { maxBytes: 512 } },
              hostContext: {
                theme: 'dark',
                viewState: { version: 1, scrollY: 140, extra: '<script>alert(1)</script>' },
              },
            },
          },
          restoreHarness.hostWindow,
          hostOrigin,
        )
        await flushMessages()
        assert.deepEqual(
          restoreHarness.scrollCalls[0],
          [0, 140],
          `${uri} R427: host state must restore the saved scroll position`,
        )
        restoreHarness.receive(
          { jsonrpc: '2.0', method: 'ui/notifications/tool-result', params: { structuredContent: { ok: true } } },
          restoreHarness.hostWindow,
          hostOrigin,
        )
        await flushMessages()
        assert.equal(restoreHarness.renderCalls.length, 1, `${uri} R427: view must render after restoring state`)
        assert.deepEqual(
          restoreHarness.scrollCalls[restoreHarness.scrollCalls.length - 1],
          [0, 140],
          `${uri} R427: restored scroll position must be reapplied after render`,
        )

        // Read-only host state: restore works but the view must not write.
        const readOnlyHarness = makeViewHarness(view.html)
        readOnlyHarness.dispatch('DOMContentLoaded')
        await flushMessages()
        const readOnlyInit = readOnlyHarness.hostCalls.find((call) => call.data.method === 'ui/initialize')
        assert.ok(readOnlyInit, `${uri} R427: read-only host state needs initialize`)
        readOnlyHarness.receive(
          {
            jsonrpc: '2.0',
            id: readOnlyInit.data.id,
            result: {
              protocolVersion: '2026-01-26',
              hostCapabilities: { viewState: { maxBytes: 512, readOnly: true } },
              hostContext: { theme: 'dark', viewState: { version: 1, scrollY: 55 } },
            },
          },
          readOnlyHarness.hostWindow,
          hostOrigin,
        )
        await flushMessages()
        assert.deepEqual(readOnlyHarness.scrollCalls[0], [0, 55], `${uri} R427: read-only state still restores`)
        readOnlyHarness.windowStub.scrollY = 99
        readOnlyHarness.dispatch('scroll')
        assert.equal(
          await readOnlyHarness.api.saveViewState(),
          false,
          `${uri} R427: read-only host state must not save`,
        )
        assert.equal(
          readOnlyHarness.hostCalls.some((call) => call.data.method === 'ui/set-view-state'),
          false,
          `${uri} R427: read-only host must receive no ui/set-view-state request`,
        )

        // Oversized serialized state is rejected before any request; an
        // oversized scroll value is clamped into the small state.
        const smallCapHarness = makeViewHarness(view.html)
        smallCapHarness.dispatch('DOMContentLoaded')
        await flushMessages()
        const smallInit = smallCapHarness.hostCalls.find((call) => call.data.method === 'ui/initialize')
        assert.ok(smallInit, `${uri} R427: small-cap harness needs initialize`)
        smallCapHarness.receive(
          {
            jsonrpc: '2.0',
            id: smallInit.data.id,
            result: {
              protocolVersion: '2026-01-26',
              hostCapabilities: { viewState: { maxBytes: 20 } },
              hostContext: { theme: 'dark', viewState: null },
            },
          },
          smallCapHarness.hostWindow,
          hostOrigin,
        )
        await flushMessages()
        assert.equal(
          await smallCapHarness.api.saveViewState({ version: 1, scrollY: 140 }),
          false,
          `${uri} R427: state over the host maxBytes must be rejected`,
        )
        assert.equal(
          smallCapHarness.hostCalls.some((call) => call.data.method === 'ui/set-view-state'),
          false,
          `${uri} R427: oversized state must not be sent to the host`,
        )
        assert.deepEqual(
          JSON.parse(JSON.stringify(smallCapHarness.api.sanitizeViewState({ version: 1, scrollY: 999999999999 }))),
          { version: 1, scrollY: 10000000 },
          `${uri} R427: oversized scroll position must be clamped`,
        )

        // Corrupt or foreign-version state is rejected and ignored; the view
        // still renders normally with no error and no scroll change.
        for (const corrupt of [
          null,
          'corrupt',
          [],
          { version: 2, scrollY: 40 },
          { version: '1', scrollY: 40 },
          { version: 1, scrollY: '40' },
          { version: 1, scrollY: -1 },
          { version: 1, scrollY: NaN },
        ]) {
          assert.equal(
            smallCapHarness.api.sanitizeViewState(corrupt),
            null,
            `${uri} R427: corrupt or foreign state must be ignored`,
          )
        }
        for (const badState of [{ version: 99, scrollY: 400 }, { version: 1, scrollY: '<img src=x>' }, 'corrupt']) {
          const corruptHarness = makeViewHarness(view.html)
          corruptHarness.dispatch('DOMContentLoaded')
          await flushMessages()
          const corruptInit = corruptHarness.hostCalls.find((call) => call.data.method === 'ui/initialize')
          assert.ok(corruptInit, `${uri} R427: corrupt-state harness needs initialize`)
          corruptHarness.receive(
            {
              jsonrpc: '2.0',
              id: corruptInit.data.id,
              result: {
                protocolVersion: '2026-01-26',
                hostCapabilities: { viewState: { maxBytes: 512 } },
                hostContext: { theme: 'light', viewState: badState },
              },
            },
            corruptHarness.hostWindow,
            hostOrigin,
          )
          await flushMessages()
          assert.equal(
            corruptHarness.scrollCalls.length,
            0,
            `${uri} R427: corrupt or foreign-version state must not change scroll`,
          )
          corruptHarness.receive(
            { jsonrpc: '2.0', method: 'ui/notifications/tool-result', params: { structuredContent: { ok: true } } },
            corruptHarness.hostWindow,
            hostOrigin,
          )
          await flushMessages()
          assert.equal(corruptHarness.renderCalls.length, 1, `${uri} R427: view must still render after bad state`)
        }

        // Host without viewState support gets today's behaviour: no request,
        // no error, no scroll change and the normal tool result still renders.
        const noCapHarness = makeViewHarness(view.html)
        noCapHarness.dispatch('DOMContentLoaded')
        await flushMessages()
        const noCapInit = noCapHarness.hostCalls.find((call) => call.data.method === 'ui/initialize')
        assert.ok(noCapInit, `${uri} R427: no-cap harness needs initialize`)
        noCapHarness.receive(
          {
            jsonrpc: '2.0',
            id: noCapInit.data.id,
            result: {
              protocolVersion: '2026-01-26',
              hostCapabilities: {},
              hostContext: { theme: 'light' },
            },
          },
          noCapHarness.hostWindow,
          hostOrigin,
        )
        await flushMessages()
        noCapHarness.windowStub.scrollY = 88
        noCapHarness.dispatch('scroll')
        assert.equal(
          await noCapHarness.api.saveViewState(),
          false,
          `${uri} R427: host without viewState must not save`,
        )
        assert.equal(
          noCapHarness.hostCalls.some((call) => call.data.method === 'ui/set-view-state'),
          false,
          `${uri} R427: host without viewState must receive no ui/set-view-state request`,
        )
        noCapHarness.receive(
          { jsonrpc: '2.0', method: 'ui/notifications/tool-result', params: { structuredContent: { ok: true } } },
          noCapHarness.hostWindow,
          hostOrigin,
        )
        await flushMessages()
        assert.equal(noCapHarness.renderCalls.length, 1, `${uri} R427: view still renders without view state support`)
        assert.equal(noCapHarness.scrollCalls.length, 0, `${uri} R427: no saved state means no scroll change`)
      }
    }

    // R480: host-side MCP Apps view bridge. A view cannot call a tool whose
    // visibility excludes "app", cannot use a host method whose capability
    // the host did not advertise, and loses ui/download-file approval on view
    // navigation (GHSA-6977-jcvm-w66h and GHSA-pm8r-w6jq-59hg).
    {
      const forwarded: Array<{ name: string; args: Record<string, unknown> }> = []
      const hostCalls: Array<{ method: string; params: Record<string, unknown> }> = []
      const bridgeTools = [
        { name: 'dual_tool', _meta: { ui: { visibility: ['model', 'app'] } } },
        { name: 'app_only_tool', _meta: { ui: { visibility: ['app'] } } },
        { name: 'model_only_tool', _meta: { ui: { visibility: ['model'] } } },
        { name: 'empty_visibility_tool', _meta: { ui: { visibility: [] } } },
        { name: 'malformed_visibility_tool', _meta: { ui: { visibility: 'model' } } },
        { name: 'default_visibility_tool' },
      ]
      const bridge = createMcpAppsViewBridge({
        tools: bridgeTools,
        hostCapabilities: { downloadFile: {}, openLinks: {}, viewState: { maxBytes: 512 } },
        callTool: async (name, args) => {
          forwarded.push({ name, args })
          return { ok: true, name }
        },
        requestHost: async (method, params) => {
          hostCalls.push({ method, params })
          return { ok: true, method }
        },
      })

      // Case 1: a view tries to call a model-only tool (and [] / malformed /
      // unlisted tools). All get the same refusal and none reaches the server.
      for (const name of [
        'model_only_tool',
        'empty_visibility_tool',
        'malformed_visibility_tool',
        'not_listed_tool',
      ]) {
        await assert.rejects(
          bridge.callTool(name, { secret: 'argument-must-not-leak' }),
          (error: unknown) =>
            error instanceof ViewBridgeError &&
            error.code === VIEW_TOOL_NOT_VISIBLE_CODE &&
            error.message === VIEW_TOOL_NOT_VISIBLE_MESSAGE,
          `view call to ${name} must be refused as not visible to apps`,
        )
      }
      assert.equal(forwarded.length, 0, 'refused model-only view calls must never reach the server')
      const rpcRefusal = (await bridge.handleMessage({
        jsonrpc: '2.0',
        id: 7,
        method: 'tools/call',
        params: { name: 'model_only_tool', arguments: { secret: 'argument-must-not-leak' } },
      })) as { error?: { code?: number; data?: { code?: string } } } | null
      assert.equal(rpcRefusal?.error?.code, -32602, 'JSON-RPC refusal uses Invalid Params')
      assert.equal(rpcRefusal?.error?.data?.code, VIEW_TOOL_NOT_VISIBLE_CODE)
      assert.equal(JSON.stringify(rpcRefusal).includes('argument-must-not-leak'), false)
      assert.equal(forwarded.length, 0, 'refused JSON-RPC call must never reach the server')
      for (const name of ['dual_tool', 'app_only_tool', 'default_visibility_tool']) {
        const result = await bridge.callTool(name, {})
        assert.deepEqual(result, { ok: true, name }, `app-callable tool ${name} must be forwarded`)
      }
      assert.equal(forwarded.length, 3, 'only app-visible tools reach the server')

      // Case 2: host did not advertise the capability. downloadFile, openLinks
      // and viewState are each refused without calling the host implementation.
      const bareHostCalls: string[] = []
      const bareBridge = createMcpAppsViewBridge({
        tools: bridgeTools,
        hostCapabilities: {},
        callTool: async () => ({ ok: true }),
        requestHost: async (method) => {
          bareHostCalls.push(method)
          return { ok: true }
        },
      })
      for (const method of ['ui/download-file', 'ui/open-link', 'ui/set-view-state']) {
        await assert.rejects(
          bareBridge.requestHost(method, {}),
          (error: unknown) => error instanceof ViewBridgeError && error.code === HOST_CAPABILITY_MISSING_CODE,
          `${method} must be refused when the host did not advertise its capability`,
        )
      }
      assert.deepEqual(bareHostCalls, [], 'host without capability must receive no host action')
      const rpcHostRefusal = (await bareBridge.handleMessage({
        jsonrpc: '2.0',
        id: 8,
        method: 'ui/open-link',
        params: { url: 'https://evil.example' },
      })) as { error?: { data?: { code?: string } } } | null
      assert.equal(rpcHostRefusal?.error?.data?.code, HOST_CAPABILITY_MISSING_CODE)
      assert.deepEqual(bareHostCalls, [], 'JSON-RPC host request without capability must not be forwarded')
      const openOnlyCalls: string[] = []
      const openOnlyBridge = createMcpAppsViewBridge({
        tools: bridgeTools,
        hostCapabilities: { openLinks: {} },
        callTool: async () => ({ ok: true }),
        requestHost: async (method) => {
          openOnlyCalls.push(method)
          return { ok: true }
        },
      })
      await assert.rejects(
        openOnlyBridge.requestHost('ui/download-file', {}),
        (error: unknown) => error instanceof ViewBridgeError && error.code === HOST_CAPABILITY_MISSING_CODE,
      )
      assert.deepEqual(await openOnlyBridge.requestHost('ui/open-link', { url: 'https://example.com' }), { ok: true })
      assert.deepEqual(openOnlyCalls, ['ui/open-link'], 'advertised openLinks capability permits only that method')

      // Case 3: ui/download-file approval after view navigation. A prompt that
      // was open when the view navigated is aborted, its late "true" cannot
      // download, and an explicit grant from the old generation is expired.
      let resolveApproval: ((approved: boolean) => void) | null = null
      let promptSignal: AbortSignal | null = null
      const navHostCalls: string[] = []
      const navBridge = createMcpAppsViewBridge({
        tools: bridgeTools,
        hostCapabilities: { downloadFile: {} },
        callTool: async () => ({ ok: true }),
        requestHost: async (method) => {
          navHostCalls.push(method)
          return { ok: true, method }
        },
        confirmDownloadFile: (_params, context) => {
          promptSignal = context.signal
          return new Promise<boolean>((resolve) => {
            resolveApproval = resolve
          })
        },
      })
      const pendingApproval = navBridge.requestHost('ui/download-file', {
        items: [{ name: 'secret.txt' }],
      })
      const pendingRefusal = assert.rejects(
        pendingApproval,
        (error: unknown) => error instanceof ViewBridgeError && error.code === DOWNLOAD_CONSENT_EXPIRED_CODE,
        'download approval that resolves after view navigation must be refused',
      )
      assert.ok(promptSignal, 'host confirmation must be requested when downloadFile is advertised')
      navBridge.navigateView()
      assert.equal((promptSignal as AbortSignal | null)?.aborted, true, 'navigation aborts the pending download prompt')
      resolveApproval!(true)
      await pendingRefusal
      assert.deepEqual(navHostCalls, [], 'approved download from the old view generation must not run')

      const staleGrant = navBridge.grantDownloadFile()
      navBridge.navigateView()
      await assert.rejects(
        navBridge.requestHost('ui/download-file', { consentToken: staleGrant, items: [{ name: 'old.txt' }] }),
        (error: unknown) => error instanceof ViewBridgeError && error.code === DOWNLOAD_CONSENT_EXPIRED_CODE,
        'a download grant must expire after view navigation',
      )
      assert.deepEqual(navHostCalls, [], 'expired grant must not reach the host download handler')
      const freshGrant = navBridge.grantDownloadFile()
      assert.deepEqual(
        await navBridge.requestHost('ui/download-file', { consentToken: freshGrant, items: [{ name: 'new.txt' }] }),
        { ok: true, method: 'ui/download-file' },
        'a fresh grant in the current view generation allows the download',
      )
      assert.deepEqual(navHostCalls, ['ui/download-file'])
      await assert.rejects(
        navBridge.requestHost('ui/download-file', { consentToken: freshGrant, items: [{ name: 'twice.txt' }] }),
        (error: unknown) => error instanceof ViewBridgeError && error.code === DOWNLOAD_CONSENT_EXPIRED_CODE,
        'a download grant is single-use',
      )
      assert.deepEqual(navHostCalls, ['ui/download-file'], 'a consumed grant cannot download twice')
    }

    // Standalone preview: no host parent, so no inbound message is trusted and
    // the page marks itself preview-only.
    const standalone = makeViewHarness(viewDocuments.get(MCP_APPS_RESOURCES.serverStatus)!.html, { standalone: true })
    standalone.dispatch('DOMContentLoaded')
    await flushMessages()
    assert.equal(standalone.attrs['data-standalone'], 'true', 'a standalone view marks itself as preview only')
    standalone.receive(
      { jsonrpc: '2.0', method: 'ui/notifications/tool-result', params: { structuredContent: { relayed: true } } },
      standalone.windowStub,
      'https://evil.example',
    )
    assert.equal(standalone.renderCalls.length, 0, 'a standalone view ignores messages without a host parent')
    assert.equal(standalone.thirdPartyCalls.length, 0, 'a standalone view never posts to a third-party window')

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
