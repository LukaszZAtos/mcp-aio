/**
 * R109: delivery log parser and live console route test.
 *
 * - Parser checks the defensive view model: whitelisted light fields, summary,
 *   byResult counts, subscriptions without URLs/secrets, replay result and URL
 *   filter round-trips.
 * - Live route checks GET /api/events/deliveries, GET /api/events/subscriptions
 *   and POST /api/events/replay against a real console app with a seeded
 *   WebhookService log: auth/scopes, filters, summary before limit, invalid
 *   cursor, disabled state, replay error mapping and no secrets/URLs/headers.
 *
 * Run from console/:
 *   npx tsx tests/deliveries.test.ts
 */
import assert from 'node:assert/strict'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'

import { config } from '../agent-env-mcp-server/src/config.js'
import type { Config } from '../agent-env-mcp-server/src/config.js'
import {
  classifyDeliveriesError,
  classifyReplayError,
  composeDeliveriesFiltersUrl,
  deliveriesRequestPath,
  hasActiveDeliveryFilters,
  normalizeDeliveryFilters,
  parseDeliveriesFilters,
  parseDeliveriesPage,
  parseDeliverySubscriptions,
  parseReplayResult,
} from '../src/lib/deliveries.ts'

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
    goldenTasksDir: join(home, 'test-runs', 'golden', 'tasks'),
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

// --- defensive parser -------------------------------------------------------
const generatedAt = '2026-12-17T12:00:00.000Z'
const pageBody = {
  ok: true,
  enabled: true,
  generatedAt,
  deliveries: [
    {
      id: 'wdel_1_abc',
      seq: 1,
      subscriptionId: 'wsub_test',
      eventName: 'feedback.created',
      eventId: 'evt_1',
      eventSeq: 1,
      webhookId: 'msg_wsub_test_1',
      attempt: 2,
      replay: false,
      timestamp: '2026-12-17T11:59:00.000Z',
      durationMs: 12,
      outcome: 'delivered',
      httpStatus: 200,
      url: 'https://hook.example/SECRET_URL',
      secret: 'WEBHOOK_SECRET',
      headers: { Authorization: 'Bearer HEADER_SECRET' },
      content: 'EVENT_BODY_SECRET',
      error: 'https://hook.example/error',
      ownerId: 'owner-secret',
      tools: ['tool_search'],
    },
    {
      id: 'wdel_2_def',
      seq: 2,
      subscriptionId: 'wsub_test',
      eventName: 'feedback.created',
      eventId: 'evt_2',
      eventSeq: 2,
      webhookId: 'msg_replay_wsub_test_2_deadbeef',
      attempt: 1,
      replay: true,
      timestamp: '2026-12-17T11:59:30.000Z',
      durationMs: 30,
      outcome: 'http_error',
      httpStatus: 500,
    },
    { bad: true },
  ],
  summary: {
    attempts: 3,
    delivered: 1,
    failed: 2,
    byResult: { delivered: 1, http_error: 1, timeout: 1, zero: 0, '': 3 },
    extra: 'DROP',
  },
  cursor: 'eyJ2IjoxLCJzZXEiOjJ9',
  hasMore: true,
  truncated: false,
  limit: 2,
}

const page = parseDeliveriesPage(pageBody)
assert.ok(page, 'full delivery page parses')
assert.equal(page.enabled, true)
assert.equal(page.generatedAt, generatedAt)
assert.equal(page.deliveries.length, 2, 'malformed row is skipped')
assert.equal(page.skipped, 1)
assert.equal(page.deliveries[0]?.eventName, 'feedback.created')
assert.equal(page.deliveries[0]?.webhookId, 'msg_wsub_test_1')
assert.equal(page.deliveries[1]?.replay, true)
assert.equal(page.deliveries[1]?.webhookId, 'msg_replay_wsub_test_2_deadbeef')
assert.equal(page.deliveries[1]?.httpStatus, 500)
assert.equal(page.summary.attempts, 3)
assert.equal(page.summary.delivered, 1)
assert.equal(page.summary.failed, 2)
assert.deepEqual(page.summary.byResult.map((row) => row.outcome).sort(), ['delivered', 'http_error', 'timeout'])
assert.equal(page.cursor, 'eyJ2IjoxLCJzZXEiOjJ9')
assert.equal(page.hasMore, true)
assert.equal(page.limit, 2)
const serialized = JSON.stringify(page)
for (const secret of ['SECRET_URL', 'WEBHOOK_SECRET', 'HEADER_SECRET', 'EVENT_BODY_SECRET', 'owner-secret', 'tool_search']) {
  assert.ok(!serialized.includes(secret), `parser drops ${secret}`)
}
assert.equal(serialized.includes('"url"'), false, 'parser drops url')
assert.equal(serialized.includes('"headers"'), false, 'parser drops headers')
assert.equal(serialized.includes('"error"'), false, 'parser drops error text')

