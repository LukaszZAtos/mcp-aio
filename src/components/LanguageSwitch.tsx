import { useRef, type KeyboardEvent } from 'react'

import { useI18n, type Lang } from '../i18n'
import { cx } from '../lib/cx'

const CHOICES: readonly Lang[] = ['en', 'de', 'es', 'fr', 'uk', 'pl']

/** Compact EN/DE/ES/FR/UK/PL switch for the header and the footer. */
export function LanguageSwitch({ className }: { className?: string }) {
  const { lang, t, setLang } = useI18n()
  const refs = useRef<(HTMLButtonElement | null)[]>([])
  const onKey = (event: KeyboardEvent<HTMLButtonElement>, index: number) => {
    const forward = event.key === 'ArrowRight' || event.key === 'ArrowDown'
    const backward = event.key === 'ArrowLeft' || event.key === 'ArrowUp'
    let next: number | null = null
    if (forward) next = (index + 1) % CHOICES.length
    else if (backward) next = (index - 1 + CHOICES.length) % CHOICES.length
    else if (event.key === 'Home') next = 0
    else if (event.key === 'End') next = CHOICES.length - 1
    if (next === null) return
    event.preventDefault()
    const code = CHOICES[next]
    if (!code) return
    setLang(code)
    refs.current[next]?.focus()
  }
  const labels: Record<Lang, string> = {
    en: t.ui.languageEn,
    de: t.ui.languageDe,
    es: t.ui.languageEs,
    fr: t.ui.languageFr,
    uk: t.ui.languageUk,
    pl: t.ui.languagePl,
  }
  return (
    <div
      role="group"
      aria-label={t.ui.language}
      className={cx('inline-flex shrink-0 flex-nowrap items-center rounded-full border border-line-strong bg-raised p-0.5 t-mono', className)}
    >
      {CHOICES.map((code, index) => {
        const on = code === lang
        return (
          <button
            key={code}
            ref={(el) => {
              refs.current[index] = el
            }}
            type="button"
            onClick={() => setLang(code)}
            onKeyDown={(event) => onKey(event, index)}
            aria-pressed={on}
            tabIndex={on ? 0 : -1}
            aria-label={`${code.toUpperCase()} – ${labels[code]}`}
            className={cx(
              'inline-flex min-h-8 min-w-6 shrink-0 items-center justify-center rounded-full px-1 text-[11px] leading-none tracking-[0.06em] uppercase whitespace-nowrap transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-text sm:min-w-8 sm:px-2',
              on ? 'bg-brand text-on-brand' : 'text-muted hover:text-fg',
            )}
          >
            {code}
          </button>
        )
      })}
    </div>
  )
}
