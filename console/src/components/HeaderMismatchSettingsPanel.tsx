import { RefreshCw, ShieldCheck } from 'lucide-react'
import { useCallback, useEffect, useState } from 'react'

import { apiRequest, formatTimestamp, getMemoryBearerToken } from '../lib/api'
import { __t } from '../lib/i18n'

interface HeaderMismatchConfig {
  ok: boolean
  mode: 'error' | 'log-only'
  effectiveMode: 'error' | 'log-only'
  envOverride: 'error' | 'log-only' | null
  logOnlyUntil?: string | null
  logOnlyWindowActive?: boolean
  alertThresholdPct?: number
  newClientDiscrepancyThreshold?: number
  methodAlertThresholds?: Record<string, number>
  methodMaxMismatchThresholds?: Record<string, number>
  allowedModes: Array<'error' | 'log-only'>
  updatedAt: string | null
  updatedBy: string | null
}

interface HeaderCompatibilityClient {
  client: string
  requests: number
  withHeaders: number
  headerless: number
  mismatches: number
  methodMismatches: number
  nameMismatches: number
  logOnlyAllowed: number
  rejected: number
  mismatchRatePct: number
  lastSeenAt: string
  lastMismatchAt: string | null
}

interface HeaderCompatibilityMetrics {
  ok: boolean
  mode: 'error' | 'log-only'
  logOnlyUntil: string | null
  startedAt: string
  trackedSessions: number
  requests: number
  withHeaders: number
  headerless: number
  mismatches: number
  methodMismatches: number
  nameMismatches: number
  logOnlyAllowed: number
  rejected: number
  mismatchRatePct: number
  headerlessRatePct: number
  alertThresholdPct?: number
  newClientDiscrepancyThreshold?: number
  methodAlertThresholds?: Record<string, number>
  methodMaxMismatchThresholds?: Record<string, number>
  trendRangeMinutes?: number
  clientAlerts?: Array<{ at: string; client: string; method: string | null; tool: string | null; mismatches?: number; threshold?: number; message: string }>
  alertedClients?: string[]
  alert?: {
    active: boolean
    thresholdPct: number
    mismatchRatePct: number
    mismatches: number
    requests: number
    reason: string
  }
  suggestion?: {
    switchToLogOnly: boolean
    recommendedMode: 'log-only'
    reason: string
    thresholdPct: number
    mismatchRatePct: number
    mismatches: number
    requests: number
    affectedMethods: Array<{ method: string; mismatches: number; requests: number }>
  } | null
  methodAlerts?: Array<{ method: string; thresholdPct: number; override: boolean; mismatchRatePct: number; mismatches: number; requests: number; active: boolean }>
  byMethod?: Array<{
    method: string
    requests: number
    withHeaders: number
    headerless: number
    mismatches: number
    methodMismatches: number
    nameMismatches: number
    logOnlyAllowed: number
    rejected: number
    mismatchRatePct: number
    lastSeenAt: string
    lastMismatchAt: string | null
    trend?: Array<{ bucketStart: string; requests: number; mismatches: number }>
    alertThresholdPct?: number
    alertMaxMismatches?: number | null
  }>
  byTool?: Array<{
    tool: string
    requests: number
    mismatches: number
    mismatchRatePct: number
  }>
  trend?: Array<{ bucketStart: string; requests: number; mismatches: number }>
  clients: HeaderCompatibilityClient[]
}

