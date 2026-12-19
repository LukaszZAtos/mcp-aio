/**
 * R242 / T34: Grafana dashboard and PromQL alert rule consistency with the
 * R230 `/metrics` output.
 *
 * Checks:
 * - the dashboard JSON parses and has panels, targets and the `profile` and
 *   `tool_group` template variables;
 * - the Prometheus rule file has exactly three alert rules with expressions,
 *   `for`, labels and annotations;
 * - every `mcp_*` metric name used in a dashboard target, a template variable
 *   or a rule expression exists in the rendered `/metrics` output (including
 *   HELP/TYPE lines for the histogram base name);
 * - every label key used in matchers, `by (...)` and `label_values(...)` exists
 *   in that output, and no label suggests arguments, prompts or content;
 * - the rendered sample never carries a raw token id or a secret-like value.
 *
 * Run from console/:
 *   npx tsx tests/observability-dashboard.test.ts
 */
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

import {
  recordPrometheusToolCall,
  renderPrometheusMetrics,
  resetPrometheusMetrics,
} from '../agent-env-mcp-server/src/lib/prometheus-metrics.js'

const repoConsole = resolve(import.meta.dirname, '..')
const dashboardPath = resolve(repoConsole, 'docs/observability/grafana-dashboard.json')
const rulesPath = resolve(repoConsole, 'docs/observability/prometheus-alerts.yml')

const FORBIDDEN_LABEL = /^(args?|arguments?|prompts?|content|contents|results?|messages?|secrets?|body|input|output|query|raw_token|token_id)$/i
const ALLOWED_LABELS = new Set([
  'profile',
  'tool_group',
  'tool_name',
  'status',
  'budget_state',
  'budget_period',
  'token_label',
  'le',
])

function uniqueSorted(values: Iterable<string>): string[] {
  return [...new Set(values)].sort()
}

function metricNamesInPromql(expr: string): string[] {
  return expr.match(/\bmcp_[a-z][a-z0-9_]*\b/g) ?? []
}

function matcherLabelsInPromql(expr: string): string[] {
  const keys: string[] = []
  for (const match of expr.matchAll(/([a-zA-Z_][a-zA-Z0-9_]*)\s*(?:=~|!~|!=|=)\s*"/g)) {
    keys.push(match[1]!)
  }
  for (const match of expr.matchAll(/\b(?:by|without|on|ignoring|group_left|group_right)\s*\(([^)]*)\)/g)) {
    for (const part of match[1]!.split(',')) {
      const key = part.trim()
      if (/^[a-zA-Z_][a-zA-Z0-9_]*$/.test(key)) keys.push(key)
    }
  }
  return keys
}

function templateLabelsInPromql(expr: string): string[] {
  const keys: string[] = []
  for (const match of expr.matchAll(/label_values\(\s*([a-zA-Z_:][a-zA-Z0-9_:]*)\s*,\s*([a-zA-Z_][a-zA-Z0-9_]*)\s*\)/g)) {
    keys.push(match[2]!)
  }
  return keys
}

function parseRuleExpressions(yaml: string): Array<{ alert: string; expr: string }> {
  const rules: Array<{ alert: string; expr: string }> = []
  const blocks = yaml.split(/\n(?=\s*-\s+alert:)/)
  for (const block of blocks) {
    const alert = /-\s+alert:\s*([A-Za-z0-9_]+)/.exec(block)
    if (!alert) continue
    const exprMatch = /expr:\s*\|\n((?:[ \t]+.*\n?)+)/.exec(block)
    assert.ok(exprMatch, `${alert[1]} has a block-scalar expr`)
    const expr = exprMatch[1]!
      .split('\n')
      .map((line) => line.replace(/^[ \t]+/, ''))
      .join('\n')
      .trim()
    assert.ok(expr.length > 0, `${alert[1]} has a non-empty expr`)
    assert.match(block, /for:\s*\S+/, `${alert[1]} has a for duration`)
    assert.match(block, /labels:\s*\n\s+severity:/, `${alert[1]} has a severity label`)
    assert.match(block, /annotations:\s*\n\s+summary:/, `${alert[1]} has a summary annotation`)
    rules.push({ alert: alert[1]!, expr })
  }
  return rules
}

