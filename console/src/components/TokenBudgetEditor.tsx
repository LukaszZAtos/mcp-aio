import { useEffect, useMemo, useState } from 'react'
import type { BudgetHistoryForecast } from '../lib/budget-history'

import { apiRequest } from '../lib/api'
import ScopeUsageSparkline from './ScopeUsageSparkline'
import ScopeUsageComparison from './ScopeUsageComparison'
import ScopeForecastTrend from './ScopeForecastTrend'
import { __t } from '../lib/i18n'

type BudgetPeriod = 'day' | 'week' | 'month'
type BudgetMode = 'enforce' | 'log-only' | 'report'

interface ScopedOverrideInfo {
  enabled?: boolean
  limitTokens?: number | null
  limitUsd?: number | null
  limitCalls?: number | null
  warningPct?: number
  forecastThresholdPct?: number
  mode?: BudgetMode
}

interface BudgetConfigInfo {
  period: BudgetPeriod
  limitTokens: number | null
  limitUsd: number | null
  limitCalls: number | null
  warningPct: number | null
  forecastThresholdPct?: number | null
  mode: BudgetMode
  groupLimits?: Record<string, ScopedOverrideInfo>
  modelLimits?: Record<string, ScopedOverrideInfo>
  toolLimits?: Record<string, ScopedOverrideInfo>
}

interface ScopeSampleInfo {
  at: string
  calls: number
  tokens: number
  usd: number
}

interface ScopeHistoryInfo extends ScopeSampleInfo {
  periodStart?: string
  deltaCalls?: number
  deltaTokens?: number
  deltaUsd?: number
}

interface ScopeSnapshotInfo {
  scopeType: 'group' | 'model' | 'tool'
  scopeName: string
  scopeKey: string | null
  enabled: boolean
  samples?: ScopeSampleInfo[]
  history?: ScopeHistoryInfo[]
  historyForecast?: BudgetHistoryForecast | null
  snapshot: {
    state: 'ok' | 'warning' | 'stop' | null
    usedTokens: number | null
    limitTokens: number | null
    usedUsd: number | null
    limitUsd: number | null
    calls: number | null
    limitCalls: number | null
    usedPct: number | null
    exceededBy: string | null
  } | null
}

export interface TokenBudgetEditorRow {
  tokenId: string
  label: string | null
  role: string | null
  active: boolean | null
  configured: boolean
  budget: BudgetConfigInfo | null
  scopedSnapshots?: ScopeSnapshotInfo[]
  history?: ScopeHistoryInfo[]
  historyForecast?: BudgetHistoryForecast | null
}

interface TokenBudgetEditorProps {
  items: TokenBudgetEditorRow[]
  defaultMode: BudgetMode | null
  defaultWarningPct: number | null
  onSaved: () => void | Promise<void>
}

interface ScopeFormRow {
  id: string
  kind: 'group' | 'model' | 'tool'
  enabled: boolean
  name: string
  limitCalls: string
  limitTokens: string
  limitUsd: string
  warningPct: string
  forecastThresholdPct: string
  mode: '' | BudgetMode
}

function inputValue(value: number | null | undefined): string {
  return value === null || value === undefined ? '' : String(value)
}

function parseOptionalNumber(value: string): number | null {
  const trimmed = value.trim()
  if (!trimmed) return null
  const parsed = Number(trimmed)
  return Number.isFinite(parsed) ? parsed : Number.NaN
}

function modeLabel(mode: BudgetMode): string {
  if (mode === 'enforce') return __t('r551.budget.modeEnforce')
  if (mode === 'log-only') return __t('r551.budget.modeLogOnly')
  return __t('r551.budget.modeReport')
}

let scopeSeq = 0
function nextScopeId(): string {
  scopeSeq += 1
  return `scope-${scopeSeq}`
}