// Disabled, empty and bad pages.
const disabledPage = parseDeliveriesPage({ ok: true, enabled: false, generatedAt, deliveries: [], summary: {} })
assert.ok(disabledPage, 'disabled page parses')
assert.equal(disabledPage.enabled, false)
assert.equal(disabledPage.deliveries.length, 0)
const emptyPage = parseDeliveriesPage({
  ok: true,
  enabled: true,
  generatedAt,
  deliveries: [],
  summary: { attempts: 0, delivered: 0, failed: 0, byResult: {} },
  cursor: null,
  hasMore: false,
  truncated: false,
  limit: 50,
})
assert.ok(emptyPage, 'empty page parses')
assert.equal(emptyPage.deliveries.length, 0)
assert.equal(emptyPage.cursor, null)
assert.equal(parseDeliveriesPage(null), null)
assert.equal(parseDeliveriesPage('nope'), null)
assert.equal(parseDeliveriesPage([]), null)
assert.equal(parseDeliveriesPage({ ok: false }), null)
assert.equal(parseDeliveriesPage({ ok: true, enabled: true, deliveries: 'broken', summary: pageBody.summary }), null)
assert.equal(parseDeliveriesPage({ ok: true, enabled: true, deliveries: [], summary: 'broken' }), null)
assert.equal(parseDeliveriesPage({ ok: true, enabled: true, deliveries: [], summary: { attempts: -1, delivered: 0, failed: 0, byResult: {} } }), null)

// Subscriptions whitelist.
const subscriptionsView = parseDeliverySubscriptions({
  ok: true,
  enabled: true,
  subscriptions: [
    {
      id: 'wsub_test',
      name: 'feedback.created',
      status: 'active',
      expiresAt: '2026-12-18T12:00:00.000Z',
      url: 'https://hook.example/SECRET_URL',
      secret: 'WEBHOOK_SECRET',
      arguments: { tool: 'tool_search' },
      lastError: 'https://hook.example/error',
    },
    { id: '', name: 'bad' },
  ],
})
assert.ok(subscriptionsView)
assert.equal(subscriptionsView.subscriptions.length, 1)
assert.deepEqual(subscriptionsView.subscriptions[0], {
  id: 'wsub_test',
  name: 'feedback.created',
  status: 'active',
  expiresAt: '2026-12-18T12:00:00.000Z',
})
const subSerialized = JSON.stringify(subscriptionsView)
assert.ok(!subSerialized.includes('SECRET_URL'))
assert.ok(!subSerialized.includes('WEBHOOK_SECRET'))
assert.ok(!subSerialized.includes('tool_search'))
assert.deepEqual(parseDeliverySubscriptions({ ok: true, enabled: false, subscriptions: [] }), {
  enabled: false,
  subscriptions: [],
})
assert.equal(parseDeliverySubscriptions({ ok: true, enabled: true, subscriptions: 'nope' }), null)

