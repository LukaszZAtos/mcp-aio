import { RefreshCw, RotateCcw, ShieldAlert, ShieldCheck } from 'lucide-react'
import { type FormEvent, useCallback, useEffect, useState } from 'react'

import { apiRequest } from '../lib/api'
import { __t } from '../lib/i18n'

interface TokenLoopPolicy {
  enabled: boolean
  windowMs: number
  maxIdenticalCallsInWindow: number
  maxConsecutiveErrors: number
  cooldownMs: number
  updatedAt: string
}

interface TokenLoopStatusEntry {
  tokenRef: string
  tripped: boolean
  tripReason: string | null
  trippedUntil: string | null
  cooldownRemainingMs: number
  consecutiveErrors: number
  recentCallCount: number
  policy: TokenLoopPolicy
}

interface LoopGuardSnapshot {
  ok: boolean
  defaultPolicy: TokenLoopPolicy
  trackedTokens: number
  trippedTokens: number
  entries: TokenLoopStatusEntry[]
}

interface TokenOption {
  id: string
  label: string
}

interface TokenLoopGuardPanelProps {
  refreshSignal: number
  tokenOptions: TokenOption[]
}

export default function TokenLoopGuardPanel({ refreshSignal, tokenOptions }: TokenLoopGuardPanelProps) {
  const [data, setData] = useState<LoopGuardSnapshot | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [feedback, setFeedback] = useState<string | null>(null)

  const [targetTokenId, setTargetTokenId] = useState('')
  const [enabled, setEnabled] = useState(true)
  const [maxIdentical, setMaxIdentical] = useState(8)
  const [maxErrors, setMaxErrors] = useState(5)
  const [windowMs, setWindowMs] = useState(60_000)
  const [cooldownMs, setCooldownMs] = useState(60_000)
  const [saving, setSaving] = useState(false)
  const [busyRef, setBusyRef] = useState<string | null>(null)

  const loadSnapshot = useCallback(async () => {
    setLoading(true)
    try {
      const res = await apiRequest<LoopGuardSnapshot>('/api/operator/loop-guard')
      setData(res)
      setError(null)
    } catch (err) {
      setError(err instanceof Error ? err.message : __t('wave17.loop.errorLoad'))
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    void loadSnapshot()
  }, [loadSnapshot, refreshSignal])

  async function handleSavePolicy(e: FormEvent) {
    e.preventDefault()
    const cleanId = targetTokenId.trim()
    if (!cleanId) return
    setSaving(true)
    setError(null)
    setFeedback(null)
    try {
      await apiRequest(`/api/operator/loop-guard/${encodeURIComponent(cleanId)}`, {
        method: 'PUT',
        body: {
          enabled,
          maxIdenticalCallsInWindow: maxIdentical,
          maxConsecutiveErrors: maxErrors,
          windowMs,
          cooldownMs,
        },
      })
      setFeedback(__t('wave17.loop.saved', { 0: cleanId }))
      await loadSnapshot()
    } catch (err) {
      setError(err instanceof Error ? err.message : __t('wave17.loop.errorSave'))
    } finally {
      setSaving(false)
    }
  }

  async function handleReset(tokenRef: string) {
    setBusyRef(tokenRef)
    setError(null)
    setFeedback(null)
    try {
      await apiRequest(`/api/operator/loop-guard/${encodeURIComponent(tokenRef)}/reset`, { method: 'POST' })
      setFeedback(__t('wave17.loop.resetOk', { 0: tokenRef }))
      await loadSnapshot()
    } catch (err) {
      setError(err instanceof Error ? err.message : __t('wave17.loop.errorReset'))
    } finally {
      setBusyRef(null)
    }
  }

  async function handleToggleEnabled(entry: TokenLoopStatusEntry) {
    setBusyRef(entry.tokenRef)
    setError(null)
    setFeedback(null)
    try {
      await apiRequest(`/api/operator/loop-guard/${encodeURIComponent(entry.tokenRef)}`, {
        method: 'PUT',
        body: { enabled: !entry.policy.enabled },
      })
      setFeedback(__t('wave17.loop.saved', { 0: entry.tokenRef }))
      await loadSnapshot()
    } catch (err) {
      setError(err instanceof Error ? err.message : __t('wave17.loop.errorSave'))
    } finally {
      setBusyRef(null)
    }
  }

  return (
    <section className="bg-surface border border-line rounded-lg p-5 space-y-4 min-w-0">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <ShieldAlert className="w-4 h-4 text-accent shrink-0" />
            <h2 className="text-sm font-semibold text-ink">{__t('wave17.loop.title')}</h2>
          </div>
          <p className="text-xs text-muted-ink mt-0.5">{__t('wave17.loop.subtitle')}</p>
        </div>
        <button
          type="button"
          onClick={() => void loadSnapshot()}
          disabled={loading}
          className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs rounded-md border border-line bg-raised text-ink hover:bg-surface disabled:opacity-50 cursor-pointer"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          <span>{__t('wave17.loop.refresh')}</span>
        </button>
      </div>

      {error && <div className="rounded-md border border-danger/50 bg-danger/10 p-2.5 text-xs text-ink">{error}</div>}
      {feedback && <div className="rounded-md border border-ok/50 bg-ok/10 p-2.5 text-xs text-ink">{feedback}</div>}

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs font-mono tabular-nums">
        <div className="rounded-md border border-line bg-canvas/50 p-3">
          <p className="text-muted-ink">{__t('wave17.loop.tracked')}</p>
          <p className="text-base font-semibold text-ink mt-0.5">{data?.trackedTokens ?? 0}</p>
        </div>
        <div className="rounded-md border border-line bg-canvas/50 p-3">
          <p className="text-muted-ink">{__t('wave17.loop.tripped')}</p>
          <p className={`text-base font-semibold mt-0.5 ${(data?.trippedTokens ?? 0) > 0 ? 'text-danger' : 'text-ok'}`}>
            {data?.trippedTokens ?? 0}
          </p>
        </div>
        <div className="rounded-md border border-line bg-canvas/50 p-3">
          <p className="text-muted-ink">{__t('wave17.loop.defaults')}</p>
          <p className="text-xs font-semibold text-ink mt-1">
            {data
              ? __t('wave17.loop.defaultsFmt', {
                  0: data.defaultPolicy.maxIdenticalCallsInWindow,
                  1: data.defaultPolicy.maxConsecutiveErrors,
                  2: Math.round(data.defaultPolicy.windowMs / 1000),
                  3: Math.round(data.defaultPolicy.cooldownMs / 1000),
                })
              : '—'}
          </p>
        </div>
      </div>

      {/* Configure token policy form */}
      <form onSubmit={handleSavePolicy} className="rounded-md border border-line bg-canvas/40 p-3.5 space-y-3">
        <h3 className="text-xs font-semibold text-ink">{__t('wave17.loop.formTitle')}</h3>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          <label className="block space-y-1 min-w-0">
            <span className="text-xs text-muted-ink">{__t('wave17.loop.tokenLabel')}</span>
            <input
              type="text"
              list="wave17-loop-token-options"
              value={targetTokenId}
              onChange={(e) => setTargetTokenId(e.target.value)}
              placeholder={__t('wave17.loop.tokenPlaceholder')}
              className="w-full rounded border border-line bg-canvas px-2.5 py-1.5 text-xs font-mono text-ink"
            />
            <datalist id="wave17-loop-token-options">
              {tokenOptions.map((tok) => (
                <option key={tok.id} value={tok.id}>
                  {tok.label}
                </option>
              ))}
            </datalist>
          </label>
          <div className="flex items-end pb-1">
            <label className="inline-flex items-center gap-2 text-xs text-ink cursor-pointer">
              <input type="checkbox" checked={enabled} onChange={(e) => setEnabled(e.target.checked)} />
              <span>{__t('wave17.loop.enabledLabel')}</span>
            </label>
          </div>
        </div>

        <div className="grid grid-cols-2 md:grid-cols-4 gap-2.5">
          <label className="block space-y-1">
            <span className="text-xs text-muted-ink">{__t('wave17.loop.maxIdentical')}</span>
            <input
              type="number"
              min={1}
              max={500}
              value={maxIdentical}
              onChange={(e) => setMaxIdentical(Number(e.target.value) || 1)}
              className="w-full rounded border border-line bg-canvas px-2 py-1 text-xs font-mono text-ink"
            />
          </label>
          <label className="block space-y-1">
            <span className="text-xs text-muted-ink">{__t('wave17.loop.maxErrors')}</span>
            <input
              type="number"
              min={1}
              max={200}
              value={maxErrors}
              onChange={(e) => setMaxErrors(Number(e.target.value) || 1)}
              className="w-full rounded border border-line bg-canvas px-2 py-1 text-xs font-mono text-ink"
            />
          </label>
          <label className="block space-y-1">
            <span className="text-xs text-muted-ink">{__t('wave17.loop.windowMs')}</span>
            <input
              type="number"
              min={1000}
              max={3_600_000}
              step={1000}
              value={windowMs}
              onChange={(e) => setWindowMs(Number(e.target.value) || 1000)}
              className="w-full rounded border border-line bg-canvas px-2 py-1 text-xs font-mono text-ink"
            />
          </label>
          <label className="block space-y-1">
            <span className="text-xs text-muted-ink">{__t('wave17.loop.cooldownMs')}</span>
            <input
              type="number"
              min={1000}
              max={3_600_000}
              step={1000}
              value={cooldownMs}
              onChange={(e) => setCooldownMs(Number(e.target.value) || 1000)}
              className="w-full rounded border border-line bg-canvas px-2 py-1 text-xs font-mono text-ink"
            />
          </label>
        </div>

        <button
          type="submit"
          disabled={saving || !targetTokenId.trim()}
          className="px-3 py-1.5 text-xs font-medium rounded-md bg-accent text-on-accent disabled:opacity-50 cursor-pointer"
        >
          {saving ? __t('wave17.loop.saving') : __t('wave17.loop.saveBtn')}
        </button>
      </form>

      {/* Active entries */}
      {!data || data.entries.length === 0 ? (
        <p className="text-xs text-muted-ink">{__t('wave17.loop.empty')}</p>
      ) : (
        <div className="divide-y divide-line border border-line rounded-md">
          {data.entries.map((entry) => (
            <div
              key={entry.tokenRef}
              className="p-3 flex flex-wrap items-center justify-between gap-3 text-xs min-w-0"
            >
              <div className="min-w-0 flex-1 space-y-0.5">
                <div className="flex flex-wrap items-center gap-2">
                  {entry.tripped ? (
                    <ShieldAlert className="w-3.5 h-3.5 text-danger shrink-0" />
                  ) : (
                    <ShieldCheck className="w-3.5 h-3.5 text-ok shrink-0" />
                  )}
                  <span className="font-mono font-semibold text-ink break-all">{entry.tokenRef}</span>
                  <span
                    className={`px-1.5 py-0.5 rounded border font-mono text-xs ${
                      entry.tripped
                        ? 'border-danger/50 bg-danger/15 text-ink'
                        : entry.policy.enabled
                          ? 'border-ok/50 bg-ok/15 text-ink'
                          : 'border-line bg-raised text-muted-ink'
                    }`}
                  >
                    {entry.tripped
                      ? __t('wave17.loop.statusTripped')
                      : entry.policy.enabled
                        ? __t('wave17.loop.statusActive')
                        : __t('wave17.loop.statusDisabled')}
                  </span>
                </div>
                <p className="font-mono text-muted-ink tabular-nums break-words">
                  {__t('wave17.loop.entryMeta', {
                    0: entry.recentCallCount,
                    1: entry.consecutiveErrors,
                    2: entry.policy.maxIdenticalCallsInWindow,
                    3: entry.policy.maxConsecutiveErrors,
                  })}
                  {entry.tripped && entry.tripReason ? ` · ${entry.tripReason}` : ''}
                  {entry.cooldownRemainingMs > 0 ? ` · ${Math.ceil(entry.cooldownRemainingMs / 1000)}s` : ''}
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <button
                  type="button"
                  disabled={busyRef === entry.tokenRef}
                  onClick={() => void handleToggleEnabled(entry)}
                  className="px-2.5 py-1 rounded border border-line bg-raised text-ink hover:bg-surface disabled:opacity-50 cursor-pointer"
                >
                  {entry.policy.enabled ? __t('wave17.loop.disableBtn') : __t('wave17.loop.enableBtn')}
                </button>
                <button
                  type="button"
                  disabled={busyRef === entry.tokenRef}
                  onClick={() => void handleReset(entry.tokenRef)}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-line bg-raised text-ink hover:bg-surface disabled:opacity-50 cursor-pointer"
                >
                  <RotateCcw className="w-3 h-3" />
                  <span>{__t('wave17.loop.resetBtn')}</span>
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
    </section>
  )
}
