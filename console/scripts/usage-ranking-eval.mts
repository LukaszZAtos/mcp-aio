/**
 * From console/: node --import tsx scripts/usage-ranking-eval.mts
 * Synthetic PL/EN retrieval only. No model, tool execution, production data or tuning.
 * Counts use separate denominators for supported tasks and no-tool requests.
 * Regression mode fails on individual top-1/top-3 losses or new false suggestions.
 * --ambiguous is a measurement only. Never tune on its queries or block on scores.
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

// A separate frozen measurement. Never feed these pairs into usage history.
const challenge = process.argv.includes('--ambiguous')
const challengeHash = 'c75abebb77f0aa536884864f22bd389d8c886eb7511f0dde133f020576abc22c'
if (challenge) {
  const file = join(root, 'scripts/usage-ranking-ambiguous.json')
  await verifyControlFileChecksum(file, challengeHash)
  const pairs: [string | null, string, string][] = JSON.parse(await readFile(file, 'utf8'))
  heldOut.length = 0
  duplicates = 0
  for (const [index, [name, pl, en]] of pairs.entries()) {
    if (name !== null) assert(catalog.some(tool => tool.name === name), name)
    for (const [lang, query] of Object.entries({ pl, en })) {
      const key = query.normalize('NFKC').toLowerCase().trim().replace(/\s+/gu, ' ')
      assert(key && !seen.has(key), query)
      seen.add(key)
      heldOut.push({ id: String(index + 1) + '-' + lang, lang, query,
        kind: name ? 'task' : 'no_tool', expected: name ? [name] : [] })
    }
  }
  assert.equal(heldOut.length, 100)
  assert.equal(heldOut.filter(q => !q.expected.length).length, 20)
}

function evaluate(usage: UsageRankingProvider | null, protectLeader?: boolean) {
  const hits = new Set<string>()
  let top3BeforeCutoff = 0, lostToCutoff = 0, gainedFromCutoff = 0
  let top3 = 0, tasks = 0, falseSuggestions = 0, responseBytes = 0
  const outcomes = new Map<string, { rank: number | null; predicted: string[] }>()
  for (const { query, expected, alternatives = [] } of heldOut) {
    const correct = (name: string) => expected.includes(name) || alternatives.includes(name)
    let before = false
    const result = searchToolCatalog(catalog, {
      query, limit: 8, usage, protectLeader,
      onCutoff({ candidates }) {
        before = candidates.slice(0, 3).some(item => correct(item.name))
      },
    })
    responseBytes += Buffer.byteLength(JSON.stringify(result))
    const predicted = result.matches.map(m => m.name)
    const rank = predicted.findIndex(correct)
    outcomes.set(query, { rank: rank < 0 ? null : rank + 1, predicted: predicted.slice(0, 3) })
    if (!expected.length) {
      if (result.matches.length) falseSuggestions++
      continue
    }
    tasks++
    if (rank === 0) hits.add(query)
    const after = rank >= 0 && rank < 3
    if (after) top3++
    if (before) top3BeforeCutoff++
    if (before && !after) lostToCutoff++
    if (!before && after) gainedFromCutoff++
  }
  assert.equal(top3, top3BeforeCutoff - lostToCutoff + gainedFromCutoff)
  return { hits, outcomes, counts: { tasks, top1: hits.size, top3, top3BeforeCutoff, lostToCutoff, gainedFromCutoff, noTool: heldOut.length - tasks, falseSuggestions, responseBytes } }
}

// Compare individual requests so gains elsewhere cannot mask a regression.
function compare(result: ReturnType<typeof evaluate>, baselineHits: Set<string>) {
  const gainedTop1 = [...result.hits].filter(query => !baselineHits.has(query)).length
  const lostTop1 = [...baselineHits].filter(query => !result.hits.has(query)).length
  assert.equal(result.counts.top1, baselineHits.size + gainedTop1 - lostTop1)
  return { ...result.counts, gainedTop1, lostTop1 }
}

const home = await mkdtemp(join(tmpdir(), 'usage-ranking-eval-'))
let clock = Date.UTC(2026, 0, 1)
const store = new UsageLearningStore(join(home, 'usage.json'), {
  enabled: true, ranking: true, rankingWeight: 4, decayHalfLifeMs: 7 * 86400000,
  ttlMs: 30 * 86400000, maxBytes: 262144, pinLimit: 5,
}, { now: () => clock })
try {
  await store.init()
  // Reproduce the legacy training history. All variants use the same frozen weights.
  for (const { query, expected } of training) {
    clock += 1000
    const usage = store.rankingProvider({ pin: true })
    const { matches } = searchToolCatalog(catalog, { query, usage, limit: 8, protectLeader: false })
    const names = matches.map(m => m.name)
    const selected = names.find(name => expected.includes(name)) ??
      expected.find(name => catalog.some(t => t.name === name))!
    store.recordSearch({ query, matches: names, classKey: usageQueryClass(query) })
    store.recordToolCall({ tool: selected, resultTokens: 0 })
  }
  const provider = store.rankingProvider({ pin: true })
  assert(provider)
  const { counts: baseline, hits, outcomes } = evaluate(null)
  const learnedWithoutPins = compare(evaluate({ ...provider, pinned: [] }, false), hits)
  const legacyLearned = compare(evaluate(provider, false), hits)
  const ranked = evaluate(provider)
  const learned = compare(ranked, hits)
  const cases = heldOut.map(({ id, lang, query, expected }) => ({
    id, lang, expected, baseline: outcomes.get(query)!, learned: ranked.outcomes.get(query)!,
  }))
  const lostTop3 = cases.filter(c => c.baseline.rank && c.baseline.rank <= 3 && (c.learned.rank ?? Infinity) > 3)
  const newFalseSuggestions = cases.filter(c => !c.expected.length && !c.baseline.predicted.length && c.learned.predicted.length)
  const byLanguage = Object.fromEntries(['pl', 'en'].map(lang => {
    const rows = cases.filter(c => c.lang === lang)
    const tasks = rows.filter(c => c.expected.length)
    const noTool = rows.filter(c => !c.expected.length)
    const summary = (key: 'baseline' | 'learned') => ({
      top1: tasks.filter(c => c[key].rank === 1).length,
      top3: tasks.filter(c => (c[key].rank ?? Infinity) <= 3).length,
      falseSuggestions: noTool.filter(c => c[key].predicted.length).length,
    })
    return [lang, { tasks: tasks.length, noTool: noTool.length, baseline: summary('baseline'), learned: summary('learned') }]
  }))
  const preservesTop1 = learned.lostTop1 === 0
  assert(baseline.tasks > 0)
  assert(baseline.noTool > 0 && training.length > 0)
  const gain = learned.top3 - baseline.top3
  const headroom = baseline.tasks - baseline.top3
  console.log(JSON.stringify({
    catalogSize: catalog.length, training: training.length, heldOut: heldOut.length, duplicates,
    baseline, learnedWithoutPins, legacyLearned, learned, preservesTop1,
    lostTop3: lostTop3.map(c => c.id), newFalseSuggestions: newFalseSuggestions.map(c => c.id),
    byLanguage,
    ...(challenge ? { challengeHash, cases } : {}),
    top3GainPp: Number((100 * gain / baseline.tasks).toFixed(2)),
    top3TargetReachable: 100 * headroom >= 5 * baseline.tasks,
    meetsRetrievalTarget: 100 * gain >= 5 * baseline.tasks &&
      preservesTop1 && !newFalseSuggestions.length && !lostTop3.length,
  }, null, 2))
  if (!challenge && (!preservesTop1 || newFalseSuggestions.length || lostTop3.length)) process.exitCode = 1
} finally {
  try { await store.close() } finally { await rm(home, { recursive: true, force: true }) }
}
