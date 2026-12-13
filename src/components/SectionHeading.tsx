import type { ReactNode } from 'react'
import { cx } from '../lib/cx'

export function Eyebrow({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <p className={cx('t-mono inline-flex items-center gap-3 text-brand-text', className)}>
      <span aria-hidden className="h-px w-6 bg-brand" />
      {children}
    </p>
  )
}

/* One H2 size on the whole page: `t-h2` is 32, 44 or 56 px by width. */
export function SectionHeading({
  eyebrow,
  title,
  sub,
  align = 'center',
  className,
  id,
  as: H = 'h2',
}: {
  eyebrow?: string
  title: ReactNode
  sub?: ReactNode
  align?: 'center' | 'left'
  className?: string
  id?: string
  as?: 'h1' | 'h2'
}) {
  const centered = align === 'center'
  return (
    <div className={cx('col-span-12', centered && 'text-center', className)}>
      {eyebrow && <Eyebrow className={centered ? 'justify-center' : undefined}>{eyebrow}</Eyebrow>}
      <H id={id} className={cx('t-h2 mt-4 max-w-[24ch] text-fg', centered && 'mx-auto')}>
        {title}
      </H>
      {sub && <p className={cx('t-body mt-6 max-w-[60ch] text-muted', centered && 'mx-auto')}>{sub}</p>}
    </div>
  )
}
