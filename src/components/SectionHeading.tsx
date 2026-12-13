import type { ReactNode } from 'react'
import { cx } from '../lib/cx'

/*
  Every section opens the same way: a mono 13 px uppercase label with one short
  rule, the thesis as the section's only H2, and one sentence under it. No
  section writes an intro paragraph of its own.
*/
export function Eyebrow({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <p className={cx('font-mono text-[13px] leading-[1.4] tracking-[0.14em] uppercase flex items-center gap-3 text-brand-text', className)}>
      <span aria-hidden className="h-px w-8 bg-brand" />
      {children}
    </p>
  )
}

export function SectionHeading({
  eyebrow,
  title,
  sub,
  className,
  id,
  as: H = 'h2',
}: {
  eyebrow?: ReactNode
  title: ReactNode
  sub?: ReactNode
  className?: string
  id?: string
  as?: 'h1' | 'h2'
}) {
  return (
    <div className={cx('col-span-12', className)}>
      {eyebrow && <Eyebrow>{eyebrow}</Eyebrow>}
      <H id={id} className="t-h2 mt-4 max-w-[28ch] text-fg">
        {title}
      </H>
      {sub && <p className="t-body mt-4 max-w-[60ch] text-muted">{sub}</p>}
    </div>
  )
}
