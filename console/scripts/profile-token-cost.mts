#!/usr/bin/env tsx
/**
 * R447: profile `tools/list` token-cost report.
 *
 * Starts the real console app in-process on a local ephemeral port with a
 * temporary home, reads every page of `tools/list` for all 7 profiles, and
 * measures tools, pages, JSON chars, estimated tokens (`ceil(chars / 4)`) and
 * description chars. It writes the site-readable JSON artifact
 * `src/profile-token-cost.generated.json` and the Markdown report
 * `console/docs/profile-token-cost.md`.
 *
 * Offline: only a loopback port and a temporary home; no external network.
 *
 * Run from console/:
 *   npx tsx scripts/profile-token-cost.mts --write
 *   npx tsx scripts/profile-token-cost.mts --check
 *   npx tsx scripts/profile-token-cost.mts --profile gateway
 */
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

import { startLiveServer } from './context-cost-check.mts'
import {
  PROFILE_ADVICE,
  PROFILE_IDS,
  buildProfileTokenCostReport,
  estimatedTokensForChars,
  profileTokenCostPaths,
  readProfileTokenCostArtifacts,
  renderProfileTokenCostMarkdown,
  validateProfileTokenCostReport,
  writeProfileTokenCostArtifacts,
  type ProfileCostRow,
  type ProfileId,
} from './lib/profile-token-cost.mts'

const consoleRoot = join(dirname(fileURLToPath(import.meta.url)), '..')
const MODERN = '2026-07-28'

interface RawTool {
  name?: unknown
  description?: unknown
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

async function listAllTools(
  base: string,
  token: string,
  profile: ProfileId,
): Promise<{ tools: RawTool[]; pages: number }> {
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
            'io.modelcontextprotocol/clientInfo': { name: 'profile-token-cost', version: '1.0.0' },
            'io.modelcontextprotocol/clientCapabilities': {},
          },
        },
      }),
      signal: AbortSignal.timeout(30_000),
    })
    const text = await response.text()
    const payload = payloadOf(response.headers.get('content-type') ?? '', text)
    const result = (payload.result ?? {}) as { tools?: RawTool[]; nextCursor?: string }
    if (!response.ok || !Array.isArray(result.tools)) {
      const error = payload.error as { message?: string } | undefined
      throw new Error(`tools/list for ${profile} failed: ${error?.message ?? response.status}`)
    }
    tools.push(...result.tools)
    pages += 1
    if (!result.nextCursor) break
    if (pages >= 20) throw new Error(`tools/list for ${profile} did not finish within 20 pages`)
    cursor = result.nextCursor
  }
  return { tools, pages }
}

function rowFor(profile: ProfileId, tools: RawTool[], pages: number): ProfileCostRow {
  const jsonChars = JSON.stringify(tools).length
  const descriptionChars = tools.reduce(
    (sum, tool) => sum + (typeof tool.description === 'string' ? tool.description.length : 0),
    0,
  )
  return {
    id: profile,
    tools: tools.length,
    pages,
    jsonChars,
    estimatedTokens: estimatedTokensForChars(jsonChars),
    descriptionChars,
  }
}

function printRows(rows: ProfileCostRow[]): void {
  for (const row of rows) {
    console.log(
      `PROFILE ${row.id.padEnd(12)} tools=${String(row.tools).padStart(3)} pages=${row.pages} chars=${String(row.jsonChars).padStart(7)} tokens~${String(row.estimatedTokens).padStart(6)} descChars=${row.descriptionChars}  (${PROFILE_ADVICE[row.id]})`,
    )
  }
}

function argValue(name: string): string | undefined {
  const index = process.argv.indexOf(name)
  if (index >= 0) return process.argv[index + 1]
  const prefixed = process.argv.find((arg) => arg.startsWith(`${name}=`))
  return prefixed ? prefixed.slice(name.length + 1) : undefined
}

async function measure(profiles: ProfileId[]): Promise<ProfileCostRow[]> {
  const server = await startLiveServer(consoleRoot, 'profile-cost')
  try {
    const rows: ProfileCostRow[] = []
    for (const profile of profiles) {
      const { tools, pages } = await listAllTools(server.base, server.token, profile)
      rows.push(rowFor(profile, tools, pages))
    }
    return rows
  } finally {
    await server.stop()
  }
}

async function main(): Promise<number> {
  const write = process.argv.includes('--write')
  const check = process.argv.includes('--check')
  const requestedProfile = argValue('--profile')
  if (write && check) throw new Error('use either --write or --check, not both')
  if (requestedProfile !== undefined) {
    if (!PROFILE_IDS.includes(requestedProfile as ProfileId)) {
      throw new Error(`unknown profile "${requestedProfile}"; expected one of ${PROFILE_IDS.join(', ')}`)
    }
    if (write || check) throw new Error('--profile is for a read-only one-profile measurement; omit it with --write or --check')
  }
  const profiles = requestedProfile ? [requestedProfile as ProfileId] : [...PROFILE_IDS]

  if (check) {
    const rows = await measure(profiles)
    const { report, markdown, paths } = await readProfileTokenCostArtifacts(consoleRoot)
    const problems = validateProfileTokenCostReport(report, markdown)
    const fresh = buildProfileTokenCostReport(rows, report.generatedAt, report.protocol ?? MODERN)
    if (JSON.stringify(report.profiles) !== JSON.stringify(fresh.profiles)) {
      problems.push('committed JSON profile numbers differ from the real tools/list measurement')
    }
    const expectedMarkdown = renderProfileTokenCostMarkdown(report)
    if (markdown !== expectedMarkdown) problems.push('committed Markdown report differs from the rendered JSON report')
    if (problems.length > 0) {
      console.error(`FAIL profile token cost: ${problems.length} problem(s)`)
      for (const problem of problems) console.error(`  - ${problem}`)
      console.error(`  regenerate: cd console && npx tsx scripts/profile-token-cost.mts --write`)
      return 1
    }
    console.log(
      `PASS profile token cost: ${report.profiles.length} profiles fresh (${report.profiles.map((row) => `${row.id}=${row.tools}`).join(' ')}); ${paths.json}`,
    )
    return 0
  }

  if (write) {
    const rows = await measure(profiles)
    for (const row of rows) {
      if (!Number.isInteger(row.tools) || row.tools <= 0) throw new Error(`${row.id}: tools/list returned ${row.tools} tools`)
    }
    const generatedAt = new Date().toISOString()
    const report = await writeProfileTokenCostArtifacts(consoleRoot, rows, generatedAt)
    const paths = profileTokenCostPaths(consoleRoot)
    printRows(report.profiles)
    console.log(`WROTE ${paths.json}`)
    console.log(`WROTE ${paths.markdown}`)
    return 0
  }

  const rows = await measure(profiles)
  printRows(rows)
  return 0
}

process.exit(await main())
