/**
 * R93 host smoke: real MCP SDK client over Streamable HTTP against the live
 * console server, with an isolated AGENT_ENV_HOME and a temporary token.
 *
 * Covers the protocol surfaces that unit tests call with raw fetch:
 * - initialize (legacy client) and server/discover (modern client): identity,
 *   io.modelcontextprotocol/skills and io.modelcontextprotocol/events
 *   extensions, declared resources;
 * - R86 large results through the client: resource_link, resources/read of
 *   the full artifact, exact size and sha256, complete:false; small result
 *   stays inline without a resource_link;
 * - R83 Skills extension through the client: skills/list and skills/get
 *   publish only promoted skills, resources/read matches the manifest digest;
 * - R89 Events extension through the client: events/list and events/poll return
 *   a real event without message content or secrets;
 * - public discovery documents: /server-card, /.well-known/ai-catalog.json and
 *   /.well-known/agent-feedback (status, media type, ETag/304, 406 on a bad
 *   Accept);
 * - an unauthenticated /mcp request: 401 without a token or path leak.
 *
 * Runs locally and in CI as part of console `npm test` (the Operator console
 * job). It uses only loopback and the SDK already installed in the console; no
 * public network and no child process are needed.
 *
 * Run from console/:
 *   npx tsx tests/host-smoke.test.ts
 */
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import type { Server } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client'
import { z } from 'zod'

import {
  AI_CATALOG_MEDIA_TYPE,
  AI_CATALOG_PATH,
  SERVER_CARD_MEDIA_TYPE,
  SERVER_CARD_PATH,
} from '../src/server/server-card.js'

const SERVER_NAME = 'io.github.LukaszZAtos/agent-env'
const MODERN = '2026-07-28'
const RAW_SECRET = 'sk-proj-HOSTSMOKESECRETABCDEFGHIJKLMNOPQRSTUV'
const NEEDLE = 'HOST_SMOKE_NEEDLE_93'
const PRIVATE_NOTE = 'PRIVATE-HOST-SMOKE-FEEDBACK-NEVER-IN-EVENTS'
const AGENT_FEEDBACK_PATH = '/.well-known/agent-feedback'
const AGENT_FEEDBACK_MEDIA_TYPE = 'application/json'

function gateEntry(skill: string, slug: string, status: 'candidate' | 'promoted' | 'demoted' | 'rejected'): Record<string, unknown> {
  const now = new Date().toISOString()
  return {
    version: 1,
    skill,
    slug,
    status,
    registeredAt: now,
    updatedAt: now,
    promotedAt: status === 'promoted' ? now : null,
    demotedAt: status === 'demoted' ? now : null,
    rejectedAt: status === 'rejected' ? now : null,
    statusReason: status,
    baseline: { averageCostTokens: 100, source: 'explicit' },
    thresholds: {
      minSuccessfulRuns: 5,
      minSuccessRatePct: 90,
      minConfidenceUpperBoundPct: 80,
      maxCostRatioPct: 100,
      candidateMaxAgeHours: 168,
      maxConsecutiveFailures: 3,
      demoteAfterBadRuns: 2,
      baselineCostTokens: 1200,
    },
    runs: {
      total: status === 'promoted' ? 5 : 0,
      successful: status === 'promoted' ? 5 : 0,
      unsuccessful: 0,
      totalCostTokens: status === 'promoted' ? 500 : 0,
      totalDurationMs: 1000,
      averageCostTokens: 100,
      averageDurationMs: 200,
      consecutiveFailures: 0,
      consecutiveBadRuns: 0,
      cancelledByUser: 0,
      outOfBudget: 0,
    },
    seenRunIds: [],
    recent: [],
    lastRun: null,
  }
}

async function writeSkill(home: string, slug: string, description: string, instructions: string): Promise<void> {
  const dir = join(home, 'skills', slug)
  await mkdir(dir, { recursive: true })
  await writeFile(
    join(dir, 'SKILL.md'),
    `---\nname: ${slug}\ndescription: ${description}\nupdated: 2026-12-17\n---\n\n${instructions}\n`,
    'utf8',
  )
}

function sha256(text: string): string {
  return createHash('sha256').update(text, 'utf8').digest('hex')
}

