import { RefreshCw, ShieldCheck } from 'lucide-react'
import { useCallback, useEffect, useState } from 'react'

import { apiRequest, formatTimestamp } from '../lib/api'
import { __t } from '../lib/i18n'

interface HeaderMismatchConfig {
  ok: boolean
  mode: 'error' | 'log-only'
  effectiveMode: 'error' | 'log-only'
  envOverride: 'error' | 'log-only' | null
  allowedModes: Array<'error' | 'log-only'>
  updatedAt: string | null
  updatedBy: string | null
}

export default function HeaderMismatchSettingsPanel({ refreshSignal }: { refreshSignal?: number }) {
  const [config, setConfig] = useState<HeaderMismatchConfig | null>(null)
  const [loading, setLoading] = useState(false)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [feedback, setFeedback] = useState<string | null>(null)

  const load = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      setConfig(await apiRequest<HeaderMismatchConfig>('/api/mcp/headers/config'))
    } catch (err) {
      setError(err instanceof Error ? err.message : __t('r553.headers.errorLoad'))
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    void load()
  }, [load, refreshSignal])

  async function changeMode(mode: 'error' | 'log-only') {
    setSaving(true)
    setError(null)
    setFeedback(null)
    try {
      const updated = await apiRequest<HeaderMismatchConfig>('/api/mcp/headers/config', {
        method: 'PUT',
        body: JSON.stringify({ mode }),
      })
      setConfig(updated)
      setFeedback(__t('r553.headers.saved', { 0: mode }))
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

      {config?.envOverride && (
        <p className="rounded border border-warn/50 bg-warn/10 p-2 text-xs text-ink" data-header-mismatch-env-override>
          {__t('r553.headers.envOverride', { 0: config.envOverride })}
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
    </section>
  )
}
