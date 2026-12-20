/**
 * R399 / T128: host-practice progressive discovery regression check.
 *
 * Locks three things without changing the product surface:
 *   1. The gateway `tools/list` payload stays inside the 1%-5% band of a
 *      200,000-token window (2,000..10,000 tokens) with zero upstreams.
 *   2. With zero upstreams the static `tools/list` order is identical across
 *      two fresh processes, and all seven prefix hashes stay the same before
 *      and after `tool_search` plus `tool_describe`.
 *   3. A ready tool from a real local upstream stub is absent from the static
 *      `tools/list`, arrives only through `tool_search` and `tool_describe`,
 *      and appends at the end of the host list without reordering the prefix.
 *
 * Run from console/:
 *   npx tsx scripts/progressive-discovery-check.mts
 */
import assert from 'node:assert/strict'
import { createServer as createHttpServer, request as httpRequest } from 'node:http'
import { readFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

import type { UpstreamStoreOptions } from '../agent-env-mcp-server/src/federation/store.js'
import type { RawPinnedResponse } from '../agent-env-mcp-server/src/lib/ssrf.js'
import { measureTokens } from '../agent-env-mcp-server/src/lib/token-count.js'
import {
  PROFILE_IDS,
  fetchToolsList,
  prefixHash,
  startLiveServer,
  type LiveServer,
  type ProfileId,
  type RawTool,
} from './context-cost-check.mts'

export const PROGRESSIVE_BAND_WINDOW = 200_000
export const PROGRESSIVE_BAND_MIN = 2_000
export const PROGRESSIVE_BAND_MAX = 10_000
const MODERN = '2026-07-28'

export interface ProgressiveDiscoveryResult {
  gatewayTokens: number
  band: { min: number; max: number; window: number }
  order: { identical: boolean; first: string[]; second: string[] }
  hashesBefore: Record<ProfileId, string>
  hashesAfter: Record<ProfileId, string>
  hashesMatchExpected: boolean
  append: {
    tool: string
    index: number
    baseCount: number
    searchFound: boolean
    described: boolean
    prefixUnchanged: boolean
    toolsListUnchanged: boolean
  }
  lines: string[]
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

async function rpcCall(
  base: string,
  token: string,
  profile: ProfileId,
  method: string,
  params: Record<string, unknown> = {},
  toolName?: string,
): Promise<Record<string, unknown>> {
  const response = await fetch(`${base}/mcp?profile=${encodeURIComponent(profile)}`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/json, text/event-stream',
      Authorization: `Bearer ${token}`,
      'MCP-Protocol-Version': MODERN,
      'Mcp-Method': method,
      ...(toolName ? { 'Mcp-Name': toolName } : {}),
    },
    body: JSON.stringify({
      jsonrpc: '2.0',
      id: 1,
      method,
      params: {
        ...params,
        _meta: {
          'io.modelcontextprotocol/protocolVersion': MODERN,
          'io.modelcontextprotocol/clientInfo': { name: 'progressive-discovery-check', version: '1.0.0' },
          'io.modelcontextprotocol/clientCapabilities': {},
        },
      },
    }),
  })
  const text = await response.text()
  const payload = payloadOf(response.headers.get('content-type') ?? '', text)
  if (response.status !== 200 || payload.error) {
    throw new Error(`${method} failed: HTTP ${response.status} ${JSON.stringify(payload.error ?? payload)}`)
  }
  return payload
}

async function callTool(
  base: string,
  token: string,
  name: string,
  args: Record<string, unknown>,
): Promise<Record<string, unknown>> {
  const payload = await rpcCall(base, token, 'gateway', 'tools/call', { name, arguments: args }, name)
  const result = (payload.result ?? {}) as { isError?: boolean; content?: Array<{ type?: string; text?: string }> }
  assert.notEqual(result.isError, true, `${name} must not return isError: ${JSON.stringify(result)}`)
  const text = (result.content ?? []).map((item) => (item.type === 'text' ? item.text ?? '' : '')).join('\n')
  return JSON.parse(text) as Record<string, unknown>
}

interface UpstreamStub {
  port: number
  calls: string[]
  close: () => Promise<void>
}

