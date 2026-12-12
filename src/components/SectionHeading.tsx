import type { ReactNode } from 'react'
import { cx } from '../lib/cx'

export function Eyebrow({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <p className={cx('inline-flex items-center gap-2.5 text-[13.5px] font-medium tracking-[0.01em] text-muted', className)}>
      <span aria-hidden className="h-px w-5 bg-brand/60" />
      {children}
    </p>
  )
}

export function SectionHeading({ eyebrow, title, sub, align = 'center', className, id, as: H = 'h2' }: { eyebrow?: string; title: ReactNode; sub?: ReactNode; align?: 'center' | 'left'; className?: string; id?: string; as?: 'h1' | 'h2' }) {
  return (
    <div className={cx(align === 'center' ? 'mx-auto max-w-[660px] text-center' : 'max-w-[640px]', className)}>
      {eyebrow && <Eyebrow>{eyebrow}</Eyebrow>}
      <H id={id} className="mt-3 text-balance text-[34px] font-normal leading-[1.08] tracking-[-0.025em] text-fg sm:text-[46px]">{title}</H>
      {sub && <p className="mt-4 text-pretty text-[16.5px] leading-[1.65] text-muted">{sub}</p>}
    </div>
  )
}
