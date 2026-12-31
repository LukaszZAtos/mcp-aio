/*
  Facts for the R241 observability block: Prometheus /metrics (R230 / R31 T21)
  and its R223 OpenTelemetry sources. Every value is copied from the
  repository and checked by console/tests/site-observability-data.test.ts:

  - endpoint, guard, Content-Type, Cache-Control and short token label:
    console/server.ts and console/docs/proof/r230-r31-prometheus.md;
  - metric names, types, labels, histogram buckets and series limits:
    console/agent-env-mcp-server/src/lib/prometheus-metrics.ts and
    console/agent-env-mcp-server/src/lib/otel.ts;
  - mapping, access rule, scrape example and redaction wording:
    console/docs/operator-runbook.md section 58;
  - OTel span and metric names: console/docs/proof/r223-operator-alerts.md.

  No sample value or live scrape number is stored here. The chart only shows
  the number of metric families per Prometheus type, derived from this list.
*/
export type PrometheusMetricType = 'counter' | 'histogram' | 'gauge'
export type PrometheusMetricId = 'calls' | 'errors' | 'duration' | 'tokens' | 'cost' | 'budget'

export type PrometheusMetric = {
  id: PrometheusMetricId
  name: string
  type: PrometheusMetricType
  labels: string[]
  otel: string
}

export const PROMETHEUS_METRICS: PrometheusMetric[] = [
  {
    id: 'calls',
    name: 'mcp_server_calls_total',
    type: 'counter',
    labels: ['profile', 'tool_group', 'tool_name', 'status'],
    otel: 'count of mcp.server.operation.duration by status',
  },
  {
    id: 'errors',
    name: 'mcp_server_errors_total',
    type: 'counter',
    labels: ['profile', 'tool_group', 'tool_name'],
    otel: 'status="error" series',
  },
  {
    id: 'duration',
    name: 'mcp_server_operation_duration_seconds',
    type: 'histogram',
    labels: ['profile', 'tool_group', 'tool_name', 'status'],
    otel: 'mcp.server.operation.duration',
  },
  {
    id: 'tokens',
    name: 'mcp_tokens_used_total',
    type: 'counter',
    labels: ['profile', 'tool_group', 'tool_name'],
    otel: 'mcp.tokens.used',
  },
  {
    id: 'cost',
    name: 'mcp_cost_usd_total',
    type: 'counter',
    labels: ['profile', 'tool_group', 'tool_name'],
    otel: 'mcp.cost.usd',
  },
  {
    id: 'budget',
    name: 'mcp_budget_state',
    type: 'gauge',
    labels: ['budget_state', 'budget_period', 'profile', 'token_label'],
    otel: 'mcp.budget.state',
  },
]

export const PROMETHEUS_FACTS = {
  runbookSection: 58,
  endpoint: 'GET /metrics',
  path: '/metrics',
  format: 'Prometheus text exposition format 0.0.4',
  contentType: 'text/plain; version=0.0.4; charset=utf-8',
  cacheControl: 'no-store',
  guard: "requireScope('admin')",
  authMethods: ['Bearer admin token', 'operator session', 'AGENT_ENV_UI_TOKEN'],
  unauthorized: 401,
  forbidden: 403,
  maxSeries: 5000,
  maxToolNameLength: 120,
  labels: ['profile', 'tool_group', 'tool_name', 'status', 'budget_state', 'budget_period', 'token_label'],
  shortTokenLabel: 'tok_<8 hex>',
  histogram: {
    metric: 'mcp_server_operation_duration_seconds',
    sameBucketsAsOtel: true,
    otelMetric: 'mcp.server.operation.duration',
    extraBucket: '+Inf',
    suffixes: ['_bucket', '_sum', '_count'],
  },
  metrics: PROMETHEUS_METRICS,
  typeCounts: { counter: 4, histogram: 1, gauge: 1 },
  otel: {
    env: 'AGENT_ENV_OTEL=1',
    span: [
      'mcp.profile',
      'token.label',
      'gen_ai.usage.input_tokens',
      'gen_ai.usage.output_tokens',
      'mcp.cost.usd_estimated',
    ],
    metrics: ['mcp.tokens.used', 'mcp.cost.usd', 'mcp.budget.state'],
  },
  scrapeExample: `scrape_configs:
  - job_name: mcp-aio
    metrics_path: /metrics
    scheme: https
    authorization:
      type: Bearer
      credentials_file: /etc/prometheus/mcp-aio-admin-token
    static_configs:
      - targets: ['your-server.example']`,
  localExample: {
    scheme: 'http',
    target: '127.0.0.1:3000',
    portEnv: 'PORT',
  },
  docs: {
    runbook: 'console/docs/operator-runbook.md',
    proof: 'console/docs/proof/r230-r31-prometheus.md',
    source: 'console/agent-env-mcp-server/src/lib/prometheus-metrics.ts',
    server: 'console/server.ts',
    test: 'console/tests/token-budget.test.ts',
    otelSource: 'console/agent-env-mcp-server/src/lib/otel.ts',
    r223Proof: 'console/docs/proof/r223-operator-alerts.md',
  },
} as const
