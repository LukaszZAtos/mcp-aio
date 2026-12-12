import { ArrowUpRight, Menu } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'

import { ButtonLink, IconButton } from '../components/Button'
import { Logo } from '../components/Logo'
import { NAV, NAV_ACTIONS } from '../content'
import type { NavItem } from '../content'
import { cx } from '../lib/cx'
import { Link, useLocation } from '../lib/router'
import { WHATS_NEW_LINK } from '../whats-new'

const NAV_ITEMS: NavItem[] = [...NAV, WHATS_NEW_LINK]
const SECTION_IDS = NAV_ITEMS.map((n) => n.href.split('#')[1]).filter((id): id is string => !!id)

/** Site header: anchors to the page sections, plus the repository and the docs. */
export function Nav() {
  const { path } = useLocation()
  const [open, setOpen] = useState(false)
  const [progress, setProgress] = useState(0)
  const [active, setActive] = useState('')
  const toggle = useRef<HTMLButtonElement>(null)

  /* Escape closes the mobile menu and returns focus to the button that opened it. */
  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      setOpen(false)
      toggle.current?.focus()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open])

  useEffect(() => {
    if (path !== '/') {
      setProgress(0)
      setActive('')
      return
    }
    let frame = 0
    const read = () => {
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(() => {
        const room = document.documentElement.scrollHeight - window.innerHeight
        setProgress(room > 0 ? Math.min(1, window.scrollY / room) : 0)
        let current = ''
        for (const id of SECTION_IDS) {
          const el = document.getElementById(id)
          if (el && el.getBoundingClientRect().top <= 160) current = id
        }
        setActive(current)
      })
    }
    read()
    window.addEventListener('scroll', read, { passive: true })
    window.addEventListener('resize', read)
    return () => {
      window.removeEventListener('scroll', read)
      window.removeEventListener('resize', read)
      cancelAnimationFrame(frame)
    }
  }, [path])

  const link = 'whitespace-nowrap rounded-lg px-1 py-2 text-[14px] text-[#b4c2bf] transition-colors hover:text-white xl:text-[15.5px]'

  return (
    <header className="sticky top-0 z-40 border-b border-white/7 bg-bg/85 backdrop-blur-xl">
      <div className="mx-auto flex h-[76px] max-w-[1440px] items-center gap-4 px-4 sm:px-6 lg:gap-6 lg:px-10">
        <Logo className="shrink-0 whitespace-nowrap" />
        <nav aria-label="Main" className="hidden items-center gap-3.5 lg:flex xl:gap-7">
          {NAV_ITEMS.map((n) => {
            const on = active === n.href.split('#')[1]
            return (
              <Link key={n.href} href={n.href} className={cx(link, on && 'text-white')} aria-current={on ? 'location' : undefined}>
                <span className="relative">
                  {n.label}
                  <span
                    aria-hidden
                    className={cx('absolute -bottom-1 left-0 h-px w-full bg-brand transition-opacity duration-200', on ? 'opacity-100' : 'opacity-0')}
                  />
                </span>
              </Link>
            )
          })}
        </nav>
        <div className="ml-auto hidden items-center gap-3 lg:flex">
          <Link href={NAV_ACTIONS.docs.href} target="_blank" rel="noreferrer" className="mr-1 hidden items-center gap-1.5 rounded-lg py-2 text-[14.5px] text-[#dfe7e4] hover:text-white xl:inline-flex">
            {NAV_ACTIONS.docs.label}
            <ArrowUpRight aria-hidden className="size-4" />
          </Link>
          <ButtonLink href={NAV_ACTIONS.github.href} target="_blank" rel="noreferrer" size="sm" className="h-[34px] px-3.5 text-[14px]">
            {NAV_ACTIONS.github.label}
          </ButtonLink>
        </div>
        <IconButton ref={toggle} label={open ? 'Close menu' : 'Open menu'} className="ml-auto lg:hidden" onClick={() => setOpen((o) => !o)} aria-expanded={open} aria-controls="mobile-nav">
          <Menu className="size-5" />
        </IconButton>
      </div>
      <div aria-hidden className="absolute inset-x-0 bottom-0 h-[2px] overflow-hidden">
        <div className="h-full bg-brand/70" style={{ width: `${Math.round(progress * 100)}%` }} />
      </div>
      {open && (
        <nav id="mobile-nav" aria-label="Sections" className="border-t border-white/7 px-4 pb-4 lg:hidden">
          <ul className="grid">
            {NAV_ITEMS.map((n) => (
              <li key={n.href}>
                <Link
                  href={n.href}
                  onClick={() => setOpen(false)}
                  aria-current={active === n.href.split('#')[1] ? 'location' : undefined}
                  className="flex min-h-11 items-center gap-2 text-[16px] text-fg aria-[current=location]:text-brand-text"
                >
                  <span aria-hidden className="h-px w-3 bg-brand/60" />
                  {n.label}
                </Link>
              </li>
            ))}
            <li>
              <Link href={NAV_ACTIONS.docs.href} target="_blank" rel="noreferrer" className="flex min-h-11 items-center gap-1.5 text-[16px] text-fg">
                {NAV_ACTIONS.docs.label}
                <ArrowUpRight aria-hidden className="size-4" />
              </Link>
            </li>
            <li>
              <Link href={NAV_ACTIONS.github.href} target="_blank" rel="noreferrer" className="flex min-h-11 items-center gap-1.5 text-[16px] text-brand-text">
                GitHub
                <ArrowUpRight aria-hidden className="size-4" />
              </Link>
            </li>
          </ul>
        </nav>
      )}
    </header>
  )
}
