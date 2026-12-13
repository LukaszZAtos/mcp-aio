import { useLayoutEffect, useRef, useState } from 'react'

/*
  Draws an SVG diagram once, the first time it reaches the viewport.
  Paths get `pathLength={1}` and animate their dash offset from 1 to 0, so any
  path draws itself in the same time whatever its real length. Under
  `prefers-reduced-motion: reduce` the diagram is drawn before the first paint
  and nothing moves.
*/
export function useDraw<T extends SVGSVGElement>(duration = 760) {
  const ref = useRef<T>(null)
  const [drawn, setDrawn] = useState(true)

  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return
    /* Already on screen, or no observer: draw at once. Anything below the fold
       starts undrawn and draws itself when it arrives. */
    if (el.getBoundingClientRect().top < window.innerHeight * 0.96) return
    setDrawn(false)
    let frame = 0
    const io = new IntersectionObserver(
      ([e]) => {
        if (!e?.isIntersecting) return
        io.disconnect()
        /* One frame of the undrawn state, then the transition runs. */
        frame = requestAnimationFrame(() => setDrawn(true))
      },
      { rootMargin: '0px 0px -6% 0px' },
    )
    io.observe(el)
    return () => {
      io.disconnect()
      cancelAnimationFrame(frame)
    }
  }, [])

  return { ref, drawn, duration }
}

/** Style for one path of a diagram: it draws itself, in order. */
export function drawStyle(drawn: boolean, step = 0, duration = 760) {
  return {
    strokeDasharray: 1,
    strokeDashoffset: drawn ? 0 : 1,
    transition: `stroke-dashoffset ${duration}ms cubic-bezier(.4, 0, .2, 1) ${step * 90}ms`,
  } as const
}

/** Style for a label that arrives after the line it names. */
export function fadeStyle(drawn: boolean, step = 0) {
  return {
    opacity: drawn ? 1 : 0,
    transition: `opacity 420ms ease-out ${step * 90 + 260}ms`,
  } as const
}

export const DIAGRAM_FONT = '"JetBrains Mono", ui-monospace, SFMono-Regular, monospace'
export const DIAGRAM_TITLE_FONT = '"Jost", ui-sans-serif, system-ui, sans-serif'
