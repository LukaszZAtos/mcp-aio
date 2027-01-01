/**
 * R598 adaptive context pack budget allocation.
 *
 * Covers:
 * 1. Each non-empty source (handovers, prompts, traces) gets its minimum share
 *    and the remainder is split adaptively by query overlap and available data.
 * 2. No single source can use the whole limit (per-item cap and per-section
 *    budgets).
 * 3. Empty sources give their budget back to the remaining sources.
 * 4. usedTokens matches gpt-tokenizer r50k_base to the token.
 * 5. Limits 200 and 4000 are never exceeded; priority changes with the query.
 *
 * Run from console/:
 *   npx tsx tests/r598-context-pack-allocation.test.ts
 */
import assert from 'node:assert/strict'

import {
  CONTEXT_PACK_MAX_SINGLE_SOURCE_SHARE,
  CONTEXT_PACK_SECTION_MIN_SHARE,
  buildContextPack,
  type ContextPackSectionId,
  type ContextPackSourceItem,
} from '../agent-env-mcp-server/src/lib/context-pack.js'
import { measureTokens } from '../agent-env-mcp-server/src/lib/token-count.js'

function richSources(): ContextPackSourceItem[] {
  const sources: ContextPackSourceItem[] = []
  for (let index = 0; index < 6; index += 1) {
    sources.push({
      id: `h${index}`,
      section: 'handovers',
      timestamp: new Date(Date.UTC(2026, 11, 31, 12, 0, index)).toISOString(),
      title: `Handover: release gate ${index}`,
      body: `handover release gate blocker detail number ${index} `.repeat(8),
      importance: 1.2,
    })
    sources.push({
      id: `p${index}`,
      section: 'prompts',
      timestamp: new Date(Date.UTC(2026, 11, 31, 11, 0, index)).toISOString(),
      title: `Prompt: gateway profile check ${index}`,
      body: `prompt gateway profile check token detail ${index} `.repeat(6),
      importance: 0.65,
    })
  }
  for (let index = 0; index < 30; index += 1) {
    sources.push({
      id: `t${index}`,
      section: 'traces',
      timestamp: new Date(Date.UTC(2026, 11, 31, 10, 0, index)).toISOString(),
      title: `Trace: fs_grep gateway probe ${index}`,
      body: `trace fs_grep gateway profile grep search duration ${index}ms detail `.repeat(4),
      importance: index === 7 ? 0.8 : 0.5,
    })
  }
  return sources
}

function sectionById(pack: Awaited<ReturnType<typeof buildContextPack>>, id: ContextPackSectionId) {
  const section = pack.sections.find((entry) => entry.id === id)
  assert.ok(section, `section ${id} exists`)
  return section
}

const sources = richSources()

// 1. Each source gets its minimum; remainder is adaptive and deterministic.
const balanced = await buildContextPack({ query: 'handover release gate', limitTokens: 900, sources })
assert.equal(balanced.limitTokens, 900)
assert.equal(balanced.allocation.adaptive, true)
assert.equal(balanced.allocation.headerTokens + balanced.allocation.sectionBudgetTokens, 900)
assert.equal(balanced.allocation.maxSingleSourceShare, CONTEXT_PACK_MAX_SINGLE_SOURCE_SHARE)
for (const id of ['handovers', 'prompts', 'traces'] as const) {
  const section = sectionById(balanced, id)
  const expectedMin = Math.floor(balanced.allocation.sectionBudgetTokens * CONTEXT_PACK_SECTION_MIN_SHARE[id])
  assert.equal(section.minTokens, expectedMin, `${id} minTokens is the configured share of the section budget`)
  assert.ok(section.budgetTokens >= section.minTokens, `${id} budget covers its minimum`)
  assert.ok(section.budgetTokens > 0, `${id} gets budget`)
  assert.ok(section.included >= 1, `${id} includes at least one item`)
  assert.ok(section.budgetSharePct > 0)
  assert.ok(section.demand > 0)
}
assert.equal(
  balanced.sections.reduce((sum, section) => sum + section.budgetTokens, 0),
  balanced.allocation.sectionBudgetTokens,
  'allocated section budgets sum to the section budget',
)
assert.ok(
  balanced.sections.every((section) => section.priority >= 1 && section.priority <= 3),
  'priority values are adaptive ranks 1..3',
)
assert.deepEqual(new Set(balanced.sections.map((section) => section.priority)), new Set([1, 2, 3]))
const again = await buildContextPack({ query: 'handover release gate', limitTokens: 900, sources })
assert.equal(again.package, balanced.package, 'adaptive allocation is deterministic')
assert.equal(again.hash, balanced.hash)
assert.deepEqual(again.sections.map((section) => section.budgetTokens), balanced.sections.map((section) => section.budgetTokens))
assert.deepEqual(again.sections.map((section) => section.priority), balanced.sections.map((section) => section.priority))

