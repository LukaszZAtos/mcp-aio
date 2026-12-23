import { Suspense, lazy, useEffect, useRef, useState } from 'react'

const LazyFooter = lazy(() => import('../sections/Footer').then((m) => ({ default: m.Footer })))

/*
  The footer sits below the fold, so its copy and component load when the reader
  approaches the bottom of the page. The placeholder keeps the same element and
  band classes, so the full page layout is unchanged once the chunk arrives.
*/
export function DeferredFooter() {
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
    window.addEventListener('scroll', reveal, { passive: true, once: true })
    return () => {
      observer.disconnect()
      window.removeEventListener('scroll', reveal)
    }
  }, [show])

  if (!show) return <footer ref={ref} className="band-page border-t border-line" aria-busy="true" />
  return (
    <Suspense fallback={<footer className="band-page border-t border-line" aria-busy="true" />}>
      <LazyFooter />
    </Suspense>
  )
}
