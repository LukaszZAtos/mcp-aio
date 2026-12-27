import { Download, Eye, History, Plus, RefreshCw, ShieldAlert, ShieldCheck, Store, Trash2 } from 'lucide-react'
import { useCallback, useEffect, useState } from 'react'

import { __t } from '../lib/i18n'
import { apiRequest } from '../lib/api'

interface MarketplaceVersion {
  version: string
  createdAt: string | null
  digest: string | null
  chars: number | null
  notes: string | null
}

interface MarketplaceSignature {
  signed: boolean
  status: 'verified' | 'drifted' | 'missing' | 'unsigned'
  keyId: string | null
  publisher: string | null
  pinnedVersion: string | null
  currentVersion: string | null
}

interface MarketplaceScore {
  total: number
  max: number
  grade: string
  breakdown: Record<string, number>
}

interface MarketplaceEntry {
  id: string
  slug: string
  name: string
  description: string
  version: string
  source: { kind: 'installed' | 'template' | 'local' | 'repo' | 'url'; id: string; label: string; url: string | null }
  sourceUrl: string | null
  installed: boolean
  installable: boolean
  uninstallable: boolean
  signature: MarketplaceSignature
  score: MarketplaceScore
  versions: MarketplaceVersion[]
  files: string[]
  preview: string
  instructionsLength: number
  instructions?: string
}

interface MarketplaceSourceSummary {
  id: string
  kind: 'repo' | 'local' | 'url' | 'mcp'
  label: string
  target: string
  builtin: boolean
  lastSyncAt: string | null
  lastError: string | null
  entryCount: number
}

interface MarketplaceResponse {
  ok: boolean
  entries: MarketplaceEntry[]
  sources: MarketplaceSourceSummary[]
  counts: {
    total: number
    installed: number
    templates: number
    local: number
    repo: number
    url: number
    signed: number
  }
  scoreMax: number
}

function sourceLabel(kind: MarketplaceEntry['source']['kind']): string {
  switch (kind) {
    case 'installed':
      return __t('r549.market.sourceInstalled')
    case 'template':
      return __t('r549.market.sourceTemplate')
    case 'local':
      return __t('r549.market.sourceLocal')
    case 'repo':
      return __t('r549.market.sourceRepo')
    case 'url':
      return __t('r549.market.sourceUrl')
  }
}

function signatureLabel(status: MarketplaceSignature['status']): string {
  switch (status) {
    case 'verified':
      return __t('r549.market.signedVerified')
    case 'drifted':
      return __t('r549.market.signedDrifted')
    case 'missing':
      return __t('r549.market.signedMissing')
    default:
      return __t('r549.market.signedUnsigned')
  }
}

