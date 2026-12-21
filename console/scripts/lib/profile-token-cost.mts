/**
 * R447: profile tools/list token-cost report shared by the benchmark script,
 * the report CLI, verify:generated and the offline test.
 *
 * The report is measured from the real `/mcp` `tools/list` for every profile.
 * Token estimate is `ceil(jsonChars / 4)`; JSON chars is the UTF-16 length of
 * `JSON.stringify(tools)` across all pages of one profile's tools/list.
 */
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'

export const PROFILE_IDS = ['gateway', 'minimal', 'coding', 'orchestrator', 'research', 'ops', 'full'] as const
export type ProfileId = (typeof PROFILE_IDS)[number]

export interface ProfileCostRow {
  id: ProfileId
  tools: number
  pages: number
  jsonChars: number
  estimatedTokens: number
  descriptionChars: number
}

export interface ProfileTokenCostReport {
  generatedAt: string
  protocol: string
  script: string
  profileFlag: string
  source: string
  tokenEstimate: string
  profiles: ProfileCostRow[]
}

export const PROFILE_ADVICE: Record<ProfileId, string> = {
  gateway: 'Hosts with a small context budget, or hosts that use routed discovery',
  minimal: 'Daily coding work with the smallest useful core set',
  coding: 'Daily coding work: files, tests and sandboxes',
  orchestrator: 'Multi-step work across tasks and agents',
  research: 'Research: search, RAG, web and sources',
  ops: 'Operations, hosting and governance',
  full: 'Only when a host really needs everything',
}

export function estimatedTokensForChars(jsonChars: number): number {
  return Math.ceil(jsonChars / 4)
}

export function buildProfileTokenCostReport(
  rows: ProfileCostRow[],
  generatedAt: string,
  protocol = '2026-07-28',
): ProfileTokenCostReport {
  const order = new Map(PROFILE_IDS.map((id, index) => [id, index]))
  const profiles = [...rows]
    .map((row) => ({
      ...row,
      estimatedTokens: estimatedTokensForChars(row.jsonChars),
    }))
    .sort((a, b) => (order.get(a.id) ?? 99) - (order.get(b.id) ?? 99))
  return {
    generatedAt,
    protocol,
    script: 'console/scripts/profile-token-cost.mts',
    profileFlag: '--profile <gateway|minimal|coding|orchestrator|research|ops|full> (HTTP: ?profile=<id> or X-MCP-Profile: <id>)',
    source:
      'real /mcp tools/list on a local ephemeral server with a temporary home, every page of each profile; no external network',
    tokenEstimate: 'ceil(jsonChars / 4)',
    profiles,
  }
}

