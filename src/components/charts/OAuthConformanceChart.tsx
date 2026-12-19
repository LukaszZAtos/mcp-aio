import { formatNumber, useI18n } from '../../i18n'
import { cx } from '../../lib/cx'
import { useDraw } from '../diagrams/useDraw'

/*
  R249 OAuth conformance chart. Bars count the 11 R245 checklist rows per
  area (4 RFC 9207, 5 RFC 8707, 2 CIMD/DCR), then show positive and negative
  test coverage: 11/11 rows have at least one positive test and 11/11 rows
  have at least one negative test. These are checklist coverage counts, not
  assertion counts. Bars grow once on view and sit still under
  prefers-reduced-motion through useDraw; colours are page palette tokens.
*/
export type OAuthConformanceAreaDatum = {
  id: 'rfc9207' | 'rfc8707' | 'cimd'
  label: string
  count: number
}

export function OAuthConformanceChart({
  data,
  title,
  desc,
  positiveLabel,
  negativeLabel,
  positive,
  negative,
  total,
  unitLabel,
  className,
}: {
  data: OAuthConformanceAreaDatum[]
  title: string
  desc: string
  positiveLabel: string
  negativeLabel: string
  positive: number
  negative: number
  total: number
  unitLabel: string
  className?: string
}) {
  const { lang } = useI18n()
  const { ref, drawn } = useDraw<HTMLDivElement>(800)
  const max = Math.max(1, ...data.map((row) => row.count), total)
  const colours = { rfc9207: 'var(--color-brand)', rfc8707: 'var(--color-proof)', cimd: 'var(--color-warn)' } as const
  const splits = [
    { id: 'positive', label: positiveLabel, value: positive, colour: 'var(--color-proof)' },
    { id: 'negative', label: negativeLabel, value: negative, colour: 'var(--color-brand)' },
  ] as const

  return (
    <div ref={ref} className={cx('min-w-0', className)} data-oauth-conformance-chart>
      <div role="img" aria-label={`${title}. ${desc}`} className="grid gap-3">
        {data.map((row, index) => (
          <div key={row.id} data-oauth-area={row.id} data-oauth-area-count={row.count} className="min-w-0">
            <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
              <span className="min-w-0 break-words t-mono text-[12px] leading-[1.3] text-muted">{row.label}</span>
              <span className="shrink-0 t-mono text-[14px] font-semibold tabular-nums" style={{ color: colours[row.id] }}>
                {formatNumber(row.count, lang)}
              </span>
            </div>
            <div aria-hidden className="relative mt-1.5 h-2.5 overflow-hidden rounded-full bg-raised/70">
              <span
                className="absolute inset-y-0 left-0 rounded-full"
                style={{
                  width: `${(row.count / max) * 100}%`,
                  background: colours[row.id],
                  transformOrigin: 'left center',
                  transform: drawn ? 'scaleX(1)' : 'scaleX(0)',
                  transition: `transform 760ms cubic-bezier(.4, 0, .2, 1) ${index * 90}ms`,
                }}
              />
            </div>
          </div>
        ))}
      </div>

      <div className="mt-4 grid gap-3 border-t border-line pt-3">
        {splits.map((row, index) => (
          <div key={row.id} data-oauth-split={row.id} data-oauth-positive={row.id === 'positive' ? row.value : undefined} data-oauth-negative={row.id === 'negative' ? row.value : undefined} className="min-w-0">
            <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
              <span className="min-w-0 break-words t-mono text-[12px] leading-[1.3] text-muted">{row.label}</span>
              <span className="shrink-0 t-mono text-[14px] font-semibold tabular-nums" style={{ color: row.colour }}>
                {formatNumber(row.value, lang)}/{formatNumber(total, lang)}
              </span>
            </div>
            <div aria-hidden className="relative mt-1.5 h-2.5 overflow-hidden rounded-full bg-raised/70">
              <span
                className="absolute inset-y-0 left-0 rounded-full"
                style={{
                  width: `${(row.value / max) * 100}%`,
                  background: row.colour,
                  transformOrigin: 'left center',
                  transform: drawn ? 'scaleX(1)' : 'scaleX(0)',
                  transition: `transform 760ms cubic-bezier(.4, 0, .2, 1) ${(data.length + index) * 90}ms`,
                }}
              />
            </div>
          </div>
        ))}
        <p className="t-mono text-[11px] leading-[1.4] text-faint">
          {formatNumber(total, lang)}/{formatNumber(total, lang)} {unitLabel}
        </p>
      </div>
    </div>
  )
}
