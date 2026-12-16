import { useI18n, type Lang } from '../i18n'
import { cx } from '../lib/cx'

const CHOICES: readonly Lang[] = ['en', 'de', 'es']

/** Compact EN/DE/ES switch for the header and the footer. */
export function LanguageSwitch({ className }: { className?: string }) {
  const { lang, t, setLang } = useI18n()
  const labels: Record<Lang, string> = { en: t.ui.languageEn, de: t.ui.languageDe, es: t.ui.languageEs }
  return (
    <div
      role="group"
      aria-label={t.ui.language}
      className={cx('inline-flex shrink-0 items-center rounded-full border border-line-strong bg-raised p-0.5 t-mono', className)}
    >
      {CHOICES.map((code) => {
        const on = code === lang
        return (
          <button
            key={code}
            type="button"
            onClick={() => setLang(code)}
            aria-pressed={on}
            aria-label={labels[code]}
            className={cx(
              'inline-flex min-h-8 min-w-8 items-center justify-center rounded-full px-2 text-[11px] leading-none tracking-[0.06em] uppercase transition-colors focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-brand',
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
