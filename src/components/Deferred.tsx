import { Suspense, lazy, useEffect, useRef, useState, type ComponentType } from 'react'

/*
  A section that is far below the fold. It renders the same shell section in the
  DOM at once, then loads its real component and heavy data only when it comes
  near the viewport. The placeholder carries the real id, class and band so
  anchors, section counts and overflow checks see the same page before the
  chunk arrives.
*/
export function deferred(id: string, className: string, load: () => Promise<{ default: ComponentType }>, alias?: string) {
  const Lazy = lazy(load)
  const anchor = alias ? <span id={alias} /> : null
  return function DeferredSection() {
    const [show, setShow] = useState(false)
    const ref = useRef<HTMLElement>(null)

    useEffect(() => {
      if (show) return
      const el = ref.current
      if (!el) return
      if (typeof IntersectionObserver === 'undefined') {
        setShow(true)
        return
      }
      const reveal = () => setShow(true)
      const observer = new IntersectionObserver(
        (entries) => {
          if (!entries.some((entry) => entry.isIntersecting)) return
          reveal()
          observer.disconnect()
        },
        { rootMargin: '800px 0px' },
      )
      observer.observe(el)
      /* A first scroll loads the below-the-fold chunks ahead of the viewport,
         so an anchor jump or a fast scroll never lands on an empty section. */
      window.addEventListener('scroll', reveal, { passive: true, once: true })
      return () => {
        observer.disconnect()
        window.removeEventListener('scroll', reveal)
      }
    }, [show])

    if (!show) {
      return (
        <section ref={ref} id={id} className={className} aria-busy="true">
          {anchor}
        </section>
      )
    }
    return (
      <Suspense
        fallback={
          <section id={id} className={className} aria-busy="true">
            {anchor}
          </section>
        }
      >
        <Lazy />
      </Suspense>
    )
  }
}
