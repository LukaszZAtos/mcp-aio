/**
 * Root site R241 observability data suite: the Prometheus /metrics (R230) and
 * OpenTelemetry (R223) block must show only facts from the repository, with
 * full six-language copy and no invented live scrape values. Run from
 * console/:
 *   npx tsx tests/site-observability-data.test.ts
 */
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

import { ALERT_FACTS } from '../../src/improvement-data.ts'
import { PROMETHEUS_FACTS, PROMETHEUS_METRICS } from '../../src/observability-data.ts'
import { readServerSource } from './server-source.js'

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..')
const read = (path: string) => readFile(join(root, path), 'utf8')

const POLISH_ONLY = /[ąćęłńśźżĄĆĘŁŃŚŹŻ]/
const POLISH_GUARDS = ['Rodziny metryk', 'Tylko administrator', 'Zbierz te same', 'Punkt końcowy', 'Etykiety i bezpieczne']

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
  const [serverSource, promSource, otelSource, runbook, proof230, proof223, testSource, section, chart] = await Promise.all([
    readServerSource(join(root, 'console', 'server.ts')),
    read('console/agent-env-mcp-server/src/lib/prometheus-metrics.ts'),
    read('console/agent-env-mcp-server/src/lib/otel.ts'),
    read('console/docs/operator-runbook.md'),
    read('console/docs/proof/r230-r31-prometheus.md'),
    read('console/docs/proof/r223-operator-alerts.md'),
    read('console/tests/token-budget.test.ts'),
    read('src/sections/Improvement.tsx'),
    read('src/components/charts/MetricFamiliesChart.tsx'),
  ])

  // Every documented path exists and has readable content.
  for (const [name, path] of Object.entries(PROMETHEUS_FACTS.docs)) {
    assert.ok((await read(path)).length > 0, `docs.${name} exists: ${path}`)
  }

  // Endpoint route, format, admin guard and short token label.
  assert.equal(PROMETHEUS_FACTS.runbookSection, 58)
  assert.equal(PROMETHEUS_FACTS.endpoint, 'GET /metrics')
  assert.ok(serverSource.includes("app.get('/metrics', requireScope('admin'),"), 'console server registers admin-only /metrics')
  assert.equal(PROMETHEUS_FACTS.guard, "requireScope('admin')")
  assert.ok(serverSource.includes(".setHeader('Content-Type', 'text/plain; version=0.0.4; charset=utf-8')"), 'server sets Prometheus content type')
  assert.ok(serverSource.includes(".setHeader('Cache-Control', 'no-store')"), 'server sets no-store')
  assert.equal(PROMETHEUS_FACTS.contentType, 'text/plain; version=0.0.4; charset=utf-8')
  assert.equal(PROMETHEUS_FACTS.cacheControl, 'no-store')
  assert.ok(serverSource.includes('shortTokenLabel(row.record.id)'), 'server derives the short token label')
  assert.equal(PROMETHEUS_FACTS.shortTokenLabel, 'tok_<8 hex>')
  for (const text of [PROMETHEUS_FACTS.contentType, PROMETHEUS_FACTS.cacheControl, PROMETHEUS_FACTS.shortTokenLabel, "requireScope('admin')"]) {
    assert.ok(runbook.includes(text), `runbook section 58 contains ${text}`)
  }
  for (const method of ['Bearer admin', 'operator session', 'AGENT_ENV_UI_TOKEN']) {
    assert.ok(runbook.includes(method), `runbook documents auth method ${method}`)
  }
  assert.equal(PROMETHEUS_FACTS.unauthorized, 401)
  assert.equal(PROMETHEUS_FACTS.forbidden, 403)
  assert.ok(/A request without credentials gets `401`; a\s+valid token without the `admin` scope gets `403`/.test(runbook), 'runbook documents 401 and 403')
  assert.ok(proof230.includes('No credentials -> `401`') && proof230.includes('`403`'), 'R230 proof records 401 and 403')
  assert.ok(testSource.includes('SECRET_ARG_VALUE_R230') && testSource.includes('no argument value in /metrics'), 'R230 test covers redaction')

  // Six metric families, exact names, types, labels and OTel sources.
  const expected = [
    ['calls', 'mcp_server_calls_total', 'counter', ['profile', 'tool_group', 'tool_name', 'status']],
    ['errors', 'mcp_server_errors_total', 'counter', ['profile', 'tool_group', 'tool_name']],
    ['duration', 'mcp_server_operation_duration_seconds', 'histogram', ['profile', 'tool_group', 'tool_name', 'status']],
    ['tokens', 'mcp_tokens_used_total', 'counter', ['profile', 'tool_group', 'tool_name']],
    ['cost', 'mcp_cost_usd_total', 'counter', ['profile', 'tool_group', 'tool_name']],
    ['budget', 'mcp_budget_state', 'gauge', ['budget_state', 'budget_period', 'profile', 'token_label']],
  ]
  assert.deepEqual(
    PROMETHEUS_METRICS.map((metric) => [metric.id, metric.name, metric.type, metric.labels]),
    expected,
  )
  assert.equal(PROMETHEUS_METRICS.length, 6)
  const runbookPlain = runbook.replace(/`/g, '')
  const proofPlain = proof230.replace(/`/g, '')
  for (const metric of PROMETHEUS_METRICS) {
    assert.ok(promSource.includes(`# TYPE ${metric.name} ${metric.type}`), `prometheus source types ${metric.name} as ${metric.type}`)
    assert.ok(runbook.includes(`| \`${metric.name}\` | ${metric.type} |`), `runbook maps ${metric.name} as ${metric.type}`)
    assert.ok(proof230.includes(`| \`${metric.name}\` | ${metric.type} |`), `R230 proof maps ${metric.name} as ${metric.type}`)
    assert.ok(promSource.includes(metric.name), `source renders ${metric.name}`)
    for (const label of metric.labels) {
      assert.ok(promSource.includes(`'${label}'`), `source uses label ${label}`)
      assert.ok(runbook.includes(`\`${label}\``), `runbook documents label ${label}`)
    }
    const otelDocumented = runbookPlain.includes(metric.otel) || proofPlain.includes(metric.otel)
    assert.ok(otelDocumented, `runbook/proof documents OTel source for ${metric.name}: ${metric.otel}`)
  }
  const counts = { counter: 0, histogram: 0, gauge: 0 }
  for (const metric of PROMETHEUS_METRICS) counts[metric.type]++
  assert.deepEqual(counts, PROMETHEUS_FACTS.typeCounts)
  assert.deepEqual(counts, { counter: 4, histogram: 1, gauge: 1 })
  assert.deepEqual(PROMETHEUS_FACTS.labels, ['profile', 'tool_group', 'tool_name', 'status', 'budget_state', 'budget_period', 'token_label'])
  const union = [...new Set(PROMETHEUS_METRICS.flatMap((metric) => metric.labels))]
  assert.deepEqual([...union].sort(), [...PROMETHEUS_FACTS.labels].sort())

  // Labels, redaction, series limits and histogram buckets.
  assert.ok(/Tool arguments, prompts, result content, secrets and raw\s+token ids never enter a metric name or label\./.test(runbook), 'runbook promises no arguments, prompts, results, secrets or raw token ids')
  assert.ok(promSource.includes('MAX_SERIES = 5000'), 'source caps series at 5000')
  assert.equal(PROMETHEUS_FACTS.maxSeries, Number(promSource.match(/const MAX_SERIES = (\d+)/)?.[1]))
  assert.ok(promSource.includes('raw.slice(0, 120)'), 'source cuts tool names to 120 characters')
  assert.equal(PROMETHEUS_FACTS.maxToolNameLength, Number(promSource.match(/raw\.slice\(0, (\d+)\)/)?.[1]))
  assert.ok(runbook.includes('5000') && runbook.includes('120'), 'runbook documents series and tool-name limits')
  assert.equal(PROMETHEUS_FACTS.histogram.metric, 'mcp_server_operation_duration_seconds')
  assert.equal(PROMETHEUS_FACTS.histogram.otelMetric, 'mcp.server.operation.duration')
  assert.ok(promSource.includes("import { OTEL_DURATION_BUCKETS } from './otel.js'"), 'histogram uses the OTel bucket list')
  assert.ok(otelSource.includes('OTEL_DURATION_BUCKETS'), 'OTel module defines OTEL_DURATION_BUCKETS')
  assert.ok(promSource.includes('OTEL_DURATION_BUCKETS.forEach') && promSource.includes("['le', '+Inf']"), 'histogram emits OTel buckets and +Inf')
  assert.ok(promSource.includes('_bucket') && promSource.includes('_sum') && promSource.includes('_count'), 'histogram emits bucket, sum and count')
  assert.ok(/duration with the same buckets plus `\+Inf`, `_sum` and `_count`/.test(runbook), 'runbook documents histogram buckets')
  assert.ok(proof230.includes('OTEL_DURATION_BUCKETS') && proof230.includes('+Inf'), 'R230 proof records OTel buckets plus +Inf')
  assert.ok(runbook.includes('mcp_server_operation_duration_seconds') && runbook.includes('+Inf'), 'runbook names duration histogram and +Inf')

  // OTel names match the R223 data block and the runbook.
  assert.equal(PROMETHEUS_FACTS.otel.env, 'AGENT_ENV_OTEL=1')
  assert.deepEqual(PROMETHEUS_FACTS.otel.span, ALERT_FACTS.otel.span)
  assert.deepEqual(PROMETHEUS_FACTS.otel.metrics, ALERT_FACTS.otel.metrics)
  assert.ok(runbook.includes(PROMETHEUS_FACTS.otel.env), 'runbook names AGENT_ENV_OTEL=1')
  for (const name of [...PROMETHEUS_FACTS.otel.span, ...PROMETHEUS_FACTS.otel.metrics]) {
    assert.ok(runbook.includes(name), `runbook names OTel attribute/metric ${name}`)
  }
  assert.ok(proof223.includes('mcp.tokens.used') && proof223.includes('mcp.cost.usd'), 'R223 proof records OTel metric names')

  // Scrape example and local note are taken from the runbook.
  assert.ok(runbook.includes(PROMETHEUS_FACTS.scrapeExample), 'runbook contains the exact scrape example')
  assert.equal(PROMETHEUS_FACTS.localExample.scheme, 'http')
  assert.equal(PROMETHEUS_FACTS.localExample.target, '127.0.0.1:3000')
  assert.equal(PROMETHEUS_FACTS.localExample.portEnv, 'PORT')
  assert.ok(runbook.includes("scheme: http") && runbook.includes("targets: ['127.0.0.1:3000']"), 'runbook gives the local console example')
  assert.ok(runbook.includes('token file readable only by the Prometheus') || runbook.includes('readable only by the Prometheus'), 'runbook explains the credentials file')

  // Section and chart wiring, palette tokens, reduced motion and no invented live values.
  for (const marker of [
    'data-observability',
    'MetricFamiliesChart',
    'PROMETHEUS_FACTS.metrics',
    'PROMETHEUS_FACTS.labels',
    'PROMETHEUS_FACTS.scrapeExample',
    'PROMETHEUS_FACTS.docs.runbook',
    'PROMETHEUS_FACTS.docs.proof',
    'PROMETHEUS_FACTS.docs.source',
  ]) {
    assert.ok(section.includes(marker), `section includes ${marker}`)
  }
  assert.ok(chart.includes('useDraw'), 'chart respects prefers-reduced-motion through useDraw')
  assert.ok(chart.includes('var(--color-'), 'chart uses page palette tokens')
  assert.ok(chart.includes('data-metrics-chart') && chart.includes('data-metric-type=') && chart.includes('data-metric-count='), 'chart exposes data attributes for checks')
  assert.equal('sampleValue' in (PROMETHEUS_FACTS as unknown as Record<string, unknown>), false, 'no invented scrape value is stored')

  // Six-language observability copy: same shape, technical terms, no Polish fallback.
  const loadCopy = async (code: string) => {
    const mod = await import(`../../src/i18n/copy/lazy-${code}.ts`)
    return (mod as Record<string, any>)[`lazy${code[0]!.toUpperCase()}${code.slice(1)}`].improvement.observability
  }
  const copies: Record<string, any> = {}
  for (const code of ['en', 'pl', 'de', 'es', 'fr', 'uk']) copies[code] = await loadCopy(code)
  const englishShape = shape(copies.en)
  for (const code of ['pl', 'de', 'es', 'fr', 'uk']) {
    assert.deepEqual(shape(copies[code]), englishShape, `${code} observability copy has the same shape as EN`)
  }
  for (const code of ['en', 'pl', 'de', 'es', 'fr', 'uk']) {
    const copy = copies[code]
    assert.deepEqual(Object.keys(copy.metricMeanings).sort(), ['budget', 'calls', 'cost', 'duration', 'errors', 'tokens'])
    assert.deepEqual(Object.keys(copy.typeNames).sort(), ['counter', 'gauge', 'histogram'])
    const serialized = JSON.stringify(copy)
    for (const term of [
      'R230',
      '/metrics',
      'AGENT_ENV_UI_TOKEN',
      'AGENT_ENV_OTEL=1',
      'mcp.server.operation.duration',
      'mcp.tokens.used',
      'mcp.cost.usd',
      'mcp.budget.state',
      'tok_<8 hex>',
      '5000',
      '120',
      '401',
      '403',
    ]) {
      assert.ok(serialized.includes(term), `${code} observability copy keeps technical term ${term}`)
    }
    assert.ok(copy.chartNote.includes('6') && copy.chartNote.includes('4') && copy.chartNote.includes('1'), `${code} chart note matches derived counts`)
    if (code !== 'pl') {
      assert.equal(POLISH_ONLY.test(serialized), false, `${code} observability copy has no Polish-only diacritics`)
      for (const guard of POLISH_GUARDS) assert.equal(serialized.includes(guard), false, `${code} observability copy has no Polish fallback: ${guard}`)
    }
  }

  console.log(
    'site observability data tests passed: R230 6 metric families, types/labels/OTel sources match source and runbook; admin guard, 401/403, content type, no-store, short token label, redaction, histogram buckets, limits and scrape example match docs; 6 language copies complete',
  )
}

main().catch((error) => {
  console.error(error)
  process.exit(1)
})
