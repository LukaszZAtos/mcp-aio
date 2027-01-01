/**
 * R89 Events extension (SEP-3415, io.modelcontextprotocol/events) suite.
 *
 * Run from console/:
 *   npx tsx tests/events-extension.test.ts
 */
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto'
import { createServer } from 'node:http'
import { appendFile, chmod, mkdir, readFile, readdir, rm, symlink, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

import { config } from '../agent-env-mcp-server/src/config.js'
import type { Config } from '../agent-env-mcp-server/src/config.js'
import { EventStore, decodeEventCursor, encodeEventCursor } from '../agent-env-mcp-server/src/store/events.js'
import { WebhookService, isPrivateAddress, validateWebhookTarget, webhookTrustedOrigins, WEBHOOK_RETRY_DELAYS_MS } from '../agent-env-mcp-server/src/store/webhooks.js'

const consoleRoot = join(dirname(fileURLToPath(import.meta.url)), '..')
const MODERN = '2026-07-28'
const RAW_SECRET = 'sk-proj-EVENTSSECRETABCDEFGHIJKLMNOPQRSTUV'
const PRIVATE_BODY = 'PRIVATE-FEEDBACK-BODY-never-in-events'
const PRIVATE_FILE = 'SECRET-FILE-CONTENT-never-in-events'
const R474_NOTE_SECRET = 'R474-PRIVATE-MEMORY-NOTE-never-in-store'

// R424 (T152): the Events docs must keep the minimum client SDK 2.6.0 and the
// dated source URLs. Pure document text checks; no network.
const R424_SOURCES = [
  'https://modelcontextprotocol.io/seps/3415-events-extension',
  'https://modelcontextprotocol.io/specification/2026-07-28/basic/transports/streamable-http',
  'https://github.com/modelcontextprotocol/typescript-sdk/releases/tag/v2.6.0',
  'https://github.com/modelcontextprotocol/typescript-sdk/blob/v2.6.0/packages/client/CHANGELOG.md',
  'https://github.com/modelcontextprotocol/servers/pull/6009',
  'https://github.com/modelcontextprotocol/inspector/pull/3352',
] as const

function assertEventsMcpNameNote(text: string, label: string): void {
  assert.ok(
    /client SDK 2\.6\.0 or newer is the\s+minimum\s+client\s+version/i.test(text),
    `${label} must state client SDK 2.6.0 or newer is the minimum client version (R424)`,
  )
  assert.ok(text.includes('400'), `${label} must state HTTP 400 for an older client (R424)`)
  assert.ok(text.includes('-32020'), `${label} must state HeaderMismatch -32020 (R424)`)
  for (const method of ['events/poll', 'events/stream', 'events/subscribe', 'events/unsubscribe']) {
    assert.ok(text.includes(method), `${label} must name ${method} (R424)`)
  }
  for (const source of R424_SOURCES) {
    assert.ok(text.includes(source), `${label} must cite the dated source ${source} (R424)`)
  }
  assert.match(text, /read 2026-12-21/, `${label} must date the sources read 2026-12-21 (R424)`)
}

function homeConfig(home: string): Config {
  return {
    ...config,
    home,
    workspaceDir: consoleRoot,
    memoryDir: join(home, 'memory'),
    skillsDir: join(home, 'skills'),
    skillGateFile: join(home, 'skills', '.gate', 'skill-gate.jsonl'),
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

async function checkWebhookShutdown(stores: ConstructorParameters<typeof WebhookService>) {
  const service = new WebhookService(...stores)
  let release!: () => void
  const blocked = new Promise<void>(resolve => { release = resolve })
  let started = false
  service.cleanup = async () => {
    started = true
    await blocked
  }
  service.start()
  assert.ok(started)
  let stopped = false
  const shutdown = service.stop().then(() => { stopped = true })
  try {
    await new Promise<void>(resolve => setImmediate(resolve))
    assert.equal(stopped, false, 'stop must drain an in-flight webhook poll before deleting its storage')
  } finally {
    release()
    await shutdown
  }
  assert.ok(stopped)
}

async function main(): Promise<void> {
  // R424 / T152: offline doc check for the Events Mcp-Name compatibility note.
  for (const rel of ['events.md', 'client-compatibility.md']) {
    const doc = await readFile(join(consoleRoot, 'docs', rel), 'utf8')
    assertEventsMcpNameNote(doc, `docs/${rel}`)
  }
  const r424EventsDoc = await readFile(join(consoleRoot, 'docs', 'events.md'), 'utf8')
  assert.throws(
    () => assertEventsMcpNameNote(r424EventsDoc.replaceAll('2.6.0', '2.5.0'), 'removed SDK version'),
    /minimum client version/,
    'R424: the doc check must fail if the minimum client SDK 2.6.0 disappears',
  )
  assert.throws(
    () => assertEventsMcpNameNote(r424EventsDoc.replaceAll('read 2026-12-21', 'read 2026-12-01'), 'removed source date'),
    /2026-12-21/,
    'R424: the doc check must fail if the dated source disappears',
  )
  assert.throws(
    () => assertEventsMcpNameNote(
      r424EventsDoc.replaceAll('https://github.com/modelcontextprotocol/servers/pull/6009', 'https://example.invalid/no-source'),
      'removed source URL',
    ),
    /must cite the dated source/,
    'R424: the doc check must fail if a source URL disappears',
  )
  const stamp = `${Date.now()}-${Math.random().toString(16).slice(2)}`
  const home = join('/tmp', `events-extension-test-${stamp}`)
  const workspace = join(home, 'workspace')
  await mkdir(join(home, 'skills', '.gate'), { recursive: true })
  await mkdir(workspace, { recursive: true })
  await writeFile(join(workspace, 'watch.txt'), 'version one\n', 'utf8')
  await writeFile(join(workspace, 'big.txt'), `BIG_START\n${'q'.repeat(6000)}\nBIG_END\n`, 'utf8')

  const { createMcpAioApp } = await import('../server.js')
  const previousMaxEntries = process.env.AGENT_ENV_EVENTS_MAX_ENTRIES
  const previousEventsEnabled = process.env.AGENT_ENV_EVENTS_ENABLED
  process.env.AGENT_ENV_EVENTS_MAX_ENTRIES = '64'
  process.env.AGENT_ENV_EVENTS_ENABLED = '1'
  let created: Awaited<ReturnType<typeof createMcpAioApp>>
  try {
    created = await createMcpAioApp({
      ...homeConfig(home),
      workspaceDir: workspace,
      sandboxDir: join(home, 'sandbox'),
      irreversibleGuard: true,
      approvalsOutOfBandEnabled: true,
      approvalsOutOfBandTtlMs: 60_000,
    } as Config, { disableScheduler: true })
  } finally {
    if (previousMaxEntries === undefined) delete process.env.AGENT_ENV_EVENTS_MAX_ENTRIES
    else process.env.AGENT_ENV_EVENTS_MAX_ENTRIES = previousMaxEntries
  }
  const { app, stores, stopBackground } = created
  const server = app.listen(0, '127.0.0.1')
  await new Promise<void>((done) => server.once('listening', () => done()))
  const address = server.address()
  if (!address || typeof address !== 'object') throw new Error('the app did not bind a port')
  const base = `http://127.0.0.1:${address.port}`

  try {
    const claim = await fetch(`${base}/api/auth/claim`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ passcode: 'events-extension-password' }),
    })
    assert.equal(claim.status, 201)
    const { sessionToken } = (await claim.json()) as { sessionToken: string }
    const mint = async (label: string, role: 'admin' | 'agent', scopes: string[]): Promise<string> => {
      const res = await fetch(`${base}/api/tokens`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${sessionToken}` },
        body: JSON.stringify({ label, role, scopes }),
      })
      const body = (await res.json()) as { token?: string; error?: string }
      assert.ok(body.token, `token mint failed: ${body.error ?? res.status}`)
      return body.token!
    }
    const adminToken = await mint('r89-admin', 'admin', ['mcp:call', 'mcp:write', 'traces:read', 'admin'])
    const agentA = await mint('r89-agent-a', 'agent', ['mcp:call', 'mcp:write'])
    const agentB = await mint('r89-agent-b', 'agent', ['mcp:call'])
    const approvalAgent = await mint('r406-approval-agent', 'agent', ['mcp:call', 'mcp:write', 'memory:read', 'memory:write'])

    interface RpcReply { status: number; result: Record<string, any>; error: Record<string, any> | undefined }
    const rpc = async (
      token: string,
      query: string,
      method: string,
      params: Record<string, unknown>,
      options: { name?: string } = {},
    ): Promise<RpcReply> => {
      const headers: Record<string, string> = {
        'Content-Type': 'application/json',
        Accept: 'application/json, text/event-stream',
        Authorization: `Bearer ${token}`,
        'MCP-Protocol-Version': MODERN,
        'Mcp-Method': method,
      }
      const namedMethods = new Set(['tools/call', 'prompts/get', 'events/poll', 'events/stream', 'events/subscribe', 'events/unsubscribe'])
      const headerName = options.name !== undefined
        ? options.name
        : method === 'resources/read'
          ? String(params.uri ?? '')
          : namedMethods.has(method)
            ? String(params.name ?? '')
            : undefined
      if (headerName) headers['Mcp-Name'] = headerName
      const response = await fetch(`${base}/mcp?${query}`, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          jsonrpc: '2.0',
          id: 1,
          method,
          params: {
            ...params,
            _meta: {
              'io.modelcontextprotocol/protocolVersion': MODERN,
              'io.modelcontextprotocol/clientInfo': { name: 'events-extension-test', version: '1.0.0' },
              'io.modelcontextprotocol/clientCapabilities': {},
            },
          },
        }),
      })
      const text = await response.text()
      let payload: Record<string, any> = {}
      try {
        payload = JSON.parse(text) as Record<string, any>
      } catch {
        const data = text.split('\n').filter((line) => line.startsWith('data:')).map((line) => line.slice(5).trim()).filter(Boolean)
        payload = JSON.parse(data[data.length - 1] ?? '{}') as Record<string, any>
      }
      return { status: response.status, result: (payload.result ?? {}) as Record<string, any>, error: payload.error as Record<string, any> | undefined }
    }
    const poll = async (
      token: string,
      name: string,
      extra: Record<string, unknown> = {},
    ): Promise<Record<string, any>> => {
      const reply = await rpc(token, 'profile=full', 'events/poll', { name, ...extra })
      assert.equal(reply.status, 200, JSON.stringify(reply.error))
      assert.equal(reply.error, undefined, `events/poll ${name} failed: ${JSON.stringify(reply.error)}`)
      assert.equal(reply.result.resultType, 'complete')
      return reply.result
    }
    const start = async (token: string, name: string, args?: Record<string, unknown>): Promise<string> => {
      const result = await poll(token, name, { cursor: null, ...(args ? { arguments: args } : {}) })
      assert.deepEqual(result.events, [], 'cursor null starts from now')
      assert.equal(typeof result.cursor, 'string')
      return result.cursor as string
    }
    const callTool = async (token: string, query: string, name: string, args: Record<string, unknown>): Promise<Record<string, any>> => {
      const reply = await rpc(token, query, 'tools/call', { name, arguments: args }, { name })
      assert.equal(reply.status, 200, JSON.stringify(reply.error))
      assert.equal(reply.error, undefined, `${name} failed: ${JSON.stringify(reply.error)}`)
      return reply.result
    }

    // 1. Discovery and card advertise Events; no tool is added.
    const discover = await rpc(adminToken, 'profile=full', 'server/discover', {})
    const caps = discover.result.capabilities as Record<string, any>
    const eventsCap = caps.extensions?.['io.modelcontextprotocol/events'] as Record<string, any> | undefined
    assert.ok(eventsCap, 'server/discover must advertise io.modelcontextprotocol/events')
    assert.deepEqual(eventsCap.delivery, ['poll', 'stream'])
    assert.ok(Array.isArray(eventsCap.methods) && eventsCap.methods.includes('events/stream'))
    const cardRes = await fetch(`${base}/server-card`)
    assert.equal(cardRes.status, 200)
    const card = (await cardRes.json()) as Record<string, any>
    assert.deepEqual(card.remotes[0].extensionsInfo, caps.extensions, 'server card extensions must equal server/discover')
    assert.ok('io.modelcontextprotocol/events' in card.remotes[0].extensionsInfo)
    const toolsOf = async (profile: string): Promise<Array<{ name: string }>> => {
      const reply = await rpc(adminToken, `profile=${profile}`, 'tools/list', {}, { name: '' })
      return (reply.result.tools as Array<{ name: string }>) ?? []
    }
    assert.equal((await toolsOf('gateway')).length, 5)
    assert.equal((await toolsOf('full')).length, 400)
    assert.equal((await toolsOf('full')).some((tool) => tool.name.startsWith('events/')), false, 'events methods are not tools')

    // R341: SDK 2.6 requires Mcp-Name on events/* in createMcpHandler (400 / -32020).
    const missingEventName = await rpc(adminToken, 'profile=full', 'events/poll', { name: 'feedback.created', cursor: null }, { name: '' })
    assert.equal(missingEventName.status, 400, 'events/poll without Mcp-Name must be HTTP 400')
    assert.equal(missingEventName.error?.code, -32020, 'events/poll without Mcp-Name must answer -32020')
    const wrongEventName = await rpc(adminToken, 'profile=full', 'events/poll', { name: 'feedback.created', cursor: null }, { name: 'task.finished' })
    assert.equal(wrongEventName.status, 400, 'events/poll with a mismatched Mcp-Name must be HTTP 400')
    assert.equal(wrongEventName.error?.code, -32020, 'events/poll with a mismatched Mcp-Name must answer -32020')

    // 2. events/list returns the event types with schemas, delivery and paging.
    const listed = await rpc(adminToken, 'profile=full', 'events/list', {})
    assert.equal(listed.status, 200)
    assert.equal(listed.error, undefined, JSON.stringify(listed.error))
    assert.equal(listed.result.resultType, 'complete')
    const types = listed.result.events as Array<Record<string, any>>
    assert.deepEqual(types.map((type) => type.name).sort(), [
      'approval.decided', 'approval.expired', 'approval.requested', 'artifact.created', 'artifact.deleted',
      'budget.exceeded', 'budget.warning', 'feedback.created', 'file.changed', 'memory.changed', 'observability.effectiveness.decline', 'observability.osiris.task.stalled', 'observability.regression.opened', 'observability.sla.breached',
      'observability.sla.digest', 'observability.sla.escalated', 'skill.promoted', 'skills.sync.diff', 'slo.critical', 'slo.warning', 'task.finished',
      'tool.alert', 'tool.alert.resolved',
    ])
    for (const type of types) {
      assert.equal(typeof type.description, 'string')
      assert.deepEqual(type.delivery, ['poll', 'stream'])
      assert.equal(type.inputSchema.type, 'object')
      assert.equal(type.payloadSchema.type, 'object')
    }
    assert.equal(types.find((type) => type.name === 'file.changed')!.inputSchema.required.includes('path'), true)
    assert.ok((listed.result.bufferTtlMs as number) > 0)
    const page1 = await rpc(adminToken, 'profile=full', 'events/list', { limit: 2 })
    assert.equal((page1.result.events as unknown[]).length, 2)
    assert.equal(typeof page1.result.nextCursor, 'string')
    const allPaged: Array<Record<string, any>> = [...(page1.result.events as Array<Record<string, any>>)]
    let cursor = page1.result.nextCursor as string | undefined
    let lastPage = page1
    while (typeof cursor === 'string') {
      lastPage = await rpc(adminToken, 'profile=full', 'events/list', { limit: 2, cursor })
      allPaged.push(...(lastPage.result.events as Array<Record<string, any>>))
      cursor = lastPage.result.nextCursor as string | undefined
    }
    const pagedNames = allPaged.map((type) => type.name)
    assert.equal(new Set(pagedNames).size, 23, 'events/list pages cover every type once')
    assert.equal(lastPage.result.nextCursor, undefined)

    // 3. Feedback: real source, no message and no secret in the event.
    let cursorFeedbackA = await start(agentA, 'feedback.created')
    const cursorFeedbackB = await start(agentB, 'feedback.created')
    const feedbackReply = await callTool(agentA, 'profile=gateway', 'submit_feedback', {
      type: 'bug',
      message: `${PRIVATE_BODY} ${RAW_SECRET}`,
      tool: 'fs_read',
    })
    assert.notEqual(feedbackReply.isError, true, JSON.stringify(feedbackReply))
    const feedbackId = JSON.parse((feedbackReply.content?.[0]?.text ?? '{}') as string).id as string
    assert.ok(feedbackId)
    const feedbackPoll = await poll(agentA, 'feedback.created', { cursor: cursorFeedbackA })
    const feedbackEvent = (feedbackPoll.events as Array<Record<string, any>>).find((event) => event.data.feedbackId === feedbackId)
    assert.ok(feedbackEvent, 'the accepted feedback must create an event')
    assert.equal(feedbackEvent.name, 'feedback.created')
    assert.equal(feedbackEvent.data.feedbackType, 'bug')
    assert.equal(feedbackEvent.data.tool, 'fs_read')
    assert.equal(typeof feedbackEvent.eventId, 'string')
    assert.ok(Number.isFinite(Date.parse(feedbackEvent.timestamp)))
    assert.equal(typeof feedbackEvent.description, 'string')
    assert.equal(typeof feedbackEvent.cursor, 'string')
    const feedbackJson = JSON.stringify(feedbackPoll)
    assert.equal(feedbackJson.includes(PRIVATE_BODY), false, 'feedback message must never enter an event')
    assert.equal(feedbackJson.includes(RAW_SECRET), false, 'a secret must never enter an event')
    assert.equal(feedbackJson.includes('message'), false)
    cursorFeedbackA = feedbackPoll.cursor as string
    assert.deepEqual(feedbackPoll.events.filter((event: any) => event.eventId === feedbackEvent.eventId).length, 1)
    // Type filter: task.finished is empty, and a future `since` shows nothing.
    const otherType = await poll(agentA, 'task.finished', { cursor: cursorFeedbackA })
    assert.equal((otherType.events as unknown[]).length, 0, 'type filter must exclude other event types')
    const future = await poll(agentA, 'feedback.created', { since: new Date(Date.now() + 60_000).toISOString() })
    assert.equal((future.events as unknown[]).length, 0, 'since must exclude earlier events')
    const afterSince = await poll(agentA, 'feedback.created', { since: new Date(Date.now() - 60_000).toISOString() })
    assert.ok((afterSince.events as Array<any>).some((event) => event.eventId === feedbackEvent.eventId), 'since must include events after the time')
    // Pagination: maxEvents=1, hasMore, then the next cursor returns the next event.
    const paginated1 = await poll(adminToken, 'feedback.created', { maxEvents: 1, since: new Date(Date.now() - 60_000).toISOString() })
    if ((paginated1.events as unknown[]).length === 1 && paginated1.hasMore) {
      assert.equal(paginated1.nextPollMs, 0)
      const paginated2 = await poll(adminToken, 'feedback.created', { maxEvents: 1, cursor: paginated1.cursor })
      assert.ok((paginated2.events as any[]).every((event) => event.eventId !== (paginated1.events as any[])[0].eventId))
    }
    // Token isolation: token B does not see token A's feedback event.
    const feedbackB = await poll(agentB, 'feedback.created', { cursor: cursorFeedbackB })
    assert.equal(JSON.stringify(feedbackB).includes(feedbackId), false, 'another token must not see the feedback event')

    // 4. Artifact created and deleted (R86 source).
    const cursorArtifactA = await start(agentA, 'artifact.created')
    const cursorArtifactB = await start(agentB, 'artifact.created')
    const readBig = await callTool(agentA, 'profile=full&maxOutputChars=1000', 'fs_read', { path: 'big.txt' })
    assert.notEqual(readBig.isError, true)
    const envelope = JSON.parse((readBig.content?.[0]?.text ?? '{}') as string) as Record<string, any>
    assert.equal(envelope.spilledToArtifact, true)
    const artifactId = envelope.artifactId as string
    const createdPoll = await poll(agentA, 'artifact.created', { cursor: cursorArtifactA })
    const createdEvent = (createdPoll.events as Array<Record<string, any>>).find((event) => event.data.artifactId === artifactId)
    assert.ok(createdEvent, 'storing an artifact must create an event')
    assert.equal(createdEvent.data.tool, 'fs_read')
    assert.equal(JSON.stringify(createdPoll).includes('BIG_START'), false, 'artifact content must never enter an event')
    const artifactB = await poll(agentB, 'artifact.created', { cursor: cursorArtifactB })
    assert.equal(JSON.stringify(artifactB).includes(artifactId), false, 'another token must not see the artifact event')
    await start(agentA, 'artifact.deleted')
    const removed = await stores.artifacts.remove(artifactId, { operator: true })
    assert.equal(removed, true)
    const deletedSince = await poll(agentA, 'artifact.deleted', { since: new Date(Date.now() - 60_000).toISOString() })
    const deletedEvent = (deletedSince.events as Array<Record<string, any>>).find((event) => event.data.artifactId === artifactId)
    assert.ok(deletedEvent, 'deleting an artifact must create an event')

    // 5. Task finished: real TaskJobStore completion hook.
    const cursorTask = await start(adminToken, 'task.finished')
    const task = await stores.taskJobs.create({
      tool: 'sandbox_exec',
      args: { command: 'echo ok' },
      ttlMs: 60_000,
      pollIntervalMs: 50,
      profile: 'full',
      tokenId: null,
    })
    stores.taskJobs.run(task.taskId, async () => ({ content: [{ type: 'text', text: 'ok' }] }), 0)
    let finished = false
    for (let attempt = 0; attempt < 100; attempt += 1) {
      const view = await stores.taskJobs.get(task.taskId)
      if (view && (view.status === 'completed' || view.status === 'failed' || view.status === 'cancelled')) {
        finished = true
        break
      }
      await new Promise((done) => setTimeout(done, 20))
    }
    assert.equal(finished, true, 'the task must finish')
    const taskPoll = await poll(adminToken, 'task.finished', { cursor: cursorTask })
    const taskEvent = (taskPoll.events as Array<Record<string, any>>).find((event) => event.data.taskId === task.taskId)
    assert.ok(taskEvent, 'finishing a task must create an event')
    assert.equal(taskEvent.data.tool, 'sandbox_exec')
    assert.equal(taskEvent.data.status, 'completed')
    assert.equal(JSON.stringify(taskPoll).includes('"result"'), false, 'task result must not enter the event')

    // 6. Watched file: baseline on cursor null, change on the next poll, metadata only.
    const watchArgs = { path: 'watch.txt', scope: 'workspace' }
    const cursorWatchA = await start(agentA, 'file.changed', watchArgs)
    await writeFile(join(workspace, 'watch.txt'), `${PRIVATE_FILE}\n`, 'utf8')
    const filePoll = await poll(agentA, 'file.changed', { cursor: cursorWatchA, arguments: watchArgs })
    const fileEvent = (filePoll.events as Array<Record<string, any>>)[0]
    assert.ok(fileEvent, 'a changed watched file must create an event')
    assert.equal(fileEvent.name, 'file.changed')
    assert.equal(fileEvent.data.path, 'watch.txt')
    assert.equal(fileEvent.data.scope, 'workspace')
    assert.equal(fileEvent.data.change, 'modified')
    assert.equal(JSON.stringify(filePoll).includes(PRIVATE_FILE), false, 'file content must never enter an event')
    const fileB = await poll(agentB, 'file.changed', { cursor: null, arguments: watchArgs })
    assert.deepEqual(fileB.events, [], 'token B starts its own watch baseline and sees no A event')
    const fileA2 = await poll(agentA, 'file.changed', { cursor: filePoll.cursor, arguments: watchArgs })
    assert.deepEqual(fileA2.events, [], 'an unchanged file creates no duplicate event')
    const escape = await rpc(agentA, 'profile=full', 'events/poll', {
      name: 'file.changed', cursor: cursorWatchA, arguments: { path: '../outside.txt', scope: 'workspace' },
    })
    assert.ok(escape.error, 'a path outside the workspace must be refused')
    const outsideDir = join(home, 'outside-dir')
    await mkdir(outsideDir, { recursive: true })
    await writeFile(join(outsideDir, 'secret.txt'), 'OUTSIDE-SECRET-WATCHED', 'utf8')
    await symlink(outsideDir, join(workspace, 'linked'))
    const symlinkEscape = await rpc(agentA, 'profile=full', 'events/poll', {
      name: 'file.changed', cursor: cursorWatchA, arguments: { path: 'linked/secret.txt', scope: 'workspace' },
    })
    assert.ok(symlinkEscape.error, 'a workspace path through a directory symlink must be refused')

    // 7. Promoted skill: real SkillGateService transition hook.
    const cursorSkill = await start(adminToken, 'skill.promoted')
    await stores.skillGate.registerCandidate('Events skill', 'events-skill', { baselineAverageTokens: 100 })
    for (let index = 0; index < 5; index += 1) {
      const outcome = await stores.skillGate.observeTraceEvent({
        id: `evt-skill-run-${index}`,
        ts: new Date().toISOString(),
        status: 'ok',
        resultTokens: 50,
        durationMs: 100,
        meta: { skillSlug: 'events-skill', skillName: 'Events skill', skillRunId: `run-${index}`, calls: 1 },
      })
      assert.ok(outcome)
      if (index < 4) assert.equal(outcome!.transition, null)
      else assert.equal(outcome!.transition, 'promoted')
    }
    const skillPoll = await poll(adminToken, 'skill.promoted', { cursor: cursorSkill })
    const skillEvent = (skillPoll.events as Array<Record<string, any>>).find((event) => event.data.slug === 'events-skill')
    assert.ok(skillEvent, 'promoting a skill must create an event')
    assert.deepEqual(Object.keys(skillEvent.data), ['slug'])
    assert.match(skillEvent.description, /events-skill/)

    // 7b. Round 43: memory.changed carries only profile/key/action for ledger changes.
    const memoryProfile = 'profiles/gateway'
    const memoryKey = `${memoryProfile}/note`
    const memorySecretValue = 'PRIVATE_MEMORY_BODY_43_NEVER_IN_EVENT'
    let memoryCursor = await start(approvalAgent, 'memory.changed', { profile: memoryProfile })
    const otherProfileCursor = await start(approvalAgent, 'memory.changed', { profile: 'profiles/coding' })
    const createdMemory = JSON.parse(
      String((await callTool(approvalAgent, 'profile=full', 'memory_set', {
        key: memoryKey,
        value: memorySecretValue,
      })).content?.[0]?.text ?? '{}'),
    ) as Record<string, unknown>
    assert.equal(createdMemory.action, 'created', JSON.stringify(createdMemory))
    const memoryPoll = await poll(approvalAgent, 'memory.changed', {
      cursor: memoryCursor,
      arguments: { profile: memoryProfile },
    })
    const memoryEvent = (memoryPoll.events as Array<Record<string, any>>).find(
      (event) => event.data.key === memoryKey && event.data.action === 'created',
    )
    assert.ok(memoryEvent, 'memory_set must emit memory.changed')
    assert.equal(memoryEvent.name, 'memory.changed')
    assert.deepEqual(memoryEvent.data, { profile: memoryProfile, key: memoryKey, action: 'created' })
    assert.equal(JSON.stringify(memoryPoll).includes(memorySecretValue), false, 'memory note value must never enter an event')
    memoryCursor = memoryPoll.cursor as string
    const otherProfilePoll = await poll(approvalAgent, 'memory.changed', {
      cursor: otherProfileCursor,
      arguments: { profile: 'profiles/coding' },
    })
    assert.deepEqual(otherProfilePoll.events, [], 'a different profile must not receive this memory.changed event')
    await callTool(approvalAgent, 'profile=full', 'memory_set', { key: memoryKey, value: 'completely different release readiness fact for the gateway profile' })
    const updatedMemoryPoll = await poll(approvalAgent, 'memory.changed', {
      cursor: memoryCursor,
      arguments: { profile: memoryProfile, action: 'updated' },
    })
    assert.ok(
      (updatedMemoryPoll.events as Array<Record<string, any>>).some(
        (event) => event.data.key === memoryKey && event.data.action === 'updated',
      ),
      'updating a memory note must emit an updated memory.changed event',
    )
    memoryCursor = updatedMemoryPoll.cursor as string
    // 8. Push stream (R92): live event, filters, resume, heartbeat, TTL, limit, isolation.
    interface StreamHandle {
      response: Response
      messages: Array<Record<string, any>>
      waitFor: (predicate: (message: Record<string, any>) => boolean, timeoutMs?: number) => Promise<Record<string, any>>
      close: () => void
      isDone: () => boolean
    }
    const openStream = async (
      token: string,
      params: Record<string, unknown>,
      options: { headers?: Record<string, string>; name?: string } = {},
    ): Promise<StreamHandle> => {
      const controller = new AbortController()
      const headers: Record<string, string> = {
        'Content-Type': 'application/json',
        Accept: 'application/json, text/event-stream',
        Authorization: `Bearer ${token}`,
        'MCP-Protocol-Version': MODERN,
        'Mcp-Method': 'events/stream',
        'Mcp-Name': options.name ?? String(params.name ?? ''),
        ...(options.headers ?? {}),
      }
      const response = await fetch(`${base}/mcp?profile=full`, {
        method: 'POST',
        headers,
        signal: controller.signal,
        body: JSON.stringify({
          jsonrpc: '2.0',
          id: 1,
          method: 'events/stream',
          params: {
            ...params,
            _meta: {
              'io.modelcontextprotocol/protocolVersion': MODERN,
              'io.modelcontextprotocol/clientInfo': { name: 'events-extension-test', version: '1.0.0' },
              'io.modelcontextprotocol/clientCapabilities': {},
            },
          },
        }),
      })
      assert.equal(response.status, 200, `events/stream HTTP ${response.status}`)
      assert.match(response.headers.get('content-type') ?? '', /text\/event-stream/, 'events/stream must answer with SSE')
      const messages: Array<Record<string, any>> = []
      let buffer = ''
      let done = false
      const reader = response.body!.getReader()
      const decoder = new TextDecoder()
      void (async () => {
        try {
          for (;;) {
            const chunk = await reader.read()
            if (chunk.done) break
            buffer += decoder.decode(chunk.value, { stream: true })
            let boundary = buffer.indexOf('\n\n')
            while (boundary >= 0) {
              const frame = buffer.slice(0, boundary)
              buffer = buffer.slice(boundary + 2)
              const data = frame.split('\n').filter((line) => line.startsWith('data:')).map((line) => line.slice(5).trim()).join('\n')
              if (data) {
                try {
                  messages.push(JSON.parse(data) as Record<string, any>)
                } catch {
                  // Ignore non-JSON keepalive frames.
                }
              }
              boundary = buffer.indexOf('\n\n')
            }
          }
        } catch {
          // Aborted by the test.
        } finally {
          done = true
        }
      })()
      const waitFor = async (predicate: (message: Record<string, any>) => boolean, timeoutMs = 4_000): Promise<Record<string, any>> => {
        const started = Date.now()
        for (;;) {
          const found = messages.find(predicate)
          if (found) return found
          if (done) throw new Error(`stream ended before the expected frame: ${JSON.stringify(messages)}`)
          if (Date.now() - started > timeoutMs) throw new Error(`timed out waiting for a stream frame: ${JSON.stringify(messages)}`)
          await new Promise((resolveWait) => setTimeout(resolveWait, 20))
        }
      }
      return { response, messages, waitFor, close: () => controller.abort(), isDone: () => done }
    }
    const waitUntil = async (predicate: () => boolean | Promise<boolean>, timeoutMs = 3_000): Promise<void> => {
      const started = Date.now()
      while (!(await predicate())) {
        if (Date.now() - started > timeoutMs) throw new Error('condition was not met in time')
        await new Promise((resolveWait) => setTimeout(resolveWait, 20))
      }
    }
    const isNotification = (method: string) => (message: Record<string, any>): boolean => message.method === method

    // 8a. Live stream + type filter + no content/secrets + isolation.
    const liveA = await openStream(agentA, { name: 'feedback.created', cursor: null, arguments: { type: 'bug' } })
    const liveB = await openStream(agentB, { name: 'feedback.created', cursor: null })
    try {
      const activeA = await liveA.waitFor(isNotification('notifications/events/active'))
      assert.equal(typeof activeA.params.cursor, 'string')
      assert.equal(activeA.params.truncated, false)
      assert.equal(typeof activeA.params.heartbeatMs, 'number')
      const subscriptionId = activeA.params._meta?.['io.modelcontextprotocol/subscriptionId']
      assert.equal(typeof subscriptionId, 'string')
      await liveB.waitFor(isNotification('notifications/events/active'))
      const liveReply = await callTool(agentA, 'profile=gateway', 'submit_feedback', {
        type: 'bug',
        message: `${PRIVATE_BODY} ${RAW_SECRET}`,
        tool: 'fs_read',
      })
      const liveFeedbackId = JSON.parse((liveReply.content?.[0]?.text ?? '{}') as string).id as string
      const liveEvent = await liveA.waitFor((message) =>
        message.method === 'notifications/events/event' && message.params?.data?.feedbackId === liveFeedbackId,
      )
      assert.equal(liveEvent.params.name, 'feedback.created')
      assert.equal(liveEvent.params.data.feedbackType, 'bug')
      assert.equal(liveEvent.params.data.tool, 'fs_read')
      assert.equal(liveEvent.params._meta?.['io.modelcontextprotocol/subscriptionId'], subscriptionId)
      assert.equal(typeof liveEvent.params.cursor, 'string')
      const liveJson = JSON.stringify(liveA.messages)
      assert.equal(liveJson.includes(PRIVATE_BODY), false, 'stream must not carry feedback message')
      assert.equal(liveJson.includes(RAW_SECRET), false, 'stream must not carry secrets')
      assert.equal(liveJson.includes('message'), false)
      // A different type is filtered out by arguments.
      const otherReply = await callTool(agentA, 'profile=gateway', 'submit_feedback', {
        type: 'performance',
        message: 'slow stream filter check',
        tool: 'fs_read',
      })
      const otherFeedbackId = JSON.parse((otherReply.content?.[0]?.text ?? '{}') as string).id as string
      await new Promise((resolveWait) => setTimeout(resolveWait, 500))
      assert.equal(
        liveA.messages.some((message) => message.method === 'notifications/events/event' && message.params?.data?.feedbackId === otherFeedbackId),
        false,
        'arguments.type must filter stream events',
      )
      // Token B must not see token A's feedback event.
      assert.equal(
        liveB.messages.some((message) => message.method === 'notifications/events/event' && message.params?.data?.feedbackId === liveFeedbackId),
        false,
        'another token must not see the streamed event',
      )
    } finally {
      liveA.close()
      liveB.close()
    }

    // 8b. Resume from cursor and from Last-Event-ID: backlog first, then live.
    const resumeCursor = await start(agentA, 'feedback.created')
    const resumeReply = await callTool(agentA, 'profile=gateway', 'submit_feedback', {
      type: 'bug',
      message: 'resume backlog check',
      tool: 'fs_read',
    })
    const resumeFeedbackId = JSON.parse((resumeReply.content?.[0]?.text ?? '{}') as string).id as string
    const resumed = await openStream(agentA, { name: 'feedback.created', cursor: resumeCursor })
    try {
      const active = await resumed.waitFor(isNotification('notifications/events/active'))
      assert.equal(active.params.cursor, resumeCursor)
      const backlog = await resumed.waitFor((message) =>
        message.method === 'notifications/events/event' && message.params?.data?.feedbackId === resumeFeedbackId,
      )
      assert.equal(backlog.params.name, 'feedback.created')
      const liveAfterResume = await callTool(agentA, 'profile=gateway', 'submit_feedback', {
        type: 'bug',
        message: 'live after resume',
        tool: 'fs_read',
      })
      const liveAfterId = JSON.parse((liveAfterResume.content?.[0]?.text ?? '{}') as string).id as string
      const liveFrame = await resumed.waitFor((message) =>
        message.method === 'notifications/events/event' && message.params?.data?.feedbackId === liveAfterId,
      )
      assert.ok(liveFrame.params.cursor)
    } finally {
      resumed.close()
    }
    const headerResumeCursor = await start(agentA, 'feedback.created')
    const headerReply = await callTool(agentA, 'profile=gateway', 'submit_feedback', {
      type: 'bug',
      message: 'last-event-id resume check',
      tool: 'fs_read',
    })
    const headerFeedbackId = JSON.parse((headerReply.content?.[0]?.text ?? '{}') as string).id as string
    const headerResumed = await openStream(agentA, { name: 'feedback.created' }, { headers: { 'Last-Event-ID': headerResumeCursor } })
    try {
      const active = await headerResumed.waitFor(isNotification('notifications/events/active'))
      assert.equal(active.params.cursor, headerResumeCursor)
      await headerResumed.waitFor((message) =>
        message.method === 'notifications/events/event' && message.params?.data?.feedbackId === headerFeedbackId,
      )
    } finally {
      headerResumed.close()
    }

    // 8c. Heartbeat frames.
    const heartbeat = await openStream(adminToken, { name: 'feedback.created', cursor: null, heartbeatMs: 100, maxAgeMs: 5_000 })
    try {
      const active = await heartbeat.waitFor(isNotification('notifications/events/active'))
      assert.equal(active.params.heartbeatMs, 100)
      const beat = await heartbeat.waitFor(isNotification('notifications/events/heartbeat'), 2_000)
      assert.equal(typeof beat.params.cursor, 'string')
      assert.equal(beat.params._meta?.['io.modelcontextprotocol/subscriptionId'], active.params._meta?.['io.modelcontextprotocol/subscriptionId'])
    } finally {
      heartbeat.close()
    }

    // 8d. TTL ends the stream with notifications/events/end and closes it.
    const ttlStream = await openStream(adminToken, { name: 'feedback.created', cursor: null, maxAgeMs: 250, heartbeatMs: 1_000 })
    try {
      await ttlStream.waitFor(isNotification('notifications/events/active'))
      const end = await ttlStream.waitFor(isNotification('notifications/events/end'), 3_000)
      assert.equal(end.params.reason, 'ttl')
      assert.equal(typeof end.params.cursor, 'string')
      await waitUntil(() => ttlStream.isDone(), 2_000)
    } finally {
      ttlStream.close()
    }

    // 8e. Per-token stream limit and cleanup after disconnect.
    const limited: StreamHandle[] = []
    try {
      for (let index = 0; index < 3; index += 1) {
        const handle = await openStream(agentB, { name: 'feedback.created', cursor: null, maxAgeMs: 5_000 })
        await handle.waitFor(isNotification('notifications/events/active'))
        limited.push(handle)
      }
      const overLimit = await fetch(`${base}/mcp?profile=full`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json, text/event-stream',
          Authorization: `Bearer ${agentB}`,
          'MCP-Protocol-Version': MODERN,
          'Mcp-Method': 'events/stream',
          'Mcp-Name': 'feedback.created',
        },
        body: JSON.stringify({
          jsonrpc: '2.0',
          id: 1,
          method: 'events/stream',
          params: {
            name: 'feedback.created',
            cursor: null,
            _meta: {
              'io.modelcontextprotocol/protocolVersion': MODERN,
              'io.modelcontextprotocol/clientInfo': { name: 'events-extension-test', version: '1.0.0' },
              'io.modelcontextprotocol/clientCapabilities': {},
            },
          },
        }),
      })
      const overText = await overLimit.text()
      const overPayload = JSON.parse(overText) as Record<string, any>
      assert.ok(overPayload.error, `the fourth stream must be refused: ${overText}`)
      assert.equal(overPayload.error.code, -32000)
      assert.match(String(overPayload.error.message), /limit 3/i)
    } finally {
      for (const handle of limited) handle.close()
    }
    await waitUntil(() => stores.events.activeStreamCount() === 0, 3_000)
    const afterRelease = await openStream(agentB, { name: 'feedback.created', cursor: null, maxAgeMs: 5_000 })
    try {
      await afterRelease.waitFor(isNotification('notifications/events/active'))
    } finally {
      afterRelease.close()
    }
    await waitUntil(() => stores.events.activeStreamCount() === 0, 3_000)

    // 8f. file.changed stream: baseline, live change, metadata only.
    const fileStream = await openStream(agentA, { name: 'file.changed', cursor: null, arguments: watchArgs })
    try {
      await fileStream.waitFor(isNotification('notifications/events/active'))
      await writeFile(join(workspace, 'watch.txt'), `${PRIVATE_FILE}-stream\n`, 'utf8')
      const fileFrame = await fileStream.waitFor((message) =>
        message.method === 'notifications/events/event' && message.params?.name === 'file.changed',
      )
      assert.equal(fileFrame.params.data.path, 'watch.txt')
      assert.equal(fileFrame.params.data.scope, 'workspace')
      assert.equal(fileFrame.params.data.change, 'modified')
      assert.equal(JSON.stringify(fileStream.messages).includes(PRIVATE_FILE), false, 'stream must not carry file content')
    } finally {
      fileStream.close()
    }
    await waitUntil(() => stores.events.activeStreamCount() === 0, 3_000)

    // 8g. A client without streams keeps using events/poll.
    const pollStillWorks = await poll(agentA, 'feedback.created', { cursor: null })
    assert.equal(pollStillWorks.resultType, 'complete')
    assert.deepEqual(pollStillWorks.events, [])

    // 9. Webhook delivery (R94): disabled by default, then opt-in with signing, retry, SSRF and cleanup.
    const webhookEnvKeys = [
      'AGENT_ENV_EVENTS_WEBHOOK_ENABLED', 'AGENT_ENV_EVENTS_WEBHOOK_ALLOW_HTTP', 'AGENT_ENV_EVENTS_WEBHOOK_ALLOW_PRIVATE',
      'AGENT_ENV_EVENTS_WEBHOOK_POLL_MS', 'AGENT_ENV_EVENTS_WEBHOOK_BACKOFF_MS', 'AGENT_ENV_EVENTS_WEBHOOK_MAX_ATTEMPTS',
      'AGENT_ENV_EVENTS_WEBHOOK_TIMEOUT_MS', 'AGENT_ENV_EVENTS_WEBHOOK_MAX_PER_TOKEN', 'AGENT_ENV_EVENTS_WEBHOOK_TTL_MS',
      'AGENT_ENV_EVENTS_WEBHOOK_REPLAY_PER_MINUTE', 'AGENT_ENV_EVENTS_WEBHOOK_TRUSTED_ORIGINS', 'AGENT_ENV_EVENTS_WEBHOOK_RETRY_DELAYS_MS',
    ]
    for (const key of webhookEnvKeys) delete process.env[key]
    const disabledSubscribe = await rpc(agentA, 'profile=full', 'events/subscribe', {
      name: 'feedback.created', url: 'https://example.com/hook',
    }, { name: 'feedback.created' })
    assert.ok(disabledSubscribe.error, 'events/subscribe must be refused when disabled')
    assert.match(JSON.stringify(disabledSubscribe.error), /AGENT_ENV_EVENTS_WEBHOOK_ENABLED=1/)
    const disabledList = await rpc(adminToken, 'profile=full', 'events/subscriptions', {})
    assert.ok(disabledList.error, 'events/subscriptions must be refused when disabled')
    const disabledDeliveries = await rpc(adminToken, 'profile=full', 'events/deliveries', {})
    assert.ok(disabledDeliveries.error, 'events/deliveries must be refused when disabled')
    assert.match(JSON.stringify(disabledDeliveries.error), /AGENT_ENV_EVENTS_WEBHOOK_ENABLED=1/)
    const disabledReplay = await rpc(adminToken, 'profile=full', 'events/replay', { subscriptionId: 'wsub_x', cursor: 'x' })
    assert.ok(disabledReplay.error, 'events/replay must be refused when disabled')
    assert.match(JSON.stringify(disabledReplay.error), /AGENT_ENV_EVENTS_WEBHOOK_ENABLED=1/)
    const disabledTypes = await rpc(adminToken, 'profile=full', 'events/list', {})
    for (const type of disabledTypes.result.events as Array<Record<string, any>>) {
      assert.deepEqual(type.delivery, ['poll', 'stream'], 'webhook is not advertised while disabled')
    }
    assert.deepEqual((disabledTypes.result.deliveryModes as string[]), ['poll', 'stream'])

    // SSRF address checks and URL rules (unit-level, no network).
    for (const address of ['127.0.0.1', '10.1.2.3', '172.16.0.1', '192.168.1.1', '169.254.169.254', '100.64.0.1', '::1', 'fe80::1', 'fc00::1', 'fd00:ec2::254', '::ffff:127.0.0.1', '::ffff:7f00:1', '::127.0.0.1']) {
      assert.equal(isPrivateAddress(address), true, `${address} must be blocked`)
    }
    assert.equal(isPrivateAddress('8.8.8.8'), false)
    assert.equal(isPrivateAddress('1.1.1.1'), false)
    // R545: SEP-3415 retry queue is exactly 5 s, 30 s, 2 min, 5 min.
    assert.deepEqual([...WEBHOOK_RETRY_DELAYS_MS], [5_000, 30_000, 120_000, 300_000])
    // R545: trustedOrigins and local test switches are development-only.
    const previousNodeEnv = process.env.NODE_ENV
    const previousTrustedOrigins = process.env.AGENT_ENV_EVENTS_WEBHOOK_TRUSTED_ORIGINS
    try {
      process.env.NODE_ENV = 'development'
      process.env.AGENT_ENV_EVENTS_WEBHOOK_TRUSTED_ORIGINS = 'http://127.0.0.1:7777'
      assert.deepEqual(webhookTrustedOrigins(), ['http://127.0.0.1:7777'])
      assert.equal((await validateWebhookTarget('http://127.0.0.1:7777/hook')).url.origin, 'http://127.0.0.1:7777')
      process.env.NODE_ENV = 'production'
      assert.deepEqual(webhookTrustedOrigins(), [], 'trustedOrigins is ignored in production')
      await assert.rejects(validateWebhookTarget('http://127.0.0.1:7777/hook'), /https/i)
      // Even explicit test switches do not bypass production URL gates.
      process.env.AGENT_ENV_EVENTS_WEBHOOK_ALLOW_HTTP = '1'
      process.env.AGENT_ENV_EVENTS_WEBHOOK_ALLOW_PRIVATE = '1'
      await assert.rejects(validateWebhookTarget('http://127.0.0.1:7777/hook'), /https/i)
      await assert.rejects(validateWebhookTarget('https://127.0.0.1:7777/hook'), /private|loopback|refused/i)
    } finally {
      delete process.env.AGENT_ENV_EVENTS_WEBHOOK_ALLOW_HTTP
      delete process.env.AGENT_ENV_EVENTS_WEBHOOK_ALLOW_PRIVATE
      if (previousNodeEnv === undefined) delete process.env.NODE_ENV
      else process.env.NODE_ENV = previousNodeEnv
      if (previousTrustedOrigins === undefined) delete process.env.AGENT_ENV_EVENTS_WEBHOOK_TRUSTED_ORIGINS
      else process.env.AGENT_ENV_EVENTS_WEBHOOK_TRUSTED_ORIGINS = previousTrustedOrigins
    }

    // Local test receivers. Only the explicit test switches allow http and loopback.
    interface Received { path: string; headers: Record<string, string>; body: string }
    const received: Received[] = []
    const challenges: string[] = []
    let failOnceRemaining = 0
    const receiver = createServer((req, res) => {
      let body = ''
      req.on('data', (chunk) => { body += chunk })
      req.on('end', () => {
        const path = req.url ?? '/'
        const headers: Record<string, string> = {}
        for (const [key, value] of Object.entries(req.headers)) {
          headers[key.toLowerCase()] = Array.isArray(value) ? value.join(',') : String(value ?? '')
        }
        if (path === '/redirect') {
          res.writeHead(302, { Location: `http://127.0.0.1:${targetPort}/target` })
          res.end()
          return
        }
        received.push({ path, headers, body })
        if (path === '/verify') {
          const parsed = JSON.parse(body) as Record<string, unknown>
          if (parsed.type === 'webhook.verification' && typeof parsed.challenge === 'string') challenges.push(parsed.challenge)
        }
        if (path === '/draft-ok' || path === '/draft-bad-echo') {
          let parsed: Record<string, unknown> | null = null
          try { parsed = JSON.parse(body) as Record<string, unknown> } catch { parsed = null }
          if (parsed?.type === 'verification' && typeof parsed.challenge === 'string') {
            res.writeHead(200, { 'Content-Type': 'application/json' })
            res.end(JSON.stringify({ challenge: path === '/draft-ok' ? parsed.challenge : 'not-the-challenge' }))
            return
          }
        }
        if (path === '/draft-500') {
          let parsed: Record<string, unknown> | null = null
          try { parsed = JSON.parse(body) as Record<string, unknown> } catch { parsed = null }
          if (parsed?.type === 'verification') {
            res.writeHead(500)
            res.end('fail')
            return
          }
        }
        if (path === '/fail-once' && failOnceRemaining > 0) {
          failOnceRemaining -= 1
          res.writeHead(500)
          res.end('fail')
          return
        }
        if (path === '/r406-reject') {
          res.writeHead(410, { 'Content-Type': 'text/plain' })
          res.end('gone')
          return
        }
        res.writeHead(200, { 'Content-Type': 'application/json' })
        res.end('{"ok":true}')
      })
    })
    let targetHits = 0
    const redirectTarget = createServer((_req, res) => {
      targetHits += 1
      res.writeHead(200)
      res.end('target')
    })
    await new Promise<void>((done) => receiver.listen(0, '127.0.0.1', () => done()))
    await new Promise<void>((done) => redirectTarget.listen(0, '127.0.0.1', () => done()))
    const receiverAddress = receiver.address()
    const targetAddress = redirectTarget.address()
    if (!receiverAddress || typeof receiverAddress !== 'object' || !targetAddress || typeof targetAddress !== 'object') {
      throw new Error('webhook test receiver did not bind a port')
    }
    const receiverBase = `http://127.0.0.1:${receiverAddress.port}`
    const targetPort = targetAddress.port
    const verifySignature = (secret: string, headers: Record<string, string>, body: string): boolean => {
      const key = Buffer.from(secret.replace(/^whsec_/, ''), 'base64')
      const expected = `v1,${createHmac('sha256', key).update(`${headers['webhook-id']}.${headers['webhook-timestamp']}.${body}`).digest('base64')}`
      const actual = Buffer.from(headers['webhook-signature'] ?? '', 'utf8')
      const want = Buffer.from(expected, 'utf8')
      return actual.length === want.length && timingSafeEqual(actual, want)
    }
    const waitForReceived = async (predicate: (entry: Received) => boolean, timeoutMs = 4_000): Promise<Received> => {
      const started = Date.now()
      for (;;) {
        const found = received.find(predicate)
        if (found) return found
        if (Date.now() - started > timeoutMs) throw new Error(`timed out waiting for webhook: ${JSON.stringify(received.map((entry) => ({ path: entry.path, body: entry.body })))}`)
        await new Promise((resolveWait) => setTimeout(resolveWait, 20))
      }
    }
    const subscribeWebhook = async (token: string, params: Record<string, unknown>): Promise<Record<string, any>> => {
      return rpc(token, 'profile=full', 'events/subscribe', params, { name: String(params.name) })
    }
    try {
      // URL gates while only the enable switch is on: http and private targets must be refused.
      process.env.AGENT_ENV_EVENTS_WEBHOOK_ENABLED = '1'
      await checkWebhookShutdown([stores.events, stores.tokens])
      process.env.AGENT_ENV_EVENTS_WEBHOOK_POLL_MS = '30'
      process.env.AGENT_ENV_EVENTS_WEBHOOK_BACKOFF_MS = '30'
      process.env.AGENT_ENV_EVENTS_WEBHOOK_MAX_ATTEMPTS = '3'
      process.env.AGENT_ENV_EVENTS_WEBHOOK_TIMEOUT_MS = '500'
      process.env.AGENT_ENV_EVENTS_WEBHOOK_MAX_PER_TOKEN = '2'
      const httpRefused = await subscribeWebhook(agentA, { name: 'feedback.created', url: 'http://example.com/hook' })
      assert.ok(httpRefused.error, 'http must be refused without the test switch')
      assert.match(String(httpRefused.error.message), /https/i)
      process.env.AGENT_ENV_EVENTS_WEBHOOK_ALLOW_HTTP = '1'
      for (const blockedUrl of [
        `${receiverBase}/hook`,
        'http://localhost:65535/hook',
        'http://169.254.169.254/latest/meta-data',
        'http://10.0.0.1/hook',
        'http://192.168.1.1/hook',
        'http://[::1]:65535/hook',
        'http://metadata.google.internal/computeMetadata/v1/',
      ]) {
        const refused = await subscribeWebhook(agentA, { name: 'feedback.created', url: blockedUrl })
        assert.ok(refused.error, `${blockedUrl} must be refused`)
        assert.match(JSON.stringify(refused.error), /private|loopback|link-local|metadata|refused/i)
      }
      process.env.AGENT_ENV_EVENTS_WEBHOOK_ALLOW_PRIVATE = '1'

      // Capability and card advertise webhook only while enabled.
      const discoverEnabled = await rpc(adminToken, 'profile=full', 'server/discover', {})
      const capsEnabled = discoverEnabled.result.capabilities as Record<string, any>
      assert.deepEqual(capsEnabled.extensions['io.modelcontextprotocol/events'].delivery, ['poll', 'stream', 'webhook'])
      assert.ok(capsEnabled.extensions['io.modelcontextprotocol/events'].methods.includes('events/subscribe'))
      assert.ok(capsEnabled.extensions['io.modelcontextprotocol/events'].methods.includes('events/deliveries'))
      assert.ok(capsEnabled.extensions['io.modelcontextprotocol/events'].methods.includes('events/replay'))
      const cardEnabled = (await (await fetch(`${base}/server-card`)).json()) as Record<string, any>
      assert.deepEqual(cardEnabled.remotes[0].extensionsInfo, capsEnabled.extensions)
      const listEnabled = await rpc(adminToken, 'profile=full', 'events/list', {})
      assert.deepEqual(listEnabled.result.deliveryModes, ['poll', 'stream', 'webhook'])
      for (const type of listEnabled.result.events as Array<Record<string, any>>) {
        assert.deepEqual(type.delivery, ['poll', 'stream', 'webhook'])
      }
      assert.equal((await toolsOf('full')).length, 400, 'webhook methods add no tools')

      // Subscribe: secret shown once, stored only as a digest, URL and TTL set.
      const mainSub = await subscribeWebhook(agentA, {
        name: 'feedback.created',
        url: `${receiverBase}/main`,
        arguments: { type: 'bug' },
        ttlMs: 300_000,
      })
      assert.equal(mainSub.result.resultType, 'complete')
      assert.equal(mainSub.result.subscription.protocol, 'legacy')
      assert.equal(mainSub.result.subscription.truncated, false)
      assert.equal(typeof mainSub.result.subscription.refreshBefore, 'string')
      const mainSecret = mainSub.result.secret as string
      assert.match(mainSecret, /^whsec_/)
      const mainId = mainSub.result.subscription.id as string
      assert.equal(mainSub.result.subscription.secret, undefined)
      assert.equal(mainSub.result.subscription.secretDigest, undefined)
      const webhooksFile = await readFile(stores.webhooks.filePath, 'utf8')
      assert.equal(webhooksFile.includes(mainSecret), false, 'the full secret must not be stored')
      assert.equal(webhooksFile.includes(mainSecret.replace(/^whsec_/, '')), false)
      const listedSubs = await rpc(agentA, 'profile=full', 'events/subscriptions', {})
      assert.equal(listedSubs.result.subscriptions.length, 1)
      assert.equal(JSON.stringify(listedSubs.result).includes(mainSecret), false)
      assert.equal(listedSubs.result.subscriptions[0].id, mainId)
      const operatorSubs = await rpc(adminToken, 'profile=full', 'events/subscriptions', {})
      assert.ok((operatorSubs.result.subscriptions as Array<Record<string, any>>).some((sub) => sub.id === mainId), 'operator sees every subscription')
      const otherTokenSubs = await rpc(agentB, 'profile=full', 'events/subscriptions', {})
      assert.deepEqual(otherTokenSubs.result.subscriptions, [], 'another token cannot see the subscription')

      // Delivery: signed Standard Webhooks POST, type filter, no message/secret.
      const webhookFeedback = await callTool(agentA, 'profile=gateway', 'submit_feedback', {
        type: 'bug',
        message: `${PRIVATE_BODY} ${RAW_SECRET}`,
        tool: 'fs_read',
      })
      const webhookFeedbackId = JSON.parse((webhookFeedback.content?.[0]?.text ?? '{}') as string).id as string
      const firstDelivery = await waitForReceived((entry) => entry.path === '/main' && entry.body.includes(webhookFeedbackId))
      assert.equal(verifySignature(mainSecret, firstDelivery.headers, firstDelivery.body), true, 'receiver must verify the Standard Webhooks signature')
      assert.ok(firstDelivery.headers['webhook-id'].startsWith(`msg_${mainId}_`))
      assert.ok(Number.isFinite(Number(firstDelivery.headers['webhook-timestamp'])))
      const delivered = JSON.parse(firstDelivery.body) as Record<string, any>
      assert.equal(delivered.type, 'feedback.created')
      assert.equal(delivered.data.feedbackId, webhookFeedbackId)
      assert.equal(delivered.data.feedbackType, 'bug')
      assert.equal(delivered.subscriptionId, mainId)
      assert.equal(firstDelivery.body.includes(PRIVATE_BODY), false, 'webhook must not carry the feedback message')
      assert.equal(firstDelivery.body.includes(RAW_SECRET), false, 'webhook must not carry secrets')
      const filteredOut = await callTool(agentA, 'profile=gateway', 'submit_feedback', {
        type: 'performance',
        message: 'webhook filter check',
        tool: 'fs_read',
      })
      const filteredId = JSON.parse((filteredOut.content?.[0]?.text ?? '{}') as string).id as string
      await new Promise((resolveWait) => setTimeout(resolveWait, 500))
      assert.equal(received.some((entry) => entry.path === '/main' && entry.body.includes(filteredId)), false, 'arguments.type must filter webhook events')

      // Retry: first attempt gets 500, the next attempt succeeds and is signed too.
      const retrySub = await subscribeWebhook(adminToken, {
        name: 'feedback.created',
        url: `${receiverBase}/fail-once`,
        ttlMs: 30_000,
      })
      assert.ok(retrySub.result.subscription.id)
      failOnceRemaining = 1
      const retryFeedback = await callTool(agentA, 'profile=gateway', 'submit_feedback', {
        type: 'bug',
        message: 'webhook retry check',
        tool: 'fs_read',
      })
      const retryId = JSON.parse((retryFeedback.content?.[0]?.text ?? '{}') as string).id as string
      const retryDelivery = await waitForReceived((entry) => entry.path === '/fail-once' && entry.body.includes(retryId) && entry.headers['webhook-attempt'] === '2')
      assert.equal(received.filter((entry) => entry.path === '/fail-once' && entry.body.includes(retryId)).length, 2, 'the failed attempt and the retry both arrive')
      assert.equal(retryDelivery.headers['webhook-attempt'], '2', 'the second attempt succeeds after one 500')
      assert.equal(verifySignature(retrySub.result.secret as string, retryDelivery.headers, retryDelivery.body), true)
      await waitUntil(async () => {
        const reply = await rpc(adminToken, 'profile=full', 'events/subscriptions', {})
        const sub = (reply.result.subscriptions as Array<Record<string, any>>).find((item) => item.id === retrySub.result.subscription.id)
        return sub?.lastStatus === 'delivered'
      }, 3_000)
      await rpc(adminToken, 'profile=full', 'events/unsubscribe', { id: retrySub.result.subscription.id })

      // Endpoint verification challenge.
      const verifySub = await subscribeWebhook(adminToken, {
        name: 'feedback.created',
        url: `${receiverBase}/verify`,
        ttlMs: 30_000,
        verify: true,
      })
      assert.ok(verifySub.result.subscription.id)
      assert.ok(challenges.length > 0, 'verify: true must send a Standard Webhooks verification challenge')
      assert.equal(received.filter((entry) => entry.path === '/verify').every((entry) => verifySignature(verifySub.result.secret as string, entry.headers, entry.body)), true)
      await rpc(adminToken, 'profile=full', 'events/unsubscribe', { id: verifySub.result.subscription.id })

      // Redirect is refused; the target host is never called.
      const redirectSub = await subscribeWebhook(adminToken, {
        name: 'feedback.created',
        url: `${receiverBase}/redirect`,
        ttlMs: 30_000,
      })
      const redirectFeedback = await callTool(agentA, 'profile=gateway', 'submit_feedback', {
        type: 'bug',
        message: 'webhook redirect check',
        tool: 'fs_read',
      })
      await waitUntil(async () => {
        const reply = await rpc(adminToken, 'profile=full', 'events/subscriptions', {})
        const sub = (reply.result.subscriptions as Array<Record<string, any>>).find((item) => item.id === redirectSub.result.subscription.id)
        return sub?.lastStatus === 'failed' && /redirect/i.test(String(sub?.lastError ?? ''))
      }, 4_000)
      assert.equal(targetHits, 0, 'a redirect must never be followed')
      assert.equal(received.some((entry) => entry.path === '/redirect'), false, 'a 3xx answer is not a delivery')
      await rpc(adminToken, 'profile=full', 'events/unsubscribe', { id: redirectSub.result.subscription.id })

      // 9a. Delivery log (R97): light entries, cursor, limit, result filter, isolation, TTL/cap.
      process.env.AGENT_ENV_EVENTS_WEBHOOK_REPLAY_PER_MINUTE = '2'
      const mainDeliveries = await rpc(agentA, 'profile=full', 'events/deliveries', { subscriptionId: mainId })
      assert.equal(mainDeliveries.error, undefined, JSON.stringify(mainDeliveries.error))
      const deliveryEntries = mainDeliveries.result.deliveries as Array<Record<string, any>>
      assert.ok(deliveryEntries.length >= 1, 'delivery attempts must be logged')
      // Summary from the same filtered set: attempts, delivered, failed and byResult.
      const mainSummary = mainDeliveries.result.summary as Record<string, any>
      assert.equal(mainSummary.attempts, deliveryEntries.length)
      assert.equal(mainSummary.delivered + mainSummary.failed, mainSummary.attempts)
      assert.equal(Object.values(mainSummary.byResult as Record<string, number>).reduce((sum, count) => sum + count, 0), mainSummary.attempts)
      const emptyFilter = await rpc(agentA, 'profile=full', 'events/deliveries', { subscriptionId: mainId, outcome: 'timeout' })
      assert.deepEqual(emptyFilter.result.deliveries, [])
      assert.deepEqual(emptyFilter.result.summary, { attempts: 0, delivered: 0, failed: 0, byResult: {} }, 'empty filters give empty counters')
      const deliveredSummaryBefore = (await rpc(agentA, 'profile=full', 'events/deliveries', { subscriptionId: mainId, outcome: 'delivered', limit: 100 })).result.summary as Record<string, any>
      const pagedDelivered = await rpc(agentA, 'profile=full', 'events/deliveries', { subscriptionId: mainId, outcome: 'delivered', limit: 1 })
      assert.equal((pagedDelivered.result.deliveries as unknown[]).length, 1)
      assert.deepEqual(pagedDelivered.result.summary, deliveredSummaryBefore, 'summary counts the whole filtered set, not just the page')
      const logEntry = deliveryEntries.find((entry) => entry.webhookId === firstDelivery.headers['webhook-id'])
      assert.ok(logEntry, 'the first delivery must be in the log')
      assert.equal(logEntry.attempt, 1)
      assert.equal(logEntry.outcome, 'delivered')
      assert.equal(logEntry.httpStatus, 200)
      assert.equal(typeof logEntry.durationMs, 'number')
      assert.equal(typeof logEntry.timestamp, 'string')
      assert.equal(logEntry.replay, false)
      assert.equal(logEntry.ownerId, undefined, 'the log response must not expose token ids')
      assert.equal(JSON.stringify(mainDeliveries.result).includes(PRIVATE_BODY), false)
      assert.equal(JSON.stringify(mainDeliveries.result).includes(RAW_SECRET), false)
      assert.equal(JSON.stringify(mainDeliveries.result).includes(mainSecret), false)
      assert.equal(JSON.stringify(mainDeliveries.result).includes(receiverBase), false, 'log must not contain the URL')
      const rawDeliveries = await readFile(stores.webhooks.deliveriesPath, 'utf8')
      assert.equal(rawDeliveries.includes(PRIVATE_BODY), false)
      assert.equal(rawDeliveries.includes(RAW_SECRET), false)
      assert.equal(rawDeliveries.includes(mainSecret), false)
      assert.equal(rawDeliveries.includes(receiverBase), false)
      assert.equal(rawDeliveries.includes('"headers"'), false)
      assert.equal(rawDeliveries.includes('"body"'), false)
      assert.equal(rawDeliveries.includes('"data"'), false)
      // Cursor and limit.
      const pageOne = await rpc(agentA, 'profile=full', 'events/deliveries', { subscriptionId: mainId, limit: 1 })
      assert.equal((pageOne.result.deliveries as unknown[]).length, 1)
      assert.equal(pageOne.result.hasMore, true)
      const pageTwo = await rpc(agentA, 'profile=full', 'events/deliveries', { subscriptionId: mainId, limit: 1, cursor: pageOne.result.cursor })
      assert.equal((pageTwo.result.deliveries as unknown[]).length, 1)
      assert.notEqual((pageTwo.result.deliveries as Array<Record<string, any>>)[0]!.seq, (pageOne.result.deliveries as Array<Record<string, any>>)[0]!.seq)
      // Result filter: the refused redirect is logged as failed.
      const failedLog = await rpc(adminToken, 'profile=full', 'events/deliveries', { subscriptionId: redirectSub.result.subscription.id, outcome: 'failed' })
      const failedEntries = failedLog.result.deliveries as Array<Record<string, any>>
      assert.ok(failedEntries.length >= 1)
      assert.ok(failedEntries.every((entry) => entry.outcome !== 'delivered'))
      assert.ok(failedEntries.some((entry) => entry.outcome === 'redirect_refused' && entry.httpStatus === 302))
      assert.equal(failedLog.result.summary.attempts, failedEntries.length)
      assert.equal(failedLog.result.summary.failed, failedLog.result.summary.attempts)
      assert.equal(failedLog.result.summary.delivered, 0)
      assert.equal(failedLog.result.summary.byResult.redirect_refused, failedEntries.filter((entry) => entry.outcome === 'redirect_refused').length)
      const failedAlias = await rpc(adminToken, 'profile=full', 'events/deliveries', { subscriptionId: redirectSub.result.subscription.id, result: 'failed' })
      assert.deepEqual(failedAlias.result.summary, failedLog.result.summary, 'result is an alias of outcome')
      const deliveredLog = await rpc(agentA, 'profile=full', 'events/deliveries', { subscriptionId: mainId, outcome: 'delivered' })
      assert.ok((deliveredLog.result.deliveries as Array<Record<string, any>>).every((entry) => entry.outcome === 'delivered'))
      assert.equal(deliveredLog.result.summary.failed, 0)
      // Isolation: another token cannot read a foreign subscription's log.
      const foreignLog = await rpc(agentA, 'profile=full', 'events/deliveries', { subscriptionId: redirectSub.result.subscription.id })
      assert.ok(foreignLog.error, 'another token must not read a foreign subscription log')
      const bExternalLog = await rpc(agentB, 'profile=full', 'events/deliveries', { subscriptionId: mainId })
      assert.ok(bExternalLog.error)
      const bAllLog = await rpc(agentB, 'profile=full', 'events/deliveries', {})
      assert.deepEqual(bAllLog.result.deliveries, [], 'another token sees no foreign deliveries')
      assert.deepEqual(bAllLog.result.summary, { attempts: 0, delivered: 0, failed: 0, byResult: {} }, 'another token sees no foreign summary')
      const operatorAll = await rpc(adminToken, 'profile=full', 'events/deliveries', { limit: 100 })
      assert.ok(operatorAll.result.summary.attempts >= failedLog.result.summary.attempts + mainSummary.attempts, 'operator summary covers all tokens')
      const badCursor = await rpc(agentA, 'profile=full', 'events/deliveries', { subscriptionId: mainId, cursor: 'not-a-cursor' })
      assert.ok(badCursor.error)
      // TTL and entry cap: an old injected attempt disappears; the prune keeps at most the event cap.
      const adminTokenId = (await stores.tokens.list()).find((token) => token.label === 'r94-admin')?.id
        ?? (await stores.tokens.list()).find((token) => token.role === 'admin')!.id
      await (stores.webhooks as unknown as { recordDelivery: (input: Record<string, unknown>) => Promise<unknown> }).recordDelivery({
        subscriptionId: mainId,
        ownerId: adminTokenId,
        eventId: 'evt_old',
        eventSeq: 1,
        webhookId: 'msg_old_expired',
        attempt: 1,
        replay: false,
        timestamp: new Date(Date.now() - 25 * 3600_000).toISOString(),
        durationMs: 1,
        outcome: 'delivered',
        httpStatus: 200,
        error: null,
      })
      const beforeOld = await rpc(adminToken, 'profile=full', 'events/deliveries', { limit: 100 })
      const afterOld = await rpc(adminToken, 'profile=full', 'events/deliveries', { limit: 100 })
      assert.equal((afterOld.result.deliveries as Array<Record<string, any>>).some((entry) => entry.webhookId === 'msg_old_expired'), false, 'old delivery attempts expire like events')
      assert.deepEqual(afterOld.result.summary, beforeOld.result.summary, 'expired attempts do not count in the summary')
      const pruneHelper = stores.webhooks as unknown as {
        pruneDeliveries: (file: { version: 1; nextSeq: number; entries: Array<Record<string, unknown>> }, now: number) => { entries: unknown[] }
      }
      const many = Array.from({ length: 600 }, (_, index) => ({
        id: `wdel_${index}`, seq: index + 1, subscriptionId: mainId, ownerId: adminTokenId,
        eventId: `evt_${index}`, eventSeq: index + 1, webhookId: `msg_${index}`, attempt: 1, replay: false,
        timestamp: new Date().toISOString(), durationMs: 1, outcome: 'delivered', httpStatus: 200, error: null,
      }))
      assert.equal(pruneHelper.pruneDeliveries({ version: 1, nextSeq: 601, entries: many }, Date.now()).entries.length, stores.events.maxEntries, 'delivery log keeps the event entry cap')

      // 9b. Replay by webhook-id and by cursor: new webhook-id, valid signature, replay log entries, rate limit.
      const replayByWebhookId = await rpc(agentA, 'profile=full', 'events/replay', {
        subscriptionId: mainId, webhookId: firstDelivery.headers['webhook-id'],
      })
      assert.equal(replayByWebhookId.error, undefined, JSON.stringify(replayByWebhookId.error))
      assert.equal(replayByWebhookId.result.replayed, 1)
      assert.equal(replayByWebhookId.result.delivered, 1)
      const replayRecord = (replayByWebhookId.result.deliveries as Array<Record<string, any>>)[0]!
      assert.equal(replayRecord.replay, true)
      assert.ok(String(replayRecord.webhookId).startsWith('msg_replay_'))
      assert.notEqual(replayRecord.webhookId, firstDelivery.headers['webhook-id'])
      const replayDelivery = await waitForReceived((entry) => entry.path === '/main' && entry.headers['webhook-id'] === replayRecord.webhookId)
      assert.equal(verifySignature(mainSecret, replayDelivery.headers, replayDelivery.body), true, 'replayed delivery must carry a valid signature with the new webhook-id')
      assert.equal((JSON.parse(replayDelivery.body) as Record<string, any>).data.feedbackId, webhookFeedbackId, 'replay sends the same light event body')
      assert.equal(replayDelivery.body.includes(PRIVATE_BODY), false)
      // Replay by cursor range.
      const replayCursorBase = await start(agentA, 'feedback.created')
      const replaySource = await callTool(agentA, 'profile=gateway', 'submit_feedback', {
        type: 'bug', message: 'replay range source', tool: 'fs_read',
      })
      const replaySourceId = JSON.parse((replaySource.content?.[0]?.text ?? '{}') as string).id as string
      const replayByCursor = await rpc(agentA, 'profile=full', 'events/replay', {
        subscriptionId: mainId, cursor: replayCursorBase, limit: 1,
      })
      assert.equal(replayByCursor.error, undefined, JSON.stringify(replayByCursor.error))
      assert.equal(replayByCursor.result.replayed, 1)
      assert.equal(replayByCursor.result.delivered, 1)
      const cursorReplayRecord = (replayByCursor.result.deliveries as Array<Record<string, any>>)[0]!
      const cursorReplayDelivery = await waitForReceived((entry) => entry.path === '/main' && entry.headers['webhook-id'] === cursorReplayRecord.webhookId)
      assert.equal((JSON.parse(cursorReplayDelivery.body) as Record<string, any>).data.feedbackId, replaySourceId)
      assert.equal(verifySignature(mainSecret, cursorReplayDelivery.headers, cursorReplayDelivery.body), true)
      // Rate limit: third replay in the same window is refused.
      const replayLimited = await rpc(agentA, 'profile=full', 'events/replay', {
        subscriptionId: mainId, webhookId: firstDelivery.headers['webhook-id'],
      })
      assert.ok(replayLimited.error, 'replay rate limit must refuse the extra replay')
      assert.match(JSON.stringify(replayLimited.error), /rate limit/i)
      assert.equal(replayLimited.error.code, -32000)
      // Isolation: another token cannot replay a foreign subscription.
      const foreignReplay = await rpc(agentB, 'profile=full', 'events/replay', { subscriptionId: mainId, cursor: replayCursorBase })
      assert.ok(foreignReplay.error)
      assert.match(JSON.stringify(foreignReplay.error), /Unknown webhook subscription/)

      // Summary after replay includes replay attempts (byResult.delivered).
      const afterReplayLog = await rpc(agentA, 'profile=full', 'events/deliveries', { subscriptionId: mainId, outcome: 'delivered', limit: 100 })
      assert.ok((afterReplayLog.result.summary as Record<string, any>).delivered >= deliveredSummaryBefore.delivered + 2, 'replay attempts are counted in the summary')
      assert.ok((afterReplayLog.result.deliveries as Array<Record<string, any>>).some((entry) => entry.replay === true))
      // CLI: events deliveries uses the same outcome/subscriptionId filters and summary as MCP.
      const runEventsCli = (cliArgs: string[]): Promise<{ status: number | null; stdout: string; stderr: string }> => {
        return new Promise((resolveCli, rejectCli) => {
          const child = spawn(join(consoleRoot, 'node_modules', '.bin', 'tsx'), [join(consoleRoot, 'agent-env-mcp-server', 'src', 'index.ts'), ...cliArgs], {
            cwd: consoleRoot,
            env: { ...process.env, AGENT_ENV_HOME: home, AGENT_ENV_EVENTS_WEBHOOK_ENABLED: '1' },
            stdio: ['ignore', 'pipe', 'pipe'],
          })
          let stdout = ''
          let stderr = ''
          child.stdout.on('data', (chunk) => { stdout += String(chunk) })
          child.stderr.on('data', (chunk) => { stderr += String(chunk) })
          child.on('error', rejectCli)
          child.on('close', (status) => resolveCli({ status, stdout, stderr }))
        })
      }
      const cliDelivered = await runEventsCli(['events', 'deliveries', '--subscriptionId', mainId, '--outcome', 'delivered', '--limit', '1'])
      assert.equal(cliDelivered.status, 0, cliDelivered.stderr)
      const cliDeliveredPayload = JSON.parse(cliDelivered.stdout) as Record<string, any>
      const mcpDeliveredFiltered = await rpc(agentA, 'profile=full', 'events/deliveries', { subscriptionId: mainId, outcome: 'delivered', limit: 1 })
      assert.deepEqual(cliDeliveredPayload.summary, mcpDeliveredFiltered.result.summary, 'CLI summary matches MCP for the same outcome/subscriptionId filter')
      assert.equal(cliDeliveredPayload.deliveries.length, 1)
      assert.equal(cliDeliveredPayload.deliveries[0].webhookId, (mcpDeliveredFiltered.result.deliveries as Array<Record<string, any>>)[0]!.webhookId)
      assert.equal(JSON.stringify(cliDeliveredPayload).includes(RAW_SECRET), false)
      const cliFailed = await runEventsCli(['events', 'deliveries', '--subscriptionId', redirectSub.result.subscription.id, '--outcome', 'failed'])
      assert.equal(cliFailed.status, 0, cliFailed.stderr)
      const cliFailedPayload = JSON.parse(cliFailed.stdout) as Record<string, any>
      assert.deepEqual(cliFailedPayload.summary, failedLog.result.summary, 'CLI failed summary matches MCP')
      assert.ok(cliFailedPayload.deliveries.every((entry: Record<string, any>) => entry.outcome !== 'delivered'))
      const cliAll = await runEventsCli(['events', 'deliveries', '--outcome', 'delivered', '--limit', '1'])
      assert.equal(cliAll.status, 0, cliAll.stderr)
      const cliAllPayload = JSON.parse(cliAll.stdout) as Record<string, any>
      const mcpAllDelivered = await rpc(adminToken, 'profile=full', 'events/deliveries', { outcome: 'delivered', limit: 1 })
      assert.deepEqual(cliAllPayload.summary, mcpAllDelivered.result.summary, 'CLI without subscriptionId matches operator MCP summary')

      // 9c. notifications/events/list_changed: only the owning token's open stream sees it.
      const adminStream = await openStream(adminToken, { name: 'feedback.created', cursor: null })
      const bStream = await openStream(agentB, { name: 'feedback.created', cursor: null })
      try {
        await adminStream.waitFor(isNotification('notifications/events/active'))
        await bStream.waitFor(isNotification('notifications/events/active'))
        const listChangedSub = await subscribeWebhook(adminToken, {
          name: 'feedback.created', url: `${receiverBase}/list-changed`, ttlMs: 450,
        })
        const listChangedId = listChangedSub.result.subscription.id as string
        const createdNotice = await adminStream.waitFor((message) =>
          message.method === 'notifications/events/list_changed' && message.params?.subscriptionId === listChangedId && message.params?.reason === 'created',
        )
        assert.equal(createdNotice.params.name, 'feedback.created')
        assert.equal(typeof createdNotice.params.cursor, 'string')
        assert.equal(typeof createdNotice.params._meta?.['io.modelcontextprotocol/subscriptionId'], 'string')
        const noticesJson = JSON.stringify(adminStream.messages.filter((message) => message.method === 'notifications/events/list_changed'))
        assert.equal(noticesJson.includes(receiverBase), false, 'list_changed must not carry the URL')
        assert.equal(noticesJson.includes(listChangedSub.result.secret), false, 'list_changed must not carry the secret')
        await new Promise((resolveWait) => setTimeout(resolveWait, 200))
        assert.equal(
          bStream.messages.some((message) => message.method === 'notifications/events/list_changed' && message.params?.subscriptionId === listChangedId),
          false,
          'another token must not receive list_changed',
        )
        // TTL expiry sends list_changed with reason expired.
        const expiredNotice = await adminStream.waitFor((message) =>
          message.method === 'notifications/events/list_changed' && message.params?.subscriptionId === listChangedId && message.params?.reason === 'expired',
          3_000,
        )
        assert.equal(expiredNotice.params.name, 'feedback.created')
        // Unsubscribe sends list_changed with reason deleted.
        const deletedSub = await subscribeWebhook(adminToken, {
          name: 'feedback.created', url: `${receiverBase}/list-changed-delete`, ttlMs: 30_000,
        })
        const deletedId = deletedSub.result.subscription.id as string
        await adminStream.waitFor((message) =>
          message.method === 'notifications/events/list_changed' && message.params?.subscriptionId === deletedId && message.params?.reason === 'created',
        )
        await rpc(adminToken, 'profile=full', 'events/unsubscribe', { id: deletedId })
        await adminStream.waitFor((message) =>
          message.method === 'notifications/events/list_changed' && message.params?.subscriptionId === deletedId && message.params?.reason === 'deleted',
        )
        assert.equal(
          bStream.messages.some((message) => message.method === 'notifications/events/list_changed' && message.params?.subscriptionId === deletedId),
          false,
          'another token must not receive delete notices',
        )
      } finally {
        adminStream.close()
        bStream.close()
      }

      // Limit per token, TTL expiry, token isolation and token revocation cleanup.
      // Keep both slots occupied during the limit assertion, even if a
      // request takes longer than the short TTL used for the expiry test.
      const second = await subscribeWebhook(agentA, {
        name: 'feedback.created',
        url: `${receiverBase}/second`,
        ttlMs: 30_000,
      })
      const secondId = second.result.subscription.id as string
      const overLimit = await subscribeWebhook(agentA, {
        name: 'feedback.created',
        url: `${receiverBase}/over-limit`,
        ttlMs: 30_000,
      })
      assert.ok(overLimit.error, 'a third subscription for the same token must be refused')
      assert.match(String(overLimit.error.message), /limit 2/i)
      const released = await rpc(agentA, 'profile=full', 'events/unsubscribe', { id: secondId })
      assert.ok(!released.error)
      const expirySub = await subscribeWebhook(agentA, {
        name: 'feedback.created',
        url: `${receiverBase}/expiry`,
        ttlMs: 250,
      })
      const expiryId = expirySub.result.subscription.id as string
      const bSub = await subscribeWebhook(agentB, {
        name: 'feedback.created',
        url: `${receiverBase}/b-iso`,
        ttlMs: 30_000,
      })
      const bFeedback = await callTool(agentA, 'profile=gateway', 'submit_feedback', {
        type: 'bug',
        message: 'webhook isolation check',
        tool: 'fs_read',
      })
      const bFeedbackId = JSON.parse((bFeedback.content?.[0]?.text ?? '{}') as string).id as string
      await waitForReceived((entry) => entry.path === '/main' && entry.body.includes(bFeedbackId))
      await new Promise((resolveWait) => setTimeout(resolveWait, 300))
      assert.equal(received.some((entry) => entry.path === '/b-iso' && entry.body.includes(bFeedbackId)), false, 'token B must not receive token A events')
      await new Promise((resolveWait) => setTimeout(resolveWait, 350))
      const afterExpiry = await rpc(agentA, 'profile=full', 'events/subscriptions', {})
      assert.equal((afterExpiry.result.subscriptions as Array<Record<string, any>>).some((sub) => sub.id === expiryId), false, 'an expired subscription is removed')
      const fileAfterExpiry = await readFile(stores.webhooks.filePath, 'utf8')
      assert.equal(fileAfterExpiry.includes(expiryId), false)
      const bTokenRecord = (await stores.tokens.list()).find((token) => token.label === 'r89-agent-b')
      assert.ok(bTokenRecord)
      // Check ownership while B is authenticated. Revocation would also reject the request.
      const otherUnsubscribe = await rpc(agentB, 'profile=full', 'events/unsubscribe', { id: mainId })
      assert.ok(otherUnsubscribe.error, 'another token cannot remove a foreign subscription')
      assert.equal(otherUnsubscribe.error.code, -32602, 'foreign subscriptions must be indistinguishable from missing ones')
      await stores.tokens.revoke(bTokenRecord!.id)
      await waitUntil(async () => {
        const file = await readFile(stores.webhooks.filePath, 'utf8').catch(() => '')
        return !file.includes(bSub.result.subscription.id as string)
      }, 3_000)
      const removedMain = await rpc(agentA, 'profile=full', 'events/unsubscribe', { id: mainId })
      assert.equal(removedMain.result.removed, true)

      // 9b. Draft ChatGPT webhook contract (R184, L2): delivery object, client secret,
      // deterministic ID, callback echo, refreshBefore, draft body/headers and selector unsubscribe.
      const draftSecret = `whsec_${randomBytes(48).toString('base64')}`
      const draftSecret2 = `whsec_${randomBytes(48).toString('base64')}`
      const draftSecretB = `whsec_${randomBytes(32).toString('base64')}`
      const draftDelivery = (path: string, secret: string): Record<string, unknown> => ({ mode: 'webhook', url: `${receiverBase}${path}`, secret })
      for (const badSecret of [
        `whsec_${Buffer.alloc(16, 1).toString('base64')}`,
        `whsec_${Buffer.alloc(65, 1).toString('base64')}`,
        `whsec_${Buffer.from('not base64!!!').toString('base64')}`,
        'whsec_!!!!',
        'not_a_prefix_secret',
      ]) {
        const refused = await subscribeWebhook(agentA, {
          name: 'feedback.created', arguments: { type: 'bug' }, delivery: draftDelivery('/draft-ok', badSecret),
        })
        assert.ok(refused.error, `draft secret ${badSecret.slice(0, 12)} must be refused`)
        assert.equal(refused.error.code, -32602)
        assert.equal(JSON.stringify(refused.error).includes(badSecret.slice(6)), false, 'an invalid secret must not be reflected in the error')
      }
      const badEcho = await subscribeWebhook(agentA, {
        name: 'feedback.created', arguments: { type: 'bug' }, delivery: draftDelivery('/draft-bad-echo', draftSecret),
      })
      assert.ok(badEcho.error, 'a non-matching challenge echo must fail')
      assert.equal(badEcho.error.code, -32015)
      assert.match(String(badEcho.error.message), /CallbackEndpointError/)
      assert.equal(badEcho.error.data?.reason, 'challenge_failed')
      assert.equal(JSON.stringify(badEcho.error).includes(draftSecret), false)
      const badStatus = await subscribeWebhook(agentA, {
        name: 'feedback.created', arguments: { type: 'bug' }, delivery: draftDelivery('/draft-500', draftSecret),
      })
      assert.ok(badStatus.error, 'a non-2xx verification answer must fail')
      assert.equal(badStatus.error.code, -32015)
      assert.equal(badStatus.error.data?.reason, 'challenge_failed')
      const noDraftRecord = await rpc(agentA, 'profile=full', 'events/subscriptions', {})
      assert.equal((noDraftRecord.result.subscriptions as Array<Record<string, any>>).some((sub) => sub.protocol === 'draft'), false)

      const draftArgs = { type: 'bug', tool: 'fs_read' }
      const draftA = await subscribeWebhook(agentA, {
        name: 'feedback.created', arguments: draftArgs, cursor: null, ttlMs: 30_000, delivery: draftDelivery('/draft-ok', draftSecret),
      })
      assert.equal(draftA.error, undefined, JSON.stringify(draftA.error))
      assert.equal(draftA.result.resultType, 'complete')
      assert.match(draftA.result.id, /^wsub_[0-9a-f]{32}$/)
      assert.equal(typeof draftA.result.refreshBefore, 'string')
      assert.equal(Number.isFinite(Date.parse(draftA.result.refreshBefore)), true)
      assert.equal(typeof draftA.result.cursor, 'string')
      assert.equal(decodeEventCursor(draftA.result.cursor) !== null, true)
      assert.equal(draftA.result.truncated, false)
      assert.equal(draftA.result.secret, undefined, 'draft subscribe must not return a generated secret')
      assert.equal(draftA.result.subscription, undefined, 'draft subscribe uses the flat draft result')
      const draftId = draftA.result.id as string
      const draftVerify = received.find((entry) => entry.path === '/draft-ok' && entry.body.includes('"type":"verification"'))
      assert.ok(draftVerify, 'draft subscribe must verify the callback first')
      const draftVerifyBody = JSON.parse(draftVerify!.body) as Record<string, any>
      assert.equal(draftVerify!.headers['x-mcp-subscription-id'], draftId)
      assert.ok(draftVerify!.headers['webhook-id'].startsWith('msg_verification_'))
      assert.equal(verifySignature(draftSecret, draftVerify!.headers, draftVerify!.body), true)
      assert.equal(typeof draftVerifyBody.challenge, 'string')
      const draftFileBefore = await readFile(stores.webhooks.filePath, 'utf8')
      assert.equal(draftFileBefore.includes(draftSecret), false, 'client secret must not be stored')
      assert.equal(draftFileBefore.includes(draftSecret.slice(6)), false, 'client secret key must not be stored in clear')
      const draftListA = await rpc(agentA, 'profile=full', 'events/subscriptions', {})
      const draftRecordA = (draftListA.result.subscriptions as Array<Record<string, any>>).find((sub) => sub.id === draftId)
      assert.ok(draftRecordA, 'draft subscription is listed')
      assert.equal(draftRecordA!.protocol, 'draft')
      assert.equal(draftRecordA!.refreshBefore, draftA.result.refreshBefore)
      assert.equal(draftRecordA!.truncated, false)
      const storedDraft = (JSON.parse(await readFile(stores.webhooks.filePath, 'utf8')).subscriptions as Array<Record<string, any>>).find((sub) => sub.id === draftId)
      assert.ok(storedDraft)
      assert.equal(storedDraft!.protocol, 'draft')
      const createdMs = Date.parse(storedDraft!.createdAt)
      const expiresMs = Date.parse(storedDraft!.expiresAt)
      const refreshMs = Date.parse(storedDraft!.refreshBefore)
      assert.equal(Math.abs((refreshMs - createdMs) / (expiresMs - createdMs) - 0.8) < 0.05, true, 'refreshBefore is about 80% of the TTL')

      // Idempotent refresh: canonical arguments, same ID, replaced signing key, no duplicate record.
      const verifyCountBeforeRefresh = received.filter((entry) => entry.path === '/draft-ok' && entry.body.includes('"type":"verification"')).length
      const draftRefresh = await subscribeWebhook(agentA, {
        name: 'feedback.created', arguments: { tool: 'fs_read', type: 'bug' }, cursor: draftA.result.cursor, ttlMs: 120_000,
        delivery: draftDelivery('/draft-ok', draftSecret2),
      })
      assert.equal(draftRefresh.error, undefined, JSON.stringify(draftRefresh.error))
      assert.equal(draftRefresh.result.id, draftId, 'canonical arguments must give the same deterministic ID')
      const refreshVerifications = received.filter((entry) => entry.path === '/draft-ok' && entry.body.includes('"type":"verification"'))
      assert.equal(refreshVerifications.length, verifyCountBeforeRefresh + 1)
      assert.equal(verifySignature(draftSecret2, refreshVerifications[refreshVerifications.length - 1]!.headers, refreshVerifications[refreshVerifications.length - 1]!.body), true, 'replacement secret signs the new verification')
      const draftListAfterRefresh = await rpc(agentA, 'profile=full', 'events/subscriptions', {})
      assert.equal((draftListAfterRefresh.result.subscriptions as Array<Record<string, any>>).filter((sub) => sub.id === draftId).length, 1)
      const draftRecordAfterRefresh = (draftListAfterRefresh.result.subscriptions as Array<Record<string, any>>).find((sub) => sub.id === draftId)
      assert.ok(Date.parse(String(draftRecordAfterRefresh?.expiresAt)) > Date.parse(String(draftRecordA!.expiresAt)), 'repeat subscribe refreshes the TTL')
      assert.ok(Date.parse(String(draftRecordAfterRefresh?.refreshBefore)) > Date.parse(String(draftRecordA!.refreshBefore)), 'refreshBefore moves with the refreshed TTL')

      // Another owner gets another deterministic ID for the same name/arguments/URL.
      const draftB = await subscribeWebhook(adminToken, {
        name: 'feedback.created', arguments: draftArgs, ttlMs: 30_000, delivery: draftDelivery('/draft-ok', draftSecretB),
      })
      assert.equal(draftB.error, undefined, JSON.stringify(draftB.error))
      assert.notEqual(draftB.result.id, draftId, 'owners must get different subscription IDs')
      const draftBId = draftB.result.id as string

      // Draft delivery: exact body shape, eventId as webhook-id and X-MCP-Subscription-Id.
      const draftFeedback = await callTool(agentA, 'profile=gateway', 'submit_feedback', {
        type: 'bug', message: 'draft webhook delivery check', tool: 'fs_read',
      })
      const draftFeedbackId = JSON.parse(draftFeedback.content?.[0]?.text ?? '{}').id as string
      // Both subscriptions share the callback. Delivery order is not guaranteed.
      const draftEvent = await waitForReceived((entry) =>
        entry.path === '/draft-ok' && entry.headers['x-mcp-subscription-id'] === draftId && entry.body.includes(draftFeedbackId),
      )
      assert.equal(verifySignature(draftSecret2, draftEvent.headers, draftEvent.body), true, 'draft delivery is signed with the client key')
      assert.equal(verifySignature(draftSecret, draftEvent.headers, draftEvent.body), false, 'a different secret produces a bad signature')
      assert.equal(verifySignature(draftSecret2, draftEvent.headers, `${draftEvent.body} `), false, 'a modified body breaks the signature')
      const badDraftSecret = await subscribeWebhook(agentA, {
        name: 'feedback.created', arguments: draftArgs, ttlMs: 30_000,
        delivery: draftDelivery('/draft-ok', 'not-a-whsec-secret'),
      })
      assert.ok(badDraftSecret.error, 'a malformed client HMAC secret must be rejected')
      assert.match(String(badDraftSecret.error.message), /whsec_/)
      assert.equal(JSON.stringify(badDraftSecret.error).includes('not-a-whsec-secret'), false, 'errors never echo the secret')
      const draftPayload = JSON.parse(draftEvent.body) as Record<string, any>
      assert.deepEqual(Object.keys(draftPayload).sort(), ['cursor', 'data', 'eventId', 'name', 'timestamp'])
      assert.equal(draftPayload.name, 'feedback.created')
      assert.equal(draftPayload.data.feedbackId, draftFeedbackId)
      assert.equal(typeof draftPayload.eventId, 'string')
      assert.equal(draftPayload.eventId, draftEvent.headers['webhook-id'], 'webhook-id equals eventId')
      assert.equal(draftEvent.headers['x-mcp-subscription-id'], draftId)
      assert.equal(Number.isFinite(Number(draftEvent.headers['webhook-timestamp'])), true)
      assert.equal(decodeEventCursor(draftPayload.cursor) !== null, true)

      // Unsubscribe by selector is owner-scoped and idempotent; token A cannot remove B's record.
      const crossIdRemove = await rpc(agentA, 'profile=full', 'events/unsubscribe', { id: draftBId })
      assert.ok(crossIdRemove.error, 'another token cannot remove a draft subscription by id')
      const selector = (args: Record<string, unknown>): Record<string, unknown> => ({
        name: 'feedback.created', arguments: args, delivery: { mode: 'webhook', url: `${receiverBase}/draft-ok` },
      })
      const removeA = await rpc(agentA, 'profile=full', 'events/unsubscribe', selector(draftArgs))
      assert.equal(removeA.error, undefined, JSON.stringify(removeA.error))
      assert.equal(removeA.result.removed, true)
      const removeAAgain = await rpc(agentA, 'profile=full', 'events/unsubscribe', selector(draftArgs))
      assert.equal(removeAAgain.error, undefined, JSON.stringify(removeAAgain.error))
      assert.equal(removeAAgain.result.removed, false, 'draft selector unsubscribe is idempotent')
      const afterRemoveA = await rpc(adminToken, 'profile=full', 'events/subscriptions', {})
      assert.equal((afterRemoveA.result.subscriptions as Array<Record<string, any>>).some((sub) => sub.id === draftBId), true, 'token A must not remove token B subscription')
      assert.equal((afterRemoveA.result.subscriptions as Array<Record<string, any>>).some((sub) => sub.id === draftId), false, 'selector unsubscribe removes the TTL-refreshed draft record')
      assert.equal((await readFile(stores.webhooks.filePath, 'utf8')).includes(draftId), false, 'the refreshed draft record is gone from disk after unsubscribe')
      const removeB = await rpc(adminToken, 'profile=full', 'events/unsubscribe', selector(draftArgs))
      assert.equal(removeB.result.removed, true)
      const removeBAgain = await rpc(adminToken, 'profile=full', 'events/unsubscribe', selector(draftArgs))
      assert.equal(removeBAgain.result.removed, false)

      // 9c. T134 / R406: approval events over events/stream and signed webhooks.
      // Real OOB requests/decisions; filters, exact payload fields, no canary or
      // note leakage, reconnect/resume, overflow on a slow reader and a rejected
      // webhook that reports one clear final failure without blocking others.
      const CANARY = 'CANARY_R406_TOOL_ARGUMENT_7f3a9c'
      const canaryValue = `VALUE_${CANARY}`
      const approvalNote = `APPROVAL_NOTE_${CANARY}`
      const rejectNote = `REJECT_NOTE_${CANARY}`
      const approvalTokenRecord = (await stores.tokens.list()).find((token) => token.label === 'r406-approval-agent')
      assert.ok(approvalTokenRecord, 'approval token record must exist')
      const approvalTokenId = approvalTokenRecord!.id
      const seedMemory = async (key: string, value: string): Promise<void> => {
        const seeded = await callTool(approvalAgent, 'profile=full', 'memory_set', { key, value })
        assert.notEqual(seeded.isError, true, `memory_set failed: ${JSON.stringify(seeded)}`)
      }
      const requestApprovalFor = async (key: string, value = canaryValue): Promise<string> => {
        await seedMemory(key, value)
        const pending = await callTool(approvalAgent, 'profile=full', 'memory_delete', { key })
        assert.equal(pending.isError, true, 'a pending out-of-band approval must not run the delete')
        const denial = pending.structuredContent as Record<string, any> | undefined
        assert.equal(denial?.code, 'APPROVAL_PENDING', `missing APPROVAL_PENDING: ${JSON.stringify(pending)}`)
        assert.match(String(denial?.approvalId), /^oob_/)
        return String(denial!.approvalId)
      }
      const decideApproval = async (approvalId: string, decision: 'approved' | 'rejected', note: string): Promise<void> => {
        const response = await fetch(`${base}/api/consents/oob/${approvalId}/decide`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
          body: JSON.stringify({ decision, note }),
        })
        const text = await response.text()
        assert.equal(response.status, 200, `decision failed: ${text}`)
      }
      const assertNoCanary = (value: unknown, label: string): void => {
        const text = JSON.stringify(value)
        for (const leaked of [CANARY, canaryValue, approvalNote, rejectNote]) {
          assert.equal(text.includes(leaked), false, `${label} must not contain ${leaked}`)
        }
      }
      const legacyKeys = ['cursor', 'data', 'description', 'id', 'subscriptionId', 'timestamp', 'type']
      const requestedDataKeys = ['approvalId', 'expiresAt', 'requestedBy', 'status', 'tool']
      const decidedDataKeys = ['approvalId', 'decidedAt', 'status', 'tool']
      const approvalEvents: Array<{ eventId: string; approvalId: string; tool: string; status: string }> = []

      const whRequest = await subscribeWebhook(approvalAgent, {
        name: 'approval.requested', arguments: { tool: 'memory_delete', status: 'pending' }, url: `${receiverBase}/r406-request`, ttlMs: 30_000,
      })
      const whDecided = await subscribeWebhook(approvalAgent, {
        name: 'approval.decided', arguments: { tool: 'memory_delete', status: 'approved' }, url: `${receiverBase}/r406-decided`, ttlMs: 30_000,
      })
      const whRejected = await subscribeWebhook(adminToken, {
        name: 'approval.decided', arguments: { tool: 'memory_delete', status: 'rejected' }, url: `${receiverBase}/r406-rejected`, ttlMs: 30_000,
      })
      const whUnmatched = await subscribeWebhook(adminToken, {
        name: 'approval.requested', arguments: { tool: 'fs_read', status: 'pending' }, url: `${receiverBase}/r406-unmatched`, ttlMs: 30_000,
      })
      for (const [label, sub] of [['request', whRequest], ['decided', whDecided], ['rejected', whRejected], ['unmatched', whUnmatched]] as const) {
        assert.equal(sub.error, undefined, `${label} approval webhook subscribe failed: ${JSON.stringify(sub.error)}`)
      }
      const whRequestId = whRequest.result.subscription.id as string
      const whRequestSecret = whRequest.result.secret as string
      const whDecidedId = whDecided.result.subscription.id as string
      const whDecidedSecret = whDecided.result.secret as string
      const whRejectedId = whRejected.result.subscription.id as string
      const whRejectedSecret = whRejected.result.secret as string
      const whUnmatchedId = whUnmatched.result.subscription.id as string

      const requestedStream = await openStream(approvalAgent, {
        name: 'approval.requested', arguments: { tool: 'memory_delete', status: 'pending' }, cursor: null, maxAgeMs: 15_000,
      })
      const decidedStream = await openStream(approvalAgent, {
        name: 'approval.decided', arguments: { tool: 'memory_delete', status: 'approved' }, cursor: null, maxAgeMs: 15_000,
      })
      const rejectedStream = await openStream(adminToken, {
        name: 'approval.decided', arguments: { tool: 'memory_delete', status: 'rejected' }, cursor: null, maxAgeMs: 15_000,
      })
      const unmatchedStream = await openStream(adminToken, {
        name: 'approval.decided', arguments: { tool: 'fs_read', status: 'approved' }, cursor: null, maxAgeMs: 15_000,
      })
      const approvalStreams: StreamHandle[] = [requestedStream, decidedStream, rejectedStream, unmatchedStream]
      let resumeCursorForLive = ''
      try {
        for (const stream of approvalStreams) await stream.waitFor(isNotification('notifications/events/active'))

        // A non-approval event while approval-only streams and webhooks are open.
        const noiseReply = await callTool(agentA, 'profile=gateway', 'submit_feedback', {
          type: 'bug', message: 'r406 approval-only noise', tool: 'fs_read',
        })
        const noiseId = JSON.parse((noiseReply.content?.[0]?.text ?? '{}') as string).id as string

        // approval.requested: live stream frame and signed webhook, exact fields.
        const approvalId = await requestApprovalFor(`r406/request-${stamp}`)
        const requestedFrame = await requestedStream.waitFor((message) =>
          message.method === 'notifications/events/event' && message.params?.data?.approvalId === approvalId,
        )
        assert.equal(requestedFrame.params.name, 'approval.requested')
        assert.deepEqual(Object.keys(requestedFrame.params.data).sort(), requestedDataKeys, 'approval.requested stream frame must carry only the schema fields')
        assert.equal(requestedFrame.params.data.tool, 'memory_delete')
        assert.equal(requestedFrame.params.data.status, 'pending')
        assert.equal(typeof requestedFrame.params.cursor, 'string')
        const requestedWebhook = await waitForReceived((entry) => entry.path === '/r406-request' && entry.body.includes(approvalId))
        assert.equal(verifySignature(whRequestSecret, requestedWebhook.headers, requestedWebhook.body), true, 'approval.requested webhook signature must verify')
        assert.equal(requestedWebhook.headers['webhook-id'].startsWith(`msg_${whRequestId}_`), true)
        assert.equal(requestedWebhook.headers['webhook-attempt'], '1')
        const requestedPayload = JSON.parse(requestedWebhook.body) as Record<string, any>
        assert.deepEqual(Object.keys(requestedPayload).sort(), legacyKeys)
        assert.equal(requestedPayload.type, 'approval.requested')
        assert.equal(requestedPayload.subscriptionId, whRequestId)
        assert.deepEqual(Object.keys(requestedPayload.data).sort(), requestedDataKeys, 'approval.requested webhook must carry only the schema fields')
        assert.equal(requestedPayload.data.tool, 'memory_delete')
        assert.equal(requestedPayload.data.status, 'pending')
        assertNoCanary(requestedPayload, 'approval.requested webhook')
        approvalEvents.push({ eventId: requestedPayload.id, approvalId, tool: 'memory_delete', status: 'pending' })

        // approval.decided approved: tool/status filter, stream frame and signed webhook.
        await decideApproval(approvalId, 'approved', approvalNote)
        const decidedFrame = await decidedStream.waitFor((message) =>
          message.method === 'notifications/events/event' && message.params?.data?.approvalId === approvalId,
        )
        assert.equal(decidedFrame.params.name, 'approval.decided')
        assert.deepEqual(Object.keys(decidedFrame.params.data).sort(), decidedDataKeys, 'approval.decided stream frame must carry only the schema fields')
        assert.equal(decidedFrame.params.data.tool, 'memory_delete')
        assert.equal(decidedFrame.params.data.status, 'approved')
        const decidedWebhook = await waitForReceived((entry) => entry.path === '/r406-decided' && entry.body.includes(approvalId))
        assert.equal(verifySignature(whDecidedSecret, decidedWebhook.headers, decidedWebhook.body), true, 'approval.decided webhook signature must verify')
        assert.equal(decidedWebhook.headers['webhook-attempt'], '1')
        const decidedPayload = JSON.parse(decidedWebhook.body) as Record<string, any>
        assert.deepEqual(Object.keys(decidedPayload).sort(), legacyKeys)
        assert.equal(decidedPayload.type, 'approval.decided')
        assert.equal(decidedPayload.subscriptionId, whDecidedId)
        assert.deepEqual(Object.keys(decidedPayload.data).sort(), decidedDataKeys, 'approval.decided webhook must carry only the schema fields')
        assert.equal(decidedPayload.data.tool, 'memory_delete')
        assert.equal(decidedPayload.data.status, 'approved')
        assertNoCanary(decidedPayload, 'approval.decided webhook')
        approvalEvents.push({ eventId: decidedPayload.id, approvalId, tool: 'memory_delete', status: 'approved' })

        // approval.decided rejected: status filter, rejection carries no note or secret.
        const rejectKey = `r406/reject-${stamp}`
        const rejectId = await requestApprovalFor(rejectKey, `REJECT_VALUE_${CANARY}`)
        await requestedStream.waitFor((message) =>
          message.method === 'notifications/events/event' && message.params?.data?.approvalId === rejectId,
        )
        await waitForReceived((entry) => entry.path === '/r406-request' && entry.body.includes(rejectId))
        await decideApproval(rejectId, 'rejected', rejectNote)
        const rejectedFrame = await rejectedStream.waitFor((message) =>
          message.method === 'notifications/events/event' && message.params?.data?.approvalId === rejectId,
        )
        assert.deepEqual(Object.keys(rejectedFrame.params.data).sort(), decidedDataKeys, 'rejection stream frame must carry only the schema fields')
        assert.equal(rejectedFrame.params.data.tool, 'memory_delete')
        assert.equal(rejectedFrame.params.data.status, 'rejected')
        const rejectedWebhook = await waitForReceived((entry) => entry.path === '/r406-rejected' && entry.body.includes(rejectId))
        assert.equal(verifySignature(whRejectedSecret, rejectedWebhook.headers, rejectedWebhook.body), true, 'rejection webhook signature must verify')
        const rejectedPayload = JSON.parse(rejectedWebhook.body) as Record<string, any>
        assert.deepEqual(Object.keys(rejectedPayload).sort(), legacyKeys)
        assert.equal(rejectedPayload.type, 'approval.decided')
        assert.equal(rejectedPayload.subscriptionId, whRejectedId)
        assert.deepEqual(Object.keys(rejectedPayload.data).sort(), decidedDataKeys, 'rejection webhook must carry only the schema fields')
        assert.equal(rejectedPayload.data.status, 'rejected')
        assertNoCanary(rejectedPayload, 'approval.decided rejection webhook')
        approvalEvents.push({ eventId: rejectedPayload.id, approvalId: rejectId, tool: 'memory_delete', status: 'rejected' })
        assert.equal(new Set(approvalEvents.map((entry) => entry.eventId)).size, approvalEvents.length, 'approval lifecycle events must have distinct ids')

        // Another non-approval event after the approvals, then a bounded quiet check.
        await callTool(agentA, 'profile=gateway', 'submit_feedback', {
          type: 'bug', message: 'r406 approval-only noise after', tool: 'fs_read',
        })
        await new Promise((resolveWait) => setTimeout(resolveWait, 250))

        const allStreamMessages = JSON.stringify(approvalStreams.flatMap((stream) => stream.messages))
        assertNoCanary(allStreamMessages, 'approval streams')
        assert.equal(
          requestedStream.messages.some((message) => message.method === 'notifications/events/event' && message.params?.name !== 'approval.requested'),
          false,
          'approval.requested stream must receive only approval.requested events',
        )
        assert.equal(
          decidedStream.messages.some((message) => message.method === 'notifications/events/event' && (message.params?.data?.approvalId === rejectId || message.params?.name !== 'approval.decided')),
          false,
          'approved status filter must exclude rejections and non-approval events',
        )
        assert.equal(
          rejectedStream.messages.some((message) => message.method === 'notifications/events/event' && (message.params?.data?.approvalId === approvalId || message.params?.data?.approvalId === rejectId) && message.params?.data?.status !== 'rejected'),
          false,
          'rejected status filter must exclude approvals',
        )
        assert.equal(
          unmatchedStream.messages.some((message) => message.method === 'notifications/events/event'),
          false,
          'a stream filter that matches nothing must deliver nothing',
        )
        const r406Paths = ['/r406-request', '/r406-decided', '/r406-rejected', '/r406-unmatched']
        const r406Received = received.filter((entry) => r406Paths.includes(entry.path))
        assert.equal(JSON.stringify(r406Received).includes(noiseId), false, 'approval-only webhooks must not receive non-approval events')
        assertNoCanary(r406Received, 'approval webhooks')
        assert.equal(received.some((entry) => entry.path === '/r406-unmatched'), false, 'a webhook filter that matches nothing must deliver nothing')
        assert.equal(received.some((entry) => entry.path === '/r406-decided' && entry.body.includes(rejectId)), false, 'approved webhook filter must exclude the rejection')
        assert.equal(received.some((entry) => entry.path === '/r406-rejected' && entry.body.includes(approvalId)), false, 'rejected webhook filter must exclude the approval')

        // Reconnect/resume for approval streams: cursor backlog, then live; Last-Event-ID too.
        const lastRequestedFrame = [...requestedStream.messages].reverse().find((message) =>
          message.method === 'notifications/events/event' && message.params?.data?.approvalId === rejectId,
        )
        assert.ok(lastRequestedFrame?.params?.cursor, 'the last approval.requested frame must carry a cursor')
        requestedStream.close()
        await waitUntil(() => stores.events.activeStreamCount() <= approvalStreams.length - 1, 2_000)
        const resumeKey = `r406/resume-${stamp}`
        const resumeId = await requestApprovalFor(resumeKey, 'resume value')
        const resumedStream = await openStream(approvalAgent, {
          name: 'approval.requested', arguments: { tool: 'memory_delete', status: 'pending' }, cursor: lastRequestedFrame!.params.cursor as string, maxAgeMs: 15_000,
        })
        try {
          const active = await resumedStream.waitFor(isNotification('notifications/events/active'))
          assert.equal(active.params.cursor, lastRequestedFrame!.params.cursor)
          assert.equal(active.params.truncated, false)
          const backlogFrame = await resumedStream.waitFor((message) =>
            message.method === 'notifications/events/event' && message.params?.data?.approvalId === resumeId,
          )
          assert.equal(backlogFrame.params.name, 'approval.requested')
          assert.deepEqual(Object.keys(backlogFrame.params.data).sort(), requestedDataKeys)
          const liveResumeId = await requestApprovalFor(`r406/live-resume-${stamp}`, 'live resume value')
          const liveFrame = await resumedStream.waitFor((message) =>
            message.method === 'notifications/events/event' && message.params?.data?.approvalId === liveResumeId,
          )
          assert.equal(liveFrame.params.name, 'approval.requested')
          assert.ok(liveFrame.params.cursor)
          resumeCursorForLive = liveFrame.params.cursor as string
          resumedStream.close()
          await waitUntil(() => stores.events.activeStreamCount() <= approvalStreams.length - 1, 2_000)
          const headerId = await requestApprovalFor(`r406/header-resume-${stamp}`, 'header resume value')
          const headerStream = await openStream(approvalAgent, {
            name: 'approval.requested', arguments: { tool: 'memory_delete', status: 'pending' }, maxAgeMs: 15_000,
          }, { headers: { 'Last-Event-ID': resumeCursorForLive } })
          try {
            const headerActive = await headerStream.waitFor(isNotification('notifications/events/active'))
            assert.equal(headerActive.params.cursor, resumeCursorForLive)
            const headerBacklog = await headerStream.waitFor((message) =>
              message.method === 'notifications/events/event' && message.params?.data?.approvalId === headerId,
            )
            assert.equal(headerBacklog.params.name, 'approval.requested')
            assertNoCanary(headerStream.messages, 'Last-Event-ID approval stream')
          } finally {
            headerStream.close()
          }
        } finally {
          resumedStream.close()
        }
        await waitUntil(() => stores.events.activeStreamCount() <= approvalStreams.length - 1, 2_000)
      } finally {
        for (const stream of approvalStreams) stream.close()
      }
      await waitUntil(() => stores.events.activeStreamCount() === 0, 3_000)

      // Rejected webhook delivery: one final failed state with a clear reason,
      // no retry blocking the healthy subscription for the same event.
      for (const id of [whUnmatchedId, whRejectedId]) {
        const off = await rpc(adminToken, 'profile=full', 'events/unsubscribe', { id })
        assert.equal(off.error, undefined, JSON.stringify(off.error))
      }
      const rejectDeliverySub = await subscribeWebhook(adminToken, {
        name: 'approval.decided', arguments: { tool: 'memory_delete', status: 'approved' }, url: `${receiverBase}/r406-reject`, ttlMs: 30_000,
      })
      assert.equal(rejectDeliverySub.error, undefined, JSON.stringify(rejectDeliverySub.error))
      const rejectDeliveryId = rejectDeliverySub.result.subscription.id as string
      const rejectDeliverySecret = rejectDeliverySub.result.secret as string
      const failingApprovalId = await requestApprovalFor(`r406/failing-${stamp}`)
      await decideApproval(failingApprovalId, 'approved', approvalNote)
      const healthyDelivery = await waitForReceived((entry) => entry.path === '/r406-decided' && entry.body.includes(failingApprovalId))
      assert.equal(verifySignature(whDecidedSecret, healthyDelivery.headers, healthyDelivery.body), true, 'the healthy approval webhook must still get the event')
      await waitUntil(async () => {
        const reply = await rpc(adminToken, 'profile=full', 'events/subscriptions', {})
        const sub = (reply.result.subscriptions as Array<Record<string, any>>).find((item) => item.id === rejectDeliveryId)
        return sub?.lastStatus === 'failed'
      }, 5_000)
      const subsAfterFailure = await rpc(adminToken, 'profile=full', 'events/subscriptions', {})
      const failedSubs = (subsAfterFailure.result.subscriptions as Array<Record<string, any>>).filter((item) => item.id === rejectDeliveryId)
      assert.equal(failedSubs.length, 1, 'a rejected endpoint must be reported on one subscription record')
      assert.equal(failedSubs[0]!.lastStatus, 'failed')
      assert.match(String(failedSubs[0]!.lastError), /HTTP 410/, 'the failure reason must say the HTTP status')
      const rejectedAttempts = received.filter((entry) => entry.path === '/r406-reject' && entry.body.includes(failingApprovalId))
      assert.equal(rejectedAttempts.length, 3, 'the rejected endpoint gets the configured three attempts')
      assert.deepEqual(rejectedAttempts.map((entry) => entry.headers['webhook-attempt']).sort(), ['1', '2', '3'])
      for (const attempt of rejectedAttempts) assert.equal(verifySignature(rejectDeliverySecret, attempt.headers, attempt.body), true)
      const rejectedLog = await rpc(adminToken, 'profile=full', 'events/deliveries', { subscriptionId: rejectDeliveryId })
      const rejectedEntries = rejectedLog.result.deliveries as Array<Record<string, any>>
      assert.equal(rejectedEntries.length, 3)
      assert.ok(rejectedEntries.every((entry) => entry.outcome === 'http_error' && entry.httpStatus === 410 && entry.error === 'HTTP 410'))
      assert.equal(rejectedLog.result.summary.attempts, 3)
      assert.equal(rejectedLog.result.summary.failed, 3)
      assert.equal(rejectedLog.result.summary.delivered, 0)
      assert.equal(rejectedLog.result.summary.byResult.http_error, 3)
      await rpc(adminToken, 'profile=full', 'events/unsubscribe', { id: rejectDeliveryId })
      for (const id of [whRequestId, whDecidedId]) {
        const off = await rpc(adminToken, 'profile=full', 'events/unsubscribe', { id })
        assert.equal(off.error, undefined, JSON.stringify(off.error))
      }

      // Slow subscriber + buffer overflow: an unread stream cannot block a
      // healthy subscriber; a reconnect past the trim window reports truncated
      // and delivers only the retained tail and later live approvals.
      const floodStart = await start(adminToken, 'approval.requested', { tool: 'memory_delete', status: 'pending' })
      const slowController = new AbortController()
      const slowResponse = await fetch(`${base}/mcp?profile=full`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json, text/event-stream',
          Authorization: `Bearer ${approvalAgent}`,
          'MCP-Protocol-Version': MODERN,
          'Mcp-Method': 'events/stream',
          'Mcp-Name': 'approval.requested',
        },
        signal: slowController.signal,
        body: JSON.stringify({
          jsonrpc: '2.0', id: 1, method: 'events/stream',
          params: {
            name: 'approval.requested', arguments: { tool: 'memory_delete', status: 'pending' },
            cursor: floodStart, heartbeatMs: 5_000, maxAgeMs: 15_000,
            _meta: {
              'io.modelcontextprotocol/protocolVersion': MODERN,
              'io.modelcontextprotocol/clientInfo': { name: 'events-extension-test', version: '1.0.0' },
              'io.modelcontextprotocol/clientCapabilities': {},
            },
          },
        }),
      })
      assert.equal(slowResponse.status, 200, 'slow events/stream must open')
      await waitUntil(() => stores.events.activeStreamCount() >= 1, 2_000)
      void slowResponse.body
      for (let index = 0; index < 80; index += 1) {
        await stores.events.record({
          name: 'approval.requested', ownerId: approvalTokenId,
          data: { approvalId: `oob_flood_${index}`, tool: 'memory_delete', status: 'pending' },
        })
      }
      const fastStream = await openStream(adminToken, {
        name: 'approval.requested', arguments: { tool: 'memory_delete', status: 'pending' }, cursor: floodStart, maxAgeMs: 15_000,
      })
      try {
        const fastActive = await fastStream.waitFor(isNotification('notifications/events/active'))
        assert.equal(fastActive.params.truncated, true, 'a cursor older than the trimmed buffer must report truncated')
        await fastStream.waitFor((message) =>
          message.method === 'notifications/events/event' && message.params?.data?.approvalId === 'oob_flood_79',
        )
        assert.equal(
          fastStream.messages.some((message) => message.method === 'notifications/events/event' && message.params?.data?.approvalId === 'oob_flood_0'),
          false,
          'the trimmed oldest event must not be delivered',
        )
        await stores.events.record({
          name: 'approval.requested', ownerId: approvalTokenId,
          data: { approvalId: 'oob_flood_live', tool: 'memory_delete', status: 'pending' },
        })
        const liveFloodFrame = await fastStream.waitFor((message) =>
          message.method === 'notifications/events/event' && message.params?.data?.approvalId === 'oob_flood_live',
        )
        assert.ok(liveFloodFrame.params.cursor)
        assert.ok(stores.events.activeStreamCount() >= 2, 'the slow unread stream must not block the healthy stream')
      } finally {
        fastStream.close()
        slowController.abort()
      }
      await waitUntil(() => stores.events.activeStreamCount() === 0, 3_000)
    } finally {
      await new Promise<void>((done) => receiver.close(() => done()))
      await new Promise<void>((done) => redirectTarget.close(() => done()))
      for (const key of webhookEnvKeys) delete process.env[key]
    }

    // 10. Durable buffer: TTL, entry cap, truncation cursor and redaction.
    let clock = 1_000_000
    const unitDir = join('/tmp', `events-store-test-${stamp}`)
    try {
      const ttlStore = new EventStore(unitDir, { ttlMs: 1_000, maxEntries: 2, now: () => clock })
      const first = await ttlStore.record({ name: 'feedback.created', ownerId: 'tok_a', data: { feedbackId: 'fb_1', feedbackType: 'bug' } })
      clock += 10
      const second = await ttlStore.record({ name: 'feedback.created', ownerId: 'tok_a', data: { feedbackId: 'fb_2', feedbackType: 'bug' } })
      const third = await ttlStore.record({ name: 'feedback.created', ownerId: 'tok_a', data: { feedbackId: 'fb_3', feedbackType: 'bug' } })
      assert.equal(first.seq + 2, third.seq)
      const page = await ttlStore.list({ access: { operator: true }, name: 'feedback.created', cursor: null, since: new Date(0).toISOString() })
      assert.deepEqual(page.events.map((event) => event.seq), [second.seq, third.seq], 'the entry cap trims the oldest event')
      const pageSize1 = await ttlStore.list({ access: { operator: true }, cursor: encodeEventCursor(first.seq - 1), limit: 1 })
      assert.equal(pageSize1.events.length, 1)
      assert.equal(pageSize1.hasMore, true)
      const page2 = await ttlStore.list({ access: { operator: true }, cursor: pageSize1.cursor, limit: 1 })
      assert.equal(page2.events[0]!.seq, third.seq)
      assert.equal(page2.hasMore, false)
      const truncated = await ttlStore.list({ access: { operator: true }, cursor: encodeEventCursor(0) })
      assert.equal(truncated.truncated, true, 'a cursor older than the retained window is reported as truncated')
      assert.equal(decodeEventCursor(pageSize1.cursor), second.seq)
      const redacted = await ttlStore.record({
        name: 'feedback.created',
        ownerId: 'tok_a',
        data: { feedbackId: 'fb_secret', feedbackType: 'bug', note: `key ${RAW_SECRET}`, message: PRIVATE_BODY, content: PRIVATE_BODY },
      })
      assert.equal(JSON.stringify(redacted).includes(RAW_SECRET), false)
      assert.equal(JSON.stringify(redacted).includes(PRIVATE_BODY), false)
      assert.equal('message' in redacted.data, false)
      assert.equal('content' in redacted.data, false)
      // TTL: two seconds later the old events are gone.
      clock += 2_000
      const expired = await ttlStore.list({ access: { operator: true }, cursor: null, since: new Date(0).toISOString() })
      assert.equal(expired.events.length, 0, 'expired events are pruned')
      const hidden = await ttlStore.record({ name: 'task.finished', ownerId: 'tok_a', data: { taskId: 't', tool: 'x', status: 'completed' } })
      const otherToken = await ttlStore.list({ access: { ownerId: 'tok_b' }, since: new Date(0).toISOString() })
      assert.equal(otherToken.events.some((event) => event.id === hidden.id), false, 'tokens are isolated in the store')
      const systemEvent = await ttlStore.record({ name: 'skill.promoted', ownerId: null, data: { slug: 's' } })
      const seen = await ttlStore.list({ access: { ownerId: 'tok_b' }, since: new Date(0).toISOString() })
      assert.ok(seen.events.some((event) => event.id === systemEvent.id), 'shared system events are visible to every token')
    } finally {
      await rm(unitDir, { recursive: true, force: true })
    }

    // 11. R474: append-only persistence, restart/since, retention gaps, crash/corrupt/read-only/two-process cases.
    {
      const r474Root = join('/tmp', `events-store-r474-${stamp}`)
      await mkdir(r474Root, { recursive: true })
      try {
        // Flag off: no events directory or file is written at all.
        const offDir = join(r474Root, 'flag-off')
        process.env.AGENT_ENV_EVENTS_ENABLED = ''
        try {
          const offStore = new EventStore(offDir)
          await offStore.init()
          const offEvent = await offStore.record({ name: 'memory.changed', data: { profile: 'p', key: 'off', action: 'created' } })
          const offPage = await offStore.list({ access: { operator: true }, since: new Date(0).toISOString() })
          assert.equal(offEvent.seq, 1)
          assert.equal(offPage.events.length, 1)
          await offStore.setWatch('off', { exists: true, sizeBytes: 1, sha256Prefix: 'abc' })
          assert.equal(await readdir(offDir).catch(() => null), null, 'flag off must not create the events directory or write files')
        } finally {
          process.env.AGENT_ENV_EVENTS_ENABLED = '1'
        }

        // Append-only log, restart + since/cursor, monotonic sequence, safe payload shape.
        const persistDir = join(r474Root, 'persist')
        const writer = new EventStore(persistDir, { maxEntries: 50, maxBytes: 64 * 1024 })
        await writer.init()
        const p1 = await writer.record({
          name: 'memory.changed',
          ownerId: null,
          data: { profile: 'profiles/r474', key: 'note/one', action: 'created', note: R474_NOTE_SECRET, value: R474_NOTE_SECRET },
        })
        const p2 = await writer.record({
          name: 'memory.changed',
          ownerId: null,
          data: { profile: 'profiles/r474', key: 'note/two', action: 'updated' },
        })
        const persistLog = join(persistDir, 'events.jsonl')
        const rawBefore = await readFile(persistLog, 'utf8')
        assert.equal(rawBefore.trim().split('\n').length, 2, 'append-only log stores one JSON line per event')
        assert.equal(rawBefore.includes(R474_NOTE_SECRET), false, 'note content must never enter the event log')
        assert.deepEqual(Object.keys(JSON.parse(rawBefore.trim().split('\n')[0]!).data).sort(), ['action', 'key', 'profile'])
        const reopened = new EventStore(persistDir, { maxEntries: 50, maxBytes: 64 * 1024 })
        await reopened.init()
        const sincePage = await reopened.list({
          access: { operator: true },
          name: 'memory.changed',
          cursor: null,
          since: new Date(Date.parse(p1.ts) - 1_000).toISOString(),
        })
        assert.deepEqual(sincePage.events.map((event) => event.seq), [p1.seq, p2.seq], 'since returns pre-restart events after reopen')
        assert.equal(sincePage.droppedEvents, 0)
        assert.equal(sincePage.gap, null)
        const cursorPage = await reopened.list({ access: { operator: true }, cursor: encodeEventCursor(p1.seq) })
        assert.deepEqual(cursorPage.events.map((event) => event.seq), [p2.seq], 'cursor resumes after reopen')
        const p3 = await reopened.record({ name: 'memory.changed', ownerId: null, data: { profile: 'profiles/r474', key: 'note/three', action: 'deleted' } })
        assert.equal(p3.seq, p2.seq + 1, 'sequence numbers stay monotonic across restart')
        const rawAfter = await readFile(persistLog, 'utf8')
        assert.ok(rawAfter.startsWith(rawBefore), 'normal append keeps earlier JSON lines byte-identical')

        // Count and byte retention, oldest first, with dropped/gap reporting after reopen.
        const countDir = join(r474Root, 'count-cap')
        const countStore = new EventStore(countDir, { maxEntries: 2, maxBytes: 64 * 1024 })
        await countStore.init()
        for (let index = 1; index <= 3; index += 1) {
          await countStore.record({ name: 'memory.changed', data: { profile: 'cap', key: `count-${index}`, action: 'created' } })
        }
        const countReopened = new EventStore(countDir, { maxEntries: 2, maxBytes: 64 * 1024 })
        await countReopened.init()
        const countPage = await countReopened.list({ access: { operator: true }, cursor: encodeEventCursor(0) })
        assert.deepEqual(countPage.events.map((event) => event.data.key), ['count-2', 'count-3'], 'count cap drops the oldest first')
        assert.equal(countPage.droppedEvents, 1)
        assert.ok(countPage.droppedBytes > 0)
        assert.equal(countPage.gap?.detected, true)
        assert.ok((countPage.gap?.count ?? 0) >= 1, 'an old cursor reports how many events it missed')
        assert.equal(countPage.truncated, true)
        const byteDir = join(r474Root, 'byte-cap')
        const byteStore = new EventStore(byteDir, { maxEntries: 20, maxBytes: 1_024 })
        await byteStore.init()
        for (let index = 1; index <= 8; index += 1) {
          await byteStore.record({
            name: 'memory.changed',
            data: { profile: 'bytes', key: `${'k'.repeat(70)}-${index}`, action: 'created' },
          })
        }
        const byteReopened = new EventStore(byteDir, { maxEntries: 20, maxBytes: 1_024 })
        await byteReopened.init()
        const bytePage = await byteReopened.list({ access: { operator: true }, cursor: encodeEventCursor(0) })
        assert.ok(bytePage.events.length > 0)
        assert.ok(bytePage.retention.retainedBytes <= 1_024, 'byte cap retains at most its byte budget')
        assert.ok((await readFile(join(byteDir, 'events.jsonl'), 'utf8')).length <= 1_024, 'byte-capped file stays small')
        assert.ok(bytePage.droppedEvents >= 1 && bytePage.droppedBytes > 0, 'byte cap reports dropped events and bytes')
        assert.equal(bytePage.events[bytePage.events.length - 1]!.seq, 8, 'byte cap drops oldest, keeps newest')
        assert.equal(bytePage.truncated, true)

        // Half-written last line after a crash: keep valid lines, warn, state the gap, keep appending.
        const truncDir = join(r474Root, 'truncated-tail')
        const truncStore = new EventStore(truncDir, { maxEntries: 50 })
        await truncStore.init()
        await truncStore.record({ name: 'memory.changed', data: { profile: 'trunc', key: 'one', action: 'created' } })
        await truncStore.record({ name: 'memory.changed', data: { profile: 'trunc', key: 'two', action: 'updated' } })
        await appendFile(join(truncDir, 'events.jsonl'), '{"id":"evt_partial","seq":3,"name":"memory.changed"')
        const truncReopened = new EventStore(truncDir, { maxEntries: 50 })
        await truncReopened.init()
        const truncPage = await truncReopened.list({ access: { operator: true }, since: new Date(0).toISOString() })
        assert.deepEqual(truncPage.events.map((event) => event.data.key), ['one', 'two'], 'valid lines before a truncated last line survive')
        assert.ok(truncPage.warnings.some((line) => /incomplete|truncated|corrupt/i.test(line)), 'truncated last line produces a clear warning')
        assert.equal(truncPage.gap?.detected, true, 'truncated last line produces a stated gap')
        assert.equal(truncPage.truncated, true)
        const truncNew = await truncReopened.record({ name: 'memory.changed', data: { profile: 'trunc', key: 'three', action: 'created' } })
        const truncAfter = await truncReopened.list({ access: { operator: true }, since: new Date(0).toISOString() })
        assert.equal(truncNew.seq, 3)
        assert.deepEqual(truncAfter.events.map((event) => event.data.key), ['one', 'two', 'three'], 'Events keeps working after a truncated tail')
        assert.ok(truncAfter.warnings.length > 0)

        // Corrupt file: no crash, warning + gap, new events still work.
        const corruptDir = join(r474Root, 'corrupt')
        await mkdir(corruptDir, { recursive: true })
        await writeFile(join(corruptDir, 'events.jsonl'), 'not json at all\n{"bad":1}\n', 'utf8')
        const corruptStore = new EventStore(corruptDir, { maxEntries: 50 })
        await corruptStore.init()
        const corruptPage = await corruptStore.list({ access: { operator: true }, cursor: null, since: new Date(0).toISOString() })
        assert.deepEqual(corruptPage.events, [])
        assert.ok(corruptPage.warnings.some((line) => /corrupt/i.test(line)), 'corrupt file produces a clear warning')
        assert.equal(corruptPage.gap?.detected, true)
        assert.equal(corruptPage.truncated, true)
        const corruptNew = await corruptStore.record({ name: 'memory.changed', data: { profile: 'corrupt', key: 'fresh', action: 'created' } })
        const corruptAfter = await corruptStore.list({ access: { operator: true }, since: new Date(0).toISOString() })
        assert.equal(corruptAfter.events.length, 1)
        assert.equal(corruptAfter.events[0]!.data.key, 'fresh')
        assert.equal(corruptNew.seq, 1)
        assert.ok(corruptAfter.warnings.length > 0)

        // Read-only data directory: read retained events, warn, state gap, never throw or write.
        const readOnlyDir = join(r474Root, 'read-only')
        const roSeed = new EventStore(readOnlyDir, { maxEntries: 50 })
        await roSeed.init()
        await roSeed.record({ name: 'memory.changed', data: { profile: 'ro', key: 'before', action: 'created' } })
        const roBefore = await readFile(join(readOnlyDir, 'events.jsonl'), 'utf8')
        await chmod(readOnlyDir, 0o555)
        try {
          const roStore = new EventStore(readOnlyDir, { maxEntries: 50 })
          await roStore.init()
          const roReturned = await roStore.record({ name: 'memory.changed', data: { profile: 'ro', key: 'after', action: 'created' } })
          assert.ok(roReturned.seq > 0, 'record must not throw on a read-only directory')
          const roPage = await roStore.list({ access: { operator: true }, cursor: null, since: new Date(0).toISOString() })
          assert.deepEqual(roPage.events.map((event) => event.data.key), ['before'], 'retained events remain readable')
          assert.ok(roPage.warnings.some((line) => /read-only|cannot persist/i.test(line)), 'read-only directory produces a clear warning')
          assert.equal(roPage.gap?.detected, true, 'read-only directory states a gap')
          assert.equal(roPage.truncated, true)
          assert.equal(await readFile(join(readOnlyDir, 'events.jsonl'), 'utf8'), roBefore, 'read-only directory is not modified')
        } finally {
          await chmod(readOnlyDir, 0o755)
        }

        // Two server processes on the same file: one append-only sequence, no lost events.
        const multiDir = join(r474Root, 'two-processes')
        await mkdir(multiDir, { recursive: true })
        const eventsModule = join(consoleRoot, 'agent-env-mcp-server', 'src', 'store', 'events.ts')
        const worker = join(r474Root, 'r474-worker.ts')
        await writeFile(
          worker,
          [
            `import { EventStore } from '${eventsModule.replace(/\\/g, '/')}';`,
            'async function run() {',
            '  const [dir, id] = process.argv.slice(2);',
            '  const store = new EventStore(dir, { maxEntries: 500, maxBytes: 2_000_000 });',
            '  await store.init();',
            '  for (let index = 0; index < 15; index += 1) {',
            "    await store.record({ name: 'memory.changed', ownerId: null, data: { profile: 'multi', key: `${id}-${index}`, action: 'created' } });",
            '  }',
            '}',
            "run().catch((error) => { console.error(error); process.exit(1); });",
            '',
          ].join('\n'),
          'utf8',
        )
        const tsxBin = join(consoleRoot, 'node_modules', '.bin', process.platform === 'win32' ? 'tsx.cmd' : 'tsx')
        const runWorker = (id: string): Promise<string> =>
          new Promise((resolve, reject) => {
            const child = spawn(tsxBin, [worker, multiDir, id], {
              cwd: consoleRoot,
              env: { ...process.env, AGENT_ENV_EVENTS_ENABLED: '1' },
              stdio: ['ignore', 'pipe', 'pipe'],
            })
            let stderr = ''
            child.stderr?.on('data', (chunk) => { stderr += String(chunk) })
            child.once('error', reject)
            child.once('close', (code) => {
              if (code === 0) resolve(stderr)
              else reject(new Error(`worker ${id} exited ${code}: ${stderr}`))
            })
          })
        await Promise.all([runWorker('alpha'), runWorker('beta')])
        const multiStore = new EventStore(multiDir, { maxEntries: 500, maxBytes: 2_000_000 })
        await multiStore.init()
        const multiPage = await multiStore.list({ access: { operator: true }, since: new Date(0).toISOString(), limit: 100 })
        assert.equal(multiPage.events.length, 30, 'two processes must not lose events')
        const seqs = multiPage.events.map((event) => event.seq)
        assert.equal(new Set(seqs).size, 30, 'two processes must not duplicate sequence numbers')
        assert.deepEqual(seqs, Array.from({ length: 30 }, (_, index) => index + 1))
        const keys = multiPage.events.map((event) => event.data.key)
        assert.ok(keys.some((key) => String(key).startsWith('alpha-')) && keys.some((key) => String(key).startsWith('beta-')))
        assert.equal(multiPage.warnings.length, 0, 'normal two-process appends report no degradation warning')
        const multiLines = (await readFile(join(multiDir, 'events.jsonl'), 'utf8')).trim().split('\n')
        assert.equal(multiLines.length, 30)
        assert.ok(multiLines.every((line) => { try { return Boolean(JSON.parse(line).id) } catch { return false } }), 'every line is a complete JSON record')

        // No secret or note content in any store file (home events dir and R474 fixtures).
        const filesUnder = async (dir: string): Promise<string[]> => {
          const out: string[] = []
          for (const entry of await readdir(dir, { withFileTypes: true })) {
            const full = join(dir, entry.name)
            if (entry.isDirectory()) out.push(...(await filesUnder(full)))
            else if (entry.isFile()) out.push(full)
          }
          return out
        }
        const storeFiles = [...(await filesUnder(join(home, 'events'))), ...(await filesUnder(r474Root))]
        assert.ok(storeFiles.some((file) => file.endsWith('events.jsonl')), 'events.jsonl exists on disk')
        for (const file of storeFiles) {
          const text = await readFile(file, 'utf8').catch(() => '')
          assert.equal(text.includes(RAW_SECRET), false, `${file} must not contain a secret token`)
          assert.equal(text.includes(PRIVATE_BODY), false, `${file} must not contain feedback body text`)
          assert.equal(text.includes(R474_NOTE_SECRET), false, `${file} must not contain memory note content`)
        }
      } finally {
        await chmod(join(r474Root, 'read-only'), 0o755).catch(() => undefined)
        await rm(r474Root, { recursive: true, force: true })
      }
    }

    // 12. R546: the retry queue and dead letters survive a restart; the next
    // attempt resumes from disk and the delivery history exposes both views.
    {
      const queueRoot = join('/tmp', `events-queue-r546-${stamp}`)
      await mkdir(queueRoot, { recursive: true })
      const queueEnvKeys = [
        'AGENT_ENV_EVENTS_WEBHOOK_ENABLED', 'AGENT_ENV_EVENTS_WEBHOOK_ALLOW_HTTP', 'AGENT_ENV_EVENTS_WEBHOOK_ALLOW_PRIVATE',
        'AGENT_ENV_EVENTS_WEBHOOK_POLL_MS', 'AGENT_ENV_EVENTS_WEBHOOK_MAX_ATTEMPTS', 'AGENT_ENV_EVENTS_WEBHOOK_RETRY_DELAYS_MS',
        'AGENT_ENV_EVENTS_WEBHOOK_BACKOFF_MS', 'AGENT_ENV_EVENTS_WEBHOOK_TIMEOUT_MS',
      ]
      const previousQueueEnv = new Map(queueEnvKeys.map((key) => [key, process.env[key]]))
      const attemptsSeen: string[] = []
      const queueReceiver = createServer((req, res) => {
        let body = ''
        req.on('data', (chunk) => { body += chunk })
        req.on('end', () => {
          void body
          attemptsSeen.push(String(req.headers['webhook-attempt'] ?? ''))
          res.writeHead(500, { 'Content-Type': 'text/plain' })
          res.end('fail')
        })
      })
      let service1: WebhookService | null = null
      let service2: WebhookService | null = null
      try {
        await new Promise<void>((done) => queueReceiver.listen(0, '127.0.0.1', () => done()))
        const queueAddress = queueReceiver.address()
        if (!queueAddress || typeof queueAddress !== 'object') throw new Error('queue receiver did not bind a port')
        const queueBase = `http://127.0.0.1:${queueAddress.port}`
        process.env.AGENT_ENV_EVENTS_WEBHOOK_ENABLED = '1'
        process.env.AGENT_ENV_EVENTS_WEBHOOK_ALLOW_HTTP = '1'
        process.env.AGENT_ENV_EVENTS_WEBHOOK_ALLOW_PRIVATE = '1'
        process.env.AGENT_ENV_EVENTS_WEBHOOK_POLL_MS = '15'
        process.env.AGENT_ENV_EVENTS_WEBHOOK_MAX_ATTEMPTS = '2'
        process.env.AGENT_ENV_EVENTS_WEBHOOK_RETRY_DELAYS_MS = '50'
        process.env.AGENT_ENV_EVENTS_WEBHOOK_TIMEOUT_MS = '400'
        delete process.env.AGENT_ENV_EVENTS_WEBHOOK_BACKOFF_MS
        const queueEvents = new EventStore(queueRoot)
        await queueEvents.init()
        const queueTokens = { list: async () => { throw new Error('token list unavailable in queue test') } } as unknown as ConstructorParameters<typeof WebhookService>[1]
        service1 = new WebhookService(queueEvents, queueTokens)
        await service1.subscribe({
          access: { ownerId: 'tok_r546', operator: false }, name: 'feedback.created',
          url: `${queueBase}/fail`, ttlMs: 300_000,
        })
        await queueEvents.record({ name: 'feedback.created', ownerId: 'tok_r546', data: { feedbackId: 'fb_r546', feedbackType: 'bug' } })
        service1.start()
        await waitUntil(() => attemptsSeen.length >= 1, 2_500)
        await service1.stop()
        const queuedFile1 = JSON.parse(await readFile(service1.queuePath, 'utf8')) as {
          pending: Array<Record<string, any>>; deadLetters: Array<Record<string, any>>
        }
        assert.equal(queuedFile1.pending.length, 1, 'the failed first attempt is persisted in the queue')
        assert.equal(queuedFile1.pending[0]!.attempts, 1)
        assert.equal(queuedFile1.pending[0]!.subscriptionId, (await service1.list({ operator: true }))[0]!.id)
        assert.ok(Number.isFinite(Date.parse(String(queuedFile1.pending[0]!.nextAttemptAt))), 'next attempt time is persisted')
        const deliveriesFile1 = JSON.parse(await readFile(service1.deliveriesPath, 'utf8')) as { entries: unknown[] }
        assert.equal(deliveriesFile1.entries.length, 1, 'the first attempt is in the delivery history')

        // Restart a fresh service on the same folder: it resumes attempt 2 and dead-letters the event.
        service2 = new WebhookService(queueEvents, queueTokens)
        service2.start()
        await waitUntil(() => attemptsSeen.length >= 2, 3_000)
        await waitUntil(async () => {
          const queued = JSON.parse(await readFile(service2!.queuePath, 'utf8')) as { pending: unknown[]; deadLetters: unknown[] }
          return queued.pending.length === 0 && queued.deadLetters.length === 1
        }, 3_000)
        await service2.stop()
        assert.deepEqual(attemptsSeen, ['1', '2'], 'the restarted queue resumes at the next attempt, not attempt 1')
        const queuedFile2 = JSON.parse(await readFile(service2.queuePath, 'utf8')) as {
          pending: unknown[]; deadLetters: Array<Record<string, any>>
        }
        assert.equal(queuedFile2.pending.length, 0)
        assert.equal(queuedFile2.deadLetters.length, 1, 'the exhausted event is kept as a dead letter')
        assert.equal(queuedFile2.deadLetters[0]!.attempts, 2)
        assert.equal(queuedFile2.deadLetters[0]!.reason, 'max_attempts')
        assert.equal(queuedFile2.deadLetters[0]!.lastOutcome, 'http_error')
        assert.equal(queuedFile2.deadLetters[0]!.lastHttpStatus, 500)
        assert.ok(Number.isFinite(Date.parse(String(queuedFile2.deadLetters[0]!.deadLetteredAt))))
        const deliveriesFile2 = JSON.parse(await readFile(service2.deliveriesPath, 'utf8')) as { entries: unknown[] }
        assert.equal(deliveriesFile2.entries.length, 2, 'both attempts are in the durable history')
        const view = await service2.listDeliveries({ access: { ownerId: 'tok_r546', operator: false } })
        assert.equal(view.queue.counts.pending, 0)
        assert.equal(view.queue.counts.deadLetters, 1)
        assert.equal(view.queue.deadLetters[0]?.reason, 'max_attempts')
        assert.equal(view.queue.deadLetters[0]?.lastHttpStatus, 500)
        assert.equal(view.queue.deadLetters[0]?.lastOutcome, 'http_error')
        assert.equal(typeof view.queue.deadLetters[0]?.deadLetteredAt, 'string')
        assert.equal('ownerId' in (view.queue.deadLetters[0] as Record<string, unknown>), false, 'queue view hides owner ids')
        assert.equal('lastError' in (view.queue.deadLetters[0] as Record<string, unknown>), false, 'queue view hides error text')
        assert.equal(view.deliveries.length, 2)
        assert.equal(view.deliveries.some((entry) => entry.httpStatus === 500), true)
      } finally {
        if (service1) await service1.stop().catch(() => undefined)
        if (service2) await service2.stop().catch(() => undefined)
        await new Promise<void>((done) => queueReceiver.close(() => done()))
        for (const [key, value] of previousQueueEnv) {
          if (value === undefined) delete process.env[key]
          else process.env[key] = value
        }
        await rm(queueRoot, { recursive: true, force: true })
      }
    }

    console.log('events-extension.test.ts: ok')
  } finally {
    await new Promise<void>((done) => server.close(() => done()))
    await stopBackground()
    await rm(home, { recursive: true, force: true })
    if (previousEventsEnabled === undefined) delete process.env.AGENT_ENV_EVENTS_ENABLED
    else process.env.AGENT_ENV_EVENTS_ENABLED = previousEventsEnabled
  }
}

main().catch((error) => {
  console.error('events-extension.test.ts: failed', error)
  process.exitCode = 1
})
