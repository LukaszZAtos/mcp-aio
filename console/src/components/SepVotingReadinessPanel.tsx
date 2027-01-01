import { useEffect, useState } from 'react'

import { apiRequest, formatTimestamp } from '../lib/api'
import { __t } from '../lib/i18n'

type ReadinessState = 'have' | 'partial' | 'missing'
type Verdict = 'ready' | 'partial' | 'blocked'

interface Requirement {
  id: string
  title: string
  source: string
  state: ReadinessState
  applicable: boolean
  evidence: string
  file: string
  test: string
  decision: string | null
}

interface SepBlock {
  id: string
  title: string
  status: string
  voteDate: string
  sources: string[]
  requirements: Requirement[]
  counts: {
    applicable: number
    have: number
    partial: number
    missing: number
    notApplicable: number
  }
  score: number
  verdict: Verdict
}

interface ReadinessReport {
  ok: boolean
  generatedAt: string
  voteDate: string
  catalog: {
    available: boolean
    source: string
    totalTools: number
    withOutputSchema: number
    missingOutputSchema: number
  }
  seps: SepBlock[]
  overall: {
    applicable: number
    have: number
    partial: number
    missing: number
    notApplicable: number
    score: number
    verdict: Verdict
  }
  error?: string
}

function verdictLabel(verdict: Verdict): string {
  if (verdict === 'ready') return __t('r603.readiness.ready')
  if (verdict === 'partial') return __t('r603.readiness.partial')
  return __t('r603.readiness.blocked')
}

function stateLabel(state: ReadinessState, applicable: boolean): string {
  if (!applicable) return __t('r603.state.na')
  if (state === 'have') return __t('r603.state.have')
  if (state === 'partial') return __t('r603.state.partial')
  return __t('r603.state.missing')
}

function stateTone(state: ReadinessState, applicable: boolean): string {
  if (!applicable) return 'text-muted-ink'
  if (state === 'have') return 'text-proof'
  if (state === 'partial') return 'text-warn'
  return 'text-danger'
}

export function SepVotingReadinessPanel() {
  const [data, setData] = useState<ReadinessReport | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)

  const load = () => {
    setLoading(true)
    setError(null)
    apiRequest<ReadinessReport>('/api/sep/readiness')
      .then((result) => setData(result))
      .catch((err: unknown) => setError(err instanceof Error ? err.message : String(err)))
      .finally(() => setLoading(false))
  }

  useEffect(() => {
    load()
  }, [])

  return (
    <section className="border border-line bg-surface p-4 space-y-3" data-sep-voting-readiness>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-sm font-semibold text-ink">{__t('r603.title')}</h3>
        {data && (
          <span className="rounded border border-line bg-canvas px-2 py-0.5 font-mono text-xs font-semibold text-ink">
            {__t('r603.overall', {
              verdict: verdictLabel(data.overall.verdict),
              score: String(data.overall.score),
              have: String(data.overall.have),
              partial: String(data.overall.partial),
              missing: String(data.overall.missing),
              na: String(data.overall.notApplicable),
            })}
          </span>
        )}
      </div>
      {loading && <p className="text-xs text-muted-ink">{__t('r603.loading')}</p>}
      {!loading && error && (
        <div className="space-y-1 text-xs">
          <p className="text-danger">{__t('r603.error')}: {error}</p>
          <button
            type="button"
            onClick={load}
            className="rounded border border-line bg-raised px-2 py-1 text-ink cursor-pointer"
          >
            {__t('r603.retry')}
          </button>
        </div>
      )}
      {!loading && !error && data && (
        <>
          <p className="font-mono text-micro text-muted-ink">
            {__t('r603.meta', { date: data.voteDate, when: formatTimestamp(data.generatedAt) })}
          </p>
          <p className="font-mono text-micro text-muted-ink break-all">
            {data.catalog.available
              ? __t('r603.catalog', {
                  with: String(data.catalog.withOutputSchema),
                  total: String(data.catalog.totalTools),
                  missing: String(data.catalog.missingOutputSchema),
                  source: data.catalog.source,
                })
              : __t('r603.catalogUnavailable')}
          </p>
          {data.seps.map((sep) => (
            <div key={sep.id} className="space-y-2 border-t border-line pt-3">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="min-w-0">
                  <h4 className="text-xs font-semibold text-ink break-words">
                    {__t('r603.sep.meta', {
                      id: sep.id,
                      title: sep.title,
                      status: sep.status,
                      date: sep.voteDate,
                    })}
                  </h4>
                  <p className="font-mono text-micro text-muted-ink">
                    {__t('r603.sep.score', {
                      score: String(sep.score),
                      have: String(sep.counts.have),
                      partial: String(sep.counts.partial),
                      missing: String(sep.counts.missing),
                      na: String(sep.counts.notApplicable),
                    })}
                  </p>
                </div>
                <span className="shrink-0 rounded border border-line bg-canvas px-2 py-0.5 font-mono text-xs text-ink">
                  {verdictLabel(sep.verdict)}
                </span>
              </div>
              <ul className="space-y-2 text-xs">
                {sep.requirements.map((requirement) => (
                  <li key={requirement.id} className="rounded border border-line bg-canvas p-2 space-y-1">
                    <p className="flex flex-wrap items-baseline justify-between gap-2">
                      <span className="font-semibold text-ink break-words">{requirement.title}</span>
                      <span className={`shrink-0 font-mono text-micro ${stateTone(requirement.state, requirement.applicable)}`}>
                        {stateLabel(requirement.state, requirement.applicable)}
                      </span>
                    </p>
                    <p className="text-muted-ink break-words">{requirement.evidence}</p>
                    <p className="font-mono text-micro text-muted-ink break-all">
                      {__t('r603.req.file')}: {requirement.file}
                    </p>
                    <p className="font-mono text-micro text-muted-ink break-all">
                      {__t('r603.req.test')}: {requirement.test}
                    </p>
                    <p className="font-mono text-micro text-muted-ink break-all">
                      {__t('r603.req.source')}: {requirement.source}
                    </p>
                    {requirement.decision && (
                      <p className="text-warn break-words">
                        {__t('r603.req.decision')}: {requirement.decision}
                      </p>
                    )}
                  </li>
                ))}
              </ul>
            </div>
          ))}
          <div className="border-t border-line pt-2">
            <h4 className="text-xs font-semibold text-ink">{__t('r603.sources.title')}</h4>
            <ul className="mt-1 space-y-0.5 font-mono text-micro text-muted-ink break-all">
              {data.seps.flatMap((sep) => sep.sources.map((source) => (
                <li key={`${sep.id}-${source}`}>{source}</li>
              )))}
            </ul>
          </div>
        </>
      )}
    </section>
  )
}
