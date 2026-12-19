/**
 * From console/: node --import tsx scripts/usage-ranking-eval.mts
 * Synthetic PL/EN retrieval only. No model, tool execution, production data or tuning.
 * Counts use separate denominators for supported tasks and no-tool requests.
 */
import assert from 'node:assert/strict'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

import { UsageLearningStore, type UsageRankingProvider } from '../agent-env-mcp-server/src/store/usage-learning.js'
import { searchToolCatalog, usageQueryClass } from '../agent-env-mcp-server/src/tools/tool-search.js'
import { loadControlQueries, verifyControlFileChecksum, type ControlQuery } from './lib/agent-ux-control.mts'
import { loadSnapshotCatalog } from './lib/agent-ux-scale.mts'

const root = fileURLToPath(new URL('../', import.meta.url))
const catalog = await loadSnapshotCatalog(join(root, 'docs/proof-agent-ux/tools-snapshot.json'))
const { controlSets } = JSON.parse(await readFile(join(root, 'scripts/agent-ux-eval-config.json'), 'utf8'))
const training: ControlQuery[] = []
const heldOut: ControlQuery[] = []
const seen = new Set<string>()
let duplicates = 0
for (const { role, file, sha256 } of controlSets) {
  assert(role === 'tuning' || role === 'measurement')
  assert(sha256)
  const path = join(root, file)
  await verifyControlFileChecksum(path, sha256)
  for (const item of (await loadControlQueries(path)).queries) {
    if (item.lang !== 'en' && item.lang !== 'pl') continue
    if (role === 'tuning' && !item.expected.length) continue
    const key = item.query.normalize('NFKC').toLowerCase().trim().replace(/\s+/gu, ' ')
    if (seen.has(key)) {
      duplicates++
      continue
    }
    seen.add(key)
    if (item.expected.length) assert(catalog.some(t => item.expected.includes(t.name)), item.id)
    if (role === 'tuning') training.push(item)
    else heldOut.push(item)
  }
}
assert(training.length && heldOut.length >= 100 && heldOut.filter(q => !q.expected.length).length >= 20)

function evaluate(usage: UsageRankingProvider | null) {
  let top1 = 0, top3 = 0, tasks = 0, falseSuggestions = 0, responseBytes = 0
  for (const { query, expected, alternatives = [] } of heldOut) {
    const result = searchToolCatalog(catalog, { query, limit: 8, usage })
    responseBytes += Buffer.byteLength(JSON.stringify(result))
    if (!expected.length) {
      if (result.matches.length) falseSuggestions++
      continue
    }
    tasks++
    const rank = result.matches.findIndex(m => expected.includes(m.name) || alternatives.includes(m.name))
    if (rank === 0) top1++
    if (rank >= 0 && rank < 3) top3++
  }
  return { tasks, top1, top3, noTool: heldOut.length - tasks, falseSuggestions, responseBytes }
}

const home = await mkdtemp(join(tmpdir(), 'usage-ranking-eval-'))
let clock = Date.UTC(2026, 0, 1)
const store = new UsageLearningStore(join(home, 'usage.json'), {
  enabled: true, ranking: true, rankingWeight: 4, decayHalfLifeMs: 7 * 86400000,
  ttlMs: 30 * 86400000, maxBytes: 262144, pinLimit: 5,
}, { now: () => clock })
try {
  await store.init()
  // Replay one successful selection per supported training request. Freeze before testing.
  for (const { query, expected } of training) {
    clock += 1000
    const usage = store.rankingProvider({ pin: true })
    const { matches } = searchToolCatalog(catalog, { query, usage, limit: 8 })
    const names = matches.map(m => m.name)
    const selected = names.find(name => expected.includes(name)) ??
      expected.find(name => catalog.some(t => t.name === name))!
    store.recordSearch({ query, matches: names, classKey: usageQueryClass(query) })
    store.recordToolCall({ tool: selected, resultTokens: 0 })
  }
  const provider = store.rankingProvider({ pin: true })
  assert(provider)
  const baseline = evaluate(null)
  const learnedWithoutPins = evaluate({ ...provider, pinned: [] })
  const learned = evaluate(provider)
  assert(baseline.tasks > 0)
  assert(baseline.noTool > 0 && training.length > 0)
  const gain = learned.top3 - baseline.top3
  const headroom = baseline.tasks - baseline.top3
  console.log(JSON.stringify({
    catalogSize: catalog.length, training: training.length, heldOut: heldOut.length, duplicates,
    baseline, learnedWithoutPins, learned, top3GainPp: Number((100 * gain / baseline.tasks).toFixed(2)),
    top3TargetReachable: 100 * headroom >= 5 * baseline.tasks,
    meetsRetrievalTarget: 100 * gain >= 5 * baseline.tasks &&
      learned.top1 >= baseline.top1 && learned.falseSuggestions <= baseline.falseSuggestions,
  }, null, 2))
} finally {
  try { await store.close() } finally { await rm(home, { recursive: true, force: true }) }
}
