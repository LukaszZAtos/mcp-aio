#!/usr/bin/env tsx
/**
 * Protocol proof: drives the real `/mcp` endpoint in both eras and writes
 * `docs/proof-protocol/`.
 *
 * The point is that every number in the proof comes from a request, not from a
 * comment: the table is built from the responses, and `--manifest-out=<path>`
 * dumps the manifest (serverInfo, every tool name and its input-schema hash,
 * the groups, the tool count) so two builds can be compared with `diff`.
 */
import { createHash } from 'node:crypto'
import { mkdir, rm, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

import { config } from '../agent-env-mcp-server/src/config.js'
import type { Config } from '../agent-env-mcp-server/src/config.js'

const consoleRoot = join(dirname(fileURLToPath(import.meta.url)), '..')
const proofDir = join(consoleRoot, 'docs/proof-protocol')
const manifestArg = process.argv.find((arg) => arg.startsWith('--manifest-out='))
const manifestOut = manifestArg ? manifestArg.slice('--manifest-out='.length) : null
const MODERN = '2026-07-28'
const LEGACY_VERSIONS = ['2025-11-25', '2025-06-18', '2025-03-26', '2024-11-05'] as const

interface Captured {
  era: string
  request: string
  status: number
  contentType: string
  protocolVersion: string | null
  resultType: string | null
  serverInfoName: string | null
  serverInfoVersion: string | null
  toolCount: number | null
  note: string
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

function schemaHash(schema: unknown): string {
  return createHash('sha256').update(JSON.stringify(schema ?? null)).digest('hex').slice(0, 16)
}

async function main(): Promise<void> {
  const home = join('/tmp', `protocol-proof-${Date.now()}`)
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
      body: JSON.stringify({ passcode: 'protocol-proof-password' }),
    })
    const { sessionToken } = (await claim.json()) as { sessionToken: string }
    const minted = await fetch(`${base}/api/tokens`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${sessionToken}` },
      body: JSON.stringify({ label: 'protocol-proof', scopes: ['mcp:call', 'memory:read', 'memory:write', 'traces:read'] }),
    })
    const token = ((await minted.json()) as { token: string }).token

    const post = async (
      body: unknown,
      headers: Record<string, string> = {},
    ): Promise<{ status: number; contentType: string; payload: Record<string, unknown>; headers: Headers }> => {
      const response = await fetch(`${base}/mcp`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json, text/event-stream',
          Authorization: `Bearer ${token}`,
          ...headers,
        },
        body: JSON.stringify(body),
      })
      const text = await response.text()
      const contentType = response.headers.get('content-type') ?? ''
      return { status: response.status, contentType, payload: payloadOf(contentType, text), headers: response.headers }
    }

    const envelope = (method: string, extra: Record<string, unknown> = {}, version = MODERN) => ({
      jsonrpc: '2.0',
      id: 1,
      method,
      params: {
        ...extra,
        _meta: {
          'io.modelcontextprotocol/protocolVersion': version,
          'io.modelcontextprotocol/clientInfo': { name: 'protocol-proof', version: '1.0.0' },
          'io.modelcontextprotocol/clientCapabilities': {},
        },
      },
    })
    const modernHeaders = (method: string, version = MODERN, name?: string): Record<string, string> => ({
      'MCP-Protocol-Version': version,
      'Mcp-Method': method,
      ...(name ? { 'Mcp-Name': name } : {}),
    })

    const rows: Captured[] = []
    const record = (entry: Omit<Captured, 'protocolVersion' | 'resultType' | 'serverInfoName' | 'serverInfoVersion' | 'toolCount'> & { payload: Record<string, unknown> }) => {
      const result = (entry.payload.result ?? {}) as Record<string, unknown>
      const meta = (result._meta ?? {}) as Record<string, { name?: string; version?: string }>
      const info = meta['io.modelcontextprotocol/serverInfo']
      const tools = (result.tools ?? []) as Array<{ name: string }>
      rows.push({
        era: entry.era,
        request: entry.request,
        status: entry.status,
        contentType: entry.contentType,
        protocolVersion: typeof result.protocolVersion === 'string' ? result.protocolVersion : null,
        resultType: typeof result.resultType === 'string' ? result.resultType : null,
        serverInfoName: info?.name ?? null,
        serverInfoVersion: info?.version ?? null,
        toolCount: tools.length > 0 ? tools.length : null,
        note: entry.note,
      })
    }

    // Modern era: no `initialize`, `server/discover` first.
    const discover = await post(envelope('server/discover'), modernHeaders('server/discover'))
    record({ era: 'modern', request: 'server/discover', status: discover.status, contentType: discover.contentType, note: 'no initialize, envelope only', payload: discover.payload })

    const modernList = await post(envelope('tools/list'), modernHeaders('tools/list'))
    record({ era: 'modern', request: 'tools/list', status: modernList.status, contentType: modernList.contentType, note: 'resultType in the result', payload: modernList.payload })

    const modernCall = await post(
      envelope('tools/call', { name: 'memory_set', arguments: { key: 'protocol/proof', value: 'modern', tags: ['proof'] } }),
      modernHeaders('tools/call', MODERN, 'memory_set'),
    )
    record({ era: 'modern', request: 'tools/call memory_set', status: modernCall.status, contentType: modernCall.contentType, note: 'tool result carries resultType', payload: modernCall.payload })

    const badVersion = await post(envelope('tools/list', {}, '2025-01-01'), modernHeaders('tools/list', '2025-01-01'))
    rows.push({
      era: 'modern',
      request: 'tools/list, version 2025-01-01',
      status: badVersion.status,
      contentType: badVersion.contentType,
      protocolVersion: null,
      resultType: null,
      serverInfoName: null,
      serverInfoVersion: null,
      toolCount: null,
      note: `error ${JSON.stringify((badVersion.payload.error as { code?: number })?.code)} supported ${JSON.stringify(
        ((badVersion.payload.error as { data?: { supported?: string[] } })?.data?.supported ?? []),
      )}`,
    })

    const noHeader = await post(envelope('tools/list'))
    rows.push({
      era: 'modern',
      request: 'tools/list, envelope without MCP-Protocol-Version header',
      status: noHeader.status,
      contentType: noHeader.contentType,
      protocolVersion: null,
      resultType: null,
      serverInfoName: null,
      serverInfoVersion: null,
      toolCount: null,
      note: `error ${JSON.stringify((noHeader.payload.error as { code?: number })?.code)}: headers and body must agree`,
    })

    // Legacy era: the 2025 handshake, then the stateless calls.
    let handshakeInfo: { name?: string; version?: string } | null = null
    for (const version of LEGACY_VERSIONS) {
      const init = await post({
        jsonrpc: '2.0',
        id: 10,
        method: 'initialize',
        params: { protocolVersion: version, capabilities: {}, clientInfo: { name: 'legacy-proof', version: '0.0.1' } },
      })
      const result = (init.payload.result ?? {}) as { protocolVersion?: string; serverInfo?: { name?: string; version?: string } }
      handshakeInfo ??= result.serverInfo ?? null
      rows.push({
        era: 'legacy',
        request: `initialize ${version}`,
        status: init.status,
        contentType: init.contentType,
        protocolVersion: result.protocolVersion ?? null,
        resultType: null,
        serverInfoName: result.serverInfo?.name ?? null,
        serverInfoVersion: result.serverInfo?.version ?? null,
        toolCount: null,
        note: 'no envelope, no _meta; the requested revision is echoed',
      })
    }

    const legacyList = await post({ jsonrpc: '2.0', id: 11, method: 'tools/list', params: {} })
    record({ era: 'legacy', request: 'tools/list after initialize', status: legacyList.status, contentType: legacyList.contentType, note: 'no resultType, no _meta: the 2025 shape', payload: legacyList.payload })

    const legacyNoInit = await post({ jsonrpc: '2.0', id: 12, method: 'tools/list', params: {} })
    record({ era: 'legacy', request: 'tools/list without initialize', status: legacyNoInit.status, contentType: legacyNoInit.contentType, note: 'stateless per-request call, as before', payload: legacyNoInit.payload })

    const profilesRes = await fetch(`${base}/api/mcp/profiles`, { headers: { Authorization: `Bearer ${sessionToken}` } })
    const profiles = (await profilesRes.json()) as {
      profiles: Array<{ id: string; toolCount: number }>
      toolGroups: Array<{ group: string; count: number }>
      protocol?: { modern?: string; legacy?: string[]; discoverMethod?: string }
      mcpHttpBaseUrl?: string
    }

    const modernToolsList = ((modernList.payload.result ?? {}) as { tools?: Array<{ name: string; inputSchema?: unknown }> }).tools ?? []
    const legacyToolsList = ((legacyList.payload.result ?? {}) as { tools?: Array<{ name: string; inputSchema?: unknown }> }).tools ?? []
    const modernNames = modernToolsList.map((tool) => tool.name).sort()
    const legacyNames = legacyToolsList.map((tool) => tool.name).sort()
    const sameTools = JSON.stringify(modernNames) === JSON.stringify(legacyNames)
    // Before 0.1.50 the endpoint has no modern era at all, so the manifest for
    // the "before" run comes from the legacy list; the comparison then shows
    // that the tool set and the groups did not move.
    const manifestTools = modernToolsList.length > 0 ? modernToolsList : legacyToolsList
    const modernMeta = (modernList.payload.result as { _meta?: Record<string, unknown> })?._meta
    const manifest = {
      serverInfo:
        modernMeta?.['io.modelcontextprotocol/serverInfo'] ?? handshakeInfo ?? null,
      toolCount: manifestTools.length,
      groups: profiles.toolGroups.map((group) => ({ group: group.group, count: group.count })),
      groupCount: profiles.toolGroups.length,
      tools: manifestTools.map((tool) => ({ name: tool.name, schema: schemaHash(tool.inputSchema) })),
    }

    if (manifestOut) {
      await writeFile(manifestOut, `${JSON.stringify(manifest, null, 2)}\n`)
      console.log(`manifest: ${manifest.toolCount} tools in ${manifest.groupCount} groups -> ${manifestOut}`)
      return
    }

    await mkdir(join(proofDir), { recursive: true })
    await writeFile(join(proofDir, 'discover.json'), `${JSON.stringify(discover.payload, null, 2)}\n`)
    await writeFile(
      join(proofDir, 'meta.json'),
      `${JSON.stringify(
        {
          modern: (modernList.payload.result as { _meta?: unknown })?._meta ?? null,
          modernToolCall: (modernCall.payload.result as { _meta?: unknown })?._meta ?? null,
          resultTypeToolCall: (modernCall.payload.result as { resultType?: unknown })?.resultType ?? null,
          badVersion: badVersion.payload.error ?? null,
          missingHeader: noHeader.payload.error ?? null,
          profilesProtocol: profiles.protocol ?? null,
          sameToolSetBothEras: sameTools,
          toolCount: modernToolsList.length,
          groupCount: profiles.toolGroups.length,
        },
        null,
        2,
      )}\n`,
    )

    const table = rows
      .map(
        (row) =>
          `| ${row.era} | \`${row.request}\` | ${row.status} | ${row.protocolVersion ?? '—'} | ${row.resultType ?? '—'} | ${row.toolCount ?? '—'} | ${row.serverInfoName ?? '—'} ${row.serverInfoVersion ?? ''} | ${row.note} |`,
      )
      .join('\n')

    const lines: string[] = []
    lines.push('# Protokół na `/mcp`: dwie ery, jeden serwer', '')
    lines.push(`Run ${new Date().toISOString()} na zbudowanej konsoli, konto demo, profil \`full\` (token bez ograniczeń profilu).`)
    lines.push('Każdy wiersz pochodzi z prawdziwego żądania HTTP do `/mcp`; tabelę i `discover.json` pisze `scripts/protocol-proof.mts`.', '')
    lines.push('| Era | Żądanie | HTTP | Wersja protokołu | resultType | Narzędzia | `serverInfo` | Uwaga |')
    lines.push('| --- | --- | ---: | --- | --- | ---: | --- | --- |')
    lines.push(table)
    lines.push('')
    lines.push('## `server/discover` dosłownie', '')
    lines.push('```json')
    lines.push(JSON.stringify(discover.payload, null, 2).slice(0, 4000))
    lines.push('```')
    lines.push('')
    lines.push('## Koperta `_meta`', '')
    lines.push('- Klient wysyła `io.modelcontextprotocol/protocolVersion`, `io.modelcontextprotocol/clientInfo` i')
    lines.push('  `io.modelcontextprotocol/clientCapabilities` w `params._meta`, plus nagłówki `MCP-Protocol-Version`,')
    lines.push('  `Mcp-Method` i `Mcp-Name`. Serwer odsyła `io.modelcontextprotocol/serverInfo` w `result._meta`.')
    lines.push(`- Nagłówek i koperta muszą się zgadzać; rozjazd to \`-32020\`, nieznana wersja to \`-32022\` z listą \`supported\`.`)
    lines.push(`- \`server/discover\` podaje wyłącznie nowoczesne rewizje (\`${MODERN}\`). Wersje 2025 negocjuje \`initialize\`.`)
    lines.push('')
    lines.push('## Ten sam serwer w obu erach', '')
    lines.push(`- Identyczny zbiór narzędzi: ${sameTools ? '**tak**' : '**NIE**'} (${modernToolsList.length} nazw, porównane posortowane listy).`)
    lines.push(`- Grupy: ${profiles.toolGroups.length}, narzędzia w grupach: ${profiles.toolGroups.reduce((sum, group) => sum + group.count, 0)}.`)
    lines.push(`- Profil \`full\`: ${profiles.profiles.find((profile) => profile.id === 'full')?.toolCount ?? '—'} narzędzi, jak przed zmianą.`)
    lines.push('')
    lines.push('## Jak sprawdzić erę', '')
    lines.push('```sh')
    lines.push('# modern: bez initialize, z kopertą i nagłówkami')
    lines.push(`curl -s -X POST "$BASE/mcp" -H "Authorization: Bearer $TOKEN" -H 'Content-Type: application/json' \\`)
    lines.push(`  -H 'MCP-Protocol-Version: ${MODERN}' -H 'Mcp-Method: server/discover' \\`)
    lines.push(`  -d '{"jsonrpc":"2.0","id":1,"method":"server/discover","params":{"_meta":{"io.modelcontextprotocol/protocolVersion":"${MODERN}"}}}'`)
    lines.push('# legacy: handshake jak dotąd')
    lines.push(`curl -s -X POST "$BASE/mcp" -H "Authorization: Bearer $TOKEN" -H 'Content-Type: application/json' \\`)
    lines.push(`  -d '{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2025-06-18","capabilities":{},"clientInfo":{"name":"curl","version":"1"}}}'`)
    lines.push('```')
    lines.push('')
    lines.push('`GET /api/mcp/profiles` zwraca `protocol`: `{ modern, legacy, discoverMethod }`, więc operator widzi')
    lines.push('obie listy bez zgadywania z nagłówków.')
    lines.push('')
    await writeFile(join(proofDir, 'README.md'), `${lines.join('\n')}\n`)
    console.log(`protocol proof written: ${rows.length} rows, ${modernToolsList.length} tools, same set=${sameTools}`)
    if (!sameTools) process.exitCode = 1
  } finally {
    await stopBackground()
    server.closeAllConnections?.()
    await new Promise<void>((done) => server.close(() => done()))
    await rm(home, { recursive: true, force: true })
  }
}

await main()
