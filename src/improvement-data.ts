/*
  Facts for the R238 site section: Continuous Improvement (R226) and operator
  cost alerts with forecast (R223). Every value here is copied from the
  repository and checked by console/tests/site-improvement-data.test.ts:

  - R226 tools, group, API, storage and demo KPI output:
    console/docs/continuous-improvement.md, console/docs/operator-runbook.md
    (section 59) and console/docs/proof/r226-continuous-improvement.md.
  - The frozen R221 set hash is the SHA-256 of the committed JSON file.
  - R223 events, resource, endpoint, forecast fields and OTel names:
    console/docs/operator-runbook.md (section 58) and
    console/docs/proof/r223-operator-alerts.md.
  - Forecast chart rows are the two sample token budgets already shipped in
    src/mcp-apps-data.ts (sampled from the R210 /api/token-budgets payload).
    They are sample data from the repository, not live production telemetry.

  No number here is a live measurement unless the field says so. The R226 demo
  uses example inputs and the tool computes the deltas; the page says that
  explicitly in all six languages.
*/
export const IMPROVEMENT_TOOLS = [
  { name: 'continuous_improvement_cycle', role: 'cycle' },
  { name: 'continuous_improvement_experiment', role: 'experiment' },
  { name: 'continuous_improvement_report', role: 'report' },
] as const

export type ImprovementToolRole = (typeof IMPROVEMENT_TOOLS)[number]['role']
export type ImprovementKpiId = 'tokens_pack' | 'cost' | 'task_success' | 'relevance_accuracy'

export type ImprovementKpi = {
  id: ImprovementKpiId
  current: number
  previous: number
  changePct: number
  improving: boolean
  digits: number
  unit: 'tokens' | 'usd' | 'ratio'
}

export const IMPROVEMENT_FACTS = {
  group: 'optimization_journal',
  runbookSection: 59,
  store: '$AGENT_ENV_HOME/improvement/experiments.json',
  reports: '$AGENT_ENV_HOME/improvement/reports/',
  api: [
    'GET /api/continuous-improvement/report',
    'GET /api/continuous-improvement/experiments',
    'POST /api/continuous-improvement/cycle',
  ],
  decisions: ['adopted', 'reverted', 'inconclusive'],
  frozenSet: {
    name: 'r221-blind-set',
    path: 'console/scripts/agent-ux-r221-blind-queries.json',
    sha256: '8574583a5c73380673f9db3ae9f5d12367da23ce4844c4c2c005eb5833d3be33',
  },
  docs: {
    guide: 'console/docs/continuous-improvement.md',
    proof: 'console/docs/proof/r226-continuous-improvement.md',
    demo: 'console/scripts/continuous-improvement-demo.mts',
    test: 'console/tests/continuous-improvement.test.ts',
    runbook: 'console/docs/operator-runbook.md',
    storeSource: 'console/agent-env-mcp-server/src/store/continuous-improvement.ts',
    toolsSource: 'console/agent-env-mcp-server/src/tools/continuous-improvement.ts',
  },
  demo: {
    experimentId: 'ci_mxtjt84e4c4d99',
    category: 'context',
    sampleSize: 72,
    before: 1000,
    after: 760,
    deltaPct: -24,
    decision: 'adopted',
    exampleInputs: true,
    measuredLive: false,
    kpis: [
      { id: 'tokens_pack', current: 760, previous: 1000, changePct: -24, improving: true, digits: 0, unit: 'tokens' },
      { id: 'cost', current: 0.32, previous: 0.4, changePct: -20, improving: true, digits: 2, unit: 'usd' },
      { id: 'task_success', current: 0.72, previous: 0.7, changePct: 2.8571, improving: true, digits: 2, unit: 'ratio' },
      { id: 'relevance_accuracy', current: 0.82, previous: 0.8, changePct: 2.5, improving: true, digits: 2, unit: 'ratio' },
    ] as ImprovementKpi[],
    outcomeSuccessRate: { current: 1, previous: null as number | null, changePct: null as number | null, improving: null as boolean | null },
    liveExperimentsCommitted: 0,
  },
} as const

export type ForecastSample = {
  id: string
  label: string
  period: 'day' | 'week'
  usedTokens: number
  limitTokens: number
  projectedTokens: number
  usedPct: number
  projectedPct: number
  elapsedPct: number
  warningPct: number
  willExceed: boolean
  state: string
  basis: string
}

export const FORECAST_SAMPLES: ForecastSample[] = [
  {
    id: 'research-agent',
    label: 'research-agent',
    period: 'day',
    usedTokens: 41000,
    limitTokens: 50000,
    projectedTokens: 58571,
    usedPct: 82,
    projectedPct: 117.1,
    elapsedPct: 70,
    warningPct: 80,
    willExceed: true,
    state: 'stop',
    basis: 'linear_window',
  },
  {
    id: 'ci-agent',
    label: 'ci-agent',
    period: 'week',
    usedTokens: 60000,
    limitTokens: 200000,
    projectedTokens: 109091,
    usedPct: 30,
    projectedPct: 54.5,
    elapsedPct: 55,
    warningPct: 75,
    willExceed: false,
    state: 'ok',
    basis: 'linear_window',
  },
]

export const ALERT_FACTS = {
  runbookSection: 58,
  eventTypes: ['budget.warning', 'budget.exceeded', 'slo.warning', 'slo.critical'],
  resource: 'agentenv://alerts',
  endpoint: 'GET /api/operator-alerts',
  scope: 'admin',
  forecastFields: [
    'basis',
    'windowStart',
    'windowEnd',
    'elapsedMs',
    'remainingMs',
    'burnRateTokensPerDay',
    'burnRateUsdPerDay',
    'projectedTokens',
    'projectedUsd',
    'daysToLimit',
    'projectedExceeded',
    'note',
  ],
  linearFields: [
    'basis',
    'elapsedPct',
    'projectedTokens',
    'projectedUsd',
    'projectedTokensPct',
    'projectedUsdPct',
    'projectedPct',
    'willExceed',
    'willExceedBy',
    'state',
  ],
  otel: {
    span: [
      'mcp.profile',
      'token.label',
      'gen_ai.usage.input_tokens',
      'gen_ai.usage.output_tokens',
      'mcp.cost.usd_estimated',
    ],
    metrics: ['mcp.tokens.used', 'mcp.cost.usd', 'mcp.budget.state'],
  },
  docs: {
    proof: 'console/docs/proof/r223-operator-alerts.md',
    runbook: 'console/docs/operator-runbook.md',
    forecastSource: 'console/agent-env-mcp-server/src/lib/token-period-budget.ts',
    alertsSource: 'console/agent-env-mcp-server/src/lib/operator-alerts.ts',
    sampleData: 'src/mcp-apps-data.ts',
  },
} as const