function scopesFromBudget(budget: BudgetConfigInfo | null): ScopeFormRow[] {
  if (!budget) return []
  const rows: ScopeFormRow[] = []
  for (const [name, limit] of Object.entries(budget.groupLimits ?? {})) {
    rows.push({
      id: nextScopeId(),
      kind: 'group',
      enabled: limit.enabled !== false,
      name,
      limitCalls: inputValue(limit.limitCalls),
      limitTokens: inputValue(limit.limitTokens),
      limitUsd: inputValue(limit.limitUsd),
      warningPct: inputValue(limit.warningPct),
      forecastThresholdPct: inputValue(limit.forecastThresholdPct),
      mode: limit.mode ?? '',
    })
  }
  for (const [name, limit] of Object.entries(budget.modelLimits ?? {})) {
    rows.push({
      id: nextScopeId(),
      kind: 'model',
      enabled: limit.enabled !== false,
      name,
      limitCalls: inputValue(limit.limitCalls),
      limitTokens: inputValue(limit.limitTokens),
      limitUsd: inputValue(limit.limitUsd),
      warningPct: inputValue(limit.warningPct),
      forecastThresholdPct: inputValue(limit.forecastThresholdPct),
      mode: limit.mode ?? '',
    })
  }
  for (const [name, limit] of Object.entries(budget.toolLimits ?? {})) {
    rows.push({
      id: nextScopeId(),
      kind: 'tool',
      enabled: limit.enabled !== false,
      name,
      limitCalls: inputValue(limit.limitCalls),
      limitTokens: inputValue(limit.limitTokens),
      limitUsd: inputValue(limit.limitUsd),
      warningPct: inputValue(limit.warningPct),
      forecastThresholdPct: inputValue(limit.forecastThresholdPct),
      mode: limit.mode ?? '',
    })
  }
  return rows
}

