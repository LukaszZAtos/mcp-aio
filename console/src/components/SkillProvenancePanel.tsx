import { CheckCircle2, KeyRound, Plus, RefreshCw, ShieldCheck, ShieldOff, Trash2 } from 'lucide-react'
import { type FormEvent, useCallback, useEffect, useState } from 'react'

import { apiRequest } from '../lib/api'
import { __t } from '../lib/i18n'

interface TrustedSkillKeyRecord {
  keyId: string
  label: string
  publicKeyPem: string
  addedBy: string
  addedAt: string
  revokedAt: string | null
}

interface SkillPinRecord {
  slug: string
  version: string
  publisher: string
  keyId: string
  digestSha256: string
  sourceUrl: string | null
  pinnedAt: string
  pinnedBy: string
}

interface SkillDriftEntry {
  slug: string
  pinnedDigestSha256: string
  currentDigestSha256: string | null
  pinnedVersion: string
  currentVersion: string | null
  publisher: string
  keyId: string
  status: 'verified' | 'drifted' | 'missing'
}

interface ProvenanceResponse {
  ok: boolean
  trustedKeys: TrustedSkillKeyRecord[]
  pins: SkillPinRecord[]
  drift: {
    checked: number
    verifiedCount: number
    driftedCount: number
    missingCount: number
    entries: SkillDriftEntry[]
  }
}

interface SkillProvenancePanelProps {
  refreshSignal?: number
}