export default function SkillMarketplacePanel({ refreshSignal }: { refreshSignal?: number }) {
  const [data, setData] = useState<MarketplaceResponse | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [feedback, setFeedback] = useState<string | null>(null)
  const [busyId, setBusyId] = useState<string | null>(null)
  const [detail, setDetail] = useState<MarketplaceEntry | null>(null)
  const [expandedId, setExpandedId] = useState<string | null>(null)
  const [showHistoryId, setShowHistoryId] = useState<string | null>(null)
  const [sourceKind, setSourceKind] = useState('github')
  const [sourceLabelValue, setSourceLabelValue] = useState('')
  const [sourceTarget, setSourceTarget] = useState('')
  const [addingSource, setAddingSource] = useState(false)

  const loadData = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const res = await apiRequest<MarketplaceResponse>('/api/skills/marketplace')
      setData(res)
    } catch (err) {
      setError(err instanceof Error ? err.message : __t('r549.market.errorLoad'))
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    void loadData()
  }, [loadData, refreshSignal])

  async function openDetail(id: string) {
    setError(null)
    try {
      const res = await apiRequest<{ ok: boolean; entry: MarketplaceEntry }>(
        `/api/skills/marketplace/entry/${encodeURIComponent(id)}`,
      )
      setDetail(res.entry)
    } catch (err) {
      setError(err instanceof Error ? err.message : __t('r549.market.errorLoad'))
    }
  }

  async function handleInstall(entry: MarketplaceEntry) {
    setBusyId(entry.id)
    setError(null)
    setFeedback(null)
    try {
      await apiRequest('/api/skills/marketplace/install', {
        method: 'POST',
        body: JSON.stringify({ id: entry.id }),
      })
      setFeedback(__t('r549.market.feedbackInstalled', { 0: entry.name }))
      await loadData()
    } catch (err) {
      setError(err instanceof Error ? err.message : __t('r549.market.errorInstall'))
    } finally {
      setBusyId(null)
    }
  }

  async function handleUninstall(entry: MarketplaceEntry) {
    setBusyId(entry.id)
    setError(null)
    setFeedback(null)
    try {
      await apiRequest('/api/skills/marketplace/uninstall', {
        method: 'POST',
        body: JSON.stringify({ slug: entry.slug }),
      })
      setFeedback(__t('r549.market.feedbackUninstalled', { 0: entry.slug }))
      await loadData()
    } catch (err) {
      setError(err instanceof Error ? err.message : __t('r549.market.errorUninstall'))
    } finally {
      setBusyId(null)
    }
  }

  async function handleAddSource() {
    setAddingSource(true)
    setError(null)
    setFeedback(null)
    try {
      await apiRequest('/api/skills/marketplace/sources', {
        method: 'POST',
        body: JSON.stringify({ kind: sourceKind, label: sourceLabelValue.trim(), target: sourceTarget.trim() }),
      })
      setSourceLabelValue('')
      setSourceTarget('')
      setFeedback(__t('r549.market.sourceAdded'))
      await loadData()
    } catch (err) {
      setError(err instanceof Error ? err.message : __t('r549.market.errorSource'))
    } finally {
      setAddingSource(false)
    }
  }

  async function handleRemoveSource(source: MarketplaceSourceSummary) {
    setError(null)
    setFeedback(null)
    try {
      await apiRequest(`/api/skills/marketplace/sources/${encodeURIComponent(source.id)}`, { method: 'DELETE' })
      setFeedback(__t('r549.market.sourceRemoved'))
      await loadData()
    } catch (err) {
      setError(err instanceof Error ? err.message : __t('r549.market.errorSource'))
    }
  }

  const entries = data?.entries ?? []

  return (
    <section className="bg-surface border border-line rounded-lg p-5 space-y-4 min-w-0">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line pb-3">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <Store className="w-4 h-4 text-accent shrink-0" />
            <h2 className="text-sm font-semibold text-ink">{__t('r549.market.title')}</h2>
          </div>
          <p className="text-xs text-muted-ink mt-0.5">{__t('r549.market.subtitle')}</p>
        </div>
        <button
          type="button"
          onClick={() => void loadData()}
          disabled={loading}
          className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs rounded-md border border-line bg-raised text-ink hover:bg-surface disabled:opacity-50 cursor-pointer"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          <span>{__t('r549.market.refresh')}</span>
        </button>
      </div>

      {error && <div className="rounded-md border border-danger/50 bg-danger/10 p-2.5 text-xs text-ink break-words">{error}</div>}
      {feedback && <div className="rounded-md border border-ok/50 bg-ok/10 p-2.5 text-xs text-ink break-words">{feedback}</div>}

      <div className="grid grid-cols-2 md:grid-cols-4 gap-3 text-xs font-mono tabular-nums">
        <div className="rounded-md border border-line bg-canvas/50 p-3">
          <p className="text-muted-ink">{__t('r549.market.kpiTotal')}</p>
          <p className="text-base font-semibold text-ink mt-0.5">{data?.counts.total ?? 0}</p>
        </div>
        <div className="rounded-md border border-line bg-canvas/50 p-3">
          <p className="text-muted-ink">{__t('r549.market.kpiInstalled')}</p>
          <p className="text-base font-semibold text-ink mt-0.5">{data?.counts.installed ?? 0}</p>
        </div>
        <div className="rounded-md border border-line bg-canvas/50 p-3">
          <p className="text-muted-ink">{__t('r549.market.kpiTemplates')}</p>
          <p className="text-base font-semibold text-ink mt-0.5">{data?.counts.templates ?? 0}</p>
        </div>
        <div className="rounded-md border border-line bg-canvas/50 p-3">
          <p className="text-muted-ink">{__t('r549.market.kpiSigned')}</p>
          <p className="text-base font-semibold text-ok mt-0.5">{data?.counts.signed ?? 0}</p>
        </div>
      </div>

      {detail && (
        <div className="rounded-md border border-accent/40 bg-canvas/50 p-3.5 space-y-2 min-w-0">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-xs font-semibold text-ink break-words">
              {detail.name} · {detail.version}
            </h3>
            <button
              type="button"
              onClick={() => setDetail(null)}
              className="px-2 py-1 text-xs rounded border border-line bg-raised text-ink hover:bg-surface cursor-pointer"
            >
              {__t('r549.market.close')}
            </button>
          </div>
          <p className="text-xs font-mono text-muted-ink break-all">{detail.sourceUrl ?? detail.source.label}</p>
          <p className="text-xs text-muted-ink">
            {__t('r549.market.charsLabel')}: {detail.instructionsLength} · {__t('r549.market.filesLabel')}: {detail.files.join(', ') || '-'}
          </p>
          <pre className="text-xs text-ink bg-canvas border border-line rounded p-2.5 overflow-auto max-h-64 whitespace-pre-wrap break-words">
            {detail.instructions ?? detail.preview}
          </pre>
        </div>
      )}

      <div className="space-y-2 min-w-0">
        <h3 className="text-xs font-semibold text-ink">{__t('r549.market.entriesTitle')}</h3>
        {entries.length === 0 ? (
          <p className="text-xs text-muted-ink">{loading ? __t('r549.market.loading') : __t('r549.market.empty')}</p>
        ) : (
          <div className="divide-y divide-line border border-line rounded-md">
            {entries.map((entry) => {
              const expanded = expandedId === entry.id
              const history = showHistoryId === entry.id
              const busy = busyId === entry.id
              return (
                <div key={entry.id} className="p-3 space-y-2 text-xs min-w-0">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="min-w-0 flex-1">
                      <p className="font-mono font-semibold text-ink break-words flex flex-wrap items-center gap-1.5">
                        <span>{entry.name}</span>
                        <span className="text-muted-ink">({entry.slug}@{entry.version})</span>
                        <span className="px-1.5 py-0.5 rounded border border-line bg-raised font-normal text-muted-ink">
                          {sourceLabel(entry.source.kind)}
                        </span>
                        <span
                          className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded border font-normal ${
                            entry.signature.status === 'verified'
                              ? 'border-ok/50 bg-ok/15 text-ok'
                              : entry.signature.status === 'drifted'
                                ? 'border-danger/50 bg-danger/15 text-danger'
                                : 'border-line bg-raised text-muted-ink'
                          }`}
                        >
                          {entry.signature.signed ? <ShieldCheck className="w-3 h-3" /> : <ShieldAlert className="w-3 h-3" />}
                          {signatureLabel(entry.signature.status)}
                        </span>
                        <span className="px-1.5 py-0.5 rounded border border-accent/40 bg-accent/10 text-ink font-normal tabular-nums">
                          {__t('r549.market.scoreLabel', { 0: String(entry.score.total), 1: String(entry.score.max), 2: entry.score.grade })}
                        </span>
                      </p>
                      <p className="text-muted-ink mt-1 break-words">{entry.description || __t('r549.market.noDescription')}</p>
                      <p className="font-mono text-muted-ink mt-0.5 break-all">
                        {entry.source.label}
                        {entry.sourceUrl ? ` · ${entry.sourceUrl}` : ''}
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => {
                          if (expanded) setExpandedId(null)
                          else {
                            setExpandedId(entry.id)
                            void openDetail(entry.id)
                          }
                        }}
                        className="inline-flex items-center gap-1 px-2 py-1 rounded border border-line bg-raised text-ink hover:bg-surface cursor-pointer"
                      >
                        <Eye className="w-3 h-3" />
                        {expanded ? __t('r549.market.hidePreview') : __t('r549.market.preview')}
                      </button>
                      <button
                        type="button"
                        onClick={() => setShowHistoryId(history ? null : entry.id)}
                        className="inline-flex items-center gap-1 px-2 py-1 rounded border border-line bg-raised text-ink hover:bg-surface cursor-pointer"
                      >
                        <History className="w-3 h-3" />
                        {__t('r549.market.history')}
                      </button>
                      {entry.installable && (
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => void handleInstall(entry)}
                          className="inline-flex items-center gap-1 px-2 py-1 rounded bg-accent text-on-accent disabled:opacity-50 cursor-pointer"
                        >
                          <Download className="w-3 h-3" />
                          {busy ? __t('r549.market.installing') : __t('r549.market.install')}
                        </button>
                      )}
                      {entry.uninstallable && (
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => void handleUninstall(entry)}
                          className="inline-flex items-center gap-1 px-2 py-1 rounded border border-line bg-raised text-ink hover:text-danger disabled:opacity-50 cursor-pointer"
                        >
                          <Trash2 className="w-3 h-3" />
                          {busy ? __t('r549.market.uninstalling') : __t('r549.market.uninstall')}
                        </button>
                      )}
                    </div>
                  </div>
                  {expanded && detail?.id !== entry.id && (
                    <pre className="text-xs text-muted-ink bg-canvas border border-line rounded p-2 overflow-auto max-h-48 whitespace-pre-wrap break-words">
                      {entry.preview}
                    </pre>
                  )}
                  {history && (
                    <div className="rounded border border-line bg-canvas/40 p-2 space-y-1">
                      <p className="font-semibold text-ink">{__t('r549.market.versionsTitle')}</p>
                      {entry.versions.length === 0 ? (
                        <p className="text-muted-ink">{__t('r549.market.noVersions')}</p>
                      ) : (
                        <ul className="space-y-1 font-mono text-muted-ink">
                          {entry.versions.map((version) => (
                            <li key={`${entry.id}-${version.version}`} className="break-all">
                              {version.version}
                              {version.createdAt ? ` · ${version.createdAt}` : ''}
                              {version.chars !== null ? ` · ${version.chars}` : ''}
                              {version.notes ? ` · ${version.notes}` : ''}
                            </li>
                          ))}
                        </ul>
                      )}
                    </div>
                  )}
                </div>
              )
            })}
          </div>
        )}
      </div>

      <div className="space-y-2 min-w-0">
        <h3 className="text-xs font-semibold text-ink">{__t('r549.market.sourcesTitle')}</h3>
        <p className="text-xs text-muted-ink">{__t('r549.market.sourcesSubtitle')}</p>
        <div className="divide-y divide-line border border-line rounded-md">
          {(data?.sources ?? []).map((source) => (
            <div key={`${source.kind}-${source.id}`} className="p-2.5 flex flex-wrap items-center justify-between gap-2 text-xs min-w-0">
              <div className="min-w-0 flex-1">
                <p className="font-mono font-semibold text-ink break-words">
                  {source.label} <span className="font-normal text-muted-ink">({source.kind})</span>
                </p>
                <p className="font-mono text-muted-ink break-all">{source.target}</p>
                <p className="text-muted-ink">
                  {__t('r549.market.sourceCount', { 0: String(source.entryCount) })}
                </p>
              </div>
              {!source.builtin && (
                <button
                  type="button"
                  onClick={() => void handleRemoveSource(source)}
                  className="inline-flex items-center gap-1 px-2 py-1 rounded border border-line bg-raised text-ink hover:text-danger cursor-pointer shrink-0"
                >
                  <Trash2 className="w-3 h-3" />
                  {__t('r549.market.sourceRemove')}
                </button>
              )}
            </div>
          ))}
        </div>
        <form
          onSubmit={(e) => {
            e.preventDefault()
            void handleAddSource()
          }}
          className="grid grid-cols-1 md:grid-cols-4 gap-2 items-end rounded-md border border-line bg-canvas/40 p-3"
        >
          <label className="block space-y-1">
            <span className="text-xs text-muted-ink">{__t('r549.market.sourceKindLabel')}</span>
            <select
              value={sourceKind}
              onChange={(e) => setSourceKind(e.target.value)}
              className="w-full rounded border border-line bg-canvas px-2 py-1.5 text-xs font-mono text-ink"
            >
              <option value="github">{__t('r549.market.sourceKindRepo')}</option>
              <option value="git">{__t('r549.market.sourceKindGit')}</option>
              <option value="url">{__t('r549.market.sourceKindUrl')}</option>
              <option value="skills-sh">{__t('r549.market.sourceKindSkillsSh')}</option>
            </select>
          </label>
          <label className="block space-y-1">
            <span className="text-xs text-muted-ink">{__t('r549.market.sourceNameLabel')}</span>
            <input
              type="text"
              value={sourceLabelValue}
              onChange={(e) => setSourceLabelValue(e.target.value)}
              placeholder={__t('r549.market.sourceNamePlaceholder')}
              className="w-full rounded border border-line bg-canvas px-2 py-1.5 text-xs font-mono text-ink"
            />
          </label>
          <label className="block space-y-1 md:col-span-2">
            <span className="text-xs text-muted-ink">{__t('r549.market.sourceTargetLabel')}</span>
            <input
              type="text"
              value={sourceTarget}
              onChange={(e) => setSourceTarget(e.target.value)}
              placeholder={__t('r549.market.sourceTargetPlaceholder')}
              className="w-full rounded border border-line bg-canvas px-2 py-1.5 text-xs font-mono text-ink"
            />
          </label>
          <button
            type="submit"
            disabled={addingSource || !sourceLabelValue.trim() || !sourceTarget.trim()}
            className="md:col-span-4 inline-flex items-center justify-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md bg-accent text-on-accent disabled:opacity-50 cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>{addingSource ? __t('r549.market.addingSource') : __t('r549.market.addSource')}</span>
          </button>
        </form>
      </div>
    </section>
  )
}
