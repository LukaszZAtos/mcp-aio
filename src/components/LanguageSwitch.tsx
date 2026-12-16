import { useI18n, type Lang } from '../i18n'
import { cx } from '../lib/cx'

const CHOICES: readonly Lang[] = ['en', 'de']

/** Compact EN/DE switch for the header and the footer. */
export function LanguageSwitch({ className }: { className?: string }) {
  const { lang, t, setLang } = useI18n()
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
            aria-label={code === 'en' ? t.ui.languageEn : t.ui.languageDe}
            className={cx(
              'inline-flex min-h-8 min-w-8 items-center justify-center rounded-full px-2.5 text-[11px] leading-none tracking-[0.06em] uppercase transition-colors focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-brand',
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