// 2. Adaptive priority: a trace query gives traces the largest budget; a handover query gives handovers the largest.
const traceQuery = await buildContextPack({ query: 'fs_grep gateway grep search', limitTokens: 900, sources })
const handoverQuery = await buildContextPack({ query: 'handover release blocker', limitTokens: 900, sources })
const traceBudgetTraceQuery = sectionById(traceQuery, 'traces')
const handoverBudgetTraceQuery = sectionById(traceQuery, 'handovers')
const handoverBudgetHandoverQuery = sectionById(handoverQuery, 'handovers')
const traceBudgetHandoverQuery = sectionById(handoverQuery, 'traces')
assert.ok(traceBudgetTraceQuery.budgetTokens > handoverBudgetTraceQuery.budgetTokens, 'trace query gives traces more budget than handovers')
assert.equal(traceBudgetTraceQuery.priority, 1, 'trace section ranks first for a trace query')
assert.ok(handoverBudgetHandoverQuery.budgetTokens > traceBudgetHandoverQuery.budgetTokens, 'handover query gives handovers more budget than traces')
assert.equal(handoverBudgetHandoverQuery.priority, 1, 'handover section ranks first for a handover query')
assert.ok(traceBudgetTraceQuery.budgetTokens > traceBudgetHandoverQuery.budgetTokens, 'adaptive split changes trace budget with the query')
assert.ok(handoverBudgetHandoverQuery.budgetTokens > handoverBudgetTraceQuery.budgetTokens, 'adaptive split changes handover budget with the query')

// 3. No single source eats the whole limit: huge handover plus tiny prompts/traces.
const hugeSources: ContextPackSourceItem[] = [
  {
    id: 'huge-handover',
    section: 'handovers',
    timestamp: '2026-12-31T12:00:00.000Z',
    title: 'Handover: huge blocker',
    body: 'critical huge blocker detail '.repeat(200),
    importance: 2,
  },
  {
    id: 'tiny-prompt',
    section: 'prompts',
    timestamp: '2026-12-30T12:00:00.000Z',
    title: 'Prompt: tiny request',
    body: 'tiny prompt detail '.repeat(4),
    importance: 0.5,
  },
  {
    id: 'tiny-trace',
    section: 'traces',
    timestamp: '2026-12-29T12:00:00.000Z',
    title: 'Trace: tiny tool call',
    body: 'tiny trace detail '.repeat(4),
    importance: 0.5,
  },
]
const guarded = await buildContextPack({ query: 'huge blocker', limitTokens: 200, sources: hugeSources })
assert.ok(guarded.usedTokens <= 200, 'huge source stays inside the hard limit')
const guardMaxItem = Math.floor(200 * CONTEXT_PACK_MAX_SINGLE_SOURCE_SHARE)
for (const id of ['handovers', 'prompts', 'traces'] as const) {
  const section = sectionById(guarded, id)
  assert.ok(section.budgetTokens >= section.minTokens, `${id} keeps its minimum under a huge source`)
  assert.ok(section.included >= 1, `${id} still includes an item under a huge source`)
  assert.ok(section.budgetTokens < 200, `${id} does not get the whole limit while other sources have data`)
}
const hugeTraceSection = sectionById(guarded, 'traces')
assert.ok(hugeTraceSection.budgetTokens >= hugeTraceSection.minTokens && hugeTraceSection.minTokens > 0)
const hugeItem = guarded.clipped.find((item) => item.id === 'huge-handover')
if (hugeItem) assert.ok(hugeItem.includedTokens <= guardMaxItem, 'huge source line is capped at half the limit')
const hugeHandoverSection = sectionById(guarded, 'handovers')
assert.ok(hugeHandoverSection.tokens <= guardMaxItem, 'huge handover section cannot spend more than half the limit on one item')
assert.ok(guarded.package.includes('[prompts:tiny-prompt]'), 'tiny prompt survives a huge handover')
assert.ok(guarded.package.includes('[traces:tiny-trace]'), 'tiny trace survives a huge handover')

