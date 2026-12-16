/**
 * Root site accuracy data suite: the generated src/accuracy-data.ts must match
 * the committed first-run reports and the frozen query files, including the
 * sixth set control9, and the section copy must show six sets in all six
 * languages. After-fix reruns stay out of the chart.
 *
 * Run from console/:
 *   npx tsx tests/site-accuracy-data.test.ts
 */
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

import { ACCURACY_FACTS, ACCURACY_SETS } from '../../src/accuracy-data.ts'

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..')

async function main(): Promise<void> {
  const expected = [
    { id: 'control4', queries: 60, hits: 26, top1: 0.433, noTool: 6, typos: 15 },
    { id: 'control5', queries: 63, hits: 36, top1: 0.571, noTool: 5, typos: 18 },
    { id: 'control6', queries: 60, hits: 44, top1: 0.733, noTool: 6, typos: 26 },
    { id: 'control7', queries: 60, hits: 56, top1: 0.933, noTool: 6, typos: 19 },
    { id: 'control8', queries: 60, hits: 55, top1: 0.917, noTool: 6, typos: 19 },
    { id: 'control9', queries: 60, hits: 54, top1: 0.9, noTool: 6, typos: 19 },
  ]

  assert.equal(ACCURACY_FACTS.measured, true, 'accuracy data must be marked measured')
  assert.equal(ACCURACY_SETS.length, 6, 'six measurement sets are shown')
  assert.equal(ACCURACY_FACTS.sets, 6)
  assert.equal(ACCURACY_FACTS.totalQueries, 363)
  assert.equal(ACCURACY_FACTS.languages, 6)
  assert.equal(ACCURACY_FACTS.first, 0.433)
  assert.equal(ACCURACY_FACTS.last, 0.9)
  assert.equal(ACCURACY_FACTS.gain, 0.467)
  assert.equal(ACCURACY_FACTS.latestNoToolCorrect, 6)
  assert.equal(ACCURACY_FACTS.latestNoToolTotal, 6)
  assert.equal(ACCURACY_FACTS.noToolMin, 5)
  assert.equal(ACCURACY_FACTS.noToolMax, 6)
  assert.equal(ACCURACY_FACTS.typoMin, 15)
  assert.equal(ACCURACY_FACTS.typoMax, 26)
  assert.equal(ACCURACY_FACTS.measuredAt, '2026-12-16')

  let totalQueries = 0
  for (const [index, row] of ACCURACY_SETS.entries()) {
    const source = expected[index]
    assert.ok(source, `expected row ${index}`)
    assert.equal(row.id, source.id)
    assert.equal(row.queries, source.queries)
    assert.equal(row.hits, source.hits)
    assert.equal(row.top1, source.top1)
    assert.equal(row.noTool, source.noTool)
    assert.equal(row.typos, source.typos)
    assert.equal(row.languages, 6)
    assert.equal(row.date, '2026-12-16')
    assert.equal(Number((row.hits / row.queries).toFixed(3)), row.top1)
    totalQueries += row.queries
  }
  assert.equal(totalQueries, 363)

  // control9 is the frozen support-chat shorthand and runbook FAQ set.
  const queryPath = join(root, 'console', 'scripts', 'agent-ux-control9-queries.json')
  const queryRaw = await readFile(queryPath, 'utf8')
  const queryDoc = JSON.parse(queryRaw) as {
    role: string
    frozenAt: string
    queries: Array<{ lang: string; kind?: string; tags?: string[] }>
  }
  assert.equal(queryDoc.role, 'measurement')
  assert.equal(queryDoc.frozenAt, '2026-12-16')
  assert.equal(queryDoc.queries.length, 60)
  const langs = new Set(queryDoc.queries.map((query) => query.lang))
  assert.deepEqual([...langs].sort(), ['de', 'en', 'es', 'fr', 'pl', 'uk'])
  for (const lang of langs) {
    assert.equal(queryDoc.queries.filter((query) => query.lang === lang).length, 10, `${lang} has 10 queries`)
  }
  const noTool = queryDoc.queries.filter(
    (query) => String(query.kind ?? '').includes('no_tool') || (query.tags ?? []).includes('no_tool'),
  ).length
  const typos = queryDoc.queries.filter(
    (query) => (query.tags ?? []).includes('typo') || String(query.kind ?? '').includes('typo'),
  ).length
  assert.equal(noTool, 6)
  assert.equal(typos, 19)
  const sidecar = (await readFile(`${queryPath}.sha256`, 'utf8')).trim().split(/\s+/)[0]
  const computed = createHash('sha256').update(queryRaw).digest('hex')
  assert.equal(sidecar, computed, 'control9 sidecar checksum matches the query file')

  const controlJson = JSON.parse(
    await readFile(join(root, 'console', 'docs', 'proof-agent-ux', 'control.json'), 'utf8'),
  ) as { sets: Array<{ id: string; role: string; sha256: string; queries: number }> }
  const control9 = controlJson.sets.find((set) => set.id === 'control9')
  assert.ok(control9, 'control.json lists control9')
  assert.equal(control9.role, 'measurement')
  assert.equal(control9.queries, 60)
  assert.equal(control9.sha256, computed)

  for (const doc of ['console/docs/agent-ux.md', 'console/docs/proof-agent-ux/eval.md']) {
    const text = (await readFile(join(root, doc), 'utf8')).replace(/\s+/g, ' ')
    assert.ok(text.includes('First-run result: top-1 0.900 (54/60'), `${doc} records the control9 first run`)
    assert.ok(text.includes('no-tool 6/6'), `${doc} records control9 no-tool 6/6`)
  }

  const generated = await readFile(join(root, 'src', 'accuracy-data.ts'), 'utf8')
  assert.ok(generated.includes('agent-ux-control{4,5,6,7,8,9}-queries.json'))
  assert.ok(generated.includes('after-fix'))
  assert.ok(generated.includes("id: 'control9', queries: 60, hits: 54, top1: 0.9"))
  assert.ok(generated.includes('totalQueries: 363'))

  const section = await readFile(join(root, 'src', 'sections', 'Accuracy.tsx'), 'utf8')
  assert.ok(section.includes('ACCURACY_SETS') && section.includes('ACCURACY_FACTS'))
  assert.ok(section.includes('id="accuracy"'))
  const chart = await readFile(join(root, 'src', 'components', 'charts', 'AccuracyChart.tsx'), 'utf8')
  assert.ok((chart.match(/bar: 'var\(--color-/g) ?? []).length >= 6, 'chart has six palette tones')

  for (const code of ['en', 'pl', 'de', 'es', 'fr', 'uk']) {
    const copy = await readFile(join(root, 'src', 'i18n', 'copy', `lazy-${code}.ts`), 'utf8')
    assert.ok(copy.includes('accuracy: {'), `${code} copy has the accuracy block`)
    assert.ok(copy.includes('control9:'), `${code} copy describes control9`)
    assert.match(copy, /latestLabel: '[^']*control9'/, `${code} latest label names control9`)
    assert.match(copy, /gainLabel: '[^']*control9'/, `${code} gain label ends at control9`)
    assert.ok(copy.includes('ACCURACY_FACTS.totalQueries'), `${code} copy reads the total query count`)
    assert.ok(!/latestLabel: '[^']*control8'/.test(copy), `${code} latest label is not control8`)
  }
  const english = await readFile(join(root, 'src', 'i18n', 'copy', 'lazy-en.ts'), 'utf8')
  assert.ok(english.includes('six new, frozen sets'))
  assert.ok(english.includes('six fresh sets'))
  assert.ok(english.includes('six fixed sets'))
  assert.ok(english.includes('support-chat shorthand and runbook questions'))

  console.log(
    'site accuracy data tests passed: 6 sets, 363 queries, control4 0.433 -> control9 0.900, gain +0.467',
  )
}

main().catch((error) => {
  console.error(error)
  process.exit(1)
})
