/**
 * Root site accuracy data suite: the generated src/accuracy-data.ts must match
 * the committed reports, control.json, control12.json and the frozen query
 * files, including all nine measurement sets (control4–control12), the
 * control12 baseline vs after-fix split and the informational combined row.
 * The strict control12 validator is exercised with negative mutations so a
 * wrong type, range or mismatch cannot reach the page. Copy and section checks
 * cover all six languages, and the #quality anchor keeps #accuracy as an alias.
 *
 * Run from console/:
 *   npx tsx tests/site-accuracy-data.test.ts
 */
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

import { ACCURACY_COMBINED, ACCURACY_CONTROL12, ACCURACY_FACTS, ACCURACY_SETS } from '../../src/accuracy-data.ts'
import { QUALITY_EVAL } from '../../src/quality-eval-data.ts'
import { validateControl12Report } from '../../scripts/lib/control12-validation.mjs'

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..')

type Control12Report = {
  generatedAt?: string
  firstRun?: {
    id?: string
    role?: string
    file?: string
    sha256?: string
    queriesList?: unknown[]
    metrics?: Record<string, unknown>
  }
  'control12-after-fix'?: { metrics?: Record<string, unknown> }
  combined?: Record<string, unknown>
}

const clone = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T

async function main(): Promise<void> {
  const expected = [
    { id: 'control4', queries: 60, hits: 26, top1: 0.433, top3: 0.683, mrr: 0.556, noTool: 6, noToolCorrect: 4, typos: 15, date: '2026-12-16' },
    { id: 'control5', queries: 63, hits: 36, top1: 0.571, top3: 0.73, mrr: 0.674, noTool: 5, noToolCorrect: 4, typos: 18, date: '2026-12-16' },
    { id: 'control6', queries: 60, hits: 44, top1: 0.733, top3: 0.767, mrr: 0.747, noTool: 6, noToolCorrect: 5, typos: 26, date: '2026-12-16' },
    { id: 'control7', queries: 60, hits: 56, top1: 0.933, top3: 0.983, mrr: 0.956, noTool: 6, noToolCorrect: 5, typos: 19, date: '2026-12-16' },
    { id: 'control8', queries: 60, hits: 55, top1: 0.917, top3: 0.933, mrr: 0.93, noTool: 6, noToolCorrect: 5, typos: 19, date: '2026-12-16' },
    { id: 'control9', queries: 60, hits: 54, top1: 0.9, top3: 0.967, mrr: 0.934, noTool: 6, noToolCorrect: 6, typos: 19, date: '2026-12-16' },
    { id: 'control10', queries: 70, hits: 40, top1: 0.571, top3: 0.729, mrr: 0.659, noTool: 10, noToolCorrect: 10, typos: 18, date: '2026-12-16' },
    { id: 'control11', queries: 70, hits: 52, top1: 0.743, top3: 0.814, mrr: 0.777, noTool: 10, noToolCorrect: 9, typos: 18, date: '2026-12-16' },
    { id: 'control12', queries: 72, hits: 42, top1: 0.583, top3: 0.722, mrr: 0.641, noTool: 12, noToolCorrect: 12, typos: 27, date: '2026-12-17' },
  ]

  assert.equal(ACCURACY_FACTS.measured, true, 'accuracy data must be marked measured')
  assert.equal(ACCURACY_SETS.length, 9, 'nine measurement sets are shown')
  assert.equal(ACCURACY_FACTS.sets, 9)
  assert.equal(ACCURACY_FACTS.totalQueries, 575)
  assert.equal(ACCURACY_FACTS.languages, 6)
  assert.equal(ACCURACY_FACTS.first, 0.433)
  assert.equal(ACCURACY_FACTS.last, 0.583)
  assert.equal(ACCURACY_FACTS.gain, 0.417, 'gain is control12 after-fix minus its blind baseline')
  assert.equal(ACCURACY_FACTS.latestAfterFix, 1)
  assert.equal(ACCURACY_FACTS.latestNoToolCorrect, 12)
  assert.equal(ACCURACY_FACTS.latestNoToolTotal, 12)
  assert.equal(ACCURACY_FACTS.noToolMin, 5)
  assert.equal(ACCURACY_FACTS.noToolMax, 12)
  assert.equal(ACCURACY_FACTS.typoMin, 15)
  assert.equal(ACCURACY_FACTS.typoMax, 27)
  assert.equal(ACCURACY_FACTS.measuredAt, '2026-12-17')
  assert.equal(ACCURACY_FACTS.combinedSets, 12)
  assert.equal(ACCURACY_FACTS.combinedQueries, 755)
  assert.equal(ACCURACY_FACTS.combinedTop1, 0.987)
  assert.equal(ACCURACY_FACTS.combinedTop3, 0.999)
  assert.equal(ACCURACY_FACTS.combinedMrr, 0.992)
  assert.equal(ACCURACY_FACTS.combinedNoToolCorrect, 97)
  assert.equal(ACCURACY_FACTS.combinedNoToolTotal, 97)

  let totalQueries = 0
  for (const [index, row] of ACCURACY_SETS.entries()) {
    const source = expected[index]
    assert.ok(source, `expected row ${index}`)
    assert.equal(row.id, source.id)
    assert.equal(row.queries, source.queries)
    assert.equal(row.hits, source.hits)
    assert.equal(row.top1, source.top1)
    assert.equal(row.top3, source.top3)
    assert.equal(row.mrr, source.mrr)
    assert.equal(row.noTool, source.noTool)
    assert.equal(row.noToolCorrect, source.noToolCorrect)
    assert.equal(row.noToolTotal, source.noTool)
    assert.equal(row.typos, source.typos)
    assert.equal(row.languages, 6)
    assert.equal(row.date, source.date)
    assert.equal(Number((row.hits / row.queries).toFixed(3)), row.top1)
    assert.deepEqual(row.baseline, {
      top1: source.top1,
      top3: source.top3,
      mrr: source.mrr,
      noToolCorrect: source.noToolCorrect,
      noToolTotal: source.noTool,
    })
    assert.deepEqual(row.afterFix, {
      top1: 1,
      top3: 1,
      mrr: 1,
      noToolCorrect: source.noTool,
      noToolTotal: source.noTool,
    })
    totalQueries += row.queries
  }
  assert.equal(totalQueries, 575)

  // control12 is the frozen R84 set for feedback, server discovery and context.
  assert.equal(ACCURACY_CONTROL12.id, 'control12')
  assert.equal(ACCURACY_CONTROL12.queries, 72)
  assert.equal(ACCURACY_CONTROL12.hits, 42)
  assert.equal(ACCURACY_CONTROL12.date, '2026-12-17')
  assert.equal(ACCURACY_CONTROL12.file, 'scripts/agent-ux-control12-queries.json')
  assert.match(ACCURACY_CONTROL12.sha256, /^[0-9a-f]{64}$/)
  assert.deepEqual(ACCURACY_CONTROL12.baseline, {
    top1: 0.583,
    top3: 0.722,
    mrr: 0.641,
    noToolCorrect: 12,
    noToolTotal: 12,
  })
  assert.deepEqual(ACCURACY_CONTROL12.afterFix, {
    top1: 1,
    top3: 1,
    mrr: 1,
    noToolCorrect: 12,
    noToolTotal: 12,
  })
  assert.deepEqual(ACCURACY_COMBINED, {
    sets: 12,
    queries: 755,
    top1: 0.987,
    top3: 0.999,
    mrr: 0.992,
    noToolCorrect: 97,
    noToolTotal: 97,
    misses: 10,
  })

  const queryPath = join(root, 'console', 'scripts', 'agent-ux-control12-queries.json')
  const queryRaw = await readFile(queryPath, 'utf8')
  const queryDoc = JSON.parse(queryRaw) as {
    queries: Array<{ lang: string; kind?: string; tags?: string[]; expected?: string[] }>
  }
  assert.equal(queryDoc.queries.length, 72)
  const langs = new Set(queryDoc.queries.map((query) => query.lang))
  assert.deepEqual([...langs].sort(), ['de', 'en', 'es', 'fr', 'pl', 'uk'])
  for (const lang of langs) {
    assert.equal(queryDoc.queries.filter((query) => query.lang === lang).length, 12, `${lang} has 12 queries`)
  }
  const noTool = queryDoc.queries.filter(
    (query) =>
      String(query.kind ?? '').includes('no_tool') ||
      (query.tags ?? []).includes('no_tool') ||
      (query.expected?.length ?? 0) === 0,
  ).length
  const typos = queryDoc.queries.filter(
    (query) => (query.tags ?? []).includes('typo') || String(query.kind ?? '').includes('typo'),
  ).length
  assert.equal(noTool, 12)
  assert.equal(typos, 27)
  const sidecar = (await readFile(`${queryPath}.sha256`, 'utf8')).trim().split(/\s+/)[0]
  const computed = createHash('sha256').update(queryRaw).digest('hex')
  assert.equal(sidecar, computed, 'control12 sidecar checksum matches the query file')
  assert.equal(ACCURACY_CONTROL12.sha256, computed)

  const controlJson = JSON.parse(
    await readFile(join(root, 'console', 'docs', 'proof-agent-ux', 'control.json'), 'utf8'),
  ) as {
    sets: Array<{ id: string; role: string; sha256: string; queries: number }>
    combined: Record<string, number>
  }
  const control12 = controlJson.sets.find((set) => set.id === 'control12')
  assert.ok(control12, 'control.json lists control12')
  assert.equal(control12.role, 'measurement')
  assert.equal(control12.queries, 72)
  assert.equal(control12.sha256, computed)
  assert.equal(controlJson.sets.length, 12)

  const report = JSON.parse(
    await readFile(join(root, 'console', 'docs', 'proof-agent-ux', 'control12.json'), 'utf8'),
  ) as Control12Report
  const docsFirst = { top1: 0.583, top3: 0.722, mrr: 0.641, noToolCorrect: 12, noToolTotal: 12 }
  const afterFix = { top1: 1, top3: 1, mrr: 1, noToolCorrect: 12, noToolTotal: 12 }
  assert.deepEqual(
    validateControl12Report(report, {
      sha256: computed,
      queryCount: 72,
      noToolTotal: 12,
      noToolCorrect: 12,
      docsFirst,
      expectedAfterFix: afterFix,
      combinedExpected: controlJson.combined,
    }),
    [],
    'the committed control12 report passes the strict validator',
  )

  // Negative tests: wrong type, out-of-range values, bad role/hash, missing
  // date, no-tool overflow and disagreements with docs/control.json all fail.
  const mutations: Array<[string, (value: Control12Report) => void, Record<string, unknown>?]> = [
    ['string top1', (value) => { value.firstRun!.metrics!.top1 = '0.583' }],
    ['out-of-range top3', (value) => { value.firstRun!.metrics!.top3 = 1.2 }],
    ['no-tool overflow', (value) => { value.firstRun!.metrics!.noToolCorrect = 13 }],
    ['wrong role', (value) => { value.firstRun!.role = 'tuning' }],
    ['bad sha256', (value) => { value.firstRun!.sha256 = 'abc' }],
    ['missing generatedAt', (value) => { delete value.generatedAt }],
    ['docs mismatch', (value) => { value.firstRun!.metrics!.top1 = 0.593 }, { docsFirst }],
    ['after-fix mismatch', (value) => { value['control12-after-fix']!.metrics!.mrr = 0.9 }, { expectedAfterFix: afterFix }],
    ['combined mismatch', (value) => { value.combined!.top1 = 0.9 }, { combinedExpected: controlJson.combined }],
  ]
  for (const [name, mutate, options] of mutations) {
    const bad = clone(report)
    mutate(bad)
    const problems = validateControl12Report(bad, options ?? {})
    assert.ok(problems.length > 0, `control12 validator rejects ${name}`)
  }

  for (const doc of ['console/docs/agent-ux.md', 'console/docs/proof-agent-ux/eval.md']) {
    const text = (await readFile(join(root, doc), 'utf8')).replace(/\s+/g, ' ')
    assert.ok(text.includes('top-1 0.583 (42/72'), `${doc} records the control12 first run`)
    assert.ok(text.includes('top-3 0.722'), `${doc} records control12 top-3`)
    assert.ok(text.includes('MRR 0.641'), `${doc} records control12 MRR`)
    assert.ok(text.includes('no-tool 12/12'), `${doc} records control12 no-tool 12/12`)
  }
  const control12Md = await readFile(join(root, 'console', 'docs', 'proof-agent-ux', 'control12.md'), 'utf8')
  assert.ok(control12Md.includes('top-1: 0.583 (42/72) | top-3: 0.722 | MRR: 0.641 | no-tool: 12/12'))
  assert.ok(control12Md.includes('top-1: 1.000 (72/72) | top-3: 1.000 | MRR: 1.000 | no-tool: 12/12'))

  const generated = await readFile(join(root, 'src', 'accuracy-data.ts'), 'utf8')
  assert.ok(generated.includes('agent-ux-control{4,5,6,7,8,9,10,11,12}-queries.json'))
  assert.ok(generated.includes('afterFix'))
  assert.ok(generated.includes("id: 'control12', queries: 72, hits: 42, top1: 0.583, top3: 0.722, mrr: 0.641"))
  assert.ok(generated.includes('totalQueries: 575'))
  assert.ok(generated.includes('combinedQueries: 755'))
  assert.ok(generated.includes('gain: 0.417'))

  const section = await readFile(join(root, 'src', 'sections', 'Accuracy.tsx'), 'utf8')
  assert.ok(section.includes('ACCURACY_SETS') && section.includes('ACCURACY_FACTS'))
  assert.ok(section.includes('ACCURACY_CONTROL12') && section.includes('ACCURACY_COMBINED'))
  assert.ok(section.includes('id="quality"'))
  assert.ok(section.includes('id="accuracy"'), '#accuracy remains as a backward-compatible anchor')
  const chart = await readFile(join(root, 'src', 'components', 'charts', 'AccuracyChart.tsx'), 'utf8')
  assert.ok((chart.match(/bar: 'var\(--color-/g) ?? []).length >= 6, 'chart has six palette tones')
  const control12Chart = await readFile(join(root, 'src', 'components', 'charts', 'Control12Chart.tsx'), 'utf8')
  assert.ok(control12Chart.includes('data-control12-chart'))
  assert.ok(control12Chart.includes('metric.baseline') && control12Chart.includes('metric.afterFix'))
  const learning = await readFile(join(root, 'src', 'sections', 'Learning.tsx'), 'utf8')
  assert.ok(learning.includes('data-learning-capabilities'))

  for (const code of ['en', 'pl', 'de', 'es', 'fr', 'uk']) {
    const copy = await readFile(join(root, 'src', 'i18n', 'copy', `lazy-${code}.ts`), 'utf8')
    assert.ok(copy.includes('accuracy: {'), `${code} copy has the accuracy block`)
    assert.ok(!copy.includes('latestLabel:'), `${code} copy has no stale latestLabel`)
    for (const key of ['control10:', 'control11:', 'control12:']) {
      assert.ok(copy.includes(key), `${code} copy describes ${key}`)
    }
    for (const key of ['control12Note:', 'combinedNote:', 'control12Legend:', 'control12Metrics:']) {
      assert.ok(copy.includes(key), `${code} copy has ${key}`)
    }
    assert.ok(copy.includes('ACCURACY_CONTROL12.baseline.top1'), `${code} copy uses control12 baseline data`)
    assert.ok(copy.includes('ACCURACY_CONTROL12.afterFix.top1'), `${code} copy uses control12 after-fix data`)
    assert.ok(copy.includes('ACCURACY_FACTS.combinedQueries'), `${code} copy uses combined data`)
    assert.ok(copy.includes('capabilitiesTitle:'), `${code} learning copy has capability mentions`)
    for (const marker of [
      'submit_feedback',
      '/.well-known/agent-feedback',
      'GET /api/feedback',
      '/server-card',
      '/.well-known/ai-catalog.json',
      'skills/list',
      'skills/get',
      'promoted',
      'resources/read',
      '?view=feedback',
      'range=week',
      'traces:read',
      'resource_link',
      'agentenv://artifacts/<id>/content',
      '?largeResults=complete',
      'GET /api/artifacts/',
      'RESULT_TOO_LARGE',
      'events/list',
      'events/poll',
      'events/stream',
      'notifications/events/end',
      'events/subscribe',
      'AGENT_ENV_EVENTS_WEBHOOK_ENABLED=1',
      'webhook-signature',
      'events/deliveries',
      'events/replay',
      'notifications/events/list_changed',
      'webhookId',
      'replay: true',
    ]) {
      assert.ok(copy.includes(marker), `${code} learning copy mentions ${marker}`)
    }
  }
  const english = await readFile(join(root, 'src', 'i18n', 'copy', 'lazy-en.ts'), 'utf8')
  assert.ok(english.includes('Blind baseline'))
  assert.ok(english.includes('not unseen-user evidence'))
  assert.ok(english.includes('not a blind first-run result'))
  assert.ok(english.includes('control12'))
  assert.ok(english.includes('Agent feedback'))
  assert.ok(english.includes('never a silent preview'))
  assert.ok(english.includes('Off by default; signed, logged and replayable'))
  assert.ok(english.includes('Events for the agent'))
  assert.ok(english.includes('Signed webhooks with log and replay'))
  assert.ok(english.includes('events/deliveries logs each light attempt'))
  assert.ok(english.includes('never stores the event body, URL, secret or headers'))
  assert.ok(english.includes('limited to 10 events per minute per token by default'))
  assert.ok(english.includes('computed by the API for the active range and filters'))
  assert.ok(!english.includes('six new, frozen sets'))

  // R231 / T27: the site quality data must match the frozen task set and its
  // .sha256 sidecar. The first real-model result stays pending key; the fake
  // fixture is explicitly not a model measurement.
  const taskPath = join(root, 'console', 'scripts', 'real-model-eval-tasks.json')
  const taskRaw = await readFile(taskPath, 'utf8')
  const taskDoc = JSON.parse(taskRaw) as {
    tasks: Array<{ id: string; category: string }>
    config: { provider: string; defaultModel: string; temperature: number; maxTokens: number; maxTurns: number }
  }
  const taskSidecar = (await readFile(`${taskPath}.sha256`, 'utf8')).trim().split(/\s+/)[0]
  const taskHash = createHash('sha256').update(taskRaw).digest('hex')
  assert.equal(taskSidecar, taskHash, 'R231 task-set sidecar matches the JSON bytes')
  assert.equal(QUALITY_EVAL.sha256, taskHash, 'site quality data uses the frozen task-set hash')
  assert.equal(QUALITY_EVAL.tasks, 17)
  assert.equal(taskDoc.tasks.length, QUALITY_EVAL.tasks)
  assert.equal(new Set(taskDoc.tasks.map((task) => task.id)).size, QUALITY_EVAL.tasks)
  const counts = new Map<string, number>()
  for (const task of taskDoc.tasks) counts.set(task.category, (counts.get(task.category) ?? 0) + 1)
  assert.deepEqual(
    QUALITY_EVAL.categories.map((category) => ({ id: category.id, count: category.count })),
    ['search', 'select', 'args', 'read', 'chain'].map((id) => ({ id, count: counts.get(id) ?? 0 })),
  )
  assert.deepEqual(
    QUALITY_EVAL.categories.map((category) => category.count),
    [3, 3, 4, 3, 4],
  )
  assert.equal(QUALITY_EVAL.categories.reduce((sum, category) => sum + category.count, 0), QUALITY_EVAL.tasks)
  assert.equal(QUALITY_EVAL.settings.provider, taskDoc.config.provider)
  assert.equal(QUALITY_EVAL.settings.model, taskDoc.config.defaultModel)
  assert.equal(QUALITY_EVAL.settings.temperature, taskDoc.config.temperature)
  assert.equal(QUALITY_EVAL.settings.maxTokens, taskDoc.config.maxTokens)
  assert.equal(QUALITY_EVAL.settings.maxTurns, taskDoc.config.maxTurns)
  assert.equal(QUALITY_EVAL.settings.model, 'gpt-4o-mini')
  assert.equal(QUALITY_EVAL.settings.temperature, 0)
  assert.equal(QUALITY_EVAL.settings.maxTokens, 1600)
  assert.equal(QUALITY_EVAL.settings.maxTurns, 8)
  assert.equal(QUALITY_EVAL.firstResult.status, 'pending_key')
  assert.equal(QUALITY_EVAL.firstResult.label, 'pending key')
  assert.equal(QUALITY_EVAL.firstResult.passed, null)
  assert.equal(QUALITY_EVAL.firstResult.failed, null)
  assert.equal(QUALITY_EVAL.firstResult.average, null)
  assert.equal(QUALITY_EVAL.fixture.status, 'fixture_not_model')
  assert.equal(QUALITY_EVAL.fixture.passed, 17)
  assert.equal(QUALITY_EVAL.fixture.tasks, 17)
  assert.notEqual(QUALITY_EVAL.firstResult.status, QUALITY_EVAL.fixture.status)
  const proof = await readFile(join(root, 'console', 'docs', 'proof', 'r231-r33-real-model-eval.md'), 'utf8')
  assert.ok(proof.includes('pending key'), 'R231 proof keeps the pending key result')
  assert.ok(proof.includes('77befb3a52bc0af57b75b68943da0fff168042adc7c0dde0e1bbe205264e5600'))
  assert.ok(proof.includes('FAKE fixture'), 'R231 proof labels the fake run as a fixture')

  const qualitySection = await readFile(join(root, 'src', 'sections', 'Accuracy.tsx'), 'utf8')
  assert.ok(qualitySection.includes('data-quality-eval'))
  assert.ok(qualitySection.includes('QUALITY_EVAL'))
  assert.ok(qualitySection.includes('TaskSetChart'))
  assert.ok(qualitySection.includes('QUALITY_EVAL.firstResult.label'), 'the page renders the pending key status from data')
  assert.ok(qualitySection.includes('QUALITY_EVAL.sha256'), 'the page shows the full task-set hash in details')
  assert.ok(qualitySection.includes('<details'), 'the full hash sits in a details block')
  const taskChart = await readFile(join(root, 'src', 'components', 'charts', 'TaskSetChart.tsx'), 'utf8')
  assert.ok(taskChart.includes('useDraw'), 'task chart animation respects prefers-reduced-motion through useDraw')
  assert.ok(taskChart.includes('data-task-set-chart'))
  assert.ok((taskChart.match(/bar: 'var\(--color-/g) ?? []).length >= 5, 'task chart has five palette tones')
  for (const code of ['en', 'pl', 'de', 'es', 'fr', 'uk']) {
    const copy = await readFile(join(root, 'src', 'i18n', 'copy', `lazy-${code}.ts`), 'utf8')
    assert.ok(copy.includes('eval: {'), `${code} copy has the quality-eval block`)
    assert.ok(copy.includes('QUALITY_EVAL.tasks'), `${code} copy uses R231 task count`)
    assert.ok(copy.includes('pending key'), `${code} copy names the pending key status`)
    assert.ok(copy.includes('fixtureNote:'), `${code} copy labels the fixture as not a model measurement`)
    assert.ok(copy.includes('rulesTitle:'), `${code} copy states the publication rule`)
  }
  const englishEval = await readFile(join(root, 'src', 'i18n', 'copy', 'lazy-en.ts'), 'utf8')
  for (const foreign of ['Oczekiwanie na klucz', 'Atrapa (fixture)', 'Sukces zadań', 'Wyszukiwanie']) {
    assert.ok(!englishEval.includes(foreign), `English copy has no Polish QA fallback: ${foreign}`)
  }
  assert.ok(englishEval.includes('Fixture · not a model measurement'))
  assert.ok(englishEval.includes('Pending key'))

  console.log(
    'site accuracy data tests passed: 9 sets, 575 queries, control4 0.433 -> control12 0.583 baseline -> 1.000 after fix, combined 755 queries, control12 validator negative cases; R231 quality eval: 17 frozen tasks, 3/3/4/3/4, hash matches, pending key, fixture labelled, 6 languages',
  )
}

main().catch((error) => {
  console.error(error)
  process.exit(1)
})
