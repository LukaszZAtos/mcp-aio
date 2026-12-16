import { useEffect, useRef, useState } from 'react'

import { formatNumber, useI18n } from '../i18n'

/*
  A number that counts from zero when it first scrolls into view, once. Under
  `prefers-reduced-motion: reduce` it shows the final value at once, with no
  frame loop and no observer.
*/
export function CountUp({ value, suffix = '', className, duration = 800 }: { value: number; suffix?: string; className?: string; duration?: number }) {
  const ref = useRef<HTMLSpanElement>(null)
  const { lang } = useI18n()
  const [shown, setShown] = useState(0)

  useEffect(() => {
    const el = ref.current
    if (!el) return
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    if (reduced || value === 0) {
      setShown(value)
      return
    }
    const io = new IntersectionObserver(
      ([e]) => {
        if (!e?.isIntersecting) return
        io.disconnect()
        const start = performance.now()
        const step = (now: number) => {
          const p = Math.min(1, (now - start) / duration)
          setShown(Math.round(value * (1 - Math.pow(1 - p, 3))))
          if (p < 1) requestAnimationFrame(step)
        }
        requestAnimationFrame(step)
      },
      { rootMargin: '0px 0px -10% 0px' },
    )
    io.observe(el)
    return () => io.disconnect()
  }, [value, duration])

  return (
    <span ref={ref} className={className} style={{ fontVariantNumeric: 'tabular-nums' }}>
      {formatNumber(shown, lang)}
      {suffix}
    </span>
  )
}

/** Keeps a written number such as "98%", "1,536" or "1\u00A0153" and counts its digits. */
export function StatText({ text, className }: { text: string; className?: string }) {
  const { lang } = useI18n()
  const normalized = text.replace(/[\u00A0\u202F]/g, ' ')
  const prefix =
    lang === 'fr' || lang === 'uk' || lang === 'pl'
      ? normalized.match(/^\d+(?:(?:[ ,]\d{3})*)/)?.[0]
      : lang === 'en'
        ? normalized.match(/^\d+(?:,\d{3})*/)?.[0]
        : normalized.match(/^\d+(?:\.\d{3})*/)?.[0]
  if (!prefix) return <span className={className}>{text}</span>
  return <CountUp value={Number(prefix.replace(/[^\d]/g, ''))} suffix={text.slice(prefix.length)} className={className} />
}