// Replay result parser.
const replay = parseReplayResult({
  ok: true,
  subscriptionId: 'wsub_test',
  replayed: 1,
  delivered: 1,
  failed: 0,
  deliveries: [pageBody.deliveries[1]],
  url: 'https://hook.example/SECRET_URL',
})
assert.ok(replay)
assert.equal(replay.replayed, 1)
assert.equal(replay.deliveries[0]?.replay, true)
assert.ok(replay.deliveries[0]?.webhookId.startsWith('msg_replay_'))
assert.equal(parseReplayResult({ ok: false, error: 'replay_failed' }), null)
assert.equal(parseReplayResult({ ok: true, subscriptionId: 'x', replayed: 1, delivered: 1, failed: 0, deliveries: 'bad' }), null)

// Filters and URL state.
const defaults = normalizeDeliveryFilters({})
assert.equal(defaults.outcomeMode, 'all')
assert.equal(defaults.limit, 50)
assert.equal(hasActiveDeliveryFilters(defaults), false)
const exact = parseDeliveriesFilters('?view=deliveries&lang=pl&outcome=http_error&subscriptionId=wsub_test&limit=25')
assert.equal(exact.outcomeMode, 'exact')
assert.equal(exact.outcomeExact, 'http_error')
assert.equal(exact.subscriptionId, 'wsub_test')
assert.equal(exact.limit, 25)
assert.equal(hasActiveDeliveryFilters(exact), true)
assert.equal(parseDeliveriesFilters('?outcome=failed').outcomeMode, 'failed')
assert.equal(parseDeliveriesFilters('?limit=999').limit, 50, 'invalid limit falls back to default')
const composed = composeDeliveriesFiltersUrl('?view=deliveries&lang=pl&outcome=failed', exact)
assert.ok(composed.includes('view=deliveries'))
assert.ok(composed.includes('lang=pl'))
assert.ok(composed.includes('outcome=http_error'))
assert.ok(composed.includes('subscriptionId=wsub_test'))
assert.ok(composed.includes('limit=25'))
assert.equal(deliveriesRequestPath(null, exact), '/api/events/deliveries?limit=25&outcome=http_error&subscriptionId=wsub_test')
assert.equal(deliveriesRequestPath('cursor_2', defaults), '/api/events/deliveries?limit=50&cursor=cursor_2')

// Error classification.
assert.equal(classifyDeliveriesError({ status: 403 }), 'forbidden')
assert.equal(classifyDeliveriesError({ status: 404 }), 'missing')
assert.equal(classifyDeliveriesError({ status: 500 }), 'failed')
assert.equal(classifyDeliveriesError(new Error('webhooks_disabled')), 'disabled')
assert.equal(classifyReplayError(new Error('webhooks_disabled')), 'disabled')
assert.equal(classifyReplayError(new Error('replay_rate_limited')), 'rate_limited')
assert.equal(classifyReplayError(new Error('subscription_unknown')), 'subscription_unknown')
assert.equal(classifyReplayError(new Error('subscription_expired')), 'subscription_expired')
assert.equal(classifyReplayError(new Error('webhook_unknown')), 'webhook_unknown')
assert.equal(classifyReplayError(new Error('event_gone')), 'event_gone')
assert.equal(classifyReplayError({ status: 403 }), 'forbidden')
assert.equal(classifyReplayError({ status: 500 }), 'failed')

