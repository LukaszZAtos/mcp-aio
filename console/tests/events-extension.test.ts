/**
 * R89 Events extension (SEP-3415, io.modelcontextprotocol/events) suite.
 *
 * Run from console/:
 *   npx tsx tests/events-extension.test.ts
 */
import assert from 'node:assert/strict'
import { mkdir, rm, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

import { config } from '../agent-env-mcp-server/src/config.js'
import type { Config } from '../agent-env-mcp-server/src/config.js'
import { EventStore, decodeEventCursor, encodeEventCursor } from '../agent-env-mcp-server/src/store/events.js'

const consoleRoot = join(dirname(fileURLToPath(import.meta.url)), '..')
const MODERN = '2026-07-28'
const RAW_SECRET = 'sk-proj-EVENTSSECRETABCDEFGHIJKLMNOPQRSTUV'
const PRIVATE_BODY = 'PRIVATE-FEEDBACK-BODY-never-in-events'
const PRIVATE_FILE = 'SECRET-FILE-CONTENT-never-in-events'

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

async function main(): Promise<void> {
  const stamp = `${Date.now()}-${Math.random().toString(16).slice(2)}`
  const home = join('/tmp', `events-extension-test-${stamp}`)
  const workspace = join(home, 'workspace')
  await mkdir(join(home, 'skills', '.gate'), { recursive: true })
  await mkdir(workspace, { recursive: true })
  await writeFile(join(workspace, 'watch.txt'), 'version one\n', 'utf8')
  await writeFile(join(workspace, 'big.txt'), `BIG_START\n${'q'.repeat(6000)}\nBIG_END\n`, 'utf8')

  const { createMcpAioApp } = await import('../server.js')
  const { app, stores, stopBackground } = await createMcpAioApp({
    ...homeConfig(home),
    workspaceDir: workspace,
    sandboxDir: join(home, 'sandbox'),
  } as Config, { disableScheduler: true })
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
      const headerName = options.name ?? (method === 'events/poll' ? String(params.name ?? '') : method === 'tools/call' ? String(params.name ?? '') : undefined)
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
    assert.ok(caps.extensions?.['io.modelcontextprotocol/events'], 'server/discover must advertise io.modelcontextprotocol/events')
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
    assert.equal((await toolsOf('full')).length, 378)
    assert.equal((await toolsOf('full')).some((tool) => tool.name.startsWith('events/')), false, 'events methods are not tools')

    // 2. events/list returns the event types with schemas, delivery and paging.
    const listed = await rpc(adminToken, 'profile=full', 'events/list', {})
    assert.equal(listed.status, 200)
    assert.equal(listed.error, undefined, JSON.stringify(listed.error))
    assert.equal(listed.result.resultType, 'complete')
    const types = listed.result.events as Array<Record<string, any>>
    assert.deepEqual(types.map((type) => type.name).sort(), [
      'artifact.created', 'artifact.deleted', 'feedback.created', 'file.changed', 'skill.promoted', 'task.finished',
    ])
    for (const type of types) {
      assert.equal(typeof type.description, 'string')
      assert.deepEqual(type.delivery, ['poll'])
      assert.equal(type.inputSchema.type, 'object')
      assert.equal(type.payloadSchema.type, 'object')
    }
    assert.equal(types.find((type) => type.name === 'file.changed')!.inputSchema.required.includes('path'), true)
    assert.ok((listed.result.bufferTtlMs as number) > 0)
    const page1 = await rpc(adminToken, 'profile=full', 'events/list', { limit: 2 })
    assert.equal((page1.result.events as unknown[]).length, 2)
    assert.equal(typeof page1.result.nextCursor, 'string')
    const page2 = await rpc(adminToken, 'profile=full', 'events/list', { limit: 2, cursor: page1.result.nextCursor })
    const page3 = await rpc(adminToken, 'profile=full', 'events/list', { limit: 2, cursor: page2.result.nextCursor })
    const pagedNames = [...page1.result.events, ...page2.result.events, ...page3.result.events].map((type: any) => type.name)
    assert.equal(new Set(pagedNames).size, 6, 'events/list pages cover every type once')
    assert.equal(page3.result.nextCursor, undefined)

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

    // 8. Durable buffer: TTL, entry cap, truncation cursor and redaction.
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

    console.log('events-extension.test.ts: ok')
  } finally {
    await new Promise<void>((done) => server.close(() => done()))
    await stopBackground()
    await rm(home, { recursive: true, force: true })
  }
}

main().catch((error) => {
  console.error('events-extension.test.ts: failed', error)
  process.exitCode = 1
})