export default function TokenBudgetEditor({
  items,
  defaultMode,
  defaultWarningPct,
  onSaved,
}: TokenBudgetEditorProps) {
  const initialBudget = items[0]?.budget ?? null
  const [selectedId, setSelectedId] = useState<string>(() => items[0]?.tokenId ?? '')
  const [period, setPeriod] = useState<BudgetPeriod>(initialBudget?.period ?? 'day')
  const [limitCalls, setLimitCalls] = useState(inputValue(initialBudget?.limitCalls))
  const [limitTokens, setLimitTokens] = useState(inputValue(initialBudget?.limitTokens))
  const [limitUsd, setLimitUsd] = useState(inputValue(initialBudget?.limitUsd))
  const [warningPct, setWarningPct] = useState(inputValue(initialBudget?.warningPct ?? defaultWarningPct ?? 80))
  const [forecastThresholdPct, setForecastThresholdPct] = useState(inputValue(initialBudget?.forecastThresholdPct ?? 80))
  const [mode, setMode] = useState<BudgetMode>(initialBudget?.mode ?? defaultMode ?? 'enforce')
  const [scopes, setScopes] = useState<ScopeFormRow[]>(() => scopesFromBudget(initialBudget))
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [feedback, setFeedback] = useState<string | null>(null)

  const selected = useMemo(
    () => items.find((item) => item.tokenId === selectedId) ?? items[0] ?? null,
    [items, selectedId],
  )

  function liveSnapshot(row: ScopeFormRow): ScopeSnapshotInfo | null {
    const name = row.name.trim()
    if (!name || !selected?.scopedSnapshots) return null
    return (
      selected.scopedSnapshots.find(
        (item) => item.scopeType === row.kind && item.scopeName === name && item.enabled,
      ) ?? null
    )
  }

  useEffect(() => {
    if (!selected) return
    setSelectedId(selected.tokenId)
    const budget = selected.budget
    setPeriod(budget?.period ?? 'day')
    setLimitCalls(inputValue(budget?.limitCalls))
    setLimitTokens(inputValue(budget?.limitTokens))
    setLimitUsd(inputValue(budget?.limitUsd))
    setWarningPct(inputValue(budget?.warningPct ?? defaultWarningPct ?? 80))
    setForecastThresholdPct(inputValue(budget?.forecastThresholdPct ?? 80))
    setMode(budget?.mode ?? defaultMode ?? 'enforce')
    setScopes(scopesFromBudget(budget))
    setError(null)
  }, [selected?.tokenId, selected?.configured, defaultMode, defaultWarningPct])

  function updateScope(id: string, patch: Partial<ScopeFormRow>) {
    setScopes((current) => current.map((row) => (row.id === id ? { ...row, ...patch } : row)))
  }

  function addScope(kind: 'group' | 'model' | 'tool') {
    setScopes((current) => [
      ...current,
      { id: nextScopeId(), kind, enabled: true, name: '', limitCalls: '', limitTokens: '', limitUsd: '', warningPct: '', forecastThresholdPct: '', mode: '' },
    ])
  }

  function buildBudgetPayload(): Record<string, unknown> | string {
    const parsedCalls = parseOptionalNumber(limitCalls)
    const parsedTokens = parseOptionalNumber(limitTokens)
    const parsedUsd = parseOptionalNumber(limitUsd)
    if (Number.isNaN(parsedCalls) || Number.isNaN(parsedTokens) || Number.isNaN(parsedUsd)) {
      return __t('r551.budget.errorNumber')
    }
    if (parsedCalls !== null && (!Number.isInteger(parsedCalls) || parsedCalls < 1)) {
      return __t('r551.budget.errorCalls')
    }
    if (parsedTokens !== null && (!Number.isInteger(parsedTokens) || parsedTokens < 1)) {
      return __t('r551.budget.errorTokens')
    }
    if (parsedUsd !== null && parsedUsd <= 0) return __t('r551.budget.errorUsd')
    const parsedWarning = parseOptionalNumber(warningPct)
    if (parsedWarning === null || Number.isNaN(parsedWarning) || parsedWarning < 1 || parsedWarning > 100) {
      return __t('r551.budget.errorWarning')
    }
    const parsedForecastThreshold = parseOptionalNumber(forecastThresholdPct)
    if (
      parsedForecastThreshold === null ||
      Number.isNaN(parsedForecastThreshold) ||
      parsedForecastThreshold < 0 ||
      parsedForecastThreshold > 100
    ) {
      return __t('r556.budget.errorForecastThreshold')
    }
    const payload: Record<string, unknown> = {
      period,
      limitCalls: parsedCalls,
      limitTokens: parsedTokens,
      limitUsd: parsedUsd,
      warningPct: Math.round(parsedWarning),
      forecastThresholdPct: parsedForecastThreshold,
      mode,
    }
    const groupLimits: Record<string, Record<string, unknown>> = {}
    const modelLimits: Record<string, Record<string, unknown>> = {}
    const toolLimits: Record<string, Record<string, unknown>> = {}
    for (const row of scopes) {
      const name = row.name.trim()
      if (!name) return __t('r551.budget.errorScopeName')
      const target = row.kind === 'group' ? groupLimits : row.kind === 'model' ? modelLimits : toolLimits
      if (target[name]) return __t('r551.budget.errorScopeDuplicate', { 0: name })
      const calls = parseOptionalNumber(row.limitCalls)
      const tokens = parseOptionalNumber(row.limitTokens)
      const usd = parseOptionalNumber(row.limitUsd)
      const warn = parseOptionalNumber(row.warningPct)
      const forecastThreshold = parseOptionalNumber(row.forecastThresholdPct)
      if (
        Number.isNaN(calls) ||
        Number.isNaN(tokens) ||
        Number.isNaN(usd) ||
        Number.isNaN(warn) ||
        Number.isNaN(forecastThreshold)
      ) {
        return __t('r551.budget.errorNumber')
      }
      if (forecastThreshold !== null && (forecastThreshold < 0 || forecastThreshold > 100)) {
        return __t('r556.budget.errorForecastThreshold')
      }
      const entry: Record<string, unknown> = {}
      if (!row.enabled) entry.enabled = false
      else if (row.kind === 'tool') entry.enabled = true
      if (calls !== null) entry.limitCalls = calls
      if (tokens !== null) entry.limitTokens = tokens
      if (usd !== null) entry.limitUsd = usd
      if (warn !== null) entry.warningPct = warn
      if (forecastThreshold !== null) entry.forecastThresholdPct = forecastThreshold
      if (row.mode) entry.mode = row.mode
      if (Object.keys(entry).length === 0) return __t('r551.budget.errorScopeEmpty', { 0: name })
      if (row.kind === 'group' && row.enabled && calls === null && tokens === null && usd === null) {
        return __t('r551.budget.errorGroupLimit', { 0: name })
      }
      target[name] = entry
    }
    if (Object.keys(groupLimits).length > 0) payload.groupLimits = groupLimits
    if (Object.keys(modelLimits).length > 0) payload.modelLimits = modelLimits
    if (Object.keys(toolLimits).length > 0) payload.toolLimits = toolLimits
    if (parsedCalls === null && parsedTokens === null && parsedUsd === null) {
      return __t('r551.budget.errorLimit')
    }
    return payload
  }

  async function save() {
    if (!selected) return
    setError(null)
    setFeedback(null)
    const payload = buildBudgetPayload()
    if (typeof payload === 'string') {
      setError(payload)
      return
    }
    setBusy(true)
    try {
      await apiRequest(`/api/token-budgets/${encodeURIComponent(selected.tokenId)}`, {
        method: 'PUT',
        body: JSON.stringify({ budget: payload }),
      })
      setFeedback(__t('r551.budget.saved'))
      await onSaved()
    } catch (err) {
      setError(err instanceof Error ? err.message : __t('r551.budget.errorSave'))
    } finally {
      setBusy(false)
    }
  }

  async function clearBudget() {
    if (!selected) return
    setError(null)
    setFeedback(null)
    setBusy(true)
    try {
      await apiRequest(`/api/tokens/${encodeURIComponent(selected.tokenId)}/budget`, { method: 'DELETE' })
      setFeedback(__t('r551.budget.cleared'))
      await onSaved()
    } catch (err) {
      setError(err instanceof Error ? err.message : __t('r551.budget.errorClear'))
    } finally {
      setBusy(false)
    }
  }

  if (items.length === 0) {
    return <p className="text-body text-muted-ink">{__t('r551.budget.noTokens')}</p>
  }

  return (
    <section className="mt-4 space-y-3 rounded-lg border border-line bg-surface p-4" aria-labelledby="token-budget-editor-title">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h3 id="token-budget-editor-title" className="text-body font-medium text-ink">
            {__t('r551.budget.title')}
          </h3>
          <p className="text-micro text-muted-ink">{__t('r551.budget.hint')}</p>
        </div>
      </div>
      <label className="block max-w-md space-y-1">
        <span className="text-micro text-muted-ink">{__t('r551.budget.keyLabel')}</span>
        <select
          className="w-full rounded-md border border-line bg-panel px-2 py-1.5 text-body text-ink"
          value={selected?.tokenId ?? ''}
          onChange={(event) => setSelectedId(event.target.value)}
          disabled={busy}
        >
          {items.map((item) => (
            <option key={item.tokenId} value={item.tokenId}>
              {item.label?.trim() ? `${item.label} (${item.tokenId.slice(0, 10)})` : item.tokenId}
            </option>
          ))}
        </select>
      </label>
      {selected?.historyForecast && (
        <div
          className={`rounded-md border p-2.5 text-xs ${
            selected.historyForecast.status === 'critical'
              ? 'border-danger/60 bg-danger/10'
              : selected.historyForecast.status === 'warning'
                ? 'border-warn/60 bg-warn/10'
                : 'border-line bg-canvas/60'
          }`}
          data-budget-forecast
          data-forecast-status={selected.historyForecast.status}
        >
          <p className="font-semibold text-ink">
            {__t('r555.budget.forecastTitle')}:{' '}
            <span className="font-mono" data-forecast-label>
              {selected.historyForecast.status === 'ok'
                ? __t('r555.budget.statusOk')
                : selected.historyForecast.status === 'warning'
                  ? __t('r555.budget.statusWarning')
                  : selected.historyForecast.status === 'critical'
                    ? __t('r555.budget.statusCritical')
                    : __t('r555.budget.statusInsufficient')}
            </span>
          </p>
          {selected.historyForecast.sufficientData ? (
            <>
              <p className="mt-1 text-muted-ink" data-forecast-summary>
                {__t('r555.budget.forecastSummary', {
                  0: selected.historyForecast.limitKind ?? '-',
                  1: selected.historyForecast.projectedPct === null ? '-' : String(Math.round(selected.historyForecast.projectedPct)),
                  2: String(selected.historyForecast.ratePerHour?.calls ?? 0),
                  3: selected.historyForecast.etaAt
                    ? selected.historyForecast.etaAt
                    : __t('r555.budget.noEta'),
                })}
              </p>
              <p className="mt-1 text-micro text-muted-ink">{selected.historyForecast.message}</p>
            </>
          ) : (
            <p className="mt-1 text-muted-ink" data-forecast-summary>
              {__t('r555.budget.insufficientHint')} ({selected.historyForecast.sampleCount}/2)
            </p>
          )}
        </div>
      )}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <label className="block space-y-1">
          <span className="text-micro text-muted-ink">{__t('r551.budget.periodLabel')}</span>
          <select
            className="w-full rounded-md border border-line bg-panel px-2 py-1.5 text-body text-ink"
            value={period}
            onChange={(event) => setPeriod(event.target.value as BudgetPeriod)}
            disabled={busy}
          >
            <option value="day">{__t('r551.budget.periodDay')}</option>
            <option value="week">{__t('r551.budget.periodWeek')}</option>
            <option value="month">{__t('r551.budget.periodMonth')}</option>
          </select>
        </label>
        <label className="block space-y-1">
          <span className="text-micro text-muted-ink">{__t('r551.budget.modeLabel')}</span>
          <select
            className="w-full rounded-md border border-line bg-panel px-2 py-1.5 text-body text-ink"
            value={mode}
            onChange={(event) => setMode(event.target.value as BudgetMode)}
            disabled={busy}
          >
            <option value="enforce">{modeLabel('enforce')}</option>
            <option value="log-only">{modeLabel('log-only')}</option>
            <option value="report">{modeLabel('report')}</option>
          </select>
        </label>
        <label className="block space-y-1">
          <span className="text-micro text-muted-ink">{__t('r551.budget.callsLabel')}</span>
          <input
            className="w-full rounded-md border border-line bg-panel px-2 py-1.5 font-mono text-body text-ink"
            inputMode="numeric"
            value={limitCalls}
            onChange={(event) => setLimitCalls(event.target.value)}
            placeholder={__t('r551.budget.unlimitedPlaceholder')}
            disabled={busy}
          />
        </label>
        <label className="block space-y-1">
          <span className="text-micro text-muted-ink">{__t('r551.budget.tokensLabel')}</span>
          <input
            className="w-full rounded-md border border-line bg-panel px-2 py-1.5 font-mono text-body text-ink"
            inputMode="numeric"
            value={limitTokens}
            onChange={(event) => setLimitTokens(event.target.value)}
            placeholder={__t('r551.budget.unlimitedPlaceholder')}
            disabled={busy}
          />
        </label>
        <label className="block space-y-1">
          <span className="text-micro text-muted-ink">{__t('r551.budget.usdLabel')}</span>
          <input
            className="w-full rounded-md border border-line bg-panel px-2 py-1.5 font-mono text-body text-ink"
            inputMode="decimal"
            value={limitUsd}
            onChange={(event) => setLimitUsd(event.target.value)}
            placeholder={__t('r551.budget.unlimitedPlaceholder')}
            disabled={busy}
          />
        </label>
        <label className="block space-y-1">
          <span className="text-micro text-muted-ink">{__t('r551.budget.warningLabel')}</span>
          <input
            className="w-full rounded-md border border-line bg-panel px-2 py-1.5 font-mono text-body text-ink"
            inputMode="numeric"
            value={warningPct}
            onChange={(event) => setWarningPct(event.target.value)}
            disabled={busy}
          />
        </label>
        <label className="block space-y-1">
          <span className="text-micro text-muted-ink">{__t('r556.budget.forecastThresholdLabel')}</span>
          <input
            type="number"
            min={0}
            max={100}
            step={1}
            data-budget-forecast-threshold
            className="w-full rounded-md border border-line bg-panel px-2 py-1.5 text-body text-ink"
            value={forecastThresholdPct}
            onChange={(event) => setForecastThresholdPct(event.target.value)}
            disabled={busy}
          />
        </label>
      </div>

      <div className="space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h4 className="text-body font-medium text-ink">{__t('r551.budget.scopesTitle')}</h4>
            <p className="text-micro text-muted-ink">{__t('r551.budget.scopesHint')}</p>
          </div>
          <div className="flex gap-2">
            <button
              type="button"
              className="rounded-md border border-line px-2 py-1 text-micro text-ink hover:bg-panel disabled:opacity-50"
              onClick={() => addScope('group')}
              disabled={busy}
            >
              {__t('r551.budget.addGroup')}
            </button>
            <button
              type="button"
              className="rounded-md border border-line px-2 py-1 text-micro text-ink hover:bg-panel disabled:opacity-50"
              onClick={() => addScope('model')}
              disabled={busy}
            >
              {__t('r551.budget.addModel')}
            </button>
            <button
              type="button"
              className="rounded-md border border-line px-2 py-1 text-micro text-ink hover:bg-panel disabled:opacity-50"
              onClick={() => addScope('tool')}
              disabled={busy}
            >
              {__t('r552.budget.addTool')}
            </button>
          </div>
        </div>
        {scopes.length === 0 ? (
          <p className="text-micro text-muted-ink">{__t('r551.budget.scopesEmpty')}</p>
        ) : (
          <div className="space-y-2">
            {scopes.map((row) => (
              <div key={row.id} className="grid grid-cols-2 gap-2 rounded-md border border-line p-2.5 lg:grid-cols-7">
                <label className="block space-y-1">
                  <span className="text-micro text-muted-ink">{__t('r551.budget.scopeKind')}</span>
                  <select
                    className="w-full rounded-md border border-line bg-panel px-2 py-1.5 text-body text-ink"
                    value={row.kind}
                    onChange={(event) => updateScope(row.id, { kind: event.target.value as ScopeFormRow['kind'] })}
                    disabled={busy}
                  >
                    <option value="group">{__t('r551.budget.kindGroup')}</option>
                    <option value="model">{__t('r551.budget.kindModel')}</option>
                    <option value="tool">{__t('r551.budget.kindTool')}</option>
                  </select>
                </label>
                <label className="block space-y-1">
                  <span className="text-micro text-muted-ink">{__t('r551.budget.scopeName')}</span>
                  <input
                    className="w-full rounded-md border border-line bg-panel px-2 py-1.5 text-body text-ink"
                    value={row.name}
                    onChange={(event) => updateScope(row.id, { name: event.target.value })}
                    placeholder={
                      row.kind === 'group'
                        ? __t('r551.budget.groupNamePlaceholder')
                        : row.kind === 'model'
                          ? __t('r551.budget.modelNamePlaceholder')
                          : __t('r552.budget.toolNamePlaceholder')
                    }
                    disabled={busy}
                  />
                </label>
                <label className="block space-y-1">
                  <span className="text-micro text-muted-ink">{__t('r551.budget.callsLabel')}</span>
                  <input
                    className="w-full rounded-md border border-line bg-panel px-2 py-1.5 font-mono text-body text-ink"
                    value={row.limitCalls}
                    onChange={(event) => updateScope(row.id, { limitCalls: event.target.value })}
                    disabled={busy}
                  />
                </label>
                <label className="block space-y-1">
                  <span className="text-micro text-muted-ink">{__t('r551.budget.tokensLabel')}</span>
                  <input
                    className="w-full rounded-md border border-line bg-panel px-2 py-1.5 font-mono text-body text-ink"
                    value={row.limitTokens}
                    onChange={(event) => updateScope(row.id, { limitTokens: event.target.value })}
                    disabled={busy}
                  />
                </label>
                <label className="block space-y-1">
                  <span className="text-micro text-muted-ink">{__t('r551.budget.usdLabel')}</span>
                  <input
                    className="w-full rounded-md border border-line bg-panel px-2 py-1.5 font-mono text-body text-ink"
                    value={row.limitUsd}
                    onChange={(event) => updateScope(row.id, { limitUsd: event.target.value })}
                    disabled={busy}
                  />
                </label>
                <label className="block space-y-1">
                  <span className="text-micro text-muted-ink">{__t('r551.budget.warningLabel')}</span>
                  <input
                    className="w-full rounded-md border border-line bg-panel px-2 py-1.5 font-mono text-body text-ink"
                    value={row.warningPct}
                    onChange={(event) => updateScope(row.id, { warningPct: event.target.value })}
                    disabled={busy}
                  />
                </label>
                <label className="block min-w-0 flex-1 space-y-1">
                  <span className="text-micro text-muted-ink">{__t('r556.budget.forecastThresholdLabel')}</span>
                  <input
                    type="number"
                    min={0}
                    max={100}
                    step={1}
                    data-scope-forecast-threshold={`${row.kind}:${row.name.trim()}`}
                    className="w-full rounded-md border border-line bg-panel px-2 py-1.5 text-body text-ink"
                    value={row.forecastThresholdPct}
                    onChange={(event) => updateScope(row.id, { forecastThresholdPct: event.target.value })}
                    disabled={busy}
                  />
                </label>
                <div className="flex items-end gap-2">
                  <label className="flex items-center gap-1 pb-2 text-micro text-ink">
                    <input
                      type="checkbox"
                      checked={row.enabled}
                      onChange={(event) => updateScope(row.id, { enabled: event.target.checked })}
                      disabled={busy}
                    />
                    {__t('r552.budget.scopeEnabled')}
                  </label>
                  <label className="block min-w-0 flex-1 space-y-1">
                    <span className="text-micro text-muted-ink">{__t('r551.budget.modeLabel')}</span>
                    <select
                      className="w-full rounded-md border border-line bg-panel px-2 py-1.5 text-body text-ink"
                      value={row.mode}
                      onChange={(event) => updateScope(row.id, { mode: event.target.value as ScopeFormRow['mode'] })}
                      disabled={busy}
                    >
                      <option value="">{__t('r551.budget.inherit')}</option>
                      <option value="enforce">{modeLabel('enforce')}</option>
                      <option value="log-only">{modeLabel('log-only')}</option>
                      <option value="report">{modeLabel('report')}</option>
                    </select>
                  </label>
                  <button
                    type="button"
                    className="rounded-md border border-danger/60 px-2 py-1.5 text-micro text-danger hover:bg-danger/10 disabled:opacity-50"
                    onClick={() => setScopes((current) => current.filter((item) => item.id !== row.id))}
                    disabled={busy}
                  >
                    {__t('r551.budget.removeScope')}
                  </button>
                </div>
                <div className="col-span-2 lg:col-span-7 rounded border border-line bg-panel/60 px-2 py-1 font-mono text-micro text-muted-ink" data-scope-live={`${row.kind}:${row.name.trim()}`}>
                  {!row.enabled
                    ? __t('r552.budget.scopeDisabled')
                    : (() => {
                        const live = liveSnapshot(row)
                        if (!live?.snapshot) return __t('r552.budget.scopeNoUsage')
                        const snap = live.snapshot
                        return __t('r552.budget.scopeLive', {
                          calls: String(snap.calls ?? 0),
                          callLimit: snap.limitCalls === null ? '∞' : String(snap.limitCalls),
                          tokens: String(snap.usedTokens ?? 0),
                          tokenLimit: snap.limitTokens === null ? '∞' : String(snap.limitTokens),
                          usd: String(snap.usedUsd ?? 0),
                          usdLimit: snap.limitUsd === null ? '∞' : String(snap.limitUsd),
                          pct: String(snap.usedPct ?? 0),
                          state: snap.state ?? 'ok',
                        })
                      })()}
                  {row.enabled && liveSnapshot(row)?.historyForecast && (
                    <p
                      className="mt-1 text-micro text-muted-ink"
                      data-scope-forecast={`${row.kind}:${row.name.trim()}`}
                      data-forecast-status={liveSnapshot(row)!.historyForecast!.status}
                    >
                      {__t('r555.budget.forecastTitle')}:{' '}
                      {liveSnapshot(row)!.historyForecast!.status === 'insufficient-data'
                        ? __t('r555.budget.statusInsufficient')
                        : liveSnapshot(row)!.historyForecast!.status === 'critical'
                          ? __t('r555.budget.statusCritical')
                          : liveSnapshot(row)!.historyForecast!.status === 'warning'
                            ? __t('r555.budget.statusWarning')
                            : __t('r555.budget.statusOk')}
                      {liveSnapshot(row)!.historyForecast!.sufficientData
                        ? ` · ${Math.round(liveSnapshot(row)!.historyForecast!.projectedPct ?? 0)}%`
                        : ` · ${liveSnapshot(row)!.historyForecast!.sampleCount}/2`}
                    </p>
                  )}
                  {row.enabled && (() => {
                    const live = liveSnapshot(row)
                    if (!live || !live.samples || live.samples.length === 0) return null
                    return (
                      <div className="mt-1">
                        <ScopeUsageSparkline
                          scopeType={row.kind}
                          scopeName={row.name.trim()}
                          samples={live.samples}
                          limitCalls={live.snapshot?.limitCalls}
                          limitTokens={live.snapshot?.limitTokens}
                          limitUsd={live.snapshot?.limitUsd}
                        />
                      </div>
                    )
                  })()}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {selected && (selected.scopedSnapshots ?? []).length > 0 && (
        <ScopeForecastTrend
          entries={(selected.scopedSnapshots ?? []).map((item) => ({
            scopeType: item.scopeType,
            scopeName: item.scopeName,
            history: item.history ?? [],
            historyForecast: item.historyForecast ?? null,
            forecastThresholdPct:
              item.historyForecast?.warningPct ??
              (selected.budget
                ? selected.budget.forecastThresholdPct ?? 80
                : 80),
            limitCalls: item.snapshot?.limitCalls ?? null,
            limitTokens: item.snapshot?.limitTokens ?? null,
            limitUsd: item.snapshot?.limitUsd ?? null,
          }))}
        />
      )}

      {selected && (() => {
        const entries: Array<{ scopeType: 'key' | 'group' | 'model' | 'tool'; scopeName: string; history: ScopeHistoryInfo[] }> = [
          { scopeType: 'key', scopeName: selected.label?.trim() || selected.tokenId, history: selected.history ?? [] },
          ...(selected.scopedSnapshots ?? []).map((item) => ({
            scopeType: item.scopeType,
            scopeName: item.scopeName,
            history: item.history ?? [],
          })),
        ]
        return <ScopeUsageComparison entries={entries} />
      })()}

      {error && <p className="rounded-md border border-danger/60 bg-danger/10 px-3 py-2 text-body text-danger" role="alert">{error}</p>}
      {feedback && <p className="rounded-md border border-ok/60 bg-ok/10 px-3 py-2 text-body text-ink" role="status">{feedback}</p>}

      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          className="rounded-md border border-ph/60 bg-panel px-3 py-1.5 text-body text-ink hover:bg-surface disabled:opacity-50"
          onClick={() => void save()}
          disabled={busy}
        >
          {busy ? __t('r551.budget.saving') : __t('r551.budget.save')}
        </button>
        <button
          type="button"
          className="rounded-md border border-danger/60 px-3 py-1.5 text-body text-danger hover:bg-danger/10 disabled:opacity-50"
          onClick={() => void clearBudget()}
          disabled={busy || !selected.configured}
        >
          {__t('r551.budget.clear')}
        </button>
      </div>
    </section>
  )
}
