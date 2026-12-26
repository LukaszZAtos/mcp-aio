import { useEffect, useState } from 'react'
import { apiRequest } from '../lib/api'
import { __t } from '../lib/i18n'

interface EffectivenessBucket {
  date: string
  recommendations: number
  open: number
  resolved: number
  verified: number
  regressed: number
  dismissed: number
  effective: number
  effectiveRatePct: number
}

interface EffectivenessTimeline {
  days: number
  totals: EffectivenessBucket & { meanResolutionMinutes: number; meanVerificationMinutes: number }
  buckets: EffectivenessBucket[]
}

export default function RecommendationEffectiveness() {
  const [data, setData] = useState<EffectivenessTimeline | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    let cancelled = false
    void apiRequest<EffectivenessTimeline>('/api/observability/recommendations/effectiveness?days=14')
      .then((result) => {
        if (!cancelled) setData(result)
      })
      .catch(() => {
        if (!cancelled) setError(__t('learn.effectiveness.loadError'))
      })
    return () => {
      cancelled = true
    }
  }, [])

  const rows = (data?.buckets ?? []).filter((bucket) => bucket.recommendations > 0)
  return (
    <div className="border border-line bg-surface px-2 py-2 text-micro">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <span className="font-mono uppercase text-ph">{__t('learn.effectiveness.title')}</span>
        <span className="text-muted-ink">{__t('learn.effectiveness.subtitle')}</span>
      </div>
      {error && <p role="alert" className="mt-1 text-danger">{error}</p>}
      {data && (
        <>
          <p className="mt-1 font-mono text-ink">
            {__t('learn.effectiveness.totals', {
              recommendations: data.totals.recommendations,
              verified: data.totals.verified,
              effective: data.totals.effective,
              effectiveRate: data.totals.effectiveRatePct,
              regressed: data.totals.regressed,
            })}
          </p>
          <p className="text-muted-ink">
            {__t('learn.effectiveness.mean', {
              resolve: data.totals.meanResolutionMinutes,
              verify: data.totals.meanVerificationMinutes,
            })}
          </p>
          {rows.length === 0 ? (
            <p className="mt-1 text-muted-ink">{__t('learn.effectiveness.empty')}</p>
          ) : (
            <div className="mt-1 overflow-x-auto">
              <table className="w-full border-collapse text-left font-mono">
                <thead>
                  <tr className="border-b border-line text-muted-ink">
                    <th scope="col" className="py-1 pr-2 font-medium">{__t('learn.effectiveness.col.day')}</th>
                    <th scope="col" className="py-1 pr-2 text-right font-medium">{__t('learn.effectiveness.col.recs')}</th>
                    <th scope="col" className="py-1 pr-2 text-right font-medium">{__t('learn.effectiveness.col.verified')}</th>
                    <th scope="col" className="py-1 pr-2 text-right font-medium">{__t('learn.effectiveness.col.effective')}</th>
                    <th scope="col" className="py-1 text-right font-medium">{__t('learn.effectiveness.col.regressed')}</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((bucket) => (
                    <tr key={bucket.date} className="border-b border-line/60">
                      <td className="py-1 pr-2 text-ink">{bucket.date}</td>
                      <td className="py-1 pr-2 text-right tabular-nums">{bucket.recommendations}</td>
                      <td className="py-1 pr-2 text-right tabular-nums">{bucket.verified}</td>
                      <td className="py-1 pr-2 text-right tabular-nums">{bucket.effectiveRatePct}%</td>
                      <td className="py-1 text-right tabular-nums">{bucket.regressed}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </>
      )}
    </div>
  )
}
