#!/usr/bin/env tsx
/**
 * Agent UX benchmark (R0 baseline + current report).
 *
 * It starts the real Express app on a random local port (same start and auth
 * flow as `protocol-proof.mts`), reads `tools/list` for every client profile,
 * runs `tool_search` from the `gateway` profile against the query file, audits
 * descriptions/annotations/duplicates on the full list, keeps the R0 snapshot
 * in `docs/proof-agent-ux/baseline.json` and `baseline.md`, and writes the
 * current run plus before/after comparison to `gateway.json` and `gateway.md`.
 *
 * Run from `console/`:
 *   npx tsx scripts/agent-ux-bench.mts
 *   npx tsx scripts/agent-ux-bench.mts --holdout
 *   npx tsx scripts/agent-ux-bench.mts --catalog-only
 *   npx tsx scripts/agent-ux-bench.mts --catalog-burst
 */
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

import { tmpdir } from 'node:os'
import type { Config } from '../agent-env-mcp-server/src/config.js'
import { writeProfileTokenCostArtifacts, type ProfileCostRow } from './lib/profile-token-cost.mts'

const consoleRoot = join(dirname(fileURLToPath(import.meta.url)), '..')
const proofDir = join(consoleRoot, 'docs/proof-agent-ux')
const queriesPath = join(consoleRoot, 'scripts/agent-ux-bench-queries.json')
const MODERN = '2026-07-28'
const PROFILE_IDS = ['gateway', 'minimal', 'coding', 'orchestrator', 'research', 'ops', 'full'] as const
const SHORT_DESCRIPTION_CHARS = 120
const NAME_SIMILARITY_THRESHOLD = 0.8
const DESCRIPTION_JACCARD_THRESHOLD = 0.6

interface RawTool {
  name: string
  title?: string
  description?: string
  inputSchema?: Record<string, unknown>
  outputSchema?: Record<string, unknown>
  annotations?: Record<string, boolean>
  [key: string]: unknown
}

interface QueryEntry {
  id: string
  lang: string
  query: string
  expected: string[]
}

interface QueryResult extends QueryEntry {
  rank: number | null
  top1: boolean
  top3: boolean
  reciprocalRank: number
  matched: number
  total: number
  latencyMs: number
  topTools: string[]
  error?: string
}

function homeConfig(home: string, config: Config): Config {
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

function levenshtein(a: string, b: string): number {
  if (a === b) return 0
  if (a.length === 0) return b.length
  if (b.length === 0) return a.length
  let previous = Array.from({ length: b.length + 1 }, (_, index) => index)
  for (let i = 1; i <= a.length; i += 1) {
    const current = [i]
    for (let j = 1; j <= b.length; j += 1) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1
      current[j] = Math.min(current[j - 1]! + 1, previous[j]! + 1, previous[j - 1]! + cost)
    }
    previous = current
  }
  return previous[b.length]!
}

function wordTokens(text: string): Set<string> {
  return new Set(
    (text.toLowerCase().match(/[a-z0-9ąćęłńóśźż]+/g) ?? []).filter((token) => token.length >= 3),
  )
}

function jaccard(a: Set<string>, b: Set<string>): number {
  if (a.size === 0 && b.size === 0) return 1
  let intersection = 0
  for (const token of a) if (b.has(token)) intersection += 1
  const union = a.size + b.size - intersection
  return union === 0 ? 0 : intersection / union
}

function round(value: number, digits = 3): number {
  const factor = 10 ** digits
  return Math.round(value * factor) / factor
}

function escapeCell(value: string): string {
  return value.replace(/\|/g, '\\|').replace(/\n/g, ' ')
}

const USE_OR_RETURN_CUE =
  /\b(when|use|call|before|after|returns?|output|result|zwraca|zwr[oó][cć]|wynik|kiedy|u[zż]yj|wywo[łl]aj|przed|po)\b/i

async function main(): Promise<void> {
  const home = await mkdtemp(join(tmpdir(), 'agent-ux-bench-'))
  try {
    await runBenchmark(home)
  } finally {
    await rm(home, { recursive: true, force: true })
  }
}