async function withTimeout<T>(promise: Promise<T>, timeoutMs: number, label: string): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | null = null
  try {
    return await Promise.race([
      promise,
      new Promise<T>((_resolve, reject) => {
        timer = setTimeout(() => reject(new Error(`timed out after ${timeoutMs} ms waiting for ${label}`)), timeoutMs)
      }),
    ])
  } finally {
    if (timer) clearTimeout(timer)
  }
}

type RawRequest = (
  request: { method: string; params?: Record<string, unknown> },
  schema: z.ZodType,
) => Promise<unknown>

async function customRequest(
  client: Client,
  method: string,
  params: Record<string, unknown> = {},
): Promise<Record<string, any>> {
  const request = (client as unknown as { request: RawRequest }).request.bind(client)
  const result = await request({ method, params }, z.looseObject({}))
  return result as Record<string, any>
}

async function main(): Promise<void> {
  const startedAt = performance.now()
  const previousHome = process.env.AGENT_ENV_HOME
  const previousWorkspace = process.env.AGENT_ENV_WORKSPACE_DIR
  const home = await mkdtemp(join(tmpdir(), 'host-smoke-'))
  const workspace = join(home, 'workspace')
  await mkdir(workspace, { recursive: true })
  await mkdir(join(home, 'skills', '.gate'), { recursive: true })

  // The server and config read AGENT_ENV_HOME when they load, so set both
  // values before the dynamic imports below. Nothing outside `home` is read.
  process.env.AGENT_ENV_HOME = home
  process.env.AGENT_ENV_WORKSPACE_DIR = workspace

  await writeFile(join(workspace, 'small.txt'), 'small host smoke result', 'utf8')
  const lines: string[] = []
  for (let line = 1; line <= 220; line += 1) {
    if (line === 1) lines.push('BIG_START')
    else if (line === 100) lines.push(`${NEEDLE}`)
    else if (line === 150) lines.push(`${RAW_SECRET}`)
    else if (line === 220) lines.push('BIG_END')
    else lines.push(`LINE_${String(line).padStart(3, '0')}: ${'x'.repeat(60)}`)
  }
  await writeFile(join(workspace, 'big.txt'), `${lines.join('\n')}\n`, 'utf8')

  await writeSkill(home, 'deploy-checklist', 'Checklist before a deploy', 'Read the release notes, then run the smoke test.')
  await writeSkill(home, 'candidate-skill', 'A candidate that is not promoted yet', 'Candidate body: never published.')
  await writeSkill(home, 'demoted-skill', 'A demoted skill', 'Demoted body: never published.')
  await writeSkill(home, 'secret-skill', `Leaked key ${RAW_SECRET}`, `Use the key ${RAW_SECRET} to call the API.`)
  await writeFile(
    join(home, 'skills', '.gate', 'skill-gate.jsonl'),
    [
      gateEntry('Deploy checklist', 'deploy-checklist', 'promoted'),
      gateEntry('Candidate skill', 'candidate-skill', 'candidate'),
      gateEntry('Demoted skill', 'demoted-skill', 'demoted'),
      gateEntry('Secret skill', 'secret-skill', 'promoted'),
    ]
      .map((entry) => JSON.stringify(entry))
      .join('\n') + '\n',
    'utf8',
  )

  let server: Server | null = null
  let stopBackground: (() => Promise<void> | void) | null = null
  let legacyClient: Client | null = null
  let legacyTransport: StreamableHTTPClientTransport | null = null
  let modernClient: Client | null = null
  let modernTransport: StreamableHTTPClientTransport | null = null
  const watchdog = setTimeout(() => {
    console.error('FAIL host-smoke: watchdog fired after 90 s')
    process.exitCode = 1
    process.exit(1)
  }, 90_000)
  const step = async <T>(label: string, fn: () => Promise<T>, timeoutMs = 15_000): Promise<T> => {
    try {
      return await withTimeout(fn(), timeoutMs, label)
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      throw new Error(`${label}: ${message}`)
    }
  }

  try {
    const { config } = await import('../agent-env-mcp-server/src/config.js')
    const { createMcpAioApp } = await import('../server.js')
    const created = await createMcpAioApp(
      { ...config, home, workspaceDir: workspace, irreversibleGuard: false },
      { disableScheduler: true, allowLocalBridge: false, allowLocalInference: false },
    )
    stopBackground = created.stopBackground
    server = created.app.listen(0, '127.0.0.1')
    await new Promise<void>((done) => {
      server!.once('listening', () => done())
    })
    const address = server.address()
    if (!address || typeof address !== 'object') throw new Error('the server did not bind a loopback port')
    const base = `http://127.0.0.1:${address.port}`

    // Temporary token through the same claim + mint path an operator uses.
    const claim = await fetch(`${base}/api/auth/claim`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ passcode: 'host-smoke-password' }),
    })
    assert.equal(claim.status, 201, 'auth claim must succeed in a fresh AGENT_ENV_HOME')
    const { sessionToken } = (await claim.json()) as { sessionToken: string }
    const minted = await fetch(`${base}/api/tokens`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${sessionToken}` },
      body: JSON.stringify({ label: 'host-smoke', role: 'admin', scopes: ['mcp:call', 'mcp:write', 'traces:read', 'admin'] }),
    })
    assert.equal(minted.status, 201, `token mint failed: ${minted.status}`)
    const mintBody = (await minted.json()) as { token?: string; error?: string }
    assert.ok(mintBody.token, `token mint returned no token: ${mintBody.error ?? minted.status}`)
    const token = mintBody.token!
    const headers = { Authorization: `Bearer ${token}` }

    // 1. initialize via the real client in the legacy era.
    legacyTransport = new StreamableHTTPClientTransport(new URL(`${base}/mcp?profile=full&maxOutputChars=1000&session=host-smoke-legacy`), {
      requestInit: { headers },
    })
    legacyClient = new Client({ name: 'host-smoke-legacy', version: '1.0.0' })
    await step('initialize', async () => {
      await legacyClient!.connect(legacyTransport!)
      const version = legacyClient!.getServerVersion()
      assert.equal(version?.name, SERVER_NAME, 'initialize serverInfo.name')
      assert.equal(legacyClient!.getNegotiatedProtocolVersion(), '2025-11-25', 'legacy protocol version')
      const capabilities = legacyClient!.getServerCapabilities() as Record<string, any> | undefined
      assert.ok(capabilities?.resources, 'initialize must declare resources')
      assert.ok(capabilities?.extensions?.['io.modelcontextprotocol/skills'], 'initialize must advertise skills')
      assert.ok(capabilities?.extensions?.['io.modelcontextprotocol/events'], 'initialize must advertise events')
    })

    // 2. server/discover via the real client in the modern era.
    modernTransport = new StreamableHTTPClientTransport(new URL(`${base}/mcp?profile=full&maxOutputChars=1000&session=host-smoke-modern`), {
      requestInit: { headers },
    })
    modernClient = new Client(
      { name: 'host-smoke-modern', version: '1.0.0' },
      { versionNegotiation: { mode: 'auto' } },
    )
    let discover: Record<string, any> = {}
    await step('server/discover', async () => {
      await modernClient!.connect(modernTransport!)
      assert.equal(modernClient!.getNegotiatedProtocolVersion(), MODERN, 'modern protocol version')
      const discovered = modernClient!.getDiscoverResult() ?? (await modernClient!.discover())
      discover = discovered as unknown as Record<string, any>
      const serverInfo = discover._meta?.['io.modelcontextprotocol/serverInfo'] as { name?: string; version?: string } | undefined
      assert.equal(serverInfo?.name, SERVER_NAME, 'server/discover serverInfo.name')
      assert.ok(serverInfo?.version, 'server/discover serverInfo.version')
      const capabilities = discover.capabilities as Record<string, any>
      assert.ok(capabilities.resources, 'server/discover must declare resources')
      const extensions = capabilities.extensions as Record<string, unknown>
      assert.ok(extensions?.['io.modelcontextprotocol/skills'], 'server/discover must advertise skills')
      assert.ok(extensions?.['io.modelcontextprotocol/events'], 'server/discover must advertise events')
    })

    // 3. Skills extension: only promoted skills, get matches list, resource
    // read matches the manifest digest and size.
    await step('skills/list + skills/get + resources/read', async () => {
      const listed = await customRequest(modernClient!, 'skills/list')
      const skills = listed.skills as Array<Record<string, any>>
      assert.ok(Array.isArray(skills), 'skills/list must return a skills array')
      const names = skills.map((skill) => skill.frontmatter.name as string)
      assert.ok(names.includes('deploy-checklist'), 'promoted skill must be listed')
      assert.ok(names.some((name) => name.startsWith('playbook-')), 'repository playbooks must be listed')
      for (const hidden of ['candidate-skill', 'demoted-skill', 'secret-skill']) {
        assert.equal(names.includes(hidden), false, `${hidden} must not be listed`)
      }
      assert.equal(JSON.stringify(skills).includes(RAW_SECRET), false, 'skills/list must not leak a secret')
      const deploy = skills.find((skill) => skill.frontmatter.name === 'deploy-checklist')!
      assert.equal(deploy.uri, 'skill://mcp-aio/deploy-checklist/SKILL.md')
      const got = await customRequest(modernClient!, 'skills/get', { uri: deploy.uri })
      assert.deepEqual(got.skill, deploy, 'skills/get must return the same entry as skills/list')
      await assert.rejects(
        () => customRequest(modernClient!, 'skills/get', { uri: 'skill://mcp-aio/candidate-skill/SKILL.md' }),
        'skills/get must refuse a candidate skill',
      )
      const manifestResource = (deploy.resources as Array<Record<string, any>>).find((resource) => resource.uri === deploy.uri)!
      assert.ok(manifestResource, 'the manifest must list the SKILL.md resource')
      const read = await modernClient!.readResource({ uri: deploy.uri })
      assert.equal(read.contents.length, 1)
      const text = (read.contents[0] as { text?: string }).text ?? ''
      assert.match(text, /name: deploy-checklist/)
      assert.equal(`sha256:${sha256(text)}`, manifestResource.digest, 'resources/read must match the manifest digest')
      assert.equal(Buffer.byteLength(text, 'utf8'), manifestResource.size, 'resources/read must match the manifest size')
    })

    // 4. Events extension: list and poll a real event; no content or secret.
    let feedbackId: string | null = null
    let artifactCursor: string | null = null
    let feedbackCursor: string | null = null
    await step('events/list + events/poll', async () => {
      const listed = await customRequest(modernClient!, 'events/list')
      const eventTypes = listed.events as Array<Record<string, any>>
      const typeNames = eventTypes.map((type) => type.name as string).sort()
      assert.deepEqual(typeNames, [
        'artifact.created',
        'artifact.deleted',
        'feedback.created',
        'file.changed',
        'skill.promoted',
        'task.finished',
      ])
      for (const type of eventTypes) {
        assert.ok(Array.isArray(type.delivery), 'every event type must list delivery modes')
        assert.ok(type.delivery.includes('poll'), 'every event type must support poll')
        assert.equal(type.inputSchema.type, 'object')
        assert.equal(type.payloadSchema.type, 'object')
      }
      const artifactStart = await customRequest(modernClient!, 'events/poll', { name: 'artifact.created', cursor: null })
      assert.deepEqual(artifactStart.events, [], 'cursor null starts from now')
      assert.equal(typeof artifactStart.cursor, 'string')
      artifactCursor = artifactStart.cursor as string
      const feedbackStart = await customRequest(modernClient!, 'events/poll', { name: 'feedback.created', cursor: null })
      assert.deepEqual(feedbackStart.events, [], 'cursor null starts from now')
      assert.equal(typeof feedbackStart.cursor, 'string')
      feedbackCursor = feedbackStart.cursor as string
    })

    // 5. Large R86 result through the client: resource_link, full artifact via
    // resources/read, exact size and sha256, complete:false.
    let artifactId: string | null = null
    await step('large result + artifact resources/read', async () => {
      const result = await modernClient!.callTool({ name: 'fs_read', arguments: { path: 'big.txt' } })
      assert.notEqual(result.isError, true, `fs_read failed: ${JSON.stringify(result.content).slice(0, 300)}`)
      const blocks = (result.content ?? []) as Array<Record<string, any>>
      const link = blocks.find((block) => block.type === 'resource_link')
      assert.ok(link, `a large result must carry a resource_link; got ${JSON.stringify(blocks.map((block) => block.type))}`)
      assert.match(String(link!.uri), /^agentenv:\/\/artifacts\/[^/]+\/content$/, 'resource_link artifact URI')
      artifactId = String(link!.uri).split('/')[3] ?? null
      const textBlock = blocks.find((block) => block.type === 'text')
      assert.ok(textBlock?.text, 'the large result must carry its envelope text')
      const envelope = JSON.parse(textBlock!.text as string) as Record<string, any>
      assert.equal(envelope.complete, false, 'a large result must report complete:false')
      assert.equal(envelope.spilledToArtifact, true)
      assert.equal(envelope.artifactId, artifactId)
      assert.equal(envelope.resourceUriComplete, link!.uri)
      assert.equal(envelope.totalBytes, link!.size)
      assert.match(String(link!.description ?? ''), new RegExp(`sha256:${envelope.sha256}`))
      assert.equal(JSON.stringify(result.content).includes(RAW_SECRET), false, 'a secret must not leak in the envelope')
      const read = await modernClient!.readResource({ uri: String(link!.uri) })
      assert.equal(read.contents.length, 1)
      const contents = read.contents[0] as { text?: string; mimeType?: string }
      const artifactText = contents.text ?? ''
      assert.equal(contents.mimeType, 'text/plain')
      assert.ok(artifactText.includes(NEEDLE), 'the full artifact must contain the middle line')
      assert.ok(artifactText.includes('BIG_START') && artifactText.includes('BIG_END'), 'the full artifact must include both ends')
      assert.equal(artifactText.includes(RAW_SECRET), false, 'the full artifact must be secret-redacted')
      assert.equal(Buffer.byteLength(artifactText, 'utf8'), link!.size, 'artifact byte size must match the link')
      assert.equal(sha256(artifactText), envelope.sha256, 'artifact sha256 must match the envelope')
      assert.equal(Buffer.byteLength(artifactText, 'utf8'), envelope.totalBytes, 'artifact byte size must match the manifest')
    })

    // 6. Small result stays inline and has no resource_link.
    await step('small result inline', async () => {
      const result = await modernClient!.callTool({ name: 'fs_read', arguments: { path: 'small.txt' } })
      assert.notEqual(result.isError, true)
      const blocks = (result.content ?? []) as Array<Record<string, any>>
      assert.equal(blocks.length, 1, 'a small result has one text block')
      assert.equal(blocks[0]!.type, 'text')
      assert.equal(blocks.some((block) => block.type === 'resource_link'), false, 'a small result has no resource_link')
      const text = String(blocks[0]!.text ?? '')
      assert.equal(text.includes('spilledToArtifact'), false)
      assert.equal(text.includes('resource_link'), false)
      const structured = result.structuredContent as Record<string, any> | undefined
      assert.equal(structured?.content, 'small host smoke result')
      assert.equal(structured?.truncated, false)
    })

    // 7. Artifact and feedback events through events/poll; metadata only.
    await step('events/poll delivered events', async () => {
      assert.ok(artifactId, 'large result must have created an artifact id')
      const artifactPoll = await customRequest(modernClient!, 'events/poll', {
        name: 'artifact.created',
        cursor: artifactCursor,
      })
      const artifactEvent = (artifactPoll.events as Array<Record<string, any>>).find(
        (event) => event.data?.artifactId === artifactId,
      )
      assert.ok(artifactEvent, 'the large result must create an artifact.created event')
      assert.equal(artifactEvent.name, 'artifact.created')
      assert.equal(artifactEvent.data.tool, 'fs_read')
      const artifactEventJson = JSON.stringify(artifactPoll)
      assert.equal(artifactEventJson.includes(NEEDLE), false, 'artifact content must never enter an event')
      assert.equal(artifactEventJson.includes(RAW_SECRET), false, 'a secret must never enter an event')

      const submitted = await modernClient!.callTool({
        name: 'submit_feedback',
        arguments: {
          type: 'bug',
          message: `${PRIVATE_NOTE} ${RAW_SECRET}`,
          tool: 'fs_read',
        },
      })
      assert.notEqual(submitted.isError, true, `submit_feedback failed: ${JSON.stringify(submitted.content).slice(0, 300)}`)
      const ack = JSON.parse(String((submitted.content as Array<{ text?: string }>)[0]?.text ?? '{}')) as Record<string, any>
      feedbackId = typeof ack.id === 'string' ? ack.id : null
      assert.ok(feedbackId, 'submit_feedback must return an id')
      assert.equal(JSON.stringify(submitted.content).includes(RAW_SECRET), false, 'feedback answer must not echo a secret')
      const feedbackPoll = await customRequest(modernClient!, 'events/poll', {
        name: 'feedback.created',
        cursor: feedbackCursor,
      })
      const feedbackEvent = (feedbackPoll.events as Array<Record<string, any>>).find(
        (event) => event.data?.feedbackId === feedbackId,
      )
      assert.ok(feedbackEvent, 'accepted feedback must create a feedback.created event')
      assert.equal(feedbackEvent.name, 'feedback.created')
      assert.equal(feedbackEvent.data.feedbackType, 'bug')
      assert.equal(feedbackEvent.data.tool, 'fs_read')
      const feedbackEventJson = JSON.stringify(feedbackPoll)
      assert.equal(feedbackEventJson.includes(PRIVATE_NOTE), false, 'the feedback message must never enter an event')
      assert.equal(feedbackEventJson.includes(RAW_SECRET), false, 'a secret must never enter an event')
      assert.equal(feedbackEventJson.includes('message'), false, 'event data must not have a message field')
    })

    // 8. Public discovery documents: status, media type, ETag/304 and 406.
    await step('discovery documents', async () => {
      const card = await fetch(`${base}${SERVER_CARD_PATH}`, { headers: { Accept: SERVER_CARD_MEDIA_TYPE } })
      assert.equal(card.status, 200)
      assert.match(card.headers.get('content-type') ?? '', /^application\/mcp-server-card\+json; charset=utf-8$/)
      const cardEtag = card.headers.get('etag')
      assert.ok(cardEtag, 'server card must carry an ETag')
      const cardBody = (await card.json()) as Record<string, any>
      assert.equal(cardBody.name, SERVER_NAME)
      const cardExtensions = cardBody.remotes?.[0]?.extensionsInfo as Record<string, unknown>
      assert.ok(cardExtensions?.['io.modelcontextprotocol/skills'], 'server card extensionsInfo must include skills')
      assert.ok(cardExtensions?.['io.modelcontextprotocol/events'], 'server card extensionsInfo must include events')
      assert.deepEqual(cardExtensions, discover.capabilities.extensions, 'card extensionsInfo must equal server/discover')
      assert.ok(discover.capabilities.resources, 'server/discover must declare resources')
      const card304 = await fetch(`${base}${SERVER_CARD_PATH}`, {
        headers: { Accept: SERVER_CARD_MEDIA_TYPE, 'If-None-Match': cardEtag! },
      })
      assert.equal(card304.status, 304)
      assert.equal(await card304.text(), '')
      const card406 = await fetch(`${base}${SERVER_CARD_PATH}`, { headers: { Accept: 'text/html' } })
      assert.equal(card406.status, 406)

      const catalog = await fetch(`${base}${AI_CATALOG_PATH}`, { headers: { Accept: AI_CATALOG_MEDIA_TYPE } })
      assert.equal(catalog.status, 200)
      assert.match(catalog.headers.get('content-type') ?? '', /^application\/ai-catalog\+json; charset=utf-8$/)
      const catalogEtag = catalog.headers.get('etag')
      assert.ok(catalogEtag, 'AI Catalog must carry an ETag')
      const catalogBody = (await catalog.json()) as Record<string, any>
      assert.ok(Array.isArray(catalogBody.entries), 'AI Catalog must have entries')
      const catalog304 = await fetch(`${base}${AI_CATALOG_PATH}`, {
        headers: { Accept: AI_CATALOG_MEDIA_TYPE, 'If-None-Match': catalogEtag! },
      })
      assert.equal(catalog304.status, 304)
      const catalog406 = await fetch(`${base}${AI_CATALOG_PATH}`, { headers: { Accept: 'text/html' } })
      assert.equal(catalog406.status, 406)

      const feedback = await fetch(`${base}${AGENT_FEEDBACK_PATH}`, {
        headers: { Accept: AGENT_FEEDBACK_MEDIA_TYPE },
      })
      assert.equal(feedback.status, 200)
      assert.match(feedback.headers.get('content-type') ?? '', /^application\/json; charset=utf-8$/, 'agent-feedback media type')
      const feedbackEtag = feedback.headers.get('etag')
      assert.ok(feedbackEtag, 'agent-feedback must carry an ETag')
      const feedbackBody = (await feedback.json()) as Record<string, any>
      assert.equal(feedbackBody.spec_version, '0.1')
      assert.equal(feedbackBody.tool, 'submit_feedback')
      assert.ok(String(feedbackBody.endpoint).endsWith('/mcp'))
      const feedback304 = await fetch(`${base}${AGENT_FEEDBACK_PATH}`, {
        headers: { Accept: AGENT_FEEDBACK_MEDIA_TYPE, 'If-None-Match': feedbackEtag! },
      })
      assert.equal(feedback304.status, 304, 'matching If-None-Match on agent-feedback must return 304')
      assert.equal(await feedback304.text(), '')
      assert.equal(feedback304.headers.get('etag'), feedbackEtag)
      const feedback406 = await fetch(`${base}${AGENT_FEEDBACK_PATH}`, { headers: { Accept: 'text/html' } })
      assert.equal(feedback406.status, 406, 'incompatible Accept on agent-feedback must return 406')
      const feedback406Body = (await feedback406.json()) as Record<string, any>
      assert.equal(feedback406Body.error, 'not_acceptable')
    })

    // 9. No token: 401 with a generic body, no token, home path or secret.
    await step('unauthenticated /mcp returns 401', async () => {
      const response = await fetch(`${base}/mcp?profile=full`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream' },
        body: JSON.stringify({
          jsonrpc: '2.0',
          id: 1,
          method: 'initialize',
          params: {
            protocolVersion: '2025-11-25',
            capabilities: {},
            clientInfo: { name: 'host-smoke-no-token', version: '1.0.0' },
          },
        }),
      })
      assert.equal(response.status, 401, 'a request without a token must return 401')
      const body = await response.text()
      assert.equal(body.includes(token), false, '401 body must not leak the token')
      assert.equal(body.includes(sessionToken), false, '401 body must not leak the session token')
      assert.equal(body.includes(home), false, '401 body must not leak the AGENT_ENV_HOME path')
      assert.equal(body.includes(RAW_SECRET), false, '401 body must not leak a secret')
      assert.equal(/\n\s+at\s/.test(body), false, '401 body must not include a stack trace')
      assert.match(response.headers.get('www-authenticate') ?? '', /^Bearer\b/, '401 must challenge with Bearer')
      let parsed: Record<string, any> = {}
      try {
        parsed = JSON.parse(body) as Record<string, any>
      } catch {
        // The shape check below is skipped only if the body is not JSON.
      }
      const errorMessage =
        typeof parsed.error === 'string'
          ? parsed.error
          : typeof parsed.error?.message === 'string'
            ? parsed.error.message
            : typeof parsed.message === 'string'
              ? parsed.message
              : ''
      assert.ok(errorMessage.length > 0, '401 must return a readable JSON error')
    })

    const elapsedMs = Math.round(performance.now() - startedAt)
    console.log(`PASS R93 host smoke: real SDK client over Streamable HTTP, 9 surface groups, ${elapsedMs} ms`)
  } finally {
    clearTimeout(watchdog)
    for (const [client, transport] of [
      [modernClient, modernTransport],
      [legacyClient, legacyTransport],
    ] as Array<[Client | null, StreamableHTTPClientTransport | null]>) {
      await client?.close().catch(() => undefined)
      await transport?.close().catch(() => undefined)
    }
    if (server) {
      server.closeAllConnections?.()
      await new Promise<void>((done) => server!.close(() => done()))
    }
    try {
      await stopBackground?.()
    } catch {
      // Cleanup must not hide the smoke result.
    }
    await rm(home, { recursive: true, force: true }).catch(() => undefined)
    if (previousHome === undefined) delete process.env.AGENT_ENV_HOME
    else process.env.AGENT_ENV_HOME = previousHome
    if (previousWorkspace === undefined) delete process.env.AGENT_ENV_WORKSPACE_DIR
    else process.env.AGENT_ENV_WORKSPACE_DIR = previousWorkspace
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.stack ?? error.message : String(error))
  process.exitCode = 1
})
