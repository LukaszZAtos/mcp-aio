/**
 * Guards the tool-search quality route data against the repository reports.
 * The view reads one generated module; this test rebuilds it from
 * `docs/proof-agent-ux/control.json`, `docs/agent-ux.md` and the query files,
 * and requires an exact match. It also checks the report document carries the
 * first-run metrics so the two documents cannot drift silently.
 *
 * Run from console/:
 *   npx tsx tests/tool-search-quality.test.ts
 */
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

import { buildToolSearchQuality, renderQualityModule } from '../scripts/lib/tool-search-quality.mts'
import {
  TOOL_SEARCH_QUALITY_GENERATED_AT,
  TOOL_SEARCH_QUALITY_SETS,
  TOOL_SEARCH_QUALITY_SOURCE,
} from '../src/lib/tool-search-quality.ts'

const consoleRoot = process.cwd()
const data = buildToolSearchQuality(consoleRoot)

assert.equal(TOOL_SEARCH_QUALITY_GENERATED_AT, data.generatedAt, 'generated timestamp must match control.json')
assert.equal(TOOL_SEARCH_QUALITY_SOURCE, data.source, 'source note must match the generator')
assert.deepEqual(
  JSON.parse(JSON.stringify(TOOL_SEARCH_QUALITY_SETS)),
  JSON.parse(JSON.stringify(data.sets)),
  'src/lib/tool-search-quality.ts must match the reports; run npx tsx scripts/generate-tool-search-quality.mts',
)
assert.equal(
  readFileSync(join(consoleRoot, 'src', 'lib', 'tool-search-quality.ts'), 'utf8'),
  renderQualityModule(data),
  'module text must be the generated output',
)

const report = JSON.parse(
  readFileSync(join(consoleRoot, 'docs', 'proof-agent-ux', 'control.json'), 'utf8'),
) as {
  sets: Array<{
    id: string
    role: string
    queries: number
    file: string
    metrics: { top1: number; top3: number; mrr: number; noToolCorrect: number; noToolTotal: number }
  }>
}
const evalReport = readFileSync(join(consoleRoot, 'docs', 'proof-agent-ux', 'eval.md'), 'utf8')
const agentUx = readFileSync(join(consoleRoot, 'docs', 'agent-ux.md'), 'utf8')

assert.equal(TOOL_SEARCH_QUALITY_SETS.length, report.sets.length, 'every control set is shown')
for (const [index, set] of TOOL_SEARCH_QUALITY_SETS.entries()) {
  const source = report.sets[index]!
  assert.equal(set.id, source.id)
  assert.equal(set.role, source.role)
  assert.equal(set.queries, source.queries)
  assert.equal(set.file, source.file)
  assert.equal(set.afterFix.top1, Math.round(source.metrics.top1 * 1000) / 1000)
  assert.equal(set.afterFix.top3, Math.round(source.metrics.top3 * 1000) / 1000)
  assert.equal(set.afterFix.mrr, Math.round(source.metrics.mrr * 1000) / 1000)
  assert.equal(set.afterFix.noToolCorrect, source.metrics.noToolCorrect)
  assert.equal(set.afterFix.noToolTotal, source.metrics.noToolTotal)
  if (set.role === 'measurement') {
    assert.ok(set.firstRun, `${set.id} has a first-run result`)
    assert.ok(agentUx.includes(set.id), `docs/agent-ux.md describes ${set.id}`)
    assert.ok(
      agentUx.includes(`top-1 ${set.firstRun.top1.toFixed(3)}`) ||
        agentUx.includes(`top-1 ${set.firstRun.top1}`),
      `${set.id} first-run top-1 is recorded in docs/agent-ux.md`,
    )
    if (set.id !== 'control4') {
      assert.ok(
        evalReport.includes(`top-1 ${set.firstRun.top1.toFixed(3)}`),
        `${set.id} first-run top-1 is recorded in docs/proof-agent-ux/eval.md`,
      )
    }
  } else {
    assert.equal(set.firstRun, null, 'tuning sets have no first-run evidence column')
  }
}

console.log('tool-search quality data matches control.json, eval.md and agent-ux.md')