resetPrometheusMetrics()
recordPrometheusToolCall({
  tool: 'memory_set',
  profile: 'gateway',
  status: 'ok',
  durationMs: 25,
  tokens: 120,
  costUsd: 0.002,
})
recordPrometheusToolCall({
  tool: 'memory_get',
  profile: 'gateway',
  status: 'error',
  durationMs: 1500,
  tokens: 0,
  costUsd: 0,
})
const sample = renderPrometheusMetrics([
  {
    tokenLabel: 'tok_deadbeef',
    profile: 'gateway',
    period: 'day',
    state: 'warning',
    usedPct: 85,
  },
])
resetPrometheusMetrics()

assert.ok(sample.endsWith('\n'), 'metrics output ends with a newline')
assert.ok(!sample.includes('SECRET'), 'sample output has no secret value')
assert.ok(!/tok_[0-9a-f]{12,}/.test(sample), 'token_label is short, never a raw long token id')

const actualMetrics = new Set<string>()
const actualLabels = new Set<string>()
for (const line of sample.split('\n')) {
  const meta = /^# (?:HELP|TYPE) ([a-zA-Z_:][a-zA-Z0-9_:]*)\b/.exec(line)
  if (meta) actualMetrics.add(meta[1]!)
  if (!line || line.startsWith('#')) continue
  const sampleMatch = /^([a-zA-Z_:][a-zA-Z0-9_:]*)(?:\{([^}]*)\})?\s/.exec(line)
  assert.ok(sampleMatch, `valid Prometheus sample line: ${line}`)
  actualMetrics.add(sampleMatch[1]!)
  const labelText = sampleMatch[2] ?? ''
  for (const match of labelText.matchAll(/([a-zA-Z_][a-zA-Z0-9_]*)\s*=\s*"/g)) {
    actualLabels.add(match[1]!)
  }
}
assert.ok(actualMetrics.has('mcp_server_calls_total'))
assert.ok(actualMetrics.has('mcp_server_errors_total'))
assert.ok(actualMetrics.has('mcp_server_operation_duration_seconds_bucket'))
assert.ok(actualMetrics.has('mcp_tokens_used_total'))
assert.ok(actualMetrics.has('mcp_cost_usd_total'))
assert.ok(actualLabels.has('profile'))
assert.ok(actualLabels.has('budget_state'))
assert.ok(actualLabels.has('token_label'))
for (const label of actualLabels) {
  assert.ok(!FORBIDDEN_LABEL.test(label), `rendered label ${label} is low-cardinality and safe`)
  assert.ok(ALLOWED_LABELS.has(label), `rendered label ${label} is on the allowed list`)
}

// 1. Dashboard JSON.
const dashboardText = readFileSync(dashboardPath, 'utf8')
const dashboard = JSON.parse(dashboardText) as Record<string, any>
assert.equal(typeof dashboard.uid, 'string')
assert.equal(typeof dashboard.title, 'string')
assert.ok(Array.isArray(dashboard.panels) && dashboard.panels.length >= 6, 'dashboard has at least six panels')
const templateList = dashboard.templating?.list as Array<Record<string, any>>
assert.ok(Array.isArray(templateList), 'dashboard has templating list')
const vars = new Map(templateList.map((entry) => [entry.name, entry]))
assert.ok(vars.has('profile'), 'dashboard has the profile variable')
assert.ok(vars.has('tool_group'), 'dashboard has the tool_group variable')
assert.equal(vars.get('profile')?.type, 'query')
assert.equal(vars.get('profile')?.allValue, '.*')
assert.equal(vars.get('tool_group')?.allValue, '.*')

