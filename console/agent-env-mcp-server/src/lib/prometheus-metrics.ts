/**
 * R230 (R31 T21): Prometheus text exposition (`/metrics`) for the console.
 *
 * This module is an in-process view over the same data the tool tracing and
 * per-token budgets already produce: no file, database or new background job.
 * `tracing.ts` calls `recordPrometheusToolCall` for every tool call (ok or
 * error, including budget refusals); the console route computes the budget
 * gauge at scrape time from `TokenStore` + `TokenBudgetStore` snapshots.
 *
 * Metric names mirror the R223 OTel names with Prometheus suffixes:
 *   mcp.server.operation.duration -> mcp_server_operation_duration_seconds
 *   mcp.tokens.used               -> mcp_tokens_used_total
 *   mcp.cost.usd                  -> mcp_cost_usd_total
 *   mcp.budget.state              -> mcp_budget_state
 * Calls and errors are explicit counters (`mcp_server_calls_total`,
 * `mcp_server_errors_total`) derived from the same series.
 *
 * Labels are low-cardinality names only: profile, catalog tool group, catalog
 * tool name, status, budget state/period and the short token label
 * (`tok_<8 hex>`). Tool arguments, prompts, results, raw token ids and secrets
 * never enter this module.
 */
import { TOOL_GROUPS } from '../tools/env.js'
import { OTEL_DURATION_BUCKETS } from './otel.js'

const MAX_SERIES = 5000
/** Tool name -> catalog group; unknown names (bridge tools) map to `other`. */
const TOOL_GROUP_MAP = new Map<string, string>()
for (const entry of TOOL_GROUPS) {
  for (const tool of entry.tools) TOOL_GROUP_MAP.set(tool, entry.group)
}

export function toolGroupFor(tool: string): string {
  return TOOL_GROUP_MAP.get(tool) ?? 'other'
}

interface ToolSeries {
  profile: string
  group: string
  tool: string
  status: 'ok' | 'error'
  calls: number
  durationSum: number
  bucketCounts: number[]
  tokens: number
  costUsd: number
}

const toolSeries = new Map<string, ToolSeries>()

export interface PrometheusToolCallSample {
  tool: string
  profile?: string
  status: 'ok' | 'error'
  durationMs: number
  tokens?: number
  costUsd?: number
}

/** Reset the in-process series (tests only). */
export function resetPrometheusMetrics(): void {
  toolSeries.clear()
}

function safeProfile(value: string | undefined): string {
  const raw = (value ?? '').trim().toLowerCase()
  return /^[a-z0-9_-]{1,32}$/.test(raw) ? raw : 'unknown'
}

function safeToolName(value: string): string {
  const raw = (typeof value === 'string' ? value.trim() : '').replace(/[\r\n\t\u0000-\u001f\u007f]/g, ' ').trim()
  if (!raw) return 'unknown'
  return raw.slice(0, 120).trim() || 'unknown'
}

/** Record one finished tool call. Numbers are clamped, names are names only. */
export function recordPrometheusToolCall(sample: PrometheusToolCallSample): void {
  const profile = safeProfile(sample.profile)
  const tool = safeToolName(sample.tool)
  const group = toolGroupFor(tool)
  const status: 'ok' | 'error' = sample.status === 'error' ? 'error' : 'ok'
  const key = JSON.stringify([profile, group, tool, status])
  let series = toolSeries.get(key)
  if (!series) {
    if (toolSeries.size >= MAX_SERIES) return
    series = {
      profile,
      group,
      tool,
      status,
      calls: 0,
      durationSum: 0,
      bucketCounts: new Array(OTEL_DURATION_BUCKETS.length + 1).fill(0),
      tokens: 0,
      costUsd: 0,
    }
    toolSeries.set(key, series)
  }
  const durationSeconds = Math.max(0, Number.isFinite(sample.durationMs) ? sample.durationMs : 0) / 1000
  series.calls += 1
  series.durationSum += durationSeconds
  let bucket = OTEL_DURATION_BUCKETS.findIndex((bound) => durationSeconds <= bound)
  if (bucket < 0) bucket = OTEL_DURATION_BUCKETS.length
  series.bucketCounts[bucket]! += 1
  series.tokens += Math.max(0, Number.isFinite(sample.tokens) ? Math.round(sample.tokens ?? 0) : 0)
  series.costUsd += Math.max(0, Number.isFinite(sample.costUsd) ? (sample.costUsd ?? 0) : 0)
}

export interface PrometheusBudgetSample {
  tokenLabel: string
  profile: string
  period: string
  state: 'ok' | 'warning' | 'stop'
  usedPct: number
}

