import { useEffect, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { cx } from '../lib/cx'

type Phase = 'idle' | 'hidden' | 'shown'

/*
  Enters once, on the first time it reaches the viewport: 400 ms, up 16 px.
  `delay` is a step, and callers pass steps of 120 ms. Anything already on
  screen at mount is shown at once, so a deep link, a print or a screenshot
  never leaves a section blank. Off under reduced motion.
*/
export function Reveal({ children, className, delay = 0 }: { children: ReactNode; className?: string; delay?: number }) {
  const ref = useRef<HTMLDivElement>(null)
  const [phase, setPhase] = useState<Phase>('idle')

  useEffect(() => {
    const el = ref.current
    if (!el) return
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      setPhase('shown')
      return
    }
    if (el.getBoundingClientRect().top < window.innerHeight * 0.92) {
      setPhase('shown')
      return
    }
    setPhase('hidden')
    const io = new IntersectionObserver(
      ([e]) => {
        if (e?.isIntersecting) {
          setPhase('shown')
          io.disconnect()
        }
      },
      { rootMargin: '0px 0px -8% 0px' },
    )
    io.observe(el)
    return () => io.disconnect()
  }, [])

  return (
    <div
      ref={ref}
      className={cx('min-w-0', phase === 'hidden' && 'opacity-0', phase === 'shown' && 'enter', className)}
      style={{ animationDelay: `${delay}ms` }}
    >
      {children}
    </div>
  )
}