const dashboardExpressions: string[] = []
for (const panel of dashboard.panels) {
  assert.ok(Array.isArray(panel.targets) && panel.targets.length > 0, `panel ${panel.id} has targets`)
  for (const target of panel.targets) {
    assert.ok(typeof target.expr === 'string' && target.expr.length > 0, `panel ${panel.id} target has expr`)
    dashboardExpressions.push(target.expr)
  }
}
assert.ok(
  dashboardExpressions.some((expr) => expr.includes('profile=~"$profile"')),
  'dashboard panels use the profile variable',
)
assert.ok(
  dashboardExpressions.some((expr) => expr.includes('tool_group=~"$tool_group"')),
  'dashboard panels use the tool_group variable',
)

const varsMetricAndLabels: Array<{ metric: string; label: string }> = []
for (const entry of templateList) {
  if (entry.type !== 'query') continue
  const query = typeof entry.query === 'string' ? entry.query : entry.query?.query
  assert.ok(typeof query === 'string' && query.length > 0, `variable ${entry.name} has a query`)
  const match = /label_values\(\s*([a-zA-Z_:][a-zA-Z0-9_:]*)\s*,\s*([a-zA-Z_][a-zA-Z0-9_]*)\s*\)/.exec(query)
  assert.ok(match, `variable ${entry.name} uses label_values(metric, label)`)
  varsMetricAndLabels.push({ metric: match[1]!, label: match[2]! })
}

const dashboardLabels = new Set<string>()
for (const expr of dashboardExpressions) {
  for (const label of matcherLabelsInPromql(expr)) dashboardLabels.add(label)
}
for (const item of varsMetricAndLabels) dashboardLabels.add(item.label)

// 2. Prometheus rules.
const rulesText = readFileSync(rulesPath, 'utf8')
const rules = parseRuleExpressions(rulesText)
assert.equal(rules.length, 3, 'three PromQL alert rules')
assert.deepEqual(
  rules.map((rule) => rule.alert).sort(),
  ['McpAioTokenBudgetNearLimit', 'McpAioToolErrorRateHigh', 'McpAioToolP95LatencyHigh'],
)
assert.match(rulesText, /groups:\s*\n\s+-\s+name:\s*mcp-aio-operator/, 'rules use the mcp-aio-operator group')
const ruleLabels = new Set<string>()
for (const rule of rules) {
  for (const label of matcherLabelsInPromql(rule.expr)) ruleLabels.add(label)
  const opens = (rule.expr.match(/\(/g) ?? []).length
  const closes = (rule.expr.match(/\)/g) ?? []).length
  assert.equal(opens, closes, `${rule.alert} has balanced parentheses`)
}

// 3. Every metric name and label used by the pack exists in /metrics.
const allExprText = [...dashboardExpressions, ...rules.map((rule) => rule.expr)].join('\n')
const usedMetrics = new Set<string>(metricNamesInPromql(allExprText))
for (const item of varsMetricAndLabels) usedMetrics.add(item.metric)
for (const metric of usedMetrics) {
  assert.ok(actualMetrics.has(metric), `metric ${metric} exists in /metrics output`)
}
const usedLabels = new Set<string>([...dashboardLabels, ...ruleLabels])
assert.ok(usedLabels.size >= 4, 'pack uses label filters')
for (const label of usedLabels) {
  assert.ok(!FORBIDDEN_LABEL.test(label), `label ${label} is not an argument/prompt/content label`)
  assert.ok(ALLOWED_LABELS.has(label), `label ${label} is on the allowed list`)
  assert.ok(actualLabels.has(label), `label ${label} exists in /metrics output`)
}

// 4. No raw prompt/argument/content labels anywhere in the pack text.
for (const text of [dashboardText, rulesText]) {
  for (const match of text.matchAll(/([a-zA-Z_][a-zA-Z0-9_]*)\s*(?:=~|!~|!=|=)\s*"/g)) {
    assert.ok(!FORBIDDEN_LABEL.test(match[1]!), `label matcher ${match[1]} is safe`)
  }
  assert.ok(!/\b(prompt|arguments|user_input|result_content)\b\s*=/i.test(text), 'no prompt/argument/content matchers')
}

console.log('observability dashboard and alert rules: ok (metrics, labels, 3 rules, 6 panels)')
