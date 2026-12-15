import { cx } from '../../lib/cx'
import { useDraw } from '../diagrams/useDraw'

/*
  Every tool group as one bar, sorted by its count. The rows are real HTML
  text, so the long group names stay readable at 375 px and the table data is
  in the DOM without a hidden copy. Bars scale in once when the chart reaches
  the viewport; under prefers-reduced-motion they start at full width.
*/
export type GroupBar = { group: string; tools: number }

export function GroupBars({
  groups,
  title,
  className,
}: {
  groups: GroupBar[]
  title: string
  className?: string
}) {
  const { ref, drawn } = useDraw<HTMLDivElement>(820)
  const max = Math.max(...groups.map((g) => g.tools), 1)
  const half = Math.ceil(groups.length / 2)
  const columns = [groups.slice(0, half), groups.slice(half)]
  let order = 0

  return (
    <div ref={ref} className={cx('min-w-0', className)}>
      <p className="sr-only">{title}</p>
      <div className="grid gap-x-8 gap-y-0 sm:grid-cols-2">
        {columns.map((column, ci) => (
          <ol key={ci} className="min-w-0">
            {column.map((g) => {
              const i = order++
              return (
                <li
                  key={g.group}
                  className="grid grid-cols-[minmax(0,1fr)_auto] items-baseline gap-x-2 gap-y-1 border-b border-line py-1.5"
                >
                  <span className="min-w-0 break-words t-mono text-[12px] leading-[1.25] text-soft">{g.group}</span>
                  <span className="t-mono text-[12px] leading-[1.25] tabular-nums text-brand-text">{g.tools}</span>
                  <span aria-hidden className="col-span-2 h-1.5 overflow-hidden rounded-full bg-raised/70">
                    <span
                      className="block h-full origin-left rounded-full bg-brand"
                      style={{
                        width: `${(g.tools / max) * 100}%`,
                        transform: drawn ? 'scaleX(1)' : 'scaleX(0)',
                        transition: `transform 700ms cubic-bezier(.4, 0, .2, 1) ${Math.min(i * 16, 420)}ms`,
                      }}
                    />
                  </span>
                </li>
              )
            })}
          </ol>
        ))}
      </div>
    </div>
  )
}