function escapeLabelValue(value: string): string {
  return value
    .replace(/[\r\n\t\u0000-\u001f\u007f]/g, ' ')
    .replace(/\\/g, '\\\\')
    .replace(/"/g, '\\"')
}

function formatNumber(value: number): string {
  if (!Number.isFinite(value)) return '0'
  const rounded = Math.round(value * 1e6) / 1e6
  if (Number.isInteger(rounded)) return String(rounded)
  return rounded.toFixed(6).replace(/0+$/, '').replace(/\.$/, '')
}

function labels(pairs: Array<[string, string]>): string {
  return `{${pairs.map(([key, value]) => `${key}="${escapeLabelValue(value)}"`).join(',')}}`
}

function sortedSeries(): ToolSeries[] {
  return [...toolSeries.values()].sort((a, b) =>
    JSON.stringify([a.profile, a.group, a.tool, a.status]).localeCompare(JSON.stringify([b.profile, b.group, b.tool, b.status])),
  )
}

interface ToolAggregate {
  profile: string
  group: string
  tool: string
  tokens: number
  costUsd: number
  errors: number
  hasSeries: boolean
}

function aggregateByTool(series: ToolSeries[]): ToolAggregate[] {
  const map = new Map<string, ToolAggregate>()
  for (const item of series) {
    const key = JSON.stringify([item.profile, item.group, item.tool])
    let row = map.get(key)
    if (!row) {
      row = { profile: item.profile, group: item.group, tool: item.tool, tokens: 0, costUsd: 0, errors: 0, hasSeries: true }
      map.set(key, row)
    }
    row.tokens += item.tokens
    row.costUsd += item.costUsd
    if (item.status === 'error') row.errors += item.calls
  }
  return [...map.values()].sort((a, b) =>
    JSON.stringify([a.profile, a.group, a.tool]).localeCompare(JSON.stringify([b.profile, b.group, b.tool])),
  )
}

/**
 * Render the Prometheus text format 0.0.4 document. Deterministic order,
 * cumulative histogram buckets with `+Inf` last, every sample on one line.
 */
export function renderPrometheusMetrics(budgets: PrometheusBudgetSample[] = []): string {
  const series = sortedSeries()
  const aggregates = aggregateByTool(series)
  const lines: string[] = []

  lines.push('# HELP mcp_server_calls_total Tool calls observed by the MCP server, by profile, tool group, tool name and status.')
  lines.push('# TYPE mcp_server_calls_total counter')
  for (const item of series) {
    lines.push(
      `mcp_server_calls_total${labels([
        ['profile', item.profile],
        ['tool_group', item.group],
        ['tool_name', item.tool],
        ['status', item.status],
      ])} ${formatNumber(item.calls)}`,
    )
  }

  lines.push('# HELP mcp_server_errors_total Tool calls with status error, by profile, tool group and tool name.')
  lines.push('# TYPE mcp_server_errors_total counter')
  for (const row of aggregates) {
    lines.push(
      `mcp_server_errors_total${labels([
        ['profile', row.profile],
        ['tool_group', row.group],
        ['tool_name', row.tool],
      ])} ${formatNumber(row.errors)}`,
    )
  }

  lines.push('# HELP mcp_server_operation_duration_seconds MCP tool call duration in seconds (same buckets as OTel mcp.server.operation.duration).')
  lines.push('# TYPE mcp_server_operation_duration_seconds histogram')
  for (const item of series) {
    const base: Array<[string, string]> = [
      ['profile', item.profile],
      ['tool_group', item.group],
      ['tool_name', item.tool],
      ['status', item.status],
    ]
    let cumulative = 0
    OTEL_DURATION_BUCKETS.forEach((bound, index) => {
      cumulative += item.bucketCounts[index] ?? 0
      lines.push(
        `mcp_server_operation_duration_seconds_bucket${labels([...base, ['le', String(bound)]])} ${formatNumber(cumulative)}`,
      )
    })
    cumulative += item.bucketCounts[OTEL_DURATION_BUCKETS.length] ?? 0
    lines.push(`mcp_server_operation_duration_seconds_bucket${labels([...base, ['le', '+Inf']])} ${formatNumber(cumulative)}`)
    lines.push(`mcp_server_operation_duration_seconds_sum${labels(base)} ${formatNumber(item.durationSum)}`)
    lines.push(`mcp_server_operation_duration_seconds_count${labels(base)} ${formatNumber(item.calls)}`)
  }

  lines.push('# HELP mcp_tokens_used_total Model-visible tokens used by tool calls, by profile, tool group and tool name.')
  lines.push('# TYPE mcp_tokens_used_total counter')
  for (const row of aggregates) {
    lines.push(
      `mcp_tokens_used_total${labels([
        ['profile', row.profile],
        ['tool_group', row.group],
        ['tool_name', row.tool],
      ])} ${formatNumber(row.tokens)}`,
    )
  }

  lines.push('# HELP mcp_cost_usd_total Estimated USD cost of token usage, by profile, tool group and tool name.')
  lines.push('# TYPE mcp_cost_usd_total counter')
  for (const row of aggregates) {
    lines.push(
      `mcp_cost_usd_total${labels([
        ['profile', row.profile],
        ['tool_group', row.group],
        ['tool_name', row.tool],
      ])} ${formatNumber(row.costUsd)}`,
    )
  }

  lines.push('# HELP mcp_budget_state Current per-token period budget state (ok, warning, stop); value is used percent.')
  lines.push('# TYPE mcp_budget_state gauge')
  const sortedBudgets = [...budgets].sort((a, b) =>
    JSON.stringify([a.state, a.period, a.profile, a.tokenLabel]).localeCompare(
      JSON.stringify([b.state, b.period, b.profile, b.tokenLabel]),
    ),
  )
  for (const budget of sortedBudgets) {
    const state: 'ok' | 'warning' | 'stop' =
      budget.state === 'stop' || budget.state === 'warning' ? budget.state : 'ok'
    const period = /^[a-z]{1,16}$/.test(budget.period) ? budget.period : 'unknown'
    lines.push(
      `mcp_budget_state${labels([
        ['budget_state', state],
        ['budget_period', period],
        ['profile', safeProfile(budget.profile)],
        ['token_label', budget.tokenLabel],
      ])} ${formatNumber(budget.usedPct)}`,
    )
  }

  return `${lines.join('\n')}\n`
}
