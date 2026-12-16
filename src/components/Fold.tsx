import { useEffect, useState, type ReactNode } from 'react'

/*
  A table that a phone can put away. Under 640 px the content sits behind one
  summary line, closed, so a long page stays shorter; from 640 px up the content
  renders as it always did, with no extra wrapper and no toggle. The media query
  is read after mount, so the first paint is the desktop shape and nothing
  shifts for a reader on a wide screen.
*/
export function Fold({ title, children, open }: { title: string; children: ReactNode; open?: boolean }) {
  const [phone, setPhone] = useState(false)

  useEffect(() => {
    const mq = window.matchMedia('(max-width: 639px)')
    const update = () => setPhone(mq.matches)
    update()
    mq.addEventListener('change', update)
    return () => mq.removeEventListener('change', update)
  }, [])

  if (!phone) return <>{children}</>

  return (
    <details open={open} className="group">
      <summary className="t-mono cursor-pointer text-brand-text marker:text-faint">{title}</summary>
      <div className="mt-2">{children}</div>
    </details>
  )
}
