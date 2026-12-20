import { useCallback, useEffect, useState } from 'react'
import { Activity, Globe, RefreshCw, ShieldAlert, ShieldCheck } from 'lucide-react'

import { apiRequest } from '../lib/api'
import { __t } from '../lib/i18n'
import { ListState, safeErrorMessage } from './ListState'

interface ContextProfile {
  tokens: number
  limit: number
  within: boolean
}

interface ContextCost {
  gateway: ContextProfile & { records: number }
  tool_search: ContextProfile & { matches: number }
  full: ContextProfile & { readyTools: number; readyUpstreams: number }
  worstCase: ContextProfile & { components: { gateway: number; tool_search: number; full: number } }
  readyTools: number
  readyUpstreams: number
}

interface UpstreamRecord {
  id: string
  name: string
  url: string
  transport: string
  enabled: boolean
  status: string
  pin?: string
  pendingDigest?: string
  failure?: string
  suspect?: boolean
  unverified?: boolean
  toolCount: number
  catalogTokens: number
  driftDetected: boolean
  updatedAt: string
}

interface UpstreamResponse {
  upstreams: UpstreamRecord[]
  totals: { toolCount: number; catalogTokens: number }
  count: number
  limit: number
  auditDegraded?: boolean
  contextCost?: ContextCost | null
}

function statusTone(status: string): string {
  if (status === 'ready') return 'bg-ok/15 text-ok border-ok/40'
  if (status === 'degraded') return 'bg-danger-soft text-danger border-danger/40'
  if (status === 'probing') return 'bg-warn/15 text-ink border-warn/40'
  return 'bg-raised text-muted-ink border-line'
}

function CostCard({ label, tokens, limit, within }: { label: string; tokens: number; limit: number; within: boolean } & ContextProfile) {
  const pct = Math.max(0, Math.min(100, Math.round((tokens / limit) * 100)))
  return (
    <div className="min-w-0 rounded-md border border-line bg-page p-3">
      <p className="break-words text-xs text-muted-ink">{label}</p>
      <p className="mt-1 break-words font-mono text-sm font-semibold tabular-nums text-ink">
        {__t('federation.cost.tokens', { 0: tokens, 1: limit })}
      </p>
      <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-raised" aria-hidden="true">
        <div className={`h-full rounded-full ${within ? 'bg-accent' : 'bg-danger'}`} style={{ width: `${pct}%` }} />
      </div>
    </div>
  )
}

