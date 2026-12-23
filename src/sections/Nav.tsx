import { ArrowUpRight, Menu } from '../components/icons'
import { useEffect, useRef, useState } from 'react'

import { ButtonLink, IconButton } from '../components/Button'
import { LanguageSwitch } from '../components/LanguageSwitch'
import { Logo } from '../components/Logo'
import { DOCS, REPO } from '../shell-content'
import { useI18n } from '../i18n'
import { cx } from '../lib/cx'
import { Link, useLocation } from '../lib/router'

/* The section list of this page, in narrative order (src/sections/layouts.ts). */
const SECTION_IDS = ['savings', 'tools', 'memory-search', 'new-features', 'security', 'protections', 'console', 'federation', 'quality', 'learning', 'improvement', 'inside', 'proof', 'verified', 'auto-update', 'troubleshooting', 'speed', 'browser-intelligence', 'trust-checks', 'whats-new', 'start', 'install', 'context-cost', 'faq']

/** Site header: anchors to the page sections, plus the language switch, repository and docs. */
export function Nav() {
  const { t } = useI18n()
  const { path } = useLocation()
  const [open, setOpen] = useState(false)
  const [progress, setProgress] = useState(0)
  const [active, setActive] = useState('')
  const toggle = useRef<HTMLButtonElement>(null)
  const navItems = t.nav.items.map((item) => ({ label: item.label, href: `/#${item.id}` }))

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

  const link = 'whitespace-nowrap rounded-lg px-1 py-2.5 t-mono text-soft transition-colors hover:text-fg'

  return (
    <header className="sticky top-0 z-40 border-b border-line bg-page/90 backdrop-blur-xl">
      <div className="mx-auto flex h-[76px] max-w-[1280px] items-center gap-2 px-[var(--grid-margin)] sm:gap-4 lg:gap-2 xl:gap-3 min-[1700px]:max-w-[1700px]">
        <Logo className="shrink-0 whitespace-nowrap" />
        <nav aria-label={t.ui.mainNav} className="hidden items-center gap-1 xl:flex xl:gap-3">
          {navItems.map((n, i) => {
            const id = n.href.split('#')[1]
            const on = active === id
            return (
              <Link key={n.href} href={n.href} className={cx(link, i >= 7 && 'hidden min-[1700px]:inline-flex', on && 'text-fg')} aria-current={on ? 'location' : undefined}>
                <span className="relative">
                  {n.label}
                  <span
                    aria-hidden
                    className={cx('absolute -bottom-1 left-0 h-px w-full bg-brand transition-opacity', on ? 'opacity-100' : 'opacity-0')}
                  />
                </span>
              </Link>
            )
          })}
        </nav>
        <div className="ml-auto hidden items-center gap-2 xl:flex">
          <LanguageSwitch />
          <Link
            href={DOCS}
            target="_blank"
            rel="noreferrer"
            className="hidden items-center gap-1.5 rounded-lg py-2 t-mono text-soft hover:text-fg 2xl:inline-flex"
          >
            {t.nav.docs}
            <ArrowUpRight aria-hidden className="size-4" />
          </Link>
          <ButtonLink href={REPO} target="_blank" rel="noreferrer" size="sm" className="px-3.5">
            {t.nav.github}
          </ButtonLink>
        </div>
        <div className="ml-auto flex items-center gap-2 xl:hidden">
          <LanguageSwitch />
          <IconButton
            ref={toggle}
            label={open ? t.ui.closeMenu : t.ui.openMenu}
            onClick={() => setOpen((o) => !o)}
            aria-expanded={open}
            aria-controls="mobile-nav"
          >
            <Menu className="size-5" />
          </IconButton>
        </div>
      </div>
      <div aria-hidden className="absolute inset-x-0 bottom-0 h-[2px] overflow-hidden">
        <div className="h-full bg-brand/70" style={{ width: `${Math.round(progress * 100)}%` }} />
      </div>
      {open && (
        <nav id="mobile-nav" aria-label={t.ui.sectionsNav} className="max-h-[calc(100dvh-76px)] overflow-y-auto border-t border-line px-4 pb-4 xl:hidden">
          <ul className="grid">
            {navItems.map((n) => (
              <li key={n.href}>
                <Link
                  href={n.href}
                  onClick={() => setOpen(false)}
                  aria-current={active === n.href.split('#')[1] ? 'location' : undefined}
                  className="t-body flex min-h-11 items-center gap-2 text-fg aria-[current=location]:text-brand-text"
                >
                  <span aria-hidden className="h-px w-3 bg-brand/60" />
                  {n.label}
                </Link>
              </li>
            ))}
            <li className="mt-2 border-t border-line pt-2">
              <Link href={DOCS} target="_blank" rel="noreferrer" className="flex min-h-11 items-center gap-1.5 t-body text-fg">
                {t.nav.docs}
                <ArrowUpRight aria-hidden className="size-4" />
              </Link>
            </li>
            <li>
              <Link href={REPO} target="_blank" rel="noreferrer" className="flex min-h-11 items-center gap-1.5 t-body text-brand-text">
                {t.nav.github}
                <ArrowUpRight aria-hidden className="size-4" />
              </Link>
            </li>
          </ul>
        </nav>
      )}
    </header>
  )
}
