import { __t, formatNumber, type CatalogKey } from '../lib/i18n'
import { ListState, safeErrorMessage } from '../components/ListState'
import { Coins, RefreshCw } from 'lucide-react'
import { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from 'react'

import { apiRequest, formatTimestamp } from '../lib/api'
import type { BudgetHistoryForecast } from '../lib/budget-history'

interface CostsViewProps {
  refreshSignal: number
}

type BudgetState = 'ok' | 'warning' | 'stop'
type SortKey = 'tokens' | 'resultTokens' | 'calls'
type SortDir = 'asc' | 'desc'

interface BudgetInfo {
  perCallTokens: number | null
  perSessionTokens: number | null
  warningPct: number | null
  hardStopPct: number | null
}

interface SnapshotInfo {
  limitTokens: number | null
  usedTokens: number | null
  usedPct: number | null
  warningAtPct: number | null
  hardStopAtPct: number | null
  state: BudgetState | null
}

interface SessionInfo extends SnapshotInfo {
  sessionId: string | null
  calls: number | null
  resultTokens: number | null
  lastAt: string | null
}

interface LastCallInfo extends SnapshotInfo {
  resultTokens: number | null
  inputTokens: number | null
  outputTokens: number | null
  totalTokens: number | null
  measured: boolean | null
  source: 'measured' | 'estimated' | null
  tokenizer: string | null
  tokenizerEncoding: string | null
  tokenizerVersion: string | null
  measurementReason: string | null
  tool: string | null
  ts: string | null
}

interface ToolRow {
  tool: string | null
  calls: number | null
  tokens: number | null
  resultTokens: number | null
  averageTokens: number | null
  sharePct: number | null
}

interface ProfileRow {
  profile: string | null
  calls: number | null
  tasks: number | null
  tokens: number | null
  averageTokensPerTask: number | null
  sharePct: number | null
}

interface GatewaySavings {
  tasks: number | null
  calls: number | null
  fullTokens: number | null
  fullSchemaTokensPerTask: number | null
  gatewaySchemaTokensPerTask: number | null
  gatewayMetaOverheadPerCall: number | null
  gatewayMetaOverheadTotal: number | null
  dispatchSamples: number | null
  dispatchMeasured: boolean | null
  dispatchReason: string | null
  projectedFullTokens: number | null
  projectedGatewayTokens: number | null
  estimatedSavingTokens: number | null
  estimatedSavingPct: number | null
}

interface Recommendation {
  message: string | null
  title: string | null
}

interface TokenRow {
  key: string
  tokenId: string | null
  label: string | null
  unattributed: boolean
  calls: number | null
  tokens: number | null
  resultTokens: number | null
  sessions: number | null
  sharePct: number | null
}

interface ReportInfo {
  topTools: ToolRow[] | null
  topProfiles: ProfileRow[] | null
  byToken: TokenRow[] | null
  byTokenScope: 'all' | 'own' | null
  gatewaySavings: GatewaySavings | null
  recommendation: Recommendation | null | undefined
}

type TokenBudgetPeriod = 'day' | 'week' | 'month'
type TokenBudgetMode = 'report' | 'enforce' | 'log-only'

interface ScopedBudgetInfo {
  enabled?: boolean
  limitTokens?: number | null
  limitUsd?: number | null
  limitCalls?: number | null
  warningPct?: number
  forecastThresholdPct?: number
  mode?: TokenBudgetMode
}

interface TokenBudgetConfigInfo {
  period: TokenBudgetPeriod
  limitTokens: number | null
  limitUsd: number | null
  limitCalls: number | null
  warningPct: number | null
  forecastThresholdPct?: number | null
  mode: TokenBudgetMode
  groupLimits?: Record<string, ScopedBudgetInfo>
  modelLimits?: Record<string, ScopedBudgetInfo>
  toolLimits?: Record<string, ScopedBudgetInfo>
}

interface TokenBudgetSnapshotInfo {
  period: TokenBudgetPeriod
  mode: TokenBudgetMode
  state: BudgetState
  warningPct: number | null
  usedTokens: number | null
  limitTokens: number | null
  remainingTokens: number | null
  usedTokensPct: number | null
  usedUsd: number | null
  limitUsd: number | null
  remainingUsd: number | null
  usedUsdPct: number | null
  usedPct: number | null
  calls: number | null
  limitCalls: number | null
  remainingCalls: number | null
  usedCallsPct: number | null
  windowStart: string | null
  windowEnd: string | null
  resetsAt: string | null
  retryAfterSeconds: number | null
  exceeded: boolean | null
  exceededBy: 'tokens' | 'usd' | 'calls' | null
  blocked: boolean | null
}

interface TokenBudgetSampleInfo {
  at: string
  calls: number
  tokens: number
  usd: number
}

interface TokenBudgetHistoryInfo extends TokenBudgetSampleInfo {
  periodStart?: string
  deltaCalls?: number
  deltaTokens?: number
  deltaUsd?: number
}

interface TokenBudgetScopedSnapshotInfo {
  scopeType: 'group' | 'model' | 'tool'
  scopeName: string
  scopeKey: string | null
  enabled: boolean
  snapshot: TokenBudgetSnapshotInfo | null
  samples: TokenBudgetSampleInfo[]
  history: TokenBudgetHistoryInfo[]
  historyForecast?: BudgetHistoryForecast | null
}

interface TokenBudgetRowInfo {
  tokenId: string
  label: string | null
  role: string | null
  active: boolean | null
  configured: boolean
  budget: TokenBudgetConfigInfo | null
  snapshot: TokenBudgetSnapshotInfo | null
  scopedSnapshots: TokenBudgetScopedSnapshotInfo[]
  history: TokenBudgetHistoryInfo[]
  historyForecast?: BudgetHistoryForecast | null
}

interface TokenBudgetsInfo {
  defaultMode: TokenBudgetMode | null
  defaultWarningPct: number | null
  defaultPolicy: TokenBudgetConfigInfo | null
  defaultPolicySource: string | null
  items: TokenBudgetRowInfo[]
}

interface CostsData {
  budget: BudgetInfo | null
  session: SessionInfo | null | undefined
  lastCall: LastCallInfo | null
  report: ReportInfo | null
  tokenBudgets: TokenBudgetsInfo | null
}

const TokenBudgetEditor = lazy(() => import('../components/TokenBudgetEditor'))
const HeaderMeteringPanel = lazy(() => import('../components/HeaderMeteringPanel'))

const STATE_META: Record<BudgetState, { labelKey: CatalogKey; box: string; fill: string }> = {
  ok: {
    labelKey: 'costs.budget.stateOk',
    box: 'border-ok/60 bg-ok/20 text-ink',
    fill: 'bg-ph',
  },
  warning: {
    labelKey: 'costs.budget.stateWarning',
    box: 'border-warn/60 bg-warn/20 text-ink',
    fill: 'bg-warn',
  },
  stop: {
    labelKey: 'costs.budget.stateStop',
    box: 'border-danger/70 bg-danger/20 text-ink',
    fill: 'bg-danger',
  },
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function numOrNull(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null
}

function strOrNull(value: unknown): string | null {
  return typeof value === 'string' ? value : null
}

function stateOrNull(value: unknown): BudgetState | null {
  return value === 'ok' || value === 'warning' || value === 'stop' ? value : null
}

function parseBudget(value: unknown): BudgetInfo | null {
  if (!isRecord(value)) return null
  return {
    perCallTokens: numOrNull(value.perCallTokens),
    perSessionTokens: numOrNull(value.perSessionTokens),
    warningPct: numOrNull(value.warningPct),
    hardStopPct: numOrNull(value.hardStopPct),
  }
}

function parseSnapshot(value: Record<string, unknown>): SnapshotInfo {
  return {
    limitTokens: numOrNull(value.limitTokens),
    usedTokens: numOrNull(value.usedTokens),
    usedPct: numOrNull(value.usedPct),
    warningAtPct: numOrNull(value.warningAtPct),
    hardStopAtPct: numOrNull(value.hardStopAtPct),
    state: stateOrNull(value.state),
  }
}

function parseSession(value: unknown): SessionInfo | null | undefined {
  if (value === null) return null
  if (!isRecord(value)) return undefined
  return {
    ...parseSnapshot(value),
    sessionId: strOrNull(value.sessionId),
    calls: numOrNull(value.calls),
    resultTokens: numOrNull(value.resultTokens),
    lastAt: strOrNull(value.lastAt),
  }
}

function parseLastCall(value: unknown): LastCallInfo | null {
  if (!isRecord(value)) return null
  const source = value.source === 'measured' || value.source === 'estimated' ? value.source : null
  return {
    ...parseSnapshot(value),
    resultTokens: numOrNull(value.resultTokens),
    inputTokens: numOrNull(value.inputTokens),
    outputTokens: numOrNull(value.outputTokens),
    totalTokens: numOrNull(value.totalTokens),
    measured: typeof value.measured === 'boolean' ? value.measured : source === null ? null : source === 'measured',
    source,
    tokenizer: strOrNull(value.tokenizer),
    tokenizerEncoding: strOrNull(value.tokenizerEncoding),
    tokenizerVersion: strOrNull(value.tokenizerVersion),
    measurementReason: strOrNull(value.measurementReason),
    tool: strOrNull(value.tool),
    ts: strOrNull(value.ts),
  }
}

function parseToolRow(value: unknown): ToolRow | null {
  if (!isRecord(value)) return null
  return {
    tool: strOrNull(value.tool),
    calls: numOrNull(value.calls),
    tokens: numOrNull(value.tokens),
    resultTokens: numOrNull(value.resultTokens),
    averageTokens: numOrNull(value.averageTokens),
    sharePct: numOrNull(value.sharePct),
  }
}

function parseProfileRow(value: unknown): ProfileRow | null {
  if (!isRecord(value)) return null
  return {
    profile: strOrNull(value.profile),
    calls: numOrNull(value.calls),
    tasks: numOrNull(value.tasks),
    tokens: numOrNull(value.tokens),
    averageTokensPerTask: numOrNull(value.averageTokensPerTask),
    sharePct: numOrNull(value.sharePct),
  }
}

function parseTokenRow(value: unknown): TokenRow | null {
  if (!isRecord(value)) return null
  const tokenId = strOrNull(value.tokenId)
  const key = strOrNull(value.key) ?? tokenId ?? 'unattributed'
  const label = strOrNull(value.label)
  return {
    key,
    tokenId,
    label: label && label.trim() ? label.trim() : null,
    unattributed: value.unattributed === true || key === 'unattributed',
    calls: numOrNull(value.calls),
    tokens: numOrNull(value.tokens),
    resultTokens: numOrNull(value.resultTokens),
    sessions: numOrNull(value.sessions),
    sharePct: numOrNull(value.sharePct),
  }
}

function shortTokenId(id: string): string {
  return id.length > 12 ? `${id.slice(0, 8)}…${id.slice(-4)}` : id
}

function parseGatewaySavings(value: unknown): GatewaySavings | null {
  if (!isRecord(value)) return null
  return {
    tasks: numOrNull(value.tasks),
    calls: numOrNull(value.calls),
    fullTokens: numOrNull(value.fullTokens),
    fullSchemaTokensPerTask: numOrNull(value.fullSchemaTokensPerTask),
    gatewaySchemaTokensPerTask: numOrNull(value.gatewaySchemaTokensPerTask),
    gatewayMetaOverheadPerCall: numOrNull(value.gatewayMetaOverheadPerCall),
    gatewayMetaOverheadTotal: numOrNull(value.gatewayMetaOverheadTotal),
    dispatchSamples: numOrNull(value.dispatchSamples),
    dispatchMeasured: typeof value.dispatchMeasured === 'boolean' ? value.dispatchMeasured : null,
    dispatchReason: strOrNull(value.dispatchReason),
    projectedFullTokens: numOrNull(value.projectedFullTokens),
    projectedGatewayTokens: numOrNull(value.projectedGatewayTokens),
    estimatedSavingTokens: numOrNull(value.estimatedSavingTokens),
    estimatedSavingPct: numOrNull(value.estimatedSavingPct),
  }
}

function parseRecommendation(value: unknown): Recommendation | null | undefined {
  if (value === null) return null
  if (!isRecord(value)) return undefined
  return {
    message: strOrNull(value.message),
    title: strOrNull(value.title),
  }
}

function parseReport(value: unknown): ReportInfo | null {
  if (!isRecord(value)) return null
  const tools = Array.isArray(value.topTools)
    ? (value.topTools.map(parseToolRow).filter((row) => row !== null) as ToolRow[])
    : null
  const profiles = Array.isArray(value.topProfiles)
    ? (value.topProfiles.map(parseProfileRow).filter((row) => row !== null) as ProfileRow[])
    : null
  const tokens = Array.isArray(value.byToken)
    ? (value.byToken.map(parseTokenRow).filter((row) => row !== null) as TokenRow[])
    : null
  const scope = value.byTokenScope === 'all' || value.byTokenScope === 'own' ? value.byTokenScope : null
  return {
    topTools: tools,
    topProfiles: profiles,
    byToken: tokens,
    byTokenScope: scope,
    gatewaySavings: parseGatewaySavings(value.gatewaySavings),
    recommendation: 'recommendation' in value ? parseRecommendation(value.recommendation) : undefined,
  }
}

function periodOrNull(value: unknown): TokenBudgetPeriod | null {
  return value === 'day' || value === 'week' || value === 'month' ? value : null
}

function modeOrNull(value: unknown): TokenBudgetMode | null {
  return value === 'report' || value === 'enforce' || value === 'log-only' ? value : null
}

function parseScopedLimits(value: unknown): Record<string, ScopedBudgetInfo> | undefined {
  if (!isRecord(value)) return undefined
  const out: Record<string, ScopedBudgetInfo> = {}
  for (const [name, raw] of Object.entries(value)) {
    if (!isRecord(raw)) continue
    const entry: ScopedBudgetInfo = {
      enabled: typeof raw.enabled === 'boolean' ? raw.enabled : undefined,
      limitTokens: numOrNull(raw.limitTokens),
      limitUsd: numOrNull(raw.limitUsd),
      limitCalls: numOrNull(raw.limitCalls),
      warningPct: numOrNull(raw.warningPct) ?? undefined,
      forecastThresholdPct: numOrNull(raw.forecastThresholdPct) ?? undefined,
      mode: modeOrNull(raw.mode) ?? undefined,
    }
    out[name] = entry
  }
  return Object.keys(out).length > 0 ? out : undefined
}

function parseTokenBudgetConfig(value: unknown): TokenBudgetConfigInfo | null {
  if (!isRecord(value)) return null
  const period = periodOrNull(value.period)
  if (!period) return null
  return {
    period,
    limitTokens: numOrNull(value.limitTokens),
    limitUsd: numOrNull(value.limitUsd),
    limitCalls: numOrNull(value.limitCalls),
    warningPct: numOrNull(value.warningPct),
    forecastThresholdPct: numOrNull(value.forecastThresholdPct),
    mode: modeOrNull(value.mode) ?? 'report',
    groupLimits: parseScopedLimits(value.groupLimits),
    modelLimits: parseScopedLimits(value.modelLimits),
    toolLimits: parseScopedLimits(value.toolLimits),
  }
}

function parseTokenBudgetSnapshot(value: unknown): TokenBudgetSnapshotInfo | null {
  if (!isRecord(value)) return null
  const period = periodOrNull(value.period)
  const state = stateOrNull(value.state)
  if (!period || !state) return null
  return {
    period,
    mode: modeOrNull(value.mode) ?? 'report',
    state,
    warningPct: numOrNull(value.warningPct),
    usedTokens: numOrNull(value.usedTokens),
    limitTokens: numOrNull(value.limitTokens),
    remainingTokens: numOrNull(value.remainingTokens),
    usedTokensPct: numOrNull(value.usedTokensPct),
    usedUsd: numOrNull(value.usedUsd),
    limitUsd: numOrNull(value.limitUsd),
    remainingUsd: numOrNull(value.remainingUsd),
    usedUsdPct: numOrNull(value.usedUsdPct),
    usedPct: numOrNull(value.usedPct),
    calls: numOrNull(value.calls),
    limitCalls: numOrNull(value.limitCalls),
    remainingCalls: numOrNull(value.remainingCalls),
    usedCallsPct: numOrNull(value.usedCallsPct),
    windowStart: strOrNull(value.windowStart),
    windowEnd: strOrNull(value.windowEnd),
    resetsAt: strOrNull(value.resetsAt),
    retryAfterSeconds: numOrNull(value.retryAfterSeconds),
    exceeded: typeof value.exceeded === 'boolean' ? value.exceeded : null,
    exceededBy: value.exceededBy === 'tokens' || value.exceededBy === 'usd' || value.exceededBy === 'calls' ? value.exceededBy : null,
    blocked: typeof value.blocked === 'boolean' ? value.blocked : null,
  }
}

function parseSamples(value: unknown): TokenBudgetSampleInfo[] {
  if (!Array.isArray(value)) return []
  const out: TokenBudgetSampleInfo[] = []
  for (const candidate of value) {
    if (!isRecord(candidate)) continue
    const at = strOrNull(candidate.at)
    if (!at) continue
    out.push({
      at,
      calls: numOrNull(candidate.calls) ?? 0,
      tokens: numOrNull(candidate.tokens) ?? 0,
      usd: numOrNull(candidate.usd) ?? 0,
    })
  }
  return out
}

function parseHistory(value: unknown): TokenBudgetHistoryInfo[] {
  if (!Array.isArray(value)) return []
  const out: TokenBudgetHistoryInfo[] = []
  for (const candidate of value) {
    if (!isRecord(candidate)) continue
    const at = strOrNull(candidate.at)
    if (!at) continue
    out.push({
      at,
      calls: numOrNull(candidate.calls) ?? 0,
      tokens: numOrNull(candidate.tokens) ?? 0,
      usd: numOrNull(candidate.usd) ?? 0,
      periodStart: strOrNull(candidate.periodStart) ?? undefined,
      deltaCalls: numOrNull(candidate.deltaCalls) ?? undefined,
      deltaTokens: numOrNull(candidate.deltaTokens) ?? undefined,
      deltaUsd: numOrNull(candidate.deltaUsd) ?? undefined,
    })
  }
  return out
}

function parseScopedSnapshots(value: unknown): TokenBudgetScopedSnapshotInfo[] {
  if (!Array.isArray(value)) return []
  const out: TokenBudgetScopedSnapshotInfo[] = []
  for (const candidate of value) {
    if (!isRecord(candidate)) continue
    const scopeType = candidate.scopeType
    const scopeName = strOrNull(candidate.scopeName)
    if ((scopeType !== 'group' && scopeType !== 'model' && scopeType !== 'tool') || !scopeName) continue
    out.push({
      scopeType,
      scopeName,
      scopeKey: strOrNull(candidate.scopeKey),
      enabled: candidate.enabled !== false,
      snapshot: parseTokenBudgetSnapshot(candidate.snapshot),
      samples: parseSamples(candidate.samples),
      history: parseHistory(candidate.history),
      historyForecast: isRecord(candidate.historyForecast) ? (candidate.historyForecast as unknown as BudgetHistoryForecast) : null,
    })
  }
  return out
}

function parseTokenBudgets(value: unknown): TokenBudgetsInfo | null {
  if (!isRecord(value) || !Array.isArray(value.items)) return null
  const items: TokenBudgetRowInfo[] = []
  for (const candidate of value.items) {
    if (!isRecord(candidate)) continue
    const tokenId = strOrNull(candidate.tokenId)
    if (!tokenId) continue
    const budget = parseTokenBudgetConfig(candidate.budget)
    items.push({
      tokenId,
      label: strOrNull(candidate.label),
      role: strOrNull(candidate.role),
      active: typeof candidate.active === 'boolean' ? candidate.active : null,
      configured: candidate.configured === true || budget !== null,
      budget,
      snapshot: parseTokenBudgetSnapshot(candidate.snapshot),
      scopedSnapshots: parseScopedSnapshots(candidate.scopedSnapshots),
      history: parseHistory(candidate.history),
      historyForecast: isRecord(candidate.historyForecast) ? (candidate.historyForecast as unknown as BudgetHistoryForecast) : null,
    })
  }
  return {
    defaultMode: modeOrNull(value.defaultMode),
    defaultWarningPct: numOrNull(value.defaultWarningPct),
    defaultPolicy: parseTokenBudgetConfig(value.defaultPolicy),
    defaultPolicySource: strOrNull(value.defaultPolicySource),
    items,
  }
}

function formatUsd(value: number | null): string {
  if (value === null) return __t('costs.noData')
  const rounded = Math.abs(value) >= 1 ? value.toFixed(2) : value.toFixed(6).replace(/0+$/, '').replace(/\.$/, '')
  return `$${rounded}`
}

function parseCosts(raw: unknown): CostsData {
  const root = isRecord(raw) ? raw : {}
  return {
    budget: parseBudget(root.budget),
    session: 'session' in root ? parseSession(root.session) : undefined,
    lastCall: 'lastCall' in root && root.lastCall !== null ? parseLastCall(root.lastCall) : null,
    report: 'report' in root ? parseReport(root.report) : null,
    tokenBudgets: parseTokenBudgets(root.tokenBudgets),
  }
}

function sortTools(rows: ToolRow[], key: SortKey, dir: SortDir): ToolRow[] {
  const factor = dir === 'asc' ? 1 : -1
  return [...rows].sort((a, b) => {
    const left = a[key]
    const right = b[key]
    if (left === null && right === null) return 0
    if (left === null) return 1
    if (right === null) return -1
    return (left - right) * factor
  })
}

function ProgressBar({
  pct,
  warningPct,
  state,
  label,
}: {
  pct: number | null
  warningPct: number | null
  state: BudgetState | null
  label: string
}) {
  const clamped = pct === null ? 0 : Math.max(0, Math.min(100, pct))
  const fillClass = state ? STATE_META[state].fill : 'bg-ph'
  return (
    <div
      className="relative h-3 w-full overflow-hidden rounded-sm border border-line bg-raised"
      role="progressbar"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={pct === null ? 0 : Math.round(clamped)}
    >
      {pct !== null && <div className={`absolute inset-y-0 left-0 ${fillClass}`} style={{ width: `${clamped}%` }} />}
      {warningPct !== null && (
        <div
          className="absolute inset-y-0 w-0.5 bg-warn"
          style={{ left: `${Math.max(0, Math.min(100, warningPct))}%` }}
        />
      )}
    </div>
  )
}

export function CostsView({ refreshSignal }: CostsViewProps) {
  const [data, setData] = useState<CostsData | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [lastReadAt, setLastReadAt] = useState<string | null>(null)
  const [sortKey, setSortKey] = useState<SortKey>('tokens')
  const [sortDir, setSortDir] = useState<SortDir>('desc')
  const inFlightRef = useRef(false)

  const load = useCallback(async () => {
    if (inFlightRef.current) return
    inFlightRef.current = true
    setLoading(true)
    try {
      const raw = await apiRequest<unknown>('/api/costs')
      setData(parseCosts(raw))
      setError(null)
      setLastReadAt(new Date().toISOString())
    } catch (err) {
      setError(err instanceof Error ? err.message : '')
    } finally {
      inFlightRef.current = false
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    void load()
  }, [load, refreshSignal])

  const sortedTools = useMemo(() => {
    const rows = data?.report?.topTools
    if (!rows) return null
    return sortTools(rows, sortKey, sortDir)
  }, [data, sortKey, sortDir])

  const toggleSort = useCallback(
    (key: SortKey) => {
      if (sortKey === key) {
        setSortDir((dir) => (dir === 'asc' ? 'desc' : 'asc'))
      } else {
        setSortKey(key)
        setSortDir('desc')
      }
    },
    [sortKey],
  )

  const sortHeader = (key: SortKey, labelKey: CatalogKey) => {
    const active = sortKey === key
    const ariaSort = active ? (sortDir === 'asc' ? 'ascending' : 'descending') : 'none'
    return (
      <th scope="col" aria-sort={ariaSort} className="px-2 py-1.5 text-right font-medium">
        <button
          type="button"
          onClick={() => toggleSort(key)}
          className="inline-flex min-h-8 cursor-pointer items-center justify-end gap-1 font-medium text-ink hover:text-ph"
        >
          <span>{__t(labelKey)}</span>
          <span aria-hidden="true" className="font-mono">
            {active ? (sortDir === 'asc' ? '↑' : '↓') : '↕'}
          </span>
        </button>
      </th>
    )
  }

  const banner = (
    <div className="tube phosphor">
      <div className="tube-content flex flex-col gap-4 p-5 xl:flex-row xl:items-start xl:justify-between">
        <div className="min-w-0 space-y-1.5">
          <div className="flex items-center gap-2">
            <Coins className="h-4 w-4 shrink-0" aria-hidden="true" />
            <h2 className="min-w-0 text-lead uppercase tracking-wide">{__t('costs.title')}</h2>
          </div>
          <p className="text-body text-ink">{__t('costs.subtitle')}</p>
          <p className="font-mono text-micro tabular-nums text-ink">
            {lastReadAt
              ? __t('costs.lastRead', { when: formatTimestamp(lastReadAt) })
              : loading
                ? __t('costs.loading')
                : __t('costs.noData')}
          </p>
        </div>
        <div className="flex shrink-0 flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => void load()}
            className="inline-flex min-h-8 cursor-pointer items-center gap-1.5 border-2 border-ph-faint px-3 py-1.5 text-body text-ph hover:bg-ph/15"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} aria-hidden="true" />
            <span>{__t('costs.refresh')}</span>
          </button>
        </div>
      </div>
      <div className="tube-layer tube-scanlines" aria-hidden="true" />
      <div className="tube-layer tube-vignette" aria-hidden="true" />
    </div>
  )

  if (!data) {
    return (
      <div className="space-y-4">
        {banner}
        {error ? (
          <div role="alert" className="border-2 border-danger/70 bg-danger/30 p-3.5 text-body text-ink">
            {__t('costs.loadError')} {error}
          </div>
        ) : (
          <p role="status" className="p-4 text-ph-dim">
            {__t('costs.loading')}
          </p>
        )}
      </div>
    )
  }

  const budget = data.budget
  const session = data.session
  const lastCall = data.lastCall
  const report = data.report

  const sessionFresh = session === null || (session !== null && session !== undefined && session.calls === 0)
  const sessionMissing = session === undefined
  const sessionLimit = session?.limitTokens ?? budget?.perSessionTokens ?? null
  const sessionWarningPct = session?.warningAtPct ?? budget?.warningPct ?? null
  const sessionState = sessionFresh ? null : sessionMissing ? null : (session?.state ?? null)
  const sessionPct = sessionFresh || sessionMissing ? null : (session?.usedPct ?? null)

  const callFresh = sessionFresh || lastCall === null
  const callMissing = !budget && !lastCall
  const callLimit = lastCall?.limitTokens ?? budget?.perCallTokens ?? null
  const callUsed = lastCall?.usedTokens ?? null
  const callPct = callFresh || callMissing ? null : (lastCall?.usedPct ?? null)
  const callWarningPct = lastCall?.warningAtPct ?? budget?.warningPct ?? null
  const callState = callFresh || callMissing ? null : (lastCall?.state ?? null)

  const gateway = report?.gatewaySavings ?? null
  const recommendation = report?.recommendation
  const recommendationText = recommendation && (recommendation.message ?? recommendation.title)
  const dispatchMeasured = gateway !== null && gateway.dispatchMeasured === true && gateway.gatewayMetaOverheadPerCall !== null

  return (
    <div className="space-y-6">
      {banner}

      {error && (
        <ListState
          kind="error"
          message={safeErrorMessage(error, __t('r352.error.none'))}
          onAction={() => void load()}
        />
      )}

      <section aria-labelledby="costs-budgets-heading" className="space-y-3">
        <h3 id="costs-budgets-heading" className="text-lead uppercase tracking-wide text-ink">
          {__t('costs.section.budgets')}
        </h3>
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          <article className="space-y-3 rounded-lg border border-line bg-surface p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h4 className="text-body font-medium text-ink">{__t('costs.budget.callTitle')}</h4>
              <span
                className={`inline-flex items-center border px-1.5 py-0.5 font-mono text-micro ${
                  callState && !callFresh && !callMissing ? STATE_META[callState].box : 'border-line text-ink'
                }`}
              >
                {callState && !callFresh && !callMissing ? __t(STATE_META[callState].labelKey) : __t('costs.noData')}
              </span>
            </div>
            <p className="font-mono text-micro text-muted-ink">
              {callLimit === null
                ? __t('costs.noData')
                : __t('costs.budget.limit', { limit: formatNumber(callLimit) })}
            </p>
            {callFresh ? (
              <p className="text-body text-ink">{__t('costs.budget.fresh')}</p>
            ) : callMissing || callUsed === null || callLimit === null || callPct === null ? (
              <p className="text-body text-ink">{__t('costs.noData')}</p>
            ) : (
              <>
                <p className="font-mono text-body tabular-nums text-ink">
                  {__t('costs.budget.usage', {
                    used: formatNumber(callUsed),
                    limit: formatNumber(callLimit),
                    pct: formatNumber(callPct),
                  })}
                  {lastCall?.source === 'estimated' && (
                    <span className="text-micro text-muted-ink">
                      {' '}
                      {__t('costs.budget.estimated')}
                      {lastCall.measurementReason ? ` · ${lastCall.measurementReason}` : ''}
                    </span>
                  )}
                  {lastCall?.source === 'measured' && (
                    <span className="text-micro text-muted-ink">
                      {' '}
                      {__t('costs.budget.measured')}
                      {lastCall.tokenizer
                        ? ` · ${lastCall.tokenizer}${lastCall.tokenizerEncoding ? ` ${lastCall.tokenizerEncoding}` : ''}${lastCall.tokenizerVersion ? `@${lastCall.tokenizerVersion}` : ''}`
                        : ''}
                    </span>
                  )}
                </p>
                <p className="font-mono text-micro text-muted-ink">
                  {lastCall?.tool &&
                  lastCall.inputTokens !== null &&
                  lastCall.outputTokens !== null &&
                  lastCall.ts
                    ? __t('costs.budget.lastCallMeta', {
                        tool: lastCall.tool,
                        input: formatNumber(lastCall.inputTokens),
                        output: formatNumber(lastCall.outputTokens),
                        when: formatTimestamp(lastCall.ts),
                      })
                    : `${__t('costs.budget.lastCallLabel')}${lastCall?.tool ? ` · ${lastCall.tool}` : ` · ${__t('costs.noData')}`}`}
                </p>
              </>
            )}
            <ProgressBar
              pct={callPct}
              warningPct={callWarningPct}
              state={callState}
              label={__t('costs.budget.callTitle')}
            />
            <p className="font-mono text-micro text-muted-ink">
              {callWarningPct === null
                ? __t('costs.noData')
                : __t('costs.budget.threshold', { pct: formatNumber(callWarningPct) })}
            </p>
          </article>

          <article className="space-y-3 rounded-lg border border-line bg-surface p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h4 className="text-body font-medium text-ink">{__t('costs.budget.sessionTitle')}</h4>
              <span
                className={`inline-flex items-center border px-1.5 py-0.5 font-mono text-micro ${
                  sessionState && !sessionFresh ? STATE_META[sessionState].box : 'border-line text-ink'
                }`}
              >
                {sessionState && !sessionFresh ? __t(STATE_META[sessionState].labelKey) : __t('costs.noData')}
              </span>
            </div>
            <p className="font-mono text-micro text-muted-ink">
              {sessionLimit === null
                ? __t('costs.noData')
                : __t('costs.budget.limit', { limit: formatNumber(sessionLimit) })}
            </p>
            {sessionFresh ? (
              <p className="text-body text-ink">{__t('costs.budget.fresh')}</p>
            ) : sessionMissing || session?.usedTokens === null || session?.usedTokens === undefined || sessionPct === null ? (
              <p className="text-body text-ink">{__t('costs.noData')}</p>
            ) : (
              <>
                <p className="font-mono text-body tabular-nums text-ink">
                  {sessionLimit === null
                    ? __t('costs.noData')
                    : __t('costs.budget.usage', {
                        used: formatNumber(session.usedTokens),
                        limit: formatNumber(sessionLimit),
                        pct: formatNumber(sessionPct),
                      })}
                </p>
                <p className="font-mono text-micro text-muted-ink">
                  {session.sessionId && session.calls !== null && session.resultTokens !== null
                    ? __t('costs.budget.sessionMeta', {
                        session: session.sessionId,
                        calls: formatNumber(session.calls),
                        tokens: formatNumber(session.resultTokens),
                      })
                    : __t('costs.noData')}
                </p>
              </>
            )}
            <ProgressBar
              pct={sessionPct}
              warningPct={sessionWarningPct}
              state={sessionState}
              label={__t('costs.budget.sessionTitle')}
            />
            <p className="font-mono text-micro text-muted-ink">
              {sessionWarningPct === null
                ? __t('costs.noData')
                : __t('costs.budget.threshold', { pct: formatNumber(sessionWarningPct) })}
            </p>
          </article>
        </div>
      </section>

      {data.tokenBudgets !== null && (
        <section aria-labelledby="costs-token-budgets-heading" className="space-y-3">
          <h3 id="costs-token-budgets-heading" className="text-lead uppercase tracking-wide text-ink">
            {__t('costs.section.tokenBudgets')}
          </h3>
          <p className="text-body text-ink">{__t('costs.tokenBudgets.hint')}</p>
          {data.tokenBudgets.items.length === 0 ? (
            <ListState
              kind="empty"
              message={__t('r352.empty.none')}
              actionLabel={__t('r352.action.refresh')}
              onAction={() => void load()}
            />
          ) : (
            <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
              {data.tokenBudgets.items.map((row) => {
                const snapshot = row.snapshot
                const state = snapshot?.state ?? null
                const period = snapshot?.period ?? row.budget?.period ?? 'day'
                const mode = snapshot?.mode ?? row.budget?.mode ?? 'report'
                const limitTokens = snapshot?.limitTokens ?? row.budget?.limitTokens ?? null
                const limitUsd = snapshot?.limitUsd ?? row.budget?.limitUsd ?? null
                const limitCalls = snapshot?.limitCalls ?? row.budget?.limitCalls ?? null
                const warningPct = snapshot?.warningPct ?? row.budget?.warningPct ?? null
                return (
                  <article key={row.tokenId} className="min-w-0 space-y-3 rounded-lg border border-line bg-surface p-4">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div className="min-w-0">
                        <h4 className="break-words text-body font-medium text-ink">
                          {row.label?.trim() ? row.label : shortTokenId(row.tokenId)}
                        </h4>
                        <p className="break-all font-mono text-micro text-muted-ink">{row.tokenId}</p>
                      </div>
                      <span
                        className={`inline-flex shrink-0 items-center border px-1.5 py-0.5 font-mono text-micro ${
                          row.configured && state ? STATE_META[state].box : 'border-line text-ink'
                        }`}
                      >
                        {row.configured && state ? __t(STATE_META[state].labelKey) : __t('costs.tokenBudgets.noBudget')}
                      </span>
                    </div>
                    {!row.configured || !snapshot ? (
                      <p className="text-body text-ink">{__t('costs.tokenBudgets.noBudgetHint')}</p>
                    ) : (
                      <>
                        <dl className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                          <div className="min-w-0 rounded-md border border-line p-2.5">
                            <dt className="text-micro text-muted-ink">{__t('costs.tokenBudgets.tokensLabel')}</dt>
                            <dd className="break-words font-mono text-micro tabular-nums text-ink">
                              {limitTokens !== null
                                ? __t('costs.tokenBudgets.usedTokens', {
                                    used: formatNumber(snapshot.usedTokens ?? 0),
                                    limit: formatNumber(limitTokens),
                                    pct: formatNumber(snapshot.usedTokensPct ?? 0),
                                  })
                                : __t('costs.tokenBudgets.usedTokensNoLimit', {
                                    used: formatNumber(snapshot.usedTokens ?? 0),
                                  })}
                            </dd>
                            <dd className="break-words font-mono text-micro tabular-nums text-muted-ink">
                              {limitTokens !== null
                                ? __t('costs.tokenBudgets.remainingTokens', {
                                    remaining: formatNumber(snapshot.remainingTokens ?? 0),
                                  })
                                : __t('costs.tokenBudgets.unlimited')}
                            </dd>
                          </div>
                          <div className="min-w-0 rounded-md border border-line p-2.5">
                            <dt className="text-micro text-muted-ink">{__t('costs.tokenBudgets.callsLabel')}</dt>
                            <dd className="break-words font-mono text-micro tabular-nums text-ink">
                              {limitCalls !== null
                                ? __t('costs.tokenBudgets.usedCalls', {
                                    used: formatNumber(snapshot.calls ?? 0),
                                    limit: formatNumber(limitCalls),
                                    pct: formatNumber(snapshot.usedCallsPct ?? 0),
                                  })
                                : __t('costs.tokenBudgets.usedCallsNoLimit', {
                                    used: formatNumber(snapshot.calls ?? 0),
                                  })}
                            </dd>
                            <dd className="break-words font-mono text-micro tabular-nums text-muted-ink">
                              {limitCalls !== null
                                ? __t('costs.tokenBudgets.remainingCalls', {
                                    remaining: formatNumber(snapshot.remainingCalls ?? 0),
                                  })
                                : __t('costs.tokenBudgets.unlimited')}
                            </dd>
                          </div>
                          <div className="min-w-0 rounded-md border border-line p-2.5">
                            <dt className="text-micro text-muted-ink">{__t('costs.tokenBudgets.usdLabel')}</dt>
                            <dd className="break-words font-mono text-micro tabular-nums text-ink">
                              {limitUsd !== null
                                ? __t('costs.tokenBudgets.usedUsd', {
                                    used: formatUsd(snapshot.usedUsd ?? 0),
                                    limit: formatUsd(limitUsd),
                                    pct: formatNumber(snapshot.usedUsdPct ?? 0),
                                  })
                                : __t('costs.tokenBudgets.usedUsdNoLimit', {
                                    used: formatUsd(snapshot.usedUsd ?? 0),
                                  })}
                            </dd>
                            <dd className="break-words font-mono text-micro tabular-nums text-muted-ink">
                              {limitUsd !== null
                                ? __t('costs.tokenBudgets.remainingUsd', {
                                    remaining: formatUsd(snapshot.remainingUsd ?? 0),
                                  })
                                : __t('costs.tokenBudgets.unlimited')}
                            </dd>
                          </div>
                        </dl>
                        {limitTokens !== null && (
                          <ProgressBar
                            pct={snapshot.usedTokensPct}
                            warningPct={warningPct}
                            state={state}
                            label={`${row.label?.trim() ? row.label : row.tokenId} — ${__t('costs.tokenBudgets.tokensLabel')}`}
                          />
                        )}
                        {limitUsd !== null && (
                          <ProgressBar
                            pct={snapshot.usedUsdPct}
                            warningPct={warningPct}
                            state={state}
                            label={`${row.label?.trim() ? row.label : row.tokenId} — ${__t('costs.tokenBudgets.usdLabel')}`}
                          />
                        )}
                        {limitCalls !== null && (
                          <ProgressBar
                            pct={snapshot.usedCallsPct}
                            warningPct={warningPct}
                            state={state}
                            label={`${row.label?.trim() ? row.label : row.tokenId} — ${__t('costs.tokenBudgets.callsLabel')}`}
                          />
                        )}
                        <p className="break-words font-mono text-micro text-muted-ink">
                          {__t('costs.tokenBudgets.meta', {
                            period: __t(`costs.tokenBudgets.period.${period}` as CatalogKey),
                            mode: __t(`costs.tokenBudgets.mode.${mode}` as CatalogKey),
                            warning: formatNumber(warningPct ?? 0),
                            calls: formatNumber(snapshot.calls ?? 0),
                          })}
                        </p>
                        {snapshot.windowEnd && (
                          <p className="break-words font-mono text-micro text-muted-ink">
                            {__t('costs.tokenBudgets.resetsAt', { when: formatTimestamp(snapshot.windowEnd) })}
                          </p>
                        )}
                      </>
                    )}
                  </article>
                )
              })}
            </div>
          )}
          <Suspense fallback={null}>
            <TokenBudgetEditor
              items={data.tokenBudgets.items}
              defaultMode={data.tokenBudgets.defaultMode}
              defaultWarningPct={data.tokenBudgets.defaultWarningPct}
              defaultPolicy={data.tokenBudgets.defaultPolicy}
              defaultPolicySource={data.tokenBudgets.defaultPolicySource}
              onSaved={load}
            />
          </Suspense>
        </section>
      )}

      <section aria-labelledby="costs-tools-heading" className="space-y-3">
        <h3 id="costs-tools-heading" className="text-lead uppercase tracking-wide text-ink">
          {__t('costs.section.tools')}
        </h3>
        <p className="text-body text-ink">{__t('costs.toolsHint')}</p>
        <div className="rounded-lg border border-line bg-surface p-4">
          {sortedTools === null ? (
            <p className="text-body text-ink">{__t('costs.noData')}</p>
          ) : sortedTools.length === 0 ? (
            <ListState
              kind="empty"
              message={__t('r352.empty.none')}
              actionLabel={__t('r352.action.refresh')}
              onAction={() => void load()}
            />
          ) : (
            <div className="overflow-x-auto" tabIndex={0} aria-label={__t('costs.section.tools')}>
              <table className="w-full min-w-[46rem] border-collapse text-left text-micro">
                <thead>
                  <tr className="border-b border-line text-muted-ink">
                    <th scope="col" className="px-2 py-1.5 font-medium">{__t('costs.table.tool')}</th>
                    {sortHeader('calls', 'costs.table.calls')}
                    {sortHeader('tokens', 'costs.table.tokens')}
                    {sortHeader('resultTokens', 'costs.table.resultTokens')}
                    <th scope="col" className="px-2 py-1.5 text-right font-medium">{__t('costs.table.share')}</th>
                  </tr>
                </thead>
                <tbody>
                  {sortedTools.map((row, index) => (
                    <tr key={`${row.tool ?? 'unknown'}-${index}`} className="border-b border-line align-top">
                      <td className="break-words px-2 py-1.5 font-mono text-ink">
                        {row.tool ?? __t('costs.noData')}
                      </td>
                      <td className="px-2 py-1.5 text-right font-mono tabular-nums text-ink">
                        {row.calls === null ? __t('costs.noData') : formatNumber(row.calls)}
                      </td>
                      <td className="px-2 py-1.5 text-right font-mono tabular-nums text-ink">
                        {row.tokens === null ? __t('costs.noData') : formatNumber(row.tokens)}
                      </td>
                      <td className="px-2 py-1.5 text-right font-mono tabular-nums text-ink">
                        {row.resultTokens === null ? __t('costs.noData') : formatNumber(row.resultTokens)}
                      </td>
                      <td className="px-2 py-1.5 text-right font-mono tabular-nums text-ink">
                        {row.sharePct === null ? __t('costs.noData') : `${formatNumber(row.sharePct)}%`}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </section>

      <Suspense fallback={null}>
        <HeaderMeteringPanel />
      </Suspense>

      <section aria-labelledby="costs-profiles-heading" className="space-y-3">
        <h3 id="costs-profiles-heading" className="text-lead uppercase tracking-wide text-ink">
          {__t('costs.section.profiles')}
        </h3>
        <div className="rounded-lg border border-line bg-surface p-4">
          {report?.topProfiles === null || report?.topProfiles === undefined ? (
            <p className="text-body text-ink">{__t('costs.noData')}</p>
          ) : report.topProfiles.length === 0 ? (
            <ListState
              kind="empty"
              message={__t('r352.empty.none')}
              actionLabel={__t('r352.action.refresh')}
              onAction={() => void load()}
            />
          ) : (
            <div className="overflow-x-auto" tabIndex={0} aria-label={__t('costs.section.profiles')}>
              <table className="w-full min-w-[42rem] border-collapse text-left text-micro">
                <thead>
                  <tr className="border-b border-line text-muted-ink">
                    <th scope="col" className="px-2 py-1.5 font-medium">{__t('costs.table.profile')}</th>
                    <th scope="col" className="px-2 py-1.5 text-right font-medium">{__t('costs.table.tasks')}</th>
                    <th scope="col" className="px-2 py-1.5 text-right font-medium">{__t('costs.table.calls')}</th>
                    <th scope="col" className="px-2 py-1.5 text-right font-medium">{__t('costs.table.tokens')}</th>
                    <th scope="col" className="px-2 py-1.5 text-right font-medium">{__t('costs.table.averagePerTask')}</th>
                    <th scope="col" className="px-2 py-1.5 text-right font-medium">{__t('costs.table.share')}</th>
                  </tr>
                </thead>
                <tbody>
                  {report.topProfiles.map((row, index) => (
                    <tr key={`${row.profile ?? 'unknown'}-${index}`} className="border-b border-line align-top">
                      <td className="break-words px-2 py-1.5 font-mono text-ink">
                        {row.profile ?? __t('costs.noData')}
                      </td>
                      <td className="px-2 py-1.5 text-right font-mono tabular-nums text-ink">
                        {row.tasks === null ? __t('costs.noData') : formatNumber(row.tasks)}
                      </td>
                      <td className="px-2 py-1.5 text-right font-mono tabular-nums text-ink">
                        {row.calls === null ? __t('costs.noData') : formatNumber(row.calls)}
                      </td>
                      <td className="px-2 py-1.5 text-right font-mono tabular-nums text-ink">
                        {row.tokens === null ? __t('costs.noData') : formatNumber(row.tokens)}
                      </td>
                      <td className="px-2 py-1.5 text-right font-mono tabular-nums text-ink">
                        {row.averageTokensPerTask === null ? __t('costs.noData') : formatNumber(row.averageTokensPerTask)}
                      </td>
                      <td className="px-2 py-1.5 text-right font-mono tabular-nums text-ink">
                        {row.sharePct === null ? __t('costs.noData') : `${formatNumber(row.sharePct)}%`}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </section>

      {report?.byTokenScope === 'all' && (
        <section aria-labelledby="costs-tokens-heading" className="space-y-3">
          <h3 id="costs-tokens-heading" className="text-lead uppercase tracking-wide text-ink">
            {__t('costs.section.tokens')}
          </h3>
          <p className="text-body text-ink">{__t('costs.tokens.hint')}</p>
          <div className="rounded-lg border border-line bg-surface p-4">
            {report.byToken === null ? (
              <p className="text-body text-ink">{__t('costs.noData')}</p>
            ) : report.byToken.length === 0 ? (
              <ListState
                kind="empty"
                message={__t('r352.empty.none')}
                actionLabel={__t('r352.action.refresh')}
                onAction={() => void load()}
              />
            ) : (
              <div className="overflow-x-auto" tabIndex={0} aria-label={__t('costs.section.tokens')}>
                <table className="w-full min-w-[46rem] border-collapse text-left text-micro">
                  <thead>
                    <tr className="border-b border-line text-muted-ink">
                      <th scope="col" className="px-2 py-1.5 font-medium">{__t('costs.tokens.label')}</th>
                      <th scope="col" className="px-2 py-1.5 text-right font-medium">{__t('costs.table.calls')}</th>
                      <th scope="col" className="px-2 py-1.5 text-right font-medium">{__t('costs.table.tokens')}</th>
                      <th scope="col" className="px-2 py-1.5 text-right font-medium">{__t('costs.table.resultTokens')}</th>
                      <th scope="col" className="px-2 py-1.5 text-right font-medium">{__t('costs.tokens.sessions')}</th>
                      <th scope="col" className="px-2 py-1.5 text-right font-medium">{__t('costs.table.share')}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {report.byToken.map((row) => (
                      <tr key={row.key} className="border-b border-line align-top">
                        <td className="break-words px-2 py-1.5 text-ink" title={row.tokenId ?? 'unattributed'}>
                          {row.unattributed
                            ? __t('costs.tokens.unattributed')
                            : row.label ?? shortTokenId(row.tokenId ?? row.key)}
                        </td>
                        <td className="px-2 py-1.5 text-right font-mono tabular-nums text-ink">
                          {row.calls === null ? __t('costs.noData') : formatNumber(row.calls)}
                        </td>
                        <td className="px-2 py-1.5 text-right font-mono tabular-nums text-ink">
                          {row.tokens === null ? __t('costs.noData') : formatNumber(row.tokens)}
                        </td>
                        <td className="px-2 py-1.5 text-right font-mono tabular-nums text-ink">
                          {row.resultTokens === null ? __t('costs.noData') : formatNumber(row.resultTokens)}
                        </td>
                        <td className="px-2 py-1.5 text-right font-mono tabular-nums text-ink">
                          {row.sessions === null ? __t('costs.noData') : formatNumber(row.sessions)}
                        </td>
                        <td className="px-2 py-1.5 text-right font-mono tabular-nums text-ink">
                          {row.sharePct === null ? __t('costs.noData') : `${formatNumber(row.sharePct)}%`}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </section>
      )}

      <section aria-labelledby="costs-savings-heading" className="space-y-3">
        <h3 id="costs-savings-heading" className="text-lead uppercase tracking-wide text-ink">
          {__t('costs.section.savings')}
        </h3>
        <div className="rounded-lg border border-line bg-surface p-4">
          {gateway === null ? (
            <p className="text-body text-ink">{__t('costs.noData')}</p>
          ) : gateway.tasks === 0 ? (
            <p className="text-body text-ink">{__t('costs.savings.noFull')}</p>
          ) : (
            <dl className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3">
              <div className="rounded-md border border-line p-3">
                <dt className="text-micro text-muted-ink">{__t('costs.savings.tasks')}</dt>
                <dd className="mt-1 font-mono text-body tabular-nums text-ink">
                  {gateway.tasks === null ? __t('costs.noData') : formatNumber(gateway.tasks)}
                </dd>
              </div>
              <div className="rounded-md border border-line p-3">
                <dt className="text-micro text-muted-ink">{__t('costs.savings.calls')}</dt>
                <dd className="mt-1 font-mono text-body tabular-nums text-ink">
                  {gateway.calls === null ? __t('costs.noData') : formatNumber(gateway.calls)}
                </dd>
              </div>
              <div className="rounded-md border border-line p-3">
                <dt className="text-micro text-muted-ink">{__t('costs.savings.fullTokens')}</dt>
                <dd className="mt-1 font-mono text-body tabular-nums text-ink">
                  {gateway.fullTokens === null ? __t('costs.noData') : formatNumber(gateway.fullTokens)}
                </dd>
              </div>
              <div className="rounded-md border border-line p-3">
                <dt className="text-micro text-muted-ink">{__t('costs.savings.fullSchema')}</dt>
                <dd className="mt-1 font-mono text-body tabular-nums text-ink">
                  {gateway.fullSchemaTokensPerTask === null
                    ? __t('costs.noData')
                    : formatNumber(gateway.fullSchemaTokensPerTask)}
                </dd>
              </div>
              <div className="rounded-md border border-line p-3">
                <dt className="text-micro text-muted-ink">{__t('costs.savings.gatewaySchema')}</dt>
                <dd className="mt-1 font-mono text-body tabular-nums text-ink">
                  {gateway.gatewaySchemaTokensPerTask === null
                    ? __t('costs.noData')
                    : formatNumber(gateway.gatewaySchemaTokensPerTask)}
                </dd>
              </div>
              <div className="rounded-md border border-line p-3">
                <dt className="text-micro text-muted-ink">{__t('costs.savings.dispatchPerCall')}</dt>
                <dd className="mt-1 font-mono text-body tabular-nums text-ink">
                  {dispatchMeasured
                    ? formatNumber(gateway.gatewayMetaOverheadPerCall ?? 0)
                    : gateway.dispatchMeasured === false || gateway.gatewayMetaOverheadPerCall === null
                      ? __t('costs.savings.dispatchMissing')
                      : __t('costs.noData')}
                </dd>
              </div>
              <div className="rounded-md border border-line p-3">
                <dt className="text-micro text-muted-ink">{__t('costs.savings.dispatchTotal')}</dt>
                <dd className="mt-1 font-mono text-body tabular-nums text-ink">
                  {dispatchMeasured
                    ? gateway.gatewayMetaOverheadTotal === null
                      ? __t('costs.noData')
                      : formatNumber(gateway.gatewayMetaOverheadTotal)
                    : gateway.dispatchMeasured === false || gateway.gatewayMetaOverheadPerCall === null
                      ? __t('costs.savings.dispatchMissing')
                      : __t('costs.noData')}
                </dd>
              </div>
              <div className="rounded-md border border-line p-3">
                <dt className="text-micro text-muted-ink">{__t('costs.savings.projectedFull')}</dt>
                <dd className="mt-1 font-mono text-body tabular-nums text-ink">
                  {gateway.projectedFullTokens === null ? __t('costs.noData') : formatNumber(gateway.projectedFullTokens)}
                </dd>
              </div>
              <div className="rounded-md border border-line p-3">
                <dt className="text-micro text-muted-ink">{__t('costs.savings.projectedGateway')}</dt>
                <dd className="mt-1 font-mono text-body tabular-nums text-ink">
                  {gateway.projectedGatewayTokens === null
                    ? __t('costs.noData')
                    : formatNumber(gateway.projectedGatewayTokens)}
                </dd>
              </div>
              <div className="rounded-md border border-line p-3">
                <dt className="text-micro text-muted-ink">{__t('costs.savings.savingTokens')}</dt>
                <dd className="mt-1 font-mono text-body tabular-nums text-ink">
                  {gateway.estimatedSavingTokens === null
                    ? __t('costs.noData')
                    : formatNumber(gateway.estimatedSavingTokens)}
                </dd>
              </div>
              <div className="rounded-md border border-line p-3">
                <dt className="text-micro text-muted-ink">{__t('costs.savings.savingPct')}</dt>
                <dd className="mt-1 font-mono text-body tabular-nums text-ink">
                  {gateway.estimatedSavingPct === null
                    ? __t('costs.noData')
                    : `${formatNumber(gateway.estimatedSavingPct)}%`}
                </dd>
              </div>
            </dl>
          )}
          {gateway !== null && gateway.tasks !== 0 && (
            <p className="mt-3 font-mono text-micro text-muted-ink">
              {gateway.dispatchSamples === null
                ? __t('costs.noData')
                : __t('costs.savings.dispatchSamples', { samples: formatNumber(gateway.dispatchSamples) })}
            </p>
          )}
        </div>
      </section>

      <section aria-labelledby="costs-recommendation-heading" className="space-y-3">
        <h3 id="costs-recommendation-heading" className="text-lead uppercase tracking-wide text-ink">
          {__t('costs.section.recommendation')}
        </h3>
        <div className="rounded-lg border border-line bg-surface p-4">
          {recommendation === undefined ? (
            <p className="text-body text-ink">{__t('costs.noData')}</p>
          ) : recommendation === null ? (
            <p className="text-body text-ink">{__t('costs.noRecommendation')}</p>
          ) : recommendationText ? (
            <p className="text-body text-ink">{recommendationText}</p>
          ) : (
            <p className="text-body text-ink">{__t('costs.noData')}</p>
          )}
        </div>
      </section>
    </div>
  )
}