export function FederationPanel() {
  const [data, setData] = useState<UpstreamResponse | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [actionId, setActionId] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)

  const load = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      setData(await apiRequest<UpstreamResponse>('/upstream'))
    } catch (err) {
      setError(safeErrorMessage(err, __t('federation.actionFailed')))
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    void load()
  }, [load])

  const runAction = async (record: UpstreamRecord, kind: 'probe' | 'approve') => {
    const busyKey = `${record.id}:${kind}`
    setActionId(busyKey)
    setError(null)
    setNotice(null)
    try {
      if (kind === 'probe') {
        const body = record.pendingDigest ? { approveDigest: record.pendingDigest } : {}
        await apiRequest(`/upstream/${encodeURIComponent(record.id)}/probe`, { method: 'POST', body })
        setNotice(__t('federation.probeDone'))
      } else {
        await apiRequest(`/upstream/${encodeURIComponent(record.id)}/approve`, { method: 'POST', body: {} })
        setNotice(__t('federation.approveDone'))
      }
      await load()
    } catch (err) {
      setError(safeErrorMessage(err, __t('federation.actionFailed')))
    } finally {
      setActionId(null)
    }
  }

  return (
    <section
      data-federation-panel
      aria-labelledby="federation-panel-title"
      className="min-w-0 space-y-4 rounded-lg border border-line bg-surface p-4 sm:p-5"
    >
      <div className="flex min-w-0 flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 max-w-3xl space-y-1">
          <div className="flex min-w-0 flex-wrap items-center gap-2">
            <Globe className="h-4 w-4 shrink-0 text-accent" aria-hidden="true" />
            <h2 id="federation-panel-title" className="min-w-0 break-words text-base font-semibold text-ink">
              {__t('federation.title')}
            </h2>
            {data && (
              <span className="inline-flex items-center gap-1 rounded border border-line bg-raised px-2 py-0.5 font-mono text-xs text-ink">
                <Activity className="h-3 w-3 text-accent" aria-hidden="true" />
                {__t('federation.upstreamsTitle', { 0: data.count, 1: data.limit })}
              </span>
            )}
          </div>
          <p className="break-words text-xs leading-relaxed text-muted-ink">{__t('federation.subtitle')}</p>
          <p className="break-words font-mono text-xs leading-relaxed text-muted-ink">{__t('federation.limits')}</p>
        </div>
        <button
          type="button"
          disabled={loading}
          onClick={() => void load()}
          className="inline-flex min-h-8 items-center gap-1.5 rounded-md border border-line px-3 py-2 text-xs font-medium text-ink hover:bg-raised disabled:cursor-not-allowed disabled:grayscale focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ph"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} aria-hidden="true" />
          {__t('federation.refresh')}
        </button>
      </div>

      {error && (
        <ListState
          kind="error"
          message={error}
          onAction={() => void load()}
        />
      )}
      {notice && (
        <div role="status" className="flex items-start gap-2 rounded-md border border-ok/40 bg-ok/10 p-3 text-xs text-ink">
          <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-ok" aria-hidden="true" />
          <span className="min-w-0 break-words">{notice}</span>
        </div>
      )}
      {data?.auditDegraded && (
        <div role="alert" className="flex items-start gap-2 rounded-md border border-warn/40 bg-warn/10 p-3 text-xs text-ink">
          <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-warn" aria-hidden="true" />
          <span className="min-w-0 break-words">{__t('federation.auditDegraded')}</span>
        </div>
      )}

      {loading && !data ? (
        <div className="space-y-3">
          <p className="text-xs text-muted-ink">{__t('federation.loading')}</p>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
            {[1, 2, 3, 4].map((n) => (
              <div key={n} className="h-20 animate-pulse rounded-md bg-raised" />
            ))}
          </div>
        </div>
      ) : data ? (
        <>
          <div className="space-y-2">
            <h3 className="text-xs font-semibold uppercase tracking-wide text-muted-ink">{__t('federation.costTitle')}</h3>
            {data.contextCost ? (
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4" data-federation-cost>
                <CostCard label={__t('federation.cost.gateway')} {...data.contextCost.gateway} tokens={data.contextCost.gateway.tokens} />
                <CostCard label={__t('federation.cost.tool_search')} {...data.contextCost.tool_search} tokens={data.contextCost.tool_search.tokens} />
                <CostCard label={__t('federation.cost.full')} {...data.contextCost.full} tokens={data.contextCost.full.tokens} />
                <CostCard label={__t('federation.cost.worstCase')} {...data.contextCost.worstCase} tokens={data.contextCost.worstCase.tokens} />
              </div>
            ) : (
              <p className="font-mono text-xs text-muted-ink">{__t('federation.loading')}</p>
            )}
            {data.contextCost && (
              <p className="font-mono text-xs text-muted-ink">
                {__t('federation.cost.records', { 0: data.contextCost.readyUpstreams })}
                {' · '}
                {__t('federation.tools', { 0: data.contextCost.readyTools, 1: data.contextCost.full.tokens })}
              </p>
            )}
          </div>

          <div className="space-y-2" data-federation-upstreams>
            <h3 className="text-xs font-semibold uppercase tracking-wide text-muted-ink">{__t('federation.upstreamsHeading')}</h3>
            {data.upstreams.length === 0 ? (
              <p className="rounded-md border border-line bg-page p-3 text-xs leading-relaxed text-muted-ink">{__t('federation.empty')}</p>
            ) : (
              <ul className="space-y-2">
                {data.upstreams.map((record) => (
                  <li key={record.id} className="min-w-0 rounded-md border border-line bg-page p-3">
                    <div className="flex min-w-0 flex-wrap items-start justify-between gap-2">
                      <div className="min-w-0 space-y-1">
                        <div className="flex min-w-0 flex-wrap items-center gap-2">
                          <span className="min-w-0 break-words font-mono text-sm font-semibold text-ink">{record.name}</span>
                          <span className={`rounded border px-1.5 py-0.5 font-mono text-xs ${statusTone(record.status)}`}>
                            {record.status}
                          </span>
                          <span className="font-mono text-xs text-muted-ink">{record.id}</span>
                        </div>
                        <p className="break-all font-mono text-xs text-muted-ink">{record.url}</p>
                        <p className="break-words text-xs text-muted-ink">{__t('federation.status', { 0: record.status })}</p>
                        {record.failure && (
                          <p className="break-all font-mono text-xs text-danger">{__t('federation.failure', { 0: record.failure })}</p>
                        )}
                        {record.status === 'ready' && (
                          <p className="break-words font-mono text-xs text-ink">{__t('federation.tools', { 0: record.toolCount, 1: record.catalogTokens })}</p>
                        )}
                        {record.pin && (
                          <p className="break-all font-mono text-xs text-muted-ink">{__t('federation.pin', { 0: record.pin.slice(0, 16) })}</p>
                        )}
                        {record.pendingDigest && (
                          <p className="break-all font-mono text-xs text-warn">{__t('federation.pendingDigest', { 0: record.pendingDigest })}</p>
                        )}
                        {record.suspect && (
                          <p className="break-words text-xs text-danger">{__t('federation.suspect')}</p>
                        )}
                        {record.unverified && (
                          <p className="break-words text-xs text-warn">{__t('federation.unverified')}</p>
                        )}
                      </div>
                      <div className="flex min-w-0 flex-wrap items-center gap-2">
                        <button
                          type="button"
                          disabled={!record.enabled || actionId !== null}
                          aria-label={__t('federation.probeAria', { 0: record.name })}
                          onClick={() => void runAction(record, 'probe')}
                          className="inline-flex min-h-8 items-center gap-1 rounded-md border border-accent/50 bg-accent/10 px-3 py-1.5 text-xs font-medium text-ink hover:bg-accent/20 disabled:cursor-not-allowed disabled:grayscale focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ph"
                        >
                          {__t('federation.probe')}
                        </button>
                        {record.suspect && (
                          <button
                            type="button"
                            disabled={actionId !== null}
                            aria-label={__t('federation.approveAria', { 0: record.name })}
                            onClick={() => void runAction(record, 'approve')}
                            className="inline-flex min-h-8 items-center gap-1 rounded-md bg-accent px-3 py-1.5 text-xs font-semibold text-on-accent disabled:cursor-not-allowed disabled:grayscale focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ph"
                          >
                            {__t('federation.approve')}
                          </button>
                        )}
                      </div>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </div>

          <div className="min-w-0 space-y-2 rounded-md border border-line bg-page p-3.5" data-federation-probe>
            <div className="flex items-center gap-2">
              <ShieldCheck className="h-4 w-4 shrink-0 text-ok" aria-hidden="true" />
              <h3 className="min-w-0 break-words text-xs font-semibold uppercase tracking-wide text-ink">
                {__t('federation.probeTitle')}
              </h3>
            </div>
            <p className="break-words text-xs leading-relaxed text-muted-ink">{__t('federation.probeRules')}</p>
          </div>
        </>
      ) : null}
    </section>
  )
}
