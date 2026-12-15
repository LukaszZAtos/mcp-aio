#!/usr/bin/env tsx
/**
 * R4 tool-surface snapshot: reads live `tools/list` for every client profile
 * and writes `docs/proof-agent-ux/tools-snapshot.json` (names, descriptions,
 * schemas, annotations, per-profile hash).
 *
 * Default mode is a check: any added, removed or changed tool prints a diff
 * and exits 1 with the exact command that updates the snapshot on purpose.
 *
 *   npx tsx scripts/agent-ux-snapshot.mts
 *   npx tsx scripts/agent-ux-snapshot.mts --write
 */
import { createHash } from 'node:crypto'
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

import { config } from '../agent-env-mcp-server/src/config.js'
import type { Config } from '../agent-env-mcp-server/src/config.js'

const consoleRoot = join(dirname(fileURLToPath(import.meta.url)), '..')
const snapshotPath = join(consoleRoot, 'docs/proof-agent-ux/tools-snapshot.json')
const writeMode = process.argv.includes('--write') || process.argv.includes('--update')
const MODERN = '2026-07-28'
const PROFILE_IDS = ['gateway', 'minimal', 'coding', 'orchestrator', 'research', 'ops', 'full'] as const

interface RawTool {
  name: string
  title?: string
  description?: string
  inputSchema?: Record<string, unknown>
  outputSchema?: Record<string, unknown>
  annotations?: Record<string, unknown>
  [key: string]: unknown
}

interface SnapshotTool {
  name: string
  title: string | null
  description: string | null
  inputSchema: Record<string, unknown> | null
  outputSchema: Record<string, unknown> | null
  annotations: Record<string, unknown> | null
}

interface SnapshotProfile {
  count: number
  hash: string
  tools: SnapshotTool[]
}

