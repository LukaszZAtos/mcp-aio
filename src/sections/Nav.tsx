import { ArrowUpRight, ChevronDown, Menu } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'

import { ButtonLink, IconButton } from '../components/Button'
import { Logo } from '../components/Logo'
import { NAV, NAV_ACTIONS } from '../content'
import type { NavItem } from '../content'
import { cx } from '../lib/cx'
import { Link, useLocation } from '../lib/router'
import { WHATS_NEW_LINK } from '../whats-new'

/*
  The four sections that describe the product itself. They sit behind one
  "Product" button, because ten top-level links do not fit at 1024 px.
*/
const PRODUCT_MENU = {
  label: 'Product',
  items: [
    { label: 'Agent control', href: '/#agents', note: 'Inbox, commands, scopes' },
    { label: 'Themes', href: '/#themes', note: '8 palettes, contrast pairs' },
    { label: 'Languages', href: '/#languages', note: 'Polish and English' },
    { label: 'Distribution', href: '/#distribution', note: 'npm, GHCR, action' },
  ],
}

const NAV_ITEMS: NavItem[] = [...NAV, WHATS_NEW_LINK]
const SECTION_IDS = [...NAV_ITEMS, ...PRODUCT_MENU.items]
  .map((n) => n.href.split('#')[1])
  .filter((id): id is string => !!id)
const PRODUCT_IDS = PRODUCT_MENU.items.map((n) => n.href.split('#')[1])

/** Site header: anchors to the page sections, plus the repository and the docs. */
export function Nav() {
  const { path } = useLocation()
  const [open, setOpen] = useState(false)
  const [menu, setMenu] = useState(false)
  const [progress, setProgress] = useState(0)
  const [active, setActive] = useState('')
  const toggle = useRef<HTMLButtonElement>(null)
  const productButton = useRef<HTMLButtonElement>(null)
  const productWrap = useRef<HTMLDivElement>(null)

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

  /* The Product menu closes on Escape, on a click outside it, and on a link. */
  useEffect(() => {
    if (!menu) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      setMenu(false)
      productButton.current?.focus()
    }
    const onDown = (e: PointerEvent) => {
      if (!productWrap.current?.contains(e.target as Node)) setMenu(false)
    }
    window.addEventListener('keydown', onKey)
    window.addEventListener('pointerdown', onDown)
    return () => {
      window.removeEventListener('keydown', onKey)
      window.removeEventListener('pointerdown', onDown)
    }
  }, [menu])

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
  const productOn = PRODUCT_IDS.includes(active)

  return (
    <header className="sticky top-0 z-40 border-b border-white/7 bg-bg/85 backdrop-blur-xl">
      <div className="mx-auto flex h-[76px] max-w-[1440px] items-center gap-4 px-4 sm:px-6 lg:gap-5 lg:px-10 xl:gap-6">
        <Logo className="shrink-0 whitespace-nowrap" />
        <nav aria-label="Main" className="hidden items-center gap-2.5 lg:flex xl:gap-6">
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
          <div ref={productWrap} className="relative">
            <button
              ref={productButton}
              type="button"
              onClick={() => setMenu((m) => !m)}
              aria-expanded={menu}
              aria-controls="product-menu"
              className={cx(link, 'inline-flex items-center gap-1', productOn && 'text-white')}
            >
              <span className="relative">
                {PRODUCT_MENU.label}
                <span
                  aria-hidden
                  className={cx('absolute -bottom-1 left-0 h-px w-full bg-brand transition-opacity duration-200', productOn ? 'opacity-100' : 'opacity-0')}
                />
              </span>
              <ChevronDown aria-hidden className={cx('size-3.5 transition-transform duration-200', menu && 'rotate-180')} />
            </button>
            {menu && (
              <div
                id="product-menu"
                className="absolute left-0 top-[calc(100%+10px)] w-[286px] rounded-xl border border-white/10 bg-[#0a1214] p-1.5 shadow-[0_18px_50px_-12px_rgb(0_0_0/0.8)]"
              >
                <ul className="grid">
                  {PRODUCT_MENU.items.map((item) => (
                    <li key={item.href}>
                      <Link
                        href={item.href}
                        onClick={() => setMenu(false)}
                        aria-current={active === item.href.split('#')[1] ? 'location' : undefined}
                        className="block rounded-lg px-3 py-2.5 transition-colors hover:bg-white/5 aria-[current=location]:bg-white/5"
                      >
                        <span className="block text-[14.5px] text-fg">{item.label}</span>
                        <span className="mt-0.5 block text-[12.5px] text-faint">{item.note}</span>
                      </Link>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>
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
            <li className="mt-2 border-t border-white/7 pt-2">
              <p className="px-0 py-1 font-mono text-[11.5px] tracking-[0.14em] text-faint uppercase">{PRODUCT_MENU.label}</p>
              <ul className="grid">
                {PRODUCT_MENU.items.map((item) => (
                  <li key={item.href}>
                    <Link
                      href={item.href}
                      onClick={() => setOpen(false)}
                      aria-current={active === item.href.split('#')[1] ? 'location' : undefined}
                      className="flex min-h-11 items-center gap-2 text-[16px] text-fg aria-[current=location]:text-brand-text"
                    >
                      <span aria-hidden className="h-px w-3 bg-brand/60" />
                      {item.label}
                    </Link>
                  </li>
                ))}
              </ul>
            </li>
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