// 4. Empty data returns its budget to the remaining sources.
const noHandovers = await buildContextPack({
  query: 'handover release gate',
  limitTokens: 900,
  sources: sources.filter((source) => source.section !== 'handovers'),
})
const noHandoversSection = sectionById(noHandovers, 'handovers')
assert.equal(noHandoversSection.candidates, 0)
assert.equal(noHandoversSection.minTokens, 0, 'empty source reserves no minimum')
assert.equal(noHandoversSection.budgetTokens, 0, 'empty source gets no budget')
const promptsWithReturn = sectionById(noHandovers, 'prompts')
const tracesWithReturn = sectionById(noHandovers, 'traces')
assert.ok(
  promptsWithReturn.budgetTokens > sectionById(balanced, 'prompts').budgetTokens ||
    tracesWithReturn.budgetTokens > sectionById(balanced, 'traces').budgetTokens,
  'empty handovers budget returns to prompts/traces',
)
assert.equal(
  noHandovers.sections.reduce((sum, section) => sum + section.budgetTokens, 0),
  noHandovers.allocation.sectionBudgetTokens,
  'remaining sources share the whole section budget',
)
assert.ok(
  promptsWithReturn.budgetTokens >= Math.floor(noHandovers.allocation.sectionBudgetTokens * CONTEXT_PACK_SECTION_MIN_SHARE.prompts),
  'prompts keep their minimum after redistribution',
)
assert.ok(
  tracesWithReturn.budgetTokens >= Math.floor(noHandovers.allocation.sectionBudgetTokens * CONTEXT_PACK_SECTION_MIN_SHARE.traces),
  'traces keep their minimum after redistribution',
)
const onlyTraces = await buildContextPack({
  query: 'fs_grep gateway grep',
  limitTokens: 900,
  sources: sources.filter((source) => source.section === 'traces'),
})
assert.equal(sectionById(onlyTraces, 'handovers').budgetTokens, 0)
assert.equal(sectionById(onlyTraces, 'prompts').budgetTokens, 0)
assert.equal(sectionById(onlyTraces, 'traces').budgetTokens, onlyTraces.allocation.sectionBudgetTokens, 'single remaining source gets the whole section budget')

// 5. usedTokens matches gpt-tokenizer to the token; limits 200 and 4000 hold.
for (const limit of [200, 400, 900, 4000]) {
  const pack = await buildContextPack({ query: 'gateway handover release', limitTokens: limit, sources })
  const measured = await measureTokens(pack.package)
  assert.equal(pack.tokensMeasured, true, `limit ${limit}: tokens measured with tokenizer`)
  assert.equal(pack.tokenEstimate, 'gpt-tokenizer r50k_base')
  assert.equal(pack.usedTokens, measured.tokens, `limit ${limit}: usedTokens equals gpt-tokenizer count`)
  assert.ok(pack.usedTokens <= limit, `limit ${limit}: used tokens ${pack.usedTokens} never exceed ${limit}`)
  assert.equal(pack.remainingTokens, limit - pack.usedTokens)
  assert.equal(pack.usedTokens, (await measureTokens(pack.package)).tokens)
  assert.ok(pack.package.length > 0)
  assert.equal(pack.allocation.headerTokens + pack.allocation.sectionBudgetTokens, limit)
  for (const id of ['handovers', 'prompts', 'traces'] as const) {
    const section = sectionById(pack, id)
    assert.ok(section.budgetTokens >= section.minTokens, `limit ${limit}: ${id} keeps minimum`)
  }
}
const minLimit = await buildContextPack({ query: 'gateway handover release', limitTokens: 200, sources })
assert.ok(minLimit.usedTokens <= 200)
assert.equal(minLimit.usedTokens, (await measureTokens(minLimit.package)).tokens)
const maxLimit = await buildContextPack({ query: 'gateway handover release', limitTokens: 4000, sources })
assert.ok(maxLimit.usedTokens <= 4000)
assert.equal(maxLimit.usedTokens, (await measureTokens(maxLimit.package)).tokens)
assert.ok(maxLimit.usedTokens >= minLimit.usedTokens, 'larger hard limit uses at least as many tokens')

console.log(
  'PASS R598 allocation: minimum per source, single-source cap, empty-source return, adaptive priority, gpt-tokenizer match, limits 200 and 4000',
)