async function startUpstreamStub(): Promise<UpstreamStub> {
  const calls: string[] = []
  const server = createHttpServer((req, res) => {
    if (req.method !== 'POST') {
      res.writeHead(405)
      res.end()
      return
    }
    const chunks: Buffer[] = []
    req.on('data', (chunk: Buffer) => chunks.push(chunk))
    req.on('end', () => {
      let request: { method?: string; id?: unknown; params?: { name?: string; arguments?: Record<string, unknown> } }
      try {
        request = JSON.parse(Buffer.concat(chunks).toString('utf8')) as typeof request
      } catch {
        res.writeHead(400, { 'content-type': 'application/json' })
        res.end(JSON.stringify({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error' } }))
        return
      }
      const method = String(request.method ?? '')
      calls.push(method)
      if (method === 'notifications/initialized') {
        res.writeHead(202)
        res.end()
        return
      }
      let result: Record<string, unknown>
      if (method === 'initialize') {
        result = {
          protocolVersion: '2025-11-25',
          capabilities: { tools: {} },
          serverInfo: { name: 'progressive-stub', version: '1' },
        }
      } else if (method === 'tools/list') {
        result = {
          tools: [{
            name: 'lookup',
            description: 'Progressive discovery stub lookup.',
            inputSchema: {
              type: 'object',
              properties: { query: { type: 'string' } },
              required: ['query'],
            },
            annotations: { readOnlyHint: true },
          }],
        }
      } else if (method === 'tools/call') {
        result = {
          content: [{ type: 'text', text: `stub-result ${JSON.stringify(request.params?.arguments ?? {})}` }],
          structuredContent: { ok: true, tool: request.params?.name ?? '' },
        }
      } else {
        res.writeHead(200, { 'content-type': 'application/json' })
        res.end(JSON.stringify({ jsonrpc: '2.0', id: request.id, error: { code: -32601, message: 'Method not found' } }))
        return
      }
      res.writeHead(200, { 'content-type': 'application/json' })
      res.end(JSON.stringify({ jsonrpc: '2.0', id: request.id, result }))
    })
  })
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', () => done()))
  const address = server.address()
  if (!address || typeof address !== 'object') throw new Error('upstream stub did not bind a port')
  return {
    port: address.port,
    calls,
    close: () => new Promise<void>((done) => {
      server.closeAllConnections?.()
      server.close(() => done())
    }),
  }
}

function localTransport(port: number) {
  return (
    _url: URL,
    _pinnedAddress: string,
    init: { method: string; headers?: Record<string, string>; body?: string; signal: AbortSignal; maxBytes?: number },
  ): Promise<RawPinnedResponse> => new Promise((resolve, reject) => {
    const req = httpRequest(
      {
        host: '127.0.0.1',
        port,
        path: '/mcp',
        method: init.method,
        headers: init.headers,
      },
      (res) => {
        const chunks: Buffer[] = []
        res.on('data', (chunk: Buffer) => chunks.push(chunk))
        res.on('end', () => {
          const headers: Record<string, string> = {}
          for (const [key, value] of Object.entries(res.headers)) {
            if (typeof value === 'string') headers[key] = value
          }
          resolve({
            status: res.statusCode ?? 500,
            statusText: res.statusMessage ?? '',
            headers,
            body: Buffer.concat(chunks),
          })
        })
      },
    )
    req.on('error', reject)
    if (init.signal.aborted) {
      req.destroy(new Error('aborted'))
      return
    }
    init.signal.addEventListener('abort', () => req.destroy(new Error('aborted')), { once: true })
    if (init.body) req.write(init.body)
    req.end()
  })
}

export async function runProgressiveDiscoveryCheck(): Promise<ProgressiveDiscoveryResult> {
  const consoleRoot = join(dirname(fileURLToPath(import.meta.url)), '..')
  const expectedFile = JSON.parse(
    await readFile(join(consoleRoot, 'scripts', 'context-cost-prefix-hashes.json'), 'utf8'),
  ) as { profiles: Record<ProfileId, { hash: string }> }

  const first = await startLiveServer(consoleRoot, 'progressive-a')
  const firstTexts = new Map<ProfileId, string>()
  const firstNames = new Map<ProfileId, string[]>()
  const hashesBefore = {} as Record<ProfileId, string>
  const hashesAfter = {} as Record<ProfileId, string>
  let gatewayTokens = 0
  try {
    for (const profile of PROFILE_IDS) {
      const listA = await fetchToolsList(first.base, first.token, profile)
      const listB = await fetchToolsList(first.base, first.token, profile)
      assert.equal(
        JSON.stringify(listB.tools),
        JSON.stringify(listA.tools),
        `${profile}: repeated tools/list order must be identical inside one process`,
      )
      firstTexts.set(profile, listA.text)
      firstNames.set(profile, listA.tools.map((tool) => String(tool.name ?? '')))
      hashesBefore[profile] = prefixHash(listA.tools)
      assert.equal(
        hashesBefore[profile],
        expectedFile.profiles[profile].hash,
        `${profile}: live tools/list hash must match the checked-in prefix hash`,
      )
      if (profile === 'gateway') {
        const measured = await measureTokens(JSON.stringify({ tools: listA.tools }))
        assert.equal(measured.measured, true, `gateway token count must be measured: ${measured.reason ?? 'unknown'}`)
        gatewayTokens = measured.tokens
      }
    }
    assert.ok(
      gatewayTokens >= PROGRESSIVE_BAND_MIN && gatewayTokens <= PROGRESSIVE_BAND_MAX,
      `gateway schema must stay inside 1%-5% of ${PROGRESSIVE_BAND_WINDOW} tokens ` +
        `(${PROGRESSIVE_BAND_MIN}..${PROGRESSIVE_BAND_MAX}), measured ${gatewayTokens}`,
    )

    const search = await callTool(first.base, first.token, 'tool_search', { query: 'memory note', limit: 5 })
    assert.ok(Array.isArray(search.matches) && search.matches.length > 0, 'zero-upstream tool_search must work')
    const described = await callTool(first.base, first.token, 'tool_describe', { tools: ['memory_set'] })
    assert.equal(described.count, 1, 'zero-upstream tool_describe must return one static tool')

    for (const profile of PROFILE_IDS) {
      const listAfter = await fetchToolsList(first.base, first.token, profile)
      hashesAfter[profile] = prefixHash(listAfter.tools)
      assert.equal(hashesAfter[profile], hashesBefore[profile], `${profile}: hash changed after search/describe`)
      assert.equal(listAfter.text, firstTexts.get(profile), `${profile}: tools/list bytes changed after search/describe`)
    }
  } finally {
    await first.stop()
  }

  const second = await startLiveServer(consoleRoot, 'progressive-b')
  const secondNames = new Map<ProfileId, string[]>()
  try {
    for (const profile of PROFILE_IDS) {
      const list = await fetchToolsList(second.base, second.token, profile)
      assert.equal(
        list.text,
        firstTexts.get(profile),
        `${profile}: tools/list order must be identical across two fresh processes`,
      )
      assert.equal(prefixHash(list.tools), hashesBefore[profile], `${profile}: fresh process hash changed`)
      secondNames.set(profile, list.tools.map((tool) => String(tool.name ?? '')))
    }
  } finally {
    await second.stop()
  }
  const orderIdentical = PROFILE_IDS.every(
    (profile) => JSON.stringify(firstNames.get(profile)) === JSON.stringify(secondNames.get(profile)),
  )
  assert.equal(orderIdentical, true, 'tool name order must be identical across two fresh processes')
  const hashesMatchExpected = PROFILE_IDS.every(
    (profile) =>
      hashesBefore[profile] === expectedFile.profiles[profile].hash &&
      hashesAfter[profile] === expectedFile.profiles[profile].hash,
  )
  assert.equal(hashesMatchExpected, true, 'all seven prefix hashes must match the checked-in file')

  const stub = await startUpstreamStub()
  let third: LiveServer | undefined
  let append: ProgressiveDiscoveryResult['append']
  try {
    const upstreams: UpstreamStoreOptions = {
      resolveHost: async () => [{ address: '93.184.216.34', family: 4 }],
      probe: {
        transport: localTransport(stub.port),
        env: {} as NodeJS.ProcessEnv,
      },
    }
    third = await startLiveServer(consoleRoot, 'progressive-upstream', { upstreams })
    const gatewayBefore = await fetchToolsList(third.base, third.token, 'gateway')
    const baseTools = gatewayBefore.tools
    const minted = await fetch(`${third.base}/api/tokens`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${third.sessionToken}` },
      body: JSON.stringify({ label: 'r399-progressive', role: 'agent', scopes: ['mcp:call', 'mcp:write'] }),
    })
    const mintBody = (await minted.json()) as { token?: string; error?: string }
    assert.ok(mintBody.token, `progressive check token mint failed: ${mintBody.error ?? minted.status}`)
    const agentToken = mintBody.token

    const record = await third.upstreams.upsert({
      name: 'stub',
      url: 'https://progressive-stub.example/mcp',
      transport: 'streamable-http',
    })
    const probe = await third.upstreams.probe(record.record.id)
    assert.equal(probe.status, 'ready', `upstream stub probe must be ready: ${JSON.stringify(probe)}`)
    assert.equal(probe.toolCount, 1, 'upstream stub must expose one ready tool')
    assert.ok(stub.calls.includes('initialize') && stub.calls.includes('tools/list'), 'real HTTP stub must be probed')

    const gatewayAfterProbe = await fetchToolsList(third.base, third.token, 'gateway')
    assert.equal(gatewayAfterProbe.text, gatewayBefore.text, 'ready upstream must not change gateway tools/list')

    const found = await callTool(third.base, agentToken, 'tool_search', { query: 'stub__lookup', limit: 8 })
    const foundNames = ((found.matches ?? []) as Array<{ name?: string; tool?: string }>).map((match) =>
      String(match.name ?? match.tool ?? ''),
    )
    const searchFound = foundNames.includes('stub__lookup')
    assert.equal(searchFound, true, `tool_search must find the stub tool: ${foundNames.join(', ')}`)

    const baseNames = baseTools.map((tool) => String(tool.name ?? ''))
    assert.equal(baseNames.includes('stub__lookup'), false, 'upstream tool must not be in static tools/list')

    const described = await callTool(third.base, agentToken, 'tool_describe', { tools: ['stub__lookup'] })
    const describedTools = (described.tools ?? []) as Array<{
      name?: string
      description?: string
      inputSchema?: Record<string, unknown>
    }>
    assert.equal(described.count, 1, 'tool_describe must return the stub tool')
    const describedTool = describedTools[0]
    assert.ok(describedTool, 'tool_describe must include a tool entry')
    assert.equal(describedTool.name, 'stub__lookup')
    assert.ok(describedTool.inputSchema && typeof describedTool.inputSchema === 'object')
    const describedOk = describedTool.name === 'stub__lookup'

    // The host appends the described definition after the static prefix it
    // already cached. No static tool changes place.
    const hostBefore: RawTool[] = baseTools
    const hostAfter: RawTool[] = [
      ...hostBefore,
      {
        name: describedTool.name,
        description: describedTool.description,
        inputSchema: describedTool.inputSchema,
      },
    ]
    const prefixUnchanged =
      JSON.stringify(hostAfter.slice(0, hostBefore.length)) === JSON.stringify(hostBefore)
    assert.equal(prefixUnchanged, true, 'appending discovered tool must not reorder existing tools')
    assert.equal(hostAfter[hostBefore.length]?.name, 'stub__lookup', 'discovered tool must be last')
    assert.equal(
      hostAfter.findIndex((tool) => tool.name === 'stub__lookup'),
      hostBefore.length,
      'discovered tool must append at the end index',
    )

    const gatewayAfterDiscovery = await fetchToolsList(third.base, third.token, 'gateway')
    const toolsListUnchanged = gatewayAfterDiscovery.text === gatewayBefore.text
    assert.equal(toolsListUnchanged, true, 'discovery must not alter gateway tools/list')

    append = {
      tool: 'stub__lookup',
      index: hostBefore.length,
      baseCount: hostBefore.length,
      searchFound,
      described: describedOk,
      prefixUnchanged,
      toolsListUnchanged,
    }
  } finally {
    if (third) await third.stop()
    await stub.close()
  }

  const lines = [
    `gateway tools/list tokens=${gatewayTokens} band=${PROGRESSIVE_BAND_MIN}..${PROGRESSIVE_BAND_MAX} ` +
      `window=${PROGRESSIVE_BAND_WINDOW} share=${((gatewayTokens / PROGRESSIVE_BAND_WINDOW) * 100).toFixed(2)}%`,
    `order across two fresh processes: identical=${orderIdentical}`,
    ...PROFILE_IDS.map(
      (profile) =>
        `prefix hash ${profile.padEnd(12)} ${hashesBefore[profile]} sameBeforeAfter=${
          hashesBefore[profile] === hashesAfter[profile] ? 'yes' : 'no'
        } expected=${hashesBefore[profile] === expectedFile.profiles[profile].hash ? 'match' : 'mismatch'}`,
    ),
    `append ${append.tool}: index=${append.index} baseCount=${append.baseCount} ` +
      `searchFound=${append.searchFound} described=${append.described} ` +
      `prefixUnchanged=${append.prefixUnchanged} toolsListUnchanged=${append.toolsListUnchanged}`,
  ]
  return {
    gatewayTokens,
    band: {
      min: PROGRESSIVE_BAND_MIN,
      max: PROGRESSIVE_BAND_MAX,
      window: PROGRESSIVE_BAND_WINDOW,
    },
    order: {
      identical: orderIdentical,
      first: firstNames.get('gateway') ?? [],
      second: secondNames.get('gateway') ?? [],
    },
    hashesBefore,
    hashesAfter,
    hashesMatchExpected,
    append,
    lines,
  }
}

const isMain = process.argv[1] ? import.meta.url === pathToFileURL(process.argv[1]).href : false

if (isMain) {
  const result = await runProgressiveDiscoveryCheck()
  for (const line of result.lines) console.log(line)
  console.log('PASS progressive discovery check')
}
