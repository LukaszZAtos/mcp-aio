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

interface EffectivenessKindRow {
  kind: string
  recommendations: number
  verified: number
  effective: number
  regressed: number
  effectiveRatePct: number
}

interface EffectivenessAlert {
  active: boolean
  reason: string | null
  recentEffectiveRatePct: number
  previousEffectiveRatePct: number
  dropPct: number
  consecutiveDecliningDays: number
  detail: string
}

interface EffectivenessTimeline {
  days: number
  totals: EffectivenessBucket & { meanResolutionMinutes: number; meanVerificationMinutes: number }
  buckets: EffectivenessBucket[]
  byKind: EffectivenessKindRow[]
  alert: EffectivenessAlert
}

interface OsirisToolRow {
  tool: string
  calls: number
  errors: number
  errorRate: number
  tokens: number
  costUsd: number
  p95DurationMs: number
  lastCallAt: string | null
}

interface OsirisRecommendation {
  id: string
  kind: string
  severity: string
  subject: string
  reason: string
  action: string
}

interface OsirisTimeline {
  summary: { calls: number; errors: number; errorRate: number; tokens: number; costUsd: number; tools: number }
  tools: OsirisToolRow[]
  recommendations: OsirisRecommendation[]
}

export default function RecommendationEffectiveness() {
  const [data, setData] = useState<EffectivenessTimeline | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [osiris, setOsiris] = useState<OsirisTimeline | null>(null)
  const [osirisError, setOsirisError] = useState<string | null>(null)

  useEffect(() => {
    let cancelled = false
    void apiRequest<EffectivenessTimeline>('/api/observability/recommendations/effectiveness?days=14')
      .then((result) => {
        if (!cancelled) setData(result)
      })
      .catch(() => {
        if (!cancelled) setError(__t('learn.effectiveness.loadError'))
      })
    void apiRequest<OsirisTimeline>('/api/observability/osiris?windowMinutes=1440')
      .then((result) => {
        if (!cancelled) setOsiris(result)
      })
      .catch(() => {
        if (!cancelled) setOsirisError(__t('osiris.loadError'))
      })
    return () => {
      cancelled = true
    }
  }, [])

  const rows = (data?.buckets ?? []).filter((bucket) => bucket.recommendations > 0)
  return (
    <div data-effectiveness className="border border-line bg-surface px-2 py-2 text-micro">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <span className="font-mono uppercase text-ph">{__t('learn.effectiveness.title')}</span>
        <span className="flex flex-wrap items-center gap-2 text-muted-ink">
          <span>{__t('learn.effectiveness.subtitle')}</span>
          <a data-effectiveness-export="csv" className="text-ph underline" href="/api/observability/recommendations/effectiveness?days=14&format=csv">CSV</a>
          <a data-effectiveness-export="md" className="text-ph underline" href="/api/observability/recommendations/effectiveness?days=14&format=md">MD</a>
        </span>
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
          <p
            data-effectiveness-alert={data.alert?.active ? 'active' : 'inactive'}
            className={data.alert?.active ? 'mt-1 border border-danger/70 bg-danger/15 px-2 py-1 font-mono text-danger' : 'mt-1 text-muted-ink'}
          >
            {data.alert?.active
              ? __t('learn.effectiveness.alert', {
                  previous: data.alert.previousEffectiveRatePct,
                  recent: data.alert.recentEffectiveRatePct,
                  drop: data.alert.dropPct,
                  days: data.alert.consecutiveDecliningDays,
                })
              : __t('learn.effectiveness.alertNone', {
                  previous: data.alert?.previousEffectiveRatePct ?? 0,
                  recent: data.alert?.recentEffectiveRatePct ?? 0,
                })}
          </p>
          {(data.byKind?.length ?? 0) > 0 && (
            <div className="mt-1 flex flex-wrap items-center gap-1 font-mono">
              <span className="uppercase text-ph">{__t('learn.effectiveness.byKind')}</span>
              {(data.byKind ?? []).map((row) => (
                <span
                  key={row.kind}
                  data-effectiveness-kind={row.kind}
                  className="border border-line bg-raised px-1 text-ink"
                >
                  {__t('learn.effectiveness.kindRow', {
                    kind: row.kind,
                    recommendations: row.recommendations,
                    effectiveRate: row.effectiveRatePct,
                    regressed: row.regressed,
                  })}
                </span>
              ))}
            </div>
          )}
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

      <div data-osiris className="mt-2 border-t border-line pt-2 text-micro">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <span className="font-mono uppercase text-ph">{__t('osiris.title')}</span>
          <span className="text-muted-ink">{__t('osiris.subtitle')}</span>
        </div>
        {osirisError && <p role="alert" className="mt-1 text-danger">{osirisError}</p>}
        {osiris && (
          <>
            <p className="mt-1 font-mono text-ink">
              {__t('osiris.summary', {
                calls: osiris.summary.calls,
                errors: osiris.summary.errors,
                tokens: osiris.summary.tokens,
                cost: osiris.summary.costUsd.toFixed(4),
                tools: osiris.summary.tools,
              })}
            </p>
            {osiris.tools.length === 0 ? (
              <p className="mt-1 text-muted-ink">{__t('osiris.empty')}</p>
            ) : (
              <div className="mt-1 flex flex-wrap gap-1 font-mono">
                {osiris.tools.slice(0, 8).map((row) => (
                  <span key={row.tool} data-osiris-tool={row.tool} className="border border-line bg-raised px-1 text-ink">
                    {__t('osiris.toolRow', {
                      tool: row.tool,
                      calls: row.calls,
                      errors: row.errors,
                      cost: row.costUsd.toFixed(4),
                    })}
                  </span>
                ))}
              </div>
            )}
            {osiris.recommendations.length > 0 && (
              <ul className="mt-1 space-y-0.5">
                {osiris.recommendations.slice(0, 5).map((rec) => (
                  <li key={rec.id} data-osiris-rec={rec.kind} className="text-ink">
                    <span className="font-mono uppercase text-ph">{rec.kind}</span> {rec.reason} {rec.action}
                  </li>
                ))}
              </ul>
            )}
          </>
        )}
      </div>
    </div>
  )
}