// --- live route -------------------------------------------------------------
async function main(): Promise<void> {
  const version = JSON.parse(await readFile(join(process.cwd(), 'package.json'), 'utf8')) as { version: string }
  assert.equal(version.version, '0.1.76', 'console release version')
  const previousEnv = process.env.AGENT_ENV_EVENTS_WEBHOOK_ENABLED
  process.env.AGENT_ENV_EVENTS_WEBHOOK_ENABLED = '0'
  const home = join('/tmp', `deliveries-route-${Date.now()}-${Math.random().toString(16).slice(2)}`)
  const workspace = join(home, 'workspace')
  const eventsDir = join(home, 'events')
  await mkdir(workspace, { recursive: true })
  await mkdir(eventsDir, { recursive: true })
  const now = Date.now()
  await writeFile(
    join(eventsDir, 'webhooks.json'),
    JSON.stringify({
      version: 1,
      subscriptions: [
        {
          id: 'wsub_test',
          ownerId: 'owner-secret',
          operator: true,
          name: 'feedback.created',
          url: 'https://hook.example/SECRET_URL?token=WEBHOOK_SECRET',
          arguments: {},
          createdAt: new Date(now - 1000).toISOString(),
          expiresAt: new Date(now + 86_400_000).toISOString(),
          secretDigest: 'a'.repeat(64),
          cursor: 'eyJ2IjoxLCJzZXEiOjB9',
          lastAttemptAt: null,
          lastDeliveredAt: null,
          lastStatus: null,
          lastError: null,
        },
      ],
    }),
  )
  await writeFile(
    join(eventsDir, 'webhook-deliveries.json'),
    JSON.stringify({
      version: 1,
      nextSeq: 2,
      entries: [
        {
          id: 'wdel_1_abc',
          seq: 1,
          subscriptionId: 'wsub_test',
          ownerId: 'owner-secret',
          eventId: 'evt_1',
          eventSeq: 1,
          webhookId: 'msg_wsub_test_1',
          attempt: 1,
          replay: false,
          timestamp: new Date(now - 500).toISOString(),
          durationMs: 12,
          outcome: 'delivered',
          httpStatus: 200,
          error: null,
          url: 'https://hook.example/SECRET_URL',
          headers: { Authorization: 'Bearer HEADER_SECRET' },
          content: 'EVENT_BODY_SECRET',
        },
      ],
    }),
  )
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
      body: JSON.stringify({ passcode: 'deliveries-route-test-password' }),
    })
    assert.equal(claim.status, 201, 'auth claim must succeed')
    const { sessionToken } = (await claim.json()) as { sessionToken: string }
    const mint = async (label: string, scopes: string[]) => {
      const response = await fetch(`${base}/api/tokens`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${sessionToken}` },
        body: JSON.stringify({ label, role: 'agent', scopes }),
      })
      const body = (await response.json()) as { token?: string; record?: { id?: string }; error?: string }
      assert.ok(body.token, `token mint failed for ${label}: ${body.error ?? response.status}`)
      assert.ok(body.record?.id, `token id missing for ${label}`)
      return { token: body.token!, id: body.record!.id! }
    }
    const reader = await mint('deliveries-reader', ['mcp:call', 'traces:read'])
    const other = await mint('deliveries-other', ['mcp:call', 'traces:read'])
    const noScope = await mint('deliveries-no-scope', ['mcp:call'])
    // The store prunes subscriptions whose owner token is not active; bind the
    // seeded subscription to the freshly minted reader token.
    await writeFile(
      join(eventsDir, 'webhooks.json'),
      JSON.stringify({
        version: 1,
        subscriptions: [
          {
            id: 'wsub_test',
            ownerId: reader.id,
            operator: true,
            name: 'feedback.created',
            url: 'https://hook.example/SECRET_URL?token=WEBHOOK_SECRET',
            arguments: {},
            createdAt: new Date(now - 1000).toISOString(),
            expiresAt: new Date(now + 86_400_000).toISOString(),
            secretDigest: 'a'.repeat(64),
            cursor: 'eyJ2IjoxLCJzZXEiOjB9',
            lastAttemptAt: null,
            lastDeliveredAt: null,
            lastStatus: null,
            lastError: null,
          },
          // R186 (L6): a second token owns its own subscription and delivery.
          {
            id: 'wsub_other',
            ownerId: other.id,
            operator: true,
            name: 'feedback.created',
            url: 'https://hook.example/OTHER_SECRET_URL?token=OTHER_WEBHOOK_SECRET',
            arguments: {},
            createdAt: new Date(now - 1000).toISOString(),
            expiresAt: new Date(now + 86_400_000).toISOString(),
            secretDigest: 'b'.repeat(64),
            cursor: 'eyJ2IjoxLCJzZXEiOjB9',
            lastAttemptAt: null,
            lastDeliveredAt: null,
            lastStatus: null,
            lastError: null,
          },
        ],
      }),
    )
    await writeFile(
      join(eventsDir, 'webhook-deliveries.json'),
      JSON.stringify({
        version: 1,
        nextSeq: 3,
        entries: [
          {
            id: 'wdel_1_abc',
            seq: 1,
            subscriptionId: 'wsub_test',
            ownerId: reader.id,
            eventId: 'evt_1',
            eventSeq: 1,
            webhookId: 'msg_wsub_test_1',
            attempt: 1,
            replay: false,
            timestamp: new Date(now - 500).toISOString(),
            durationMs: 12,
            outcome: 'delivered',
            httpStatus: 200,
            error: null,
            url: 'https://hook.example/SECRET_URL',
            headers: { Authorization: 'Bearer HEADER_SECRET' },
            content: 'EVENT_BODY_SECRET',
          },
          {
            id: 'wdel_2_other',
            seq: 2,
            subscriptionId: 'wsub_other',
            ownerId: other.id,
            eventId: 'evt_2',
            eventSeq: 2,
            webhookId: 'msg_wsub_other_2',
            attempt: 1,
            replay: false,
            timestamp: new Date(now - 400).toISOString(),
            durationMs: 25,
            outcome: 'failed',
            httpStatus: 500,
            error: null,
            url: 'https://hook.example/OTHER_SECRET_URL',
            headers: { Authorization: 'Bearer OTHER_HEADER_SECRET' },
            content: 'OTHER_EVENT_BODY_SECRET',
          },
        ],
      }),
    )

    await writeFile(
      join(eventsDir, 'webhook-queue.json'),
      JSON.stringify({
        version: 1,
        nextSeq: 3,
        pending: [{
          id: 'wq_1_pending', seq: 1, subscriptionId: 'wsub_test', ownerId: reader.id,
          eventId: 'evt_pending', eventSeq: 3, webhookId: 'msg_wsub_test_3', attempts: 1,
          createdAt: new Date(now - 300).toISOString(), nextAttemptAt: new Date(now + 86_400_000).toISOString(),
          lastAttemptAt: new Date(now - 300).toISOString(), lastOutcome: 'http_error',
          lastHttpStatus: 500, lastDurationMs: 10, lastError: 'SECRET_QUEUE_ERROR_URL',
        }],
        deadLetters: [
          {
            id: 'wq_2_dead', seq: 2, subscriptionId: 'wsub_test', ownerId: reader.id,
            eventId: 'evt_dead', eventSeq: 4, webhookId: 'msg_wsub_test_4', attempts: 5,
            createdAt: new Date(now - 3000).toISOString(), nextAttemptAt: new Date(now - 2500).toISOString(),
            lastAttemptAt: new Date(now - 1000).toISOString(), lastOutcome: 'timeout',
            lastHttpStatus: null, lastDurationMs: 4000, lastError: 'SECRET_QUEUE_DEAD_ERROR',
            deadLetteredAt: new Date(now - 1000).toISOString(), reason: 'max_attempts',
          },
          {
            id: 'wq_3_other', seq: 3, subscriptionId: 'wsub_other', ownerId: other.id,
            eventId: 'evt_other_dead', eventSeq: 5, webhookId: 'msg_wsub_other_5', attempts: 2,
            createdAt: new Date(now - 2500).toISOString(), nextAttemptAt: new Date(now - 2000).toISOString(),
            lastAttemptAt: new Date(now - 800).toISOString(), lastOutcome: 'http_error',
            lastHttpStatus: 502, lastDurationMs: 50, lastError: 'OTHER_QUEUE_ERROR',
            deadLetteredAt: new Date(now - 800).toISOString(), reason: 'max_attempts',
          },
        ],
      }),
    )

    const noAuth = await fetch(`${base}/api/events/deliveries`)
    assert.equal(noAuth.status, 401)
    const forbidden = await fetch(`${base}/api/events/deliveries`, { headers: { Authorization: `Bearer ${noScope.token}` } })
    assert.equal(forbidden.status, 403)

    // Disabled state.
    const disabledRes = await fetch(`${base}/api/events/deliveries?limit=10`, {
      headers: { Authorization: `Bearer ${reader.token}` },
    })
    assert.equal(disabledRes.status, 200)
    const disabledBody = (await disabledRes.json()) as any
    assert.equal(disabledBody.ok, true)
    assert.equal(disabledBody.enabled, false)
    assert.deepEqual(disabledBody.deliveries, [])
    assert.deepEqual(disabledBody.summary, { attempts: 0, delivered: 0, failed: 0, byResult: {} })
    assert.equal(disabledBody.hasMore, false)
    assert.equal(disabledBody.limit, 10)
    assert.deepEqual(disabledBody.queue, { pending: [], deadLetters: [], counts: { pending: 0, due: 0, deadLetters: 0 } })
    const disabledSubs = (await (
      await fetch(`${base}/api/events/subscriptions`, { headers: { Authorization: `Bearer ${reader.token}` } })
    ).json()) as any
    assert.equal(disabledSubs.enabled, false)
    assert.deepEqual(disabledSubs.subscriptions, [])

    // Replay with disabled webhooks answers 503 for an admin, 403 for a reader.
    const replayForbidden = await fetch(`${base}/api/events/replay`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${reader.token}` },
      body: JSON.stringify({ subscriptionId: 'wsub_test', webhookId: 'msg_wsub_test_1' }),
    })
    assert.equal(replayForbidden.status, 403)
    const replayDisabled = await fetch(`${base}/api/events/replay`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${sessionToken}` },
      body: JSON.stringify({ subscriptionId: 'wsub_test', webhookId: 'msg_wsub_test_1' }),
    })
    assert.equal(replayDisabled.status, 503)
    assert.equal(((await replayDisabled.json()) as any).error, 'webhooks_disabled')
    const replayInvalid = await fetch(`${base}/api/events/replay`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${sessionToken}` },
      body: JSON.stringify({ subscriptionId: 'wsub_test' }),
    })
    assert.equal(replayInvalid.status, 400)
    assert.equal(((await replayInvalid.json()) as any).error, 'invalid_request')

    // Enable webhooks for the existing store and read the seeded log.
    process.env.AGENT_ENV_EVENTS_WEBHOOK_ENABLED = '1'
    const listRes = await fetch(`${base}/api/events/deliveries`, {
      headers: { Authorization: `Bearer ${reader.token}` },
    })
    assert.equal(listRes.status, 200)
    assert.equal(listRes.headers.get('cache-control'), 'no-store')
    const body = (await listRes.json()) as any
    assert.equal(body.ok, true)
    assert.equal(body.enabled, true)
    assert.equal(body.limit, 50)
    assert.equal(body.deliveries.length, 1)
    assert.equal(body.deliveries[0].id, 'wdel_1_abc')
    assert.equal(body.deliveries[0].subscriptionId, 'wsub_test')
    assert.equal(body.deliveries[0].eventName, 'feedback.created')
    assert.equal(body.deliveries[0].webhookId, 'msg_wsub_test_1')
    assert.equal(body.deliveries[0].attempt, 1)
    assert.equal(body.deliveries[0].outcome, 'delivered')
    assert.equal(body.deliveries[0].replay, false)
    assert.equal(body.summary.attempts, 1)
    assert.equal(body.summary.delivered, 1)
    assert.equal(body.summary.failed, 0)
    assert.deepEqual(body.summary.byResult, { delivered: 1 })
    assert.equal(body.hasMore, false)
    assert.equal(typeof body.cursor, 'string')
    assert.equal(body.queue.counts.pending, 1, 'queue count is filtered to the caller')
    assert.equal(body.queue.counts.due, 0, 'a retry scheduled in the future is not due')
    assert.equal(body.queue.counts.deadLetters, 1, 'dead letters are filtered to the caller')
    assert.equal(body.queue.pending.length, 1)
    assert.equal(body.queue.pending[0].webhookId, 'msg_wsub_test_3')
    assert.equal(body.queue.pending[0].attempts, 1)
    assert.equal(body.queue.pending[0].lastHttpStatus, 500)
    assert.equal(body.queue.deadLetters.length, 1)
    assert.equal(body.queue.deadLetters[0].reason, 'max_attempts')
    assert.equal(body.queue.deadLetters[0].lastOutcome, 'timeout')
    assert.equal(body.queue.deadLetters[0].lastHttpStatus, null)
    assert.equal(body.queue.deadLetters[0].lastDurationMs, 4000)
    assert.equal(typeof body.queue.deadLetters[0].deadLetteredAt, 'string')

    const text = JSON.stringify(body)
    for (const forbiddenText of [
      'SECRET_URL',
      'WEBHOOK_SECRET',
      'HEADER_SECRET',
      'EVENT_BODY_SECRET',
      'SECRET_QUEUE_ERROR_URL',
      'SECRET_QUEUE_DEAD_ERROR',
      'OTHER_QUEUE_ERROR',
      'owner-secret',
      'Authorization',
      'tool_search',
    ]) {
      assert.ok(!text.includes(forbiddenText), `deliveries response must not contain ${forbiddenText}`)
    }
    assert.equal(text.includes('"url"'), false, 'deliveries response has no url field')
    assert.equal(text.includes('"headers"'), false, 'deliveries response has no headers field')
    assert.equal(text.includes('"content"'), false, 'deliveries response has no content field')
    assert.equal(text.includes('"error"'), false, 'deliveries response has no error text')
    assert.equal(text.includes('"lastError"'), false, 'queue view has no error field')
    assert.equal(text.includes('"ownerId"'), false, 'queue view hides owner ids')

    const filtered = (await (
      await fetch(`${base}/api/events/deliveries?outcome=failed`, {
        headers: { Authorization: `Bearer ${reader.token}` },
      })
    ).json()) as any
    assert.equal(filtered.deliveries.length, 0)
    assert.deepEqual(filtered.summary, { attempts: 0, delivered: 0, failed: 0, byResult: {} })
    const deliveredOnly = (await (
      await fetch(`${base}/api/events/deliveries?outcome=delivered&subscriptionId=wsub_test&limit=10`, {
        headers: { Authorization: `Bearer ${reader.token}` },
      })
    ).json()) as any
    assert.equal(deliveredOnly.deliveries.length, 1)
    assert.equal(deliveredOnly.limit, 10)
    assert.equal(deliveredOnly.filters.outcome, 'delivered')
    assert.equal(deliveredOnly.filters.subscriptionId, 'wsub_test')

    const subscriptionsRes = await fetch(`${base}/api/events/subscriptions`, {
      headers: { Authorization: `Bearer ${reader.token}` },
    })
    assert.equal(subscriptionsRes.status, 200)
    const subscriptionsBody = (await subscriptionsRes.json()) as any
    assert.equal(subscriptionsBody.enabled, true)
    assert.deepEqual(subscriptionsBody.subscriptions.map((item: any) => item.id), ['wsub_test'])
    assert.equal(subscriptionsBody.subscriptions[0].name, 'feedback.created')
    assert.equal('url' in subscriptionsBody.subscriptions[0], false, 'subscription URL is not exposed')
    assert.ok(!JSON.stringify(subscriptionsBody).includes('SECRET_URL'))

    const badLimit = await fetch(`${base}/api/events/deliveries?limit=0`, {
      headers: { Authorization: `Bearer ${reader.token}` },
    })
    assert.equal(badLimit.status, 400)
    assert.equal(((await badLimit.json()) as any).error, 'invalid_request')
    const badCursor = await fetch(`${base}/api/events/deliveries?cursor=bad`, {
      headers: { Authorization: `Bearer ${reader.token}` },
    })
    assert.equal(badCursor.status, 400)
    assert.equal(((await badCursor.json()) as any).error, 'invalid_cursor')
    const unknownSubscription = await fetch(`${base}/api/events/deliveries?subscriptionId=wsub_nope`, {
      headers: { Authorization: `Bearer ${reader.token}` },
    })
    assert.equal(unknownSubscription.status, 404)
    assert.equal(((await unknownSubscription.json()) as any).error, 'subscription_unknown')

    // R186 (L6): another token sees only its own subscription and delivery;
    // summary, cursor and hasMore count only its rows. Admin sees both.
    const otherSubs = (await (
      await fetch(`${base}/api/events/subscriptions`, { headers: { Authorization: `Bearer ${other.token}` } })
    ).json()) as any
    assert.deepEqual(otherSubs.subscriptions.map((item: any) => item.id), ['wsub_other'])
    assert.equal(JSON.stringify(otherSubs).includes('wsub_test'), false)
    const otherDeliveries = (await (
      await fetch(`${base}/api/events/deliveries`, { headers: { Authorization: `Bearer ${other.token}` } })
    ).json()) as any
    assert.deepEqual(otherDeliveries.deliveries.map((item: any) => item.id), ['wdel_2_other'])
    assert.equal(otherDeliveries.deliveries[0].eventName, 'feedback.created')
    assert.equal(otherDeliveries.summary.attempts, 1, 'summary must count only visible deliveries')
    assert.equal(otherDeliveries.summary.delivered, 0)
    assert.equal(otherDeliveries.summary.failed, 1)
    assert.deepEqual(otherDeliveries.summary.byResult, { failed: 1 })
    assert.equal(otherDeliveries.hasMore, false)
    assert.equal(JSON.stringify(otherDeliveries).includes('wdel_1_abc'), false)
    const otherForeign = await fetch(`${base}/api/events/deliveries?subscriptionId=wsub_test`, {
      headers: { Authorization: `Bearer ${other.token}` },
    })
    assert.equal(otherForeign.status, 404, 'another token subscription id must look unknown')
    assert.equal(((await otherForeign.json()) as any).error, 'subscription_unknown')
    const adminSubs = (await (
      await fetch(`${base}/api/events/subscriptions`, { headers: { Authorization: `Bearer ${sessionToken}` } })
    ).json()) as any
    assert.deepEqual(adminSubs.subscriptions.map((item: any) => item.id).sort(), ['wsub_other', 'wsub_test'])
    const adminDeliveries = (await (
      await fetch(`${base}/api/events/deliveries`, { headers: { Authorization: `Bearer ${sessionToken}` } })
    ).json()) as any
    assert.deepEqual(adminDeliveries.deliveries.map((item: any) => item.id), ['wdel_1_abc', 'wdel_2_other'])
    assert.equal(adminDeliveries.summary.attempts, 2, 'admin sees all deliveries')
    assert.equal(adminDeliveries.summary.delivered, 1)
    assert.equal(adminDeliveries.summary.failed, 1)
    assert.equal(adminDeliveries.queue.counts.pending, 1)
    assert.equal(adminDeliveries.queue.counts.deadLetters, 2, 'admin sees every dead letter')
    assert.deepEqual(otherDeliveries.queue.counts, { pending: 0, due: 0, deadLetters: 1 }, 'another token sees only its own queue')
    assert.equal(otherDeliveries.queue.deadLetters[0].webhookId, 'msg_wsub_other_5')

    // Replay error mapping for a missing subscription (no receiver needed).
    const replayUnknown = await fetch(`${base}/api/events/replay`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${sessionToken}` },
      body: JSON.stringify({ subscriptionId: 'wsub_nope', webhookId: 'msg_nope' }),
    })
    assert.equal(replayUnknown.status, 404)
    assert.equal(((await replayUnknown.json()) as any).error, 'subscription_unknown')
    const replayUnknownWebhook = await fetch(`${base}/api/events/replay`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${sessionToken}` },
      body: JSON.stringify({ subscriptionId: 'wsub_test', webhookId: 'msg_nope' }),
    })
    assert.equal(replayUnknownWebhook.status, 404)
    assert.equal(((await replayUnknownWebhook.json()) as any).error, 'webhook_unknown')

    console.log('deliveries: parser, whitelist, filters, summary, scopes, disabled state and route errors OK')
  } finally {
    server.close()
    stopBackground?.()
    if (previousEnv === undefined) delete process.env.AGENT_ENV_EVENTS_WEBHOOK_ENABLED
    else process.env.AGENT_ENV_EVENTS_WEBHOOK_ENABLED = previousEnv
  }
}

await main()
