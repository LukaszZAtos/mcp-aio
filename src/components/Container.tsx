import type { ReactNode } from 'react'
import { cx } from '../lib/cx'

/*
  The 12-column frame every section sits on: 1280 px wide, a 24 px gutter and
  24, 48 or 80 px margins. Direct children span the full 12 columns; a section
  narrows one with `col-span-6`, `lg:col-span-7` or similar.
*/
export function Container({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={cx('grid-frame', className)}>{children}</div>
}
