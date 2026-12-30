import { useEffect, useMemo, useRef, useState } from 'react'
import type { BudgetHistoryForecast } from '../lib/budget-history'

import { apiRequest, getMemoryBearerToken } from '../lib/api'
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
  /** R581: default budget policy for new keys. */
  defaultPolicy?: BudgetConfigInfo | null
  defaultPolicySource?: string | null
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

type ForecastPreset = 'custom' | '1h' | '24h' | '7d' | '30d' | 'all'
const FORECAST_FILTER_STORAGE_KEY = 'mcp-aio.forecastHistoryFilter.v1'
const FORECAST_PRESETS_STORAGE_KEY = 'mcp-aio.forecastHistoryPresets.v1'
const FORECAST_PRESETS_SCHEMA_VERSION = 1
const FORECAST_PRESETS_FILE_KIND = 'mcp-aio.forecastHistoryPresets'
const FORECAST_PRESET_FILTERS_FILE_KIND = 'mcp-aio.forecastFilterPresets'
const FORECAST_PRESET_DURATIONS_MS: Record<'1h' | '24h' | '7d' | '30d', number> = {
  '1h': 3_600_000,
  '24h': 86_400_000,
  '7d': 7 * 86_400_000,
  '30d': 30 * 86_400_000,
}
function toLocalDateTimeInput(ms: number): string {
  const date = new Date(ms)
  const pad = (value: number): string => String(value).padStart(2, '0')
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`
}
interface ForecastFilterState {
  scopeType: 'all' | 'key' | 'group' | 'model' | 'tool'
  scopeName: string
  from: string
  to: string
  preset: ForecastPreset
}
interface SavedForecastPreset {
  id: string
  name: string
  filter: ForecastFilterState
}
function loadSavedForecastPresets(): SavedForecastPreset[] {
  if (typeof window === 'undefined') return []
  try {
    const raw = window.localStorage.getItem(FORECAST_PRESETS_STORAGE_KEY)
    if (!raw) return []
    const parsed = JSON.parse(raw) as unknown
    if (!Array.isArray(parsed)) return []
    const out: SavedForecastPreset[] = []
    for (const item of parsed) {
      if (!item || typeof item !== 'object') continue
      const record = item as Partial<SavedForecastPreset>
      if (typeof record.id !== 'string' || typeof record.name !== 'string' || !record.filter || typeof record.filter !== 'object') continue
      const filter = record.filter as Partial<ForecastFilterState>
      const scopeType = ['all', 'key', 'group', 'model', 'tool'].includes(String(filter.scopeType))
        ? (filter.scopeType as ForecastFilterState['scopeType'])
        : 'all'
      const preset = ['custom', '1h', '24h', '7d', '30d', 'all'].includes(String(filter.preset))
        ? (filter.preset as ForecastPreset)
        : 'custom'
      out.push({
        id: record.id,
        name: record.name.slice(0, 60),
        filter: {
          scopeType,
          scopeName: typeof filter.scopeName === 'string' ? filter.scopeName : '',
          from: typeof filter.from === 'string' ? filter.from : '',
          to: typeof filter.to === 'string' ? filter.to : '',
          preset,
        },
      })
    }
    return out
  } catch {
    return []
  }
}

function initialForecastFilterState(): ForecastFilterState {
  const fallback: ForecastFilterState = { scopeType: 'all', scopeName: '', from: '', to: '', preset: 'custom' }
  if (typeof window === 'undefined') return fallback
  try {
    const raw = window.localStorage.getItem(FORECAST_FILTER_STORAGE_KEY)
    if (!raw) return fallback
    const parsed = JSON.parse(raw) as Partial<ForecastFilterState> | null
    if (!parsed || typeof parsed !== 'object') return fallback
    const scopeType = ['all', 'key', 'group', 'model', 'tool'].includes(String(parsed.scopeType))
      ? (parsed.scopeType as ForecastFilterState['scopeType'])
      : 'all'
    const preset = ['custom', '1h', '24h', '7d', '30d', 'all'].includes(String(parsed.preset))
      ? (parsed.preset as ForecastPreset)
      : 'custom'
    const scopeName = typeof parsed.scopeName === 'string' ? parsed.scopeName : ''
    const from = typeof parsed.from === 'string' ? parsed.from : ''
    const to = typeof parsed.to === 'string' ? parsed.to : ''
    if (preset !== 'custom' && preset !== 'all') {
      const now = Date.now()
      return {
        scopeType,
        scopeName,
        preset,
        from: toLocalDateTimeInput(now - FORECAST_PRESET_DURATIONS_MS[preset]),
        to: toLocalDateTimeInput(now),
      }
    }
    return { scopeType, scopeName, from, to, preset }
  } catch {
    return fallback
  }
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
  defaultPolicy = null,
  defaultPolicySource = null,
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
  const initialForecastFilter = useMemo(initialForecastFilterState, [])
  const [forecastScopeType, setForecastScopeType] = useState<'all' | 'key' | 'group' | 'model' | 'tool'>(
    initialForecastFilter.scopeType,
  )
  const [forecastScopeName, setForecastScopeName] = useState(initialForecastFilter.scopeName)
  const [forecastFrom, setForecastFrom] = useState(initialForecastFilter.from)
  const [forecastTo, setForecastTo] = useState(initialForecastFilter.to)
  const [forecastPreset, setForecastPreset] = useState<ForecastPreset>(initialForecastFilter.preset)
  const [forecastExportBusy, setForecastExportBusy] = useState(false)
  const [forecastExportError, setForecastExportError] = useState<string | null>(null)
  const [savedPresets, setSavedPresets] = useState<SavedForecastPreset[]>(loadSavedForecastPresets)
  const [presetNameInput, setPresetNameInput] = useState('')
  const [presetRenameInputs, setPresetRenameInputs] = useState<Record<string, string>>({})
  const presetImportRef = useRef<HTMLInputElement | null>(null)
  const [presetFeedback, setPresetFeedback] = useState<string | null>(null)
  const [presetError, setPresetError] = useState<string | null>(null)
  const [defaultPolicyEnabled, setDefaultPolicyEnabled] = useState(defaultPolicy !== null)
  const [policyPeriod, setPolicyPeriod] = useState<BudgetPeriod>(defaultPolicy?.period ?? 'day')
  const [policyLimitCalls, setPolicyLimitCalls] = useState(inputValue(defaultPolicy?.limitCalls ?? 1000))
  const [policyLimitTokens, setPolicyLimitTokens] = useState(inputValue(defaultPolicy?.limitTokens ?? 1_000_000))
  const [policyLimitUsd, setPolicyLimitUsd] = useState(inputValue(defaultPolicy?.limitUsd ?? 10))
  const [policyWarningPct, setPolicyWarningPct] = useState(inputValue(defaultPolicy?.warningPct ?? 80))
  const [policyMode, setPolicyMode] = useState<BudgetMode>(defaultPolicy?.mode ?? 'enforce')
  const [defaultPolicyBusy, setDefaultPolicyBusy] = useState(false)
  const [defaultPolicyFeedback, setDefaultPolicyFeedback] = useState<string | null>(null)
  const [defaultPolicyError, setDefaultPolicyError] = useState<string | null>(null)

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
    setDefaultPolicyEnabled(defaultPolicy !== null)
    if (defaultPolicy) {
      setPolicyPeriod(defaultPolicy.period)
      setPolicyLimitCalls(inputValue(defaultPolicy.limitCalls))
      setPolicyLimitTokens(inputValue(defaultPolicy.limitTokens))
      setPolicyLimitUsd(inputValue(defaultPolicy.limitUsd))
      setPolicyWarningPct(inputValue(defaultPolicy.warningPct ?? 80))
      setPolicyMode(defaultPolicy.mode)
    }
    setDefaultPolicyError(null)
  }, [defaultPolicy, defaultPolicySource])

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

  useEffect(() => {
    if (typeof window === 'undefined') return
    try {
      const isDefault =
        forecastScopeType === 'all' &&
        !forecastScopeName &&
        !forecastFrom &&
        !forecastTo &&
        forecastPreset === 'custom'
      if (isDefault) {
        window.localStorage.removeItem(FORECAST_FILTER_STORAGE_KEY)
        return
      }
      window.localStorage.setItem(
        FORECAST_FILTER_STORAGE_KEY,
        JSON.stringify({
          scopeType: forecastScopeType,
          scopeName: forecastScopeName,
          from: forecastFrom,
          to: forecastTo,
          preset: forecastPreset,
        }),
      )
    } catch {
      // Storage can be unavailable in private contexts; the filter still works in memory.
    }
  }, [forecastScopeType, forecastScopeName, forecastFrom, forecastTo, forecastPreset])

  function persistSavedPresets(next: SavedForecastPreset[]): void {
    setSavedPresets(next)
    try {
      if (next.length === 0) window.localStorage.removeItem(FORECAST_PRESETS_STORAGE_KEY)
      else window.localStorage.setItem(FORECAST_PRESETS_STORAGE_KEY, JSON.stringify(next))
    } catch {
      // Storage can be unavailable in private contexts; presets still work in memory.
    }
  }

  function applySavedPreset(preset: SavedForecastPreset): void {
    const filter = preset.filter
    setForecastScopeType(filter.scopeType)
    setForecastScopeName(filter.scopeName)
    setForecastPreset(filter.preset)
    if (filter.preset !== 'custom' && filter.preset !== 'all') {
      const now = Date.now()
      setForecastFrom(toLocalDateTimeInput(now - FORECAST_PRESET_DURATIONS_MS[filter.preset]))
      setForecastTo(toLocalDateTimeInput(now))
    } else {
      setForecastFrom(filter.from)
      setForecastTo(filter.to)
    }
    setPresetError(null)
    setPresetFeedback(__t('r562.budget.presetApplied', { 0: preset.name }))
  }

  function saveForecastPreset(): void {
    const name = presetNameInput.trim().slice(0, 60)
    setPresetError(null)
    setPresetFeedback(null)
    if (!name) {
      setPresetError(__t('r562.budget.presetNameRequired'))
      return
    }
    const id = `fp_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`
    const next = [...savedPresets, {
      id,
      name,
      filter: {
        scopeType: forecastScopeType,
        scopeName: forecastScopeName,
        from: forecastFrom,
        to: forecastTo,
        preset: forecastPreset,
      },
    }].slice(-20)
    persistSavedPresets(next)
    setPresetNameInput('')
    setPresetFeedback(__t('r562.budget.presetSaved', { 0: name }))
  }

  function deleteForecastPreset(id: string): void {
    persistSavedPresets(savedPresets.filter((item) => item.id !== id))
    setPresetFeedback(null)
    setPresetError(null)
  }

  function exportForecastPresets(mode: 'backup' | 'filters'): void {
    setPresetError(null)
    setPresetFeedback(null)
    try {
      const exportedAt = new Date().toISOString()
      const payload = mode === 'filters'
        ? {
            schemaVersion: FORECAST_PRESETS_SCHEMA_VERSION,
            kind: FORECAST_PRESET_FILTERS_FILE_KIND,
            exportedAt,
            filters: savedPresets.map((preset) => ({
              name: preset.name,
              filter: {
                scopeType: preset.filter.scopeType,
                scopeName: preset.filter.scopeName,
                from: preset.filter.from,
                to: preset.filter.to,
                preset: preset.filter.preset,
              },
            })),
          }
        : {
            schemaVersion: FORECAST_PRESETS_SCHEMA_VERSION,
            kind: FORECAST_PRESETS_FILE_KIND,
            exportedAt,
            presets: savedPresets.map((preset) => ({
              id: preset.id,
              name: preset.name,
              filter: {
                scopeType: preset.filter.scopeType,
                scopeName: preset.filter.scopeName,
                from: preset.filter.from,
                to: preset.filter.to,
                preset: preset.filter.preset,
              },
            })),
          }
      const blob = new Blob([`${JSON.stringify(payload, null, 2)}\n`], { type: 'application/json' })
      const url = URL.createObjectURL(blob)
      const anchor = document.createElement('a')
      anchor.href = url
      anchor.download = mode === 'filters' ? 'mcp-aio-forecast-preset-filters.json' : 'mcp-aio-forecast-presets.json'
      document.body.appendChild(anchor)
      anchor.click()
      anchor.remove()
      URL.revokeObjectURL(url)
      setPresetFeedback(
        mode === 'filters'
          ? __t('r565.budget.presetExportedFilters', { 0: String(savedPresets.length) })
          : __t('r564.budget.presetExported', { 0: String(savedPresets.length) }),
      )
    } catch (err) {
      setPresetError(err instanceof Error ? err.message : __t('r564.budget.presetExportError'))
    }
  }

  async function importForecastPresetsFile(file: File): Promise<void> {
    setPresetError(null)
    setPresetFeedback(null)
    try {
      const text = await file.text()
      let parsed: unknown
      try {
        parsed = JSON.parse(text)
      } catch {
        setPresetError(__t('r564.budget.presetImportInvalid'))
        return
      }
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
        setPresetError(__t('r564.budget.presetImportInvalid'))
        return
      }
      const payload = parsed as { schemaVersion?: unknown; kind?: unknown; presets?: unknown; filters?: unknown }
      if (payload.schemaVersion !== FORECAST_PRESETS_SCHEMA_VERSION) {
        setPresetError(__t('r564.budget.presetImportVersion', { 0: String(payload.schemaVersion ?? 'none') }))
        return
      }
      if (payload.kind !== FORECAST_PRESETS_FILE_KIND && payload.kind !== FORECAST_PRESET_FILTERS_FILE_KIND) {
        setPresetError(__t('r565.budget.presetImportInvalidKind'))
        return
      }
      const filterOnly = payload.kind === FORECAST_PRESET_FILTERS_FILE_KIND
      const sourceItems = filterOnly ? payload.filters : payload.presets
      if (!Array.isArray(sourceItems)) {
        setPresetError(__t('r564.budget.presetImportInvalid'))
        return
      }
      const imported: SavedForecastPreset[] = []
      const seen = new Set<string>()
      const seenIds = new Set<string>()
      for (const item of sourceItems) {
        if (!item || typeof item !== 'object' || Array.isArray(item)) {
          setPresetError(__t('r564.budget.presetImportInvalid'))
          return
        }
        const record = item as Record<string, unknown>
        const rawName = typeof record.name === 'string' ? record.name.trim().slice(0, 60) : ''
        if (!rawName) {
          setPresetError(__t('r564.budget.presetImportInvalid'))
          return
        }
        const key = rawName.toLowerCase()
        if (seen.has(key)) {
          setPresetError(__t('r563.budget.presetRenameConflict'))
          return
        }
        seen.add(key)
        const rawFilter = record.filter && typeof record.filter === 'object' && !Array.isArray(record.filter)
          ? (record.filter as Record<string, unknown>)
          : null
        if (!rawFilter) {
          setPresetError(__t('r564.budget.presetImportInvalid'))
          return
        }
        const scopeType = ['all', 'key', 'group', 'model', 'tool'].includes(String(rawFilter.scopeType))
          ? (rawFilter.scopeType as ForecastFilterState['scopeType'])
          : null
        const preset = ['custom', '1h', '24h', '7d', '30d', 'all'].includes(String(rawFilter.preset))
          ? (rawFilter.preset as ForecastPreset)
          : null
        if (!scopeType || !preset) {
          setPresetError(__t('r564.budget.presetImportInvalid'))
          return
        }
        const scopeName = typeof rawFilter.scopeName === 'string' ? rawFilter.scopeName : ''
        const from = typeof rawFilter.from === 'string' ? rawFilter.from : ''
        const to = typeof rawFilter.to === 'string' ? rawFilter.to : ''
        // Filters-only files never carry IDs: always assign a fresh local ID.
        const explicitId = !filterOnly && typeof record.id === 'string' && /^[A-Za-z0-9_-]{1,80}$/.test(record.id)
          ? record.id
          : null
        const id = explicitId && !seenIds.has(explicitId)
          ? explicitId
          : `fp_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`
        seenIds.add(id)
        // Whitelist only the preset fields; unknown keys such as secrets are ignored.
        imported.push({
          id,
          name: rawName,
          filter: { scopeType, scopeName, from, to, preset },
        })
      }
      persistSavedPresets(imported.slice(0, 20))
      setPresetFeedback(__t('r564.budget.presetImported', { 0: String(imported.slice(0, 20).length) }))
    } catch (err) {
      setPresetError(err instanceof Error ? err.message : __t('r564.budget.presetImportInvalid'))
    }
  }

  function renameForecastPreset(id: string): void {
    setPresetError(null)
    setPresetFeedback(null)
    const current = savedPresets.find((item) => item.id === id)
    if (!current) return
    const name = (presetRenameInputs[id] ?? current.name).trim().slice(0, 60)
    if (!name) {
      setPresetError(__t('r562.budget.presetNameRequired'))
      return
    }
    if (savedPresets.some((item) => item.id !== id && item.name.toLowerCase() === name.toLowerCase())) {
      setPresetError(__t('r563.budget.presetRenameConflict'))
      return
    }
    persistSavedPresets(savedPresets.map((item) => (item.id === id ? { ...item, name } : item)))
    setPresetRenameInputs((inputs) => {
      const next = { ...inputs }
      delete next[id]
      return next
    })
    setPresetFeedback(__t('r563.budget.presetRenamed', { 0: name }))
  }

  function moveForecastPreset(id: string, direction: -1 | 1): void {
    const index = savedPresets.findIndex((item) => item.id === id)
    const target = index + direction
    if (index < 0 || target < 0 || target >= savedPresets.length) return
    const next = [...savedPresets]
    const [item] = next.splice(index, 1)
    next.splice(target, 0, item!)
    persistSavedPresets(next)
    setPresetFeedback(null)
    setPresetError(null)
  }

  function resetForecastFilter(): void {
    setForecastScopeType('all')
    setForecastScopeName('')
    setForecastFrom('')
    setForecastTo('')
    setForecastPreset('custom')
    try {
      window.localStorage.removeItem(FORECAST_FILTER_STORAGE_KEY)
    } catch {
      // Storage can be unavailable in private contexts; the filter still works in memory.
    }
  }

  function applyForecastPreset(preset: '1h' | '24h' | '7d' | '30d' | 'all'): void {
    setForecastPreset(preset)
    if (preset === 'all') {
      setForecastFrom('')
      setForecastTo('')
      return
    }
    const now = Date.now()
    setForecastFrom(toLocalDateTimeInput(now - FORECAST_PRESET_DURATIONS_MS[preset]))
    setForecastTo(toLocalDateTimeInput(now))
  }

  async function exportForecastHistoryCsv(): Promise<void> {
    setForecastExportBusy(true)
    setForecastExportError(null)
    try {
      const params = new URLSearchParams({ format: 'csv', mode: 'forecast-history' })
      if (forecastScopeType !== 'all') params.set('scopeType', forecastScopeType)
      if (forecastScopeName.trim()) params.set('scopeName', forecastScopeName.trim())
      const fromMs = forecastFrom.trim() ? Date.parse(forecastFrom) : Number.NaN
      const toMs = forecastTo.trim() ? Date.parse(forecastTo) : Number.NaN
      if (Number.isFinite(fromMs)) params.set('from', new Date(fromMs).toISOString())
      if (Number.isFinite(toMs)) params.set('to', new Date(toMs).toISOString())
      const token = getMemoryBearerToken()
      const response = await fetch(`/api/token-budgets?${params.toString()}`, {
        headers: token ? { Authorization: `Bearer ${token}` } : {},
      })
      if (!response.ok) throw new Error(`HTTP ${response.status}`)
      const blob = await response.blob()
      const disposition = response.headers.get('content-disposition') ?? ''
      const filename = /filename="([^"]+)"/.exec(disposition)?.[1] ?? 'token-budget-forecast-history.csv'
      const url = URL.createObjectURL(blob)
      const anchor = document.createElement('a')
      anchor.href = url
      anchor.download = filename
      document.body.appendChild(anchor)
      anchor.click()
      anchor.remove()
      URL.revokeObjectURL(url)
    } catch (err) {
      setForecastExportError(err instanceof Error ? err.message : 'CSV export failed')
    } finally {
      setForecastExportBusy(false)
    }
  }

  const forecastEntries = useMemo(() => {
    if (!selected) return []
    const fromMs = forecastFrom.trim() ? Date.parse(forecastFrom) : Number.NaN
    const toMs = forecastTo.trim() ? Date.parse(forecastTo) : Number.NaN
    const inRange = (history: ScopeHistoryInfo[] | undefined): ScopeHistoryInfo[] =>
      (history ?? []).filter((point) => {
        const atMs = Date.parse(point.at)
        if (!Number.isFinite(atMs)) return false
        if (Number.isFinite(fromMs) && atMs < fromMs) return false
        if (Number.isFinite(toMs) && atMs > toMs) return false
        return true
      })
    const nameFilter = forecastScopeName.trim()
    const matches = (type: 'key' | 'group' | 'model' | 'tool', name: string): boolean =>
      (forecastScopeType === 'all' || forecastScopeType === type) && (!nameFilter || name === nameFilter)
    const baseThreshold = selected.budget?.forecastThresholdPct ?? 80
    const entries: Array<{
      scopeType: 'key' | 'group' | 'model' | 'tool'
      scopeName: string
      history: ScopeHistoryInfo[]
      historyForecast: BudgetHistoryForecast | null
      forecastThresholdPct: number
      limitCalls: number | null
      limitTokens: number | null
      limitUsd: number | null
    }> = []
    const keyName = selected.label?.trim() || selected.tokenId
    if (matches('key', keyName)) {
      const history = inRange(selected.history)
      if (history.length > 0) {
        entries.push({
          scopeType: 'key',
          scopeName: keyName,
          history,
          historyForecast: selected.historyForecast ?? null,
          forecastThresholdPct: selected.historyForecast?.warningPct ?? baseThreshold,
          limitCalls: selected.budget?.limitCalls ?? null,
          limitTokens: selected.budget?.limitTokens ?? null,
          limitUsd: selected.budget?.limitUsd ?? null,
        })
      }
    }
    for (const item of selected.scopedSnapshots ?? []) {
      if (!matches(item.scopeType, item.scopeName)) continue
      const history = inRange(item.history)
      if (history.length === 0) continue
      entries.push({
        scopeType: item.scopeType,
        scopeName: item.scopeName,
        history,
        historyForecast: item.historyForecast ?? null,
        forecastThresholdPct: item.historyForecast?.warningPct ?? baseThreshold,
        limitCalls: item.snapshot?.limitCalls ?? null,
        limitTokens: item.snapshot?.limitTokens ?? null,
        limitUsd: item.snapshot?.limitUsd ?? null,
      })
    }
    return entries
  }, [selected, forecastScopeType, forecastScopeName, forecastFrom, forecastTo])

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

  function buildDefaultPolicyPayload(): Record<string, unknown> | string {
    const parsedCalls = parseOptionalNumber(policyLimitCalls)
    const parsedTokens = parseOptionalNumber(policyLimitTokens)
    const parsedUsd = parseOptionalNumber(policyLimitUsd)
    if (Number.isNaN(parsedCalls) || Number.isNaN(parsedTokens) || Number.isNaN(parsedUsd)) {
      return __t('r551.budget.errorNumber')
    }
    if (parsedCalls !== null && (!Number.isInteger(parsedCalls) || parsedCalls < 1)) return __t('r551.budget.errorCalls')
    if (parsedTokens !== null && (!Number.isInteger(parsedTokens) || parsedTokens < 1)) return __t('r551.budget.errorTokens')
    if (parsedUsd !== null && parsedUsd <= 0) return __t('r551.budget.errorUsd')
    const parsedWarning = parseOptionalNumber(policyWarningPct)
    if (parsedWarning === null || Number.isNaN(parsedWarning) || parsedWarning < 1 || parsedWarning > 100) {
      return __t('r551.budget.errorWarning')
    }
    if (parsedCalls === null && parsedTokens === null && parsedUsd === null) return __t('r551.budget.errorLimit')
    return {
      period: policyPeriod,
      limitCalls: parsedCalls,
      limitTokens: parsedTokens,
      limitUsd: parsedUsd,
      warningPct: Math.round(parsedWarning),
      mode: policyMode,
    }
  }

  async function saveDefaultPolicy() {
    setDefaultPolicyError(null)
    setDefaultPolicyFeedback(null)
    const payload = buildDefaultPolicyPayload()
    if (typeof payload === 'string') {
      setDefaultPolicyError(payload)
      return
    }
    setDefaultPolicyBusy(true)
    try {
      await apiRequest('/api/token-budgets/defaults', {
        method: 'PUT',
        body: JSON.stringify({ policy: payload }),
      })
      setDefaultPolicyEnabled(true)
      setDefaultPolicyFeedback(__t('r581.defaultBudget.saved'))
      await onSaved()
    } catch (err) {
      setDefaultPolicyError(err instanceof Error ? err.message : __t('r581.defaultBudget.error'))
    } finally {
      setDefaultPolicyBusy(false)
    }
  }

  async function disableDefaultPolicy() {
    setDefaultPolicyError(null)
    setDefaultPolicyFeedback(null)
    setDefaultPolicyBusy(true)
    try {
      await apiRequest('/api/token-budgets/defaults', {
        method: 'PUT',
        body: JSON.stringify({ enabled: false }),
      })
      setDefaultPolicyEnabled(false)
      setDefaultPolicyFeedback(__t('r581.defaultBudget.disabled'))
      await onSaved()
    } catch (err) {
      setDefaultPolicyError(err instanceof Error ? err.message : __t('r581.defaultBudget.error'))
    } finally {
      setDefaultPolicyBusy(false)
    }
  }

  const defaultPolicyPanel = (
    <div
      className="rounded-md border border-line bg-canvas/40 p-3 space-y-2"
      data-default-budget-policy
      data-default-budget-source={defaultPolicySource ?? 'builtin'}
      data-default-budget-enabled={defaultPolicyEnabled ? 'true' : 'false'}
    >
      <div>
        <h4 className="text-body font-medium text-ink">{__t('r581.defaultBudget.title')}</h4>
        <p className="text-micro text-muted-ink">{__t('r581.defaultBudget.hint')}</p>
      </div>
      {!defaultPolicyEnabled && (
        <p className="text-micro font-medium text-warn" data-default-budget-disabled>
          {__t('r581.defaultBudget.disabled')}
        </p>
      )}
      <div className="grid grid-cols-2 gap-2 lg:grid-cols-6">
        <label className="block space-y-1">
          <span className="text-micro text-muted-ink">{__t('r551.budget.periodLabel')}</span>
          <select
            data-default-budget-period
            className="w-full rounded-md border border-line bg-panel px-2 py-1.5 text-body text-ink"
            value={policyPeriod}
            onChange={(event) => setPolicyPeriod(event.target.value as BudgetPeriod)}
            disabled={defaultPolicyBusy}
          >
            <option value="day">{__t('r551.budget.periodDay')}</option>
            <option value="week">{__t('r551.budget.periodWeek')}</option>
            <option value="month">{__t('r551.budget.periodMonth')}</option>
          </select>
        </label>
        <label className="block space-y-1">
          <span className="text-micro text-muted-ink">{__t('r551.budget.callsLabel')}</span>
          <input
            data-default-budget-calls
            className="w-full rounded-md border border-line bg-panel px-2 py-1.5 font-mono text-body text-ink"
            inputMode="numeric"
            value={policyLimitCalls}
            onChange={(event) => setPolicyLimitCalls(event.target.value)}
            placeholder={__t('r551.budget.unlimitedPlaceholder')}
            disabled={defaultPolicyBusy}
          />
        </label>
        <label className="block space-y-1">
          <span className="text-micro text-muted-ink">{__t('r551.budget.tokensLabel')}</span>
          <input
            data-default-budget-tokens
            className="w-full rounded-md border border-line bg-panel px-2 py-1.5 font-mono text-body text-ink"
            inputMode="numeric"
            value={policyLimitTokens}
            onChange={(event) => setPolicyLimitTokens(event.target.value)}
            placeholder={__t('r551.budget.unlimitedPlaceholder')}
            disabled={defaultPolicyBusy}
          />
        </label>
        <label className="block space-y-1">
          <span className="text-micro text-muted-ink">{__t('r551.budget.usdLabel')}</span>
          <input
            data-default-budget-usd
            className="w-full rounded-md border border-line bg-panel px-2 py-1.5 font-mono text-body text-ink"
            inputMode="decimal"
            value={policyLimitUsd}
            onChange={(event) => setPolicyLimitUsd(event.target.value)}
            placeholder={__t('r551.budget.unlimitedPlaceholder')}
            disabled={defaultPolicyBusy}
          />
        </label>
        <label className="block space-y-1">
          <span className="text-micro text-muted-ink">{__t('r551.budget.warningLabel')}</span>
          <input
            data-default-budget-warning
            className="w-full rounded-md border border-line bg-panel px-2 py-1.5 font-mono text-body text-ink"
            inputMode="numeric"
            value={policyWarningPct}
            onChange={(event) => setPolicyWarningPct(event.target.value)}
            disabled={defaultPolicyBusy}
          />
        </label>
        <label className="block space-y-1">
          <span className="text-micro text-muted-ink">{__t('r551.budget.modeLabel')}</span>
          <select
            data-default-budget-mode
            className="w-full rounded-md border border-line bg-panel px-2 py-1.5 text-body text-ink"
            value={policyMode}
            onChange={(event) => setPolicyMode(event.target.value as BudgetMode)}
            disabled={defaultPolicyBusy}
          >
            <option value="enforce">{modeLabel('enforce')}</option>
            <option value="log-only">{modeLabel('log-only')}</option>
            <option value="report">{modeLabel('report')}</option>
          </select>
        </label>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          data-default-budget-save
          onClick={() => void saveDefaultPolicy()}
          disabled={defaultPolicyBusy}
          className="rounded-md border border-accent/60 bg-accent/10 px-3 py-1.5 text-micro font-medium text-accent hover:bg-accent/20 disabled:opacity-50 cursor-pointer"
        >
          {defaultPolicyBusy ? __t('r551.budget.saving') : __t('r551.budget.save')}
        </button>
        <button
          type="button"
          data-default-budget-disable
          onClick={() => void disableDefaultPolicy()}
          disabled={defaultPolicyBusy || !defaultPolicyEnabled}
          className="rounded-md border border-danger/60 px-3 py-1.5 text-micro text-danger hover:bg-danger/10 disabled:opacity-50 cursor-pointer"
        >
          {__t('r581.defaultBudget.disable')}
        </button>
        {defaultPolicyFeedback && (
          <span className="text-micro text-ok" role="status" data-default-budget-feedback>
            {defaultPolicyFeedback}
          </span>
        )}
        {defaultPolicyError && (
          <span className="text-micro text-danger" role="alert" data-default-budget-error>
            {defaultPolicyError}
          </span>
        )}
      </div>
    </div>
  )

  if (items.length === 0) {
    return (
      <div className="mt-4 space-y-3">
        {defaultPolicyPanel}
        <p className="text-body text-muted-ink">{__t('r551.budget.noTokens')}</p>
      </div>
    )
  }

  return (
    <>
      {defaultPolicyPanel}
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

      {selected && (
        <div className="rounded-md border border-line bg-canvas/40 p-3 space-y-2" data-forecast-history-filter>
          <div>
            <h4 className="text-body font-medium text-ink">{__t('r558.budget.historyFilterTitle')}</h4>
            <p className="text-micro text-muted-ink">{__t('r558.budget.historyFilterHint')}</p>
          </div>
          <div className="flex flex-wrap items-end gap-2 text-micro">
            <label className="space-y-1">
              <span className="block text-muted-ink">{__t('r558.budget.scopeType')}</span>
              <select
                data-forecast-history-scope
                value={forecastScopeType}
                onChange={(event) => setForecastScopeType(event.target.value as typeof forecastScopeType)}
                className="rounded border border-line bg-canvas px-2 py-1 text-ink"
              >
                <option value="all">{__t('r558.budget.scopeAll')}</option>
                <option value="key">{__t('r558.budget.scopeKey')}</option>
                <option value="group">{__t('r558.budget.scopeGroup')}</option>
                <option value="model">{__t('r558.budget.scopeModel')}</option>
                <option value="tool">{__t('r558.budget.scopeTool')}</option>
              </select>
            </label>
            <label className="space-y-1">
              <span className="block text-muted-ink">{__t('r558.budget.scopeName')}</span>
              <input
                type="text"
                data-forecast-history-scope-name
                value={forecastScopeName}
                onChange={(event) => setForecastScopeName(event.target.value)}
                placeholder={__t('r558.budget.scopeNamePlaceholder')}
                className="w-36 rounded border border-line bg-canvas px-2 py-1 text-ink"
              />
            </label>
            <div className="space-y-1" data-forecast-history-presets data-preset-active={forecastPreset}>
              <span className="block text-muted-ink">{__t('r559.budget.presets')}</span>
              <div className="flex flex-wrap gap-1">
                {([
                  { preset: '1h' as const, label: __t('r559.budget.preset1h') },
                  { preset: '24h' as const, label: __t('r559.budget.preset24h') },
                  { preset: '7d' as const, label: __t('r559.budget.preset7d') },
                  { preset: '30d' as const, label: __t('r560.budget.preset30d') },
                  { preset: 'all' as const, label: __t('r559.budget.presetAll') },
                ]).map(({ preset, label }) => (
                  <button
                    key={preset}
                    type="button"
                    data-forecast-history-preset={preset}
                    onClick={() => applyForecastPreset(preset)}
                    className={`rounded border px-2 py-1 text-micro ${
                      forecastPreset === preset
                        ? 'border-accent bg-accent/10 text-accent'
                        : 'border-line bg-raised text-ink hover:bg-surface'
                    } cursor-pointer`}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>
            <div className="space-y-1" data-forecast-saved-presets>
              <span className="block text-muted-ink">{__t('r562.budget.savedPresetsTitle')}</span>
              <div className="flex flex-wrap items-center gap-1">
                <input
                  type="text"
                  data-forecast-preset-name
                  value={presetNameInput}
                  onChange={(event) => setPresetNameInput(event.target.value)}
                  placeholder={__t('r562.budget.presetNamePlaceholder')}
                  className="w-36 rounded border border-line bg-canvas px-2 py-1 text-ink"
                />
                <button
                  type="button"
                  data-forecast-preset-save
                  onClick={saveForecastPreset}
                  className="rounded border border-line bg-raised px-2 py-1 text-ink hover:bg-surface cursor-pointer"
                >
                  {__t('r562.budget.presetSave')}
                </button>
                <button
                  type="button"
                  data-forecast-preset-export
                  onClick={() => exportForecastPresets('backup')}
                  className="rounded border border-line bg-raised px-2 py-1 text-ink hover:bg-surface cursor-pointer"
                >
                  {__t('r565.budget.presetExportBackup')}
                </button>
                <button
                  type="button"
                  data-forecast-preset-export-filters
                  onClick={() => exportForecastPresets('filters')}
                  className="rounded border border-line bg-raised px-2 py-1 text-ink hover:bg-surface cursor-pointer"
                >
                  {__t('r565.budget.presetExportFilters')}
                </button>
                <button
                  type="button"
                  data-forecast-preset-import
                  onClick={() => presetImportRef.current?.click()}
                  className="rounded border border-line bg-raised px-2 py-1 text-ink hover:bg-surface cursor-pointer"
                >
                  {__t('r564.budget.presetImport')}
                </button>
                <input
                  ref={presetImportRef}
                  type="file"
                  accept="application/json,.json"
                  data-forecast-preset-import-input
                  onChange={(event) => {
                    const file = event.target.files?.[0]
                    event.target.value = ''
                    if (file) void importForecastPresetsFile(file)
                  }}
                  className="hidden"
                />
              </div>
              {savedPresets.length === 0 ? (
                <p className="text-micro text-muted-ink" data-forecast-preset-empty>{__t('r562.budget.presetEmpty')}</p>
              ) : (
                <div className="flex flex-wrap gap-1">
                  {savedPresets.map((preset) => (
                    <span key={preset.id} data-forecast-preset-item={preset.name} className="inline-flex flex-wrap items-center gap-1 rounded border border-line bg-canvas px-1.5 py-0.5 text-micro">
                      <button
                        type="button"
                        data-forecast-preset-apply={preset.name}
                        onClick={() => applySavedPreset(preset)}
                        className="text-ink hover:text-accent cursor-pointer"
                      >
                        {preset.name}
                      </button>
                      <input
                        type="text"
                        data-forecast-preset-rename-input={preset.name}
                        aria-label={__t('r563.budget.presetRename')}
                        value={presetRenameInputs[preset.id] ?? preset.name}
                        onChange={(event) => setPresetRenameInputs((inputs) => ({ ...inputs, [preset.id]: event.target.value }))}
                        className="w-24 rounded border border-line bg-canvas px-1 py-0.5 text-micro text-ink"
                      />
                      <button
                        type="button"
                        data-forecast-preset-rename={preset.name}
                        onClick={() => renameForecastPreset(preset.id)}
                        className="rounded border border-line bg-raised px-1 py-0.5 text-micro text-ink hover:bg-surface cursor-pointer"
                      >
                        {__t('r563.budget.presetRename')}
                      </button>
                      <button
                        type="button"
                        data-forecast-preset-up={preset.name}
                        aria-label={`${__t('r563.budget.presetMoveUp')} ${preset.name}`}
                        disabled={savedPresets.findIndex((item) => item.id === preset.id) === 0}
                        onClick={() => moveForecastPreset(preset.id, -1)}
                        className="rounded border border-line bg-raised px-1 py-0.5 text-micro text-ink hover:bg-surface disabled:opacity-40 cursor-pointer"
                      >
                        ↑
                      </button>
                      <button
                        type="button"
                        data-forecast-preset-down={preset.name}
                        aria-label={`${__t('r563.budget.presetMoveDown')} ${preset.name}`}
                        disabled={savedPresets.findIndex((item) => item.id === preset.id) === savedPresets.length - 1}
                        onClick={() => moveForecastPreset(preset.id, 1)}
                        className="rounded border border-line bg-raised px-1 py-0.5 text-micro text-ink hover:bg-surface disabled:opacity-40 cursor-pointer"
                      >
                        ↓
                      </button>
                      <button
                        type="button"
                        data-forecast-preset-delete={preset.name}
                        aria-label={`${__t('r562.budget.presetDelete')} ${preset.name}`}
                        onClick={() => deleteForecastPreset(preset.id)}
                        className="text-danger hover:opacity-80 cursor-pointer"
                      >
                        ×
                      </button>
                    </span>
                  ))}
                </div>
              )}
              {presetError && <p className="text-micro text-danger" role="alert" data-forecast-preset-error>{presetError}</p>}
              {presetFeedback && <p className="text-micro text-ok" data-forecast-preset-feedback>{presetFeedback}</p>}
            </div>
            <label className="space-y-1">
              <span className="block text-muted-ink">{__t('r558.budget.from')}</span>
              <input
                type="datetime-local"
                data-forecast-history-from
                value={forecastFrom}
                onChange={(event) => {
                  setForecastFrom(event.target.value)
                  setForecastPreset('custom')
                }}
                className="rounded border border-line bg-canvas px-2 py-1 font-mono text-ink"
              />
            </label>
            <label className="space-y-1">
              <span className="block text-muted-ink">{__t('r558.budget.to')}</span>
              <input
                type="datetime-local"
                data-forecast-history-to
                value={forecastTo}
                onChange={(event) => {
                  setForecastTo(event.target.value)
                  setForecastPreset('custom')
                }}
                className="rounded border border-line bg-canvas px-2 py-1 font-mono text-ink"
              />
            </label>
            <button
              type="button"
              data-forecast-history-export
              disabled={forecastExportBusy}
              onClick={() => void exportForecastHistoryCsv()}
              className="rounded border border-line bg-raised px-2.5 py-1 text-ink hover:bg-surface disabled:opacity-50 cursor-pointer"
            >
              {forecastExportBusy ? __t('r558.budget.exporting') : __t('r558.budget.exportHistoryCsv')}
            </button>
            <button
              type="button"
              data-forecast-history-reset
              onClick={resetForecastFilter}
              className="rounded border border-line bg-raised px-2.5 py-1 text-ink hover:bg-surface cursor-pointer"
            >
              {__t('r561.budget.resetFilter')}
            </button>
          </div>
          {forecastExportError && (
            <p className="text-micro text-danger" data-forecast-history-error>
              {forecastExportError}
            </p>
          )}
        </div>
      )}

      {selected && forecastEntries.length > 0 && <ScopeForecastTrend entries={forecastEntries} />}
      {selected && forecastEntries.length === 0 && (
        <p className="text-micro text-muted-ink" data-forecast-history-empty>
          {__t('r558.budget.historyEmpty')}
        </p>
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
    </>
  )
}