export default function SkillProvenancePanel({ refreshSignal = 0 }: SkillProvenancePanelProps) {
  const [data, setData] = useState<ProvenanceResponse | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [feedback, setFeedback] = useState<string | null>(null)

  const [label, setLabel] = useState('')
  const [publicKeyPem, setPublicKeyPem] = useState('')
  const [adding, setAdding] = useState(false)
  const [revokingId, setRevokingId] = useState<string | null>(null)

  const loadData = useCallback(async () => {
    setLoading(true)
    try {
      const res = await apiRequest<ProvenanceResponse>('/api/skills/provenance')
      setData(res)
      setError(null)
    } catch (err) {
      setError(err instanceof Error ? err.message : __t('wave19.prov.errorLoad'))
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    void loadData()
  }, [loadData, refreshSignal])

  async function handleAddKey(e: FormEvent) {
    e.preventDefault()
    if (!label.trim() || !publicKeyPem.trim()) return
    setAdding(true)
    setError(null)
    setFeedback(null)
    try {
      const res = await apiRequest<{ ok: boolean; key: TrustedSkillKeyRecord }>('/api/skills/provenance/keys', {
        method: 'POST',
        body: { label: label.trim(), publicKeyPem: publicKeyPem.trim() },
      })
      setLabel('')
      setPublicKeyPem('')
      setFeedback(__t('wave19.prov.keyAdded', { 0: res.key.keyId }))
      await loadData()
    } catch (err) {
      setError(err instanceof Error ? err.message : __t('wave19.prov.errorAddKey'))
    } finally {
      setAdding(false)
    }
  }

  async function handleRevoke(keyId: string) {
    setRevokingId(keyId)
    setError(null)
    setFeedback(null)
    try {
      await apiRequest(`/api/skills/provenance/keys/${encodeURIComponent(keyId)}`, { method: 'DELETE' })
      setFeedback(__t('wave19.prov.keyRevoked', { 0: keyId }))
      await loadData()
    } catch (err) {
      setError(err instanceof Error ? err.message : __t('wave19.prov.errorRevoke'))
    } finally {
      setRevokingId(null)
    }
  }

  const activeKeys = (data?.trustedKeys ?? []).filter((k) => !k.revokedAt).length

  return (
    <section className="bg-surface border border-line rounded-lg p-5 space-y-4 min-w-0">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line pb-3">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <ShieldCheck className="w-4 h-4 text-accent shrink-0" />
            <h2 className="text-sm font-semibold text-ink">{__t('wave19.prov.title')}</h2>
          </div>
          <p className="text-xs text-muted-ink mt-0.5">{__t('wave19.prov.subtitle')}</p>
        </div>
        <button
          type="button"
          onClick={() => void loadData()}
          disabled={loading}
          className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs rounded-md border border-line bg-raised text-ink hover:bg-surface disabled:opacity-50 cursor-pointer"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          <span>{__t('wave19.prov.refresh')}</span>
        </button>
      </div>

      {error && <div className="rounded-md border border-danger/50 bg-danger/10 p-2.5 text-xs text-ink break-words">{error}</div>}
      {feedback && <div className="rounded-md border border-ok/50 bg-ok/10 p-2.5 text-xs text-ink break-words">{feedback}</div>}

      <div className="grid grid-cols-2 md:grid-cols-4 gap-3 text-xs font-mono tabular-nums">
        <div className="rounded-md border border-line bg-canvas/50 p-3">
          <p className="text-muted-ink">{__t('wave19.prov.kpiKeys')}</p>
          <p className="text-base font-semibold text-ink mt-0.5">{activeKeys}</p>
        </div>
        <div className="rounded-md border border-line bg-canvas/50 p-3">
          <p className="text-muted-ink">{__t('wave19.prov.kpiPins')}</p>
          <p className="text-base font-semibold text-ink mt-0.5">{data?.pins.length ?? 0}</p>
        </div>
        <div className="rounded-md border border-line bg-canvas/50 p-3">
          <p className="text-muted-ink">{__t('wave19.prov.kpiVerified')}</p>
          <p className="text-base font-semibold text-ok mt-0.5">{data?.drift.verifiedCount ?? 0}</p>
        </div>
        <div className="rounded-md border border-line bg-canvas/50 p-3">
          <p className="text-muted-ink">{__t('wave19.prov.kpiDrifted')}</p>
          <p className={`text-base font-semibold mt-0.5 ${(data?.drift.driftedCount ?? 0) > 0 ? 'text-danger' : 'text-ink'}`}>
            {data?.drift.driftedCount ?? 0}
          </p>
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {/* Add trusted key */}
        <form onSubmit={handleAddKey} className="space-y-2.5 rounded-md border border-line bg-canvas/40 p-3.5 min-w-0">
          <div className="flex items-center gap-1.5 text-xs font-semibold text-ink">
            <KeyRound className="w-3.5 h-3.5 text-muted-ink shrink-0" />
            <span>{__t('wave19.prov.addKeyTitle')}</span>
          </div>
          <label className="block space-y-1">
            <span className="text-xs text-muted-ink">{__t('wave19.prov.labelField')}</span>
            <input
              type="text"
              value={label}
              onChange={(e) => setLabel(e.target.value)}
              placeholder={__t('wave19.prov.labelPlaceholder')}
              className="w-full rounded border border-line bg-canvas px-2.5 py-1.5 text-xs font-mono text-ink"
            />
          </label>
          <label className="block space-y-1">
            <span className="text-xs text-muted-ink">{__t('wave19.prov.pemField')}</span>
            <textarea
              rows={3}
              value={publicKeyPem}
              onChange={(e) => setPublicKeyPem(e.target.value)}
              placeholder="-----BEGIN PUBLIC KEY-----"
              className="w-full rounded border border-line bg-canvas px-2.5 py-1.5 text-xs font-mono text-ink"
            />
          </label>
          <button
            type="submit"
            disabled={adding || !label.trim() || !publicKeyPem.trim()}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md bg-accent text-on-accent disabled:opacity-50 cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>{adding ? __t('wave19.prov.adding') : __t('wave19.prov.addKeyBtn')}</span>
          </button>
        </form>

        {/* Trusted keyring */}
        <div className="space-y-2 min-w-0">
          <h3 className="text-xs font-semibold text-ink">{__t('wave19.prov.keysListTitle')}</h3>
          {!data || data.trustedKeys.length === 0 ? (
            <p className="text-xs text-muted-ink">{__t('wave19.prov.keysEmpty')}</p>
          ) : (
            <div className="divide-y divide-line border border-line rounded-md">
              {data.trustedKeys.map((k) => (
                <div key={k.keyId} className="p-2.5 flex flex-wrap items-center justify-between gap-2 text-xs min-w-0">
                  <div className="min-w-0 flex-1">
                    <p className="font-mono font-semibold text-ink break-words">{k.label}</p>
                    <p className="font-mono text-muted-ink break-all">
                      {k.keyId} · {k.revokedAt ? __t('wave19.prov.statusRevoked') : __t('wave19.prov.statusActive')}
                    </p>
                  </div>
                  {!k.revokedAt ? (
                    <button
                      type="button"
                      disabled={revokingId === k.keyId}
                      onClick={() => void handleRevoke(k.keyId)}
                      className="inline-flex items-center gap-1 px-2 py-1 rounded border border-line bg-raised text-ink hover:text-danger disabled:opacity-50 cursor-pointer shrink-0"
                    >
                      <Trash2 className="w-3 h-3" />
                      <span>{__t('wave19.prov.revokeBtn')}</span>
                    </button>
                  ) : (
                    <ShieldOff className="w-3.5 h-3.5 text-muted-ink shrink-0" />
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Pinned digests */}
      <div className="space-y-2 border-t border-line pt-3">
        <h3 className="text-xs font-semibold text-ink">{__t('wave19.prov.pinsTitle')}</h3>
        {!data || data.drift.entries.length === 0 ? (
          <p className="text-xs text-muted-ink">{__t('wave19.prov.pinsEmpty')}</p>
        ) : (
          <div className="divide-y divide-line border border-line rounded-md">
            {data.drift.entries.map((entry) => {
              const badgeTone =
                entry.status === 'verified'
                  ? 'border-ok/50 bg-ok/15'
                  : entry.status === 'drifted'
                    ? 'border-danger/50 bg-danger/15'
                    : 'border-warn/50 bg-warn/15'
              return (
                <div key={entry.slug} className="p-2.5 flex flex-wrap items-center justify-between gap-2 text-xs min-w-0">
                  <div className="min-w-0 flex-1">
                    <p className="font-mono font-semibold text-ink flex items-center gap-1.5 break-words">
                      {entry.status === 'verified' && <CheckCircle2 className="w-3.5 h-3.5 text-ok shrink-0" />}
                      <span>{entry.slug}</span>
                      <span className="text-muted-ink">({entry.pinnedVersion})</span>
                    </p>
                    <p className="font-mono text-muted-ink break-all">
                      {entry.publisher} · {entry.keyId} · {entry.pinnedDigestSha256.slice(0, 12)}
                    </p>
                  </div>
                  <span className={`px-2 py-0.5 rounded border font-mono text-xs text-ink shrink-0 ${badgeTone}`}>
                    {entry.status === 'verified'
                      ? __t('wave19.prov.driftVerified')
                      : entry.status === 'drifted'
                        ? __t('wave19.prov.driftChanged')
                        : __t('wave19.prov.driftMissing')}
                  </span>
                </div>
              )
            })}
          </div>
        )}
      </div>
    </section>
  )
}
