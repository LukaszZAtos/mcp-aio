import { ArrowUpRight, ChevronDown, Menu } from '../components/icons'
import { useEffect, useRef, useState } from 'react'

import { ButtonLink, IconButton } from '../components/Button'
import { LanguageSwitch } from '../components/LanguageSwitch'
import { Logo } from '../components/Logo'
import { DOCS, REPO } from '../shell-content'
import { useI18n } from '../i18n'
import { langFromPath } from '../i18n/meta'
import { cx } from '../lib/cx'
import { Link, useLocation } from '../lib/router'

/* The section list of this page, in narrative order (src/sections/layouts.ts). */
const SECTION_IDS = ['savings', 'tools', 'memory-search', 'new-features', 'security', 'protections', 'console', 'federation', 'quality', 'learning', 'improvement', 'inside', 'proof', 'verified', 'auto-update', 'troubleshooting', 'speed', 'browser-intelligence', 'trust-checks', 'whats-new', 'start', 'install', 'context-cost', 'faq']

/* At most five links sit in the row; the rest live in the "More" dropdown. */
export const INLINE_NAV_COUNT = 5

export function splitNavItems<T>(items: T[]): { inline: T[]; overflow: T[] } {
  return { inline: items.slice(0, INLINE_NAV_COUNT), overflow: items.slice(INLINE_NAV_COUNT) }
}

/** Site header: anchors to the page sections, plus the language switch, repository and docs. */
export function Nav() {
  const { t } = useI18n()
  const { path } = useLocation()
  const [open, setOpen] = useState(false)
  const [moreOpen, setMoreOpen] = useState(false)
  const [progress, setProgress] = useState(0)
  const [active, setActive] = useState('')
  const toggle = useRef<HTMLButtonElement>(null)
  const moreToggle = useRef<HTMLButtonElement>(null)
  const moreWrap = useRef<HTMLDivElement>(null)
  const moreFirst = useRef<HTMLAnchorElement>(null)
  const focusFirstMore = useRef(false)
  const onLangPath = langFromPath(path) !== null
  const sectionHref = (id: string) => `${onLangPath ? '' : '/'}#${id}`
  const navItems = t.nav.items.map((item) => ({ label: item.label, href: sectionHref(item.id) }))
  const { inline, overflow } = splitNavItems(navItems)
  const overflowActive = overflow.some((item) => item.href === sectionHref(active))

  /* Escape closes the mobile menu or the More dropdown and returns focus to its button. */
  useEffect(() => {
    if (!open && !moreOpen) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      if (moreOpen) {
        setMoreOpen(false)
        moreToggle.current?.focus()
      }
      if (open) {
        setOpen(false)
        toggle.current?.focus()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open, moreOpen])

  /* A click outside the More dropdown closes it. */
  useEffect(() => {
    if (!moreOpen) return
    const onDown = (e: MouseEvent) => {
      if (moreWrap.current && !moreWrap.current.contains(e.target as Node)) setMoreOpen(false)
    }
    document.addEventListener('mousedown', onDown)
    return () => document.removeEventListener('mousedown', onDown)
  }, [moreOpen])

  /* ArrowDown opens the dropdown and moves focus to its first link. */
  useEffect(() => {
    if (!moreOpen || !focusFirstMore.current) return
    focusFirstMore.current = false
    moreFirst.current?.focus()
  }, [moreOpen])

  useEffect(() => {
    if (path !== '/' && langFromPath(path) === null) {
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

  const link = 'whitespace-nowrap rounded-lg px-1.5 py-2.5 t-mono text-[13px] leading-none text-soft transition-colors hover:text-fg'

  return (
    <header className="sticky top-0 z-40 border-b border-line bg-page/90 backdrop-blur-xl">
      <div className="mx-auto flex h-[76px] w-full max-w-[1280px] items-center gap-2 px-4 sm:gap-3 sm:px-6 lg:px-8">
        <Logo className="shrink-0 whitespace-nowrap" />
        <nav aria-label={t.ui.mainNav} className="hidden min-w-0 items-center gap-1 xl:flex xl:gap-2">
          {inline.map((n) => {
            const id = n.href.split('#')[1]
            const on = active === id
            return (
              <Link key={n.href} href={n.href} className={cx(link, on && 'text-fg')} aria-current={on ? 'location' : undefined}>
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
          <div ref={moreWrap} className="relative">
            <button
              ref={moreToggle}
              type="button"
              data-nav-more
              aria-expanded={moreOpen}
              aria-controls="more-nav"
              aria-haspopup="true"
              onClick={() => setMoreOpen((o) => !o)}
              onKeyDown={(e) => {
                if (e.key !== 'ArrowDown') return
                e.preventDefault()
                if (moreOpen) moreFirst.current?.focus()
                else {
                  focusFirstMore.current = true
                  setMoreOpen(true)
                }
              }}
              className={cx(link, 'inline-flex cursor-pointer items-center gap-1', (moreOpen || overflowActive) && 'text-fg')}
            >
              {t.nav.more}
              <ChevronDown aria-hidden className={cx('size-3.5 transition-transform', moreOpen && 'rotate-180')} />
            </button>
            <div
              id="more-nav"
              hidden={!moreOpen}
              className="absolute right-0 top-full z-50 mt-2 w-72 max-w-[calc(100vw-2rem)] rounded-card border border-line-strong bg-panel p-2 shadow-float"
            >
              <ul className="grid gap-0.5">
                {overflow.map((n, i) => {
                  const id = n.href.split('#')[1]
                  const on = active === id
                  return (
                    <li key={n.href}>
                      <Link
                        ref={i === 0 ? moreFirst : undefined}
                        href={n.href}
                        onClick={() => setMoreOpen(false)}
                        aria-current={on ? 'location' : undefined}
                        className={cx(
                          'flex min-h-10 items-center gap-2 whitespace-nowrap rounded-lg px-3 py-2 pr-4 t-mono text-[13px] leading-none text-soft transition-colors hover:text-fg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-text',
                          on && 'bg-raised text-fg',
                        )}
                      >
                        <span aria-hidden className={cx('h-px w-3 shrink-0 bg-brand transition-opacity', on ? 'opacity-100' : 'opacity-30')} />
                        {n.label}
                      </Link>
                    </li>
                  )
                })}
              </ul>
            </div>
          </div>
        </nav>
        <div className="ml-auto hidden shrink-0 items-center gap-2 xl:flex">
          <LanguageSwitch />
          <Link
            href={DOCS}
            target="_blank"
            rel="noreferrer"
            className="hidden items-center gap-1.5 whitespace-nowrap rounded-lg py-2 t-mono text-[13px] leading-none text-soft hover:text-fg 2xl:inline-flex"
          >
            {t.nav.docs}
            <ArrowUpRight aria-hidden className="size-4" />
          </Link>
          <ButtonLink href={REPO} target="_blank" rel="noreferrer" size="sm" className="px-3.5">
            {t.nav.github}
          </ButtonLink>
        </div>
        <div className="ml-auto flex shrink-0 items-center gap-2 xl:hidden">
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