export function renderProfileTokenCostMarkdown(report: ProfileTokenCostReport): string {
  const lines: string[] = []
  lines.push('# Profile token cost from real `tools/list`')
  lines.push('')
  lines.push(
    `Generated ${report.generatedAt} by \`cd console && npx tsx scripts/profile-token-cost.mts --write\` (the full \`npx tsx scripts/agent-ux-bench.mts\` run also refreshes this report). Real \`/mcp\` on a local ephemeral port, protocol ${report.protocol}. Site data: \`src/profile-token-cost.generated.json\`.`,
  )
  lines.push('')
  lines.push(
    'Token estimate = `ceil(jsonChars / 4)`. JSON chars = UTF-16 length of `JSON.stringify(tools)` across all pages of the `tools/list` result. Description chars = sum of `tool.description.length` for the profile.',
  )
  lines.push('')
  lines.push(
    '**Every tool the host lists is paid for before the first question.** The host loads the whole `tools/list` into the model context before the conversation starts, whether or not any tool is called.',
  )
  lines.push('')
  lines.push('## Which profile to connect')
  lines.push('')
  lines.push('| Profile | Connect it when | Tools | Pages | JSON chars | Est. tokens | Description chars |')
  lines.push('| --- | --- | ---: | ---: | ---: | ---: | ---: |')
  for (const row of report.profiles) {
    lines.push(
      `| \`${row.id}\` | ${PROFILE_ADVICE[row.id]} | ${row.tools} | ${row.pages} | ${row.jsonChars} | ${row.estimatedTokens} | ${row.descriptionChars} |`,
    )
  }
  lines.push('')
  lines.push(
    '**Downside of `gateway`:** it needs `tool_search` called first, so it costs one extra round trip per unfamiliar tool.',
  )
  lines.push('')
  lines.push('## Reproduce')
  lines.push('')
  lines.push('```sh')
  lines.push('cd console')
  lines.push('npx tsx scripts/profile-token-cost.mts --write                    # all 7 profiles; writes JSON + report')
  lines.push('npx tsx scripts/profile-token-cost.mts --check                    # freshness check used by verify:generated')
  lines.push('npx tsx scripts/profile-token-cost.mts --profile gateway          # print one profile')
  lines.push('npx tsx scripts/agent-ux-bench.mts                                # full benchmark also refreshes this report')
  lines.push('```')
  lines.push('')
  lines.push(
    `Select one profile with \`--profile <id>\` (or, against a server, \`?profile=<id>\` / \`X-MCP-Profile: <id>\`). Measured values for ${report.profiles.length} profiles: ${report.profiles.map((row) => `\`${row.id}\` ${row.tools} entries / ${row.estimatedTokens} est. tokens`).join(', ')}.`,
  )
  lines.push('')
  return lines.join('\n')
}

export function validateProfileTokenCostReport(report: unknown, markdown?: string): string[] {
  const problems: string[] = []
  if (!report || typeof report !== 'object') return ['report is not an object']
  const record = report as Partial<ProfileTokenCostReport>
  if (typeof record.generatedAt !== 'string' || Number.isNaN(Date.parse(record.generatedAt))) {
    problems.push('generatedAt is missing or not an ISO date')
  }
  if (record.protocol !== '2026-07-28') problems.push('protocol must be 2026-07-28')
  if (!Array.isArray(record.profiles)) return [...problems, 'profiles is missing or not an array']
  const seen = new Set<string>()
  for (const id of PROFILE_IDS) {
    const rows = record.profiles.filter((row) => row && row.id === id)
    if (rows.length === 0) problems.push(`missing profile ${id}`)
    if (rows.length > 1) problems.push(`duplicate profile ${id}`)
  }
  for (const row of record.profiles) {
    if (!row || typeof row !== 'object') {
      problems.push('profile row is not an object')
      continue
    }
    const id = String(row.id)
    if (!PROFILE_IDS.includes(id as ProfileId)) problems.push(`unknown profile ${id}`)
    if (seen.has(id)) problems.push(`duplicate profile ${id}`)
    seen.add(id)
    if (!Number.isInteger(row.tools) || row.tools <= 0) problems.push(`${id}: tools must be a positive integer`)
    if (!Number.isInteger(row.pages) || row.pages < 1) problems.push(`${id}: pages must be a positive integer`)
    if (!Number.isFinite(row.jsonChars) || row.jsonChars <= 0) problems.push(`${id}: jsonChars is missing or not positive`)
    if (!Number.isFinite(row.estimatedTokens) || row.estimatedTokens <= 0) {
      problems.push(`${id}: estimatedTokens is missing or not positive`)
    } else if (Number.isFinite(row.jsonChars) && row.estimatedTokens !== estimatedTokensForChars(row.jsonChars)) {
      problems.push(`${id}: estimatedTokens ${row.estimatedTokens} != ceil(jsonChars / 4) ${estimatedTokensForChars(row.jsonChars)}`)
    }
    if (!Number.isFinite(row.descriptionChars) || row.descriptionChars <= 0) {
      problems.push(`${id}: descriptionChars is missing or not positive`)
    }
  }
  if (markdown !== undefined) {
    for (const sentence of [
      'Every tool the host lists is paid for before the first question.',
      'Downside of `gateway`',
      '`tool_search` called first',
      'one extra round trip per unfamiliar tool',
    ]) {
      if (!markdown.includes(sentence)) problems.push(`markdown is missing: ${sentence}`)
    }
    for (const row of record.profiles) {
      if (!row || !PROFILE_IDS.includes(row.id)) continue
      const tableRow = `| \`${row.id}\` | ${PROFILE_ADVICE[row.id]} | ${row.tools} | ${row.pages} | ${row.jsonChars} | ${row.estimatedTokens} | ${row.descriptionChars} |`
      if (!markdown.includes(tableRow)) problems.push(`markdown table is missing the measured row for ${row.id}`)
    }
  }
  return problems
}

export function profileTokenCostPaths(consoleRoot: string): { json: string; markdown: string } {
  const repoRoot = join(consoleRoot, '..')
  return {
    json: join(repoRoot, 'src', 'profile-token-cost.generated.json'),
    markdown: join(consoleRoot, 'docs', 'profile-token-cost.md'),
  }
}

export async function writeProfileTokenCostArtifacts(
  consoleRoot: string,
  rows: ProfileCostRow[],
  generatedAt: string,
): Promise<ProfileTokenCostReport> {
  const report = buildProfileTokenCostReport(rows, generatedAt)
  const paths = profileTokenCostPaths(consoleRoot)
  await mkdir(dirname(paths.json), { recursive: true })
  await mkdir(dirname(paths.markdown), { recursive: true })
  await writeFile(paths.json, `${JSON.stringify(report, null, 2)}\n`, 'utf8')
  await writeFile(paths.markdown, renderProfileTokenCostMarkdown(report), 'utf8')
  return report
}

export async function readProfileTokenCostArtifacts(consoleRoot: string): Promise<{
  report: ProfileTokenCostReport
  rawJson: string
  markdown: string
  paths: { json: string; markdown: string }
}> {
  const paths = profileTokenCostPaths(consoleRoot)
  const [rawJson, markdown] = await Promise.all([readFile(paths.json, 'utf8'), readFile(paths.markdown, 'utf8')])
  return { report: JSON.parse(rawJson) as ProfileTokenCostReport, rawJson, markdown, paths }
}
