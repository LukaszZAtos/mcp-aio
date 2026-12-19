import { formatNumber, useI18n } from '../../i18n'
import { cx } from '../../lib/cx'
import { useDraw } from '../diagrams/useDraw'

/*
  R244 context optimizer chart. Bars compare the frozen 4-task measurement:
  raw source dump 2,084 tokens vs packed context 415 tokens, with 4/4 required
  facts kept. These are local estimates ceil(chars/4) for context selection,
  not model answer quality or host token billing. Bars grow once on view and
  sit still under prefers-reduced-motion through useDraw; colours are page
  palette tokens.
*/
export type ContextPackDatum = {
  id: 'before' | 'after'
  label: string
  tokens: number
  hits: number
}

export function ContextPackChart({
  data,
  title,
  desc,
  hitsLabel,
  unitLabel,
  totalTasks,
  className,
}: {
  data: ContextPackDatum[]
  title: string
  desc: string
  hitsLabel: string
  unitLabel: string
  totalTasks: number
  className?: string
}) {
  const { lang } = useI18n()
  const { ref, drawn } = useDraw<HTMLDivElement>(800)
  const max = Math.max(1, ...data.map((row) => row.tokens))
  const colours = { before: 'var(--color-warn)', after: 'var(--color-brand)' } as const

  return (
    <div ref={ref} className={cx('min-w-0', className)} data-context-pack-chart>
      <div role="img" aria-label={`${title}. ${desc}`} className="grid gap-4">
        {data.map((row, index) => (
          <div
            key={row.id}
            data-context-pack-stage={row.id}
            data-context-pack-tokens={row.tokens}
            data-context-pack-hits={row.hits}
            className="min-w-0"
          >
            <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
              <span className="min-w-0 break-words t-body-sm font-semibold text-fg">{row.label}</span>
              <span className="shrink-0 t-mono text-[15px] font-semibold tabular-nums" style={{ color: colours[row.id] }}>
                {formatNumber(row.tokens, lang)} {unitLabel}
              </span>
            </div>
            <div aria-hidden className="relative mt-2 h-3 overflow-hidden rounded-full bg-raised/70">
              <span
                className="absolute inset-y-0 left-0 rounded-full"
                style={{
                  width: `${(row.tokens / max) * 100}%`,
                  background: colours[row.id],
                  transformOrigin: 'left center',
                  transform: drawn ? 'scaleX(1)' : 'scaleX(0)',
                  transition: `transform 760ms cubic-bezier(.4, 0, .2, 1) ${index * 90}ms`,
                }}
              />
            </div>
            <p className="mt-1.5 t-mono text-[11px] leading-[1.4] text-faint">
              {hitsLabel}: <span className="text-soft">{formatNumber(row.hits, lang)}/{formatNumber(totalTasks, lang)}</span>
            </p>
          </div>
        ))}
      </div>
    </div>
  )
}
