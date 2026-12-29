/**
 * Root site R238 data suite: the Continuous Improvement (R226) and operator
 * cost alerts (R223) section must show only facts from the repository, with
 * honest labels for demo/sample data, full six-language copy and no invented
 * live measurement. Run from console/:
 *   npx tsx tests/site-improvement-data.test.ts
 */
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

import {
  ALERT_FACTS,
  FORECAST_SAMPLES,
  IMPROVEMENT_FACTS,
  IMPROVEMENT_TOOLS,
} from '../../src/improvement-data.ts'
import { SAMPLE_TOKEN_BUDGET } from '../../src/mcp-apps-data.ts'
import { readServerSource } from './server-source.js'

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..')
const read = (path: string) => readFile(join(root, path), 'utf8')

const POLISH_ONLY = /[ąćęłńśźżĄĆĘŁŃŚŹŻ]/
const POLISH_GUARDS = ['Ulepszanie', 'Każda zmiana', 'Alerty kosztowe', 'Dane przykładowe', 'Narzędzia, magazyn']

function shape(value: unknown): unknown {
  if (Array.isArray(value)) return ['array', value.length, value.length ? shape(value[0]) : null]
  if (value && typeof value === 'object') {
    return Object.fromEntries(
      Object.entries(value as Record<string, unknown>)
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([key, item]) => [key, shape(item)]),
    )
  }
  return typeof value
}