interface SnapshotFile {
  version: string
  note: string
  profiles: Record<string, SnapshotProfile>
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

function canonicalize(value: unknown): unknown {
  if (value === null || typeof value !== 'object') return value
  if (Array.isArray(value)) return value.map(canonicalize)
  const record = value as Record<string, unknown>
  const next: Record<string, unknown> = {}
  for (const key of Object.keys(record).sort()) next[key] = canonicalize(record[key])
  return next
}

function hashValue(value: unknown): string {
  return createHash('sha256').update(JSON.stringify(canonicalize(value))).digest('hex')
}

function normalizeTool(tool: RawTool): SnapshotTool {
  return {
    name: String(tool.name ?? ''),
    title: typeof tool.title === 'string' ? tool.title : null,
    description: typeof tool.description === 'string' ? tool.description : null,
    inputSchema:
      tool.inputSchema && typeof tool.inputSchema === 'object'
        ? (canonicalize(tool.inputSchema) as Record<string, unknown>)
        : null,
    outputSchema:
      tool.outputSchema && typeof tool.outputSchema === 'object'
        ? (canonicalize(tool.outputSchema) as Record<string, unknown>)
        : null,
    annotations:
      tool.annotations && typeof tool.annotations === 'object'
        ? (canonicalize(tool.annotations) as Record<string, unknown>)
        : null,
  }
}

async function collectProfiles(): Promise<Record<string, SnapshotProfile>> {
  const home = join('/tmp', `agent-ux-snapshot-${Date.now()}`)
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
      body: JSON.stringify({ passcode: 'agent-ux-snapshot-password' }),
    })
    if (!claim.ok) throw new Error(`auth claim failed: ${claim.status}`)
    const { sessionToken } = (await claim.json()) as { sessionToken: string }
    const minted = await fetch(`${base}/api/tokens`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${sessionToken}` },
      body: JSON.stringify({
        label: 'agent-ux-snapshot',
        role: 'admin',
        scopes: ['mcp:call', 'memory:read', 'memory:write', 'traces:read'],
      }),
    })
    const mintBody = (await minted.json()) as { token?: string; error?: string }
    if (!mintBody.token) throw new Error(`token mint failed: ${mintBody.error}`)
    const token = mintBody.token

    const listAll = async (profile: string): Promise<SnapshotTool[]> => {
      const tools: RawTool[] = []
      let cursor: string | undefined
      let pages = 0
      for (;;) {
        const response = await fetch(`${base}/mcp?profile=${encodeURIComponent(profile)}`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Accept: 'application/json, text/event-stream',
            Authorization: `Bearer ${token}`,
            'MCP-Protocol-Version': MODERN,
            'Mcp-Method': 'tools/list',
          },
          body: JSON.stringify({
            jsonrpc: '2.0',
            id: 1,
            method: 'tools/list',
            params: {
              ...(cursor ? { cursor } : {}),
              _meta: {
                'io.modelcontextprotocol/protocolVersion': MODERN,
                'io.modelcontextprotocol/clientInfo': { name: 'agent-ux-snapshot', version: '1.0.0' },
                'io.modelcontextprotocol/clientCapabilities': {},
              },
            },
          }),
        })
        const text = await response.text()
        const payload = payloadOf(response.headers.get('content-type') ?? '', text)
        const result = (payload.result ?? {}) as { tools?: RawTool[]; nextCursor?: string }
        const page = result.tools ?? []
        if (page.length === 0 && pages === 0) {
          const error = payload.error as { message?: string } | undefined
          throw new Error(`tools/list for profile ${profile} failed: ${error?.message ?? response.status}`)
        }
        tools.push(...page)
        pages += 1
        if (!result.nextCursor) break
        cursor = result.nextCursor
        if (pages > 20) throw new Error(`tools/list for profile ${profile} did not finish`)
      }
      return tools
        .map(normalizeTool)
        .sort((a, b) => a.name.localeCompare(b.name))
    }

    const profiles: Record<string, SnapshotProfile> = {}
    for (const profile of PROFILE_IDS) {
      const tools = await listAll(profile)
      profiles[profile] = {
        count: tools.length,
        hash: hashValue(tools),
        tools,
      }
      console.log(`SNAPSHOT ${profile.padEnd(12)} tools=${String(tools.length).padStart(3)} hash=${profiles[profile]!.hash.slice(0, 16)}`)
    }
    return profiles
  } finally {
    await stopBackground()
    server.closeAllConnections?.()
    await new Promise<void>((done) => server.close(() => done()))
    await rm(home, { recursive: true, force: true })
  }
}

function diffSnapshot(
  expected: SnapshotFile,
  current: SnapshotFile,
): { added: string[]; removed: string[]; changed: string[] } {
  const added: string[] = []
  const removed: string[] = []
  const changed: string[] = []
  for (const profile of PROFILE_IDS) {
    const before = expected.profiles[profile]?.tools ?? []
    const after = current.profiles[profile]?.tools ?? []
    const beforeMap = new Map(before.map((tool) => [tool.name, tool]))
    const afterMap = new Map(after.map((tool) => [tool.name, tool]))
    for (const tool of after) {
      if (!beforeMap.has(tool.name)) {
        added.push(`${profile}:${tool.name}`)
      } else if (JSON.stringify(canonicalize(beforeMap.get(tool.name))) !== JSON.stringify(canonicalize(tool))) {
        changed.push(`${profile}:${tool.name}`)
      }
    }
    for (const tool of before) {
      if (!afterMap.has(tool.name)) removed.push(`${profile}:${tool.name}`)
    }
  }
  return { added, removed, changed }
}

async function main(): Promise<void> {
  const consoleVersion = (JSON.parse(await readFile(join(consoleRoot, 'package.json'), 'utf8')) as { version: string }).version
  const profiles = await collectProfiles()
  const current: SnapshotFile = {
    version: consoleVersion,
    note: 'Generated by console/scripts/agent-ux-snapshot.mts. A PR that changes tools/list must run that script with --write on purpose.',
    profiles,
  }
  if (writeMode) {
    await mkdir(dirname(snapshotPath), { recursive: true })
    await writeFile(snapshotPath, `${JSON.stringify(current, null, 2)}\n`)
    console.log(`WROTE ${snapshotPath}`)
    return
  }

  let expected: SnapshotFile
  try {
    expected = JSON.parse(await readFile(snapshotPath, 'utf8')) as SnapshotFile
  } catch {
    console.error(`FAIL tools snapshot missing: ${snapshotPath}`)
    console.error('Run: npx tsx scripts/agent-ux-snapshot.mts --write')
    process.exit(1)
  }
  const diff = diffSnapshot(expected, current)
  const total = diff.added.length + diff.removed.length + diff.changed.length
  if (total > 0) {
    console.error(`FAIL tools snapshot differs: +${diff.added.length} -${diff.removed.length} ~${diff.changed.length}`)
    for (const item of diff.added.slice(0, 40)) console.error(`  + ${item}`)
    for (const item of diff.removed.slice(0, 40)) console.error(`  - ${item}`)
    for (const item of diff.changed.slice(0, 40)) console.error(`  ~ ${item}`)
    for (const profile of PROFILE_IDS) {
      const before = expected.profiles[profile]?.hash ?? 'none'
      const after = current.profiles[profile]?.hash ?? 'none'
      if (before !== after) {
        console.error(`  hash ${profile}: ${before.slice(0, 16)} -> ${after.slice(0, 16)}`)
      }
    }
    console.error('Update it on purpose with: npx tsx scripts/agent-ux-snapshot.mts --write')
    process.exit(1)
  }
  console.log(
    `PASS tools snapshot: ${PROFILE_IDS.length} profiles, ${PROFILE_IDS.reduce((sum, profile) => sum + (current.profiles[profile]?.count ?? 0), 0)} tool entries, hashes match`,
  )
}

main().catch((error) => {
  console.error(error)
  process.exit(1)
})
