import { useEffect, useState } from 'react'

import { apiRequest } from '../lib/api'
import { __t } from '../lib/i18n'

interface ScoreGap {
  requirement: string
  checkId: string | null
  revision: string | null
  category: string
  severity: string
  affectsScore: boolean
  pointsLost: number
  codeLocation: { path: string; note: string }
  action: string
}

interface ScoreComponent {
  id: string
  label: string
  weight: number
  measured: boolean
  scorePct: number
  points: number
  passed: number
  failures: number
  total: number
}

interface ConformanceScore {
  ok: boolean
  score: number
  maxScore: number
  grade: string
  pin: {
    suiteVersion: string
    summarySha256: string
    pinned: boolean
    auditDate: string | null
  }
  components: ScoreComponent[]
  gaps: ScoreGap[]
  notMeasured: string[]
  error?: string
}

export function ConformanceScorePanel() {
  const [data, setData] = useState<ConformanceScore | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)

  const load = () => {
    setLoading(true)
    setError(null)
    apiRequest<ConformanceScore>('/api/conformance/score')
      .then((result) => {
        setData(result)
      })
      .catch((err: unknown) => {
        setError(err instanceof Error ? err.message : String(err))
      })
      .finally(() => setLoading(false))
  }

  useEffect(() => {
    load()
  }, [])

  return (
    <section className="border border-line bg-surface p-4 space-y-3" data-conformance-score>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-sm font-semibold text-ink">{__t('r582.score.title')}</h3>
        {data && (
          <span className="rounded border border-line bg-canvas px-2 py-0.5 font-mono text-xs font-semibold text-ink">
            {__t('r582.score.grade', {
              grade: data.grade,
              score: String(data.score),
              max: String(data.maxScore),
            })}
          </span>
        )}
      </div>
      {loading && <p className="text-xs text-muted-ink">{__t('r582.score.loading')}</p>}
      {!loading && error && (
        <div className="space-y-1 text-xs">
          <p className="text-danger">{__t('r582.score.error')}: {error}</p>
          <button
            type="button"
            onClick={load}
            className="rounded border border-line bg-raised px-2 py-1 text-ink cursor-pointer"
          >
            {__t('r582.score.retry')}
          </button>
        </div>
      )}
      {!loading && !error && data && (
        <>
          <p className="font-mono text-micro text-muted-ink break-all">
            {__t('r582.score.pin', {
              suite: data.pin.suiteVersion,
              hash: data.pin.summarySha256.slice(0, 16),
              date: data.pin.auditDate ?? '-',
            })}
          </p>
          <div>
            <h4 className="text-xs font-semibold text-ink">{__t('r582.score.components')}</h4>
            <ul className="mt-1 space-y-1 text-xs">
              {data.components.map((component) => (
                <li key={component.id} className="flex flex-wrap items-baseline justify-between gap-2">
                  <span className="text-ink">{component.label}</span>
                  <span className="font-mono tabular-nums text-muted-ink">
                    {__t('r582.score.weight', {
                      points: String(component.points),
                      weight: String(component.weight),
                      passed: String(component.passed),
                      total: String(component.total),
                    })}
                  </span>
                </li>
              ))}
            </ul>
          </div>
          <div>
            <h4 className="text-xs font-semibold text-ink">{__t('r582.score.gaps')}</h4>
            {data.gaps.length === 0 ? (
              <p className="mt-1 text-xs text-muted-ink">{__t('r582.score.noGaps')}</p>
            ) : (
              <ul className="mt-1 space-y-2 text-xs">
                {data.gaps.map((gap, index) => (
                  <li key={`${gap.category}-${gap.checkId ?? index}`} className="rounded border border-line bg-canvas p-2 space-y-1">
                    <p className="font-semibold text-ink break-words">
                      [{gap.severity}] {gap.requirement}
                    </p>
                    <p className="font-mono text-micro text-muted-ink break-all">
                      {__t('r582.score.location', { path: gap.codeLocation.path })}
                    </p>
                    <p className="text-muted-ink break-words">{gap.action}</p>
                  </li>
                ))}
              </ul>
            )}
          </div>
          {data.notMeasured.length > 0 && (
            <p className="font-mono text-micro text-warn break-words">
              {__t('r582.score.notMeasured', { items: data.notMeasured.join(', ') })}
            </p>
          )}
        </>
      )}
    </section>
  )
}
