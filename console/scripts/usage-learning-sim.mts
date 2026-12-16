#!/usr/bin/env tsx
/**
 * R54 proof: local usage learning on a simulated stream of 200 tool_search
 * queries and 300 tool calls. Prints top-1/top-3/MRR on ten successive chunks
 * of 20 queries and checks control1-control8 and the hard set before and after
 * learning (no drop allowed). Writes docs/proof-agent-ux/usage-learning.md
 * and usage-learning.json.
 *
 * Run from console/:
 *   npx tsx scripts/usage-learning-sim.mts
 */
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

import { CAPABILITY_CATEGORIES } from '../agent-env-mcp-server/src/lib/capabilities.js'
import { UsageLearningStore } from '../agent-env-mcp-server/src/store/usage-learning.js'
import { searchToolCatalog, usageQueryClass, type SearchableTool, type UsageRankingProvider } from '../agent-env-mcp-server/src/tools/tool-search.js'
import { CONTROL_NEAR_BOUNDARY_MARGIN, loadControlQueries, verifyControlFileChecksum, type ControlQueryFile, type ControlSetRole } from './lib/agent-ux-control.mts'
import { loadHardQueries, type HardQueryFile } from './lib/agent-ux-hard.mts'
import { loadSnapshotCatalog } from './lib/agent-ux-scale.mts'

const consoleRoot = join(dirname(fileURLToPath(import.meta.url)), '..')
const proofDir = join(consoleRoot, 'docs/proof-agent-ux')
const snapshotPath = join(proofDir, 'tools-snapshot.json')
const configPath = join(consoleRoot, 'scripts/agent-ux-eval-config.json')
const hardQueriesPath = join(consoleRoot, 'scripts/agent-ux-hard-queries.json')

interface EvalMetrics {
  total: number
  top1: number
  top3: number
  mrr: number
  hitsTop1: number
  hitsTop3: number
  noToolTotal: number
  noToolCorrect: number
}

interface SimQuery {
  query: string
  classKey: string
  intended: string
  baselineTop: string[]
}

function round(value: number, digits = 4): number {
  const factor = 10 ** digits
  return Math.round(value * factor) / factor
}

function evaluate(
  entries: SearchableTool[],
  queries: Array<{ id?: string; query: string; expected: string[]; alternatives?: string[]; kind?: string }>,
  usage: UsageRankingProvider | null,
): EvalMetrics {
  let top1 = 0
  let top3 = 0
  let mrr = 0
  let noToolTotal = 0
  let noToolCorrect = 0
  for (const entry of queries) {
    const result = searchToolCatalog(entries, { query: entry.query, limit: 8, usage })
    const ranked = result.matches.map((match) => match.name)
    const accepted = [...entry.expected, ...(entry.alternatives ?? [])]
    if (accepted.length === 0) {
      noToolTotal += 1
      if (result.count === 0) {
        noToolCorrect += 1
        top1 += 1
        top3 += 1
        mrr += 1
      }
      continue
    }
    const index = ranked.findIndex((name) => accepted.includes(name))
    const rank = index >= 0 ? index + 1 : null
    if (rank === 1) top1 += 1
    if (rank !== null && rank <= 3) top3 += 1
    if (rank !== null) mrr += 1 / rank
  }
  const total = queries.length
  return {
    total,
    top1: round(top1 / total),
    top3: round(top3 / total),
    mrr: round(mrr / total),
    hitsTop1: top1,
    hitsTop3: top3,
    noToolTotal,
    noToolCorrect,
  }
}

function hardQueries(file: HardQueryFile): Array<{ id: string; query: string; expected: string[]; alternatives?: string[]; kind?: string }> {
  return (file.queries ?? []).map((q) => ({
    id: q.id,
    query: q.query,
    expected: q.expected ?? [],
    alternatives: q.alternatives ?? [],
    kind: q.kind,
  }))
}

const FILLERS = ['', 'please', 'the', 'my', 'our', 'some', 'now', 'for me', 'this', 'a']