function toLocalInput(iso: string | null | undefined): string {
  if (!iso) return ''
  const ms = Date.parse(iso)
  if (!Number.isFinite(ms)) return ''
  const date = new Date(ms)
  const pad = (value: number): string => String(value).padStart(2, '0')
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`
}

export default function HeaderMismatchSettingsPanel({ refreshSignal }: { refreshSignal?: number }) {
  const [config, setConfig] = useState<HeaderMismatchConfig | null>(null)
  const [metrics, setMetrics] = useState<HeaderCompatibilityMetrics | null>(null)
  const [untilInput, setUntilInput] = useState('')
  const [thresholdInput, setThresholdInput] = useState('')
  const [newClientThresholdInput, setNewClientThresholdInput] = useState('3')
  const [methodThresholdInputs, setMethodThresholdInputs] = useState<Record<string, string>>({})
  const [maxMismatchInputs, setMaxMismatchInputs] = useState<Record<string, string>>({})
  const [trendRange, setTrendRange] = useState('60')
  const [loading, setLoading] = useState(false)
  const [savingThreshold, setSavingThreshold] = useState(false)
  const [savingNewClientThreshold, setSavingNewClientThreshold] = useState(false)
  const [exportBusy, setExportBusy] = useState(false)
  const [exportError, setExportError] = useState<string | null>(null)
  const [methodsFrom, setMethodsFrom] = useState('')
  const [methodsTo, setMethodsTo] = useState('')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [feedback, setFeedback] = useState<string | null>(null)

  const load = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const [configRes, metricsRes] = await Promise.all([
        apiRequest<HeaderMismatchConfig>('/api/mcp/headers/config'),
        apiRequest<HeaderCompatibilityMetrics>(`/api/mcp/headers/metrics?trendMinutes=${encodeURIComponent(trendRange)}`),
      ])
      setConfig(configRes)
      setMetrics(metricsRes)
      if (configRes.mode === 'log-only') setUntilInput(toLocalInput(configRes.logOnlyUntil))
      setThresholdInput(String(configRes.alertThresholdPct ?? metricsRes.alertThresholdPct ?? 5))
      setNewClientThresholdInput(
        String(configRes.newClientDiscrepancyThreshold ?? metricsRes.newClientDiscrepancyThreshold ?? 3),
      )
      const methodInputs: Record<string, string> = {}
      for (const [method, pct] of Object.entries(configRes.methodAlertThresholds ?? {})) methodInputs[method] = String(pct)
      for (const row of metricsRes.byMethod ?? []) {
        if (methodInputs[row.method] === undefined) {
          const effective = row.alertThresholdPct ?? metricsRes.alertThresholdPct ?? configRes.alertThresholdPct ?? 5
          methodInputs[row.method] = String(effective)
        }
      }
      setMethodThresholdInputs((current) => {
        const next: Record<string, string> = {}
        for (const method of Object.keys(methodInputs)) next[method] = current[method] ?? methodInputs[method]!
        return next
      })
      const maxInputs: Record<string, string> = {}
      for (const [method, count] of Object.entries(configRes.methodMaxMismatchThresholds ?? {})) maxInputs[method] = String(count)
      setMaxMismatchInputs((current) => {
        const next: Record<string, string> = {}
        for (const method of Object.keys(maxInputs)) next[method] = current[method] ?? maxInputs[method]!
        return next
      })
    } catch (err) {
      setError(err instanceof Error ? err.message : __t('r553.headers.errorLoad'))
    } finally {
      setLoading(false)
    }
  }, [trendRange])

  useEffect(() => {
    void load()
  }, [load, refreshSignal])

  async function exportComplianceCsv(): Promise<void> {
    setExportBusy(true)
    setExportError(null)
    try {
      const token = getMemoryBearerToken()
      const response = await fetch('/api/mcp/headers/metrics?format=csv&mode=compliance', {
        headers: token ? { Authorization: `Bearer ${token}` } : {},
      })
      if (!response.ok) throw new Error(`HTTP ${response.status}`)
      const blob = await response.blob()
      const disposition = response.headers.get('content-disposition') ?? ''
      const filename = /filename="([^"]+)"/.exec(disposition)?.[1] ?? 'mcp-header-compliance.csv'
      const url = URL.createObjectURL(blob)
      const anchor = document.createElement('a')
      anchor.href = url
      anchor.download = filename
      document.body.appendChild(anchor)
      anchor.click()
      anchor.remove()
      URL.revokeObjectURL(url)
    } catch (error) {
      setExportError(error instanceof Error ? error.message : 'CSV export failed')
    } finally {
      setExportBusy(false)
    }
  }

  async function exportMethodsCsv(): Promise<void> {
    setExportBusy(true)
    setExportError(null)
    try {
      const params = new URLSearchParams({ format: 'csv', mode: 'methods' })
      const fromMs = methodsFrom.trim() ? Date.parse(methodsFrom) : Number.NaN
      const toMs = methodsTo.trim() ? Date.parse(methodsTo) : Number.NaN
      if (Number.isFinite(fromMs)) params.set('from', new Date(fromMs).toISOString())
      if (Number.isFinite(toMs)) params.set('to', new Date(toMs).toISOString())
      const token = getMemoryBearerToken()
      const response = await fetch(`/api/mcp/headers/metrics?${params.toString()}`, {
        headers: token ? { Authorization: `Bearer ${token}` } : {},
      })
      if (!response.ok) throw new Error(`HTTP ${response.status}`)
      const blob = await response.blob()
      const disposition = response.headers.get('content-disposition') ?? ''
      const filename = /filename="([^"]+)"/.exec(disposition)?.[1] ?? 'mcp-header-methods.csv'
      const url = URL.createObjectURL(blob)
      const anchor = document.createElement('a')
      anchor.href = url
      anchor.download = filename
      document.body.appendChild(anchor)
      anchor.click()
      anchor.remove()
      URL.revokeObjectURL(url)
    } catch (error) {
      setExportError(error instanceof Error ? error.message : 'CSV export failed')
    } finally {
      setExportBusy(false)
    }
  }

  async function saveNewClientThreshold() {
    setSavingNewClientThreshold(true)
    setError(null)
    setFeedback(null)
    try {
      const value = Number(newClientThresholdInput)
      if (!Number.isInteger(value) || value < 1 || value > 1000) {
        setError(__t('r557.headers.invalidNewClientThreshold'))
        return
      }
      const updated = await apiRequest<HeaderMismatchConfig>('/api/mcp/headers/config', {
        method: 'PUT',
        body: JSON.stringify({ newClientDiscrepancyThreshold: value }),
      })
      setConfig(updated)
      setFeedback(__t('r557.headers.newClientThresholdSaved', { 0: String(updated.newClientDiscrepancyThreshold ?? value) }))
      void load()
    } catch (err) {
      setError(err instanceof Error ? err.message : __t('r557.headers.errorNewClientThreshold'))
    } finally {
      setSavingNewClientThreshold(false)
    }
  }

  async function saveThreshold() {
    setSavingThreshold(true)
    setError(null)
    setFeedback(null)
    try {
      const value = Number(thresholdInput)
      if (!Number.isFinite(value) || value < 0 || value > 100) {
        setError(__t('r555.headers.invalidThreshold'))
        return
      }
      const updated = await apiRequest<HeaderMismatchConfig>('/api/mcp/headers/config', {
        method: 'PUT',
        body: JSON.stringify({ alertThresholdPct: value }),
      })
      setConfig(updated)
      setFeedback(__t('r555.headers.thresholdSaved', { 0: String(updated.alertThresholdPct ?? value) }))
      void load()
    } catch (err) {
      setError(err instanceof Error ? err.message : __t('r555.headers.errorThreshold'))
    } finally {
      setSavingThreshold(false)
    }
  }

  async function saveMethodThreshold(method: string) {
    setError(null)
    setFeedback(null)
    const raw = methodThresholdInputs[method] ?? ''
    const value = Number(raw)
    if (!Number.isFinite(value) || value < 0 || value > 100) {
      setError(__t('r555.headers.invalidThreshold'))
      return
    }
    try {
      const updated = await apiRequest<HeaderMismatchConfig>('/api/mcp/headers/config', {
        method: 'PUT',
        body: JSON.stringify({ methodAlertThresholds: { [method]: value } }),
      })
      setConfig(updated)
      setFeedback(__t('r561.headers.methodThresholdSaved', { 0: method, 1: String(value) }))
      void load()
    } catch (err) {
      setError(err instanceof Error ? err.message : __t('r561.headers.errorMethodThreshold'))
    }
  }

  async function clearMethodThreshold(method: string) {
    setError(null)
    setFeedback(null)
    try {
      const updated = await apiRequest<HeaderMismatchConfig>('/api/mcp/headers/config', {
        method: 'PUT',
        body: JSON.stringify({ methodAlertThresholds: { [method]: null } }),
      })
      setConfig(updated)
      setFeedback(__t('r562.headers.methodThresholdCleared', { 0: method }))
      void load()
    } catch (err) {
      setError(err instanceof Error ? err.message : __t('r561.headers.errorMethodThreshold'))
    }
  }

  async function saveMethodMaxMismatches(method: string) {
    setError(null)
    setFeedback(null)
    const value = Number(maxMismatchInputs[method] ?? '')
    if (!Number.isInteger(value) || value < 1 || value > 10_000) {
      setError(__t('r562.headers.invalidMaxMismatches'))
      return
    }
    try {
      const updated = await apiRequest<HeaderMismatchConfig>('/api/mcp/headers/config', {
        method: 'PUT',
        body: JSON.stringify({ methodMaxMismatchThresholds: { [method]: value } }),
      })
      setConfig(updated)
      setFeedback(__t('r562.headers.methodMaxMismatchesSaved', { 0: method, 1: String(value) }))
      void load()
    } catch (err) {
      setError(err instanceof Error ? err.message : __t('r562.headers.errorMethodMaxMismatches'))
    }
  }

  async function clearMethodMaxMismatches(method: string) {
    setError(null)
    setFeedback(null)
    try {
      const updated = await apiRequest<HeaderMismatchConfig>('/api/mcp/headers/config', {
        method: 'PUT',
        body: JSON.stringify({ methodMaxMismatchThresholds: { [method]: null } }),
      })
      setConfig(updated)
      setFeedback(__t('r562.headers.methodMaxMismatchesCleared', { 0: method }))
      void load()
    } catch (err) {
      setError(err instanceof Error ? err.message : __t('r562.headers.errorMethodMaxMismatches'))
    }
  }

  async function changeMode(mode: 'error' | 'log-only') {
    setSaving(true)
    setError(null)
    setFeedback(null)
    try {
      let logOnlyUntil: string | null = null
      if (mode === 'log-only' && untilInput.trim()) {
        const ms = Date.parse(untilInput)
        if (!Number.isFinite(ms)) {
          setError(__t('r554.headers.invalidUntil'))
          return
        }
        logOnlyUntil = new Date(ms).toISOString()
      }
      const updated = await apiRequest<HeaderMismatchConfig>('/api/mcp/headers/config', {
        method: 'PUT',
        body: JSON.stringify({ mode, logOnlyUntil }),
      })
      setConfig(updated)
      setUntilInput(mode === 'log-only' ? toLocalInput(updated.logOnlyUntil) : '')
      setFeedback(__t('r553.headers.saved', { 0: mode }))
      void load()
    } catch (err) {
      setError(err instanceof Error ? err.message : __t('r553.headers.errorSave'))
    } finally {
      setSaving(false)
    }
  }

  return (
    <section
      className="space-y-3 rounded-lg border border-line bg-surface p-5"
      aria-labelledby="header-mismatch-settings-title"
      data-header-mismatch-panel
    >
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <ShieldCheck className="h-4 w-4 shrink-0 text-accent" />
            <h2 id="header-mismatch-settings-title" className="text-sm font-semibold text-ink">
              {__t('r553.headers.title')}
            </h2>
          </div>
          <p className="mt-0.5 text-xs text-muted-ink">{__t('r553.headers.subtitle')}</p>
        </div>
        <button
          type="button"
          onClick={() => void load()}
          disabled={loading}
          className="inline-flex items-center gap-1.5 rounded-md border border-line bg-raised px-2.5 py-1.5 text-xs text-ink hover:bg-surface disabled:opacity-50 cursor-pointer"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
          {__t('r550.guard.refresh')}
        </button>
      </div>

      {error && (
        <p className="rounded-md border border-danger/50 bg-danger/10 p-2.5 text-xs text-ink" role="alert" data-header-mismatch-error>
          {error}
        </p>
      )}
      {feedback && (
        <p className="rounded-md border border-ok/50 bg-ok/10 p-2.5 text-xs text-ink" role="status" data-header-mismatch-feedback>
          {feedback}
        </p>
      )}

      <div className="flex flex-wrap items-center gap-2 text-xs">
        <span className="text-muted-ink">{__t('r553.headers.modeLabel')}</span>
        <button
          type="button"
          data-header-mismatch-mode="error"
          disabled={saving || !config || config.mode === 'error'}
          onClick={() => void changeMode('error')}
          className={`rounded border px-2.5 py-1 cursor-pointer disabled:opacity-50 ${
            (config?.mode ?? 'error') === 'error'
              ? 'border-accent/50 bg-accent/10 text-ink'
              : 'border-line bg-raised text-muted-ink'
          }`}
        >
          {__t('r553.headers.modeError')}
        </button>
        <button
          type="button"
          data-header-mismatch-mode="log-only"
          disabled={saving || !config || config.mode === 'log-only'}
          onClick={() => void changeMode('log-only')}
          className={`rounded border px-2.5 py-1 cursor-pointer disabled:opacity-50 ${
            config?.mode === 'log-only'
              ? 'border-warn/60 bg-warn/10 text-ink'
              : 'border-line bg-raised text-muted-ink'
          }`}
        >
          {__t('r553.headers.modeLogOnly')}
        </button>
        <span className="font-mono text-muted-ink" data-header-mismatch-effective={config?.effectiveMode ?? 'error'}>
          {__t('r553.headers.effective', { 0: config?.effectiveMode ?? 'error' })}
        </span>
      </div>

      <label className="block max-w-sm space-y-1 text-xs">
        <span className="text-muted-ink">{__t('r554.headers.untilLabel')}</span>
        <input
          type="datetime-local"
          data-header-mismatch-until
          value={untilInput}
          onChange={(event) => setUntilInput(event.target.value)}
          disabled={saving}
          className="w-full rounded border border-line bg-canvas px-2 py-1.5 font-mono text-ink"
        />
        <span className="block text-micro text-muted-ink">{__t('r554.headers.untilHint')}</span>
      </label>
      {config?.envOverride && (
        <p className="rounded border border-warn/50 bg-warn/10 p-2 text-xs text-ink" data-header-mismatch-env-override>
          {__t('r553.headers.envOverride', { 0: config.envOverride })}
        </p>
      )}
      {config?.logOnlyUntil && (
        <p className="font-mono text-micro text-muted-ink" data-header-mismatch-window={config.logOnlyUntil}>
          {__t('r554.headers.windowActive', { 0: formatTimestamp(config.logOnlyUntil) })}
        </p>
      )}
      {config?.updatedAt && (
        <p className="font-mono text-micro text-muted-ink">
          {__t('r553.headers.updated', {
            0: config.updatedBy ?? 'operator',
            1: formatTimestamp(config.updatedAt),
          })}
        </p>
      )}

      <div className="flex flex-wrap items-end gap-2 border-t border-line pt-3 text-xs">
        <label className="block max-w-[12rem] space-y-1">
          <span className="text-muted-ink">{__t('r555.headers.thresholdLabel')}</span>
          <input
            type="number"
            min={0}
            max={100}
            step={0.5}
            data-header-alert-threshold
            value={thresholdInput}
            onChange={(event) => setThresholdInput(event.target.value)}
            disabled={savingThreshold}
            className="w-full rounded border border-line bg-canvas px-2 py-1.5 font-mono text-ink"
          />
        </label>
        <button
          type="button"
          data-header-alert-threshold-save
          disabled={savingThreshold}
          onClick={() => void saveThreshold()}
          className="rounded border border-line bg-raised px-2.5 py-1.5 text-ink hover:bg-surface disabled:opacity-50 cursor-pointer"
        >
          {__t('r555.headers.thresholdSave')}
        </button>
        <label className="block max-w-[14rem] space-y-1">
          <span className="text-muted-ink">{__t('r557.headers.newClientThresholdLabel')}</span>
          <input
            type="number"
            min={1}
            max={1000}
            step={1}
            data-header-new-client-threshold
            value={newClientThresholdInput}
            onChange={(event) => setNewClientThresholdInput(event.target.value)}
            disabled={savingNewClientThreshold}
            className="w-full rounded border border-line bg-canvas px-2 py-1.5 font-mono text-ink"
          />
        </label>
        <button
          type="button"
          data-header-new-client-threshold-save
          disabled={savingNewClientThreshold}
          onClick={() => void saveNewClientThreshold()}
          className="rounded border border-line bg-raised px-2.5 py-1.5 text-ink hover:bg-surface disabled:opacity-50 cursor-pointer"
        >
          {__t('r557.headers.newClientThresholdSave')}
        </button>
        <p className="text-micro text-muted-ink">{__t('r555.headers.thresholdHint')}</p>
      </div>

      <div className="space-y-2 border-t border-line pt-3 text-xs" data-header-method-thresholds>
        <div>
          <h3 className="font-semibold text-ink">{__t('r561.headers.methodThresholdsTitle')}</h3>
          <p className="text-muted-ink">{__t('r561.headers.methodThresholdsHint')}</p>
          <p className="text-muted-ink">{__t('r562.headers.maxMismatchesHint')}</p>
        </div>
        <div className="flex flex-wrap items-end gap-2">
          {Array.from(new Set([
            ...Object.keys(config?.methodAlertThresholds ?? {}),
            ...Object.keys(config?.methodMaxMismatchThresholds ?? {}),
            ...(metrics?.byMethod ?? []).map((row) => row.method),
          ])).sort().map((method) => (
            <div key={method} className="flex items-end gap-1 rounded border border-line bg-canvas/50 p-1.5" data-header-method-threshold-row={method}>
              <label className="block w-40 space-y-1">
                <span className="block truncate font-mono text-micro text-muted-ink">{method}</span>
                <input
                  type="number"
                  min={0}
                  max={100}
                  step={0.5}
                  data-header-method-threshold={method}
                  value={methodThresholdInputs[method] ?? ''}
                  onChange={(event) => setMethodThresholdInputs((current) => ({ ...current, [method]: event.target.value }))}
                  className="w-full rounded border border-line bg-canvas px-2 py-1 font-mono text-ink"
                />
              </label>
              <button
                type="button"
                data-header-method-threshold-save={method}
                onClick={() => void saveMethodThreshold(method)}
                className="rounded border border-line bg-raised px-2 py-1 text-ink hover:bg-surface cursor-pointer"
              >
                {__t('r555.headers.thresholdSave')}
              </button>
              <button
                type="button"
                data-header-method-threshold-clear={method}
                onClick={() => void clearMethodThreshold(method)}
                className="rounded border border-line bg-raised px-2 py-1 text-muted-ink hover:bg-surface cursor-pointer"
              >
                {__t('r562.headers.clearOverride')}
              </button>
              <label className="block w-36 space-y-1">
                <span className="block truncate text-micro text-muted-ink">{__t('r562.headers.maxMismatchesLabel')}</span>
                <input
                  type="number"
                  min={1}
                  max={10000}
                  step={1}
                  data-header-method-max-mismatches={method}
                  value={maxMismatchInputs[method] ?? ''}
                  onChange={(event) => setMaxMismatchInputs((current) => ({ ...current, [method]: event.target.value }))}
                  className="w-full rounded border border-line bg-canvas px-2 py-1 font-mono text-ink"
                />
              </label>
              <button
                type="button"
                data-header-method-max-mismatches-save={method}
                onClick={() => void saveMethodMaxMismatches(method)}
                className="rounded border border-line bg-raised px-2 py-1 text-ink hover:bg-surface cursor-pointer"
              >
                {__t('r555.headers.thresholdSave')}
              </button>
              <button
                type="button"
                data-header-method-max-mismatches-clear={method}
                onClick={() => void clearMethodMaxMismatches(method)}
                className="rounded border border-line bg-raised px-2 py-1 text-muted-ink hover:bg-surface cursor-pointer"
              >
                {__t('r562.headers.clearOverride')}
              </button>
            </div>
          ))}
        </div>
      </div>

      <div className="space-y-2 border-t border-line pt-3 text-xs" data-header-metrics>
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <h3 className="font-semibold text-ink">{__t('r554.headers.metricsTitle')}</h3>
            <p className="text-muted-ink">{__t('r554.headers.metricsHint')}</p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              data-header-export-csv
              disabled={exportBusy}
              onClick={() => void exportComplianceCsv()}
              className="rounded border border-line bg-raised px-2 py-1 text-micro text-ink hover:bg-surface disabled:opacity-50 cursor-pointer"
            >
              {exportBusy ? __t('r556.headers.exporting') : __t('r556.headers.exportCsv')}
            </button>
            <label className="inline-flex items-center gap-1 text-micro text-muted-ink">
              {__t('r558.headers.methodsFrom')}
              <input
                type="datetime-local"
                data-header-methods-from
                value={methodsFrom}
                onChange={(event) => setMethodsFrom(event.target.value)}
                className="rounded border border-line bg-canvas px-1.5 py-0.5 font-mono text-micro text-ink"
              />
            </label>
            <label className="inline-flex items-center gap-1 text-micro text-muted-ink">
              {__t('r558.headers.methodsTo')}
              <input
                type="datetime-local"
                data-header-methods-to
                value={methodsTo}
                onChange={(event) => setMethodsTo(event.target.value)}
                className="rounded border border-line bg-canvas px-1.5 py-0.5 font-mono text-micro text-ink"
              />
            </label>
            <button
              type="button"
              data-header-export-methods-csv
              disabled={exportBusy}
              onClick={() => void exportMethodsCsv()}
              className="rounded border border-line bg-raised px-2 py-1 text-micro text-ink hover:bg-surface disabled:opacity-50 cursor-pointer"
            >
              {exportBusy ? __t('r556.headers.exporting') : __t('r557.headers.exportMethods')}
            </button>
            {exportError && (
              <span className="text-micro text-danger" role="alert" data-header-export-error>
                {__t('r556.headers.exportError')}: {exportError}
              </span>
            )}
          </div>
        </div>
        {metrics && (
          <>
            <dl className="grid grid-cols-2 gap-2 sm:grid-cols-5">
              <div className="rounded border border-line bg-canvas/60 p-2">
                <dt className="text-micro text-muted-ink">{__t('r554.headers.metricRequests')}</dt>
                <dd className="font-mono text-ink" data-header-metric="requests">{metrics.requests}</dd>
              </div>
              <div className="rounded border border-line bg-canvas/60 p-2">
                <dt className="text-micro text-muted-ink">{__t('r554.headers.metricWithHeaders')}</dt>
                <dd className="font-mono text-ink" data-header-metric="with-headers">{metrics.withHeaders}</dd>
              </div>
              <div className="rounded border border-line bg-canvas/60 p-2">
                <dt className="text-micro text-muted-ink">{__t('r554.headers.metricHeaderless')}</dt>
                <dd className="font-mono text-ink" data-header-metric="headerless">{metrics.headerless}</dd>
              </div>
              <div className="rounded border border-line bg-canvas/60 p-2">
                <dt className="text-micro text-muted-ink">{__t('r554.headers.metricMismatches')}</dt>
                <dd className="font-mono text-ink" data-header-metric="mismatches">{metrics.mismatches}</dd>
              </div>
              <div className="rounded border border-line bg-canvas/60 p-2">
                <dt className="text-micro text-muted-ink">{__t('r554.headers.metricRate')}</dt>
                <dd className="font-mono text-ink" data-header-metric="rate">{metrics.mismatchRatePct}%</dd>
              </div>
            </dl>
            {metrics.alert && (
              <p
                className={`rounded border p-2 text-xs ${
                  metrics.alert.active ? 'border-danger/60 bg-danger/10 text-ink' : 'border-line bg-canvas/60 text-muted-ink'
                }`}
                data-header-alert
                data-header-alert-active={metrics.alert.active ? 'true' : 'false'}
              >
                {__t('r555.headers.alertLabel')}:{' '}
                {metrics.alert.active ? __t('r555.headers.alertActive') : __t('r555.headers.alertInactive')} —{' '}
                {metrics.alert.reason}
              </p>
            )}
            {metrics.suggestion && (
              <div
                className="rounded border border-warn/60 bg-warn/10 p-2 text-xs text-ink space-y-1"
                data-header-suggestion
              >
                <p className="font-semibold">{__t('r555.headers.suggestionTitle')}</p>
                <p>{metrics.suggestion.reason}</p>
                <p className="text-micro text-muted-ink">
                  {metrics.suggestion.switchToLogOnly
                    ? __t('r555.headers.suggestionSwitch')
                    : __t('r555.headers.suggestionAlreadyLogOnly')}
                </p>
              </div>
            )}
            {metrics.byMethod && metrics.byMethod.length > 0 && (
              <div className="space-y-1" data-header-by-method>
                <h4 className="font-semibold text-ink">{__t('r555.headers.byMethodTitle')}</h4>
                <div className="max-h-40 overflow-auto rounded border border-line">
                  <table className="w-full border-collapse text-left text-micro">
                    <thead>
                      <tr className="border-b border-line text-muted-ink">
                        <th className="px-2 py-1">{__t('r555.headers.methodColumn')}</th>
                        <th className="px-2 py-1">{__t('r554.headers.metricRequests')}</th>
                        <th className="px-2 py-1">{__t('r554.headers.metricMismatches')}</th>
                        <th className="px-2 py-1">{__t('r554.headers.metricRate')}</th>
                        <th className="px-2 py-1">{__t('r560.headers.methodTrend')}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {metrics.byMethod.map((entry) => {
                        const trend = (entry.trend ?? []).slice(-12)
                        const maxRequests = Math.max(1, ...trend.map((bucket) => bucket.requests))
                        const chartWidth = 72
                        const chartHeight = 20
                        return (
                          <tr key={entry.method} className="border-b border-line/60" data-header-method-row={entry.method}>
                            <td className="break-all px-2 py-1 font-mono text-ink">{entry.method}</td>
                            <td className="px-2 py-1 font-mono text-ink">{entry.requests}</td>
                            <td className="px-2 py-1 font-mono text-ink">{entry.mismatches}</td>
                            <td className="px-2 py-1 font-mono text-ink">{entry.mismatchRatePct}%</td>
                            <td className="px-2 py-1">
                              <svg
                                data-method-trend={entry.method}
                                width={chartWidth}
                                height={chartHeight}
                                viewBox={`0 0 ${chartWidth} ${chartHeight}`}
                                role="img"
                                aria-label={`${entry.method} trend`}
                              >
                                {trend.length === 0 ? (
                                  <line
                                    data-method-trend-bucket="empty"
                                    x1={1}
                                    x2={chartWidth - 1}
                                    y1={chartHeight - 1}
                                    y2={chartHeight - 1}
                                    strokeWidth={1}
                                    className="stroke-line"
                                  />
                                ) : (
                                  trend.map((bucket, index) => {
                                    const barWidth = Math.max(1, chartWidth / trend.length - 1)
                                    const barHeight = Math.max(1, Math.round((bucket.requests / maxRequests) * (chartHeight - 2)))
                                    return (
                                      <rect
                                        key={bucket.bucketStart}
                                        data-method-trend-bucket={bucket.bucketStart}
                                        data-requests={bucket.requests}
                                        data-mismatches={bucket.mismatches}
                                        x={(index * chartWidth) / trend.length}
                                        y={chartHeight - barHeight}
                                        width={barWidth}
                                        height={barHeight}
                                        className={bucket.mismatches > 0 ? 'fill-danger' : 'fill-accent'}
                                      />
                                    )
                                  })
                                )}
                              </svg>
                            </td>
                          </tr>
                        )
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
            {metrics.trend && metrics.trend.length > 0 && (() => {
              const buckets = metrics.trend!.slice(-12)
              const maxRequests = Math.max(1, ...buckets.map((bucket) => bucket.requests))
              const barWidth = Math.max(4, 240 / Math.max(1, buckets.length) - 4)
              return (
              <div className="space-y-1" data-header-trend>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h4 className="font-semibold text-ink">{__t('r555.headers.trendTitle')}</h4>
                  <label className="inline-flex items-center gap-1.5 text-micro text-muted-ink">
                    {__t('r557.headers.histogramRange')}
                    <select
                      data-header-histogram-range
                      value={trendRange}
                      onChange={(event) => setTrendRange(event.target.value)}
                      className="rounded border border-line bg-canvas px-1.5 py-0.5 text-micro text-ink"
                    >
                      <option value="15">{__t('r557.headers.range15')}</option>
                      <option value="60">{__t('r557.headers.range60')}</option>
                      <option value="240">{__t('r557.headers.range240')}</option>
                    </select>
                  </label>
                </div>
                <svg
                  data-header-trend-histogram
                  width="100%"
                  height={52}
                  viewBox="0 0 240 52"
                  role="img"
                  aria-label={__t('r555.headers.trendTitle')}
                >
                  {buckets.map((bucket, index) => {
                    const barHeight = Math.max(2, Math.round((bucket.requests / maxRequests) * 40))
                    const x = index * (barWidth + 4) + 2
                    return (
                      <rect
                        key={bucket.bucketStart}
                        data-histogram-bar={bucket.bucketStart}
                        data-requests={bucket.requests}
                        data-mismatches={bucket.mismatches}
                        x={x}
                        y={50 - barHeight}
                        width={barWidth}
                        height={barHeight}
                        className={bucket.mismatches > 0 ? 'fill-accent' : 'fill-muted-ink'}
                        opacity={bucket.mismatches > 0 ? 0.9 : 0.45}
                      />
                    )
                  })}
                </svg>
                <div className="flex flex-wrap gap-1">
                  {metrics.trend.slice(-12).map((bucket) => (
                    <span
                      key={bucket.bucketStart}
                      data-header-trend-bucket={bucket.bucketStart}
                      className="rounded border border-line bg-canvas/60 px-1.5 py-0.5 font-mono text-micro text-muted-ink"
                    >
                      {bucket.bucketStart.slice(11, 16)} · {bucket.requests}/{bucket.mismatches}
                    </span>
                  ))}
                </div>
              </div>
              )
            })()}
            {metrics.clients.length === 0 ? (
              <p className="text-muted-ink">{__t('r554.headers.clientsEmpty')}</p>
            ) : (
              <div className="max-h-48 overflow-auto rounded border border-line">
                <table className="w-full border-collapse text-left text-micro">
                  <thead>
                    <tr className="border-b border-line text-muted-ink">
                      <th className="px-2 py-1">{__t('r554.headers.clientColumn')}</th>
                      <th className="px-2 py-1">{__t('r554.headers.metricRequests')}</th>
                      <th className="px-2 py-1">{__t('r554.headers.metricHeaderless')}</th>
                      <th className="px-2 py-1">{__t('r554.headers.metricMismatches')}</th>
                      <th className="px-2 py-1">{__t('r554.headers.metricRate')}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {metrics.clients.map((client) => (
                      <tr key={client.client} className="border-b border-line/60" data-header-client-row={client.client}>
                        <td className="break-all px-2 py-1 font-mono text-ink">{client.client}</td>
                        <td className="px-2 py-1 font-mono text-ink">{client.requests}</td>
                        <td className="px-2 py-1 font-mono text-ink">{client.headerless}</td>
                        <td className="px-2 py-1 font-mono text-ink">{client.mismatches}</td>
                        <td className="px-2 py-1 font-mono text-ink">{client.mismatchRatePct}%</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </>
        )}
      </div>
    </section>
  )
}
