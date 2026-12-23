/**
 * R86 large results suite: complete or artifact, never a silent preview.
 *
 * Covers:
 * - a result below the inline byte limit is unchanged;
 * - a result exactly at the limit stays complete and inline; one byte more
 *   becomes an artifact with resource_link, complete:false, exact byte counts
 *   and an explicit old-client fallback message;
 * - resources/read on the resource_link URI returns the complete, redacted
 *   artifact whose sha256 and size match the manifest;
 * - the opt-in complete mode returns the full result plus resource_link and
 *   omittedBytes:0;
 * - tools that used to cut silently (fs_read, http_fetch, code_mode_exec) all
 *   use the same envelope;
 * - a second token cannot read or list another token's artifact; the operator
 *   endpoint can;
 * - artifact TTL, per-artifact size cap and total store cap are enforced, and
 *   every temporary file is removed.
 *
 * Run from console/:
 *   npx tsx tests/large-results.test.ts
 */
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { createServer, type Server } from 'node:http'
import { mkdir, readFile, readdir, rm, stat, utimes, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

import { config } from '../agent-env-mcp-server/src/config.js'
import type { Config } from '../agent-env-mcp-server/src/config.js'
import { ArtifactSpillStore, ArtifactTooLargeError } from '../agent-env-mcp-server/src/store/artifacts.js'
import { TraceStore } from '../agent-env-mcp-server/src/store/traces.js'
import { RunStore } from '../agent-env-mcp-server/src/store/runs.js'

const consoleRoot = join(dirname(fileURLToPath(import.meta.url)), '..')
const MODERN = '2026-07-28'
const RAW_SECRET = 'sk-proj-R86SECRETABCDEFGHIJKLMNOPQRSTUV'
const NEEDLE = 'R86_NEEDLE_CHECKSUM_42'

function homeConfig(home: string, workspaceDir: string): Config {
  return {
    ...config,
    home,
    workspaceDir,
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
    ssrfAllowLocal: true,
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

async function main(): Promise<void> {
  const home = join('/tmp', `large-results-test-${Date.now()}-${Math.random().toString(16).slice(2)}`)
  const workspace = join(home, 'workspace')
  await mkdir(workspace, { recursive: true })
  const { createMcpAioApp } = await import('../server.js')
  const { app, stores, stopBackground } = await createMcpAioApp(homeConfig(home, workspace), {
    disableScheduler: true,
    allowLocalInference: true,
  })
  const server = app.listen(0, '127.0.0.1')
  await new Promise<void>((done) => server.once('listening', () => done()))
  const address = server.address()
  if (!address || typeof address !== 'object') throw new Error('the app did not bind a port')
  const base = `http://127.0.0.1:${address.port}`
  const localServers: Server[] = []

  try {
    const claim = await fetch(`${base}/api/auth/claim`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ passcode: 'large-results-password' }),
    })
    assert.equal(claim.status, 201)
    const { sessionToken } = (await claim.json()) as { sessionToken: string }
    const mintDetails = async (
      label: string,
      role: 'admin' | 'agent',
      scopes: string[],
    ): Promise<{ token: string; tokenId: string }> => {
      const res = await fetch(`${base}/api/tokens`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${sessionToken}` },
        body: JSON.stringify({ label, role, scopes }),
      })
      const body = (await res.json()) as { token?: string; record?: { id?: string }; error?: string }
      assert.ok(body.token, `token mint failed: ${body.error ?? res.status}`)
      assert.ok(body.record?.id, 'token mint must return the record id')
      return { token: body.token!, tokenId: body.record!.id! }
    }
    const mint = async (label: string, role: 'admin' | 'agent', scopes: string[]): Promise<string> =>
      (await mintDetails(label, role, scopes)).token
    const adminToken = await mint('r86-admin', 'admin', ['mcp:call', 'mcp:write', 'traces:read', 'admin'])
    const agentAToken = await mint('r86-agent-a', 'agent', ['mcp:call'])
    const agentBToken = await mint('r86-agent-b', 'agent', ['mcp:call'])
    const apiReaderADetails = await mintDetails('r182-reader-a', 'agent', ['mcp:call', 'traces:read'])
    const apiReaderBDetails = await mintDetails('r182-reader-b', 'agent', ['mcp:call', 'traces:read'])
    const apiReaderB = apiReaderBDetails.token
    const apiReaderA = apiReaderADetails.token
    const readOnlyAdminToken = await mint('r198-readonly-admin', 'admin', ['mcp:call', 'traces:read'])

    interface RpcReply {
      status: number
      result: Record<string, any>
      error: Record<string, any> | null
      text: string
    }
    const rpc = async (
      token: string,
      query: string,
      method: string,
      params: Record<string, unknown>,
      options: { capabilities?: Record<string, unknown> } = {},
    ): Promise<RpcReply> => {
      const headers: Record<string, string> = {
        'Content-Type': 'application/json',
        Accept: 'application/json, text/event-stream',
        Authorization: `Bearer ${token}`,
        'MCP-Protocol-Version': MODERN,
        'Mcp-Method': method,
      }
      if (method === 'resources/read') headers['Mcp-Name'] = String(params.uri ?? '')
      if (method === 'tools/call') headers['Mcp-Name'] = String(params.name ?? '')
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
              'io.modelcontextprotocol/clientInfo': { name: 'large-results-test', version: '1.0.0' },
              'io.modelcontextprotocol/clientCapabilities': options.capabilities ?? {},
            },
          },
        }),
      })
      const textBody = await response.text()
      const payload = payloadOf(response.headers.get('content-type') ?? '', textBody)
      const result = (payload.result ?? {}) as Record<string, any>
      const text = ((result.content as Array<{ type?: string; text?: string }> | undefined) ?? [])
        .map((item) => (item?.type === 'text' ? item.text ?? '' : ''))
        .filter(Boolean)
        .join('\n')
      return { status: response.status, result, error: (payload.error ?? null) as Record<string, any> | null, text }
    }
    const callTool = (
      token: string,
      query: string,
      name: string,
      args: Record<string, unknown>,
      options: { capabilities?: Record<string, unknown> } = {},
    ): Promise<RpcReply> => rpc(token, query, 'tools/call', { name, arguments: args }, options)
    const resourceLinkOf = (reply: RpcReply): Record<string, any> => {
      const blocks = (reply.result.content ?? []) as Array<Record<string, any>>
      const link = blocks.find((block) => block.type === 'resource_link')
      assert.ok(link, `a resource_link block is required; got ${JSON.stringify(blocks.map((b) => b.type))}`)
      return link
    }
    const envelopeOf = (reply: RpcReply): Record<string, any> => {
      const blocks = (reply.result.content ?? []) as Array<Record<string, any>>
      const textBlock = blocks.find((block) => block.type === 'text')
      assert.ok(textBlock?.text, 'the result must carry a text block')
      return JSON.parse(textBlock.text) as Record<string, any>
    }

    // 1. A small result below the limit is complete and unchanged: no envelope,
    // no resource_link, original fields intact.
    await writeFile(join(workspace, 'small.txt'), 'small file line', 'utf8')
    const small = await callTool(agentAToken, 'profile=full&session=r86-small', 'fs_read', { path: 'small.txt' })
    assert.equal(small.result.isError, undefined, small.text)
    assert.equal(small.result.content.length, 1, 'a small result has only its text block')
    assert.equal(small.result.content[0].type, 'text')
    assert.equal(small.text.includes('spilledToArtifact'), false)
    assert.equal(small.text.includes('resource_link'), false)
    assert.deepEqual((small.result.structuredContent as Record<string, unknown>).content, 'small file line')
    assert.equal((small.result.structuredContent as Record<string, unknown>).truncated, false)

    // 2. Exact limit: bytes == limit stays inline; bytes == limit + 1 spills.
    // Measure the fixed part of the fs_read JSON with a one-character file.
    // Three files with names of equal length keep the JSON shape identical.
    await writeFile(join(workspace, 'probe.txt'), 'x', 'utf8')
    await writeFile(join(workspace, 'limit.txt'), 'pending', 'utf8')
    await writeFile(join(workspace, 'overt.txt'), 'pending', 'utf8')
    const probe = await callTool(agentAToken, 'profile=full&session=r86-probe&maxOutputChars=1000', 'fs_read', {
      path: 'probe.txt',
    })
    assert.equal(probe.result.isError, undefined, probe.text)
    const baseBytes = Buffer.byteLength(probe.text, 'utf8') - 1
    const exactLength = 1000 - baseBytes
    assert.ok(exactLength > 0, `base JSON is already ${baseBytes} bytes`)
    await writeFile(join(workspace, 'limit.txt'), 'a'.repeat(exactLength), 'utf8')
    const atLimit = await callTool(agentAToken, 'profile=full&session=r86-limit&maxOutputChars=1000', 'fs_read', {
      path: 'limit.txt',
    })
    assert.equal(atLimit.result.isError, undefined, atLimit.text)
    assert.equal(Buffer.byteLength(atLimit.text, 'utf8'), 1000, 'the result is exactly at the limit')
    assert.equal(atLimit.text.includes('spilledToArtifact'), false, 'exactly at the limit must stay inline')
    assert.equal(atLimit.result.content.length, 1)
    assert.equal(atLimit.result.structuredContent.content.length, exactLength)

    await writeFile(join(workspace, 'overt.txt'), 'a'.repeat(exactLength + 1), 'utf8')
    const overLimit = await callTool(agentAToken, 'profile=full&session=r86-overt&maxOutputChars=1000', 'fs_read', {
      path: 'overt.txt',
    })
    assert.equal(overLimit.result.isError, undefined, overLimit.text)
    const overEnv = envelopeOf(overLimit)
    assert.equal(overEnv.spilledToArtifact, true, 'one byte over the limit becomes an artifact')
    assert.equal(overEnv.complete, false)
    assert.equal(overEnv.incomplete, true)
    assert.ok(overEnv.omittedBytes > 0, 'omitted bytes are explicit')
    assert.ok(overEnv.totalBytes > 0)
    assert.equal(resourceLinkOf(overLimit).type, 'resource_link')

    // 3. Large fs_read: artifact with resource_link, full data via resources/read,
    // valid SHA-256, exact size, redacted secret, old-client fallback.
    const lines: string[] = []
    for (let i = 1; i <= 220; i += 1) {
      lines.push(
        i === 111
          ? `LINE_${i}: ${NEEDLE} checksum=${'C'.repeat(40)} leak=${RAW_SECRET}`
          : `LINE_${i}: payload=${'D'.repeat(60)}`,
      )
    }
    const fullText = lines.join('\n') + '\n'
    await writeFile(join(workspace, 'big.txt'), fullText, 'utf8')
    const big = await callTool(agentAToken, 'profile=full&session=r86-big&maxOutputChars=1000', 'fs_read', {
      path: 'big.txt',
    })
    assert.equal(big.result.isError, undefined, big.text)
    const env = envelopeOf(big)
    const link = resourceLinkOf(big)
    assert.equal(env.spilledToArtifact, true)
    assert.equal(env.complete, false)
    assert.equal(env.incomplete, true)
    assert.equal(env.tool, 'fs_read')
    assert.match(String(env.artifactId), /^art_[a-f0-9]{16}$/)
    assert.equal(env.resourceUri, `agentenv://artifacts/${env.artifactId}`)
    assert.equal(env.resourceUriComplete, `agentenv://artifacts/${env.artifactId}/content`)
    assert.equal(link.uri, env.resourceUriComplete)
    assert.equal(link.mimeType, 'text/plain')
    assert.equal(link.size, env.totalBytes)
    assert.match(String(env.sha256), /^[a-f0-9]{64}$/)
    assert.ok(String(link.description).includes(`sha256:${env.sha256}`), 'the resource_link description carries the hash')
    assert.equal(env.retrieval.method, 'resources/read')
    assert.equal(env.retrieval.uri, link.uri)
    assert.equal(env.retrieval.size, link.size)
    assert.equal(env.retrieval.sha256, env.sha256)
    assert.equal(typeof env.retrieval.http, 'string')
    assert.ok(env.omittedBytes > 0, 'omittedBytes must be positive')
    assert.equal(env.omittedBytes, env.totalBytes - env.previewBytes)
    assert.equal(env.clientSupportsResources, false)
    assert.match(String(env.message), /incomplete/i)
    assert.match(String(env.oldClientFallback), /incomplete/i)
    assert.match(String(env.oldClientFallback), /artifact_read|resources\/read/)
    assert.equal(JSON.stringify(big.result.content).includes(RAW_SECRET), false, 'secret must not appear in the envelope')
    assert.equal(JSON.stringify(big.result.content).includes(NEEDLE), false, 'the preview must not pretend to be the whole result')
    assert.equal(
      (big.result.structuredContent as Record<string, any>).trimmed,
      true,
      'a structured result over the limit answers with the trim notice',
    )

    // 4. resources/read on the resource_link returns the complete redacted artifact.
    const resource = await rpc(agentAToken, 'profile=full&session=r86-big', 'resources/read', { uri: link.uri })
    assert.equal(resource.status, 200, JSON.stringify(resource.error))
    assert.equal(resource.error, null)
    assert.equal(resource.result.ttlMs, 0, 'artifact content must not be cached')
    assert.equal(resource.result.cacheScope, 'private', 'artifact content is private to its caller')
    assert.equal(
      resource.result._meta?.['io.modelcontextprotocol/serverInfo']?.name,
      'io.github.LukaszZAtos/agent-env',
      'artifact resources/read carries serverInfo',
    )
    const contents = (resource.result.contents ?? []) as Array<Record<string, any>>
    assert.equal(contents.length, 1)
    assert.equal(contents[0].mimeType, 'text/plain')
    const artifactText = String(contents[0].text ?? '')
    assert.ok(artifactText.includes(NEEDLE), 'the complete artifact must contain the needle')
    assert.ok(artifactText.includes('LINE_220:'), 'the complete artifact must contain the last line')
    assert.equal(artifactText.includes(RAW_SECRET), false, 'the artifact must be secret-redacted')
    const artifactMarkerIndex = artifactText.lastIndexOf('\n[UNTRUSTED_CONTENT')
    assert.ok(artifactMarkerIndex > 0, 'artifact content must carry the untrusted-content marker')
    const artifactBody = artifactText.slice(0, artifactMarkerIndex)
    const artifactMarker = artifactText.slice(artifactMarkerIndex + 1)
    assert.match(artifactMarker, /^\[UNTRUSTED_CONTENT source=artifact:resource hash=/)
    assert.ok(artifactMarker.includes(`hash=${env.sha256}`), 'artifact marker must carry the raw artifact hash')
    assert.ok(Buffer.byteLength(artifactBody, 'utf8') <= link.size, 'sanitisation never grows the artifact body')
    assert.match(artifactMarker, /hash=[a-f0-9]{64}\]$/)
    assert.equal(artifactText.split('[UNTRUSTED_CONTENT').length - 1, 1, 'the marker must appear exactly once')

    // The artifact board and slice resources are untrusted JSON data too.
    const board = await rpc(agentAToken, 'profile=full&session=r86-big', 'resources/read', { uri: 'agentenv://artifacts' })
    assert.equal(board.error, null)
    assert.equal(board.result.ttlMs, 0, 'artifact board is dynamic and must not be cached')
    assert.equal(board.result.cacheScope, 'private')
    const boardParsed = JSON.parse(String(board.result.contents[0].text)) as Record<string, any>
    assert.equal(boardParsed._untrustedContent?.dataOnly, true)
    assert.equal(boardParsed._untrustedContent?.source, 'artifact:resource')
    const slice = await rpc(agentAToken, 'profile=full&session=r86-big', 'resources/read', { uri: `agentenv://artifacts/${env.artifactId}` })
    assert.equal(slice.result.ttlMs, 0, 'artifact slice is dynamic and must not be cached')
    assert.equal(slice.result.cacheScope, 'private')
    assert.equal(slice.error, null)
    const sliceParsed = JSON.parse(String(slice.result.contents[0].text)) as Record<string, any>
    assert.equal(sliceParsed._untrustedContent?.dataOnly, true)
    assert.equal(sliceParsed._untrustedContent?.source, 'artifact:resource')
    const artifactList = await rpc(agentAToken, 'profile=full&session=r86-big', 'tools/call', {
      name: 'artifact_list',
      arguments: { limit: 5 },
    })
    assert.equal(artifactList.error, null)
    const artifactListParsed = JSON.parse(String((artifactList.result.content ?? []).find((b: any) => b.type === 'text')?.text ?? '{}')) as Record<string, any>
    assert.equal(artifactListParsed._untrustedContent?.dataOnly, true)
    assert.equal(artifactListParsed._untrustedContent?.source, 'artifact_list')
    assert.equal(link.size, env.totalBytes)
    // The artifact is stored under the home directory with a safe name.
    const files = await readdir(join(home, 'artifacts'))
    assert.ok(files.includes(`${env.artifactId}.txt`), 'artifact file must live under $AGENT_ENV_HOME/artifacts')
    assert.equal(
      createHash('sha256').update(await (await import('node:fs/promises')).readFile(join(home, 'artifacts', `${env.artifactId}.txt`))).digest('hex'),
      env.sha256,
    )
    // The existing operator endpoint can read the same artifact.
    const apiRead = await fetch(`${base}/api/artifacts/${env.artifactId}`, { headers: { Authorization: `Bearer ${adminToken}` } })
    assert.equal(apiRead.status, 200)

    // 4b. R182: REST /api/artifacts* uses the same per-token view as R173.
    // Token A and token B each own one artifact; they cannot list, read or grep
    // each other's; admin sees both; owners see their own responses unchanged.
    const restArtifact = async (token: string, session: string): Promise<{ id: string; totalBytes: number }> => {
      const reply = await callTool(token, `profile=full&session=${session}&maxOutputChars=1000`, 'fs_read', { path: 'big.txt' })
      assert.equal(reply.result.isError, undefined, reply.text)
      const envelope = envelopeOf(reply)
      assert.equal(envelope.spilledToArtifact, true)
      return { id: String(envelope.artifactId), totalBytes: Number(envelope.totalBytes) }
    }
    const restA = await restArtifact(apiReaderA, 'r182-rest-a')
    const restB = await restArtifact(apiReaderB, 'r182-rest-b')
    assert.notEqual(restA.id, restB.id)
    const restJson = async (
      token: string,
      path: string,
      init: { method?: string; body?: unknown } = {},
    ): Promise<{ status: number; body: Record<string, any> }> => {
      const response = await fetch(`${base}${path}`, {
        method: init.method ?? 'GET',
        headers: {
          Authorization: `Bearer ${token}`,
          ...(init.body !== undefined ? { 'Content-Type': 'application/json' } : {}),
        },
        ...(init.body !== undefined ? { body: JSON.stringify(init.body) } : {}),
      })
      if (!init.method && (path === '/api/overview' || path === '/api/inference/providers')) {
        const id = response.headers.get('x-mcp-request-id')
        const timing = response.headers.get('server-timing')
        if (response.status === 200) assert.match(timing ?? '', /^prehandler;dur=[0-9]+, handler;dur=[0-9]+$/, path)
        if (response.status === 403) assert.equal(timing, null)
        if (response.status === 200) assert.match(id ?? '', /^[a-f0-9]{32}$/, path)
        if (response.status === 403) assert.equal(id, null, 'denied reads do not enter the dashboard handler')
      }
      return { status: response.status, body: (await response.json()) as Record<string, any> }
    }
    const listA = await restJson(apiReaderA, '/api/artifacts')
    assert.equal(listA.status, 200)
    assert.ok((listA.body.artifacts as Array<{ id: string }>).some((a) => a.id === restA.id))
    assert.equal((listA.body.artifacts as Array<{ id: string }>).some((a) => a.id === restB.id), false)
    assert.equal(listA.body.stats.totalArtifacts, 1)
    assert.equal(listA.body.stats.totalBytesStored, restA.totalBytes)
    const listB = await restJson(apiReaderB, '/api/artifacts')
    assert.equal(listB.status, 200)
    assert.ok((listB.body.artifacts as Array<{ id: string }>).some((a) => a.id === restB.id))
    assert.equal((listB.body.artifacts as Array<{ id: string }>).some((a) => a.id === restA.id), false)
    assert.equal(listB.body.stats.totalArtifacts, 1)
    assert.equal(listB.body.stats.totalBytesStored, restB.totalBytes)
    const foreignGetA = await restJson(apiReaderA, `/api/artifacts/${restB.id}`)
    assert.equal(foreignGetA.status, 404)
    assert.equal(foreignGetA.body.artifact, undefined)
    const foreignGetB = await restJson(apiReaderB, `/api/artifacts/${restA.id}`)
    assert.equal(foreignGetB.status, 404)
    assert.equal(foreignGetB.body.artifact, undefined)
    const foreignGrepA = await restJson(apiReaderA, `/api/artifacts/${restB.id}/grep`, {
      method: 'POST',
      body: { pattern: 'LINE_111', regex: false },
    })
    assert.equal(foreignGrepA.status, 404)
    assert.equal(foreignGrepA.body.artifact, undefined)
    const foreignGrepB = await restJson(apiReaderB, `/api/artifacts/${restA.id}/grep`, {
      method: 'POST',
      body: { pattern: 'LINE_111', regex: false },
    })
    assert.equal(foreignGrepB.status, 404)
    assert.equal(foreignGrepB.body.artifact, undefined)
    const ownGetA = await restJson(apiReaderA, `/api/artifacts/${restA.id}`)
    assert.equal(ownGetA.status, 200)
    assert.equal(ownGetA.body.artifact.id, restA.id)
    assert.ok(String(ownGetA.body.content).includes(NEEDLE))
    const ownGrepA = await restJson(apiReaderA, `/api/artifacts/${restA.id}/grep`, {
      method: 'POST',
      body: { pattern: NEEDLE, regex: false },
    })
    assert.equal(ownGrepA.status, 200)
    assert.equal(ownGrepA.body.artifact.id, restA.id)
    assert.ok(ownGrepA.body.totalMatches >= 1)
    const adminRestList = await restJson(adminToken, '/api/artifacts')
    assert.equal(adminRestList.status, 200)
    assert.ok((adminRestList.body.artifacts as Array<{ id: string }>).some((a) => a.id === restA.id))
    assert.ok((adminRestList.body.artifacts as Array<{ id: string }>).some((a) => a.id === restB.id))
    assert.ok(adminRestList.body.stats.totalArtifacts >= 2)
    assert.equal((await restJson(adminToken, `/api/artifacts/${restA.id}`)).status, 200)
    assert.equal((await restJson(adminToken, `/api/artifacts/${restB.id}`)).status, 200)
    assert.equal((await restJson(adminToken, `/api/artifacts/${restA.id}/grep`, { method: 'POST', body: { pattern: NEEDLE } })).status, 200)
    assert.equal((await restJson(apiReaderA, `/api/artifacts/${restB.id}`, { method: 'DELETE' })).status, 403)

    // R193 (L1 round 21): /api/runs/:id and /api/traces/:id also use the same
    // per-token artifact view; token B cannot see A's artifact in A's session.
    const runStore = new RunStore(join(home, 'runs.json'))
    const { run: runA } = await runStore.create({
      sessionId: 'r182-rest-a',
      tokenId: apiReaderADetails.tokenId,
      title: 'R193 artifact visibility',
      prompt: 'R193 run for artifact isolation',
    })
    const artifactIds = (value: unknown): string[] =>
      Array.isArray(value) ? value.map((item) => String((item as { id?: unknown }).id ?? '')) : []
    const runForA = await restJson(apiReaderA, `/api/runs/${runA.id}`)
    assert.equal(runForA.status, 200)
    assert.ok(artifactIds(runForA.body.artifacts).includes(restA.id), 'the run owner sees its artifact')
    assert.equal(artifactIds(runForA.body.artifacts).includes(restB.id), false)
    const runForB = await restJson(apiReaderB, `/api/runs/${runA.id}`)
    assert.equal(runForB.status, 404, 'a foreign token must not see the run')
    assert.equal(runForB.body.run, undefined)
    assert.equal(artifactIds(runForB.body.artifacts).includes(restA.id), false, 'a foreign token must not list run artifacts')
    assert.equal(artifactIds(runForB.body.artifacts).includes(restB.id), false)
    const runForAdmin = await restJson(adminToken, `/api/runs/${runA.id}`)
    assert.equal(runForAdmin.status, 200)
    assert.ok(artifactIds(runForAdmin.body.artifacts).includes(restA.id), 'the admin sees the run artifact')

    const traceList = await restJson(apiReaderA, '/api/traces?sessionId=r182-rest-a&limit=50')
    assert.equal(traceList.status, 200)
    const traceA = (traceList.body.events as Array<{ id?: string; sessionId?: string }>).find(
      (event) => event.sessionId === 'r182-rest-a' && typeof event.id === 'string',
    )
    assert.ok(traceA?.id, 'the fs_read call must leave a trace in the session')
    const traceForA = await restJson(apiReaderA, `/api/traces/${traceA.id}`)
    assert.equal(traceForA.status, 200)
    assert.ok(artifactIds(traceForA.body.sessionArtifacts).includes(restA.id), 'the trace owner sees its artifact')
    assert.equal(artifactIds(traceForA.body.sessionArtifacts).includes(restB.id), false)
    const traceForB = await restJson(apiReaderB, `/api/traces/${traceA.id}`)
    assert.equal(traceForB.status, 404, 'a foreign token must not see the trace')
    assert.equal(traceForB.body.event, undefined)
    assert.equal(artifactIds(traceForB.body.sessionArtifacts).includes(restA.id), false, 'a foreign token must not list trace artifacts')
    assert.equal(artifactIds(traceForB.body.sessionArtifacts).includes(restB.id), false)
    const traceForAdmin = await restJson(adminToken, `/api/traces/${traceA.id}`)
    assert.equal(traceForAdmin.status, 200)
    assert.ok(artifactIds(traceForAdmin.body.sessionArtifacts).includes(restA.id), 'the admin sees the trace artifact')

    // R194 (L2 round 21): trace/run ownership filters every traces:read route.
    // Token B cannot see A's run/trace or legacy writes; admin sees all.
    const legacySession = 'r194-legacy-session'
    const { run: legacyRun } = await runStore.create({
      sessionId: legacySession,
      title: 'R194 legacy run',
      prompt: 'Legacy run without owner token',
    })
    const legacyTraceStore = new TraceStore(join(home, 'traces'))
    const legacyTrace = legacyTraceStore.record({
      sessionId: legacySession,
      agent: 'legacy-agent',
      kind: 'tool',
      tool: 'memory_list',
      status: 'ok',
      outputChars: 12,
      tokens: 3,
    })
    await legacyTraceStore.waitForPending()

    // R199 (F1 step 1): two tokens own cost traces; legacy events stay unattributed.
    legacyTraceStore.record({
      sessionId: 'r199-cost-a',
      agent: 'reader-a',
      kind: 'tool',
      tool: 'fs_read',
      status: 'ok',
      outputChars: 380,
      tokens: 100,
      resultTokens: 95,
      profile: 'full',
      tokenId: apiReaderADetails.tokenId,
    })
    legacyTraceStore.record({
      sessionId: 'r199-cost-b',
      agent: 'reader-b',
      kind: 'tool',
      tool: 'task_list',
      status: 'ok',
      outputChars: 1200,
      tokens: 300,
      resultTokens: 290,
      profile: 'full',
      tokenId: apiReaderBDetails.tokenId,
    })
    await legacyTraceStore.waitForPending()

    const runListB = await restJson(apiReaderB, '/api/runs')
    assert.equal(runListB.status, 200)
    const runIdsB = (runListB.body.runs as Array<{ id: string }>).map((run) => run.id)
    assert.equal(runIdsB.includes(runA.id), false, 'token B must not see token A run in /api/runs')
    assert.equal(runIdsB.includes(legacyRun.id), false, 'legacy run without tokenId is admin-only')
    const runListA = await restJson(apiReaderA, '/api/runs')
    assert.equal(runListA.status, 200)
    const runIdsA = (runListA.body.runs as Array<{ id: string }>).map((run) => run.id)
    assert.equal(runIdsA.includes(runA.id), true, 'token A sees its own run')
    assert.equal(runIdsA.includes(legacyRun.id), false, 'token A must not see a legacy run')
    const runListAdmin = await restJson(adminToken, '/api/runs')
    assert.equal(runListAdmin.status, 200)
    const runIdsAdmin = (runListAdmin.body.runs as Array<{ id: string }>).map((run) => run.id)
    assert.equal(runIdsAdmin.includes(runA.id), true, 'admin sees token A run')
    assert.equal(runIdsAdmin.includes(legacyRun.id), true, 'admin sees the legacy run')
    assert.equal((await restJson(apiReaderA, `/api/runs/${legacyRun.id}`)).status, 404)
    assert.equal((await restJson(apiReaderB, `/api/runs/${legacyRun.id}`)).status, 404)
    assert.equal((await restJson(adminToken, `/api/runs/${legacyRun.id}`)).status, 200)

    const traceListA = await restJson(apiReaderA, '/api/traces?sessionId=r182-rest-a&limit=50')
    assert.equal(traceListA.status, 200)
    assert.ok((traceListA.body.events as Array<{ id?: string }>).some((event) => event.id === traceA.id), 'token A sees its own trace')
    assert.equal((traceListA.body.events as Array<{ id?: string }>).some((event) => event.id === legacyTrace.id), false)
    const traceListB = await restJson(apiReaderB, '/api/traces?sessionId=r182-rest-a&limit=50')
    assert.equal(traceListB.status, 200)
    assert.equal((traceListB.body.events as Array<{ id?: string }>).some((event) => event.id === traceA.id), false, 'token B must not see token A trace')
    const legacyTraceListA = await restJson(apiReaderA, `/api/traces?sessionId=${legacySession}&limit=50`)
    const legacyTraceListB = await restJson(apiReaderB, `/api/traces?sessionId=${legacySession}&limit=50`)
    const legacyTraceListAdmin = await restJson(adminToken, `/api/traces?sessionId=${legacySession}&limit=50`)
    assert.equal((legacyTraceListA.body.events as Array<{ id?: string }>).length, 0, 'token A must not see legacy trace')
    assert.equal((legacyTraceListB.body.events as Array<{ id?: string }>).length, 0, 'token B must not see legacy trace')
    assert.ok((legacyTraceListAdmin.body.events as Array<{ id?: string }>).some((event) => event.id === legacyTrace.id), 'admin sees the legacy trace')
    assert.equal((await restJson(apiReaderA, `/api/traces/${legacyTrace.id}`)).status, 404)
    assert.equal((await restJson(apiReaderB, `/api/traces/${legacyTrace.id}`)).status, 404)
    assert.equal((await restJson(adminToken, `/api/traces/${legacyTrace.id}`)).status, 200)

    const overviewB = await restJson(apiReaderB, '/api/overview')
    assert.equal(overviewB.status, 200)
    assert.equal((overviewB.body.recentRuns as Array<{ id: string }>).some((run) => run.id === runA.id), false, 'token B overview must not show A run')
    assert.equal((overviewB.body.recentRuns as Array<{ id: string }>).some((run) => run.id === legacyRun.id), false, 'token B overview must not show legacy run')
    assert.equal(JSON.stringify(overviewB.body).includes('r182-rest-a'), false, 'token B overview must not leak A session')
    const overviewA = await restJson(apiReaderA, '/api/overview')
    assert.equal(overviewA.status, 200)
    assert.ok((overviewA.body.recentRuns as Array<{ id: string }>).some((run) => run.id === runA.id), 'token A overview shows its run')
    assert.ok((overviewA.body.counts.traces.events as number) >= 1, 'token A own trace counter is at least one')
    assert.equal((overviewA.body.recentRuns as Array<{ id: string }>).some((run) => run.id === legacyRun.id), false)
    const overviewAdmin = await restJson(adminToken, '/api/overview')
    assert.equal(overviewAdmin.status, 200)
    assert.ok((overviewAdmin.body.recentRuns as Array<{ id: string }>).some((run) => run.id === runA.id), 'admin overview shows A run')
    assert.ok((overviewAdmin.body.recentRuns as Array<{ id: string }>).some((run) => run.id === legacyRun.id), 'admin overview shows legacy run')

    // Aggregates include older active runs beyond both the 20-row dashboard
    // window and the 200-row public list cap. Keep the fixture local to this test.
    const runFile = join(home, 'runs.json')
    const originalRuns = await readFile(runFile)
    try {
      const statuses = ['running', 'queued', 'awaiting_approval', 'cancelling']
      const retained = Array.from({ length: 205 }, (_, i) => ({
        ...runA, id: 'retained-' + i, sessionId: 'session-' + i,
        createdAt: new Date(i * 1000).toISOString(), status: statuses[i] ?? 'succeeded',
      }))
      const simulation = {
        ...runA, id: 'simulation', status: 'succeeded', sessionId: 'ses_swarm_123',
        title: '[Autonomous Swarm Wave #1]', finalOutput: 'Autonomiczny artefakt Wave #1',
        steps: [{ tool: 'orchestrator_sync' }, { tool: 'orchestrator_checkpoint_workstream' }],
      }
      await writeFile(runFile, JSON.stringify({ version: 1, runs: [...retained, legacyRun, simulation] }))
      const mine = await restJson(apiReaderA, '/api/overview')
      assert.equal(mine.status, 200)
      assert.equal(mine.body.counts.runs, 205)
      assert.equal(mine.body.counts.activeRuns, 4)
      assert.deepEqual(mine.body.recentRuns.map((r: { id: string }) => r.id),
        retained.slice(-6).reverse().map(r => r.id))
      const other = await restJson(apiReaderB, '/api/overview')
      assert.equal(other.body.counts.runs, 0)
      assert.equal(other.body.counts.activeRuns, 0)
      const operator = await restJson(adminToken, '/api/overview')
      assert.equal(operator.body.counts.runs, 206)
      assert.equal(operator.body.counts.activeRuns, 5)
      assert.equal((await runStore.list(300)).length, 200, 'public pagination remains bounded')
    } finally {
      await writeFile(runFile, originalRuns)
    }

    const costsB = await restJson(apiReaderB, '/api/costs')
    assert.equal(costsB.status, 200)
    assert.equal(JSON.stringify(costsB.body).includes('r182-rest-a'), false, 'token B costs must not include A session')
    const costsForeign = await restJson(apiReaderB, '/api/costs?sessionId=r182-rest-a')
    assert.equal(costsForeign.status, 200)
    assert.equal(costsForeign.body.session, null, 'token B cannot read A session usage through sessionId')
    const costsA = await restJson(apiReaderA, '/api/costs?sessionId=r182-rest-a')
    assert.equal(costsA.status, 200)
    assert.equal(costsA.body.session?.sessionId, 'r182-rest-a', 'token A sees its own session cost')
    const costsAdmin = await restJson(adminToken, '/api/costs?sessionId=r182-rest-a')
    assert.equal(costsAdmin.status, 200)
    assert.equal(costsAdmin.body.session?.sessionId, 'r182-rest-a', 'admin sees A session cost')

    // R199: admin sees both token rows plus unattributed legacy rows; each token
    // sees only its own row and never sees the legacy unattributed bucket.
    const costsAdminAll = await restJson(adminToken, '/api/costs')
    assert.equal(costsAdminAll.status, 200)
    assert.equal(costsAdminAll.body.report.byTokenScope, 'all', 'admin gets the operator breakdown')
    const adminTokenRows = costsAdminAll.body.report.byToken as Array<{
      key: string
      tokenId: string | null
      label?: string | null
      unattributed: boolean
      tokens: number
      calls: number
    }>
    const rowA = adminTokenRows.find((row) => row.key === apiReaderADetails.tokenId)
    const rowB = adminTokenRows.find((row) => row.key === apiReaderBDetails.tokenId)
    const rowLegacy = adminTokenRows.find((row) => row.key === 'unattributed')
    assert.ok(rowA, 'admin byToken includes token A')
    assert.ok(rowB, 'admin byToken includes token B')
    assert.ok(rowLegacy, 'admin byToken includes unattributed legacy events')
    assert.equal(rowA.unattributed, false)
    assert.equal(rowB.unattributed, false)
    assert.equal(rowLegacy.unattributed, true)
    assert.equal(rowLegacy.tokenId, null)
    assert.ok(rowA.tokens >= 100, `token A cost is counted, got ${rowA.tokens}`)
    assert.ok(rowB.tokens >= 300, `token B cost is counted, got ${rowB.tokens}`)
    assert.ok(rowLegacy.tokens >= 3, `legacy events are not assigned to a token, got ${rowLegacy.tokens}`)
    assert.equal(rowA.label, 'r182-reader-a', 'admin row carries the token label')
    assert.equal(rowB.label, 'r182-reader-b', 'admin row carries the token label')

    const costsOwnA = await restJson(apiReaderA, '/api/costs')
    assert.equal(costsOwnA.status, 200)
    assert.equal(costsOwnA.body.report.byTokenScope, 'own', 'token A gets its own scope')
    const rowsOwnA = costsOwnA.body.report.byToken as Array<{ key: string; tokenId: string | null; unattributed: boolean }>
    assert.equal(rowsOwnA.length, 1, 'token A sees one byToken row')
    assert.equal(rowsOwnA[0]!.key, apiReaderADetails.tokenId)
    assert.equal(rowsOwnA[0]!.unattributed, false)
    assert.equal(JSON.stringify(costsOwnA.body).includes(apiReaderBDetails.tokenId), false, 'token A must not see token B cost')
    assert.equal(rowsOwnA.some((row) => row.unattributed), false, 'token A must not see unattributed cost')

    const costsOwnB = await restJson(apiReaderB, '/api/costs')
    assert.equal(costsOwnB.status, 200)
    assert.equal(costsOwnB.body.report.byTokenScope, 'own')
    const rowsOwnB = costsOwnB.body.report.byToken as Array<{ key: string; unattributed: boolean }>
    assert.deepEqual(rowsOwnB.map((row) => row.key), [apiReaderBDetails.tokenId], 'token B sees only its own row')
    assert.equal(JSON.stringify(costsOwnB.body).includes(apiReaderADetails.tokenId), false, 'token B must not see token A cost')
    assert.equal(rowsOwnB.some((row) => row.unattributed), false, 'token B must not see unattributed cost')

    const costsAdminFilterA = await restJson(adminToken, `/api/costs?tokenId=${encodeURIComponent(apiReaderADetails.tokenId)}`)
    assert.equal(costsAdminFilterA.status, 200)
    const filteredRowsA = costsAdminFilterA.body.report.byToken as Array<{ key: string; tokens: number }>
    assert.deepEqual(filteredRowsA.map((row) => row.key), [apiReaderADetails.tokenId], 'admin tokenId filter narrows byToken')
    assert.ok(filteredRowsA[0]!.tokens >= 100)
    const costsAdminUnattributed = await restJson(adminToken, '/api/costs?tokenId=unattributed')
    assert.equal(costsAdminUnattributed.status, 200)
    assert.deepEqual(
      (costsAdminUnattributed.body.report.byToken as Array<{ key: string }>).map((row) => row.key),
      ['unattributed'],
      'admin can filter the unattributed legacy bucket',
    )
    const costsOwnAForeignFilter = await restJson(apiReaderA, `/api/costs?tokenId=${encodeURIComponent(apiReaderBDetails.tokenId)}`)
    assert.equal(costsOwnAForeignFilter.status, 200)
    assert.deepEqual(
      (costsOwnAForeignFilter.body.report.byToken as Array<{ key: string }>).map((row) => row.key),
      [apiReaderADetails.tokenId],
      'ordinary token cannot use tokenId to read another token cost',
    )

    // R199: the MCP tool applies the same access rule and admin filter.
    const savingsOwnA = await callTool(apiReaderA, 'profile=full&session=r199-cost-a', 'token_savings_report', { limit: 50 })
    assert.equal(savingsOwnA.result.isError, undefined, savingsOwnA.text)
    const savingsOwnAJson = JSON.parse(savingsOwnA.text) as {
      byTokenScope: string
      byToken: Array<{ key: string; unattributed: boolean }>
    }
    assert.equal(savingsOwnAJson.byTokenScope, 'own')
    assert.deepEqual(savingsOwnAJson.byToken.map((row) => row.key), [apiReaderADetails.tokenId], 'MCP token A sees only its own row')
    assert.equal(savingsOwnAJson.byToken.some((row) => row.unattributed), false)
    const savingsAdmin = await callTool(adminToken, 'profile=full&session=r199-cost-admin', 'token_savings_report', { limit: 50 })
    assert.equal(savingsAdmin.result.isError, undefined, savingsAdmin.text)
    const savingsAdminJson = JSON.parse(savingsAdmin.text) as {
      byTokenScope: string
      byToken: Array<{ key: string; unattributed: boolean; tokenId: string | null }>
    }
    assert.equal(savingsAdminJson.byTokenScope, 'all')
    assert.ok(savingsAdminJson.byToken.some((row) => row.key === apiReaderADetails.tokenId), 'MCP admin sees token A')
    assert.ok(savingsAdminJson.byToken.some((row) => row.key === apiReaderBDetails.tokenId), 'MCP admin sees token B')
    assert.ok(savingsAdminJson.byToken.some((row) => row.unattributed && row.tokenId === null), 'MCP admin sees unattributed')
    const savingsAdminLegacy = await callTool(adminToken, 'profile=full&session=r199-cost-admin', 'token_savings_report', {
      limit: 50,
      tokenId: 'unattributed',
    })
    assert.equal(savingsAdminLegacy.result.isError, undefined, savingsAdminLegacy.text)
    const savingsAdminLegacyJson = JSON.parse(savingsAdminLegacy.text) as { byToken: Array<{ key: string }> }
    assert.deepEqual(savingsAdminLegacyJson.byToken.map((row) => row.key), ['unattributed'], 'MCP admin can filter unattributed')

    const auditA = await restJson(apiReaderA, '/api/audit?range=day&session=r182-rest-a')
    assert.equal(auditA.status, 200)
    assert.ok((auditA.body.items as Array<{ id?: string }>).some((item) => item.id === traceA.id), 'token A audit includes its own trace')
    const auditB = await restJson(apiReaderB, '/api/audit?range=day&session=r182-rest-a')
    assert.equal(auditB.status, 200)
    assert.equal((auditB.body.items as Array<{ id?: string }>).some((item) => item.id === traceA.id), false, 'token B audit must not include A trace')
    assert.equal((auditB.body.items as Array<{ id?: string }>).some((item) => item.id === legacyTrace.id), false, 'token B audit must not include legacy trace')
    const auditAdmin = await restJson(adminToken, '/api/audit?range=day&session=r182-rest-a')
    assert.equal(auditAdmin.status, 200)
    assert.ok((auditAdmin.body.items as Array<{ id?: string }>).some((item) => item.id === traceA.id), 'admin audit includes A trace')

    const reflectionsB = await restJson(apiReaderB, '/api/reflections')
    assert.equal(reflectionsB.status, 403, 'ownerless reflections route is operator-only')
    const reflectionsAdmin = await restJson(adminToken, '/api/reflections')
    assert.equal(reflectionsAdmin.status, 200)
    const goalsB = await restJson(apiReaderB, '/api/goals')
    assert.equal(goalsB.status, 403, 'ownerless goals route is operator-only')
    const goalsAdmin = await restJson(adminToken, '/api/goals')
    assert.equal(goalsAdmin.status, 200)

    // R198 (L3 round 21): operator metadata routes reject a traces:read token
    // without the admin scope, while the admin token and operator session work.
    const operatorRoutes = [
      '/api/mcp/elevations',
      '/api/mcp/resilience',
      '/api/mcp/profiles',
      '/api/mcp/sessions',
      '/api/consents/oob',
      '/api/consents/oob?all=1&status=approved',
    ]
    for (const path of operatorRoutes) {
      for (const token of [apiReaderA, apiReaderB, readOnlyAdminToken]) {
        const denied = await restJson(token, path)
        assert.equal(denied.status, 403, `${path} must reject a traces:read token without admin`)
        assert.equal(denied.body.denial?.code, 'AUTH_SCOPE_REQUIRED', `${path} denial code`)
        assert.ok(
          Array.isArray(denied.body.denial?.requiredScopes) && denied.body.denial.requiredScopes.includes('admin'),
          `${path} denial names the admin scope`,
        )
        assert.ok(
          typeof denied.body.denial?.remediation?.hint === 'string' &&
            denied.body.denial.remediation.hint.includes('admin'),
          `${path} denial carries an admin hint`,
        )
        assert.ok(typeof denied.body.error === 'string' && denied.body.error.length > 0)
      }
      assert.equal((await restJson(adminToken, path)).status, 200, `${path} allows the admin token`)
      assert.equal((await restJson(sessionToken, path)).status, 200, `${path} allows the operator session`)
    }

    // R203 (L2 round 22): operator config and state routes reject a traces:read
    // token without the admin scope; the admin token and operator session work.
    const storageStatus = await restJson(adminToken, '/api/system/auto-update')
    assert.equal(storageStatus.status, 200)
    assert.ok(['ok', 'low', 'critical', 'unknown'].includes(storageStatus.body.storage.status))
    assert.deepEqual(Object.keys(storageStatus.body.storage).sort(), ['availableBytes', 'status', 'totalBytes'])
    const deniedStorage = await restJson(apiReaderA, '/api/system/auto-update')
    assert.equal(deniedStorage.status, 403)
    assert.equal(deniedStorage.body.storage, undefined)
    const operatorConfigRoutes = [
      '/api/policies',
      '/api/mcp-bridge/servers',
      '/api/automations',
      '/api/browser/sessions',
      '/api/inference/providers',
      '/api/mcp/guards',
      '/api/state-sync/status',
      '/api/mcp/fleet-overview',
    ]
    for (const path of operatorConfigRoutes) {
      for (const token of [apiReaderA, apiReaderB, readOnlyAdminToken]) {
        const denied = await restJson(token, path)
        assert.equal(denied.status, 403, `${path} must reject a traces:read token without admin`)
        assert.equal(denied.body.denial?.code, 'AUTH_SCOPE_REQUIRED', `${path} denial code`)
        assert.ok(
          Array.isArray(denied.body.denial?.requiredScopes) && denied.body.denial.requiredScopes.includes('admin'),
          `${path} denial names the admin scope`,
        )
        assert.ok(
          typeof denied.body.denial?.remediation?.hint === 'string' &&
            denied.body.denial.remediation.hint.includes('admin'),
          `${path} denial carries an admin hint`,
        )
        assert.ok(typeof denied.body.error === 'string' && denied.body.error.length > 0)
      }
      assert.equal((await restJson(adminToken, path)).status, 200, `${path} allows the admin token`)
      assert.equal((await restJson(sessionToken, path)).status, 200, `${path} allows the operator session`)
    }

    // R198: non-operator overview hides operator-only counts and metadata.
    const secretRes = await restJson(adminToken, '/api/secrets', {
      method: 'POST',
      body: { name: 'r198-operator-secret', value: 'r198-operator-secret-value' },
    })
    assert.equal(secretRes.status, 201)
    const operatorApproval = await stores.policies.createApprovalRequest({
      sessionId: 'r198-operator-session',
      agent: 'operator',
      tool: 'fs_write',
      args: { path: 'r198.txt', content: 'operator only' },
      riskLevel: 'high',
      reason: 'R198 operator approval',
    })
    const operatorTask = await stores.tasks.add({
      title: 'R198 operator task',
      note: 'operator only',
      agent: 'operator',
      sessionId: 'r198-operator-session',
    })
    const droppedTask = await stores.tasks.add({
      title: 'Archived by operator', status: 'dropped', sessionId: 'r198-operator-session',
    })
    const overviewBNonAdmin = await restJson(apiReaderB, '/api/overview')
    assert.equal(overviewBNonAdmin.status, 200)
    assert.equal(overviewBNonAdmin.body.counts.secrets, 0, 'non-admin overview hides the secret count')
    assert.equal(overviewBNonAdmin.body.counts.tokens, 0, 'non-admin overview hides the token count')
    assert.equal(overviewBNonAdmin.body.counts.sources, 0, 'non-admin overview hides the source count')
    assert.equal(overviewBNonAdmin.body.counts.evalSuites, 0, 'non-admin overview hides eval suites')
    assert.equal(overviewBNonAdmin.body.counts.evalPassRate, null, 'non-admin overview hides eval pass rate')
    assert.equal(overviewBNonAdmin.body.activeInferenceProvider, null, 'non-admin overview hides the inference provider')
    assert.equal(overviewBNonAdmin.body.endpoints.stdioSnippet, '', 'non-admin overview hides the stdio path')
    const pendingIdsB = (overviewBNonAdmin.body.pendingApprovals as Array<{ id: string }>).map((a) => a.id)
    assert.equal(pendingIdsB.includes(operatorApproval.id), false, 'non-admin overview hides foreign approvals')
    const openTaskIdsB = (overviewBNonAdmin.body.openTasks as Array<{ id: string }>).map((t) => t.id)
    assert.equal(openTaskIdsB.includes(operatorTask.id), false, 'non-admin overview hides foreign tasks')
    assert.equal(JSON.stringify(overviewBNonAdmin.body).includes('r198-operator'), false, 'non-admin overview leaks no operator session data')
    const overviewReadOnlyAdmin = await restJson(readOnlyAdminToken, '/api/overview')
    assert.equal(overviewReadOnlyAdmin.status, 200)
    assert.equal(overviewReadOnlyAdmin.body.counts.secrets, 0, 'admin role without admin scope hides the secret count')
    assert.equal(overviewReadOnlyAdmin.body.counts.tokens, 0, 'admin role without admin scope hides the token count')
    assert.equal(JSON.stringify(overviewReadOnlyAdmin.body).includes('r198-operator'), false, 'scope-less admin role overview leaks no operator data')
    const overviewAdminMeta = await restJson(adminToken, '/api/overview')
    assert.equal(overviewAdminMeta.status, 200)
    assert.equal(overviewAdminMeta.body.openTasks.some((task: { id: string }) => task.id === droppedTask.id),
      false, 'dropped tasks must not be shown as open')
    assert.ok((overviewAdminMeta.body.counts.secrets as number) >= 1, 'admin overview keeps the secret count')
    assert.ok((overviewAdminMeta.body.counts.tokens as number) >= 1, 'admin overview keeps the token count')
    assert.notEqual(overviewAdminMeta.body.endpoints.stdioSnippet, '', 'admin overview keeps the stdio snippet')
    assert.ok(
      (overviewAdminMeta.body.pendingApprovals as Array<{ id: string }>).some((a) => a.id === operatorApproval.id),
      'admin overview shows operator approvals',
    )
    assert.ok(
      (overviewAdminMeta.body.openTasks as Array<{ id: string }>).some((t) => t.id === operatorTask.id),
      'admin overview shows operator tasks',
    )

    // R202 (L1 round 22): global analytics routes require the admin scope.
    // Two tokens own distinct tool sequences; neither token can read the
    // aggregates, while the admin token and operator session see both.
    const r202SessionA = 'r202-agg-a'
    const r202SessionB = 'r202-agg-b'
    for (let step = 0; step < 3; step += 1) {
      for (const tool of ['fs_list', 'fs_grep']) {
        legacyTraceStore.record({
          sessionId: r202SessionA,
          agent: 'r202-reader-a',
          kind: 'tool',
          tool,
          status: 'ok',
          durationMs: 120,
          tokenId: apiReaderADetails.tokenId,
        })
      }
      for (const tool of ['git_status', 'git_diff']) {
        legacyTraceStore.record({
          sessionId: r202SessionB,
          agent: 'r202-reader-b',
          kind: 'tool',
          tool,
          status: 'ok',
          durationMs: 120,
          tokenId: apiReaderBDetails.tokenId,
        })
      }
    }
    await legacyTraceStore.waitForPending()
    const { run: runB } = await runStore.create({
      sessionId: r202SessionB,
      tokenId: apiReaderBDetails.tokenId,
      title: 'R202 aggregate run B',
      prompt: 'R202 aggregate isolation run for token B',
    })
    const aggregateRoutes = [
      '/api/pattern-analyzer',
      '/api/roi/business-case',
      '/api/product/metrics',
      '/api/skill-matrix',
      '/api/usage-learning',
    ]
    for (const path of aggregateRoutes) {
      for (const token of [apiReaderA, apiReaderB, readOnlyAdminToken]) {
        const denied = await restJson(token, path)
        assert.equal(denied.status, 403, `${path} must reject a traces:read token without admin`)
        assert.equal(denied.body.denial?.code, 'AUTH_SCOPE_REQUIRED', `${path} denial code`)
        assert.ok(
          Array.isArray(denied.body.denial?.requiredScopes) && denied.body.denial.requiredScopes.includes('admin'),
          `${path} denial names the admin scope`,
        )
        assert.ok(
          typeof denied.body.denial?.remediation?.hint === 'string' &&
            denied.body.denial.remediation.hint.includes('admin'),
          `${path} denial carries an admin hint`,
        )
        assert.ok(typeof denied.body.error === 'string' && denied.body.error.length > 0)
        assert.equal(JSON.stringify(denied.body).includes(r202SessionA), false, `${path} leaks token A session`)
        assert.equal(JSON.stringify(denied.body).includes(r202SessionB), false, `${path} leaks token B session`)
      }
      assert.equal((await restJson(adminToken, path)).status, 200, `${path} allows the admin token`)
      assert.equal((await restJson(sessionToken, path)).status, 200, `${path} allows the operator session`)
    }
    const patternAdmin = await restJson(adminToken, '/api/pattern-analyzer')
    assert.equal(patternAdmin.status, 200)
    const patternSessions = (
      patternAdmin.body.patterns as Array<{ affectedSessionIds?: string[] }>
    ).flatMap((pattern) => pattern.affectedSessionIds ?? [])
    assert.ok(patternSessions.includes(r202SessionA), 'admin pattern report sees token A session')
    assert.ok(patternSessions.includes(r202SessionB), 'admin pattern report sees token B session')
    const runsAdminAfter = await restJson(adminToken, '/api/runs')
    assert.equal(runsAdminAfter.status, 200)
    assert.ok(
      (runsAdminAfter.body.runs as Array<{ id: string }>).some((run) => run.id === runB.id),
      'admin sees both token runs',
    )
    const roiAdmin = await restJson(adminToken, '/api/roi/business-case')
    assert.equal(roiAdmin.status, 200)
    assert.ok((roiAdmin.body.observedMetrics?.totalDojoRuns as number) >= 2, 'admin ROI report sees both runs')
    const productAdmin = await restJson(adminToken, '/api/product/metrics')
    assert.equal(productAdmin.status, 200)
    assert.ok((productAdmin.body.sources?.traces?.events as number) >= 12, 'admin product metrics counts traces')
    const matrixAdmin = await restJson(adminToken, '/api/skill-matrix')
    assert.equal(matrixAdmin.status, 200)
    assert.ok((matrixAdmin.body.summary?.totalAgents as number) >= 4, 'admin skill matrix report is complete')
    const usageAdmin = await restJson(adminToken, '/api/usage-learning')
    assert.equal(usageAdmin.status, 200)
    assert.equal(usageAdmin.body.ok, true, 'admin usage learning report is complete')

    // 5. A client that declares resources gets the same artifact envelope with
    // clientSupportsResources:true and no old-client fallback.
    const modern = await callTool(agentAToken, 'profile=full&session=r86-modern&maxOutputChars=1000', 'fs_read', {
      path: 'big.txt',
    }, { capabilities: { resources: {} } })
    const modernEnv = envelopeOf(modern)
    assert.equal(modernEnv.clientSupportsResources, true)
    assert.equal(modernEnv.oldClientFallback, undefined)
    assert.equal(modernEnv.resourceUriComplete, resourceLinkOf(modern).uri)
    const modernResource = await rpc(agentAToken, 'profile=full&session=r86-modern', 'resources/read', {
      uri: resourceLinkOf(modern).uri,
    })
    assert.equal(modernResource.error, null)

    // 6. Complete mode: the whole result inline, explicit complete:true,
    // omittedBytes:0, and the resource_link is still present.
    const complete = await callTool(
      agentAToken,
      'profile=full&session=r86-complete&maxOutputChars=1000&largeResults=complete',
      'fs_read',
      { path: 'big.txt' },
    )
    assert.equal(complete.result.isError, undefined, complete.text)
    const completeEnv = envelopeOf(complete)
    assert.equal(completeEnv.complete, true)
    assert.equal(completeEnv.incomplete, false)
    assert.equal(completeEnv.omittedBytes, 0)
    assert.equal(completeEnv.returnedBytes, completeEnv.totalBytes)
    const completeLink = resourceLinkOf(complete)
    assert.equal(completeLink.uri, completeEnv.resourceUriComplete)
    assert.equal(completeLink.size, completeEnv.totalBytes)
    assert.match(completeEnv.message, /complete/i)
    assert.ok(complete.text.includes(NEEDLE), 'complete mode keeps the full result inline')
    assert.equal(complete.text.includes(RAW_SECRET), false, 'complete mode is redacted too')
    const completeResource = await rpc(agentAToken, 'profile=full&session=r86-complete', 'resources/read', {
      uri: completeLink.uri,
    })
    assert.equal(completeResource.error, null)

    // 7. Other tools that used to truncate silently: http_fetch and code_mode_exec.
    const local: Server = createServer((_req, res) => {
      res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8' })
      res.end(`HTTP_HEAD ${'z'.repeat(5000)} ${NEEDLE}_HTTP HTTP_TAIL`)
    })
    localServers.push(local)
    await new Promise<void>((done) => local.listen(0, '127.0.0.1', () => done()))
    const localAddress = local.address()
    if (!localAddress || typeof localAddress !== 'object') throw new Error('local server did not bind')
    const httpReply = await callTool(agentAToken, 'profile=full&session=r86-http&maxOutputChars=1000', 'http_request', {
      url: `http://127.0.0.1:${localAddress.port}/data`,
    })
    assert.equal(httpReply.error, null, JSON.stringify(httpReply.error))
    assert.equal(httpReply.result.isError, undefined, httpReply.text)
    const httpEnv = envelopeOf(httpReply)
    assert.equal(httpEnv.tool, 'http_request')
    assert.equal(httpEnv.spilledToArtifact, true)
    assert.equal(httpEnv.complete, false)
    assert.equal(httpEnv.truncated, undefined, 'http_request must not return a silent truncated preview')
    const httpLink = resourceLinkOf(httpReply)
    const httpResource = await rpc(agentAToken, 'profile=full&session=r86-http', 'resources/read', { uri: httpLink.uri })
    assert.equal(httpResource.error, null)
    assert.ok(String(httpResource.result.contents[0].text).includes(`${NEEDLE}_HTTP`))
    assert.ok(String(httpResource.result.contents[0].text).includes('HTTP_TAIL'))

    const codeReply = await callTool(
      adminToken,
      'profile=gateway&session=r86-code&maxOutputChars=1000',
      'code_mode_exec',
      { code: `return "CODE_HEAD " + "q".repeat(5000) + " ${NEEDLE}_CODE CODE_TAIL";` },
    )
    assert.equal(codeReply.result.isError, undefined, codeReply.text)
    const codeEnv = envelopeOf(codeReply)
    assert.equal(codeEnv.tool, 'code_mode_exec')
    assert.equal(codeEnv.spilledToArtifact, true)
    assert.equal(codeEnv.complete, false)
    assert.equal(codeReply.text.includes('"preview"'), false, 'code_mode_exec must not return the old preview object')
    const codeLink = resourceLinkOf(codeReply)
    const codeResource = await rpc(adminToken, 'profile=gateway&session=r86-code', 'resources/read', { uri: codeLink.uri })
    assert.equal(codeResource.error, null)
    assert.ok(String(codeResource.result.contents[0].text).includes(`${NEEDLE}_CODE`))

    // 8. No cross-caller artifact access: token B cannot read or list A's artifact.
    const foreignRead = await rpc(agentBToken, 'profile=full&session=r86-foreign', 'resources/read', { uri: link.uri })
    assert.ok(foreignRead.error || foreignRead.status >= 400, 'another token must not read the artifact')
    assert.equal(foreignRead.result?.contents, undefined)
    const foreignList = await callTool(agentBToken, 'profile=full&session=r86-foreign', 'artifact_list', { limit: 50 })
    assert.equal(foreignList.result.isError, undefined, foreignList.text)
    assert.equal(
      foreignList.text.includes(String(env.artifactId)),
      false,
      'another token must not list the artifact',
    )
    const foreignArtifact = await callTool(agentBToken, 'profile=full&session=r86-foreign', 'artifact_read', {
      artifactId: env.artifactId,
      limitLines: 5,
    })
    assert.equal(foreignArtifact.result.isError, true, 'another token must not read via artifact_read')
    // Operator (admin token / console endpoint) can read all.
    const operatorRead = await fetch(`${base}/api/mcp/resources/read`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({ uri: link.uri }),
    })
    assert.equal(operatorRead.status, 200)

    // R173 (L1): the console explorer reads artifacts as the calling token.
    // A narrow traces:read token cannot list or read another token's artifact;
    // the admin operator still sees every artifact.
    const readerToken = await mint('r173-traces-read', 'agent', ['traces:read'])
    const readerList = await fetch(`${base}/api/mcp/resources`, {
      headers: { Authorization: `Bearer ${readerToken}` },
    })
    assert.equal(readerList.status, 200)
    const readerListBody = (await readerList.json()) as {
      resources: Array<{ uri: string }>
      resourceTemplates: Array<{ uriTemplate: string }>
    }
    assert.equal(
      readerListBody.resources.some((r) => r.uri.includes(String(env.artifactId))),
      false,
      'a narrow token must not list another token artifact',
    )
    const readerBoard = await fetch(`${base}/api/mcp/resources/read`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${readerToken}` },
      body: JSON.stringify({ uri: 'agentenv://artifacts' }),
    })
    assert.equal(readerBoard.status, 200)
    const readerBoardBody = (await readerBoard.json()) as { contents: Array<{ text?: string }> }
    assert.equal(
      String(readerBoardBody.contents[0]?.text ?? '').includes(String(env.artifactId)),
      false,
      'the artifact board must hide another token artifact',
    )
    const readerRead = await fetch(`${base}/api/mcp/resources/read`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${readerToken}` },
      body: JSON.stringify({ uri: link.uri }),
    })
    assert.equal(readerRead.status, 404, 'a narrow token must not read another token artifact')
    const adminList = await fetch(`${base}/api/mcp/resources`, {
      headers: { Authorization: `Bearer ${adminToken}` },
    })
    assert.equal(adminList.status, 200)
    const adminListBody = (await adminList.json()) as { resources: Array<{ uri: string }> }
    assert.ok(
      adminListBody.resources.some((r) => r.uri.includes(String(env.artifactId))),
      'the admin operator still lists all artifacts',
    )

    // 9. No silent truncation metadata from the old artifact/preview paths:
    // no block with only `preview` and `truncated:true` without a resource_link.
    for (const reply of [big, modern, complete, httpReply, codeReply]) {
      const blocks = (reply.result.content ?? []) as Array<Record<string, any>>
      const text = blocks.find((block) => block.type === 'text')
      if (!text) continue
      const parsed = (() => {
        try {
          return JSON.parse(text.text) as Record<string, any>
        } catch {
          return null
        }
      })()
      if (parsed && parsed.preview !== undefined) {
        assert.ok(blocks.some((block) => block.type === 'resource_link'), 'a preview must carry a resource_link')
      }
      if (parsed && parsed.truncated === true) {
        assert.ok(blocks.some((block) => block.type === 'resource_link'), 'truncated must carry a resource_link')
      }
    }

    // 10. Artifact store housekeeping: TTL, per-artifact cap, total cap, safe name.
    const unitDir = join('/tmp', `large-results-artifacts-${Date.now()}-${Math.random().toString(16).slice(2)}`)
    try {
      let artifactNow = Date.now()
      const ttlStore = new ArtifactSpillStore(unitDir, { now: () => artifactNow, ttlMs: 30, maxArtifactBytes: 100, maxTotalBytes: 500, maxEntries: 10 })
      await ttlStore.init()
      const spilled = await ttlStore.spill({
        tool: 'unit',
        sessionId: 's',
        agent: 'a',
        ownerId: 'owner-a',
        argsPreview: '{}',
        content: 'one line\nsecond line',
        inlineCharsReturned: 10,
      })
      assert.match(spilled.artifact.id, /^art_[a-f0-9]{16}$/)
      assert.ok(spilled.artifact.expiresAt, 'artifact must carry expiresAt from the TTL')
      assert.equal((await ttlStore.list({ access: { ownerId: 'owner-a' } })).length, 1)
      assert.equal((await ttlStore.list({ access: { ownerId: 'owner-b' } })).length, 0)
      // Identical content from another owner is a distinct artifact.
      const other = await ttlStore.spill({
        tool: 'unit',
        sessionId: 's',
        agent: 'a',
        ownerId: 'owner-b',
        argsPreview: '{}',
        content: 'one line\nsecond line',
        inlineCharsReturned: 10,
      })
      assert.notEqual(other.artifact.id, spilled.artifact.id)
      assert.equal(await ttlStore.readFull(spilled.artifact.id, { ownerId: 'owner-b' }), null)
      artifactNow += 31
      assert.equal((await ttlStore.list({ access: { operator: true } })).length, 0, 'expired artifacts must be pruned')
      const remaining = (await readdir(unitDir)).filter((name) => name.startsWith('art_'))
      assert.equal(remaining.length, 0, 'expired artifact files must be removed')
      await assert.rejects(
        () =>
          ttlStore.spill({
            tool: 'unit',
            sessionId: 's',
            agent: 'a',
            argsPreview: '{}',
            content: 'x'.repeat(101),
            inlineCharsReturned: 10,
          }),
        (error: unknown) => error instanceof ArtifactTooLargeError && error.code === 'RESULT_TOO_LARGE',
      )
      const capStore = new ArtifactSpillStore(unitDir, { ttlMs: 60_000, maxArtifactBytes: 60, maxTotalBytes: 100, maxEntries: 10 })
      await capStore.init()
      const first = await capStore.spill({ tool: 'unit', sessionId: 's', agent: 'a', argsPreview: '{}', content: 'a'.repeat(50), inlineCharsReturned: 10 })
      const second = await capStore.spill({ tool: 'unit', sessionId: 's', agent: 'a', argsPreview: '{}', content: 'b'.repeat(50), inlineCharsReturned: 10 })
      assert.equal((await capStore.stats()).totalBytesStored <= 100, true)
      assert.ok(first.artifact.id && second.artifact.id)
      // After the total cap, the oldest is evicted; the new + recent stay within budget.
      const third = await capStore.spill({ tool: 'unit', sessionId: 's', agent: 'a', argsPreview: '{}', content: 'c'.repeat(50), inlineCharsReturned: 10 })
      const stats = await capStore.stats()
      assert.equal(stats.totalBytesStored <= 100, true, `total bytes ${stats.totalBytesStored} must fit the cap`)
      assert.ok(stats.totalArtifacts <= 2)
      assert.ok(third.artifact.id)
      // Regression: a single line longer than maxChars must still respect the cap.
      const longLineStore = new ArtifactSpillStore(unitDir, { ttlMs: 60_000, maxArtifactBytes: 20_000, maxTotalBytes: 40_000, maxEntries: 10 })
      await longLineStore.init()
      const longLine = await longLineStore.spill({
        tool: 'unit',
        sessionId: 's',
        agent: 'a',
        argsPreview: '{}',
        content: 'x'.repeat(5000),
        inlineCharsReturned: 0,
      })
      const clipped = await longLineStore.readLines(longLine.artifact.id, { maxChars: 500 })
      assert.ok(clipped)
      assert.ok(clipped.content.length <= 500, `maxChars=500 must cap a long first line, got ${clipped.content.length}`)
      assert.equal(clipped.returnedLines, 1, 'the long line still counts as returned')
    } finally {
      await rm(unitDir, { recursive: true, force: true })
    }

    // 10b. R450 / T175: read-once guard and compact head/tail mode.
    const r450Lines: string[] = []
    for (let i = 1; i <= 120; i += 1) {
      r450Lines.push(
        i === 58
          ? `R450 line ${i}: R450_NEEDLE_42 payload=${'x'.repeat(60)}`
          : `R450 line ${i}: payload=${'x'.repeat(60)}`,
      )
    }
    const r450Text = `${r450Lines.join('\n')}\n`
    const r450Path = join(workspace, 'r450.txt')
    await writeFile(r450Path, r450Text, 'utf8')
    const expectedSha = createHash('sha256').update(r450Text, 'utf8').digest('hex')
    const firstRead = await callTool(agentAToken, 'profile=full&session=r450-once', 'fs_read', { path: 'r450.txt' })
    assert.equal(firstRead.result.isError, undefined, firstRead.text)
    const firstJson = firstRead.result.structuredContent as Record<string, any>
    assert.equal(firstJson.content, r450Text)
    assert.equal(firstJson.sha256, expectedSha, 'fs_read must return the full-file SHA-256')
    assert.equal(firstJson.contentId, `sha256:${expectedSha}`)
    assert.equal(firstJson.unchanged, undefined, 'default read stays a full body')

    const secondRead = await callTool(agentAToken, 'profile=full&session=r450-once', 'fs_read', {
      path: 'r450.txt',
      sha256: firstJson.sha256,
    })
    assert.equal(secondRead.result.isError, undefined, secondRead.text)
    const secondJson = secondRead.result.structuredContent as Record<string, any>
    assert.equal(secondJson.unchanged, true, 'matching sha256 in the same session returns unchanged')
    assert.equal(secondJson.bodyOmitted, true)
    assert.equal(secondJson.content, undefined, 'unchanged read sends no body')
    assert.equal(secondJson.sha256, firstJson.sha256)
    assert.equal(secondJson.contentId, firstJson.contentId)
    assert.equal(secondRead.text.includes('R450 line 58'), false, 'unchanged read must not repeat file bytes')
    assert.ok(secondRead.text.length < firstRead.text.length / 5, 'unchanged note must be much smaller than the body')

    // The cache is per session: the same hash in another session does not skip the body.
    const otherSession = await callTool(agentAToken, 'profile=full&session=r450-other', 'fs_read', {
      path: 'r450.txt',
      sha256: firstJson.sha256,
    })
    const otherJson = otherSession.result.structuredContent as Record<string, any>
    assert.equal(otherJson.unchanged, undefined, 'another session must not reuse this session cache')
    assert.equal(otherJson.content, r450Text)

    // Honest check: change bytes, keep the same size and restore the old mtime.
    const beforeChange = await stat(r450Path)
    const modifiedText = r450Text.replace('R450_NEEDLE_42', 'R450_NEEDLE_99')
    assert.equal(Buffer.byteLength(modifiedText, 'utf8'), Buffer.byteLength(r450Text, 'utf8'))
    await writeFile(r450Path, modifiedText, 'utf8')
    await utimes(r450Path, beforeChange.atime, beforeChange.mtime)
    const changedRead = await callTool(agentAToken, 'profile=full&session=r450-once', 'fs_read', {
      path: 'r450.txt',
      sha256: firstJson.sha256,
    })
    const changedJson = changedRead.result.structuredContent as Record<string, any>
    assert.equal(changedJson.unchanged, undefined, 'hash check must catch a same-size mtime-restored change')
    assert.equal(changedJson.content, modifiedText)
    assert.notEqual(changedJson.sha256, firstJson.sha256)
    assert.ok(changedRead.text.includes('R450_NEEDLE_99'))

    const fullAgain = await callTool(agentAToken, 'profile=full&session=r450-once', 'fs_read', { path: 'r450.txt' })
    const fullAgainJson = fullAgain.result.structuredContent as Record<string, any>
    assert.equal(fullAgainJson.content, modifiedText, 'omitting sha256 still reads the full file')

    // Compact mode returns head/tail key lines and stores the complete file.
    const compactRead = await callTool(agentAToken, 'profile=full&session=r450-compact', 'fs_read', {
      path: 'r450.txt',
      compact: true,
    })
    assert.equal(compactRead.result.isError, undefined, compactRead.text)
    const compactJson = compactRead.result.structuredContent as Record<string, any>
    assert.equal(compactJson.compact, true)
    assert.equal(compactJson.sha256, createHash('sha256').update(modifiedText, 'utf8').digest('hex'))
    assert.ok(compactJson.content.includes('R450 line 1:'), 'compact mode keeps the head lines')
    assert.ok(compactJson.content.includes('R450 line 120:'), 'compact mode keeps the tail lines')
    assert.equal(compactJson.content.includes('R450_NEEDLE_99'), false, 'middle lines stay out of the compact preview')
    assert.ok(compactJson.omittedLines > 0)
    assert.match(String(compactJson.content), /lines omitted; full file available with artifact_read or artifact_grep/)
    assert.match(String(compactJson.artifactId), /^art_[a-f0-9]{16}$/)
    assert.equal(compactJson.artifactUri, `agentenv://artifacts/${compactJson.artifactId}`)
    assert.ok(String(compactJson.artifactRead).includes('artifact_read'))
    assert.ok(String(compactJson.artifactGrep).includes('artifact_grep'))

    const artifactRead = await callTool(agentAToken, 'profile=full&session=r450-compact', 'artifact_read', {
      artifactId: compactJson.artifactId,
      offsetLine: 1,
      limitLines: 500,
    })
    assert.equal(artifactRead.result.isError, undefined, artifactRead.text)
    const artifactReadJson = envelopeOf(artifactRead)
    assert.ok(String(artifactReadJson.content).includes('R450_NEEDLE_99'), 'artifact_read returns the complete original')
    assert.ok(String(artifactReadJson.content).includes('R450 line 120:'), 'artifact_read returns the last line')
    const artifactGrep = await callTool(agentAToken, 'profile=full&session=r450-compact', 'artifact_grep', {
      artifactId: compactJson.artifactId,
      pattern: 'R450_NEEDLE_99',
    })
    assert.equal(artifactGrep.result.isError, undefined, artifactGrep.text)
    const artifactGrepJson = envelopeOf(artifactGrep)
    assert.equal(artifactGrepJson.totalMatches, 1, 'artifact_grep finds the omitted middle line')
    assert.equal((artifactGrepJson.matches as Array<Record<string, any>>)[0]?.lineNumber, 58)

    const compactAgain = await callTool(agentAToken, 'profile=full&session=r450-compact', 'fs_read', {
      path: 'r450.txt',
      compact: true,
      sha256: compactJson.sha256,
    })
    const compactAgainJson = compactAgain.result.structuredContent as Record<string, any>
    assert.equal(compactAgainJson.unchanged, true, 'unchanged compact read returns no preview body')
    assert.equal(compactAgainJson.content, undefined)
    assert.equal(compactAgainJson.artifactId, compactJson.artifactId, 'unchanged compact read names the existing artifact')
    const fullFromCompact = await callTool(agentAToken, 'profile=full&session=r450-compact', 'fs_read', {
      path: 'r450.txt',
      sha256: compactJson.sha256,
    })
    const fullFromCompactJson = fullFromCompact.result.structuredContent as Record<string, any>
    assert.equal(fullFromCompactJson.unchanged, undefined, 'a full request after compact still gets the body')
    assert.equal(fullFromCompactJson.content, modifiedText)

    // 10c. R452 / T177: repo_pack returns a compact symbol skeleton, keeps the
    // full redacted contents in an artifact, applies ignore/bound rules honestly
    // and refuses paths outside the workspace.
    const repoDir = join(workspace, 'repo-pack-fixture')
    await mkdir(join(repoDir, 'src'), { recursive: true })
    await mkdir(join(repoDir, 'node_modules', 'pkg'), { recursive: true })
    await mkdir(join(repoDir, 'dist'), { recursive: true })
    await mkdir(join(repoDir, '.hidden'), { recursive: true })
    const repoSecret = 'sk-proj-R452SECRETABCDEFGHIJKLMNOPQRSTUV'
    const repoNeedle = 'R452_REPO_NEEDLE_42'
    const repoPadding = Array.from(
      { length: 120 },
      (_, index) => `  const step${index} = items.length * TAX_RATE + ${index}`,
    ).join('\n')
    const checkoutSource = [
      '/** Calculate the checkout total for a cart. */',
      'export interface Item {',
      '  sku: string',
      '  price: number',
      '}',
      'export const TAX_RATE = 0.2',
      '',
      '/** Add one line item to the cart and return the new total. */',
      'export function calculateTotal(items: Item[], tax = TAX_RATE): number {',
      `  const trace = '${repoNeedle}'`,
      repoPadding,
      '  return items.reduce((sum, item) => sum + item.price, 0) * (1 + tax)',
      '}',
      '',
      'export class Cart {',
      '  private items: Item[] = []',
      '  /** Append an item to this cart. */',
      '  add(item: Item): void {',
      '    this.items.push(item)',
      '  }',
      '}',
      `const leaked = '${repoSecret}'`,
      '',
    ].join('\n')
    const utilSource = [
      '"""Small Python helpers for the repo pack fixture."""',
      '',
      'def slugify(value: str) -> str:',
      '    """Turn a label into a URL slug."""',
      '    return value.strip().lower().replace(" ", "-")',
      '',
      'class Helper:',
      '    pass',
      '',
    ].join('\n')
    const readmeSource = '# Repo pack fixture\n\nSmall README used by R452.\n'
    await writeFile(join(repoDir, 'src', 'checkout.ts'), checkoutSource, 'utf8')
    await writeFile(join(repoDir, 'src', 'util.py'), utilSource, 'utf8')
    await writeFile(join(repoDir, 'README.md'), readmeSource, 'utf8')
    await writeFile(join(repoDir, 'node_modules', 'pkg', 'index.js'), 'export const ignoredDependency = 1\n', 'utf8')
    await writeFile(join(repoDir, 'dist', 'bundle.js'), 'export const ignoredBuild = 1\n', 'utf8')
    await writeFile(join(repoDir, '.hidden', 'secret.txt'), 'hidden file\n', 'utf8')
    const rawRepoChars = checkoutSource.length + utilSource.length + readmeSource.length
    const rawRepoBytes = Buffer.byteLength(checkoutSource) + Buffer.byteLength(utilSource) + Buffer.byteLength(readmeSource)
    const packed = await callTool(agentAToken, 'profile=full&session=r452-pack', 'repo_pack', { path: 'repo-pack-fixture' })
    assert.equal(packed.result.isError, undefined, packed.text)
    const packedJson = packed.result.structuredContent as Record<string, any>
    assert.equal(packedJson.scope, 'workspace')
    assert.equal(packedJson.fileCount, 3, 'three visible files are packed')
    assert.equal(packedJson.rawBytes, rawRepoBytes)
    assert.equal(packedJson.rawChars, rawRepoChars)
    assert.equal(packedJson.partial, false, 'normal ignored dirs and hidden files do not make the pack partial')
    const packedPaths = (packedJson.files as Array<{ path: string }>).map((file) => file.path)
    assert.deepEqual(packedPaths, [
      'repo-pack-fixture/README.md',
      'repo-pack-fixture/src/checkout.ts',
      'repo-pack-fixture/src/util.py',
    ].sort((a, b) => a.localeCompare(b)))
    assert.equal(JSON.stringify(packedJson.files).includes('node_modules'), false, 'node_modules is ignored')
    assert.equal(JSON.stringify(packedJson.files).includes('dist/bundle'), false, 'build output is ignored')
    assert.equal(JSON.stringify(packedJson.files).includes('.hidden'), false, 'hidden files are ignored')
    assert.ok((packedJson.ignored as Array<{ path: string; rule: string }>).some((item) => item.rule === 'node_modules'))
    assert.ok((packedJson.ignored as Array<{ path: string; rule: string }>).some((item) => item.rule === 'dist'))
    const checkoutFile = (packedJson.files as Array<Record<string, any>>).find((file) => file.path.endsWith('checkout.ts'))
    assert.ok(checkoutFile, 'checkout.ts is in the manifest')
    assert.equal(checkoutFile!.language, 'typescript')
    assert.ok((checkoutFile!.symbolCount as number) >= 5)
    const skeletonText = String(packedJson.skeleton)
    assert.ok(skeletonText.includes('calculateTotal'), 'skeleton text names exported symbols')
    assert.ok(skeletonText.includes('Item'), 'skeleton text names exported interfaces')
    assert.ok(skeletonText.includes('Cart'), 'skeleton text names exported classes')
    assert.ok(skeletonText.includes('add'), 'skeleton text names public methods')
    assert.match(skeletonText, /export function calculateTotal\(items: Item\[\], tax = TAX_RATE\): number/)
    assert.match(skeletonText, /Add one line item/)
    assert.ok(skeletonText.includes('slugify'), 'skeleton text covers Python')
    assert.ok((packedJson.skeletonChars as number) < (packedJson.rawChars as number), 'skeleton is smaller than raw concatenation')
    assert.ok(Buffer.byteLength(packed.text, 'utf8') < rawRepoChars, 'compact response is smaller than raw concatenation')
    assert.ok((packedJson.savedChars as number) > 0, 'savedChars is positive')
    assert.ok((packedJson.savedPct as number) > 0, 'savedPct is positive')
    assert.ok((packedJson.savedEstimatedTokens as number) > 0)
    assert.equal(packedJson.savedChars, packedJson.rawChars - packedJson.skeletonChars)
    assert.match(String(packedJson.artifactId), /^art_[a-f0-9]{16}$/)
    assert.equal(packedJson.artifactUri, `agentenv://artifacts/${packedJson.artifactId}`)
    assert.ok(String(packedJson.artifactRead).includes('artifact_read'))
    assert.ok(String(packedJson.artifactGrep).includes('artifact_grep'))
    assert.ok((packedJson.artifactBytes as number) > (packedJson.rawBytes as number), 'artifact keeps the complete redacted content plus skeleton')
    assert.equal(packed.text.includes(repoSecret), false, 'response must not leak the raw secret')
    assert.equal(packed.text.includes('sk-proj-R452SECRET'), false, 'response redacts secret-looking text')

    const packedArtifact = await callTool(agentAToken, 'profile=full&session=r452-pack', 'artifact_read', {
      artifactId: packedJson.artifactId,
      offsetLine: 1,
      limitLines: 500,
      maxChars: 48_000,
    })
    assert.equal(packedArtifact.result.isError, undefined, packedArtifact.text)
    const packedArtifactJson = envelopeOf(packedArtifact)
    assert.ok(String(packedArtifactJson.content).includes('## Symbol skeleton'), 'artifact starts with the full skeleton')
    assert.ok(String(packedArtifactJson.content).includes(repoNeedle), 'artifact keeps the full rendered content')
    assert.ok(String(packedArtifactJson.content).includes('slugify(value: str) -> str'), 'artifact skeleton covers Python')
    assert.equal(String(packedArtifactJson.content).includes(repoSecret), false, 'artifact redacts the raw secret')
    const packedGrep = await callTool(agentAToken, 'profile=full&session=r452-pack', 'artifact_grep', {
      artifactId: packedJson.artifactId,
      pattern: repoNeedle,
    })
    assert.equal(packedGrep.result.isError, undefined, packedGrep.text)
    const packedGrepJson = envelopeOf(packedGrep)
    assert.equal(packedGrepJson.totalMatches, 1, 'artifact_grep finds the needle in the saved full content')

    // Bounds: maxFiles and maxBytes skip files honestly and list what was skipped.
    const partialDir = join(workspace, 'repo-pack-partial')
    await mkdir(partialDir, { recursive: true })
    await writeFile(join(partialDir, 'binary.bin'), 'bin\0ary', 'utf8')
    await writeFile(join(partialDir, 'a.txt'), 'alpha\n', 'utf8')
    await writeFile(join(partialDir, 'b.txt'), 'beta\n', 'utf8')
    await writeFile(join(partialDir, 'c.txt'), 'gamma\n', 'utf8')
    const partialPack = await callTool(agentAToken, 'profile=full&session=r452-partial', 'repo_pack', {
      path: 'repo-pack-partial',
      maxFiles: 2,
    })
    assert.equal(partialPack.result.isError, undefined, partialPack.text)
    const partialJson = partialPack.result.structuredContent as Record<string, any>
    assert.equal(partialJson.partial, true, 'a bounded pack marks itself partial')
    assert.equal(partialJson.fileCount, 2)
    assert.ok((partialJson.boundsHit as string[]).includes('maxFiles'))
    assert.ok((partialJson.partialReasons as string[]).includes('maxFiles'))
    const partialSkipped = partialJson.skipped as Array<{ path: string; reason: string }>
    assert.ok(partialSkipped.some((item) => item.path.endsWith('c.txt') && item.reason === 'max-files'))
    assert.equal(partialJson.skippedCount, 2)
    const binaryPack = await callTool(agentAToken, 'profile=full&session=r452-binary', 'repo_pack', {
      path: 'repo-pack-partial',
      maxFiles: 10,
    })
    assert.equal(binaryPack.result.isError, undefined, binaryPack.text)
    const binaryJson = binaryPack.result.structuredContent as Record<string, any>
    assert.equal(binaryJson.fileCount, 3, 'binary files are skipped, not packed')
    assert.equal(binaryJson.partial, true, 'a skipped binary makes the pack partial')
    assert.ok((binaryJson.skipped as Array<{ path: string; reason: string }>).some((item) => item.path.endsWith('binary.bin') && item.reason === 'binary'))

    const bytesDir = join(workspace, 'repo-pack-bytes')
    await mkdir(bytesDir, { recursive: true })
    await writeFile(join(bytesDir, 'a.txt'), 'A'.repeat(700), 'utf8')
    await writeFile(join(bytesDir, 'b.txt'), 'B'.repeat(700), 'utf8')
    const bytesPack = await callTool(agentAToken, 'profile=full&session=r452-bytes', 'repo_pack', {
      path: 'repo-pack-bytes',
      maxBytes: 1000,
    })
    const bytesJson = bytesPack.result.structuredContent as Record<string, any>
    assert.equal(bytesJson.partial, true)
    assert.equal(bytesJson.fileCount, 1)
    assert.ok((bytesJson.boundsHit as string[]).includes('maxBytes'))
    assert.ok((bytesJson.skipped as Array<{ reason: string }>).some((item) => item.reason === 'max-bytes'))

    const outsidePack = await callTool(agentAToken, 'profile=full&session=r452-outside', 'repo_pack', { path: '../outside-pack' })
    assert.equal(outsidePack.result.isError, true, 'a path outside the workspace must fail')
    const outsideJson = envelopeOf(outsidePack)
    assert.equal(outsideJson.ok, false)
    assert.match(String(outsideJson.message), /escapes allowed root/i)
    assert.match(String(outsideJson.hint ?? ''), /relative path|allowed root/i)
    const missingPack = await callTool(agentAToken, 'profile=full&session=r452-missing', 'repo_pack', { path: 'does-not-exist-452' })
    assert.equal(missingPack.result.isError, true, 'a missing path must fail clearly')
    assert.match(String(envelopeOf(missingPack).message), /was not found/i)

    // Sandbox scope resolves under the sandbox root, not the workspace.
    await mkdir(join(home, 'sandbox', 'sandbox-pack'), { recursive: true })
    await writeFile(join(home, 'sandbox', 'sandbox-pack', 'note.ts'), 'export function sandboxNote(): string { return "ok" }\n', 'utf8')
    const sandboxPack = await callTool(agentAToken, 'profile=full&session=r452-sandbox', 'repo_pack', {
      path: 'sandbox-pack',
      scope: 'sandbox',
    })
    assert.equal(sandboxPack.result.isError, undefined, sandboxPack.text)
    const sandboxJson = sandboxPack.result.structuredContent as Record<string, any>
    assert.equal(sandboxJson.scope, 'sandbox')
    assert.equal(sandboxJson.fileCount, 1)
    assert.ok(String(sandboxJson.skeleton).includes('sandboxNote'))

    // 10d. R457 / T182: eval_judge records an advisory model-graded rubric
    // receipt, stays off without a configured provider, rejects over-limit
    // input before spending tokens, and lists deterministic evidence for the
    // same output.
    const noProviderJudge = await callTool(
      agentAToken,
      'profile=full&session=r457-no-provider',
      'eval_judge',
      {
        rubric: 'The draft must answer the question in one sentence. [2 points]',
        draft: 'The answer is forty-two.',
      },
    )
    assert.equal(noProviderJudge.result.isError, true, 'eval_judge must be off when no provider is configured')
    const noProviderJson = envelopeOf(noProviderJudge)
    assert.equal(noProviderJson.code, 'EVAL_JUDGE_NO_PROVIDER')
    assert.match(String(noProviderJson.message), /no inference provider/i)
    assert.match(String(noProviderJson.message), /ai_provider_list|Settings > Secrets|secret_set/i)
    assert.equal('score' in noProviderJson, false, 'the off path must not invent a score')
    const noJudgeLedger = await callTool(agentAToken, 'profile=full&session=r457-no-ledger', 'outcome_query', {
      source: 'eval_judge',
      includeTrend: false,
    })
    assert.equal((noJudgeLedger.result.structuredContent as Record<string, any>).total, 0)

    let judgeRequests = 0
    const judgeBodies: Record<string, any>[] = []
    const judgeMock = createServer((req: any, res: any) => {
      let body = ''
      req.on('data', (chunk: any) => {
        body += chunk
      })
      req.on('end', () => {
        judgeRequests += 1
        try {
          judgeBodies.push(JSON.parse(body) as Record<string, any>)
        } catch {
          // Ignore a malformed test request body; the assertions below catch it.
        }
        res.setHeader('Content-Type', 'application/json')
        res.end(
          JSON.stringify({
            choices: [
              {
                message: {
                  role: 'assistant',
                  content: JSON.stringify({
                    score: 86,
                    reasons: ['Names the required quote token and the rollback step.'],
                    evidence: ['The draft names R457_QUOTE_TOKEN and the rollback step.'],
                  }),
                },
                finish_reason: 'stop',
              },
            ],
            usage: { prompt_tokens: 321, completion_tokens: 57, total_tokens: 378 },
          }),
        )
      })
    })
    await new Promise<void>((done) => judgeMock.listen(0, '127.0.0.1', () => done()))
    localServers.push(judgeMock)
    const judgeMockPort = (judgeMock.address() as { port: number }).port
    const judgeProviderRes = await fetch(`${base}/api/inference/providers`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({
        presetId: 'nous',
        name: 'R457 Mock Judge',
        apiFormat: 'openai-compatible',
        baseUrl: `http://127.0.0.1:${judgeMockPort}/v1`,
        defaultModel: 'r457-mock-judge',
        apiKey: 'sk-r457-test-key-1234567890',
        setAsDefault: true,
        enabled: true,
      }),
    })
    assert.equal(judgeProviderRes.status, 201, 'the R457 mock judge provider must be saved through the operator API')

    const tooLongRubric = await callTool(agentAToken, 'profile=full&session=r457-rubric-limit', 'eval_judge', {
      rubric: 'r'.repeat(8_001),
      draft: 'The answer is forty-two.',
    })
    assert.equal(tooLongRubric.result.isError, true)
    const tooLongRubricJson = envelopeOf(tooLongRubric)
    assert.equal(tooLongRubricJson.code, 'EVAL_JUDGE_RUBRIC_TOO_LONG')
    assert.match(String(tooLongRubricJson.message), /8,?000/)
    const tooLongDraft = await callTool(agentAToken, 'profile=full&session=r457-draft-limit', 'eval_judge', {
      rubric: 'The draft must answer the question in one sentence. [2 points]',
      draft: 'd'.repeat(16_001),
    })
    assert.equal(tooLongDraft.result.isError, true)
    const tooLongDraftJson = envelopeOf(tooLongDraft)
    assert.equal(tooLongDraftJson.code, 'EVAL_JUDGE_DRAFT_TOO_LONG')
    assert.match(String(tooLongDraftJson.message), /16,?000/)
    const overBudget = await callTool(agentAToken, 'profile=full&session=r457-budget', 'eval_judge', {
      rubric: 'The draft must answer the question in one sentence. [2 points]',
      draft: 'detailed draft material '.repeat(80),
      tokenBudget: 256,
    })
    assert.equal(overBudget.result.isError, true)
    const overBudgetJson = envelopeOf(overBudget)
    assert.equal(overBudgetJson.code, 'EVAL_JUDGE_BUDGET_EXCEEDED')
    assert.match(String(overBudgetJson.message), /tokenBudget|token budget/i)
    assert.equal(judgeRequests, 0, 'over-limit requests must not call the provider')

    const judgeRubric = 'The output must name R457_QUOTE_TOKEN and the rollback step. [2 points]'
    const judgeDraft = 'The draft names R457_QUOTE_TOKEN and the rollback step. It also states the checks passed.'
    const judgeDraftHash = createHash('sha256').update(judgeDraft, 'utf8').digest('hex')
    const deterministicRecord = await callTool(
      agentAToken,
      'profile=full&session=r457-deterministic',
      'outcome_record',
      {
        outcome: 'success',
        source: 'test',
        kind: 'test_run',
        taskId: 'r457-task',
        note: 'R457 deterministic fixture',
        evidence: { outputHash: judgeDraftHash, runId: 'r457-run' },
      },
    )
    assert.equal(deterministicRecord.result.isError, undefined, deterministicRecord.text)

    const judged = await callTool(agentAToken, 'profile=full&session=r457-judge', 'eval_judge', {
      rubric: judgeRubric,
      draft: judgeDraft,
      taskId: 'r457-task',
      runId: 'r457-run',
      tokenBudget: 2_048,
    })
    assert.equal(judged.result.isError, undefined, judged.text)
    const judgedJson = judged.result.structuredContent as Record<string, any>
    assert.equal(judgedJson.ok, true)
    assert.equal(judgedJson.source, 'eval_judge')
    assert.equal(judgedJson.advisory, true)
    assert.equal(judgedJson.deterministicWins, true)
    assert.match(String(judgedJson.statement), /advisory/i)
    assert.match(String(judgedJson.statement), /deterministic evidence wins/i)
    assert.equal(judgedJson.receipt.source, 'eval_judge')
    assert.equal(judgedJson.receipt.advisory, true)
    assert.equal(judgedJson.receipt.judgeModel, 'r457-mock-judge')
    assert.equal(judgedJson.receipt.model, 'r457-mock-judge')
    assert.equal(judgedJson.judgeModel, 'r457-mock-judge')
    assert.equal(judgedJson.model, 'r457-mock-judge')
    assert.match(String(judgedJson.promptHash), /^[a-f0-9]{64}$/)
    assert.equal(judgedJson.promptHash, judgedJson.receipt.promptHash)
    assert.equal(judgedJson.promptHashAlgorithm, 'sha256')
    assert.equal(judgedJson.rubric, judgeRubric)
    assert.equal(judgedJson.receipt.rubric, judgeRubric)
    assert.equal(judgedJson.score, 86)
    assert.equal(judgedJson.receipt.score, 86)
    assert.deepEqual(judgedJson.reasons, ['Names the required quote token and the rollback step.'])
    assert.deepEqual(judgedJson.evidence, ['The draft names R457_QUOTE_TOKEN and the rollback step.'])
    assert.deepEqual(judgedJson.receipt.reasons, judgedJson.reasons)
    assert.deepEqual(judgedJson.receipt.evidence, judgedJson.evidence)
    assert.deepEqual(judgedJson.usage, { promptTokens: 321, completionTokens: 57, totalTokens: 378 })
    assert.equal(judgedJson.receipt.usage.totalTokens, 378)
    assert.equal(judgedJson.withinTokenBudget, true)
    assert.equal(judgedJson.receipt.tokenBudget, 2_048)
    assert.ok(judgedJson.receipt.maxOutputTokens > 0 && judgedJson.receipt.maxOutputTokens <= 2_048)
    assert.ok(judgedJson.outcomeId, 'the outcome id must be returned')
    assert.equal(judgedJson.stored, true)
    assert.equal(judgedJson.file, join(home, 'outcomes', 'outcomes.jsonl'))
    assert.equal(judgedJson.deterministicEvidence.advisoryOnly, true)
    assert.equal(judgedJson.deterministicEvidence.deterministicWins, true)
    assert.equal(judgedJson.deterministicEvidence.count, 1)
    assert.equal(judgedJson.deterministicEvidence.records[0].source, 'test')
    assert.equal(judgedJson.deterministicEvidence.records[0].kind, 'test_run')
    assert.match(String(judgedJson.deterministicEvidence.statement), /deterministic evidence wins/i)
    assert.equal(judged.text.includes('sk-r457-test-key'), false, 'the receipt must not echo the provider key')

    assert.equal(judgeRequests, 1, 'the successful judge call makes exactly one provider request')
    assert.equal(judgeBodies.length, 1, 'the mock judge must receive a request body')
    const judgeBody = judgeBodies[0]!
    const requestMessages = JSON.stringify(judgeBody.messages)
    assert.ok(requestMessages.includes('R457_QUOTE_TOKEN'), 'the judge prompt carries the draft')
    assert.ok(requestMessages.includes(judgeRubric), 'the judge prompt carries the rubric')
    assert.equal(judgeBody.max_tokens > 0 && judgeBody.max_tokens <= 2_048, true)
    assert.equal(judgeBody.response_format?.type, 'json_object')

    const judgeLedger = await callTool(agentAToken, 'profile=full&session=r457-ledger', 'outcome_query', {
      source: 'eval_judge',
      detail: 'full',
      includeTrend: false,
    })
    const judgeLedgerJson = judgeLedger.result.structuredContent as Record<string, any>
    assert.equal(judgeLedgerJson.total, 1)
    const judgeRecord = judgeLedgerJson.records[0]
    assert.equal(judgeRecord.id, judgedJson.outcomeId)
    assert.equal(judgeRecord.source, 'eval_judge')
    assert.equal(judgeRecord.kind, 'eval_judge')
    assert.equal(judgeRecord.outcome, 'unknown', 'an advisory judge score is not a deterministic pass or fail')
    assert.equal(judgeRecord.evidence.judgeModel, 'r457-mock-judge')
    assert.equal(judgeRecord.evidence.promptHash, judgedJson.promptHash)
    assert.equal(judgeRecord.evidence.rubric, judgeRubric)
    assert.equal(judgeRecord.evidence.score, 86)
    assert.deepEqual(judgeRecord.evidence.reasons, judgedJson.reasons)
    assert.deepEqual(judgeRecord.evidence.quotedEvidence, judgedJson.evidence)
    assert.deepEqual(judgeRecord.evidence.evidence, judgedJson.evidence)
    assert.equal(judgeRecord.evidence.advisory, true)
    assert.equal(judgeRecord.evidence.deterministicWins, true)
    assert.equal(judgeRecord.evidence.usage.totalTokens, 378)
    const rawOutcomes = await readFile(judgeLedgerJson.file, 'utf8')
    assert.equal(rawOutcomes.includes('sk-r457-test-key'), false, 'the ledger must not store the provider key')
    assert.ok(rawOutcomes.includes('R457_QUOTE_TOKEN'), 'the ledger keeps the rubric and quoted evidence')

    // 11. R180: a trace log larger than the read budget is read from the tail
    // and trimmed, not loaded whole. The catalog still answers 200 with the same
    // tool shape, and the provider can be saved, edited and made default.
    const tailDir = join('/tmp', `r180-trace-tail-${Date.now()}-${Math.random().toString(16).slice(2)}`)
    try {
      await mkdir(tailDir, { recursive: true })
      const tailFile = join(tailDir, 'events.jsonl')
      const lines: string[] = []
      for (let i = 0; i < 80; i += 1) {
        lines.push(
          JSON.stringify({
            id: `trc_tail_${i}`,
            ts: new Date(Date.UTC(2026, 0, 1, 0, 0, i)).toISOString(),
            sessionId: 's-tail',
            agent: 'a',
            kind: 'tool',
            tool: 'fs_read',
            status: 'ok',
            durationMs: 1,
            pad: 'y'.repeat(120),
          }),
        )
      }
      await writeFile(tailFile, `${lines.join('\n')}\n`, 'utf8')
      // Budget smaller than the file: the store must read the tail at a line boundary
      // and keep only the retention window (50 events), never the whole 80-line file.
      const tailStore = new TraceStore(tailDir, 50, { maxReadBytes: 1200 })
      const tailRead = await tailStore.read({ limit: 3 })
      assert.equal(tailRead.length, 3)
      assert.equal(tailRead[0]?.id, 'trc_tail_79', 'read returns the newest event first from the tail')
      assert.equal(tailRead[2]?.id, 'trc_tail_77')
      const trimmedRaw = await (await import('node:fs/promises')).readFile(tailFile, 'utf8')
      const trimmedCount = trimmedRaw.trim().split('\n').length
      assert.ok(trimmedCount <= 50, `tail read must trim the file to retention, got ${trimmedCount} events`)
      assert.ok(trimmedRaw.includes('trc_tail_79'), 'the newest events stay after trimming')
    } finally {
      await rm(tailDir, { recursive: true, force: true })
    }

    const bigTracePath = join(home, 'traces', 'events.jsonl')
    await mkdir(dirname(bigTracePath), { recursive: true })
    const synthetic: string[] = []
    const pad = 'x'.repeat(1500)
    for (let i = 0; i < 6000; i += 1) {
      synthetic.push(
        JSON.stringify({
          id: `trc_r180_${i}`,
          ts: new Date(Date.now() - 600_000 + i * 10).toISOString(),
          sessionId: `s-r180-${i % 20}`,
          agent: 'r180',
          kind: 'tool',
          tool: 'fs_read',
          status: 'ok',
          durationMs: 5,
          args: '{"path":"/x"}',
          outputChars: 1000,
          tokens: 250,
          meta: { pad },
        }),
      )
    }
    await writeFile(bigTracePath, `${synthetic.join('\n')}\n`, 'utf8')
    const bigTraceSize = (await (await import('node:fs/promises')).stat(bigTracePath)).size
    assert.ok(bigTraceSize > 8_000_000, 'the R180 trace log must exceed the 8 MB read budget')
    const catalogRes = await fetch(`${base}/api/tools/catalog`, {
      headers: { Authorization: `Bearer ${adminToken}` },
    })
    assert.equal(catalogRes.status, 200, 'the catalog must answer 200 with an oversized trace log')
    const catalogBody = (await catalogRes.json()) as {
      tools: Array<{ name: string; policy: { action: string; riskLevel: string }; stats: unknown }>
      groups: Array<{ group: string; tools: string[] }>
    }
    assert.equal(catalogBody.tools.length, 397, 'the catalog keeps all 397 tools')
    assert.equal(catalogBody.groups.length, 53, 'the catalog keeps all 53 groups')
    const sandbox = catalogBody.tools.find((tool) => tool.name === 'sandbox_exec')
    assert.equal(sandbox?.policy.action, 'require_approval', 'policies are still evaluated for every tool')
    assert.equal(sandbox?.policy.riskLevel, 'high')
    assert.ok(catalogBody.tools.find((tool) => tool.name === 'fs_read')?.stats, 'trace stats still attach')
    const trimmedTraceSize = (await (await import('node:fs/promises')).stat(bigTracePath)).size
    assert.ok(trimmedTraceSize < bigTraceSize, 'the oversized trace log is trimmed after the tail read')
    const trimmedTraceText = await (await import('node:fs/promises')).readFile(bigTracePath, 'utf8')
    assert.ok(trimmedTraceText.includes('trc_r180_5999'), 'the newest trace events survive the trim')

    const providerPayload = {
      presetId: 'openrouter',
      name: 'R180 OpenRouter',
      apiFormat: 'openai-compatible',
      baseUrl: 'https://openrouter.ai/api/v1',
      defaultModel: 'anthropic/claude-sonnet-4',
      secretName: 'r180-provider-key',
      apiKey: 'sk-r180-test-key-1234567890',
      envVarName: 'R180_API_KEY',
      setAsDefault: true,
    }
    const addRes = await fetch(`${base}/api/inference/providers`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify(providerPayload),
    })
    assert.equal(addRes.status, 201, 'the operator API must add a provider with a preset and key')
    const added = (await addRes.json()) as {
      provider: { id: string; configured: boolean; isDefault: boolean; credentialSource: string; defaultModel: string }
    }
    assert.equal(added.provider.configured, true)
    assert.equal(added.provider.credentialSource, 'secret_store')
    assert.equal(added.provider.isDefault, true)
    const patchRes = await fetch(`${base}/api/inference/providers/${added.provider.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({
        baseUrl: 'https://openrouter.ai/api/v1',
        defaultModel: 'openai/gpt-4.1',
        apiKey: 'sk-r180-updated-key-1234567890',
      }),
    })
    assert.equal(patchRes.status, 200, 'the operator API must edit model, baseUrl and key')
    const patched = (await patchRes.json()) as { provider: { defaultModel: string; configured: boolean } }
    assert.equal(patched.provider.defaultModel, 'openai/gpt-4.1')
    assert.equal(patched.provider.configured, true)
    const defaultRes = await fetch(`${base}/api/inference/providers/${added.provider.id}/default`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${adminToken}` },
    })
    assert.equal(defaultRes.status, 200, 'the operator API must set the default provider')
    const listRes = await fetch(`${base}/api/inference/providers`, {
      headers: { Authorization: `Bearer ${adminToken}` },
    })
    assert.equal(listRes.status, 200)
    const listBody = (await listRes.json()) as {
      defaultProviderId: string
      providers: Array<{ id: string; defaultModel: string }>
    }
    assert.equal(listBody.defaultProviderId, added.provider.id)
    assert.equal(listBody.providers.find((p) => p.id === added.provider.id)?.defaultModel, 'openai/gpt-4.1')
  } finally {
    for (const local of localServers) {
      await new Promise<void>((done) => local.close(() => done()))
    }
    await new Promise<void>((done) => server.close(() => done()))
    await stopBackground().catch(() => undefined)
    await rm(home, { recursive: true, force: true })
  }

  console.log('large-results.test.ts: ok')
}

main().catch((error) => {
  console.error('large-results.test.ts: failed', error)
  process.exit(1)
})
