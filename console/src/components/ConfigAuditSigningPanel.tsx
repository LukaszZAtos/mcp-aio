import { KeyRound, RefreshCw } from 'lucide-react'
import { useCallback, useEffect, useState } from 'react'

import { apiRequest, formatTimestamp } from '../lib/api'
import { __t } from '../lib/i18n'

interface SigningMetadata {
  ok: boolean
  activeKeyId: string | null
  keyIds: string[]
  transitionUntil: string | null
  transitionActive: boolean
  source: 'env' | 'store' | 'none'
  generatedSecret?: string
}

export default function ConfigAuditSigningPanel({ refreshSignal }: { refreshSignal?: number }) {
  const [meta, setMeta] = useState<SigningMetadata | null>(null)
  const [newKeyId, setNewKeyId] = useState('')
  const [newSecret, setNewSecret] = useState('')
  const [transitionInput, setTransitionInput] = useState('')
  const [loading, setLoading] = useState(false)
  const [rotating, setRotating] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [feedback, setFeedback] = useState<string | null>(null)

  const load = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      setMeta(await apiRequest<SigningMetadata>('/api/config-audit/signing-keys'))
    } catch (err) {
      setError(err instanceof Error ? err.message : __t('r554.signing.errorLoad'))
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    void load()
  }, [load, refreshSignal])

  async function rotate() {
    setRotating(true)
    setError(null)
    setFeedback(null)
    try {
      let transitionUntil: string | null = null
      if (transitionInput.trim()) {
        const ms = Date.parse(transitionInput)
        if (!Number.isFinite(ms)) {
          setError(__t('r554.signing.invalidTransition'))
          return
        }
        transitionUntil = new Date(ms).toISOString()
      }
      const result = await apiRequest<SigningMetadata>('/api/config-audit/rotate-key', {
        method: 'POST',
        body: JSON.stringify({
          newKeyId: newKeyId.trim(),
          ...(newSecret.trim() ? { newSecret: newSecret.trim() } : {}),
          transitionUntil,
        }),
      })
      setFeedback(__t('r554.signing.rotated', { 0: result.activeKeyId ?? '' }))
      setNewKeyId('')
      setNewSecret('')
      setTransitionInput('')
      await load()
      if (result.generatedSecret) {
        setMeta((current) => (current ? { ...current, generatedSecret: result.generatedSecret } : result))
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : __t('r554.signing.errorRotate'))
    } finally {
      setRotating(false)
    }
  }

  return (
    <section
      className="space-y-3 rounded-lg border border-line bg-surface p-5"
      aria-labelledby="config-audit-signing-title"
      data-signing-panel
    >
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <KeyRound className="h-4 w-4 shrink-0 text-accent" />
            <h2 id="config-audit-signing-title" className="text-sm font-semibold text-ink">
              {__t('r554.signing.title')}
            </h2>
          </div>
          <p className="mt-0.5 text-xs text-muted-ink">{__t('r554.signing.subtitle')}</p>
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
        <p className="rounded-md border border-danger/50 bg-danger/10 p-2.5 text-xs text-ink" role="alert">
          {error}
        </p>
      )}
      {feedback && (
        <p className="rounded-md border border-ok/50 bg-ok/10 p-2.5 text-xs text-ink" role="status" data-signing-feedback>
          {feedback}
        </p>
      )}

      <div className="grid grid-cols-1 gap-2 text-xs sm:grid-cols-3">
        <div className="rounded border border-line bg-canvas/60 p-2">
          <p className="text-micro text-muted-ink">{__t('r554.signing.activeKey')}</p>
          <p className="font-mono text-ink" data-signing-active-key={meta?.activeKeyId ?? ''}>
            {meta?.activeKeyId ?? __t('r554.signing.noKey')}
          </p>
        </div>
        <div className="rounded border border-line bg-canvas/60 p-2">
          <p className="text-micro text-muted-ink">{__t('r554.signing.keyHistory')}</p>
          <p className="break-words font-mono text-ink" data-signing-key-ids>
            {meta?.keyIds?.length ? meta.keyIds.join(', ') : '-'}
          </p>
        </div>
        <div className="rounded border border-line bg-canvas/60 p-2">
          <p className="text-micro text-muted-ink">{__t('r554.signing.transition')}</p>
          <p className="break-words font-mono text-ink" data-signing-transition={meta?.transitionActive ? 'active' : 'none'}>
            {meta?.transitionUntil
              ? `${formatTimestamp(meta.transitionUntil)} (${meta.transitionActive ? __t('r554.signing.transitionActive') : __t('r554.signing.transitionExpired')})`
              : __t('r554.signing.transitionNone')}
          </p>
        </div>
      </div>
      {meta?.source === 'env' && (
        <p className="rounded border border-warn/50 bg-warn/10 p-2 text-xs text-ink">{__t('r554.signing.envManaged')}</p>
      )}
      {meta?.generatedSecret && (
        <p className="break-all rounded border border-warn/60 bg-warn/10 p-2 font-mono text-xs text-ink" data-signing-generated-secret>
          {__t('r554.signing.generatedSecret', { 0: meta.generatedSecret })}
        </p>
      )}

      <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
        <label className="block space-y-1 text-xs">
          <span className="text-muted-ink">{__t('r554.signing.newKeyId')}</span>
          <input
            type="text"
            data-signing-new-key-id
            className="w-full rounded border border-line bg-canvas px-2 py-1.5 font-mono text-ink"
            value={newKeyId}
            onChange={(event) => setNewKeyId(event.target.value)}
            placeholder="k2"
            disabled={rotating}
          />
        </label>
        <label className="block space-y-1 text-xs">
          <span className="text-muted-ink">{__t('r554.signing.newSecret')}</span>
          <input
            type="password"
            data-signing-new-secret
            className="w-full rounded border border-line bg-canvas px-2 py-1.5 font-mono text-ink"
            value={newSecret}
            onChange={(event) => setNewSecret(event.target.value)}
            placeholder={__t('r554.signing.newSecretPlaceholder')}
            disabled={rotating}
          />
        </label>
        <label className="block space-y-1 text-xs">
          <span className="text-muted-ink">{__t('r554.signing.transitionUntil')}</span>
          <input
            type="datetime-local"
            data-signing-transition-until
            className="w-full rounded border border-line bg-canvas px-2 py-1.5 font-mono text-ink"
            value={transitionInput}
            onChange={(event) => setTransitionInput(event.target.value)}
            disabled={rotating}
          />
        </label>
      </div>
      <p className="text-micro text-muted-ink">{__t('r554.signing.auditHint')}</p>
      <button
        type="button"
        data-signing-rotate
        disabled={rotating || !newKeyId.trim()}
        onClick={() => void rotate()}
        className="inline-flex items-center gap-1.5 rounded bg-accent px-2.5 py-1.5 text-xs text-on-accent disabled:opacity-50 cursor-pointer"
      >
        <KeyRound className="h-3.5 w-3.5" />
        {rotating ? __t('r554.signing.rotating') : __t('r554.signing.rotate')}
      </button>
    </section>
  )
}