async function runBenchmark(home: string): Promise<void> {
  const outcomes = process.argv.includes('--outcomes')
  if (outcomes) {
    // This CLI runs in its own process. Isolate all store paths before loading config.
    for (const key of Object.keys(process.env)) if (key.startsWith('AGENT_ENV_')) delete process.env[key]
    process.env.AGENT_ENV_HOME = home
    process.env.AGENT_ENV_WORKSPACE_DIR = join(home, 'workspace')
    process.env.AGENT_ENV_SKILL_SYNC = '0'
    await mkdir(process.env.AGENT_ENV_WORKSPACE_DIR)
  }
  const { config } = await import('../agent-env-mcp-server/src/config.js')
  const { createMcpAioApp } = await import('../server.js')
  const { app, stopBackground } = await createMcpAioApp(outcomes ? config : homeConfig(home, config), { disableScheduler: true })
  const server = app.listen(0, '127.0.0.1')
  await new Promise<void>((done) => server.once('listening', () => done()))
  const address = server.address()
  if (!address || typeof address !== 'object') throw new Error('the app did not bind a port')
  const base = `http://127.0.0.1:${address.port}`

  try {
    const claim = await fetch(`${base}/api/auth/claim`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ passcode: 'agent-ux-bench-password' }),
    })
    if (!claim.ok) throw new Error(`auth claim failed: ${claim.status}`)
    const { sessionToken } = (await claim.json()) as { sessionToken: string }
    const minted = await fetch(`${base}/api/tokens`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${sessionToken}` },
      body: JSON.stringify({
        label: 'agent-ux-bench',
        role: 'admin',
        scopes: ['mcp:call', 'memory:read', 'memory:write', 'traces:read'],
      }),
    })
    const mintBody = (await minted.json()) as { token?: string; error?: string }
    if (!mintBody.token) throw new Error(`token mint failed: ${mintBody.error ?? minted.status}`)
    const token = mintBody.token

    const burst = process.argv.includes('--catalog-burst')
    if (burst || process.argv.includes('--catalog-only')) {
      // Keep the first request separate. No calls to the production service.
      const timings: number[] = []
      let reference = ''
      let count = 0
      const sample = async (i: number) => {
        const start = performance.now()
        const response = await fetch(`${base}/api/tools/catalog`, {
          headers: { Authorization: `Bearer ${token}` },
          signal: AbortSignal.timeout(30_000),
        })
        if (!response.ok) throw new Error(`catalog sample ${i} returned HTTP ${response.status}`)
        const { tools } = await response.json() as { tools: { name: string }[] }
        timings.push(performance.now() - start)
        const names = tools.map(tool => tool.name).sort()
        if (!names.length || names.some(name => !name) || new Set(names).size !== names.length) {
          throw new Error(`invalid catalog in sample ${i}`)
        }
        count = names.length
        if (!reference) reference = JSON.stringify(names)
        if (reference !== JSON.stringify(names)) throw new Error(`catalog changed in sample ${i}`)
      }
      if (burst) {
        await Promise.all(Array.from({ length: 5 }, (_, i) => sample(i)))
        console.log(JSON.stringify({ count, concurrent: timings.length, latenciesMs: timings.map(ms => round(ms, 1)) }))
        return
      }
      for (let i = 0; i <= 30; i++) await sample(i)
      const warm = timings.slice(1).sort((a, b) => a - b)
      const percentile = (fraction: number) => round(warm[Math.ceil(fraction * warm.length) - 1]!, 1)
      console.log(JSON.stringify({
        count, coldMs: round(timings[0]!, 1), warmSamples: warm.length,
        p50Ms: percentile(0.5), p95Ms: percentile(0.95), maxMs: percentile(1),
      }))
      return
    }

    const rpc = async (
      profile: string,
      method: string,
      params: Record<string, unknown> = {},
      toolName?: string,
    ): Promise<{ status: number; payload: Record<string, unknown>; headers: Headers }> => {
      const response = await fetch(`${base}/mcp?profile=${encodeURIComponent(profile)}`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json, text/event-stream',
          Authorization: `Bearer ${token}`,
          'MCP-Protocol-Version': MODERN,
          'Mcp-Method': method,
          ...(toolName ? { 'Mcp-Name': toolName } : {}),
          ...(toolName === 'tool_dispatch' ? { 'Mcp-Param-Tool': String((params.arguments as { tool: string }).tool) } : {}),
        },
        body: JSON.stringify({
          jsonrpc: '2.0',
          id: 1,
          method,
          params: {
            ...params,
            _meta: {
              'io.modelcontextprotocol/protocolVersion': MODERN,
              'io.modelcontextprotocol/clientInfo': { name: 'agent-ux-bench', version: '1.0.0' },
              'io.modelcontextprotocol/clientCapabilities': {},
            },
          },
        }),
      })
      const text = await response.text()
      const contentType = response.headers.get('content-type') ?? ''
      return { status: response.status, payload: payloadOf(contentType, text), headers: response.headers }
    }

    if (outcomes) {
      const { evaluateOutcomes } = await import('./lib/task-outcomes.mts')
      const report = await evaluateOutcomes(config.workspaceDir, (name, args) =>
        rpc('gateway', 'tools/call', { name, arguments: args }, name))
      console.log(JSON.stringify(report))
      if (report.completed !== report.tasks) process.exitCode = 1
      return
    }

    const listAllTools = async (profile: string): Promise<{ tools: RawTool[]; pages: number }> => {
      const tools: RawTool[] = []
      let cursor: string | undefined
      let pages = 0
      for (;;) {
        const response = await rpc(profile, 'tools/list', cursor ? { cursor } : {})
        const result = (response.payload.result ?? {}) as { tools?: RawTool[]; nextCursor?: string }
        const pageTools = result.tools ?? []
        if (pageTools.length === 0 && pages === 0) {
          const error = response.payload.error as { message?: string } | undefined
          throw new Error(`tools/list for profile ${profile} failed: ${error?.message ?? response.status}`)
        }
        tools.push(...pageTools)
        pages += 1
        if (!result.nextCursor) break
        cursor = result.nextCursor
        if (pages > 20) throw new Error(`tools/list for profile ${profile} did not finish`)
      }
      return { tools, pages }
    }

    // --- 1. tools/list per profile -----------------------------------------
    const profiles: Array<Record<string, unknown>> = []
    let fullTools: RawTool[] = []
    for (const profile of PROFILE_IDS) {
      const { tools, pages } = await listAllTools(profile)
      if (profile === 'full') fullTools = tools
      const jsonChars = JSON.stringify(tools).length
      const descriptions = tools.map((tool) => ({ name: tool.name, description: tool.description ?? '' }))
      const descriptionChars = descriptions.reduce((sum, item) => sum + item.description.length, 0)
      const longest = [...descriptions]
        .sort((a, b) => b.description.length - a.description.length || a.name.localeCompare(b.name))
        .slice(0, 10)
        .map((item) => ({ name: item.name, chars: item.description.length }))
      profiles.push({
        id: profile,
        toolCount: tools.length,
        pages,
        jsonChars,
        estimatedTokens: Math.ceil(jsonChars / 4),
        descriptionChars,
        averageDescriptionChars: tools.length > 0 ? round(descriptionChars / tools.length, 1) : 0,
        longestDescriptions: longest,
      })
      console.log(
        `PROFILE ${profile.padEnd(12)} tools=${String(tools.length).padStart(3)} chars=${String(jsonChars).padStart(6)} tokens~${String(Math.ceil(jsonChars / 4)).padStart(6)} descChars=${descriptionChars}`,
      )
    }

    // --- 2. tool_search accuracy -------------------------------------------
    const querySet = JSON.parse(await readFile(queriesPath, 'utf8')) as {
      version: number
      queries: QueryEntry[]
    }
    const holdout = process.argv.includes('--holdout')
    if (holdout) {
      querySet.queries = []
      for (const fixture of ['r221-blind', 'control12']) {
        const path = join(consoleRoot, 'scripts', `agent-ux-${fixture}-queries.json`)
        const data = JSON.parse(await readFile(path, 'utf8')) as { queries: QueryEntry[] }
        querySet.queries.push(...data.queries)
      }
    }
    // Warm-up call keeps connection and lazy store setup out of the average.
    await rpc('gateway', 'tools/call', { name: 'tool_search', arguments: { query: 'memory', limit: 5 } }, 'tool_search')

    const results: QueryResult[] = []
    for (const entry of querySet.queries) {
      const started = performance.now()
      let rank: number | null = null
      let matched = 0
      let total = 0
      let topTools: string[] = []
      let error: string | undefined
      try {
        const response = await rpc(
          'gateway',
          'tools/call',
          { name: 'tool_search', arguments: { query: entry.query, limit: 8 } },
          'tool_search',
        )
        const result = (response.payload.result ?? {}) as {
          content?: Array<{ type?: string; text?: string }>
          isError?: boolean
        }
        const text = (result.content ?? [])
          .map((item) => (item?.type === 'text' ? item.text ?? '' : ''))
          .join('\n')
        const parsed = JSON.parse(text) as {
          total?: number
          count?: number
          matches?: Array<{ name?: string; tool?: string }>
        }
        if (result.isError || !Array.isArray(parsed.matches)) throw new Error('Invalid tool_search response')
        const names = parsed.matches.map(match => {
          const name = match.name ?? match.tool
          if (typeof name !== 'string' || !name.trim()) throw new Error('Missing tool_search match name')
          return name
        })
        total = parsed.total ?? parsed.count ?? names.length
        matched = names.length
        topTools = names.slice(0, 5)
        const index = names.findIndex((name) => entry.expected.includes(name))
        rank = index >= 0 ? index + 1 : null
      } catch (caught) {
        error = caught instanceof Error ? caught.message : String(caught)
      }
      const latencyMs = performance.now() - started
      results.push({
        ...entry,
        rank,
        top1: rank === 1,
        top3: rank !== null && rank <= 3,
        reciprocalRank: rank === null ? 0 : 1 / rank,
        matched,
        total,
        latencyMs: round(latencyMs, 2),
        topTools,
        ...(error ? { error } : {}),
      })
    }

    const failed = results.filter(row => row.error)
    if (failed.length) throw new Error(`Invalid benchmark: ${failed.length} failed queries, first ${failed[0]?.id}: ${failed[0]?.error}`)

    const summarize = (rows: QueryResult[]) => ({
      queries: rows.length,
      top1: round(rows.filter((row) => row.top1).length / Math.max(rows.length, 1), 4),
      top3: round(rows.filter((row) => row.top3).length / Math.max(rows.length, 1), 4),
      mrr: round(rows.reduce((sum, row) => sum + row.reciprocalRank, 0) / Math.max(rows.length, 1), 4),
      averageLatencyMs: round(rows.reduce((sum, row) => sum + row.latencyMs, 0) / Math.max(rows.length, 1), 2),
      zeroResultQueries: rows.filter((row) => row.matched === 0).length,
      hitsTop1: rows.filter((row) => row.top1).length,
      hitsTop3: rows.filter((row) => row.top3).length,
    })
    if (holdout) {
      const tasks = results.filter(row => row.expected.length)
      const negatives = results.filter(row => !row.expected.length)
      if (!tasks.length || !negatives.length) throw new Error('Missing holdout class')
      console.log(JSON.stringify({
        tasks: summarize(tasks),
        noToolQueries: negatives.length,
        falseSuggestions: negatives.filter(row => row.matched > 0).map(row => row.id),
        outsideTop3: tasks.filter(row => !row.top3).map(row => row.id),
      }))
      return
    }
    const toolSearch = {
      profile: 'gateway',
      limit: 8,
      queryFile: 'scripts/agent-ux-bench-queries.json',
      method:
        'Each command is sent as-is as tool_search({ query, limit: 8 }) through /mcp?profile=gateway. A query is a hit at rank r when any expected tool appears at rank r (1-based) in matches[]. MRR is the mean of 1/rank (0 when no expected tool is returned). Latency is the HTTP round trip in ms; one warm-up call is excluded.',
      overall: summarize(results),
      byLanguage: {
        pl: summarize(results.filter((row) => row.lang === 'pl')),
        en: summarize(results.filter((row) => row.lang === 'en')),
      },
      results,
    }
    console.log(
      `TOOL_SEARCH queries=${toolSearch.overall.queries} top1=${toolSearch.overall.top1} top3=${toolSearch.overall.top3} mrr=${toolSearch.overall.mrr} avgMs=${toolSearch.overall.averageLatencyMs} zero=${toolSearch.overall.zeroResultQueries}`,
    )

    // --- 3. static-runtime audit on full tools/list -------------------------
    const annotationKeys = ['readOnlyHint', 'destructiveHint', 'idempotentHint', 'openWorldHint'] as const
    const annotationStats: Record<string, { true: number; false: number; missing: number }> = {}
    for (const key of annotationKeys) annotationStats[key] = { true: 0, false: 0, missing: 0 }

    let missingDescription = 0
    let missingTitle = 0
    let shortDescriptions = 0
    let noUseOrReturnCue = 0
    let missingAnyAnnotation = 0
    let missingWholeAnnotationsObject = 0
    let moreThan8Params = 0
    let withOutputSchema = 0
    const shortDescriptionTools: string[] = []
    const noCueTools: string[] = []
    const manyParamTools: Array<{ name: string; params: number }> = []

    for (const tool of fullTools) {
      if (typeof tool.description !== 'string' || tool.description.trim().length === 0) missingDescription += 1
      if (typeof tool.title !== 'string' || tool.title.trim().length === 0) missingTitle += 1
      const description = typeof tool.description === 'string' ? tool.description : ''
      if (description.trim().length > 0 && description.trim().length < SHORT_DESCRIPTION_CHARS) {
        shortDescriptions += 1
        shortDescriptionTools.push(tool.name)
      }
      if (!USE_OR_RETURN_CUE.test(description)) {
        noUseOrReturnCue += 1
        noCueTools.push(tool.name)
      }
      const annotations = tool.annotations && typeof tool.annotations === 'object' ? tool.annotations : null
      if (!annotations) missingWholeAnnotationsObject += 1
      let missingOne = !annotations
      for (const key of annotationKeys) {
        const value = annotations?.[key]
        if (value === true) annotationStats[key]!.true += 1
        else if (value === false) annotationStats[key]!.false += 1
        else {
          annotationStats[key]!.missing += 1
          missingOne = true
        }
      }
      if (missingOne) missingAnyAnnotation += 1

      const schema = tool.inputSchema && typeof tool.inputSchema === 'object' ? tool.inputSchema : null
      const properties =
        schema && schema.properties && typeof schema.properties === 'object' && !Array.isArray(schema.properties)
          ? Object.keys(schema.properties as Record<string, unknown>)
          : []
      if (properties.length > 8) {
        moreThan8Params += 1
        manyParamTools.push({ name: tool.name, params: properties.length })
      }
      if (tool.outputSchema && typeof tool.outputSchema === 'object' && Object.keys(tool.outputSchema).length > 0) {
        withOutputSchema += 1
      }
    }

    const duplicatePairs: Array<Record<string, unknown>> = []
    const tokenCache = new Map<string, Set<string>>()
    const tokensFor = (tool: RawTool): Set<string> => {
      let cached = tokenCache.get(tool.name)
      if (!cached) {
        // R2 descriptions share the required When to use / Returns / Side
        // effects sentences; compare the tool-specific core only, otherwise
        // the shared template looks like duplicate purpose.
        const core = (tool.description ?? '').split(/ When to use:/)[0] ?? ''
        cached = wordTokens(`${tool.title ?? ''} ${core}`)
        tokenCache.set(tool.name, cached)
      }
      return cached
    }
    for (let i = 0; i < fullTools.length; i += 1) {
      for (let j = i + 1; j < fullTools.length; j += 1) {
        const a = fullTools[i]!
        const b = fullTools[j]!
        const maxLen = Math.max(a.name.length, b.name.length)
        const nameSimilarity = maxLen === 0 ? 0 : round(1 - levenshtein(a.name, b.name) / maxLen)
        const descriptionJaccard = round(jaccard(tokensFor(a), tokensFor(b)))
        if (nameSimilarity >= NAME_SIMILARITY_THRESHOLD || descriptionJaccard >= DESCRIPTION_JACCARD_THRESHOLD) {
          const reasons: string[] = []
          if (nameSimilarity >= NAME_SIMILARITY_THRESHOLD) reasons.push('name')
          if (descriptionJaccard >= DESCRIPTION_JACCARD_THRESHOLD) reasons.push('description')
          duplicatePairs.push({
            a: a.name,
            b: b.name,
            nameSimilarity,
            descriptionJaccard,
            reasons,
          })
        }
      }
    }
    duplicatePairs.sort(
      (x, y) =>
        Math.max(Number(y.nameSimilarity), Number(y.descriptionJaccard)) -
        Math.max(Number(x.nameSimilarity), Number(x.descriptionJaccard)),
    )

    const audit = {
      profile: 'full',
      toolCount: fullTools.length,
      missingDescription,
      missingTitle,
      shortDescriptions: {
        threshold: SHORT_DESCRIPTION_CHARS,
        count: shortDescriptions,
        tools: shortDescriptionTools,
      },
      noUseOrReturnCue: {
        rule: USE_OR_RETURN_CUE.source,
        count: noUseOrReturnCue,
        tools: noCueTools,
      },
      annotations: {
        perHint: annotationStats,
        missingAnyHint: missingAnyAnnotation,
        missingWholeAnnotationsObject,
      },
      moreThan8Params: {
        threshold: 8,
        count: moreThan8Params,
        tools: manyParamTools.sort((a, b) => b.params - a.params || a.name.localeCompare(b.name)),
      },
      outputSchemaPresent: withOutputSchema,
      duplicatePairs: {
        nameSimilarityThreshold: NAME_SIMILARITY_THRESHOLD,
        descriptionJaccardThreshold: DESCRIPTION_JACCARD_THRESHOLD,
        method:
          'nameSimilarity = 1 - Levenshtein(nameA, nameB) / max(lenA, lenB); descriptionJaccard = Jaccard over lowercase word tokens (length >= 3) of title + the tool-specific description core before the shared When to use / Returns / Side effects pattern. A pair is listed when either score reaches its threshold.',
        count: duplicatePairs.length,
        pairs: duplicatePairs,
      },
    }
    console.log(
      `AUDIT tools=${fullTools.length} missingDesc=${missingDescription} missingTitle=${missingTitle} short=${shortDescriptions} noCue=${noUseOrReturnCue} missingAnyAnn=${missingAnyAnnotation} >8params=${moreThan8Params} outputSchema=${withOutputSchema} dupPairs=${duplicatePairs.length}`,
    )

    const baseline = {
      generatedAt: new Date().toISOString(),
      baseUrl: 'local ephemeral port',
      protocol: MODERN,
      profiles,
      toolSearch,
      audit,
    }
    await mkdir(proofDir, { recursive: true })
    // R0 snapshot stays untouched in baseline.json; R1 and later runs write gateway.json/md.
    const beforeRaw = await readFile(join(proofDir, 'baseline.json'), 'utf8').catch(() => null)
    const beforeBaseline = beforeRaw ? (JSON.parse(beforeRaw) as Record<string, any>) : null
    await writeFile(join(proofDir, 'gateway.json'), `${JSON.stringify(baseline, null, 2)}\n`, 'utf8')
    // R447: the same real tools/list measurement feeds the site-readable
    // profile token-cost JSON and Markdown report.
    await writeProfileTokenCostArtifacts(
      consoleRoot,
      profiles.map((profile) => ({
        id: profile.id,
        tools: Number(profile.toolCount),
        pages: Number(profile.pages),
        jsonChars: Number(profile.jsonChars),
        estimatedTokens: Number(profile.estimatedTokens),
        descriptionChars: Number(profile.descriptionChars),
      })) as ProfileCostRow[],
      baseline.generatedAt,
    )

    // --- 4. gateway.md ------------------------------------------------------
    const lines: string[] = []
    lines.push('# Agent UX benchmark (R0 baseline to current): before and after', '')
    lines.push(`Generated ${baseline.generatedAt} by \`npx tsx scripts/agent-ux-bench.mts\`, real \`/mcp\` on a local ephemeral port, protocol ${MODERN}.`)
    lines.push('Token estimate = `ceil(chars / 4)`. JSON size = UTF-16 length of `JSON.stringify(tools)` for the whole `tools/list` result.')
    lines.push('')
    const beforeSearch = beforeBaseline?.toolSearch as Record<string, any> | undefined
    const beforeGateway = (beforeBaseline?.profiles as Array<Record<string, any>> | undefined)?.find((profile) => profile.id === 'gateway')
    const currentGateway = profiles.find((profile) => profile.id === 'gateway')
    const pct = (value: number | undefined): string => (value === undefined ? '—' : `${(value * 100).toFixed(1)}%`)
    lines.push('## Before / after (gateway profile)', '')
    lines.push('| Metric | R0 before | R1 after |')
    lines.push('| --- | ---: | ---: |')
    lines.push(`| Gateway \`tools/list\` tools | ${beforeGateway?.toolCount ?? '—'} | ${currentGateway?.toolCount ?? '—'} |`)
    lines.push(`| Gateway \`tools/list\` est. tokens | ${beforeGateway?.estimatedTokens ?? '—'} | ${currentGateway?.estimatedTokens ?? '—'} |`)
    lines.push(`| Top-1 (all 60) | ${pct(beforeSearch?.overall?.top1)} (${beforeSearch?.overall?.hitsTop1 ?? '—'}) | ${pct(toolSearch.overall.top1)} (${toolSearch.overall.hitsTop1}) |`)
    lines.push(`| Top-3 (all 60) | ${pct(beforeSearch?.overall?.top3)} (${beforeSearch?.overall?.hitsTop3 ?? '—'}) | ${pct(toolSearch.overall.top3)} (${toolSearch.overall.hitsTop3}) |`)
    lines.push(`| MRR (all 60) | ${beforeSearch?.overall?.mrr ?? '—'} | ${toolSearch.overall.mrr} |`)
    lines.push(`| Avg latency (ms) | ${beforeSearch?.overall?.averageLatencyMs ?? '—'} | ${toolSearch.overall.averageLatencyMs} |`)
    lines.push(`| Zero-result queries | ${beforeSearch?.overall?.zeroResultQueries ?? '—'} | ${toolSearch.overall.zeroResultQueries} |`)
    lines.push('')
    lines.push('### Per language', '')
    lines.push('| Language | Queries | Top-1 before | Top-1 after | Top-3 before | Top-3 after | MRR before | MRR after | Avg ms before | Avg ms after |')
    lines.push('| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |')
    for (const lang of ['pl', 'en'] as const) {
      const beforeLang = beforeSearch?.byLanguage?.[lang]
      const afterLang = toolSearch.byLanguage[lang]
      lines.push(
        `| ${lang} | ${afterLang.queries} | ${pct(beforeLang?.top1)} | ${pct(afterLang.top1)} | ${pct(beforeLang?.top3)} | ${pct(afterLang.top3)} | ${beforeLang?.mrr ?? '—'} | ${afterLang.mrr} | ${beforeLang?.averageLatencyMs ?? '—'} | ${afterLang.averageLatencyMs} |`,
      )
    }
    lines.push('')
    lines.push('### Five examples with a top-1 hit in the current run', '')
    lines.push('| ID | Lang | Query | Expected | Rank | Top result |')
    lines.push('| --- | --- | --- | --- | ---: | --- |')
    const examples = [
      ...results.filter((row) => row.lang === 'pl' && row.top1).slice(0, 3),
      ...results.filter((row) => row.lang === 'en' && row.top1).slice(0, 2),
    ]
    for (const row of examples) {
      lines.push(
        `| ${row.id} | ${row.lang} | ${escapeCell(row.query)} | ${row.expected.map((name) => `\`${name}\``).join(', ')} | 1 | \`${row.topTools[0] ?? '—'}\` |`,
      )
    }
    lines.push('')
    lines.push('', '## Tools list per profile', '')
    lines.push('| Profile | Tools | Pages | JSON chars | Est. tokens | Sum of description chars | Avg description chars |')
    lines.push('| --- | ---: | ---: | ---: | ---: | ---: | ---: |')
    for (const profile of profiles) {
      lines.push(
        `| \`${profile.id}\` | ${profile.toolCount} | ${profile.pages} | ${profile.jsonChars} | ${profile.estimatedTokens} | ${profile.descriptionChars} | ${profile.averageDescriptionChars} |`,
      )
    }
    lines.push('')
    lines.push('### Longest 10 descriptions per profile', '')
    for (const profile of profiles) {
      lines.push(`#### \`${profile.id}\``, '')
      lines.push('| Tool | Description chars |', '| --- | ---: |')
      for (const item of profile.longestDescriptions as Array<{ name: string; chars: number }>) {
        lines.push(`| \`${item.name}\` | ${item.chars} |`)
      }
      lines.push('')
    }

    lines.push('## `tool_search` accuracy (gateway profile)', '')
    lines.push(toolSearch.method, '')
    lines.push('| Set | Queries | Top-1 | Top-3 | MRR | Avg latency (ms) | Zero-result queries |')
    lines.push('| --- | ---: | ---: | ---: | ---: | ---: | ---: |')
    for (const [label, stats] of [
      ['all', toolSearch.overall],
      ['pl', toolSearch.byLanguage.pl],
      ['en', toolSearch.byLanguage.en],
    ] as const) {
      lines.push(
        `| ${label} | ${stats.queries} | ${(stats.top1 * 100).toFixed(1)}% (${stats.hitsTop1}) | ${(stats.top3 * 100).toFixed(1)}% (${stats.hitsTop3}) | ${stats.mrr.toFixed(3)} | ${stats.averageLatencyMs.toFixed(2)} | ${stats.zeroResultQueries} |`,
      )
    }
    lines.push('')
    lines.push('Per-query detail:', '')
    lines.push('| ID | Lang | Query | Expected | Rank | Top results | ms |')
    lines.push('| --- | --- | --- | --- | ---: | --- | ---: |')
    for (const row of results) {
      lines.push(
        `| ${row.id} | ${row.lang} | ${escapeCell(row.query)} | ${row.expected.map((name) => `\`${name}\``).join(', ')} | ${row.rank ?? '—'} | ${row.topTools.slice(0, 3).map((name) => `\`${name}\``).join(', ') || '—'} | ${row.latencyMs} |`,
      )
    }
    lines.push('')

    lines.push('## Audit of the full `tools/list`', '')
    lines.push(`- Tools audited: **${audit.toolCount}**`)
    lines.push(`- Missing \`description\`: **${audit.missingDescription}**`)
    lines.push(`- Missing \`title\`: **${audit.missingTitle}**`)
    lines.push(`- Descriptions shorter than ${SHORT_DESCRIPTION_CHARS} chars: **${audit.shortDescriptions.count}**`)
    lines.push(`- Descriptions with no use/return cue (\`${USE_OR_RETURN_CUE.source}\`): **${audit.noUseOrReturnCue.count}**`)
    lines.push(`- Tools missing at least one annotation hint: **${audit.annotations.missingAnyHint}**`)
    lines.push(`- Tools with no annotations object: **${audit.annotations.missingWholeAnnotationsObject}**`)
    lines.push(`- Tools with more than 8 input parameters: **${audit.moreThan8Params.count}**`)
    lines.push(`- Tools with \`outputSchema\`: **${audit.outputSchemaPresent}**`)
    lines.push(`- Potential duplicate pairs (thresholds ${NAME_SIMILARITY_THRESHOLD} name / ${DESCRIPTION_JACCARD_THRESHOLD} description Jaccard): **${audit.duplicatePairs.count}**`)
    lines.push('')
    lines.push('### Annotations', '')
    lines.push('| Hint | true | false | missing |')
    lines.push('| --- | ---: | ---: | ---: |')
    for (const key of annotationKeys) {
      const stats = annotationStats[key]!
      lines.push(`| \`${key}\` | ${stats.true} | ${stats.false} | ${stats.missing} |`)
    }
    lines.push('')
    lines.push('### Tools with more than 8 input parameters', '')
    if (manyParamTools.length === 0) lines.push('None.')
    else {
      lines.push('| Tool | Parameters |', '| --- | ---: |')
      for (const item of [...manyParamTools].sort((a, b) => b.params - a.params || a.name.localeCompare(b.name))) {
        lines.push(`| \`${item.name}\` | ${item.params} |`)
      }
    }
    lines.push('')
    lines.push('### Potential duplicate pairs', '')
    lines.push('Method: ' + audit.duplicatePairs.method, '')
    if (duplicatePairs.length === 0) lines.push('None.')
    else {
      lines.push('| A | B | Name similarity | Description Jaccard | Reason |')
      lines.push('| --- | --- | ---: | ---: | --- |')
      for (const pair of duplicatePairs) {
        lines.push(
          `| \`${pair.a}\` | \`${pair.b}\` | ${pair.nameSimilarity} | ${pair.descriptionJaccard} | ${(pair.reasons as string[]).join(' + ')} |`,
        )
      }
    }
    lines.push('')
    lines.push('### Tools with short descriptions', '')
    if (shortDescriptionTools.length === 0) lines.push('None.')
    else lines.push(shortDescriptionTools.map((name) => `\`${name}\``).join(', '))
    lines.push('')
    lines.push('### Tools with no use/return cue in the description', '')
    if (noCueTools.length === 0) lines.push('None.')
    else lines.push(noCueTools.map((name) => `\`${name}\``).join(', '))
    lines.push('')
    await writeFile(join(proofDir, 'gateway.md'), `${lines.join('\n')}\n`, 'utf8')
    console.log(`WROTE ${join(proofDir, 'gateway.json')}`)
    console.log(`WROTE ${join(proofDir, 'gateway.md')}`)
  } finally {
    await stopBackground()
    server.closeAllConnections?.()
    await new Promise<void>((done) => server.close(() => done()))
  }
}

await main()