async function main(): Promise<void> {
  const [envSource, serverSource, guide, proof226, runbook, demo, storeSource, runtimeSource, toolsSource, forecastSource, alertsSource, section, layouts, home] =
    await Promise.all([
      read('console/agent-env-mcp-server/src/tools/env.ts'),
      readServerSource(join(root, 'console', 'server.ts')),
      read('console/docs/continuous-improvement.md'),
      read('console/docs/proof/r226-continuous-improvement.md'),
      read('console/docs/operator-runbook.md'),
      read('console/scripts/continuous-improvement-demo.mts'),
      read('console/agent-env-mcp-server/src/store/continuous-improvement.ts'),
      read('console/agent-env-mcp-server/src/runtime.ts'),
      read('console/agent-env-mcp-server/src/tools/continuous-improvement.ts'),
      read('console/agent-env-mcp-server/src/lib/token-period-budget.ts'),
      read('console/agent-env-mcp-server/src/lib/operator-alerts.ts'),
      read('src/sections/Improvement.tsx'),
      read('src/sections/layouts.ts'),
      read('src/pages/Home.tsx'),
    ])

  // R226: the three tools live in optimization_journal, the store and the API are real.
  assert.equal(IMPROVEMENT_FACTS.group, 'optimization_journal')
  assert.deepEqual(
    IMPROVEMENT_TOOLS.map((tool) => tool.name),
    ['continuous_improvement_cycle', 'continuous_improvement_experiment', 'continuous_improvement_report'],
  )
  const groupMatch = envSource.match(/group:\s*'optimization_journal',\s*tools:\s*\[([\s\S]*?)\]/)
  assert.ok(groupMatch, 'optimization_journal group exists in the tool registry')
  for (const tool of IMPROVEMENT_TOOLS) {
    assert.ok(groupMatch![1].includes(`'${tool.name}'`), `${tool.name} is in optimization_journal`)
    assert.ok(toolsSource.includes(`'${tool.name}'`), `${tool.name} is implemented in tools/continuous-improvement.ts`)
  }
  for (const endpoint of IMPROVEMENT_FACTS.api) {
    const path = endpoint.split(' ')[1]
    assert.ok(serverSource.includes(`'${path}'`), `console server registers ${path}`)
    assert.ok(guide.includes(path), `guide names ${path}`)
  }
  assert.ok(guide.includes(IMPROVEMENT_FACTS.store), 'guide names the experiment store')
  assert.ok(storeSource.includes('class ContinuousImprovementStore'), 'store source defines ContinuousImprovementStore')
  assert.ok(runtimeSource.includes("'improvement', 'experiments.json'"), 'runtime wires improvement/experiments.json')
  assert.ok(runbook.includes('## 59. Continuous Improvement'), 'runbook has section 59')
  assert.equal(IMPROVEMENT_FACTS.runbookSection, 59)

  // R226 frozen set: path exists and the published SHA-256 matches the committed bytes.
  const frozenBytes = await readFile(join(root, IMPROVEMENT_FACTS.frozenSet.path))
  const frozenSha = createHash('sha256').update(frozenBytes).digest('hex')
  assert.equal(frozenSha, IMPROVEMENT_FACTS.frozenSet.sha256, 'R221 frozen-set SHA-256 matches the committed file')
  assert.ok(proof226.includes(IMPROVEMENT_FACTS.frozenSet.sha256))
  assert.ok(demo.includes('DEFAULT_FROZEN_SET.path'), 'demo uses the real R221 frozen set')

  // R226 demo output: values match the committed proof table and demo script, and are labelled example inputs.
  const proofRows = [
    '| cost | usd | 0.32 | 0.4 | -0.08 | -20% | down | yes | experiment ledger |',
    '| relevance_accuracy | — | 0.82 | 0.8 | 0.02 | 2.5% | up | yes | experiment ledger |',
    '| task_success | — | 0.72 | 0.7 | 0.02 | 2.8571% | up | yes | experiment ledger |',
    '| tokens_pack | tokens | 760 | 1000 | -240 | -24% | down | yes | experiment ledger |',
  ]
  for (const row of proofRows) assert.ok(proof226.includes(row), `R226 proof keeps demo row: ${row}`)
  assert.ok(proof226.includes('Inputs are example values'), 'R226 proof labels example inputs')
  assert.ok(proof226.includes('ci_mxtjt84e4c4d99'), 'R226 proof records the demo experiment id')
  assert.ok(demo.includes('before: { value: 1000, sampleSize: 72 }'), 'demo records the before value 1000')
  assert.ok(demo.includes('after: { value: 760, sampleSize: 72 }'), 'demo measures the after value 760')
  assert.ok(demo.includes('Example inputs'), 'demo script labels example inputs')
  assert.equal(IMPROVEMENT_FACTS.demo.experimentId, 'ci_mxtjt84e4c4d99')
  assert.equal(IMPROVEMENT_FACTS.demo.before, 1000)
  assert.equal(IMPROVEMENT_FACTS.demo.after, 760)
  assert.equal(IMPROVEMENT_FACTS.demo.deltaPct, -24)
  assert.equal(IMPROVEMENT_FACTS.demo.decision, 'adopted')
  assert.equal(IMPROVEMENT_FACTS.demo.exampleInputs, true)
  assert.equal(IMPROVEMENT_FACTS.demo.measuredLive, false)
  assert.equal(IMPROVEMENT_FACTS.demo.liveExperimentsCommitted, 0)
  assert.deepEqual(
    IMPROVEMENT_FACTS.demo.kpis.map((kpi) => [kpi.id, kpi.current, kpi.previous, kpi.changePct]),
    [
      ['tokens_pack', 760, 1000, -24],
      ['cost', 0.32, 0.4, -20],
      ['task_success', 0.72, 0.7, 2.8571],
      ['relevance_accuracy', 0.82, 0.8, 2.5],
    ],
  )
  assert.ok(guide.includes('R225 context optimizer is on `main` since'), 'guide documents R225 on main and the R243 hook')
  assert.ok(guide.includes('R243 connects it end-to-end'), 'guide says R243 connects R225 to the cycle')
  assert.ok(guide.includes('R238') && guide.includes('in progress'), 'guide notes the R238 site copy still shows the R225 hook as in progress')
  assert.ok(storeSource.includes('R225'), 'R226 store keeps the R225 context hook')

  // R223: event types, resource, admin endpoint, forecast fields and OTel names exist in docs/source.
  assert.equal(ALERT_FACTS.runbookSection, 58)
  assert.ok(runbook.includes('## 58. Operator alerts'), 'runbook has section 58')
  for (const event of ALERT_FACTS.eventTypes) assert.ok(runbook.includes(event), `runbook names ${event}`)
  for (const event of ALERT_FACTS.eventTypes) assert.ok(forecastSource.includes(event) || alertsSource.includes(event) || runbook.includes(event))
  assert.ok(runbook.includes(ALERT_FACTS.resource), 'runbook names agentenv://alerts')
  assert.ok(runbook.includes(ALERT_FACTS.endpoint), 'runbook names /api/operator-alerts')
  assert.ok(serverSource.includes("'/api/operator-alerts'"), 'console server registers /api/operator-alerts')
  assert.ok(alertsSource.includes('buildBudgetAlertData'), 'operator-alerts helper exists')
  assert.ok(alertsSource.includes('forecast'), 'alert payload carries the forecast')
  for (const field of ALERT_FACTS.forecastFields) {
    assert.ok(forecastSource.includes(field), `forecast source has field ${field}`)
  }
  for (const field of ['basis', 'windowStart', 'windowEnd', 'elapsedMs', 'remainingMs', 'daysToLimit', 'projectedExceeded']) {
    assert.ok(runbook.includes(field), `runbook documents forecast field ${field}`)
  }
  for (const phrase of ['burn rates per day', 'projected tokens and USD', 'short forecast sentence']) {
    assert.ok(runbook.includes(phrase), `runbook describes ${phrase}`)
  }
  for (const metric of [...ALERT_FACTS.otel.span, ...ALERT_FACTS.otel.metrics]) {
    assert.ok(runbook.includes(metric), `runbook documents OTel name ${metric}`)
  }
  assert.ok(runbook.includes('basis: "current_rate"'), 'runbook documents current_rate basis')
  assert.ok(runbook.includes('linear_window'), 'runbook keeps R220 linear_window row forecast separate')

  // R223 forecast chart: rows equal the sample token budgets shipped in src/mcp-apps-data.ts.
  const sampleItems = (SAMPLE_TOKEN_BUDGET.tokenBudgets.items as Array<Record<string, any>>)
  assert.equal(FORECAST_SAMPLES.length, sampleItems.length)
  for (const sample of FORECAST_SAMPLES) {
    const item = sampleItems.find((row) => row.label === sample.label)
    assert.ok(item, `sample budget ${sample.label} exists`)
    assert.equal(item!.budget.period, sample.period)
    assert.equal(item!.budget.limitTokens, sample.limitTokens)
    assert.equal(item!.snapshot.usedTokens, sample.usedTokens)
    assert.equal(item!.forecast.projectedTokens, sample.projectedTokens)
    assert.equal(item!.forecast.projectedTokensPct, sample.projectedPct)
    assert.equal(item!.forecast.elapsedPct, sample.elapsedPct)
    assert.equal(item!.forecast.willExceed, sample.willExceed)
    assert.equal(item!.forecast.state, sample.state)
    assert.equal(item!.forecast.basis, sample.basis)
    assert.equal(item!.snapshot.usedPct, sample.usedPct)
    assert.equal(item!.budget.warningPct, sample.warningPct)
  }

  // Section wiring, data honesty and chart requirements.
  for (const marker of [
    'data-improvement-cycle',
    'data-cost-alerts',
    'ImprovementDeltaChart',
    'AlertForecastChart',
    'IMPROVEMENT_FACTS.demo.kpis',
    'IMPROVEMENT_FACTS.group',
    'ALERT_FACTS.eventTypes',
    'ALERT_FACTS.resource',
    'ALERT_FACTS.endpoint',
    'data-observability',
    'PROMETHEUS_FACTS.metrics',
    'data-context-optimizer',
    'CONTEXT_OPTIMIZER_FACTS.sources',
    't.ui.source',
  ]) {
    assert.ok(section.includes(marker), `section includes ${marker}`)
  }
  assert.ok(layouts.includes("s('improvement', 'Improvement'"), 'page layout registers #improvement')
  assert.ok(home.includes('LazyImprovement'), 'Home lazy-loads the improvement section')
  for (const chart of ['ImprovementDeltaChart', 'AlertForecastChart']) {
    const source = await read(`src/components/charts/${chart}.tsx`)
    assert.ok(source.includes('useDraw'), `${chart} respects prefers-reduced-motion through useDraw`)
    assert.ok(source.includes('var(--color-'), `${chart} uses page palette tokens`)
  }

  // Six-language copy: same shape, no missing keys, no Polish-only text outside PL, honest labels.
  const loadCopy = async (code: string) => {
    const mod = await import(`../../src/i18n/copy/lazy-${code}.ts`)
    return (mod as Record<string, any>)[`lazy${code[0]!.toUpperCase()}${code.slice(1)}`].improvement
  }
  const copies: Record<string, any> = {}
  for (const code of ['en', 'pl', 'de', 'es', 'fr', 'uk']) copies[code] = await loadCopy(code)
  const englishShape = shape(copies.en)
  for (const code of ['pl', 'de', 'es', 'fr', 'uk']) {
    assert.deepEqual(shape(copies[code]), englishShape, `${code} improvement copy has the same shape as EN`)
  }
  for (const code of ['en', 'pl', 'de', 'es', 'fr', 'uk']) {
    const copy = copies[code]
    assert.equal(copy.cycle.steps.length, 7, `${code} copy has all seven cycle steps`)
    assert.equal(copy.alerts.eventNotes.length, 4, `${code} copy describes all four event types`)
    const demoWord = { en: 'Demo', pl: 'Demo', de: 'Demo', es: 'Demo', fr: 'Démo', uk: 'Демо' }[code]!
    assert.ok(copy.cycle.demoBadge.startsWith(demoWord), `${code} copy marks the CI chart as demo`)
    assert.ok(copy.alerts.sampleBadge && copy.alerts.sampleNote, `${code} copy labels the forecast sample data`)
    const serialized = JSON.stringify(copy)
    assert.ok(serialized.includes('R226') && serialized.includes('R223'), `${code} copy names R226 and R223`)
    assert.ok(serialized.includes('R230') && serialized.includes('Prometheus'), `${code} copy includes the R230 observability block`)
    assert.ok(serialized.includes('optimization_journal'), `${code} copy names optimization_journal`)
    assert.ok(serialized.includes('agentenv://alerts'), `${code} copy names agentenv://alerts`)
    assert.ok(serialized.includes('/api/operator-alerts'), `${code} copy names /api/operator-alerts`)
    assert.ok(serialized.includes('R225'), `${code} copy states the R225 hook status`)
    if (code !== 'pl') {
      assert.equal(POLISH_ONLY.test(serialized), false, `${code} copy has no Polish-only diacritics`)
      for (const guard of POLISH_GUARDS) assert.equal(serialized.includes(guard), false, `${code} copy has no Polish fallback: ${guard}`)
    }
  }
  assert.ok(copies.en.cycle.demoBadge.startsWith('Demo'), 'EN demo badge is English')
  assert.ok(copies.en.cycle.hookTitle.includes('R225'), 'EN hook title names R225')

  // R262: refreshed site copy keeps the measured numbers, estimates and limits from the proofs.
  const [proof243, proof252, proof253, proof258] = await Promise.all([
    read('console/docs/proof/r243-context-ci-hook.md'),
    read('console/docs/proof/r252-t51-mcp-apps-relay.md'),
    read('console/docs/proof/r253-t52-mcp-conformance.md'),
    read('console/docs/proof/r258-t55-prompt-cache.md'),
  ])
  assert.ok(proof243.includes('sourceTokens=731') && proof243.includes('packageTokens=350') && proof243.includes('-52.1204%') && proof243.includes('meetsHypothesis=true'), 'R243 proof records the measured flow')
  assert.ok(proof252.includes('event.source === window.parent') && proof252.includes("default-src 'none'"), 'R252 proof records origin pinning and CSP')
  assert.ok(proof253.includes('25 pass, 59 fail, 52 skip'), 'R253 proof records the scenario totals')
  assert.ok(proof258.includes('$5.07') && proof258.includes('$381.22') && proof258.includes('$2.00'), 'R258 proof records the USD estimate and formula')
  for (const code of ['en', 'pl', 'de', 'es', 'fr', 'uk']) {
    const lazy = await read(`src/i18n/copy/lazy-${code}.ts`)
    assert.equal(/no dollar prices|keine Dollarpreise|sin precios en dólares|aucun prix en dollars|bez cen w dolarach|без цін у доларах/.test(lazy), false, `${code}: no stale "no dollar prices" claim`)
    assert.ok(lazy.includes('R243') && lazy.includes('731') && lazy.includes('350') && /52[.,]12/.test(lazy), `${code}: R243 measured 731 -> 350 (-52.12%)`)
    assert.ok(lazy.includes('R248') && /of that stored snippet|dieses gespeicherten Ausschnitts|ese extracto guardado|cet extrait stocké|tego zapisanego fragmentu|цього збереженого фрагмента/.test(lazy), `${code}: R248 hash covers the stored snippet`)
    assert.ok(lazy.includes('R252') && lazy.includes('window.parent') && /host origin is pinned|pins the host origin|przypinany|festgelegt|se fija|épinglée|фіксується/.test(lazy), `${code}: R252 origin pinning and CSP note`)
    assert.ok(lazy.includes('R274') && lazy.includes('75') && lazy.includes('9') && lazy.includes('52') && lazy.includes('console/docs/mcp-conformance.md'), `${code}: R274 conformance baseline totals and link`)
    assert.ok(lazy.includes('R258') && /5[.,]07/.test(lazy) && /381[.,]22/.test(lazy), `${code}: R258 USD estimate marked`)
    if (code !== 'pl') assert.equal(POLISH_ONLY.test(lazy), false, `${code}: no Polish-only diacritics in refreshed copy`)
  }
  for (const catalog of [await read('src/i18n/en.ts'), await read('src/i18n/pl.ts')]) {
    assert.equal(/keeps \$\{MEASURED\.manifest\.gateway\.tools\} meta-tools|utrzymuje w kontekście \$\{fmt\(MEASURED\.manifest\.gateway\.tools\)\} meta-narzędzia/.test(catalog), false, 'gateway count is labelled as tools, not meta-tools')
  }
  assert.ok((await read('src/i18n/en.ts')).includes('four meta-tools (tool_search, tool_describe, tool_dispatch, code_mode_exec) plus submit_feedback'), 'EN gateway copy lists four meta-tools plus submit_feedback')
  assert.ok((await read('src/i18n/pl.ts')).includes('cztery meta-narzędzia (tool_search, tool_describe, tool_dispatch, code_mode_exec) oraz submit_feedback'), 'PL gateway copy lists four meta-tools plus submit_feedback')

  console.log(
    'site improvement data tests passed: R226 3 tools in optimization_journal, demo example inputs labelled, frozen set hash matches; R223 4 event types, resource, admin endpoint, forecast fields and OTel names match; forecast samples match src/mcp-apps-data.ts; 6 language copies complete',
  )
}

main().catch((error) => {
  console.error(error)
  process.exit(1)
})