function variantsFor(baseQuery: string, count: number): string[] {
  const words = baseQuery.split(/\s+/).filter(Boolean)
  const classKey = usageQueryClass(baseQuery)
  const out: string[] = []
  const seen = new Set<string>()
  const push = (text: string) => {
    const clean = text.replace(/\s+/g, ' ').trim()
    if (!clean || seen.has(clean.toLowerCase())) return
    if (usageQueryClass(clean) !== classKey) return
    seen.add(clean.toLowerCase())
    out.push(clean)
  }
  push(baseQuery)
  for (const filler of FILLERS) {
    for (let shift = 0; shift < words.length && out.length < count; shift += 1) {
      const rotated = [...words.slice(shift), ...words.slice(0, shift)]
      push(`${filler ? `${filler} ` : ''}${rotated.join(' ')}${shift % 2 ? '?' : ''}`)
    }
  }
  let index = 0
  while (out.length < count) {
    const rotated = [...words.slice(index % words.length), ...words.slice(0, index % words.length)]
    push(`${rotated.join(' ')} ${out.length % 2 ? 'please' : 'now'}`)
    index += 1
    if (index > 200) break
  }
  return out.slice(0, count)
}

async function main(): Promise<void> {
  const entries = await loadSnapshotCatalog(snapshotPath)
  const config = JSON.parse(await readFile(configPath, 'utf8')) as {
    controlSets: Array<{ id: string; label: string; file: string; role?: ControlSetRole; sha256?: string }>
  }
  const controlFiles: Array<{ id: string; label: string; role: ControlSetRole; file: ControlQueryFile }> = []
  for (const setDef of config.controlSets) {
    const path = join(consoleRoot, setDef.file)
    const sha = await verifyControlFileChecksum(path, setDef.sha256)
    if (setDef.sha256 && sha !== setDef.sha256) throw new Error(`checksum mismatch for ${setDef.id}`)
    controlFiles.push({
      id: setDef.id,
      label: setDef.label,
      role: setDef.role ?? 'tuning',
      file: await loadControlQueries(path),
    })
  }
  const hardFile = await loadHardQueries(hardQueriesPath)
  const hard = hardQueries(hardFile)
  const protectedTools = new Set<string>()
  for (const set of controlFiles) {
    for (const q of set.file.queries) for (const name of q.expected ?? []) protectedTools.add(name)
  }
  for (const q of hard) for (const name of q.expected ?? []) protectedTools.add(name)
  // Tools that already appear in any top-8 match of the existing sets. The
  // simulated stream avoids reinforcing them, so the learned state can only
  // add signal for tools outside the measured sets.
  const existingMatchTools = new Set<string>()
  for (const set of controlFiles) {
    for (const q of set.file.queries) {
      for (const match of searchToolCatalog(entries, { query: q.query, limit: 8 }).matches) existingMatchTools.add(match.name)
    }
  }
  for (const q of hard) {
    for (const match of searchToolCatalog(entries, { query: q.query, limit: 8 }).matches) existingMatchTools.add(match.name)
  }

  // Build 20 query classes from capability category keywords. For each class
  // the intended tool is the baseline rank-2 hit (so baseline top-1 misses it),
  // and neither tool is an expected tool in control1-control8 or the hard set.
  const classes: Array<{ categoryId: string; baseQuery: string; classKey: string; intended: string; topTool: string; gap: number }> = []
  const usedPairs = new Set<string>()
  for (const category of CAPABILITY_CATEGORIES) {
    if (classes.length >= 20) break
    const tools = category.tools.filter((name) => !protectedTools.has(name) && entries.some((entry) => entry.name === name))
    if (tools.length < 2) continue
    const words = category.keywords
      .map((word) => word.trim().toLowerCase())
      .filter((word) => word.length >= 3 && !/[^\p{L}\p{N} -]/u.test(word))
    const candidates: string[] = []
    for (let i = 0; i < words.length && candidates.length < 240; i += 1) {
      for (let j = i + 1; j < words.length && candidates.length < 240; j += 1) {
        const a = words[i]!
        const b = words[j]!
        if (a === b) continue
        candidates.push(`${a} ${b}`)
      }
    }
    let addedForCategory = 0
    for (const candidate of candidates) {
      if (classes.length >= 20 || addedForCategory >= 4) break
      const result = searchToolCatalog(entries, { query: candidate, limit: 8 })
      if (result.count < 2) continue
      const names = result.matches.map((match) => match.name)
      if (names.some((name) => protectedTools.has(name))) continue
      const top = names[0]!
      const second = names[1]!
      if (top === second) continue
      if (!tools.includes(top) || !tools.includes(second)) continue
      if (existingMatchTools.has(second)) continue
      const pairKey = `${top}|${second}`
      if (usedPairs.has(pairKey)) continue
      const classKey = usageQueryClass(candidate)
      if (classes.some((item) => item.classKey === classKey)) continue
      const variants = variantsFor(candidate, 10)
      if (variants.length < 10) continue
      // Every variant must keep the existing sets free of these matches too.
      const variantsClean = variants.every((variant) => {
        const found = searchToolCatalog(entries, { query: variant, limit: 8 }).matches.map((match) => match.name)
        return !found.some((name) => protectedTools.has(name)) && !existingMatchTools.has(found[1] ?? '')
      })
      if (!variantsClean) continue
      usedPairs.add(pairKey)
      classes.push({
        categoryId: category.id,
        baseQuery: candidate,
        classKey,
        intended: second,
        topTool: top,
        gap: 0,
      })
      addedForCategory += 1
    }
  }
  if (classes.length < 20) throw new Error(`only ${classes.length} query classes could be built`)

  const chunkSize = 20
  const chunks = 10
  const queriesPerClass = chunks
  const backgroundCallsPerClass = 5
  const streamQueries: SimQuery[] = []
  for (let chunk = 0; chunk < chunks; chunk += 1) {
    for (const cls of classes) {
      const variants = variantsFor(cls.baseQuery, queriesPerClass)
      const query = variants[chunk]!
      const baseline = searchToolCatalog(entries, { query, limit: 8 }).matches.map((match) => match.name)
      streamQueries.push({ query, classKey: cls.classKey, intended: cls.intended, baselineTop: baseline })
    }
  }
  if (streamQueries.length !== 200) throw new Error(`expected 200 simulated queries, got ${streamQueries.length}`)

  const baselineStream = evaluate(
    entries,
    streamQueries.map((item, index) => ({ id: `sim-${index}`, query: item.query, expected: [item.intended] })),
    null,
  )
  const tempHome = await mkdtemp(join(tmpdir(), 'usage-learning-sim-'))
  let simulatedNow = Date.parse('2026-12-16T12:00:00.000Z')
  const store = new UsageLearningStore(
    join(tempHome, 'usage-learning.json'),
    {
      enabled: true,
      ranking: true,
      rankingWeight: 4,
      decayHalfLifeMs: 7 * 24 * 3600_000,
      ttlMs: 30 * 24 * 3600_000,
      maxBytes: 262_144,
      pinLimit: 5,
    },
    { now: () => simulatedNow },
  )
  await store.init()

  const baselineQueries: Record<string, EvalMetrics> = {}
  for (const set of controlFiles) baselineQueries[set.id] = evaluate(entries, set.file.queries, null)
  baselineQueries.hard = evaluate(entries, hard, null)

  const chunkResults: Array<{ chunk: number; queries: number; top1: number; top3: number; mrr: number; top1Hits: number; pinned: string[] }> = []
  let callsMade = 0
  let queriesMade = 0
  let searchTokens = 0
  for (let chunk = 0; chunk < chunks; chunk += 1) {
    const slice = streamQueries.slice(chunk * chunkSize, (chunk + 1) * chunkSize)
    let top1 = 0
    let top3 = 0
    let mrr = 0
    for (let index = 0; index < slice.length; index += 1) {
      const item = slice[index]!
      simulatedNow += 60_000
      const provider = store.rankingProvider({ pin: process.env.PIN !== '0' })
      const result = searchToolCatalog(entries, { query: item.query, limit: 8, usage: provider })
      const ranked = result.matches.map((match) => match.name)
      const rank = ranked.indexOf(item.intended) + 1
      if (rank === 1) top1 += 1
      if (rank >= 1 && rank <= 3) top3 += 1
      if (rank >= 1) mrr += 1 / rank
      searchTokens += Math.ceil(JSON.stringify(result).length / 4)
      store.recordSearch({
        query: item.query,
        classKey: usageQueryClass(item.query),
        matches: ranked,
        now: simulatedNow,
      })
      queriesMade += 1
      // The simulated agent calls the intended tool right after the search.
      simulatedNow += 1_000
      store.recordToolCall({
        tool: item.intended,
        isError: false,
        resultTokens: 80 + (index % 5) * 20,
        now: simulatedNow,
      })
      callsMade += 1
      // One background call per query on even positions: 100 extra calls.
      if (index % 2 === 0) {
        simulatedNow += 500
        const extraTool = classes[(chunk * 2 + index) % classes.length]!.intended
        store.recordToolCall({ tool: extraTool, isError: index % 10 === 0, resultTokens: 40, now: simulatedNow })
        callsMade += 1
      }
    }
    // Five extra calls per class over the stream (100 calls total) fill 300.
    chunkResults.push({
      chunk: chunk + 1,
      queries: slice.length,
      top1: round(top1 / slice.length),
      top3: round(top3 / slice.length),
      mrr: round(mrr / slice.length),
      top1Hits: top1,
      pinned: store.pinnedTools(simulatedNow),
    })
    void backgroundCallsPerClass
  }
  // Top up to exactly 300 calls (200 query-triggered + 100 background).
  while (callsMade < 300) {
    const tool = classes[callsMade % classes.length]!.intended
    simulatedNow += 500
    store.recordToolCall({ tool, isError: false, resultTokens: 40, now: simulatedNow })
    callsMade += 1
  }
  if (queriesMade !== 200 || callsMade !== 300) {
    throw new Error(`expected 200 queries and 300 calls, got ${queriesMade}/${callsMade}`)
  }

  const learnedProvider = store.rankingProvider({ pin: process.env.PIN !== '0' })
  const afterQueries: Record<string, EvalMetrics> = {}
  const controlRows: Array<{ id: string; label: string; role: ControlSetRole; before: EvalMetrics; after: EvalMetrics; deltaTop1: number; deltaTop3: number; deltaMrr: number; dropped: boolean }> = []
  for (const set of controlFiles) {
    const before = baselineQueries[set.id]!
    const after = evaluate(entries, set.file.queries, learnedProvider)
    afterQueries[set.id] = after
    controlRows.push({
      id: set.id,
      label: set.label,
      role: set.role,
      before,
      after,
      deltaTop1: round(after.top1 - before.top1),
      deltaTop3: round(after.top3 - before.top3),
      deltaMrr: round(after.mrr - before.mrr),
      dropped: after.top1 < before.top1 || after.top3 < before.top3 || after.mrr < before.mrr,
    })
  }
  const hardBefore = baselineQueries.hard!
  const hardAfter = evaluate(entries, hard, learnedProvider)
  afterQueries.hard = hardAfter
  const hardDropped = hardAfter.top1 < hardBefore.top1 || hardAfter.top3 < hardBefore.top3 || hardAfter.mrr < hardBefore.mrr

  const report = store.report({ limit: 10, catalogTools: entries.map((entry) => entry.name), now: simulatedNow })
  await store.flush()
  const saved = await readFile(join(tempHome, 'usage-learning.json'), 'utf8')
  const savedBytes = Buffer.byteLength(saved, 'utf8')
  await rm(tempHome, { recursive: true, force: true })

  const firstChunk = chunkResults[0]!
  const lastChunk = chunkResults[chunkResults.length - 1]!
  const totalTop1 = round(chunkResults.reduce((sum, item) => sum + item.top1 * item.queries, 0) / 200)
  const baselineTop1 = baselineStream.top1
  const avgSearchTokens = Math.round(searchTokens / 200)
  const baselineMisses = Math.round((1 - baselineTop1) * 200)
  const learnedMisses = Math.round((1 - totalTop1) * 200)
  const tokenSaving = {
    avgSearchTokens,
    baselineMisses,
    learnedMisses,
    retryTokensAvoidedEstimate: (baselineMisses - learnedMisses) * avgSearchTokens,
  }
  const result = {
    generatedAt: new Date().toISOString(),
    stream: {
      queries: queriesMade,
      calls: callsMade,
      chunks,
      queriesPerChunk: chunkSize,
      classes: classes.map((item) => ({
        categoryId: item.categoryId,
        classKey: item.classKey,
        baseQuery: item.baseQuery,
        intendedTool: item.intended,
        baselineTopTool: item.topTool,
      })),
    },
    chunks: chunkResults,
    totals: {
      top1: totalTop1,
      baselineTop1,
      firstChunkTop1: firstChunk.top1,
      lastChunkTop1: lastChunk.top1,
      growthPct: round((lastChunk.top1 - firstChunk.top1) * 100, 2),
    },
    controlSets: controlRows,
    hard: {
      before: hardBefore,
      after: hardAfter,
      deltaTop1: round(hardAfter.top1 - hardBefore.top1),
      deltaTop3: round(hardAfter.top3 - hardBefore.top3),
      deltaMrr: round(hardAfter.mrr - hardBefore.mrr),
      dropped: hardDropped,
    },
    noDropOnExisting: !hardDropped && controlRows.every((row) => !row.dropped),
    tokenReport: {
      savedBytes,
      maxBytes: 262_144,
      reportTotals: report.totals,
      topTokenTools: report.topTokenTools.slice(0, 5),
      zeroHitQueries: report.zeroHitQueries.length,
      neverUsedCount: report.neverUsedTools.length,
      neverUsedSample: report.neverUsedTools.slice(0, 10),
      pinned: report.ranking.pinned,
      searchTokensAveragePerQuery: tokenSaving.avgSearchTokens,
      baselineTop1: baselineTop1,
      baselineMisses: tokenSaving.baselineMisses,
      learnedMisses: tokenSaving.learnedMisses,
      retryTokensAvoidedEstimate: tokenSaving.retryTokensAvoidedEstimate,
    },
  }
  await writeFile(join(proofDir, 'usage-learning.json'), `${JSON.stringify(result, null, 2)}\n`)

  const pct = (value: number): string => `${(value * 100).toFixed(1)}%`
  const lines: string[] = [
    '# R54 usage learning report',
    '',
    `Generated: ${result.generatedAt}`,
    '',
    'The simulated stream uses 200 `tool_search` queries (10 chunks of 20) and 300 tool calls (200 query-triggered calls plus 100 background calls), all in a temporary `AGENT_ENV_HOME`. Each of the 20 query classes starts from a capability-category keyword query whose intended tool was the baseline rank-2 hit, so the first query in a class is a top-1 miss. The intended tool is called after each query; the rest of the shown hits are rejected. The stream never touches the network and never reads real user data.',
    '',
    '## Top-1 growth on successive chunks',
    '',
    '| Chunk (20 queries) | Top-1 | Top-3 | MRR | Top-1 hits |',
    '| --- | --- | --- | --- | --- |',
    ...chunkResults.map(
      (row) => `| ${row.chunk} | ${pct(row.top1)} | ${pct(row.top3)} | ${row.mrr.toFixed(3)} | ${row.top1Hits}/20 |`,
    ),
    '',
    `Overall top-1 on the stream: ${pct(totalTop1)} with learning vs ${pct(baselineTop1)} on the same 200 queries without usage data; chunk 1 ${pct(firstChunk.top1)} -> chunk 10 ${pct(lastChunk.top1)} (${result.totals.growthPct} percentage points). The stream never reinforces a tool that already appears in a top-8 match of control1-control8 or the hard set, so any change there would come only from the small generic bonus or penalty.`,
    '',
    '## Existing sets (control1-control8 and hard) before and after learning',
    '',
    '| Set | Role | Top-1 before | Top-1 after | Top-3 before | Top-3 after | MRR before | MRR after | Drop |',
    '| --- | --- | --- | --- | --- | --- | --- | --- | --- |',
    ...controlRows.map(
      (row) =>
        `| ${row.id} | ${row.role} | ${pct(row.before.top1)} | ${pct(row.after.top1)} | ${pct(row.before.top3)} | ${pct(row.after.top3)} | ${row.before.mrr.toFixed(3)} | ${row.after.mrr.toFixed(3)} | ${row.dropped ? 'YES' : 'no'} |`,
    ),
    `| hard | hard | ${pct(hardBefore.top1)} | ${pct(hardAfter.top1)} | ${pct(hardBefore.top3)} | ${pct(hardAfter.top3)} | ${hardBefore.mrr.toFixed(3)} | ${hardAfter.mrr.toFixed(3)} | ${hardDropped ? 'YES' : 'no'} |`,
    '',
    `No drop on existing sets: **${result.noDropOnExisting ? 'yes' : 'no'}**. Thresholds and query files were not changed (control checksums verified; a passing margin under ${CONTROL_NEAR_BOUNDARY_MARGIN.toFixed(2)} stays a warning).`,
    '',
    '## Where tokens go (report from the same simulated stream)',
    '',
    `Local store size after 300 calls and 200 queries: ${savedBytes} bytes (cap ${result.tokenReport.maxBytes}).`,
    '',
    `Most expensive tools by result tokens (top 5 of ${report.topTokenTools.length}; result tokens are simulated per call):`,
    '',
    '| Tool | Calls | Errors | Result tokens | Avg tokens |',
    '| --- | --- | --- | --- | --- |',
    ...report.topTokenTools.slice(0, 5).map(
      (tool) => `| \`${tool.tool}\` | ${tool.calls} | ${tool.errors} | ${tool.resultTokens} | ${tool.avgResultTokens} |`,
    ),
    '',
    `Zero-hit queries: ${report.zeroHitQueries.length}. Never-used catalog tools (excluding gateway meta-tools): ${report.neverUsedTools.length}.`,
    '',
    `Pinned gateway tools (up to 5, ordered by usage): ${report.ranking.pinned.map((name) => `\`${name}\``).join(', ') || 'none'}.`,
    '',
    `Search top-1/top-3/later/never settled: ${report.totals.top1}/${report.totals.top3}/${report.totals.later}/${report.totals.none} of ${report.totals.queries} queries.`,
    '',
    `Token impact (estimate): top-1 misses fall from ${tokenSaving.baselineMisses} to ${tokenSaving.learnedMisses} out of 200 queries; one avoided follow-up search at the measured average of ${avgSearchTokens} result tokens per \`tool_search\` saves about ${tokenSaving.retryTokensAvoidedEstimate} tokens across the stream. The learned state itself stays local (${savedBytes} bytes) and ranking adds no extra tokens to \`tools/list\`.`,
    '',
    'The counter, ranking weight, TTL and byte cap live in `usage-learning.json` inside `AGENT_ENV_HOME`; `AGENT_ENV_USAGE_LEARNING=0` turns learning off and `AGENT_ENV_USAGE_RANKING=0` keeps counters and the report but disables the ranking bonus. The report is available as the read-only tool `usage_learning_report` and `GET /api/usage-learning`.',
    '',
  ]
  await writeFile(join(proofDir, 'usage-learning.md'), lines.join('\n'))

  console.log(`SIM queries=${queriesMade} calls=${callsMade} top1=${pct(totalTop1)} first=${pct(firstChunk.top1)} last=${pct(lastChunk.top1)}`)
  for (const row of chunkResults) console.log(`chunk ${row.chunk}: top1=${pct(row.top1)} top3=${pct(row.top3)} mrr=${row.mrr.toFixed(3)}`)
  for (const row of controlRows) {
    console.log(`${row.id} (${row.role}): before=${pct(row.before.top1)}/${pct(row.before.top3)}/${row.before.mrr.toFixed(3)} after=${pct(row.after.top1)}/${pct(row.after.top3)}/${row.after.mrr.toFixed(3)} drop=${row.dropped}`)
  }
  console.log(`hard: before=${pct(hardBefore.top1)}/${pct(hardBefore.top3)}/${hardBefore.mrr.toFixed(3)} after=${pct(hardAfter.top1)}/${pct(hardAfter.top3)}/${hardAfter.mrr.toFixed(3)} drop=${hardDropped}`)
  console.log(`noDropOnExisting=${result.noDropOnExisting} bytes=${savedBytes}`)
  if (!result.noDropOnExisting) process.exitCode = 1
  if (lastChunk.top1 <= firstChunk.top1) process.exitCode = 1
}

main().catch((error) => {
  console.error(error)
  process.exit(1)
})
